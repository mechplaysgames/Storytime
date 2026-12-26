package main

// Away from home: your library from anywhere:
// Tailscale through the phone listener, or your own DuckDNS address over HTTPS, with a certificate from
// Let's Encrypt that Storytime gets and renews itself with a DNS check through DuckDNS.

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"html"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type awayKey struct{}

func isAway(r *http.Request) bool { v, _ := r.Context().Value(awayKey{}).(bool); return v }

var (
	awayMu sync.Mutex // guards away, awayState, awaySrv, awayPort and signinFails
	away   struct {
		On      bool    `json:"on"`
		Mode    string  `json:"mode"`
		Domain  string  `json:"domain"`
		Token   string  `json:"token"`
		Port    int     `json:"port"`
		Pw      *pinRec `json:"pw"`
		Secret  string  `json:"secret"`
		Boot    bool    `json:"boot"`
		CertFor string  `json:"certFor,omitempty"`
	}
	awayState struct {
		Cert, CertErr, IP, IPErr string
		Until                    int64
		IPAt, Tried              time.Time
		Busy                     bool
	}
	awaySrv     *http.Server
	awayPort    int
	awayCert    atomic.Pointer[tls.Certificate]
	signinFails struct {
		n            int
		until, first time.Time
	}
	domainRe = regexp.MustCompile(`^([a-z0-9][a-z0-9-]{0,62})\.duckdns\.org$`)
	tokenRe  = regexp.MustCompile(`^[0-9a-fA-F-]{20,60}$`)
)

func awayFile() string     { return filepath.Join(dataDir, "away.json") }
func acmeFile() string     { return filepath.Join(dataDir, "acme.json") }
func awayCertFile() string { return filepath.Join(dataDir, "away-cert.pem") }
func awayKeyFile() string  { return filepath.Join(dataDir, "away-key.pem") }

func acmeDir() string {
	if v := os.Getenv("STORYTIME_ACME_DIR"); v != "" {
		return v
	}
	return "https://acme-v02.api.letsencrypt.org/directory"
}

func duckBase() string {
	if v := os.Getenv("STORYTIME_DUCKDNS_BASE"); v != "" {
		return v
	}
	return "https://www.duckdns.org"
}

func dnsWait() time.Duration {
	if v, err := strconv.ParseFloat(os.Getenv("STORYTIME_DNS_WAIT"), 64); err == nil {
		return time.Duration(v * float64(time.Second))
	}
	return 40 * time.Second
}

func loadAway() {
	away.Port = 8443
	if b, err := os.ReadFile(awayFile()); err == nil {
		json.Unmarshal(b, &away)
	}
	if away.Port == 0 {
		away.Port = 8443
	}
}

func saveAway() { // call with awayMu held
	b, _ := json.Marshal(away)
	tmp := awayFile() + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, awayFile())
	}
}

func awayOnNow() bool {
	awayMu.Lock()
	defer awayMu.Unlock()
	return away.On
}

func awayPortNow() int {
	awayMu.Lock()
	defer awayMu.Unlock()
	return awayPort
}

// ---- just enough of RFC 8555 to get a certificate with a DNS check ----

type acmeClient struct {
	key   *ecdsa.PrivateKey
	kid   string
	nonce string
	dir   map[string]any
	c     *http.Client
}

