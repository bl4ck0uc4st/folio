/* ---------- Split, extract and delete pages ---------- */
const SPLIT_MODES = [['extract', 'Extract', 'Pick the pages to keep'], ['delete', 'Delete', 'Pick the pages to remove'], ['each', 'Every page', 'One PDF per page'], ['ranges', 'Ranges', 'Split by page ranges'], ['every', 'Every N', 'Split every few pages']];
defineTool({
  id: 'split', group: 'organize', order: 2, icon: 'split',
  name: 'Split & delete', title: 'Split, extract or delete pages',
  desc: 'Pull out the pages you need, delete the ones you don’t, or break a PDF into smaller files.',
  blurb: 'Extract pages, delete pages, or split one PDF into many.',
  accept: ['pdf'], multi: false, dz: 'Choose one PDF. Every page appears so you can pick or delete.',
  state: { srcId: null, mode: 'extract', text: '', delText: '', every: 2 },
  attach(src) { const st = this.state; st.srcId = src.id; st.text = ''; st.delText = ''; },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  plan(n) {
    const st = this.state;
    if (st.mode === 'each') return { files: Array.from({ length: n }, (_, i) => [i]) };
    if (st.mode === 'every') {
      const k = Math.max(1, Math.floor(Number(st.every) || 1));
      const files = [];
      for (let i = 0; i < n; i += k) files.push(Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j));
      return { files };
    }
    if (st.mode === 'delete') {
      const { groups, error } = parseRanges(st.delText, n);
      if (error) return { files: [], error };
      const del = new Set(groups.flat());
      const keep = Array.from({ length: n }, (_, i) => i).filter((i) => !del.has(i));
      if (del.size && !keep.length) return { files: [], error: 'That would delete every page.', del };
      return { files: del.size ? [keep] : [], del };
    }
    const { groups, error } = parseRanges(st.text, n);
    if (error) return { files: [], error };
    if (st.mode === 'extract') return { files: groups.length ? [unique(groups.flat())] : [] };
    return { files: groups };
  },
  view() {
    const st = this.state;
    const src = st.srcId && sources.get(st.srcId);
    if (!src) return { content: dropZone(this) };
    const n = src.pages;
    const tiles = [];
    const grid = h('div', { class: 'grid pages' });
    const isDel = () => st.mode === 'delete';
    for (let i = 0; i < n; i++) {
      const delBtn = tileBtn('trash', 'Delete this page', () => toggleDelete(i), 'danger');
      const tile = h('div', {
        class: 'tile static', tabindex: '0', 'data-page': i + 1,
        onclick: () => (isDel() ? toggleDelete(i) : togglePick(i)),
        onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (isDel()) toggleDelete(i); else togglePick(i); } if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); toggleDelete(i); } },
      },
      h('div', { class: 'slot' }, sheet(src, i), h('span', { class: 'check-dot', html: ICON.check }), h('span', { class: 'del-mark', html: ICON.trash }), h('span', { class: 'chip', hidden: true }), h('div', { class: 'tile-actions' }, delBtn)),
      h('div', { class: 'tile-label' }, `${i + 1}`));
      tile._del = delBtn;
      tiles.push(tile);
      grid.append(tile);
    }
    const textInput = h('input', { type: 'text', class: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pages' });
    textInput.value = isDel() ? st.delText : st.text;
    textInput.placeholder = st.mode === 'ranges' ? 'e.g. 1-3, 4-8, 9' : isDel() ? 'e.g. 2, 5-6' : 'e.g. 1-3, 5';
    textInput.addEventListener('input', () => { if (isDel()) st.delText = textInput.value; else st.text = textInput.value; update(); });
    const everyInput = h('input', { type: 'number', class: 'num', min: '1', max: String(n), value: String(st.every), 'aria-label': 'Pages per file' });
    everyInput.addEventListener('input', () => { st.every = everyInput.value; update(); });
    const err = h('span', { class: 'field-error' });
    const sum = summary('');
    const goBtn = primary(st.mode === 'extract' ? 'Extract pages' : isDel() ? 'Delete pages' : 'Split PDF', () => this.run(src));
    const setsFrom = (text) => new Set(parseRanges(text, n).groups.flat());
    function togglePick(i) {
      if (st.mode !== 'extract') {
        st.mode = 'extract';
        st.text = String(i + 1);
        render();
        return;
      }
      const set = setsFrom(st.text);
      if (set.has(i)) set.delete(i); else set.add(i);
      st.text = rangeText([...set].sort((a, b) => a - b));
      textInput.value = st.text;
      update();
    }
    function toggleDelete(i) {
      const set = setsFrom(st.delText);
      if (set.has(i)) set.delete(i); else set.add(i);
      st.delText = rangeText([...set].sort((a, b) => a - b));
      if (st.mode !== 'delete') { st.mode = 'delete'; render(); return; }
      textInput.value = st.delText;
      update();
    }
    const update = () => {
      const plan = this.plan(n);
      const fileOf = new Map();
      plan.files.forEach((f, k) => f.forEach((i) => { if (!fileOf.has(i)) fileOf.set(i, k); }));
      const picking = st.mode === 'extract' || st.mode === 'ranges';
      const del = plan.del || (isDel() ? setsFrom(st.delText) : new Set());
      tiles.forEach((t, i) => {
        const inPlan = fileOf.has(i);
        t.classList.toggle('selected', st.mode === 'extract' && inPlan);
        t.classList.toggle('dim', picking && plan.files.length > 0 && !inPlan);
        t.classList.toggle('deleted', isDel() && del.has(i));
        t._del.setAttribute('aria-label', isDel() && del.has(i) ? 'Keep this page' : 'Delete this page');
        t._del.title = t._del.getAttribute('aria-label');
        t._del.innerHTML = isDel() && del.has(i) ? ICON.restore : ICON.trash;
        const chip = t.querySelector('.chip');
        const showChip = (st.mode === 'ranges' || st.mode === 'every') && inPlan && plan.files.length > 1;
        chip.hidden = !showChip;
        chip.textContent = showChip ? `File ${fileOf.get(i) + 1}` : '';
      });
      err.textContent = plan.error || '';
      const count = plan.files.length;
      if (plan.error) sum.textContent = '';
      else if (isDel()) sum.textContent = del.size ? `Deletes ${plural(del.size, 'page')}, keeps ${n - del.size}` : 'Click pages to delete them';
      else if (!count) sum.textContent = st.mode === 'extract' ? 'Click pages to pick them' : 'Type the page ranges';
      else if (st.mode === 'extract') sum.textContent = `1 PDF with ${plural(plan.files[0].length, 'page')}`;
      else sum.textContent = count === 1 ? `1 PDF with ${plural(plan.files[0].length, 'page')}` : `${count} PDFs in a ZIP file`;
      goBtn.disabled = !!plan.error || !count;
    };
    const left = [seg(SPLIT_MODES, st.mode, (v) => { st.mode = v; render(); }, 'Split mode')];
    if (st.mode === 'extract' || isDel()) {
      textInput.style.width = '150px';
      left.push(field(isDel() ? 'Delete' : 'Pages', h('div', { class: 'inline-group' },
        textInput,
        st.mode === 'extract' ? button('All', null, () => { st.text = n > 1 ? `1-${n}` : '1'; render(); }, 'btn quiet small') : null,
        button('None', null, () => { if (isDel()) st.delText = ''; else st.text = ''; render(); }, 'btn quiet small'))));
    } else if (st.mode === 'ranges') {
      left.push(field('Ranges', textInput));
    } else if (st.mode === 'every') {
      left.push(field('Pages per file', everyInput));
    }
    left.push(err);
    update();
    const tip = isDel() ? 'Click pages to delete them, then save the rest.' : st.mode === 'extract' ? 'Click pages to pick them. The trash button deletes a page instead.' : '';
    return {
      actions: [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; st.text = ''; st.delText = ''; })],
      content: h('div', null, h('p', { class: 'hint', style: 'margin:0 0 14px' }, `“${src.name}”, ${describe(src)}`, tip ? `. ${tip}` : ''), grid),
      bar: bar(left, [sum, goBtn]),
    };
  },
  async run(src) {
    const st = this.state;
    const plan = this.plan(src.pages);
    if (plan.error || !plan.files.length) return;
    const base = baseName(src.name);
    const digits = Math.max(2, String(src.pages).length);
    const refsFor = (idx) => idx.map((i) => ({ srcId: src.id, index: i, rot: 0 }));
    if (st.mode === 'extract' || st.mode === 'delete') {
      const idx = plan.files[0];
      let name;
      if (st.mode === 'delete') name = `${base} (${plural(plan.del.size, 'page')} deleted).pdf`;
      else {
        const sorted = [...idx].sort((a, b) => a - b);
        const label = sorted.join() === idx.join() ? rangeText(sorted) : '';
        name = label && label.length <= 36 ? `${base} (${idx.length === 1 ? 'page' : 'pages'} ${label}).pdf` : `${base} (selected pages).pdf`;
      }
      await runJob(st.mode === 'delete' ? 'Deleting pages' : 'Extracting pages', async (b) => {
        const doc = await buildDoc(refsFor(idx), null, b);
        download(await saveDoc(doc, b), name);
      });
      return;
    }
    await runJob('Splitting', async (b) => {
      const files = [];
      for (let k = 0; k < plan.files.length; k++) {
        const idx = plan.files[k];
        const doc = await buildDoc(refsFor(idx), null);
        let name;
        if (st.mode === 'each') name = `${base} (page ${pad(idx[0] + 1, digits)}).pdf`;
        else if (st.mode === 'every') name = `${base} (part ${pad(k + 1, String(plan.files.length).length)}).pdf`;
        else name = idx.length === 1 ? `${base} (page ${idx[0] + 1}).pdf` : `${base} (pages ${idx[0] + 1}-${idx[idx.length - 1] + 1}).pdf`;
        files.push({ name, data: await doc.save({ useObjectStreams: true, addDefaultPage: false }) });
        await b.update(k + 1, plan.files.length, `Creating file ${k + 1} of ${plan.files.length}`);
      }
      if (files.length === 1) download(files[0].data, files[0].name);
      else { await b.update(null, null, 'Packing the ZIP file…'); download(await makeZip(files), `${base} (split).zip`); }
    });
  },
});
