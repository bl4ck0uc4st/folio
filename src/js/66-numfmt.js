/* ---------- Excel number formats (for spreadsheets and chart labels) ---------- */
const BUILTIN_NUMFMTS = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"$"#,##0_);\\("$"#,##0\\)', 6: '"$"#,##0_);[Red]\\("$"#,##0\\)',
  7: '"$"#,##0.00_);\\("$"#,##0.00\\)', 8: '"$"#,##0.00_);[Red]\\("$"#,##0.00\\)', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
  14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm',
  37: '#,##0_);(#,##0)', 38: '#,##0_);[Red](#,##0)', 39: '#,##0.00_);(#,##0.00)', 40: '#,##0.00_);[Red](#,##0.00)',
  41: '_(* #,##0_);_(* \\(#,##0\\);_(* "-"_);_(@_)', 42: '_("$"* #,##0_);_("$"* \\(#,##0\\);_("$"* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)', 44: '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FMT_COLORS = { black: [0, 0, 0], blue: [0, 0, 1], cyan: [0, 1, 1], green: [0, 0.5, 0], magenta: [1, 0, 1], red: [1, 0, 0], white: [1, 1, 1], yellow: [1, 1, 0] };

/* Excel's day numbers to a date (UTC fields). Day 60 is Excel's imaginary 29 Feb 1900. */
function excelDate(serial, date1904) {
  let days = Math.floor(serial);
  const frac = serial - days;
  let base;
  if (date1904) base = Date.UTC(1904, 0, 1);
  else { base = Date.UTC(1899, 11, 31); if (days >= 60) days -= 1; }
  const ms = base + days * 86400000 + Math.round(frac * 86400000);
  const d = new Date(ms);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), H: d.getUTCHours(), M: d.getUTCMinutes(), S: d.getUTCSeconds(), ms: d.getUTCMilliseconds(), fake29: !date1904 && Math.floor(serial) === 60 };
}
function dateToSerial(d, date1904) {
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const v = (d.getTime() - base) / 86400000;
  return date1904 ? v : v; // dates before March 1900 are rare enough to ignore Excel's leap-year quirk here
}

/* Splits a format into sections at ';' outside quotes and brackets. */
function fmtSections(fmt) {
  const out = [];
  let cur = '', q = false, br = false;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c === '\\' && !q) { cur += c + (fmt[i + 1] || ''); i++; continue; }
    if (c === '"') q = !q;
    else if (!q && c === '[') br = true;
    else if (!q && c === ']') br = false;
    if (c === ';' && !q && !br) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
