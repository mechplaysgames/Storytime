#!/usr/bin/env python3
"""Check opening and using books that aren't perfect, with the real server: damaged and oddly made EPUBs,
text files saved in other ways, comics, PDFs, audiobooks that don't load, and books closed while opening.

usage: check_opening.py   (needs playwright, go, pillow and reportlab; the audiobook part also needs ffmpeg,
and the PDF part tools/fetch_fonts.py's copy of PDF.js in fonts/). check_desktop.py runs this too.
"""
import asyncio, io, os, re, shutil, subprocess, sys, tempfile, time, zipfile
if any(a in ('-h', '--help') for a in sys.argv[1:]):
    sys.exit(print(__doc__))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_desktop import check, free_port, problems  # noqa: E402
from check_reader import SPEECH  # noqa: E402

CONT = ('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
        '<rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
PAGE = '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"%s><head><title>c</title></head><body>%s</body></html>'
LINE = "The keeper climbed the stair each evening and wound the great lamp while the gulls argued below and the sea folded itself against the rocks. "


def paras(n):
    return "".join("<p>%s%d.</p>" % (LINE * 3, i) for i in range(n))


def epub(path, title, docs, lang="en", toc=None, extra=()):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", CONT)
        items = "".join('<item id="i%d" href="%s" media-type="application/xhtml+xml"/>' % (i, n) for i, (n, _) in enumerate(docs))
        for k, (n, t, b) in enumerate(extra):
            items += '<item id="x%d" href="%s" media-type="%s"/>' % (k, n, t)
            z.writestr("O/" + n, b)
        z.writestr("O/c.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
                   '<dc:title>%s</dc:title><dc:creator>Ada Testwright</dc:creator><dc:language>%s</dc:language></metadata><manifest>'
                   '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>%s</manifest><spine>%s</spine></package>'
                   % (title, lang, items, "".join('<itemref idref="i%d"/>' % i for i in range(len(docs)))))
        toc = toc or [(n, "Ch %d" % (i + 1)) for i, (n, _) in enumerate(docs)]
        z.writestr("O/nav.xhtml", PAGE % ("", '<nav epub:type="toc"><ol>%s</ol></nav>' % "".join('<li><a href="%s">%s</a></li>' % t for t in toc)))
        for n, b in docs:
            z.writestr("O/" + n, b if isinstance(b, bytes) or b.startswith("<!") or b.startswith("<html") else PAGE % ("", b))
    return path


def damage(path, name):
    """Spoil the packed bytes of one file in a zip."""
    with zipfile.ZipFile(path) as z:
        i = z.getinfo(name)
    with open(path, "r+b") as f:
        f.seek(i.header_offset + 30 + len(name) + 4)
        f.write(b"\xff" * min(i.compress_size - 4, 400))


def cbz(path, n, w=600, h=900):
    from PIL import Image, ImageDraw
    with zipfile.ZipFile(path, "w") as z:
        for i in range(n):
            im, f = Image.new("RGB", (w, h), "white"), io.BytesIO()
            d = ImageDraw.Draw(im)
            d.rectangle((10, 10, w - 10, h - 10), outline="black", width=6)
            d.text((w // 2, h // 2), "page %d" % (i + 1), fill="black")
            im.save(f, "PNG")
            z.writestr("p%03d.png" % (i + 1), f.getvalue())
    return path


def pdf(path, n=45):
    from reportlab.lib.pagesizes import A5
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path, pagesize=A5)
    c.setTitle("Lantern Papers")
    for i in range(n):
        c.setFont("Helvetica", 14)
        c.drawString(60, 400, "Page %d has a silver" % (i + 1))
        c.drawString(60, 380, "lantern hanging in it.")
        if i in (0, 3, 9, 15, 25):
            c.bookmarkPage("s%d" % i)
            c.addOutlineEntry("Part at %d" % (i + 1), "s%d" % i, level=0 if i == 0 else 1)
        c.showPage()
    c.save()
    return path


def m4b(path, d, title, secs, n):
    meta = os.path.join(d, "meta.txt")
    with open(meta, "w") as f:
        f.write(";FFMETADATA1\ntitle=%s\nartist=Ada Testwright\nalbum=%s\n" % (title, title))
        for i in range(n):
            f.write("[CHAPTER]\nTIMEBASE=1/1000\nSTART=%d\nEND=%d\ntitle=Bit %d\n" % (i * secs * 1000 // n, (i + 1) * secs * 1000 // n, i + 1))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=200:duration=%d:sample_rate=22050" % secs, "-i", meta,
                    "-map", "0:a", "-map_metadata", "1", "-map_chapters", "1", "-c:a", "aac", "-b:a", "32k", path], check=True)
    return path


# the page keeps its workings to itself: this hands the ones the checks look at to the test
LAST = "queueMicrotask(()=>{if(I18N.needsFonts)rdLoadFonts()});"
HOOK = LAST + ";window.__T={RD,AU,RS,get books(){return books},put,openReader,openAudio,closeReader,closeAudio,cvGo};"


async def main(url, d):
    from playwright.async_api import async_playwright
    p = lambda n: os.path.join(d, n)  # noqa: E731
    svg = '<svg xmlns="http://www.w3.org/2000/svg">' + "".join('<rect x="%d" y="%d"/>' % (i * 7 % 97, i * 13 % 89) for i in range(300)) + "</svg>"
    files = [
        epub(p("a.epub"), "Percent", [("a.xhtml", paras(2)), ("b.xhtml", '<p>Before <a href="100%.html">a link</a>.</p>' + paras(2)), ("c.xhtml", paras(2))]),
        epub(p("b.epub"), "Broken Picture", [("a.xhtml", paras(2)), ("b.xhtml", '<p>Text beside.</p><p><img src="i.svg" alt="x"/></p>' + paras(2)), ("c.xhtml", paras(2))], extra=[("i.svg", "image/svg+xml", svg)]),
        epub(p("c.epub"), "Broken Chapter", [("a.xhtml", paras(2)), ("b.xhtml", paras(9)), ("c.xhtml", "<p>All is well.</p>")]),
        epub(p("d.epub"), "Old Letters", [("a.xhtml", ('<?xml version="1.0" encoding="iso-8859-1"?>' + PAGE % ("", "<p>Café naïve.</p>")).encode("latin-1")),
                                          ("b.xhtml", '<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body><p>Visible&nbsp;words.</p></body></html>')]),
        epub(p("e.epub"), "No Paragraphs", [("a.xhtml", '<div>First line.</div><p>Main<a epub:type="noteref" href="#n1">1</a>.</p><aside epub:type="footnote" id="n1"><p>Hidden note.</p></aside>'),
                                            ("n.xhtml", '<aside epub:type="footnote" id="z"><p>A note on its own page.</p></aside>')]),
        epub(p("f.epub"), "One File", [("a.xhtml", "".join('<h2 id="c%d">Part %d</h2>%s' % (i, i, paras(14)) for i in range(1, 5)))], toc=[("a.xhtml#c%d" % i, "Part %d" % i) for i in range(1, 5)]),
        epub(p("g.epub"), "Deutsch", [("a.xhtml", "<p>Lebensversicherung.</p>")], lang="ger"),
        epub(p("h.epub"), "Arabic", [("a.xhtml", "<p>مرحبا بالعالم.</p>")], lang="ar"),
        epub(p("i.epub"), "Long One", [("%s.xhtml" % c, paras(30)) for c in "abc"]),
        epub(p("j.epub"), "Short Two", [("%s.xhtml" % c, paras(30)) for c in "ab"]),
        cbz(p("Lamp Comic.cbz"), 45), cbz(p("Tall Comic.cbz"), 4, 600, 1800)]
    damage(p("b.epub"), "O/i.svg")
    damage(p("c.epub"), "O/b.xhtml")
    with open(p("Windows Text.txt"), "wb") as f:
        f.write(("It’s a café.\n\n" + LINE).encode("cp1252"))
    with open(p("Line Text.txt"), "w") as f:
        f.write("\n".join([LINE] * 12) + "\n\n" + "\n".join([LINE] * 12))
    files += [p("Windows Text.txt"), p("Line Text.txt")]
    haspdf, hasaud = os.path.exists(os.path.join(ROOT, "fonts", "pdf-min.mjs")), bool(shutil.which("ffmpeg"))
    if haspdf:
        files.append(pdf(p("Lantern Papers.pdf")))
    if hasaud:
        files += [m4b(p("a.m4b"), d, "Four Bits", 600, 4), m4b(p("b.m4b"), d, "Many Bits", 300, 300)]
    async with async_playwright() as pw:
        chrome = shutil.which("google-chrome") or shutil.which("chromium")
        br = await pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"], **({"executable_path": chrome} if chrome else {}))
        cx = await br.new_context(viewport={"width": 1200, "height": 850}, locale="en-US")
        await cx.add_init_script("localStorage.setItem('storytime-lang','en');localStorage.setItem('storytime-books-seenver','9.9.9')")
        await cx.add_init_script(SPEECH)
        slow = {}

        async def route(r):
            u = r.request.url
            if u.startswith("https://"):
                return await r.abort()
            for k, v in list(slow.items()):
                if k in u:
                    if v == "fail":
                        return await r.abort()
                    await asyncio.sleep(v)
            if r.request.resource_type == "document":
                q = await r.fetch()
                t = await q.text()
                assert t.count(LAST) == 1
                return await r.fulfill(response=q, body=t.replace(LAST, HOOK))
            await r.continue_()
        await cx.route("**/*", route)
        pg = await cx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(url)
        await pg.wait_for_function("window.__T", timeout=20000)
        await pg.wait_for_timeout(1500)
        await pg.set_input_files("#ebMany", files)
        await pg.wait_for_function("n=>[...__T.books.values()].filter(b=>b.file).length>=n", arg=len(files), timeout=60000)
        ids = await pg.evaluate("Object.fromEntries([...__T.books].map(([k,b])=>[b.title,k]))")
        wait = pg.wait_for_timeout
        js = pg.evaluate

        async def open_(t, ms=700):
            await js("i=>{__T.openReader(i)}", ids[t])
            await wait(ms)

        async def key(k, ms=500):
            await pg.keyboard.press(k)
            await wait(ms)

        async def shut():
            await js("document.activeElement&&document.activeElement.blur();__T.closeReader()")
            await wait(200)

        async def book(t):
            return await js("i=>JSON.parse(JSON.stringify(__T.books.get(i)))", ids[t])
        text = lambda: js("document.querySelector('.rdhost').shadowRoot.querySelector('.flow').textContent")  # noqa: E731
        info = lambda: js("rdChap.textContent+' | '+rdPageInfo.textContent")  # noqa: E731
        IN = "document.querySelector('.rdhost').shadowRoot"

        # ---- damaged and oddly made books ----
        for t, want in (("Percent", "Before a link."), ("Broken Picture", "Text beside."), ("Broken Chapter", "damaged")):
            await open_(t)
            await key("]")
            two = await text()
            await key("]")
            three = await info()
            await key("/", 100)
            await pg.fill("#rdFind", "keeper" if t != "Broken Chapter" else "well")
            await pg.keyboard.press("Enter")
            await wait(500)
            found = await pg.locator("#rdFindRes [data-find]").count()
            await shut()
            check(want in two and "Ch 3" in three and found > 0, "%s: the rest of the book can still be read and searched (%s, %d found)" % (t, three, found))
        await open_("Old Letters")
        a = await text()
        await key("]")
        b = await text()
        await shut()
        check(a == "Café naïve." and "Visible" in b, "a chapter in an older encoding, and one with an empty title, show their words (%r, %r)" % (a, b))
        await open_("No Paragraphs")
        await js("window.__spoken.length=0")
        await key("r", 2000)
        said = await js("window.__spoken.join('|')")
        h = await js(IN + ".querySelector('aside').getBoundingClientRect().height")
        await shut()
        check(said == "First line.|Main1.|A note on its own page." and h > 5, "read aloud reads text that isn't in paragraphs, and not footnotes that aren't shown (%s)" % said)
        await open_("One File")
        seen = []
        for _ in range(12):
            seen.append((await info()).split(" | ")[0])
            await key("ArrowRight", 120)
        await shut()
        check(sorted(set(seen)) == seen[0:1] + sorted(set(seen) - {"Part 1"}) and len(set(seen)) >= 3 and seen == sorted(seen), "chapters kept in one file are named as you reach them (%s)" % sorted(set(seen)))
        await open_("Deutsch")
        a = await js(IN + ".querySelector('p').matches(':lang(de)')")
        await shut()
        await open_("Arabic")
        b = await js("getComputedStyle(%s.querySelector('p')).direction" % IN)
        await shut()
        check(a and b == "rtl", "a book is in its own language, and reads its own way")
        await open_("Windows Text")
        a = await text()
        await shut()
        await open_("Line Text")
        b = await js(IN + ".querySelectorAll('.flow p').length")
        await shut()
        check(a.startswith("It’s a café.") and b == 24, "text files: Windows letters, and a paragraph on each line (%r, %d)" % (a[:14], b))

        # ---- closed, or changed for another, while still opening ----
        f = (await book("Long One"))["file"]["id"]
        slow[f] = 1.5
        await open_("Long One", 200)
        await pg.keyboard.press("Escape")
        await open_("Short Two", 2500)
        got = await js("[rdTitle.textContent,__T.RD.doc.spine.length]")
        await shut()
        check(got == ["Short Two", 2], "a book closed while it was opening doesn't come up inside the next one (%s)" % got)
        slow.clear()

        # ---- comics ----
        pi = lambda: pg.text_content("#rdPageInfo")  # noqa: E731
        await open_("Lamp Comic")
        await js("__T.cvGo(30)")
        await wait(400)
        await key("Home")
        a = await pi()
        await key("End")
        b = await pi()
        await key("Backspace")
        await key("Home")
        check(a == "Page 1 of 45" and b.endswith("45 of 45"), "Home and End go to the ends of a comic (%s, %s)" % (a, b))
        await js("__T.RS.auto=10")
        await key("a", 6000)
        await key("a")
        a = await pi()
        await shut()
        check(a != "Page 1 of 45", "auto-scroll turns a comic's pages (%s)" % a)
        await js("__T.RS.cfit='width';__T.RS.clayout='single'")
        await open_("Tall Comic")
        await pg.mouse.dblclick(600, 400)
        await wait(400)
        for _ in range(30):
            await pg.mouse.wheel(0, 400)
        await wait(200)
        gap = await js("(()=>{const c=__T.RD.cv;return [c.z,Math.round(c.box.getBoundingClientRect().bottom-c.el.getBoundingClientRect().bottom)]})()")
        await shut()
        await js("__T.RS.cfit='page';__T.RS.clayout='auto'")
        check(gap[0] > 2 and abs(gap[1]) <= 2, "zoomed in with Fit width, the bottom of a tall page can be reached (%s)" % gap)

        # ---- PDFs ----
        if haspdf:
            await open_("Lantern Papers", 2000)
            await js("__T.cvGo(17)")
            await wait(600)
            a = await info()
            await key("/", 200)
            await pg.fill("#rdFind", "silver lantern", timeout=3000)
            await pg.keyboard.press("Enter")
            await wait(1200)
            n = await pg.locator("#rdFindRes [data-find]").count()
            await js("document.activeElement.blur();__T.cvGo(0)")
            await wait(900)
            await js("(()=>{const L=document.querySelector('.textLayer'),s=getSelection(),r=document.createRange();r.setStart(L,0);r.setEnd(L,L.childNodes.length);s.removeAllRanges();s.addRange(r)})()")
            await pg.click("#rdPop [data-hlc=y]")
            await wait(300)
            q = (await book("Lantern Papers"))["hl"][0]["q"]
            await shut()
            await open_("Lantern Papers", 2000)
            await js("__T.cvGo(0)")
            await wait(900)
            m = await js("[...document.querySelectorAll('.textLayer mark.hl')].map(x=>x.textContent).join('')")
            await shut()
            check(a.startswith("Part at 16 | "), "a PDF's chapters inside a part are listed, and the right one is named (%s)" % a)
            check(n == 45, "/ searches a PDF, and finds words split over two lines (%d)" % n)
            check(q == "Page 1 has a silver lantern hanging in it." and m.startswith("Page 1") and m.endswith("in it."), "a PDF highlight keeps its spaces and is still there next time (%r, %r)" % (q, m))
        else:
            print("skip the PDF checks (no PDF.js: run tools/fetch_fonts.py fonts)")

        # ---- audiobooks ----
        if hasaud:
            async def listen(ms):
                await js("i=>{__T.openAudio(i)}", ids["Four Bits"])
                await wait(ms)
            await listen(1200)
            await js("audEl.currentTime=320")
            await wait(300)
            await js("__T.closeAudio()")
            await wait(300)
            f = (await book("Four Bits"))["file"]["id"]
            places = []
            for v, ms in (("fail", 1000), (2, 200)):
                slow[f] = v
                await listen(ms)
                await js("__T.closeAudio()")
                await wait(300)
                places.append((await book("Four Bits")).get("apos"))
                slow.clear()
            check(all(x and abs(x - 320) <= 2 for x in places), "closing an audiobook that hasn't loaded keeps your place (%s)" % places)
            await wait(2200)
            await listen(1200)
            await pg.select_option("#audSleep", "ch")
            await pg.click("#audNextCh")
            await wait(5200)
            check(not await js("audEl.paused"), "skipping on with the timer set to the end of the chapter doesn't stop it at once")
            await js("__T.AU.sleepCh=-1;__T.AU.sleepAt=Date.now()-1")
            await wait(1200)
            await js("audPlay.click()")
            await wait(200)
            await js("audPlay.click()")
            await wait(4300)
            check(await js("!audEl.paused&&audEl.volume===1"), "playing on after the sleep timer's fade stays playing, at full volume")
            await js("__T.closeAudio()")
            await js("i=>{__T.openAudio(i)}", ids["Many Bits"])
            await wait(1200)
            n = await js("__T.AU.ch.length")
            await js("__T.closeAudio()")
            check(n == 300, "an audiobook with more than 255 chapters lists them all (%d)" % n)
        else:
            print("skip the audiobook checks (no ffmpeg)")
        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    data, port = os.path.join(tmp, "storytime"), free_port()
    from server_build import build
    prog = build(os.path.join(tmp, "storytime-server"))
    srv = subprocess.Popen([prog, "--no-window"], env=dict(os.environ, HOME=tmp, XDG_DATA_HOME=tmp, STORYTIME_PORT=str(port)), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if os.path.exists(os.path.join(data, "token")):
                break
            time.sleep(.1)
        time.sleep(.5)
        with open(os.path.join(data, "token")) as f:
            token = f.read().strip()
        files = os.path.join(tmp, "books")
        os.makedirs(files)
        asyncio.run(main("http://127.0.0.1:%d/?t=%s" % (port, token), files))
    finally:
        srv.terminate()
        srv.wait(5)
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d problem%s" % (len(problems), "" if len(problems) == 1 else "s"))
    sys.exit(1 if problems else 0)
