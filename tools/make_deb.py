#!/usr/bin/env python3
"""Make a .deb of Storytime: the server (with the page inside it), a launcher, the app menu entry and the
icon. For Debian, Ubuntu and Chromebooks (Linux on ChromeOS is Debian): it opens in your browser, as the
small AppImage does, and keeps its library in ~/.local/share/storytime like every Linux version.

usage: make_deb.py SERVER ARCH VERSION OUT.deb
  SERVER   the server built for that machine (windows/, GOOS=linux GOARCH=ARCH)
  ARCH     amd64 or arm64 (most Chromebooks with an ARM chip)

Pure Python (no dpkg needed): a .deb is an `ar` archive of debian-binary, control.tar.gz and data.tar.gz.
"""
import gzip
import io
import os
import sys
import tarfile
import time
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

DESKTOP = """[Desktop Entry]
Type=Application
Name=Storytime
GenericName=Book catalog
Comment=Catalog, reading tracker and e-reader for every book you own, read, lend or want
Exec=storytime %U
Icon=storytime
Terminal=false
Categories=Office;Education;
Keywords=books;library;reading;ebook;epub;comics;audiobooks;
StartupWMClass=Storytime
"""

LAUNCHER = """#!/bin/sh
# Storytime: starts its small local server and opens your library in your browser
STORYTIME_SHELL=browser STORYTIME_PACKAGE=deb exec /usr/lib/storytime/storytime-server "$@"
"""


def tgz(entries, mtime):
    """entries: (path, data bytes, mode) and (path, None, mode) for folders; a .tar.gz with root-owned files."""
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.GNU_FORMAT) as t:
        for path, data, mode in entries:
            ti = tarfile.TarInfo("./" + path if path else ".")
            ti.mtime, ti.uid, ti.gid, ti.uname, ti.gname, ti.mode = mtime, 0, 0, "root", "root", mode
            if data is None:
                ti.type = tarfile.DIRTYPE
                t.addfile(ti)
            else:
                ti.size = len(data)
                t.addfile(ti, io.BytesIO(data))
    out = io.BytesIO()
    with gzip.GzipFile(fileobj=out, mode="wb", mtime=mtime) as g:
        g.write(raw.getvalue())
    return out.getvalue()


def ar(members, mtime):
    out = [b"!<arch>\n"]
    for name, data in members:
        head = b"%-16s%-12d%-6d%-6d%-8s%-10d`\n" % (name.encode(), mtime, 0, 0, b"100644", len(data))
        out += [head, data, b"\n" if len(data) % 2 else b""]
    return b"".join(out)


def main(server, arch, version, dest):
    mtime = int(os.environ.get("SOURCE_DATE_EPOCH") or time.time())
    with open(server, "rb") as f:
        srv = f.read()
    with open(os.path.join(ROOT, "web", "icon.png"), "rb") as f:
        icon = f.read()
    with open(os.path.join(ROOT, "LICENSE"), "rb") as f:
        lic = f.read()
    # the libraries built into the server, with their licences
    for name, path in (("rardecode", "nwaples/rardecode/v2"), ("xz", "ulikunitz/xz")):
        with open(os.path.join(ROOT, "windows", "vendor", "github.com", path, "LICENSE"), "rb") as f:
            lic += b"\n\n" + name.encode() + b" (built into storytime-server):\n\n" + f.read()
    folders = ["", "usr", "usr/bin", "usr/lib", "usr/lib/storytime", "usr/share", "usr/share/applications",
               "usr/share/icons", "usr/share/icons/hicolor", "usr/share/icons/hicolor/256x256",
               "usr/share/icons/hicolor/256x256/apps", "usr/share/doc", "usr/share/doc/storytime"]
    files = [("usr/lib/storytime/storytime-server", srv, 0o755),
             ("usr/bin/storytime", LAUNCHER.encode(), 0o755),
             ("usr/share/applications/storytime.desktop", DESKTOP.encode(), 0o644),
             ("usr/share/icons/hicolor/256x256/apps/storytime.png", icon, 0o644),
             ("usr/share/doc/storytime/copyright", lic, 0o644)]
    data = tgz([(d, None, 0o755) for d in folders] + files, mtime)
    size_kb = (sum(len(d) for _, d, _ in files) + 1023) // 1024
    control = ("Package: storytime\nVersion: %s\nArchitecture: %s\nMaintainer: mechplaysgames <mechplaysgames@users.noreply.github.com>\n"
               "Installed-Size: %d\nSection: utils\nPriority: optional\nHomepage: https://mechplaysgames.github.io/Storytime/\n"
               "Description: Catalog, track and read your books\n"
               " Storytime is a book catalog, reading tracker and e-reader for every book you own,\n"
               " read, lend or want, with comics and audiobooks too. It opens in your browser and\n"
               " keeps your library on this computer.\n") % (version, arch, size_kb)
    postinst = "#!/bin/sh\nset -e\ncommand -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true\n"
    # after removing it too, so the app menu forgets it
    postrm = "#!/bin/sh\nset -e\ncommand -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true\n"
    ctrl = tgz([("", None, 0o755), ("control", control.encode(), 0o644), ("postinst", postinst.encode(), 0o755),
                ("postrm", postrm.encode(), 0o755)], mtime)
    with open(dest, "wb") as f:
        f.write(ar([("debian-binary", b"2.0\n"), ("control.tar.gz", ctrl), ("data.tar.gz", data)], mtime))
    print("%s (%d KB)" % (dest, os.path.getsize(dest) // 1024))


if __name__ == "__main__":
    if len(sys.argv) != 5 or sys.argv[2] not in ("amd64", "arm64"):
        sys.exit(__doc__)
    main(*sys.argv[1:])
