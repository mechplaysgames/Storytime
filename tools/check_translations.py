#!/usr/bin/env python3
"""Check that every language has a translation for the text the app shows.

Opens the live demo (built by tools/make_site.py) in Chrome, in English, and visits every page,
view, filter, menu item and dialog it can reach, collecting each piece of text on screen and in
placeholders, tooltips and labels. Book titles, authors and descriptions from the demo's sample
library and the curated book lists are left out. Then each language in web/src/lang/ must turn
every remaining piece into its own words (an exact entry or a pattern); the ones it can't are
listed, and the script fails.

usage:
  python3 tools/check_translations.py [SITE_DIR]      (SITE_DIR defaults to a fresh build)
needs: pip install playwright, and Chrome or `python -m playwright install chromium`
"""
import asyncio, json, os, re, shutil, subprocess, sys, tempfile, threading, functools, http.server
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# text that stays the same in every language: names, formats, keys
SAME = {
    'Storytime', 'Claude', 'ISBN', 'Top 5', 'MIT', '· MIT', 'Goodreads, StoryGraph, Calibre, CSV', 'EPUB, PDF, Kindle',
    'Dropbox', 'Google Drive', 'OneDrive', 'Nextcloud', 'Syncthing', 'Flatseal', 'Open Library ↗', 'Kindle:', 'Kobo:',
    'Ctrl', 'Cmd', 'Shift', 'Enter', 'Esc', 'End', 'Aa', 'Storytime demo', 'Literata', 'Georgia', 'Palatino', 'Charter',
    'Merriweather', 'Atkinson Hyperlegible', 'Inter', 'Monospace', 'English', 'Español', 'Русский', 'Français',
    'Deutsch', 'Português', 'Italiano', '日本語', '简体中文', '한국어', 'Polski', 'Nederlands', 'Patio',
    'Tailscale', 'duckdns.org', 'yourname.duckdns.org', 'DuckDNS', 'Comic Vine', 'Metron',
}

COLLECT = r"""(()=>{window.__seen=window.__seen||new Set();const S=window.__seen;
const SKIPSEL='[data-noi18n],script,style,textarea,code,pre,svg,canvas,video,audio,iframe,[contenteditable]:not([contenteditable=false]),#demoBar';
const sk=e=>!e||!!e.closest(SKIPSEL);
const skA=e=>!e||!!e.closest('[data-noi18n],#demoBar');
const add=s=>{s=(s||'').replace(/\s+/g,' ').trim();if(s&&/[A-Za-z]/.test(s))S.add(s)};
const ATTRS=['placeholder','title','aria-label','alt','data-tip'];
const walk=r=>{if(r.nodeType===3){if(!sk(r.parentElement))add(r.nodeValue);return}if(r.nodeType!==1||skA(r))return;
 for(const el of [r,...r.querySelectorAll('*')]){if(!skA(el))for(const a of ATTRS)add(el.getAttribute(a));if(sk(el))continue;
  for(const n of el.childNodes)if(n.nodeType===3)add(n.nodeValue)}};
walk(document.body);
if(!window.__mo){window.__mo=new MutationObserver(l=>l.forEach(m=>{if(m.type==='childList')m.addedNodes.forEach(walk);
  else if(m.type==='characterData'&&!sk(m.target.parentElement))add(m.target.nodeValue);
  else if(m.type==='attributes'&&!skA(m.target))add(m.target.getAttribute(m.attributeName))}));
 window.__mo.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRS})}
return S.size})()"""


def serve(directory):
    os.makedirs(os.path.join(directory, '_root'), exist_ok=True)
    root = os.path.join(directory, '_root')
    link = os.path.join(root, 'Storytime')
    if not os.path.exists(link):
        os.symlink(directory, link)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=root)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{srv.server_address[1]}/Storytime/demo/'


async def crawl(url):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        br = await pw.chromium.launch(**({'executable_path': chrome} if chrome else {}))
        pg = await br.new_page(viewport={'width': 1400, 'height': 900}, locale='en-US')
        await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.dismiss()))
        await pg.route('https://**', lambda r: r.abort())
        await pg.goto(url); await pg.wait_for_timeout(2500)
        w = pg.wait_for_timeout
        js = pg.evaluate
        await js(COLLECT)
        for h in ['library', 'calendar', 'for-you', 'discover', 'new-releases', 'authors', 'publishers', 'years', 'top-5', 'series',
                  'reading', 'tbr', 'interested', 'read', 'unread', 'wishlist', 'lent', 'dnf']:
            await js(f"location.hash='#{h}'"); await w(700)
        await js("location.hash='#library'"); await w(500)
        for bv in ['list', 'grid', 'shelf', 'list']:
            await js(f"document.querySelector('[data-bv={bv}]')?.click()"); await w(300)
        # each book's card, a few at a time
        n = await js("document.querySelectorAll('#rows tr[data-id]').length")
        for i in range(0, n, 3):
            await js(f"document.querySelectorAll('#rows tr[data-id]')[{i}]?.click()"); await w(500)
            await pg.keyboard.press('Escape'); await w(150)
        # every item in the More menu
        for i in await js("[...document.querySelectorAll('#moreMenu button.mi[id]')].map(e=>e.id)"):
            await js("document.getElementById('moreMenu').open=true"); await w(100)
            await js(f"document.getElementById('{i}').click()"); await w(700)
            await pg.keyboard.press('Escape'); await w(200); await pg.keyboard.press('Escape'); await w(150)
        await js("document.getElementById('addBtn')?.click()"); await w(600); await pg.keyboard.press('Escape')
        await pg.keyboard.press('?'); await w(500); await pg.keyboard.press('Escape')
        await pg.fill('#q', 'zzzz'); await w(400); await pg.fill('#q', ''); await w(200)
        await js("location.hash='#years'"); await w(700)
        await js("document.getElementById('yShare')?.click()"); await w(1200); await pg.keyboard.press('Escape')
        await js("location.hash='#discover'"); await w(700)
        for i in range(await js("document.querySelectorAll('#discover [data-list], .dlist [data-l], [data-cur]').length")):
            await js(f"document.querySelectorAll('#discover [data-list], .dlist [data-l], [data-cur]')[{i}]?.click()"); await w(300)
        await js(COLLECT)
        seen = await js("[...window.__seen]")
        await br.close()
        return seen, errs


