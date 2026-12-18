/* ---------- Compress PDF: the engine ----------
   Works on a pdf-lib copy of the file, so text, links, forms and bookmarks stay as they are.
   1. Drops page thumbnails and other apps' private data, then shares identical pictures, fonts and resources.
   2. Works out how large each picture is drawn on its pages and resizes it to the strength's resolution,
      re-encoding photos as JPEG and sharp graphics losslessly. A picture is only replaced when that saves space.
   3. Recompresses everything else losslessly, drops unused objects and saves with object streams.
   The result is reopened as a check before anyone sees it. */
const LEVELS = {
  lossless: { lossless: true },
  light: { dpi: 225, over: 1.3, q: 0.85, flatDpi: 200, flatQ: 0.82 },
  balanced: { dpi: 150, over: 1.25, q: 0.75, flatDpi: 150, flatQ: 0.72 },
  strong: { dpi: 110, over: 1.15, q: 0.6, flatDpi: 110, flatQ: 0.58 },
};

const Squeeze = (() => {
  const { PDFNull, PDFStream, PDFObjectCopier, decodePDFRawStream } = PDFLib;
  const K = {};
  ('Filter DecodeParms Type Subtype Image Form XObject Width Height BitsPerComponent ColorSpace Decode SMask Mask ImageMask Matte '
    + 'Length DL Resources Contents Matrix BBox Rect AP N D R Annots Thumb PieceInfo Metadata Predictor Colors Columns '
    + 'FlateDecode LZWDecode ASCII85Decode ASCIIHexDecode RunLengthDecode DCTDecode JPXDecode CCITTFaxDecode JBIG2Decode '
    + 'DeviceGray DeviceRGB DeviceCMYK CalGray CalRGB ICCBased Indexed Pattern Font ExtGState G Type3 Page FontDescriptor '
    + 'FontFile FontFile2 FontFile3 Encoding Shading FunctionType UserUnit ColorTransform').split(' ').forEach((k) => { K[k] = N(k); });
  const WRAP = new Set([K.FlateDecode, K.LZWDecode, K.ASCII85Decode, K.ASCIIHexDecode, K.RunLengthDecode]);
  const CODEC = new Set([K.DCTDecode, K.JPXDecode, K.CCITTFaxDecode, K.JBIG2Decode]);
  const look = (ctx, o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
  const numOf = (ctx, o) => { const v = look(ctx, o); return v instanceof PDFNumber ? v.asNumber() : null; };
  const numsOf = (ctx, o) => { const a = look(ctx, o); if (!(a instanceof PDFArray)) return null; const v = a.asArray().map((x) => numOf(ctx, x)); return v.some((x) => x == null) ? null : v; };
  const latin = (b, s, e) => String.fromCharCode.apply(null, b.subarray(s, e));
  function concat(parts) {
    let len = 0;
    for (const p of parts) len += p.length;
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  /* ---------- Stream filters ---------- */
  function filtersOf(ctx, dict) {
    const f = look(ctx, dict.get(K.Filter));
    let names;
    if (f == null) names = [];
    else if (f instanceof PDFName) names = [f];
    else if (f instanceof PDFArray) names = f.asArray().map((x) => look(ctx, x));
    else return null;
    if (names.some((x) => !(x instanceof PDFName))) return null;
    const p = look(ctx, dict.get(K.DecodeParms));
    let parms = [];
    if (p instanceof PDFDict) parms = [p];
    else if (p instanceof PDFArray) parms = p.asArray().map((x) => { const v = look(ctx, x); return v instanceof PDFDict ? v : null; });
    return { names, parms: names.map((_, i) => parms[i] || null) };
  }
  /* Undoes the given filters (predictors excepted: pdf-lib leaves those in place). */
  function decodeChain(ctx, bytes, names, parms) {
    if (!names.length) return bytes;
    const d = ctx.obj({});
    d.set(K.Filter, ctx.obj(names));
    d.set(K.DecodeParms, ctx.obj(parms.map((x) => x || PDFNull)));
    return decodePDFRawStream(PDFRawStream.of(d, bytes)).decode();
  }
  function predictorOf(ctx, parms) {
    const p = parms ? numOf(ctx, parms.get(K.Predictor)) || 1 : 1;
    if (p < 2) return null;
    return { p, colors: numOf(ctx, parms.get(K.Colors)) || 1, bpc: numOf(ctx, parms.get(K.BitsPerComponent)) || 8, cols: numOf(ctx, parms.get(K.Columns)) || 1 };
  }
  function unpredict(data, pr) {
    const bpp = Math.max(1, Math.ceil((pr.colors * pr.bpc) / 8));
    const len = Math.ceil((pr.colors * pr.bpc * pr.cols) / 8);
    if (pr.p === 2) {
      if (pr.bpc !== 8) return null;
      const out = data.slice();
      for (let r = 0; r + len <= out.length; r += len) for (let i = r + bpp; i < r + len; i++) out[i] = (out[i] + out[i - bpp]) & 255;
      return out;
    }
    const rows = Math.floor(data.length / (len + 1));
    const out = new Uint8Array(rows * len);
    for (let r = 0; r < rows; r++) {
      const t = data[r * (len + 1)], s = r * (len + 1) + 1, o = r * len, up = o - len;
      if (t === 1) for (let i = 0; i < len; i++) out[o + i] = data[s + i] + (i >= bpp ? out[o + i - bpp] : 0);
      else if (t === 2) for (let i = 0; i < len; i++) out[o + i] = data[s + i] + (r ? out[up + i] : 0);
      else if (t === 3) for (let i = 0; i < len; i++) out[o + i] = data[s + i] + (((i >= bpp ? out[o + i - bpp] : 0) + (r ? out[up + i] : 0)) >> 1);
      else if (t === 4) {
        for (let i = 0; i < len; i++) {
          const a = i >= bpp ? out[o + i - bpp] : 0, b = r ? out[up + i] : 0, c = r && i >= bpp ? out[up + i - bpp] : 0;
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          out[o + i] = data[s + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        }
      } else out.set(data.subarray(s, s + len), o);
    }
    return out;
  }

  /* ---------- What a picture is ---------- */
  function colorSpaceOf(ctx, v, nested) {
    const o = look(ctx, v);
    if (o === K.DeviceGray || o === K.CalGray) return { n: 1, kind: 'gray' };
    if (o === K.DeviceRGB || o === K.CalRGB) return { n: 3, kind: 'rgb' };
    if (o === K.DeviceCMYK) return { n: 4, kind: 'cmyk' };
    if (!(o instanceof PDFArray) || !o.size()) return null;
    const fam = look(ctx, o.get(0));
    if (fam === K.CalGray) return { n: 1, kind: 'gray' };
    if (fam === K.CalRGB) return { n: 3, kind: 'rgb' };
    if (fam === K.ICCBased) {
      const st = look(ctx, o.get(1));
      const n = st instanceof PDFStream ? numOf(ctx, st.dict.get(K.N)) : null;
      return n === 1 ? { n, kind: 'gray' } : n === 3 ? { n, kind: 'rgb' } : n === 4 ? { n, kind: 'cmyk' } : null;
    }
    if (fam === K.Indexed && !nested && o.size() >= 4) {
      const base = colorSpaceOf(ctx, o.get(1), true);
      const hival = numOf(ctx, o.get(2));
      if (!base || base.kind === 'cmyk' || hival == null || hival < 0 || hival > 255) return null;
      const lut = paletteBytes(ctx, o.get(3));
      return lut ? { n: 1, kind: 'indexed', base, baseObj: o.get(1), hival, lut } : null;
    }
    return null;
  }
  function paletteBytes(ctx, v) {
    const o = look(ctx, v);
    if (o instanceof PDFString || o instanceof PDFHexString) return o.asBytes();
    if (!(o instanceof PDFStream)) return null;
    const f = filtersOf(ctx, o.dict);
    if (!f || f.names.some((x) => !WRAP.has(x))) return null;
    try { return decodeChain(ctx, o.getContents(), f.names, f.parms); } catch { return null; }
  }
  function decodeOf(ctx, d) {
    const a = look(ctx, d.get(K.Decode));
    if (a == null) return null;
    return numsOf(ctx, a) || undefined;
  }
  /* kind is for the size breakdown; plan says how to re-encode it (null: leave it alone). */
  function imageInfo(ctx, s) {
    const d = s.dict;
    const W = numOf(ctx, d.get(K.Width)), H = numOf(ctx, d.get(K.Height));
    const info = { W, H, kind: 'other', plan: null };
    if (look(ctx, d.get(K.ImageMask)) === PDFBool.True) { info.kind = 'bilevel'; return info; }
    const f = filtersOf(ctx, d);
    if (!f) return info;
    const last = f.names[f.names.length - 1];
    const codec = CODEC.has(last) ? last : null;
    const wrap = codec ? f.names.slice(0, -1) : f.names;
    if (codec === K.JPXDecode) info.kind = 'jpx';
    else if (codec === K.CCITTFaxDecode || codec === K.JBIG2Decode) info.kind = 'bilevel';
    else info.kind = codec ? 'jpeg' : 'flate';
    if (info.kind !== 'jpeg' && info.kind !== 'flate') return info;
    if (!wrap.every((x) => WRAP.has(x)) || !(W >= 1 && H >= 1) || W * H > 2e8 || W % 1 || H % 1) return info;
    const bpc = numOf(ctx, d.get(K.BitsPerComponent)) || (codec ? 8 : 0);
    const cs = colorSpaceOf(ctx, d.get(K.ColorSpace));
    if (bpc === 1 && !(cs && cs.kind === 'indexed')) { info.kind = 'bilevel'; return info; }
    const dec = decodeOf(ctx, d);
    if (!cs || dec === undefined || look(ctx, d.get(K.Mask)) instanceof PDFArray) return info; // colour-key masks need exact colours
    const parms = f.parms;
    if (parms.slice(0, -1).some((x) => predictorOf(ctx, x))) return info;
    if (codec) {
      const p = parms[parms.length - 1];
      if (bpc !== 8 || cs.kind === 'indexed' || (p && p.get(K.ColorTransform) != null)) return info;
      info.plan = { jpeg: true, wrap, wrapParms: parms.slice(0, -1), cs, dec };
    } else {
      if (cs.kind === 'indexed') { if (![1, 2, 4, 8].includes(bpc) || (dec && (dec[0] !== 0 || dec[1] !== (1 << bpc) - 1))) return info; }
      else if (bpc !== 8 && bpc !== 16) return info;
      info.plan = { jpeg: false, wrap, parms, cs, bpc, dec: cs.kind === 'indexed' ? null : dec, pred: predictorOf(ctx, parms[parms.length - 1]) };
    }
    return info;
  }

  /* ---------- Pixels ---------- */
  /* Decoded samples at 8 bits per component (palette pictures keep their indexes). */
  function samplesOf(ctx, s, info) {
    const { W, H, plan } = info;
    let bytes = decodeChain(ctx, s.getContents(), plan.wrap, plan.parms);
    if (plan.pred) { bytes = unpredict(bytes, plan.pred); if (!bytes) return null; }
    const n = plan.cs.kind === 'indexed' ? 1 : plan.cs.n, bpc = plan.bpc;
    const row = Math.ceil((W * n * bpc) / 8);
    if (bytes.length < row * H) {
      if (bytes.length < row * H * 0.98) return null;
      const pad = new Uint8Array(row * H);
      pad.set(bytes);
      bytes = pad;
    }
    const out = new Uint8Array(W * H * n);
    if (bpc === 8) {
      if (row === W * n) out.set(bytes.subarray(0, W * H * n));
      else for (let y = 0; y < H; y++) out.set(bytes.subarray(y * row, y * row + W * n), y * W * n);
    } else if (bpc === 16) {
      for (let y = 0, o = 0; y < H; y++) for (let x = 0, p = y * row; x < W * n; x++, p += 2) out[o++] = bytes[p];
    } else {
      const per = 8 / bpc, mask = (1 << bpc) - 1;
      for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++) out[o++] = (bytes[y * row + Math.floor(x / per)] >> (8 - bpc * (1 + (x % per)))) & mask;
    }
    return { data: out, n };
  }
  function expandPalette(data, cs) {
    const bn = cs.base.n, lut = cs.lut, out = new Uint8Array(data.length * bn);
    for (let i = 0, o = 0; i < data.length; i++) {
      const k = Math.min(data[i], cs.hival) * bn;
      for (let c = 0; c < bn; c++) out[o++] = lut[k + c] || 0;
    }
    return out;
  }
  /* Area-average resampling (each output pixel is the mean of the source area it covers), one row at a time. */
  function weights(src, dst) {
    const idx = new Int32Array(src), wa = new Float32Array(src), wb = new Float32Array(src), r = dst / src;
    for (let x = 0; x < src; x++) {
      const a = x * r, i = Math.floor(a);
      idx[x] = i;
      if (a + r <= i + 1 + 1e-9 || i + 1 >= dst) wa[x] = r;
      else { wa[x] = i + 1 - a; wb[x] = a + r - (i + 1); }
    }
    return { idx, wa, wb };
  }
  function resample(data, w, h, n, tw, th) {
    if (tw === w && th === h) return data;
    const X = weights(w, tw), Y = weights(h, th), rowW = tw * n, out = new Uint8Array(rowW * th);
    let cur = new Float32Array(rowW), next = new Float32Array(rowW), row = 0;
    const tmp = new Float32Array(rowW);
    const flush = () => {
      const o = row * rowW;
      for (let i = 0; i < rowW; i++) { const v = cur[i]; out[o + i] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v); }
      const t = cur; cur = next; next = t; next.fill(0); row++;
    };
    for (let y = 0; y < h; y++) {
      tmp.fill(0);
      const so = y * w * n;
      for (let x = 0; x < w; x++) {
        const i = X.idx[x] * n, a = X.wa[x], b = X.wb[x], p = so + x * n;
        for (let c = 0; c < n; c++) { const v = data[p + c]; tmp[i + c] += v * a; if (b) tmp[i + n + c] += v * b; }
      }
      while (row < Y.idx[y]) flush();
      const a = Y.wa[y], b = Y.wb[y];
      for (let i = 0; i < rowW; i++) { cur[i] += tmp[i] * a; if (b) next[i] += tmp[i] * b; }
    }
    while (row < th) flush();
    return out;
  }
  /* How "flat" a picture is: screenshots and diagrams repeat neighbouring colours, photos rarely do. */
  function classify(data, w, h, n) {
    const rows = Math.min(h, 120), seen = new Set();
    let same = 0, total = 0;
    for (let k = 0; k < rows; k++) {
      const o = Math.floor(((k + 0.5) * h) / rows) * w * n;
      for (let x = 1; x < w; x++) {
        const p = o + x * n;
        let eq = data[p] === data[p - n];
        if (eq && n === 3) eq = data[p + 1] === data[p - 2] && data[p + 2] === data[p - 1];
        if (eq) same++;
        total++;
        if ((x & 3) === 0 && seen.size < 5000) seen.add(n === 3 ? (data[p] << 16) | (data[p + 1] << 8) | data[p + 2] : data[p]);
      }
    }
    return { flat: total ? same / total : 1, colors: seen.size };
  }
  /* Lossless: PNG row filters (the best of none/sub/up/paeth per row) and Deflate at level 9. */
  function losslessOf(data, w, h, n) {
    const stride = w * n, out = new Uint8Array(h * (stride + 1));
    const pred = (t, x, a, b, c) => {
      if (t === 0) return x;
      if (t === 1) return x - a;
      if (t === 2) return x - b;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      return x - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    };
    for (let y = 0; y < h; y++) {
      const s = y * stride, up = s - stride;
      let best = 0, bestSum = Infinity;
      for (const t of [0, 1, 2, 4]) {
        let sum = 0;
        for (let i = 0; i < stride && sum < bestSum; i++) {
          const v = pred(t, data[s + i], i >= n ? data[s + i - n] : 0, y ? data[up + i] : 0, y && i >= n ? data[up + i - n] : 0) & 255;
          sum += v < 128 ? v : 256 - v;
        }
        if (sum < bestSum) { bestSum = sum; best = t; }
      }
      const o = y * (stride + 1);
      out[o] = best;
      for (let i = 0; i < stride; i++) out[o + 1 + i] = pred(best, data[s + i], i >= n ? data[s + i - n] : 0, y ? data[up + i] : 0, y && i >= n ? data[up + i - n] : 0);
    }
    return fflate.zlibSync(out, { level: 9 });
  }
  function toCanvas(data, w, h, n) {
    const c = canvasFor(w, h), g = c.getContext('2d', { alpha: false });
    const id = g.createImageData(w, h), px = id.data;
    for (let i = 0, j = 0; j < px.length; i += n, j += 4) {
      px[j] = data[i]; px[j + 1] = data[i + (n === 3 ? 1 : 0)]; px[j + 2] = data[i + (n === 3 ? 2 : 0)]; px[j + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    return c;
  }
  const jpegOf = async (c, q) => blobBytes(await canvasToBlob(c, 'image/jpeg', q));
  function jpegHeader(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m === 0xda || m === 0xd9) return null;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }
  /* Drops EXIF (it can rotate the picture), ICC profiles (the PDF's colour space applies) and Photoshop data before decoding. */
  function stripMeta(b) {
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
      if (m === 0xe1 || m === 0xe2 || m === 0xed) changed = true;
      else keep.push(b.subarray(i, i + 2 + len));
      i += 2 + len;
    }
    if (!changed) return b;
    keep.push(b.subarray(i));
    return concat(keep);
  }
  async function jpegToCanvas(jpeg, W, H, tw, th) {
    let img;
    try { img = await blobToImage(new Blob([jpeg], { type: 'image/jpeg' })); } catch { return null; }
    if (img.naturalWidth !== W || img.naturalHeight !== H) return null;
    const c = canvasFor(tw, th), g = c.getContext('2d', { alpha: false });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, tw, th);
    return c;
  }
  /* CMYK pictures: let pdf.js draw just this picture, so its colours come out as a PDF viewer shows them. */
  async function renderWithPdfjs(ctx, s, tw, th) {
    const plain = ctx.obj({});
    for (const [k, v] of s.dict.entries()) if (k !== K.SMask && k !== K.Mask) plain.set(k, v);
    const mini = await PDFDocument.create();
    const ref = mini.context.register(PDFObjectCopier.for(ctx, mini.context).copy(PDFRawStream.of(plain, s.getContents())));
    const page = mini.addPage([tw, th]);
    const name = page.node.newXObject('Im', ref);
    page.pushOperators(PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(tw, 0, 0, th, 0, 0), PDFLib.drawObject(name), PDFLib.popGraphicsState());
    const task = pdfjsLib.getDocument({ data: await mini.save({ useObjectStreams: false }), isEvalSupported: false, enableXfa: false, disableAutoFetch: true, disableStream: true, verbosity: 0 });
    try {
      const pg = await (await task.promise).getPage(1);
      const c = canvasFor(tw, th), g = c.getContext('2d', { alpha: false });
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: g, viewport: pg.getViewport({ scale: 1 }) }).promise;
      return c;
    } finally { task.destroy(); }
  }
  const DROP_KEYS = new Set([K.Length, K.Filter, K.DecodeParms, K.ColorSpace, K.Width, K.Height, K.BitsPerComponent, K.Decode, K.DL]);
  function imageDict(ctx, old, w, h, cs, filter, parms, dec) {
    const nd = ctx.obj({});
    for (const [k, v] of old.entries()) if (!DROP_KEYS.has(k)) nd.set(k, v);
    nd.set(K.Type, K.XObject);
    nd.set(K.Subtype, K.Image);
    nd.set(K.Width, PDFNumber.of(w));
    nd.set(K.Height, PDFNumber.of(h));
    nd.set(K.ColorSpace, cs);
    nd.set(K.BitsPerComponent, PDFNumber.of(8));
    nd.set(K.Filter, filter);
    if (parms) nd.set(K.DecodeParms, parms);
    if (dec) nd.set(K.Decode, ctx.obj(dec));
    return nd;
  }
  const triple = (dec) => (dec ? [...dec, ...dec, ...dec] : null);

  /* Re-encodes one picture at tw x th. Returns { bytes, dict }, { drop } for an all-opaque soft mask, or null to keep it. */
  async function squeezeImage(ctx, s, info, tw, th, lvl, mask) {
    const d = s.dict, { W, H, plan } = info, old = s.getContents().length, csObj = d.get(K.ColorSpace);
    const resized = tw < W || th < H;
    if (plan.cs.kind === 'cmyk') {
      if (mask) return null;
      const c = await renderWithPdfjs(ctx, s, tw, th);
      const bytes = await jpegOf(c, lvl.q);
      freeCanvas(c);
      return bytes.length < old * 0.8 ? { bytes, dict: imageDict(ctx, d, tw, th, K.DeviceRGB, K.DCTDecode, null, null) } : null;
    }
    if (plan.jpeg) {
      if (mask) return null;
      const jpeg = decodeChain(ctx, s.getContents(), plan.wrap, plan.wrapParms);
      const hd = jpegHeader(jpeg);
      if (!hd || hd.w !== W || hd.h !== H || hd.comps !== plan.cs.n) return null;
      const c = await jpegToCanvas(stripMeta(jpeg), W, H, tw, th);
      if (!c) return null;
      const bytes = await jpegOf(c, lvl.q);
      freeCanvas(c);
      if (bytes.length >= old * 0.9) return null;
      return { bytes, dict: imageDict(ctx, d, tw, th, plan.cs.n === 3 ? csObj : K.DeviceRGB, K.DCTDecode, null, plan.cs.n === 1 ? triple(plan.dec) : plan.dec) };
    }
    const smp = samplesOf(ctx, s, info);
    if (!smp) return null;
    let { data, n } = smp, outCs = csObj;
    const dec = plan.dec;
    if (plan.cs.kind === 'indexed') {
      if (!resized || mask) return null; // the lossless pass below handles palette pictures that keep their size
      data = expandPalette(data, plan.cs);
      n = plan.cs.base.n;
      outCs = plan.cs.baseObj;
    }
    if (mask) {
      if (n !== 1) return null;
      if (mask.canDrop && (!dec || (dec[0] === 0 && dec[1] === 1)) && data.every((v) => v === 255)) return { drop: true };
    }
    const px = resample(data, W, H, n, tw, th);
    const look2 = classify(px, tw, th, n);
    const graphic = look2.colors <= 256 || look2.flat >= 0.6;
    const photo = !graphic && look2.flat < 0.3;
    let jpg = null, flat = null;
    if (!mask && !graphic) {
      const c = toCanvas(px, tw, th, n);
      jpg = await jpegOf(c, lvl.q);
      freeCanvas(c);
    }
    if (mask || !photo || tw * th <= 300000) flat = losslessOf(px, tw, th, n);
    const useJpg = jpg && (!flat || jpg.length < flat.length * (photo ? 0.9 : 0.5));
    const bytes = useJpg ? jpg : flat;
    if (!bytes || ((useJpg || resized) ? bytes.length >= old * 0.9 : bytes.length >= old - 64)) return null;
    if (useJpg) return { bytes, dict: imageDict(ctx, d, tw, th, n === 3 ? outCs : K.DeviceRGB, K.DCTDecode, null, n === 1 ? triple(dec) : dec) };
    return { bytes, dict: imageDict(ctx, d, tw, th, outCs, K.FlateDecode, ctx.obj({ Predictor: 15, Colors: n, BitsPerComponent: 8, Columns: tw }), dec) };
  }

  /* ---------- How big each picture is drawn ---------- */
  const DL = new Uint8Array(256); // 1: white space, 2: delimiter
  for (const c of [0, 9, 10, 12, 13, 32]) DL[c] = 1;
  for (const ch of '()<>[]{}/%') DL[ch.charCodeAt(0)] = 2;
  function parseNum(b, s, e) {
    let i = s, neg = false, v = 0, div = 0;
    if (b[i] === 45) { neg = true; i++; } else if (b[i] === 43) i++;
    for (; i < e; i++) {
      const c = b[i];
      if (c >= 48 && c <= 57) { v = v * 10 + (c - 48); if (div) div *= 10; } else if (c === 46 && !div) div = 1;
      else if (c !== 45 && c !== 43) break;
    }
    if (div) v /= div;
    return neg ? -v : v;
  }
  /* Calls on.q / on.Q / on.cm(matrix) / on.Do(name) for a content stream; everything else is skipped. */
  function lexOps(b, on) {
    const n = b.length, S = new Int32Array(6), E = new Int32Array(6), T = new Uint8Array(6);
    let k = 0, cnt = 0, i = 0;
    const put = (s, e, t) => { S[k] = s; E[k] = e; T[k] = t; k = (k + 1) % 6; cnt++; };
    while (i < n) {
      const c = b[i];
      if (DL[c] === 1) { i++; continue; }
      if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
      if (c === 40) {
        let depth = 1;
        i++;
        while (i < n && depth) { const d = b[i++]; if (d === 92) i++; else if (d === 40) depth++; else if (d === 41) depth--; }
        put(0, 0, 3);
        continue;
      }
      if (c === 60) {
        if (b[i + 1] === 60) { i += 2; continue; }
        while (i < n && b[i] !== 62) i++;
        i++;
        put(0, 0, 3);
        continue;
      }
      if (c === 62 || c === 91 || c === 93 || c === 123 || c === 125) { i++; if (c !== 91) put(0, 0, 3); continue; }
      let j = i + 1;
      while (j < n && !DL[b[j]]) j++;
      if (c === 47) { put(i + 1, j, 2); i = j; continue; }
      if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) { put(i, j, 1); i = j; continue; }
      if (j - i === 1) {
        if (c === 113) on.q();
        else if (c === 81) on.Q();
      } else if (j - i === 2) {
        const d = b[i + 1];
        if (c === 99 && d === 109 && cnt >= 6) {
          const m = [];
          for (let t = 0; t < 6; t++) { const x = (k + t) % 6; if (T[x] !== 1) break; m.push(parseNum(b, S[x], E[x])); }
          if (m.length === 6) on.cm(m);
        } else if (c === 68 && d === 111 && cnt) {
          const x = (k + 5) % 6;
          if (T[x] === 2) on.Do(latin(b, S[x], E[x]));
        } else if (c === 66 && d === 73) j = skipInline(b, j);
      }
      cnt = 0;
      i = j;
    }
  }
  /* Skips an inline image (BI ... ID data EI). */
  function skipInline(b, i) {
    const n = b.length, dict = {};
    let key = null;
    while (i < n) {
      const c = b[i];
      if (DL[c] === 1) { i++; continue; }
      let j = i + 1;
      if (c === 47) {
        while (j < n && !DL[b[j]]) j++;
        const s = latin(b, i + 1, j);
        if (key === null) key = s; else { dict[key] = '/' + s; key = null; }
      } else if (c === 91) {
        while (j < n && b[j] !== 93) j++;
        if (key !== null) dict[key] = latin(b, i, Math.min(n, j + 1));
        key = null;
        j++;
      } else if (c === 60 && b[i + 1] === 60) {
        let depth = 1;
        j = i + 2;
        while (j < n && depth) { if (b[j] === 60 && b[j + 1] === 60) { depth++; j += 2; } else if (b[j] === 62 && b[j + 1] === 62) { depth--; j += 2; } else j++; }
        key = null;
      } else {
        while (j < n && !DL[b[j]]) j++;
        const tok = latin(b, i, j);
        if (tok === 'ID') { i = j; break; }
        if (key !== null) { dict[key] = tok; key = null; }
      }
      i = j;
    }
    if (i < n && DL[b[i]] === 1) i++;
    const start = i;
    const w = +(dict.W || dict.Width), h = +(dict.H || dict.Height);
    const im = (dict.IM || dict.ImageMask) === 'true';
    const bpc = im ? 1 : +(dict.BPC || dict.BitsPerComponent || 8);
    const cs = dict.CS || dict.ColorSpace || '';
    const nc = im ? 1 : /^\/(G|DeviceGray|CalGray)$/.test(cs) ? 1 : /^\/(RGB|DeviceRGB|CalRGB)$/.test(cs) ? 3 : /^\/(CMYK|DeviceCMYK)$/.test(cs) ? 4 : /^\[\s*\/(I|Indexed)\b/.test(cs) ? 1 : 0;
    if (!(dict.F || dict.Filter) && w > 0 && h > 0 && nc) {
      let e = start + h * Math.ceil((w * nc * bpc) / 8);
      while (e < n && DL[b[e]] === 1) e++;
      if (b[e] === 69 && b[e + 1] === 73 && (e + 2 >= n || DL[b[e + 2]])) return e + 2;
    }
    for (let p = start; p + 1 < n; p++) {
      if (b[p] !== 69 || b[p + 1] !== 73 || (p > start && DL[b[p - 1]] !== 1) || (p + 2 < n && DL[b[p + 2]] !== 1)) continue;
      let ok = true;
      for (let q = p + 2, m = Math.min(n, p + 34); q < m && ok; q++) { const d = b[q]; ok = d <= 126 && (d >= 32 || DL[d] === 1); }
      if (ok) return p + 2;
    }
    return n;
  }
  const mmul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  /* The largest stretch a matrix applies to any direction. */
  function sigma(m) {
    const s = m[0] * m[0] + m[1] * m[1] + m[2] * m[2] + m[3] * m[3], d = m[0] * m[3] - m[1] * m[2];
    return Math.sqrt((s + Math.sqrt(Math.max(0, s * s - 4 * d * d))) / 2);
  }
  const matrixOf = (ctx, v) => { const m = numsOf(ctx, v); return m && m.length === 6 ? m : [1, 0, 0, 1, 0, 0]; };
  const NL = new Uint8Array([10]);
  function contentBytes(ctx, v) {
    const o = look(ctx, v);
    const parts = [];
    for (const st of o instanceof PDFArray ? o.asArray().map((x) => look(ctx, x)) : [o]) {
      if (!(st instanceof PDFStream)) continue;
      const f = filtersOf(ctx, st.dict);
      if (!f || f.names.some((x) => !WRAP.has(x)) || f.parms.some((x) => predictorOf(ctx, x))) return null;
      parts.push(decodeChain(ctx, st.getContents(), f.names, f.parms), NL);
    }
    return concat(parts);
  }
  /* For every picture: the largest size (in inches, per axis) it's drawn at. Pictures drawn in ways we don't follow
     (patterns, Type 3 glyphs, soft-mask groups) are listed in `hidden` and get a safe page-sized allowance. */
  function measure(doc, ctx) {
    const sizes = new Map(), hidden = new Set(), memo = new Map(), doneRes = new Set(), doneForms = new Set();
    let pageSide = 0;
    const note = (ref, x, y) => {
      x /= 72; y /= 72;
      const u = sizes.get(ref);
      if (!u) sizes.set(ref, { x, y }); else { if (x > u.x) u.x = x; if (y > u.y) u.y = y; }
    };
    function allImages(res, depth) {
      if (!(res instanceof PDFDict) || depth > 12) return;
      hiddenIn(res, depth);
      const xo = look(ctx, res.get(K.XObject));
      if (!(xo instanceof PDFDict)) return;
      for (const v of xo.dict.values()) {
        const o = look(ctx, v);
        if (!(o instanceof PDFStream) || !(v instanceof PDFRef)) continue;
        const st = look(ctx, o.dict.get(K.Subtype));
        if (st === K.Image) hidden.add(v);
        else if (st === K.Form && !doneForms.has(v)) { doneForms.add(v); allImages(look(ctx, o.dict.get(K.Resources)), depth + 1); }
      }
    }
    function hiddenIn(res, depth) {
      if (doneRes.has(res)) return;
      doneRes.add(res);
      const inner = [];
      const pats = look(ctx, res.get(K.Pattern));
      if (pats instanceof PDFDict) for (const v of pats.dict.values()) { const o = look(ctx, v); if (o instanceof PDFStream) inner.push(o.dict.get(K.Resources)); }
      const fonts = look(ctx, res.get(K.Font));
      if (fonts instanceof PDFDict) for (const v of fonts.dict.values()) { const o = look(ctx, v); if (o instanceof PDFDict && look(ctx, o.get(K.Subtype)) === K.Type3) inner.push(o.get(K.Resources)); }
      const states = look(ctx, res.get(K.ExtGState));
      if (states instanceof PDFDict) {
        for (const v of states.dict.values()) {
          const o = look(ctx, v), sm = o instanceof PDFDict ? look(ctx, o.get(K.SMask)) : null, g = sm instanceof PDFDict ? look(ctx, sm.get(K.G)) : null;
          if (g instanceof PDFStream) inner.push(g.dict.get(K.Resources));
        }
      }
      for (const r of inner) allImages(look(ctx, r), depth + 1);
    }
    /* Largest x/y lengths of each picture inside a form, in the form's own space. */
    function formSummary(ref, form, res, depth) {
      const own = look(ctx, form.dict.get(K.Resources));
      const key = own instanceof PDFDict ? ref : null;
      if (key && memo.has(key)) return memo.get(key);
      const out = new Map();
      if (key) memo.set(key, out);
      const r = own instanceof PDFDict ? own : res;
      let bytes = null;
      try { bytes = contentBytes(ctx, form); } catch (e) { console.warn(e); }
      if (!bytes || !r) { allImages(r, depth); return out; }
      walk(bytes, r, [1, 0, 0, 1, 0, 0], depth + 1, (img, x, y) => {
        const u = out.get(img);
        if (!u) out.set(img, { x, y }); else { if (x > u.x) u.x = x; if (y > u.y) u.y = y; }
      });
      return out;
    }
    function walk(bytes, res, ctm0, depth, sink) {
      if (depth > 12) return;
      hiddenIn(res, depth);
      const xo = look(ctx, res.get(K.XObject));
      const stack = [];
      let ctm = ctm0;
      lexOps(bytes, {
        q() { if (stack.length < 4096) stack.push(ctm); },
        Q() { if (stack.length) ctm = stack.pop(); },
        cm(m) { ctm = mmul(m, ctm); },
        Do(name) {
          if (!(xo instanceof PDFDict)) return;
          const ref = xo.get(PDFName.of(name)), o = look(ctx, ref);
          if (!(o instanceof PDFStream) || !(ref instanceof PDFRef)) return;
          const st = look(ctx, o.dict.get(K.Subtype));
          if (st === K.Image) sink(ref, Math.hypot(ctm[0], ctm[1]), Math.hypot(ctm[2], ctm[3]));
          else if (st === K.Form) {
            const s = sigma(mmul(matrixOf(ctx, o.dict.get(K.Matrix)), ctm));
            for (const [img, u] of formSummary(ref, o, res, depth)) sink(img, u.x * s, u.y * s);
          }
        },
      });
    }
    let pages = [];
    try { pages = doc.getPages(); } catch (e) { console.warn(e); }
    for (const page of pages) {
      const node = page.node;
      let res = null, box = null;
      try { res = node.Resources(); box = numsOf(ctx, node.MediaBox()); } catch (e) { console.warn(e); }
      const uu = numOf(ctx, node.get(K.UserUnit)) || 1, base = [uu, 0, 0, uu, 0, 0];
      if (box && box.length === 4) pageSide = Math.max(pageSide, (Math.abs(box[2] - box[0]) * uu) / 72, (Math.abs(box[3] - box[1]) * uu) / 72);
      if (res instanceof PDFDict) {
        let bytes = null;
        try { bytes = contentBytes(ctx, node.get(K.Contents)); } catch (e) { console.warn(e); }
        if (bytes) walk(bytes, res, base, 0, note); else allImages(res, 0);
      }
      const annots = look(ctx, node.get(K.Annots));
      if (!(annots instanceof PDFArray)) continue;
      for (const a of annots.asArray()) {
        const ad = look(ctx, a), ap = ad instanceof PDFDict ? look(ctx, ad.get(K.AP)) : null;
        if (!(ap instanceof PDFDict)) continue;
        const rect = numsOf(ctx, ad.get(K.Rect));
        for (const which of [K.N, K.D, K.R]) {
          const v = ap.get(which), o = look(ctx, v);
          const forms = o instanceof PDFStream ? [[v, o]] : o instanceof PDFDict ? o.entries().map(([, x]) => [x, look(ctx, x)]) : [];
          for (const [fref, form] of forms) {
            if (!(fref instanceof PDFRef) || !(form instanceof PDFStream)) continue;
            // An appearance is drawn so that its transformed BBox fills the annotation's Rect.
            const fm = matrixOf(ctx, form.dict.get(K.Matrix)), bb = numsOf(ctx, form.dict.get(K.BBox));
            let A = null;
            if (rect && rect.length === 4 && bb && bb.length === 4) {
              const xs = [], ys = [];
              for (const [x, y] of [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]]) { xs.push(x * fm[0] + y * fm[2] + fm[4]); ys.push(x * fm[1] + y * fm[3] + fm[5]); }
              const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
              if (bw > 0 && bh > 0) A = [Math.abs(rect[2] - rect[0]) / bw, 0, 0, Math.abs(rect[3] - rect[1]) / bh, 0, 0];
            }
            const summary = formSummary(fref, form, res instanceof PDFDict ? res : null, 0);
            if (!A) { for (const [img] of summary) hidden.add(img); continue; }
            const s = sigma(mmul(mmul(fm, A), base));
            for (const [img, u] of summary) note(img, u.x * s, u.y * s);
          }
        }
      }
    }
    return { sizes, hidden, pageSide: pageSide || 11 };
  }
  function needOf(meas, ref, W, H) {
    const u = meas.sizes.get(ref);
    let x = u ? u.x : 0, y = u ? u.y : 0;
    if (!u || meas.hidden.has(ref)) {
      const k = meas.pageSide / Math.max(W, H);
      x = Math.max(x, W * k); y = Math.max(y, H * k);
    }
    return { x, y };
  }
  function targetSize(W, H, need, lvl) {
    const nx = need.x * lvl.dpi, ny = need.y * lvl.dpi;
    const tw = W > nx * lvl.over ? Math.ceil(nx) : W, th = H > ny * lvl.over ? Math.ceil(ny) : H;
    return [Math.max(tw, Math.min(W, 8)), Math.max(th, Math.min(H, 8))];
  }

  /* ---------- Tidying ---------- */
  function dropPrivate(ctx) {
    let n = 0;
    for (const [, o] of ctx.enumerateIndirectObjects()) {
      const d = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
      if (!d) continue;
      if (d.has(K.PieceInfo)) { d.delete(K.PieceInfo); n++; }
      if (d.has(K.Thumb) && look(ctx, d.get(K.Type)) === K.Page) { d.delete(K.Thumb); n++; }
    }
    return n;
  }
  /* Removes every object that nothing points to any more. */
  function sweep(ctx) {
    const keep = new Set(), stack = [];
    const push = (o) => {
      if (o instanceof PDFRef) { if (!keep.has(o)) { keep.add(o); const v = ctx.lookup(o); if (v) stack.push(v); } } else if (o instanceof PDFDict || o instanceof PDFArray || o instanceof PDFStream) stack.push(o);
    };
    const t = ctx.trailerInfo;
    [t.Root, t.Info, t.Encrypt].forEach(push);
    while (stack.length) {
      const o = stack.pop();
      if (o instanceof PDFDict) for (const v of o.dict.values()) push(v);
      else if (o instanceof PDFArray) for (const v of o.array) push(v);
      else if (o instanceof PDFStream) push(o.dict);
    }
    let removed = 0;
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!keep.has(ref)) { ctx.delete(ref); removed++; }
    return removed;
  }
  function hashBytes(b) {
    let h = 0x811c9dc5;
    for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
    return h >>> 0;
  }
  function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  const SHARE = new Set([K.Font, K.FontDescriptor, K.ExtGState, K.Encoding, K.Pattern, K.Shading]);
  /* Merges identical streams (pictures, fonts, content), fonts and other resources: common after merging files. */
  function dedupe(ctx) {
    const alias = new Map();
    const canon = (r) => { let x = r; while (alias.has(x)) x = alias.get(x); return x; };
    const ser = (o) => {
      if (o instanceof PDFRef) { const r = canon(o); return `${r.objectNumber} ${r.generationNumber} R`; }
      if (o instanceof PDFDict) { const parts = []; for (const [k, v] of o.dict) if (k !== K.Length) parts.push(`${k} ${ser(v)}`); return `<<${parts.sort().join(' ')}>>`; }
      if (o instanceof PDFArray) return `[${o.array.map(ser).join(' ')}]`;
      return o == null ? 'null' : o.toString();
    };
    const fix = (o) => {
      const m = o instanceof PDFStream ? o.dict.dict : o instanceof PDFDict ? o.dict : null;
      if (m) { for (const [k, v] of m) { if (v instanceof PDFRef) { if (alias.has(v)) m.set(k, canon(v)); } else fix(v); } return; }
      if (o instanceof PDFArray) { const a = o.array; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v instanceof PDFRef) { if (alias.has(v)) a[i] = canon(v); } else fix(v); } }
    };
    let total = 0;
    for (let pass = 0; pass < 6; pass++) {
      const objs = ctx.enumerateIndirectObjects().filter(([ref]) => !alias.has(ref));
      const lens = new Map();
      for (const [, o] of objs) if (o instanceof PDFStream) { const l = o.getContents().length; lens.set(l, (lens.get(l) || 0) + 1); }
      const seen = new Map();
      let merged = 0;
      for (const [ref, o] of objs) {
        let key = null;
        if (o instanceof PDFStream) { const c = o.getContents(); if (lens.get(c.length) > 1) key = `s${c.length}:${hashBytes(c)}${ser(o.dict)}`; }
        else if (o instanceof PDFDict) { const t = look(ctx, o.get(K.Type)); if (SHARE.has(t) || (!t && o.has(K.FunctionType))) key = `d${ser(o)}`; }
        else if (o instanceof PDFArray) key = `a${ser(o)}`;
        if (!key) continue;
        const prev = seen.get(key);
        if (!prev) { seen.set(key, ref); continue; }
        if (o instanceof PDFStream && !sameBytes(o.getContents(), ctx.lookup(prev).getContents())) continue;
        alias.set(ref, prev);
        merged++;
      }
      if (!merged) break;
      total += merged;
      for (const [, o] of ctx.enumerateIndirectObjects()) fix(o);
    }
    return total;
  }
  /* Lossless: unwraps ASCII encodings, compresses unfiltered streams and redoes Deflate at level 9. */
  function repack(ctx, ref, s) {
    const d = s.dict;
    if (look(ctx, d.get(K.Type)) === K.Metadata) return 0; // XMP metadata stays readable (PDF/A wants it that way)
    const f = filtersOf(ctx, d);
    if (!f) return 0;
    const { names, parms } = f;
    const codec = names.length && CODEC.has(names[names.length - 1]) ? names[names.length - 1] : null;
    const wrap = codec ? names.slice(0, -1) : names;
    if (!wrap.every((x) => WRAP.has(x)) || (codec && !wrap.length)) return 0;
    if (wrap.slice(0, -1).some((x, i) => predictorOf(ctx, parms[i]))) return 0;
    const old = s.getContents();
    let data, filter, np = null;
    try {
      if (codec) {
        data = decodeChain(ctx, old, wrap, parms.slice(0, -1));
        filter = codec;
        np = parms[parms.length - 1];
      } else {
        data = fflate.zlibSync(decodeChain(ctx, old, wrap, parms), { level: 9 });
        filter = K.FlateDecode;
        const pr = wrap.length ? predictorOf(ctx, parms[wrap.length - 1]) : null;
        if (pr) np = ctx.obj({ Predictor: pr.p, Colors: pr.colors, BitsPerComponent: pr.bpc, Columns: pr.cols });
      }
    } catch (e) { return 0; }
    if (data.length + 24 >= old.length) return 0;
    const nd = ctx.obj({});
    for (const [k, v] of d.entries()) if (k !== K.Filter && k !== K.DecodeParms && k !== K.Length) nd.set(k, v);
    nd.set(K.Filter, filter);
    if (np) nd.set(K.DecodeParms, np);
    ctx.assign(ref, PDFRawStream.of(nd, data));
    return old.length - data.length;
  }
  /* Where the bytes are, to explain a file that can't shrink. */
  function breakdown(ctx, infos) {
    const b = { jpeg: 0, flate: 0, bilevel: 0, jpx: 0, other: 0, font: 0, rest: 0 };
    const fontFiles = new Set();
    const objs = ctx.enumerateIndirectObjects();
    for (const [, o] of objs) {
      if (o instanceof PDFDict && look(ctx, o.get(K.Type)) === K.FontDescriptor) for (const k of [K.FontFile, K.FontFile2, K.FontFile3]) { const v = o.get(k); if (v instanceof PDFRef) fontFiles.add(v); }
    }
    for (const [ref, o] of objs) {
      if (!(o instanceof PDFStream)) continue;
      const len = o.getContents().length;
      if (infos.has(ref)) b[infos.get(ref).kind] += len;
      else if (fontFiles.has(ref)) b.font += len;
      else b.rest += len;
    }
    b.images = b.jpeg + b.flate + b.bilevel + b.jpx + b.other;
    return b;
  }
  async function opens(bytes, pages) {
    const task = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false, disableAutoFetch: true, disableStream: true, verbosity: 0 });
    try {
      const pd = await task.promise;
      if (pd.numPages !== pages) return false;
      await pd.getPage(1);
      return true;
    } catch (e) { console.warn(e); return false; } finally { task.destroy(); }
  }

  /* Returns null when the file can't be opened for editing (locked or damaged); otherwise
     { bytes (null if the check failed), parts (size breakdown), done: { pictures, resized, shared } }. */
  async function compress(src, lvl, progress, label = 'Compressing') {
    const doc = await loadFresh(src);
    if (!doc) return null;
    const ctx = doc.context;
    const say = (i, n, t) => (progress ? progress.update(i, n, `${label}: ${t}`) : null);
    await say(null, null, 'looking inside…');
    if (!lvl.lossless) dropPrivate(ctx);
    sweep(ctx);
    const shared = dedupe(ctx);
    sweep(ctx);
    const infos = new Map(), parents = new Map();
    for (const [ref, o] of ctx.enumerateIndirectObjects()) {
      if (!(o instanceof PDFRawStream) || look(ctx, o.dict.get(K.Subtype)) !== K.Image) continue;
      infos.set(ref, imageInfo(ctx, o));
      const sm = o.dict.get(K.SMask);
      if (sm instanceof PDFRef) { if (!parents.has(sm)) parents.set(sm, []); parents.get(sm).push(ref); }
    }
    const parts = breakdown(ctx, infos);
    let meas;
    try { meas = measure(doc, ctx); } catch (e) { console.warn(e); meas = { sizes: new Map(), hidden: new Set(), pageSide: 11 }; }
    // A soft mask is drawn wherever its picture is; masks with Matte need their picture's exact size.
    const needs = new Map(), fixed = new Set();
    for (const [ref, info] of infos) if (!parents.has(ref) || meas.sizes.has(ref)) needs.set(ref, needOf(meas, ref, info.W, info.H));
    for (const [m, list] of parents) {
      const need = needs.get(m) || { x: 0, y: 0 };
      for (const p of list) { const u = needs.get(p); if (u) { need.x = Math.max(need.x, u.x); need.y = Math.max(need.y, u.y); } }
      needs.set(m, need);
      const ms = ctx.lookup(m);
      if (ms instanceof PDFStream && ms.dict.get(K.Matte)) { fixed.add(m); list.forEach((p) => fixed.add(p)); }
    }
    // Lossless keeps image samples and dimensions intact. It can still remove
    // stream wrappers, recompress Flate data and share identical objects.
    const jobs = lvl.lossless ? [] : [...infos].filter(([ref, i]) => i.plan && (parents.has(ref) || ctx.lookup(ref).getContents().length >= 6000));
    const touched = new Set();
    let pictures = 0, resized = 0;
    for (let k = 0; k < jobs.length; k++) {
      const [ref, info] = jobs[k];
      await say(k + 1, jobs.length, `picture ${k + 1} of ${jobs.length}`);
      const [tw, th] = fixed.has(ref) ? [info.W, info.H] : targetSize(info.W, info.H, needs.get(ref) || needOf(meas, ref, info.W, info.H), lvl);
      const mask = parents.has(ref) ? { canDrop: !meas.sizes.has(ref) } : null;
      let r = null;
      try { r = await squeezeImage(ctx, ctx.lookup(ref), info, tw, th, lvl, mask); } catch (e) { console.warn('Picture left as it was', e); }
      if (!r) continue;
      touched.add(ref);
      if (!mask) pictures++; // a soft mask is part of its picture
      if (r.drop) {
        for (const p of parents.get(ref)) { const ps = ctx.lookup(p); if (ps instanceof PDFStream && ps.dict.get(K.SMask) === ref) ps.dict.delete(K.SMask); }
        continue;
      }
      ctx.assign(ref, PDFRawStream.of(r.dict, r.bytes));
      if (tw < info.W || th < info.H) resized++;
    }
    await say(null, null, 'tidying up…');
    let k = 0;
    for (const [ref, o] of ctx.enumerateIndirectObjects()) {
      if (!(o instanceof PDFRawStream) || touched.has(ref)) continue;
      try { repack(ctx, ref, o); } catch (e) { console.warn(e); }
      if (++k % 25 === 0) await say(null, null, 'tidying up…');
    }
    sweep(ctx);
    await say(null, null, 'saving…');
    let bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    await say(null, null, 'checking the result…');
    if (!(await opens(bytes, src.pages))) bytes = null;
    return { bytes, parts, done: { pictures, resized, shared } };
  }

  /* Last resort: every page becomes a picture at the strength's resolution. */
  async function flatten(src, lvl, progress, label = 'Compressing') {
    if (lvl.lossless) return null;
    const out = await newDoc();
    for (let i = 0; i < src.pages; i++) {
      await addRasterPage(out, src, i, 0, lvl.flatDpi, lvl.flatQ);
      if (progress) await progress.update(i + 1, src.pages, `${label}: page ${i + 1} of ${src.pages}`);
    }
    const bytes = await out.save({ useObjectStreams: true, addDefaultPage: false });
    return (await opens(bytes, src.pages)) ? bytes : null;
  }

  return { compress, flatten, resample, lexOps };
})();

window.PDFToolkit = Object.assign(window.PDFToolkit || {}, { LEVELS, Squeeze });
