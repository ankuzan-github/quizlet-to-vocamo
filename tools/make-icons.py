"""Draws the extension icons (a white arrow on a green rounded square) without dependencies.

Run: python3 tools/make-icons.py
"""
import os
import struct
import zlib

BG = (47, 107, 79)
FG = (255, 255, 255)


def coverage(x, y, size):
    """Return (bg_alpha, fg) for pixel centre in unit coordinates."""
    u, v = (x + 0.5) / size, (y + 0.5) / size
    r = 0.22
    # rounded square
    dx = max(abs(u - 0.5) - (0.5 - r), 0)
    dy = max(abs(v - 0.5) - (0.5 - r), 0)
    inside = dx * dx + dy * dy <= r * r
    if not inside:
        return 0, False
    # arrow: shaft + head
    shaft = 0.22 <= u <= 0.58 and abs(v - 0.5) <= 0.08
    head = 0.50 <= u <= 0.80 and abs(v - 0.5) <= (0.80 - u) * 0.95
    return 255, shaft or head


def png(size):
    rows = []
    ss = 4  # supersampling
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            a_sum = 0
            fg_sum = 0
            for sy in range(ss):
                for sx in range(ss):
                    a, fg = coverage(x * ss + sx, y * ss + sy, size * ss)
                    a_sum += a
                    fg_sum += 1 if (a and fg) else 0
            n = ss * ss
            t = fg_sum / n
            col = [round(BG[i] * (1 - t) + FG[i] * t) for i in range(3)]
            row += bytes(col + [round(a_sum / n)])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, "..", "icons")
os.makedirs(out, exist_ok=True)
for s in (16, 48, 128):
    with open(os.path.join(out, f"{s}.png"), "wb") as f:
        f.write(png(s))
