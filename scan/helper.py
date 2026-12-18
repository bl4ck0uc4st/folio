#!/usr/bin/env python3
"""Folio for Mac • Optional phone scanner.

Open Start Phone Scan.command or run python3 folio-scan-helper.py.
To pair an already-open tab, supply the pairing code shown by Folio.
Python 3.8+ is sufficient. No third-party packages are required.

Use trusted private Wi-Fi. Photos move over local HTTP and remain in
memory until a new scan or shutdown. The Mac uses a loopback-only API
and a secret separate from the phone's QR link. This helper makes no
internet requests and leaves network security settings alone.
Press Control-C to stop or wait for 30 minutes of inactivity.
"""

import argparse
import ipaddress
import json
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PORT = 47321
VERSION = 1
IDLE_LIMIT = 30 * 60
MAX_UPLOAD = 40 * 1024 * 1024
MAX_PAGES = 100
MAX_TOTAL = 200 * 1024 * 1024


PRIVATE_NETWORKS = tuple(ipaddress.ip_network(cidr) for cidr in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "127.0.0.0/8",
))


def local_ipv4(address):
    return any(ipaddress.ip_address(address) in network for network in PRIVATE_NETWORKS)


def lan_address():
    """This Mac's address on the local network (no data is sent anywhere)."""
    for probe in ("192.168.1.1", "10.0.0.1"):
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect((probe, 9))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127.") and local_ipv4(ip):
                return ip
        except OSError:
            pass
        finally:
            s.close()
    return "127.0.0.1"


def mac_name():
    try:
        out = subprocess.run(["/usr/sbin/scutil", "--get", "ComputerName"], capture_output=True, text=True, timeout=2)
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    except Exception:
        pass
    name = socket.gethostname().split(".")[0]
    return name.replace("-", " ") or "this Mac"


class State:
    def __init__(self, desktop_token, address=None):
        self.lock = threading.Lock()
        self.desktop_token = desktop_token
        self.phone_token = secrets.token_urlsafe(18)
        self.pages = []
        self.counter = 0
        self.session = secrets.token_hex(8)
        self.done = False
        self.phone_seen = 0.0
        self.last_activity = time.monotonic()
        self.ip = address or lan_address()
        self.name = mac_name()

    def phone_url(self):
        return "http://%s:%d/p/%s" % (self.ip, PORT, self.phone_token)

    def touch(self):
        self.last_activity = time.monotonic()

    def summary(self):
        return [{"id": p["id"], "size": len(p["data"])} for p in self.pages]


STATE = None


