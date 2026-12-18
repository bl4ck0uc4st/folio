/* ---------- Excel (and CSV) to PDF ---------- */
const PAPER = { 1: [612, 792], 3: [792, 1224], 5: [612, 1008], 8: [841.89, 1190.55], 9: [595.28, 841.89], 11: [419.53, 595.28], 13: [515.91, 728.5] };
const colIndex = (letters) => { let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
function parseRef(ref) {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(String(ref).trim().toUpperCase());
  return m ? { c: colIndex(m[1]), r: parseInt(m[2], 10) - 1 } : null;
}
function parseRange(ref) {
  const [a, b] = String(ref).split(':');
  const A = parseRef(a), B = parseRef(b || a);
  if (!A || !B) return null;
  return { r0: Math.min(A.r, B.r), c0: Math.min(A.c, B.c), r1: Math.max(A.r, B.r), c1: Math.max(A.c, B.c) };
}

class XlsxBook {
  constructor(bytes) {
    this.pkg = new OfficePackage(bytes);
    const main = this.pkg.relByType('', '/officeDocument');
    this.main = main ? main.target : 'xl/workbook.xml';
    const wb = this.pkg.xml(this.main);
    if (!wb) throw new Error("This doesn't look like an Excel workbook.");
    const root = wb.documentElement;
    const rels = this.pkg.rels(this.main);
    const rid = (el) => { for (const a of el.attributes) if (a.localName === 'id' && /relationships/.test(a.namespaceURI || '')) return a.value; return null; };
    this.date1904 = ['1', 'true'].includes(at(kid(root, 'workbookPr'), 'date1904'));
    this.sheets = kids(kid(root, 'sheets'), 'sheet').map((s, i) => {
      const r = rels.get(rid(s));
      return { name: at(s, 'name') || `Sheet${i + 1}`, index: i, path: r && !r.external ? r.target : null, hidden: (at(s, 'state') || 'visible') !== 'visible' };
    }).filter((s) => s.path && this.pkg.has(s.path));
    this.names = kids(kid(root, 'definedNames'), 'definedName').map((d) => ({ name: at(d, 'name'), sheet: at(d, 'localSheetId'), ref: d.textContent }));
    const rel = (t) => { const r = this.pkg.relByType(this.main, t); return r ? r.target : null; };
    this.theme = readTheme(this.pkg, rel('/theme'));
    this.strings = this.readStrings(rel('/sharedStrings'));
    this.readStyles(rel('/styles'));
  }
  color(el) {
    if (!el) return null;
    if (at(el, 'auto') === '1') return null;
    let rgb = null;
    const v = at(el, 'rgb');
    if (v) rgb = hexToRgb(v.length === 8 ? v.slice(2) : v);
    else if (at(el, 'theme') != null) {
      const names = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
      rgb = (this.theme.colors[names[numAt(el, 'theme', 1)]] || [0, 0, 0]).slice();
    } else if (at(el, 'indexed') != null) {
      const i = numAt(el, 'indexed', 64);
      rgb = i === 64 ? null : EXCEL_INDEXED[i] ? EXCEL_INDEXED[i].slice() : null;
    }
    const tint = numAt(el, 'tint', 0);
    if (rgb && tint) {
      const hsl = rgbToHsl(rgb);
      hsl[2] = tint < 0 ? hsl[2] * (1 + tint) : hsl[2] * (1 - tint) + tint;
      rgb = hslToRgb(hsl);
    }
    return rgb;
  }
  readStrings(path) {
    const doc = path && this.pkg.xml(path);
    if (!doc) return [];
    return kids(doc.documentElement, 'si').map((si) => this.richText(si));
  }
  /* A string item: plain text, or runs with their own fonts. */
  richText(si) {
    const runs = kids(si, 'r');
    if (!runs.length) { const t = kid(si, 't'); return t ? t.textContent : ''; }
    return { runs: runs.map((r) => ({ text: (kid(r, 't') || {}).textContent || '', font: kid(r, 'rPr') ? this.font(kid(r, 'rPr')) : null })) };
  }
  font(el) {
    const v = (n) => kid(el, n);
    const on = (n) => { const e = v(n); return !!e && at(e, 'val') !== '0' && at(e, 'val') !== 'false'; };
    const name = at(v('name') || v('rFont'), 'val') || null;
    const u = v('u');
    return {
      name: name === 'Calibri Light' || name === 'Calibri' || !name ? name : name,
      size: numAt(v('sz'), 'val', null), bold: on('b'), italic: on('i'), strike: on('strike') ? 'single' : null,
      underline: u ? (/double/.test(at(u, 'val') || '') ? 'double' : 'single') : null,
      color: this.color(v('color')),
      vert: at(v('vertAlign'), 'val') === 'superscript' ? 'superscript' : at(v('vertAlign'), 'val') === 'subscript' ? 'subscript' : null,
    };
  }
  readStyles(path) {
    const doc = path && this.pkg.xml(path);
    const root = doc ? doc.documentElement : null;
    this.numFmts = {};
    for (const n of kids(kid(root, 'numFmts'), 'numFmt')) this.numFmts[at(n, 'numFmtId')] = at(n, 'formatCode');
    this.fonts = kids(kid(root, 'fonts'), 'font').map((f) => this.font(f));
    if (!this.fonts.length) this.fonts = [{ name: 'Calibri', size: 11 }];
    const minor = this.theme.minor || 'Calibri';
    for (const f of this.fonts) { if (!f.name) f.name = minor; if (!f.size) f.size = 11; }
    this.fills = kids(kid(root, 'fills'), 'fill').map((f) => {
      const p = kid(f, 'patternFill');
      if (p) {
        const type = at(p, 'patternType') || 'none';
        if (type === 'none') return null;
        const fg = this.color(kid(p, 'fgColor')), bg = this.color(kid(p, 'bgColor'));
        if (type === 'solid') return fg || [0, 0, 0];
        const k = /gray125|lightGray/.test(type) ? 0.25 : /gray0625/.test(type) ? 0.12 : /mediumGray/.test(type) ? 0.5 : /darkGray/.test(type) ? 0.75 : 0.5;
        const b = bg || [1, 1, 1], c = fg || [0, 0, 0];
        return c.map((x, i) => x * k + b[i] * (1 - k));
      }
      const g = kid(f, 'gradientFill');
      if (g) { const stops = kids(g, 'stop'); return stops.length ? this.color(kid(stops[0], 'color')) : null; }
      return null;
    });
    const side = (b, n) => {
      const e = kid(b, n);
      const s = e && at(e, 'style');
      if (!s || s === 'none') return null;
      const width = /thick/.test(s) ? 2.25 : /medium/.test(s) ? 1.5 : s === 'hair' ? 0.4 : 0.75;
      return { width, color: this.color(kid(e, 'color')) || [0, 0, 0], dash: /dash|dot/i.test(s) ? (/dot/i.test(s) ? [1, 1.5] : [3, 2]) : null, double: s === 'double' };
    };
    this.borders = kids(kid(root, 'borders'), 'border').map((b) => ({ left: side(b, 'left') || side(b, 'start'), right: side(b, 'right') || side(b, 'end'), top: side(b, 'top'), bottom: side(b, 'bottom') }));
    this.xfs = kids(kid(root, 'cellXfs'), 'xf').map((x) => {
      const al = kid(x, 'alignment');
      const fmtId = at(x, 'numFmtId') || '0';
      return {
        fmt: this.numFmts[fmtId] || BUILTIN_NUMFMTS[fmtId] || 'General',
        font: this.fonts[numAt(x, 'fontId', 0)] || this.fonts[0],
        fill: this.fills[numAt(x, 'fillId', 0)] || null,
        border: this.borders[numAt(x, 'borderId', 0)] || {},
        h: at(al, 'horizontal') || 'general', v: at(al, 'vertical') || 'bottom', wrap: ['1', 'true'].includes(at(al, 'wrapText')),
        indent: numAt(al, 'indent', 0), rot: numAt(al, 'textRotation', 0), shrink: ['1', 'true'].includes(at(al, 'shrinkToFit')),
      };
    });
    if (!this.xfs.length) this.xfs = [{ fmt: 'General', font: this.fonts[0], fill: null, border: {}, h: 'general', v: 'bottom' }];
    // Excel measures columns in widths of the default font's digits.
    const f0 = fontSpec({ name: this.fonts[0].name, size: this.fonts[0].size });
    this.mdw = Math.max(5, Math.round((textWidth('0', f0) * 96) / 72));
  }
  /* One worksheet: its cells and how it prints. */
  sheet(info) {
    const doc = this.pkg.xml(info.path);
    if (!doc) return null;
    const root = doc.documentElement;
    const S = { name: info.name, cells: new Map(), maxR: -1, maxC: -1, colW: [], rowH: [], hiddenR: new Set(), hiddenC: new Set(), merges: [], path: info.path };
    const fmtPr = kid(root, 'sheetFormatPr');
    const pxToPt = (px) => px * 0.75;
    const mdw = this.mdw;
    const colPx = (w) => Math.trunc(((256 * w + Math.trunc(128 / mdw)) / 256) * mdw);
    S.defColW = pxToPt(at(fmtPr, 'defaultColWidth') != null ? colPx(numAt(fmtPr, 'defaultColWidth', 8.43)) : numAt(fmtPr, 'baseColWidth', 8) * mdw + 8);
    S.defRowH = numAt(fmtPr, 'defaultRowHeight', Math.round(this.fonts[0].size * 1.36 * 4) / 4) || 15;
    for (const c of kids(kid(root, 'cols'), 'col')) {
      const min = numAt(c, 'min', 1) - 1, max = Math.min(numAt(c, 'max', 1) - 1, 16383);
      const hidden = ['1', 'true'].includes(at(c, 'hidden'));
      const w = at(c, 'width') != null ? pxToPt(colPx(numAt(c, 'width', 8.43))) : S.defColW;
      for (let k = min; k <= max && k < min + 2000; k++) { S.colW[k] = w; if (hidden || w <= 0) S.hiddenC.add(k); }
    }
    for (const row of kids(kid(root, 'sheetData'), 'row')) {
      const r = numAt(row, 'r', 0) - 1;
      if (r < 0) continue;
      if (at(row, 'ht') != null) S.rowH[r] = numAt(row, 'ht', S.defRowH);
      if (['1', 'true'].includes(at(row, 'hidden'))) S.hiddenR.add(r);
      const rowStyle = at(row, 'customFormat') === '1' ? numAt(row, 's', 0) : null;
      let ci = -1;
      for (const c of kids(row, 'c')) {
        const ref = at(c, 'r');
        const p = ref ? parseRef(ref) : null;
        ci = p ? p.c : ci + 1;
        const t = at(c, 't') || 'n';
        const s = at(c, 's') != null ? numAt(c, 's', 0) : rowStyle ?? 0;
        const vEl = kid(c, 'v');
        let v = null;
        if (t === 's') v = vEl ? this.strings[parseInt(vEl.textContent, 10)] ?? '' : null;
        else if (t === 'inlineStr') v = kid(c, 'is') ? this.richText(kid(c, 'is')) : null;
        else if (t === 'str') v = vEl ? vEl.textContent : null;
        else if (t === 'b') v = vEl ? vEl.textContent === '1' : null;
        else if (t === 'e') v = vEl ? vEl.textContent : null;
        else if (t === 'd') v = vEl ? dateToSerial(new Date(vEl.textContent), this.date1904) : null;
        else v = vEl && vEl.textContent !== '' ? parseFloat(vEl.textContent) : null;
        const xf = this.xfs[s] || this.xfs[0];
        if (v == null && !xf.fill && !(xf.border && (xf.border.left || xf.border.right || xf.border.top || xf.border.bottom))) continue;
        if (!S.cells.has(r)) S.cells.set(r, new Map());
        S.cells.get(r).set(ci, { v, t, xf });
        S.maxR = Math.max(S.maxR, r);
        S.maxC = Math.max(S.maxC, ci);
      }
    }
    for (const m of kids(kid(root, 'mergeCells'), 'mergeCell')) { const g = parseRange(at(m, 'ref')); if (g) S.merges.push(g); }
    const po = kid(root, 'printOptions');
    S.gridLines = ['1', 'true'].includes(at(po, 'gridLines'));
    S.hCenter = ['1', 'true'].includes(at(po, 'horizontalCentered'));
    const pm = kid(root, 'pageMargins');
    S.margins = { l: numAt(pm, 'left', 0.7) * 72, r: numAt(pm, 'right', 0.7) * 72, t: numAt(pm, 'top', 0.75) * 72, b: numAt(pm, 'bottom', 0.75) * 72, h: numAt(pm, 'header', 0.3) * 72, f: numAt(pm, 'footer', 0.3) * 72 };
    const ps = kid(root, 'pageSetup');
    S.paper = PAPER[numAt(ps, 'paperSize', 1)] || PAPER[1];
    S.landscape = at(ps, 'orientation') === 'landscape';
    S.scale = numAt(ps, 'scale', 100) / 100;
    S.fitToPage = ['1', 'true'].includes(at(xpath(root, 'sheetPr', 'pageSetUpPr'), 'fitToPage'));
    S.fitW = numAt(ps, 'fitToWidth', 1);
    S.fitH = numAt(ps, 'fitToHeight', 1);
    S.rowBreaks = new Set(kids(kid(root, 'rowBreaks'), 'brk').map((b) => numAt(b, 'id', 0)));
    const hf = kid(root, 'headerFooter');
    S.header = hf && kid(hf, 'oddHeader') ? kid(hf, 'oddHeader').textContent : '';
    S.footer = hf && kid(hf, 'oddFooter') ? kid(hf, 'oddFooter').textContent : '';
    // Print area and rows repeated at the top of each page.
    const local = this.names.filter((n) => n.sheet === String(info.index));
    const pa = local.find((n) => n.name === '_xlnm.Print_Area');
    if (pa) { const g = parseRange(pa.ref.split(',')[0].replace(/^.*!/, '')); if (g) S.area = g; }
    const pt = local.find((n) => n.name === '_xlnm.Print_Titles');
    if (pt) { const m = pt.ref.match(/\$(\d+):\$(\d+)/); if (m) S.titleRows = [parseInt(m[1], 10) - 1, parseInt(m[2], 10) - 1]; }
    // Pictures and shapes.
    const dr = kid(root, 'drawing');
    if (dr) { const rel = this.pkg.rels(info.path).get([...dr.attributes].find((a) => a.localName === 'id').value); if (rel) S.drawingPath = rel.target; }
    return S;
  }
}

/* CSV as a one-sheet workbook. */
function csvSheet(bytes, name) {
  let text = new TextDecoder('utf-8').decode(bytes);
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t', '|'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const font = { name: 'Calibri', size: 11 };
  const xf = { fmt: 'General', font, fill: null, border: {}, h: 'general', v: 'bottom' };
  const S = { name, cells: new Map(), maxR: -1, maxC: -1, colW: [], rowH: [], hiddenR: new Set(), hiddenC: new Set(), merges: [], defColW: 48, defRowH: 15, margins: { l: 50.4, r: 50.4, t: 54, b: 54, h: 21.6, f: 21.6 }, paper: PAPER[1], scale: 1, rowBreaks: new Set(), header: '', footer: '' };
  const f = fontSpec(font);
  rows.forEach((cells, r) => cells.forEach((raw, c) => {
    const t = raw.trim();
    if (!t) return;
    const num = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t.replace(/,/g, '')) && !/^0\d/.test(t) ? parseFloat(t.replace(/,/g, '')) : null;
    if (!S.cells.has(r)) S.cells.set(r, new Map());
    S.cells.get(r).set(c, { v: num != null ? num : raw, t: num != null ? 'n' : 's', xf });
    S.maxR = Math.max(S.maxR, r); S.maxC = Math.max(S.maxC, c);
    // Columns as wide as their longest entry, within reason.
    S.colW[c] = Math.min(300, Math.max(S.colW[c] || 48, textWidth(winNormalize(raw), f) + 8));
  }));
  return S;
}