func b64u(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func pad32(n *big.Int) []byte { return n.FillBytes(make([]byte, 32)) }

func jwkOf(k *ecdsa.PrivateKey) map[string]string {
	pub, _ := k.PublicKey.ECDH()
	b := pub.Bytes() // 0x04, X, Y
	return map[string]string{"crv": "P-256", "kty": "EC", "x": b64u(b[1:33]), "y": b64u(b[33:65])}
}

func newAcme(key *ecdsa.PrivateKey) (*acmeClient, error) {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	if ca := os.Getenv("STORYTIME_ACME_CA"); ca != "" {
		pool := x509.NewCertPool()
		if b, err := os.ReadFile(ca); err == nil {
			pool.AppendCertsFromPEM(b)
		}
		tr.TLSClientConfig = &tls.Config{RootCAs: pool}
	}
	a := &acmeClient{key: key, c: &http.Client{Timeout: 30 * time.Second, Transport: tr}}
	code, body, _, err := a.req("GET", acmeDir(), nil, "")
	if err != nil {
		return nil, err
	}
	if code != 200 || json.Unmarshal(body, &a.dir) != nil {
		return nil, errors.New("Let's Encrypt didn't answer as expected.")
	}
	return a, nil
}

func (a *acmeClient) req(method, u string, body []byte, ctype string) (int, []byte, http.Header, error) {
	rq, err := http.NewRequest(method, u, bytes.NewReader(body))
	if err != nil {
		return 0, nil, nil, err
	}
	rq.Header.Set("User-Agent", ua)
	if ctype != "" {
		rq.Header.Set("Content-Type", ctype)
	}
	resp, err := a.c.Do(rq)
	if err != nil {
		return 0, nil, nil, fmt.Errorf("Couldn't reach Let's Encrypt: %v", err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if n := resp.Header.Get("Replay-Nonce"); n != "" {
		a.nonce = n
	}
	return resp.StatusCode, b, resp.Header, nil
}

func (a *acmeClient) dirURL(k string) string { s, _ := a.dir[k].(string); return s }

func (a *acmeClient) post(u string, payload any) (int, []byte, http.Header, error) {
	for try := 0; ; try++ {
		if a.nonce == "" {
			if _, _, _, err := a.req("HEAD", a.dirURL("newNonce"), nil, ""); err != nil {
				return 0, nil, nil, err
			}
		}
		prot := map[string]any{"alg": "ES256", "nonce": a.nonce, "url": u}
		if a.kid != "" {
			prot["kid"] = a.kid
		} else {
			prot["jwk"] = jwkOf(a.key)
		}
		pj, _ := json.Marshal(prot)
		p64, pl64 := b64u(pj), ""
		if payload != nil {
			pl, _ := json.Marshal(payload)
			pl64 = b64u(pl)
		}
		h := sha256.Sum256([]byte(p64 + "." + pl64))
		r, s, err := ecdsa.Sign(rand.Reader, a.key, h[:])
		if err != nil {
			return 0, nil, nil, err
		}
		body, _ := json.Marshal(map[string]string{"protected": p64, "payload": pl64, "signature": b64u(append(pad32(r), pad32(s)...))})
		a.nonce = ""
		code, b, hd, err := a.req("POST", u, body, "application/jose+json")
		if err != nil {
			return 0, nil, nil, err
		}
		if code >= 400 {
			var pr struct{ Type, Detail string }
			json.Unmarshal(b, &pr)
			if strings.HasSuffix(pr.Type, ":badNonce") && try < 3 {
				continue
			}
			if pr.Detail == "" {
				pr.Detail = fmt.Sprintf("Let's Encrypt said no (%d).", code)
			}
			return code, b, hd, errors.New(pr.Detail)
		}
		return code, b, hd, nil
	}
}

func (a *acmeClient) thumb() string {
	j := jwkOf(a.key)
	s := `{"crv":"P-256","kty":"EC","x":"` + j["x"] + `","y":"` + j["y"] + `"}`
	h := sha256.Sum256([]byte(s))
	return b64u(h[:])
}

func (a *acmeClient) wait(u string, secs int) (map[string]any, error) {
	end := time.Now().Add(time.Duration(secs) * time.Second)
	for {
		_, b, h, err := a.post(u, nil)
		if err != nil {
			return nil, err
		}
		var j map[string]any
		json.Unmarshal(b, &j)
		switch j["status"] {
		case "valid":
			return j, nil
		case "invalid":
			msg := ""
			if chs, ok := j["challenges"].([]any); ok {
				for _, c := range chs {
					if cm, ok := c.(map[string]any); ok {
						if e, ok := cm["error"].(map[string]any); ok && msg == "" {
							msg, _ = e["detail"].(string)
						}
					}
				}
			}
			if e, ok := j["error"].(map[string]any); ok && msg == "" {
				msg, _ = e["detail"].(string)
			}
			if msg == "" {
				msg = "Let's Encrypt couldn't check the address."
			}
			return nil, errors.New(msg)
		}
		if time.Now().After(end) {
			return nil, errors.New("Let's Encrypt took too long. Try again in a few minutes.")
		}
		d := 2
		if v, err := strconv.Atoi(h.Get("Retry-After")); err == nil {
			d = v
		}
		time.Sleep(time.Duration(min(5, max(1, d))) * time.Second)
	}
}

// ask DuckDNS to do something for this name: update its address, or put up (or take down) the TXT record
func duck(sub, tok string, q url.Values) error {
	q.Set("domains", sub)
	q.Set("token", tok)
	rq, _ := http.NewRequest("GET", duckBase()+"/update?"+q.Encode(), nil)
	rq.Header.Set("User-Agent", ua)
	resp, err := client.Do(rq)
	if err != nil {
		return fmt.Errorf("Couldn't reach DuckDNS: %v", err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if !strings.HasPrefix(strings.TrimSpace(string(b)), "OK") {
		return errors.New("DuckDNS turned that down. Check the name and the token.")
	}
	return nil
}

func acmeKey() *ecdsa.PrivateKey {
	var acc struct{ D string }
	if b, err := os.ReadFile(acmeFile()); err == nil && json.Unmarshal(b, &acc) == nil {
		if d, ok := new(big.Int).SetString(acc.D, 10); ok && d.Sign() > 0 {
			k := &ecdsa.PrivateKey{D: d}
			k.Curve = elliptic.P256()
			k.X, k.Y = elliptic.P256().ScalarBaseMult(pad32(d))
			return k
		}
	}
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	b, _ := json.Marshal(map[string]string{"d": k.D.String()})
	os.WriteFile(acmeFile(), b, 0o600)
	return k
}

// get (or renew) the certificate for the away address; runs in its own goroutine
func getCert() {
	awayMu.Lock()
	dom, tok := away.Domain, away.Token
	m := domainRe.FindStringSubmatch(dom)
	if m == nil || tok == "" {
		awayMu.Unlock()
		return
	}
	awayState.Busy, awayState.CertErr, awayState.Cert = true, "", "getting"
	awayMu.Unlock()
	err := func() error {
		a, err := newAcme(acmeKey())
		if err != nil {
			return err
		}
		_, _, h, err := a.post(a.dirURL("newAccount"), map[string]any{"termsOfServiceAgreed": true})
		if err != nil {
			return err
		}
		a.kid = h.Get("Location")
		_, b, h, err := a.post(a.dirURL("newOrder"), map[string]any{"identifiers": []map[string]string{{"type": "dns", "value": dom}}})
		if err != nil {
			return err
		}
		ourl := h.Get("Location")
		var order struct {
			Authorizations []string
			Finalize       string
			Certificate    string
		}
		json.Unmarshal(b, &order)
		for _, az := range order.Authorizations {
			_, b, _, err := a.post(az, nil)
			if err != nil {
				return err
			}
			var z struct {
				Status     string
				Challenges []struct{ Type, Token, URL string }
			}
			json.Unmarshal(b, &z)
			if z.Status == "valid" {
				continue
			}
			var ch *struct{ Type, Token, URL string }
			for i := range z.Challenges {
				if z.Challenges[i].Type == "dns-01" {
					ch = &z.Challenges[i]
				}
			}
			if ch == nil {
				return errors.New("Let's Encrypt didn't offer a DNS check.")
			}
			sum := sha256.Sum256([]byte(ch.Token + "." + a.thumb()))
			if err := duck(m[1], tok, url.Values{"txt": {b64u(sum[:])}, "verbose": {"true"}}); err != nil {
				return err
			}
			err = func() error {
				defer duck(m[1], tok, url.Values{"txt": {"removed"}, "clear": {"true"}})
				time.Sleep(dnsWait())
				if _, _, _, err := a.post(ch.URL, map[string]any{}); err != nil {
					return err
				}
				_, err := a.wait(az, 180)
				return err
			}()
			if err != nil {
				return err
			}
		}
		ckey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		csr, err := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{Subject: pkix.Name{CommonName: dom}, DNSNames: []string{dom}}, crypto.Signer(ckey))
		if err != nil {
			return err
		}
		if _, _, _, err := a.post(order.Finalize, map[string]string{"csr": b64u(csr)}); err != nil {
			return err
		}
		o, err := a.wait(ourl, 120)
		if err != nil {
			return err
		}
		cu, _ := o["certificate"].(string)
		_, pemb, _, err := a.post(cu, nil)
		if err != nil {
			return err
		}
		if !bytes.Contains(pemb, []byte("BEGIN CERTIFICATE")) {
			return errors.New("Let's Encrypt sent something that isn't a certificate.")
		}
		kd, _ := x509.MarshalECPrivateKey(ckey)
		kp := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kd})
		for _, f := range []struct {
			p string
			b []byte
		}{{awayKeyFile(), kp}, {awayCertFile(), pemb}} {
			if err := os.WriteFile(f.p+".tmp", f.b, 0o600); err != nil {
				return err
			}
			os.Rename(f.p+".tmp", f.p)
		}
		awayMu.Lock()
		away.CertFor = dom
		saveAway()
		awayMu.Unlock()
		return nil
	}()
	awayMu.Lock()
	awayState.Busy = false
	if err != nil {
		awayState.Cert, awayState.CertErr = "error", err.Error()
		awayMu.Unlock()
		return
	}
	awayState.Cert = "ok"
	awayCtxLoad()
	awayStart()
	awayMu.Unlock()
}

func awayCtxLoad() bool { // call with awayMu held
	if away.CertFor == "" || away.CertFor != away.Domain {
		return false
	}
	c, err := tls.LoadX509KeyPair(awayCertFile(), awayKeyFile())
	if err != nil {
		return false
	}
	if leaf, err := x509.ParseCertificate(c.Certificate[0]); err == nil {
		awayState.Until = leaf.NotAfter.Unix()
	}
	awayCert.Store(&c)
	if awayState.Cert != "getting" {
		awayState.Cert = "ok"
	}
	return true
}

func awayStart() bool { // call with awayMu held
	if awaySrv != nil {
		return true
	}
	if !away.On || away.Mode != "domain" || awayCert.Load() == nil {
		return false
	}
	ln, err := net.Listen("tcp", "0.0.0.0:"+strconv.Itoa(away.Port))
	if err != nil {
		awayState.CertErr = fmt.Sprintf("Port %d is in use on this computer. Choose another.", away.Port)
		return false
	}
	awayPort = away.Port
	awaySrv = &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ctx := context.WithValue(context.WithValue(r.Context(), lanKey{}, true), awayKey{}, true)
			awayHandler(w, r.WithContext(ctx))
		}),
		TLSConfig:         &tls.Config{MinVersion: tls.VersionTLS12, GetCertificate: func(*tls.ClientHelloInfo) (*tls.Certificate, error) { return awayCert.Load(), nil }},
		ReadHeaderTimeout: 30 * time.Second,
	}
	go awaySrv.ServeTLS(ln, "", "")
	return true
}

