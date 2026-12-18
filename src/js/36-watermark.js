/* ---------- Add watermark ---------- */
const WM_FONTS = [['helvetica', 'Sans'], ['times', 'Serif'], ['courier', 'Mono']];
const WM_COLORS = ['#7F8C8D', '#C0392B', '#1F5FAD', '#1E1E1E'];
/* Where the watermark goes on one page, in points from the top left of the page as shown.
   Text: [{ x, y }] are centers of each copy, plus the font size and the text's width at that size.
   Image: [{ x, y }] are centers too, with the picture's width and height. */
function wmLayout(o, W, H) {
  const rot = -Number((o.kind === 'text' ? o.angle : o.imgAngle) || 0);
  const t = (rot * Math.PI) / 180, cos = Math.abs(Math.cos(t)), sin = Math.abs(Math.sin(t));
  let w, hgt, size = 0;
  if (o.kind === 'text') {
    const f = { family: o.font, bold: o.bold, italic: false, size: 1 };
    const w1 = Math.max(0.3, textWidth(winNormalize(o.text || ' '), f));
    const cap = fontMetrics(o.font, styleKey(o.bold, false)).capHeight / 1000;
    const pct = (o.sizePct || 80) / 100;
    const fit = Math.min(pct * W / (w1 * cos + cap * sin), 0.9 * H / (w1 * sin + cap * cos), Math.min(W, H) * 0.4);
    size = o.size === 'fit' ? (o.pos === 'tile' ? Math.min(W, H) * pct / 9.6 : fit) : Number(o.size) || 48;
    w = w1 * size;
    hgt = cap * size;
  } else {
    const ar = o.img ? o.img.h / o.img.w : 1;
    w = (W * (Number(o.imgSize) || 40)) / 100;
    hgt = w * ar;
    const k = Math.min(1, (0.9 * H) / (w * sin + hgt * cos), (0.9 * W) / (w * cos + hgt * sin));
    w *= k; hgt *= k;
  }
  const spots = [];
  if (o.pos !== 'tile') {
    const inset = 0.05 * H + (w * sin + hgt * cos) / 2;
    spots.push({ x: W / 2, y: o.pos === 'top' ? inset : o.pos === 'bottom' ? H - inset : H / 2 });
  }
  else {
    // A brick pattern along the watermark's own direction, wide enough to cover the page.
    const du = w + Math.max(hgt * 1.6, 0.08 * Math.min(W, H));
    const dv = Math.max(hgt * (o.kind === 'text' ? 4.2 : 1.8), Math.max(W, H) / 26);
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
  name: 'Watermark PDF', title: 'Watermark PDF',
  desc: 'Preview a text or image watermark and apply it to selected pages.',
  blurb: 'Stamp text or a logo on your pages.',
  accept: ['pdf'], multi: false, dz: 'You\u2019ll see the watermark on every page before you save.',
  state: {
    srcId: null, kind: 'text', text: 'CONFIDENTIAL', font: 'helvetica', bold: true, size: 'fit', color: '#C0392B',
    opacity: 0.25, angle: 45, pos: 'center', layer: 'over', pages: '', img: null, imgSize: 40, imgAngle: 0, sizePct: 80, preview: 0, dims: [],
  },
  loadPrefs(p, pick) {
    const st = this.state;
    st.kind = pick(p.kind, ['text', 'image'], 'text');
    st.font = pick(p.font, WM_FONTS.map((f) => f[0]), 'helvetica');
    st.bold = p.bold !== false;
    st.size = pick(p.size, ['fit', 32, 56, 88], 'fit');
    if (/^#[0-9a-f]{6}$/i.test(p.color || '')) st.color = p.color;
    if (Number.isFinite(p.opacity)) st.opacity = clamp(p.opacity, 0.01, 1);
    for (const k of ['angle', 'imgAngle']) if (Number.isFinite(p[k])) st[k] = clamp(p[k], -90, 90);
    for (const k of ['sizePct', 'imgSize']) if (Number.isFinite(p[k])) st[k] = clamp(p[k], 5, 90);
    st.pos = pick(p.pos, ['top', 'center', 'bottom', 'tile'], 'center');
    st.layer = pick(p.layer, ['over', 'under'], 'over');
  },
  savePrefs() {
    const st = this.state;
    return { kind: st.kind, font: st.font, bold: st.bold, size: st.size, sizePct: st.sizePct, color: st.color, opacity: st.opacity, angle: st.angle, pos: st.pos, layer: st.layer, imgSize: st.imgSize, imgAngle: st.imgAngle };
  },
  attach(src) {
    if (this.state.img) URL.revokeObjectURL(this.state.img.url);
    Object.assign(this.state, { srcId: src && src.id, dims: [], pages: '', preview: 0, img: null });
  },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  targets(src) {
    const st = this.state;
    if (!st.pages.trim()) return { set: new Set(Array.from({ length: src.pages }, (_, i) => i)), error: null };
    const { groups, error } = parseRanges(st.pages, src.pages);
    return { set: new Set(groups.flat()), error: error || (!groups.length ? 'Enter a page or range.' : null) };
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
      } else {
        el = document.createElementNS(NS, 'image');
        el.setAttribute('href', st.img.url);
        el.setAttribute('x', fmtN(x - L.w / 2));
        el.setAttribute('y', fmtN(y - L.h / 2));
        el.setAttribute('width', fmtN(L.w));
        el.setAttribute('height', fmtN(L.h));
        el.setAttribute('preserveAspectRatio', 'none');
      }
      if (L.rot) el.setAttribute('transform', `rotate(${L.rot} ${fmtN(x)} ${fmtN(y)})`);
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
    const previewImage = h('img', { alt: '', draggable: 'false' });
    const previewInk = document.createElementNS(NS, 'svg');
    previewInk.setAttribute('class', 'wm-svg');
    const preview = h('div', { class: 'wm-preview' }, previewImage, previewInk);
    const caption = h('div', { class: 'hint', 'aria-live': 'polite' });
    let selected = this.targets(src).set;
    let showing = -1;
    const updatePreview = async () => {
      const i = st.preview;
      const on = selected.has(i);
      caption.textContent = `Preview · Page ${i + 1} of ${src.pages}` + (on ? '' : ' · No watermark');
      if (showing !== i) {
        showing = i;
        previewImage.removeAttribute('src');
        previewInk.replaceChildren();
        try {
          const [dims, url] = await Promise.all([pageSize(src, i), getThumb(src, i, 1400)]);
          if (st.preview !== i || src.id !== st.srcId) return;
          st.dims[i] = dims;
          previewImage.src = url;
        } catch { caption.textContent = 'Couldn’t preview this page.'; return; }
      }
      const d = st.dims[i];
      if (d) this.overlay(previewInk, i, d.w, d.h, selected.has(i));
    };
    for (let i = 0; i < src.pages; i++) {
      const img = h('img', { alt: '', draggable: 'false' });
      const svgEl = document.createElementNS(NS, 'svg');
      svgEl.setAttribute('class', 'wm-svg');
      svgEl.setAttribute('preserveAspectRatio', 'none');
      svgEl.setAttribute('aria-hidden', 'true');
      const paper = h('div', { class: 'wm-paper' }, img, svgEl);
      const fit = h('div', { class: 'wm-fit' }, paper);
      const tile = h('button', {
        type: 'button', class: 'tile wm-tile', 'data-page': String(i), 'aria-label': `Preview page ${i + 1}`,
        onclick: () => { st.preview = i; refresh(); },
      }, h('div', { class: 'slot' }, fit), h('div', { class: 'tile-label' }, `${i + 1}`));
      const t = { i, svgEl, tile, paper, dims: st.dims[i] || null };
      fit._load = async () => {
        try {
          if (!t.dims) t.dims = await pageSize(src, i);
          if (src.id !== st.srcId || !fit.isConnected) return;
          st.dims[i] = t.dims;
          const { w, h: hh } = t.dims;
          paper.style.aspectRatio = `${w} / ${hh}`;
          paper.classList.add(w >= hh ? 'wide' : 'tall');
          img.src = await getThumb(src, i, 170);
          paper.classList.add('loaded');
          paint(t);
        } catch (e) { console.warn(e); }
      };
      lazy.observe(fit);
      tiles.push(t);
      grid.append(tile);
    }
    const err = h('span', { class: 'field-error', id: 'wm-err', role: 'alert' });
    const sum = summary('');
    const go2 = primary('Add watermark', () => this.run(src));
    const paint = (t) => {
      const on = selected.has(t.i);
      t.tile.classList.toggle('wm-off', !on);
      t.tile.classList.toggle('selected', t.i === st.preview);
      t.tile.setAttribute('aria-pressed', String(t.i === st.preview));
      if (t.dims) this.overlay(t.svgEl, t.i, t.dims.w, t.dims.h, on);
    };
    const refresh = (followRange = false) => {
      const { set, error } = this.targets(src);
      selected = set;
      if (followRange && !error) st.preview = set.values().next().value || 0;
      err.textContent = error || '';
      const missing = st.kind === 'image' ? !st.img : !st.text.trim();
      go2.disabled = !!error || !set.size || missing;
      go2.title = missing ? (st.kind === 'image' ? 'Choose a picture first' : 'Type the watermark text first') : '';
      sum.textContent = error ? '' : set.size === src.pages ? (src.pages > 1 ? `All ${src.pages} pages` : '1 page') : `${plural(set.size, 'page')} of ${src.pages}`;
      for (const t of tiles) paint(t);
      updatePreview();
    };
    const set = (key, rerender = true) => (v) => { st[key] = v; savePrefs(); if (rerender) render(); else refresh(); };

    // Text or picture
    const textInput = h('input', { type: 'text', class: 'text wm-text', id: 'wm-text', value: st.text, maxlength: '200', placeholder: 'Watermark text', 'aria-label': 'Watermark text', spellcheck: 'false' });
    textInput.addEventListener('input', () => { st.text = textInput.value; refresh(); });
    const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,.png,.jpg,.jpeg', hidden: true, id: 'wm-image', 'aria-label': 'Logo' });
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
        if (src.id !== st.srcId || !picker.isConnected) { URL.revokeObjectURL(url); return; }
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
    const slider = (title, key, min, max, unit, factor = 1) => {
      const range = h('input', { type: 'range', class: 'wm-range', min, max, value: Math.round(st[key] * factor), 'aria-label': title });
      const readout = h('output', { class: 'wm-pct' }, range.value + unit);
      range.addEventListener('input', () => {
        st[key] = Number(range.value) / factor;
        readout.textContent = range.value + unit;
        refresh();
      });
      range.addEventListener('change', () => savePrefs());
      return field(title, h('div', { class: 'inline-group wm-op' }, range, readout));
    };
    const pagesInput = h('input', { type: 'text', class: 'text wm-pages', id: 'wm-pages', value: st.pages, placeholder: 'All pages or 1, 3-5', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pages' });
    pagesInput.addEventListener('input', () => { st.pages = pagesInput.value; refresh(true); });
    const left = [
      field('Add', seg([['text', 'Text'], ['image', 'Picture']], st.kind, set('kind'), 'Watermark type')),
      ...what,
      st.kind === 'text' ? field('Color', swatches) : null,
      st.kind === 'text' && field('Preset', seg([['fit', 'Fit page'], [32, '32 pt'], [56, '56 pt'], [88, '88 pt']], st.size, set('size'), 'Text size')),
      (st.kind === 'image' || st.size === 'fit') && slider('Size', st.kind === 'image' ? 'imgSize' : 'sizePct', 5, 90, '%'),
      slider('Opacity', 'opacity', 1, 100, '%', 100),
      slider('Angle', st.kind === 'image' ? 'imgAngle' : 'angle', -90, 90, '°'),
      field('Place', seg([['top', 'Top'], ['center', 'Center'], ['bottom', 'Bottom'], ['tile', 'Tiled']], st.pos, set('pos'), 'Position')),
      field('Layer', seg([['over', 'On top'], ['under', 'Behind']], st.layer, set('layer'), 'Layer')),
      field('Pages', pagesInput),
      err,
      st.layer === 'under' && hint('Scanned pages and pictures can hide a watermark placed behind the content.'),
      src.signed && h('span', { class: 'wm-caution' }, 'Adding a watermark can invalidate digital signatures.'),
      src.encrypted && h('span', { class: 'wm-caution' }, 'The new copy will be unlocked.'),
    ];
    refresh();
    return {
      actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { this.attach(null); st.text = 'CONFIDENTIAL'; })],
      content: h('div', { class: 'wm-layout' },
        h('div', { class: 'wm-stage' }, preview, caption, grid),
        h('div', { class: 'wm-controls' }, left)),
      bar: bar([h('span', { class: 'hint wm-filename', title: src.name }, src.name)], [sum, go2]),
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
