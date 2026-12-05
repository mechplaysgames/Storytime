package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// unpack a sample archive the way an added comic is; the samples hold text, not pictures, so "no pages"
// is expected for them and what matters is what came out
func cbzOf(t *testing.T, name string) (map[string]string, error) {
	t.Helper()
	b, err := os.ReadFile("testdata/archives/" + name)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	err = toCBZ(bytes.NewReader(b), int64(len(b)), &out)
	got := map[string]string{}
	if z, zerr := zip.NewReader(bytes.NewReader(out.Bytes()), int64(out.Len())); zerr == nil {
		for _, f := range z.File {
			if f.Method != zip.Store && !strings.HasSuffix(f.Name, ".xml") && !strings.HasSuffix(f.Name, ".txt") {
				t.Errorf("%s: %s is packed again (pictures should be stored as they are)", name, f.Name)
			}
			r, _ := f.Open()
			h := sha256.New()
			io.Copy(h, r)
			got[f.Name] = hex.EncodeToString(h.Sum(nil))[:12]
		}
	}
	return got, err
}

func TestToCBZ7Zip(t *testing.T) {
	// the same files, packed three ways, come out the same
	copyOut, err := cbzOf(t, "7zip_copy.7z")
	if !errors.Is(err, errNoPages) || len(copyOut) != 1 {
		t.Fatalf("stored 7z: %v %v", err, copyOut)
	}
	lz2, err := cbzOf(t, "7zip_lzma2.7z")
	if !errors.Is(err, errNoPages) || len(lz2) != 1 || lz2["file1"] == "" {
		t.Fatalf("LZMA2 7z: %v %v", err, lz2)
	}
	// LZMA and LZMA2 folders, solid, with a folder inside and a packed list of files
	mixed, err := cbzOf(t, "7zip_lzma1_lzma2.7z")
	if !errors.Is(err, errNoPages) || len(mixed) != 8 || mixed["dir1/file1"] != mixed["dir1/zfile1"] || mixed["file4"] != mixed["zfile4"] || mixed["file2"] == mixed["file3"] {
		t.Fatalf("LZMA + LZMA2 7z: %v %v", err, mixed)
	}
	if _, err := cbzOf(t, "7zip_encryption_header.7z"); !errors.Is(err, errLocked) {
		t.Fatalf("a password-protected 7z should say so, got %v", err)
	}
	if _, err := cbzOf(t, "7zip_bcj_lzma2.7z"); err == nil || !strings.Contains(err.Error(), "repack") {
		t.Fatalf("a 7z packed with a program filter should ask for repacking, got %v", err)
	}
}

func TestToCBZRar(t *testing.T) {
	// RAR 2.9 (with a folder) and RAR 5 (solid)
	r4, err := cbzOf(t, "rar.rar")
	if !errors.Is(err, errNoPages) || r4["test.txt"] == "" || r4["test.txt"] != r4["testdir/test.txt"] {
		t.Fatalf("RAR 4: %v %v", err, r4)
	}
	best, err := cbzOf(t, "rar_compress_best.rar")
	if !errors.Is(err, errNoPages) || best["LibarchiveAddingTest.html"] == "" || best["LibarchiveAddingTest.html"] != best["testdir/LibarchiveAddingTest.html"] {
		t.Fatalf("RAR 4 (best compression): %v %v", err, best)
	}
	r5, err := cbzOf(t, "rar5_solid.rar")
	if !errors.Is(err, errNoPages) || len(r5) != 7 {
		t.Fatalf("RAR 5 solid: %v %v", err, r5)
	}
	if _, err := cbzOf(t, "rar4_encrypted.rar"); !errors.Is(err, errLocked) {
		t.Fatalf("a password-protected RAR should say so, got %v", err)
	}
	if _, err := cbzOf(t, "rar5_multiarchive.part01.rar"); err == nil || !strings.Contains(err.Error(), "several parts") {
		t.Fatalf("one part of a split RAR should say so, got %v", err)
	}
}

func TestToCBZRoute(t *testing.T) {
	// a ZIP named .cbr is passed straight through
	var zb bytes.Buffer
	zw := zip.NewWriter(&zb)
	w, _ := zw.Create("001.png")
	w.Write([]byte("\x89PNG not really"))
	zw.Close()
	rec := httptest.NewRecorder()
	tocbzRoute(rec, httptest.NewRequest("POST", "/api/tocbz", bytes.NewReader(zb.Bytes())))
	if rec.Code != 200 || !bytes.Equal(rec.Body.Bytes(), zb.Bytes()) {
		t.Fatalf("zip: %d", rec.Code)
	}
	// pictures come out with their names, macOS leftovers and thumbnails don't
	var out bytes.Buffer
	c := newCBZ(&out)
	for _, n := range []string{"Issue 1/001.jpg", "__MACOSX/Issue 1/._001.jpg", "Issue 1/Thumbs.db", "Issue 1/.DS_Store", "ComicInfo.xml", "Issue 1/001.jpg"} {
		if err := c.add(n, time.Time{}, strings.NewReader("x")); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.close(); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(cbzNames(out.Bytes()), ","); got != "ComicInfo.xml,Issue 1/001.jpg" {
		t.Fatalf("kept %s", got)
	}
	// what isn't a comic archive, and a locked one
	for body, want := range map[string]string{"just some text": "isn't a RAR", "": "isn't a RAR"} {
		rec := httptest.NewRecorder()
		tocbzRoute(rec, httptest.NewRequest("POST", "/api/tocbz", strings.NewReader(body)))
		if rec.Code != 422 || !strings.Contains(rec.Body.String(), want) {
			t.Fatalf("%q: %d %s", body, rec.Code, rec.Body.String())
		}
	}
	b, _ := os.ReadFile("testdata/archives/rar4_encrypted.rar")
	rec = httptest.NewRecorder()
	tocbzRoute(rec, httptest.NewRequest("POST", "/api/tocbz", bytes.NewReader(b)))
	if rec.Code != 422 || !strings.Contains(rec.Body.String(), "password-protected") {
		t.Fatalf("locked: %d %s", rec.Code, rec.Body.String())
	}
}
