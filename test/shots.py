"""Quick visual check: screenshots of the home screen and a few tools, light and dark."""
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "Folio.html").as_uri()
FX = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
which = sys.argv[3].split(",") if len(sys.argv) > 3 else None
W = int(sys.argv[4]) if len(sys.argv) > 4 else 1366
H = int(sys.argv[5]) if len(sys.argv) > 5 else 860

SCENES = {
    "home": (None, []),
    "reader": ("reader", ["a.pdf"]),
    "lock": ("lock", ["a.pdf"]),
    "remove": ("remove", ["secret.pdf"]),
    "xfa": ("xfa", ["xfa_sample.pdf"]),
    "merge": ("merge", ["a.pdf", "b.pdf", "photo1.jpg"]),
    "split": ("split", ["a.pdf"]),
    "rotate": ("rotate", ["a.pdf"]),
    "crop": ("crop", ["a.pdf"]),
    "edit": ("edit", ["a.pdf"]),
    "sign": ("sign", ["a.pdf"]),
    "scan": ("scan", []),
    "scanphotos": ("scan", ["photo1.jpg"]),
    "compress": ("compress", ["scanplain.pdf", "a.pdf"]),
    "numbers": ("numbers", ["b.pdf"]),
    "toimg": ("toimg", ["a.pdf"]),
    "word2pdf": ("word2pdf", []),
    "pdf2word": ("pdf2word", ["a.pdf"]),
}

with sync_playwright() as p:
    browser = p.chromium.launch()
    for dark in (False, True):
        ctx = browser.new_context(viewport={"width": W, "height": H}, color_scheme="dark" if dark else "light")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        for name, (tool, files) in SCENES.items():
            if which and name not in which:
                continue
            page.goto(APP + ("#/" + tool if tool else "#/"))
            page.wait_for_selector(".desk-top")
            if files:
                page.set_input_files("#file-input", [str(FX / f) for f in files])
                page.wait_for_timeout(1500)
            page.wait_for_timeout(600)
            page.screenshot(path=str(OUT / f"{name}{'-dark' if dark else ''}.png"))
        if errors:
            print("errors:", errors[:5])
        ctx.close()
    browser.close()
print("done")
