# Contributing to Storytime

Thanks for wanting to help. Bug reports, ideas, fixes and translations are all welcome.

## Reporting a bug or suggesting an idea

Use the [issue forms](https://github.com/mechplaysgames/Storytime/issues/new/choose). For a bug, say which version you're on (More → shown at the bottom of the menu), which system, and what you did just before it went wrong. A screenshot helps.

Please don't put your whole library or personal notes in an issue. If an import misbehaves, a few made-up rows in the same format are enough.

For a security problem, see [SECURITY.md](SECURITY.md) instead of opening a public issue.

For a question, an idea you want to talk through first, or to show how you use Storytime, start a thread in [Discussions](https://github.com/mechplaysgames/Storytime/discussions).

## Changing the code

```
web/src/            the app, by feature: page/ (HTML), css/, js/, joined in the order in web/src/order.txt
tools/join.py       web/src → web/index.html
tools/ship.sh       join, test, commit, push and build in one go
web/shim.js         the page's bridge to the local server
windows/            the local server, in Go, that every desktop app runs (Linux, Windows, Mac, the Flatpak)
linux/              the AppImage's launcher (linux/AppDir) and the Desktop app's window (linux/desktop)
tests/              tests for the page's logic and the server
```

1. **Edit the files in `web/src`,** not `web/index.html`. Then run `python3 tools/join.py` to rebuild `web/index.html`, and commit both. GitHub checks that they match.
2. **Keep the page self-contained.** It runs as one file with no build tools, frameworks or downloads, so it works offline and inside Claude. Plain JavaScript and CSS only.
3. **Run the tests:**
   ```
   tools/ship.sh --check        # joins the page and runs the page, server and Go tests
   ./build.sh                   # builds the Linux AppImage and Windows app
   ```
   `tools/ship.sh "What changed"` does the same, then commits, pushes and builds `dist/`. The browser checks below (accessibility, the reader, translations, the desktop features) take longer and run on GitHub with every push; run the ones for the part you changed.
4. **Try it by hand:** run `dist/Storytime-x86_64.AppImage`, or open `web/index.html` through the app, and check the thing you changed at a phone size as well as on a desktop.
5. **Add a line to `CHANGELOG.md`** under the next version's heading at the top (start one if there isn't one yet), written for the people who use the app.

### Style

- Text people see is plain and friendly: "Couldn't reach Open Library" rather than "Error 503". Use sentence case for buttons and headings.
- Anything that shows text from a book or a website goes through `esc()` before it's put into the page.
- Dates are stored as `YYYY-MM-DD` in the reader's own time zone (`ymd()`, `today()`).
- Keep it fast with big libraries: lists are drawn in chunks, and hidden pages aren't redrawn. `tools/make_big_library.py` makes a 5,000-book test library.

## Accessibility

Storytime should work with only a keyboard and with a screen reader. `python3 tools/check_accessibility.py` opens the demo and checks every page, view and dialog: every control has a name, pictures have alt text, text meets WCAG contrast, focus moves into each dialog and stays there, and every Tab stop shows a focus ring. It runs on every push in the Classic theme by day and by night; pass themes to check others, for example `python3 tools/check_accessibility.py galaxy:dark beach:light`.

## The reader

`python3 tools/check_reader.py` opens the demo with a test EPUB, comic and PDF it makes itself, and checks the reader: read aloud word by word and the sleep timer, word look-up, highlight export, Go to, auto-scroll, tap zones, keyboard shortcuts, reading time, and the contrast and names of the reader's own controls in every page colour. It runs on every push. Pass a folder to save screenshots: `python3 tools/check_reader.py /tmp/shots`. `tools/check_places.py`, which it runs at the end and which also runs alone, checks getting around: chapter ends, search, notes, equations and tables, and Back after a jump.

## The library's data

`python3 tools/check_library.py` starts the local server with an empty library of its own and checks that nothing is lost or changed without being asked: importing and exporting, the book form, lending, Undo, duplicates, series, a full disk, and Restore in a frame that blocks pop-ups, as in Claude. It runs on every push.

`python3 tools/check_lookups.py` checks looking books up online, with the websites played by the script: slow, wrong and missing answers. It runs on every push.

`xvfb-run -a python3 tools/check_window.py` opens the Desktop app's own window with a real Electron and a library of its own, and checks restarting after an update, closing the window with Use away from home on, and downloads. It runs on every push.

## Audiobooks

`python3 tools/check_audiobooks.py` makes audiobooks in several files, adds them, plays across the files, and checks the small player at the bottom, bookmarks and keeping a book on the device. It needs ffmpeg and runs on every push.

## Switching and phones

`python3 tools/check_switch.py` makes an ebook and has espeak-ng read it out as an audiobook, so it knows which second goes with which sentence, and checks how close switching between them lands. It then keeps both on a pretend phone, stops the server, and checks they still open. It needs ffmpeg and espeak-ng.

## Speed

`python3 tools/check_speed.py` fills a fresh library with 10,000 made-up books and times opening it, searching, scrolling and changing pages, in English and Japanese (`python3 tools/check_speed.py 20000 ru` for other sizes and languages). As of 1.7.0, on a typical laptop, everything takes under half a second and opening the library under a second. Run it after changes to lists, stats or the translation engine.

## Translations

Storytime is written in English, and the words on screen are swapped for another language as they appear. Each language is one file in `web/src/lang/`, such as `es.js` for Spanish. Book titles, authors and anything people type are never changed.

**To fix a translation**, find the English text in the language's file and change the text after the colon. The Spanish, Russian, French, German, Portuguese, Italian, Japanese, Chinese, Korean, Polish and Dutch were made by machine with Claude and haven't been checked by native speakers yet, so corrections are very welcome. If you'd rather not open a pull request, use the [Fix a translation](https://github.com/mechplaysgames/Storytime/issues/new?template=translation.yml) form (also under **More → Language → Help translate…** in the app) or reply in your language's review discussion. Tick the box on the form, or say so in your pull request, to be listed below.

**Translators who've checked a language:** none yet. Be the first!

**To add a language**, copy `es.js` to a file named after the language's two-letter code (`fr.js`, `de.js`), change `I18N_LANGS.es` and `name` at the top, translate the text on the right of each line, and add the file to `web/src/order.txt` under `lang/es.js`. It then appears under **More → Language**, and is chosen automatically for people whose computer uses that language.

The file has two parts:

- `strings` are whole pieces of text: `"Add a book":"Añadir un libro"`.
- `patterns` are text with something filled in. In the English, `{n}` stands for a number, `{d}` for a date and `{}` for anything else: `"Show {n} more":"Mostrar {} más"`. In your translation, `{}` puts the pieces back in the same order; use `{1}`, `{2}` and so on to put them in a different order. Where a word changes with the number, list its forms after the piece's number, in the order one, few, many: `"{n} books":"{} {1|книга|книги|книг}"` gives 1 книга, 3 книги, 5 книг (see `ru.js`). Prefer `{n}` and `{d}` over `{}`, so a book title can't be mistaken for one of these.

**When a change adds text,** list each new piece in a file, one per line, starting with `S|` for whole pieces of text or `P|` for patterns, exactly as it appears in the code. `python3 tools/add_translations.py todo new.txt` drops any a language already has. Put the translations in a folder with one file per language (`de.txt`, `ja.txt` …), in the same order, one per line, then `python3 tools/add_translations.py add new.txt folder/ 2.4.0` checks every line (the counts, and that each pattern keeps its pieces) and adds them all, under a heading for the version.

To see what still shows in English, run `python3 tools/check_translations.py`: it opens the demo, goes through every page and dialog, and lists any text a language has no entry for (it runs on every push too). Then `node --test tests/` checks the files themselves, and `python3 tools/make_shots.py` retakes the website's screenshot in every language. Dates and month names follow the chosen language by themselves. If the language's letters aren't in the heading font (Young Serif has no Cyrillic, for example), add `fonts:true` after its `name`, as `ru.js` does, so headings use Literata instead. The Desktop app's menu and the few pages the server shows by itself have their own short lists of text, in `linux/desktop/main.js`, `windows/main.go` and `linux/AppDir/usr/share/storytime/server.py`.

## Making a release

Releases are made by the project's owner. The steps, each time:

1. **Get it ready:** bump `APP_VERSION` and `NEWS` in `web/src/js/18-settings.js`, the version in `linux/desktop/package.json`, the heading in `CHANGELOG.md` and a `<release>` in `flatpak/*.metainfo.xml`; translate the new `NEWS` lines; ship it with `tools/ship.sh` and wait for every check on GitHub to pass.
2. **Publish it on GitHub:** Releases → Draft a new release, tag `vX.Y.Z` on `main`, title `Storytime X.Y.Z`, the `CHANGELOG.md` section as the notes, then **Publish release**.
3. **Wait for "Build and release":** it builds the AppImages, the Windows app, both Mac apps and the Flatpak bundle and attaches them, with `SHA256SUMS.txt`.
4. **Wait for "Website":** it rebuilds the site and the Flatpak repository, which is when installed Flatpaks see the update.
5. **Check the files:** download them and run `sha256sum -c SHA256SUMS.txt`; the AppImage's page should show the new version.
6. **Hand them out:** put the AppImages where they're used, and refresh anything else that carries the page (such as the copies on Claude, made from `web/index.html` and `web/blank.html`).

### Signing the Flatpak repository

`tools/flatpak_key.sh`, run once by the owner, makes the key that signs it. The private half goes into the `FLATPAK_GPG_KEY` secret on GitHub, and somewhere safe offline; the public half, `flatpak/storytime.gpg`, is committed after that. Until then the repository is unsigned. Anyone who installed before it was signed can turn checking on with `flatpak remote-modify --user --gpg-import=storytime.gpg --gpg-verify storytime`.

## Privacy

Storytime keeps everything on the user's computer. A change that sends anything new to another service needs a good reason, should be something the user asked for, and must be added to [PRIVACY.md](PRIVACY.md).

## Licence

Storytime is under the [MIT licence](LICENSE). By contributing you agree your work is shared under it too.

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
