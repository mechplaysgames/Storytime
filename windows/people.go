package main

// People: one library, a profile for each person who reads from it. The catalog is shared; what someone does with a book
// is theirs, kept at pf/<person>/... for everyone but the first person ("main"), whose reading stays
// in the book entries as it always was. A kids' profile sees only the books marked for kids.

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	personalField = setOf("status", "rating", "started", "finished", "progress", "log", "reads", "sessions", "pos", "apos",
		"adev", "bm", "abm", "hl", "thoughts", "queue", "dnfWhy", "mode")
	houseStatus   = setOf("wishlist", "interested", "lent")
	personalMeta  = setOf("reader", "look", "goals", "top5", "recs")
	sharedMetaFor = setOf("reader", "look") // a new person starts with the library's look
	kidHidden     = []string{"covers/", "popular/", "meta/opds"}
	pidRe         = regexp.MustCompile(`^[a-z0-9]{6,24}$`)
	spaceRe       = regexp.MustCompile(`\s+`)
	sessMu        sync.Mutex
	sessions      = map[string]sessRec{}
	pinFails      = map[string][2]float64{} // person -> failures, locked until (unix seconds)
)

const notSaved = "Storytime couldn’t save that: the disk may be full, or the library’s drive isn’t there."

type sessRec struct {
	P string `json:"p"`
	T int64  `json:"t"`
}

type pinRec struct {
	S string `json:"s"`
	N int    `json:"n"`
	H string `json:"h"`
}

type personDoc struct {
	Name  string  `json:"name"`
	Emoji string  `json:"emoji"`
	Kid   bool    `json:"kid,omitempty"`
	Order int64   `json:"order"`
	Pin   *pinRec `json:"pin,omitempty"`
}

func setOf(xs ...string) map[string]bool {
	m := map[string]bool{}
	for _, x := range xs {
		m[x] = true
	}
	return m
}

func sessFile() string { return filepath.Join(dataDir, "sessions.json") }

func loadSessions() {
	if b, err := os.ReadFile(sessFile()); err == nil {
		json.Unmarshal(b, &sessions)
	}
}

func saveSessions() { // call with sessMu held
	b, _ := json.Marshal(sessions)
	tmp := sessFile() + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, sessFile())
	}
}

