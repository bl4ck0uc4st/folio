(function () {
/* ===== 00-util.js ===== */
/* PDF Toolkit: offline PDF tools. Every file is processed inside this browser tab. */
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
  scan: svg('<path d="M2.5 6V4a1.5 1.5 0 0 1 1.5-1.5h2M14 2.5h2A1.5 1.5 0 0 1 17.5 4v2M17.5 14v2a1.5 1.5 0 0 1-1.5 1.5h-2M6 17.5H4A1.5 1.5 0 0 1 2.5 16v-2"/><path d="M2.5 10h15"/>'),
  rotl: svg('<path d="M6.75 16.13A6.5 6.5 0 1 0 4.37 7.25"/><path d="M4.37 3.25v4h4"/>'),
  rotr: svg('<path d="M13.25 16.13A6.5 6.5 0 1 1 15.63 7.25"/><path d="M15.63 3.25v4h-4"/>'),
  x: svg('<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>'),
  trash: svg('<path d="M3.5 5.5h13M8 5.5v-2h4v2M5.5 5.5l.8 11a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4l.8-11"/>'),
  restore: svg('<path d="M4 10a6 6 0 1 0 1.8-4.3"/><path d="M4 3v3.5h3.5"/>'),
  plus: svg('<path d="M10 4v12M4 10h12"/>'),
  lock: svg('<rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M6.8 8.5V6.3a3.2 3.2 0 0 1 6.4 0v2.2"/>'),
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
  initials: svg('<path d="M3.5 15V5M7 5h1.5M7 15h1.5M7.75 5v10"/><path d="M11 15c.5-3 1.3-8 2.3-10 .7 2 1.6 7 3.2 10"/><path d="M12 11.5h4"/>'),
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

/* ===== 01-ui.js ===== */
/* ---------- Toasts ---------- */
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

/* ---------- Busy overlay ---------- */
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
async function runJob(label, fn, { rerender = true } = {}) {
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
    if (rerender) render();
  }
}

/* ---------- Modal dialogs ---------- */
function openModal({ title, body, actions = [], wide = false, className = '', onClose }) {
  const backdrop = h('div', { class: 'modal' });
  const card = h('div', { class: `modal-card ${wide ? 'wide' : ''} ${className}`.trim(), role: 'dialog', 'aria-modal': 'true' });
  const close = (value) => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose(value);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(null); }
  };
  if (title) card.append(h('h3', null, title));
  if (body) card.append(body);
  if (actions.length) {
    card.append(h('div', { class: 'modal-actions' }, actions.map((a) => h('button', {
      type: 'button',
      class: `btn ${a.primary ? 'primary' : ''} ${a.cls || ''}`.trim(),
      disabled: !!a.disabled,
      id: a.id || null,
      onclick: () => { const r = a.run ? a.run() : undefined; if (r !== false) close(a.value === undefined ? true : a.value); },
    }, a.label))));
  }
  backdrop.append(card);
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) backdrop._downOnBackdrop = true; });
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop && backdrop._downOnBackdrop) close(null); backdrop._downOnBackdrop = false; });
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey, true);
  const focusable = card.querySelector('input, textarea, select, button.primary, button');
  if (focusable) setTimeout(() => focusable.focus(), 30);
  return { close, card };
}

function askPassword(name, wrong) {
  return new Promise((resolve) => {
    const input = h('input', { class: 'text full', id: 'pw-input', type: 'password', autocomplete: 'off', 'aria-label': 'Password' });
    const form = h('form', null,
      h('p', { id: 'pw-msg' }, wrong ? "That password didn't work. Try again." : 'Type its password to open it. The password never leaves this Mac.'),
      input);
    let done = false;
    const m = openModal({
      title: `“${name}” is password protected`,
      body: form,
      actions: [
        { label: 'Skip this file', value: null },
        { label: 'Open', primary: true, run: () => { done = true; m.close(input.value); return false; } },
      ],
      onClose: (v) => resolve(done ? v : (v === true ? input.value : null)),
    });
    m.card.id = 'pw-modal';
    form.addEventListener('submit', (e) => { e.preventDefault(); done = true; m.close(input.value); });
    setTimeout(() => input.focus(), 40);
  });
}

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
    const entry = f.compress ? new fflate.ZipDeflate(name, { level: 6 }) : new fflate.ZipPassThrough(name);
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
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

