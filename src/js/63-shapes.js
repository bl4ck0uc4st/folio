/* ---------- Shapes (Word drawings and PowerPoint slides): DrawingML geometry, fills and outlines ---------- */
/* The 187 preset shapes come from ECMA-376's presetShapeDefinitions.xml (see tools/presets.py), stored compressed. */
let presetCache = null;
function presetDefs() {
  if (!presetCache) {
    try {
      const el = document.getElementById('preset-shapes');
      presetCache = el ? JSON.parse(new TextDecoder().decode(fflate.unzlibSync(base64ToBytes(el.textContent.trim())))) : {};
    } catch (e) {
      console.warn('Preset shapes unavailable', e);
      presetCache = {};
    }
  }
  return presetCache;
}
const ANG = Math.PI / 180 / 60000; // DrawingML angles are 60000ths of a degree
const RECT_DEF = { paths: [{ cmds: [['M', 'l', 't'], ['L', 'r', 't'], ['L', 'r', 'b'], ['L', 'l', 'b'], ['Z']] }] };

/* Geometry of an spPr: { def, av } from a preset (prstGeom) or a custom shape (custGeom). */
function parseGeometry(spPr) {
  const pg = kid(spPr, 'prstGeom');
  if (pg) {
    const name = at(pg, 'prst') || 'rect';
    const av = {};
    for (const g of kids(kid(pg, 'avLst'), 'gd')) {
      const m = (at(g, 'fmla') || '').trim().match(/^val\s+(-?[\d.]+)/);
      if (m) av[at(g, 'name')] = parseFloat(m[1]);
    }
    return { name, def: presetDefs()[name] || (name === 'rect' ? RECT_DEF : presetDefs().rect || RECT_DEF), av };
  }
  const cg = kid(spPr, 'custGeom');
  if (cg) {
    const gds = (el) => kids(el, 'gd').map((g) => [at(g, 'name'), at(g, 'fmla') || 'val 0']);
    const rect = kid(cg, 'rect');
    const def = {
      av: gds(kid(cg, 'avLst')), gd: gds(kid(cg, 'gdLst')),
      rect: rect ? ['l', 't', 'r', 'b'].map((k) => at(rect, k) || ({ l: 'l', t: 't', r: 'r', b: 'b' })[k]) : null,
      paths: kids(kid(cg, 'pathLst'), 'path').map((p) => {
        const q = { cmds: [] };
        if (at(p, 'w')) q.w = numAt(p, 'w', 0);
        if (at(p, 'h')) q.h = numAt(p, 'h', 0);
        if (at(p, 'fill') && at(p, 'fill') !== 'norm') q.fill = at(p, 'fill');
        if (at(p, 'stroke') === '0' || at(p, 'stroke') === 'false') q.stroke = 0;
        for (const c of p.children) {
          const pts = kids(c, 'pt').map((pt) => [at(pt, 'x') || '0', at(pt, 'y') || '0']);
          switch (c.localName) {
            case 'moveTo': if (pts[0]) q.cmds.push(['M', ...pts[0]]); break;
            case 'lnTo': if (pts[0]) q.cmds.push(['L', ...pts[0]]); break;
            case 'arcTo': q.cmds.push(['A', at(c, 'wR') || '0', at(c, 'hR') || '0', at(c, 'stAng') || '0', at(c, 'swAng') || '0']); break;
            case 'cubicBezTo': if (pts.length === 3) q.cmds.push(['C', ...pts.flat()]); break;
            case 'quadBezTo': if (pts.length === 2) q.cmds.push(['Q', ...pts.flat()]); break;
            case 'close': q.cmds.push(['Z']); break;
            default:
          }
        }
        return q;
      }),
    };
    return { name: 'custom', def, av: {} };
  }
  return { name: 'rect', def: RECT_DEF, av: {} };
}
/* A preset by name (for VML shapes and simple cases). */
const presetGeometry = (name, av = {}) => ({ name, def: presetDefs()[name] || RECT_DEF, av });

