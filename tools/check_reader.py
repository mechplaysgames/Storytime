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
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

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


def make_messy_epub(path):
    """A book made the way converters make them: every paragraph a class, titles that are only big bold text,
    scene breaks as * * *, a little picture, a classed empty line and a blank line."""
    css = (".calibre1{font-size:1.67em;font-weight:bold;text-align:center;margin:2em 0}"
           ".calibre2{text-indent:1.2em;margin:0}.cen,.dedication p{text-align:center}"
           ".sc1{font-variant:small-caps}.ital{font-style:italic}.space-break{margin-top:2em}")
    body = ('<p class="calibre1">CHAPTER ONE</p><p class="calibre2">%s</p><p class="calibre2">%s</p>'
            '<p class="calibre2 cen">* * *</p><p class="calibre2">%s</p><p class="calibre2">\u00a0</p><p class="calibre2">%s</p>'
            '<div class="cen"><img src="orn.png" alt=""/></div><p class="calibre2"><span class="sc1">Morning</span> came %s</p>'
            '<p class="space-break"></p><p class="calibre2">%s</p><p class="calibre2 ital">The end of it all.</p>'
            '<p class="calibre2" style="text-align:right">Signed, a friend</p>') % tuple(para(20, k) for k in range(6))
    page = ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title>'
            '<link rel="stylesheet" href="style.css"/></head><body>%s</body></html>' % body)
    png = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                        "1f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082")
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip")
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr("OEBPS/content.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">'
                   '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">messy</dc:identifier><dc:title>Messy</dc:title><dc:language>en</dc:language></metadata>'
                   '<manifest><item id="css" href="style.css" media-type="text/css"/><item id="o" href="orn.png" media-type="image/png"/>'
                   '<item id="c0" href="c0.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c0"/></spine></package>')
        z.writestr("OEBPS/style.css", css)
        z.writestr("OEBPS/orn.png", png)
        z.writestr("OEBPS/c0.xhtml", page)


def make_cbz(path, n=25):
    from PIL import Image, ImageDraw
    with zipfile.ZipFile(path, "w") as z:
        for i in range(n):
            wide = i == 9
            im = Image.new("RGB", (1200, 900) if wide else (600, 900), (40 + i * 7 % 200, 90, 160 - i * 3 % 120))
            d = ImageDraw.Draw(im)
            d.rectangle([30, 30, im.width - 30, 870], outline="white", width=6)
            if i == 0:  # a scan with wide white borders
                im = Image.new("RGB", (600, 900), "white")
                d = ImageDraw.Draw(im)
                d.rectangle([120, 150, 480, 750], fill=(160, 40, 60))
            d.text((260, 420), "PAGE %d" % (i + 1), fill="white")
            b = io.BytesIO()
            im.save(b, "PNG")
            # out of order on purpose: pages must be sorted naturally (2 before 10)
            z.writestr("pages/page%d.png" % (i + 1), b.getvalue())
        z.writestr("ComicInfo.xml", '<?xml version="1.0"?><ComicInfo><Series>Harbour Patrol</Series><Number>3</Number>'
                   '<Title>The Night Lamp</Title><Writer>Ada Testwright</Writer><Year>2024</Year><PageCount>%d</PageCount></ComicInfo>' % n)


def make_spreads_cbz(path):
    """12 full-bleed pages: page 3 and 4 are two halves of one picture, page 8 is one wide picture, and the
    comic's ComicInfo.xml calls page 11 a double page."""
    from PIL import Image, ImageDraw
    import random

    def art(w, h, seed):
        r = random.Random(seed)
        im = Image.new("RGB", (w, h), (r.randrange(60, 200), r.randrange(60, 200), r.randrange(60, 200)))
        d = ImageDraw.Draw(im)
        for _ in range(140):
            x, y, sz = r.randrange(-50, w), r.randrange(-50, h), r.randrange(20, 160)
            d.ellipse([x, y, x + sz, y + sz * r.uniform(.5, 2)], fill=(r.randrange(256), r.randrange(256), r.randrange(256)))
        return im
    pages = []
    for i in range(12):
        if i == 2:
            whole = art(1200, 900, 99)
            pages += [whole.crop((0, 0, 600, 900)), whole.crop((600, 0, 1200, 900))]
        elif i == 3:
            continue
        else:
            pages.append(art(1200 if i == 7 else 600, 900, i))
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
        for i, im in enumerate(pages):
            b = io.BytesIO()
            im.save(b, "JPEG", quality=90)
            z.writestr("%02d.jpg" % i, b.getvalue())
        z.writestr("ComicInfo.xml", '<?xml version="1.0"?><ComicInfo><Series>Spread Test</Series><Number>1</Number>'
                   '<Pages><Page Image="0" Type="FrontCover"/><Page Image="10" DoublePage="True"/></Pages></ComicInfo>')


def make_pdf(path, n=12):
    from reportlab.lib.pagesizes import A5
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path, pagesize=A5)
    for i in range(n):
        c.setFont("Helvetica-Bold", 28)
        c.drawString(60, 400, "PDF page %d" % (i + 1))
        c.setFont("Helvetica", 12)
        c.drawString(60, 360, "The brass lantern on this page glows. Number %d of twelve." % (i + 1))
        if i == 6:
            c.drawString(60, 330, "Only here: the quartz owl.")
        if i in (0, 5, 9):
            key = "s%d" % i
            c.bookmarkPage(key)
            c.addOutlineEntry("Part at page %d" % (i + 1), key, level=0)
        c.showPage()
    c.save()


# a tiny offline dictionary, the shape tools/build_dictionary.py makes
OFFLINE_DICT = __import__("gzip").compress(json.dumps({"v": "test", "d": ["a person who looks after a lighthouse", "to hold on to something"],
    "e": {"0": "the keeper trimmed the wick"}, "w": {"keeper": "n0", "keep": "v1", "keeps": "n0"}, "f": {"kept": "keep"}}).encode())
