"""Versions and updates: release files, the update check (banner, dialog, "Not now", daily limit, offline),
updating in place (File System Access, stubbed), the verified download, the updater scripts and the network lock.

    python3 test/test_update.py OUT        (run build.py first; screenshots go to OUT/shots)
"""
import base64
import functools
import hashlib
import http.server
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import threading
import zipfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "out-update").resolve()
SHOTS = OUT / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)
BASE = "https://raw.githubusercontent.com/bl4ck0uc4st/folio/"
VERSION = (ROOT / "VERSION").read_text().strip()
major, minor, _ = (int(x) for x in VERSION.split("."))
NEW = f"{major}.{minor + 1}.0"
NEWER = f"{major}.{minor + 2}.0"
SHORT_NEW = f"{major}.{minor + 1}"
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


sha = lambda b: hashlib.sha256(b).hexdigest()
HTML = (DIST / "Folio.html").read_bytes()
HELPER = (DIST / "folio-scan-helper.py").read_bytes()


def as_version(html, v):
    """A copy of Folio that says it's version v."""
    out = html.replace(f'<meta name="folio-version" content="{VERSION}">'.encode(), f'<meta name="folio-version" content="{v}">'.encode())
    return out.replace(f"const FOLIO_VERSION = '{VERSION}';".encode(), f"const FOLIO_VERSION = '{v}';".encode())


NEW_HTML = as_version(HTML, NEW)
NEW_HELPER = HELPER + b"\n# newer helper\n"


def manifest(v, data, base=BASE, sha_override=None, helper=NEW_HELPER):
    return {
        "app": "Folio", "version": v, "released": "2027-01-15",
        "summary": "Lock and unlock PDFs, watermarks, and more.",
        "notes": ["Lock PDF and Unlock PDF.", "Watermark: stamp text across your pages.", "Smaller compressed files."],
        "html_url": f"{base}v{v}/dist/Folio.html", "html_sha256": sha_override or sha(data), "html_size": len(data),
        "helper_url": f"{base}v{v}/dist/folio-scan-helper.py", "helper_sha256": sha(helper), "helper_size": len(helper),
    }


# ---------- Release files ----------
info = json.loads((DIST / "version.json").read_text())
check("version.json: version comes from VERSION", info["version"] == VERSION, info["version"])
check("version.json: Folio.html fingerprint and size", info["html_sha256"] == sha(HTML) and info["html_size"] == len(HTML))
check("version.json: scan helper fingerprint", info["helper_sha256"] == sha(HELPER))
check("version.json: links pinned to the release tag", info["html_url"] == f"{BASE}v{VERSION}/dist/Folio.html" and info["helper_url"] == f"{BASE}v{VERSION}/dist/folio-scan-helper.py")
check("version.json: notes and summary from CHANGELOG.md", len(info["notes"]) >= 1 and info["summary"], info)
check("page carries its version (meta + FOLIO_VERSION)", f'<meta name="folio-version" content="{VERSION}">'.encode() in HTML[:2048] and f"const FOLIO_VERSION = '{VERSION}';".encode() in HTML)
with zipfile.ZipFile(DIST / "Folio.zip") as z:
    names = {i.filename: i for i in z.infolist()}
    want = ["Folio/", "Folio/Folio.html", "Folio/folio-scan-helper.py", "Folio/Update Folio.command", "Folio/Update Folio.bat", "Folio/Read me.txt"]
    check("zip: a Folio folder with everything in it", sorted(names) == sorted(want), sorted(names))
    check("zip: Update Folio.command is executable", (names["Folio/Update Folio.command"].external_attr >> 16) & 0o777 == 0o755)
    bat = z.read("Folio/Update Folio.bat")
    check("zip: Update Folio.bat is ASCII with Windows line endings", bat.decode("ascii") and bat.count(b"\r\n") == bat.count(b"\n") and b"\r\n" in bat)
    check("zip: the .bat holds its PowerShell part once", bat.count(b"##POWERSHELL##") == 1)
    cmd = z.read("Folio/Update Folio.command")
    check("zip: Update Folio.command has Unix line endings", b"\r" not in cmd and cmd.startswith(b"#!/bin/bash\n"))
    check("zip: same Folio.html as dist", z.read("Folio/Folio.html") == HTML)
    readme = z.read("Folio/Read me.txt").decode()
    check("zip: read-me explains opening, updating and the macOS first run", all(s in readme for s in ("Double-click Folio.html", "Update Folio", "Open Anyway", "Older versions")))


