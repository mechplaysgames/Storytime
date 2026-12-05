#!/usr/bin/env python3
"""Make the website's short video tour of Storytime, and the moving picture in the README.

Builds the live demo (tools/make_site.py), opens it in Chrome at 1280×800 and takes pictures of a
short walk through the app: the library, a search, a book, the year in books, the calendar, the
library in several languages, the Galaxy theme by night and the "What's new" card. Only the demo's
public-domain sample books appear, and nothing is fetched from the internet.

Writes site/shots/tour.mp4, tour.webm and tour.jpg (the poster), and docs/tour.webp.

usage:  python3 tools/make_tour.py
needs:  playwright and Chrome, ffmpeg (with libx264, libvpx-vp9 and libwebp)
"""
import asyncio, os, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from check_translations import serve  # noqa: E402

W, H = 1280, 800


async def shoot(url, out):
    from playwright.async_api import async_playwright
    shots = []   # (file, seconds on screen)
    n = [0]

    async def snap(pg, secs):
        n[0] += 1
        f = os.path.join(out, f'{n[0]:03d}.jpg')
        await pg.screenshot(path=f, type='jpeg', quality=92)
        shots.append((f, secs))

    async with async_playwright() as pw:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        br = await pw.chromium.launch(**({'executable_path': chrome} if chrome else {}))

        async def page(lang='en', look=None, mode='light'):
            ctx = await br.new_context(viewport={'width': W, 'height': H}, color_scheme=mode)
            init = f"localStorage.setItem('storytime-lang','{lang}');"
            if look:
                init += f"localStorage.setItem('storytime-books-look','{look}');localStorage.setItem('storytime-books-mode','{mode}');"
            await ctx.add_init_script(init)
            await ctx.route('https://**', lambda r: r.abort())
            pg = await ctx.new_page()
            await pg.goto(url)
            await pg.wait_for_timeout(2500)
            await pg.add_style_tag(content='#demoBar{display:none!important}')
            # the app as it is on your computer: its own name, and none of the demo's notes about saving
            await pg.evaluate("document.getElementById('appName').textContent=%r;document.getElementById('notice').style.display='none'"
                              % ('My library' if lang == 'en' else 'Storytime'))
            # the library as small covers, every one drawn
            await pg.evaluate("document.querySelector('[data-bv=grid]')?.click();document.querySelector('[data-gs=s]')?.click()")
            await pg.wait_for_function("[...document.querySelectorAll('#bgrid img')].slice(0,18).every(i=>i.complete&&i.naturalWidth>0)", timeout=15000)
            await pg.wait_for_timeout(300)
            return ctx, pg

        ctx, pg = await page()
        # the library as covers, then a search
        await pg.evaluate("document.querySelector('[data-bv=grid]')?.click()")
        await pg.wait_for_timeout(600)
        await snap(pg, 2.6)
        await pg.click('#q')
        for i, _ in enumerate('pride'):
            await pg.fill('#q', 'pride'[:i + 1])
            await pg.wait_for_timeout(250)
            await snap(pg, 0.22)
        await pg.wait_for_timeout(400)
        await snap(pg, 1.4)
        # the book itself
        await pg.evaluate("document.querySelector('#bgrid .gc, #rows tr[data-id]')?.click()")
        await pg.wait_for_timeout(900)
        await snap(pg, 2.6)
        await pg.keyboard.press('Escape')
        await pg.fill('#q', '')
        await pg.wait_for_timeout(300)
        # the year in books, and the calendar
        await pg.click('#navStatsG')   # the Stats tab, then two of its pages
        await pg.wait_for_timeout(300)
        for sel, secs in [('#navYears', 2.6), ('#navCal', 2.2)]:
            await pg.click(sel)
            await pg.wait_for_timeout(900)
            await snap(pg, secs)
        # what's new
        await pg.click('#navLib')
        await pg.evaluate("document.getElementById('moreMenu').open=true")
        await pg.wait_for_timeout(200)
        await pg.click('#newsBtn')
        await pg.wait_for_timeout(700)
        await snap(pg, 2.4)
        await ctx.close()
        # the same library in a few of its languages
        for lang in ['es', 'ja', 'zh', 'pl', 'de']:
            ctx, pg = await page(lang)
            await snap(pg, 0.85)
            await ctx.close()
        # a theme by night
        ctx, pg = await page('en', 'galaxy', 'dark')
        await pg.evaluate("document.querySelector('[data-bv=grid]')?.click()")
        await pg.wait_for_timeout(800)
        await snap(pg, 2.8)
        await ctx.close()
        await br.close()
    return shots


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], check=True)


def main():
    tmp = tempfile.mkdtemp()
    site = os.path.join(tmp, 'site')
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_site.py'), site], check=True, stdout=subprocess.DEVNULL)
    frames = os.path.join(tmp, 'frames')
    os.makedirs(frames)
    srv, url = serve(site)
    try:
        shots = asyncio.run(shoot(url, frames))
    finally:
        srv.shutdown()
    # one list of stills with how long each stays on screen, rendered once
    lst = os.path.join(tmp, 'list.txt')
    with open(lst, 'w') as f:
        for p, secs in shots:
            f.write(f"file '{p}'\nduration {secs}\n")
        f.write(f"file '{shots[-1][0]}'\n")
    out = os.path.join(ROOT, 'site', 'shots')
    mp4 = os.path.join(tmp, 'tour.mp4')
    ffmpeg('-f', 'concat', '-safe', '0', '-i', lst, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '24',
           '-preset', 'veryfast', '-movflags', '+faststart', mp4)
    os.replace(mp4, os.path.join(out, 'tour.mp4'))
    webm = os.path.join(tmp, 'tour.webm')
    ffmpeg('-f', 'concat', '-safe', '0', '-i', lst, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libvpx-vp9', '-b:v', '0',
           '-crf', '40', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '5', webm)
    os.replace(webm, os.path.join(out, 'tour.webm'))
    shutil.copy(shots[0][0], os.path.join(out, 'tour.jpg'))
    # the README's moving picture: smaller and slower, so it stays a sensible size
    webp = os.path.join(tmp, 'tour.webp')
    ffmpeg('-f', 'concat', '-safe', '0', '-i', lst, '-vf', 'fps=8,scale=800:-1:flags=lanczos', '-c:v', 'libwebp', '-lossless', '0',
           '-q:v', '60', '-loop', '0', webp)
    os.replace(webp, os.path.join(ROOT, 'docs', 'tour.webp'))
    shutil.rmtree(tmp, ignore_errors=True)
    print('tour:', round(sum(s for _, s in shots), 1), 'seconds,', len(shots), 'pictures')


if __name__ == '__main__':
    main()
