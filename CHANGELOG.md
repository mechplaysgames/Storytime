# Changelog

## 2.9.0 (December 26, 2026)

Ten improvements from a review of the whole app.

**Your library**

- **Your place is kept when Storytime closes.** Closing it right after turning a page could lose the last few pages. A change that couldn't be sent as the window closed is saved the next time you open it.
- **Two devices, one book:** when both change it, both changes are kept. Notes, highlights, bookmarks and reading time from each are put together, instead of the later one replacing the other.
- **Go back to an earlier day:** Back up or restore lists the daily copies, so you can pick one. Storytime keeps the last 14, and one from each month for a year, and saves the library as it was just before.
- **One backup file for everything:** on the computer it's now a zip with every profile's reading and, if you like, the covers and book files, however big they are.
- With profiles, a page left open from before a switch no longer saves its place into the next person's reading.

**Audiobooks and Read aloud**

- **Audiobooks in several files.** A folder of numbered MP3s, or one folder per disc, is added as one audiobook that plays straight through, with a chapter for each file. Files named without numbers are joined when their tags give their place in the book.
- **Keep listening while you look around.** The player shrinks to a small bar at the bottom of the library.
- **Bookmarks in audiobooks,** with a note if you like.
- **Read aloud works in the Desktop app on Linux.** It never found the computer's voices there. The settings list only the voices for the book's language and yours, not thousands.
- An audiobook stopped in its last half minute no longer counts as read by itself.

**Importing**

- **Import a newer export to update books you already have.** Storytime first adds the new ones, then lists what the file knows about the rest: finished since, read again, a rating or review where you had none. Those books only change if you say so, your notes stay, your own ratings change only if you tick the box, and there's Undo.
- "Circe" and "Circe: A Novel" by the same author are seen as the same book, so importing doesn't add it twice.
- **More kinds of lists come across:** Excel's semicolons and tabs, half stars written 4,5, older Windows letters, and dates such as 25/12/2024. When a file doesn't show whether the day or the month comes first, Storytime asks.
- Reviews can be up to 20,000 characters long, instead of being cut at 4,000.

**Looking things up**

- **Discover no longer mixes up authors who share a name.** It keeps to the one whose books you have, and so do author pages.
- **Faster look-ups.** One slow website no longer holds up what the others found, and one that doesn't answer is left alone for two minutes.
- **Quicker on your phone.** The page and your library are sent packed, at about a third of their size, and the page isn't sent again when nothing changed.

**Privacy page**

- It now lists every service the app contacts. Apple Books, Audible, AniList, MangaDex and Hardcover (only with your own token) were missing.

## 2.8.1 (December 23, 2026)

Fixes from a long look for bugs in every part of Storytime.

**Your library and its files**

- **A full disk, a failed save or a half-written file no longer costs you books.** A library file caught while a sync app was still writing it could empty the library. A save that failed was reported as saved: now it's said at the top, kept, and tried again.
- **Moving the library** stops if a book or cover can't be copied, instead of switching to an incomplete copy. Clearing old daily backups only removes Storytime's own.
- **Saving a book's form** no longer loses its place in Up next, its estimated length, the audiobook places you matched or the date you stopped it, and no longer undoes changes made elsewhere while it was open. Lending a finished book from its form keeps it finished.
- **Merging duplicates** keeps ratings, timed reading, moods, pace and both finish dates, and "Merge all" leaves an ebook and its audiobook as two.
- **Importing:** "352.0" pages is 352, not 3520; quotes in titles don't join rows together; the first Goodreads shelf is kept as a tag. Exported lists include listening length, narrator, lending, moods and pace.
- **Restore works inside Claude**, and says when pictures or books couldn't be put back. A book keeps up to 2,000 highlights, not 300.

**Reading and listening**

- **Damaged and unusual ebooks open.** One broken picture, style or chapter no longer stops the whole book, and text files and EPUBs in older encodings (UTF-16, Windows) read properly.
- **Audiobooks keep their place.** Closing one before it had loaded put it back to the start. The sleep timer no longer stops at once after skipping a chapter, playing on after it fades works, and books with more than 255 chapters list them all.
- **The right chapter name** shows where a book keeps several chapters in one file, in search results and exports too.
- **Read aloud** works in books whose text isn't marked as paragraphs, and skips hidden notes.
- **Opening another book while one is still loading** no longer mixes the two up.
- **Comics:** zoom and pan work in Fit width and Actual size, and so do auto-scroll, Home and End.
- **PDFs:** search and highlights work across the ends of lines, the contents show every level, and the /, N and R keys (search, notes, read aloud) work.
- **Catalogs with a sign-in** work when their links are written out in full, and the sign-in is only ever sent to the catalog's own address.

**Look-ups**

- **The right book more often.** One book of a series no longer gets another's details, and the ISBN is that of the edition that fits best. More books of a series are found.
- **Late answers don't go to the wrong book,** and no longer undo what you changed while they were on their way. Offline, a series keeps what was found before, and new books are looked up once you're back online.

**The apps**

- **Restart after an update** works in the Desktop app with Use away from home on; it used to keep running the old version. A full disk or dropped connection can't put a cut-short update in place.
- **Phones** get the new styles, PDF viewer and dictionary after an update, not the old ones.
- **Newer Electron (45) and Go (1.26),** as the ones used before no longer get security fixes. On a Mac, the version with its own window now needs macOS 13 or later, and the small one macOS 12.

## 2.8.0 (December 23, 2026)

