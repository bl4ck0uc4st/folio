/* ---------- Add watermark ---------- */
const WM_FONTS = [['helvetica', 'Sans'], ['times', 'Serif'], ['courier', 'Mono']];
const WM_COLORS = ['#7F8C8D', '#C0392B', '#1F5FAD', '#1E1E1E'];
/* Where the watermark goes on one page, in points from the top left of the page as shown.
   Text: [{ x, y }] are centers of each copy, plus the font size and the text's width at that size.
   Image: [{ x, y }] are centers too, with the picture's width and height. */
function wmLayout(o, W, H) {
  const rot = o.kind === 'text' ? -Number(o.angle || 0) : 0;
  const t = (rot * Math.PI) / 180, cos = Math.abs(Math.cos(t)), sin = Math.abs(Math.sin(t));
  let w, hgt, size = 0;
  if (o.kind === 'text') {
    const f = { family: o.font, bold: o.bold, italic: false, size: 1 };
    const w1 = Math.max(0.3, textWidth(winNormalize(o.text || ' '), f));
    const cap = fontMetrics(o.font, styleKey(o.bold, false)).capHeight / 1000;
    if (o.size === 'fit') {
      size = o.pos === 'tile' ? Math.min(W, H) / 12 : Math.min((0.8 * W) / (w1 * cos + cap * sin), (0.8 * H) / (w1 * sin + cap * cos), Math.min(W, H) * 0.4);
    } else size = Number(o.size) || 48;
    w = w1 * size;
    hgt = cap * size;
  } else {
    const ar = o.img ? o.img.h / o.img.w : 1;
    w = (W * (Number(o.imgSize) || 40)) / 100;
    hgt = w * ar;
    const k = Math.min(1, (0.92 * H) / hgt, (0.92 * W) / w);
    w *= k; hgt *= k;
  }
  const spots = [];
  if (o.pos !== 'tile') spots.push({ x: W / 2, y: H / 2 });
  else {
    // A brick pattern along the watermark's own direction, wide enough to cover the page.
    const du = w + Math.max(hgt * 1.6, 0.08 * Math.min(W, H)), dv = hgt * (o.kind === 'text' ? 4.2 : 1.8);
    const reach = Math.hypot(W, H) / 2 + Math.max(w, hgt);
    const c = Math.cos(t), s = Math.sin(t);
    for (let j = -Math.ceil(reach / dv); j <= Math.ceil(reach / dv); j++) {
      for (let i = -Math.ceil(reach / du) - 1; i <= Math.ceil(reach / du) + 1; i++) {
        const u = i * du + (j & 1 ? du / 2 : 0), v = j * dv;
        const x = W / 2 + u * c - v * s, y = H / 2 + u * s + v * c;
        if (x > -w / 2 && x < W + w / 2 && y > -w / 2 && y < H + w / 2) spots.push({ x, y });
      }
    }
  }
  return { spots, rot, size, w, h: hgt };
}

