#!/bin/sh
# Builds both desktop apps into dist/. Needs: python3, go (1.22+). No network needed.
set -e
cd "$(dirname "$0")"
mkdir -p dist
python3 tools/make_standalone.py web/index.html linux/AppDir/usr/share/home-library/index.html
cp linux/AppDir/usr/share/home-library/index.html windows/web/index.html 2>/dev/null || { mkdir -p windows/web; cp linux/AppDir/usr/share/home-library/index.html windows/web/index.html; }
cp linux/AppDir/usr/share/home-library/shim.js linux/AppDir/usr/share/home-library/icon.png windows/web/
# Linux AppImage
python3 tools/mksqfs.py linux/AppDir tools/appimage-runtime-x86_64 dist/Home_Library-x86_64.AppImage
# Windows exe (cross-compiled)
(cd windows && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H=windowsgui -s -w" -o ../dist/HomeLibrary.exe .)
echo "Built dist/Home_Library-x86_64.AppImage and dist/HomeLibrary.exe"