/* ---------- Shared view helpers ---------- */
function seg(options, value, onChange, label) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label || null },
    options.map(([v, text, title]) => h('button', {
      type: 'button',
      class: v === value ? 'on' : null,
      title: title || null,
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
function button(label, icon, onClick, cls = 'btn', title) {
  return h('button', { type: 'button', class: cls, onclick: onClick, title: title || null }, icon && ico(icon, 'bi'), label);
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
function iconBtn(icon, label, onClick, cls = 'icon-btn') {
  return h('button', { type: 'button', class: cls, 'aria-label': label, title: label, html: ICON[icon], onclick: onClick });
}
function check(label, checked, onChange, note) {
  const input = h('input', { type: 'checkbox', checked: !!checked });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'check' }, input, h('span', null, label, note ? h('small', null, ` ${note}`) : null));
}
function numberInput(value, { min, max, step = 1, width, label, onChange }) {
  const input = h('input', { type: 'number', class: 'num', min: min ?? null, max: max ?? null, step, value: String(value), 'aria-label': label || null });
  if (width) input.style.width = width;
  input.addEventListener('change', () => {
    let v = Number(input.value);
    if (!Number.isFinite(v)) v = value;
    if (min != null) v = Math.max(min, v);
    if (max != null) v = Math.min(max, v);
    onChange(v);
  });
  return input;
}

/* ===== 02-sources.js ===== */
/* ---------- Sources: files the person added ---------- */
const sources = new Map();
const IMG_EXT = /\.(jpe?g|jfif|png|gif|webp|heic|heif|bmp|tiff?|avif)$/i;
const KIND_LABEL = { pdf: 'PDF', image: 'image', docx: 'Word document', pptx: 'PowerPoint file', xlsx: 'Excel file', csv: 'CSV file' };
const LEGACY = { doc: 'docx', dot: 'docx', rtf: 'docx', odt: 'docx', ppt: 'pptx', pps: 'pptx', odp: 'pptx', xls: 'xlsx', ods: 'xlsx', pages: 'docx', key: 'pptx', numbers: 'xlsx' };

function zipNames(bytes) {
  const names = [];
  try {
    fflate.unzipSync(bytes, { filter: (f) => { names.push(f.name); return false; } });
  } catch { /* not a zip */ }
  return names;
}

/* Works out what a file is from its first bytes and name. */
async function classify(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const ext = extOf(file.name);
  if (indexOfBytes(head, PDF_SIG) !== -1 || ext === 'pdf' || file.type === 'application/pdf') return 'pdf';
  if ((file.type && file.type.startsWith('image/')) || IMG_EXT.test(file.name)) return 'image';
  if (head[0] === 0x50 && head[1] === 0x4b) {
    if (/^(docx|docm|dotx|dotm)$/.test(ext)) return 'docx';
    if (/^(pptx|pptm|ppsx|potx)$/.test(ext)) return 'pptx';
    if (/^(xlsx|xlsm|xltx)$/.test(ext)) return 'xlsx';
    const names = zipNames(new Uint8Array(await file.arrayBuffer()));
    if (names.includes('word/document.xml')) return 'docx';
    if (names.includes('ppt/presentation.xml')) return 'pptx';
    if (names.includes('xl/workbook.xml')) return 'xlsx';
  }
  if (ext === 'csv' || ext === 'tsv' || file.type === 'text/csv') return 'csv';
  if (LEGACY[ext]) return 'legacy';
  return null;
}

async function createSource(file, kind) {
  const src = { id: uid('s'), kind, name: file.name || (kind === 'pdf' ? 'Document.pdf' : 'Pasted image.png'), size: file.size, file };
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
  } else if (kind === 'image') {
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
  } else {
    src.bytes = new Uint8Array(await file.arrayBuffer());
  }
  sources.set(src.id, src);
  return src;
}
/* A PDF made inside the toolkit (for previews and follow-up tools). */
async function sourceFromBytes(bytes, name) {
  const file = new File([bytes], name, { type: 'application/pdf' });
  return createSource(file, 'pdf');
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
/* A 2D context wrapper that skips text drawing, used to get a page's background without its words. */
function textlessContext(ctx, counter) {
  return new Proxy(ctx, {
    get(target, prop) {
      if (prop === 'fillText' || prop === 'strokeText') return () => { counter.n++; };
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
}
async function renderPdfPage(src, index, { dpi, maxSide, extraRot = 0, noText = false, background = '#ffffff' }) {
  const pd = await getPdfjs(src);
  const page = await pd.getPage(index + 1);
  const rotation = norm(page.rotate + extraRot);
  const vp1 = page.getViewport({ scale: 1, rotation });
  let s = dpi ? dpi / 72 : maxSide / Math.max(vp1.width, vp1.height);
  s = fitScale(vp1.width, vp1.height, s);
  const vp = page.getViewport({ scale: s, rotation });
  const canvas = canvasFor(vp.width, vp.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const counter = { n: 0 };
  await page.render({ canvasContext: noText ? textlessContext(ctx, counter) : ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
  page.cleanup();
  return { canvas, widthPt: vp1.width, heightPt: vp1.height, scale: s, textDrawn: counter.n };
}
async function pageSize(src, index) {
  const pd = await getPdfjs(src);
  const page = await pd.getPage(index + 1);
  const vp = page.getViewport({ scale: 1 });
  return { w: vp.width, h: vp.height, rotate: page.rotate };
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
      freeCanvas(canvas);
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

function sheet(src, index, { rot = 0, stack = false, maxSide = 360 } = {}) {
  const img = h('img', { class: 'sheet-img', alt: '', draggable: 'false' });
  img._vis = rot;
  if (rot) img.style.transform = `rotate(${rot}deg)`;
  const box = h('div', { class: 'sheet' + (stack ? ' stack' : '') }, img);
  box._load = () => getThumb(src, index, maxSide).then((url) => { img.src = url; box.classList.add('loaded'); }).catch((e) => console.warn(e));
  lazy.observe(box);
  return box;
}
function turnSheet(tile, delta) {
  const img = tile.querySelector('.sheet-img');
  if (!img) return;
  img._vis = (img._vis || 0) + delta;
  img.style.transform = img._vis ? `rotate(${img._vis}deg)` : '';
}
/* A file-type badge for things we can't draw a thumbnail for (Word, Excel...). */
const TYPE_CHIP = { docx: ['W', 'word'], pptx: ['P', 'ppt'], xlsx: ['X', 'excel'], csv: ['CSV', 'excel'], pdf: ['PDF', 'pdf'], image: ['JPG', 'jpg'] };
function typeChip(kind, size = '') {
  const [label, cls] = TYPE_CHIP[kind] || ['?', 'pdf'];
  return h('span', { class: `chip-file ${cls} ${size}`.trim(), 'aria-hidden': 'true' }, label);
}
function fileSheet(kind) {
  return h('div', { class: 'sheet loaded' }, h('div', { class: 'doc-sheet' }, h('div', { class: 'doc-lines' }), typeChip(kind, 'lg')));
}

/* ---------- Text from PDF pages (shared by Edit, PDF to Word/PowerPoint/Excel) ---------- */
const fontInfoCache = new WeakMap();
async function pageText(src, index, { withFonts = true } = {}) {
  const pd = await getPdfjs(src);
  const page = await pd.getPage(index + 1);
  const vp = page.getViewport({ scale: 1 });
  if (withFonts) {
    try { await page.getOperatorList(); } catch (e) { console.warn(e); }
  }
  const tc = await page.getTextContent({ disableCombineTextItems: false });
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.transform) continue;
    const m = pdfjsLib.Util.transform(vp.transform, it.transform);
    const size = Math.hypot(m[2], m[3]);
    if (!size || size < 1) continue;
    const angle = Math.atan2(m[1], m[0]);
    const style = tc.styles[it.fontName] || {};
    let font = fontInfoCache.get(page) && fontInfoCache.get(page)[it.fontName];
    if (!font) {
      font = { family: style.fontFamily || 'sans-serif', name: '', bold: false, italic: false, mono: style.fontFamily === 'monospace', serif: style.fontFamily === 'serif' };
      if (withFonts) {
        try {
          if (page.commonObjs.has(it.fontName)) {
            const f = page.commonObjs.get(it.fontName);
            const name = String(f.name || '').replace(/^[A-Z]{6}\+/, '');
            font.name = name;
            font.bold = !!f.bold || /bold|black|heavy|semibold|demi/i.test(name);
            font.italic = !!f.italic || /italic|oblique/i.test(name);
            font.mono = font.mono || !!f.isMonospace || /mono|courier|consol/i.test(name);
            font.serif = !font.mono && (!!f.isSerifFont || /times|roman|serif|georgia|garamond|cambria|caladea|book|minion|palatino|baskerville/i.test(name)) && !/sans/i.test(name);
          }
        } catch { /* font not loaded */ }
      }
      const cache = fontInfoCache.get(page) || {};
      cache[it.fontName] = font;
      fontInfoCache.set(page, cache);
    }
    const ascent = style.ascent || 0.8, descent = style.descent || -0.2;
    // Positions in points, origin top-left of the visible page, y down. x/y is the baseline start.
    items.push({
      str: it.str,
      x: m[4],
      y: m[5],
      w: Math.abs(it.width),
      size,
      angle,
      ascent: ascent * size,
      descent: -descent * size,
      font,
      eol: !!it.hasEOL,
    });
  }
  page.cleanup();
  return { items, width: vp.width, height: vp.height };
}

/* ===== 03-pdfbuild.js ===== */
/* ---------- Building PDFs ---------- */
const PAGE = { letter: [612, 792], a4: [595.28, 841.89], legal: [612, 1008] };
const MARGIN = { none: 0, small: 18, large: 40 };

async function newDoc() {
  const out = await PDFDocument.create();
  out.setProducer('PDF Toolkit (offline)');
  out.setCreator('PDF Toolkit');
  return out;
}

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
  return { img: await embedCanvasImage(out, el, el.naturalWidth, el.naturalHeight, src.fmt === 'png' || /\.(png|gif|webp|bmp)$/i.test(src.name)), o: 1 };
}
/* Draws any image source onto a canvas and embeds it (PNG keeps transparency, JPEG otherwise). */
async function embedCanvasImage(out, el, w, hgt, lossless, quality = 0.92) {
  const k = Math.min(1, 8000 / Math.max(w, hgt), Math.sqrt(40e6 / (w * hgt)));
  const c = canvasFor(w * k, hgt * k);
  const ctx = c.getContext('2d');
  if (!lossless) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(el, 0, 0, c.width, c.height);
  const data = await blobBytes(await canvasToBlob(c, lossless ? 'image/png' : 'image/jpeg', quality));
  freeCanvas(c);
  return lossless ? out.embedPng(data) : out.embedJpg(data);
}

async function addImagePage(out, src, rot, opts) {
  const { img, o } = await embedImage(out, src);
  return placeImagePage(out, img, o, rot, opts);
}
/* Adds a page holding one image, honoring page size, orientation and margin options. */
function placeImagePage(out, img, o, rot, opts) {
  const sideways = o === 6 || o === 8;
  const dw = sideways ? img.height : img.width;
  const dh = sideways ? img.width : img.height;
  const m = MARGIN[opts.margin] != null ? MARGIN[opts.margin] : 18;
  let pw, ph, bw, bh;
  if (opts.size === 'fit') {
    const k = opts.fitScale || Math.min(1, 842 / Math.max(dw, dh));
    bw = dw * k; bh = dh * k;
    pw = bw + 2 * m; ph = bh + 2 * m;
  } else {
    [pw, ph] = PAGE[opts.size] || PAGE.letter;
    let landscape = opts.orient === 'auto' || !opts.orient ? dw > dh : opts.orient === 'landscape';
    if (opts.orient && opts.orient !== 'auto' && norm(rot) % 180) landscape = !landscape;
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
  return page;
}

/* Renders a page to a picture and adds it as a new page. `paint` can draw on the picture first (used for redaction). */
async function addRasterPage(out, src, index, rot, dpi, quality, paint) {
  const r = await renderPdfPage(src, index, { dpi, extraRot: rot });
  if (paint) paint(r.canvas.getContext('2d'), r.scale);
  const jpg = await out.embedJpg(await blobBytes(await canvasToBlob(r.canvas, 'image/jpeg', quality)));
  freeCanvas(r.canvas);
  const page = out.addPage([r.widthPt, r.heightPt]);
  page.drawImage(jpg, { x: 0, y: 0, width: r.widthPt, height: r.heightPt });
  return page;
}

/* refs: [{ srcId, index, rot }] in output order. Returns the new document. */
async function buildDoc(refs, imgOpts, progress, { raster } = {}) {
  const out = await newDoc();
  const wanted = new Map();
  for (const r of refs) {
    const s = sources.get(r.srcId);
    if (s.kind !== 'pdf' || (raster && raster(r))) continue;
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
  const pagesOut = [];
  for (const r of refs) {
    const s = sources.get(r.srcId);
    if (s.kind === 'pdf') {
      const byIndex = copied.get(s);
      const special = raster && raster(r);
      if (byIndex && !special) {
        const p = byIndex.get(r.index).shift();
        out.addPage(p);
        if (norm(r.rot)) p.setRotation(degrees(norm(p.getRotation().angle + r.rot)));
        pagesOut.push(p);
      } else {
        pagesOut.push(await addRasterPage(out, s, r.index, r.rot || 0, 200, 0.9, special && special.paint));
      }
    } else {
      pagesOut.push(await addImagePage(out, s, r.rot || 0, imgOpts || S.imgOpts));
    }
    done++;
    if (progress) await progress.update(done, refs.length, `Adding page ${done} of ${refs.length}`);
  }
  out._pagesOut = pagesOut;
  return out;
}
async function saveDoc(doc, progress) {
  if (progress) await progress.update(null, null, 'Saving…');
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}
const allRefs = (src) => Array.from({ length: src.pages }, (_, i) => ({ srcId: src.id, index: i, rot: 0 }));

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
    let el;
    try { el = await blobToImage(new Blob([jpeg], { type: 'image/jpeg' })); } catch { continue; }
    if (el.naturalWidth !== iw || el.naturalHeight !== ih) continue;
    const scale = Math.min(1, lvl.maxSide / Math.max(iw, ih));
    const c = canvasFor(iw * scale, ih * scale);
    const c2 = c.getContext('2d', { alpha: false });
    c2.imageSmoothingQuality = 'high';
    c2.drawImage(el, 0, 0, c.width, c.height);
    const smaller = await blobBytes(await canvasToBlob(c, 'image/jpeg', lvl.q));
    const nw = c.width, nh = c.height;
    freeCanvas(c);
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
  const out = await newDoc();
  for (let i = 0; i < src.pages; i++) {
    await addRasterPage(out, src, i, 0, lvl.dpi, lvl.q);
    if (progress) await progress.update(i + 1, src.pages, `${label}: page ${i + 1} of ${src.pages}`);
  }
  return out.save({ useObjectStreams: true, addDefaultPage: false });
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

/* ===== 04-pdfdraw.js ===== */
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
        const ops = ['BT', `${this.fontKey(f.family, style)} ${fmtN(f.size)} Tf`];
        if (f.scale && Math.abs(f.scale - 1) > 0.001) ops.push(`${fmtN(f.scale * 100)} Tz`);
        if (f.spacing) ops.push(`${fmtN(f.spacing / (f.scale || 1))} Tc`);
        if (f.render) ops.push(`${f.render} Tr`);
        ops.push(`${(f.color || [0, 0, 0]).map(fmtN).join(' ')} rg`);
        ops.push(`1 0 0 -1 ${fmtN(cx)} ${fmtN(y)} Tm`);
        ops.push(`<${winHex(part.text)}> Tj`, 'ET');
        this.ops.push(ops.join(' '));
      } else {
        this.rasterText(part.text, cx, y, w, f);
      }
      cx += w;
    }
    if (f.opacity != null && f.opacity < 1) this.restore();
    return cx - x;
  }
  rasterText(text, x, y, w, f) {
    const k = 4;
    const size = f.size;
    const cw = Math.ceil(w * k) + 4, ch = Math.ceil(size * 1.4 * k);
    if (cw < 2 || ch < 2) return;
    const c = canvasFor(cw, ch);
    const ctx = c.getContext('2d');
    ctx.font = cssFont(f, size * k);
    ctx.fillStyle = cssColor(f.color);
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, 0, size * 1.08 * k);
    const ref = rasterXObject(this.doc, c);
    freeCanvas(c);
    if (ref) this.image(ref, x, y - size * 1.08, cw / k, ch / k);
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
function rasterXObject(doc, canvas) {
  const w = canvas.width, hgt = canvas.height;
  const data = canvas.getContext('2d').getImageData(0, 0, w, hgt).data;
  const rgbBytes = new Uint8Array(w * hgt * 3), alphaBytes = new Uint8Array(w * hgt);
  let anyAlpha = false, anyInk = false;
  for (let i = 0, j = 0, k = 0; i < data.length; i += 4, j += 3, k++) {
    const a = data[i + 3];
    // Un-premultiply is not needed: canvas getImageData returns straight alpha.
    rgbBytes[j] = data[i]; rgbBytes[j + 1] = data[i + 1]; rgbBytes[j + 2] = data[i + 2];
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

/* ===== 10-shell.js ===== */
/* ---------- Tool registry ---------- */
const GROUPS = [
  { id: 'organize', name: 'Organize' },
  { id: 'edit', name: 'Edit & sign' },
  { id: 'optimize', name: 'Optimize' },
  { id: 'topdf', name: 'Convert to PDF' },
  { id: 'frompdf', name: 'Convert from PDF' },
];
const TOOLS = [];
const TOOL = {};
function defineTool(spec) {
  spec.state = spec.state || {};
  spec.accept = spec.accept || ['pdf'];
  TOOLS.push(spec);
  TOOL[spec.id] = spec;
  return spec;
}
const orderedTools = () => GROUPS.flatMap((g) => TOOLS.filter((t) => t.group === g.id).sort((a, b) => (a.order || 0) - (b.order || 0)));

const S = {
  tool: 'home',
  imgOpts: { size: 'letter', orient: 'auto', margin: 'small' },
  home: { pending: [] },
};

/* Tool icon: a line icon, or a file-format chip for converters. */
function toolIcon(t, big) {
  if (t.chip) {
    const [from, to] = t.chip;
    if (!big) return h('span', { class: `ico chipico ${t.chipColor || ''}` }, typeChip(to === 'pdf' ? from : to, 'sm'));
    return h('span', { class: 'tool-glyph pair' }, typeChip(from, 'md'), h('span', { class: 'pair-arrow', html: ICON.chevron }), typeChip(to, 'md'));
  }
  return big ? h('span', { class: `tool-glyph g-${t.group}`, html: ICON[t.icon] }) : ico(t.icon);
}

/* ---------- Preferences (remembered settings, per browser) ---------- */
const PREF_KEY = 'pdf-toolkit/v2';
let PREFS = {};
function loadPrefs() {
  try { PREFS = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch { PREFS = {}; }
  if (typeof PREFS !== 'object') PREFS = {};
  const pick = (v, allowed, d) => (allowed.includes(v) ? v : d);
  const io = PREFS.imgOpts || {};
  S.imgOpts.size = pick(io.size, ['letter', 'a4', 'legal', 'fit'], 'letter');
  S.imgOpts.orient = pick(io.orient, ['auto', 'portrait', 'landscape'], 'auto');
  S.imgOpts.margin = pick(io.margin, ['none', 'small', 'large'], 'small');
  for (const t of TOOLS) if (t.loadPrefs) { try { t.loadPrefs(PREFS[t.id] || {}, pick); } catch (e) { console.warn(e); } }
}
function savePrefs() {
  try {
    const out = { imgOpts: S.imgOpts };
    for (const t of TOOLS) if (t.savePrefs) out[t.id] = t.savePrefs();
    localStorage.setItem(PREF_KEY, JSON.stringify(out));
  } catch { /* storage unavailable: settings just won't be remembered */ }
}

/* ---------- Routing ---------- */
function go(toolId) {
  const id = TOOL[toolId] ? toolId : 'home';
  const hash = id === 'home' ? '#/' : `#/${id}`;
  if (location.hash !== hash) history.pushState(null, '', hash);
  S.tool = id;
  render();
  $('#content').scrollTop = 0;
}
function routeFromHash() {
  const id = (location.hash.match(/^#\/?([a-z0-9]+)/) || [])[1];
  S.tool = TOOL[id] ? id : 'home';
}

/* ---------- Adding files ---------- */
const ACCEPT_ATTR = {
  pdf: 'application/pdf,.pdf',
  image: 'image/*,.heic,.heif',
  docx: '.docx,.docm,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: '.pptx,.ppsx,.potx,application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: '.xlsx,.xlsm,.xltx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: '.csv,.tsv,text/csv',
};
const HOME_ACCEPT = ['pdf', 'image', 'docx', 'pptx', 'xlsx', 'csv'];
const fileInput = () => $('#file-input');
function configureInput() {
  const t = TOOL[S.tool];
  const kinds = t ? t.accept : HOME_ACCEPT;
  const input = fileInput();
  input.accept = kinds.map((k) => ACCEPT_ATTR[k]).filter(Boolean).join(',');
  input.multiple = t ? !!t.multi : true;
}
function openPicker() {
  const t = TOOL[S.tool];
  if (t && !t.accept.length) { toast('This tool works without files. Follow the steps on the page.'); return; }
  configureInput();
  const input = fileInput();
  input.value = '';
  input.click();
}

let addChain = Promise.resolve();
function addFiles(files) {
  addChain = addChain.then(() => (S.tool === 'home' ? homeAdd(files) : addFilesNow(files, S.tool))).catch((e) => { console.error(e); toast(e.message || String(e), 'error'); });
  return addChain;
}
function listNames(items) {
  return items.slice(0, 2).map((x) => `“${x.f.name}”`).join(', ') + (items.length > 2 ? ` and ${items.length - 2} more` : '');
}
function explainSkipped(skipped, tool) {
  if (!skipped.length) return;
  const names = listNames(skipped);
  const legacy = skipped.find((x) => x.kind === 'legacy');
  if (legacy) {
    const ext = extOf(legacy.f.name);
    const apple = ['pages', 'key', 'numbers'].includes(ext);
    toast(apple
      ? `${names}: in ${ext === 'key' ? 'Keynote' : ext === 'numbers' ? 'Numbers' : 'Pages'}, choose File › Export To › PDF. That keeps it exact.`
      : `${names} uses an older format. Open it and choose File › Save As (.${LEGACY[ext] || 'docx'}), or File › Print › Save as PDF.`, 'warn', 10000);
    return;
  }
  const officeTool = { docx: 'word2pdf', pptx: 'ppt2pdf', xlsx: 'xls2pdf', csv: 'xls2pdf' };
  const off = skipped.find((x) => officeTool[x.kind] && TOOL[officeTool[x.kind]]);
  if (off) {
    const target = TOOL[officeTool[off.kind]];
    toast(`${names} isn't a PDF yet.`, 'warn', 9000, { label: `Open ${target.name}`, run: () => { go(target.id); addFiles(skipped.filter((x) => officeTool[x.kind] === target.id).map((x) => x.f)); } });
    return;
  }
  if (skipped.some((x) => x.kind === 'pdf')) toast(`${names} ${skipped.length > 1 ? 'are PDFs' : 'is a PDF'}. ${tool.title} doesn't take PDFs. Try Merge PDF to mix PDFs and photos.`, 'warn', 9000);
  else if (skipped.some((x) => x.kind === 'image') && tool.accept.includes('pdf')) toast(`${names}: turn photos into a PDF first with JPG to PDF.`, 'warn', 9000, { label: 'Open JPG to PDF', run: () => { go('images'); addFiles(skipped.filter((x) => x.kind === 'image').map((x) => x.f)); } });
  else toast(`${tool.title} can't use ${names}.`, 'warn');
}
async function addFilesNow(files, toolId) {
  const tool = TOOL[toolId];
  if (!tool.accept.length) { toast('This tool works without files. Follow the steps on the page.'); return; }
  const accepted = [], skipped = [];
  for (const f of files) {
    const kind = await classify(f);
    (kind && tool.accept.includes(kind) ? accepted : skipped).push({ f, kind });
  }
  explainSkipped(skipped, tool);
  if (!accepted.length) return;
  let list = accepted;
  if (!tool.multi && accepted.length > 1) {
    list = accepted.slice(0, 1);
    toast(`${tool.title} works on one file at a time, so it's using “${list[0].f.name}”.`);
  }
  const srcs = await openSources(list);
  for (const src of srcs) tool.attach(src);
  render();
}
async function openSources(list) {
  const big = list.length > 2 || list.some((x) => x.f.size > 8e6);
  const b = big ? busy(`Opening ${plural(list.length, 'file')}…`) : null;
  const out = [];
  try {
    let i = 0;
    for (const { f, kind } of list) {
      if (b) await b.update(++i, list.length, `Opening “${f.name}”`);
      const src = await createSource(f, kind);
      if (src) out.push(src);
    }
  } finally {
    if (b) b.done();
  }
  return out;
}

/* Files dropped on the home screen go to the tool that fits; PDFs ask what to do. */
async function homeAdd(files) {
  const items = [];
  for (const f of files) items.push({ f, kind: await classify(f) });
  const by = (k) => items.filter((x) => x.kind === k);
  const office = [['docx', 'word2pdf'], ['pptx', 'ppt2pdf'], ['xlsx', 'xls2pdf'], ['csv', 'xls2pdf']].find(([k]) => by(k).length);
  const unknown = items.filter((x) => !x.kind || x.kind === 'legacy');
  if (unknown.length) explainSkipped(unknown, { title: 'The toolkit', accept: HOME_ACCEPT });
  if (office) {
    const [kind, toolId] = office;
    go(toolId);
    await addFilesNow(items.filter((x) => TOOL[toolId].accept.includes(x.kind)).map((x) => x.f), toolId);
    if (items.some((x) => x.kind && x.kind !== kind && !(toolId === 'xls2pdf' && (x.kind === 'xlsx' || x.kind === 'csv')) && x.kind !== 'legacy')) toast('Other files were left out. Drop them on the home screen again to pick a tool.');
    return;
  }
  const pdfs = by('pdf'), imgs = by('image');
  if (!pdfs.length && imgs.length) { go('images'); await addFilesNow(imgs.map((x) => x.f), 'images'); return; }
  if (pdfs.length && imgs.length) { go('merge'); await addFilesNow([...pdfs, ...imgs].map((x) => x.f), 'merge'); return; }
  if (!pdfs.length) return;
  const srcs = await openSources(pdfs);
  if (!srcs.length) return;
  S.home.pending = srcs;
  render();
}
function chooseTool(toolId) {
  const tool = TOOL[toolId];
  const srcs = S.home.pending.filter((s) => tool.accept.includes(s.kind));
  S.home.pending = [];
  go(toolId);
  const list = tool.multi ? srcs : srcs.slice(0, 1);
  if (!tool.multi && srcs.length > 1) toast(`${tool.title} works on one file at a time, so it's using “${srcs[0].name}”.`);
  for (const s of list) tool.attach(s);
  render();
}

/* ---------- Common view pieces ---------- */
const DZ_ART = '<svg viewBox="0 0 168 118" aria-hidden="true"><defs><filter id="dzs" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#10141a" flood-opacity=".2"/></filter></defs>'
  + '<rect x="34" y="20" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)" transform="rotate(-10 63 58)"/>'
  + '<rect x="78" y="18" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)" transform="rotate(9 107 56)"/>'
  + '<rect x="55" y="12" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)"/>'
  + '<path d="M64 28h40M64 35h33M64 42h40M64 49h28M64 56h40M64 63h20" stroke="#D3D9E2" stroke-width="2.6" stroke-linecap="round"/>'
  + '<circle cx="112" cy="86" r="15" style="fill:var(--ink)"/><path d="M112 79v14M105 86h14" style="stroke:var(--on-ink)" stroke-width="2.8" stroke-linecap="round"/></svg>';
const KIND_WORDS = { pdf: 'PDFs', image: 'images', docx: 'Word files', pptx: 'PowerPoint files', xlsx: 'Excel files', csv: 'CSV files' };
function dropZone(tool, extra) {
  const kinds = tool.accept;
  let what;
  if (kinds.includes('pdf') && kinds.includes('image')) what = 'PDFs or images';
  else if (kinds.length === 1 && kinds[0] === 'pdf') what = tool.multi ? 'PDFs' : 'a PDF';
  else if (kinds.length === 1 && kinds[0] === 'image') what = 'images';
  else what = kinds.filter((k) => k !== 'csv').map((k) => KIND_WORDS[k]).join(' or ');
  return h('div', { class: 'dropzone', onclick: (e) => { if (!e.target.closest('button, a, input')) openPicker(); } },
    h('div', { class: 'dz-art', html: DZ_ART }),
    h('h2', null, `Drop ${what} here`),
    h('p', null, tool.dz),
    h('button', { type: 'button', class: 'btn primary', onclick: openPicker }, tool.multi ? 'Choose files…' : 'Choose a file…'),
    h('p', { class: 'dz-kbd' }, 'or press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O')),
    extra || null);
}
function lockBadge(src) {
  if (!willFlatten(src)) return null;
  const title = src.encrypted
    ? "This PDF is locked against editing, so its pages will be saved as images and the text won't be selectable. To keep the text, open it in Preview and use File › Print › Save as PDF first."
    : 'This PDF has structural problems, so its pages will be saved as images.';
  return h('span', { class: 'badge', title }, ico(src.encrypted ? 'lock' : 'alert', 'b-ico'), src.encrypted ? 'Locked' : 'Damaged');
}
function describe(src) {
  if (src.kind === 'pdf') return `${plural(src.pages, 'page')}, ${fmtSize(src.size)}`;
  if (src.kind === 'image') return `${src.w} × ${src.h}, ${fmtSize(src.size)}`;
  return fmtSize(src.size);
}
function fileTile(item, src, actions, opts = {}) {
  const visual = src.kind === 'pdf' || src.kind === 'image' ? sheet(src, 0, { rot: item.rot, stack: src.kind === 'pdf' && src.pages > 1 }) : fileSheet(src.kind);
  return h('div', { class: 'tile' + (opts.static ? ' static' : ''), 'data-key': item.key, tabindex: '0' },
    h('div', { class: 'slot' }, visual, lockBadge(src), h('div', { class: 'tile-actions' }, actions)),
    h('div', { class: 'tile-label', title: src.name }, src.name),
    h('div', { class: 'tile-sub' }, opts.sub || describe(src)));
}
function makeSortable(el, list, onChange, draggable = '.tile') {
  let before = null;
  Sortable.create(el, {
    animation: 170,
    forceFallback: true,
    fallbackOnBody: true,
    fallbackTolerance: 4,
    draggable,
    filter: '.tile-btn, .icon-btn, input, button',
    preventOnFilter: false,
    ghostClass: 'drag-ghost',
    onStart: () => { before = list.map((x) => x.key).join(); },
    onEnd: () => {
      const keys = unique([...el.querySelectorAll(`:scope > [data-key]`)].map((t) => t.dataset.key));
      if (keys.join() === before) return;
      const byKey = new Map(list.map((x) => [x.key, x]));
      const next = keys.map((k) => byKey.get(k)).filter(Boolean);
      if (onChange) onChange();
      list.splice(0, list.length, ...next);
      render();
    },
  });
}
const addMoreBtn = (label = 'Add files') => button(label, 'plus', openPicker);
const clearBtn = (fn) => button('Clear', null, () => { fn(); render(); }, 'btn quiet');
const PAGE_SIZE_OPTS = [['letter', 'Letter'], ['a4', 'A4'], ['legal', 'Legal'], ['fit', 'Fit image']];
const setImgOpt = (key) => (v) => { S.imgOpts[key] = v; savePrefs(); render(); };

/* ---------- Home ---------- */
function homeView() {
  const pending = S.home.pending.filter((s) => sources.has(s.id));
  const choosing = pending.length > 0;
  const hero = choosing
    ? h('section', { class: 'hero choosing' },
      h('div', { class: 'hero-text' },
        h('h1', null, pending.length === 1 ? `What should happen to “${pending[0].name}”?` : `What should happen to these ${pending.length} PDFs?`),
        h('p', null, pending.map((s) => `${s.name} (${plural(s.pages, 'page')})`).join(', ')),
        h('div', { class: 'hero-actions' }, button('Cancel', null, () => { S.home.pending = []; render(); }, 'btn'))))
    : h('section', { class: 'hero', onclick: (e) => { if (!e.target.closest('button, a')) openPicker(); } },
      h('div', { class: 'hero-art', html: DZ_ART }),
      h('div', { class: 'hero-text' },
        h('h1', null, 'Drop a file to get started'),
        h('p', null, 'PDFs, Word, PowerPoint and Excel files, or photos. Everything happens here on your Mac. Nothing gets uploaded.'),
        h('div', { class: 'hero-actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: openPicker }, 'Choose files…'),
          h('span', { class: 'dz-kbd' }, 'or press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O')))));
  const sections = GROUPS.map((g) => {
    const tools = orderedTools().filter((t) => t.group === g.id);
    const list = tools.map((t) => {
      const ok = !choosing || t.accept.includes('pdf');
      return h('button', {
        type: 'button',
        class: 'tool-card' + (ok ? '' : ' off'),
        disabled: !ok,
        'data-tool': t.id,
        onclick: () => (choosing ? chooseTool(t.id) : go(t.id)),
      }, toolIcon(t, true), h('span', { class: 'tc-text' }, h('span', { class: 'tc-name' }, t.name), h('span', { class: 'tc-desc' }, t.blurb || t.desc)));
    });
    return h('section', { class: 'tool-group', 'data-group': g.id }, h('h2', null, g.name), h('div', { class: 'tool-list' }, list));
  });
  // Four columns: Organize | Edit & sign + Optimize | Convert to PDF | Convert from PDF
  const colOf = { organize: 0, edit: 1, optimize: 1, topdf: 2, frompdf: 3 };
  const cols = [0, 1, 2, 3].map(() => h('div', { class: 'dir-col' }));
  GROUPS.forEach((g, i) => cols[colOf[g.id]].append(sections[i]));
  return {
    content: h('div', { class: 'home' }, hero, h('div', { class: 'directory' + (choosing ? ' choosing' : '') }, cols),
      h('p', { class: 'home-foot' }, 'Tip: in any tool, press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O'), ' to add files, or just drag them in.')),
  };
}

/* ---------- Garbage collection ---------- */
/* Frees files that no tool uses any more, so long sessions with big scans stay quick. */
function collectGarbage() {
  const live = new Set(S.home.pending.map((s) => s.id));
  for (const t of TOOLS) if (t.live) for (const id of t.live()) live.add(id);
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
const itemsLive = (items) => items.map((it) => it.srcId);

/* ---------- Render ---------- */
let lastTool = null;
function render() {
  const t = TOOL[S.tool];
  for (const b of $$('.nav-item')) {
    const on = b.dataset.tool === S.tool;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (lastTool && lastTool !== S.tool && TOOL[lastTool] && TOOL[lastTool].leave) TOOL[lastTool].leave();
  const v = t ? t.view() : homeView();
  const main = $('.main');
  main.dataset.tool = S.tool;
  main.className = 'main' + (v.layout ? ` layout-${v.layout}` : '');
  const head = $('#tool-head');
  if (t) {
    head.hidden = false;
    head.replaceChildren(
      h('div', { class: 'head-text' },
        h('div', { class: 'head-title' }, toolIcon(t, true), h('h1', null, t.title)),
        h('p', null, t.desc)),
      h('div', { class: 'head-actions' }, v.actions || []));
  } else {
    head.hidden = true;
    head.replaceChildren();
  }
  const tb = $('#toolbar');
  tb.replaceChildren(...(v.toolbar ? [v.toolbar] : []));
  tb.hidden = !v.toolbar;
  const content = $('#content');
  const keep = content.dataset.tool === S.tool ? content.scrollTop : 0;
  content.replaceChildren(v.content);
  content.dataset.tool = S.tool;
  content.scrollTop = keep;
  const barEl = $('#bar');
  barEl.replaceChildren(...(v.bar ? [v.bar] : []));
  barEl.hidden = !v.bar;
  $('#drop-target').textContent = t ? t.title : 'the toolkit';
  $('#mobile-title').textContent = t ? t.name : 'All tools';
  document.title = t ? `${t.title} – PDF Toolkit` : 'PDF Toolkit';
  configureInput();
  collectGarbage();
  if (v.after) v.after();
  lastTool = S.tool;
}

/* ---------- Start ---------- */
function buildNav() {
  const nav = $('#nav');
  nav.append(h('button', { type: 'button', class: 'nav-item home-item', 'data-tool': 'home', onclick: () => go('home') }, ico('home'), h('span', null, 'All tools')));
  for (const g of GROUPS) {
    nav.append(h('div', { class: 'nav-group' }, g.name));
    for (const t of orderedTools().filter((x) => x.group === g.id)) {
      nav.append(h('button', { type: 'button', class: 'nav-item', 'data-tool': t.id, onclick: () => go(t.id) }, toolIcon(t), h('span', null, t.name)));
    }
  }
}
function init() {
  loadPrefs();
  buildNav();
  routeFromHash();
  window.addEventListener('popstate', () => { routeFromHash(); render(); });
  fileInput().addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) addFiles(files);
  });
  $('#mobile-home').addEventListener('click', () => go('home'));

  const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let depth = 0;
  const overlay = $('#drop-overlay');
  const accepts = () => !TOOL[S.tool] || TOOL[S.tool].accept.length > 0;
  const showOverlay = (on) => { overlay.hidden = !on || !accepts(); document.body.classList.toggle('dragging', on); };
  let dragWatch = null;
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); if (++depth === 1) showOverlay(true); });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; if (--depth <= 0) { depth = 0; showOverlay(false); } });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = accepts() ? 'copy' : 'none';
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
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable)) return;
    const files = [...((e.clipboardData && e.clipboardData.files) || [])];
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  });
  window.addEventListener('keydown', (e) => {
    if (document.querySelector('.modal')) return;
    const mod = e.metaKey || e.ctrlKey;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
    const t = TOOL[S.tool];
    if (t && t.onKey && t.onKey(e, { mod, typing })) return;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openPicker(); }
  });
  window.addEventListener('beforeunload', (e) => {
    // Unsaved edits would be lost on reload.
    if (TOOLS.some((t) => t.dirty && t.dirty())) { e.preventDefault(); e.returnValue = ''; }
  });
  $('#stamp').addEventListener('click', () => {
    toast('This page is sealed off from the internet: its security settings block every connection except the scan helper on this Mac, if you start it. Your files are read and saved by your browser, right here. Try it with Wi‑Fi turned off.', 'info', 11000);
  });
  render();
}

