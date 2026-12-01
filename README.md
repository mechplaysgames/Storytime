# Storytime

A personal book catalog: track reading progress by pages or percent, rate books in quarter stars, keep thoughts tied to where you were in the book, and see your reading on a calendar of covers. It also has TBR and Interested shelves, Top 5 lists, yearly stats, authors and publishers with bibliographies, Discover lists, recommendations, a cover library, and animated themes (Beach, Forest, Mountains, Volcano, Patio, Campfire, Galaxy), each with a day and night version.

**Reading:** attach an EPUB or text file to any book and read it right in the app. You can pick from nine fonts and set the text size, line spacing and margins. Text can be justified or ragged, with optional hyphenation and indented or spaced paragraphs. Layouts are one page, two pages side by side, auto or continuous scroll, and the page can be paper, sepia, gray, night or match the theme, with a brightness control. There's also a table of contents, full-text search, bookmarks, highlights in four colours with notes, footnotes that open in place, and read-aloud. A reading-speed estimate shows the time left in the chapter and the book, and your place is saved and synced, updating your progress and reading calendar as you go. EPUBs with DRM can't be opened.

It runs three ways from one page:

| | Where your library lives | Online lookups |
|---|---|---|
| **Claude artifact** (`web/index.html`) | your Claude account | via the Parallel connector and Claude |
| **Linux AppImage** (`dist/Storytime-x86_64.AppImage`) | `~/.local/share/home-library` | direct (Open Library, Google Books, Wikipedia) |
| **Windows app** (`dist/Storytime.exe`) | `%LOCALAPPDATA%\HomeLibrary` | direct |

Move a library between them with **More → Back up or restore**.

(The app was first called Home Library; its data folders and backup format keep that name, so existing libraries and backups carry over.)

## Running the desktop apps

**Linux:** make the AppImage executable (`chmod +x Storytime-x86_64.AppImage`) and run it. It needs Python 3 and FUSE (standard on most desktops, including Bazzite). The library opens in an app window of Chrome, Chromium, Brave, Edge or Vivaldi if one is installed (also as a Flatpak), otherwise in your default browser.

**Windows 10/11 (64-bit):** run `Storytime.exe`. It opens in an Edge app window. The program isn't code-signed, so the first time Windows shows "Windows protected your PC": choose **More info → Run anyway**.

Both keep a dated copy of the library each day (the last 7) in a `daily-backups` folder next to it, and quit on their own about a minute after the window closes. Each user account on a computer gets its own separate library, locked to that account.

## How it's built

```
web/index.html        the app (single page; the Claude artifact)
web/blank.html        the shareable blank copy: every person gets a private library
                      (tools/make_blank.py web/index.html web/curated.json web/blank.html)
web/curated.json      the built-in Discover lists
linux/AppDir/         AppImage contents: AppRun, .desktop, icon,
  usr/share/home-library/server.py   local server (storage, images, web lookups)
  usr/share/home-library/shim.js     gives the page the services it has inside Claude
windows/              the same local server in Go, with the page embedded
tools/make_standalone.py   web/index.html → desktop page
tools/mksqfs.py            small SquashFS writer + AppImage assembly
tools/appimage-runtime-x86_64   AppImage type-2 runtime (MIT, github.com/AppImage/type2-runtime)
build.sh              builds dist/ — needs python3 and Go 1.22+, no network
```

The desktop apps run a small server on `127.0.0.1` only. A private per-user token (set as a cookie when the app opens its window) is required for the library's data, images and web lookups, so other accounts on the same computer can't read it.

Rebuild after changing `web/index.html`:

```sh
./build.sh
```
