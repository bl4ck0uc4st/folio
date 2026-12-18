/* ---------- Text engine for "Edit text" ----------
   Reads the words straight from a page's drawing instructions (fonts, colors, spacing, transforms, Form XObjects)
   and rewrites them so an edited line looks as if the document had been typed that way:
   - removed letters become TJ spacing numbers of exactly their width, so nothing else on the page moves;
   - new words are written in the same font resource when it has the letters (otherwise the closest built-in
     font, word by word), with the same color, spacing, scaling and text matrix;
   - changes go out as an incremental update appended to the original file, so previews are quick and
     everything that wasn't edited stays byte for byte the same. */
const PT_ID = [1, 0, 0, 1, 0, 0];
const ptMul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const ptMove = (m, tx, ty) => [m[0], m[1], m[2], m[3], tx * m[0] + ty * m[2] + m[4], tx * m[1] + ty * m[3] + m[5]];
const ptPt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function ptInv(m) {
  const d = m[0] * m[3] - m[1] * m[2];
  return d ? [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d] : null;
}
const ptN = (v) => { const r = Math.round(v * 10000) / 10000; return !isFinite(r) || Object.is(r, -0) ? '0' : String(r); };
const ptM = (m) => m.map(ptN).join(' ');
function ptHex(bytes) { let s = '<'; for (const b of bytes) s += (b < 16 ? '0' : '') + b.toString(16); return s + '>'; }
function ptLatin1(s) { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; }
function ptStr(b, s, e) { let o = ''; for (let i = s; i < e; i++) o += String.fromCharCode(b[i]); return o; }
function ptConcat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const ptNum = (o) => (o instanceof PDFNumber ? o.asNumber() : typeof o === 'number' ? o : null);
const ptName = (o) => (o instanceof PDFName ? o.decodeText() : null);
const ptNameOp = (name) => N(name).asString();

