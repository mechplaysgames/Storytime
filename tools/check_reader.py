#!/usr/bin/env python3
"""Exercise the reader in the live demo: EPUB, comics (CBZ), PDF, read aloud, look-up,
export, go to, auto-scroll, tap zones, shortcuts and reading time.

usage: check_reader.py [SHOTS_DIR]

Builds its own test books (original text and drawn pages, nothing copyrighted), runs the
demo in Chromium with a stand-in speech voice and a stand-in dictionary, and fails loudly
if anything is off. PDF.js comes from a local pdfjs-dist when one is installed
(PDFJS_DIR, default /opt/npm-tools/node_modules/pdfjs-dist), else from the web.
"""
import asyncio, io, json, os, re, subprocess, sys, tempfile, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_translations import serve  # noqa: E402
from check_accessibility import AUDIT  # noqa: E402

PDFJS_DIR = os.environ.get("PDFJS_DIR", "/opt/npm-tools/node_modules/pdfjs-dist")
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None

WORDS = ("the keeper climbed the stair each evening and wound the great lamp while the gulls "
         "argued below and the sea folded itself against the rocks in long grey sheets").split()


def para(n, seed):
    out = []
    for i in range(n):
        w = WORDS[(seed * 7 + i * 3) % len(WORDS)]
        out.append(w.capitalize() if i == 0 else w)
    return " ".join(out) + "."


def make_epub(path):
    chapters = []
    for c in range(3):
        ps = "".join("<p>%s %s</p>" % (para(28, c * 50 + k), para(22, c * 50 + k + 1)) for k in range(40 if c != 1 else 6))
        chapters.append('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head>'
                        '<body><h2>Chapter %s: The %s Light</h2>%s</body></html>' % (c + 1, ["Harbour", "Lantern", "Winter"][c], ps))
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip")
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        items = "".join('<item id="c%d" href="c%d.xhtml" media-type="application/xhtml+xml"/>' % (i, i) for i in range(3))
        spine = "".join('<itemref idref="c%d"/>' % i for i in range(3))
        z.writestr("OEBPS/content.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
                   '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">test</dc:identifier><dc:title>The Lamp</dc:title><dc:language>en</dc:language></metadata>'
                   '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>%s</manifest><spine>%s</spine></package>' % (items, spine))
        lis = "".join('<li><a href="c%d.xhtml">Chapter %d: The %s Light</a></li>' % (i, i + 1, ["Harbour", "Lantern", "Winter"][i]) for i in range(3))
        z.writestr("OEBPS/nav.xhtml", '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>'
                   '<nav epub:type="toc"><ol>%s</ol></nav></body></html>' % lis)
        for i, c in enumerate(chapters):
            z.writestr("OEBPS/c%d.xhtml" % i, c)


def make_cbz(path, n=25):
    from PIL import Image, ImageDraw
    with zipfile.ZipFile(path, "w") as z:
        for i in range(n):
            im = Image.new("RGB", (600, 900), (40 + i * 7 % 200, 90, 160 - i * 3 % 120))
            d = ImageDraw.Draw(im)
            d.rectangle([30, 30, 570, 870], outline="white", width=6)
            d.text((260, 420), "PAGE %d" % (i + 1), fill="white")
            b = io.BytesIO()
            im.save(b, "PNG")
            # out of order on purpose: pages must be sorted naturally (2 before 10)
            z.writestr("pages/page%d.png" % (i + 1), b.getvalue())
        z.writestr("ComicInfo.xml", '<?xml version="1.0"?><ComicInfo><Series>Harbour Patrol</Series><Number>3</Number>'
                   '<Title>The Night Lamp</Title><Writer>Ada Testwright</Writer><Year>2024</Year><PageCount>%d</PageCount></ComicInfo>' % n)


def make_pdf(path, n=12):
    from reportlab.lib.pagesizes import A5
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path, pagesize=A5)
    for i in range(n):
        c.setFont("Helvetica-Bold", 28)
        c.drawString(60, 400, "PDF page %d" % (i + 1))
        if i in (0, 5, 9):
            key = "s%d" % i
            c.bookmarkPage(key)
            c.addOutlineEntry("Part at page %d" % (i + 1), key, level=0)
        c.showPage()
    c.save()


