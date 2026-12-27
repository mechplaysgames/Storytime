#!/usr/bin/env python3
"""Exercise the desktop app's own features with its real server: the inbox folder, catalogs, comics,
folders, profiles, live changes between devices and the bundled dictionary. Builds the server (windows/,
in Go, with tools/server_build.py), starts it with a made-up home folder, and drives the page in Chromium.

usage: check_desktop.py   (needs playwright and go; run tools/fetch_fonts.py fonts first to include the dictionary)
"""
import asyncio, base64, http.server, json, zipfile, os, shutil, socket, subprocess, sys, tempfile, threading, time
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from check_reader import make_epub, make_pdf  # noqa: E402
from check_accessibility import AUDIT  # noqa: E402

problems = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        problems.append(what)


# a small OPDS catalog, like Calibre's, that wants a password
def opds_server(epub_path):
    with open(epub_path, "rb") as f:
        epub = f.read()
    def feed(title, entries, extra=""):
        return ('<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog">'
                '<title>%s</title><link rel="search" type="application/opensearchdescription+xml" href="/opds/search.xml"/>%s%s</feed>' % (title, extra, entries))
    book = ('<entry><title>%s</title><author><name>%s</name></author><summary>%s</summary>'
            '<link rel="http://opds-spec.org/image/thumbnail" type="image/png" href="/opds/t.png"/>'
            '<link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="%s"/></entry>')
    pages = {
        "/opds/root.xml": feed("Home shelf", '<entry><title>New books</title><summary>Added lately</summary>'
                              '<link rel="subsection" type="application/atom+xml;profile=opds-catalog;kind=acquisition" href="new.xml"/></entry>'),
        "/opds/new.xml": feed("New books", book % ("The Lamp", "Ada Testwright", "A keeper and a lighthouse.", "/files/lamp.epub")
                              + book % ("Second Light", "B. Writer", "Another book.", "/files/second.epub"), '<link rel="next" type="application/atom+xml" href="new2.xml"/>'),
        "/opds/new2.xml": feed("New books", book % ("Third Tide", "C. Author", "Page two.", "/files/third.epub")),
        "/opds/search.xml": '<?xml version="1.0"?><OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><Url type="application/atom+xml" template="/opds/find?q={searchTerms}"/></OpenSearchDescription>',
    }
    asked = []
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass
        def do_GET(self):
            asked.append(self.path)
            if self.headers.get("Authorization") != "Basic " + base64.b64encode(b"reader:se cret").decode():
                self.send_response(401); self.send_header("WWW-Authenticate", 'Basic realm="x"'); self.end_headers(); return
            if self.path.startswith("/opds/find?q="):
                body, ct = feed("Search", book % ("Lamp Found", "Ada Testwright", "Found it.", "/files/lamp.epub")).encode(), "application/atom+xml"
            elif self.path in pages:
                body, ct = pages[self.path].encode(), "application/atom+xml"
            elif self.path.startswith("/files/"):
                body, ct = epub, "application/epub+zip"
            else:
                body, ct = b"", "text/plain"
            self.send_response(200 if body else 404); self.send_header("Content-Type", ct); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, asked