/* ----- Content stream lexer ----- */
const PT_WS = new Uint8Array(256), PT_DL = new Uint8Array(256);
[0, 9, 10, 12, 13, 32].forEach((c) => { PT_WS[c] = 1; });
for (const ch of '()<>[]{}/%') PT_DL[ch.charCodeAt(0)] = 1;
const PT_END = { op: null };
class PtLex {
  constructor(b) { this.b = b; this.p = 0; }
  skip() {
    const b = this.b, n = b.length;
    let p = this.p;
    for (;;) {
      while (p < n && PT_WS[b[p]]) p++;
      if (p < n && b[p] === 37) { while (p < n && b[p] !== 10 && b[p] !== 13) p++; continue; }
      break;
    }
    this.p = p;
  }
  /* Next object (number, {s: bytes}, {n: name}, array, {d: dict}, boolean, null) or operator ({op}). */
  read() {
    this.skip();
    const b = this.b, n = b.length, p = this.p;
    if (p >= n) return PT_END;
    const c = b[p];
    if (c === 40) return this.lit();
    if (c === 60) {
      if (b[p + 1] === 60) { this.p = p + 2; return this.dict(); }
      return this.hex();
    }
    if (c === 91) { this.p = p + 1; return this.arr(); }
    let q = p + 1;
    if (c === 47) {
      while (q < n && !PT_WS[b[q]] && !PT_DL[b[q]]) q++;
      this.p = q;
      return { n: ptStr(b, p + 1, q).replace(/#([0-9a-fA-F]{2})/g, (m, x) => String.fromCharCode(parseInt(x, 16))) };
    }
    if (PT_DL[c]) {
      const two = c === 62 && b[p + 1] === 62;
      this.p = p + (two ? 2 : 1);
      return { op: two ? '>>' : String.fromCharCode(c) };
    }
    while (q < n && !PT_WS[b[q]] && !PT_DL[b[q]]) q++;
    this.p = q;
    if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) { const v = parseFloat(ptStr(b, p, q)); return isNaN(v) ? 0 : v; }
    const kw = ptStr(b, p, q);
    if (kw === 'true') return true;
    if (kw === 'false') return false;
    if (kw === 'null') return null;
    return { op: kw };
  }
  lit() {
    const b = this.b, n = b.length, out = [];
    let p = this.p + 1, depth = 1;
    while (p < n) {
      let c = b[p++];
      if (c === 92) {
        c = b[p++];
        if (c === 110) out.push(10); else if (c === 114) out.push(13); else if (c === 116) out.push(9);
        else if (c === 98) out.push(8); else if (c === 102) out.push(12);
        else if (c === 13) { if (b[p] === 10) p++; } else if (c === 10) { /* line continuation */ }
        else if (c >= 48 && c <= 55) { let v = c - 48; for (let k = 0; k < 2 && b[p] >= 48 && b[p] <= 55; k++) v = v * 8 + b[p++] - 48; out.push(v & 255); }
        else if (c !== undefined) out.push(c);
        continue;
      }
      if (c === 40) depth++;
      else if (c === 41 && --depth === 0) break;
      out.push(c);
    }
    this.p = p;
    return { s: Uint8Array.from(out) };
  }
  hex() {
    const b = this.b, n = b.length, out = [];
    let p = this.p + 1, hi = -1;
    for (; p < n && b[p] !== 62; p++) {
      const c = b[p], v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
      if (v < 0) continue;
      if (hi < 0) hi = v; else { out.push(hi * 16 + v); hi = -1; }
    }
    if (hi >= 0) out.push(hi * 16);
    this.p = p + 1;
    return { s: Uint8Array.from(out) };
  }
  arr() {
    const out = [];
    for (;;) {
      const v = this.read();
      if (v === PT_END || (v && v.op === ']')) return out;
      if (v && v.op !== undefined) continue;
      out.push(v);
    }
  }
  dict() {
    const out = {};
    let key = null;
    for (;;) {
      const v = this.read();
      if (v === PT_END || (v && v.op === '>>')) return { d: out };
      if (v && v.op !== undefined) continue;
      if (key === null) { if (v && v.n !== undefined) key = v.n; } else { out[key] = v; key = null; }
    }
  }
  /* Skips an inline image's data (after ID) up to and including EI. */
  skipImage(len) {
    const b = this.b, n = b.length;
    let p = this.p + 1;
    if (len > 0 && p + len <= n) p += len;
    for (; p + 1 < n; p++) {
      if (b[p] === 69 && b[p + 1] === 73 && PT_WS[b[p - 1]] && (p + 2 >= n || PT_WS[b[p + 2]])) {
        let ok = true;
        for (let k = p + 2; k < Math.min(n, p + 14); k++) if (b[k] > 126 || (b[k] < 32 && !PT_WS[b[k]])) { ok = false; break; }
        if (ok) break;
      }
    }
    this.p = Math.min(n, p + 2);
  }
}

/* ----- Glyph names and encodings ----- */
const PT_ACCENT = { acute: '\u0301', grave: '\u0300', circumflex: '\u0302', tilde: '\u0303', macron: '\u0304', breve: '\u0306', dotaccent: '\u0307', dieresis: '\u0308', ring: '\u030A', hungarumlaut: '\u030B', caron: '\u030C', commaaccent: '\u0326', cedilla: '\u0327', ogonek: '\u0328' };
const PT_EXTRA = {
  dotlessi: 'ı', dotlessj: 'ȷ', Lslash: 'Ł', lslash: 'ł', fraction: '⁄', minus: '−', Delta: '∆', Omega: 'Ω', mu: 'µ', approxequal: '≈',
  notequal: '≠', lessequal: '≤', greaterequal: '≥', infinity: '∞', partialdiff: '∂', summation: '∑', product: '∏', pi: 'π', integral: '∫',
  radical: '√', lozenge: '◊', nbspace: '\u00A0', nonbreakingspace: '\u00A0', sfthyphen: '\u00AD', softhyphen: '\u00AD', Euro: '€',
  ff: 'ff', fi: 'fi', fl: 'fl', ffi: 'ffi', ffl: 'ffl', Dcroat: 'Đ', dcroat: 'đ', Eng: 'Ŋ', eng: 'ŋ', IJ: 'Ĳ', ij: 'ĳ', Hbar: 'Ħ', hbar: 'ħ',
  Tbar: 'Ŧ', tbar: 'ŧ', middot: '·', overscore: '¯', quotesingle: "'",
};
const PT_LIGS = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st' };
let ptNamesCache = null;
function ptNames() {
  if (ptNamesCache) return ptNamesCache;
  const toU = new Map(), toName = new Map();
  for (const font of ['Helvetica', 'Symbol', 'ZapfDingbats']) {
    let maps;
    try { maps = PDFLib.StandardFontEmbedder.for(font).encoding.unicodeMappings; } catch { continue; }
    for (const cp of Object.keys(maps)) {
      const name = maps[cp][1], u = String.fromCodePoint(+cp);
      if (!toU.has(name)) toU.set(name, u);
      if (!toName.has(u)) toName.set(u, name);
    }
  }
  for (const [name, u] of Object.entries(PT_EXTRA)) { if (!toU.has(name)) toU.set(name, u); if (!toName.has(u)) toName.set(u, name); }
  return (ptNamesCache = { toU, toName });
}
function ptGlyphU(name) {
  if (!name) return '';
  const { toU } = ptNames();
  if (toU.has(name)) return toU.get(name);
  let m = /^uni([0-9A-Fa-f]{4,})$/.exec(name);
  if (m && m[1].length % 4 === 0) { let s = ''; for (let i = 0; i < m[1].length; i += 4) s += String.fromCharCode(parseInt(m[1].slice(i, i + 4), 16)); return s; }
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (m) { const cp = parseInt(m[1], 16); return cp <= 0x10ffff ? String.fromCodePoint(cp) : ''; }
  const dot = name.indexOf('.');
  if (dot > 0) return ptGlyphU(name.slice(0, dot));
  if (name.includes('_')) { const parts = name.split('_').map(ptGlyphU); return parts.every(Boolean) ? parts.join('') : ''; }
  for (const acc of Object.keys(PT_ACCENT)) {
    if (name.length === acc.length + 1 && name.endsWith(acc)) { const c = (name[0] + PT_ACCENT[acc]).normalize('NFC'); if (c.length === 1) return c; }
  }
  return '';
}
const PT_STD = (() => {
  const t = new Array(256).fill('');
  for (let c = 32; c < 127; c++) t[c] = String.fromCharCode(c);
  t[39] = '\u2019'; t[96] = '\u2018';
  const hi = { 161: '¡', 162: '¢', 163: '£', 164: '⁄', 165: '¥', 166: 'ƒ', 167: '§', 168: '¤', 169: "'", 170: '“', 171: '«', 172: '‹', 173: '›', 174: 'fi', 175: 'fl', 177: '–', 178: '†', 179: '‡', 180: '·', 182: '¶', 183: '•', 184: '‚', 185: '„', 186: '”', 187: '»', 188: '…', 189: '‰', 191: '¿', 193: '`', 194: '´', 195: 'ˆ', 196: '˜', 197: '¯', 198: '˘', 199: '˙', 200: '¨', 202: '˚', 203: '¸', 205: '˝', 206: '˛', 207: 'ˇ', 208: '—', 225: 'Æ', 227: 'ª', 232: 'Ł', 233: 'Ø', 234: 'Œ', 235: 'º', 241: 'æ', 245: 'ı', 248: 'ł', 249: 'ø', 250: 'œ', 251: 'ß' };
  for (const k of Object.keys(hi)) t[k] = hi[k];
  return t;
})();
const PT_MAC_HI = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00A0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄¤‹›\uFB01\uFB02‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uF8FFÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
const ptEncCache = new Map();
function ptEncTable(name) {
  if (ptEncCache.has(name)) return ptEncCache.get(name);
  let t = new Array(256).fill('');
  if (name === 'WinAnsiEncoding') { for (const [u, c] of WIN_MAP) t[c] = String.fromCodePoint(u); }
  else if (name === 'MacRomanEncoding') { for (let c = 32; c < 127; c++) t[c] = String.fromCharCode(c); for (let i = 0; i < 128; i++) t[128 + i] = PT_MAC_HI[i] || ''; }
  else if (name === 'Symbol' || name === 'ZapfDingbats') {
    try { const m = PDFLib.StandardFontEmbedder.for(name).encoding.unicodeMappings; for (const cp of Object.keys(m)) t[m[cp][0]] = String.fromCodePoint(+cp); } catch { /* none */ }
  } else t = PT_STD;
  ptEncCache.set(name, t);
  return t;
}

/* ----- CMaps (ToUnicode and CID encodings) ----- */
function ptUtf16(b) {
  if (b.length === 1) return String.fromCharCode(b[0]);
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
  return s;
}
function ptCMap(bytes) {
  const lx = new PtLex(bytes), args = [];
  const cm = { ranges: [], uni: new Map(), cid: new Map(), cidRanges: [], wmode: 0, use: null };
  const int = (s) => { let v = 0; for (const x of s.s) v = v * 256 + x; return v; };
  const str = (x) => x && x.s;
  for (;;) {
    const v = lx.read();
    if (v === PT_END) break;
    if (!v || v.op === undefined) { args.push(v); continue; }
    const op = v.op;
    if (op === 'endcodespacerange') {
      for (let i = 0; i + 1 < args.length; i += 2) if (str(args[i]) && str(args[i + 1])) cm.ranges.push({ lo: Array.from(args[i].s), hi: Array.from(args[i + 1].s) });
    } else if (op === 'endbfchar') {
      for (let i = 0; i + 1 < args.length; i += 2) {
        const d = args[i + 1];
        if (str(args[i])) cm.uni.set(int(args[i]), d && d.s ? ptUtf16(d.s) : d && d.n ? ptGlyphU(d.n) : '');
      }
    } else if (op === 'endbfrange') {
      for (let i = 0; i + 2 < args.length; i += 3) {
        const d = args[i + 2];
        if (!str(args[i]) || !str(args[i + 1])) continue;
        const a = int(args[i]), z = Math.min(int(args[i + 1]), a + 65535);
        if (Array.isArray(d)) { for (let c = a; c <= z && c - a < d.length; c++) { const x = d[c - a]; cm.uni.set(c, x && x.s ? ptUtf16(x.s) : ''); } }
        else if (d && d.s) {
          const base = ptUtf16(d.s), head = base.slice(0, -1), last = base.charCodeAt(base.length - 1);
          for (let c = a; c <= z; c++) cm.uni.set(c, head + String.fromCharCode(last + c - a));
        }
      }
    } else if (op === 'endcidchar') {
      for (let i = 0; i + 1 < args.length; i += 2) if (str(args[i])) cm.cid.set(int(args[i]), args[i + 1] | 0);
    } else if (op === 'endcidrange') {
      for (let i = 0; i + 2 < args.length; i += 3) if (str(args[i]) && str(args[i + 1])) cm.cidRanges.push([int(args[i]), int(args[i + 1]), args[i + 2] | 0]);
    } else if (op === 'usecmap') {
      const a = args[args.length - 1];
      if (a && a.n) cm.use = a.n;
    } else if (op === 'def' && args.length >= 2 && args[args.length - 2] && args[args.length - 2].n === 'WMode') cm.wmode = args[args.length - 1] | 0;
    args.length = 0;
  }
  return cm;
}
/* Reads one character code from a string, following the font's codespace ranges. */
function ptReader(ranges) {
  if (!ranges.length) return (b, o) => ({ code: b[o], nb: 1 });
  const lens = [...new Set(ranges.map((r) => r.lo.length))].sort((x, y) => x - y);
  return (b, o) => {
    for (const n of lens) {
      if (o + n > b.length) break;
      for (const r of ranges) {
        if (r.lo.length !== n) continue;
        let ok = true;
        for (let k = 0; k < n; k++) { const x = b[o + k]; if (x < r.lo[k] || x > r.hi[k]) { ok = false; break; } }
        if (ok) { let code = 0; for (let k = 0; k < n; k++) code = code * 256 + b[o + k]; return { code, nb: n }; }
      }
    }
    const n = Math.max(1, Math.min(lens[0], b.length - o));
    let code = 0;
    for (let k = 0; k < n; k++) code = code * 256 + b[o + k];
    return { code, nb: n };
  };
}

/* ----- Fonts ----- */
function ptBytes(eng, o) {
  const s = eng.ctx.lookup(o);
  if (s instanceof PDFRawStream) return PDFLib.decodePDFRawStream(s).decode();
  if (s && s.getUnencodedContents) return s.getUnencodedContents();
  return new Uint8Array(0);
}
function ptNums(eng, o) {
  const a = eng.ctx.lookup(o);
  if (!(a instanceof PDFArray)) return null;
  const out = [];
  for (let i = 0; i < a.size(); i++) out.push(ptNum(eng.ctx.lookup(a.get(i))) || 0);
  return out;
}
function ptStd14(name, bold, italic) {
  const k = String(name).toLowerCase().replace(/[^a-z]/g, '');
  if (/^symbol/.test(k)) return 'Symbol';
  if (/dingbats/.test(k)) return 'ZapfDingbats';
  const fam = /^(helvetica|arial)/.test(k) ? 'helvetica' : /^times/.test(k) ? 'times' : /^courier/.test(k) ? 'courier' : null;
  return fam ? STD_FONTS[fam][styleKey(bold, italic)] : null;
}
function ptAfm(name) { try { return PDFLib.StandardFontEmbedder.for(name).font; } catch { return null; } }
/* "TimesNewRomanPS-BoldMT" -> ["TimesNewRoman", "Times New Roman"] */
function ptFamily(name) {
  const raw = String(name || '').split(',')[0].split('-')[0].replace(/(PSMT|PS|MT|Std|LT)$/, '') || 'Helvetica';
  return [raw, raw.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim()];
}
/* Built-in encoding of an embedded Type 1 font ("dup 65 /A put" lines in its clear-text part). */
function ptType1Enc(eng, fd) {
  const ff = eng.ctx.lookup(fd.get(N('FontFile')));
  if (!(ff instanceof PDFRawStream)) return null;
  const bytes = ptBytes(eng, ff);
  const head = ptStr(bytes, 0, Math.min(bytes.length, ptNum(eng.ctx.lookup(ff.dict.get(N('Length1')))) || 65536, 65536));
  if (/\/Encoding\s+StandardEncoding\s+def/.test(head)) return 'std';
  const names = new Array(256).fill(null);
  let any = false, m;
  const re = /dup\s+(\d+)\s*\/([^\s{}[\]()<>/%]+)\s+put/g;
  while ((m = re.exec(head))) { const c = +m[1]; if (c < 256) { names[c] = m[2]; any = true; } }
  return any ? names : null;
}
function ptFont(eng, obj) {
  const key = obj instanceof PDFRef ? obj.toString() : obj;
  let f = eng.fonts.get(key);
  if (f) return f;
  f = { obj, used: new Map(), nbOf: new Map(), uniCache: new Map(), wk: 0.001, name: '', asc: 800, desc: 200, wordSpace: true };
  eng.fonts.set(key, f);
  try { ptLoadFont(eng, f); } catch (e) { console.warn('Folio text engine: font', e); f.bad = 'font'; }
  if (!f.read) f.read = (b, o) => ({ code: b[o], nb: 1 });
  if (!f.width) f.width = () => 0;
  if (!f.rawUni) f.rawUni = () => '';
  if (!f.codes) f.codes = () => [];
  if (!f.fb) f.fb = { family: 'helvetica', scale: 1 };
  if (!f.css) f.css = CSS_FAMILY.helvetica;
  return f;
}
function ptLoadFont(eng, f) {
  const L = (o) => eng.ctx.lookup(o);
  const d = L(f.obj);
  if (!(d instanceof PDFDict)) { f.bad = 'font'; return; }
  const sub = ptName(d.get(N('Subtype'))) || '';
  const base = ptName(L(d.get(N('BaseFont')))) || '';
  f.type = sub;
  f.subset = /^[A-Z]{6}\+/.test(base);
  f.name = base.replace(/^[A-Z]{6}\+/, '');
  let tu = null;
  const tus = L(d.get(N('ToUnicode')));
  if (tus instanceof PDFRawStream) { try { tu = ptCMap(ptBytes(eng, tus)).uni; } catch (e) { console.warn(e); } }
  let fd;
  if (sub === 'Type0') {
    const dfa = L(d.get(N('DescendantFonts')));
    const cf = dfa instanceof PDFArray ? L(dfa.get(0)) : null;
    if (!(cf instanceof PDFDict)) { f.bad = 'font'; return; }
    fd = L(cf.get(N('FontDescriptor')));
    const dw = ptNum(L(cf.get(N('DW'))));
    const W = new Map();
    const wa = L(cf.get(N('W')));
    if (wa instanceof PDFArray) {
      const items = wa.asArray().map(L);
      for (let i = 0; i < items.length;) {
        const c0 = ptNum(items[i]), nx = items[i + 1];
        if (c0 == null) { i++; continue; }
        if (nx instanceof PDFArray) { for (let k = 0; k < nx.size(); k++) W.set(c0 + k, ptNum(L(nx.get(k))) || 0); i += 2; continue; }
        const c1 = ptNum(nx), w = ptNum(items[i + 2]);
        if (c1 != null && w != null) for (let c = c0; c <= c1 && c - c0 < 65536; c++) W.set(c, w);
        i += 3;
      }
    }
    const enc = L(d.get(N('Encoding')));
    let cidOf = (c) => c, ranges = [{ lo: [0, 0], hi: [255, 255] }];
    const en = ptName(enc);
    if (en) {
      if (/-V$/.test(en)) f.vertical = true;
      if (!/^Identity-[HV]$/.test(en)) f.bad = 'cmap';
    } else if (enc instanceof PDFRawStream) {
      const cm = ptCMap(ptBytes(eng, enc));
      if (cm.wmode) f.vertical = true;
      if (cm.ranges.length) ranges = cm.ranges;
      if (cm.use && !/^Identity-[HV]$/.test(cm.use)) f.bad = 'cmap';
      const idBase = !!cm.use;
      cidOf = (c) => {
        if (cm.cid.has(c)) return cm.cid.get(c);
        for (const [a, z, v] of cm.cidRanges) if (c >= a && c <= z) return v + c - a;
        return idBase ? c : 0;
      };
    } else f.bad = 'cmap';
    f.ranges = ranges;
    f.read = ptReader(ranges);
    f.width = (c) => { const w = W.get(cidOf(c)); return w != null ? w : dw != null ? dw : 1000; };
    f.rawUni = (c) => (tu && tu.has(c) ? tu.get(c) : '');
    f.codes = () => (tu ? [...tu.keys()] : []);
    f.wordSpace = ranges.some((r) => r.lo.length === 1 && r.lo[0] <= 32 && r.hi[0] >= 32);
  } else {
    fd = L(d.get(N('FontDescriptor')));
    const first = ptNum(L(d.get(N('FirstChar')))) || 0;
    const widths = ptNums(eng, d.get(N('Widths')));
    if (sub === 'Type3') { f.type3 = true; const fm = ptNums(eng, d.get(N('FontMatrix'))); f.wk = fm ? fm[0] : 0.001; }
    const encObj = L(d.get(N('Encoding')));
    const names = new Array(256).fill(null);
    const encName = ptName(encObj) || (encObj instanceof PDFDict ? ptName(L(encObj.get(N('BaseEncoding')))) : null);
    let table = encName ? ptEncTable(encName) : null;
    if (encObj instanceof PDFDict) {
      const diffs = L(encObj.get(N('Differences')));
      if (diffs instanceof PDFArray) {
        let code = 0;
        for (const x0 of diffs.asArray()) {
          const x = L(x0);
          if (x instanceof PDFNumber) code = x.asNumber();
          else if (x instanceof PDFName) { if (code >= 0 && code < 256) names[code] = x.decodeText(); code++; }
        }
      }
    }
    const embedded = !!(fd instanceof PDFDict && (fd.get(N('FontFile')) || fd.get(N('FontFile2')) || fd.get(N('FontFile3'))));
    const std = ptStd14(f.name, /bold/i.test(f.name), /italic|oblique/i.test(f.name));
    if (!table) {
      const builtin = fd instanceof PDFDict ? ptType1Enc(eng, fd) : null;
      if (Array.isArray(builtin)) builtin.forEach((nm, c) => { if (nm && names[c] == null) names[c] = nm; });
      table = std === 'Symbol' || std === 'ZapfDingbats' ? ptEncTable(std) : sub === 'TrueType' && !embedded ? ptEncTable('WinAnsiEncoding') : PT_STD;
    }
    f.rawUni = (c) => (tu && tu.has(c) ? tu.get(c) : names[c] ? ptGlyphU(names[c]) : table[c] || '');
    const afm = std ? ptAfm(std) : null;
    const mw = fd instanceof PDFDict ? ptNum(L(fd.get(N('MissingWidth')))) || 0 : 0;
    f.width = (c) => {
      if (widths && c >= first && c < first + widths.length) return widths[c - first];
      if (afm) { const nm = names[c] || ptNames().toName.get(table[c]); const w = nm != null ? afm.getWidthOfGlyph(nm) : undefined; if (w != null) return w; }
      return mw;
    };
    f.codes = () => Array.from({ length: 256 }, (_, i) => i);
    if (afm) { f.asc = afm.Ascender || 750; f.desc = -(afm.Descender || -220); }
  }
  // Style, closest built-in font and CSS font for typing
  const fdd = fd instanceof PDFDict ? fd : null;
  const num = (k) => (fdd ? ptNum(L(fdd.get(N(k)))) : null);
  const flags = num('Flags') || 0;
  f.embedded = !!(fdd && (fdd.get(N('FontFile')) || fdd.get(N('FontFile2')) || fdd.get(N('FontFile3'))));
  const nm = f.name;
  f.bold = /bold|black|heavy|semibold|demi/i.test(nm) || (num('FontWeight') || 0) >= 600 || !!(flags & 262144);
  f.italic = /italic|oblique|[-,]it$/i.test(nm) || !!num('ItalicAngle') || !!(flags & 64);
  f.mono = !!(flags & 1) || /mono|courier|consol|menlo|typewriter/i.test(nm);
  f.serif = !f.mono && !/sans/i.test(nm) && (!!(flags & 2) || /times|roman|serif|georgia|garamond|cambria|caladea|minion|palatino|baskerville|tinos|gelasio|crimson|charter|caslon|bodoni|didot|book/i.test(nm));
  const [raw, spaced] = ptFamily(nm);
  const hit = FONT_MAP.find(([re]) => re.test(spaced.toLowerCase()));
  f.fb = { family: hit ? hit[1] : f.mono ? 'courier' : f.serif ? 'times' : 'helvetica', scale: hit ? hit[2] : 1 };
  f.css = `"${raw.replace(/"/g, '')}", "${spaced.replace(/"/g, '')}", ${CSS_FAMILY[f.fb.family] || CSS_FAMILY.helvetica}`;
  const asc = Math.abs(num('Ascent') || 0), desc = Math.abs(num('Descent') || 0);
  if (asc > 200 && asc < 2000) f.asc = asc;
  if (desc > 20 && desc < 1000) f.desc = desc;
}
function ptUni(f, c) {
  let u = f.uniCache.get(c);
  if (u === undefined) {
    u = (f.rawUni(c) || '').replace(/[\uFB00-\uFB06]/g, (ch) => PT_LIGS[ch]).replace(/[\u0000-\u001F\uFFFD]/g, '');
    f.uniCache.set(c, u);
  }
  return u;
}
/* Unicode text -> the codes this font has for it. */
function ptRev(f) {
  if (f.rev) return f.rev;
  const rev = new Map();
  for (const c of f.codes()) {
    const u = ptUni(f, c);
    if (!u || u.length > 3) continue;
    if (!rev.has(u)) rev.set(u, []);
    rev.get(u).push(c);
  }
  return (f.rev = rev);
}
/* A code can be written when its glyph is certainly in the font: any code for fonts that aren't subsets,
   and only codes already used in this document for subsets. `loose` skips the last check. */
function ptCodeOk(f, c, ch, loose) {
  if (ch.trim() && !(f.width(c) > 0)) return false;
  return loose || !(f.embedded && f.subset) || f.used.has(c);
}
function ptEncode(f, word, prefer, loose) {
  if (f.bad || f.type3 || f.vertical) return null;
  const rev = ptRev(f), out = [];
  for (let i = 0; i < word.length;) {
    let hit = null;
    for (let len = Math.min(3, word.length - i); len >= 1 && !hit; len--) {
      const key = word.substr(i, len), codes = rev.get(key);
      if (!codes) continue;
      const pref = prefer && prefer.get(key);
      const order = pref != null && codes.includes(pref) ? [pref, ...codes] : codes;
      const c = order.find((cc) => ptCodeOk(f, cc, key, loose));
      if (c != null) hit = { code: c, len };
    }
    if (!hit) return null;
    out.push(hit);
    i += hit.len;
  }
  return out;
}
function ptCodeBytes(f, c) {
  let n = f.nbOf.get(c);
  if (!n) n = f.type === 'Type0' ? (f.ranges.map((r) => r.lo.length).filter((len) => c < 256 ** len).sort()[0] || 2) : 1;
  const out = [];
  for (let k = n - 1; k >= 0; k--) out.push(Math.floor(c / 256 ** k) % 256);
  return out;
}

/* ----- Colors ----- */
const PT_K = { k: 'G', v: [0] };
function ptColorSpace(eng, name, res) {
  const dev = { DeviceGray: ['G', [0]], DeviceRGB: ['RGB', [0, 0, 0]], DeviceCMYK: ['CMYK', [0, 0, 0, 1]], G: ['G', [0]], RGB: ['RGB', [0, 0, 0]], CMYK: ['CMYK', [0, 0, 0, 1]] };
  if (name === 'Pattern') return { k: 'Pattern', v: [] };
  if (dev[name]) return { k: dev[name][0], v: dev[name][1] };
  const obj = name != null ? res('ColorSpace', name) : undefined;
  const cs = eng.ctx.lookup(obj);
  if (cs instanceof PDFName) return ptColorSpace(eng, cs.decodeText(), () => undefined);
  if (cs instanceof PDFArray) {
    const kind = ptName(eng.ctx.lookup(cs.get(0)));
    if (kind === 'Pattern') return { k: 'Pattern', v: [] };
    let v = [0];
    if (kind === 'ICCBased') { const s = eng.ctx.lookup(cs.get(1)); const n = (s && s.dict && ptNum(eng.ctx.lookup(s.dict.get(N('N'))))) || 3; v = new Array(n).fill(0); if (n === 4) v[3] = 1; }
    else if (kind === 'CalRGB' || kind === 'Lab') v = [0, 0, 0];
    else if (kind === 'Separation') v = [1];
    else if (kind === 'DeviceN') { const names = eng.ctx.lookup(cs.get(1)); v = new Array(names instanceof PDFArray ? names.size() : 1).fill(1); }
    return { k: 'CS', v, obj, kind };
  }
  return { k: 'G', v: [0] };
}
/* Rough RGB of a color, only for showing it while typing. */
function ptRgb(c) {
  const v = (c && c.v) || [0];
  if (c && c.k === 'CS' && (c.kind === 'Separation' || c.kind === 'DeviceN' || c.kind === 'Indexed')) { const t = clamp(Math.max(...v), 0, 1); return [1 - t, 1 - t, 1 - t]; }
  if (v.length === 1) return [v[0], v[0], v[0]];
  if (v.length === 3) return v.slice();
  if (v.length === 4) return [0, 1, 2].map((i) => 1 - Math.min(1, v[i] + v[3]));
  return [0, 0, 0];
}

/* ----- Interpreter ----- */
function ptPageBytes(eng, node) {
  const c = node.get(N('Contents')), arr = eng.ctx.lookup(c), parts = [];
  if (arr instanceof PDFArray) for (let i = 0; i < arr.size(); i++) { parts.push(ptBytes(eng, arr.get(i))); parts.push(ptLatin1('\n')); }
  else if (c) parts.push(ptBytes(eng, c));
  return ptConcat(parts);
}
function ptGState(eng, st, d) {
  const L = (o) => eng.ctx.lookup(o), num = (k) => ptNum(L(d.get(N(k))));
  if (num('ca') != null) st.ca = num('ca');
  if (num('CA') != null) st.CA = num('CA');
  if (num('LW') != null) st.lw = num('LW');
  const bm = L(d.get(N('BM')));
  const bmName = bm instanceof PDFName ? bm.decodeText() : bm instanceof PDFArray ? ptName(L(bm.get(0))) : null;
  if (bmName) st.bm = bmName === 'Normal' || bmName === 'Compatible' ? null : bmName;
  const sm = L(d.get(N('SMask')));
  if (sm !== undefined) st.mask = !(sm instanceof PDFName && sm.decodeText() === 'None');
  const fnt = L(d.get(N('Font')));
  if (fnt instanceof PDFArray && fnt.size() >= 2) { st.f = ptFont(eng, fnt.get(0)); st.size = ptNum(L(fnt.get(1))) || 0; }
}
/* Shows text: records every glyph (unless `light`, which only notes which codes each font uses). */
function ptShow(pg, S, st, tm, elems, rec, light) {
  const f = st.f;
  if (!f) return tm;
  const size = st.size, Th = st.Th;
  for (let ei = 0; ei < elems.length; ei++) {
    const el = elems[ei];
    if (typeof el === 'number') {
      if (!light) tm = f.vertical ? ptMove(tm, 0, -el / 1000 * size) : ptMove(tm, -el / 1000 * size * Th, 0);
      continue;
    }
    for (let off = 0; off < el.length;) {
      const { code, nb } = f.read(el, off);
      f.used.set(code, (f.used.get(code) || 0) + 1);
      if (!f.nbOf.has(code)) f.nbOf.set(code, nb);
      if (!light) {
        const w0 = f.width(code), ws = nb === 1 && code === 32 && f.wordSpace ? st.Tw : 0;
        const tx = f.vertical ? 0 : (w0 * f.wk * size + st.Tc + ws) * Th;
        const g = {
          id: pg.glyphs.length, sid: S.id, op: S.ops.length - 1, el: ei, off, nb, code, bytes: el.subarray(off, off + nb), f, size,
          Tc: st.Tc, Tw: st.Tw, ws, Th, Ts: st.Ts, Tr: st.Tr, TL: st.TL, fill: st.fill, stroke: st.stroke, lw: st.lw,
          ca: st.ca, CA: st.CA, bm: st.bm, mask: st.mask, ctm: st.ctm, tm, w0, tx,
        };
        pg.glyphs.push(g);
        rec.gl.push(g);
        tm = f.vertical ? ptMove(tm, 0, -size + st.Tc + ws) : ptMove(tm, tx, 0);
      }
      off += nb;
    }
  }
  return tm;
}
function ptExec(eng, pg, S, st, depth, light, chain) {
  const L = (o) => eng.ctx.lookup(o);
  const res = (cat, name) => {
    const r = S.res;
    if (!(r instanceof PDFDict)) return undefined;
    const d = L(r.get(N(cat)));
    return d instanceof PDFDict ? d.get(N(name)) : undefined;
  };
  const lx = new PtLex(S.bytes), args = [], stack = [];
  let argS = -1, tm = PT_ID, tlm = PT_ID, inText = false;
  const nums = (n) => args.slice(0, n).map((x) => +x || 0);
  for (;;) {
    lx.skip();
    const p0 = lx.p;
    const v = lx.read();
    if (v === PT_END) break;
    if (v === null || typeof v !== 'object' || v.op === undefined) { if (argS < 0) argS = p0; args.push(v); continue; }
    const op = v.op, s = argS < 0 ? p0 : argS, e = lx.p, a0 = args[0];
    switch (op) {
      case 'q': stack.push(st); st = Object.assign({}, st); break;
      case 'Q': if (stack.length) st = stack.pop(); break;
      case 'cm': if (args.length >= 6) st.ctm = ptMul(nums(6), st.ctm); break;
      case 'BT': inText = true; tm = tlm = PT_ID; break;
      case 'ET': inText = false; break;
      case 'Tf': { const fo = a0 && a0.n != null ? res('Font', a0.n) : undefined; st.f = fo ? ptFont(eng, fo) : null; st.size = +args[1] || 0; break; }
      case 'Tc': st.Tc = +a0 || 0; break;
      case 'Tw': st.Tw = +a0 || 0; break;
      case 'Tz': st.Th = (+a0 || 0) / 100; break;
      case 'TL': st.TL = +a0 || 0; break;
      case 'Ts': st.Ts = +a0 || 0; break;
      case 'Tr': st.Tr = +a0 || 0; break;
      case 'Td': tlm = ptMove(tlm, +args[0] || 0, +args[1] || 0); tm = tlm; break;
      case 'TD': st.TL = -(+args[1] || 0); tlm = ptMove(tlm, +args[0] || 0, +args[1] || 0); tm = tlm; break;
      case 'Tm': if (args.length >= 6) tlm = tm = nums(6); break;
      case 'T*': tlm = ptMove(tlm, 0, -st.TL); tm = tlm; break;
      case 'Tj': case 'TJ': case "'": case '"': {
        if (op === '"') { st.Tw = +args[0] || 0; st.Tc = +args[1] || 0; }
        if (op === "'" || op === '"') { tlm = ptMove(tlm, 0, -st.TL); tm = tlm; }
        const list = op === 'TJ' ? (Array.isArray(a0) ? a0 : []) : [args[args.length - 1]];
        const elems = list.map((x) => (typeof x === 'number' ? x : x && x.s ? x.s : null)).filter((x) => x !== null);
        let rec = null;
        if (!light) { rec = { op, s, e, elems, gl: [], aw: +args[0] || 0, ac: +args[1] || 0 }; S.ops.push(rec); }
        tm = ptShow(pg, S, st, tm, elems, rec, light);
        break;
      }
      case 'g': case 'G': st[op === 'g' ? 'fill' : 'stroke'] = { k: 'G', v: nums(1) }; break;
      case 'rg': case 'RG': st[op === 'rg' ? 'fill' : 'stroke'] = { k: 'RGB', v: nums(3) }; break;
      case 'k': case 'K': st[op === 'k' ? 'fill' : 'stroke'] = { k: 'CMYK', v: nums(4) }; break;
      case 'cs': case 'CS': st[op === 'cs' ? 'fill' : 'stroke'] = ptColorSpace(eng, a0 && a0.n, res); break;
      case 'sc': case 'scn': case 'SC': case 'SCN': {
        const key = op[0] === 's' ? 'fill' : 'stroke', cur = st[key];
        const vals = args.filter((x) => typeof x === 'number');
        st[key] = Object.assign({}, cur, { v: vals.length ? vals : cur.v });
        break;
      }
      case 'w': st.lw = +a0 || 0; break;
      case 'gs': { const gd = a0 && a0.n != null ? L(res('ExtGState', a0.n)) : null; if (gd instanceof PDFDict) ptGState(eng, st, gd); break; }
      case 'Do': {
        const xo = a0 && a0.n != null ? res('XObject', a0.n) : undefined;
        const xs = L(xo);
        if (!(xs instanceof PDFRawStream) || ptName(xs.dict.get(N('Subtype'))) !== 'Form') break;
        const key = xo instanceof PDFRef ? xo.toString() : '';
        if (depth > 12 || (key && chain.includes(key))) break;
        if (!light) S.ops.push({ op: 'Do', s, e });
        let bytes = key && eng.forms.get(key);
        if (!bytes) { bytes = ptBytes(eng, xs); if (key) eng.forms.set(key, bytes); }
        const xr = L(xs.dict.get(N('Resources')));
        const sub = { id: pg.streams.length, bytes, res: xr instanceof PDFDict ? xr : S.res, parent: S.id, doOp: S.ops.length - 1, xobj: xs, ops: [] };
        if (!light) pg.streams.push(sub);
        const mtx = ptNums(eng, xs.dict.get(N('Matrix')));
        ptExec(eng, pg, sub, Object.assign({}, st, { ctm: mtx && mtx.length === 6 ? ptMul(mtx, st.ctm) : st.ctm }), depth + 1, light, key ? chain.concat(key) : chain);
        break;
      }
      case 'BI': {
        const info = {};
        for (;;) {
          const k = lx.read();
          if (k === PT_END || (k && k.op === 'ID')) break;
          if (k && k.n) info[k.n] = lx.read();
        }
        lx.skipImage(+(info.L || info.Length) || 0);
        break;
      }
      default: break;
    }
    args.length = 0;
    argS = -1;
  }
  return { depth: stack.length, text: inText };
}
function ptRun(eng, idx, light, vt) {
  const page = eng.pages[idx], node = page.node;
  const pg = { idx, glyphs: [], streams: [], vt };
  const main = { id: 0, bytes: ptPageBytes(eng, node), res: node.Resources(), parent: -1, ops: [] };
  pg.streams.push(main);
  const st = { ctm: PT_ID, fill: PT_K, stroke: PT_K, lw: 1, ca: 1, CA: 1, bm: null, mask: false, f: null, size: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0, Tr: 0 };
  const end = ptExec(eng, pg, main, st, 0, light, []);
  pg.endDepth = end.depth;
  pg.endText = end.text;
  return pg;
}

/* ----- Lines and phrases for clicking ----- */
function ptGeom(pg) {
  for (const g of pg.glyphs) {
    const V = ptMul(ptMul(g.tm, g.ctm), pg.vt);
    const lx = Math.hypot(V[0], V[1]), ly = Math.hypot(V[2], V[3]);
    g.x = V[4]; g.y = V[5];
    g.dx = lx ? V[0] / lx : 1; g.dy = lx ? V[1] / lx : 0;
    g.lx = lx;
    g.sv = Math.abs(g.size) * ly;
    g.adv = g.tx * lx;
    g.hs = ly ? (g.Th * lx) / ly : 1;
    g.skew = Math.atan2(-(V[2] * g.dx + V[3] * g.dy), Math.abs(V[2] * g.dy - V[3] * g.dx));
    g.mir = V[0] * V[3] - V[1] * V[2] > 0;
    g.u = ptUni(g.f, g.code);
  }
}
/* Why a glyph can't be rewritten in place (null when it can). */
function ptWhy(g) {
  const f = g.f;
  if (f.bad) return f.bad;
  if (f.type3) return 'type3';
  if (f.vertical) return 'vertical';
  if (g.Tr === 3 || g.Tr === 7) return 'invisible';
  if (g.Tr >= 4) return 'clip';
  const strokes = g.Tr === 1 || g.Tr === 2;
  if ((g.Tr !== 1 && g.fill.k === 'Pattern') || (strokes && g.stroke.k === 'Pattern')) return 'pattern';
  if (g.mask) return 'mask';
  if (g.mir) return 'mirrored';
  if (!g.u) return 'unicode';
  if (!(g.size > 0) || !(g.Th > 0)) return 'matrix';
  return null;
}
function ptCss(g) {
  const col = g.Tr === 1 || g.Tr === 5 ? g.stroke : g.fill;
  const outline = g.Tr === 1 || g.Tr === 2;
  return {
    family: g.f.css, bold: g.f.bold, italic: g.f.italic, color: '#' + rgbToHex(ptRgb(col)),
    hs: g.hs, ls: g.Tc * g.Th * g.lx / g.hs, ws: g.Tw * g.Th * g.lx / g.hs,
    alpha: g.Tr === 1 ? g.CA : g.ca, skew: g.skew, strokeOnly: g.Tr === 1,
    stroke: outline ? '#' + rgbToHex(ptRgb(g.stroke)) : null,
    strokeWidth: outline ? g.lw * Math.hypot(g.ctm[0], g.ctm[1]) : 0,
    blend: g.bm && g.bm.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(),
  };
}
// A label, value and suffix on the same baseline can use different fonts
// or inks. Keep a full-line target as well as one target for each style.
function ptStyleParts(line) {
  if (line.why || line.dups.length) return null;
  const sameColor = (a, b) => a === b || (a.k === b.k && a.obj === b.obj && a.v.join() === b.v.join());
  const same = (a, b) => a.f === b.f && a.Tr === b.Tr && a.ca === b.ca && a.CA === b.CA && a.bm === b.bm &&
    Math.abs(a.sv - b.sv) < 0.1 && Math.abs(a.hs - b.hs) < 0.01 && Math.abs(a.skew - b.skew) < 0.01 &&
    sameColor(a.fill, b.fill) && (!a.Tr || (a.lw === b.lw && sameColor(a.stroke, b.stroke)));
  const runs = [];
  let run;
  line.units.forEach(({ g, ch }, i) => {
    if (!g || !ch.trim()) return;
    if (run && same(run.first, g)) { run.end = i; run.last = g; }
    else { run = { start: i, end: i, first: g, last: g }; runs.push(run); }
  });
  if (runs.length < 2) return null;
  return runs.map(({ start, end, first, last }, i) => {
    const units = line.units.slice(start, end + 1);
    const next = runs[i + 1];
    const w = last.al + last.adv - first.al;
    return {
      ...line, units, text: ptDisplay(units).disp, glyphs: units.filter(u => u.g).map(u => u.g),
      x: first.x, y: first.y, w, size: first.sv, css: ptCss(first),
      maxWidth: next && Math.max(w, next.first.al - first.al - 0.15 * first.sv),
      font: { name: first.f.name, bold: first.f.bold, italic: first.f.italic, serif: first.f.serif, mono: first.f.mono },
    };
  });
}
function ptSegments(pg) {
  const gl = pg.glyphs.filter((g) => g.sv >= 1 && g.sv < 3000 && isFinite(g.x) && isFinite(g.y));
  for (const g of gl) { g.bk = Math.round(Math.atan2(g.dy, g.dx) / 0.01); g.al = g.x * g.dx + g.y * g.dy; g.ac = -g.x * g.dy + g.y * g.dx; }
  gl.sort((a, b) => a.bk - b.bk || a.ac - b.ac || a.al - b.al);
  const lines = [];
  let line = null;
  for (const g of gl) {
    if (line && g.bk === line.bk && Math.abs(g.ac - line.ac) < Math.max(1.5, 0.3 * Math.min(line.size, g.sv))) { line.gs.push(g); continue; }
    line = { bk: g.bk, ac: g.ac, size: g.sv, gs: [g] };
    lines.push(line);
  }
  const raw = [];
  for (const ln of lines) {
    ln.gs.sort((a, b) => a.al - b.al);
    let cur = null;
    for (const g of ln.gs) {
      if (cur) {
        // The same letter painted again on top (fake bold, shadows) belongs to the line but not to its text.
        let dupAt = -1;
        for (let k = cur.units.length - 1; k >= Math.max(0, cur.units.length - 6); k--) {
          const u = cur.units[k].g;
          if (u && u.u === g.u && Math.abs(u.al - g.al) < 0.3 * g.sv) { dupAt = k; break; }
        }
        if (dupAt >= 0) { cur.dups.push([dupAt, g]); continue; }
        const last = cur.last, gap = g.al - (last.al + last.adv), sz = Math.max(cur.size, g.sv);
        if (gap < 0.9 * sz && gap > -0.5 * sz && Math.abs(g.sv - cur.size) < 0.25 * cur.size) {
          if (gap > 0.11 * sz && !/\s$/.test(last.u) && !/^\s/.test(g.u)) cur.units.push({ ch: ' ', g: null });
          cur.units.push({ ch: g.u, g });
          cur.last = g;
          continue;
        }
        raw.push(cur);
      }
      cur = { units: [{ ch: g.u, g }], dups: [], size: g.sv, last: g };
    }
    if (cur) raw.push(cur);
  }
  const out = [];
  for (const sg of raw) {
    const text = sg.units.map((u) => u.ch).join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const gs = sg.units.filter((u) => u.g).map((u) => u.g).concat(sg.dups.map((d) => d[1]));
    const a = gs[0], z = sg.last;
    let asc = 0, desc = 0;
    for (const g of gs) { asc = Math.max(asc, (g.f.asc / 1000) * g.sv); desc = Math.max(desc, (g.f.desc / 1000) * g.sv); }
    out.push({
      x: a.x, y: a.y, w: z.al + z.adv - a.al, size: a.sv, asc, desc, angle: Math.atan2(a.dy, a.dx), text,
      units: sg.units, dups: sg.dups, glyphs: gs, why: gs.map(ptWhy).find(Boolean) || null,
      font: { name: a.f.name, bold: a.f.bold, italic: a.f.italic, serif: a.f.serif, mono: a.f.mono }, css: ptCss(a), pt: true,
    });
  }
  out.sort((p, q) => p.y - q.y || p.x - q.x);
  out.forEach((s, n) => { s.n = n; });
  return out;
}

/* ----- Engine per source ----- */
function ptEngine(src) {
  if (!src._pt) {
    src._pt = (async () => {
      if (src.kind !== 'pdf') return null;
      if (src.encrypted) await getPdfjs(src); // works out how to decrypt a locked PDF (src.crypt)
      if (src.libFailed || (src.encrypted && !src.crypt)) return null;
      const lib = await getLib(src);
      if (!lib || lib.isEncrypted) return null;
      let base = src.bytes, top = lib.context.largestObjectNumber;
      if (src.encrypted) {
        // A locked PDF: edits are appended to a decrypted copy (an update can't mix plain and encrypted objects),
        // so the edited file comes out unlocked, like every other tool's output.
        const plain = await loadFresh(src);
        if (!plain || plain.isEncrypted) return null;
        base = await plain.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });
        top = Math.max(top, plain.context.largestObjectNumber);
      }
      return { src, lib, base, top, ctx: lib.context, pages: lib.getPages(), fonts: new Map(), forms: new Map(), cache: new Map(), counted: new Set(), scanned: false };
    })().catch((e) => { console.warn(e); return null; });
  }
  return src._pt;
}
function ptPage(eng, i) {
  let p = eng.cache.get(i);
  if (p) { eng.cache.delete(i); eng.cache.set(i, p); return p; }
  p = (async () => {
    const pd = await getPdfjs(eng.src);
    const vt = (await pd.getPage(i + 1)).getViewport({ scale: 1 }).transform;
    const pg = ptRun(eng, i, false, vt);
    ptGeom(pg);
    pg.lines = ptSegments(pg);
    for (const line of pg.lines) line.parts = ptStyleParts(line);
    // Stable indices for preview, undo and export, even if the user changes
    // how text is grouped after an edit.
    pg.segs = pg.lines.flatMap(line => line.parts || [line]).concat(pg.lines.filter(line => line.parts));
    pg.segs.forEach((s, n) => { s.n = n; });
    eng.counted.add(i);
    return pg;
  })();
  eng.cache.set(i, p);
  if (eng.cache.size > 12) eng.cache.delete(eng.cache.keys().next().value);
  p.catch(() => eng.cache.delete(i));
  return p;
}
/* Editable phrases on a page, or null when the engine can't read this PDF (then the editor uses pdf.js text). */
async function ptSegs(src, i) {
  const eng = await ptEngine(src);
  if (!eng) return null;
  try { return (await ptPage(eng, i)).lines; } catch (e) { console.warn('Folio text engine: page', i + 1, e); return null; }
}
/* Notes which glyphs every font uses on every page, so subset fonts are only asked for letters they contain. */
function ptScanAll(eng) {
  if (eng.scanned) return Promise.resolve();
  if (!eng.scanning) {
    eng.scanning = (async () => {
      for (let i = 0; i < eng.pages.length; i++) {
        if (!eng.counted.has(i)) { try { ptRun(eng, i, true, null); } catch (e) { console.warn(e); } eng.counted.add(i); }
        if (i % 8 === 7) await sleep(0);
      }
      eng.scanned = true;
    })();
  }
  return eng.scanning;
}

