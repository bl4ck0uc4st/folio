/* ---------- Page editor: shared by Edit PDF and Sign PDF ----------
   Objects live in "view space": points, origin at the top left of each page as it is shown. */
const ED_INK = ['#1D2126', '#C2342F', '#2443A6', '#1F7A52', '#D97706', '#7A3FB0', '#FFFFFF'];
const ED_HL = ['#FFE14D', '#8BF0A6', '#8ED8FF', '#FFA3D1'];
const ED_FONTS = [['helvetica', 'Sans'], ['times', 'Serif'], ['courier', 'Mono'], ['carlito', 'Carlito', 'Calibri compatible'], ['caladea', 'Caladea', 'Cambria compatible']];
const ED_WIDTHS = [[1.5, 'Thin'], [3, 'Medium'], [6, 'Thick']];
const LINE_H = 1.2;
const baselineCache = new Map();
/* Where the baseline sits in a line of text, as a fraction of the font size, measured in this browser. */
function baselineRatio(family, bold, italic) {
  const key = family + (bold ? 'b' : '') + (italic ? 'i' : '');
  if (baselineCache.has(key)) return baselineCache.get(key);
  const mark = h('span', { style: { display: 'inline-block', width: '1px', height: '0', verticalAlign: 'baseline' } });
  const probe = h('div', { style: { position: 'absolute', visibility: 'hidden', left: '-9999px', top: '0', font: `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}100px/${LINE_H} ${CSS_FAMILY[family] || family}`, whiteSpace: 'pre' } }, 'Hg', mark);
  document.body.append(probe);
  const r = (mark.getBoundingClientRect().top - probe.getBoundingClientRect().top) / 100;
  probe.remove();
  const v = r > 0.5 && r < 1.2 ? r : 0.95;
  baselineCache.set(key, v);
  return v;
}
const edFont = (o, scale) => `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${o.size * scale}px/${LINE_H} ${CSS_FAMILY[o.font] || CSS_FAMILY.helvetica}`;
const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, String(v));
  return el;
}
function inkPath(points, k = 1) {
  if (!points.length) return '';
  const P = points.map(([x, y]) => [x * k, y * k]);
  if (P.length === 1) return `M${P[0][0]} ${P[0][1]}l0.01 0`;
  let d = `M${P[0][0].toFixed(2)} ${P[0][1].toFixed(2)}`;
  for (let i = 1; i < P.length - 1; i++) {
    const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2;
    d += ` Q${P[i][0].toFixed(2)} ${P[i][1].toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const L = P[P.length - 1];
  return d + ` L${L[0].toFixed(2)} ${L[1].toFixed(2)}`;
}
const MARK_PATHS = {
  tick: [[0.12, 0.55], [0.4, 0.82], [0.9, 0.18]],
  cross: [[0.15, 0.15], [0.85, 0.85], null, [0.85, 0.15], [0.15, 0.85]],
};
function markPathD(glyph, w, hgt) {
  let d = '', pen = false;
  for (const p of MARK_PATHS[glyph]) {
    if (!p) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${(p[0] * w).toFixed(2)} ${(p[1] * hgt).toFixed(2)} `;
    pen = true;
  }
  return d;
}

/* Groups the words on a page into editable phrases. */
function textSegments(items) {
  const its = items.filter((it) => Math.abs(it.angle) < 0.05 && it.str.length).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of its) {
    let line = lines.find((l) => Math.abs(l.y - it.y) < Math.max(1.5, 0.3 * Math.min(l.size, it.size)));
    if (!line) { line = { y: it.y, size: it.size, items: [] }; lines.push(line); }
    line.items.push(it);
  }
  const segs = [];
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let cur = null;
    for (const it of line.items) {
      const gap = cur ? it.x - (cur.x + cur.w) : 0;
      if (cur && gap < 0.9 * Math.max(cur.size, it.size) && Math.abs(it.size - cur.size) < 0.25 * cur.size && gap > -0.5 * it.size) {
        if (gap > 0.12 * it.size && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
        cur.text += it.str;
        cur.w = Math.max(cur.w, it.x + it.w - cur.x);
        cur.asc = Math.max(cur.asc, it.ascent);
        cur.desc = Math.max(cur.desc, it.descent);
        if (it.font.bold) cur.font.bold = true;
      } else {
        if (cur) segs.push(cur);
        cur = { x: it.x, y: it.y, w: it.w, size: it.size, text: it.str, asc: it.ascent, desc: it.descent, font: { ...it.font } };
      }
    }
    if (cur) segs.push(cur);
  }
  return segs.map((s) => ({ ...s, text: s.text.replace(/\s+/g, ' ').trim() })).filter((s) => s.text);
}

