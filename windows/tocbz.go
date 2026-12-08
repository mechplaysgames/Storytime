package main

// CBR (RAR) and CB7 (7-Zip) comics are turned into CBZ when they're added: the page and the reader only
// need to know one kind of comic archive. The pictures are copied as they are (stored, not squeezed again,
// as they're already JPEG, PNG or WebP), so nothing is lost and it's quick.

import (
	"archive/zip"
	"bytes"
	"compress/bzip2"
	"compress/flate"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"net/http"
	"os"
	"path"
	"sort"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/nwaples/rardecode/v2"
	"github.com/ulikunitz/xz/lzma"
)

const tocbzMax = 2 << 30 // the biggest comic archive taken in (2 GB)

var (
	errLocked     = errors.New("this comic is password-protected")
	errNotArchive = errors.New("this isn't a RAR, 7-Zip or ZIP comic")
	errNoPages    = errors.New("this comic has no pages in it")
)

// POST /api/tocbz with the archive as the body → the same comic as a CBZ
func tocbzRoute(w http.ResponseWriter, r *http.Request) {
	tmp, err := os.CreateTemp(workDir(), "storytime-comic-*")
	if err != nil {
		send(w, 500, "application/json", jsonErr("Couldn’t make room to unpack the comic."))
		return
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	n, err := io.Copy(tmp, io.LimitReader(r.Body, tocbzMax+1))
	if err != nil {
		send(w, 400, "application/json", jsonErr("The comic didn’t arrive whole. Try again."))
		return
	}
	if n > tocbzMax {
		send(w, 413, "application/json", jsonErr("That comic is over 2 GB — too big to add."))
		return
	}
	// written to disk, not kept in memory: a comic can be hundreds of megabytes
	out, err := os.CreateTemp(workDir(), "storytime-cbz-*")
	if err != nil {
		send(w, 500, "application/json", jsonErr("Couldn’t make room to unpack the comic."))
		return
	}
	defer os.Remove(out.Name())
	defer out.Close()
	if err := toCBZ(tmp, n, out); err != nil {
		send(w, 422, "application/json", jsonErr(sentence(err)))
		return
	}
	w.Header().Set("Content-Type", "application/vnd.comicbook+zip")
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, "", time.Time{}, out)
}

func jsonErr(msg string) []byte {
	b, _ := json.Marshal(map[string]string{"error": msg})
	return b
}

func sentence(err error) string {
	s := err.Error()
	if s == "" {
		return "Couldn’t open this comic."
	}
	s = strings.ToUpper(s[:1]) + s[1:]
	if !strings.HasSuffix(s, ".") {
		s += "."
	}
	return s
}

// toCBZ reads a RAR or 7-Zip archive (a ZIP is passed through) and writes it as a CBZ
func toCBZ(f io.ReaderAt, size int64, out io.Writer) error {
	head := make([]byte, 8)
	if _, err := f.ReadAt(head, 0); err != nil && err != io.EOF {
		return errNotArchive
	}
	switch {
	case bytes.HasPrefix(head, []byte("PK")):
		_, err := io.Copy(out, io.NewSectionReader(f, 0, size))
		return err
	case bytes.HasPrefix(head, []byte("Rar!\x1a\x07")):
		return rarToCBZ(io.NewSectionReader(f, 0, size), out)
	case bytes.HasPrefix(head, []byte("7z\xbc\xaf\x27\x1c")):
		return sevenToCBZ(f, size, out)
	}
	return errNotArchive
}

// comicEntry: what's worth keeping: pictures and ComicInfo.xml, not folders, thumbnails or macOS leftovers
func comicEntry(name string) bool {
	name = strings.ReplaceAll(name, "\\", "/")
	if strings.HasPrefix(name, "__MACOSX/") || strings.Contains(name, "/__MACOSX/") {
		return false
	}
	base := path.Base(name)
	if strings.HasPrefix(base, ".") || strings.EqualFold(base, "thumbs.db") {
		return false
	}
	return true
}

type cbzWriter struct {
	z     *zip.Writer
	seen  map[string]bool
	pages int
}

func newCBZ(out io.Writer) *cbzWriter {
	return &cbzWriter{z: zip.NewWriter(out), seen: map[string]bool{}}
}