/* ----- Writing ----- */
/* New resource names for one page (or one copied Form XObject); the original dictionaries are never changed. */
class PtRes {
  constructor(eng, sctx, base) { this.eng = eng; this.sctx = sctx; this.base = base instanceof PDFDict ? base : null; this.dict = null; this.subs = {}; this.gsKeys = new Map(); }
  sub(cat) {
    if (!this.subs[cat]) {
      if (!this.dict) this.dict = this.base ? this.base.clone(this.sctx) : this.sctx.obj({});
      const orig = this.eng.ctx.lookup(this.dict.get(N(cat)));
      const d = orig instanceof PDFDict ? orig.clone(this.sctx) : this.sctx.obj({});
      this.dict.set(N(cat), d);
      this.subs[cat] = d;
    }
    return this.subs[cat];
  }
  add(cat, prefix, val) {
    const cur = this.subs[cat] || (this.base && this.eng.ctx.lookup(this.base.get(N(cat))));
    if (cur instanceof PDFDict) for (const [k, v] of cur.entries()) if (v === val) return k.decodeText();
    const d = this.sub(cat);
    let i = 1, nm;
    do { nm = prefix + i++; } while (d.has(N(nm)));
    d.set(N(nm), val);
    return nm;
  }
  font(f) { return this.add('Font', 'PTF', f.obj); }
  gs(g) {
    const key = `${g.ca}/${g.CA}/${g.bm || ''}`;
    if (!this.gsKeys.has(key)) {
      const d = { Type: 'ExtGState', ca: g.ca, CA: g.CA };
      if (g.bm) d.BM = g.bm;
      this.gsKeys.set(key, this.add('ExtGState', 'PTG', this.sctx.obj(d)));
    }
    return this.gsKeys.get(key);
  }
}
function ptColorOp(ra, c, stroke) {
  const v = (c.v || []).map(ptN).join(' ');
  if (c.k === 'G') return `${v} ${stroke ? 'G' : 'g'}\n`;
  if (c.k === 'RGB') return `${v} ${stroke ? 'RG' : 'rg'}\n`;
  if (c.k === 'CMYK') return `${v} ${stroke ? 'K' : 'k'}\n`;
  if (c.k === 'CS') return `${ptNameOp(ra.add('ColorSpace', 'PTC', c.obj))} ${stroke ? 'CS' : 'cs'} ${v} ${stroke ? 'SCN' : 'scn'}\n`;
  return '';
}
/* Graphics state for drawing text like glyph g: transparency, transform, colors, outline width. */
function ptStateOps(ra, g, ctm) {
  let s = '';
  if (g.ca < 1 || g.CA < 1 || g.bm) s += `${ptNameOp(ra.gs(g))} gs\n`;
  s += `${ptM(ctm || g.ctm)} cm\n` + ptColorOp(ra, g.fill, false);
  if ([1, 2, 5, 6].includes(g.Tr)) s += ptColorOp(ra, g.stroke, true) + `${ptN(g.lw)} w\n`;
  return s;
}
function ptTextParams(g) {
  let s = '';
  if (g.Tc) s += `${ptN(g.Tc)} Tc\n`;
  if (g.Tw) s += `${ptN(g.Tw)} Tw\n`;
  if (g.Ts) s += `${ptN(g.Ts)} Ts\n`;
  if (g.Tr) s += `${g.Tr} Tr\n`;
  return s;
}
/* Characters no PDF font here can show are drawn as a small picture (made in this browser). */
function ptRaster(bx, text, family, bold, italic, rgb) {
  const px = 96, font = cssFont({ family, bold, italic }, px);
  measureCtx.font = font;
  const adv = measureCtx.measureText(text).width / px;
  if (!(adv > 0)) return null;
  const pad = 0.3, cw = adv + 2 * pad, ch = 1.5, base = 1.12;
  const c = canvasFor(Math.ceil(cw * px), Math.ceil(ch * px));
  const cx = c.getContext('2d');
  cx.font = font;
  cx.fillStyle = '#000';
  cx.textBaseline = 'alphabetic';
  cx.fillText(text, pad * px, base * px);
  const ref = rasterXObject({ context: bx.sctx }, c, rgb);
  freeCanvas(c);
  return ref ? { ref, w: adv, pad, cw, h: ch, below: ch - base } : null;
}
/* Writes new text in the style of glyph A, starting at text matrix Tm0. Returns the operators and where the pen ended. */
async function ptEmitText(bx, ra, A, Tm0, text, lineStart, lead, seg, maxWidth = 0) {
  const f = A.f, size = A.size, Th = A.Th;
  const prefer = new Map();
  for (const g of seg.glyphs) if (g.f === f && g.u && !prefer.has(g.u)) prefer.set(g.u, g.code);
  const fbStyle = styleKey(f.bold, f.italic), fbM = fontMetrics(f.fb.family, fbStyle), th2 = Th * f.fb.scale;
  const spCodes = ptRev(f).get(' ');
  const spaceW = spCodes && f.width(spCodes[0]) > 0 ? f.width(spCodes[0]) : fbM.widths[32] * f.fb.scale || 250;
  const fName = ra.font(f);
  let fbName = null, body = '', tj = [], curFont = null, curTh = 1, penX = 0, lineY = 0;
  const flush = () => { if (tj.length) { body += `[${tj.join(' ')}] TJ\n`; tj = []; } };
  const use = (name, th) => {
    if (curFont !== name) { flush(); body += `${ptNameOp(name)} ${ptN(size)} Tf\n`; curFont = name; }
    if (Math.abs(th - curTh) > 1e-6) { flush(); body += `${ptN(th * 100)} Tz\n`; curTh = th; }
  };
  const step = (w, th, ws) => (w / 1000 * size + A.Tc + ws) * th;
  const lines = text.split('\n');
  for (let li = 0; li < lines.length; li++) {
    if (li) { flush(); penX = lineStart; lineY = -li * lead; body += `${ptM(ptMove(Tm0, penX, lineY))} Tm\n`; }
    for (const tok of lines[li].split(/( +)/)) {
      if (!tok) continue;
      let enc = ptEncode(f, tok, prefer);
      if (!enc && f.embedded && f.subset && !bx.eng.scanned && ptEncode(f, tok, prefer, true)) { await ptScanAll(bx.eng); enc = ptEncode(f, tok, prefer); }
      if (enc) {
        use(fName, Th);
        for (const c of enc) {
          const bytes = ptCodeBytes(f, c.code);
          tj.push(ptHex(bytes));
          penX += step(f.width(c.code), Th, bytes.length === 1 && c.code === 32 && f.wordSpace ? A.Tw : 0);
        }
        continue;
      }
      if (tok[0] === ' ') {
        // No usable space glyph: move the pen by a space instead.
        if (!curFont) use(fName, Th);
        for (let k = 0; k < tok.length; k++) { const dx = (spaceW / 1000 * size + A.Tc + A.Tw) * curTh; tj.push(ptN(-dx / (size * curTh) * 1000)); penX += dx; }
        continue;
      }
      // The font lacks some of these letters: this word uses the closest built-in font.
      if (!fbName) fbName = ra.add('Font', 'PTF', bx.pf.ref(f.fb.family, fbStyle));
      for (const part of winSegments(winNormalize(tok))) {
        if (part.ok) {
          use(fbName, th2);
          let hex = '';
          for (const ch of part.text) { const code = winCode(ch); hex += (code < 16 ? '0' : '') + code.toString(16); penX += step(fbM.widths[code], th2, code === 32 ? A.Tw : 0); }
          tj.push(`<${hex}>`);
          continue;
        }
        flush();
        const r = ptRaster(bx, part.text, f.fb.family, f.bold, f.italic, ptRgb([1, 5].includes(A.Tr) ? A.stroke : A.fill));
        if (!r) continue;
        const M = ptMul([r.cw * size * th2, 0, 0, r.h * size, penX - r.pad * size * th2, lineY - r.below * size], Tm0);
        penX += r.w * size * th2;
        body += `ET\nq\n${ptM(M)} cm\n${ptNameOp(ra.add('XObject', 'PTX', r.ref))} Do\nQ\nBT\n${ptM(ptMove(Tm0, penX, lineY))} Tm\n`;
      }
    }
  }
  flush();
  if (maxWidth > 0 && penX * A.lx > maxWidth) {
    // Condense only this run. The adjacent ink and original baseline stay put.
    const ratio = maxWidth / (penX * A.lx);
    Tm0 = ptMul([ratio, 0, 0, 1, 0, 0], Tm0);
  }
  const ops = 'q\n' + ptStateOps(ra, A) + 'BT\n' + ptTextParams(A) + `${ptM(Tm0)} Tm\n` + body + 'ET\nQ\n';
  return { ops, penX, lineY };
}
/* Draws original glyphs again (same codes, fonts and settings), moved by (dx, dy) in page space. */
function ptEmitGlyphs(ra, gs, dx, dy) {
  let ops = '', grp = [];
  const along = (a, b) => {
    const d = a.tm[0] * a.tm[3] - a.tm[1] * a.tm[2], X = b.tm[4] - a.tm[4], Y = b.tm[5] - a.tm[5];
    return d ? [(X * a.tm[3] - Y * a.tm[2]) / d, (Y * a.tm[0] - X * a.tm[1]) / d] : [0, 1];
  };
  const same = (a, b) => a.f === b.f && a.size === b.size && a.Tc === b.Tc && a.Tw === b.Tw && a.Th === b.Th && a.Ts === b.Ts && a.Tr === b.Tr &&
    a.fill === b.fill && a.stroke === b.stroke && a.lw === b.lw && a.ca === b.ca && a.CA === b.CA && a.bm === b.bm && a.ctm === b.ctm &&
    a.tm[0] === b.tm[0] && a.tm[1] === b.tm[1] && a.tm[2] === b.tm[2] && a.tm[3] === b.tm[3] && Math.abs(along(a, b)[1]) < 0.01;
  const flush = () => {
    if (!grp.length) return;
    const g0 = grp[0], c = g0.ctm, tj = [];
    grp.forEach((g, i) => {
      if (i) { const pv = grp[i - 1], k = -(along(pv, g)[0] - pv.tx) / (g.size * g.Th) * 1000; if (Math.abs(k) > 0.01) tj.push(ptN(k)); }
      tj.push(ptHex(g.bytes));
    });
    ops += 'q\n' + ptStateOps(ra, g0, [c[0], c[1], c[2], c[3], c[4] + dx, c[5] + dy]) + 'BT\n' + `${ptNameOp(ra.font(g0.f))} ${ptN(g0.size)} Tf\n` +
      (g0.Th !== 1 ? `${ptN(g0.Th * 100)} Tz\n` : '') + ptTextParams(g0) + `${ptM(g0.tm)} Tm\n[${tj.join(' ')}] TJ\nET\nQ\n`;
    grp = [];
  };
  for (const g of gs) {
    if (grp.length && !same(grp[grp.length - 1], g)) flush();
    grp.push(g);
  }
  flush();
  return ops;
}
/* Display text of a phrase, and which unit each character came from. */
function ptDisplay(units) {
  let disp = '';
  const map = [];
  units.forEach((u, i) => {
    const s = u.ch.replace(/\s/g, ' ');
    for (let k = 0; k < s.length; k++) {
      if (s[k] === ' ' && (!disp || disp.endsWith(' '))) continue;
      disp += s[k];
      map.push(i);
    }
  });
  while (disp.endsWith(' ')) { disp = disp.slice(0, -1); map.pop(); }
  return { disp, map };
}
/* Character diff of old and new text as runs: { eq, a0, a1, b0, b1 } (old and new ranges). Tiny equal runs inside
   a change are folded into it, so a replaced word keeps one style. */
