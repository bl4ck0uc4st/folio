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

async function createSource(file, kind, tool) {
  const src = { id: uid('s'), kind, name: file.name || (kind === 'pdf' ? 'Document.pdf' : 'Pasted image.png'), size: file.size, file };
  if (kind === 'pdf') {
    src.bytes = new Uint8Array(await file.arrayBuffer());
    // Password removal verifies the encrypted bytes once, when the user submits the panel.
    // Don't ask PDF.js to open or thumbnail the original in this flow.
    if (tool?.rawPdf) {
      if (indexOfBytes(src.bytes.subarray(0, 1024), PDF_SIG) < 0) {
        toast(`“${src.name}” does not look like a PDF.`, 'error');
        return null;
      }
      sources.set(src.id, src);
      return src;
    }
    src.encrypted = looksEncrypted(src.bytes);
    src.readOnly = !!tool?.readOnly;
    src.forFormTool = tool?.id === 'xfa';
    src.readForms = src.readOnly || tool?.id === 'edit' || tool?.id === 'sign';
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
      toast(heic ? `This browser can't read “${src.name}”. Open Folio in Safari for HEIC photos.` : `Couldn't read “${src.name}” as an image.`, 'error');
      return null;
    }
  } else {
    src.bytes = new Uint8Array(await file.arrayBuffer());
  }
  if (src.xfa && !src.readForms && !src.forFormTool) noteAdobeForm(src);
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
      enableXfa: !!src.readForms,
      disableAutoFetch: true,
      disableStream: true,
      verbosity: 0,
    });
    task.onPassword = (update, reason) => {
      const wrong = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
      askPassword(src.name, wrong).then((pw) => {
        if (pw == null) { src.pwCancelled = true; task.destroy(); }
        else {
          src.encrypted = true;
          src.needsPassword = true;
          if (!src.readOnly) src.password = pw;
          update(pw);
        }
      });
    };
    src._pdfjs = task.promise.then(async (pd) => {
      const info = await pd.getMetadata().then((m) => m.info).catch(() => null);
      src.xfa = !!(pd.isPureXfa || info?.IsXFAPresent);
      src.signed = !!info?.IsSignaturesPresent;
      if (info) src.encrypted = !!info.EncryptFilterName;
      if (src.encrypted && !src.readOnly) checkCrypt(src);
      // The separate form filler re-opens XFA documents. Other tools only need the handler.
      if (!src.xfa && !src.forFormTool) delete src.password;
      return pd;
    });
    src._pdfjs.catch(() => { src._pdfjs = null; });
  }
  return src._pdfjs;
}

/* Locked PDFs: works out how to decrypt them with the password typed for pdf.js (none for PDFs that
   only restrict printing or copying), so tools keep their real text instead of flattening pages. */
function checkCrypt(src) {
  try {
    src.crypt = PdfCrypt.open(src.bytes, src.password || '');
    if (!src.crypt) src.encrypted = false; // "/Encrypt" was only text inside the file
  } catch (e) {
    console.warn('Could not unlock', src.name, e);
    src.crypt = null;
    src.libFailed = true;
  }
}
const libLoad = (src) => (src.crypt ? PdfCrypt.load(src.bytes, src.crypt) : PDFDocument.load(src.bytes, { updateMetadata: false }));

/* pdf-lib copy of a PDF for page copying (decrypted if it was locked). Returns null when the file is
   damaged or its protection can't be removed, in which case its pages are flattened to images instead. */
async function getLib(src) {
  if (src.libFailed) return null;
  if (!src._lib) src._lib = libLoad(src);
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
  try { return await libLoad(src); }
  catch (e) { console.warn(e); src.libFailed = true; return null; }
}
const willFlatten = (src) => src.kind === 'pdf' && !!src.libFailed;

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
