/* ---------- Word to PDF, part 1: reading a .docx into paragraphs, tables and pictures ---------- */
const tw = (el, name) => { const v = numAt(el, name); return v == null ? undefined : v / 20; };
const dropUndef = (o) => { for (const k of Object.keys(o)) if (o[k] == null) delete o[k]; return o; };

function parseBorder(el, theme) {
  const val = at(el, 'val');
  if (!val || val === 'nil' || val === 'none') return { none: true };
  const sz = numAt(el, 'sz', 4) / 8;
  return { style: val, width: Math.max(0.25, val === 'double' ? sz * 3 : sz), space: numAt(el, 'space', 0), color: wordColor(el, theme, 'color') || [0, 0, 0], double: val === 'double' || val === 'thinThickSmallGap' || val === 'thickThinSmallGap', dashed: /dash/i.test(val), dotted: /dot/i.test(val) };
}
function shadeFill(el, theme) {
  const fill = at(el, 'fill');
  const tf = at(el, 'themeFill');
  if (tf) {
    const c = wordColor({ getAttribute: (n) => ({ themeColor: tf, themeTint: at(el, 'themeFillTint'), themeShade: at(el, 'themeFillShade') })[n] ?? null, attributes: [] }, theme);
    if (c) return c;
  }
  if (!fill || fill === 'auto') {
    const val = at(el, 'val');
    if (val && /^pct\d+$/.test(val)) { const p = parseInt(val.slice(3), 10) / 100; const c = wordColor({ getAttribute: (n) => (n === 'val' ? at(el, 'color') : null), attributes: [] }, theme) || [0, 0, 0]; return c.map((v) => 1 - (1 - v) * p); }
    if (val === 'solid') return wordColor({ getAttribute: (n) => (n === 'val' ? at(el, 'color') : null), attributes: [] }, theme) || [0, 0, 0];
    return fill === 'auto' ? null : undefined;
  }
  return hexToRgb(fill) || undefined;
}

function parsePPr(el, theme) {
  const o = {};
  if (!el) return o;
  for (const c of el.children) {
    switch (c.localName) {
      case 'pStyle': o.style = at(c, 'val'); break;
      case 'keepNext': o.keepNext = onOff(c); break;
      case 'keepLines': o.keepLines = onOff(c); break;
      case 'pageBreakBefore': o.pageBreakBefore = onOff(c); break;
      case 'widowControl': o.widowControl = onOff(c); break;
      case 'numPr': {
        const il = kid(c, 'ilvl'), ni = kid(c, 'numId');
        o.numPr = dropUndef({ ilvl: il ? numAt(il, 'val', 0) : undefined, numId: ni ? at(ni, 'val') : undefined });
        break;
      }
      case 'pBdr': o.pBdr = {}; for (const b of c.children) o.pBdr[b.localName === 'start' ? 'left' : b.localName === 'end' ? 'right' : b.localName] = parseBorder(b, theme); break;
      case 'shd': { const f = shadeFill(c, theme); if (f !== undefined) o.shd = f; break; }
      case 'tabs': o.tabs = kids(c, 'tab').map((t) => ({ align: ({ start: 'left', end: 'right', num: 'left' })[at(t, 'val')] || at(t, 'val'), pos: numAt(t, 'pos', 0) / 20, leader: at(t, 'leader') })); break;
      case 'spacing': o.spacing = dropUndef({ before: tw(c, 'before'), after: tw(c, 'after'), line: numAt(c, 'line'), lineRule: at(c, 'lineRule') || (numAt(c, 'line') != null ? 'auto' : undefined), beforeAuto: at(c, 'beforeAutospacing') != null ? onOffAttr(at(c, 'beforeAutospacing')) : undefined, afterAuto: at(c, 'afterAutospacing') != null ? onOffAttr(at(c, 'afterAutospacing')) : undefined }); break;
      case 'ind': o.ind = dropUndef({ left: tw(c, 'left') ?? tw(c, 'start'), right: tw(c, 'right') ?? tw(c, 'end'), firstLine: tw(c, 'firstLine'), hanging: tw(c, 'hanging') }); break;
      case 'contextualSpacing': o.contextualSpacing = onOff(c); break;
      case 'jc': o.jc = at(c, 'val'); break;
      case 'outlineLvl': o.outlineLvl = numAt(c, 'val'); break;
      case 'rPr': o.markRPr = parseRPr(c, theme); break;
      case 'sectPr': o.sectPr = c; break;
      case 'framePr': o.frame = c; break;
      case 'suppressAutoHyphens': break;
      default:
    }
  }
  return o;
}
const onOffAttr = (v) => !(v === '0' || v === 'false' || v === 'off');
function parseRPr(el, theme) {
  const o = {};
  if (!el) return o;
  for (const c of el.children) {
    switch (c.localName) {
      case 'rStyle': o.style = at(c, 'val'); break;
      case 'rFonts': o.fonts = dropUndef({ ascii: at(c, 'ascii') || undefined, hAnsi: at(c, 'hAnsi') || undefined, asciiTheme: at(c, 'asciiTheme') || undefined, hAnsiTheme: at(c, 'hAnsiTheme') || undefined, cs: at(c, 'cs') || undefined }); break;
      case 'b': o.b = onOff(c); break;
      case 'i': o.i = onOff(c); break;
      case 'caps': o.caps = onOff(c); break;
      case 'smallCaps': o.smallCaps = onOff(c); break;
      case 'strike': o.strike = onOff(c) ? 'single' : false; break;
      case 'dstrike': if (onOff(c)) o.strike = 'double'; break;
      case 'vanish': o.vanish = onOff(c); break;
      case 'webHidden': o.webHidden = onOff(c); break;
      case 'color': { const col = wordColor(c, theme); o.color = col || 'auto'; break; }
      case 'sz': o.sz = numAt(c, 'val', 22) / 2; break;
      case 'u': { const v = at(c, 'val'); o.u = !v || v === 'none' ? 'none' : v === 'double' ? 'double' : /dot/.test(v) ? 'dotted' : /dash/.test(v) ? 'dash' : 'single'; o.uColor = at(c, 'color') && at(c, 'color') !== 'auto' ? hexToRgb(at(c, 'color')) : undefined; break; }
      case 'highlight': { const v = HIGHLIGHTS[at(c, 'val')]; o.highlight = v ? hexToRgb(v) : null; break; }
      case 'shd': { const f = shadeFill(c, theme); if (f !== undefined) o.shd = f; break; }
      case 'vertAlign': { const v = at(c, 'val'); o.vert = v === 'superscript' || v === 'subscript' ? v : null; break; }
      case 'spacing': o.spacing = numAt(c, 'val', 0) / 20; break;
      case 'position': o.position = numAt(c, 'val', 0) / 2; break;
      case 'w': o.scaleX = numAt(c, 'val', 100) / 100; break;
      default:
    }
  }
  return o;
}
function mergeProps(a, b) {
  if (!b) return a ? { ...a } : {};
  const o = { ...(a || {}) };
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    if ((k === 'ind' || k === 'spacing' || k === 'fonts' || k === 'pBdr' || k === 'numPr') && o[k] && typeof v === 'object') o[k] = { ...o[k], ...v };
    else if (k === 'tabs' && o.tabs) {
      const clears = v.filter((t) => t.align === 'clear').map((t) => t.pos);
      o.tabs = [...o.tabs.filter((t) => !clears.some((p) => Math.abs(p - t.pos) < 0.5)), ...v.filter((t) => t.align !== 'clear')];
    } else if (k === 'markRPr') o.markRPr = mergeProps(o.markRPr, v);
    else o[k] = v;
  }
  return o;
}