- **A way back in the reader.** After a link, a chapter, a search result, a bookmark, Go to or the slider, **↩ Back** (or Backspace) at the bottom returns to the page you were reading. Looking through several places in a row still goes back to where you started, and the button goes away once you've read on. In ebooks, comics and PDFs.
- **Notes open in place wherever the book keeps them.** Many books put all their notes in a chapter at the back; those now open over the page like footnotes do, with **Go to the note** to see it there. Looking at the notes no longer counts as having read that far.
- **Equations and drawings are shown.** Equations (MathML) and drawings made of shapes (SVG) used to be left out without a word. Highlights and places from before stay where they were.
- **Wide tables can be moved sideways** with a finger, the wheel or the arrow keys, instead of being cut off at the edge of the page.
- **Search finds words however they're typed:** `don't` finds “don’t”, `cafe` finds “café”, and a phrase is found when the book breaks its line in the middle. The same goes for PDFs.
- **Scroll layout:** going back a chapter lands at its end, and End goes to the end; both went to the start. At the end of a chapter, roll the wheel again, pull on with a finger or press **Next chapter** to go on.
- **Fixed: the page could slip back** when the window or text changed size, if it began with a new paragraph. A search result that's partly italic is now lit up too.

## 2.7.0 (December 22, 2026)

- **Discover is one page, built from your own library.** It shows the next book in each series you've started, new and announced books by authors you follow or have enjoyed, and the most-read books you don't have yet by authors you gave four stars or more. Each one says why it's there, and **Not for me** hides it (with Undo). Inside Claude, Claude's picks are on the same page.
- **New editions aren't shown as new books.** Reissues, box sets, samplers and untitled placeholders are left out of the new books.
- **Removed: the Popular lists and the genre-wide New releases.** They were the same for everyone and mostly noise. Authors you follow stay followed, and links to the old pages open Discover.

## 2.6.1 (December 22, 2026)

- **Full screen in the reader shows only the page.** The bars, the page arrows and the space they took are gone, for ebooks, comics and PDFs. Tap the middle of the page, move the mouse to the top or bottom edge, or press Tab to bring the bars back: they lie over the page, so the text doesn't move, and go again after about three seconds unless you're using them. It works with the ⛶ button, F, and full screen for the whole window (F11, or the Desktop app's menu).
- **Phones have the ⛶ button too.** Where the browser has no real full screen (iPhones, or inside Claude), it only clears the bars away.
- **Esc in full screen** leaves full screen first, instead of closing the book.
- **Fixed: messages didn't show in full screen,** such as the one with Undo, or the offer to jump to where another device had read to.

## 2.6.0 (December 21, 2026)

- **Switch between an audiobook and its ebook.** When your library has both (the same title and author, as two entries), **Read from here** in the player opens the ebook at about the sentence you were hearing, marked on the page, and 🎧 in the reader (or **Listen from here** on selected text) starts the audiobook at about the place on the page. Nothing in the files says which second goes with which sentence, so Storytime lines up the chapters they share, by number or name, and estimates in between; without matching chapters it's rougher. Where it's off, select the sentence you last heard and choose **I was here** (or **Match to the page** in the player): that spot is exact from then on, and places near it get closer. For EPUB and text ebooks, in the desktop apps and phones using them.
- **Keep books on your phone.** On a phone or tablet, a book's page has **Keep on this device**: ebooks, comics, PDFs and audiobooks are copied into the browser and open with your computer off, and the place you reach is sent when it's back. From the away-from-home address Storytime itself opens without the computer too; from the home Wi-Fi address, browsers don't allow that, so leave it open before you go out. **More → Books on this device** lists them, with their sizes.
- **Change a book on its own page.** Its status, rating (quarter stars, by touch, mouse or keyboard) and progress can be changed there without opening the editor, with Undo for the status.
- **Descriptions have a place of their own**, apart from your notes, and are filled in when a book is looked up. They used to go into the notes, cut at 600 characters (often 400); now up to 4,000 are kept. Existing notes are left alone, as Storytime can't tell which you wrote: **Move the notes here** in a book's editor, or **Notes to description** for many selected books at once, moves them.
- **More in Years:** each year beside the one before (up to the same day while the year is going), formats, moods, pace, and your reading speed month by month.
- **On phones:** the More menu is four headings that open one at a time; the Library's filters, sort, Select and List/Covers share one row; and the list shows each book's cover, title, status and rating without the column names.
- **Signed Flatpak updates** are supported: once the repository has its key (`tools/flatpak_key.sh`), installs check every update against it. The install command no longer turns checking off by itself.
- **Fixed: changing a highlight in the reader opened Search.** Recolouring, removing or editing the note of an existing highlight did nothing but open the search panel.
- **Fixed: Back on a book's page.** Going from one book to another, it said "← Library" but went to the first book; it now names where it goes. Opened straight from a link, it left Storytime; it now goes to the Library.
- **Fixed: pages could open partway down** when you'd scrolled the page before. A page you go to starts at its top; one you go back to is where you left it.
- The Library tab stays lit while a book's page is open, and the number of books says "owned" when wishlist and interested books aren't counted in it.

## 2.5.3 (December 16, 2026)

- **Big comics open straight away.** A comic over 32 MB used to be loaded whole before its first page showed; the desktop apps (and phones using them) now read just its list of pages, then each page as you get to it, so a 500 MB omnibus opens as fast as a single issue and uses far less memory. Where a file can't be read in pieces, it's loaded whole as before.
- **Fixed: a book could open at the start of the chapter instead of your place** (the place another device had reached, say). The window settling its size while the chapter was still loading laid the half-loaded page out again and then went back to that page's start. A re-layout now waits for the chapter to finish loading.
- **Fixed: pressing Home or End the moment a book opened could leave an error behind** (`Cannot read properties of null (reading 'style')`), before the first page existed.
- **A new version isn't missed any more.** The update notice used to be a pop-up that went away; now, until the new version is installed, there's a dot on **More** and an **Update Storytime** item in it (one click on the Linux AppImages, as before). The Flatpak now gets update notices too (it comes from Storytime's own Flatpak repository, not Flathub, so nothing else told you), with how to update it and a button to copy the command.
- **Every book in the reader gets the same clean look.** The reader has never used a publisher's own fonts or spacing, which left some books looking plain or messy: chapter titles that were only big bold text came out as ordinary paragraphs, and scene breaks came out as stray `* * *` lines or nothing at all. It now reads a book's styles for what things mean (not how they look): a short big line is drawn as a chapter title, centred, right-aligned, italic and small-caps lines keep that, and scene breaks — `* * *` and other marks, a little ornament picture, a "scene break" line or a blank line between paragraphs — all become one ⁂ with no indent on the paragraph after it. A book that puts a blank line between every paragraph only meant spacing, so those are left as space. Nothing is removed from the text, so highlights, notes and your place stay where they were. **Tidy each book's layout** in the reader's settings turns it off.
- **Covers that aren't book-shaped are shown whole.** Square audiobook covers and wide comic covers used to have their edges cut off to fit; they're now shown whole on a soft blur of themselves, everywhere covers appear. Each cover's size is remembered, so it's right as soon as it's drawn.
- **Sharper covers for blurry ones.** Covers under 400 pixels tall are counted as blurry (the Covers page says how many), and **Download covers** has a **Swap blurry covers for sharper ones** box. A cover is only replaced by one at least a third taller.
- **Fixed: closing the reader while a chapter was still loading could leave an error behind** (`Cannot read properties of null`). A chapter load now stops if the reader closes or another chapter is asked for.
- **Fixed: the alt-tab freeze fix from 2.5.1 wasn't switching on.** Electron 38 picks Wayland before Storytime's own code runs, so asking for XWayland from there came too late and the Linux desktop app kept drawing through Wayland (its log said "drawing wayland"). On a Wayland desktop it now starts itself again straight away with XWayland asked for on its command line, where it counts; the log says "drawing x11 (asked for x11)". `STORYTIME_WAYLAND=1` still keeps it on Wayland.

## 2.5.2 (December 16, 2026)

- **Books go to your Kobo as Kobo EPUBs.** EPUBs are now sent as KEPUBs, the Kobo's own kind of EPUB: the same book with its text marked out sentence by sentence, which the Kobo reads with its own faster engine, so pages turn quicker and you get page numbers in each chapter, reading stats and steadier highlights. Nothing in the book's words or pictures changes; fixed-layout books (picture books, comics as EPUB) and any book that can't be converted cleanly go as plain EPUBs, and a book already on your Kobo as a plain EPUB stays as it is so your place isn't lost. A switch in the Kobo window turns it off. Tried on 71 real EPUBs, including Calibre books whose chapters have unusual file names.
- **Fixed: some EPUBs couldn't be tidied of OceanofPDF's name** when their zip listed folders as entries of their own; those entries are now left out (books don't need them).

## 2.5.1 (December 15, 2026)

- **Fixed: the Linux desktop app could freeze after you alt-tabbed away from it** (on Wayland desktops such as KDE Plasma). Chromium's own Wayland drawing could stall while the window was in the background, and the page with it, often while covers were being worked out in the background. Storytime now runs through XWayland on Wayland desktops (set `STORYTIME_WAYLAND=1` to run on Wayland itself), works out cover pictures without the graphics card, keeps its timers running in the background, and if the page still doesn't answer when you come back to the window, it starts the page again by itself within a few seconds (nothing is lost) and notes it in `desktop.log`, along with any helper process that stops.
- **A clearer Kobo window.** The Kobo, how full it is (with a bar), and two tabs: **Send books** shows your books as covers to tick, with their file type and a mark on the ones already on your Kobo; filter to everything, what you're reading or what isn't on the Kobo yet; and the total size of what you've picked, with a warning if it won't fit. **Bring your reading back** lists each change with the book's cover: finished (and when), how far you are (with a bar), or new highlights and notes.
- **A page for every book.** Clicking a book (on the shelf, in the list or covers, in search, a series, Discover, the calendar...) now opens its own page: the cover on the left and everything about it beside it (status and progress, rating, genre, format, pages or length, narrator, published, ISBN, where it is, moods, tags, added, your notes), with **Read** or **Listen** and **Edit**. Below are the rest of its series, more by the same author, and more like it from your library (same genre, shared moods and tags), each a click away. Edit opens the editor as before; the author's name opens their page, and the series name the series. The page has its own address, so Back and Esc return to where you were. The **e** key still opens the editor straight away.
- **A faster library, especially a big one.** When a book changes (you save it, a lookup fills it in, another device changes it), only that book is drawn again instead of the whole library: about 20 ms instead of half a second with 5,000 books. Searching, filtering, sorting and switching between the list and covers redraw just the list, not everything around it, and a search no longer waits before it starts. The library is sorted once per change rather than on every keystroke, each book's search text and sort keys are kept until the book changes, and a little more than a screenful is drawn at first (more as you scroll). Covers off screen in the covers view aren't laid out until you scroll near them.
- With 5,000 books, a full redraw went from about 140 ms to 60 ms, and the covers view from 130 ms to 65 ms; with 20,000 books, a full redraw takes about 85 ms.

## 2.5.0 (December 11, 2026)

- **More places to look books up** (desktop apps): **Apple Books** for big covers, descriptions and genres; **Audible** for audiobooks (narrator, length, series and number, cover); **AniList** and **MangaDex** for manga (writers, artists, genre, summary, and each volume's own cover); and **Hardcover**, with your own free API token, for series and each book's place in it, page counts, genres and moods. None of the others need an account. They're asked alongside Open Library and Google Books when a book is added or you use *Fill in details from → The internet*, and each only fills in what the others didn't find.
- Series and book number, narrator, length (audiobooks), moods and a cover are now filled in too when a source knows them.
- **Manga is looked up on its own:** comics marked as manga in ComicInfo.xml, kept in a folder called Manga, or tagged manga are filled in from AniList and MangaDex as they're added, no Comic Vine or Metron account needed. *Look up comic details* also searches them for any comic.
- **Narrator field** for audiobooks, filled in from the audiobook file's tags or from Audible.
- More → *Comic databases* is now *Book & comic databases*, with a place for the Hardcover token.

## 2.4.2 (December 10, 2026)

- **Fixed: Storytime could seem to freeze after being left alone for a while.** When the library file's time changed with nothing in it changing (a drive or sync app touching it), the window reloaded the whole library from scratch, and the desktop app also started the page over whenever the built-in server was a little slow to answer twice in a row. Now the library is only read again when what's in it really changed, changes from another computer come into the open window without reloading it, a busy server still answers "I'm here" at once, and the app waits longer and only reloads the page if a different server has taken over. Background checks also give up on an answer that never comes instead of stopping for good.
- `desktop.log` now also notes when the page or the server is slow to answer, and when the computer locks, sleeps or wakes, so any freeze that's left can be traced.
- **Download-site names taken out of EPUBs:** EPUBs from sites like OceanofPDF have the site's link at the end of every chapter (and a stray file inside). The desktop apps now take those out as books are added, and once, in the background, from the EPUBs already in your library, changing nothing else and keeping your place. Adding the same folder again still knows the books. `--clean-epubs FOLDER` does the same for a folder on disk.
- **Renamed files aren't added twice:** adding a folder again used to recognise books only by their file name and size, so renaming your files (say from `OceanofPDF.com_Seed_-_Ania_Ahlborn.epub` to `Ania Ahlborn - Seed.epub`) made them look new. Now a file of the same size whose name still names the same book (its title or series, not just the author) counts as already in your library.
- **Fixed: the app could stop responding while you read a comic** in a big library. Background lookups (details for newly added comics and books) changed one book a second, and each change redrew the whole library behind the reader. Now the library isn't redrawn while a book or comic is open (it catches up when you close it), and the background lookups wait until you've finished reading.
- If the desktop app is ever stuck for more than two seconds, a line in `desktop.log` says what it was doing, so a freeze can be traced.
- **Kobo:** plug a Kobo into the computer and use More → Kobo to send it books and comics (EPUB, PDF, text and CBZ go into a Storytime folder on it), and to bring your reading back: what you finished or started on the Kobo, how far you are, and your highlights and notes, shown first so you pick what to keep. Books here and on the Kobo are matched by ISBN, or by title and author (a book of the same title by someone else is left alone). Changes the Kobo hadn't finished saving are read too. (The Flatpak can now write to USB drives for this.)
- **CBR and CB7 comics:** comics packed with RAR or 7-Zip can now be added like CBZ ones: drop them in, add a folder of them, pick them, or put them in the inbox folder. The app turns them into CBZ as they're added, copying the pictures as they are, and picking the same folder again still knows they're there. (In the desktop apps; password-protected and split archives say so. While a comic is unpacked, its pieces are kept on disk in Storytime's folder, not in memory.)
- **Smoother page turns in comics:** the next page is ready before it slides in, so it never arrives blank; a swipe carries on from where your finger let go; quick turns in a row land where you meant without pages piling up; and three spreads ahead are made ready instead of two.
- **Reading zoomed in:** with a comic page zoomed in, → (or a tap on the side) now looks along the page in reading order (across, then down; right to left for manga) and turns the page only at its end, staying zoomed in at the next page's first corner. ← goes back the same way.
- **Smarter two-page spreads:** every page's shape is read from the start of its picture when a comic opens, so wide double-page spreads are placed right from the first page instead of being found on the way. Pages a comic's ComicInfo.xml marks as double pages are shown on their own, and a picture scanned as two halves is kept together on one spread even when the pairing would have split it.
- **Read a series straight through:** turn the page past the end of an issue and the next issue in the series opens at its first page, with the one you just read marked finished. The end of an issue says what's next; it can be turned off in the reader's comic settings.
- **Up next in your series:** Comics opens with the next issue of each series you've started (the one you're partway through, otherwise the next one after the furthest you've read), most recent first, one tap from reading.
- Fixed: replacing a comic's file and opening it again could show pictures or page shapes left over from the old file.
- Fixed: opening a book could sometimes start at the beginning of the chapter instead of your place in it, when the book opened before its pages could be counted, and that wrong place could then be saved over the place another device had reached. The place is now kept until the pages are ready, and nothing is saved before you've moved.
- **One server for every desktop app:** the small Linux AppImage now runs the same built-in server as the Desktop app, the Flatpak, Windows and the Mac, instead of a separate one written in Python. It no longer needs Python on your computer, and every feature (profiles, away from home, live changes, comic lookups) now works exactly the same in every app. It's a little bigger (about 10 MB instead of 3), because the page and fonts are inside it. Your library, settings, `--browser` choice, `--install` and start at login carry on as before.
- **New: a .deb for Debian, Ubuntu and Chromebooks** (`Storytime-amd64.deb`, and `Storytime-arm64.deb` for ARM Chromebooks). Install it like any other app; it appears in your app list and opens in your browser. On a Chromebook, turn on Linux first, then open the file and choose Install with Linux.
- **The Flatpak takes books from anywhere:** drag books, comics or a whole folder into it from anywhere in your home folder or from a USB drive or second disk, not only from Downloads. It only reads them there; Storytime keeps its own copy in your library.

## 2.4.1 (December 5, 2026)

- **Live between devices:** what you change on one device shows on the others that have Storytime open within a few seconds — a book added on the computer appears on your phone's shelf, and a rating or bookmark made on the phone shows on the computer, without reloading. Each person's profile gets just their own view of the change. Anything a device hasn't sent yet (on a phone that's lost the Wi-Fi) stays as it is until it has.
- Fixed: on a phone, covers could flicker while you scrolled, as your finger set off the little lift meant for a mouse pointer. The lift is now only for a mouse, and tapping no longer flashes grey over what you tap.

## 2.4.0 (December 5, 2026)

A calmer, roomier look, with your books first.

- **The books start sooner:** the numbers at the top are one slim line, genre and tag are behind a **Filters** button, and the list's search, filters and sort stay at the top of the window as you scroll. On a phone, your books now start on the first screen.
- **Five tabs:** Library (or Books), Comics, Audiobooks, **Discover** (For you, Popular, New releases) and **Stats** (Calendar, Years, Top 5, Authors, Publishers), each with its own row of pages. On a phone they're a bar along the bottom, in reach of your thumb.
- **Calmer covers:** no badge on books you haven't started, a progress line along the bottom of the ones you're reading, and a small tick on the ones you've finished. Covers have rounded corners, a soft shadow and a little lift when you point at them, and titles are set in the heading font.
- **Crimson is for doing things:** star ratings and series names are gold, and the overdue-loan notice is amber, turning red only when a book is more than two weeks late. It shows on the All tab only.
- **Drawn covers:** a book without a picture gets a cloth cover with its title and author set in type, in one of three styles, the same each time.
- **Shelves:** in Covers view, the **Shelves** button stands your covers on wooden shelves, a row at a time.
- **The book form** has Details, Reading and Notes & tags buttons at the top that jump to each part, and its Save button is always in view.
- Status tabs with nothing in them are hidden (Reading and TBR always show), and pages fade in gently (not if your computer is set to reduce motion).

## 2.3.1 (December 4, 2026)

Big folders, quickly.

- **Faster big imports:** while a folder of books or comics is being added, the shelf is redrawn every few seconds rather than after every single book. A folder of a thousand comics or more used to get slower and slower and could freeze the app; it now keeps an even pace, several times faster.
- Comics are read a piece at a time (just the cover and the details), not whole, so a folder of big comics uses far less memory.
- **The same folder again:** adding a folder you've added before skips everything already in your library (the same file name and size) without opening it, and adds only what's new.
- Fixed: the average rating's star in Years could stick out of its card.

## 2.3.0 (December 4, 2026)

Comics in order, panel by panel, and whole folders at once.

- **Series order:** Comics sorts by series and issue number by itself, with its own sort order apart from Books, and opens in Covers view.
- **Series stacks:** in Covers view, each series with more than one issue is one stack, with how many issues there are, how many you've read and the next one to read on top. Open it for its issues in order and a button that reads the next one.
- **Panel view** (▦ in the comic reader, or **V**): one panel at a time, zoomed to fill the screen with the rest dimmed. Storytime finds the panels in each page by its gutters (the plain strips between panels), reading each row left to right (right to left for manga). Taps, arrow keys, swipes and the mouse wheel go panel to panel, on to the next page, and back to the last panel of the page before. A page without clear gutters is shown whole.
- **Page preview:** dragging the page slider in a comic or PDF shows the page you'd land on.
- **Whole folders:** drag a folder onto Storytime, or use More → **Add a folder**, and every book, comic and audiobook in it and its folders is added, in name order (issue 2 before issue 10). Comics take their series and year from the folder they're in (`Saga (2012)/001.cbz` is Saga #1, and `Saga/Vol 2/003.cbz` keeps the volume), and files like `Issue 02.cbz` or `Chapter 5.cbz` get their number. Readme and notes files, pictures and hidden folders are left out, and books you already have are skipped.
- Fixed: in Covers view, the Read button and progress badges were hidden behind cover pictures.
- Fixed: turning on panel view in Fit width or Actual size did nothing; it now switches to Fit page (and choosing Fit width turns panel view off).
- Fixed: looking up a large batch of new comics could run into Comic Vine's or Metron's limits and stop for good. Lookups now keep an even pace, and when a site says to slow down they wait a quarter of an hour and carry on where they stopped.
- Away from home: changing the library password now signs out every device that signed in with the old one.
- Book files are never served as web pages or scripts, whatever type they were stored with.
- Fixed: with profiles on, a browser that blocks storage could keep reloading the page.

## 2.2.0 (December 4, 2026)

Comics that know what they are.

- **Their own places:** once your library has comics or audiobooks, **Books**, **Comics** and **Audiobooks** sit side by side in the tabs at the top (Library becomes Books). Each has its own Reading, TBR and other lists and its own numbers, and adding comics or audiobooks takes you to where they went. This replaces the small Books/Comics/Audiobooks switch from 2.0.1.
- **From the file name:** a comic with no ComicInfo.xml gets its series, issue number and year from its file name, the way comic files are usually named: `Saga 001 (2012) (Digital).cbz`, `Batman v3 #50.cbz`, `Invincible Vol. 01.cbz`, `Saga 054 - The War for Phang.cbz`. A folder named after the series works too. It's shelved as "Saga #1", in the series Saga at number 1, with the format Comic.
- **The right cover:** the page ComicInfo.xml marks as the front cover, and a small credits or scanner page at the start is skipped.
- **Comic databases** (More → Comic databases, desktop apps): add a free [Comic Vine](https://comicvine.gamespot.com/api/) API key, a free [Metron](https://metron.cloud) account, or both. New comics then fill in their title, writers, publisher, summary, page count and cover by themselves when there's one clear match, and **Look up comic details** in the book form shows the matches, with covers, to pick from. If one database doesn't answer, the other is asked. The key and password stay on your computer; answers are remembered for an hour so the sites aren't asked twice.

## 2.1.0 (December 4, 2026)

Profiles for everyone in the house, and your library away from home.

- **Profiles** (More → People, desktop apps): one library, a profile for each reader. The books are shared; each person has their own reading: status, place in each book, ratings, highlights, thoughts, queue, goals, Top 5 and theme. "Who's reading?" asks when Storytime opens on a device, and the button at the top switches. Whoever sets up profiles becomes the first one, with their reading as it was.
- **Kids' profiles** see only the books you tick (the **Books for kids** list, or **Show in kids' profiles** on a book), and can't add books, change the catalog or reach Storytime's settings. The server enforces this, not just the page.
- **PINs** for grown-up profiles, so kids can't switch into them. After 5 wrong tries Storytime waits, longer each time. PINs are stored only as salted hashes.
- **Use away from home** (More → Use away from home, desktop apps):
  - **Tailscale:** with Tailscale on your computer and phone, scan the code once and your library works at home and away, encrypted, with nothing to set up on your router.
  - **Your own web address:** give your DuckDNS name and token and choose a library password. Storytime gets a free HTTPS certificate from Let's Encrypt by itself (through DuckDNS, so nothing else needs to be open), renews it a month before it runs out, and keeps your DuckDNS name pointed at home. Forward one port on your router. New devices sign in with the library password or the pairing code; wrong passwords make it wait.
  - While it's on, Storytime keeps running with its window closed (in the tray, for the Flatpak and Desktop app) and can start when you log in.
