#!/usr/bin/env python3
"""Storytime for Linux: a small local server for the library page.

It serves the page on 127.0.0.1 only, keeps your library in
~/.local/share/storytime (db.json + blobs/), fetches book details and
covers from the web on the page's behalf, and opens the page in an app
window of a Chromium-family browser (or your default browser).
It stops on its own a minute after the last library window closes.
"""
import json, os, sys, threading, time, uuid, re, shutil, subprocess, socket, urllib.request, urllib.error, ssl, secrets, zlib
from http.cookies import SimpleCookie
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs, urlencode

HERE = os.path.dirname(os.path.abspath(__file__))
_BASE = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
DATA = os.path.join(_BASE, "storytime")
_OLD = os.path.join(_BASE, "home-library")  # the app's original name: carry an existing library over once
if os.path.isdir(_OLD) and not os.path.exists(DATA):
    try:
        os.rename(_OLD, DATA)
    except OSError:
        pass
# the library itself (db.json + blobs/) can live in another folder, such as a Syncthing,
# Dropbox or Nextcloud folder shared between computers; DATA/library-folder holds its path.
# The token, port and daily backups always stay in DATA, on this computer.
LIBPTR = os.path.join(DATA, "library-folder")
LIB_MISSING = ""


def _lib_dir():
    global LIB_MISSING
    try:
        with open(LIBPTR, encoding="utf-8") as f:
            p = f.read().strip()
    except OSError:
        return DATA
    if p and os.path.isdir(p):
        return p
    LIB_MISSING = p  # e.g. a sync folder that isn't there right now: show the local library, and say so
    return DATA


LIB = _lib_dir()
BLOBS = os.path.join(LIB, "blobs")
DBFILE = os.path.join(LIB, "db.json")
UA = "Storytime/1.0 (personal book catalog)"
ID_RE = re.compile(r"^[\w-]{8,64}$")
FONT_RE = re.compile(r"^[\w-]{1,40}\.(woff2|css|txt|mjs|gz)$")
# book files (comics and PDFs included) can be large; they are written straight to disk
BLOB_MAX = 2048 * 1024 * 1024  # audiobooks can be big

os.makedirs(BLOBS, exist_ok=True)
os.chmod(DATA, 0o700)