func awayStop() { // call with awayMu held
	if awaySrv != nil {
		s := awaySrv
		go s.Close()
	}
	awaySrv, awayPort = nil, 0
}

// every few seconds while it's on: keep DuckDNS pointed here, and renew the certificate a month early
func awayTick() {
	for {
		awayMu.Lock()
		on := away.On && away.Mode == "domain"
		m := domainRe.FindStringSubmatch(away.Domain)
		tok := away.Token
		ipDue := time.Since(awayState.IPAt) > 5*time.Minute
		gap := 10 * time.Minute
		if awayState.Cert == "error" {
			gap = 6 * time.Hour
		}
		certDue := !awayState.Busy && (awayCert.Load() == nil || awayState.Until-time.Now().Unix() < 30*86400) && time.Since(awayState.Tried) > gap
		if on && m != nil && tok != "" && ipDue {
			awayState.IPAt = time.Now()
		}
		if on && certDue {
			awayState.Tried = time.Now()
		}
		awayMu.Unlock()
		if on && m != nil && tok != "" && ipDue {
			err := duck(m[1], tok, url.Values{"ip": {""}})
			awayMu.Lock()
			if err != nil {
				awayState.IP, awayState.IPErr = "error", err.Error()
			} else {
				awayState.IP, awayState.IPErr = "ok", ""
			}
			awayMu.Unlock()
		}
		if on && certDue {
			getCert()
		}
		time.Sleep(20 * time.Second)
	}
}