/* ===== 20-merge-images-organize.js ===== */
/* ---------- Merge PDF ---------- */
defineTool({
  id: 'merge', group: 'organize', order: 1, icon: 'merge',
  name: 'Merge PDF', title: 'Merge PDF',
  desc: 'Combine PDFs and images into one PDF. Drag files to change the order.',
  blurb: 'Combine PDFs and photos into one file, in any order.',
  accept: ['pdf', 'image'], multi: true, dz: 'Add two or more files. Photos become pages too.',
  state: { items: [] },
  attach(src) { this.state.items.push({ key: uid(), srcId: src.id, rot: 0 }); },
  live() { return itemsLive(this.state.items); },
  view() {
    const st = this.state;
    if (!st.items.length) return { content: dropZone(this) };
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
      hint(st.items.length > 1 ? 'Drag to reorder. Point at a file to rotate or remove it.' : 'Add at least one more file.')];
    return {
      actions: [addMoreBtn(), button('Sort by name', 'sort', () => sortByName(st), 'btn quiet'), clearBtn(() => { st.items = []; })],
      content: grid,
      bar: bar(left, [summary(`${plural(st.items.length, 'file')}, ${plural(pages, 'page')}`), primary('Merge PDF', () => this.run(), st.items.length < 2, st.items.length < 2 ? 'Add at least 2 files' : null)]),
    };
  },
  async run() {
    const st = this.state;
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
  },
});
function removeItem(st, key) {
  st.items = st.items.filter((x) => x.key !== key);
  if (st.results) delete st.results[key];
  render();
}
function sortByName(st) {
  st.items.sort((a, b) => sources.get(a.srcId).name.localeCompare(sources.get(b.srcId).name, undefined, { numeric: true, sensitivity: 'base' }));
  render();
}