/* Evaluates the shape's guides for a w x h box (in EMU, the unit the formulas were written for). */
function shapeGuides(def, av, w, h) {
  const g = new Map();
  const ss = Math.min(w, h);
  g.set('l', 0); g.set('t', 0); g.set('r', w); g.set('b', h); g.set('w', w); g.set('h', h);
  g.set('hc', w / 2); g.set('vc', h / 2); g.set('ss', ss); g.set('ls', Math.max(w, h));
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) { g.set('wd' + n, w / n); g.set('hd' + n, h / n); g.set('ssd' + n, ss / n); }
  g.set('cd2', 10800000); g.set('cd4', 5400000); g.set('cd8', 2700000);
  g.set('3cd4', 16200000); g.set('3cd8', 8100000); g.set('5cd8', 13500000); g.set('7cd8', 18900000);
  const val = (tok) => {
    if (tok == null) return 0;
    if (g.has(tok)) return g.get(tok);
    const n = parseFloat(tok);
    return Number.isFinite(n) ? n : 0;
  };
  const evalF = (f) => {
    const [op, a, b, c] = String(f).trim().split(/\s+/);
    const x = val(a), y = val(b), z = val(c);
    switch (op) {
      case 'val': return x;
      case '*/': return z ? (x * y) / z : 0;
      case '+-': return x + y - z;
      case '+/': return z ? (x + y) / z : 0;
      case '?:': return x > 0 ? y : z;
      case 'abs': return Math.abs(x);
      case 'at2': return Math.atan2(y, x) / ANG;
      case 'cat2': return x * Math.cos(Math.atan2(z, y));
      case 'cos': return x * Math.cos(y * ANG);
      case 'max': return Math.max(x, y);
      case 'min': return Math.min(x, y);
      case 'mod': return Math.sqrt(x * x + y * y + z * z);
      case 'pin': return y < x ? x : y > z ? z : y;
      case 'sat2': return x * Math.sin(Math.atan2(z, y));
      case 'sin': return x * Math.sin(y * ANG);
      case 'sqrt': return Math.sqrt(Math.max(0, x));
      case 'tan': return x * Math.tan(y * ANG);
      default: return 0;
    }
  };
  for (const [n, f] of def.av || []) g.set(n, av && av[n] != null ? av[n] : evalF(f));
  // Some files give adjust values for names a preset spells differently ("adj" for "adj1").
  if (av) for (const [k, v] of Object.entries(av)) if (!g.has(k)) g.set(k, v);
  for (const [n, f] of def.gd || []) g.set(n, evalF(f));
  return val;
}

