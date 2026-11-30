#!/usr/bin/env python3
"""Make the desktop-app page from web/index.html: load the local bridge (shim.js) first
and drop the Claude-only manifest. usage: make_standalone.py web/index.html out.html"""
import re, sys
src, out = sys.argv[1:3]
s = open(src, encoding='utf-8').read()
s = s.replace('<head>', '<head>\n<script src="/shim.js"></script>', 1)
s = s.replace('<title>Home Library</title>', '<title>Home Library</title>\n<link rel="icon" href="/icon.png">', 1)
s = re.sub(r'<script type="application/json" id="claude-artifacts-manifest">.*?</script>\n?', '', s, flags=re.S)
s = s.replace("'Saved automatically and kept in sync across your devices.'", "'Saved automatically on this computer.'")
open(out, 'w', encoding='utf-8').write(s)
