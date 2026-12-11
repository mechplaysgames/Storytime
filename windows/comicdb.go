package main

// Comic databases: Comic Vine and Metron, with the person's own free key or account. The key and
// password stay in comicdb.json on this computer, and the page asks
// through here (neither site lets a web page ask it directly).

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

var (
	comicMu    sync.Mutex
	comicCreds struct {
		CV string `json:"cv"`
		MU string `json:"mu"`
		MP string `json:"mp"`
		HC string `json:"hc"` // Hardcover (books): the person's own API token
	}
	comicCache = map[string]comicHit{} // the same question within an hour isn't asked again
	cvPath     = regexp.MustCompile(`^(search|volumes|issues|issue/4000-\d+|volume/4050-\d+)/$`)
	metronPath = regexp.MustCompile(`^(issue|series)/(\d+/)?$`)
	cvKeyRe    = regexp.MustCompile(`^[A-Za-z0-9]{20,64}$`)
)

type comicHit struct {
	at   time.Time
	code int
	body []byte
}

func comicFile() string { return filepath.Join(dataDir, "comicdb.json") }

func loadComicDB() {
	if b, err := os.ReadFile(comicFile()); err == nil {
		json.Unmarshal(b, &comicCreds)
	}
}

func cvBase() string {
	if v := os.Getenv("STORYTIME_CV_BASE"); v != "" {
		return v
	}
	return "https://comicvine.gamespot.com/api/"
}

func metronBase() string {
	if v := os.Getenv("STORYTIME_METRON_BASE"); v != "" {
		return v
	}
	return "https://metron.cloud/api/"
}

func comicInfo() map[string]any { // call with comicMu held
	return map[string]any{"cv": comicCreds.CV != "", "metron": comicCreds.MU != "" && comicCreds.MP != "", "metronUser": comicCreds.MU, "hardcover": comicCreds.HC != ""}
}

func comicDBGet(w http.ResponseWriter, r *http.Request) {
	comicMu.Lock()
	b, _ := json.Marshal(comicInfo())
	comicMu.Unlock()
	send(w, 200, "application/json", b)
}

func comicDBSet(w http.ResponseWriter, r *http.Request) {
	var req map[string]any
	body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<14))
	if json.Unmarshal(body, &req) != nil {
		send(w, 400, "application/json", []byte("{}"))
		return
	}
	str := func(k string) string { s, _ := req[k].(string); return strings.TrimSpace(s) }
	comicMu.Lock()
	defer comicMu.Unlock()
	if _, ok := req["cv"]; ok {
		k := str("cv")
		if k != "" && !cvKeyRe.MatchString(k) {
			jsonOut(w, 400, map[string]any{"error": "That doesn't look like a Comic Vine API key. Copy it from comicvine.gamespot.com/api."})
			return
		}
		comicCreds.CV = k
	}
	if _, ok := req["metronUser"]; ok {
		comicCreds.MU = cleanName(str("metronUser"), 150)
		if comicCreds.MU == "" {
			comicCreds.MP = ""
		}
	}
	if _, ok := req["hardcover"]; ok {
		k := str("hardcover")
		if len(k) > 7 && strings.EqualFold(k[:7], "bearer ") {
			k = strings.TrimSpace(k[7:])
		}
		if k != "" && (len(k) > 4000 || !hcKeyRe.MatchString(k)) {
			jsonOut(w, 400, map[string]any{"error": "That doesn't look like a Hardcover API token. Copy it from hardcover.app/account/api."})
			return
		}
		comicCreds.HC = k
	}
	if p, _ := req["metronPass"].(string); p != "" {
		if len(p) > 200 {
			p = p[:200]
		}
		comicCreds.MP = p
	}
	b, _ := json.Marshal(comicCreds)
	tmp := comicFile() + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, comicFile())
	}
	comicCache = map[string]comicHit{}
	jsonOut(w, 200, comicInfo())
}

// one question to Comic Vine or Metron, with the saved key or account added here
func comicDBProxy(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	src, path := q.Get("src"), q.Get("path")
	rest := url.Values{}
	for k, v := range q {
		if k != "src" && k != "path" && k != "api_key" && k != "format" && len(v) > 0 && v[0] != "" {
			rest.Set(k, v[0])
		}
	}
	comicMu.Lock()
	creds := comicCreds
	comicMu.Unlock()
	var key, full string
	var rq *http.Request
	switch src {
	case "cv":
		if creds.CV == "" {
			send(w, 409, "application/json", []byte(`{"error":"nokey"}`))
			return
		}
		if !cvPath.MatchString(path) {
			send(w, 400, "application/json", []byte("{}"))
			return
		}
		rest.Set("format", "json")
		key = cvBase() + path + "?" + rest.Encode()
		full = key + "&api_key=" + url.QueryEscape(creds.CV)
		rq, _ = http.NewRequest("GET", full, nil)
	case "metron":
		if creds.MU == "" || creds.MP == "" {
			send(w, 409, "application/json", []byte(`{"error":"nokey"}`))
			return
		}
		if !metronPath.MatchString(path) {
			send(w, 400, "application/json", []byte("{}"))
			return
		}
		key = metronBase() + path
		if len(rest) > 0 {
			key += "?" + rest.Encode()
		}
		rq, _ = http.NewRequest("GET", key, nil)
		rq.SetBasicAuth(creds.MU, creds.MP)
	default:
		send(w, 400, "application/json", []byte("{}"))
		return
	}
	comicMu.Lock()
	hit, ok := comicCache[key]
	comicMu.Unlock()
	if ok && time.Since(hit.at) < time.Hour {
		send(w, hit.code, "application/json", hit.body)
		return
	}
	rq.Header.Set("User-Agent", ua)
	rq.Header.Set("Accept", "application/json")
	resp, err := client.Do(rq)
	if err != nil {
		send(w, 502, "application/json", []byte(`{"error":"unreachable"}`))
		return
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if resp.StatusCode != 200 {
		b, _ = json.Marshal(map[string]any{"error": "http", "status": resp.StatusCode})
	} else {
		comicMu.Lock()
		if len(comicCache) > 300 {
			comicCache = map[string]comicHit{}
		}
		comicCache[key] = comicHit{time.Now(), 200, b}
		comicMu.Unlock()
	}
	send(w, resp.StatusCode, "application/json", b)
}
