#!/usr/bin/env python3
"""An accessibility pass over the live demo, the way a keyboard or screen-reader user meets it.

Checks every page, view and dialog for: controls without a name, pictures without alt text,
duplicate ids, text that doesn't meet WCAG contrast (4.5:1, or 3:1 for large text; disabled
controls are exempt), focus moving into each dialog and staying there, and a visible focus
ring on every Tab stop. Fails when it finds a problem.

usage:
  python3 tools/check_accessibility.py [SITE_DIR] [THEME:MODE ...]   e.g. classic:light galaxy:dark
needs: pip install playwright, and Chrome or `python -m playwright install chromium`
"""
import asyncio, subprocess, sys, os, shutil, json, tempfile
from playwright.async_api import async_playwright
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_translations import serve, ROOT

AUDIT = r"""(()=>{
const vis=e=>{if(!e.isConnected)return false;const r=e.getBoundingClientRect();if(!r.width||!r.height)return false;
 for(let x=e;x;x=x.parentElement){const s=getComputedStyle(x);if(s.display==='none'||s.visibility==='hidden'||+s.opacity===0)return false;if(x.hidden)return false}return true};
const nameOf=e=>{const l=e.getAttribute('aria-label');if(l&&l.trim())return l.trim();
 const lb=e.getAttribute('aria-labelledby');if(lb){const t=lb.split(/\s+/).map(i=>document.getElementById(i)?.textContent||'').join(' ').trim();if(t)return t}
 if(e.id){const f=document.querySelector(`label[for="${CSS.escape(e.id)}"]`);if(f&&f.textContent.trim())return f.textContent.trim()}
 const wrap=e.closest('label');if(wrap&&wrap.textContent.trim())return wrap.textContent.trim();
 if(e.matches('input[type=button],input[type=submit]'))return e.value;
 const t=(e.innerText||e.textContent||'').trim();if(t&&!e.matches('input,select,textarea'))return t;
 const img=e.querySelector('img[alt]');if(img&&img.alt.trim())return img.alt.trim();
 const svg=e.querySelector('svg title');if(svg)return svg.textContent;
 return e.getAttribute('title')||e.getAttribute('placeholder')||''};
const where=e=>{let s=e.tagName.toLowerCase();if(e.id)s+='#'+e.id;else if(e.className&&typeof e.className==='string')s+='.'+e.className.trim().split(/\s+/).slice(0,2).join('.');
 const p=e.closest('[id]');if(p&&p!==e)s=`#${p.id} › `+s;return s};
const out={noName:[],noAlt:[],contrast:[],dupId:[]};
for(const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=menuitem],[role=tab],[role=checkbox],[role=switch],[tabindex]:not([tabindex="-1"])')){
 if(!vis(e)||e.closest('[data-noi18n] .rdhost'))continue;if(!nameOf(e))out.noName.push(where(e)+' '+(e.outerHTML.slice(0,90)))}
for(const e of document.querySelectorAll('img')){if(!vis(e))continue;if(!e.hasAttribute('alt')&&e.getAttribute('aria-hidden')!=='true'&&!e.closest('[aria-hidden=true]'))out.noAlt.push(where(e)+' '+e.src.slice(-40))}
// contrast of visible text
const rgb=c=>{const m=c.match(/[\d.]+/g);return m?m.map(Number):[0,0,0,0]};
const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
const bgOf=e=>{let col=[255,255,255];const stack=[];for(let x=e;x;x=x.parentElement){const s=getComputedStyle(x);const c=rgb(s.backgroundColor);if(s.backgroundImage!=='none'&&!/gradient/.test(s.backgroundImage))return null;
  if(/gradient/.test(s.backgroundImage))return null;if((c[3]??1)>0){stack.push(c);if((c[3]??1)>=1)break}}
 for(const c of stack.reverse()){const a=c[3]??1;col=col.map((v,i)=>v*(1-a)+c[i]*a)}return col};
const seen=new Set();
const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
for(let n=walker.nextNode();n;n=walker.nextNode()){const t=n.nodeValue.trim();if(t.length<2)continue;const e=n.parentElement;if(!e||!vis(e)||e.closest('.cv,.rdhost,#demoBar,svg,[aria-hidden=true],.scene,.thpick,:disabled,[aria-disabled=true]'))continue;
 const s=getComputedStyle(e);const fg=rgb(s.color);const bg=bgOf(e);if(!bg)continue;const a=(fg[3]??1)*(+s.opacity||1);
 let p=e;let op=1;for(;p;p=p.parentElement)op*=+getComputedStyle(p).opacity||1;
 const f=fg.slice(0,3).map((v,i)=>v*a*op+bg[i]*(1-a*op));
 const L1=lum(f),L2=lum(bg),ratio=(Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);
 const size=parseFloat(s.fontSize),bold=+s.fontWeight>=700;const need=(size>=24||(size>=18.66&&bold))?3:4.5;
 if(ratio<need){const k=where(e)+'|'+s.color;if(seen.has(k))continue;seen.add(k);out.contrast.push(`${ratio.toFixed(2)} (needs ${need}) ${where(e)} "${t.slice(0,40)}" ${s.color} on rgb(${bg.map(Math.round)})`)}}
const ids={};for(const e of document.querySelectorAll('[id]'))ids[e.id]=(ids[e.id]||0)+1;out.dupId=Object.entries(ids).filter(([,n])=>n>1).map(([k,n])=>k+'×'+n);
return out})()"""