function ptDiff(a, b) {
  const n = a.length, m = b.length;
  let p = 0, s = 0;
  while (p < n && p < m && a[p] === b[p]) p++;
  while (s < n - p && s < m - p && a[n - 1 - s] === b[m - 1 - s]) s++;
  const A = a.slice(p, n - s), B = b.slice(p, m - s), runs = [];
  const push = (eq, a0, a1, b0, b1) => {
    const last = runs[runs.length - 1];
    if (last && last.eq === eq) { last.a1 = a1; last.b1 = b1; } else runs.push({ eq, a0, a1, b0, b1 });
  };
  if (p) push(true, 0, p, 0, p);
  if (A.length && B.length && A.length * B.length <= 250000) {
    const L = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < A.length || j < B.length) {
      if (i < A.length && j < B.length && A[i] === B[j]) { push(true, p + i, p + i + 1, p + j, p + j + 1); i++; j++; }
      else if (j < B.length && (i === A.length || L[i][j + 1] >= L[i + 1][j])) { push(false, p + i, p + i, p + j, p + j + 1); j++; }
      else { push(false, p + i, p + i + 1, p + j, p + j); i++; }
    }
  } else if (A.length || B.length) push(false, p, n - s, p, m - s);
  if (s) push(true, n - s, n, m - s, m);
  // Fold equal runs shorter than 3 characters that sit between changes.
  for (let k = 1; k + 1 < runs.length; k++) {
    const r = runs[k];
    if (r.eq && r.a1 - r.a0 < 3 && !runs[k - 1].eq && !runs[k + 1].eq) {
      const L = runs[k - 1], R = runs[k + 1];
      runs.splice(k - 1, 3, { eq: false, a0: L.a0, a1: R.a1, b0: L.b0, b1: R.b1 });
      k -= 1;
    }
  }
  return runs;
}
/* Plans one edit. Letters before the first change stay where they are. Each changed run is removed and the new
   text is written in the style of its first old letter (or the letter before it, for insertions); unchanged runs after
   a change are drawn again from their original glyphs, moved to follow the new text. text null: just remove. */
