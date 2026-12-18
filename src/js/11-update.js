/* ---------- Versions and updates ---------- */
/* Folio is a file on the person's computer, so it can't quietly update itself the way a website does.
   When online, it asks GitHub at most once a day (or when asked) for version.json: the newest version
   number, short notes, the download link and the new file's SHA-256 fingerprint. Nothing about the
   person or their files is sent. If a newer version exists, a banner offers it:
   - Chrome and Edge (File System Access API): download and verify it, then write it over this very file.
     The person points at their Folio file once; the handle is kept in IndexedDB so later updates are one click.
   - Safari and Firefox can't write to files, so the "Update Folio" helper in the Folio folder does it with
     one double-click, or Folio downloads the verified new file for the person to swap in.
   Automated browsers (navigator.webdriver) skip the automatic check, so test runs never go online. */
const FOLIO_VERSION = '@@FOLIO_VERSION@@'; // build.py writes the number from VERSION here and into <meta name="folio-version">
const UPDATE_BASE = 'https://raw.githubusercontent.com/bl4ck0uc4st/folio/'; // the only https address the page's CSP allows
const UPDATE_INFO = UPDATE_BASE + 'main/version.json';
const UPDATE_RELEASES = 'https://github.com/bl4ck0uc4st/folio/releases/latest';
const UPDATE_EVERY = 24 * 60 * 60 * 1000;

ICON.update = svg('<circle cx="10" cy="10" r="7.5"/><path d="M10 13.6V6.7M6.9 9.6L10 6.5l3.1 3.1"/>');
ICON.shield = svg('<path d="M10 2.6l6 2.3v4.5c0 3.8-2.5 6.7-6 8-3.5-1.3-6-4.2-6-8V4.9z"/><path d="M7.3 10.1l1.9 1.9 3.6-3.7"/>');

const UPD = { auto: true, last: 0, skip: '', latest: null, pending: null };
let updBusy = false; // a check or a download is running

/* ---------- version.json ---------- */
/* Only well-formed info is used: a plain version number, a fingerprint, and a download link inside Folio's own repo. */
function readManifest(j) {
  if (!j || typeof j !== 'object') return null;
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const version = text(j.version, 20);
  const sha = text(j.html_sha256, 64).toLowerCase();
  let url = '';
  try { url = new URL(text(j.html_url, 400)).href; } catch { url = ''; }
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[0-9a-f]{64}$/.test(sha) || !url.startsWith(UPDATE_BASE)) return null;
  const size = Number(j.html_size);
  return {
    version,
    released: /^\d{4}-\d{2}-\d{2}$/.test(j.released) ? j.released : '',
    summary: text(j.summary, 240),
    notes: (Array.isArray(j.notes) ? j.notes : []).filter((n) => typeof n === 'string' && n.trim()).slice(0, 12).map((n) => n.trim().slice(0, 300)),
    html_url: url,
    html_sha256: sha,
    html_size: Number.isInteger(size) && size > 0 ? size : 0,
  };
}
function cmpVersion(a, b) {
  const pa = String(a).split('.'), pb = String(b).split('.');
  for (let i = 0; i < 3; i++) {
    const d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}
const shortVersion = (v) => String(v).replace(/^(\d+\.\d+)\.0$/, '$1');
const isNewer = (m) => !!m && cmpVersion(m.version, FOLIO_VERSION) > 0;
const canReplaceInPlace = () => typeof window.showSaveFilePicker === 'function';

/* Saved with the other preferences (see loadPrefs/savePrefs). */
function loadUpdatePrefs(p) {
  const o = p && typeof p === 'object' ? p : {};
  UPD.auto = o.auto !== false;
  UPD.last = Number.isFinite(o.last) ? o.last : 0;
  UPD.skip = typeof o.skip === 'string' ? o.skip : '';
  UPD.latest = readManifest(o.latest);
  const pe = o.pending;
  UPD.pending = pe && typeof pe === 'object' && typeof pe.to === 'string'
    ? { to: pe.to, name: String(pe.name || 'Folio.html').slice(0, 200), at: Number(pe.at) || 0 } : null;
}
const updatePrefs = () => ({ auto: UPD.auto, last: UPD.last, skip: UPD.skip, latest: UPD.latest, pending: UPD.pending });

/* Where this copy of Folio lives: its file name and the last folders of its path ("Documents › Folio"). */
function herePlace() {
  if (location.protocol !== 'file:') return null;
  let parts;
  try { parts = decodeURIComponent(location.pathname).split('/').filter(Boolean); } catch { return null; }
  if (!parts.length) return null;
  return { file: parts[parts.length - 1], folder: parts.slice(-3, -1).join(' › ') };
}

/* ---------- Network: the version check and the download ---------- */
async function fetchUpdateInfo() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(UPDATE_INFO, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const m = readManifest(JSON.parse(await res.text()));
    if (!m) throw new Error('version.json is not in the expected shape');
    return m;
  } finally {
    clearTimeout(timer);
  }
}

