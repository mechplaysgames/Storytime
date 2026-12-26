package main

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestBackupFolder(t *testing.T) {
	dataDir = t.TempDir()
	usb := t.TempDir()
	dbFile = filepath.Join(dataDir, "db.json")
	for i := 0; i < 20; i++ {
		os.WriteFile(filepath.Join(usb, "holiday-"+string(rune('a'+i))+".jpg"), nil, 0o600)
		os.WriteFile(filepath.Join(usb, fmt.Sprintf("db-2026-01-%02d.json", i+1)), []byte("{}"), 0o600)
	}
	if code, _ := setBackups("", filepath.Join(usb, "missing")); code != 400 {
		t.Fatalf("a missing folder should be refused, got %d", code)
	}
	if code, out := setBackups("", usb); code != 200 || out["path"] != usb {
		t.Fatalf("got %d %v", code, out)
	}
	today := filepath.Join(usb, "db-"+time.Now().Format("2006-01-02")+".json")
	if _, err := os.Stat(today); err != nil {
		t.Fatal("today's copy should be saved there straight away")
	}
	os.Remove(today)
	saveDB()
	ents, _ := os.ReadDir(usb)
	own, other := 0, 0
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), "db-") {
			own++
		} else if strings.HasPrefix(e.Name(), "holiday-") {
			other++
		}
	}
	if own != 15 || other != 20 {
		t.Errorf("kept %d backups and %d other files, want 15 (14, and the first of the month) and 20", own, other)
	}
	if code, out := setBackups("default", ""); code != 200 || out["isDefault"] != true {
		t.Errorf("going back: %d %v", code, out)
	}
}

func TestMonthlyCopiesAreKeptForAYear(t *testing.T) {
	dir := t.TempDir()
	day := time.Date(2025, 1, 1, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 600; i++ {
		os.WriteFile(filepath.Join(dir, "db-"+day.AddDate(0, 0, i).Format("2006-01-02")+".json"), nil, 0o600)
	}
	pruneDaily(dir)
	ents, _ := os.ReadDir(dir)
	if len(ents) != 14+12 || ents[0].Name() != "db-2025-09-01.json" {
		t.Errorf("kept %d, the oldest %s", len(ents), ents[0].Name())
	}
}

func post(t *testing.T, path, body string) (int, map[string]any) {
	r := httptest.NewRequest("POST", "http://127.0.0.1:"+strconv.Itoa(port)+path, strings.NewReader(body))
	r.Header.Set("X-Storytime", "1")
	r.AddCookie(cookieFor())
	w := httptest.NewRecorder()
	handler(w, r)
	out := map[string]any{}
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}

func TestGoingBackToADay(t *testing.T) {
	testLibrary(t)
	t.Cleanup(func() { db = map[string]json.RawMessage{} }) // (the profiles go with it)
	os.WriteFile(filepath.Join(dataDir, "daily-backups", "db-2026-01-05.json"), []byte(`{"books/a":{"title":"Old A"},"books/z":{"title":"Z"},"pf/abcdef0123/books/a":{"progress":7}}`), 0o600)
	was := string(raw(db["books/b"]))
	if code, _ := post(t, "/api/backups", `{"mode":"day","name":"../token"}`); code != 404 {
		t.Errorf("a name that isn't a copy answered %d", code)
	}
	if code, out := post(t, "/api/backups", `{"mode":"day","name":"db-2026-01-05.json"}`); code != 200 || out["books"] != 2.0 {
		t.Fatalf("%d %v", code, out)
	}
	if db["books/b"] != nil || !strings.Contains(string(db["books/a"]), "Old A") || db["pf/abcdef0123/books/a"] == nil || syncMarks(db)["books/b"].Del != 1 {
		t.Errorf("the library isn't that day's: %v", db)
	}
	// a phone's change from before going back doesn't creep in
	op(t, `[{"op":"patch","path":"books/a","t":%d,"data":{"rating":1},"lists":{"thoughts":{"set":[{"id":"x"}]}}}]`, time.Now().UnixMilli()-60000)
	if strings.Contains(string(db["books/a"]), "rating") || strings.Contains(string(db["books/a"]), "thoughts") {
		t.Errorf("an older change came in: %s", db["books/a"])
	}
	// and back again, from the copy made just before
	for _, c := range dayCopies() {
		if c.At > 0 {
			post(t, "/api/backups", `{"mode":"day","name":"`+c.Name+`"}`)
		}
	}
	if string(raw(db["books/b"])) != was || db["books/z"] != nil {
		t.Errorf("coming back: %v", db)
	}
}

func TestBackupFileHoldsEverything(t *testing.T) {
	testLibrary(t)
	t.Cleanup(func() { db = map[string]json.RawMessage{} }) // (the profiles go with it)
	id, part := "aaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbb"
	os.WriteFile(filepath.Join(blobDir, id), []byte("epub"), 0o600)
	os.WriteFile(filepath.Join(blobDir, id+".type"), []byte("application/epub+zip"), 0o600)
	os.WriteFile(filepath.Join(blobDir, part), []byte("part"), 0o600)
	os.WriteFile(filepath.Join(blobDir, "cccccccccccccccccccccccc"), []byte("unused"), 0o600)
	db["books/a"] = json.RawMessage(`{"title":"A","file":{"id":"` + id + `","parts":[{"id":"` + part + `"}]}}`)
	db["people/abcdef0123"], db["pf/abcdef0123/books/a"] = raw(personDoc{Name: "Sam"}), json.RawMessage(`{"progress":44}`)
	code, out := 0, map[string]any{}
	if out2, err := makePack(true); err != nil || out2["files"] != 2 {
		t.Fatalf("%v %v", out2, err)
	} else {
		out = out2
	}
	get := func() *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "http://127.0.0.1:"+strconv.Itoa(port)+"/backup.zip?key="+out["key"].(string), nil)
		r.AddCookie(cookieFor())
		w := httptest.NewRecorder()
		handler(w, r)
		return w
	}
	file := get().Body.String()
	if w := get(); w.Code != 404 {
		t.Errorf("the link works twice: %d", w.Code)
	}
	// on another computer, with a book of its own
	testLibrary(t)
	delete(db, "books/a")
	if code, _ = post(t, "/api/backups/open", "not a zip"); code != 400 {
		t.Errorf("something else answered %d", code)
	}
	code, out = post(t, "/api/backups/open", file)
	if code != 200 || out["books"] != 2.0 || out["files"] != 2.0 {
		t.Fatalf("%d %v", code, out)
	}
	if code, out = post(t, "/api/backups", `{"mode":"restore","key":"`+out["key"].(string)+`"}`); code != 200 {
		t.Fatalf("%d %v", code, out)
	}
	b, _ := os.ReadFile(filepath.Join(blobDir, id))
	ty, _ := os.ReadFile(filepath.Join(blobDir, id+".type"))
	if string(b) != "epub" || string(ty) != "application/epub+zip" || !strings.Contains(string(db["pf/abcdef0123/books/a"]), "44") || db["people/abcdef0123"] == nil {
		t.Errorf("not all of it came back: %q %q %v", b, ty, db)
	}
	if left, _ := os.ReadDir(workDir()); len(left) != 0 {
		t.Errorf("%d files left behind", len(left))
	}
}
