/* ---------- Reading PDF pages for conversion (PDF to Word, PowerPoint, Excel) ----------
   Positions are points with the origin at the top left of the page as it is shown, y going down. */

/* Font family names Office apps understand, from PostScript names found in PDFs. */
const FAMILY_ALIASES = {
  timesnewroman: 'Times New Roman', timesroman: 'Times New Roman', times: 'Times New Roman', timesnewromanps: 'Times New Roman',
  arial: 'Arial', arialnarrow: 'Arial Narrow', arialblack: 'Arial Black', arialunicodems: 'Arial',
  helvetica: 'Helvetica', helveticaneue: 'Helvetica Neue', couriernew: 'Courier New', courier: 'Courier New',
  calibri: 'Calibri', calibrilight: 'Calibri Light', cambria: 'Cambria', cambriamath: 'Cambria', georgia: 'Georgia', garamond: 'Garamond',
  verdana: 'Verdana', tahoma: 'Tahoma', trebuchetms: 'Trebuchet MS', segoeui: 'Segoe UI', bookantiqua: 'Book Antiqua',
  palatinolinotype: 'Palatino Linotype', palatino: 'Palatino', centurygothic: 'Century Gothic', consolas: 'Consolas',
  lucidaconsole: 'Lucida Console', symbol: 'Symbol', wingdings: 'Wingdings', aptos: 'Aptos', aptosdisplay: 'Aptos Display',
  franklingothic: 'Franklin Gothic', gillsans: 'Gill Sans', constantia: 'Constantia', corbel: 'Corbel', candara: 'Candara',
  liberationsans: 'Liberation Sans', liberationserif: 'Liberation Serif', liberationmono: 'Liberation Mono',
  dejavusans: 'DejaVu Sans', dejavuserif: 'DejaVu Serif', carlito: 'Carlito', caladea: 'Caladea',
};
const STYLE_WORDS = /(bold|italic|oblique|regular|roman|medium|light|thin|semibold|demibold|demi|black|heavy|book|condensed|narrow|extra|ultra|semi|it|bd|md|lt|bk|mt|ps)+$/i;
function familyFromName(psName, font) {
  let n = String(psName || '').replace(/^[A-Z]{6}\+/, '');
  if (!n || /^(F\d+|T\d+(_\d+)?|C\d+_\d+|TT[0-9A-F]{4,}|font\d*|[A-Z]{1,2}\d+|Type3)$/i.test(n)) {
    return font && font.mono ? 'Courier New' : font && font.serif ? 'Times New Roman' : 'Arial';
  }
  n = n.split(/[-,]/)[0];
  n = n.replace(/(PSMT|PS|MT)$/,'');
  const key0 = n.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (FAMILY_ALIASES[key0]) return FAMILY_ALIASES[key0];
  const stripped = n.replace(STYLE_WORDS, '') || n;
  const key = stripped.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (FAMILY_ALIASES[key]) return FAMILY_ALIASES[key];
  // OpenSans -> Open Sans, SourceSansPro -> Source Sans Pro
  return stripped.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/_/g, ' ').trim() || 'Arial';
}

/* Private-use bullets left behind by Symbol and Wingdings fonts. */
const PUA_BULLETS = { '': '•', '': '▪', '': '➢', '': '❖', '': '✓', '': '●', '': '■', '': '◻', '': '➔', '': '►', '': '○', '': '-' };
function cleanText(s) {
  return String(s).replace(/[-]/g, (c) => PUA_BULLETS[c] || '•').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/­/g, '');
}

const textItemFonts = new WeakMap();
function fontOf(page, styles, fontName) {
  let cache = textItemFonts.get(page);
  if (!cache) { cache = {}; textItemFonts.set(page, cache); }
  if (cache[fontName]) return cache[fontName];
  const style = styles[fontName] || {};
  const font = { name: '', bold: false, italic: false, mono: style.fontFamily === 'monospace', serif: style.fontFamily === 'serif' };
  try {
    if (page.commonObjs.has(fontName)) {
      const f = page.commonObjs.get(fontName);
      const name = String(f.name || '').replace(/^[A-Z]{6}\+/, '');
      font.name = name;
      font.bold = !!f.bold || /bold|black|heavy|semibold|demi/i.test(name);
      font.italic = !!f.italic || /italic|oblique/i.test(name);
      font.mono = font.mono || !!f.isMonospace || /mono|courier|consol/i.test(name);
      font.serif = !font.mono && (!!f.isSerifFont || /times|roman|serif|georgia|garamond|cambria|caladea|book|minion|palatino|baskerville/i.test(name)) && !/sans/i.test(name);
    }
  } catch { /* font not loaded */ }
  font.family = familyFromName(font.name, font);
  cache[fontName] = font;
  return font;
}

