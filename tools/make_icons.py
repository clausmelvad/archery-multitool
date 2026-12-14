"""Draw the Archery Multitool app icons (PNG) with Pillow.

Design: a red pocket multitool with an arrow folding out like a blade,
and a small target on the body.

Run from the repo root:  python3 tools/make_icons.py
Writes icon-192.png, icon-512.png, icon-maskable-512.png and apple-touch-icon.png.
"""
from PIL import Image, ImageDraw

BG = (20, 24, 29)
BODY = (217, 58, 47)
BODY_EDGE = (176, 40, 33)
RIVET = (243, 217, 214)
SHAFT_DARK = (11, 13, 16)
SHAFT = (238, 242, 245)
FLETCH = (242, 194, 48)
GOLD = (255, 225, 74)
RED = (229, 53, 44)
SS = 4  # supersampling factor for smooth edges


def draw_icon(size, scale=0.95):
    S = size * SS
    u = S / 120 * scale  # design units: the sketch was drawn on a 120 grid
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    ox, oy = S / 2, S / 2

    def P(x, y):
        return (ox + x * u, oy + y * u)

    def circle(x, y, r, fill):
        cx, cy = P(x, y)
        d.ellipse([cx - r * u, cy - r * u, cx + r * u, cy + r * u], fill=fill)

    def line(a, b, w, fill):
        d.line([P(*a), P(*b)], fill=fill, width=round(w * u))
        for x, y in (a, b):  # round caps
            circle(x, y, w / 2, fill)

    # arrow blade folding out of the tool
    line((-30, 0), (26, -44), 7, SHAFT_DARK)
    line((-30, 0), (26, -44), 3.5, SHAFT)
    d.polygon([P(36, -52), P(16, -46.5), P(29.5, -32)], fill=SHAFT_DARK)
    d.polygon([P(34, -50), P(18, -46), P(28, -34)], fill=SHAFT)
    # fletching: two swept-back vanes on the shaft, just above the body
    vx, vy = 56 / 71.22, -44 / 71.22  # shaft direction
    nx, ny = -vy, vx  # perpendicular
    def along(t):
        return (-30 + vx * t, vy * t)
    for side in (-1, 1):
        ax, ay = along(24)
        bx, by = along(40)
        poly = [(ax, ay), (bx, by),
                (bx + side * 8 * nx - 6 * vx, by + side * 8 * ny - 6 * vy),
                (ax + side * 8 * nx - 9 * vx, ay + side * 8 * ny - 9 * vy)]
        d.polygon([P(*q) for q in poly], fill=FLETCH)
    line((-30, 0), (26, -44), 3.5, SHAFT)  # shaft on top of the vanes

    # tool body
    x0, y0 = P(-42, -13)
    x1, y1 = P(44, 13)
    d.rounded_rectangle([x0, y0, x1, y1], radius=13 * u, fill=BODY_EDGE)
    x0, y0 = P(-41, -12)
    x1, y1 = P(43, 11)
    d.rounded_rectangle([x0, y0, x1, y1], radius=12 * u, fill=BODY)
    # pivot rivets
    circle(-30, 0, 4.5, RIVET)
    circle(-30, 0, 1.8, BODY_EDGE)
    circle(32, 0, 3, RIVET)
    # small target emblem on the body
    circle(10, 0, 9, (255, 255, 255))
    circle(10, 0, 6.6, RED)
    circle(10, 0, 3.6, GOLD)

    layer = layer.rotate(30, resample=Image.BICUBIC, center=(ox, oy))
    # centre the drawing on the canvas
    l, t, r, b = layer.getbbox()
    dx, dy = round(S / 2 - (l + r) / 2), round(S / 2 - (t + b) / 2)
    im = Image.new("RGBA", (S, S), BG + (255,))
    im.alpha_composite(layer, (dx, dy))
    return im.convert("RGB").resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    draw_icon(192).save("icon-192.png")
    draw_icon(512).save("icon-512.png")
    draw_icon(180).save("apple-touch-icon.png")
    draw_icon(512, scale=0.74).save("icon-maskable-512.png")  # extra margin for round/squircle masks
    print("Icons written.")
