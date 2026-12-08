package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// a copy of a pretend Kobo (tests/make_kobo.py), so writing to it leaves testdata alone
func fakeKobo(t *testing.T, from string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "KOBOeReader")
	filepath.Walk(from, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(from, p)
		if info.IsDir() {
			return os.MkdirAll(filepath.Join(dir, rel), 0o755)
		}
		b, _ := os.ReadFile(p)
		return os.WriteFile(filepath.Join(dir, rel), b, 0o644)
	})
	return dir
}

func TestKoboReading(t *testing.T) {
	dev := fakeKobo(t, "testdata/kobo")
	list, err := koboReading(koboDev{Path: dev})
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 3 {
		t.Fatalf("want the 3 books (not their chapters), got %d: %+v", len(list), list)
	}
	byT := map[string]koboBook{}
	for _, b := range list {
		byT[b.Title] = b
	}
	lamp, moby := byT["The Lamp"], byT["Moby-Dick; or, The Whale"]
	if lamp.Status != 2 || lamp.Percent != 100 || lamp.BookID != "demo-lamp" || lamp.Minutes != 121 || lamp.Author != "Ada Testwright" {
		t.Fatalf("The Lamp: %+v", lamp)
	}
	if moby.Status != 1 || moby.Percent != 37 || moby.File != "Books/Moby Dick.epub" || moby.BookID != "" {
		t.Fatalf("Moby-Dick: %+v", moby)
	}
	// highlights and notes, oldest first; not the one taken back, nor a plain dog-ear
	if len(lamp.Marks) != 2 || lamp.Marks[0].Text != "The lamp was lit." || lamp.Marks[0].Note != "Lovely line" || !strings.HasSuffix(lamp.Marks[1].Text, "Long end.") || len(lamp.Marks[1].Text) < 15000 {
		t.Fatalf("The Lamp's highlights: %d %+v", len(lamp.Marks), lamp.Marks[0])
	}
	if len(moby.Marks) != 1 || moby.Marks[0].Text != "Call me Ishmael." {
		t.Fatalf("Moby-Dick's highlights: %+v", moby.Marks)
	}
	// changes not yet folded into the database file, still in its -wal
	wal := fakeKobo(t, "testdata/kobo-wal")
	list, err = koboReading(koboDev{Path: wal})
	if err != nil {
		t.Fatal(err)
	}
	for _, b := range list {
		if strings.HasPrefix(b.Title, "Moby") && (b.Status != 2 || b.Percent != 100) {
			t.Fatalf("the -wal's change wasn't read: %+v", b)
		}
	}
}

func TestKoboSend(t *testing.T) {
	dataDir := t.TempDir()
	blobDir = filepath.Join(dataDir, "blobs")
	os.MkdirAll(blobDir, 0o700)
	os.WriteFile(filepath.Join(blobDir, "blobAAAA1111"), []byte("an epub"), 0o600)
	os.WriteFile(filepath.Join(blobDir, "blobBBBB2222"), []byte("a comic, longer"), 0o600)
	// an EPUB added outside the desktop apps: kept as text, sent as the EPUB itself
	epub := []byte("PK\x03\x04 an epub's bytes \x00\xff\xfe and more of them, long enough to wrap")
	enc := base64.StdEncoding.EncodeToString(epub)
	os.WriteFile(filepath.Join(blobDir, "blobCCCC3333"), []byte(epubTag+enc[:40]+"\n"+enc[40:]), 0o600)
	dev := koboDev{Path: fakeKobo(t, "testdata/kobo")}
	out := koboSend(dev, []koboItem{
		{ID: "b1", Blob: "blobAAAA1111", Name: `Ada: "The" Lamp/2?`, Kind: "epub"},
		{ID: "b2", Blob: "blobBBBB2222", Name: "Saga #1", Kind: "cbz"},
		{ID: "b3", Blob: "../../etc/passwd", Name: "x", Kind: "epub"},
		{ID: "b4", Blob: "blobAAAA1111", Name: "x", Kind: "exe"},
		{ID: "b5", Blob: "blobCCCC3333", Name: "Kept As Text", Kind: "epub"},
	})
	if out["sent"] != 3 || len(out["failed"].([]string)) != 2 {
		t.Fatalf("%+v", out)
	}
	if b, err := os.ReadFile(filepath.Join(dev.Path, "Storytime", "Ada The Lamp 2.epub")); err != nil || string(b) != "an epub" {
		t.Fatalf("the book on the Kobo: %q %v", b, err)
	}
	if b, err := os.ReadFile(filepath.Join(dev.Path, "Storytime", "Kept As Text.epub")); err != nil || !bytes.Equal(b, epub) {
		t.Fatalf("an EPUB kept as text should arrive as the EPUB: %q %v", b, err)
	}
	if again := koboSend(dev, []koboItem{{ID: "b5", Blob: "blobCCCC3333", Name: "Kept As Text", Kind: "epub"}}); again["already"] != 1 {
		t.Fatalf("…and be known as already there: %+v", again)
	}
	man := readManifest(dev.Path)
	if man["Saga #1.cbz"] != "b2" || man["Ada The Lamp 2.epub"] != "b1" || man["Ada Testwright - The Lamp.epub"] != "demo-lamp" {
		t.Fatalf("manifest %+v", man)
	}
	// again: already there; another book of the same name gets a number
	out = koboSend(dev, []koboItem{{ID: "b2", Blob: "blobBBBB2222", Name: "Saga #1", Kind: "cbz"}, {ID: "b9", Blob: "blobAAAA1111", Name: "Saga #1", Kind: "cbz"}})
	if out["sent"] != 1 || out["already"] != 1 {
		t.Fatalf("again: %+v", out)
	}
	if _, err := os.Stat(filepath.Join(dev.Path, "Storytime", "Saga #1 (2).cbz")); err != nil {
		t.Fatal("same name, different book:", err)
	}
	if ents, _ := os.ReadDir(filepath.Join(dev.Path, "Storytime")); len(ents) != 5 { // 4 books + the manifest, no .part
		t.Fatalf("%d files", len(ents))
	}
}