/* Everything a converter needs to know about one page. */
async function analyzePage(src, index, { background = true, dpi = 150, images = false } = {}) {
  const pd = await getPdfjs(src);
  const page = await pd.getPage(index + 1);
  const vp1 = page.getViewport({ scale: 1 });
  const out = { w: vp1.width, h: vp1.height, items: [], lines: [], images: [], bg: null, ocr: false };
  const glyphs = [];
  let s = 1;
  if (background) {
    s = fitScale(vp1.width, vp1.height, dpi / 72, 16e6, 6000);
    const vp = page.getViewport({ scale: s });
    const canvas = canvasFor(vp.width, vp.height);
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Draw everything except the words, and note where each letter would have gone and in what color.
    const rec = new Proxy(ctx, {
      get(t, prop) {
        if (prop === 'fillText' || prop === 'strokeText') {
          return (str, x, y) => {
            const m = t.getTransform();
            glyphs.push({ x: (m.a * x + m.c * y + m.e) / s, y: (m.b * x + m.d * y + m.f) / s, c: prop === 'fillText' ? t.fillStyle : t.strokeStyle });
          };
        }
        const v = t[prop];
        return typeof v === 'function' ? v.bind(t) : v;
      },
      set(t, prop, value) { t[prop] = value; return true; },
    });
    await page.render({ canvasContext: rec, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
    out.bg = { canvas, scale: s, blank: isBlankCanvas(canvas) };
  } else {
    try { await page.getOperatorList(); } catch (e) { console.warn(e); }
  }
  const tc = await page.getTextContent();
  for (const it of tc.items) {
    if (!it.str || !it.transform) continue;
    const m = pdfjsLib.Util.transform(vp1.transform, it.transform);
    const size = Math.hypot(m[2], m[3]);
    if (!size || size < 0.5) continue;
    const st = tc.styles[it.fontName] || {};
    out.items.push({
      str: cleanText(it.str), x: m[4], y: m[5], w: Math.abs(it.width), size,
      angle: Math.atan2(m[1], m[0]),
      ascent: (st.ascent || 0.8) * size, descent: -(st.descent || -0.2) * size,
      font: fontOf(page, tc.styles, it.fontName),
    });
  }
  // Filled-in form fields keep their values.
  try {
    for (const a of await page.getAnnotations()) {
      if (a.subtype !== 'Widget' || a.fieldType !== 'Tx' || typeof a.fieldValue !== 'string' || !a.fieldValue.trim() || !a.rect) continue;
      const [x1, y1, x2, y2] = pdfjsLib.Util.normalizeRect(a.rect);
      const p1 = vp1.convertToViewportPoint(x1, y1), p2 = vp1.convertToViewportPoint(x2, y2);
      const top = Math.min(p1[1], p2[1]), bottom = Math.max(p1[1], p2[1]);
      const size = clamp((bottom - top) * 0.62, 6, 14);
      out.items.push({ str: cleanText(a.fieldValue.split('\n')[0]), x: Math.min(p1[0], p2[0]) + 2, y: (top + bottom) / 2 + size * 0.35, w: Math.abs(p2[0] - p1[0]) - 4, size, angle: 0, ascent: size * 0.8, descent: size * 0.2, font: { family: 'Arial', name: 'Helvetica', bold: false, italic: false }, form: true, color: [0, 0, 0] });
    }
  } catch { /* no annotations */ }
  if (background) assignColors(out.items, glyphs);
  const shown = out.items.filter((it) => it.visible !== false);
  out.ocr = out.items.length > 4 && shown.length < out.items.length * 0.5;
  if (images) out.images = await imageBoxes(page, vp1);
  page.cleanup();
  out.lines = buildLines(out.items.filter((it) => (out.ocr ? true : it.visible !== false)));
  return out;
}

function isBlankCanvas(canvas) {
  const w = canvas.width, hgt = canvas.height;
  const step = Math.max(1, Math.floor(Math.sqrt((w * hgt) / 40000)));
  const d = canvas.getContext('2d').getImageData(0, 0, w, hgt).data;
  let ink = 0, n = 0;
  for (let y = 0; y < hgt; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      n++;
      if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) ink++;
    }
  }
  return ink / n < 0.0004;
}

