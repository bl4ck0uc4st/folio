"""Fill Adobe form: open dynamic XFA forms (IRCC-style), type answers, save, reopen, print; and the
"this is an Adobe form" hint in other tools.

Usage: python3 test/test_xfa.py FIXTURES OUT [FORMS]
FORMS is an optional folder with real forms (imm5257e.pdf, xfa_filled_imm1344e.pdf, imm5645e.pdf,
xfa_without_dr_fonts.pdf). Checks that need one of them are skipped when it's missing.
"""
import pathlib
import subprocess
import sys
import xml.etree.ElementTree as ET

import pikepdf
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "Folio.html").as_uri()
FX = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
FORMS = pathlib.Path(sys.argv[3]) if len(sys.argv) > 3 else FX
OUT.mkdir(parents=True, exist_ok=True)
SHOTS = OUT / "shots"
SHOTS.mkdir(exist_ok=True)
SAMPLE = FX / "xfa_sample.pdf"
if not SAMPLE.exists():
    subprocess.run([sys.executable, str(ROOT / "test" / "make_xfa_fixture.py"), str(FX)], check=True)
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


def skip(name):
    print("SKIP " + name)


def qpdf_ok(path):
    r = subprocess.run(["qpdf", "--check", str(path)], capture_output=True, text=True)
    return r.returncode == 0 and "No syntax or stream encoding errors" in r.stdout


def text_of(path):
    return " ".join(subprocess.run(["pdftotext", str(path), "-"], capture_output=True, text=True).stdout.split())


def data_values(path):
    """Leaf values from the XFA datasets in a PDF, by element name (last one wins)."""
    with pikepdf.open(path) as pdf:
        xfa = pdf.Root.AcroForm.XFA
        xml = next(xfa[i + 1].read_bytes() for i in range(0, len(xfa), 2) if str(xfa[i]) == "datasets")
    out = {}
    for el in ET.fromstring(xml).iter():
        if len(el) == 0 and el.text:
            out[el.tag.split("}")[-1]] = el.text
    return out


