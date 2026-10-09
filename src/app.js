/* PDF Toolkit: offline PDF tools. Every file is processed inside this browser tab. */
(function () {
'use strict';

const { PDFDocument, degrees, StandardFonts, rgb, PDFName, PDFRawStream, PDFNumber, PDFArray, PDFRef, PDFBool } = PDFLib;
const N = (s) => PDFName.of(s);

/* ---------- pdf.js worker (bundled in this file, started from a blob) ---------- */
{
  const el = document.getElementById('pdfjs-worker-src');
  pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([el.textContent], { type: 'text/javascript' }));
  el.remove();
}

/* ---------- Icons ---------- */
const svg = (body) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON = {
  merge: svg('<path d="M7.5 14.5H5A1.5 1.5 0 0 1 3.5 13V4A1.5 1.5 0 0 1 5 2.5h6A1.5 1.5 0 0 1 12.5 4v2"/><rect x="7.5" y="6" width="9" height="11.5" rx="1.5"/>'),
  images: svg('<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><circle cx="7" cy="8" r="1.5"/><path d="M3 15l4.5-4.5 3 3 2-2 4.5 4.5"/>'),
  organize: svg('<rect x="3" y="2.5" width="5.5" height="6.5" rx="1"/><rect x="11.5" y="2.5" width="5.5" height="6.5" rx="1"/><rect x="3" y="11" width="5.5" height="6.5" rx="1"/><rect x="11.5" y="11" width="5.5" height="6.5" rx="1"/>'),
  split: svg('<circle cx="5.5" cy="5.5" r="2.5"/><circle cx="5.5" cy="14.5" r="2.5"/><path d="M7.6 6.9L17 14M7.6 13.1L17 6"/>'),
  compress: svg('<path d="M10 2.5v5M7 5l3 3 3-3M10 17.5v-5M7 15l3-3 3 3M4 10h12"/>'),
  toimg: svg('<path d="M4.5 2.5h7l4 4v11h-11z"/><path d="M11.5 2.5v4h4"/><path d="M6.5 15l2.5-3 1.7 1.8 1.3-1.3 1.5 2.5"/>'),
  numbers: svg('<path d="M8 3L6.5 17M13.5 3L12 17M3.5 7.5h13M3 12.5h13"/>'),
  convert: svg('<path d="M8 2.5h4.5l4 4V16a1.5 1.5 0 0 1-1.5 1.5H8"/><path d="M12.5 2.5v4h4"/><path d="M2.5 11h7M7 8.5l2.5 2.5L7 13.5"/>'),
  rotl: svg('<path d="M6.75 16.13A6.5 6.5 0 1 0 4.37 7.25"/><path d="M4.37 3.25v4h4"/>'),
  rotr: svg('<path d="M13.25 16.13A6.5 6.5 0 1 1 15.63 7.25"/><path d="M15.63 3.25v4h-4"/>'),
  x: svg('<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>'),
  trash: svg('<path d="M3.5 5.5h13M8 5.5v-2h4v2M5.5 5.5l.8 11a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4l.8-11"/>'),
  plus: svg('<path d="M10 4v12M4 10h12"/>'),
  lock: svg('<rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M6.8 8.5V6.3a3.2 3.2 0 0 1 6.4 0v2.2"/>'),
  undo: svg('<path d="M7.5 4.5L4 8l3.5 3.5"/><path d="M4.5 8H12a4.5 4.5 0 0 1 0 9H8.5"/>'),
  sort: svg('<path d="M5.5 3.5v13M3 14l2.5 2.5L8 14M11 5h6M11 9.5h4.5M11 14h3"/>'),
  download: svg('<path d="M10 3v10M6 9.5l4 4 4-4M4 17h12"/>'),
  check: svg('<path d="M5 10.5l3.2 3.2L15 6.5"/>'),
  info: svg('<circle cx="10" cy="10" r="7.5"/><path d="M10 9v5M10 6.3v.1"/>'),
  alert: svg('<path d="M10 3l7.5 13.5h-15z"/><path d="M10 8.5v3.5M10 14.4v.1"/>'),
  doc: svg('<path d="M5 2.5h6.5l4 4v11H5z"/><path d="M11.5 2.5v4h4M7.5 10.5h5M7.5 13.5h5"/>'),
  globe: svg('<circle cx="10" cy="10" r="7.5"/><path d="M2.5 10h15M10 2.5c2.2 2.3 3.2 4.8 3.2 7.5s-1 5.2-3.2 7.5c-2.2-2.3-3.2-4.8-3.2-7.5s1-5.2 3.2-7.5z"/>'),
  phone: svg('<rect x="6" y="2" width="8" height="16" rx="2"/><path d="M9 15.5h2"/>'),
  pen: svg('<path d="M13.5 3.5l3 3-9 9H4.5v-3z"/><path d="M3 18h14"/>'),
};
const DZ_ART = '<svg viewBox="0 0 168 118" aria-hidden="true"><defs><filter id="dzs" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#10141a" flood-opacity=".2"/></filter></defs>'
  + '<rect x="34" y="20" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)" transform="rotate(-10 63 58)"/>'
  + '<rect x="78" y="18" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)" transform="rotate(9 107 56)"/>'
  + '<rect x="55" y="12" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)"/>'
  + '<path d="M64 28h40M64 35h33M64 42h40M64 49h28M64 56h40M64 63h20" stroke="#D3D9E2" stroke-width="2.6" stroke-linecap="round"/>'
  + '<circle cx="112" cy="86" r="15" style="fill:var(--ink)"/><path d="M112 79v14M105 86h14" style="stroke:var(--on-ink)" stroke-width="2.8" stroke-linecap="round"/></svg>';

/* ---------- Small helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const norm = (a) => (((Math.round((a || 0) / 90) * 90) % 360) + 360) % 360;
const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;
const pad = (n, w) => String(n).padStart(w, '0');
const baseName = (name) => (name || 'document').replace(/\.[^./]+$/, '') || 'document';
function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
  return `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
}

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v; // only ever used with our own icon markup
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === '') continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}
const ico = (name, cls = 'ico') => h('span', { class: cls, html: ICON[name] });

function makeQueue(limit) {
  let active = 0;
  const waiting = [];
  const pump = () => {
    while (active < limit && waiting.length) {
      const { fn, res, rej } = waiting.shift();
      active++;
      Promise.resolve().then(fn).then(res, rej).finally(() => { active--; pump(); });
    }
  };
  return (fn) => new Promise((res, rej) => { waiting.push({ fn, res, rej }); pump(); });
}

function indexOfBytes(hay, needle, from = 0) {
  const first = needle[0], len = needle.length, end = hay.length - len;
  outer: for (let i = from; i <= end; i++) {
    if (hay[i] !== first) continue;
    for (let j = 1; j < len; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
const PDF_SIG = ascii('%PDF-');
const ENC_SIG = ascii('/Encrypt');

function looksEncrypted(bytes) {
  let i = 0;
  while ((i = indexOfBytes(bytes, ENC_SIG, i)) !== -1) {
    const c = bytes[i + ENC_SIG.length];
    if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x3c || (c >= 0x30 && c <= 0x39)) return true;
    i += ENC_SIG.length;
  }
  return false;
}

function canvasFor(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
function canvasToBlob(canvas, type, quality) {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the image'))), type, quality));
}
const blobBytes = async (blob) => new Uint8Array(await blob.arrayBuffer());
function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('This image could not be read'));
    img.src = url;
  });
}

/* ---------- JPEG helpers ---------- */
function jpegOrientation(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return 1;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xda || m === 0xd9) return 1;
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10;
      const le = b[t] === 0x49;
      const u16 = (o) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
      const u32 = (o) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
      const ifd = t + u32(t + 4);
      if (ifd + 2 > b.length) return 1;
      const count = u16(ifd);
      for (let k = 0; k < count; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 12 > b.length) break;
        if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    if (len < 2) return 1;
    i += 2 + len;
  }
  return 1;
}
/* Removes APP1 segments (EXIF and XMP). That drops rotation flags and photo location data. */
function stripApp1(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const keep = [b.subarray(0, 2)];
  let i = 2, changed = false;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) break;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xda || m === 0xd9) break;
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { keep.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) break;
    if (m === 0xe1) changed = true; else keep.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  if (!changed) return b;
  keep.push(b.subarray(i));
  let total = 0;
  for (const k of keep) total += k.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const k of keep) { out.set(k, o); o += k.length; }
  return out;
}

/* ---------- Sources (files the person added) ---------- */
const sources = new Map();
let seq = 0;
const IMG_EXT = /\.(jpe?g|jfif|png|gif|webp|heic|heif|bmp|tiff?|avif)$/i;
const OFFICE_EXT = /\.(docx?|xlsx?|pptx?|pages|numbers|key|rtf|txt|csv|odt|ods|odp|html?)$/i;

async function classify(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  if (indexOfBytes(head, PDF_SIG) !== -1 || /\.pdf$/i.test(file.name) || file.type === 'application/pdf') return 'pdf';
  if ((file.type && file.type.startsWith('image/')) || IMG_EXT.test(file.name)) return 'image';
  return null;
}
function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  return 'other';
}