async function ptPlan(bx, ra, seg, text) {
  if (text == null) return { remove: seg.glyphs.slice(), ops: '' };
  const units = seg.units, nU = units.length;
  const { disp, map } = ptDisplay(units);
  const b = String(text).replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  if (b === disp) return { remove: [], ops: '' };
  if (seg.maxWidth && b && !b.includes('\n')) {
    const g = seg.glyphs[0];
    const rendered = await ptEmitText(bx, ra, g, g.tm, b, 0, 0, seg, seg.maxWidth);
    return { remove: seg.glyphs.slice(), ops: rendered.ops };
  }
  const runs = ptDiff(disp, b);
  // One glyph can stand for several letters (ligatures): a boundary inside one moves to its edge, on the changed side.
  for (let k = 0; k + 1 < runs.length; k++) {
    const L = runs[k], R = runs[k + 1], a = L.a1;
    if (a <= 0 || a >= disp.length || map[a - 1] !== map[a]) continue;
    const u = map[a];
    let d = 0;
    if (L.eq && !R.eq) { while (a - d > L.a0 && map[a - d - 1] === u) d++; d = -d; }
    else if (!L.eq && R.eq) { while (a + d < R.a1 && map[a + d] === u) d++; }
    L.a1 += d; L.b1 += d; R.a0 += d; R.b0 += d;
  }
  const list = runs.filter((r) => r.a1 > r.a0 || r.b1 > r.b0);
  const uAt = (a) => (a >= disp.length ? nU : map[a]);
  const glyphsIn = (a, z) => units.slice(a, z).filter((u) => u.g).map((u) => u.g).concat(seg.dups.filter(([i]) => i >= a && i < z).map((d) => d[1]));
  const org = (g) => ptPt(g.ctm, g.tm[4], g.tm[5]);
  const endOf = (g) => ptPt(ptMul(g.tm, g.ctm), g.tx, 0);
  const before = (Ui) => { for (let k = Ui - 1; k >= 0; k--) if (units[k].g) return units[k].g; return null; };
  const after = (Ui) => { for (let k = Ui; k < nU; k++) if (units[k].g) return units[k].g; return null; };
  const posAt = (Ui) => {
    if (Ui < nU && units[Ui].g) return org(units[Ui].g);
    const g = before(Ui);
    return g ? endOf(g) : org(after(Ui));
  };
  const first = after(0);
  const remove = [];
  let ops = '', cursor = null;
  for (let k = 0; k < list.length; k++) {
    const r = list[k];
    const u0 = k === 0 ? 0 : uAt(r.a0), u1 = k === list.length - 1 ? nU : uAt(r.a1);
    const old = glyphsIn(u0, u1);
    if (r.eq) {
      if (!cursor) continue;
      const from = posAt(u0), to = posAt(u1), dx = cursor[0] - from[0], dy = cursor[1] - from[1];
      if (old.length && Math.hypot(dx, dy) > 0.01) { remove.push(...old); ops += ptEmitGlyphs(ra, old, dx, dy); }
      cursor = [to[0] + dx, to[1] + dy];
      continue;
    }
    if (!cursor) cursor = posAt(u0);
    remove.push(...old);
    const mid = b.slice(r.b0, r.b1);
    if (!mid) continue;
    const own = units.slice(u0, u1).find((u) => u.g);
    const anchor = own ? own.g : before(u0) || after(u1);
    const A = anchor && ptMul(anchor.tm, anchor.ctm), Ai = A && ptInv(A);
    if (!Ai) throw new Error('no usable text matrix');
    const qx = ptPt(Ai, cursor[0], cursor[1])[0];
    const Tm0 = ptMove(anchor.tm, qx, 0);
    const lead = anchor.TL > 0 ? anchor.TL : 1.2 * anchor.size;
    const res = await ptEmitText(bx, ra, anchor, Tm0, mid, ptPt(Ai, ...org(first))[0] - qx, lead, seg);
    ops += res.ops;
    cursor = ptPt(ptMul(Tm0, anchor.ctm), res.penX, res.lineY);
  }
  return { remove, ops };
}
/* The show-text operator again, with removed glyphs turned into spacing numbers of exactly their width. */
function ptRewriteOp(rec, removed) {
  const items = [], byEl = new Map();
  for (const g of rec.gl) { if (!byEl.has(g.el)) byEl.set(g.el, []); byEl.get(g.el).push(g); }
  rec.elems.forEach((el, ei) => {
    if (typeof el === 'number') { items.push(el); return; }
    for (const g of byEl.get(ei) || []) items.push(removed.has(g) && g.size ? -(g.w0 * g.f.wk * 1000 + ((g.Tc + g.ws) * 1000) / g.size) : g.bytes);
  });
  const parts = [];
  let num = null, bytes = null;
  const flushB = () => { if (bytes) { parts.push(ptHex(bytes)); bytes = null; } };
  const flushN = () => { if (num !== null) { if (Math.abs(num) > 1e-4) parts.push(ptN(num)); num = null; } };
  for (const it of items) {
    if (typeof it === 'number') { flushB(); num = (num || 0) + it; } else { flushN(); bytes = (bytes || []).concat(Array.from(it)); }
  }
  flushB();
  flushN();
  const tj = `[${parts.join(' ')}] TJ`;
  if (rec.op === "'") return 'T* ' + tj;
  if (rec.op === '"') return `${ptN(rec.aw)} Tw ${ptN(rec.ac)} Tc T* ${tj}`;
  return tj;
}
function ptSplice(bytes, reps) {
  reps.sort((a, b) => a.s - b.s);
  const parts = [];
  let pos = 0;
  for (const r of reps) {
    if (r.s < pos) continue;
    parts.push(bytes.subarray(pos, r.s), ptLatin1(` ${r.text} `));
    pos = r.e;
  }
  parts.push(bytes.subarray(pos));
  return ptConcat(parts);
}
async function ptBuildPage(bx, pg, edits, failed) {
  const { eng, sctx } = bx, page = eng.pages[pg.idx];
  const ra = new PtRes(eng, sctx, page.node.Resources());
  const removed = new Set();
  let ins = '';
  for (const ed of edits) {
    const seg = pg.segs[ed.seg];
    try {
      if (!seg) throw new Error('phrase not found');
      if (ed.text == null && /^(font|cmap|vertical)$/.test(seg.why || '')) continue;
      if (seg.why && ed.text != null) throw new Error('not editable in place: ' + seg.why);
      const plan = await ptPlan(bx, ra, seg, ed.text);
      for (const g of plan.remove) removed.add(g);
      ins += plan.ops;
    } catch (e) { console.warn('Folio text engine: edit drawn on top instead', e); failed.push(ed.id); }
  }
  if (!removed.size && !ins) return;
  const reps = new Map();
  const addRep = (sid, r) => { if (!reps.has(sid)) reps.set(sid, []); reps.get(sid).push(r); };
  const done = new Set();
  for (const g of removed) {
    const rec = pg.streams[g.sid].ops[g.op];
    if (done.has(rec)) continue;
    done.add(rec);
    addRep(g.sid, { s: rec.s, e: rec.e, text: ptRewriteOp(rec, removed) });
  }
  // Changed Form XObjects are copied, and only this placement points at the copy (deepest first).
  const sra = new Map();
  const raFor = (sid) => { if (!sid) return ra; if (!sra.has(sid)) sra.set(sid, new PtRes(eng, sctx, pg.streams[sid].res)); return sra.get(sid); };
  for (let sid = pg.streams.length - 1; sid >= 1; sid--) {
    const list = reps.get(sid);
    if (!list) continue;
    const S = pg.streams[sid];
    const ns = sctx.flateStream(ptSplice(S.bytes, list), {});
    for (const [k, v] of S.xobj.dict.entries()) if (!/^(Length|Filter|DecodeParms|DL)$/.test(k.decodeText())) ns.dict.set(k, v);
    const own = sra.get(sid);
    if (own && own.dict) ns.dict.set(N('Resources'), own.dict);
    const name = raFor(S.parent).add('XObject', 'PTX', sctx.register(ns));
    const rec = pg.streams[S.parent].ops[S.doOp];
    addRep(S.parent, { s: rec.s, e: rec.e, text: `${ptNameOp(name)} Do` });
  }
  let content = ptSplice(pg.streams[0].bytes, reps.get(0) || []);
  // The original drawing is wrapped in q/Q so none of its settings leak into the new text.
  if (ins) content = ptConcat([ptLatin1('q\n'), content, ptLatin1('\n' + (pg.endText ? 'ET\n' : '') + 'Q\n'.repeat(pg.endDepth) + 'Q\n' + ins)]);
  const np = page.node.clone(sctx);
  np.set(N('Contents'), sctx.register(sctx.flateStream(content, {})));
  if (ra.dict) np.set(N('Resources'), ra.dict);
  sctx.assign(page.ref, np);
}
function ptStartXref(b) {
  const tail = ptStr(b, Math.max(0, b.length - 2048), b.length), k = tail.lastIndexOf('startxref');
  const m = k >= 0 && /^startxref\s+(\d+)/.exec(tail.slice(k));
  return m ? +m[1] : null;
}
/* The original file plus an incremental update holding the changed and new objects. */
function ptAppend(eng, sctx) {
  const orig = eng.base, parts = [orig];
  let pos = orig.length;
  const add = (u8) => { parts.push(u8); pos += u8.length; };
  add(ptLatin1('\n'));
  const xref = [];
  for (const [ref, obj] of sctx.enumerateIndirectObjects()) {
    xref.push([ref.objectNumber, ref.generationNumber, pos]);
    add(ptLatin1(`${ref.objectNumber} ${ref.generationNumber} obj\n`));
    const buf = new Uint8Array(obj.sizeInBytes());
    obj.copyBytesInto(buf, 0);
    add(buf);
    add(ptLatin1('\nendobj\n'));
  }
  const start = pos;
  let t = 'xref\n';
  for (let i = 0; i < xref.length;) {
    let j = i;
    while (j + 1 < xref.length && xref[j + 1][0] === xref[j][0] + 1) j++;
    t += `${xref[i][0]} ${j - i + 1}\n`;
    for (let k = i; k <= j; k++) t += `${String(xref[k][2]).padStart(10, '0')} ${String(xref[k][1]).padStart(5, '0')} n\r\n`;
    i = j + 1;
  }
  const ti = eng.ctx.trailerInfo, prev = ptStartXref(orig);
  t += `trailer\n<< /Size ${Math.max(eng.top, sctx.largestObjectNumber) + 1} /Root ${ti.Root}` +
    `${ti.Info ? ` /Info ${ti.Info}` : ''}${ti.ID ? ` /ID ${ti.ID}` : ''}${prev != null ? ` /Prev ${prev}` : ''} >>\nstartxref\n${start}\n%%EOF\n`;
  add(ptLatin1(t));
  return ptConcat(parts);
}
/* Applies text edits [{ id, page, seg, text }] to a source. Returns { bytes, failed: [edit ids], changed }, or null
   when the engine can't read this PDF. Edits that fail are left for the caller to draw the old way. */
async function ptBuild(src, edits) {
  const eng = await ptEngine(src);
  if (!eng) return null;
  const sctx = PDFLib.PDFContext.create();
  sctx.largestObjectNumber = eng.top;
  const bx = { eng, sctx, pf: new PdfFonts({ context: sctx }) };
  const failed = [], byPage = new Map();
  for (const ed of edits) { if (!byPage.has(ed.page)) byPage.set(ed.page, []); byPage.get(ed.page).push(ed); }
  for (const [i, list] of byPage) {
    try { await ptBuildPage(bx, await ptPage(eng, i), list, failed); }
    catch (e) { console.warn('Folio text engine: page left as it was', e); for (const ed of list) if (!failed.includes(ed.id)) failed.push(ed.id); }
  }
  const changed = sctx.enumerateIndirectObjects().length > 0;
  return { bytes: changed ? ptAppend(eng, sctx) : src.bytes, failed, changed };
}

window.PDFToolkit = Object.assign(window.PDFToolkit || {}, { ptSegs, ptBuild, ptEngine, bytesToBase64 });
