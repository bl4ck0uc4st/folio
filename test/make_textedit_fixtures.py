"""Fixtures for editing existing text: colors, backgrounds, embedded and standard fonts, Type0 fonts from
Chrome and LibreOffice, a Form XObject shared by two pages, rotated, spaced, kerned and outlined text,
and a scan with invisible OCR text.  Usage: python3 test/make_textedit_fixtures.py OUTDIR"""
import pathlib
import random
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFilter
from reportlab.lib.colors import Color
from reportlab.lib.pagesizes import letter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

out = pathlib.Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
W, H = letter
TTF = "/usr/share/fonts/truetype"


def photo(path, size=(600, 200), seed=3):
    random.seed(seed)
    im = Image.new("RGB", size)
    d = ImageDraw.Draw(im)
    for x in range(size[0]):
        d.line([(x, 0), (x, size[1])], fill=(40 + x * 120 // size[0], 90, 160 - x * 100 // size[0]))
    for _ in range(80):
        x, y, r = random.randrange(size[0]), random.randrange(size[1]), random.randrange(8, 40)
        d.ellipse([x - r, y - r, x + r, y + r], fill=tuple(random.randrange(30, 220) for _ in range(3)))
    im.filter(ImageFilter.GaussianBlur(3)).save(path, quality=90)


# 1. Standard (not embedded) fonts on colored, gradient and photo backgrounds; mixed styles; spacing; kerning;
#    outlined and rotated text.
tmp = pathlib.Path(tempfile.mkdtemp())
photo(tmp / "photo.jpg")
c = canvas.Canvas(str(out / "std.pdf"), pagesize=letter)
c.setFillColorRGB(0.11, 0.2, 0.45)
c.rect(50, 700, 512, 50, stroke=0, fill=1)
c.setFillColorRGB(1, 1, 1)
c.setFont("Helvetica-Bold", 22)
c.drawString(66, 718, "Quarterly report 2024")
c.saveState()
p = c.beginPath()
p.rect(50, 620, 512, 60)
c.clipPath(p, stroke=0)
c.linearGradient(50, 620, 562, 680, (Color(1, 0.85, 0.6), Color(0.55, 0.8, 1)), extend=True)
c.restoreState()
c.setFillColorRGB(0.55, 0.08, 0.1)
c.setFont("Times-Italic", 24)
c.drawString(66, 640, "Gradient heading text")
c.drawImage(str(tmp / "photo.jpg"), 50, 500, 512, 100)
c.setFillColorRGB(1, 0.92, 0.2)
c.setFont("Helvetica-Bold", 20)
c.drawString(66, 540, "Photo caption here")
t = c.beginText(66, 460)
t.setFont("Helvetica", 14)
t.setFillColorRGB(0, 0, 0)
t.textOut("Total due: ")
t.setFont("Helvetica-Bold", 14)
t.setFillColorRGB(0.8, 0.1, 0.1)
t.textOut("$1,234.56")
t.setFont("Helvetica", 14)
t.setFillColorRGB(0, 0, 0)
t.textOut(" by Friday")
c.drawText(t)
t = c.beginText(66, 420)
t.setFont("Courier", 13)
t.setCharSpace(2)
t.setFillColorRGB(0.1, 0.45, 0.2)
t.textOut("Spaced letters line")
c.drawText(t)
f1 = c._doc.getInternalFontName("Helvetica")
c._code.append(f"BT {f1} 16 Tf 0.2 0.2 0.6 rg 66 380 Td [(W) 120 (ave) -40 (form) 80 ( kerning)] TJ ET")
t = c.beginText(66, 330)
t.setFont("Helvetica-Bold", 28)
t.setTextRenderMode(2)
t.setFillColorRGB(1, 0.8, 0.2)
c.setStrokeColorRGB(0.5, 0.1, 0.4)
c.setLineWidth(1.2)
t.textOut("Outlined title")
c.drawText(t)
c.saveState()
c.translate(380, 160)
c.rotate(30)
c.setFillColorRGB(0.1, 0.4, 0.6)
c.setFont("Helvetica", 18)
c.drawString(0, 0, "Rotated label")
c.restoreState()
c.showPage()
c.save()

# 2. Embedded TrueType subsets (reportlab) in several families and styles.
for name, file in [("DejaVuSans", "dejavu/DejaVuSans.ttf"), ("DejaVuSerif-Bold", "dejavu/DejaVuSerif-Bold.ttf"),
                   ("LiberationSerif-Italic", "liberation/LiberationSerif-Italic.ttf"), ("Carlito", "crosextra/Carlito-Regular.ttf")]:
    path = pathlib.Path(TTF) / file
    if not path.exists():
        family = {"Carlito": "Carlito", "DejaVuSans": "DejaVu Sans",
                  "DejaVuSerif-Bold": "DejaVu Serif:style=Bold",
                  "LiberationSerif-Italic": "Liberation Serif:style=Italic"}[name]
        match = subprocess.check_output(["fc-match", "-f", "%{family}|%{file}", family], text=True)
        actual, _, filename = match.partition("|")
        if family.split(":")[0] not in actual.split(","):
            sys.exit(f"Install {family} to create the text editing fixtures")
        path = pathlib.Path(filename)
    pdfmetrics.registerFont(TTFont(name, str(path)))
c = canvas.Canvas(str(out / "ttf.pdf"), pagesize=letter)
c.setFillColorRGB(0.93, 0.97, 0.93)
c.rect(40, 560, 532, 200, stroke=0, fill=1)
rows = [("DejaVuSans", 16, (0.1, 0.1, 0.1), "Embedded sans line with words"),
        ("DejaVuSerif-Bold", 18, (0.6, 0.15, 0.1), "Bold serif heading Brown"),
        ("LiberationSerif-Italic", 15, (0.15, 0.3, 0.6), "Italic serif sentence here"),
        ("Carlito", 15, (0.3, 0.3, 0.3), "Carlito body text sample")]
for k, (font, size, col, text) in enumerate(rows):
    c.setFont(font, size)
    c.setFillColorRGB(*col)
    c.drawString(60, 720 - k * 40, text)
c.showPage()
c.save()

# 3. Form XObject (a letterhead) used on two pages.
c = canvas.Canvas(str(out / "xobj.pdf"), pagesize=letter)
c.beginForm("head")
c.setFillColorRGB(0.85, 0.92, 1)
c.rect(40, 720, 532, 40, stroke=0, fill=1)
c.setFillColorRGB(0.1, 0.25, 0.55)
c.setFont("Helvetica-Bold", 18)
c.drawString(56, 734, "Acme Shared Letterhead")
c.endForm()
for n in (1, 2):
    c.doForm("head")
    c.setFont("Helvetica", 12)
    c.drawString(56, 680, f"Body text on page {n}")
    c.showPage()
c.save()

# 4. A scan with invisible OCR text over it.
im = Image.new("L", (1275, 1650), 250)
d = ImageDraw.Draw(im)
for k in range(12):
    d.rectangle([150, 200 + k * 60, 150 + 700 + (k % 3) * 100, 230 + k * 60], fill=60)
im.save(tmp / "scan.jpg", quality=80)
c = canvas.Canvas(str(out / "ocr.pdf"), pagesize=letter)
c.drawImage(str(tmp / "scan.jpg"), 0, 0, W, H)
t = c.beginText(72, H - 104)
t.setTextRenderMode(3)
t.setFont("Helvetica", 14)
t.textOut("Scanned invoice number 4471")
c.drawText(t)
c.showPage()
c.save()

# 5. Chrome "Save as PDF": Type0 / Identity-H fonts, CSS colors and gradients, letter-spacing, a bold word.
html = """<html><head><style>
@page { size: letter; margin: 0 }
body { margin: 0; font-family: 'DejaVu Sans', sans-serif; }
.band { margin: 60px 50px 0; padding: 18px 20px; background: linear-gradient(90deg, #1f4e79, #7fb3e6); color: #fff8e1;
        font: 700 26px 'Liberation Serif', serif; }
p { margin: 26px 70px; font-size: 17px; color: #444; }
.sp { letter-spacing: 3px; color: #b03a2e; }
</style></head><body>
<div class="band">Chrome banner heading</div>
<p>Plain paragraph with a <b>bold word</b> inside it.</p>
<p class="sp">Letter spaced line</p>
</body></html>"""
(tmp / "page.html").write_text(html)
from playwright.sync_api import sync_playwright  # noqa: E402

with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg = b.new_page()
    pg.goto((tmp / "page.html").as_uri())
    pg.pdf(path=str(out / "chrome.pdf"), width="8.5in", height="11in", print_background=True)
    b.close()

# 6. LibreOffice export of a Word document (colored runs, bold and italic, shading).
from docx import Document  # noqa: E402
from docx.enum.text import WD_COLOR_INDEX  # noqa: E402
from docx.shared import Pt, RGBColor  # noqa: E402

doc = Document()
para = doc.add_paragraph()
r = para.add_run("Office export heading")
r.bold = True
r.font.size = Pt(20)
r.font.color.rgb = RGBColor(0x2E, 0x75, 0xB6)
para = doc.add_paragraph()
para.add_run("Meeting on ").font.size = Pt(13)
r = para.add_run("Tuesday")
r.italic = True
r.font.size = Pt(13)
r.font.color.rgb = RGBColor(0xC0, 0x39, 0x2B)
para.add_run(" at noon").font.size = Pt(13)
r = doc.add_paragraph().add_run("Highlighted note text")
r.font.highlight_color = WD_COLOR_INDEX.YELLOW
r.font.size = Pt(13)
doc.save(tmp / "office.docx")
subprocess.run(["soffice", "-env:UserInstallation=file://" + str(tmp / "lo"), "--headless", "--convert-to", "pdf",
                "--outdir", str(tmp), str(tmp / "office.docx")], check=True, capture_output=True, timeout=180)
(out / "office.pdf").write_bytes((tmp / "office.pdf").read_bytes())
print("fixtures in", out)