func tsIPs() []string {
	out := []string{}
	for _, ip := range lanIPs() {
		if p := net.ParseIP(ip).To4(); p != nil && p[0] == 100 && p[1] >= 64 && p[1] <= 127 {
			out = append(out, ip)
		}
	}
	return out
}

func canBoot() bool {
	return runtime.GOOS == "linux" && (os.Getenv("FLATPAK_ID") != "" || os.Getenv("APPIMAGE") != "" || debPackage())
}

func awayInfo() map[string]any { // call with awayMu held
	ts := tsIPs()
	home := []string{}
	for _, ip := range lanIPs() {
		if !strings.HasPrefix(ip, "100.") || len(ts) == 0 || ip != ts[0] {
			home = append(home, ip)
		}
	}
	out := map[string]any{"on": away.On, "mode": away.Mode, "domain": away.Domain, "port": away.Port, "hasToken": away.Token != "",
		"hasPw": away.Pw != nil, "boot": away.Boot, "ts": ts, "home": home, "cert": awayState.Cert, "certErr": awayState.CertErr,
		"until": awayState.Until, "ip": awayState.IP, "ipErr": awayState.IPErr, "listening": awaySrv != nil,
		"flatpak": os.Getenv("FLATPAK_ID") != "", "canBoot": canBoot()}
	if away.On && away.Mode == "domain" && awaySrv != nil {
		base := "https://" + away.Domain
		if awayPort != 443 {
			base += ":" + strconv.Itoa(awayPort)
		}
		out["url"], out["link"] = base, base+"/pair/"+away.Secret
	}
	if away.On && away.Mode == "tailscale" && len(ts) > 0 {
		phoneMu.Lock()
		if phone.On && lanPort != 0 {
			out["link"] = "http://" + ts[0] + ":" + strconv.Itoa(lanPort) + "/pair/" + phone.Secret
		}
		phoneMu.Unlock()
	}
	return out
}

