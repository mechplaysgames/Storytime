"""Tests for the Linux app's local server. Run with: python3 -m unittest discover tests"""
import http.client, json, os, shutil, socket, subprocess, sys, tempfile, time, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER = os.path.join(ROOT, "linux", "AppDir", "usr", "share", "storytime", "server.py")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home = tempfile.mkdtemp()
        # an existing library under the app's original name should move across
        old = os.path.join(cls.home, "home-library")
        os.makedirs(os.path.join(old, "blobs"))
        with open(os.path.join(old, "db.json"), "w") as f:
            json.dump({"books/x": {"title": "Kept"}}, f)
        cls.port = free_port()
        env = dict(os.environ, XDG_DATA_HOME=cls.home, STORYTIME_PORT=str(cls.port))
        cls.proc = subprocess.Popen([sys.executable, SERVER, "--no-window"], env=env,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                socket.create_connection(("127.0.0.1", cls.port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        cls.data = os.path.join(cls.home, "storytime")
        with open(os.path.join(cls.data, "token")) as f:
            cls.token = f.read().strip()
        cls.cookie = "st_%d=%s" % (cls.port, cls.token)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(5)
        shutil.rmtree(cls.home, ignore_errors=True)

    def get(self, path, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("GET", path, headers=headers or {})
        r = c.getresponse()
        body = r.read()
        c.close()
        return r, body

    def test_old_folder_moved(self):
        self.assertFalse(os.path.exists(os.path.join(self.home, "home-library")))
        self.assertTrue(os.path.exists(os.path.join(self.data, "db.json")))

    def test_page_needs_the_token(self):
        r, _ = self.get("/")
        self.assertEqual(r.status, 403)
        r, _ = self.get("/?t=" + self.token)
        self.assertEqual(r.status, 302)
        self.assertIn(self.cookie, r.getheader("Set-Cookie"))
        r, _ = self.get("/?t=wrong")
        self.assertIsNone(r.getheader("Set-Cookie"))

    def test_api_needs_cookie_and_header(self):
        self.assertEqual(self.get("/api/db")[0].status, 403)
        self.assertEqual(self.get("/api/db", {"Cookie": self.cookie})[0].status, 403)
        self.assertEqual(self.get("/api/db", {"X-Storytime": "1"})[0].status, 403)
        r, body = self.get("/api/db", {"Cookie": self.cookie, "X-Storytime": "1"})
        self.assertEqual(r.status, 200)
        self.assertEqual(json.loads(body)["books/x"]["title"], "Kept")

    def test_other_hosts_refused(self):
        r, _ = self.get("/api/db", {"Cookie": self.cookie, "X-Storytime": "1", "Host": "evil.example"})
        self.assertEqual(r.status, 403)

    def test_font_paths_stay_in_the_fonts_folder(self):
        for p in ("/fonts/../server.py", "/fonts/server.py", "/fonts/%2e%2e/server.py", "/fonts/missing.woff2"):
            self.assertIn(self.get(p)[0].status, (403, 404), p)


if __name__ == "__main__":
    unittest.main()
