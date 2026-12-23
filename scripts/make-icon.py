"""Draws assets/icon.png (256x256): a journal page with a clock, without image libraries."""
import math, struct, zlib, pathlib

S = 256
BG = (24, 32, 48)
PAGE = (240, 236, 226)
LINE = (120, 132, 150)
ACCENT = (255, 140, 66)

def inside_rounded(x, y, x0, y0, x1, y1, r):
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r and x0 <= x <= x1 and y0 <= y <= y1

def pixel(x, y):
    if not inside_rounded(x, y, 0, 0, S - 1, S - 1, 48):
        return (0, 0, 0, 0)
    # Clock in the lower right, drawn over the page.
    cx, cy, r = 178, 178, 50
    d = math.hypot(x - cx, y - cy)
    if d <= r:
        if d >= r - 8:
            return ACCENT + (255,)
        # Hands: one up, one to the right.
        if abs(x - cx) <= 4 and cy - 32 <= y <= cy:
            return ACCENT + (255,)
        if abs(y - cy) <= 4 and cx <= x <= cx + 24:
            return ACCENT + (255,)
        return BG + (255,)
    if d <= r + 6:
        return BG + (255,)
    if inside_rounded(x, y, 52, 36, 204, 220, 14):
        for ly in (76, 108, 140):
            if ly <= y <= ly + 8 and 76 <= x <= 180:
                return LINE + (255,)
        return PAGE + (255,)
    return BG + (255,)

raw = b"".join(b"\x00" + b"".join(bytes(pixel(x, y)) for x in range(S)) for y in range(S))

def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", S, S, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
out = pathlib.Path(__file__).resolve().parent.parent / "assets" / "icon.png"
out.write_bytes(png)
print(out, len(png), "bytes")
