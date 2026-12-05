#!/usr/bin/env python3
"""Take the website's screenshots from the live demo.

Builds the live demo (tools/make_site.py) and opens it in Chrome. Saves the library, a book being
edited and the year in books to site/shots/library.webp, book.webp and years.webp, the picture
links show (site/shots/preview.jpg), and the Library page once per language to
site/shots/lang-<code>.webp, plus a small collage of all of them for the README
(docs/languages.png). Only the demo's public-domain sample books appear, and nothing is fetched
from the internet, so the pictures are the same every time.

usage:  python3 tools/make_shots.py
needs:  pip install playwright pillow, and Chrome or `python -m playwright install chromium`
"""
import asyncio, glob, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from check_translations import serve  # noqa: E402

W, H = 1440, 900
# the pictures show the app as it is on your computer: its own name, not "Storytime demo", and none of
# the demo's notes about saving in this browser
PREP = "document.getElementById('appName').textContent=%r;document.getElementById('notice').style.display='none'"


def languages():
    codes = ['en']
    for line in open(os.path.join(ROOT, 'web', 'src', 'order.txt')):
        m = re.match(r'lang/(\w+)\.js', line.strip())
        if m:
            codes.append(m.group(1))
    return codes


async def shoot(url, codes, out):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        br = await pw.chromium.launch(**({'executable_path': chrome} if chrome else {}))
        files = []
        for code in codes:
            ctx = await br.new_context(viewport={'width': W, 'height': H}, device_scale_factor=1, color_scheme='light')
            await ctx.add_init_script(f"localStorage.setItem('storytime-lang','{code}')")
            await ctx.route('https://**', lambda r: r.abort())
            pg = await ctx.new_page()
            await pg.goto(url)
            await pg.wait_for_timeout(2500)
            # the demo's notice bar along the top says "demo" in English only; it isn't part of the app
            await pg.add_style_tag(content='#demoBar{display:none!important}')
            await pg.evaluate(PREP % 'Storytime')
            await pg.evaluate("document.querySelector('[data-bv=grid]')?.click();document.querySelector('[data-gs=s]')?.click()")
            await pg.wait_for_function("[...document.querySelectorAll('#bgrid img')].slice(0,16).every(i=>i.complete&&i.naturalWidth>0)", timeout=15000)
            await pg.wait_for_timeout(500)
            png = os.path.join(out, f'{code}.png')
            await pg.screenshot(path=png)
            files.append((code, png))
            await ctx.close()
        await br.close()
        return files


async def shoot_site(url, out):
    """The website's three big pictures and the link preview, at 1600×1000, with the books' covers."""
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        br = await pw.chromium.launch(**({'executable_path': chrome} if chrome else {}))
        ctx = await br.new_context(viewport={'width': 1280, 'height': 800}, device_scale_factor=1.25, color_scheme='light')
        await ctx.add_init_script("localStorage.setItem('storytime-lang','en')")
        await ctx.route('https://**', lambda r: r.abort())
        pg = await ctx.new_page()
        await pg.goto(url)
        await pg.wait_for_timeout(2500)
        await pg.add_style_tag(content='#demoBar{display:none!important}')
        await pg.evaluate(PREP % 'My library')
        # the library as covers: every cover drawn before the picture is taken
        await pg.evaluate("document.querySelector('[data-bv=grid]')?.click()")
        await pg.evaluate("document.querySelector('[data-gs=s]')?.click()")
        await pg.wait_for_function("[...document.querySelectorAll('#bgrid img')].slice(0,24).every(i=>i.complete&&i.naturalWidth>0)", timeout=15000)
        await pg.evaluate("window.scrollTo(0,0)")
        await pg.wait_for_timeout(600)
        await pg.screenshot(path=os.path.join(out, 'library.png'))
        await pg.screenshot(path=os.path.join(out, 'preview.png'))
        # a book being edited
        await pg.evaluate("[...document.querySelectorAll('#bgrid .gc')].find(c=>/Pride and Prejudice/.test(c.textContent))?.click()")
        await pg.wait_for_timeout(900)
        await pg.evaluate("document.getElementById('mEdit')?.click()")
        await pg.wait_for_timeout(900)
        await pg.screenshot(path=os.path.join(out, 'book.png'))
        await pg.keyboard.press('Escape')
        await pg.wait_for_timeout(500)
        # the year in books
        await pg.evaluate("location.hash='#years'")
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path=os.path.join(out, 'years.png'))
        await br.close()


def main():
    from PIL import Image
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, 'site')
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_site.py'), site], check=True, stdout=subprocess.DEVNULL)
    srv, url = serve(site)
    try:
        asyncio.run(shoot_site(url, tmp))
        files = asyncio.run(shoot(url, languages(), tmp))
    finally:
        srv.shutdown()
    shots = os.path.join(ROOT, 'site', 'shots')
    for name in ('library', 'book', 'years'):
        Image.open(os.path.join(tmp, name + '.png')).convert('RGB').save(os.path.join(shots, name + '.webp'), quality=84, method=6)
    # the link preview: the usual 1200×630
    pv = Image.open(os.path.join(tmp, 'preview.png')).convert('RGB')
    pv = pv.crop((0, 0, pv.width, pv.width * 630 // 1200)).resize((1200, 630), Image.LANCZOS)
    pv.save(os.path.join(shots, 'preview.jpg'), quality=86, optimize=True)
    for old in glob.glob(os.path.join(shots, 'lang-*.webp')):
        os.remove(old)
    tiles = []
    for code, png in files:
        im = Image.open(png).convert('RGB')
        im.save(os.path.join(shots, f'lang-{code}.webp'), quality=82, method=6)
        tiles.append(im.resize((W // 3, H // 3), Image.LANCZOS))
    # the collage: three across, as many rows as needed
    cols, gap = 3, 12
    rows = (len(tiles) + cols - 1) // cols
    tw, th = tiles[0].size
    sheet = Image.new('RGB', (cols * tw + (cols + 1) * gap, rows * th + (rows + 1) * gap), (238, 232, 222))
    for i, t in enumerate(tiles):
        sheet.paste(t, (gap + (i % cols) * (tw + gap), gap + (i // cols) * (th + gap)))
    sheet.save(os.path.join(ROOT, 'docs', 'languages.png'), optimize=True)
    shutil.rmtree(tmp, ignore_errors=True)
    print('saved', len(files), 'screenshots and docs/languages.png')


if __name__ == '__main__':
    main()