/* ---------- JPG to PDF ---------- */
defineTool({
  id: 'images', group: 'topdf', order: 1, chip: ['image', 'pdf'],
  name: 'JPG to PDF', title: 'JPG to PDF',
  desc: 'Turn photos, scans and screenshots (JPG, PNG, HEIC and more) into one PDF.',
  blurb: 'Photos, screenshots and scans into a PDF.',
  accept: ['image'], multi: true, dz: 'JPG, PNG, HEIC, WebP and more. You can also paste a screenshot.',
  state: { items: [] },
  attach(src) { this.state.items.push({ key: uid(), srcId: src.id, rot: 0 }); },
  live() { return itemsLive(this.state.items); },
  view() {
    const st = this.state;
    if (!st.items.length) return { content: dropZone(this) };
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
      bar: bar(left, [summary(plural(st.items.length, 'image')), primary('Create PDF', () => this.run())]),
    };
  },
  async run() {
    const st = this.state;
    const first = sources.get(st.items[0].srcId);
    const refs = st.items.map((it) => ({ srcId: it.srcId, index: 0, rot: it.rot }));
    await runJob('Creating PDF', async (b) => {
      const doc = await buildDoc(refs, S.imgOpts, b);
      const name = st.items.length === 1 ? `${baseName(first.name)}.pdf` : `${baseName(first.name)} (${st.items.length} images).pdf`;
      download(await saveDoc(doc, b), name);
    });
  },
});