- Phones keep a separate offline copy for each profile.

## 2.0.1 (December 3, 2026)

- **Books, Comics and Audiobooks:** a switch beside the Library tabs shows one kind at a time (with All for everything), and the status tabs, counts and Keep reading row follow it. It appears once your library has more than one kind, and remembers your choice. A comic is a CBZ file, a book with the new **Comic** format, or one whose genre or tags say comics, manga or graphic novel. Searching for "audiobooks" or "comics" works too.
- **Fixed: no sound from audiobooks in the Flatpak.** It was never allowed to play sound; it is now.
- **Files dragged into the Flatpak from a folder it can't open** used to fail with "Couldn't keep that file here (8)". Storytime now says what happened and how to add them: More → Add ebook files, or move them into Downloads first.
- The Desktop app's own version number said 1.9.0; it now matches, and a test keeps every version number in step.

## 2.0.0 (December 3, 2026)

Audiobooks, free ebook catalogs, an inbox folder, and PDFs you can search and read aloud.

- **Audiobooks** (desktop apps): add MP3, M4B or M4A files like ebooks (up to 2 GB) and press **Listen**.
  - Chapters come from the file itself (M4B chapter lists and MP3 chapter tags).
  - Back 15 seconds, forward 30, previous and next chapter, and speeds from 0.75× to 3× (remembered).
  - A sleep timer of 5 to 60 minutes, or to the end of the chapter, that fades out.
  - Headphone and lock-screen buttons work.
  - Your place is kept to the second; the book's progress follows it in time, and listening counts as reading time.
  - The title, author, cover and length are read from the file.
