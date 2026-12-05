package main

// The inbox folder: ebook, comic, PDF and audiobook files dropped into it (by a browser download, another
// app, or a sync app from another computer) are added to the library by the page, which asks for the list
// every so often. Files it has added move into a subfolder, so nothing is deleted and nothing is added twice.
//
//	GET  /api/inbox                    {on, path, default, missing, files:[{name,size}]}
//	POST /api/inbox {mode:"on"|"off"}  turns it on (the usual folder, made if needed) or off
//	POST /api/inbox {path}             uses that folder
//	GET  /api/inbox/file?name=…        the file's bytes
//	POST /api/inbox/done {name}        moves it into the "Added to Storytime" subfolder

import (
	"bufio"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const inboxDone = "Added to Storytime"

var inboxMu sync.Mutex

var inboxExt = map[string]bool{".epub": true, ".txt": true, ".cbz": true, ".cbr": true, ".cb7": true, ".pdf": true, ".mp3": true, ".m4b": true, ".m4a": true}

func inboxPtr() string { return filepath.Join(dataDir, "inbox-folder") }

// the Downloads folder, as the desktop names it (it may be translated, or moved)
func downloadsDir() string {
	h, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	if f, err := os.Open(filepath.Join(h, ".config", "user-dirs.dirs")); err == nil {
		defer f.Close()
		sc := bufio.NewScanner(f)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if v, ok := strings.CutPrefix(line, "XDG_DOWNLOAD_DIR="); ok {
				v = strings.Trim(v, `"`)
				v = strings.Replace(v, "$HOME", h, 1)
				if filepath.IsAbs(v) {
					return v
				}
			}
		}
	}
	return filepath.Join(h, "Downloads")
}

func inboxDefault() string { return filepath.Join(downloadsDir(), "Storytime Inbox") }

func inboxChosen() string {
	b, _ := os.ReadFile(inboxPtr())
	return strings.TrimSpace(string(b))
}

// files ready to add: known kinds, not hidden, and not still being copied (unchanged for a few seconds)
func inboxFiles(dir string) []map[string]any {
	out := []map[string]any{}
	ents, err := os.ReadDir(dir)
	if err != nil {
		return out
	}
	for _, e := range ents {
		n := e.Name()
		if e.IsDir() || strings.HasPrefix(n, ".") || !inboxExt[strings.ToLower(filepath.Ext(n))] {
			continue
		}
		st, err := e.Info()
		if err != nil || !st.Mode().IsRegular() || st.Size() == 0 || time.Since(st.ModTime()) < 3*time.Second {
			continue
		}
		out = append(out, map[string]any{"name": n, "size": st.Size()})
		if len(out) >= 200 {
			break
		}
	}
	return out
}

func inboxInfo() map[string]any {
	p := inboxChosen()
	info := map[string]any{"on": p != "", "path": p, "default": inboxDefault(), "missing": "", "files": []map[string]any{}}
	if p == "" {
		return info
	}
	if st, err := os.Stat(p); err != nil || !st.IsDir() {
		info["missing"] = p
		return info
	}
	info["files"] = inboxFiles(p)
	return info
}

func inboxSet(mode, raw string) (int, map[string]any) {
	if mode == "off" {
		os.Remove(inboxPtr())
		return 200, inboxInfo()
	}
	path := strings.TrimSpace(raw)
	if mode == "on" {
		path = inboxDefault()
		if err := os.MkdirAll(path, 0o755); err != nil {
			return 400, map[string]any{"error": "Storytime couldn’t make the folder " + path + "."}
		}
	}
	if strings.HasPrefix(path, "~") {
		if h, err := os.UserHomeDir(); err == nil {
			path = filepath.Join(h, strings.TrimPrefix(path[1:], string(filepath.Separator)))
		}
	}
	if path == "" || !filepath.IsAbs(path) {
		return 400, map[string]any{"error": "Type the full path of a folder."}
	}
	path = filepath.Clean(path)
	if st, err := os.Stat(path); err != nil || !st.IsDir() {
		return 400, map[string]any{"error": "That folder doesn’t exist. Create it first, or plug in the drive."}
	}
	test := filepath.Join(path, ".storytime-write-test")
	if os.WriteFile(test, []byte("ok"), 0o600) != nil {
		return 400, map[string]any{"error": "Storytime can’t save in that folder."}
	}
	os.Remove(test)
	if err := os.WriteFile(inboxPtr(), []byte(path), 0o600); err != nil {
		return 500, map[string]any{"error": err.Error()}
	}
	return 200, inboxInfo()
}

// a file in the inbox, by its plain name only
func inboxPath(name string) string {
	dir := inboxChosen()
	if dir == "" || name == "" || name != filepath.Base(name) || strings.HasPrefix(name, ".") || !inboxExt[strings.ToLower(filepath.Ext(name))] {
		return ""
	}
	return filepath.Join(dir, name)
}

func inboxMarkDone(name string) (int, map[string]any) {
	p := inboxPath(name)
	if p == "" {
		return 400, map[string]any{"error": "not in the inbox"}
	}
	if _, err := os.Stat(p); err != nil {
		return 200, map[string]any{} // already moved
	}
	dest := filepath.Join(filepath.Dir(p), inboxDone)
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return 500, map[string]any{"error": err.Error()}
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	target := filepath.Join(dest, name)
	for i := 2; ; i++ {
		if _, err := os.Stat(target); os.IsNotExist(err) {
			break
		}
		target = filepath.Join(dest, base+" ("+strconv.Itoa(i)+")"+ext)
	}
	if err := os.Rename(p, target); err != nil {
		return 500, map[string]any{"error": err.Error()}
	}
	return 200, map[string]any{}
}

// the /api/inbox routes; false when the path isn't one of them
func inboxRoute(w http.ResponseWriter, r *http.Request, p string) bool {
	inboxMu.Lock()
	defer inboxMu.Unlock()
	switch {
	case p == "/api/inbox" && r.Method == "GET":
		b, _ := json.Marshal(inboxInfo())
		send(w, 200, "application/json", b)
	case p == "/api/inbox" && r.Method == "POST":
		var req struct{ Mode, Path string }
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<16))
		json.Unmarshal(body, &req)
		code, out := inboxSet(req.Mode, req.Path)
		b, _ := json.Marshal(out)
		send(w, code, "application/json", b)
	case p == "/api/inbox/file" && r.Method == "GET":
		fp := inboxPath(r.URL.Query().Get("name"))
		f, err := os.Open(fp)
		if fp == "" || err != nil {
			send(w, 404, "text/plain", nil)
			return true
		}
		defer f.Close()
		st, _ := f.Stat()
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeContent(w, r, "", st.ModTime(), f)
	case p == "/api/inbox/done" && r.Method == "POST":
		var req struct{ Name string }
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<12))
		json.Unmarshal(body, &req)
		code, out := inboxMarkDone(req.Name)
		b, _ := json.Marshal(out)
		send(w, code, "application/json", b)
	default:
		return false
	}
	return true
}