func awaySet(raw []byte) (int, map[string]any) { // call with awayMu held
	var req struct {
		Op       string `json:"op"`
		On       bool   `json:"on"`
		Mode     string `json:"mode"`
		Domain   string `json:"domain"`
		Token    string `json:"token"`
		Port     any    `json:"port"`
		Password string `json:"password"`
		Boot     *bool  `json:"boot"`
	}
	json.Unmarshal(raw, &req)
	if req.Op == "boot" {
		away.Boot = req.Boot != nil && *req.Boot
		saveAway()
		autostart(away.Boot && away.On)
		return 200, awayInfo()
	}
	if !req.On {
		away.On, away.Secret = false, "" // every device has to pair or sign in again next time
		awayStop()
		saveAway()
		autostart(false)
		return 200, awayInfo()
	}
	if req.Mode != "tailscale" && req.Mode != "domain" {
		return 400, map[string]any{"error": "Choose Tailscale or your own address."}
	}
	if req.Password != "" && len([]rune(req.Password)) < 8 {
		return 400, map[string]any{"error": "The library password needs at least 8 characters."}
	}
	if req.Mode == "domain" {
		dom := strings.TrimRight(strings.ToLower(strings.TrimSpace(req.Domain)), ".")
		dom = regexp.MustCompile(`^https?://`).ReplaceAllString(dom, "")
		dom = strings.SplitN(strings.SplitN(dom, "/", 2)[0], ":", 2)[0]
		if dom != "" && !strings.Contains(dom, ".") {
			dom += ".duckdns.org"
		}
		if !domainRe.MatchString(dom) {
			return 400, map[string]any{"error": "Enter your DuckDNS name, like yourname.duckdns.org."}
		}
		tok := strings.TrimSpace(req.Token)
		if tok != "" && !tokenRe.MatchString(tok) {
			return 400, map[string]any{"error": "That doesn't look like a DuckDNS token. Copy it from the top of duckdns.org."}
		}
		if tok == "" && !(away.Token != "" && dom == away.Domain) {
			return 400, map[string]any{"error": "Paste your DuckDNS token."}
		}
		pt := 8443
		switch v := req.Port.(type) {
		case float64:
			pt = int(v)
		case string:
			if v != "" {
				pt, _ = strconv.Atoi(strings.TrimSpace(v))
			}
		}
		phoneMu.Lock()
		lp := lanPort
		phoneMu.Unlock()
		if !(pt == 443 || (pt > 1024 && pt < 65536)) || pt == port || pt == lp {
			return 400, map[string]any{"error": "Choose a port between 1025 and 65535 (or 443)."}
		}
		if req.Password == "" && away.Pw == nil {
			return 400, map[string]any{"error": "Choose a library password, so you can sign in from anywhere."}
		}
		changed := dom != away.Domain || (tok != "" && tok != away.Token)
		if pt != away.Port || changed {
			awayStop()
		}
		away.Domain, away.Port = dom, pt
		if tok != "" {
			away.Token = tok
		}
		if changed {
			away.CertFor = ""
			awayCert.Store(nil)
			awayState.Cert, awayState.CertErr, awayState.Until, awayState.IP = "", "", 0, ""
			awayState.IPAt, awayState.Tried = time.Time{}, time.Time{}
		}
	} else {
		phoneMu.Lock()
		if !phone.On {
			phone.On = true
			if !lanStart() {
				phone.On = false
				phoneMu.Unlock()
				return 500, map[string]any{"error": "Couldn't open a connection for your devices on this computer."}
			}
			savePhone()
		}
		phoneMu.Unlock()
		awayStop()
	}
	if req.Password != "" {
		if away.Pw != nil && !pinOK(away.Pw, req.Password) {
			away.Secret = "" // a new password signs out every device that used the old one
		}
		away.Pw = pinHash(req.Password)
		signinFails.n, signinFails.until = 0, time.Time{}
	}
	away.On, away.Mode = true, req.Mode
	if away.Secret == "" {
		away.Secret = randToken(24)
	}
	if req.Boot != nil {
		away.Boot = *req.Boot
	}
	saveAway()
	autostart(away.Boot)
	if req.Mode == "domain" {
		if awayCtxLoad() {
			awayStart()
		} else {
			awayState.Tried = time.Time{} // awayTick gets the certificate in the background
		}
	}
	return 200, awayInfo()
}