async function createSource(file, kind) {
  const src = { id: 's' + (++seq), kind, name: file.name || (kind === 'pdf' ? 'Document.pdf' : 'Pasted image.png'), size: file.size, file };
  if (kind === 'pdf') {
    src.bytes = new Uint8Array(await file.arrayBuffer());
    src.encrypted = looksEncrypted(src.bytes);
    try {
      const pd = await getPdfjs(src);
      src.pages = pd.numPages;
    } catch (e) {
      console.warn('Could not open', src.name, e);
      toast(src.pwCancelled ? `Skipped “${src.name}”. It needs its password to open.` : `Couldn't open “${src.name}”. It may be damaged or not really a PDF.`, 'error');
      return null;
    }
  } else {
    src.fmt = sniffImage(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    src.url = URL.createObjectURL(file);
    try {
      const img = await loadImage(src.url);
      src.w = img.naturalWidth;
      src.h = img.naturalHeight;
      if (!src.w || !src.h) throw new Error('empty image');
      src.pages = 1;
    } catch (e) {
      URL.revokeObjectURL(src.url);
      const heic = /\.(heic|heif)$/i.test(src.name) || /hei[cf]/i.test(file.type);
      toast(heic ? `This browser can't read “${src.name}”. Open the toolkit in Safari for HEIC photos.` : `Couldn't read “${src.name}” as an image.`, 'error');
      return null;
    }
  }
  sources.set(src.id, src);
  return src;
}

function getPdfjs(src) {
  if (!src._pdfjs) {
    const task = pdfjsLib.getDocument({
      data: src.bytes.slice(),
      isEvalSupported: false,
      enableXfa: false,
      disableAutoFetch: true,
      disableStream: true,
      verbosity: 0,
    });
    task.onPassword = (update, reason) => {
      const wrong = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
      askPassword(src.name, wrong).then((pw) => {
        if (pw == null) { src.pwCancelled = true; task.destroy(); }
        else { src.encrypted = true; update(pw); }
      });
    };
    src._pdfjs = task.promise;
    src._pdfjs.catch(() => { src._pdfjs = null; });
  }
  return src._pdfjs;
}

/* pdf-lib copy of a PDF for page copying. Returns null when the file is locked or damaged,
   in which case its pages are flattened to images instead. */
async function getLib(src) {
  if (src.libFailed) return null;
  if (!src._lib) src._lib = PDFDocument.load(src.bytes, { updateMetadata: false });
  try {
    return await src._lib;
  } catch (e) {
    console.warn('Falling back to flattened pages for', src.name, e);
    src._lib = null;
    src.libFailed = true;
    return null;
  }
}
async function loadFresh(src) {
  if (src.libFailed) return null;
  try { return await PDFDocument.load(src.bytes, { updateMetadata: false }); }
  catch (e) { console.warn(e); src.libFailed = true; return null; }
}
const willFlatten = (src) => src.kind === 'pdf' && (src.libFailed || src.encrypted);

/* ---------- Rendering with pdf.js ---------- */
const renderQueue = makeQueue(2);
function fitScale(w1, h1, scale, maxPixels = 24e6, maxSide = 12000) {
  let s = scale;
  const px = w1 * s * h1 * s;
  if (px > maxPixels) s *= Math.sqrt(maxPixels / px);
  const side = Math.max(w1, h1) * s;
  if (side > maxSide) s *= maxSide / side;
  return s;
}
async function renderPdfPage(src, index, { dpi, maxSide, extraRot = 0 }) {
  const pd = await getPdfjs(src);
  const page = await pd.getPage(index + 1);
  const rotation = norm(page.rotate + extraRot);
  const vp1 = page.getViewport({ scale: 1, rotation });
  let s = dpi ? dpi / 72 : maxSide / Math.max(vp1.width, vp1.height);
  s = fitScale(vp1.width, vp1.height, s);
  const vp = page.getViewport({ scale: s, rotation });
  const canvas = canvasFor(vp.width, vp.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
  page.cleanup();
  return { canvas, widthPt: vp1.width, heightPt: vp1.height };
}
async function pageSize(src, index) {
  const pd = await getPdfjs(src);
  const page = await pd.getPage(index + 1);
  const vp = page.getViewport({ scale: 1 });
  return { w: vp.width, h: vp.height };
}

const thumbs = new Map();
function getThumb(src, index, maxSide = 360) {
  if (src.kind === 'image') return Promise.resolve(src.url);
  const key = `${src.id}:${index}:${maxSide}`;
  let p = thumbs.get(key);
  if (!p) {
    p = renderQueue(async () => {
      const { canvas } = await renderPdfPage(src, index, { maxSide });
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.86);
      canvas.width = canvas.height = 0;
      return URL.createObjectURL(blob);
    });
    thumbs.set(key, p);
    p.catch(() => thumbs.delete(key));
  }
  return p;
}
const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting) { lazy.unobserve(e.target); e.target._load && e.target._load(); }
  }
}, { rootMargin: '500px' });

function sheet(src, index, { rot = 0, stack = false } = {}) {
  const img = h('img', { class: 'sheet-img', alt: '', draggable: 'false' });
  img._vis = rot;
  if (rot) img.style.transform = `rotate(${rot}deg)`;
  const box = h('div', { class: 'sheet' + (stack ? ' stack' : '') }, img);
  box._load = () => getThumb(src, index).then((url) => { img.src = url; box.classList.add('loaded'); }).catch((e) => console.warn(e));
  lazy.observe(box);
  return box;
}
function turnSheet(tile, delta) {
  const img = tile.querySelector('.sheet-img');
  if (!img) return;
  img._vis = (img._vis || 0) + delta;
  img.style.transform = img._vis ? `rotate(${img._vis}deg)` : '';
}

/* ---------- Building PDFs ---------- */
const PAGE = { letter: [612, 792], a4: [595.28, 841.89], legal: [612, 1008] };
const MARGIN = { none: 0, small: 18, large: 40 };

async function embedImage(out, src) {
  const bytes = new Uint8Array(await src.file.arrayBuffer());
  if (src.fmt === 'jpeg') {
    const o = jpegOrientation(bytes);
    if (o === 1 || o === 3 || o === 6 || o === 8) {
      try { return { img: await out.embedJpg(stripApp1(bytes)), o }; } catch (e) { console.warn(e); }
    }
  } else if (src.fmt === 'png') {
    try { return { img: await out.embedPng(bytes), o: 1 }; } catch (e) { console.warn(e); }
  }
  // Anything else (HEIC, WebP, mirrored photos, unusual PNGs): let the browser decode it.
  const el = await loadImage(src.url);
  const w = el.naturalWidth, hgt = el.naturalHeight;
  const k = Math.min(1, 8000 / Math.max(w, hgt), Math.sqrt(40e6 / (w * hgt)));
  const c = canvasFor(w * k, hgt * k);
  const ctx = c.getContext('2d');
  const lossless = src.fmt === 'png' || /\.(png|gif|webp|bmp)$/i.test(src.name);
  if (!lossless) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(el, 0, 0, c.width, c.height);
  const data = await blobBytes(await canvasToBlob(c, lossless ? 'image/png' : 'image/jpeg', 0.92));
  c.width = c.height = 0;
  return { img: lossless ? await out.embedPng(data) : await out.embedJpg(data), o: 1 };
}

async function addImagePage(out, src, rot, opts) {
  const { img, o } = await embedImage(out, src);
  const sideways = o === 6 || o === 8;
  const dw = sideways ? img.height : img.width;
  const dh = sideways ? img.width : img.height;
  const m = MARGIN[opts.margin] != null ? MARGIN[opts.margin] : 18;
  let pw, ph, bw, bh;
  if (opts.size === 'fit') {
    const k = Math.min(1, 842 / Math.max(dw, dh));
    bw = dw * k; bh = dh * k;
    pw = bw + 2 * m; ph = bh + 2 * m;
  } else {
    [pw, ph] = PAGE[opts.size] || PAGE.letter;
    let landscape = opts.orient === 'auto' ? dw > dh : opts.orient === 'landscape';
    if (opts.orient !== 'auto' && norm(rot) % 180) landscape = !landscape;
    if (landscape) [pw, ph] = [ph, pw];
    const k = Math.min((pw - 2 * m) / dw, (ph - 2 * m) / dh);
    bw = dw * k; bh = dh * k;
  }
  const page = out.addPage([pw, ph]);
  const bx = (pw - bw) / 2, by = (ph - bh) / 2;
  const sc = bw / dw;
  const W = img.width * sc, H = img.height * sc;
  let d;
  if (o === 3) d = { x: bx + W, y: by + H, width: W, height: H, rotate: degrees(180) };
  else if (o === 6) d = { x: bx, y: by + W, width: W, height: H, rotate: degrees(-90) };
  else if (o === 8) d = { x: bx + H, y: by, width: W, height: H, rotate: degrees(90) };
  else d = { x: bx, y: by, width: W, height: H };
  page.drawImage(img, d);
  if (norm(rot)) page.setRotation(degrees(norm(rot)));
}

async function addRasterPage(out, src, index, rot, dpi, quality) {
  const { canvas, widthPt, heightPt } = await renderPdfPage(src, index, { dpi, extraRot: rot });
  const jpg = await out.embedJpg(await blobBytes(await canvasToBlob(canvas, 'image/jpeg', quality)));
  canvas.width = canvas.height = 0;
  const page = out.addPage([widthPt, heightPt]);
  page.drawImage(jpg, { x: 0, y: 0, width: widthPt, height: heightPt });
}

/* refs: [{ srcId, index, rot }] in output order. */
async function buildDoc(refs, imgOpts, progress) {
  const out = await PDFDocument.create();
  out.setProducer('PDF Toolkit (offline)');
  out.setCreator('PDF Toolkit');
  const wanted = new Map();
  for (const r of refs) {
    const s = sources.get(r.srcId);
    if (s.kind !== 'pdf') continue;
    if (!wanted.has(s)) wanted.set(s, []);
    wanted.get(s).push(r.index);
  }
  const copied = new Map();
  for (const [s, idx] of wanted) {
    const lib = await getLib(s);
    if (!lib) continue;
    const pages = await out.copyPages(lib, idx);
    const byIndex = new Map();
    idx.forEach((ix, k) => { if (!byIndex.has(ix)) byIndex.set(ix, []); byIndex.get(ix).push(pages[k]); });
    copied.set(s, byIndex);
  }
  let done = 0;
  for (const r of refs) {
    const s = sources.get(r.srcId);
    if (s.kind === 'pdf') {
      const byIndex = copied.get(s);
      if (byIndex) {
        const p = byIndex.get(r.index).shift();
        out.addPage(p);
        if (norm(r.rot)) p.setRotation(degrees(norm(p.getRotation().angle + r.rot)));
      } else {
        await addRasterPage(out, s, r.index, r.rot || 0, 200, 0.9);
      }
    } else {
      await addImagePage(out, s, r.rot || 0, imgOpts || S.imgOpts);
    }
    done++;
    if (progress) await progress.update(done, refs.length, `Adding page ${done} of ${refs.length}`);
  }
  return out;
}
async function saveDoc(doc, progress) {
  if (progress) await progress.update(null, null, 'Saving…');
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}

