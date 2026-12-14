"""Draw the Archery Multitool app icons (PNG) with Pillow.

Run from the repo root:  python3 tools/make_icons.py
Writes icon-192.png, icon-512.png, icon-maskable-512.png and apple-touch-icon.png.
"""
import math
from PIL import Image, ImageDraw

BG = (20, 24, 29)
RINGS = [(255, 255, 255), (31, 31, 31), (38, 163, 221), (229, 54, 44), (255, 225, 74)]
SHAFT_DARK = (20, 20, 20)
SHAFT = (242, 242, 242)
FLETCH = (242, 194, 48)
SS = 4  # supersampling factor for smooth edges


def draw_icon(size, pad=0.0):
    S = size * SS
    im = Image.new("RGB", (S, S), BG)
    d = ImageDraw.Draw(im)
    cx = cy = S / 2
    R = S * (0.40 - pad)

    for i, col in enumerate(RINGS):
        r = R * (1 - i / 5)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
    r = R / 10
    w = max(1, round(S * 0.006))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(26, 26, 26), width=w)

    # arrow stuck near the centre, pointing in from the upper right
    tip = (cx + R * 0.05, cy - R * 0.05)
    ang = math.radians(-40)
    L = R * 1.25
    end = (tip[0] + L * math.cos(ang), tip[1] + L * math.sin(ang))
    d.line([tip, end], fill=SHAFT_DARK, width=round(S * 0.035))
    d.line([tip, end], fill=SHAFT, width=round(S * 0.018))

    # fletching (two yellow vanes)
    base = (end[0] - S * 0.03 * math.cos(ang), end[1] - S * 0.03 * math.sin(ang))
    for sgn in (-1, 1):
        vane = (
            end[0] + sgn * S * 0.06 * math.sin(ang) + S * 0.02 * math.cos(ang),
            end[1] - sgn * S * 0.06 * math.cos(ang) + S * 0.02 * math.sin(ang),
        )
        d.line([base, vane], fill=FLETCH, width=round(S * 0.03))
        rr = S * 0.015
        d.ellipse([vane[0] - rr, vane[1] - rr, vane[0] + rr, vane[1] + rr], fill=FLETCH)

    return im.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    draw_icon(192).save("icon-192.png")
    draw_icon(512).save("icon-512.png")
    draw_icon(180).save("apple-touch-icon.png")
    draw_icon(512, pad=0.08).save("icon-maskable-512.png")
    print("Icons written.")
