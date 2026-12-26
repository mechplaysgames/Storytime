# Privacy

Storytime has no accounts, no servers of its own, no analytics and no ads. Your library is a file on your own computer, and nobody, including the people who make Storytime, can see it.

This page lists everything that leaves your computer, and when.

## What stays on your computer

Everything you put into Storytime: your books, ratings, reviews, notes and highlights, reading dates and sessions, loans, tags, covers you add, ebooks, goals and settings.

It's kept in Storytime's data folder:

| System | Folder |
|---|---|
| Linux | `~/.local/share/storytime` |
| Windows | `%LOCALAPPDATA%\Storytime` |
| Mac | `~/Library/Application Support/Storytime` |

If you choose a **library folder** (More → Library folder), the library is kept there instead. If that folder is synced by Syncthing, Nextcloud, Dropbox or similar, that service copies it under its own terms.

**Backups and exports** are files saved where you choose. Nothing is uploaded. The backup file you save from the computer holds every profile's reading, and their PINs in scrambled form, so keep it somewhere private.

**Daily copies:** each day you use it, Storytime saves a copy of the library, for every profile. It keeps the last 14, and one from each month for a year, in its data folder on this computer, or in another folder if you chose one for them (if a sync service looks after that folder, it copies them too). Just before you restore a backup or go back to a day, it saves the library as it was, and keeps the last 5 of those in the data folder. These copies hold the library's text, not covers or book files, so something you delete stays in them until they're cleared out.

**Changes not saved yet:** if a change can't be sent as the window closes, the browser or app window keeps it until Storytime next opens there, sends it, then removes it.

**Scan barcodes** uses your camera only while the scanner is open. Storytime reads the barcode itself; the picture never leaves your computer.

## What Storytime looks up online

To fill in details and covers, Storytime asks these public services about the book you're adding or viewing. They receive the title, author, series or ISBN being looked up, plus your computer's internet address, as any website does. They don't receive your library.

Opening **Discover** looks things up by itself: it asks Open Library for the books of authors you follow or have enjoyed (at most once a day for new ones), and the services below for the series you've started. They receive those authors' and series' names, one at a time, and nothing about what you've read or how you rated it.

| Service | Used for |
|---|---|
| [Open Library](https://openlibrary.org) (Internet Archive) | Book details, covers, author details and bibliographies, new books by your authors in Discover |
| [Google Books](https://books.google.com) | Book details, covers, series |
| [Apple Books](https://www.apple.com/apple-books/) | Book and audiobook details, large covers (desktop apps) |
| [Audible](https://www.audible.com) | Audiobooks only: narrator, length, series, covers (desktop apps) |
| [AniList](https://anilist.co) and [MangaDex](https://mangadex.org) | Manga only: writers, artists, summary, covers (desktop apps) |
| [Hardcover](https://hardcover.app) | Only if you add your own Hardcover token: book details, series, covers (desktop apps) |
| [Wikidata](https://www.wikidata.org) and [Wikipedia](https://en.wikipedia.org) | Series order, author details |
| [Wiktionary](https://en.wiktionary.org) | Define in the reader, for words the offline dictionary doesn't have (the desktop apps look English words up on your computer) |
| [PDF.js](https://cdn.jsdelivr.net) on jsDelivr | Only in builds without it bundled, the first time a PDF is opened |

Covers you see are loaded from Open Library and Google Books unless you've stored your own. A cover found on one of the other services is downloaded from it once and then kept in your library.

**From a web page:** if you paste a web address to add a book from it, Storytime opens that page and reads the book's details there.

**Ebook catalogs** are only contacted when you open them under More → Free ebook catalogs: Project Gutenberg, and any catalog you add yourself. They see what you browse, search for and download there. A catalog's password, if you put one in its link, is kept in your library and sent only to that catalog.

The **inbox folder** and **audiobooks** stay on your computer: nothing about them is sent anywhere.

## Update check

The desktop apps check [GitHub](https://github.com/mechplaysgames/Storytime/releases) once a day for a newer version, sending nothing but a standard web request. You can turn this off: More → Update notices. The Linux AppImages also contain the address of their update file, which update tools such as Gear Lever use only when you ask them to.

## Links you click

Book pages offer links to search Open Library, Google Books, Goodreads, StoryGraph and Amazon. Nothing is sent to those sites unless you click a link, and then your web browser opens it like any other link.

## Use on your phone

When you turn on **Use on your phone**, Storytime serves your library on your home network only, to devices that have scanned the pairing code. It isn't reachable from the internet. Turn it off and the pairing stops working.

## Use away from home

**Tailscale:** your devices reach your library through Tailscale's encrypted network. Storytime doesn't talk to Tailscale itself; the Tailscale app on each device does, under Tailscale's own privacy policy.

**Your own web address:** Storytime sends your DuckDNS name and token to DuckDNS every few minutes, so the name points at your home's internet address, and to put up a short-lived check record when it gets a certificate. It asks Let's Encrypt for that certificate, which means your DuckDNS name appears in public certificate logs (as every HTTPS site's name does). Your library then answers at that address over HTTPS, only to devices that paired or signed in with your library password. The token, the password (stored only as a salted hash) and the certificate stay in Storytime's data folder on this computer. Turn it off and every device away from home is disconnected.

## Book and comic databases with your own key

Only if you add a Comic Vine key, a Metron account or a Hardcover token (More → Book & comic databases): to look up a comic, Storytime sends its series name, issue number and year to Comic Vine or Metron, with your key or account, and downloads the matching cover. To look up a book, it sends the title and author, or the ISBN, to Hardcover with your token. Nothing else about your library goes. The key, password and token are kept in Storytime's data folder on this computer, never in your library and never sent to the page.

## Profiles

Profiles, and each person's reading, are kept in your library like everything else. A PIN is stored only as a salted hash, never as itself.

## Storytime inside Claude

If you use Storytime as an artifact inside [Claude](https://claude.ai) rather than as a desktop app, your library is stored with your Claude account, and features marked as using Claude (such as recommendations) send the relevant books to Claude. Anthropic's [privacy policy](https://www.anthropic.com/legal/privacy) applies to that version.

## Questions

Open an [issue](https://github.com/mechplaysgames/Storytime/issues) if anything here is unclear, or if you find Storytime sending something this page doesn't mention.