/* ---------- Numbering (lists) ---------- */
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const toRoman = (n) => { let s = ''; for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v; } return s; };
const toLetters = (n) => { const c = String.fromCharCode(97 + ((n - 1) % 26)); return c.repeat(Math.floor((n - 1) / 26) + 1); };
const ORD_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
const ORDINALS = ['Zeroth', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth'];
function formatNumber(n, fmt) {
  switch (fmt) {
    case 'upperRoman': return toRoman(n).toUpperCase();
    case 'lowerRoman': return toRoman(n);
    case 'upperLetter': return toLetters(n).toUpperCase();
    case 'lowerLetter': return toLetters(n);
    case 'decimalZero': return n < 10 ? `0${n}` : String(n);
    case 'ordinal': { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
    case 'cardinalText': return ORD_WORDS[n] || String(n);
    case 'ordinalText': return ORDINALS[n] || String(n);
    case 'none': return '';
    case 'bullet': return '';
    default: return String(n);
  }
}
function parseNumbering(pkg, partPath, theme) {
  const out = { abstracts: new Map(), nums: new Map() };
  const doc = partPath && pkg.xml(partPath);
  if (!doc) return out;
  const parseLvl = (l) => ({
    ilvl: numAt(l, 'ilvl', 0),
    start: kid(l, 'start') ? numAt(kid(l, 'start'), 'val', 1) : 1,
    fmt: kid(l, 'numFmt') ? at(kid(l, 'numFmt'), 'val') : 'decimal',
    text: kid(l, 'lvlText') ? at(kid(l, 'lvlText'), 'val') ?? '' : '',
    jc: kid(l, 'lvlJc') ? at(kid(l, 'lvlJc'), 'val') : 'left',
    suff: kid(l, 'suff') ? at(kid(l, 'suff'), 'val') : 'tab',
    legal: !!kid(l, 'isLgl'),
    pPr: parsePPr(kid(l, 'pPr'), theme),
    rPr: parseRPr(kid(l, 'rPr'), theme),
  });
  for (const a of kids(doc.documentElement, 'abstractNum')) {
    const levels = [];
    for (const l of kids(a, 'lvl')) { const lv = parseLvl(l); levels[lv.ilvl] = lv; }
    out.abstracts.set(at(a, 'abstractNumId'), { levels, numStyleLink: kid(a, 'numStyleLink') ? at(kid(a, 'numStyleLink'), 'val') : null, styleLink: kid(a, 'styleLink') ? at(kid(a, 'styleLink'), 'val') : null });
  }
  for (const n of kids(doc.documentElement, 'num')) {
    const overrides = new Map();
    for (const o of kids(n, 'lvlOverride')) {
      const il = numAt(o, 'ilvl', 0);
      overrides.set(il, { start: kid(o, 'startOverride') ? numAt(kid(o, 'startOverride'), 'val', 1) : null, lvl: kid(o, 'lvl') ? parseLvl(kid(o, 'lvl')) : null });
    }
    out.nums.set(at(n, 'numId'), { abs: kid(n, 'abstractNumId') ? at(kid(n, 'abstractNumId'), 'val') : null, overrides });
  }
  return out;
}

/* ---------- The document ---------- */
class DocxDoc {
  constructor(bytes) {
    this.pkg = new OfficePackage(bytes);
    const main = this.pkg.relByType('', '/officeDocument');
    this.main = main ? main.target : 'word/document.xml';
    if (!this.pkg.has(this.main)) throw new Error("This doesn't look like a Word document.");
    const rel = (t) => { const r = this.pkg.relByType(this.main, t); return r ? r.target : null; };
    this.theme = readTheme(this.pkg, rel('/theme'));
    this.numbering = parseNumbering(this.pkg, rel('/numbering'), this.theme);
    this.counters = new Map();
    this.numSeen = new Set();
    this.readStyles(rel('/styles'));
    this.readSettings(rel('/settings'));
    this.fontFamilies = this.readFontTable(rel('/fontTable'));
    this.footnotePart = rel('/footnotes');
    this.endnotePart = rel('/endnotes');
    this.notes = new Map();
    this.endnotes = [];
    this.missingImages = 0;
    this.unsupported = new Set();
    this.drawingCount = 0;
  }
  readStyles(partPath) {
    this.styles = new Map();
    this.defaultParaStyle = null;
    this.defaults = { pPr: {}, rPr: {} };
    const doc = partPath && this.pkg.xml(partPath);
    if (!doc) return;
    const dd = kid(doc.documentElement, 'docDefaults');
    this.defaults.rPr = parseRPr(xpath(dd, 'rPrDefault', 'rPr'), this.theme);
    this.defaults.pPr = parsePPr(xpath(dd, 'pPrDefault', 'pPr'), this.theme);
    for (const s of kids(doc.documentElement, 'style')) {
      const id = at(s, 'styleId');
      const st = {
        id, type: at(s, 'type'), basedOn: kid(s, 'basedOn') ? at(kid(s, 'basedOn'), 'val') : null,
        name: kid(s, 'name') ? at(kid(s, 'name'), 'val') : id,
        pPr: parsePPr(kid(s, 'pPr'), this.theme), rPr: parseRPr(kid(s, 'rPr'), this.theme),
        tblEl: kid(s, 'tblPr'), tcEl: kid(s, 'tcPr'), trEl: kid(s, 'trPr'),
        cond: kids(s, 'tblStylePr').map((c) => ({ type: at(c, 'type'), pPr: parsePPr(kid(c, 'pPr'), this.theme), rPr: parseRPr(kid(c, 'rPr'), this.theme), tcEl: kid(c, 'tcPr'), tblEl: kid(c, 'tblPr') })),
      };
      this.styles.set(id, st);
      if (st.type === 'paragraph' && onOffAttr(at(s, 'default') || '0') && at(s, 'default') != null) this.defaultParaStyle = id;
      if (st.type === 'table' && at(s, 'default') === '1') this.defaultTableStyle = id;
    }
    this.styleCache = new Map();
  }
  readSettings(partPath) {
    this.defaultTab = 36;
    this.evenOdd = false;
    this.compatMode = 12;
    const doc = partPath && this.pkg.xml(partPath);
    if (!doc) return;
    const dt = kid(doc.documentElement, 'defaultTabStop');
    if (dt) this.defaultTab = Math.max(6, numAt(dt, 'val', 720) / 20);
    this.evenOdd = onOff(kid(doc.documentElement, 'evenAndOddHeaders')) || false;
    this.doNotExpandShiftReturn = !!xpath(doc.documentElement, 'compat', 'doNotExpandShiftReturn');
    // Without this compatibility flag Word uses the larger of "space after" and the next "space before" instead of adding them.
    this.addParaSpacing = onOff(xpath(doc.documentElement, 'compat', 'doNotUseHTMLParagraphAutoSpacing')) || false;
    this.splitBreakMark = onOff(xpath(doc.documentElement, 'compat', 'splitPgBreakAndParaMark')) || false;
    const cm = kids(kid(doc.documentElement, 'compat'), 'compatSetting').find((c) => at(c, 'name') === 'compatibilityMode');
    // Files without the setting open in Word 2007 mode.
    this.compatMode = cm ? numAt(cm, 'val', 12) : 12;
  }
  readFontTable(partPath) {
    const out = new Map();
    const doc = partPath && this.pkg.xml(partPath);
    if (!doc) return out;
    for (const f of kids(doc.documentElement, 'font')) {
      const fam = kid(f, 'family'), pitch = kid(f, 'pitch');
      out.set(at(f, 'name'), { family: fam ? at(fam, 'val') : null, fixed: pitch && at(pitch, 'val') === 'fixed', alt: kid(f, 'altName') ? at(kid(f, 'altName'), 'val') : null });
    }
    return out;
  }
  /* Properties of a style and everything it's based on. */
  style(id) {
    if (!id || !this.styles.has(id)) return null;
    if (this.styleCache.has(id)) return this.styleCache.get(id);
    const chain = [];
    for (let s = this.styles.get(id), guard = 0; s && guard < 30; s = this.styles.get(s.basedOn), guard++) chain.unshift(s);
    const out = { pPr: {}, rPr: {}, tbl: [], tc: [], tr: [], cond: [], ids: chain.map((s) => s.id) };
    for (const s of chain) {
      out.pPr = mergeProps(out.pPr, s.pPr);
      out.rPr = mergeProps(out.rPr, s.rPr);
      if (s.tblEl) out.tbl.push(s.tblEl);
      if (s.tcEl) out.tc.push(s.tcEl);
      if (s.trEl) out.tr.push(s.trEl);
      out.cond.push(...s.cond);
    }
    this.styleCache.set(id, out);
    return out;
  }
  /* The font name Word would use for Latin text. */
  fontName(rp) {
    const f = rp.fonts || {};
    const theme = (t) => (t && /^major/.test(t) ? this.theme.major : t ? this.theme.minor : null);
    let name = f.ascii || theme(f.asciiTheme) || f.hAnsi || theme(f.hAnsiTheme) || this.theme.minor || 'Calibri';
    // Fonts we don't know: use the font table's hint (roman = serif, modern = fixed width).
    if (!FONT_MAP.some(([re]) => re.test(name.toLowerCase())) && this.fontFamilies.has(name)) {
      const info = this.fontFamilies.get(name);
      if (info.fixed || info.family === 'modern') name = 'Courier New';
      else if (info.family === 'roman') name = name.toLowerCase().includes('serif') ? name : `${name} serif`;
    }
    return name;
  }
  runFont(rp, link) {
    const color = rp.color && rp.color !== 'auto' ? rp.color : [0, 0, 0];
    return {
      name: this.fontName(rp), bold: !!rp.b, italic: !!rp.i, size: rp.sz || 10, color,
      underline: rp.u && rp.u !== 'none' ? rp.u : null, underlineColor: rp.uColor, strike: rp.strike || null,
      caps: !!rp.caps, smallCaps: !!rp.smallCaps && !rp.caps, vert: rp.vert || null,
      highlight: rp.highlight || (rp.shd ? rp.shd : null), spacing: rp.spacing || 0, position: rp.position || 0, link: link || null,
    };
  }

  /* ---------- Lists ---------- */
  listLabel(numPr, paraRPr) {
    if (!numPr || numPr.numId == null || numPr.numId === '0') return null;
    const num = this.numbering.nums.get(numPr.numId);
    if (!num) return null;
    let abs = this.numbering.abstracts.get(num.abs);
    if (abs && !abs.levels.length && abs.numStyleLink) {
      // A list that points at a numbering style.
      const st = this.style(abs.numStyleLink);
      const linked = st && st.pPr.numPr && this.numbering.nums.get(st.pPr.numPr.numId);
      if (linked) abs = this.numbering.abstracts.get(linked.abs) || abs;
    }
    if (!abs) return null;
    const ilvl = clamp(numPr.ilvl || 0, 0, 8);
    const ov = num.overrides.get(ilvl);
    const lvl = (ov && ov.lvl) || abs.levels[ilvl];
    if (!lvl) return null;
    const key = num.abs;
    if (!this.counters.has(key)) this.counters.set(key, []);
    const counts = this.counters.get(key);
    if (!this.numSeen.has(numPr.numId)) {
      this.numSeen.add(numPr.numId);
      for (const [il, o] of num.overrides) if (o.start != null) counts[il] = o.start - 1;
    }
    const startOf = (k) => { const o = num.overrides.get(k); return (o && o.lvl && o.lvl.start) || (abs.levels[k] ? abs.levels[k].start : 1); };
    counts[ilvl] = (counts[ilvl] == null ? startOf(ilvl) - 1 : counts[ilvl]) + 1;
    for (let k = ilvl + 1; k < 9; k++) counts[k] = null;
    let text;
    if (lvl.fmt === 'bullet') text = lvl.text;
    else {
      text = (lvl.text || '').replace(/%(\d)/g, (_, d) => {
        const k = Number(d) - 1;
        const lv = abs.levels[k] || lvl;
        const n = counts[k] == null ? startOf(k) : counts[k];
        return formatNumber(n, lvl.legal ? 'decimal' : lv.fmt);
      });
    }
    const rp = mergeProps(paraRPr, lvl.rPr); // the number looks like the paragraph mark, plus the level's own formatting
    let glyph = null;
    if (text && rp.fonts && /symbol|wingdings|webdings/i.test(rp.fonts.ascii || rp.fonts.hAnsi || '')) {
      const symbolFont = /symbol/i.test(rp.fonts.ascii || rp.fonts.hAnsi || '');
      text = Array.from(text, (ch) => symbolChar(ch.codePointAt(0), rp.fonts.ascii || rp.fonts.hAnsi)).join('');
      rp.fonts = { ascii: 'Arial' };
      // Symbol's bullet is a big round dot (Adobe metrics: 0.36 em wide, centred 0.29 em up); drawn as a circle.
      if (symbolFont && text === '•') glyph = { dot: { cx: 0.23, cy: 0.293, r: 0.18 } };
    } else if (text && /[-]/.test(text)) {
      text = Array.from(text, (ch) => (ch.codePointAt(0) >= 0xF000 && ch.codePointAt(0) <= 0xF0FF ? symbolChar(ch.codePointAt(0), 'symbol') : ch)).join('');
    }
    if (text === '' && lvl.fmt !== 'none') return null;
    return { text, rPr: rp, suff: lvl.suff, jc: lvl.jc, pPr: lvl.pPr, glyph };
  }

  /* ---------- Parts ---------- */
  sectionsAndBlocks() {
    const doc = this.pkg.xml(this.main);
    if (!doc) throw new Error("This Word file couldn't be read (its contents are damaged or too deeply nested).");
    // A few generators write more than one body; Word shows them one after another.
    const bodies = kids(doc.documentElement, 'body');
    const body = bodies[bodies.length - 1] || null;
    const bg = kid(doc.documentElement, 'background');
    this.pageColor = bg ? wordColor(bg, this.theme, 'color') : null;
    this.readNotes();
    const ctx = { part: this.main, fields: [], tableStyle: null };
    const blocks = bodies.flatMap((b) => this.parseBlocks(b, ctx));
    const sections = [];
    let cur = [];
    for (const b of blocks) {
      cur.push(b);
      if (b.kind === 'p' && b.sectPr) { sections.push({ el: b.sectPr, blocks: cur }); cur = []; }
    }
    sections.push({ el: kid(body, 'sectPr'), blocks: cur });
    return sections.map((s) => ({ ...this.readSection(s.el), blocks: s.blocks }));
  }
  readSection(el) {
    const pgSz = kid(el, 'pgSz'), pgMar = kid(el, 'pgMar');
    let w = tw(pgSz, 'w') || 612, hgt = tw(pgSz, 'h') || 792;
    if (at(pgSz, 'orient') === 'landscape' && w < hgt) [w, hgt] = [hgt, w];
    const m = {
      top: Math.abs(tw(pgMar, 'top') ?? 72), bottom: Math.abs(tw(pgMar, 'bottom') ?? 72), left: tw(pgMar, 'left') ?? 72, right: tw(pgMar, 'right') ?? 72,
      header: tw(pgMar, 'header') ?? 36, footer: tw(pgMar, 'footer') ?? 36, gutter: tw(pgMar, 'gutter') ?? 0,
    };
    const cols = kid(el, 'cols');
    const refs = (name) => {
      const out = {};
      for (const r of kids(el, name)) out[at(r, 'type') || 'default'] = at(r, 'id');
      return out;
    };
    const pgNum = kid(el, 'pgNumType');
    return {
      w, h: hgt, m,
      cols: cols ? Math.max(1, numAt(cols, 'num', 1)) : 1, colSpace: cols ? (tw(cols, 'space') ?? 36) : 36,
      type: kid(el, 'type') ? at(kid(el, 'type'), 'val') : 'nextPage',
      titlePg: onOff(kid(el, 'titlePg')) || false,
      headers: refs('headerReference'), footers: refs('footerReference'),
      pgStart: pgNum && at(pgNum, 'start') != null ? numAt(pgNum, 'start', 1) : null,
      vAlign: kid(el, 'vAlign') ? at(kid(el, 'vAlign'), 'val') : 'top',
    };
  }
  /* A header or footer story, by relationship id. */
  story(rid) {
    if (!rid) return null;
    if (!this.stories) this.stories = new Map();
    if (this.stories.has(rid)) return this.stories.get(rid);
    const r = this.pkg.rels(this.main).get(rid);
    const doc = r && this.pkg.has(r.target) ? this.pkg.xml(r.target) : null;
    const blocks = doc ? this.parseBlocks(doc.documentElement, { part: r.target, fields: [], tableStyle: null, story: true }) : null;
    this.stories.set(rid, blocks);
    return blocks;
  }
  readNotes() {
    for (const [partPath, endnotes] of [[this.footnotePart, false], [this.endnotePart, true]]) {
      const doc = partPath && this.pkg.xml(partPath);
      if (!doc) continue;
      for (const n of doc.documentElement.children) {
        const type = at(n, 'type');
        if (type && type !== 'normal') continue;
        const id = at(n, 'id');
        this.notes.set(`${endnotes ? 'e' : 'f'}${id}`, { el: n, part: partPath, endnote: endnotes });
      }
    }
  }
  noteBlocks(note) {
    const n = this.notes.get(note.key);
    if (!n) return [];
    if (!n.blocks) n.blocks = this.parseBlocks(n.el, { part: n.part, fields: [], tableStyle: null, noteLabel: note.label, story: true });
    return n.blocks;
  }

  /* ---------- Blocks ---------- */
  parseBlocks(container, ctx) {
    const out = [];
    eachKid(container, (c) => {
      switch (c.localName) {
        case 'p': out.push(this.parseParagraph(c, ctx)); break;
        case 'tbl': out.push(this.parseTable(c, ctx)); break;
        case 'sdt': out.push(...this.parseBlocks(kid(c, 'sdtContent'), ctx)); break;
        case 'customXml': case 'ins': case 'moveTo': out.push(...this.parseBlocks(c, ctx)); break;
        default:
      }
    });
    return out;
  }
  paraProps(pEl, ctx) {
    const direct = parsePPr(kid(pEl, 'pPr'), this.theme);
    const styleId = direct.style || this.defaultParaStyle;
    const st = this.style(styleId);
    const tblSt = ctx.tableStyle;
    let pp = mergeProps(this.defaults.pPr, tblSt ? tblSt.pPr : null);
    let rp = mergeProps(this.defaults.rPr, tblSt ? tblSt.rPr : null);
    if (st) { pp = mergeProps(pp, st.pPr); rp = mergeProps(rp, st.rPr); }
    const numPr = direct.numPr || (st && st.pPr.numPr);
    const markRp = mergeProps(rp, direct.markRPr ? { ...direct.markRPr, style: undefined } : null);
    let label = null;
    if (numPr && numPr.numId != null) {
      label = this.listLabel({ numId: numPr.numId, ilvl: numPr.ilvl ?? (st && st.pPr.numPr ? st.pPr.numPr.ilvl : 0) ?? 0 }, markRp);
      if (label) pp = mergeProps(pp, label.pPr);
    }
    pp = mergeProps(pp, direct);
    return { pp, rp, markRp, styleId, label };
  }
  parseParagraph(pEl, ctx) {
    const { pp, rp, markRp, styleId, label } = this.paraProps(pEl, ctx);
    const pieces = [];
    const floats = [];
    const notes = [];
    const block = { kind: 'p', pp, styleId, pieces, floats, notes, sectPr: pp.sectPr || null, markFont: this.runFont(markRp) };
    if (label) block.label = { text: label.text, font: this.runFont(label.rPr), suff: label.suff, jc: label.jc, glyph: label.glyph };
    this.parseInline(pEl, ctx, { rp, pieces, floats, notes, link: null });
    return block;
  }
  /* Runs and the containers around them. */
  parseInline(el, ctx, st) {
    eachKid(el, (c) => {
      switch (c.localName) {
        case 'r': this.parseRun(c, ctx, st); break;
        case 'hyperlink': {
          const rid = at(c, 'id');
          const rel = rid ? this.pkg.rels(ctx.part).get(rid) : null;
          const url = rel && rel.external ? rel.target : null;
          this.parseInline(c, ctx, { ...st, link: url || st.link });
          break;
        }
        case 'fldSimple': {
          const instr = (at(c, 'instr') || '').trim();
          const name = instr.split(/\s+/)[0].toUpperCase();
          if (name === 'PAGE' || name === 'NUMPAGES' || name === 'SECTIONPAGES') {
            const rp = mergeProps(st.rp, parseRPr(xpath(c, 'r', 'rPr'), this.theme));
            st.pieces.push({ field: name, font: this.runFont(this.withCharStyle(rp), st.link) });
          } else {
            const m = instr.match(/^HYPERLINK\s+"([^"]+)"/i);
            this.parseInline(c, ctx, { ...st, link: m ? m[1] : st.link });
          }
          break;
        }
        case 'smartTag': case 'customXml': case 'ins': case 'moveTo': case 'dir': case 'bdo': this.parseInline(c, ctx, st); break;
        case 'sdt': this.parseInline(kid(c, 'sdtContent'), ctx, st); break;
        default:
      }
    });
  }
  withCharStyle(rp) {
    if (!rp.style) return rp;
    const cs = this.style(rp.style);
    return cs ? mergeProps(mergeProps(rp, cs.rPr), { ...rp, style: undefined }) : rp;
  }
  parseRun(r, ctx, st) {
    const direct = parseRPr(kid(r, 'rPr'), this.theme);
    let rp = mergeProps(st.rp, direct.style ? null : null);
    if (direct.style) { const cs = this.style(direct.style); if (cs) rp = mergeProps(rp, cs.rPr); }
    rp = mergeProps(rp, direct);
    const hidden = rp.vanish && !ctx.story;
    // A run can open, split and close a field by itself, so the field state is checked per element.
    let fieldTop, inInstr;
    const font = () => this.runFont(rp, (fieldTop && fieldTop.link) || st.link);
    for (const c of r.children) {
      fieldTop = ctx.fields[ctx.fields.length - 1];
      inInstr = !!(fieldTop && fieldTop.phase === 'instr');
      switch (c.localName) {
        case 't':
          if (inInstr || hidden) break;
          if (fieldTop && fieldTop.dynamic && fieldTop.phase === 'result') break;
          st.pieces.push({ text: (c.textContent || '').replace(/\t/g, ' '), font: font() });
          break;
        case 'tab': if (!inInstr && !hidden) st.pieces.push({ tab: true, font: font() }); break;
        case 'ptab': if (!inInstr && !hidden) st.pieces.push({ tab: true, ptab: at(c, 'alignment') || 'left', leader: at(c, 'leader'), font: font() }); break;
        case 'br': {
          if (inInstr || hidden) break;
          const type = at(c, 'type');
          st.pieces.push({ br: type === 'page' ? 'page' : type === 'column' ? 'column' : 'line', font: font() });
          break;
        }
        case 'cr': if (!inInstr && !hidden) st.pieces.push({ br: 'line', font: font() }); break;
        case 'noBreakHyphen': if (!inInstr && !hidden) st.pieces.push({ text: '-', font: font() }); break;
        case 'sym': if (!inInstr && !hidden) st.pieces.push({ text: symbolChar(parseInt(at(c, 'char') || '2022', 16), at(c, 'font')), font: { ...font(), name: 'Arial' } }); break;
        case 'fldChar': {
          const t = at(c, 'fldCharType');
          if (t === 'begin') ctx.fields.push({ phase: 'instr', instr: '' });
          else if (t === 'separate' && fieldTop) {
            fieldTop.phase = 'result';
            const instr = fieldTop.instr.trim();
            const name = instr.split(/\s+/)[0].toUpperCase();
            if (name === 'PAGE' || name === 'NUMPAGES' || name === 'SECTIONPAGES') { fieldTop.dynamic = true; if (!hidden) st.pieces.push({ field: name, font: font() }); }
            const m = instr.match(/^HYPERLINK\s+"([^"]+)"/i);
            if (m) fieldTop.link = m[1];
          } else if (t === 'end' && fieldTop) {
            // A page number field with no separate part still shows its value.
            if (fieldTop.phase === 'instr') {
              const name = fieldTop.instr.trim().split(/\s+/)[0].toUpperCase();
              if (name === 'PAGE' || name === 'NUMPAGES') st.pieces.push({ field: name, font: font() });
            }
            ctx.fields.pop();
          }
          break;
        }
        case 'instrText': if (fieldTop && fieldTop.phase === 'instr') fieldTop.instr += c.textContent || ''; break;
        case 'footnoteReference': case 'endnoteReference': {
          if (hidden) break;
          const endnote = c.localName === 'endnoteReference';
          const id = at(c, 'id');
          const number = endnote ? this.endnotes.length + 1 : (this.footCount = (this.footCount || 0) + 1);
          const label = endnote ? toRoman(number) : String(number);
          const note = { key: `${endnote ? 'e' : 'f'}${id}`, endnote, number, label };
          if (endnote) this.endnotes.push(note);
          st.notes.push(note);
          st.pieces.push({ text: label, noteRef: note, font: { ...font(), vert: 'superscript' } });
          break;
        }
        case 'footnoteRef': case 'endnoteRef':
          st.pieces.push({ text: ctx.noteLabel || '', font: { ...font(), vert: 'superscript' } });
          break;
        case 'drawing': if (!inInstr && !hidden) this.parseDrawing(c, ctx, st, font()); break;
        case 'pict': case 'object': if (!inInstr && !hidden) this.parseVml(c, ctx, st, font()); break;
        case 'AlternateContent': {
          // Treat the chosen content as if it were part of this run.
          const alt = altContent(c);
          if (alt) this.parseRun({ children: [...(kid(r, 'rPr') ? [kid(r, 'rPr')] : []), ...alt.children], localName: 'r' }, ctx, st);
          break;
        }
        default:
      }
    }
  }
  image(part, rid) {
    const rel = rid && this.pkg.rels(part).get(rid);
    if (!rel || rel.external) return null;
    const bytes = this.pkg.bytes(rel.target);
    if (!bytes) return null;
    return { bytes, name: rel.target, ext: extOf(rel.target) };
  }
  /* Pictures, shapes and text boxes from a drawing. Inline ones become boxes in the line; anchored ones float. */
  parseDrawing(el, ctx, st, font) {
    const inline = kid(el, 'inline'), anchor = kid(el, 'anchor');
    const node = inline || anchor;
    if (!node) return;
    const ext = kid(node, 'extent');
    const w = numAt(ext, 'cx', 0) / 12700, hgt = numAt(ext, 'cy', 0) / 12700;
    const gd = xpath(node, 'graphic', 'graphicData');
    const item = this.graphicItem(gd, ctx, w, hgt);
    if (!item) return;
    if (inline) {
      const dist = (n) => numAt(node, n, 0) / 12700;
      st.pieces.push({ box: { w: w + dist('distL') + dist('distR'), h: hgt + dist('distT') + dist('distB'), iw: w, ih: hgt, item, pad: [dist('distL'), dist('distT')] }, font });
      return;
    }
    const posH = kid(anchor, 'positionH'), posV = kid(anchor, 'positionV');
    const pos = (p) => p ? { rel: at(p, 'relativeFrom'), offset: kid(p, 'posOffset') ? parseFloat(kid(p, 'posOffset').textContent) / 12700 : null, align: kid(p, 'align') ? kid(p, 'align').textContent.trim() : null, pct: kid(p, 'pctPosHOffset') || kid(p, 'pctPosVOffset') ? parseFloat((kid(p, 'pctPosHOffset') || kid(p, 'pctPosVOffset')).textContent) / 100000 : null } : { rel: 'column', offset: 0 };
    let wrap = 'none';
    for (const k of ['wrapNone', 'wrapSquare', 'wrapTight', 'wrapThrough', 'wrapTopAndBottom']) if (kid(anchor, k)) wrap = k.slice(4).toLowerCase();
    const simple = onOffAttr(at(anchor, 'simplePos') || '0') && kid(anchor, 'simplePos');
    st.floats.push({
      item, w, h: hgt, h_: pos(posH), v_: pos(posV), behind: onOffAttr(at(anchor, 'behindDoc') || '0'), wrap,
      simple: simple ? { x: numAt(simple, 'x', 0) / 12700, y: numAt(simple, 'y', 0) / 12700 } : null,
      z: numAt(anchor, 'relativeHeight', 0), dist: ['distT', 'distB', 'distL', 'distR'].map((n) => numAt(anchor, n, 0) / 12700),
    });
  }
  graphicItem(gd, ctx, w, hgt) {
    if (!gd) return null;
    const pic = kid(gd, 'pic');
    if (pic) return this.picItem(pic, ctx);
    const wsp = kid(gd, 'wsp');
    if (wsp) return this.shapeItem(wsp, ctx, w, hgt);
    const wgp = kid(gd, 'wgp');
    if (wgp) return this.groupItem(wgp, ctx);
    const wpc = kid(gd, 'wpc');
    if (wpc) return this.groupItem(wpc, ctx);
    this.unsupported.add(/chart/.test(at(gd, 'uri') || '') ? 'chart' : 'drawing');
    return { kind: 'placeholder', label: /chart/.test(at(gd, 'uri') || '') ? 'Chart' : 'Drawing' };
  }
  picItem(pic, ctx) {
    const blipFill = kid(pic, 'blipFill');
    const blip = kid(blipFill, 'blip');
    const img = this.image(ctx.part, blip && (at(blip, 'embed') || at(blip, 'link')));
    if (!img) { this.missingImages++; return { kind: 'placeholder', label: 'Picture' }; }
    const sr = kid(blipFill, 'srcRect');
    const crop = sr ? ['l', 't', 'r', 'b'].map((k) => numAt(sr, k, 0) / 100000) : null;
    const xfrm = xpath(pic, 'spPr', 'xfrm');
    return { kind: 'image', img, crop, rot: xfrm ? numAt(xfrm, 'rot', 0) / 60000 : 0, flipH: xfrm && at(xfrm, 'flipH') === '1', flipV: xfrm && at(xfrm, 'flipV') === '1' };
  }
  shapeItem(wsp, ctx, w, hgt) {
    const spPr = kid(wsp, 'spPr');
    const { fill, line } = shapePaint(spPr, kid(wsp, 'style'), this.theme);
    if (fill && fill.image) { fill.img = this.image(ctx.part, fill.image); if (!fill.img) fill.color = [0.9, 0.9, 0.9]; }
    const txbx = kid(wsp, 'txbx');
    const content = txbx ? kid(txbx, 'txbxContent') : null;
    const bodyPr = kid(wsp, 'bodyPr');
    const ins = (n, d) => (bodyPr && at(bodyPr, n) != null ? numAt(bodyPr, n, 0) / 12700 : d);
    const xfrm = xpath(spPr, 'xfrm');
    return {
      kind: 'shape', geom: parseGeometry(spPr), fill, line,
      blocks: content ? this.parseBlocks(content, { ...ctx, fields: [] }) : null,
      inset: [ins('lIns', 7.2), ins('tIns', 3.6), ins('rIns', 7.2), ins('bIns', 3.6)],
      anchor: bodyPr ? at(bodyPr, 'anchor') || 't' : 't',
      rot: xfrm ? numAt(xfrm, 'rot', 0) / 60000 : 0,
      flipH: xfrm && at(xfrm, 'flipH') === '1', flipV: xfrm && at(xfrm, 'flipV') === '1',
      w, h: hgt,
    };
  }
  groupItem(grp, ctx) {
    const xfrm = xpath(grp, 'grpSpPr', 'xfrm');
    const off = kid(xfrm, 'chOff'), ext = kid(xfrm, 'chExt');
    const ch = { x: numAt(off, 'x', 0), y: numAt(off, 'y', 0), w: numAt(ext, 'cx', 1), h: numAt(ext, 'cy', 1) };
    const children = [];
    eachKid(grp, (c) => {
      const cx = xpath(c, 'spPr', 'xfrm') || xpath(c, 'grpSpPr', 'xfrm');
      if (!cx) return;
      const o = kid(cx, 'off'), e = kid(cx, 'ext');
      const box = { x: numAt(o, 'x', 0), y: numAt(o, 'y', 0), w: numAt(e, 'cx', 0), h: numAt(e, 'cy', 0) };
      let item = null;
      if (c.localName === 'wsp') item = this.shapeItem(c, ctx, box.w / 12700, box.h / 12700);
      else if (c.localName === 'pic') item = this.picItem(c, ctx);
      else if (c.localName === 'grpSp' || c.localName === 'wgp') item = this.groupItem(c, ctx);
      if (item) children.push({ box, item });
    });
    return { kind: 'group', ch, children };
  }
  /* Old-style (VML) pictures and text boxes. */
  parseVml(el, ctx, st, font) {
    const shape = Array.from(el.querySelectorAll('*')).find((e) => /^(shape|rect|roundrect|oval|image)$/.test(e.localName));
    if (!shape) return;
    const css = {};
    for (const part of (at(shape, 'style') || '').split(';')) { const [k, v] = part.split(':').map((x) => x && x.trim()); if (k) css[k] = v; }
    const len = (v) => { if (!v) return 0; const n = parseFloat(v); if (/in$/.test(v)) return n * 72; if (/cm$/.test(v)) return (n * 72) / 2.54; if (/mm$/.test(v)) return (n * 72) / 25.4; if (/px$/.test(v)) return n * 0.75; if (/emu$/i.test(v)) return n / 12700; return n; };
    const w = len(css.width), hgt = len(css.height);
    const imd = Array.from(shape.children).find((e) => e.localName === 'imagedata');
    const tb = Array.from(shape.children).find((e) => e.localName === 'textbox');
    let item = null;
    if (imd) {
      const img = this.image(ctx.part, at(imd, 'id'));
      item = img ? { kind: 'image', img, crop: null } : { kind: 'placeholder', label: 'Picture' };
    } else {
      const fillc = at(shape, 'fillcolor');
      const filled = at(shape, 'filled') !== 'f' && at(shape, 'filled') !== 'false';
      const stroked = at(shape, 'stroked') !== 'f' && at(shape, 'stroked') !== 'false';
      const content = tb ? kid(tb, 'txbxContent') : null;
      item = {
        kind: 'shape', geom: presetGeometry(shape.localName === 'oval' ? 'ellipse' : shape.localName === 'roundrect' ? 'roundRect' : 'rect'),
        fill: filled && fillc ? { color: hexToRgb(fillc.replace('#', '').slice(0, 6)) || [1, 1, 1] } : null,
        line: stroked && (at(shape, 'strokecolor') || !tb) ? { color: hexToRgb((at(shape, 'strokecolor') || '#000000').replace('#', '').slice(0, 6)) || [0, 0, 0], width: len(at(shape, 'strokeweight') || '0.75pt') || 0.75 } : null,
        blocks: content ? this.parseBlocks(content, { ...ctx, fields: [] }) : null, inset: [7.2, 3.6, 7.2, 3.6], anchor: 't', w, h: hgt,
      };
    }
    if (!w || !hgt) return;
    if (css.position === 'absolute') {
      const relH = css['mso-position-horizontal-relative'] || 'column', relV = css['mso-position-vertical-relative'] || 'paragraph';
      st.floats.push({ item, w, h: hgt, h_: { rel: relH === 'text' ? 'column' : relH, offset: len(css['margin-left'] || css.left), align: css['mso-position-horizontal'] && css['mso-position-horizontal'] !== 'absolute' ? css['mso-position-horizontal'] : null }, v_: { rel: relV === 'text' ? 'paragraph' : relV, offset: len(css['margin-top'] || css.top), align: css['mso-position-vertical'] && css['mso-position-vertical'] !== 'absolute' ? css['mso-position-vertical'] : null }, behind: /^-/.test(css['z-index'] || ''), wrap: 'none', z: parseInt(css['z-index'] || '0', 10) || 0, dist: [0, 0, 0, 0] });
    } else {
      st.pieces.push({ box: { w, h: hgt, iw: w, ih: hgt, item, pad: [0, 0] }, font });
    }
  }

  /* ---------- Tables ---------- */
  parseTable(tblEl, ctx) {
    const tblPrEl = kid(tblEl, 'tblPr');
    const styleId = kid(tblPrEl, 'tblStyle') ? at(kid(tblPrEl, 'tblStyle'), 'val') : this.defaultTableStyle;
    const ts = this.style(styleId);
    const props = { borders: {}, cellMar: { left: 5.4, right: 5.4, top: 0, bottom: 0 }, ind: 0, jc: 'left', width: null, layout: 'autofit', shd: null };
    const readTblPr = (el) => {
      if (!el) return;
      for (const c of el.children) {
        switch (c.localName) {
          case 'tblBorders': for (const b of c.children) props.borders[{ start: 'left', end: 'right' }[b.localName] || b.localName] = parseBorder(b, this.theme); break;
          case 'tblCellMar': for (const m of c.children) props.cellMar[{ start: 'left', end: 'right' }[m.localName] || m.localName] = (numAt(m, 'w', 0)) / 20; break;
          case 'tblInd': props.ind = (numAt(c, 'w', 0)) / 20; break;
          case 'jc': props.jc = at(c, 'val'); break;
          case 'tblW': props.width = { type: at(c, 'type'), w: numAt(c, 'w', 0), raw: at(c, 'w') }; break;
          case 'tblLayout': props.layout = at(c, 'type') || 'autofit'; break;
          case 'shd': { const f = shadeFill(c, this.theme); if (f) props.shd = f; break; }
          case 'tblLook': props.look = c; break;
          default:
        }
      }
    };
    if (ts) for (const el of ts.tbl) readTblPr(el);
    readTblPr(tblPrEl);
    const lookEl = props.look;
    const lookVal = lookEl ? parseInt(at(lookEl, 'val') || '0', 16) : 0x04A0;
    const flag = (attr, bit) => { const v = lookEl && at(lookEl, attr); return v != null ? onOffAttr(v) : !!(lookVal & bit); };
    const look = { firstRow: flag('firstRow', 0x20), lastRow: flag('lastRow', 0x40), firstCol: flag('firstColumn', 0x80), lastCol: flag('lastColumn', 0x100), noHBand: flag('noHBand', 0x200), noVBand: flag('noVBand', 0x400) };
    const grid = kids(kid(tblEl, 'tblGrid'), 'gridCol').map((g) => numAt(g, 'w', 0) / 20);
    const rows = [];
    const rowEls = [];
    eachKid(tblEl, (c) => { if (c.localName === 'tr') rowEls.push(c); else if (c.localName === 'sdt') eachKid(kid(c, 'sdtContent'), (x) => { if (x.localName === 'tr') rowEls.push(x); }); });
    const nRows = rowEls.length;
    rowEls.forEach((tr, ri) => {
      const trPr = kid(tr, 'trPr');
      const hEl = kid(trPr, 'trHeight');
      const row = { height: hEl ? numAt(hEl, 'val', 0) / 20 : 0, hRule: hEl ? at(hEl, 'hRule') || 'atLeast' : 'auto', header: onOff(kid(trPr, 'tblHeader')) || false, cantSplit: onOff(kid(trPr, 'cantSplit')) || false, cells: [], before: kid(trPr, 'gridBefore') ? numAt(kid(trPr, 'gridBefore'), 'val', 0) : 0 };
      const cellEls = [];
      eachKid(tr, (c) => { if (c.localName === 'tc') cellEls.push(c); else if (c.localName === 'sdt') eachKid(kid(c, 'sdtContent'), (x) => { if (x.localName === 'tc') cellEls.push(x); }); });
      let col = row.before;
      const nCells = cellEls.length;
      cellEls.forEach((tc, ci) => {
        const tcPr = kid(tc, 'tcPr');
        const span = kid(tcPr, 'gridSpan') ? numAt(kid(tcPr, 'gridSpan'), 'val', 1) : 1;
        const vm = kid(tcPr, 'vMerge');
        // Conditional formatting from the table style for this cell's position.
        const conds = [];
        if (ts && ts.cond.length) {
          const types = ['wholeTable'];
          if (!look.noVBand) types.push(((col - (look.firstCol ? 1 : 0)) % 2 === 0) ? 'band1Vert' : 'band2Vert');
          if (!look.noHBand) { const r = ri - (look.firstRow ? 1 : 0); types.push(r % 2 === 0 ? 'band1Horz' : 'band2Horz'); }
          if (look.firstCol && ci === 0) types.push('firstCol');
          if (look.lastCol && ci === nCells - 1) types.push('lastCol');
          if (look.firstRow && ri === 0) types.push('firstRow');
          if (look.lastRow && ri === nRows - 1) types.push('lastRow');
          if (look.firstRow && ri === 0 && look.firstCol && ci === 0) types.push('nwCell');
          if (look.firstRow && ri === 0 && look.lastCol && ci === nCells - 1) types.push('neCell');
          for (const t of types) for (const c of ts.cond) if (c.type === t) conds.push(c);
        }
        const cell = { col, span, vMerge: vm ? (at(vm, 'val') === 'restart' ? 'restart' : 'continue') : null, borders: {}, shd: null, mar: {}, vAlign: 'top', width: null };
        const readTcPr = (el) => {
          if (!el) return;
          for (const c of el.children) {
            switch (c.localName) {
              case 'tcBorders': for (const b of c.children) cell.borders[{ start: 'left', end: 'right' }[b.localName] || b.localName] = parseBorder(b, this.theme); break;
              case 'shd': { const f = shadeFill(c, this.theme); if (f !== undefined) cell.shd = f; break; }
              case 'tcMar': for (const m of c.children) cell.mar[{ start: 'left', end: 'right' }[m.localName] || m.localName] = numAt(m, 'w', 0) / 20; break;
              case 'vAlign': cell.vAlign = at(c, 'val'); break;
              case 'tcW': cell.width = { type: at(c, 'type'), w: numAt(c, 'w', 0) }; break;
              case 'noWrap': cell.noWrap = true; break;
              default:
            }
          }
        };
        for (const c of conds) { if (c.tcEl) readTcPr(c.tcEl); if (c.tblEl) { /* table-level borders for this condition */ const b = kid(c.tblEl, 'tblBorders'); if (b) for (const x of b.children) cell.borders['_' + x.localName] = parseBorder(x, this.theme); } }
        readTcPr(tcPr);
        if (cell.vMerge !== 'continue') {
          const condStyle = conds.length ? { pPr: conds.reduce((a, c) => mergeProps(a, c.pPr), ts.pPr), rPr: conds.reduce((a, c) => mergeProps(a, c.rPr), ts.rPr) } : ts;
          cell.blocks = this.parseBlocks(tc, { ...ctx, tableStyle: condStyle });
        } else cell.blocks = [];
        row.cells.push(cell);
        col += span;
      });
      rows.push(row);
    });
    return { kind: 'tbl', props, grid, rows, styleId };
  }
}
