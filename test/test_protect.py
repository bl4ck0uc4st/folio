"""Lock PDF, Unlock PDF, Remove PDF Password, Add watermark, and opening locked PDFs everywhere.
Usage: python3 test/test_protect.py FIXTURES OUT   (FIXTURES from make_fixtures.py; encrypted ones are made here)"""
import base64
import pathlib
import subprocess
import sys

import pikepdf
from playwright.sync_api import sync_playwright
from pypdf import PdfReader
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "Folio.html").as_uri()
FX = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
EFX = FX / "protect"
OUT.mkdir(parents=True, exist_ok=True)
SHOTS = OUT / "shots"
SHOTS.mkdir(exist_ok=True)
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""), flush=True)


def run(*cmd):
    return subprocess.run([str(c) for c in cmd], capture_output=True, text=True)


def text_of(pdf, password=None, page=None):
    cmd = ["pdftotext"] + (["-upw", password] if password else []) + (["-f", page, "-l", page] if page else []) + [pdf, "-"]
    return " ".join(run(*cmd).stdout.split())


def qpdf_ok(pdf, password=None):
    r = run("qpdf", "--check", *([f"--password={password}"] if password else []), pdf)
    return r.returncode == 0, (r.stdout + r.stderr)[-300:]


def encrypted(pdf):
    return "Encrypted:      yes" in run("pdfinfo", pdf).stdout or run("qpdf", "--is-encrypted", pdf).returncode == 0


# ---------- Encrypted fixtures (every revision Folio can read) ----------
EFX.mkdir(parents=True, exist_ok=True)
base = EFX / "base.pdf"
c = canvas.Canvas(str(base), pagesize=letter)
c.setTitle("Secret plans")
for i in range(1, 4):
    c.setFont("Helvetica", 14)
    c.drawString(72, 700, f"PROTECTED PAGE {i} Hello (parens) \\ back")
    c.setFillColorRGB(0.8, 0.1, 0.1)
    c.rect(72, 500, 200, 100, fill=1)
    c.showPage()
c.save()
form = EFX / "form.pdf"
c = canvas.Canvas(str(form), pagesize=letter)
c.drawString(72, 720, "FORMPAGE name field below")
c.acroForm.textfield(name="fullname", x=72, y=640, width=240, height=24, value="Vraj Test")
c.save()
Perm = pikepdf.Permissions
CASES = {  # name: (source, pikepdf encryption options, password to type ('' = opens without one), what it is)
    "r2_user.pdf": (base, dict(owner="own2", user="user2", R=2), "user2"),
    "r3_user.pdf": (base, dict(owner="own3", user="user3", R=3), "user3"),
    "r3_restrict.pdf": (base, dict(owner="own3", user="", R=3, allow=Perm(extract=False)), ""),
    "r4_aes_user.pdf": (base, dict(owner="own4", user="user4", R=4), "user4"),
    "r4_rc4_user.pdf": (base, dict(owner="own4", user="user4", R=4, aes=False), "user4"),
    "r4_nometa.pdf": (base, dict(owner="own4", user="user4", R=4, metadata=False), "user4"),
    "r4_form.pdf": (form, dict(owner="ownf", user="", R=4), ""),
    "r6_user.pdf": (base, dict(owner="own6", user="user6", R=6), "user6"),
    "r6_restrict.pdf": (base, dict(owner="own6", user="", R=6, allow=Perm(print_lowres=False, print_highres=False, extract=False, modify_other=False)), ""),
    "r6_form.pdf": (form, dict(owner="ownf", user="userf", R=6), "userf"),
}
for name, (src, enc, _) in CASES.items():
    enc = dict(enc)
    enc.setdefault("aes", enc["R"] >= 4)
    enc.setdefault("metadata", enc["aes"])
    with pikepdf.open(src) as pdf:
        with pdf.open_metadata() as m:
            m["dc:title"] = "Secret plans"
        mode = pikepdf.ObjectStreamMode.generate if enc["R"] >= 4 else pikepdf.ObjectStreamMode.disable
        pdf.save(EFX / name, encryption=pikepdf.Encryption(**enc), object_stream_mode=mode)
