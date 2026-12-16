package main

import (
	"archive/zip"
	"bytes"
	"errors"
	"html"
	"io"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
)

// KEPUB: the Kobo's own kind of EPUB. It's an ordinary EPUB whose file name ends in .kepub.epub and whose text
// is cut into sentences, each in <span class="koboSpan" id="kobo.P.S">. The Kobo then reads it with its own
// faster engine: quicker page turns, page numbers per chapter, reading stats, and highlights that stick.
// Nothing in the book's words or pictures changes.

var errNoKepub = errors.New("not made into a Kobo EPUB")

// skipped: what isn't text to read
var kepubSkip = map[string]bool{"script": true, "style": true, "svg": true, "math": true, "textarea": true, "noscript": true, "head": true, "title": true, "select": true, "option": true}

// a new paragraph begins with each of these
var kepubBlock = map[string]bool{"p": true, "h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true, "div": true,
	"li": true, "blockquote": true, "td": true, "th": true, "dt": true, "dd": true, "pre": true, "figcaption": true, "caption": true,
	"section": true, "article": true, "aside": true, "header": true, "footer": true, "address": true, "center": true}

// kepubPage cuts one page's text into sentences. ok is false when it has no body to work on.
func kepubPage(b []byte) (out []byte, ok bool) {
	if bytes.Contains(b, []byte("koboSpan")) {
		return b, true // already a Kobo page
	}
	var o bytes.Buffer
	o.Grow(len(b) + len(b)/3)
	inBody, sawBody, skip, para, seg := false, false, 0, 0, 0
	n := len(b)
	for i := 0; i < n; {
		if b[i] != '<' {
			j := bytes.IndexByte(b[i:], '<')
			if j < 0 {
				j = n - i
			}
			text := b[i : i+j]
			if inBody && skip == 0 && len(bytes.TrimSpace(text)) > 0 {
				if para == 0 {
					para = 1
				}
				for _, s := range sentences(text) {
					if len(bytes.TrimSpace(s)) == 0 {
						o.Write(s)
						continue
					}
					seg++
					o.WriteString(`<span class="koboSpan" id="kobo.` + strconv.Itoa(para) + "." + strconv.Itoa(seg) + `">`)
					o.Write(s)
					o.WriteString("</span>")
				}
			} else {
				o.Write(text)
			}
			i += j
			continue
		}
		// comments, CDATA, <!DOCTYPE> and <?xml?> go across as they are
		end := 0
		switch {
		case bytes.HasPrefix(b[i:], []byte("<!--")):
			end = indexFrom(b, i+4, "-->", 3)
		case bytes.HasPrefix(b[i:], []byte("<![CDATA[")):
			end = indexFrom(b, i+9, "]]>", 3)
		case i+1 < n && (b[i+1] == '!' || b[i+1] == '?'):
			end = indexFrom(b, i+2, ">", 1)
		}
		if end != 0 {
			if end < 0 {
				return nil, false
			}
			o.Write(b[i:end])
			i = end
			continue
		}
		// a tag: to its >, minding quoted attributes
		j, q := i+1, byte(0)
		for ; j < n; j++ {
			c := b[j]
			if q != 0 {
				if c == q {
					q = 0
				}
			} else if c == '"' || c == '\'' {
				q = c
			} else if c == '>' {
				break
			}
		}
		if j >= n {
			return nil, false
		}
		tag := b[i : j+1]
		closing := len(tag) > 1 && tag[1] == '/'
		self := bytes.HasSuffix(tag, []byte("/>"))
		name := tagName(tag, closing)
		switch {
		case name == "body" && !closing:
			o.Write(tag)
			if !self {
				o.WriteString(`<div id="book-columns"><div id="book-inner">`)
				inBody, sawBody = true, true
			}
			i = j + 1
			continue
		case name == "body" && closing:
			if inBody {
				o.WriteString("</div></div>")
			}
			inBody = false
		case kepubSkip[name] && !self:
			if closing {
				if skip > 0 {
					skip--
				}
			} else {
				skip++
			}
		case kepubBlock[name] && !closing:
			para++
			seg = 0
		}
		o.Write(tag)
		i = j + 1
	}
	if !sawBody || inBody {
		return nil, false
	}
	return o.Bytes(), true
}

func indexFrom(b []byte, from int, s string, w int) int {
	if from > len(b) {
		return -1
	}
	k := bytes.Index(b[from:], []byte(s))
	if k < 0 {
		return -1
	}
	return from + k + w
}

// the element's name, lower case, without a prefix such as html:
func tagName(tag []byte, closing bool) string {
	s := tag[1:]
	if closing {
		s = s[1:]
	}
	k := 0
	for k < len(s) && s[k] != ' ' && s[k] != '\t' && s[k] != '\n' && s[k] != '\r' && s[k] != '/' && s[k] != '>' {
		k++
	}
	name := strings.ToLower(string(s[:k]))
	if c := strings.LastIndexByte(name, ':'); c >= 0 {
		name = name[c+1:]
	}
	return name
}

