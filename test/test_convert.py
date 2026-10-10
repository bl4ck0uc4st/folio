"""PDF to Word / PowerPoint / Excel: convert in the browser, then open the results with real Office readers."""
import pathlib
import re
import statistics
import subprocess
import sys
import xml.etree.ElementTree as ET

from docx import Document
from openpyxl import load_workbook
from PIL import Image
from playwright.sync_api import sync_playwright
from pptx import Presentation

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "PDF-Toolkit.html").as_uri()
OFX = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
only = sys.argv[3].split(",") if len(sys.argv) > 3 else None
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


def to_pdf(path):
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(OUT), str(path)], check=True, capture_output=True, timeout=180)
    return OUT / (path.stem + ".pdf")


def words(pdf, page=1):
    xml = subprocess.run(["pdftotext", "-bbox", "-f", str(page), "-l", str(page), str(pdf), "-"], capture_output=True, text=True).stdout
    out = []
    for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', xml):
        out.append((m.group(5), float(m.group(1)), float(m.group(4))))
    return out


def drift(ref_pdf, new_pdf, page=1):
    """How far words moved: matched by text, in reading order. Returns (share matched within 4pt, median dx, median dy)."""
    a, b = words(ref_pdf, page), words(new_pdf, page)
    used = set()
    dxs, dys, ok = [], [], 0
    for t, x, y in a:
        best = None
        for j, (t2, x2, y2) in enumerate(b):
            if j in used or t2 != t:
                continue
            d = abs(x2 - x) + abs(y2 - y)
            if best is None or d < best[0]:
                best = (d, j, x2 - x, y2 - y)
        if best:
            used.add(best[1])
            dxs.append(best[2]); dys.append(best[3])
            if abs(best[2]) <= 4 and abs(best[3]) <= 4:
                ok += 1
    if not a:
        return 0, 0, 0
    return ok / len(a), statistics.median(dxs) if dxs else 99, statistics.median(dys) if dys else 99