/* ---------- Organize pages ---------- */
defineTool({
  id: 'organize', group: 'organize', order: 3, icon: 'organize',
  name: 'Organize pages', title: 'Organize pages',
  desc: 'Reorder, rotate or delete pages. Add more PDFs to mix their pages together.',
  blurb: 'Reorder, rotate and delete pages, or mix pages from several PDFs.',
  accept: ['pdf'], multi: true, dz: 'Every page shows up here so you can rearrange it.',
  state: { pages: [], history: [], future: [], baseSrc: null, dirty: false },
  attach(src) {
    const st = this.state;
    this.push();
    if (!st.pages.length) st.baseSrc = src.id;
    for (let i = 0; i < src.pages; i++) st.pages.push({ key: uid(), srcId: src.id, index: i, rot: 0 });
  },
  live() {
    const st = this.state;
    return [...st.pages.map((p) => p.srcId), ...st.history.flat().map((p) => p.srcId), ...st.future.flat().map((p) => p.srcId)];
  },
  dirty() { return this.state.dirty && this.state.pages.length > 0; },
  push() {
    const st = this.state;
    st.history.push(st.pages.map((p) => ({ ...p })));
    if (st.history.length > 80) st.history.shift();
    st.future = [];
    st.dirty = true;
    if (this._undo) this._undo.disabled = false;
  },
  undo() {
    const st = this.state;
    if (!st.history.length) return;
    st.future.push(st.pages.map((p) => ({ ...p })));
    st.pages = st.history.pop();
    render();
  },
  redo() {
    const st = this.state;
    if (!st.future.length) return;
    st.history.push(st.pages.map((p) => ({ ...p })));
    st.pages = st.future.pop();
    render();
  },
  onKey(e, { mod, typing }) {
    if (!mod || typing || e.key.toLowerCase() !== 'z') return false;
    e.preventDefault();
    if (e.shiftKey) this.redo(); else this.undo();
    return true;
  },
  view() {
    const st = this.state;
    this._undo = null;
    if (!st.pages.length) return { content: dropZone(this) };
    const multi = new Set(st.pages.map((p) => p.srcId)).size > 1;
    const grid = h('div', { class: 'grid pages' }, st.pages.map((p, i) => {
      const src = sources.get(p.srcId);
      let tile = null;
      tile = h('div', { class: 'tile', 'data-key': p.key, tabindex: '0' },
        h('div', { class: 'slot' }, sheet(src, p.index, { rot: p.rot }), lockBadge(src), h('div', { class: 'tile-actions' },
          tileBtn('rotl', 'Rotate left', () => { this.push(); p.rot = norm(p.rot - 90); turnSheet(tile, -90); }),
          tileBtn('rotr', 'Rotate right', () => { this.push(); p.rot = norm(p.rot + 90); turnSheet(tile, 90); }),
          tileBtn('trash', 'Delete page', () => { this.push(); st.pages = st.pages.filter((x) => x !== p); render(); }, 'danger'))),
        h('div', { class: 'tile-label' }, `${i + 1}`),
        multi ? h('div', { class: 'tile-sub', title: src.name }, `${src.name}, p. ${p.index + 1}`) : null);
      return tile;
    }));
    makeSortable(grid, st.pages, () => this.push());
    const undoBtn = button('Undo', 'undo', () => this.undo());
    undoBtn.disabled = !st.history.length;
    undoBtn.title = 'Undo (⌘Z)';
    this._undo = undoBtn;
    const first = sources.get(st.baseSrc) || sources.get(st.pages[0].srcId);
    return {
      actions: [addMoreBtn('Add PDF'), button('Rotate all', 'rotr', () => { this.push(); st.pages.forEach((p) => { p.rot = norm(p.rot + 90); }); render(); }), undoBtn, clearBtn(() => { st.pages = []; st.history = []; st.future = []; st.dirty = false; })],
      content: grid,
      bar: bar([hint('Drag pages to reorder. Point at a page to rotate or delete it.')],
        [summary(plural(st.pages.length, 'page')), primary('Save PDF', () => this.run(first))]),
    };
  },
  async run(first) {
    const refs = this.state.pages.map((p) => ({ srcId: p.srcId, index: p.index, rot: p.rot }));
    await runJob('Saving', async (b) => {
      const doc = await buildDoc(refs, null, b);
      download(await saveDoc(doc, b), `${baseName(first.name)} (edited).pdf`);
      this.state.dirty = false;
    });
  },
});

