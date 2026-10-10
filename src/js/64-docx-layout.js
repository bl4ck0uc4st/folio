/* ---------- Word to PDF, part 2: laying out pages ---------- */
const JC_MAP = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'distribute', thaiDistribute: 'justify', lowKashida: 'justify', mediumKashida: 'justify', highKashida: 'justify' };

function paraGeo(b) {
  if (b._geo) return b._geo;
  const pp = b.pp, sp = pp.spacing || {}, ind = pp.ind || {};
  const geo = {
    before: sp.beforeAuto ? 14 : (sp.before ?? 0),
    after: sp.afterAuto ? 14 : (sp.after ?? 0),
    left: ind.left ?? 0, right: ind.right ?? 0,
    firstLine: ind.hanging != null ? -ind.hanging : (ind.firstLine ?? 0),
    align: JC_MAP[pp.jc] || 'left',
    tabs: (pp.tabs || []).filter((t) => t.align !== 'clear'),
    lineRule: 'auto', line: 1,
    keepNext: !!pp.keepNext, keepLines: !!pp.keepLines, pageBreakBefore: !!pp.pageBreakBefore,
    widow: pp.widowControl !== false,
    shd: pp.shd || null, bdr: pp.pBdr || null,
    contextual: !!pp.contextualSpacing,
    beforeAuto: !!sp.beforeAuto, afterAuto: !!sp.afterAuto,
  };
  if (sp.line != null) {
    if (sp.lineRule === 'exact') { geo.lineRule = 'exact'; geo.line = Math.abs(sp.line) / 20; }
    else if (sp.lineRule === 'atLeast') { geo.lineRule = 'atLeast'; geo.line = sp.line / 20; }
    else geo.line = Math.max(0.1, sp.line / 240);
  }
  b._geo = geo;
  return geo;
}
function paraPieces(b, doc) {
  const out = [];
  if (b.label) {
    out.push({ text: b.label.text, font: b.label.font, label: true, glyph: b.label.glyph });
    if (b.label.suff === 'space') out.push({ text: ' ', font: b.label.font });
    else if (b.label.suff !== 'nothing') out.push({ tab: true, font: b.label.font });
  }
  for (const p of b.pieces) {
    if (p.box && doc && !p.box.draw) {
      const bx = p.box;
      bx.draw = (pc, x, y) => drawItem(pc, doc, doc.store, bx.item, x + bx.pad[0], y + bx.pad[1], bx.iw ?? bx.w, bx.ih ?? bx.h);
    }
    out.push(p);
  }
  return out;
}
const sameBorders = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
/* Spacing and border decisions that depend on the neighbors (contextual spacing, joined borders). */
function prepareFlow(blocks, doc, ctx = {}) {
  const collapse = !(doc && doc.addParaSpacing);
  blocks.forEach((b, i) => {
    if (b.kind !== 'p') return;
    const g = paraGeo(b);
    const prev = blocks[i - 1], next = blocks[i + 1];
    const pg = prev && prev.kind === 'p' ? paraGeo(prev) : null;
    const ng = next && next.kind === 'p' ? paraGeo(next) : null;
    const f = { before: g.before, after: g.after, top: true, bottom: true, between: false };
    if (g.contextual && prev && prev.kind === 'p' && prev.styleId === b.styleId) f.before = 0;
    if (g.contextual && next && next.kind === 'p' && next.styleId === b.styleId) f.after = 0;
    // "Auto" (HTML-style) spacing: none at the top and bottom of a table cell, none between items of a list.
    if (g.beforeAuto && ((ctx.cell && i === 0) || (b.label && prev && prev.label && pg && pg.afterAuto))) f.before = 0;
    if (g.afterAuto && ((ctx.cell && i === blocks.length - 1) || (b.label && next && next.label && ng && ng.beforeAuto))) f.after = 0;
    // The full "space before" still applies at the top of a page after a hard break.
    f.ownBefore = f.before;
    // Word's default: the gap between two paragraphs is the larger of the two spacings, not their sum.
    if (collapse && prev && prev.kind === 'p' && prev._flags) f.before = Math.max(0, f.before - prev._flags.after);
    if (g.bdr) {
      const groupPrev = pg && pg.bdr && sameBorders(pg.bdr, g.bdr) && pg.left === g.left && pg.right === g.right;
      const groupNext = ng && ng.bdr && sameBorders(ng.bdr, g.bdr) && ng.left === g.left && ng.right === g.right;
      f.top = !groupPrev;
      f.bottom = !groupNext;
      f.between = groupNext && g.bdr.between && !g.bdr.between.none;
    }
    b._flags = f;
  });
}
const bw = (b) => (b && !b.none ? b.width : 0);
function borderExt(g, f) {
  const B = g.bdr || {};
  return {
    top: f.top && B.top && !B.top.none ? B.top.space + B.top.width : 0,
    bottom: (f.bottom && B.bottom && !B.bottom.none ? B.bottom.space + B.bottom.width : 0) + (f.between ? B.between.space + B.between.width : 0),
  };
}
function strokeBorder(pc, b, x1, y1, x2, y2) {
  if (!b || b.none || b.width <= 0) return;
  const color = b.color || [0, 0, 0];
  if (b.double) {
    const t = b.width / 3;
    const dx = y1 === y2 ? 0 : t, dy = y1 === y2 ? t : 0;
    pc.strokeLine(x1 - dx, y1 - dy, x2 - dx, y2 - dy, t, color);
    pc.strokeLine(x1 + dx, y1 + dy, x2 + dx, y2 + dy, t, color);
    return;
  }
  pc.strokeLine(x1, y1, x2, y2, b.width, color, b.dotted ? [b.width, b.width * 1.5] : b.dashed ? [b.width * 4, b.width * 2] : null);
}

