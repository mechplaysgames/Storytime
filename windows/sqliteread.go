package main

// A small read-only SQLite reader: enough to read a table's rows from a database file (and the changes
// still waiting in its -wal file), with no C library. Used for a Kobo's KoboReader.sqlite.

import (
	"encoding/binary"
	"errors"
	"io"
	"math"
	"os"
	"strings"
	"unicode/utf16"
)

var errSqlite = errors.New("not a database Storytime can read")

type sqliteDB struct {
	f        *os.File
	size     int64
	pageSize int
	usable   int
	enc      byte
	wal      map[uint32][]byte // page → its newest committed copy in the -wal file
	walPages uint32            // the database's size in pages after the last commit in the -wal
}

func openSqlite(path string) (*sqliteDB, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	st, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, err
	}
	h := make([]byte, 100)
	if _, err := f.ReadAt(h, 0); err != nil || string(h[:16]) != "SQLite format 3\x00" {
		f.Close()
		return nil, errSqlite
	}
	db := &sqliteDB{f: f, size: st.Size(), pageSize: int(binary.BigEndian.Uint16(h[16:])), enc: h[56]}
	if db.pageSize == 1 {
		db.pageSize = 65536
	}
	if db.pageSize < 512 || db.pageSize&(db.pageSize-1) != 0 {
		f.Close()
		return nil, errSqlite
	}
	db.usable = db.pageSize - int(h[20])
	if db.enc == 0 {
		db.enc = 1
	}
	db.readWAL(path + "-wal")
	return db, nil
}

func (db *sqliteDB) Close() { db.f.Close() }

// the -wal file: pages written since the last checkpoint; only frames up to the last commit count
func (db *sqliteDB) readWAL(path string) {
	b, err := os.ReadFile(path)
	if err != nil || len(b) < 32 {
		return
	}
	magic := binary.BigEndian.Uint32(b)
	if magic != 0x377f0682 && magic != 0x377f0683 || int(binary.BigEndian.Uint32(b[8:])) != db.pageSize {
		return
	}
	s1, s2 := binary.BigEndian.Uint32(b[16:]), binary.BigEndian.Uint32(b[20:])
	pending := map[uint32][]byte{}
	for off := 32; off+24+db.pageSize <= len(b); off += 24 + db.pageSize {
		fh := b[off : off+24]
		if binary.BigEndian.Uint32(fh[8:]) != s1 || binary.BigEndian.Uint32(fh[12:]) != s2 {
			break
		}
		pending[binary.BigEndian.Uint32(fh)] = b[off+24 : off+24+db.pageSize]
		if n := binary.BigEndian.Uint32(fh[4:]); n != 0 { // a commit
			if db.wal == nil {
				db.wal = map[uint32][]byte{}
			}
			for k, v := range pending {
				db.wal[k] = v
			}
			pending = map[uint32][]byte{}
			db.walPages = n
		}
	}
}

func (db *sqliteDB) page(n uint32) ([]byte, error) {
	if n == 0 {
		return nil, errSqlite
	}
	if p, ok := db.wal[n]; ok {
		return p, nil
	}
	off := int64(n-1) * int64(db.pageSize)
	if off+int64(db.pageSize) > db.size {
		return nil, errSqlite
	}
	p := make([]byte, db.pageSize)
	if _, err := db.f.ReadAt(p, off); err != nil && err != io.EOF {
		return nil, err
	}
	return p, nil
}

func sqlVarint(b []byte) (uint64, int) {
	var v uint64
	for i := 0; i < 9 && i < len(b); i++ {
		if i == 8 {
			return v<<8 | uint64(b[i]), 9
		}
		v = v<<7 | uint64(b[i]&0x7f)
		if b[i]&0x80 == 0 {
			return v, i + 1
		}
	}
	return v, 0
}