/* Outlines (in points, relative to the box's top-left) and the text rectangle of a geometry in a w x h box. */
function buildGeometry(geom, w, h) {
  const def = (geom && geom.def) || RECT_DEF;
  const W = Math.max(w, 0.01) * 12700, H = Math.max(h, 0.01) * 12700;
  const val = shapeGuides(def, geom && geom.av, W, H);
  const paths = [];
  for (const p of def.paths || []) {
    const pw = p.w || W, ph = p.h || H;
    const sx = w / pw, sy = h / ph;
    const segs = [];
    let cx = 0, cy = 0, open = true;
    const P = (x, y) => [x * sx, y * sy];
    for (const c of p.cmds) {
      switch (c[0]) {
        case 'M': cx = val(c[1]); cy = val(c[2]); segs.push(['M', ...P(cx, cy)]); break;
        case 'L': cx = val(c[1]); cy = val(c[2]); segs.push(['L', ...P(cx, cy)]); break;
        case 'C': {
          const v = c.slice(1).map(val);
          segs.push(['C', ...P(v[0], v[1]), ...P(v[2], v[3]), ...P(v[4], v[5])]);
          cx = v[4]; cy = v[5];
          break;
        }
        case 'Q': {
          // Quadratic to cubic.
          const [qx, qy, ex, ey] = c.slice(1).map(val);
          segs.push(['C', ...P(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy)), ...P(ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey)), ...P(ex, ey)]);
          cx = ex; cy = ey;
          break;
        }
        case 'A': {
          const wR = val(c[1]), hR = val(c[2]), st = val(c[3]) * ANG, sw = val(c[4]) * ANG;
          if (!(wR > 0 && hR > 0) || !sw) break;
          // The angles are true angles on the ellipse; Bezier arcs need the ellipse's own parameter.
          const param = (th) => { const t = Math.atan2(wR * Math.sin(th), hR * Math.cos(th)); return t + 2 * Math.PI * Math.round((th - t) / (2 * Math.PI)); };
          const t0 = param(st), t1 = param(st + sw);
          const ex = cx - wR * Math.cos(t0), ey = cy - hR * Math.sin(t0);
          const n = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 2) - 1e-9));
          const d = (t1 - t0) / n, k = (4 / 3) * Math.tan(d / 4);
          for (let i = 0; i < n; i++) {
            const a = t0 + i * d, b = a + d;
            const x0 = ex + wR * Math.cos(a), y0 = ey + hR * Math.sin(a);
            const x3 = ex + wR * Math.cos(b), y3 = ey + hR * Math.sin(b);
            segs.push(['C', ...P(x0 - k * wR * Math.sin(a), y0 + k * hR * Math.cos(a)), ...P(x3 + k * wR * Math.sin(b), y3 - k * hR * Math.cos(b)), ...P(x3, y3)]);
            cx = x3; cy = y3;
          }
          break;
        }
        case 'Z': segs.push(['Z']); open = false; break;
        default:
      }
    }
    paths.push({ segs, fill: p.fill || 'norm', stroke: p.stroke !== 0, open });
  }
  const r = def.rect ? def.rect.map((k) => val(k) / 12700) : [0, 0, w, h];
  return { paths, text: { l: r[0], t: r[1], r: r[2], b: r[3] }, w, h };
}
function tracePath(pc, segs, x, y) {
  for (const s of segs) {
    if (s[0] === 'M') pc.moveTo(x + s[1], y + s[2]);
    else if (s[0] === 'L') pc.lineTo(x + s[1], y + s[2]);
    else if (s[0] === 'C') pc.curveTo(x + s[1], y + s[2], x + s[3], y + s[4], x + s[5], y + s[6]);
    else if (s[0] === 'Z') pc.closePath();
  }
}