# ---------- A fake GitHub for the browser ----------
class FakeGitHub:
    def __init__(self):
        self.info, self.files, self.hits, self.fail = None, {}, [], False

    def handle(self, route, request):
        path = request.url[len(BASE):]
        self.hits.append(path)
        if self.fail:
            return route.abort("internetdisconnected")
        cors = {"Access-Control-Allow-Origin": "*", "Content-Type": "text/plain; charset=utf-8"}
        if path == "main/version.json" and self.info is not None:
            return route.fulfill(status=200, body=json.dumps(self.info), headers=cors)
        if path in self.files:
            return route.fulfill(status=200, body=self.files[path], headers=cors)
        return route.fulfill(status=404, body="404: Not Found", headers=cors)

    def checks(self):
        return sum(1 for p in self.hits if p == "main/version.json")


STUB_PICKER = """
window.showSaveFilePicker = async (opts) => {
  window.__pickerOpts = opts;
  return {
    kind: 'file', name: 'Folio.html',
    async queryPermission() { return 'granted'; },
    async requestPermission() { return 'granted'; },
    async getFile() { return new File([''], 'Folio.html'); },
    async createWritable() {
      const parts = [];
      return {
        async write(d) { parts.push(d); },
        async abort() {},
        async close() {
          const u8 = new Uint8Array(await new Blob(parts).arrayBuffer());
          let s = '';
          for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
          await window.__saveWritten(btoa(s));
        },
      };
    },
  };
};
"""
NO_PICKER = "delete window.showSaveFilePicker; delete Window.prototype.showSaveFilePicker;"
NOT_AUTOMATED = "Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });"


def site(name, html=HTML):
    d = OUT / name
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    (d / "Folio.html").write_bytes(html)
    return d / "Folio.html"


def code_errors(logs):
    """Errors from Folio's code (the browser's own "Failed to load resource" network lines aren't ours)."""
    return [l for l in logs if l[0] == "pageerror" or (l[0] == "error" and "Failed to load resource" not in l[1])]


def set_update_prefs(page, **kw):
    page.evaluate("""(kw) => {
        const p = JSON.parse(localStorage.getItem('pdf-toolkit/v2') || '{}');
        p.update = Object.assign(p.update || {}, kw);
        localStorage.setItem('pdf-toolkit/v2', JSON.stringify(p));
    }""", kw)


