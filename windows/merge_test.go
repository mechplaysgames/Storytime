package main

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"sort"
	"strings"
	"testing"
	"time"
)

func book(t *testing.T, path string) map[string]any {
	var m map[string]any
	if json.Unmarshal(db[path], &m) != nil {
		t.Fatalf("%s = %s", path, db[path])
	}
	return m
}

func ids(m map[string]any, list, key string) string {
	out := ""
	l, _ := m[list].([]any)
	for _, x := range l {
		out += fmt.Sprint(x.(map[string]any)[key], " ")
	}
	return strings.TrimSpace(out)
}

func op(t *testing.T, format string, a ...any) {
	if c := postOps(t, fmt.Sprintf(format, a...)); c != 200 {
		t.Fatalf("answered %d", c)
	}
}

// a phone's page turn and note, made without Wi-Fi, arrive after the computer changed the rating
func TestBothDevicesChangesToOneBookStay(t *testing.T) {
	testLibrary(t)
	now := time.Now().UnixMilli()
	op(t, `[{"op":"set","path":"books/a","t":%d,"data":{"title":"A","status":"reading","rating":0,"progress":10,"mode":"pages","thoughts":[{"id":"t0","text":"old"}]}}]`, now-900000)
	op(t, `[{"op":"patch","path":"books/a","t":%d,"data":{"rating":4},"lists":{"thoughts":{"set":[{"id":"t1","text":"computer"}],"del":["t0"]}}}]`, now-1000)
	op(t, `[{"op":"patch","path":"books/a","t":%d,"st":"reading","data":{"progress":120,"rating":2},"lists":{"thoughts":{"set":[{"id":"t2","text":"train"},{"id":"t0","text":"edited"}],"del":[]}}}]`, now-60000)
	b := book(t, "books/a")
	if b["rating"] != 4.0 || b["progress"] != 120.0 || ids(b, "thoughts", "id") != "t1 t2" {
		t.Errorf("got %s", db["books/a"])
	}
	// sent twice (noted as the window closed, though it had arrived): nothing changes
	was := string(db["books/a"])
	op(t, `[{"op":"patch","path":"books/a","t":%d,"st":"reading","data":{"progress":120},"lists":{"thoughts":{"set":[{"id":"t2","text":"train"}],"del":[]}}}]`, now-60000)
	if string(db["books/a"]) != was {
		t.Errorf("sending it again changed the book: %s", db["books/a"])
	}
	// Undo puts a deleted note back
	op(t, `[{"op":"patch","path":"books/a","t":%d,"lists":{"thoughts":{"set":[{"id":"t0","text":"old"}],"del":[]}}}]`, now-10)
	if got := ids(book(t, "books/a"), "thoughts", "id"); got != "t1 t2 t0" {
		t.Errorf("after Undo: %s", got)
	}
}

func TestFinishedElsewhereStaysFinished(t *testing.T) {
	testLibrary(t)
	now := time.Now().UnixMilli()
	op(t, `[{"op":"set","path":"books/a","t":%d,"data":{"title":"A","status":"reading","progress":10,"mode":"pages"}}]`, now-900000)
	op(t, `[{"op":"patch","path":"books/a","t":%d,"st":"reading","data":{"status":"read","progress":300,"mode":"pages","finished":"2026-12-26"}}]`, now-5000)
	op(t, `[{"op":"patch","path":"books/a","t":%d,"st":"reading","data":{"progress":120,"mode":"pages","pos":{"s":3}}}]`, now-1000)
	if b := book(t, "books/a"); b["status"] != "read" || b["progress"] != 300.0 || b["pos"] == nil {
		t.Errorf("got %s", db["books/a"])
	}
	// but lowering it on purpose, seeing it finished, does
	op(t, `[{"op":"patch","path":"books/a","t":%d,"st":"read","data":{"status":"reading","progress":50,"mode":"pages","finished":null}}]`, now-500)
	if b := book(t, "books/a"); b["status"] != "reading" || b["progress"] != 50.0 {
		t.Errorf("got %s", db["books/a"])
	}
}

func TestPatchForABookThatIsGone(t *testing.T) {
	testLibrary(t)
	now := time.Now().UnixMilli()
	op(t, `[{"op":"delete","path":"books/a"}]`)
	op(t, `[{"op":"patch","path":"books/a","t":%d,"data":{"progress":5}}]`, now+5000)
	if db["books/a"] != nil {
		t.Errorf("a piece of a deleted book came back: %s", db["books/a"])
	}
}

func TestReadingTimeFromTwoDevices(t *testing.T) {
	testLibrary(t)
	now := time.Now().UnixMilli()
	s := `[{"op":"patch","path":"books/a","t":%d,"lists":{"sessions":{"set":[{"d":"2026-12-26","m":%d,"p0":%d,"p1":%d,"r":1}],"del":[]}}}]`
	op(t, s, now-1000, 20, 5, 30)
	op(t, s, now, 10, 2, 9)
	x := book(t, "books/a")["sessions"].([]any)
	if m := x[0].(map[string]any); len(x) != 1 || m["m"] != 20.0 || m["p0"] != 2.0 || m["p1"] != 30.0 {
		t.Errorf("got %s", db["books/a"])
	}
}

