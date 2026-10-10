/* ---------- PowerPoint to PDF ---------- */
const EMU_PT = 12700;
const ptOf = (v) => (v || 0) / EMU_PT;
// Which master placeholder a slide or layout placeholder takes its look from.
const PH_MASTER_TYPE = { ctrTitle: 'title', title: 'title', subTitle: 'body', body: 'body', obj: 'body', pic: 'body', tbl: 'body', chart: 'body', dgm: 'body', media: 'body', clipArt: 'body', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum', hdr: 'hdr' };
const nvOf = (el) => (el ? Array.prototype.find.call(el.children, (c) => /^nv/.test(c.localName)) : null);
function phOf(el) {
  const ph = xpath(nvOf(el), 'nvPr', 'ph');
  if (!ph) return null;
  return { type: at(ph, 'type') || 'obj', idx: at(ph, 'idx') };
}
const clrMapOf = (el) => {
  if (!el) return null;
  const m = {};
  for (const a of el.attributes) m[a.localName] = a.value;
  return m;
};

/* Paragraph and run settings come from several places (presentation defaults, master text styles, placeholder list
   styles, the paragraph itself). The last one that says something wins. */
class Props {
  constructor(list) { this.list = list.filter(Boolean); }
  with(...els) { return new Props([...this.list, ...els]); }
  attr(name) {
    for (let i = this.list.length - 1; i >= 0; i--) { const v = at(this.list[i], name); if (v != null) return v; }
    return null;
  }
  num(name, d = null) { const v = this.attr(name); if (v == null) return d; const n = parseFloat(v); return Number.isFinite(n) ? n : d; }
  /* The highest-priority child among alternatives (e.g. buNone / buChar / buAutoNum). */
  child(...names) {
    for (let i = this.list.length - 1; i >= 0; i--) for (const c of this.list[i].children) if (names.includes(c.localName)) return c;
    return null;
  }
}
const lvlPPr = (lst, lvl) => (lst ? [kid(lst, 'defPPr'), kid(lst, `lvl${lvl + 1}pPr`)] : []);
/* A stand-in for an XML element, for settings that come from elsewhere (table styles). */
function fakeEl(localName, attrs, children = []) {
  const clean = Object.fromEntries(Object.entries(attrs).filter(([, v]) => v != null));
  return { localName, children, attributes: Object.entries(clean).map(([k, v]) => ({ localName: k, value: v })), getAttribute: (n) => (n in clean ? clean[n] : null) };
}

class PptxDoc {
  constructor(bytes) {
    this.pkg = new OfficePackage(bytes);
    const main = this.pkg.relByType('', '/officeDocument');
    this.main = main ? main.target : 'ppt/presentation.xml';
    const pres = this.pkg.xml(this.main);
    if (!pres) throw new Error("This doesn't look like a PowerPoint presentation.");
    this.pres = pres.documentElement;
    const sz = kid(this.pres, 'sldSz');
    this.w = numAt(sz, 'cx', 9144000) / EMU_PT;
    this.h = numAt(sz, 'cy', 6858000) / EMU_PT;
    this.defaultTextStyle = kid(this.pres, 'defaultTextStyle');
    const rels = this.pkg.rels(this.main);
    // sldId has its own numeric "id" too; the relationship id is the r:id attribute.
    const rid = (el) => { for (const a of el.attributes) if (a.localName === 'id' && /relationships/.test(a.namespaceURI || '')) return a.value; return null; };
    this.slidePaths = kids(kid(this.pres, 'sldIdLst'), 'sldId').map((s) => rels.get(rid(s))).filter((r) => r && !r.external && this.pkg.has(r.target)).map((r) => r.target);
    const ts = this.pkg.relByType(this.main, '/tableStyles');
    this.tableStylesEl = ts ? this.pkg.xml(ts.target) : null;
    this.parts = new Map();
    this.unsupported = new Set();
    this.images = new Map();
  }
  /* A slide, layout or master with what it inherits. */
  part(path) {
    if (this.parts.has(path)) return this.parts.get(path);
    const doc = this.pkg.xml(path);
    if (!doc) { this.parts.set(path, null); return null; }
    const root = doc.documentElement;
    const info = { path, root, kind: root.localName, cSld: kid(root, 'cSld'), showMasterSp: at(root, 'showMasterSp') !== '0' && at(root, 'showMasterSp') !== 'false' };
    this.parts.set(path, info);
    if (info.kind === 'sldMaster') {
      const th = this.pkg.relByType(path, '/theme');
      info.theme = readTheme(this.pkg, th ? th.target : null);
      info.clrMap = clrMapOf(kid(root, 'clrMap')) || DEFAULT_CLRMAP;
      info.txStyles = kid(root, 'txStyles');
      info.master = info;
    } else {
      const r = this.pkg.relByType(path, info.kind === 'sld' ? '/slideLayout' : '/slideMaster');
      info.parent = r ? this.part(r.target) : null;
      info.master = info.parent ? info.parent.master : null;
      info.theme = info.master ? info.master.theme : readTheme(this.pkg, null);
      const ovr = xpath(root, 'clrMapOvr', 'overrideClrMapping');
      info.clrMap = clrMapOf(ovr) || (info.parent ? info.parent.clrMap : DEFAULT_CLRMAP);
    }
    if (info.kind === 'sld') info.layout = info.parent;
    info.phs = info.kind === 'sld' ? [] : kids(xpath(info.cSld, 'spTree')).map((el) => ({ el, ph: phOf(el) })).filter((p) => p.ph);
    return info;
  }
  /* The layout and master placeholders a placeholder inherits from (lowest priority first). */
  phChain(ph, part) {
    if (!ph) return [];
    const chain = [];
    const masterType = PH_MASTER_TYPE[ph.type] || 'body';
    const findMaster = (m) => m && (m.phs.find((p) => (PH_MASTER_TYPE[p.ph.type] || 'body') === masterType && p.ph.type === ph.type) || m.phs.find((p) => (PH_MASTER_TYPE[p.ph.type] || 'body') === masterType));
    if (part.kind === 'sld' && part.layout) {
      const L = part.layout;
      let lp = ph.idx != null ? L.phs.find((p) => p.ph.idx === ph.idx) : null;
      if (!lp) lp = L.phs.find((p) => p.ph.type === ph.type) || (ph.idx == null ? null : null);
      if (!lp && ph.type !== 'obj') lp = L.phs.find((p) => (PH_MASTER_TYPE[p.ph.type] || 'body') === masterType);
      const mp = findMaster(part.master);
      if (mp) chain.push(mp.el);
      if (lp) chain.push(lp.el);
    } else if (part.kind === 'sldLayout') {
      const mp = findMaster(part.master);
      if (mp) chain.push(mp.el);
    }
    return chain;
  }
  image(part, rid) {
    const rel = rid && this.pkg.rels(part).get(rid);
    if (!rel || rel.external) return null;
    const bytes = this.pkg.bytes(rel.target);
    if (!bytes) return null;
    const img = { bytes, name: rel.target, ext: extOf(rel.target) };
    this.images.set(img.name, img);
    return img;
  }
  link(part, el) {
    const h = kid(el, 'hlinkClick');
    const rid = h && at(h, 'id');
    const rel = rid && this.pkg.rels(part).get(rid);
    return rel && rel.external ? rel.target : null;
  }
}

/* ---------- Text ---------- */
function pptFontName(face, theme) {
  if (!face) return null;
  if (/^\+mj/.test(face)) return theme.major;
  if (/^\+mn/.test(face)) return theme.minor;
  return face;
}
const AUTONUM = {
  arabic: (n) => String(n), alphaLc: (n) => toLetters(n), alphaUc: (n) => toLetters(n).toUpperCase(),
  romanLc: (n) => toRoman(n), romanUc: (n) => toRoman(n).toUpperCase(),
};
function autoNumText(scheme, n) {
  const m = String(scheme || 'arabicPeriod').match(/^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain|Minus|DbPlain|DbPeriod)?/);
  if (!m) return `${n}.`;
  const v = AUTONUM[m[1]](n);
  switch (m[2]) {
    case 'ParenR': return `${v})`;
    case 'ParenBoth': return `(${v})`;
    case 'Plain': case 'DbPlain': return v;
    case 'Minus': return `- ${v}`;
    default: return `${v}.`;
  }
}
/* Lays out a text body (a:txBody / p:txBody) in a box of the given width.
   tc: { styles: [lstStyle-like elements, low → high], bodyPr: Props, theme, clrMap, part, doc, color, font, slideNumber, scale } */
