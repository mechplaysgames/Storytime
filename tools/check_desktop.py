#!/usr/bin/env python3
"""Exercise the desktop app's own features with the Linux app's real server: the inbox folder
and the bundled dictionary. Starts linux/AppDir/usr/share/storytime/server.py from a copy, with a
made-up home folder, and drives the desktop page in Chromium.

usage: check_desktop.py   (needs playwright; run tools/fetch_fonts.py fonts first to include the dictionary)
"""
import asyncio, json, os, shutil, socket, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_reader import make_epub, make_pdf  # noqa: E402

problems = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        problems.append(what)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def main(url, home):
    from playwright.async_api import async_playwright
    inbox = os.path.join(home, "Downloads", "Storytime Inbox")
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium") or None)
        pg = await br.new_page(viewport={"width": 1300, "height": 900}, locale="en-US")
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.route("https://**", lambda r: r.abort())
        await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
        await pg.goto(url)
        await pg.wait_for_function("document.querySelectorAll('#bgrid .gc, #empty').length>0 || document.getElementById('libBtn') && !document.getElementById('libBtn').hidden", timeout=20000)
        await pg.wait_for_timeout(1500)

        # ---------- the inbox folder ----------
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.click("#libBtn")
        await pg.wait_for_selector("#inbOn")
        check(not await pg.is_checked("#inbOn") and "Storytime Inbox" in await pg.text_content("#inbCur"), "the inbox starts off, suggesting a folder in Downloads")
        await pg.check("#inbOn")
        await pg.wait_for_function("/within a few seconds/.test(document.getElementById('inbRes').textContent)", timeout=5000)
        check(os.path.isdir(inbox), "turning it on makes the folder")
        make_epub(os.path.join(inbox, "The Lamp.epub"))
        make_pdf(os.path.join(inbox, "Test.pdf"))
        with open(os.path.join(inbox, "notes.docx"), "w") as f:
            f.write("not a book")
        old = time.time() - 30
        for n in os.listdir(inbox):
            os.utime(os.path.join(inbox, n), (old, old))
        await pg.click("#libClose")
        await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'));0")
        added = os.path.join(inbox, "Added to Storytime")
        for _ in range(60):
            if os.path.isdir(added) and len(os.listdir(added)) == 2:
                break
            await pg.wait_for_timeout(500)
        check(sorted(os.listdir(added)) == ["Test.pdf", "The Lamp.epub"] if os.path.isdir(added) else False, "books in the inbox are added, then moved aside")
        check(os.listdir(inbox) and "notes.docx" in os.listdir(inbox), "other files stay where they are")
        n = await pg.evaluate("""(async()=>{const db=await claude.use('db');const all=await db.collection('books').get();return all.docs.map(x=>x.data()).filter(b=>b.file).map(b=>b.file.type).sort().join(',')})()""")
        check(n == "epub,pdf", "both are in the library, ready to read (%s)" % n)
        # the same book again isn't added twice
        make_epub(os.path.join(inbox, "The Lamp.epub"))
        os.utime(os.path.join(inbox, "The Lamp.epub"), (old, old))
        await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'));0")
        for _ in range(40):
            if not os.path.exists(os.path.join(inbox, "The Lamp.epub")):
                break
            await pg.wait_for_timeout(500)
        n2 = len((await pg.evaluate("""(async()=>{const db=await claude.use('db');const all=await db.collection('books').get();return all.docs.map(x=>x.data()).filter(b=>b.file).map(b=>b.file.type).sort().join(',')})()""")).split(","))
        check(n2 == 2 and os.path.exists(os.path.join(added, "The Lamp (2).epub")), "a book that's already there isn't added twice")

        # ---------- the dictionary that comes with the app ----------
        if os.path.exists(os.path.join(ROOT, "fonts", "dict-en.gz")):
            ok = await pg.evaluate("""(async()=>{const D=await rdDict();if(!D)return 'no dictionary';const h=rdDictFind(D,'lanterns');return h?h.word+': '+D.d[+h.list.slice(1).split(/[.;]/)[0]]:'not found'})()""")
            check(ok.startswith("lantern: "), "the bundled dictionary loads and finds words (%s)" % ok)
        else:
            print("skip the bundled dictionary (run tools/fetch_fonts.py fonts first)")
        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    app = os.path.join(tmp, "app")
    shutil.copytree(os.path.join(ROOT, "linux", "AppDir", "usr", "share", "storytime"), app,
                    ignore=shutil.ignore_patterns("fonts", "index.html", "__pycache__"))
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "join.py")], check=True, stdout=subprocess.DEVNULL)
    fonts = os.path.join(ROOT, "fonts")
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "make_standalone.py"), os.path.join(ROOT, "web", "index.html"),
                    os.path.join(app, "index.html"), fonts], check=True, stdout=subprocess.DEVNULL)
    if os.path.isdir(fonts):
        shutil.copytree(fonts, os.path.join(app, "fonts"))
    home = os.path.join(tmp, "home")
    os.makedirs(os.path.join(home, "Downloads"))
    port = free_port()
    env = dict(os.environ, HOME=home, XDG_DATA_HOME=os.path.join(home, ".local", "share"), STORYTIME_PORT=str(port))
    proc = subprocess.Popen([sys.executable, os.path.join(app, "server.py"), "--no-window"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        tok = os.path.join(home, ".local", "share", "storytime", "token")
        for _ in range(100):
            if os.path.exists(tok):
                break
            time.sleep(0.1)
        with open(tok) as f:
            token = f.read().strip()
        asyncio.run(main("http://127.0.0.1:%d/?t=%s" % (port, token), home))
    finally:
        proc.terminate()
        proc.wait(5)
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d problem%s" % (len(problems), "" if len(problems) == 1 else "s"))
    sys.exit(1 if problems else 0)
