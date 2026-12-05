"""Replace files inside an Electron app.asar without Node.

usage: python3 tools/asar_put.py app.asar name=path [name=path ...]
Each name is a top-level file in the archive (main.js, package.json); path is the new content.
Used by ./build.sh desktop-update so a Desktop AppImage can be refreshed offline.
"""
import hashlib, json, struct, sys
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

BLOCK = 4 * 1024 * 1024


def integrity(data):
    return {'algorithm': 'SHA256', 'hash': hashlib.sha256(data).hexdigest(), 'blockSize': BLOCK,
            'blocks': [hashlib.sha256(data[i:i + BLOCK]).hexdigest() for i in range(0, max(len(data), 1), BLOCK)]}


def read(path):
    raw = open(path, 'rb').read()
    # Chromium pickle: [4][header pickle size] then pickle [payload size][string length][json + padding]
    size = struct.unpack_from('<I', raw, 4)[0]
    jlen = struct.unpack_from('<I', raw, 12)[0]
    header = json.loads(raw[16:16 + jlen])
    return header, raw[8 + size:]


def files(node, prefix=''):
    for name, n in node['files'].items():
        if 'files' in n:
            yield from files(n, prefix + name + '/')
        else:
            yield prefix + name, n


def write(path, header, blobs):
    # lay the files out again in header order with fresh offsets
    out, off = [], 0
    for name, n in files(header):
        if n.get('unpacked'):
            continue
        data = blobs[name]
        n['offset'], n['size'] = str(off), len(data)
        n['integrity'] = integrity(data)
        out.append(data)
        off += len(data)
    js = json.dumps(header, separators=(',', ':')).encode()
    pad = (-len(js)) % 4
    pickle = struct.pack('<II', 4 + len(js) + pad, len(js)) + js + b'\0' * pad
    open(path, 'wb').write(struct.pack('<II', 4, len(pickle)) + pickle + b''.join(out))


def main():
    path, changes = sys.argv[1], dict(a.split('=', 1) for a in sys.argv[2:])
    header, body = read(path)
    blobs = {}
    for name, n in files(header):
        if not n.get('unpacked'):
            o = int(n['offset'])
            blobs[name] = body[o:o + n['size']]
    for name, src in changes.items():
        if name not in blobs:
            sys.exit(f'{name} is not in {path}')
        blobs[name] = open(src, 'rb').read()
    write(path, header, blobs)
    # read it back to be sure
    h2, b2 = read(path)
    for name, n in files(h2):
        if name in changes:
            o = int(n['offset'])
            assert b2[o:o + n['size']] == blobs[name], name
    print('updated', ', '.join(changes), 'in', path)


if __name__ == '__main__':
    main()
