#!/bin/sh
# Builds both desktop apps into dist/. Needs: python3, go (1.22+). No network needed.
# To bundle the fonts, run `python3 tools/fetch_fonts.py fonts` once first (needs network).
set -e
cd "$(dirname "$0")"
mkdir -p dist
python3 tools/make_standalone.py web/index.html linux/AppDir/usr/share/storytime/index.html fonts
rm -rf linux/AppDir/usr/share/storytime/fonts windows/web/fonts
mkdir -p windows/web/fonts
if [ -f fonts/ui.css ]; then
  cp -r fonts linux/AppDir/usr/share/storytime/fonts
  cp fonts/* windows/web/fonts/
else
  echo "no bundled fonts" > windows/web/fonts/none.txt   # go:embed needs at least one file
fi
cp linux/AppDir/usr/share/storytime/index.html windows/web/index.html 2>/dev/null || { mkdir -p windows/web; cp linux/AppDir/usr/share/storytime/index.html windows/web/index.html; }
cp linux/AppDir/usr/share/storytime/shim.js linux/AppDir/usr/share/storytime/icon.png windows/web/
# Linux AppImage
python3 tools/mksqfs.py linux/AppDir tools/appimage-runtime-x86_64 dist/Storytime-x86_64.AppImage \
  "gh-releases-zsync|mechplaysgames|Storytime|latest|Storytime-x86_64.AppImage.zsync"
# .zsync file for delta updates (Gear Lever, AppImageUpdate), when zsyncmake is installed
if command -v zsyncmake >/dev/null 2>&1; then
  (cd dist && zsyncmake -u Storytime-x86_64.AppImage -o Storytime-x86_64.AppImage.zsync Storytime-x86_64.AppImage)
fi
# Windows exe (cross-compiled)
(cd windows && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H=windowsgui -s -w" -o ../dist/Storytime.exe .)
echo "Built dist/Storytime-x86_64.AppImage and dist/Storytime.exe"