// start Storytime in the background when you log in (Linux: the Flatpak and the desktop AppImage)
func autostart(on bool) {
	if runtime.GOOS != "linux" {
		return
	}
	home, _ := os.UserHomeDir()
	cfg := os.Getenv("XDG_CONFIG_HOME")
	if cfg == "" || os.Getenv("FLATPAK_ID") != "" { // inside the Flatpak that points at its own folder
		cfg = filepath.Join(home, ".config")
	}
	fp := filepath.Join(cfg, "autostart", "storytime.desktop")
	exec := ""
	if id := os.Getenv("FLATPAK_ID"); id != "" {
		exec = "flatpak run " + id + " --background"
	} else if a := os.Getenv("APPIMAGE"); a != "" {
		exec = `"` + a + `" --background`
		if plainAppImage() { // no window of its own to hide: the server alone
			exec = `"` + a + `" --no-window`
		}
	} else if debPackage() {
		exec = "storytime --no-window"
	}
	if !on || exec == "" {
		os.Remove(fp)
		return
	}
	os.MkdirAll(filepath.Dir(fp), 0o755)
	os.WriteFile(fp, []byte("[Desktop Entry]\nType=Application\nName=Storytime\nComment=Keeps your library reachable away from home\nExec="+exec+"\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n"), 0o644)
}

