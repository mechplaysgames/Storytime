#!/usr/bin/env python3
"""Checks looking books up online, in the desktop version with the websites played by this script: what happens
when an answer is slow, wrong, or doesn't come. Nothing goes to the internet.
Usage: python3 tools/check_lookups.py   (needs Go, Playwright and Chrome, like tools/check_desktop.py)"""
import asyncio, io, json, os, shutil, socket, subprocess, sys, tempfile, time
from urllib.parse import parse_qs, unquote, urlparse

if any(a in ("-h", "--help") for a in sys.argv[1:]):
    sys.exit(print(__doc__))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
problems = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        problems.append(what)


def picture(color):
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (400, 600), color)
    d = ImageDraw.Draw(im)
    for i in range(0, 600, 7):
        d.line((0, i, 400, 600 - i), fill=(i % 255, 90, (i * 3) % 255))
    b = io.BytesIO()
    im.save(b, "JPEG")
    return b.getvalue()


def edition(isbn, publisher):
    return {"editions": {"docs": [{"isbn": [isbn], "publisher": [publisher], "language": ["eng"]}]}}


FINAL = {"title": "Mistborn", "subtitle": "The Final Empire", "author_name": ["Brandon Sanderson"], "first_publish_year": 2006, "number_of_pages_median": 541, "cover_i": 11, **edition("9780765377135", "Tor")}
WELL = {"title": "The Well of Ascension", "author_name": ["Brandon Sanderson"], "first_publish_year": 2007, "number_of_pages_median": 590, "cover_i": 12, **edition("9781250318572", "Tor Fantasy")}
DUNE = {"title": "Dune", "author_name": ["Frank Herbert"], "first_publish_year": 1965, "number_of_pages_median": 592, "isbn": ["9782266320481", "9780441172719"], **edition("9780441172719", "Ace")}
MESSIAH = {"title": "Dune Messiah", "author_name": ["Frank Herbert"], "first_publish_year": 1969, "cover_i": 13, **edition("9780441172696", "Ace")}
MANY = {"title": "The Will of the Many", "author_name": ["James Islington"], "first_publish_year": 2023, "cover_i": 14, "subject": ["series:Hierarchy"], **edition("9781982141172", "Saga Press")}
FEW = {"title": "The Strength of the Few", "author_name": ["James Islington"], "first_publish_year": 2025, "subject": ["series:Hierarchy"]}
EXPANSE = [{"title": t, "first_publish_year": y, "series_name": ["The Expanse"], "series_position": [n]} for t, y, n in
           (("Leviathan Wakes", 2011, "1"), ("Caliban's War", 2012, "2"), ("The Expanse", 2019, "1-3"))]

THIS = time.localtime().tm_year