with sync_playwright() as p:
    browser = p.chromium.launch()
    writes, target = [], {"path": None}

    def save_written(b64):
        data = base64.b64decode(b64)
        writes.append(data)
        target["path"].parent.mkdir(parents=True, exist_ok=True)
        target["path"].write_bytes(data)

    def context(gh, picker=True, dark=False, automated=False):
        ctx = browser.new_context(accept_downloads=True, viewport={"width": 1280, "height": 820}, color_scheme="dark" if dark else "light")
        if not automated:
            ctx.add_init_script(NOT_AUTOMATED)
        ctx.add_init_script(STUB_PICKER if picker else NO_PICKER)
        ctx.expose_function("__saveWritten", save_written)
        ctx.route(BASE + "**", gh.handle)
        ctx.route("https://example.com/**", lambda r, q: r.fulfill(status=200, body="ok", headers={"Access-Control-Allow-Origin": "*"}))
        page = ctx.new_page()
        logs = []
        page.on("console", lambda m: logs.append((m.type, m.text)))
        page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
        return ctx, page, logs

    def open_app(page, path):
        page.goto(path.as_uri())
        page.wait_for_selector("#home-version")

    # ---------- Newer version: banner, dialog, "Not now" ----------
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML)
    ctx, page, logs = context(gh)
    app = site("site-banner")
    open_app(page, app)
    page.wait_for_selector("#update-banner.in", timeout=15000)
    banner = page.inner_text("#update-banner")
    check("banner: shows the newer version and its summary", f"Folio {SHORT_NEW} is available" in banner and "watermarks" in banner, banner)
    foot = page.inner_text("#home-version")
    check("footer: current version and the new one", f"Folio {VERSION}" in foot and f"Folio {SHORT_NEW} is available" in foot, foot)
    page.wait_for_timeout(400)
    page.screenshot(path=str(SHOTS / "update-banner-light.png"))
    page.click("#upd-whats-new")
    page.wait_for_selector('#update-dialog [data-view="available"]')
    dlg = page.inner_text("#update-dialog")
    check("dialog: notes, privacy note and the automatic-check setting",
          "Watermark: stamp text across your pages." in dlg and "your files never leave this computer" in dlg and "Check for updates automatically" in dlg, dlg)
    check("dialog: Chrome offers to update in place", page.is_visible("#upd-update-now") and page.is_visible("#upd-download"))
    page.screenshot(path=str(SHOTS / "update-dialog-light.png"))
    page.keyboard.press("Escape")
    page.click("#upd-later")
    page.wait_for_timeout(300)
    check("Not now: the banner goes away", page.locator("#update-banner").count() == 0)
    set_update_prefs(page, last=0)
    page.reload()
    page.wait_for_selector("#home-version")
    page.wait_for_timeout(2600)
    check("Not now: stays hidden for that version after a new check", page.locator("#update-banner").count() == 0 and gh.checks() == 2, gh.checks())
    gh.info = manifest(NEWER, as_version(HTML, NEWER))
    set_update_prefs(page, last=0)
    page.reload()
    page.wait_for_selector("#update-banner.in", timeout=15000)
    check("Not now: a later version shows again", f"Folio {major}.{minor + 2} is available" in page.inner_text("#update-banner"))
    check("no errors from Folio's code", not code_errors(logs), code_errors(logs)[:4])
    ctx.close()

    # ---------- Same or older version: nothing; once a day at most ----------
    for label, v in (("same", VERSION), ("older", "0.9.0")):
        gh = FakeGitHub()
        gh.info = manifest(v, as_version(HTML, v))
        ctx, page, logs = context(gh)
        open_app(page, site("site-same"))
        page.wait_for_timeout(2600)
        check(f"{label} version: no banner", gh.checks() == 1 and page.locator("#update-banner").count() == 0, gh.hits)
        if label == "same":
            page.reload()
            page.wait_for_selector("#home-version")
            page.wait_for_timeout(2600)
            check("daily limit: no second check right away", gh.checks() == 1, gh.hits)
            page.evaluate("() => { const p = JSON.parse(localStorage.getItem('pdf-toolkit/v2')); p.update.last = Date.now() - 25 * 3600e3; localStorage.setItem('pdf-toolkit/v2', JSON.stringify(p)); }")
            page.reload()
            page.wait_for_selector("#home-version")
            page.wait_for_timeout(2600)
            check("daily limit: checks again after a day", gh.checks() == 2, gh.hits)
            page.click("#check-updates")
            page.wait_for_selector('#update-dialog [data-view="uptodate"]')
            check("Check for updates: says it's up to date", "Folio is up to date" in page.inner_text("#update-dialog"))
            page.click("#upd-done")
            gh.fail = True
            page.click("#check-updates")
            page.wait_for_selector('#update-dialog [data-view="check-failed"]')
            check("Check for updates: says when GitHub can't be reached", "Couldn’t check for updates" in page.inner_text("#update-dialog"))
            page.click("#upd-close")
            gh.fail = False
            page.uncheck("#home-version .upd-auto input")
            set_update_prefs(page, last=0)
            before = gh.checks()
            page.reload()
            page.wait_for_selector("#home-version")
            page.wait_for_timeout(2600)
            check("automatic checks off: no request", gh.checks() == before and not page.is_checked("#home-version .upd-auto input"), gh.hits)
        ctx.close()

    # ---------- Offline or failing: silent ----------
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML)
    gh.fail = True
    ctx, page, logs = context(gh)
    open_app(page, site("site-offline"))
    page.wait_for_timeout(2800)
    check("failed check: no banner, nothing shown", gh.checks() == 1 and page.locator("#update-banner, .modal, .toast").count() == 0)
    check("failed check: no errors from Folio's code", not code_errors(logs), code_errors(logs)[:4])
    ctx.close()
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML)
    ctx, page, logs = context(gh)
    ctx.set_offline(True)
    open_app(page, site("site-offline"))
    page.wait_for_timeout(2600)
    check("offline: doesn't even try", gh.checks() == 0, gh.hits)
    ctx.set_offline(False)
    page.wait_for_selector("#update-banner.in", timeout=15000)
    check("back online: checks then", gh.checks() == 1)
    ctx.close()

    # ---------- Automated browsers never check by themselves ----------
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML)
    ctx, page, logs = context(gh, automated=True)
    open_app(page, site("site-auto"))
    page.wait_for_timeout(2600)
    check("automated browser: no automatic check", gh.checks() == 0)
    ctx.close()

    # ---------- Checksum mismatch is refused ----------
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML, sha_override=sha(b"something else"))
    gh.files[f"v{NEW}/dist/Folio.html"] = NEW_HTML
    ctx, page, logs = context(gh)
    target["path"] = OUT / "site-bad" / "written.html"
    writes.clear()
    open_app(page, site("site-bad"))
    page.wait_for_selector("#update-banner.in", timeout=15000)
    page.click("#upd-update")
    page.wait_for_selector('#update-dialog [data-view="mismatch"]', timeout=20000)
    text = page.inner_text("#update-dialog")
    check("mismatch: refused with a clear message", "Update stopped for safety" in text and "Nothing on this computer was changed" in text, text)
    check("mismatch: nothing written", not writes)
    gh.info = manifest(NEW, NEW_HTML)
    gh.files[f"v{NEW}/dist/Folio.html"] = as_version(HTML, "9.9.9")
    gh.info["html_sha256"], gh.info["html_size"] = sha(gh.files[f"v{NEW}/dist/Folio.html"]), len(gh.files[f"v{NEW}/dist/Folio.html"])
    page.click("#upd-retry")
    page.wait_for_selector('#update-dialog [data-view="mismatch"]', timeout=20000)
    check("mismatch: a file claiming another version is refused too", not writes)
    ctx.close()

    # ---------- In place (Chrome/Edge): writes the verified file, reloads into it ----------
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML)
    gh.files[f"v{NEW}/dist/Folio.html"] = NEW_HTML
    ctx, page, logs = context(gh)
    app = site("site-inplace")
    target["path"] = app
    writes.clear()
    open_app(page, app)
    page.wait_for_selector("#update-banner.in", timeout=15000)
    page.click("#upd-update")
    page.wait_for_selector('#update-dialog [data-view="ready"]', timeout=20000)
    ready = page.inner_text("#update-dialog")
    check("in place: asks for the current Folio file, showing where it is", "choose your current Folio file" in ready and "site-inplace" in ready, ready)
    page.click("#upd-choose")
    page.wait_for_selector(f"text=Folio is updated to version {SHORT_NEW}.", timeout=20000)
    check("in place: wrote exactly the new file", len(writes) == 1 and writes[0] == NEW_HTML)
    check("in place: reloaded into the new version", page.evaluate("() => window.PDFToolkit.update.FOLIO_VERSION") == NEW and app.read_bytes() == NEW_HTML)
    check("in place: no banner once up to date", page.locator("#update-banner").count() == 0)
    check("in place: no errors from Folio's code", not code_errors(logs), code_errors(logs)[:4])
    ctx.close()

    # ---------- In place, but saved somewhere else ----------
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML)
    gh.files[f"v{NEW}/dist/Folio.html"] = NEW_HTML
    ctx, page, logs = context(gh)
    app = site("site-elsewhere")
    target["path"] = OUT / "site-elsewhere" / "Other folder" / "Folio.html"
    writes.clear()
    open_app(page, app)
    page.wait_for_selector("#update-banner.in", timeout=15000)
    page.click("#upd-update")
    page.wait_for_selector("#upd-choose", timeout=20000)
    page.click("#upd-choose")
    page.wait_for_selector('#update-dialog [data-view="elsewhere"]', timeout=20000)
    text = page.inner_text("#update-dialog")
    check("saved elsewhere: explains where the new copy went", "wasn’t updated" in text and "Folio.html" in text and "site-elsewhere" in text, text)
    check("saved elsewhere: this copy is unchanged", app.read_bytes() == HTML and writes and writes[0] == NEW_HTML)
    ctx.close()

    # ---------- Safari/Firefox: instructions and a verified download ----------
    gh = FakeGitHub()
    gh.info = manifest(NEW, NEW_HTML)
    gh.files[f"v{NEW}/dist/Folio.html"] = NEW_HTML
    ctx, page, logs = context(gh, picker=False, dark=True)
    ctx.add_init_script("Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' });")  # Safari on a Mac
    open_app(page, site("site-safari"))
    check("no File System Access in this browser", page.evaluate("() => typeof window.showSaveFilePicker") == "undefined")
    page.wait_for_selector("#update-banner.in", timeout=15000)
    page.click("#upd-update")
    page.wait_for_selector('#update-dialog [data-view="available"]')
    text = page.inner_text("#update-dialog")
    check("Safari: explains the Update Folio file", "Update Folio" in text and "replaces this copy and opens it" in text and "site-safari" in text, text)
    check("Safari on a Mac: explains the one-time Open Anyway step", "Privacy & Security" in text and "Open Anyway" in text, text)
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "update-dialog-dark.png"))
    with page.expect_download(timeout=20000) as dl:
        page.click("#upd-download-new")
    got = pathlib.Path(dl.value.path()).read_bytes()
    check("Safari: downloads the verified new Folio.html", got == NEW_HTML and dl.value.suggested_filename == "Folio.html", dl.value.suggested_filename)
    page.wait_for_selector('#update-dialog [data-view="saved"]')
    check("Safari: says what to do with it", "in place of the old Folio.html" in page.inner_text("#update-dialog"))
    page.click("#upd-done")
    page.screenshot(path=str(SHOTS / "update-banner-dark.png"))

    # ---------- SHA-256 without WebCrypto matches hashlib ----------
    lengths = [0, 1, 3, 55, 56, 63, 64, 65, 119, 120, 1000, 100003]
    got = page.evaluate("""(lengths) => lengths.map((n) => {
        const b = new Uint8Array(n);
        for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) & 255;
        return window.PDFToolkit.update.sha256Fallback(b);
    })""", lengths)
    want = [sha(bytes(((i * 31 + 7) & 255) for i in range(n))) for n in lengths]
    check("SHA-256 fallback matches hashlib", got == want, [n for n, a, b in zip(lengths, got, want) if a != b])

    # ---------- The network lock ----------
    res = page.evaluate(f"""async () => {{
        const tryFetch = async (u) => {{ try {{ const r = await fetch(u); return r.ok ? 'ok' : 'status ' + r.status; }} catch (e) {{ return 'blocked'; }} }};
        return {{
            other: await tryFetch('https://example.com/steal'),
            otherRepo: await tryFetch('https://raw.githubusercontent.com/someone/else/main/version.json'),
            escape: await tryFetch('{BASE}../../someone/else/main/x.json'),
            ours: await tryFetch('{BASE}main/version.json'),
        }};
    }}""")
    check("CSP: other sites are blocked", res["other"] == "blocked", res)
    check("CSP: other GitHub repos are blocked", res["otherRepo"] == "blocked" and res["escape"] == "blocked", res)
    check("CSP: Folio's own version.json is allowed", res["ours"] == "ok", res)
    ctx.close()
    browser.close()


