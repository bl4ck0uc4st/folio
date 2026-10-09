/* ---------- Crop PDF ---------- */
const FULL = { x0: 0, y0: 0, x1: 1, y1: 1 };
const isFull = (r) => !r || (r.x0 <= 0.0005 && r.y0 <= 0.0005 && r.x1 >= 0.9995 && r.y1 >= 0.9995);
function applyCrop(page, rect) {
  if (isFull(rect)) return;
  const { m, width, height } = viewMatrix(page);
  const pts = [[rect.x0 * width, rect.y0 * height], [rect.x1 * width, rect.y0 * height], [rect.x0 * width, rect.y1 * height], [rect.x1 * width, rect.y1 * height]].map(([x, y]) => applyM(m, x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, hgt = Math.max(...ys) - y;
  page.setCropBox(x, y, w, hgt);
  page.setMediaBox(x, y, w, hgt);
  for (const box of ['TrimBox', 'BleedBox', 'ArtBox']) if (page.node.get(N(box))) page.node.set(N(box), page.doc.context.obj([x, y, x + w, y + hgt]));
}
/* Finds the area of a page that has ink on it, as fractions of the page. */
async function contentBounds(src, index) {
  const { canvas } = await renderPdfPage(src, index, { maxSide: 600 });
  const w = canvas.width, hgt = canvas.height;
  const d = canvas.getContext('2d').getImageData(0, 0, w, hgt).data;
  let x0 = w, y0 = hgt, x1 = -1, y1 = -1;
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i] < 238 || d[i + 1] < 238 || d[i + 2] < 238) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  freeCanvas(canvas);
  if (x1 < 0) return null;
  const padX = 0.02, padY = 0.02 * (w / hgt);
  return { x0: clamp(x0 / w - padX, 0, 1), y0: clamp(y0 / hgt - padY, 0, 1), x1: clamp((x1 + 1) / w + padX, 0, 1), y1: clamp((y1 + 1) / hgt + padY, 0, 1) };
}
const fmtLen = (pt) => `${(pt / 72).toFixed(pt / 72 >= 10 ? 1 : 2).replace(/\.?0+$/, '')} in`;

