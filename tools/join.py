"""Build web/index.html from the pieces in web/src.

The page ships as one self-contained HTML file, but it's edited as separate files by feature:
web/src/page/*.html (the page around everything), web/src/css/*.css and web/src/js/*.js.
web/src/order.txt lists them in the order they're joined; joining is plain concatenation, so the
pieces are exactly the file's text cut at section boundaries.

usage:
  python3 tools/join.py            write web/index.html
  python3 tools/join.py --check    fail if web/index.html doesn't match the pieces (used by CI)
"""
import os, sys
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'web', 'src')
OUT = os.path.join(ROOT, 'web', 'index.html')


def pieces():
    with open(os.path.join(SRC, 'order.txt'), encoding='utf-8') as f:
        names = [l.strip() for l in f if l.strip() and not l.lstrip().startswith('#')]
    listed = set(names)
    on_disk = {os.path.relpath(os.path.join(d, n), SRC).replace(os.sep, '/')
               for d, _, files in os.walk(SRC) for n in files if n != 'order.txt' and not n.startswith('.')}
    missing, extra = sorted(listed - on_disk), sorted(on_disk - listed)
    if missing or extra:
        sys.exit('web/src/order.txt is out of step with the files: '
                 + (f'listed but missing {missing} ' if missing else '') + (f'not listed {extra}' if extra else ''))
    return names


def build():
    out = []
    for n in pieces():
        with open(os.path.join(SRC, n), 'rb') as f:
            out.append(f.read())
    return b''.join(out)


def main():
    page = build()
    if '--check' in sys.argv:
        try:
            with open(OUT, 'rb') as f:
                same = f.read() == page
        except FileNotFoundError:
            same = False
        if not same:
            sys.exit('web/index.html is out of date: run  python3 tools/join.py  and commit it')
        print('web/index.html matches web/src')
        return
    with open(OUT, 'wb') as f:
        f.write(page)
    print(f'wrote web/index.html ({len(page):,} bytes from {len(pieces())} pieces)')


if __name__ == '__main__':
    main()
