package main

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const kepubTestPage = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>One. Two.</title><style>p { margin: 0 } /* a. b. */</style></head>
<body class="x">
<!-- a note. Not text. -->
<h1 id="c1">Chapter One</h1>
<p>It was a dark night. "Who's there?" she asked&#8230; Nobody answered! The end&amp;more.</p>
<p class="q" title="a > b. c">He said, “Go.” Then <em>he went. Quickly.</em> Mr. Smith waved.</p>
<svg xmlns="http://www.w3.org/2000/svg"><text>Not. Wrapped.</text></svg>
<script><![CDATA[ if (a < b) { x = "y. z"; } ]]></script>
<p>Wait…  what?</p>
<br/>
<ul><li>One item.</li>
<li>Two</li></ul>
</body>
</html>`

func TestKepubPage(t *testing.T) {
	out, ok := kepubPage([]byte(kepubTestPage))
	if !ok {
		t.Fatal("not converted")
	}
	s := string(out)
	if !wellFormed(out) {
		t.Fatalf("not well formed:\n%s", s)
	}
	// every word is still there, in order
	strip := regexp.MustCompile(`<span class="koboSpan" id="kobo\.\d+\.\d+">|</span>|<div id="book-columns"><div id="book-inner">|</div></div>`)
	if strip.ReplaceAllString(s, "") != kepubTestPage {
		t.Fatalf("the text changed:\n%s", s)
	}
	for _, want := range []string{
		`<body class="x"><div id="book-columns"><div id="book-inner">`,
		`<span class="koboSpan" id="kobo.1.1">Chapter One</span>`,
		`<span class="koboSpan" id="kobo.2.1">It was a dark night. </span><span class="koboSpan" id="kobo.2.2">"Who's there?" </span>`,
		`Nobody answered! </span><span class="koboSpan" id="kobo.2.4">The end&amp;more.</span>`,
		`“Go.” </span>`,
		`<em><span class="koboSpan" id="kobo.3.3">he went. </span><span class="koboSpan" id="kobo.3.4">Quickly.</span></em>`,
		`<text>Not. Wrapped.</text>`,
		`x = "y. z"`,
		`<title>One. Two.</title>`,
		`<!-- a note. Not text. -->`,
		`Wait…  </span><span class="koboSpan" id="kobo.4.2">what?</span>`,
		`</ul>
