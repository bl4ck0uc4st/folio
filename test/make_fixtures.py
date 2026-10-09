"""Create sample PDFs and images that exercise the tricky cases."""
import io
import pathlib
import random
import sys

from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4, letter
from reportlab.pdfgen import canvas

out = pathlib.Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)


def text_pdf(path, labels, size=letter):
    c = canvas.Canvas(str(path), pagesize=size)
    w, h = size
    for label in labels:
        c.setFont("Helvetica-Bold", 96)
        c.drawCentredString(w / 2, h / 2, label)
        c.setFont("Helvetica", 14)
        c.drawString(40, h - 50, f"TOPMARK {label}")
        c.showPage()
    c.save()


text_pdf(out / "a.pdf", ["A1", "A2", "A3"])
text_pdf(out / "b.pdf", ["B1", "B2"], size=A4)
# Give b.pdf's second page a /Rotate 90 so we can check rotation handling.
r = PdfReader(out / "b.pdf")
w = PdfWriter()
for i, p in enumerate(r.pages):
    if i == 1:
        p.rotate(90)
    w.add_page(p)
with open(out / "b.pdf", "wb") as f:
    w.write(f)

# Locked (owner password only, opens without a password) and password-protected copies.
for name, user_pw in [("locked.pdf", ""), ("secret.pdf", "secret")]:
    r = PdfReader(out / "a.pdf")
    w = PdfWriter()
    for p in r.pages:
        w.add_page(p)
    w.encrypt(user_password=user_pw, owner_password="owner-pass", algorithm="AES-128")
    with open(out / name, "wb") as f:
        w.write(f)


def photo(path, orientation=None, size=(400, 300), fmt="JPEG"):
    """Raw pixels: red block in the top-left quadrant, blue block bottom-right, grey elsewhere."""
    im = Image.new("RGB", size, (200, 200, 200))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, size[0] // 2, size[1] // 2], fill=(220, 30, 30))
    d.rectangle([size[0] // 2, size[1] // 2, size[0], size[1]], fill=(30, 60, 220))
    kw = {}
    if orientation:
        ex = Image.Exif()
        ex[0x0112] = orientation
        ex[0x8825] = {2: (51.0, 3.0, 0.0)}  # pretend GPS info, should be stripped
        kw["exif"] = ex.tobytes()
    im.save(path, fmt, quality=92, **kw)


photo(out / "photo1.jpg")
photo(out / "photo3.jpg", 3)
photo(out / "photo6.jpg", 6)
photo(out / "photo8.jpg", 8)
photo(out / "photo2.jpg", 2)  # mirrored, goes through the browser re-encode path

png = Image.new("RGBA", (500, 300), (0, 0, 0, 0))
ImageDraw.Draw(png).ellipse([50, 50, 450, 250], fill=(20, 160, 90, 255))
png.save(out / "shot.png")
Image.new("RGB", (320, 480), (240, 180, 20)).save(out / "pic.webp", "WEBP")

# A "scan": 3 pages, each a big noisy JPEG with real text on top.
random.seed(1)
c = canvas.Canvas(str(out / "scan.pdf"), pagesize=letter)
for n in range(3):
    im = Image.effect_noise((2550, 3300), 60).convert("RGB")
    d = ImageDraw.Draw(im)
    d.rectangle([200, 300, 2350, 900], fill=(255, 255, 255))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=92)
    path = out / f"_scan{n}.jpg"
    path.write_bytes(buf.getvalue())
    c.drawImage(str(path), 0, 0, *letter)
    c.setFont("Helvetica", 24)
    c.drawString(72, 700, f"SCANTEXT page {n + 1}")
    c.showPage()
c.save()

# A page whose content stream leaves the graphics state transformed (no closing Q).
objs = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    None,
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
]
stream = b"q 0.5 0 0 0.5 300 300 cm BT /F1 40 Tf 20 20 Td (SKEWED) Tj ET"
objs[3] = b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"
pdf = bytearray(b"%PDF-1.4\n")
offsets = []
for i, o in enumerate(objs, 1):
    offsets.append(len(pdf))
    pdf += b"%d 0 obj\n" % i + o + b"\nendobj\n"
xref = len(pdf)
pdf += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
for off in offsets:
    pdf += b"%010d 00000 n \n" % off
pdf += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
(out / "unbalanced.pdf").write_bytes(pdf)

(out / "notes.docx").write_bytes(b"PK\x03\x04 not really a word file")
print("fixtures in", out)
for p in sorted(out.iterdir()):
    print(f"  {p.name:18} {p.stat().st_size:>9,}")