/* Text and alignment of one cell. */
function cellDisplay(cell, book) {
  const xf = cell.xf;
  const v = cell.v;
  let text = '', color = null, fill = null;
  if (v && typeof v === 'object' && v.runs) text = v.runs.map((r) => r.text).join('');
  else if (cell.t === 'e') text = String(v);
  else { const r = formatValue(v, xf.fmt, { date1904: book && book.date1904 }); text = r.text; color = r.color; fill = r.fill; }
  let h = xf.h;
  if (h === 'general') h = typeof v === 'number' ? 'right' : typeof v === 'boolean' || cell.t === 'e' ? 'center' : 'left';
  return { text, color, fill, h, runs: v && typeof v === 'object' && v.runs ? v.runs : null };
}

/* Lays the sheet out on pages and returns drawing operations per page. opts: { fit: 'width'|'none', grid: bool } */
function sheetPages(S, book, opts) {
  const area = S.area || { r0: 0, c0: 0, r1: S.maxR, c1: S.maxC };
  // Merged areas and picture-only sheets still need room.
  if (area.r1 < 0 || area.c1 < 0) return [];
  const colW = (c) => (S.hiddenC.has(c) ? 0 : S.colW[c] ?? S.defColW);
  const cellAt = (r, c) => (S.cells.get(r) || new Map()).get(c);
  // Rows whose wrapped text needs more room than the default height grow (unless the file set the height).
  const rowH = (r) => {
    if (S.hiddenR.has(r)) return 0;
    if (S.rowH[r] != null) return S.rowH[r];
    let h = S.defRowH;
    const row = S.cells.get(r);
    if (row) for (const [c, cell] of row) {
      const font = cell.xf.font;
      if (font.size && font.size > 11) h = Math.max(h, font.size * 1.36);
      if (cell.xf.wrap && cell.v != null) {
        const d = cellDisplay(cell, book);
        const f = fontSpec({ name: font.name, size: font.size, bold: font.bold, italic: font.italic });
        const items = measurePieces([{ text: d.text, font: { name: font.name, size: font.size, bold: font.bold, italic: font.italic } }]);
        const lines = breakLines(items, { width: Math.max(4, colW(c) - 4), left: 0, firstLine: 0 });
        h = Math.max(h, lines.length * f.size * f.lh + 3);
      }
    }
    return h;
  };
  const cols = [], rows = [];
  for (let c = area.c0; c <= area.c1; c++) cols.push({ c, w: colW(c) });
  for (let r = area.r0; r <= area.r1; r++) rows.push({ r, h: rowH(r) });
  const [pw0, ph0] = S.paper;
  const [PW, PH] = S.landscape ? [ph0, pw0] : [pw0, ph0];
  const m = S.margins;
  const availW = PW - m.l - m.r, availH = PH - m.t - m.b;
  const totalW = cols.reduce((s, c) => s + c.w, 0), totalH = rows.reduce((s, r) => s + r.h, 0);
  let scale = S.scale || 1;
  if (opts.fit === 'width') scale = Math.min(1, availW / Math.max(1, totalW));
  else if (S.fitToPage) {
    const kw = S.fitW > 0 ? (availW * S.fitW) / Math.max(1, totalW) : 1, kh = S.fitH > 0 ? (availH * S.fitH) / Math.max(1, totalH) : 1;
    scale = Math.min(1, kw, kh);
  }
  scale = clamp(scale, 0.1, 4);
  // Columns into page-wide bands, rows into page-high bands.
  const bands = (list, size, avail, breaks) => {
    const out = [];
    let cur = [], used = 0;
    for (const it of list) {
      const s = it[size] * scale;
      if (cur.length && (used + s > avail + 0.01 || (breaks && breaks.has(it.r)))) { out.push(cur); cur = []; used = 0; }
      cur.push(it); used += s;
      if (breaks && breaks.has(it.r + 1) && false) { out.push(cur); cur = []; used = 0; }
    }
    if (cur.length) out.push(cur);
    return out;
  };
  const brk = new Set([...S.rowBreaks].map((id) => id)); // a break after row id (1-based) starts a new page at row id (0-based)
  const colBands = bands(cols, 'w', availW, null);
  const titleRows = S.titleRows ? rows.filter((x) => x.r >= S.titleRows[0] && x.r <= S.titleRows[1]) : [];
  const titleH = titleRows.reduce((s, x) => s + x.h, 0) * scale;
  const bodyRows = rows.filter((x) => !titleRows.includes(x));
  const rowBands = bands(bodyRows, 'h', availH - titleH, brk);
  const pages = [];
  for (const cb of colBands) for (const rb of rowBands) {
    const prefix = titleRows.length && rb[0] && rb[0].r > titleRows[titleRows.length - 1].r ? titleRows : [];
    pages.push({ cols: cb, rows: [...prefix, ...rb], w: PW, h: PH });
  }
  // Skip pages with nothing on them (bands of empty cells).
  const hasContent = (p) => p.rows.some((x) => p.cols.some((c) => { const cell = cellAt(x.r, c.c); return cell && (cell.v != null || cell.xf.fill || cell.xf.border.left || cell.xf.border.top || cell.xf.border.right || cell.xf.border.bottom); }));
  const out = pages.filter(hasContent);
  return out.map((p) => ({ ...p, scale, draw: (pc, pageNo, pageCount) => drawSheetPage(pc, S, book, p, scale, opts, pageNo, pageCount) }));
}

