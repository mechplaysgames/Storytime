#!/usr/bin/env python3
"""Minimal SquashFS 4.0 writer (gzip, no fragments, no xattrs) + AppImage assembly.
usage: mksqfs.py <AppDir> <runtime-elf> <out.AppImage> [update-information]

The optional update information (for example gh-releases-zsync|owner|repo|latest|App-x86_64.AppImage.zsync)
is written into the runtime's .upd_info section, where AppImageUpdate and Gear Lever look for it."""
import os, sys, stat, struct, zlib, time
if any(a in ('-h', '--help') for a in sys.argv[1:]):   # (a path that starts with - is never a folder to write to)
    sys.exit(print(__doc__))

BLOCK = 131072
META = 8192
NOFRAG = 0xFFFFFFFF


class Meta:
    """A metadata table written as uncompressed 8 KiB blocks (each with a 2-byte header)."""
    def __init__(self):
        self.buf = bytearray()

    def pos(self):
        p = len(self.buf)
        return (p // META) * (META + 2), p % META  # (block start on disk, offset in block)

    def ref(self):
        b, o = self.pos()
        return (b << 16) | o

    def add(self, data):
        self.buf += data

    def blocks(self):
        out = bytearray()
        for i in range(0, len(self.buf), META):
            chunk = bytes(self.buf[i:i + META])
            out += struct.pack('<H', len(chunk) | 0x8000) + chunk
        return bytes(out)


def build(root, mtime=None):
    mtime = int(mtime or time.time())
    data = bytearray()
    start = 96  # data blocks follow the superblock
    inodes, dirs = Meta(), Meta()
    counter = [0]

    def next_ino():
        counter[0] += 1
        return counter[0]

    def file_inode(path, ino, mode):
        raw = open(path, 'rb').read()
        blocks_start = start + len(data)
        sizes = []
        for i in range(0, len(raw), BLOCK):
            chunk = raw[i:i + BLOCK]
            c = zlib.compress(chunk, 9)
            if len(c) < len(chunk):
                data.extend(c); sizes.append(len(c))
            else:
                data.extend(chunk); sizes.append(len(chunk) | (1 << 24))
        ref = inodes.ref()
        inodes.add(struct.pack('<HHHHII', 2, mode & 0o7777, 0, 0, mtime, ino))
        inodes.add(struct.pack('<IIII', blocks_start if raw else 0, NOFRAG, 0, len(raw)))
        inodes.add(b''.join(struct.pack('<I', s) for s in sizes))
        return ref

    def link_inode(target, ino):
        ref = inodes.ref()
        t = target.encode()
        inodes.add(struct.pack('<HHHHII', 3, 0o777, 0, 0, mtime, ino) + struct.pack('<II', 1, len(t)) + t)
        return ref

    def walk(path, ino, parent_ino):
        names = sorted(os.listdir(path), key=lambda n: n.encode())
        entries = []  # (name, type, ino, ref)
        subdirs = 0
        for n in names:
            fp = os.path.join(path, n)
            st = os.lstat(fp)
            cino = next_ino()
            if stat.S_ISLNK(st.st_mode):
                entries.append((n, 3, cino, link_inode(os.readlink(fp), cino)))
            elif stat.S_ISDIR(st.st_mode):
                subdirs += 1
                entries.append((n, 1, cino, walk(fp, cino, ino)))
            elif stat.S_ISREG(st.st_mode):
                entries.append((n, 2, cino, file_inode(fp, cino, st.st_mode)))
        # directory listing: headers group entries that share an inode metadata block
        dstart_blk, dstart_off = dirs.pos()
        listing = bytearray()
        i = 0
        while i < len(entries):
            blk = entries[i][3] >> 16
            base = entries[i][2]
            grp = []
            while i < len(entries) and len(grp) < 256 and (entries[i][3] >> 16) == blk and -32768 <= entries[i][2] - base <= 32767:
                grp.append(entries[i]); i += 1
            listing += struct.pack('<III', len(grp) - 1, blk, base)
            for n, t, cino, ref in grp:
                nb = n.encode()
                listing += struct.pack('<HhHH', ref & 0xFFFF, cino - base, t, len(nb) - 1) + nb
        dirs.add(bytes(listing))
        ref = inodes.ref()
        inodes.add(struct.pack('<HHHHII', 1, 0o755, 0, 0, mtime, ino))
        inodes.add(struct.pack('<IIHHI', dstart_blk, 2 + subdirs, len(listing) + 3, dstart_off, parent_ino))
        return ref

    root_ino = next_ino()
    # placeholder parent; fixed after we know the inode count
    root_ref = walk(root, root_ino, 0)
    count = counter[0]
    # root's parent inode number is (inode count + 1), as mksquashfs writes it
    rb, ro = root_ref >> 16, root_ref & 0xFFFF
    p = (rb // (META + 2)) * META + ro + 16 + 12
    inodes.buf[p:p + 4] = struct.pack('<I', count + 1)

    out = bytearray(96) + data
    inode_start = len(out); out += inodes.blocks()
    dir_start = len(out); out += dirs.blocks()
    ids = Meta(); ids.add(struct.pack('<I', 0))
    id_blk = len(out); out += ids.blocks()
    id_table = len(out); out += struct.pack('<Q', id_blk)
    used = len(out)
    flags = 0x0010 | 0x0200  # no fragments, no xattrs
    sb = struct.pack('<IIIIIHHHHHHQQQQQQQQ', 0x73717368, count, mtime, BLOCK, 0, 1, 17, flags, 1, 4, 0,
                     root_ref, used, id_table, 0xFFFFFFFFFFFFFFFF, inode_start, dir_start, 0xFFFFFFFFFFFFFFFF, 0xFFFFFFFFFFFFFFFF)
    out[0:96] = sb
    pad = (-len(out)) % 4096
    return bytes(out) + b'\0' * pad


def set_update_info(runtime, info):
    """Write the update information into the runtime's .upd_info ELF section."""
    d = bytearray(runtime)
    shoff = struct.unpack_from('<Q', d, 0x28)[0]
    shentsize, shnum, shstrndx = struct.unpack_from('<HHH', d, 0x3A)
    secs = [struct.unpack_from('<IIQQQQIIQQ', d, shoff + i * shentsize) for i in range(shnum)]
    names = secs[shstrndx][4]
    for s in secs:
        name = bytes(d[names + s[0]:names + s[0] + 16]).split(b'\0')[0]
        if name == b'.upd_info':
            raw = info.encode()
            if len(raw) >= s[5]:
                sys.exit('update information too long')
            d[s[4]:s[4] + s[5]] = raw + b'\0' * (s[5] - len(raw))
            return bytes(d)
    sys.exit('runtime has no .upd_info section')


def runtime_from(path):
    d = open(path, 'rb').read()
    shoff = struct.unpack('<Q', d[0x28:0x30])[0]
    shentsize, shnum = struct.unpack('<HH', d[0x3A:0x3E])
    end = shoff + shentsize * shnum
    return d[:end]


if __name__ == '__main__':
    appdir, rt, out = sys.argv[1:4]
    img = build(appdir)
    runtime = runtime_from(rt) if open(rt, 'rb').read(4) == b'\x7fELF' else open(rt, 'rb').read()
    if len(sys.argv) > 4 and sys.argv[4]:
        runtime = set_update_info(runtime, sys.argv[4])
    with open(out, 'wb') as f:
        f.write(runtime + img)
    os.chmod(out, 0o755)
    print('runtime', len(runtime), 'squashfs', len(img), '->', out)
