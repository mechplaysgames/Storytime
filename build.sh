#!/bin/sh
# Builds the desktop apps into dist/. Needs: python3, go (1.22+). No network needed.
# To bundle the fonts, run `python3 tools/fetch_fonts.py fonts` once first (needs network).
#
#   ./build.sh          Linux AppImage and Windows exe (from any OS)
#   ./build.sh desktop  Linux app with its own window, as Storytime-Desktop-x86_64.AppImage
#                       (needs Node and npm, and internet the first time)
#   ./build.sh desktop-mac  (on a Mac) the same with its own window, as Storytime-Desktop-macOS.dmg
#   ./build.sh desktop-update FILE   put the newest Storytime into an existing Desktop AppImage
#   ./build.sh mac      macOS app as a .dmg (on a Mac: needs Pillow, plus lipo, codesign
#                       and hdiutil, which come with macOS and its command line tools)
set -e
cd "$(dirname "$0")"
target="${1:-default}"
mkdir -p dist

# the page is edited as pieces in web/src; join them into web/index.html first
python3 tools/join.py

# the desktop page, with the fonts if they were fetched, goes into the server (windows/, in Go: the same
# server runs every desktop app, and carries the page, its bridge web/shim.js and the fonts inside it)
mkdir -p windows/web
python3 tools/make_standalone.py web/index.html windows/web/index.html fonts
rm -rf windows/web/fonts
mkdir -p windows/web/fonts
if [ -f fonts/ui.css ]; then
  cp fonts/* windows/web/fonts/
else
  echo "no bundled fonts" > windows/web/fonts/none.txt   # go:embed needs at least one file
fi
cp web/shim.js web/sw.js web/icon.png windows/web/

if [ "$target" = "desktop-update" ]; then
  # Put the newest Storytime into an existing Desktop AppImage without rebuilding Electron
  # (no internet needed): ./build.sh desktop-update path/to/Storytime-Desktop-x86_64.AppImage
  src="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
  tmp=$(mktemp -d)
  (cd windows && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$tmp/storytime-server" .)
  (cd "$tmp" && "$src" --appimage-extract >/dev/null)
  cp "$tmp/storytime-server" "$tmp/squashfs-root/resources/storytime-server"
  # the window code (main.js) and version live in app.asar; refresh them too
  python3 - "$tmp" <<'PY'
import json, sys, subprocess
t = sys.argv[1]
sys.path.insert(0, 'tools'); import asar_put as a
h, b = a.read(t + '/squashfs-root/resources/app.asar')
n = dict(a.files(h))['package.json']; o = int(n['offset'])
pk = json.loads(b[o:o + n['size']]); pk['version'] = json.load(open('linux/desktop/package.json'))['version']
open(t + '/package.json', 'w').write(json.dumps(pk, indent=2))
PY
  python3 tools/asar_put.py "$tmp/squashfs-root/resources/app.asar" main.js=linux/desktop/main.js package.json="$tmp/package.json" >/dev/null
  python3 tools/mksqfs.py "$tmp/squashfs-root" tools/appimage-runtime-x86_64 dist/Storytime-Desktop-x86_64.AppImage \
    "gh-releases-zsync|mechplaysgames|Storytime|latest|Storytime-Desktop-x86_64.AppImage.zsync"
  rm -rf "$tmp"
  echo "Updated dist/Storytime-Desktop-x86_64.AppImage"
  exit 0
fi

if [ "$target" = "desktop" ]; then
  # Linux app with its own window (Electron around the same local server). Needs Node and npm.
  (cd windows && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o ../linux/desktop/server/storytime-server .)
  (cd linux/desktop && npm install --no-audit --no-fund && npx electron-builder --linux AppImage --publish never)
  cp linux/desktop/dist/Storytime-Desktop-x86_64.AppImage dist/
  echo "Built dist/Storytime-Desktop-x86_64.AppImage"
  exit 0
fi

if [ "$target" = "desktop-mac" ]; then
  # Mac app with its own window (Electron around the same local server), for Apple Silicon and Intel.
  # Needs a Mac, Node and npm; signed ad hoc, like the small Mac app.
  if [ "$(uname)" != "Darwin" ]; then echo "The Mac desktop app has to be built on a Mac. GitHub's release build does this." >&2; exit 1; fi
  (cd windows && GOOS=darwin GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o ../linux/desktop/server/storytime-server-arm64 .)
  (cd windows && GOOS=darwin GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o ../linux/desktop/server/storytime-server-amd64 .)
  lipo -create -output linux/desktop/server/storytime-server linux/desktop/server/storytime-server-arm64 linux/desktop/server/storytime-server-amd64
  rm linux/desktop/server/storytime-server-arm64 linux/desktop/server/storytime-server-amd64
  # the Mac icon file, made from the 256-pixel icon (electron-builder won't scale up a PNG); needs Pillow
  python3 -c "import sys; sys.path.insert(0, 'tools'); from make_macapp import icns; open('linux/desktop/icon.icns', 'wb').write(icns('linux/desktop/icon.png'))"
  (cd linux/desktop && npm install --no-audit --no-fund && npx electron-builder --mac dmg --universal --publish never)
  cp linux/desktop/dist/Storytime-Desktop-macOS.dmg dist/
  echo "Built dist/Storytime-Desktop-macOS.dmg"
  exit 0
fi

if [ "$target" = "mac" ]; then
  if [ "$(uname)" != "Darwin" ]; then
    echo "The Mac app has to be signed and packaged on a Mac. GitHub's release build does this." >&2
    exit 1
  fi
  version=$(sed -n "s/^const APP_VERSION='\([^']*\)'.*/\1/p" web/index.html)
  tmp=$(mktemp -d)
  # the Go server (in windows/) builds for both kinds of Mac; lipo joins them into one file
  (cd windows && GOOS=darwin GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$tmp/st-arm64" .)
  (cd windows && GOOS=darwin GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$tmp/st-amd64" .)
  lipo -create -output "$tmp/Storytime" "$tmp/st-arm64" "$tmp/st-amd64"
  mkdir -p "$tmp/dmg"
  python3 tools/make_macapp.py "$tmp/Storytime" web/icon.png "$version" "$tmp/dmg"
  # an ad-hoc signature: free, and enough for Apple Silicon Macs to run it
  codesign --force --deep --sign - "$tmp/dmg/Storytime.app"
  codesign --verify --deep --strict "$tmp/dmg/Storytime.app"
  ln -s /Applications "$tmp/dmg/Applications"
  rm -f dist/Storytime-macOS.dmg
  hdiutil create -volname Storytime -srcfolder "$tmp/dmg" -ov -format UDZO dist/Storytime-macOS.dmg >/dev/null
  rm -rf "$tmp"
  echo "Built dist/Storytime-macOS.dmg"
  exit 0
fi

# Linux AppImage: the server and the browser you have (linux/AppDir/AppRun opens a window of its own in it)
tmp=$(mktemp -d)
cp -a linux/AppDir "$tmp/AppDir"
mkdir -p "$tmp/AppDir/usr/bin"
(cd windows && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$tmp/AppDir/usr/bin/storytime-server" .)
python3 tools/mksqfs.py "$tmp/AppDir" tools/appimage-runtime-x86_64 dist/Storytime-x86_64.AppImage \
  "gh-releases-zsync|mechplaysgames|Storytime|latest|Storytime-x86_64.AppImage.zsync"
# .zsync file for delta updates (Gear Lever, AppImageUpdate), when zsyncmake is installed
if command -v zsyncmake >/dev/null 2>&1; then
  (cd dist && zsyncmake -u Storytime-x86_64.AppImage -o Storytime-x86_64.AppImage.zsync Storytime-x86_64.AppImage)
fi
rm -rf "$tmp"
# .deb packages for Debian, Ubuntu and Chromebooks (Intel and ARM)
version=$(grep -o "APP_VERSION='[0-9.]*'" web/src/js/18-settings.js | grep -o "[0-9][0-9.]*")
tmp=$(mktemp -d)
for arch in amd64 arm64; do
  (cd windows && GOOS=linux GOARCH=$arch CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$tmp/storytime-server-$arch" .)
  python3 tools/make_deb.py "$tmp/storytime-server-$arch" $arch "$version" dist/Storytime-$arch.deb
done
rm -rf "$tmp"
# Windows exe (cross-compiled)
(cd windows && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H=windowsgui -s -w" -o ../dist/Storytime.exe .)
echo "Built dist/Storytime-x86_64.AppImage, dist/Storytime-amd64.deb, dist/Storytime-arm64.deb and dist/Storytime.exe"