function parseCanvasColor(c) {
  if (typeof c !== 'string') return [0, 0, 0];
  if (c[0] === '#') {
    const v = c.length === 4 ? c.slice(1).split('').map((ch) => ch + ch).join('') : c.slice(1, 7);
    const n = parseInt(v, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return [p[0] / 255, p[1] / 255, p[2] / 255];
  }
  return [0, 0, 0];
}
/* Gives each text item the color its letters were drawn in. Items with no drawn letters are invisible (like the text layer of a scan). */
function assignColors(items, glyphs) {
  const rows = new Map();
  for (const g of glyphs) {
    const k = Math.round(g.y / 4);
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push(g);
  }
  for (const it of items) {
    if (it.form) { it.visible = true; continue; }
    const counts = new Map();
    const k0 = Math.round((it.y - it.size * 0.6) / 4), k1 = Math.round((it.y + it.size * 0.6) / 4);
    const cosA = Math.cos(it.angle), sinA = Math.sin(it.angle);
    for (let k = k0; k <= k1; k++) {
      for (const g of rows.get(k) || []) {
        // Position along and across the text direction.
        const dx = g.x - it.x, dy = g.y - it.y;
        const along = dx * cosA + dy * sinA, across = -dx * sinA + dy * cosA;
        if (along < -1 || along > it.w + 1 || Math.abs(across) > it.size * 0.6) continue;
        counts.set(g.c, (counts.get(g.c) || 0) + 1);
      }
    }
    if (!counts.size) { it.visible = false; it.color = [0, 0, 0]; continue; }
    it.visible = true;
    let best = null, bn = -1;
    for (const [c, n] of counts) if (n > bn) { best = c; bn = n; }
    it.color = parseCanvasColor(best);
  }
}

/* Where pictures sit on the page (from the drawing instructions). */
async function imageBoxes(page, vp1) {
  const out = [];
  let ops;
  try { ops = await page.getOperatorList(); } catch { return out; }
  const OPS = pdfjsLib.OPS;
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.paintJpegXObject].filter((v) => v != null));
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = pdfjsLib.Util.transform(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (args && args[0]) ctm = pdfjsLib.Util.transform(ctm, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (imageOps.has(fn)) {
      const m = pdfjsLib.Util.transform(vp1.transform, ctm);
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const box = { x: Math.max(0, Math.min(...xs)), y: Math.max(0, Math.min(...ys)) };
      box.w = Math.min(vp1.width, Math.max(...xs)) - box.x;
      box.h = Math.min(vp1.height, Math.max(...ys)) - box.y;
      if (box.w >= 8 && box.h >= 8) out.push(box);
    }
  }
  // Merge pictures that overlap (tiles of one image, masks).
  const merged = [];
  for (const b of out.sort((a, c) => a.y - c.y)) {
    const o = merged.find((m) => b.x < m.x + m.w - 1 && m.x < b.x + b.w - 1 && b.y < m.y + m.h - 1 && m.y < b.y + b.h - 1);
    if (o) {
      const x1 = Math.max(o.x + o.w, b.x + b.w), y1 = Math.max(o.y + o.h, b.y + b.h);
      o.x = Math.min(o.x, b.x); o.y = Math.min(o.y, b.y); o.w = x1 - o.x; o.h = y1 - o.y;
    } else merged.push({ ...b });
  }
  return merged;
}