/* ---------- Fills and outlines ---------- */
const shadeColor = (c, mode) => {
  if (!c) return c;
  switch (mode) {
    case 'darken': return c.map((v) => v * 0.6);
    case 'darkenLess': return c.map((v) => v * 0.8);
    case 'lighten': return c.map((v) => v + (1 - v) * 0.4);
    case 'lightenLess': return c.map((v) => v + (1 - v) * 0.2);
    default: return c;
  }
};
/* Reads an a:ln. base: the theme's line (from a style reference) that the element's own settings override. */
const DASHES = { sysDot: [1, 1], sysDash: [3, 1], sysDashDot: [3, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1], dot: [1, 3], dash: [4, 3], lgDash: [8, 3], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3] };
function readLine(ln, theme, clrMap, phClr, base = null) {
  if (!ln) return base;
  const out = base ? { ...base } : { color: null, width: 0.75 };
  if (at(ln, 'w') != null) out.width = numAt(ln, 'w', 9525) / 12700;
  const cap = at(ln, 'cap');
  if (cap) out.cap = cap === 'rnd' ? 1 : cap === 'sq' ? 2 : 0;
  for (const c of ln.children) {
    switch (c.localName) {
      case 'noFill': return { none: true };
      case 'solidFill': { const col = colorIn(c, theme, clrMap, phClr); if (col) { out.color = col.rgb; out.alpha = col.alpha; } break; }
      case 'gradFill': { const f = readFill(ln, theme, clrMap, phClr); if (f && f.color) { out.color = f.color; out.alpha = f.alpha; } break; }
      case 'prstDash': { const v = at(c, 'val'); out.dash = v && v !== 'solid' ? DASHES[v] || [4, 3] : null; break; }
      case 'custDash': out.dash = kids(c, 'ds').flatMap((d) => [numAt(d, 'd', 100000) / 100000, numAt(d, 'sp', 100000) / 100000]); break;
      case 'round': out.join = 1; break;
      case 'bevel': out.join = 2; break;
      case 'miter': out.join = 0; break;
      case 'headEnd': case 'tailEnd': {
        const type = at(c, 'type');
        out[c.localName === 'headEnd' ? 'head' : 'tail'] = type && type !== 'none' ? { type, w: at(c, 'w') || 'med', len: at(c, 'len') || 'med' } : null;
        break;
      }
      default:
    }
  }
  return out;
}
/* A theme style entry (fill or line) picked by a style reference such as <a:fillRef idx="2"><a:schemeClr val="accent1"/></a:fillRef>. */
function themeFillRef(ref, theme, clrMap) {
  if (!ref) return null;
  const idx = numAt(ref, 'idx', 0);
  if (!idx) return null;
  const ph = colorIn(ref, theme, clrMap);
  const list = idx >= 1000 ? theme.bgFills : theme.fills;
  const el = list[(idx >= 1000 ? idx - 1000 : idx) - 1];
  if (!el) return ph ? { color: ph.rgb, alpha: ph.alpha } : null;
  return readFill({ children: [el] }, theme, clrMap, ph ? ph.rgb : null);
}
function themeLineRef(ref, theme, clrMap) {
  if (!ref) return null;
  const idx = numAt(ref, 'idx', 0);
  if (!idx) return null;
  const ph = colorIn(ref, theme, clrMap);
  const el = theme.lines[idx - 1];
  if (!el) return ph ? { color: ph.rgb, alpha: ph.alpha, width: 0.75 } : null;
  return readLine(el, theme, clrMap, ph ? ph.rgb : null);
}
/* Fill and outline of a shape: its own spPr settings over the theme styles it refers to. */
function shapePaint(spPr, styleEl, theme, clrMap) {
  let fill = readFill(spPr, theme, clrMap);
  if (!fill && styleEl) fill = themeFillRef(kid(styleEl, 'fillRef'), theme, clrMap);
  const base = styleEl ? themeLineRef(kid(styleEl, 'lnRef'), theme, clrMap) : null;
  let line = readLine(kid(spPr, 'ln'), theme, clrMap, null, base && !base.none ? base : null);
  if (line && line.none) line = null;
  if (line && !line.color) line = null;
  if (fill && fill.none) fill = null;
  return { fill, line };
}

/* Paints a built geometry at (x, y). fill: { color, alpha } | { gradient, angle, path } | { image, img } ; line: from readLine.
   store: the ImageStore, for picture fills. */
