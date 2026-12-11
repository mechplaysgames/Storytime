package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBookSources(t *testing.T) {
	dataDir = t.TempDir()
	comicCreds.CV, comicCreds.MU, comicCreds.MP, comicCreds.HC = "", "", "", ""
	comicCache = map[string]comicHit{}
	var got struct {
		auth string
		body map[string]any
	}
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.auth = r.Header.Get("Authorization")
		b, _ := io.ReadAll(r.Body)
		json.Unmarshal(b, &got.body)
		if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
			w.WriteHeader(400)
			return
		}
		if got.auth == "Bearer stale-token-0123456789abcdef" {
			w.Write([]byte(`{"errors":[{"message":"Could not verify JWT: JWTExpired"}]}`))
			return
		}
		w.Write([]byte(`{"data":{"ok":1}}`))
	}))
	defer fake.Close()
	t.Setenv("STORYTIME_HC_BASE", fake.URL)
	t.Setenv("STORYTIME_ANILIST_BASE", fake.URL)
	ask := func(path string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		bookSourceRoute(rec, httptest.NewRequest("GET", path, nil), strings.Split(strings.TrimPrefix(path, "/api/books/"), "?")[0])
		return rec
	}
	// no token yet: Hardcover says so, AniList needs none
	if rec := ask("/api/books/hardcover?q=dune"); rec.Code != 409 {
		t.Fatalf("hardcover without a token: %d", rec.Code)
	}
	if rec := ask("/api/books/anilist?q=Berserk"); rec.Code != 200 || got.auth != "" || got.body["variables"].(map[string]any)["s"] != "Berserk" || !strings.Contains(got.body["query"].(string), "type:MANGA") {
		t.Fatalf("anilist: %d %v", rec.Code, got.body)
	}
	if rec := ask("/api/books/anilist?q="); rec.Code != 400 {
		t.Fatalf("an empty search: %d", rec.Code)
	}
	// a token pasted the way Hardcover shows it ("Bearer ...") is kept without the word
	set := func(v string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		b, _ := json.Marshal(map[string]any{"hardcover": v})
		comicDBSet(rec, httptest.NewRequest("POST", "/api/comicdb", bytes.NewReader(b)))
		return rec
	}
	if rec := set("not a token"); rec.Code != 400 {
		t.Fatalf("a wrong token was kept: %d", rec.Code)
	}
	if rec := set("  Bearer good-token-0123456789abcdef "); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"hardcover":true`) || comicCreds.HC != "good-token-0123456789abcdef" {
		t.Fatalf("token: %d %s %q", rec.Code, rec.Body.String(), comicCreds.HC)
	}
	if rec := ask("/api/books/hardcover?q=dune"); rec.Code != 200 || got.auth != "Bearer good-token-0123456789abcdef" || got.body["variables"].(map[string]any)["q"] != "dune" || !strings.Contains(got.body["query"].(string), `query_type:"Book"`) {
		t.Fatalf("hardcover: %d %q %v", rec.Code, got.auth, got.body)
	}
	// the same search again comes from the hour's cache
	got.auth = ""
	if rec := ask("/api/books/hardcover?q=dune"); rec.Code != 200 || got.auth != "" {
		t.Fatal("asked again instead of using the cache")
	}
	// a token Hardcover no longer takes reads as "not accepted"
	set("stale-token-0123456789abcdef")
	if rec := ask("/api/books/hardcover?q=other"); rec.Code != 401 {
		t.Fatalf("an out-of-date token: %d", rec.Code)
	}
	// and it can be taken away again
	if rec := set(""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"hardcover":false`) {
		t.Fatalf("removing the token: %s", rec.Body.String())
	}
}