// each profile's own reading goes to its own entry, and the shared details to the book
func TestPatchKeepsProfilesApart(t *testing.T) {
	testLibrary(t)
	t.Cleanup(func() { db = map[string]json.RawMessage{} }) // (the profiles go with it)
	db["people/main"], db["people/abcdef0123"], db["people/kidkid"] = raw(personDoc{Name: "D"}), raw(personDoc{Name: "Sam"}), raw(personDoc{Name: "Kid", Kid: true})
	db["books/a"] = json.RawMessage(`{"title":"A","kids":true,"rating":5,"progress":9}`)
	p := patch{Data: map[string]json.RawMessage{"progress": raw(40), "publisher": raw("Tor")}, Lists: map[string]listPatch{"abm": {Set: []json.RawMessage{raw(map[string]any{"id": "m1", "t": 5})}}}}
	for who, want := range map[string]int{"main": 1, "abcdef0123": 2, "kidkid": 1} {
		if got := routePatch(who, "books/a", p); len(got) != want || (who == "kidkid" && got["books/a"].Data != nil) {
			t.Errorf("%s: %v", who, got)
		}
	}
	if routePatch("kidkid", "books/b", p) != nil {
		t.Error("a kid changed a book that isn't marked for kids")
	}
	marks := syncMarks(db)
	for path, q := range routePatch("abcdef0123", "books/a", p) {
		patchDB(path, q, marks, 5)
	}
	if b := book(t, "books/a"); b["progress"] != 9.0 || b["rating"] != 5.0 || b["publisher"] != "Tor" || b["abm"] != nil {
		t.Errorf("shared: %s", db["books/a"])
	}
	if b := book(t, "pf/abcdef0123/books/a"); b["progress"] != 40.0 || ids(b, "abm", "id") != "m1" {
		t.Errorf("own: %v", b)
	}
}

// two computers with one library in a sync folder, each changing the same book before the other's copy arrives
func TestConflictCopiesJoinABook(t *testing.T) {
	start := `{"title":"A","status":"reading","rating":0,"progress":10,"hl":[{"id":"h1","n":""},{"id":"h2","n":""}],"log":[{"d":"2026-12-01","p":3}]}`
	side := func(ts int64, p patch) map[string]json.RawMessage {
		doc := asObj(json.RawMessage(start))
		m, _ := p.apply(doc, syncMark{T: 100}, ts)
		return map[string]json.RawMessage{"books/a": raw(doc), syncKey: raw(map[string]syncMark{"books/a": m})}
	}
	one := func() map[string]json.RawMessage {
		return side(300, patch{Data: map[string]json.RawMessage{"rating": raw(4)}, Lists: map[string]listPatch{"hl": {Set: []json.RawMessage{raw(map[string]string{"id": "h3", "n": "one"})}, Del: []string{"h1"}}}})
	}
	two := func() map[string]json.RawMessage {
		return side(200, patch{St: "reading", Data: map[string]json.RawMessage{"progress": raw(90)}, Gone: []string{"title"}, Lists: map[string]listPatch{
			"hl": {Set: []json.RawMessage{raw(map[string]string{"id": "h4", "n": "two"}), raw(map[string]string{"id": "h2", "n": "a note"})}}, "log": {Set: []json.RawMessage{raw(map[string]any{"d": "2026-12-02", "p": 30})}}}})
	}
	for name, x := range map[string][2]map[string]json.RawMessage{"one way": {one(), two()}, "the other": {two(), one()}} {
		mergeDB(x[0], x[1])
		var b map[string]any
		json.Unmarshal(x[0]["books/a"], &b)
		hl := ids(b, "hl", "id")
		if b["rating"] != 4.0 || b["progress"] != 90.0 || b["title"] != nil || len(strings.Fields(hl)) != 3 || strings.Contains(hl, "h1") || !strings.Contains(string(x[0]["books/a"]), "a note") || ids(b, "log", "d") != "2026-12-01 2026-12-02" {
			t.Errorf("%s: %s", name, x[0]["books/a"])
		}
		if n := mergeDB(x[0], x[1]); n != 0 {
			t.Errorf("%s: merging it again changed %d entries", name, n)
		}
	}
}

func TestMarksReadBothWays(t *testing.T) {
	var m map[string]syncMark
	if err := json.Unmarshal([]byte(`{"a":[5,1],"b":[7,0,{"":3,"hl:x":-6}]}`), &m); err != nil || m["a"].Del != 1 || m["b"].field("title") != 3 || m["b"].F["hl:x"] != -6 {
		t.Fatalf("%v %v", m, err)
	}
	var old map[string][2]int64 // how 2.8 and before read them
	if err := json.Unmarshal(raw(m), &old); err != nil || old["b"] != [2]int64{7, 0} || old["a"] != [2]int64{5, 1} {
		t.Errorf("an older Storytime can't read them: %v %v", old, err)
	}
}