func signText(r *http.Request, i int) string {
	for _, part := range strings.Split(strings.ToLower(r.Header.Get("Accept-Language")), ",") {
		part = strings.TrimSpace(part)
		if len(part) >= 2 {
			if t, ok := signinText[part[:2]]; ok {
				return t[i]
			}
		}
	}
	return signinText["en"][i]
}

func signinPage(r *http.Request, msg string) []byte {
	m := ""
	if msg != "" {
		m = `<p role="alert" style="margin:0;color:#a3202a">` + html.EscapeString(msg) + `</p>`
	}
	return []byte(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Storytime</title>` +
		`<link rel="icon" href="/icon.png"><body style="font:17px system-ui;margin:0;min-height:100vh;display:grid;place-items:center;background:#f6efe6;color:#2a1d14">` +
		`<form method="post" action="/signin" style="display:grid;gap:12px;padding:28px;max-width:22em;width:88vw;background:#fff;border-radius:16px;box-shadow:0 6px 30px #0002">` +
		`<h1 style="margin:0;font:700 28px Georgia,serif">Storytime</h1><p style="margin:0;color:#6b5a4c">` + html.EscapeString(signText(r, 4)) + `</p>` +
		`<label for="pw" style="font-weight:600">` + html.EscapeString(signText(r, 0)) + `</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus ` +
		`style="font:inherit;padding:10px 12px;border:1px solid #c9b8a6;border-radius:10px">` + m +
		`<button style="font:inherit;font-weight:600;padding:10px;border:0;border-radius:10px;background:#7b2335;color:#fff">` + html.EscapeString(signText(r, 1)) + `</button></form></body>`)
}

func awayHost(r *http.Request) bool {
	awayMu.Lock()
	defer awayMu.Unlock()
	h := strings.ToLower(r.Host)
	return away.Domain != "" && (h == away.Domain+":"+strconv.Itoa(awayPort) || (awayPort == 443 && h == away.Domain))
}

func awaySecret() string {
	awayMu.Lock()
	defer awayMu.Unlock()
	if away.On && away.Mode == "domain" {
		return away.Secret
	}
	return ""
}

func awayAuthed(r *http.Request) bool {
	s := awaySecret()
	c, err := r.Cookie("sta_" + strconv.Itoa(awayPortNow()))
	return s != "" && err == nil && subtle.ConstantTimeCompare([]byte(c.Value), []byte(s)) == 1
}

func awayHandler(w http.ResponseWriter, r *http.Request) {
	if !awayHost(r) {
		send(w, 403, "text/plain", nil)
		return
	}
	p := r.URL.Path
	if p == "/signin" && r.Method == "POST" {
		r.ParseForm()
		pw := r.PostForm.Get("password")
		now := time.Now()
		awayMu.Lock()
		if signinFails.until.After(now) {
			awayMu.Unlock()
			send(w, 429, "text/html; charset=utf-8", signinPage(r, signText(r, 3)))
			return
		}
		ok := away.Pw != nil && away.On && away.Mode == "domain" && pinOK(away.Pw, pw)
		sec := away.Secret
		if !ok {
			if now.Sub(signinFails.first) > 10*time.Minute {
				signinFails.n, signinFails.first = 0, now
			}
			signinFails.n++
			if signinFails.n >= 5 {
				wait := 60 * time.Second
				for i := 5; i < signinFails.n && wait < time.Hour; i++ {
					wait *= 2
				}
				signinFails.until = now.Add(min(wait, time.Hour))
			}
			awayMu.Unlock()
			time.Sleep(time.Second)
			send(w, 403, "text/html; charset=utf-8", signinPage(r, signText(r, 2)))
			return
		}
		signinFails.n, signinFails.until = 0, time.Time{}
		awayMu.Unlock()
		http.SetCookie(w, &http.Cookie{Name: "sta_" + strconv.Itoa(awayPortNow()), Value: sec, Path: "/", MaxAge: 34560000, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: true})
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	if r.Method == "GET" && (p == "/signin" || ((p == "/" || p == "/index.html") && !awayAuthed(r))) {
		w.Header().Set("X-Frame-Options", "DENY")
		send(w, 200, "text/html; charset=utf-8", signinPage(r, ""))
		return
	}
	packedHandler(w, r)
}

var signinText = map[string][5]string{
	"en": {"Library password", "Sign in", "That password isn’t right.", "Too many tries. Wait a minute, then try again.", "Open your Storytime library from anywhere."},
	"es": {"Contraseña de la biblioteca", "Entrar", "Esa contraseña no es correcta.", "Demasiados intentos. Espera un minuto y vuelve a intentarlo.", "Abre tu biblioteca de Storytime desde cualquier lugar."},
	"ru": {"Пароль библиотеки", "Войти", "Неверный пароль.", "Слишком много попыток. Подождите минуту и попробуйте снова.", "Откройте свою библиотеку Storytime откуда угодно."},
	"fr": {"Mot de passe de la bibliothèque", "Se connecter", "Ce mot de passe n’est pas le bon.", "Trop d’essais. Attendez une minute, puis réessayez.", "Ouvrez votre bibliothèque Storytime de n’importe où."},
	"de": {"Bibliothekspasswort", "Anmelden", "Das Passwort stimmt nicht.", "Zu viele Versuche. Warte eine Minute und versuche es dann erneut.", "Öffne deine Storytime-Bibliothek von überall."},
	"pt": {"Senha da biblioteca", "Entrar", "Essa senha não está certa.", "Tentativas demais. Espere um minuto e tente de novo.", "Abra sua biblioteca do Storytime de qualquer lugar."},
	"it": {"Password della libreria", "Accedi", "La password non è corretta.", "Troppi tentativi. Aspetta un minuto e riprova.", "Apri la tua libreria Storytime da qualsiasi luogo."},
	"ja": {"ライブラリのパスワード", "ログイン", "パスワードが違います。", "試行回数が多すぎます。1分待ってからもう一度お試しください。", "どこからでも Storytime のライブラリを開けます。"},
	"zh": {"书库密码", "登录", "密码不正确。", "尝试次数过多。请等一分钟后再试。", "随时随地打开你的 Storytime 书库。"},
	"ko": {"서재 비밀번호", "로그인", "비밀번호가 맞지 않아요.", "시도가 너무 많아요. 1분 뒤에 다시 해 보세요.", "어디서든 Storytime 서재를 열어요."},
	"pl": {"Hasło biblioteki", "Zaloguj się", "To hasło jest nieprawidłowe.", "Zbyt wiele prób. Odczekaj minutę i spróbuj ponownie.", "Otwieraj swoją bibliotekę Storytime z dowolnego miejsca."},
	"nl": {"Bibliotheekwachtwoord", "Inloggen", "Dat wachtwoord klopt niet.", "Te veel pogingen. Wacht een minuut en probeer het opnieuw.", "Open je Storytime-bibliotheek waar je ook bent."},
}
