"""Scan to PDF: page detection accuracy, the phone helper end to end, and photo clean-up."""
import json
import pathlib
import re
import signal
import subprocess
import sys
import time
import urllib.request

from PIL import Image
from playwright.sync_api import sync_playwright
from pypdf import PdfReader

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "PDF-Toolkit.html").as_uri()
SFX = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
TOKEN = "0123456789abcdef0123456789abcdef"
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


helper = subprocess.Popen([sys.executable, str(ROOT / "dist" / "pdf-toolkit-scan-helper.py"), TOKEN], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
time.sleep(1.0)

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(accept_downloads=True, viewport={"width": 1366, "height": 900})
        ctx.add_init_script(f"try {{ localStorage.setItem('pdf-toolkit/scan-pair', '{TOKEN}'); }} catch (e) {{}}")
        page = ctx.new_page()
        logs = []
        page.on("console", lambda m: logs.append((m.type, m.text)))
        page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))

        page.goto(APP + "#/scan")
        page.wait_for_selector(".nav-item")

        # ---------- Detection accuracy on synthetic photos ----------
        for name in ["scan_wood", "scan_gray", "scan_light", "scan_big"]:
            truth = json.load(open(SFX / f"{name}.json"))["corners"]
            data = list((SFX / f"{name}.jpg").read_bytes())
            q = page.evaluate("""async (bytes) => {
                const el = await PDFToolkit.blobToImage(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
                return PDFToolkit.detectQuad(el);
            }""", data)
            if not q:
                check(f"detect: {name} finds the page", False, "no quad")
                continue
            err = max(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 for a, b in zip(q, truth))
            check(f"detect: {name} corners within 2.5%", err < 0.025, f"max error {err:.3f} q={q}")

        # ---------- Phone helper, end to end ----------
        page.wait_for_selector(".scan-pill.ready", timeout=15000)
        url = page.inner_text(".scan-url").strip()
        check("helper: QR shows a phone link with this Mac's address", re.match(r"^http://[\d.]+:47321/p/[\w-]+$", url) is not None, url)
        check("helper: QR code drawn", page.locator(".qr svg").count() == 1)
        page.screenshot(path=str(OUT / "scan-ready.png"))
        phone_base = "http://127.0.0.1:47321" + url.split(":47321", 1)[1]
        html = urllib.request.urlopen(phone_base).read().decode()
        check("phone: scan page served", "Take photo" in html and "capture=\"environment\"" in html)
        bad = urllib.request.Request("http://127.0.0.1:47321/p/wrong-token", method="GET")
        try:
            urllib.request.urlopen(bad)
            check("phone: wrong link refused", False)
        except urllib.error.HTTPError as e:
            check("phone: wrong link refused", e.code == 404)
        try:
            urllib.request.urlopen(f"http://127.0.0.1:47321/api/state?t=ffffffffffffffffffffffffffffffff")
            check("desktop API needs the pairing code", False)
        except urllib.error.HTTPError as e:
            check("desktop API needs the pairing code", e.code == 403)
        for name in ["scan_wood", "scan_gray"]:
            req = urllib.request.Request(phone_base + "/upload", data=(SFX / f"{name}.jpg").read_bytes(), headers={"Content-Type": "image/jpeg"}, method="POST")
            r = json.loads(urllib.request.urlopen(req).read())
            check(f"phone: upload {name}", r.get("ok"))
        page.wait_for_selector(".scan-pill.on", timeout=10000)
        check("helper: shows phone connected", True)
        page.locator(".scan-grid .tile").nth(1).wait_for(timeout=20000)
        page.wait_for_selector(".scan-grid .tile.busy", state="detached", timeout=30000)
        urllib.request.urlopen(urllib.request.Request(phone_base + "/done", method="POST", data=b""))
        page.wait_for_selector(".toast.ok", timeout=10000)
        check("helper: phone Save announced", "phone sent 2 pages" in page.inner_text(".toasts"))
        order = page.evaluate("() => PDFToolkit.TOOL.scan.state.pages.map((p) => p.id)")
        check("helper: pages keep the order they were taken in", order == ["p1", "p2"], order)
        page.screenshot(path=str(OUT / "scan-pages.png"))
        with page.expect_download(timeout=60000) as d:
            page.click("#primary")
        path = OUT / d.value.suggested_filename
        d.value.save_as(path)
        page.wait_for_selector("#busy", state="hidden", timeout=60000)
        r = PdfReader(str(path))
        check("pdf: 2 pages", len(r.pages) == 2, len(r.pages))
        w, h = float(r.pages[0].mediabox.width), float(r.pages[0].mediabox.height)
        check("pdf: letter-shaped scan becomes a Letter page", abs(w - 612) < 1 and abs(h - 792) < 1, (w, h))
        subprocess.run(["pdftoppm", "-r", "40", "-f", "1", "-l", "1", "-png", "-singlefile", str(path), str(OUT / "scan_p1")], check=True)
        im = Image.open(OUT / "scan_p1.png").convert("L")
        W, H = im.size
        border = [im.getpixel((x, y)) for x in range(0, W, 4) for y in (2, H - 3)] + [im.getpixel((x, y)) for y in range(0, H, 4) for x in (2, W - 3)]
        check("pdf: background removed (page edges are paper, not desk)", sum(border) / len(border) > 225, sum(border) / len(border))
        dark = sum(1 for x in range(W) for y in range(H) if im.getpixel((x, y)) < 110)
        check("pdf: text survives clean-up", dark > W * H * 0.01, dark)

        # ---------- Phone deletes a page: it disappears here too ----------
        state = json.loads(urllib.request.urlopen(f"http://127.0.0.1:47321/api/state?t={TOKEN}").read())
        first = state["pages"][0]["id"]
        urllib.request.urlopen(urllib.request.Request(phone_base + f"/delete?id={first}", method="POST", data=b""))
        page.wait_for_function if False else None
        for _ in range(40):
            if page.locator(".scan-grid .tile").count() == 1:
                break
            page.wait_for_timeout(250)
        check("helper: page removed on phone is removed here", page.locator(".scan-grid .tile").count() == 1)

        # ---------- New scan clears everything ----------
        page.click("text=New scan")
        page.wait_for_selector(".scan-empty")
        state = json.loads(urllib.request.urlopen(f"http://127.0.0.1:47321/api/state?t={TOKEN}").read())
        check("helper: new scan clears pages on the helper", state["pages"] == [] and state["session"] >= 2, state)

        # ---------- Photos added from this Mac ----------
        page.set_input_files("#file-input", [str(SFX / "scan_light.jpg")])
        page.locator(".scan-grid .tile").first.wait_for(timeout=20000)
        page.wait_for_selector(".scan-grid .tile.busy", state="detached", timeout=30000)
        page.locator(".scan-grid .tile").first.dblclick()
        page.wait_for_selector(".adj-wrap .adj-handle")
        check("adjust: four corner handles", page.locator(".adj-handle").count() == 4)
        page.screenshot(path=str(OUT / "scan-adjust.png"))
        page.click(".modal-actions .btn.primary")
        page.wait_for_selector(".modal", state="detached")

        # ---------- Stop the helper from the page ----------
        page.click("text=Stop the helper")
        for _ in range(40):
            if helper.poll() is not None:
                break
            time.sleep(0.25)
        check("helper: Stop button ends the helper", helper.poll() is not None)
        page.wait_for_selector(".scan-pill.off", timeout=10000)
        errors = [l for l in logs if l[0] in ("error", "pageerror") and "ERR_CONNECTION_REFUSED" not in l[1]]
        check("no console errors", not errors, errors[:4])
        browser.close()
finally:
    if helper.poll() is None:
        helper.send_signal(signal.SIGINT)
        try:
            helper.wait(5)
        except subprocess.TimeoutExpired:
            helper.kill()
    out = helper.stdout.read() if helper.stdout else ""
    print("helper said:\n" + "\n".join("   " + l for l in out.strip().splitlines()))

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
