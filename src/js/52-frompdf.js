/* ---------- PDF to Word, PowerPoint and Excel ---------- */
function fromPdfTool(fullSpec) {
  const { state: extraState, ...spec } = fullSpec;
  return defineTool({
    group: 'frompdf', accept: ['pdf'], multi: true,
    state: { items: [], ...(extraState || {}) },
    attach(src) { this.state.items.push({ key: uid(), srcId: src.id }); },
    live() { return itemsLive(this.state.items); },
    view() {
      const st = this.state;
      if (!st.items.length) return { content: dropZone(this) };
      const rows = h('div', { class: 'rows' }, st.items.map((it) => {
        const src = sources.get(it.srcId);
        return h('div', { class: 'row', 'data-key': it.key },
          h('div', { class: 'slot' }, sheet(src, 0, { stack: src.pages > 1 })),
          h('div', null,
            h('div', { class: 'row-name', title: src.name }, src.name),
            h('div', { class: 'row-meta' }, describe(src))),
          h('div', { class: 'result' }, h('span', { class: 'conv-arrow', html: ICON.chevron }), typeChip(spec.outKind, 'md'), h('span', { class: 'conv-name' }, `${baseName(src.name)}.${spec.ext}`)),
          h('div', { class: 'row-actions' }, iconBtn('x', 'Remove', () => removeItem(st, it.key))));
      }));
      makeSortable(rows, st.items, null, '.row');
      const pages = st.items.reduce((n, it) => n + sources.get(it.srcId).pages, 0);
      return {
        actions: [addMoreBtn(), clearBtn(() => { st.items = []; })],
        content: h('div', null, rows, spec.note ? h('p', { class: 'hint conv-note' }, spec.note) : null),
        bar: bar(spec.options ? spec.options.call(this) : [], [summary(`${plural(st.items.length, 'file')}, ${plural(pages, 'page')}`), primary(spec.button, () => this.run())]),
      };
    },
    async run() {
      const st = this.state;
      await runJob('Converting', async (b) => {
        const files = [];
        for (let f = 0; f < st.items.length; f++) {
          const src = sources.get(st.items[f].srcId);
          const label = st.items.length > 1 ? `File ${f + 1} of ${st.items.length}: ` : '';
          const data = await spec.convert.call(this, src, {
            async update(i, n, t) { await b.update(i, n, label + t); },
          });
          files.push({ name: `${baseName(src.name)}.${spec.ext}`, data });
        }
        if (files.length === 1) download(files[0].data, files[0].name);
        else { await b.update(null, null, 'Packing the ZIP file…'); download(await makeZip(files), `${spec.zipName}.zip`); }
      });
    },
    ...spec,
    state: { items: [], ...(extraState || {}) },
  });
}

/* Reads every page, reporting progress. */
async function readPages(src, opts, progress, verb = 'Reading') {
  const pages = [];
  for (let i = 0; i < src.pages; i++) {
    if (progress) await progress.update(i, src.pages * 2, `${verb} page ${i + 1} of ${src.pages}`);
    pages.push(await analyzePage(src, i, opts));
  }
  return pages;
}
const halfProgress = (progress, n) => ({ async update(i, total, t) { await progress.update(n + i, n * 2, t); } });

fromPdfTool({
  id: 'pdf2word', order: 2, chip: ['pdf', 'docx'], outKind: 'docx', ext: 'docx', zipName: 'Word documents',
  name: 'PDF to Word', title: 'PDF to Word',
  desc: 'Turn PDFs into Word documents you can edit. Works best with PDFs made on a computer, not scans.',
  blurb: 'Editable Word documents from your PDFs.',
  dz: 'Each PDF becomes its own .docx file.',
  button: 'Convert to Word',
  state: { layout: 'keep' },
  loadPrefs(p, pick) { this.state.layout = pick(p.layout, ['keep', 'flow'], 'keep'); },
  savePrefs() { return { layout: this.state.layout }; },
  options() {
    const st = this.state;
    return [
      field('Layout', seg([['keep', 'Keep the look', 'Lines, pictures and shapes stay where they were'], ['flow', 'Flowing text', 'Paragraphs that re-flow as you type, easier to edit']], st.layout, (v) => { st.layout = v; savePrefs(); render(); }, 'Layout')),
      hint(st.layout === 'keep' ? 'Best for resumes, forms and designed pages.' : 'Best for long documents you want to rewrite.'),
    ];
  },
  async convert(src, progress) {
    const keep = this.state.layout === 'keep';
    const pages = [];
    for (let i = 0; i < src.pages; i++) {
      await progress.update(i, src.pages, `Reading page ${i + 1} of ${src.pages}`);
      const pg = await analyzePage(src, i, { background: true, images: !keep, dpi: keep ? 150 : 200 });
      if (keep) {
        if (pg.bg && !pg.bg.blank && !pg.ocr) pg.bgBytes = await canvasJpeg(pg.bg.canvas, 0.82);
      } else {
        pg.pictures = [];
        for (const box of pg.images) {
          const crop = await cropImage(pg.bg, box);
          if (crop) pg.pictures.push({ ...box, bytes: crop.bytes });
        }
      }
      if (pg.bg) freeCanvas(pg.bg.canvas);
      pg.bg = null;
      pages.push(pg);
    }
    if (pages.every((pg) => !pg.lines.length)) toast(`“${src.name}” has no text to edit (it may be a scan), so the Word file has pictures of the pages instead.`, 'warn', 9000);
    await progress.update(null, null, 'Writing the Word file…');
    return keep ? docxKeepLayout(pages, baseName(src.name)) : docxFlowing(pages, baseName(src.name));
  },
});