/* Sampling colors from a rendered page: background around a box, and the ink inside it. */
function sampleColors(canvas, scale, box) {
  const ctx = canvas.getContext('2d');
  const x0 = Math.max(0, Math.floor(box.x * scale) - 3), y0 = Math.max(0, Math.floor(box.y * scale) - 3);
  const x1 = Math.min(canvas.width, Math.ceil((box.x + box.w) * scale) + 3), y1 = Math.min(canvas.height, Math.ceil((box.y + box.h) * scale) + 3);
  if (x1 - x0 < 3 || y1 - y0 < 3) return { bg: [1, 1, 1], ink: [0, 0, 0] };
  const d = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data, w = x1 - x0, hgt = y1 - y0;
  const border = [];
  for (let x = 0; x < w; x++) { border.push(x, x + (hgt - 1) * w); }
  for (let y = 0; y < hgt; y++) { border.push(y * w, y * w + w - 1); }
  const comps = [[], [], []];
  for (const p of border) for (let c = 0; c < 3; c++) comps[c].push(d[p * 4 + c]);
  const med = comps.map((a) => a.sort((m, n) => m - n)[a.length >> 1]);
  const scored = [];
  for (let i = 0; i < w * hgt; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    scored.push([Math.abs(r - med[0]) + Math.abs(g - med[1]) + Math.abs(b - med[2]), r, g, b]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const top = scored.slice(0, Math.max(1, Math.floor(scored.length * 0.06)));
  let ink = [0, 1, 2].map((c) => top.reduce((s, p) => s + p[c + 1], 0) / top.length / 255);
  if (top[0][0] < 60) ink = [0, 0, 0];
  if (Math.max(...ink) < 0.22 && Math.max(...ink) - Math.min(...ink) < 0.08) ink = [0, 0, 0];
  return { bg: med.map((v) => v / 255), ink };
}

function emptyEditorState() {
  return { srcId: null, pages: [], objs: [], history: [], future: [], sel: null, mode: 'select', grouping: 'style', zoom: null, dirty: false, loading: false };
}
const edImages = new Map(); // id -> { bytes, type, w, h, url }
async function imageEntryFromBlob(blob, { maxSide = 2400, keepAlpha } = {}) {
  const el = await blobToImage(blob);
  const k = Math.min(1, maxSide / Math.max(el.naturalWidth, el.naturalHeight));
  const c = canvasFor(el.naturalWidth * k, el.naturalHeight * k);
  const ctx = c.getContext('2d');
  const alpha = keepAlpha != null ? keepAlpha : /png|gif|webp/.test(blob.type || '');
  if (!alpha) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(el, 0, 0, c.width, c.height);
  return imageEntryFromCanvas(c, alpha);
}
async function imageEntryFromCanvas(c, alpha) {
  const type = alpha ? 'image/png' : 'image/jpeg';
  const blob = await canvasToBlob(c, type, 0.9);
  const id = uid('img');
  const entry = { id, bytes: await blobBytes(blob), type, w: c.width, h: c.height, url: URL.createObjectURL(blob) };
  freeCanvas(c);
  edImages.set(id, entry);
  return entry;
}

/* The editor engine. One instance per tool (Edit PDF, Sign PDF). */
class PageEditor {
  constructor(tool, opts) {
    this.tool = tool;
    this.opts = opts;
    this.st = tool.state;
    this.props = { color: '#1D2126', size: 12, font: 'helvetica', bold: false, italic: false, width: 3, hl: ED_HL[0], fill: false, dateFmt: 'iso' };
    this.samples = new Map();
    this.segCache = new Map();
    this.pageEls = [];
    this.editing = null;
    this.drag = null;
    window.addEventListener('resize', () => { if (S.tool === tool.id && this.st.srcId && !this.st.zoom) { clearTimeout(this._rz); this._rz = setTimeout(() => this.layout(), 120); } });
  }
  get src() { return this.st.srcId && sources.get(this.st.srcId); }
  async load(src) {
    Object.assign(this.st, emptyEditorState(), { srcId: src.id, loading: true, mode: this.opts.defaultMode || 'select' });
    this.samples.clear();
    this.segCache.clear();
    this.resetPreviews();
    const pd = await getPdfjs(src);
    const pages = [];
    for (let i = 0; i < pd.numPages; i++) {
      const page = await pd.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 });
      pages.push({ w: vp.width, h: vp.height });
    }
    if (this.st.srcId !== src.id) return;
    this.st.pages = pages;
    this.st.loading = false;
    if (S.tool === this.tool.id) render();
  }
  clear() { Object.assign(this.st, emptyEditorState()); this.samples.clear(); this.segCache.clear(); this.resetPreviews(); }
  resetPreviews() {
    for (const u of this.pvUrls || []) URL.revokeObjectURL(u);
    this.pv = new Map();
    this.pvUrls = new Set();
    this.teFail = new Set();
  }

  /* ----- History ----- */
  snap() { return JSON.stringify(this.st.objs); }
  commit(before) {
    if (before === this.snap()) return;
    this.st.history.push(before);
    if (this.st.history.length > 120) this.st.history.shift();
    this.st.future = [];
    this.st.dirty = true;
    this.refreshChrome();
  }
  undo() {
    if (this.editing) this.finishEdit();
    const st = this.st;
    if (!st.history.length) return;
    st.future.push(this.snap());
    st.objs = JSON.parse(st.history.pop());
    if (st.sel && !st.objs.find((o) => o.id === st.sel)) st.sel = null;
    st.dirty = true;
    this.drawAll();
  }
  redo() {
    if (this.editing) this.finishEdit();
    const st = this.st;
    if (!st.future.length) return;
    st.history.push(this.snap());
    st.objs = JSON.parse(st.future.pop());
    if (st.sel && !st.objs.find((o) => o.id === st.sel)) st.sel = null;
    this.drawAll();
  }
  get selObj() { return this.st.objs.find((o) => o.id === this.st.sel) || null; }

  /* ----- Layout ----- */
  scaleFor() {
    if (this.st.zoom) return this.st.zoom;
    const content = $('#content');
    const avail = Math.max(280, (content ? content.clientWidth : 900) - 72);
    const maxW = Math.max(...this.st.pages.map((p) => p.w), 1);
    return Math.min(Math.min(avail, 860) / maxW, 2.4);
  }
  view() {
    const st = this.st;
    const src = this.src;
    if (!src) return { content: dropZone(this.tool) };
    if (st.loading || !st.pages.length) return { content: h('div', { class: 'ed-loading' }, 'Opening…') };
    this.root = h('div', { class: 'ed-pages' });
    this.pageEls = [];
    st.pages.forEach((p, i) => {
      const img = h('img', { class: 'ed-bg', alt: '', draggable: 'false' });
      const hit = h('div', { class: 'ed-hit' });
      const layer = h('div', { class: 'ed-layer', 'data-page': i });
      const pageEl = h('div', { class: 'ed-page', 'data-page': i }, img, hit, layer);
      const wrap = h('div', { class: 'ed-page-wrap' }, pageEl, h('div', { class: 'ed-page-num' }, `Page ${i + 1} of ${st.pages.length}`));
      layer.addEventListener('pointerdown', (e) => this.onDown(e, i));
      layer.addEventListener('dblclick', (e) => this.onDouble(e, i));
      pageEl._img = img; pageEl._hit = hit; pageEl._layer = layer;
      pageEl._load = () => this.loadBg(i);
      this.pageEls.push(pageEl);
      this.root.append(wrap);
      this.edObserver.observe(pageEl);
    });
    this.root.addEventListener('pointermove', (e) => this.onMove(e));
    this.root.addEventListener('pointerup', (e) => this.onUp(e));
    this.root.addEventListener('pointercancel', (e) => this.onUp(e));
    this.toolbarEl = h('div', { class: 'ed-toolbar' });
    this.hintEl = hint('');
    this.countEl = summary('');
    this.saveBtn = primary('Save PDF', () => this.save());
    this.undoBtn = iconBtn('undo', 'Undo (⌘Z)', () => this.undo(), 'icon-btn bordered');
    this.redoBtn = iconBtn('redo', 'Redo (⇧⌘Z)', () => this.redo(), 'icon-btn bordered');
    this.zoomLabel = h('span', { class: 'zoom-label' });
    const actions = [
      this.undoBtn, this.redoBtn,
      h('div', { class: 'zoom' },
        iconBtn('zoomout', 'Zoom out', () => this.setZoom(this.scale / 1.25)),
        this.zoomLabel,
        iconBtn('zoomin', 'Zoom in', () => this.setZoom(this.scale * 1.25)),
        button('Fit', null, () => this.setZoom(null), 'btn quiet small')),
      button('Choose another PDF', null, openPicker),
    ];
    return {
      layout: 'editor',
      actions,
      toolbar: this.toolbarEl,
      content: h('div', { class: 'ed-scroll' }, this.root),
      bar: bar([this.hintEl], [this.countEl, this.saveBtn]),
      after: () => { this.layout(); this.renderToolbar(); },
    };
  }
  get edObserver() {
    if (!this._obs) {
      this._obs = new IntersectionObserver((entries) => {
        for (const e of entries) if (e.isIntersecting) e.target._load && e.target._load();
      }, { rootMargin: '600px' });
    }
    return this._obs;
  }
  setZoom(z) {
    this.st.zoom = z ? clamp(z, 0.3, 4) : null;
    this.layout();
  }
  layout() {
    if (!this.root || !this.root.isConnected) return;
    this.scale = this.scaleFor();
    this.st.pages.forEach((p, i) => {
      const el = this.pageEls[i];
      el.style.width = `${p.w * this.scale}px`;
      el.style.height = `${p.h * this.scale}px`;
      if (el._bgScale && Math.abs(el._bgScale - this.scale) > 0.01) el._load();
    });
    if (this.zoomLabel) this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    this.drawAll();
  }
  loadBg(i) {
    const el = this.pageEls[i];
    const p = this.st.pages[i];
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const need = Math.max(p.w, p.h) * this.scale * dpr;
    const side = Math.min(3200, Math.ceil(need / 300) * 300);
    const sig = this.teSig(i);
    if (el._side === side && el._sig === sig) return;
    el._side = side;
    el._sig = sig;
    el._bgScale = this.scale;
    (sig ? this.previewUrl(i, sig, side) : getThumb(this.src, i, side)).then(async (url) => {
      if (el._side !== side || el._sig !== sig) return;
      if (el._img.src && el._img.src !== url) { const im = new Image(); im.src = url; await im.decode().catch(() => {}); if (el._side !== side || el._sig !== sig) return; }
      el._img.src = url;
      el.classList.add('loaded');
      el._shown = new Map(sig ? JSON.parse(sig) : []);
      this.drawPage(i);
    }).catch((e) => console.warn(e));
    if (this.st.mode === 'edittext') this.drawHits(i);
  }
  /* Text edits on a page as [phrase, text] pairs; the phrase being typed in counts as removed. */
  teSig(i) {
    const list = this.st.objs.filter((o) => o.page === i && o.type === 'textedit').map((o) => [o.n, this.editing && this.editing.id === o.id ? '' : o.text]);
    return list.length ? JSON.stringify(list.sort((a, b) => a[0] - b[0])) : '';
  }
  /* The page drawn from the edited PDF itself, so what you see is what gets saved. */
  previewUrl(i, sig, side) {
    const key = `${i}|${side}|${sig}`;
    let p = this.pv.get(key);
    if (p) return p;
    const src = this.src, list = JSON.parse(sig);
    p = ptBuild(src, list.map(([n, text], k) => ({ id: k, page: i, seg: n, text }))).then((r) => {
      for (const k of (r && r.failed) || []) this.teFail.add(`${i}:${list[k][0]}`);
      if (!r || !r.changed) return getThumb(src, i, side);
      return renderQueue(async () => {
        const tmp = { id: uid('pv'), kind: 'pdf', name: src.name, bytes: r.bytes };
        try {
          const { canvas } = await renderPdfPage(tmp, i, { maxSide: side });
          const blob = await canvasToBlob(canvas, 'image/jpeg', 0.86);
          freeCanvas(canvas);
          const url = URL.createObjectURL(blob);
          this.pvUrls.add(url);
          return url;
        } finally { if (tmp._pdfjs) tmp._pdfjs.then((d) => d.destroy()).catch(() => {}); }
      });
    });
    this.pv.set(key, p);
    p.catch(() => this.pv.delete(key));
    if (this.pv.size > 40) this.pv.delete(this.pv.keys().next().value);
    return p;
  }

  /* ----- Drawing objects ----- */
  drawAll() {
    if (!this.root || !this.root.isConnected) return;
    this.pageEls.forEach((el, i) => this.drawPage(i));
    this.refreshChrome();
  }
  drawPage(i) {
    const layer = this.pageEls[i] && this.pageEls[i]._layer;
    if (!layer) return;
    const pe = this.pageEls[i];
    if (pe._side && pe._sig !== this.teSig(i)) this.loadBg(i);
    if (this.editing && this.editing.te && this.editing.page === i) this.editing.el.classList.toggle('clean', !!pe._shown && pe._shown.get(this.editing.n) === '');
    const k = this.scale;
    const kids = [];
    for (const o of this.st.objs) {
      if (o.page !== i) continue;
      if (this.editing && this.editing.id === o.id) { kids.push(this.editing.el); continue; }
      kids.push(this.objEl(o, k));
    }
    const sel = this.selObj;
    if (sel && sel.page === i && sel.type !== 'textedit' && !(this.editing && this.editing.id === sel.id)) kids.push(this.selEl(sel, k));
    // Keep a text box that is being typed in where it is, so it doesn't lose focus.
    const keep = this.editing && this.editing.el.parentNode === layer ? this.editing.el : null;
    for (const child of [...layer.children]) if (child !== keep) child.remove();
    for (const el of kids) if (el !== keep) layer.append(el);
    layer.dataset.mode = this.st.mode;
    if (this.st.mode === 'edittext') this.drawHits(i); else this.pageEls[i]._hit.replaceChildren();
  }
  objEl(o, k) {
    let el;
    const px = (v) => `${v * k}px`;
    if (o.type === 'textedit') {
      const shown = this.pageEls[o.page] && this.pageEls[o.page]._shown;
      const done = shown && shown.get(o.n) === o.text && !this.teFail.has(`${o.page}:${o.n}`);
      el = h('div', { class: 'ed-obj ed-te' + (done ? '' : ' pending') + (!done && shown && shown.get(o.n) === '' ? ' clean' : ''), 'data-obj': o.id, title: 'Click to change this text' }, done ? '' : o.text || ' ');
      Object.assign(el.style, this.teStyle(o, k, o.text, done));
      if (done) Object.assign(el.style, { width: `${Math.max(this.teWidth(o, o.text), o.text ? 4 : o.w) * k / o.css.hs}px`, height: `${o.size * LINE_H * k}px` });
    } else if (o.type === 'text') {
      el = h('div', { class: 'ed-obj ed-text', 'data-obj': o.id }, o.text || ' ');
      Object.assign(el.style, { left: px(o.x), top: px(o.y), font: edFont(o, k), color: o.color });
    } else if (o.type === 'rect' || o.type === 'ellipse') {
      el = h('div', { class: `ed-obj ed-shape k-${o.kind || 'shape'}`, 'data-obj': o.id });
      Object.assign(el.style, { left: px(o.x), top: px(o.y), width: px(o.w), height: px(o.h) });
      if (o.type === 'ellipse') el.style.borderRadius = '50%';
      if (o.fill) el.style.background = o.fill;
      if (o.stroke) el.style.boxShadow = `inset 0 0 0 ${Math.max(1, o.sw * k)}px ${o.stroke}`;
      if (o.kind === 'highlight') { el.style.opacity = String(o.opacity || 0.4); el.style.mixBlendMode = 'multiply'; }
      if (o.kind === 'redact') el.title = 'Redaction: removed for good when you save';
    } else if (o.type === 'image') {
      const entry = edImages.get(o.img);
      el = h('img', { class: 'ed-obj ed-image', 'data-obj': o.id, src: entry ? entry.url : '', draggable: 'false', alt: '' });
      Object.assign(el.style, { left: px(o.x), top: px(o.y), width: px(o.w), height: px(o.h) });
    } else {
      const s = svgEl('svg', { class: 'ed-obj ed-svg', 'data-obj': o.id });
      let x0, y0, w, hgt;
      if (o.type === 'ink') {
        const b = this.bbox(o);
        x0 = b.x - o.width; y0 = b.y - o.width; w = b.w + 2 * o.width; hgt = b.h + 2 * o.width;
        const d = inkPath(o.points.map(([x, y]) => [x - x0, y - y0]), k);
        s.append(svgEl('path', { d, class: 'hit', 'stroke-width': Math.max(10, o.width * k + 6) }));
        s.append(svgEl('path', { d, stroke: o.color, 'stroke-width': o.width * k, 'stroke-opacity': o.opacity || 1, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      } else if (o.type === 'line') {
        const pad = Math.max(o.width * 4, 8);
        x0 = Math.min(o.x1, o.x2) - pad; y0 = Math.min(o.y1, o.y2) - pad;
        w = Math.abs(o.x2 - o.x1) + 2 * pad; hgt = Math.abs(o.y2 - o.y1) + 2 * pad;
        const a = [(o.x1 - x0) * k, (o.y1 - y0) * k], b = [(o.x2 - x0) * k, (o.y2 - y0) * k];
        s.append(svgEl('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'hit', 'stroke-width': Math.max(10, o.width * k + 6) }));
        s.append(svgEl('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: o.color, 'stroke-width': o.width * k, 'stroke-linecap': 'round' }));
        if (o.arrow) {
          const head = arrowHead(a[0], a[1], b[0], b[1], o.width * k);
          s.append(svgEl('path', { d: `M${head.map((p) => p.join(' ')).join('L')}Z`, fill: o.color }));
        }
      } else if (o.type === 'mark') {
        x0 = o.x; y0 = o.y; w = o.w; hgt = o.h;
        s.append(svgEl('rect', { x: 0, y: 0, width: w * k, height: hgt * k, class: 'hit-fill' }));
        s.append(svgEl('path', { d: markPathD(o.glyph, w * k, hgt * k), stroke: o.color, 'stroke-width': Math.max(1, o.w * 0.12 * k), fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      }
      s.setAttribute('width', w * k);
      s.setAttribute('height', hgt * k);
      s.style.left = px(x0);
      s.style.top = px(y0);
      el = s;
    }
    return el;
  }
  bbox(o) {
    if (o.type === 'textedit') return { x: o.x, y: o.y - o.asc, w: Math.max(o.w, this.teWidth(o, o.text)), h: o.asc + o.desc };
    if (o.type === 'text') {
      const lines = String(o.text || ' ').split('\n');
      const f = { family: o.font || 'helvetica', bold: o.bold, italic: o.italic, size: o.size };
      const w = Math.max(...lines.map((l) => textWidth(winNormalize(l || ' '), f)), o.size * 0.5);
      return { x: o.x, y: o.y, w, h: lines.length * o.size * LINE_H };
    }
    if (o.type === 'ink') {
      const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]);
      const x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    if (o.type === 'line') {
      const x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2);
      return { x, y, w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
    }
    return { x: o.x, y: o.y, w: o.w, h: o.h };
  }
  selEl(o, k) {
    const b = this.bbox(o);
    const pad = 4;
    const box = h('div', { class: 'ed-sel', 'data-obj': o.id, 'data-handle': 'move' });
    Object.assign(box.style, { left: `${b.x * k - pad}px`, top: `${b.y * k - pad}px`, width: `${b.w * k + 2 * pad}px`, height: `${b.h * k + 2 * pad}px` });
    let handles = [];
    if (o.type === 'line') {
      for (const [hk, x, y] of [['p1', o.x1, o.y1], ['p2', o.x2, o.y2]]) {
        const hd = h('div', { class: 'ed-handle round', 'data-handle': hk });
        Object.assign(hd.style, { left: `${(x - b.x) * k + pad}px`, top: `${(y - b.y) * k + pad}px` });
        box.append(hd);
      }
      box.classList.add('line');
      return box;
    }
    if (o.type === 'text') handles = ['se'];
    else if (o.type === 'ink' || o.type === 'mark' || (o.type === 'image')) handles = ['nw', 'ne', 'se', 'sw'];
    else handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
    for (const hk of handles) box.append(h('div', { class: `ed-handle h-${hk}`, 'data-handle': hk }));
    return box;
  }

  /* ----- Edit-text hit boxes ----- */
  async segments(i) {
    if (!this.segCache.has(i)) {
      this.segCache.set(i, ptSegs(this.src, i).then((segs) => segs || pageText(this.src, i).then((t) => textSegments(t.items))).catch(() => []));
    }
    const lines = await this.segCache.get(i);
    const used = new Set(this.st.objs.filter(o => o.page === i && o.seg).map(o => o.seg));
    // An already edited line keeps its original grouping. This lets the
    // user switch for another line without creating overlapping edits.
    return lines.flatMap(line => {
      if (!line.parts || used.has(`${i}:${line.n}`)) return [line];
      const byStyle = this.st.grouping === 'style' || line.parts.some(part => used.has(`${i}:${part.n}`));
      return byStyle ? line.parts : [line];
    });
  }
  drawHits(i) {
    const el = this.pageEls[i];
    if (!el || !el.classList.contains('loaded') && !el._side) return;
    const k = this.scale;
    this.segments(i).then((segs) => {
      if (this.st.mode !== 'edittext') return;
      const done = new Set(this.st.objs.filter((o) => o.seg).map((o) => o.seg));
      el._hit.replaceChildren(...segs.map((s, index) => {
        const n = s.n ?? index;
        if (done.has(`${i}:${n}`) || (s.why && Math.abs(s.angle || 0) > 0.05)) return null;
        const box = h('div', { class: 'ed-hitbox', 'data-seg': n, title: 'Click to edit this text' });
        Object.assign(box.style, { left: `${(s.x - 1) * k}px`, top: `${(s.y - s.asc - 1) * k}px`, width: `${(s.w + 2) * k}px`, height: `${(s.asc + s.desc + 2) * k}px` });
        if (s.angle) Object.assign(box.style, { transformOrigin: `${k}px ${(s.asc + 1) * k}px`, transform: `rotate(${s.angle}rad)` });
        box.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.editSegment(i, s, `${i}:${n}`); });
        return box;
      }).filter(Boolean));
      if (!segs.length) el._hit.replaceChildren(h('div', { class: 'ed-hit-empty' }, 'No editable text on this page. It may be a scan.'));
    });
  }
  async editSegment(i, seg, key) {
    if (this.editing) this.finishEdit();
    if (this.st.objs.some((o) => o.seg === key)) return;
    if (seg.pt && !seg.why) {
      const before = this.snap();
      const o = {
        id: uid('o'), page: i, type: 'textedit', seg: key, n: seg.n, text: seg.text, orig: seg.text, x: seg.x, y: seg.y, w: seg.w,
        size: seg.size, asc: seg.asc, desc: seg.desc, angle: seg.angle, css: seg.css, font: seg.font, maxWidth: seg.maxWidth,
      };
      this.st.objs.push(o);
      this._pendingBefore = before;
      this.startEdit(o, true);
      return;
    }
    let sample = this.samples.get(i);
    if (!sample) {
      const r = await renderPdfPage(this.src, i, { dpi: 144 });
      sample = { canvas: r.canvas, scale: r.scale };
      this.samples.set(i, sample);
      if (this.samples.size > 3) { const [first] = this.samples.keys(); freeCanvas(this.samples.get(first).canvas); this.samples.delete(first); }
    }
    const top = seg.y - seg.asc;
    const box = { x: seg.x - 1, y: top - 1, w: seg.w + 2, h: seg.asc + seg.desc + 2 };
    const { bg, ink } = sampleColors(sample.canvas, sample.scale, box);
    const font = seg.font.mono ? 'courier' : seg.font.serif ? 'times' : 'helvetica';
    const size = seg.size;
    const before = this.snap();
    const cover = { id: uid('o'), page: i, type: 'rect', kind: 'cover', seg: key, x: box.x, y: box.y, w: box.w, h: box.h, fill: '#' + rgbToHex(bg) };
    if (seg.pt) cover.rm = seg.n; // also take the old (often invisible) words out of the file when saving
    const text = {
      id: uid('o'), page: i, type: 'text', text: seg.text, size, font, bold: !!seg.font.bold, italic: !!seg.font.italic,
      color: '#' + rgbToHex(ink), x: seg.x, y: seg.y - baselineRatio(font, seg.font.bold, seg.font.italic) * size, cover: cover.id,
    };
    this.st.objs.push(cover, text);
    this.commit(before);
    this.st.sel = text.id;
    this.drawPage(i);
    this.startEdit(text, true);
  }

  /* ----- Pointer handling ----- */
  toPt(e, i) {
    const r = this.pageEls[i]._layer.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.scale, y: (e.clientY - r.top) / this.scale };
  }
  pageAt(e) {
    for (let i = 0; i < this.pageEls.length; i++) {
      const r = this.pageEls[i].getBoundingClientRect();
      if (e.clientY >= r.top - 40 && e.clientY <= r.bottom + 40) return i;
    }
    return this.drag ? this.drag.page : 0;
  }
  onDouble(e, i) {
    const objEl = e.target.closest('[data-obj]');
    const o = objEl && this.st.objs.find((x) => x.id === objEl.dataset.obj);
    if (o && o.type === 'text') { e.preventDefault(); this.startEdit(o); }
  }
  onDown(e, i) {
    if (e.button !== 0) return;
    const st = this.st;
    const pt = this.toPt(e, i);
    const handleEl = e.target.closest('[data-handle]');
    const objEl = e.target.closest('[data-obj]');
    let o = objEl && st.objs.find((x) => x.id === objEl.dataset.obj);
    if (this.editing) {
      if (o && o.id === this.editing.id) return;
      this.finishEdit();
    }
    if (o && o.type === 'textedit') {
      if (st.mode === 'edittext') { e.preventDefault(); this.startEdit(o); return; }
      o = null;
    }
    e.preventDefault();
    const mode = st.mode;
    const selectable = mode === 'select' || (o && o.type === 'text' && (mode === 'text' || mode === 'edittext'));
    if (handleEl && this.selObj && selectable) {
      o = this.selObj;
      this.beginDrag(e, i, { kind: handleEl.dataset.handle === 'move' ? 'move' : 'resize', handle: handleEl.dataset.handle, obj: o, start: pt, b0: this.bbox(o), o0: JSON.parse(JSON.stringify(o)) });
      return;
    }
    if (o && selectable) {
      if (o.type === 'text' && mode !== 'select') { this.startEdit(o); return; }
      st.sel = o.id;
      this.drawAll();
      this.beginDrag(e, i, { kind: 'move', obj: o, start: pt, b0: this.bbox(o), o0: JSON.parse(JSON.stringify(o)) });
      return;
    }
    const p = this.props;
    const before = this.snap();
    const add = (obj) => { obj.id = uid('o'); obj.page = i; st.objs.push(obj); return obj; };
    switch (mode) {
      case 'select':
        if (st.sel) { st.sel = null; this.drawAll(); }
        return;
      case 'text': case 'name': case 'date': {
        const textVal = mode === 'date' ? formatDate(p.dateFmt) : '';
        const size = mode === 'text' ? p.size : Math.max(p.size, 11);
        const obj = add({ type: 'text', text: textVal, size, font: p.font, bold: p.bold, italic: p.italic, color: p.color, x: pt.x, y: pt.y - size * 0.6 });
        st.sel = obj.id;
        this.drawPage(i);
        if (mode === 'date') { this.commit(before); this.setMode('select'); }
        else { this._pendingBefore = before; this.startEdit(obj); this.setMode('select', true); }
        return;
      }
      case 'draw':
        this.beginDrag(e, i, { kind: 'ink', obj: add({ type: 'ink', points: [[pt.x, pt.y]], color: p.color, width: p.width, opacity: 1 }), before });
        return;
      case 'highlight': case 'rect': case 'ellipse': case 'whiteout': case 'redact': {
        const kind = mode === 'rect' || mode === 'ellipse' ? 'shape' : mode;
        const obj = add({
          type: mode === 'ellipse' ? 'ellipse' : 'rect', kind, x: pt.x, y: pt.y, w: 0, h: 0,
          fill: mode === 'highlight' ? p.hl : mode === 'whiteout' ? '#FFFFFF' : mode === 'redact' ? '#000000' : (p.fill ? p.color : null),
          stroke: kind === 'shape' ? p.color : null, sw: p.width, opacity: mode === 'highlight' ? 0.42 : 1,
        });
        if (kind === 'shape' && p.fill) { obj.fill = p.color; obj.fillOpacity = 0.25; }
        this.beginDrag(e, i, { kind: 'create', obj, start: pt, before });
        return;
      }
      case 'line': case 'arrow':
        this.beginDrag(e, i, { kind: 'create-line', obj: add({ type: 'line', x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, color: p.color, width: p.width, arrow: mode === 'arrow' }), before });
        return;
      case 'tick': case 'cross': {
        const s = Math.max(10, p.size * 1.1);
        const obj = add({ type: 'mark', glyph: mode, x: pt.x - s / 2, y: pt.y - s / 2, w: s, h: s, color: p.color });
        st.sel = obj.id;
        this.commit(before);
        this.drawPage(i);
        return;
      }
      case 'image': case 'signature': case 'initials':
        this.place(mode, i, pt);
        return;
      case 'edittext':
        if (st.sel) { st.sel = null; this.drawAll(); }
        return;
      default:
    }
  }
  beginDrag(e, i, d) {
    this.drag = { ...d, page: i, pointer: e.pointerId, before: d.before || this.snap(), moved: false };
    try { this.root.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  }
  onMove(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    const pt = this.toPt(e, d.page);
    const pg = this.st.pages[d.page];
    pt.x = clamp(pt.x, -20, pg.w + 20);
    pt.y = clamp(pt.y, -20, pg.h + 20);
    const o = d.obj;
    d.moved = true;
    if (d.kind === 'ink') {
      const last = o.points[o.points.length - 1];
      if (Math.hypot(pt.x - last[0], pt.y - last[1]) * this.scale >= 1.5) o.points.push([Math.round(pt.x * 100) / 100, Math.round(pt.y * 100) / 100]);
    } else if (d.kind === 'create') {
      let w = pt.x - d.start.x, hh = pt.y - d.start.y;
      if (e.shiftKey && o.type !== 'rect') { const s = Math.max(Math.abs(w), Math.abs(hh)); w = Math.sign(w || 1) * s; hh = Math.sign(hh || 1) * s; }
      o.x = Math.min(d.start.x, d.start.x + w); o.y = Math.min(d.start.y, d.start.y + hh); o.w = Math.abs(w); o.h = Math.abs(hh);
    } else if (d.kind === 'create-line') {
      let x2 = pt.x, y2 = pt.y;
      if (e.shiftKey) { const a = Math.round(Math.atan2(y2 - o.y1, x2 - o.x1) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(x2 - o.x1, y2 - o.y1); x2 = o.x1 + len * Math.cos(a); y2 = o.y1 + len * Math.sin(a); }
      o.x2 = x2; o.y2 = y2;
    } else if (d.kind === 'move') {
      this.moveTo(o, d.o0, pt.x - d.start.x, pt.y - d.start.y);
    } else if (d.kind === 'resize') {
      this.resize(o, d, pt, e.shiftKey);
    }
    this.drawPage(d.page);
  }
  onUp(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    const o = d.obj;
    const st = this.st;
    if (d.kind === 'create' && (o.w < 3 || o.h < 3)) {
      if (o.kind === 'highlight' || o.kind === 'whiteout' || o.kind === 'redact' || o.kind === 'shape') {
        // A click without dragging: make a sensible default size.
        const dw = o.kind === 'highlight' ? 120 : 100, dh = o.kind === 'highlight' ? 16 : 60;
        Object.assign(o, { w: dw, h: dh });
      }
    }
    if (d.kind === 'create-line' && Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 3) { o.x2 = o.x1 + 100; }
    if (d.kind === 'ink' && o.points.length === 1) o.points.push([o.points[0][0] + 0.5, o.points[0][1] + 0.5]);
    if (d.kind.startsWith('create')) st.sel = o.id;
    this.commit(d.before);
    this.drawPage(d.page);
    this.refreshChrome();
  }
  moveTo(o, o0, dx, dy) {
    if (o.type === 'ink') o.points = o0.points.map(([x, y]) => [x + dx, y + dy]);
    else if (o.type === 'line') { o.x1 = o0.x1 + dx; o.y1 = o0.y1 + dy; o.x2 = o0.x2 + dx; o.y2 = o0.y2 + dy; }
    else { o.x = o0.x + dx; o.y = o0.y + dy; }
    if (o.type === 'text' && o.cover) {
      // The cover stays where the original words were.
    }
  }
  resize(o, d, pt, free) {
    const hk = d.handle, b0 = d.b0, o0 = d.o0;
    if (hk === 'p1' || hk === 'p2') { o[hk === 'p1' ? 'x1' : 'x2'] = pt.x; o[hk === 'p1' ? 'y1' : 'y2'] = pt.y; return; }
    let x0 = b0.x, y0 = b0.y, x1 = b0.x + b0.w, y1 = b0.y + b0.h;
    if (hk.includes('w')) x0 = Math.min(pt.x, x1 - 4);
    if (hk.includes('e')) x1 = Math.max(pt.x, x0 + 4);
    if (hk.includes('n')) y0 = Math.min(pt.y, y1 - 4);
    if (hk.includes('s')) y1 = Math.max(pt.y, y0 + 4);
    const lock = (o.type === 'image' || o.type === 'mark' || o.type === 'text' || o.type === 'ink') && hk.length === 2 && !free;
    if (lock && b0.w > 0 && b0.h > 0) {
      const f = Math.max((x1 - x0) / b0.w, (y1 - y0) / b0.h);
      const nw = b0.w * f, nh = b0.h * f;
      if (hk.includes('w')) x0 = x1 - nw; else x1 = x0 + nw;
      if (hk.includes('n')) y0 = y1 - nh; else y1 = y0 + nh;
    }
    if (o.type === 'text') {
      const f = (y1 - y0) / Math.max(1, b0.h);
      o.size = clamp(Math.round(o0.size * f * 2) / 2, 4, 200);
      return;
    }
    if (o.type === 'ink') {
      const sx = (x1 - x0) / Math.max(0.01, b0.w), sy = (y1 - y0) / Math.max(0.01, b0.h);
      o.points = o0.points.map(([x, y]) => [x0 + (x - b0.x) * sx, y0 + (y - b0.y) * sy]);
      return;
    }
    Object.assign(o, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }

  /* ----- Text editing ----- */
  startEdit(o, selectAll) {
    if (this.editing) this.finishEdit();
    const k = this.scale;
    const te = o.type === 'textedit';
    const ta = h('textarea', { class: 'ed-obj ed-textarea' + (te ? ' ed-te-input' : ''), 'data-obj': o.id, spellcheck: 'true', rows: '1' });
    ta.value = o.text || '';
    Object.assign(ta.style, te ? this.teStyle(o, k) : { left: `${o.x * k}px`, top: `${o.y * k}px`, font: edFont(o, k), color: o.color });
    const fit = () => {
      const lines = ta.value.split('\n');
      const w = Math.max(...lines.map((l) => (te ? this.teWidth(o, l || ' ') / o.css.hs : textWidth(winNormalize(l || ' '), { family: o.font, bold: o.bold, italic: o.italic, size: o.size }))), o.size * 2);
      if (te && o.maxWidth) ta.style.transform = this.teStyle(o, k, ta.value).transform;
      ta.style.width = `${(w + o.size * 1.2) * k}px`;
      ta.style.height = `${lines.length * o.size * LINE_H * k + 2}px`;
    };
    ta.addEventListener('input', fit);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); this.finishEdit(); }
      e.stopPropagation();
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (this.editing && this.editing.el === ta && document.activeElement !== ta) this.finishEdit(); }, 120));
    this.editing = { id: o.id, el: ta, before: this._pendingBefore || this.snap(), te, n: o.n, page: o.page };
    this._pendingBefore = null;
    this.st.sel = o.id;
    this.drawPage(o.page);
    fit();
    ta.focus();
    if (selectAll) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length);
    if (te) this.renderToolbar(); else this.refreshChrome();
  }
  finishEdit() {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    const o = this.st.objs.find((x) => x.id === ed.id);
    if (o && o.type === 'textedit') {
      // An emptied line is removed from the page; an unchanged one is no change at all.
      o.text = ed.el.value.replace(/\s+$/g, '');
      if (o.text === o.orig) this.st.objs = this.st.objs.filter((x) => x.id !== o.id);
      this.st.sel = null;
    } else if (o) {
      o.text = ed.el.value.replace(/\s+$/g, '');
      if (!o.text.trim()) {
        this.st.objs = this.st.objs.filter((x) => x.id !== o.id && x.id !== o.cover);
        this.st.sel = null;
      }
    }
    this.commit(ed.before);
    if (o) this.drawPage(o.page); else this.drawAll();
    if (ed.te) this.renderToolbar();
  }

  /* ----- Edited lines (text engine) ----- */
  teStyle(o, k, text = o.text, done = false) {
    const c = o.css, base = baselineRatio(c.family, c.bold, c.italic);
    let hs = c.hs;
    if (o.maxWidth && text && !text.includes('\n')) hs *= Math.min(1, o.maxWidth / Math.max(1, this.teWidth(o, text)));
    const tf = [o.angle && `rotate(${o.angle}rad)`, c.skew && `skewX(${c.skew}rad)`, hs !== 1 && `scaleX(${hs})`].filter(Boolean).join(' ');
    return {
      left: `${o.x * k}px`, top: `${(o.y - base * o.size) * k}px`, font: `${c.italic ? 'italic ' : ''}${c.bold ? 'bold ' : ''}${o.size * k}px/${LINE_H} ${c.family}`,
      color: c.color, letterSpacing: `${c.ls * k}px`, wordSpacing: `${c.ws * k}px`, transformOrigin: `0 ${base * o.size * k}px`, transform: tf || 'none',
      opacity: done ? 1 : c.alpha, mixBlendMode: done ? 'normal' : c.blend || 'normal',
      webkitTextStroke: !done && c.stroke ? `${c.strokeWidth * k}px ${c.stroke}` : '',
      webkitTextFillColor: c.strokeOnly ? 'transparent' : '',
    };
  }
  teWidth(o, text) {
    const c = o.css;
    measureCtx.font = `${c.italic ? 'italic ' : ''}${c.bold ? 'bold ' : ''}100px ${c.family}`;
    return ((measureCtx.measureText(text || '').width / 100) * o.size + c.ls * (text || '').length + c.ws * ((text || '').split(' ').length - 1)) * c.hs;
  }
  restoreText(o) {
    const ed = this.editing;
    if (ed && ed.id === o.id) {
      this.editing = null;
      this.st.objs = this.st.objs.filter((x) => x.id !== o.id);
      this.st.sel = null;
      this.commit(ed.before);
      this.drawAll();
      this.renderToolbar();
    } else this.remove(o);
  }

  /* ----- Commands ----- */
  remove(o) {
    if (!o) return;
    const before = this.snap();
    this.st.objs = this.st.objs.filter((x) => x.id !== o.id && !(o.type === 'text' && x.id === o.cover));
    this.st.sel = null;
    this.commit(before);
    this.drawAll();
  }
  updateSel(patch) {
    const o = this.selObj;
    if (!o) return;
    const before = this.snap();
    Object.assign(o, patch);
    this.commit(before);
    if (this.editing && this.editing.id === o.id) {
      Object.assign(this.editing.el.style, { font: edFont(o, this.scale), color: o.color });
      this.editing.el.dispatchEvent(new Event('input'));
    }
    this.drawPage(o.page);
  }
  setMode(m, keepSel) {
    if (this.editing && !keepSel) this.finishEdit();
    this.st.mode = m;
    if (!keepSel && m !== 'select') this.st.sel = null;
    this.drawAll();
    this.renderToolbar();
  }
  visiblePage() {
    const content = $('#content');
    const mid = content.getBoundingClientRect().top + content.clientHeight / 2;
    let best = 0, bestD = Infinity;
    this.pageEls.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const d = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0;
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }
  /* Places an image, signature or initials at a point (or the middle of the visible page). */
  async place(kind, i, pt) {
    let entry;
    if (kind === 'image') {
      entry = await pickImage();
      if (!entry) return;
    } else {
      entry = await this.opts.getSignature(kind);
      if (!entry) return;
    }
    if (i == null) i = this.visiblePage();
    const pg = this.st.pages[i];
    let w = kind === 'image' ? Math.min(pg.w * 0.5, entry.w * 0.5) : kind === 'initials' ? 56 : 150;
    let hgt = w * (entry.h / entry.w);
    if (hgt > pg.h * 0.6) { hgt = pg.h * 0.6; w = hgt * (entry.w / entry.h); }
    const c = pt || { x: pg.w / 2, y: pg.h / 2 };
    const before = this.snap();
    const obj = { id: uid('o'), page: i, type: 'image', kind, img: entry.id, x: c.x - w / 2, y: c.y - hgt / 2, w, h: hgt };
    this.st.objs.push(obj);
    this.st.sel = obj.id;
    this.commit(before);
    this.setMode('select', true);
  }
  onKey(e, { mod, typing }) {
    if (typing) return false;
    const k = e.key;
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return true; }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return true; }
    const o = this.selObj;
    if ((k === 'Delete' || k === 'Backspace') && o) { e.preventDefault(); this.remove(o); return true; }
    if (k === 'Escape') {
      if (this.st.mode !== 'select') this.setMode('select');
      else if (this.st.sel) { this.st.sel = null; this.drawAll(); }
      return true;
    }
    if (o && /^Arrow/.test(k)) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
      const before = this.snap();
      this.moveTo(o, JSON.parse(JSON.stringify(o)), dx, dy);
      this.commit(before);
      this.drawPage(o.page);
      return true;
    }
    if (mod && k.toLowerCase() === 'd' && o) {
      e.preventDefault();
      const before = this.snap();
      const copy = JSON.parse(JSON.stringify(o));
      copy.id = uid('o');
      delete copy.cover;
      this.moveTo(copy, JSON.parse(JSON.stringify(copy)), 12, 12);
      this.st.objs.push(copy);
      this.st.sel = copy.id;
      this.commit(before);
      this.drawPage(o.page);
      return true;
    }
    return false;
  }

  /* ----- Toolbar and status ----- */
  renderToolbar() {
    if (!this.toolbarEl) return;
    const st = this.st;
    const modes = this.opts.modes.map((m) => {
      if (m === '|') return h('span', { class: 'tb-sep' });
      const [id, label, icon, title] = m;
      return h('button', { type: 'button', class: 'tbtn' + (st.mode === id ? ' on' : ''), 'data-mode': id, title: title || label, 'aria-pressed': String(st.mode === id), onclick: () => this.setMode(st.mode === id && id !== 'select' ? 'select' : id) },
        id === 'signature' || id === 'initials' ? this.opts.chipFor(id) : h('span', { class: 'tb-ico', html: ICON[icon] }), h('span', { class: 'tb-label' }, label));
    });
    this.toolbarEl.replaceChildren(h('div', { class: 'tb-modes' }, modes), h('div', { class: 'tb-props' }, this.propControls()));
    if (!this.toolbarEl._guard) {
      // Clicking toolbar buttons shouldn't pull focus out of a text box being typed in.
      this.toolbarEl.addEventListener('pointerdown', (e) => { if (e.target.closest('button') && this.editing) e.preventDefault(); });
      this.toolbarEl._guard = true;
    }
    this.refreshChrome();
  }
  propControls() {
    const st = this.st, p = this.props;
    const o = this.selObj;
    const kind = o ? (o.type === 'rect' || o.type === 'ellipse' ? o.kind : o.type) : st.mode;
    const out = [];
    const setP = (key, v) => {
      p[key] = v;
      if (o) {
        const map = { color: o.type === 'rect' || o.type === 'ellipse' ? (o.kind === 'shape' ? 'stroke' : null) : 'color', width: o.type === 'rect' || o.type === 'ellipse' ? 'sw' : 'width', hl: 'fill' };
        const field2 = map[key] !== undefined ? map[key] : key;
        if (field2) {
          const patch = { [field2]: v };
          if (key === 'color' && o.kind === 'shape' && o.fill) patch.fill = v;
          if (key === 'dateFmt' && o.type === 'text' && o.isDate) patch.text = formatDate(v);
          this.updateSel(patch);
        }
      }
      this.renderToolbar();
    };
    const swatches = (list, cur, key) => h('div', { class: 'swatches' }, list.map((c) => h('button', { type: 'button', class: 'swatch' + (String(cur).toUpperCase() === c.toUpperCase() ? ' on' : ''), style: { background: c }, title: c, 'aria-label': `Color ${c}`, onclick: () => setP(key, c) })));
    if (o && o.type === 'textedit') {
      const face = (o.font.name || 'Original font').replace(/^[A-Z]{6}\+/, '');
      return [h('span', { class: 'hint ed-original-style', title: face }, `${face} · ${Number(o.size.toFixed(2))} pt`),
        button('Restore original', 'restore', () => this.restoreText(o), 'btn small')];
    }
    if (kind === 'edittext') {
      return [field('Select', seg([['style', 'By style'], ['line', 'Whole line']], st.grouping, value => {
        st.grouping = value;
        this.drawAll();
        this.renderToolbar();
      }, 'Text grouping'))];
    }
    const textish = ['text', 'name', 'date'].includes(kind) || (o && o.type === 'text');
    if (textish) {
      const cur = o && o.type === 'text' ? o : p;
      const size = numberInput(cur.size, { min: 4, max: 200, step: 0.1, width: '72px', label: 'Font size', onChange: (v) => setP('size', v) });
      out.push(seg(ED_FONTS, cur.font, (v) => setP('font', v), 'Font'), field('Size', size),
        h('button', { type: 'button', class: 'btn small fmt-b' + (cur.bold ? ' on' : ''), title: 'Bold', onclick: () => setP('bold', !cur.bold) }, 'B'),
        h('button', { type: 'button', class: 'btn small fmt-i' + (cur.italic ? ' on' : ''), title: 'Italic', onclick: () => setP('italic', !cur.italic) }, 'I'),
        swatches(ED_INK, cur.color, 'color'));
      if (kind === 'date') out.push(seg([['iso', todayISO()], ['long', formatDate('long')], ['dmy', formatDate('dmy')], ['mdy', formatDate('mdy')]], p.dateFmt, (v) => setP('dateFmt', v), 'Date format'));
    } else if (kind === 'draw' || kind === 'ink' || kind === 'line' || kind === 'arrow') {
      out.push(swatches(ED_INK, o ? o.color : p.color, 'color'), seg(ED_WIDTHS, o ? o.width : p.width, (v) => setP('width', v), 'Line width'));
    } else if (kind === 'highlight') {
      out.push(swatches(ED_HL, o ? o.fill : p.hl, 'hl'));
    } else if (kind === 'rect' || kind === 'ellipse' || kind === 'shape') {
      out.push(swatches(ED_INK, o ? o.stroke : p.color, 'color'), seg(ED_WIDTHS, o ? o.sw : p.width, (v) => setP('width', v), 'Line width'),
        check('Filled', o ? !!o.fill : p.fill, (v) => { p.fill = v; if (o) this.updateSel({ fill: v ? o.stroke : null, fillOpacity: 0.25 }); this.renderToolbar(); }));
    } else if (kind === 'tick' || kind === 'cross' || kind === 'mark') {
      out.push(swatches(ED_INK, o ? o.color : p.color, 'color'));
    } else if (kind === 'redact') {
      out.push(h('span', { class: 'hint' }, 'Words under black boxes are removed for good when you save.'));
    } else if (kind === 'whiteout') {
      out.push(h('span', { class: 'hint' }, 'Covers things up. To remove text for good, use Redact.'));
    }
    if (o) out.push(button('Delete', 'trash', () => this.remove(o), 'btn small danger'));
    return out;
  }
  refreshChrome() {
    if (!this.hintEl) return;
    const st = this.st;
    const n = st.objs.filter((o) => o.kind !== 'cover').length;
    this.countEl.textContent = n ? plural(n, 'change') : 'No changes yet';
    this.saveBtn.disabled = !n;
    if (this.undoBtn) { this.undoBtn.disabled = !st.history.length; this.redoBtn.disabled = !st.future.length; }
    const hints = {
      select: st.sel ? 'Drag to move. Handles resize. Delete removes it. ⌘D duplicates.' : 'Click something you added to select it, or pick a tool above.',
      edittext: st.grouping === 'line' ? 'Click a line to change its text.' : 'Click a word or phrase to edit it in its own style.',
      text: 'Click where the text should go, then type.',
      draw: 'Drag to draw. Hold Shift for straight shapes.',
      highlight: 'Drag over text to highlight it.',
      rect: 'Drag to draw a box.', ellipse: 'Drag to draw an oval. Shift makes a circle.',
      line: 'Drag to draw a line. Shift snaps the angle.', arrow: 'Drag to draw an arrow.',
      whiteout: 'Drag over anything to cover it with white.',
      redact: 'Drag over private details. They are erased for good when you save.',
      image: 'Click where the picture should go.',
      signature: 'Click where your signature should go.', initials: 'Click where your initials should go.',
      name: 'Click where your name should go, then type it.', date: "Click to add today's date.",
      tick: 'Click to add a checkmark.', cross: 'Click to add an X.',
    };
    this.hintEl.textContent = hints[st.mode] || '';
    $$('.tbtn').forEach((b) => b.classList.toggle('on', b.dataset.mode === st.mode));
  }

  /* ----- Saving ----- */
  async save() {
    if (this.editing) this.finishEdit();
    const st = this.st, src = this.src;
    const objs = st.objs.slice();
    const redactPages = new Map();
    for (const o of objs) if (o.kind === 'redact') { if (!redactPages.has(o.page)) redactPages.set(o.page, []); redactPages.get(o.page).push(o); }
    await runJob('Saving', async (b) => {
      const tes = objs.filter((o) => o.type === 'textedit'), rms = objs.filter((o) => o.kind === 'cover' && o.rm != null);
      let base = src, failed = new Set();
      if (tes.length || rms.length) {
        await b.update(null, null, 'Changing text…');
        const r = await ptBuild(src, tes.map((o) => ({ id: o.id, page: o.page, seg: o.n, text: o.text })).concat(rms.map((o) => ({ id: o.id, page: o.page, seg: o.rm, text: null }))));
        failed = new Set(r ? r.failed : tes.map((o) => o.id));
        if (r && r.changed) { base = { id: uid('s'), kind: 'pdf', name: src.name, bytes: r.bytes, pages: src.pages }; sources.set(base.id, base); }
      }
      try {
      for (const o of tes) if (failed.has(o.id)) objs.push(...(await this.teFallback(o)));
      const doc = await buildDoc(allRefs(base), null, b, {
        raster: (r) => (redactPages.has(r.index) ? { paint: (ctx, s) => { ctx.fillStyle = '#000'; for (const o of redactPages.get(r.index)) ctx.fillRect(o.x * s, o.y * s, o.w * s, o.h * s); } } : null),
      });
      const fonts = new PdfFonts(doc);
      const pages = doc.getPages();
      const embedded = new Map();
      for (let i = 0; i < pages.length; i++) {
        const list = objs.filter((o) => o.page === i && o.kind !== 'redact' && o.type !== 'textedit');
        if (!list.length) continue;
        const pc = new PCanvas(doc, pages[i], fonts);
        for (const o of list) await drawEditorObject(pc, doc, o, embedded);
        pc.finish();
        await b.update(i + 1, pages.length, `Writing page ${i + 1} of ${pages.length}`);
      }
      download(await saveDoc(doc, b), `${baseName(src.name)} (${this.opts.suffix}).pdf`);
      st.dirty = false;
      } finally {
        if (base !== src) { sources.delete(base.id); if (base._pdfjs) base._pdfjs.then((d) => d.destroy()).catch(() => {}); }
      }
    }, { rerender: false });
  }
  /* An edit the engine couldn't make in place: covered and retyped, like before. */
  async teFallback(o) {
    const r = await renderPdfPage(this.src, o.page, { dpi: 144 });
    const top = o.y - o.asc, box = { x: o.x - 1, y: top - 1, w: o.w + 2, h: o.asc + o.desc + 2 };
    const { bg } = sampleColors(r.canvas, r.scale, box);
    freeCanvas(r.canvas);
    const f = o.font || {}, font = f.mono ? 'courier' : f.serif ? 'times' : 'helvetica', size = Math.round(o.size * 2) / 2;
    return [
      { page: o.page, type: 'rect', kind: 'cover', x: box.x, y: box.y, w: box.w, h: box.h, fill: '#' + rgbToHex(bg) },
      { page: o.page, type: 'text', text: o.text, size, font, bold: !!f.bold, italic: !!f.italic, color: o.css.color, x: o.x, y: o.y - baselineRatio(font, f.bold, f.italic) * size },
    ];
  }
}