/* ---------- Compression ---------- */
const LEVELS = {
  light: { maxSide: 2400, q: 0.82, dpi: 200 },
  balanced: { maxSide: 1700, q: 0.72, dpi: 150 },
  strong: { maxSide: 1200, q: 0.58, dpi: 110 },
};
const nameIs = (obj, name) => obj instanceof PDFName && obj === N(name);
const UNWRAP = ['ASCII85Decode', 'ASCIIHexDecode', 'FlateDecode', 'LZWDecode', 'RunLengthDecode'];
/* For a JPEG image stream, returns the filters wrapped around the JPEG data ([] for plain JPEG), or null if it isn't one we can handle. */
function jpegWrappers(dict) {
  const f = dict.lookup(N('Filter'));
  if (nameIs(f, 'DCTDecode')) return [];
  if (!(f instanceof PDFArray) || !f.size()) return null;
  const names = Array.from({ length: f.size() }, (_, i) => f.lookup(i));
  if (!nameIs(names[names.length - 1], 'DCTDecode')) return null;
  const pre = names.slice(0, -1);
  return pre.every((x) => x instanceof PDFName && UNWRAP.some((u) => nameIs(x, u))) ? pre : null;
}
function jpegBytesOf(stream, pre, ctx) {
  if (!pre.length) return stream.getContents();
  const dict = ctx.obj({});
  dict.set(N('Filter'), ctx.obj(pre));
  const parms = stream.dict.lookup(N('DecodeParms'));
  if (parms instanceof PDFArray) dict.set(N('DecodeParms'), ctx.obj(Array.from({ length: pre.length }, (_, i) => parms.get(i))));
  return PDFLib.decodePDFRawStream(PDFRawStream.of(dict, stream.getContents())).decode();
}

/* Re-encodes the JPEG photos and scans inside a PDF at a smaller size. Text, links and forms stay as they are. */
async function shrinkImages(src, lvl, progress, label) {
  const doc = await loadFresh(src);
  if (!doc) return null;
  const ctx = doc.context;
  const all = ctx.enumerateIndirectObjects();
  const masks = new Set();
  for (const [, obj] of all) {
    if (!(obj instanceof PDFRawStream)) continue;
    for (const key of ['SMask', 'Mask']) {
      const v = obj.dict.get(N(key));
      if (v instanceof PDFRef) masks.add(v.toString());
    }
  }
  const candidates = all.filter(([ref, obj]) => {
    if (!(obj instanceof PDFRawStream) || masks.has(ref.toString())) return false;
    const d = obj.dict;
    if (!nameIs(d.lookup(N('Subtype')), 'Image')) return false;
    if (!jpegWrappers(d)) return false;
    if (d.get(N('Decode')) || d.lookup(N('Mask')) instanceof PDFArray) return false;
    if (d.lookup(N('ImageMask')) === PDFBool.True) return false;
    const cs = d.lookup(N('ColorSpace'));
    if (nameIs(cs, 'DeviceRGB') || nameIs(cs, 'DeviceGray')) return true;
    if (cs instanceof PDFArray && nameIs(cs.lookup(0), 'ICCBased')) {
      const icc = cs.lookup(1);
      const n = icc && icc.dict && icc.dict.lookup(N('N'));
      return n instanceof PDFNumber && (n.asNumber() === 3 || n.asNumber() === 1);
    }
    return false;
  });
  let replaced = 0;
  for (let k = 0; k < candidates.length; k++) {
    const [ref, stream] = candidates[k];
    if (progress) await progress.update(k + 1, candidates.length, `${label}: image ${k + 1} of ${candidates.length}`);
    const d = stream.dict;
    const w = d.lookup(N('Width')), hh = d.lookup(N('Height'));
    if (!(w instanceof PDFNumber) || !(hh instanceof PDFNumber)) continue;
    const iw = w.asNumber(), ih = hh.asNumber();
    const stored = stream.getContents().length;
    let jpeg;
    try { jpeg = stripApp1(jpegBytesOf(stream, jpegWrappers(d), ctx)); } catch (e) { console.warn(e); continue; }
    const url = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }));
    let el;
    try { el = await loadImage(url); } catch { URL.revokeObjectURL(url); continue; }
    URL.revokeObjectURL(url);
    if (el.naturalWidth !== iw || el.naturalHeight !== ih) continue;
    const scale = Math.min(1, lvl.maxSide / Math.max(iw, ih));
    const c = canvasFor(iw * scale, ih * scale);
    const c2 = c.getContext('2d', { alpha: false });
    c2.imageSmoothingQuality = 'high';
    c2.drawImage(el, 0, 0, c.width, c.height);
    const smaller = await blobBytes(await canvasToBlob(c, 'image/jpeg', lvl.q));
    const nw = c.width, nh = c.height;
    c.width = c.height = 0;
    if (smaller.length > stored * 0.92) continue;
    const nd = ctx.obj({});
    const skip = new Set(['Length', 'Filter', 'DecodeParms', 'ColorSpace', 'Width', 'Height', 'BitsPerComponent', 'Decode'].map(N));
    for (const [key, val] of d.entries()) if (!skip.has(key)) nd.set(key, val);
    nd.set(N('Type'), N('XObject'));
    nd.set(N('Subtype'), N('Image'));
    nd.set(N('Width'), PDFNumber.of(nw));
    nd.set(N('Height'), PDFNumber.of(nh));
    nd.set(N('ColorSpace'), N('DeviceRGB'));
    nd.set(N('BitsPerComponent'), PDFNumber.of(8));
    nd.set(N('Filter'), N('DCTDecode'));
    ctx.assign(ref, PDFRawStream.of(nd, smaller));
    replaced++;
  }
  if (progress) await progress.update(null, null, `${label}: saving…`);
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
  return { bytes, replaced };
}
async function flattenPdf(src, lvl, progress, label) {
  const out = await PDFDocument.create();
  out.setProducer('PDF Toolkit (offline)');
  for (let i = 0; i < src.pages; i++) {
    await addRasterPage(out, src, i, 0, lvl.dpi, lvl.q);
    if (progress) await progress.update(i + 1, src.pages, `${label}: page ${i + 1} of ${src.pages}`);
  }
  return out.save({ useObjectStreams: true, addDefaultPage: false });
}

/* ---------- Page numbers ---------- */
const NUM_FORMATS = {
  n: (n) => `${n}`,
  page: (n) => `Page ${n}`,
  of: (n, t) => `Page ${n} of ${t}`,
  slash: (n, t) => `${n} / ${t}`,
};
const numMargin = (vw, vh) => Math.max(18, Math.round(Math.min(vw, vh) * 0.045));
async function stampNumbers(doc, o) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const first = o.skipFirst && pages.length > 1 ? 1 : 0;
  const total = pages.length - first + o.start - 1;
  const fmt = NUM_FORMATS[o.fmt] || NUM_FORMATS.n;
  for (let i = first; i < pages.length; i++) {
    const page = pages[i];
    const text = fmt(o.start + i - first, total);
    const size = o.size;
    const tw = font.widthOfTextAtSize(text, size);
    const box = page.getCropBox();
    const r = norm(page.getRotation().angle);
    const W = box.width, H = box.height;
    const vw = r % 180 ? H : W, vh = r % 180 ? W : H;
    const m = numMargin(vw, vh);
    const vx = o.pos[1] === 'l' ? m : o.pos[1] === 'r' ? vw - m - tw : (vw - tw) / 2;
    const vy = o.pos[0] === 'b' ? m : vh - m - size * 0.72;
    let ux, uy;
    if (r === 0) { ux = vx; uy = vy; }
    else if (r === 90) { ux = W - vy; uy = vx; }
    else if (r === 180) { ux = W - vx; uy = H - vy; }
    else { ux = vy; uy = H - vx; }
    page.drawText(text, { x: box.x + ux, y: box.y + uy, size, font, color: rgb(0.13, 0.13, 0.13), rotate: degrees(r) });
  }
}

/* ---------- Page ranges ---------- */
function parseRanges(text, n) {
  const groups = [];
  const parts = String(text || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    let a, b;
    const m = part.match(/^(\d*)\s*(?:-|–|—|to)\s*(\d*)$/i);
    if (/^\d+$/.test(part)) a = b = Number(part);
    else if (m && (m[1] || m[2])) { a = m[1] ? Number(m[1]) : 1; b = m[2] ? Number(m[2]) : n; }
    else return { groups, error: `“${part}” isn't a page number or range.` };
    if (a < 1 || b < 1 || a > n || b > n) return { groups, error: `This PDF only has ${plural(n, 'page')}.` };
    const g = [];
    if (a <= b) for (let i = a; i <= b; i++) g.push(i - 1);
    else for (let i = a; i >= b; i--) g.push(i - 1);
    groups.push(g);
  }
  return { groups, error: null };
}
function rangeText(sorted) {
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    out.push(j > i ? `${sorted[i] + 1}-${sorted[j] + 1}` : `${sorted[i] + 1}`);
    i = j;
  }
  return out.join(', ');
}
const unique = (arr) => [...new Set(arr)];

