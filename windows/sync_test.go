package main

import (
	"encoding/json"
	"testing"
)

func raw(v any) json.RawMessage { b, _ := json.Marshal(v); return b }

func TestConflictNames(t *testing.T) {
	for _, n := range []string{"db.sync-conflict-20261202-101010-LAPTOP.json", "db (Sam's conflicted copy 2026-12-02).json", "db (conflicted copy 2026-12-02 101010).json"} {
		if !conflictRe.MatchString(n) {
			t.Errorf("%q should count as a conflict copy", n)
		}
	}
	for _, n := range []string{"db.json", "db.json.tmp", "db.json.damaged-1", "db-2026-12-02.json", "notes.json"} {
		if conflictRe.MatchString(n) {
			t.Errorf("%q isn't a conflict copy", n)
		}
	}
}

func TestMergeKeepsTheLaterChange(t *testing.T) {
	ours := map[string]json.RawMessage{
		"books/a": raw(map[string]string{"title": "Mine"}),
		"books/c": raw(map[string]string{"title": "Also mine"}),
		"books/e": raw(map[string]string{"title": "Changed here later"}),
		syncKey:   raw(map[string]syncMark{"books/a": {T: 100, Del: 0}, "books/c": {T: 100, Del: 0}, "books/e": {T: 500, Del: 0}}),
	}
	theirs := map[string]json.RawMessage{
		"books/a": raw(map[string]string{"title": "Theirs"}),
		"books/d": raw(map[string]string{"title": "New there"}),
		"books/e": raw(map[string]string{"title": "Older"}),
		"books/f": raw(map[string]string{"title": "No date on either side"}),
		syncKey:   raw(map[string]syncMark{"books/a": {T: 200, Del: 0}, "books/c": {T: 300, Del: 1}, "books/d": {T: 200, Del: 0}, "books/e": {T: 400, Del: 0}}),
	}
	if n := mergeDB(ours, theirs); n != 4 {
		t.Errorf("changed %d entries, want 4", n)
	}
	want := map[string]string{"books/a": `{"title":"Theirs"}`, "books/d": `{"title":"New there"}`, "books/e": `{"title":"Changed here later"}`, "books/f": `{"title":"No date on either side"}`}
	for k, v := range want {
		if string(ours[k]) != v {
			t.Errorf("%s = %s, want %s", k, ours[k], v)
		}
	}
	if _, ok := ours["books/c"]; ok {
		t.Error("books/c was deleted there later, so it should be gone")
	}
	if m := syncMarks(ours); m["books/c"].T != 300 || m["books/c"].Del != 1 || m["books/a"].T != 200 {
		t.Errorf("the merged change times are wrong: %v", m)
	}
}
