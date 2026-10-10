/* ---------- Fonts for PDFs the toolkit draws ---------- */
const STD_FONTS = {
  helvetica: { regular: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique', bolditalic: 'Helvetica-BoldOblique' },
  times: { regular: 'Times-Roman', bold: 'Times-Bold', italic: 'Times-Italic', bolditalic: 'Times-BoldItalic' },
  courier: { regular: 'Courier', bold: 'Courier-Bold', italic: 'Courier-Oblique', bolditalic: 'Courier-BoldOblique' },
};
const CSS_FAMILY = {
  helvetica: 'Helvetica, Arial, "Liberation Sans", sans-serif',
  carlito: 'Calibri, Carlito, "Helvetica Neue", Helvetica, Arial, sans-serif',
  times: '"Times New Roman", Times, "Liberation Serif", serif',
  caladea: 'Cambria, Caladea, "Times New Roman", Times, serif',
  courier: 'Courier, "Courier New", "Liberation Mono", monospace',
};
const FALLBACK_CSS = {
  helvetica: '"Helvetica Neue", Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
  carlito: '"Helvetica Neue", Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
  times: '"Times New Roman", Times, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", serif',
  caladea: '"Times New Roman", Times, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", serif',
  courier: 'Menlo, Courier, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", monospace',
};
const styleKey = (bold, italic) => (bold ? (italic ? 'bolditalic' : 'bold') : (italic ? 'italic' : 'regular'));
let fontDataCache = null;
const fontData = () => fontDataCache || (fontDataCache = JSON.parse($('#font-data').textContent));

const metricsCache = new Map();
/* Widths (per 1000 units, indexed by WinAnsi code) and vertical metrics for one font. */
function fontMetrics(family, style) {
  const key = family + '/' + style;
  let m = metricsCache.get(key);
  if (m) return m;
  const widths = new Float64Array(256);
  if (STD_FONTS[family]) {
    const emb = PDFLib.StandardFontEmbedder.for(STD_FONTS[family][style]);
    for (const [u, code] of WIN_MAP) {
      try { widths[code] = emb.widthOfTextAtSize(String.fromCodePoint(u), 1000); } catch { widths[code] = 500; }
    }
    const f = emb.font;
    m = { widths, ascent: f.Ascender || 718, descent: -(f.Descender || -207), capHeight: f.CapHeight || 700 };
  } else {
    const d = fontData()[family][style];
    for (let code = 32; code < 256; code++) widths[code] = d.widths[code - 32];
    m = { widths, ascent: d.ascent, descent: -d.descent, capHeight: d.capHeight };
  }
  metricsCache.set(key, m);
  return m;
}

/* Maps fonts named in Office files to the fonts we can embed, with a width correction so lines break in the same places. */
const FONT_MAP = [
  // pattern, family, width scale, single line height, descent (both as a fraction of the font size)
  [/^calibri/, 'carlito', 1, 1.2207, 0.269],
  [/^cambria/, 'caladea', 1, 1.1719, 0.222],
  [/^(carlito)/, 'carlito', 1, 1.2207, 0.269],
  [/^(caladea)/, 'caladea', 1, 1.1719, 0.222],
  [/^aptos/, 'helvetica', 0.96, 1.22, 0.26],
  [/^arial narrow/, 'helvetica', 0.82, 1.149, 0.212],
  [/^arial black/, 'helvetica', 1.18, 1.41, 0.21],
  [/^(arial|helvetica|liberation sans|arimo|nimbus sans|sf pro|system-ui|-apple-system)/, 'helvetica', 1, 1.149, 0.212],
  [/^(times|liberation serif|tinos|nimbus roman)/, 'times', 1, 1.149, 0.216],
  [/^(courier|liberation mono|cousine|nimbus mono)/, 'courier', 1, 1.133, 0.3],
  [/^georgia/, 'times', 1.11, 1.136, 0.219],
  [/^(garamond|eb garamond|adobe garamond)/, 'times', 0.94, 1.12, 0.26],
  [/^(book antiqua|palatino)/, 'times', 1.06, 1.17, 0.27],
  [/^(constantia)/, 'caladea', 1.04, 1.22, 0.26],
  [/^(corbel|candara)/, 'carlito', 1.02, 1.22, 0.25],
  [/^verdana/, 'helvetica', 1.16, 1.215, 0.21],
  [/^tahoma/, 'helvetica', 0.98, 1.207, 0.207],
  [/^segoe/, 'helvetica', 0.98, 1.33, 0.25],
  [/^trebuchet/, 'helvetica', 0.96, 1.16, 0.22],
  [/^century gothic/, 'helvetica', 1.1, 1.225, 0.22],
  [/^(gill sans)/, 'helvetica', 0.93, 1.15, 0.23],
  [/^(franklin gothic)/, 'helvetica', 0.93, 1.13, 0.22],
  [/^lato/, 'helvetica', 0.95, 1.2, 0.2],
  [/^open sans/, 'helvetica', 1.05, 1.362, 0.24],
  [/^roboto/, 'helvetica', 0.98, 1.172, 0.21],
  [/^montserrat/, 'helvetica', 1.12, 1.219, 0.21],
  [/^raleway/, 'helvetica', 1.02, 1.174, 0.2],
  [/^(source sans|sourcesans)/, 'helvetica', 0.9, 1.257, 0.25],
  [/^poppins/, 'helvetica', 1.12, 1.5, 0.35],
  [/^(consolas)/, 'courier', 0.917, 1.17, 0.23],
  [/^(lucida console|menlo|monaco|sf mono)/, 'courier', 1, 1.16, 0.23],
  [/(mono|code|typewriter)/, 'courier', 1, 1.16, 0.23],
  [/(serif|roman|book|minion|baskerville|caslon|bodoni|didot|antiqua|schoolbook|bembo|sabon|charter|cochin|hoefler|new york|iowan)/, 'times', 1, 1.15, 0.216],
];
const fontMapCache = new Map();
function mapFont(name) {
  const key = String(name || '').trim().toLowerCase();
  let r = fontMapCache.get(key);
  if (r) return r;
  r = { family: 'helvetica', scale: 1, lh: 1.17, desc: 0.212 };
  for (const [re, family, scale, lh, desc] of FONT_MAP) {
    if (re.test(key)) { r = { family, scale, lh, desc }; break; }
  }
  fontMapCache.set(key, r);
  return r;
}

/* ---------- Measuring text ---------- */
const measureCtx = document.createElement('canvas').getContext('2d');
function cssFont(f, px) {
  return `${f.italic ? 'italic ' : ''}${f.bold ? 'bold ' : ''}${px}px ${FALLBACK_CSS[f.family] || FALLBACK_CSS.helvetica}`;
}
/* f: { family, bold, italic, size, scale?, spacing? }. Text should already be winNormalize()d. */
function textWidth(text, f) {
  if (!text) return 0;
  const m = fontMetrics(f.family, styleKey(f.bold, f.italic));
  let units = 0, other = '';
  for (const ch of text) {
    const code = WIN_MAP.get(ch.codePointAt(0));
    if (code != null) units += m.widths[code];
    else other += ch;
  }
  let w = (units * f.size) / 1000 * (f.scale || 1);
  if (other) {
    measureCtx.font = cssFont(f, 100);
    w += (measureCtx.measureText(other).width * f.size) / 100;
  }
  if (f.spacing) w += f.spacing * Array.from(text).length;
  return w;
}

/* ---------- Embedding fonts into one output document ---------- */
class PdfFonts {
  constructor(doc) { this.doc = doc; this.refs = new Map(); }
  ref(family, style) {
    const key = family + '/' + style;
    let ref = this.refs.get(key);
    if (ref) return ref;
    if (STD_FONTS[family]) {
      ref = this.doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: STD_FONTS[family][style], Encoding: 'WinAnsiEncoding' });
      ref = this.doc.context.register(ref);
    } else {
      const d = fontData()[family][style];
      const ctx = this.doc.context;
      const ttf = fflate.unzlibSync(base64ToBytes(d.ttf));
      const tag = 'PTK' + (family === 'carlito' ? 'C' : 'D') + 'RBIX'[['regular', 'bold', 'italic', 'bolditalic'].indexOf(style)] + 'A';
      const fileRef = ctx.register(ctx.flateStream(ttf, { Length1: ttf.length }));
      const descRef = ctx.register(ctx.obj({
        Type: 'FontDescriptor',
        FontName: `${tag}+${d.psName}`,
        Flags: d.flags,
        FontBBox: d.bbox,
        ItalicAngle: d.italicAngle,
        Ascent: d.ascent,
        Descent: d.descent,
        CapHeight: d.capHeight,
        XHeight: d.xHeight,
        StemV: d.stemV,
        FontFile2: fileRef,
      }));
      ref = ctx.register(ctx.obj({
        Type: 'Font',
        Subtype: 'TrueType',
        BaseFont: `${tag}+${d.psName}`,
        FirstChar: 32,
        LastChar: 255,
        Widths: d.widths,
        Encoding: 'WinAnsiEncoding',
        FontDescriptor: descRef,
      }));
    }
    this.refs.set(key, ref);
    return ref;
  }
}