fromPdfTool({
  id: 'pdf2ppt', order: 3, chip: ['pdf', 'pptx'], outKind: 'pptx', ext: 'pptx', zipName: 'PowerPoint files',
  name: 'PDF to PowerPoint', title: 'PDF to PowerPoint',
  desc: 'Turn each PDF page into a slide. Text stays editable; pictures and shapes come along as they are.',
  blurb: 'Slides from PDF pages, with editable text.',
  dz: 'Each page becomes a slide in a .pptx file.',
  button: 'Convert to PowerPoint',
  async convert(src, progress) {
    const slides = [];
    for (let i = 0; i < src.pages; i++) {
      await progress.update(i, src.pages, `Reading page ${i + 1} of ${src.pages}`);
      const pg = await analyzePage(src, i, { background: true, dpi: 170 });
      let bg = null;
      if (pg.bg && !pg.bg.blank && !pg.ocr) bg = await canvasJpeg(pg.bg.canvas, 0.84);
      if (pg.bg) freeCanvas(pg.bg.canvas);
      slides.push({ w: pg.w, h: pg.h, bg, boxes: slideBoxes(pg.lines) });
    }
    await progress.update(null, null, 'Writing the PowerPoint file…');
    return buildPptx(slides, baseName(src.name));
  },
});

fromPdfTool({
  id: 'pdf2excel', order: 4, chip: ['pdf', 'xlsx'], outKind: 'xlsx', ext: 'xlsx', zipName: 'Excel files',
  name: 'PDF to Excel', title: 'PDF to Excel',
  desc: 'Pull tables out of PDFs into spreadsheets. Numbers become real numbers you can add up.',
  blurb: 'Tables from PDFs into spreadsheets.',
  dz: 'Bank statements, invoices and reports work well.',
  button: 'Convert to Excel',
  note: 'Columns are found from how the text lines up. Scanned PDFs have no text to read.',
  state: { sheets: 'one' },
  loadPrefs(p, pick) { this.state.sheets = pick(p.sheets, ['one', 'page'], 'one'); },
  savePrefs() { return { sheets: this.state.sheets }; },
  options() {
    const st = this.state;
    return [field('Sheets', seg([['one', 'All pages on one sheet'], ['page', 'One sheet per page']], st.sheets, (v) => { st.sheets = v; savePrefs(); render(); }, 'Sheets'))];
  },
  async convert(src, progress) {
    const pages = [];
    for (let i = 0; i < src.pages; i++) {
      await progress.update(i, src.pages, `Reading page ${i + 1} of ${src.pages}`);
      const pg = await analyzePage(src, i, { background: false });
      pg.lines = buildLines(pg.items, { segGap: 0.7 });
      pages.push(pg);
    }
    let sheets;
    if (this.state.sheets === 'one') {
      const all = pages.flatMap((pg) => pg.lines);
      const edges = columnEdges(all);
      const rows = [];
      pages.forEach((pg, i) => {
        if (i > 0 && rows.length) rows.push([]);
        rows.push(...sheetRows(pg.lines, edges));
      });
      sheets = [{ name: baseName(src.name), rows }];
    } else {
      sheets = pages.map((pg, i) => ({ name: `Page ${i + 1}`, rows: sheetRows(pg.lines, columnEdges(pg.lines)) }));
    }
    if (!pages.some((pg) => pg.lines.length)) toast(`“${src.name}” has no text to read. It may be a scan.`, 'warn', 9000);
    await progress.update(null, null, 'Writing the Excel file…');
    return buildXlsx(sheets, baseName(src.name));
  },
});