- **Free ebook catalogs** (More → Free ebook catalogs, desktop apps): browse and search Project Gutenberg, or add any OPDS catalog (Calibre, Calibre-Web, Kavita, Komga, COPS), including ones on your home network and ones that need a password. One click adds a book, ready to read.
- **Inbox folder** (More → Library folder, desktop apps): files you put in it are added by themselves within seconds, then moved into "Added to Storytime". Files still being copied are left until they're done, and nothing is added twice.
- **PDFs with text** can now be searched, have words selected, highlighted (with notes) and looked up, and be read aloud page by page with the spoken word highlighted.
- **Offline dictionary:** Define uses an English dictionary of 126,000 words (Open English WordNet) in the desktop apps, with no internet needed. It understands other forms of a word ("mice", "went", "happier") and offers the base word too.
- **Your place from another device:** if you read further on your phone while a book is open here, Storytime offers to jump there. A book you closed without moving no longer overwrites a place another device saved.
- **Keep reading:** the books you last had open, at the top of the All tab, one click from where you stopped.
- **A summary of today's reading** when you close a book (time read and pages), with your streak.
- **Missing books in a series:** a series page says which numbers you don't have, with a button to look them up.
- **Copy details:** when something can't be opened or added, the message has a button that copies what went wrong, for a bug report.
- **The screen stays on** while reading on phones too.
- Messages such as "Copied." now show on top of the reader instead of behind it.
- The desktop apps keep a slow Mac build from holding up the others: a Mac version that's late is added to the release when it's ready.