WIKI_ASKED = []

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
            if u.endswith("/fonts/dict-en.gz"):
                return await r.fulfill(body=OFFLINE_DICT, content_type="application/gzip")
            if "wiktionary.org/api/rest_v1/page/definition/" in u:
                WIKI_ASKED.append(u)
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
        pg.on("pageerror", lambda e: errs.append(str(e) + " @ " + (getattr(e, "stack", "") or "")[:600].replace("\n", " | ")))
        await pg.goto(url)
        await pg.wait_for_timeout(2500)
        # covers that aren't book-shaped are shown whole, on a blur of themselves
        await pg.evaluate("document.querySelector('#bgrid .gc[data-id$=\"demo-huck\"]').scrollIntoView()")
        await pg.wait_for_timeout(800)
        shape = await pg.evaluate("""()=>{const q=id=>document.querySelector('#bgrid .gc[data-id$="'+id+'"] .cv');const h=q('demo-huck'),c=q('demo-cotw');
          return {huck:h&&h.classList.contains('fit'),fitImg:h&&getComputedStyle(h.querySelector('img')).objectFit,cotw:c&&c.classList.contains('fit')}}""")
        check(shape["huck"] and shape["fitImg"] == "contain" and shape["cotw"] is False, "a squarish cover is shown whole, a book-shaped one fills its space (%s)" % shape)

        async def attach(book, path):
            await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
            await pg.wait_for_selector('#bgrid .gc[data-id$="%s"]' % book, state="visible")
            await pg.click('#bgrid .gc[data-id$="%s"]' % book)
            await pg.click("#bookPage [data-bpedit]")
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

        async def fullscreen(kind):
            """full screen shows only the page; the bars lie over it when asked for, and go again"""
            look = """()=>{const r=e=>document.querySelector(e).getBoundingClientRect(),st=r('#rdStage'),o=e=>+getComputedStyle(document.querySelector(e)).opacity;
              return {el:!!document.fullscreenElement,full:reader.classList.contains('full'),bare:reader.classList.contains('bare'),w:Math.round(st.width),h:Math.round(st.height),W:innerWidth,H:innerHeight,
                top:o('.rdtop'),bot:o('.rdbot'),nav:getComputedStyle(document.getElementById('rdNextBtn')).display}}"""
            W, H = pg.viewport_size["width"], pg.viewport_size["height"]
            await pg.mouse.move(W / 2, H / 2)
            await pg.keyboard.press("f")
            await pg.wait_for_timeout(1200)
            a = await pg.evaluate(look)
            check(a["el"] and a["full"] and a["bare"] and a["top"] == 0 and a["bot"] == 0 and a["nav"] == "none" and a["w"] == a["W"] and a["h"] == a["H"],
                  "%s: full screen shows only the page (%s)" % (kind, a))
            if SHOTS:
                await pg.screenshot(path=os.path.join(SHOTS, "full-%s.png" % kind))
            where = await info()
            await pg.mouse.click(a["W"] / 2, a["H"] / 2)
            await pg.wait_for_timeout(700)
            b = await pg.evaluate(look)
            check(not b["bare"] and b["top"] == 1 and b["h"] == a["h"] and await info() == where, "%s: a tap in the middle lays the bars over the page, which stays put (%s)" % (kind, b))
            if SHOTS:
                await pg.screenshot(path=os.path.join(SHOTS, "full-%s-bars.png" % kind))
            await pg.wait_for_timeout(3300)
            check((await pg.evaluate(look))["bare"], "%s: they go again by themselves" % kind)
            await pg.mouse.move(a["W"] / 2, 10)
            await pg.wait_for_timeout(4500)
            check(not (await pg.evaluate(look))["bare"], "%s: the mouse at the edge brings them back, and they stay while it's on them" % kind)
            await pg.mouse.move(a["W"] / 2, a["H"] / 2)
            await pg.wait_for_timeout(4500)
            check((await pg.evaluate(look))["bare"], "%s: and go once it leaves" % kind)
            await pg.keyboard.press("Tab")
            await pg.wait_for_timeout(400)
            check(not (await pg.evaluate(look))["bare"], "%s: Tab brings them back too" % kind)
            await pg.evaluate("document.activeElement.blur()")  # (Tab went to the slider, which has keys of its own)
            await pg.keyboard.press("t")
            await pg.wait_for_timeout(4500)
            c = await pg.evaluate("[rdPanel.hidden,reader.classList.contains('bare')]")
            check(c == [False, False], "%s: they stay while Contents is open (%s)" % (kind, c))
            await pg.keyboard.press("t")
            # a message shows over the page
            await pg.evaluate("toast('Hello',()=>{})")
            await pg.wait_for_timeout(200)
            check(await pg.evaluate("(()=>{const r=toastBtn.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===toastBtn})()"), "%s: a message with Undo shows in full screen" % kind)
            await pg.evaluate("document.getElementById('toast').classList.remove('on')")
            await pg.keyboard.press("Escape")
            await pg.wait_for_timeout(900)
            d = await pg.evaluate(look)
            check(not d["el"] and not d["full"] and not d["bare"] and d["nav"] != "none" and not await pg.is_hidden("#reader"), "%s: Esc leaves full screen and keeps the book open (%s)" % (kind, d))

        # ---------- EPUB ----------
        await attach("demo-cotw", files["epub"])
        check(await pg.evaluate("window.__wake") >= 1, "keeps the screen on when a book opens")
        # a phone on your Wi-Fi has no wake lock: a silent video keeps the screen on instead
        await close()
        await pg.evaluate("Object.defineProperty(navigator,'wakeLock',{value:undefined,configurable:true});0")
        await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
        await pg.wait_for_selector('#bgrid .gc[data-id$="demo-cotw"]', state="visible")
        await pg.click('#bgrid .gc[data-id$="demo-cotw"]')
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_timeout(1500)
        check(await pg.evaluate("(()=>{const v=document.querySelector('video[aria-hidden]');return !!v&&!v.paused&&v.muted})()"), "without a wake lock, a silent video keeps the screen on")
        await close()
        check(await pg.evaluate("(()=>{const v=document.querySelector('video[aria-hidden]');return !!v&&v.paused})()"), "and it stops when the book closes")
        await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
        await pg.wait_for_selector('#bgrid .gc[data-id$="demo-cotw"]', state="visible")
        await pg.click('#bgrid .gc[data-id$="demo-cotw"]')
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_timeout(1200)
        page_before = await info()
        # read aloud follows word by word
        await pg.keyboard.press("r")
        await pg.wait_for_timeout(700)
        check(await pg.evaluate("window.__boundaries") > 2, "read aloud reports words")
        # (between paragraphs it's briefly clear, so wait for the next word)
        try:
            await pg.wait_for_function("!!(CSS.highlights&&CSS.highlights.get('rd-word'))", timeout=3000)
            spoken = True
        except Exception:
            spoken = False
        check(spoken, "the spoken word is highlighted")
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
        async def define(word):  # as the menu's See also does (the reader's functions aren't global)
            await pg.evaluate("w=>{const p=document.getElementById('rdPop');p.hidden=false;p.innerHTML=`<button type=button data-defword='${w}'>x</button>`;p.querySelector('button').click()}", word)
        # the desktop apps look English words up in the dictionary they bring along, offline
        WIKI_ASKED.clear()
        await pg.evaluate("window.__STORYTIME_STANDALONE=true;0")
        await define("keeper")
        await pg.wait_for_selector("#rdPop .rddef[data-offline] ol", timeout=5000)
        txt = await pg.text_content("#rdPop")
        check("looks after a lighthouse" in txt and "trimmed the wick" in txt and not WIKI_ASKED, "Define works offline from the bundled dictionary (%s)" % txt[:80])
        await define("kept")
        await pg.wait_for_function("/hold on to/.test(document.getElementById('rdPop').textContent)", timeout=5000)
        check("keep" in await pg.text_content("#rdPop .rddef b"), "the offline dictionary finds a word from another form of it")
        await define("keeps")
        await pg.wait_for_selector("#rdPop [data-defword=keep]", timeout=5000)
        await pg.click("#rdPop [data-defword=keep]")
        await pg.wait_for_function("/hold on to/.test(document.getElementById('rdPop').textContent)", timeout=5000)
        check(True, "a word that is also a form of another offers that one too")
        await define("lighthouse")
        await pg.wait_for_function("/tower/.test(document.getElementById('rdPop').textContent)", timeout=5000)
        check(len(WIKI_ASKED) == 1, "a word that isn't in it is looked up online")
        await pg.evaluate("window.__STORYTIME_STANDALONE=false;0")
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
        # the end of a book in a series offers the next one
        await close()
        await attach("demo-adv", files["epub"])
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "winter")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(800)
        await pg.keyboard.press("End")
        await pg.wait_for_timeout(500)
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(500)
        check(await pg.is_visible("#rdEndNext") and "Hound of the Baskervilles" in await pg.text_content("#rdEndNext"),
              "the end of a book offers the next in its series (%s)" % await pg.text_content("#rdEndNext"))
        await close()
        await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
        await pg.wait_for_selector('#bgrid .gc[data-id$="demo-cotw"]', state="visible")
        await pg.click('#bgrid .gc[data-id$="demo-cotw"]')
        await pg.click("#bookPage [data-bpread]")
        await pg.wait_for_timeout(1500)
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

        # ---------- full screen, where there's a book of each kind open ----------
        await attach("demo-cotw", files["epub"])
        await fullscreen("epub")
        # the whole window full screen (the Desktop app says so) counts too, and the button brings the bars back for good
        w = await pg.evaluate("""async()=>{const z=()=>reader.classList.contains('full'),o=[];__winFull(true);o.push(z());rdFull.click();await new Promise(r=>setTimeout(r,100));o.push(z());
          rdFull.click();await new Promise(r=>setTimeout(r,100));o.push(z());__winFull(false);o.push(z());return o}""")
        check(w == [True, False, True, False], "a full-screen window clears the bars, and the button puts them back (%s)" % w)
        # no real full screen (an iPhone): the button still clears the bars, at a phone's size
        await pg.set_viewport_size({"width": 360, "height": 740})
        await pg.evaluate("window.__rf=Element.prototype.requestFullscreen;Element.prototype.requestFullscreen=undefined;0")
        await pg.wait_for_timeout(500)
        fits = await pg.evaluate("(()=>{const b=document.querySelector('.rdtop');return b.scrollWidth<=b.clientWidth+1&&rdFull.offsetWidth>0})()")
        check(fits, "a phone's top bar has the full screen button, and fits")
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "phone-bar.png"))
        await pg.click("#rdFull")
        await pg.wait_for_timeout(700)
        ph = await pg.evaluate("[!!document.fullscreenElement,reader.classList.contains('bare'),rdStage.clientHeight,innerHeight]")
        check(ph[0] is False and ph[1] and ph[2] == ph[3], "without full screen in the browser, the bars still go (%s)" % ph)
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(300)
        check(not await pg.evaluate("reader.hidden||reader.classList.contains('full')"), "and Esc brings them back")
        await pg.evaluate("Element.prototype.requestFullscreen=window.__rf;0")
        await pg.set_viewport_size({"width": 1280, "height": 820})
        await close()
        for kind, book in (("cbz", "demo-aoa"), ("pdf", "demo-dg")):
            await attach(book, files[kind])
            await fullscreen(kind)
            await close()

        # ---------- tidying a book's layout ----------
        await attach("demo-sg", files["messy"])
        flow = "document.querySelector('#rdStage .rdhost').shadowRoot.querySelector('.flow')"
        t = await pg.evaluate("""()=>{const f=%s;const q=s=>[...f.querySelectorAll(s)];
          return {h:q('h2.ph').map(e=>e.textContent+'|'+getComputedStyle(e).textAlign), sb:q('.sb').length,
            sbShown:q('.sb').map(e=>getComputedStyle(e,'::after').content), gap:q('.gap').length,
            sc:q('span.sc').length, it:q('p.it').length, r:q('p.r').length,
            text:f.textContent.includes('* * *'), pic:q('.sb img').map(i=>getComputedStyle(i).display),
            after:q('.sb').map(e=>{const n=e.nextElementSibling;return n?getComputedStyle(n).textIndent:''})}}""" % flow)
        check(t["h"] == ["CHAPTER ONE|center"], "a big bold centred line is drawn as the chapter title (%s)" % t["h"])
        check(t["sb"] == 4 and all('⁂' in x for x in t["sbShown"]), "* * *, a little picture, a classed break and a blank line are all one ornament (%s)" % t)
        check(t["pic"] == ["none"], "the book's own ornament picture isn't shown as well")
        check(t["text"], "nothing is taken out of the text (highlights stay put)")
        check(all(x == "0px" for x in t["after"]), "the paragraph after a scene break isn't indented (%s)" % t["after"])
        check(t["sc"] == 1 and t["it"] == 1 and t["r"] == 1, "small caps, italics and right-aligned lines from the book's styles are kept (%s)" % t)
        await pg.click("#rdAa")
        await pg.uncheck("[data-tidy]")
        await pg.wait_for_timeout(900)
        await pg.click("#rdAa")
        check(await pg.evaluate("%s.querySelectorAll('h2.ph,.sb').length" % flow) == 0, "turning tidying off shows paragraphs just as they come")
        await pg.click("#rdAa")
        await pg.check("[data-tidy]")
        await pg.click("#rdAa")
        await close()

        # ---------- comic (CBZ) ----------
        await attach("demo-oz", files["cbz"])
        async def cvjs(code):
            return await pg.evaluate("(()=>{const el=document.querySelector('#rdStage .cvw');" + code + "})()")
        check(await info() == "Page 1 of 25", "a comic opens on its cover, on its own (%s)" % await info())
        check(await pg.is_hidden("#rdSpeak") and await pg.is_hidden('[data-panel="search"]'), "comics hide read aloud and search")
        await pg.click("#rdAa")
        await pg.wait_for_timeout(300)
        audit_ok("comic settings", await pg.evaluate(AUDIT))
        check(await pg.is_hidden('#rdSet [data-text]') and await pg.is_visible('#rdSet [data-pics]'), "comic settings replace the text settings")
        await pg.click("#rdAa")
        # panel view: the panels are found in the picture, in reading order
        found = await pg.evaluate("""(async()=>{const c=document.createElement('canvas');c.width=600;c.height=900;const x=c.getContext('2d');
          x.fillStyle='#fff';x.fillRect(0,0,600,900);
          const panel=(px,py,w,h,col)=>{x.fillStyle=col;x.fillRect(px,py,w,h);x.fillStyle='#fff';for(let i=0;i<40;i++)x.fillRect(px+Math.random()*(w-20),py+Math.random()*(h-20),12,6)};
          panel(20,20,270,400,'#335');panel(310,20,270,400,'#533');panel(20,440,560,440,'#353');
          const im=new Image();im.src=c.toDataURL();await im.decode();
          return cvFindPanels(im).map(p=>[Math.round(p.x*100),Math.round(p.y*100),Math.round(p.w*100),Math.round(p.h*100)])})()""")
        check(len(found) == 3 and found[0][0] < found[1][0] and found[0][1] == found[1][1] and found[2][1] > found[0][1] + 30,
              "panel view finds a page's panels in reading order: the top row left to right, then below (%s)" % found)
        await pg.click("#rdPanels")
        await pg.wait_for_timeout(900)
        check(await pg.is_visible("#rdPanelInfo") and (await pg.text_content("#rdPanelInfo")).startswith("Panel 1 of"), "panel view starts at the page's first panel (%s)" % await pg.text_content("#rdPanelInfo"))
        a = await pg.evaluate(AUDIT) if "AUDIT" in globals() else {}
        await pg.click("#rdPanels")
        await pg.wait_for_timeout(500)
        check(await pg.is_hidden("#rdPanelInfo") and await info() == "Page 1 of 25", "panel view turns off again, back on the same page (%s)" % await info())
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(500)
        check(await info() == "Pages 2–3 of 25", "then two pages side by side (%s)" % await info())
        # the next spread is ready before you get there
        await pg.wait_for_timeout(600)
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(120)
        check(await cvjs("return [...el.querySelectorAll('.cvp img')].every(i=>i.complete&&i.naturalWidth>0)"), "the next pages were already loaded")
        # a wide page gets the whole spread
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "10")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(900)
        check(await info() == "Page 10 of 25", "a double-page splash fills the screen on its own (%s)" % await info())
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(500)
        check(await info() == "Pages 11–12 of 25", "pairs carry on after it (%s)" % await info())
        # past page 20: no pause
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "19")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(900)
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(150)
        check("21" in await info() and await cvjs("return [...el.querySelectorAll('.cvp img')].every(i=>i.complete&&i.naturalWidth>0)"), "turning past page 20 shows the next pages at once (%s)" % await info())
        # zoom
        await pg.keyboard.press("+")
        await pg.wait_for_timeout(300)
        check(await cvjs("return /scale\\(1\\.25\\)/.test(el.querySelector('.cvp').style.transform)"), "+ zooms in")
        box = await pg.locator("#rdStage").bounding_box()
        await pg.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        await pg.mouse.down()
        await pg.mouse.move(box["x"] + box["width"] / 2 + 60, box["y"] + box["height"] / 2 + 20, steps=4)
        await pg.mouse.up()
        check(await cvjs("return /translate\\((?!0px, 0px)/.test(el.querySelector('.cvp').style.transform)") and "21" in await info(), "dragging moves around a zoomed page without turning it")
        # zoomed in, → looks along the page first, then turns it, staying zoomed in at the next page's first corner
        at = await info()
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(350)
        check(await info() == at and await cvjs("return el.classList.contains('zoomed')"), "zoomed in, → moves along the page instead of turning it (%s)" % await info())
        for _ in range(10):
            if await info() != at:
                break
            await pg.keyboard.press("ArrowRight")
            await pg.wait_for_timeout(400)
        t = await cvjs("return el.querySelector('.cvp').style.transform")
        check(await info() != at and "scale(1.25)" in t and await cvjs("return el.querySelectorAll('.cvp').length") == 1,
              "…then, at the end of the page, turns it and stays zoomed in (%s → %s, %s)" % (at, await info(), t))
        await pg.keyboard.press("ArrowLeft")
        await pg.wait_for_timeout(500)
        check(await info() == at, "← goes back to the page before, zoomed in at its end (%s)" % await info())
        await pg.keyboard.press("0")
        await pg.wait_for_timeout(300)
        check(await cvjs("return !el.classList.contains('zoomed')"), "0 goes back to the whole page")
        # quick turns: the last one wins, with one page on the screen
        await pg.evaluate("cvGo(16);0")
        await pg.wait_for_timeout(600)
        for _ in range(3):
            await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(900)
        check(await info() == "Pages 23–24 of 25" and await cvjs("return el.querySelectorAll('.cvp').length") == 1,
              "three quick turns land three spreads on, with one page showing (%s)" % await info())
        # right to left
        await pg.click("#rdAa")
        await pg.click('[data-rtl="1"]')
        await pg.click("#rdAa")
        before = await info()
        await pg.keyboard.press("ArrowLeft")
        await pg.wait_for_timeout(500)
        after = await info()
        order = await cvjs("return [...el.querySelectorAll('.cvp img')].map(i=>+i.dataset.i)")
        check(after != before and int(re.findall(r"\d+", after)[0]) > int(re.findall(r"\d+", before)[0]) and order == sorted(order, reverse=True),
              "manga: ← goes forward and the spread reads right to left (%s → %s, %s)" % (before, after, order))
        await pg.click("#rdAa")
        await pg.click('[data-rtl="0"]')
        # pair from page 1
        await pg.click('[data-pair="1"]')
        await pg.click("#rdAa")
        await pg.evaluate("cvGo(0);0")
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "1")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(700)
        check(await info() == "Pages 1–2 of 25", "pairing from page 1 can be chosen (%s)" % await info())
        await pg.click("#rdAa")
        await pg.click('[data-pair="0"]')
        # trimming white borders: page 1 has wide ones
        await pg.click("[data-ctrim]")
        await pg.click('[data-cbg="black"]')
        await pg.click("#rdAa")
        await pg.wait_for_timeout(1200)
        w = await cvjs("const i=el.querySelector('.cvp img[data-i=\"0\"]');return i&&i.naturalWidth")
        check(w and w < 450, "white borders are trimmed from a scanned page (%s px wide, was 600)" % w)
        check(await cvjs("return getComputedStyle(el).backgroundColor") == "rgb(0, 0, 0)", "a black surround can be chosen")
        await pg.click("#rdAa")
        await pg.click("[data-ctrim]")
        await pg.click('[data-cbg="page"]')
        # fit width
        await pg.click('[data-cfit="width"]')
        await pg.click("#rdAa")
        await pg.wait_for_timeout(500)
        check(await cvjs("return el.classList.contains('fit-width')&&el.scrollHeight>el.clientHeight"), "fit width: the page is as wide as the screen and scrolls")
        await pg.click("#rdAa")
        await pg.click('[data-cfit="page"]')
        # webtoon strip
        await pg.click('[data-cl="strip"]')
        await pg.click("#rdAa")
        await pg.wait_for_timeout(800)
        check(await cvjs("return el.classList.contains('strip')&&el.querySelectorAll('.cvs img').length===25"), "webtoon strip: every page one under the other")
        await cvjs("el.scrollTop=el.scrollHeight;return 0")
        await pg.wait_for_timeout(600)
        check(await pg.is_visible("#rdEnd") and "25" in await info(), "the strip ends at the last page (%s)" % await info())
        await pg.click("#rdAa")
        await pg.click('[data-cl="auto"]')
        await pg.click("#rdAa")
        await pg.wait_for_timeout(500)
        # page pictures
        await pg.keyboard.press("t")
        await pg.wait_for_selector(".cvthumbs button")
        check(await pg.locator(".cvthumbs button").count() == 25, "Pages shows a picture of every page")
        await pg.wait_for_timeout(500)
        check(await pg.evaluate("[...document.querySelectorAll('.cvthumbs img')].some(i=>i.complete&&i.naturalWidth>0)"), "the page pictures load")
        await pg.click('.cvthumbs [data-pg="6"]')
        await pg.wait_for_timeout(700)
        check("7" in await info(), "a page picture opens that page (%s)" % await info())
        # bookmarks with pictures
        await pg.keyboard.press("b")
        await pg.wait_for_timeout(300)
        await pg.keyboard.press("m")
        await pg.wait_for_timeout(600)
        check(await pg.evaluate("[...document.querySelectorAll('#rdPanelBody .cvbm')].some(i=>i.naturalWidth>0)"), "bookmarks show the page")
        await pg.keyboard.press("m")
        # a swipe follows the finger, then turns the page
        await pg.evaluate("document.querySelector('#rdStage .cvw').dispatchEvent(new PointerEvent('pointerdown',{pointerId:7,pointerType:'touch',clientX:900,clientY:400,bubbles:true}))")
        await pg.evaluate("document.querySelector('#rdStage .cvw').dispatchEvent(new PointerEvent('pointermove',{pointerId:7,pointerType:'touch',clientX:700,clientY:405,bubbles:true}))")
        moved = await cvjs("return el.querySelector('.cvp').style.transform")
        before = await info()
        await pg.evaluate("document.querySelector('#rdStage .cvw').dispatchEvent(new PointerEvent('pointerup',{pointerId:7,pointerType:'touch',clientX:600,clientY:405,bubbles:true}))")
        await pg.wait_for_timeout(500)
        check("translateX(-200px)" in moved and await info() != before, "a swipe moves the page with the finger, then turns it (%s, %s → %s)" % (moved, before, await info()))
        if SHOTS:
            await pg.screenshot(path=os.path.join(SHOTS, "comic.png"))
        await close()

        # ---------- spreads: a picture in two halves stays together, wide pages are known from the start ----------
        # (the demo's Oz is a comic now, so it's opened from its record rather than from the shelf)
        await pg.evaluate("""(async()=>{const db=await claude.use('db');const d=(await db.collection('books').get()).docs.find(x=>x.id.endsWith('demo-oz'));editBook(d.id)})()""")
        await pg.wait_for_selector("#rdAttach", state="attached")
        await pg.set_input_files("#rdAttach", files["spreads"])
        await pg.wait_for_function("/Spread Test/.test(document.getElementById('rdFileTxt').textContent)", timeout=20000)
        await pg.click("#rdOpen")
        await pg.wait_for_function("/of 12/.test(document.getElementById('rdPageInfo').textContent)", timeout=30000)
        await pg.evaluate("cvGo(0);0")
        await pg.wait_for_timeout(1500)
        seen = []
        for _ in range(12):
            seen.append((await info()).replace(" of 12", ""))
            if seen[-1] == "Page 12":
                break
            await pg.keyboard.press("ArrowRight")
            await pg.wait_for_timeout(450)
        check(seen == ["Page 1", "Page 2", "Pages 3–4", "Pages 5–6", "Page 7", "Page 8", "Pages 9–10", "Page 11", "Page 12"],
              "spreads: the two halves of a picture are shown together, a wide page and a page ComicInfo.xml calls a double page get the screen to themselves (%s)" % seen)
        seam = await pg.evaluate("""(async()=>{const ims=[...document.querySelectorAll('#rdStage .cvp img')];if(!ims.length)return null;
          const mk=async(w,h,f)=>{const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'));const im=new Image();im.src=c.toDataURL();await im.decode();return im};
          const margin=await mk(300,450,x=>{x.fillStyle='#fff';x.fillRect(0,0,300,450);x.fillStyle='#246';x.fillRect(30,30,240,390)});
          const plain=await mk(300,450,x=>{x.fillStyle='#888';x.fillRect(0,0,300,450)});
          return [cvSeamOf(margin,margin),cvSeamOf(plain,plain)]})()""")
        check(seam == [False, False], "pages with margins, or plain edges, are never taken for halves of one picture (%s)" % seam)
        # while reading, changes to other books (background lookups) don't redraw the library behind the reader
        await pg.evaluate("""(async()=>{const db=await claude.use('db');const d=(await db.collection('books').get()).docs.find(x=>x.id.endsWith('demo-ti'));
          await db.doc('books/'+d.id).set({...d.data(),title:'Held Back Title'})})()""")
        await pg.wait_for_timeout(800)
        check("Held Back Title" not in await pg.evaluate("document.querySelector('main').textContent"), "while reading, a change to another book doesn't redraw the library")
        await close()
        await pg.wait_for_timeout(400)
        check("Held Back Title" in await pg.evaluate("document.querySelector('main').textContent"), "…and closing the reader draws it with the change")

        # comics in another language: the new settings are translated
        # ---------- PDF ----------
        await attach("demo-ti", files["pdf"])
        await pg.wait_for_function("[...document.querySelectorAll('#rdStage .cvp img')].some(i=>i.complete&&i.naturalWidth>0)", timeout=30000)
        check(await info() == "Page 1 of 12", "a PDF opens on its first page (%s)" % await info())
        await pg.keyboard.press("t")
        await pg.wait_for_timeout(300)
        toc = await pg.text_content("#rdPanelBody")
        check("Part at page 6" in toc, "the PDF's own outline becomes the contents")
        await pg.click('#rdPanelBody button:has-text("Part at page 10")')
        await pg.wait_for_timeout(800)
        check("10" in await info(), "an outline entry opens its page (%s)" % await info())
        # its words lie over the pictures: search, select, highlight, read aloud
        await pg.wait_for_function("document.getElementById('reader').classList.contains('pdftext')", timeout=15000)
        check(await pg.is_visible("#rdSpeak"), "a PDF with text can be read aloud")
        await pg.wait_for_function("[...document.querySelectorAll('#rdStage .textLayer')].some(l=>/PDF page 10/.test(l.textContent))", timeout=15000)
        lay = await pg.evaluate("""(()=>{const L=[...document.querySelectorAll('#rdStage .textLayer')].find(l=>/PDF page 10/.test(l.textContent));const im=L.previousElementSibling;
          const a=L.getBoundingClientRect(),b=im.getBoundingClientRect();return {dw:Math.abs(a.width-b.width),dh:Math.abs(a.height-b.height),dx:Math.abs(a.left-b.left),dy:Math.abs(a.top-b.top)}})()""")
        check(all(v < 3 for v in lay.values()), "the words line up with the page picture (%s)" % json.dumps(lay))
        await pg.keyboard.press("Escape")
        await pg.click('[data-panel=search]')
        await pg.fill("#rdFind", "quartz owl")
        await pg.press("#rdFind", "Enter")
        await pg.wait_for_function("/result/.test(document.getElementById('rdFindRes').textContent)", timeout=15000)
        res = await pg.text_content("#rdFindRes")
        check("1 result" in res and "Page 7" in res, "search finds words inside the PDF (%s)" % res[:80])
        await pg.click("#rdFindRes [data-find]")
        await pg.wait_for_function("!!document.querySelector('#rdStage .textLayer mark.find')", timeout=15000)
        check("7" in await info(), "a search result opens its page and shows the words (%s)" % await info())
        # pick words with the mouse: the highlight menu appears
        await pg.wait_for_timeout(2500)
        await pg.evaluate("""(()=>{const L=[...document.querySelectorAll('#rdStage .textLayer')].find(l=>/quartz/.test(l.textContent));
          const sp=[...L.querySelectorAll('span')].find(s=>/quartz owl/.test(s.textContent));const t=sp.firstChild,k=t.nodeValue.indexOf('quartz owl');
          const r=document.createRange();r.setStart(t,k);r.setEnd(t,k+10);const s=getSelection();s.removeAllRanges();s.addRange(r);
          document.getElementById('rdStage').dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))})()""")
        await pg.wait_for_selector("#rdPop:not([hidden]) [data-hlc=g]", timeout=5000)
        await pg.click("#rdPop [data-hlc=g]")
        await pg.wait_for_selector("#rdStage .textLayer mark.hl.g", timeout=5000)
        hl = await pg.evaluate("(async()=>{const db=await claude.use('db');const d=await db.doc('books/demo-ti').get();return (d.data().hl||[]).map(h=>({q:h.q,pg:h.pg,s:h.s}))})()")
        check(any(h["q"] == "quartz owl" and h["pg"] == 6 for h in hl), "a PDF highlight is kept with its page (%s)" % json.dumps(hl))
        await pg.evaluate("cvGo(0);0")
        await pg.wait_for_timeout(600)
        await pg.click('[data-panel=notes]')
        await pg.click('#rdPanelBody [data-hl]')
        await pg.wait_for_function("!!document.querySelector('#rdStage .textLayer mark.hl.g')", timeout=15000)
        check("7" in await info(), "a PDF highlight in Notes opens its page (%s)" % await info())
        hlpos = await pg.evaluate("""(()=>{const m=document.querySelector('#rdStage .textLayer mark.hl.g');const r=document.createRange();r.selectNodeContents(m);const t=r.getBoundingClientRect(),a=m.getBoundingClientRect();
          return {dx:Math.round(Math.abs(a.left-t.left)),dy:Math.round(Math.abs(a.top-t.top)),dw:Math.round(Math.abs(a.width-t.width)),cs:getComputedStyle(m).display+' '+getComputedStyle(m).position}})()""")
        check(hlpos["dx"] < 3 and hlpos["dy"] < 4 and hlpos["dw"] < 4, "the highlight sits on its words (%s)" % json.dumps(hlpos))
        # with a real mouse: dragging across the words selects them, and doesn't turn the page
        await pg.keyboard.press("Escape")  # the Notes panel
        await pg.wait_for_timeout(300)
        before = await info()
        r = await pg.evaluate("""(()=>{const sp=[...document.querySelectorAll('#rdStage .textLayer span')].find(s=>/brass lantern/.test(s.textContent)&&s.getBoundingClientRect().width>0);const b=sp.getBoundingClientRect();return [b.left+2,b.top+b.height/2,b.right-2]})()""")
        await pg.mouse.move(r[0], r[1])
        await pg.mouse.down()
        await pg.mouse.move((r[0] + r[2]) / 2, r[1], steps=6)
        await pg.mouse.move(r[2], r[1], steps=6)
        await pg.mouse.up()
        await pg.wait_for_timeout(400)
        picked = await pg.evaluate("getSelection().toString()")
        check(len(picked) > 15 and "brass" in picked and await info() == before and await pg.is_visible("#rdPop [data-hlc]"), "dragging with the mouse picks words on a PDF page (%r)" % picked[:40])
        check(picked.startswith("The brass") or picked.startswith("he brass"), "the pick starts where the mouse went down (%r)" % picked[:20])
        await pg.keyboard.press("Escape")
        await pg.evaluate("getSelection().removeAllRanges()")
        await pg.evaluate("window.__spoken=[]")
        await pg.click("#rdSpeak")
        await pg.wait_for_function("window.__spoken.length>=3", timeout=15000)
        spoken = await pg.evaluate("window.__spoken.slice(0,4)")
        check(any("quartz owl" in t for t in spoken) and any("page 8" in t.lower() for t in spoken), "read aloud reads the PDF page by page (%s)" % spoken)
        await pg.click("#rdSpeak")
        # the words stay on their pictures in the webtoon strip too, and search lands there
        await pg.click("#rdAa")
        await pg.click('[data-cl="strip"]')
        await pg.click("#rdAa")
        await pg.wait_for_timeout(1200)
        al = """(()=>{const out=[];for(const L of document.querySelectorAll('#rdStage .textLayer')){const im=L.previousElementSibling;if(!im||!im.naturalWidth)continue;
          const a=L.getBoundingClientRect(),b=im.getBoundingClientRect();if(!a.width)continue;out.push(Math.round(Math.max(Math.abs(a.left-b.left),Math.abs(a.top-b.top),Math.abs(a.width-b.width),Math.abs(a.height-b.height))))}return out})()"""
        off = await pg.evaluate(al)
        check(off and max(off) < 3, "in the webtoon strip the words line up with each page (%s)" % off)
        await pg.click('[data-panel=search]')
        await pg.fill("#rdFind", "quartz")
        await pg.press("#rdFind", "Enter")
        await pg.wait_for_selector("#rdFindRes [data-find]", timeout=10000)
        await pg.click("#rdFindRes [data-find]")
        await pg.wait_for_function("!!document.querySelector('#rdStage .textLayer mark.find')", timeout=10000)
        vis = await pg.evaluate("(()=>{const m=document.querySelector('#rdStage mark.find').getBoundingClientRect();return m.top>0&&m.bottom<innerHeight})()")
        check(vis, "a search hit in the strip is scrolled into view")
        await pg.keyboard.press("Escape")
        await pg.click("#rdAa")
        await pg.click('[data-cl="auto"]')
        await pg.click("#rdAa")
        await pg.wait_for_timeout(800)
        # zoomed in, the words stay on the picture
        await pg.keyboard.press("+")
        await pg.keyboard.press("+")
        await pg.wait_for_timeout(500)
        off = await pg.evaluate(al)
        check(off and max(off) < 6, "zoomed in, the words stay on the picture (%s)" % off)
        await pg.keyboard.press("0")
        await pg.wait_for_timeout(300)
        # "trim white borders" leaves PDFs with words alone, so the words stay on the page
        await pg.click("#rdAa")
        await pg.click("[data-ctrim]")
        await pg.click("#rdAa")
        await pg.evaluate("cvGo(4);0")
        await pg.wait_for_timeout(1500)
        off = await pg.evaluate(al)
        check(off and max(off) < 3, "with trimming on, a PDF with words keeps them on its pages (%s)" % off)
        await pg.click("#rdAa")
        await pg.click("[data-ctrim]")
        await pg.click("#rdAa")
        if SHOTS:
            await pg.evaluate("cvGo(6);0")
            await pg.wait_for_timeout(1500)
            await pg.screenshot(path=os.path.join(SHOTS, "pdf.png"))
        await close()

        # ---------- a comic added as a new book, with its details ----------
        await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
        await pg.wait_for_timeout(300)
        await pg.set_input_files("#ebMany", files["cbz"])
        await pg.wait_for_function("[...document.querySelectorAll('.toast,#toast,[role=status]')].some(e=>/Night Lamp/.test(e.textContent))", timeout=20000)
        made = await pg.evaluate("""(async()=>{const db=await claude.use('db');const all=await db.collection('books').get();
          const d=all.docs.map(x=>x.data()).find(b=>/Night Lamp/.test(b.title));return d&&{t:d.title,a:d.author,y:d.year,p:d.pages,s:d.series,n:d.seriesN,f:d.file&&d.file.type,c:!!d.cover,k:d.format}})()""")
        check(made and made["t"] == "Harbour Patrol #3: The Night Lamp" and (made["s"], made["n"], made["k"]) == ("Harbour Patrol", 3, "Comic")
              and made["a"] == "Ada Testwright" and made["f"] == "cbz" and made["c"] and made["p"] == 25,
              "a comic is added with its ComicInfo details, cover and file, named by its series and issue (%s)" % json.dumps(made))
        await pg.wait_for_function("location.hash==='#comics'", timeout=5000)
        check(True, "adding a comic shows it in Comics")
        await pg.evaluate("location.hash='#library';0")
        await pg.wait_for_timeout(500)

        # ---------- reading time ----------
        sess_before = await pg.evaluate("(async()=>{const db=await claude.use('db');const d=await db.doc('books/demo-cotw').get();return (d.data().sessions||[]).length})()")
        await pg.clock.install()
        await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
        await pg.wait_for_selector('#bgrid .gc[data-id$="demo-cotw"]', state="visible")
        await pg.click('#bgrid .gc[data-id$="demo-cotw"]')
        await pg.click("#bookPage [data-bpread]")
        await pg.clock.run_for(3000)
        for _ in range(9):  # 9 × 15 s = 2¼ minutes of steady reading
            await pg.keyboard.press("ArrowRight")
            await pg.clock.run_for(15000)
        await pg.keyboard.press("Escape")
        await pg.clock.run_for(2000)
        sess = await pg.evaluate("(async()=>{const db=await claude.use('db');const d=await db.doc('books/demo-cotw').get();return d.data().sessions||[]})()")
        last = sess[-1] if sess else {}
        summary = await pg.text_content("#toastMsg")
        check(summary.startswith("Today:") and "of reading" in summary, "closing the book sums up today (%s)" % summary)
        check(len(sess) > sess_before and last.get("r") == 1 and last.get("m", 0) >= 2, "time in the reader is logged as a reading session (%s)" % json.dumps(last))

        # Keep reading: the books last open in the reader, at the top of the All tab
        # (of that place: the demo's open Oz is a comic, so it's in Comics)
        await pg.evaluate("location.hash='#comics';scrollTo(0,0);0")
        await pg.wait_for_timeout(800)
        keep = await pg.evaluate("[...document.querySelectorAll('#keepCards .kcard b')].map(b=>b.textContent)")
        check(await pg.is_visible("#keepRow") and len(keep) >= 1, "Keep reading lists the books you last had open (%s)" % keep)
        if SHOTS:
            await pg.locator("#keepRow").screenshot(path=os.path.join(SHOTS, "keep.png"))
        await pg.click("#keepCards [data-keep]")
        await pg.wait_for_timeout(1500)
        check(await pg.is_visible("#reader"), "Continue opens the book where you stopped")
        # another device reads further while the book is open here
        setpos = """p=>(async()=>{const db=await claude.use('db');const r=db.doc('books/demo-cotw');const d=(await r.get()).data();await r.set({...d,pos:p})})()"""
        getpos = """(async()=>{const db=await claude.use('db');return (await db.doc('books/demo-cotw').get()).data().pos})()"""
        await close()
        await pg.evaluate("location.hash='#library';0")
        await pg.clock.run_for(500)
        await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
        await pg.wait_for_selector('#bgrid .gc[data-id$="demo-cotw"]', state="visible")
        await pg.click('#bgrid .gc[data-id$="demo-cotw"]')
        await pg.click("#bookPage [data-bpread]")
        await pg.clock.run_for(2000)
        # back to the start of the chapter, and saved (again if the book hadn't finished opening the first time)
        for _ in range(6):
            await pg.keyboard.press("Home")
            await pg.clock.run_for(1500)
            if int((await pg.text_content("#rdPct") or "0").strip().rstrip("%") or 0) < 70:
                break
        await pg.clock.run_for(15000)
        await pg.evaluate(setpos, {"s": 2, "f": 0.5, "p": 76.9, "dev": "phone1"})
        await pg.clock.run_for(1000)
        msg = await pg.text_content("#toastMsg")
        check("further on another device (77%)" in msg, "reading further on another device is offered while the book is open (%s; here at %s)" % (msg, await pg.text_content("#rdPct")))
        await close()
        pos = await pg.evaluate(getpos)
        check(pos.get("dev") == "phone1" and pos.get("p") == 76.9, "closing the book here doesn't undo the other device's place (%s)" % json.dumps(pos))
        await pg.evaluate("document.getElementById('bookPage').hidden||bookBack()")
        await pg.wait_for_selector('#bgrid .gc[data-id$="demo-cotw"]', state="visible")
        await pg.click('#bgrid .gc[data-id$="demo-cotw"]')
        await pg.click("#bookPage [data-bpread]")
        for _ in range(16):  # the book opens over a few real and fake-clock moments
            await pg.wait_for_timeout(500)
            await pg.clock.run_for(500)
            pct_txt = await pg.text_content("#rdPct")
            if pct_txt.strip() in ("76%", "77%", "78%"):
                break
        check(pct_txt.strip() in ("76%", "77%", "78%"), "it opens at the other device's place (%s; saved place now %s)" % (pct_txt, json.dumps(await pg.evaluate(getpos))))
        await pg.keyboard.press("Home")
        await pg.clock.run_for(15000)
        await pg.evaluate(setpos, {"s": 2, "f": 0.9, "p": 95.4, "dev": "phone1"})
        await pg.clock.run_for(1000)
        check(await pg.is_visible("#toastBtn") and await pg.text_content("#toastBtn") == "Go there", "the offer shows over the book")
        await pg.click("#toastBtn")
        await pg.clock.run_for(2000)
        pct_txt = await pg.text_content("#rdPct")
        check(91 <= int(pct_txt.strip().rstrip("%")) <= 96, "Go there jumps to it (%s)" % pct_txt)
        await close()
        pos = await pg.evaluate(getpos)
        check(pos.get("dev") not in (None, "phone1"), "then this device's place is saved as its own (%s)" % json.dumps(pos))

        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    files = {"epub": os.path.join(tmp, "The Lamp.epub"), "cbz": os.path.join(tmp, "Test Comic.cbz"), "pdf": os.path.join(tmp, "Test.pdf")}
    make_epub(files["epub"])
    files["messy"] = os.path.join(tmp, "Messy.epub")
    make_messy_epub(files["messy"])
    make_cbz(files["cbz"])
    files["spreads"] = os.path.join(tmp, "Spread Test.cbz")
    make_spreads_cbz(files["spreads"])
    make_pdf(files["pdf"])
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
    site = os.path.join(tmp, "site")
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "make_site.py"), site], check=True, stdout=subprocess.DEVNULL)
    srv, url = serve(site)
    try:
        asyncio.run(main(url if url.endswith("demo/") else url + "demo/", files))
        import check_places  # getting around: chapter ends, search, notes, and the way back after a jump
        check_places.run(url, check, SHOTS)
    finally:
        srv.shutdown()
    print("\n%d problem%s" % (len(fails), "" if len(fails) == 1 else "s"))
    sys.exit(1 if fails else 0)
