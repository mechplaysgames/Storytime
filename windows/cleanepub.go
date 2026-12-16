package main

// Some download sites put their name into every EPUB they hand out: OceanofPDF adds a centred
// "OceanofPDF.com" link at the end of every chapter, and a stray file named after itself. cleanEPUB takes
// those out. It changes nothing else: every other file is copied byte for byte, and a book whose pages
// wouldn't read properly afterwards is left exactly as it was. The same book always comes out the same,
// byte for byte, so a book cleaned here and the same file cleaned in a folder can be told to be one book.

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

var (
	// the block each chapter ends with: <div …><p><a href="https://oceanofpdf.com"><i>OceanofPDF.com</i></a></p></div>
	oceanBlock = regexp.MustCompile(`(?is)<div[^>]*>\s*<p[^>]*>\s*<a\s[^>]*oceanofpdf\.com[^>]*>(?:\s*<[^>]{1,40}>)*\s*(?:https?://)?(?:www\.)?oceanofpdf\.com/?\s*(?:</[^>]{1,40}>\s*)*</a>\s*</p>\s*</div>`)
	// the same without the <div>, or without the <p>
	oceanPara = regexp.MustCompile(`(?is)<p[^>]*>\s*<a\s[^>]*oceanofpdf\.com[^>]*>(?:\s*<[^>]{1,40}>)*\s*(?:https?://)?(?:www\.)?oceanofpdf\.com/?\s*(?:</[^>]{1,40}>\s*)*</a>\s*</p>`)
	oceanLink = regexp.MustCompile(`(?is)<a\s[^>]*oceanofpdf\.com[^>]*>(?:\s*<[^>]{1,40}>)*\s*(?:https?://)?(?:www\.)?oceanofpdf\.com/?\s*(?:</[^>]{1,40}>\s*)*</a>`)
	// its name left in a title or a line of text: " - OceanofPDF.com", "(OceanofPDF.com)", "_OceanofPDF.com_"
	oceanText = regexp.MustCompile(`(?i)[\s_]*[-–—|:(\[]?[\s_]*(?:https?://)?(?:www\.)?oceanofpdf\.com/?[\s_]*[)\]]?`)
	oceanAny  = regexp.MustCompile(`(?i)ocean\s*of\s*pdf`)
)

var errNotEPUB = errors.New("this isn't an EPUB")

// cleanText takes the site's name out of one page; n is how many places it was in
func cleanText(s string) (string, int) {
	n := 0
	for _, re := range []*regexp.Regexp{oceanBlock, oceanPara, oceanLink} {
		s = re.ReplaceAllStringFunc(s, func(string) string { n++; return "" })
	}
	// what's left is plain text (a title, a line): only where it's text, never inside a tag
	if oceanAny.MatchString(s) {
		var b strings.Builder
		for i := 0; i < len(s); {
			j := strings.IndexByte(s[i:], '<')
			if j < 0 {
				j = len(s) - i
			}
			text := s[i : i+j]
			text = oceanText.ReplaceAllStringFunc(text, func(m string) string {
				n++
				// keep a word gap where it stood between two words
				if strings.HasPrefix(m, " ") && strings.HasSuffix(m, " ") {
					return " "
				}
				return ""
			})
			b.WriteString(text)
			i += j
			if i < len(s) {
				k := strings.IndexByte(s[i:], '>')
				if k < 0 {
					b.WriteString(s[i:])
					break
				}
				b.WriteString(s[i : i+k+1])
				i += k + 1
			}
		}
		s = b.String()
	}
	return s, n
}

func wellFormed(b []byte) bool {
	d := xml.NewDecoder(bytes.NewReader(b))
	d.Strict = false
	d.AutoClose = xml.HTMLAutoClose
	d.Entity = xml.HTMLEntity
	d.CharsetReader = func(_ string, r io.Reader) (io.Reader, error) { return r, nil }
	depth := 0
	for {
		t, err := d.Token()
		if err == io.EOF {
			return depth == 0
		}
		if err != nil {
			return false
		}
		switch t.(type) {
		case xml.StartElement:
			depth++
		case xml.EndElement:
			depth--
		}
	}
}

func isPageFile(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".html", ".xhtml", ".htm", ".xml", ".opf", ".ncx":
		return true
	}
	return false
}

