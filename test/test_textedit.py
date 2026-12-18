"""Edit text keeps the document's look: drive Edit PDF > Edit text like a person would, save, and check the file.
Usage: python3 test/make_textedit_fixtures.py FX && python3 test/test_textedit.py FX OUT"""
import pathlib
import subprocess
import sys

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "Folio.html").as_uri()
FX = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
SHOTS = OUT / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)
DPI = 100
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


def text_of(pdf, page):
    return " ".join(subprocess.run(["pdftotext", "-f", str(page), "-l", str(page), str(pdf), "-"], capture_output=True, text=True).stdout.split())


def fonts(pdf):
    return sorted(set(l.split()[0] for l in subprocess.run(["pdffonts", str(pdf)], capture_output=True, text=True).stdout.splitlines()[2:]))


def render(pdf, page, tag):
    stem = OUT / f"r_{tag}"
    subprocess.run(["pdftoppm", "-r", str(DPI), "-f", str(page), "-l", str(page), "-png", "-singlefile", str(pdf), str(stem)], check=True)
    return Image.open(str(stem) + ".png").convert("RGB")


def box_px(seg, pad=4):
    """Line box (unrotated segments) in pixels at DPI."""
    k = DPI / 72
    return (int((seg["x"] - pad) * k), int((seg["y"] - seg["asc"] - pad) * k), int((seg["x"] + max(seg["w"], seg["nw"]) + pad) * k), int((seg["y"] + seg["desc"] + pad) * k))


def outside_changed(a, b, boxes):
    """Number of clearly changed pixels outside the edited lines."""
    d = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > 48 else 0)
    for box in boxes:
        d.paste(0, box)
    return sum(1 for v in d.get_flattened_data() if v)


def same_fraction(a, b, box):
    """Share of pixels inside the line box that are unchanged: high when only letters changed, low under a cover box."""
    pa, pb = list(a.crop(box).get_flattened_data()), list(b.crop(box).get_flattened_data())
    return sum(1 for p, q in zip(pa, pb) if sum(abs(x - y) for x, y in zip(p, q)) < 30) / max(1, len(pa))


def near(c, ref, tol=60):
    return sum(abs(x - y) for x, y in zip(c, ref)) < tol


