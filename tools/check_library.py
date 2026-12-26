#!/usr/bin/env python3
"""Check the library's data in the desktop app's page: importing, editing, duplicates, series, backups.

usage: check_library.py

Starts the local server with an empty library of its own (never yours) and drives the page in Chrome.
Each check is a way books or reading history were once lost or changed without being asked.
"""
import asyncio, json, os, re, shutil, subprocess, sys, tempfile, time
if any(a in ('-h', '--help') for a in sys.argv[1:]):
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_desktop import free_port  # noqa: E402
from check_translations import serve  # noqa: E402

problems = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok:
        problems.append(what)


PIC = ("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
FILE = {"id": "ebookfile01", "name": "x.epub", "size": 9, "type": "epub"}
AUDIO = {"id": "audiofile01", "name": "x.m4b", "size": 9, "type": "audio"}


def book(**k):
    return dict({"title": "The Lamp", "author": "Ada Testwright", "status": "unread", "format": "Paperback", "mode": "pages", "progress": 0, "meta": "done", "gq": 1,
                 "genre": "Fantasy", "added": "2026-01-01T12:00:00.000Z", "updated": "2026-01-01T12:00:00.000Z", "rating": 0, "log": [], "thoughts": [], "reads": []}, **k)


async def put(pg, books):
    """these books and no others"""
    await pg.evaluate("""async bs=>{const c=(await claude.use('db')).collection('books');
      for(const d of (await c.get()).docs)await c.doc(d.id).delete();for(const [k,b] of Object.entries(bs))await c.doc(k).set(b)}""", books)
    await pg.wait_for_timeout(350)


async def lib(pg):
    return await pg.evaluate("async()=>Object.fromEntries((await (await claude.use('db')).collection('books').get()).docs.map(d=>[d.id,d.data()]))")


async def edit_save(pg, id, change=""):
    await pg.evaluate("id=>{editBook(id)}", id)
    if change:
        await pg.evaluate(change)
    await pg.evaluate("document.getElementById('save').click()")
    await pg.wait_for_function("!document.getElementById('m').classList.contains('on')", timeout=4000)
    await pg.wait_for_timeout(200)
    return (await lib(pg))[id]


async def page_status(pg, id, st):
    """the Status menu on a book's own page"""
    await pg.evaluate("id=>{location.hash='#book/'+id}", id)
    await pg.wait_for_selector("#bpStatus", timeout=4000)
    await pg.select_option("#bpStatus", st)
    await pg.wait_for_timeout(300)
    await pg.evaluate("location.hash='#library'")
    await pg.wait_for_timeout(200)


async def import_text(pg, text):
    await put(pg, {})
    await pg.evaluate("document.getElementById('importBtn').click()")
    await pg.fill("#ioText", text)
    await pg.evaluate("document.getElementById('ioGo').click()")
    await pg.wait_for_function("!document.getElementById('io').classList.contains('on')", timeout=6000)
    await pg.wait_for_timeout(200)
    return list((await lib(pg)).values())


async def desktop(br, url):
    pg = await br.new_page(viewport={"width": 1300, "height": 900}, locale="en-US")
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.route("https://**", lambda r: r.abort())
    await pg.route("**/api/fetch**", lambda r: r.fulfill(status=502, body=""))
    await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
    await pg.goto(url)
    await pg.wait_for_function("window.claude&&!document.getElementById('libBtn').hidden", timeout=20000)
    await pg.wait_for_timeout(1000)

    # ---------- the editor keeps what it doesn't show ----------
    sync = {"f": "ebookfile01", "p": [[0.5, 900]]}
    await put(pg, {"b1": book(status="tbr", queue=2000, pagesEst=310), "b2": book(title="Listen", format="Audiobook", mode="time", mins=600, file=AUDIO, sync=sync)})
    b = await edit_save(pg, "b1")
    check(b.get("queue") == 2000, "saving a book keeps its place in Up next (%s)" % b.get("queue"))
    check(b.get("pagesEst") == 310, "saving a book keeps its estimated length")
    b = await edit_save(pg, "b2")
    check(b.get("sync") == sync, "saving an audiobook keeps the places matched to its ebook")
    await put(pg, {"b1": book(status="dnf", pages=300, progress=90, started="2026-02-01", finished="2026-02-09")})
    b = await edit_save(pg, "b1")
    check(b.get("finished") == "2026-02-09", "a book you didn't finish keeps the date you stopped (%s)" % b.get("finished"))

    # changed elsewhere (a phone, the reader) while its form was open here
    await put(pg, {"b1": book(status="reading", pages=300, progress=30, started="2026-02-01")})
    await pg.evaluate("editBook('b1')")
    await pg.evaluate("""async()=>{const c=(await claude.use('db')).collection('books'),d=c.doc('b1');await d.set({...(await d.get()).data(),progress:200,desc:'Found online'})}""")
    await pg.wait_for_timeout(300)
    await pg.evaluate("document.getElementById('location').value='Hall';document.getElementById('save').click()")
    await pg.wait_for_timeout(500)
    b = (await lib(pg))["b1"]
    check((b["progress"], b.get("desc"), b.get("location")) == (200, "Found online", "Hall"), "saving a form keeps what changed elsewhere meanwhile (%s, %s, %s)" % (b["progress"], b.get("desc"), b.get("location")))

    # Undo after a status change takes back that change, not a highlight made since
    await page_status(pg, "b1", "read")
    await pg.evaluate("""async()=>{const c=(await claude.use('db')).collection('books'),d=c.doc('b1');await d.set({...(await d.get()).data(),thoughts:[{id:'q1',at:'2026-03-01T10:00:00.000Z',text:'Kept',kind:'quote'}]})}""")
    await pg.wait_for_timeout(300)
    await pg.evaluate("document.getElementById('toastBtn').click()")
    await pg.wait_for_timeout(400)
    b = (await lib(pg))["b1"]
    check((b["status"], b["progress"], b.get("finished"), len(b["thoughts"])) == ("reading", 200, None, 1), "Undo keeps a highlight made since (%s, %s, %s, %d)" % (b["status"], b["progress"], b.get("finished"), len(b["thoughts"])))

    # ---------- lending a book you've read ----------
    read = book(status="read", pages=300, progress=300, started="2026-02-01", finished="2026-02-09", log=[{"d": "2026-02-09", "p": 100}])
    for how in ("editor", "book page", "bulk edit"):
        await put(pg, {"b1": read})
        if how == "editor":
            await edit_save(pg, "b1", "(()=>{const s=document.getElementById('status');s.value='lent';s.dispatchEvent(new Event('change'))})()")
        elif how == "book page":
            await page_status(pg, "b1", "lent")
        else:
            await pg.evaluate("document.getElementById('selTog').click();toggleSel('b1',true);const s=document.getElementById('bulkSt');s.value='lent';s.onchange()")
            await pg.wait_for_timeout(300)
            await pg.evaluate("document.getElementById('bulkDone').click()")
        await pg.wait_for_timeout(300)
        b = (await lib(pg))["b1"]
        fin = [r["f"] for r in b.get("reads") or []] + ([b["finished"]] if b.get("finished") else [])
        check(b["status"] == "lent" and fin == ["2026-02-09"], "lending a finished book from the %s keeps that you read it (%s)" % (how, fin))

    # lent, back again and finished a second time: two reads, neither counted twice
    await page_status(pg, "b1", "read")
    b = (await lib(pg))["b1"]
    ends = sorted([r["f"] for r in b.get("reads") or []] + [b["finished"]])
    check(ends[0] == "2026-02-09" and len(ends) == len(set(ends)) <= 2, "a lent book that comes back read isn't counted twice (%s)" % ends)

    # ---------- a save the computer couldn't make ----------
    await pg.route("**/api/db**", lambda r: r.fulfill(status=507, content_type="application/json", body='{"error":"full"}') if r.request.method == "POST" else r.continue_())
    await pg.evaluate("editBook('b1')")
    await pg.evaluate("document.getElementById('location').value='Attic';document.getElementById('save').click()")
    await pg.wait_for_timeout(900)
    t = await pg.text_content("#notice")
    check("saved yet" in t, "a full disk is said at the top of the library (%s)" % t[:50])
    await pg.unroute("**/api/db**")
    await pg.wait_for_function("!document.getElementById('notice').textContent.includes('saved yet')", timeout=12000)
    with open(os.path.join(os.environ["LIB_DATA"], "db.json"), encoding="utf-8") as h:
        on_disk = h.read()
    check("Attic" in on_disk, "the change is saved once there is room again")

    # ---------- duplicates ----------
    await put(pg, {"b1": book(pages=300, desc="long", isbn="9780306406157", publisher="P", year=1990, tags=["a"], file=FILE),
                   "b2": book(status="read", rating=4.5, finished="2026-03-01", started="2026-02-20", narrator="N", moods=["dark"], pace="slow", kids=True, sessions=[{"d": "2026-03-01", "m": 30, "p0": 50, "p1": 100}])})
    await pg.evaluate("document.getElementById('dupBtn').click();document.getElementById('dupAll').click()")
    await pg.wait_for_timeout(500)
    m = list((await lib(pg)).values())
    check(len(m) == 1 and m[0]["rating"] == 4.5, "merging duplicates keeps the rating")
    check(len(m) == 1 and len(m[0].get("sessions") or []) == 1, "merging duplicates keeps timed reading")
    check(len(m) == 1 and m[0].get("moods") == ["dark"] and m[0].get("pace") == "slow" and m[0].get("kids") is True, "merging duplicates keeps moods, pace and the kids' mark")
    await put(pg, {"b1": read, "b2": dict(read, started="2025-01-01", finished="2025-01-20", log=[])})
    await pg.evaluate("document.getElementById('dupAll').disabled=false;document.getElementById('dupAll').click()")
    await pg.wait_for_timeout(500)
    m = list((await lib(pg)).values())
    fin = sorted([r["f"] for r in m[0].get("reads") or []] + [m[0]["finished"]])
    check(fin == ["2025-01-20", "2026-02-09"], "merging two finished copies keeps both reads (%s)" % fin)
    await put(pg, {"b1": book(format="E-book", file=FILE), "b2": book(format="Audiobook", mode="time", mins=600, file=AUDIO)})
    await pg.evaluate("document.getElementById('dupAll').disabled=false;document.getElementById('dupAll').click()")
    await pg.wait_for_timeout(500)
    check(len(await lib(pg)) == 2, "an ebook and its audiobook aren't duplicates to be merged")
    await pg.evaluate("document.getElementById('dupClose').click()")

    # ---------- importing ----------
    gr = "Book Id,Title,Author,My Rating,Number of Pages,Exclusive Shelf,Bookshelves,Original Publication Year\n"
    m = await import_text(pg, gr + '1,Emma,Jane Austen,5,352.0,read,"book-club, signed",1815.0\n')
    check(m[0]["pages"] == 352 and m[0]["year"] == 1815, "“352.0” pages is 352 (%s, %s)" % (m[0]["pages"], m[0]["year"]))
    check(sorted(m[0]["tags"]) == ["book club", "signed"], "every Goodreads shelf of your own becomes a tag (%s)" % m[0]["tags"])
    m = await import_text(pg, 'Title,Author\n"The Book of ""Yes""",A B\n12" Records,C D\nThird,E F\n')
    check(sorted(x["title"] for x in m) == ['12" Records', 'The Book of "Yes"', 'Third'], "quotes inside titles survive an import (%s)" % sorted(x["title"] for x in m))
    m = await import_text(pg, "Stand by Me by Ada Testwright\nDeath by Black Hole — Neil Tyson\nEmma by Jane Austen")
    check(sorted((x["title"], x["author"]) for x in m) == [("Death by Black Hole", "Neil Tyson"), ("Emma", "Jane Austen"), ("Stand by Me", "Ada Testwright")], "“by” inside a pasted title stays in the title (%s)" % sorted((x["title"], x["author"]) for x in m))
    full = book(title="Listen", format="Audiobook", mode="time", mins=600, progress=300, status="lent", lentTo="Sam", lentDue="2027-01-05", narrator="N One", moods=["dark"], pace="slow")
    await put(pg, {"b1": full})
    await pg.evaluate("document.getElementById('exportBtn').click()")
    csv = await pg.input_value("#ioText")
    m = (await import_text(pg, csv))[0]
    lost = [k for k in ("mins", "progress", "lentTo", "lentDue", "narrator", "moods", "pace") if m.get(k) != full[k]]
    check(not lost, "an exported list imports again with nothing missing (%s)" % ", ".join(lost))
    f = os.path.join(tempfile.mkdtemp(), "list.csv")
    with open(f, "w") as h:
        h.write("Title,Author\nA,B\n")
    got = []
    for _ in range(2):
        await pg.evaluate("document.getElementById('importBtn').click()")
        await pg.set_input_files("#ioFile", f)
        await pg.wait_for_timeout(200)
        got.append(len(await pg.input_value("#ioText")))
        await pg.evaluate("document.getElementById('ioClose').click()")
    print("     (same file chosen twice: %s)" % got)
    # a list saved by Excel where the comma is the decimal sign: its own separator, and the older Windows letters
    with open(f, "wb") as h:
        h.write("Title;Author;Rating\r\nDer Vorleser für Ähren;Jörg Müller;4,5\r\n".encode("cp1252"))
    await put(pg, {})
    await pg.evaluate("document.getElementById('importBtn').click()")
    await pg.set_input_files("#ioFile", f)
    await pg.wait_for_timeout(200)
    await pg.click("#ioGo")
    await pg.wait_for_function("!document.getElementById('io').classList.contains('on')", timeout=6000)
    m = list((await lib(pg)).values())
    check([(x["title"], x["author"], x["rating"]) for x in m] == [("Der Vorleser für Ähren", "Jörg Müller", 4.5)], "a list from Excel with semicolons keeps its letters and half stars (%s)" % [(x["title"], x["author"], x["rating"]) for x in m])
    # dates that could be read two ways are asked about
    await put(pg, {})
    await pg.evaluate("document.getElementById('importBtn').click()")
    await pg.fill("#ioText", "Title,Author,Status,Date Read\nA,B,read,03/04/2024\n")
    await pg.click("#ioGo")
    asked_first = await pg.is_visible("#ioDates") and await pg.input_value("#ioOrder") == "month" and not await lib(pg)
    await pg.select_option("#ioOrder", "day")
    await pg.click("#ioGo")
    await pg.wait_for_function("!document.getElementById('io').classList.contains('on')", timeout=6000)
    m = list((await lib(pg)).values())
    check(asked_first and m[0]["finished"] == "2024-04-03", "a file with 03/04/2024 asks which comes first (%s, %s)" % (asked_first, m[0]["finished"]))
    long = "Word " * 3000
    m = await import_text(pg, 'Title,Author,Review\nA,B,"%s"\n' % long)
    check(len(m[0]["notes"]) == len(long.strip()), "a long review comes across whole (%d)" % len(m[0]["notes"]))
    # a newer export of books you already have
    gr = "Book Id,Title,Author,My Rating,Date Read,Exclusive Shelf,My Review,Read Count\n"
    mine = {"b1": book(title="Circe", author="Madeline Miller", status="reading", started="2026-01-02", pages=300, progress=120, location="Hall"),
            "b2": book(title="Emma", author="Jane Austen", status="read", started="2024-01-01", finished="2024-01-20", rating=3, notes="My own words"),
            "b3": book(title="Quiet", author="Susan Cain", status="read", finished="2025-01-20", rating=2)}
    await put(pg, mine)
    text = gr + "1,Circe: A Novel,Madeline Miller,5,2026/02/01,read,Lovely.,1\n2,Emma,Jane Austen,3,2026/03/01,read,Other words,2\n3,Quiet,Susan Cain,4,2025/01/20,read,,1\n4,New One,Ann Lee,0,,to-read,,0\n"

    async def again():
        await pg.evaluate("document.getElementById('importBtn').click()")
        await pg.fill("#ioText", text)
        await pg.click("#ioGo")
        await pg.wait_for_function("!document.getElementById('ioUp').hidden||!document.getElementById('io').classList.contains('on')", timeout=6000)
        return await pg.is_visible("#ioUp")
    shown = await again()
    now = await lib(pg)
    check(shown and len(now) == 4 and all(now[k]["status"] == mine[k]["status"] for k in mine), "a newer export adds the new book and asks before changing the others (%s, %d)" % (shown, len(now)))
    t = await pg.inner_text("#ioUp")
    check("2 books" in t and "Quiet" not in t and "(1)" in t, "and says what it would change (%s)" % t.replace("\n", " | ")[:300])
    await pg.check("#ioRate")
    check("Quiet" in await pg.inner_text("#ioUpList"), "ratings that differ are only taken when asked")
    if os.environ.get("SHOT"):
        await pg.screenshot(path=os.environ["SHOT"])
    await pg.click("#ioUpGo")
    await pg.wait_for_function("!document.getElementById('io').classList.contains('on')", timeout=6000)
    await pg.wait_for_timeout(300)
    now = await lib(pg)
    a, b, c = now["b1"], now["b2"], now["b3"]
    check((a["status"], a["started"], a["finished"], a["rating"], a["notes"], a["location"], a["title"]) == ("read", "2026-01-02", "2026-02-01", 5, "Lovely.", "Hall", "Circe"), "a book finished since is marked read, and keeps what you wrote (%s, %s)" % (a["status"], a["finished"]))
    check(b["finished"] == "2026-03-01" and [r["f"] for r in b["reads"]] == ["2024-01-20"] and b["notes"] == "My own words" and c["rating"] == 4, "a reread keeps the earlier dates (%s, %s)" % (b["finished"], b["reads"]))
    await pg.click("#toastBtn")
    await pg.wait_for_timeout(600)
    now = await lib(pg)
    check(all((now[k].get(f) or None) == (mine[k].get(f) or None) for k in mine for f in ("status", "rating", "notes", "reads")) and now["b1"]["progress"] == 120, "Undo puts them all back")
    await again()
    await pg.click("#ioUpGo")
    await pg.wait_for_function("!document.getElementById('io').classList.contains('on')", timeout=6000)
    await pg.wait_for_timeout(300)
    text = text.replace("Susan Cain,4", "Susan Cain,2")
    check(not await again(), "the same export a second time has nothing to add")

    # ---------- series ----------
    await put(pg, {"b1": dict(read, title="One", series="Lamp", seriesN=1), "b2": book(title="One", format="Audiobook", mode="time", mins=600, series="Lamp", seriesN=1)})
    await pg.evaluate("location.hash='#series'")
    await pg.wait_for_timeout(500)
    t = await pg.text_content("#serList")
    check("1 of 1 read" in t, "the ebook and audiobook of a book count once in its series (%s)" % t.strip()[:60])
    await put(pg, {"b1": book(title="Big", series="Lamp", seriesN=90000)})
    n = await pg.evaluate("document.querySelectorAll('#serList .sbk').length")
    check(n < 200, "a series number like 90000 doesn't fill the page with gaps (%d)" % n)
    await pg.evaluate("location.hash='#library'")

    # ---------- a change made while a new book's cover is being fetched ----------
    await put(pg, {})
    vol = json.dumps({"items": [{"volumeInfo": {"title": "Slow Cover", "authors": ["Ada Testwright"], "publishedDate": "1999", "pageCount": 222, "imageLinks": {"thumbnail": "https://books.google.com/x.jpg"}}}]})
    asked = asyncio.Event()

    async def fetch(r):
        u = r.request.url
        if "bin=1" in u:
            asked.set()
            await asyncio.sleep(2.5)
            await r.fulfill(status=404, body="")
        elif "googleapis" in u:
            await r.fulfill(status=200, content_type="application/json", body=vol)
        else:
            await r.fulfill(status=502, body="")
    await pg.unroute("**/api/fetch**")
    await pg.route("**/api/fetch**", fetch)
    await pg.evaluate("document.getElementById('importBtn').click()")
    await pg.fill("#ioText", "Slow Cover — Ada Testwright")
    await pg.evaluate("document.getElementById('ioGo').click()")
    try:
        await asyncio.wait_for(asked.wait(), 15)
        id = list(await lib(pg))[0]
        await page_status(pg, id, "tbr")
        for _ in range(60):
            await pg.wait_for_timeout(300)
            b = (await lib(pg))[id]
            if b["meta"] == "done":
                break
        check(b["status"] == "tbr" and b["year"] == 1999, "a change made while details are looked up isn't undone (%s, %s)" % (b["status"], b["year"]))
    except asyncio.TimeoutError:
        check(False, "the cover look-up never started")
    check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
    await pg.close()


BACKUP = {"app": "storytime", "v": 1, "at": "2026-12-01T00:00:00Z", "books": {"r1": book(title="Restored", cover="oldcover01")}, "authors": {}, "publishers": {},
          "covers": {}, "meta": {"goals": {"2026": 24}}, "blobs": {"oldcover01": PIC}}


async def framed(br):
    """The page as Claude shows it: in a frame where confirm() and prompt() do nothing."""
    site = tempfile.mkdtemp()
    shutil.copy(os.path.join(ROOT, "web", "index.html"), site)
    srv, base = serve(site)
    base = base.replace("/demo/", "/")
    pg = await br.new_page(viewport={"width": 1300, "height": 900}, locale="en-US")
    await pg.route("https://**", lambda r: r.abort())
    await pg.add_init_script("""localStorage.setItem('storytime-lang','en');
      if(self!==top&&!localStorage.fake)window.claude={use:async n=>n==='assets'?{upload:async()=>window.noRoom?Promise.reject({code:'quota_or_state'}):{id:'newcover01'}}:null}""")
    await pg.goto(base + "none")
    await pg.set_content('<iframe sandbox="allow-scripts allow-same-origin" src="%sindex.html" style="width:1200px;height:850px"></iframe>' % base)
    await pg.wait_for_timeout(2500)
    fr = pg.frames[1]
    saved = "()=>JSON.parse(localStorage.getItem('storytime-books')||'{}')"

    async def restore(o):
        await fr.evaluate("document.getElementById('bakBtn').click();document.getElementById('bakPaste').click()")
        await fr.fill("#bakText", json.dumps(o))
        await fr.evaluate("document.getElementById('bakGo').click()")
        await pg.wait_for_timeout(500)
        if await fr.evaluate("!!document.getElementById('bakYes')"):
            await fr.evaluate("document.getElementById('bakYes').click()")
        await pg.wait_for_timeout(900)
        return await fr.evaluate(saved), await fr.text_content("#bakMsg")
    b, msg = await restore(BACKUP)
    check("r1" in b, "Restore works where pop-ups are blocked, as in Claude (%s)" % msg)
    check(b.get("r1", {}).get("cover") == "newcover01", "a restored book gets its cover")
    goals = await fr.evaluate("localStorage.getItem('storytime-books-goals')")
    check("24" in (goals or ""), "a restored reading goal is kept")
    # images that can't be stored are said so
    await fr.evaluate("window.noRoom=true")
    b, msg = await restore(dict(BACKUP, books={"r2": book(title="Two", cover="oldcover01")}))
    check("couldn" in msg.lower(), "Restore says when pictures couldn't be restored (%s)" % msg)
    # the browser's storage is full
    await fr.evaluate("(()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='storytime-books')throw new DOMException('full','QuotaExceededError');return set.call(this,k,v)}})()")
    b, msg = await restore(dict(BACKUP, books={"r3": book(title="Three")}, blobs={}))
    check("r3" not in b and "Restored 1 book" not in msg, "Restore doesn't claim books that weren't saved (%s)" % msg)
    await fr.evaluate("document.getElementById('bakClose').click();document.getElementById('addBtn').click()")
    await fr.fill("#title", "Lost?")
    await fr.evaluate("document.getElementById('save').click()")
    await pg.wait_for_timeout(500)
    t = await fr.text_content("#toastMsg")
    check("Added" not in t, "adding a book says so when this browser has no room to save it (%s)" % t)
    srv.shutdown()


async def devices(br, url):
    """the same library in two windows, closing one mid-page, and the backups the desktop app makes"""
    async def window():
        ctx = await br.new_context(viewport={"width": 1300, "height": 900}, locale="en-US", accept_downloads=True)
        pg = await ctx.new_page()
        await pg.route("https://**", lambda r: r.abort())
        await pg.route("**/api/fetch**", lambda r: r.fulfill(status=502, body=""))
        await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
        await pg.goto(url)
        await pg.wait_for_function("window.claude&&!document.getElementById('libBtn').hidden", timeout=20000)
        await pg.wait_for_timeout(700)
        return pg

    def saved():
        with open(os.path.join(os.environ["LIB_DATA"], "db.json")) as f:
            return json.load(f)

    CHANGE = "async([id,v])=>{const d=(await claude.use('db')).collection('books').doc(id);await d.set({...(await d.get()).data(),...v})}"
    a = await window()
    await put(a, {"b1": book(status="reading", pages=300, progress=10, started="2026-02-01")})
    b = await window()
    # b hears nothing for a while (a phone without Wi-Fi), and both change the same book
    await b.context.set_offline(True)
    await b.evaluate(CHANGE, ["b1", {"progress": 120, "thoughts": [{"id": "t1", "text": "On the train", "at": "2026-03-01T10:00:00.000Z", "p": 40}]}])
    await a.evaluate(CHANGE, ["b1", {"rating": 4, "thoughts": [{"id": "t2", "text": "At the desk", "at": "2026-03-01T11:00:00.000Z", "p": 3}]}])
    await a.wait_for_timeout(400)
    await b.context.set_offline(False)
    for _ in range(24):
        await b.wait_for_timeout(500)
        got = [(await lib(p))["b1"] for p in (a, b)] + [saved()["books/b1"]]
        if all((x["progress"], x["rating"], sorted(t["id"] for t in x["thoughts"])) == (120, 4, ["t1", "t2"]) for x in got):
            break
    check(all((x["progress"], x["rating"], sorted(t["id"] for t in x["thoughts"])) == (120, 4, ["t1", "t2"]) for x in got),
          "two devices changing one book keep both changes, and both show them (%s)" % [(x["progress"], x["rating"], len(x["thoughts"])) for x in got])
    await b.close()

    # the window closed straight after turning pages, in a book with more highlights than a closing page can send whole
    text = "Chapter 1\n\n" + "\n\n".join(("This is paragraph number %d of a long story about a lamp and the sea. " % i) * 6 for i in range(400))
    fid = await a.evaluate("t=>claude.use('assets').then(a=>a.upload(new Blob([t]),{type:'text/plain'})).then(x=>x.id)", text)
    hl = [{"id": "h%d" % i, "s": 0, "o": i * 10, "l": 5, "c": "y", "q": "q" * 150, "n": "", "p": 1, "at": "2026-01-01T00:00:00Z"} for i in range(500)]
    await put(a, {"b1": book(status="reading", pages=300, hl=hl, file={"id": fid, "name": "x.txt", "size": len(text), "type": "txt"})})
    c = await window()
    await c.evaluate("location.hash='#book/b1'")
    await c.get_by_role("button", name=re.compile("Read")).first.click()
    await c.wait_for_timeout(1500)
    for _ in range(5):
        await c.keyboard.press("ArrowRight")
        await c.wait_for_timeout(60)
    here = await c.inner_text("#rdPct")
    await c.close(run_before_unload=True)
    await a.wait_for_timeout(1200)
    s = saved()["books/b1"]
    check(here != "0%" and round((s.get("pos") or {}).get("p", -1)) in (int(here[:-1]), int(here[:-1]) + 1) and len(s["hl"]) == 500, "closing straight after a page turn keeps the page (%s, saved %s)" % (here, s.get("pos")))

    # the same, with more changed at once than a closing page may send
    c = await window()
    await c.evaluate("""async()=>{const d=(await claude.use('db')).collection('books').doc('b1'),b=(await d.get()).data();
      addEventListener('pagehide',()=>{d.set({...b,rating:5,hl:b.hl.map(h=>({...h,n:'changed'}))})})}""")
    await c.close(run_before_unload=True)
    await a.wait_for_timeout(1200)
    check(saved()["books/b1"]["rating"] == 5, "a closing window with a lot to send still sends the book's own fields")

    # a change noted as the window closed, which never arrived, is sent the next time
    d = await window()
    op = {"op": "patch", "path": "books/b1", "data": {"rating": 3}, "gone": [], "lists": {}, "st": "reading", "t": int(time.time() * 1000)}
    await d.evaluate("o=>localStorage.setItem('storytime-unsent.gone',JSON.stringify([o]))", op)
    await d.reload()
    await d.wait_for_timeout(2500)
    check(saved()["books/b1"]["rating"] == 3 and not await d.evaluate("Object.keys(localStorage).some(k=>k.startsWith('storytime-unsent'))"), "a change that didn't get out before closing is sent the next time")

    # …but one that did arrive, or is older than what's there now, doesn't hide the newer one
    old = {**op, "data": {"progress": 50}, "t": int(time.time() * 1000) - 5000}
    await a.evaluate(CHANGE, ["b1", {"progress": 200}])
    await a.wait_for_timeout(400)
    await d.evaluate("o=>localStorage.setItem('storytime-unsent.gone',JSON.stringify([o]))", old)
    await d.reload()
    await d.wait_for_timeout(1500)
    check((await lib(d))["b1"]["progress"] == 200 == saved()["books/b1"]["progress"], "an older change left from before doesn't show over a newer one")

    # one file with everything, and back from it
    await d.evaluate("document.getElementById('bakBtn').click()")
    async with d.expect_download() as dl:
        await d.evaluate("document.getElementById('bakSave').click()")
    got = await dl.value
    zf = os.path.join(os.environ["LIB_DATA"], got.suggested_filename)
    await got.save_as(zf)
    import zipfile
    with zipfile.ZipFile(zf) as z:
        names = z.namelist()
    check(got.suggested_filename.endswith(".zip") and "library.json" in names and "files/" + fid in names, "the backup file has the library and the book's file (%s)" % names)
    await put(a, {"b9": book(title="Added after")})
    os.remove(os.path.join(os.environ["LIB_DATA"], "blobs", fid))
    await d.set_input_files("#bakFile", zf)
    await d.wait_for_selector("#bakAsk:not([hidden])", timeout=5000)
    async with d.expect_navigation():
        await d.evaluate("document.getElementById('bakYes').click()")
    s = saved()
    check("books/b1" in s and "books/b9" in s and os.path.exists(os.path.join(os.environ["LIB_DATA"], "blobs", fid)), "restoring it brings back the book and its file, and keeps what's new")

    # an earlier day
    old = os.path.join(os.environ["LIB_DATA"], "daily-backups", "db-2026-01-05.json")
    with open(old, "w") as f:
        json.dump({"books/o1": book(title="From January")}, f)
    await d.wait_for_timeout(1200)
    await d.evaluate("document.getElementById('bakBtn').click()")
    await d.wait_for_selector("#bakDays:not([hidden])", timeout=5000)
    opts = await d.eval_on_selector_all("#bakDay option", "o=>o.map(x=>x.textContent)")
    await d.select_option("#bakDay", "db-2026-01-05.json")
    await d.evaluate("document.getElementById('bakDayGo').click()")
    await d.wait_for_selector("#bakAsk:not([hidden])", timeout=5000)
    async with d.expect_navigation():
        await d.evaluate("document.getElementById('bakYes').click()")
    await d.wait_for_timeout(5500)
    s = [k for k in saved() if k.startswith("books/")]
    check(s == ["books/o1"] and list(await lib(d)) == ["o1"] and list(await lib(a)) == ["o1"], "going back to a day shows that day's library, in every window (%s; %s)" % (s, opts))
    await a.context.close()
    await d.context.close()


async def main(url):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium") or None)
        for part in (lambda: desktop(br, url), lambda: devices(br, url), lambda: framed(br)):
            try:
                await part()
            except Exception as e:
                check(False, "a check stopped: %s" % str(e)[:400])
        await br.close()


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    home = os.path.join(tmp, "home")
    os.makedirs(home)
    port = free_port()
    env = dict(os.environ, HOME=home, XDG_DATA_HOME=os.path.join(home, ".local", "share"), STORYTIME_PORT=str(port))
    from server_build import build
    proc = subprocess.Popen([build(os.path.join(tmp, "storytime-server")), "--no-window"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        tok = os.path.join(home, ".local", "share", "storytime", "token")
        for _ in range(100):
            if os.path.exists(tok):
                break
            time.sleep(0.1)
        with open(tok) as f:
            token = f.read().strip()
        os.environ["LIB_DATA"] = os.path.dirname(tok)
        asyncio.run(main("http://127.0.0.1:%d/?t=%s" % (port, token)))
    finally:
        proc.terminate()
        proc.wait(5)
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d problem%s" % (len(problems), "" if len(problems) == 1 else "s"))
    sys.exit(1 if problems else 0)
