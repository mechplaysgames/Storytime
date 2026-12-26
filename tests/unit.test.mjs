// Tests for the logic inside web/index.html. Run with: node --test tests/
// The page is a single file, so the pieces under test are cut out of it by their markers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const page = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');

function slice(from, to) {
  const a = page.indexOf(from), b = page.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, `markers not found: ${from} … ${to}`);
  return page.slice(a, b);
}
// run a piece of the page and hand back the names it defines
function load(code, names, extra = '') {
  return new Function(extra + code + `;return {${names.join(',')}}`)();
}

test('every script on the page parses', () => {
  const scripts = [...page.matchAll(/<script(?![^>]*type="application\/json")(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0);
  for (const [, code] of scripts) new vm.Script(code); // throws on a syntax error
});

const names = load(slice('const NAME_SUFFIX', '// books already on the shelf'), ['splitAuthors', 'tidyAuthors', 'nameParts']);

test('splitAuthors: "Last, First" is one person', () => {
  assert.deepEqual(names.splitAuthors('King, Stephen'), ['Stephen King']);
  assert.deepEqual(names.splitAuthors('Le Guin, Ursula K.'), ['Ursula K. Le Guin']);
  assert.deepEqual(names.splitAuthors('Martin, George R. R.'), ['George R. R. Martin']);
});

test('splitAuthors: lists of people stay separate', () => {
  assert.deepEqual(names.splitAuthors('Terry Pratchett & Neil Gaiman'), ['Terry Pratchett', 'Neil Gaiman']);
  assert.deepEqual(names.splitAuthors('Terry Pratchett, Neil Gaiman'), ['Terry Pratchett', 'Neil Gaiman']);
  assert.deepEqual(names.splitAuthors('Steven D. Levitt and Stephen J. Dubner'), ['Steven D. Levitt', 'Stephen J. Dubner']);
  assert.deepEqual(names.splitAuthors('Kishimi, Ichiro; Koga, Fumitake'), ['Ichiro Kishimi', 'Fumitake Koga']);
});

test('splitAuthors: suffixes stay with the name', () => {
  assert.deepEqual(names.splitAuthors('Martin Luther King, Jr.'), ['Martin Luther King Jr.']);
  assert.deepEqual(names.splitAuthors('King, Martin Luther, Jr.'), ['Martin Luther King Jr.']);
});

test('tidyAuthors turns "Last, First" round and leaves the rest alone', () => {
  assert.equal(names.tidyAuthors('King, Stephen'), 'Stephen King');
  assert.equal(names.tidyAuthors('Stephen King'), 'Stephen King');
  assert.equal(names.tidyAuthors('Terry Pratchett, Neil Gaiman'), 'Terry Pratchett, Neil Gaiman');
  assert.equal(names.tidyAuthors('Pratchett, Terry; Gaiman, Neil'), 'Terry Pratchett & Neil Gaiman');
  assert.equal(names.tidyAuthors(''), '');
});

test('nameParts sets middle initials aside', () => {
  assert.deepEqual(names.nameParts('Ursula K. Le Guin'), { first: 'ursula', last: 'le guin', mid: 'k' });
  assert.deepEqual(names.nameParts('Ursula Le Guin'), { first: 'ursula', last: 'le guin', mid: '' });
  assert.equal(names.nameParts('S. King'), null);
  assert.equal(names.nameParts('Homer'), null);
});

test('author variants share one key, different people do not', () => {
  const code = slice('const rawKey=', '// the same author') + slice('const AUTH_ALIAS=', '/* ---------- author names') +
    slice('const NAME_SUFFIX', '// books already on the shelf') + slice('function rebuildAuthorAliases(){', 'const clean=');
  const books = new Map(), ENT = { authors: { map: new Map() } };
  const add = (id, author) => books.set(id, { author });
  add('1', 'Ursula K. Le Guin'); add('2', 'Ursula Le Guin'); add('3', 'Le Guin, Ursula K.');
  add('4', 'George R. R. Martin'); add('5', 'George R.R. Martin'); add('6', 'George Martin');
  add('7', 'John A. Smith'); add('8', 'John B. Smith');
  const f = load(code, ['entKey', 'rebuildAuthorAliases'], 'const hash=s=>s.length;');
  // the cut-out code refers to these by name
  globalThis.books = books; globalThis.ENT = ENT;
  try {
    f.rebuildAuthorAliases();
    assert.equal(f.entKey('Ursula Le Guin'), f.entKey('Ursula K. Le Guin'));
    assert.equal(f.entKey('George R.R. Martin'), f.entKey('George R. R. Martin'));
    assert.notEqual(f.entKey('John A. Smith'), f.entKey('John B. Smith'));
  } finally { delete globalThis.books; delete globalThis.ENT; }
});

test('version comparison for update notices', () => {
  const v = load(slice('const verNum=', 'const updOn='), ['newerVer']);
  assert.equal(v.newerVer('v1.0.1', '1.0.0'), true);
  assert.equal(v.newerVer('1.0.0', '1.0.0'), false);
  assert.equal(v.newerVer('v1.10.0', '1.9.9'), true);
  assert.equal(v.newerVer('0.9', '1.0.0'), false);
});

test('every place that names the version agrees', async () => {
  const fs = await import('fs');
  const page = fs.readFileSync(new URL('../web/src/js/18-settings.js', import.meta.url), 'utf8');
  const v = page.match(/const APP_VERSION='([^']+)'/)[1];
  assert.equal(page.match(/const NEWS=\{v:'([^']+)'/)[1], v, "What's new");
  assert.equal(JSON.parse(fs.readFileSync(new URL('../linux/desktop/package.json', import.meta.url))).version, v, 'the Desktop app (linux/desktop/package.json)');
  assert.ok(fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').includes('## ' + v + ' '), 'CHANGELOG.md');
  assert.ok(fs.readFileSync(new URL('../flatpak/io.github.mechplaysgames.Storytime.metainfo.xml', import.meta.url), 'utf8').includes('release version="' + v + '"'), 'Flatpak release notes');
});

// a minimal zip writer, enough to feed openZip
function zip(files) {
  const local = [], central = [];
  let off = 0;
  for (const [name, data, deflate] of files) {
    const n = Buffer.from(name), body = deflate ? deflateRawSync(data) : data;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    local.push(h, n, body); central.push(c, n); off += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  const all = Buffer.concat([...local, cd, e]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
const { openZip } = load(slice('const ZIP_MAX_ENTRIES', 'const xmlOf='), ['openZip']);

test('openZip reads stored and deflated files', async () => {
  const z = openZip(zip([['mimetype', Buffer.from('application/epub+zip')], ['a.xhtml', Buffer.from('<p>hello</p>'.repeat(50)), true]]));
  assert.equal(new TextDecoder().decode(await z.read('mimetype')), 'application/epub+zip');
  assert.equal((await z.read('A.XHTML')).length, 600);
  assert.equal(await z.read('missing'), null);
});

test('openZip refuses a file that unpacks far too big', async () => {
  const z = openZip(zip([['big.bin', Buffer.alloc(80 * 1024 * 1024), true]]));
  await assert.rejects(z.read('big.bin'), /too big/);
});

test('openZip refuses an ebook that unpacks too big in total', async () => {
  const part = Buffer.alloc(40 * 1024 * 1024);
  const z = openZip(zip([['a', part, true], ['b', part, true], ['c', part, true]]), 100 * 1024 * 1024);
  await z.read('a'); await z.read('b');
  await assert.rejects(z.read('c'), /too big/);
});

test('openZip rejects something that is not a zip', () => {
  assert.throws(() => openZip(new ArrayBuffer(100)), /not a zip/);
});

// ---- Discover: reading Open Library's answer ----
const disc = load(slice('const RT_LOVE=', 'async function patientGet(') + slice('const OL_ED=', '/* is a find the book') + slice('const DISC_MON=', '/* ---- who and what to look up'),
  ['olDate', 'discBase', 'discNew', 'discBest', 'discSoon', 'authorKeys', 'byAuthor'],
  `const DISC_DAY=864e5,JUNK=/\\b(study guide|summary of)\\b/i,strip=s=>String(s||'').trim(),yr=v=>parseInt(v,10)||null,num=v=>Number(v)||0,isbnOK=x=>x,canonGenre=()=>'',
   entKey=s=>String(s).toLowerCase(),normT=s=>String(s||'').toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu,' ').trim(),
   ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');`);

test('Discover: Open Library dates keep only what they say', () => {
  assert.equal(disc.olDate('Nov 18, 2026'), '2026-11-18');
  assert.equal(disc.olDate('November 2026'), '2026-11');
  assert.equal(disc.olDate('18 November 2026'), '2026-11-18');
  assert.equal(disc.olDate('2026-11-18'), '2026-11-18');
  assert.equal(disc.olDate('2026'), '2026');
  assert.equal(disc.olDate('Fall list'), '');
  assert.equal(disc.discSoon('2027', '2026-12-22'), true);
  assert.equal(disc.discSoon('2026-12', '2026-12-22'), false);
  assert.equal(disc.discSoon('2026-12-23', '2026-12-22'), true);
});

test('Discover: new books only, without reissues, sets, placeholders or other people', () => {
  const now = new Date('2026-12-22T12:00'), d = (title, first_publish_year, publish_date, author_name = ['Ann Lee']) => ({ title, first_publish_year, publish_date, author_name });
  const got = disc.discNew([
    d('Fresh Book', 2026, ['Oct 6, 2026']), d('Fresh Book: A Novel', 2026, ['2026', 'Oct 13, 2026']), d('Announced', 2027, ['Mar 2, 2027']), d('Some Day', 2027, ['2027']),
    d('Old Favourite', 2019, ['2019', 'May 5, 2026']), d('Reissue (Deluxe)', 2026, ['May 5, 2026']), d('Reissue', 2012, ['2012']), d('Known Old', 2026, ['Jun 1, 2026']),
    d('Fresh Series, 3 Books Collection Set', 2026, ['Jun 1, 2026']), d('Untitled Ann Lee', 2027, ['Jan 5, 2027']), d('Summary of Fresh Book', 2026, ['Nov 1, 2026']),
    d('Not Hers', 2026, ['Nov 1, 2026'], ['Bo Ray']), d('Far Off', 2031, ['Jan 1, 2031']),
  ], 'Ann Lee', now, new Map([['known old', 2001]]));
  assert.deepEqual(got.map(b => [b.t, b.d]), [['Announced', '2027-03-02'], ['Some Day', '2027'], ['Fresh Book', '2026-10-06']]);
});

test('Discover: two authors who share a name are told apart by the books you have', () => {
  const d = (title, key, extra = {}) => ({ title, author_name: ['David Mitchell'], ...(key ? { author_key: [key] } : {}), ...extra });
  const docs = [d('Cloud Atlas', 'OL1A'), d('Utopia Avenue', 'OL1A'), d('Brush with Fungi', 'OL2A'), d('Unruly', 'OL3A'), d('Utopia Avenue: A Novel', 'OL4A'), d('Slade House', 'OL4A'), d('No Key')];
  const titles = (own) => disc.byAuthor(docs, 'David Mitchell', new Set(own), disc.authorKeys(docs, 'David Mitchell', new Set(own))).map(b => b.title);
  // the novelist, with a second record of the same person that shares a book; a record without a key stays
  assert.deepEqual(titles(['cloud atlas']), ['Cloud Atlas', 'Utopia Avenue', 'Utopia Avenue: A Novel', 'Slade House', 'No Key']);
  assert.deepEqual(titles(['unruly']), ['Unruly', 'No Key']);
  // nothing to go by: the first one listed
  assert.equal(disc.authorKeys(docs, 'David Mitchell', new Set()), null);
  assert.deepEqual(titles([]), ['Cloud Atlas', 'Utopia Avenue', 'No Key']);
  // one person only: nothing is left out, and a co-author's key isn't taken for theirs
  const two = [{ title: 'Both', author_name: ['Ann Lee', 'Bo Ray'], author_key: ['OL8A', 'OL9A'] }];
  assert.deepEqual([...disc.authorKeys(two, 'Bo Ray', new Set())], ['OL9A']);
});

// ---- several websites asked at once ----
const { settleSoon } = load(slice('function settleSoon(', '// live book data'), ['settleSoon'], '');
const later = (ms, v) => new Promise(r => setTimeout(r, ms, v));

test('look-ups: once one of the main sites has books, a slow one is not waited for', async () => {
  const has = v => v.length > 0, at = Date.now();
  let got = await settleSoon([later(10, ['a']), later(3000, ['b']), later(20, ['c'])], 100, 2, has);
  assert.deepEqual(got.map(x => x.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.ok(Date.now() - at < 1500);
  // an empty answer, or one from a lesser site, doesn't end the wait
  got = await settleSoon([later(10, []), later(300, ['b']), later(10, ['c'])], 50, 2, has);
  assert.deepEqual([...got[1].value], ['b']);
  // nobody waiting (no grace): every answer is waited for, and a failure is only a failure
  got = await settleSoon([later(10, ['a']), later(300, ['b']), Promise.reject(new Error('no'))], 0, 2, has);
  assert.deepEqual(got.map(x => x.status), ['fulfilled', 'fulfilled', 'rejected']);
});

test('Discover: best-known books keep their order, each once', () => {
  const d = title => ({ title, author_name: ['Ann Lee'], first_publish_year: 2001 });
  assert.deepEqual(disc.discBest([d('Two'), d('One'), d('Two (Anniversary)'), d('Ann Lee Box Set'), d('One / Two / Three'), d('Saga #3'), { ...d('A Story'), number_of_pages_median: 12 }], 'Ann Lee').map(b => b.t), ['Two', 'One']);
});

// ---- matching what a site found with the book asked for ----
const fit = load(slice('const titleWords=', '// the best match online for a book'), ['titleFit', 'titleHead'],
  'const nrm=s=>String(s||"").normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase();');
test('look-ups: the same book under a longer or shorter title', () => {
  const f = (title, subtitle) => ({ title, subtitle });
  const same = [
    ['Sapiens: A Brief History of Humankind', f('Sapiens', 'A Brief History of Humankind'), 3], ['The Hobbit', f('Hobbit'), 3], ['Pride & Prejudice', f('Pride and Prejudice'), 3],
    ['Mistborn: The Final Empire', f('The Final Empire'), 2], ['The Final Empire', f('Mistborn: The Final Empire'), 2], ['The Will of the Many (Hierarchy #1)', f('The Will of the Many'), 2],
    ['The Will of the Many: Hierarchy 1', f('The Will of the Many'), 2], ['Circe', f('Circe: A Novel'), 2], ['Sapiens', f('Sapiens', 'A Brief History of Humankind'), 3], ['Sapiens', f('Sapiens: A Brief History of Humankind'), 1],
  ];
  for (const [t, x, want] of same) assert.equal(fit.titleFit(x, t), want, `${t} / ${x.title}`);
  const other = [
    ['Mistborn: The Well of Ascension', f('Mistborn: The Final Empire')], ['Mistborn: The Well of Ascension', f('Mistborn', 'The Final Empire')], ['Dune', f('Dune Messiah')],
    ['Star Wars: Thrawn', f('Star Wars: Bloodline')], ['', f('Dune')], ['Dune', f('')],
  ];
  for (const [t, x] of other) assert.equal(fit.titleFit(x, t), 0, `${t} / ${x.title}`);
  assert.ok(fit.titleFit(f('Dune'), 'Dune') > fit.titleFit(f('Dune: The Graphic Novel'), 'Dune'));
});
test('look-ups: a title without its subtitle, to ask again', () => {
  assert.equal(fit.titleHead('The Will of the Many: Hierarchy 1'), 'The Will of the Many');
  assert.equal(fit.titleHead('Dune (Dune Chronicles #1)'), 'Dune');
  assert.equal(fit.titleHead('Dune'), '');
  assert.equal(fit.titleHead('12:01'), '');
});

test('look-ups: one edition is named, not whichever ISBN is listed first', () => {
  const { olISBNs } = load(slice('const OL_ED=', '/* is a find the book'), ['olISBNs'], 'const isbnOK=x=>x;');
  assert.deepEqual([...olISBNs({ isbn: ['polish', 'english'], editions: { docs: [{ isbn: ['english'] }] } })], ['english']);
  assert.deepEqual([...olISBNs({ isbn: ['only'] })], ['only']);
  assert.deepEqual([...olISBNs({})], []);
});

test('series: what Open Library says about a book\'s place', () => {
  const { olSeries } = load(slice('const serKey=', '\n') + slice('function olSeries(', '// the whole series online'), ['olSeries'], 'const nrm=s=>String(s||"").toLowerCase();');
  const o = (d, k) => { const r = olSeries(d, k); return r && [r.n, r.set]; };
  assert.deepEqual(o({ series_name: ['The Expanse'], series_position: ['4'] }, 'expanse'), [4, false]);
  assert.deepEqual(o({ series_name: ['Harry Potter'], series_position: ['1-7'] }, 'harry potter'), [null, true]);
  assert.deepEqual(o({ subject: ['Fantasy', 'series:The Mistborn Saga'] }, 'mistborn'), [null, false]);
  assert.deepEqual(o({ subject: ['series:Harry_Potter'] }, 'harry potter'), [null, false]);
  assert.equal(o({ series_name: ['Other'], subject: ['Fantasy'] }, 'mistborn'), null);
});

// ---- importing Goodreads and StoryGraph exports ----
const imp = load(slice('function parseCSV(', '/* ---- the import window ---- */') + slice('const nrm=', '\n') + slice('const titleWords=', '// the title without its subtitle'),
  ['parseCSV', 'importRows', 'tableRows', 'dateOrder', 'importMatcher', 'importUpdate'],
  // with the page's own genre list, so shelves that are only a genre aren't kept as tags
  slice('const GENRES=', 'const clean=') + slice('const ISO_D=', 'const nth=') + `const clean=b=>({...b,reads:cleanReads(b.reads)}),fullOf=b=>b.pages||b.progress,entKey=s=>String(s).toLowerCase(),splitAuthors=s=>String(s||'').split(', ').filter(Boolean);`);
const rowsOf = csv => imp.parseCSV(csv);

test('Goodreads export: a book read more than once is tagged as a reread', () => {
  const head = 'Book Id,Title,Author,My Rating,Date Read,Bookshelves,Exclusive Shelf,Read Count\n';
  const { books: [a, b, c] } = imp.importRows(rowsOf(head + '1,Twice,Ann,5,2024/03/14,,read,2\n2,Once,Ben,4,2024/01/02,,read,1\n3,Already,Cy,4,2024/01/02,re-read,read,3\n'));
  assert.ok(a.tags.includes('reread'), JSON.stringify(a.tags));
  assert.ok(!b.tags.includes('reread'));
  assert.equal(c.tags.filter(t => /re ?read/.test(t)).length, 1);   // a re-read shelf isn't doubled up
});

test('Goodreads export: shelves, ratings, review, dates, ISBN and format come across', () => {
  const csv = '﻿Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies\n' +
    '1,The Lighthouse Ledger,Ada Testwright,"Testwright, Ada",,"=""0123456789""","=""9780123456786""",4,4.10,Example Press,Paperback,320,2019,2018,2024/03/02,2024/01/15,"favorites, mystery",,read,Loved it.<br/><br/>Would reread.,,Signed copy,1,1\n' +
    '2,Second Book,Bea Example,"Example, Bea",,,,0,3.9,,Kindle Edition,200,2020,2020,,2024/02/01,to-read,,to-read,,,,0,0\n' +
    '3,Third Book,Cy Sample,"Sample, Cy",,,,0,3.5,,Audible Audio,,2021,2021,,2024/02/02,"currently-reading, sci-fi",,currently-reading,,,,0,0\n';
  const { source, books } = imp.importRows(rowsOf(csv));
  assert.equal(source, 'Goodreads');
  assert.equal(books.length, 3);
  const [a, b, c] = books;
  assert.equal(a.title, 'The Lighthouse Ledger');
  assert.equal(a.author, 'Ada Testwright');
  assert.equal(a.isbn, '9780123456786');
  assert.equal(a.status, 'read');
  assert.equal(a.rating, '4');
  assert.equal(a.finished, '2024-03-02');
  assert.equal(a.format, 'Paperback');
  assert.equal(a.genre, 'Mystery');           // "favorites" is never the genre
  assert.equal(a.notes, 'Loved it.\n\nWould reread.\n\nSigned copy');
  assert.equal(a.year, '2018');
  assert.equal(b.status, 'tbr');
  assert.equal(b.format, 'E-book');
  assert.equal(b.finished, null);
  assert.equal(c.status, 'reading');
  assert.equal(c.format, 'Audiobook');
  assert.equal(c.genre, 'Sci fi');
  // shelves become tags, except ones that are only a genre; a favourites shelf is kept
  assert.deepEqual(a.tags, ['favorites']);
  assert.deepEqual(c.tags, []);
});

test('Calibre catalog: tags, series number, ISBN from identifiers, year, rating out of 10', () => {
  const csv = 'author_sort,authors,formats,identifiers,isbn,pubdate,publisher,rating,series,series_index,tags,title,title_sort\n' +
    '"Testwright, Ada",Ada Testwright,"epub, mobi","isbn:9780123456786,goodreads:1",,2018-07-03T04:00:00+00:00,Example Press,8,The Ledgers,2.0,"Fantasy, book club",The Lighthouse Ledger,Lighthouse Ledger\n';
  const { source, books: [a] } = imp.importRows(rowsOf(csv));
  assert.equal(source, 'Calibre');
  assert.equal(a.isbn, '9780123456786');
  assert.equal(a.year, '2018');
  assert.equal(a.rating, 4);
  assert.equal(a.series, 'The Ledgers');
  assert.equal(a.seriesN, '2.0');
  assert.equal(a.format, 'E-book');
  assert.deepEqual(a.tags, ['book club']);
});

test('StoryGraph export: read status, star rating, dates read and review come across', () => {
  const csv = 'Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Moods,Pace,Character- or Plot-Driven?,Strong Character Development?,Loveable Characters?,Diverse Characters?,Flawed Characters?,Star Rating,Review,Content Warnings,Content Warning Description,Tags,Owned?\n' +
    'The Lighthouse Ledger,Ada Testwright,,9780123456786,paperback,read,2024/01/15,2024/03/02,2024/02/20-2024/03/02,1,mysterious,medium,Plot,Yes,Yes,No,Yes,4.25,Clever and cosy.,,,"cosy-mystery, favorites",Yes\n' +
    'Gave Up Book,Dee Person,,storygraph-uid-123,digital,did-not-finish,2024/02/01,,,0,,,,,,,,,,,,,No\n' +
    'Next Up,"Eve One, Fay Two",,,audio,to-read,2024/02/03,,,0,,,,,,,,,,,,,No\n';
  const { source, books } = imp.importRows(rowsOf(csv));
  assert.equal(source, 'StoryGraph');
  const [a, b, c] = books;
  assert.equal(a.status, 'read');
  assert.equal(a.rating, '4.25');
  assert.equal(a.isbn, '9780123456786');
  assert.equal(a.started, '2024-02-20');
  assert.equal(a.finished, '2024-03-02');
  assert.equal(a.notes, 'Clever and cosy.');
  assert.equal(a.moods, 'mysterious');           // moods and pace come across too
  assert.equal(a.pace, 'medium');
  assert.equal(a.genre, 'Cosy mystery');
  assert.deepEqual(a.tags, ['favorites']);      // the shelf that became the genre isn't repeated as a tag
  assert.equal(a.format, 'Paperback');
  assert.equal(b.status, 'dnf');
  assert.equal(b.isbn, '');                    // a StoryGraph id, not an ISBN
  assert.equal(b.format, 'E-book');
  assert.equal(c.status, 'tbr');
  assert.equal(c.author, 'Eve One, Fay Two');
  assert.equal(c.format, 'Audiobook');
});

test('importing: a list from a spreadsheet that separates with ; or tabs', () => {
  const { importRows, tableRows } = imp;
  const [a] = importRows(tableRows('sep=;\r\nTitle;Author;Rating;Pages;Series;Series Number;Year\r\nLampe; "Ada; T.";4,5;352,0;Leuchten;2,5;1815,0')).books;
  assert.deepEqual([a.title, a.author, a.rating, a.pages, a.seriesN, a.year], ['Lampe', 'Ada; T.', '4.5', '352.0', '2.5', '1815.0']);
  assert.equal(importRows(tableRows('Author\tTitle\nAda\tLamp, the First')).books[0].title, 'Lamp, the First');
  assert.equal(importRows(tableRows('Title,Author\nA; B,Ada')).books[0].title, 'A; B');
  assert.equal(tableRows('Emma by Jane Austen\nDune — Frank Herbert'), null);
});

test('importing: day or month first is taken from the file, or said to be a guess', () => {
  const o = (cells, lang = 'en-US') => { const r = imp.dateOrder(cells, lang); return [r.day, r.sure]; };
  assert.deepEqual(o(['03/04/2024', '25/04/2024']), [true, true]);
  assert.deepEqual(o(['03/04/2024', '04/25/2024'], 'de'), [false, true]);
  assert.deepEqual(o(['03.04.2024']), [true, true]);
  assert.deepEqual(o(['03/04/2024']), [false, false]);
  assert.deepEqual(o(['03/04/2024'], 'en-GB'), [true, false]);
  assert.deepEqual(o(['2024/03/04', '', 'March 4, 2024', '04/04/2024']), [false, true]);
  const read = (d, day) => imp.importRows([['Title', 'Status', 'Date Read'], ['A', 'read', d]], day).books[0].finished;
  assert.equal(read('03/04/2024', true), '2024-04-03');
  assert.equal(read('03/04/2024', false), '2024-03-04');
  assert.equal(read('3.4.24'), '2024-04-03');
  assert.equal(read('3/14/98'), '1998-03-14');
});

test('importing: which of your books one in the file is', () => {
  const b = (title, author = 'Ann Lee', more = {}) => ({ title, author, format: 'Paperback', isbn: '', seriesN: null, ...more });
  const have = imp.importMatcher(new Map([['1', b('Circe')], ['2', b('Saga: Volume 1')], ['3', b('Dune', 'Frank Herbert', { isbn: '9780441172719' })],
    ['4', b('Lamp')], ['5', b('Lamp', 'Ann Lee', { format: 'Audiobook' })], ['6', b('Dune: Part One', 'Bo Ray')]]));
  assert.equal(have(b('Circe: A Novel')), '1');
  assert.equal(have(b('Circe: A Novel', 'Ann Lee, Bo Ray')), '1');
  assert.equal(have(b('Circe: A Novel', 'Bo Ray')), null);
  assert.equal(have(b('Saga: Volume 2')), null);
  assert.equal(have(b('Dune: Part Two', 'Bo Ray')), null);
  assert.equal(have(b('Der Wüstenplanet', 'Frank Herbert', { isbn: '9780441172719' })), '3');
  assert.equal(have(b('lamp', 'Ann Lee', { format: 'Audiobook' })), '5');
  assert.equal(have(b('Lamp')), '4');
});

test('importing: what a newer export adds to a book you have', () => {
  const b = more => ({ title: 'Lamp', author: 'Ann Lee', status: 'unread', rating: 0, notes: '', tags: [], reads: [], pages: 300, progress: 0, started: null, finished: null, added: '2024', ...more });
  const up = (have, file, tick) => { const r = imp.importUpdate(b(have), b(file), tick); return r.b && JSON.parse(JSON.stringify({ status: r.b.status, started: r.b.started, finished: r.b.finished, reads: r.b.reads, rating: r.b.rating, notes: r.b.notes, progress: r.b.progress, what: r.what })); };
  const has = (got, want) => { for (const k of Object.keys(want)) assert.deepEqual(got[k], want[k], k); };
  // nothing new, or older news than yours
  assert.equal(up({}, {}), null);
  assert.equal(up({ status: 'read', finished: '2024-03-02' }, { status: 'reading' }), null);
  assert.equal(up({ status: 'read', finished: '2024-03-02' }, { status: 'read', finished: '2024-03-08' }), null);
  assert.equal(up({ status: 'interested' }, { status: 'tbr' }), null);
  // finished since
  has(up({ status: 'reading', started: '2024-02-20', progress: 90 }, { status: 'read', finished: '2024-03-02', rating: 4 }),
    { status: 'read', started: '2024-02-20', finished: '2024-03-02', rating: 4, progress: 300, what: ['status', 'rating'] });
  // read again: the earlier read is kept, and a second import adds nothing more
  const again = { status: 'read', finished: '2026-01-05', started: '2025-12-20', times: 2 };
  const r1 = imp.importUpdate(b({ status: 'read', started: '2024-02-20', finished: '2024-03-02' }), b(again));
  has(r1.b, { finished: '2026-01-05', started: '2025-12-20' });
  assert.deepEqual(JSON.parse(JSON.stringify(r1.b.reads)), [{ s: '2024-02-20', f: '2024-03-02' }]);
  assert.equal(imp.importUpdate(r1.b, b(again)).b, null);
  // a date you corrected here isn't a second reading when the file only knows of one
  assert.equal(up({ status: 'read', finished: '2019-08-01' }, { status: 'read', finished: '2020-05-01', times: 1 }), null);
  // reading it again now: the file's finish was before that
  has(up({ status: 'reading', started: '2026-02-01' }, { status: 'read', finished: '2024-03-02' }), { status: 'reading', started: '2026-02-01', finished: null, reads: [{ s: null, f: '2024-03-02' }] });
  assert.equal(up({ status: 'tbr', reads: [{ s: null, f: '2024-03-02' }] }, { status: 'read' }), null);
  // lent out, it stays lent out
  has(up({ status: 'lent' }, { status: 'read', finished: '2024-03-02' }), { status: 'lent', finished: '2024-03-02' });
  // ratings: yours stay unless you ask, and whole stars don't argue with your quarters
  assert.equal(up({ rating: 2 }, { rating: 5 }), null);
  has(up({ rating: 2 }, { rating: 5 }, true), { rating: 5, what: ['rating'] });
  assert.equal(up({ rating: 4.25 }, { rating: 4 }, true), null);
  // a review: when you have none, or the start of the same one
  has(up({}, { notes: 'Lovely.' }), { notes: 'Lovely.', what: ['review'] });
  has(up({ notes: 'It began' }, { notes: 'It began well and ended better.' }), { notes: 'It began well and ended better.' });
  assert.equal(up({ notes: 'Mine' }, { notes: 'Theirs' }), null);
  // blanks only
  const d = imp.importUpdate(b({ pages: null, publisher: 'Mine' }), b({ pages: 320, publisher: 'Theirs' }));
  assert.deepEqual([d.b.pages, d.b.publisher, [...d.what]], [320, 'Mine', ['details']]);
});

test('a plain list with only a Title column still imports', () => {
  const { source, books } = imp.importRows(rowsOf('Title,Author\nSome Book,Some One\n'));
  assert.equal(source, '');
  assert.equal(books[0].status, 'unread');
  assert.equal(books[0].format, undefined);
});

test('other apps\' exports: common column names and status words are understood', () => {
  const csv = 'Book Title,Author Name,ISBN_13,Status,Rating,Date Started,Date Finished,Reading Format,Page Count,Review\n' +
    'The Lighthouse Ledger,Ada Testwright,9780123456786,finished,4.5,2024-02-20,2024-03-02,audio,320,Great.\n' +
    'Second Book,Bea Example,,want_to_read,,,,digital,,\n' +
    'Third Book,Cy Sample,,currently_reading,,2024-04-01,,print,,\n';
  const { books } = imp.importRows(rowsOf(csv));
  const [a, b, c] = books;
  assert.equal(a.author, 'Ada Testwright');
  assert.equal(a.isbn, '9780123456786');
  assert.equal(a.status, 'read');
  assert.equal(a.rating, '4.5');
  assert.equal(a.started, '2024-02-20');
  assert.equal(a.finished, '2024-03-02');
  assert.equal(a.format, 'Audiobook');
  assert.equal(a.pages, '320');
  assert.equal(a.notes, 'Great.');
  assert.equal(b.status, 'tbr');
  assert.equal(b.format, 'E-book');
  assert.equal(c.status, 'reading');
  assert.equal(c.started, '2024-04-01');
});

test('misspelt author names are recognised as close matches', () => {
  const code = 'const nrm=s=>String(s||"").normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase();' + slice('function nameSim(', '// a misspelt name');
  const { nameSim } = load(code, ['nameSim']);
  assert.ok(nameSim('Christopher Ruocchio', 'christopher rucchio') > 0.9);
  assert.ok(nameSim('Ursula K. Le Guin', 'ursula le guin') > 0.72);
  assert.ok(nameSim('Christopher Paolini', 'christopher rucchio') < 0.72);
  assert.ok(nameSim('Stephen King', 'christopher rucchio') < 0.5);
});

test('genres are simplified onto the fixed list', () => {
  const { canonGenre, genreInText, GENRES } = load(slice('const GENRES=', 'const clean='), ['canonGenre', 'genreInText', 'GENRES']);
  const cases = [
    ['Horror', '', 'Horror'],
    ['End of the world', '', 'Science fiction'],
    ['General', 'Phenomenal bestselling horror. One hundred teenage boys… absolutely terrifying horror.', 'Horror'],
    ['Fiction', 'a whip-smart tale of science-fiction horror, with monsters that attack memory', 'Horror'],
    ['Fiction', '', 'Other fiction'],
    ['Fiction / Science Fiction / Space Opera', '', 'Science fiction'],
    ['Juvenile Fiction / Fantasy & Magic', '', "Children's"],
    ['Cosy mystery', '', 'Mystery & thriller'],
    ['True Crime', '', 'Other nonfiction'],
    ['Historical fiction', '', 'Historical fiction'],
    ['Biography & Autobiography / Literary', '', 'Biography & memoir'],
    ['Young Adult Fiction', '', 'Young adult'],
    ['Self-Help / Personal Growth', '', 'Self-help & psychology'],
    ['History / Military / World War II', '', 'History'],
    ['Science / Physics', '', 'Science & nature'],
    ['Sci fi', '', 'Science fiction'],
    ['Romantasy', '', 'Romantasy'],
    ['Fiction / Romance / Fantasy', '', 'Romantasy'],
    ['Fiction / Fantasy / Romantic', '', 'Fantasy'],
    ['Fantasy romance', '', 'Romantasy'],
    ['Romantic fantasy', '', 'Romantasy'],
    ['Fiction / Fantasy / Epic', '', 'Fantasy'],
    ['Fiction / Romance / Contemporary', '', 'Romance'],
    ['Fiction', 'a sweeping romantasy of dragon riders and forbidden love', 'Romantasy'],
    ['', 'anything', ''],
  ];
  for (const [raw, notes, want] of cases) assert.equal(canonGenre(raw, notes), want, `${raw} → ${want}`);
  for (const g of GENRES) assert.equal(canonGenre(g, 'a horror story'), g, `${g} stays as chosen`);
  assert.equal(genreInText('A young woman and a possessed teddy bear… a stylish slasher, a rising star in Korean horror'), 'Horror');
  assert.equal(genreInText('No clues here at all.'), '');
});

test('Discover: fantasy with a love story at its heart is Romantasy', () => {
  const { newGenre } = load(slice('const RT_LOVE=', 'async function patientGet('), ['newGenre']);
  const cases = [
    ['Fantasy', 'Fiction / Fantasy / Romance', 'The fae court awaits', 'Romantasy'],
    ['Fantasy', 'Fiction / Fantasy / Epic', 'A young mage must stop the dark lord’s army before the last city falls.', 'Fantasy'],
    ['Fantasy', 'Fiction / Fantasy / General', 'An enemies-to-lovers romantasy set in a cursed fae kingdom.', 'Romantasy'],
    ['Fantasy', 'Fiction / Fantasy / General', 'She never expected to fall in love with the dragon prince in this steamy, slow-burn tale.', 'Romantasy'],
    ['Fantasy', 'Fiction / Fantasy / General', 'Lovers of epic fantasy will devour this tale of war and gods.', 'Fantasy'],
    ['Romance', 'Fiction / Romance / Contemporary', 'A grumpy baker and a sunshine florist in a small town.', 'Romance'],
    ['Romance', 'Fiction / Romance / Paranormal', 'A witch and a wolf shifter.', 'Romantasy'],
    ['Romance', 'Fiction / Romance / General', 'A witch on the run falls for the man hunting her.', 'Romantasy'],
    ['Horror', 'Fiction / Horror', 'A haunted house and a family that won’t leave.', 'Horror'],
  ];
  for (const [g, cats, text, want] of cases) assert.equal(newGenre(g, cats, text), want, `${g}: ${text.slice(0, 40)} → ${want}`);
});

test('series: titles and notes are read into series fields', () => {
  const s = load(slice('const SER_TITLE', '/* progress: stored'), ['withSeries', 'serKey', 'serNum'],
    "const nrm=s=>String(s??'').normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();");
  assert.deepEqual(s.withSeries({ title: 'Empire of Silence (The Sun Eater, #1)' }), { title: 'Empire of Silence', series: 'The Sun Eater', seriesN: '1' });
  assert.deepEqual(s.withSeries({ title: 'Small Gods (Discworld, #13)' }), { title: 'Small Gods', series: 'Discworld', seriesN: '13' });
  assert.equal(s.withSeries({ title: 'The Expanse (Leviathan Wakes, #0.5)' }).seriesN, '0.5');
  const n = s.withSeries({ title: 'Demon in White', notes: 'Series: The Sun Eater #3\nGreat cover' });
  assert.equal(n.series, 'The Sun Eater'); assert.equal(n.seriesN, '3'); assert.equal(n.notes, 'Great cover');
  // a series typed in by hand wins; a title in brackets without a number is left alone
  assert.equal(s.withSeries({ title: 'X (Saga, #2)', series: 'Mine' }).series, 'Mine');
  assert.equal(s.withSeries({ title: 'Dune (40th Anniversary Edition)' }).title, 'Dune (40th Anniversary Edition)');
  assert.equal(s.serKey('The Sun Eater Series'), s.serKey('Sun Eater'));
  assert.equal(s.serNum(2), '#2'); assert.equal(s.serNum(2.5), '#2.5');
});

test('barcodes: EAN-13 (ISBN) rows decode, forwards and backwards, blurred and uneven', () => {
  const s = load(slice('const EAN_L=', 'let scanState='), ['decodeEAN']);
  // an independent encoder: digits → modules (1 = bar)
  const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const G = L.map(p => [...p].map(c => c === '1' ? '0' : '1').reverse().join(''));
  const R = L.map(p => [...p].map(c => c === '1' ? '0' : '1').join(''));
  const FIRST = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
  const enc = code => { const d = [...code].map(Number); let m = '101';
    for (let i = 0; i < 6; i++) m += (FIRST[d[0]][i] === 'L' ? L : G)[d[i + 1]];
    m += '01010'; for (let i = 7; i < 13; i++) m += R[d[i]]; return m + '101'; };
  const row = (code, px, opts = {}) => { const out = []; const quiet = 12 * px;
    for (let i = 0; i < quiet; i++) out.push(235);
    for (const c of enc(code)) for (let i = 0; i < px; i++) out.push(c === '1' ? 25 : 235);
    for (let i = 0; i < quiet; i++) out.push(235);
    let r = out.map((v, i) => v + (opts.noise ? ((i * 7919) % 23) - 11 : 0) + (opts.ramp ? i / out.length * 40 : 0));
    if (opts.blur) r = r.map((_, i) => (r[Math.max(0, i - 1)] + r[i] + r[Math.min(r.length - 1, i + 1)]) / 3);
    return Uint8Array.from(r.map(v => Math.max(0, Math.min(255, Math.round(v))))); };
  for (const code of ['9780141439518', '9781635575637', '9790000000001'.slice(0, 12) + '0']) {
    const ok = code.slice(0, 12) + (10 - [...code.slice(0, 12)].reduce((a, v, j) => a + v * (j % 2 ? 3 : 1), 0) % 10) % 10;
    assert.equal(s.decodeEAN(row(ok, 3)), ok);
    assert.equal(s.decodeEAN(row(ok, 3).reverse()), ok);
    assert.equal(s.decodeEAN(row(ok, 4, { noise: true, blur: true, ramp: true })), ok);
  }
  // a wrong check digit, and plain noise, give nothing
  const bad = row('9780141439519', 3);
  assert.equal(s.decodeEAN(bad), '');
  assert.equal(s.decodeEAN(Uint8Array.from({ length: 600 }, (_, i) => (i * 37) % 255)), '');
});

test('Kobo: highlights and notes are read from KoboReader.sqlite', () => {
  const k = load(slice('function sqliteTables(', '/* ---------- Kindle highlights:'), ['sqliteTables', 'readKobo'], 'const tidyAuthors = x => x;');
  const buf = new Uint8Array(readFileSync(new URL('./fixtures/kobo-sample.sqlite', import.meta.url)));
  const list = k.readKobo(buf);
  assert.equal(list.length, 152);                                   // 150 + the long one + the note; the hidden one is skipped
  const long = list.find(x => x.text.startsWith('Long '));
  assert.equal(long.text.length, 6005);                             // spills onto overflow pages
  assert.equal(long.note, 'A note on the long one');
  assert.equal(long.title, 'The Lighthouse Ledger');
  assert.equal(long.author, 'Ada Testwright');
  const note = list.find(x => x.note === 'Only a note');
  assert.equal(note.kind, 'note');
  assert.equal(note.title, 'Second Book');
  assert.ok(!list.some(x => x.text === 'Hidden one'));
  assert.throws(() => k.readKobo(new TextEncoder().encode('not a database at all, just text')));
});

// the import's date reader, taken from the page as written
const dtSrc = () => { const i = page.indexOf(' const dt=v=>{'), j = page.indexOf('return isNaN(x)?null:ymd(x)};', i); return page.slice(i + ' const dt='.length, j + 'return isNaN(x)?null:ymd(x)}'.length); };
test('import dates keep their day in any time zone', () => {
  for (const tz of ['America/New_York', 'Europe/Berlin', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    const out = execFileSync(process.execPath, ['-e', `
      process.env.TZ=${JSON.stringify(tz)};
      ${slice('const DATE_DMY=', '\n').replace(/\\/g, '\\')}const order={day:true};const m=${JSON.stringify(dtSrc())};const ymd=d=>\`\${d.getFullYear()}-\${String(d.getMonth()+1).padStart(2,'0')}-\${String(d.getDate()).padStart(2,'0')}\`;
      const dt=eval('('+m+')');
      console.log(JSON.stringify(['2024/03/14','2024-3-4','2024-03-14T00:00:00+00:00','March 4, 2024','2024/13/40',''].map(dt)))`], { env: { ...process.env, TZ: tz } }).toString().trim();
    assert.deepEqual(JSON.parse(out), ['2024-03-14', '2024-03-04', '2024-03-14', '2024-03-04', null, null], tz);
  }
});

// ── translations
const i18nSrc = slice('const I18N_LANGS={};', 'const _t=I18N.t;');
const langSrc = (code) => { const a = page.indexOf(`I18N_LANGS.${code}={`), b = page.indexOf('}};', a); assert.ok(a >= 0, `no ${code} file`); return page.slice(a, b + 3); };
const LANGS = [...page.matchAll(/I18N_LANGS\.([a-z]{2})=\{/g)].map(m => m[1]);
function language(code) {
  const env = `const localStorage={getItem:()=>"${code}",setItem(){},removeItem(){}};const navigator={language:"en"};const queueMicrotask=()=>{};`;
  const { I18N, I18N_LANGS } = load(i18nSrc + LANGS.map(langSrc).join('\n'), ['I18N', 'I18N_LANGS'], env);
  I18N._load(code);
  return { tr: s => I18N._tr(s), L: I18N_LANGS[code] };
}
const spanish = () => language('es');

test('translations: whole strings and patterns', () => {
  const { tr } = spanish();
  assert.equal(tr('Add a book'), 'Añadir un libro');
  assert.equal(tr('  Library  '), 'Biblioteca');
  assert.equal(tr('Show 200 more · 4,800 left'), 'Mostrar 200 más · quedan 4,800');
  assert.equal(tr('Showing 3 of 31 books'), 'Mostrando 3 de 31 libros');
  assert.equal(tr('Reading now (2)'), 'Leyendo ahora (2)');
  // a captured piece that is itself UI text is translated too
  assert.equal(tr('Pride and Prejudice by Jane Austen, Read'), 'Pride and Prejudice de Jane Austen, Leído');
  assert.equal(tr('Added “Emma” — To be read.'), 'Añadido «Emma»: Por leer.');
});

test('translations: book titles are never mistaken for UI text', () => {
  const { tr } = spanish();
  for (const title of ['Lord of the Flies', 'Of Mice and Men', 'My Ántonia', 'The Pages', 'Dream', 'Out of Africa', 'Finished Business', 'Death by Chocolate', 'Started Early, Took My Dog'])
    assert.equal(tr(title), null, title);
});

for (const code of LANGS) test(`translations (${code}): every pattern compiles and its translation fills every piece`, () => {
  const { L } = language(code);
  for (const [k, v] of Object.entries(L.patterns)) {
    const holes = (k.match(/\{[nd]?\}/g) || []).length;
    const used = (v.match(/\{(\d*|n|d)\}/g) || []).length;
    assert.ok(holes > 0, `pattern without a {}: ${k}`);
    assert.ok(used <= holes, `translation uses more pieces than "${k}" has`);
  }
  for (const k of Object.keys(L.strings)) assert.ok(!/\{[nd]?\}/.test(k), `a plain string has a {} in it (move it to patterns): ${k}`);
});

test('translations: every language has every entry the Spanish one has', () => {
  const es = language('es').L;
  for (const code of LANGS) {
    const L = language(code).L;
    for (const part of ['strings', 'patterns'])
      for (const k of Object.keys(es[part])) assert.ok(k in L[part], `${code} is missing ${part}: ${k}`);
  }
});

test('translations: Russian picks the word form that goes with the number', () => {
  const { tr } = language('ru');
  assert.equal(tr('1 books'), '1 книга');
  assert.equal(tr('3 books'), '3 книги');
  assert.equal(tr('5 books'), '5 книг');
  assert.equal(tr('21 books'), '21 книга');
  assert.equal(tr('1,234 pages'), '1,234 страницы');
  assert.equal(tr('Showing 3 of 31 books'), 'Показано 3 из 31 книги');
  assert.equal(tr('Showing 3 of 25 books'), 'Показано 3 из 25 книг');
  assert.equal(tr('Library'), 'Библиотека');
  assert.equal(tr('Lord of the Flies'), null);
});

test('translations: French uses the singular for 0 and 1', () => {
  const { tr } = language('fr');
  assert.equal(tr('0 books'), '0 livre');
  assert.equal(tr('1 books'), '1 livre');
  assert.equal(tr('2 books'), '2 livres');
  assert.equal(tr('Showing 3 of 31 books'), '3 sur 31 livres');
  assert.equal(tr('Lord of the Flies'), null);
});

test('translations: German and Portuguese plurals', () => {
  const de = language('de').tr, pt = language('pt').tr;
  assert.equal(de('1 books'), '1 Buch');
  assert.equal(de('0 books'), '0 Bücher');
  assert.equal(de('Showing 3 of 31 books'), '3 von 31 Büchern');
  assert.equal(pt('1 books'), '1 livro');
  assert.equal(pt('2 books'), '2 livros');
  assert.equal(de('Lord of the Flies'), null);
  assert.equal(pt('Lord of the Flies'), null);
});

test('translations: Italian plurals and Japanese word order', () => {
  const it = language('it').tr, ja = language('ja').tr;
  assert.equal(it('1 books'), '1 libro');
  assert.equal(it('3 books'), '3 libri');
  assert.equal(it('Showing 3 of 31 books'), '3 di 31 libri mostrati');
  assert.equal(ja('3 books'), '3 冊');
  assert.equal(ja('12 books finished in 2026'), '12 冊読了（2026年）');
  assert.equal(ja('Filled in 4 details from Open Library.'), 'Open Library から 4 項目を補いました。');
  assert.equal(it('Lord of the Flies'), null);
  assert.equal(ja('Lord of the Flies'), null);
});

// the phone keeps working when the Wi-Fi drops: changes wait on the phone and go to the computer later
test('phone: changes made without Wi-Fi are kept and sent later, with their time', async () => {
  const shim = readFileSync(new URL('../web/shim.js', import.meta.url), 'utf8');
  // a tiny IndexedDB that keeps things in memory, shared between "page loads"
  const kv = new Map();
  const indexedDB = { open() { const r = {}; setTimeout(() => { r.result = { createObjectStore() { }, transaction() {
    const t = {}; const st = { get: k => { const q = { result: kv.get(k) }; return q; }, put: (v, k) => { kv.set(k, structuredClone(v)); } };
    t.objectStore = () => st; setTimeout(() => t.oncomplete && t.oncomplete()); return t; } }; r.onsuccess(); }); return r; } };
  let online = true, server = { 'books/a': { title: 'On the computer' } };
  const posts = [];
  const fetch = async (p, o = {}) => {
    if (!online) throw new TypeError('offline');
    if (p === '/api/db' && (o.method || 'GET') === 'GET') return { ok: true, headers: { get: () => '0' }, json: async () => structuredClone(server) };
    if (p === '/api/db') { const ops = JSON.parse(o.body); posts.push(...ops); ops.forEach(op => op.op === 'set' ? server[op.path] = op.data : delete server[op.path]); return { ok: true, json: async () => ({}) }; }
    return { ok: true, json: async () => ({}) };
  };
  const boot = () => {
    const events = [], win = { addEventListener() { }, dispatchEvent: e => events.push(e.type) };
    new Function('window', 'location', 'fetch', 'indexedDB', 'addEventListener', 'setInterval', 'document', 'Event', shim)(
      win, { hostname: '192.168.1.5' }, fetch, indexedDB, () => { }, () => 0, { hidden: false, addEventListener() { } }, class { constructor(t) { this.type = t; } });
    return { db: win.claude.use('db'), events };
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let { db } = boot(); db = await db;
  assert.equal((await db.doc('books/a').get()).data().title, 'On the computer');
  // the Wi-Fi drops; a change is made on the phone
  online = false;
  await db.doc('books/b').set({ title: 'Added on the bus' });
  await sleep(2000);
  assert.equal(posts.length, 0);
  // the page is reloaded while still offline: the library and the waiting change are still there
  let b2 = boot(); const db2 = await b2.db;
  assert.equal((await db2.doc('books/a').get()).data().title, 'On the computer');
  assert.equal((await db2.doc('books/b').get()).data().title, 'Added on the bus');
  assert.ok(b2.events.includes('storytime-offline'));
  // back on the Wi-Fi: the change goes to the computer, with the time it was made
  online = true;
  const b3 = boot(); await b3.db; await sleep(900);
  const sent = posts.find(p => p.path === 'books/b');
  assert.ok(sent && sent.t > 0 && sent.t <= Date.now());
  assert.equal(server['books/b'].title, 'Added on the bus');
});

test('translations: Polish plural forms, Chinese and Korean word order, Dutch', () => {
  const pl = language('pl').tr, zh = language('zh').tr, ko = language('ko').tr, nl = language('nl').tr;
  assert.equal(pl('1 books'), '1 książka');
  assert.equal(pl('3 books'), '3 książki');
  assert.equal(pl('5 books'), '5 książek');
  assert.equal(pl('22 books'), '22 książki');
  assert.equal(zh('12 books finished in 2026'), '2026年读完 12 本');
  assert.equal(ko('Imported 4 books from Calibre.'), 'Calibre에서 4권을 가져왔어요.');
  assert.equal(nl('1 books'), '1 boek');
  assert.equal(nl('2 books'), '2 boeken');
  for (const tr of [pl, zh, ko, nl]) assert.equal(tr('Lord of the Flies'), null);
});

// "not read": a book marked read by mistake goes back on the shelf, and its 100% day leaves the log
const nr = load(slice('// "not read"', 'function withProgress'), ['notReadOf']);
test('notReadOf undoes a finish that was a mistake', () => {
  const b = { title: 'T', status: 'read', progress: 300, pages: 300, started: '2026-11-01', finished: '2026-12-03',
    log: [{ d: '2026-11-01', p: 10 }, { d: '2026-12-03', p: 100 }], reads: [{ s: null, f: '2020-01-01' }] };
  const n = nr.notReadOf(b);
  assert.equal(n.status, 'unread');
  assert.equal(n.progress, 0);
  assert.equal(n.finished, null);
  assert.equal(n.started, null);
  assert.deepEqual(n.log, [{ d: '2026-11-01', p: 10 }]);
  assert.deepEqual(n.reads, b.reads); // earlier reads stay
  assert.equal(nr.notReadOf(b, 'tbr').status, 'tbr');
  assert.equal(b.status, 'read'); // the original isn't changed
});

// comics: series, issue, volume and year from the way comic files are usually named
const comics = load(slice('function parseComicName', '/* ---- the comic databases'), ['parseComicName', 'comicTitle'],
  'const normT=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();');

test('parseComicName: the usual file names', () => {
  const p = comics.parseComicName;
  assert.deepEqual(p('Saga 001 (2012) (Digital) (Empire).cbz'), { year: 2012, series: 'Saga', number: '1' });
  assert.deepEqual(p('Batman v3 #50 (2018).cbz'), { year: 2018, volume: 3, series: 'Batman', number: '50' });
  assert.deepEqual(p('Spider-Man 2099 012.cbz'), { series: 'Spider-Man 2099', number: '12' });
  assert.deepEqual(p('Invincible Vol. 01 (2003).cbz'), { year: 2003, volume: 1, series: 'Invincible', collected: true });
  assert.deepEqual(p('The_Walking_Dead_100.cbz'), { series: 'The Walking Dead', number: '100' });
  assert.deepEqual(p('Saga 054 - The War for Phang.cbz'), { title: 'The War for Phang', series: 'Saga', number: '54' });
  assert.deepEqual(p('2000 AD 2350 (2023).cbz'), { year: 2023, series: '2000 AD', number: '2350' });
  assert.deepEqual(p('Hawkeye 0.5.cbz'), { series: 'Hawkeye', number: '0.5' });
  assert.deepEqual(p('X-Men #1 (of 6) (1991).cbz'), { year: 1991, series: 'X-Men', number: '1' });
  assert.deepEqual(p('Watchmen.cbz'), { series: 'Watchmen' });
  // a four-digit year at the end is the year, not the issue
  assert.deepEqual(p('Batman 1989.cbz'), { series: 'Batman 1989' });
});

test('parseComicName: the folder names the series when the file doesn’t', () => {
  const p = comics.parseComicName;
  assert.deepEqual(p('001.cbz', 'Comics/Saga (2012)'), { series: 'Saga', year: 2012, number: '1' });
  assert.deepEqual(p('Issue 02.cbz', 'Saga (2012)'), { number: '2', series: 'Saga', year: 2012 });
  assert.deepEqual(p('003.cbz', 'Saga (2012)/Vol 2'), { volume: 2, series: 'Saga', year: 2012, number: '3' });
  assert.deepEqual(p('Saga Vol 2.cbz', 'Saga'), { volume: 2, series: 'Saga', collected: true });
  assert.deepEqual(p('2012.cbz', 'Saga'), { series: 'Saga' });
  assert.deepEqual(p('Saga 003.cbz', 'Comics/Something else'), { series: 'Saga', number: '3' });
  assert.deepEqual(p('Chapter 3.cbz', 'Downloads'), { series: 'Chapter', number: '3' });
});

test('comicTitle: how a comic is named on the shelf', () => {
  const t = comics.comicTitle;
  assert.equal(t({ series: 'Saga', number: '1' }), 'Saga #1');
  assert.equal(t({ series: 'Saga', number: '54', title: 'The War for Phang' }), 'Saga #54: The War for Phang');
  assert.equal(t({ series: 'Invincible', volume: 1 }), 'Invincible, Vol. 1');
  assert.equal(t({ series: 'Watchmen', title: 'Watchmen' }), 'Watchmen');
});

const sw = load(slice('const SW_NUM', '// ---- the other half of a book'), ['swKeys', 'swPoints', 'swAcross', 'swAdd', 'swSentence']);

test('switching: chapters are known by number or title, however they are written', () => {
  for (const [a, b] of [['Chapter 12', 'Chapter Twelve'], ['XII', '12'], ['Chapter Twenty-One: The Sea', 'Chapter 21'], ['1. The Boy', 'Chapter One'], ['The Boy Who Ran', 'Chapter 4 - The Boy Who Ran'], ['Prologue', 'PROLOGUE']])
    assert.ok(sw.swKeys(a).some(k => sw.swKeys(b).includes(k)), `${a} = ${b}`);
  for (const [a, b] of [['Chapter 1', 'Part 1'], ['Chapter 1', 'Chapter 11'], ['I Am Legend', 'Chapter 1'], ['Opening Credits', 'Cover']])
    assert.ok(!sw.swKeys(a).some(k => sw.swKeys(b).includes(k)), `${a} is not ${b}`);
});

test('switching: places line up at chapters and at matches made by hand, both ways', () => {
  const toc = [{ x: 0, label: 'Cover' }, { x: .1, label: 'Chapter 1' }, { x: .5, label: 'Chapter 2' }, { x: .9, label: 'About the author' }];
  const chs = [{ t: 0, title: 'Opening credits' }, { t: 20, title: 'Chapter One' }, { t: 620, title: 'Chapter Two' }];
  const r = sw.swPoints(toc, chs, 1220);
  assert.equal(r.chapters, 2);
  assert.equal(sw.swAcross(r.pts, .1, 0), 20); assert.equal(sw.swAcross(r.pts, 620, 1), .5);
  assert.equal(Math.round(sw.swAcross(r.pts, .3, 0)), 320);
  const h = sw.swPoints(toc, chs, 1220, [[.3, 400]]);
  assert.equal(Math.round(sw.swAcross(h.pts, .3, 0)), 400); assert.equal(sw.swAcross(h.pts, .1, 0), 20);
  // a chapter that contradicts a match, chapters out of order, and none at all
  assert.ok(sw.swPoints(toc, chs, 1220, [[.6, 600]]).pts.every((p, i, a) => !i || (p[0] > a[i - 1][0] && p[1] > a[i - 1][1])));
  assert.equal(sw.swPoints(toc, [{ t: 5, title: 'Chapter 2' }, { t: 90, title: 'Chapter 1' }], 100).chapters, 1);
  assert.equal(sw.swAcross(sw.swPoints([], [], 100).pts, .25, 0), 25);
  // numbers that start again in each part can't be told apart, so they aren't used
  assert.equal(sw.swPoints([{ x: .1, label: 'Chapter 1' }, { x: .5, label: 'Chapter 1' }], [{ t: 9, title: 'Chapter 1' }], 100).chapters, 0);
  assert.deepEqual(sw.swAdd([[.2, 100], [.5, 90], [.6, 300]], .4, 200), [[.2, 100], [.6, 300], [.4, 200]]);
});

test('switching: the sentence around a place', () => {
  const t = 'One is here. Two is next! \u201cThree?\u201d she said.';
  assert.equal(t.slice(...sw.swSentence(t, 15)), 'Two is next!');
  assert.equal(t.slice(...sw.swSentence(t, 3)), 'One is here.');
});

const fold = load(slice('const FOLD_CH=', 'async function rdSearch'), ['rdFoldMap']).rdFoldMap;

test('search ignores capitals, accents, curly quotes and line breaks', () => {
  assert.equal(fold('“Don’t”').t, '"don\'t"');
  assert.equal(fold('Café — Zoë').t, 'cafe - zoe');
  assert.equal(fold('last\n   ferry').t, 'last ferry');
  assert.equal(fold('ﬁne co\u00adoperate').t, 'fine cooperate');
  assert.equal(fold('ガ 각 й').t, 'ガ 각 й'); // not accents: other letters
});

test('a search match points at the text as printed', () => {
  for (const [text, q, want] of [['It was a cafe\u0301, once', 'café', 'cafe\u0301'], ['the last\n  ferry left', 'last ferry', 'last\n  ferry'], ['wait… no', '...', '…']]) {
    const m = fold(text), f = fold(q).t, k = m.t.indexOf(f);
    assert.ok(k >= 0, q);
    assert.equal(text.slice(m.at[k], m.end[k + f.length - 1]), want);
  }
});

test('links in a book: a stray percent sign is only a percent sign', () => {
  const { joinPath, pctDec } = load(slice('const pctDec=', 'const titleCase'), ['joinPath', 'pctDec']);
  assert.equal(joinPath('OPS/text', '../img/a%20b.png#x'), 'OPS/img/a b.png');
  assert.equal(joinPath('O', '100%.xhtml'), 'O/100%.xhtml');
  assert.equal(pctDec('caf%C3%A9 %E9 50%'), 'café %E9 50%');
});

test('text files are read whichever way they were saved', () => {
  const { plainText } = load(slice('function plainText', 'async function uploadBookFile'), ['plainText']);
  const buf = (s, enc) => { const b = Buffer.from(s, enc); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const t = 'It’s a café, she said.';
  assert.equal(plainText(buf(t, 'utf8')), t);
  assert.equal(plainText(buf('\ufeff' + t, 'utf16le')), t);
  assert.equal(plainText(buf(t, 'utf16le')), t);
  assert.equal(plainText(buf('It\x92s a caf\xe9, she said.', 'latin1')), t); // Windows letters, only two of them
  assert.equal(plainText(buf(t, 'utf8').slice(0, 13)).includes('’'), true); // cut off in the middle of a letter
});

test('a chapter is read in the encoding it declares', () => {
  const { markupText } = load(slice('function markupText', 'const xmlOf='), ['markupText']);
  assert.match(markupText(Buffer.from('<?xml version="1.0" encoding="iso-8859-1"?><p>caf\xe9</p>', 'latin1')), /café/);
  assert.match(markupText(Buffer.from('<?xml version="1.0" encoding="utf-16"?><p>café</p>', 'utf16le')), /café/);
  assert.match(markupText(Buffer.from('<?xml version="1.0" encoding="utf-16"?><p>café</p>')), /café/); // says so, but isn't
  assert.match(markupText(Buffer.from('<p>café</p>')), /café/);
});

test('a book’s language, as browsers know it', () => {
  const { rdLangCode } = load(slice('const LANG3=', 'async function epubBook'), ['rdLangCode']);
  assert.deepEqual(['eng', 'en_US', 'DE', 'und', 'English', ''].map(rdLangCode), ['en', 'en-US', 'DE', '', '', '']);
});

test('a catalog’s password goes only to that catalog', () => {
  const { opdsAbs } = load(slice('const opdsAbs=', '// one page of a catalog'), ['opdsAbs']);
  const b = 'https://me:secret@books.example/opds';
  assert.equal(opdsAbs('new.xml', b), 'https://me:secret@books.example/new.xml');
  assert.equal(opdsAbs('https://books.example/f/1.epub', b), 'https://me:secret@books.example/f/1.epub');
  assert.equal(opdsAbs('https://other.example/f/1.epub', b), 'https://other.example/f/1.epub');
  assert.equal(opdsAbs('http://books.example/f/1.epub', b), 'http://books.example/f/1.epub');
});

// ---- audiobooks in several files, and the voices for read aloud ----
const aud = load(`const relPath=f=>f.rel||'',fileKind=f=>/\\.(mp3|m4a|m4b)$/i.test(f.name)?'audio':null,audMeta=async f=>({album:f.album,no:f.no}),audFileSrc=f=>f;` +
  slice('const audIsPart=', 'const audGroupSize='), ['audGroups', 'audPartNames', 'audAlbum']);
const f = (rel, album, size = 1e6) => ({ name: rel.split('/').pop(), rel, album, size });
const grouped = async files => { const { groups, rest } = await aud.audGroups(files); return [groups.map(g => [g.name, ...g.files.map(x => x.name)]), rest.map(x => x.name)]; };

test('a folder of numbered files is one audiobook, in counting order', async () => {
  assert.deepEqual(await grouped([f('Lamp/10.mp3'), f('Lamp/2.mp3'), f('Lamp/1.mp3')]), [[['Lamp', '1.mp3', '2.mp3', '10.mp3']], []]);
});
test('a folder for each disc is one audiobook, even when each disc has an album name', async () => {
  assert.deepEqual(await grouped([f('Lamp/CD 2/01.mp3', 'Lamp (Disc 2)'), f('Lamp/CD 1/01.mp3', 'Lamp (Disc 1)'), f('Lamp/CD 1/02.mp3', 'Lamp (Disc 1)')]),
    [[['Lamp', '01.mp3', '02.mp3', '01.mp3']], []]);
});
test('a folder of whole books stays separate', async () => {
  const names = ['1 - Dune.mp3', '2 - Messiah.mp3', '3 - Children.mp3'];
  assert.deepEqual(await grouped(names.map((n, i) => f('Herbert/' + n, ['Dune', 'Messiah', 'Children'][i]))), [[], names]);
  assert.deepEqual(await grouped(names.map(n => f('Herbert/' + n, '', 3e8))), [[], names]);
});
test('names without numbers are one book when every file gives its place in it', async () => {
  const l = [['Epilogue.mp3', 3], ['Prologue.mp3', 1], ['The Storm.mp3', 2]].map(([n, no]) => ({ ...f('Lamp/' + n, 'Lamp'), no }));
  assert.deepEqual(await grouped(l), [[['Lamp', 'Prologue.mp3', 'The Storm.mp3', 'Epilogue.mp3']], []]);
  const l2 = l.map(x => ({ ...x, no: 0 }));
  assert.deepEqual((await grouped(l2))[0], []);
});
test('files picked one by one join only when they say they are the same book', async () => {
  assert.deepEqual(await grouped([f('Kite 2.mp3', 'Kite'), f('Solo.mp3', 'Solo'), f('Kite 1.mp3', 'Kite'), f('Book.m4b', 'Kite')].map(x => ({ ...x, rel: '' }))),
    [[['', 'Kite 1.mp3', 'Kite 2.mp3']], ['Solo.mp3', 'Book.m4b']]);
});
test('a part goes by its own title, unless that is only a number', () => {
  assert.deepEqual(aud.audPartNames([{ track: 'A' }, { track: 'B' }], [f('1.mp3'), f('2.mp3')]), ['A', 'B']);
  assert.deepEqual(aud.audPartNames([{ track: 'Lamp' }, { track: 'Lamp' }], [f('Track 01.mp3'), f('02 The Storm.mp3')]), ['', '02 The Storm']);
});
test('an audiobook with a broken list of parts is not half a book', () => {
  const { cleanParts } = load(slice('const cleanParts=', 'const cleanPos='), ['cleanParts']);
  const a = { id: 'aaaaaaaa1', name: 'x', size: 1, dur: 5 }, b = { id: 'bbbbbbbb1', name: 'y', size: 1, dur: 6.12345, ch: [[0, 'q'], [3, 'r']] };
  assert.deepEqual(cleanParts([a, b]), [a, { ...b, dur: 6.123 }]);
  assert.equal(cleanParts([a, { ...b, dur: 0 }]), null);
  assert.equal(cleanParts([a]), null);
});
test('thousands of voices are cut to the ones for these languages', () => {
  const { rdVoiceList } = load(slice('function rdVoiceList', 'const rdHasWordHl'), ['rdVoiceList']);
  const all = []; for (const l of ['en-US', 'de-DE', 'fr']) for (let i = 0; i < 50; i++) all.push({ name: l + (i ? '+v' + i : ''), lang: l, voiceURI: l + i });
  assert.deepEqual(rdVoiceList(all, ['de', 'en-GB'], 'fr7').map(v => v.voiceURI), ['en-US0', 'de-DE0', 'fr7']);
  assert.equal(rdVoiceList(all.slice(0, 60), ['ja'], '').length, 60);
});