func (c *cbzWriter) add(name string, mod time.Time, data io.Reader) error {
	name = strings.TrimLeft(strings.ReplaceAll(name, "\\", "/"), "/")
	if name == "" || !comicEntry(name) || c.seen[name] {
		_, err := io.Copy(io.Discard, data)
		return err
	}
	c.seen[name] = true
	if isPicture(name) {
		c.pages++
	}
	h := &zip.FileHeader{Name: name, Method: zip.Store, Modified: mod}
	if strings.EqualFold(path.Ext(name), ".xml") || strings.EqualFold(path.Ext(name), ".txt") {
		h.Method = zip.Deflate
	}
	w, err := c.z.CreateHeader(h)
	if err != nil {
		return err
	}
	_, err = io.Copy(w, data)
	return err
}

func (c *cbzWriter) close() error {
	if err := c.z.Close(); err != nil {
		return err
	}
	if c.pages == 0 {
		return errNoPages
	}
	return nil
}

func isPicture(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp", ".jxl":
		return true
	}
	return false
}

// ---- RAR (RAR 1.5 to 5, with nwaples/rardecode) ----

func rarToCBZ(r io.Reader, out io.Writer) error {
	rr, err := rardecode.NewReader(r)
	if err != nil {
		return rarErr(err)
	}
	c := newCBZ(out)
	for {
		h, err := rr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return rarErr(err)
		}
		if h.IsDir {
			continue
		}
		if h.Encrypted {
			return errLocked
		}
		if err := c.add(h.Name, h.ModificationTime, rr); err != nil {
			return rarErr(err)
		}
	}
	return c.close()
}

func rarErr(err error) error {
	msg := err.Error()
	switch {
	case errors.Is(err, rardecode.ErrArchivedFileEncrypted), errors.Is(err, rardecode.ErrArchiveEncrypted), strings.Contains(msg, "password"):
		return errLocked
	case errors.Is(err, rardecode.ErrMultiVolume), strings.Contains(msg, "volume"):
		return errors.New("this comic is split into several parts; put them back together into one file first")
	case errors.Is(err, io.ErrUnexpectedEOF):
		return errors.New("this comic file is incomplete (cut off before the end)")
	}
	return fmt.Errorf("couldn’t unpack this RAR comic (%v)", err)
}

// ---- 7-Zip: the archive's own layout, read here; LZMA and LZMA2 with ulikunitz/xz ----

type szCoder struct {
	id    string
	props []byte
	nIn   int
	nOut  int
}

type szFolder struct {
	coders      []szCoder
	bindIn      map[int]bool // in streams fed by another coder
	bindOut     map[int]bool
	packed      []int // in-stream indexes that come from packed streams
	unpackSizes []uint64
	numSubs     int
	subSizes    []uint64
	firstPacked int
	hasCRC      bool
}

type szFile struct {
	name    string
	empty   bool // no data (an empty file or a folder)
	dir     bool
	size    uint64
	modTime time.Time
}

type szArchive struct {
	packPos   uint64
	packSizes []uint64
	folders   []*szFolder
	files     []szFile
}

type szBuf struct {
	b   []byte
	pos int
	err error
}

var errSzBad = errors.New("this 7-Zip comic is damaged or not complete")

func (s *szBuf) byte() byte {
	if s.pos >= len(s.b) {
		s.err = errSzBad
		return 0
	}
	c := s.b[s.pos]
	s.pos++
	return c
}

func (s *szBuf) bytes(n uint64) []byte {
	if n > uint64(len(s.b)-s.pos) {
		s.err = errSzBad
		s.pos = len(s.b)
		return nil
	}
	b := s.b[s.pos : s.pos+int(n)]
	s.pos += int(n)
	return b
}

// 7-Zip's packed numbers: the first byte says how many more bytes follow
func (s *szBuf) num() uint64 {
	first := s.byte()
	mask := byte(0x80)
	var v uint64
	for i := 0; i < 8; i++ {
		if first&mask == 0 {
			high := uint64(first) & (uint64(mask) - 1)
			return v | high<<(8*uint(i))
		}
		v |= uint64(s.byte()) << (8 * uint(i))
		mask >>= 1
	}
	return v
}

func (s *szBuf) small(max uint64) int {
	v := s.num()
	if v > max {
		s.err = errSzBad
		return 0
	}
	return int(v)
}

// (copied out first: the bytes are a window on the header, never to be written over)
func (s *szBuf) u32() uint32 {
	var b [4]byte
	copy(b[:], s.bytes(4))
	return binary.LittleEndian.Uint32(b[:])
}

func (s *szBuf) u64() uint64 {
	var b [8]byte
	copy(b[:], s.bytes(8))
	return binary.LittleEndian.Uint64(b[:])
}

func (s *szBuf) bits(n int) []bool {
	out := make([]bool, n)
	var cur, mask byte
	for i := range out {
		if mask == 0 {
			cur, mask = s.byte(), 0x80
		}
		out[i] = cur&mask != 0
		mask >>= 1
	}
	return out
}

