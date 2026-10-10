"""Ad-hoc: convert an Office file with the toolkit's engine (no UI) and save the PDF."""
import base64, json, pathlib, sys, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "PDF-Toolkit.html").as_uri()
src, out, fn = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page()
    logs = []
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))
    page.goto(APP); page.wait_for_selector(".nav-item")
    t0 = time.time()
    res = page.evaluate("""async ([bytes, fn]) => {
        const r = await PDFToolkit[fn](new Uint8Array(bytes));
        let s = ''; const a = r.pdf; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
        return { b64: btoa(s), pages: r.pages, notes: r.notes };
    }""", [list(src.read_bytes()), fn])
    out.write_bytes(base64.b64decode(res["b64"]))
    print(f"{fn}: {res['pages']} pages in {time.time() - t0:.1f}s, notes: {res['notes']}")
    for l in logs[:12]: print("  ", l[:400])
    b.close()
