#!/usr/bin/env python3
"""Make the desktop-app page from web/index.html: load the local bridge (shim.js) first
and drop the Claude-only manifest. With a fonts folder (from fetch_fonts.py) the page
uses the bundled fonts instead of Google Fonts.
usage: make_standalone.py web/index.html out.html [fonts_dir]"""
import os, re, sys
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))
src, out = sys.argv[1:3]
fonts = sys.argv[3] if len(sys.argv) > 3 else ''
s = open(src, encoding='utf-8').read()
s = s.replace('<head>', '<head>\n<script src="/shim.js"></script>', 1)
s = s.replace('<title>Storytime</title>', '<title>Storytime</title>\n<link rel="icon" href="/icon.png">', 1)
s = re.sub(r'<script type="application/json" id="claude-artifacts-manifest">.*?</script>\n?', '', s, flags=re.S)
s = s.replace("'Saved automatically and kept in sync across your devices.'", "'Saved automatically on this computer.'")
if fonts and os.path.exists(os.path.join(fonts, 'ui.css')) and os.path.exists(os.path.join(fonts, 'reader.css')):
    s, n1 = re.subn(r'<link rel="preconnect" href="https://fonts\.googleapis\.com">\n<link href="https://fonts\.googleapis\.com/css2\?[^"]*" rel="stylesheet">',
                    '<link href="/fonts/ui.css" rel="stylesheet">', s, count=1)
    s, n2 = re.subn(r"l\.href='https://fonts\.googleapis\.com/css2\?[^']*'", "l.href='/fonts/reader.css'", s, count=1)
    if n1 != 1 or n2 != 1:
        sys.exit('make_standalone: could not find the Google Fonts links to replace')
    print('make_standalone: using bundled fonts')
else:
    print('make_standalone: no bundled fonts, the app will load them from Google Fonts')
open(out, 'w', encoding='utf-8').write(s)
