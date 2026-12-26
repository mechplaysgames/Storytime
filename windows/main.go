// Storytime desktop app: a small local server for the library page.
// It serves the page on 127.0.0.1 only, keeps the library in the user's
// data folder (db.json + blobs/), fetches book details and covers from the
// web on the page's behalf, and opens the page in an app window.
// It quits on its own about a minute after the last library window closes.
package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

//go:embed web/index.html web/shim.js web/sw.js web/icon.png web/fonts
var web embed.FS

var fontRe = regexp.MustCompile(`^[\w-]{1,40}\.(woff2|css|txt|mjs|gz)$`)

// book files (comics and PDFs included) can be large; they are written straight to disk
const blobMax = 2048 << 20 // audiobooks can be big

var (
	port       = 47321
	dataDir    string
	blobDir    string
	dbFile     string
	mu         sync.Mutex
	db         = map[string]json.RawMessage{}
	lastPing   = time.Now()
	pingMu     sync.Mutex
	idRe       = regexp.MustCompile(`^[\w-]{8,64}$`)
	client     = &http.Client{Timeout: 25 * time.Second}
	slowClient = &http.Client{Timeout: 10 * time.Minute}
	token      string // this user's secret: only their browser gets the cookie that opens the library
	// the library (db.json + blobs/) can live in another folder, such as a Syncthing, Dropbox or
	// Nextcloud folder shared between computers; dataDir/library-folder holds its path.
	// The token, port and daily backups always stay in dataDir, on this computer.
	libDir     string
	libMissing string
	dbSig      string // size and time of db.json when we last read or wrote it
	ext        int    // goes up whenever db.json was changed by something else (another computer, via sync)
)

// kinds of file a browser would run as a page or script
var activeType = regexp.MustCompile(`(?i)html|xml|svg|javascript|ecmascript|multipart`)

func libPtr() string { return filepath.Join(dataDir, "library-folder") }

func chooseLibDir() string {
	b, err := os.ReadFile(libPtr())
	if err != nil {
		return dataDir
	}
	p := strings.TrimSpace(string(b))
	if st, err := os.Stat(p); p != "" && err == nil && st.IsDir() {
		return p
	}
	libMissing = p // e.g. a sync folder that isn't there right now: show the local library, and say so
	return dataDir
}

func fileSig(f string) string {
	st, err := os.Stat(f)
	if err != nil {
		return ""
	}
	return strconv.FormatInt(st.ModTime().UnixNano(), 10) + "/" + strconv.FormatInt(st.Size(), 10)
}

// what db.json held when we last read or wrote it: its time and size can change with nothing else changing
// (a drive that keeps times less exactly than the computer, once the file has left the computer's memory,
// or a sync app touching it), and reading the whole library again for that made the open window start over
var dbHash [32]byte

// the change count as the last ping saw it
var lastExt atomic.Int64

// if db.json was changed by something else since we last read it, read it again (call with mu held)
func fresh() {
	if s := fileSig(dbFile); s != "" && s != dbSig {
		if b, err := os.ReadFile(dbFile); err == nil && sha256.Sum256(b) == dbHash {
			dbSig = s
			mergeConflicts(false)
			return
		}
		// can't be read, or not whole yet (a sync app part-way through writing it): keep the library we have,
		// and look again next time
		if loadDB() {
			ext++
			noteChange(true)
		}
	}
	mergeConflicts(false)
}

// When two computers change the shared library before the sync app has passed the changes on, the
// sync app keeps one db.json and saves the other as a conflict copy ("db.sync-conflict-….json" from
// Syncthing, "db (… conflicted copy …).json" from Dropbox or Nextcloud). Storytime merges those copies
// back in: "_sync" in db.json records when each entry was last changed, and the later change wins.
const syncKey = "_sync"

var (
	conflictRe = regexp.MustCompile(`(?i)^db[ .(_-].*conflict.*\.json$`)
	lastMerge  time.Time
)

func syncMarks(d map[string]json.RawMessage) map[string]syncMark {
	m := map[string]syncMark{}
	if raw, ok := d[syncKey]; ok {
		json.Unmarshal(raw, &m)
	}
	return m
}

// bring theirs into ours, entry by entry, keeping the later change; returns how many entries changed
func mergeDB(ours, theirs map[string]json.RawMessage) int {
	so, st := syncMarks(ours), syncMarks(theirs)
	paths := map[string]bool{}
	for _, m := range []map[string]json.RawMessage{ours, theirs} {
		for k := range m {
			paths[k] = true
		}
	}
	for _, m := range []map[string]syncMark{so, st} {
		for k := range m {
			paths[k] = true
		}
	}
	delete(paths, syncKey)
	changed := 0
	for p := range paths {
		ta, tb := so[p].T, st[p].T
		tv, inTheirs := theirs[p]
		ov, inOurs := ours[p]
		if inOurs && inTheirs && so[p].Del == 0 && st[p].Del == 0 && ta+tb > 0 && isBook(p) {
			// a book both have: field by field, so what each device changed in it is kept
			v, m := mergeBook(ov, tv, so[p], st[p])
			if !sameJSON(v, ov) {
				ours[p] = v
				changed++
			}
			so[p] = m
			continue
		}
		if tb > ta {
			if inTheirs && st[p].Del == 0 {
				if !inOurs || string(ov) != string(tv) {
					ours[p] = tv
					changed++
				}
			} else if inOurs {
				delete(ours, p)
				changed++
			}
			so[p] = st[p]
		} else if ta == 0 && tb == 0 && inTheirs && !inOurs {
			ours[p] = tv // neither side says when: keep it rather than lose it
			changed++
		}
	}
	ours[syncKey], _ = json.Marshal(so)
	return changed
}

// merge any conflict copies of db.json in the library folder, then move them out of it (call with mu held)
func mergeConflicts(force bool) int {
	if !force && time.Since(lastMerge) < 5*time.Second {
		return 0
	}
	lastMerge = time.Now()
	ents, err := os.ReadDir(libDir)
	if err != nil {
		return 0
	}
	total, found := 0, false
	keep := filepath.Join(dataDir, "sync-conflicts")
	for _, e := range ents {
		name := e.Name()
		if e.IsDir() || !conflictRe.MatchString(name) {
			continue
		}
		src := filepath.Join(libDir, name)
		b, err := os.ReadFile(src)
		if err != nil {
			continue
		}
		theirs := map[string]json.RawMessage{}
		if json.Unmarshal(b, &theirs) != nil {
			continue // still being written, or not a library: leave it for next time
		}
		total += mergeDB(db, theirs)
		found = true
		os.MkdirAll(keep, 0o700)
		dst := filepath.Join(keep, strconv.FormatInt(time.Now().Unix(), 10)+"-"+name)
		if os.Rename(src, dst) != nil {
			if copyFile(src, dst) == nil {
				os.Remove(src)
			}
		}
	}
	if found {
		if old, _ := os.ReadDir(keep); len(old) > 20 {
			names := []string{}
			for _, e := range old {
				names = append(names, e.Name())
			}
			sort.Strings(names)
			for _, n := range names[:len(names)-20] {
				os.Remove(filepath.Join(keep, n))
			}
		}
		saveDB()
		ext++
	}
	return total
}

func libInfo() map[string]any {
	n := 0
	for k := range db {
		if strings.HasPrefix(k, "books/") {
			n++
		}
	}
	return map[string]any{"path": libDir, "default": dataDir, "isDefault": libDir == dataDir, "missing": libMissing, "books": n}
}