function paintGeometry(pc, G, x, y, fill, line, store) {
  const hasFill = fill && (fill.color || fill.gradient || fill.img);
  if (hasFill) {
    for (const p of G.paths) {
      if (p.fill === 'none' || !p.segs.length) continue;
      pc.save();
      if (fill.img && store) {
        tracePath(pc, p.segs, x, y);
        pc.clip();
        const img = store.map.get(fill.img.name);
        if (img) {
          const crop = fill.crop || [0, 0, 0, 0];
          const W = G.w / Math.max(0.01, 1 - crop[0] - crop[2]), H = G.h / Math.max(0.01, 1 - crop[1] - crop[3]);
          if (fill.alpha != null && fill.alpha < 1) pc.alpha(fill.alpha);
          pc.image(img, x - crop[0] * W, y - crop[1] * H, W, H);
        }
      } else if (fill.gradient && fill.gradient.length > 1) {
        tracePath(pc, p.segs, x, y);
        pc.clip();
        const stops = fill.gradient.map((s) => ({ pos: s.pos, rgb: shadeColor(s.rgb, p.fill) }));
        const alpha = fill.gradient.reduce((a, s) => a + (s.alpha ?? 1), 0) / fill.gradient.length;
        if (alpha < 0.999) pc.alpha(alpha);
        pc.gradient(stops, fill.path ? 'radial' : 'axial', x, y, G.w, G.h, fill.angle ?? 90, fill.focus);
      } else {
        const c = fill.color || (fill.gradient && fill.gradient[0].rgb);
        if (fill.alpha != null && fill.alpha < 1) pc.alpha(fill.alpha);
        pc.fillColor(shadeColor(c, p.fill));
        tracePath(pc, p.segs, x, y);
        pc.fill();
      }
      pc.restore();
    }
  }
  if (line && line.color && line.width > 0) {
    for (const p of G.paths) {
      if (!p.stroke || !p.segs.length) continue;
      pc.save();
      if (line.alpha != null && line.alpha < 1) pc.alpha(1, line.alpha);
      pc.strokeColor(line.color);
      pc.lineWidth(line.width);
      if (line.dash) pc.dash(line.dash.map((d) => d * Math.max(line.width, 0.5)));
      if (line.cap) pc.lineCap(line.cap);
      if (line.join != null) pc.lineJoin(line.join);
      tracePath(pc, p.segs, x, y);
      pc.stroke();
      pc.restore();
      if (p.open && (line.head || line.tail)) drawArrowEnds(pc, p.segs, x, y, line);
    }
  }
}
const ARROW_SIZE = { sm: 2, med: 3, lg: 5 };
/* Arrowheads at the start (head) and end (tail) of an open path. */
function drawArrowEnds(pc, segs, x, y, line) {
  const pts = [];
  for (const s of segs) {
    if (s[0] === 'M' || s[0] === 'L') pts.push([x + s[1], y + s[2]]);
    else if (s[0] === 'C') pts.push([x + s[1], y + s[2]], [x + s[3], y + s[4]], [x + s[5], y + s[6]]);
  }
  if (pts.length < 2) return;
  const end = (tip, from, spec) => {
    let k = from;
    const [tx, ty] = pts[tip];
    // The direction comes from the nearest point that isn't on top of the tip.
    while (pts[k] && Math.hypot(pts[k][0] - tx, pts[k][1] - ty) < 0.01) k += tip === 0 ? 1 : -1;
    if (!pts[k]) return;
    const dx = tx - pts[k][0], dy = ty - pts[k][1], d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d, nx = -uy, ny = ux;
    const lw = Math.max(line.width, 2);
    const L = lw * (ARROW_SIZE[spec.len] || 3), Wd = (lw * (ARROW_SIZE[spec.w] || 3)) / 2;
    const bx = tx - ux * L, by = ty - uy * L;
    pc.save();
    pc.fillColor(line.color);
    pc.strokeColor(line.color);
    pc.lineWidth(line.width);
    if (line.alpha != null && line.alpha < 1) pc.alpha(line.alpha, line.alpha);
    switch (spec.type) {
      case 'arrow':
        pc.lineJoin(0);
        pc.moveTo(bx + nx * Wd, by + ny * Wd); pc.lineTo(tx, ty); pc.lineTo(bx - nx * Wd, by - ny * Wd);
        pc.stroke();
        break;
      case 'oval': pc.ellipsePath(tx - (ux * L) / 2, ty - (uy * L) / 2, Wd, Wd); pc.fill(); break;
      case 'diamond':
        pc.moveTo(tx + (ux * L) / 2, ty + (uy * L) / 2); pc.lineTo(tx + nx * Wd, ty + ny * Wd); pc.lineTo(tx - (ux * L) / 2, ty - (uy * L) / 2); pc.lineTo(tx - nx * Wd, ty - ny * Wd); pc.closePath(); pc.fill();
        break;
      case 'stealth':
        pc.moveTo(tx, ty); pc.lineTo(bx + nx * Wd, by + ny * Wd); pc.lineTo(tx - ux * L * 0.6, ty - uy * L * 0.6); pc.lineTo(bx - nx * Wd, by - ny * Wd); pc.closePath(); pc.fill();
        break;
      default: // triangle
        pc.moveTo(tx, ty); pc.lineTo(bx + nx * Wd, by + ny * Wd); pc.lineTo(bx - nx * Wd, by - ny * Wd); pc.closePath(); pc.fill();
    }
    pc.restore();
  };
  if (line.head) end(0, 1, line.head);
  if (line.tail) end(pts.length - 1, pts.length - 2, line.tail);
}
/* Older call used by the Word converter: a preset by name with fill and outline. */
function paintShape(pc, geom, x, y, w, hgt, fill, line, store) {
  const g = typeof geom === 'string' ? presetGeometry(geom) : geom;
  paintGeometry(pc, buildGeometry(g, w, hgt), x, y, fill, line, store);
}