function pptTextLayout(txBody, width, tc) {
  const { theme, clrMap, doc, part } = tc;
  const bodyProps = tc.bodyPr;
  const fit = bodyProps.child('normAutofit', 'spAutoFit', 'noAutofit');
  const fontScale = fit && fit.localName === 'normAutofit' ? numAt(fit, 'fontScale', 100000) / 100000 : 1;
  const lnReduce = fit && fit.localName === 'normAutofit' ? numAt(fit, 'lnSpcReduction', 0) / 100000 : 0;
  const wrap = bodyProps.attr('wrap') !== 'none';
  const paras = [];
  const counters = [];
  let prevAfter = 0;
  let total = 0;
  const ps = kids(txBody, 'p');
  ps.forEach((p, pi) => {
    const pPr = kid(p, 'pPr');
    const lvl = clamp(numAt(pPr, 'lvl', 0) || 0, 0, 8);
    const pp = new Props([...tc.styles.flatMap((s) => lvlPPr(s, lvl)), pPr]);
    const defR = new Props(pp.list.map((e) => kid(e, 'defRPr')));
    // Runs.
    const pieces = [];
    const runFont = (rPr, linkEl) => {
      const rp = defR.with(rPr);
      const fillEl = rp.child('solidFill', 'gradFill', 'noFill');
      let color = null, opacity = null;
      if (fillEl && fillEl.localName === 'noFill') opacity = 0;
      else if (fillEl) { const f = readFill({ children: [fillEl] }, theme, clrMap); if (f && f.color) { color = f.color; if (f.alpha != null && f.alpha < 1) opacity = f.alpha; } }
      const latin = rp.child('latin');
      const name = pptFontName(latin && at(latin, 'typeface'), theme) || tc.font || theme.minor || 'Calibri';
      const sz = (rp.num('sz', 1800) / 100) * fontScale * (tc.scale || 1);
      const u = rp.attr('u');
      const strike = rp.attr('strike');
      const base = rp.num('baseline', 0);
      const cap = rp.attr('cap');
      const hl = rp.child('highlight');
      const hlc = hl ? colorIn(hl, theme, clrMap) : null;
      const link = linkEl ? doc.link(part, linkEl) : null;
      return {
        name, size: sz, bold: rp.attr('b') === '1' || rp.attr('b') === 'true', italic: rp.attr('i') === '1' || rp.attr('i') === 'true',
        color: color || (link ? (theme.colors.hlink || [0.02, 0.39, 0.76]) : tc.color) || [0, 0, 0], opacity,
        underline: u && u !== 'none' ? (/dbl/.test(u) ? 'double' : /dot/i.test(u) ? 'dotted' : /dash/i.test(u) ? 'dash' : 'single') : (link ? 'single' : null),
        strike: strike === 'sngStrike' ? 'single' : strike === 'dblStrike' ? 'double' : null,
        vert: base > 0 ? 'superscript' : base < 0 ? 'subscript' : null,
        caps: cap === 'all', smallCaps: cap === 'small', spacing: rp.num('spc', 0) / 100,
        highlight: hlc ? hlc.rgb : null, link,
      };
    };
    let firstFont = null;
    for (const r of p.children) {
      if (r.localName === 'r') {
        const rPr = kid(r, 'rPr');
        const f = runFont(rPr, rPr);
        const t = (kid(r, 't') && kid(r, 't').textContent) || '';
        if (!firstFont) firstFont = f;
        if (t) pieces.push({ text: t, font: f });
      } else if (r.localName === 'br') {
        const f = runFont(kid(r, 'rPr'));
        if (!firstFont) firstFont = f;
        pieces.push({ br: 'line', font: f });
      } else if (r.localName === 'fld') {
        const rPr = kid(r, 'rPr');
        const f = runFont(rPr, rPr);
        if (!firstFont) firstFont = f;
        const type = at(r, 'type') || '';
        let t = (kid(r, 't') && kid(r, 't').textContent) || '';
        if (type === 'slidenum') t = String(tc.slideNumber || 1);
        else if (/^datetime/.test(type)) {
          const d = new Date();
          t = type === 'datetime1' || type === 'datetime' ? d.toLocaleDateString() : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
        }
        if (t) pieces.push({ text: t, font: f });
      }
    }
    const endFont = runFont(kid(p, 'endParaRPr'));
    if (!firstFont) firstFont = endFont;
    // Tabs inside text become tab pieces.
    const split = [];
    for (const pc of pieces) {
      if (pc.text && pc.text.includes('\t')) pc.text.split('\t').forEach((s, i) => { if (i) split.push({ tab: true, font: pc.font }); if (s) split.push({ text: s, font: pc.font }); });
      else split.push(pc);
    }
    // Bullets and numbering.
    const hasText = split.some((x) => x.text);
    const bu = pp.child('buNone', 'buChar', 'buAutoNum', 'buBlip');
    for (let k = lvl + 1; k < 9; k++) counters[k] = null;
    let label = null;
    if (hasText && bu && bu.localName !== 'buNone') {
      const szEl = pp.child('buSzTx', 'buSzPct', 'buSzPts');
      let bsz = firstFont.size;
      if (szEl && szEl.localName === 'buSzPct') bsz = (firstFont.size * numAt(szEl, 'val', 100000)) / 100000;
      else if (szEl && szEl.localName === 'buSzPts') bsz = (numAt(szEl, 'val', 1800) / 100) * fontScale;
      const clrEl = pp.child('buClrTx', 'buClr');
      const bc = clrEl && clrEl.localName === 'buClr' ? colorIn(clrEl, theme, clrMap) : null;
      const fontEl = pp.child('buFontTx', 'buFont');
      const face = fontEl && fontEl.localName === 'buFont' ? at(fontEl, 'typeface') : null;
      const lf = { ...firstFont, size: bsz, color: bc ? bc.rgb : firstFont.color, underline: null, strike: null, link: null, highlight: null, vert: null };
      if (bu.localName === 'buChar') {
        let ch = at(bu, 'char') || '•';
        if (face && /symbol|wingdings|webdings/i.test(face)) ch = Array.from(ch, (c) => symbolChar(c.codePointAt(0), face)).join('');
        else if (face) lf.name = pptFontName(face, theme) || lf.name;
        label = { text: ch, font: lf };
      } else if (bu.localName === 'buAutoNum') {
        const start = numAt(bu, 'startAt', 1);
        counters[lvl] = counters[lvl] == null ? start : counters[lvl] + 1;
        label = { text: autoNumText(at(bu, 'type'), counters[lvl]), font: lf };
      } else label = { text: '•', font: lf };
    }
    if (!(hasText && bu && bu.localName === 'buAutoNum')) counters[lvl] = null;
    const marL = ptOf(pp.num('marL', 0)), indent = ptOf(pp.num('indent', 0));
    const all = label ? [{ text: label.text, font: label.font, label: true }, { tab: true, font: label.font }, ...split] : split;
    // Line spacing: "multiple" spacing adds its extra room above the line.
    const lnEl = pp.child('lnSpc');
    let lineRule = 'auto', line = 1;
    const spcPct = lnEl && kid(lnEl, 'spcPct'), spcPts = lnEl && kid(lnEl, 'spcPts');
    if (spcPts) { lineRule = 'exact'; line = numAt(spcPts, 'val', 1200) / 100; }
    else if (spcPct) line = numAt(spcPct, 'val', 100000) / 100000;
    if (lineRule === 'auto' && lnReduce) line = Math.max(0.4, line - lnReduce);
    const spacing = (name) => {
      const el = pp.child(name);
      if (!el) return 0;
      const pts = kid(el, 'spcPts'), pct = kid(el, 'spcPct');
      if (pts) return numAt(pts, 'val', 0) / 100;
      if (pct) return (numAt(pct, 'val', 0) / 100000) * firstFont.size * 1.2;
      return 0;
    };
    const algn = pp.attr('algn') || 'l';
    const align = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'distribute', justLow: 'justify', thaiDist: 'justify' }[algn] || 'left';
    const defTab = ptOf(pp.num('defTabSz', 914400)) || 72;
    const tabs = kids(pp.child('tabLst'), 'tab').map((t) => ({ pos: ptOf(numAt(t, 'pos', 0)), align: ({ l: 'left', r: 'right', ctr: 'center', dec: 'decimal' })[at(t, 'algn') || 'l'] || 'left' }));
    const items = measurePieces(all.length ? all : [{ text: '', font: endFont }], {});
    const lines = breakLines(items, {
      width: wrap ? width : 1e6, left: marL, right: 0, firstLine: indent, align: wrap ? align : 'left', tabs, defaultTab: defTab,
      markFont: endFont, lineRule, line, extraAbove: true,
    });
    if (!wrap && align !== 'left') {
      for (const ln of lines) {
        const extra = width - ln.used;
        const dx = align === 'center' ? extra / 2 : align === 'right' ? extra : 0;
        for (const it of ln.items) it.x += dx;
      }
    }
    const before = spacing('spcBef');
    const after = spacing('spcAft');
    const h = linesHeight(lines);
    paras.push({ lines, before, after, y: total + prevAfter + before });
    total += prevAfter + before + h;
    prevAfter = after;
  });
  return {
    height: total,
    draw(pc, x, y) { for (const P of paras) drawLines(pc, P.lines, x, y + P.y); },
  };
}