func switchLibrary(path string) {
	libDir = path
	blobDir = filepath.Join(libDir, "blobs")
	dbFile = filepath.Join(libDir, "db.json")
	os.MkdirAll(blobDir, 0o700)
	if path == dataDir {
		os.Remove(libPtr())
	} else {
		os.WriteFile(libPtr(), []byte(path), 0o600)
	}
	libMissing = ""
	db, dbSig = map[string]json.RawMessage{}, ""
	loadDB()
	ext++
	noteChange(true)
}

// copied beside dst first, so a copy that stops part-way never looks like the finished file
func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	part := dst + ".part"
	out, err := os.OpenFile(part, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if e := out.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(part, dst)
	}
	if err != nil {
		os.Remove(part)
	}
	return err
}

// POST /api/library {path, mode}: "check" looks, "move" copies this library there, "use" opens the one there, "default" goes back
func setLibrary(mode, raw string) (int, map[string]any) {
	if mode == "" {
		mode = "check"
	}
	if mode == "default" {
		if libDir != dataDir {
			switchLibrary(dataDir)
		}
		return 200, libInfo()
	}
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 400, map[string]any{"error": "Type the folder's path."}
	}
	if strings.HasPrefix(raw, "~") {
		h, _ := os.UserHomeDir()
		raw = filepath.Join(h, raw[1:])
	}
	path, _ := filepath.Abs(raw)
	if st, err := os.Stat(path); err == nil && !st.IsDir() {
		return 400, map[string]any{"error": "That's a file, not a folder."}
	} else if err != nil {
		if pst, perr := os.Stat(filepath.Dir(path)); perr != nil || !pst.IsDir() {
			return 400, map[string]any{"error": "That folder doesn't exist."}
		}
	}
	existing, count := false, 0
	if b, err := os.ReadFile(filepath.Join(path, "db.json")); err == nil {
		existing = true
		other := map[string]json.RawMessage{}
		if json.Unmarshal(b, &other) == nil {
			for k := range other {
				if strings.HasPrefix(k, "books/") {
					count++
				}
			}
		} else {
			count = -1
		}
	}
	if mode == "check" {
		return 200, map[string]any{"path": path, "existing": existing, "books": count, "same": path == libDir}
	}
	if path == libDir {
		return 200, libInfo()
	}
	if os.MkdirAll(filepath.Join(path, "blobs"), 0o700) != nil || os.WriteFile(filepath.Join(path, ".storytime-write-test"), []byte("ok"), 0o600) != nil {
		return 400, map[string]any{"error": "Storytime can't save files in that folder."}
	}
	os.Remove(filepath.Join(path, ".storytime-write-test"))
	switch mode {
	case "move":
		if existing {
			return 409, map[string]any{"error": "exists", "books": count}
		}
		// copy, don't move: the old folder keeps its copy until you delete it yourself
		if !saveDB() {
			return 500, map[string]any{"error": "Couldn't copy the library: it can't be saved where it is now."}
		}
		ents, _ := os.ReadDir(blobDir)
		for _, e := range ents {
			dst := filepath.Join(path, "blobs", e.Name())
			if _, err := os.Stat(dst); os.IsNotExist(err) {
				// (the same files are picked up where they left off if you try again)
				if err := copyFile(filepath.Join(blobDir, e.Name()), dst); err != nil {
					return 500, map[string]any{"error": "Couldn't copy the library: " + err.Error()}
				}
			}
		}
		// the library itself goes last: until it's there, the folder doesn't count as having one
		if err := copyFile(dbFile, filepath.Join(path, "db.json")); err != nil {
			return 500, map[string]any{"error": "Couldn't copy the library: " + err.Error()}
		}
	case "use":
		if count < 0 {
			return 400, map[string]any{"error": "The library in that folder can't be read. If it's still syncing, try again in a minute."}
		}
	default:
		return 400, map[string]any{"error": "Unknown choice."}
	}
	switchLibrary(path)
	return 200, libInfo()
}

func cookieName() string { return "st_" + strconv.Itoa(port) }

func authed(r *http.Request) bool {
	if isAway(r) {
		return awayAuthed(r)
	}
	if isLAN(r) {
		phoneMu.Lock()
		defer phoneMu.Unlock()
		c, err := r.Cookie("stl_" + strconv.Itoa(lanPort))
		return err == nil && phone.On && phone.Secret != "" && subtle.ConstantTimeCompare([]byte(c.Value), []byte(phone.Secret)) == 1
	}
	c, err := r.Cookie(cookieName())
	return err == nil && token != "" && c.Value == token
}

// ---- phones and tablets on the same Wi-Fi (off unless turned on in Storytime) ----
// A second listener on the local network, separate from the one only this computer can reach.
// A phone gets in by opening the pairing link (a QR code shown on the computer) once; turning
// the feature off replaces the secret, which disconnects every phone.
type lanKey struct{}

var (
	phoneMu sync.Mutex
	phone   struct {
		On     bool   `json:"on"`
		Secret string `json:"secret"`
		Port   int    `json:"port"`
	}
	lanSrv  *http.Server
	lanPort int
	lanHost = regexp.MustCompile(`^(\d+\.\d+\.\d+\.\d+|[A-Za-z0-9-]+\.local|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.ts\.net):(\d+)$`)
)

func isLAN(r *http.Request) bool { v, _ := r.Context().Value(lanKey{}).(bool); return v }

func phoneFile() string { return filepath.Join(dataDir, "phone.json") }

func savePhone() {
	b, _ := json.Marshal(phone)
	os.WriteFile(phoneFile(), b, 0o600)
}

func privateIP(ip net.IP) bool {
	ip4 := ip.To4()
	if ip4 == nil {
		return false
	}
	return ip4[0] == 10 || (ip4[0] == 172 && ip4[1] >= 16 && ip4[1] <= 31) || (ip4[0] == 192 && ip4[1] == 168) || (ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127)
}

// this computer's addresses on the local network, the likeliest first
func lanIPs() []string {
	out := []string{}
	if c, err := net.Dial("udp", "10.255.255.255:1"); err == nil { // sends nothing: just asks which address would be used
		if a, ok := c.LocalAddr().(*net.UDPAddr); ok && privateIP(a.IP) {
			out = append(out, a.IP.String())
		}
		c.Close()
	}
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && privateIP(n.IP) {
			s := n.IP.To4().String()
			dup := false
			for _, o := range out {
				dup = dup || o == s
			}
			if !dup {
				out = append(out, s)
			}
		}
	}
	return out
}

func lanStart() bool { // call with phoneMu held
	if lanSrv != nil {
		return true
	}
	if phone.Secret == "" {
		b := make([]byte, 24)
		rand.Read(b)
		phone.Secret = base64.RawURLEncoding.EncodeToString(b)
	}
	first := phone.Port
	if first == 0 {
		first = port + 1000
	}
	cands := []int{first}
	for i := 0; i < 40; i++ {
		cands = append(cands, port+1001+i)
	}
	for _, pt := range cands {
		if pt <= 1024 || pt >= 65536 {
			continue
		}
		ln, err := net.Listen("tcp", "0.0.0.0:"+strconv.Itoa(pt))
		if err != nil {
			continue
		}
		lanPort, phone.Port = pt, pt
		lanSrv = &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			packedHandler(w, r.WithContext(context.WithValue(r.Context(), lanKey{}, true)))
		})}
		go lanSrv.Serve(ln)
		return true
	}
	return false
}

func lanStop() { // call with phoneMu held
	if lanSrv != nil {
		s := lanSrv
		go s.Close()
	}
	lanSrv, lanPort = nil, 0
}

func phoneInfo() map[string]any { // call with phoneMu held
	ips := lanIPs()
	links := []string{}
	if phone.On && lanPort != 0 {
		for _, ip := range ips {
			links = append(links, "http://"+ip+":"+strconv.Itoa(lanPort)+"/pair/"+phone.Secret)
		}
	}
	return map[string]any{"on": phone.On && lanPort != 0, "port": lanPort, "ips": ips, "links": links}
}

