"""Small RAR and 7-Zip archives for the tests, made here (no rar or 7z program needed): the files are
stored as they are, as comic pictures often are. Python -h prints this."""
import binascii
import struct
import sys
import time

if __name__ == "__main__" and any(a in ("-h", "--help") for a in sys.argv[1:]):
    sys.exit(print(__doc__))


def rar4(files):
    """files: [(name, bytes)] → a RAR 2.9 archive with each file stored"""
    def block(htype, flags, body, add=b""):
        head = struct.pack("<BHH", htype, flags, 7 + len(body)) + body
        return struct.pack("<H", binascii.crc32(head) & 0xFFFF) + head + add
    out = b"Rar!\x1a\x07\x00" + block(0x73, 0, b"\0" * 6)
    dos = ((2024 - 1980) << 25) | (1 << 21) | (1 << 16)
    for name, data in files:
        n = name.encode()
        body = struct.pack("<IIBIIBBHI", len(data), len(data), 2, binascii.crc32(data), dos, 20, 0x30, len(n), 0x20) + n
        out += block(0x74, 0x8000, body, data)
    return out + block(0x7B, 0x4000, b"")


def _num(v):
    """7-Zip's packed number"""
    if v < 0x80:
        return bytes([v])
    if v < 0x4000:
        return bytes([0x80 | (v >> 8), v & 0xFF])
    if v < 0x200000:
        return bytes([0xC0 | (v >> 16)]) + struct.pack("<H", v & 0xFFFF)
    return b"\xff" + struct.pack("<Q", v)


def seven(files):
    """files: [(name, bytes)] → a 7-Zip archive: one stored ("copy") stream holding every file in turn"""
    data = b"".join(d for _, d in files)
    sizes = [len(d) for _, d in files]
    h = b"\x01\x04"                                                   # header, main streams
    h += b"\x06" + _num(0) + _num(1) + b"\x09" + _num(len(data)) + b"\x00"   # one packed stream
    h += b"\x07\x0b" + _num(1) + b"\x00" + _num(1) + b"\x01\x00"            # one folder, one coder: copy
    h += b"\x0c" + _num(len(data)) + b"\x00"
    h += b"\x08\x0d" + _num(len(files)) + b"\x09" + b"".join(_num(s) for s in sizes[:-1])
    h += b"\x0a\x01" + b"".join(struct.pack("<I", binascii.crc32(d)) for _, d in files) + b"\x00\x00"
    names = b"\x00" + b"".join(n.encode("utf-16-le") + b"\0\0" for n, _ in files)
    h += b"\x05" + _num(len(files)) + b"\x11" + _num(len(names)) + names
    ft = int((time.time() + 11644473600) * 10_000_000)
    mt = b"\x01\x00" + struct.pack("<Q", ft) * len(files)
    h += b"\x14" + _num(len(mt)) + mt + b"\x00\x00"
    start = struct.pack("<QQI", len(data), len(h), binascii.crc32(h))
    return b"7z\xbc\xaf\x27\x1c\x00\x04" + struct.pack("<I", binascii.crc32(start)) + start + data + h