/* ---------- Output ---------- */
async function makeZip(files) {
  const chunks = [];
  let failure = null;
  const zip = new fflate.Zip((err, chunk) => { if (err) failure = err; else chunks.push(chunk); });
  const used = new Set();
  for (const f of files) {
    let name = f.name, k = 2;
    while (used.has(name.toLowerCase())) name = f.name.replace(/(\.[^.]+)?$/, (ext) => ` (${k++})${ext || ''}`);
    used.add(name.toLowerCase());
    const data = f.data instanceof Blob ? await blobBytes(f.data) : f.data;
    const entry = new fflate.ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  }
  zip.end();
  if (failure) throw failure;
  return new Blob(chunks, { type: 'application/zip' });
}
function download(data, name, quiet) {
  // A neutral type makes every browser save the file instead of opening it over the toolkit.
  const blob = new Blob([data], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  if (!quiet) {
    toast(`Saved “${name}” to Downloads (${fmtSize(blob.size)}).`, 'ok', 9000, { label: 'Save again', run: () => download(data, name, true) });
  }
}

/* ---------- UI: toasts, busy, password ---------- */
function toast(message, type = 'info', ms = 5200, action) {
  const icon = { ok: 'check', error: 'alert', warn: 'alert', info: 'info' }[type] || 'info';
  const el = h('div', { class: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' },
    ico(icon, 't-ico'),
    h('div', { class: 't-body' }, message),
    action && h('button', { class: 't-act', type: 'button', onclick: () => action.run() }, action.label));
  const box = $('#toasts');
  for (const old of [...box.children]) if (old.querySelector('.t-body').textContent === message) old.remove();
  while (box.children.length >= 2) box.firstElementChild.remove();
  box.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 260); }, ms);
}

let busyDepth = 0;
function busy(text) {
  const el = $('#busy'), label = $('#busy-label'), fill = $('#busy-fill');
  busyDepth++;
  label.textContent = text;
  fill.style.width = '0%';
  el.classList.add('indeterminate');
  el.hidden = false;
  let lastPaint = 0;
  return {
    async update(i, n, t) {
      if (t) label.textContent = t;
      if (n) { el.classList.remove('indeterminate'); fill.style.width = `${Math.round((i / n) * 100)}%`; }
      else if (i === null) el.classList.add('indeterminate');
      const now = performance.now();
      if (now - lastPaint > 60) { lastPaint = now; await nextFrame(); }
    },
    done() { busyDepth = Math.max(0, busyDepth - 1); if (!busyDepth) el.hidden = true; },
  };
}
let jobRunning = false;
async function runJob(label, fn) {
  if (jobRunning) return;
  jobRunning = true;
  const b = busy(`${label}…`);
  try {
    await nextFrame();
    await fn(b);
  } catch (e) {
    console.error(e);
    toast(`${label} didn't finish: ${e && e.message ? e.message : e}`, 'error', 9000);
  } finally {
    b.done();
    jobRunning = false;
    render();
  }
}

function askPassword(name, wrong) {
  return new Promise((resolve) => {
    const modal = $('#pw-modal'), input = $('#pw-input'), form = $('#pw-form');
    $('#pw-title').textContent = `“${name}” is password protected`;
    $('#pw-msg').textContent = wrong ? "That password didn't work. Try again." : 'Type its password to open it. The password never leaves this Mac.';
    input.value = '';
    modal.hidden = false;
    setTimeout(() => input.focus(), 30);
    const finish = (value) => {
      modal.hidden = true;
      form.onsubmit = null;
      $('#pw-cancel').onclick = null;
      modal._cancel = null;
      resolve(value);
    };
    form.onsubmit = (e) => { e.preventDefault(); finish(input.value); };
    $('#pw-cancel').onclick = () => finish(null);
    modal._cancel = () => finish(null);
  });
}

/* ---------- Tools and state ---------- */
const TOOLS = [
  { id: 'merge', icon: 'merge', name: 'Merge PDF', title: 'Merge PDF', desc: 'Combine PDFs and images into one PDF. Drag files to change the order.', accept: ['pdf', 'image'], multi: true, dz: 'Add two or more files. Photos become pages too.' },
  { id: 'images', icon: 'images', name: 'Images to PDF', title: 'Images to PDF', desc: 'Turn photos, scans and screenshots into one PDF.', accept: ['image'], multi: true, dz: 'JPG, PNG, HEIC, WebP and more. You can also paste a screenshot.' },
  { id: 'organize', icon: 'organize', name: 'Organize pages', title: 'Organize pages', desc: 'Reorder, rotate or delete pages. Add more PDFs to mix their pages together.', accept: ['pdf'], multi: true, dz: 'Every page shows up here so you can rearrange it.' },
  { id: 'split', icon: 'split', name: 'Split & extract', title: 'Split & extract', desc: 'Pull out the pages you need, or break a PDF into smaller files.', accept: ['pdf'], multi: false, dz: 'Choose one PDF to split.' },
  { id: 'compress', icon: 'compress', name: 'Compress', title: 'Compress PDF', desc: 'Make PDFs smaller for email and online forms.', accept: ['pdf'], multi: true, dz: 'Scanned documents usually shrink the most.' },
  { id: 'toimg', icon: 'toimg', name: 'PDF to images', title: 'PDF to images', desc: 'Save pages as JPG or PNG pictures.', accept: ['pdf'], multi: true, dz: 'Each page becomes its own picture.' },
  { id: 'numbers', icon: 'numbers', name: 'Page numbers', title: 'Page numbers', desc: 'Stamp page numbers on every page.', accept: ['pdf'], multi: false, dz: 'Choose one PDF to number.' },
  { id: 'convert', icon: 'convert', name: 'Convert to PDF', title: 'Convert other files to PDF', desc: 'Word, Excel, web pages and more. Your Mac converts these itself, no website needed.', accept: [], multi: false, sep: true },
];
const TOOL = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

const S = {
  tool: 'merge',
  imgOpts: { size: 'letter', orient: 'auto', margin: 'small' },
  merge: { items: [] },
  images: { items: [] },
  organize: { pages: [], history: [] },
  split: { srcId: null, mode: 'extract', text: '', every: 2 },
  compress: { items: [], level: 'balanced', flatten: false, results: {} },
  toimg: { items: [], fmt: 'jpg', dpi: 150, text: '' },
  numbers: { srcId: null, pos: 'bc', fmt: 'n', start: 1, size: 11, skipFirst: false },
};

const PREF_KEY = 'pdf-toolkit/v1';
function loadPrefs() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(PREF_KEY) || 'null'); } catch { p = null; }
  if (!p || typeof p !== 'object') return;
  const pick = (v, allowed, d) => (allowed.includes(v) ? v : d);
  if (TOOL[p.tool]) S.tool = p.tool;
  const io = p.imgOpts || {};
  S.imgOpts.size = pick(io.size, ['letter', 'a4', 'legal', 'fit'], 'letter');
  S.imgOpts.orient = pick(io.orient, ['auto', 'portrait', 'landscape'], 'auto');
  S.imgOpts.margin = pick(io.margin, ['none', 'small', 'large'], 'small');
  const c = p.compress || {};
  S.compress.level = pick(c.level, ['light', 'balanced', 'strong'], 'balanced');
  S.compress.flatten = c.flatten === true;
  const t = p.toimg || {};
  S.toimg.fmt = pick(t.fmt, ['jpg', 'png'], 'jpg');
  S.toimg.dpi = pick(t.dpi, [96, 150, 300], 150);
  const n = p.numbers || {};
  S.numbers.pos = pick(n.pos, ['tl', 'tc', 'tr', 'bl', 'bc', 'br'], 'bc');
  S.numbers.fmt = pick(n.fmt, Object.keys(NUM_FORMATS), 'n');
  S.numbers.size = pick(n.size, [9, 11, 14], 11);
  S.numbers.skipFirst = n.skipFirst === true;
}
function savePrefs() {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({
      tool: S.tool,
      imgOpts: S.imgOpts,
      compress: { level: S.compress.level, flatten: S.compress.flatten },
      toimg: { fmt: S.toimg.fmt, dpi: S.toimg.dpi },
      numbers: { pos: S.numbers.pos, fmt: S.numbers.fmt, size: S.numbers.size, skipFirst: S.numbers.skipFirst },
    }));
  } catch { /* storage unavailable: settings just won't be remembered */ }
}

/* ---------- Adding files ---------- */
const fileInput = () => $('#file-input');
function configureInput() {
  const t = TOOL[S.tool];
  const input = fileInput();
  input.accept = [t.accept.includes('pdf') && 'application/pdf,.pdf', t.accept.includes('image') && 'image/*,.heic,.heif'].filter(Boolean).join(',');
  input.multiple = !!t.multi;
}
function openPicker() {
  if (!TOOL[S.tool].accept.length) { toast('Pick a tool on the left first, like Merge PDF.'); return; }
  configureInput();
  const input = fileInput();
  input.value = '';
  input.click();
}