/* Cuts a picture out of the page background. */
async function cropImage(bg, box, { maxSide = 1600 } = {}) {
  const s = bg.scale;
  const sx = Math.max(0, Math.floor(box.x * s)), sy = Math.max(0, Math.floor(box.y * s));
  const sw = Math.min(bg.canvas.width - sx, Math.ceil(box.w * s)), sh = Math.min(bg.canvas.height - sy, Math.ceil(box.h * s));
  if (sw < 2 || sh < 2) return null;
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const c = canvasFor(sw * k, sh * k);
  c.getContext('2d').drawImage(bg.canvas, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const bytes = await blobBytes(await canvasToBlob(c, 'image/jpeg', 0.88));
  freeCanvas(c);
  return { bytes, type: 'jpeg', px: [c.width, c.height] };
}
async function canvasJpeg(canvas, q = 0.82) {
  return blobBytes(await canvasToBlob(canvas, 'image/jpeg', q));
}

/* ---------- Lines ----------
   A line: { y: baseline, x0, x1, size, top, bottom, segs: [{ x0, x1, runs: [{ text, family, bold, italic, size, color, rise }] }] } */
const sameStyle = (a, b) => a.family === b.family && a.bold === b.bold && a.italic === b.italic && Math.abs(a.size - b.size) < 0.3 && Math.abs(a.rise - b.rise) < 0.5 && a.color.every((v, i) => Math.abs(v - b.color[i]) < 0.02);
function buildLines(items, { segGap = 1.15 } = {}) {
  const its = items.filter((it) => Math.abs(it.angle) < 0.03 && it.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of its) {
    let best = null, bd = Infinity;
    for (let k = lines.length - 1; k >= 0 && k >= lines.length - 8; k--) {
      const L = lines[k];
      const small = it.size < 0.85 * L.size || L.size < 0.85 * it.size;
      const tol = (small ? 0.5 : 0.36) * Math.max(L.size, it.size);
      const d = Math.abs(L.y - it.y);
      if (d > tol || d >= bd) continue;
      // Don't stack text that sits on top of other text in this line.
      if (L.items.some((o) => it.x < o.x + o.w - 0.3 * it.size && o.x < it.x + it.w - 0.3 * it.size)) continue;
      best = L; bd = d;
    }
    if (!best) { best = { y: it.y, size: it.size, items: [] }; lines.push(best); }
    best.items.push(it);
    if (it.size > best.size * 1.05) { best.size = it.size; best.y = it.y; }
  }
  for (const L of lines) {
    L.items.sort((a, b) => a.x - b.x);
    L.segs = [];
    let seg = null, prev = null;
    for (const it of L.items) {
      const style = { family: it.font.family || 'Arial', bold: !!it.font.bold, italic: !!it.font.italic, size: Math.round(it.size * 2) / 2, color: it.color || [0, 0, 0], rise: Math.round((L.y - it.y) * 2) / 2 };
      let text = it.str;
      if (seg) {
        const gap = it.x - seg.x1;
        const em = Math.max(it.size, prev.size);
        if (gap > segGap * em) seg = null;
        else if (gap > 0.13 * em && !/\s$/.test(seg.runs[seg.runs.length - 1].text) && !/^\s/.test(text)) text = ' ' + text;
      }
      if (!seg) {
        seg = { x0: it.x, x1: it.x + it.w, runs: [] };
        L.segs.push(seg);
        text = text.replace(/^\s+/, '');
      }
      const last = seg.runs[seg.runs.length - 1];
      if (last && sameStyle(last, style)) last.text += text;
      else seg.runs.push({ text, ...style });
      seg.x1 = Math.max(seg.x1, it.x + it.w);
      prev = it;
    }
    for (const sg of L.segs) {
      const r = sg.runs[sg.runs.length - 1];
      r.text = r.text.replace(/\s+$/, '');
      sg.text = sg.runs.map((x) => x.text).join('');
    }
    L.segs = L.segs.filter((sg) => sg.text);
    L.x0 = L.segs.length ? L.segs[0].x0 : 0;
    L.x1 = L.segs.length ? L.segs[L.segs.length - 1].x1 : 0;
    // The style most of the line is written in.
    const tally = new Map();
    for (const sg of L.segs) for (const r of sg.runs) tally.set(r.size, (tally.get(r.size) || 0) + r.text.length);
    L.size = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] || L.size;
    L.top = L.y - L.size * 0.8;
    L.bottom = L.y + L.size * 0.22;
    L.text = L.segs.map((sg) => sg.text).join('\t');
    delete L.items;
  }
  return lines.filter((L) => L.segs.length).sort((a, b) => a.y - b.y || a.x0 - b.x0);
}