def content(site):
    """Book data that isn't the app's own words: the demo's sample library and the curated lists."""
    vals = set()
    def rec(o):
        if isinstance(o, str):
            if len(o) > 2: vals.add(re.sub(r'\s+', ' ', o).strip())
        elif isinstance(o, dict): [rec(v) for v in o.values()]
        elif isinstance(o, list): [rec(v) for v in o]
    seed = subprocess.run(['node', '-e', "global.window={};require(process.argv[1]);console.log(JSON.stringify(window.STORYTIME_DEMO_SEED()))",
                           os.path.join(ROOT, 'site', 'demo', 'seed.js')], capture_output=True, text=True, check=True).stdout
    rec(json.loads(seed))
    with open(os.path.join(ROOT, 'web', 'curated.json'), encoding='utf-8') as f:
        rec(json.load(f))
    return vals


def main():
    site = sys.argv[1] if len(sys.argv) > 1 else None
    tmp = None
    if not site:
        tmp = tempfile.mkdtemp(); site = os.path.join(tmp, 'site')
        subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_site.py'), site], check=True, stdout=subprocess.DEVNULL)
    srv, url = serve(os.path.abspath(site))
    try:
        seen, errs = asyncio.run(crawl(url))
    finally:
        srv.shutdown()
    if errs:
        sys.exit('the demo had errors: ' + '; '.join(errs[:5]))
    data = content(site)
    # names of genres are the app's words even though the sample books use them
    genres = {'Classics', 'Fantasy', 'Science fiction', 'Mystery & thriller', 'Horror', 'Romance', "Children's", 'Historical fiction',
              'Literary fiction', 'Young adult', 'Self-help & psychology', 'Biography & memoir', 'Poetry', 'Philosophy', 'Adventure',
              'Other fiction', 'Other nonfiction', 'History', 'Science', 'Hardcover', 'Paperback', 'E-book', 'Audiobook'}
    long_data = [v for v in data if len(v) >= 8 and v not in genres]
    # dates are written in each language's own way by the browser, not translated
    month = r'(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?'
    day = r'(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*'
    is_date = lambda s: re.fullmatch(rf'(({day}|{month}|\d+)[ ,–-]*)+', s) is not None
    ui = sorted(s for s in seen
                if s not in SAME and len(s) > 2 and not re.fullmatch(r'[\W\d_]*\w?[\W\d_]*', s) and not is_date(s)
                and (s in genres or s not in data) and not any(v in s or v[:30] in s for v in long_data))
    js = r"""
const fs=require('fs');const page=fs.readFileSync(process.argv[1],'utf8');const ui=JSON.parse(fs.readFileSync(0,'utf8'));
const cut=(a,b)=>{const i=page.indexOf(a),j=page.indexOf(b,i+1);return page.slice(i,j)};
const langs=[...page.matchAll(/I18N_LANGS\.([a-z]{2})=\{/g)].map(m=>m[1]);
const src=cut('const I18N_LANGS={};','const _t=I18N.t;')+langs.map(c=>{const a=page.indexOf(`I18N_LANGS.${c}={`),b=page.indexOf('}};',a);return page.slice(a,b+3)}).join('\n');
let bad=0;
for(const c of langs){
 const env=`const localStorage={getItem:()=>"${c}",setItem(){},removeItem(){}};const navigator={language:"en"};const queueMicrotask=()=>{};`;
 const I=new Function(env+src+';return I18N')();I._load(c);
 const miss=ui.filter(s=>I._tr(s)==null);
 if(miss.length){bad++;console.log(`\n${c}: ${miss.length} piece(s) of text without a translation:`);miss.forEach(s=>console.log('  '+JSON.stringify(s)))}
 else console.log(`${c}: all ${ui.length} pieces of text translated`);
}
process.exit(bad?1:0);"""
    r = subprocess.run(['node', '-e', js, os.path.join(ROOT, 'web', 'index.html')], input=json.dumps(ui), text=True)
    if tmp:
        shutil.rmtree(tmp, ignore_errors=True)
    sys.exit(r.returncode)


if __name__ == '__main__':
    main()