function drawSheetPage(pc, S, book, P, scale, opts, pageNo, pageCount) {
  const m = S.margins;
  const W = P.cols.reduce((s, c) => s + c.w, 0) * scale;
  const ox = S.hCenter ? (P.w - W) / 2 : m.l, oy = m.t;
  const xOf = new Map(), yOf = new Map();
  let x = 0;
  for (const c of P.cols) { xOf.set(c.c, x); x += c.w; }
  let y = 0;
  for (const r of P.rows) { yOf.set(r.r, y); y += r.h; }
  const totalW = x, totalH = y;
  const cellAt = (r, c) => (S.cells.get(r) || new Map()).get(c);
  const mergeAt = (r, c) => S.merges.find((g) => r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1);
  pc.save();
  pc.translate(ox, oy);
  pc.transform(scale, 0, 0, scale, 0, 0);
  // Fills, then gridlines, then text, then borders.
  const boxes = [];
  for (const rr of P.rows) for (const cc of P.cols) {
    const g = mergeAt(rr.r, cc.c);
    if (g && (g.r0 !== rr.r || g.c0 !== cc.c)) {
      // A merge that starts off this page still draws once, at its first visible cell.
      const firstR = P.rows.find((x2) => x2.r >= g.r0 && x2.r <= g.r1), firstC = P.cols.find((x2) => x2.c >= g.c0 && x2.c <= g.c1);
      if (!(firstR && firstC && firstR.r === rr.r && firstC.c === cc.c)) continue;
    }
    const cell = cellAt(g ? g.r0 : rr.r, g ? g.c0 : cc.c);
    let w = cc.w, h = rr.h;
    if (g) {
      w = P.cols.filter((x2) => x2.c >= cc.c && x2.c <= g.c1).reduce((s, x2) => s + x2.w, 0);
      h = P.rows.filter((x2) => x2.r >= rr.r && x2.r <= g.r1).reduce((s, x2) => s + x2.h, 0);
    }
    boxes.push({ r: rr.r, c: cc.c, x: xOf.get(cc.c), y: yOf.get(rr.r), w, h, cell, merged: !!g, g });
  }
  for (const b of boxes) if (b.cell && b.cell.xf.fill) pc.fillRect(b.x, b.y, b.w, b.h, b.cell.xf.fill);
  if (opts.grid || S.gridLines) {
    pc.save();
    pc.strokeColor([0.82, 0.82, 0.82]);
    pc.lineWidth(0.5 / scale);
    for (const b of boxes) { pc.rectPath(b.x, b.y, b.w, b.h); }
    pc.stroke();
    pc.restore();
  }
  // Text. Text that doesn't fit spills into empty neighbours, as on screen.
  const occupied = (r, c) => { const cell = cellAt(r, c); return (cell && cell.v != null && cell.v !== '') || !!mergeAt(r, c); };
  for (const b of boxes) {
    const cell = b.cell;
    if (!cell || cell.v == null || cell.v === '') continue;
    const xf = cell.xf;
    const d = cellDisplay(cell, book);
    if (!d.text) continue;
    const baseFont = { name: xf.font.name, size: xf.font.size, bold: xf.font.bold, italic: xf.font.italic, underline: xf.font.underline, strike: xf.font.strike, vert: xf.font.vert, color: d.color || xf.font.color || [0, 0, 0] };
    const pieces = d.runs ? d.runs.filter((r) => r.text).map((r) => ({ text: r.text, font: { ...baseFont, ...(r.font ? Object.fromEntries(Object.entries(r.font).filter(([, v]) => v != null && v !== false)) : {}), color: (r.font && r.font.color) || baseFont.color } })) : [{ text: d.text, font: baseFont }];
    const pad = 2 + (Number.isFinite(xf.indent) ? xf.indent : 0) * 9;
    const items = measurePieces(pieces);
    let lines, left = b.x, width = b.w;
    if (xf.wrap) lines = breakLines(items, { width: Math.max(4, b.w - pad - 2), left: 0, firstLine: 0, align: d.h === 'center' || d.h === 'centerContinuous' ? 'center' : d.h === 'right' ? 'right' : d.h === 'justify' ? 'justify' : 'left' });
    else {
      lines = breakLines(items, { width: 1e6, left: 0, firstLine: 0 });
      const tw = lines[0] ? lines[0].used : 0;
      if (typeof cell.v === 'number' && tw > b.w - 2 && !d.runs) {
        // Numbers that don't fit show as ###.
        const f = fontSpec(baseFont);
        const n = Math.max(1, Math.floor((b.w - 3) / Math.max(1, textWidth('#', f))));
        lines = breakLines(measurePieces([{ text: '#'.repeat(n), font: baseFont }]), { width: 1e6, left: 0, firstLine: 0 });
      } else if (tw > b.w - pad && !b.merged) {
        if (d.h === 'left') { let c = b.c + 1; while (c <= P.cols[P.cols.length - 1].c && !occupied(b.r, c) && width < tw + pad) { width += (P.cols.find((x2) => x2.c === c) || { w: 0 }).w; c++; } }
        else if (d.h === 'right') { let c = b.c - 1; while (c >= P.cols[0].c && !occupied(b.r, c) && width < tw + pad) { const w2 = (P.cols.find((x2) => x2.c === c) || { w: 0 }).w; width += w2; left -= w2; c--; } }
      }
      const used = lines[0] ? lines[0].used : 0;
      const dx = d.h === 'right' ? left + width - pad - used : d.h === 'center' || d.h === 'centerContinuous' ? left + (width - used) / 2 : left + pad;
      for (const ln of lines) for (const it of ln.items) it.x += dx - b.x;
      // Accounting formats push the number to the right edge of the cell.
      if (d.fill != null && !d.runs && !xf.wrap) {
        const lt = d.text.slice(0, d.fill), rt = d.text.slice(d.fill);
        const ll = breakLines(measurePieces([{ text: lt.trim() ? lt : ' ', font: baseFont }]), { width: 1e6, left: 0, firstLine: 0 });
        const rl = breakLines(measurePieces([{ text: rt, font: baseFont }]), { width: 1e6, left: 0, firstLine: 0 });
        for (const it of ll[0].items) it.x += pad;
        for (const it of rl[0].items) it.x += b.w - pad - rl[0].used;
        lines = [{ ...rl[0], items: [...(lt.trim() ? ll[0].items : []), ...rl[0].items] }];
      }
    }
    const th = linesHeight(lines);
    let ty = b.y + b.h - th - 1;
    if (xf.v === 'top') ty = b.y + 1;
    else if (xf.v === 'center' || xf.v === 'distributed' || xf.v === 'justify') ty = b.y + (b.h - th) / 2;
    pc.save();
    pc.rectPath(Math.min(b.x, left), b.y, Math.max(b.w, width), b.h);
    pc.clip();
    drawLines(pc, lines, xf.wrap ? b.x + pad : b.x, ty);
    pc.restore();
  }
  // Borders (a cell's border also covers the neighbour's matching side).
  for (const b of boxes) {
    const bd = (b.cell && b.cell.xf.border) || {};
    const right = bd.right || ((cellAt(b.r, (b.g ? b.g.c1 : b.c) + 1) || {}).xf || { border: {} }).border.left;
    const bottom = bd.bottom || ((cellAt((b.g ? b.g.r1 : b.r) + 1, b.c) || {}).xf || { border: {} }).border.top;
    const line = (s, x1, y1, x2, y2) => {
      if (!s) return;
      pc.strokeLine(x1, y1, x2, y2, s.width, s.color, s.dash);
      if (s.double) { const dx = y1 === y2 ? 0 : 1.5, dy = y1 === y2 ? 1.5 : 0; pc.strokeLine(x1 + dx, y1 + dy, x2 + dx, y2 + dy, s.width, s.color); }
    };
    line(bd.top, b.x, b.y, b.x + b.w, b.y);
    line(bd.left, b.x, b.y, b.x, b.y + b.h);
    line(right, b.x + b.w, b.y, b.x + b.w, b.y + b.h);
    line(bottom, b.x, b.y + b.h, b.x + b.w, b.y + b.h);
  }
  // Pictures and shapes from the sheet's drawing.
  if (S.drawing) for (const d of S.drawing) {
    const firstC = P.cols[0].c, lastC = P.cols[P.cols.length - 1].c;
    const body = P.rows.filter((k) => !S.titleRows || k.r > S.titleRows[1] || P.rows[0] === k);
    const firstR = body[0].r, lastR = body[body.length - 1].r;
    const colX = (c) => (c < firstC ? -sumW(S, c, firstC) : P.cols.filter((k) => k.c < c).reduce((s, k) => s + k.w, 0) + (c > lastC ? sumW(S, lastC + 1, c) : 0));
    const rowY = (r) => (r < firstR ? -sumH(S, r, firstR) : body.filter((k) => k.r < r).reduce((s, k) => s + k.h, 0) + (r > lastR ? sumH(S, lastR + 1, r) : 0)) + (yOf.get(firstR) || 0);
    const pos = (a) => ({ x: colX(a.c) + a.cOff, y: rowY(a.r) + a.rOff });
    const A = pos(d.from);
    if (!A) continue;
    let w = d.w, h = d.h;
    if (d.to) { const B = pos(d.to); if (B) { w = B.x - A.x; h = B.y - A.y; } }
    if (A.x > totalW || A.y > totalH || A.x + w < 0 || A.y + h < 0) continue;
    try { d.draw(pc, A.x, A.y, w, h); } catch (e) { console.warn('Drawing skipped', e); }
  }
  pc.restore();
  // Header and footer.
  const hfText = (s) => {
    const parts = { L: '', C: '', R: '' };
    let cur = 'C';
    const re = /&([LCR])|&\[?(Page|Pages|Date|Time|File|Tab)\]?|&([PNDTFA])|&"[^"]*"|&\d+|&[BIUSEXYKGH]|&&|([^&]+)/g;
    let mt;
    while ((mt = re.exec(s || ''))) {
      if (mt[1]) cur = mt[1];
      else if (mt[3] || mt[2]) {
        const code = mt[3] || { Page: 'P', Pages: 'N', Date: 'D', Time: 'T', File: 'F', Tab: 'A' }[mt[2]];
        parts[cur] += code === 'P' ? pageNo : code === 'N' ? pageCount : code === 'D' ? new Date().toLocaleDateString() : code === 'T' ? new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : code === 'A' ? S.name : code === 'F' ? (book && book.fileName) || '' : '';
      } else if (mt[0] === '&&') parts[cur] += '&';
      else if (mt[4]) parts[cur] += mt[4];
    }
    return parts;
  };
  const f = { family: 'helvetica', size: 9, color: [0.15, 0.15, 0.15] };
  for (const [s, yy] of [[S.header, m.h + 8], [S.footer, P.h - m.f]]) {
    if (!s) continue;
    const parts = hfText(s);
    if (parts.L) pc.text(parts.L, m.l, yy, f);
    if (parts.C) pc.text(parts.C, (P.w - textWidth(winNormalize(parts.C), f)) / 2, yy, f);
    if (parts.R) pc.text(parts.R, P.w - m.r - textWidth(winNormalize(parts.R), f), yy, f);
  }
}
const sumW = (S, c0, c1) => { let s = 0; for (let c = c0; c < c1; c++) s += S.hiddenC.has(c) ? 0 : S.colW[c] ?? S.defColW; return s; };
const sumH = (S, r0, r1) => { let s = 0; for (let r = r0; r < r1; r++) s += S.hiddenR.has(r) ? 0 : S.rowH[r] ?? S.defRowH; return s; };