/* Tokens of one section: literals, date/time codes, number placeholders. */
function fmtTokens(sec) {
  const toks = [];
  let i = 0;
  const lit = (s) => { if (toks.length && toks[toks.length - 1].t === 'lit') toks[toks.length - 1].v += s; else toks.push({ t: 'lit', v: s }); };
  while (i < sec.length) {
    const c = sec[i];
    if (c === '"') { const j = sec.indexOf('"', i + 1); lit(j < 0 ? sec.slice(i + 1) : sec.slice(i + 1, j)); i = j < 0 ? sec.length : j + 1; continue; }
    if (c === '\\') { lit(sec[i + 1] || ''); i += 2; continue; }
    if (c === '_') { toks.push({ t: 'space', v: sec[i + 1] || ' ' }); i += 2; continue; }
    if (c === '*') { toks.push({ t: 'fill', v: sec[i + 1] || ' ' }); i += 2; continue; }
    if (c === '[') {
      const j = sec.indexOf(']', i);
      const inner = sec.slice(i + 1, j < 0 ? sec.length : j);
      i = j < 0 ? sec.length : j + 1;
      if (/^(h+|m+|s+)$/i.test(inner)) toks.push({ t: 'elapsed', v: inner.toLowerCase() });
      else if (/^color\s*\d+$/i.test(inner) || FMT_COLORS[inner.toLowerCase()]) toks.push({ t: 'color', v: inner.toLowerCase() });
      else if (/^[<>=]/.test(inner)) toks.push({ t: 'cond', v: inner });
      else if (/^\$/.test(inner)) { const sym = inner.slice(1).split('-')[0]; if (sym) lit(sym); }
      continue;
    }
    if (/^(AM\/PM|A\/P)/i.test(sec.slice(i))) { const m = sec.slice(i).match(/^(AM\/PM|A\/P)/i)[0]; toks.push({ t: 'ampm', v: m }); i += m.length; continue; }
    const run = (ch) => { let j = i; while (j < sec.length && sec[j].toLowerCase() === ch) j++; return sec.slice(i, j); };
    const lc = c.toLowerCase();
    if ('ymdhs'.includes(lc) && !(lc === 'e' )) {
      const r = run(lc);
      toks.push({ t: 'date', v: r.toLowerCase() });
      i += r.length;
      // Fractions of a second: ss.0
      if (lc === 's' && sec[i] === '.' && sec[i + 1] === '0') { let j = i + 1; while (sec[j] === '0') j++; toks.push({ t: 'frac', v: j - i - 1 }); i = j; }
      continue;
    }
    if (c === 'E' || c === 'e') { if (sec[i + 1] === '+' || sec[i + 1] === '-') { toks.push({ t: 'exp', v: sec[i + 1] }); i += 2; continue; } }
    if ('0#?'.includes(c)) { toks.push({ t: 'digit', v: c }); i++; continue; }
    if (c === '.') { toks.push({ t: 'point' }); i++; continue; }
    if (c === ',') { toks.push({ t: 'comma' }); i++; continue; }
    if (c === '%') { toks.push({ t: 'pct' }); i++; continue; }
    if (c === '@') { toks.push({ t: 'text' }); i++; continue; }
    if (c === '/') { toks.push({ t: 'slash' }); i++; continue; }
    lit(c);
    i++;
  }
  // "m" next to hours or seconds means minutes.
  const dt = toks.filter((t) => t.t === 'date' || t.t === 'elapsed');
  dt.forEach((t, k) => {
    if (t.t !== 'date' || t.v[0] !== 'm' || t.v.length > 2) return;
    const prev = dt[k - 1], next = dt[k + 1];
    if ((prev && /^h|^\[?h/.test(prev.v)) || (next && /^s/.test(next.v))) t.v = t.v.length === 1 ? 'n' : 'nn';
  });
  return toks;
}
const fmtCache = new Map();
function parsedFormat(fmt) {
  let p = fmtCache.get(fmt);
  if (!p) { p = fmtSections(fmt).map(fmtTokens); fmtCache.set(fmt, p); }
  return p;
}
const isDateFormat = (fmt) => parsedFormat(fmt || 'General').some((s) => s.some((t) => t.t === 'date' || t.t === 'elapsed' || t.t === 'ampm'));

/* General: up to 11 significant digits, scientific for very large or small numbers. */
function generalNumber(v) {
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e11 || a < 1e-9) {
    let s = v.toExponential(5).replace(/\.?0+e/, 'e');
    s = s.replace(/e([+-])(\d)$/, 'e$10$2').toUpperCase();
    return s;
  }
  let s = String(Number(v.toPrecision(11)));
  if (/e/i.test(s)) s = Number(v.toPrecision(11)).toFixed(10).replace(/\.?0+$/, '');
  return s;
}
function addThousands(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

/* Formats a value like Excel. Returns { text, color, fill } (fill: where a repeat-fill character sat, for alignment). */
function formatValue(value, fmt, opts = {}) {
  fmt = fmt || 'General';
  if (value == null || value === '') return { text: '' };
  if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE' };
  const secs = parsedFormat(fmt);
  if (typeof value === 'string') {
    const ts = secs.length >= 4 ? secs[3] : secs.find((s) => s.some((t) => t.t === 'text'));
    if (!ts) return { text: value };
    return renderTextSection(ts, value);
  }
  if (!Number.isFinite(value)) return { text: String(value) };
  // Pick the section.
  let sec = secs[0], v = value, absolute = false;
  const conds = secs.map((s) => s.find((t) => t.t === 'cond'));
  if (conds.some(Boolean)) {
    const test = (c, x) => { const m = c.v.match(/^(<=|>=|<>|<|>|=)\s*(-?[\d.]+)/); if (!m) return false; const n = parseFloat(m[2]); return { '<': x < n, '>': x > n, '=': x === n, '<=': x <= n, '>=': x >= n, '<>': x !== n }[m[1]]; };
    let k = secs.findIndex((s, i) => conds[i] && test(conds[i], value));
    if (k < 0) k = secs.findIndex((s, i) => !conds[i] && !s.some((t) => t.t === 'text'));
    sec = secs[Math.max(0, k)];
    absolute = k > 0 && value < 0 && conds[0] && !conds[k];
  } else if (secs.length >= 2 && value < 0) { sec = secs[1]; absolute = true; } else if (secs.length >= 3 && value === 0) sec = secs[2];
  if (absolute) v = Math.abs(v);
  const colorTok = sec.find((t) => t.t === 'color');
  let color = null;
  if (colorTok) {
    const m = colorTok.v.match(/^color\s*(\d+)$/);
    color = m ? (EXCEL_INDEXED[parseInt(m[1], 10) + 7] || null) : FMT_COLORS[colorTok.v] || null;
  }
  const isGeneral = sec.some((t) => t.t === 'lit' && /general/i.test(t.v)) || (sec.length === 1 && sec[0].t === 'lit' && /^general$/i.test(sec[0].v.trim())) || !sec.some((t) => t.t !== 'lit' && t.t !== 'color' && t.t !== 'cond' && t.t !== 'space' && t.t !== 'fill');
  if (sec.some((t) => t.t === 'date' || t.t === 'elapsed' || t.t === 'ampm')) return { text: renderDate(sec, v, opts), color };
  if (isGeneral) {
    const out = sec.map((t) => (t.t === 'lit' ? t.v.replace(/general/i, generalNumber(v)) : t.t === 'space' ? ' ' : '')).join('');
    const neg = value < 0 && !absolute;
    return { text: out.includes(generalNumber(Math.abs(v))) || out.includes(generalNumber(v)) ? out : (sec.length === 1 && sec[0].t === 'lit' ? out : generalNumber(neg ? v : v)), color };
  }
  return { ...renderNumber(sec, v, value < 0 && !absolute), color };
}
function renderTextSection(sec, s) {
  let text = '', fill = null;
  for (const t of sec) {
    if (t.t === 'text') text += s;
    else if (t.t === 'lit') text += t.v;
    else if (t.t === 'space') text += ' ';
    else if (t.t === 'fill') fill = text.length;
  }
  return { text, fill };
}
function renderDate(sec, v, opts) {
  const D = excelDate(v, opts.date1904);
  const hasAmPm = sec.some((t) => t.t === 'ampm');
  let out = '';
  const pad = (n, k = 2) => String(n).padStart(k, '0');
  const fracTok = sec.find((t) => t.t === 'frac');
  let S = D.S, ms = D.ms;
  if (!fracTok && ms >= 500) { S += 1; } // whole seconds round
  for (const t of sec) {
    switch (t.t) {
      case 'lit': out += t.v; break;
      case 'space': out += ' '; break;
      case 'date': {
        const c = t.v;
        if (c[0] === 'y') out += c.length <= 2 ? pad(D.y % 100) : String(D.y);
        else if (c[0] === 'm') out += c.length === 1 ? D.m + 1 : c.length === 2 ? pad(D.m + 1) : c.length === 3 ? MONTHS[D.m].slice(0, 3) : c.length === 5 ? MONTHS[D.m][0] : MONTHS[D.m];
        else if (c[0] === 'd') out += c.length === 1 ? (D.fake29 ? 29 : D.d) : c.length === 2 ? pad(D.fake29 ? 29 : D.d) : c.length === 3 ? DAYS[D.wd].slice(0, 3) : DAYS[D.wd];
        else if (c[0] === 'h') { let h = D.H; if (hasAmPm) h = h % 12 || 12; out += c.length >= 2 ? pad(h) : h; }
        else if (c[0] === 'n') out += c.length >= 2 ? pad(D.M) : D.M;
        else if (c[0] === 's') out += c.length >= 2 ? pad(Math.min(59, S)) : Math.min(59, S);
        break;
      }
      case 'frac': out += '.' + pad(Math.floor(ms / Math.pow(10, 3 - t.v)), t.v); break;
      case 'elapsed': {
        const total = v * 86400;
        if (t.v[0] === 'h') out += pad(Math.floor(total / 3600), t.v.length);
        else if (t.v[0] === 'm') out += pad(Math.floor(total / 60), t.v.length);
        else out += pad(Math.round(total), t.v.length);
        break;
      }
      case 'ampm': {
        const pm = D.H >= 12;
        out += /^A\/P$/i.test(t.v) ? (pm ? 'P' : 'A') : pm ? 'PM' : 'AM';
        break;
      }
      default:
    }
  }
  return out;
}
function renderNumber(sec, v, showMinus) {
  let pct = 0, scale = 0;
  // Trailing commas after the last digit scale by 1000.
  const lastDigit = sec.reduce((k, t, i) => (t.t === 'digit' ? i : k), -1);
  for (let i = lastDigit + 1; i < sec.length && sec[i].t === 'comma'; i++) scale++;
  for (const t of sec) if (t.t === 'pct') pct++;
  let x = v * Math.pow(100, pct) / Math.pow(1000, scale);
  const expAt = sec.findIndex((t) => t.t === 'exp');
  const pointAt = sec.findIndex((t) => t.t === 'point');
  const slashAt = sec.findIndex((t) => t.t === 'slash');
  const digitsBetween = (a, b) => sec.slice(a, b).filter((t) => t.t === 'digit');
  const thousands = sec.some((t, i) => t.t === 'comma' && i < lastDigit && sec.slice(0, i).some((u) => u.t === 'digit'));
  let intPart = '', fracPart = '', expPart = '';
  const neg = x < 0;
  x = Math.abs(x);
  if (slashAt >= 0) {
    // Fractions: "# ?/?" (whole part optional).
    const denDigits = digitsBetween(slashAt + 1, sec.length).length;
    const maxDen = Math.pow(10, Math.max(1, denDigits)) - 1;
    const hasWhole = sec.slice(0, slashAt).some((t, i) => t.t === 'lit' && /\s/.test(t.v) && digitsBetween(0, i).length);
    const whole = hasWhole ? Math.floor(x) : 0;
    const f = x - whole;
    let best = [0, 1], err = 1;
    for (let d = 1; d <= maxDen; d++) { const n = Math.round(f * d); const e = Math.abs(f - n / d); if (e < err - 1e-12) { err = e; best = [n, d]; } }
    let s = '';
    if (hasWhole && whole) s += whole + ' ';
    if (best[0] || !whole) s += `${best[0]}/${best[1]}`;
    return { text: (neg && showMinus ? '-' : '') + s.trim() };
  }
  const intDigits = digitsBetween(0, pointAt >= 0 ? pointAt : expAt >= 0 ? expAt : sec.length);
  const fracDigits = pointAt >= 0 ? digitsBetween(pointAt + 1, expAt >= 0 ? expAt : sec.length) : [];
  if (expAt >= 0) {
    const expDigits = digitsBetween(expAt + 1, sec.length).length || 1;
    const intLen = Math.max(1, intDigits.length);
    let e = x === 0 ? 0 : Math.floor(Math.log10(x));
    // Engineering style ("##0.0E+0") keeps the exponent a multiple of the integer digit count.
    if (intDigits.length > 1 && intDigits.some((t) => t.v === '#')) e = Math.floor(e / intLen) * intLen;
    let m = x / Math.pow(10, e);
    let mant = m.toFixed(fracDigits.length);
    if (parseFloat(mant) >= Math.pow(10, intDigits.length > 1 && intDigits.some((t) => t.v === '#') ? intLen : 1)) { e += 1; m = x / Math.pow(10, e); mant = m.toFixed(fracDigits.length); }
    [intPart, fracPart = ''] = mant.split('.');
    expPart = (e < 0 ? '-' : sec[expAt].v === '+' ? '+' : '') + String(Math.abs(e)).padStart(expDigits, '0');
  } else {
    const fixed = x.toFixed(Math.min(20, fracDigits.length));
    [intPart, fracPart = ''] = fixed.split('.');
  }
  // Integer digits: zeros pad, '#' drops a lone zero, '?' pads with spaces.
  const minInt = intDigits.filter((t) => t.v === '0').length;
  if (intPart === '0' && !intDigits.some((t) => t.v === '0')) intPart = '';
  if (intPart.length < minInt) intPart = intPart.padStart(minInt, '0');
  const qInt = intDigits.filter((t) => t.v === '?').length;
  if (intPart.length < minInt + qInt && qInt) intPart = intPart.padStart(Math.min(minInt + qInt, intDigits.length), ' ');
  if (thousands) intPart = addThousands(intPart.trim()).padStart(intPart.length, ' ');
  // Fraction digits: trailing zeros drop for '#', become spaces for '?'.
  let fp = fracPart.split('');
  for (let k = fracDigits.length - 1; k >= 0; k--) {
    if (fp[k] !== '0') break;
    if (fracDigits[k].v === '#') fp[k] = '';
    else if (fracDigits[k].v === '?') fp[k] = ' ';
    else break;
  }
  fracPart = fp.join('');
  // Put it together following the section's layout.
  let out = '', fill = null;
  let intDone = false, fracDone = false, expDone = false;
  for (let i = 0; i < sec.length; i++) {
    const t = sec[i];
    if (t.t === 'digit' || t.t === 'comma') {
      if (i < (pointAt >= 0 ? pointAt : expAt >= 0 ? expAt : sec.length)) { if (!intDone) { out += intPart; intDone = true; } }
      else if (expAt >= 0 && i > expAt) { if (!expDone) { out += expPart; expDone = true; } }
      else if (!fracDone) { out += fracPart; fracDone = true; }
      continue;
    }
    switch (t.t) {
      case 'point': if (!intDone) { out += intPart; intDone = true; } out += fracDigits.length && fracPart.length ? '.' : fracDigits.length ? '' : '.'; break;
      case 'exp': out += 'E'; break;
      case 'pct': out += '%'; break;
      case 'lit': out += t.v; break;
      case 'space': out += ' '; break;
      case 'fill': fill = out.length; break;
      case 'text': break;
      default:
    }
  }
  if (!intDone && !fracDone && !intDigits.length && !fracDigits.length) out = out || '';
  if (neg && showMinus) {
    // The minus sign goes before the first digit (after a currency symbol or other leading text).
    const k = out.search(/[0-9.]/);
    out = k > 0 && /^[^\d]*$/.test(out.slice(0, k)) && !/\s$/.test(out.slice(0, k)) ? '-' + out : k >= 0 ? out.slice(0, k) + '-' + out.slice(k) : '-' + out;
    if (fill != null && k >= 0 && fill > k) fill += 1;
  }
  return { text: out, fill };
}
/* Excel's 64-color legacy palette (indexed colors). */
const EXCEL_INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'].map(hexToRgb);
