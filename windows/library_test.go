package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// a library of two books in a folder of its own
func testLibrary(t *testing.T) {
	dataDir = t.TempDir()
	switchLibrary(dataDir)
	db = map[string]json.RawMessage{"books/a": json.RawMessage(`{"title":"A"}`), "books/b": json.RawMessage(`{"title":"B"}`)}
	saveDB()
	token = "test-token"
	port = 47399
	lastMerge = time.Time{}
}

func postOps(t *testing.T, ops string) int { return postAs(t, "", ops) }

// …from an open page with this name
func postAs(t *testing.T, page, ops string) int {
	r := httptest.NewRequest("POST", "http://127.0.0.1:"+strconv.Itoa(port)+"/api/db", strings.NewReader(ops))
	r.Header.Set("X-Storytime", "1")
	r.Header.Set("X-Storytime-Page", page)
	r.AddCookie(cookieFor())
	w := httptest.NewRecorder()
	handler(w, r)
	return w.Code
}

// a sync app part-way through writing db.json: the library in memory stays, and is what gets saved
func TestHalfWrittenLibraryDoesNotEmptyIt(t *testing.T) {
	testLibrary(t)
	os.WriteFile(dbFile, []byte(`{"books/a":{"title":"A"},"boo`), 0o600)
	later := time.Now().Add(3 * time.Second)
	os.Chtimes(dbFile, later, later)
	fresh()
	if db["books/a"] == nil || db["books/b"] == nil {
		t.Fatalf("a half-written db.json emptied the library: %d entries left", len(db))
	}
	if c := postOps(t, `[{"op":"set","path":"books/c","data":{"title":"C"}}]`); c != 200 {
		t.Fatalf("saving answered %d", c)
	}
	on := map[string]json.RawMessage{}
	b, _ := os.ReadFile(dbFile)
	json.Unmarshal(b, &on)
	if on["books/a"] == nil || on["books/b"] == nil || on["books/c"] == nil {
		t.Fatalf("db.json lost books: %s", b)
	}
	if m, _ := filepath.Glob(dbFile + ".damaged-*"); len(m) != 1 {
		t.Errorf("the half-written file should be kept aside once, found %d", len(m))
	}
	// once the whole file arrives, it's read
	os.WriteFile(dbFile, []byte(`{"books/a":{"title":"A"},"books/z":{"title":"Z"}}`), 0o600)
	later = later.Add(3 * time.Second)
	os.Chtimes(dbFile, later, later)
	fresh()
	if db["books/z"] == nil {
		t.Error("the finished file wasn't read")
	}
}

// a change that couldn't be written isn't answered as saved: the page keeps it and tries again
func TestFailedSaveIsNotCalledSaved(t *testing.T) {
	testLibrary(t)
	good := dbFile
	dbFile = filepath.Join(dataDir, "gone", "db.json") // the drive was unplugged
	if c := postOps(t, `[{"op":"set","path":"books/c","data":{"title":"C"}}]`); c == http.StatusOK {
		t.Fatal("a change that wasn't saved was answered with 200")
	}
	os.MkdirAll(filepath.Dir(dbFile), 0o700)
	if c := postOps(t, `[{"op":"set","path":"books/c","data":{"title":"C"}}]`); c != http.StatusOK {
		t.Fatalf("with the drive back, saving answered %d", c)
	}
	b, _ := os.ReadFile(dbFile)
	if !strings.Contains(string(b), `"books/c"`) || !strings.Contains(string(b), `"books/a"`) {
		t.Fatalf("not everything was written: %s", b)
	}
	dbFile = good
}

// only Storytime's own daily copies are cleared out of a backup folder
func TestBackupsLeaveOtherFilesAlone(t *testing.T) {
	testLibrary(t)
	dir := t.TempDir()
	os.WriteFile(backupPtr(), []byte(dir), 0o600)
	os.WriteFile(filepath.Join(dir, "db-1-of-my-own.json"), []byte("{}"), 0o600)
	for i := 1; i <= 20; i++ {
		os.WriteFile(filepath.Join(dir, fmt.Sprintf("db-2026-01-%02d.json", i)), []byte("{}"), 0o600)
	}
	saveDB()
	if _, err := os.Stat(filepath.Join(dir, "db-1-of-my-own.json")); err != nil {
		t.Error("someone else's file was deleted from the backup folder")
	}
	if m, _ := filepath.Glob(filepath.Join(dir, "db-20*.json")); len(m) != 15 {
		t.Errorf("%d daily copies kept, want 15 (14, and the first of January)", len(m))
	}
}

// moving the library stops, and stays where it was, if a book's file can't be copied
func TestMoveStopsIfAFileCannotBeCopied(t *testing.T) {
	testLibrary(t)
	os.MkdirAll(blobDir, 0o700)
	os.WriteFile(filepath.Join(blobDir, "goodfile01"), []byte("x"), 0o600)
	os.Symlink(filepath.Join(dataDir, "nowhere"), filepath.Join(blobDir, "lostfile01")) // can't be read
	to := filepath.Join(t.TempDir(), "lib")
	os.Mkdir(to, 0o700)
	if c, j := setLibrary("move", to); c == 200 {
		t.Fatalf("a move that lost a file was called done: %v", j)
	}
	if libDir != dataDir {
		t.Error("the library was switched anyway")
	}
	os.Remove(filepath.Join(blobDir, "lostfile01"))
	if c, j := setLibrary("move", to); c != 200 || libDir != to {
		t.Errorf("trying again answered %d %v", c, j)
	}
}

// a db.json that couldn't be read when a change was saved (locked by a sync app) is merged in once it can be
func TestUnreadableLibraryIsMergedLater(t *testing.T) {
	testLibrary(t)
	marks := `{"books/z":[` + strconv.FormatInt(time.Now().UnixMilli(), 10) + `,0]}`
	os.WriteFile(dbFile, []byte(`{"books/a":{"title":"A"},"books/z":{"title":"Z"},"_sync":`+marks+`}`), 0o600)
	later := time.Now().Add(3 * time.Second)
	os.Chtimes(dbFile, later, later)
	db["books/c"] = json.RawMessage(`{"title":"C"}`)
	if !saveDB() { // (as after a read that failed)
		t.Fatal("couldn't save")
	}
	lastMerge = time.Time{}
	fresh()
	for _, k := range []string{"books/a", "books/b", "books/c", "books/z"} {
		if db[k] == nil {
			t.Errorf("%s was lost", k)
		}
	}
}

// a damaged db.json as Storytime starts shows the newest daily copy, not an empty library
func TestDamagedAtStartUsesTheDailyCopy(t *testing.T) {
	testLibrary(t)
	os.WriteFile(dbFile, []byte(`{"books/a`), 0o600)
	db, dbSig = map[string]json.RawMessage{}, ""
	if loadDB() {
		t.Fatal("a damaged library was called read")
	}
	loadBackup()
	if db["books/a"] == nil || db["books/b"] == nil {
		t.Fatalf("the daily copy wasn't used: %v", db)
	}
}
