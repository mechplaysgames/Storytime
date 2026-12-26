#!/usr/bin/env python3
"""Checks Storytime's own window (linux/desktop/main.js) with a real Electron: that it opens the library, that a
restart after an update really ends the running copy (Use away from home on or off), that closing the window with
Use away from home on keeps it running and opening it again works, that a download is saved once, and that closing
the window while the library is still starting is not an error.
Usage: python3 tools/check_window.py [path to the electron program]
(default: linux/desktop/node_modules/electron/dist/electron, after npm install && npx install-electron there).
Needs Linux with a screen (or xvfb-run), Go, and Playwright (pip install playwright)."""
import hashlib, http.server, json, os, shutil, signal, socket, subprocess, sys, tempfile, threading, time, urllib.request

if any(a in ("-h", "--help") for a in sys.argv[1:]):
    sys.exit(print(__doc__))
from playwright.sync_api import sync_playwright
import server_build

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ELECTRON = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "linux", "desktop", "node_modules", "electron", "dist", "electron")
MAIN = os.environ.get("STORYTIME_TEST_MAIN") or os.path.join(ROOT, "linux", "desktop", "main.js")
fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def until(f, secs):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = f()
            if v:
                return v
        except Exception:
            pass
        time.sleep(0.2)
    return None


class App:
    """One copy of the window with a library of its own."""
    def __init__(self, server, away=False, slow=0, env=None):
        self.home = tempfile.mkdtemp(prefix="storytime-window-")
        self.app = os.path.join(self.home, "app")
        os.makedirs(os.path.join(self.app, "server"))
        shutil.copy(MAIN, os.path.join(self.app, "main.js"))
        for f in ("package.json", "icon.png"):
            shutil.copy(os.path.join(ROOT, "linux", "desktop", f), self.app)
        bin_ = os.path.join(self.app, "server", "storytime-server")
        if slow:
            with open(bin_, "w") as f:
                f.write('#!/bin/sh\nsleep %s\nexec "%s" "$@"\n' % (slow, server))
            os.chmod(bin_, 0o755)
        else:
            shutil.copy(server, bin_)
        self.data = os.path.join(self.home, "data", "storytime")
        os.makedirs(self.data)
        if away:
            with open(os.path.join(self.data, "away.json"), "w") as f:
                json.dump({"on": True}, f)
        self.cdp = free_port()
        # (a speech service of its own: stopping this copy also ends the voices of one it started, which another would share)
        run = os.path.join(self.home, "run")
        os.mkdir(run, 0o700)
        self.env = dict(os.environ, HOME=self.home, XDG_DATA_HOME=os.path.join(self.home, "data"), XDG_CONFIG_HOME=os.path.join(self.home, "config"), XDG_RUNTIME_DIR=run,
                        STORYTIME_PORT=str(free_port()), STORYTIME_WAYLAND="1", **(env or {}))
        self.out = open(os.path.join(self.home, "out.txt"), "w+")
        self.p = self.start("--remote-debugging-port=%d" % self.cdp)

    def start(self, *args):
        return subprocess.Popen([ELECTRON, self.app, "--no-sandbox", "--ozone-platform=x11", *args], env=self.env, stdout=self.out, stderr=self.out, start_new_session=True)

    def pages(self):
        j = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json/list" % self.cdp, timeout=3))
        return [t for t in j if t["type"] == "page"]

    def library(self):
        return next((t for t in self.pages() if t["url"].startswith("http://127.0.0.1")), None)

    def log(self):
        try:
            return open(os.path.join(self.data, "desktop.log")).read()
        except OSError:
            return ""

    def output(self):
        self.out.flush()
        return open(self.out.name).read()

    def ended(self, secs):
        return until(lambda: self.p.poll() is not None, secs)

    def stop(self):
        try:
            os.killpg(self.p.pid, signal.SIGTERM)
        except OSError:
            pass
        if not self.ended(5):
            os.killpg(self.p.pid, signal.SIGKILL)


def js(pw, app, code):
    b = pw.chromium.connect_over_cdp("http://127.0.0.1:%d" % app.cdp)
    pg = next(p for c in b.contexts for p in c.pages if p.url.startswith("http://127.0.0.1"))
    return pg.evaluate(code)