def make_audiobooks(d):
    """Two short audiobooks with chapters and covers (needs ffmpeg): an M4B and an MP3."""
    if not shutil.which("ffmpeg"):
        return None
    from PIL import Image
    Image.new("RGB", (300, 450), (40, 90, 140)).save(os.path.join(d, "cover.jpg"))
    out = []
    for name, title, ext, codec in (("voyage", "The Sea Voyage", "m4b", "aac"), ("harbour", "Harbour Lights", "mp3", "libmp3lame")):
        meta = os.path.join(d, name + ".txt")
        with open(meta, "w") as f:
            f.write(";FFMETADATA1\ntitle=%s\nartist=Ada Testwright\nalbum=%s\ndate=1911\n" % (title, title))
            for a, b, t in ((0, 60000, "Setting Sail"), (60000, 130000, "The Storm"), (130000, 180000, "Landfall")):
                f.write("[CHAPTER]\nTIMEBASE=1/1000\nSTART=%d\nEND=%d\ntitle=%s\n" % (a, b, t))
        path = os.path.join(d, "%s.%s" % (name, ext))
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=180", "-i", meta, "-i", os.path.join(d, "cover.jpg"),
                        "-map", "0:a", "-map", "2:v", "-map_metadata", "1", "-map_chapters", "1", "-c:a", codec, "-b:a", "32k", "-c:v", "mjpeg"]
                       + (["-disposition:v", "attached_pic"] if ext == "m4b" else ["-id3v2_version", "3"]) + [path], check=True)
        out.append(path)
    return out


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def main(url, home):
    from playwright.async_api import async_playwright
    inbox = os.path.join(home, "Downloads", "Storytime Inbox")
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium") or None, args=["--autoplay-policy=no-user-gesture-required"])
        pg = await br.new_page(viewport={"width": 1300, "height": 900}, locale="en-US")
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.route("https://**", lambda r: r.abort())
        await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
        # every comic is read in pieces here (normally only big ones are), so that way is tried by everything below
        await pg.add_init_script("window.__cbzPieces=1")
        ranges = []
        pg.on("response", lambda r: ranges.append(r.status) if "/_blob/" in r.url and (r.request.headers.get("range") or "") else None)
        await pg.goto(url)
        await pg.wait_for_function("document.querySelectorAll('#bgrid .gc, #empty').length>0 || document.getElementById('libBtn') && !document.getElementById('libBtn').hidden", timeout=20000)
        await pg.wait_for_timeout(1500)

        # ---------- the inbox folder ----------
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.click("#libBtn")
        await pg.wait_for_selector("#inbOn")
        await pg.wait_for_function("/Storytime Inbox/.test(document.getElementById('inbCur').textContent)", timeout=5000)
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

        # ---------- more book sources: each site's answer read right (answers as the sites give them) ----------
        res = await pg.evaluate(r"""()=>{const o={};
          const apple={resultCount:1,results:[{artistName:'Andy Weir',genres:['Adventure Sci-Fi','Books','Sci-Fi & Fantasy','Science Fiction'],trackName:'Project Hail Mary',releaseDate:'2021-05-04T07:00:00Z',kind:'ebook',
            description:'<b>#1 BESTSELLER</b> A lone astronaut must save the earth.',trackViewUrl:'https://books.apple.com/us/book/project-hail-mary/id1526997052?uo=4',
            artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/Publication211/v4/13/fb/63/13fb6355/9780593135211.d.jpg/100x100bb.jpg'}]};
          const a=fromApple(apple)[0];o.apple=[a.title,a.author,a.year,a.isbn,a.cover[0].endsWith('/1200x1200bb.jpg'),/sci/i.test(canonGenre(a.genre)),a.description.startsWith('#1 BESTSELLER'),a.links[0][1]];
          const aa=fromApple({results:[{wrapperType:'audiobook',artistName:'Andy Weir',collectionName:'Project Hail Mary (Unabridged)',releaseDate:'2021-05-04T07:00:00Z',primaryGenreName:'Sci-Fi & Fantasy',artworkUrl100:'https://x/y/100x100bb.jpg'}]})[0];
          o.appleAudio=aa.title;
          const aud={products:[{asin:'1501991558',title:'Howling Dark',subtitle:'Sun Eater, Book 2',language:'english',series:[{asin:'B07F2WWQRB',sequence:'2',title:'Sun Eater'}],narrators:[{name:'Samuel Roukin'}],
             authors:[{asin:'B07FZX5GSD',name:'Christopher Ruocchio'}],runtime_length_min:1683,release_date:'2020-07-14',publisher_name:'Recorded Books',
             category_ladders:[{ladder:[{id:'1',name:'Science Fiction & Fantasy'},{id:'2',name:'Science Fiction'}],root:'Genres'}],merchandising_summary:'<p>Hadrian Marlowe sets out.</p>',
             product_images:{'500':'https://m.media-amazon.com/images/I/51mt._SL500_.jpg','1024':'https://m.media-amazon.com/images/I/81iM._SL1024_.jpg'}},
            {asin:'B0GR5XY62Z',title:'Howling Dark - L’ululato dell’oscurità',language:'italian',series:[{sequence:'2',title:'The Sun Eater'}],narrators:[{name:'Oliviero Cappellini'}],authors:[{name:'Christopher Ruocchio'}]}]};
          const d=fromAudible(aud);o.audible=[d.length,d[0].title,d[0].narrator,d[0].series,d[0].seriesN,d[0].mins,d[0].year,d[0].publisher,d[0].cover[0].includes('_SL1024_'),/sci/i.test(canonGenre(d[0].genre)),d[0].description];
          const hcDoc={title:'Howling Dark',author_names:['Christopher Ruocchio'],release_year:2019,pages:704,isbns:['0756413966','9780756413965'],series_names:['Sun Eater'],
            featured_series:{position:2,series:{name:'Sun Eater'}},genres:['Science fiction','Fantasy'],moods:['Adventurous','dark','Tense','reflective','sad','emotional'],image:{url:'https://assets.hardcover.app/x.jpg'},slug:'howling-dark',description:'The second book.'};
          const h=fromHardcover({data:{search:{results:{found:1,hits:[{document:hcDoc}]}}}})[0],h2=fromHardcover({data:{search:{results:JSON.stringify({hits:[{document:hcDoc}]})}}})[0];
          o.hardcover=[h.title,h.pages,h.isbn,h.series,h.seriesN,h.moods.join(),h.cover[0],h.links[0][1],!!h2&&h2.series];
          const al={data:{Page:{media:[{id:30002,siteUrl:'https://anilist.co/manga/30002',title:{romaji:'Berserk',english:'Berserk'},volumes:null,genres:['Action','Fantasy'],startDate:{year:1989},
            coverImage:{extraLarge:'https://s4.anilist.co/c.jpg'},description:'His name is Guts.<br>',staff:{edges:[{role:'Story & Art (vols 1-41)',node:{name:{full:'Kentarou Miura'}}},{role:'Story & Art (vols 41- )',node:{name:{full:'Studio Gaga'}}},
            {role:'Supervisor (vols 41- )',node:{name:{full:'Kouji Mori'}}},{role:'Translator (English: vols 1-4, 9)',node:{name:{full:'Jason DeAngelis'}}},{role:'Touch-up Art & Lettering (English)',node:{name:{full:'Someone'}}}]}}]}}};
          const m=fromAniList(al)[0];o.anilist=[m.series,m.writers.join('|'),m.artists.join('|'),m.genre,m.year,m.summary];
          const md={data:[{id:'801513ba',type:'manga',attributes:{title:{en:'Berserk'},altTitles:[{ja:'ベルセルク'},{'ja-ro':'Beruseruku'}],description:{en:'Guts, a former mercenary.'},year:1989,
            tags:[{attributes:{name:{en:'Gore'},group:'content'}},{attributes:{name:{en:'Action'},group:'genre'}}]},
            relationships:[{type:'author',attributes:{name:'Miura Kentarou'}},{type:'artist',attributes:{name:'Miura Kentarou'}},{type:'cover_art',attributes:{fileName:'f1.jpg',volume:'41'}}]}]};
          const x=fromMangaDex(md)[0];o.mangadex=[x.series,x.names.join('|'),x.writers[0],x.artists[0],x.genre,x.image];
          o.cover=mangaDexCover({data:[{attributes:{volume:'3',fileName:'ja3.jpg',locale:'ja'}},{attributes:{volume:'3',fileName:'en3.jpg',locale:'en'}},{attributes:{volume:'30',fileName:'x.jpg',locale:'en'}}]},'801513ba','03');
          // the same book from two places becomes one, the first answer for each detail kept
          const L=[];mergeFound(L,{title:'Howling Dark',author:'Christopher Ruocchio',isbn:'9780756413965',year:2019,pages:null,src:['Open Library'],links:[]});mergeFound(L,h);mergeFound(L,{...a,title:'Something Else'});
          o.merged=[L.length,L[0].pages,L[0].series,L[0].seriesN,L[0].src.join('+'),L[0].moods.length];
          o.manga=[isManga({genre:'',tags:['manga']}),isManga({genre:'Superhero',tags:[]})];
          return JSON.stringify(o)}""")
        r = json.loads(res)
        check(r["apple"] == ["Project Hail Mary", "Andy Weir", 2021, "9780593135211", True, True, True, "https://books.apple.com/us/book/project-hail-mary/id1526997052"], "Apple Books: title, author, year, ISBN from the cover, big cover, genre (%s)" % r["apple"])
        check(r["appleAudio"] == "Project Hail Mary", "Apple Books audiobooks lose the (Unabridged)")
        check(r["audible"] == [1, "Howling Dark", "Samuel Roukin", "Sun Eater", 2, 1683, 2020, "Recorded Books", True, True, "Hadrian Marlowe sets out."], "Audible: narrator, series and number, length, the English edition (%s)" % r["audible"])
        check(r["hardcover"] == ["Howling Dark", 704, "9780756413965", "Sun Eater", 2, "adventurous,dark,tense,reflective,sad", "https://assets.hardcover.app/x.jpg", "https://hardcover.app/books/howling-dark", "Sun Eater"], "Hardcover: series and place, pages, ISBN-13, moods (%s)" % r["hardcover"])
        check(r["anilist"] == ["Berserk", "Kentarou Miura|Studio Gaga", "Kentarou Miura|Studio Gaga", "Action", 1989, "His name is Guts."], "AniList: writers and artists without translators (%s)" % r["anilist"])
        check(r["mangadex"] == ["Berserk", "Berserk|Beruseruku", "Miura Kentarou", "Miura Kentarou", "Action", "https://uploads.mangadex.org/covers/801513ba/f1.jpg"], "MangaDex: names, people, genre, cover (%s)" % r["mangadex"])
        check(r["cover"] == "https://uploads.mangadex.org/covers/801513ba/en3.jpg", "MangaDex: the volume's own (English) cover (%s)" % r["cover"])
        check(r["merged"] == [2, 704, "Sun Eater", 2, "Open Library+Hardcover", 5], "two finds of one book become one (%s)" % r["merged"])
        check(r["manga"] == [True, False], "manga is told apart")
        # the Hardcover token is kept by the app (never in the page), and can be taken away again
        await pg.evaluate("document.getElementById('cdbMenu').click()")
        await pg.wait_for_selector("#cdbDlg.on", timeout=10000)
        # (the other keys emptied right as it's saved: the browser can fill a remembered one back into those boxes)
        await pg.evaluate("for(const i of ['cdbCv','cdbMp'])document.getElementById(i).value='';document.getElementById('hcKey').value='Bearer test-token-0123456789abcdefghij';document.getElementById('cdbForm').requestSubmit()")
        try:
            await pg.wait_for_selector("#hcClear:not([hidden])", timeout=15000)
        except Exception:
            print("DEBUG", await pg.evaluate("[document.getElementById('cdbDlgMsg').textContent,document.getElementById('cdbDlg').className,document.getElementById('hcKey').value]"))
            raise
        check(await pg.evaluate("!document.getElementById('hcClear').hidden&&document.getElementById('hcKey').value===''"), "the Hardcover token is saved and the field cleared")
        await pg.click("#hcClear")
        try:
            await pg.wait_for_selector("#hcClear[hidden]", state="attached", timeout=15000)
        except Exception:
            print("DEBUG2", await pg.evaluate("[document.getElementById('cdbDlgMsg').textContent,document.getElementById('hcClear').hidden]"))
            raise
        await pg.click("#cdbClose")
        # a narrator for audiobooks
        res = await pg.evaluate("""()=>{const f=document.getElementById('format'),w=document.getElementById('narrWrap'),old=f.value;
          f.value='Audiobook';f.dispatchEvent(new Event('change'));const on=!w.hidden;f.value='Paperback';f.dispatchEvent(new Event('change'));const off=w.hidden;
          f.value=old;f.dispatchEvent(new Event('change'));return [on,off].join()}""")
        check(res == "true,true", "the narrator field shows for audiobooks (%s)" % res)

        # ---------- download sites' names taken out of EPUBs (OceanofPDF) ----------
        mark = '<div style="text-align: center;"><p><a href="https://oceanofpdf.com"><i>OceanofPDF.com</i></a></p></div>'
        def ocean_epub(title):
            import io
            b = io.BytesIO()
            with zipfile.ZipFile(b, "w") as z:
                z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
                z.writestr("OEBPS/content.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">%s</dc:identifier><dc:title>%s</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c0" href="c0.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c0"/></spine></package>' % (title, title))
                z.writestr("OEBPS/c0.xhtml", '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body><h2>One</h2><p>Words of %s.</p>%s</body></html>' % (title, mark))
                z.writestr("oceanofpdf.com", "oceanofpdf.com\n")
                z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip")
            return base64.b64encode(b.getvalue()).decode()
        tdir = tempfile.mkdtemp()
        tpath = os.path.join(tdir, "Tidy Me.epub")
        open(tpath, "wb").write(base64.b64decode(ocean_epub("TidyMe")))
        tsize = os.path.getsize(tpath)
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.set_input_files("#ebMany", tpath)
        q_tidy = """(async (name)=>{const db=await claude.use('db');const b=(await db.collection('books').get()).docs.map(x=>x.data()).find(b=>b.file&&b.file.name===name);
          if(!b)return null;const r=await fetch('/_blob/'+b.file.id);const t=new TextDecoder('latin1').decode(await r.arrayBuffer());
          return {size:b.file.size,alt:b.file.alt||0,ocean:/oceanofpdf/i.test(t),id:b.file.id}})"""
        got = None
        for _ in range(40):
            got = await pg.evaluate(q_tidy + "('Tidy Me.epub')")
            if got:
                break
            await pg.wait_for_timeout(500)
        check(bool(got) and got["size"] == tsize and 0 < got["alt"] < tsize and not got["ocean"],
              "an EPUB from a download site comes in with the site's name taken out, remembered by its own size (%s)" % got)
        # books kept before this: looked at once, in the background, after the app opens
        kept = await pg.evaluate("""async (b64)=>{const u=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const as=await claude.use('assets');const db=await claude.use('db');
          const up=await as.upload(new Blob([u],{type:'application/epub+zip'}),{});
          await db.collection('books').doc('keptbefore1').set({title:'Kept Before',author:'Old Hand',status:'want',file:{id:up.id,type:'epub',name:'Kept Before.epub',size:u.length}});
          const clean=(await db.collection('books').get()).docs.map(x=>x.data()).find(b=>b.file&&b.file.name!=='Tidy Me.epub'&&b.file.type==='epub');
          return {size:u.length,clean:clean?clean.file.id:null}}""", ocean_epub("KeptBefore"))
        await pg.evaluate("window.__storytimeTidy()")
        got = await pg.evaluate(q_tidy + "('Kept Before.epub')")
        check(bool(got) and got["size"] == kept["size"] and 0 < got["alt"] < kept["size"] and not got["ocean"],
              "an EPUB kept before is tidied once in the background, keeping its name and size (%s)" % got)
        seen = await pg.evaluate("(async()=>{const db=await claude.use('db');return ((await db.doc('meta/tidy').get()).data()||{}).ids||[]})()")
        check(kept["clean"] is None or kept["clean"] in seen, "an EPUB with nothing to take out is left as it is, and not looked at again")

        # ---------- a book's own page: the cover and its details, Edit, other books below, back ----------
        await pg.evaluate("location.hash='#library'")
        await pg.wait_for_timeout(400)
        first = await pg.evaluate("(()=>{const r=document.querySelector('#rows tr[data-id]');return r&&{id:r.dataset.id,t:r.querySelector('.t').firstChild.textContent}})()")
        await pg.click('#rows tr[data-id="%s"] .t' % first["id"])
        await pg.wait_for_selector("#bookPage:not([hidden]) .bphero", timeout=5000)
        res = await pg.evaluate("""()=>[location.hash.startsWith('#book/'),document.getElementById('bpTitle').textContent,!!document.querySelector('#bookPage .bpcov .cv'),
          document.querySelectorAll('#bookPage .bpdl dt').length>=3,document.querySelector('main.bookspg').classList.contains('offpage')||!document.querySelector('main.bookspg').offsetParent]""")
        check(res[0] and res[1] == first["t"] and res[2] and res[3] and res[4], "clicking a book opens its own page: cover, title and details, with the library hidden (%s)" % res)
        await pg.click("#bookPage [data-bpedit]")
        await pg.wait_for_selector("#m.on", timeout=5000)
        check(await pg.evaluate("document.getElementById('title').value") == first["t"], "Edit opens the editor for that book")
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(300)
        check(await pg.evaluate("!document.getElementById('bookPage').hidden"), "closing the editor stays on the book's page")
        other = await pg.evaluate("(()=>{const c=document.querySelector('#bookPage [data-bp]:not(.cur)');return c&&c.dataset.bp})()")
        if other:
            await pg.click('#bookPage [data-bp="%s"]' % other)
            await pg.wait_for_function("location.hash==='#book/'+encodeURIComponent(%s)" % json.dumps(other), timeout=5000)
            check(True, "a book in the rows below opens its page")
            await pg.go_back()
            await pg.wait_for_function("location.hash==='#book/'+encodeURIComponent(%s)" % json.dumps(first["id"]), timeout=5000)
        await pg.keyboard.press("Escape")
        await pg.wait_for_selector("#bookPage", state="hidden", timeout=5000)
        check(await pg.evaluate("!!document.querySelector('#rows tr[data-id]').offsetParent"), "Escape (or ← Library) goes back to the library")

        # ---------- a book changing redraws just that book; the panels around the list follow ----------
        await pg.evaluate("location.hash='#library'")
        await pg.wait_for_timeout(400)
        res = await pg.evaluate("""async()=>{const rows=document.querySelectorAll('#rows tr[data-id]');if(rows.length<3)return 'few rows';
          rows[0].__keep=1;const tr=rows[1],id=tr.dataset.id,title=tr.querySelector('.t,b,strong')?.textContent||'';
          const db=await claude.use('db');await db.collection('books').doc(id).update({status:'reading',progress:1,mode:'percent'});
          await new Promise(r=>setTimeout(r,1500));
          const now=document.querySelector(`#rows tr[data-id="${CSS.escape(id)}"]`);
          return [document.querySelector('#rows tr[data-id]').__keep===1,!!now&&/Reading/.test(now.textContent),
            [...document.querySelectorAll('#rlist .rc')].some(c=>c.dataset.id===id),
            [...document.querySelectorAll('#rows tr[data-id] td')].every(td=>td.dataset.l)].join()}""")
        # (whether the other rows were kept isn't checked here: a lookup landing at the same moment redraws them all)
        check(res.split(",")[1:] == ["true", "true", "true"], "a changed book is redrawn, the Reading panel follows, and cells keep their labels for phones (%s)" % res)

        # ---------- left alone: db.json touched with nothing changed doesn't start the window over ----------
        dbf = os.path.join(home, ".local", "share", "storytime", "db.json")
        await pg.evaluate("window.__stillHere=1")
        later = time.time() + 5
        os.utime(dbf, (later, later))
        await pg.wait_for_timeout(17000)    # a ping comes every 15 s
        check(await pg.evaluate("window.__stillHere===1"), "a touched but unchanged library doesn't reload the window")
        # a real change from another computer comes in, still without starting over
        with open(dbf) as f:
            d = json.load(f)
        d["books/elsewhere1"] = {"title": "From Elsewhere", "author": "Someone Far", "status": "want"}
        with open(dbf, "w") as f:
            json.dump(d, f)
        os.utime(dbf, (later + 5, later + 5))
        await pg.wait_for_function("(async()=>{const db=await claude.use('db');const d=await db.doc('books/elsewhere1').get();return d.exists})()", timeout=30000)
        check(await pg.evaluate("window.__stillHere===1"), "a change from another computer shows up without reloading the window")

        # ---------- ebook catalogs (OPDS) ----------
        tmpd = tempfile.mkdtemp()
        make_epub(os.path.join(tmpd, "c.epub"))
        osrv, asked = opds_server(os.path.join(tmpd, "c.epub"))
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.click("#opdsBtn")
        await pg.wait_for_selector("#opBody .opcat")
        check("Project Gutenberg" in await pg.text_content("#opBody"), "the catalogs start with Project Gutenberg")
        await pg.click("#opBody .opadd summary")
        await pg.fill("#opAddName", "Home shelf")
        await pg.fill("#opAddUrl", "http://reader:se%%20cret@127.0.0.1:%d/opds/root.xml" % osrv.server_address[1])
        await pg.click("#opAddF button.pri")
        await pg.wait_for_selector('#opBody [data-cat="1"]', timeout=10000)
        shown = await pg.text_content('#opBody [data-cat="1"]')
        check("Home shelf" in shown and "se cret" not in shown and "se%20cret" not in shown, "a catalog on the home network can be added, its password not shown (%s)" % shown)
        await pg.click('#opBody [data-cat="1"]')
        await pg.wait_for_selector("#opBody [data-nav]", timeout=10000)
        await pg.click("#opBody [data-nav]")
        await pg.wait_for_selector("#opBody .opbook", timeout=10000)
        titles = await pg.evaluate("[...document.querySelectorAll('#opBody .opbook b')].map(b=>b.textContent)")
        check(titles == ["The Lamp", "Second Light"], "its books are listed (%s)" % titles)
        await pg.click("#opMore")
        await pg.wait_for_function("document.querySelectorAll('#opBody .opbook').length===3", timeout=10000)
        check(True, "Show more loads the next page")
        await pg.click('#opBody .opbook:has-text("Second Light") [data-get]')
        await pg.wait_for_selector('#opBody .opbook:has-text("Second Light") [data-opread]', timeout=20000)
        check(any(p == "/files/second.epub" for p in asked), "Add downloads the book, signed in, and it's ready to read")
        await pg.fill("#opQ", "lamp")
        await pg.press("#opQ", "Enter")
        await pg.wait_for_function("/Lamp Found/.test(document.getElementById('opBody').textContent)", timeout=10000)
        check(any(p.startswith("/opds/find?q=lamp") for p in asked), "search uses the catalog's own search")
        a = await pg.evaluate(AUDIT)
        a = {k: v for k, v in a.items() if v}
        check(not a, "the catalog window passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.click("#opBack")
        await pg.wait_for_selector("#opBody .opbook")
        await pg.click("#opBack")
        await pg.click("#opBack")
        await pg.wait_for_selector('#opBody [data-catdel="1"]')
        await pg.click('#opBody [data-catdel="1"]')
        await pg.wait_for_function("!document.querySelector('#opBody [data-cat=\"1\"]')", timeout=5000)
        check(True, "a catalog you added can be removed")
        await pg.click("#opClose")
        osrv.shutdown()

        # ---------- audiobooks ----------
        books_q = """(async()=>{const db=await claude.use('db');const all=await db.collection('books').get();return all.docs.map(x=>({id:x.id,...x.data()})).filter(b=>b.file&&b.file.type==='audio').map(b=>({id:b.id,t:b.title,a:b.author,f:b.format,m:b.mode,mins:b.mins,c:!!b.cover,apos:b.apos||0,st:b.status,pr:b.progress}))})()"""
        aud = make_audiobooks(tempfile.mkdtemp())
        if aud:
            await pg.set_input_files("#ebMany", aud)
            for _ in range(60):
                got = await pg.evaluate(books_q)
                if len(got) == 2:
                    break
                await pg.wait_for_timeout(500)
            got = sorted(got, key=lambda b: b["t"])
            check([(b["t"], b["a"], b["f"], b["m"], b["mins"], b["c"]) for b in got] == [("Harbour Lights", "Ada Testwright", "Audiobook", "time", 3, True), ("The Sea Voyage", "Ada Testwright", "Audiobook", "time", 3, True)],
                  "MP3 and M4B files are added as audiobooks, with their details, length and cover (%s)" % json.dumps(got))
            mp3 = got[0]["id"]
            await pg.evaluate("location.hash='#library';0")
            await pg.wait_for_timeout(800)
            check((await pg.text_content('tr[data-id="%s"] [data-read]' % mp3)).strip() == "🎧 Listen", "an audiobook in the list says Listen")
            await pg.click('tr[data-id="%s"] .t' % mp3)
            await pg.wait_for_selector("#bookPage [data-bpread]", state="visible")
            check("🎧 Listen" in (await pg.text_content("#bookPage [data-bpread]")), "and so does its button on the book's page")
            await pg.click("#bookPage [data-bpread]")
            await pg.wait_for_selector("#aud:not([hidden])")
            await pg.wait_for_function("document.getElementById('audList').querySelectorAll('[data-ach]').length===3", timeout=10000)
            check(await pg.evaluate("[...document.querySelectorAll('#audList [data-ach] span')].map(s=>s.textContent).join('|')") == "Setting Sail|The Storm|Landfall", "the player lists the file's chapters")
            await pg.wait_for_function("!document.getElementById('audEl').paused", timeout=10000)
            check(True, "it plays")
            await pg.click("#audChBtn")
            await pg.click('#audList [data-ach="1"]')
            await pg.wait_for_timeout(600)
            t = await pg.evaluate("document.getElementById('audEl').currentTime")
            check(60 <= t < 65 and await pg.text_content("#audCh") == "The Storm", "a chapter in the list plays from its start (%.1f s)" % t)
            await pg.select_option("#audRate", "1.5")
            check(await pg.evaluate("document.getElementById('audEl').playbackRate") == 1.5, "the speed can be changed")
            await pg.keyboard.press("Escape")  # the chapter list
            await pg.keyboard.press("BracketRight")
            await pg.wait_for_timeout(400)
            t = await pg.evaluate("document.getElementById('audEl').currentTime")
            check(130 <= t < 135, "] goes to the next chapter (%.1f s)" % t)
            if os.environ.get("SHOTS"):
                await pg.click("#audChBtn")
                await pg.screenshot(path=os.path.join(os.environ["SHOTS"], "player.png"))
                await pg.click("#audChBtn")
            a = await pg.evaluate(AUDIT)
            a = {k: v for k, v in a.items() if v}
            check(not a, "the player passes the accessibility checks (%s)" % json.dumps(a)[:300])
            await pg.select_option("#audSleep", "ch")
            check("end of chapter" in await pg.text_content("#audSleepLeft"), "the sleep timer can stop at the end of the chapter")
            await pg.click("#audClose")
            await pg.wait_for_selector("#aud", state="hidden")
            await pg.wait_for_timeout(800)
            b = [x for x in await pg.evaluate(books_q) if x["id"] == mp3][0]
            await pg.wait_for_timeout(1500)
            b = [x for x in await pg.evaluate(books_q) if x["id"] == mp3][0]
            check(130 <= b["apos"] < 140 and b["st"] == "reading" and b["pr"] == 2, "closing keeps the place, and the book is in progress by time (%s)" % json.dumps(b))
            await pg.click("#bookPage [data-bpread]")  # (still on its page after closing the player)
            await pg.wait_for_function("document.getElementById('audEl').currentTime>=129", timeout=10000)
            check(await pg.evaluate("document.getElementById('audEl').playbackRate") == 1.5, "it opens where you stopped, at your speed")
            await pg.click("#audClose")
            await pg.wait_for_selector("#aud", state="hidden")
            # saving the book's details keeps the place
            await pg.click("#bookPage [data-bpedit]")
            await pg.wait_for_selector("#save", state="visible")
            await pg.click("#save")
            await pg.wait_for_timeout(800)
            b = [x for x in await pg.evaluate(books_q) if x["id"] == mp3][0]
            check(b["apos"] >= 129, "saving the book's details keeps the listening place (%s)" % b["apos"])
            # a jump to the very end doesn't finish the book by itself
            await pg.click("#bookPage [data-bpread]")
            await pg.wait_for_function("document.getElementById('audEl').currentTime>=129", timeout=10000)
            await pg.evaluate("(()=>{const s=document.getElementById('audSeek');s.value=1000;s.dispatchEvent(new Event('change'))})()")
            await pg.wait_for_timeout(600)
            await pg.click("#audClose")
            await pg.wait_for_timeout(800)
            b = [x for x in await pg.evaluate(books_q) if x["id"] == mp3][0]
            check(b["st"] == "reading", "jumping to the end doesn't mark it read (%s)" % b["st"])
        else:
            print("skip audiobooks (needs ffmpeg)")

        # ---------- books, comics and audiobooks each have their own place ----------
        if aud:
            await pg.evaluate("location.hash='#library';0")
            await pg.wait_for_timeout(600)
            await pg.wait_for_selector("#navAudio:not([hidden])", timeout=5000)
            check(await pg.text_content("#navLib") == "Books" and await pg.is_hidden("#navComics"),
                  "with audiobooks in the library, Library becomes Books beside an Audiobooks tab (no Comics tab without comics)")
            await pg.click("#navAudio")
            await pg.wait_for_timeout(400)
            shown = await pg.evaluate("[...document.querySelectorAll('#rows tr[data-id], #bgrid .gc')].length")
            check(shown == 2 and await pg.get_attribute("#navAudio", "aria-current") == "page", "Audiobooks shows only the audiobooks (%s)" % shown)
            # its own lists: Reading, TBR and the rest stay within the audiobooks
            await pg.evaluate("location.hash='#read';0")
            await pg.wait_for_timeout(400)
            check(await pg.get_attribute("#navAudio", "aria-current") == "page", "the lists inside Audiobooks stay in Audiobooks")
            all_href = await pg.evaluate("[...document.querySelectorAll('#stabs a')].find(a=>a.textContent.startsWith('All')).getAttribute('href')")
            check(all_href == "#audiobooks", "…and its All list leads back to all the audiobooks (%s)" % all_href)
            if os.environ.get("SHOTS"):
                await pg.screenshot(path=os.path.join(os.environ["SHOTS"], "kinds.png"))
            await pg.click("#navLib")
            await pg.wait_for_timeout(400)
            shown = await pg.evaluate("[...document.querySelectorAll('#rows tr[data-id]')].map(r=>r.querySelector('.t').textContent)")
            check(shown and not any("Harbour" in t or "Sea Voyage" in t for t in shown), "Books leaves the audiobooks out (%s)" % shown[:5])
            await pg.click("#navAudio")
            await pg.reload()
            await pg.wait_for_selector("#navAudio[aria-current=page]", timeout=10000)
            check(True, "the place you were in is kept")
            a = await pg.evaluate(AUDIT)
            a = {k: v for k, v in a.items() if v}
            check(not a, "the Books, Comics and Audiobooks tabs pass the accessibility checks (%s)" % json.dumps(a)[:300])
            await pg.click("#navLib")

        # a file dropped from a folder the Flatpak can't open arrives empty: say so, with what works
        await pg.evaluate("""(()=>{window.__STORYTIME_FLATPAK=true;const dt=new DataTransfer();dt.items.add(new File([],'Crone.m4b',{type:'audio/x-m4b'}));
          window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))})()""")
        await pg.wait_for_function("/can’t open files dragged in from that folder/.test(document.getElementById('toastMsg').textContent)", timeout=5000)
        check(await pg.text_content("#toastBtn") == "Copy details", "a file dragged from a folder the Flatpak can't open says so, with the ways that work")
        await pg.evaluate("window.__STORYTIME_FLATPAK=false;0")

        # ---------- a newer version: a notice, and an item that stays in More until it's installed ----------
        async def fake_release(r):
            if "releases%2Flatest" in r.request.url or "releases/latest" in r.request.url:
                return await r.fulfill(json={"tag_name": "v99.0.0", "html_url": "https://github.com/mechplaysgames/Storytime/releases/tag/v99.0.0", "draft": False, "prerelease": False})
            return await r.fallback()
        await pg.route("**/api/fetch?*", fake_release)
        await pg.click("#moreMenu summary")
        await pg.click("#updBtn")  # off
        await pg.click("#updBtn")  # on again: looks now
        await pg.wait_for_function("/99\\.0\\.0 is available/.test(document.getElementById('toastMsg').textContent)", timeout=8000)
        check(not await pg.is_hidden("#updDot") and "99.0.0" in await pg.text_content("#updAvailSub"), "a newer version puts a dot on More and an Update Storytime item in it")
        await pg.evaluate("window.__STORYTIME_FLATPAK=true;0")
        if not await pg.evaluate("document.getElementById('moreMenu').open"):
            await pg.click("#moreMenu summary")
        await pg.click("#updAvail")
        await pg.wait_for_function("/flatpak update --user io\\.github\\.mechplaysgames\\.Storytime/.test(document.getElementById('toastMsg').textContent)", timeout=5000)
        check(await pg.text_content("#toastBtn") == "Copy command", "the Flatpak says how to update it, with the command to copy")
        await pg.evaluate("window.__STORYTIME_FLATPAK=false;Object.keys(localStorage).filter(k=>k.endsWith('-updavail')).forEach(k=>localStorage.removeItem(k));updAvailShow();0")
        await pg.unroute("**/api/fetch?*", fake_release)
        await pg.evaluate("document.getElementById('moreMenu').open=false")

        # ---------- the dictionary that comes with the app ----------
        if os.path.exists(os.path.join(ROOT, "fonts", "dict-en.gz")):
            ok = await pg.evaluate("""(async()=>{const D=await rdDict();if(!D)return 'no dictionary';const h=rdDictFind(D,'lanterns');return h?h.word+': '+D.d[+h.list.slice(1).split(/[.;]/)[0]]:'not found'})()""")
            check(ok.startswith("lantern: "), "the bundled dictionary loads and finds words (%s)" % ok)
        else:
            print("skip the bundled dictionary (run tools/fetch_fonts.py fonts first)")
        # ---------- comics: the file name, then Comic Vine and Metron ----------
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.click("#cdbMenu")
        await pg.wait_for_selector("#cdbDlg.on")
        await pg.wait_for_function("document.activeElement.id==='cdbCv'")   # (it takes the focus a moment later: typed before that, the next box's text landed in this one)
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the comic databases window passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.fill("#cdbCv", "0123456789abcdef0123456789abcdef01234567")
        await pg.fill("#cdbMu", "reader")
        await pg.fill("#cdbMp", "pa ss:word")
        from tests.test_comicdb import Fake
        await pg.click("#cdbSave")
        try:
            await pg.wait_for_function("/Comic Vine works/.test(document.getElementById('cdbDlgMsg').textContent)&&/Metron works/.test(document.getElementById('cdbDlgMsg').textContent)", timeout=30000)   # both sites checked one after the other: slow on a busy runner
        except Exception:   # say what it was doing: this has been slow on GitHub's machines before
            print("the window says: %r; asked of the sites: %s" % (await pg.text_content("#cdbDlgMsg"), Fake.seen[-3:]))
            raise
        check(True, "a Comic Vine key and a Metron account can be saved and tried")
        await pg.click("#cdbClose")
        from tests.test_comicdb import png
        cdir = tempfile.mkdtemp()
        cbz = os.path.join(cdir, "Saga 001 (2012) (Digital) (Scanner).cbz")
        with zipfile.ZipFile(cbz, "w", zipfile.ZIP_STORED) as z:
            z.writestr("000_scanner_tag.png", png(40, 20, 1))   # a credits page in front of the real cover
            for i in range(1, 4):
                z.writestr("%03d.png" % i, png(160, 240, i + 1))
        await pg.set_input_files("#ebMany", [cbz])
        q = """(async()=>{const db=await claude.use('db');const all=await db.collection('books').get();const b=all.docs.map(x=>({id:x.id,...x.data()})).find(b=>b.file&&b.file.type==='cbz'&&/^Saga/.test(b.title));return b?{id:b.id,t:b.title,s:b.series,n:b.seriesN,y:b.year,a:b.author,p:b.publisher,f:b.format,c:!!b.cover}:null})()"""
        got = None
        for _ in range(60):
            got = await pg.evaluate(q)
            if got and got["a"]:
                break
            await pg.wait_for_timeout(500)
        check(got and (got["s"], got["n"], got["y"], got["f"], got["c"]) == ("Saga", 1, 2012, "Comic", True), "a comic with no ComicInfo.xml gets its series, issue and year from the file name (%s)" % got)
        check(got and got["t"] == "Saga #1: Chapter One" and got["a"] == "Brian K. Vaughan" and got["p"] == "Image",
              "…and its title, writer and publisher from the comic databases on its own (%s)" % got)
        shape = await pg.evaluate("""(async()=>{const db=await claude.use('db');const b=(await db.doc('books/%s').get()).data();
          const r=await fetch('/_blob/'+b.cover);const im=await createImageBitmap(await r.blob());return im.width<im.height?'tall':'wide'})()""" % (got["id"] if got else ""))
        check(shape == "tall", "the cover is the comic's first real page, not the small credits page in front of it (%s)" % shape)
        await pg.click("#navComics")
        await pg.wait_for_timeout(500)
        titles = await pg.evaluate("[...document.querySelectorAll('#rows tr[data-id] .t, #bgrid .gc .gt')].map(e=>e.textContent)")
        check(titles and all(t.startswith("Saga") for t in titles), "Comics has its own place, with only the comics (%s)" % titles[:5])
        await pg.click("#navLib")
        await pg.wait_for_timeout(500)
        titles = await pg.evaluate("[...document.querySelectorAll('#rows tr[data-id] .t')].map(e=>e.textContent)")
        check(titles and not any(t.startswith("Saga") for t in titles), "…and Books leaves the comics out")
        await pg.evaluate("editBook(%s)" % json.dumps(got["id"]) if got else "0")
        await pg.wait_for_selector("#cdbRow:not([hidden]) #cdbBtn:not([hidden])", timeout=5000)
        await pg.click("#cdbBtn")
        await pg.wait_for_selector("#cdbList .cdbpick", timeout=10000)
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the comic matches in the book form pass the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.click("#cdbList .cdbpick")
        await pg.wait_for_function("/Filled in/.test(document.getElementById('cdbMsg').textContent)", timeout=10000)
        msg = await pg.text_content("#cdbMsg")
        check(await pg.input_value("#author") == "Brian K. Vaughan" and ("Comic Vine" in msg or "Metron" in msg),
              "Look up comic details fills in the form and says where the details came from")
        await pg.keyboard.press("Escape")

        # ---------- comics: series stacks, and reading panel by panel ----------
        from PIL import Image, ImageDraw
        import io as _io, random as _rnd

        def panel_page(seed):
            """A page with three panels: two side by side, one wide one below, on white."""
            r = _rnd.Random(seed)
            im = Image.new("RGB", (600, 900), "white")
            d = ImageDraw.Draw(im)
            for (x, y, w, h) in ((20, 20, 270, 400), (310, 20, 270, 400), (20, 440, 560, 440)):
                d.rectangle((x, y, x + w, y + h), fill=(r.randrange(40, 120), r.randrange(40, 120), r.randrange(40, 120)))
                for _ in range(30):
                    px, py = x + r.randrange(10, w - 30), y + r.randrange(10, h - 20)
                    d.rectangle((px, py, px + 20, py + 8), fill="white")
            b = _io.BytesIO()
            im.save(b, "PNG")
            return b.getvalue()
        # issue 2 is a CBR (RAR) and issue 3 a CB7 (7-Zip): the app turns them into CBZ as they're added
        from tests.archives import rar4, seven
        made = []
        for n, ext, make in ((2, "cbr", rar4), (3, "cb7", seven)):
            fp = os.path.join(cdir, "Saga %03d (2012).%s" % (n, ext))
            with open(fp, "wb") as f:
                f.write(make([("%02d.png" % i, panel_page(n * 10 + i)) for i in range(2)]))
            made.append(fp)
        await pg.set_input_files("#ebMany", made)
        await pg.wait_for_function("location.hash==='#comics'", timeout=20000)
        await pg.wait_for_timeout(1200)
        await pg.wait_for_selector('#bgrid [data-stack="Saga"]', timeout=10000)
        stack = await pg.text_content('#bgrid [data-stack="Saga"]')
        check("3" in stack and await pg.evaluate("[...document.querySelectorAll('#bgrid .gc')].length") == 1,
              "in Comics, a series is one stack of its issues (%s)" % " ".join(stack.split()))
        check(await pg.input_value("#sort") == "series", "Comics sorts by series and issue on its own")
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the series stacks pass the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.click('#bgrid [data-stack="Saga"]')
        await pg.wait_for_selector("#cserBar:not([hidden])")
        order = await pg.evaluate("[...document.querySelectorAll('#bgrid .gc .gt')].map(e=>e.textContent)")
        check([t.split(":")[0] for t in order] == ["Saga #1", "Saga #2", "Saga #3"], "opening the stack shows its issues in order (%s)" % order)
        await pg.mouse.move(2, 2)   # not mid-fade on a cover's Read button
        await pg.wait_for_timeout(300)
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the series page passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.click("#cserNext")
        await pg.wait_for_selector("#rdPanels:not([hidden])", timeout=10000)
        check(True, "Read on the series page opens its next unread issue")
        # Saga #1 has no panels to find (it's noise): read #2 instead, panel by panel
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(400)
        await pg.hover('#bgrid .gc:has-text("Saga #2")')
        await pg.wait_for_timeout(300)
        await pg.click('#bgrid .gc:has-text("Saga #2") [data-read]')
        await pg.wait_for_selector("#rdPanels:not([hidden])", timeout=10000)
        await pg.wait_for_timeout(800)
        await pg.click("#rdPanels")
        await pg.wait_for_function("/Panel 1 of 3/.test(document.getElementById('rdPanelInfo').textContent)", timeout=8000)
        zoom = "(()=>{const m=(document.querySelector('#rdStage .cvp').style.transform||'').match(/scale\\(([\\d.]+)\\)/);return m?+m[1]:1})()"
        z = await pg.evaluate(zoom)
        check(z > 1.3, "panel view zooms in on the first panel (×%.2f)" % z)
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "panel view passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.keyboard.press("ArrowRight")
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(500)
        check((await pg.text_content("#rdPanelInfo")) == "Panel 3 of 3", "the arrow keys move panel by panel (%s)" % await pg.text_content("#rdPanelInfo"))
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_function("/Panel 1 of 3/.test(document.getElementById('rdPanelInfo').textContent)&&/Page 2/.test(document.getElementById('rdPageInfo').textContent)", timeout=8000)
        await pg.wait_for_timeout(600)
        z = await pg.evaluate(zoom)
        check(z > 1.3, "after the last panel comes the next page's first, zoomed in on it (×%.2f)" % z)
        await pg.keyboard.press("ArrowLeft")
        await pg.wait_for_function("/Panel 3 of 3/.test(document.getElementById('rdPanelInfo').textContent)&&/Page 1/.test(document.getElementById('rdPageInfo').textContent)", timeout=8000)
        check(True, "and back again lands on the last panel of the page before")
        await pg.keyboard.press("v")
        await pg.wait_for_timeout(500)
        check(await pg.is_hidden("#rdPanelInfo") and await pg.evaluate(zoom) == 1, "V turns panel view off")
        await pg.click("#rdAa")
        await pg.click("[data-cfit=width]")
        await pg.click("#rdAa")
        await pg.wait_for_timeout(400)
        await pg.keyboard.press("v")
        await pg.wait_for_function("/Panel 1 of/.test(document.getElementById('rdPanelInfo').textContent)", timeout=8000)
        await pg.click("#rdAa")
        check(await pg.get_attribute("[data-cfit=page]", "aria-pressed") == "true",
              "panel view from Fit width switches to Fit page, so it works")
        await pg.click("[data-cfit=width]")
        await pg.click("#rdAa")
        await pg.wait_for_timeout(400)
        check(await pg.is_hidden("#rdPanelInfo") and await pg.evaluate("document.getElementById('rdPanels').getAttribute('aria-pressed')") == "false",
              "and Fit width turns panel view off")
        await pg.click("#rdAa")
        await pg.click("[data-cfit=page]")
        await pg.click("#rdAa")
        # reading a series straight through: past the last page of #2, #3 opens, and #2 is marked finished
        await pg.evaluate("cvGo(1);0")
        await pg.wait_for_selector("#rdEnd:not([hidden])", timeout=5000)
        check("go on to Saga #3" in await pg.text_content("#rdEndOn"), "the end of an issue says turning the page again goes on to the next (%r)" % await pg.text_content("#rdEndOn"))
        await pg.keyboard.press("ArrowRight")
        await pg.wait_for_function("/Saga #3/.test(document.getElementById('toastMsg').textContent)&&/Page 1 of 2/.test(document.getElementById('rdPageInfo').textContent)", timeout=10000)
        st = await pg.evaluate("""(async()=>{const db=await claude.use('db');return (await db.collection('books').get()).docs.map(d=>d.data()).filter(b=>b.series==='Saga').map(b=>[b.seriesN,b.status]).sort((a,b)=>a[0]-b[0])})()""")
        check([x for x in st if x[0] == 2][0][1] == "read", "…opening Saga #3 at its first page, with Saga #2 marked finished (%s)" % st)
        check(len(ranges) >= 4 and all(x == 206 for x in ranges), "comics are read in pieces from the file, not loaded whole (%d pieces, %s)" % (len(ranges), sorted(set(ranges))))
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(400)
        await pg.click("#cserBack")
        await pg.wait_for_selector("#cserBar[hidden]", state="attached")
        await pg.wait_for_timeout(400)
        # Comics: the next issue of each series you've started
        check(await pg.is_visible("#keepRow") and await pg.text_content("#keepT") == "Up next in your series"
              and "Saga #3" in await pg.text_content("#keepCards") and "Saga #1" not in await pg.text_content("#keepCards"),
              "Comics shows Up next in your series: the issue you went on to, not the first one you skipped (%r)" % (await pg.text_content("#keepCards")).strip()[:120])
        # which issue is next: the one you're partway through, else the one after the furthest read, else the first unread
        pick = await pg.evaluate("""(()=>{const f={type:'cbz'},I=(n,st,pos)=>({title:'#'+n,status:st,file:f,pos:pos||null,progress:pos?30:0,mode:'percent',updated:'2026-12-0'+n});
          return [upNextOf([I(1,'unread'),I(2,'read'),I(3,'unread'),I(4,'unread')]).title,
                  upNextOf([I(1,'unread'),I(2,'read'),I(3,'unread'),I(4,'reading',{p:30})]).title,
                  upNextOf([I(1,'read'),I(2,'read'),I(3,'read'),I(4,'unread')]).title,
                  upNextOf([I(1,'unread'),I(2,'read'),I(3,'read')]).title,
                  upNextOf([I(1,'read'),{...I(2,'unread'),file:null},I(3,'unread')]).title]})()""")
        check(pick == ["#3", "#4", "#4", "#1", "#3"], "Up next: after the furthest read, the one you're in, the first unread when you've read the end, skipping issues without a file (%s)" % pick)
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "Up next passes the accessibility checks (%s)" % json.dumps(a)[:300])

        # ---------- a Kobo plugged in by USB: books sent to it, reading brought back ----------
        await pg.evaluate("""(async()=>{const db=await claude.use('db');await db.doc('books/mobykobo').set({title:'Moby-Dick; or, The Whale',author:'Herman Melville',status:'unread',format:'E-book',added:'2026-12-01'})})()""")
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        check(await pg.is_visible("#koboBtn"), "More has Kobo, on the computer")
        await pg.click("#koboBtn")
        await pg.wait_for_function("/Plug your Kobo/.test(document.getElementById('koboState').textContent)", timeout=8000)
        check(await pg.is_hidden("#koboBody"), "with no Kobo plugged in, it says how to connect one")
        os.makedirs(os.path.join(home, "media"), exist_ok=True)
        shutil.copytree(os.path.join(ROOT, "windows", "testdata", "kobo"), os.path.join(home, "media", "KOBOeReader"))
        await pg.wait_for_function("/Your Kobo is connected/.test(document.getElementById('koboState').textContent)", timeout=8000)
        check("GB free" in await pg.text_content("#koboState"), "plugging one in is noticed, with its free space (%s)" % await pg.text_content("#koboState"))
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the Kobo window passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.fill("#koboQ", "Saga #1")
        await pg.wait_for_timeout(200)
        await pg.check("#koboList [data-kb]")
        check((await pg.text_content("#koboSend")) == "Send 1 to Kobo", "ticking a book offers to send it")
        check(await pg.is_checked("#koboKepub"), "EPUBs go as Kobo EPUBs unless you say otherwise")
        sent = []
        pg.on("request", lambda r: sent.append(r.post_data or "") if r.url.endswith("/api/kobo/send") else None)
        await pg.click("#koboSend")
        await pg.wait_for_function("/Sent 1 to your Kobo/.test(document.getElementById('koboSendMsg').textContent)", timeout=10000)
        on = sorted(os.listdir(os.path.join(home, "media", "KOBOeReader", "Storytime")))
        check(any(n.startswith("Brian K. Vaughan - Saga #1") and n.endswith(".cbz") for n in on), "the comic is copied to a Storytime folder on the Kobo (%s)" % on)
        check("On your Kobo" in await pg.text_content("#koboList"), "…and shown as on your Kobo")
        check(any('"kepub":true' in d for d in sent), "…and the send asks for Kobo EPUBs")
        await pg.uncheck("#koboKepub")
        check(await pg.evaluate("localStorage.getItem('storytime-kobo-kepub')") == "0", "turning Kobo EPUBs off is remembered")
        await pg.check("#koboKepub")
        await pg.fill("#koboQ", "")
        if os.environ.get("SHOTS"):
            await pg.wait_for_timeout(300); await pg.screenshot(path=os.environ["SHOTS"] + "/kobo-send.png")
        await pg.click("#koboTabBack")
        await pg.click("#koboCheck")
        await pg.wait_for_selector("#koboPlan:not([hidden])", timeout=10000)
        plan = await pg.text_content("#koboPlan")
        check("Moby-Dick; or, The Whale: 37% read" in plan and "1 highlight or note" in plan, "See what's new lists how far a book is on the Kobo, and its highlight (%r)" % plan)
        if os.environ.get("SHOTS"):
            await pg.screenshot(path=os.environ["SHOTS"] + "/kobo-back.png")
        await pg.click("#koboBring")
        await pg.wait_for_function("/Brought in/.test(document.getElementById('koboBackMsg').textContent)", timeout=10000)
        mb = await pg.evaluate("""(async()=>{const d=(await (await claude.use('db')).doc('books/mobykobo').get()).data();return {s:d.status,m:d.mode,p:d.progress,t:(d.thoughts||[]).map(t=>t.text)}})()""")
        check(mb["s"] == "reading" and mb["m"] == "percent" and mb["p"] == 37 and mb["t"] == ["“Call me Ishmael.”"], "bringing it in sets the place and adds the highlight as a thought (%s)" % mb)
        await pg.click("#koboCheck")
        await pg.wait_for_function("/already here/.test(document.getElementById('koboBackMsg').textContent)", timeout=10000)
        check(True, "checking again finds nothing new")
        # matching a book on the Kobo to one here: the same title by another author is a different book
        m = await pg.evaluate("""[koboMatch({title:'Moby-Dick; or, The Whale',author:'Melville, Herman'}),koboMatch({title:'Moby-Dick; or, The Whale',author:'Someone Else'}),
          koboMatch({title:'Moby-Dick; or, The Whale',author:''}),koboMatch({title:'Not Here At All',author:'Herman Melville'})]""")
        check(m == ["mobykobo", None, "mobykobo", None], "a Kobo book matches by title and author (\"Last, First\" too), never another author's book of the same title (%s)" % m)
        await pg.click("#koboClose")
        # a freeze leaves a line in desktop.log saying what the page was doing
        await pg.evaluate("location.hash='#comics';0")
        await pg.wait_for_timeout(500)
        await pg.evaluate("setTimeout(()=>{const t=Date.now();while(Date.now()-t<2600){}},0);0")
        await pg.wait_for_timeout(3000)
        logp = os.path.join(home, ".local", "share", "storytime", "desktop.log")
        for _ in range(30):
            if os.path.exists(logp) and "page stuck" in open(logp).read():
                break
            await pg.wait_for_timeout(200)
        line = [l for l in open(logp).read().splitlines() if "page stuck" in l] if os.path.exists(logp) else []
        check(line and "view #comics" in line[-1] and "books" in line[-1], "a page stuck for seconds says so in desktop.log (%s)" % (line[-1:] or "nothing"))
        await pg.evaluate("location.hash='#library';0")

        # ---------- live: what one device changes shows on another that's open, within a few seconds ----------
        pg2 = await br.new_page(viewport={"width": 390, "height": 844}, locale="en-US")
        await pg2.route("https://**", lambda r: r.abort())
        await pg2.add_init_script("localStorage.setItem('storytime-lang','en')")
        await pg2.goto(url)
        await pg2.wait_for_timeout(2500)
        doc = "(async()=>{const d=await (await claude.use('db')).doc('books/livebook').get();return d.exists?d.data():null})()"
        async def until(page, js, want, secs=15):
            got = None
            for _ in range(secs * 2):
                got = await page.evaluate(js)
                if want(got):
                    return got
                await page.wait_for_timeout(500)
            return got
        await pg.evaluate("(async()=>{await (await claude.use('db')).doc('books/livebook').set({title:'Seen Elsewhere',author:'A. Live',status:'unread'});await window.__storytimeFlush()})()")
        got = await until(pg2, doc, lambda g: g is not None)
        check(got and got.get("title") == "Seen Elsewhere", "a book added on the computer shows on a phone that's open (%s)" % got)
        check(await until(pg2, "document.body.innerText.includes('Seen Elsewhere')", bool), "…on its shelf, without reloading")
        await pg2.evaluate("(async()=>{await (await claude.use('db')).doc('books/livebook').update({rating:4});await window.__storytimeFlush()})()")
        got = await until(pg, doc, lambda g: g and g.get("rating") == 4)
        check(got and got.get("rating") == 4, "a rating given on the phone shows on the computer (%s)" % got)
        await pg.evaluate("(async()=>{await (await claude.use('db')).doc('books/livebook').delete();await window.__storytimeFlush()})()")
        check(await until(pg2, doc, lambda g: g is None) is None, "and a book taken off on the computer goes from the phone")
        await pg2.close()

        # ---------- a whole folder at once ----------
        fdir = tempfile.mkdtemp()
        top = os.path.join(fdir, "My comics")
        os.makedirs(os.path.join(top, "Invincible (2003)"))
        os.makedirs(os.path.join(top, ".hidden"))
        # issue 2 is a CBR: kept as a CBZ, and still known as already added when the folder is picked again
        with open(os.path.join(top, "Invincible (2003)", "2.cbr"), "wb") as f:
            f.write(rar4([("%02d.png" % i, png(160, 240, 6 + i)) for i in range(2)]))
        for n in (1, 10):   # 10 after 2, not after 1
            with zipfile.ZipFile(os.path.join(top, "Invincible (2003)", "%d.cbz" % n), "w", zipfile.ZIP_STORED) as z:
                for i in range(2):
                    z.writestr("%02d.png" % i, png(160, 240, n * 3 + i))
                if n == 10:   # a big one: read from the file a piece at a time, not all at once
                    z.writestr("99.png", os.urandom(5 * 1024 * 1024))
        make_epub(os.path.join(fdir, "lamp.epub"))
        with zipfile.ZipFile(os.path.join(fdir, "lamp.epub")) as zi, zipfile.ZipFile(os.path.join(top, "A Folder Novel.epub"), "w") as zo:
            for it in zi.infolist():   # the same book under a title of its own, so it isn't a duplicate
                data = zi.read(it.filename)
                if it.filename.endswith(".opf"):
                    data = data.replace(b"The Lamp", b"A Folder Novel")
                zo.writestr(it, data)
        with open(os.path.join(top, "Invincible (2003)", "readme.txt"), "w") as f:
            f.write("scanned by somebody")
        with open(os.path.join(top, "cover.jpg"), "wb") as f:
            f.write(png(10, 10, 1))
        with open(os.path.join(top, ".hidden", "x.epub"), "wb") as f:
            f.write(b"not really")
        before = await pg.evaluate("(async()=>(await (await claude.use('db')).collection('books').get()).docs.length)()")
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        check(await pg.is_visible("#ebDirMi"), "More has Add a folder")
        await pg.set_input_files("#ebDir", top)
        q = """(async()=>{const db=await claude.use('db');const all=(await db.collection('books').get()).docs.map(x=>x.data());
          return {inv:all.filter(b=>b.series==='Invincible').map(b=>[b.seriesN,b.year,b.format]).sort((a,b)=>a[0]-b[0]),nov:all.filter(b=>/A Folder Novel/.test(b.title)).length,n:all.length}})()"""
        got = None
        for _ in range(80):
            got = await pg.evaluate(q)
            if len(got["inv"]) == 3 and got["nov"]:
                break
            await pg.wait_for_timeout(500)
        check(got["inv"] == [[1, 2003, "Comic"], [2, 2003, "Comic"], [10, 2003, "Comic"]],
              "Add a folder brings in every comic in its folders, with the series and year from the folder's name and the issue from the file's (%s)" % got)
        check(got["nov"] >= 1 and got["n"] - before == 4, "…and the book beside them, but not the readme, the picture or the hidden folder (%d added)" % (got["n"] - before))
        # the same folder again: nothing is opened again; a new comic in it is all that's added
        await pg.wait_for_timeout(1500)
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.set_input_files("#ebDir", top)
        await pg.wait_for_function("/already in your library/.test(document.getElementById('toastMsg').textContent)", timeout=8000)
        check("Everything in “My comics” is already in your library." == await pg.text_content("#toastMsg"),
              "picking the same folder again says it's all there (%r)" % await pg.text_content("#toastMsg"))
        with zipfile.ZipFile(os.path.join(top, "Invincible (2003)", "11.cbz"), "w", zipfile.ZIP_STORED) as z:
            z.writestr("00.png", png(160, 240, 99))
        await pg.wait_for_timeout(500)
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.set_input_files("#ebDir", top)
        await pg.wait_for_function("/Adding 1 new from/.test(document.getElementById('toastMsg').textContent)", timeout=8000)
        check("(4 already in your library)" in await pg.text_content("#toastMsg"), "…and with a new comic in it, only that one is read")
        for _ in range(40):
            got = await pg.evaluate(q)
            if len(got["inv"]) == 4:
                break
            await pg.wait_for_timeout(500)
        check([x[0] for x in got["inv"]] == [1, 2, 10, 11], "…and added (%s)" % got["inv"])
        # files renamed since they were added are still known (same size, and the name still names the book)
        os.rename(os.path.join(top, "Invincible (2003)", "10.cbz"), os.path.join(top, "Invincible (2003)", "Invincible #10 (2003).cbz"))
        os.rename(os.path.join(top, "Invincible (2003)", "2.cbr"), os.path.join(top, "Invincible (2003)", "Invincible 002.cbr"))
        await pg.wait_for_timeout(500)
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.set_input_files("#ebDir", top)
        await pg.wait_for_function("/already in your library/.test(document.getElementById('toastMsg').textContent)", timeout=8000)
        check(await pg.text_content("#toastMsg") == "Everything in “My comics” is already in your library.",
              "renamed files already in the library aren't added again (%r)" % await pg.text_content("#toastMsg"))
        same = await pg.evaluate("""(()=>{const seed={title:'Seed',author:'Ania Ahlborn',file:{name:'OceanofPDF.com_Seed_-_Ania_Ahlborn.epub',size:5}};
          const stand={title:'The Stand',author:'Stephen King',file:{name:'The Stand (Complete Uncut Edition) (Stephen King) (z-library.sk, 1lib.sk, z-lib.sk).epub',size:5}};
          return [sameBookFile('Ania Ahlborn - Seed.epub',seed),sameBookFile('Stephen King - The Stand (Complete Uncut Edition).epub',stand),
                  sameBookFile('Stephen King - The Dead Zone.epub',stand),sameBookFile('Ania Ahlborn - Seed.pdf',seed),sameBookFile('Ania Ahlborn - Brother.epub',seed)]})()""")
        check(same == [True, True, False, False, False], "a renamed file is matched by its words, never another book, nor another kind of file (%s)" % same)
        # dropping a folder: the same, through the folder entries a drop gives
        dropped = await pg.evaluate("""(async()=>{
          const f=(name,size)=>({isFile:true,isDirectory:false,name,file:(ok)=>ok(new File([new Uint8Array(size)],name))});
          const d=(name,kids)=>({isFile:false,isDirectory:true,name,createReader:()=>{let done=false;return {readEntries:(ok)=>{ok(done?[]:kids);done=true}}}});
          const r=await folderFiles([d('Drop',[f('a.epub',10),d('Saga',[f('01.cbz',10),f('02.cbz',10)]),d('.git',[f('x.epub',1)])])]);
          return r.files.map(x=>x.stPath||x.webkitRelativePath)})()""")
        check(sorted(dropped) == ["Drop/Saga/01.cbz", "Drop/Saga/02.cbz", "Drop/a.epub"], "a dropped folder is read all the way down, with each file's folders (%s)" % dropped)

        # ---------- people: a profile for each reader ----------
        await pg.evaluate("""(async()=>{const db=await claude.use('db');const c=db.collection('books');
          await c.doc('pp1').set({title:'Grown-up Novel',author:'A. Writer',status:'read',rating:4,format:'Paperback'});
          await c.doc('pp2').set({title:'The Bear Who Read',author:'K. Author',status:'unread',genre:"Children's",format:'Hardcover'})})()""")
        await pg.wait_for_timeout(600)
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.click("#peopleBtn")
        await pg.wait_for_selector("#people.on")
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the People window passes the accessibility checks (%s)" % json.dumps(a)[:300])
        # (if the name box is ever emptied behind the test's back, this says by what)
        await pg.evaluate("""(()=>{const el=document.getElementById('pplName'),d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');window.__pv=[];window.__pl=performance.timeOrigin;
          Object.defineProperty(el,'value',{get(){return d.get.call(this)},set(v){window.__pv.push([v,new Error().stack.split('\\n').slice(1,5).join(' | ')]);d.set.call(this,v)},configurable:true});
          el.form.addEventListener('reset',()=>window.__pv.push(['(form reset)','']));el.form.addEventListener('submit',()=>window.__pv.push(['(submit)',d.get.call(el)]))})()""")
        # the window puts the cursor in the "you" box just after it opens; on a busy test machine that can land in the
        # middle of a fill, so "Sam" goes after "Dylan" there and not in its own box. Fill both until both are right
        for _ in range(3):
            await pg.fill("#pplMe", "Dylan")
            await pg.fill("#pplName", "Sam")
            if await pg.input_value("#pplName") == "Sam" and await pg.input_value("#pplMe") == "Dylan":
                break
            await pg.wait_for_timeout(500)
        await pg.fill("#pplEmoji", "🦊")
        nv = await pg.input_value("#pplName")
        check(nv == "Sam", "the new profile's name is in its box before adding it (%r; %s; same page: %s; open: %s; errors: %s)" % (nv,
              await pg.evaluate("JSON.stringify(window.__pv)"), await pg.evaluate("window.__pl===performance.timeOrigin"),
              await pg.evaluate("document.getElementById('people').className"), errs[-3:]))
        await pg.click("#pplAddBtn")
        try:
            await pg.wait_for_function("document.querySelectorAll('#pplList .pplrow').length===2", timeout=15000)
        except Exception:
            check(False, "adding a profile shows it (message: %r; button %r; name box %r; rows %d)" % (await pg.text_content("#pplMsg"),
                  await pg.text_content("#pplAddBtn"), await pg.input_value("#pplName"), await pg.locator("#pplList .pplrow").count()))
            raise
        check(await pg.is_visible("#whoBtn") and "Dylan" in await pg.text_content("#whoBtn"), "setting up profiles keeps you as the first one, shown at the top")
        await pg.fill("#pplName", "Kit")
        await pg.check("#pplKid")
        await pg.click("#pplAddBtn")
        await pg.wait_for_selector("#kidsDlg.on")
        await pg.click("#kidsAll")
        check(await pg.is_checked('#kidsList input[data-id="pp2"]') and not await pg.is_checked('#kidsList input[data-id="pp1"]'), "“Tick children’s books” picks the children’s books")
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the kids’ books window passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.click("#kidsSave")
        await pg.wait_for_function("!document.getElementById('kidsDlg').classList.contains('on')")
        try:
            await pg.wait_for_selector('#pplList .pplrow:has(input[value="Dylan"]) [data-do="pin"]', state="visible", timeout=15000)
        except Exception:  # say what the window showed instead, so a failure here can be told apart from a slow machine
            check(False, "after choosing the kids' books, the profiles window still lists you (%s)" % json.dumps(await pg.evaluate("""() => ({
                rows: [...document.querySelectorAll('#pplList .pplrow')].map(r => [r.dataset.pid, r.querySelector('[data-f=name]').getAttribute('value'),
                       [...r.querySelectorAll('[data-do]')].map(b => b.dataset.do + (b.offsetParent ? '' : '(hidden)'))]),
                open: [...document.querySelectorAll('.modal.on,[id].on')].map(e => e.id), whoBtn: (document.getElementById('whoBtn')||{}).textContent})""")))
            raise
        await pg.click('#pplList .pplrow:has(input[value="Dylan"]) [data-do="pin"]')
        await pg.fill('#pplList .pplrow:has(input[value="Dylan"]) .pplpin input', "2468")
        await pg.click('#pplList .pplrow:has(input[value="Dylan"]) .pplpin button')
        await pg.wait_for_function("/PIN saved/.test(document.getElementById('pplMsg').textContent)", timeout=5000)
        await pg.click("#pplClose")
        # Sam: the same books, their own reading
        await pg.click("#whoBtn")
        await pg.wait_for_selector("#who.on")
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the Who’s reading window passes the accessibility checks (%s)" % json.dumps(a)[:300])
        async with pg.expect_navigation():
            await pg.click('#whoGrid [data-pid]:has-text("Sam")')
        await pg.wait_for_function("/Sam/.test(document.getElementById('whoBtn').textContent)", timeout=20000)
        await pg.wait_for_timeout(800)
        st = await pg.evaluate("(async()=>{const db=await claude.use('db');const d=(await db.doc('books/pp1').get()).data();return d.status+'/'+(d.rating||0)})()")
        check(st == "unread/0" and "Sam" in await pg.text_content("#whoBtn"), "Sam sees the same books without Dylan’s reading (%s)" % st)
        await pg.evaluate("(async()=>{const db=await claude.use('db');const r=db.doc('books/pp1');const d=(await r.get()).data();await r.set({...d,status:'reading',rating:2})})()")
        await pg.wait_for_timeout(800)
        # Kit: only the kids' books, and no catalog changes
        await pg.click("#whoBtn")
        async with pg.expect_navigation():
            await pg.click('#whoGrid [data-pid]:has-text("Kit")')
        await pg.wait_for_function("document.body.classList.contains('kidmode')", timeout=20000)
        await pg.wait_for_timeout(800)
        ids = await pg.evaluate("(async()=>{const db=await claude.use('db');return (await db.collection('books').get()).docs.map(d=>d.id).filter(i=>i.startsWith('pp')).join(',')})()")
        check(ids == "pp2", "a kids’ profile sees only the books chosen for kids (%s)" % ids)
        check(not await pg.is_visible("#addBtn") and await pg.is_hidden("#peopleBtn"), "a kids’ profile can’t add books or change profiles")
        # back to Dylan: the PIN is asked for
        await pg.click("#whoBtn")
        await pg.click('#whoGrid [data-pid]:has-text("Dylan")')
        await pg.wait_for_selector("#whoPin:not([hidden])")
        await pg.fill("#whoPinIn", "1111")
        await pg.press("#whoPinIn", "Enter")
        await pg.wait_for_function("/isn’t right/.test(document.getElementById('whoMsg').textContent)", timeout=5000)
        check(True, "a wrong PIN is refused")
        await pg.fill("#whoPinIn", "2468")
        async with pg.expect_navigation():
            await pg.press("#whoPinIn", "Enter")
        await pg.wait_for_function("document.getElementById('whoBtn')&&/Dylan/.test(document.getElementById('whoBtn').textContent)", timeout=20000)
        await pg.wait_for_timeout(800)
        st = await pg.evaluate("(async()=>{const db=await claude.use('db');const d=(await db.doc('books/pp1').get()).data();return d.status+'/'+(d.rating||0)})()")
        check(st == "read/4" and not await pg.evaluate("document.body.classList.contains('kidmode')"), "with the PIN, Dylan is back with his own reading (%s)" % st)

        # ---------- away from home ----------
        await pg.evaluate("document.getElementById('moreMenu').open=true;0")
        await pg.click("#awayBtn")
        await pg.wait_for_selector("#away.on #awayTsState:has-text('Tailscale')")
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "the away-from-home window passes the accessibility checks (%s)" % json.dumps(a)[:300])
        await pg.click('#awayMode [data-mode="domain"]')
        a = {k: v for k, v in (await pg.evaluate(AUDIT)).items() if v}
        check(not a, "…with the web address form showing too (%s)" % json.dumps(a)[:300])
        await pg.fill("#awayDomain", "example.com")
        await pg.fill("#awayToken", "a1b2c3d4-e5f6-a7b8-c9d0-e1f2a3b4c5d6")
        await pg.fill("#awayPw", "correct horse")
        await pg.fill("#awayPw2", "correct horse")
        await pg.click("#awayGo")
        await pg.wait_for_function("/DuckDNS name/.test(document.getElementById('awayMsg').textContent)", timeout=5000)
        check(True, "a web address that isn't a DuckDNS name is explained")
        await pg.fill("#awayPw2", "correct horsf")
        await pg.click("#awayGo")
        check("don’t match" in await pg.text_content("#awayMsg"), "mismatched passwords are caught before sending")
        await pg.click('#awayMode [data-mode="tailscale"]')
        await pg.click("#awayGo")
        await pg.wait_for_selector("#awayOff:not([hidden])", timeout=5000)
        check("Tailscale isn’t running" in await pg.text_content("#awayBody"), "with Tailscale not running, it says there's no address yet")
        await pg.click("#awayOff")
        await pg.wait_for_function("/Turned off/.test(document.getElementById('awayMsg').textContent)", timeout=5000)
        check(True, "it turns off again")
        await pg.click("#awayClose")

        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await br.close()