/* ---------- PCanvas: draws on a PDF page in a canvas-like coordinate system ----------
   Coordinates are points with the origin at the top left of the page as it is shown (rotation applied), y going down. */
const fmtN = (v) => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};
/* Matrix from "view space" (as the page is shown, origin top-left, y down, points) to the page's own coordinates. */
function viewMatrix(page) {
  const r = norm(page.getRotation().angle);
  const b = page.getCropBox();
  const W = b.width, H = b.height;
  const m = r === 0 ? [1, 0, 0, -1, 0, H] : r === 90 ? [0, 1, 1, 0, 0, 0] : r === 180 ? [-1, 0, 0, 1, W, 0] : [0, -1, -1, 0, W, H];
  m[4] += b.x; m[5] += b.y;
  return { m, width: r % 180 ? H : W, height: r % 180 ? W : H };
}
const applyM = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
// Scripts whose letters change shape with their neighbours (drawn a word at a time) and right-to-left ones (a run at a time).
const COMPLEX_SCRIPT_RE = /[\u0900-\u0DFF\u0E00-\u0FFF\u1000-\u109F\u1780-\u17FF\u1800-\u18AF\uA8E0-\uA8FF]/;
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const graphemeSeg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemes = (s) => (graphemeSeg ? Array.from(graphemeSeg.segment(s), (g) => g.segment) : Array.from(s));
class PCanvas {
  constructor(doc, page, fonts) {
    page.node.normalize();
    this.doc = doc;
    this.page = page;
    this.fonts = fonts || new PdfFonts(doc);
    const { m, width, height } = viewMatrix(page);
    this.m = m;
    this.width = width;
    this.height = height;
    this.ops = ['q', `${m.map(fmtN).join(' ')} cm`];
    this.fontKeys = new Map();
    this.xKeys = new Map();
    this.gsKeys = new Map();
  }
  push(s) { this.ops.push(s); }
  save() { this.ops.push('q'); }
  restore() { this.ops.push('Q'); }
  transform(a, b, c, d, e, f) { this.ops.push(`${[a, b, c, d, e, f].map(fmtN).join(' ')} cm`); }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  rotate(deg, cx = 0, cy = 0) {
    if (!deg) return;
    const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    this.translate(cx, cy);
    this.transform(c, s, -s, c, 0, 0);
    this.translate(-cx, -cy);
  }
  fillColor(c) { this.ops.push(`${(c || [0, 0, 0]).map(fmtN).join(' ')} rg`); }
  strokeColor(c) { this.ops.push(`${(c || [0, 0, 0]).map(fmtN).join(' ')} RG`); }
  lineWidth(w) { this.ops.push(`${fmtN(w)} w`); }
  dash(arr) { this.ops.push(`[${(arr || []).map(fmtN).join(' ')}] 0 d`); }
  lineCap(n) { this.ops.push(`${n} J`); }
  lineJoin(n) { this.ops.push(`${n} j`); }
  alpha(fill = 1, stroke = fill, blend) {
    if (fill >= 1 && stroke >= 1 && !blend) return;
    const key = `${fill}/${stroke}/${blend || ''}`;
    let name = this.gsKeys.get(key);
    if (!name) {
      const dict = { Type: 'ExtGState', ca: fill, CA: stroke };
      if (blend) dict.BM = blend;
      name = this.page.node.newExtGState('GS', this.doc.context.obj(dict));
      this.gsKeys.set(key, name);
    }
    this.ops.push(`${name} gs`);
  }
  moveTo(x, y) { this.ops.push(`${fmtN(x)} ${fmtN(y)} m`); }
  lineTo(x, y) { this.ops.push(`${fmtN(x)} ${fmtN(y)} l`); }
  curveTo(x1, y1, x2, y2, x, y) { this.ops.push(`${[x1, y1, x2, y2, x, y].map(fmtN).join(' ')} c`); }
  closePath() { this.ops.push('h'); }
  rectPath(x, y, w, hgt) { this.ops.push(`${fmtN(x)} ${fmtN(y)} ${fmtN(w)} ${fmtN(hgt)} re`); }
  roundRectPath(x, y, w, hgt, r) {
    r = Math.max(0, Math.min(r, w / 2, hgt / 2));
    if (!r) return this.rectPath(x, y, w, hgt);
    const k = 0.5523 * r;
    this.moveTo(x + r, y);
    this.lineTo(x + w - r, y);
    this.curveTo(x + w - r + k, y, x + w, y + r - k, x + w, y + r);
    this.lineTo(x + w, y + hgt - r);
    this.curveTo(x + w, y + hgt - r + k, x + w - r + k, y + hgt, x + w - r, y + hgt);
    this.lineTo(x + r, y + hgt);
    this.curveTo(x + r - k, y + hgt, x, y + hgt - r + k, x, y + hgt - r);
    this.lineTo(x, y + r);
    this.curveTo(x, y + r - k, x + r - k, y, x + r, y);
    this.closePath();
  }
  ellipsePath(cx, cy, rx, ry) {
    const kx = 0.5523 * rx, ky = 0.5523 * ry;
    this.moveTo(cx + rx, cy);
    this.curveTo(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
    this.curveTo(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
    this.curveTo(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
    this.curveTo(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
    this.closePath();
  }
  fill(evenOdd) { this.ops.push(evenOdd ? 'f*' : 'f'); }
  /* Paints a gradient over the current clip, covering the box. stops: [{ pos, rgb }]. kind: 'axial' (angle in degrees,
     clockwise from left-to-right) or 'radial' (focus: centre as fractions of the box). */
  gradient(stops, kind, x, y, w, hgt, angle = 90, focus = null) {
    const ctx = this.doc.context;
    const C = (c) => (c || [0, 0, 0]).map((v) => clamp(v, 0, 1));
    const pts = stops.length === 1 ? [stops[0], stops[0]] : stops;
    const parts = [];
    for (let i = 0; i < pts.length - 1; i++) parts.push(ctx.obj({ FunctionType: 2, Domain: [0, 1], C0: C(pts[i].rgb), C1: C(pts[i + 1].rgb), N: 1 }));
    const lo = pts[0].pos, hi = pts[pts.length - 1].pos;
    const span = hi - lo > 1e-6 ? hi - lo : 1;
    const fn = parts.length === 1 ? parts[0] : ctx.obj({
      FunctionType: 3, Domain: [0, 1], Functions: parts,
      Bounds: pts.slice(1, -1).map((s) => clamp((s.pos - lo) / span, 0, 1)),
      Encode: parts.flatMap(() => [0, 1]),
    });
    let dict;
    if (kind === 'radial') {
      const fx = x + w * (focus ? focus[0] : 0.5), fy = y + hgt * (focus ? focus[1] : 0.5);
      const R = Math.max(...[[x, y], [x + w, y], [x, y + hgt], [x + w, y + hgt]].map(([px, py]) => Math.hypot(px - fx, py - fy)));
      dict = { ShadingType: 3, ColorSpace: 'DeviceRGB', Coords: [fx, fy, 0, fx, fy, R], Function: fn, Extend: [true, true] };
    } else {
      const a = (angle * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
      const cx = x + w / 2, cy = y + hgt / 2;
      const proj = [[x, y], [x + w, y], [x, y + hgt], [x + w, y + hgt]].map(([px, py]) => (px - cx) * ux + (py - cy) * uy);
      const t0 = Math.min(...proj), t1 = Math.max(...proj);
      // Stops between 0 and 1 cover the part of the line the gradient spans.
      const s0 = t0 + (t1 - t0) * lo, s1 = t0 + (t1 - t0) * hi;
      dict = { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [cx + ux * s0, cy + uy * s0, cx + ux * s1, cy + uy * s1], Function: fn, Extend: [true, true] };
    }
    const ref = ctx.register(ctx.obj(dict));
    const res = this.page.node.Resources();
    let shd = res.get(PDFName.of('Shading'));
    if (!shd) { shd = ctx.obj({}); res.set(PDFName.of('Shading'), shd); }
    if (shd instanceof PDFRef) shd = ctx.lookup(shd);
    let n = (this.shCount = (this.shCount || 0) + 1), name;
    do { name = `Sh${n++}`; } while (shd.has(PDFName.of(name)));
    this.shCount = n;
    shd.set(PDFName.of(name), ref);
    this.ops.push(`/${name} sh`);
  }
  stroke() { this.ops.push('S'); }
  fillStroke(evenOdd) { this.ops.push(evenOdd ? 'B*' : 'B'); }
  clip(evenOdd) { this.ops.push(evenOdd ? 'W* n' : 'W n'); }
  endPath() { this.ops.push('n'); }
  fillRect(x, y, w, hgt, color, opacity = 1) {
    if (w <= 0 || hgt <= 0) return;
    this.save();
    this.alpha(opacity);
    this.fillColor(color);
    this.rectPath(x, y, w, hgt);
    this.fill();
    this.restore();
  }
  strokeLine(x1, y1, x2, y2, width, color, dashArr, cap = 0) {
    if (width <= 0) return;
    this.save();
    this.strokeColor(color);
    this.lineWidth(width);
    if (dashArr) this.dash(dashArr);
    if (cap) this.lineCap(cap);
    this.moveTo(x1, y1);
    this.lineTo(x2, y2);
    this.stroke();
    this.restore();
  }
  xobject(ref) {
    let name = this.xKeys.get(ref);
    if (!name) { name = this.page.node.newXObject('Im', ref); this.xKeys.set(ref, name); }
    return name;
  }
  /* Draws an embedded image (pdf-lib PDFImage or a raw XObject ref) in the box. */
  image(img, x, y, w, hgt, opacity = 1) {
    const ref = img.ref || img;
    const name = this.xobject(ref);
    this.save();
    this.alpha(opacity);
    this.transform(w, 0, 0, -hgt, x, y + hgt);
    this.ops.push(`${name} Do`);
    this.restore();
  }
  fontKey(family, style) {
    const key = family + '/' + style;
    let name = this.fontKeys.get(key);
    if (!name) { name = this.page.node.newFontDictionary('F', this.fonts.ref(family, style)); this.fontKeys.set(key, name); }
    return name;
  }
  /* Draws one run of text with its baseline at y. f: { family, bold, italic, size, color, scale, spacing, opacity }.
     Characters the PDF fonts can't show (emoji, other scripts) are drawn as small pictures. Returns the width drawn. */
  text(str, x, y, f) {
    const text = winNormalize(str);
    if (!text) return 0;
    const style = styleKey(f.bold, f.italic);
    let cx = x;
    if (f.opacity != null && f.opacity < 1) { this.save(); this.alpha(f.opacity); }
    for (const part of winSegments(text)) {
      const w = textWidth(part.text, f);
      if (part.ok) {
        // Text state (Tz, Tc, Tr) outlives BT/ET, so runs that change it are wrapped in q/Q.
        const scaled = f.scale && Math.abs(f.scale - 1) > 0.001;
        const own = scaled || f.spacing || f.render;
        const ops = [...(own ? ['q'] : []), 'BT', `${this.fontKey(f.family, style)} ${fmtN(f.size)} Tf`];
        if (scaled) ops.push(`${fmtN(f.scale * 100)} Tz`);
        if (f.spacing) ops.push(`${fmtN(f.spacing / (f.scale || 1))} Tc`);
        if (f.render) ops.push(`${f.render} Tr`);
        ops.push(`${(f.color || [0, 0, 0]).map(fmtN).join(' ')} rg`);
        ops.push(`1 0 0 -1 ${fmtN(cx)} ${fmtN(y)} Tm`);
        ops.push(`<${winHex(part.text)}> Tj`, 'ET');
        if (own) ops.push('Q');
        this.ops.push(ops.join(' '));
      } else {
        this.rasterText(part.text, cx, y, w, f);
      }
      cx += w;
    }
    if (f.opacity != null && f.opacity < 1) this.restore();
    return cx - x;
  }
  /* Text the PDF fonts can't show is drawn as pictures: one per character for simple scripts and one per word
     for scripts that join letters, each made once per document and reused. */
  rasterText(text, x, y, w, f) {
    const k = 4;
    const size = f.size;
    const font = cssFont(f, size * k);
    measureCtx.font = font;
    const pieces = [];
    if (RTL_RE.test(text)) pieces.push({ s: text, dx: 0 });
    else {
      const joined = COMPLEX_SCRIPT_RE.test(text);
      const parts = joined ? text.split(/( +)/) : graphemes(text);
      let dx = 0;
      for (const s of parts) {
        if (s && !/^ +$/.test(s)) pieces.push({ s, dx });
        dx += measureCtx.measureText(s).width / k;
      }
      // Stretch to the width the line was laid out with.
      const scale = dx > 0 ? w / dx : 1;
      if (Math.abs(scale - 1) > 0.002) for (const p of pieces) p.dx *= scale;
    }
    const cache = this.doc.__rasterCache || (this.doc.__rasterCache = new Map());
    const color = f.color || [0, 0, 0];
    for (const p of pieces) {
      const key = `${font}|${color.join(',')}|${p.s}`;
      let hit = cache.get(key);
      if (hit === undefined) {
        measureCtx.font = font;
        const adv = measureCtx.measureText(p.s).width;
        const pad = Math.ceil(size * k * 0.3);
        const cw = Math.ceil(adv) + pad * 2, ch = Math.ceil(size * 1.5 * k);
        hit = null;
        if (cw >= 2 && ch >= 2) {
          const c = canvasFor(cw, ch);
          const ctx = c.getContext('2d');
          ctx.font = font;
          ctx.fillStyle = '#000';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(p.s, pad, size * 1.12 * k);
          const ref = rasterXObject(this.doc, c, color);
          freeCanvas(c);
          if (ref) hit = { ref, w: cw / k, h: ch / k, pad: pad / k };
        }
        cache.set(key, hit);
      }
      if (hit) this.image(hit.ref, x + p.dx - hit.pad, y - size * 1.12, hit.w, hit.h);
    }
  }
  link(x, y, w, hgt, url) {
    if (!url || !/^(https?:|mailto:|tel:)/i.test(url)) return;
    const pts = [[x, y], [x + w, y], [x, y + hgt], [x + w, y + hgt]].map(([px, py]) => [this.m[0] * px + this.m[2] * py + this.m[4], this.m[1] * px + this.m[3] * py + this.m[5]]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const ctx = this.doc.context;
    const annot = ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Link',
      Rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
    }));
    this.page.node.addAnnot(annot);
  }
  finish() {
    this.ops.push('Q');
    const ctx = this.doc.context;
    this.page.node.addContentStream(ctx.register(ctx.flateStream(this.ops.join('\n'))));
    this.ops = [];
  }
}

/* Turns a canvas into a PDF image (with transparency) without async decoding. */
/* An image XObject from a canvas. solid: paint every pixel this color and keep only the canvas's alpha (for text). */
function rasterXObject(doc, canvas, solid) {
  const w = canvas.width, hgt = canvas.height;
  const data = canvas.getContext('2d').getImageData(0, 0, w, hgt).data;
  const rgbBytes = new Uint8Array(w * hgt * 3), alphaBytes = new Uint8Array(w * hgt);
  let anyAlpha = false, anyInk = false;
  const sc = solid ? solid.map((v) => Math.round(clamp(v, 0, 1) * 255)) : null;
  for (let i = 0, j = 0, k = 0; i < data.length; i += 4, j += 3, k++) {
    const a = data[i + 3];
    // Un-premultiply is not needed: canvas getImageData returns straight alpha.
    if (sc) { rgbBytes[j] = sc[0]; rgbBytes[j + 1] = sc[1]; rgbBytes[j + 2] = sc[2]; }
    else { rgbBytes[j] = data[i]; rgbBytes[j + 1] = data[i + 1]; rgbBytes[j + 2] = data[i + 2]; }
    alphaBytes[k] = a;
    if (a < 255) anyAlpha = true;
    if (a) anyInk = true;
  }
  if (!anyInk) return null;
  const ctx = doc.context;
  const dict = { Type: 'XObject', Subtype: 'Image', Width: w, Height: hgt, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 };
  if (anyAlpha) {
    dict.SMask = ctx.register(ctx.flateStream(alphaBytes, { Type: 'XObject', Subtype: 'Image', Width: w, Height: hgt, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  }
  return ctx.register(ctx.flateStream(rgbBytes, dict));
}

/* Embeds image bytes of any common type; returns a pdf-lib image or an XObject ref. */
async function embedAnyImage(doc, bytes, hintType) {
  const kind = sniffImage(bytes);
  try {
    if (kind === 'png') return await doc.embedPng(bytes);
    if (kind === 'jpeg') {
      const o = jpegOrientation(bytes);
      if (o === 1) return await doc.embedJpg(stripApp1(bytes));
    }
  } catch (e) { console.warn('Image embed fallback', e); }
  try {
    const el = await blobToImage(new Blob([bytes], { type: hintType || 'image/' + kind }));
    return await embedCanvasImage(doc, el, el.naturalWidth, el.naturalHeight, kind !== 'jpeg', 0.9);
  } catch (e) {
    console.warn('Unsupported image', e);
    return null;
  }
}
