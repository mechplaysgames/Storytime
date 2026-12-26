package main

// Two devices changing the same book. A page sends only what it changed in a book (a "patch": the fields, and in
// the lists only the entries), so a rating given on the computer and a page turned on a phone are both kept. "_sync"
// in db.json records when each entry last changed, and when each of its fields did, so that a change made offline
// and sent later, or a sync app's conflict copy, only replaces what is older than it.

import (
	"bytes"
	"encoding/json"
	"errors"
	"sort"
	"strconv"
	"strings"
	"time"
)

// syncMark: when an entry last changed (ms), 1 if it was deleted, and for a book changed piece by piece, F:
//
//	""              when the entry was last written whole (what a field not named here goes back to)
//	"rating"        when that field changed
//	"hl:abc"        when that entry of a list changed, or, below zero, when it was taken out
//
// It's written as [time, deleted] or [time, deleted, {…}]. Versions before this read the first two and ignore the rest.
type syncMark struct {
	T, Del int64
	F      map[string]int64
}

func (m syncMark) MarshalJSON() ([]byte, error) {
	b := append(strconv.AppendInt([]byte{'['}, m.T, 10), ',')
	b = strconv.AppendInt(b, m.Del, 10)
	if len(m.F) > 0 {
		f, err := json.Marshal(m.F)
		if err != nil {
			return nil, err
		}
		b = append(append(b, ','), f...)
	}
	return append(b, ']'), nil
}

func (m *syncMark) UnmarshalJSON(b []byte) error {
	*m = syncMark{}
	b = bytes.TrimSpace(b)
	if len(b) < 2 || b[0] != '[' {
		return errors.New("not a mark")
	}
	in, rest := b[1:len(b)-1], []byte(nil)
	if i := bytes.IndexByte(in, '{'); i >= 0 {
		in, rest = in[:i], in[i:]
	}
	for i, p := range bytes.Split(in, []byte{','}) {
		if p = bytes.TrimSpace(p); i < 2 && len(p) > 0 {
			n, err := strconv.ParseInt(string(p), 10, 64)
			if err != nil {
				return err
			}
			if i == 0 {
				m.T = n
			} else {
				m.Del = n
			}
		}
	}
	if rest != nil {
		return json.Unmarshal(rest, &m.F)
	}
	return nil
}

// when the entry was last written whole
func (m syncMark) base() int64 {
	if m.F == nil {
		return m.T
	}
	return m.F[""]
}

// when one of its fields last changed
func (m syncMark) field(f string) int64 {
	if t, ok := m.F[f]; ok {
		return t
	}
	return m.base()
}

func age(t int64) int64 {
	if t < 0 {
		return -t
	}
	return t
}

// the marks for entries of lists would otherwise pile up for good: past 200, those older than three months go
func (m *syncMark) prune() {
	if len(m.F) <= 200 {
		return
	}
	old := m.T - 90*24*3600*1000
	for k, t := range m.F {
		if strings.Contains(k, ":") && age(t) < old {
			delete(m.F, k)
		}
	}
}

// the lists in a book that are joined entry by entry, and what tells one entry from another
// (web/shim.js has the same list: LISTS)
var bookLists = map[string]string{"hl": "id", "bm": "id", "thoughts": "id", "abm": "id", "log": "d", "reads": "f", "sessions": ""}

func isBook(path string) bool {
	return strings.HasPrefix(path, "books/") || (strings.HasPrefix(path, "pf/") && strings.Contains(path, "/books/"))
}

func itemKey(list string, item json.RawMessage) string {
	m := asObj(item)
	if m == nil {
		return ""
	}
	if f := bookLists[list]; f != "" {
		var s string
		if json.Unmarshal(m[f], &s) != nil {
			return ""
		}
		return s
	}
	// a reading session: the reader keeps one for each day and adds to it; the timer makes a new one each time
	raw := func(k string) string {
		if v, ok := m[k]; ok {
			return string(v)
		}
		return "null"
	}
	var d string
	json.Unmarshal(m["d"], &d)
	if _, ok := m["r"]; ok {
		return d + "|r"
	}
	return d + "|" + raw("m") + "|" + raw("p0") + "|" + raw("p1")
}