let addChain = Promise.resolve();
function addFiles(files) {
  addChain = addChain.then(() => addFilesNow(files)).catch((e) => { console.error(e); toast(e.message || String(e), 'error'); });
  return addChain;
}
async function addFilesNow(files) {
  const toolId = S.tool, tool = TOOL[toolId];
  if (!tool.accept.length) { toast('Pick a tool on the left first, like Merge PDF.'); return; }
  const accepted = [], skipped = [];
  for (const f of files) {
    const kind = await classify(f);
    (kind && tool.accept.includes(kind) ? accepted : skipped).push({ f, kind });
  }
  if (skipped.length) {
    const names = skipped.slice(0, 2).map((x) => `“${x.f.name}”`).join(', ') + (skipped.length > 2 ? ` and ${skipped.length - 2} more` : '');
    if (skipped.some((x) => OFFICE_EXT.test(x.f.name))) toast(`${names}: open it and choose File › Print › Save as PDF. See Convert to PDF.`, 'warn', 9000);
    else if (skipped.some((x) => x.kind === 'pdf')) toast(`${names} ${skipped.length > 1 ? 'are PDFs' : 'is a PDF'}. ${tool.title} only takes images. Try Merge PDF to mix PDFs and photos.`, 'warn', 9000);
    else toast(`${tool.title} can't use ${names}.`, 'warn');
  }
  if (!accepted.length) return;
  let list = accepted;
  if (!tool.multi && accepted.length > 1) {
    list = accepted.slice(0, 1);
    toast(`${tool.title} works on one PDF at a time, so it's using “${list[0].f.name}”.`);
  }
  const big = list.length > 2 || list.some((x) => x.f.size > 8e6);
  const b = big ? busy(`Opening ${plural(list.length, 'file')}…`) : null;
  try {
    let i = 0;
    for (const { f, kind } of list) {
      if (b) await b.update(++i, list.length, `Opening “${f.name}”`);
      const src = await createSource(f, kind);
      if (src) attach(toolId, src);
    }
  } finally {
    if (b) b.done();
  }
  render();
}
function attach(toolId, src) {
  const st = S[toolId];
  if (toolId === 'organize') {
    pushHistory();
    if (!st.pages.length) st.baseSrc = src.id;
    for (let i = 0; i < src.pages; i++) st.pages.push({ key: 'k' + (++seq), srcId: src.id, index: i, rot: 0 });
  } else if (toolId === 'split') {
    st.srcId = src.id;
    st.text = '';
  } else if (toolId === 'numbers') {
    st.srcId = src.id;
  } else {
    st.items.push({ key: 'k' + (++seq), srcId: src.id, rot: 0 });
    if (toolId === 'compress') st.results = {};
  }
}

/* ---------- View helpers ---------- */
function seg(options, value, onChange, label) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label || null },
    options.map(([v, text]) => h('button', {
      type: 'button',
      class: v === value ? 'on' : null,
      'aria-pressed': String(v === value),
      onclick: () => { if (v !== value) onChange(v); },
    }, text)));
}
const field = (label, control) => h('div', { class: 'field' }, h('span', { class: 'flabel' }, label), control);
const summary = (text) => h('span', { class: 'summary' }, text);
const hint = (text) => h('span', { class: 'hint' }, text);
function primary(label, run, disabled, title) {
  return h('button', { type: 'button', class: 'btn primary', id: 'primary', disabled: !!disabled, title: title || null, onclick: run }, label);
}
function bar(left, right) {
  return h('div', { class: 'bar-inner' }, h('div', { class: 'bar-opts' }, left), h('div', { class: 'bar-end' }, right));
}
function button(label, icon, onClick, cls = 'btn') {
  return h('button', { type: 'button', class: cls, onclick: onClick }, icon && ico(icon, 'bi'), label);
}
function tileBtn(icon, label, onClick, extra = '') {
  return h('button', {
    type: 'button',
    class: `tile-btn ${extra}`.trim(),
    'aria-label': label,
    title: label,
    html: ICON[icon],
    onclick: (e) => { e.stopPropagation(); onClick(e); },
  });
}
function iconBtn(icon, label, onClick) {
  return h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, html: ICON[icon], onclick: onClick });
}
function check(label, checked, onChange, note) {
  const input = h('input', { type: 'checkbox', checked: !!checked });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'check' }, input, h('span', null, label, note ? h('small', null, ` ${note}`) : null));
}
function describe(src) {
  return src.kind === 'pdf' ? `${plural(src.pages, 'page')}, ${fmtSize(src.size)}` : `${src.w} × ${src.h}, ${fmtSize(src.size)}`;
}
function lockBadge(src) {
  if (!willFlatten(src)) return null;
  const title = src.encrypted
    ? "This PDF is locked against editing, so its pages will be saved as images and the text won't be selectable. To keep the text, open it in Preview and use File › Print › Save as PDF first."
    : 'This PDF has structural problems, so its pages will be saved as images.';
  return h('span', { class: 'badge', title }, ico(src.encrypted ? 'lock' : 'alert', 'b-ico'), src.encrypted ? 'Locked' : 'Damaged');
}
function dropZone(tool) {
  const kinds = tool.accept;
  const what = kinds.includes('pdf') && kinds.includes('image') ? 'PDFs or images' : kinds.includes('image') ? 'images' : tool.multi ? 'PDFs' : 'a PDF';
  return h('div', { class: 'dropzone', onclick: (e) => { if (!e.target.closest('button')) openPicker(); } },
    h('div', { class: 'dz-art', html: DZ_ART }),
    h('h2', null, `Drop ${what} here`),
    h('p', null, tool.dz),
    h('button', { type: 'button', class: 'btn primary', onclick: openPicker }, tool.multi ? 'Choose files…' : 'Choose a file…'),
    h('p', { class: 'dz-kbd' }, 'or press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O')));
}
function fileTile(item, src, actions, opts = {}) {
  return h('div', { class: 'tile' + (opts.static ? ' static' : ''), 'data-key': item.key, tabindex: '0' },
    h('div', { class: 'slot' }, sheet(src, 0, { rot: item.rot, stack: src.kind === 'pdf' && src.pages > 1 }), lockBadge(src), h('div', { class: 'tile-actions' }, actions)),
    h('div', { class: 'tile-label', title: src.name }, src.name),
    h('div', { class: 'tile-sub' }, describe(src)));
}
function makeSortable(el, list, onChange) {
  let before = null;
  Sortable.create(el, {
    animation: 170,
    forceFallback: true,
    fallbackOnBody: true,
    fallbackTolerance: 4,
    draggable: '.tile',
    filter: '.tile-btn',
    preventOnFilter: false,
    ghostClass: 'drag-ghost',
    onStart: () => { before = list.map((x) => x.key).join(); },
    onEnd: () => {
      const keys = unique([...el.querySelectorAll(':scope > .tile[data-key]')].map((t) => t.dataset.key));
      if (keys.join() === before) return;
      const byKey = new Map(list.map((x) => [x.key, x]));
      const next = keys.map((k) => byKey.get(k)).filter(Boolean);
      if (onChange) onChange();
      list.splice(0, list.length, ...next);
      render();
    },
  });
}
function removeItem(st, key) {
  st.items = st.items.filter((x) => x.key !== key);
  if (st.results) delete st.results[key];
  render();
}
const sortByName = (st) => {
  st.items.sort((a, b) => sources.get(a.srcId).name.localeCompare(sources.get(b.srcId).name, undefined, { numeric: true, sensitivity: 'base' }));
  render();
};
const addMoreBtn = (label = 'Add files') => button(label, 'plus', openPicker);
const clearBtn = (fn) => button('Clear', null, () => { fn(); render(); }, 'btn quiet');

const PAGE_SIZE_OPTS = [['letter', 'Letter'], ['a4', 'A4'], ['legal', 'Legal'], ['fit', 'Fit image']];
const setImgOpt = (key) => (v) => { S.imgOpts[key] = v; savePrefs(); render(); };

/* ---------- Views ---------- */
const VIEWS = {};

VIEWS.merge = () => {
  const st = S.merge;
  if (!st.items.length) return { content: dropZone(TOOL.merge) };
  const grid = h('div', { class: 'grid' }, st.items.map((it) => {
    const src = sources.get(it.srcId);
    let tile = null;
    tile = fileTile(it, src, [
      tileBtn('rotr', 'Rotate', () => { it.rot = norm(it.rot + 90); turnSheet(tile, 90); }),
      tileBtn('x', 'Remove', () => removeItem(st, it.key), 'danger'),
    ]);
    return tile;
  }));
  makeSortable(grid, st.items);
  const hasImages = st.items.some((it) => sources.get(it.srcId).kind === 'image');
  const pages = st.items.reduce((n, it) => n + sources.get(it.srcId).pages, 0);
  const left = [hasImages ? field('Photo pages', seg(PAGE_SIZE_OPTS, S.imgOpts.size, setImgOpt('size'), 'Photo page size')) : null,
    hint(st.items.length > 1 ? 'Point at a file to rotate or remove it.' : 'Add at least one more file.')];
  return {
    actions: [addMoreBtn(), button('Sort by name', 'sort', () => sortByName(st), 'btn quiet'), clearBtn(() => { st.items = []; })],
    content: grid,
    bar: bar(left, [summary(`${plural(st.items.length, 'file')}, ${plural(pages, 'page')}`), primary('Merge PDF', doMerge, st.items.length < 2, st.items.length < 2 ? 'Add at least 2 files' : null)]),
  };
};
async function doMerge() {
  const st = S.merge;
  const refs = [];
  for (const it of st.items) {
    const s = sources.get(it.srcId);
    for (let i = 0; i < s.pages; i++) refs.push({ srcId: s.id, index: i, rot: it.rot });
  }
  const first = sources.get(st.items[0].srcId);
  await runJob('Merging', async (b) => {
    const doc = await buildDoc(refs, S.imgOpts, b);
    download(await saveDoc(doc, b), `${baseName(first.name)} (merged).pdf`);
  });
}

