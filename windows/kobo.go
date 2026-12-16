package main

// A Kobo e-reader plugged in by USB shows up as a drive with a .kobo folder. Books are sent to a
// Storytime folder on it, and what's been read on it (finished, how far, highlights and notes) is read
// back from its own database, .kobo/KoboReader.sqlite.

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/user"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const koboFolder = "Storytime" // where sent books go on the Kobo

var koboMu sync.Mutex

type koboDev struct {
	Path  string `json:"path"`
	Name  string `json:"name"`
	Free  int64  `json:"free"`
	Total int64  `json:"total"`
}

func isKobo(p string) bool {
	st, err := os.Stat(filepath.Join(p, ".kobo", "KoboReader.sqlite"))
	return err == nil && st.Mode().IsRegular()
}

// every Kobo plugged in now
func koboFind() []koboDev {
	var out []koboDev
	seen := map[string]bool{}
	roots := koboRoots()
	if v := os.Getenv("STORYTIME_KOBO_ROOTS"); v != "" { // tests: a pretend drive folder
		roots = mountsUnder(filepath.SplitList(v)...)
	}
	for _, p := range roots {
		if seen[p] || !isKobo(p) {
			continue
		}
		seen[p] = true
		free, total := diskFree(p)
		name := filepath.Base(p)
		if name == "" || name == "." || name == string(filepath.Separator) {
			name = p
		}
		out = append(out, koboDev{Path: p, Name: name, Free: free, Total: total})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out
}

// the drives mounted in these places: each folder in them, and for the one named after you (as in
// /run/media/<you>/KOBOeReader), the folders in that. Nothing deeper: a drive's own folders aren't looked through.
func mountsUnder(bases ...string) []string {
	me := os.Getenv("USER")
	if u, err := user.Current(); err == nil {
		me = u.Username
	}
	var out []string
	for _, b := range bases {
		ents, err := os.ReadDir(b)
		if err != nil {
			continue
		}
		for _, e := range ents {
			p := filepath.Join(b, e.Name())
			if !e.IsDir() && e.Type()&os.ModeSymlink == 0 {
				continue
			}
			if me != "" && e.Name() == me {
				if sub, err := os.ReadDir(p); err == nil {
					for _, s := range sub {
						if s.IsDir() {
							out = append(out, filepath.Join(p, s.Name()))
						}
					}
				}
				continue
			}
			out = append(out, p)
		}
	}
	return out
}

// the Kobo a request names, if it really is one plugged in now (never any other folder)
func koboByPath(p string) (koboDev, bool) {
	for _, d := range koboFind() {
		if d.Path == p {
			return d, true
		}
	}
	return koboDev{}, false
}

var unsafeName = regexp.MustCompile(`[\x00-\x1f<>:"/\\|?*]+`)
var bookExt = regexp.MustCompile(`(?i)(\.kepub)?\.(epub|cbz|cbr|cb7|pdf|txt)$`)

// a file name that every Kobo (FAT32) and every computer accepts
func koboFileName(name, kind string) string {
	ext := map[string]string{"epub": ".epub", "kepub": ".kepub.epub", "cbz": ".cbz", "pdf": ".pdf", "txt": ".txt"}[kind]
	base := strings.TrimSpace(unsafeName.ReplaceAllString(name, " "))
	base = bookExt.ReplaceAllString(base, "")
	base = strings.Trim(strings.Join(strings.Fields(base), " "), ". ")
	for len(base) > 120 {
		_, w := utf8.DecodeLastRuneInString(base)
		base = base[:len(base)-w]
	}
	if base == "" {
		base = "Book"
	}
	return base + ext
}

type koboManifest map[string]string // file name in the Storytime folder → book id

func readManifest(dev string) koboManifest {
	m := koboManifest{}
	b, err := os.ReadFile(filepath.Join(dev, koboFolder, ".storytime.json"))
	if err == nil {
		json.Unmarshal(b, &m)
	}
	return m
}

type koboItem struct {
	ID    string `json:"id"`    // the book
	Blob  string `json:"blob"`  // its file
	Name  string `json:"name"`  // what to call it ("Author - Title")
	Kind  string `json:"kind"`  // epub, cbz, pdf, txt
	Kepub bool   `json:"kepub"` // send an EPUB as a Kobo EPUB
}

func koboSend(dev koboDev, items []koboItem) map[string]any {
	dir := filepath.Join(dev.Path, koboFolder)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return map[string]any{"error": "Couldn’t write to the Kobo. Is it still plugged in?"}
	}
	man := readManifest(dev.Path)
	sent, already := 0, 0
	var failed []string
	for _, it := range items {
		if !idRe.MatchString(it.Blob) || it.Kind == "" || koboFileName("x", it.Kind) == "x" {
			failed = append(failed, it.Name)
			continue
		}
		src := filepath.Join(blobDir, it.Blob)
		kind := it.Kind
		var kep []byte
		if kind == "epub" && it.Kepub {
			// sent before as a plain EPUB: it stays, so the Kobo keeps your place in it
			if old := onKobo(man, dir, it.ID, ".epub"); old != "" && !strings.HasSuffix(old, ".kepub.epub") {
				already++
				continue
			}
			if b, err := readBook(src); err == nil {
				var buf bytes.Buffer
				if kepubEPUB(b, &buf) == nil {
					kep, kind = buf.Bytes(), "kepub"
				}
			}
		}
		name := koboFileName(it.Name, kind)
		// a different book of the same name already there: this one gets a number
		for n := 2; man[name] != "" && man[name] != it.ID && n < 100; n++ {
			name = koboFileName(it.Name+" ("+strconv.Itoa(n)+")", kind)
		}
		var size int64
		var err error
		if kep != nil {
			size = int64(len(kep))
		} else if size, err = bookFileSize(src); err != nil {
			failed = append(failed, it.Name)
			continue
		}
		dst := filepath.Join(dir, name)
		if dst2, err := os.Stat(dst); err == nil && dst2.Size() == size {
			already++
			man[name] = it.ID
			continue
		}
		if kep != nil {
			err = writeSafe(bytes.NewReader(kep), dst)
		} else {
			err = sendBookFile(src, dst)
		}
		if err != nil {
			failed = append(failed, it.Name)
			continue
		}
		man[name] = it.ID
		sent++
	}
	if b, err := json.MarshalIndent(man, "", " "); err == nil {
		os.WriteFile(filepath.Join(dir, ".storytime.json"), b, 0o644)
	}
	free, _ := diskFree(dev.Path)
	return map[string]any{"sent": sent, "already": already, "failed": failed, "free": free}
}

