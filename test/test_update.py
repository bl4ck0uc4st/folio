"""Versions and updates: release files, launcher and isolated update checks (manual, daily limit, offline),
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
package = (DIST / "Folio.zip").read_bytes()
check("version.json: complete download fingerprint and size", info["zip_sha256"] == sha(package) and info["zip_size"] == len(package))
check("version.json: complete download URL", info["zip_url"] == f"{BASE}v{VERSION}/dist/Folio.zip")
check("version.json: correct version page", info["release_page"] == f"https://github.com/bl4ck0uc4st/folio/tree/v{VERSION}")
check("version.json: Folio.html fingerprint and size", info["html_sha256"] == sha(HTML) and info["html_size"] == len(HTML))
check("version.json: scan helper fingerprint", info["helper_sha256"] == sha(HELPER))
check("version.json: links pinned to the version", info["html_url"] == f"{BASE}v{VERSION}/dist/Folio.html" and info["helper_url"] == f"{BASE}v{VERSION}/dist/folio-scan-helper.py")
check("version.json: notes and summary from CHANGELOG.md", len(info["notes"]) >= 1 and info["summary"], info)
check("page carries its version (meta + FOLIO_VERSION)", f'<meta name="folio-version" content="{VERSION}">'.encode() in HTML[:2048] and f"const FOLIO_VERSION = '{VERSION}';".encode() in HTML)
with zipfile.ZipFile(DIST / "Folio.zip") as z:
    names = {i.filename: i for i in z.infolist()}
    commands = ["Start Folio.command", "Start Phone Scan.command", "Update Folio.command"]
    files = ["Folio.html", "folio-scan-helper.py", "Update Folio.html", "Read me.txt", "CREDITS.txt", "NOTICES.txt"] + commands
    check("zip: complete Mac folder", set(names) == {"Folio/"} | {"Folio/" + f for f in files}, sorted(names))
    for filename in commands:
        entry = "Folio/" + filename
        check(filename + " has Unix line endings and execute permission",
              (names[entry].external_attr >> 16) & 0o777 == 0o755 and b"\r" not in z.read(entry))
        subprocess.run(["bash", "-n", str(DIST / filename)], check=True)
    check("zip: same content as dist", all(z.read("Folio/" + f) == (DIST / f).read_bytes() for f in files))
    readme = z.read("Folio/Read me.txt").decode()
    check("zip: instructions cover manual and offline use", all(s in readme for s in ("Double-click Folio.html", "Update Folio", "Folio-Offline.txt", "Older versions")))

# Open a test installation with a challenging path. Finder's open and scutil are
# replaced only in this subprocess, so the test never starts a user's browser.
from urllib.parse import parse_qs, urlsplit, unquote
work = OUT / "Test Mac #1 % & café"
work.mkdir(exist_ok=True)
for n in ["Folio.html", "Update Folio.html", "Start Folio.command"]:
    shutil.copy2(DIST / n, work / n)
for exe, body in (("open", 'printf %s "$1"'), ("scutil", 'printf %s "Test • Mac & Co #"')):
    path = work / exe
    path.write_text("#!/bin/bash\n" + body + "\n")
    path.chmod(0o755)
home = work / "home"
stamp = home / "Library/Caches/com.bl4ck0uc4st.Folio/last-check"
stamp.unlink(missing_ok=True)
env = dict(os.environ, HOME=str(home), PATH=str(work) + os.pathsep + os.environ["PATH"])
launch = lambda: subprocess.check_output([str(work / "Start Folio.command")], env=env, text=True)
skip = work / "Folio-Offline.txt"
skip.unlink(missing_ok=True)
startup_url = launch()
url = urlsplit(startup_url)
check("launcher: escaped local path", url.scheme == "file" and unquote(url.path) == str(work / "Update Folio.html"), url)
check("launcher: Mac name stays in the fragment", not url.query and parse_qs(url.fragment) == {
    "startup": ["1"], "mac": ["Test • Mac & Co #"], "version": [VERSION]}, url)
check("launcher: a second launch skips the browser updater", unquote(urlsplit(launch()).path) == str(work / "Folio.html"))
check("launcher: the update cache holds only a timestamp", stamp.read_text().strip().isdigit())
stamp.write_text("1000\n")
check("launcher: check resumes after one day", launch() == startup_url)
stamp.unlink()
skip.touch()
direct_url = launch()
check("launcher: offline shortcut", unquote(urlsplit(direct_url).path) == str(work / "Folio.html") and not stamp.exists(), direct_url)

# ---------- Local browser updater with intercepted, deterministic responses ----------
class FakeGitHub:
    def __init__(self):
        self.info, self.files, self.hits, self.fail = None, {}, [], False

    def handle(self, route, request):
        assert request.url.startswith(BASE) and request.method == "GET"
        assert not {"referer", "cookie", "authorization"}.intersection(request.headers), request.headers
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


fake_directory = """
async original => {
  const file = data => ({
    value: data,
    async getFile() { return new File([this.value], "Folio.html") },
    async isSameEntry(other) { return other === this },
    async createWritable() {
      let bytes;
      return { write: async x => bytes = x, close: async () => this.value = bytes, abort: async () => {} };
    }
  });
  window.localPage = file(Uint8Array.from(atob(original), c => c.charCodeAt(0)));
  window.backup = file(null);
  window.showDirectoryPicker = async () => ({
    getFileHandle: async () => window.localPage,
    getDirectoryHandle: async (name, opts) => {
      if (!opts?.create) throw new DOMException("missing", "NotFoundError");
      window.backupName = name;
      return { getFileHandle: async () => window.backup };
    }
  });
}
"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(accept_downloads=True)
    gh = FakeGitHub()
    ctx.route("https://**/*", gh.handle)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(12000)
    updater = (work / "Update Folio.html").as_uri()
    def status(text):
        page.locator("#heading").filter(has_text=text).wait_for()

    page.goto(direct_url)
    page.wait_for_selector("#home-greeting")
    check("launcher: greeting rendered without a request", "Test • Mac & Co #" in page.inner_text("#home-greeting") and not gh.hits)
    page.goto(startup_url)
    page.wait_for_selector("#home-greeting")
    check("launcher: missing feed opens offline app and retains greeting",
          "Test • Mac & Co #" in page.inner_text("#home-greeting") and gh.hits == ["main/version.json"], gh.hits)
    page.goto(startup_url)
    page.wait_for_selector("#home-greeting")
    check("launcher: at most one automatic check per day", gh.hits == ["main/version.json"], gh.hits)
    page.goto(updater)
    status("No update feed yet")
    check("manual check: unpublished feed is explained", page.is_visible("#retry") and not page.is_visible("#install"))
    gh.info = manifest(VERSION, HTML)
    page.click("#retry")
    status("Folio is up to date")
    check("manual check: same release", not page.is_visible("#install"))
    gh.info = manifest(NEW, NEW_HTML)
    gh.info["html_url"] = BASE + "main/dist/Folio.html"
    page.click("#retry")
    status("Couldn’t check")
    check("manual check: refuse unpinned paths", not page.is_visible("#install"))
    gh.info = manifest(NEW, NEW_HTML)
    gh.info["paused"] = True
    page.click("#retry")
    status("Updates are paused")
    check("manual check: paused releases cannot install", not page.is_visible("#install"))
    gh.info = manifest(NEW, NEW_HTML)
    gh.files[f"v{NEW}/dist/Folio.html"] = NEW_HTML
    page.evaluate("() => { delete window.showDirectoryPicker; delete Window.prototype.showDirectoryPicker; }")
    page.click("#retry")
    status("is available")
    check("browser without a folder picker offers verified copy and command",
          page.is_visible("#save") and not page.is_visible("#install") and "Update Folio.command" in page.inner_text("#steps"))
    with page.expect_download() as d:
        page.click("#save")
    check("download: verified bytes and Mac filename", d.value.suggested_filename == "Folio.html" and d.value.path().read_bytes() == NEW_HTML)
    status("Verified copy ready")
    page.evaluate(fake_directory, base64.b64encode(HTML).decode())
    gh.info = manifest(NEW, NEW_HTML, sha_override="0" * 64)
    page.click("#retry")
    page.click("#install")
    status("Update stopped")
    check("bad checksum: current file left alone", page.evaluate("() => !window.backupName && localPage.value.length") == len(HTML))
    gh.info = manifest(NEW, NEW_HTML)
    page.click("#retry")
    page.click("#install")
    status("Folio is updated")
    hashes = page.evaluate("async () => [await digest(localPage.value),await digest(backup.value),backupName]")
    check("browser update: old file backed up, new bytes verified",
          hashes[:2] == [sha(NEW_HTML), sha(HTML)] and hashes[2].startswith("Folio-backup-" + VERSION), hashes)
    check("updater: no page errors", not errors, errors)
    check("updater: requests limited to release feed and numeric version",
          set(gh.hits) == {"main/version.json", f"v{NEW}/dist/Folio.html"}, gh.hits)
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

bad = manifest(NEW, NEW_HTML, base=local)
bad["helper_sha256"] = "0" * 64
publish(bad)
d = folder("bad-helper")
rc, out = run_updater(d)
check("updater: bad scanner checksum leaves both files alone",
      rc == 1 and (d / "Folio.html").read_bytes() == HTML and (d / "folio-scan-helper.py").read_bytes() == b"# old helper\n", out)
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

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
