package main

// Backups: the daily copies you can go back to, and one file with everything in it (every profile's reading, and
// if you like every cover and book file), made and read here so its size doesn't matter to the browser.

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	dailyKept   = 14 // the newest daily copies
	monthlyKept = 12 // and the first one of each month, for a year
	beforeKept  = 5  // copies of the library as it was just before a restore
)

var beforeRe = regexp.MustCompile(`^before-\d{8}-\d{6}\.json$`)

func beforeDir() string { return filepath.Join(dataDir, "before-restore") }

// clear out the daily copies past their time: only Storytime's own, as the folder may be one the user keeps
// other things in
func pruneDaily(dir string) {
	ents, _ := os.ReadDir(dir)
	names := []string{}
	for _, e := range ents {
		if n := e.Name(); dailyRe.MatchString(n) && !e.IsDir() {
			names = append(names, n)
		}
	}
	sort.Strings(names)
	if len(names) <= dailyKept {
		return
	}
	old := names[:len(names)-dailyKept]
	firsts := []string{}
	month := ""
	for _, n := range names {
		if n[:10] != month { // db-YYYY-MM
			month = n[:10]
			firsts = append(firsts, n)
		}
	}
	if len(firsts) > monthlyKept {
		firsts = firsts[len(firsts)-monthlyKept:]
	}
	keep := setOf(firsts...)
	for _, n := range old {
		if !keep[n] {
			os.Remove(filepath.Join(dir, n))
		}
	}
}

type dayCopy struct {
	Name  string `json:"name"`
	Day   string `json:"day"`
	At    int64  `json:"at,omitempty"` // for a copy made before a restore: when (ms)
	Books int    `json:"books"`
	file  string
}

var (
	countMu sync.Mutex
	counts  = map[string]int{} // file and its size and time -> books in it (-1: not a library)
)

func readCopy(file string) map[string]json.RawMessage {
	b, err := os.ReadFile(file)
	if err != nil {
		return nil
	}
	d := map[string]json.RawMessage{}
	if json.Unmarshal(b, &d) != nil {
		return nil
	}
	return d
}

func countBooks(d map[string]json.RawMessage) int {
	n := 0
	for k := range d {
		if strings.HasPrefix(k, "books/") {
			n++
		}
	}
	return n
}

// the copies that can be gone back to, newest first
func dayCopies() []dayCopy {
	out, seen := []dayCopy{}, map[string]bool{}
	add := func(dir string, ok *regexp.Regexp) {
		ents, _ := os.ReadDir(dir)
		for _, e := range ents {
			n := e.Name()
			if e.IsDir() || !ok.MatchString(n) || seen[n] {
				continue
			}
			f := filepath.Join(dir, n)
			key := f + "|" + fileSig(f)
			countMu.Lock()
			books, had := counts[key]
			countMu.Unlock()
			if !had {
				books = -1
				if d := readCopy(f); d != nil {
					books = countBooks(d)
				}
				countMu.Lock()
				counts[key] = books
				countMu.Unlock()
			}
			if books < 1 {
				continue
			}
			seen[n] = true
			c := dayCopy{Name: n, Books: books, file: f}
			if ok == dailyRe {
				c.Day = n[3:13]
			} else if t, err := time.ParseInLocation("20060102-150405", n[7:22], time.Local); err == nil {
				c.Day, c.At = t.Format("2006-01-02"), t.UnixMilli()
			}
			out = append(out, c)
		}
	}
	add(backupDir(), dailyRe)
	add(filepath.Join(dataDir, "daily-backups"), dailyRe)
	add(beforeDir(), beforeRe)
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Day != out[j].Day {
			return out[i].Day > out[j].Day
		}
		return out[i].At > out[j].At
	})
	return out
}

// the library as it is, put aside before a restore changes it (call with mu held); false if it couldn't be
func keepBefore() bool {
	b, err := json.Marshal(db)
	if err != nil || os.MkdirAll(beforeDir(), 0o700) != nil {
		return false
	}
	f := filepath.Join(beforeDir(), "before-"+time.Now().Format("20060102-150405")+".json")
	if os.WriteFile(f+".part", b, 0o600) != nil || os.Rename(f+".part", f) != nil {
		os.Remove(f + ".part")
		return false
	}
	ms, _ := filepath.Glob(filepath.Join(beforeDir(), "before-*.json"))
	sort.Strings(ms)
	for len(ms) > beforeKept {
		os.Remove(ms[0])
		ms = ms[1:]
	}
	return true
}

func goBackTo(name string) (int, map[string]any) {
	for _, c := range dayCopies() {
		if c.Name != name {
			continue
		}
		d := readCopy(c.file)
		if d == nil {
			break
		}
		mu.Lock()
		defer mu.Unlock()
		fresh()
		if !keepBefore() || !replaceDB(d) {
			return 507, map[string]any{"error": notSaved}
		}
		return 200, map[string]any{"books": c.Books}
	}
	return 404, map[string]any{"error": "That copy can’t be read any more."}
}