// a private random token, kept in the user's own data folder
func loadToken() string {
	f := filepath.Join(dataDir, "token")
	if b, err := os.ReadFile(f); err == nil && len(strings.TrimSpace(string(b))) >= 32 {
		return strings.TrimSpace(string(b))
	}
	rb := make([]byte, 24)
	rand.Read(rb)
	t := hex.EncodeToString(rb)
	os.WriteFile(f, []byte(t), 0o600)
	return t
}

// each user gets their own port, remembered between runs
func basePort() int {
	h := fnv.New32a()
	h.Write([]byte(dataDir))
	return 47321 + int(h.Sum32()%1500)
}

const ua = "Storytime/1.0 (personal book catalog)"

// read db.json into db; false, leaving db and the file as they are, if it's there but can't be read or isn't whole
func loadDB() bool {
	sig := fileSig(dbFile)
	b, err := os.ReadFile(dbFile)
	if err != nil {
		return os.IsNotExist(err)
	}
	d := map[string]json.RawMessage{}
	if json.Unmarshal(b, &d) != nil || d == nil {
		return false
	}
	db, dbSig, dbHash = d, sig, sha256.Sum256(b)
	return true
}

// before writing over a db.json we couldn't read: put it aside rather than lose it. False if it can't be.
func keepUnread() bool {
	s := fileSig(dbFile)
	if s == "" || s == dbSig {
		return true
	}
	now := strconv.FormatInt(time.Now().UnixNano(), 10)
	if b, err := os.ReadFile(dbFile); err == nil && !json.Valid(b) {
		return os.Rename(dbFile, dbFile+".damaged-"+now) == nil
	}
	// whole, or it couldn't be read just now: named so that its changes are merged in once it can be
	return os.Rename(dbFile, filepath.Join(libDir, "db.conflict-unread-"+now+".json")) == nil
}

// db.json is there but damaged as Storytime starts: show the newest daily copy instead of an empty library
func loadBackup() {
	ms, _ := filepath.Glob(filepath.Join(backupDir(), "db-*.json"))
	sort.Sort(sort.Reverse(sort.StringSlice(ms)))
	for _, f := range ms {
		d := map[string]json.RawMessage{}
		if b, err := os.ReadFile(f); err == nil && dailyRe.MatchString(filepath.Base(f)) && json.Unmarshal(b, &d) == nil && len(d) > 0 {
			db = d
			return
		}
	}
}

var absPath = regexp.MustCompile(`^/api/(libraries|me|libraries/[\w-]{1,80}/items\?[\w=&.%-]{0,200}|items/[\w-]{1,80}/cover)$`)

func absGet(server, key, path string) (int, string, []byte) {
	server = strings.TrimRight(strings.TrimSpace(server), "/")
	u, err := url.Parse(server)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || !absPath.MatchString(path) || key == "" {
		return 400, "application/json", []byte(`{"error":"bad request"}`)
	}
	req, _ := http.NewRequest("GET", server+path, nil)
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(key))
	req.Header.Set("User-Agent", ua)
	resp, err := client.Do(req)
	if err != nil {
		return 502, "application/json", []byte(`{"error":"unreachable"}`)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	ct := resp.Header.Get("Content-Type")
	if ct == "" {
		ct = "application/octet-stream"
	}
	return resp.StatusCode, ct, b
}

// One-click updates for the Desktop AppImage (Electron around this server; $APPIMAGE is its file):
// download the newest release's AppImage next to it, check it against the release's SHA256SUMS.txt,
// then swap it in. The page then asks for a restart and closes its window.
var upd struct {
	sync.Mutex
	State, Err, Tag string
	Done, Total     int64
}

var tagRe = regexp.MustCompile(`^v\d{1,3}\.\d{1,3}\.\d{1,3}$`)

// the plain AppImage (this server and a browser window) sets STORYTIME_SHELL=browser in its AppRun;
// the Desktop AppImage is Electron around this server
func plainAppImage() bool { return os.Getenv("STORYTIME_SHELL") == "browser" }

// the .deb (Debian, Ubuntu, Chromebooks): /usr/bin/storytime sets this; apt or a new .deb updates it, not the app
func debPackage() bool { return os.Getenv("STORYTIME_PACKAGE") == "deb" }

func updAssetName() string {
	if plainAppImage() {
		return "Storytime-x86_64.AppImage"
	}
	return "Storytime-Desktop-x86_64.AppImage"
}

var updBase = func() string {
	if b := os.Getenv("STORYTIME_UPDATE_BASE"); b != "" { // tests use a local copy
		return b
	}
	return "https://github.com/mechplaysgames/Storytime/releases/download/"
}()

func updCan() bool {
	p := os.Getenv("APPIMAGE")
	if p == "" || os.Getenv("FLATPAK_ID") != "" {
		return false
	}
	st, err := os.Stat(filepath.Dir(p))
	if err != nil || !st.IsDir() {
		return false
	}
	test := filepath.Join(filepath.Dir(p), ".storytime-write-test")
	if os.WriteFile(test, nil, 0o600) != nil {
		return false
	}
	os.Remove(test)
	return true
}

func updInfo() map[string]any {
	upd.Lock()
	defer upd.Unlock()
	return map[string]any{"can": updCan(), "state": upd.State, "error": upd.Err, "tag": upd.Tag, "done": upd.Done, "total": upd.Total}
}

func updFail(msg string) {
	upd.Lock()
	upd.State, upd.Err = "error", msg
	upd.Unlock()
}

func updRun(tag string) {
	base := updBase + tag + "/"
	// the checksum first: without it nothing is swapped in
	want := ""
	if resp, err := client.Get(base + "SHA256SUMS.txt"); err == nil {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
		resp.Body.Close()
		for _, line := range strings.Split(string(b), "\n") {
			if f := strings.Fields(line); len(f) == 2 && strings.TrimPrefix(f[1], "*") == updAssetName() && len(f[0]) == 64 {
				want = strings.ToLower(f[0])
			}
		}
	}
	if want == "" {
		updFail("Couldn’t get the update’s checksum from GitHub.")
		return
	}
	dl := &http.Client{Timeout: 30 * time.Minute}
	resp, err := dl.Get(base + updAssetName())
	if err != nil {
		updFail("Couldn’t download the update.")
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		updFail("Couldn’t download the update.")
		return
	}
	dst := os.Getenv("APPIMAGE")
	tmp := filepath.Join(filepath.Dir(dst), ".storytime-update.tmp")
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		updFail("Couldn’t save the update next to Storytime.")
		return
	}
	upd.Lock()
	upd.Total = resp.ContentLength
	upd.Unlock()
	// what's checked is what was downloaded, so every write has to have worked too: on a full disk the
	// checksum would still match, and a cut-short file would take the place of a working Storytime
	h := sha256.New()
	buf := make([]byte, 256<<10)
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			if _, werr := f.Write(buf[:n]); werr != nil {
				f.Close()
				os.Remove(tmp)
				updFail("Couldn’t save the update next to Storytime.")
				return
			}
			h.Write(buf[:n])
			upd.Lock()
			upd.Done += int64(n)
			upd.Unlock()
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			f.Close()
			os.Remove(tmp)
			updFail("The download stopped. Try again.")
			return
		}
	}
	serr := f.Sync()
	if errors.Is(serr, syscall.EINVAL) || errors.Is(serr, syscall.ENOTSUP) {
		serr = nil // some drives can't be asked to finish writing; that isn't a failure
	}
	if cerr := f.Close(); serr != nil || cerr != nil {
		os.Remove(tmp)
		updFail("Couldn’t save the update next to Storytime.")
		return
	}
	if hex.EncodeToString(h.Sum(nil)) != want {
		os.Remove(tmp)
		updFail("The download didn’t match its checksum, so it wasn’t used.")
		return
	}
	os.Chmod(tmp, 0o755)
	if err := os.Rename(tmp, dst); err != nil {
		os.Remove(tmp)
		updFail("Couldn’t replace the Storytime file.")
		return
	}
	upd.Lock()
	upd.State = "ready"
	upd.Unlock()
}

