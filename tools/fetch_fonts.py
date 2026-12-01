#!/usr/bin/env python3
"""Download the app's fonts so the desktop apps don't need Google Fonts at run time.

usage: fetch_fonts.py OUT_DIR

Writes OUT_DIR/ui.css, OUT_DIR/reader.css, the .woff2 files they use and
OUT_DIR/LICENSES.txt (every font here is under the SIL Open Font License 1.1).
Needs network access; build.sh carries on without it and the apps then load
the fonts from Google as before.
"""
import hashlib, os, re, sys, urllib.request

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
    parts = []
    for fam, folder in LICENSES.items():
        txt = get("https://raw.githubusercontent.com/google/fonts/main/ofl/%s/OFL.txt" % folder).decode("utf-8")
        parts.append("=" * 72 + "\n" + fam + "\n" + "=" * 72 + "\n\n" + txt.strip() + "\n")
    with open(os.path.join(out, "LICENSES.txt"), "w", encoding="utf-8") as f:
        f.write("Fonts bundled with Storytime. Each is licensed under the SIL Open Font License 1.1.\n\n" + "\n\n".join(parts))
    n = len([x for x in os.listdir(out) if x.endswith(".woff2")])
    size = sum(os.path.getsize(os.path.join(out, x)) for x in os.listdir(out))
    print("fonts: %d files, %.1f MB in %s" % (n, size / 1e6, out))


if __name__ == "__main__":
    main()
