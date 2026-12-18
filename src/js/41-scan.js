const SCAN_FILTERS = [['original', 'Original'], ['document', 'Clean'], ['gray', 'Grayscale'], ['bw', 'Black & white']];

defineTool({
  id: 'scan', group: 'topdf', order: 2, icon: 'scan',
  name: 'Scan to PDF', title: 'Scan to PDF',
  desc: 'Scan with your phone or add photos from this Mac. Straighten, clean up and save the pages as a PDF.',
  blurb: 'Scan paper with your phone. Pages straighten and clean up automatically.',
  accept: ['image'], multi: true,
  dz: 'Or drop photos of documents here to straighten and clean them up.',
  state: { pages: [], conn: 'off', helper: null, session: null, generation: 0, done: false, filter: 'document', size: 'fit', seen: new Set(), fetching: new Set() },
  loadPrefs(p, pick) { this.state.filter = pick(p.filter, SCAN_FILTERS.map((f) => f[0]), 'document'); this.state.size = pick(p.size, ['fit', 'letter', 'a4'], 'fit'); },
  savePrefs() { return { filter: this.state.filter, size: this.state.size }; },
  live() { return []; },
  dirty() { return this.state.pages.length > 0; },
  attach(src) { this.addPage({ blob: src.file, source: 'local' }); },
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
    if (!this.state.pages.includes(pg)) return;
    if (pg.thumb) URL.revokeObjectURL(pg.thumb);
    pg.thumb = URL.createObjectURL(blob);
  },
  ...PHONE_SCAN_METHODS,
  /* ----- Views ----- */
  view() {
    const st = this.state;
    this.startPolling();
    this.connectEl = h('aside', { class: 'scan-connect' });
    this.pagesEl = h('section', { class: 'scan-pages' });
    this.renderConnect();
    this.renderPages();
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
    const pages = st.pages.filter(p => !p.busy);
    for (const p of pages) { p.busy = true; }
    this.renderPages();
    for (const p of pages) {
      if (!st.pages.includes(p)) continue;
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
  renderPages() {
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
    if (p.source === 'phone') {
      // Tell the helper too, so it doesn't send the page again.
      st.seen.add(p.id);
      if (scanPair) helperFetch(`/api/delete?id=${encodeURIComponent(p.id)}`, { method: 'POST' })
        .catch(() => toast('Page removed here. Check your phone to remove its copy.', 'warn'));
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
    // Export the exact pages shown at the click, even if another photo arrives mid-save.
    const pages = st.pages.slice();
    if (!pages.length || pages.some(p => p.busy)) return;
    const opts = { size: st.size, orient: 'auto', margin: 'none' };
    await runJob('Creating PDF', async (b) => {
      const out = await newDoc();
      let k = 0;
      for (const p of pages) {
        await b.update(k, pages.length, `Cleaning up page ${k + 1} of ${st.pages.length}`);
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
