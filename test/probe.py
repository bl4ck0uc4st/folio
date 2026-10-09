"""Ad-hoc: run a JS snippet in the toolkit page against a file and print the result."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "PDF-Toolkit.html").as_uri()
f, js = sys.argv[1], sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page()
    page.on("console", lambda m: print("console:", m.text) if m.type in ("error", "warning") else None)
    page.goto(APP); page.wait_for_selector(".nav-item")
    data = list(pathlib.Path(f).read_bytes())
    res = page.evaluate("""async ([bytes, name]) => {
        const file = new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
        const T = PDFToolkit;
        const src = await T.createSource(file, 'pdf');
        """ + js + """
    }""", [data, pathlib.Path(f).name])
    print(json.dumps(res, indent=1, default=str)[:6000])
    b.close()
