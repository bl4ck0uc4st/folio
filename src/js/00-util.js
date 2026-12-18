/* Folio: offline PDF tools. Every file is processed inside this browser tab. */
'use strict';

const { PDFDocument, degrees, StandardFonts, rgb, PDFName, PDFRawStream, PDFNumber, PDFArray, PDFRef, PDFBool, PDFString, PDFHexString, PDFDict } = PDFLib;
const N = (s) => PDFName.of(s);

/* pdf.js worker (bundled in this file, started from a blob) */
{
  const el = document.getElementById('pdfjs-worker-src');
  pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([el.textContent], { type: 'text/javascript' }));
  el.remove();
}

/* ---------- Icons ---------- */
const svg = (body) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON = {
  home: svg('<path d="M3.5 9.5L10 4l6.5 5.5"/><path d="M5.5 8.2V16h9V8.2"/><path d="M8.5 16v-4h3v4"/>'),
  merge: svg('<path d="M7.5 14.5H5A1.5 1.5 0 0 1 3.5 13V4A1.5 1.5 0 0 1 5 2.5h6A1.5 1.5 0 0 1 12.5 4v2"/><rect x="7.5" y="6" width="9" height="11.5" rx="1.5"/>'),
  images: svg('<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><circle cx="7" cy="8" r="1.5"/><path d="M3 15l4.5-4.5 3 3 2-2 4.5 4.5"/>'),
  organize: svg('<rect x="3" y="2.5" width="5.5" height="6.5" rx="1"/><rect x="11.5" y="2.5" width="5.5" height="6.5" rx="1"/><rect x="3" y="11" width="5.5" height="6.5" rx="1"/><rect x="11.5" y="11" width="5.5" height="6.5" rx="1"/>'),
  split: svg('<circle cx="5.5" cy="5.5" r="2.5"/><circle cx="5.5" cy="14.5" r="2.5"/><path d="M7.6 6.9L17 14M7.6 13.1L17 6"/>'),
  compress: svg('<path d="M10 2.5v5M7 5l3 3 3-3M10 17.5v-5M7 15l3-3 3 3M4 10h12"/>'),
  toimg: svg('<path d="M4.5 2.5h7l4 4v11h-11z"/><path d="M11.5 2.5v4h4"/><path d="M6.5 15l2.5-3 1.7 1.8 1.3-1.3 1.5 2.5"/>'),
  numbers: svg('<path d="M8 3L6.5 17M13.5 3L12 17M3.5 7.5h13M3 12.5h13"/>'),
  convert: svg('<path d="M8 2.5h4.5l4 4V16a1.5 1.5 0 0 1-1.5 1.5H8"/><path d="M12.5 2.5v4h4"/><path d="M2.5 11h7M7 8.5l2.5 2.5L7 13.5"/>'),
  rotate: svg('<path d="M15.6 7.3A6.5 6.5 0 1 0 16.5 11"/><path d="M16 3.3v4h-4"/>'),
  crop: svg('<path d="M5.5 2v12.5H18"/><path d="M2 5.5h12.5V18"/>'),
  edit: svg('<path d="M12.8 3.7l3.5 3.5-8.6 8.6-4.2.7.7-4.2z"/><path d="M11 5.5l3.5 3.5"/>'),
  sign: svg('<path d="M2.5 15.5c2.2 0 3.3-6.5 5-6.5 1.6 0 .4 4.5 2 4.5 1.3 0 2-2.5 3-2.5.8 0 .9 1.8 2 1.8.7 0 1.2-.4 1.6-.8"/><path d="M2.5 18h15"/>'),
  form: svg('<path d="M5 2.5h6.5l4 4v11H5z"/><path d="M11.5 2.5v4h4"/><rect x="7.2" y="9" width="6" height="2.6" rx=".6"/><path d="M7.4 14.6l1.2 1.2 2.1-2.3"/>'),
  scan: svg('<path d="M2.5 6V4a1.5 1.5 0 0 1 1.5-1.5h2M14 2.5h2A1.5 1.5 0 0 1 17.5 4v2M17.5 14v2a1.5 1.5 0 0 1-1.5 1.5h-2M6 17.5H4A1.5 1.5 0 0 1 2.5 16v-2"/><path d="M2.5 10h15"/>'),
  rotl: svg('<path d="M6.75 16.13A6.5 6.5 0 1 0 4.37 7.25"/><path d="M4.37 3.25v4h4"/>'),
  rotr: svg('<path d="M13.25 16.13A6.5 6.5 0 1 1 15.63 7.25"/><path d="M15.63 3.25v4h-4"/>'),
  x: svg('<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>'),
  trash: svg('<path d="M3.5 5.5h13M8 5.5v-2h4v2M5.5 5.5l.8 11a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4l.8-11"/>'),
  restore: svg('<path d="M4 10a6 6 0 1 0 1.8-4.3"/><path d="M4 3v3.5h3.5"/>'),
  plus: svg('<path d="M10 4v12M4 10h12"/>'),
  lock: svg('<rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M6.8 8.5V6.3a3.2 3.2 0 0 1 6.4 0v2.2"/>'),
  unlock: svg('<rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M6.8 8.5V6.3a3.2 3.2 0 0 1 6.2-1.2"/><path d="M10 12v2"/>'),
  watermark: svg('<path d="M10 2.8c2.7 3.3 5 6.1 5 9a5 5 0 0 1-10 0c0-2.9 2.3-5.7 5-9z"/><path d="M7.7 12.3a2.4 2.4 0 0 0 2 2.3"/>'),
  undo: svg('<path d="M7.5 4.5L4 8l3.5 3.5"/><path d="M4.5 8H12a4.5 4.5 0 0 1 0 9H8.5"/>'),
  redo: svg('<path d="M12.5 4.5L16 8l-3.5 3.5"/><path d="M15.5 8H8a4.5 4.5 0 0 0 0 9h3.5"/>'),
  sort: svg('<path d="M5.5 3.5v13M3 14l2.5 2.5L8 14M11 5h6M11 9.5h4.5M11 14h3"/>'),
  download: svg('<path d="M10 3v10M6 9.5l4 4 4-4M4 17h12"/>'),
  check: svg('<path d="M5 10.5l3.2 3.2L15 6.5"/>'),
  info: svg('<circle cx="10" cy="10" r="7.5"/><path d="M10 9v5M10 6.3v.1"/>'),
  alert: svg('<path d="M10 3l7.5 13.5h-15z"/><path d="M10 8.5v3.5M10 14.4v.1"/>'),
  doc: svg('<path d="M5 2.5h6.5l4 4v11H5z"/><path d="M11.5 2.5v4h4M7.5 10.5h5M7.5 13.5h5"/>'),
  globe: svg('<circle cx="10" cy="10" r="7.5"/><path d="M2.5 10h15M10 2.5c2.2 2.3 3.2 4.8 3.2 7.5s-1 5.2-3.2 7.5c-2.2-2.3-3.2-4.8-3.2-7.5s1-5.2 3.2-7.5z"/>'),
  phone: svg('<rect x="6" y="2" width="8" height="16" rx="2"/><path d="M9 15.5h2"/>'),
  pen: svg('<path d="M13.5 3.5l3 3-9 9H4.5v-3z"/><path d="M3 18h14"/>'),
  cursor: svg('<path d="M5 3l10 6.2-4.4 1.1L13 15.6l-2 .9-2.4-5.2L5 14z"/>'),
  text: svg('<path d="M4 5V3.5h12V5M10 3.5v13M7.5 16.5h5"/>'),
  textedit: svg('<path d="M3 5V3.5h9V5M7.5 3.5V14M5.5 14h4"/><path d="M14.8 9.2l2 2-4.6 4.6-2.4.4.4-2.4z"/>'),
  draw: svg('<path d="M3 15c3-1 3.5-5 6-5s1.5 4 4 4 2.5-3.5 4-5"/><path d="M3 18h14"/>'),
  highlight: svg('<path d="M12.5 3l4.5 4.5-6.3 6.3-4.5-4.5z"/><path d="M6.2 9.3l-2.7 2.7v2.5h2.5l2.7-2.7"/><path d="M3 18h14"/>'),
  rect: svg('<rect x="3" y="4.5" width="14" height="11" rx="1"/>'),
  ellipse: svg('<ellipse cx="10" cy="10" rx="7" ry="5.5"/>'),
  line: svg('<path d="M4 16L16 4"/>'),
  arrow: svg('<path d="M4 16L16 4M9.5 4H16v6.5"/>'),
  whiteout: svg('<rect x="3" y="5.5" width="14" height="9" rx="1.5"/><path d="M6 10h8" stroke-dasharray="1.5 2"/>'),
  redact: svg('<rect x="3" y="5.5" width="14" height="9" rx="1.5" fill="currentColor"/>'),
  image: svg('<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><circle cx="7" cy="8" r="1.5"/><path d="M3 15l4.5-4.5 3 3 2-2 4.5 4.5"/>'),
  calendar: svg('<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M3 8h14M7 2.5v3M13 2.5v3"/>'),
  tick: svg('<path d="M4.5 10.5l3.5 3.5 7.5-8"/>'),
  cross: svg('<path d="M5 5l10 10M15 5L5 15"/>'),
  initials: svg('<path d="M3 15.5L6.2 5h1.6l3.2 10.5M4.2 12h5.6"/><path d="M12.5 5.2h2.6a2.4 2.4 0 0 1 0 4.8h-2.6zM12.5 10h3a2.75 2.75 0 0 1 0 5.5h-3z"/>'),
  user: svg('<circle cx="10" cy="7" r="3.5"/><path d="M3.5 17.5c.8-3.3 3.3-5 6.5-5s5.7 1.7 6.5 5"/>'),
  zoomin: svg('<circle cx="8.5" cy="8.5" r="5.5"/><path d="M12.5 12.5l4.5 4.5M6 8.5h5M8.5 6v5"/>'),
  zoomout: svg('<circle cx="8.5" cy="8.5" r="5.5"/><path d="M12.5 12.5l4.5 4.5M6 8.5h5"/>'),
  copy: svg('<rect x="6.5" y="6.5" width="10" height="10.5" rx="1.5"/><path d="M13.5 6.5V4A1.5 1.5 0 0 0 12 2.5H5A1.5 1.5 0 0 0 3.5 4v8.5A1.5 1.5 0 0 0 5 14h1.5"/>'),
  eye: svg('<path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.5"/>'),
  wand: svg('<path d="M3.5 16.5l9-9M11 4.5l.5-2 .5 2 2 .5-2 .5-.5 2-.5-2-2-.5zM15.5 9l.3-1.2.3 1.2 1.2.3-1.2.3-.3 1.2-.3-1.2-1.2-.3z"/>'),
  expand: svg('<path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4"/>'),
  wifi: svg('<path d="M2.5 7.5a10.5 10.5 0 0 1 15 0M5 10.5a7 7 0 0 1 10 0M7.5 13.3a3.5 3.5 0 0 1 5 0"/><circle cx="10" cy="16" r=".9" fill="currentColor"/>'),
  terminal: svg('<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M5.5 8l2.5 2-2.5 2M10 12.5h4"/>'),
  more: svg('<circle cx="5" cy="10" r=".9" fill="currentColor"/><circle cx="10" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/>'),
  chevron: svg('<path d="M7.5 5l5 5-5 5"/>'),
  sliders: svg('<path d="M4 5h7M15 5h1M4 10h2M10 10h6M4 15h9M17 15h-1"/><circle cx="13" cy="5" r="2"/><circle cx="8" cy="10" r="2"/><circle cx="15" cy="15" r="2"/>'),
};

