package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
)

func fetchThrough(u string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("GET", "/api/fetch?bin=1&url="+url.QueryEscape(u), nil)
	r.Host = "127.0.0.1:" + strconv.Itoa(port)
	r.RemoteAddr = "127.0.0.1:5000"
	r.Header.Set("X-Storytime", "1")
	r.AddCookie(&http.Cookie{Name: cookieName(), Value: token})
	w := httptest.NewRecorder()
	handler(w, r)
	return w
}

// a download that stops part way is an error, not a shorter book
func TestFetchCutShort(t *testing.T) {
	token = "test-token"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/whole" {
			w.Write([]byte("a whole book"))
			return
		}
		w.Header().Set("Content-Length", "1000")
		w.Write([]byte("half a book"))
	}))
	defer srv.Close()
	if w := fetchThrough(srv.URL + "/whole"); w.Code != 200 || w.Body.String() != "a whole book" {
		t.Fatalf("a whole file: %d %q", w.Code, w.Body.String())
	}
	if w := fetchThrough(srv.URL + "/cut"); w.Code != 502 {
		t.Fatalf("a cut-off file should fail, got %d %q", w.Code, w.Body.String())
	}
}

// a sign-in in the address goes to that site only, not to wherever it redirects
func TestFetchSignInStaysPut(t *testing.T) {
	token = "test-token"
	leaked := ""
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		leaked = r.Header.Get("Authorization")
		w.Write([]byte("ok"))
	}))
	defer other.Close()
	ou, _ := url.Parse(other.URL)
	first := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://localhost:"+ou.Port()+"/", http.StatusFound)
	}))
	defer first.Close()
	fu, _ := url.Parse(first.URL)
	fu.User = url.UserPassword("me", "secret")
	if w := fetchThrough(fu.String()); w.Code != 200 || leaked != "" {
		t.Fatalf("code %d, the other site was sent %q", w.Code, leaked)
	}
}