// rows calls fn with each row of the table b-tree starting at root, in rowid order
func (db *sqliteDB) rows(root uint32, fn func(rowid int64, vals []any) bool) error {
	seen := map[uint32]bool{}
	var walk func(n uint32, depth int) (bool, error)
	walk = func(n uint32, depth int) (bool, error) {
		if depth > 40 || seen[n] {
			return false, errSqlite
		}
		seen[n] = true
		p, err := db.page(n)
		if err != nil {
			return false, err
		}
		h := 0
		if n == 1 {
			h = 100
		}
		if h+8 > len(p) {
			return false, errSqlite
		}
		kind, cells := p[h], int(binary.BigEndian.Uint16(p[h+3:]))
		switch kind {
		case 0x05: // interior: children left to right, then the rightmost
			ptrs := h + 12
			for i := 0; i < cells; i++ {
				if ptrs+2*i+2 > len(p) {
					return false, errSqlite
				}
				c := int(binary.BigEndian.Uint16(p[ptrs+2*i:]))
				if c+4 > len(p) {
					return false, errSqlite
				}
				if more, err := walk(binary.BigEndian.Uint32(p[c:]), depth+1); err != nil || !more {
					return more, err
				}
			}
			return walk(binary.BigEndian.Uint32(p[h+8:]), depth+1)
		case 0x0d: // leaf: the rows
			ptrs := h + 8
			for i := 0; i < cells; i++ {
				if ptrs+2*i+2 > len(p) {
					return false, errSqlite
				}
				c := int(binary.BigEndian.Uint16(p[ptrs+2*i:]))
				if c >= len(p) {
					return false, errSqlite
				}
				size, a := sqlVarint(p[c:])
				rowid, b := sqlVarint(p[c+a:])
				if a == 0 || b == 0 {
					return false, errSqlite
				}
				payload, err := db.payload(p, c+a+b, size)
				if err != nil {
					return false, err
				}
				vals, err := db.record(payload)
				if err != nil {
					return false, err
				}
				if !fn(int64(rowid), vals) {
					return false, nil
				}
			}
			return true, nil
		}
		return false, errSqlite
	}
	_, err := walk(root, 0)
	return err
}

// a cell's whole payload, following its overflow pages when it doesn't fit on the page
func (db *sqliteDB) payload(p []byte, at int, size uint64) ([]byte, error) {
	U := db.usable
	X := U - 35
	// a row can't be bigger than the database holding it (a damaged size would otherwise be believed)
	if size > 1<<30 || int64(size) > db.size+int64(len(db.wal))*int64(db.pageSize) {
		return nil, errSqlite
	}
	if int(size) <= X {
		if at+int(size) > len(p) {
			return nil, errSqlite
		}
		return p[at : at+int(size)], nil
	}
	M := (U-12)*32/255 - 23
	K := M + (int(size)-M)%(U-4)
	local := M
	if K <= X {
		local = K
	}
	if at+local+4 > len(p) {
		return nil, errSqlite
	}
	out := append([]byte{}, p[at:at+local]...)
	next := binary.BigEndian.Uint32(p[at+local:])
	seen := map[uint32]bool{}
	for len(out) < int(size) {
		// a damaged chain that comes back on itself is never followed round again
		if next == 0 || seen[next] {
			return nil, errSqlite
		}
		seen[next] = true
		op, err := db.page(next)
		if err != nil {
			return nil, err
		}
		next = binary.BigEndian.Uint32(op)
		take := U - 4
		if rest := int(size) - len(out); rest < take {
			take = rest
		}
		out = append(out, op[4:4+take]...)
	}
	return out, nil
}