func updStart(tag string) (int, map[string]any) {
	if !updCan() {
		return 400, map[string]any{"error": "This copy of Storytime can’t update itself."}
	}
	if !tagRe.MatchString(tag) {
		return 400, map[string]any{"error": "bad version"}
	}
	upd.Lock()
	busy := upd.State == "downloading"
	if !busy {
		upd.State, upd.Err, upd.Tag, upd.Done, upd.Total = "downloading", "", tag, 0, 0
	}
	upd.Unlock()
	if !busy {
		go updRun(tag)
	}
	return 200, updInfo()
}

// Daily backups go to dataDir/daily-backups, or to a folder the user chose (a USB drive, a cloud
// folder); dataDir/backup-folder holds its path. If that folder isn't there (drive unplugged), they
// go to the usual place instead.
func backupPtr() string { return filepath.Join(dataDir, "backup-folder") }

func chosenBackupDir() string {
	b, _ := os.ReadFile(backupPtr())
	return strings.TrimSpace(string(b))
}

func backupDir() string {
	if p := chosenBackupDir(); p != "" {
		if st, err := os.Stat(p); err == nil && st.IsDir() {
			return p
		}
	}
	return filepath.Join(dataDir, "daily-backups")
}

func backupInfo() map[string]any {
	p, def := chosenBackupDir(), filepath.Join(dataDir, "daily-backups")
	missing := ""
	if p != "" && backupDir() != p {
		missing = p
	}
	return map[string]any{"path": backupDir(), "default": def, "isDefault": p == "", "missing": missing}
}

// POST /api/backups {path} uses that folder from now on (and saves today's copy there); {mode:"default"} goes back
func setBackups(mode, raw string) (int, map[string]any) {
	if mode == "default" {
		os.Remove(backupPtr())
		return 200, backupInfo()
	}
	path := strings.TrimSpace(raw)
	if strings.HasPrefix(path, "~") {
		if h, err := os.UserHomeDir(); err == nil {
			path = filepath.Join(h, strings.TrimPrefix(path[1:], string(filepath.Separator)))
		}
	}
	if path == "" || !filepath.IsAbs(path) {
		return 400, map[string]any{"error": "Type the full path of a folder."}
	}
	path = filepath.Clean(path)
	if st, err := os.Stat(path); err != nil || !st.IsDir() {
		return 400, map[string]any{"error": "That folder doesn’t exist. Create it first, or plug in the drive."}
	}
	test := filepath.Join(path, ".storytime-write-test")
	if os.WriteFile(test, []byte("ok"), 0o600) != nil {
		return 400, map[string]any{"error": "Storytime can’t save in that folder."}
	}
	os.Remove(test)
	if err := os.WriteFile(backupPtr(), []byte(path), 0o600); err != nil {
		return 500, map[string]any{"error": err.Error()}
	}
	if b, err := json.Marshal(db); err == nil {
		os.WriteFile(filepath.Join(path, "db-"+time.Now().Format("2006-01-02")+".json"), b, 0o600)
	}
	return 200, backupInfo()
}

// POST /api/db: a list of set and delete operations from the page
func dbPost(w http.ResponseWriter, r *http.Request) {
	var ops []struct {
		Op   string          `json:"op"`
		Path string          `json:"path"`
		Data json.RawMessage `json:"data"`
		T    int64           `json:"t"` // when it was made, for a change that waited on a phone without Wi-Fi
		// op "patch": what changed in a book (see merge.go)
		Gone  []string             `json:"gone"`
		Lists map[string]listPatch `json:"lists"`
		St    string               `json:"st"`
	}
	body, _ := io.ReadAll(io.LimitReader(r.Body, 64<<20))
	if json.Unmarshal(body, &ops) != nil {
		send(w, 400, "application/json", []byte("{}"))
		return
	}
	mu.Lock()
	fresh() // changes synced in from another computer come first; ours go on top
	me := whoOf(r)
	if who := r.Header.Get("X-Storytime-Who"); who != "" && who != me && peopleOn() {
		me = "" // the page was opened by someone else, before a switch of profile: this isn't the new person's reading
	}
	if me == "" {
		mu.Unlock()
		send(w, 409, "application/json", []byte(`{"pick":true}`))
		return
	}
	before := make(map[string]json.RawMessage, len(db))
	for k, v := range db {
		before[k] = v
	}
	marks, now := takeMarks(), time.Now().UnixMilli() // when each entry changed here, for merging conflict copies
	page := r.Header.Get("X-Storytime-Page")
	if len(page) > 40 {
		page = page[:40]
	}
	edits, editing = nil, true
	defer func() { edits, editing = nil, false }()
	for _, op := range ops {
		ts := now
		if op.T > 0 && op.T < now {
			ts = op.T
		}
		if op.Op == "patch" {
			p := patch{Data: asObj(op.Data), Gone: op.Gone, Lists: op.Lists, St: op.St}
			for path, q := range routePatch(me, op.Path, p) {
				from := page
				if !patchDB(path, q, marks, ts) {
					from = "" // something newer was here: the page that sent this is told too
				}
				edits = append(edits, changeNote{0, viewKey(path), from})
			}
			continue
		}
		for _, x := range route(me, op.Op, op.Path, op.Data) {
			// a change made earlier (offline) than the one already here doesn't overwrite it
			if m, ok := marks[x.Path]; ok && m.T > ts {
				edits = append(edits, changeNote{0, viewKey(x.Path), ""}) // (so the page that sent it hears what's here)
				continue
			}
			if x.Op == "delete" {
				delete(db, x.Path)
				marks[x.Path] = syncMark{T: ts, Del: 1}
			} else if x.Op == "set" {
				db[x.Path] = x.Data
				marks[x.Path] = syncMark{T: ts}
			} else {
				continue
			}
			edits = append(edits, changeNote{0, viewKey(x.Path), page})
		}
	}
	if len(edits) > 0 {
		db[syncKey], _ = json.Marshal(marks)
		if !saveDB() {
			// not written (the disk is full, the drive is gone): say so, and the page keeps the change and tries again
			db = before
			mu.Unlock()
			send(w, 507, "application/json", []byte(`{"error":"not saved"}`))
			return
		}
		keepMarks(marks)
	}
	mu.Unlock()
	send(w, 200, "application/json", []byte("{}"))
}

// what Storytime calls its daily copies: only these are ever cleared out
var dailyRe = regexp.MustCompile(`^db-\d{4}-\d\d-\d\d\.json$`)

// write the library; false if it couldn't be
func saveDB() bool {
	b, err := json.Marshal(db)
	if err != nil {
		return false
	}
	tmp := dbFile + ".tmp"
	if os.WriteFile(tmp, b, 0o600) != nil || !keepUnread() || os.Rename(tmp, dbFile) != nil {
		os.Remove(tmp)
		return false
	}
	noteChange(false)
	dbHash = sha256.Sum256(b)
	dbSig = fileSig(dbFile)
	// one dated copy per day (backup.go says how many are kept), in the backup folder chosen under More → Library folder
	bdir := backupDir()
	os.MkdirAll(bdir, 0o700)
	dst := filepath.Join(bdir, "db-"+time.Now().Format("2006-01-02")+".json")
	if _, err := os.Stat(dst); os.IsNotExist(err) {
		os.WriteFile(dst, b, 0o600)
		pruneDaily(bdir)
	}
	return true
}