// ---- one file with everything ----

// every stored file (cover, photo, book) these entries use
func usedBlobs(docs map[string]json.RawMessage) map[string]bool {
	out := map[string]bool{}
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case string:
			if x = strings.TrimPrefix(x, "/_blob/"); idRe.MatchString(x) {
				out[x] = true
			}
		case map[string]any:
			for _, y := range x {
				walk(y)
			}
		case []any:
			for _, y := range x {
				walk(y)
			}
		}
	}
	for k, raw := range docs {
		if k == syncKey {
			continue
		}
		var v any
		if json.Unmarshal(raw, &v) == nil {
			walk(v)
		}
	}
	return out
}

type packed struct {
	App   string                     `json:"app"`
	V     int                        `json:"v"`
	At    string                     `json:"at"`
	Docs  map[string]json.RawMessage `json:"docs"`
	Types map[string]string          `json:"types"`
}

type pack struct {
	lib   []byte
	dir   string
	files []string
	till  time.Time
}

var (
	packMu sync.Mutex
	packs  = map[string]*pack{}  // made, waiting to be downloaded
	opened = map[string]string{} // a backup file sent here to be restored -> where it is
)

func makePack(withFiles bool) (map[string]any, error) {
	mu.Lock()
	docs := make(map[string]json.RawMessage, len(db))
	for k, v := range db {
		if k != syncKey {
			docs[k] = v
		}
	}
	dir := blobDir
	mu.Unlock()
	p := packed{App: "storytime", V: 2, At: time.Now().UTC().Format(time.RFC3339), Docs: docs, Types: map[string]string{}}
	k := &pack{dir: dir, till: time.Now().Add(2 * time.Minute)}
	size := int64(0)
	if withFiles {
		for id := range usedBlobs(docs) {
			st, err := os.Stat(filepath.Join(dir, id))
			if err != nil || !st.Mode().IsRegular() {
				continue // (any text can look like a file's id: only what's there counts)
			}
			k.files = append(k.files, id)
			size += st.Size()
			if t, err := os.ReadFile(filepath.Join(dir, id+".type")); err == nil {
				p.Types[id] = strings.TrimSpace(string(t))
			}
		}
		sort.Strings(k.files)
	}
	var err error
	if k.lib, err = json.Marshal(p); err != nil {
		return nil, err
	}
	key := randToken(24)
	packMu.Lock()
	for x, y := range packs {
		if time.Now().After(y.till) {
			delete(packs, x)
		}
	}
	packs[key] = k
	packMu.Unlock()
	return map[string]any{"key": key, "books": countBooks(docs), "files": len(k.files), "size": size + int64(len(k.lib))}, nil
}

// the download itself: an ordinary link, so it can't carry the header other calls do; the key, used once, stands for it
func sendPack(w http.ResponseWriter, r *http.Request) {
	key := r.URL.Query().Get("key")
	packMu.Lock()
	k := packs[key]
	delete(packs, key)
	packMu.Unlock()
	if k == nil || time.Now().After(k.till) {
		send(w, 404, "text/plain", nil)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", `attachment; filename="storytime-backup-`+time.Now().Format("2006-01-02")+`.zip"`)
	z := zip.NewWriter(w)
	put := func(name string, method uint16, from io.Reader) {
		f, err := z.CreateHeader(&zip.FileHeader{Name: name, Method: method, Modified: time.Now()})
		if err == nil {
			_, err = io.Copy(f, from)
		}
		if err != nil {
			panic(http.ErrAbortHandler) // cut the download off, so half a backup never looks like a whole one
		}
	}
	put("library.json", zip.Deflate, bytes.NewReader(k.lib))
	for _, id := range k.files {
		f, err := os.Open(filepath.Join(k.dir, id))
		if err != nil {
			panic(http.ErrAbortHandler)
		}
		func() {
			defer f.Close()
			put("files/"+id, zip.Store, f)
		}()
	}
	if z.Close() != nil {
		panic(http.ErrAbortHandler)
	}
}

func readPack(file string) (*zip.ReadCloser, *packed) {
	z, err := zip.OpenReader(file)
	if err != nil {
		return nil, nil
	}
	for _, f := range z.File {
		if f.Name != "library.json" || f.UncompressedSize64 > 1<<30 {
			continue
		}
		if in, err := f.Open(); err == nil {
			b, err := io.ReadAll(io.LimitReader(in, 1<<30))
			in.Close()
			p := &packed{}
			if err == nil && json.Unmarshal(b, p) == nil && p.App == "storytime" && p.Docs != nil {
				return z, p
			}
		}
	}
	z.Close()
	return nil, nil
}

func dropOpened(key string) string {
	packMu.Lock()
	defer packMu.Unlock()
	f := opened[key]
	delete(opened, key)
	return f
}

// a backup file sent from the page: kept aside, and what's in it told, before anything is restored
func openPack(w http.ResponseWriter, r *http.Request) {
	f, err := os.CreateTemp(workDir(), "storytime-restore-")
	if err != nil {
		jsonOut(w, 507, map[string]any{"error": notSaved})
		return
	}
	_, err = io.Copy(f, r.Body)
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(f.Name())
		jsonOut(w, 507, map[string]any{"error": notSaved})
		return
	}
	z, p := readPack(f.Name())
	if z == nil {
		os.Remove(f.Name())
		jsonOut(w, 400, map[string]any{"error": "That isn’t a Storytime backup."})
		return
	}
	files := len(z.File) - 1
	z.Close()
	key := randToken(24)
	packMu.Lock()
	opened[key] = f.Name()
	packMu.Unlock()
	jsonOut(w, 200, map[string]any{"key": key, "at": p.At, "books": countBooks(p.Docs), "files": files})
}

