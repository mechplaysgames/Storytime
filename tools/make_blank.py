#!/usr/bin/env python3
"""Make the shareable blank copy from web/index.html: every person who opens it gets a
private library of their own, and the Discover lists ship inside the page.
usage: make_blank.py web/index.html web/curated.json out.html"""
import json, sys
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))
src, cur, out = sys.argv[1:4]
s = open(src, encoding='utf-8').read()
def rep(a, b):
    global s
    assert s.count(a) == 1, a[:70]
    s = s.replace(a, b)
curjs = json.dumps(json.load(open(cur, encoding='utf-8')), ensure_ascii=False).replace('<', '\\u003c')
rep("const POP=new Map();let popList='all';", "const CURATED=" + curjs + ";\nconst POP=new Map(Object.entries(CURATED));let popList='all';")
rep(" db.collection('popular').onSnapshot(snap=>{POP.clear();snap.docs.forEach(x=>POP.set(x.id,x.data()));renderDiscover();renderRecs()},()=>{});",
    " db.collection('popular').onSnapshot(snap=>{POP.clear();for(const [k,v] of Object.entries(CURATED))POP.set(k,v);snap.docs.forEach(x=>POP.set(x.id,x.data()));renderDiscover();renderRecs()},()=>{});")
# everyone who opens the blank copy edits their own library, so the "view only" branch goes
import re as _re
m = _re.search(r" if\(u\)\{const c=await u\.canEdit\(\);.*?\n if\(!d\)\{useLocal\('Saved in this browser only — sign in to keep your library everywhere\.'\);return\}\n db=d;col=db\.collection\('books'\);", s, _re.S)
assert m, 'sign-in block not found'
s = s[:m.start()] + " let uid=null;try{uid=u&&await u.id()}catch(e){}\n if(!d||!uid){useLocal('Saved in this browser only — sign in to keep your library everywhere.');return}\n // each person who opens this page gets a private library of their own\n const P=`data/users/${uid}/lib/`;db={collection:n=>d.collection(P+n),doc:p=>d.doc(P+p)};col=db.collection('books');" + s[m.end():]
open(out, 'w', encoding='utf-8').write(s)