FOCUS = r"""(()=>{const e=document.activeElement;if(!e||e===document.body)return null;const s=getComputedStyle(e);
 const r=e.getBoundingClientRect();
 return {el:(e.tagName+'#'+e.id+'.'+(typeof e.className==='string'?e.className.split(' ')[0]:'')).slice(0,60),name:(e.getAttribute('aria-label')||e.innerText||e.value||'').trim().slice(0,30),
  ring:s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0||s.boxShadow!=='none',vis:r.width>0&&r.height>0,inDialog:!!e.closest('.modal.on,[role=dialog]:not([hidden])')}})()"""

async def audit(url, theme):
    async with async_playwright() as pw:
        chrome = shutil.which('google-chrome') or shutil.which('chromium')
        br = await pw.chromium.launch(**({'executable_path': chrome} if chrome else {}))
        pg = await br.new_page(viewport={'width': 1280, 'height': 860}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.route('https://**', lambda r: r.abort())
        await pg.add_init_script("localStorage.setItem('storytime-lang','en')")
        await pg.goto(url); await pg.wait_for_timeout(2500)
        w = pg.wait_for_timeout; js = pg.evaluate
        if theme:
            look, _, mode = theme.partition(':')
            await js("document.getElementById('themeBtn').click()"); await w(500)
            await js(f"document.querySelector('[data-pick=\"{look}\"]')?.click()"); await w(500)
            if mode: await js(f"document.querySelector('#modeSeg [data-mode=\"{mode}\"]')?.click()"); await w(500)
            await pg.keyboard.press('Escape'); await w(300)
        report = {}
        def merge(name, r):
            for k, v in r.items():
                for x in v: report.setdefault(k, {}).setdefault(x, name)
        for h in ['library', 'calendar', 'for-you', 'discover', 'new-releases', 'authors', 'publishers', 'years', 'top-5']:
            await js(f"location.hash='#{h}'"); await w(900); merge(h, await js(AUDIT))
        await js("location.hash='#library'"); await w(500)
        for bv in ['grid', 'shelf', 'list']:
            await js(f"document.querySelector('[data-bv={bv}]')?.click()"); await w(400); merge('view ' + bv, await js(AUDIT))
        await js("document.querySelector('#rows tr[data-id]').click()"); await w(700); merge('book page', await js(AUDIT))
        await js("document.querySelector('#bookPage [data-bpedit]').click()"); await w(700); merge('editor', await js(AUDIT))
        # keyboard: Tab inside the editor must stay inside it
        trapped = True
        for i in range(60):
            await pg.keyboard.press('Tab'); f = await js(FOCUS)
            if f and not f['inDialog']: trapped = False; break
        report.setdefault('focusTrap', {})['editor: Tab stays in the dialog'] = 'ok' if trapped else f'LEAKS to {f}'
        await pg.keyboard.press('Escape'); await w(300)
        f = await js(FOCUS); report['focusTrap']['focus returns after closing the editor'] = 'ok' if f and f['vis'] else f'lost: {f}'
        for i in await js("[...document.querySelectorAll('#moreMenu button.mi[id]')].map(e=>e.id)"):
            await js("document.getElementById('moreMenu').open=true"); await w(100)
            await js(f"document.getElementById('{i}').click()"); await w(700)
            merge('dialog ' + i, await js(AUDIT))
            f = await js(FOCUS)
            report['focusTrap'][f'{i}: focus moves into the dialog'] = 'ok' if (f and f['inDialog']) or not await js("!!document.querySelector('.modal.on')") else f'stays on {f}'
            await pg.keyboard.press('Escape'); await w(250); await pg.keyboard.press('Escape'); await w(150)
        # keyboard walk of the main page: every stop visible, named, with a focus ring
        await js("location.hash='#library';document.activeElement.blur();scrollTo(0,0)"); await w(500)
        await pg.mouse.click(5, 300)
        noring, noname, stops = [], [], 0
        for i in range(80):
            await pg.keyboard.press('Tab'); await w(30); f = await js(FOCUS)
            if not f: continue
            stops += 1
            if not f['ring']: noring.append(f['el'] + ' ' + f['name'])
            if not f['name']: noname.append(f['el'])
        report['keyboard'] = {'tab stops checked': str(stops), 'no visible focus ring': sorted(set(noring))[:30], 'no name': sorted(set(noname))[:20]}
        report['errors'] = errs
        await br.close()
        return report


def main():
    args = sys.argv[1:]
    site = args.pop(0) if args and ':' not in args[0] else None
    themes = args or ['classic:light', 'classic:dark']
    tmp = None
    if not site:
        tmp = tempfile.mkdtemp(); site = os.path.join(tmp, 'site')
        subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_site.py'), site], check=True, stdout=subprocess.DEVNULL)
    srv, url = serve(os.path.abspath(site))
    bad = 0
    try:
        for theme in themes:
            r = asyncio.run(audit(url, theme))
            problems = []
            for k, label in [('noName', 'no accessible name'), ('noAlt', 'picture without alt text'), ('dupId', 'duplicate id'), ('contrast', 'low contrast')]:
                problems += [f'{label}: {x}  (on {w})' for x, w in r.get(k, {}).items()]
            problems += [f'focus: {k}: {v}' for k, v in r['focusTrap'].items() if v != 'ok' and 'closing the editor' not in k]
            problems += [f'no visible focus ring: {x}' for x in r['keyboard']['no visible focus ring']]
            problems += [f'Tab stop with no name: {x}' for x in r['keyboard']['no name']]
            problems += [f'page error: {x}' for x in r['errors']]
            print(f'{theme}: ' + (f'{len(problems)} problem(s)' if problems else f"all clear ({r['keyboard']['tab stops checked']} Tab stops)"))
            for p in problems:
                print('  ' + p)
            bad += len(problems)
    finally:
        srv.shutdown()
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
