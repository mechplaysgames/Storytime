"""Make a big made-up library for performance testing.

usage: python3 tools/make_big_library.py [count] [out.json]
Writes a list of storage operations; POST the file to a running app's /api/db to load it.
The books are random words by invented authors, with series, tags, moods, ratings and reading history.
"""
import json, random, sys
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))
random.seed(7)
N = int(sys.argv[1]) if len(sys.argv) > 1 else 5000
FIRST = "Ada Ben Cara Dan Eva Finn Gail Hugo Iris Jon Kate Leo Mia Ned Ora Paul Quinn Rosa Sam Tess Uma Vic Wren Xan Yara Zoe".split()
LAST = "Adler Brook Crane Dale Ellis Frost Grey Hale Irwin Judd Kerr Lane Marsh North Oakes Pike Quill Reed Stone Thorne Upton Vance Wolfe Yates Zane Ashby Blake Cole".split()
W = ("night river glass crown shadow garden winter iron silver house sea star moon fire stone road city "
     "letter clock bird wolf song empire secret daughter island forest bridge mirror storm lantern harbor").split()
GEN = ['Fantasy', 'Science fiction', 'Mystery & thriller', 'Romance', 'Historical fiction', 'Literary fiction',
       'Classics', 'Young adult', 'Horror', 'Nonfiction', 'Biography & memoir', 'History']
MOODS = ['adventurous', 'challenging', 'dark', 'emotional', 'funny', 'hopeful', 'mysterious', 'reflective', 'tense']
TAGS = ['book club', 'signed', 'favorites', 'reread', 'gift', 'kindle', 'library', 'audiobook', 'school', 'beach']
authors = [f"{random.choice(FIRST)} {random.choice(LAST)}" for _ in range(1400)]
series = [(f"The {random.choice(W).title()} {random.choice(['Cycle', 'Saga', 'Chronicles', 'Trilogy'])}", random.choice(authors)) for _ in range(300)]
ST = ['read'] * 58 + ['tbr'] * 18 + ['unread'] * 10 + ['wishlist'] * 4 + ['interested'] * 4 + ['dnf'] * 3 + ['lent'] * 2 + ['reading']
ops = []
def d(y0=2010, y1=2026):
    y = random.randint(y0, y1); m = random.randint(1, 12 if y < 2026 else 11); return f"{y}-{m:02d}-{random.randint(1, 28):02d}"
sn = {}
for i in range(N):
    st = random.choice(ST)
    b = {'title': ' '.join(random.choice(W) for _ in range(random.randint(1, 4))).title(), 'author': random.choice(authors),
         'genre': random.choice(GEN), 'status': st, 'year': random.randint(1850, 2026), 'pages': random.randint(90, 1100),
         'isbn': '978' + ''.join(random.choice('0123456789') for _ in range(10)),
         'format': random.choice(['Hardcover', 'Paperback', 'Ebook']), 'added': f"{d()}T12:00:00Z",
         'location': random.choice(['', '', 'Living room', 'Study', 'Bedroom']), 'progress': 0, 'mode': 'pages'}
    if random.random() < .25:
        s, a = random.choice(series); sn[s] = sn.get(s, 0) + 1; b.update(series=s, seriesN=sn[s], author=a)
    if random.random() < .4: b['tags'] = random.sample(TAGS, random.randint(1, 3))
    if random.random() < .3: b['moods'] = random.sample(MOODS, 2); b['pace'] = random.choice(['slow', 'medium', 'fast'])
    if random.random() < .2: b['notes'] = ' '.join(random.choice(W) for _ in range(40))
    if st == 'read':
        f = d(); b.update(finished=f, started=f, rating=random.choice([0, 3, 3.5, 4, 4, 4.5, 5]))
        if random.random() < .05: b['reads'] = [{'s': d(2005, 2012), 'f': d(2005, 2012)}]
    if st == 'reading': b.update(progress=random.randint(10, 300), started=d(2026, 2026),
                                 sessions=[{'d': d(2026, 2026), 'm': 30, 'p0': 5, 'p1': 9} for _ in range(20)])
    if st == 'dnf': b['dnfWhy'] = 'Slow start'
    if st == 'lent': b.update(lentTo='Pat', lentDue=d(2026, 2026))
    if random.random() < .02: b['thoughts'] = [{'id': f't{i}x{k}', 'text': 'A line I liked. ' * 5, 'at': d() + 'T10:00:00Z'} for k in range(10)]
    ops.append({'op': 'set', 'path': f'books/b{i:07d}abc', 'data': b})
ops.append({'op': 'set', 'path': 'meta/goals', 'data': {'2026': 60}})
json.dump(ops, open(sys.argv[2] if len(sys.argv) > 2 else 'big-library.json', 'w'))
print(len(ops), 'ops')