def say(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "FolioScanHelper/%d" % VERSION
    sys_version = ""
    protocol_version = "HTTP/1.1"

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def log_message(self, fmt, *args):  # keep Terminal quiet; we print our own short lines
        pass

    # ----- helpers -----
    def send(self, code, body=b"", ctype="application/json", extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.close_connection = True
        self.send_response(code)
        self.send_header("Connection", "close")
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
        if self.path.startswith("/api/") and self.from_this_mac():
            return {"Access-Control-Allow-Origin": self.headers.get("Origin", "null"), "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600"}
        return {}

    def from_this_mac(self):
        host = (self.headers.get("Host") or "").lower()
        return (self.client_address[0] == "127.0.0.1"
                and host in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)
                and self.headers.get("Origin") in (None, "null", "file://"))

    def desktop_ok(self, query):
        token = (query.get("t") or [""])[0]
        return self.from_this_mac() and bool(re.fullmatch(r"[0-9a-f]{32}", token)) and secrets.compare_digest(token, STATE.desktop_token)

    def phone_ok(self, token):
        try:
            host, port = (self.headers.get("Host") or "").rsplit(":", 1)
            local_peer = local_ipv4(self.client_address[0])
            local_host = host == STATE.ip or (self.client_address[0] == "127.0.0.1" and host in ("127.0.0.1", "localhost"))
            return local_peer and local_host and port == str(PORT) and token.isascii() and secrets.compare_digest(token, STATE.phone_token)
        except ValueError:
            return False

    def read_body(self, limit):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        if length <= 0 or length > limit:
            return None
        data = bytearray()
        while len(data) < length:
            chunk = self.rfile.read(min(65536, length - len(data)))
            if not chunk:
                return None
            data.extend(chunk)
        return bytes(data)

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
                body = {
                    "ok": True, "version": VERSION, "phoneUrl": STATE.phone_url(), "mac": STATE.name,
                    "session": STATE.session, "done": STATE.done, "pages": STATE.summary(),
                    "phoneSeen": round(time.monotonic() - STATE.phone_seen, 1) if STATE.phone_seen else None,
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
                first = not STATE.phone_seen or time.monotonic() - STATE.phone_seen > 20
                STATE.phone_seen = time.monotonic()
                if len(parts) == 2:
                    STATE.touch()
            if len(parts) == 2:
                if first:
                    say("Phone connected.")
                return self.send(200, PHONE_PAGE.replace("__TOKEN__", STATE.phone_token).replace("__MAC__", html_escape(STATE.name)), ctype="text/html; charset=utf-8", extra={
                    "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
                })
            if parts[2:] == ["state"]:
                with STATE.lock:
                    return self.send(200, {"ok": True, "session": STATE.session, "done": STATE.done, "pages": STATE.summary()})
            if parts[2:] == ["page"]:
                pid = (q.get("id") or [""])[0]
                with STATE.lock:
                    page = next((p for p in STATE.pages if p["id"] == pid), None)
                if page:
                    return self.send(200, page["data"], ctype=page["ctype"])
        return self.deny()

    def do_POST(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        parts = [p for p in url.path.split("/") if p]
        if url.path in ("/api/reset", "/api/stop", "/api/delete"):
            if not self.desktop_ok(q):
                return self.deny(403)
            if url.path == "/api/stop":
                self.send(200, {"ok": True}, extra=self.cors())
                say("Stopped from Folio. You can close this window.")
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return None
            if url.path == "/api/delete":
                pid = (q.get("id") or [""])[0]
                with STATE.lock:
                    STATE.pages = [p for p in STATE.pages if p["id"] != pid]
                    STATE.touch()
                return self.send(200, {"ok": True}, extra=self.cors())
            with STATE.lock:
                STATE.pages = []
                STATE.done = False
                STATE.session = secrets.token_hex(8)
                STATE.touch()
            say("Started a new scan.")
            return self.send(200, {"ok": True, "session": STATE.session}, extra=self.cors())
        if len(parts) == 3 and parts[0] == "p" and self.phone_ok(parts[1]):
            action = parts[2]
            origin = self.headers.get("Origin")
            if origin and origin != "http://" + (self.headers.get("Host") or ""):
                return self.deny(403)
            with STATE.lock:
                session = (q.get("s") or [""])[0]
                if session != STATE.session:
                    return self.send(409, {"ok": False, "error": "A new scan has started. Please try again."})
                STATE.phone_seen = time.monotonic()
                STATE.touch()
            if action == "upload":
                ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if ctype not in ("image/jpeg", "image/png", "image/webp"):
                    return self.send(415, {"ok": False, "error": "Only photos can be sent."})
                data = self.read_body(MAX_UPLOAD)
                if data is None:
                    return self.send(413, {"ok": False, "error": "That photo is too big."})
                valid_image = ((ctype == "image/jpeg" and data.startswith(b"\xff\xd8\xff")) or
                               (ctype == "image/png" and data.startswith(b"\x89PNG\r\n\x1a\n")) or
                               (ctype == "image/webp" and data.startswith(b"RIFF") and data[8:12] == b"WEBP"))
                if not valid_image:
                    return self.send(415, {"ok": False, "error": "Use a JPG, PNG or WebP photo."})
                with STATE.lock:
                    if session != STATE.session:
                        return self.send(409, {"ok": False, "error": "A new scan has started. Please try again."})
                    total = sum(len(p["data"]) for p in STATE.pages)
                    if len(STATE.pages) >= MAX_PAGES or total + len(data) > MAX_TOTAL:
                        return self.send(507, {"ok": False, "error": "That's a lot of pages. Save these first, then scan more."})
                    STATE.counter += 1
                    pid = "%s-p%d" % (STATE.session, STATE.counter)
                    STATE.pages.append({"id": pid, "data": data, "ctype": ctype})
                    STATE.done = False
                    n = len(STATE.pages)
                say("Received page %d (%d KB)." % (n, len(data) // 1024))
                return self.send(200, {"ok": True, "id": pid})
            if action == "delete":
                pid = (q.get("id") or [""])[0]
                with STATE.lock:
                    if session != STATE.session:
                        return self.send(409, {"ok": False, "error": "A new scan has started."})
                    STATE.pages = [p for p in STATE.pages if p["id"] != pid]
                return self.send(200, {"ok": True})
            if action == "done":
                with STATE.lock:
                    if session != STATE.session:
                        return self.send(409, {"ok": False, "error": "A new scan has started."})
                    STATE.done = True
                    n = len(STATE.pages)
                say("Phone tapped Send to Mac (%d page%s)." % (n, "" if n == 1 else "s"))
                return self.send(200, {"ok": True})
            if action == "more":
                with STATE.lock:
                    if session != STATE.session:
                        return self.send(409, {"ok": False, "error": "A new scan has started."})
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
        if time.monotonic() - STATE.last_activity > IDLE_LIMIT:
            say("No scanning activity for 30 minutes, so the helper stopped itself.")
            server.shutdown()
            return


def open_desktop(token):
    # The fragment stays in the browser. Folio removes it as soon as it pairs.
    app = Path(__file__).resolve().with_name("Folio.html")
    url = app.as_uri() + "#/scan?scanToken=" + token
    if not app.is_file() or not webbrowser.open(url):
        say("Open Folio.html and choose Scan to PDF on this Mac.")
    say("If no QR code appears, select Pair this tab in Scan to PDF and enter the private code below.")
    say(token)


def main():
    global STATE
    parser = argparse.ArgumentParser(description="Send phone scans directly to Folio on this Mac over private Wi-Fi.")
    parser.add_argument("token", nargs="?", help="Optional desktop pairing code from Folio")
    parser.add_argument("--no-open", action="store_true", help="Do not open the desktop browser")
    parser.add_argument("--address", help="This Mac's private IPv4 address, if automatic detection selects the wrong adapter")
    args = parser.parse_args()
    token = args.token or secrets.token_hex(16)
    if not re.fullmatch(r"[0-9a-f]{32}", token):
        parser.error("The pairing code must contain exactly 32 lowercase hexadecimal characters.")
    if args.address:
        try:
            if not local_ipv4(args.address):
                raise ValueError()
        except ValueError:
            parser.error("--address must be this Mac's private IPv4 address.")
    STATE = State(token, args.address)
    if not args.address and STATE.ip.startswith("127."):
        sys.exit("No private Wi-Fi address found. Connect this Mac to private Wi-Fi and try again.")
    try:
        server = ThreadingHTTPServer(("127.0.0.1" if STATE.ip.startswith("127.") else "0.0.0.0", PORT), Handler)
    except OSError:
        print("The scan helper is already running (port %d is in use)." % PORT)
        print("Use its existing browser tab, or stop it with Control-C and try again.")
        sys.exit(1)
    server.daemon_threads = True
    threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    print("Folio phone scanner is running. Keep this window open while you scan.")
    if STATE.ip.startswith("127."):
        print("Loopback only. This mode is for scanner tests on this Mac.")
    else:
        print("Your phone can reach this Mac at %s" % STATE.ip)
    print("Press Control-C to stop. No photos are written to disk by the helper.")
    if not args.token:
        if args.no_open:
            say("Use Pair this tab and enter the private code below.")
            say(token)
        else:
            threading.Timer(0.2, open_desktop, args=(token,)).start()
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        with STATE.lock:
            STATE.pages.clear()
        say("Scanner closed. Received photos have been cleared from the helper's memory.")


PHONE_PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>Folio - Phone scanner</title>
<style>
:root { --ink: #225de7; --on-ink: #fff; --bg: #F2F4F7; --card: #fff; --text: #1D2126; --muted: #5B6470; --line: #D8DDE3; --ok: #20724D; --bad: #B5352B; }
@media (prefers-color-scheme: dark) { :root { --ink: #66f0e9; --on-ink: #092131; --bg: #090f1d; --card: #101a2c; --text: #E6E8EB; --muted: #A0A8B3; --line: #343A41; --ok: #5CC796; --bad: #FF8073; } }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.4 -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif; }
header { flex-wrap: wrap; }
.status { max-width: 100%; overflow-wrap: anywhere; }
.status i { flex-shrink: 0; }
body { min-height: 100vh; padding: env(safe-area-inset-top) 0 calc(96px + env(safe-area-inset-bottom)); }
header { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 18px; }
.brand { display:flex; align-items:center; gap:6px; font-weight: 700; letter-spacing: -.01em; }
.status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 99px; background: var(--card); font-size: 13px; color: var(--muted); box-shadow: 0 0 0 1px var(--line); }
.status i { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); }
.status.off i { background: var(--bad); }
main { padding: 4px 18px 18px; }
h1 { margin: 8px 0 4px; font-size: 28px; line-height: 1.15; letter-spacing: -.03em; }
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
#save { width: 100%; min-height: 54px; border: 0; border-radius: 14px; background: var(--ok); color: var(--on-ink); font-size: 17px; font-weight: 700; }
#save:disabled { opacity: .4; }
.done { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 70vh; padding: 24px; text-align: center; }
.done .tick { width: 72px; height: 72px; border-radius: 50%; background: var(--ok); color: var(--on-ink); display: grid; place-items: center; }
.done .tick svg { width: 38px; height: 38px; }
.done button { margin-top: 10px; padding: 14px 22px; border: 0; border-radius: 12px; background: var(--card); color: var(--text); font-size: 16px; font-weight: 600; box-shadow: 0 0 0 1px var(--line); }
.notice { margin: 0 0 14px; padding: 10px 12px; border-radius: 10px; background: color-mix(in srgb, var(--bad) 14%, var(--card)); color: var(--text); font-size: 14px; }
[hidden] { display: none !important; }
</style>
</head>
<body>
<header data-mac="__MAC__"><div class="brand"><svg width="25" height="25" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="#83c5ff" d="M6 14Q6 10 10 8L28 1q6-2 6 4v23L6 40z"></path><path fill="#4389ff" d="M5 18q0-4 4-5l25-7q5-1 5 4v23L5 43z"></path><path fill="#265aef" d="M3 19q0-5 5-5h33l-6 11H16v4h16l-5 9H16v5q0 4-4 4H7q-4 0-4-4Z"></path><path fill="#1345cb" d="M16 25h19l-19 4z"></path></svg>Folio</div><div class="status" id="status"><i></i><span id="connection-label">Connecting to __MAC__</span></div></header>
<div id="scan">
  <main>
    <div class="notice" id="notice" hidden></div>
    <h1>Scan pages</h1>
    <p>Lay the paper flat on a darker surface. Photos go straight to your Mac over local Wi-Fi as you take them.</p>
    <div class="actions">
      <label class="big primary"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="4"/></svg>Take photo<input type="file" accept="image/*" capture="environment" id="cam" hidden></label>
      <label class="big">Choose from Photos<input type="file" accept="image/*" multiple id="lib" hidden></label>
    </div>
    <ol class="pages" id="pages"></ol>
    <div class="empty" id="empty">Pages you take show up here.</div>
  </main>
  <footer><button id="save" disabled>Send to Mac</button></footer>
</div>
<div class="done" id="done" hidden>
  <div class="tick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
  <h1>Sent to your Mac</h1>
  <p>Your pages are ready in Folio. On your Mac, choose Create PDF to save them.</p>
  <button id="more">Scan more pages</button>
</div>
<script>
(function () {
  'use strict';
  var BASE = '/p/__TOKEN__/';
  var pages = [], session = null, generation = 0, queue = Promise.resolve(), pinging = false;
  var $ = function (id) { return document.getElementById(id); };
  function api(path, opts) {
    var sep = path.indexOf('?') >= 0 ? '&' : '?';
    return fetch(BASE + path + sep + 's=' + encodeURIComponent(session || ''), Object.assign({cache: 'no-store'}, opts || {}))
      .then(function (r) { return r.json().then(function (body) {
        if (!r.ok || !body.ok) throw new Error(body.error || 'Connection failed');
        return body;
      }); });
  }
  function setOnline(ok) {
    $('status').classList.toggle('off', !ok);
    $('connection-label').textContent = ok ? 'Connected to ' + document.querySelector('header').dataset.mac : "Can't reach your Mac";
    $('notice').hidden = ok;
    if (!ok) $('notice').textContent = 'Check the Wi-Fi connection and keep the scanner window open on your Mac.';
  }
  function pending() { return pages.some(function (p) { return !p.id && !p.error; }); }
  function dispose(p) { if (p.local) URL.revokeObjectURL(p.thumb); if (p.xhr) p.xhr.abort(); }
  function draw() {
    var list = $('pages'); list.replaceChildren();
    pages.forEach(function (p, i) {
      var li = document.createElement('li'); li.className = 'pg' + (p.error ? ' err' : '');
      var ph = document.createElement('div'); ph.className = 'ph'; ph.style.backgroundImage = 'url("' + p.thumb + '")'; li.appendChild(ph);
      var n = document.createElement('span'); n.className = 'n';
      n.textContent = p.error ? p.error : p.id ? 'Page ' + (i + 1) : 'Sending...'; li.appendChild(n);
      if (p.error && p.file) {
        var retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again';
        retry.onclick = function () { p.error = ''; enqueue(p); draw(); }; li.appendChild(retry);
      }
      var x = document.createElement('button'); x.className = 'x'; x.type = 'button';
      x.setAttribute('aria-label', 'Remove page ' + (i + 1)); x.textContent = '×';
      x.onclick = function () { remove(p); }; li.appendChild(x); list.appendChild(li);
    });
    $('empty').hidden = pages.length > 0;
    var ready = pages.filter(function (p) { return p.id; }).length;
    $('save').disabled = !ready || pending() || pages.some(function (p) { return !!p.error; });
    $('save').textContent = pending() ? 'Sending...' : ready ? 'Send to Mac · ' + ready + (ready === 1 ? ' page' : ' pages') : 'Send to Mac';
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 2600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (b) { c.width = c.height = 1; if (b) resolve(b); else reject(new Error('Photo could not be read')); }, 'image/jpeg', 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Use a JPG or PNG photo')); };
      img.src = url;
    });
  }
  function enqueue(p) {
    var epoch = generation, scanSession = session;
    queue = queue.then(function () {
      if (epoch !== generation || pages.indexOf(p) < 0) return;
      return shrink(p.file).then(function (blob) {
        if (epoch !== generation || pages.indexOf(p) < 0) return;
        return new Promise(function (resolve, reject) {
          var xhr = p.xhr = new XMLHttpRequest(); xhr.timeout = 30000;
          xhr.open('POST', BASE + 'upload?s=' + encodeURIComponent(scanSession));
          xhr.setRequestHeader('Content-Type', 'image/jpeg');
          xhr.onload = function () { try {
            var r = JSON.parse(xhr.responseText);
            if (xhr.status !== 200 || !r.ok) throw new Error(r.error || 'Not sent');
            if (epoch !== generation) return resolve();
            if (pages.indexOf(p) >= 0) { p.id = r.id; p.error = ''; }
            else api('delete?id=' + encodeURIComponent(r.id), {method: 'POST'}).catch(function () {});
            resolve();
          } catch (e) { reject(e); } };
          xhr.onerror = xhr.ontimeout = function () { reject(new Error('Not sent - try again')); };
          xhr.onabort = function () { resolve(); }; xhr.send(blob);
        });
      }).catch(function (e) { if (epoch === generation && pages.indexOf(p) >= 0) p.error = e.message; })
        .then(function () { p.xhr = null; draw(); });
    });
  }
  function upload(file) {
    var p = {file: file, thumb: URL.createObjectURL(file), local: true, id: null, error: ''};
    pages.push(p); enqueue(p); draw();
  }
  function remove(p) {
    if (!p.id) { pages = pages.filter(function (x) { return x !== p; }); dispose(p); draw(); return; }
    api('delete?id=' + encodeURIComponent(p.id), {method: 'POST'}).then(function () {
      pages = pages.filter(function (x) { return x !== p; }); dispose(p); draw();
    }).catch(function () { setOnline(false); });
  }
  function pick(input) {
    input.addEventListener('change', function () {
      var files = Array.prototype.slice.call(input.files); input.value = '';
      Promise.resolve(initialReady).then(function () { return session ? null : ping(); }).then(function () {
        if (!session) { setOnline(false); return; } files.forEach(upload);
      });
    });
  }
  pick($('cam')); pick($('lib'));
  $('save').onclick = function () {
    $('save').disabled = true;
    api('done', {method: 'POST'}).then(function () { $('scan').hidden = true; $('done').hidden = false; })
      .catch(function () { setOnline(false); draw(); });
  };
  $('more').onclick = function () {
    api('more', {method: 'POST'}).then(function () { $('done').hidden = true; $('scan').hidden = false; draw(); })
      .catch(function () { setOnline(false); });
  };
  function ping() {
    if (pinging || pending()) return Promise.resolve(); pinging = true;
    return api('state').then(function (s) {
      setOnline(true); if (pending()) return;
      if (session !== null && session !== s.session) { generation++; pages.forEach(dispose); pages = []; }
      session = s.session;
      var ids = new Set(s.pages.map(function (p) { return p.id; }));
      pages.filter(function (p) { return p.id && !ids.has(p.id); }).forEach(dispose);
      pages = pages.filter(function (p) { return !p.id || ids.has(p.id); });
      s.pages.forEach(function (p) {
        if (!pages.some(function (x) { return x.id === p.id; })) pages.push({id: p.id, thumb: BASE + 'page?id=' + encodeURIComponent(p.id), local: false, error: ''});
      });
      $('done').hidden = !s.done; $('scan').hidden = !!s.done; draw();
    }).catch(function () { setOnline(false); }).then(function () { pinging = false; });
  }
  var initialReady = ping(); setInterval(ping, 2000); draw();
})();
</script>
</body>
</html>
"""

if __name__ == "__main__":
    main()