def side_by_side(ref_pdf, new_pdf, name, page=1):
    for pdf, tag in ((ref_pdf, "a"), (new_pdf, "b")):
        subprocess.run(["pdftoppm", "-r", "50", "-f", str(page), "-l", str(page), "-png", "-singlefile", str(pdf), str(OUT / f"{name}_{tag}")], check=True)
    A, B = Image.open(OUT / f"{name}_a.png"), Image.open(OUT / f"{name}_b.png")
    im = Image.new("RGB", (A.width + B.width + 10, max(A.height, B.height)), (120, 120, 120))
    im.paste(A, (0, 0)); im.paste(B, (A.width + 10, 0))
    im.save(OUT / f"{name}_compare.png")


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(accept_downloads=True, viewport={"width": 1366, "height": 900})
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append((m.type, m.text)))
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
    page.goto(APP)
    page.wait_for_selector(".nav-item")

    def convert(tool, files, option=None, timeout=180000, tag=None):
        page.evaluate("(t) => PDFToolkit.go(t)", tool)
        page.wait_for_timeout(150)
        if page.locator("text=Clear").count():
            page.click("text=Clear")
        page.set_input_files("#file-input", [str(OFX / f) for f in files])
        page.locator(".row").nth(len(files) - 1).wait_for(timeout=30000)
        if option:
            page.click(f'.bar .seg button:has-text("{option}")')
        with page.expect_download(timeout=timeout) as d:
            page.click("#primary")
        name = d.value.suggested_filename
        path = OUT / (name if not tag else name.replace(".", f"-{tag}.", 1))
        d.value.save_as(path)
        page.wait_for_selector("#busy", state="hidden", timeout=timeout)
        return path

    # ---------- PDF to Word, keeping the look ----------
    if not only or "word" in only:
        path = convert("pdf2word", ["resume.pdf"], "Keep the look", tag="keep")
        check("word: file named after the PDF", path.name == "resume-keep.docx", path.name)
        doc = Document(str(path))
        text = "\n".join(par.text for par in doc.paragraphs)
        check("word: opens in python-docx with the text", "Jordan Avery" in text and "Apr 2025 – Present" in text and "Alberta Blue Cross" in text, text[:200])
        runs = [r for par in doc.paragraphs for r in par.runs if r.text.strip() == "Jordan Avery"]
        check("word: name keeps its size, bold and color", runs and runs[0].bold and abs(runs[0].font.size.pt - 24) < 0.6 and str(runs[0].font.color.rgb) == "1F3A93", runs and (runs[0].bold, runs[0].font.size, runs[0].font.color.rgb))
        fonts = {r.font.name for par in doc.paragraphs for r in par.runs if r.font.name}
        check("word: font names are real family names", "Carlito" in fonts or "Calibri" in fonts, fonts)
        out_pdf = to_pdf(path)
        n = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", str(out_pdf)], capture_output=True, text=True).stdout).group(1))
        check("word: same number of pages as the PDF", n == 2, n)
        share, dx, dy = drift(OFX / "resume.pdf", out_pdf, 1)
        check("word: words stay in place (keep the look)", share > 0.9 and abs(dx) < 2 and abs(dy) < 2, f"{share:.2f} within 4pt, median dx {dx:.1f} dy {dy:.1f}")
        share2, dx2, dy2 = drift(OFX / "resume.pdf", out_pdf, 2)
        check("word: page 2 words stay in place", share2 > 0.85, f"{share2:.2f}, dx {dx2:.1f} dy {dy2:.1f}")
        side_by_side(OFX / "resume.pdf", out_pdf, "word_keep")
        side_by_side(OFX / "resume.pdf", out_pdf, "word_keep_p2", 2)

        # ---------- Flowing text ----------
        path = convert("pdf2word", ["resume.pdf"], "Flowing text", tag="flow")
        doc = Document(str(path))
        paras = [par for par in doc.paragraphs if par.text.strip()]
        text = "\n".join(par.text for par in paras)
        check("word flow: wrapped lines joined into paragraphs", any(par.text.startswith("Pharmacy assistant with two years") and "communication." in par.text for par in paras), [x.text[:60] for x in paras[:6]])
        check("word flow: has the picture", len(doc.inline_shapes) >= 1, len(doc.inline_shapes))
        out_pdf = to_pdf(path)
        share, dx, dy = drift(OFX / "resume.pdf", out_pdf, 1)
        check("word flow: layout roughly kept", share > 0.3 and abs(dy) < 8, f"{share:.2f} within 4pt, dx {dx:.1f} dy {dy:.1f}")
        side_by_side(OFX / "resume.pdf", out_pdf, "word_flow")

    # ---------- PDF to PowerPoint ----------
    if not only or "ppt" in only:
        path = convert("pdf2ppt", ["slides.pdf"])
        prs = Presentation(str(path))
        check("ppt: one slide per page", len(prs.slides) == 2, len(prs.slides))
        texts = [sh.text_frame.text for s in prs.slides for sh in s.shapes if sh.has_text_frame]
        check("ppt: text is editable", any("Quarterly Pharmacy Report" in t for t in texts) and any("Wait times dropped" in t for t in texts), texts[:6])
        check("ppt: slide is 16:9 like the PDF", abs(prs.slide_width / prs.slide_height - 16 / 9) < 0.01, (prs.slide_width, prs.slide_height))
        out_pdf = to_pdf(path)
        share, dx, dy = drift(OFX / "slides.pdf", out_pdf, 1)
        check("ppt: words stay in place", share > 0.85 and abs(dy) < 3, f"{share:.2f} within 4pt, dx {dx:.1f} dy {dy:.1f}")
        side_by_side(OFX / "slides.pdf", out_pdf, "ppt_1")
        side_by_side(OFX / "slides.pdf", out_pdf, "ppt_2", 2)

    # ---------- PDF to Excel ----------
    if not only or "excel" in only:
        path = convert("pdf2excel", ["statement.pdf"], "All pages on one sheet")
        wb = load_workbook(str(path))
        ws = wb.active
        rows = [[c.value for c in r] for r in ws.iter_rows()]
        header = next((r for r in rows if r and r[0] == "Date"), None)
        check("excel: header row split into columns", header and [v for v in header if v] == ["Date", "Description", "Withdrawals", "Deposits", "Balance"], header)
        data = [r for r in rows if r and isinstance(r[0], str) and r[0].startswith("2026-09")] + [r for r in rows if r and hasattr(r[0], "year")]
        check("excel: every transaction row came through", len(data) == 46, len(data))
        nums = [v for r in data for v in r[2:] if isinstance(v, (int, float))]
        check("excel: amounts are numbers", len(nums) >= 46 * 2, len(nums))
        payroll = [r for r in data if r[1] == "Payroll deposit"]
        check("excel: deposits land in the Deposits column", payroll and payroll[0][3] == 1325.4 and payroll[0][2] in (None, ""), payroll[:1])
        fmt = ws.cell(row=rows.index(data[0]) + 1, column=5).number_format
        check("excel: thousands separators kept as number format", "#,##0" in fmt, fmt)
        path = convert("pdf2excel", ["statement.pdf"], "One sheet per page", tag="pages")
        wb = load_workbook(str(path))
        check("excel: one sheet per page", wb.sheetnames == ["Page 1", "Page 2"], wb.sheetnames)

    # ---------- Word, PowerPoint and Excel to PDF (LibreOffice's PDFs as the reference) ----------
    def pages_of(pdf):
        return int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", str(pdf)], capture_output=True, text=True).stdout).group(1))

    if not only or "topdf" in only:
        path = convert("word2pdf", ["resume.docx"])
        check("word2pdf: named after the document", path.name == "resume.pdf", path.name)
        check("word2pdf: same pages as Word layout", pages_of(path) == 2, pages_of(path))
        for pg in (1, 2):
            share, dx, dy = drift(OFX / "resume.pdf", path, pg)
            check(f"word2pdf: page {pg} words where LibreOffice puts them", share > 0.9, f"{share:.2f} dx {dx:.1f} dy {dy:.1f}")
        side_by_side(OFX / "resume.pdf", path, "word2pdf")

        path = convert("ppt2pdf", ["slides.pptx"])
        check("ppt2pdf: one page per slide", pages_of(path) == 2, pages_of(path))
        text = subprocess.run(["pdftotext", str(path), "-"], capture_output=True, text=True).stdout
        check("ppt2pdf: slide text is real text", "Quarterly Pharmacy Report" in text and "Wait times dropped" in text, text[:120])
        side_by_side(OFX / "slides.pdf", path, "ppt2pdf", 2)

        path = convert("xls2pdf", ["budget.xlsx"], "Fit columns")
        text = subprocess.run(["pdftotext", "-layout", "-f", "1", "-l", "1", str(path), "-"], capture_output=True, text=True).stdout
        check("xls2pdf: values formatted like Excel", "$1,200.00" in text and "-$62.37" in text and "$2,255.00" in text, text[:300])
        share, dx, dy = drift(OFX / "budget.pdf", path, 1)
        # Column widths follow Excel's own rule (whole-pixel digit widths), so only rows are compared with LibreOffice.
        check("xls2pdf: rows where LibreOffice puts them", abs(dy) < 3 and abs(dx) < 20, f"{share:.2f} dx {dx:.1f} dy {dy:.1f}")
        side_by_side(OFX / "budget.pdf", path, "xls2pdf")

    errors = [l for l in logs if l[0] in ("error", "pageerror")]
    check("no console errors", not errors, errors[:4])
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