# a stand-in voice: speaks instantly, reports each word, ends each paragraph after a moment
SPEECH = r"""
(()=>{const voice={voiceURI:'test-voice',name:'Test voice',lang:'en-US',default:true,localService:true};
 const q=[];let busy=false;
 window.__spoken=[];window.__boundaries=0;
 const run=()=>{if(busy||!q.length)return;busy=true;const u=q.shift();window.__spoken.push(u.text);
  const words=[...u.text.matchAll(/\S+/g)].slice(0,3);let k=0;
  const step=()=>{if(!busy)return;if(k<words.length){const m=words[k++];window.__boundaries++;u.onboundary&&u.onboundary({name:'word',charIndex:m.index,charLength:m[0].length});setTimeout(step,15)}
   else{busy=false;u.onend&&u.onend({});run()}};setTimeout(step,10)};
 const ss={getVoices:()=>[voice],speak(u){q.push(u);run()},cancel(){q.length=0;busy=false},pause(){},resume(){},speaking:false,onvoiceschanged:null};
 Object.defineProperty(window,'speechSynthesis',{value:ss,configurable:true});
 window.SpeechSynthesisUtterance=function(t){this.text=t};
 window.__wake=0;try{Object.defineProperty(navigator,'wakeLock',{value:{request:async()=>{window.__wake++;const l=new EventTarget();l.release=async()=>{};return l}},configurable:true})}catch(e){}
})();
"""

DEFINITION = {"en": [{"partOfSpeech": "Noun", "language": "English", "definitions": [
    {"definition": "A tall <a href='/wiki/tower'>tower</a> with a light that guides ships."},
    {"definition": "Someone who keeps watch."}]}]}

fails = []


def audit_ok(where, out):
    bad = {k: v for k, v in out.items() if v}
    check(not bad, "accessibility: %s%s" % (where, (" — " + json.dumps(bad)[:600]) if bad else ""))


