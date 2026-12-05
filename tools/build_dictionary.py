#!/usr/bin/env python3
"""Make the offline English dictionary the reader's Define uses in the desktop apps.

usage: build_dictionary.py ENGLISH_WORDNET.xml.gz OUT.json.gz

Reads Open English WordNet (WN-LMF XML, https://github.com/globalwordnet/english-wordnet,
CC BY 4.0, based on Princeton WordNet) and keeps, for every word, its first few meanings
in each part of speech, with one example where WordNet has one. Irregular forms
("mice", "went") point back to their word. The result is a small gzipped JSON file:

  {"v": version, "d": ["definition", ...], "e": {"12": "example", ...},
   "w": {"word": "n0.1.2;v7"}, "f": {"mice": "mouse"}}

"w" lists definition numbers per part of speech (n noun, v verb, a adjective, r adverb).
Only the standard library is used, so it runs on every build machine.
"""
import gzip, json, sys
import xml.etree.ElementTree as ET
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

MAX_SENSES = 4      # meanings kept per word and part of speech
MAX_WORDS = 3       # longest phrase kept, in words
POS = {"n": "n", "v": "v", "a": "a", "s": "a", "r": "r"}


def build(src):
    synsets, entries, forms, version = {}, [], {}, ""
    with gzip.open(src, "rb") as f:
        for ev, el in ET.iterparse(f, events=("start", "end")):
            if ev == "start":
                if el.tag == "Lexicon":
                    version = el.get("version", "")
                continue
            if el.tag == "LexicalEntry":
                lem = el.find("Lemma")
                word, pos = lem.get("writtenForm", ""), POS.get(lem.get("partOfSpeech", ""), "")
                senses = [s.get("synset") for s in el.findall("Sense")]
                if word and pos and senses and len(word.split()) <= MAX_WORDS:
                    entries.append((word, pos, senses))
                    for fm in el.findall("Form"):
                        w = fm.get("writtenForm", "").lower()
                        if w and w != word.lower():
                            forms.setdefault(w, word.lower())
                el.clear()
            elif el.tag == "Synset":
                d = el.find("Definition")
                ex = el.find("Example")
                synsets[el.get("id")] = ((d.text or "").strip() if d is not None else "",
                                         (ex.text or "").strip().strip('"') if ex is not None else "")
                el.clear()
    defs, idx, examples, words = [], {}, {}, {}
    for word, pos, senses in entries:
        key = word.lower()
        have = words.setdefault(key, {})
        lst = have.setdefault(pos, [])
        for sid in senses:
            if len(lst) >= MAX_SENSES:
                break
            if sid not in synsets or not synsets[sid][0]:
                continue
            if sid not in idx:
                idx[sid] = len(defs)
                defs.append(synsets[sid][0])
                if synsets[sid][1] and len(synsets[sid][1]) <= 160:
                    examples[str(idx[sid])] = synsets[sid][1]
            if idx[sid] not in lst:
                lst.append(idx[sid])
    w = {k: ";".join(p + ".".join(map(str, v)) for p, v in sorted(ps.items(), key=lambda x: "nvar".index(x[0])) if v)
         for k, ps in words.items()}
    w = {k: v for k, v in w.items() if v}
    forms = {k: v for k, v in forms.items() if k not in w and v in w}
    return {"v": version, "d": defs, "e": examples, "w": w, "f": forms}


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    data = build(sys.argv[1])
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    with open(sys.argv[2], "wb") as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    print("dictionary: %d words, %d meanings, %.1f MB" % (len(data["w"]), len(data["d"]), len(gzip.compress(raw, 9)) / 1e6))


if __name__ == "__main__":
    main()