/* ---------- Paragraphs (for flowing text) ---------- */
const BULLET_RE = /^([•●▪■◦○◆►➢❖✓\-–—*·]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxIVX]{1,5}[.)])\s+/;
function mainSize(lines) {
  const t = new Map();
  for (const L of lines) for (const sg of L.segs) for (const r of sg.runs) t.set(r.size, (t.get(r.size) || 0) + r.text.length);
  return [...t].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
}
/* Finds a vertical gap down the middle of the page, as in two-column layouts. Returns its x or null. */
function findGutter(lines, w) {
  const body = lines.filter((L) => L.segs.length === 1 && L.x1 - L.x0 > w * 0.12);
  if (body.length < 8) return null;
  const bins = new Float64Array(Math.ceil(w));
  for (const L of lines) for (const sg of L.segs) for (let x = Math.max(0, Math.floor(sg.x0)); x < Math.min(w, Math.ceil(sg.x1)); x++) bins[x]++;
  let best = null;
  for (let x = Math.floor(w * 0.3); x < w * 0.7; x++) {
    if (bins[x] > 0) continue;
    let x2 = x;
    while (x2 < w * 0.75 && bins[x2] === 0) x2++;
    if (x2 - x >= 8 && (!best || x2 - x > best[1] - best[0])) best = [x, x2];
    x = x2;
  }
  if (!best) return null;
  const mid = (best[0] + best[1]) / 2;
  const left = lines.filter((L) => L.x1 <= mid).length, right = lines.filter((L) => L.x0 >= mid).length;
  return left >= 4 && right >= 4 ? mid : null;
}
function readingOrder(lines, w) {
  const g = findGutter(lines, w);
  if (g == null) return lines;
  const full = lines.filter((L) => L.x0 < g && L.x1 > g);
  const left = lines.filter((L) => L.x1 <= g), right = lines.filter((L) => L.x0 >= g);
  // Full-width lines (titles) stay where they are: before the columns if above them.
  const colTop = Math.min(...[...left, ...right].map((L) => L.y));
  return [...full.filter((L) => L.y < colTop), ...left, ...right, ...full.filter((L) => L.y >= colTop)];
}
function groupParagraphs(lines, w) {
  const body = mainSize(lines);
  const paras = [];
  let cur = null;
  const right = Math.max(...lines.map((L) => L.x1), 0);
  for (const L of lines) {
    const single = L.segs.length === 1;
    const prev = cur && cur.lines[cur.lines.length - 1];
    let join = false;
    if (cur && single && prev.segs.length === 1 && !BULLET_RE.test(L.text)) {
      const gap = L.y - prev.y;
      const sizeOk = Math.abs(L.size - prev.size) <= 0.6;
      const spacing = cur.lines.length > 1 ? cur.lineGap : null;
      const gapOk = gap > 0 && gap < prev.size * 1.75 && (spacing == null || Math.abs(gap - spacing) < prev.size * 0.35);
      const prevFull = prev.x1 > right - prev.size * 6 || (cur.align === 'center');
      const indentOk = Math.abs(L.x0 - cur.textX) < prev.size * 0.6 || (cur.lines.length === 1 && Math.abs(L.x0 - prev.x0) > 0 && L.x0 > prev.x0 - prev.size * 3 && L.x0 < prev.x0 + prev.size * 4);
      const centered = Math.abs((L.x0 + L.x1) / 2 - (prev.x0 + prev.x1) / 2) < 3 && Math.abs(L.x0 - prev.x0) > 6;
      join = sizeOk && gapOk && ((prevFull && indentOk) || (centered && cur.align === 'center'));
    }
    if (join) {
      if (cur.lines.length === 1) {
        cur.lineGap = L.y - prev.y;
        cur.textX = L.x0;
        if (Math.abs((L.x0 + L.x1) / 2 - (prev.x0 + prev.x1) / 2) < 3 && Math.abs(L.x0 - prev.x0) > 6) cur.align = 'center';
      }
      cur.lines.push(L);
    } else {
      cur = { lines: [L], textX: L.x0, lineGap: null, align: 'left' };
      const m = L.text.match(BULLET_RE);
      if (m && single) {
        cur.bullet = true;
        const r = L.segs[0].runs[0];
        const bw = (m[0].length / Math.max(1, L.text.length)) * (L.x1 - L.x0);
        cur.textX = L.x0 + Math.max(bw, r.size * 1.1);
      }
      paras.push(cur);
    }
  }
  for (const p of paras) {
    const first = p.lines[0], last = p.lines[p.lines.length - 1];
    p.x0 = Math.min(...p.lines.map((L) => L.x0));
    p.x1 = Math.max(...p.lines.map((L) => L.x1));
    p.size = mainSize(p.lines);
    p.heading = p.lines.length <= 2 && p.size >= body * 1.25 && first.segs.length === 1;
    if (p.align !== 'center' && p.lines.length === 1 && first.segs.length === 1) {
      const c = (first.x0 + first.x1) / 2;
      if (Math.abs(c - w / 2) < w * 0.02 && first.x0 > w * 0.18) p.align = 'center';
      else if (first.x1 > right - 2 && first.x0 > w * 0.5) p.align = 'right';
    }
    if (p.lines.length > 2 && p.align === 'left') {
      const inner = p.lines.slice(0, -1);
      if (inner.every((L) => Math.abs(L.x1 - p.x1) < 1.5)) p.align = 'justify';
    }
    p.top = first.top;
    p.bottom = last.bottom;
  }
  return paras;
}