def restart(pw, server, away):
    """An update put in place, then Restart: the running copy ends, and the new file is started."""
    d = tempfile.mkdtemp(prefix="storytime-update-")
    mark, app_file = os.path.join(d, "started"), os.path.join(d, "Storytime.AppImage")
    new = ("#!/bin/sh\necho yes > '%s'\n" % mark).encode()
    with open(app_file, "w") as f:
        f.write("old")

    class Site(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            b = new if self.path.endswith(".AppImage") else ("%s  Storytime-Desktop-x86_64.AppImage\n" % hashlib.sha256(new).hexdigest()).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def log_message(self, *a):
            pass
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    a = App(server, away=away, env={"APPIMAGE": app_file, "STORYTIME_UPDATE_BASE": "http://127.0.0.1:%d/" % site.server_port})
    name = "with Use away from home " + ("on" if away else "off")
    try:
        check(bool(until(a.library, 40)), "the window opens the library (%s)" % name)
        time.sleep(1.5)
        state = js(pw, a, """async()=>{const api=b=>fetch('/api/update',b?{method:'POST',headers:{'X-Storytime':'1','Content-Type':'application/json'},body:JSON.stringify(b)}:{headers:{'X-Storytime':'1'}}).then(r=>r.json());
          await api({tag:'v9.9.9'});let s;for(let i=0;i<50;i++){s=await api();if(s.state!=='downloading')break;await new Promise(r=>setTimeout(r,100))}
          if(s.state==='ready'){await api({mode:'restart'});setTimeout(()=>window.close(),300)}return s.state+' '+s.error}""")
        check(state.startswith("ready"), "the update is put in place (%s)" % state.strip())
        check(bool(a.ended(12)), "restarting ends the running copy (%s)" % name)
        check(bool(until(lambda: os.path.exists(mark), 5)), "and starts the new one (%s)" % name)
    finally:
        a.stop()
        site.shutdown()


def main():
    server = server_build.server()
    with sync_playwright() as pw:
        restart(pw, server, False)
        restart(pw, server, True)

        # closed with Use away from home on: it stays, and starting Storytime again opens the window again
        a = App(server, away=True)
        try:
            for i in range(3):
                check(bool(until(a.library, 40)), "the window is open (time %d)" % (i + 1))
                time.sleep(1.5)
                if i == 2:
                    js(pw, a, "()=>{const l=document.createElement('a');l.href=URL.createObjectURL(new Blob(['hello']));l.download='storytime-check.txt';l.click()}")
                    until(lambda: "download completed" in a.log(), 10)
                    time.sleep(1)
                    n = a.log().count("download completed")
                    check(n == 1, "a download is saved once after opening the window again (%d)" % n)
                    break
                js(pw, a, "()=>{setTimeout(()=>window.close(),100)}")
                check(bool(until(lambda: not a.pages(), 10)) and a.p.poll() is None, "closing the window leaves it running")
                a.start().wait(20)
        finally:
            a.stop()

        # read aloud: the computer's voices reach the page
        if shutil.which("speech-dispatcher"):
            a = App(server)
            try:
                until(a.library, 40)
                n = js(pw, a, "async()=>{for(let i=0;i<50;i++){const n=speechSynthesis.getVoices().length;if(n)return n;await new Promise(r=>setTimeout(r,200))}return 0}")
                check(n > 0, "read aloud finds the computer's voices (%d)" % n)
            finally:
                a.stop()
        else:
            print("skip read aloud's voices (needs speech-dispatcher)")

        # closed again before the library has started
        a = App(server, away=True, slow=4)
        try:
            t = until(a.pages, 20)
            urllib.request.urlopen("http://127.0.0.1:%d/json/close/%s" % (a.cdp, t[0]["id"]), timeout=5).read()
            a.ended(10)
            out = a.output()
            check("TypeError" not in out, "closing the window while the library starts isn't an error" + ("" if "TypeError" not in out else ": " + out[out.index("TypeError"):][:90].split("\n")[0]))
        finally:
            a.stop()
    print("all good" if not fails else "%d failed" % len(fails))
    sys.exit(1 if fails else 0)


main()
