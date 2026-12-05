#!/usr/bin/env python3
"""Rasterize the Lectern mark into 192 and 512 PNG icons for Android install."""
from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parent


def png(w: int, h: int, rgba: bytes) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw = b"".join(b"\x00" + rgba[y * w * 4 : (y + 1) * w * 4] for y in range(h))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def draw(size: int) -> bytes:
    buf = bytearray(size * size * 4)
    bg = (12, 12, 14, 255)
    fg = (243, 239, 230, 255)
    r = int(size * 0.22)

    def setp(x: int, y: int, c):
        if 0 <= x < size and 0 <= y < size:
            i = (y * size + x) * 4
            buf[i : i + 4] = bytes(c)

    for y in range(size):
        for x in range(size):
            cx = min(max(x, r), size - 1 - r)
            cy = min(max(y, r), size - 1 - r)
            dx, dy = x - cx, y - cy
            if dx * dx + dy * dy <= r * r:
                setp(x, y, bg)

    s = size / 32.0
    pts = [
        (4, 14.2),
        (28, 9.4),
        (28, 14.0),
        (20, 16.4),
        (20, 21.5),
        (26, 24.7),
        (26, 28),
        (6, 28),
        (6, 24.7),
        (12, 21.5),
        (12, 17.6),
        (4, 19.6),
    ]
    poly = [(int(x * s), int(y * s)) for x, y in pts]
    miny = min(y for _, y in poly)
    maxy = max(y for _, y in poly)
    n = len(poly)
    for y in range(miny, maxy + 1):
        xs = []
        for i in range(n):
            x1, y1 = poly[i]
            x2, y2 = poly[(i + 1) % n]
            if y1 == y2:
                continue
            if (y1 <= y < y2) or (y2 <= y < y1):
                t = (y - y1) / (y2 - y1)
                xs.append(int(x1 + t * (x2 - x1)))
        xs.sort()
        for i in range(0, len(xs) - 1, 2):
            for x in range(xs[i], xs[i + 1] + 1):
                setp(x, y, fg)
    return png(size, size, bytes(buf))


def main() -> None:
    for size, name in ((192, "icon-192.png"), (512, "icon-512.png")):
        path = ROOT / name
        path.write_bytes(draw(size))
        print(path, path.stat().st_size)


if __name__ == "__main__":
    main()