# ---------- The updater script (Mac/Linux), against a local server ----------
def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


srv_root = OUT / "server"
shutil.rmtree(srv_root, ignore_errors=True)
port = free_port()
local = f"http://127.0.0.1:{port}/"
for rel, data in ((f"v{NEW}/dist/Folio.html", NEW_HTML), (f"v{NEW}/dist/folio-scan-helper.py", NEW_HELPER)):
    (srv_root / rel).parent.mkdir(parents=True, exist_ok=True)
    (srv_root / rel).write_bytes(data)


def publish(info):
    (srv_root / "main").mkdir(parents=True, exist_ok=True)
    (srv_root / "main" / "version.json").write_text(json.dumps(info, indent=2))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Quiet, directory=str(srv_root)))
threading.Thread(target=server.serve_forever, daemon=True).start()


def folder(name, html=HTML, helper=b"# old helper\n"):
    d = OUT / name
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    if html is not None:
        (d / "Folio.html").write_bytes(html)
    if helper is not None:
        (d / "folio-scan-helper.py").write_bytes(helper)
    shutil.copy2(DIST / "Update Folio.command", d / "Update Folio.command")
    return d


def run_updater(d, base=local, shell="bash"):
    env = dict(os.environ, FOLIO_UPDATE_BASE=base, FOLIO_UPDATE_NO_OPEN="1")
    r = subprocess.run([shell, str(d / "Update Folio.command")], env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=120)
    return r.returncode, r.stdout + r.stderr