function layoutPara(doc, b, width, ctx = {}) {
  const g = paraGeo(b);
  const items = measurePieces(paraPieces(b, doc), ctx);
  const lines = breakLines(items, {
    width, left: g.left, right: g.right, firstLine: g.firstLine, align: g.align, tabs: g.tabs, defaultTab: doc.defaultTab,
    markFont: b.markFont, lineRule: g.lineRule, line: g.line, justifyBreaks: !doc.doNotExpandShiftReturn, lineBox: ctx.lineBox, splitBreakMark: doc.splitBreakMark,
  });
  return { b, g, lines, width };
}
/* Draws lines i0..i1 of a laid-out paragraph with its shading and borders. y: top of the chunk. */
function drawParaChunk(pc, L, i0, i1, x, y, flags) {
  const { g, lines, width } = L;
  const B = g.bdr || {};
  const ext = { top: flags.top ? borderExt(g, { top: true, bottom: false }).top : 0, bottom: flags.bottom ? borderExt(g, { top: false, bottom: true, between: flags.between }).bottom : 0 };
  let textH = 0;
  for (let i = i0; i < i1; i++) textH += lines[i].height;
  const h = ext.top + textH + ext.bottom;
  const left = x + g.left - (B.left && !B.left.none ? B.left.space + B.left.width : 0);
  const right = x + width - g.right + (B.right && !B.right.none ? B.right.space + B.right.width : 0);
  if (g.shd) pc.fillRect(left, y, right - left, h, g.shd);
  if (flags.top && B.top && !B.top.none) strokeBorder(pc, B.top, left, y + bw(B.top) / 2, right, y + bw(B.top) / 2);
  if (flags.bottom && B.bottom && !B.bottom.none) { const yy = y + h - (flags.between ? B.between.space + B.between.width : 0) - bw(B.bottom) / 2; strokeBorder(pc, B.bottom, left, yy, right, yy); }
  if (flags.bottom && flags.between) strokeBorder(pc, B.between, left, y + h - bw(B.between) / 2, right, y + h - bw(B.between) / 2);
  if (B.left && !B.left.none) strokeBorder(pc, B.left, left + bw(B.left) / 2, y, left + bw(B.left) / 2, y + h);
  if (B.right && !B.right.none) strokeBorder(pc, B.right, right - bw(B.right) / 2, y, right - bw(B.right) / 2, y + h);
  drawLines(pc, lines.slice(i0, i1), x, y + ext.top);
  return h;
}