## 1.9.0 (December 3, 2026)

A comic reader, and progress on every cover.

- **Progress on every cover in the All tab:** books you're reading show how far you are, finished books a green 100%, books you haven't started 0%, and books you stopped where you stopped. The other tabs are as before.
- **Comics and PDFs have their own viewer** (your places, bookmarks and Go to carry over from 1.8):
  - **Zoom and pan:** pinch, Ctrl and the wheel, **+** and **−**, or a double tap; drag to look around; **0** for the whole page again.
  - **Right to left for manga:** the arrow keys, taps and swipes follow the pages, and spreads read right to left. It's on by itself when a comic's ComicInfo.xml says it's manga, and can be set for each book.
  - **Spreads like the printed book:** the cover on its own, then pairs; or pair from page 1 for comics that need it (kept for each book). Double-page splashes, which are wider than they're tall, fill the screen on their own.
  - **No waiting:** the next spreads load in the background, so there's no pause every 20 pages any more.
  - **Webtoon strip:** every page one under the other, with no gaps.
  - **Fit page, fit width or actual size,** and **page colour, gray or black** around the pages.
  - **Trim white borders** from scanned pages.
  - **Pages:** a grid of every page to jump around with (the contents list for comics), and **bookmarks with a picture of the page**.
  - **Swipes follow your finger** before the page turns.
- **Next in the series:** at the end of a book, Storytime offers the next one you have in that series, comic or not.
- Read aloud and text settings are hidden for comics; the reader's settings show a Comics and PDFs group instead.

## 1.8.1 (December 3, 2026)

- **Fixed: dragging an EPUB onto the Flatpak** failed with "Couldn't keep that file here." Files that come in through the desktop's document portal are now read in first, as 1.7 did, before they're kept.
- **Fixed: read aloud could race through a book in silence.** 1.8.0 passed the book's own language tag to the voice, and EPUBs that write it as "eng" or "English" made some Linux voices fail on every paragraph. Only proper language codes are passed now, and if a voice still fails twice in a row, read aloud stops and says so.

## 1.8.0 (December 3, 2026)

A bigger reader.