/* ---------- Small helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (a) => (((Math.round((a || 0) / 90) * 90) % 360) + 360) % 360;
const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;
const pad = (n, w) => String(n).padStart(w, '0');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const baseName = (name) => (name || 'document').replace(/\.[^./]+$/, '') || 'document';
const extOf = (name) => ((name || '').match(/\.([^./]+)$/) || [, ''])[1].toLowerCase();
const unique = (arr) => [...new Set(arr)];
let seq = 0;
const uid = (p = 'k') => p + (++seq);
function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
  return `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
}
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
}

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v; // only ever used with our own icon markup
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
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

function canvasFor(w, hgt) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(hgt));
  return c;
}
function freeCanvas(c) { if (c) { c.width = 0; c.height = 0; } }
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
async function blobToImage(blob) {
  const url = URL.createObjectURL(blob);
  try { return await loadImage(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
}
function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function randomToken(bytes = 16) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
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
function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return 'other';
}

/* ---------- WinAnsi (cp1252), the character set PDF's built-in fonts understand ---------- */
const WIN_SPECIAL = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
const WIN_MAP = new Map();
for (let c = 32; c < 127; c++) WIN_MAP.set(c, c);
for (let c = 160; c < 256; c++) WIN_MAP.set(c, c);
for (let i = 0; i < 32; i++) { const u = WIN_SPECIAL.charCodeAt(i); if (u) WIN_MAP.set(u, 128 + i); }
const WIN_SUBST = new Map(Object.entries({
  '‐': '-', '‑': '-', '‒': '–', '―': '—', '−': '-', ' ': ' ',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', '　': ' ',
  '′': "'", '″': '"', 'ʼ': '’', '‘': '‘', '': '•', '●': '•', '∙': '•', '·': '·',
  'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl', '․': '.', '‧': '·', '⁄': '/', '∕': '/',
}));
const ZERO_WIDTH = /[​‌‍⁠﻿­‎‏‪-‮]/g;
/* Normalizes text for WinAnsi fonts. Characters that still can't be encoded are kept, and drawn as pictures later. */
function winNormalize(text) {
  let s = String(text).replace(ZERO_WIDTH, '');
  if (/[^\x20-\x7e]/.test(s)) s = Array.from(s, (ch) => (WIN_SUBST.has(ch) ? WIN_SUBST.get(ch) : ch)).join('');
  return s.replace(/[\x00-\x1f]/g, ' ');
}
const winCode = (ch) => WIN_MAP.get(ch.codePointAt(0));
function winHex(text) {
  let out = '';
  for (const ch of text) { const c = WIN_MAP.get(ch.codePointAt(0)); out += (c == null ? 63 : c).toString(16).padStart(2, '0'); }
  return out;
}
/* Splits text into runs that WinAnsi can encode and runs it can't. */
function winSegments(text) {
  const out = [];
  let cur = '', curOk = null;
  for (const ch of text) {
    const ok = WIN_MAP.has(ch.codePointAt(0));
    if (curOk === null || ok === curOk) { cur += ch; curOk = ok; continue; }
    out.push({ text: cur, ok: curOk });
    cur = ch; curOk = ok;
  }
  if (cur) out.push({ text: cur, ok: curOk });
  return out;
}

/* ---------- Colors ---------- */
function hexToRgb(hex) {
  const m = String(hex || '').replace('#', '').match(/^([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function rgbToHex(c) {
  return (c || [0, 0, 0]).map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function cssColor(c, alpha = 1) {
  const [r, g, b] = (c || [0, 0, 0]).map((v) => Math.round(clamp(v, 0, 1) * 255));
  return alpha < 1 ? `rgba(${r},${g},${b},${alpha})` : `rgb(${r},${g},${b})`;
}
function rgbToHsl([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let hh = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) hh = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh /= 6;
  }
  return [hh, s, l];
}
function hslToRgb([hh, s, l]) {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(hh + 1 / 3), f(hh), f(hh - 1 / 3)];
}
