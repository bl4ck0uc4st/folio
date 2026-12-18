"""Synthetic phone photos of paper documents, with the true page corners saved alongside."""
import json
import pathlib
import random
import subprocess
import sys
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = pathlib.Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
def dejavu(style):
    match = subprocess.check_output(["fc-match", "-f", "%{family}|%{file}",
                                     f"DejaVu Sans:style={style}"], text=True)
    family, _, file = match.partition("|")
    if "DejaVu Sans" not in family.split(","):
        sys.exit("Install DejaVu Sans to create scanner fixtures")
    return file


FONT = dejavu("Book")
BOLD = dejavu("Bold")


def document(label, w=1275, h=1650):
    im = Image.new("RGB", (w, h), (250, 249, 245))
    d = ImageDraw.Draw(im)
    d.text((110, 110), f"INVOICE {label}", font=ImageFont.truetype(BOLD, 64), fill=(20, 20, 30))
    f = ImageFont.truetype(FONT, 30)
    y = 230
    rnd = random.Random(label)
    for i in range(24):
        words = " ".join(rnd.choice(["lorem", "ipsum", "dolor", "amet", "total", "paid", "item", "service", "tax"]) for _ in range(rnd.randint(4, 9)))
        d.text((110, y), words, font=f, fill=(35, 35, 45))
        y += 52
    d.rectangle([110, y + 20, w - 110, y + 24], fill=(30, 60, 160))
    d.text((w - 420, y + 50), "TOTAL $1,234.56", font=ImageFont.truetype(BOLD, 36), fill=(160, 30, 30))
    return im


def coeffs(src, dst):
    """Perspective coefficients mapping output points (dst) back to input points (src) for PIL."""
    A, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    return np.linalg.solve(np.array(A, float), np.array(b, float)).tolist()


def photo(doc, corners, size, bg, name, shadow=True, noise=6):
    W, H = size
    rng = np.random.default_rng(zlib.crc32(name.encode("utf-8")))
    base = np.zeros((H, W, 3), float)
    base[:] = bg
    # wood-ish texture
    base += (rng.normal(0, 1, (H, 1, 1)) * 10) + rng.normal(0, 3, (H, W, 1))
    bgimg = Image.fromarray(np.clip(base, 0, 255).astype("uint8"))
    dw, dh = doc.size
    warped = doc.transform((W, H), Image.PERSPECTIVE, coeffs([(0, 0), (dw, 0), (dw, dh), (0, dh)], corners), Image.BICUBIC, fillcolor=(0, 0, 0))
    mask = Image.new("L", (dw, dh), 255).transform((W, H), Image.PERSPECTIVE, coeffs([(0, 0), (dw, 0), (dw, dh), (0, dh)], corners), Image.BICUBIC, fillcolor=0)
    out = Image.composite(warped, bgimg, mask)
    arr = np.asarray(out).astype(float)
    if shadow:  # soft light falloff from one corner, like a phone held over the page
        yy, xx = np.mgrid[0:H, 0:W]
        g = 1 - 0.28 * ((xx / W) * 0.6 + (yy / H) * 0.4)
        arr *= g[..., None]
    arr += rng.normal(0, noise, arr.shape)
    img = Image.fromarray(np.clip(arr, 0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.8))
    img.save(OUT / f"{name}.jpg", quality=88)
    json.dump({"corners": [[x / W, y / H] for x, y in corners]}, open(OUT / f"{name}.json", "w"))


def view(cx, cy, w, angle, tilt, aspect=1.294):
    """Corners of a portrait page seen by a phone: rotated, with the far edge a little narrower."""
    import math
    h = w * aspect
    pts = [(-w / 2 * (1 - tilt), -h / 2), (w / 2 * (1 - tilt), -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    a = math.radians(angle)
    return [(cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)) for x, y in pts]


doc1, doc2 = document("A-100"), document("B-200")
photo(doc1, view(800, 620, 780, 4, 0.05), (1600, 1300), (92, 64, 44), "scan_wood")
photo(doc2, view(720, 660, 820, -3, 0.07), (1440, 1320), (60, 64, 72), "scan_gray")
photo(doc1, view(800, 640, 760, 2, 0.04), (1600, 1300), (175, 172, 168), "scan_light", noise=4)
photo(doc2, view(1100, 1600, 1700, -6, 0.08), (2200, 3000), (40, 42, 46), "scan_big")
print("photos in", OUT)