func randToken(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func sessNew(pid string) string {
	tok := randToken(32)
	sessMu.Lock()
	sessions[tok] = sessRec{pid, time.Now().Unix()}
	if len(sessions) > 500 {
		keys := make([]string, 0, len(sessions))
		for k := range sessions {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(i, j int) bool { return sessions[keys[i]].T < sessions[keys[j]].T })
		for _, k := range keys[:len(keys)-500] {
			delete(sessions, k)
		}
	}
	saveSessions()
	sessMu.Unlock()
	return tok
}

func sessDrop(tok, pid string) {
	sessMu.Lock()
	for k, v := range sessions {
		if (tok != "" && k == tok) || (pid != "" && v.P == pid) {
			delete(sessions, k)
		}
	}
	saveSessions()
	sessMu.Unlock()
}

// PBKDF2-HMAC-SHA256, the same as Python's hashlib.pbkdf2_hmac, so a PIN set in either app works in the other
func pbkdf2(pw, salt []byte, n int) []byte {
	mac := hmac.New(sha256.New, pw)
	mac.Write(salt)
	mac.Write([]byte{0, 0, 0, 1})
	u := mac.Sum(nil)
	out := append([]byte(nil), u...)
	for i := 1; i < n; i++ {
		mac.Reset()
		mac.Write(u)
		u = mac.Sum(nil)
		for j := range out {
			out[j] ^= u[j]
		}
	}
	return out
}

func pinHash(pin string) *pinRec {
	s := make([]byte, 16)
	rand.Read(s)
	return &pinRec{S: hex.EncodeToString(s), N: 120000, H: hex.EncodeToString(pbkdf2([]byte(pin), s, 120000))}
}

func pinOK(rec *pinRec, pin string) bool {
	if rec == nil || rec.S == "" || rec.H == "" {
		return false
	}
	s, err := hex.DecodeString(rec.S)
	if err != nil {
		return false
	}
	n := rec.N
	if n <= 0 || n > 10000000 {
		n = 120000
	}
	return subtle.ConstantTimeCompare([]byte(hex.EncodeToString(pbkdf2([]byte(pin), s, n))), []byte(rec.H)) == 1
}

func peopleOn() bool { // call with mu held
	for k := range db {
		if strings.HasPrefix(k, "people/") && k != "people/main" {
			return true
		}
	}
	return false
}

func personOf(pid string) (*personDoc, bool) { // call with mu held
	raw, ok := db["people/"+pid]
	if !ok {
		if pid == "main" {
			return &personDoc{}, true
		}
		return nil, false
	}
	var p personDoc
	if json.Unmarshal(raw, &p) != nil {
		return nil, false
	}
	return &p, true
}

type person struct {
	ID  string
	Doc *personDoc
}

func peopleList() []person { // call with mu held
	out := []person{}
	hasMain := false
	for k := range db {
		if !strings.HasPrefix(k, "people/") {
			continue
		}
		pid := k[7:]
		if pid != "main" && !pidRe.MatchString(pid) {
			continue
		}
		if p, ok := personOf(pid); ok {
			out = append(out, person{pid, p})
			hasMain = hasMain || pid == "main"
		}
	}
	if len(out) > 0 && !hasMain {
		out = append(out, person{"main", &personDoc{}})
	}
	sort.Slice(out, func(i, j int) bool {
		if (out[i].ID == "main") != (out[j].ID == "main") {
			return out[i].ID == "main"
		}
		if out[i].Doc.Order != out[j].Doc.Order {
			return out[i].Doc.Order < out[j].Doc.Order
		}
		return out[i].Doc.Name < out[j].Doc.Name
	})
	return out
}

func publicPeople() []map[string]any {
	out := []map[string]any{}
	for _, p := range peopleList() {
		out = append(out, map[string]any{"id": p.ID, "name": p.Doc.Name, "emoji": p.Doc.Emoji, "kid": p.Doc.Kid && p.ID != "main", "pin": p.Doc.Pin != nil})
	}
	return out
}

func isKid(pid string) bool {
	p, ok := personOf(pid)
	return ok && pid != "main" && p.Kid
}

func asObj(raw json.RawMessage) map[string]json.RawMessage {
	var m map[string]json.RawMessage
	if json.Unmarshal(raw, &m) != nil {
		return nil
	}
	return m
}

func kidIDs() map[string]bool {
	out := map[string]bool{}
	for k, v := range db {
		if strings.HasPrefix(k, "books/") {
			if m := asObj(v); m != nil && string(m["kids"]) == "true" {
				out[k[6:]] = true
			}
		}
	}
	return out
}

// the stored files (covers, ebooks) the books marked for kids use
func kidBlobs() map[string]bool {
	out := map[string]bool{}
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case string:
			if idRe.MatchString(x) {
				out[x] = true
			} else if strings.HasPrefix(x, "/_blob/") && idRe.MatchString(x[7:]) {
				out[x[7:]] = true
			}
		case map[string]any:
			for _, y := range x {
				walk(y)
			}
		case []any:
			for _, y := range x {
				walk(y)
			}
		}
	}
	for id := range kidIDs() {
		var v any
		json.Unmarshal(db["books/"+id], &v)
		walk(v)
	}
	return out
}

func hasPrefixAny(s string, ps []string) bool {
	for _, p := range ps {
		if strings.HasPrefix(s, p) {
			return true
		}
	}
	return false
}

// the library as this person sees it (call with mu held)
func viewFor(pid string) map[string]json.RawMessage {
	out := make(map[string]json.RawMessage, len(db))
	if pid == "main" || !peopleOn() {
		for k, v := range db {
			if k != syncKey && !strings.HasPrefix(k, "pf/") {
				out[k] = v
			}
		}
	} else {
		kid := isKid(pid)
		var kids map[string]bool
		if kid {
			kids = kidIDs()
		}
		mine := "pf/" + pid + "/"
		for k, v := range db {
			if k == syncKey || strings.HasPrefix(k, "pf/") || (kid && hasPrefixAny(k, kidHidden)) {
				continue
			}
			if strings.HasPrefix(k, "books/") {
				m := asObj(v)
				if m == nil {
					out[k] = v
					continue
				}
				if kid && !kids[k[6:]] {
					continue
				}
				b := map[string]json.RawMessage{}
				for x, y := range m {
					if !personalField[x] {
						b[x] = y
					}
				}
				var st string
				json.Unmarshal(m["status"], &st)
				if houseStatus[st] {
					b["status"] = m["status"]
				}
				if md, ok := m["mode"]; ok {
					b["mode"] = md
				}
				for x, y := range asObj(db[mine+k]) {
					b[x] = y
				}
				if _, ok := b["status"]; !ok {
					b["status"] = json.RawMessage(`"unread"`)
				}
				out[k], _ = json.Marshal(b)
			} else if strings.HasPrefix(k, "meta/") && personalMeta[k[5:]] {
				if _, own := db[mine+k]; sharedMetaFor[k[5:]] && !own {
					out[k] = v
				}
			} else {
				out[k] = v
			}
		}
		for k, v := range db {
			if strings.HasPrefix(k, mine+"meta/") && personalMeta[k[len(mine)+5:]] {
				out[k[len(mine):]] = v
			}
		}
	}
	for k, v := range out {
		if strings.HasPrefix(k, "people/") {
			m := asObj(v)
			if m == nil {
				continue
			}
			if _, ok := m["pin"]; ok {
				delete(m, "pin")
				m["hasPin"] = json.RawMessage("true")
			}
			out[k], _ = json.Marshal(m)
		}
	}
	return out
}