const updError = (kind) => Object.assign(new Error(kind), { kind });
let updDownload = null; // the AbortController of a running download
function cancelUpdateDownload() {
  if (updDownload) { updDownload.cancelled = true; updDownload.abort(); }
}
/* The version a Folio file says it is, from its <meta name="folio-version">. */
function versionInside(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, 16384));
  const m = head.match(/<meta name="folio-version" content="([^"]*)"/);
  return m ? m[1] : '';
}
/* Downloads the new Folio and makes sure it's exactly the published file: same size, same SHA-256, right version. */
async function downloadUpdate(m, onProgress) {
  const ctl = new AbortController();
  updDownload = ctl;
  let timer = 0;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 30000); }; // give up if it stalls
  arm();
  try {
    let bytes;
    try {
      const res = await fetch(m.html_url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
      if (!res.ok) throw updError('network');
      const total = m.html_size;
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader();
        const chunks = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          got += value.length;
          arm();
          if (got > (total || 32e6) * 2) { reader.cancel().catch(() => {}); throw updError('mismatch'); }
          if (onProgress) onProgress(got, total);
        }
        bytes = new Uint8Array(got);
        let at = 0;
        for (const c of chunks) { bytes.set(c, at); at += c.length; }
      } else {
        bytes = new Uint8Array(await res.arrayBuffer());
      }
    } catch (e) {
      if (e && e.kind) throw e;
      throw updError(ctl.cancelled ? 'cancelled' : 'network');
    }
    if (m.html_size && bytes.length !== m.html_size) throw updError('mismatch');
    if ((await sha256Hex(bytes)) !== m.html_sha256) throw updError('mismatch');
    if (versionInside(bytes) !== m.version) throw updError('mismatch');
    return bytes;
  } finally {
    clearTimeout(timer);
    if (updDownload === ctl) updDownload = null;
  }
}

