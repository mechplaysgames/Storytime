"""Your library away from home: a real certificate from a test Let's Encrypt (Pebble), a stand-in for DuckDNS,
then signing in over HTTPS. Needs Pebble: PEBBLE=/path/to/pebble PEBBLE_CHALL=/path/to/pebble-challtestsrv
(tools/fetch_pebble.py downloads both). STORYTIME_TEST_SERVER=/path/to/go-binary tests the Go server.
Run with: python3 -m unittest tests.test_away"""
import http.client, http.server, json, os, shutil, socket, ssl, subprocess, sys, tempfile, threading, time, unittest, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER = os.path.join(ROOT, "linux", "AppDir", "usr", "share", "storytime", "server.py")
PEBBLE, CHALL = os.environ.get("PEBBLE"), os.environ.get("PEBBLE_CHALL")
DOMAIN = "myhome.duckdns.org"
TOKEN = "a1b2c3d4-e5f6-a7b8-c9d0-e1f2a3b4c5d6"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_port(port, secs=10):
    end = time.time() + secs
    while time.time() < end:
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
            return True
        except OSError:
            time.sleep(0.1)
    return False


@unittest.skipUnless(PEBBLE and CHALL, "Pebble isn't here (set PEBBLE and PEBBLE_CHALL)")
class AwayTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        t = cls.tmp
        cls.procs = []
        # Pebble's own HTTPS certificate, and the stand-in DNS it asks
        subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "2",
                        "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                        "-keyout", os.path.join(t, "pk.pem"), "-out", os.path.join(t, "pc.pem")], check=True, capture_output=True)
        cls.mgmt, dns, cls.acme, cls.pmgmt = free_port(), free_port(), free_port(), free_port()
        cls.procs.append(subprocess.Popen([CHALL, "-management", ":%d" % cls.mgmt, "-dns01", ":%d" % dns, "-http01", "", "-https01", "",
                                           "-tlsalpn01", "", "-doh", ""], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        with open(os.path.join(t, "pebble.json"), "w") as f:
            json.dump({"pebble": {"listenAddress": "127.0.0.1:%d" % cls.acme, "managementListenAddress": "127.0.0.1:%d" % cls.pmgmt,
                                  "certificate": os.path.join(t, "pc.pem"), "privateKey": os.path.join(t, "pk.pem"),
                                  "httpPort": free_port(), "tlsPort": free_port(), "ocspResponderURL": "", "externalAccountBindingRequired": False}}, f)
        cls.procs.append(subprocess.Popen([PEBBLE, "-config", os.path.join(t, "pebble.json"), "-dnsserver", "127.0.0.1:%d" % dns],
                                          env=dict(os.environ, PEBBLE_VA_NOSLEEP="1", PEBBLE_WFE_NONCEREJECT="0"),
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        assert wait_port(cls.mgmt) and wait_port(cls.acme) and wait_port(cls.pmgmt)
        # DuckDNS, played by a little server that puts the TXT record into the stand-in DNS
        cls.duck_calls = []
        mgmt = cls.mgmt

        class Duck(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query, keep_blank_values=True)
                cls.duck_calls.append(q)
                ok = q.get("token") == [TOKEN] and q.get("domains") == ["myhome"]
                if ok and "txt" in q:
                    host = "_acme-challenge.%s." % DOMAIN
                    path, body = ("/clear-txt", {"host": host}) if "clear" in q else ("/set-txt", {"host": host, "value": q["txt"][0]})
                    urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:%d%s" % (mgmt, path), data=json.dumps(body).encode()))
                b = b"OK" if ok else b"KO"
                self.send_response(200)
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)
        cls.duck = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Duck)
        threading.Thread(target=cls.duck.serve_forever, daemon=True).start()
        # Storytime
        cls.home = os.path.join(t, "home")
        os.makedirs(cls.home)
        cls.port = free_port()
        env = dict(os.environ, XDG_DATA_HOME=cls.home, HOME=cls.home, STORYTIME_PORT=str(cls.port),
                   STORYTIME_ACME_DIR="https://127.0.0.1:%d/dir" % cls.acme, STORYTIME_ACME_CA=os.path.join(t, "pc.pem"),
                   STORYTIME_DUCKDNS_BASE="http://127.0.0.1:%d" % cls.duck.server_address[1], STORYTIME_DNS_WAIT="0")
        exe = os.environ.get("STORYTIME_TEST_SERVER")
        # the Linux server in a folder of its own, with a page to send (the real one is only built for releases)
        app = os.path.join(t, "app")
        os.makedirs(app)
        src = os.path.dirname(SERVER)
        for f in ("server.py", "shim.js", "icon.png"):
            shutil.copy(os.path.join(src, f), app)
        with open(os.path.join(app, "index.html"), "w") as f:
            f.write('<!doctype html><title>Storytime</title><script src="/shim.js"></script>')
        cmd = [exe, "--no-window"] if exe else [sys.executable, os.path.join(app, "server.py"), "--no-window"]
        cls.procs.append(subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        assert wait_port(cls.port)
        with open(os.path.join(cls.home, "storytime", "token")) as f:
            cls.dev = "st_%d=%s" % (cls.port, f.read().strip())

    @classmethod
    def tearDownClass(cls):
        for p in cls.procs:
            p.terminate()
            p.wait(5)
        cls.duck.shutdown()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def api(self, method, path, body=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request(method, path, body=json.dumps(body) if body is not None else None, headers={"Cookie": self.dev, "X-Storytime": "1", "Content-Type": "application/json"})
        r = c.getresponse()
        j = json.loads(r.read() or b"{}")
        c.close()
        return r.status, j

    def away(self, method, path, port, body=None, headers=None, host=None):
        """A request to the away address, checking its certificate against the test Let's Encrypt."""
        ctx = ssl.create_default_context(cadata=self.root)
        c = http.client.HTTPSConnection("127.0.0.1", port, timeout=10, context=ctx)
        c.sock = ctx.wrap_socket(socket.create_connection(("127.0.0.1", port), timeout=10), server_hostname=DOMAIN)
        c.request(method, path, body=body, headers={"Host": host or "%s:%d" % (DOMAIN, port), **(headers or {})})
        r = c.getresponse()
        b = r.read()
        c.close()
        return r, b

    def test_away(self):
        st, j = self.api("GET", "/api/away")
        self.assertEqual((st, j["on"]), (200, False))
        # the checks on what's typed
        self.assertEqual(self.api("POST", "/api/away", {"on": True, "mode": "domain", "domain": "example.com", "token": TOKEN, "password": "long enough"})[0], 400)
        self.assertEqual(self.api("POST", "/api/away", {"on": True, "mode": "domain", "domain": "myhome", "token": TOKEN, "password": "short"})[0], 400)
        self.assertEqual(self.api("POST", "/api/away", {"on": True, "mode": "domain", "domain": "myhome", "token": "nope", "password": "long enough"})[0], 400)
        port = free_port()
        st, j = self.api("POST", "/api/away", {"on": True, "mode": "domain", "domain": "https://MyHome.duckdns.org/", "token": TOKEN,
                                               "password": "correct horse", "port": port})
        self.assertEqual((st, j["domain"], j["port"]), (200, DOMAIN, port), j)
        self.assertNotIn(TOKEN, json.dumps(j))
        for _ in range(120):
            st, j = self.api("GET", "/api/away")
            if j["listening"] or j["cert"] == "error":
                break
            time.sleep(0.5)
        self.assertTrue(j["listening"], j)
        self.assertEqual(j["url"], "https://%s:%d" % (DOMAIN, port))
        self.assertGreater(j["until"], time.time() + 86400)
        self.assertTrue(any("ip" in q for q in self.duck_calls), "keeps DuckDNS pointed at home")
        self.assertTrue(any("clear" in q for q in self.duck_calls), "takes the TXT record down again")
        self.assertNotIn(TOKEN, open(os.path.join(self.home, "storytime", "db.json")).read() if os.path.exists(os.path.join(self.home, "storytime", "db.json")) else "")
        mode = os.stat(os.path.join(self.home, "storytime", "away.json")).st_mode & 0o777
        self.assertEqual(mode, 0o600)
        self.root = urllib.request.urlopen("https://127.0.0.1:%d/roots/0" % self.pmgmt, context=ssl._create_unverified_context()).read().decode()
        # a stranger sees only the sign-in page; the library's API stays shut
        r, b = self.away("GET", "/", port)
        self.assertEqual(r.status, 200)
        self.assertIn(b'name="password"', b)
        r, _ = self.away("GET", "/api/db", port, headers={"X-Storytime": "1"})
        self.assertEqual(r.status, 403)
        r, _ = self.away("GET", "/", port, host="evil.example")
        self.assertEqual(r.status, 403)
        # the wrong password, then the right one
        r, b = self.away("POST", "/signin", port, body="password=guess", headers={"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(r.status, 403)
        r, _ = self.away("POST", "/signin", port, body="password=correct+horse", headers={"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(r.status, 303)
        cookie = r.getheader("Set-Cookie")
        self.assertIn("Secure", cookie)
        cookie = cookie.split(";")[0]
        r, b = self.away("GET", "/", port, headers={"Cookie": cookie})
        self.assertEqual(r.status, 200)
        self.assertIn(b"shim.js", b)
        r, b = self.away("GET", "/api/db", port, headers={"Cookie": cookie, "X-Storytime": "1"})
        self.assertEqual(r.status, 200)
        r, _ = self.away("GET", "/api/library", port, headers={"Cookie": cookie, "X-Storytime": "1"})
        self.assertEqual(r.status, 403)   # the computer's settings stay on the computer
        r, _ = self.away("GET", "/api/away", port, headers={"Cookie": cookie, "X-Storytime": "1"})
        self.assertEqual(r.status, 403)
        # the pairing link works too
        sec = json.load(open(os.path.join(self.home, "storytime", "away.json")))["secret"]
        r, _ = self.away("GET", "/pair/" + sec, port)
        self.assertEqual(r.status, 302)
        # saving the same password keeps devices signed in; a new one signs them all out
        save = {"on": True, "mode": "domain", "domain": DOMAIN, "port": port}
        self.assertEqual(self.api("POST", "/api/away", dict(save, password="correct horse"))[0], 200)
        r, _ = self.away("GET", "/api/db", port, headers={"Cookie": cookie, "X-Storytime": "1"})
        self.assertEqual(r.status, 200)
        self.assertEqual(self.api("POST", "/api/away", dict(save, password="battery staple"))[0], 200)
        r, _ = self.away("GET", "/api/db", port, headers={"Cookie": cookie, "X-Storytime": "1"})
        self.assertEqual(r.status, 403)
        r, _ = self.away("POST", "/signin", port, body="password=correct+horse", headers={"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(r.status, 403)
        r, _ = self.away("POST", "/signin", port, body="password=battery+staple", headers={"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(r.status, 303)
        cookie = r.getheader("Set-Cookie").split(";")[0]
        # repeated wrong passwords pause signing in, even with the right one
        for _ in range(5):
            self.away("POST", "/signin", port, body="password=nope", headers={"Content-Type": "application/x-www-form-urlencoded"})
        r, _ = self.away("POST", "/signin", port, body="password=battery+staple", headers={"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(r.status, 429)
        # turning it off closes the door, and every device has to sign in again next time
        st, j = self.api("POST", "/api/away", {"on": False})
        self.assertEqual((st, j["on"]), (200, False))
        time.sleep(0.5)
        with self.assertRaises(OSError):
            self.away("GET", "/", port, headers={"Cookie": cookie})


if __name__ == "__main__":
    unittest.main()