def leftovers(d):
    return [x.name for x in d.iterdir() if x.name.startswith(".Folio-")]


publish(manifest(NEW, NEW_HTML, base=local))
d = folder("upd-old")
rc, out = run_updater(d)
check("updater: replaces an old copy", rc == 0 and (d / "Folio.html").read_bytes() == NEW_HTML and f"Folio is now version {NEW}" in out, out)
check("updater: keeps a backup", (d / "Older versions" / f"Folio {VERSION}.html").read_bytes() == HTML)
check("updater: updates the scan helper too", (d / "folio-scan-helper.py").read_bytes() == NEW_HELPER)
check("updater: no temporary files left", not leftovers(d), leftovers(d))
rc, out = run_updater(d)
check("updater: says up to date when current", rc == 0 and "Folio is up to date" in out and (d / "Folio.html").read_bytes() == NEW_HTML, out)
rc, out = run_updater(d, shell="sh")
check("updater: also runs under plain sh", rc == 0 and "Folio is up to date" in out, out)

publish(manifest(NEW, NEW_HTML, base=local, sha_override=sha(b"tampered")))
d = folder("upd-bad")
rc, out = run_updater(d)
check("updater: refuses a bad checksum", rc == 1 and "safety check" in out and (d / "Folio.html").read_bytes() == HTML, out)
check("updater: a refused download leaves nothing behind", not leftovers(d) and not (d / "Older versions").exists(), leftovers(d))