if __name__ == "__main__":
    tmp = tempfile.mkdtemp()
    home = os.path.join(tmp, "home")
    os.makedirs(os.path.join(home, "Downloads"))
    port = free_port()
    # Comic Vine and Metron, played by the stand-in from tests/test_comicdb.py
    sys.path.insert(0, ROOT)
    from tests.test_comicdb import Fake
    global CDB_FAKE
    CDB_FAKE = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=CDB_FAKE.serve_forever, daemon=True).start()
    fb = "http://127.0.0.1:%d" % CDB_FAKE.server_address[1]
    env = dict(os.environ, HOME=home, XDG_DATA_HOME=os.path.join(home, ".local", "share"), STORYTIME_PORT=str(port),
               STORYTIME_CV_BASE=fb + "/cv/", STORYTIME_METRON_BASE=fb + "/metron/",
               STORYTIME_KOBO_ROOTS=os.path.join(home, "media"))   # where a pretend Kobo gets "plugged in"
    from server_build import build
    cmd = [build(os.path.join(tmp, "storytime-server")), "--no-window"]
    proc = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
    # opening books that are damaged, oddly made or slow to load: a run of its own
    if subprocess.run([sys.executable, os.path.join(ROOT, "tools", "check_opening.py")]).returncode:
        problems.append("check_opening.py")
    print("\n%d problem%s" % (len(problems), "" if len(problems) == 1 else "s"))
    sys.exit(1 if problems else 0)