defineTool({
  id: 'watermark', group: 'edit', order: 4, icon: 'watermark',
  name: 'Add watermark', title: 'Add watermark',
  desc: 'Stamp text like DRAFT or CONFIDENTIAL, or your logo, across the pages of a PDF.',
  blurb: 'Stamp DRAFT, CONFIDENTIAL or a logo on every page.',
  accept: ['pdf'], multi: false, dz: 'You\u2019ll see the watermark on every page before you save.',
  state: {
    srcId: null, kind: 'text', text: 'CONFIDENTIAL', font: 'helvetica', bold: true, size: 'fit', color: '#C0392B',
    opacity: 0.25, angle: 45, pos: 'center', layer: 'over', pages: '', img: null, imgSize: 40, dims: [],
  },
  loadPrefs(p, pick) {
    const st = this.state;
    st.kind = pick(p.kind, ['text', 'image'], 'text');
    if (typeof p.text === 'string' && p.text.trim()) st.text = p.text.slice(0, 200);
    st.font = pick(p.font, WM_FONTS.map((f) => f[0]), 'helvetica');
    st.bold = p.bold !== false;
    st.size = pick(p.size, ['fit', 32, 56, 88], 'fit');
    if (/^#[0-9a-f]{6}$/i.test(p.color || '')) st.color = p.color;
    if (Number.isFinite(p.opacity)) st.opacity = clamp(p.opacity, 0.05, 1);
    st.angle = pick(p.angle, [45, 0, -45], 45);
    st.pos = pick(p.pos, ['center', 'tile'], 'center');
    st.layer = pick(p.layer, ['over', 'under'], 'over');
    st.imgSize = pick(p.imgSize, [20, 40, 70], 40);
  },
  savePrefs() {
    const st = this.state;
    return { kind: st.kind, text: st.text, font: st.font, bold: st.bold, size: st.size, color: st.color, opacity: st.opacity, angle: st.angle, pos: st.pos, layer: st.layer, imgSize: st.imgSize };
  },
  attach(src) { this.state.srcId = src.id; this.state.dims = []; },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  targets(src) {
    const st = this.state;
    if (!st.pages.trim()) return { set: new Set(Array.from({ length: src.pages }, (_, i) => i)), error: null };
    const { groups, error } = parseRanges(st.pages, src.pages);
    return { set: new Set(groups.flat()), error };
  },
  /* The preview drawn over one page thumbnail, in the page's own points. */
  overlay(svgEl, i, W, H, on) {
    const st = this.state;
    if (!on || (st.kind === 'image' && !st.img) || (st.kind === 'text' && !st.text.trim())) { svgEl.innerHTML = ''; return; }
    const L = wmLayout(st, W, H);
    const NS = 'http://www.w3.org/2000/svg';
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('opacity', String(st.opacity));
    for (const { x, y } of L.spots) {
      let el;
      if (st.kind === 'text') {
        el = document.createElementNS(NS, 'text');
        el.textContent = st.text;
        const cap = L.h;
        el.setAttribute('x', fmtN(x));
        el.setAttribute('y', fmtN(y + cap / 2));
        el.setAttribute('text-anchor', 'middle');
        el.setAttribute('font-size', fmtN(L.size));
        el.setAttribute('font-family', CSS_FAMILY[st.font]);
        el.setAttribute('font-weight', st.bold ? '700' : '400');
        el.setAttribute('fill', st.color);
        if (L.rot) el.setAttribute('transform', `rotate(${L.rot} ${fmtN(x)} ${fmtN(y)})`);
      } else {
        el = document.createElementNS(NS, 'image');
        el.setAttribute('href', st.img.url);
        el.setAttribute('x', fmtN(x - L.w / 2));
        el.setAttribute('y', fmtN(y - L.h / 2));
        el.setAttribute('width', fmtN(L.w));
        el.setAttribute('height', fmtN(L.h));
        el.setAttribute('preserveAspectRatio', 'none');
      }
      g.append(el);
    }
    svgEl.setAttribute('viewBox', `0 0 ${fmtN(W)} ${fmtN(H)}`);
    svgEl.replaceChildren(g);
  },
  view() {
    const st = this.state;
    const src = st.srcId && sources.get(st.srcId);
    if (!src) return { content: dropZone(this) };
    const NS = 'http://www.w3.org/2000/svg';
    const tiles = [];
    const grid = h('div', { class: 'grid pages wm-grid' });
    for (let i = 0; i < src.pages; i++) {
      const img = h('img', { alt: '', draggable: 'false' });
      const svgEl = document.createElementNS(NS, 'svg');
      svgEl.setAttribute('class', 'wm-svg');
      svgEl.setAttribute('preserveAspectRatio', 'none');
      svgEl.setAttribute('aria-hidden', 'true');
      const paper = h('div', { class: 'wm-paper' }, img, svgEl);
      const fit = h('div', { class: 'wm-fit' }, paper);
      const tile = h('div', { class: 'tile static wm-tile', 'data-page': String(i) }, h('div', { class: 'slot' }, fit), h('div', { class: 'tile-label' }, `${i + 1}`));
      const t = { i, svgEl, tile, paper, dims: st.dims[i] || null };
      fit._load = async () => {
        try {
          if (!t.dims) t.dims = st.dims[i] = await pageSize(src, i);
          const { w, h: hh } = t.dims;
          paper.style.aspectRatio = `${w} / ${hh}`;
          paper.classList.add(w >= hh ? 'wide' : 'tall');
          img.src = await getThumb(src, i, 420);
          paper.classList.add('loaded');
          paint(t);
        } catch (e) { console.warn(e); }
      };
      lazy.observe(fit);
      tiles.push(t);
      grid.append(tile);
    }
    const err = h('span', { class: 'field-error', id: 'wm-err' });
    const sum = summary('');
    const go2 = primary('Add watermark', () => this.run(src));
    const paint = (t) => {
      const on = this.targets(src).set.has(t.i);
      t.tile.classList.toggle('wm-off', !on);
      if (t.dims) this.overlay(t.svgEl, t.i, t.dims.w, t.dims.h, on);
    };
    const refresh = () => {
      const { set, error } = this.targets(src);
      err.textContent = error || '';
      const missing = st.kind === 'image' ? !st.img : !st.text.trim();
      go2.disabled = !!error || !set.size || missing;
      go2.title = missing ? (st.kind === 'image' ? 'Choose a picture first' : 'Type the watermark text first') : '';
      sum.textContent = error ? '' : set.size === src.pages ? (src.pages > 1 ? `All ${src.pages} pages` : '1 page') : `${plural(set.size, 'page')} of ${src.pages}`;
      for (const t of tiles) paint(t);
    };
    const set = (key, rerender = true) => (v) => { st[key] = v; savePrefs(); if (rerender) render(); else refresh(); };

    // Text or picture
    const textInput = h('input', { type: 'text', class: 'text wm-text', id: 'wm-text', value: st.text, maxlength: '200', placeholder: 'Watermark text', 'aria-label': 'Watermark text', spellcheck: 'false' });
    textInput.addEventListener('input', () => { st.text = textInput.value; refresh(); });
    textInput.addEventListener('change', () => savePrefs());
    const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,.png,.jpg,.jpeg', hidden: true, id: 'wm-image' });
    picker.addEventListener('change', async () => {
      const f = picker.files && picker.files[0];
      picker.value = '';
      if (!f) return;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const kind = sniffImage(bytes);
      if (kind !== 'png' && kind !== 'jpeg') { toast(`\u201c${f.name}\u201d isn\u2019t a PNG or JPG picture.`, 'warn'); return; }
      const url = URL.createObjectURL(new Blob([bytes], { type: `image/${kind}` }));
      try {
        const el = await loadImage(url);
        if (st.img) URL.revokeObjectURL(st.img.url);
        st.img = { bytes, url, w: el.naturalWidth, h: el.naturalHeight, name: f.name };
      } catch { URL.revokeObjectURL(url); toast(`Couldn\u2019t read \u201c${f.name}\u201d.`, 'error'); return; }
      render();
    });
    const what = st.kind === 'text'
      ? [field('Text', textInput),
        field('Font', h('div', { class: 'inline-group' },
          seg(WM_FONTS, st.font, set('font'), 'Font'),
          h('button', { type: 'button', class: `btn small wm-bold${st.bold ? ' on' : ''}`, 'aria-pressed': String(st.bold), title: 'Bold', onclick: () => set('bold')(!st.bold) }, 'B')))]
      : [field('Picture', h('div', { class: 'inline-group' }, picker,
        button(st.img ? 'Change picture\u2026' : 'Choose a PNG or JPG\u2026', 'image', () => picker.click(), 'btn small'),
        st.img ? h('span', { class: 'hint wm-imgname', title: st.img.name }, st.img.name) : null))];
    const colorInput = h('input', { type: 'color', class: 'wm-color', value: st.color, 'aria-label': 'Custom color', title: 'Custom color' });
    colorInput.addEventListener('input', () => { st.color = colorInput.value.toUpperCase(); refresh(); });
    colorInput.addEventListener('change', () => { savePrefs(); render(); });
    const swatches = h('div', { class: 'swatches wm-swatches' }, WM_COLORS.map((c) => h('button', {
      type: 'button', class: `swatch${st.color.toUpperCase() === c ? ' on' : ''}`, style: { background: c }, 'aria-label': `Color ${c}`, title: c, onclick: () => set('color')(c),
    })), colorInput);
    const range = h('input', { type: 'range', class: 'wm-range', min: '5', max: '100', step: '5', value: String(Math.round(st.opacity * 100)), 'aria-label': 'Opacity' });
    const pct = h('span', { class: 'wm-pct' }, `${Math.round(st.opacity * 100)}%`);
    range.addEventListener('input', () => { st.opacity = Number(range.value) / 100; pct.textContent = `${range.value}%`; refresh(); });
    range.addEventListener('change', () => savePrefs());
    const pagesInput = h('input', { type: 'text', class: 'text wm-pages', id: 'wm-pages', value: st.pages, placeholder: 'All pages', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pages' });
    pagesInput.addEventListener('input', () => { st.pages = pagesInput.value; refresh(); });
    const left = [
      field('Add', seg([['text', 'Text'], ['image', 'Picture']], st.kind, set('kind'), 'Watermark type')),
      ...what,
      st.kind === 'text' ? field('Color', swatches) : null,
      field('Size', st.kind === 'text'
        ? seg([['fit', 'Fit page'], [32, 'Small'], [56, 'Medium'], [88, 'Large']], st.size, set('size'), 'Text size')
        : seg([[20, 'Small'], [40, 'Medium'], [70, 'Large']], st.imgSize, set('imgSize'), 'Picture size')),
      field('Opacity', h('div', { class: 'inline-group wm-op' }, range, pct)),
      st.kind === 'text' ? field('Angle', seg([[45, 'Diagonal \u2197'], [-45, 'Diagonal \u2198'], [0, 'Flat']], st.angle, set('angle'), 'Angle')) : null,
      field('Place', seg([['center', 'Center'], ['tile', 'Tiled']], st.pos, set('pos'), 'Placement')),
      field('Layer', seg([['over', 'On top'], ['under', 'Behind']], st.layer, set('layer'), 'Layer')),
      field('Pages', pagesInput),
      err,
    ];
    refresh();
    return {
      actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; st.dims = []; })],
      content: h('div', null,
        h('p', { class: 'hint wm-note' }, `\u201c${src.name}\u201d, ${describe(src)}.`,
          st.layer === 'under' ? ' Behind the content, a watermark is hidden on scanned pages and under pictures.' : ''),
        grid),
      bar: bar(left, [sum, go2]),
    };
  },
  async run(src) {
    const st = this.state;
    const { set, error } = this.targets(src);
    if (error || !set.size) return;
    await runJob('Adding the watermark', async (b) => {
      let doc = await loadFresh(src);
      if (!doc) doc = await buildDoc(allRefs(src), null, b);
      await stampWatermark(doc, st, set, b);
      download(await saveDoc(doc, b), `${baseName(src.name)} (watermarked).pdf`);
    });
  },
});