type routed struct {
	Op   string
	Path string
	Data json.RawMessage
}

func sameJSON(a, b json.RawMessage) bool {
	var x, y any
	if json.Unmarshal(a, &x) != nil || json.Unmarshal(b, &y) != nil {
		return false
	}
	return reflect.DeepEqual(x, y)
}

func deleteBook(path string) []routed {
	out := []routed{{"delete", path, nil}}
	for k := range db {
		if strings.HasPrefix(k, "pf/") && strings.HasSuffix(k, "/"+path) {
			out = append(out, routed{"delete", k, nil})
		}
	}
	return out
}

// one change from this person's page, as changes to the library (call with mu held)
func route(pid, kind, path string, data json.RawMessage) []routed {
	if path == "" || len(path) > 600 || path == syncKey || strings.HasPrefix(path, "pf/") || strings.HasPrefix(path, "people/") {
		return nil
	}
	on := peopleOn()
	if pid == "main" || !on {
		if kind == "delete" && strings.HasPrefix(path, "books/") && on {
			return deleteBook(path)
		}
		return []routed{{kind, path, data}}
	}
	kid := isKid(pid)
	mine := "pf/" + pid + "/"
	if strings.HasPrefix(path, "books/") {
		cur := asObj(db[path])
		if kid && !(cur != nil && string(cur["kids"]) == "true") {
			return nil
		}
		if kind == "delete" {
			if kid {
				return nil
			}
			return deleteBook(path)
		}
		d := asObj(data)
		if kind != "set" || d == nil {
			return nil
		}
		out := []routed{}
		mineB := map[string]json.RawMessage{}
		for k, v := range d {
			if personalField[k] {
				mineB[k] = v
			}
		}
		mb, _ := json.Marshal(mineB)
		if old, ok := db[mine+path]; !ok || !sameJSON(old, mb) {
			out = append(out, routed{"set", mine + path, mb})
		}
		if !kid {
			shared := map[string]json.RawMessage{}
			for k, v := range d {
				if !personalField[k] {
					shared[k] = v
				}
			}
			for k := range personalField {
				if v, ok := cur[k]; ok {
					shared[k] = v
				}
			}
			if md, ok := d["mode"]; ok {
				if _, had := cur["mode"]; !had {
					shared["mode"] = md
				}
			}
			if len(cur) == 0 {
				var st string
				json.Unmarshal(d["status"], &st)
				if !houseStatus[st] {
					st = "unread"
				}
				shared["status"], _ = json.Marshal(st)
			}
			sb, _ := json.Marshal(shared)
			if old, ok := db[path]; !ok || !sameJSON(old, sb) {
				out = append(out, routed{"set", path, sb})
			}
		}
		return out
	}
	if strings.HasPrefix(path, "meta/") && personalMeta[path[5:]] {
		return []routed{{kind, mine + path, data}}
	}
	if kid {
		return nil
	}
	return []routed{{kind, path, data}}
}

// listener-specific names: each listener (this computer, phones, the away address) has its own cookies
func whoName(r *http.Request) string {
	switch {
	case isAway(r):
		return "stw_" + strconv.Itoa(awayPortNow())
	case isLAN(r):
		return "stw_" + strconv.Itoa(lanPort)
	}
	return "stw_" + strconv.Itoa(port)
}

func secureFlag(r *http.Request) bool { return isAway(r) }

