/* ---------- Tool registry ---------- */
const GROUPS = [
  { id: 'organize', name: 'Organize' },
  { id: 'edit', name: 'Edit & sign' },
  { id: 'optimize', name: 'Optimize' },
  { id: 'topdf', name: 'Convert to PDF' },
  { id: 'frompdf', name: 'Convert from PDF' },
];
const TOOLS = [];
const TOOL = {};
function defineTool(spec) {
  spec.state = spec.state || {};
  spec.accept = spec.accept || ['pdf'];
  TOOLS.push(spec);
  TOOL[spec.id] = spec;
  return spec;
}
const orderedTools = () => GROUPS.flatMap((g) => TOOLS.filter((t) => t.group === g.id).sort((a, b) => (a.order || 0) - (b.order || 0)));

const S = {
  tool: 'home',
  imgOpts: { size: 'letter', orient: 'auto', margin: 'small' },
  home: { pending: [] },
};

/* Tool icon: a line icon, or a file-format chip for converters. */
function toolIcon(t, big) {
  if (t.chip) {
    const [from, to] = t.chip;
    if (!big) return h('span', { class: `ico chipico ${t.chipColor || ''}` }, typeChip(to === 'pdf' ? from : to, 'sm'));
    return h('span', { class: 'tool-glyph pair' }, typeChip(from, 'md'), h('span', { class: 'pair-arrow', html: ICON.chevron }), typeChip(to, 'md'));
  }
  return big ? h('span', { class: `tool-glyph g-${t.group}`, html: ICON[t.icon] }) : ico(t.icon);
}