/* ---------- Items: pictures, shapes, groups ---------- */
function drawItem(pc, doc, store, item, x, y, w, hgt) {
  if (!item) return;
  if (item.kind === 'image') drawPicture(pc, store, item, x, y, w, hgt);
  else if (item.kind === 'placeholder') drawPlaceholder(pc, x, y, w, hgt, item.label);
  else if (item.kind === 'group') {
    const ch = item.ch;
    const sx = w / Math.max(1, ch.w), sy = hgt / Math.max(1, ch.h);
    for (const c of item.children) drawItem(pc, doc, store, c.item, x + (c.box.x - ch.x) * sx, y + (c.box.y - ch.y) * sy, c.box.w * sx, c.box.h * sy);
  } else if (item.kind === 'shape') {
    pc.save();
    if (item.rot) pc.rotate(item.rot, x + w / 2, y + hgt / 2);
    const G = buildGeometry(item.geom, w, hgt);
    pc.save();
    if (item.flipH || item.flipV) { pc.translate(x + w / 2, y + hgt / 2); pc.transform(item.flipH ? -1 : 1, 0, 0, item.flipV ? -1 : 1, 0, 0); pc.translate(-(x + w / 2), -(y + hgt / 2)); }
    paintGeometry(pc, G, x, y, item.fill, item.line, store);
    pc.restore();
    if (item.blocks && item.blocks.length) {
      // Text goes in the shape's text rectangle, inside the insets.
      const [l, t, r, bI] = item.inset;
      const tx = x + G.text.l + l, tw2 = Math.max(4, G.text.r - G.text.l - l - r);
      const top = y + G.text.t + t, avail = G.text.b - G.text.t - t - bI;
      const inner = staticLayout(doc, store, item.blocks, tw2, {});
      let ty = top;
      if (item.anchor === 'ctr') ty = top + (avail - inner.height) / 2;
      else if (item.anchor === 'b') ty = top + avail - inner.height;
      pc.save();
      inner.draw(pc, tx, ty);
      pc.restore();
    }
    pc.restore();
  }
}
/* Where an anchored drawing goes on the page. */
function floatBox(f, page, anchorY, colX, colW) {
  if (f.simple) return { x: f.simple.x, y: f.simple.y };
  const sec = page.sec;
  const m = sec.m;
  const H = f.h_, V = f.v_;
  let base, span;
  switch (H.rel) {
    case 'page': base = 0; span = page.w; break;
    case 'leftMargin': case 'insideMargin': base = 0; span = m.left; break;
    case 'rightMargin': case 'outsideMargin': base = page.w - m.right; span = m.right; break;
    case 'column': base = colX; span = colW; break;
    default: base = m.left; span = page.w - m.left - m.right;
  }
  let x;
  if (H.align) x = H.align === 'center' ? base + (span - f.w) / 2 : H.align === 'right' || H.align === 'outside' ? base + span - f.w : base;
  else if (H.pct != null) x = base + H.pct * span;
  else x = base + (H.offset || 0);
  let vb, vs;
  switch (V.rel) {
    case 'page': vb = 0; vs = page.h; break;
    case 'topMargin': vb = 0; vs = m.top; break;
    case 'bottomMargin': vb = page.h - m.bottom; vs = m.bottom; break;
    case 'margin': vb = page.top; vs = page.bottom - page.top; break;
    default: vb = anchorY; vs = 0;
  }
  let y;
  if (V.align) y = V.align === 'center' ? vb + (vs - f.h) / 2 : V.align === 'bottom' || V.align === 'outside' ? vb + vs - f.h : vb;
  else if (V.pct != null) y = vb + V.pct * vs;
  else y = vb + (V.offset || 0);
  return { x, y };
}

/* ---------- Blocks without page breaks (table cells, headers, footers, text boxes) ---------- */
function staticLayout(doc, store, blocks, width, ctx) {
  prepareFlow(blocks, doc, ctx);
  let y = 0;
  const ops = [];
  const floats = [];
  blocks.forEach((b, i) => {
    if (b.kind === 'p') {
      const f = b._flags;
      if (i > 0 || !ctx.dropFirstBefore) y += f.before;
      for (const fl of b.floats) floats.push({ f: fl, y });
      const L = layoutPara(doc, b, width, ctx);
      const ext = borderExt(L.g, f);
      const h = ext.top + linesHeight(L.lines) + ext.bottom;
      const yy = y;
      ops.push((pc, x0, y0) => drawParaChunk(pc, L, 0, L.lines.length, x0, y0 + yy, f));
      y += h + f.after;
    } else if (b.kind === 'tbl') {
      const T = layoutTable(doc, store, b, width, ctx);
      const yy = y;
      ops.push((pc, x0, y0) => drawTableRows(pc, T, T.rows.map((r) => ({ row: r, y: r.y })), x0, y0 + yy));
      y += T.height;
    }
  });
  return {
    height: y, floats,
    draw(pc, x, y0) { for (const op of ops) op(pc, x, y0); },
  };
}

