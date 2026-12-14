#!/usr/bin/env python3
"""Time Storytime with a big library: opening it, searching, scrolling and changing pages.

Builds the desktop page and the local server (Go), fills a fresh library with made-up books
(tools/make_big_library.py), opens it in Chrome and prints how long each step takes, in English
and in one other language. Nothing is sent anywhere: lookups on the internet are blocked.

usage:  python3 tools/check_speed.py [BOOKS] [LANG]      (defaults: 10000 ja)
needs:  go, playwright (pip install playwright) and Chrome or `python -m playwright install chromium`
"""
import asyncio, json, os, shutil, socket, subprocess, sys, tempfile, time, urllib.request
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N = int(sys.argv[1]) if len(sys.argv) > 1 else 10000
LANG = sys.argv[2] if len(sys.argv) > 2 else 'ja'


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def build(tmp):
    subprocess.run([sys.executable, 'tools/join.py'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
    subprocess.run(['sh', 'build.sh'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    exe = os.path.join(tmp, 'storytime-server')
    subprocess.run(['go', 'build', '-o', exe, '.'], cwd=os.path.join(ROOT, 'windows'), check=True,
                   env=dict(os.environ, CGO_ENABLED='0'))
    return exe


async def measure(url, lang):
    from playwright.async_api import async_playwright
    out = {}
    async with async_playwright() as pw:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        br = await pw.chromium.launch(**({'executable_path': chrome} if chrome else {}))
        ctx = await br.new_context(viewport={'width': 1440, 'height': 900})
        await ctx.add_init_script(f"localStorage.setItem('storytime-lang','{lang}')")
        await ctx.route('https://**', lambda r: r.abort())
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        t = time.perf_counter()
        await pg.goto(url)
        # the library is ready when its first rows are on screen
        await pg.wait_for_function("document.querySelectorAll('#rows > *').length>20", timeout=120000)
        out['open'] = time.perf_counter() - t
        box = pg.locator('#q')
        if await box.count():
            out['search'] = await pg.evaluate("""()=>new Promise(r=>{const q=document.querySelector('#q'),t=performance.now();
              q.value='silver';q.dispatchEvent(new Event('input',{bubbles:true}));
              requestAnimationFrame(()=>requestAnimationFrame(()=>r((performance.now()-t)/1000)))})""")
            await box.fill('')
        t = time.perf_counter()
        for _ in range(10):
            await pg.mouse.wheel(0, 2500)
            await pg.evaluate("new Promise(r=>requestAnimationFrame(r))")
        out['scroll x10'] = time.perf_counter() - t
        # one book changing (a save, a lookup, another device): just its row is drawn again
        out['one change'] = await pg.evaluate("""async()=>{const db=await claude.use('db'),rows=document.querySelectorAll('#rows tr[data-id]'),id=rows[3].dataset.id;
          const t=performance.now();await db.collection('books').doc(id).update({rating:4});
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return (performance.now()-t)/1000}""")
        for name, sel in [('years', '#navYears'), ('authors', '#navAuth'), ('calendar', '#navCal'), ('library again', '#navLib')]:
            if await pg.locator(sel).count():
                # timed inside the page, from the click until the new page has been drawn
                out[name] = await pg.evaluate("""s=>new Promise(r=>{const t=performance.now();document.querySelector(s).click();
                  requestAnimationFrame(()=>requestAnimationFrame(()=>r((performance.now()-t)/1000)))})""", sel)
        out['errors'] = errs
        await br.close()
    return out


def main():
    tmp = tempfile.mkdtemp()
    try:
        exe = build(tmp)
        ops = os.path.join(tmp, 'ops.json')
        subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_big_library.py'), str(N), ops], check=True,
                       stdout=subprocess.DEVNULL)
        port, data = free_port(), os.path.join(tmp, 'data')
        proc = subprocess.Popen([exe, '--no-window'], env=dict(os.environ, STORYTIME_DATA_DIR=data, STORYTIME_PORT=str(port)),
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                if os.path.exists(os.path.join(data, 'token')):
                    break
                time.sleep(0.1)
            time.sleep(0.3)
            token = open(os.path.join(data, 'token')).read().strip()
            req = urllib.request.Request(f'http://127.0.0.1:{port}/api/db', data=open(ops, 'rb').read(), method='POST',
                                         headers={'X-Storytime': '1', 'Cookie': f'st_{port}={token}', 'Content-Type': 'application/json'})
            urllib.request.urlopen(req, timeout=120).read()
            url = f'http://127.0.0.1:{port}/?t={token}'
            for lang in ('en', LANG):
                r = asyncio.run(measure(url, lang))
                errs = r.pop('errors')
                print(f'{N} books, {lang}: ' + ', '.join(f'{k} {v:.2f}s' for k, v in r.items()))
                if errs:
                    print('  page errors:', '; '.join(errs[:3]))
        finally:
            proc.terminate()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