/* Pictures and shapes anchored to cells, drawn with the PowerPoint shape code. */
function sheetDrawing(book, S, docLike) {
  const d = book.pkg.xml(S.drawingPath);
  if (!d) return [];
  const out = [];
  const part = { path: S.drawingPath, theme: book.theme, clrMap: DEFAULT_CLRMAP, kind: 'drawing', master: null };
  const sb = new SlideBuilder(docLike, part, 1);
  sb.store = docLike.store;
  const num = (el, n) => parseInt((kid(el, n) || {}).textContent || '0', 10) || 0;
  const marker = (el) => el && { c: num(el, 'col'), cOff: ptOf(num(el, 'colOff')), r: num(el, 'row'), rOff: ptOf(num(el, 'rowOff')) };
  for (const a of kids(d.documentElement)) {
    if (!/Anchor$/.test(a.localName)) continue;
    const from = marker(kid(a, 'from')), to = marker(kid(a, 'to'));
    const ext = kid(a, 'ext');
    const node = Array.prototype.find.call(a.children, (c) => /^(sp|pic|grpSp|graphicFrame|cxnSp)$/.test(c.localName));
    if (!node || (!from && a.localName !== 'absoluteAnchor')) continue;
    const pos = kid(a, 'pos');
    const anchorFrom = from || { c: 0, cOff: ptOf(numAt(pos, 'x', 0)), r: 0, rOff: ptOf(numAt(pos, 'y', 0)) };
    out.push({
      from: anchorFrom, to, w: ptOf(numAt(ext, 'cx', 0)), h: ptOf(numAt(ext, 'cy', 0)),
      draw(pc, x, y, w, h) {
        // Map the shape's own coordinates onto the cell box it is anchored to.
        const xfrm = xpath(node, 'spPr', 'xfrm') || xpath(node, 'grpSpPr', 'xfrm') || kid(node, 'xfrm');
        const X = xfrm ? { x: numAt(kid(xfrm, 'off'), 'x', 0), y: numAt(kid(xfrm, 'off'), 'y', 0), w: numAt(kid(xfrm, 'ext'), 'cx', 1) || 1, h: numAt(kid(xfrm, 'ext'), 'cy', 1) || 1 } : { x: 0, y: 0, w: w * EMU_PT, h: h * EMU_PT };
        const map = (b) => ({ x: x * EMU_PT + (b.x - X.x) * ((w * EMU_PT) / X.w), y: y * EMU_PT + (b.y - X.y) * ((h * EMU_PT) / X.h), w: b.w * ((w * EMU_PT) / X.w), h: b.h * ((h * EMU_PT) / X.h) });
        let op = null;
        if (xfrm) op = sb.node(part, node, null, map);
        else if (node.localName === 'pic') {
          const blip = xpath(node, 'blipFill', 'blip');
          const img = blip && docLike.image(part.path, at(blip, 'embed'));
          if (img) op = (p) => drawPicture(p, docLike.store, { kind: 'image', img }, x, y, w, h);
        }
        if (op) op(pc);
      },
    });
  }
  return out;
}

