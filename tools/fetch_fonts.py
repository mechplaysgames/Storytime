#!/usr/bin/env python3
"""Download the app's fonts so the desktop apps don't need Google Fonts at run time.

usage: fetch_fonts.py OUT_DIR

Writes OUT_DIR/ui.css, OUT_DIR/reader.css, the .woff2 files they use and
OUT_DIR/LICENSES.txt (every font here is under the SIL Open Font License 1.1).
Also fetches OpenDyslexic (from Fontsource), the PDF.js viewer the reader
uses for PDFs (Apache License 2.0) and Open English WordNet (CC BY 4.0), made into
the offline dictionary behind Define (dict-en.gz), so all work offline in the desktop apps.
Needs network access; build.sh carries on without it and the apps then load
the fonts from Google as before.
"""
import hashlib, os, re, sys, urllib.request
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

UI = "https://fonts.googleapis.com/css2?family=Young+Serif&family=Inter+Tight:wght@400;500;600;700&display=swap"
READER = ("https://fonts.googleapis.com/css2?family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400"
          "&family=Merriweather:ital,wght@0,400;0,700;1,400&family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400"
          "&family=Inter:wght@400;600&family=JetBrains+Mono&display=swap")
# google/fonts repo folders, for the licence texts
LICENSES = {
    "Young Serif": "youngserif", "Inter Tight": "intertight", "Literata": "literata",
    "Merriweather": "merriweather", "Atkinson Hyperlegible": "atkinsonhyperlegible",
    "Inter": "inter", "JetBrains Mono": "jetbrainsmono",
}
# OpenDyslexic isn't on Google Fonts; Fontsource serves it (SIL Open Font License 1.1)
OD = "https://cdn.jsdelivr.net/fontsource/fonts/opendyslexic@5.3.0/latin-%s-%s.woff2"
OD_LICENSE = "https://cdn.jsdelivr.net/npm/@fontsource/opendyslexic@5.2.5/LICENSE"
# PDF.js, for reading PDFs (Apache License 2.0)
PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/"
PDFJS_FILES = {"pdf-min.mjs": "build/pdf.min.mjs", "pdf-worker.mjs": "build/pdf.worker.min.mjs"}
PDFJS_LICENSE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/LICENSE"
# Open English WordNet, for looking up words offline (CC BY 4.0, based on Princeton WordNet)
OEWN = "https://github.com/globalwordnet/english-wordnet/releases/download/2025-edition/english-wordnet-2025.xml.gz"
OEWN_NOTICE = """Open English WordNet 2025 (https://github.com/globalwordnet/english-wordnet), used for
the reader's offline dictionary (dict-en.gz). Copyright the Open English WordNet team,
licensed under the Creative Commons Attribution 4.0 International License
(https://creativecommons.org/licenses/by/4.0/). It is derived from Princeton WordNet:

WordNet Release 3.0 This software and database is being provided to you, the LICENSEE, by
Princeton University under the following license. By obtaining, using and/or copying this
software and database, you agree that you have read, understood, and will comply with these
terms and conditions.: Permission to use, copy, modify and distribute this software and
database and its documentation for any purpose and without fee or royalty is hereby granted,
provided that you agree to comply with the following copyright notice and statements,
including the disclaimer, and that the same appear on ALL copies of the software, database
and documentation, including modifications that you make for internal use or for
distribution. WordNet 3.0 Copyright 2006 by Princeton University. All rights reserved. THIS
SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON UNIVERSITY MAKES NO REPRESENTATIONS
OR WARRANTIES, EXPRESS OR IMPLIED. BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT- ABILITY OR FITNESS FOR ANY
PARTICULAR PURPOSE OR THAT THE USE OF THE LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL
NOT INFRINGE ANY THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR OTHER RIGHTS. The name of
Princeton University or Princeton may not be used in advertising or publicity pertaining to
distribution of the software and/or database. Title to copyright in this software, database
and any associated documentation shall at all times remain with Princeton University and
LICENSEE agrees to preserve same.
"""
# keep the alphabets the app is likely to meet; skips e.g. Vietnamese-only and symbol subsets
KEEP = {"latin", "latin-ext", "cyrillic", "cyrillic-ext", "greek", "greek-ext", "vietnamese"}
# a current browser's user agent, so Google serves woff2
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def localise(css, out):
    """Keep wanted subsets, download each font file once and point the CSS at /fonts/."""
    blocks = re.findall(r"(/\*\s*([\w-]+)\s*\*/\s*)?(@font-face\s*\{[^}]*\})", css)
    kept = []
    for _, subset, block in blocks:
        if subset and subset not in KEEP:
            continue
        m = re.search(r"url\((https://fonts\.gstatic\.com/[^)]+)\)", block)
        if not m:
            continue
        url = m.group(1)
        name = hashlib.sha1(url.encode()).hexdigest()[:16] + ".woff2"
        path = os.path.join(out, name)
        if not os.path.exists(path):
            data = get(url)
            if data[:4] != b"wOF2":
                raise SystemExit("not a woff2 file: " + url)
            with open(path, "wb") as f:
                f.write(data)
        kept.append(block.replace(url, "/fonts/" + name))
    if not kept:
        raise SystemExit("no @font-face rules found")
    return "\n".join(kept) + "\n"


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for name, url in (("ui.css", UI), ("reader.css", READER)):
        css = localise(get(url).decode("utf-8"), out)
        with open(os.path.join(out, name), "w", encoding="utf-8") as f:
            f.write(css)
    # OpenDyslexic, added to the reader's fonts
    faces = []
    for w in ("400", "700"):
        for st in ("normal", "italic"):
            name = "od-%s-%s.woff2" % (w, st)
            data = get(OD % (w, st))
            if data[:4] != b"wOF2":
                raise SystemExit("not a woff2 file: " + OD % (w, st))
            with open(os.path.join(out, name), "wb") as f:
                f.write(data)
            faces.append("@font-face{font-family:'OpenDyslexic';font-style:%s;font-weight:%s;font-display:swap;src:url(/fonts/%s) format('woff2')}" % (st, w, name))
    with open(os.path.join(out, "reader.css"), "a", encoding="utf-8") as f:
        f.write("\n".join(faces) + "\n")
    # PDF.js: optional, the app falls back to loading it from the web
    extra = []
    try:
        for name, path in PDFJS_FILES.items():
            data = get(PDFJS + path)
            if b"pdfjs" not in data[:200000].lower() and b"pdf.js" not in data[:200000].lower():
                raise ValueError("unexpected content for " + path)
            with open(os.path.join(out, name), "wb") as f:
                f.write(data)
        extra.append("=" * 72 + "\nPDF.js (pdf-min.mjs, pdf-worker.mjs) - Apache License 2.0\n" + "=" * 72 + "\n\n" + get(PDFJS_LICENSE).decode("utf-8").strip() + "\n")
    except Exception as e:  # noqa: BLE001
        print("warning: PDF.js not bundled (%s); PDFs will load it from the web" % e)
    # the offline dictionary: optional, Define then looks words up on Wiktionary
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import build_dictionary, tempfile
        with tempfile.TemporaryDirectory() as tmp:
            src = os.path.join(tmp, "oewn.xml.gz")
            with open(src, "wb") as f:
                f.write(get(OEWN))
            data = build_dictionary.build(src)
        if len(data["w"]) < 50000:
            raise ValueError("only %d words" % len(data["w"]))
        import gzip, json
        with open(os.path.join(out, "dict-en.gz"), "wb") as f:
            f.write(gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
        extra.append("=" * 72 + "\nOpen English WordNet (dict-en.gz) - CC BY 4.0\n" + "=" * 72 + "\n\n" + OEWN_NOTICE)
    except Exception as e:  # noqa: BLE001
        print("warning: offline dictionary not made (%s); Define will use Wiktionary" % e)
    try:
        od = get(OD_LICENSE).decode("utf-8").strip()
    except Exception:  # noqa: BLE001
        od = "OpenDyslexic by Abbie Gonzalez, licensed under the SIL Open Font License 1.1 (https://openfontlicense.org)."
    extra.insert(0, "=" * 72 + "\nOpenDyslexic\n" + "=" * 72 + "\n\n" + od + "\n")
    # the server's own building blocks (for CBR and CB7 comics), so their licences ship with the apps too
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for name, lic in (("rardecode (RAR comics)", "nwaples/rardecode/v2"), ("xz (7-Zip comics)", "ulikunitz/xz")):
        try:
            with open(os.path.join(root, "windows", "vendor", "github.com", lic, "LICENSE"), encoding="utf-8") as f:
                extra.append("=" * 72 + "\n" + name + "\n" + "=" * 72 + "\n\n" + f.read().strip() + "\n")
        except OSError:
            pass
    parts = []
    for fam, folder in LICENSES.items():
        txt = get("https://raw.githubusercontent.com/google/fonts/main/ofl/%s/OFL.txt" % folder).decode("utf-8")
        parts.append("=" * 72 + "\n" + fam + "\n" + "=" * 72 + "\n\n" + txt.strip() + "\n")
    with open(os.path.join(out, "LICENSES.txt"), "w", encoding="utf-8") as f:
        f.write("Fonts and files bundled with Storytime. The fonts are licensed under the SIL Open Font License 1.1; PDF.js and the dictionary under the licences given with them.\n\n" + "\n\n".join(parts + extra))
    n = len([x for x in os.listdir(out) if x.endswith(".woff2")])
    size = sum(os.path.getsize(os.path.join(out, x)) for x in os.listdir(out))
    print("fonts: %d files, %.1f MB in %s" % (n, size / 1e6, out))


if __name__ == "__main__":
    main()
