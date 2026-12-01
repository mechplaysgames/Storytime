// Tests for the logic inside web/index.html. Run with: node --test tests/
// The page is a single file, so the pieces under test are cut out of it by their markers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { deflateRawSync } from 'node:zlib';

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

test('Discover lists are well formed', () => {
  const lists = JSON.parse(readFileSync(new URL('../web/curated.json', import.meta.url), 'utf8'));
  for (const [id, l] of Object.entries(lists)) {
    assert.ok(l.name && Array.isArray(l.books) && l.books.length >= 10, id);
    const titles = new Set();
    for (const b of l.books) {
      assert.ok(b.t && b.a && Number.isInteger(b.y) && b.y <= new Date().getFullYear(), `${id}: ${b.t}`);
      assert.ok(!titles.has(b.t), `${id}: ${b.t} twice`); titles.add(b.t);
    }
  }
});