async function xlsxToPdf(bytes, progress, opts = {}, fileName = '') {
  const isCsv = opts.csv;
  const book = isCsv ? null : new XlsxBook(bytes);
  if (book) book.fileName = fileName;
  const sheets = isCsv ? [csvSheet(bytes, fileName.replace(/\.[^.]+$/, '') || 'Sheet1')] : book.sheets.filter((s) => !s.hidden).map((s) => book.sheet(s)).filter(Boolean);
  const out = await newDoc();
  const store = new ImageStore(out);
  const fonts = new PdfFonts(out);
  // A stand-in for the PowerPoint document, so sheets can reuse its shape and picture code.
  const docLike = book ? {
    pkg: book.pkg, defaultTextStyle: null, unsupported: new Set(), images: new Map(), tableStylesEl: null, store,
    phChain: () => [],
    image(part, rid) {
      const rel = rid && book.pkg.rels(part).get(rid);
      if (!rel || rel.external || !book.pkg.has(rel.target)) return null;
      const img = { bytes: book.pkg.bytes(rel.target), name: rel.target, ext: extOf(rel.target) };
      this.images.set(img.name, img);
      return img;
    },
    link(part, el) { const h = kid(el, 'hlinkClick'); const rel = h && book.pkg.rels(part).get(at(h, 'id')); return rel && rel.external ? rel.target : null; },
  } : null;
  const plan = [];
  for (const S of sheets) {
    if (book && S.drawingPath) {
      S.drawing = sheetDrawing(book, S, docLike);
      // Pictures can reach past the last filled cell.
      if (S.maxR < 0 && S.drawing.length) { S.maxR = Math.max(...S.drawing.map((d) => (d.to ? d.to.r : d.from.r + 10))); S.maxC = Math.max(...S.drawing.map((d) => (d.to ? d.to.c : d.from.c + 5))); }
      for (const d2 of S.drawing) if (d2.to) { S.maxR = Math.max(S.maxR, d2.to.r); S.maxC = Math.max(S.maxC, d2.to.c); }
    }
    for (const p of sheetPages(S, book, opts)) plan.push({ S, p });
  }
  if (!plan.length) throw new Error('There is nothing to print in this file. Its sheets are empty.');
  // Pictures are found while drawing; embed them first with a dry run.
  if (docLike) {
    const scratch = await newDoc();
    const pg = scratch.addPage([612, 792]);
    const dry = new PCanvas(scratch, pg, new PdfFonts(scratch));
    for (const { S, p } of plan) if (S.drawing) { try { p.draw(dry, 1, 1); } catch (e) { /* drawn for real below */ } }
    for (const img of docLike.images.values()) await store.get(img);
  }
  const total = plan.length;
  for (let i = 0; i < total; i++) {
    const { p } = plan[i];
    const page = out.addPage([p.w, p.h]);
    const pc = new PCanvas(out, page, fonts);
    p.draw(pc, i + 1, total);
    pc.finish();
    if (progress) await progress.update(i + 1, total, `Drawing page ${i + 1} of ${total}`);
  }
  const notes = [];
  if (store.failed) notes.push(`${plural(store.failed, 'picture')} in a format browsers can't draw (like EMF) ${store.failed === 1 ? 'is' : 'are'} shown as a gray box`);
  if (docLike && docLike.unsupported.has('chart')) notes.push('charts are shown as gray boxes');
  const pdf = await out.save({ useObjectStreams: true, addDefaultPage: false });
  return { pdf, pages: total, notes };
}