VIEWS.images = () => {
  const st = S.images;
  if (!st.items.length) return { content: dropZone(TOOL.images) };
  const grid = h('div', { class: 'grid' }, st.items.map((it) => {
    const src = sources.get(it.srcId);
    let tile = null;
    tile = fileTile(it, src, [
      tileBtn('rotl', 'Rotate left', () => { it.rot = norm(it.rot - 90); turnSheet(tile, -90); }),
      tileBtn('rotr', 'Rotate right', () => { it.rot = norm(it.rot + 90); turnSheet(tile, 90); }),
      tileBtn('x', 'Remove', () => removeItem(st, it.key), 'danger'),
    ]);
    return tile;
  }));
  makeSortable(grid, st.items);
  const o = S.imgOpts;
  const left = [
    field('Page size', seg(PAGE_SIZE_OPTS, o.size, setImgOpt('size'), 'Page size')),
    o.size === 'fit' ? null : field('Orientation', seg([['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], o.orient, setImgOpt('orient'), 'Orientation')),
    field('Margin', seg([['none', 'None'], ['small', 'Small'], ['large', 'Large']], o.margin, setImgOpt('margin'), 'Margin')),
  ];
  return {
    actions: [addMoreBtn('Add images'), button('Sort by name', 'sort', () => sortByName(st), 'btn quiet'), clearBtn(() => { st.items = []; })],
    content: grid,
    bar: bar(left, [summary(plural(st.items.length, 'image')), primary('Create PDF', doImages)]),
  };
};
async function doImages() {
  const st = S.images;
  const first = sources.get(st.items[0].srcId);
  const refs = st.items.map((it) => ({ srcId: it.srcId, index: 0, rot: it.rot }));
  await runJob('Creating PDF', async (b) => {
    const doc = await buildDoc(refs, S.imgOpts, b);
    const name = st.items.length === 1 ? `${baseName(first.name)}.pdf` : `${baseName(first.name)} (${st.items.length} images).pdf`;
    download(await saveDoc(doc, b), name);
  });
}

let undoButton = null;
function pushHistory() {
  const st = S.organize;
  st.history.push(st.pages.map((p) => ({ ...p })));
  if (st.history.length > 80) st.history.shift();
  st.dirty = true;
  if (undoButton) undoButton.disabled = false;
}
function undo() {
  const st = S.organize;
  if (!st.history.length) return;
  st.pages = st.history.pop();
  render();
}
VIEWS.organize = () => {
  const st = S.organize;
  undoButton = null;
  if (!st.pages.length) return { content: dropZone(TOOL.organize) };
  const multi = new Set(st.pages.map((p) => p.srcId)).size > 1;
  const grid = h('div', { class: 'grid pages' }, st.pages.map((p, i) => {
    const src = sources.get(p.srcId);
    let tile = null;
    tile = h('div', { class: 'tile', 'data-key': p.key, tabindex: '0' },
      h('div', { class: 'slot' }, sheet(src, p.index, { rot: p.rot }), lockBadge(src), h('div', { class: 'tile-actions' },
        tileBtn('rotl', 'Rotate left', () => { pushHistory(); p.rot = norm(p.rot - 90); turnSheet(tile, -90); }),
        tileBtn('rotr', 'Rotate right', () => { pushHistory(); p.rot = norm(p.rot + 90); turnSheet(tile, 90); }),
        tileBtn('trash', 'Delete page', () => { pushHistory(); st.pages = st.pages.filter((x) => x !== p); render(); }, 'danger'))),
      h('div', { class: 'tile-label' }, `${i + 1}`),
      multi ? h('div', { class: 'tile-sub', title: src.name }, `${src.name}, p. ${p.index + 1}`) : null);
    return tile;
  }));
  makeSortable(grid, st.pages, pushHistory);
  undoButton = button('Undo', 'undo', undo);
  undoButton.disabled = !st.history.length;
  undoButton.title = 'Undo (⌘Z)';
  const first = sources.get(st.baseSrc) || sources.get(st.pages[0].srcId);
  return {
    actions: [addMoreBtn('Add PDF'), button('Rotate all', 'rotr', () => { pushHistory(); st.pages.forEach((p) => { p.rot = norm(p.rot + 90); }); render(); }), undoButton, clearBtn(() => { st.pages = []; st.history = []; st.dirty = false; })],
    content: grid,
    bar: bar([hint('Drag pages to reorder. Point at a page to rotate or delete it.')],
      [summary(plural(st.pages.length, 'page')), primary('Save PDF', () => doOrganize(first))]),
  };
};
async function doOrganize(first) {
  const refs = S.organize.pages.map((p) => ({ srcId: p.srcId, index: p.index, rot: p.rot }));
  await runJob('Saving', async (b) => {
    const doc = await buildDoc(refs, null, b);
    download(await saveDoc(doc, b), `${baseName(first.name)} (edited).pdf`);
    S.organize.dirty = false;
  });
}

const SPLIT_MODES = [['extract', 'Pick pages'], ['each', 'Every page'], ['ranges', 'By ranges'], ['every', 'Every N pages']];
function splitPlan(st, n) {
  if (st.mode === 'each') return { files: Array.from({ length: n }, (_, i) => [i]) };
  if (st.mode === 'every') {
    const k = Math.max(1, Math.floor(Number(st.every) || 1));
    const files = [];
    for (let i = 0; i < n; i += k) files.push(Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j));
    return { files };
  }
  const { groups, error } = parseRanges(st.text, n);
  if (error) return { files: [], error };
  if (st.mode === 'extract') return { files: groups.length ? [unique(groups.flat())] : [] };
  return { files: groups };
}
VIEWS.split = () => {
  const st = S.split;
  const src = st.srcId && sources.get(st.srcId);
  if (!src) return { content: dropZone(TOOL.split) };
  const n = src.pages;
  const tiles = [];
  const grid = h('div', { class: 'grid pages' });
  for (let i = 0; i < n; i++) {
    const tile = h('div', { class: 'tile static', tabindex: '0', 'data-page': i + 1, onclick: () => togglePage(i), onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); togglePage(i); } } },
      h('div', { class: 'slot' }, sheet(src, i), h('span', { class: 'check-dot', html: ICON.check }), h('span', { class: 'chip', hidden: true })),
      h('div', { class: 'tile-label' }, `${i + 1}`));
    tiles.push(tile);
    grid.append(tile);
  }
  const textInput = h('input', { type: 'text', class: 'text', value: st.text, spellcheck: 'false', autocomplete: 'off', placeholder: st.mode === 'ranges' ? 'e.g. 1-3, 4-8, 9' : 'e.g. 1-3, 5', 'aria-label': 'Pages' });
  textInput.addEventListener('input', () => { st.text = textInput.value; update(); });
  const everyInput = h('input', { type: 'number', class: 'num', min: '1', max: String(n), value: String(st.every), 'aria-label': 'Pages per file' });
  everyInput.addEventListener('input', () => { st.every = everyInput.value; update(); });
  const err = h('span', { class: 'field-error' });
  const sum = summary('');
  const go = primary(st.mode === 'extract' ? 'Extract pages' : 'Split PDF', () => doSplit(src));
  function togglePage(i) {
    if (st.mode !== 'extract') {
      st.mode = 'extract';
      st.text = String(i + 1);
      render();
      return;
    }
    const { groups } = parseRanges(st.text, n);
    const set = new Set(groups.flat());
    if (set.has(i)) set.delete(i); else set.add(i);
    st.text = rangeText([...set].sort((a, b) => a - b));
    textInput.value = st.text;
    update();
  }
  function update() {
    const plan = splitPlan(st, n);
    const fileOf = new Map();
    plan.files.forEach((f, k) => f.forEach((i) => { if (!fileOf.has(i)) fileOf.set(i, k); }));
    const picking = st.mode === 'extract' || st.mode === 'ranges';
    tiles.forEach((t, i) => {
      const inPlan = fileOf.has(i);
      t.classList.toggle('selected', st.mode === 'extract' && inPlan);
      t.classList.toggle('dim', picking && plan.files.length > 0 && !inPlan);
      const chip = t.querySelector('.chip');
      const showChip = (st.mode === 'ranges' || st.mode === 'every') && inPlan && plan.files.length > 1;
      chip.hidden = !showChip;
      chip.textContent = showChip ? `File ${fileOf.get(i) + 1}` : '';
    });
    err.textContent = plan.error || '';
    const count = plan.files.length;
    if (plan.error) sum.textContent = '';
    else if (!count) sum.textContent = st.mode === 'extract' ? 'Click pages to pick them' : 'Type the page ranges';
    else if (st.mode === 'extract') sum.textContent = `1 PDF with ${plural(plan.files[0].length, 'page')}`;
    else sum.textContent = count === 1 ? `1 PDF with ${plural(plan.files[0].length, 'page')}` : `${count} PDFs in a ZIP file`;
    go.disabled = !!plan.error || !count;
  }
  const left = [seg(SPLIT_MODES, st.mode, (v) => { st.mode = v; render(); }, 'Split mode')];
  if (st.mode === 'extract') {
    left.push(field('Pages', textInput));
    left.push(button('All', null, () => { st.text = n > 1 ? `1-${n}` : '1'; render(); }, 'btn quiet small'));
    left.push(button('None', null, () => { st.text = ''; render(); }, 'btn quiet small'));
  } else if (st.mode === 'ranges') {
    left.push(field('Ranges', textInput));
  } else if (st.mode === 'every') {
    left.push(field('Pages per file', everyInput));
  }
  left.push(err);
  update();
  return {
    actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; st.text = ''; })],
    content: h('div', null, h('p', { class: 'hint', style: 'margin:0 0 14px' }, `“${src.name}”, ${describe(src)}`), grid),
    bar: bar(left, [sum, go]),
  };
};
async function doSplit(src) {
  const st = S.split;
  const plan = splitPlan(st, src.pages);
  if (plan.error || !plan.files.length) return;
  const base = baseName(src.name);
  const digits = Math.max(2, String(src.pages).length);
  const refsFor = (idx) => idx.map((i) => ({ srcId: src.id, index: i, rot: 0 }));
  if (st.mode === 'extract') {
    const idx = plan.files[0];
    const sorted = [...idx].sort((a, b) => a - b);
    const label = sorted.join() === idx.join() ? rangeText(sorted) : '';
    const name = label && label.length <= 36 ? `${base} (${idx.length === 1 ? 'page' : 'pages'} ${label}).pdf` : `${base} (selected pages).pdf`;
    await runJob('Extracting pages', async (b) => {
      const doc = await buildDoc(refsFor(idx), null, b);
      download(await saveDoc(doc, b), name);
    });
    return;
  }
  await runJob('Splitting', async (b) => {
    const files = [];
    for (let k = 0; k < plan.files.length; k++) {
      const idx = plan.files[k];
      const doc = await buildDoc(refsFor(idx), null);
      let name;
      if (st.mode === 'each') name = `${base} (page ${pad(idx[0] + 1, digits)}).pdf`;
      else if (st.mode === 'every') name = `${base} (part ${pad(k + 1, String(plan.files.length).length)}).pdf`;
      else name = idx.length === 1 ? `${base} (page ${idx[0] + 1}).pdf` : `${base} (pages ${idx[0] + 1}-${idx[idx.length - 1] + 1}).pdf`;
      files.push({ name, data: await doc.save({ useObjectStreams: true, addDefaultPage: false }) });
      await b.update(k + 1, plan.files.length, `Creating file ${k + 1} of ${plan.files.length}`);
    }
    if (files.length === 1) download(files[0].data, files[0].name);
    else { await b.update(null, null, 'Packing the ZIP file…'); download(await makeZip(files), `${base} (split).zip`); }
  });
}