function arrowHead(x1, y1, x2, y2, w) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(7, w * 3.6), half = len * 0.55;
  const bx = x2 - len * Math.cos(a), by = y2 - len * Math.sin(a);
  return [[x2, y2], [bx + half * Math.sin(a), by - half * Math.cos(a)], [bx - half * Math.sin(a), by + half * Math.cos(a)]];
}
const hexColor = (hex) => hexToRgb(hex) || [0, 0, 0];
async function drawEditorObject(pc, doc, o, embedded) {
  if (o.type === 'text') {
    const lines = String(o.text || '').split('\n');
    const base = baselineRatio(o.font || 'helvetica', o.bold, o.italic);
    lines.forEach((line, n) => {
      if (!line) return;
      pc.text(line, o.x, o.y + base * o.size + n * o.size * LINE_H, { family: o.font || 'helvetica', bold: o.bold, italic: o.italic, size: o.size, color: hexColor(o.color) });
    });
  } else if (o.type === 'rect' || o.type === 'ellipse') {
    pc.save();
    const path = () => (o.type === 'ellipse' ? pc.ellipsePath(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2) : pc.rectPath(o.x, o.y, o.w, o.h));
    if (o.fill) {
      pc.save();
      if (o.kind === 'highlight') pc.alpha(o.opacity || 0.42, 1, 'Multiply');
      else if (o.fillOpacity) pc.alpha(o.fillOpacity);
      pc.fillColor(hexColor(o.fill));
      path();
      pc.fill();
      pc.restore();
    }
    if (o.stroke && o.kind === 'shape') {
      const sw = o.sw || 2;
      pc.strokeColor(hexColor(o.stroke));
      pc.lineWidth(sw);
      if (o.type === 'ellipse') pc.ellipsePath(o.x + o.w / 2, o.y + o.h / 2, Math.max(0, o.w / 2 - sw / 2), Math.max(0, o.h / 2 - sw / 2));
      else pc.rectPath(o.x + sw / 2, o.y + sw / 2, Math.max(0, o.w - sw), Math.max(0, o.h - sw));
      pc.stroke();
    }
    pc.restore();
  } else if (o.type === 'ink') {
    const P = o.points;
    pc.save();
    pc.alpha(1, o.opacity || 1);
    pc.strokeColor(hexColor(o.color));
    pc.lineWidth(o.width);
    pc.lineCap(1);
    pc.lineJoin(1);
    pc.moveTo(P[0][0], P[0][1]);
    if (P.length === 1) pc.lineTo(P[0][0] + 0.01, P[0][1]);
    let cur = P[0];
    for (let i = 1; i < P.length - 1; i++) {
      const q = P[i], end = [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2];
      pc.curveTo(cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1]), end[0] + (2 / 3) * (q[0] - end[0]), end[1] + (2 / 3) * (q[1] - end[1]), end[0], end[1]);
      cur = end;
    }
    if (P.length > 1) pc.lineTo(P[P.length - 1][0], P[P.length - 1][1]);
    pc.stroke();
    pc.restore();
  } else if (o.type === 'line') {
    pc.strokeLine(o.x1, o.y1, o.x2, o.y2, o.width, hexColor(o.color), null, 1);
    if (o.arrow) {
      const head = arrowHead(o.x1, o.y1, o.x2, o.y2, o.width);
      pc.save();
      pc.fillColor(hexColor(o.color));
      pc.moveTo(head[0][0], head[0][1]);
      pc.lineTo(head[1][0], head[1][1]);
      pc.lineTo(head[2][0], head[2][1]);
      pc.closePath();
      pc.fill();
      pc.restore();
    }
  } else if (o.type === 'mark') {
    pc.save();
    pc.strokeColor(hexColor(o.color));
    pc.lineWidth(Math.max(0.8, o.w * 0.12));
    pc.lineCap(1);
    pc.lineJoin(1);
    let pen = false;
    for (const p of MARK_PATHS[o.glyph]) {
      if (!p) { pen = false; continue; }
      const x = o.x + p[0] * o.w, y = o.y + p[1] * o.h;
      if (pen) pc.lineTo(x, y); else pc.moveTo(x, y);
      pen = true;
    }
    pc.stroke();
    pc.restore();
  } else if (o.type === 'image') {
    let img = embedded.get(o.img);
    if (!img) {
      const entry = edImages.get(o.img);
      if (!entry) return;
      img = entry.type === 'image/png' ? await doc.embedPng(entry.bytes) : await doc.embedJpg(entry.bytes);
      embedded.set(o.img, img);
    }
    pc.image(img, o.x, o.y, o.w, o.h);
  }
}

