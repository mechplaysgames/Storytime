package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// comics and PDFs are much bigger than ebooks: they go to disk whole and come back the same
func TestLargeBookFile(t *testing.T) {
	dataDir = t.TempDir()
	blobDir = filepath.Join(dataDir, "blobs")
	os.MkdirAll(blobDir, 0o700)
	token = "tok"
	port = 47811
	host := "127.0.0.1:47811"
	big := bytes.Repeat([]byte("0123456789abcdef"), 30<<20/16) // 30 MB, over the old 25 MB limit
	r := httptest.NewRequest("POST", "http://127.0.0.1/_blob", bytes.NewReader(big))
	r.Host = host
	r.Header.Set("X-Storytime", "1")
	r.Header.Set("Content-Type", "application/octet-stream")
	r.AddCookie(cookieFor())
	w := httptest.NewRecorder()
	handler(w, r)
	if w.Code != 200 {
		t.Fatalf("upload: %d %s", w.Code, w.Body.String())
	}
	var out struct{ ID string }
	json.Unmarshal(w.Body.Bytes(), &out)
	g := httptest.NewRequest("GET", "http://127.0.0.1/_blob/"+out.ID, nil)
	g.Host = host
	g.AddCookie(cookieFor())
	w = httptest.NewRecorder()
	handler(w, g)
	got, _ := io.ReadAll(w.Result().Body)
	if w.Code != 200 || !bytes.Equal(got, big) {
		t.Fatalf("download: %d, %d bytes", w.Code, len(got))
	}
	// an empty upload is refused, and nothing is left behind
	e := httptest.NewRequest("POST", "http://127.0.0.1/_blob", bytes.NewReader(nil))
	e.Host = host
	e.Header.Set("X-Storytime", "1")
	e.AddCookie(cookieFor())
	w = httptest.NewRecorder()
	handler(w, e)
	if w.Code != 400 {
		t.Fatalf("empty upload: %d", w.Code)
	}
	if n, _ := os.ReadDir(blobDir); len(n) != 2 { // the 30 MB file and its .type
		t.Fatalf("files left: %d", len(n))
	}
}

func cookieFor() *http.Cookie { return &http.Cookie{Name: cookieName(), Value: token} }

// a stored file is never served as a page that could run in Storytime's own window
func TestStoredFilesNeverRunAsPages(t *testing.T) {
	dataDir = t.TempDir()
	blobDir = filepath.Join(dataDir, "blobs")
	os.MkdirAll(blobDir, 0o700)
	token = "tok"
	port = 47811
	host := "127.0.0.1:47811"
	r := httptest.NewRequest("POST", "http://127.0.0.1/_blob", bytes.NewReader([]byte("<script>alert(1)</script>")))
	r.Host = host
	r.Header.Set("X-Storytime", "1")
	r.Header.Set("Content-Type", "text/html")
	r.AddCookie(cookieFor())
	w := httptest.NewRecorder()
	handler(w, r)
	var out struct{ ID string }
	json.Unmarshal(w.Body.Bytes(), &out)
	g := httptest.NewRequest("GET", "http://127.0.0.1/_blob/"+out.ID, nil)
	g.Host = host
	g.AddCookie(cookieFor())
	w = httptest.NewRecorder()
	handler(w, g)
	if ct := w.Header().Get("Content-Type"); ct != "application/octet-stream" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("served as %q", ct)
	}
}