func (s *szBuf) bitsOrAll(n int) []bool {
	if s.byte() != 0 {
		out := make([]bool, n)
		for i := range out {
			out[i] = true
		}
		return out
	}
	return s.bits(n)
}

func (s *szBuf) digests(n int) []bool {
	def := s.bitsOrAll(n)
	for _, d := range def {
		if d {
			s.u32()
		}
	}
	return def
}

const (
	szEnd = iota
	szHeader
	szArchiveProps
	szAdditionalStreams
	szMainStreams
	szFilesInfo
	szPackInfo
	szUnpackInfo
	szSubStreams
	szSize
	szCRC
	szFolderID
	szCodersUnpackSize
	szNumUnpackStream
	szEmptyStream
	szEmptyFile
	szAnti
	szName
	szCTime
	szATime
	szMTime
	szWinAttrs
	szComment
	szEncodedHeader
	szStartPos
	szDummy
)

const szLimit = 1 << 20 // no real comic has more folders, coders or files than this

func sevenToCBZ(f io.ReaderAt, size int64, out io.Writer) error {
	sig := make([]byte, 32)
	if _, err := f.ReadAt(sig, 0); err != nil {
		return errSzBad
	}
	off, hsize := binary.LittleEndian.Uint64(sig[12:]), binary.LittleEndian.Uint64(sig[20:])
	if hsize == 0 {
		return errNoPages // an empty archive
	}
	if off > uint64(size) || hsize > uint64(size)-32-off || hsize > 64<<20 {
		return errSzBad
	}
	hb := make([]byte, hsize)
	if _, err := f.ReadAt(hb, int64(32+off)); err != nil {
		return errSzBad
	}
	if crc32.ChecksumIEEE(hb) != binary.LittleEndian.Uint32(sig[28:]) {
		return errSzBad
	}
	// the list of files is usually itself packed: unpack it first
	for tries := 0; ; tries++ {
		s := &szBuf{b: hb}
		id := s.byte()
		if id == szHeader {
			break
		}
		if id != szEncodedHeader || tries > 3 {
			return errSzBad
		}
		a := &szArchive{}
		readStreams(s, a)
		if s.err != nil || len(a.folders) == 0 {
			return errSzBad
		}
		var buf bytes.Buffer
		if err := a.unpack(f, size, 0, &buf); err != nil {
			return err
		}
		hb = buf.Bytes()
	}
	s := &szBuf{b: hb, pos: 1}
	a := &szArchive{}
	for s.err == nil {
		switch s.byte() {
		case szEnd:
			goto read
		case szArchiveProps:
			for s.err == nil && s.byte() != 0 {
				s.bytes(s.num())
			}
		case szAdditionalStreams:
			readStreams(s, &szArchive{})
		case szMainStreams:
			readStreams(s, a)
		case szFilesInfo:
			readFiles(s, a)
		default:
			return errSzBad
		}
	}
read:
	if s.err != nil {
		return s.err
	}
	// files with data take their turn from the folders, in order
	c := newCBZ(out)
	fi := 0
	next := func() *szFile {
		for fi < len(a.files) && a.files[fi].empty {
			fi++
		}
		if fi >= len(a.files) {
			return nil
		}
		fi++
		return &a.files[fi-1]
	}
	for i, fo := range a.folders {
		pr, pw := io.Pipe()
		go func(i int) { pw.CloseWithError(a.unpack(f, size, i, pw)) }(i)
		for j := 0; j < fo.numSubs; j++ {
			file := next()
			n := fo.subSizes[j]
			name := ""
			mod := time.Time{}
			if file != nil {
				name, mod = file.name, file.modTime
			}
			lr := io.LimitReader(pr, int64(n))
			var err error
			if file == nil || file.dir {
				_, err = io.Copy(io.Discard, lr)
			} else {
				err = c.add(name, mod, lr)
			}
			if err == nil && lr.(*io.LimitedReader).N > 0 {
				err = errSzBad
			}
			if err != nil {
				pr.CloseWithError(err)
				return unwrapSz(err)
			}
		}
		pr.Close()
	}
	return c.close()
}

func unwrapSz(err error) error {
	if errors.Is(err, errLocked) || errors.Is(err, errSzBad) || errors.Is(err, errNoPages) {
		return err
	}
	if strings.HasPrefix(err.Error(), "this ") {
		return err
	}
	return fmt.Errorf("couldn’t unpack this 7-Zip comic (%v)", err)
}