defineTool({
  id: 'crop', group: 'organize', order: 5, icon: 'crop',
  name: 'Crop PDF', title: 'Crop PDF',
  desc: 'Trim the edges of pages. Drag the frame, or let the toolkit find the white margins.',
  blurb: 'Trim margins or cut pages down to the part you need.',
  accept: ['pdf'], multi: false, dz: 'Choose one PDF. You can crop every page the same way, or each page on its own.',
  state: { srcId: null, page: 0, mode: 'all', all: { ...FULL }, per: {} },
  attach(src) { Object.assign(this.state, { srcId: src.id, page: 0, all: { ...FULL }, per: {} }); },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  rect(i) { const st = this.state; return st.mode === 'all' ? st.all : (st.per[i] || FULL); },
  setRect(i, r) { const st = this.state; if (st.mode === 'all') st.all = r; else st.per[i] = r; },
  view() {
    const st = this.state;
    const src = st.srcId && sources.get(st.srcId);
    if (!src) return { content: dropZone(this) };
    st.page = clamp(st.page, 0, src.pages - 1);
    const i = st.page;
    const img = h('img', { class: 'crop-img', alt: `Page ${i + 1}`, draggable: 'false' });
    getThumb(src, i, 1400).then((url) => { img.src = url; }).catch(() => {});
    const shades = ['t', 'b', 'l', 'r'].map((k) => h('div', { class: `crop-shade s-${k}`, 'data-h': 'new' }));
    const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((k) => h('div', { class: `crop-handle h-${k}`, 'data-h': k }));
    const frame = h('div', { class: 'crop-frame', 'data-h': 'move' }, handles);
    const overlay = h('div', { class: 'crop-overlay' }, shades, frame);
    const wrap = h('div', { class: 'crop-wrap' }, img, overlay);
    const readout = h('p', { class: 'crop-readout' });
    let dims = null;
    pageSize(src, i).then((d) => { dims = { w: d.w, h: d.h }; paint(this.rect(i)); }).catch(() => {});
    const paint = (r) => {
      const pct = (v) => `${(v * 100).toFixed(3)}%`;
      Object.assign(frame.style, { left: pct(r.x0), top: pct(r.y0), width: pct(r.x1 - r.x0), height: pct(r.y1 - r.y0) });
      Object.assign(shades[0].style, { left: '0', top: '0', right: '0', height: pct(r.y0) });
      Object.assign(shades[1].style, { left: '0', bottom: '0', right: '0', height: pct(1 - r.y1) });
      Object.assign(shades[2].style, { left: '0', top: pct(r.y0), width: pct(r.x0), height: pct(r.y1 - r.y0) });
      Object.assign(shades[3].style, { right: '0', top: pct(r.y0), width: pct(1 - r.x1), height: pct(r.y1 - r.y0) });
      if (dims) {
        readout.textContent = isFull(r)
          ? `Page is ${fmtLen(dims.w)} × ${fmtLen(dims.h)}. Drag the frame's edges to crop.`
          : `Cropped to ${fmtLen((r.x1 - r.x0) * dims.w)} × ${fmtLen((r.y1 - r.y0) * dims.h)} (page is ${fmtLen(dims.w)} × ${fmtLen(dims.h)}).`;
      }
    };
    paint(this.rect(i));
    let drag = null;
    overlay.addEventListener('pointerdown', (e) => {
      const kind = e.target.dataset.h;
      if (!kind) return;
      e.preventDefault();
      const box = overlay.getBoundingClientRect();
      const fx = (e.clientX - box.left) / box.width, fy = (e.clientY - box.top) / box.height;
      drag = { kind, box, fx, fy, r0: { ...this.rect(i) } };
      if (kind === 'new') drag.r0 = { x0: fx, y0: fy, x1: fx, y1: fy };
      overlay.setPointerCapture(e.pointerId);
    });
    overlay.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const fx = clamp((e.clientX - drag.box.left) / drag.box.width, 0, 1), fy = clamp((e.clientY - drag.box.top) / drag.box.height, 0, 1);
      const dx = fx - drag.fx, dy = fy - drag.fy, r = { ...drag.r0 }, min = 0.03;
      const k = drag.kind;
      if (k === 'move') {
        const w = r.x1 - r.x0, hh = r.y1 - r.y0;
        r.x0 = clamp(r.x0 + dx, 0, 1 - w); r.y0 = clamp(r.y0 + dy, 0, 1 - hh);
        r.x1 = r.x0 + w; r.y1 = r.y0 + hh;
      } else if (k === 'new') {
        r.x0 = Math.min(drag.fx, fx); r.x1 = Math.max(drag.fx, fx); r.y0 = Math.min(drag.fy, fy); r.y1 = Math.max(drag.fy, fy);
      } else {
        if (k.includes('w')) r.x0 = clamp(r.x0 + dx, 0, r.x1 - min);
        if (k.includes('e')) r.x1 = clamp(r.x1 + dx, r.x0 + min, 1);
        if (k.includes('n')) r.y0 = clamp(r.y0 + dy, 0, r.y1 - min);
        if (k.includes('s')) r.y1 = clamp(r.y1 + dy, r.y0 + min, 1);
      }
      drag.cur = r;
      paint(r);
    });
    const end = () => {
      if (!drag) return;
      let r = drag.cur;
      if (r && (r.x1 - r.x0 < 0.02 || r.y1 - r.y0 < 0.02)) r = drag.kind === 'new' ? null : drag.r0;
      if (r) this.setRect(i, r);
      drag = null;
      paint(this.rect(i));
      updateStrip();
    };
    overlay.addEventListener('pointerup', end);
    overlay.addEventListener('pointercancel', end);

    const strip = h('div', { class: 'page-strip' });
    const stripTiles = [];
    for (let k = 0; k < src.pages; k++) {
      const t = h('button', { type: 'button', class: 'strip-page' + (k === i ? ' on' : ''), title: `Page ${k + 1}`, onclick: () => { st.page = k; render(); } },
        h('div', { class: 'slot' }, sheet(src, k, { maxSide: 200 })), h('span', null, `${k + 1}`));
      stripTiles.push(t);
      strip.append(t);
    }
    const updateStrip = () => stripTiles.forEach((t, k) => t.classList.toggle('cropped', !isFull(this.rect(k))));
    updateStrip();
    const auto = async () => {
      await runJob('Finding margins', async (b) => {
        if (st.mode === 'all') {
          const n = Math.min(src.pages, 12);
          let u = null;
          for (let k = 0; k < n; k++) {
            const r = await contentBounds(src, k);
            await b.update(k + 1, n, `Checking page ${k + 1} of ${n}`);
            if (!r) continue;
            u = u ? { x0: Math.min(u.x0, r.x0), y0: Math.min(u.y0, r.y0), x1: Math.max(u.x1, r.x1), y1: Math.max(u.y1, r.y1) } : r;
          }
          if (u) st.all = u; else toast('These pages look blank, so there is nothing to crop to.', 'warn');
        } else {
          const r = await contentBounds(src, i);
          if (r) st.per[i] = r; else toast('This page looks blank, so there is nothing to crop to.', 'warn');
        }
      });
    };
    const anyCrop = st.mode === 'all' ? !isFull(st.all) : Object.values(st.per).some((r) => !isFull(r));
    return {
      actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; })],
      content: h('div', { class: 'crop-stage' }, h('div', { class: 'crop-center' }, wrap, readout), src.pages > 1 ? strip : null),
      bar: bar([
        src.pages > 1 ? field('Apply to', seg([['all', 'All pages'], ['page', 'Each page separately']], st.mode, (v) => { st.mode = v; if (v === 'page' && !isFull(st.all)) { for (let k = 0; k < src.pages; k++) if (!st.per[k]) st.per[k] = { ...st.all }; } render(); }, 'Apply crop to')) : null,
        button('Find margins', 'wand', auto, 'btn', 'Crop to the content, leaving a small border'),
        button('Reset', null, () => { if (st.mode === 'all') st.all = { ...FULL }; else delete st.per[i]; render(); }, 'btn quiet'),
      ], [primary('Crop PDF', () => this.run(src), !anyCrop, anyCrop ? null : 'Drag the frame to choose what to keep')]),
    };
  },
  async run(src) {
    await runJob('Cropping', async (b) => {
      const doc = await buildDoc(allRefs(src), null, b);
      doc.getPages().forEach((p, k) => applyCrop(p, this.rect(k)));
      download(await saveDoc(doc, b), `${baseName(src.name)} (cropped).pdf`);
    });
  },
});