// put a backup's entries into the library: what's only here stays, the same entry is replaced by the backup's
func restorePack(key string) (int, map[string]any) {
	file := dropOpened(key)
	if file == "" {
		return 404, map[string]any{"error": "Choose the backup file again."}
	}
	defer os.Remove(file)
	z, p := readPack(file)
	if z == nil {
		return 400, map[string]any{"error": "That isn’t a Storytime backup."}
	}
	defer z.Close()
	mu.Lock()
	dir := blobDir
	mu.Unlock()
	// the files first, so no book is left pointing at one that couldn't be saved
	for _, f := range z.File {
		id := strings.TrimPrefix(f.Name, "files/")
		if id == f.Name || !idRe.MatchString(id) || f.UncompressedSize64 > blobMax {
			continue
		}
		dst := filepath.Join(dir, id)
		if st, err := os.Stat(dst); err == nil && uint64(st.Size()) == f.UncompressedSize64 {
			continue
		}
		in, err := f.Open()
		if err != nil {
			return 400, map[string]any{"error": "The backup file is damaged, so nothing was restored."}
		}
		err = saveFile(dst, in)
		in.Close()
		if err == zip.ErrChecksum || err == zip.ErrFormat || err == io.ErrUnexpectedEOF {
			return 400, map[string]any{"error": "The backup file is damaged, so nothing was restored."}
		}
		if err != nil {
			return 507, map[string]any{"error": notSaved}
		}
		if t := p.Types[id]; t != "" && len(t) < 200 {
			os.WriteFile(dst+".type", []byte(t), 0o600)
		}
	}
	mu.Lock()
	defer mu.Unlock()
	fresh()
	if !keepBefore() {
		return 507, map[string]any{"error": notSaved}
	}
	before := db
	next := make(map[string]json.RawMessage, len(db)+len(p.Docs))
	for k, v := range db {
		next[k] = v
	}
	marks, now := syncMarks(db), time.Now().UnixMilli()
	for k, v := range p.Docs {
		if k == "" || k == syncKey || len(k) > 700 {
			continue
		}
		if _, here := db[k]; here && strings.HasPrefix(k, "people/") {
			continue // a profile that's here keeps its name and PIN
		}
		next[k] = v
		marks[k] = syncMark{T: now}
	}
	next[syncKey], _ = json.Marshal(marks)
	db = next
	if !saveDB() {
		db = before
		return 507, map[string]any{"error": notSaved}
	}
	ext++
	return 200, map[string]any{"books": countBooks(p.Docs)}
}

// written beside dst first, so a copy that stops part-way never looks like the finished file
func saveFile(dst string, in io.Reader) error {
	out, err := os.OpenFile(dst+".part", os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if e := out.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(dst+".part", dst)
	}
	if err != nil {
		os.Remove(dst + ".part")
	}
	return err
}

// /api/backups and what's under it. Only from this computer, and not from a kids' profile (see handler and kidBlocked)
func backupRoute(w http.ResponseWriter, r *http.Request, p string) {
	switch {
	case p == "/api/backups/days" && r.Method == "GET":
		jsonOut(w, 200, map[string]any{"days": dayCopies()})
		return
	case p == "/api/backups/open" && r.Method == "POST":
		openPack(w, r)
		return
	case p == "/api/backups" && r.Method == "GET":
		mu.Lock()
		out := backupInfo()
		mu.Unlock()
		jsonOut(w, 200, out)
		return
	case p != "/api/backups" || r.Method != "POST":
		send(w, 404, "text/plain", nil)
		return
	}
	var req struct {
		Path, Mode, Name, Key string
		Files                 bool
	}
	body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<16))
	json.Unmarshal(body, &req)
	code, out := 200, map[string]any{}
	switch req.Mode {
	case "day":
		code, out = goBackTo(req.Name)
	case "pack":
		var err error
		if out, err = makePack(req.Files); err != nil {
			code, out = 500, map[string]any{"error": strconv.Quote(err.Error())}
		}
	case "restore":
		code, out = restorePack(req.Key)
	case "forget": // changed your mind
		if f := dropOpened(req.Key); f != "" {
			os.Remove(f)
		}
	default:
		mu.Lock()
		code, out = setBackups(req.Mode, req.Path)
		mu.Unlock()
	}
	jsonOut(w, code, out)
}