func BenchmarkSmallSave(b *testing.B) {
	t := &testing.T{}
	dataDir = b.TempDir()
	switchLibrary(dataDir)
	marks := map[string]syncMark{}
	for i := 0; i < 10000; i++ {
		k := fmt.Sprintf("books/%d", i)
		db[k], marks[k] = raw(map[string]any{"title": k, "notes": strings.Repeat("x", 700)}), syncMark{T: 5}
	}
	db[syncKey] = raw(marks)
	token, port = "test-token", 47399
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		postOps(t, fmt.Sprintf(`[{"op":"patch","path":"books/7","data":{"progress":%d}}]`, i))
	}
}

// a page that sent something older than what's here hears what's here
func TestSenderHearsWhatIsNewer(t *testing.T) {
	testLibrary(t)
	now := time.Now().UnixMilli()
	op(t, `[{"op":"set","path":"books/a","t":%d,"data":{"title":"A","status":"reading","progress":10}}]`, now-90000)
	op(t, `[{"op":"patch","path":"books/a","t":%d,"st":"reading","data":{"progress":200}}]`, now-1000)
	told := func(ops string, a ...any) bool {
		changes = nil
		op(t, ops, a...)
		return len(changes) == 1 && changes[0].page == "" && changes[0].key == "books/a"
	}
	changes = nil
	postAs(t, "me", fmt.Sprintf(`[{"op":"patch","path":"books/a","t":%d,"st":"reading","data":{"rating":4}}]`, now-50000))
	if len(changes) != 1 || changes[0].page != "me" {
		t.Errorf("a change that was all taken: %+v", changes)
	}
	if !told(`[{"op":"patch","path":"books/a","t":%d,"st":"reading","data":{"progress":50}}]`, now-60000) {
		t.Errorf("an older change: %+v", changes)
	}
	if !told(`[{"op":"delete","path":"books/a","t":%d}]`, now-60000) || book(t, "books/a")["progress"] != 200.0 {
		t.Errorf("an older delete: %+v", changes)
	}
}

// two copies of a book changed in any order, then joined either way round: the last change to each thing stays
func TestJoinedCopiesKeepTheLastChange(t *testing.T) {
	for seed := int64(0); seed < 3000; seed++ {
		r := rand.New(rand.NewSource(seed))
		docs, marks := [2]map[string]json.RawMessage{}, [2]syncMark{{T: 100}, {T: 100}}
		for i := range docs {
			docs[i] = asObj(json.RawMessage(`{"title":"T","status":"reading","rating":0,"progress":0,"log":[{"d":"a","p":0}]}`))
		}
		last, log := map[string]string{"rating": "0", "progress": "0"}, map[string]string{"a": "0"}
		for ts := int64(101); ts < 112; ts++ {
			side, day, v := r.Intn(2), string(rune('a'+r.Intn(4))), fmt.Sprint(ts)
			p := patch{Data: map[string]json.RawMessage{}, Lists: map[string]listPatch{}, St: "reading"}
			switch k := []string{"rating", "progress", "log", "gone"}[r.Intn(4)]; k {
			case "log":
				p.Lists["log"] = listPatch{Set: []json.RawMessage{json.RawMessage(`{"d":"` + day + `","p":` + v + `}`)}}
				log[day] = v
			case "gone":
				has := false
				for _, x := range listOf(docs[side]["log"]) {
					has = has || itemKey("log", x) == day
				}
				if !has {
					continue // only what this copy shows can be taken out there
				}
				p.Lists["log"] = listPatch{Del: []string{day}}
				delete(log, day)
			default:
				p.Data[k] = json.RawMessage(v)
				last[k] = v
			}
			marks[side], _ = p.apply(docs[side], marks[side], ts)
		}
		want := []string{}
		for d, v := range log {
			want = append(want, d+v)
		}
		sort.Strings(want)
		a, _ := json.Marshal(docs[0])
		b, _ := json.Marshal(docs[1])
		x, _ := mergeBook(a, b, marks[0], marks[1])
		y, _ := mergeBook(b, a, marks[1], marks[0])
		for _, j := range []json.RawMessage{x, y} {
			o, got := asObj(j), []string{}
			for _, e := range listOf(o["log"]) {
				var d struct {
					D string
					P int
				}
				json.Unmarshal(e, &d)
				got = append(got, d.D+fmt.Sprint(d.P))
			}
			sort.Strings(got)
			if string(o["rating"]) != last["rating"] || string(o["progress"]) != last["progress"] || fmt.Sprint(got) != fmt.Sprint(want) {
				t.Fatalf("seed %d: want %v %v, got %s", seed, last, want, j)
			}
		}
	}
}
