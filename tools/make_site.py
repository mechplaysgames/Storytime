#!/usr/bin/env python3
"""Build the website (GitHub Pages) into _site/: the home page from site/, and the live demo,
which is the app itself (web/index.html) running in the browser with a sample library.

usage: python3 tools/make_site.py [out_dir]      (default _site)
"""
import os, re, shutil, subprocess, sys, tempfile
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '_site'))
SITE, FONTS = os.path.join(ROOT, 'site'), os.path.join(ROOT, 'fonts')

BAR = '''<div id="demoBar" role="note"><span><b>Storytime demo</b> · public-domain books with their original covers (<a class="dbc" href="cover-credits.html">credits</a>). Your changes stay in this browser.</span>
<span class="dbacts"><button type="button" onclick="storytimeDemoReset()">Start over</button><a href="../#download">Get Storytime</a></span></div>
'''
BAR_CSS = '''<style>
#demoBar{position:sticky;top:0;z-index:60;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;justify-content:center;padding:7px 14px;
 background:#2b2118;color:#f6eee4;font:14px/1.35 'Inter Tight',system-ui,sans-serif;text-align:center}
#demoBar .dbacts{display:flex;gap:8px}
#demoBar button,#demoBar a{display:inline-flex;align-items:center;line-height:1.35;font:inherit;font-weight:600;border:1px solid #f3c06b;border-radius:999px;padding:3px 12px;background:transparent;color:#f6eee4;text-decoration:none;cursor:pointer}
#demoBar a{background:#f3c06b;color:#2b2118}
#demoBar a.dbc{display:inline;border:0;padding:0;background:none;color:#f3c06b;text-decoration:underline;font-weight:400}
@media print{#demoBar{display:none}}
</style>
'''


def sub1(s, a, b, what):
    if s.count(a) < 1:
        sys.exit(f'make_site: could not {what}')
    return s.replace(a, b)


