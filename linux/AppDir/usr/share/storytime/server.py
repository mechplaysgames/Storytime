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
from urllib.parse import urlparse, parse_qs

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


def save_db():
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
                if PHONE.get("on") and PHONE.get("secret") and secrets.compare_digest(p[6:], PHONE["secret"]):
                    return self._send(302, "", "text/plain", {"Location": "/", "Set-Cookie": "stl_%d=%s; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax" % (LAN["port"], PHONE["secret"])})
                return self._send(403, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Storytime</title><body style="font:17px system-ui;margin:2em;max-width:30em">' + self._text(0) + '</body>', "text/html; charset=utf-8")
            if p in ("/api/library", "/api/backups", "/api/update", "/api/phone"):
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
            fp = os.path.join(BLOBS, bid)
            if not os.path.exists(fp):
                return self._send(404, "")
            ct = "application/octet-stream"
            meta = fp + ".type"
            if os.path.exists(meta):
                ct = open(meta).read().strip() or ct
            return self._send_file(fp, ct, "max-age=31536000, immutable")
            return
        if not self._api_ok():
            return self._send(403, "")
        if p == "/api/ping":
            last_ping = time.time()
            with lock:
                fresh()
                return self._send(200, json.dumps({"build": BUILD, "ext": EXT}))
        if p == "/api/db":
            with lock:
                fresh()
                return self._send(200, json.dumps({k: v for k, v in DB.items() if k != SYNC}, ensure_ascii=False))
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
            with lock:
                fresh()  # changes synced in from another computer come first; ours go on top
                for op in ops if isinstance(ops, list) else [ops]:
                    path = str(op.get("path", ""))
                    if not path or len(path) > 600 or path == SYNC:
                        continue
                    now = int(time.time() * 1000)
                    t = op.get("t") if isinstance(op.get("t"), int) and 0 < op.get("t") < now else now
                    # a change made earlier (offline, on a phone) than the one already here doesn't overwrite it
                    if (DB.get(SYNC, {}).get(path) or [0])[0] > t:
                        continue
                    if op.get("op") == "delete":
                        DB.pop(path, None)
                        stamp(path, True, t)
                    elif op.get("op") == "set":
                        DB[path] = op.get("data")
                        stamp(path, False, t)
                save_db()
            return self._send(200, "{}")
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
        m = re.match(r"^(\d+\.\d+\.\d+\.\d+|[A-Za-z0-9-]+\.local):(\d+)$", host)
        return bool(m) and int(m.group(2)) == LAN["port"]

    def _authed(self):
        c = SimpleCookie()
        try:
            c.load(self.headers.get("Cookie", ""))
        except Exception:
            return False
        m = c.get("stl_%d" % LAN["port"])
        return bool(PHONE.get("on")) and bool(PHONE.get("secret")) and bool(m) and secrets.compare_digest(m.value, PHONE["secret"])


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
    if "--no-window" not in sys.argv:
        open_window(url)
    last_ping = time.time() + 60  # time to start the browser
    while True:
        time.sleep(5)
        if "--no-window" not in sys.argv and time.time() - last_ping > 75:
            srv.shutdown()
            return


if __name__ == "__main__":
    main()