/* ===== 23-split.js ===== */
/* ---------- Split, extract and delete pages ---------- */
const SPLIT_MODES = [['extract', 'Extract', 'Pick the pages to keep'], ['delete', 'Delete', 'Pick the pages to remove'], ['each', 'Every page', 'One PDF per page'], ['ranges', 'Ranges', 'Split by page ranges'], ['every', 'Every N', 'Split every few pages']];
defineTool({
  id: 'split', group: 'organize', order: 2, icon: 'split',
  name: 'Split & delete', title: 'Split, extract or delete pages',
  desc: 'Pull out the pages you need, delete the ones you don’t, or break a PDF into smaller files.',
  blurb: 'Extract pages, delete pages, or split one PDF into many.',
  accept: ['pdf'], multi: false, dz: 'Choose one PDF. Every page appears so you can pick or delete.',
  state: { srcId: null, mode: 'extract', text: '', delText: '', every: 2 },
  attach(src) { const st = this.state; st.srcId = src.id; st.text = ''; st.delText = ''; },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  plan(n) {
    const st = this.state;
    if (st.mode === 'each') return { files: Array.from({ length: n }, (_, i) => [i]) };
    if (st.mode === 'every') {
      const k = Math.max(1, Math.floor(Number(st.every) || 1));
      const files = [];
      for (let i = 0; i < n; i += k) files.push(Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j));
      return { files };
    }
    if (st.mode === 'delete') {
      const { groups, error } = parseRanges(st.delText, n);
      if (error) return { files: [], error };
      const del = new Set(groups.flat());
      const keep = Array.from({ length: n }, (_, i) => i).filter((i) => !del.has(i));
      if (del.size && !keep.length) return { files: [], error: 'That would delete every page.', del };
      return { files: del.size ? [keep] : [], del };
    }
    const { groups, error } = parseRanges(st.text, n);
    if (error) return { files: [], error };
    if (st.mode === 'extract') return { files: groups.length ? [unique(groups.flat())] : [] };
    return { files: groups };
  },
  view() {
    const st = this.state;
    const src = st.srcId && sources.get(st.srcId);
    if (!src) return { content: dropZone(this) };
    const n = src.pages;
    const tiles = [];
    const grid = h('div', { class: 'grid pages' });
    const isDel = () => st.mode === 'delete';
    for (let i = 0; i < n; i++) {
      const delBtn = tileBtn('trash', 'Delete this page', () => toggleDelete(i), 'danger');
      const tile = h('div', {
        class: 'tile static', tabindex: '0', 'data-page': i + 1,
        onclick: () => (isDel() ? toggleDelete(i) : togglePick(i)),
        onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (isDel()) toggleDelete(i); else togglePick(i); } if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); toggleDelete(i); } },
      },
      h('div', { class: 'slot' }, sheet(src, i), h('span', { class: 'check-dot', html: ICON.check }), h('span', { class: 'del-mark', html: ICON.trash }), h('span', { class: 'chip', hidden: true }), h('div', { class: 'tile-actions' }, delBtn)),
      h('div', { class: 'tile-label' }, `${i + 1}`));
      tile._del = delBtn;
      tiles.push(tile);
      grid.append(tile);
    }
    const textInput = h('input', { type: 'text', class: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pages' });
    textInput.value = isDel() ? st.delText : st.text;
    textInput.placeholder = st.mode === 'ranges' ? 'e.g. 1-3, 4-8, 9' : isDel() ? 'e.g. 2, 5-6' : 'e.g. 1-3, 5';
    textInput.addEventListener('input', () => { if (isDel()) st.delText = textInput.value; else st.text = textInput.value; update(); });
    const everyInput = h('input', { type: 'number', class: 'num', min: '1', max: String(n), value: String(st.every), 'aria-label': 'Pages per file' });
    everyInput.addEventListener('input', () => { st.every = everyInput.value; update(); });
    const err = h('span', { class: 'field-error' });
    const sum = summary('');
    const goBtn = primary(st.mode === 'extract' ? 'Extract pages' : isDel() ? 'Delete pages' : 'Split PDF', () => this.run(src));
    const setsFrom = (text) => new Set(parseRanges(text, n).groups.flat());
    function togglePick(i) {
      if (st.mode !== 'extract') {
        st.mode = 'extract';
        st.text = String(i + 1);
        render();
        return;
      }
      const set = setsFrom(st.text);
      if (set.has(i)) set.delete(i); else set.add(i);
      st.text = rangeText([...set].sort((a, b) => a - b));
      textInput.value = st.text;
      update();
    }
    function toggleDelete(i) {
      const set = setsFrom(st.delText);
      if (set.has(i)) set.delete(i); else set.add(i);
      st.delText = rangeText([...set].sort((a, b) => a - b));
      if (st.mode !== 'delete') { st.mode = 'delete'; render(); return; }
      textInput.value = st.delText;
      update();
    }
    const update = () => {
      const plan = this.plan(n);
      const fileOf = new Map();
      plan.files.forEach((f, k) => f.forEach((i) => { if (!fileOf.has(i)) fileOf.set(i, k); }));
      const picking = st.mode === 'extract' || st.mode === 'ranges';
      const del = plan.del || (isDel() ? setsFrom(st.delText) : new Set());
      tiles.forEach((t, i) => {
        const inPlan = fileOf.has(i);
        t.classList.toggle('selected', st.mode === 'extract' && inPlan);
        t.classList.toggle('dim', picking && plan.files.length > 0 && !inPlan);
        t.classList.toggle('deleted', isDel() && del.has(i));
        t._del.setAttribute('aria-label', isDel() && del.has(i) ? 'Keep this page' : 'Delete this page');
        t._del.title = t._del.getAttribute('aria-label');
        t._del.innerHTML = isDel() && del.has(i) ? ICON.restore : ICON.trash;
        const chip = t.querySelector('.chip');
        const showChip = (st.mode === 'ranges' || st.mode === 'every') && inPlan && plan.files.length > 1;
        chip.hidden = !showChip;
        chip.textContent = showChip ? `File ${fileOf.get(i) + 1}` : '';
      });
      err.textContent = plan.error || '';
      const count = plan.files.length;
      if (plan.error) sum.textContent = '';
      else if (isDel()) sum.textContent = del.size ? `Deletes ${plural(del.size, 'page')}, keeps ${n - del.size}` : 'Click pages to delete them';
      else if (!count) sum.textContent = st.mode === 'extract' ? 'Click pages to pick them' : 'Type the page ranges';
      else if (st.mode === 'extract') sum.textContent = `1 PDF with ${plural(plan.files[0].length, 'page')}`;
      else sum.textContent = count === 1 ? `1 PDF with ${plural(plan.files[0].length, 'page')}` : `${count} PDFs in a ZIP file`;
      goBtn.disabled = !!plan.error || !count;
    };
    const left = [seg(SPLIT_MODES, st.mode, (v) => { st.mode = v; render(); }, 'Split mode')];
    if (st.mode === 'extract' || isDel()) {
      left.push(field(isDel() ? 'Delete' : 'Pages', textInput));
      if (st.mode === 'extract') left.push(button('All', null, () => { st.text = n > 1 ? `1-${n}` : '1'; render(); }, 'btn quiet small'));
      left.push(button('None', null, () => { if (isDel()) st.delText = ''; else st.text = ''; render(); }, 'btn quiet small'));
    } else if (st.mode === 'ranges') {
      left.push(field('Ranges', textInput));
    } else if (st.mode === 'every') {
      left.push(field('Pages per file', everyInput));
    }
    left.push(err);
    update();
    const tip = isDel() ? 'Click pages to delete them, then save the rest.' : st.mode === 'extract' ? 'Click pages to pick them. The trash button deletes a page instead.' : '';
    return {
      actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; st.text = ''; st.delText = ''; })],
      content: h('div', null, h('p', { class: 'hint', style: 'margin:0 0 14px' }, `“${src.name}”, ${describe(src)}`, tip ? `. ${tip}` : ''), grid),
      bar: bar(left, [sum, goBtn]),
    };
  },
  async run(src) {
    const st = this.state;
    const plan = this.plan(src.pages);
    if (plan.error || !plan.files.length) return;
    const base = baseName(src.name);
    const digits = Math.max(2, String(src.pages).length);
    const refsFor = (idx) => idx.map((i) => ({ srcId: src.id, index: i, rot: 0 }));
    if (st.mode === 'extract' || st.mode === 'delete') {
      const idx = plan.files[0];
      let name;
      if (st.mode === 'delete') name = `${base} (${plural(plan.del.size, 'page')} deleted).pdf`;
      else {
        const sorted = [...idx].sort((a, b) => a - b);
        const label = sorted.join() === idx.join() ? rangeText(sorted) : '';
        name = label && label.length <= 36 ? `${base} (${idx.length === 1 ? 'page' : 'pages'} ${label}).pdf` : `${base} (selected pages).pdf`;
      }
      await runJob(st.mode === 'delete' ? 'Deleting pages' : 'Extracting pages', async (b) => {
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
  },
});

/* ===== 24-rotate.js ===== */
/* ---------- Rotate PDF ---------- */
defineTool({
  id: 'rotate', group: 'organize', order: 4, icon: 'rotate',
  name: 'Rotate PDF', title: 'Rotate PDF',
  desc: 'Turn whole PDFs or single pages. Click a page to turn it a quarter turn.',
  blurb: 'Turn every page, or just the sideways ones.',
  accept: ['pdf'], multi: true, dz: 'Click any page to turn it. Use the buttons to turn everything at once.',
  state: { files: [] },
  attach(src) { this.state.files.push({ key: uid(), srcId: src.id, rots: new Array(src.pages).fill(0) }); },
  live() { return this.state.files.map((f) => f.srcId); },
  turnAll(delta, file) {
    for (const f of file ? [file] : this.state.files) f.rots = f.rots.map((r) => norm(r + delta));
    render();
  },
  view() {
    const st = this.state;
    if (!st.files.length) return { content: dropZone(this) };
    const sections = st.files.map((f) => {
      const src = sources.get(f.srcId);
      const grid = h('div', { class: 'grid pages' });
      f.rots.forEach((rot, i) => {
        let tile = null;
        const turn = (d) => { f.rots[i] = norm(f.rots[i] + d); turnSheet(tile, d); updateSummary(); };
        tile = h('div', {
          class: 'tile static rot-tile', tabindex: '0', title: 'Click to turn this page',
          onclick: (e) => { if (!e.target.closest('.tile-btn')) turn(90); },
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn(90); } if (e.key === 'ArrowLeft') turn(-90); if (e.key === 'ArrowRight') turn(90); },
        },
        h('div', { class: 'slot' }, sheet(src, i, { rot }), lockBadge(src), h('div', { class: 'tile-actions' },
          tileBtn('rotl', 'Turn left', () => turn(-90)),
          tileBtn('rotr', 'Turn right', () => turn(90)))),
        h('div', { class: 'tile-label' }, `${i + 1}`));
        grid.append(tile);
      });
      const head = st.files.length > 1 ? h('div', { class: 'file-head' },
        h('div', null, h('strong', null, src.name), h('span', { class: 'hint' }, ` ${describe(src)}`)),
        h('div', { class: 'file-head-actions' },
          button('Left', 'rotl', () => this.turnAll(-90, f), 'btn small'),
          button('Right', 'rotr', () => this.turnAll(90, f), 'btn small'),
          iconBtn('x', 'Remove this file', () => { st.files = st.files.filter((x) => x !== f); render(); }))) : null;
      return h('section', { class: 'file-section' }, head, grid);
    });
    const sum = summary('');
    const updateSummary = () => {
      const turned = st.files.reduce((n, f) => n + f.rots.filter((r) => r).length, 0);
      const total = st.files.reduce((n, f) => n + f.rots.length, 0);
      sum.textContent = turned ? `${plural(turned, 'page')} turned of ${total}` : `${plural(total, 'page')}, none turned yet`;
    };
    updateSummary();
    return {
      actions: [addMoreBtn(), clearBtn(() => { st.files = []; })],
      content: h('div', null, st.files.length === 1 ? h('p', { class: 'hint', style: 'margin:0 0 14px' }, `“${sources.get(st.files[0].srcId).name}”, ${describe(sources.get(st.files[0].srcId))}`) : null, sections),
      bar: bar([
        h('div', { class: 'btn-row' },
          button('Turn all left', 'rotl', () => this.turnAll(-90)),
          button('Turn all right', 'rotr', () => this.turnAll(90)),
          button('Reset', null, () => { st.files.forEach((f) => { f.rots = f.rots.map(() => 0); }); render(); }, 'btn quiet')),
      ], [sum, primary(st.files.length > 1 ? 'Save PDFs' : 'Save PDF', () => this.run())]),
    };
  },
  async run() {
    const st = this.state;
    await runJob('Rotating', async (b) => {
      const files = [];
      let k = 0;
      for (const f of st.files) {
        const src = sources.get(f.srcId);
        const doc = await buildDoc(f.rots.map((rot, i) => ({ srcId: src.id, index: i, rot })), null, st.files.length === 1 ? b : null);
        files.push({ name: `${baseName(src.name)} (rotated).pdf`, data: await doc.save({ useObjectStreams: true, addDefaultPage: false }) });
        if (st.files.length > 1) await b.update(++k, st.files.length, `Saving file ${k} of ${st.files.length}`);
      }
      if (files.length === 1) download(files[0].data, files[0].name);
      else download(await makeZip(files), 'Rotated PDFs.zip');
    });
  },
});