bad = manifest(NEW, NEW_HTML, base=local)
bad["html_url"] = "https://example.com/Folio.html"
publish(bad)
rc, out = run_updater(folder("upd-elsewhere"))
check("updater: refuses downloads from anywhere else", rc == 1 and "didn't look right" in out, out)
bad["html_url"] = f"{local}../../elsewhere/Folio.html"
publish(bad)
rc, out = run_updater(folder("upd-dots"))
check("updater: refuses links that climb out of Folio's folder", rc == 1 and "didn't look right" in out, out)

publish(manifest(NEW, NEW_HTML, base=local))
old_one = HTML.replace(f'<meta name="folio-version" content="{VERSION}">\n'.encode(), b"")
d = folder("upd-first", html=old_one, helper=None)
rc, out = run_updater(d)
check("updater: updates the first release (no version inside)", rc == 0 and (d / "Older versions" / "Folio 1.0.0.html").exists() and (d / "Folio.html").read_bytes() == NEW_HTML, out)
check("updater: doesn't add a scan helper that wasn't there", not (d / "folio-scan-helper.py").exists())

rc, out = run_updater(folder("upd-missing", html=None))
check("updater: explains a missing Folio.html", rc == 1 and "There's no Folio.html in this folder" in out, out)
d = folder("upd-notfolio", html=b"<!doctype html><title>Something else</title>")
rc, out = run_updater(d)
check("updater: leaves other HTML files alone", rc == 1 and "doesn't look like Folio" in out, out)
rc, out = run_updater(folder("upd-offline"), base=f"http://127.0.0.1:{free_port()}/")
check("updater: says when it can't reach GitHub", rc == 1 and "Couldn't reach GitHub" in out, out)
server.shutdown()

# The Windows updater's PowerShell part runs too, where PowerShell is installed.
if shutil.which("pwsh"):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Quiet, directory=str(srv_root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    d = folder("upd-win")
    shutil.copy2(DIST / "Update Folio.bat", d / "Update Folio.bat")
    env = dict(os.environ, FOLIO_UPDATE_BASE=local, FOLIO_UPDATE_NO_OPEN="1", FOLIO_SELF=str(d / "Update Folio.bat"), FOLIO_DIR=str(d) + os.sep)
    cmd = "$t = [IO.File]::ReadAllText($env:FOLIO_SELF); $i = $t.IndexOf('##POWER' + 'SHELL##'); Invoke-Expression $t.Substring($i)"
    r = subprocess.run(["pwsh", "-NoProfile", "-Command", cmd], env=env, capture_output=True, text=True, timeout=180)
    check("Windows updater (PowerShell part): replaces an old copy", r.returncode == 0 and (d / "Folio.html").read_bytes() == NEW_HTML, r.stdout + r.stderr)
    server.shutdown()
else:
    print("SKIP Windows updater: PowerShell (pwsh) isn't installed here")

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