/* ---------- SHA-256 ---------- */
async function sha256Hex(bytes) {
  try {
    if (window.crypto && crypto.subtle && crypto.subtle.digest) {
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch { /* fall back to the plain version below */ }
  return sha256Fallback(bytes);
}
/* For browsers that keep WebCrypto from local files. FIPS 180-4, straight from the spec. */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
function sha256Fallback(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const n = bytes.length;
  const buf = new Uint8Array((((n + 8) >> 6) + 1) * 64);
  buf.set(bytes);
  buf[n] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(buf.length - 8, Math.floor(n / 0x20000000));
  view.setUint32(buf.length - 4, (n << 3) >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const W = new Uint32Array(64);
  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = W[i - 15], y = W[i - 2];
      W[i] = W[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + W[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10));
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], k = H[7];
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + SHA256_K[i] + W[i]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += k;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

/* ---------- The remembered Folio file (Chrome and Edge) ---------- */
function handleStore(mode, act) {
  return new Promise((resolve) => {
    let req;
    try { req = indexedDB.open('folio-update', 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      let out = null;
      try {
        const tx = db.transaction('kv', mode);
        const r = act(tx.objectStore('kv'));
        r.onsuccess = () => { out = r.result; };
        tx.oncomplete = () => { db.close(); resolve(out == null ? null : out); };
        tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
      } catch { db.close(); resolve(null); } // e.g. a handle that can't be stored
    };
  });
}
const savedFolioFile = () => handleStore('readonly', (s) => s.get('folio'));
const rememberFolioFile = (handle) => handleStore('readwrite', (s) => s.put(handle, 'folio'));
const forgetFolioFile = () => handleStore('readwrite', (s) => s.delete('folio'));
async function canWrite(handle, ask) {
  const opts = { mode: 'readwrite' };
  if (typeof handle.queryPermission !== 'function') return true;
  let state = await handle.queryPermission(opts);
  if (state !== 'granted' && ask && typeof handle.requestPermission === 'function') state = await handle.requestPermission(opts);
  return state === 'granted';
}
async function looksLikeFolio(handle) {
  try {
    const head = await (await handle.getFile()).slice(0, 16384).text();
    return /name="folio-version"|<title>Folio<\/title>/.test(head);
  } catch { return false; } // moved or deleted
}

/* ---------- The update dialog ---------- */
let updDialog = null;
function showUpdate(view) {
  if (!updDialog) {
    const root = h('div', { class: 'upd-dialog' });
    const m = openModal({ body: root, className: 'upd-card', onClose: () => { updDialog = null; cancelUpdateDownload(); } });
    m.card.id = 'update-dialog';
    m.card.setAttribute('aria-labelledby', 'upd-title');
    updDialog = { m, root };
  }
  updDialog.view = view.name;
  updDialog.root.dataset.view = view.name;
  updDialog.root.replaceChildren(
    h('h3', { id: 'upd-title' }, view.title),
    h('div', { class: 'upd-body' }, view.body || []),
    view.actions && view.actions.length ? h('div', { class: 'modal-actions' }, view.actions) : null);
  const focus = $('.modal-actions .btn.primary', updDialog.root) || $('.modal-actions .btn', updDialog.root);
  if (focus) setTimeout(() => focus.focus(), 40);
}
const closeUpdate = () => { if (updDialog) updDialog.m.close(null); };
const updBtn = (label, run, cls, id) => h('button', { type: 'button', class: `btn ${cls || ''}`.trim(), id: id || null, onclick: run }, label);
const para = (...kids) => h('p', null, ...kids);

function privacyNote() {
  return h('p', { class: 'upd-privacy' }, ico('shield', 'upd-pico'),
    h('span', null, 'Folio still works offline. Checking for updates only asks GitHub for the newest version number; your files never leave this computer.'));
}
function autoCheckBox(label = 'Check for updates automatically') {
  const c = check(label, UPD.auto, setAutoCheck);
  c.classList.add('upd-auto');
  return c;
}
function setAutoCheck(on) {
  UPD.auto = !!on;
  savePrefs();
  for (const box of $$('.upd-auto input')) box.checked = UPD.auto;
  if (UPD.auto) scheduleAutoCheck();
}
function fileCard(place) {
  return place ? h('div', { class: 'upd-file' }, ico('doc'), h('div', null, h('strong', null, place.file), place.folder ? h('span', null, place.folder) : null)) : null;
}
function fmtDay(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}
function whatsNew(m) {
  if (m.notes.length) return [h('h4', null, 'What’s new'), h('ul', { class: 'upd-notes' }, m.notes.map((n) => h('li', null, n)))];
  return m.summary ? para(m.summary) : null;
}
const progressBar = (fill, moving) => h('div', { class: `progress upd-progress${moving ? ' moving' : ''}` }, fill || h('i'));

// Downloaded scripts aren't signed by Apple or Microsoft, so the first run needs a one-time OK.
function firstRunHint() {
  const p = navigator.platform || navigator.userAgent || '';
  if (/Mac/.test(p)) return 'The first time, your Mac may say it can\u2019t open it. Click Done, then open System Settings \u203a Privacy & Security, scroll down and click Open Anyway. You only need to do this once.';
  if (/Win/.test(p)) return 'The first time, Windows may say it protected your PC. Click More info, then Run anyway. You only need to do this once.';
  return '';
}

function viewAvailable(m) {
  const v = shortVersion(m.version);
  const here = herePlace();
  const inPlace = canReplaceInPlace();
  const where = here && here.folder ? [' (', h('span', { class: 'upd-path' }, here.folder), ')'] : '';
  const how = inPlace
    ? h('div', { class: 'upd-how' },
      para('Folio downloads the new version, checks that it matches the published one, and puts it in place of this copy.'),
      h('p', { class: 'upd-sub' }, 'Rather do it yourself? ', h('button', { type: 'button', class: 'linkish', id: 'upd-download', onclick: () => saveCopy(m) }, 'Download the new file'), '.'))
    : h('div', { class: 'upd-how' },
      para('Open the ', h('strong', null, 'Update Folio'), ' file in your Folio folder', where, '. It downloads the new version, replaces this copy and opens it.'),
      firstRunHint() && h('p', { class: 'upd-sub' }, firstRunHint()),
      h('p', { class: 'upd-sub' }, 'Or download the new Folio.html below and use it in place of this one. No Update Folio file? ',
        h('a', { href: UPDATE_RELEASES, target: '_blank', rel: 'noopener noreferrer' }, 'Get the whole Folio folder'), '.'));
  return {
    name: 'available',
    title: `Folio ${v} is available`,
    body: [
      para(`You have version ${shortVersion(FOLIO_VERSION)}.`, m.released ? ` Version ${v} came out on ${fmtDay(m.released)}.` : ''),
      whatsNew(m), how, privacyNote(), autoCheckBox(),
    ],
    actions: [
      updBtn('Not now', () => { skipVersion(m); closeUpdate(); }, 'quiet', 'upd-not-now'),
      inPlace ? updBtn('Update now', () => startUpdate(m), 'primary', 'upd-update-now')
        : updBtn(`Download Folio ${v}`, () => saveCopy(m), 'primary', 'upd-download-new'),
    ],
  };
}
function viewDownloading(m) {
  const fill = h('i');
  const label = h('span', { class: 'upd-progress-text' }, 'Starting…');
  return {
    name: 'downloading',
    title: `Downloading Folio ${shortVersion(m.version)}…`,
    body: [progressBar(fill), label, para('Folio checks the download before using it. Nothing changes until it passes.')],
    actions: [updBtn('Cancel', closeUpdate, 'quiet', 'upd-cancel')],
    progress(got, total) {
      if (total) fill.style.width = `${Math.min(100, Math.round((got / total) * 100))}%`;
      label.textContent = total ? `${fmtSize(got)} of ${fmtSize(total)}` : fmtSize(got);
    },
  };
}
/* The new file is verified; now it needs a place: the remembered file, or the one the person picks. */
function viewReady(m, bytes, handle) {
  const v = shortVersion(m.version);
  if (handle) {
    return {
      name: 'ready',
      title: `Folio ${v} is ready`,
      body: [para('The new version is downloaded and checked. Allow Folio to replace ', h('strong', null, handle.name || 'Folio.html'), ', the file you chose last time.')],
      actions: [
        updBtn('Choose another file', () => pickAndInstall(m, bytes), 'quiet', 'upd-choose-other'),
        updBtn(`Replace ${handle.name || 'Folio.html'}`, () => allowAndInstall(m, bytes, handle), 'primary', 'upd-replace'),
      ],
    };
  }
  const here = herePlace();
  return {
    name: 'ready',
    title: `Folio ${v} is ready`,
    body: [
      para('The new version is downloaded and checked. Now choose your current Folio file to replace it', here ? ':' : '.'),
      fileCard(here),
      h('p', { class: 'upd-sub' }, 'In the save window, open that folder and click Save, then Replace.'),
    ],
    actions: [updBtn('Cancel', closeUpdate, 'quiet', 'upd-cancel'), updBtn('Choose Folio file…', () => pickAndInstall(m, bytes), 'primary', 'upd-choose')],
  };
}
function viewProblem(kind, m, bytes, retry) {
  const close = updBtn('Close', closeUpdate, 'quiet', 'upd-close');
  if (kind === 'mismatch') {
    return {
      name: 'mismatch',
      title: 'Update stopped for safety',
      body: [
        para('The downloaded file doesn’t match the published version of Folio, so it wasn’t used. Nothing on this computer was changed.'),
        para('This can happen when a download is cut short or changed on the way. Please try again later.'),
      ],
      actions: [close, updBtn('Try again', retry, 'primary', 'upd-retry')],
    };
  }
  if (kind === 'write') {
    return {
      name: 'write-failed',
      title: 'Couldn’t replace the file',
      body: [para('Folio couldn’t save the new version there. You can download it instead and put it in place of your old Folio file.')],
      actions: [close, updBtn(`Download Folio ${shortVersion(m.version)}`, () => saveCopy(m, bytes), 'primary', 'upd-download-new')],
    };
  }
  if (kind === 'save') {
    return {
      name: 'save-failed',
      title: 'Couldn’t open the save window',
      body: [para('Try again, or download the new version and put it in place of your old Folio file yourself.')],
      actions: [updBtn('Download instead', () => saveCopy(m, bytes), 'quiet', 'upd-download-new'), updBtn('Choose Folio file…', () => pickAndInstall(m, bytes), 'primary', 'upd-choose')],
    };
  }
  return {
    name: 'network-failed',
    title: 'Couldn’t download the update',
    body: [para('Check your internet connection and try again. Nothing on this computer was changed.')],
    actions: [close, updBtn('Try again', retry, 'primary', 'upd-retry')],
  };
}
function viewNotes(m) {
  return {
    name: 'notes',
    title: `What’s new in Folio ${shortVersion(m.version)}`,
    body: [m.notes.length ? h('ul', { class: 'upd-notes' }, m.notes.map((n) => h('li', null, n))) : para(m.summary), privacyNote()],
    actions: [updBtn('Done', closeUpdate, 'primary', 'upd-done')],
  };
}
/* After an in-place update the page reloads; if it's still the old version, the new copy went somewhere else. */
function viewElsewhere(p) {
  return {
    name: 'elsewhere',
    title: 'This copy of Folio wasn’t updated',
    body: [
      para(`Folio ${shortVersion(p.to)} was saved as `, h('strong', null, p.name), ` in the folder you chose. This page is a different copy, still on version ${shortVersion(FOLIO_VERSION)}`, herePlace() ? ':' : '.'),
      fileCard(herePlace()),
      para('Open the new copy from the folder you chose, or update again and choose this file.'),
    ],
    actions: [updBtn('Close', closeUpdate, 'quiet', 'upd-close'), isNewer(UPD.latest) ? updBtn('Update again', () => startUpdate(UPD.latest), 'primary', 'upd-again') : null].filter(Boolean),
  };
}

/* ---------- Checking ---------- */
async function checkNow() {
  if (updBusy) return;
  updBusy = true;
  showUpdate({
    name: 'checking',
    title: 'Checking for updates…',
    body: [progressBar(null, true), privacyNote()],
    actions: [updBtn('Cancel', closeUpdate, 'quiet', 'upd-cancel')],
  });
  let m = null;
  try { m = await fetchUpdateInfo(); } catch { m = null; } finally { updBusy = false; }
  if (m) { UPD.latest = m; UPD.last = Date.now(); savePrefs(); refreshUpdateUI(); }
  if (!updDialog || updDialog.view !== 'checking') return; // closed while waiting
  if (!m) {
    showUpdate({
      name: 'check-failed',
      title: 'Couldn’t check for updates',
      body: [para('Folio couldn’t reach GitHub. Check your internet connection and try again. Everything else in Folio works offline.'), autoCheckBox()],
      actions: [updBtn('Close', closeUpdate, 'quiet', 'upd-close'), updBtn('Try again', checkNow, 'primary', 'upd-retry')],
    });
  } else if (isNewer(m)) {
    showUpdate(viewAvailable(m));
  } else {
    showUpdate({
      name: 'uptodate',
      title: 'Folio is up to date',
      body: [para(`You have the newest version, ${FOLIO_VERSION}.`), privacyNote(), autoCheckBox()],
      actions: [updBtn('Done', closeUpdate, 'primary', 'upd-done')],
    });
  }
}
let autoTimer = 0;
let waitingOnline = false;
function autoCheckDue(now = Date.now()) {
  return UPD.auto && !navigator.webdriver && !(UPD.last <= now && now - UPD.last < UPDATE_EVERY);
}
function scheduleAutoCheck(delay = 1500) {
  clearTimeout(autoTimer);
  if (!autoCheckDue()) return;
  if (navigator.onLine === false) {
    if (!waitingOnline) {
      waitingOnline = true;
      window.addEventListener('online', () => { waitingOnline = false; scheduleAutoCheck(); }, { once: true });
    }
    return;
  }
  autoTimer = setTimeout(autoCheck, delay);
}
async function autoCheck() {
  if (!autoCheckDue() || updBusy) return;
  UPD.last = Date.now();
  savePrefs();
  try {
    UPD.latest = await fetchUpdateInfo();
    savePrefs();
    refreshUpdateUI();
  } catch { /* Offline, or GitHub didn't answer: stay quiet and try again tomorrow. */ }
}

/* ---------- Updating ---------- */
async function startUpdate(m) {
  if (!m || updBusy) return;
  if (!canReplaceInPlace()) { showUpdate(viewAvailable(m)); return; }
  updBusy = true;
  try {
    // A file chosen in an earlier update makes this one click. Ask to write to it now,
    // while the click still counts as a user gesture for the browser's permission prompt.
    let handle = await savedFolioFile();
    let allowed = false;
    if (handle && typeof handle.createWritable === 'function') {
      try { allowed = await canWrite(handle, true); } catch { allowed = false; }
      if (allowed && !(await looksLikeFolio(handle))) { forgetFolioFile(); handle = null; allowed = false; }
    } else {
      handle = null;
    }
    const view = viewDownloading(m);
    showUpdate(view);
    let bytes;
    try {
      bytes = await downloadUpdate(m, view.progress);
    } catch (e) {
      if (e.kind !== 'cancelled' && updDialog) showUpdate(viewProblem(e.kind, m, null, () => startUpdate(m)));
      return;
    }
    if (handle && allowed) await installUpdate(m, bytes, handle);
    else showUpdate(viewReady(m, bytes, handle));
  } finally {
    updBusy = false;
  }
}
async function pickAndInstall(m, bytes) {
  const here = herePlace();
  let handle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName: here && /\.html?$/i.test(here.file) ? here.file : 'Folio.html',
      types: [{ description: 'Folio', accept: { 'text/html': ['.html'] } }],
    });
  } catch (e) {
    if (!e || e.name !== 'AbortError') showUpdate(viewProblem('save', m, bytes));
    return; // closing the save window just leaves this step open
  }
  await installUpdate(m, bytes, handle);
}
async function allowAndInstall(m, bytes, handle) {
  let ok = false;
  try { ok = await canWrite(handle, true); } catch { ok = false; }
  if (ok) await installUpdate(m, bytes, handle);
  else showUpdate(viewReady(m, bytes, null));
}
async function installUpdate(m, bytes, handle) {
  const v = shortVersion(m.version);
  showUpdate({ name: 'installing', title: `Installing Folio ${v}…`, body: [progressBar(null, true)] });
  try {
    const w = await handle.createWritable();
    try {
      await w.write(new Blob([bytes], { type: 'text/html' }));
      await w.close();
    } catch (e) {
      try { await w.abort(); } catch { /* already closed */ }
      throw e;
    }
  } catch (e) {
    console.warn('Folio update: could not write the new version', e);
    showUpdate(viewProblem('write', m, bytes));
    return;
  }
  await Promise.race([rememberFolioFile(handle), sleep(1500)]);
  UPD.pending = { to: m.version, name: String(handle.name || 'Folio.html'), at: Date.now() };
  savePrefs();
  showUpdate({
    name: 'installed',
    title: `Folio ${v} is installed`,
    body: [para('Opening the new version…')],
    actions: [updBtn('Open it now', () => location.reload(), 'primary', 'upd-reload')],
  });
  setTimeout(() => location.reload(), 900);
}
/* Safari and Firefox (or anyone who prefers it): a verified copy goes to Downloads, to swap in by hand. */
async function saveCopy(m, have) {
  let bytes = have;
  if (!bytes) {
    if (updBusy) return;
    updBusy = true;
    const view = viewDownloading(m);
    showUpdate(view);
    try {
      bytes = await downloadUpdate(m, view.progress);
    } catch (e) {
      if (e.kind !== 'cancelled' && updDialog) showUpdate(viewProblem(e.kind, m, null, () => saveCopy(m)));
      return;
    } finally {
      updBusy = false;
    }
  }
  download(bytes, 'Folio.html', true);
  const here = herePlace();
  showUpdate({
    name: 'saved',
    title: `Folio ${shortVersion(m.version)} is downloaded`,
    body: [
      para('Your browser saved it as ', h('strong', null, 'Folio.html'), ', usually in your Downloads folder.'),
      para('Move it into your Folio folder', here && here.folder ? [' (', h('span', { class: 'upd-path' }, here.folder), ')'] : '', ' in place of the old Folio.html, then open it.'),
      h('p', { class: 'upd-sub' }, 'If it was saved as “Folio (1).html”, rename it to Folio.html once the old one is gone.'),
    ],
    actions: [updBtn('Done', closeUpdate, 'primary', 'upd-done')],
  });
}

/* ---------- Banner and home footer ---------- */
function updateBanner() {
  const m = UPD.latest;
  let el = $('#update-banner');
  if (!isNewer(m) || m.version === UPD.skip) { if (el) el.remove(); return; }
  if (el && el.dataset.version === m.version) return;
  const main = $('.main');
  if (!main) return;
  const fresh = !el;
  if (fresh) el = h('div', { id: 'update-banner', class: 'upd-banner', role: 'status' });
  el.dataset.version = m.version;
  el.replaceChildren(
    h('span', { class: 'upd-badge', html: ICON.update }),
    h('div', { class: 'upd-text' }, h('strong', null, `Folio ${shortVersion(m.version)} is available`), m.summary ? h('span', null, m.summary) : null),
    h('div', { class: 'upd-actions' },
      updBtn('Update', () => startUpdate(m), 'small primary', 'upd-update'),
      updBtn('What’s new', () => showUpdate(viewAvailable(m)), 'small', 'upd-whats-new'),
      updBtn('Not now', () => skipVersion(m, true), 'small quiet', 'upd-later')));
  if (fresh) {
    main.prepend(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  }
}
function skipVersion(m, fromBanner) {
  UPD.skip = m.version;
  savePrefs();
  refreshUpdateUI();
  if (fromBanner) toast('Hidden until the next version. You can still update from the bottom of the home screen.', 'info', 6000);
}
function updateFoot() {
  const m = UPD.latest;
  const link = isNewer(m)
    ? h('button', { type: 'button', class: 'linkish strong', id: 'check-updates', onclick: () => showUpdate(viewAvailable(m)) }, `Folio ${shortVersion(m.version)} is available`)
    : h('button', { type: 'button', class: 'linkish', id: 'check-updates', onclick: () => checkNow() }, 'Check for updates');
  const dot = () => h('span', { class: 'sep', 'aria-hidden': 'true' }, '·');
  return h('div', { class: 'home-version', id: 'home-version' },
    h('span', { id: 'folio-version' }, `Folio ${FOLIO_VERSION}`), dot(), link, dot(), autoCheckBox('Check automatically'));
}
function refreshUpdateUI() {
  updateBanner();
  const foot = $('#home-version');
  if (foot) foot.replaceWith(updateFoot());
}

/* ---------- Start ---------- */
/* After an in-place update the page reloads into the new file; say so, or explain where the new copy went. */
function finishPendingUpdate() {
  const p = UPD.pending;
  if (!p) return;
  UPD.pending = null;
  savePrefs();
  if (Date.now() - p.at > 15 * 60 * 1000) return; // an old note: the person has moved on
  if (cmpVersion(FOLIO_VERSION, p.to) >= 0) {
    const m = UPD.latest;
    const notes = m && m.version === FOLIO_VERSION && (m.notes.length || m.summary) ? { label: 'What’s new', run: () => showUpdate(viewNotes(m)) } : undefined;
    toast(`Folio is updated to version ${shortVersion(FOLIO_VERSION)}.`, 'ok', 9000, notes);
  } else {
    forgetFolioFile();
    showUpdate(viewElsewhere(p));
  }
}
function updateStart() {
  finishPendingUpdate();
  updateBanner();
  scheduleAutoCheck();
}

window.PDFToolkit = Object.assign(window.PDFToolkit || {}, {
  update: { UPD, FOLIO_VERSION, cmpVersion, readManifest, sha256Hex, sha256Fallback, versionInside, checkNow, autoCheck, startUpdate },
});