/* ===== 25-crop.js ===== */
/* ---------- Crop PDF ---------- */
const FULL = { x0: 0, y0: 0, x1: 1, y1: 1 };
const isFull = (r) => !r || (r.x0 <= 0.0005 && r.y0 <= 0.0005 && r.x1 >= 0.9995 && r.y1 >= 0.9995);
function applyCrop(page, rect) {
  if (isFull(rect)) return;
  const { m, width, height } = viewMatrix(page);
  const pts = [[rect.x0 * width, rect.y0 * height], [rect.x1 * width, rect.y0 * height], [rect.x0 * width, rect.y1 * height], [rect.x1 * width, rect.y1 * height]].map(([x, y]) => applyM(m, x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, hgt = Math.max(...ys) - y;
  page.setCropBox(x, y, w, hgt);
  page.setMediaBox(x, y, w, hgt);
  for (const box of ['TrimBox', 'BleedBox', 'ArtBox']) if (page.node.get(N(box))) page.node.set(N(box), page.doc.context.obj([x, y, x + w, y + hgt]));
}
/* Finds the area of a page that has ink on it, as fractions of the page. */
async function contentBounds(src, index) {
  const { canvas } = await renderPdfPage(src, index, { maxSide: 600 });
  const w = canvas.width, hgt = canvas.height;
  const d = canvas.getContext('2d').getImageData(0, 0, w, hgt).data;
  let x0 = w, y0 = hgt, x1 = -1, y1 = -1;
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i] < 238 || d[i + 1] < 238 || d[i + 2] < 238) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  freeCanvas(canvas);
  if (x1 < 0) return null;
  const padX = 0.02, padY = 0.02 * (w / hgt);
  return { x0: clamp(x0 / w - padX, 0, 1), y0: clamp(y0 / hgt - padY, 0, 1), x1: clamp((x1 + 1) / w + padX, 0, 1), y1: clamp((y1 + 1) / hgt + padY, 0, 1) };
}
const fmtLen = (pt) => `${(pt / 72).toFixed(pt / 72 >= 10 ? 1 : 2).replace(/\.?0+$/, '')} in`;

defineTool({
  id: 'crop', group: 'organize', order: 5, icon: 'crop',
  name: 'Crop PDF', title: 'Crop PDF',
  desc: 'Trim the edges of pages. Drag the frame, or let the toolkit find the white margins.',
  blurb: 'Trim margins or cut pages down to the part you need.',
  accept: ['pdf'], multi: false, dz: 'Choose one PDF. You can crop every page the same way, or each page on its own.',
  state: { srcId: null, page: 0, mode: 'all', all: { ...FULL }, per: {} },
  attach(src) { Object.assign(this.state, { srcId: src.id, page: 0, all: { ...FULL }, per: {} }); },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  rect(i) { const st = this.state; return st.mode === 'all' ? st.all : (st.per[i] || FULL); },
  setRect(i, r) { const st = this.state; if (st.mode === 'all') st.all = r; else st.per[i] = r; },
  view() {
    const st = this.state;
    const src = st.srcId && sources.get(st.srcId);
    if (!src) return { content: dropZone(this) };
    st.page = clamp(st.page, 0, src.pages - 1);
    const i = st.page;
    const img = h('img', { class: 'crop-img', alt: `Page ${i + 1}`, draggable: 'false' });
    getThumb(src, i, 1400).then((url) => { img.src = url; }).catch(() => {});
    const shades = ['t', 'b', 'l', 'r'].map((k) => h('div', { class: `crop-shade s-${k}`, 'data-h': 'new' }));
    const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((k) => h('div', { class: `crop-handle h-${k}`, 'data-h': k }));
    const frame = h('div', { class: 'crop-frame', 'data-h': 'move' }, handles);
    const overlay = h('div', { class: 'crop-overlay' }, shades, frame);
    const wrap = h('div', { class: 'crop-wrap' }, img, overlay);
    const readout = h('p', { class: 'crop-readout' });
    let dims = null;
    pageSize(src, i).then((d) => { dims = { w: d.w, h: d.h }; paint(this.rect(i)); }).catch(() => {});
    const paint = (r) => {
      const pct = (v) => `${(v * 100).toFixed(3)}%`;
      Object.assign(frame.style, { left: pct(r.x0), top: pct(r.y0), width: pct(r.x1 - r.x0), height: pct(r.y1 - r.y0) });
      Object.assign(shades[0].style, { left: '0', top: '0', right: '0', height: pct(r.y0) });
      Object.assign(shades[1].style, { left: '0', bottom: '0', right: '0', height: pct(1 - r.y1) });
      Object.assign(shades[2].style, { left: '0', top: pct(r.y0), width: pct(r.x0), height: pct(r.y1 - r.y0) });
      Object.assign(shades[3].style, { right: '0', top: pct(r.y0), width: pct(1 - r.x1), height: pct(r.y1 - r.y0) });
      if (dims) {
        readout.textContent = isFull(r)
          ? `Page is ${fmtLen(dims.w)} × ${fmtLen(dims.h)}. Drag the frame's edges to crop.`
          : `Cropped to ${fmtLen((r.x1 - r.x0) * dims.w)} × ${fmtLen((r.y1 - r.y0) * dims.h)} (page is ${fmtLen(dims.w)} × ${fmtLen(dims.h)}).`;
      }
    };
    paint(this.rect(i));
    let drag = null;
    overlay.addEventListener('pointerdown', (e) => {
      const kind = e.target.dataset.h;
      if (!kind) return;
      e.preventDefault();
      const box = overlay.getBoundingClientRect();
      const fx = (e.clientX - box.left) / box.width, fy = (e.clientY - box.top) / box.height;
      drag = { kind, box, fx, fy, r0: { ...this.rect(i) } };
      if (kind === 'new') drag.r0 = { x0: fx, y0: fy, x1: fx, y1: fy };
      overlay.setPointerCapture(e.pointerId);
    });
    overlay.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const fx = clamp((e.clientX - drag.box.left) / drag.box.width, 0, 1), fy = clamp((e.clientY - drag.box.top) / drag.box.height, 0, 1);
      const dx = fx - drag.fx, dy = fy - drag.fy, r = { ...drag.r0 }, min = 0.03;
      const k = drag.kind;
      if (k === 'move') {
        const w = r.x1 - r.x0, hh = r.y1 - r.y0;
        r.x0 = clamp(r.x0 + dx, 0, 1 - w); r.y0 = clamp(r.y0 + dy, 0, 1 - hh);
        r.x1 = r.x0 + w; r.y1 = r.y0 + hh;
      } else if (k === 'new') {
        r.x0 = Math.min(drag.fx, fx); r.x1 = Math.max(drag.fx, fx); r.y0 = Math.min(drag.fy, fy); r.y1 = Math.max(drag.fy, fy);
      } else {
        if (k.includes('w')) r.x0 = clamp(r.x0 + dx, 0, r.x1 - min);
        if (k.includes('e')) r.x1 = clamp(r.x1 + dx, r.x0 + min, 1);
        if (k.includes('n')) r.y0 = clamp(r.y0 + dy, 0, r.y1 - min);
        if (k.includes('s')) r.y1 = clamp(r.y1 + dy, r.y0 + min, 1);
      }
      drag.cur = r;
      paint(r);
    });
    const end = () => {
      if (!drag) return;
      let r = drag.cur;
      if (r && (r.x1 - r.x0 < 0.02 || r.y1 - r.y0 < 0.02)) r = drag.kind === 'new' ? null : drag.r0;
      if (r) this.setRect(i, r);
      drag = null;
      paint(this.rect(i));
      updateStrip();
    };
    overlay.addEventListener('pointerup', end);
    overlay.addEventListener('pointercancel', end);

    const strip = h('div', { class: 'page-strip' });
    const stripTiles = [];
    for (let k = 0; k < src.pages; k++) {
      const t = h('button', { type: 'button', class: 'strip-page' + (k === i ? ' on' : ''), title: `Page ${k + 1}`, onclick: () => { st.page = k; render(); } },
        h('div', { class: 'slot' }, sheet(src, k, { maxSide: 200 })), h('span', null, `${k + 1}`));
      stripTiles.push(t);
      strip.append(t);
    }
    const updateStrip = () => stripTiles.forEach((t, k) => t.classList.toggle('cropped', !isFull(this.rect(k))));
    updateStrip();
    const auto = async () => {
      await runJob('Finding margins', async (b) => {
        if (st.mode === 'all') {
          const n = Math.min(src.pages, 12);
          let u = null;
          for (let k = 0; k < n; k++) {
            const r = await contentBounds(src, k);
            await b.update(k + 1, n, `Checking page ${k + 1} of ${n}`);
            if (!r) continue;
            u = u ? { x0: Math.min(u.x0, r.x0), y0: Math.min(u.y0, r.y0), x1: Math.max(u.x1, r.x1), y1: Math.max(u.y1, r.y1) } : r;
          }
          if (u) st.all = u; else toast('These pages look blank, so there is nothing to crop to.', 'warn');
        } else {
          const r = await contentBounds(src, i);
          if (r) st.per[i] = r; else toast('This page looks blank, so there is nothing to crop to.', 'warn');
        }
      });
    };
    const anyCrop = st.mode === 'all' ? !isFull(st.all) : Object.values(st.per).some((r) => !isFull(r));
    return {
      actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; })],
      content: h('div', { class: 'crop-stage' }, h('div', { class: 'crop-center' }, wrap, readout), src.pages > 1 ? strip : null),
      bar: bar([
        src.pages > 1 ? field('Apply to', seg([['all', 'All pages'], ['page', 'Each page separately']], st.mode, (v) => { st.mode = v; if (v === 'page' && !isFull(st.all)) { for (let k = 0; k < src.pages; k++) if (!st.per[k]) st.per[k] = { ...st.all }; } render(); }, 'Apply crop to')) : null,
        button('Find margins', 'wand', auto, 'btn', 'Crop to the content, leaving a small border'),
        button('Reset', null, () => { if (st.mode === 'all') st.all = { ...FULL }; else delete st.per[i]; render(); }, 'btn quiet'),
      ], [primary('Crop PDF', () => this.run(src), !anyCrop, anyCrop ? null : 'Drag the frame to choose what to keep')]),
    };
  },
  async run(src) {
    await runJob('Cropping', async (b) => {
      const doc = await buildDoc(allRefs(src), null, b);
      doc.getPages().forEach((p, k) => applyCrop(p, this.rect(k)));
      download(await saveDoc(doc, b), `${baseName(src.name)} (cropped).pdf`);
    });
  },
});