func (db *sqliteDB) record(b []byte) ([]any, error) {
	hs, n := sqlVarint(b)
	if n == 0 || int(hs) > len(b) {
		return nil, errSqlite
	}
	var types []uint64
	for p := n; p < int(hs); {
		t, k := sqlVarint(b[p:])
		if k == 0 {
			return nil, errSqlite
		}
		types = append(types, t)
		p += k
	}
	vals := make([]any, len(types))
	p := int(hs)
	for i, t := range types {
		var w int
		switch {
		case t == 0 || t == 8 || t == 9:
			w = 0
		case t <= 4:
			w = int(t)
		case t == 5:
			w = 6
		case t == 6 || t == 7:
			w = 8
		case t >= 12:
			w = int(t-12) / 2
		default:
			return nil, errSqlite
		}
		if p+w > len(b) {
			return nil, errSqlite
		}
		v := b[p : p+w]
		p += w
		switch {
		case t == 0:
			vals[i] = nil
		case t == 8:
			vals[i] = int64(0)
		case t == 9:
			vals[i] = int64(1)
		case t <= 6:
			var x int64
			for _, c := range v {
				x = x<<8 | int64(c)
			}
			if shift := 64 - 8*uint(w); shift > 0 { // sign
				x = x << shift >> shift
			}
			vals[i] = x
		case t == 7:
			vals[i] = math.Float64frombits(binary.BigEndian.Uint64(v))
		case t%2 == 0:
			vals[i] = append([]byte{}, v...)
		default:
			vals[i] = db.text(v)
		}
	}
	return vals, nil
}

func (db *sqliteDB) text(v []byte) string {
	if db.enc == 1 {
		return string(v)
	}
	u := make([]uint16, len(v)/2)
	for i := range u {
		if db.enc == 2 {
			u[i] = binary.LittleEndian.Uint16(v[2*i:])
		} else {
			u[i] = binary.BigEndian.Uint16(v[2*i:])
		}
	}
	return string(utf16.Decode(u))
}

// table reads every row of a table as column name → value
func (db *sqliteDB) table(name string, fn func(row map[string]any) bool) error {
	var root uint32
	var cols []string
	err := db.rows(1, func(_ int64, v []any) bool {
		if len(v) >= 5 && v[0] == "table" && strings.EqualFold(asText(v[1]), name) {
			if r, ok := v[3].(int64); ok {
				root = uint32(r)
			}
			cols = sqlColumns(asText(v[4]))
			return false
		}
		return true
	})
	if err != nil {
		return err
	}
	if root == 0 || len(cols) == 0 {
		return errors.New("no " + name + " table")
	}
	return db.rows(root, func(_ int64, v []any) bool {
		row := make(map[string]any, len(cols))
		for i, c := range cols {
			if i < len(v) {
				row[c] = v[i]
			} else {
				row[c] = nil // a column added later, not yet in this row
			}
		}
		return fn(row)
	})
}

func asText(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case []byte:
		return string(x)
	}
	return ""
}

func asInt(v any) int64 {
	switch x := v.(type) {
	case int64:
		return x
	case float64:
		return int64(x)
	case string:
		var n int64
		for _, c := range strings.TrimSpace(x) {
			if c < '0' || c > '9' {
				break
			}
			n = n*10 + int64(c-'0')
		}
		return n
	}
	return 0
}

// the column names from a CREATE TABLE statement
func sqlColumns(sql string) []string {
	a, b := strings.Index(sql, "("), strings.LastIndex(sql, ")")
	if a < 0 || b <= a {
		return nil
	}
	body := sql[a+1 : b]
	var parts []string
	depth, start := 0, 0
	var quote rune
	for i, c := range body {
		switch {
		case quote != 0:
			if c == quote {
				quote = 0
			}
		case c == '\'' || c == '"' || c == '`' || c == '[':
			quote = c
			if c == '[' {
				quote = ']'
			}
		case c == '(':
			depth++
		case c == ')':
			depth--
		case c == ',' && depth == 0:
			parts = append(parts, body[start:i])
			start = i + 1
		}
	}
	parts = append(parts, body[start:])
	var cols []string
	for _, p := range parts {
		p = strings.TrimSpace(p)
		f := strings.Fields(p)
		if len(f) == 0 {
			continue
		}
		switch strings.ToUpper(f[0]) {
		case "PRIMARY", "UNIQUE", "CONSTRAINT", "CHECK", "FOREIGN":
			continue
		}
		name := f[0]
		if q := name[0]; q == '"' || q == '`' || q == '[' || q == '\'' {
			end := map[byte]byte{'"': '"', '`': '`', '[': ']', '\'': '\''}[q]
			if k := strings.IndexByte(p[1:], end); k >= 0 {
				name = p[1 : 1+k]
			}
		}
		cols = append(cols, name)
	}
	return cols
}
