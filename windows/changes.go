package main

// Live changes: every open page (a phone, another window) asks every few seconds what changed since it last
// looked, and gets just those entries, as its profile sees them. (The same as server.py.)

import (
	"encoding/json"
	"net/http"
	"sort"
	"strconv"
	"strings"
)

type changeNote struct {
	rev       int
	key, page string
}

var (
	rev      int // goes up with every saved change
	resetRev int // the last change that wasn't a plain edit (another computer's copy, a restore, profiles…): pages reload it all
	changes  []changeNote
	edits    []changeNote // while an edit from a page is being saved
	editing  bool
)

const changesMax = 3000

// a profile's own copy of an entry (pf/<who>/books/x) is the same entry (books/x) to that person's pages
func viewKey(path string) string {
	if strings.HasPrefix(path, "pf/") {
		if parts := strings.SplitN(path, "/", 3); len(parts) == 3 {
			return parts[2]
		}
	}
	return path
}

// note a saved change for the pages that are open (call with mu held)
func noteChange(reset bool) {
	rev++
	if reset || !editing {
		resetRev = rev
		return
	}
	for _, e := range edits {
		changes = append(changes, changeNote{rev, e.key, e.page})
	}
	if len(changes) > changesMax {
		changes = append([]changeNote(nil), changes[len(changes)-changesMax:]...)
	}
}

// what a page that last saw `since` needs now (call with mu held)
func changesSince(since int, page, who string) map[string]any {
	if since >= rev {
		return map[string]any{"rev": rev}
	}
	oldest := rev + 1
	if len(changes) > 0 {
		oldest = changes[0].rev
	}
	if since < resetRev || since < oldest-1 {
		return map[string]any{"rev": rev, "reset": true}
	}
	seen := map[string]bool{}
	keys := []string{}
	for _, c := range changes {
		if c.rev > since && c.page != page && !seen[c.key] {
			seen[c.key] = true
			keys = append(keys, c.key)
		}
	}
	sort.Strings(keys)
	docs := map[string]json.RawMessage{}
	if len(keys) > 0 {
		v := viewFor(who)
		for _, k := range keys {
			if d, ok := v[k]; ok {
				docs[k] = d
			} else {
				docs[k] = json.RawMessage("null")
			}
		}
	}
	return map[string]any{"rev": rev, "docs": docs}
}

func changesGet(w http.ResponseWriter, r *http.Request) {
	since, err := strconv.Atoi(r.URL.Query().Get("since"))
	if err != nil {
		since = -1
	}
	page := r.URL.Query().Get("page")
	if len(page) > 40 {
		page = page[:40]
	}
	mu.Lock()
	fresh()
	me := whoOf(r)
	if me == "" {
		mu.Unlock()
		send(w, 409, "application/json", []byte(`{"pick":true}`))
		return
	}
	b, _ := json.Marshal(changesSince(since, page, me))
	mu.Unlock()
	send(w, 200, "application/json", b)
}
