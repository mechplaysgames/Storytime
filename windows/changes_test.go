package main

import (
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// an open page asks what changed since it last looked, and gets just those entries, not its own
func TestLiveChanges(t *testing.T) {
	dataDir = t.TempDir()
	libDir, dbFile, blobDir = dataDir, filepath.Join(dataDir, "db.json"), filepath.Join(dataDir, "blobs")
	db = map[string]json.RawMessage{}
	post := func(page, body string) {
		r := httptest.NewRequest("POST", "/api/db", strings.NewReader(body))
		r.Header.Set("X-Storytime-Page", page)
		dbPost(httptest.NewRecorder(), r)
	}
	ask := func(since int, page string) map[string]any {
		r := httptest.NewRequest("GET", "/api/changes?since="+strconv.Itoa(since)+"&page="+page, nil)
		w := httptest.NewRecorder()
		changesGet(w, r)
		var j map[string]any
		json.Unmarshal(w.Body.Bytes(), &j)
		return j
	}
	start := rev
	post("phone", `[{"op":"set","path":"books/a","data":{"title":"one"}}]`)
	post("laptop", `[{"op":"set","path":"books/b","data":{"title":"two"}},{"op":"delete","path":"books/gone"}]`)
	j := ask(start, "phone")
	docs, _ := j["docs"].(map[string]any)
	if int(j["rev"].(float64)) != start+2 || len(docs) != 2 || docs["books/gone"] != nil || docs["books/b"] == nil || docs["books/a"] != nil {
		t.Errorf("phone got %v", j)
	}
	if d := ask(start, "laptop")["docs"].(map[string]any); len(d) != 1 || d["books/a"] == nil {
		t.Errorf("laptop got %v", d)
	}
	if j := ask(start+2, "phone"); len(j) != 1 {
		t.Errorf("nothing new: %v", j)
	}
	if j := ask(-1, "x"); j["reset"] != true {
		t.Errorf("too far back: %v", j)
	}
	// something bigger than an edit: all of it
	noteChange(true)
	if j := ask(start+2, "phone"); j["reset"] != true {
		t.Errorf("after a reset: %v", j)
	}
}