/* ---------- Tables ---------- */
function layoutTable(doc, store, t, availW, ctx) {
  const P = t.props;
  const nCols = Math.max(t.grid.length, ...t.rows.map((r) => r.cells.reduce((n, c) => Math.max(n, c.col + c.span), 0)), 1);
  let cols = t.grid.slice(0, nCols);
  if (cols.length < nCols || cols.some((w) => !(w > 0))) {
    // No usable grid: take widths from the first row's cells, or share the width equally.
    const first = t.rows[0] ? t.rows[0].cells : [];
    const fromCells = [];
    for (const c of first) { const w = c.width && c.width.type === 'dxa' ? c.width.w / 20 : null; for (let k = 0; k < c.span; k++) fromCells[c.col + k] = w ? w / c.span : null; }
    cols = Array.from({ length: nCols }, (_, i) => (cols[i] > 0 ? cols[i] : fromCells[i] || availW / nCols));
  }
  let total = cols.reduce((a, b) => a + b, 0);
  if (P.width && P.width.type === 'pct') {
    const raw = String(P.width.raw || '');
    const pct = raw.endsWith('%') ? parseFloat(raw) / 100 : P.width.w / 5000;
    if (pct > 0) { const k = (pct * availW) / total; cols = cols.map((w) => w * k); total = pct * availW; }
  } else if (P.width && P.width.type === 'dxa' && P.width.w > 0 && P.layout === 'fixed') {
    const target = P.width.w / 20;
    if (Math.abs(target - total) > 1) { const k = target / total; cols = cols.map((w) => w * k); total = target; }
  }
  // Very wide autofit tables are squeezed to the page, as Word does when it opens them.
  if (P.layout !== 'fixed' && total > availW * 1.05 && total > 0) { const k = (availW + Math.max(0, P.ind)) / total; cols = cols.map((w) => w * k); total *= k; }
  let x = P.ind;
  // Before Word 2013 a table hangs out to the left by its first cell's margin, so the text lines up with the page margin.
  if (ctx.top && (doc.compatMode || 12) < 15 && t.rows[0] && t.rows[0].cells[0]) x -= ({ ...P.cellMar, ...t.rows[0].cells[0].mar }).left || 0;
  if (P.jc === 'center') x = (availW - total) / 2;
  else if (P.jc === 'right' || P.jc === 'end') x = availW - total;
  const colX = [0];
  for (const w of cols) colX.push(colX[colX.length - 1] + w);
  const rows = t.rows.map((r) => ({ src: r, h: 0, header: r.header, cantSplit: r.cantSplit, cells: [] }));
  // Cell contents.
  t.rows.forEach((r, ri) => {
    for (const c of r.cells) {
      const cx = colX[c.col], cw = colX[Math.min(nCols, c.col + c.span)] - cx;
      const mar = { ...P.cellMar, ...c.mar };
      const cell = { c, x: cx, w: cw, mar, ri, rowspan: 1 };
      if (c.vMerge === 'continue') { cell.merged = true; rows[ri].cells.push(cell); continue; }
      cell.layout = staticLayout(doc, store, c.blocks, Math.max(2, cw - mar.left - mar.right), { ...ctx, top: false, cell: true, dropFirstBefore: false });
      cell.need = cell.layout.height + mar.top + mar.bottom;
      if (c.vMerge === 'restart') {
        let k = ri + 1;
        while (k < t.rows.length && t.rows[k].cells.some((x2) => x2.col === c.col && x2.vMerge === 'continue')) k++;
        cell.rowspan = k - ri;
      }
      rows[ri].cells.push(cell);
    }
  });
  // Row heights.
  rows.forEach((row, ri) => {
    let hgt = 0;
    for (const cell of row.cells) if (!cell.merged && cell.rowspan === 1) hgt = Math.max(hgt, cell.need);
    const r = t.rows[ri];
    if (r.hRule === 'exact' && r.height > 0) hgt = r.height;
    else if (r.height > 0) hgt = Math.max(hgt, r.height);
    row.h = Math.max(hgt, 1);
  });
  rows.forEach((row, ri) => {
    for (const cell of row.cells) {
      if (cell.merged || cell.rowspan === 1) continue;
      let sum = 0;
      for (let k = ri; k < ri + cell.rowspan; k++) sum += rows[k].h;
      if (cell.need > sum) rows[ri + cell.rowspan - 1].h += cell.need - sum;
    }
  });
  let y = 0;
  for (const row of rows) { row.y = y; y += row.h; }
  return { x, width: total, cols, colX, rows, height: y, P, nCols };
}
/* Draws table rows. list: [{ row, y }] with y relative to the table top (rows may repeat, as headers). */
function drawTableRows(pc, T, list, x0, y0) {
  const P = T.P;
  const tb = P.borders || {};
  const nRows = T.rows.length;
  const indexOf = (row) => T.rows.indexOf(row);
  // Backgrounds and text first, borders on top.
  const edges = [];
  list.forEach(({ row, y }, li) => {
    const ri = indexOf(row);
    for (const cell of row.cells) {
      if (cell.merged) continue;
      let hgt = 0;
      for (let k = 0; k < cell.rowspan; k++) {
        const r = T.rows[ri + k];
        if (!r) break;
        if (k > 0 && !list.some((e) => e.row === r)) break;
        hgt += r.h;
      }
      const cx = x0 + T.x + cell.x, cy = y0 + y;
      const shd = cell.c.shd !== undefined && cell.c.shd !== null ? cell.c.shd : P.shd;
      if (shd) pc.fillRect(cx, cy, cell.w, hgt, shd);
      const L = cell.layout;
      let ty = cy + cell.mar.top;
      const free = hgt - cell.mar.top - cell.mar.bottom - L.height;
      if (cell.c.vAlign === 'center') ty += Math.max(0, free / 2);
      else if (cell.c.vAlign === 'bottom') ty += Math.max(0, free);
      L.draw(pc, cx + cell.mar.left, ty);
      const cb = cell.c.borders;
      const lastRow = ri + cell.rowspan - 1 >= nRows - 1 || li === list.length - 1;
      const firstRow = ri === 0 || li === 0;
      const pick = (own, outer, inner, isOuter) => (own !== undefined ? own : isOuter ? outer : inner);
      edges.push(
        [pick(cb.top, tb.top, tb.insideH, firstRow), cx, cy, cx + cell.w, cy],
        [pick(cb.bottom, tb.bottom, tb.insideH, lastRow), cx, cy + hgt, cx + cell.w, cy + hgt],
        [pick(cb.left, tb.left, tb.insideV, cell.c.col === 0), cx, cy, cx, cy + hgt],
        [pick(cb.right, tb.right, tb.insideV, cell.c.col + cell.c.span >= T.nCols), cx + cell.w, cy, cx + cell.w, cy + hgt],
      );
    }
  });
  for (const [b, x1, y1, x2, y2] of edges) strokeBorder(pc, b, x1, y1, x2, y2);
}

