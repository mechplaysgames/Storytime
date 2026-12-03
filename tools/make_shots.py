#!/usr/bin/env python3
"""Take the website's language screenshots: the demo library in each language Storytime has.

Builds the live demo (tools/make_site.py), opens it in Chrome once per language and saves the
Library page to site/shots/lang-<code>.webp, plus a small collage of all of them for the README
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
            await pg.wait_for_timeout(500)
            png = os.path.join(out, f'{code}.png')
            await pg.screenshot(path=png)
            files.append((code, png))
            await ctx.close()
        await br.close()
        return files


def main():
    from PIL import Image
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, 'site')
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_site.py'), site], check=True, stdout=subprocess.DEVNULL)
    srv, url = serve(site)
    try:
        files = asyncio.run(shoot(url, languages(), tmp))
    finally:
        srv.shutdown()
    shots = os.path.join(ROOT, 'site', 'shots')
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