VIEWS.compress = () => {
  const st = S.compress;
  if (!st.items.length) return { content: dropZone(TOOL.compress) };
  const rows = h('div', { class: 'rows' }, st.items.map((it) => {
    const src = sources.get(it.srcId);
    const r = st.results[it.key];
    let result = null;
    if (r) {
      result = r.better
        ? [h('span', { class: 'size' }, fmtSize(r.size)), h('span', { class: 'saved' }, `−${Math.round((1 - r.size / src.size) * 100)}%`)]
        : h('span', { class: 'none' }, 'Already small');
    }
    return h('div', { class: 'row' },
      h('div', { class: 'slot' }, sheet(src, 0)),
      h('div', null,
        h('div', { class: 'row-name', title: src.name }, src.name),
        h('div', { class: 'row-meta' }, describe(src), willFlatten(src) && !st.flatten ? h('span', { class: 'warn' }, ', locked, so pages will be flattened') : null, r && r.note ? h('span', null, `, ${r.note}`) : null)),
      h('div', { class: 'result' }, result),
      h('div', { class: 'row-actions' },
        r && r.better ? button('Save', 'download', () => download(r.bytes, r.name), 'btn small') : null,
        iconBtn('x', 'Remove', () => removeItem(st, it.key))));
  }));
  const left = [
    field('Strength', seg([['light', 'Light'], ['balanced', 'Balanced'], ['strong', 'Strong']], st.level, (v) => { st.level = v; st.results = {}; savePrefs(); render(); }, 'Compression strength')),
    check('Flatten pages', st.flatten, (v) => { st.flatten = v; st.results = {}; savePrefs(); render(); }, st.flatten ? '(smallest file; text can no longer be selected)' : '(smallest file, but text becomes an image)'),
  ];
  const label = st.items.length > 1 ? 'Compress PDFs' : 'Compress PDF';
  return {
    actions: [addMoreBtn(), clearBtn(() => { st.items = []; st.results = {}; })],
    content: rows,
    bar: bar(left, [summary(`${plural(st.items.length, 'file')}, ${fmtSize(st.items.reduce((t, it) => t + sources.get(it.srcId).size, 0))}`), primary(label, doCompress)]),
  };
};
async function doCompress() {
  const st = S.compress;
  const lvl = LEVELS[st.level];
  st.results = {};
  await runJob('Compressing', async (b) => {
    const good = [];
    let k = 0;
    for (const it of st.items) {
      const src = sources.get(it.srcId);
      const label = st.items.length > 1 ? `File ${++k} of ${st.items.length}` : 'Compressing';
      let bytes = null, note = '';
      if (!st.flatten) {
        const r = await shrinkImages(src, lvl, b, label);
        if (r) { bytes = r.bytes; if (!r.replaced) note = 'no photos to shrink'; }
      }
      if (!bytes) {
        bytes = await flattenPdf(src, lvl, b, label);
        if (!st.flatten) note = 'flattened because it is locked';
      }
      const saved = src.size - bytes.length;
      const better = saved >= src.size * 0.1 && saved >= 10240; // a few hundred bytes isn't worth a new file
      const res = { bytes: better ? bytes : null, size: bytes.length, better, note: better ? note : '', name: `${baseName(src.name)} (compressed).pdf` };
      st.results[it.key] = res;
      if (better) good.push(res);
    }
    if (!good.length) {
      toast(st.flatten ? 'These files are already about as small as they get.' : 'No savings this time. Try Strong, or turn on Flatten pages.', 'warn', 9000);
    } else if (st.items.length === 1) {
      download(good[0].bytes, good[0].name);
    } else {
      await b.update(null, null, 'Packing the ZIP file…');
      download(await makeZip(good.map((r) => ({ name: r.name, data: r.bytes }))), 'Compressed PDFs.zip');
    }
  });
}

VIEWS.toimg = () => {
  const st = S.toimg;
  if (!st.items.length) return { content: dropZone(TOOL.toimg) };
  const grid = h('div', { class: 'grid' }, st.items.map((it) => {
    const src = sources.get(it.srcId);
    return fileTile(it, src, [tileBtn('x', 'Remove', () => removeItem(st, it.key), 'danger')]);
  }));
  makeSortable(grid, st.items);
  const pagesInput = h('input', { type: 'text', class: 'text', value: st.text, placeholder: 'All pages', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pages' });
  const err = h('span', { class: 'field-error' });
  const sum = summary('');
  const go = primary('Save images', doToImages);
  const update = () => {
    const plan = imagePlan();
    err.textContent = plan.error || '';
    sum.textContent = plan.error ? '' : plural(plan.total, 'image');
    go.disabled = !!plan.error || !plan.total;
  };
  pagesInput.addEventListener('input', () => { st.text = pagesInput.value; update(); });
  const left = [
    field('Format', seg([['jpg', 'JPG'], ['png', 'PNG']], st.fmt, (v) => { st.fmt = v; savePrefs(); render(); }, 'Image format')),
    field('Quality', seg([[96, 'Screen'], [150, 'Standard'], [300, 'High']], st.dpi, (v) => { st.dpi = v; savePrefs(); render(); }, 'Image quality')),
    field('Pages', pagesInput),
    err,
  ];
  update();
  return {
    actions: [addMoreBtn(), clearBtn(() => { st.items = []; })],
    content: grid,
    bar: bar(left, [sum, go]),
  };
};
function imagePlan() {
  const st = S.toimg;
  const jobs = [];
  let total = 0;
  for (const it of st.items) {
    const src = sources.get(it.srcId);
    let idx;
    if (st.text.trim()) {
      const { groups, error } = parseRanges(st.text, src.pages);
      if (error) return { error: st.items.length > 1 ? `${error.replace('This PDF', `“${src.name}”`)}` : error, total: 0 };
      idx = unique(groups.flat());
    } else idx = Array.from({ length: src.pages }, (_, i) => i);
    jobs.push({ src, idx });
    total += idx.length;
  }
  return { jobs, total };
}
async function doToImages() {
  const st = S.toimg;
  const plan = imagePlan();
  if (plan.error || !plan.total) return;
  const ext = st.fmt === 'png' ? 'png' : 'jpg';
  await runJob('Saving images', async (b) => {
    const files = [];
    let k = 0;
    for (const { src, idx } of plan.jobs) {
      const digits = Math.max(2, String(src.pages).length);
      for (const i of idx) {
        const { canvas } = await renderPdfPage(src, i, { dpi: st.dpi });
        const blob = await canvasToBlob(canvas, ext === 'png' ? 'image/png' : 'image/jpeg', 0.9);
        canvas.width = canvas.height = 0;
        files.push({ name: `${baseName(src.name)} (page ${pad(i + 1, digits)}).${ext}`, data: blob });
        k++;
        await b.update(k, plan.total, `Saving page ${k} of ${plan.total}`);
      }
    }
    if (files.length === 1) download(files[0].data, files[0].name);
    else {
      await b.update(null, null, 'Packing the ZIP file…');
      download(await makeZip(files), plan.jobs.length === 1 ? `${baseName(plan.jobs[0].src.name)} (images).zip` : 'PDF images.zip');
    }
  });
}

const POSITIONS = [['tl', 'Top left'], ['tc', 'Top center'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['bc', 'Bottom center'], ['br', 'Bottom right']];
function posPicker(value, onChange) {
  return h('div', { class: 'pos', role: 'group', 'aria-label': 'Position' }, POSITIONS.map(([v, label]) => {
    const style = `${v[0] === 't' ? 'top:3px' : 'bottom:3px'};${v[1] === 'l' ? 'left:3px' : v[1] === 'r' ? 'right:3px' : 'left:calc(50% - 7px)'}`;
    return h('button', { type: 'button', class: v === value ? 'on' : null, style, title: label, 'aria-label': label, 'aria-pressed': String(v === value), onclick: () => onChange(v) });
  }));
}
VIEWS.numbers = () => {
  const st = S.numbers;
  const src = st.srcId && sources.get(st.srcId);
  if (!src) return { content: dropZone(TOOL.numbers) };
  const set = (key, rerender = true) => (v) => { st[key] = v; savePrefs(); if (rerender) render(); };
  const previewIndex = st.skipFirst && src.pages > 1 ? 1 : 0;
  const img = h('img', { alt: `Preview of page ${previewIndex + 1}` });
  const label = h('span', { class: 'num-label' });
  const wrap = h('div', { class: 'num-sheet' }, img, label);
  const total = src.pages - (st.skipFirst && src.pages > 1 ? 1 : 0) + Number(st.start || 1) - 1;
  const sample = (NUM_FORMATS[st.fmt] || NUM_FORMATS.n)(Number(st.start) || 1, total);
  label.textContent = sample;
  let dims = null;
  const place = () => {
    if (!dims || !img.clientWidth) return;
    const k = img.clientWidth / dims.w;
    const m = numMargin(dims.w, dims.h);
    label.style.fontSize = `${st.size * k}px`;
    label.style.top = st.pos[0] === 't' ? `${m * k}px` : '';
    label.style.bottom = st.pos[0] === 'b' ? `${m * k - st.size * k * 0.2}px` : '';
    label.style.left = st.pos[1] === 'l' ? `${m * k}px` : st.pos[1] === 'c' ? '50%' : '';
    label.style.right = st.pos[1] === 'r' ? `${m * k}px` : '';
    label.style.transform = st.pos[1] === 'c' ? 'translateX(-50%)' : '';
  };
  pageSize(src, previewIndex).then((d) => { dims = d; place(); }).catch(() => {});
  getThumb(src, previewIndex, 1100).then((url) => { img.src = url; }).catch(() => {});
  img.addEventListener('load', place);
  new ResizeObserver(place).observe(img);
  const startInput = h('input', { type: 'number', class: 'num', min: '0', value: String(st.start), 'aria-label': 'Start at' });
  startInput.addEventListener('change', () => { st.start = Math.max(0, Math.floor(Number(startInput.value) || 0)); render(); });
  const fmtSelect = h('select', { class: 'select', 'aria-label': 'Style' },
    [['n', '1'], ['page', 'Page 1'], ['of', 'Page 1 of N'], ['slash', '1 / N']].map(([v, t]) => h('option', { value: v }, t)));
  fmtSelect.value = st.fmt;
  fmtSelect.addEventListener('change', () => set('fmt')(fmtSelect.value));
  const left = [
    field('Position', posPicker(st.pos, set('pos'))),
    field('Style', fmtSelect),
    field('Start at', startInput),
    field('Size', seg([[9, 'Small'], [11, 'Medium'], [14, 'Large']], st.size, set('size'), 'Text size')),
    check('Skip first page', st.skipFirst, set('skipFirst')),
  ];
  return {
    actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; })],
    content: h('div', { class: 'num-stage' }, wrap,
      h('p', { class: 'num-note' }, `Preview of page ${previewIndex + 1} of “${src.name}”. Numbers go on ${src.pages > 1 && st.skipFirst ? `pages 2 to ${src.pages}` : src.pages > 1 ? `all ${src.pages} pages` : 'the page'}.`)),
    bar: bar(left, [primary('Add page numbers', () => doNumbers(src))]),
  };
};
async function doNumbers(src) {
  const o = { ...S.numbers, start: Number(S.numbers.start) || 0 };
  await runJob('Adding page numbers', async (b) => {
    let doc = await loadFresh(src);
    if (!doc) doc = await buildDoc(Array.from({ length: src.pages }, (_, i) => ({ srcId: src.id, index: i, rot: 0 })), null, b);
    await stampNumbers(doc, o);
    download(await saveDoc(doc, b), `${baseName(src.name)} (numbered).pdf`);
  });
}

