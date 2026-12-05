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

    def test_large_book_file(self):
        # comics and PDFs are much bigger than ebooks: over the old 25 MB limit, back byte for byte
        big = b"0123456789abcdef" * (30 * 1024 * 1024 // 16)
        h = {"Cookie": self.cookie, "X-Storytime": "1", "Content-Type": "application/octet-stream"}
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        c.request("POST", "/_blob", body=big, headers=h)
        r = c.getresponse()
        out = json.loads(r.read())
        c.close()
        self.assertEqual(r.status, 200)
        r, body = self.get("/_blob/" + out["id"], {"Cookie": self.cookie})
        self.assertEqual(r.status, 200)
        self.assertEqual(len(body), len(big))
        self.assertTrue(body == big)
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", "/_blob", body=b"", headers=h)
        self.assertEqual(c.getresponse().status, 400)
        c.close()

    def test_book_files_play_from_the_middle(self):
        # an audiobook seeks with byte ranges
        h = {"Cookie": self.cookie, "X-Storytime": "1", "Content-Type": "audio/mpeg"}
        data = bytes(range(256)) * 40000
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        c.request("POST", "/_blob", body=data, headers=h)
        bid = json.loads(c.getresponse().read())["id"]
        c.close()
        r, body = self.get("/_blob/" + bid, {"Cookie": self.cookie, "Range": "bytes=1000-1999"})
        self.assertEqual(r.status, 206)
        self.assertEqual(r.getheader("Content-Range"), "bytes 1000-1999/%d" % len(data))
        self.assertEqual(body, data[1000:2000])
        r, body = self.get("/_blob/" + bid, {"Cookie": self.cookie, "Range": "bytes=-10"})
        self.assertEqual(body, data[-10:])
        r, body = self.get("/_blob/" + bid, {"Cookie": self.cookie, "Range": "bytes=%d-" % len(data)})
        self.assertEqual(r.status, 416)

    def test_stored_files_never_run_as_pages(self):
        h = {"Cookie": self.cookie, "X-Storytime": "1", "Content-Type": "text/html"}
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("POST", "/_blob", body=b"<script>alert(1)</script>", headers=h)
        bid = json.loads(c.getresponse().read())["id"]
        c.close()
        r, _ = self.get("/_blob/" + bid, {"Cookie": self.cookie})
        self.assertEqual(r.getheader("Content-Type"), "application/octet-stream")
        self.assertEqual(r.getheader("X-Content-Type-Options"), "nosniff")

    def api(self, method, path, body=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request(method, path, body=json.dumps(body) if body is not None else None,
                  headers={"Cookie": self.cookie, "X-Storytime": "1", "Content-Type": "application/json"})
        r = c.getresponse()
        out = r.read()
        c.close()
        return r.status, out

    def test_live_changes(self):
        """An open page asks what changed since it last looked, and gets just those entries, not its own."""
        def post(page, ops):
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
            c.request("POST", "/api/db", body=json.dumps(ops), headers={"Cookie": self.cookie, "X-Storytime": "1",
                      "Content-Type": "application/json", "X-Storytime-Page": page})
            r = c.getresponse(); r.read(); c.close()
            self.assertEqual(r.status, 200)
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", "/api/db", headers={"Cookie": self.cookie, "X-Storytime": "1"})
        r = c.getresponse(); r.read(); c.close()
        start = int(r.getheader("X-Storytime-Rev"))
        post("phone", [{"op": "set", "path": "books/live1", "data": {"title": "Live one"}}])
        post("laptop", [{"op": "set", "path": "books/live2", "data": {"title": "Live two"}},
                        {"op": "delete", "path": "books/live-gone"}])
        code, out = self.api("GET", "/api/changes?since=%d&page=phone" % start)
        j = json.loads(out)
        self.assertEqual(code, 200)
        self.assertEqual(j["rev"], start + 2)
        self.assertEqual(j["docs"], {"books/live2": {"title": "Live two"}, "books/live-gone": None})   # not the phone's own
        j = json.loads(self.api("GET", "/api/changes?since=%d&page=laptop" % start)[1])
        self.assertEqual(j["docs"], {"books/live1": {"title": "Live one"}})
        j = json.loads(self.api("GET", "/api/changes?since=%d&page=phone" % (start + 2))[1])
        self.assertEqual(j, {"rev": start + 2})                       # nothing new
        self.assertTrue(json.loads(self.api("GET", "/api/changes?since=-1&page=x")[1]).get("reset"))   # too far back: all of it
        # something bigger than an edit (here, a restored backup or another computer's copy): all of it
        code, _ = self.api("POST", "/api/backups", {"keep": 7})
        j = json.loads(self.api("GET", "/api/changes?since=%d&page=phone" % (start + 2))[1])
        if j["rev"] > start + 2:
            self.assertTrue(j.get("reset"))

    def test_inbox_folder(self):
        box = tempfile.mkdtemp()
        try:
            code, out = self.api("POST", "/api/inbox", {"path": box})
            self.assertEqual(code, 200)
            self.assertTrue(json.loads(out)["on"])
            old = time.time() - 60
            for n in ("A Book.epub", "notes.docx", ".hidden.pdf", "new.pdf"):
                with open(os.path.join(box, n), "wb") as f:
                    f.write(b"book")
                if n != "new.pdf":
                    os.utime(os.path.join(box, n), (old, old))
            code, out = self.api("GET", "/api/inbox")
            self.assertEqual([f["name"] for f in json.loads(out)["files"]], ["A Book.epub"])
            code, body = self.api("GET", "/api/inbox/file?name=A%20Book.epub")
            self.assertEqual((code, body), (200, b"book"))
            self.assertEqual(self.api("GET", "/api/inbox/file?name=..%2Fx.epub")[0], 404)
            self.assertEqual(self.api("POST", "/api/inbox/done", {"name": "A Book.epub"})[0], 200)
            self.assertTrue(os.path.exists(os.path.join(box, "Added to Storytime", "A Book.epub")))
            self.assertEqual(self.api("POST", "/api/inbox/done", {"name": "../../db.json"})[0], 400)
            code, out = self.api("POST", "/api/inbox", {"mode": "off"})
            self.assertFalse(json.loads(out)["on"])
        finally:
            shutil.rmtree(box, ignore_errors=True)

    def test_pdf_viewer_files_are_javascript(self):
        fonts = os.path.join(os.path.dirname(SERVER), "fonts")
        made = not os.path.isdir(fonts)
        os.makedirs(fonts, exist_ok=True)
        with open(os.path.join(fonts, "pdf-min.mjs"), "w") as f:
            f.write("export const x=1;")
        try:
            r, body = self.get("/fonts/pdf-min.mjs")
            self.assertEqual(r.status, 200)
            self.assertTrue(r.getheader("Content-Type").startswith("text/javascript"))
        finally:
            os.remove(os.path.join(fonts, "pdf-min.mjs"))
            if made:
                os.rmdir(fonts)

    def test_dictionary_is_served_as_is(self):
        import gzip
        fonts = os.path.join(os.path.dirname(SERVER), "fonts")
        made = not os.path.isdir(fonts)
        os.makedirs(fonts, exist_ok=True)
        data = gzip.compress(b'{"w":{}}')
        with open(os.path.join(fonts, "dict-en.gz"), "wb") as f:
            f.write(data)
        try:
            r, body = self.get("/fonts/dict-en.gz")
            self.assertEqual(r.status, 200)
            self.assertEqual(r.getheader("Content-Type"), "application/gzip")
            self.assertIsNone(r.getheader("Content-Encoding"))  # the page unzips it itself
            self.assertEqual(body, data)
        finally:
            os.remove(os.path.join(fonts, "dict-en.gz"))
            if made:
                os.rmdir(fonts)

    def test_font_paths_stay_in_the_fonts_folder(self):
        for p in ("/fonts/../server.py", "/fonts/server.py", "/fonts/%2e%2e/server.py", "/fonts/missing.woff2"):
            self.assertIn(self.get(p)[0].status, (403, 404), p)


if __name__ == "__main__":
    unittest.main()


class LibraryFolderTest(unittest.TestCase):
    """The library can live in a shared (synced) folder; changes made there by another computer are picked up."""
    @classmethod
    def setUpClass(cls):
        cls.home = tempfile.mkdtemp()
        cls.sync = tempfile.mkdtemp()
        cls.port = free_port()
        env = dict(os.environ, XDG_DATA_HOME=cls.home, STORYTIME_PORT=str(cls.port), **getattr(cls, "ENV", {}))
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
            cls.h = {"X-Storytime": "1", "Cookie": "st_%d=%s" % (cls.port, f.read().strip()), "Content-Type": "application/json"}

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(5)
        shutil.rmtree(cls.home, ignore_errors=True)
        shutil.rmtree(cls.sync, ignore_errors=True)

    def call(self, method, path, body=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request(method, path, body=json.dumps(body) if body is not None else None, headers=self.h)
        r = c.getresponse()
        out = json.loads(r.read() or b"{}")
        c.close()
        return r.status, out

    def test_move_use_sync_and_back(self):
        self.call("POST", "/api/db", [{"op": "set", "path": "books/a", "data": {"title": "Mine"}}])
        shared = os.path.join(self.sync, "Storytime")
        st, out = self.call("POST", "/api/library", {"path": shared, "mode": "check"})
        self.assertEqual((st, out["existing"]), (200, False))
        st, out = self.call("POST", "/api/library", {"path": shared, "mode": "move"})
        self.assertEqual((st, out["path"], out["books"]), (200, shared, 1))
        self.assertTrue(os.path.isfile(os.path.join(shared, "db.json")))
        self.assertTrue(os.path.isfile(os.path.join(self.data, "db.json")))  # the old copy stays
        # moving onto a folder that already holds a library is refused
        st, out = self.call("POST", "/api/library", {"path": self.data, "mode": "move"})
        self.assertEqual((st, out.get("error")), (409, "exists"))
        self.call("POST", "/api/library", {"path": shared, "mode": "use"})
        # another computer writes to the shared db.json: the next read sees it, and ping says so
        _, ping1 = self.call("GET", "/api/ping")
        time.sleep(0.05)
        with open(os.path.join(shared, "db.json")) as f:
            d = json.load(f)
        d["books/b"] = {"title": "From the laptop"}
        with open(os.path.join(shared, "db.json"), "w") as f:
            json.dump(d, f)
        _, ping2 = self.call("GET", "/api/ping")
        self.assertNotEqual(ping1["ext"], ping2["ext"])
        _, db = self.call("GET", "/api/db")
        self.assertIn("books/b", db)
        # our own next change keeps theirs
        self.call("POST", "/api/db", [{"op": "set", "path": "books/c", "data": {"title": "Also mine"}}])
        with open(os.path.join(shared, "db.json")) as f:
            saved = json.load(f)
        self.assertEqual(sorted(k for k in saved if k != "_sync"), ["books/a", "books/b", "books/c"])
        self.assertIn("books/c", saved["_sync"])  # when each change was made here, for merging
        # two computers changed it at once: the sync app kept a conflict copy, and Storytime merges it
        later = int(time.time() * 1000) + 60000
        theirs = {"books/a": {"title": "Changed on the laptop"}, "books/b": d["books/b"], "books/d": {"title": "New on the laptop"},
                  "_sync": {"books/a": [later, 0], "books/d": [later, 0], "books/c": [later, 1], "books/b": [1, 0]}}
        name = "db.sync-conflict-20261202-101010-LAPTOP.json"
        with open(os.path.join(shared, name), "w") as f:
            json.dump(theirs, f)
        time.sleep(5.2)  # conflict copies are looked for every few seconds
        _, db = self.call("GET", "/api/db")
        self.assertNotIn("_sync", db)
        self.assertEqual(db["books/a"]["title"], "Changed on the laptop")  # their later change wins
        self.assertEqual(db["books/d"]["title"], "New on the laptop")
        self.assertNotIn("books/c", db)                                   # deleted there later
        self.assertEqual(db["books/b"]["title"], "From the laptop")
        self.assertFalse(os.path.exists(os.path.join(shared, name)))       # moved out of the shared folder
        self.assertTrue(any(n.endswith(name) for n in os.listdir(os.path.join(self.data, "sync-conflicts"))))
        self.call("POST", "/api/db", [{"op": "set", "path": "books/c", "data": {"title": "Also mine"}}])
        st, out = self.call("POST", "/api/library", {"path": os.path.join(self.sync, "missing", "deeper"), "mode": "check"})
        self.assertEqual(st, 400)
        st, out = self.call("POST", "/api/library", {"mode": "default"})
        self.assertEqual((st, out["isDefault"], out["books"]), (200, True, 1))


class BackupFolderTest(LibraryFolderTest):
    """Daily backups can go to a folder the user picks; only Storytime's own copies are ever pruned."""
    def test_move_use_sync_and_back(self):
        pass  # covered by LibraryFolderTest

    def test_backup_folder(self):
        st, out = self.call("GET", "/api/backups")
        self.assertEqual((st, out["isDefault"]), (200, True))
        st, out = self.call("POST", "/api/backups", {"path": os.path.join(self.sync, "nope")})
        self.assertEqual(st, 400)
        usb = os.path.join(self.sync, "usb")
        os.makedirs(usb)
        for i in range(9):
            open(os.path.join(usb, "holiday-%d.jpg" % i), "w").close()   # someone else's files
        for d in range(1, 10):
            with open(os.path.join(usb, "db-2026-01-%02d.json" % d), "w") as f:
                f.write("{}")
        st, out = self.call("POST", "/api/backups", {"path": usb})
        self.assertEqual((st, out["path"], out["isDefault"]), (200, usb, False))
        today = "db-%s.json" % time.strftime("%Y-%m-%d")
        self.assertTrue(os.path.isfile(os.path.join(usb, today)))
        os.remove(os.path.join(usb, today))
        self.call("POST", "/api/db", [{"op": "set", "path": "books/z", "data": {"title": "Saved"}}])
        names = os.listdir(usb)
        self.assertEqual(sum(n.startswith("holiday-") for n in names), 9)        # never touched
        self.assertEqual(sum(n.startswith("db-") for n in names), 7)             # last 7 kept
        st, out = self.call("POST", "/api/backups", {"mode": "default"})
        self.assertEqual((st, out["isDefault"]), (200, True))


class AudiobookshelfTest(LibraryFolderTest):
    """The Audiobookshelf import goes through the local server, with the key passed along, for a few reads only."""
    def test_move_use_sync_and_back(self):
        pass  # covered by LibraryFolderTest

    def test_proxy(self):
        import http.server, threading
        class Fake(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass
            def do_GET(self):
                ok = self.headers.get("Authorization") == "Bearer k123"
                body = json.dumps({"path": self.path}).encode() if ok else b"no"
                self.send_response(200 if ok else 401)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = "http://127.0.0.1:%d" % srv.server_address[1]
        try:
            st, out = self.call("POST", "/api/abs", {"server": base + "/", "key": "k123", "path": "/api/libraries/lib_1/items?limit=0&minified=1"})
            self.assertEqual((st, out["path"]), (200, "/api/libraries/lib_1/items?limit=0&minified=1"))
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
            c.request("POST", "/api/abs", body=json.dumps({"server": base, "key": "nope", "path": "/api/me"}), headers=self.h)
            self.assertEqual(c.getresponse().status, 401)
            c.close()
            for bad in ("/api/users", "/api/items/x/play", "/api/me/../users"):
                c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
                c.request("POST", "/api/abs", body=json.dumps({"server": base, "key": "k123", "path": bad}), headers=self.h)
                self.assertEqual(c.getresponse().status, 400, bad)
                c.close()
        finally:
            srv.shutdown()


class SelfUpdateTest(LibraryFolderTest):
    """The small AppImage downloads the new one, checks it against SHA256SUMS.txt and swaps it in."""
    NEW = b"#!/bin/sh\necho new\n"

    @classmethod
    def setUpClass(cls):
        import hashlib, http.server, threading
        cls.good = True
        new, test = cls.NEW, cls
        class GitHub(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass
            def do_GET(self):
                if self.path == "/v1.7.0/SHA256SUMS.txt":
                    h = hashlib.sha256(new).hexdigest() if test.good else "0" * 64
                    body = ("%s  Storytime-Desktop-x86_64.AppImage\n%s  Storytime-x86_64.AppImage\n" % ("a" * 64, h)).encode()
                elif self.path == "/v1.7.0/Storytime-x86_64.AppImage":
                    body = new
                else:
                    self.send_response(404)
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        cls.gh = http.server.ThreadingHTTPServer(("127.0.0.1", 0), GitHub)
        threading.Thread(target=cls.gh.serve_forever, daemon=True).start()
        cls.appdir = tempfile.mkdtemp()
        cls.app = os.path.join(cls.appdir, "Storytime-x86_64.AppImage")
        with open(cls.app, "w") as f:
            f.write("old")
        cls.ENV = {"APPIMAGE": cls.app, "STORYTIME_UPDATE_BASE": "http://127.0.0.1:%d/" % cls.gh.server_address[1]}
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls.gh.shutdown()
        shutil.rmtree(cls.appdir, ignore_errors=True)

    def test_move_use_sync_and_back(self):
        pass  # covered by LibraryFolderTest

    def wait(self):
        for _ in range(100):
            _, out = self.call("GET", "/api/update")
            if out["state"] != "downloading":
                return out
            time.sleep(0.05)
        return out

    def test_update(self):
        _, out = self.call("GET", "/api/update")
        self.assertTrue(out["can"])
        st, _ = self.call("POST", "/api/update", {"tag": "v1.7.0; rm -rf /"})
        self.assertEqual(st, 400)
        type(self).good = False
        self.call("POST", "/api/update", {"tag": "v1.7.0"})
        self.assertEqual(self.wait()["state"], "error")
        self.assertEqual(open(self.app).read(), "old")                     # untouched after a bad checksum
        type(self).good = True
        self.call("POST", "/api/update", {"tag": "v1.7.0"})
        self.assertEqual(self.wait()["state"], "ready")
        self.assertEqual(open(self.app, "rb").read(), self.NEW)
        self.assertTrue(os.access(self.app, os.X_OK))


class PhoneTest(LibraryFolderTest):
    """Phones on the Wi-Fi: off by default, in only through the pairing link, never the computer-only settings."""
    def lan(self, port, path, cookie=None, method="GET", host="192.168.1.50", body=None):
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        h = {"Host": "%s:%d" % (host, port), "X-Storytime": "1"}
        if cookie:
            h["Cookie"] = cookie
        c.request(method, path, body=body, headers=h)
        r = c.getresponse()
        r.read()
        c.close()
        return r

    def test_move_use_sync_and_back(self):
        pass  # covered by LibraryFolderTest

    def test_pairing_and_limits(self):
        st, info = self.call("GET", "/api/phone")
        self.assertFalse(info["on"])
        st, info = self.call("POST", "/api/phone", {"on": True})
        port = info["port"]
        with open(os.path.join(self.data, "phone.json")) as f:
            secret = json.load(f)["secret"]
        self.assertEqual(self.lan(port, "/").status, 403)                     # not paired yet
        self.assertEqual(self.lan(port, "/pair/wrong").status, 403)
        r = self.lan(port, "/pair/" + secret)
        self.assertEqual(r.status, 302)
        cookie = r.getheader("Set-Cookie").split(";")[0]
        page_built = os.path.isfile(os.path.join(os.path.dirname(SERVER), "index.html"))
        self.assertEqual(self.lan(port, "/", cookie).status, 200 if page_built else 500)  # tests can run before the page is built
        self.assertEqual(self.lan(port, "/api/db", cookie).status, 200)
        self.assertEqual(self.lan(port, "/api/library", cookie).status, 403)   # computer-only
        self.assertEqual(self.lan(port, "/api/phone", cookie, "POST", body=b'{"on":false}').status, 403)
        self.assertEqual(self.lan(port, "/api/quit", cookie, "POST").status, 403)
        self.assertEqual(self.lan(port, "/api/db", cookie, host="evil.example").status, 403)
        self.assertEqual(self.lan(port, "/api/db", self.h["Cookie"]).status, 403)   # the computer's own key doesn't work here
        self.call("POST", "/api/phone", {"on": False})
        time.sleep(0.3)
        with self.assertRaises(OSError):
            self.lan(port, "/api/db", cookie)
