package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSelfUpdate(t *testing.T) {
	newBin := []byte("#!/bin/sh\necho new storytime\n")
	sum := sha256.Sum256(newBin)
	good := true
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1.7.0/SHA256SUMS.txt":
			h := hex.EncodeToString(sum[:])
			if !good {
				h = "0000000000000000000000000000000000000000000000000000000000000000"
			}
			fmt.Fprintf(w, "%s  Storytime-x86_64.AppImage\n%s  %s\n", "ab", h, updAssetName())
		case "/v1.7.0/" + updAssetName():
			w.Write(newBin)
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()
	updBase = srv.URL + "/"
	dir := t.TempDir()
	app := filepath.Join(dir, "Storytime.AppImage")
	os.WriteFile(app, []byte("old"), 0o755)
	t.Setenv("APPIMAGE", app)
	t.Setenv("FLATPAK_ID", "")
	wait := func() map[string]any {
		for i := 0; i < 100; i++ {
			if s := updInfo(); s["state"] != "downloading" {
				return s
			}
			time.Sleep(20 * time.Millisecond)
		}
		return updInfo()
	}
	if code, _ := updStart("1.7.0; rm -rf /"); code != 400 {
		t.Fatal("a bad version should be refused")
	}
	// a wrong checksum: the old file stays
	good = false
	updStart("v1.7.0")
	if s := wait(); s["state"] != "error" {
		t.Fatalf("want an error, got %v", s)
	}
	if b, _ := os.ReadFile(app); string(b) != "old" {
		t.Fatal("the old AppImage should be untouched")
	}
	good = true
	updStart("v1.7.0")
	if s := wait(); s["state"] != "ready" {
		t.Fatalf("want ready, got %v", s)
	}
	if b, _ := os.ReadFile(app); string(b) != string(newBin) {
		t.Fatal("the new AppImage should be in place")
	}
	if st, _ := os.Stat(app); st.Mode()&0o111 == 0 {
		t.Fatal("the new AppImage should be executable")
	}
}
