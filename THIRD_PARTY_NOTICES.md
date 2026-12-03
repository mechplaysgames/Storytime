# Third-party notices

Storytime's own code is under the MIT License (see `LICENSE`). It also uses or ships the following.

## Shipped inside the Linux AppImage

**AppImage type 2 runtime** (`tools/appimage-runtime-x86_64`, prepended to the AppImage), from the AppImage project, https://github.com/AppImage/type2-runtime. The runtime is MIT-licensed. It is a static build that includes:
- **squashfuse**: BSD 2-Clause License
- **libfuse**: GNU LGPL 2.1. The source is at https://github.com/libfuse/libfuse.
- **zstd**: BSD License
- **zlib**: zlib License

The full license texts are in the upstream repositories linked above.

## Shipped inside both desktop apps

**Fonts**, from [Google Fonts](https://fonts.google.com): Young Serif, Inter Tight, Literata, Merriweather, Atkinson Hyperlegible, Inter and JetBrains Mono. All are under the SIL Open Font License 1.1. Their licence texts ship with the apps as `fonts/LICENSES.txt`. The Claude version, and desktop builds made without the fonts folder, load the same fonts from Google Fonts instead.

**OpenDyslexic**, by Abbie Gonzalez, from [Fontsource](https://fontsource.org): SIL Open Font License 1.1.

**PDF.js** (`fonts/pdf-min.mjs`, `fonts/pdf-worker.mjs`), by Mozilla, for reading PDFs: Apache License 2.0. Builds without it load PDF.js from the jsDelivr CDN the first time a PDF is opened.

**Open English WordNet 2025** (`fonts/dict-en.gz`), the offline dictionary behind Define for English books, made from https://github.com/globalwordnet/english-wordnet by `tools/build_dictionary.py`: Creative Commons Attribution 4.0 International License, © the Open English WordNet team, based on Princeton WordNet 3.0 (© 2006 Princeton University, WordNet License). Words it doesn't have are looked up on Wiktionary.

The licence texts for all of these ship with the apps in `fonts/LICENSES.txt`.

## Used at run time (not shipped)

- **Update notices** in the desktop apps read the latest release from the [GitHub API](https://docs.github.com/en/rest/releases/releases).

- **Book details and covers** come from [Open Library](https://openlibrary.org) (Internet Archive) and the [Google Books API](https://developers.google.com/books), subject to their terms of use.
- **Author details** are drawn from [Wikipedia](https://www.wikipedia.org). Wikipedia text is available under the [Creative Commons Attribution-ShareAlike 4.0 License](https://creativecommons.org/licenses/by-sa/4.0/). Storytime credits Wikipedia on each author page it filled in and links to the article.

## Building

The Windows app is written in Go and uses only the Go standard library (BSD 3-Clause License). The Linux server uses only the Python standard library (PSF License).