</div></div></body>`,
	} {
		if !strings.Contains(s, want) {
			t.Errorf("missing %q in\n%s", want, s)
		}
	}
	ids := regexp.MustCompile(`id="(kobo\.\d+\.\d+)"`).FindAllStringSubmatch(s, -1)
	seen := map[string]bool{}
	for _, m := range ids {
		if seen[m[1]] {
			t.Fatalf("id %s twice", m[1])
		}
		seen[m[1]] = true
	}
	// again: left alone
	if again, _ := kepubPage(out); !bytes.Equal(again, out) {
		t.Fatal("a Kobo page was worked on twice")
	}
	if _, ok := kepubPage([]byte("<p>no body. here.</p>")); ok {
		t.Fatal("a page with no body")
	}
}

func makeEPUB(t *testing.T, files map[string]string) []byte {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	w, _ := z.CreateHeader(&zip.FileHeader{Name: "mimetype", Method: zip.Store})
	w.Write([]byte("application/epub+zip"))
	for _, name := range []string{"META-INF/container.xml", "OEBPS/content.opf", "OEBPS/ch1.xhtml", "OEBPS/cover.jpg"} {
		if c, ok := files[name]; ok {
			w, _ := z.Create(name)
			w.Write([]byte(c))
		}
	}
	z.Close()
	return b.Bytes()
}

func epubFiles(t *testing.T, b []byte) map[string]string {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	m := map[string]string{}
	for i, f := range z.File {
		if i == 0 && (f.Name != "mimetype" || f.Method != zip.Store) {
			t.Fatal("mimetype has to come first, unpacked")
		}
		rc, _ := f.Open()
		d, _ := io.ReadAll(rc)
		rc.Close()
		m[f.Name] = string(d)
	}
	return m
}

var kepubFiles = map[string]string{
	"META-INF/container.xml": `<container/>`,
	"OEBPS/content.opf":      `<package><metadata/></package>`,
	"OEBPS/ch1.xhtml":        `<html><body><p>One. Two.</p></body></html>`,
	"OEBPS/cover.jpg":        "\xff\xd8 a picture",
}

func TestKepubEPUB(t *testing.T) {
	var out bytes.Buffer
	if err := kepubEPUB(makeEPUB(t, kepubFiles), &out); err != nil {
		t.Fatal(err)
	}
	m := epubFiles(t, out.Bytes())
	if m["OEBPS/cover.jpg"] != kepubFiles["OEBPS/cover.jpg"] || m["OEBPS/content.opf"] != kepubFiles["OEBPS/content.opf"] {
		t.Fatal("the rest of the book should be as it was")
	}
	if !strings.Contains(m["OEBPS/ch1.xhtml"], `<span class="koboSpan" id="kobo.1.2">Two.</span>`) {
		t.Fatal(m["OEBPS/ch1.xhtml"])
	}
	// the same book comes out the same
	var again bytes.Buffer
	kepubEPUB(makeEPUB(t, kepubFiles), &again)
	if !bytes.Equal(again.Bytes(), out.Bytes()) {
		t.Fatal("not the same twice")
	}
	// fixed layout: left alone
	fx := map[string]string{}
	for k, v := range kepubFiles {
		fx[k] = v
	}
	fx["OEBPS/content.opf"] = `<package><meta property="rendition:layout">pre-paginated</meta></package>`
	if err := kepubEPUB(makeEPUB(t, fx), io.Discard); err != errNoKepub {
		t.Fatal("a fixed-layout book should go as it is")
	}
	// pages with odd names, found through the book's own list
	odd := map[string]string{"META-INF/container.xml": "<container/>", "OEBPS/cover.jpg": "x",
		"OEBPS/content.opf": `<package><manifest><item id="a" href="ch1.xhtml" media-type="application/xhtml+xml"/><opf:item href='Text/ch%202.html_split_000' media-type='application/xhtml+xml'/></manifest></package>`,
		"OEBPS/ch1.xhtml":   `<html><body><p>One.</p></body></html>`}
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for _, n := range []string{"META-INF/container.xml", "OEBPS/content.opf", "OEBPS/ch1.xhtml", "OEBPS/Text/ch 2.html_split_000"} {
		w, _ := z.Create(n)
		if n == "OEBPS/Text/ch 2.html_split_000" {
			w.Write([]byte(`<html><body><p>Two. Three.</p></body></html>`))
		} else {
			w.Write([]byte(odd[n]))
		}
	}
	z.Close()
	out.Reset()
	if err := kepubEPUB(b.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(epubFiles(t, out.Bytes())["OEBPS/Text/ch 2.html_split_000"], `id="kobo.1.2">Three.`) {
		t.Fatal("a page with an odd name was missed")
	}
	if err := kepubEPUB([]byte("not a zip"), io.Discard); err != errNoKepub {
		t.Fatal("not a book")
	}
}

func TestKoboSendKepub(t *testing.T) {
	blobDir = filepath.Join(t.TempDir(), "blobs")
	os.MkdirAll(blobDir, 0o700)
	book := makeEPUB(t, kepubFiles)
	os.WriteFile(filepath.Join(blobDir, "blobKEP11111"), book, 0o600)
	os.WriteFile(filepath.Join(blobDir, "blobKEP22222"), book, 0o600)
	os.WriteFile(filepath.Join(blobDir, "blobKEP33333"), []byte("not really an epub"), 0o600)
	dev := koboDev{Path: fakeKobo(t, "testdata/kobo")}
	dir := filepath.Join(dev.Path, "Storytime")
	// one sent before as a plain EPUB
	if out := koboSend(dev, []koboItem{{ID: "k2", Blob: "blobKEP22222", Name: "Old One", Kind: "epub"}}); out["sent"] != 1 {
		t.Fatal(out)
	}
	out := koboSend(dev, []koboItem{
		{ID: "k1", Blob: "blobKEP11111", Name: "New One", Kind: "epub", Kepub: true},
		{ID: "k2", Blob: "blobKEP22222", Name: "Old One", Kind: "epub", Kepub: true},
		{ID: "k3", Blob: "blobKEP33333", Name: "Odd One", Kind: "epub", Kepub: true},
	})
	if out["sent"] != 2 || out["already"] != 1 {
		t.Fatalf("%+v", out)
	}
	b, err := os.ReadFile(filepath.Join(dir, "New One.kepub.epub"))
	if err != nil || !strings.Contains(epubFiles(t, b)["OEBPS/ch1.xhtml"], "koboSpan") {
		t.Fatal("no Kobo EPUB", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "Old One.kepub.epub")); err == nil {
		t.Fatal("a book already on the Kobo as an EPUB shouldn't be sent again")
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "Odd One.epub")); string(b) != "not really an epub" {
		t.Fatal("a book that can't be made a Kobo EPUB goes as it is")
	}
	if man := readManifest(dev.Path); man["New One.kepub.epub"] != "k1" {
		t.Fatalf("%+v", man)
	}
	if again := koboSend(dev, []koboItem{{ID: "k1", Blob: "blobKEP11111", Name: "New One", Kind: "epub", Kepub: true}}); again["already"] != 1 {
		t.Fatalf("again: %+v", again)
	}
	if koboFileName("A.kepub.epub", "kepub") != "A.kepub.epub" {
		t.Fatal(koboFileName("A.kepub.epub", "kepub"))
	}
}
