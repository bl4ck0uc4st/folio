/* The app contacts only the loopback API. The phone uses a separate private link. */
const SCAN_ORIGIN = 'http://127.0.0.1:47321';
const SCAN_PAIR_KEY = 'folio/mac/scan-pair';
let scanPair = null;
function rememberPair(value) {
  scanPair = value;
  try {
    if (value) sessionStorage.setItem(SCAN_PAIR_KEY, value);
    else sessionStorage.removeItem(SCAN_PAIR_KEY);
  } catch { /* A private window can still pair in memory. */ }
}
{
  // The launcher supplies the token in a fragment, never as a remote URL.
  const launch = location.hash.match(/^#\/scan\?scanToken=([0-9a-f]{32})$/);
  if (launch) {
    rememberPair(launch[1]);
    try { history.replaceState(null, '', '#/scan'); } catch { location.replace('#/scan'); }
  } else {
    try {
      const saved = sessionStorage.getItem(SCAN_PAIR_KEY);
      if (/^[0-9a-f]{32}$/.test(saved || '')) scanPair = saved;
    } catch { /* private session */ }
  }
}
function helperSource() {
  return new TextDecoder().decode(base64ToBytes($('#scan-helper-src').textContent.trim()));
}
async function helperFetch(path, opts = {}, timeout = 5000) {
  if (!scanPair) throw new Error('Scanner is disconnected');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(`${SCAN_ORIGIN}${path}${sep}t=${scanPair}`, {
      ...opts, cache: 'no-store', credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`Local scanner returned ${res.status}`);
    return res;
  } finally { clearTimeout(timer); }
}
function privatePhoneUrl(url) {
  const match = /^http:\/\/((?:\d{1,3}\.){3}\d{1,3}):47321\/p\/[A-Za-z0-9_-]+$/.exec(url || '');
  if (!match) return false;
  const parts = match[1].split('.').map(Number);
  const [a, b] = parts;
  return parts.every(n => n <= 255) && (a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254));
}
function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text); qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges" aria-label="Scan with your phone camera"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}
const PHONE_SCAN_METHODS = {
  leave() { clearInterval(this.timer); this.timer = null; },
  startPolling() {
    if (this.timer || !scanPair) return;
    this.timer = setInterval(() => this.poll(), 1500);
    this.poll();
  },
  async poll() {
    if (this.polling || this.resetting || this.stopping) return;
    this.polling = true;
    const st = this.state, generation = st.generation;
    try {
      const info = await (await helperFetch('/api/state')).json();
      if (!this.timer || this.resetting || this.stopping || st.generation !== generation) return;
      if (!info.ok || !Array.isArray(info.pages) || !privatePhoneUrl(info.phoneUrl)) throw new Error('Invalid local scanner response');
      const changed = !st.helper || st.helper.phoneUrl !== info.phoneUrl;
      if (st.session !== null && st.session !== info.session) {
        st.generation++;
        st.seen.clear(); st.fetching.clear(); st.done = false;
      }
      st.session = info.session;
      st.helper = info;
      const prev = st.conn;
      st.conn = info.phoneSeen != null && info.phoneSeen < 10 ? 'phone' : 'ready';
      const ids = new Set(info.pages.map(p => p.id));
      const removed = st.pages.filter(p => p.source === 'phone' && !ids.has(p.id));
      for (const p of removed) if (p.thumb) URL.revokeObjectURL(p.thumb);
      if (removed.length) st.pages = st.pages.filter(p => !removed.includes(p));
      let added = false;
      for (const p of info.pages) {
        if (st.seen.has(p.id) || st.fetching.has(p.id)) continue;
        const epoch = st.generation;
        const slot = { key: uid(), id: p.id, source: 'phone', blob: null, quad: null, rot: 0, filter: null, thumb: null, busy: true };
        st.fetching.add(p.id); st.pages.push(slot); added = true;
        helperFetch(`/api/page?id=${encodeURIComponent(p.id)}`, {}, 20000)
          .then(r => r.blob())
          .then(blob => {
            if (st.generation !== epoch || !st.pages.includes(slot)) return;
            st.seen.add(p.id);
            return this.addPage({ blob, slot });
          })
          .catch(() => {
            st.pages = st.pages.filter(x => x !== slot);
            this.renderPages();
          })
          .finally(() => { if (st.generation === epoch) st.fetching.delete(p.id); });
      }
      if (removed.length || added) this.renderPages();
      if (info.done && !st.done && info.pages.length) toast(`Your phone sent ${plural(info.pages.length, 'page')}. Check them, then create the PDF.`, 'ok', 7000);
      st.done = !!info.done;
      if (changed || prev !== st.conn) this.renderConnect();
      this.pairing = false;
    } catch {
      if (st.generation === generation && !this.resetting && !this.stopping) {
        const changed = st.conn !== 'off';
        st.conn = 'off'; st.helper = null;
        if (changed) this.renderConnect();
        if (this.pairing) {
          this.pairing = false;
          toast('Check your pairing code and make sure the scanner is running in Terminal.', 'warn');
        }
      }
    } finally { this.polling = false; }
  },
  async newScan() {
    if (this.resetting || this.stopping) return;
    this.resetting = true;
    const st = this.state;
    try {
      if (st.conn !== 'off') {
        const reset = await (await helperFetch('/api/reset', { method: 'POST' })).json();
        st.session = reset.session;
      } else if (st.session !== null) {
        // An expired helper cannot acknowledge a reset. Detach it before clearing locally.
        this.leave();
        rememberPair(null);
        st.session = null;
        toast('Cleared pages on this Mac. If the scanner is still running, stop it in Terminal.', 'warn');
      }
      st.generation++;
      for (const p of st.pages) if (p.thumb) URL.revokeObjectURL(p.thumb);
      st.pages = []; st.seen.clear(); st.fetching.clear(); st.done = false;
      if (S.tool === 'scan') render();
    } catch {
      toast('Could not start a new scan. Your current pages are still here. Check the scanner window and try again.', 'warn');
    } finally { this.resetting = false; }
  },
  async stopHelper() {
    if (this.stopping || this.resetting) return;
    if (this.state.fetching.size) {
      toast('Please let the current photos finish arriving before stopping the scanner.', 'warn');
      return;
    }
    this.stopping = true;
    try {
      await helperFetch('/api/stop', { method: 'POST' });
      this.leave();
      rememberPair(null);
      // Keep received pages available for export after ending the phone session.
      for (const p of this.state.pages) if (p.source === 'phone' && p.blob) p.source = 'local';
      this.state.session = null;
      this.state.conn = 'off';
      this.state.helper = null;
      this.renderConnect();
    } catch {
      toast('If the scanner is still running, press Control-C in its Terminal window.', 'warn');
    } finally { this.stopping = false; }
  },
  pair(value, confirm = true) {
    const token = value.trim();
    if (!/^[0-9a-f]{32}$/.test(token)) {
      toast('Enter the 32-character code from the scanner window.', 'warn');
      return;
    }
    this.leave();
    if (scanPair !== token) this.state.generation++;
    rememberPair(token);
    this.pairing = confirm;
    this.startPolling();
  },
  pairOptions() {
    const code = h('input', { class: 'text full', type: 'password', autocomplete: 'off',
      placeholder: 'Pairing code', 'aria-label': 'Pairing code', maxlength: '32' });
    const connect = () => this.pair(code.value);
    code.addEventListener('keydown', e => { if (e.key === 'Enter') connect(); });
    const token = randomToken(16);
    const command = `python3 -I -B ~/Downloads/folio-scan-helper.py ${token}`;
    const copy = button('Copy', 'copy', async () => {
      const ok = await copyText(command);
      this.pair(token, false);
      toast(ok ? 'Paste the command into Terminal and press Return.' : 'Select the command and copy it into Terminal.', ok ? 'ok' : 'warn');
    }, 'btn small');
    return h('div', { class: 'scan-manual' },
      h('details', null, h('summary', null, 'Pair this tab'),
        h('p', null, 'Enter the private code from the scanner’s Terminal window.'),
        h('div', { class: 'scan-pair' }, code, button('Pair', null, connect, 'btn small'))),
      h('details', null, h('summary', null, 'Use Folio without the launcher'),
        h('p', null, 'Save the helper to Downloads. Use Copy below, then paste the command into Terminal and press Return.'),
        button('Save scan helper', 'download', () => {
          this.pair(token, false);
          download(helperSource(), 'folio-scan-helper.py');
        }, 'btn small'), h('div', { class: 'cmd' }, h('code', null, command), copy)));
  },
  renderConnect() {
    const el = this.connectEl;
    if (!el) return;
    const st = this.state;
    const labels = { off: 'Connect your phone', ready: 'Ready for your phone', phone: 'Phone connected' };
    const kids = [h('span', { class: `scan-pill ${st.conn === 'phone' ? 'on' : st.conn}` }, h('i'), labels[st.conn])];
    if (st.conn === 'off') {
      kids.push(
        h('ol', { class: 'scan-steps' },
          h('li', null, h('strong', null, 'Connect both devices'), h('span', null, 'Use the same trusted private Wi-Fi. Phone scanning needs Python 3.8 or later on your Mac.')),
          h('li', null, h('strong', null, 'Open Start Phone Scan.command'), h('span', null, 'Find it beside Folio.html in Finder. It opens a new Folio tab. Keep Terminal open while scanning.')),
          h('li', null, h('strong', null, 'Scan the QR code in the new tab'), h('span', null, 'Open the link with your phone camera. Photos appear as you take them.'))),
        this.pairOptions());
    } else {
      const url = st.helper.phoneUrl;
      const split = url.lastIndexOf('/') + 1;
      kids.push(h('div', { class: 'qr', html: qrSvg(url) }),
        h('p', { class: 'scan-lead' }, st.conn === 'phone' ? 'Take photos on your phone. Pages appear here as they arrive.' : 'Scan this code with your phone camera, then open the link.'),
        h('p', { class: 'scan-fine' }, 'Use trusted private Wi-Fi. Keep this link private. Tap Send to Mac when finished, then choose Create PDF here.'),
        h('p', { class: 'scan-url' }, url.slice(0, split), h('wbr'), url.slice(split)),
        button('Stop phone scanning', null, () => this.stopHelper(), 'btn quiet small'));
    }
    kids.push(h('div', { class: 'scan-tip' }, ico('image'), h('p', null, 'Add photos from this Mac anytime, even without Wi-Fi.')));
    el.replaceChildren(...kids);
  },
};