func readStreams(s *szBuf, a *szArchive) {
	for s.err == nil {
		switch s.byte() {
		case szEnd:
			return
		case szPackInfo:
			a.packPos = s.num()
			n := s.small(szLimit)
			for s.err == nil {
				id := s.byte()
				if id == szEnd {
					break
				}
				switch id {
				case szSize:
					a.packSizes = make([]uint64, n)
					for i := range a.packSizes {
						a.packSizes[i] = s.num()
					}
				case szCRC:
					s.digests(n)
				default:
					s.bytes(s.num())
				}
			}
		case szUnpackInfo:
			if s.byte() != szFolderID {
				s.err = errSzBad
				return
			}
			n := s.small(szLimit)
			if s.byte() != 0 {
				s.err = errSzBad
				return
			}
			a.folders = make([]*szFolder, n)
			packed := 0
			for i := range a.folders {
				a.folders[i] = readFolder(s)
				a.folders[i].firstPacked = packed
				packed += len(a.folders[i].packed)
				a.folders[i].numSubs = 1
			}
			if s.byte() != szCodersUnpackSize {
				s.err = errSzBad
				return
			}
			for _, fo := range a.folders {
				outs := 0
				for _, c := range fo.coders {
					outs += c.nOut
				}
				fo.unpackSizes = make([]uint64, outs)
				for j := range fo.unpackSizes {
					fo.unpackSizes[j] = s.num()
				}
			}
			for s.err == nil {
				id := s.byte()
				if id == szEnd {
					break
				}
				if id == szCRC {
					for j, d := range s.digests(n) {
						a.folders[j].hasCRC = d
					}
				} else {
					s.bytes(s.num())
				}
			}
			for _, fo := range a.folders {
				fo.subSizes = []uint64{fo.size()}
			}
		case szSubStreams:
			id := s.byte()
			if id == szNumUnpackStream {
				for _, fo := range a.folders {
					fo.numSubs = s.small(szLimit)
				}
				id = s.byte()
			}
			for _, fo := range a.folders {
				fo.subSizes = make([]uint64, fo.numSubs)
				if fo.numSubs == 0 {
					continue
				}
				var sum uint64
				if id == szSize {
					for j := 0; j < fo.numSubs-1; j++ {
						fo.subSizes[j] = s.num()
						sum += fo.subSizes[j]
					}
				}
				if sum > fo.size() {
					s.err = errSzBad
					return
				}
				fo.subSizes[fo.numSubs-1] = fo.size() - sum
			}
			if id == szSize {
				id = s.byte()
			}
			for s.err == nil && id != szEnd {
				if id == szCRC {
					unknown := 0
					for _, fo := range a.folders {
						if fo.numSubs != 1 || !fo.hasCRC {
							unknown += fo.numSubs
						}
					}
					s.digests(unknown)
				} else {
					s.bytes(s.num())
				}
				id = s.byte()
			}
		default:
			s.err = errSzBad
			return
		}
	}
}

func readFolder(s *szBuf) *szFolder {
	fo := &szFolder{bindIn: map[int]bool{}, bindOut: map[int]bool{}}
	n := s.small(64)
	ins, outs := 0, 0
	for i := 0; i < n && s.err == nil; i++ {
		flags := s.byte()
		c := szCoder{id: string(s.bytes(uint64(flags & 0x0f))), nIn: 1, nOut: 1}
		if flags&0x10 != 0 {
			c.nIn, c.nOut = s.small(64), s.small(64)
		}
		if flags&0x20 != 0 {
			c.props = s.bytes(s.num())
		}
		if flags&0x80 != 0 {
			s.err = errSzBad
		}
		ins += c.nIn
		outs += c.nOut
		fo.coders = append(fo.coders, c)
	}
	for i := 0; i < outs-1 && s.err == nil; i++ {
		fo.bindIn[s.small(64)] = true
		fo.bindOut[s.small(64)] = true
	}
	np := ins - (outs - 1)
	if np == 1 {
		for i := 0; i < ins; i++ {
			if !fo.bindIn[i] {
				fo.packed = append(fo.packed, i)
				break
			}
		}
	} else {
		for i := 0; i < np && s.err == nil; i++ {
			fo.packed = append(fo.packed, s.small(64))
		}
	}
	return fo
}

// the folder's final output: the one out stream no other coder takes in
func (fo *szFolder) size() uint64 {
	for i := len(fo.unpackSizes) - 1; i >= 0; i-- {
		if !fo.bindOut[i] {
			return fo.unpackSizes[i]
		}
	}
	return 0
}

