package main

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func phoneGet(t *testing.T, path string, head map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest("GET", path, nil)
	r.Host = "192.168.1.5:48321"
	r.Header.Set("X-Storytime", "1")
	r.AddCookie(&http.Cookie{Name: "stl_48321", Value: "secret"})
	for k, v := range head {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	lanSrv := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		packedHandler(w, r.WithContext(context.WithValue(r.Context(), lanKey{}, true)))
	})
	lanSrv.ServeHTTP(w, r)
	return w
}

func usePhone(t *testing.T) {
	t.Helper()
	oldP, oldPort, oldDB, oldLib, oldBlob, oldFile := phone, lanPort, db, libDir, blobDir, dbFile
	t.Cleanup(func() { phone, lanPort, db, libDir, blobDir, dbFile = oldP, oldPort, oldDB, oldLib, oldBlob, oldFile })
	phone.On, phone.Secret, lanPort = true, "secret", 48321
	libDir = t.TempDir()
	blobDir, dbFile = filepath.Join(libDir, "blobs"), filepath.Join(libDir, "db.json")
	os.MkdirAll(blobDir, 0o700)
	db = map[string]json.RawMessage{"books/a": json.RawMessage(`{"title":"` + strings.Repeat("long ", 1000) + `"}`)}
}

func unpack(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	if w.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("not packed: %v", w.Header())
	}
	z, err := gzip.NewReader(w.Body)
	if err != nil {
		t.Fatal(err)
	}
	b, err := io.ReadAll(z)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestPhonesGetThingsPacked(t *testing.T) {
	usePhone(t)
	gz := map[string]string{"Accept-Encoding": "gzip, deflate"}
	w := phoneGet(t, "/api/db", gz)
	if s := unpack(t, w); w.Code != 200 || !strings.Contains(s, "long long") {
		t.Fatalf("the library: %d %.80s", w.Code, s)
	}
	if w := phoneGet(t, "/api/db", map[string]string{"Accept-Encoding": "gzip;q=0"}); w.Header().Get("Content-Encoding") != "" || !strings.Contains(w.Body.String(), "long long") {
		t.Fatal("packed for a device that doesn't take it")
	}
	w = phoneGet(t, "/", gz)
	page, _ := web.ReadFile("web/index.html")
	if s := unpack(t, w); s != string(page) || w.Header().Get("X-Storytime-App") != "1" {
		t.Fatal("the page isn't the page")
	}
	tag := w.Header().Get("ETag")
	w = phoneGet(t, "/", map[string]string{"Accept-Encoding": "gzip", "If-None-Match": tag})
	if w.Code != 304 || w.Body.Len() != 0 || w.Header().Get("X-Storytime-App") != "1" {
		t.Fatalf("a device that has the page got %d, %d bytes", w.Code, w.Body.Len())
	}
	phone.Secret = "changed" // signed out: never told that its kept page is still good
	if w = phoneGet(t, "/", map[string]string{"Accept-Encoding": "gzip", "If-None-Match": tag}); w.Code != 403 {
		t.Fatalf("signed out, but got %d", w.Code)
	}
}

func TestStoredFilesStayInPieces(t *testing.T) {
	usePhone(t)
	os.WriteFile(filepath.Join(blobDir, "abcdefgh12"), []byte(strings.Repeat("0123456789", 1000)), 0o600)
	w := phoneGet(t, "/_blob/abcdefgh12", map[string]string{"Accept-Encoding": "gzip", "Range": "bytes=10-14"})
	if w.Code != 206 || w.Body.String() != "01234" || w.Header().Get("Content-Encoding") != "" {
		t.Fatalf("%d %q %v", w.Code, w.Body.String(), w.Header())
	}
}

func TestSilentSiteGivesUpInTime(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	usePhone(t)
	t0 := time.Now()
	w := phoneGet(t, "/api/fetch?wait=1&url=http://"+ln.Addr().String()+"/", nil)
	if took := time.Since(t0); w.Code != 504 || took > 4*time.Second {
		t.Fatalf("%d after %s", w.Code, took)
	}
}
