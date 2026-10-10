/* ---------- Word, PowerPoint and Excel to PDF (tools) ---------- */
function toPdfTool(fullSpec) {
  const { state: extraState, ...spec } = fullSpec;
  return defineTool({
    group: 'topdf', multi: true,
    attach(src) { this.state.items.push({ key: uid(), srcId: src.id }); },
    live() { return itemsLive(this.state.items); },
    view() {
      const st = this.state;
      if (!st.items.length) return { content: dropZone(this) };
      const rows = h('div', { class: 'rows' }, st.items.map((it) => {
        const src = sources.get(it.srcId);
        return h('div', { class: 'row', 'data-key': it.key },
          h('div', { class: 'slot' }, fileSheet(src.kind)),
          h('div', null,
            h('div', { class: 'row-name', title: src.name }, src.name),
            h('div', { class: 'row-meta' }, describe(src))),
          h('div', { class: 'result' }, h('span', { class: 'conv-arrow', html: ICON.chevron }), typeChip('pdf', 'md'), h('span', { class: 'conv-name' }, `${baseName(src.name)}.pdf`)),
          h('div', { class: 'row-actions' }, iconBtn('x', 'Remove', () => removeItem(st, it.key))));
      }));
      makeSortable(rows, st.items, null, '.row');
      return {
        actions: [addMoreBtn(), clearBtn(() => { st.items = []; })],
        content: h('div', null, rows, h('p', { class: 'hint conv-note' }, spec.note)),
        bar: bar(spec.options ? spec.options.call(this) : [], [summary(plural(st.items.length, 'file')), primary(spec.button, () => this.run())]),
      };
    },
    async run() {
      const st = this.state;
      const notes = new Set();
      const failed = [];
      await runJob('Converting', async (b) => {
        const files = [];
        for (let f = 0; f < st.items.length; f++) {
          const src = sources.get(st.items[f].srcId);
          const label = st.items.length > 1 ? `File ${f + 1} of ${st.items.length}: ` : '';
          try {
            const r = await spec.convert.call(this, src, { async update(i, n, t) { await b.update(i, n, label + t); } });
            for (const n of r.notes || []) notes.add(n);
            files.push({ name: `${baseName(src.name)}.pdf`, data: r.pdf });
          } catch (e) {
            console.error(e);
            failed.push(`“${src.name}”: ${e.message || e}`);
          }
        }
        if (!files.length) throw new Error(failed.join(' '));
        if (files.length === 1) download(files[0].data, files[0].name);
        else { await b.update(null, null, 'Packing the ZIP file…'); download(await makeZip(files), `${spec.zipName}.zip`); }
      });
      if (failed.length) toast(`Skipped ${failed.join(' ')}`, 'error', 12000);
      if (notes.size) toast(`Heads up: ${[...notes].join('; ')}.`, 'warn', 10000);
    },
    ...spec,
    state: { items: [], ...(extraState || {}) },
  });
}

toPdfTool({
  id: 'word2pdf', order: 3, chip: ['docx', 'pdf'], accept: ['docx'], zipName: 'PDFs from Word',
  name: 'Word to PDF', title: 'Word to PDF',
  desc: 'Turn Word documents (.docx) into PDFs, laid out on this Mac. Nothing is uploaded.',
  blurb: 'PDFs from .docx files.',
  dz: 'Drop .docx files. Each becomes its own PDF.',
  button: 'Convert to PDF',
  note: 'Fonts Word uses are matched with close look-alikes. For a pixel-perfect copy of a complex layout, Word’s own File › Save As › PDF is still the gold standard.',
  async convert(src, progress) { return docxToPdf(src.bytes, progress); },
});
toPdfTool({
  id: 'ppt2pdf', order: 4, chip: ['pptx', 'pdf'], accept: ['pptx'], zipName: 'PDFs from PowerPoint',
  name: 'PowerPoint to PDF', title: 'PowerPoint to PDF',
  desc: 'Turn presentations (.pptx) into PDFs, one slide per page. Hidden slides are left out.',
  blurb: 'PDFs from .pptx slides.',
  dz: 'Drop .pptx files. Each becomes its own PDF.',
  button: 'Convert to PDF',
  note: 'Animations and videos become still pages. Charts show as gray boxes for now.',
  async convert(src, progress) { return pptxToPdf(src.bytes, progress); },
});
toPdfTool({
  id: 'xls2pdf', order: 5, chip: ['xlsx', 'pdf'], accept: ['xlsx', 'csv'], zipName: 'PDFs from Excel',
  name: 'Excel to PDF', title: 'Excel to PDF',
  desc: 'Turn spreadsheets (.xlsx or .csv) into PDFs, with every visible sheet in order.',
  blurb: 'PDFs from .xlsx and .csv files.',
  dz: 'Drop .xlsx or .csv files. Each becomes its own PDF.',
  button: 'Convert to PDF',
  note: 'Uses the print area and page setup saved in the file. Formulas show the values Excel last calculated.',
  state: { fit: 'width', grid: false },
  loadPrefs(p, pick) { this.state.fit = pick(p.fit, ['width', 'none'], 'width'); this.state.grid = p.grid === true; },
  savePrefs() { return { fit: this.state.fit, grid: this.state.grid }; },
  options() {
    const st = this.state;
    return [
      field('Page width', seg([['width', 'Fit columns', 'Shrink so every column fits across the page'], ['none', 'Actual size', 'Use the scale saved in the file; wide sheets continue on more pages']], st.fit, (v) => { st.fit = v; savePrefs(); render(); }, 'Page width')),
      check('Gridlines', st.grid, (v) => { st.grid = v; savePrefs(); render(); }),
    ];
  },
  async convert(src, progress) { return xlsxToPdf(src.bytes, progress, { fit: this.state.fit, grid: this.state.grid, csv: src.kind === 'csv' }, src.name); },
});