// one day's reading in the reader, as two devices have it: the longer time, and as far as either got
func joinSession(a, b json.RawMessage) json.RawMessage {
	x, y := asObj(a), asObj(b)
	if x == nil || y == nil {
		return b
	}
	num := func(m map[string]json.RawMessage, k string) (float64, bool) {
		var f *float64
		if json.Unmarshal(m[k], &f) != nil || f == nil {
			return 0, false
		}
		return *f, true
	}
	pick := func(k string, more bool) {
		p, okp := num(x, k)
		q, okq := num(y, k)
		if okp && (!okq || (more && p > q) || (!more && p < q)) {
			y[k] = x[k]
		}
	}
	pick("m", true)
	pick("p0", false)
	pick("p1", true)
	out, _ := json.Marshal(y)
	return out
}

func listOf(v json.RawMessage) []json.RawMessage {
	var l []json.RawMessage
	json.Unmarshal(v, &l)
	return l
}

func sortList(list string, l []json.RawMessage) {
	if list != "log" && list != "reads" && list != "sessions" {
		return // in the order they were made
	}
	f := map[string]string{"log": "d", "reads": "f", "sessions": "d"}[list]
	day := func(i int) string { var s string; json.Unmarshal(asObj(l[i])[f], &s); return s }
	sort.SliceStable(l, func(i, j int) bool { return day(i) < day(j) })
}

func putList(doc map[string]json.RawMessage, list string, l []json.RawMessage) {
	sortList(list, l)
	if l == nil {
		l = []json.RawMessage{}
	}
	doc[list], _ = json.Marshal(l)
}

func statusOf(doc map[string]json.RawMessage) string {
	var s string
	json.Unmarshal(doc["status"], &s)
	return s
}

type listPatch struct {
	Set []json.RawMessage `json:"set"`
	Del []string          `json:"del"`
}

type patch struct {
	Data  map[string]json.RawMessage // fields and their new values
	Gone  []string                   // fields taken out
	Lists map[string]listPatch       // entries put in, changed or taken out
	St    string                     // the book's status where the change was made
}

// just the fields this is true for
func (p patch) only(ok func(string) bool) patch {
	q := patch{Data: map[string]json.RawMessage{}, Lists: map[string]listPatch{}, St: p.St}
	for k, v := range p.Data {
		if ok(k) {
			q.Data[k] = v
		}
	}
	for _, k := range p.Gone {
		if ok(k) {
			q.Gone = append(q.Gone, k)
		}
	}
	for k, v := range p.Lists {
		if ok(k) {
			q.Lists[k] = v
		}
	}
	return q
}

func (p patch) empty() bool { return len(p.Data)+len(p.Gone)+len(p.Lists) == 0 }

