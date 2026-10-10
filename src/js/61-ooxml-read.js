/* ---------- Reading Office files: zip parts, relationships, XML helpers, theme colors ---------- */
class OfficePackage {
  constructor(bytes) {
    try {
      this.files = fflate.unzipSync(bytes);
    } catch (e) {
      // Password-protected Office files (and the old .doc/.xls/.ppt formats) are not zip packages.
      if (bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0) {
        throw new Error('This file is password-protected or in an old Office format. Open it in Word, Excel or PowerPoint, remove the password (or use File › Save As to save it as a current .docx, .xlsx or .pptx), then try again.');
      }
      throw new Error("This file is damaged or isn't really an Office document.");
    }
    this.cache = new Map();
    this.relsCache = new Map();
  }
  has(path) { return !!this.files[path]; }
  bytes(path) { return this.files[path] || null; }
  text(path) { const b = this.files[path]; return b ? new TextDecoder('utf-8').decode(b) : null; }
  xml(path) {
    if (this.cache.has(path)) return this.cache.get(path);
    const t = this.text(path);
    let doc = null;
    if (t) {
      doc = new DOMParser().parseFromString(t, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) { console.warn('XML problem in', path); doc = null; }
    }
    this.cache.set(path, doc);
    return doc;
  }
  /* Relationships of a part: id -> { target (full path inside the zip, or a URL), type, external }. */
  rels(partPath) {
    if (this.relsCache.has(partPath)) return this.relsCache.get(partPath);
    const dir = partPath.includes('/') ? partPath.slice(0, partPath.lastIndexOf('/') + 1) : '';
    const name = partPath.slice(dir.length);
    const doc = this.xml(`${dir}_rels/${name}.rels`);
    const map = new Map();
    if (doc) {
      for (const r of doc.documentElement.children) {
        const external = r.getAttribute('TargetMode') === 'External';
        const t = r.getAttribute('Target') || '';
        map.set(r.getAttribute('Id'), { target: external ? t : resolvePath(dir, t), type: r.getAttribute('Type') || '', external });
      }
    }
    this.relsCache.set(partPath, map);
    return map;
  }
  relByType(partPath, typeEnd) {
    for (const r of this.rels(partPath).values()) if (r.type.endsWith(typeEnd)) return r;
    return null;
  }
}
function resolvePath(dir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dir + target).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

