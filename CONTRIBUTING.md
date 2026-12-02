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
linux/              the Linux AppImage: a small Python server and the page's bridge to it (shim.js)
windows/            the same server in Go, used by the Windows, Mac and Linux Desktop apps
tests/              tests for the page's logic and the servers
```

1. **Edit the files in `web/src`,** not `web/index.html`. Then run `python3 tools/join.py` to rebuild `web/index.html`, and commit both. GitHub checks that they match.
2. **Keep the page self-contained.** It runs as one file with no build tools, frameworks or downloads, so it works offline and inside Claude. Plain JavaScript and CSS only.
3. **Run the tests:**
   ```
   node --test tests/*.test.mjs
   python3 -m unittest discover -s tests
   ./build.sh            # builds the Linux AppImage and Windows app
   ```
4. **Try it by hand:** run `dist/Storytime-x86_64.AppImage`, or open `web/index.html` through the app, and check the thing you changed at a phone size as well as on a desktop.
5. **Add a line to `CHANGELOG.md`** under "Unreleased", written for the people who use the app.

### Style

- Text people see is plain and friendly: "Couldn't reach Open Library" rather than "Error 503". Use sentence case for buttons and headings.
- Anything that shows text from a book or a website goes through `esc()` before it's put into the page.
- Dates are stored as `YYYY-MM-DD` in the reader's own time zone (`ymd()`, `today()`).
- Keep it fast with big libraries: lists are drawn in chunks, and hidden pages aren't redrawn. `tools/make_big_library.py` makes a 5,000-book test library.

## Privacy

Storytime keeps everything on the user's computer. A change that sends anything new to another service needs a good reason, should be something the user asked for, and must be added to [PRIVACY.md](PRIVACY.md).

## Licence

Storytime is under the [MIT licence](LICENSE). By contributing you agree your work is shared under it too.

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
