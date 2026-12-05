#!/usr/bin/env python3
"""Assemble Storytime.app from a built Mac binary.

usage: make_macapp.py BINARY ICON_PNG VERSION OUT_DIR

Writes OUT_DIR/Storytime.app with Info.plist and an .icns icon made from ICON_PNG.
Signing and packaging (codesign, hdiutil) happen afterwards on a Mac; see
.github/workflows/release.yml.
"""
import io, os, plistlib, shutil, struct, sys
from PIL import Image
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

# icns entries that hold PNG data: (type, pixel size)
ICNS_TYPES = [(b"icp4", 16), (b"icp5", 32), (b"ic11", 32), (b"icp6", 64), (b"ic12", 64),
              (b"ic07", 128), (b"ic13", 256), (b"ic08", 256), (b"ic14", 512), (b"ic09", 512)]


def icns(src):
    img = Image.open(src).convert("RGBA")
    parts = []
    for kind, size in ICNS_TYPES:
        if size > img.width * 2:  # don't blow the icon up more than 2x
            continue
        buf = io.BytesIO()
        img.resize((size, size), Image.LANCZOS).save(buf, "PNG")
        data = buf.getvalue()
        parts.append(kind + struct.pack(">I", len(data) + 8) + data)
    body = b"".join(parts)
    return b"icns" + struct.pack(">I", len(body) + 8) + body


def main():
    binary, icon, version, out = sys.argv[1:5]
    app = os.path.join(out, "Storytime.app")
    shutil.rmtree(app, ignore_errors=True)
    macos = os.path.join(app, "Contents", "MacOS")
    res = os.path.join(app, "Contents", "Resources")
    os.makedirs(macos)
    os.makedirs(res)
    shutil.copyfile(binary, os.path.join(macos, "Storytime"))
    os.chmod(os.path.join(macos, "Storytime"), 0o755)
    with open(os.path.join(res, "Storytime.icns"), "wb") as f:
        f.write(icns(icon))
    info = {
        "CFBundleName": "Storytime",
        "CFBundleDisplayName": "Storytime",
        "CFBundleIdentifier": "io.github.mechplaysgames.storytime",
        "CFBundleExecutable": "Storytime",
        "CFBundleIconFile": "Storytime",
        "CFBundlePackageType": "APPL",
        "CFBundleShortVersionString": version,
        "CFBundleVersion": version,
        "CFBundleInfoDictionaryVersion": "6.0",
        "LSMinimumSystemVersion": "11.0",
        # the app is a small background server that opens a browser window; it has
        # no windows of its own, so it stays out of the Dock and quits when idle
        "LSUIElement": True,
        "NSHumanReadableCopyright": "Copyright (c) 2026 mechplaysgames. MIT License.",
    }
    with open(os.path.join(app, "Contents", "Info.plist"), "wb") as f:
        plistlib.dump(info, f)
    with open(os.path.join(app, "Contents", "PkgInfo"), "w") as f:
        f.write("APPL????")
    print("built", app)


if __name__ == "__main__":
    main()