// put a change made at ts into a book, except for what has changed since; returns the book's new mark
func (p patch) apply(doc map[string]json.RawMessage, m syncMark, ts int64) (syncMark, bool) {
	if m.F == nil {
		m.F = map[string]int64{"": m.T}
	}
	if ts < m.base() {
		return m, false // the whole book was written after this change (a backup was restored)
	}
	all, skip := true, map[string]bool{}
	if _, sets := p.Data["status"]; !sets && p.St != "read" && statusOf(doc) == "read" {
		// finished on another device meanwhile: a page turned here doesn't take it back to that page
		skip["progress"], skip["mode"] = true, true
	}
	for k, v := range p.Data {
		if skip[k] || m.field(k) > ts {
			all = false
			continue
		}
		doc[k] = v
		m.F[k] = ts
	}
	for _, k := range p.Gone {
		if m.field(k) <= ts {
			delete(doc, k)
			m.F[k] = ts
		} else {
			all = false
		}
	}
	for list, lp := range p.Lists {
		if _, ok := bookLists[list]; !ok {
			continue
		}
		cur := listOf(doc[list])
		at := map[string]int{}
		for i, x := range cur {
			at[itemKey(list, x)] = i
		}
		out := map[int]bool{}
		for _, k := range lp.Del {
			if mk := list + ":" + k; age(m.F[mk]) <= ts {
				if i, ok := at[k]; ok {
					out[i] = true
					delete(at, k)
				}
				m.F[mk] = -ts
			} else {
				all = false
			}
		}
		for _, x := range lp.Set {
			k := itemKey(list, x)
			mk := list + ":" + k
			if k == "" {
				continue
			}
			i, have := at[k]
			if have && list == "sessions" {
				cur[i] = joinSession(cur[i], x)
				all = all && bytes.Equal(cur[i], joinSession(x, x))
				continue
			}
			if age(m.F[mk]) > ts {
				all = false
				continue // changed or taken out since
			}
			if have {
				if !bytes.Equal(cur[i], x) {
					cur[i] = x
					m.F[mk] = ts
				}
				continue
			}
			at[k] = len(cur)
			cur = append(cur, x)
			// back again (Undo), or named by its day, so another copy of the library may add the same one
			if m.F[mk] < 0 || list == "log" || list == "reads" {
				m.F[mk] = ts
			}
		}
		left := make([]json.RawMessage, 0, len(cur))
		for i, x := range cur {
			if !out[i] {
				left = append(left, x)
			}
		}
		putList(doc, list, left)
		if m.field(list) < ts {
			m.F[list] = ts
		}
	}
	if ts > m.T {
		m.T = ts
	}
	m.Del = 0
	m.prune()
	return m, all
}

// two copies of one book, each perhaps changed since they were the same: every field from the copy that changed it
// last, and the lists joined
func mergeBook(a, b json.RawMessage, ma, mb syncMark) (json.RawMessage, syncMark) {
	x, y := asObj(a), asObj(b)
	if x == nil || y == nil {
		if mb.T > ma.T {
			return b, mb
		}
		return a, ma
	}
	base := ma.base()
	if t := mb.base(); t < base {
		base = t
	}
	m := syncMark{T: ma.T, F: map[string]int64{"": base}}
	if mb.T > m.T {
		m.T = mb.T
	}
	names := map[string]bool{}
	for _, d := range []map[string]json.RawMessage{x, y} {
		for k := range d {
			names[k] = true
		}
	}
	for _, f := range []map[string]int64{ma.F, mb.F} {
		for k, t := range f {
			if k == "" {
				continue
			}
			if !strings.Contains(k, ":") {
				names[k] = true
			} else if age(t) > age(m.F[k]) {
				m.F[k] = t
			}
		}
	}
	out := map[string]json.RawMessage{}
	theirs := func(k string) bool { return mb.field(k) > ma.field(k) }
	// how far you've got goes with the copy that finished the book
	from := theirs
	if sx, sy := statusOf(x), statusOf(y); sx != sy {
		if theirs("status") && sy == "read" || !theirs("status") && sx == "read" {
			from = func(k string) bool {
				if k == "progress" || k == "mode" {
					return theirs("status")
				}
				return theirs(k)
			}
		}
	}
	for k := range names {
		t := ma.field(k)
		if u := mb.field(k); u > t {
			t = u
		}
		if t != base {
			m.F[k] = t
		}
		if _, list := bookLists[k]; list {
			if l := mergeList(k, x[k], y[k], ma, mb); l != nil {
				putList(out, k, l)
				continue
			}
		}
		src := x
		if from(k) {
			src = y
		}
		if v, ok := src[k]; ok {
			out[k] = v
		}
	}
	raw, _ := json.Marshal(out)
	return raw, m
}

