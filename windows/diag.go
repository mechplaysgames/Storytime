package main

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var diagMu sync.Mutex

// diagLog adds a line to desktop.log in the data folder (the file the desktop app logs crashes and hangs to)
func diagLog(msg string) {
	msg = strings.Map(func(r rune) rune {
		if r < 32 {
			return ' '
		}
		return r
	}, strings.TrimSpace(msg))
	if msg == "" {
		return
	}
	diagMu.Lock()
	defer diagMu.Unlock()
	p := filepath.Join(dataDir, "desktop.log")
	if st, err := os.Stat(p); err == nil && st.Size() > 256*1024 {
		os.Rename(p, p+".old")
	}
	f, err := os.OpenFile(p, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	f.WriteString(time.Now().UTC().Format("2006-01-02T15:04:05.000Z") + " " + msg + "\n")
}

// workDir: where comics being unpacked and copies of a Kobo's database go for a moment. In the data folder,
// on disk: /tmp is often kept in memory (as on Fedora and Bazzite), and a comic can be hundreds of megabytes.
func workDir() string {
	if dataDir == "" {
		return os.TempDir()
	}
	d := filepath.Join(dataDir, "tmp")
	if os.MkdirAll(d, 0o700) != nil {
		return os.TempDir()
	}
	return d
}

// cleanWork removes what an earlier run left behind (it stopped mid-way)
func cleanWork() {
	ents, err := os.ReadDir(filepath.Join(dataDir, "tmp"))
	if err != nil {
		return
	}
	for _, e := range ents {
		if info, err := e.Info(); err == nil && time.Since(info.ModTime()) > 6*time.Hour && strings.HasPrefix(e.Name(), "storytime-") {
			os.RemoveAll(filepath.Join(dataDir, "tmp", e.Name()))
		}
	}
}
