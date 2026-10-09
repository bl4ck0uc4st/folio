#!/usr/bin/env python3
"""
PDF Toolkit scan helper
=======================

Lets your phone send photos of documents to the PDF Toolkit on this Mac,
over your own Wi-Fi.

What it does, in plain words:
  * Your phone talks straight to this Mac. Nothing goes to the internet.
  * Photos are kept in memory only. They vanish when this window closes.
  * Only someone holding the secret codes can connect: the code inside the
    QR code (for your phone) and your pairing code (for the toolkit).
  * It stops by itself after 30 minutes without activity.
    Press Control-C to stop it sooner.

Start it from Terminal with the command the PDF Toolkit shows you:

    python3 ~/Downloads/pdf-toolkit-scan-helper.py YOUR-PAIRING-CODE

Uses only Python's standard library. Works with Python 3.8 and newer.
"""

import json
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PORT = 47321
VERSION = 1
IDLE_LIMIT = 30 * 60
MAX_UPLOAD = 40 * 1024 * 1024
MAX_PAGES = 100
MAX_TOTAL = 900 * 1024 * 1024


def lan_address():
    """This Mac's address on the local network (no data is sent anywhere)."""
    for probe in ("192.168.1.1", "10.0.0.1", "8.8.8.8"):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect((probe, 9))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
        except OSError:
            pass
        finally:
            s.close()
    return "127.0.0.1"


def mac_name():
    try:
        out = subprocess.run(["scutil", "--get", "ComputerName"], capture_output=True, text=True, timeout=2)
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    except Exception:
        pass
    name = socket.gethostname().split(".")[0]
    return name.replace("-", " ") or "this Mac"


class State:
    def __init__(self, desktop_token):
        self.lock = threading.Lock()
        self.desktop_token = desktop_token
        self.phone_token = secrets.token_urlsafe(18)
        self.pages = []
        self.counter = 0
        self.session = 1
        self.done = False
        self.phone_seen = 0.0
        self.last_activity = time.time()
        self.ip = lan_address()
        self.name = mac_name()

    def phone_url(self):
        return "http://%s:%d/p/%s" % (self.ip, PORT, self.phone_token)

    def touch(self):
        self.last_activity = time.time()

    def summary(self):
        return [{"id": p["id"], "size": len(p["data"])} for p in self.pages]


STATE = None