// cleanEPUB writes the cleaned book to out and says how many places the site's name was taken out of.
// With nothing to take out it writes nothing and returns 0.
func cleanEPUB(r io.ReaderAt, size int64, out io.Writer) (int, error) {
	z, err := zip.NewReader(r, size)
	if err != nil {
		return 0, errNotEPUB
	}
	type change struct {
		data []byte
		drop bool
	}
	changes := map[*zip.File]change{}
	removed := 0
	for _, f := range z.File {
		base := path.Base(f.Name)
		if !strings.HasSuffix(f.Name, "/") && oceanAny.MatchString(base) && f.UncompressedSize64 < 4096 {
			changes[f] = change{drop: true} // a stray file named after the site
			removed++
			continue
		}
		if !isPageFile(f.Name) || f.UncompressedSize64 > 32<<20 {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return 0, errNotEPUB
		}
		b, err := io.ReadAll(io.LimitReader(rc, 32<<20))
		rc.Close()
		if err != nil {
			return 0, errNotEPUB
		}
		if !oceanAny.Match(b) {
			continue
		}
		s, n := cleanText(string(b))
		if n == 0 {
			continue
		}
		// a page that read properly before has to read properly after; if not, the book is left alone
		if wellFormed(b) && !wellFormed([]byte(s)) {
			return 0, nil
		}
		changes[f] = change{data: []byte(s)}
		removed += n
	}
	if removed == 0 {
		return 0, nil
	}
	zw := zip.NewWriter(out)
	// mimetype first and unpacked, as EPUB asks (some sites put it anywhere, and some readers mind)
	order := make([]*zip.File, 0, len(z.File))
	for _, f := range z.File {
		if f.Name == "mimetype" {
			order = append([]*zip.File{f}, order...)
		} else {
			order = append(order, f)
		}
	}
	for _, f := range order {
		if f.Name == "mimetype" && f.Method != zip.Store {
			rc, err := f.Open()
			if err != nil {
				return 0, errNotEPUB
			}
			b, _ := io.ReadAll(io.LimitReader(rc, 256))
			rc.Close()
			changes[f] = change{data: b}
		}
		if strings.HasSuffix(f.Name, "/") {
			continue // a folder entry: books don't need them, and some are written so they can't be copied
		}
		c, changed := changes[f]
		if c.drop {
			continue
		}
		if !changed {
			// copied as it is, still packed
			w, err := zw.CreateRaw(&f.FileHeader)
			if err != nil {
				return 0, err
			}
			rr, err := f.OpenRaw()
			if err != nil {
				return 0, err
			}
			if _, err := io.Copy(w, rr); err != nil {
				return 0, err
			}
			continue
		}
		// a changed page is kept unpacked: packing can differ between builds of Storytime, and the same book
		// has to come out the same byte for byte wherever it's cleaned
		h := &zip.FileHeader{Name: f.Name, Method: zip.Store, Modified: f.Modified, Comment: f.Comment}
		h.SetMode(f.Mode())
		w, err := zw.CreateHeader(h)
		if err != nil {
			return 0, err
		}
		if _, err := w.Write(c.data); err != nil {
			return 0, err
		}
	}
	if err := zw.Close(); err != nil {
		return 0, err
	}
	return removed, nil
}

// POST /api/cleanepub with an EPUB as the body: the cleaned EPUB (X-Storytime-Removed says how many places
// the site's name was taken out of), or {"removed":0} when there was nothing to take out
func cleanEpubRoute(w http.ResponseWriter, r *http.Request) {
	tmp, err := os.CreateTemp(workDir(), "storytime-epub-*")
	if err != nil {
		send(w, 500, "application/json", jsonErr("Couldn’t make room to tidy the book."))
		return
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	n, err := io.Copy(tmp, io.LimitReader(r.Body, 400<<20+1))
	if err != nil || n > 400<<20 {
		send(w, 400, "application/json", jsonErr("The book didn’t arrive whole. Try again."))
		return
	}
	var out bytes.Buffer
	removed, err := cleanEPUB(tmp, n, &out)
	if err != nil {
		send(w, 422, "application/json", jsonErr(sentence(err)))
		return
	}
	if removed == 0 {
		b, _ := json.Marshal(map[string]int{"removed": 0})
		send(w, 200, "application/json", b)
		return
	}
	w.Header().Set("X-Storytime-Removed", strconv.Itoa(removed))
	w.Header().Set("Cache-Control", "no-store")
	send(w, 200, "application/epub+zip", out.Bytes())
}

// cleanFolder cleans every EPUB under dir in place (only those with something to take out), and says what
// it did. Each is written beside the original and then put in its place, so nothing is ever half-written.
func cleanFolder(dir string) int {
	books, cleaned, places, failed := 0, 0, 0, 0
	filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.EqualFold(filepath.Ext(p), ".epub") || strings.HasPrefix(d.Name(), ".") {
			return nil
		}
		books++
		f, err := os.Open(p)
		if err != nil {
			failed++
			return nil
		}
		st, _ := f.Stat()
		tmp := p + ".tidy"
		out, err := os.Create(tmp)
		if err != nil {
			f.Close()
			failed++
			return nil
		}
		n, err := cleanEPUB(f, st.Size(), out)
		f.Close()
		if cerr := out.Close(); err == nil {
			err = cerr
		}
		if err != nil || n == 0 {
			os.Remove(tmp)
			if err != nil {
				failed++
				fmt.Printf("left as it was (%v): %s\n", err, p)
			}
			return nil
		}
		os.Chtimes(tmp, st.ModTime(), st.ModTime())
		if err := os.Rename(tmp, p); err != nil {
			os.Remove(tmp)
			failed++
			return nil
		}
		cleaned++
		places += n
		fmt.Printf("tidied (%d): %s\n", n, p)
		return nil
	})
	fmt.Printf("%d EPUBs looked at, %d tidied (%d places), %d couldn't be\n", books, cleaned, places, failed)
	if failed > 0 {
		return 1
	}
	return 0
}