with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []

    def new_page(dark=False):
        ctx = browser.new_context(accept_downloads=True, viewport={"width": 1366, "height": 900}, color_scheme="dark" if dark else "light")
        ctx.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));")
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        return pg

    page = new_page()

    def open_form(path, wait=".xf-page .xfaLayer"):
        page.goto(APP + "#/xfa")
        page.wait_for_selector("#file-input", state="attached")
        page.set_input_files("#file-input", str(path))
        for _ in range(900):  # until the tool shows this file
            name, phase = page.evaluate("""() => { const s = window.PDFToolkit.TOOL.xfa.state, src = s.srcId && window.PDFToolkit.sources.get(s.srcId);
                return [src ? src.name : null, s.phase]; }""")
            if name == path.name and phase not in (None, "loading"):
                break
            page.wait_for_timeout(100)
        page.wait_for_selector(wait, timeout=60000)
        page.wait_for_timeout(300)

    def field(name, kind="input, textarea", nth=0):
        return page.locator(f'[xfaname="{name}"]').locator(kind).nth(nth)

    def save_as(name, timeout=60000):
        with page.expect_download(timeout=timeout) as d:
            page.click("#primary")
        path = OUT / name
        d.value.save_as(path)
        page.wait_for_timeout(200)
        return path, d.value.suggested_filename

    # ---- A small dynamic form made by make_xfa_fixture.py ----
    open_form(SAMPLE)
    check("sample: both form pages show", page.locator(".xf-page").count() == 2)
    body = page.inner_text("#content")
    check("sample: no 'Please wait' placeholder", "Please wait" not in body and "Sample visitor application" in body, body[:120])
    check("sample: has typeable boxes", page.locator(".xf-page input, .xf-page textarea, .xf-page select").count() >= 6)
    field("FamilyName").fill("Tremblay")
    field("GivenName").fill("Zoë Café")
    field("Country", "select").select_option("India")
    field("Married", "input").check()
    field("Yes", "input").check()
    field("Details").fill("Visiting family.\nTwo weeks.")
    check("sample: unsaved answers are noticed", page.evaluate("() => window.PDFToolkit.TOOL.xfa.dirty()"))
    saved, suggested = save_as("sample_filled.pdf")
    check("sample: saved name", suggested == "xfa_sample (filled).pdf", suggested)
    check("sample: saved file passes qpdf --check", qpdf_ok(saved))
    vals = data_values(saved)
    want = {"FamilyName": "Tremblay", "GivenName": "Zoë Café", "Country": "India", "Married": "1", "Visited": "Y", "Details": "Visiting family.\nTwo weeks."}
    check("sample: answers are in the form's data", all(vals.get(k) == v for k, v in want.items()), str({k: vals.get(k) for k in want}))
    with pikepdf.open(saved) as pdf:
        check("sample: still an Adobe form", bool(pdf.Root.get("/NeedsRendering")) and "/XFA" in pdf.Root.AcroForm)
    check("sample: saved clears 'not saved'", not page.evaluate("() => window.PDFToolkit.TOOL.xfa.dirty()"))

    # Print view -> Chromium's print-to-PDF stands in for "Save as PDF" in the print window.
    page.evaluate("() => window.PDFToolkit.formPrint.start()")
    printed = OUT / "sample_printed.pdf"
    page.pdf(path=str(printed), prefer_css_page_size=True, print_background=True)
    page.evaluate("() => window.PDFToolkit.formPrint.end()")
    ptext = text_of(printed)
    with pikepdf.open(printed) as pdf:
        npages, box = len(pdf.pages), [round(float(x)) for x in pdf.pages[0].mediabox]
    check("print: one sheet per form page, letter size", npages == 2 and box[2:] == [612, 792], f"{npages} {box}")
    check("print: answers and labels are on paper", all(s in ptext for s in ["Tremblay", "Zoë Café", "India", "Visiting family", "Family name"]), ptext[:200])
    check("print: no 'Please wait' and no app chrome", "Please wait" not in ptext and "Save filled form" not in ptext, ptext[:200])
    check("print: view removed afterwards", page.locator("#xf-print").count() == 0)

    # Reopen the saved form: the answers come back.
    open_form(saved)
    check("reopen: typed text is back", field("FamilyName").input_value() == "Tremblay" and field("GivenName").input_value() == "Zoë Café")
    check("reopen: choices are back", field("Country", "select").input_value() == "India" and field("Married", "input").is_checked() and field("Yes", "input").is_checked())

    # Zoom keeps the page box and the form layer in step.
    page.click('button[aria-label="Zoom in"]')
    page.wait_for_timeout(150)
    sizes = page.evaluate("""() => { const p = document.querySelector('.xf-page'), l = p.querySelector('.xfaLayer');
        return [p.getBoundingClientRect().width, l.getBoundingClientRect().width]; }""")
    check("zoom: form layer fills the page", abs(sizes[0] - sizes[1]) < 2, str(sizes))
    page.click("text=Fit")

    # ---- Other tools point Adobe forms here ----
    page.goto(APP + "#/merge")
    page.wait_for_selector("#file-input", state="attached")
    page.set_input_files("#file-input", [str(printed), str(SAMPLE)])
    hint_toast = page.locator(".toast", has_text="is an Adobe form")
    hint_toast.wait_for(timeout=30000)
    check("merge: hint names the Adobe form only", "xfa_sample.pdf" in hint_toast.inner_text() and page.locator(".toast", has_text="sample_printed").count() == 0, hint_toast.inner_text())
    hint_toast.locator(".t-act").click()
    page.wait_for_selector(".xf-page .xfaLayer", timeout=60000)
    tool_now = page.evaluate("() => { const t = window.PDFToolkit.TOOL.xfa; return [window.PDFToolkit.S.tool, window.PDFToolkit.sources.get(t.state.srcId).name]; }")
    check("merge: hint button opens the form in Fill Adobe form", tool_now == ["xfa", "xfa_sample.pdf"], str(tool_now))
    check("merge: the file stays in Merge too", page.evaluate("() => window.PDFToolkit.TOOL.merge.state.items.length") == 2)

    # ---- A real IRCC form: IMM 5257 (visitor visa), owner-password protected, fonts embedded ----
    imm = FORMS / "imm5257e.pdf"
    if imm.exists():
        open_form(imm)
        check("IMM 5257: all 5 pages", page.locator(".xf-page").count() == 5)
        txt = page.inner_text("#content")
        check("IMM 5257: real form, not the placeholder", "APPLICATION FOR VISITOR VISA" in txt and "Please wait" not in txt)
        check("IMM 5257: 'JavaScript has been disabled' note hidden", page.locator(".xf-script-note").count() >= 1 and not page.locator(".xf-script-note").first.is_visible())
        page.screenshot(path=str(SHOTS / "xfa-imm5257.png"))
        field("FamilyName").fill("Patel")
        field("GivenName").fill("Vraj Test")
        field("PlaceBirthCity").fill("Ahmedabad")
        saved5257, _ = save_as("imm5257e_filled.pdf", timeout=120000)
        check("IMM 5257: saved file passes qpdf --check", qpdf_ok(saved5257))
        v = data_values(saved5257)
        check("IMM 5257: answers in the form's data", v.get("PlaceBirthCity") == "Ahmedabad" and "Patel" in (v.get("FamilyName") or ""), str({k: v.get(k) for k in ("FamilyName", "PlaceBirthCity")}))
        open_form(saved5257)
        check("IMM 5257: reopened with answers", field("PlaceBirthCity").input_value() == "Ahmedabad")
    else:
        skip("IMM 5257 (imm5257e.pdf not found)")

    filled = FORMS / "xfa_filled_imm1344e.pdf"
    if filled.exists():
        open_form(filled)
        vals_dom = page.evaluate("() => [...document.querySelectorAll('.xf-page input, .xf-page textarea')].map((e) => e.value).join('|')")
        check("IMM 1344 (filled): existing answers show", "Gauss" in vals_dom and "Brunswick" in vals_dom)
        fams = page.evaluate("() => getComputedStyle(document.querySelector('.xf-page .xfaFont[style*=\"font-family\"]')).fontFamily")
        check("IMM 1344: missing fonts fall back to a sans font", "Folio Form Sans" in fams, fams)
    else:
        skip("IMM 1344 (xfa_filled_imm1344e.pdf not found)")

    hybrid = FORMS / "imm5645e.pdf"
    if hybrid.exists():
        open_form(hybrid, ".xf-note")
        check("IMM 5645 (regular fillable PDF): explained", "regular fillable PDF" in page.inner_text("#content"))
    else:
        skip("IMM 5645 (imm5645e.pdf not found)")
    broken = FORMS / "xfa_without_dr_fonts.pdf"
    if broken.exists():
        open_form(broken, ".xf-note")
        check("form pdf.js can't lay out: friendly note", "can't lay out" in page.inner_text("#content"))
    else:
        skip("layout failure (xfa_without_dr_fonts.pdf not found)")

    # ---- Dark mode: pages stay white paper ----
    dpage = new_page(dark=True)
    page = dpage
    open_form(SAMPLE)
    bg = page.evaluate("() => getComputedStyle(document.querySelector('.xf-page')).backgroundColor")
    check("dark mode: form page stays white", bg == "rgb(255, 255, 255)", bg)
    if imm.exists():
        open_form(imm)
        page.screenshot(path=str(SHOTS / "xfa-imm5257-dark.png"))
    csp = page.evaluate("() => window.__csp")
    check("no CSP violations", not csp, str(csp))
    browser.close()

check("no page errors", not errors, "; ".join(errors[:5]))
failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
