"""Compress PDF: run it through the page like a person would, then check sizes, validity and looks.
Usage: python3 test/test_compress.py OUTDIR   (makes its own sample files)"""
import io
import pathlib
import subprocess
import sys
import zipfile

import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "Folio.html").as_uri()
OUT = pathlib.Path(sys.argv[1])
FX = OUT / "fx"
SHOTS = OUT / "shots"
for d in (OUT, FX, SHOTS):
    d.mkdir(parents=True, exist_ok=True)
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


rng = np.random.default_rng(3)


def photo(w, h, seed=0):
    """Photo-like pixels: smooth colour fields, shapes and sensor noise (so it doesn't compress losslessly)."""
    yy, xx = np.mgrid[0:h, 0:w] / max(w, h)
    a = np.stack([128 + 90 * np.sin(xx * (5 + seed) + yy * 3), 120 + 80 * np.cos(yy * 6 - xx * 2 + seed), 110 + 70 * np.sin((xx + yy) * 4 + seed)], -1)
    im = Image.fromarray(np.clip(a + rng.normal(0, 6, a.shape), 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for k in range(12):
        x, y, r = (k * 97 + seed * 31) % w, (k * 61 + seed * 17) % h, max(w, h) // 12
        d.ellipse([x - r, y - r, x + r, y + r], fill=((k * 50) % 255, (k * 90) % 255, (k * 30) % 255))
    return im


def text_lines(c, label, n=12, y=740):
    c.setFont("Helvetica", 11)
    for i in range(n):
        c.drawString(60, y - i * 14, f"{label} line {i + 1}: the quick brown fox jumps over the lazy dog.")


# 1. Like a Word export: big photos stored losslessly (Flate), drawn 6 inches wide.
c = canvas.Canvas(str(FX / "word.pdf"), pagesize=letter)
for k in range(2):
    text_lines(c, "WORDTEXT")
    c.drawImage(ImageReader(photo(1800, 1200, k)), 90, 120, 432, 288)
    c.showPage()
c.save()

# 2. A phone scan: a big JPEG filling the page.
scan = photo(1700, 2200, 5)
ImageDraw.Draw(scan).rectangle([150, 200, 1550, 600], fill=(250, 250, 250))
buf = io.BytesIO()
scan.save(buf, "JPEG", quality=93)
c = canvas.Canvas(str(FX / "scan.pdf"), pagesize=letter)
c.drawImage(ImageReader(io.BytesIO(buf.getvalue())), 0, 0, 612, 792)
c.setFont("Helvetica", 20)
c.drawString(80, 700, "SCANTEXT on top")
c.save()

# 3. A photo with transparency (soft mask) on a coloured page.
ph = np.asarray(photo(1500, 1000, 2))
yy, xx = np.mgrid[0:1000, 0:1500]
alpha = (np.clip(1.5 - np.hypot((xx - 750) / 750, (yy - 500) / 500) * 1.3, 0, 1) * 255).astype(np.uint8)
Image.fromarray(np.dstack([ph, alpha]), "RGBA").save(FX / "_alpha.png")
c = canvas.Canvas(str(FX / "alpha.pdf"), pagesize=letter)
c.setFillColorRGB(0.1, 0.4, 0.4)
c.rect(0, 0, 612, 792, fill=1)
c.drawImage(str(FX / "_alpha.png"), 81, 300, 450, 300, mask="auto")
c.save()

# 4. Merged copies that repeat the same picture (like several exported letters joined together).
photo(1200, 800, 7).save(FX / "_logo.jpg", quality=90)
c = canvas.Canvas(str(FX / "merged.pdf"), pagesize=letter)
for k in range(4):
    text_lines(c, f"LETTER {k + 1}")
    c.drawImage(str(FX / "_logo.jpg"), 72, 300, 300, 200)
    c.showPage()
c.save()
# reportlab already shares a repeated picture; write each page's copy separately so the file really repeats it
src = PdfReader(FX / "merged.pdf")
pdf = PdfWriter()
for pg in src.pages:
    pdf.reset_translation(src)
    pdf.add_page(pg)
pdf.write(FX / "merged.pdf.tmp")
(FX / "merged.pdf.tmp").replace(FX / "merged.pdf")

# 5. Text only, nothing compressed (some old tools write PDFs like this).
c = canvas.Canvas(str(FX / "rawtext.pdf"), pagesize=letter, pageCompression=0)
for k in range(6):
    for j in range(4):
        text_lines(c, f"RAWTEXT {k}.{j}", 12, 740 - j * 180)
    c.showPage()
c.save()

# 6. Small and already compact, with a link, a bookmark and a form field that must keep working.
c = canvas.Canvas(str(FX / "small.pdf"), pagesize=letter)
c.bookmarkPage("p1")
c.addOutlineEntry("First page", "p1", 0)
c.setFont("Helvetica", 14)
c.drawString(72, 740, "SMALLTEXT with a link")
c.linkURL("https://example.com/folio", (72, 700, 300, 720))
c.acroForm.textfield(name="fullname", x=72, y=600, width=300, height=24, value="Vraj")
c.save()
# The same features on a file that does shrink.
c = canvas.Canvas(str(FX / "form.pdf"), pagesize=letter)
c.bookmarkPage("p1")
c.addOutlineEntry("Photo page", "p1", 0)
c.drawImage(ImageReader(photo(1600, 1000, 9)), 72, 300, 468, 292)
c.setFont("Helvetica", 14)
c.drawString(72, 740, "FORMTEXT with a link")
c.linkURL("https://example.com/folio", (72, 700, 300, 720))
c.acroForm.textfield(name="fullname", x=72, y=200, width=300, height=24, value="Vraj")
c.save()

FILES = ["word.pdf", "scan.pdf", "alpha.pdf", "merged.pdf", "rawtext.pdf", "small.pdf", "form.pdf"]
size = {f: (FX / f).stat().st_size for f in FILES}


def qpdf_ok(path):
    r = subprocess.run(["qpdf", "--check", str(path)], capture_output=True, text=True)
    return r.returncode == 0 and "No syntax or stream encoding errors" in r.stdout


def text_of(path):
    return " ".join(subprocess.run(["pdftotext", str(path), "-"], capture_output=True, text=True).stdout.split())


def render(path, dpi=40):
    stem = OUT / f"r_{pathlib.Path(path).stem.replace(' ', '_')}"
    subprocess.run(["pdftoppm", "-r", str(dpi), "-f", "1", "-l", "1", "-png", "-singlefile", str(path), str(stem)], check=True)
    return np.asarray(Image.open(str(stem) + ".png").convert("RGB")).astype(float)


def looks_same(a, b):
    """Mean difference over the page, and the worst 24-pixel tile (catches a missing or black picture)."""
    ia, ib = render(a), render(b)
    if ia.shape != ib.shape:
        return False, "page size changed"
    d = np.abs(ia - ib).mean(axis=2)
    worst = max(d[y:y + 24, x:x + 24].mean() for y in range(0, d.shape[0], 24) for x in range(0, d.shape[1], 24))
    return d.mean() < 4 and worst < 20, f"mean {d.mean():.2f}, worst tile {worst:.1f}"


def images(path):
    rows = subprocess.run(["pdfimages", "-list", str(path)], capture_output=True, text=True).stdout.splitlines()[2:]
    return [r.split() for r in rows]


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(accept_downloads=True, viewport={"width": 1280, "height": 820})
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append((m.type, m.text)))
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
    page.goto(APP + "#/compress")
    page.wait_for_selector(".dropzone")

    def compress(level, files):
        with page.expect_download(timeout=300000) as d:
            page.click("#primary")
        path = OUT / f"{level}-{d.value.suggested_filename}"
        d.value.save_as(path)
        page.wait_for_selector("#busy", state="hidden", timeout=300000)
        return path

    page.set_input_files("#file-input", [str(FX / f) for f in FILES])
    page.locator(".row").nth(len(FILES) - 1).wait_for(timeout=60000)
    page.click('.seg button:has-text("Balanced")')
    zpath = compress("Balanced", FILES)
    z = zipfile.ZipFile(zpath)
    names = sorted(z.namelist())
    shrunk = sorted(f"{f[:-4]} (compressed).pdf" for f in FILES)
    check("balanced: every reducible file is included, even tiny savings", names == shrunk, names)
    out = OUT / "balanced"
    z.extractall(out)
    got = {f: out / f"{f[:-4]} (compressed).pdf" for f in FILES}
    after = {f: got[f].stat().st_size for f in got}
    print("sizes:", {f: f"{size[f]:,} -> {after[f]:,}" for f in got})

    check("word export with lossless photos shrinks at least 40%", after["word.pdf"] <= size["word.pdf"] * 0.6, after["word.pdf"])
    check("phone scan shrinks at least 40%", after["scan.pdf"] <= size["scan.pdf"] * 0.6, after["scan.pdf"])
    check("photo with transparency shrinks at least 40%", after["alpha.pdf"] <= size["alpha.pdf"] * 0.6, after["alpha.pdf"])
    check("uncompressed text shrinks at least 50%", after["rawtext.pdf"] <= size["rawtext.pdf"] * 0.5, after["rawtext.pdf"])
    for f, path in got.items():
        check(f"{f}: valid PDF (qpdf --check)", qpdf_ok(path))
        check(f"{f}: same page count", len(PdfReader(str(path)).pages) == len(PdfReader(str(FX / f)).pages))
        check(f"{f}: same text", text_of(path) == text_of(FX / f))
        ok, detail = looks_same(FX / f, path)
        check(f"{f}: looks the same", ok, detail)
    # Pictures were resized to about 150 ppi for how big they're drawn (6 in wide -> about 900 px).
    w = [int(r[3]) for r in images(got["word.pdf"])]
    check("word: photos resized for how big they are drawn", w and max(w) <= 1000 and min(w) >= 800, w)
    # The soft mask survives and matches its picture.
    al = images(got["alpha.pdf"])
    kinds = [r[2] for r in al]
    check("alpha: soft mask kept", kinds == ["image", "smask"], kinds)
    check("alpha: mask resized with its picture", len(al) == 2 and al[0][3:5] == al[1][3:5], [r[3:5] for r in al])
    # The repeated picture is stored once.
    ids = {r[10] for r in images(got["merged.pdf"])}
    check("merged: repeated picture stored once", len(ids) == 1, ids)
    # Links, bookmarks and form fields still work.
    r = PdfReader(str(got["form.pdf"]))
    check("form: bookmark kept", [o.title for o in r.outline] == ["Photo page"])
    check("form: field and value kept", (r.get_fields() or {}).get("fullname", {}).get("/V") == "Vraj")
    links = [a.get_object().get("/A", {}).get("/URI") for a in r.pages[0].get("/Annots", []) if a.get_object().get("/Subtype") == "/Link"]
    check("form: link kept", links == ["https://example.com/folio"], links)

    # The page shows before -> after, the saving and a Save button per file.
    rows = page.locator(".row")
    first = rows.nth(0).inner_text()
    check("row shows before -> after and % saved", "→" in first and "−" in first and "%" in first, first)
    check("a Save button for each smaller file", page.locator('.row button:has-text("Save")').count() == len(got))
    small_row = rows.nth(FILES.index("small.pdf"))
    check("small file: exact sizes shown", after['small.pdf'] < size['small.pdf'] and
          small_row.locator('.size').get_attribute('title') == f"{size['small.pdf']} → {after['small.pdf']} bytes")
    check("summary shows the total before -> after", "→" in page.inner_text(".bar .summary"))
    page.locator('.theme-choice[data-theme="light"]').click()
    page.screenshot(path=str(SHOTS / "compress-results.png"))
    page.locator('.theme-choice[data-theme="dark"]').click()
    page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / "compress-results-dark.png"))
    page.locator('.theme-choice[data-theme="light"]').click()
    # Save one file again from its row.
    with page.expect_download(timeout=30000) as d:
        rows.nth(0).locator('button:has-text("Save")').click()
    check("row Save button downloads that file", d.value.suggested_filename == "word (compressed).pdf", d.value.suggested_filename)

    # Strengths: Strong is smaller than Balanced, Light keeps more detail.
    for k in range(len(FILES) - 1, 0, -1):
        rows.nth(k).locator('[aria-label="Remove"]').click()
    page.wait_for_timeout(200)
    sizes = {"Balanced": after["word.pdf"]}
    for level in ("Light", "Strong"):
        page.click(f'.seg button:has-text("{level}")')
        sizes[level] = compress(level, ["word.pdf"]).stat().st_size
    check("strengths: Light > Balanced > Strong", sizes["Light"] > sizes["Balanced"] > sizes["Strong"], sizes)
    page.get_by_role("button", name="Lossless", exact=True).click()
    check("lossless never offers flattening", page.locator(".check input").count() == 0)
    lossless = compress("Lossless", ["word.pdf"])
    check("lossless: image resolutions unchanged", [r[3:5] for r in images(lossless)] == [r[3:5] for r in images(FX / "word.pdf")])
    check("lossless: same rendered pixels", np.array_equal(render(lossless), render(FX / "word.pdf")))
    page.click('.seg button:has-text("Balanced")')
    page.locator(".check input").check()
    eligible = compress("Optional", ["word.pdf"])
    check("flatten is a candidate only", eligible.stat().st_size <= sizes["Balanced"])

    # Already compressed output can't get much smaller: nothing is offered and the toast says what to try.
    page.click("text=Clear")
    page.set_input_files("#file-input", [str(got["word.pdf"])])
    page.locator(".row").first.wait_for()
    check("flattening resets on a new file", not page.locator(".check input").is_checked())
    page.click("#primary")
    page.wait_for_selector("#busy", state="hidden", timeout=120000)
    check("compressing twice offers nothing new", "No smaller" in page.inner_text(".rows") and page.locator(".toast").count() >= 1)
    page.click("text=Clear")

    noise = [l for l in logs if l[0] in ("error", "pageerror")]
    check("no console errors", not noise, noise[:5])
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
