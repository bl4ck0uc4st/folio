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