func readFiles(s *szBuf, a *szArchive) {
	n := s.small(szLimit)
	a.files = make([]szFile, n)
	var empty []bool
	nEmpty := 0
	for s.err == nil {
		id := s.byte()
		if id == szEnd {
			break
		}
		sz := s.num()
		data := &szBuf{b: s.bytes(sz)}
		if s.err != nil {
			return
		}
		switch id {
		case szEmptyStream:
			empty = data.bits(n)
			nEmpty = 0
			for i, e := range empty {
				a.files[i].empty = e
				a.files[i].dir = e // until kEmptyFile says it's an empty file
				if e {
					nEmpty++
				}
			}
		case szEmptyFile:
			ef := data.bits(nEmpty)
			k := 0
			for i := range a.files {
				if a.files[i].empty {
					if k < len(ef) && ef[k] {
						a.files[i].dir = false
					}
					k++
				}
			}
		case szName:
			if data.byte() != 0 {
				s.err = errSzBad
				return
			}
			rest := data.b[data.pos:]
			for i := range a.files {
				var u []uint16
				for len(rest) >= 2 {
					c := binary.LittleEndian.Uint16(rest)
					rest = rest[2:]
					if c == 0 {
						break
					}
					u = append(u, c)
				}
				a.files[i].name = string(utf16.Decode(u))
			}
		case szMTime:
			def := data.bitsOrAll(n)
			if data.byte() != 0 {
				continue
			}
			for i, d := range def {
				if d {
					t := data.u64()
					if data.err == nil && t > 116444736000000000 {
						a.files[i].modTime = time.Unix(0, int64(t-116444736000000000)*100)
					}
				}
			}
		}
	}
}

// unpack one folder into w
func (a *szArchive) unpack(f io.ReaderAt, size int64, i int, w io.Writer) error {
	fo := a.folders[i]
	if len(fo.coders) != 1 || len(fo.packed) != 1 {
		for _, c := range fo.coders {
			if c.id == "\x06\xf1\x07\x01" {
				return errLocked
			}
		}
		return errors.New("this 7-Zip comic uses a kind of packing Storytime can't open; repack it as a CBZ (or CB7 with LZMA2)")
	}
	pos := 32 + a.packPos
	for j := 0; j < fo.firstPacked && j < len(a.packSizes); j++ {
		pos += a.packSizes[j]
	}
	if fo.firstPacked >= len(a.packSizes) {
		return errSzBad
	}
	psize := a.packSizes[fo.firstPacked]
	if pos > uint64(size) || psize > uint64(size)-pos {
		return errSzBad
	}
	src := io.NewSectionReader(f, int64(pos), int64(psize))
	usize := fo.size()
	c := fo.coders[0]
	var r io.Reader
	switch c.id {
	case "\x00": // stored
		r = src
	case "\x03\x01\x01": // LZMA
		if len(c.props) < 5 {
			return errSzBad
		}
		hdr := make([]byte, 13)
		copy(hdr, c.props[:5])
		binary.LittleEndian.PutUint64(hdr[5:], usize)
		lr, err := lzma.ReaderConfig{}.NewReader(io.MultiReader(bytes.NewReader(hdr), src))
		if err != nil {
			return unwrapSz(err)
		}
		r = lr
	case "\x21": // LZMA2
		if len(c.props) < 1 || c.props[0] > 40 {
			return errSzBad
		}
		dict := 0x7fffffff
		if p := c.props[0]; p < 40 {
			dict = (2 | int(p&1)) << (p/2 + 11)
		}
		if dict < lzma.MinDictCap {
			dict = lzma.MinDictCap
		}
		lr, err := lzma.Reader2Config{DictCap: dict}.NewReader2(src)
		if err != nil {
			return unwrapSz(err)
		}
		r = lr
	case "\x04\x01\x08": // Deflate
		r = flate.NewReader(src)
	case "\x04\x02\x02": // BZip2
		r = bzip2.NewReader(src)
	case "\x06\xf1\x07\x01":
		return errLocked
	default:
		return errors.New("this 7-Zip comic uses a kind of packing Storytime can't open; repack it as a CBZ (or CB7 with LZMA2)")
	}
	n, err := io.Copy(w, io.LimitReader(r, int64(usize)))
	if err != nil {
		return err
	}
	if uint64(n) != usize {
		return errSzBad
	}
	return nil
}

// the files in an archive, sorted the way the reader will show them (for tests)
func cbzNames(b []byte) []string {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		return nil
	}
	var out []string
	for _, f := range z.File {
		out = append(out, f.Name)
	}
	sort.Strings(out)
	return out
}