/* ---------- Pictures ---------- */
/* Pictures in the output PDF, embedded once each. */
class ImageStore {
  constructor(doc) { this.doc = doc; this.map = new Map(); this.failed = 0; }
  async get(img) {
    if (this.map.has(img.name)) return this.map.get(img.name);
    let out = null;
    const ext = (img.ext || '').toLowerCase();
    if (ext === 'emf' || ext === 'wmf' || ext === 'emz' || ext === 'wmz') out = typeof metafileImage === 'function' ? await metafileImage(this.doc, img) : null;
    else {
      const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml', webp: 'image/webp' }[ext];
      try { out = await embedAnyImage(this.doc, img.bytes, type); } catch (e) { console.warn(e); out = null; }
    }
    if (!out) this.failed++;
    this.map.set(img.name, out);
    return out;
  }
}
/* Draws a picture into a box, honoring cropping, rotation and flips. Pictures must be embedded first (ImageStore.get). */
function drawPicture(pc, store, item, x, y, w, hgt) {
  const img = store.map.get(item.img.name);
  if (!img) { drawPlaceholder(pc, x, y, w, hgt, 'Picture'); return; }
  pc.save();
  if (item.rot) pc.rotate(item.rot, x + w / 2, y + hgt / 2);
  if (item.flipH || item.flipV) { pc.translate(x + w / 2, y + hgt / 2); pc.transform(item.flipH ? -1 : 1, 0, 0, item.flipV ? -1 : 1, 0, 0); pc.translate(-(x + w / 2), -(y + hgt / 2)); }
  if (item.clipGeom) { tracePath(pc, buildGeometry(item.clipGeom, w, hgt).paths[0].segs, x, y); pc.clip(); }
  if (item.alpha != null && item.alpha < 1) pc.alpha(item.alpha);
  if (item.crop && item.crop.some((v) => Math.abs(v) > 0.0005)) {
    const [l, t, r, b] = item.crop;
    const W = w / Math.max(0.01, 1 - l - r), H = hgt / Math.max(0.01, 1 - t - b);
    pc.rectPath(x, y, w, hgt);
    pc.clip();
    pc.image(img, x - l * W, y - t * H, W, H);
  } else pc.image(img, x, y, w, hgt);
  pc.restore();
}
function drawPlaceholder(pc, x, y, w, hgt, label) {
  pc.save();
  pc.fillRect(x, y, w, hgt, [0.95, 0.95, 0.96]);
  pc.strokeColor([0.75, 0.77, 0.8]);
  pc.lineWidth(0.75);
  pc.dash([3, 2]);
  pc.rectPath(x + 0.4, y + 0.4, Math.max(0, w - 0.8), Math.max(0, hgt - 0.8));
  pc.stroke();
  pc.restore();
  if (w > 40 && hgt > 14) {
    const f = { family: 'helvetica', size: Math.min(10, hgt * 0.5), color: [0.5, 0.52, 0.56] };
    const tw2 = textWidth(label, f);
    pc.text(label, x + (w - tw2) / 2, y + hgt / 2 + f.size * 0.35, f);
  }
}
