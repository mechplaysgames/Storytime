# Storytime

**Catalog, track and read your books.**

**[Website](https://mechplaysgames.github.io/Storytime/)** · **[Try the live demo](https://mechplaysgames.github.io/Storytime/demo/)** (no download needed) · **[Download](https://github.com/mechplaysgames/Storytime/releases/latest)**

Storytime keeps your whole reading life in one place, on your own computer. Catalog the books you own by scanning their barcodes or importing from Goodreads, StoryGraph or Calibre. Track what you're reading, rereads, goals and yearly stats. Follow series and favourite authors, with their full bibliographies and new releases. Read EPUBs, PDFs and comics in the built-in reader, listen to audiobooks, get free ebooks from Project Gutenberg, and bring in your Kindle and Kobo highlights. No account, no tracking, and it works offline.

![A short tour of Storytime: the library, searching, a book's details, the year in books, the calendar, what's new, the library in five languages and the Galaxy theme at night](docs/tour.webp)

![Storytime's Library page as a grid of covers: the stats on one line, the status tabs, the search and Filters bar, and the covers with ticks on finished books](docs/library.png)

## Download

Get the latest version from **[Releases](https://github.com/mechplaysgames/Storytime/releases/latest)**:

| | Download | Needs |
|---|---|---|
| **Linux** (opens in your browser, ~10 MB) | `Storytime-x86_64.AppImage` | FUSE, which is standard on most desktops, including Ubuntu, Fedora, Bazzite and SteamOS desktop mode. |
| **Linux** (its own window, ~100 MB) | `Storytime-Desktop-x86_64.AppImage` | FUSE. Everything else is built in. |
| **Linux** (Flatpak) | `Storytime-x86_64.flatpak` | Flatpak, with Flathub added (it fetches the shared runtime the first time). Bazzite and SteamOS have both already. |
| **Debian, Ubuntu, Chromebook** (opens in your browser, ~9 MB) | `Storytime-amd64.deb` (Intel/AMD) or `Storytime-arm64.deb` (ARM Chromebooks) | Nothing. On a Chromebook, turn on Linux first (Settings → About ChromeOS → Developers). |
| **Windows 10/11** | `Storytime.exe` | Nothing. It opens in Microsoft Edge, which comes with Windows. |
| **macOS 13 or later** (its own window, ~200 MB) | `Storytime-Desktop-macOS.dmg` | Nothing. Runs on Apple Silicon and Intel Macs, with its own window and Dock icon. |
| **macOS 12 or later** (small, ~10 MB) | `Storytime-macOS.dmg` | Nothing. It opens in its own window with Chrome, Edge or Brave, or in Safari. |

No installer is needed. Your library is stored on your computer, not online.

**Linux:** make the file executable, then double-click it, or run `chmod +x Storytime-x86_64.AppImage && ./Storytime-x86_64.AppImage`. It opens in an app window if you have Chrome, Chromium, Brave, Edge or Vivaldi, including Flatpak versions, and in your default browser otherwise. To use the Flatpak instead, add Storytime's own Flatpak repository once; then `flatpak update`, or your software centre, keeps it up to date:

```
flatpak remote-add --user --if-not-exists storytime https://mechplaysgames.github.io/Storytime/flatpak/storytime.flatpakrepo
flatpak install --user storytime io.github.mechplaysgames.Storytime
```

Opening the downloaded `Storytime-x86_64.flatpak` sets up the same updates. The Flatpak uses the same library as the AppImages (`~/.local/share/storytime`). You can drag books, comics and whole folders into it from anywhere in your home folder or on a USB drive; it reads them there and keeps its own copy in your library. It can also write to USB drives, to send books to a Kobo. All the Linux versions share one library, so you can switch between them. The small one opens in a browser; the Desktop one is a normal program with its own window and taskbar icon.

**Debian, Ubuntu and Chromebooks:** double-click the `.deb` (on a Chromebook, it's in the Files app; choose **Install with Linux**), or run `sudo apt install ./Storytime-amd64.deb`. Storytime then appears in your app list and opens in your browser. To update it, install the newer `.deb` the same way; Storytime tells you when there is one. To remove it, use your app store or `sudo apt remove storytime`; your library stays in `~/.local/share/storytime`.

To add the small one to your app menu, run it once with `--install` (`--uninstall` takes it out again), or use [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) or AppImageLauncher. Gear Lever can also update Storytime for you, because the AppImage carries its update information.

To open Storytime in a particular browser instead of your default one, run it once with `--browser` and the browser's name, for example `./Storytime-x86_64.AppImage --browser zen`. Zen, Firefox, LibreWolf, Floorp, Waterfox, Chrome, Chromium, Brave, Edge and Vivaldi are recognised, including Flatpak installs; any other browser works if you give its full command instead of a name. `--browser default` goes back to your default browser.

**Windows:** the app isn't code-signed yet, so the first time you run it Windows shows *"Windows protected your PC"*. Choose **More info → Run anyway**.

**Mac:** open the .dmg and drag Storytime into Applications. The app isn't notarized by Apple yet, so the first time you open it macOS says it can't check it for malware. Choose **Done**, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to Storytime. The Desktop version is a normal Mac app with its own window and Dock icon. The small version has no Dock icon; it runs quietly in the background while its window is open and stops on its own after you close it. Both use the same library (`~/Library/Application Support/Storytime`), so you can switch between them.

Each download's SHA-256 checksum is in `SHA256SUMS.txt` on the release page.

## What it does

### Catalog and reading tracker
- **Statuses:** reading, to be read, interested, read, on the shelf, wishlist, lent out and didn't finish.
- **Progress** by pages or percentage, shown on every book you've started in the All tab (and a tick on the ones you've finished), with a **reading calendar** that shows the covers you read each day and how far into each book you'd got.
- **Quarter-star ratings**, and **thoughts** that remember how far into the book you were.
- **Top 5 lists**, all-time and per year, and **yearly stats**: books and pages read, each year beside the one before, genres, authors, formats, moods, pace and your reading speed month by month.
- **Every book has its own page:** click a book anywhere to see its cover beside everything known about it (status and progress, rating, genre, format, pages or length, narrator, publisher and year, ISBN, where it is, moods and tags, its description, your notes), with **Read** or **Listen** and an **Edit** button for its details. Change its status, rating and progress right there. Below are the rest of its series, more by the same author, and more like it from your library. Its address (`#book/…`) works with the browser's Back button, and Esc goes back too.
- **A list or a grid of covers**, with search, filters and sort. In Covers view, **Shelves** stands them on wooden shelves, and a book without a picture gets a cloth cover with its title set in type. Covers that aren't book-shaped (square audiobook art, wide comic covers) are shown whole on a blur of themselves instead of having their edges cut off, and **Download covers** can swap blurry covers (under 400 pixels tall) for clearly sharper ones.
- **Books, Comics and Audiobooks:** switch between the kinds of book in your library, or see them all together.
- **Authors and publishers.** Author pages show bibliographies and details filled in automatically. Search for any author, even one you don't own yet, to see what they've written. "King, Stephen" and "Stephen King" are understood as the same author.
- **Adding books:** type them in, drop in ebook files, paste a list, or search online. Details, genres and covers are filled in for you, and **Find covers** lets you pick from several cover options.
- **Bring your library from Goodreads, StoryGraph, Calibre or other apps:** choose your export under **More → Import a list**. Shelves, ratings, reviews and reading dates come across. (Goodreads: My Books → Import and export → Export library. StoryGraph: Manage account → Export StoryGraph library. Calibre: Convert books → Create a catalog for the books in your calibre library → CSV. Exports from other apps, such as Pagebound, work too when they're CSV files.) Lists saved by Excel with semicolons or tabs are fine too. **Import a newer export later** and Storytime shows what it adds to books you already have, such as ones finished or read again since, and updates them if you say so. Your own notes stay, and your ratings change only if you tick the box.
- **Discover:** what to read next, worked out from your own library: the next book in each series you've started, new and announced books by authors you follow or have enjoyed, (told apart from others of the same name by the books you have), and more by the ones you rated highest, each saying why it's there.
- **A cover library** that keeps one cover per book for the whole app.
- **Reading timer, challenges, moods and pace:** time your reading sessions and see your speed, set challenges like "5 classics this year", and describe books by mood.
- **Tidy up:** find and merge duplicates, change many books at once, and print a list of any shelf.
- **Keyboard shortcuts** for everything common (press ?).
- **Scan barcodes** with your webcam to add books, one or a whole shelf at a time.
- **Share my year:** a picture of your year in books, ready to post.
- **Use it on your phone:** open your library on a phone or tablet on the same Wi-Fi by scanning a QR code (desktop apps). What you change on one device shows on the others that are open within a few seconds.
- **Profiles:** a profile for each person in the house, with their own reading, places, ratings and goals over one shared library. Kids' profiles see only the books you choose, and grown-up profiles can have a PIN (desktop apps).
- **Comics:** their own place, sorted by series and issue, with each series stacked into one cover (and the next issue to read on top), and a **panel view** in the reader that goes one panel at a time. Series, issue and year come from ComicInfo.xml, the file name or the folder it's in, along with the real front cover, and (with a free Comic Vine key or Metron account) the title, writers, publisher, summary and cover looked up for you (desktop apps). **Manga** (marked so in ComicInfo.xml, kept in a folder called Manga, or tagged manga) is looked up on **AniList** and **MangaDex** with no account: writers, artists, genre, summary and each volume's own cover. Turning the page past the end of an issue goes straight on to the next one (and marks the one you finished), and Comics opens with **Up next in your series**: the next issue of each series you've started.
- **Keep books on your phone:** **Keep on this device** on a book's page copies it to the phone or tablet, to read or listen with the computer off; the place you reach is sent when it's back. From the away-from-home address Storytime itself opens without the computer too; from the home Wi-Fi address, leave it open before you go out. **More → Books on this device** lists them (desktop apps).
- **Use away from home:** read and listen on your phone anywhere, through [Tailscale](https://tailscale.com) or your own [DuckDNS](https://www.duckdns.org) address. Storytime gets and renews a free HTTPS certificate from Let's Encrypt itself (desktop apps).
- **One library on two computers:** keep it in a Syncthing, Dropbox, Nextcloud or OneDrive folder (desktop apps). If both computers save at once, Storytime merges the sync app's conflict copy back in, keeping the later change to each book (Syncthing, Dropbox and Nextcloud).
- **Tags:** your own labels on books, to filter and search by.
- **Audiobooks:** track them by hours and minutes listened.
- **Kindle and Kobo highlights:** import them and your highlights and notes appear on each book.
- **What should I read next?** Let Storytime pick from your TBR, by length or genre.
- **Lending:** note who has a book and when it's due back; overdue loans are flagged.
- **Reading goals and rereads:** set a yearly goal and see your pace on the Library page; log rereads with their own dates; note why you stopped a book you didn't finish.
- **Series:** see each series in order, what to read next and which books you're missing, and find the rest of a series online.

![Storytime on a phone: the library as covers, and the year in books, with the Library, Discover and Stats tabs along the bottom](docs/phone.png)

![The Authors page, under Stats, in the Forest theme](docs/authors.png)

### Built-in e-reader
Attach an EPUB, PDF, comic (CBZ, CBR or CB7) or text file to any book, or just drop the file onto the app, and read it right there. Drop a whole folder (or use More → **Add a folder**) to add everything in it at once; comics in a series folder like `Saga (2012)/` take their series from it. Adding the same folder again only adds what's new, even if you've renamed files since (a file the same size whose name still names the same book counts as already there).

In the desktop apps, EPUBs from download sites that stamp their name on every chapter (like OceanofPDF's "OceanofPDF.com" link at the end of each one) are tidied as they're added: only the site's link and its stray file are taken out, nothing else in the book changes, and a book whose pages wouldn't stay readable is left as it was. EPUBs already in your library are tidied once, in the background, keeping your place. To tidy a folder of EPUBs on disk, run the desktop server with `--clean-epubs FOLDER`.

- **Text:** ten fonts, including OpenDyslexic, plus size, line spacing, margins, justification, hyphenation and paragraph style.
- **Every book tidied to one clean look** (on unless you turn it off): the reader never uses a publisher's fonts or spacing, but it reads their styles to see what things *are*, so a line that's only big bold text is drawn as a chapter title, centred, right-aligned, italic and small-caps lines stay that way, and scene breaks (`* * *`, a little picture, a classed or blank line) all become one ornament with no indent after it. Nothing is taken out of the text, so highlights and places stay put.
- **Layout:** one page, two pages side by side, or continuous scroll, with paper, sepia, gray or night page colours and a brightness control.
- **Full screen** (⛶ or F) shows only the page. Tap the middle, or move the mouse to the top or bottom edge, to bring the bars back for a moment.
- **Navigation:** contents, full-text search, bookmarks, footnotes and endnotes that open in place, and **Go to** (G) a page, percentage or chapter. **Back** (or Backspace) returns to your page after a jump. Search ignores accents and curly quotes.
- **Equations, drawings and tables** are shown as the book has them; a table wider than the page moves sideways.
- **Highlights** in four colours, with notes, and an export of them all as Markdown or text.
- **Look up a word** by selecting it: offline in the desktop apps (an English dictionary of 126,000 words from Open English WordNet), and on Wiktionary for other languages.
- **Read aloud**, using your computer's voices, with each word highlighted as it's spoken and a sleep timer. On Linux the voices come from Speech Dispatcher, which most desktops include. If Storytime finds none, install `speech-dispatcher` and `espeak-ng`. With the Flatpak, it may also need turning on once: `systemctl --user enable --now speech-dispatcher.socket`.
- **Comics and PDFs** in their own viewer: zoom and pan (zoomed in, the arrow keys and side taps look along the page in reading order, then turn it and stay zoomed in), right-to-left manga, two-page spreads with the cover on its own (wide pages, pages a comic's ComicInfo.xml calls double pages, and pictures scanned in two halves each get the spread to themselves), a webtoon strip, fit page or width, trimmed scan borders and a grid of page pictures. A PDF's own outline becomes its contents, and PDFs with text can be searched, highlighted and read aloud. Big comics (over 32 MB) are read page by page from the file in the desktop apps, so they open straight away.
- **Next in the series** is offered at the end of a book.
- **Auto-scroll**, a choice of which side of the page turns forward, and keyboard shortcuts for everything (press ?).
- **Time left** in the chapter and the book, based on how fast you read.
- **Your place is saved** and updates your progress, and time in the reader counts toward your reading calendar and yearly stats. The screen stays on while you read. Read further on another device and the book offers to jump there.
- **Keep reading:** the books you last had open, at the top of the All tab.

Kindle files can be added to the catalog but not read in the app. CBR (RAR) and CB7 (7-Zip) comics are turned into CBZ as they're added, in the desktop apps (the pictures are copied as they are, nothing is lost); password-protected or split archives can't be opened, and the web version takes CBZ only. DRM-protected books can't be opened. The desktop apps keep book files up to 400 MB (audiobooks up to 2 GB); the web version up to 14 MB.

### Audiobooks (desktop apps)
Add MP3, M4B or M4A files like ebooks and press **Listen**. The player reads the file's chapters, jumps back 15 seconds or forward 30, plays at 0.75× to 3×, has a sleep timer that can stop at the end of a chapter, and works with headphone and lock-screen buttons. Your place is kept to the second, and the book's progress follows it in time.

- **Audiobooks in several files:** a folder of numbered MP3s becomes one audiobook that plays from one file into the next, with a chapter for each. Files without numbers in their names are joined too if their tags give one album and their place in it. Choose More → Add a folder, or pick or drop the files together. A folder for each disc works too, and a picture in the folder becomes the cover. A folder of whole books stays separate books. (The inbox folder still takes one-file audiobooks only.)
- **Keep listening while you look around:** ← or Esc leaves the player as a small bar at the bottom, with pause and 15 seconds back. ✕ stops it. Opening an ebook pauses it.
- **Bookmarks:** 🔖 Bookmark, or B, marks the place, with a note if you like. The 🔖 button at the top lists them.

**Have the ebook too?** With an EPUB or text ebook of the same title and author in your library, **Read from here** in the player and 🎧 in the reader switch between the two at about the same sentence. Storytime lines up the chapters both have and estimates in between, so it can be a little off (more so without matching chapters). Select the sentence you last heard and choose **I was here**, or choose **Match to the page** in the player, and that spot is exact from then on.

### Getting books in
- **Free ebook catalogs** (More → Free ebook catalogs): browse and search **Project Gutenberg**, or add any OPDS catalog, such as your own Calibre, Calibre-Web, Kavita or Komga library, including ones on your home network. One click adds a book, ready to read.
- **Inbox folder** (More → Library folder): put ebook, comic, PDF or audiobook files in it, from your downloads or a sync app on another computer, and Storytime adds them by itself. Added files move into an "Added to Storytime" subfolder.
- **Kobo** (More → Kobo): plug a Kobo e-reader into the computer with its USB cable and send it books and comics (EPUB, PDF, text, CBZ) into a Storytime folder on it. The window shows how full the Kobo is, and your books as covers to tick, marked when they're already on it; search, or show only what you're reading or what isn't on the Kobo yet, and it adds up the size of what you've picked. EPUBs go as **Kobo EPUBs** (KEPUB, the Kobo's own kind) unless you turn it off: faster page turns, page numbers in each chapter and reading stats on the Kobo, with nothing in the book changed. Fixed-layout books go as they are, and a book already on the Kobo as a plain EPUB stays, so your place in it isn't lost. Then bring your reading back: books finished or started on the Kobo, how far you are, and your highlights and notes come back to the same books here (you see the changes first and pick which to keep). On Linux, Mac and Windows; on the Flatpak too.

![The reader in two-page mode, showing the opening of Pride and Prejudice](docs/reader-1.1.png)

### Make it yours
- **Rename** your library to anything you like.
- **Seven animated themes:** Beach, Forest, Mountains, Volcano, Patio, Campfire and Galaxy, each with day and night scenes. Or keep the plain Classic look.
- **Shelves:** in Covers view, stand your books on wooden shelves.
- **In twelve languages:** chosen automatically from your computer's language, or under More → Language. More languages are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md#translations).
- **Back up or restore** everything in one file: in the desktop apps, every profile’s reading, and your covers and book files however big they are.

![Covers on Shelves in the Galaxy theme at night](docs/shelves.png)

### In your language

Storytime is in English, Español, Русский, Français, Deutsch, Português, Italiano, 日本語, 简体中文, 한국어, Polski and Nederlands. It follows your computer's language, or you can choose under **More → Language**. The translations were made with Claude and haven't been checked by native speakers yet: corrections are very welcome, through **More → Language → Help translate…** or the [review discussions](https://github.com/mechplaysgames/Storytime/discussions).

![The Library page in each of Storytime's twelve languages](docs/languages.png)

## Your data and privacy

- The desktop apps keep your library on your computer:
  - **Linux:** `~/.local/share/storytime`
  - **Windows:** `%LOCALAPPDATA%\Storytime`
  - **Mac:** `~/Library/Application Support/Storytime`
  - Or in a folder you choose (**More → Library folder**), for example one a sync app shares with your other computers. The library then goes wherever that sync service keeps it.
- A dated copy is kept each day it’s used: the last 14, and one from each month for a year, on the computer or in a folder you choose. **More → Back up or restore** goes back to any of them (with the profiles and PINs of that day).
- **Scan barcodes** uses your camera only while the scanner is open, and the picture never leaves your computer: Storytime reads the barcode itself.
- The app runs a small server that only your own computer can reach, unless you turn on **Use on your phone**: then phones on your Wi-Fi that scan its pairing code can reach it too, until you turn it off. With **Use away from home** on, your devices can also reach it through Tailscale, or over HTTPS at your own DuckDNS address after pairing or signing in with the library password. A private key per user account keeps one person's library hidden from other accounts on the same computer.
- Lookups go to **Open Library**, **Google Books**, **Wikipedia** and **Wikidata** (for series). Only what you search for or the books you add are sent.
- In the desktop apps, books are also looked up on **Apple Books** (big covers, descriptions, genres), audiobooks on **Audible** (narrator, length, series and number, cover), and manga on **AniList** and **MangaDex**, none of which need an account. With your own free **Hardcover** API token (More → Book & comic databases, from [hardcover.app/account/api](https://hardcover.app/account/api)), Hardcover adds series and each book's place in it, page counts, genres and moods. The token is kept on your computer, in the same file as your comic database keys, and is only sent to Hardcover. Each source only fills in what the others didn't find, and nothing you typed is replaced.
- Audiobooks have a **Narrator** field, filled in from the audiobook file's tags or from Audible.
- **Update notices:** once a day the desktop apps ask GitHub whether a newer release is out, and show a note if there is one; until it's installed, a dot on **More** and an **Update Storytime** item in it keep it from being missed. The Linux AppImages download the new version, check it against the release's checksums and swap it in with one click; the Flatpak says how to update it (Discover, GNOME Software, or `flatpak update --user io.github.mechplaysgames.Storytime`, with a button to copy that); the others open the release page. Nothing about you or your library is sent. Untick **More → Update notices** to turn it off.
- The fonts are built into the desktop apps, so nothing is loaded from Google Fonts.
- There are no accounts, no tracking and no analytics.

The full list of what leaves your computer, and when, is in [PRIVACY.md](PRIVACY.md).

*(If you used an early build called Home Library, its data folder is moved here automatically the first time Storytime starts.)*

## A note on the Claude version

Storytime started as an app inside [Claude](https://claude.ai), and `web/index.html` still runs there. In that version, your library syncs through your Claude account, and a few features use Claude itself, such as recommendations and filling in details from Claude's own knowledge. The desktop apps hide those features and do everything else on their own.

## Building from source

Requires **Python 3** (for the build tools) and **Go 1.22+**. No internet connection is needed.

```sh
python3 tools/fetch_fonts.py fonts   # optional, needs internet: bundle the fonts
python3 tools/join.py                # web/src → web/index.html (build.sh does this too)
./build.sh                           # writes dist/Storytime-x86_64.AppImage, the .debs and dist/Storytime.exe
./build.sh mac                       # on a Mac: writes dist/Storytime-macOS.dmg (needs Pillow)
node --test tests/*.test.mjs         # tests for the page's logic
python3 -m unittest discover -s tests   # tests for the server (builds it with Go first)
```

Without the `fonts` folder the apps still build, and load their fonts from Google Fonts instead. If `zsyncmake` is installed, the build also writes the `.zsync` file used for AppImage updates.

```
web/src/                     the app's source, by feature: page/ (the HTML around it all),
  css/ and js/, joined in the order listed in web/src/order.txt
site/                        the website's home page, its screenshots, and the demo's
                               browser-only storage and sample library (site/demo/)
web/index.html               the app as one page, built from web/src by tools/join.py
                               (committed, so it runs in Claude straight from the repository)
web/blank.html               a shareable Claude copy where each person gets a private library
web/shim.js                  the page's bridge to the local server, in every desktop app
windows/                     the local server, in Go, with the page built in: every desktop app
                               (Linux, Windows, Mac, the Flatpak and the Desktop AppImage) runs it
linux/AppDir/                the AppImage's launcher, desktop entry and icon (build.sh adds the server)
linux/desktop/               the Desktop app's window (Electron) around the same server
tools/server_build.py        builds the server for the tests
tools/make_macapp.py         builds Storytime.app around the Mac server
tools/join.py                web/src → web/index.html (--check: is it up to date?)
tools/make_site.py           site/ + the app → the website and live demo (GitHub Pages)
tools/make_standalone.py     web/index.html → the desktop page
tools/make_blank.py          web/index.html → web/blank.html
tools/mksqfs.py              a small SquashFS writer and AppImage assembler
tools/make_deb.py            the server → the .deb packages (Debian, Ubuntu, Chromebooks)
tools/fetch_fonts.py         downloads the fonts and their licences for bundling
tests/                       automated tests, run on every push
tools/appimage-runtime-x86_64   the AppImage type 2 runtime
```

**Changing the page:** edit the files in `web/src`, then run `python3 tools/join.py` (or `./build.sh`) and commit both the pieces and `web/index.html`. The pieces are plain text cut from the page at section boundaries, joined in order with nothing added, so the page's code shares one scope just as before. To add a piece, put it in `web/src/css` or `web/src/js` and list it in `web/src/order.txt`.

**Keeping it fast:** the library is drawn in two halves. `drawList` draws the shelf, the rows or the covers from `view()`, and is all a search, a filter, a sort or a change of view redraws. `drawPanels` draws everything that follows the whole library (the numbers, tabs, Reading now, series, loans, Discover, the calendar). The storage hands over only the books that changed, so the others keep their objects; anything worked out about a book (its search text, sort keys and kind) is kept in `der()` while the book is unchanged, and lists built from the whole library (`statusRows`, `seriesGroups`, `entIndex`, the sorted order) are worked out once per change. When a few books change and the list still holds the same books in the same order, only their row, cover and shelf slot are drawn again (`patchList`), and the panels follow when the page is idle. A new part of the page that follows the whole library belongs in `drawPanels`; if it's slow, work out its list once per change the same way. Only a little more than a screenful is drawn at first, and more as you scroll. To see how long each part of a redraw takes, set `localStorage["storytime-perf"]="1"` and look at `window.__storytimePerf`; `python3 tools/check_speed.py 20000` times opening, searching, scrolling, one book changing and the other pages with a made-up library of 20,000 books.

Every push runs the tests and the Linux and Windows builds (`.github/workflows/tests.yml`). The Mac app is built and started on a real Mac only when Mac-related files change, or when you run the **Mac** workflow yourself from the Actions tab (`.github/workflows/mac.yml`), because GitHub's Mac machines are often busy. If no Mac machine is free when a release is published, the Linux and Windows downloads are attached anyway; re-run the failed Mac job from the Actions tab to add the Mac app. Publishing a GitHub Release runs `.github/workflows/release.yml`, which bundles the fonts, builds every app (the Mac ones on a Mac, where they are signed and packaged) and attaches them, with the `.zsync` update file and checksums, to the release.

## Problems and ideas

Use **More → Report a problem** in the app, which fills in your version for you, or [open an issue](https://github.com/mechplaysgames/Storytime/issues/new/choose). Questions, ideas and tips are welcome in [Discussions](https://github.com/mechplaysgames/Storytime/discussions). To report a security problem privately, see [SECURITY.md](SECURITY.md).

If the desktop app freezes or crashes, `desktop.log` in its data folder (`~/.local/share/storytime` on Linux) says when and what it was doing (no book titles or other details of your library): the page or the built-in server being slow to answer, the computer locking, sleeping or waking, and the page being started again because it was stuck when you came back to the window. Adding it to a report helps. On Wayland desktops (KDE Plasma, GNOME) the Linux desktop app draws through XWayland (it starts itself again once, with `--ozone-platform=x11`), which avoids a freeze after alt-tabbing away; `desktop.log` says "drawing x11" when it is; to run it on Wayland itself, start it with `STORYTIME_WAYLAND=1`.

Want to help? [CONTRIBUTING.md](CONTRIBUTING.md) explains how the code is laid out and how to test a change. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE). Notices for the AppImage runtime, data sources and fonts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). See the [CHANGELOG](CHANGELOG.md) for what's in each version.
