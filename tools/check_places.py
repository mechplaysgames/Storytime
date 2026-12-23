#!/usr/bin/env python3
"""Check getting around in the reader, in the live demo: the scroll layout's chapter ends, search,
equations, drawings and wide tables, notes that open in place, and the way back after a jump.

usage: check_places.py [SHOTS_DIR]

Makes its own test book. check_reader.py runs this too, so it runs on every push.
"""
import asyncio, os, subprocess, sys, tempfile, zipfile
if any(a in ('-h', '--help') for a in sys.argv[1:]):
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_translations import serve  # noqa: E402

LINE = ("The keeper climbed the stair each evening and wound the great lamp while the gulls argued below "
        "and the sea folded itself against the rocks in long grey sheets. ")
M = 'xmlns="http://www.w3.org/1998/Math/MathML"'


def make_book(path):
    page = ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">'
            '<head><title>c</title><link rel="stylesheet" href="s.css"/></head><body>%s</body></html>')

    def paras(n):
        return "".join("<p>%s%d.</p>" % (LINE * 3, i) for i in range(n))
    one = ('<h2>One</h2><p>“I don’t know,” said Zoë at the café. It was <i>very</i> odd, and the last\n   ferry had gone.'
           '<sup><a id="r1" href="notes.xhtml#n1">1</a></sup> Nobody minded.<a id="r2" href="notes.xhtml#n2">2</a> See '
           '<a id="far" href="c2.xhtml#deep">the third chapter</a>, or page <a id="idx" href="c2.xhtml#deep">12</a>.</p>'
           '<p id="eq">Area is <math %s alttext="E equals m c squared"><semantics><mrow><mi>E</mi><mo>=</mo><mi>m</mi><msup><mi>c</mi><mn>2</mn></msup></mrow>'
           '<annotation encoding="application/x-tex">E=mc^2</annotation></semantics></math> exactly.</p>'
           '<p><math %s display="block"><mfenced open="[" close="]"><mi>a</mi><mi>b</mi></mfenced></math></p>'
           '<p><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="300" height="150"><title>A red flag</title>'
           '<script>window.__svgran=1</script><rect class="flag" width="100" height="50"/><path d="M0 0L100 50" stroke="black"/></svg></p>'
           '<table id="wide"><tr>%s</tr></table><table id="slim"><tr><td>a</td><td>b</td></tr></table>') % (M, M, "".join("<td>Column%dvalue</td>" % i for i in range(16)))
    docs = {"c0": one + paras(24), "c1": "<h2>Two</h2>" + paras(24),
            "c2": "<h2>Three</h2>" + paras(20) + '<p id="deep">A deep place to land. %s</p>' % LINE + paras(8),
            "notes": '<h2>Notes</h2><ol><li id="n1"><p>The ferry, as the café’s owner told it.</p><p>It was late.</p></li></ol>'
                     '<p id="n2"><a href="c0.xhtml#r2">2</a>. They were asked. %s</p>' % LINE + paras(3)}
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                   '<rootfiles><rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        items = "".join('<item id="%s" href="%s.xhtml" media-type="application/xhtml+xml"/>' % (i, i) for i in docs)
        z.writestr("O/c.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
                   '<dc:title>Places</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
                   '<item id="css" href="s.css" media-type="text/css"/>%s</manifest><spine>%s</spine></package>' % (items, "".join('<itemref idref="%s"/>' % i for i in docs)))
        z.writestr("O/s.css", ".flag{fill:#cc0000}")
        names = {"c0": "One", "c1": "Two", "c2": "Three", "notes": "Notes"}
        z.writestr("O/nav.xhtml", page % ('<nav epub:type="toc"><ol>%s</ol></nav>' % "".join('<li><a href="%s.xhtml">%s</a></li>' % (i, names[i]) for i in docs)))
        for i, body in docs.items():
            z.writestr("O/%s.xhtml" % i, page % body)


