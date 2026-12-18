"""Lock PDF, Unlock PDF, Add watermark, and opening locked PDFs everywhere.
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

    errors = [l for l in logs if l[0] == "pageerror"]
    check("no page errors", not errors, errors[:3])
    browser.close()

failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