// who is using this page: "main" when there are no profiles, "" when they still have to choose (call with mu held)
func whoOf(r *http.Request) string {
	if !peopleOn() {
		return "main"
	}
	c, err := r.Cookie(whoName(r))
	if err != nil {
		return ""
	}
	sessMu.Lock()
	s, ok := sessions[c.Value]
	sessMu.Unlock()
	if !ok {
		return ""
	}
	if _, ok := personOf(s.P); !ok {
		return ""
	}
	return s.P
}

// a kids' profile (or someone who hasn't chosen yet) can't reach the computer's settings
func kidBlocked(r *http.Request, p string) bool {
	switch p {
	case "/api/library", "/api/backups", "/api/backups/days", "/api/backups/open", "/api/update", "/api/phone", "/api/inbox", "/api/inbox/file", "/api/inbox/done", "/api/abs", "/api/away":
	default:
		return false
	}
	mu.Lock()
	defer mu.Unlock()
	if !peopleOn() {
		return false
	}
	me := whoOf(r)
	return me == "" || isKid(me)
}

func kidNow(r *http.Request) bool {
	mu.Lock()
	defer mu.Unlock()
	if !peopleOn() {
		return false
	}
	me := whoOf(r)
	return me == "" || isKid(me)
}

func stampOne(path string, deleted bool) { // call with mu held
	marks := syncMarks(db)
	d := int64(0)
	if deleted {
		d = 1
	}
	marks[path] = syncMark{T: time.Now().UnixMilli(), Del: d}
	db[syncKey], _ = json.Marshal(marks)
}

func whoCookie(w http.ResponseWriter, r *http.Request, val string, age int) {
	http.SetCookie(w, &http.Cookie{Name: whoName(r), Value: val, Path: "/", MaxAge: age, HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: secureFlag(r)})
}

func jsonOut(w http.ResponseWriter, code int, v any) {
	b, _ := json.Marshal(v)
	send(w, code, "application/json", b)
}

func peopleGet(w http.ResponseWriter, r *http.Request) {
	mu.Lock()
	fresh()
	me := whoOf(r)
	out := map[string]any{"on": peopleOn(), "me": nil, "kid": me != "" && isKid(me), "people": publicPeople(), "manage": !isLAN(r)}
	if me != "" {
		out["me"] = me
	}
	mu.Unlock()
	jsonOut(w, 200, out)
}

func cleanName(s string, n int) string {
	s = strings.TrimSpace(spaceRe.ReplaceAllString(s, " "))
	r := []rune(s)
	if len(r) > n {
		r = r[:n]
	}
	return string(r)
}