run("qpdf", "--allow-weak-crypto", "--encrypt", "user5", "own5", "256", "--force-R5", "--", base, EFX / "r5_user.pdf")
CASES["r5_user.pdf"] = (base, None, "user5")
OWNER = {"r2_user.pdf": "own2", "r3_user.pdf": "own3", "r4_aes_user.pdf": "own4", "r5_user.pdf": "own5", "r6_user.pdf": "own6"}

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(accept_downloads=True, viewport={"width": 1366, "height": 860})
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append((m.type, m.text)))
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
    page.goto(APP + "#/")
    page.wait_for_selector(".home")

    # ---------- The decryption engine, inside the page ----------
    ROUNDTRIP = """async ([b64, pw]) => {
        const s = atob(b64), b = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
        const C = window.PDFToolkit.PdfCrypt;
        let h;
        try { h = C.open(b, pw); } catch (e) { return { error: e.code || e.message }; }
        const doc = await C.load(b, h);
        const out = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
        let t = '';
        for (let i = 0; i < out.length; i += 0x8000) t += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
        return { out: btoa(t), open: h.hasOpenPassword, restricted: h.restricted, owner: h.owner };
    }"""

    def roundtrip(name, pw):
        b64 = base64.b64encode((EFX / name).read_bytes()).decode()
        return page.evaluate(ROUNDTRIP, [b64, pw])

    tried = [(n, CASES[n][2]) for n in CASES] + [(n, pw) for n, pw in OWNER.items()]
    for name, pw in tried:
        r = roundtrip(name, pw)
        label = f"decrypt {name} with {'owner' if pw == OWNER.get(name) else 'user'} password {pw or '(none)'}"
        if "error" in r:
            check(label, False, r["error"])
            continue
        f = OUT / f"dec_{pathlib.Path(name).stem}_{pw or 'none'}.pdf"
        f.write_bytes(base64.b64decode(r["out"]))
        ok, detail = qpdf_ok(f)
        t = text_of(f)
        want = "FORMPAGE" if "form" in name else "PROTECTED PAGE 1 Hello (parens) \\ back"
        check(label, ok and want in t and not encrypted(f), (detail, t[:90]))
        if "form" in name:
            fields = PdfReader(str(f)).get_fields() or {}
            check(f"{name}: form field value kept", fields.get("fullname", {}).get("/V") == "Vraj Test", fields)
        else:
            check(f"{name}: title kept", (PdfReader(str(f)).metadata or {}).get("/Title") == "Secret plans")
        check(f"{name}: needs-password flag", r["open"] == bool(CASES[name][2]), r)
    for name, pw in [("r6_user.pdf", "nope"), ("r3_user.pdf", ""), ("r4_aes_user.pdf", "user6")]:
        check(f"wrong password refused: {name}", roundtrip(name, pw).get("error") == "password")

    # ---------- Locked PDFs in other tools keep real text (not flattened) ----------
    def save(selector="#primary", timeout=60000):
        with page.expect_download(timeout=timeout) as d:
            page.click(selector)
        dl = d.value
        path = OUT / dl.suggested_filename
        dl.save_as(path)
        return str(path), dl.suggested_filename

    def password(pw):
        page.wait_for_selector("#pw-modal")
        page.fill("#pw-input", pw)
        page.click("#pw-modal button.primary")

    page.goto(APP + "#/merge")
    page.wait_for_selector(".dropzone")
    page.set_input_files("#file-input", [str(EFX / "r6_user.pdf")])
    password("user6")
    page.wait_for_selector(".grid > .tile")
    page.set_input_files("#file-input", [str(FX / "a.pdf"), str(EFX / "r6_restrict.pdf")])
    page.wait_for_selector(".grid > .tile:nth-child(3)")
    check("merge: no flatten badge on locked PDFs", page.locator(".badge").count() == 0)
    path, _ = save()
    texts = [text_of(path, page=str(i)) for i in range(1, len(PdfReader(path).pages) + 1)]
    ok, detail = qpdf_ok(path)
    check("merge: locked + normal PDF output is valid and unencrypted", ok and not encrypted(path), detail)
    check("merge: locked pages keep selectable text", len(texts) == 9 and texts[0].startswith("PROTECTED PAGE 1") and texts[3].startswith("TOPMARK A1") and texts[6].startswith("PROTECTED PAGE 1"), texts)

    def shot(name):
        for dark in (False, True):
            page.locator('.theme-choice[data-theme="' + ("dark" if dark else "light") + '"]').first.click()
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS / f"{name}{'-dark' if dark else ''}.png"))
        page.locator('.theme-choice[data-theme="light"]').first.click()

    def show_enc(pdf, pw):
        return run("qpdf", "--show-encryption", f"--password={pw}", pdf).stdout

    def pike_open(pdf, pw):
        try:
            with pikepdf.open(pdf, password=pw) as d:
                return {"ok": True, "pages": len(d.pages), "owner": d.owner_password_matched, "print": d.allow.print_highres, "extract": d.allow.extract}
        except pikepdf.PasswordError:
            return {"ok": False}

    # ---------- Lock PDF ----------
    page.goto(APP + "#/lock")
    page.wait_for_selector(".dropzone")
    page.set_input_files("#file-input", [str(FX / "a.pdf")])
    page.wait_for_selector(".protect-row")
    page.click("#primary")
    check("lock: password is required", "Choose a password" in page.inner_text("#lock-err"))
    page.fill("#lock-pw", "Folio Test 1")
    page.fill("#lock-pw2", "Folio Test 2")
    page.click("#primary")
    check("lock: mismatch explained and blocked", "match" in page.inner_text("#lock-err"))
    page.fill("#lock-pw2", "Folio Test 1")
    check("lock: matching passwords enable the button", not page.is_disabled("#primary") and page.inner_text("#lock-err") == "")
    page.click(".pw-show")
    check("lock: show password", page.get_attribute("#lock-pw", "type") == "text")
    page.click(".pw-show")
    shot("lock")
    path, name = save()
    check("lock: file name", name == "a (locked).pdf", name)
    enc = show_enc(path, "Folio Test 1")
    check("lock: AES-256 (R6)", "R = 6" in enc and "AESv3" in enc, enc)
    ok, detail = qpdf_ok(path, "Folio Test 1")
    check("lock: qpdf --check passes with the password", ok, detail)
    check("lock: encrypted without the password", encrypted(path) and run("pdftotext", path, "-").returncode != 0)
    po = pike_open(path, "Folio Test 1")
    check("lock: opens in pikepdf with the password, full rights", po["ok"] and po["pages"] == 3 and po["owner"] and po["print"] and po["extract"], po)
    check("lock: wrong password fails", not pike_open(path, "folio test 1")["ok"])
    check("lock: poppler reads the text with the password", text_of(path, "Folio Test 1").startswith("TOPMARK A1"))
    (OUT / "first").mkdir(exist_ok=True)
    locked_a = str(OUT / "first" / "a (locked).pdf")
    pathlib.Path(locked_a).write_bytes(pathlib.Path(path).read_bytes())  # the next save reuses the name

    # Restrictions: no printing, no copying. Owner password is random, so the user password gives limited rights.
    page.click("text=Allow printing")
    page.click("text=Allow copying text")
    page.fill("#lock-pw", "pw2")
    page.fill("#lock-pw2", "pw2")
    path, _ = save()
    po = pike_open(path, "pw2")
    check("lock: limits on printing and copying", po["ok"] and not po["owner"] and not po["print"] and not po["extract"], po)
    page.click("text=Allow printing")
    page.click("text=Allow copying text")
    page.click(".head-actions >> text=Clear")

    # Already locked input: unlocked with its old password, locked with the new one.
    page.set_input_files("#file-input", [str(EFX / "r6_user.pdf"), str(EFX / "r3_restrict.pdf")])
    password("user6")
    page.wait_for_selector(".protect-row:nth-child(2)")
    page.fill("#lock-pw", "new-pass")
    page.fill("#lock-pw2", "new-pass")
    path, name = save()
    check("lock: several files come as a ZIP", name == "Locked PDFs.zip", name)
    import zipfile
    with zipfile.ZipFile(path) as z:
        names = sorted(z.namelist())
        z.extractall(OUT / "locked_zip")
    check("lock: ZIP holds both files", names == ["r3_restrict (locked).pdf", "r6_user (locked).pdf"], names)
    relocked = str(OUT / "locked_zip" / "r6_user (locked).pdf")
    check("lock: relocked PDF opens with the new password only", pike_open(relocked, "new-pass")["ok"] and not pike_open(relocked, "user6")["ok"] and not pike_open(relocked, "own6")["ok"])
    check("lock: relocked PDF keeps its text", text_of(relocked, "new-pass").startswith("PROTECTED PAGE 1"))

    # ---------- Unlock PDF and Remove PDF Password ----------
    page.goto(APP + "#/unlock")
    page.wait_for_selector(".dropzone")
    page.set_input_files("#file-input", [locked_a])
    password("Folio Test 1")
    page.wait_for_selector(".pdf-paper canvas")
    check("unlock: opens Reader without an export button", page.url.endswith("#/reader") and not page.locator("#primary").count())
    page.get_by_role("button", name="Remove PDF Password", exact=True).click()
    page.wait_for_selector("#remove-pw-0")
    check("remove: reader does not forward the password", page.input_value("#remove-pw-0") == "")
    page.fill("#remove-pw-0", "incorrect")
    page.click("#primary")
    page.wait_for_selector("#remove-err")
    check("remove: wrong password rejected", "didn’t work" in page.inner_text("#remove-err"))
    page.fill("#remove-pw-0", "Folio Test 1")
    path, name = save()
    check("remove: file name", name == "a (locked) (no password).pdf", name)
    ok, detail = qpdf_ok(path)
    check("remove: output valid, not encrypted, text kept", ok and not encrypted(path) and text_of(path).startswith("TOPMARK A1"), detail)
    page.click(".head-actions >> text=Clear")
    page.set_input_files("#file-input", [str(EFX / "r3_restrict.pdf"), str(EFX / "r4_form.pdf")])
    page.wait_for_selector("#remove-pw-1")
    page.fill("#remove-pw-0", "own3")
    page.fill("#remove-pw-1", "ownf")
    path, name = save()
    with zipfile.ZipFile(path) as z:
        names = sorted(z.namelist())
        z.extractall(OUT / "unlocked_zip")
    check("remove: both files unlocked with owner passwords", names == ["r3_restrict (no password).pdf", "r4_form (no password).pdf"], names)
    for n in names:
        f = str(OUT / "unlocked_zip" / n)
        ok, detail = qpdf_ok(f)
        check(f"remove: {n} valid and unencrypted", ok and not encrypted(f), detail)
    fields = PdfReader(str(OUT / "unlocked_zip" / "r4_form (no password).pdf")).get_fields() or {}
    check("remove: form keeps its field", fields.get("fullname", {}).get("/V") == "Vraj Test", fields)
    page.click(".head-actions >> text=Clear")
    page.set_input_files("#file-input", str(FX / "a.pdf"))
    page.fill("#remove-pw-0", "arbitrary")
    page.click("#primary")
    page.wait_for_selector("#remove-err")
    check("remove: plain PDF explained", "already unlocked" in page.inner_text("#remove-err"))
    shot("remove")

    # ---------- Add watermark ----------
    def page_stream(pdf, i, k):
        with pikepdf.open(pdf) as d:
            c = d.pages[i].obj.Contents
            return (c[k] if isinstance(c, pikepdf.Array) else c).read_bytes()

    page.goto(APP + "#/watermark")
    page.wait_for_selector(".dropzone")
    page.set_input_files("#file-input", [str(FX / "a.pdf")])
    page.wait_for_selector(".wm-tile .wm-paper.loaded text")
    page.fill("#wm-text", "DRAFT WM")
    page.fill("#wm-pages", "1, 3")
    check("watermark: preview only on chosen pages", page.locator(".wm-tile.wm-off").count() == 1 and page.locator(".wm-tile:not(.wm-off) .wm-svg text").count() >= 1
          and page.inner_text(".wm-tile.wm-off .tile-label") == "2")
    check("watermark: live preview text", page.locator(".wm-svg text").first.text_content() == "DRAFT WM")
    shot("watermark")
    path, name = save()
    check("watermark: file name", name == "a (watermarked).pdf", name)
    ok, detail = qpdf_ok(path)
    # Rotated text comes out letter by letter in poppler, so read the watermark with pypdf (content order).
    t = [" ".join((pg.extract_text() or "").split()) for pg in PdfReader(path).pages]
    check("watermark: valid PDF, original text kept", ok and "TOPMARK A1" in text_of(path, page="1"), (detail, t))
    check("watermark: real text on pages 1 and 3 only", "DRAFT WM" in t[0] and "DRAFT WM" not in t[1] and "DRAFT WM" in t[2], t)
    import PIL.Image
    run("pdftoppm", "-r", "40", "-f", "1", "-l", "1", "-png", "-singlefile", path, OUT / "wm1")
    im = PIL.Image.open(OUT / "wm1.png").convert("RGB")
    reddish = sum(1 for x in range(im.size[0]) for y in range(im.size[1]) if (lambda c: c[0] > 200 and c[0] - c[1] > 25 and c[0] - c[2] > 25)(im.getpixel((x, y))))
    check("watermark: drawn see-through red", reddish > 80, reddish)

    # Tiled, behind the content
    page.click(".seg button:has-text('Tiled')")
    page.click(".seg button:has-text('Behind')")
    page.fill("#wm-pages", "")
    path, _ = save()
    t = PdfReader(path).pages[0].extract_text() or ""
    check("watermark: tiled repeats across the page", t.count("DRAFT WM") >= 6, t.count("DRAFT WM"))
    first = page_stream(path, 0, 0)
    check("watermark: behind the page content (drawn first)", b"gs" in first and b"Tj" in first, first[:120])
    page.click(".seg button:has-text('Center')")
    page.click(".seg button:has-text('On top')")

    # Picture watermark
    page.click(".seg button:has-text('Picture')")
    check("watermark: button waits for a picture", page.is_disabled("#primary"))
    page.set_input_files("#wm-image", str(FX / "shot.png"))
    page.wait_for_selector(".wm-svg image")
    path, _ = save()
    imgs = run("pdfimages", "-list", path).stdout.strip().splitlines()[2:]
    pages_with = sorted({int(l.split()[0]) for l in imgs})
    check("watermark: picture on every page", pages_with == [1, 2, 3], imgs[:4])
    ok, detail = qpdf_ok(path)
    check("watermark: picture output valid", ok, detail)
    page.click(".seg button:has-text('Text')")

    # A locked PDF: watermarked copy keeps real text (decrypted, not flattened)
    page.set_input_files("#file-input", [str(EFX / "r6_user.pdf")])
    password("user6")
    page.wait_for_selector(".wm-tile .wm-paper.loaded text")
    path, name = save()
    t = PdfReader(path).pages[0].extract_text() or ""
    check("watermark: locked PDF keeps text, gets watermark", name == "r6_user (watermarked).pdf" and "PROTECTED PAGE 1" in t and "DRAFT WM" in t and not encrypted(path), t)

    errors = [l for l in logs if l[0] == "pageerror"]
    check("no page errors", not errors, errors[:3])
    browser.close()

failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