func mergeList(list string, a, b json.RawMessage, ma, mb syncMark) []json.RawMessage {
	if len(a) == 0 && len(b) == 0 {
		return nil
	}
	la, lb := listOf(a), listOf(b)
	inB := map[string]json.RawMessage{}
	for _, x := range lb {
		inB[itemKey(list, x)] = x
	}
	// an entry only one copy has: new there, unless the other took it out, or was written whole after all of this one
	keep := func(k string, mine, other syncMark) bool {
		mk := list + ":" + k
		if t := other.F[mk]; t < 0 && -t >= age(mine.F[mk]) {
			return false
		}
		return other.base() <= mine.T
	}
	out, seen := []json.RawMessage{}, map[string]bool{}
	for _, x := range la {
		k := itemKey(list, x)
		seen[k] = true
		y, both := inB[k]
		if !both {
			if keep(k, ma, mb) {
				out = append(out, x)
			}
			continue
		}
		mk := list + ":" + k
		ta, tb := age(ma.F[mk]), age(mb.F[mk])
		switch {
		case list == "sessions":
			x = joinSession(x, y)
		case tb > ta || (tb == ta && mb.field(list) > ma.field(list)):
			x = y
		}
		out = append(out, x)
	}
	for _, y := range lb {
		if k := itemKey(list, y); !seen[k] && keep(k, mb, ma) {
			out = append(out, y)
		}
	}
	return out
}

// the marks of the open library, read once and kept: with thousands of books that's most of the work of a small save
var markCache struct {
	raw json.RawMessage
	m   map[string]syncMark
}

// call with mu held, and finish with keepMarks once they're saved: until then the kept ones don't count
func takeMarks() map[string]syncMark {
	raw, m := db[syncKey], markCache.m
	same := m != nil && len(raw) > 0 && len(raw) == len(markCache.raw) && &raw[0] == &markCache.raw[0]
	markCache.raw, markCache.m = nil, nil
	if same {
		return m
	}
	return syncMarks(db)
}

func keepMarks(m map[string]syncMark) { markCache.raw, markCache.m = db[syncKey], m }

// one page's patch, as changes to the library: this person's own fields and the shared ones are kept apart
// (call with mu held)
func routePatch(pid, path string, p patch) map[string]patch {
	if len(path) > 600 || !strings.HasPrefix(path, "books/") || db[path] == nil {
		return nil
	}
	if pid == "main" || !peopleOn() {
		return map[string]patch{path: p}
	}
	cur, kid := asObj(db[path]), isKid(pid)
	if kid && string(cur["kids"]) != "true" {
		return nil
	}
	out := map[string]patch{}
	if q := p.only(func(k string) bool { return personalField[k] }); !q.empty() {
		out["pf/"+pid+"/"+path] = q
	}
	if q := p.only(func(k string) bool { return !personalField[k] }); !kid && !q.empty() {
		out[path] = q
	}
	return out
}

// put a patch into the library (call with mu held); false if there was nothing to put it in
func patchDB(path string, p patch, marks map[string]syncMark, ts int64) (all bool) {
	m := marks[path]
	doc := map[string]json.RawMessage{}
	if raw, ok := db[path]; ok {
		if doc = asObj(raw); doc == nil {
			return false
		}
	} else if m.Del != 0 && m.T > ts {
		return false
	}
	if m.Del != 0 {
		m = syncMark{}
	}
	m, all = p.apply(doc, m, ts)
	db[path], _ = json.Marshal(doc)
	marks[path] = m
	return all
}

// every entry of the library replaced by these (a copy from another day): it counts as a change made now, so
// it also wins on a phone or another computer that still has what was here (call with mu held)
func replaceDB(docs map[string]json.RawMessage) bool {
	before, marks, now := db, syncMarks(db), time.Now().UnixMilli()
	next := make(map[string]json.RawMessage, len(docs))
	for k, v := range docs {
		if k != syncKey {
			next[k] = v
			marks[k] = syncMark{T: now}
		}
	}
	for k := range db {
		if _, ok := next[k]; !ok && k != syncKey {
			marks[k] = syncMark{T: now, Del: 1}
		}
	}
	next[syncKey], _ = json.Marshal(marks)
	db = next
	if !saveDB() {
		db = before
		return false
	}
	ext++
	return true
}