// the file a book was sent as before, if it's still on the Kobo
func onKobo(man koboManifest, dir, id, suffix string) string {
	for name, bid := range man {
		if bid == id && strings.HasSuffix(name, suffix) {
			if _, err := os.Stat(filepath.Join(dir, name)); err == nil {
				return name
			}
		}
	}
	return ""
}

// the whole book, for books small enough to rework in memory
func readBook(src string) ([]byte, error) {
	r, err := openBookFile(src)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	b, err := io.ReadAll(io.LimitReader(r, 300<<20+1))
	if err == nil && len(b) > 300<<20 {
		return nil, errNoKepub
	}
	return b, err
}

// A book file as it's kept: EPUBs added outside the desktop apps are stored as text (a line saying so, then
// the EPUB in base64); everything else as it is.
const epubTag = "STORYTIME-EPUB-BASE64\n"

// openBookFile gives the book's real bytes, unwrapping a stored-as-text EPUB
func openBookFile(src string) (io.ReadCloser, error) {
	f, err := os.Open(src)
	if err != nil {
		return nil, err
	}
	head := make([]byte, len(epubTag))
	n, _ := io.ReadFull(f, head)
	if string(head[:n]) != epubTag {
		if _, err := f.Seek(0, io.SeekStart); err != nil {
			f.Close()
			return nil, err
		}
		return f, nil
	}
	return struct {
		io.Reader
		io.Closer
	}{base64.NewDecoder(base64.StdEncoding, noSpace{f}), f}, nil
}

// the size of the book's real bytes
func bookFileSize(src string) (int64, error) {
	r, err := openBookFile(src)
	if err != nil {
		return 0, err
	}
	defer r.Close()
	if f, ok := r.(*os.File); ok {
		st, err := f.Stat()
		if err != nil {
			return 0, err
		}
		return st.Size(), nil
	}
	return io.Copy(io.Discard, r)
}

// noSpace drops line breaks and spaces (base64 text may be wrapped)
type noSpace struct{ r io.Reader }

func (n noSpace) Read(p []byte) (int, error) {
	for {
		k, err := n.r.Read(p)
		j := 0
		for _, c := range p[:k] {
			if c != '\n' && c != '\r' && c != ' ' && c != '\t' {
				p[j] = c
				j++
			}
		}
		if j > 0 || err != nil {
			return j, err
		}
	}
}

func sendBookFile(src, dst string) error {
	in, err := openBookFile(src)
	if err != nil {
		return err
	}
	defer in.Close()
	return writeSafe(in, dst)
}

// written beside, then put in place, so a Kobo unplugged halfway never has half a book
func copySafe(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	return writeSafe(in, dst)
}