def _token():
    """A private random token kept in the user's own data folder: only their browser gets the cookie that opens the library."""
    f = os.path.join(DATA, "token")
    try:
        t = open(f).read().strip()
        if len(t) >= 32:
            return t
    except OSError:
        pass
    t = secrets.token_hex(24)
    fd = os.open(f, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as fh:
        fh.write(t)
    return t


TOKEN = _token()
PORT_FILE = os.path.join(DATA, "port")
PORT = 47321 + zlib.crc32(DATA.encode()) % 1500  # each user gets their own port, remembered between runs
try:
    _p = int(open(PORT_FILE).read().strip())
    if 1024 < _p < 65536:
        PORT = _p
except (OSError, ValueError):
    pass
_envp = os.environ.get("STORYTIME_PORT") or os.environ.get("HOME_LIBRARY_PORT")
if _envp:
    PORT = int(_envp)


def cookie_name():
    return "st_%d" % PORT
lock = threading.Lock()
last_ping = time.time()


DB_SIG = None   # size and time of db.json when we last read or wrote it
EXT = 0         # goes up whenever db.json was changed by something else (another computer, via sync)


def _sig():
    try:
        st = os.stat(DBFILE)
        return (st.st_mtime_ns, st.st_size)
    except OSError:
        return None


def load_db():
    global DB_SIG
    DB_SIG = _sig()
    try:
        with open(DBFILE, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}
    except Exception:
        # keep a damaged file aside rather than losing it
        shutil.copy(DBFILE, DBFILE + ".damaged-%d" % int(time.time()))
        return {}


DB = load_db()


# One-click updates for the small AppImage ($APPIMAGE is its file): download the newest release's
# AppImage next to it, check it against the release's SHA256SUMS.txt, then swap it in. On restart the
# new copy starts without a window and takes over from this one; the open page reloads itself.
UPD = {"state": "", "error": "", "tag": "", "done": 0, "total": 0}
UPD_ASSET = "Storytime-x86_64.AppImage"
UPD_BASE = os.environ.get("STORYTIME_UPDATE_BASE") or "https://github.com/mechplaysgames/Storytime/releases/download/"  # tests use a local copy
TAG_RE = re.compile(r"^v\d{1,3}\.\d{1,3}\.\d{1,3}$")


def upd_can():
    p = os.environ.get("APPIMAGE", "")
    return bool(p) and not os.environ.get("FLATPAK_ID") and os.access(os.path.dirname(p) or ".", os.W_OK)


def upd_info():
    return dict(UPD, can=upd_can())


def _upd_run(tag):
    import hashlib
    base = UPD_BASE + tag + "/"
    try:
        sums = urllib.request.urlopen(urllib.request.Request(base + "SHA256SUMS.txt", headers={"User-Agent": "Storytime"}), timeout=30).read(1 << 16).decode()
        want = next((f[0].lower() for f in (l.split() for l in sums.splitlines()) if len(f) == 2 and f[1].lstrip("*") == UPD_ASSET and len(f[0]) == 64), "")
    except Exception:
        want = ""
    if not want:
        UPD.update(state="error", error="Couldn’t get the update’s checksum from GitHub.")
        return
    dst = os.environ["APPIMAGE"]
    tmp = os.path.join(os.path.dirname(dst), ".storytime-update.tmp")
    h = hashlib.sha256()
    try:
        with urllib.request.urlopen(urllib.request.Request(base + UPD_ASSET, headers={"User-Agent": "Storytime"}), timeout=60) as r, open(tmp, "wb") as f:
            UPD["total"] = int(r.headers.get("Content-Length") or 0)
            while True:
                chunk = r.read(256 << 10)
                if not chunk:
                    break
                f.write(chunk)
                h.update(chunk)
                UPD["done"] += len(chunk)
    except Exception:
        try:
            os.remove(tmp)
        except OSError:
            pass
        UPD.update(state="error", error="The download stopped. Try again.")
        return
    if h.hexdigest() != want:
        os.remove(tmp)
        UPD.update(state="error", error="The download didn’t match its checksum, so it wasn’t used.")
        return
    os.chmod(tmp, 0o755)
    try:
        os.replace(tmp, dst)
    except OSError:
        UPD.update(state="error", error="Couldn’t replace the Storytime file.")
        return
    UPD["state"] = "ready"


def upd_post(req):
    if req.get("mode") == "restart":
        if UPD["state"] != "ready":
            return 400, {"error": "not ready"}
        subprocess.Popen([os.environ["APPIMAGE"], "--no-window"], start_new_session=True,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return 200, {}
    if not upd_can():
        return 400, {"error": "This copy of Storytime can’t update itself."}
    tag = str(req.get("tag") or "")
    if not TAG_RE.match(tag):
        return 400, {"error": "bad version"}
    if UPD["state"] != "downloading":
        UPD.update(state="downloading", error="", tag=tag, done=0, total=0)
        threading.Thread(target=_upd_run, args=(tag,), daemon=True).start()
    return 200, upd_info()


# Audiobookshelf, usually on the home network over plain http: the page can't reach it itself, so the
# request goes from here, with the API key the user typed (it isn't stored). Only the few reads the import needs.
ABS_PATH = re.compile(r"^/api/(libraries|me|libraries/[\w-]{1,80}/items\?[\w=&.%-]{0,200}|items/[\w-]{1,80}/cover)$")


def abs_get(server, key, path):
    server = str(server or "").strip().rstrip("/")
    u = urlparse(server)
    if u.scheme not in ("http", "https") or not u.netloc or not key or not ABS_PATH.match(str(path or "")):
        return 400, b'{"error":"bad request"}', "application/json"
    req = urllib.request.Request(server + path, headers={"Authorization": "Bearer " + str(key).strip(), "User-Agent": "Storytime"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.status, r.read(64 << 20), r.headers.get("Content-Type") or "application/octet-stream"
    except urllib.error.HTTPError as e:
        return e.code, e.read(1 << 16), e.headers.get("Content-Type") or "text/plain"
    except Exception:
        return 502, b'{"error":"unreachable"}', "application/json"


# Daily backups go to DATA/daily-backups, or to a folder the user chose (a USB drive, a cloud
# folder); DATA/backup-folder holds its path. If that folder isn't there (drive unplugged), they go
# to the usual place instead.
BACKUP_PTR = os.path.join(DATA, "backup-folder")


def chosen_backup_dir():
    try:
        with open(BACKUP_PTR, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


def backup_dir():
    p = chosen_backup_dir()
    return p if p and os.path.isdir(p) else os.path.join(DATA, "daily-backups")


def backup_info():
    p = chosen_backup_dir()
    return {"path": backup_dir(), "default": os.path.join(DATA, "daily-backups"), "isDefault": not p,
            "missing": p if p and backup_dir() != p else ""}


def set_backups(req):
    """POST /api/backups {path} uses that folder from now on (and saves today's copy there); {mode: "default"} goes back."""
    if req.get("mode") == "default":
        try:
            os.remove(BACKUP_PTR)
        except OSError:
            pass
        return 200, backup_info()
    path = os.path.expanduser(str(req.get("path") or "").strip())
    if not path or not os.path.isabs(path):
        return 400, {"error": "Type the full path of a folder."}
    path = os.path.normpath(path)
    if not os.path.isdir(path):
        return 400, {"error": "That folder doesn’t exist. Create it first, or plug in the drive."}
    test = os.path.join(path, ".storytime-write-test")
    try:
        with open(test, "w") as f:
            f.write("ok")
        os.remove(test)
    except OSError:
        return 400, {"error": "Storytime can’t save in that folder."}
    with open(BACKUP_PTR, "w", encoding="utf-8") as f:
        f.write(path)
    with open(os.path.join(path, "db-%s.json" % time.strftime("%Y-%m-%d")), "w", encoding="utf-8") as f:
        json.dump(DB, f, ensure_ascii=False)
    return 200, backup_info()


# ---- the inbox folder: files dropped into it are added by the page, then moved aside ----
INBOX_PTR = os.path.join(DATA, "inbox-folder")
INBOX_DONE = "Added to Storytime"
INBOX_EXT = (".epub", ".txt", ".cbz", ".pdf", ".mp3", ".m4b", ".m4a")
inbox_lock = threading.Lock()


def downloads_dir():
    """The Downloads folder, as the desktop names it (it may be translated, or moved)."""
    home = os.path.expanduser("~")
    try:
        with open(os.path.join(home, ".config", "user-dirs.dirs"), encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line.startswith("XDG_DOWNLOAD_DIR="):
                    v = line.split("=", 1)[1].strip('"').replace("$HOME", home, 1)
                    if os.path.isabs(v):
                        return v
    except OSError:
        pass
    return os.path.join(home, "Downloads")


def inbox_default():
    return os.path.join(downloads_dir(), "Storytime Inbox")


def inbox_chosen():
    try:
        with open(INBOX_PTR, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


def inbox_files(d):
    """Files ready to add: known kinds, not hidden, and not still being copied."""
    out = []
    try:
        names = sorted(os.listdir(d))
    except OSError:
        return out
    for n in names:
        fp = os.path.join(d, n)
        if n.startswith(".") or not n.lower().endswith(INBOX_EXT) or not os.path.isfile(fp):
            continue
        try:
            st = os.stat(fp)
        except OSError:
            continue  # moved or deleted while we looked
        if st.st_size == 0 or time.time() - st.st_mtime < 3:
            continue
        out.append({"name": n, "size": st.st_size})
        if len(out) >= 200:
            break
    return out


def inbox_info():
    p = inbox_chosen()
    info = {"on": bool(p), "path": p, "default": inbox_default(), "missing": "", "files": []}
    if p and not os.path.isdir(p):
        info["missing"] = p
    elif p:
        info["files"] = inbox_files(p)
    return info


def inbox_set(req):
    mode = req.get("mode")
    if mode == "off":
        try:
            os.remove(INBOX_PTR)
        except OSError:
            pass
        return 200, inbox_info()
    path = str(req.get("path") or "").strip()
    if mode == "on":
        path = inbox_default()
        try:
            os.makedirs(path, exist_ok=True)
        except OSError:
            return 400, {"error": "Storytime couldn’t make the folder %s." % path}
    path = os.path.expanduser(path)
    if not path or not os.path.isabs(path):
        return 400, {"error": "Type the full path of a folder."}
    path = os.path.normpath(path)
    if not os.path.isdir(path):
        return 400, {"error": "That folder doesn’t exist. Create it first, or plug in the drive."}
    test = os.path.join(path, ".storytime-write-test")
    try:
        with open(test, "w") as f:
            f.write("ok")
        os.remove(test)
    except OSError:
        return 400, {"error": "Storytime can’t save in that folder."}
    with open(INBOX_PTR, "w", encoding="utf-8") as f:
        f.write(path)
    return 200, inbox_info()


def inbox_path(name):
    """A file in the inbox, by its plain name only."""
    d = inbox_chosen()
    if not d or not name or name != os.path.basename(name) or name.startswith(".") or not name.lower().endswith(INBOX_EXT):
        return ""
    return os.path.join(d, name)


def inbox_mark_done(name):
    fp = inbox_path(name)
    if not fp:
        return 400, {"error": "not in the inbox"}
    if not os.path.exists(fp):
        return 200, {}
    dest = os.path.join(os.path.dirname(fp), INBOX_DONE)
    try:
        os.makedirs(dest, exist_ok=True)
    except OSError as e:
        return 500, {"error": str(e)}
    base, ext = os.path.splitext(name)
    target, i = os.path.join(dest, name), 2
    while os.path.exists(target):
        target = os.path.join(dest, "%s (%d)%s" % (base, i, ext))
        i += 1
    try:
        os.rename(fp, target)
    except OSError as e:
        return 500, {"error": str(e)}
    return 200, {}


# ---- live changes: every open page (a phone, another window) asks every few seconds what changed since it
# last looked, and gets just those entries, as its profile sees them ----
REV = 0          # goes up with every saved change
RESET_REV = 0    # the last change that wasn't a plain edit (another computer's copy, a restore, profiles…): pages reload it all
CHANGES = []     # (rev, entry, page) for the latest edits, oldest first
CHANGES_MAX = 3000
_EDITS = None    # while an edit from a page is being saved: [(entry, page)]


def view_key(path):
    # a profile's own copy of an entry (pf/<who>/books/x) is the same entry (books/x) to that person's pages
    if path.startswith("pf/"):
        parts = path.split("/", 2)
        return parts[2] if len(parts) == 3 else path
    return path


def changed(reset=False):
    """Note a saved change for the pages that are open. Call with the lock held."""
    global REV, RESET_REV
    REV += 1
    if reset or _EDITS is None:
        RESET_REV = REV
    else:
        CHANGES.extend((REV, k, c) for k, c in _EDITS)
        del CHANGES[:-CHANGES_MAX]


def changes_since(since, page, who):
    """What a page that last saw `since` needs now. Call with the lock held."""
    if since >= REV:
        return {"rev": REV}
    oldest = CHANGES[0][0] if CHANGES else REV + 1
    if since < RESET_REV or since < oldest - 1:
        return {"rev": REV, "reset": True}
    keys = sorted({k for r, k, c in CHANGES if r > since and c != page})
    v = view(who) if keys else {}
    return {"rev": REV, "docs": {k: v.get(k) for k in keys}}


def save_db():
    changed()
    tmp = DBFILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(DB, f, ensure_ascii=False)
    os.replace(tmp, DBFILE)
    global DB_SIG
    DB_SIG = _sig()
    # one dated copy per day, last 7 kept, in the backup folder chosen under More → Library folder
    day = time.strftime("%Y-%m-%d")
    bdir = backup_dir()
    os.makedirs(bdir, exist_ok=True)
    dst = os.path.join(bdir, "db-%s.json" % day)
    if not os.path.exists(dst):
        shutil.copy(DBFILE, dst)
        # only Storytime's own copies: the folder may be one the user keeps other things in
        own = sorted(n for n in os.listdir(bdir) if n.startswith("db-") and n.endswith(".json"))
        for old in own[:-7]:
            try:
                os.remove(os.path.join(bdir, old))
            except OSError:
                pass


# When two computers change the shared library before the sync app has passed the changes on, the
# sync app keeps one db.json and saves the other as a conflict copy ("db.sync-conflict-….json" from
# Syncthing, "db (… conflicted copy …).json" from Dropbox or Nextcloud). Storytime merges those copies
# back in: "_sync" in db.json records when each entry was last changed, and the later change wins.
SYNC = "_sync"
CONFLICT_RE = re.compile(r"^db[ .(_-].*conflict.*\.json$", re.I)
_last_merge = 0.0


def stamp(path, deleted=False, t=None):
    """Note when this entry was changed (now, unless the change waited on a phone). Call with the lock held."""
    DB.setdefault(SYNC, {})[path] = [t or int(time.time() * 1000), 1 if deleted else 0]


def merge(ours, theirs):
    """Bring theirs into ours, entry by entry, keeping the later change. Returns how many entries changed."""
    so, st = ours.setdefault(SYNC, {}), theirs.get(SYNC) or {}
    if not isinstance(st, dict):
        st = {}
    changed = 0
    for path in (set(ours) | set(theirs) | set(so) | set(st)) - {SYNC}:
        ta = (so.get(path) or [0])[0]
        tb = (st.get(path) or [0])[0]
        if tb > ta:
            if path in theirs and not (st.get(path) or [0, 0])[1]:
                if ours.get(path) != theirs[path]:
                    ours[path] = theirs[path]
                    changed += 1
            elif path in ours:
                del ours[path]
                changed += 1
            so[path] = st[path]
        elif tb == 0 and ta == 0 and path in theirs and path not in ours:
            ours[path] = theirs[path]   # neither side says when: keep it rather than lose it
            changed += 1
    return changed


def merge_conflicts(force=False):
    """Merge any conflict copies of db.json in the library folder, then move them out of it. Call with the lock held."""
    global _last_merge, EXT
    if not force and time.time() - _last_merge < 5:
        return 0
    _last_merge = time.time()
    try:
        names = [n for n in os.listdir(LIB) if CONFLICT_RE.match(n)]
    except OSError:
        return 0
    total = 0
    for name in sorted(names):
        src = os.path.join(LIB, name)
        try:
            with open(src, encoding="utf-8") as f:
                theirs = json.load(f)
        except Exception:
            continue   # still being written, or not a library: leave it for next time
        if not isinstance(theirs, dict):
            continue
        total += merge(DB, theirs)
        keep = os.path.join(DATA, "sync-conflicts")
        os.makedirs(keep, exist_ok=True)
        try:
            shutil.move(src, os.path.join(keep, "%d-%s" % (int(time.time()), name)))
        except OSError:
            pass
        for old in sorted(os.listdir(keep))[:-20]:
            try:
                os.remove(os.path.join(keep, old))
            except OSError:
                pass
    if names:
        save_db()
        EXT += 1
    return total


def fresh():
    """If db.json was changed by something else since we last read it, read it again. Call with the lock held."""
    global DB, EXT
    s = _sig()
    if s is not None and s != DB_SIG:
        DB = load_db()
        EXT += 1
        changed(reset=True)
    merge_conflicts()


def lib_info():
    n = sum(1 for k in DB if k.startswith("books/"))
    return {"path": LIB, "default": DATA, "isDefault": LIB == DATA, "missing": LIB_MISSING, "books": n}


def switch_library(path):
    """Use the library in path from now on (path == DATA means the default)."""
    global LIB, BLOBS, DBFILE, DB, EXT, LIB_MISSING
    LIB = path
    BLOBS = os.path.join(LIB, "blobs")
    DBFILE = os.path.join(LIB, "db.json")
    os.makedirs(BLOBS, exist_ok=True)
    if path == DATA:
        try:
            os.remove(LIBPTR)
        except OSError:
            pass
    else:
        with open(LIBPTR, "w", encoding="utf-8") as f:
            f.write(path)
    LIB_MISSING = ""
    DB = load_db()
    EXT += 1
    changed(reset=True)


def set_library(req):
    """POST /api/library {path, mode}: mode "check" looks, "move" copies this library there, "use" opens the one there, "default" goes back."""
    mode = req.get("mode") or "check"
    if mode == "default":
        if LIB != DATA:
            switch_library(DATA)
        return 200, lib_info()
    path = os.path.abspath(os.path.expanduser(str(req.get("path") or "").strip()))
    if not str(req.get("path") or "").strip():
        return 400, {"error": "Type the folder's path."}
    if os.path.exists(path) and not os.path.isdir(path):
        return 400, {"error": "That's a file, not a folder."}
    if not os.path.isdir(os.path.dirname(path)) and not os.path.isdir(path):
        return 400, {"error": "That folder doesn't exist."}
    existing = os.path.isfile(os.path.join(path, "db.json"))
    count = 0
    if existing:
        try:
            with open(os.path.join(path, "db.json"), encoding="utf-8") as f:
                count = sum(1 for k in json.load(f) if k.startswith("books/"))
        except Exception:
            count = -1
    if mode == "check":
        return 200, {"path": path, "existing": existing, "books": count, "same": path == LIB}
    if path == LIB:
        return 200, lib_info()
    try:
        os.makedirs(os.path.join(path, "blobs"), exist_ok=True)
        probe = os.path.join(path, ".storytime-write-test")
        with open(probe, "w") as f:
            f.write("ok")
        os.remove(probe)
    except OSError:
        return 400, {"error": "Storytime can't save files in that folder."}
    if mode == "move":
        if existing:
            return 409, {"error": "exists", "books": count}
        # copy, don't move: the old folder keeps its copy until you delete it yourself
        save_db()
        shutil.copy2(DBFILE, os.path.join(path, "db.json"))
        for name in os.listdir(BLOBS):
            dst = os.path.join(path, "blobs", name)
            if not os.path.exists(dst):
                shutil.copy2(os.path.join(BLOBS, name), dst)
    elif mode != "use":
        return 400, {"error": "Unknown choice."}
    switch_library(path)
    return 200, lib_info()


FETCH_MAX = 200 * 1024 * 1024  # ebooks from catalogs can be big (comics, illustrated books)


def web_get(url, binary):
    """GET a web page or file for the page. http:// too, for catalogs on the home network (Calibre and
    the like); a link with name:password@ signs in to such a catalog."""
    if not url.startswith(("https://", "http://")):
        return 400, b"only http and https", "text/plain"
    headers = {"User-Agent": UA, "Accept": "*/*"}
    u = urlparse(url)
    if u.username is not None:
        from urllib.parse import unquote
        import base64
        cred = "%s:%s" % (unquote(u.username), unquote(u.password or ""))
        headers["Authorization"] = "Basic " + base64.b64encode(cred.encode()).decode()
        url = u._replace(netloc=u.netloc.rsplit("@", 1)[1]).geturl()
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=25, context=ssl.create_default_context()) as r:
            body = r.read(FETCH_MAX + 1)
            if len(body) > FETCH_MAX:
                return 413, b"too big", "text/plain"
            return r.status, body, r.headers.get("Content-Type", "application/octet-stream")
    except urllib.error.HTTPError as e:
        return e.code, b"", "text/plain"
    except Exception as e:
        return 502, str(e).encode(), "text/plain"


# ---- comic databases: Comic Vine and Metron, with your own free key or account ----
# The key and password stay in this file on this computer; the page asks through here and never sees them.
# Neither site lets a web page ask it directly (Comic Vine sends no CORS headers), so this is also the way through.
COMICDB_FILE = os.path.join(DATA, "comicdb.json")
COMICDB = {"cv": "", "mu": "", "mp": ""}
CV_BASE = os.environ.get("STORYTIME_CV_BASE") or "https://comicvine.gamespot.com/api/"
METRON_BASE = os.environ.get("STORYTIME_METRON_BASE") or "https://metron.cloud/api/"
COMICDB_CACHE = {}   # url -> (time, status, body): the same question within an hour isn't asked again
CV_PATH = re.compile(r"^(search|volumes|issues|issue/4000-\d+|volume/4050-\d+)/$")
METRON_PATH = re.compile(r"^(issue|series)/(\d+/)?$")
try:
    with open(COMICDB_FILE, encoding="utf-8") as _f:
        COMICDB.update({k: str(v) for k, v in json.load(_f).items() if k in COMICDB})
except (OSError, ValueError):
    pass


def comicdb_info():
    return {"cv": bool(COMICDB["cv"]), "metron": bool(COMICDB["mu"] and COMICDB["mp"]), "metronUser": COMICDB["mu"]}


def comicdb_set(req):
    if "cv" in req:
        k = str(req.get("cv") or "").strip()
        if k and not re.match(r"^[A-Za-z0-9]{20,64}$", k):
            return 400, {"error": "That doesn't look like a Comic Vine API key. Copy it from comicvine.gamespot.com/api."}
        COMICDB["cv"] = k
    if "metronUser" in req:
        COMICDB["mu"] = str(req.get("metronUser") or "").strip()[:150]
        if not COMICDB["mu"]:
            COMICDB["mp"] = ""
    if req.get("metronPass"):
        COMICDB["mp"] = str(req["metronPass"])[:200]
    tmp = COMICDB_FILE + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(COMICDB, f)
    os.replace(tmp, COMICDB_FILE)
    COMICDB_CACHE.clear()
    return 200, comicdb_info()


def comicdb_get(q):
    """One question to Comic Vine or Metron, with the saved key or account added here."""
    src, path = (q.get("src") or [""])[0], (q.get("path") or [""])[0]
    rest = [(k, v[0]) for k, v in q.items() if k not in ("src", "path", "api_key", "format") and v]
    headers = {"User-Agent": UA, "Accept": "application/json"}
    if src == "cv":
        if not COMICDB["cv"]:
            return 409, b'{"error":"nokey"}'
        if not CV_PATH.match(path):
            return 400, b"{}"
        url = CV_BASE + path + "?" + urlencode(rest + [("format", "json")])
        full = url + "&api_key=" + COMICDB["cv"]
    elif src == "metron":
        if not (COMICDB["mu"] and COMICDB["mp"]):
            return 409, b'{"error":"nokey"}'
        if not METRON_PATH.match(path):
            return 400, b"{}"
        url = full = METRON_BASE + path + ("?" + urlencode(rest) if rest else "")
        import base64
        headers["Authorization"] = "Basic " + base64.b64encode(("%s:%s" % (COMICDB["mu"], COMICDB["mp"])).encode()).decode()
    else:
        return 400, b"{}"
    hit = COMICDB_CACHE.get(url)
    if hit and time.time() - hit[0] < 3600:
        return hit[1], hit[2]
    try:
        with urllib.request.urlopen(urllib.request.Request(full, headers=headers), timeout=25, context=ssl.create_default_context()) as r:
            code, body = r.status, r.read(4 * 1024 * 1024)
    except urllib.error.HTTPError as e:
        code, body = e.code, json.dumps({"error": "http", "status": e.code}).encode()
    except Exception:
        return 502, b'{"error":"unreachable"}'
    if code == 200:
        if len(COMICDB_CACHE) > 300:
            COMICDB_CACHE.clear()
        COMICDB_CACHE[url] = (time.time(), code, body)
    return code, body


# ---- people: one library, a profile for each person who reads from it ----
# The catalog (titles, covers, files) is shared. What a person does with a book (whether they've read
# it, their place, rating, highlights, notes) is theirs. The first person ("main") keeps theirs in the
# book entries themselves, as every library did before profiles; everyone else's is kept beside them,
# at pf/<person>/books/<id> and pf/<person>/meta/<name>, and laid over the shared entry when they look.
# A kids' profile sees only the books marked for kids and can't change the catalog.
# Profiles (names, PINs) live in the library (people/<id>) so they follow it to another computer;
# a PIN is stored only as a salted hash and never sent to the page.
PERSONAL = ("status", "rating", "started", "finished", "progress", "log", "reads", "sessions", "pos", "apos",
            "adev", "bm", "hl", "thoughts", "queue", "dnfWhy", "mode")
HOUSE_STATUS = ("wishlist", "interested", "lent")   # what the household has, not what someone has read
PERSONAL_META = ("reader", "look", "goals", "top5", "recs")
SHARED_META_FALLBACK = ("reader", "look")            # a new person starts with the library's look
KID_HIDDEN = ("covers/", "popular/", "meta/opds")
PID_RE = re.compile(r"^[a-z0-9]{6,24}$")
SESS_FILE = os.path.join(DATA, "sessions.json")
SESS = {}
PIN_FAILS = {}   # person -> [failures, locked until]
try:
    with open(SESS_FILE, encoding="utf-8") as _f:
        SESS.update({k: v for k, v in json.load(_f).items() if isinstance(v, dict)})
except (OSError, ValueError):
    pass
sess_lock = threading.Lock()


def save_sess():
    tmp = SESS_FILE + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(SESS, f)
    os.replace(tmp, SESS_FILE)


def people():
    """Everyone with a profile, main first. Call with the lock held."""
    out = []
    for k, v in DB.items():
        if k.startswith("people/") and isinstance(v, dict):
            pid = k[7:]
            if pid == "main" or PID_RE.match(pid):
                out.append((pid, v))
    if out and not any(p == "main" for p, _ in out):
        out.append(("main", {}))
    out.sort(key=lambda x: (x[0] != "main", x[1].get("order") or 0, str(x[1].get("name") or "")))
    return out


def people_on():
    return any(k.startswith("people/") and k != "people/main" for k in DB)


def person(pid):
    if pid == "main":
        return DB.get("people/main") or {}
    v = DB.get("people/" + pid)
    return v if isinstance(v, dict) else None


def public_people():
    return [{"id": p, "name": str(v.get("name") or ""), "emoji": str(v.get("emoji") or ""), "kid": bool(v.get("kid")) and p != "main",
             "pin": bool(v.get("pin"))} for p, v in people()]


def pin_hash(pin, salt=None, n=120000):
    import hashlib
    salt = salt or secrets.token_hex(16)
    return {"s": salt, "n": n, "h": hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), n).hex()}


def pin_ok(rec, pin):
    if not isinstance(rec, dict) or not rec.get("s") or not rec.get("h"):
        return False
    try:
        h = pin_hash(pin, rec["s"], int(rec.get("n") or 120000))["h"]
    except (ValueError, TypeError):
        return False
    return secrets.compare_digest(h, rec["h"])


def sess_new(pid):
    tok = secrets.token_urlsafe(32)
    with sess_lock:
        SESS[tok] = {"p": pid, "t": int(time.time())}
        if len(SESS) > 500:
            for k in sorted(SESS, key=lambda k: SESS[k].get("t") or 0)[:len(SESS) - 500]:
                del SESS[k]
        save_sess()
    return tok


def sess_drop(tok=None, pid=None):
    with sess_lock:
        for k in [k for k, v in SESS.items() if k == tok or (pid and v.get("p") == pid)]:
            del SESS[k]
        save_sess()


def is_kid(pid):
    v = person(pid)
    return pid != "main" and bool(v and v.get("kid"))


def kid_ids():
    return {k[6:] for k, v in DB.items() if k.startswith("books/") and isinstance(v, dict) and v.get("kids")}


def kid_blobs():
    """The stored files (covers, ebooks) the books marked for kids use."""
    out = set()

    def walk(v):
        if isinstance(v, str):
            if ID_RE.match(v):
                out.add(v)
            elif v.startswith("/_blob/") and ID_RE.match(v[7:]):
                out.add(v[7:])
        elif isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
    for i in kid_ids():
        walk(DB.get("books/" + i))
    return out


def view(pid):
    """The library as this person sees it. Call with the lock held."""
    out = {}
    if pid == "main" or not people_on():
        for k, v in DB.items():
            if k == SYNC or k.startswith("pf/"):
                continue
            out[k] = v
    else:
        kid = is_kid(pid)
        kids = kid_ids() if kid else None
        mine = "pf/%s/" % pid
        for k, v in DB.items():
            if k == SYNC or k.startswith("pf/"):
                continue
            if kid and k.startswith(KID_HIDDEN):
                continue
            if k.startswith("books/") and isinstance(v, dict):
                bid = k[6:]
                if kid and bid not in kids:
                    continue
                b = {x: y for x, y in v.items() if x not in PERSONAL}
                if v.get("status") in HOUSE_STATUS:
                    b["status"] = v["status"]
                if "mode" in v:
                    b["mode"] = v["mode"]
                b.update(DB.get(mine + k) or {})
                b.setdefault("status", "unread")
                out[k] = b
            elif k.startswith("meta/") and k[5:] in PERSONAL_META:
                if k[5:] in SHARED_META_FALLBACK and mine + k not in DB:
                    out[k] = v
            else:
                out[k] = v
        for k, v in DB.items():
            if k.startswith(mine + "meta/") and k[len(mine) + 5:] in PERSONAL_META:
                out[k[len(mine):]] = v
    for k in [k for k in out if k.startswith("people/")]:
        v = out[k]
        out[k] = {x: y for x, y in v.items() if x != "pin"} if isinstance(v, dict) else v
        if isinstance(v, dict) and v.get("pin"):
            out[k]["hasPin"] = True
    return out


def route(pid, op):
    """Turn one change from this person's page into changes to the library: [(op, path, data)]. Call with the lock held."""
    path, kind, data = str(op.get("path", "")), op.get("op"), op.get("data")
    if not path or len(path) > 600 or path == SYNC or path.startswith(("pf/", "people/")):
        return []
    if pid == "main" or not people_on():
        if kind == "delete" and path.startswith("books/") and people_on():
            return [("delete", path, None)] + [("delete", k, None) for k in DB if k.startswith("pf/") and k.endswith("/" + path)]
        return [(kind, path, data)]
    kid = is_kid(pid)
    mine = "pf/%s/" % pid
    if path.startswith("books/"):
        cur = DB.get(path)
        if kid and not (isinstance(cur, dict) and cur.get("kids")):
            return []
        if kind == "delete":
            if kid:
                return []
            return [("delete", path, None)] + [("delete", k, None) for k in DB if k.startswith("pf/") and k.endswith("/" + path)]
        if kind != "set" or not isinstance(data, dict):
            return []
        out = []
        mine_b = {k: v for k, v in data.items() if k in PERSONAL}
        if mine_b != DB.get(mine + path):
            out.append(("set", mine + path, mine_b))
        if not kid:
            cur = cur if isinstance(cur, dict) else {}
            shared = {k: v for k, v in data.items() if k not in PERSONAL}
            for k in PERSONAL:
                if k in cur:
                    shared[k] = cur[k]
            if "mode" in data and "mode" not in cur:
                shared["mode"] = data["mode"]
            if not cur:
                st = data.get("status")
                shared["status"] = st if st in HOUSE_STATUS else "unread"
            if shared != cur:
                out.append(("set", path, shared))
        return out
    if path.startswith("meta/") and path[5:] in PERSONAL_META:
        return [(kind, mine + path, data)]
    if kid:
        return []
    return [(kind, path, data)]


# ---- phones and tablets on the same Wi-Fi (off unless turned on in Storytime) ----
# A second listener on the local network, separate from the one only this computer can reach.
# A phone gets in by opening the pairing link (a QR code shown on the computer) once; turning
# the feature off replaces the secret, which disconnects every phone.
PHONE_FILE = os.path.join(DATA, "phone.json")
PHONE = {"on": False, "secret": "", "port": 0}
LAN = {"srv": None, "port": 0}
try:
    with open(PHONE_FILE, encoding="utf-8") as _f:
        PHONE.update(json.load(_f))
except (OSError, ValueError):
    pass


def save_phone():
    tmp = PHONE_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(PHONE, f)
    os.chmod(tmp, 0o600)
    os.replace(tmp, PHONE_FILE)


def _private(ip):
    a = [int(x) for x in ip.split(".")]
    return a[0] == 10 or (a[0] == 172 and 16 <= a[1] <= 31) or (a[0] == 192 and a[1] == 168) or (a[0] == 100 and 64 <= a[1] <= 127)


def lan_ips():
    """This computer's addresses on the local network, the likeliest first."""
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))  # sends nothing: just asks which address would be used
        ips.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.append(info[4][0])
    except OSError:
        pass
    out = []
    for ip in ips:
        if re.match(r"^\d+\.\d+\.\d+\.\d+$", ip) and _private(ip) and ip not in out:
            out.append(ip)
    return out


def lan_start():
    if LAN["srv"]:
        return True
    if not PHONE.get("secret"):
        PHONE["secret"] = secrets.token_urlsafe(24)
    for port in [PHONE.get("port") or PORT + 1000] + [PORT + 1001 + i for i in range(40)]:
        if not 1024 < port < 65536:
            continue
        try:
            srv = Server(("0.0.0.0", port), LanH)
        except OSError:
            continue
        LAN.update(srv=srv, port=port)
        PHONE["port"] = port
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        return True
    return False


def lan_stop():
    srv = LAN["srv"]
    LAN.update(srv=None, port=0)
    if srv:
        threading.Thread(target=lambda: (srv.shutdown(), srv.server_close()), daemon=True).start()


def phone_info():
    ips = lan_ips()
    port = LAN["port"]
    links = ["http://%s:%d/pair/%s" % (ip, port, PHONE["secret"]) for ip in ips] if PHONE.get("on") and port else []
    return {"on": bool(PHONE.get("on")) and bool(port), "port": port, "ips": ips, "links": links}


# the few pages the server shows by itself (phone links, another account's window), in the browser's language
SERVER_TEXT = {
    "en": ["This link has expired. On your computer, open Storytime, then <b>More → Use on your phone</b>, and scan the new code.", "To open your library on this phone, go to your computer, open Storytime, choose <b>More → Use on your phone</b>, and scan the code with this phone’s camera.", "This library belongs to another account on this computer, or its window has expired. Open Storytime from its app icon to see your own library."],
    "es": ["Este enlace ha caducado. En tu ordenador, abre Storytime, elige <b>Más → Usar en el móvil</b> y escanea el código nuevo.", "Para abrir tu biblioteca en este móvil, ve a tu ordenador, abre Storytime, elige <b>Más → Usar en el móvil</b> y escanea el código con la cámara de este móvil.", "Esta biblioteca pertenece a otra cuenta de este ordenador, o su ventana ha caducado. Abre Storytime desde su icono para ver tu propia biblioteca."],
    "ru": ["Срок действия ссылки истёк. На компьютере откройте Storytime, выберите <b>Ещё → На телефоне</b> и отсканируйте новый код.", "Чтобы открыть библиотеку на этом телефоне, откройте Storytime на компьютере, выберите <b>Ещё → На телефоне</b> и отсканируйте код камерой телефона.", "Эта библиотека принадлежит другой учётной записи на этом компьютере, или её окно устарело. Откройте Storytime через значок программы, чтобы увидеть свою библиотеку."],
    "fr": ["Ce lien a expiré. Sur votre ordinateur, ouvrez Storytime, choisissez <b>Plus → Utiliser sur votre téléphone</b> et scannez le nouveau code.", "Pour ouvrir votre bibliothèque sur ce téléphone, allez sur votre ordinateur, ouvrez Storytime, choisissez <b>Plus → Utiliser sur votre téléphone</b> et scannez le code avec l’appareil photo de ce téléphone.", "Cette bibliothèque appartient à un autre compte de cet ordinateur, ou sa fenêtre a expiré. Ouvrez Storytime depuis son icône pour voir votre propre bibliothèque."],
    "de": ["Dieser Link ist abgelaufen. Öffne Storytime auf deinem Computer, wähle <b>Mehr → Auf dem Handy nutzen</b> und scanne den neuen Code.", "Um deine Bibliothek auf diesem Handy zu öffnen, öffne Storytime auf deinem Computer, wähle <b>Mehr → Auf dem Handy nutzen</b> und scanne den Code mit der Kamera dieses Handys.", "Diese Bibliothek gehört zu einem anderen Konto auf diesem Computer, oder ihr Fenster ist abgelaufen. Öffne Storytime über sein Symbol, um deine eigene Bibliothek zu sehen."],
    "pt": ["Este link expirou. No computador, abra o Storytime, escolha <b>Mais → Usar no celular</b> e escaneie o novo código.", "Para abrir sua biblioteca neste celular, vá até o computador, abra o Storytime, escolha <b>Mais → Usar no celular</b> e escaneie o código com a câmera deste celular.", "Esta biblioteca pertence a outra conta deste computador, ou a janela expirou. Abra o Storytime pelo ícone para ver a sua biblioteca."],
    "it": ["Questo link è scaduto. Sul tuo computer apri Storytime, scegli <b>Altro → Usa sul telefono</b> e scansiona il nuovo codice.", "Per aprire la tua libreria su questo telefono, vai al computer, apri Storytime, scegli <b>Altro → Usa sul telefono</b> e scansiona il codice con la fotocamera di questo telefono.", "Questa libreria appartiene a un altro account di questo computer, oppure la sua finestra è scaduta. Apri Storytime dalla sua icona per vedere la tua libreria."],
    "ja": ["このリンクは期限切れです。パソコンで Storytime を開き、<b>その他 → スマホで使う</b> を選んで、新しいコードを読み取ってください。", "このスマホでライブラリを開くには、パソコンで Storytime を開き、<b>その他 → スマホで使う</b> を選んで、このスマホのカメラでコードを読み取ってください。", "このライブラリはこのパソコンの別のアカウントのものか、ウィンドウの有効期限が切れています。アイコンから Storytime を開くと、自分のライブラリが表示されます。"],
    "zh": ["此链接已过期。请在电脑上打开 Storytime，选择 <b>更多 → 在手机上使用</b>，然后扫描新的二维码。", "要在这部手机上打开你的书库，请在电脑上打开 Storytime，选择 <b>更多 → 在手机上使用</b>，然后用这部手机的摄像头扫描二维码。", "这个书库属于这台电脑上的另一个账户，或者它的窗口已过期。请从程序图标打开 Storytime 查看你自己的书库。"],
    "ko": ["이 링크는 만료됐어요. 컴퓨터에서 Storytime을 열고 <b>더 보기 → 휴대폰에서 사용</b>을 고른 다음 새 코드를 스캔하세요.", "이 휴대폰에서 서재를 열려면 컴퓨터에서 Storytime을 열고 <b>더 보기 → 휴대폰에서 사용</b>을 고른 다음 이 휴대폰 카메라로 코드를 스캔하세요.", "이 서재는 이 컴퓨터의 다른 계정 것이거나 창이 만료됐어요. 프로그램 아이콘으로 Storytime을 열면 내 서재가 보여요."],
    "pl": ["Ten link wygasł. Na komputerze otwórz Storytime, wybierz <b>Więcej → Na telefonie</b> i zeskanuj nowy kod.", "Aby otworzyć bibliotekę na tym telefonie, otwórz Storytime na komputerze, wybierz <b>Więcej → Na telefonie</b> i zeskanuj kod aparatem tego telefonu.", "Ta biblioteka należy do innego konta na tym komputerze albo jej okno wygasło. Otwórz Storytime z ikony programu, aby zobaczyć swoją bibliotekę."],
    "nl": ["Deze link is verlopen. Open Storytime op je computer, kies <b>Meer → Op je telefoon gebruiken</b> en scan de nieuwe code.", "Om je bibliotheek op deze telefoon te openen, open je Storytime op je computer, kies je <b>Meer → Op je telefoon gebruiken</b> en scan je de code met de camera van deze telefoon.", "Deze bibliotheek hoort bij een ander account op deze computer, of het venster is verlopen. Open Storytime via het programmapictogram om je eigen bibliotheek te zien."],
}


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass


class H(BaseHTTPRequestHandler):
    def _text(self, i):
        for part in (self.headers.get("Accept-Language") or "").lower().split(","):
            code = part.strip()[:2]
            if code in SERVER_TEXT:
                return SERVER_TEXT[code][i]
        return SERVER_TEXT["en"][i]

    server_version = "Storytime/1.0"

    def log_message(self, *a):
        pass

    def _ok_host(self):
        return self.headers.get("Host", "") in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)

    def _authed(self):
        c = SimpleCookie()
        try:
            c.load(self.headers.get("Cookie", ""))
        except Exception:
            return False
        m = c.get(cookie_name())
        return bool(m) and secrets.compare_digest(m.value, TOKEN)

    def _cookie(self, name):
        c = SimpleCookie()
        try:
            c.load(self.headers.get("Cookie", ""))
        except Exception:
            return ""
        m = c.get(name)
        return m.value if m else ""

    def _who_name(self):
        return "stw_%d" % PORT

    def _pair_secret(self):
        return PHONE.get("secret") if PHONE.get("on") else ""

    def _pair_cookie(self):
        return "stl_%d" % LAN["port"]

    def _secure(self):
        return ""

    def _who(self):
        """Who is using this page: "main" when there are no profiles, None when they still have to choose. Call with the lock held."""
        if not people_on():
            return "main"
        s = SESS.get(self._cookie(self._who_name()))
        if not s:
            return None
        pid = s.get("p")
        return pid if person(pid) is not None else None

    def _people_post(self, p, req):
        """Choosing who's reading, and (on the computer, by a grown-up) adding and changing profiles."""
        with lock:
            fresh()
            me = self._who()
            if p == "/api/people/use":
                pid = str(req.get("id") or "")
                v = person(pid) if (pid == "main" or PID_RE.match(pid)) else None
                if v is None or not people_on():
                    return 404, {"error": "That profile isn't here any more."}, None
                if v.get("pin"):
                    f = PIN_FAILS.get(pid) or [0, 0]
                    if f[1] > time.time():
                        return 429, {"error": "wait", "wait": int(f[1] - time.time()) + 1}, None
                    if not pin_ok(v["pin"], str(req.get("pin") or "")):
                        f[0] += 1
                        if f[0] >= 5:
                            f[1] = time.time() + min(3600, 30 * 2 ** (f[0] - 5))
                        PIN_FAILS[pid] = f
                        return 403, {"error": "pin"}, None
                    PIN_FAILS.pop(pid, None)
                tok = sess_new(pid)
                old = self._cookie(self._who_name())
                if old:
                    sess_drop(old)
                return 200, {"id": pid}, "%s=%s; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict%s" % (self._who_name(), tok, self._secure())
            if p == "/api/people/leave":
                sess_drop(self._cookie(self._who_name()))
                return 200, {}, "%s=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict%s" % (self._who_name(), self._secure())
            # changing profiles: only on the computer itself, and not from a kids' profile
            if self.lan or (people_on() and (me is None or is_kid(me))):
                return 403, {"error": "Profiles can only be changed on the computer, by a grown-up."}, None
            op, pid = req.get("op"), str(req.get("id") or "")
            name = re.sub(r"\s+", " ", str(req.get("name") or "")).strip()[:40]
            emoji = str(req.get("emoji") or "")[:16]
            setc = None
            if op == "add":
                if not name:
                    return 400, {"error": "name"}, None
                if len(people()) >= 30:
                    return 400, {"error": "Up to 30 profiles."}, None
                first = not people_on()
                if first and "people/main" not in DB:
                    DB["people/main"] = {"name": re.sub(r"\s+", " ", str(req.get("mainName") or "")).strip()[:40] or "Me", "emoji": str(req.get("mainEmoji") or "")[:16], "order": 0}
                    stamp("people/main")
                pid = secrets.token_hex(5)
                DB["people/" + pid] = {"name": name, "emoji": emoji, "kid": bool(req.get("kid")), "order": int(time.time() * 1000)}
                stamp("people/" + pid)
                if first:
                    # whoever set up profiles here carries on as the first person
                    setc = "%s=%s; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict" % (self._who_name(), sess_new("main"))
            elif op in ("edit", "pin", "remove"):
                v = person(pid) if (pid == "main" or PID_RE.match(pid)) else None
                if v is None:
                    return 404, {"error": "That profile isn't here any more."}, None
                v = dict(v)
                if op == "edit":
                    if name:
                        v["name"] = name
                    if "emoji" in req:
                        v["emoji"] = emoji
                    if "kid" in req and pid != "main":
                        v["kid"] = bool(req.get("kid"))
                        if v["kid"]:
                            v.pop("pin", None)
                elif op == "pin":
                    pin = str(req.get("pin") or "")
                    if pin and not (4 <= len(pin) <= 64):
                        return 400, {"error": "pinlen"}, None
                    if pin:
                        v["pin"] = pin_hash(pin)
                    else:
                        v.pop("pin", None)
                    PIN_FAILS.pop(pid, None)
                    # everyone signed in as this person on another device has to enter it again
                    if pin:
                        for k in [k for k, x in SESS.items() if x.get("p") == pid and k != self._cookie(self._who_name())]:
                            sess_drop(k)
                else:
                    if pid == "main":
                        return 400, {"error": "The first profile can't be removed."}, None
                    for k in [k for k in DB if k == "people/" + pid or k.startswith("pf/%s/" % pid)]:
                        del DB[k]
                        stamp(k, True)
                    sess_drop(pid=pid)
                    if not people_on() and "people/main" in DB:
                        del DB["people/main"]
                        stamp("people/main", True)
                    save_db()
                    return 200, {"people": public_people(), "on": people_on()}, None
                DB["people/" + pid] = v
                stamp("people/" + pid)
            else:
                return 400, {}, None
            save_db()
            return 200, {"people": public_people(), "on": people_on(), "id": pid}, setc

    KID_BLOCKED = ("/api/library", "/api/backups", "/api/update", "/api/phone", "/api/inbox", "/api/inbox/file", "/api/inbox/done", "/api/abs", "/api/away")

    def _kid_now(self):
        with lock:
            me = self._who()
            return me is None or is_kid(me)

    def _kid_blocked(self, p):
        """A kids' profile (or someone who hasn't chosen yet) can't reach the computer's settings."""
        return p in self.KID_BLOCKED and people_on() and self._kid_now()

    def _api_ok(self):
        # every API call carries this header (other web pages can't add it) and this user's cookie
        return self._ok_host() and self.headers.get("X-Storytime") == "1" and self._authed()

    def _send(self, code, body=b"", ctype="application/json", extra=None):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the page moved on before the answer arrived

    def _send_file(self, fp, ct, cache):
        """A file from disk, streamed (comics, PDFs and audiobooks can be hundreds of megabytes), with byte
        ranges so an audiobook can start playing from the middle."""
        size = os.path.getsize(fp)
        start, end, code = 0, size - 1, 200
        m = re.match(r"^bytes=(\d*)-(\d*)$", (self.headers.get("Range") or "").strip())
        if m and size and (m.group(1) or m.group(2)):
            if m.group(1):
                start = int(m.group(1))
                end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
            else:
                start = max(0, size - int(m.group(2)))
            if start > end or start >= size:
                return self._send(416, "", "text/plain", {"Content-Range": "bytes */%d" % size})
            code = 206
        n = end - start + 1 if size else 0
        self.send_response(code)
        self.send_header("Content-Type", ct)
        self.send_header("Content-Length", str(n))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", cache)
        if code == 206:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self.end_headers()
        try:
            with open(fp, "rb") as f:
                f.seek(start)
                left = n
                while left > 0:
                    chunk = f.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    lan = False

    def do_GET(self):
        global last_ping
        if not self._ok_host():
            return self._send(403, "")
        u = urlparse(self.path)
        p = u.path
        if self.lan:
            if p.startswith("/pair/"):
                sec = self._pair_secret()
                if sec and secrets.compare_digest(p[6:], sec):
                    return self._send(302, "", "text/plain", {"Location": "/", "Set-Cookie": "%s=%s; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax%s" % (self._pair_cookie(), sec, self._secure())})
                return self._send(403, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Storytime</title><body style="font:17px system-ui;margin:2em;max-width:30em">' + self._text(0) + '</body>', "text/html; charset=utf-8")
            if p in ("/api/library", "/api/backups", "/api/update", "/api/phone", "/api/away", "/api/inbox", "/api/inbox/file"):
                return self._send(403, "")
        if p in ("/", "/index.html") and self.lan:
            if not self._authed():
                return self._send(403, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Storytime</title><body style="font:17px system-ui;margin:2em;max-width:30em">' + self._text(1) + '</body>', "text/html; charset=utf-8")
            try:
                with open(os.path.join(HERE, "index.html"), "rb") as f:
                    return self._send(200, f.read(), "text/html; charset=utf-8")
            except OSError:
                return self._send(500, "Storytime's page is missing from this copy.", "text/plain; charset=utf-8")
        if p in ("/", "/index.html"):
            t = (parse_qs(u.query).get("t") or [""])[0]
            if t:
                extra = {"Location": "/"}
                if secrets.compare_digest(t, TOKEN):
                    extra["Set-Cookie"] = "%s=%s; Path=/; HttpOnly; SameSite=Strict" % (cookie_name(), TOKEN)
                return self._send(302, "", "text/plain", extra)
            if not self._authed():
                return self._send(403, '<!doctype html><meta charset="utf-8"><title>Storytime</title><body style="font:16px system-ui;margin:3em;max-width:34em">' + self._text(2) + '</body>', "text/html; charset=utf-8")
            with open(os.path.join(HERE, "index.html"), "rb") as f:
                return self._send(200, f.read(), "text/html; charset=utf-8")
        if p in ("/icon.png", "/favicon.ico", "/shim.js"):
            ct = "text/javascript; charset=utf-8" if p.endswith(".js") else "image/png"
            with open(os.path.join(HERE, "shim.js" if p.endswith(".js") else "icon.png"), "rb") as f:
                return self._send(200, f.read(), ct)
        if p.startswith("/fonts/"):
            name = p[7:]
            fp = os.path.join(HERE, "fonts", name)
            if not FONT_RE.match(name) or not os.path.isfile(fp):
                return self._send(404, "")
            ct = {"css": "text/css; charset=utf-8", "woff2": "font/woff2", "txt": "text/plain; charset=utf-8", "mjs": "text/javascript; charset=utf-8", "gz": "application/gzip"}[name.rsplit(".", 1)[1]]
            with open(fp, "rb") as f:
                return self._send(200, f.read(), ct, {"Cache-Control": "max-age=604800"})
        if p.startswith("/_blob/"):
            if not self._authed():
                return self._send(403, "")
            bid = p[7:]
            if not ID_RE.match(bid):
                return self._send(404, "")
            if people_on():
                with lock:
                    me = self._who()
                    if me is None or (is_kid(me) and bid not in kid_blobs()):
                        return self._send(404, "")
            fp = os.path.join(BLOBS, bid)
            if not os.path.exists(fp):
                return self._send(404, "")
            ct = "application/octet-stream"
            meta = fp + ".type"
            if os.path.exists(meta):
                ct = open(meta).read().strip() or ct
            if re.search(r"html|xml|svg|javascript|ecmascript|multipart", ct, re.I):
                ct = "application/octet-stream"   # a stored file is never a page of this app: nothing in it runs here
            return self._send_file(fp, ct, "max-age=31536000, immutable")
            return
        if not self._api_ok():
            return self._send(403, "")
        if self._kid_blocked(p):
            return self._send(403, "")
        if p == "/api/ping":
            last_ping = time.time()
            with lock:
                fresh()
                return self._send(200, json.dumps({"build": BUILD, "ext": EXT}))
        if p == "/api/people":
            with lock:
                fresh()
                me = self._who()
                return self._send(200, json.dumps({"on": people_on(), "me": me, "kid": bool(me and is_kid(me)), "people": public_people(), "manage": not self.lan}, ensure_ascii=False))
        if p == "/api/db":
            with lock:
                fresh()
                me = self._who()
                if me is None:
                    return self._send(409, json.dumps({"pick": True}))
                return self._send(200, json.dumps(view(me), ensure_ascii=False), "application/json", {"X-Storytime-Rev": str(REV)})
        if p == "/api/changes":
            q = parse_qs(urlparse(self.path).query)
            try:
                since = int((q.get("since") or ["-1"])[0])
            except ValueError:
                since = -1
            with lock:
                fresh()
                me = self._who()
                if me is None:
                    return self._send(409, json.dumps({"pick": True}))
                return self._send(200, json.dumps(changes_since(since, (q.get("page") or [""])[0][:40], me), ensure_ascii=False))
        if p == "/api/library":
            with lock:
                return self._send(200, json.dumps(lib_info()))
        if p == "/api/backups":
            with lock:
                return self._send(200, json.dumps(backup_info()))
        if p == "/api/inbox" and not self.lan:
            with inbox_lock:
                return self._send(200, json.dumps(inbox_info()))
        if p == "/api/inbox/file" and not self.lan:
            fp = inbox_path((parse_qs(u.query).get("name") or [""])[0])
            if not fp or not os.path.isfile(fp):
                return self._send(404, "")
            return self._send_file(fp, "application/octet-stream", "no-store")
        if p == "/api/update":
            return self._send(200, json.dumps(upd_info()))
        if p == "/api/phone":
            return self._send(200, json.dumps(phone_info()))
        if p == "/api/away" and not self.lan:
            with lock:
                return self._send(200, json.dumps(away_info()))
        if p == "/api/comicdb":
            return self._send(200, json.dumps(comicdb_info()))
        if p == "/api/comicdb/get":
            code, body = comicdb_get(parse_qs(u.query))
            return self._send(code, body)
        if p == "/api/fetch":
            q = parse_qs(u.query)
            url = (q.get("url") or [""])[0]
            code, body, ct = web_get(url, "bin" in q)
            return self._send(code if code < 600 else 502, body, ct)
        return self._send(404, "")

    def do_POST(self):
        if not self._api_ok():
            return self._send(403, "")
        p = urlparse(self.path).path
        if self._kid_blocked(p) or (p == "/_blob" and people_on() and self._kid_now()):
            return self._send(403, "{}")
        if self.lan and p in ("/api/quit", "/api/library", "/api/backups", "/api/abs", "/api/update", "/api/phone"):
            return self._send(403, "")
        if p == "/api/phone":
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            if req.get("on"):
                PHONE["on"] = True
                if not lan_start():
                    PHONE["on"] = False
                    return self._send(500, json.dumps({"error": "Couldn't open a connection for phones on this computer."}))
            else:
                PHONE["on"] = False
                PHONE["secret"] = ""  # every phone has to scan a new code next time
                lan_stop()
            save_phone()
            return self._send(200, json.dumps(phone_info()))
        if p == "/api/comicdb":
            if self.lan or (people_on() and self._kid_now()):
                return self._send(403, "{}")
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            code, out = comicdb_set(req if isinstance(req, dict) else {})
            return self._send(code, json.dumps(out))
        if p == "/api/away" and not self.lan:
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            with lock:
                code, out = away_set(req if isinstance(req, dict) else {})
            return self._send(code, json.dumps(out))
        if p == "/api/quit":
            # a newer copy is taking over
            self._send(200, "{}")
            threading.Thread(target=lambda: (time.sleep(0.2), os._exit(0)), daemon=True).start()
            return
        if p == "/api/db":
            try:
                ops = json.loads(self._body() or b"[]")
            except Exception:
                return self._send(400, "{}")
            page = (self.headers.get("X-Storytime-Page") or "")[:40]
            global _EDITS
            with lock:
                fresh()  # changes synced in from another computer come first; ours go on top
                me = self._who()
                if me is None:
                    return self._send(409, json.dumps({"pick": True}))
                _EDITS = []
                for op in ops if isinstance(ops, list) else [ops]:
                    if not isinstance(op, dict):
                        continue
                    now = int(time.time() * 1000)
                    t = op.get("t") if isinstance(op.get("t"), int) and 0 < op.get("t") < now else now
                    for kind, path, data in route(me, op):
                        # a change made earlier (offline, on a phone) than the one already here doesn't overwrite it
                        if (DB.get(SYNC, {}).get(path) or [0])[0] > t:
                            continue
                        if kind == "delete":
                            DB.pop(path, None)
                            stamp(path, True, t)
                        elif kind == "set":
                            DB[path] = data
                            stamp(path, False, t)
                        else:
                            continue
                        _EDITS.append((view_key(path), page))
                try:
                    if _EDITS:
                        save_db()
                finally:
                    _EDITS = None
            return self._send(200, "{}")
        if p.startswith("/api/people"):
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            code, out, setc = self._people_post(p, req if isinstance(req, dict) else {})
            return self._send(code, json.dumps(out, ensure_ascii=False), "application/json", {"Set-Cookie": setc} if setc else None)
        if p == "/api/update":
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            code, out = upd_post(req if isinstance(req, dict) else {})
            return self._send(code, json.dumps(out))
        if p == "/api/abs":
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            req = req if isinstance(req, dict) else {}
            code, body, ct = abs_get(req.get("server"), req.get("key"), req.get("path"))
            return self._send(code, body, ct)
        if p in ("/api/inbox", "/api/inbox/done") and not self.lan:
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            req = req if isinstance(req, dict) else {}
            with inbox_lock:
                code, out = inbox_set(req) if p == "/api/inbox" else inbox_mark_done(str(req.get("name") or ""))
            return self._send(code, json.dumps(out))
        if p == "/api/backups":
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            with lock:
                code, out = set_backups(req if isinstance(req, dict) else {})
            return self._send(code, json.dumps(out))
        if p == "/api/library":
            try:
                req = json.loads(self._body() or b"{}")
            except Exception:
                return self._send(400, "{}")
            with lock:
                try:
                    code, out = set_library(req if isinstance(req, dict) else {})
                except OSError as e:
                    code, out = 500, {"error": "Couldn't use that folder: %s" % (e.strerror or e)}
            return self._send(code, json.dumps(out))
        if p == "/_blob":
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > BLOB_MAX:
                if 0 < n <= 64 * 1024 * 1024:
                    self.rfile.read(n)
                return self._send(400, "{}")
            bid = uuid.uuid4().hex[:24]
            fp = os.path.join(BLOBS, bid)
            got = 0
            with open(fp, "wb") as f:
                while got < n:
                    chunk = self.rfile.read(min(1 << 20, n - got))
                    if not chunk:
                        break
                    f.write(chunk)
                    got += len(chunk)
            if got != n:
                os.remove(fp)
                return self._send(400, "{}")
            ct = self.headers.get("Content-Type") or "application/octet-stream"
            with open(os.path.join(BLOBS, bid + ".type"), "w") as f:
                f.write(ct)
            return self._send(200, json.dumps({"id": bid, "url": "/_blob/" + bid}))
        return self._send(404, "")


def _build_id():
    try:
        import hashlib
        with open(os.path.join(HERE, "index.html"), "rb") as f:
            return hashlib.sha1(f.read() + open(__file__, "rb").read()).hexdigest()[:12]
    except OSError:
        return ""


BUILD = _build_id()


def running_build():
    """The build of this user's library server that's already running: None if none is,
    "" if it's an older version that doesn't say. Another user's won't accept our token."""
    try:
        req = urllib.request.Request("http://127.0.0.1:%d/api/ping" % PORT, headers={"X-Storytime": "1", "X-Home-Library": "1", "Cookie": "%s=%s" % (cookie_name(), TOKEN)})
        with urllib.request.urlopen(req, timeout=2) as r:
            if r.status != 200:
                return None
            try:
                return str(json.loads(r.read() or b"{}").get("build", ""))
            except ValueError:
                return ""
    except Exception:
        return None


def stop_old_copy():
    """A different version of Storytime is still running (say, the AppImage was just updated):
    ask it to stop, or stop it, so this one takes over. It saves every change as it happens."""
    asked = False
    try:
        req = urllib.request.Request("http://127.0.0.1:%d/api/quit" % PORT, data=b"{}", method="POST",
                                     headers={"X-Storytime": "1", "Cookie": "%s=%s" % (cookie_name(), TOKEN)})
        urllib.request.urlopen(req, timeout=2).close()
        asked = True
    except Exception:
        pass
    for _ in range(20 if asked else 0):
        if running_build() is None:
            return True
        time.sleep(0.25)
    # versions from before this existed: find their process (this user's, by its script path) and end it
    import signal
    # never this process or the ones that started it
    mine, p = set(), os.getpid()
    while p > 1 and p not in mine:
        mine.add(p)
        try:
            p = int(open("/proc/%d/stat" % p).read().rsplit(")", 1)[1].split()[1])
        except (OSError, ValueError, IndexError):
            break
    for pid in os.listdir("/proc"):
        if not pid.isdigit() or int(pid) in mine:
            continue
        try:
            if os.stat("/proc/" + pid).st_uid != os.getuid():
                continue
            cmd = open("/proc/%s/cmdline" % pid, "rb").read().split(b"\0")
        except OSError:
            continue
        if any(c.endswith(b"/usr/share/storytime/server.py") or c.endswith(b"/usr/share/home-library/server.py") for c in cmd):
            try:
                os.kill(int(pid), signal.SIGTERM)
            except OSError:
                pass
    for _ in range(20):
        if running_build() is None:
            return True
        time.sleep(0.25)
    return False


# the browser Storytime opens in can be chosen: ~/.config/storytime/browser holds a name such as
# "zen" or "firefox", or a full command; STORYTIME_BROWSER does the same for one run.
# `Storytime-x86_64.AppImage --browser zen` saves the choice; `--browser default` clears it.
BROWSER_FILE = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "storytime", "browser")
# name: (programs to look for, Flatpak id, opens as an app window)
KNOWN_BROWSERS = {
    "zen": (["zen-browser", "zen"], "app.zen_browser.zen", False),
    "firefox": (["firefox"], "org.mozilla.firefox", False),
    "librewolf": (["librewolf"], "io.gitlab.librewolf-community", False),
    "floorp": (["floorp"], "one.ablaze.floorp", False),
    "waterfox": (["waterfox"], "net.waterfox.waterfox", False),
    "chrome": (["google-chrome-stable", "google-chrome"], "com.google.Chrome", True),
    "chromium": (["chromium", "chromium-browser"], "org.chromium.Chromium", True),
    "brave": (["brave-browser", "brave"], "com.brave.Browser", True),
    "edge": (["microsoft-edge-stable", "microsoft-edge"], "com.microsoft.Edge", True),
    "vivaldi": (["vivaldi-stable", "vivaldi"], "com.vivaldi.Vivaldi", True),
}


def chosen_browser():
    v = os.environ.get("STORYTIME_BROWSER", "").strip()
    if not v:
        try:
            with open(BROWSER_FILE) as f:
                v = next((l.strip() for l in f if l.strip() and not l.lstrip().startswith("#")), "")
        except OSError:
            v = ""
    return v


def flatpak_apps():
    if not shutil.which("flatpak"):
        return []
    try:
        return subprocess.run(["flatpak", "list", "--app", "--columns=application"], capture_output=True, text=True, timeout=10).stdout.split()
    except Exception:
        return []


def launch(cmd):
    try:
        subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return True
    except OSError:
        return False


def open_chosen(choice, url):
    """Open url in the browser the user picked. False if it can't be found."""
    name = choice.lower()
    if name in KNOWN_BROWSERS:
        progs, fid, app = KNOWN_BROWSERS[name]
        extra = ["--app=" + url, "--class=Storytime"] if app else ["--new-window", url]
        for p in progs:
            if shutil.which(p) and launch([p] + extra):
                return True
        if fid in flatpak_apps() and launch(["flatpak", "run", fid] + extra):
            return True
        return False
    import shlex
    try:
        cmd = shlex.split(choice)
    except ValueError:
        return False
    return bool(cmd) and (shutil.which(cmd[0]) is not None or os.path.isfile(cmd[0])) and launch(cmd + [url])


def open_window(url):
    choice = chosen_browser()
    if choice and choice.lower() != "default" and open_chosen(choice, url):
        return
    chromes = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "brave-browser", "brave",
               "microsoft-edge", "microsoft-edge-stable", "vivaldi-stable", "vivaldi"]
    for c in chromes:
        if shutil.which(c):
            subprocess.Popen([c, "--app=" + url, "--class=Storytime"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            return
    if shutil.which("flatpak"):
        try:
            apps = subprocess.run(["flatpak", "list", "--app", "--columns=application"], capture_output=True, text=True, timeout=10).stdout.split()
        except Exception:
            apps = []
        for a in ["com.google.Chrome", "org.chromium.Chromium", "com.brave.Browser", "com.microsoft.Edge",
                  "io.github.ungoogled_software.ungoogled_chromium", "com.vivaldi.Vivaldi"]:
            if a in apps:
                subprocess.Popen(["flatpak", "run", a, "--app=" + url, "--class=Storytime"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                return
    subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def save_browser(choice):
    """--browser NAME: remember which browser to open in (or "default" to forget it)."""
    if choice.lower() == "default":
        try:
            os.remove(BROWSER_FILE)
        except OSError:
            pass
        print("Storytime will open in your default browser.")
        return
    os.makedirs(os.path.dirname(BROWSER_FILE), exist_ok=True)
    with open(BROWSER_FILE, "w") as f:
        f.write(choice + "\n")
    print("Storytime will open in %s. Run with --browser default to undo." % choice)


def install_menu(remove=False):
    """--install: add Storytime to the app menu (with its icon); --uninstall: take it out again."""
    share = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    desktop = os.path.join(share, "applications", "storytime.desktop")
    icon = os.path.join(share, "icons", "hicolor", "256x256", "apps", "storytime.png")
    if remove:
        for f in (desktop, icon):
            try:
                os.remove(f)
            except OSError:
                pass
        print("Storytime is no longer in your app menu.")
        return
    appimage = os.environ.get("APPIMAGE")
    if not appimage:
        print("Run this from the Storytime AppImage: ./Storytime-x86_64.AppImage --install")
        return
    os.makedirs(os.path.dirname(desktop), exist_ok=True)
    os.makedirs(os.path.dirname(icon), exist_ok=True)
    shutil.copyfile(os.path.join(HERE, "icon.png"), icon)
    with open(desktop, "w") as f:
        f.write("[Desktop Entry]\nType=Application\nName=Storytime\nGenericName=Book catalog\n"
                "Comment=Catalog, reading tracker and e-reader for every book you own, read, lend or want\n"
                "Exec=\"%s\" %%U\nIcon=storytime\nTerminal=false\nCategories=Office;Education;\n"
                "Keywords=books;library;reading;ebook;epub;\nStartupWMClass=Storytime\n" % appimage.replace('"', '\\"'))
    for cmd in (["update-desktop-database", os.path.dirname(desktop)], ["gtk-update-icon-cache", "-q", os.path.join(share, "icons", "hicolor")]):
        if shutil.which(cmd[0]):
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("Added Storytime to your app menu. If you move the AppImage, run --install again.")


class LanH(H):
    """The same app for phones on the local network, with its own pairing cookie and without the computer-only settings."""
    lan = True

    def _ok_host(self):
        # an address (192.168.1.20:port) or a name.local, on the phone listener's port: not some other site's name
        host = self.headers.get("Host", "")
        m = re.match(r"^(\d+\.\d+\.\d+\.\d+|[A-Za-z0-9-]+\.local|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.ts\.net):(\d+)$", host)
        return bool(m) and int(m.group(2)) == LAN["port"]

    def _authed(self):
        c = SimpleCookie()
        try:
            c.load(self.headers.get("Cookie", ""))
        except Exception:
            return False
        m = c.get("stl_%d" % LAN["port"])
        return bool(PHONE.get("on")) and bool(PHONE.get("secret")) and bool(m) and secrets.compare_digest(m.value, PHONE["secret"])

    def _who_name(self):
        return "stw_%d" % LAN["port"]


# ---- away from home: your library from anywhere ----
# Two ways. Tailscale: the phone listener above already answers on this computer's Tailscale address
# (100.64.0.0/10, encrypted by Tailscale), so it only has to keep running. Your own web address: a
# third listener, HTTPS only, at a DuckDNS name with a certificate from Let's Encrypt. Storytime gets
# and renews the certificate itself (a DNS check through DuckDNS, so no web server on port 80) and
# keeps the DuckDNS name pointed at this home. Devices get in with the pairing link (QR code) or the
# library password; profiles and PINs apply on top, as at home.
import hashlib, base64
AWAY_FILE = os.path.join(DATA, "away.json")
AWAY = {"on": False, "mode": "", "domain": "", "token": "", "port": 8443, "pw": None, "secret": "", "boot": False}
AWAY_STATE = {"cert": "", "certErr": "", "until": 0, "ip": "", "ipErr": "", "ipAt": 0, "busy": False}
AWAY_SRV = {"srv": None, "port": 0, "ctx": None}
AWAY_CERT = os.path.join(DATA, "away-cert.pem")
AWAY_KEY = os.path.join(DATA, "away-key.pem")
ACME_FILE = os.path.join(DATA, "acme.json")
ACME_DIR = os.environ.get("STORYTIME_ACME_DIR") or "https://acme-v02.api.letsencrypt.org/directory"
DUCK = os.environ.get("STORYTIME_DUCKDNS_BASE") or "https://www.duckdns.org"
DNS_WAIT = float(os.environ.get("STORYTIME_DNS_WAIT") or 40)   # for DuckDNS's change to reach Let's Encrypt
DOMAIN_RE = re.compile(r"^([a-z0-9][a-z0-9-]{0,62})\.duckdns\.org$")
SIGNIN_FAILS = {"n": 0, "until": 0.0, "first": 0.0}
signin_lock = threading.Lock()
try:
    with open(AWAY_FILE, encoding="utf-8") as _f:
        AWAY.update(json.load(_f))
except (OSError, ValueError):
    pass


def save_away():
    tmp = AWAY_FILE + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(AWAY, f)
    os.replace(tmp, AWAY_FILE)


# P-256 signatures, by hand: Python has no public-key crypto of its own, and the app adds no libraries
_P = 2 ** 256 - 2 ** 224 + 2 ** 192 + 2 ** 96 - 1
_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b
_G = (0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5)


def _ec_add(p1, p2):
    if p1 is None:
        return p2
    if p2 is None:
        return p1
    if p1[0] == p2[0]:
        if (p1[1] + p2[1]) % _P == 0:
            return None
        m = (3 * p1[0] * p1[0] - 3) * pow(2 * p1[1], -1, _P) % _P
    else:
        m = (p2[1] - p1[1]) * pow(p2[0] - p1[0], -1, _P) % _P
    x = (m * m - p1[0] - p2[0]) % _P
    return (x, (m * (p1[0] - x) - p1[1]) % _P)


def _ec_mul(k, pt=_G):
    out = None
    while k:
        if k & 1:
            out = _ec_add(out, pt)
        pt = _ec_add(pt, pt)
        k >>= 1
    return out


def ec_new():
    d = secrets.randbelow(_N - 1) + 1
    return {"d": d, "pub": _ec_mul(d)}


def ec_sign(key, msg):
    e = int.from_bytes(hashlib.sha256(msg).digest(), "big")
    while True:
        k = secrets.randbelow(_N - 1) + 1
        r = _ec_mul(k)[0] % _N
        s = pow(k, -1, _N) * (e + r * key["d"]) % _N
        if r and s:
            return r, s


def _b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _i32(v):
    return v.to_bytes(32, "big")


def _der(tag, body):
    n = len(body)
    if n < 128:
        ln = bytes([n])
    else:
        nb = n.to_bytes((n.bit_length() + 7) // 8, "big")
        ln = bytes([0x80 | len(nb)]) + nb
    return bytes([tag]) + ln + body


def _der_int(v):
    b = v.to_bytes(max(1, (v.bit_length() + 8) // 8), "big")
    return _der(0x02, b)


def _der_oid(dotted):
    parts = [int(x) for x in dotted.split(".")]
    body = bytes([40 * parts[0] + parts[1]])
    for p in parts[2:]:
        enc = [p & 0x7f]
        p >>= 7
        while p:
            enc.insert(0, 0x80 | (p & 0x7f))
            p >>= 7
        body += bytes(enc)
    return _der(0x06, body)


def _seq(*xs):
    return _der(0x30, b"".join(xs))


def _pub_bytes(key):
    return b"\x04" + _i32(key["pub"][0]) + _i32(key["pub"][1])


def ec_sig_der(key, msg):
    r, s = ec_sign(key, msg)
    return _seq(_der_int(r), _der_int(s))


def make_csr(key, domain):
    P256, ECPUB = "1.2.840.10045.3.1.7", "1.2.840.10045.2.1"
    name = _seq(_der(0x31, _seq(_der_oid("2.5.4.3"), _der(0x0c, domain.encode()))))
    spki = _seq(_seq(_der_oid(ECPUB), _der_oid(P256)), _der(0x03, b"\x00" + _pub_bytes(key)))
    san = _seq(_der(0x82, domain.encode()))
    ext = _seq(_seq(_der_oid("2.5.29.17"), _der(0x04, san)))
    attrs = _der(0xa0, _seq(_der_oid("1.2.840.113549.1.9.14"), _der(0x31, ext)))
    info = _seq(_der_int(0), name, spki, attrs)
    return _seq(info, _seq(_der_oid("1.2.840.10045.4.3.2")), _der(0x03, b"\x00" + ec_sig_der(key, info)))


def key_pem(key):
    der = _seq(_der_int(1), _der(0x04, _i32(key["d"])), _der(0xa0, _der_oid("1.2.840.10045.3.1.7")), _der(0xa1, _der(0x03, b"\x00" + _pub_bytes(key))))
    b = base64.b64encode(der).decode()
    return "-----BEGIN EC PRIVATE KEY-----\n" + "\n".join(b[i:i + 64] for i in range(0, len(b), 64)) + "\n-----END EC PRIVATE KEY-----\n"


def _jwk(key):
    return {"crv": "P-256", "kty": "EC", "x": _b64u(_i32(key["pub"][0])), "y": _b64u(_i32(key["pub"][1]))}


class AcmeError(Exception):
    pass


class Acme:
    """Just enough of RFC 8555 to get a certificate with a DNS check."""

    def __init__(self, key):
        self.key, self.kid, self.nonce = key, None, None
        ctx = ssl.create_default_context()
        if os.environ.get("STORYTIME_ACME_CA"):
            ctx = ssl.create_default_context(cafile=os.environ["STORYTIME_ACME_CA"])
        self.ctx = ctx
        self.dir = self._req(ACME_DIR)[1]

    def _req(self, url, data=None, ctype=None, method=None):
        req = urllib.request.Request(url, data=data, method=method or ("POST" if data is not None else "GET"),
                                     headers={"User-Agent": UA, **({"Content-Type": ctype} if ctype else {})})
        try:
            r = urllib.request.urlopen(req, timeout=30, context=self.ctx)
            code, body, h = r.status, r.read(), r.headers
        except urllib.error.HTTPError as e:
            code, body, h = e.code, e.read(), e.headers
        except (urllib.error.URLError, OSError) as e:
            raise AcmeError("Couldn't reach Let's Encrypt: %s" % getattr(e, "reason", e))
        if h.get("Replay-Nonce"):
            self.nonce = h["Replay-Nonce"]
        try:
            j = json.loads(body) if body and (h.get("Content-Type") or "").split(";")[0].endswith("json") else body
        except ValueError:
            j = body
        return code, j, h

    def post(self, url, payload, tries=3):
        if not self.nonce:
            self._req(self.dir["newNonce"], method="HEAD")
        prot = {"alg": "ES256", "nonce": self.nonce, "url": url}
        if self.kid:
            prot["kid"] = self.kid
        else:
            prot["jwk"] = _jwk(self.key)
        p64 = _b64u(json.dumps(prot).encode())
        pl64 = "" if payload is None else _b64u(json.dumps(payload).encode())
        r, s = ec_sign(self.key, (p64 + "." + pl64).encode())
        body = json.dumps({"protected": p64, "payload": pl64, "signature": _b64u(_i32(r) + _i32(s))}).encode()
        self.nonce = None
        code, j, h = self._req(url, body, "application/jose+json")
        if code == 400 and isinstance(j, dict) and str(j.get("type", "")).endswith(":badNonce") and tries:
            return self.post(url, payload, tries - 1)
        if code >= 400:
            raise AcmeError((j.get("detail") if isinstance(j, dict) else "") or "Let's Encrypt said no (%d)." % code)
        return code, j, h

    def account(self):
        _, _, h = self.post(self.dir["newAccount"], {"termsOfServiceAgreed": True})
        self.kid = h["Location"]

    def thumb(self):
        return _b64u(hashlib.sha256(json.dumps(_jwk(self.key), sort_keys=True, separators=(",", ":")).encode()).digest())

    def wait(self, url, until=("valid",), bad=("invalid",), secs=180):
        end = time.time() + secs
        while True:
            _, j, h = self.post(url, None)
            st = j.get("status")
            if st in until:
                return j, h
            if st in bad:
                err = ""
                for c in j.get("challenges") or []:
                    err = err or (c.get("error") or {}).get("detail") or ""
                err = err or (j.get("error") or {}).get("detail") or ""
                raise AcmeError(err or "Let's Encrypt couldn't check the address.")
            if time.time() > end:
                raise AcmeError("Let's Encrypt took too long. Try again in a few minutes.")
            time.sleep(min(5, max(1, int(h.get("Retry-After") or 2))))


def duck(sub, token, **q):
    """Ask DuckDNS to do something for this name: update its address, or put up (or take down) the TXT record."""
    qs = "&".join("%s=%s" % (k, urllib.request.quote(str(v), safe="")) for k, v in dict(domains=sub, token=token, **q).items())
    try:
        with urllib.request.urlopen(urllib.request.Request(DUCK + "/update?" + qs, headers={"User-Agent": UA}), timeout=20) as r:
            text = r.read().decode(errors="replace").strip()
    except (urllib.error.URLError, OSError) as e:
        raise AcmeError("Couldn't reach DuckDNS: %s" % getattr(e, "reason", e))
    if not text.startswith("OK"):
        raise AcmeError("DuckDNS turned that down. Check the name and the token.")
    return text


def cert_until(pem):
    """When the first certificate in pem expires (seconds since 1970), read straight from its DER."""
    m = re.search(r"-----BEGIN CERTIFICATE-----(.+?)-----END CERTIFICATE-----", pem, re.S)
    if not m:
        return 0
    der = base64.b64decode("".join(m.group(1).split()))

    def tlv(b, i):
        tag, ln = b[i], b[i + 1]
        i += 2
        if ln & 0x80:
            n = ln & 0x7f
            ln = int.from_bytes(b[i:i + n], "big")
            i += n
        return tag, i, i + ln

    _, s, _ = tlv(der, 0)          # Certificate
    _, s, _ = tlv(der, s)          # TBSCertificate
    tag, a, e = tlv(der, s)        # version (if there), then serial number
    if tag == 0xa0:
        tag, a, e = tlv(der, e)
    for _ in range(3):             # signature algorithm, issuer, validity
        tag, a, e = tlv(der, e)
    _, a1, e1 = tlv(der, a)
    t2, a2, e2 = tlv(der, e1)
    raw = der[a2:e2].decode()
    fmt = "%y%m%d%H%M%SZ" if t2 == 0x17 else "%Y%m%d%H%M%SZ"
    import calendar
    return calendar.timegm(time.strptime(raw, fmt))


def get_cert():
    """Get (or renew) the certificate for the away address. Runs in its own thread."""
    dom = AWAY.get("domain") or ""
    m = DOMAIN_RE.match(dom)
    if not m or not AWAY.get("token"):
        return
    AWAY_STATE.update(busy=True, certErr="", cert="getting")
    sub = m.group(1)
    try:
        try:
            with open(ACME_FILE, encoding="utf-8") as f:
                acc = json.load(f)
            key = {"d": int(acc["d"]), "pub": _ec_mul(int(acc["d"]))}
        except (OSError, ValueError, KeyError):
            key = ec_new()
            fd = os.open(ACME_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                json.dump({"d": str(key["d"])}, f)
        a = Acme(key)
        a.account()
        _, order, h = a.post(a.dir["newOrder"], {"identifiers": [{"type": "dns", "value": dom}]})
        ourl = h["Location"]
        for az in order.get("authorizations") or []:
            _, z, _ = a.post(az, None)
            if z.get("status") == "valid":
                continue
            ch = [c for c in z.get("challenges") or [] if c.get("type") == "dns-01"]
            if not ch:
                raise AcmeError("Let's Encrypt didn't offer a DNS check.")
            txt = _b64u(hashlib.sha256((ch[0]["token"] + "." + a.thumb()).encode()).digest())
            duck(sub, AWAY["token"], txt=txt, verbose="true")
            try:
                time.sleep(DNS_WAIT)
                a.post(ch[0]["url"], {})
                a.wait(az)
            finally:
                try:
                    duck(sub, AWAY["token"], txt="removed", clear="true")
                except AcmeError:
                    pass
        ckey = ec_new()
        a.post(order["finalize"], {"csr": _b64u(make_csr(ckey, dom))})
        order, _ = a.wait(ourl, secs=120)
        code, pem, _ = a.post(order["certificate"], None)
        pem = pem.decode() if isinstance(pem, bytes) else str(pem)
        if "BEGIN CERTIFICATE" not in pem:
            raise AcmeError("Let's Encrypt sent something that isn't a certificate.")
        for fp, text in ((AWAY_KEY, key_pem(ckey)), (AWAY_CERT, pem)):
            fd = os.open(fp + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(text)
        os.replace(AWAY_KEY + ".tmp", AWAY_KEY)
        os.replace(AWAY_CERT + ".tmp", AWAY_CERT)
        AWAY["certFor"] = dom
        save_away()
        AWAY_STATE.update(cert="ok", until=cert_until(pem))
        away_ctx_load()
        away_start()
    except (AcmeError, KeyError, TypeError, ValueError) as e:
        AWAY_STATE.update(cert="error", certErr=str(e) or "That didn't work.")
    finally:
        AWAY_STATE["busy"] = False


def away_ctx_load():
    try:
        with open(AWAY_CERT, encoding="utf-8") as f:
            pem = f.read()
        if AWAY.get("certFor") != AWAY.get("domain"):
            return False
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.minimum_version = ssl.TLSVersion.TLSv1_2
        ctx.load_cert_chain(AWAY_CERT, AWAY_KEY)
        AWAY_SRV["ctx"] = ctx
        AWAY_STATE.update(until=cert_until(pem), cert="ok" if AWAY_STATE["cert"] != "getting" else "getting")
        return True
    except (OSError, ssl.SSLError, ValueError):
        return False


class AwayServer(Server):
    def get_request(self):
        sock, addr = self.socket.accept()
        ctx = AWAY_SRV["ctx"]
        if ctx is None:
            sock.close()
            raise OSError("no certificate")
        return ctx.wrap_socket(sock, server_side=True, do_handshake_on_connect=False), addr


def away_start():
    if AWAY_SRV["srv"] or not AWAY.get("on") or AWAY.get("mode") != "domain" or not AWAY_SRV["ctx"]:
        return bool(AWAY_SRV["srv"])
    try:
        srv = AwayServer(("0.0.0.0", int(AWAY.get("port") or 8443)), AwayH)
    except OSError:
        AWAY_STATE["certErr"] = "Port %s is in use on this computer. Choose another." % AWAY.get("port")
        return False
    AWAY_SRV.update(srv=srv, port=int(AWAY.get("port") or 8443))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return True


def away_stop():
    srv = AWAY_SRV["srv"]
    AWAY_SRV.update(srv=None, port=0)
    if srv:
        threading.Thread(target=lambda: (srv.shutdown(), srv.server_close()), daemon=True).start()


def away_tick():
    """Every few minutes while it's on: keep DuckDNS pointed here, and renew the certificate a month early."""
    while True:
        try:
            if AWAY.get("on") and AWAY.get("mode") == "domain":
                m = DOMAIN_RE.match(AWAY.get("domain") or "")
                if m and AWAY.get("token") and time.time() - AWAY_STATE["ipAt"] > 300:
                    AWAY_STATE["ipAt"] = time.time()
                    try:
                        duck(m.group(1), AWAY["token"], ip="")
                        AWAY_STATE.update(ip="ok", ipErr="")
                    except AcmeError as e:
                        AWAY_STATE.update(ip="error", ipErr=str(e))
                if not AWAY_STATE["busy"] and (not AWAY_SRV["ctx"] or AWAY_STATE["until"] - time.time() < 30 * 86400) \
                        and time.time() - AWAY_STATE.get("tried", 0) > (6 * 3600 if AWAY_STATE["cert"] == "error" else 600):
                    AWAY_STATE["tried"] = time.time()
                    get_cert()
        except Exception:
            pass
        time.sleep(20)


def ts_ips():
    return [ip for ip in lan_ips() if ip.startswith("100.") and 64 <= int(ip.split(".")[1]) <= 127]


def away_info():
    on = bool(AWAY.get("on"))
    out = {"on": on, "mode": AWAY.get("mode") or "", "domain": AWAY.get("domain") or "", "port": int(AWAY.get("port") or 8443),
           "hasToken": bool(AWAY.get("token")), "hasPw": bool(AWAY.get("pw")), "boot": bool(AWAY.get("boot")), "ts": ts_ips(),
           "home": [ip for ip in lan_ips() if ip not in ts_ips()], "cert": AWAY_STATE["cert"], "certErr": AWAY_STATE["certErr"],
           "until": AWAY_STATE["until"], "ip": AWAY_STATE["ip"], "ipErr": AWAY_STATE["ipErr"], "listening": bool(AWAY_SRV["srv"]),
           "flatpak": bool(os.environ.get("FLATPAK_ID")), "canBoot": bool(os.environ.get("APPIMAGE"))}
    if on and AWAY.get("mode") == "domain" and AWAY_SRV["srv"]:
        base = "https://%s%s" % (AWAY["domain"], "" if AWAY_SRV["port"] == 443 else ":%d" % AWAY_SRV["port"])
        out.update(url=base, link=base + "/pair/" + AWAY["secret"])
    if on and AWAY.get("mode") == "tailscale" and PHONE.get("on") and LAN["port"]:
        ts = ts_ips()
        if ts:
            out["link"] = "http://%s:%d/pair/%s" % (ts[0], LAN["port"], PHONE["secret"])
    return out


def away_set(req):
    """Turn it on or off, or change its details. Call with the lock held."""
    if req.get("op") == "boot":
        AWAY["boot"] = bool(req.get("boot"))
        save_away()
        autostart(AWAY["boot"] and bool(AWAY.get("on")))
        return 200, away_info()
    if not req.get("on"):
        AWAY["on"] = False
        AWAY["secret"] = ""        # every device has to pair or sign in again next time
        away_stop()
        save_away()
        autostart(False)
        return 200, away_info()
    mode = req.get("mode")
    if mode not in ("tailscale", "domain"):
        return 400, {"error": "Choose Tailscale or your own address."}
    pw = str(req.get("password") or "")
    if pw and len(pw) < 8:
        return 400, {"error": "The library password needs at least 8 characters."}
    if mode == "domain":
        dom = str(req.get("domain") or "").strip().lower().rstrip(".")
        dom = re.sub(r"^https?://", "", dom).split("/")[0].split(":")[0]
        if dom and "." not in dom:
            dom += ".duckdns.org"
        if not DOMAIN_RE.match(dom):
            return 400, {"error": "Enter your DuckDNS name, like yourname.duckdns.org."}
        tok = str(req.get("token") or "").strip()
        if tok and not re.match(r"^[0-9a-fA-F-]{20,60}$", tok):
            return 400, {"error": "That doesn't look like a DuckDNS token. Copy it from the top of duckdns.org."}
        if not tok and not (AWAY.get("token") and dom == AWAY.get("domain")):
            return 400, {"error": "Paste your DuckDNS token."}
        try:
            port = int(req.get("port") or 8443)
        except (TypeError, ValueError):
            port = 0
        if not (port == 443 or 1024 < port < 65536) or port in (PORT, LAN["port"]):
            return 400, {"error": "Choose a port between 1025 and 65535 (or 443)."}
        if not pw and not AWAY.get("pw"):
            return 400, {"error": "Choose a library password, so you can sign in from anywhere."}
        changed = dom != AWAY.get("domain") or (tok and tok != AWAY.get("token"))
        if port != AWAY.get("port") or changed:
            away_stop()
        AWAY.update(domain=dom, port=port)
        if tok:
            AWAY["token"] = tok
        if changed:
            AWAY.pop("certFor", None)
            AWAY_SRV["ctx"] = None
            AWAY_STATE.update(cert="", certErr="", until=0, ip="", ipAt=0, tried=0)
    else:
        if not PHONE.get("on"):
            PHONE["on"] = True
            if not lan_start():
                PHONE["on"] = False
                return 500, {"error": "Couldn't open a connection for your devices on this computer."}
            save_phone()
        away_stop()
    if pw:
        if AWAY.get("pw") and not pin_ok(AWAY["pw"], pw):
            AWAY["secret"] = ""    # a new password signs out every device that used the old one
        AWAY["pw"] = pin_hash(pw)
        SIGNIN_FAILS.update(n=0, until=0)
    AWAY.update(on=True, mode=mode)
    if not AWAY.get("secret"):
        AWAY["secret"] = secrets.token_urlsafe(24)
    if "boot" in req:
        AWAY["boot"] = bool(req.get("boot"))
    save_away()
    autostart(bool(AWAY.get("boot")))
    if mode == "domain":
        if away_ctx_load():
            away_start()
        else:
            AWAY_STATE.update(tried=0)   # away_tick gets the certificate in the background
    return 200, away_info()


def autostart(on):
    """Start Storytime (without a window) when you log in, so your library is there when you're out."""
    d = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "autostart")
    fp = os.path.join(d, "storytime.desktop")
    exe = os.environ.get("APPIMAGE")
    if not on or not exe:
        try:
            os.remove(fp)
        except OSError:
            pass
        return
    try:
        os.makedirs(d, exist_ok=True)
        with open(fp, "w") as f:
            f.write("[Desktop Entry]\nType=Application\nName=Storytime\nComment=Keeps your library reachable away from home\n"
                    "Exec=\"%s\" --no-window\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\n" % exe)
    except OSError:
        pass


SIGNIN_TEXT = {
    "en": ["Library password", "Sign in", "That password isn’t right.", "Too many tries. Wait a minute, then try again.", "Open your Storytime library from anywhere."],
    "es": ["Contraseña de la biblioteca", "Entrar", "Esa contraseña no es correcta.", "Demasiados intentos. Espera un minuto y vuelve a intentarlo.", "Abre tu biblioteca de Storytime desde cualquier lugar."],
    "ru": ["Пароль библиотеки", "Войти", "Неверный пароль.", "Слишком много попыток. Подождите минуту и попробуйте снова.", "Откройте свою библиотеку Storytime откуда угодно."],
    "fr": ["Mot de passe de la bibliothèque", "Se connecter", "Ce mot de passe n’est pas le bon.", "Trop d’essais. Attendez une minute, puis réessayez.", "Ouvrez votre bibliothèque Storytime de n’importe où."],
    "de": ["Bibliothekspasswort", "Anmelden", "Das Passwort stimmt nicht.", "Zu viele Versuche. Warte eine Minute und versuche es dann erneut.", "Öffne deine Storytime-Bibliothek von überall."],
    "pt": ["Senha da biblioteca", "Entrar", "Essa senha não está certa.", "Tentativas demais. Espere um minuto e tente de novo.", "Abra sua biblioteca do Storytime de qualquer lugar."],
    "it": ["Password della libreria", "Accedi", "La password non è corretta.", "Troppi tentativi. Aspetta un minuto e riprova.", "Apri la tua libreria Storytime da qualsiasi luogo."],
    "ja": ["ライブラリのパスワード", "ログイン", "パスワードが違います。", "試行回数が多すぎます。1分待ってからもう一度お試しください。", "どこからでも Storytime のライブラリを開けます。"],
    "zh": ["书库密码", "登录", "密码不正确。", "尝试次数过多。请等一分钟后再试。", "随时随地打开你的 Storytime 书库。"],
    "ko": ["서재 비밀번호", "로그인", "비밀번호가 맞지 않아요.", "시도가 너무 많아요. 1분 뒤에 다시 해 보세요.", "어디서든 Storytime 서재를 열어요."],
    "pl": ["Hasło biblioteki", "Zaloguj się", "To hasło jest nieprawidłowe.", "Zbyt wiele prób. Odczekaj minutę i spróbuj ponownie.", "Otwieraj swoją bibliotekę Storytime z dowolnego miejsca."],
    "nl": ["Bibliotheekwachtwoord", "Inloggen", "Dat wachtwoord klopt niet.", "Te veel pogingen. Wacht een minuut en probeer het opnieuw.", "Open je Storytime-bibliotheek waar je ook bent."],
}


class AwayH(H):
    """Your library at your own web address: HTTPS only, for devices that paired or signed in."""
    lan = True

    def setup(self):
        self.request.settimeout(30)
        self.request.do_handshake()   # here, in this connection's own thread, so a slow one can't hold up the rest
        super().setup()

    def _ok_host(self):
        port = AWAY_SRV["port"]
        host = (self.headers.get("Host", "") or "").lower()
        dom = AWAY.get("domain") or ""
        return bool(dom) and host in ((dom,) if port == 443 else ()) + ("%s:%d" % (dom, port),)

    def _pair_secret(self):
        return AWAY.get("secret") if AWAY.get("on") and AWAY.get("mode") == "domain" else ""

    def _pair_cookie(self):
        return "sta_%d" % AWAY_SRV["port"]

    def _who_name(self):
        return "stw_%d" % AWAY_SRV["port"]

    def _secure(self):
        return "; Secure"

    def _authed(self):
        s = self._pair_secret()
        v = self._cookie(self._pair_cookie())
        return bool(s) and bool(v) and secrets.compare_digest(v, s)

    def _sign(self, i):
        for part in (self.headers.get("Accept-Language") or "").lower().split(","):
            code = part.strip()[:2]
            if code in SIGNIN_TEXT:
                return SIGNIN_TEXT[code][i]
        return SIGNIN_TEXT["en"][i]

    def _signin_page(self, msg=""):
        page = ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Storytime</title>'
                '<link rel="icon" href="/icon.png"><body style="font:17px system-ui;margin:0;min-height:100vh;display:grid;place-items:center;background:#f6efe6;color:#2a1d14">'
                '<form method="post" action="/signin" style="display:grid;gap:12px;padding:28px;max-width:22em;width:88vw;background:#fff;border-radius:16px;box-shadow:0 6px 30px #0002">'
                '<h1 style="margin:0;font:700 28px Georgia,serif">Storytime</h1><p style="margin:0;color:#6b5a4c">%s</p>'
                '<label for="pw" style="font-weight:600">%s</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus '
                'style="font:inherit;padding:10px 12px;border:1px solid #c9b8a6;border-radius:10px">'
                '%s<button style="font:inherit;font-weight:600;padding:10px;border:0;border-radius:10px;background:#7b2335;color:#fff">%s</button></form></body>'
                % (self._sign(4), self._sign(0), ('<p role="alert" style="margin:0;color:#a3202a">%s</p>' % msg) if msg else "", self._sign(1)))
        return page

    def do_GET(self):
        if not self._ok_host():
            return self._send(403, "")
        p = urlparse(self.path).path
        if p == "/signin" or (p in ("/", "/index.html") and not self._authed()):
            return self._send(200, self._signin_page(), "text/html; charset=utf-8", {"X-Frame-Options": "DENY"})
        return super().do_GET()

    def do_POST(self):
        if not self._ok_host():
            return self._send(403, "")
        if urlparse(self.path).path != "/signin":
            return super().do_POST()
        n = int(self.headers.get("Content-Length") or 0)
        pw = parse_qs(self.rfile.read(min(n, 4096)).decode(errors="replace")).get("password", [""])[0] if 0 < n else ""
        now = time.time()
        with signin_lock:
            if SIGNIN_FAILS["until"] > now:
                return self._send(429, self._signin_page(self._sign(3)), "text/html; charset=utf-8")
            ok = bool(AWAY.get("pw") and self._pair_secret() and pin_ok(AWAY["pw"], pw))
            if not ok:
                if now - SIGNIN_FAILS["first"] > 600:
                    SIGNIN_FAILS.update(n=0, first=now)
                SIGNIN_FAILS["n"] += 1
                if SIGNIN_FAILS["n"] >= 5:
                    SIGNIN_FAILS["until"] = now + min(3600, 60 * 2 ** (SIGNIN_FAILS["n"] - 5))
            else:
                SIGNIN_FAILS.update(n=0, until=0)
        if not ok:
            time.sleep(1)   # a little slower for guessing, without holding anyone else up
            return self._send(403, self._signin_page(self._sign(2)), "text/html; charset=utf-8")
        return self._send(303, "", "text/plain", {"Location": "/", "Set-Cookie": "%s=%s; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax; Secure" % (self._pair_cookie(), self._pair_secret())})


def main():
    global last_ping, PORT
    if "--install" in sys.argv or "--uninstall" in sys.argv:
        install_menu(remove="--uninstall" in sys.argv)
        return
    if "--browser" in sys.argv:
        i = sys.argv.index("--browser")
        if i + 1 < len(sys.argv):
            save_browser(sys.argv[i + 1])
    link = lambda: "http://127.0.0.1:%d/?t=%s" % (PORT, TOKEN)
    rb = running_build()
    if rb is not None and rb != BUILD:
        stop_old_copy()  # an older (or newer) version is still running: this one takes over
        rb = running_build()
    if rb is not None:
        if "--no-window" not in sys.argv:
            open_window(link())
        return
    # our port, or the next free one if something else (or another user) holds it
    srv = None
    for _ in range(60):
        try:
            srv = Server(("127.0.0.1", PORT), H)
            break
        except OSError:
            PORT = PORT + 1 if PORT < 49999 else 47321
    if srv is None:
        print("Storytime couldn't start: no free connection on this computer.", file=sys.stderr)
        return
    with open(PORT_FILE, "w") as f:
        f.write(str(PORT))
    url = link()
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    if PHONE.get("on"):
        lan_start()
    if AWAY.get("on") and AWAY.get("mode") == "domain" and away_ctx_load():
        away_start()
    threading.Thread(target=away_tick, daemon=True).start()
    if "--no-window" not in sys.argv:
        open_window(url)
    last_ping = time.time() + 60  # time to start the browser
    while True:
        time.sleep(5)
        # while your library is reachable away from home, Storytime keeps running with its window closed
        if "--no-window" not in sys.argv and time.time() - last_ping > 75 and not AWAY.get("on"):
            srv.shutdown()
            return


if __name__ == "__main__":
    main()
