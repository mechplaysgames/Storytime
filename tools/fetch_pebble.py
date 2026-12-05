#!/usr/bin/env python3
"""Download Pebble, Let's Encrypt's test server, and its stand-in DNS server, for tests/test_away.py.

usage: python3 tools/fetch_pebble.py DIR      then: PEBBLE=DIR/pebble PEBBLE_CHALL=DIR/pebble-challtestsrv
Linux x86-64 only (what the tests run on). Each download is checked against its known SHA-256.
"""
import hashlib, io, os, sys, tarfile, urllib.request
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

VERSION = "v2.6.0"
FILES = {
    "pebble": ("pebble-linux-amd64.tar.gz", "ce5d87e1f674934c134b7cbcbc468e3df420994a17e77bdbf7aec611e2d373b9"),
    "pebble-challtestsrv": ("pebble-challtestsrv-linux-amd64.tar.gz", "6ee564612600963a4dba11776f1f7127d1ac5dfe905b88a6ddd562908c88ef7b"),
}


def main():
    dest = sys.argv[1] if len(sys.argv) > 1 else "pebble"
    os.makedirs(dest, exist_ok=True)
    for name, (asset, want) in FILES.items():
        url = "https://github.com/letsencrypt/pebble/releases/download/%s/%s" % (VERSION, asset)
        data = urllib.request.urlopen(url, timeout=60).read()
        got = hashlib.sha256(data).hexdigest()
        if got != want:
            sys.exit("%s: checksum %s, expected %s" % (asset, got, want))
        with tarfile.open(fileobj=io.BytesIO(data)) as t:
            m = [x for x in t.getmembers() if x.isfile() and os.path.basename(x.name) == name][0]
            out = os.path.join(dest, name)
            with open(out, "wb") as f:
                f.write(t.extractfile(m).read())
            os.chmod(out, 0o755)
        print("got", out)


if __name__ == "__main__":
    main()
