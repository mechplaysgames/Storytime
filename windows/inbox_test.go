package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestInbox(t *testing.T) {
	dataDir = t.TempDir()
	dir := t.TempDir()
	if code, out := inboxSet("", dir); code != 200 || out["on"] != true {
		t.Fatalf("set: %d %v", code, out)
	}
	old := time.Now().Add(-time.Minute)
	for _, n := range []string{"A Book.epub", "Comic.CBZ", "notes.docx", ".hidden.epub", "half.pdf"} {
		os.WriteFile(filepath.Join(dir, n), []byte("x"), 0o644)
		if n != "half.pdf" {
			os.Chtimes(filepath.Join(dir, n), old, old)
		}
	}
	files := inboxInfo()["files"].([]map[string]any)
	names := []string{}
	for _, f := range files {
		names = append(names, f["name"].(string))
	}
	if strings.Join(names, ",") != "A Book.epub,Comic.CBZ" {
		t.Fatalf("listed %v (a file still being copied, hidden files and other kinds wait or stay out)", names)
	}
	// reading a file, and nothing outside the folder
	for name, want := range map[string]int{"A Book.epub": 200, "../x.epub": 404, "notes.docx": 404} {
		rec := httptest.NewRecorder()
		inboxRoute(rec, httptest.NewRequest("GET", "/api/inbox/file?name="+strings.ReplaceAll(name, " ", "%20"), nil), "/api/inbox/file")
		if rec.Code != want {
			t.Errorf("%s: %d, want %d", name, rec.Code, want)
		}
	}
	// added files move aside, keeping an earlier one of the same name
	os.MkdirAll(filepath.Join(dir, inboxDone), 0o755)
	os.WriteFile(filepath.Join(dir, inboxDone, "A Book.epub"), []byte("old"), 0o644)
	if code, _ := inboxMarkDone("A Book.epub"); code != 200 {
		t.Fatal("done failed")
	}
	if _, err := os.Stat(filepath.Join(dir, inboxDone, "A Book (2).epub")); err != nil {
		t.Fatal("the added file wasn't moved aside")
	}
	if code, _ := inboxMarkDone("../../etc/passwd"); code != 400 {
		t.Fatal("a path outside the inbox was accepted")
	}
	if code, out := inboxSet("off", ""); code != 200 || out["on"] != false {
		t.Fatal("couldn't turn it off")
	}
	rec := httptest.NewRecorder()
	if !inboxRoute(rec, httptest.NewRequest(http.MethodGet, "/api/inbox", nil), "/api/inbox") || rec.Code != 200 {
		t.Fatal("GET /api/inbox")
	}
}