/* ---------- Pages ---------- */
class DocxPaginator {
  constructor(doc, store) {
    this.doc = doc;
    this.store = store;
    this.pages = [];
    this.page = null;
    this.storyCache = new Map();
    this.headerRefs = {};
    this.footerRefs = {};
    this.number = 0;
  }
  storyLayout(rid, width) {
    if (!rid) return null;
    const key = `${rid}|${width}`;
    if (!this.storyCache.has(key)) {
      const blocks = this.doc.story(rid);
      this.storyCache.set(key, blocks ? { blocks, layout: staticLayout(this.doc, this.store, blocks, width, {}) } : null);
    }
    return this.storyCache.get(key);
  }
  variantFor(sec, firstOfSection, number) {
    if (sec.titlePg && firstOfSection) return 'first';
    if (this.doc.evenOdd && number % 2 === 0) return 'even';
    return 'default';
  }
  run(sections) {
    sections.forEach((s, si) => {
      this.headerRefs = { ...this.headerRefs, ...s.headers };
      this.footerRefs = { ...this.footerRefs, ...s.footers };
      s.headerRefs = { ...this.headerRefs };
      s.footerRefs = { ...this.footerRefs };
      const continuous = si > 0 && s.type === 'continuous' && this.page && Math.abs(this.page.w - s.w) < 1;
      if (continuous) this.useSection(s);
      else {
        this.newPage(s, true);
        if ((s.type === 'evenPage' && this.page.number % 2 === 1) || (s.type === 'oddPage' && this.page.number % 2 === 0)) this.newPage(s, false);
      }
      this.placeBlocks(s.blocks);
    });
    // Endnotes go at the very end.
    if (this.doc.endnotes.length) {
      for (const note of this.doc.endnotes) this.placeBlocks(this.doc.noteBlocks(note));
    }
    return this.pages;
  }
  useSection(sec) {
    const p = this.page;
    p.sec2 = sec;
    this.sec = sec;
    this.setColumns(sec, this.y);
  }
  setColumns(sec, top) {
    const p = this.page;
    const cw = sec.w - sec.m.left - sec.m.right - (sec.m.gutter || 0);
    const n = sec.cols;
    const gap = n > 1 ? sec.colSpace : 0;
    const w = (cw - gap * (n - 1)) / n;
    this.cols = Array.from({ length: n }, (_, i) => ({ x: sec.m.left + (sec.m.gutter || 0) + i * (w + gap), width: w }));
    this.colIndex = 0;
    this.colTop = top;
    this.y = top;
    p.colTop = top;
  }
  get col() { return this.cols[this.colIndex]; }
  newPage(sec, sectionStart) {
    this.sec = sec;
    const restart = sectionStart && sec.pgStart != null;
    this.number = restart ? sec.pgStart : this.number + 1;
    const p = { w: sec.w, h: sec.h, sec, number: this.number, index: this.pages.length, back: [], ops: [], front: [], notes: [], noteH: 0, excl: [], firstOfSection: !!sectionStart };
    const cw = sec.w - sec.m.left - sec.m.right;
    p.variant = this.variantFor(sec, sectionStart, this.number);
    const hd = this.storyLayout(sec.headerRefs[p.variant] || (p.variant !== 'default' && p.variant !== 'first' ? sec.headerRefs.default : null), cw);
    const ft = this.storyLayout(sec.footerRefs[p.variant] || (p.variant !== 'default' && p.variant !== 'first' ? sec.footerRefs.default : null), cw);
    p.headerRid = sec.headerRefs[p.variant] || (p.variant === 'even' ? sec.headerRefs.default : null);
    p.footerRid = sec.footerRefs[p.variant] || (p.variant === 'even' ? sec.footerRefs.default : null);
    p.top = Math.max(sec.m.top, sec.m.header + (hd ? hd.layout.height : 0));
    p.bottom = Math.min(sec.h - sec.m.bottom, sec.h - sec.m.footer - (ft ? ft.layout.height : 0));
    if (p.bottom - p.top < 72) p.bottom = Math.max(p.top + 72, sec.h - sec.m.bottom);
    this.pages.push(p);
    this.page = p;
    this.atTop = true;
    this.natural = false;
    this.setColumns(sec, p.top);
  }
  /* Moves to the next column, or a new page. natural: the break happened because the page was full. */
  advance(natural) {
    if (this.colIndex < this.cols.length - 1) {
      this.colIndex++;
      this.y = this.colTop;
    } else this.newPage(this.sec, false);
    this.atTop = true;
    this.natural = natural;
  }
  get bottom() { return this.page.bottom - this.page.noteH; }
  placeBlocks(blocks) {
    prepareFlow(blocks, this.doc);
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind === 'p') this.placePara(b, blocks[i + 1]);
      else if (b.kind === 'tbl') this.placeTable(b);
    }
  }
  /* Room taken by footnotes referenced in a line, if they aren't on this page yet. */
  notesFor(line) {
    const out = [];
    for (const it of line.items) if (it.p && it.p.noteRef && !it.p.noteRef.endnote) out.push(it.p.noteRef);
    return out;
  }
  noteLayout(note) {
    if (!note._layout) note._layout = staticLayout(this.doc, this.store, this.doc.noteBlocks(note), this.col.width, {});
    return note._layout;
  }
  exclusionsBox(paraTop, col, estH) {
    const ex = this.page.excl;
    if (!ex.length) return null;
    return (index, offset) => {
      const y = paraTop + offset;
      let minX = -1e9, maxX = 1e9;
      for (const r of ex) {
        if (y >= r.y1 || y + estH <= r.y0) continue;
        if (r.wrap === 'topandbottom') return { skip: r.y1 - y };
        const center = (r.x0 + r.x1) / 2 - col.x;
        if (center < col.width / 2) minX = Math.max(minX, r.x1 - col.x);
        else maxX = Math.min(maxX, r.x0 - col.x);
      }
      if (maxX - minX < 36) return { skip: Math.max(2, Math.min(...ex.filter((r) => y < r.y1 && y + estH > r.y0).map((r) => r.y1 - y))) };
      return { minX, maxX };
    };
  }
  placeFloats(b, paraTop) {
    const col = this.col;
    for (const f of b.floats) {
      const pos = floatBox(f, this.page, paraTop, col.x, col.width);
      const { item, w, h: hgt } = f;
      const op = (pc) => drawItem(pc, this.doc, this.store, item, pos.x, pos.y, w, hgt);
      (f.behind ? this.page.back : this.page.front).push(op);
      if (f.wrap !== 'none' && !f.behind) {
        const [dT, dB, dL, dR] = f.dist;
        this.page.excl.push({ x0: pos.x - dL, x1: pos.x + w + dR, y0: pos.y - dT, y1: pos.y + hgt + dB, wrap: f.wrap });
      }
    }
  }
  placePara(b, next) {
    const f = b._flags;
    const g = paraGeo(b);
    if (g.pageBreakBefore && !this.atTop) this.advance(false);
    // At the top of a page "space before" only counts on the document's first page (as in LibreOffice's Word mode).
    let before = this.atTop ? (this.pages.length === 1 && this.colIndex === 0 ? f.ownBefore : 0) : f.before;
    const est = (b.markFont.size || 11) * 1.2;
    const lay = () => layoutPara(this.doc, b, this.col.width, { lineBox: this.exclusionsBox(this.y + before + borderExt(g, f).top, this.col, est) });
    let L = lay();
    const ext = borderExt(g, f);
    const total = ext.top + linesHeight(L.lines) + ext.bottom;
    const pageRoom = this.page.bottom - this.page.top;
    // Keep with next / keep lines together: move the paragraph to the next page if needed.
    if (!this.atTop) {
      let need = before + total;
      if (g.keepNext && next) need += (next.kind === 'p' ? paraGeo(next).before + (next.markFont.size || 11) * 1.3 : 24);
      const fitsAll = this.y + before + total <= this.bottom;
      if ((g.keepNext && next && this.y + need > this.bottom && need <= pageRoom) || (g.keepLines && !fitsAll && total <= pageRoom)) {
        this.advance(true);
        before = 0;
        L = lay();
      }
    }
    this.y += before;
    this.placeFloats(b, this.y);
    const lines = L.lines;
    let i = 0;
    let first = true;
    let brokeAway = false;
    while (i < lines.length) {
      const topExt = first ? ext.top : 0;
      let y = this.y + topExt;
      let k = i;
      let noteAdd = 0;
      const notesHere = [];
      while (k < lines.length) {
        const ln = lines[k];
        const notes = this.notesFor(ln).filter((n) => !this.page.notes.includes(n) && !notesHere.includes(n));
        const addH = notes.reduce((s, n) => s + this.noteLayout(n).height, 0) + (notes.length && !this.page.notes.length && !notesHere.length ? 12 : 0);
        const lastLine = k === lines.length - 1;
        const need = ln.height + (lastLine ? ext.bottom : 0);
        if (y + need > this.bottom - noteAdd - addH + 0.01) break;
        y += ln.height;
        noteAdd += addH;
        notesHere.push(...notes);
        k++;
        if (ln.end === 'page' || ln.end === 'column') break;
      }
      const n = lines.length;
      if (k < n && !(lines[k - 1] && (lines[k - 1].end === 'page' || lines[k - 1].end === 'column'))) {
        // Widow and orphan control: never leave a single line of a paragraph alone.
        if (g.widow && n > 1) {
          if (i === 0 && k === 1 && !this.atTop) k = 0;
          else if (n - k === 1 && k - i >= 2) k -= 1;
        }
        if (k === i) {
          if (this.atTop) k = i + 1;
          else { this.advance(true); first = true; continue; }
        }
      }
      // Recount the footnotes for the lines that stay.
      const kept = [];
      for (let j = i; j < k; j++) for (const nt of this.notesFor(lines[j])) if (!this.page.notes.includes(nt) && !kept.includes(nt)) kept.push(nt);
      for (const nt of kept) { if (!this.page.notes.length) this.page.noteH += 12; this.page.notes.push(nt); this.page.noteH += this.noteLayout(nt).height; }
      const last = k >= n;
      const yy = this.y, x = this.col.x;
      const i0 = i, i1 = k;
      const flags = { top: first && f.top, bottom: last && f.bottom, between: last && f.between };
      this.page.ops.push((pc) => drawParaChunk(pc, L, i0, i1, x, yy, flags));
      let hgt = topExt;
      for (let j = i0; j < i1; j++) hgt += lines[j].height;
      if (last) hgt += ext.bottom;
      this.y += hgt;
      this.atTop = false;
      i = k;
      first = false;
      const brk = lines[k - 1] && lines[k - 1].end;
      if (!last) this.advance(!(brk === 'page' || brk === 'column'));
      else if (brk === 'page' || brk === 'column') { this.advance(false); brokeAway = true; }
    }
    // A paragraph that ends in a page break leaves its "space after" on the page before.
    if (!brokeAway) this.y += f.after;
  }
  placeTable(t) {
    const col = this.col;
    const T = layoutTable(this.doc, this.store, t, col.width, { top: true });
    const headers = [];
    for (const r of T.rows) { if (r.header) headers.push(r); else break; }
    let frag = [];
    let fy = this.y;
    const flush = () => {
      if (!frag.length) return;
      const list = frag.slice();
      const x = this.col.x, y0 = fy;
      this.page.ops.push((pc) => drawTableRows(pc, T, list, x, y0));
      frag = [];
    };
    let rel = 0;
    let r = 0;
    while (r < T.rows.length) {
      // Rows joined by a vertical merge stay together.
      let end = r;
      for (const cell of T.rows[r].cells) if (!cell.merged && cell.rowspan > 1) end = Math.max(end, r + cell.rowspan - 1);
      for (let k = r; k <= end; k++) for (const cell of T.rows[k].cells) if (!cell.merged && cell.rowspan > 1) end = Math.max(end, k + cell.rowspan - 1);
      end = Math.min(end, T.rows.length - 1);
      let gh = 0;
      for (let k = r; k <= end; k++) gh += T.rows[k].h;
      const onlyHeaders = frag.length > 0 && frag.every((e) => e.row.header);
      if (this.y + gh > this.bottom + 0.01 && (!this.atTop || frag.length) && !(onlyHeaders && frag.length === headers.length && this.atTop)) {
        if (onlyHeaders) frag = [];
        flush();
        this.advance(true);
        fy = this.y;
        rel = 0;
        // Header rows repeat at the top of each new page.
        if (r >= headers.length) for (const hr of headers) { frag.push({ row: hr, y: rel }); rel += hr.h; this.y += hr.h; }
      }
      for (let k = r; k <= end; k++) { frag.push({ row: T.rows[k], y: rel }); rel += T.rows[k].h; this.y += T.rows[k].h; }
      this.atTop = false;
      r = end + 1;
    }
    flush();
  }
}

