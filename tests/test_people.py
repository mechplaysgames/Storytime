"""Profiles on the library server: who sees and changes what.
Run with: python3 -m unittest tests.test_people   (STORYTIME_TEST_SERVER=/path/to/a/built/server to skip building one)"""
import http.client, json, os, shutil, socket, subprocess, sys, tempfile, time, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from server_build import server  # noqa: E402  (the desktop server, in Go, built for these tests)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class PeopleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home = tempfile.mkdtemp()
        data = os.path.join(cls.home, "storytime")
        os.makedirs(os.path.join(data, "blobs"))
        with open(os.path.join(data, "db.json"), "w") as f:
            json.dump({"books/a": {"title": "Adult book", "status": "read", "rating": 5, "pos": {"p": 0.9}, "cover": "coverAAAAAAAA"},
                       "books/k": {"title": "Kids book", "status": "reading", "kids": True, "cover": "coverKKKKKKKK"},
                       "books/w": {"title": "Wanted", "status": "wishlist"},
                       "meta/look": {"look": "classic"}, "meta/goals": {"2026": 40}, "covers/x": {"t": "x"}}, f)
        for b in ("coverAAAAAAAA", "coverKKKKKKKK"):
            open(os.path.join(data, "blobs", b), "wb").write(b"img-" + b.encode())
        cls.port = free_port()
        env = dict(os.environ, XDG_DATA_HOME=cls.home, HOME=cls.home, STORYTIME_PORT=str(cls.port))
        cmd = [server(), "--no-window"]
        cls.proc = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(80):
            try:
                socket.create_connection(("127.0.0.1", cls.port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        with open(os.path.join(data, "token")) as f:
            cls.dev = "st_%d=%s" % (cls.port, f.read().strip())

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(5)
        shutil.rmtree(cls.home, ignore_errors=True)

    def call(self, method, path, body=None, who=None, api=True, page=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Cookie": self.dev + ("; " + who if who else "")}
        if api:
            h["X-Storytime"] = "1"
        if page:
            h["X-Storytime-Who"] = page
        if body is not None:
            body = json.dumps(body)
            h["Content-Type"] = "application/json"
        c.request(method, path, body=body, headers=h)
        r = c.getresponse()
        raw = r.read()
        c.close()
        try:
            j = json.loads(raw)
        except ValueError:
            j = raw
        return r.status, j, r.getheader("Set-Cookie") or ""

    def raw_text(self):
        with open(os.path.join(self.home, "storytime", "db.json"), encoding="utf-8") as f:
            return f.read()

    def cookie_of(self, setc):
        return setc.split(";")[0]

    def test_profiles(self):
        # no profiles: everything as before
        st, j, _ = self.call("GET", "/api/people")
        self.assertEqual((st, j["on"], j["me"]), (200, False, "main"))
        st, db, _ = self.call("GET", "/api/db")
        self.assertEqual(db["books/a"]["rating"], 5)

        # the first extra person: whoever set it up carries on as "main"
        st, j, setc = self.call("POST", "/api/people", {"op": "add", "name": "Sam", "emoji": "🦊", "mainName": "Dylan"})
        self.assertEqual(st, 200, j)
        me = self.cookie_of(setc)
        sam = j["id"]
        self.assertTrue(me.startswith("stw_%d=" % self.port))
        names = [p["name"] for p in j["people"]]
        self.assertEqual(names, ["Dylan", "Sam"])
        # a device that hasn't chosen has to
        self.assertEqual(self.call("GET", "/api/db")[0], 409)
        self.assertEqual(self.call("POST", "/api/db", [])[0], 409)
        self.assertEqual(self.call("GET", "/_blob/coverAAAAAAAA", api=False)[0], 404)
        st, db, _ = self.call("GET", "/api/db", who=me)
        self.assertEqual((st, db["books/a"]["rating"]), (200, 5))
        self.assertNotIn("pin", json.dumps(db["people/main"]))

        # Sam has their own reading life over the same catalog
        st, j, setc = self.call("POST", "/api/people/use", {"id": sam})
        s = self.cookie_of(setc)
        st, db, _ = self.call("GET", "/api/db", who=s)
        a = db["books/a"]
        self.assertEqual((a["title"], a["status"], a.get("rating"), a.get("pos")), ("Adult book", "unread", None, None))
        self.assertEqual(db["books/w"]["status"], "wishlist")          # what the household wants stays visible
        self.assertEqual(db["meta/look"], {"look": "classic"})          # starts with the library's look
        self.assertNotIn("meta/goals", db)                              # but not someone else's goals
        a.update(status="reading", rating=3, pos={"p": 0.1}, title="Adult book (2nd ed.)")
        self.assertEqual(self.call("POST", "/api/db", [{"op": "set", "path": "books/a", "data": a},
                                                       {"op": "set", "path": "meta/goals", "data": {"2026": 12}},
                                                       {"op": "set", "path": "pf/main/books/a", "data": {"rating": 1}},
                                                       {"op": "set", "path": "people/main", "data": {"name": "hacked"}}], who=s)[0], 200)
        st, db, _ = self.call("GET", "/api/db", who=s)
        self.assertEqual((db["books/a"]["status"], db["books/a"]["rating"], db["books/a"]["title"]), ("reading", 3, "Adult book (2nd ed.)"))
        self.assertEqual(db["meta/goals"], {"2026": 12})
        st, db, _ = self.call("GET", "/api/db", who=me)
        self.assertEqual((db["books/a"]["status"], db["books/a"]["rating"], db["books/a"]["pos"]), ("read", 5, {"p": 0.9}))
        self.assertEqual(db["books/a"]["title"], "Adult book (2nd ed.)")  # the catalog is shared
        self.assertEqual(db["meta/goals"], {"2026": 40})
        self.assertEqual(db["people/main"]["name"], "Dylan")
        self.assertFalse(any(k.startswith("pf/") for k in db))

        # a page left open from before the switch still has something to save: it isn't Sam's
        late = [{"op": "patch", "path": "books/a", "data": {"rating": 1}}]
        self.assertEqual(self.call("POST", "/api/db", late, who=s, page="main")[0], 409)
        self.assertEqual(self.call("GET", "/api/db", who=s)[1]["books/a"]["rating"], 3)
        self.assertEqual(self.call("POST", "/api/db", [], who=s, page=sam)[0], 200)

        # a book Sam adds is on everyone's shelf, with Sam's own status kept for Sam
        self.call("POST", "/api/db", [{"op": "set", "path": "books/n", "data": {"title": "New", "status": "read", "rating": 4}}], who=s)
        st, db, _ = self.call("GET", "/api/db", who=me)
        self.assertEqual((db["books/n"]["title"], db["books/n"]["status"], db["books/n"].get("rating")), ("New", "unread", None))

        # a kids' profile: only the books marked for kids, and no catalog changes
        st, j, _ = self.call("POST", "/api/people", {"op": "add", "name": "Kit", "kid": True}, who=me)
        kit = j["id"]
        st, j, setc = self.call("POST", "/api/people/use", {"id": kit})
        k = self.cookie_of(setc)
        st, db, _ = self.call("GET", "/api/db", who=k)
        self.assertEqual(sorted(x for x in db if x.startswith("books/")), ["books/k"])
        self.assertNotIn("covers/x", db)
        self.assertEqual(self.call("GET", "/_blob/coverKKKKKKKK", who=k, api=False)[0], 200)
        self.assertEqual(self.call("GET", "/_blob/coverAAAAAAAA", who=k, api=False)[0], 404)
        kb = db["books/k"]
        kb.update(status="read", title="Renamed by a kid")
        self.call("POST", "/api/db", [{"op": "set", "path": "books/k", "data": kb}, {"op": "delete", "path": "books/k"},
                                      {"op": "set", "path": "books/a", "data": {"title": "x", "status": "read"}},
                                      {"op": "set", "path": "meta/name", "data": {"name": "x"}}], who=k)
        st, db, _ = self.call("GET", "/api/db", who=k)
        self.assertEqual((db["books/k"]["status"], db["books/k"]["title"]), ("read", "Kids book"))
        st, db, _ = self.call("GET", "/api/db", who=me)
        self.assertEqual((db["books/k"]["status"], db["books/a"]["title"]), ("reading", "Adult book (2nd ed.)"))
        self.assertNotIn("meta/name", db)
        for path in ("/api/library", "/api/backups", "/api/phone"):
            self.assertEqual(self.call("GET", path, who=k)[0], 403, path)
        self.assertEqual(self.call("POST", "/api/people", {"op": "add", "name": "Kid's friend"}, who=k)[0], 403)
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("POST", "/_blob", body=b"x", headers={"Cookie": self.dev + "; " + k, "X-Storytime": "1"})
        self.assertEqual(c.getresponse().status, 403)
        c.close()

        # a PIN keeps others (and kids) out of a profile, with a pause after repeated wrong tries
        self.assertEqual(self.call("POST", "/api/people", {"op": "pin", "id": "main", "pin": "12"}, who=me)[0], 400)
        self.assertEqual(self.call("POST", "/api/people", {"op": "pin", "id": "main", "pin": "2468"}, who=me)[0], 200)
        st, j, _ = self.call("GET", "/api/people")
        self.assertTrue([p for p in j["people"] if p["id"] == "main"][0]["pin"])
        self.assertEqual(self.call("POST", "/api/people/use", {"id": "main"})[0], 403)
        self.assertEqual(self.call("POST", "/api/people/use", {"id": "main", "pin": "2468"})[0], 200)
        for _ in range(5):
            self.call("POST", "/api/people/use", {"id": "main", "pin": "0000"})
        self.assertEqual(self.call("POST", "/api/people/use", {"id": "main", "pin": "2468"})[0], 429)
        self.assertNotIn("2468", self.raw_text())

        # removing a profile removes what was theirs; the catalog stays
        st, j, _ = self.call("POST", "/api/people", {"op": "remove", "id": sam}, who=me)
        self.assertEqual(st, 200)
        self.assertEqual(self.call("GET", "/api/db", who=s)[0], 409)
        raw = json.loads(self.raw_text())
        self.assertFalse(any(x.startswith("pf/%s/" % sam) for x in raw))
        self.assertIn("books/n", raw)
        # and deleting a book removes everyone's notes on it
        self.call("POST", "/api/db", [{"op": "delete", "path": "books/k"}], who=me)
        raw = json.loads(self.raw_text())
        self.assertFalse(any(x.endswith("/books/k") for x in raw))
        # with nobody else left, it's a one-person library again
        self.call("POST", "/api/people", {"op": "remove", "id": kit}, who=me)
        st, j, _ = self.call("GET", "/api/people")
        self.assertEqual((j["on"], j["me"]), (False, "main"))
        self.assertEqual(self.call("GET", "/api/db")[0], 200)


if __name__ == "__main__":
    unittest.main()
