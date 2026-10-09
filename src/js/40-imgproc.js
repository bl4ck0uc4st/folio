/* ---------- Image processing for scanned pages ---------- */
function grayOf(data, n) {
  const g = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  return g;
}
function boxBlur(src, w, hgt, r) {
  const tmp = new Float32Array(w * hgt), out = new Float32Array(w * hgt), d = 2 * r + 1;
  for (let y = 0; y < hgt; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / d;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[clamp(y, 0, hgt - 1) * w + x];
    for (let y = 0; y < hgt; y++) {
      out[y * w + x] = acc / d;
      acc += tmp[Math.min(hgt - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
function otsu(g) {
  const hist = new Float64Array(256);
  for (let i = 0; i < g.length; i++) hist[clamp(Math.round(g[i]), 0, 255)]++;
  const total = g.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; t = i; }
  }
  return t;
}
function decodeToCanvas(el, maxSide) {
  const W = el.naturalWidth || el.width, H = el.naturalHeight || el.height;
  const k = Math.min(1, maxSide / Math.max(W, H));
  const c = canvasFor(W * k, H * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(el, 0, 0, c.width, c.height);
  return c;
}

/* Finds the sheet of paper in a photo. Returns 4 corners (top-left, top-right, bottom-right, bottom-left) as fractions, or null. */
function detectQuad(el) {
  const c = decodeToCanvas(el, 360);
  const w = c.width, hgt = c.height, n = w * hgt;
  const data = c.getContext('2d').getImageData(0, 0, w, hgt).data;
  freeCanvas(c);
  const g = boxBlur(grayOf(data, n), w, hgt, 2);
  const t = otsu(g);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = g[i] > t ? 1 : 0;
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  let best = null, next = 0;
  for (let s = 0; s < n; s++) {
    if (!mask[s] || label[s]) continue;
    next++;
    let top = 0, area = 0;
    stack[top++] = s;
    label[s] = next;
    const comp = { area: 0, tl: [0, 0, Infinity], br: [0, 0, -Infinity], tr: [0, 0, -Infinity], bl: [0, 0, Infinity], edges: 0 };
    while (top) {
      const p = stack[--top];
      const x = p % w, y = (p / w) | 0;
      area++;
      if (x === 0 || y === 0 || x === w - 1 || y === hgt - 1) comp.edges++;
      const sp = x + y, df = x - y;
      if (sp < comp.tl[2]) comp.tl = [x, y, sp];
      if (sp > comp.br[2]) comp.br = [x, y, sp];
      if (df > comp.tr[2]) comp.tr = [x, y, df];
      if (df < comp.bl[2]) comp.bl = [x, y, df];
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = next; stack[top++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = next; stack[top++] = p + 1; }
      if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = next; stack[top++] = p - w; }
      if (y < hgt - 1 && mask[p + w] && !label[p + w]) { label[p + w] = next; stack[top++] = p + w; }
    }
    comp.area = area;
    if (!best || area > best.area) best = comp;
  }
  if (!best || best.area < 0.12 * n) return null;
  const q = [best.tl, best.tr, best.br, best.bl].map(([x, y]) => [(x + 0.5) / w, (y + 0.5) / hgt]);
  const area = Math.abs(polyArea(q));
  if (area < 0.12 || area > 0.97) return null;
  // The quad should be roughly as big as the paper we found (otherwise the shape is odd).
  if (area < 0.55 * (best.area / n)) return null;
  if (!isConvex(q)) return null;
  return q;
}
function polyArea(q) {
  let a = 0;
  for (let i = 0; i < q.length; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % q.length]; a += x1 * y2 - x2 * y1; }
  return a / 2;
}
function isConvex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i], [bx, by] = q[(i + 1) % 4], [cx, cy] = q[(i + 2) % 4];
    const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (Math.abs(z) < 1e-9) continue;
    if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

/* Solves for the projective transform that maps the output rectangle onto the paper in the photo. */
function homography(dst, src) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i], [x, y] = src[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    const piv = A[c][c] || 1e-12;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / piv;
      if (!f) continue;
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((v, i) => v / (A[i][i] || 1e-12));
}
/* Straightens the paper: returns a new canvas showing just the quad, as a flat rectangle. */
function warpQuad(srcCanvas, quad, maxSide) {
  const W = srcCanvas.width, H = srcCanvas.height;
  const P = quad.map(([x, y]) => [x * W, y * H]);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let ow = Math.max(dist(P[0], P[1]), dist(P[3], P[2])), oh = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const k = Math.min(1, maxSide / Math.max(ow, oh));
  ow = Math.max(8, Math.round(ow * k)); oh = Math.max(8, Math.round(oh * k));
  const Hm = homography([[0, 0], [ow, 0], [ow, oh], [0, oh]], P);
  const src = srcCanvas.getContext('2d').getImageData(0, 0, W, H).data;
  const out = canvasFor(ow, oh);
  const octx = out.getContext('2d');
  const img = octx.createImageData(ow, oh);
  const d = img.data;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = Hm;
  for (let v = 0; v < oh; v++) {
    let nx = h1 * v + h2, ny = h4 * v + h5, den = h7 * v + 1;
    let o = v * ow * 4;
    for (let u = 0; u < ow; u++, o += 4) {
      const x = nx / den, y = ny / den;
      nx += h0; ny += h3; den += h6;
      const x0 = clamp(Math.floor(x), 0, W - 2), y0 = clamp(Math.floor(y), 0, H - 2);
      const fx = clamp(x - x0, 0, 1), fy = clamp(y - y0, 0, 1);
      const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      d[o] = src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11;
      d[o + 1] = src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11;
      d[o + 2] = src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11;
      d[o + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

/* Clean-up looks for scans: "document" whitens the paper and removes shadows, keeping ink colors. */
function applyScanFilter(canvas, kind) {
  if (!kind || kind === 'original') return;
  const w = canvas.width, hgt = canvas.height;
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, w, hgt);
  const d = img.data;
  // Estimate the paper color across the page on a coarse grid (bright maximum, then smoothed).
  const s = Math.max(4, Math.round(Math.max(w, hgt) / 180));
  const sw = Math.ceil(w / s), sh = Math.ceil(hgt / s);
  const bgs = [new Float32Array(sw * sh), new Float32Array(sw * sh), new Float32Array(sw * sh)];
  for (let y = 0; y < hgt; y++) {
    const gy = (y / s) | 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, gi = gy * sw + ((x / s) | 0);
      if (d[i] > bgs[0][gi]) bgs[0][gi] = d[i];
      if (d[i + 1] > bgs[1][gi]) bgs[1][gi] = d[i + 1];
      if (d[i + 2] > bgs[2][gi]) bgs[2][gi] = d[i + 2];
    }
  }
  const dilate = (a) => {
    const o = new Float32Array(a.length);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = clamp(y + dy, 0, sh - 1), xx = clamp(x + dx, 0, sw - 1);
        if (a[yy * sw + xx] > m) m = a[yy * sw + xx];
      }
      o[y * sw + x] = m;
    }
    return o;
  };
  for (let c = 0; c < 3; c++) bgs[c] = boxBlur(dilate(dilate(bgs[c])), sw, sh, 2);
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    curve[i] = 255 * (t >= 0.9 ? 1 : Math.pow(t / 0.9, 1.8));
  }
  for (let y = 0; y < hgt; y++) {
    const fy = clamp(y / s - 0.5, 0, sh - 1), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp(x / s - 0.5, 0, sw - 1), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const i = (y * w + x) * 4;
      const v = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const a = bgs[c];
        const bg = (a[y0 * sw + x0] * (1 - tx) + a[y0 * sw + x1] * tx) * (1 - ty) + (a[y1 * sw + x0] * (1 - tx) + a[y1 * sw + x1] * tx) * ty;
        v[c] = clamp((d[i + c] / Math.max(40, bg)) * 255, 0, 255);
      }
      if (kind === 'document') {
        d[i] = curve[v[0] | 0]; d[i + 1] = curve[v[1] | 0]; d[i + 2] = curve[v[2] | 0];
      } else {
        const lum = 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2];
        let out;
        if (kind === 'bw') out = lum < 150 ? 0 : lum > 200 ? 255 : ((lum - 150) / 50) * 255;
        else out = curve[lum | 0];
        d[i] = d[i + 1] = d[i + 2] = out;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}
function rotateCanvas(c, rot) {
  rot = norm(rot);
  if (!rot) return c;
  const out = canvasFor(rot % 180 ? c.height : c.width, rot % 180 ? c.width : c.height);
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(c, -c.width / 2, -c.height / 2);
  freeCanvas(c);
  return out;
}
/* Full pipeline for one scanned page. */
async function processScan(pageObj, filter, maxSide) {
  const el = await blobToImage(pageObj.blob);
  const src = decodeToCanvas(el, Math.max(maxSide * 1.25, 1200));
  let out = pageObj.quad ? warpQuad(src, pageObj.quad, maxSide) : null;
  if (out) freeCanvas(src);
  else {
    const k = Math.min(1, maxSide / Math.max(src.width, src.height));
    if (k < 1) { out = canvasFor(src.width * k, src.height * k); out.getContext('2d').drawImage(src, 0, 0, out.width, out.height); freeCanvas(src); }
    else out = src;
  }
  applyScanFilter(out, filter);
  return rotateCanvas(out, pageObj.rot || 0);
}