func okHost(r *http.Request) bool {
	if isAway(r) {
		return awayHost(r)
	}
	if isLAN(r) {
		// an address (192.168.1.20:port) or a name.local, on the phone listener's port: not some other site's name
		m := lanHost.FindStringSubmatch(r.Host)
		return m != nil && m[2] == strconv.Itoa(lanPort)
	}
	h := r.Host
	return h == "127.0.0.1:"+strconv.Itoa(port) || h == "localhost:"+strconv.Itoa(port)
}

// every API call carries this header; other web pages can't add it without being refused
func apiOK(r *http.Request) bool {
	return okHost(r) && r.Header.Get("X-Storytime") == "1" && authed(r)
}

func send(w http.ResponseWriter, code int, ctype string, body []byte) {
	w.Header().Set("Content-Type", ctype)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	w.Write(body)
}

// the few pages the server shows by itself (phone links, another account's window), in the browser's language
var serverText = map[string][3]string{
	"en": {"This link has expired. On your computer, open Storytime, then <b>More → Use on your phone</b>, and scan the new code.", "To open your library on this phone, go to your computer, open Storytime, choose <b>More → Use on your phone</b>, and scan the code with this phone’s camera.", "This library belongs to another account on this computer, or its window has expired. Open Storytime from its program icon to see your own library."},
	"es": {"Este enlace ha caducado. En tu ordenador, abre Storytime, elige <b>Más → Usar en el móvil</b> y escanea el código nuevo.", "Para abrir tu biblioteca en este móvil, ve a tu ordenador, abre Storytime, elige <b>Más → Usar en el móvil</b> y escanea el código con la cámara de este móvil.", "Esta biblioteca pertenece a otra cuenta de este ordenador, o su ventana ha caducado. Abre Storytime desde su icono para ver tu propia biblioteca."},
	"ru": {"Срок действия ссылки истёк. На компьютере откройте Storytime, выберите <b>Ещё → На телефоне</b> и отсканируйте новый код.", "Чтобы открыть библиотеку на этом телефоне, откройте Storytime на компьютере, выберите <b>Ещё → На телефоне</b> и отсканируйте код камерой телефона.", "Эта библиотека принадлежит другой учётной записи на этом компьютере, или её окно устарело. Откройте Storytime через значок программы, чтобы увидеть свою библиотеку."},
	"fr": {"Ce lien a expiré. Sur votre ordinateur, ouvrez Storytime, choisissez <b>Plus → Utiliser sur votre téléphone</b> et scannez le nouveau code.", "Pour ouvrir votre bibliothèque sur ce téléphone, allez sur votre ordinateur, ouvrez Storytime, choisissez <b>Plus → Utiliser sur votre téléphone</b> et scannez le code avec l’appareil photo de ce téléphone.", "Cette bibliothèque appartient à un autre compte de cet ordinateur, ou sa fenêtre a expiré. Ouvrez Storytime depuis son icône pour voir votre propre bibliothèque."},
	"de": {"Dieser Link ist abgelaufen. Öffne Storytime auf deinem Computer, wähle <b>Mehr → Auf dem Handy nutzen</b> und scanne den neuen Code.", "Um deine Bibliothek auf diesem Handy zu öffnen, öffne Storytime auf deinem Computer, wähle <b>Mehr → Auf dem Handy nutzen</b> und scanne den Code mit der Kamera dieses Handys.", "Diese Bibliothek gehört zu einem anderen Konto auf diesem Computer, oder ihr Fenster ist abgelaufen. Öffne Storytime über sein Symbol, um deine eigene Bibliothek zu sehen."},
	"pt": {"Este link expirou. No computador, abra o Storytime, escolha <b>Mais → Usar no celular</b> e escaneie o novo código.", "Para abrir sua biblioteca neste celular, vá até o computador, abra o Storytime, escolha <b>Mais → Usar no celular</b> e escaneie o código com a câmera deste celular.", "Esta biblioteca pertence a outra conta deste computador, ou a janela expirou. Abra o Storytime pelo ícone para ver a sua biblioteca."},
	"it": {"Questo link è scaduto. Sul tuo computer apri Storytime, scegli <b>Altro → Usa sul telefono</b> e scansiona il nuovo codice.", "Per aprire la tua libreria su questo telefono, vai al computer, apri Storytime, scegli <b>Altro → Usa sul telefono</b> e scansiona il codice con la fotocamera di questo telefono.", "Questa libreria appartiene a un altro account di questo computer, oppure la sua finestra è scaduta. Apri Storytime dalla sua icona per vedere la tua libreria."},
	"ja": {"このリンクは期限切れです。パソコンで Storytime を開き、<b>その他 → スマホで使う</b> を選んで、新しいコードを読み取ってください。", "このスマホでライブラリを開くには、パソコンで Storytime を開き、<b>その他 → スマホで使う</b> を選んで、このスマホのカメラでコードを読み取ってください。", "このライブラリはこのパソコンの別のアカウントのものか、ウィンドウの有効期限が切れています。アイコンから Storytime を開くと、自分のライブラリが表示されます。"},
	"zh": {"此链接已过期。请在电脑上打开 Storytime，选择 <b>更多 → 在手机上使用</b>，然后扫描新的二维码。", "要在这部手机上打开你的书库，请在电脑上打开 Storytime，选择 <b>更多 → 在手机上使用</b>，然后用这部手机的摄像头扫描二维码。", "这个书库属于这台电脑上的另一个账户，或者它的窗口已过期。请从程序图标打开 Storytime 查看你自己的书库。"},
	"ko": {"이 링크는 만료됐어요. 컴퓨터에서 Storytime을 열고 <b>더 보기 → 휴대폰에서 사용</b>을 고른 다음 새 코드를 스캔하세요.", "이 휴대폰에서 서재를 열려면 컴퓨터에서 Storytime을 열고 <b>더 보기 → 휴대폰에서 사용</b>을 고른 다음 이 휴대폰 카메라로 코드를 스캔하세요.", "이 서재는 이 컴퓨터의 다른 계정 것이거나 창이 만료됐어요. 프로그램 아이콘으로 Storytime을 열면 내 서재가 보여요."},
	"pl": {"Ten link wygasł. Na komputerze otwórz Storytime, wybierz <b>Więcej → Na telefonie</b> i zeskanuj nowy kod.", "Aby otworzyć bibliotekę na tym telefonie, otwórz Storytime na komputerze, wybierz <b>Więcej → Na telefonie</b> i zeskanuj kod aparatem tego telefonu.", "Ta biblioteka należy do innego konta na tym komputerze albo jej okno wygasło. Otwórz Storytime z ikony programu, aby zobaczyć swoją bibliotekę."},
	"nl": {"Deze link is verlopen. Open Storytime op je computer, kies <b>Meer → Op je telefoon gebruiken</b> en scan de nieuwe code.", "Om je bibliotheek op deze telefoon te openen, open je Storytime op je computer, kies je <b>Meer → Op je telefoon gebruiken</b> en scan je de code met de camera van deze telefoon.", "Deze bibliotheek hoort bij een ander account op deze computer, of het venster is verlopen. Open Storytime via het programmapictogram om je eigen bibliotheek te zien."},
}

func pageText(r *http.Request, i int) string {
	for _, part := range strings.Split(strings.ToLower(r.Header.Get("Accept-Language")), ",") {
		if code := strings.TrimSpace(part); len(code) >= 2 {
			if t, ok := serverText[code[:2]]; ok {
				return t[i]
			}
		}
	}
	return serverText["en"][i]
}