func writeSafe(in io.Reader, dst string) error {
	tmp := dst + ".part"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	if err := out.Sync(); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

type koboMark struct {
	ID   string `json:"id"`
	Text string `json:"text,omitempty"`
	Note string `json:"note,omitempty"`
	At   string `json:"at,omitempty"`
}

type koboBook struct {
	File     string     `json:"file,omitempty"` // a book put on the Kobo by hand or by Storytime: its path there
	BookID   string     `json:"bookId,omitempty"`
	Title    string     `json:"title"`
	Author   string     `json:"author,omitempty"`
	ISBN     string     `json:"isbn,omitempty"`
	Status   int        `json:"status"` // 0 not started, 1 reading, 2 finished
	Percent  float64    `json:"percent"`
	LastRead string     `json:"lastRead,omitempty"`
	Minutes  int64      `json:"minutes,omitempty"`
	Marks    []koboMark `json:"marks,omitempty"`
}

var errNoKoboDB = errors.New("couldn’t read the Kobo’s list of books")

// what's on the Kobo and how far each book has been read, with its highlights and notes
func koboReading(dev koboDev) ([]koboBook, error) {
	src := filepath.Join(dev.Path, ".kobo", "KoboReader.sqlite")
	// read from a copy: the Kobo may be writing to its own as it's unplugged
	tmp, err := os.MkdirTemp(workDir(), "storytime-kobo-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmp)
	for _, suf := range []string{"", "-wal"} {
		if _, err := os.Stat(src + suf); err == nil {
			if err := copySafe(src+suf, filepath.Join(tmp, "k.sqlite"+suf)); err != nil && suf == "" {
				return nil, errNoKoboDB
			}
		}
	}
	db, err := openSqlite(filepath.Join(tmp, "k.sqlite"))
	if err != nil {
		return nil, errNoKoboDB
	}
	defer db.Close()
	man := readManifest(dev.Path)
	books := map[string]*koboBook{}
	var order []string
	err = db.table("content", func(r map[string]any) bool {
		if asInt(r["ContentType"]) != 6 {
			return true
		}
		cid := asText(r["ContentID"])
		title := strings.TrimSpace(asText(r["Title"]))
		if cid == "" || title == "" {
			return true
		}
		b := &koboBook{Title: title, Author: strings.TrimSpace(asText(r["Attribution"])), ISBN: strings.TrimSpace(asText(r["ISBN"])),
			Status: int(asInt(r["ReadStatus"])), Percent: float64(asInt(r["___PercentRead"])), LastRead: asText(r["DateLastRead"])}
		if b.Status < 0 || b.Status > 2 {
			b.Status = 0
		}
		if s := asInt(r["TimeSpentReading"]); s > 0 {
			b.Minutes = s / 60
		}
		if rest, ok := strings.CutPrefix(cid, "file:///mnt/onboard/"); ok {
			b.File = rest
			if dir, name := path.Split(rest); strings.TrimSuffix(dir, "/") == koboFolder {
				b.BookID = man[name]
			}
		}
		books[cid] = b
		order = append(order, cid)
		return true
	})
	if err != nil {
		return nil, errNoKoboDB
	}
	// highlights and notes (a bookmark with neither is just a dog-ear)
	db.table("Bookmark", func(r map[string]any) bool {
		b := books[asText(r["VolumeID"])]
		if b == nil || asInt(r["Hidden"]) == 1 || strings.EqualFold(asText(r["Hidden"]), "true") {
			return true
		}
		m := koboMark{ID: asText(r["BookmarkID"]), Text: strings.TrimSpace(asText(r["Text"])), Note: strings.TrimSpace(asText(r["Annotation"])), At: asText(r["DateCreated"])}
		if m.ID != "" && (m.Text != "" || m.Note != "") && len(b.Marks) < 2000 {
			b.Marks = append(b.Marks, m)
		}
		return true
	})
	out := make([]koboBook, 0, len(order))
	for _, cid := range order {
		b := books[cid]
		sort.Slice(b.Marks, func(i, j int) bool { return b.Marks[i].At < b.Marks[j].At })
		out = append(out, *b)
	}
	return out, nil
}

// /api/kobo (GET: the Kobos plugged in), /api/kobo/send (POST), /api/kobo/reading (GET ?path=)
func koboRoute(w http.ResponseWriter, r *http.Request, p string) {
	// looking for a Kobo doesn't wait for a send or a read already going on
	if p != "/api/kobo" {
		koboMu.Lock()
		defer koboMu.Unlock()
	}
	switch {
	case p == "/api/kobo" && r.Method == "GET":
		b, _ := json.Marshal(map[string]any{"devices": koboFind()})
		send(w, 200, "application/json", b)
	case p == "/api/kobo/send" && r.Method == "POST":
		var req struct {
			Path  string     `json:"path"`
			Items []koboItem `json:"items"`
		}
		body, _ := io.ReadAll(io.LimitReader(r.Body, 4<<20))
		if json.Unmarshal(body, &req) != nil || len(req.Items) > 5000 {
			send(w, 400, "application/json", jsonErr("Couldn’t read that list of books."))
			return
		}
		dev, ok := koboByPath(req.Path)
		if !ok {
			send(w, 404, "application/json", jsonErr("The Kobo isn’t plugged in any more."))
			return
		}
		b, _ := json.Marshal(koboSend(dev, req.Items))
		send(w, 200, "application/json", b)
	case p == "/api/kobo/reading" && r.Method == "GET":
		dev, ok := koboByPath(r.URL.Query().Get("path"))
		if !ok {
			send(w, 404, "application/json", jsonErr("The Kobo isn’t plugged in any more."))
			return
		}
		list, err := koboReading(dev)
		if err != nil {
			send(w, 422, "application/json", jsonErr(sentence(err)))
			return
		}
		b, _ := json.Marshal(map[string]any{"books": list, "at": time.Now().UTC().Format(time.RFC3339)})
		send(w, 200, "application/json", b)
	default:
		send(w, 404, "application/json", []byte("{}"))
	}
}
