"""Realistic Office documents (and their PDFs, made by LibreOffice) for testing the converters."""
import pathlib
import subprocess
import sys

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.dml.color import RGBColor as PRGB
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches as PIn, Pt as PPt
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

OUT = pathlib.Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
BLUE = RGBColor(0x1F, 0x3A, 0x93)

# ---------- A picture to put in documents ----------
logo = Image.new("RGB", (400, 240), (230, 238, 250))
d = ImageDraw.Draw(logo)
d.ellipse([30, 30, 210, 210], fill=(31, 58, 147))
d.rectangle([230, 60, 370, 180], fill=(214, 120, 40))
logo.save(OUT / "chart.png")


def bottom_border(par, color="1F3A93", size=8):
    ppr = par._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    b = OxmlElement("w:bottom")
    for k, v in {"w:val": "single", "w:sz": str(size), "w:space": "1", "w:color": color}.items():
        b.set(qn(k), v)
    bdr.append(b)
    ppr.append(bdr)


def page_field(par):
    run = par.add_run()
    for kind, text in (("begin", None), (None, " PAGE "), ("separate", None), (None, "1"), ("end", None)):
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
            run._r.append(el)
        elif text.strip() == "PAGE":
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
            run._r.append(el)
        else:
            el = OxmlElement("w:t")
            el.text = text
            run._r.append(el)


# ---------- Resume (Word) ----------
doc = Document()
sec = doc.sections[0]
sec.page_width, sec.page_height = Inches(8.5), Inches(11)
sec.left_margin = sec.right_margin = Inches(0.75)
sec.top_margin = sec.bottom_margin = Inches(0.7)
normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(11)
p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run("Jordan Avery")
r.bold = True
r.font.size = Pt(24)
r.font.color.rgb = BLUE
p = doc.add_paragraph("Edmonton, AB  •  (780) 555-0134  •  jordan.avery@example.com")
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
p.runs[0].font.size = Pt(10)
p.runs[0].font.color.rgb = RGBColor(0x55, 0x5B, 0x66)
text_width = Inches(7.0)


def heading(text):
    hp = doc.add_paragraph()
    hp.paragraph_format.space_before = Pt(12)
    hp.paragraph_format.space_after = Pt(4)
    hr = hp.add_run(text.upper())
    hr.bold = True
    hr.font.size = Pt(12)
    hr.font.color.rgb = BLUE
    bottom_border(hp)


def job(title, org, dates, bullets):
    jp = doc.add_paragraph()
    jp.paragraph_format.tab_stops.add_tab_stop(text_width, WD_TAB_ALIGNMENT.RIGHT)
    jp.paragraph_format.space_after = Pt(2)
    a = jp.add_run(title)
    a.bold = True
    jp.add_run(f", {org}")
    jp.add_run("\t" + dates).italic = True
    for b in bullets:
        bp = doc.add_paragraph(b, style="List Bullet")
        bp.paragraph_format.space_after = Pt(0)


heading("Summary")
doc.add_paragraph("Pharmacy assistant with two years of experience in prescription processing, third-party billing and compliance packaging. Known for accuracy under pressure and clear, friendly patient communication.")
heading("Experience")
job("Pharmacy Assistant", "Northgate Pharmacy", "Apr 2025 – Present", [
    "Processed 120+ prescriptions a day in Kroll with a 99.8% accuracy rate.",
    "Handled third-party billing for Alberta Blue Cross and other insurers.",
    "Prepared weekly blister packs for long-term care residents.",
])
job("Pharmacy Assistant", "Riverbend Drugs", "Mar 2024 – Mar 2025", [
    "Managed inventory counts and supplier returns every month.",
    "Answered patient calls and arranged refills with pharmacists.",
])
heading("Education")
job("BSc Information Technology", "Example University", "2019 – 2023", [])
heading("Skills")
table = doc.add_table(rows=3, cols=3)
table.style = "Table Grid"
table.alignment = WD_TABLE_ALIGNMENT.CENTER
cells = [["Area", "Tools", "Level"], ["Pharmacy software", "Kroll, Pharmaclik", "Advanced"], ["Office", "Word, Excel, Outlook", "Advanced"]]
for i, row in enumerate(cells):
    for j, v in enumerate(row):
        c = table.cell(i, j)
        c.text = v
        if i == 0:
            c.paragraphs[0].runs[0].bold = True
            tcPr = c._tc.get_or_add_tcPr()
            shd = OxmlElement("w:shd")
            shd.set(qn("w:val"), "clear")
            shd.set(qn("w:color"), "auto")
            shd.set(qn("w:fill"), "DCE3F2")
            tcPr.append(shd)
doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
heading("Projects")
for i in range(5):
    jp = doc.add_paragraph("Built a small inventory tracker that flags expiring stock and low counts, then rolled it out to two stores after a month-long trial with the pharmacy team. " * 2)
    jp.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    jp.paragraph_format.space_after = Pt(6)
doc.add_picture(str(OUT / "chart.png"), width=Inches(3))
doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
fp = sec.footer.paragraphs[0]
fp.text = "Jordan Avery – Resume – Page "
fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
page_field(fp)
doc.save(OUT / "resume.docx")

# ---------- Budget (Excel) ----------
wb = Workbook()
ws = wb.active
ws.title = "Budget"
thin = Side(style="thin", color="9AA4B2")
ws.merge_cells("A1:D1")
ws["A1"] = "Household budget, October 2026"
ws["A1"].font = Font(bold=True, size=14, color="1F3A93")
ws.append([])
ws.append(["Category", "Planned", "Actual", "Difference"])
for c in ws[3]:
    c.font = Font(bold=True, color="FFFFFF")
    c.fill = PatternFill("solid", fgColor="1F3A93")
    c.border = Border(top=thin, bottom=thin, left=thin, right=thin)
rows = [("Rent", 1200, 1200), ("Groceries", 450, 512.37), ("Transit", 100, 97.5), ("Phone", 65, 65), ("Utilities", 140, 151.2), ("Savings", 300, 250)]
for i, (cat, plan, act) in enumerate(rows, start=4):
    ws.append([cat, plan, act, f"=B{i}-C{i}"])
    ws[f"D{i}"].value = plan - act
    for col in "BCD":
        ws[f"{col}{i}"].number_format = '"$"#,##0.00'
    for col in "ABCD":
        ws[f"{col}{i}"].border = Border(top=thin, bottom=thin, left=thin, right=thin)
end = 4 + len(rows)
ws[f"A{end}"] = "Total"
ws[f"A{end}"].font = Font(bold=True)
ws[f"B{end}"] = sum(r[1] for r in rows)
ws[f"C{end}"] = sum(r[2] for r in rows)
ws[f"D{end}"] = sum(r[1] - r[2] for r in rows)
for col in "BCD":
    ws[f"{col}{end}"].number_format = '"$"#,##0.00'
    ws[f"{col}{end}"].font = Font(bold=True)
    ws[f"{col}{end}"].fill = PatternFill("solid", fgColor="FFF2CC")
ws.column_dimensions["A"].width = 22
for col in "BCD":
    ws.column_dimensions[col].width = 14
    ws[f"{col}3"].alignment = Alignment(horizontal="right")
ws2 = wb.create_sheet("Notes")
ws2["A1"] = "Notes"
ws2["A1"].font = Font(bold=True)
ws2["A2"] = "Groceries went over because of a family visit."
ws2["A3"] = 0.125
ws2["A3"].number_format = "0.0%"
wb.save(OUT / "budget.xlsx")