- **Comics and PDFs in the reader.** Attach a CBZ comic or a PDF to a book (or drop it onto the app) and read it page by page, as two-page spreads on wide screens. A PDF's own outline becomes its contents; a comic's ComicInfo.xml fills in its title, series, writer and year when it's added. PDFs use PDF.js, bundled with the desktop apps. CBR comics aren't supported.
- **Bigger book files in the desktop apps:** up to 400 MB (was 25 MB), stored as they are and streamed back rather than read into memory. The web version still takes files up to 14 MB.
- **Read aloud, word by word:** each word is highlighted as it's spoken and the page follows along (where the voice reports its place; most do). **Sleep timer:** stop after 15, 30, 45 or 60 minutes, or at the end of the chapter, always at the end of a paragraph.
- **Look up a word:** select it and choose **Define** for its meaning from Wiktionary, in the book's language where Wiktionary has it, with links to Wiktionary and Wikipedia. Needs the internet.
- **Export highlights and notes** as Markdown or text, grouped by chapter, with your bookmarks (**Notes → Export**).
- **Go to (G):** type a page, a percentage or part of a chapter's name. The percentage at the bottom of the reader opens it too.
- **Auto-scroll (A)** turns the pages, or scrolls, for you, at a speed you can change as it goes.
- **OpenDyslexic,** a font some readers with dyslexia find easier, joins the reader's fonts.
- **Tap zones:** choose whether the left side of the page goes back or forward, whether both sides go forward, or turn tapping off.
- **Keyboard shortcuts:** `[` and `]` for chapters, `N` notes, `M` bookmarks, `R` read aloud, `A` auto-scroll, `G` go to, and `?` for the whole list.
- **Keep the screen on** while a book is open (the desktop apps and https; phones on your Wi-Fi don't allow it).
- **Time in the reader counts as reading:** it's added to the book's reading sessions, so it shows in the calendar and your year, counting only time you're actually reading. It can be turned off in the reader's settings.
- **Not read:** a book marked read by mistake goes back on the shelf with **✕ Not read** on its card (next to Read it again), with Undo. Its finish date goes, and the day it hit 100% no longer counts as pages read; earlier reads are kept. Moving read books to another status in **Select** does the same.
- **Fixed:** changing a read book's status in its card and saving marked it read again, because the finish date stayed filled in. Choosing a status other than Read or Did not finish now clears it.
- **Clearer reader text:** the grey text in the reader (page numbers, time left, setting labels) now meets WCAG contrast in every page colour, and hints and links in the dark page colours are readable too.
- On phones, **Read aloud** is in the reader's top bar; Notes and Bookmarks are tabs in the Contents panel on small screens.
- A new test, `tools/check_reader.py`, makes its own EPUB, comic and PDF and checks the reader end to end on every push.

## 1.7.0 (December 2, 2026)

- **Chinese (Simplified), Korean, Polish and Dutch:** Storytime now speaks twelve languages. Like the others, they were made by machine with Claude and are waiting for native speakers to check them.
- **Import a Calibre library folder:** **More → Import a list → Choose a Calibre library folder…** brings in every book with its cover, ISBN, series, tags, rating and EPUB file, read from the `metadata.opf` Calibre keeps beside each book.
- **Import from Audiobookshelf** (desktop apps): your audiobooks with covers, series and length, finished ones marked read and the rest at the minutes you've listened. The request goes through Storytime's own server on your computer; the API key is used for the import and never saved.
- **One-click updates for the Linux AppImages:** **Update now** downloads the new AppImage, checks it against the release's `SHA256SUMS.txt`, swaps it in and restarts. The first one-click update will be 1.7 → 1.8.
- **Daily backups to a folder you choose,** such as a USB drive or a cloud folder (**More → Library folder → Daily backups**). If it's unplugged, backups go to the usual place until it's back. Cleaning up old backups now only ever removes Storytime's own `db-*.json` copies.
- **On a phone, Storytime keeps working if the Wi-Fi drops** while it's open: the library and your changes are kept on the phone and sent when you're back, each with the time you made it, and a newer change made on the computer wins. (A phone still can't open Storytime from scratch away from the computer.)
- **What's new:** a short card the first time a new version opens, and under **More → What's new** any time.
- **Clearer colours** in the Volcano, Campfire, Patio and Galaxy day themes, which fell short of WCAG contrast; every theme is now checked by day and night on each change.
- **Faster Years page** with big libraries, and a speed test (`tools/check_speed.py`) that times a 10,000-book library.
- A new video tour (`tools/make_tour.py`), and import messages that are translated.

## 1.6.0 (December 2, 2026)

- **Italian and Japanese:** chosen automatically from your computer's language, or under **More → Language**. Storytime now speaks eight languages. Like the others, they were made by machine with Claude and are waiting for native speakers to check them.
- **Help translate…** at the end of the Language list opens a short "Fix a translation" form on GitHub, with your language already picked. There are review discussions for every language too.
- **A Mac app with its own window.** `Storytime-Desktop-macOS.dmg` is the same desktop app as on Linux, with a Dock icon and the Mac's own menus, for Apple Silicon and Intel. It shares its library with the small Mac app.
- **Two computers, one library, no lost changes.** If your library is in a Syncthing, Dropbox or Nextcloud folder and two computers save at the same moment, the sync app keeps a conflict copy. Storytime now merges that copy back in, keeping the later change to each book, and moves it to `sync-conflicts` in its data folder (the last 20 are kept).
- **Report a problem** now says whether you use the Flatpak, a Desktop app or the live demo.
- The website has a picture of the library in every language, and the README shows all eight.
- Japanese table headings stay on one line.

## 1.5.0 (December 2, 2026)

- **German and Portuguese:** chosen automatically from your computer's language, or under **More → Language**, alongside English, Spanish, Russian and French. Like the others, they were made by machine with Claude and are waiting for native speakers to check them.
- **The Flatpak keeps itself up to date.** Storytime now has its own Flatpak repository on the website. Add it once, and `flatpak update` or your software centre brings new versions:
  ```
  flatpak remote-add --user --no-gpg-verify --if-not-exists storytime https://mechplaysgames.github.io/Storytime/flatpak/repo
  flatpak install --user storytime io.github.mechplaysgames.Storytime
  ```
  Opening the release's `Storytime-x86_64.flatpak` sets up the same updates.
- **Better with a keyboard and a screen reader:** focus moves into each dialog when it opens, stays there while you press Tab and goes back where it was when it closes. Every button and field has a name, and text meets WCAG contrast in every theme (the Beach and Mountains day themes are a shade deeper, and the overdue notice is lighter at night).
- Hours and minutes use each language's units, and long words in the stat tiles break with a hyphen instead of running out of their tile.
- Labels, placeholders and tooltips on text boxes are translated too.
- **Checks on every change:** GitHub now opens the demo in every language and fails if any on-screen text has no translation, and runs an accessibility pass by day and by night (`tools/check_translations.py`, `tools/check_accessibility.py`).

## 1.4.0 (December 2, 2026)

- **Russian and French:** both are chosen automatically from your computer's language, or under **More → Language**. Words that change with the number follow each language's grammar (1 книга, 3 книги, 5 книг; 0 livre, 2 livres). Like the Spanish, they were made by machine with Claude and are waiting for native speakers to check them: see the pinned [Discussions](https://github.com/mechplaysgames/Storytime/discussions).
- Russian headings use Literata, because the heading font has no Cyrillic letters.
- The Desktop app's menu, and its loading and error screens, follow the chosen language. So do the few pages the app's server shows by itself (for example when a phone's link has expired).
- Translated pages are as quick as English ones, even with thousands of books. Text is now translated just before the app measures anything, so a big list is laid out once instead of twice.
- On phones, the reading-goal tile is two columns wide, so longer words in other languages don't squeeze it.
- The website lists the languages.
- The More menu no longer runs off the left of the window when a longer tagline moves the buttons onto their own row.
- **Fixed: the reader could jump back a page on phones.** Near the end of a chapter, the line under the page (page number and time left) could wrap onto a second line for a moment, which shrank the page and re-flowed the book, so a page turn sometimes landed a page or two back. That line now always stays on one line.
- **Fixed: Goodreads rereads were lost on import.** Goodreads only exports how many times you read a book, not when, so a book read more than once now gets the **reread** tag (shown on the Years page) instead of nothing.
- The reader's own text (page counts, time left, settings, bookmarks and notes) is now translated too.

## 1.3.0 (December 2, 2026)

- **Storytime speaks Spanish.** It's chosen automatically when your computer is set to Spanish, or under **More → Language**, and dates and months follow along. Book titles, authors and your notes are never changed. The translation was made by machine with Claude and hasn't been checked by a native speaker yet; corrections, and new languages, are very welcome ([how](CONTRIBUTING.md#translations)).
- **"Made with Storytime" on shared pictures:** Share my year adds a small line along the bottom of the picture with the website's address. Untick it in the share window to leave it off; Storytime remembers your choice.
- **A Flatpak with every release:** `Storytime-x86_64.flatpak` is attached next to the AppImages. Install it with `flatpak install --user Storytime-x86_64.flatpak`.
- **A 20-second video tour** on the website and at the top of the README.
- **GitHub Discussions** is open for questions, ideas and tips, and linked from GitHub's issue picker, the README and the website.
- **A website and live demo:** [mechplaysgames.github.io/Storytime](https://mechplaysgames.github.io/Storytime/) has screenshots, features and download buttons that pick the right file for your computer. The [live demo](https://mechplaysgames.github.io/Storytime/demo/) is the real app running in your browser, with a sample library of classic books; your changes stay in your browser. Both are rebuilt from the app on every change (`tools/make_site.py`, `.github/workflows/pages.yml`).

## 1.2.4 (December 2, 2026)

- **Getting ready for Flathub:** a Flatpak build recipe and store listing in `flatpak/`, built and checked with Flathub's own tools on every change. The Flatpak shares its library with the AppImages (`~/.local/share/storytime`), leaves updates to your software centre, and explains how to give it access to a synced library folder.
- The fonts are now part of the source code (`fonts/`), so every build includes them without downloading anything.
- New tagline: **Catalog, track and read your books.**
- The page's source is now split by feature into `web/src` (4 style files, 19 script files and the page around them), joined into `web/index.html` by `tools/join.py`. The joined page is byte-for-byte the same as before; GitHub checks on every push that it's up to date.
- Code clean-up: removed unused code and styles, merged three copies of the date helper into one, and rewrote the Escape-key handling as a simple list. Nothing you'd notice changes.

## 1.2.3 (December 2, 2026)

- **Dates follow your own clock:** the backup file name and New releases' "out now" used UTC's date, so in the evening in the Americas they showed tomorrow. Imported dates written like "2024-3-4" or "March 4, 2024" could land a day early east of UTC; they now keep their day everywhere.
- **Years on phones:** the all-years table scrolls inside its card instead of pushing the whole page sideways.
- **Escape closes Back up or restore,** like the other windows.
- **Goodreads and StoryGraph imports keep a "favorites" shelf** as a tag (it's still never used as the genre).
- **Reader:** closing it while it was re-flowing the page (for example right after resizing the window) caused a hidden error.

## 1.2.2 (December 2, 2026)

- **Desktop app stops ignoring clicks after fast clicking:** a quick click on a cover, link or text could start a tiny drag, and on Wayland desktops (such as Bazzite's KDE) a stuck drag left the window ignoring the mouse. Only things meant to be dragged, like the TBR queue, can be dragged now.
- **Desktop app saves downloads straight to your Downloads folder** (backups, exports, Share my year) instead of opening a Save window, which on some desktops opened behind Storytime and made it look frozen. Files with the same name get (2), (3) and so on.
- **Desktop app recovers from a page crash** by reloading the page, and keeps a short log of crashes, hangs and errors in `~/.local/share/storytime/desktop.log` to help track problems down.
- `./build.sh desktop-update` now also refreshes the desktop app's window code (`tools/asar_put.py`), not just the server.

## 1.2.1 (December 1, 2026)

- **Faster with big libraries:** tested with 5,000 books. The list, cover grid, shelf and TBR queue now show 200 books at a time and add more as you scroll (or press J past the end), instead of drawing every book at once. A burst of saves redraws once, pages that aren't showing aren't redrawn, and checks for "already in your library" no longer compare every book one by one. With 5,000 books, typing a search, sorting, switching tabs and opening a book went from 1–4 seconds to under a quarter of a second; the library opens in under a second.
- The keyboard highlight (J/K) stays on its book when the list redraws in the background.
- **Tidier More menu:** its 20 items are grouped under Add books, Tidy up, Save & share and Settings & help, laid out in columns on wider screens, with one-line descriptions. It fits on screen (it used to run off the bottom), scrolls if it ever doesn't, and the arrow keys move through it. People viewing a shared library no longer see tools that would change it.
- `tools/make_big_library.py` makes a large made-up library for testing.

## 1.2.0 (December 1, 2026)

- **Use on your phone (desktop apps):** **More → Use on your phone** lets a phone or tablet on the same Wi-Fi open your library: turn it on and scan the QR code with the phone's camera. Off unless you turn it on; phones get in only through the pairing code, can't change the library folder or phone settings, and turning it off disconnects them all. On a phone, **Scan barcodes** reads the barcode from a photo.
- **Kobo highlights:** **More → Import highlights** now reads a Kobo's `.kobo/KoboReader.sqlite` as well as a Kindle's My Clippings.txt. Highlights and your notes on them become thoughts on the matching books.
- **Reading timer:** **⏱ Start timer** on a book you're reading (or press T). A small clock counts while you read, even if you close Storytime. When you stop, say how far you got and the session is logged. Reading cards show your speed ("~95 pages/hour"), and the calendar and Years show the time you spent.
- **Reading challenges:** the Years tab has challenges beyond a book count: books in a genre, with a tag or by an author, long or short books, different genres, different authors, books in a series and rereads, each with a progress bar.
- **Moods and pace:** mark a book adventurous, dark, funny, hopeful, tense and so on (up to five), and slow, medium or fast. They show in the list, search finds them, StoryGraph imports bring them across, and **What should I read next?** can pick by mood or pace.
- **Find duplicates:** **More → Find duplicates** spots books entered twice (the same ISBN, or the same title and author) and merges them into one, keeping everything from both: progress, ratings, notes, thoughts, tags, reading history, covers and ebooks. Or mark a pair as **Keep both**.
- **Change many books at once:** **☑ Select** above the list (or press X on a book), tick the books, then set their status, genre, tags or shelf, or remove them, all with one Undo.
- **Print a list:** **More → Print a list** prints your library, TBR, wishlist or whatever's shown, with the columns you choose (author, series, year, pages, ISBN, status, shelf, rating, tags, tick boxes). Choose Save as PDF for a PDF.
- **Keyboard shortcuts:** N adds a book, / searches, J and K move through the list, E or Enter opens a book, X selects, R picks what to read next, S scans barcodes, G then L/C/N/Y/A jumps between pages, and ? lists them all.
- **Scan barcodes:** hold a book's barcode up to your webcam. **More → Scan barcodes** catalogues a whole shelf: each book is looked up by its ISBN and listed, and you add them all at once. In the book editor, **📷 Scan barcode** fills in the ISBN and the book's details. Storytime reads the barcode itself, so it works on Linux and Windows too.
- **Share my year:** **✨ Share my year** on the Years tab makes a picture of your year in books (books, pages, reading days, your covers, favourite, top genre, most-read author, longest book and your goal) to save or copy.
- **Library folder (desktop apps):** **More → Library folder** keeps your library in any folder, such as a Syncthing, Nextcloud, Dropbox, OneDrive or Google Drive folder, so two computers share one library. Move your library there on one computer and use the library that's there on the other. Changes made on one show up on the other within seconds of the sync app copying them. The old folder keeps its copy, and if the shared folder isn't available Storytime says so and shows the library saved on the computer.
- **Tags:** give books your own labels ("book club", "signed copy", "summer 2026") in the book editor, with one-click suggestions from tags you've used. Filter the library by tag, click a tag on a book to see the rest, and search finds tags too. Goodreads shelves and StoryGraph and Calibre tags import as tags.
- **Audiobooks by time:** track an audiobook as hours and minutes listened ("4h 32m of 16h 10m") instead of pages or percent. Type times as 4:32 or 4h 32m. The reading card, calendar and pace ("~45m/day") follow. New audiobooks are tracked by time automatically.
- **Kindle highlights:** **More → Import Kindle highlights** reads My Clippings.txt from your Kindle. Each highlight becomes a thought on the matching book, at its page; your notes join the highlight they belong to. Books that aren't in your library yet can be added too, and importing the same file again adds nothing twice.
- **What should I read next?** A button on the TBR tab picks a book for you. Narrow it by length (short, medium, long) or genre, include books already on your shelf, and keep rolling until one feels right. The next book in a series you've started, and the top of your TBR, come up more often. **Start reading** starts it straight away.
- **Lending due dates:** add a **Due back** date when you lend a book. Overdue loans (and ones due in the next two days) show at the top of the Library page and in red on the Lent out tab, which sorts by due date.
- **Import from Calibre:** a Calibre catalog (Convert books → Create a catalog → CSV) brings across authors, series and book numbers, ISBNs, publication years, publishers, ratings and formats.

## 1.1.0 (December 1, 2026)

- **Rereads:** **↻ Read it again** on a finished book starts a new read from 0%, and the earlier one moves into the book's reading history. You can also add earlier reads by hand with their dates. Every read counts in Years, your goal and the calendar. StoryGraph imports bring in all your reads.
- **Reading goal on the Library page:** a ring beside your stats shows how close you are to this year's goal and whether you're ahead or behind pace. Set it from there with **Set a goal**.
- **Did not finish:** say why you stopped. The Did not finish tab shows where you stopped and your reason.
- **Series:** books have a series and book number. The new **Library → Series** tab shows each series in order with your progress, what to read next, and gaps (you own #1 and #3, so #2 is missing). **Find the other books** looks the rest of the series up online (Wikidata, Google Books, Open Library), and you can add any of them to your TBR or wishlist from there. Goodreads titles like "Empire of Silence (The Sun Eater, #1)" and "Series:" lines in notes become series automatically. Sort the library by series too.
- **Follow authors:** click **＋ Follow** on an author's page. New releases gets a **★ Your authors** tab with their books from the past year and everything announced, and their books are marked in the other tabs.
- **Choose your cover:** in the book editor, **Find covers** gathers covers from Open Library (this ISBN and the book's other editions) and Google Books, shows them side by side with their size and source, and lets you pick the one you want. Repeats of the same picture are left out.
- **Linux desktop app with its own window:** `Storytime-Desktop-x86_64.AppImage` opens Storytime as a normal program (own window and taskbar icon) instead of a browser tab. It shares the library with the small AppImage.
- **Add to the app menu:** `Storytime-x86_64.AppImage --install` adds Storytime to your app menu with its icon; `--uninstall` removes it.
- **Reading dates:** the book editor has Started and Finished dates you can set or change. A finish date marks the book as read, and the reading calendar moves to match.
- **New releases tab:** the newest books in every genre, live from Google Books: out in the last four months or coming in the next four. Filter by genre, show only books out now or coming soon, sort by date, title or genre, and add any of them to your library. Checked again every 12 hours, or with "Check again". Covers download in the desktop apps, straight from Google Books. Fantasy books that are really love stories, and romances set in fantasy worlds, are sorted into Romantasy. Open Library is searched too, so the tab still works when Google Books is busy or refuses, and any error says what the site answered.
- **Updates take effect straight away:** starting a new version of the desktop app now replaces an older copy that was still running in the background (before, the old version kept being shown), and open Storytime windows reload to the new version.
- **Discover pages:** 25 books a page, with page buttons under the grid.
- **Choose a browser (Linux):** `--browser zen` (or firefox, librewolf, brave…) makes Storytime open in that browser instead of your default one.
- **Covers on For You and Discover:** the desktop apps download real covers for recommended and popular books, working through whatever's on screen.
- **Fix:** the desktop apps now include the Discover lists, so Discover and the popular picks on For You are no longer empty.
- **One Library page:** the Books page is now Library and opens first. Its tabs hold everything that was on the old home page: Reading has the progress cards, TBR has the ordered queue with quick-add, Interested has its list with quick-add, and the stats sit above the tabs.
- **Simpler genres:** every book now uses one of 19 genres (Fantasy, Romantasy, Science fiction, Horror, Mystery & thriller, Romance, Historical fiction, Literary fiction, Classics, Young adult, Children's, Comics & graphic novels, Poetry & drama, Other fiction, Biography & memoir, History, Science & nature, Self-help & psychology, Other nonfiction). Genres from websites, imports and Claude are turned into these, vague ones like "Fiction" or "General" are worked out from the book's description, and the book editor has a dropdown instead of free text. Existing books are converted once.
- **Calendar:** "Add reading on this day" lists only books you're currently reading.
- **Search finds authors:** "Search online" now also finds authors on Open Library, with their life years, best-known book and number of works. Open one to see their details and every book they've written, with what you've read and buttons to add the rest. Authors already in your library are listed in search results too. Lesser-known and self-published authors are found through Google Books as well, and you can look up any name as an author even when no site lists them. Misspelt names get "Did you mean…" suggestions ("Christopher Rucchio" finds Christopher Ruocchio).
- **Calendar progress:** each cover on the calendar shows how far into the book you were by the end of that day: the page you'd reached for books tracked by pages, or a percentage. Tap a day to see how much that day added.
- Calendar covers are the right size on phones again.
- **Import from StoryGraph:** a StoryGraph export now brings across read status, star ratings (quarter stars included), reading dates, reviews, format and tags.
- **Exports from other apps** (such as Pagebound): common column names for titles, authors, statuses, ratings, start and finish dates and format are recognised.
- **Better Goodreads import:** format, reviews and private notes, and genres from your shelves (skipping shelves like "favorites"). Books already in your library are recognised by ISBN as well as by title.
- **Mac app:** a signed (ad hoc) `Storytime.app` for Apple Silicon and Intel Macs, delivered as a .dmg. Your library is kept in `~/Library/Application Support/Storytime`.

## 1.0.0 (first public release)

**Catalog**
- Track books by status: reading, TBR, interested, read, on the shelf, wishlist, lent out, didn't finish.
- Reading progress by pages or percentage, plus a reading calendar of covers.
- Quarter-star ratings, thoughts tied to where you were in the book, and Top 5 lists (all time and per year).
- Yearly stats for books and pages, with an estimate where page counts are missing.
- Books page with a list or a grid of covers, filters, search and sort.
- Authors and publishers pages, author bibliographies, and automatic author details. "King, Stephen" and "Stephen King" are recognised as the same author.
- Add books by hand, from ebook files (EPUB, PDF, Kindle, TXT), from a list, or by searching online. Details and genres fill in automatically.
- Discover lists, recommendations and a cover library.
- Rename your library, back up and restore in one file, and choose from seven animated themes, each with day and night versions.

**Reader**
- Read EPUB and text files in the app. Dropping a file onto the app adds it ready to read.
- Nine fonts, plus size, line spacing, margins, justification, hyphenation and paragraph style.
- One-page, two-page and scroll layouts, with page colours and brightness.
- Contents, search, bookmarks, highlights with notes, footnote pop-ups and read-aloud.
- Time left in the chapter and the book. Your place syncs to your reading progress.
- An optional list of phrases to hide from books.

**Desktop apps**
- Linux AppImage and Windows app with local storage, daily backups, direct online lookups and cover downloads.
- Each user account gets its own private library.
- Fonts are built in, so the apps don't contact Google Fonts.
- Optional daily update notices, and AppImage update information for Gear Lever and AppImageUpdate.
- "Report a problem" in the More menu opens a GitHub form with your version filled in.
- Early builds called Home Library: your library and settings move across automatically.

**Safety**
- Limits on how big an ebook may unpack, so a damaged or booby-trapped file can't freeze the app.
- Different authors who share a first and last name but have different middle initials (John A. Smith, John B. Smith) are no longer merged.