/* ---------- Slides ---------- */
class SlideBuilder {
  constructor(doc, slidePart, number) {
    this.doc = doc;
    this.slide = slidePart;
    this.number = number;
  }
  /* Text styles (low → high) for a shape's text. */
  textStyles(ph, chain, part, ownLst) {
    const master = part.master;
    const tx = master && master.txStyles;
    let base = 'otherStyle';
    if (ph) base = ph.type === 'title' || ph.type === 'ctrTitle' ? 'titleStyle' : /^(dt|ftr|sldNum|hdr)$/.test(ph.type) ? 'otherStyle' : 'bodyStyle';
    const list = [this.doc.defaultTextStyle, tx && kid(tx, base)];
    for (const el of chain) list.push(xpath(el, 'txBody', 'lstStyle'));
    list.push(ownLst);
    return list.filter(Boolean);
  }
  bodyProps(chain, own) {
    return new Props([...chain.map((el) => xpath(el, 'txBody', 'bodyPr')), own]);
  }
  /* Shapes of one part (master, layout or slide) as drawing operations. */
  tree(part, spTree, map, skipPh) {
    const ops = [];
    for (const el of kids(spTree)) {
      let node = el;
      if (el.localName === 'AlternateContent') { node = altContent(el); node = node && Array.prototype.find.call(node.children, (c) => /^(sp|pic|grpSp|graphicFrame|cxnSp)$/.test(c.localName)); }
      if (!node) continue;
      const nv = nvOf(node);
      const cNvPr = nv && kid(nv, 'cNvPr');
      if (cNvPr && (at(cNvPr, 'hidden') === '1' || at(cNvPr, 'hidden') === 'true')) continue;
      const ph = phOf(node);
      if (skipPh && ph) continue;
      try {
        const op = this.node(part, node, ph, map);
        if (op) ops.push(op);
      } catch (e) { console.warn('Shape skipped', e); }
    }
    return ops;
  }
  node(part, el, ph, map) {
    switch (el.localName) {
      case 'sp': case 'cxnSp': return this.shape(part, el, ph, map);
      case 'pic': return this.picture(part, el, ph, map);
      case 'grpSp': return this.group(part, el, map);
      case 'graphicFrame': return this.frame(part, el, map);
      default: return null;
    }
  }
  /* Where a shape sits on the slide: its own xfrm or the one it inherits. */
  box(xfrm, map) {
    if (!xfrm) return null;
    const off = kid(xfrm, 'off'), ext = kid(xfrm, 'ext');
    const b = { x: numAt(off, 'x', 0), y: numAt(off, 'y', 0), w: numAt(ext, 'cx', 0), h: numAt(ext, 'cy', 0) };
    const r = map ? map(b) : b;
    return { x: ptOf(r.x), y: ptOf(r.y), w: ptOf(r.w), h: ptOf(r.h), rot: numAt(xfrm, 'rot', 0) / 60000, flipH: at(xfrm, 'flipH') === '1', flipV: at(xfrm, 'flipV') === '1' };
  }
  shape(part, el, ph, map) {
    const doc = this.doc;
    const chain = this.doc.phChain(ph, part);
    const spPr = kid(el, 'spPr');
    const spPrs = [...chain.map((c) => kid(c, 'spPr')), spPr];
    const xfrm = [...spPrs].reverse().map((s) => kid(s, 'xfrm')).find(Boolean);
    const B = this.box(xfrm, map);
    if (!B) return null;
    const theme = part.theme, clrMap = part.clrMap;
    const geomSrc = [...spPrs].reverse().find((s) => kid(s, 'prstGeom') || kid(s, 'custGeom'));
    const geom = geomSrc ? parseGeometry(geomSrc) : presetGeometry('rect');
    const styleEl = kid(el, 'style') || [...chain].reverse().map((c) => kid(c, 'style')).find(Boolean);
    // Fill and outline, nearest first: the shape's own spPr, its own style, then what the placeholder inherits.
    const levels = [[spPr, kid(el, 'style')], ...[...chain].reverse().map((c) => [kid(c, 'spPr'), kid(c, 'style')])];
    let fill = null, line = null;
    for (const [s, st] of levels) {
      fill = readFill(s, theme, clrMap) || (st ? themeFillRef(kid(st, 'fillRef'), theme, clrMap) : null);
      if (fill) break;
    }
    // Outline: the nearest style's line, with every spPr's ln settings on top (outermost first).
    let lineBase = null;
    for (const [, st] of levels) if (st && kid(st, 'lnRef')) { lineBase = themeLineRef(kid(st, 'lnRef'), theme, clrMap); break; }
    if (lineBase && lineBase.none) lineBase = null;
    line = lineBase;
    for (const [s] of [...levels].reverse()) { const ln = kid(s, 'ln'); if (ln) line = readLine(ln, theme, clrMap, null, line && !line.none ? line : null); }
    if (line && (line.none || !line.color)) line = null;
    if (fill && fill.none) fill = null;
    if (fill && fill.image) { fill.img = doc.image(part.path, fill.image); if (!fill.img) fill = null; }
    if (el.localName === 'cxnSp') fill = null;
    // Text.
    const txBody = kid(el, 'txBody');
    let text = null;
    if (txBody && kids(txBody, 'p').some((p) => kids(p).some((r) => (r.localName === 'r' && (kid(r, 't') || {}).textContent) || r.localName === 'fld'))) {
      const fontRef = styleEl && kid(styleEl, 'fontRef');
      const fc = fontRef ? colorIn(fontRef, theme, clrMap) : null;
      const tc = {
        styles: this.textStyles(ph, chain, part, kid(txBody, 'lstStyle')), bodyPr: this.bodyProps(chain, kid(txBody, 'bodyPr')),
        theme, clrMap, doc, part: part.path, slideNumber: this.number,
        color: fc ? fc.rgb : (theme.colors[(clrMap && clrMap.tx1) || 'dk1'] || [0, 0, 0]),
        font: fontRef ? (at(fontRef, 'idx') === 'major' ? theme.major : theme.minor) : null,
      };
      text = { txBody, tc };
      // SmartArt drawings give their text its own box.
      const tx = kid(el, 'txXfrm');
      if (tx) text.box = this.box(tx, map);
    }
    return (pc) => this.paintShape(pc, B, geom, fill, line, text);
  }
  paintShape(pc, B, geom, fill, line, text) {
    const { x, y, w, h } = B;
    pc.save();
    if (B.rot) pc.rotate(B.rot, x + w / 2, y + h / 2);
    const G = buildGeometry(geom, w, h);
    if (fill || line) {
      pc.save();
      if (B.flipH || B.flipV) { pc.translate(x + w / 2, y + h / 2); pc.transform(B.flipH ? -1 : 1, 0, 0, B.flipV ? -1 : 1, 0, 0); pc.translate(-(x + w / 2), -(y + h / 2)); }
      paintGeometry(pc, G, x, y, fill, line, this.store);
      pc.restore();
    }
    if (text) this.paintText(pc, B, G, text);
    pc.restore();
  }
  paintText(pc, B, G, text) {
    const bp = text.tc.bodyPr;
    const ins = (n, d) => ptOf(bp.num(n, d));
    const l = ins('lIns', 91440), t = ins('tIns', 45720), r = ins('rIns', 91440), b = ins('bIns', 45720);
    const vert = bp.attr('vert');
    const sideways = vert === 'vert' || vert === 'vert270' || vert === 'eaVert' || vert === 'mongolianVert' || vert === 'wordArtVert';
    const tb = text.box;
    const rect = tb ? { x: tb.x, y: tb.y, w: tb.w, h: tb.h } : { x: B.x + G.text.l, y: B.y + G.text.t, w: G.text.r - G.text.l, h: G.text.b - G.text.t };
    pc.save();
    if (B.flipV) pc.rotate(180, B.x + B.w / 2, B.y + B.h / 2);
    let bx = rect.x, by = rect.y, bw = rect.w, bh = rect.h;
    if (sideways) {
      // Lay the text out in the turned box, then turn it.
      const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
      pc.rotate(vert === 'vert270' ? 270 : 90, cx, cy);
      bw = rect.h; bh = rect.w; bx = cx - bw / 2; by = cy - bh / 2;
    }
    const extraRot = bp.num('rot', 0) / 60000;
    if (extraRot) pc.rotate(extraRot, bx + bw / 2, by + bh / 2);
    const L = pptTextLayout(text.txBody, Math.max(1, bw - l - r), text.tc);
    const anchor = bp.attr('anchor') || 't';
    const avail = bh - t - b;
    let ty = by + t;
    if (anchor === 'ctr') ty += (avail - L.height) / 2;
    else if (anchor === 'b') ty += avail - L.height;
    L.draw(pc, bx + l, ty);
    pc.restore();
  }
  picture(part, el, ph, map) {
    const doc = this.doc;
    const chain = this.doc.phChain(ph, part);
    const spPr = kid(el, 'spPr');
    const xfrm = [spPr, ...[...chain].reverse().map((c) => kid(c, 'spPr'))].map((s) => kid(s, 'xfrm')).find(Boolean);
    const B = this.box(xfrm, map);
    if (!B) return null;
    const blipFill = kid(el, 'blipFill');
    const blip = kid(blipFill, 'blip');
    const img = blip ? doc.image(part.path, at(blip, 'embed') || at(blip, 'link')) : null;
    const sr = kid(blipFill, 'srcRect');
    const crop = sr ? ['l', 't', 'r', 'b'].map((k) => numAt(sr, k, 0) / 100000) : null;
    const amf = blip && kid(blip, 'alphaModFix');
    const geomEl = kid(spPr, 'prstGeom') || kid(spPr, 'custGeom') ? spPr : null;
    const geom = geomEl ? parseGeometry(geomEl) : null;
    const { line } = shapePaint({ children: kid(spPr, 'ln') ? [kid(spPr, 'ln')] : [] }, kid(el, 'style'), part.theme, part.clrMap);
    const item = { kind: 'image', img: img || { name: '' }, crop, flipH: B.flipH, flipV: B.flipV, alpha: amf ? numAt(amf, 'amt', 100000) / 100000 : 1, clipGeom: geom && geom.name !== 'rect' ? geom : null };
    return (pc) => {
      pc.save();
      if (B.rot) pc.rotate(B.rot, B.x + B.w / 2, B.y + B.h / 2);
      if (img) drawPicture(pc, this.store, item, B.x, B.y, B.w, B.h);
      else drawPlaceholder(pc, B.x, B.y, B.w, B.h, 'Picture');
      if (line) paintGeometry(pc, buildGeometry(geom || presetGeometry('rect'), B.w, B.h), B.x, B.y, null, line, this.store);
      pc.restore();
    };
  }
  group(part, el, map) {
    const xfrm = xpath(el, 'grpSpPr', 'xfrm');
    if (!xfrm) return null;
    const off = kid(xfrm, 'off'), ext = kid(xfrm, 'ext'), chOff = kid(xfrm, 'chOff'), chExt = kid(xfrm, 'chExt');
    const G = { x: numAt(off, 'x', 0), y: numAt(off, 'y', 0), w: numAt(ext, 'cx', 0), h: numAt(ext, 'cy', 0) };
    const C = { x: numAt(chOff, 'x', G.x), y: numAt(chOff, 'y', G.y), w: numAt(chExt, 'cx', G.w) || 1, h: numAt(chExt, 'cy', G.h) || 1 };
    const sx = G.w / C.w || 1, sy = G.h / C.h || 1;
    const inner = (b) => ({ x: G.x + (b.x - C.x) * sx, y: G.y + (b.y - C.y) * sy, w: b.w * sx, h: b.h * sy });
    const childMap = (b) => (map ? map(inner(b)) : inner(b));
    const outer = map ? map(G) : G;
    const ops = this.tree(part, el, childMap, false);
    const rot = numAt(xfrm, 'rot', 0) / 60000, flipH = at(xfrm, 'flipH') === '1', flipV = at(xfrm, 'flipV') === '1';
    const cx = ptOf(outer.x + outer.w / 2), cy = ptOf(outer.y + outer.h / 2);
    return (pc) => {
      pc.save();
      if (rot) pc.rotate(rot, cx, cy);
      if (flipH || flipV) { pc.translate(cx, cy); pc.transform(flipH ? -1 : 1, 0, 0, flipV ? -1 : 1, 0, 0); pc.translate(-cx, -cy); }
      for (const op of ops) op(pc);
      pc.restore();
    };
  }
  frame(part, el, map) {
    const xfrm = kid(el, 'xfrm');
    const B = this.box(xfrm, map);
    if (!B) return null;
    const gd = xpath(el, 'graphic', 'graphicData');
    const uri = at(gd, 'uri') || '';
    const tbl = kid(gd, 'tbl');
    if (tbl) return this.table(part, tbl, B);
    if (/chart/.test(uri)) {
      const c = kid(gd, 'chart');
      const rel = c && this.doc.pkg.rels(part.path).get(at(c, 'id'));
      if (rel && typeof chartOp === 'function') {
        const op = chartOp(this.doc.pkg, rel.target, B, part.theme, part.clrMap, this.doc);
        if (op) return op;
      }
      this.doc.unsupported.add('chart');
      return (pc) => drawPlaceholder(pc, B.x, B.y, B.w, B.h, 'Chart');
    }
    if (/diagram/.test(uri)) {
      const op = this.diagram(part, gd, B);
      if (op) return op;
      this.doc.unsupported.add('diagram');
      return (pc) => drawPlaceholder(pc, B.x, B.y, B.w, B.h, 'SmartArt');
    }
    // Embedded objects (OLE) carry a picture of themselves.
    const pic = el.querySelector ? Array.from(el.getElementsByTagNameNS('*', 'pic')).find((p) => kid(p, 'blipFill')) : null;
    if (pic) {
      const img = this.doc.image(part.path, at(xpath(pic, 'blipFill', 'blip'), 'embed'));
      if (img) return (pc) => drawPicture(pc, this.store, { kind: 'image', img }, B.x, B.y, B.w, B.h);
    }
    return null;
  }
  /* SmartArt: PowerPoint saves a ready-made drawing of the diagram next to its data. */
  diagram(part, gd, B) {
    const rels = this.doc.pkg.rels(part.path);
    const relIds = kid(gd, 'relIds');
    let drawingPath = null;
    const dm = relIds && rels.get(at(relIds, 'dm'));
    if (dm) {
      const data = this.doc.pkg.xml(dm.target);
      const ext = data && Array.from(data.getElementsByTagNameNS('*', 'dataModelExt'))[0];
      const rid = ext && at(ext, 'relId');
      if (rid && rels.get(rid)) drawingPath = rels.get(rid).target;
    }
    if (!drawingPath) {
      const all = [...rels.values()].filter((r) => /diagramDrawing$/.test(r.type));
      if (all.length === 1) drawingPath = all[0].target;
    }
    const d = drawingPath && this.doc.pkg.xml(drawingPath);
    const tree = d && xpath(d.documentElement, 'spTree');
    if (!tree) return null;
    const dPart = { ...part, path: drawingPath };
    const ox = B.x * EMU_PT, oy = B.y * EMU_PT;
    const ops = this.tree(dPart, tree, (b) => ({ x: ox + b.x, y: oy + b.y, w: b.w, h: b.h }), false);
    return (pc) => { for (const op of ops) op(pc); };
  }
  table(part, tbl, B) {
    return pptTableOp(this, part, tbl, B);
  }
  background(part) {
    // The slide's own background, or its layout's, or its master's.
    for (let p = part; p; p = p.parent) {
      const bg = xpath(p.cSld, 'bg');
      if (!bg) continue;
      const bgPr = kid(bg, 'bgPr'), bgRef = kid(bg, 'bgRef');
      let fill = null;
      if (bgPr) fill = readFill(bgPr, p.theme, part.clrMap);
      else if (bgRef) fill = themeFillRef(bgRef, p.theme, part.clrMap);
      if (fill && fill.image) { fill.img = this.doc.image(p.path, fill.image); if (!fill.img) fill = null; }
      if (fill) return fill;
    }
    return { color: [1, 1, 1] };
  }
  build() {
    const s = this.slide;
    const ops = [];
    const bg = this.background(s);
    const W = this.doc.w, H = this.doc.h;
    ops.push((pc) => {
      if (bg.none) return;
      paintGeometry(pc, buildGeometry(presetGeometry('rect'), W, H), 0, 0, bg, null, this.store);
    });
    const layout = s.layout, master = s.master;
    // Master and layout graphics follow the slide's color mapping.
    if (s.showMasterSp && layout) {
      if (layout.showMasterSp && master) ops.push(...this.tree({ ...master, clrMap: s.clrMap }, xpath(master.cSld, 'spTree'), null, true));
      ops.push(...this.tree({ ...layout, clrMap: s.clrMap }, xpath(layout.cSld, 'spTree'), null, true));
    }
    ops.push(...this.tree(s, xpath(s.cSld, 'spTree'), null, false));
    return ops;
  }
}

