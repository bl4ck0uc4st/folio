"""Bundle the toolkit into one self-contained HTML file (no network needed at runtime)."""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).parent
NM = ROOT / "node_modules"
OUT = ROOT / "dist" / "PDF-Toolkit.html"

parts = {
    "CSS": ROOT / "src/app.css",
    "PDFLIB": NM / "pdf-lib/dist/pdf-lib.min.js",
    "PDFJS": NM / "pdfjs-dist/legacy/build/pdf.min.js",
    "PDFJS_WORKER": NM / "pdfjs-dist/legacy/build/pdf.worker.min.js",
    "SORTABLE": NM / "sortablejs/Sortable.min.js",
    "FFLATE": NM / "fflate/umd/index.js",
    "APP": ROOT / "src/app.js",
}

html = (ROOT / "src/index.html").read_text(encoding="utf-8")
for key, path in parts.items():
    text = path.read_text(encoding="utf-8")
    # Anything that could end a <script>/<style> element early would corrupt the page.
    if re.search(r"</(script|style)|<!--", text, re.I):
        sys.exit(f"{path} contains a sequence that would break inlining")
    marker = f"/*@@{key}@@*/"
    if html.count(marker) != 1:
        sys.exit(f"marker {marker} missing or duplicated")
    html = html.replace(marker, text)

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(html, encoding="utf-8")
print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB)")
