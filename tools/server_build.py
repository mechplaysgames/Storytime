#!/usr/bin/env python3
"""Build the desktop server (windows/, in Go) with the current page inside it, for the tests.

usage: server_build.py [OUT]   prints the path of the program it built (OUT, or one in a temporary folder)

The server carries the page, its bridge (web/shim.js), the icon and the fonts inside it, so this fills
windows/web the way build.sh does first: the page is joined from web/src, and the fonts come along if
tools/fetch_fonts.py has fetched them. Set STORYTIME_TEST_SERVER to a program already built to skip all this.
"""
import os
import shutil
import subprocess
import sys
import tempfile
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def build(out=None, stand_ins=False):
    """stand_ins: if the fonts weren't fetched, put tiny stand-ins for the PDF viewer and the dictionary in
    (for the tests of how they're served; the desktop check wants the real ones or none)."""
    if os.environ.get("STORYTIME_TEST_SERVER"):
        return os.environ["STORYTIME_TEST_SERVER"]
    py = sys.executable
    subprocess.run([py, os.path.join(ROOT, "tools", "join.py")], check=True, stdout=subprocess.DEVNULL)
    web, fonts = os.path.join(ROOT, "windows", "web"), os.path.join(ROOT, "fonts")
    shutil.rmtree(web, ignore_errors=True)
    os.makedirs(os.path.join(web, "fonts"))
    subprocess.run([py, os.path.join(ROOT, "tools", "make_standalone.py"), os.path.join(ROOT, "web", "index.html"),
                    os.path.join(web, "index.html"), fonts], check=True, stdout=subprocess.DEVNULL)
    for f in ("shim.js", "sw.js", "icon.png"):
        shutil.copy(os.path.join(ROOT, "web", f), web)
    if os.path.isdir(fonts) and os.listdir(fonts):
        for f in os.listdir(fonts):
            shutil.copy(os.path.join(fonts, f), os.path.join(web, "fonts"))
    else:
        open(os.path.join(web, "fonts", "none.txt"), "w").write("none")   # go:embed needs at least one file
    if stand_ins:
        import gzip
        for name, data in (("pdf-min.mjs", b"export const x=1;"), ("dict-en.gz", gzip.compress(b'{"w":{}}'))):
            if not os.path.exists(os.path.join(web, "fonts", name)):
                open(os.path.join(web, "fonts", name), "wb").write(data)
    out = out or os.path.join(tempfile.mkdtemp(prefix="storytime-server-"), "storytime-server")
    subprocess.run(["go", "build", "-o", out, "."], cwd=os.path.join(ROOT, "windows"), check=True,
                   env=dict(os.environ, CGO_ENABLED="0"))
    return out


_built = {}


def server(stand_ins=False):
    """The server program for this run of the tests: built once, then reused."""
    if stand_ins not in _built:
        _built[stand_ins] = build(stand_ins=stand_ins)
    return _built[stand_ins]


if __name__ == "__main__":
    print(build(sys.argv[1] if len(sys.argv) > 1 else None))
