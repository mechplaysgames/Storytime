#!/usr/bin/env python3
"""Check switching between an audiobook and its ebook, and books kept on a phone, with the real server.

The audiobook is spoken by espeak-ng from the ebook's own text, a sentence at a time, so it's known exactly
which second goes with which sentence, and how far off a switch lands can be measured. The phone is this
computer's own network address, with the server stopped to stand in for leaving the house.

usage: check_switch.py   (needs playwright, go, ffmpeg and espeak-ng)
"""
import asyncio, json, os, random, re, shutil, subprocess, sys, tempfile, time, wave, zipfile
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_desktop import check, free_port, problems  # noqa: E402

WORDS = "the lamp keeper walked down to harbour before morning and found every window dark while a cold wind moved over water carrying old songs that nobody in town would admit they still remembered".split()
rnd = random.Random(7)


def sentence(n):
    s = " ".join(rnd.choice(WORDS) for _ in range(rnd.randint(4, 26)))
    return "Number %d, %s." % (n, s)


def make_pair(d):
    """An EPUB and an M4B of the same made-up book; returns their paths and [(sentence, start second)]."""
    chapters, n = [], 0
    for c in range(4):
        paras = []
        for _ in range(rnd.randint(5, 9)):
            ps = []
            for _ in range(rnd.randint(2, 5)):
                n += 1
                ps.append(sentence(n))
            paras.append(ps)
        chapters.append(paras)
    names = ["One", "Two", "Three", "Four"]
    epub = os.path.join(d, "Harbour Songs.epub")
    with zipfile.ZipFile(epub, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        docs = [("cover", "Harbour Songs", "<h1>Harbour Songs</h1><p>Copyright page. All of this is made up for a test, and nobody reads it aloud.</p>" * 6)]
        docs += [("c%d" % i, "Chapter %s" % names[i], "<h2>Chapter %s</h2>" % names[i] + "".join("<p>%s</p>" % " ".join(p) for p in ch)) for i, ch in enumerate(chapters)]
        docs += [("end", "About the author", "<h2>About the author</h2><p>There isn't one.</p>")]
        for i, t, b in docs:
            z.writestr(i + ".xhtml", '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>%s</body></html>' % b)
        z.writestr("nav.xhtml", '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>%s</ol></nav></body></html>' % "".join('<li><a href="%s.xhtml">%s</a></li>' % (i, t) for i, t, _ in docs))
        z.writestr("c.opf", '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Harbour Songs</dc:title><dc:creator>Ada Testwright</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>%s</manifest><spine>%s</spine></package>'
                   % ("".join('<item id="%s" href="%s.xhtml" media-type="application/xhtml+xml"/>' % (i, i) for i, _, _ in docs), "".join('<itemref idref="%s"/>' % i for i, _, _ in docs)))
    RATE, pcm, times, marks = 22050, bytearray(), [], []
    def say(text):
        f = os.path.join(d, "s.wav")
        subprocess.run(["espeak-ng", "-s", str(rnd.randint(150, 185)), "-w", f, text], check=True)
        with wave.open(f) as w:
            assert w.getframerate() == RATE
            pcm.extend(w.readframes(w.getnframes()))
    def rest(s):
        pcm.extend(b"\0\0" * int(RATE * s))
    marks.append((0, "Opening credits"))
    say("Harbour Songs, a book for testing, read by a machine."); rest(3)
    for i, ch in enumerate(chapters):
        marks.append((len(pcm) / 2 / RATE, "Chapter %d" % (i + 1)))
        say("Chapter " + names[i]); rest(1.5)
        for p in ch:
            for s in p:
                times.append((s, len(pcm) / 2 / RATE))
                say(s); rest(rnd.uniform(.2, .6))
            rest(.7)
    dur = len(pcm) / 2 / RATE
    with wave.open(os.path.join(d, "all.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes(bytes(pcm))
    with open(os.path.join(d, "meta.txt"), "w") as f:
        f.write(";FFMETADATA1\ntitle=Harbour Songs (Unabridged)\nartist=Ada Testwright\nalbum=Harbour Songs (Unabridged)\n")
        for (a, t), b in zip(marks, [m[0] for m in marks[1:]] + [dur]):
            f.write("[CHAPTER]\nTIMEBASE=1/1000\nSTART=%d\nEND=%d\ntitle=%s\n" % (a * 1000, b * 1000, t))
    m4b = os.path.join(d, "Harbour Songs.m4b")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", os.path.join(d, "all.wav"), "-i", os.path.join(d, "meta.txt"), "-map", "0:a", "-map_metadata", "1", "-map_chapters", "1", "-c:a", "aac", "-b:a", "48k", m4b], check=True)
    return epub, m4b, times


async def main(url, base, data, stop, start, shots):
    from playwright.async_api import async_playwright
    d = tempfile.mkdtemp()
    epub, m4b, times = make_pair(d)
    ip = subprocess.run(["hostname", "-I"], capture_output=True, text=True).stdout.split()
    async with async_playwright() as pw:
        opts = dict(executable_path=shutil.which("google-chrome") or None)
        br = await pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"], **opts)
        pg = await br.new_page(viewport={"width": 1200, "height": 850}, locale="en-US")
        errs = []
        pg.on("pageerror", lambda e: (errs.append(str(e)), print("page error:", (e.stack or str(e))[:400], flush=True)))
        await pg.goto(url)
        await pg.wait_for_timeout(2500)
        await pg.set_input_files("#ebMany", [epub, m4b])
        q = "(async()=>{const a=await (await claude.use('db')).collection('books').get();return a.docs.map(x=>({id:x.id,...x.data()}))})()"
        for _ in range(40):
            bs = [b for b in await pg.evaluate(q) if b.get("file")]
            if len(bs) == 2:
                break
            await pg.wait_for_timeout(500)
        eb = next(b for b in bs if b["file"]["type"] == "epub")
        ab = next(b for b in bs if b["file"]["type"] == "audio")
        check("Unabridged" in ab["title"], "the audiobook's title says (Unabridged), the ebook's doesn't")

        async def page_of(b):
            await pg.evaluate("h=>{location.hash=h}", "#book/" + b["id"])
            await pg.wait_for_selector("#bookPage .bphero")
        await page_of(ab)
        check(await pg.locator("#bookPage .bpacts >> text=The ebook").count() == 1, "each one's page leads to the other")
        seek = "t=>{const a=document.getElementById('audEl');a.pause();a.currentTime=t}"
        off = []

        async def hear(t):
            """Listen to t, choose Read from here; which sentence is marked in the reader?"""
            await page_of(ab)
            await pg.click("#bookPage [data-bpread]")
            await pg.wait_for_function("document.getElementById('audEl').readyState>0&&document.querySelectorAll('#audList li').length>3", timeout=15000)
            await pg.evaluate(seek, t)
            await pg.wait_for_timeout(300)
            await pg.click("#audRead")
            await pg.wait_for_function("document.querySelector('.rdhost')&&document.querySelector('.rdhost').shadowRoot.querySelector('mark.find')", timeout=15000)
            got = await pg.evaluate("[...document.querySelector('.rdhost').shadowRoot.querySelectorAll('mark.find')].map(m=>m.textContent).join('')")
            m = re.search(r"Number (\d+)", got)
            return int(m.group(1)) if m else 0
        picks = [3, 17, len(times) // 2, len(times) * 3 // 4, len(times) - 3]
        for i in picks:
            n = await hear(times[i][1] + .3)
            off.append(abs(n - (i + 1)))
            await pg.click("#rdClose")
        check(max(off) <= 3, "listening to reading lands within three sentences on a chaptered audiobook (off by %s)" % off)

        # a match made by hand is exact from then on
        i = picks[2]
        await hear(times[i][1] + .3)
        if shots:
            await pg.screenshot(path=os.path.join(shots, "switch-reader.png"))
        await pg.evaluate("""n=>{const root=document.querySelector('.rdhost').shadowRoot,w=document.createTreeWalker(root.querySelector('.flow'),4);let x;
          while((x=w.nextNode())){const k=x.nodeValue.indexOf('Number '+n+',');if(k<0)continue;const r=document.createRange();r.setStart(x,k);r.setEnd(x,Math.min(x.nodeValue.length,k+20));
           const s=root.getSelection?root.getSelection():getSelection();s.removeAllRanges();s.addRange(r);return}}""", i + 1)
        await pg.wait_for_selector("#rdPop [data-swhere]", timeout=5000)
        await pg.click("#rdPop [data-swhere]")
        await pg.wait_for_timeout(600)
        await pg.click("#rdClose")
        n = await hear(times[i][1] + .3)
        check(n == i + 1, "after matching a sentence by hand, the same place is exact (sentence %d, wanted %d)" % (n, i + 1))
        # a highlight can be recoloured and taken off again (its buttons used to open Search instead)
        pick = """n=>{const root=document.querySelector('.rdhost').shadowRoot,w=document.createTreeWalker(root.querySelector('.flow'),4);let x;
          while((x=w.nextNode())){const k=x.nodeValue.indexOf('Number '+n+',');if(k<0)continue;const r=document.createRange();r.setStart(x,k);r.setEnd(x,k+8);const s=root.getSelection?root.getSelection():getSelection();s.removeAllRanges();s.addRange(r);return}}"""
        await pg.wait_for_timeout(5200)
        await pg.evaluate(pick, i + 1)
        await pg.click("#rdPop [data-hlc=y]")
        marks = "[...document.querySelector('.rdhost').shadowRoot.querySelectorAll('mark.hl')].map(m=>m.className).join()"
        await pg.wait_for_timeout(500)
        one = await pg.evaluate(marks)
        await pg.evaluate("document.querySelector('.rdhost').shadowRoot.querySelector('mark.hl').click()")
        await pg.click("#rdPop [data-hlset=b]")
        await pg.wait_for_timeout(500)
        two = await pg.evaluate(marks)
        await pg.evaluate("document.querySelector('.rdhost').shadowRoot.querySelector('mark.hl').click()")
        await pg.click("#rdPop [data-hldel]")
        await pg.wait_for_timeout(500)
        check((one, two, await pg.evaluate(marks)) == ("hl y", "hl b", ""), "a highlight can be recoloured and removed (%s, %s)" % (one, two))
        await pg.keyboard.press("PageUp")

        # reading to listening
        await pg.wait_for_timeout(500)
        await pg.click("#rdListen")
        await pg.wait_for_function("!document.getElementById('audMatch').hidden", timeout=15000)
        t = await pg.evaluate("document.getElementById('audEl').currentTime")
        near = min(range(len(times)), key=lambda k: abs(times[k][1] - t))
        check(abs(near - i) <= 40 and t > 5, "reading to listening starts the audiobook part-way (%.0f s)" % t)
        if shots:
            await pg.screenshot(path=os.path.join(shots, "switch-player.png"))
        await pg.click("#audClose")
        check(not errs, "no page errors while switching" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()

        # ---------- a phone ----------
        st = json.loads(base("POST", "/api/phone", {"on": True}))
        with open(os.path.join(data, "phone.json")) as f:
            sec = json.load(f)["secret"]
        if not ip:
            print("skip the phone (no network address here)")
            return
        origin = "http://%s:%d" % (ip[0], st["port"])
        # the phone's address counts as a secure one here, as the away-from-home address is
        br = await pw.chromium.launch(args=["--unsafely-treat-insecure-origin-as-secure=" + origin, "--autoplay-policy=no-user-gesture-required"], **opts)
        cx = await br.new_context(viewport={"width": 390, "height": 844}, locale="en-US", has_touch=True)
        ph = await cx.new_page()
        errs = []
        ph.on("pageerror", lambda e: (errs.append(str(e)), print("page error:", (e.stack or str(e))[:400], flush=True)))
        await ph.goto(origin + "/pair/" + sec)
        await ph.wait_for_timeout(2500)
        for b in (eb, ab):
            await ph.evaluate("h=>{location.hash=h}", "#book/" + b["id"])
            await ph.click("#bpKeep")
            await ph.wait_for_function("document.getElementById('bpKeep').getAttribute('aria-pressed')==='true'", timeout=15000)
        check(True, "an ebook and an audiobook can be kept on the phone")
        if shots:
            await ph.screenshot(path=os.path.join(shots, "phone-kept.png"))
        await ph.wait_for_timeout(2500)
        stop()
        await ph.goto(origin + "/")
        await ph.wait_for_function("document.body.innerText.includes('Harbour Songs')", timeout=20000)
        check(True, "with the computer off, Storytime still opens on the phone, with the library")
        await ph.evaluate("h=>{location.hash=h}", "#book/" + eb["id"])
        await ph.click("#bookPage [data-bpread]")
        await ph.wait_for_function("document.querySelector('.rdhost')&&/Number|Harbour/.test(document.querySelector('.rdhost').shadowRoot.textContent)", timeout=15000)
        check(True, "…the kept ebook opens")
        for _ in range(4):
            await ph.keyboard.press("ArrowRight")
            await ph.wait_for_timeout(300)
        await ph.click("#rdClose")
        await ph.evaluate("h=>{location.hash=h}", "#book/" + ab["id"])
        await ph.click("#bookPage [data-bpread]")
        await ph.wait_for_function("document.getElementById('audEl').currentTime>0.5&&document.querySelectorAll('#audList li').length>3", timeout=15000)
        check(True, "…and the kept audiobook plays, with its chapters")
        await ph.click("#audClose")
        before = (await ph.evaluate(q))
        want = next(b for b in before if b["id"] == eb["id"])["pos"]
        await ph.wait_for_timeout(1500)
        start()
        got = None
        for _ in range(50):
            await ph.wait_for_timeout(500)
            got = json.loads(base("GET", "/api/db")).get("books/" + eb["id"], {}).get("pos")
            if got == want:
                break
        check(got == want, "the place reached offline goes to the computer when it's back (%s)" % got)
        await ph.evaluate("()=>{document.getElementById('moreMenu').open=true;document.getElementById('keptMenu').click()}")
        await ph.wait_for_timeout(400)
        check(await ph.locator("#keptList .kept").count() == 2, "More, Books on this device lists both")
        if shots:
            await ph.screenshot(path=os.path.join(shots, "phone-list.png"))
        await ph.locator("#keptList [data-kdrop]").first.click()
        await ph.wait_for_timeout(400)
        check(await ph.locator("#keptList .kept").count() == 1, "and takes one off again")
        check(not errs, "no page errors on the phone" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    if not (shutil.which("ffmpeg") and shutil.which("espeak-ng")):
        sys.exit(print("skipped: needs ffmpeg and espeak-ng"))
    import urllib.request
    tmp = tempfile.mkdtemp()
    data, port = os.path.join(tmp, "storytime"), free_port()
    env = dict(os.environ, HOME=tmp, XDG_DATA_HOME=tmp, STORYTIME_PORT=str(port))
    from server_build import build
    prog, box = build(os.path.join(tmp, "storytime-server")), {}

    def start():
        box["p"] = subprocess.Popen([prog, "--no-window"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def stop():
        box["p"].terminate(); box["p"].wait(5)

    def token():
        with open(os.path.join(data, "token")) as f:
            return f.read().strip()

    def base(method, path, body=None):
        import http.cookiejar
        jar = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        jar.open("http://127.0.0.1:%d/?t=%s" % (port, token())).read()
        r = urllib.request.Request("http://127.0.0.1:%d%s" % (port, path), method=method, data=json.dumps(body).encode() if body is not None else None, headers={"X-Storytime": "1", "Content-Type": "application/json"})
        return jar.open(r).read().decode()
    start()
    try:
        for _ in range(100):
            if os.path.exists(os.path.join(data, "token")):
                break
            time.sleep(.1)
        time.sleep(.5)
        asyncio.run(main("http://127.0.0.1:%d/?t=%s" % (port, token()), base, data, stop, start, sys.argv[1] if len(sys.argv) > 1 else ""))
    finally:
        stop()
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d problem%s" % (len(problems), "" if len(problems) == 1 else "s"))
    sys.exit(1 if problems else 0)
