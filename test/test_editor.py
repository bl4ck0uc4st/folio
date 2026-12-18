"""Edit PDF and Sign PDF: drive the editor like a person would, then check the saved PDF."""
import pathlib
import re
import subprocess
import sys

from PIL import Image
from playwright.sync_api import sync_playwright
from pypdf import PdfReader

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "Folio.html").as_uri()
FX = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
SHOTS = OUT / "shots"
SHOTS.mkdir(exist_ok=True)
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


def texts(pdf):
    n = len(PdfReader(pdf).pages)
    return [" ".join(subprocess.run(["pdftotext", "-f", str(i), "-l", str(i), "-layout", pdf, "-"], capture_output=True, text=True).stdout.split()) for i in range(1, n + 1)]


def render(pdf, page, dpi=60):
    stem = OUT / f"ed_{pathlib.Path(pdf).stem}_{page}"
    subprocess.run(["pdftoppm", "-r", str(dpi), "-f", str(page), "-l", str(page), "-png", "-singlefile", pdf, str(stem)], check=True)
    return Image.open(str(stem) + ".png").convert("RGB")


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(accept_downloads=True, viewport={"width": 1366, "height": 900})
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append((m.type, m.text)))
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
    page.goto(APP + "#/edit")
    page.wait_for_selector(".dropzone")
    page.set_input_files("#file-input", [str(FX / "a.pdf")])
    page.wait_for_selector(".ed-page.loaded", timeout=20000)
    page.wait_for_timeout(400)

    def page_box(i=0):
        return page.locator(".ed-page").nth(i).bounding_box()

    def tool_id():
        return page.evaluate("() => window.PDFToolkit.S.tool")

    def page_w(i):
        return page.evaluate("([t, i]) => window.PDFToolkit.TOOL[t].state.pages[i].w", [tool_id(), i])

    def show(i, y):
        """Scroll the editor so that point y (in points) on page i is in the middle of the view."""
        page.evaluate("""([i, y, w]) => {
            const el = document.querySelectorAll('.ed-page')[i], c = document.querySelector('#content');
            const r = el.getBoundingClientRect(), k = r.width / w, py = r.top + y * k, cr = c.getBoundingClientRect();
            if (py < cr.top + 80 || py > cr.bottom - 80) c.scrollTop += py - (cr.top + cr.height / 2);
        }""", [i, y, page_w(i)])
        page.wait_for_timeout(60)

    def at(i, x, y, scroll=True):
        if scroll:
            show(i, y)
        b = page_box(i)
        k = b["width"] / page_w(i)
        return b["x"] + x * k, b["y"] + y * k

    def mode(m):
        page.click(f'.tbtn[data-mode="{m}"]')
        page.wait_for_timeout(120)

    def drag(i, x1, y1, x2, y2, steps=8):
        show(i, (y1 + y2) / 2)
        page.mouse.move(*at(i, x1, y1, False))
        page.mouse.down()
        page.mouse.move(*at(i, x2, y2, False), steps=steps)
        page.mouse.up()
        page.wait_for_timeout(120)

    # Add text
    mode("text")
    page.mouse.click(*at(0, 72, 150))
    page.wait_for_selector(".ed-textarea")
    page.keyboard.type("Hello from the editor")
    page.keyboard.press("Enter")
    page.keyboard.type("Second line café")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    check("edit: text object created", page.locator(".ed-text").count() == 1, page.locator(".ed-text").count())

    # Draw, highlight, box, arrow, whiteout, redact
    mode("draw")
    page.mouse.move(*at(0, 100, 600))
    page.mouse.down()
    for k in range(20):
        page.mouse.move(*at(0, 100 + k * 10, 600 + (k % 5) * 6, False))
    page.mouse.up()
    page.wait_for_timeout(100)
    mode("highlight")
    drag(0, 300, 280, 330, 360)  # covers part of the big "A1"
    mode("rect")
    drag(0, 400, 600, 500, 680)
    mode("arrow")
    drag(0, 400, 720, 520, 700)
    mode("redact")
    drag(0, 38, 34, 140, 60)  # the "TOPMARK A1" line
    mode("whiteout")
    drag(0, 450, 450, 560, 500)
    n_objs = page.evaluate("() => window.PDFToolkit.TOOL.edit.state.objs.length")
    check("edit: 7 objects added", n_objs == 7, n_objs)

    # Select + move the text with the mouse, then undo/redo
    mode("select")
    show(0, 150)
    tb = page.locator(".ed-text").bounding_box()
    page.mouse.move(tb["x"] + 10, tb["y"] + 5)
    page.mouse.down()
    page.mouse.move(tb["x"] + 10 + 40, tb["y"] + 5 + 30, steps=6)
    page.mouse.up()
    moved = page.evaluate("() => window.PDFToolkit.TOOL.edit.state.objs.find(o => o.type === 'text').x")
    check("edit: text moved by drag", moved > 80, moved)
    page.keyboard.press("Meta+z")
    page.wait_for_timeout(80)
    undone = page.evaluate("() => window.PDFToolkit.TOOL.edit.state.objs.find(o => o.type === 'text').x")
    check("edit: undo restores position", abs(undone - 72) < 0.6, undone)
    page.keyboard.press("Meta+Shift+z")
    page.wait_for_timeout(80)

    # Edit existing text on page 2 ("A2" big label)
    page.locator(".ed-page").nth(1).scroll_into_view_if_needed()
    page.wait_for_selector(".ed-page:nth-child(1)")
    mode("edittext")
    page.wait_for_selector('.ed-page[data-page="1"] .ed-hitbox', timeout=10000)
    hits = page.locator('.ed-page[data-page="1"] .ed-hitbox')
    check("edit text: hit boxes shown", hits.count() >= 2, hits.count())
    big = None
    for i in range(hits.count()):
        bb = hits.nth(i).bounding_box()
        if bb and bb["height"] > 40:
            big = hits.nth(i)
    big.click()
    page.wait_for_selector(".ed-textarea")
    page.keyboard.press("Meta+a")
    page.keyboard.type("Z9")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    st = page.evaluate("() => window.PDFToolkit.TOOL.edit.state.objs.filter(o => o.page === 1).map(o => ({type: o.type, kind: o.kind, text: o.text, size: o.size, bold: o.type === 'textedit' ? o.font.bold : o.bold}))")
    # The line is changed in place, in the document's own font (no cover box).
    check("edit text: line changed in place", len(st) == 1 and st[0]["type"] == "textedit" and st[0]["text"] == "Z9", st)
    tx = st[0]
    check("edit text: font size and bold matched", abs(tx["size"] - 96) < 1 and tx["bold"], tx)
    page.screenshot(path=str(SHOTS / "edit-1.png"))
    page.emulate_media(color_scheme="dark")
    page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / "edit-1-dark.png"))
    page.emulate_media(color_scheme="light")

    with page.expect_download() as d:
        page.click("#primary")
    path = OUT / d.value.suggested_filename
    d.value.save_as(path)
    page.wait_for_selector("#busy", state="hidden")
    check("edit: file name", d.value.suggested_filename == "a (edited).pdf", d.value.suggested_filename)
    t = texts(str(path))
    check("edit: added text in PDF", "Hello from the editor" in t[0] and "Second line café" in t[0], t[0][:200])
    check("edit: redacted line removed (page flattened)", "TOPMARK" not in t[0], t[0][:200])
    check("edit: page 2 new text", "Z9" in t[1], t[1])
    check("edit: page 3 untouched", "TOPMARK A3" in t[2], t[2])
    im = render(str(path), 1, 72)
    k = 72 / 72
    px = im.getpixel((int(80), int(47)))
    check("edit: redaction is black", sum(px) < 60, px)
    px = im.getpixel((int(500), int(470)))
    check("edit: whiteout is white", sum(px) > 740, px)
    hl = im.getpixel((int(305), int(300)))
    check("edit: highlight tinted yellow", hl[2] < 200 and hl[0] > 200, hl)
    im2 = render(str(path), 2, 72)
    im2.save(OUT / "page2.png")
    check("edit: replacement drawn on page 2", "Z9" in t[1] and "A2" not in t[1].replace("TOPMARK A2", "") and im2.crop((210, 320, 420, 440)).convert("L").getextrema()[0] < 80)

    # ---------- Rotated page: b.pdf page 2 has /Rotate 90 ----------
    page.click("text=Choose another PDF")
    page.set_input_files("#file-input", [str(FX / "b.pdf")])
    page.wait_for_selector(".ed-page.loaded", timeout=20000)
    page.locator(".ed-page").nth(1).scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    b2 = page.locator(".ed-page").nth(1).bounding_box()
    check("rotated: page shown landscape", b2["width"] > b2["height"], b2)
    mode("text")
    page.mouse.click(*at(1, 60, 60))
    page.wait_for_selector(".ed-textarea")
    page.keyboard.type("ROTATED NOTE")
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    with page.expect_download() as d:
        page.click("#primary")
    path = OUT / "b-edited.pdf"
    d.value.save_as(path)
    page.wait_for_selector("#busy", state="hidden")
    bbox = subprocess.run(["pdftotext", "-bbox", "-f", "2", "-l", "2", str(path), "-"], capture_output=True, text=True).stdout
    # At 72 dpi thin 12 pt glyphs can consist mostly of antialiased pixels.
    # Check both the true word positions in points and the ink at double resolution.
    im = render(str(path), 2, 144)
    check("rotated: rendered landscape", im.size[0] > im.size[1], im.size)
    crop = im.crop((80, 60, 520, 160))
    dark = sum(1 for x in range(crop.size[0]) for y in range(crop.size[1]) if sum(crop.getpixel((x, y))) < 300)
    words = {w: (float(x), float(y)) for x, y, w in re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>(ROTATED|NOTE)</word>', bbox)}
    left, top = words.get("ROTATED", (-1, -1))
    right, end_y = words.get("NOTE", (-1, -1))
    check("rotated: note drawn upright top-left",
          abs(left - 60) < 2 and 45 <= top <= 65 and left < right < 200 and abs(top - end_y) < 2 and dark > 320,
          (words, dark))

    # ---------- Sign ----------
    page.goto(APP + "#/sign")
    page.wait_for_selector(".dropzone")
    page.set_input_files("#file-input", [str(FX / "a.pdf")])
    page.wait_for_selector(".ed-page.loaded", timeout=20000)
    page.click('.tbtn[data-mode="signature"]')
    page.wait_for_selector(".sig-modal")
    pad = page.locator(".sig-pad").bounding_box()
    page.mouse.move(pad["x"] + 40, pad["y"] + 120)
    page.mouse.down()
    for k in range(40):
        page.mouse.move(pad["x"] + 40 + k * 10, pad["y"] + 120 - 40 * ((k % 8) / 8), steps=2)
    page.mouse.up()
    page.screenshot(path=str(SHOTS / "sign-modal.png"))
    page.click("#sig-ok")
    page.wait_for_selector(".sig-modal", state="detached")
    page.wait_for_timeout(200)
    page.mouse.click(*at(0, 400, 650))
    page.wait_for_timeout(200)
    mode("date")
    page.mouse.click(*at(0, 400, 700))
    mode("tick")
    page.mouse.click(*at(0, 80, 700))
    page.wait_for_timeout(200)
    objs = page.evaluate("() => window.PDFToolkit.TOOL.sign.state.objs.map(o => o.type + ':' + (o.kind || o.glyph || ''))")
    check("sign: signature, date and check placed", objs == ["image:signature", "text:", "mark:tick"], objs)
    page.screenshot(path=str(SHOTS / "sign-1.png"))
    with page.expect_download() as d:
        page.click("#primary")
    path = OUT / d.value.suggested_filename
    d.value.save_as(path)
    page.wait_for_selector("#busy", state="hidden")
    imgs = subprocess.run(["pdfimages", "-list", str(path)], capture_output=True, text=True).stdout.splitlines()[2:]
    check("sign: signature embedded with transparency", any("smask" in l for l in imgs) or len(imgs) >= 2, imgs)
    t = texts(str(path))
    import datetime
    check("sign: date text", datetime.date.today().isoformat() in t[0], t[0][-120:])
    check("sign: file name", d.value.suggested_filename == "a (signed).pdf", d.value.suggested_filename)
    errs = [l for l in logs if l[0] in ("error", "pageerror")]
    check("no console errors", not errs, errs[:5])
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
