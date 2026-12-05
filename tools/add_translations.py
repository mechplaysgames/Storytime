#!/usr/bin/env python3
"""Add new pieces of text, and their translations, to every language file at once.

usage:
  tools/add_translations.py todo NEW.txt         list the lines of NEW.txt no language has yet
  tools/add_translations.py add NEW.txt DIR LABEL
                                                 merge them in, under a "// ── LABEL" heading

NEW.txt has one piece of English per line, starting with S| for a whole piece of text or P| for a
pattern (text with {n}, {d} or {} filled in), exactly as it appears in the code:

  S|Add a folder
  P|Adding {n} from “{}”…

DIR has one file per language, named after its code (de.txt, ja.txt, …), with the translations in
the same order, one per line. Patterns put {} where the English has {n}, {d} or {}; use {1}, {2} …
to change the order (see "Translations" in CONTRIBUTING.md). A language missing from DIR is left
alone and named at the end, so it can be done later.

Every line is checked before anything is written: the counts must match, a pattern must keep the
same number of pieces, and whole pieces of text mustn't contain braces. Run
`python3 tools/check_translations.py` afterwards to see the page with them.
"""
import json
import os
import re
import subprocess
import sys
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANG = os.path.join(ROOT, 'web', 'src', 'lang')


def read_lines(path):
    with open(path, encoding='utf-8') as f:
        return [l.rstrip('\n') for l in f if l.strip()]


def english(path):
    out = []
    for n, line in enumerate(read_lines(path), 1):
        if not re.match(r'^[SP]\|.', line):
            sys.exit('%s line %d: start it with S| or P|' % (path, n))
        out.append((line[0], line[2:]))
    return out


def languages():
    return sorted(f[:-3] for f in os.listdir(LANG) if f.endswith('.js'))


def has(code, kind, text):
    s = open(os.path.join(LANG, code + '.js'), encoding='utf-8').read()
    return (json.dumps(text, ensure_ascii=False) + ':') in s


def todo(new):
    left = [(k, t) for k, t in english(new) if not all(has(c, k, t) for c in languages())]
    for k, t in left:
        print('%s|%s' % (k, t))
    print('-- %d of %d still to translate' % (len(left), len(english(new))), file=sys.stderr)


def merge(code, items, label):
    path = os.path.join(LANG, code + '.js')
    s = open(path, encoding='utf-8').read()
    S = [json.dumps(a, ensure_ascii=False) + ':' + json.dumps(v, ensure_ascii=False) for k, a, v in items if k == 'S' and not has(code, 'S', a)]
    P = [json.dumps(a, ensure_ascii=False) + ':' + json.dumps(v, ensure_ascii=False) for k, a, v in items if k == 'P' and not has(code, 'P', a)]
    head = '// ── ' + label
    if S:
        i = s.index('\npatterns:{')
        j = s.rindex('}', 0, i)
        s = s[:j].rstrip().rstrip(',') + ',\n' + head + '\n' + ',\n'.join(S) + '\n' + s[j:]
    if P:
        end = s.rindex('}};')
        s = s[:end].rstrip().rstrip(',') + ',\n' + head + '\n' + ',\n'.join(P) + '\n' + s[end:]
    with open(path, 'w', encoding='utf-8') as f:
        f.write(s)
    # the file must still load, with the new pieces in it
    js = ("global.I18N_LANGS={};require(%s);const L=I18N_LANGS[%s];"
          "console.log(Object.keys(L.strings).length+' pieces, '+Object.keys(L.patterns).length+' patterns')") % (json.dumps(path), json.dumps(code))
    r = subprocess.run(['node', '-e', js], capture_output=True, text=True)
    if r.returncode:
        sys.exit('%s no longer loads: %s' % (code, r.stderr.strip()[:300]))
    return len(S) + len(P), r.stdout.strip()


def add(new, folder, label):
    en = english(new)
    ready, problems, missing = {}, [], []
    for code in languages():
        if code == 'en':
            continue
        src = os.path.join(folder, code + '.txt')
        if not os.path.exists(src):
            missing.append(code)
            continue
        tr = read_lines(src)
        if len(tr) != len(en):
            problems.append('%s: %d lines for %d pieces of English' % (code, len(tr), len(en)))
            continue
        for (k, a), v in zip(en, tr):
            if k == 'P':
                need = len(re.findall(r'\{[nd]?\}', a))
                got = len(re.findall(r'\{\d?\}', v))
                if need != got:
                    problems.append('%s: "%s" has %d pieces, the translation %d: %s' % (code, a, need, got, v))
            elif '{' in v or '}' in v:
                problems.append('%s: braces in a whole piece of text: %s' % (code, v))
        ready[code] = [(k, a, v) for (k, a), v in zip(en, tr)]
    if problems:
        sys.exit('nothing written:\n  ' + '\n  '.join(problems))
    for code, items in ready.items():
        n, info = merge(code, items, label)
        print('%s: %d added (%s)' % (code, n, info))
    if missing:
        print('not in %s yet: %s' % (folder, ', '.join(missing)))


if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == 'todo':
        todo(a[1])
    elif len(a) == 4 and a[0] == 'add':
        add(a[1], a[2], a[3])
    else:
        sys.exit(__doc__)