def say(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "PDFToolkitScanHelper/%d" % VERSION
    sys_version = ""
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # keep Terminal quiet; we print our own short lines
        pass

    # ----- helpers -----
    def send(self, code, body=b"", ctype="application/json", extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def deny(self, code=404):
        self.send(code, {"ok": False}, extra=self.cors())

    def cors(self):
        if self.path.startswith("/api/"):
            return {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600"}
        return {}

    def from_this_mac(self):
        host = (self.headers.get("Host") or "").lower()
        return self.client_address[0] in ("127.0.0.1", "::1", "::ffff:127.0.0.1") and host in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)

    def desktop_ok(self, query):
        token = (query.get("t") or [""])[0]
        return self.from_this_mac() and secrets.compare_digest(token, STATE.desktop_token)

    def phone_ok(self, token):
        return secrets.compare_digest(token, STATE.phone_token)

    def read_body(self, limit):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > limit:
            return None
        data = b""
        while len(data) < length:
            chunk = self.rfile.read(min(65536, length - len(data)))
            if not chunk:
                return None
            data += chunk
        return data

    # ----- routes -----
    def do_OPTIONS(self):
        if self.path.startswith("/api/") and self.from_this_mac():
            self.send(204, b"", ctype="text/plain", extra=self.cors())
        else:
            self.deny()

    def do_GET(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        parts = [p for p in url.path.split("/") if p]
        if url.path == "/api/state":
            if not self.desktop_ok(q):
                return self.deny(403)
            with STATE.lock:
                STATE.touch()
                body = {
                    "ok": True, "version": VERSION, "phoneUrl": STATE.phone_url(), "mac": STATE.name,
                    "session": STATE.session, "done": STATE.done, "pages": STATE.summary(),
                    "phoneSeen": round(time.time() - STATE.phone_seen, 1) if STATE.phone_seen else None,
                }
            return self.send(200, body, extra=self.cors())
        if url.path == "/api/page":
            if not self.desktop_ok(q):
                return self.deny(403)
            pid = (q.get("id") or [""])[0]
            with STATE.lock:
                page = next((p for p in STATE.pages if p["id"] == pid), None)
            if not page:
                return self.deny()
            return self.send(200, page["data"], ctype=page["ctype"], extra=self.cors())
        if len(parts) >= 2 and parts[0] == "p" and self.phone_ok(parts[1]):
            with STATE.lock:
                first = not STATE.phone_seen or time.time() - STATE.phone_seen > 20
                STATE.phone_seen = time.time()
                STATE.touch()
            if len(parts) == 2:
                if first:
                    say("Phone connected.")
                return self.send(200, PHONE_PAGE.replace("__TOKEN__", STATE.phone_token).replace("__MAC__", html_escape(STATE.name)), ctype="text/html; charset=utf-8", extra={
                    "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
                })
            if parts[2:] == ["state"]:
                with STATE.lock:
                    return self.send(200, {"ok": True, "session": STATE.session, "done": STATE.done, "pages": STATE.summary()})
        return self.deny()

    def do_POST(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        parts = [p for p in url.path.split("/") if p]
        if url.path in ("/api/reset", "/api/stop"):
            if not self.desktop_ok(q):
                return self.deny(403)
            if url.path == "/api/stop":
                self.send(200, {"ok": True}, extra=self.cors())
                say("Stopped from the PDF Toolkit. You can close this window.")
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return None
            with STATE.lock:
                STATE.pages = []
                STATE.done = False
                STATE.session += 1
                STATE.touch()
            say("Started a new scan.")
            return self.send(200, {"ok": True, "session": STATE.session}, extra=self.cors())
        if len(parts) == 3 and parts[0] == "p" and self.phone_ok(parts[1]):
            action = parts[2]
            with STATE.lock:
                STATE.phone_seen = time.time()
                STATE.touch()
            if action == "upload":
                ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if ctype not in ("image/jpeg", "image/png", "image/heic", "image/heif", "image/webp"):
                    return self.send(415, {"ok": False, "error": "Only photos can be sent."})
                data = self.read_body(MAX_UPLOAD)
                if data is None:
                    return self.send(413, {"ok": False, "error": "That photo is too big."})
                with STATE.lock:
                    total = sum(len(p["data"]) for p in STATE.pages)
                    if len(STATE.pages) >= MAX_PAGES or total + len(data) > MAX_TOTAL:
                        return self.send(507, {"ok": False, "error": "That's a lot of pages. Save these first, then scan more."})
                    STATE.counter += 1
                    pid = "p%d" % STATE.counter
                    STATE.pages.append({"id": pid, "data": data, "ctype": ctype})
                    STATE.done = False
                    n = len(STATE.pages)
                say("Received page %d (%d KB)." % (n, len(data) // 1024))
                return self.send(200, {"ok": True, "id": pid})
            if action == "delete":
                pid = (q.get("id") or [""])[0]
                with STATE.lock:
                    STATE.pages = [p for p in STATE.pages if p["id"] != pid]
                return self.send(200, {"ok": True})
            if action == "done":
                with STATE.lock:
                    STATE.done = True
                    n = len(STATE.pages)
                say("Phone tapped Save (%d page%s)." % (n, "" if n == 1 else "s"))
                return self.send(200, {"ok": True})
            if action == "more":
                with STATE.lock:
                    STATE.done = False
                return self.send(200, {"ok": True})
        return self.deny()

    def do_HEAD(self):
        self.deny()


def html_escape(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def watchdog(server):
    while True:
        time.sleep(15)
        if time.time() - STATE.last_activity > IDLE_LIMIT:
            say("No activity for 30 minutes, so the helper stopped itself.")
            server.shutdown()
            return


def main():
    global STATE
    args = [a for a in sys.argv[1:] if a.strip()]
    token = args[0].strip() if args else ""
    if not re.fullmatch(r"[0-9a-f]{16,64}", token):
        print("Please start the helper with the command shown in the PDF Toolkit.")
        print("It includes your pairing code, like:")
        print("    python3 ~/Downloads/pdf-toolkit-scan-helper.py 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d")
        sys.exit(2)
    STATE = State(token)
    try:
        server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    except OSError:
        print("The scan helper is already running in another window (port %d is in use)." % PORT)
        print("Use that window, or close it and try again.")
        sys.exit(1)
    server.daemon_threads = True
    threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    print()
    print("  PDF Toolkit scan helper is running.")
    print("  Your phone can reach this Mac at %s" % STATE.ip)
    print("  Go back to the PDF Toolkit and scan the QR code with your phone.")
    print()
    print("  Keep this window open while you scan. Press Control-C to stop.")
    print()
    if STATE.ip.startswith("127."):
        print("  Note: this Mac doesn't seem to be on a Wi-Fi network, so a phone can't reach it yet.")
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        print()
        say("Stopped. Photos in memory are gone.")
    finally:
        server.server_close()


PHONE_PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>Scan to PDF</title>
<style>
:root { --ink: #2443A6; --on-ink: #fff; --bg: #F2F4F7; --card: #fff; --text: #1D2126; --muted: #5B6470; --line: #D8DDE3; --ok: #20724D; --bad: #B5352B; }
@media (prefers-color-scheme: dark) { :root { --ink: #92A7FF; --on-ink: #0D1533; --bg: #15171A; --card: #22262B; --text: #E6E8EB; --muted: #A0A8B3; --line: #343A41; --ok: #5CC796; --bad: #FF8073; } }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.4 -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif; }
body { min-height: 100vh; padding: env(safe-area-inset-top) 0 calc(96px + env(safe-area-inset-bottom)); }
header { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 18px; }
.brand { font-weight: 700; letter-spacing: -.01em; }
.status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 99px; background: var(--card); font-size: 13px; color: var(--muted); box-shadow: 0 0 0 1px var(--line); }
.status i { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); }
.status.off i { background: var(--bad); }
main { padding: 4px 18px 18px; }
h1 { margin: 8px 0 4px; font: 600 28px/1.15 ui-serif, "New York", Georgia, serif; }
p { margin: 0; color: var(--muted); }
.actions { display: grid; gap: 10px; margin: 18px 0 20px; }
.big { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 58px; padding: 0 18px; border-radius: 14px; background: var(--card); color: var(--text); font-size: 17px; font-weight: 600; box-shadow: 0 0 0 1px var(--line); }
.big.primary { background: var(--ink); color: var(--on-ink); box-shadow: none; }
.big svg { width: 24px; height: 24px; }
.pages { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
.pg { position: relative; }
.pg .ph { aspect-ratio: 3 / 4; border-radius: 8px; background: var(--card) center / cover no-repeat; box-shadow: 0 0 0 1px var(--line); }
.pg .n { display: block; margin-top: 4px; text-align: center; font-size: 13px; color: var(--muted); }
.pg .bar { position: absolute; left: 8px; right: 8px; bottom: 30px; height: 5px; border-radius: 3px; background: rgba(0,0,0,.25); overflow: hidden; }
.pg .bar b { display: block; height: 100%; width: 0; background: #fff; transition: width .15s; }
.pg .x { position: absolute; top: -8px; right: -8px; width: 30px; height: 30px; border: 0; border-radius: 50%; background: rgba(20,24,30,.85); color: #fff; font-size: 18px; line-height: 30px; }
.pg.err .ph { box-shadow: 0 0 0 2px var(--bad); }
.empty { padding: 26px 10px; text-align: center; color: var(--muted); font-size: 15px; }
footer { position: fixed; left: 0; right: 0; bottom: 0; padding: 12px 18px calc(12px + env(safe-area-inset-bottom)); background: color-mix(in srgb, var(--bg) 86%, transparent); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); border-top: 1px solid var(--line); }
#save { width: 100%; min-height: 54px; border: 0; border-radius: 14px; background: var(--ok); color: #fff; font-size: 17px; font-weight: 700; }
#save:disabled { opacity: .4; }
.done { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 70vh; padding: 24px; text-align: center; }
.done .tick { width: 72px; height: 72px; border-radius: 50%; background: var(--ok); color: #fff; display: grid; place-items: center; }
.done .tick svg { width: 38px; height: 38px; }
.done button { margin-top: 10px; padding: 14px 22px; border: 0; border-radius: 12px; background: var(--card); color: var(--text); font-size: 16px; font-weight: 600; box-shadow: 0 0 0 1px var(--line); }
.notice { margin: 0 0 14px; padding: 10px 12px; border-radius: 10px; background: color-mix(in srgb, var(--bad) 14%, var(--card)); color: var(--text); font-size: 14px; }
[hidden] { display: none !important; }
</style>
</head>
<body>
<header><div class="brand">PDF Toolkit</div><div class="status" id="status"><i></i><span>Connected to __MAC__</span></div></header>
<div id="scan">
  <main>
    <div class="notice" id="notice" hidden></div>
    <h1>Scan pages</h1>
    <p>Take a photo of each page. Lay the paper flat on a darker surface, in good light, and hold your phone straight above it.</p>
    <div class="actions">
      <label class="big primary"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="4"/></svg>Take photo<input type="file" accept="image/*" capture="environment" id="cam" hidden></label>
      <label class="big">Choose from Photos<input type="file" accept="image/*" multiple id="lib" hidden></label>
    </div>
    <ol class="pages" id="pages"></ol>
    <div class="empty" id="empty">Pages you take show up here.</div>
  </main>
  <footer><button id="save" disabled>Save</button></footer>
</div>
<div class="done" id="done" hidden>
  <div class="tick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
  <h1>Sent to your Mac</h1>
  <p>Finish up in the PDF Toolkit on your Mac. You can close this page.</p>
  <button id="more">Scan more pages</button>
</div>
<script>
(function () {
  'use strict';
  var BASE = '/p/__TOKEN__/';
  var pages = [], session = null, busy = 0;
  var $ = function (id) { return document.getElementById(id); };
  function api(path, opts) { return fetch(BASE + path, Object.assign({ cache: 'no-store' }, opts || {})).then(function (r) { return r.json(); }); }
  function setOnline(ok) {
    $('status').classList.toggle('off', !ok);
    $('status').lastChild.textContent = ok ? 'Connected to __MAC__' : "Can't reach your Mac";
    $('notice').hidden = ok;
    if (!ok) $('notice').textContent = 'Your phone lost touch with the Mac. Check that both are on the same Wi-Fi and that the helper window is still open.';
  }
  function draw() {
    var list = $('pages');
    list.innerHTML = '';
    pages.forEach(function (p, i) {
      var li = document.createElement('li');
      li.className = 'pg' + (p.error ? ' err' : '');
      var ph = document.createElement('div');
      ph.className = 'ph';
      ph.style.backgroundImage = 'url(' + p.thumb + ')';
      li.appendChild(ph);
      var n = document.createElement('span');
      n.className = 'n';
      n.textContent = p.error ? 'Not sent' : p.id ? 'Page ' + (i + 1) : 'Sending…';
      li.appendChild(n);
      if (!p.id && !p.error) { var bar = document.createElement('div'); bar.className = 'bar'; var b = document.createElement('b'); b.style.width = Math.round(p.progress * 100) + '%'; bar.appendChild(b); li.appendChild(bar); }
      var x = document.createElement('button');
      x.className = 'x'; x.type = 'button'; x.setAttribute('aria-label', 'Remove page ' + (i + 1)); x.textContent = '×';
      x.onclick = function () { remove(p); };
      li.appendChild(x);
      list.appendChild(li);
    });
    $('empty').hidden = pages.length > 0;
    var ready = pages.filter(function (p) { return p.id; }).length;
    $('save').disabled = !ready || busy > 0;
    $('save').textContent = busy > 0 ? 'Sending…' : ready ? 'Save · ' + ready + (ready === 1 ? ' page' : ' pages') : 'Save';
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 2600, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('encode')); }, 'image/jpeg', 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('read')); };
      img.src = url;
    });
  }
  function upload(file) {
    var p = { thumb: URL.createObjectURL(file), progress: 0, id: null, error: false };
    pages.push(p);
    busy++;
    draw();
    shrink(file).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var xhr = new XMLHttpRequest();
        xhr.open('POST', BASE + 'upload');
        xhr.setRequestHeader('Content-Type', 'image/jpeg');
        xhr.upload.onprogress = function (e) { if (e.lengthComputable) { p.progress = e.loaded / e.total; draw(); } };
        xhr.onload = function () { try { var r = JSON.parse(xhr.responseText); if (r.ok) resolve(r.id); else reject(new Error(r.error || 'failed')); } catch (e) { reject(e); } };
        xhr.onerror = function () { reject(new Error('network')); };
        xhr.send(blob);
      });
    }).then(function (id) { p.id = id; }).catch(function (e) { p.error = true; if (/lot of pages|too big/.test(e.message)) alert(e.message); }).then(function () { busy--; draw(); });
  }
  function remove(p) {
    pages = pages.filter(function (x) { return x !== p; });
    draw();
    if (p.id) api('delete?id=' + encodeURIComponent(p.id), { method: 'POST' }).catch(function () {});
  }
  function pick(input) {
    input.addEventListener('change', function () {
      Array.prototype.forEach.call(input.files, upload);
      input.value = '';
    });
  }
  pick($('cam'));
  pick($('lib'));
  $('save').onclick = function () {
    $('save').disabled = true;
    api('done', { method: 'POST' }).then(function () { $('scan').hidden = true; $('done').hidden = false; }).catch(function () { setOnline(false); draw(); });
  };
  $('more').onclick = function () {
    api('more', { method: 'POST' }).catch(function () {});
    $('done').hidden = true; $('scan').hidden = false;
  };
  function ping() {
    api('state').then(function (s) {
      setOnline(true);
      if (session !== null && s.session !== session) { pages = []; $('done').hidden = true; $('scan').hidden = false; draw(); }
      session = s.session;
    }).catch(function () { setOnline(false); });
  }
  ping();
  setInterval(ping, 3000);
  draw();
})();
</script>
</body>
</html>
"""

if __name__ == "__main__":
    main()