func TestKoboRoute(t *testing.T) {
	// a path that isn't a Kobo plugged in now is refused, whatever it is
	rec := httptest.NewRecorder()
	body, _ := json.Marshal(map[string]any{"path": t.TempDir(), "items": []koboItem{}})
	koboRoute(rec, httptest.NewRequest("POST", "/api/kobo/send", bytes.NewReader(body)), "/api/kobo/send")
	if rec.Code != 404 {
		t.Fatalf("send to a folder that isn't a Kobo: %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	koboRoute(rec, httptest.NewRequest("GET", "/api/kobo/reading?path=/etc", nil), "/api/kobo/reading")
	if rec.Code != 404 {
		t.Fatalf("read from a folder that isn't a Kobo: %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	koboRoute(rec, httptest.NewRequest("GET", "/api/kobo", nil), "/api/kobo")
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"devices"`) {
		t.Fatalf("list: %d %s", rec.Code, rec.Body.String())
	}
	for in, want := range map[string]string{"  .Hidden. name...  ": "Hidden. name.pdf", "Saga Vol. 2": "Saga Vol. 2.pdf", "Old.kepub.epub": "Old.pdf", "": "Book.pdf"} {
		if got := koboFileName(in, "pdf"); got != want {
			t.Fatalf("file name for %q: %q", in, got)
		}
	}
}

func TestDiagLog(t *testing.T) {
	old := dataDir
	dataDir = t.TempDir()
	defer func() { dataDir = old }()
	diagLog("page stuck 4.2s, view #comics\nsecond line")
	diagLog("   ")
	b, _ := os.ReadFile(filepath.Join(dataDir, "desktop.log"))
	if lines := strings.Split(strings.TrimSpace(string(b)), "\n"); len(lines) != 1 || !strings.HasSuffix(lines[0], "page stuck 4.2s, view #comics second line") {
		t.Fatalf("%q", b)
	}
}

func TestWorkDir(t *testing.T) {
	old := dataDir
	dataDir = t.TempDir()
	defer func() { dataDir = old }()
	if w := workDir(); w != filepath.Join(dataDir, "tmp") {
		t.Fatalf("work folder %s", w)
	}
	stale, fresh, other := filepath.Join(dataDir, "tmp", "storytime-comic-1"), filepath.Join(dataDir, "tmp", "storytime-cbz-2"), filepath.Join(dataDir, "tmp", "keep.txt")
	for _, p := range []string{stale, fresh, other} {
		os.WriteFile(p, []byte("x"), 0o600)
	}
	long := time.Now().Add(-7 * time.Hour)
	os.Chtimes(stale, long, long)
	os.Chtimes(other, long, long)
	cleanWork()
	if _, err := os.Stat(stale); err == nil {
		t.Fatal("a leftover from an earlier run should go")
	}
	for _, p := range []string{fresh, other} {
		if _, err := os.Stat(p); err != nil {
			t.Fatal("kept:", p, err)
		}
	}
}

// a damaged database: an overflow chain that loops back, and a row claiming to be huge
func TestSqliteDamaged(t *testing.T) {
	b, _ := os.ReadFile("testdata/kobo/.kobo/KoboReader.sqlite")
	p := filepath.Join(t.TempDir(), "k.sqlite")
	// the long highlight is spread over overflow pages: point every overflow page's "next" at itself
	ps := int(b[16])<<8 | int(b[17])
	looped := append([]byte{}, b...)
	n := 0
	for off := ps; off+ps <= len(looped); off += ps {
		pg := looped[off : off+ps]
		if bytes.Count(pg[4:], []byte("Long ")) > 100 { // an overflow page full of the highlight's text
			num := uint32(off/ps + 1)
			pg[0], pg[1], pg[2], pg[3] = byte(num>>24), byte(num>>16), byte(num>>8), byte(num)
			n++
		}
	}
	if n == 0 {
		t.Fatal("no overflow pages found in the test database")
	}
	os.WriteFile(p, looped, 0o600)
	db, err := openSqlite(p)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	start := time.Now()
	err = db.table("Bookmark", func(map[string]any) bool { return true })
	if err == nil || time.Since(start) > time.Second {
		t.Fatalf("a looped chain should be refused at once: %v after %v", err, time.Since(start))
	}
}
