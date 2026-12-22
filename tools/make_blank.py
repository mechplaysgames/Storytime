#!/usr/bin/env python3
"""Make the shareable blank copy from web/index.html: every person who opens it gets a
private library of their own.
usage: make_blank.py web/index.html out.html"""
import sys
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))
src, out = sys.argv[1:3]
s = open(src, encoding='utf-8').read()
def rep(a, b):
    global s
    assert s.count(a) == 1, a[:70]
    s = s.replace(a, b)
# everyone who opens the blank copy edits their own library, so the "view only" branch goes
import re as _re
m = _re.search(r" if\(u\)\{const c=await u\.canEdit\(\);.*?\n if\(!d\)\{useLocal\('Saved in this browser only — sign in to keep your library everywhere\.'\);return\}\n db=d;col=db\.collection\('books'\);", s, _re.S)
assert m, 'sign-in block not found'
s = s[:m.start()] + " let uid=null;try{uid=u&&await u.id()}catch(e){}\n if(!d||!uid){useLocal('Saved in this browser only — sign in to keep your library everywhere.');return}\n // each person who opens this page gets a private library of their own\n const P=`data/users/${uid}/lib/`;db={collection:n=>d.collection(P+n),doc:p=>d.doc(P+p)};col=db.collection('books');" + s[m.end():]
open(out, 'w', encoding='utf-8').write(s)
