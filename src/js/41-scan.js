/* ---------- Scan to PDF: phone camera over Wi-Fi, through the helper on this Mac ---------- */
const SCAN_ORIGIN = 'http://127.0.0.1:47321';
const PAIR_KEY = 'pdf-toolkit/scan-pair';
let memoryPair = null;
function pairToken() {
  try {
    let t = localStorage.getItem(PAIR_KEY);
    if (!/^[0-9a-f]{32}$/.test(t || '')) { t = randomToken(16); localStorage.setItem(PAIR_KEY, t); }
    return t;
  } catch {
    return memoryPair || (memoryPair = randomToken(16));
  }
}
const helperCommand = () => `python3 ~/Downloads/pdf-toolkit-scan-helper.py ${pairToken()}`;
function helperSource() {
  const el = $('#scan-helper-src');
  return new TextDecoder().decode(base64ToBytes(el.textContent.trim()));
}
async function helperFetch(path, opts = {}, timeout = 1500) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(`${SCAN_ORIGIN}${path}${sep}t=${pairToken()}`, { ...opts, cache: 'no-store', signal: ctl.signal });
    if (!res.ok) throw new Error(`helper ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}
function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}
const SCAN_FILTERS = [['original', 'Original'], ['document', 'Clean'], ['gray', 'Grayscale'], ['bw', 'Black & white']];

defineTool({
  id: 'scan', group: 'topdf', order: 2, icon: 'scan',
  name: 'Scan to PDF', title: 'Scan to PDF',
  desc: 'Use your phone’s camera to scan paper documents. Photos travel over your own Wi‑Fi straight to this Mac.',
  blurb: 'Scan paper with your phone. Pages straighten and clean up automatically.',
  accept: ['image'], multi: true,
  dz: 'Or drop photos of documents here to straighten and clean them up.',
  state: { pages: [], conn: 'off', helper: null, session: null, done: false, filter: 'document', size: 'fit', seen: new Set(), fetching: new Set() },
  loadPrefs(p, pick) { this.state.filter = pick(p.filter, SCAN_FILTERS.map((f) => f[0]), 'document'); this.state.size = pick(p.size, ['fit', 'letter', 'a4'], 'fit'); },
  savePrefs() { return { filter: this.state.filter, size: this.state.size }; },
  live() { return []; },
  dirty() { return this.state.pages.length > 0; },
  attach(src) { this.addPage({ blob: src.file, source: 'local' }); },
  leave() { clearInterval(this.timer); this.timer = null; },
  async addPage({ blob, id, source, slot }) {
    const st = this.state;
    // Phone pages get their place when they are announced, so they stay in the order they were taken.
    const pg = slot || { key: uid(), id: id || null, source, blob: null, quad: null, rot: 0, filter: null, thumb: null, busy: true };
    pg.blob = blob;
    if (!slot) st.pages.push(pg);
    if (!st.pages.includes(pg)) return;
    this.renderPages();
    try {
      const el = await blobToImage(blob);
      pg.w = el.naturalWidth; pg.h = el.naturalHeight;
      pg.quad = detectQuad(el);
      await this.refreshThumb(pg);
    } catch (e) {
      console.warn(e);
      st.pages = st.pages.filter((p) => p !== pg);
      toast('One photo couldn’t be read, so it was skipped.', 'warn');
    }
    pg.busy = false;
    this.renderPages();
  },
  async refreshThumb(pg) {
    const c = await processScan(pg, pg.filter || this.state.filter, 700);
    const blob = await canvasToBlob(c, 'image/jpeg', 0.85);
    freeCanvas(c);
    if (pg.thumb) URL.revokeObjectURL(pg.thumb);
    pg.thumb = URL.createObjectURL(blob);
  },
  /* ----- Talking to the helper ----- */
  startPolling() {
    if (this.timer) return;
    this.poll();
    this.timer = setInterval(() => this.poll(), 1500);
  },
  async poll() {
    if (this.polling) return;
    this.polling = true;
    const st = this.state;
    let info = null;
    try {
      info = await (await helperFetch('/api/state')).json();
    } catch { info = null; }
    this.polling = false;
    const prevConn = st.conn;
    if (!info || !info.ok) {
      st.conn = 'off';
      st.helper = null;
    } else {
      st.helper = info;
      st.conn = info.phoneSeen != null && info.phoneSeen < 8 ? 'phone' : 'ready';
      if (st.session !== null && info.session !== st.session) {
        st.seen.clear();
        st.done = false;
      }
      st.session = info.session;
      const ids = new Set(info.pages.map((p) => p.id));
      // Pages deleted on the phone disappear here too.
      const before = st.pages.length;
      st.pages = st.pages.filter((p) => p.source !== 'phone' || ids.has(p.id));
      if (st.pages.length !== before) this.renderPages();
      let added = false;
      for (const p of info.pages) {
        if (st.seen.has(p.id) || st.fetching.has(p.id)) continue;
        st.fetching.add(p.id);
        const slot = { key: uid(), id: p.id, source: 'phone', blob: null, quad: null, rot: 0, filter: null, thumb: null, busy: true };
        st.pages.push(slot);
        added = true;
        helperFetch(`/api/page?id=${encodeURIComponent(p.id)}`, {}, 20000)
          .then((r) => r.blob())
          .then((blob) => { st.seen.add(p.id); return this.addPage({ blob, slot }); })
          .catch((e) => {
            console.warn('page fetch failed', e);
            st.pages = st.pages.filter((x) => x !== slot);
            this.renderPages();
          })
          .finally(() => st.fetching.delete(p.id));
      }
      if (added) this.renderPages();
      if (info.done && !st.done && info.pages.length) {
        st.done = true;
        toast(`Your phone sent ${plural(info.pages.length, 'page')}. Check them, then create the PDF.`, 'ok', 7000);
      }
      if (!info.done) st.done = false;
    }
    if (prevConn !== st.conn) this.renderConnect();
  },
  async newScan() {
    const st = this.state;
    if (st.conn !== 'off') { try { await helperFetch('/api/reset', { method: 'POST' }); } catch { /* ignore */ } }
    for (const p of st.pages) if (p.thumb) URL.revokeObjectURL(p.thumb);
    st.pages = [];
    st.seen.clear();
    st.done = false;
    render();
  },
  async stopHelper() {
    try { await helperFetch('/api/stop', { method: 'POST' }); } catch { /* already gone */ }
    this.state.conn = 'off';
    this.renderConnect();
  },
  /* ----- Views ----- */
  view() {
    const st = this.state;
    this.startPolling();
    this.connectEl = h('aside', { class: 'scan-connect' });
    this.pagesEl = h('section', { class: 'scan-pages' });
    this.renderConnect();
    this.renderPages(true);
    this.sumEl = summary('');
    this.goBtn = primary('Create PDF', () => this.run());
    this.updateBar();
    return {
      actions: [button('New scan', 'plus', () => this.newScan()), button('Add photos', 'image', openPicker, 'btn quiet')],
      content: h('div', { class: 'scan-layout' }, this.connectEl, this.pagesEl),
      bar: bar([
        field('Look', seg(SCAN_FILTERS, st.filter, (v) => { st.filter = v; savePrefs(); this.refreshAll(); }, 'Scan look')),
        field('Page size', seg([['fit', 'Fit photo'], ['letter', 'Letter'], ['a4', 'A4']], st.size, (v) => { st.size = v; savePrefs(); render(); }, 'Page size')),
      ], [this.sumEl, this.goBtn]),
    };
  },
  async refreshAll() {
    const st = this.state;
    render();
    for (const p of st.pages) { p.busy = true; }
    this.renderPages();
    for (const p of st.pages) {
      await this.refreshThumb(p);
      p.busy = false;
      this.renderPages();
    }
  },
  updateBar() {
    if (!this.sumEl) return;
    const n = this.state.pages.length;
    this.sumEl.textContent = n ? plural(n, 'page') : 'No pages yet';
    this.goBtn.disabled = !n || this.state.pages.some((p) => p.busy);
  },
  renderConnect() {
    const el = this.connectEl;
    if (!el || !el.isConnected && S.tool !== 'scan') return;
    const st = this.state;
    const pill = {
      off: h('span', { class: 'scan-pill off' }, h('i'), 'Disconnected 📴'),
      ready: h('span', { class: 'scan-pill ready' }, h('i'), 'Ready: waiting for your phone'),
      phone: h('span', { class: 'scan-pill on' }, h('i'), 'Phone connected 📱'),
    }[st.conn];
    const kids = [h('div', { class: 'scan-head' }, pill)];
    if (st.conn === 'off') {
      const cmd = helperCommand();
      const copyBtn = button('Copy', 'copy', async () => {
        const ok = await copyText(cmd);
        toast(ok ? 'Copied. Paste it into Terminal and press Return.' : "Couldn't copy. Select the command and copy it yourself.", ok ? 'ok' : 'warn');
      }, 'btn small');
      kids.push(
        h('ol', { class: 'scan-steps' },
          h('li', null, h('strong', null, 'Save the scan helper'), h('span', null, 'A small program that lets your phone reach this Mac over Wi‑Fi. You only need to save it once.'),
            button('Save scan helper', 'download', () => download(helperSource(), 'pdf-toolkit-scan-helper.py'), 'btn small')),
          h('li', null, h('strong', null, 'Start it in Terminal'), h('span', null, 'Open Terminal (press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'Space'), ' and type Terminal), paste this, and press Return:'),
            h('div', { class: 'cmd' }, h('code', null, cmd), copyBtn)),
          h('li', { class: 'muted' }, h('strong', null, 'Scan the QR code'), h('span', null, 'It appears here as soon as the helper is running.'))),
        h('p', { class: 'scan-fine' }, 'First time only: your Mac may offer to install developer tools (Python comes with them), and may ask whether Terminal can find devices on your network or Python can accept incoming connections. Allow these. Keep the Terminal window open while you scan.'));
    } else {
      const url = st.helper ? st.helper.phoneUrl : '';
      kids.push(
        h('div', { class: 'qr', html: qrSvg(url) }),
        h('p', { class: 'scan-lead' }, st.conn === 'phone' ? 'Take photos on your phone, then tap Save. Pages appear here as they arrive.' : 'Point your phone’s camera at the code and tap the link that appears.'),
        h('p', { class: 'scan-fine' }, 'Your phone and this Mac must be on the same Wi‑Fi. Keep this tab open.'),
        h('p', { class: 'scan-url' }, url),
        button('Stop the helper', null, () => this.stopHelper(), 'btn quiet small'));
    }
    kids.push(h('div', { class: 'scan-tip' }, ico('phone'), h('p', null, h('strong', null, 'iPhone shortcut: '), 'right-click the desktop › Import from iPhone › Scan Documents. It makes a PDF right on your Mac, no helper needed.')));
    el.replaceChildren(...kids);
  },
  renderPages(initial) {
    const el = this.pagesEl;
    if (!el) return;
    const st = this.state;
    this.updateBar();
    if (!st.pages.length) {
      el.replaceChildren(h('div', { class: 'scan-empty', onclick: (e) => { if (!e.target.closest('button')) openPicker(); } },
        h('div', { class: 'scan-empty-art', html: ICON.scan }),
        h('h2', null, 'Scanned pages show up here'),
        h('p', null, 'Each page is straightened and cleaned up automatically. You can also drop photos of documents here.')));
      return;
    }
    const grid = h('div', { class: 'grid scan-grid' }, st.pages.map((p, i) => {
      const img = p.thumb ? h('img', { class: 'sheet-img', src: p.thumb, alt: '', draggable: 'false' }) : null;
      const sheetEl = h('div', { class: 'sheet' + (p.thumb ? ' loaded' : '') }, img);
      return h('div', { class: 'tile' + (p.busy ? ' busy' : ''), 'data-key': p.key, tabindex: '0', ondblclick: () => this.adjust(p) },
        h('div', { class: 'slot' }, sheetEl, p.busy ? h('div', { class: 'tile-spinner' }) : null, h('div', { class: 'tile-actions' },
          tileBtn('crop', 'Adjust corners', () => this.adjust(p)),
          tileBtn('rotr', 'Turn', async () => { p.rot = norm(p.rot + 90); p.busy = true; this.renderPages(); await this.refreshThumb(p); p.busy = false; this.renderPages(); }),
          tileBtn('trash', 'Remove page', () => this.removePage(p), 'danger'))),
        h('div', { class: 'tile-label' }, `${i + 1}`));
    }));
    makeSortable(grid, st.pages);
    el.replaceChildren(grid, h('p', { class: 'hint scan-grid-hint' }, 'Drag to reorder. Double-click a page to fix its corners.'));
  },
  removePage(p) {
    const st = this.state;
    st.pages = st.pages.filter((x) => x !== p);
    if (p.thumb) URL.revokeObjectURL(p.thumb);
    if (p.source === 'phone' && st.conn !== 'off') {
      // Tell the helper too, so it doesn't send the page again.
      st.seen.add(p.id);
    }
    this.renderPages();
  },
  adjust(p) {
    if (p.busy) return;
    const st = this.state;
    let quad = p.quad ? p.quad.map((q) => q.slice()) : null;
    let rot = p.rot, filter = p.filter;
    const img = h('img', { class: 'adj-img', alt: 'Original photo', draggable: 'false', src: URL.createObjectURL(p.blob) });
    const overlay = svgEl('svg', { class: 'adj-svg', viewBox: '0 0 1000 1000', preserveAspectRatio: 'none' });
    const wrap = h('div', { class: 'adj-wrap' }, img, overlay);
    const paint = () => {
      const q = quad || [[0, 0], [1, 0], [1, 1], [0, 1]];
      overlay.replaceChildren(
        svgEl('path', { d: `M0 0H1000V1000H0Z M${q.map(([x, y]) => `${x * 1000} ${y * 1000}`).join(' L')}Z`, class: 'adj-shade', 'fill-rule': 'evenodd' }),
        svgEl('polygon', { points: q.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' '), class: 'adj-poly' }));
      wrap.querySelectorAll('.adj-handle').forEach((hd) => hd.remove());
      q.forEach(([x, y], i) => {
        const hd = h('div', { class: 'adj-handle', 'data-i': i, title: 'Drag to the corner of the page' });
        Object.assign(hd.style, { left: `${x * 100}%`, top: `${y * 100}%` });
        wrap.append(hd);
      });
    };
    let dragI = -1;
    wrap.addEventListener('pointerdown', (e) => {
      const hd = e.target.closest('.adj-handle');
      if (!hd) return;
      e.preventDefault();
      if (!quad) quad = [[0, 0], [1, 0], [1, 1], [0, 1]];
      dragI = Number(hd.dataset.i);
      wrap.setPointerCapture(e.pointerId);
    });
    wrap.addEventListener('pointermove', (e) => {
      if (dragI < 0) return;
      const r = img.getBoundingClientRect();
      quad[dragI] = [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
      paint();
    });
    const end = () => { dragI = -1; };
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', end);
    img.addEventListener('load', paint);
    const filterSeg = h('div');
    const renderFilter = () => filterSeg.replaceChildren(seg([[null, 'Same as others'], ...SCAN_FILTERS], filter, (v) => { filter = v; renderFilter(); }, 'Look for this page'));
    renderFilter();
    const body = h('div', { class: 'adj-body' },
      h('p', null, 'Drag the corners onto the corners of the page. The page will be straightened to fit.'),
      wrap,
      h('div', { class: 'adj-tools' },
        button('Find edges', 'wand', async () => { const el = await blobToImage(p.blob); quad = detectQuad(el); if (!quad) toast("Couldn't find the page edges. Drag the corners instead.", 'warn'); paint(); }, 'btn small'),
        button('Whole photo', 'expand', () => { quad = null; paint(); }, 'btn small'),
        button('Turn', 'rotr', () => { rot = norm(rot + 90); toast(`The page will be turned ${rot}°.`, 'info', 2500); }, 'btn small')),
      h('div', { class: 'adj-filter' }, filterSeg));
    openModal({
      title: 'Adjust page', wide: true, body,
      actions: [{ label: 'Cancel', value: null }, { label: 'Done', primary: true, value: 'ok' }],
      onClose: async (v) => {
        URL.revokeObjectURL(img.src);
        if (v !== 'ok') return;
        Object.assign(p, { quad, rot, filter, busy: true });
        this.renderPages();
        await this.refreshThumb(p);
        p.busy = false;
        this.renderPages();
      },
    });
  },
  async run() {
    const st = this.state;
    const opts = { size: st.size, orient: 'auto', margin: 'none' };
    await runJob('Creating PDF', async (b) => {
      const out = await newDoc();
      let k = 0;
      for (const p of st.pages) {
        await b.update(k, st.pages.length, `Cleaning up page ${k + 1} of ${st.pages.length}`);
        const c = await processScan(p, p.filter || st.filter, 2400);
        const jpg = await out.embedJpg(await blobBytes(await canvasToBlob(c, 'image/jpeg', 0.85)));
        const aspect = Math.max(c.width, c.height) / Math.min(c.width, c.height);
        const longSide = Math.max(c.width, c.height);
        freeCanvas(c);
        let pageOpts = { ...opts };
        if (st.size === 'fit') {
          // Paper-shaped scans become real Letter or A4 pages. Anything else (receipts, cards) keeps its shape.
          if (Math.abs(aspect - 11 / 8.5) < 0.05) pageOpts = { size: 'letter', orient: 'auto', margin: 'none' };
          else if (Math.abs(aspect - 297 / 210) < 0.05) pageOpts = { size: 'a4', orient: 'auto', margin: 'none' };
          else pageOpts.fitScale = 72 / Math.max(150, longSide / 11);
        }
        placeImagePage(out, jpg, 1, 0, pageOpts);
        k++;
      }
      const d = new Date();
      download(await saveDoc(out, b), `Scan ${todayISO()} ${pad(d.getHours(), 2)}.${pad(d.getMinutes(), 2)}.pdf`);
    });
  },
});