/* ---------- The whole conversion ---------- */
async function docxToPdf(bytes, progress) {
  const doc = new DocxDoc(bytes);
  if (progress) await progress.update(null, null, 'Reading the document…');
  const sections = doc.sectionsAndBlocks();
  const out = await newDoc();
  const store = new ImageStore(out);
  doc.store = store;
  if (progress) await progress.update(null, null, 'Laying out pages…');
  const pager = new DocxPaginator(doc, store);
  const pages = pager.run(sections);
  // Pictures are embedded once, before drawing.
  for (const img of collectImages(doc, sections, pager)) await store.get(img);
  const fonts = new PdfFonts(out);
  const total = pages.length;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const page = out.addPage([p.w, p.h]);
    const pc = new PCanvas(out, page, fonts);
    if (doc.pageColor) pc.fillRect(0, 0, p.w, p.h, doc.pageColor);
    for (const op of p.back) op(pc);
    const sec = p.sec;
    const cw = sec.w - sec.m.left - sec.m.right;
    const ctx = { page: p.number, pages: total };
    for (const [rid, isHeader] of [[p.headerRid, true], [p.footerRid, false]]) {
      if (!rid) continue;
      const blocks = doc.story(rid);
      if (!blocks) continue;
      const L = staticLayout(doc, store, blocks, cw, ctx);
      const y = isHeader ? sec.m.header : sec.h - sec.m.footer - L.height;
      L.draw(pc, sec.m.left, y);
      for (const fl of L.floats) {
        const pos = floatBox(fl.f, p, y + fl.y, sec.m.left, cw);
        drawItem(pc, doc, store, fl.f.item, pos.x, pos.y, fl.f.w, fl.f.h);
      }
    }
    for (const op of p.ops) op(pc);
    if (p.notes.length) {
      // Footnotes sit at the bottom of the text area, under a short rule.
      let y = p.bottom - p.noteH;
      pc.strokeLine(sec.m.left, y + 6, sec.m.left + 144, y + 6, 0.5, [0, 0, 0]);
      y += 12;
      for (const n of p.notes) { const L = n._layout; L.draw(pc, sec.m.left, y); y += L.height; }
    }
    for (const op of p.front) op(pc);
    pc.finish();
    if (progress) await progress.update(i + 1, total, `Drawing page ${i + 1} of ${total}`);
  }
  const notes = [];
  if (store.failed) notes.push(`${plural(store.failed, 'picture')} in a format browsers can't draw (like EMF) ${store.failed === 1 ? 'is' : 'are'} shown as a gray box`);
  if (doc.unsupported.has('chart')) notes.push('charts are shown as gray boxes');
  const pdf = await out.save({ useObjectStreams: true, addDefaultPage: false });
  return { pdf, pages: total, notes };
}
/* Every picture the document uses (body, headers, footers, notes, text boxes). */
function collectImages(doc, sections, pager) {
  const out = new Map();
  const walkItem = (item) => {
    if (!item) return;
    if (item.kind === 'image' && item.img) out.set(item.img.name, item.img);
    if (item.kind === 'group') for (const c of item.children) walkItem(c.item);
    if (item.kind === 'shape' && item.blocks) walkBlocks(item.blocks);
    if (item.kind === 'shape' && item.fill && item.fill.img) out.set(item.fill.img.name, item.fill.img);
  };
  const walkBlocks = (blocks) => {
    for (const b of blocks || []) {
      if (b.kind === 'p') {
        for (const p of b.pieces) if (p.box) walkItem(p.box.item);
        for (const f of b.floats) walkItem(f.item);
      } else if (b.kind === 'tbl') for (const r of b.rows) for (const c of r.cells) walkBlocks(c.blocks);
    }
  };
  for (const s of sections) walkBlocks(s.blocks);
  for (const v of pager.storyCache.values()) if (v) walkBlocks(v.blocks);
  for (const n of doc.notes.values()) if (n.blocks) walkBlocks(n.blocks);
  return [...out.values()];
}
