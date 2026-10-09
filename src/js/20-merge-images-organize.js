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
