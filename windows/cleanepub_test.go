package main

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const oceanMark = `<div style="float: none; margin: 10px 0px 10px 0px; text-align: center;"><p><a href="https://oceanofpdf.com"><i>OceanofPDF.com</i></a></p></div>`

// an EPUB laid out as OceanofPDF hands them out: the link at the end of each chapter, and a stray file
func oceanEPUB(t *testing.T, chapters ...string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	when := time.Date(2024, 3, 1, 12, 0, 0, 0, time.UTC)
	add := func(name, body string, m uint16) {
		w, err := z.CreateHeader(&zip.FileHeader{Name: name, Method: m, Modified: when})
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(body))
	}
	add("META-INF/container.xml", `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`, zip.Deflate)
	add("OEBPS/content.opf", `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Seed - OceanofPDF.com</dc:title><dc:creator>Ania Ahlborn</dc:creator></metadata><manifest/><spine/></package>`, zip.Deflate)
	for i, c := range chapters {
		add("OEBPS/ch"+string(rune('1'+i))+".xhtml", c, zip.Deflate)
	}
	add("OEBPS/images/cover.jpg", "\xff\xd8 not really a picture \xff\xd9", zip.Store)
	add("oceanofpdf.com", "oceanofpdf.com\n", zip.Deflate)
	add("mimetype", "application/epub+zip", zip.Deflate) // where OceanofPDF puts it: not first, and packed
	z.Close()
	return b.Bytes()
}

func chapter(body string) string {
	return `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ch</title></head><body><h2>CHAPTER 1</h2><p>The lamp was lit.</p>` + body + `</body></html>`
}

func filesOf(t *testing.T, b []byte, cleaned bool) map[string]string {
	t.Helper()
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for i, f := range z.File {
		r, _ := f.Open()
		d, _ := io.ReadAll(r)
		out[f.Name] = string(d)
		if cleaned && i == 0 && (f.Name != "mimetype" || f.Method != zip.Store) {
			t.Fatalf("mimetype has to stay first and unpacked: %s %d", f.Name, f.Method)
		}
	}
	return out
}

func TestCleanEPUB(t *testing.T) {
	in := oceanEPUB(t, chapter(oceanMark), chapter(`<p><a href="https://oceanofpdf.com"><i>OceanofPDF.com</i></a></p>`), chapter(`<p>Nothing to see.</p>`))
	var out bytes.Buffer
	n, err := cleanEPUB(bytes.NewReader(in), int64(len(in)), &out)
	if err != nil || n != 4 { // two chapters, the title, the stray file
		t.Fatalf("removed %d, %v", n, err)
	}
	got := filesOf(t, out.Bytes(), true)
	before := filesOf(t, in, false)
	for name, body := range got {
		if strings.Contains(strings.ToLower(body+name), "oceanofpdf") {
			t.Fatalf("%s still has it: %s", name, body)
		}
	}
	if _, ok := got["oceanofpdf.com"]; ok || len(got) != len(before)-1 {
		t.Fatal("the stray file should go, and nothing else")
	}
	if got["OEBPS/ch1.xhtml"] != chapter("") || got["OEBPS/ch3.xhtml"] != before["OEBPS/ch3.xhtml"] || got["OEBPS/images/cover.jpg"] != before["OEBPS/images/cover.jpg"] {
		t.Fatalf("only the link goes:\n%s", got["OEBPS/ch1.xhtml"])
	}
	if !strings.Contains(got["OEBPS/content.opf"], "<dc:title>Seed</dc:title>") {
		t.Fatalf("title: %s", got["OEBPS/content.opf"])
	}
	// the same book always comes out the same, and a clean book has nothing to take out
	var again bytes.Buffer
	cleanEPUB(bytes.NewReader(in), int64(len(in)), &again)
	if !bytes.Equal(again.Bytes(), out.Bytes()) {
		t.Fatal("cleaning the same book twice should give the same bytes")
	}
	var twice bytes.Buffer
	if n, _ := cleanEPUB(bytes.NewReader(out.Bytes()), int64(out.Len()), &twice); n != 0 || twice.Len() != 0 {
		t.Fatalf("a clean book: %d", n)
	}
	// the text around it is kept: words either side keep their gap
	if got, n := cleanText(`<p>Read more at OceanofPDF.com today</p>`); got != `<p>Read more at today</p>` || n != 1 {
		t.Fatalf("plain text: %q %d", got, n)
	}
	if got, _ := cleanText(`<a href="https://example.com/oceanofpdf.com-review">a review</a>`); !strings.Contains(got, "example.com/oceanofpdf.com-review") {
		t.Fatalf("never inside a tag: %q", got)
	}
	if _, err := cleanEPUB(bytes.NewReader([]byte("not a zip")), 9, io.Discard); err == nil {
		t.Fatal("not an EPUB should say so")
	}
}

func TestCleanEpubRoute(t *testing.T) {
	in := oceanEPUB(t, chapter(oceanMark))
	rec := httptest.NewRecorder()
	cleanEpubRoute(rec, httptest.NewRequest("POST", "/api/cleanepub", bytes.NewReader(in)))
	if rec.Code != 200 || rec.Header().Get("X-Storytime-Removed") != "3" || strings.Contains(strings.ToLower(rec.Body.String()), "oceanofpdf") {
		t.Fatalf("%d %s", rec.Code, rec.Header().Get("X-Storytime-Removed"))
	}
	cleaned := rec.Body.Bytes()
	rec = httptest.NewRecorder()
	cleanEpubRoute(rec, httptest.NewRequest("POST", "/api/cleanepub", bytes.NewReader(cleaned)))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"removed":0`) {
		t.Fatalf("a clean book: %d %s", rec.Code, rec.Body.String())
	}
}

func TestCleanFolder(t *testing.T) {
	dir := t.TempDir()
	in := oceanEPUB(t, chapter(oceanMark))
	os.MkdirAll(filepath.Join(dir, "Ania Ahlborn"), 0o755)
	p := filepath.Join(dir, "Ania Ahlborn", "Seed.epub")
	os.WriteFile(p, in, 0o644)
	keep := filepath.Join(dir, "Clean.epub")
	clean := oceanEPUB(t, chapter(""))
	var c bytes.Buffer
	cleanEPUB(bytes.NewReader(clean), int64(len(clean)), &c)
	os.WriteFile(keep, c.Bytes(), 0o644)
	if code := cleanFolder(dir); code != 0 {
		t.Fatal("exit", code)
	}
	b, _ := os.ReadFile(p)
	var want bytes.Buffer
	cleanEPUB(bytes.NewReader(in), int64(len(in)), &want)
	if !bytes.Equal(b, want.Bytes()) {
		t.Fatal("a book cleaned in a folder should be the same bytes as the same book cleaned when added")
	}
	if k, _ := os.ReadFile(keep); !bytes.Equal(k, c.Bytes()) {
		t.Fatal("a clean book is left alone")
	}
	if ents, _ := os.ReadDir(filepath.Join(dir, "Ania Ahlborn")); len(ents) != 1 {
		t.Fatal("nothing left beside it")
	}
}
