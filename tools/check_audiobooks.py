#!/usr/bin/env python3
"""Audiobooks in several files, the small player at the bottom, and audiobook bookmarks, with the real server.

usage: check_audiobooks.py   (needs playwright, go and ffmpeg; SHOTS=folder saves pictures)
"""
import asyncio, json, os, shutil, subprocess, sys, tempfile, time
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_reader import make_epub  # noqa: E402
from check_desktop import free_port  # noqa: E402
from check_accessibility import AUDIT  # noqa: E402

problems = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok:
        problems.append(what)


def tone(path, secs, hz=440, **tags):
    """A quiet tone as an MP3, with the tags given."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=%d:duration=%s" % (hz, secs),
                    *[x for k, v in tags.items() for x in ("-metadata", "%s=%s" % (k, v))], "-c:a", "libmp3lame", "-b:a", "32k", path], check=True)


def make_files(d):
    from PIL import Image
    # one folder of numbered files, with a picture for the cover
    lamp = os.path.join(d, "Ada Testwright - The Long Lamp")
    for n, t in ((1, "Setting Sail"), (2, "The Storm"), (10, "Landfall")):
        tone(os.path.join(lamp, "%d.mp3" % n), 20, 300 + n * 20, album="The Long Lamp", artist="Ada Testwright", title=t)
    Image.new("RGB", (300, 450), (40, 90, 140)).save(os.path.join(lamp, "cover.jpg"))
    # a folder for each disc, and nothing in the files but their numbers
    for disc in (1, 2):
        for n in (1, 2):
            tone(os.path.join(d, "Harbour Nights", "CD %d" % disc, "Track %02d.mp3" % n), 5 + disc)
    # a folder of whole books, numbered as a series
    for n, t in ((1, "Dune Light"), (2, "Dune Dark"), (3, "Dune Dusk")):
        tone(os.path.join(d, "Whole books", "%d - %s.mp3" % (n, t)), 5, album=t, title=t, artist="F. Writer")
    # one that can't be read
    tone(os.path.join(d, "Broken book", "01.mp3"), 5, album="Broken book")
    with open(os.path.join(d, "Broken book", "02.mp3"), "wb") as f:
        f.write(b"\0" * 4000)
    # picked one by one: two parts of a book, and one that stands alone
    loose = os.path.join(d, "loose")
    for n in (1, 2):
        tone(os.path.join(loose, "Kite Song part %d.mp3" % n), 6, album="Kite Song", artist="K. Flyer", title="Kite Song part %d" % n)
    tone(os.path.join(loose, "Solo Tale.mp3"), 6, album="Solo Tale", artist="S. Alone", title="Solo Tale")
    make_epub(os.path.join(d, "lamp.epub"))


BOOKS = """(async()=>{const db=await claude.use('db');return (await db.collection('books').get()).docs.map(x=>({id:x.id,...x.data()}))
  .filter(b=>b.file).map(b=>({id:b.id,t:b.title,a:b.author,m:b.mins,n:(b.file.parts||[]).length,names:(b.file.parts||[]).map(p=>p.name),ids:(b.file.parts||[]).map(p=>p.id),type:b.file.type,c:!!b.cover,apos:b.apos||0,abm:b.abm||[],st:b.status}))})()"""
EL = "document.getElementById('audEl')"
SHOTS = os.environ.get("SHOTS")


async def main(url, d):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium") or None, args=["--autoplay-policy=no-user-gesture-required"])
        pg = await br.new_page(viewport={"width": 1300, "height": 900}, locale="en-US")
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.route("https://**", lambda r: r.abort())
        await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
        await pg.goto(url)
        await pg.wait_for_function("document.getElementById('libBtn')&&!document.getElementById('libBtn').hidden", timeout=20000)

        async def books():
            return {b["t"]: b for b in await pg.evaluate(BOOKS)}

        async def until(f, secs=20):
            end = time.time() + secs
            while True:
                b = await books()
                if f(b) or time.time() > end:
                    return b
                await pg.wait_for_timeout(250)

        async def folder(name):
            await pg.evaluate("document.getElementById('moreMenu').open=true;0")
            await pg.set_input_files("#ebDir", os.path.join(d, name))

        def said(rx, ms=15000):
            return pg.wait_for_function("r=>new RegExp(r).test(document.getElementById('toastMsg').textContent)", arg=rx, timeout=ms)

        # ---------- adding ----------
        await folder("Ada Testwright - The Long Lamp")
        await said("Added .The Long Lamp.")
        b = (await books()).get("The Long Lamp", {})
        check((b.get("a"), b.get("n"), b.get("names"), b.get("m"), b.get("c")) == ("Ada Testwright", 3, ["Setting Sail", "The Storm", "Landfall"], 1, True),
              "a folder of numbered files is one audiobook, in the right order, with the folder's picture as its cover (%s)" % json.dumps(b))
        await folder("Ada Testwright - The Long Lamp")
        await said("already in your library")
        check(len(await books()) == 1, "the same folder again adds nothing")
        await folder("Harbour Nights")
        await said("Added .Harbour Nights.")
        b = (await books()).get("Harbour Nights", {})
        check(b.get("n") == 4 and b.get("names") == ["", "", "", ""], "a folder for each disc is one book too (%s)" % json.dumps(b))
        await folder("Whole books")
        got = await until(lambda b: sum(t.startswith("Dune") for t in b) == 3)
        check(sorted(t for t in got if t.startswith("Dune")) == ["Dune Dark", "Dune Dusk", "Dune Light"] and all(not got[t]["n"] for t in got if t.startswith("Dune")),
              "a folder of whole books stays separate books (%s)" % sorted(got))
        await pg.wait_for_timeout(500)
        n = len(await books())
        await folder("Broken book")
        await said("Left out .Broken book.*02\\.mp3")
        check(len(await books()) == n, "a file that can't be read is named, and half a book isn't added")
        lo = os.path.join(d, "loose")
        await pg.set_input_files("#ebMany", [os.path.join(lo, x) for x in sorted(os.listdir(lo), reverse=True)])
        got = await until(lambda b: "Kite Song" in b and "Solo Tale" in b)
        check(got.get("Kite Song", {}).get("names") == ["Kite Song part 1", "Kite Song part 2"] and got.get("Solo Tale", {}).get("n") == 0,
              "files picked together: the parts of one book are joined, another book isn't (%s)" % json.dumps([got.get("Kite Song"), got.get("Solo Tale")]))

        # ---------- playing across the files ----------
        lamp = got["The Long Lamp"]["id"]
        await pg.evaluate("h=>{location.hash=h}", "#book/" + lamp)
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_function(EL + ".currentTime>0.3", timeout=10000)
        check(await pg.is_hidden("#audList"), "the chapter list starts closed")
        await pg.click("#audChBtn")
        ch = await pg.evaluate("[...document.querySelectorAll('#audList [data-ach]')].map(b=>b.textContent)")
        check(ch == ["Setting Sail0:00", "The Storm0:20", "Landfall0:40"], "each file is a chapter, at its place in the whole book (%s)" % ch)
        await pg.click('#audList [data-ach="1"]')
        await pg.wait_for_function("document.getElementById('audCh').textContent==='The Storm'&&document.getElementById('audNow').textContent==='0:20'&&!%s.paused" % EL, timeout=5000)
        check(got["The Long Lamp"]["ids"][1] in await pg.evaluate(EL + ".src"), "picking a chapter plays the next file")
        await pg.evaluate(EL + ".currentTime=18.5")
        await pg.wait_for_function("id=>%s.src.includes(id)&&!%s.paused&&%s.currentTime>.2" % (EL, EL, EL), arg=got["The Long Lamp"]["ids"][2], timeout=8000)
        now = await pg.text_content("#audNow")
        check(now in ("0:40", "0:41"), "at the end of a file the next one starts by itself (%s)" % now)
        await pg.click("#audPlay")
        await pg.click("#audBack")
        await pg.wait_for_function("document.getElementById('audCh').textContent==='The Storm'&&%s.readyState>1" % EL, timeout=5000)
        t = await pg.evaluate("[document.getElementById('audNow').textContent,%s.paused,%s.currentTime]" % (EL, EL))
        check(t[0] in ("0:25", "0:26") and t[1] and 5 <= t[2] < 7, "15 seconds back crosses into the file before, still paused (%s)" % t)
        await pg.evaluate("(()=>{const s=document.getElementById('audSeek');s.value=750;s.dispatchEvent(new Event('change'))})()")
        await pg.wait_for_function("document.getElementById('audNow').textContent==='0:45'&&%s.readyState>1" % EL, timeout=5000)
        check(True, "the slider covers the whole book")
        await pg.keyboard.press("Escape")   # the list
        await pg.click("#audClose")
        await pg.wait_for_timeout(700)
        b = (await books())["The Long Lamp"]
        check(b["apos"] == 45 and b["st"] != "read", "closing keeps the place, and the book isn't finished by itself (%s, %s)" % (b["apos"], b["st"]))
        await pg.reload()
        await pg.wait_for_selector("#bookPage [data-bpread]", state="visible")
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_function(EL + ".currentTime>5&&!%s.paused" % EL, timeout=10000)
        check((await pg.text_content("#audCh")) == "Landfall", "and it opens there again")

        # ---------- bookmarks ----------
        await pg.click("#audPlay")
        await pg.click("#audBmBtn")
        check("No bookmarks yet" in await pg.text_content("#audList"), "the bookmark list says how to add one")
        await pg.keyboard.press("b")
        await pg.wait_for_selector("#audList [data-abm]")
        await pg.click("#toastBtn")
        await pg.fill(".aubnote textarea", "The bell <b>rings</b>")
        await pg.click(".aubnote .pri")
        await pg.wait_for_function("/The bell <b>rings/.test(document.querySelector('#audList [data-abm]').textContent)", timeout=5000)
        m = (await books())["The Long Lamp"]["abm"]
        check(len(m) == 1 and 44 < m[0]["t"] < 48 and m[0]["note"] == "The bell <b>rings</b>", "B keeps the place, with a note (%s)" % json.dumps(m))
        await pg.click("#audMark")
        await pg.wait_for_timeout(300)
        check(len((await books())["The Long Lamp"]["abm"]) == 1, "the same place isn't bookmarked twice")
        await pg.evaluate("(()=>{const s=document.getElementById('audSeek');s.value=100;s.dispatchEvent(new Event('change'))})()")
        await pg.wait_for_function("document.getElementById('audNow').textContent==='0:06'", timeout=5000)
        await pg.click("#audMark")
        await pg.wait_for_function("document.querySelectorAll('#audList [data-abm]').length===2", timeout=5000)
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "bookmarks.png"))
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the player with its bookmarks passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.click('#audList [data-abm] >> nth=1')
        await pg.wait_for_function("document.getElementById('audCh').textContent==='Landfall'&&!%s.paused" % EL, timeout=5000)
        check(True, "a bookmark plays from its place, in another file")
        await pg.click("#audList [data-abmdel] >> nth=0")
        await pg.wait_for_function("document.querySelectorAll('#audList [data-abm]').length===1", timeout=5000)
        check(len((await books())["The Long Lamp"]["abm"]) == 1, "and can be removed")

        # ---------- the bar ----------
        await pg.keyboard.press("Escape")
        await pg.keyboard.press("Escape")
        await pg.wait_for_selector("#audBar", state="visible")
        check(await pg.is_hidden("#aud") and not await pg.evaluate(EL + ".paused"), "Escape goes back to the library, and it plays on in a bar")
        await pg.evaluate("location.hash='#library';0")
        await pg.wait_for_timeout(500)
        t0 = await pg.evaluate(EL + ".currentTime")
        await pg.wait_for_timeout(700)
        check(await pg.evaluate(EL + ".currentTime") > t0 and "Landfall" in await pg.text_content("#aubCh"), "the bar says the chapter, and it still plays on another page")
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the library with the bar passes the accessibility checks (%s)" % json.dumps(a)[:300])
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "bar.png"))
            await pg.set_viewport_size({"width": 390, "height": 844})
            await pg.wait_for_timeout(400)
            await pg.screenshot(path=os.path.join(SHOTS, "bar-phone.png"))
        await pg.set_viewport_size({"width": 390, "height": 844})
        await pg.wait_for_timeout(300)
        r = await pg.evaluate("""(()=>{const a=document.getElementById('audBar').getBoundingClientRect(),n=document.querySelector('.pagenav').getBoundingClientRect(),
          w=document.elementFromPoint(a.left+a.width/2,a.top+a.height/2);return [a.left>=0&&a.right<=innerWidth,a.bottom<=n.top+1||n.bottom<a.top,!!w.closest('#audBar'),document.documentElement.scrollWidth<=innerWidth]})()""")
        check(all(r), "on a phone the bar fits above the tabs (%s)" % r)
        await pg.set_viewport_size({"width": 1300, "height": 900})
        await pg.click("#aubPlay")
        check(await pg.evaluate(EL + ".paused"), "the bar can pause")
        await pg.click("#aubPlay")
        await pg.wait_for_function("!%s.paused" % EL, timeout=5000)
        await pg.click("#aubOpen")
        check(await pg.is_visible("#aud") and await pg.is_hidden("#audBar"), "a click on it opens the player again")
        await pg.click("#audMin")
        # opening an ebook pauses it
        await pg.set_input_files("#ebMany", [os.path.join(d, "lamp.epub")])
        got = await until(lambda b: any(x["type"] == "epub" for x in b.values()))
        eb = next(x["id"] for x in got.values() if x["type"] == "epub")
        await pg.evaluate("h=>{location.hash=h}", "#book/" + eb)
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_function("document.querySelector('.rdhost')&&document.body.classList.contains('reading')", timeout=10000)
        check(await pg.evaluate(EL + ".paused"), "opening an ebook pauses the audiobook")
        await pg.click("#rdClose")
        check(await pg.is_visible("#audBar"), "which waits in its bar")
        # another audiobook takes its place, and closing the bar stops it
        await pg.evaluate("h=>{location.hash=h}", "#book/" + got["Solo Tale"]["id"])
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_function("document.getElementById('audTitle').textContent==='Solo Tale'&&%s.currentTime>.2" % EL, timeout=8000)
        await pg.click("#audMin")
        await pg.click("#aubClose")
        await pg.wait_for_timeout(500)
        check(await pg.is_hidden("#audBar") and not await pg.evaluate(EL + ".getAttribute('src')"), "✕ on the bar stops it")
        b = await books()
        check(b["The Long Lamp"]["apos"] >= 40 and b["The Long Lamp"]["n"] == 3, "the first one kept its place (%s)" % b["The Long Lamp"]["apos"])

        # the book gets another file while its audiobook is in the bar (here, or on another device)
        await pg.evaluate("h=>{location.hash=h}", "#book/" + got["Kite Song"]["id"])
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_function(EL + ".currentTime>.3", timeout=8000)
        await pg.click("#audMin")
        await pg.evaluate("""async([to,from])=>{const c=(await claude.use('db')).collection('books'),get=async id=>(await c.get()).docs.find(x=>x.id===id).data();
          await c.doc(to).set({...(await get(to)),file:(await get(from)).file,apos:0,pos:null})}""", [got["Kite Song"]["id"], eb])
        await pg.wait_for_selector("#audBar", state="hidden", timeout=5000)
        await pg.wait_for_timeout(500)
        b = (await books())["Kite Song"]
        check(b["type"] == "epub" and b["apos"] == 0, "a book given another file closes the bar, and the listening place isn't written into it (%s, %s)" % (b["type"], b["apos"]))

        # ---------- kept on the device ----------
        if await pg.evaluate("!!document.getElementById('keptMenu')&&!document.getElementById('keptMenu').hidden"):
            await pg.evaluate("h=>{location.hash=h}", "#book/" + lamp)
            await pg.click("#bpKeep")
            await pg.wait_for_function("document.getElementById('bpKeep').getAttribute('aria-pressed')==='true'", timeout=15000)
            await pg.route("**/_blob/**", lambda r: r.abort())
            await pg.click("#bookPage [data-bpread]")
            await pg.wait_for_function("document.getElementById('audCh').textContent==='Landfall'&&%s.currentTime>1" % EL, timeout=8000)
            await pg.keyboard.press("BracketLeft")
            await pg.wait_for_timeout(500)
            await pg.keyboard.press("BracketLeft")
            await pg.wait_for_function("document.getElementById('audCh').textContent==='The Storm'&&%s.src.startsWith('blob:')&&%s.currentTime>.1" % (EL, EL), timeout=8000)
            check(True, "kept on this device, every file of it plays without the computer")
            await pg.click("#audClose")
        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    if not shutil.which("ffmpeg"):
        sys.exit(print("skipped: needs ffmpeg"))
    tmp = tempfile.mkdtemp()
    home, d, port = os.path.join(tmp, "home"), os.path.join(tmp, "files"), free_port()
    os.makedirs(home)
    os.makedirs(d)
    make_files(d)
    env = dict(os.environ, HOME=home, XDG_DATA_HOME=home, STORYTIME_PORT=str(port))
    from server_build import build
    proc = subprocess.Popen([build(os.path.join(tmp, "storytime-server")), "--no-window"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        tok = os.path.join(home, "storytime", "token")
        for _ in range(100):
            if os.path.exists(tok):
                break
            time.sleep(.1)
        with open(tok) as f:
            token = f.read().strip()
        asyncio.run(main("http://127.0.0.1:%d/?t=%s" % (port, token), d))
    finally:
        proc.terminate()
        proc.wait(5)
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d problem%s" % (len(problems), "" if len(problems) == 1 else "s"))
    sys.exit(1 if problems else 0)