function formatDate(fmt) {
  const d = new Date();
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  if (fmt === 'long') return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  if (fmt === 'dmy') return `${pad(d.getDate(), 2)}/${pad(d.getMonth() + 1, 2)}/${d.getFullYear()}`;
  if (fmt === 'mdy') return `${pad(d.getMonth() + 1, 2)}/${pad(d.getDate(), 2)}/${d.getFullYear()}`;
  return todayISO();
}
function pickImage() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true });
    input.addEventListener('change', async () => {
      const f = input.files[0];
      input.remove();
      if (!f) return resolve(null);
      try { resolve(await imageEntryFromBlob(f)); } catch { toast(`Couldn't read “${f.name}” as an image.`, 'error'); resolve(null); }
    });
    document.body.append(input);
    input.click();
  });
}

/* Builds an editor tool. */
function editorTool(spec, opts) {
  const tool = defineTool({
    ...spec,
    accept: ['pdf'], multi: false,
    state: emptyEditorState(),
    attach(src) { this.ed.load(src); },
    live() { return this.state.srcId ? [this.state.srcId] : []; },
    dirty() { return this.state.dirty && this.state.objs.length > 0; },
    view() { return this.ed.view(); },
    onKey(e, ctx) { return this.ed.onKey(e, ctx); },
    leave() { if (this.ed.editing) this.ed.finishEdit(); },
  });
  tool.ed = new PageEditor(tool, opts);
  return tool;
}

editorTool({
  id: 'edit', group: 'edit', order: 1, icon: 'edit',
  name: 'Edit PDF', title: 'Edit PDF',
  desc: 'Change existing text, add text, drawings, highlights, shapes and pictures, or black out private details.',
  blurb: 'Change text, add notes, highlight, draw, white out or redact.',
  dz: 'Choose one PDF to edit. Pages appear here, ready to mark up.',
}, {
  suffix: 'edited',
  defaultMode: 'select',
  modes: [
    ['select', 'Select', 'cursor'], ['edittext', 'Edit text', 'textedit', 'Change the words already on the page'], ['text', 'Add text', 'text'],
    '|', ['draw', 'Draw', 'draw'], ['highlight', 'Highlight', 'highlight'],
    ['rect', 'Box', 'rect'], ['ellipse', 'Oval', 'ellipse'], ['line', 'Line', 'line'], ['arrow', 'Arrow', 'arrow'],
    '|', ['image', 'Picture', 'image', 'Add a picture'], ['whiteout', 'Whiteout', 'whiteout', 'Cover something with white'], ['redact', 'Redact', 'redact', 'Black out private details for good'],
  ],
  chipFor: () => null,
});