class Sites:
    """Open Library, Google Books and the rest."""
    def __init__(self):
        self.asked, self.slow, self.down, self.silent = [], {}, False, ""   # (silent: a site the server gave up waiting for)

    async def answer(self, route):
        url = parse_qs(urlparse(route.request.url).query)["url"][0]
        self.asked.append(url)
        for part, secs in self.slow.items():
            if part in url:
                await asyncio.sleep(secs)
        if self.silent and self.silent in url:
            return await route.fulfill(status=504, body="no answer")
        if self.down:
            return await route.fulfill(status=502, body="no connection")
        if "covers.openlibrary.org/b/id/" in url:
            return await route.fulfill(status=200, content_type="image/jpeg", body=picture((40, 90, 140)))
        if "openlibrary.org/search.json" in url:
            q = parse_qs(urlparse(url).query)
            s = unquote((q.get("q") or q.get("title") or [""])[0]).lower()
            docs = []
            if "david mitchell" in (s + (q.get("author") or [""])[0]).lower():
                # three people of that name; the one you have a book by is known by a second question about it
                p = lambda t, k, y, d: {"title": t, "author_name": ["David Mitchell"], "author_key": [k], "first_publish_year": y, "publish_date": [d]}
                if "title:" in s:
                    docs = [p("Cloud Atlas", "OL1A", 2004, "2004")]
                elif q.get("sort") == ["new"]:
                    docs = [p("Mushroom Year", "OL2A", THIS, "Jan 3, %d" % THIS), p("Harbour Lights", "OL1A", THIS, "Jan 2, %d" % THIS), p("Panel Shows", "OL3A", THIS, "Jan 1, %d" % THIS)]
                else:
                    docs = [p("Unruly", "OL3A", 2023, "2023"), p("Utopia Avenue", "OL1A", 2020, "2020"), p("Brush with Fungi", "OL2A", 2010, "2010")]
            elif "9780441172719" in s or s.startswith("dune"):
                docs = [MESSIAH, DUNE] if "isbn" not in s else [DUNE]
            elif "mistborn" in s:
                docs = [FINAL, WELL]
            elif "expanse" in s:
                docs = EXPANSE
            elif "hierarchy" in s and "many" not in s:
                docs = [MANY, FEW]
            elif "will of the many" in s and "hierarchy" not in s:   # (with the series in the title it finds nothing)
                docs = [MANY]
            return await route.fulfill(status=200, content_type="application/json", body=json.dumps({"numFound": len(docs), "docs": docs}))
        if "googleapis.com" in url:
            return await route.fulfill(status=429, body="busy")
        return await route.fulfill(status=404, body="")