def check(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


async def main(url, files):
    from playwright.async_api import async_playwright
    import shutil
    async with async_playwright() as pw:
        chrome = shutil.which("google-chrome") or shutil.which("chromium")
        br = await pw.chromium.launch(**({"executable_path": chrome} if chrome else {}))
        ctx = await br.new_context(viewport={"width": 1280, "height": 820}, accept_downloads=True)
        await ctx.add_init_script("localStorage.setItem('storytime-lang','en');localStorage.setItem('storytime-books-bview','grid');localStorage.setItem('storytime-books-seenver','9.9.9')")
        await ctx.add_init_script(SPEECH)

        async def route(r):
            u = r.request.url
            m = re.search(r"pdfjs-dist@[^/]+/build/(pdf(?:\.worker)?\.min\.mjs)$", u)
            if m:
                if os.path.isdir(PDFJS_DIR):
                    return await r.fulfill(path=os.path.join(PDFJS_DIR, "build", m.group(1)), content_type="text/javascript")
                return await r.continue_()  # no local copy: the real one, from the web
            if "wiktionary.org/api/rest_v1/page/definition/" in u:
                word = u.rsplit("/", 1)[1]
                if word.lower() in ("keeper", "lighthouse"):
                    return await r.fulfill(json=DEFINITION, headers={"access-control-allow-origin": "*"})
                return await r.fulfill(status=404, json={}, headers={"access-control-allow-origin": "*"})
            if u.startswith("https://"):
                return await r.abort()
            return await r.continue_()
        await ctx.route("**/*", route)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(url)
        await pg.wait_for_timeout(2500)

        async def attach(book, path):
            await pg.click('#bgrid .gc[data-id$="%s"]' % book)
            await pg.wait_for_selector("#rdAttach", state="attached")
            await pg.set_input_files("#rdAttach", path)
            await pg.wait_for_function("!document.getElementById('rdOpen').hidden", timeout=20000)
            await pg.click("#rdOpen")
            await pg.wait_for_function("document.getElementById('rdPageInfo').textContent.length>0", timeout=30000)
            await pg.wait_for_timeout(600)

        async def info():
            return await pg.text_content("#rdPageInfo")

        async def close():
            await pg.keyboard.press("Escape")
            await pg.wait_for_timeout(300)
            while not await pg.is_hidden("#reader"):
                await pg.keyboard.press("Escape")
                await pg.wait_for_timeout(200)

        # ---------- EPUB ----------
        await attach("demo-gg", files["epub"])
        check(await pg.evaluate("window.__wake") >= 1, "keeps the screen on when a book opens")
        page_before = await info()
        # read aloud follows word by word
        await pg.keyboard.press("r")
        await pg.wait_for_timeout(700)
        check(await pg.evaluate("window.__boundaries") > 2, "read aloud reports words")
        check(await pg.evaluate("!!(CSS.highlights&&CSS.highlights.get('rd-word'))"), "the spoken word is highlighted")
        check(await pg.get_attribute("#rdSpeak", "aria-pressed") == "true", "read aloud button shows it's on")
        await pg.keyboard.press("r")
        await pg.wait_for_timeout(200)
        check(await pg.evaluate("!(CSS.highlights&&CSS.highlights.get('rd-word'))"), "word highlight clears when reading stops")
        # a voice that fails every time stops with a message instead of racing through the book
        start = await info()
        await pg.evaluate("window.__realSpeak=speechSynthesis.speak;speechSynthesis.speak=u=>setTimeout(()=>u.onerror&&u.onerror({error:'synthesis-failed'}),5);0")
        await pg.keyboard.press("r")
        await pg.wait_for_timeout(800)
        toast = await pg.evaluate("[...document.querySelectorAll('.toast,#toast,[role=status]')].map(e=>e.textContent).join('|')")
        check(await pg.get_attribute("#rdSpeak", "aria-pressed") == "false" and "couldn’t read" in toast and await info() == start,
              "a failing voice stops read aloud with a message, on the same page")
        await pg.evaluate("speechSynthesis.speak=window.__realSpeak;0")
        # sleep timer: end of chapter (chapter 2 is short)
        await pg.keyboard.press("]")
        await pg.wait_for_timeout(800)
        await pg.click("#rdAa")
        await pg.select_option("[data-sleep]", "ch")
        await pg.click("#rdAa")
        await pg.evaluate("window.__spoken=[]")
        await pg.keyboard.press("r")
        await pg.wait_for_function("document.getElementById('rdSpeak').getAttribute('aria-pressed')==='false'", timeout=20000)
        chap = await pg.text_content("#rdChap")
        check("Lantern" in chap, "sleep timer stopped at the end of the chapter (still in chapter 2: %s)" % chap)
        await pg.click("#rdAa")
        await pg.select_option("[data-sleep]", "0")
        await pg.click("#rdAa")
        # go to: percentage and chapter name
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "50%")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(900)
        pct = int((await pg.text_content("#rdPct")).strip("%"))
        check(40 <= pct <= 60, "go to 50%% lands near half way (%d%%)" % pct)
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "winter")
        await pg.wait_for_timeout(200)
        check("Winter" in await pg.text_content("#rdPop"), "go to finds a chapter by name")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(900)
        check("Winter" in await pg.text_content("#rdChap"), "go to opens that chapter")
        # chapter keys
        await pg.keyboard.press("[")
        await pg.wait_for_timeout(800)
        check("Lantern" in await pg.text_content("#rdChap"), "[ goes back a chapter")
        await pg.keyboard.press("[")
        await pg.wait_for_timeout(800)
        # tap zones: reversed, the left side goes forward
        before = await info()
        await pg.click("#rdAa")
        await pg.click('[data-tap="reverse"]')
        await pg.click("#rdAa")
        box = await pg.locator("#rdStage").bounding_box()
        await pg.mouse.click(box["x"] + 30, box["y"] + box["height"] / 2)
        await pg.wait_for_timeout(500)
        after = await info()
        check(before != after and re.match(r"Pages? (2|3)", after), "reversed tap zones: left side turns forward (%s → %s)" % (before, after))
        await pg.click("#rdAa")
        await pg.click('[data-tap="normal"]')
        await pg.click("#rdAa")
        # look up a word: select it and press Define
        await pg.evaluate("""()=>{const host=document.querySelector('#rdStage .rdhost'),root=host.shadowRoot;
          const w=document.createTreeWalker(root.querySelector('.flow'),NodeFilter.SHOW_TEXT);let n;
          while((n=w.nextNode())){const i=n.nodeValue.indexOf('keeper');if(i>=0){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+6);
            const rc=r.getBoundingClientRect();if(rc.width&&rc.left>0&&rc.right<innerWidth){const s=root.getSelection?root.getSelection():getSelection();s.removeAllRanges();s.addRange(r);return}}}}""")
        await pg.dispatch_event("#rdStage", "pointerup")
        await pg.wait_for_selector("#rdPop [data-define]", timeout=3000)
        await pg.click("#rdPop [data-define]")
        await pg.wait_for_selector("#rdPop .rddef ol", timeout=5000)
        txt = await pg.text_content("#rdPop")
        check("tower" in txt and "<a" not in txt and "Wiktionary" in txt, "Define shows the definition as plain text, with links")
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "define.png"))
        await pg.keyboard.press("Escape")
        # highlight something, then export
        await pg.evaluate("""()=>{const root=document.querySelector('#rdStage .rdhost').shadowRoot;const p=[...root.querySelectorAll('p')].find(p=>{const r=p.getBoundingClientRect();return r.width&&r.left>0&&r.right<innerWidth});
          const r=document.createRange();r.selectNodeContents(p.firstChild);r.setEnd(p.firstChild,40);const s=root.getSelection?root.getSelection():getSelection();s.removeAllRanges();s.addRange(r)}""")
        await pg.dispatch_event("#rdStage", "pointerup")
        await pg.wait_for_selector('#rdPop [data-hlc="y"]')
        await pg.click('#rdPop [data-hlc="y"]')
        await pg.wait_for_timeout(300)
        await pg.keyboard.press("n")
        await pg.wait_for_selector('[data-exp="md"]')
        async with pg.expect_download() as dl:
            await pg.click('[data-exp="md"]')
        d = await dl.value
        body = open(await d.path(), encoding="utf-8").read()
        check(d.suggested_filename.endswith("highlights.md") and body.startswith("# ") and "\n> " in body and "## Chapter" in body,
              "highlights export as Markdown (%s)" % d.suggested_filename)
        await pg.keyboard.press("n")
        # auto-scroll
        await pg.keyboard.press("a")
        await pg.wait_for_timeout(200)
        check(await pg.is_visible("#rdAuto"), "A starts auto-scroll")
        await pg.click("#rdAutoFast")
        check((await pg.text_content("#rdAutoSpd")).strip() == "5", "auto-scroll gets faster")
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "auto.png"))
        await pg.keyboard.press("a")
        check(await pg.is_hidden("#rdAuto"), "A stops auto-scroll")
        # accessibility of the new pieces: settings, auto-scroll bar, shortcuts, go to
        await pg.keyboard.press("a")
        await pg.wait_for_timeout(500)  # the bars fade out
        audit_ok("auto-scroll bar", await pg.evaluate(AUDIT))
        await pg.keyboard.press("a")
        await pg.wait_for_timeout(400)
        await pg.click("#rdAa")
        audit_ok("reader settings", await pg.evaluate(AUDIT))
        for th in ("sepia", "gray", "night"):
            await pg.click('[data-pt="%s"]' % th)
            await pg.wait_for_timeout(300)
            audit_ok("reader settings, %s page" % th, await pg.evaluate(AUDIT))
        await pg.click('[data-pt="paper"]')
        await pg.click("#rdAa")
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "1")
        audit_ok("go to", await pg.evaluate(AUDIT))
        await pg.keyboard.press("Escape")
        # shortcuts
        await pg.keyboard.press("?")
        audit_ok("shortcuts", await pg.evaluate(AUDIT))
        check(await pg.is_visible("#rdKeys") and "Auto-scroll" in await pg.text_content("#rdKeys"), "? lists the shortcuts")
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "keys.png"))
        await pg.keyboard.press("Escape")
        check(await pg.is_hidden("#rdKeys") and await pg.is_visible("#reader"), "Esc closes the shortcuts, not the book")
        # dyslexia font
        await pg.click("#rdAa")
        await pg.click('[data-font="dyslexic"]')
        await pg.click("#rdAa")
        ff = await pg.evaluate("getComputedStyle(document.querySelector('#rdStage .rdhost').shadowRoot.querySelector('.flow')).fontFamily")
        check("OpenDyslexic" in ff, "OpenDyslexic can be chosen (%s)" % ff[:40])
        await pg.click("#rdAa")
        await pg.click('[data-font="literata"]')
        await pg.click("#rdAa")
        await close()

        # ---------- comic (CBZ) ----------
        await attach("demo-oz", files["cbz"])
        check(await info() == "Pages 1–2 of 25", "a comic opens at its first spread (%s)" % await info())
        check(await pg.is_hidden("#rdSpeak") and await pg.is_hidden('[data-panel="search"]'), "comics hide read aloud and search")
        imgs = await pg.evaluate("[...document.querySelector('#rdStage .rdhost').shadowRoot.querySelectorAll('.pg img')].filter(i=>i.complete&&i.naturalWidth).length")
        check(imgs == 20, "the first 20 comic pages are loaded (%d)" % imgs)
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(500)
        check(await info() == "Pages 3–4 of 25", "arrow turns to the next spread (%s)" % await info())
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "23")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(1200)
        check("23" in await info(), "go to page 23 (%s)" % await info())
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "comic.png"))
        await close()

        # ---------- PDF ----------
        await attach("demo-ti", files["pdf"])
        await pg.wait_for_function("[...document.querySelector('#rdStage .rdhost').shadowRoot.querySelectorAll('.pg img')].filter(i=>i.src).length>=12", timeout=30000)
        check(await info() == "Pages 1–2 of 12", "a PDF opens at its first spread (%s)" % await info())
        await pg.keyboard.press("t")
        await pg.wait_for_timeout(300)
        toc = await pg.text_content("#rdPanelBody")
        check("Part at page 6" in toc, "the PDF's own outline becomes the contents")
        await pg.click('#rdPanelBody button:has-text("Part at page 10")')
        await pg.wait_for_timeout(800)
        check("10" in await info(), "an outline entry opens its page (%s)" % await info())
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "pdf.png"))
        await close()

        # ---------- a comic added as a new book, with its details ----------
        await pg.set_input_files("#ebMany", files["cbz"])
        await pg.wait_for_function("[...document.querySelectorAll('.toast,#toast,[role=status]')].some(e=>/Night Lamp/.test(e.textContent))", timeout=20000)
        made = await pg.evaluate("""(async()=>{const db=await claude.use('db');const all=await db.collection('books').get();
          const d=all.docs.map(x=>x.data()).find(b=>b.title==='The Night Lamp');return d&&{a:d.author,y:d.year,p:d.pages,s:d.series,f:d.file&&d.file.type,c:!!d.cover}})()""")
        check(made and made["a"] == "Ada Testwright" and made["f"] == "cbz" and made["c"] and made["p"] == 25,
              "a comic is added with its ComicInfo details, cover and file (%s)" % json.dumps(made))

        # ---------- reading time ----------
        sess_before = await pg.evaluate("(async()=>{const db=await claude.use('db');const d=await db.doc('books/demo-gg').get();return (d.data().sessions||[]).length})()")
        await pg.clock.install()
        await pg.click('#bgrid .gc[data-id$="demo-gg"]')
        await pg.click("#rdOpen")
        await pg.clock.run_for(3000)
        for _ in range(9):  # 9 × 15 s = 2¼ minutes of steady reading
            await pg.keyboard.press("ArrowRight")
            await pg.clock.run_for(15000)
        await pg.keyboard.press("Escape")
        await pg.clock.run_for(2000)
        sess = await pg.evaluate("(async()=>{const db=await claude.use('db');const d=await db.doc('books/demo-gg').get();return d.data().sessions||[]})()")
        last = sess[-1] if sess else {}
        check(len(sess) > sess_before and last.get("r") == 1 and last.get("m", 0) >= 2, "time in the reader is logged as a reading session (%s)" % json.dumps(last))

        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    files = {"epub": os.path.join(tmp, "The Lamp.epub"), "cbz": os.path.join(tmp, "Test Comic.cbz"), "pdf": os.path.join(tmp, "Test.pdf")}
    make_epub(files["epub"])
    make_cbz(files["cbz"])
    make_pdf(files["pdf"])
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
    site = os.path.join(tmp, "site")
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "make_site.py"), site], check=True, stdout=subprocess.DEVNULL)
    srv, url = serve(site)
    try:
        asyncio.run(main(url if url.endswith("demo/") else url + "demo/", files))
    finally:
        srv.shutdown()
    print("\n%d problem%s" % (len(fails), "" if len(fails) == 1 else "s"))
    sys.exit(1 if fails else 0)
