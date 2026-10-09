"""Subset Carlito (Calibri-compatible) and Caladea (Cambria-compatible) to the WinAnsi
character set and write their metrics, so the toolkit can embed them in PDFs it creates.
Both fonts are under the SIL Open Font License."""
import base64
import io
import json
import pathlib
import zlib

from fontTools import subset
from fontTools.ttLib import TTFont

SRC = pathlib.Path("/usr/share/fonts/truetype/crosextra")
OUT = pathlib.Path(__file__).resolve().parent.parent / "build" / "fonts.json"

# WinAnsi (cp1252) codes 32..255 -> unicode
CODES = {}
for code in range(32, 256):
    try:
        ch = bytes([code]).decode("cp1252")
    except UnicodeDecodeError:
        continue
    CODES[code] = ord(ch)
UNICODES = sorted(set(CODES.values()) | {0x00A0})

FAMILIES = {
    "carlito": {"regular": "Carlito-Regular.ttf", "bold": "Carlito-Bold.ttf", "italic": "Carlito-Italic.ttf", "bolditalic": "Carlito-BoldItalic.ttf"},
    "caladea": {"regular": "Caladea-Regular.ttf", "bold": "Caladea-Bold.ttf", "italic": "Caladea-Italic.ttf", "bolditalic": "Caladea-BoldItalic.ttf"},
}


def subset_font(path):
    font = TTFont(path)
    opts = subset.Options()
    opts.hinting = False
    opts.layout_features = []
    opts.name_IDs = [0, 1, 2, 3, 4, 5, 6]
    opts.notdef_outline = True
    opts.recalc_bounds = True
    opts.drop_tables += ["DSIG", "GSUB", "GPOS", "GDEF", "kern", "hdmx", "VDMX", "LTSH", "gasp"]
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=UNICODES)
    sub.subset(font)
    buf = io.BytesIO()
    font.save(buf)
    data = buf.getvalue()
    return TTFont(io.BytesIO(data)), data


result = {}
total = 0
for fam, styles in FAMILIES.items():
    result[fam] = {}
    for style, file in styles.items():
        font, data = subset_font(SRC / file)
        upm = font["head"].unitsPerEm
        k = 1000 / upm
        cmap = font.getBestCmap()
        hmtx = font["hmtx"].metrics
        widths = []
        for code in range(32, 256):
            u = CODES.get(code)
            g = cmap.get(u) if u is not None else None
            widths.append(round(hmtx[g][0] * k) if g else 0)
        os2 = font["OS/2"]
        hhea = font["hhea"]
        head = font["head"]
        post = font["post"]
        name = font["name"].getDebugName(6) or f"{fam}-{style}"
        flags = 32  # nonsymbolic
        if fam == "caladea":
            flags |= 2  # serif
        if "italic" in style:
            flags |= 64
        meta = {
            "psName": name.replace(" ", ""),
            "widths": widths,
            "ascent": round(hhea.ascent * k),
            "descent": round(hhea.descent * k),
            "lineGap": round(hhea.lineGap * k),
            "winAscent": round(os2.usWinAscent * k),
            "winDescent": round(os2.usWinDescent * k),
            "capHeight": round(getattr(os2, "sCapHeight", hhea.ascent) * k),
            "xHeight": round(getattr(os2, "sxHeight", 500) * k),
            "bbox": [round(head.xMin * k), round(head.yMin * k), round(head.xMax * k), round(head.yMax * k)],
            "italicAngle": float(post.italicAngle),
            "flags": flags,
            "stemV": 120 if "bold" in style else 80,
            "ttf": base64.b64encode(zlib.compress(data, 9)).decode("ascii"),
            "ttfLength": len(data),
        }
        result[fam][style] = meta
        total += len(meta["ttf"])
        print(f"{fam:8} {style:10} {len(data):>7,} bytes ttf  {len(meta['ttf']):>7,} b64  ascent {meta['ascent']} descent {meta['descent']} gap {meta['lineGap']}")

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps(result, separators=(",", ":")))
print(f"total embedded font payload {total / 1024:.0f} KB -> {OUT}")
