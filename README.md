# Storytime

**A home for every book you own, read, lend or want: a catalog, reading tracker and e-reader in one.**

![Storytime's library page](docs/library.png)

## Download

Get the latest version from **[Releases](https://github.com/mechplaysgames/Storytime/releases/latest)**:

| | Download | Needs |
|---|---|---|
| **Linux** | `Storytime-x86_64.AppImage` | Python 3 and FUSE. Both are standard on most desktops, including Ubuntu, Fedora, Bazzite and SteamOS desktop mode. |
| **Windows 10/11** | `Storytime.exe` | Nothing. It opens in Microsoft Edge, which comes with Windows. |

No installer is needed. Your library is stored on your computer, not online.

**Linux:** make the file executable, then double-click it, or run `chmod +x Storytime-x86_64.AppImage && ./Storytime-x86_64.AppImage`. It opens in an app window if you have Chrome, Chromium, Brave, Edge or Vivaldi, including Flatpak versions, and in your default browser otherwise. To add it to your app menu, use [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) or AppImageLauncher.

**Windows:** the app isn't code-signed yet, so the first time you run it Windows shows *"Windows protected your PC"*. Choose **More info → Run anyway**.

Each download's SHA-256 checksum is in `SHA256SUMS.txt` on the release page.

## What it does

### Catalog and reading tracker
- **Statuses:** reading, to be read, interested, read, on the shelf, wishlist, lent out and didn't finish.
- **Progress** by pages or percentage, with a **reading calendar** that shows covers on the days you read.
- **Quarter-star ratings**, and **thoughts** that remember how far into the book you were.
- **Top 5 lists**, all-time and per year, and **yearly stats** for books and pages read.
- **A list or a grid of covers**, with search, genre filter and sort.
- **Authors and publishers.** Author pages show bibliographies and details filled in automatically. "King, Stephen" and "Stephen King" are understood as the same author.
- **Adding books:** type them in, drop in ebook files, paste a list, or search online. Details, genres and covers are filled in for you.
- **Discover lists**, recommendations, and a cover library.

![Books as a grid of covers](docs/covers.png)

### Built-in e-reader
Attach an EPUB or text file to any book, or just drop the file onto the app, and read it right there.

- **Text:** nine fonts, size, line spacing, margins, justification, hyphenation and paragraph style.
- **Layout:** one page, two pages side by side, or continuous scroll, with paper, sepia, gray or night page colours and a brightness control.
- **Navigation:** contents, full-text search, bookmarks, and footnotes that open in place.
- **Highlights** in four colours, with notes.
- **Read aloud**, using your computer's voices.
- **Time left** in the chapter and the book, based on how fast you read.
- **Your place is saved** and updates your progress and reading calendar.

PDF and Kindle files can be added to the catalog but not read in the app. DRM-protected books can't be opened.

![The reader in two-page mode](docs/reader.png)

### Make it yours
- **Rename** your library to anything you like.
- **Seven animated themes:** Beach, Forest, Mountains, Volcano, Patio, Campfire and Galaxy, each with day and night scenes. Or keep the plain Classic look.
- **Back up or restore** everything in one file.

![The Galaxy theme at night](docs/theme-galaxy.png)

## Your data and privacy

- The desktop apps keep your library on your computer:
  - **Linux:** `~/.local/share/home-library`
  - **Windows:** `%LOCALAPPDATA%\HomeLibrary`
- A dated copy is kept each day for a week.
- The app runs a small server that only your own computer can reach. A private key per user account keeps one person's library hidden from other accounts on the same computer.
- Lookups go to **Open Library**, **Google Books** and **Wikipedia**. Only what you search for or the books you add are sent.
- There are no accounts, no tracking and no analytics.

*(The data folders still use the app's original name, Home Library, so existing libraries carry over.)*

## A note on the Claude version

Storytime started as an app inside [Claude](https://claude.ai), and `web/index.html` still runs there. In that version, your library syncs through your Claude account, and a few features use Claude itself, such as recommendations and filling in details from Claude's own knowledge. The desktop apps hide those features and do everything else on their own.

## Building from source

Requires **Python 3** and **Go 1.22+**. No internet connection is needed.

```sh
./build.sh          # writes dist/Storytime-x86_64.AppImage and dist/Storytime.exe
```

```
web/index.html               the app: a single page
web/blank.html               a shareable Claude copy where each person gets a private library
web/curated.json             the built-in Discover lists
linux/AppDir/                AppImage contents: launcher, desktop entry, icon,
  usr/share/home-library/      server.py (local server) and shim.js (the page's bridge to it)
windows/                     the same local server in Go, with the page built in
tools/make_standalone.py     web/index.html → the desktop page
tools/make_blank.py          web/index.html → web/blank.html
tools/mksqfs.py              a small SquashFS writer and AppImage assembler
tools/appimage-runtime-x86_64   the AppImage type 2 runtime
```

Publishing a GitHub Release runs `.github/workflows/release.yml`, which builds both apps and attaches them to the release.

## License

[MIT](LICENSE). Notices for the AppImage runtime, data sources and fonts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). See the [CHANGELOG](CHANGELOG.md) for what's in each version.