# ---------- Slides (PowerPoint) ----------
prs = Presentation()
prs.slide_width, prs.slide_height = PIn(13.333), PIn(7.5)
blank = prs.slide_layouts[6]
s = prs.slides.add_slide(blank)
band = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, PIn(2.6))
band.fill.solid()
band.fill.fore_color.rgb = PRGB(0x1F, 0x3A, 0x93)
band.line.fill.background()
tb = s.shapes.add_textbox(PIn(0.8), PIn(0.7), PIn(11), PIn(1.2))
tb.text_frame.text = "Quarterly Pharmacy Report"
tb.text_frame.paragraphs[0].runs[0].font.size = PPt(44)
tb.text_frame.paragraphs[0].runs[0].font.bold = True
tb.text_frame.paragraphs[0].runs[0].font.color.rgb = PRGB(0xFF, 0xFF, 0xFF)
tb2 = s.shapes.add_textbox(PIn(0.8), PIn(3.2), PIn(11), PIn(1))
tb2.text_frame.text = "Prepared for the team meeting, October 2026"
tb2.text_frame.paragraphs[0].runs[0].font.size = PPt(24)
s2 = prs.slides.add_slide(blank)
t = s2.shapes.add_textbox(PIn(0.8), PIn(0.5), PIn(11), PIn(1))
t.text_frame.text = "What went well"
t.text_frame.paragraphs[0].runs[0].font.size = PPt(36)
t.text_frame.paragraphs[0].runs[0].font.bold = True
body = s2.shapes.add_textbox(PIn(0.9), PIn(1.8), PIn(6.5), PIn(4))
tf = body.text_frame
tf.word_wrap = True
for i, line in enumerate(["Fill accuracy stayed above 99.5%", "Wait times dropped to 9 minutes", "Blister pack orders grew 18%"]):
    para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
    para.text = "• " + line
    para.runs[0].font.size = PPt(24)
s2.shapes.add_picture(str(OUT / "chart.png"), PIn(8), PIn(2), PIn(4.5))
prs.save(OUT / "slides.pptx")

# ---------- Bank statement (made directly as a PDF) ----------
c = canvas.Canvas(str(OUT / "statement.pdf"), pagesize=letter)
W, H = letter
rows = []
bal = 2500.00
import random
rnd = random.Random(7)
for i in range(46):
    day = 1 + i * 30 // 46
    desc = rnd.choice(["Grocery store", "Transit pass", "Payroll deposit", "Coffee shop", "Phone bill", "Pharmacy", "Online transfer"])
    amt = round(rnd.uniform(4, 180), 2)
    if desc == "Payroll deposit":
        amt = 1325.40
        bal += amt
        rows.append((f"2026-09-{day:02d}", desc, "", f"{amt:,.2f}", f"{bal:,.2f}"))
    else:
        bal -= amt
        rows.append((f"2026-09-{day:02d}", desc, f"{amt:,.2f}", "", f"{bal:,.2f}"))
cols = [54, 140, 360, 440, 540]
per = 28
for pg in range(0, len(rows), per):
    c.setFont("Helvetica-Bold", 16)
    c.drawString(54, H - 60, "Northgate Credit Union")
    c.setFont("Helvetica", 10)
    c.drawString(54, H - 78, "Account statement, September 2026   Account 00123-4567")
    y = H - 120
    c.setFont("Helvetica-Bold", 10)
    for x, label, right in zip(cols, ["Date", "Description", "Withdrawals", "Deposits", "Balance"], [False, False, True, True, True]):
        (c.drawRightString if right else c.drawString)(x + (60 if right else 0), y, label)
    c.setLineWidth(0.6)
    c.line(54, y - 5, 600, y - 5)
    c.setFont("Helvetica", 10)
    for row in rows[pg:pg + per]:
        y -= 18
        for x, v, right in zip(cols, row, [False, False, True, True, True]):
            if v:
                (c.drawRightString if right else c.drawString)(x + (60 if right else 0), y, v)
    c.showPage()
c.save()

# ---------- PDFs from the Office files, the way a real app would make them ----------
for f in ["resume.docx", "slides.pptx", "budget.xlsx"]:
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(OUT), str(OUT / f)], check=True, capture_output=True, timeout=180)
for f in sorted(OUT.iterdir()):
    print(f"  {f.name:22} {f.stat().st_size:>9,}")