async def main(url):
    from playwright.async_api import async_playwright
    web = Sites()
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium") or None)
        pg = await br.new_page(viewport={"width": 1300, "height": 900}, locale="en-US")
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.route("https://**", lambda r: r.abort())
        await pg.route("**/api/fetch?**", web.answer)
        await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
        # the page keeps its parts to itself: a way in for this check
        async def page(route):
            r = await route.fetch()
            t = await r.text()
            at = t.rindex("}\n</script>")
            await route.fulfill(response=r, body=t[:at] + "window.__in=c=>eval(c);\n" + t[at:])
        await pg.route(lambda u: urlparse(u).path == "/", page)
        await pg.goto(url)

        def js(code):
            return pg.evaluate("c=>window.__in(c)", code)

        def until(code, ms=8000):
            return pg.wait_for_function("c=>window.__in(c)", arg=code, timeout=ms)
        await pg.wait_for_function("!!window.__in", timeout=20000)
        await until("booted&&!!desk&&!!assets", 20000)

        # ---------- a new book's details, filled in while you do something else ----------
        web.slow = {"covers.openlibrary.org": 1.5}
        await js("put('m1',clean({title:'Mistborn: The Well of Ascension',author:'Brandon Sanderson',status:'unread',meta:'pending'})).then(()=>{autoMeta()})")
        for _ in range(60):
            if any("/b/id/" in u for u in web.asked):
                break
            await pg.wait_for_timeout(100)
        await js("put('m1',clean({...books.get('m1'),status:'tbr',rating:4}))")
        try:
            await until("books.get('m1').meta!=='pending'")
        except Exception:
            pass
        b = await js("({...books.get('m1')})")
        check(b.get("status") == "tbr" and b.get("rating") == 4, "a change made while a cover downloads is kept (%s, %s)" % (b.get("status"), b.get("rating")))
        check(b.get("isbn") == "9781250318572" and b.get("year") == 2007 and b.get("cover"), "the right book of a series is found, with its cover (%s, %s)" % (b.get("isbn"), b.get("year")))
        web.slow = {}
        web.down = True
        await js("put('m2',clean({title:'Dune',author:'Frank Herbert',status:'unread',meta:'pending'})).then(()=>{autoMeta()})")
        await until("metaTried.has('m2')&&!metaRun")
        web.down = False
        check(await js("books.get('m2').meta") == "pending", "a book added while offline is looked up another time")
        await js("metaTried.clear();autoMeta()")
        await until("books.get('m2').meta!=='pending'")
        b = await js("({...books.get('m2')})")
        check(b.get("isbn") == "9780441172719" and b.get("publisher") == "Ace", "the ISBN is one edition's, not the first in the list (%s, %s)" % (b.get("isbn"), b.get("publisher")))
        check(not b.get("cover"), "another book's cover isn't used when this one has none")

        # ---------- the form: an answer that comes after another book was opened ----------
        await js("put('f1',clean({title:'The Will of the Many: Hierarchy 1',author:'James Islington',status:'unread'})).then(()=>put('f2',clean({title:'A Quiet Garden',status:'unread'}))).then(()=>put('f3',clean({title:'Dune Messiah',author:'Frank Herbert',status:'unread'})))")
        web.slow = {"search.json": 1.2}
        await js("editBook('f3');netFillBook();0")
        await pg.wait_for_timeout(300)
        await js("closeBook();editBook('f2');0")
        await pg.wait_for_timeout(3600)
        v = await js("['title','author','isbn','year','publisher'].map(k=>document.getElementById(k).value).join('|')+'|'+editCover")
        check(v == "A Quiet Garden|||||", "details that arrive late don't go into another book (%s)" % v)
        web.slow = {}
        await js("closeBook();editBook('f1');netFillBook().then(()=>{window.__done=1});0")
        await until("window.__done===1")
        v = await js("document.getElementById('isbn').value")
        check(v == "9781982141172", "a title with its series is found without it (%s)" % v)
        await js("closeBook();editBook();document.getElementById('isbn').value='9780441172719';window.__done=0;netFillBook().then(()=>{window.__done=1});0")
        await until("window.__done===1")
        check(await js("document.getElementById('title').value") == "Dune", "a book is found by its ISBN alone")
        await js("closeBook()")
        # a book file chosen in the form, still being copied when another book is opened
        await js("""(async()=>{const up=uploadBookFile;window.__up=up;uploadBookFile=async f=>{await new Promise(r=>setTimeout(r,1000));return up(f)};
          editBook('f1');ebookIntoForm(new File(['Some words of a book.'],'Will.txt',{type:'text/plain'}));await new Promise(r=>setTimeout(r,500));closeBook();editBook('f2');await new Promise(r=>setTimeout(r,1500));
          closeBook();uploadBookFile=up})()""")
        v = await js("[!!books.get('f1').file,!!books.get('f2').file].join()")
        check(v == "true,false", "a file goes to the book it was chosen for (%s)" % v)

        # ---------- a web page's address with a stray % ----------
        await js("editBook('f2');document.getElementById('webBtn').click();document.getElementById('webText').value='https://example.com/books/100%-wool-socks';document.getElementById('webGo').click();0")
        await pg.wait_for_timeout(500)
        check(not await js("document.getElementById('webGo').disabled"), "an address with a stray % is read")
        await js("document.getElementById('webClose').click();closeBook()")

        # ---------- series ----------
        await js("""(async()=>{await put('s1',clean({title:"Caliban's War",author:'James S. A. Corey',series:'The Expanse',status:'read'}));await put('s2',clean({title:'The Will of the Many',author:'James Islington',series:'Hierarchy',status:'read'}))})()""")
        look = "(async k=>{await lookupSeries(seriesGroups().find(x=>x.key===k));const n=SER_NET[k];return {items:n.items.map(x=>x.t+'#'+x.n),note:n.note,at:n.at}})"
        got = await js(look + "('expanse')")
        check(got["items"] == ["Leviathan Wakes#1", "Caliban's War#2"], "a series is found by Open Library's own list, without sets (%s)" % got["items"])
        check(await js("books.get('s1').seriesN") == 2, "and the number of the book you have is filled in")
        got = await js(look + "('hierarchy')")
        check(len(got["items"]) == 2, "and by its series subject (%s)" % got["items"])
        web.down = True
        again = await js(look + "('hierarchy')")
        check(again["items"] == got["items"] and "work this time" in again["note"], "looking again while offline keeps what was found (%s)" % again["items"])
        web.down = False
        web.asked = []
        v = await js("webGet('https://www.googleapis.com/books/v1/volumes?q=x','').catch(e=>e.code)")
        check(len(web.asked) == 1 and v == "rate_limited", "a site that says it's busy is asked once (%d, %s)" % (len(web.asked), v))

        # ---------- a site that says nothing ----------
        web.asked, web.silent = [], "googleapis.com"
        for _ in range(3):
            await js("webGet('https://www.googleapis.com/books/v1/volumes?q=x','').catch(()=>0)")
        check(len(web.asked) == 2, "a silent site is asked once each time, and left out after two (%d)" % len(web.asked))
        await js("netQuiet.clear()")
        web.silent, web.slow = "", {"googleapis.com": 8}
        t = time.time()
        n = await js("netFind('Dune',null,NET_GRACE).then(r=>r.length)")
        check(n and time.time() - t < 6, "a slow site doesn't hold up what the others found (%s in %.1f s)" % (n, time.time() - t))
        web.slow = {}

        # ---------- Discover: three authors called David Mitchell ----------
        await js("put('d1',clean({title:'Cloud Atlas',author:'David Mitchell',status:'read',rating:5}))")
        got = await js("(async()=>{const a=discAuthors().find(x=>x.name==='David Mitchell');await discAuthor(a);const c=DISC[a.key];return {who:c.who,fresh:c.fresh.map(x=>x.t),best:c.best.map(x=>x.t)}})()")
        check(got == {"who": ["OL1A"], "fresh": ["Harbour Lights"], "best": ["Utopia Avenue"]}, "Discover keeps to the author whose book you have (%s)" % got)

        # ---------- the book databases ----------
        await pg.route("**/api/books/anilist?**", lambda r: r.fulfill(status=403, body=""))
        v = await js("bookSourceGet('anilist','Berserk').then(()=>'',e=>(e.code||'')+'|'+e.message)")
        check(v.startswith("|") and "Hardcover" not in v, "AniList refusing isn't blamed on the Hardcover token (%s)" % v)
        # a comic's details, the same way as a book's: a change made while its cover downloads is kept
        await js("""(async()=>{await put('c1',clean({title:'Saga #1',series:'Saga',seriesN:1,format:'Comic',status:'unread'}));
          const s=cdbSearch,d=cdbDetails,i=cdbImage;cdbSearch=async()=>[{src:'cv',id:1,series:'Saga',number:'1',year:2012,score:9}];cdbDetails=async x=>({...x,writers:['Brian K. Vaughan'],artists:[],image:'https://x/y.jpg'});
          cdbImage=async()=>{await new Promise(r=>setTimeout(r,800));return null};cdbQueue.push('c1');const run=cdbRun();await new Promise(r=>setTimeout(r,300));await put('c1',clean({...books.get('c1'),status:'reading'}));await run;
          cdbSearch=s;cdbDetails=d;cdbImage=i})()""")
        b = await js("({...books.get('c1')})")
        check(b.get("status") == "reading" and b.get("author") == "Brian K. Vaughan", "a comic changed while its cover downloads keeps the change (%s, %s)" % (b.get("status"), b.get("author")))

        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = dict(os.environ, HOME=tmp, XDG_DATA_HOME=os.path.join(tmp, "share"), STORYTIME_PORT=str(port))
    from server_build import build
    proc = subprocess.Popen([build(os.path.join(tmp, "storytime-server")), "--no-window"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        tok = os.path.join(tmp, "share", "storytime", "token")
        for _ in range(100):
            if os.path.exists(tok):
                break
            time.sleep(0.1)
        with open(tok) as f:
            token = f.read().strip()
        asyncio.run(main("http://127.0.0.1:%d/?t=%s" % (port, token)))
    finally:
        proc.terminate()
        proc.wait(5)
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d problem%s" % (len(problems), "" if len(problems) == 1 else "s"))
    sys.exit(1 if problems else 0)
