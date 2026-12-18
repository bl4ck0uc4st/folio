/* ---------- Compress PDF ---------- */
/* Why a file didn't get smaller, in plain words. */
function compressWhy(src, r) {
  const p = r && r.parts;
  if (src.size < 60 * 1024) return 'Already small';
  if (!p) return 'Already compact';
  if (p.images < src.size * 0.25) return p.font > src.size * 0.4 ? 'Mostly fonts, already compact' : 'Mostly text, already compact';
  if (p.bilevel > p.images * 0.6) return 'Black-and-white scan, already compact';
  return 'Pictures are already compressed';
}
function compressDone(d) {
  if (d.pictures) return `${plural(d.pictures, 'picture')} made smaller`;
  if (d.shared) return 'Repeated pictures and fonts now shared';
  return 'Same quality, tidier file';
}
defineTool({
  id: 'compress', group: 'optimize', order: 1, icon: 'compress',
  name: 'Compress PDF', title: 'Compress PDF',
  desc: 'Make PDFs smaller for email and online forms.',
  blurb: 'Shrink big PDFs for email and online forms.',
  accept: ['pdf'], multi: true, dz: 'Scans, photos and exported Word or PowerPoint files usually shrink the most.',
  state: { items: [], level: 'balanced', flatten: false, results: {} },
  loadPrefs(p, pick) { this.state.level = pick(p.level, ['light', 'balanced', 'strong'], 'balanced'); this.state.flatten = p.flatten === true; },
  savePrefs() { return { level: this.state.level, flatten: this.state.flatten }; },
  attach(src) { this.state.items.push({ key: uid(), srcId: src.id, rot: 0 }); },
  live() { return itemsLive(this.state.items); },
  view() {
    const st = this.state;
    if (!st.items.length) return { content: dropZone(this) };
    let before = 0, after = 0, any = false;
    const rows = h('div', { class: 'rows' }, st.items.map((it) => {
      const src = sources.get(it.srcId);
      const r = st.results[it.key];
      before += src.size;
      after += r && r.better ? r.size : src.size;
      if (r) any = true;
      let result = null;
      if (r) {
        result = r.better
          ? [h('span', { class: 'was' }, fmtSize(src.size)), h('span', { class: 'to', 'aria-hidden': 'true' }, '→'), h('span', { class: 'size' }, fmtSize(r.size)), h('span', { class: 'saved' }, `−${clamp(Math.round((1 - r.size / src.size) * 100), 1, 99)}%`)]
          : h('span', { class: 'none' }, 'No smaller');
      }
      return h('div', { class: 'row', 'data-key': it.key },
        h('div', { class: 'slot' }, sheet(src, 0)),
        h('div', null,
          h('div', { class: 'row-name', title: src.name }, src.name),
          h('div', { class: 'row-meta' }, describe(src), willFlatten(src) && !st.flatten && !r ? h('span', { class: 'warn' }, ', locked, so pages may be flattened') : null),
          r ? h('div', { class: `row-note ${r.better ? 'ok' : 'why'}` }, r.better ? r.note : r.why) : null),
        h('div', { class: 'result' }, result),
        h('div', { class: 'row-actions' },
          r && r.better ? button('Save', 'download', () => download(r.bytes, r.name), 'btn small') : null,
          iconBtn('x', 'Remove', () => removeItem(st, it.key))));
    }));
    const reset = () => { st.results = {}; savePrefs(); render(); };
    const left = [
      field('Strength', seg([['light', 'Light', 'Best quality, smaller savings'], ['balanced', 'Balanced', 'Good for email and online forms'], ['strong', 'Strong', 'Smallest file, softer pictures']], st.level, (v) => { st.level = v; reset(); }, 'Compression strength')),
      check('Flatten pages', st.flatten, (v) => { st.flatten = v; reset(); }, st.flatten ? '(smallest file; text can no longer be selected)' : '(smallest file, but text becomes an image)'),
    ];
    const label = st.items.length > 1 ? 'Compress PDFs' : 'Compress PDF';
    const total = any ? `${plural(st.items.length, 'file')}: ${fmtSize(before)} → ${fmtSize(after)}` : `${plural(st.items.length, 'file')}, ${fmtSize(before)}`;
    return {
      actions: [addMoreBtn(), clearBtn(() => { st.items = []; st.results = {}; })],
      content: rows,
      bar: bar(left, [summary(total), primary(label, () => this.run())]),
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
        let r = null, bytes = null, flat = st.flatten;
        if (!flat) {
          r = await Squeeze.compress(src, lvl, b, label);
          if (r) bytes = r.bytes;
          else flat = true; // locked or damaged: the pages can only be copied as pictures
        }
        if (flat) bytes = await Squeeze.flatten(src, lvl, b, label);
        const size = bytes ? bytes.length : src.size;
        const saved = src.size - size;
        const better = !!bytes && saved >= src.size * 0.03 && saved >= 8192; // smaller savings aren't worth a new file
        let why = '';
        if (!better) why = r && !r.bytes ? "Couldn't make a safe smaller copy" : flat ? 'Flattening would not make it smaller' : compressWhy(src, r);
        const note = flat ? (st.flatten ? 'Pages flattened' : 'Locked, so pages were flattened') : better ? compressDone(r.done) : '';
        const res = { bytes: better ? bytes : null, size, better, note, why, name: `${baseName(src.name)} (compressed).pdf` };
        st.results[it.key] = res;
        if (better) good.push(res);
      }
      if (!good.length) {
        toast(st.flatten ? 'These files are already about as small as they get.' : st.level === 'strong' ? 'Nothing got smaller. Turn on Flatten pages to go further.' : 'Nothing got smaller. Try Strong, or turn on Flatten pages.', 'warn', 9000);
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