/* ---------- Preferences (remembered settings, per browser) ---------- */
const PREF_KEY = 'pdf-toolkit/v2';
let PREFS = {};
function loadPrefs() {
  try { PREFS = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch { PREFS = {}; }
  if (typeof PREFS !== 'object') PREFS = {};
  const pick = (v, allowed, d) => (allowed.includes(v) ? v : d);
  const io = PREFS.imgOpts || {};
  S.imgOpts.size = pick(io.size, ['letter', 'a4', 'legal', 'fit'], 'letter');
  S.imgOpts.orient = pick(io.orient, ['auto', 'portrait', 'landscape'], 'auto');
  S.imgOpts.margin = pick(io.margin, ['none', 'small', 'large'], 'small');
  for (const t of TOOLS) if (t.loadPrefs) { try { t.loadPrefs(PREFS[t.id] || {}, pick); } catch (e) { console.warn(e); } }
}
function savePrefs() {
  try {
    const out = { imgOpts: S.imgOpts };
    for (const t of TOOLS) if (t.savePrefs) out[t.id] = t.savePrefs();
    localStorage.setItem(PREF_KEY, JSON.stringify(out));
  } catch { /* storage unavailable: settings just won't be remembered */ }
}

/* ---------- Routing ---------- */
function go(toolId) {
  const id = TOOL[toolId] ? toolId : 'home';
  const hash = id === 'home' ? '#/' : `#/${id}`;
  if (location.hash !== hash) history.pushState(null, '', hash);
  S.tool = id;
  render();
  $('#content').scrollTop = 0;
}
function routeFromHash() {
  const id = (location.hash.match(/^#\/?([a-z0-9]+)/) || [])[1];
  S.tool = TOOL[id] ? id : 'home';
}

/* ---------- Adding files ---------- */
const ACCEPT_ATTR = {
  pdf: 'application/pdf,.pdf',
  image: 'image/*,.heic,.heif',
  docx: '.docx,.docm,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: '.pptx,.ppsx,.potx,application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: '.xlsx,.xlsm,.xltx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: '.csv,.tsv,text/csv',
};
const HOME_ACCEPT = ['pdf', 'image', 'docx', 'pptx', 'xlsx', 'csv'];
const fileInput = () => $('#file-input');
function configureInput() {
  const t = TOOL[S.tool];
  const kinds = t ? t.accept : HOME_ACCEPT;
  const input = fileInput();
  input.accept = kinds.map((k) => ACCEPT_ATTR[k]).filter(Boolean).join(',');
  input.multiple = t ? !!t.multi : true;
}
function openPicker() {
  const t = TOOL[S.tool];
  if (t && !t.accept.length) { toast('This tool works without files. Follow the steps on the page.'); return; }
  configureInput();
  const input = fileInput();
  input.value = '';
  input.click();
}

let addChain = Promise.resolve();
function addFiles(files) {
  addChain = addChain.then(() => (S.tool === 'home' ? homeAdd(files) : addFilesNow(files, S.tool))).catch((e) => { console.error(e); toast(e.message || String(e), 'error'); });
  return addChain;
}
function listNames(items) {
  return items.slice(0, 2).map((x) => `“${x.f.name}”`).join(', ') + (items.length > 2 ? ` and ${items.length - 2} more` : '');
}
function explainSkipped(skipped, tool) {
  if (!skipped.length) return;
  const names = listNames(skipped);
  const legacy = skipped.find((x) => x.kind === 'legacy');
  if (legacy) {
    const ext = extOf(legacy.f.name);
    const apple = ['pages', 'key', 'numbers'].includes(ext);
    toast(apple
      ? `${names}: in ${ext === 'key' ? 'Keynote' : ext === 'numbers' ? 'Numbers' : 'Pages'}, choose File › Export To › PDF. That keeps it exact.`
      : `${names} uses an older format. Open it and choose File › Save As (.${LEGACY[ext] || 'docx'}), or File › Print › Save as PDF.`, 'warn', 10000);
    return;
  }
  const officeTool = { docx: 'word2pdf', pptx: 'ppt2pdf', xlsx: 'xls2pdf', csv: 'xls2pdf' };
  const off = skipped.find((x) => officeTool[x.kind] && TOOL[officeTool[x.kind]]);
  if (off) {
    const target = TOOL[officeTool[off.kind]];
    toast(`${names} isn't a PDF yet.`, 'warn', 9000, { label: `Open ${target.name}`, run: () => { go(target.id); addFiles(skipped.filter((x) => officeTool[x.kind] === target.id).map((x) => x.f)); } });
    return;
  }
  if (skipped.some((x) => x.kind === 'pdf')) toast(`${names} ${skipped.length > 1 ? 'are PDFs' : 'is a PDF'}. ${tool.title} doesn't take PDFs. Try Merge PDF to mix PDFs and photos.`, 'warn', 9000);
  else if (skipped.some((x) => x.kind === 'image') && tool.accept.includes('pdf')) toast(`${names}: turn photos into a PDF first with JPG to PDF.`, 'warn', 9000, { label: 'Open JPG to PDF', run: () => { go('images'); addFiles(skipped.filter((x) => x.kind === 'image').map((x) => x.f)); } });
  else toast(`${tool.title} can't use ${names}.`, 'warn');
}
async function addFilesNow(files, toolId) {
  const tool = TOOL[toolId];
  if (!tool.accept.length) { toast('This tool works without files. Follow the steps on the page.'); return; }
  const accepted = [], skipped = [];
  for (const f of files) {
    const kind = await classify(f);
    (kind && tool.accept.includes(kind) ? accepted : skipped).push({ f, kind });
  }
  explainSkipped(skipped, tool);
  if (!accepted.length) return;
  let list = accepted;
  if (!tool.multi && accepted.length > 1) {
    list = accepted.slice(0, 1);
    toast(`${tool.title} works on one file at a time, so it's using “${list[0].f.name}”.`);
  }
  const srcs = await openSources(list);
  for (const src of srcs) tool.attach(src);
  render();
}
async function openSources(list) {
  const big = list.length > 2 || list.some((x) => x.f.size > 8e6);
  const b = big ? busy(`Opening ${plural(list.length, 'file')}…`) : null;
  const out = [];
  try {
    let i = 0;
    for (const { f, kind } of list) {
      if (b) await b.update(++i, list.length, `Opening “${f.name}”`);
      const src = await createSource(f, kind);
      if (src) out.push(src);
    }
  } finally {
    if (b) b.done();
  }
  return out;
}

/* Files dropped on the home screen go to the tool that fits; PDFs ask what to do. */
async function homeAdd(files) {
  const items = [];
  for (const f of files) items.push({ f, kind: await classify(f) });
  const by = (k) => items.filter((x) => x.kind === k);
  const office = [['docx', 'word2pdf'], ['pptx', 'ppt2pdf'], ['xlsx', 'xls2pdf'], ['csv', 'xls2pdf']].find(([k]) => by(k).length);
  const unknown = items.filter((x) => !x.kind || x.kind === 'legacy');
  if (unknown.length) explainSkipped(unknown, { title: 'The toolkit', accept: HOME_ACCEPT });
  if (office) {
    const [kind, toolId] = office;
    go(toolId);
    await addFilesNow(items.filter((x) => TOOL[toolId].accept.includes(x.kind)).map((x) => x.f), toolId);
    if (items.some((x) => x.kind && x.kind !== kind && !(toolId === 'xls2pdf' && (x.kind === 'xlsx' || x.kind === 'csv')) && x.kind !== 'legacy')) toast('Other files were left out. Drop them on the home screen again to pick a tool.');
    return;
  }
  const pdfs = by('pdf'), imgs = by('image');
  if (!pdfs.length && imgs.length) { go('images'); await addFilesNow(imgs.map((x) => x.f), 'images'); return; }
  if (pdfs.length && imgs.length) { go('merge'); await addFilesNow([...pdfs, ...imgs].map((x) => x.f), 'merge'); return; }
  if (!pdfs.length) return;
  const srcs = await openSources(pdfs);
  if (!srcs.length) return;
  S.home.pending = srcs;
  render();
}
function chooseTool(toolId) {
  const tool = TOOL[toolId];
  const srcs = S.home.pending.filter((s) => tool.accept.includes(s.kind));
  S.home.pending = [];
  go(toolId);
  const list = tool.multi ? srcs : srcs.slice(0, 1);
  if (!tool.multi && srcs.length > 1) toast(`${tool.title} works on one file at a time, so it's using “${srcs[0].name}”.`);
  for (const s of list) tool.attach(s);
  render();
}

/* ---------- Common view pieces ---------- */
const DZ_ART = '<svg viewBox="0 0 168 118" aria-hidden="true"><defs><filter id="dzs" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#10141a" flood-opacity=".2"/></filter></defs>'
  + '<rect x="34" y="20" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)" transform="rotate(-10 63 58)"/>'
  + '<rect x="78" y="18" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)" transform="rotate(9 107 56)"/>'
  + '<rect x="55" y="12" width="58" height="76" rx="2.5" fill="#fff" filter="url(#dzs)"/>'
  + '<path d="M64 28h40M64 35h33M64 42h40M64 49h28M64 56h40M64 63h20" stroke="#D3D9E2" stroke-width="2.6" stroke-linecap="round"/>'
  + '<circle cx="112" cy="86" r="15" style="fill:var(--ink)"/><path d="M112 79v14M105 86h14" style="stroke:var(--on-ink)" stroke-width="2.8" stroke-linecap="round"/></svg>';
const KIND_WORDS = { pdf: 'PDFs', image: 'images', docx: 'Word files', pptx: 'PowerPoint files', xlsx: 'Excel files', csv: 'CSV files' };
function dropZone(tool, extra) {
  const kinds = tool.accept;
  let what;
  if (kinds.includes('pdf') && kinds.includes('image')) what = 'PDFs or images';
  else if (kinds.length === 1 && kinds[0] === 'pdf') what = tool.multi ? 'PDFs' : 'a PDF';
  else if (kinds.length === 1 && kinds[0] === 'image') what = 'images';
  else what = kinds.filter((k) => k !== 'csv').map((k) => KIND_WORDS[k]).join(' or ');
  return h('div', { class: 'dropzone', onclick: (e) => { if (!e.target.closest('button, a, input')) openPicker(); } },
    h('div', { class: 'dz-art', html: DZ_ART }),
    h('h2', null, `Drop ${what} here`),
    h('p', null, tool.dz),
    h('button', { type: 'button', class: 'btn primary', onclick: openPicker }, tool.multi ? 'Choose files…' : 'Choose a file…'),
    h('p', { class: 'dz-kbd' }, 'or press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O')),
    extra || null);
}
function lockBadge(src) {
  if (!willFlatten(src)) return null;
  const title = src.encrypted
    ? "This PDF is locked against editing, so its pages will be saved as images and the text won't be selectable. To keep the text, open it in Preview and use File › Print › Save as PDF first."
    : 'This PDF has structural problems, so its pages will be saved as images.';
  return h('span', { class: 'badge', title }, ico(src.encrypted ? 'lock' : 'alert', 'b-ico'), src.encrypted ? 'Locked' : 'Damaged');
}
function describe(src) {
  if (src.kind === 'pdf') return `${plural(src.pages, 'page')}, ${fmtSize(src.size)}`;
  if (src.kind === 'image') return `${src.w} × ${src.h}, ${fmtSize(src.size)}`;
  return fmtSize(src.size);
}
function fileTile(item, src, actions, opts = {}) {
  const visual = src.kind === 'pdf' || src.kind === 'image' ? sheet(src, 0, { rot: item.rot, stack: src.kind === 'pdf' && src.pages > 1 }) : fileSheet(src.kind);
  return h('div', { class: 'tile' + (opts.static ? ' static' : ''), 'data-key': item.key, tabindex: '0' },
    h('div', { class: 'slot' }, visual, lockBadge(src), h('div', { class: 'tile-actions' }, actions)),
    h('div', { class: 'tile-label', title: src.name }, src.name),
    h('div', { class: 'tile-sub' }, opts.sub || describe(src)));
}
function makeSortable(el, list, onChange, draggable = '.tile') {
  let before = null;
  Sortable.create(el, {
    animation: 170,
    forceFallback: true,
    fallbackOnBody: true,
    fallbackTolerance: 4,
    draggable,
    filter: '.tile-btn, .icon-btn, input, button',
    preventOnFilter: false,
    ghostClass: 'drag-ghost',
    onStart: () => { before = list.map((x) => x.key).join(); },
    onEnd: () => {
      const keys = unique([...el.querySelectorAll(`:scope > [data-key]`)].map((t) => t.dataset.key));
      if (keys.join() === before) return;
      const byKey = new Map(list.map((x) => [x.key, x]));
      const next = keys.map((k) => byKey.get(k)).filter(Boolean);
      if (onChange) onChange();
      list.splice(0, list.length, ...next);
      render();
    },
  });
}
const addMoreBtn = (label = 'Add files') => button(label, 'plus', openPicker);
const clearBtn = (fn) => button('Clear', null, () => { fn(); render(); }, 'btn quiet');
const PAGE_SIZE_OPTS = [['letter', 'Letter'], ['a4', 'A4'], ['legal', 'Legal'], ['fit', 'Fit image']];
const setImgOpt = (key) => (v) => { S.imgOpts[key] = v; savePrefs(); render(); };

/* ---------- Home ---------- */
function homeView() {
  const pending = S.home.pending.filter((s) => sources.has(s.id));
  const choosing = pending.length > 0;
  const hero = choosing
    ? h('section', { class: 'hero choosing' },
      h('div', { class: 'hero-text' },
        h('h1', null, pending.length === 1 ? `What should happen to “${pending[0].name}”?` : `What should happen to these ${pending.length} PDFs?`),
        h('p', null, pending.map((s) => `${s.name} (${plural(s.pages, 'page')})`).join(', ')),
        h('div', { class: 'hero-actions' }, button('Cancel', null, () => { S.home.pending = []; render(); }, 'btn'))))
    : h('section', { class: 'hero', onclick: (e) => { if (!e.target.closest('button, a')) openPicker(); } },
      h('div', { class: 'hero-art', html: DZ_ART }),
      h('div', { class: 'hero-text' },
        h('h1', null, 'Drop a file to get started'),
        h('p', null, 'PDFs, Word, PowerPoint and Excel files, or photos. Everything happens here on your Mac. Nothing gets uploaded.'),
        h('div', { class: 'hero-actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: openPicker }, 'Choose files…'),
          h('span', { class: 'dz-kbd' }, 'or press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O')))));
  const sections = GROUPS.map((g) => {
    const tools = orderedTools().filter((t) => t.group === g.id);
    const list = tools.map((t) => {
      const ok = !choosing || t.accept.includes('pdf');
      return h('button', {
        type: 'button',
        class: 'tool-card' + (ok ? '' : ' off'),
        disabled: !ok,
        'data-tool': t.id,
        onclick: () => (choosing ? chooseTool(t.id) : go(t.id)),
      }, toolIcon(t, true), h('span', { class: 'tc-text' }, h('span', { class: 'tc-name' }, t.name), h('span', { class: 'tc-desc' }, t.blurb || t.desc)));
    });
    return h('section', { class: 'tool-group', 'data-group': g.id }, h('h2', null, g.name), h('div', { class: 'tool-list' }, list));
  });
  // Four columns: Organize | Edit & sign + Optimize | Convert to PDF | Convert from PDF
  const colOf = { organize: 0, edit: 1, optimize: 1, topdf: 2, frompdf: 3 };
  const cols = [0, 1, 2, 3].map(() => h('div', { class: 'dir-col' }));
  GROUPS.forEach((g, i) => cols[colOf[g.id]].append(sections[i]));
  return {
    content: h('div', { class: 'home' }, hero, h('div', { class: 'directory' + (choosing ? ' choosing' : '') }, cols),
      h('p', { class: 'home-foot' }, 'Tip: in any tool, press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O'), ' to add files, or just drag them in.')),
  };
}

/* ---------- Garbage collection ---------- */
/* Frees files that no tool uses any more, so long sessions with big scans stay quick. */
function collectGarbage() {
  const live = new Set(S.home.pending.map((s) => s.id));
  for (const t of TOOLS) if (t.live) for (const id of t.live()) live.add(id);
  for (const [id, src] of sources) {
    if (live.has(id)) continue;
    sources.delete(id);
    if (src.url) URL.revokeObjectURL(src.url);
    if (src._pdfjs) src._pdfjs.then((pd) => pd.destroy()).catch(() => {});
    for (const [key, p] of thumbs) {
      if (key.startsWith(id + ':')) { thumbs.delete(key); p.then((u) => URL.revokeObjectURL(u)).catch(() => {}); }
    }
    src.bytes = null;
    src._lib = null;
  }
}
const itemsLive = (items) => items.map((it) => it.srcId);

/* ---------- Render ---------- */
let lastTool = null;
function render() {
  const t = TOOL[S.tool];
  for (const b of $$('.nav-item')) {
    const on = b.dataset.tool === S.tool;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (lastTool && lastTool !== S.tool && TOOL[lastTool] && TOOL[lastTool].leave) TOOL[lastTool].leave();
  const v = t ? t.view() : homeView();
  const main = $('.main');
  main.dataset.tool = S.tool;
  main.className = 'main' + (v.layout ? ` layout-${v.layout}` : '');
  const head = $('#tool-head');
  if (t) {
    head.hidden = false;
    head.replaceChildren(
      h('div', { class: 'head-text' },
        h('div', { class: 'head-title' }, toolIcon(t, true), h('h1', null, t.title)),
        h('p', null, t.desc)),
      h('div', { class: 'head-actions' }, v.actions || []));
  } else {
    head.hidden = true;
    head.replaceChildren();
  }
  const tb = $('#toolbar');
  tb.replaceChildren(...(v.toolbar ? [v.toolbar] : []));
  tb.hidden = !v.toolbar;
  const content = $('#content');
  const keep = content.dataset.tool === S.tool ? content.scrollTop : 0;
  content.replaceChildren(v.content);
  content.dataset.tool = S.tool;
  content.scrollTop = keep;
  const barEl = $('#bar');
  barEl.replaceChildren(...(v.bar ? [v.bar] : []));
  barEl.hidden = !v.bar;
  $('#drop-target').textContent = t ? t.title : 'the toolkit';
  $('#mobile-title').textContent = t ? t.name : 'All tools';
  document.title = t ? `${t.title} – PDF Toolkit` : 'PDF Toolkit';
  configureInput();
  collectGarbage();
  if (v.after) v.after();
  lastTool = S.tool;
}

/* ---------- Start ---------- */
function buildNav() {
  const nav = $('#nav');
  nav.append(h('button', { type: 'button', class: 'nav-item home-item', 'data-tool': 'home', onclick: () => go('home') }, ico('home'), h('span', null, 'All tools')));
  for (const g of GROUPS) {
    nav.append(h('div', { class: 'nav-group' }, g.name));
    for (const t of orderedTools().filter((x) => x.group === g.id)) {
      nav.append(h('button', { type: 'button', class: 'nav-item', 'data-tool': t.id, onclick: () => go(t.id) }, toolIcon(t), h('span', null, t.name)));
    }
  }
}
function init() {
  loadPrefs();
  buildNav();
  routeFromHash();
  window.addEventListener('popstate', () => { routeFromHash(); render(); });
  fileInput().addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) addFiles(files);
  });
  $('#mobile-home').addEventListener('click', () => go('home'));

  const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let depth = 0;
  const overlay = $('#drop-overlay');
  const accepts = () => !TOOL[S.tool] || TOOL[S.tool].accept.length > 0;
  const showOverlay = (on) => { overlay.hidden = !on || !accepts(); document.body.classList.toggle('dragging', on); };
  let dragWatch = null;
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); if (++depth === 1) showOverlay(true); });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; if (--depth <= 0) { depth = 0; showOverlay(false); } });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = accepts() ? 'copy' : 'none';
    showOverlay(true);
    clearTimeout(dragWatch);
    dragWatch = setTimeout(() => { depth = 0; showOverlay(false); }, 450); // browsers sometimes miss the final dragleave
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    clearTimeout(dragWatch);
    showOverlay(false);
    const files = [...e.dataTransfer.files];
    if (files.length) addFiles(files);
  });
  window.addEventListener('paste', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable)) return;
    const files = [...((e.clipboardData && e.clipboardData.files) || [])];
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  });
  window.addEventListener('keydown', (e) => {
    if (document.querySelector('.modal')) return;
    const mod = e.metaKey || e.ctrlKey;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
    const t = TOOL[S.tool];
    if (t && t.onKey && t.onKey(e, { mod, typing })) return;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openPicker(); }
  });
  window.addEventListener('beforeunload', (e) => {
    // Unsaved edits would be lost on reload.
    if (TOOLS.some((t) => t.dirty && t.dirty())) { e.preventDefault(); e.returnValue = ''; }
  });
  $('#stamp').addEventListener('click', () => {
    toast('This page is sealed off from the internet: its security settings block every connection except the scan helper on this Mac, if you start it. Your files are read and saved by your browser, right here. Try it with Wi‑Fi turned off.', 'info', 11000);
  });
  render();
}
