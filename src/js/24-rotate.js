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