def ink_count(img, box, rgb, tol=60):
    return sum(1 for p in img.crop(box).get_flattened_data() if near(p, rgb, tol))


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(accept_downloads=True, viewport={"width": 1366, "height": 900})
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append((m.type, m.text)))
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
    page.goto(APP + "#/edit")
    page.wait_for_selector(".dropzone")
    state = {"file": None}

    def open_pdf(name, whole_line=True):
        edited.clear()
        if state["file"]:
            page.click("text=Choose another PDF")
        page.set_input_files("#file-input", [str(FX / name)])
        page.wait_for_selector(".ed-page.loaded", timeout=30000)
        page.click('.tbtn[data-mode="edittext"]')
        page.wait_for_selector(".ed-page .ed-hitbox", timeout=20000)
        if whole_line:
            page.get_by_role("button", name="Whole line", exact=True).click()
        state["file"] = name

    def segments(i):
        return page.evaluate("async (i) => (await PDFToolkit.TOOL.edit.ed.segments(i)).map(s => ({ n: s.n, text: s.text, x: s.x, y: s.y, w: s.w, asc: s.asc, desc: s.desc, angle: s.angle || 0, why: s.why || null, pt: !!s.pt }))", i)

    def click_seg(i, seg):
        import math
        a = seg["angle"]
        cx = seg["x"] + math.cos(a) * seg["w"] / 2 + math.sin(a) * seg["asc"] / 3
        cy = seg["y"] + math.sin(a) * seg["w"] / 2 - math.cos(a) * seg["asc"] / 3
        page.evaluate("""([i, y]) => { const el = document.querySelectorAll('.ed-page')[i], c = document.querySelector('#content');
            const r = el.getBoundingClientRect(), k = r.width / PDFToolkit.TOOL.edit.state.pages[i].w, py = r.top + y * k, cr = c.getBoundingClientRect();
            c.scrollTop += py - (cr.top + cr.height / 2); }""", [i, cy])
        page.wait_for_timeout(150)
        b = page.locator(".ed-page").nth(i).bounding_box()
        k = b["width"] / page.evaluate("(i) => PDFToolkit.TOOL.edit.state.pages[i].w", i)
        page.mouse.click(b["x"] + cx * k, b["y"] + cy * k)

    def edit(i, old, new, wait_preview=True):
        segs = segments(i)
        seg = next((s for s in segs if s["text"] == old), None)
        if not seg:
            check(f"found line '{old}'", False, [s["text"] for s in segs])
            return None
        click_seg(i, seg)
        page.wait_for_selector(".ed-textarea", timeout=5000)
        page.keyboard.type(new)
        page.keyboard.press("Escape")
        if wait_preview:
            page.wait_for_selector(f'.ed-page[data-page="{i}"] .ed-te:not(.pending)', timeout=20000)
        page.wait_for_timeout(150)
        edited.append(seg)
        seg["nw"] = page.evaluate("(t) => { const o = PDFToolkit.TOOL.edit.state.objs.find(o => o.type === 'textedit' && o.text === t); return o ? PDFToolkit.TOOL.edit.ed.teWidth(o, t) : 0; }", new)
        return seg

    def save(tag):
        with page.expect_download() as d:
            page.click("#primary")
        path = OUT / f"{tag}.pdf"
        d.value.save_as(path)
        page.wait_for_selector("#busy", state="hidden")
        return path

    edited = []

    def common(tag, src, out, pg, old, new, seg, rgb=None, same_font=True, bg_check=True):
        q = subprocess.run(["qpdf", "--check", str(out)], capture_output=True, text=True)
        check(f"{tag}: qpdf --check", q.returncode == 0, q.stdout[-300:])
        t = text_of(out, pg)
        check(f"{tag}: new text in PDF", new in t, t[:240])
        check(f"{tag}: old text gone", old not in t, t[:240])
        if same_font:
            check(f"{tag}: no new font (document's own font reused)", fonts(out) == fonts(src), (fonts(src), fonts(out)))
        a, b = render(src, pg, f"{tag}_a"), render(out, pg, f"{tag}_b")
        box = box_px(seg)
        band = lambda e: (box_px(e)[0], box_px(e)[1], a.size[0], box_px(e)[3])  # the line, to the right edge
        n = outside_changed(a, b, [band(e) for e in edited] + [band(seg)])
        check(f"{tag}: rest of the page unchanged", n < 40, n)
        if bg_check:
            f = same_fraction(a, b, box)
            check(f"{tag}: background kept inside the line (no box)", f > 0.6, round(f, 3))
        if rgb:
            c = ink_count(b, box, rgb)
            check(f"{tag}: new text in the original color", c > 25, c)
        return a, b, box

    # Three colors, exactly the same typeface, size and baseline. Editing the
    # middle run must not touch either neighbor, even on an illustrated page.
    banner = (OUT / "banner-source.pdf").resolve()
    sheet = canvas.Canvas(str(banner), pagesize=(540, 420))
    sheet.setFillColorRGB(.08, .18, .30)
    sheet.rect(30, 260, 480, 110, fill=1, stroke=0)
    text = sheet.beginText(55, 310)
    text.setFont("Helvetica-BoldOblique", 24)
    for word, color in [("Your ", (1, 1, 1)), ("ticket ", (1, .75, .267)), ("is ready", (.561, 1, .784))]:
        text.setFillColorRGB(*color)
        text.textOut(word)
    sheet.drawText(text)
    sheet.save()
    open_pdf(banner, whole_line=False)
    check("style: three colors isolated", [s["text"] for s in segments(0)] == ["Your", "ticket", "is ready"])
    ticket = edit(0, "ticket", "pass")
    out = save("banner")
    org = render(banner, 1, "banner_before")
    changed = render(out, 1, "banner_after")
    check("style: unchanged neighboring text and background", outside_changed(org, changed, [box_px(ticket)]) == 0)
    check("style: replacement retains gold ink", ink_count(changed, box_px(ticket), (255, 191, 68)) > 50)

    # 1. Standard fonts: colored text on solid, gradient and photo backgrounds
    open_pdf("std.pdf", whole_line=False)
    parts = [s["text"] for s in segments(0)]
    check("style: amount and black labels have distinct targets", all(t in parts for t in ("Total due:", "$1,234.56", "by Friday")), parts)
    amount = edit(0, "$1,234.56", "$987,654,321.00")
    out = save("amount")
    org = render(FX / "std.pdf", 1, "amount_before")
    changed = render(out, 1, "amount_after")
    amount["nw"] = amount["w"]
    check("style: long amount fits between adjacent labels", outside_changed(org, changed, [box_px(amount)]) == 0)
    check("style: bold red ink preserved", ink_count(changed, box_px(amount), (204, 26, 26)) > 30)
    check("style: only amount replaced", "$987,654,321.00" in text_of(out, 1) and "$1,234.56" not in text_of(out, 1), text_of(out, 1))
    page.get_by_role("button", name="Whole line", exact=True).click()
    check("style: switching modes keeps edited phrase independent", "by Friday" in [s["text"] for s in segments(0)])
    page.keyboard.press("Meta+z")
    check("style: undo re-enables full line target", "Total due: $1,234.56 by Friday" in [s["text"] for s in segments(0)])
    page.keyboard.press("Meta+Shift+z")
    check("style: redo restores the replacement", page.evaluate("PDFToolkit.TOOL.edit.state.objs.some(o => o.text === '$987,654,321.00')"))
    open_pdf("std.pdf")
    s1 = edit(0, "Gradient heading text", "Gradient title text")
    s2 = edit(0, "Photo caption here", "Photo caption there")
    s3 = edit(0, "Quarterly report 2024", "Quarterly report 2025")
    s4 = edit(0, "Total due: $1,234.56 by Friday", "Total due: $987.00 by Monday")
    s5 = edit(0, "Outlined title", "Outlined heading")
    s6 = edit(0, "Spaced letters line", "Spaced letters row")
    s7 = edit(0, "Waveform kerning", "Waveform kerned")
    objs = page.evaluate("() => PDFToolkit.TOOL.edit.state.objs.map(o => o.type + ':' + (o.kind || ''))")
    check("std: edits are in-place text edits (no cover boxes)", objs and all(o == "textedit:" for o in objs), objs)
    page.screenshot(path=str(SHOTS / "textedit-light.png"))
    s8 = edit(0, "Rotated label", "Rotated tag here")
    edited.append({"x": s8["x"] - 10, "y": s8["y"] + 10, "w": 160, "nw": 0, "asc": 110, "desc": 20})
    out = save("std")
    src = FX / "std.pdf"
    a, b, box = common("std gradient", src, out, 1, "Gradient heading text", "Gradient title text", s1, rgb=(140, 20, 26))
    common("std photo", src, out, 1, "Photo caption here", "Photo caption there", s2, rgb=(255, 235, 51))
    common("std solid", src, out, 1, "Quarterly report 2024", "Quarterly report 2025", s3, rgb=(255, 255, 255))
    common("std mixed", src, out, 1, "$1,234.56", "$987.00", s4, bg_check=False)
    bx = box_px(s4)
    check("std mixed: amount stays bold red", ink_count(b, bx, (204, 26, 26)) > 30, ink_count(b, bx, (204, 26, 26)))
    check("std mixed: other words stay black", ink_count(b, bx, (0, 0, 0), 40) > 60, ink_count(b, bx, (0, 0, 0), 40))
    check("std mixed: line reads right", "Total due: $987.00 by Monday" in text_of(out, 1), text_of(out, 1))
    common("std outlined", src, out, 1, "Outlined title", "Outlined heading", s5, rgb=(255, 204, 51), bg_check=False)
    common("std spacing", src, out, 1, "Spaced letters line", "Spaced letters row", s6, rgb=(26, 115, 51))
    t = text_of(out, 1).replace(" ", "")
    check("std kerning: new word present", "Waveformkerned" in t, t[:200])
    rot = render(out, 1, "std_rot")
    d = ImageChops.difference(render(src, 1, "std_rot0").crop((420, 700, 800, 1000)), rot.crop((420, 700, 800, 1000))).getbbox()
    check("std rotated: change stays at the rotated label", d is not None, d)
    check("std rotated: new text extracted", "tag" in subprocess.run(["pdftotext", "-raw", str(out), "-"], capture_output=True, text=True).stdout.replace(" ", ""))

    # 2. Embedded TrueType subsets: same font when the letters exist, closest built-in font otherwise
    open_pdf("ttf.pdf")
    s1 = edit(0, "Embedded sans line with words", "Embedded sans line with new words")
    s2 = edit(0, "Italic serif sentence here", "Italic serif sentence there")
    out = save("ttf")
    common("ttf sans", FX / "ttf.pdf", out, 1, "Embedded sans line with words", "Embedded sans line with new words", s1, rgb=(26, 26, 26))
    common("ttf italic", FX / "ttf.pdf", out, 1, "Italic serif sentence here", "Italic serif sentence there", s2, rgb=(38, 77, 153))
    open_pdf("ttf.pdf")
    s3 = edit(0, "Bold serif heading Brown", "Bold serif heading Quartz")
    out = save("ttf2")
    common("ttf missing letters", FX / "ttf.pdf", out, 1, "Bold serif heading Brown", "Bold serif heading Quartz", s3, rgb=(153, 38, 26), same_font=False)
    check("ttf missing letters: one fallback font added", len(fonts(out)) == len(fonts(FX / "ttf.pdf")) + 1, fonts(out))

    # 3. Chrome PDF (Type0 / Identity-H fonts) on a gradient band, bold word inside a line
    open_pdf("chrome.pdf")
    s1 = edit(0, "Chrome banner heading", "Chrome banner reading")
    s2 = edit(0, "Plain paragraph with a bold word inside it.", "Plain paragraph with a bold word inside a line.")
    out = save("chrome")
    a, b, _ = common("chrome banner", FX / "chrome.pdf", out, 1, "Chrome banner heading", "Chrome banner reading", s1, rgb=(255, 248, 225))
    common("chrome paragraph", FX / "chrome.pdf", out, 1, "inside it.", "inside a line.", s2, rgb=(68, 68, 68), bg_check=False)
    t = text_of(out, 1)
    check("chrome: bold word kept", "a bold word inside a line." in t, t)

    # 4. LibreOffice export (TrueType subsets): italic red word inside a sentence
    open_pdf("office.pdf")
    s1 = edit(0, "Meeting on Tuesday at noon", "Meeting on Tuesday at nine")
    out = save("office")
    common("office", FX / "office.pdf", out, 1, "Meeting on Tuesday at noon", "Meeting on Tuesday at nine", s1, rgb=(0, 0, 0), bg_check=False)
    a, b = render(FX / "office.pdf", 1, "office_a2"), render(out, 1, "office_b2")
    bx = box_px(s1)
    check("office: italic red word untouched", ink_count(b, bx, (192, 57, 43)) > 20 and abs(ink_count(b, bx, (192, 57, 43)) - ink_count(a, bx, (192, 57, 43))) < 15)

    # 5. Form XObject shared by two pages: only this page changes
    open_pdf("xobj.pdf")
    s1 = edit(0, "Acme Shared Letterhead", "Acme Changed Letterhead")
    out = save("xobj")
    common("xobj", FX / "xobj.pdf", out, 1, "Acme Shared Letterhead", "Acme Changed Letterhead", s1, rgb=(26, 64, 140))
    check("xobj: other page keeps the shared letterhead", "Acme Shared Letterhead" in text_of(out, 2), text_of(out, 2))

    # 6. Scan with invisible OCR text: covered and retyped, and the old hidden words are gone
    open_pdf("ocr.pdf")
    segs = segments(0)
    seg = next(s for s in segs if s["text"] == "Scanned invoice number 4471")
    check("ocr: invisible text uses the cover method", seg["why"] == "invisible", seg)
    click_seg(0, seg)
    page.wait_for_selector(".ed-textarea")
    page.keyboard.type("Scanned invoice number 5582")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    kinds = page.evaluate("() => PDFToolkit.TOOL.edit.state.objs.map(o => o.type + ':' + (o.kind || ''))")
    check("ocr: cover + text created", kinds == ["rect:cover", "text:"], kinds)
    out = save("ocr")
    t = text_of(out, 1)
    check("ocr: new text present, hidden old text removed", "5582" in t and "4471" not in t, t)
    check("ocr: qpdf --check", subprocess.run(["qpdf", "--check", str(out)], capture_output=True).returncode == 0)

    # 7. Undo/redo of a text edit, preview follows; dark mode look
    open_pdf("std.pdf")
    edit(0, "Photo caption here", "Photo caption undone")
    n1 = page.evaluate("() => PDFToolkit.TOOL.edit.state.objs.length")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    n0 = page.evaluate("() => PDFToolkit.TOOL.edit.state.objs.length")
    page.keyboard.press("Control+Shift+z")
    page.wait_for_selector('.ed-te:not(.pending)', timeout=20000)
    n2 = page.evaluate("() => PDFToolkit.TOOL.edit.state.objs.length")
    check("undo/redo text edit", (n1, n0, n2) == (1, 0, 1), (n1, n0, n2))
    seg = next(s for s in segments(0) if s["text"] == "Gradient heading text")
    click_seg(0, seg)
    page.wait_for_selector(".ed-textarea")
    page.keyboard.press("End")
    page.keyboard.type(" here")
    page.wait_for_timeout(1200)
    page.locator('.theme-choice[data-theme="dark"]').click()
    page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / "textedit-dark.png"))
    page.locator('.theme-choice[data-theme="light"]').click()
    page.keyboard.press("Escape")

    errs = [l for l in logs if l[0] in ("error", "pageerror")]
    check("no console errors", not errs, errs[:5])

    # ---------- Locked PDFs are edited in place too; the saved copy comes out unlocked ----------
    try:
        import pikepdf
    except ImportError:
        pikepdf = None
    if pikepdf:
        page = ctx.new_page()  # the helpers above use whatever `page` is now
        page.on("console", lambda m: logs.append((m.type, m.text)))
        page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
        mark = len(logs)
        page.goto(APP + "#/edit")
        page.wait_for_selector(".dropzone")
        state["file"] = None
        for tag, enc, pw in (("locked (restrictions only)", pikepdf.Encryption(owner="own3r", user="", R=4, aes=True), None),
                             ("locked (open password)", pikepdf.Encryption(owner="own3r", user="op3n", R=6), "op3n")):
            lp = OUT / ("locked-" + ("pw" if pw else "restrict") + "-src.pdf")
            with pikepdf.open(FX / "std.pdf") as d:
                d.save(lp, encryption=enc)
            edited.clear()
            if state["file"]:
                page.click("text=Choose another PDF")
            page.set_input_files("#file-input", [str(lp)])
            if pw:
                page.wait_for_selector("#pw-modal")
                page.fill("#pw-input", pw)
                page.click("#pw-modal button.primary")
            page.wait_for_selector(".ed-page.loaded", timeout=30000)
            page.click('.tbtn[data-mode="edittext"]')
            page.wait_for_selector(".ed-page .ed-hitbox", timeout=20000)
            state["file"] = lp.name
            check(f"{tag}: lines come from the text engine", any(s["pt"] for s in segments(0)))
            edit(0, "Quarterly report 2024", "Quarterly report 2031")
            objs = page.evaluate("() => PDFToolkit.TOOL.edit.state.objs.map(o => o.type + ':' + (o.kind || ''))")
            check(f"{tag}: edited in place (no cover box)", objs == ["textedit:"], objs)
            out = save("locked-" + ("pw" if pw else "restrict"))
            q = subprocess.run(["qpdf", "--check", str(out)], capture_output=True, text=True)
            check(f"{tag}: qpdf --check", q.returncode == 0, q.stdout[-300:])
            t = text_of(out, 1)
            check(f"{tag}: new text in, old text gone", "Quarterly report 2031" in t and "Quarterly report 2024" not in t, t[:200])
            with pikepdf.open(out) as d:
                check(f"{tag}: saved copy opens without a password", not d.is_encrypted)
            check(f"{tag}: no new fonts", set(fonts(out)) <= set(fonts(FX / "std.pdf")), (fonts(out), fonts(FX / "std.pdf")))
        errs = [l for l in logs[mark:] if l[0] in ("error", "pageerror")]
        check("locked PDFs: no console errors", not errs, errs[:5])
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
