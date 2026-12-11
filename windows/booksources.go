package main

// Book sources that a page can't ask by itself: Hardcover (it wants the person's own API token, kept in
// comicdb.json on this computer, and isn't meant to be asked from a web page) and AniList (manga). Both
// answer GraphQL questions sent with POST; the page asks here with a plain search, and gets the answer
// back as it came.

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
)

var hcKeyRe = regexp.MustCompile(`^[A-Za-z0-9._-]{20,}$`)

func hardcoverBase() string {
	if v := os.Getenv("STORYTIME_HC_BASE"); v != "" {
		return v
	}
	return "https://api.hardcover.app/v1/graphql"
}

func anilistBase() string {
	if v := os.Getenv("STORYTIME_ANILIST_BASE"); v != "" {
		return v
	}
	return "https://graphql.anilist.co"
}

const hardcoverQuery = `query($q:String!){search(query:$q,query_type:"Book",per_page:8,page:1){results}}`

const anilistQuery = `query($s:String){Page(perPage:5){media(search:$s,type:MANGA,sort:SEARCH_MATCH){id siteUrl title{romaji english} format volumes genres startDate{year} countryOfOrigin coverImage{extraLarge large} description(asHtml:false) staff(perPage:8,sort:RELEVANCE){edges{role node{name{full}}}}}}}`

// GET /api/books/hardcover?q=... and /api/books/anilist?q=...
func bookSourceRoute(w http.ResponseWriter, r *http.Request, src string) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q == "" || len(q) > 300 {
		send(w, 400, "application/json", []byte(`{"error":"query"}`))
		return
	}
	var endpoint, query, token string
	vars := map[string]any{}
	switch src {
	case "hardcover":
		comicMu.Lock()
		token = comicCreds.HC
		comicMu.Unlock()
		if token == "" {
			send(w, 409, "application/json", []byte(`{"error":"nokey"}`))
			return
		}
		endpoint, query, vars["q"] = hardcoverBase(), hardcoverQuery, q
	case "anilist":
		endpoint, query, vars["s"] = anilistBase(), anilistQuery, q
	default:
		send(w, 404, "application/json", nil)
		return
	}
	key := src + "|" + q
	comicMu.Lock()
	hit, ok := comicCache[key]
	comicMu.Unlock()
	if ok && time.Since(hit.at) < time.Hour {
		send(w, hit.code, "application/json", hit.body)
		return
	}
	body, _ := json.Marshal(map[string]any{"query": query, "variables": vars})
	rq, _ := http.NewRequest("POST", endpoint, bytes.NewReader(body))
	rq.Header.Set("Content-Type", "application/json")
	rq.Header.Set("Accept", "application/json")
	rq.Header.Set("User-Agent", ua)
	if token != "" {
		rq.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := client.Do(rq)
	if err != nil {
		send(w, 502, "application/json", []byte(`{"error":"unreachable"}`))
		return
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	code := resp.StatusCode
	// Hardcover says a token is wrong or out of date in the answer, not always in the status
	if code == 200 && src == "hardcover" && bytes.Contains(b, []byte(`"errors"`)) && (bytes.Contains(b, []byte("JWT")) || bytes.Contains(b, []byte("token")) || bytes.Contains(b, []byte("authoriz"))) {
		code = 401
	}
	if code != 200 {
		b, _ = json.Marshal(map[string]any{"error": "http", "status": code})
	} else {
		comicMu.Lock()
		if len(comicCache) > 300 {
			comicCache = map[string]comicHit{}
		}
		comicCache[key] = comicHit{time.Now(), 200, b}
		comicMu.Unlock()
	}
	send(w, code, "application/json", b)
}