/* Element helpers that ignore namespace prefixes. */
const kids = (el, name) => (el ? Array.prototype.filter.call(el.children, (c) => !name || c.localName === name) : []);
const kid = (el, name) => {
  if (!el) return null;
  for (const c of el.children) if (c.localName === name) return c;
  return null;
};
const xpath = (el, ...names) => names.reduce((e, n) => kid(e, n), el);
function at(el, name) {
  if (!el) return null;
  const direct = el.getAttribute(name);
  if (direct != null) return direct;
  for (const a of el.attributes) if (a.localName === name) return a.value;
  return null;
}
const numAt = (el, name, d = null) => { const v = at(el, name); if (v == null || v === '') return d; const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
/* On/off properties: <w:b/> is on, <w:b w:val="0"/> is off. */
function onOff(el) {
  if (!el) return undefined;
  const v = at(el, 'val');
  return !(v === '0' || v === 'false' || v === 'off' || v === 'none');
}
/* mc:AlternateContent: use the modern choice if we understand it, otherwise the fallback. */
function altContent(el) {
  const choice = kid(el, 'Choice');
  if (choice) {
    const req = at(choice, 'Requires') || '';
    if (/^(wps|wpg|wpc|w14|w15|a14|v|o|p14|mc|cx[0-9]?|aink)?$/.test(req.trim()) || /\b(wps|wpg)\b/.test(req)) return choice;
  }
  return kid(el, 'Fallback') || choice;
}
/* Children, looking through AlternateContent wrappers. */
function eachKid(el, fn) {
  if (!el) return;
  for (const c of el.children) {
    if (c.localName === 'AlternateContent') { const alt = altContent(c); if (alt) eachKid(alt, fn); }
    else fn(c);
  }
}

/* ---------- Theme ---------- */
const PRESET_COLORS = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', darkGray: 'A9A9A9', lightGray: 'D3D3D3', orange: 'FFA500', navy: '000080', purple: '800080', teal: '008080', maroon: '800000', silver: 'C0C0C0', darkBlue: '00008B', darkRed: '8B0000', darkGreen: '006400', cyan: '00FFFF', magenta: 'FF00FF' };
function readTheme(pkg, themePath) {
  const theme = { colors: { dk1: [0, 0, 0], lt1: [1, 1, 1], dk2: [0.27, 0.33, 0.42], lt2: [0.91, 0.9, 0.9], accent1: [0.27, 0.45, 0.77], accent2: [0.93, 0.49, 0.19], accent3: [0.65, 0.65, 0.65], accent4: [1, 0.75, 0], accent5: [0.36, 0.61, 0.84], accent6: [0.44, 0.68, 0.28], hlink: [0.02, 0.39, 0.76], folHlink: [0.58, 0.31, 0.45] }, major: 'Calibri Light', minor: 'Calibri', fills: [], lines: [], bgFills: [] };
  const doc = themePath && pkg.xml(themePath);
  if (!doc) return theme;
  const el = xpath(doc.documentElement, 'themeElements');
  const cs = kid(el, 'clrScheme');
  for (const c of kids(cs)) {
    const v = kid(c, 'srgbClr') ? at(kid(c, 'srgbClr'), 'val') : kid(c, 'sysClr') ? at(kid(c, 'sysClr'), 'lastClr') : null;
    if (v) theme.colors[c.localName] = hexToRgb(v) || [0, 0, 0];
  }
  const fs = kid(el, 'fontScheme');
  const maj = at(xpath(fs, 'majorFont', 'latin'), 'typeface'), min = at(xpath(fs, 'minorFont', 'latin'), 'typeface');
  if (maj) theme.major = maj;
  if (min) theme.minor = min;
  const fmt = kid(el, 'fmtScheme');
  theme.fills = kids(kid(fmt, 'fillStyleLst'));
  theme.lines = kids(kid(fmt, 'lnStyleLst'));
  theme.bgFills = kids(kid(fmt, 'bgFillStyleLst'));
  return theme;
}
const DEFAULT_CLRMAP = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(clamp(c, 0, 1), 1 / 2.4) - 0.055);
/* A DrawingML color element (srgbClr, schemeClr, ...) with its modifiers. Returns { rgb, alpha } or null. */
function drawingColor(el, theme, clrMap = DEFAULT_CLRMAP, phClr = null) {
  if (!el) return null;
  let rgb = null;
  const name = el.localName;
  if (name === 'srgbClr') rgb = hexToRgb(at(el, 'val'));
  else if (name === 'sysClr') rgb = hexToRgb(at(el, 'lastClr') || (at(el, 'val') === 'window' ? 'FFFFFF' : '000000'));
  else if (name === 'prstClr') rgb = hexToRgb(PRESET_COLORS[at(el, 'val')] || '000000');
  else if (name === 'scrgbClr') rgb = [numAt(el, 'r', 0) / 100000, numAt(el, 'g', 0) / 100000, numAt(el, 'b', 0) / 100000];
  else if (name === 'hslClr') rgb = hslToRgb([numAt(el, 'hue', 0) / 21600000, numAt(el, 'sat', 0) / 100000, numAt(el, 'lum', 0) / 100000]);
  else if (name === 'schemeClr') {
    let v = at(el, 'val');
    if (v === 'phClr') rgb = phClr ? phClr.slice() : [0, 0, 0];
    else {
      v = (clrMap && clrMap[v]) || DEFAULT_CLRMAP[v] || v;
      rgb = (theme.colors[v] || [0, 0, 0]).slice();
    }
  }
  if (!rgb) return null;
  let alpha = 1;
  let hsl = null;
  const toHsl = () => { if (!hsl) hsl = rgbToHsl(rgb); };
  const fromHsl = () => { if (hsl) { rgb = hslToRgb(hsl); hsl = null; } };
  for (const m of el.children) {
    const v = numAt(m, 'val', 100000) / 100000;
    switch (m.localName) {
      case 'lumMod': toHsl(); hsl[2] = clamp(hsl[2] * v, 0, 1); break;
      case 'lumOff': toHsl(); hsl[2] = clamp(hsl[2] + v, 0, 1); break;
      case 'satMod': toHsl(); hsl[1] = clamp(hsl[1] * v, 0, 1); break;
      // Tint and shade work on linear light, which is why "black, tint 75%" comes out mid-gray.
      case 'tint': fromHsl(); rgb = rgb.map((c) => toSrgb(toLinear(c) * v + (1 - v))); break;
      case 'shade': fromHsl(); rgb = rgb.map((c) => toSrgb(toLinear(c) * v)); break;
      case 'alpha': alpha = v; break;
      default:
    }
  }
  fromHsl();
  return { rgb: rgb.map((c) => clamp(c, 0, 1)), alpha };
}
/* The first color child of a fill/line element. */
function colorIn(el, theme, clrMap, phClr) {
  if (!el) return null;
  for (const c of el.children) {
    if (/^(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(c.localName)) return drawingColor(c, theme, clrMap, phClr);
  }
  return null;
}
/* A fill (spPr or bgPr child). Returns { color, alpha } | { gradient: [...stops] } | { image: rId } | { none: true } | null. */
function readFill(parent, theme, clrMap, phClr) {
  if (!parent) return null;
  for (const c of parent.children) {
    switch (c.localName) {
      case 'noFill': return { none: true };
      case 'solidFill': { const col = colorIn(c, theme, clrMap, phClr); return col ? { color: col.rgb, alpha: col.alpha } : null; }
      case 'gradFill': {
        const stops = kids(kid(c, 'gsLst'), 'gs').map((gs) => ({ pos: numAt(gs, 'pos', 0) / 100000, ...(colorIn(gs, theme, clrMap, phClr) || { rgb: [1, 1, 1], alpha: 1 }) })).sort((a, b) => a.pos - b.pos);
        if (!stops.length) return null;
        const lin = kid(c, 'lin'), path = kid(c, 'path');
        const out = { gradient: stops, angle: lin ? numAt(lin, 'ang', 0) / 60000 : 90, color: stops[Math.floor(stops.length / 2)].rgb, alpha: stops[0].alpha };
        if (path) {
          // Radial ("path") gradients start at the fill-to rectangle's centre.
          const r = kid(path, 'fillToRect');
          const l = numAt(r, 'l', 50000) / 100000, t = numAt(r, 't', 50000) / 100000, rr = numAt(r, 'r', 50000) / 100000, b = numAt(r, 'b', 50000) / 100000;
          out.path = at(path, 'path') || 'circle';
          out.focus = [(l + 1 - rr) / 2, (t + 1 - b) / 2];
        }
        return out;
      }
      case 'blipFill': {
        const blip = kid(c, 'blip');
        if (!blip) return null;
        const sr = kid(c, 'srcRect');
        const amt = kid(blip, 'alphaModFix');
        return { image: at(blip, 'embed') || at(blip, 'link'), crop: sr ? ['l', 't', 'r', 'b'].map((k) => numAt(sr, k, 0) / 100000) : null, tile: !!kid(c, 'tile'), alpha: amt ? numAt(amt, 'amt', 100000) / 100000 : 1 };
      }
      case 'pattFill': {
        // Patterns become a flat mix of their two colors.
        const fg = colorIn(kid(c, 'fgClr'), theme, clrMap, phClr), bg = colorIn(kid(c, 'bgClr'), theme, clrMap, phClr);
        const m = (at(c, 'prst') || '').match(/pct(\d+)/);
        const k = m ? parseInt(m[1], 10) / 100 : 0.5;
        if (!fg) return null;
        const b = bg ? bg.rgb : [1, 1, 1];
        return { color: fg.rgb.map((v, i) => v * k + b[i] * (1 - k)), alpha: fg.alpha ?? 1 };
      }
      case 'grpFill': return { group: true };
      default:
    }
  }
  return null;
}
/* Word's own colors: w:color with an optional theme color and tint/shade (0-255). */
function wordColor(el, theme, attr = 'val') {
  if (!el) return null;
  const val = at(el, attr);
  const tc = at(el, 'themeColor');
  let rgb = null;
  if (tc) {
    const map = { text1: 'dk1', text2: 'dk2', background1: 'lt1', background2: 'lt2', dark1: 'dk1', dark2: 'dk2', light1: 'lt1', light2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' };
    rgb = (theme.colors[map[tc] || tc] || null);
    if (rgb) {
      rgb = rgb.slice();
      const tint = at(el, 'themeTint'), shade = at(el, 'themeShade');
      if (tint) { const t = parseInt(tint, 16) / 255; rgb = rgb.map((c) => c * t + (1 - t)); }
      if (shade) { const s = parseInt(shade, 16) / 255; rgb = rgb.map((c) => c * s); }
    }
  }
  if (!rgb && val && val !== 'auto') rgb = hexToRgb(val);
  return rgb;
}
const HIGHLIGHTS = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF' };

/* Symbol and Wingdings characters (used for bullets) in Unicode. */
const SYMBOL_MAP = { 0xB7: '•', 0xA7: '▪', 0xD8: '➢', 0x76: '❖', 0xFC: '✓', 0x6C: '●', 0x6E: '■', 0xA8: '◻', 0xE0: '➔', 0xD7: '►', 0xA1: '○', 0x71: '❑', 0x75: '◆', 0x77: '⬥', 0x9F: '•', 0x2D: '–', 0x6F: '□', 0xF0: '➪', 0xE8: '➔', 0x3E: '→', 0x2A: '✱' };
function symbolChar(code, font) {
  const c = code >= 0xF000 ? code - 0xF000 : code;
  const fam = String(font || '').toLowerCase();
  if (fam.includes('symbol')) {
    if (c === 0xB7) return '•';
    if (c >= 0x41 && c <= 0x5A) return String.fromCodePoint(0x391 + (c - 0x41)); // Greek capitals (roughly)
    if (c >= 0x61 && c <= 0x7A) return String.fromCodePoint(0x3B1 + (c - 0x61));
    return SYMBOL_MAP[c] || '•';
  }
  if (fam.includes('wingdings') || fam.includes('webdings')) return SYMBOL_MAP[c] || '•';
  return String.fromCodePoint(c);
}
