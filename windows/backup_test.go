package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBackupFolder(t *testing.T) {
	dataDir = t.TempDir()
	usb := t.TempDir()
	dbFile = filepath.Join(dataDir, "db.json")
	for i := 0; i < 9; i++ {
		os.WriteFile(filepath.Join(usb, "holiday-"+string(rune('a'+i))+".jpg"), nil, 0o600)
		os.WriteFile(filepath.Join(usb, "db-2026-01-0"+string(rune('1'+i))+".json"), []byte("{}"), 0o600)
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
	if own != 7 || other != 9 {
		t.Errorf("kept %d backups and %d other files, want 7 and 9", own, other)
	}
	if code, out := setBackups("default", ""); code != 200 || out["isDefault"] != true {
		t.Errorf("going back: %d %v", code, out)
	}
}