/* ---------- Tables ---------- */
const DEFAULT_TABLE_STYLE = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';
/* Built-in "Medium Style 2 - Accent 1" (PowerPoint's default) when the file doesn't spell it out. */
function builtinTableStyle(theme) {
  const acc = theme.colors.accent1 || [0.27, 0.45, 0.77];
  const tint = (k) => acc.map((v) => v + (1 - v) * k);
  const white = { color: [1, 1, 1], width: 1 };
  return {
    wholeTbl: { fill: tint(0.8), borders: { left: white, right: white, top: white, bottom: white, insideH: white, insideV: white } },
    band1H: { fill: tint(0.6) }, band1V: { fill: tint(0.6) },
    firstRow: { fill: acc, bold: true, color: [1, 1, 1], borders: { bottom: { color: [1, 1, 1], width: 3 } } },
    lastRow: { fill: acc, bold: true, color: [1, 1, 1], borders: { top: { color: [1, 1, 1], width: 3 } } },
    firstCol: { fill: acc, bold: true, color: [1, 1, 1] }, lastCol: { fill: acc, bold: true, color: [1, 1, 1] },
  };
}
function readTableStyle(doc, id, theme, clrMap) {
  const el = doc.tableStylesEl && kids(doc.tableStylesEl.documentElement, 'tblStyle').find((s) => at(s, 'styleId') === id);
  if (!el) return id === DEFAULT_TABLE_STYLE || !doc.tableStylesEl ? builtinTableStyle(theme) : null;
  const out = {};
  for (const partEl of el.children) {
    const o = {};
    const tcStyle = kid(partEl, 'tcStyle'), tx = kid(partEl, 'tcTxStyle');
    if (tcStyle) {
      const fillEl = kid(tcStyle, 'fill');
      const f = fillEl ? readFill(fillEl, theme, clrMap) : kid(tcStyle, 'fillRef') ? themeFillRef(kid(tcStyle, 'fillRef'), theme, clrMap) : null;
      if (f && !f.none && f.color) o.fill = f.color;
      if (f && f.none) o.fill = null;
      const bdr = kid(tcStyle, 'tcBdr');
      if (bdr) {
        o.borders = {};
        for (const side of bdr.children) {
          const ln = kid(side, 'ln');
          let L = ln ? readLine(ln, theme, clrMap) : kid(side, 'lnRef') ? themeLineRef(kid(side, 'lnRef'), theme, clrMap) : null;
          if (L && (L.none || !L.color)) L = { none: true };
          if (L) o.borders[side.localName] = L;
        }
      }
    }
    if (tx) {
      if (at(tx, 'b') === 'on') o.bold = true;
      if (at(tx, 'i') === 'on') o.italic = true;
      const c = colorIn(tx, theme, clrMap);
      if (c) o.color = c.rgb;
      const fr = kid(tx, 'fontRef');
      if (fr) { o.font = at(fr, 'idx') === 'major' ? theme.major : theme.minor; const fc = colorIn(fr, theme, clrMap); if (fc && !o.color) o.color = fc.rgb; }
    }
    out[partEl.localName] = o;
  }
  return out;
}
function pptTableOp(sb, part, tbl, B) {
  const doc = sb.doc, theme = part.theme, clrMap = part.clrMap;
  const tblPr = kid(tbl, 'tblPr');
  const flag = (n) => at(tblPr, n) === '1' || at(tblPr, n) === 'true';
  const sid = kid(tblPr, 'tableStyleId');
  const style = (sid ? readTableStyle(doc, sid.textContent.trim(), theme, clrMap) : null) || {};
  const cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => ptOf(numAt(g, 'w', 0)));
  const rowsEl = kids(tbl, 'tr');
  const nR = rowsEl.length, nC = cols.length;
  const colX = [0];
  for (const w of cols) colX.push(colX[colX.length - 1] + w);
  const cells = [];
  rowsEl.forEach((tr, ri) => {
    let ci = 0;
    for (const tc of kids(tr, 'tc')) {
      if (ci >= nC) break;
      const span = Math.max(1, numAt(tc, 'gridSpan', 1)), rspan = Math.max(1, numAt(tc, 'rowSpan', 1));
      const merged = at(tc, 'hMerge') === '1' || at(tc, 'vMerge') === '1' || at(tc, 'hMerge') === 'true' || at(tc, 'vMerge') === 'true';
      cells.push({ tc, ri, ci, span, rspan, merged });
      ci += 1;
    }
  });
  // Which style parts apply to a cell, lowest priority first.
  const partsFor = (ri, ci) => {
    const list = ['wholeTbl'];
    if (flag('bandCol') && !(flag('firstCol') && ci === 0)) list.push(((ci - (flag('firstCol') ? 1 : 0)) % 2 === 0) ? 'band1V' : 'band2V');
    if (flag('bandRow') && !(flag('firstRow') && ri === 0)) list.push(((ri - (flag('firstRow') ? 1 : 0)) % 2 === 0) ? 'band1H' : 'band2H');
    if (flag('lastCol') && ci === nC - 1) list.push('lastCol');
    if (flag('firstCol') && ci === 0) list.push('firstCol');
    if (flag('lastRow') && ri === nR - 1) list.push('lastRow');
    if (flag('firstRow') && ri === 0) list.push('firstRow');
    return list.map((n) => style[n]).filter(Boolean);
  };
  const rowH = rowsEl.map((tr) => ptOf(numAt(tr, 'h', 0)));
  for (const c of cells) {
    if (c.merged) continue;
    const tcPr = kid(c.tc, 'tcPr');
    const mar = { l: ptOf(numAt(tcPr, 'marL', 91440)), r: ptOf(numAt(tcPr, 'marR', 91440)), t: ptOf(numAt(tcPr, 'marT', 45720)), b: ptOf(numAt(tcPr, 'marB', 45720)) };
    const w = colX[Math.min(nC, c.ci + c.span)] - colX[c.ci];
    const sp = partsFor(c.ri, c.ci);
    const txt = sp.reduce((o, p) => ({ ...o, ...(p.bold != null ? { bold: p.bold } : {}), ...(p.italic != null ? { italic: p.italic } : {}), ...(p.color ? { color: p.color } : {}), ...(p.font ? { font: p.font } : {}) }), {});
    const txBody = kid(c.tc, 'txBody');
    c.mar = mar;
    c.parts = sp;
    c.anchor = at(tcPr, 'anchor') || 't';
    if (txBody) {
      // The table style's text settings sit under the runs' own settings.
      const fillKids = txt.color ? [fakeEl('solidFill', {}, [fakeEl('srgbClr', { val: rgbToHex(txt.color).replace('#', '') })])] : [];
      const lst = fakeEl('lstStyle', {}, [fakeEl('defPPr', {}, [fakeEl('defRPr', { b: txt.bold ? '1' : null, i: txt.italic ? '1' : null }, fillKids)])]);
      const tcx = {
        styles: [doc.defaultTextStyle, part.master && part.master.txStyles && kid(part.master.txStyles, 'otherStyle'), lst, kid(txBody, 'lstStyle')].filter(Boolean),
        bodyPr: new Props([kid(txBody, 'bodyPr')]), theme, clrMap, doc, part: part.path, slideNumber: sb.number,
        color: txt.color || theme.colors[(clrMap && clrMap.tx1) || 'dk1'] || [0, 0, 0], font: txt.font || null,
      };
      c.layout = pptTextLayout(txBody, Math.max(1, w - mar.l - mar.r), tcx);
    }
    const need = (c.layout ? c.layout.height : 0) + mar.t + mar.b;
    if (c.rspan === 1) rowH[c.ri] = Math.max(rowH[c.ri], need);
    c.need = need;
  }
  for (const c of cells) {
    if (c.merged || c.rspan === 1) continue;
    let sum = 0;
    for (let k = c.ri; k < Math.min(nR, c.ri + c.rspan); k++) sum += rowH[k];
    if (c.need > sum) rowH[Math.min(nR, c.ri + c.rspan) - 1] += c.need - sum;
  }
  const rowY = [0];
  for (const h of rowH) rowY.push(rowY[rowY.length - 1] + h);
  const borderOf = (c, side, outer) => {
    const tcPr = kid(c.tc, 'tcPr');
    const own = kid(tcPr, { left: 'lnL', right: 'lnR', top: 'lnT', bottom: 'lnB' }[side]);
    if (own) { const L = readLine(own, theme, clrMap); return L && !L.none && L.color ? L : null; }
    let L = null;
    for (const p of c.parts) {
      const bd = p.borders;
      if (!bd) continue;
      const v = bd[side] || (!outer ? bd[side === 'left' || side === 'right' ? 'insideV' : 'insideH'] : null);
      if (v) L = v;
    }
    return L && !L.none && L.color ? L : null;
  };
  return (pc) => {
    const edges = [];
    for (const c of cells) {
      if (c.merged) continue;
      const x = B.x + colX[c.ci], y = B.y + rowY[c.ri];
      const w = colX[Math.min(nC, c.ci + c.span)] - colX[c.ci];
      const h = rowY[Math.min(nR, c.ri + c.rspan)] - rowY[c.ri];
      const tcPr = kid(c.tc, 'tcPr');
      let fill = readFill(tcPr, theme, clrMap);
      if (fill && fill.none) fill = null;
      else if (!fill) { const f = c.parts.reduce((v, p) => (p.fill !== undefined ? p.fill : v), undefined); fill = f ? { color: f } : null; }
      if (fill && fill.color) pc.fillRect(x, y, w, h, fill.color, fill.alpha ?? 1);
      if (c.layout) {
        const avail = h - c.mar.t - c.mar.b;
        let ty = y + c.mar.t;
        if (c.anchor === 'ctr') ty += (avail - c.layout.height) / 2;
        else if (c.anchor === 'b') ty += avail - c.layout.height;
        c.layout.draw(pc, x + c.mar.l, ty);
      }
      edges.push([borderOf(c, 'top', c.ri === 0), x, y, x + w, y], [borderOf(c, 'bottom', c.ri + c.rspan >= nR), x, y + h, x + w, y + h],
        [borderOf(c, 'left', c.ci === 0), x, y, x, y + h], [borderOf(c, 'right', c.ci + c.span >= nC), x + w, y, x + w, y + h]);
    }
    for (const [L, x1, y1, x2, y2] of edges) if (L) pc.strokeLine(x1, y1, x2, y2, L.width || 1, L.color, L.dash ? L.dash.map((d) => d * (L.width || 1)) : null);
  };
}

