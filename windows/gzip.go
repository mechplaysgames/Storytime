package main

// Phones, tablets and away-from-home devices get the page and the library packed (gzip): over Wi-Fi or a
// home's upload speed that's most of the wait when Storytime opens. This computer's own window isn't sent
// anything packed, as nothing has to travel. Stored files (/_blob/) are left alone: covers, books and audio are
// packed already, and are asked for in pieces.

import (
	"bytes"
	"compress/gzip"
	"hash/fnv"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

const gzipMin = 1400 // smaller answers fit in one packet anyway

func gzipPath(p string) bool {
	return p == "/" || p == "/index.html" || p == "/shim.js" || p == "/sw.js" || p == "/api/db" || p == "/api/changes" ||
		(strings.HasPrefix(p, "/fonts/") && (strings.HasSuffix(p, ".css") || strings.HasSuffix(p, ".mjs")))
}

func takesGzip(r *http.Request) bool {
	for _, part := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
		f := strings.Split(strings.ReplaceAll(part, " ", ""), ";")
		if strings.EqualFold(f[0], "gzip") {
			return len(f) < 2 || strings.Trim(strings.TrimPrefix(f[1], "q="), "0.") != ""
		}
	}
	return false
}

// answers here are written in one go (see send), so each is packed as a whole
type gzipWriter struct {
	http.ResponseWriter
	code int
}

func (g *gzipWriter) WriteHeader(code int) { g.code = code }

func (g *gzipWriter) Write(b []byte) (int, error) {
	code := g.code
	if code == 0 {
		code = 200
	}
	g.code = -1
	if code < 0 { // already begun
		return g.ResponseWriter.Write(b)
	}
	h := g.ResponseWriter.Header()
	if code == 200 && len(b) >= gzipMin && h.Get("Content-Encoding") == "" {
		h.Set("Content-Encoding", "gzip")
		z := gzipped(b, gzip.BestSpeed)
		g.ResponseWriter.WriteHeader(code)
		if _, err := g.ResponseWriter.Write(z); err != nil {
			return 0, err
		}
		return len(b), nil
	}
	g.ResponseWriter.WriteHeader(code)
	return g.ResponseWriter.Write(b)
}

func gzipped(b []byte, level int) []byte {
	var z bytes.Buffer
	w, _ := gzip.NewWriterLevel(&z, level)
	w.Write(b)
	w.Close()
	return z.Bytes()
}

// handler, for the phone and away listeners
func packedHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" || !gzipPath(r.URL.Path) {
		handler(w, r)
		return
	}
	w.Header().Add("Vary", "Accept-Encoding")
	if !takesGzip(r) {
		handler(w, r)
		return
	}
	g := &gzipWriter{ResponseWriter: w}
	handler(g, r)
	if g.code > 0 { // an answer without a body
		w.WriteHeader(g.code)
	}
}

// the app's own page and script: the same until Storytime is updated, so a device that has this version already
// is only told so (it still asks each time, and only a signed-in device gets this far)
type packedFile struct {
	tag string
	z   []byte
}

var (
	appFiles   = map[string]packedFile{}
	appFilesMu sync.Mutex
)

func sendApp(w http.ResponseWriter, r *http.Request, name, ctype string, b []byte) {
	if !isLAN(r) {
		send(w, 200, ctype, b)
		return
	}
	appFilesMu.Lock()
	f, ok := appFiles[name]
	if !ok {
		h := fnv.New64a()
		h.Write(b)
		f = packedFile{`W/"` + strconv.FormatUint(h.Sum64(), 36) + `"`, gzipped(b, gzip.BestCompression)}
		appFiles[name] = f
	}
	appFilesMu.Unlock()
	w.Header().Set("ETag", f.tag)
	w.Header().Set("Cache-Control", "private, no-cache")
	if r.Header.Get("If-None-Match") == f.tag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", ctype)
	if takesGzip(r) {
		w.Header().Set("Content-Encoding", "gzip")
		b = f.z
	}
	w.WriteHeader(200)
	w.Write(b)
}
