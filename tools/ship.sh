#!/bin/sh
# Check, commit, push and build a change in one go.
#
#   tools/ship.sh "What changed"            join the page, run the tests, commit, push, build dist/
#   tools/ship.sh --no-push "What changed"  the same, but leave the commit here
#   tools/ship.sh --check                   only join and test (nothing is committed)
#
# Set STORYTIME_DESKTOP_BASE to an existing Storytime-Desktop-x86_64.AppImage to also refresh the
# Desktop AppImage with this build (./build.sh desktop-update, no internet needed); without it only
# the plain AppImage and the Windows app are built.
# Releases themselves are made on GitHub (see "Making a release" in CONTRIBUTING.md); this script never
# tags or publishes anything.
set -e
cd "$(dirname "$0")/.."

push=1
case "$1" in
  --check) check_only=1 ;;
  --no-push) push=0; shift ;;
esac
msg="$1"
if [ -z "$check_only" ] && [ -z "$msg" ]; then
  sed -n '2,12p' "$0"; exit 2
fi

echo "== joining web/src into web/index.html"
python3 tools/join.py
python3 tools/make_blank.py web/index.html web/curated.json web/blank.html
# a stray replacement character or byte-order mark means a file was mangled on the way in
python3 - <<'EOF'
for f in ('web/index.html', 'web/blank.html'):
    s = open(f, encoding='utf-8').read()
    assert '�' not in s and '﻿' not in s, f + ' has a broken character in it'
EOF
python3 tools/join.py --check

echo "== tests"
node --test tests/*.test.mjs 2>&1 | grep -E "^# (pass|fail)"
node --test tests/*.test.mjs >/dev/null 2>&1 || { echo "page tests failed: node --test tests/*.test.mjs"; exit 1; }
python3 -m unittest discover -s tests -q
(cd windows && go vet ./... && go test ./... >/dev/null) && echo "go: ok"

[ -n "$check_only" ] && { echo "== all good (nothing committed)"; exit 0; }

echo "== commit"
git add -A
git commit -q -m "$msg"
git log --oneline -1
if [ "$push" = 1 ]; then git push -q; fi

echo "== build"
sh build.sh > /tmp/storytime-build.log 2>&1 || { echo "build failed: see /tmp/storytime-build.log"; exit 1; }
if [ -n "$STORYTIME_DESKTOP_BASE" ]; then
  sh build.sh desktop-update "$STORYTIME_DESKTOP_BASE" > /tmp/storytime-desktop.log 2>&1 \
    || { echo "Desktop build failed: see /tmp/storytime-desktop.log"; exit 1; }
fi
(cd dist && sha256sum ./*.AppImage ./*.exe 2>/dev/null)