/* Draws the watermark on the chosen pages. Text stays real text in a standard PDF font. */
async function stampWatermark(doc, o, pageSet, progress) {
  const fonts = new PdfFonts(doc);
  const img = o.kind === 'image' ? await embedAnyImage(doc, o.img.bytes) : null;
  if (o.kind === 'image' && !img) throw new Error('This picture can\u2019t be used');
  const pages = doc.getPages();
  let k = 0;
  for (const i of [...pageSet].sort((a, b) => a - b)) {
    const page = pages[i];
    if (!page) continue;
    const pc = new PCanvas(doc, page, fonts);
    const L = wmLayout(o, pc.width, pc.height);
    for (const { x, y } of L.spots) {
      pc.save();
      if (L.rot) pc.rotate(L.rot, x, y);
      if (o.kind === 'text') {
        pc.text(o.text, x - L.w / 2, y + L.h / 2, { family: o.font, bold: o.bold, italic: false, size: L.size, color: hexToRgb(o.color) || [0.5, 0.5, 0.5], opacity: o.opacity });
      } else {
        pc.image(img, x - L.w / 2, y - L.h / 2, L.w, L.h, o.opacity);
      }
      pc.restore();
    }
    pc.finish();
    if (o.layer === 'under') {
      // Move the new drawing in front of the page's own content, so it ends up behind it.
      const list = page.node.Contents();
      if (list instanceof PDFArray && list.size() > 1) {
        const mine = list.get(list.size() - 1);
        list.remove(list.size() - 1);
        list.insert(0, mine);
      }
    }
    if (progress) await progress.update(++k, pageSet.size, `Page ${k} of ${pageSet.size}`);
  }
}
window.PDFToolkit = Object.assign(window.PDFToolkit || {}, { wmLayout });