func peoplePost(w http.ResponseWriter, r *http.Request, p string) {
	var req struct {
		Op        string `json:"op"`
		ID        string `json:"id"`
		Pin       string `json:"pin"`
		Name      string `json:"name"`
		Emoji     *string
		Kid       *bool  `json:"kid"`
		MainName  string `json:"mainName"`
		MainEmoji string `json:"mainEmoji"`
	}
	body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<14))
	if json.Unmarshal(body, &req) != nil {
		jsonOut(w, 400, map[string]any{})
		return
	}
	mu.Lock()
	defer mu.Unlock()
	fresh()
	me := whoOf(r)
	validID := func(id string) bool { return id == "main" || pidRe.MatchString(id) }
	switch p {
	case "/api/people/use":
		pr, ok := personOf(req.ID)
		if !validID(req.ID) || !ok || !peopleOn() {
			jsonOut(w, 404, map[string]any{"error": "That profile isn't here any more."})
			return
		}
		if pr.Pin != nil {
			f := pinFails[req.ID]
			now := float64(time.Now().UnixNano()) / 1e9
			if f[1] > now {
				jsonOut(w, 429, map[string]any{"error": "wait", "wait": int(f[1]-now) + 1})
				return
			}
			if !pinOK(pr.Pin, req.Pin) {
				f[0]++
				if f[0] >= 5 {
					wait := 30.0
					for i := 5.0; i < f[0] && wait < 3600; i++ {
						wait *= 2
					}
					if wait > 3600 {
						wait = 3600
					}
					f[1] = now + wait
				}
				pinFails[req.ID] = f
				jsonOut(w, 403, map[string]any{"error": "pin"})
				return
			}
			delete(pinFails, req.ID)
		}
		tok := sessNew(req.ID)
		if c, err := r.Cookie(whoName(r)); err == nil {
			sessDrop(c.Value, "")
		}
		whoCookie(w, r, tok, 34560000)
		jsonOut(w, 200, map[string]any{"id": req.ID})
		return
	case "/api/people/leave":
		if c, err := r.Cookie(whoName(r)); err == nil {
			sessDrop(c.Value, "")
		}
		whoCookie(w, r, "", -1)
		jsonOut(w, 200, map[string]any{})
		return
	case "/api/people":
	default:
		jsonOut(w, 404, map[string]any{})
		return
	}
	// changing profiles: only on the computer itself, and not from a kids' profile
	if isLAN(r) || (peopleOn() && (me == "" || isKid(me))) {
		jsonOut(w, 403, map[string]any{"error": "Profiles can only be changed on the computer, by a grown-up."})
		return
	}
	name := cleanName(req.Name, 40)
	emoji := ""
	if req.Emoji != nil {
		emoji = cleanName(*req.Emoji, 16)
	}
	put := func(pid string, d *personDoc) {
		db["people/"+pid], _ = json.Marshal(d)
		stampOne("people/"+pid, false)
	}
	pid := req.ID
	switch req.Op {
	case "add":
		if name == "" {
			jsonOut(w, 400, map[string]any{"error": "name"})
			return
		}
		if len(peopleList()) >= 30 {
			jsonOut(w, 400, map[string]any{"error": "Up to 30 profiles."})
			return
		}
		first := !peopleOn()
		if _, ok := db["people/main"]; first && !ok {
			mn := cleanName(req.MainName, 40)
			if mn == "" {
				mn = "Me"
			}
			put("main", &personDoc{Name: mn, Emoji: cleanName(req.MainEmoji, 16)})
		}
		b := make([]byte, 5)
		rand.Read(b)
		pid = hex.EncodeToString(b)
		put(pid, &personDoc{Name: name, Emoji: emoji, Kid: req.Kid != nil && *req.Kid, Order: time.Now().UnixMilli()})
		if first {
			// whoever set up profiles here carries on as the first person
			whoCookie(w, r, sessNew("main"), 34560000)
		}
	case "edit", "pin", "remove":
		pr, ok := personOf(pid)
		if !validID(pid) || !ok {
			jsonOut(w, 404, map[string]any{"error": "That profile isn't here any more."})
			return
		}
		switch req.Op {
		case "edit":
			if name != "" {
				pr.Name = name
			}
			if req.Emoji != nil {
				pr.Emoji = emoji
			}
			if req.Kid != nil && pid != "main" {
				pr.Kid = *req.Kid
				if pr.Kid {
					pr.Pin = nil
				}
			}
		case "pin":
			if req.Pin != "" && (len([]rune(req.Pin)) < 4 || len([]rune(req.Pin)) > 64) {
				jsonOut(w, 400, map[string]any{"error": "pinlen"})
				return
			}
			if req.Pin != "" {
				pr.Pin = pinHash(req.Pin)
				// everyone signed in as this person on another device has to enter it again
				cur := ""
				if c, err := r.Cookie(whoName(r)); err == nil {
					cur = c.Value
				}
				sessMu.Lock()
				for k, v := range sessions {
					if v.P == pid && k != cur {
						delete(sessions, k)
					}
				}
				saveSessions()
				sessMu.Unlock()
			} else {
				pr.Pin = nil
			}
			delete(pinFails, pid)
		case "remove":
			if pid == "main" {
				jsonOut(w, 400, map[string]any{"error": "The first profile can't be removed."})
				return
			}
			for k := range db {
				if k == "people/"+pid || strings.HasPrefix(k, "pf/"+pid+"/") {
					delete(db, k)
					stampOne(k, true)
				}
			}
			sessDrop("", pid)
			if _, ok := db["people/main"]; ok && !peopleOn() {
				delete(db, "people/main")
				stampOne("people/main", true)
			}
			if !saveDB() {
				jsonOut(w, 507, map[string]any{"error": notSaved})
				return
			}
			jsonOut(w, 200, map[string]any{"people": publicPeople(), "on": peopleOn()})
			return
		}
		put(pid, pr)
	default:
		jsonOut(w, 400, map[string]any{})
		return
	}
	if !saveDB() {
		jsonOut(w, 507, map[string]any{"error": notSaved})
		return
	}
	jsonOut(w, 200, map[string]any{"people": publicPeople(), "on": peopleOn(), "id": pid})
}