func handler(w http.ResponseWriter, r *http.Request) {
	if !okHost(r) {
		send(w, 403, "text/plain", nil)
		return
	}
	p := r.URL.Path
	if isLAN(r) {
		const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Storytime</title><body style="font:17px system-ui;margin:2em;max-width:30em">`
		if strings.HasPrefix(p, "/pair/") {
			phoneMu.Lock()
			sec, name := "", "stl_"+strconv.Itoa(lanPort)
			if phone.On {
				sec = phone.Secret
			}
			phoneMu.Unlock()
			if isAway(r) {
				sec, name = awaySecret(), "sta_"+strconv.Itoa(awayPortNow())
			}
			ok := sec != "" && subtle.ConstantTimeCompare([]byte(p[6:]), []byte(sec)) == 1
			if ok {
				http.SetCookie(w, &http.Cookie{Name: name, Value: sec, Path: "/", MaxAge: 34560000, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: isAway(r)})
				http.Redirect(w, r, "/", http.StatusFound)
				return
			}
			send(w, 403, "text/html; charset=utf-8", []byte(page+pageText(r, 0)+`</body>`))
			return
		}
		if p == "/api/library" || strings.HasPrefix(p, "/api/backups") || p == "/backup.zip" || p == "/api/abs" || p == "/api/update" || p == "/api/phone" || p == "/api/quit" || p == "/api/away" || strings.HasPrefix(p, "/api/inbox") {
			send(w, 403, "text/plain", nil)
			return
		}
		if r.Method == "GET" && (p == "/" || p == "/index.html") {
			if !authed(r) {
				send(w, 403, "text/html; charset=utf-8", []byte(page+pageText(r, 1)+`</body>`))
				return
			}
			b, _ := web.ReadFile("web/index.html")
			w.Header().Set("X-Storytime-App", "1") // the app itself, not a sign-in page (see web/sw.js)
			sendApp(w, r, "page", "text/html; charset=utf-8", b)
			return
		}
	}
	switch {
	case r.Method == "GET" && (p == "/" || p == "/index.html"):
		if t := r.URL.Query().Get("t"); t != "" {
			if t == token {
				http.SetCookie(w, &http.Cookie{Name: cookieName(), Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			}
			http.Redirect(w, r, "/", http.StatusFound)
			return
		}
		if !authed(r) {
			send(w, 403, "text/html; charset=utf-8", []byte(`<!doctype html><meta charset="utf-8"><title>Storytime</title><body style="font:16px system-ui;margin:3em;max-width:34em">`+pageText(r, 2)+`</body>`))
			return
		}
		b, _ := web.ReadFile("web/index.html")
		w.Header().Set("X-Storytime-App", "1") // the app itself, not a sign-in page (see web/sw.js)
		send(w, 200, "text/html; charset=utf-8", b)
		return
	case r.Method == "GET" && p == "/shim.js":
		b, _ := web.ReadFile("web/shim.js")
		if os.Getenv("FLATPAK_ID") != "" {
			// the Flatpak: Flatpak updates it (the page says how), and folders need the sandbox's permission
			b = append([]byte("window.__STORYTIME_FLATPAK=true;\n"), b...)
		}
		sendApp(w, r, "shim", "text/javascript; charset=utf-8", b)
		return
	case r.Method == "GET" && p == "/sw.js":
		b, _ := web.ReadFile("web/sw.js")
		send(w, 200, "text/javascript; charset=utf-8", b)
		return
	case r.Method == "GET" && (p == "/icon.png" || p == "/favicon.ico"):
		b, _ := web.ReadFile("web/icon.png")
		send(w, 200, "image/png", b)
		return
	case r.Method == "GET" && strings.HasPrefix(p, "/fonts/"):
		name := p[7:]
		ct := ""
		switch {
		case !fontRe.MatchString(name):
		case strings.HasSuffix(name, ".woff2"):
			ct = "font/woff2"
		case strings.HasSuffix(name, ".css"):
			ct = "text/css; charset=utf-8"
		case strings.HasSuffix(name, ".txt"):
			ct = "text/plain; charset=utf-8"
		case strings.HasSuffix(name, ".mjs"):
			ct = "text/javascript; charset=utf-8"
		case strings.HasSuffix(name, ".gz"):
			ct = "application/gzip"
		}
		b, err := web.ReadFile("web/fonts/" + name)
		if ct == "" || err != nil {
			send(w, 404, "text/plain", nil)
			return
		}
		w.Header().Set("Cache-Control", "max-age=604800")
		send(w, 200, ct, b)
		return
	case r.Method == "GET" && strings.HasPrefix(p, "/_blob/"):
		if !authed(r) {
			send(w, 403, "text/plain", nil)
			return
		}
		id := p[7:]
		if !idRe.MatchString(id) {
			send(w, 404, "text/plain", nil)
			return
		}
		mu.Lock()
		if peopleOn() {
			me := whoOf(r)
			if me == "" || (isKid(me) && !kidBlobs()[id]) {
				mu.Unlock()
				send(w, 404, "text/plain", nil)
				return
			}
		}
		mu.Unlock()
		f, err := os.Open(filepath.Join(blobDir, id))
		if err != nil {
			send(w, 404, "text/plain", nil)
			return
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			send(w, 404, "text/plain", nil)
			return
		}
		ct := "application/octet-stream"
		if t, err := os.ReadFile(filepath.Join(blobDir, id+".type")); err == nil && len(t) > 0 {
			ct = strings.TrimSpace(string(t))
		}
		// a stored file is never a page of this app: nothing in it runs here
		if activeType.MatchString(ct) {
			ct = "application/octet-stream"
		}
		w.Header().Set("Content-Type", ct)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "max-age=31536000, immutable")
		// streamed from disk: comics and PDFs can be hundreds of megabytes
		http.ServeContent(w, r, "", st.ModTime(), f)
		return
	}
	if r.Method == "GET" && p == "/backup.zip" && !isLAN(r) && !isAway(r) && authed(r) {
		sendPack(w, r)
		return
	}
	if !apiOK(r) {
		send(w, 403, "text/plain", nil)
		return
	}
	if kidBlocked(r, p) || (p == "/_blob" && r.Method == "POST" && kidNow(r)) {
		send(w, 403, "application/json", []byte("{}"))
		return
	}
	// the inbox folder is this computer's business, not a phone's
	if strings.HasPrefix(p, "/api/inbox") && !isLAN(r) && inboxRoute(w, r, p) {
		return
	}
	// the page saying it was stuck for a while: a line in desktop.log, for tracing freezes afterwards
	if p == "/api/diag" && r.Method == "POST" {
		if isLAN(r) || isAway(r) {
			send(w, 403, "application/json", []byte("{}"))
			return
		}
		b, _ := io.ReadAll(io.LimitReader(r.Body, 600))
		diagLog(string(b))
		send(w, 200, "application/json", []byte("{}"))
		return
	}
	// a Kobo plugged into this computer (not a phone's business, nor a kids' profile's)
	if strings.HasPrefix(p, "/api/kobo") {
		if isLAN(r) || isAway(r) || kidNow(r) {
			send(w, 403, "application/json", []byte("{}"))
			return
		}
		koboRoute(w, r, p)
		return
	}
	// an EPUB being added: handed back without the download site's name in every chapter
	if p == "/api/cleanepub" && r.Method == "POST" {
		if kidNow(r) {
			send(w, 403, "application/json", []byte("{}"))
			return
		}
		cleanEpubRoute(w, r)
		return
	}
	// a CBR or CB7 comic being added: handed back as a CBZ
	if p == "/api/tocbz" && r.Method == "POST" {
		if kidNow(r) {
			send(w, 403, "application/json", []byte("{}"))
			return
		}
		tocbzRoute(w, r)
		return
	}
	switch {
	case p == "/api/ping":
		pingMu.Lock()
		lastPing = time.Now()
		pingMu.Unlock()
		// "still here" is answered at once: if the library is busy (a big save, a drive waking up), the
		// change count waits for the next ping instead of this answer waiting for the library
		if mu.TryLock() {
			fresh()
			lastExt.Store(int64(ext))
			mu.Unlock()
		}
		e := int(lastExt.Load())
		send(w, 200, "application/json", []byte(`{"build":"`+buildID()+`","ext":`+strconv.Itoa(e)+`}`))
	case p == "/api/phone" && r.Method == "GET":
		phoneMu.Lock()
		b, _ := json.Marshal(phoneInfo())
		phoneMu.Unlock()
		send(w, 200, "application/json", b)
	case p == "/api/phone" && r.Method == "POST":
		var req struct {
			On bool `json:"on"`
		}
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<12))
		json.Unmarshal(body, &req)
		phoneMu.Lock()
		if req.On {
			phone.On = true
			if !lanStart() {
				phone.On = false
				phoneMu.Unlock()
				send(w, 500, "application/json", []byte(`{"error":"Couldn't open a connection for phones on this computer."}`))
				return
			}
		} else {
			phone.On = false
			phone.Secret = "" // every phone has to scan a new code next time
			lanStop()
		}
		savePhone()
		b, _ := json.Marshal(phoneInfo())
		phoneMu.Unlock()
		send(w, 200, "application/json", b)
	case p == "/api/update" && r.Method == "GET":
		b, _ := json.Marshal(updInfo())
		send(w, 200, "application/json", b)
	case p == "/api/update" && r.Method == "POST":
		var req struct{ Tag, Mode string }
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<12))
		json.Unmarshal(body, &req)
		if req.Mode == "restart" {
			upd.Lock()
			ready := upd.State == "ready"
			upd.Unlock()
			if !ready || relaunchLater(os.Getenv("APPIMAGE")) != nil {
				send(w, 400, "application/json", []byte(`{"error":"not ready"}`))
				return
			}
			// the Desktop app reads this when its window closes: it ends for good even with Use away from home
			// on, instead of staying in the tray and keeping the new copy from starting
			if !plainAppImage() {
				os.WriteFile(filepath.Join(dataDir, "restarting"), []byte(strconv.FormatInt(time.Now().Unix(), 10)), 0o600)
			}
			send(w, 200, "application/json", []byte(`{}`))
			return
		}
		code, out := updStart(req.Tag)
		b, _ := json.Marshal(out)
		send(w, code, "application/json", b)
	case p == "/api/abs" && r.Method == "POST":
		// Audiobookshelf, usually on the home network over plain http: the page can't reach it itself, so the
		// request goes from here, with the API key the user typed (it isn't stored). Only the few reads the import needs.
		var req struct{ Server, Key, Path string }
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<16))
		json.Unmarshal(body, &req)
		code, ct, out := absGet(req.Server, req.Key, req.Path)
		send(w, code, ct, out)
	case strings.HasPrefix(p, "/api/backups"):
		backupRoute(w, r, p)
	case p == "/api/library" && r.Method == "GET":
		mu.Lock()
		b, _ := json.Marshal(libInfo())
		mu.Unlock()
		send(w, 200, "application/json", b)
	case p == "/api/library" && r.Method == "POST":
		var req struct {
			Path string `json:"path"`
			Mode string `json:"mode"`
		}
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<16))
		json.Unmarshal(body, &req)
		mu.Lock()
		code, out := setLibrary(req.Mode, req.Path)
		mu.Unlock()
		b, _ := json.Marshal(out)
		send(w, code, "application/json", b)
	case p == "/api/people" && r.Method == "GET":
		peopleGet(w, r)
	case strings.HasPrefix(p, "/api/people") && r.Method == "POST":
		peoplePost(w, r, p)
	case p == "/api/away" && !isLAN(r) && r.Method == "GET":
		awayMu.Lock()
		b, _ := json.Marshal(awayInfo())
		awayMu.Unlock()
		send(w, 200, "application/json", b)
	case p == "/api/away" && !isLAN(r) && r.Method == "POST":
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<14))
		awayMu.Lock()
		code, out := awaySet(body)
		awayMu.Unlock()
		jsonOut(w, code, out)
	case p == "/api/db" && r.Method == "GET":
		mu.Lock()
		fresh()
		me := whoOf(r)
		if me == "" {
			mu.Unlock()
			send(w, 409, "application/json", []byte(`{"pick":true}`))
			return
		}
		b, _ := json.Marshal(viewFor(me))
		w.Header().Set("X-Storytime-Rev", strconv.Itoa(rev))
		mu.Unlock()
		send(w, 200, "application/json", b)
	case p == "/api/changes" && r.Method == "GET":
		changesGet(w, r)
	case p == "/api/quit" && r.Method == "POST":
		// a newer copy is taking over; every change is already saved
		send(w, 200, "application/json", []byte("{}"))
		go func() { time.Sleep(200 * time.Millisecond); os.Exit(0) }()
		return
	case p == "/api/db" && r.Method == "POST":
		dbPost(w, r)
	case p == "/_blob" && r.Method == "POST":
		rb := make([]byte, 12)
		rand.Read(rb)
		id := hex.EncodeToString(rb)
		fp := filepath.Join(blobDir, id)
		f, err := os.OpenFile(fp, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
		if err != nil {
			send(w, 500, "application/json", []byte("{}"))
			return
		}
		n, err := io.Copy(f, io.LimitReader(r.Body, blobMax+1))
		f.Close()
		if err != nil || n == 0 || n > blobMax {
			os.Remove(fp)
			send(w, 400, "application/json", []byte("{}"))
			return
		}
		ct := r.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/octet-stream"
		}
		os.WriteFile(filepath.Join(blobDir, id+".type"), []byte(ct), 0o600)
		out, _ := json.Marshal(map[string]string{"id": id, "url": "/_blob/" + id})
		send(w, 200, "application/json", out)
	case p == "/api/comicdb" && r.Method == "GET":
		comicDBGet(w, r)
	case p == "/api/comicdb" && r.Method == "POST":
		if isLAN(r) || isAway(r) || kidNow(r) {
			send(w, 403, "application/json", []byte("{}"))
			return
		}
		comicDBSet(w, r)
	case p == "/api/comicdb/get" && r.Method == "GET":
		comicDBProxy(w, r)
	case (p == "/api/books/hardcover" || p == "/api/books/anilist") && r.Method == "GET":
		bookSourceRoute(w, r, strings.TrimPrefix(p, "/api/books/"))
	case p == "/api/fetch" && r.Method == "GET":
		// http:// too, for catalogs on the home network (Calibre and the like); name:password@ signs in
		u := r.URL.Query().Get("url")
		pu, perr := url.Parse(u)
		if perr != nil || (pu.Scheme != "https" && pu.Scheme != "http") || pu.Host == "" {
			send(w, 400, "text/plain", []byte("only http and https"))
			return
		}
		user := pu.User
		pu.User = nil
		// wait=10: give up after so many seconds, for a look-up that has other sites to ask
		ctx := r.Context()
		if n, err := strconv.Atoi(r.URL.Query().Get("wait")); err == nil && n > 0 && n < 600 {
			var stop context.CancelFunc
			ctx, stop = context.WithTimeout(ctx, time.Duration(n)*time.Second)
			defer stop()
		}
		req, err := http.NewRequestWithContext(ctx, "GET", pu.String(), nil)
		if err != nil {
			send(w, 400, "text/plain", nil)
			return
		}
		req.Header.Set("User-Agent", ua)
		if user != nil {
			pw, _ := user.Password()
			req.SetBasicAuth(user.Username(), pw)
		}
		c := client
		if r.URL.Query().Get("bin") != "" {
			c = slowClient // a book file: allow a slow connection time to finish
		}
		resp, err := c.Do(req)
		if err != nil {
			code := 502
			if te, ok := err.(net.Error); ok && te.Timeout() {
				code = 504 // no answer in time: asking again at once would only wait as long again
			}
			send(w, code, "text/plain", []byte(err.Error()))
			return
		}
		defer resp.Body.Close()
		const fetchMax = 200 << 20 // ebooks from catalogs can be big (comics, illustrated books)
		b, rerr := io.ReadAll(io.LimitReader(resp.Body, fetchMax+1))
		if rerr != nil { // the connection dropped part way: half a book mustn't pass for a whole one
			code := 502
			if te, ok := rerr.(net.Error); ok && te.Timeout() {
				code = 504
			}
			send(w, code, "text/plain", []byte(rerr.Error()))
			return
		}
		if len(b) > fetchMax {
			send(w, 413, "text/plain", []byte("too big"))
			return
		}
		ct := resp.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/octet-stream"
		}
		send(w, resp.StatusCode, ct, b)
	default:
		send(w, 404, "text/plain", nil)
	}
}

// is this user's own library server already running? (another user's won't accept our token)
// which version of the page this program carries
var buildOnce sync.Once
var buildVal string

func buildID() string {
	buildOnce.Do(func() {
		b, _ := web.ReadFile("web/index.html")
		h := fnv.New64a()
		h.Write(b)
		buildVal = strconv.FormatUint(h.Sum64(), 36)
	})
	return buildVal
}

// the build of this user's copy that is already running: ok=false if none is,
// "" for an older version that doesn't say
func runningBuild() (string, bool) {
	req, _ := http.NewRequest("GET", "http://127.0.0.1:"+strconv.Itoa(port)+"/api/ping", nil)
	req.Header.Set("X-Storytime", "1")
	req.Header.Set("X-Home-Library", "1")
	req.AddCookie(&http.Cookie{Name: cookieName(), Value: token})
	c := &http.Client{Timeout: 2 * time.Second}
	resp, err := c.Do(req)
	if err != nil {
		return "", false
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", false
	}
	var j struct {
		Build string `json:"build"`
	}
	json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&j)
	return j.Build, true
}

// a different version is still running (the app was just updated): ask it to stop so this one takes over
func stopOldCopy() {
	req, _ := http.NewRequest("POST", "http://127.0.0.1:"+strconv.Itoa(port)+"/api/quit", strings.NewReader("{}"))
	req.Header.Set("X-Storytime", "1")
	req.AddCookie(&http.Cookie{Name: cookieName(), Value: token})
	c := &http.Client{Timeout: 2 * time.Second}
	if resp, err := c.Do(req); err == nil {
		resp.Body.Close()
	}
	for i := 0; i < 20; i++ {
		if _, ok := runningBuild(); !ok {
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
}

func alreadyRunning() bool {
	req, _ := http.NewRequest("GET", "http://127.0.0.1:"+strconv.Itoa(port)+"/api/ping", nil)
	req.Header.Set("X-Storytime", "1")
	req.Header.Set("X-Home-Library", "1") // an older copy may still be running
	req.Header.Set("Host", "127.0.0.1:"+strconv.Itoa(port))
	req.AddCookie(&http.Cookie{Name: cookieName(), Value: token})
	c := &http.Client{Timeout: 2 * time.Second}
	resp, err := c.Do(req)
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode == 200
}

func main() {
	noWindow := false
	for i, a := range os.Args[1:] {
		switch a {
		case "--no-window", "--background":
			noWindow = true
		case "--clean-epubs":
			// storytime --clean-epubs FOLDER: the same tidying for the EPUBs in a folder (and its folders)
			if i+2 < len(os.Args) {
				os.Exit(cleanFolder(os.Args[i+2]))
			}
			fmt.Println("usage: storytime --clean-epubs FOLDER")
			os.Exit(2)
		case "--install", "--uninstall":
			// the .deb puts Storytime in the app menu itself (and takes it out when it's removed)
			if debPackage() {
				fmt.Println("Storytime is in your app menu already: the .deb put it there. To remove it, uninstall the package (sudo apt remove storytime).")
				return
			}
			icon, _ := web.ReadFile("web/icon.png")
			installMenu(a == "--uninstall", icon)
			return
		case "--browser":
			if i+2 < len(os.Args) {
				saveBrowser(os.Args[i+2])
			}
		}
	}
	dataDir = userDataDir()
	// the app's original name: carry an existing library over once
	if old := legacyDataDir(); old != "" {
		if _, err := os.Stat(dataDir); os.IsNotExist(err) {
			if st, err := os.Stat(old); err == nil && st.IsDir() {
				os.Rename(old, dataDir)
			}
		}
	}
	os.MkdirAll(dataDir, 0o700)
	cleanWork()
	libDir = chooseLibDir()
	blobDir = filepath.Join(libDir, "blobs")
	dbFile = filepath.Join(libDir, "db.json")
	os.MkdirAll(blobDir, 0o700)
	token = loadToken()
	portFile := filepath.Join(dataDir, "port")
	port = basePort()
	if b, err := os.ReadFile(portFile); err == nil {
		if n, err := strconv.Atoi(strings.TrimSpace(string(b))); err == nil && n > 1024 && n < 65536 {
			port = n
		}
	}
	if v := firstEnv("STORYTIME_PORT", "HOME_LIBRARY_PORT"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			port = n
		}
	}
	link := func() string { return "http://127.0.0.1:" + strconv.Itoa(port) + "/?t=" + token }

	if b, ok := runningBuild(); ok && b != buildID() {
		stopOldCopy()
	}
	if alreadyRunning() {
		if !noWindow {
			openWindow(link())
		}
		return
	}
	// our port, or the next free one if something else (or another user) holds it
	var ln net.Listener
	var err error
	for i := 0; i < 60; i++ {
		if ln, err = net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(port)); err == nil {
			break
		}
		port++
		if port > 49999 {
			port = 47321
		}
	}
	if ln == nil {
		showError("Storytime couldn't start: no free connection on this computer.")
		return
	}
	os.WriteFile(portFile, []byte(strconv.Itoa(port)), 0o600)
	url := link()
	if !loadDB() {
		loadBackup()
	}
	go http.Serve(ln, http.HandlerFunc(handler))
	if b, err := os.ReadFile(phoneFile()); err == nil {
		json.Unmarshal(b, &phone)
	}
	if phone.On {
		phoneMu.Lock()
		lanStart()
		phoneMu.Unlock()
	}
	loadSessions()
	loadComicDB()
	loadAway()
	awayMu.Lock()
	if away.On && away.Mode == "domain" && awayCtxLoad() {
		awayStart()
	}
	awayMu.Unlock()
	go awayTick()
	if !noWindow {
		openWindow(url)
	}
	pingMu.Lock()
	lastPing = time.Now().Add(60 * time.Second) // time for the browser to start
	pingMu.Unlock()
	for {
		time.Sleep(5 * time.Second)
		pingMu.Lock()
		idle := time.Since(lastPing)
		pingMu.Unlock()
		// while your library is reachable away from home, Storytime keeps running with its window closed
		if !noWindow && idle > 75*time.Second && !awayOnNow() {
			return
		}
	}
}

func firstEnv(names ...string) string {
	for _, n := range names {
		if v := os.Getenv(n); v != "" {
			return v
		}
	}
	return ""
}
