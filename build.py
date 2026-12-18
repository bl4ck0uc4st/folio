"""Bundle the toolkit into one self-contained HTML file (no network needed at runtime)."""
import base64
import hashlib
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

helper = (ROOT / "scan" / "helper.py").read_text(encoding="utf-8")

# Offline rebuilds use only the six pinned third-party scripts already in the
# shipped HTML. Both paths validate every library before packaging it.
LIBRARIES = {
    "PDFLIB": [
        "pdf-lib/dist/pdf-lib.min.js",
        "2d8e83696f30f47709d9185b83772c1cbfb269d9127a5f2f079de117554cd72c"
    ],
    "PDFJS": [
        "pdfjs-dist/legacy/build/pdf.min.js",
        "978fd1b2d134a98e98966186a97777bebf87d8e770dadab1ece3687e21a5aa6c"
    ],
    "PDFJS_WORKER": [
        "pdfjs-dist/legacy/build/pdf.worker.min.js",
        "38cde5311957b86bc3669f93e7d2566de333a90055ed6635bef60d9bf00e96f2"
    ],
    "SORTABLE": [
        "sortablejs/Sortable.min.js",
        "bf4241bc73fef7f11c59a283a69fe8051cdd31c6d8ff5a2b9ba219e7831fcf76"
    ],
    "FFLATE": [
        "fflate/umd/index.js",
        "462ef8041fc970e3615a20a9dd2b2e3047a073b2da729ef4f02b634bba8b7b83"
    ],
    "QRCODE": [
        "qrcode-generator/qrcode.js",
        "18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780"
    ]
}
offline = "--offline" in sys.argv[1:]
if offline:
    if not OUT.exists():
        sys.exit("Offline rebuild needs the shipped dist/Folio.html. For a clean build use npm ci and python3 build.py.")
    scripts = re.findall(r"<script(?: [^>]*)?>(.*?)</script>", OUT.read_text(encoding="utf-8"), re.S)
    embedded = {hashlib.sha256(body.encode()).hexdigest(): body for body in scripts}

def library(name):
    path, expected = LIBRARIES[name]
    if offline:
        data = embedded.get(expected, "")
    else:
        data = (NM / path).read_text(encoding="utf-8")
        data = re.sub(r"(?m)^//# sourceMappingURL=.*$", "", data)
    if hashlib.sha256(data.encode()).hexdigest() != expected:
        sys.exit(f"Unexpected {name} contents. Check the pinned dependency in package-lock.json.")
    return data

parts = {
    # app.css first, then any feature stylesheets in name order.
    "CSS": "\n".join(c.read_text(encoding="utf-8") for c in sorted((ROOT / "src" / "css").glob("*.css"), key=lambda c: (c.name != "app.css", c.name))),
    "FONTS": (ROOT / "build" / "fonts.json").read_text(encoding="utf-8"),
    "HELPER": base64.b64encode(helper.encode("utf-8")).decode("ascii"),
    # DrawingML preset shapes (ECMA-376), compressed; see tools/presets.py.
    "PRESETS": base64.b64encode(zlib.compress((ROOT / "build" / "presets.json").read_bytes(), 9)).decode("ascii"),
    "PDFLIB": library("PDFLIB"),
    "PDFJS": library("PDFJS"),
    "PDFJS_WORKER": library("PDFJS_WORKER"),
    "SORTABLE": library("SORTABLE"),
    "FFLATE": library("FFLATE"),
    "QRCODE": library("QRCODE"),
    "APP": app,
}

parts["LOGO"] = (ROOT / "docs/glacier.svg").read_text(encoding="utf-8").strip()
# Keep the accompanying font and library licenses with a standalone copy too.
parts["NOTICES"] = (ROOT / "NOTICES.txt").read_text(encoding="utf-8")
for weight, face in [(400, "regular"), (700, "bold")]:
    font = (ROOT / "src/fonts" / f"dm-{face}.woff").read_bytes()
    data = base64.b64encode(font).decode("ascii")
    parts["CSS"] += f"\n@font-face{{font-family:Desk;font-weight:{weight};font-display:swap;src:url(data:font/woff;base64,{data}) format('woff')}}"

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
