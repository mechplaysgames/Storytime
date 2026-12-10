package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// db.json's time changing on its own (a drive that keeps times less exactly, or a sync app touching it)
// isn't a change: the open window mustn't be told to start over
func TestFreshIgnoresTouchedFile(t *testing.T) {
	dataDir = t.TempDir()
	libDir = dataDir
	dbFile = filepath.Join(dataDir, "db.json")
	db = map[string]json.RawMessage{"books/a": json.RawMessage(`{"title":"A"}`)}
	saveDB()
	before := ext
	later := time.Now().Add(3 * time.Second)
	os.Chtimes(dbFile, later, later)
	fresh()
	if ext != before {
		t.Fatalf("a touched db.json counted as a change (ext %d → %d)", before, ext)
	}
	if fileSig(dbFile) != dbSig {
		t.Fatal("the new time wasn't remembered")
	}
	// a real change from elsewhere still comes in
	os.WriteFile(dbFile, []byte(`{"books/a":{"title":"A"},"books/b":{"title":"B"}}`), 0o600)
	later = later.Add(2 * time.Second)
	os.Chtimes(dbFile, later, later)
	fresh()
	if ext == before || db["books/b"] == nil {
		t.Fatal("a real change from another computer was missed")
	}
}
