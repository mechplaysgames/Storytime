package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAudiobookshelfProxy(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer k123" {
			w.WriteHeader(401)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"path":"` + r.URL.RequestURI() + `"}`))
	}))
	defer srv.Close()
	if code, _, b := absGet(srv.URL, "k123", "/api/libraries/lib_1/items?limit=0&minified=1"); code != 200 || string(b) != `{"path":"/api/libraries/lib_1/items?limit=0&minified=1"}` {
		t.Errorf("items: %d %s", code, b)
	}
	if code, _, _ := absGet(srv.URL, "wrong", "/api/me"); code != 401 {
		t.Errorf("a wrong key should come back as 401, got %d", code)
	}
	for _, p := range []string{"/api/users", "/api/items/x/play", "/../etc/passwd", "/api/me/../users"} {
		if code, _, _ := absGet(srv.URL, "k123", p); code != 400 {
			t.Errorf("%s should be refused, got %d", p, code)
		}
	}
	if code, _, _ := absGet("file:///etc", "k123", "/api/me"); code != 400 {
		t.Errorf("only http and https servers, got %d", code)
	}
}