def demo_covers(dest):
    """The sample books' covers, served where the page looks for stored covers (_blob/<id>), and a page crediting them."""
    import html, json
    src = os.path.join(SITE, 'demo', 'covers')
    credits = json.load(open(os.path.join(src, 'credits.json'), encoding='utf-8'))
    blob = os.path.join(dest, '_blob')
    os.makedirs(blob, exist_ok=True)
    for k in credits:
        shutil.copy(os.path.join(src, k + '.jpg'), os.path.join(blob, 'pdcover-' + k))
    seed = open(os.path.join(SITE, 'demo', 'seed.js'), encoding='utf-8').read()
    titles = {}
    for m in re.findall(r"\['(\w+)', (?:'((?:[^'\\\\]|\\\\.)*)'|\"([^\"]*)\")", seed):
        titles.setdefault(m[0], (m[1] or m[2]).replace("\\'", "'"))  # the book list comes first
    sortkey = lambda t: re.sub(r'^(the|a|an) ', '', t.lower())
    def who(a):
        # Commons' artist field as plain words: unescaped, not doubled, and no uploader notes
        a = re.sub(r'\s+', ' ', html.unescape(a or '')).strip()
        m = re.fullmatch(r'(.+?)\s*\1', a)
        a = m.group(1) if m else a
        return 'Unknown artist' if not a or re.search(r'User:|upload|unknown', a, re.I) else a
    rows = ''.join(
        f'<li><img src="_blob/pdcover-{k}" alt="" loading="lazy"><div><b>{html.escape(titles.get(k, k))}</b>'
        f'<span>{html.escape(who(c["artist"]))}{" · " + html.escape(c["date"]) if c["date"] else ""}</span>'
        f'<span>{html.escape(c["licence"])} · <a href="{html.escape(c["page"])}">{html.escape(c["file"])}</a> on Wikimedia Commons</span></div></li>'
        for k, c in sorted(credits.items(), key=lambda kv: sortkey(titles.get(kv[0], kv[0]))))
    open(os.path.join(dest, 'cover-credits.html'), 'w', encoding='utf-8').write(f'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cover credits · Storytime demo</title><link rel="icon" href="icon.png">
<style>body{{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:2em auto;padding:0 16px;color:#2b2118;background:#f7f4ee}}a{{color:#9c2341}}
ul{{list-style:none;padding:0;display:grid;gap:12px}}li{{display:flex;gap:14px;align-items:center}}img{{width:56px;height:84px;object-fit:cover;border-radius:4px;flex:none;background:#ddd}}
li div{{display:grid}}li span{{font-size:14px;color:#5d5147}}</style>
<h1>Cover credits</h1>
<p>Every book in the <a href="./">Storytime demo</a> shows an early cover or title page of that book, scanned and shared on Wikimedia Commons, where each is marked as in the public domain. The pictures were resized for the demo. Thank you to everyone who scanned and shared them.</p>
<ul>{rows}</ul></html>''')


def build_demo(dest):
    subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'join.py')], check=True, stdout=subprocess.DEVNULL)
    with tempfile.TemporaryDirectory() as t:
        page = os.path.join(t, 'p.html')
        subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_standalone.py'), os.path.join(ROOT, 'web', 'index.html'), page, FONTS],
                       check=True, stdout=subprocess.DEVNULL)
        s = open(page, encoding='utf-8').read()
    # the demo's own storage bridge instead of the desktop app's
    s = sub1(s, '<script src="/shim.js"></script>', '<script src="seed.js"></script>\n<script src="shim.js"></script>', 'swap the bridge')
    # everything relative, because the site lives in a folder (…/Storytime/demo/)
    s = sub1(s, '<link rel="icon" href="/icon.png">', '<link rel="icon" href="icon.png">', 'fix the icon')
    s = sub1(s, 'href="/fonts/ui.css"', 'href="fonts/ui.css"', 'fix the fonts')
    s = sub1(s, "l.href='/fonts/reader.css'", "l.href='fonts/reader.css'", 'fix the reader fonts')
    s, n = re.subn(r'''(["'`])/_blob/''', r'\1_blob/', s)
    if n < 4:
        sys.exit('make_site: could not fix the image paths')
    s = sub1(s, "'Saved automatically on this computer.'", "'Demo: your changes are saved in this browser only.'", 'change the save note')
    s = sub1(s, '</head>', BAR_CSS + '</head>', 'add the demo bar style')
    s, n = re.subn(r'(<body[^>]*>)', lambda m: m.group(1) + '\n' + BAR, s, count=1)
    if n != 1:
        sys.exit('make_site: could not add the demo bar')
    s = s.replace('<title>Storytime</title>', '<title>Storytime demo</title>', 1)
    os.makedirs(dest, exist_ok=True)
    open(os.path.join(dest, 'index.html'), 'w', encoding='utf-8').write(s)
    for f in ('shim.js', 'seed.js', 'sw.js'):
        shutil.copy(os.path.join(SITE, 'demo', f), dest)
    shutil.copy(os.path.join(ROOT, 'linux', 'desktop', 'icon.png'), os.path.join(dest, 'icon.png'))
    demo_covers(dest)
    fd = os.path.join(dest, 'fonts'); os.makedirs(fd, exist_ok=True)
    for f in os.listdir(FONTS):
        if f.endswith('.css'):
            open(os.path.join(fd, f), 'w').write(open(os.path.join(FONTS, f)).read().replace('url(/fonts/', 'url('))
        else:
            shutil.copy(os.path.join(FONTS, f), fd)


def main():
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(SITE, OUT, ignore=shutil.ignore_patterns('demo'))
    shutil.copytree(os.path.join(ROOT, 'docs'), os.path.join(OUT, 'img'))
    shutil.copy(os.path.join(ROOT, 'linux', 'desktop', 'icon.png'), os.path.join(OUT, 'icon.png'))
    fd = os.path.join(OUT, 'fonts'); os.makedirs(fd)
    for f in os.listdir(FONTS):
        if f.endswith('.css'):
            open(os.path.join(fd, f), 'w').write(open(os.path.join(FONTS, f)).read().replace('url(/fonts/', 'url('))
        else:
            shutil.copy(os.path.join(FONTS, f), fd)
    build_demo(os.path.join(OUT, 'demo'))
    open(os.path.join(OUT, '.nojekyll'), 'w').close()
    print('wrote', OUT)


if __name__ == '__main__':
    main()