/* ===== 26-compress-toimg-numbers.js ===== */
/* ---------- Compress PDF ---------- */
defineTool({
  id: 'compress', group: 'optimize', order: 1, icon: 'compress',
  name: 'Compress PDF', title: 'Compress PDF',
  desc: 'Make PDFs smaller for email and online forms.',
  blurb: 'Shrink big PDFs for email and online forms.',
  accept: ['pdf'], multi: true, dz: 'Scanned documents usually shrink the most.',
  state: { items: [], level: 'balanced', flatten: false, results: {} },
  loadPrefs(p, pick) { this.state.level = pick(p.level, ['light', 'balanced', 'strong'], 'balanced'); this.state.flatten = p.flatten === true; },
  savePrefs() { return { level: this.state.level, flatten: this.state.flatten }; },
  attach(src) { this.state.items.push({ key: uid(), srcId: src.id, rot: 0 }); this.state.results = {}; },
  live() { return itemsLive(this.state.items); },
  view() {
    const st = this.state;
    if (!st.items.length) return { content: dropZone(this) };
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
      bar: bar(left, [summary(`${plural(st.items.length, 'file')}, ${fmtSize(st.items.reduce((t, it) => t + sources.get(it.srcId).size, 0))}`), primary(label, () => this.run())]),
    };
  },
  async run() {
    const st = this.state;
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
  },
});

/* ---------- PDF to JPG ---------- */
defineTool({
  id: 'toimg', group: 'frompdf', order: 1, chip: ['pdf', 'image'],
  name: 'PDF to JPG', title: 'PDF to JPG',
  desc: 'Save pages as JPG or PNG pictures.',
  blurb: 'Save pages as JPG or PNG pictures.',
  accept: ['pdf'], multi: true, dz: 'Each page becomes its own picture.',
  state: { items: [], fmt: 'jpg', dpi: 150, text: '' },
  loadPrefs(p, pick) { this.state.fmt = pick(p.fmt, ['jpg', 'png'], 'jpg'); this.state.dpi = pick(p.dpi, [96, 150, 300], 150); },
  savePrefs() { return { fmt: this.state.fmt, dpi: this.state.dpi }; },
  attach(src) { this.state.items.push({ key: uid(), srcId: src.id, rot: 0 }); },
  live() { return itemsLive(this.state.items); },
  plan() {
    const st = this.state;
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
  },
  view() {
    const st = this.state;
    if (!st.items.length) return { content: dropZone(this) };
    const grid = h('div', { class: 'grid' }, st.items.map((it) => {
      const src = sources.get(it.srcId);
      return fileTile(it, src, [tileBtn('x', 'Remove', () => removeItem(st, it.key), 'danger')]);
    }));
    makeSortable(grid, st.items);
    const pagesInput = h('input', { type: 'text', class: 'text', value: st.text, placeholder: 'All pages', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pages' });
    const err = h('span', { class: 'field-error' });
    const sum = summary('');
    const go2 = primary('Save images', () => this.run());
    const update = () => {
      const plan = this.plan();
      err.textContent = plan.error || '';
      sum.textContent = plan.error ? '' : plural(plan.total, 'image');
      go2.disabled = !!plan.error || !plan.total;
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
      bar: bar(left, [sum, go2]),
    };
  },
  async run() {
    const st = this.state;
    const plan = this.plan();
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
          freeCanvas(canvas);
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
  },
});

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
const POSITIONS = [['tl', 'Top left'], ['tc', 'Top center'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['bc', 'Bottom center'], ['br', 'Bottom right']];
function posPicker(value, onChange) {
  return h('div', { class: 'pos', role: 'group', 'aria-label': 'Position' }, POSITIONS.map(([v, label]) => {
    const style = `${v[0] === 't' ? 'top:3px' : 'bottom:3px'};${v[1] === 'l' ? 'left:3px' : v[1] === 'r' ? 'right:3px' : 'left:calc(50% - 7px)'}`;
    return h('button', { type: 'button', class: v === value ? 'on' : null, style, title: label, 'aria-label': label, 'aria-pressed': String(v === value), onclick: () => onChange(v) });
  }));
}
defineTool({
  id: 'numbers', group: 'edit', order: 3, icon: 'numbers',
  name: 'Page numbers', title: 'Page numbers',
  desc: 'Stamp page numbers on every page.',
  blurb: 'Add page numbers in the corner or center.',
  accept: ['pdf'], multi: false, dz: 'Choose one PDF to number.',
  state: { srcId: null, pos: 'bc', fmt: 'n', start: 1, size: 11, skipFirst: false },
  loadPrefs(n, pick) {
    const st = this.state;
    st.pos = pick(n.pos, ['tl', 'tc', 'tr', 'bl', 'bc', 'br'], 'bc');
    st.fmt = pick(n.fmt, Object.keys(NUM_FORMATS), 'n');
    st.size = pick(n.size, [9, 11, 14], 11);
    st.skipFirst = n.skipFirst === true;
  },
  savePrefs() { const st = this.state; return { pos: st.pos, fmt: st.fmt, size: st.size, skipFirst: st.skipFirst }; },
  attach(src) { this.state.srcId = src.id; },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  view() {
    const st = this.state;
    const src = st.srcId && sources.get(st.srcId);
    if (!src) return { content: dropZone(this) };
    const set = (key, rerender = true) => (v) => { st[key] = v; savePrefs(); if (rerender) render(); };
    const previewIndex = st.skipFirst && src.pages > 1 ? 1 : 0;
    const img = h('img', { alt: `Preview of page ${previewIndex + 1}` });
    const label = h('span', { class: 'num-label' });
    const wrap = h('div', { class: 'num-sheet' }, img, label);
    const total = src.pages - (st.skipFirst && src.pages > 1 ? 1 : 0) + Number(st.start || 1) - 1;
    label.textContent = (NUM_FORMATS[st.fmt] || NUM_FORMATS.n)(Number(st.start) || 1, total);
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
      bar: bar(left, [primary('Add page numbers', () => this.run(src))]),
    };
  },
  async run(src) {
    const o = { ...this.state, start: Number(this.state.start) || 0 };
    await runJob('Adding page numbers', async (b) => {
      let doc = await loadFresh(src);
      if (!doc) doc = await buildDoc(allRefs(src), null, b);
      await stampNumbers(doc, o);
      download(await saveDoc(doc, b), `${baseName(src.name)} (numbered).pdf`);
    });
  },
});

/* ===== 99-init.js ===== */
/* ---------- Start ---------- */
window.PDFToolkit = { S, TOOL, sources, parseRanges, rangeText, jpegOrientation, stripApp1, go }; // handy for poking around in the console
init();

})();