// sentences cuts text after . ! ? or … (and any closing quotes or brackets) and the spaces after it.
// Every byte is kept, in order.
func sentences(t []byte) [][]byte {
	var out [][]byte
	start := 0
	for i := 0; i < len(t); {
		c := t[i]
		w := 1
		stop := c == '.' || c == '!' || c == '?'
		if c == 0xE2 && i+2 < len(t) && t[i+1] == 0x80 && t[i+2] == 0xA6 { // …
			stop, w = true, 3
		}
		if !stop {
			i += w
			continue
		}
		k := i + w
		for k < len(t) {
			if t[k] == '"' || t[k] == '\'' || t[k] == ')' || t[k] == ']' {
				k++
			} else if k+2 < len(t) && t[k] == 0xE2 && t[k+1] == 0x80 && (t[k+2] == 0x9D || t[k+2] == 0x99) { // ” ’
				k += 3
			} else {
				break
			}
		}
		sp := k
		for sp < len(t) && (t[sp] == ' ' || t[sp] == '\n' || t[sp] == '\t' || t[sp] == '\r') {
			sp++
		}
		if sp == k || sp == len(t) { // not followed by a space, or the end: carry on
			i = k
			continue
		}
		out = append(out, t[start:sp])
		start = sp
		i = sp
	}
	if start < len(t) {
		out = append(out, t[start:])
	}
	// leading spaces go before the first sentence's span
	if len(out) > 0 {
		f := out[0]
		k := 0
		for k < len(f) && (f[k] == ' ' || f[k] == '\n' || f[k] == '\t' || f[k] == '\r') {
			k++
		}
		if k > 0 && k < len(f) {
			out = append([][]byte{f[:k], f[k:]}, out[1:]...)
		}
	}
	return out
}

var opfItem = regexp.MustCompile(`(?is)<(?:[a-z0-9]+:)?item\b[^>]*>`)
var opfAttr = regexp.MustCompile(`(?is)\b(href|media-type)\s*=\s*("[^"]*"|'[^']*')`)

// the pages an .opf lists as XHTML, as paths in the zip (some books name them oddly, like "ch.html_split_003")
func opfPages(opf string, b []byte) []string {
	var out []string
	dir := path.Dir(opf)
	for _, it := range opfItem.FindAll(b, -1) {
		var href, typ string
		for _, a := range opfAttr.FindAllSubmatch(it, -1) {
			v := string(a[2][1 : len(a[2])-1])
			if strings.EqualFold(string(a[1]), "href") {
				href = v
			} else {
				typ = strings.ToLower(strings.TrimSpace(v))
			}
		}
		if href == "" || (typ != "application/xhtml+xml" && typ != "text/html") {
			continue
		}
		if u, err := url.PathUnescape(strings.SplitN(href, "#", 2)[0]); err == nil {
			href = u
		}
		out = append(out, path.Clean(path.Join(dir, html.UnescapeString(href))))
	}
	return out
}

func isTextPage(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".html", ".xhtml", ".htm":
		return true
	}
	return false
}

// kepubEPUB writes the book as a Kobo EPUB. Fixed-layout books (picture books, comics as EPUB) and books it
// can't read properly give errNoKepub, and are sent as they are.
func kepubEPUB(src []byte, out io.Writer) error {
	z, err := zip.NewReader(bytes.NewReader(src), int64(len(src)))
	if err != nil {
		return errNoKepub
	}
	changed := map[*zip.File][]byte{}
	pages := 0
	listed := map[string]bool{} // the pages the book's own list (its .opf) calls pages
	for _, f := range z.File {
		if strings.HasSuffix(strings.ToLower(f.Name), ".opf") && f.UncompressedSize64 <= 8<<20 {
			if rc, err := f.Open(); err == nil {
				b, _ := io.ReadAll(rc)
				rc.Close()
				for _, h := range opfPages(f.Name, b) {
					listed[h] = true
				}
			}
		}
	}
	for _, f := range z.File {
		low := strings.ToLower(f.Name)
		if strings.HasSuffix(low, ".opf") || ((isTextPage(f.Name) || listed[f.Name]) && f.UncompressedSize64 <= 32<<20) {
			rc, err := f.Open()
			if err != nil {
				return errNoKepub
			}
			b, err := io.ReadAll(io.LimitReader(rc, 32<<20))
			rc.Close()
			if err != nil {
				return errNoKepub
			}
			if strings.HasSuffix(low, ".opf") {
				if bytes.Contains(b, []byte("pre-paginated")) {
					return errNoKepub
				}
				continue
			}
			k, ok := kepubPage(b)
			if !ok {
				continue // a page without a body (rare): left as it is
			}
			// a page that read properly before has to read properly after; if not, the book goes as it is
			if wellFormed(b) && !wellFormed(k) {
				return errNoKepub
			}
			if !bytes.Equal(k, b) {
				changed[f] = k
			}
			pages++
		}
	}
	if pages == 0 {
		return errNoKepub
	}
	zw := zip.NewWriter(out)
	// mimetype first and unpacked, as EPUB asks
	order := make([]*zip.File, 0, len(z.File))
	var mime *zip.File
	for _, f := range z.File {
		if f.Name == "mimetype" {
			mime = f
		} else {
			order = append(order, f)
		}
	}
	h := &zip.FileHeader{Name: "mimetype", Method: zip.Store}
	if mime != nil {
		h.Modified = mime.Modified
	}
	w, err := zw.CreateHeader(h)
	if err != nil {
		return err
	}
	w.Write([]byte("application/epub+zip"))
	for _, f := range order {
		if strings.HasSuffix(f.Name, "/") {
			continue // a folder entry: books don't need them, and some are written so they can't be copied
		}
		data, ok := changed[f]
		if !ok {
			w, err := zw.CreateRaw(&f.FileHeader)
			if err != nil {
				return err
			}
			rr, err := f.OpenRaw()
			if err != nil {
				return err
			}
			if _, err := io.Copy(w, rr); err != nil {
				return err
			}
			continue
		}
		h := &zip.FileHeader{Name: f.Name, Method: zip.Deflate, Modified: f.Modified}
		h.SetMode(f.Mode())
		w, err := zw.CreateHeader(h)
		if err != nil {
			return err
		}
		if _, err := w.Write(data); err != nil {
			return err
		}
	}
	return zw.Close()
}