async def checks(url, book, check, shots=None):
    from playwright.async_api import async_playwright
    import shutil
    async with async_playwright() as pw:
        chrome = shutil.which("google-chrome") or shutil.which("chromium")
        br = await pw.chromium.launch(**({"executable_path": chrome} if chrome else {}))
        errs = []

        async def start(w, h, touch=False):
            ctx = await br.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch)
            await ctx.add_init_script("localStorage.setItem('storytime-lang','en');localStorage.setItem('storytime-books-bview','grid');localStorage.setItem('storytime-books-seenver','9.9.9')")

            async def route(r):
                await (r.abort() if r.request.url.startswith("https://") else r.continue_())
            await ctx.route("**/*", route)
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: errs.append(str(e)))
            await pg.goto(url)
            card = '#bgrid .gc[data-id$="demo-cotw"]'
            await pg.wait_for_selector(card, timeout=20000)
            await pg.click(card)
            await pg.click("#bookPage [data-bpedit]")
            await pg.set_input_files("#rdAttach", book)
            await pg.wait_for_function("!document.getElementById('rdOpen').hidden", timeout=20000)
            await pg.click("#rdOpen")
            await pg.wait_for_function("document.getElementById('rdPageInfo').textContent.length>0", timeout=30000)
            await pg.wait_for_timeout(500)
            return pg

        ROOTJS = "document.querySelector('#rdStage .rdhost').shadowRoot"

        async def shot(pg, name):
            if shots:
                await pg.screenshot(path=os.path.join(shots, name + ".png"))

        async def where(pg):
            return await pg.evaluate("rdChap.textContent+' | '+rdPageInfo.textContent")

        async def layout(pg, name):
            await pg.click("#rdAa")
            await pg.click('#rdSet [data-layout="%s"]' % name)
            await pg.click("#rdAa")
            await pg.wait_for_timeout(600)

        async def chapter(pg, name):
            await pg.keyboard.press("t")
            await pg.click('#rdPanelBody [data-toc]:text-is("%s")' % name)
            await pg.wait_for_timeout(500)
            if await pg.is_visible("#rdPanel"):
                await pg.keyboard.press("t")

        async def link(pg, sel):
            await pg.evaluate("s=>%s.querySelector(s).click()" % ROOTJS, sel)
            await pg.wait_for_timeout(600)

        pg = await start(1280, 820)
        # ---- equations, drawings, tables ----
        c = await pg.evaluate("""()=>{const r=%s,f=r.querySelector('.flow'),m=[...r.querySelectorAll('.mth')],im=r.querySelector('img.drawn'),q=s=>r.querySelector(s);
          const cv=document.createElement('canvas');cv.width=30;cv.height=15;const x=cv.getContext('2d');x.drawImage(im,0,0,30,15);
          const w=q('#wide').parentElement,s=q('#slim').parentElement;
          return {n:m.length,w:m[0].shadowRoot.querySelector('msup').getBoundingClientRect().width,lab:m[0].getAttribute('aria-label'),tex:/mc\\^/.test(m[0].shadowRoot.textContent),br:m[1].shadowRoot.textContent,
            text:q('#eq').textContent,alt:im.alt,px:[...x.getImageData(20,3,1,1).data],ran:!!window.__svgran,sb:r.querySelectorAll('.sb').length,
            wide:w.classList.contains('wide')&&w.scrollWidth>w.clientWidth+50,fits:w.getBoundingClientRect().width<=f.getBoundingClientRect().width,slim:s.classList.contains('wide'),tab:w.tabIndex}}""" % ROOTJS)
        check(c["n"] == 2 and c["w"] > 5 and c["lab"] == "E equals m c squared" and not c["tex"], "equations are drawn, and named for screen readers (%s)" % c)
        check(c["br"] == "[a,b]", "brackets of an old-style equation are drawn (%s)" % c["br"])
        check(c["text"] == "Area is  exactly.", "an equation doesn't change the chapter's text, so saved highlights stay put (%r)" % c["text"])
        check(c["px"][0] > 150 and c["px"][1] < 60 and c["alt"] == "A red flag" and not c["ran"], "a drawing shows in its own colours, and nothing in it runs (%s)" % c["px"])
        check(c["wide"] and c["fits"] and not c["slim"] and c["tab"] == 0 and c["sb"] == 0, "a wide table has a frame to move it in; one that fits is left alone")
        await pg.evaluate("%s.querySelector('#wide').scrollIntoView&&0" % ROOTJS)
        # the wheel sideways, and the arrow keys, move the table and not the page
        await pg.evaluate("%s.querySelector('#wide').parentElement.focus({preventScroll:true})" % ROOTJS)
        before = await where(pg)
        for _ in range(4):
            await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(400)
        left = await pg.evaluate("%s.querySelector('#wide').parentElement.scrollLeft" % ROOTJS)
        check(left > 20 and await where(pg) == before, "the arrow keys move a wide table that has the focus (%s)" % left)
        b = await pg.evaluate("(()=>{const r=%s.querySelector('#wide').parentElement.getBoundingClientRect();return [r.x+60,r.y+15]})()" % ROOTJS)
        await pg.mouse.move(*b)
        await pg.mouse.wheel(200, 0)
        await pg.wait_for_timeout(400)
        left2 = await pg.evaluate("%s.querySelector('#wide').parentElement.scrollLeft" % ROOTJS)
        check(left2 > left and await where(pg) == before, "so does the wheel sideways (%s)" % left2)
        await shot(pg, "content")
        await pg.evaluate("rdStage.focus()")
        # ---- search ----
        await pg.keyboard.press("/")
        for q, n in (("don't", 1), ("don’t", 1), ("cafe", 2), ("ZOE", 1), ("last ferry", 1), ("\"I don't know,\"", 1), ("odd, and", 1), ("zebra", 0)):
            await pg.fill("#rdFind", q)
            await pg.click("#rdFindF button")
            await pg.wait_for_function("!/Searching/.test(rdFindRes.textContent)")
            got = await pg.locator("#rdFindRes [data-find]").count()
            check(got == n, "search finds %s (%d)" % (q, got))
        await pg.fill("#rdFind", "very odd")
        await pg.click("#rdFindF button")
        await pg.wait_for_timeout(300)
        await pg.click('[data-find="0"]')
        await pg.wait_for_timeout(500)
        lit = await pg.evaluate("[...%s.querySelectorAll('mark.find')].map(m=>m.textContent).join('')" % ROOTJS)
        check(lit == "very odd", "a result that's partly italic is lit up (%r)" % lit)
        await pg.click("#rdPanelClose")
        # ---- notes ----
        home = await where(pg)
        await link(pg, "#r1")
        t = await pg.evaluate("document.getElementById('rdPop').innerText")
        check("The ferry, as the café’s owner told it." in t and "It was late." in t and await where(pg) == home, "a note at the back of the book opens over the page (%r)" % t[:60])
        await shot(pg, "note")
        await pg.keyboard.press("Escape")
        await link(pg, "#r2")
        check("They were asked" in await pg.evaluate("document.getElementById('rdPop').innerText"), "so does one marked with a plain number")
        await pg.click("#rdPop [data-notego]")
        await pg.wait_for_timeout(700)
        check("Notes" in await where(pg) and await pg.is_visible("#rdBack"), "Go to the note goes there, with a way back")
        check(await pg.is_hidden("#rdEnd"), "a look at the notes isn't the end of the book")
        await pg.wait_for_timeout(2800)
        h = await pg.evaluate("rdStage.clientHeight")
        await shot(pg, "back")
        await pg.click("#rdBack")
        await pg.wait_for_timeout(600)
        check(await where(pg) == home and await pg.is_hidden("#rdBack"), "Back returns to the page (%s)" % await where(pg))
        check(await pg.evaluate("rdStage.clientHeight") == h, "the Back button doesn't change the size of the page")
        # the number in the notes leads back to the text, rather than opening the paragraph as if it were a note
        await chapter(pg, "Notes")
        await link(pg, "#n2 a")
        check(await where(pg) == home and await pg.is_hidden("#rdPop"), "a note's own number leads back to the text")
        await pg.keyboard.press("Backspace")
        await pg.wait_for_timeout(500)
        await pg.keyboard.press("Backspace")
        await pg.wait_for_timeout(500)
        # ---- jumps and back ----
        await chapter(pg, "One")
        for _ in range(3):
            await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(500)
        home = await where(pg)
        first = "[...%s.querySelectorAll('p')].findIndex(p=>{const r=p.getBoundingClientRect(),s=rdStage.getBoundingClientRect();return r.right>s.left+5&&r.left<s.right-5})" % ROOTJS
        p0 = await pg.evaluate(first)
        await link(pg, "#idx")
        check("Three" in await where(pg) and await pg.is_hidden("#rdPop"), "an index's page number is a link, not a note (%s)" % await where(pg))
        await pg.keyboard.press("Backspace")
        await pg.wait_for_timeout(600)
        check(await where(pg) == home and await pg.evaluate(first) == p0, "Backspace goes back to the very page (%s)" % await where(pg))
        # looking through several places in a row still goes back to where you were reading
        await chapter(pg, "Two")
        await chapter(pg, "Three")
        await pg.keyboard.press("g")
        await pg.fill("#rdPop input", "50%")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(600)
        await pg.click("#rdBack")
        await pg.wait_for_timeout(600)
        check(await where(pg) == home and await pg.is_hidden("#rdBack"), "one Back after looking in three places (%s)" % await where(pg))
        # the page stays put when the window changes size and comes back
        await pg.set_viewport_size({"width": 1180, "height": 760})
        await pg.wait_for_timeout(700)
        await pg.set_viewport_size({"width": 1280, "height": 820})
        await pg.wait_for_timeout(700)
        check(await where(pg) == home, "the same page after the window changed size (%s)" % await where(pg))
        # 20 pages on, there's nothing to go back to
        await chapter(pg, "Two")
        check(await pg.is_visible("#rdBack"), "Back is offered after a jump from Contents")
        for _ in range(21):
            await pg.keyboard.press("ArrowRight")
            await pg.wait_for_timeout(110)
        check(await pg.is_hidden("#rdBack"), "and goes once you've read on")

        # ---- scroll layout ----
        await layout(pg, "scroll")
        V = ROOTJS + ".querySelector('.view')"
        await chapter(pg, "Two")
        await pg.keyboard.press("End")
        await pg.wait_for_timeout(1200)
        e = await pg.evaluate("(()=>{const v=%s,b=v.querySelector('.chnav button').getBoundingClientRect(),r=v.getBoundingClientRect();return {top:v.scrollTop,seen:b.bottom<=r.bottom+1&&b.top>r.top+r.height*.5}})()" % V)
        check(e["top"] > 500 and e["seen"], "End goes to the end of the chapter (%s)" % e)
        await shot(pg, "scroll-end")
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(700)
        check("Three" in await where(pg), "and → from there goes on to the next chapter")
        await pg.keyboard.press("ArrowLeft")
        await pg.wait_for_timeout(700)
        e2 = await pg.evaluate(V + ".scrollTop")
        check("Two" in await where(pg) and abs(e2 - e["top"]) < 30, "going back a chapter lands at its end (%s)" % e2)
        await pg.click("#rdStage .rdhost .chnav button")
        await pg.wait_for_timeout(700)
        check("Three" in await where(pg) and await pg.evaluate(V + ".scrollTop") < 5, "the Next chapter button")
        # the wheel: a fast scroll stops at the end, a new roll goes on
        await chapter(pg, "One")
        st = await pg.locator("#rdStage").bounding_box()
        await pg.mouse.move(st["x"] + st["width"] / 2, st["y"] + 60)
        await pg.evaluate(V + ".style.scrollBehavior='auto'")
        await pg.evaluate("(()=>{const v=%s;v.scrollTop=v.scrollHeight-v.clientHeight-150})()" % V)
        await pg.wait_for_timeout(300)
        for _ in range(6):
            await pg.mouse.wheel(0, 100)
            await pg.wait_for_timeout(40)
        await pg.wait_for_timeout(500)
        check("One" in await where(pg), "a fast scroll stops at the end of the chapter (%s)" % await where(pg))
        await pg.mouse.wheel(0, 100)
        await pg.wait_for_timeout(700)
        check("Two" in await where(pg), "rolling on goes to the next chapter (%s)" % await where(pg))
        await pg.mouse.wheel(0, -100)
        await pg.wait_for_timeout(700)
        check("One" in await where(pg) and await pg.evaluate(V + ".scrollTop") > 500, "rolling back up goes to the end of the one before")
        await chapter(pg, "Two")
        await pg.keyboard.press("Backspace")
        await pg.wait_for_timeout(600)
        check("One" in await where(pg) and await pg.evaluate(V + ".scrollTop") > 500, "Back works in the scroll layout")
        await layout(pg, "auto")

        # ---- a dark page: drawings get white paper ----
        await pg.click("#rdAa")
        await pg.click('#rdSet [data-pt="night"]')
        await pg.click("#rdAa")
        await chapter(pg, "One")
        check(await pg.evaluate("getComputedStyle(%s.querySelector('img.drawn')).backgroundColor" % ROOTJS) == "rgb(255, 255, 255)", "a drawing gets white paper on a dark page")
        await shot(pg, "night")

        # ---- a phone ----
        ph = await start(390, 844, True)
        await link(ph, "#r1")
        check("The ferry" in await ph.evaluate("document.getElementById('rdPop').innerText"), "phone: a note opens over the page")
        await shot(ph, "phone-note")
        await ph.tap("#rdTitle")
        h = await ph.evaluate("rdStage.clientHeight")
        await link(ph, "#far")
        d = await ph.evaluate("({h:rdStage.clientHeight,w:document.documentElement.scrollWidth,b:!document.getElementById('rdBack').hidden})")
        check(d["b"] and d["h"] == h and d["w"] <= 390, "phone: Back fits without moving the page (%s, was %s)" % (d, h))
        await shot(ph, "phone-back")
        await ph.tap("#rdBack")
        await ph.wait_for_timeout(600)
        check("One" in await where(ph) or "Page 1 " in await where(ph), "phone: and goes back")

        # a finger pulling on past the end, in the scroll layout
        await ph.tap("#rdAa")
        await ph.tap('#rdSet [data-layout="scroll"]')
        await ph.tap("#rdAa")
        await ph.wait_for_timeout(600)
        await ph.evaluate("(()=>{const v=%s;v.style.scrollBehavior='auto';v.scrollTop=v.scrollHeight})()" % V)
        await ph.wait_for_timeout(300)
        cdp = await ph.context.new_cdp_session(ph)

        async def drag(y0, y1):
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 200, "y": y0}]})
            for k in range(1, 6):
                await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": 200, "y": y0 + (y1 - y0) * k / 5}]})
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            await ph.wait_for_timeout(800)
        await drag(600, 350)
        check("2%" not in await where(ph) and "0% of chapter" in await where(ph), "phone: pulling past the end goes to the next chapter (%s)" % await where(ph))
        await drag(300, 560)
        check(await ph.evaluate(V + ".scrollTop") > 500, "phone: and past the start, to the end of the one before")
        check(not errs, "no page errors (%s)" % errs[:3])
        await br.close()


def run(url, check, shots=None):
    with tempfile.TemporaryDirectory() as d:
        book = os.path.join(d, "places.epub")
        make_book(book)
        asyncio.run(checks(url, book, check, shots))


if __name__ == "__main__":
    bad = []

    def say(ok, msg):
        print(("ok   " if ok else "FAIL ") + msg, flush=True)
        if not ok:
            bad.append(msg)
    with tempfile.TemporaryDirectory() as site:
        subprocess.run([sys.executable, os.path.join(ROOT, "tools", "make_site.py"), site], check=True, stdout=subprocess.DEVNULL)
        srv, address = serve(site)
        run(address, say, sys.argv[1] if len(sys.argv) > 1 else None)
        srv.shutdown()
    print("\n%d problem%s" % (len(bad), "" if len(bad) == 1 else "s"))
    sys.exit(1 if bad else 0)
