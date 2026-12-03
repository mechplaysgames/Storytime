package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// a change that waited on a phone without Wi-Fi doesn't overwrite a newer one made on the computer
func TestLateChangeFromPhone(t *testing.T) {
	dataDir = t.TempDir()
	libDir, dbFile, blobDir = dataDir, filepath.Join(dataDir, "db.json"), filepath.Join(dataDir, "blobs")
	db = map[string]json.RawMessage{}
	post := func(body string) {
		r := httptest.NewRequest("POST", "/api/db", strings.NewReader(body))
		w := httptest.NewRecorder()
		dbPost(w, r)
	}
	now := time.Now().UnixMilli()
	post(`[{"op":"set","path":"books/a","data":{"title":"newer, on the computer"}}]`)
	post(`[{"op":"set","path":"books/a","data":{"title":"older, from the phone"},"t":` + itoa(now-60000) + `},
	       {"op":"set","path":"books/b","data":{"title":"new from the phone"},"t":` + itoa(now-60000) + `}]`)
	if !strings.Contains(string(db["books/a"]), "newer") {
		t.Errorf("books/a = %s", db["books/a"])
	}
	if !strings.Contains(string(db["books/b"]), "new from the phone") || syncMarks(db)["books/b"][0] != now-60000 {
		t.Errorf("books/b = %s, %v", db["books/b"], syncMarks(db)["books/b"])
	}
	_ = http.StatusOK
}

func itoa(n int64) string { b, _ := json.Marshal(n); return string(b) }