/* ---------- The whole conversion ---------- */
async function pptxToPdf(bytes, progress) {
  const doc = new PptxDoc(bytes);
  if (!doc.slidePaths.length) throw new Error('This presentation has no slides.');
  const out = await newDoc();
  const store = new ImageStore(out);
  const fonts = new PdfFonts(out);
  let n = 0;
  const visible = doc.slidePaths.map((p) => doc.part(p)).filter((s) => s && at(s.root, 'show') !== '0' && at(s.root, 'show') !== 'false');
  const total = visible.length;
  if (!total) throw new Error('All the slides in this presentation are hidden.');
  for (const s of visible) {
    n += 1;
    const sb = new SlideBuilder(doc, s, doc.slidePaths.indexOf(s.path) + 1);
    sb.store = store;
    const ops = sb.build();
    for (const img of doc.images.values()) await store.get(img);
    const page = out.addPage([doc.w, doc.h]);
    const pc = new PCanvas(out, page, fonts);
    for (const op of ops) {
      try { op(pc); } catch (e) { console.warn('Drawing problem', e); }
    }
    pc.finish();
    if (progress) await progress.update(n, total, `Drawing slide ${n} of ${total}`);
  }
  const notes = [];
  if (store.failed) notes.push(`${plural(store.failed, 'picture')} in a format browsers can't draw (like EMF) ${store.failed === 1 ? 'is' : 'are'} shown as a gray box`);
  if (doc.unsupported.has('chart')) notes.push('charts are shown as gray boxes');
  if (doc.unsupported.has('diagram')) notes.push('some SmartArt is shown as a gray box');
  const pdf = await out.save({ useObjectStreams: true, addDefaultPage: false });
  return { pdf, pages: total, notes };
}