const menu = (text) => h('span', { class: 'menu' }, text);
VIEWS.convert = () => {
  const recipe = (icon, title, steps, note) => h('div', { class: 'recipe' },
    ico(icon),
    h('div', null, h('h3', null, title), h('ol', null, steps.map((s) => h('li', null, s))), note ? h('p', null, note) : null));
  return {
    content: h('div', { class: 'memo' },
      h('h2', null, 'Your Mac already has a PDF printer'),
      h('p', { class: 'memo-intro' }, "Browsers can't open Word or Excel files properly, but every Mac app can save straight to PDF. These steps work offline too, so nothing is uploaded."),
      recipe('doc', 'Word, Excel, PowerPoint, Pages or Google Docs', [
        'Open the file in its app.',
        ['Press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'P'), ' to print.'],
        ['Click the ', menu('PDF'), ' menu at the bottom of the print window and choose ', menu('Save as PDF'), '.'],
      ], 'In Pages, Numbers and Keynote you can also use File › Export To › PDF.'),
      recipe('globe', 'A web page or online receipt', [
        ['In Safari, choose ', menu('File › Export as PDF'), '.'],
      ]),
      recipe('images', 'A bunch of photos or PDFs, straight from Finder', [
        'Select the files in Finder.',
        ['Right-click and choose ', menu('Quick Actions › Create PDF'), '.'],
      ], 'The new PDF appears in the same folder. Use Merge PDF here if you want to set the order first.'),
      recipe('phone', 'A paper document, using your iPhone camera', [
        ['Right-click the desktop or a Finder folder and choose ', menu('Import from iPhone › Scan Documents'), '.'],
        'Scan the pages on your phone and tap Save. A PDF lands on your Mac.',
      ]),
      recipe('lock', 'Add a password to a PDF', [
        ['Open the PDF in Preview and choose ', menu('File › Export…'), '.'],
        ['Click ', menu('Permissions…'), ' and set a password to open it. On older macOS, tick ', menu('Encrypt'), ' instead.'],
      ]),
      recipe('pen', 'Sign a PDF', [
        ['Open it in Preview, click the ', menu('Markup'), ' button, then the ', menu('Sign'), ' button.'],
      ])),
  };
};

/* Frees files that no tool uses any more, so long sessions with big scans stay quick. */
function collectGarbage() {
  const live = new Set();
  for (const k of ['merge', 'images', 'compress', 'toimg']) S[k].items.forEach((it) => live.add(it.srcId));
  S.organize.pages.forEach((p) => live.add(p.srcId));
  S.organize.history.forEach((snap) => snap.forEach((p) => live.add(p.srcId)));
  if (S.split.srcId) live.add(S.split.srcId);
  if (S.numbers.srcId) live.add(S.numbers.srcId);
  for (const [id, src] of sources) {
    if (live.has(id)) continue;
    sources.delete(id);
    if (src.url) URL.revokeObjectURL(src.url);
    if (src._pdfjs) src._pdfjs.then((pd) => pd.destroy()).catch(() => {});
    for (const [key, p] of thumbs) {
      if (key.startsWith(id + ':')) { thumbs.delete(key); p.then((u) => URL.revokeObjectURL(u)).catch(() => {}); }
    }
    src.bytes = null;
    src._lib = null;
  }
}

/* ---------- Render ---------- */
function render() {
  const t = TOOL[S.tool];
  for (const b of document.querySelectorAll('.nav-item')) {
    const on = b.dataset.tool === S.tool;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  const v = VIEWS[S.tool]();
  $('#tool-head').replaceChildren(
    h('div', { class: 'head-text' }, h('h1', null, t.title), h('p', null, t.desc)),
    h('div', { class: 'head-actions' }, v.actions || []));
  const content = $('#content');
  const keep = content.dataset.tool === S.tool ? content.scrollTop : 0;
  content.replaceChildren(v.content);
  content.dataset.tool = S.tool;
  content.scrollTop = keep;
  const barEl = $('#bar');
  barEl.replaceChildren(...(v.bar ? [v.bar] : []));
  barEl.hidden = !v.bar;
  $('#drop-target').textContent = t.title;
  document.title = `${t.title} – PDF Toolkit`;
  configureInput();
  collectGarbage();
}

/* ---------- Start ---------- */
function init() {
  loadPrefs();
  const nav = $('#nav');
  for (const t of TOOLS) {
    if (t.sep) nav.append(h('div', { class: 'nav-sep', role: 'separator' }));
    nav.append(h('button', { type: 'button', class: 'nav-item', 'data-tool': t.id, onclick: () => { S.tool = t.id; savePrefs(); render(); } }, ico(t.icon), h('span', null, t.name)));
  }
  fileInput().addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) addFiles(files);
  });

  const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let depth = 0;
  const overlay = $('#drop-overlay');
  const showOverlay = (on) => { overlay.hidden = !on || !TOOL[S.tool].accept.length; document.body.classList.toggle('dragging', on); };
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); if (++depth === 1) showOverlay(true); });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; if (--depth <= 0) { depth = 0; showOverlay(false); } });
  let dragWatch = null;
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = TOOL[S.tool].accept.length ? 'copy' : 'none';
    showOverlay(true);
    clearTimeout(dragWatch);
    dragWatch = setTimeout(() => { depth = 0; showOverlay(false); }, 450); // browsers sometimes miss the final dragleave
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    clearTimeout(dragWatch);
    showOverlay(false);
    const files = [...e.dataTransfer.files];
    if (files.length) addFiles(files);
  });
  window.addEventListener('paste', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const files = [...((e.clipboardData && e.clipboardData.files) || [])];
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  });
  window.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');
    if (e.key === 'Escape' && $('#pw-modal')._cancel) { $('#pw-modal')._cancel(); return; }
    if (!$('#pw-modal').hidden) return;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openPicker(); }
    else if (mod && !e.shiftKey && e.key.toLowerCase() === 'z' && S.tool === 'organize' && !typing) { e.preventDefault(); undo(); }
  });
  window.addEventListener('beforeunload', (e) => {
    // Rearranged pages that haven't been saved yet would be lost on reload.
    if (S.organize.dirty && S.organize.pages.length) { e.preventDefault(); e.returnValue = ''; }
  });
  $('#stamp').addEventListener('click', () => {
    toast('This page is sealed off from the internet: its security settings block every connection. Your files are read and saved by your browser, right here on this Mac. Try it with Wi‑Fi turned off.', 'info', 10000);
  });
  render();
}

window.PDFToolkit = { S, sources, parseRanges, rangeText, jpegOrientation, stripApp1 }; // handy for poking around in the console
init();
})();
