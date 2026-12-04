"""Comic databases through the library server: the key and password stay on the server, only allowed
questions go out, and answers are kept for an hour. Comic Vine and Metron are played by a stand-in.
Run with: python3 -m unittest tests.test_comicdb   (STORYTIME_TEST_SERVER=/path/to/go-binary to test the Go server)"""
import base64, http.client, http.server, json, os, shutil, socket, subprocess, sys, tempfile, threading, time, unittest, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER = os.path.join(ROOT, "linux", "AppDir", "usr", "share", "storytime", "server.py")
KEY = "0123456789abcdef0123456789abcdef01234567"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def png(w, h, seed):
    """A noisy picture, so it isn't tiny once compressed."""
    import random, struct, zlib
    rnd = random.Random(seed)
    raw = b"".join(b"\x00" + bytes(rnd.randrange(256) for _ in range(w * 3)) for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


class Fake(http.server.BaseHTTPRequestHandler):
    """Comic Vine at /cv/, Metron at /metron/: a few answers, and a record of what was asked."""
    seen = []

    def log_message(self, *a):
        pass

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        Fake.seen.append((u.path, q, self.headers.get("Authorization")))
        if u.path.startswith("/cv/"):
            if q.get("api_key") != KEY:
                return self.out(200, {"status_code": 100, "error": "Invalid API Key", "results": []})
            if u.path == "/cv/search/":
                return self.out(200, {"status_code": 1, "results": [{"id": 43314, "name": "Saga", "start_year": "2012", "publisher": {"name": "Image"}}]})
            if u.path == "/cv/issues/":
                return self.out(200, {"status_code": 1, "results": [{"id": 316, "name": "Chapter One", "issue_number": "1", "cover_date": "2012-03-01",
                                                                      "image": {"super_url": "http://%s/img/c.png" % self.headers.get("Host"), "thumb_url": "http://%s/img/c.png" % self.headers.get("Host")}, "volume": {"name": "Saga"}}]})
            if u.path == "/cv/issue/4000-316/":
                return self.out(200, {"status_code": 1, "results": {"person_credits": [{"name": "Brian K. Vaughan", "role": "writer"}, {"name": "Fiona Staples", "role": "artist, cover"}]}})
            return self.out(404, {})
        if u.path == "/img/c.png":
            b = png(200, 300, 7)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            return self.wfile.write(b)
        if u.path.startswith("/metron/"):
            want = "Basic " + base64.b64encode(b"reader:pa ss:word").decode()
            if self.headers.get("Authorization") != want:
                return self.out(401, {"detail": "no"})
            if u.path == "/metron/series/":
                return self.out(200, {"count": 1, "results": [{"id": 3, "series": "Saga (2012)"}]})
            if u.path == "/metron/issue/9/":
                return self.out(200, {"id": 9, "publisher": {"name": "Image"}, "series": {"name": "Saga", "genres": [{"name": "Science Fiction"}]}, "number": "1",
                                      "name": ["Chapter One"], "desc": "<p>The first issue.</p>", "page_count": 44, "cover_date": "2012-03-01",
                                      "image": "http://%s/img/c.png" % self.headers.get("Host"),
                                      "credits": [{"creator": "Brian K. Vaughan", "role": [{"name": "Writer"}]}, {"creator": "Fiona Staples", "role": [{"name": "Artist"}]}]})
            if u.path == "/metron/issue/":
                return self.out(200, {"count": 1, "results": [{"id": 9, "series": {"name": "Saga", "year_began": 2012}, "number": "1", "issue": "Saga (2012) #1", "cover_date": "2012-03-01"}]})
            return self.out(404, {})
        self.out(404, {})

    def out(self, code, j):
        b = json.dumps(j).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)


class ComicDBTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fake = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=cls.fake.serve_forever, daemon=True).start()
        base = "http://127.0.0.1:%d" % cls.fake.server_address[1]
        cls.home = tempfile.mkdtemp()
        cls.port = free_port()
        env = dict(os.environ, XDG_DATA_HOME=cls.home, HOME=cls.home, STORYTIME_PORT=str(cls.port),
                   STORYTIME_CV_BASE=base + "/cv/", STORYTIME_METRON_BASE=base + "/metron/")
        exe = os.environ.get("STORYTIME_TEST_SERVER")
        cmd = [exe, "--no-window"] if exe else [sys.executable, SERVER, "--no-window"]
        cls.proc = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(80):
            try:
                socket.create_connection(("127.0.0.1", cls.port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        with open(os.path.join(cls.home, "storytime", "token")) as f:
            cls.dev = "st_%d=%s" % (cls.port, f.read().strip())

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(5)
        cls.fake.shutdown()
        shutil.rmtree(cls.home, ignore_errors=True)

    def call(self, method, path, body=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        c.request(method, path, body=json.dumps(body) if body is not None else None,
                  headers={"Cookie": self.dev, "X-Storytime": "1", "Content-Type": "application/json"})
        r = c.getresponse()
        raw = r.read()
        c.close()
        try:
            return r.status, json.loads(raw)
        except ValueError:
            return r.status, raw

    def test_comicdb(self):
        st, j = self.call("GET", "/api/comicdb")
        self.assertEqual((st, j["cv"], j["metron"]), (200, False, False))
        self.assertEqual(self.call("GET", "/api/comicdb/get?src=cv&path=search/&query=Saga")[0], 409)   # not set up yet
        self.assertEqual(self.call("POST", "/api/comicdb", {"cv": "not a key!"})[0], 400)
        st, j = self.call("POST", "/api/comicdb", {"cv": KEY, "metronUser": "reader", "metronPass": "pa ss:word"})
        self.assertEqual((st, j["cv"], j["metron"], j["metronUser"]), (200, True, True, "reader"))
        self.assertNotIn(KEY, json.dumps(j))
        self.assertNotIn("pa ss", json.dumps(j))
        mode = os.stat(os.path.join(self.home, "storytime", "comicdb.json")).st_mode & 0o777
        self.assertEqual(mode, 0o600)

        # Comic Vine: the key is added by the server, and the answer comes back as it is
        st, j = self.call("GET", "/api/comicdb/get?src=cv&path=search/&query=Saga&resources=volume&api_key=evil&format=xml")
        self.assertEqual((st, j["results"][0]["name"]), (200, "Saga"))
        path, q, _ = Fake.seen[-1]
        self.assertEqual((path, q["api_key"], q["format"], q["query"]), ("/cv/search/", KEY, "json", "Saga"))
        st, j = self.call("GET", "/api/comicdb/get?src=cv&path=issue/4000-316/&field_list=person_credits")
        self.assertEqual(j["results"]["person_credits"][0]["name"], "Brian K. Vaughan")
        # the same question again is answered from memory
        n = len(Fake.seen)
        self.call("GET", "/api/comicdb/get?src=cv&path=search/&query=Saga&resources=issue")
        self.call("GET", "/api/comicdb/get?src=cv&path=search/&query=Saga&resources=issue")
        self.assertEqual(len(Fake.seen), n + 1)
        # only the questions the app needs go out
        for bad in ("characters/", "../../etc/passwd", "issue/4000-1/../../x/", "search"):
            self.assertEqual(self.call("GET", "/api/comicdb/get?src=cv&path=" + urllib.parse.quote(bad))[0], 400, bad)
        self.assertEqual(self.call("GET", "/api/comicdb/get?src=other&path=search/")[0], 400)

        # Metron: signs in with the account; a wrong password comes back as 401
        st, j = self.call("GET", "/api/comicdb/get?src=metron&path=issue/&series_name=Saga&number=1")
        self.assertEqual((st, j["results"][0]["issue"]), (200, "Saga (2012) #1"))
        self.assertTrue(Fake.seen[-1][2].startswith("Basic "))
        self.assertEqual(self.call("GET", "/api/comicdb/get?src=metron&path=users/")[0], 400)
        self.call("POST", "/api/comicdb", {"metronUser": "reader", "metronPass": "wrong"})
        self.assertEqual(self.call("GET", "/api/comicdb/get?src=metron&path=issue/&series_name=Saga&number=2")[0], 401)

        # removing them
        st, j = self.call("POST", "/api/comicdb", {"cv": "", "metronUser": ""})
        self.assertEqual((j["cv"], j["metron"]), (False, False))
        self.assertEqual(self.call("GET", "/api/comicdb/get?src=metron&path=issue/")[0], 409)


if __name__ == "__main__":
    unittest.main()
