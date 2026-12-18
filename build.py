"""Bundle the toolkit into one self-contained HTML file (no network needed at runtime)."""
import base64
import zlib
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).parent
NM = ROOT / "node_modules"
DIST = ROOT / "dist"
OUT = DIST / "Folio.html"
HELPER_OUT = DIST / "folio-scan-helper.py"

if not (ROOT / "build" / "fonts.json").exists():
    subprocess.run([sys.executable, str(ROOT / "tools" / "build_fonts.py")], check=True)

js_files = sorted((ROOT / "src" / "js").glob("*.js"))
app = "(function () {\n" + "\n".join(f"/* ===== {p.name} ===== */\n" + p.read_text(encoding="utf-8") for p in js_files) + "\n})();\n"
(ROOT / "build").mkdir(exist_ok=True)
(ROOT / "build" / "app.js").write_text(app, encoding="utf-8")
check = subprocess.run(["node", "--check", str(ROOT / "build" / "app.js")], capture_output=True, text=True)
if check.returncode:
    sys.exit("JavaScript syntax error:\n" + check.stderr)
# Safari before 16.4 can't parse lookbehind, and stray control characters get mangled by the HTML parser.
for p in js_files:
    src = p.read_text(encoding="utf-8")
    if re.search(r"\(\?<[=!]", src):
        sys.exit(f"{p.name}: regex lookbehind breaks older Safari")
    bad = [c for c in src if (ord(c) < 32 and c not in "\n\t\r") or ord(c) in (0xFFFE, 0xFFFF, 0x2028, 0x2029) or 0xD800 <= ord(c) <= 0xDFFF]
    if bad:
        sys.exit(f"{p.name}: contains raw control characters {sorted(set(hex(ord(c)) for c in bad))}; write them as \\u escapes")

helper = (ROOT / "scan" / "helper.py").read_text(encoding="utf-8") if (ROOT / "scan" / "helper.py").exists() else "# helper not built yet\n"

parts = {
    # app.css first, then any feature stylesheets in name order.
    "CSS": "\n".join(c.read_text(encoding="utf-8") for c in sorted((ROOT / "src" / "css").glob("*.css"), key=lambda c: (c.name != "app.css", c.name))),
    "FONTS": (ROOT / "build" / "fonts.json").read_text(encoding="utf-8"),
    "HELPER": base64.b64encode(helper.encode("utf-8")).decode("ascii"),
    # DrawingML preset shapes (ECMA-376), compressed; see tools/presets.py.
    "PRESETS": base64.b64encode(zlib.compress((ROOT / "build" / "presets.json").read_bytes(), 9)).decode("ascii"),
    "PDFLIB": (NM / "pdf-lib/dist/pdf-lib.min.js").read_text(encoding="utf-8"),
    "PDFJS": (NM / "pdfjs-dist/legacy/build/pdf.min.js").read_text(encoding="utf-8"),
    "PDFJS_WORKER": (NM / "pdfjs-dist/legacy/build/pdf.worker.min.js").read_text(encoding="utf-8"),
    "SORTABLE": (NM / "sortablejs/Sortable.min.js").read_text(encoding="utf-8"),
    "FFLATE": (NM / "fflate/umd/index.js").read_text(encoding="utf-8"),
    "QRCODE": (NM / "qrcode-generator/qrcode.js").read_text(encoding="utf-8"),
    "APP": app,
}

html = (ROOT / "src/index.html").read_text(encoding="utf-8")
for key, text in parts.items():
    # Anything that could end a <script>/<style> element early would corrupt the page.
    if re.search(r"</(script|style)|<!--", text, re.I):
        sys.exit(f"{key} contains a sequence that would break inlining")
    marker = f"/*@@{key}@@*/"
    if html.count(marker) != 1:
        sys.exit(f"marker {marker} missing or duplicated")
    html = html.replace(marker, text)

# The release number from VERSION goes into the page twice: <meta name="folio-version"> (read by the
# updaters) and FOLIO_VERSION in src/js/11-update.js (read by the app's update check).
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
if not re.fullmatch(r"\d+\.\d+\.\d+", VERSION):
    sys.exit(f"VERSION should look like 1.2.0, not {VERSION!r}")
if html.count("@@FOLIO_VERSION@@") != 2:
    sys.exit("@@FOLIO_VERSION@@ should appear twice: the meta tag in src/index.html and FOLIO_VERSION in src/js/11-update.js")
html = html.replace("@@FOLIO_VERSION@@", VERSION)

DIST.mkdir(exist_ok=True)
OUT.write_text(html, encoding="utf-8")
HELPER_OUT.write_text(helper, encoding="utf-8")
print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB), {len(js_files)} modules, version {VERSION}")

# dist/version.json, the updaters and dist/Folio.zip (see tools/release.md).
subprocess.run([sys.executable, str(ROOT / "tools" / "package.py")], check=True)
