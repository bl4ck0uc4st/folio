/* ---------- Tool registry ---------- */
const GROUPS = [
  { id: 'organize', name: 'Organize' },
  { id: 'edit', name: 'Edit & sign' },
  { id: 'protect', name: 'Protect' },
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
  S.recent = Array.isArray(PREFS.recent) ? PREFS.recent.filter((id) => TOOL[id]).slice(0, 5) : [];
  loadUpdatePrefs(PREFS.update);
}
function savePrefs() {
  try {
    const out = { imgOpts: S.imgOpts, recent: S.recent || [] };
    for (const t of TOOLS) if (t.savePrefs) out[t.id] = t.savePrefs();
    out.update = updatePrefs();
    localStorage.setItem(PREF_KEY, JSON.stringify(out));
  } catch { /* storage unavailable: settings just won't be remembered */ }
}

/* ---------- Routing ---------- */
function go(toolId) {
  const id = TOOL[toolId] ? toolId : 'home';
  const hash = id === 'home' ? '#/' : `#/${id}`;
  if (location.hash !== hash) history.pushState(null, '', hash);
  S.tool = id;
  if (id !== 'home') { S.recent = [id, ...(S.recent || []).filter((x) => x !== id)].slice(0, 5); savePrefs(); }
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
  if (!t) { pickToolFirst(); return; }
  if (t && !t.accept.length) { toast('This tool works without files. Follow the steps on the page.'); return; }
  configureInput();
  const input = fileInput();
  input.value = '';
  input.click();
}

let addChain = Promise.resolve();
function addFiles(files) {
  if (S.tool === 'home') { pickToolFirst(); return addChain; }
  addChain = addChain.then(() => addFilesNow(files, S.tool)).catch((e) => { console.error(e); toast(e.message || String(e), 'error'); });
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

/* The home screen is a list of tools; files go into a tool. */
function pickToolFirst() {
  toast('Pick a tool first, then add your files to it.', 'info', 5000);
  const q = $('#tool-search');
  if (q) q.focus();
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
    ? "Folio can't remove this PDF's protection, so its pages will be saved as images and the text won't be selectable. To keep the text, open it in Preview and use File › Print › Save as PDF first."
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
const USER_NAME = 'Vraj';
// Other words people use for each tool, so the search finds it.
const TOOL_WORDS = {
  merge: 'combine join append attach', split: 'extract delete remove pages separate', organize: 'reorder arrange sort move pages',
  rotate: 'turn sideways landscape', crop: 'trim cut margins', edit: 'text annotate notes highlight whiteout redact draw',
  sign: 'signature initials date fill', numbers: 'page numbering footer', compress: 'shrink reduce smaller size email',
  images: 'jpeg png photo picture screenshot heic image', scan: 'phone camera paper document', word2pdf: 'docx doc', ppt2pdf: 'pptx slides presentation keynote',
  xls2pdf: 'xlsx csv spreadsheet sheet table', lock: 'password protect encrypt secure', unlock: 'remove password decrypt restrictions',
  watermark: 'stamp draft confidential logo', toimg: 'jpeg png picture image export', pdf2word: 'docx doc editable', pdf2ppt: 'pptx slides presentation', pdf2excel: 'xlsx csv spreadsheet table',
};
function greeting() {
  const hr = new Date().getHours();
  const part = hr < 5 ? 'Hello' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : hr < 22 ? 'Good evening' : 'Hello';
  return `${part}, ${USER_NAME}.`;
}
function filterTools(q) {
  const dir = $('.directory');
  if (!dir) return;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  dir.classList.toggle('filtering', words.length > 0);
  let shown = 0;
  for (const card of $$('.tool-card', dir)) {
    const t = TOOL[card.dataset.tool];
    const hay = `${t.name} ${t.blurb || ''} ${t.desc || ''} ${TOOL_WORDS[t.id] || ''}`.toLowerCase();
    const hit = words.every((w) => hay.includes(w));
    card.classList.toggle('miss', !hit);
    if (hit) shown++;
  }
  for (const g of $$('.tool-group', dir)) g.classList.toggle('empty', !$$('.tool-card:not(.miss)', g).length);
  $('#no-match').hidden = shown > 0 || !words.length;
}
function homeView() {
  const search = h('input', {
    id: 'tool-search', type: 'search', placeholder: 'Find a tool', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Find a tool',
    oninput: (e) => filterTools(e.target.value),
    onkeydown: (e) => {
      if (e.key === 'Escape') { e.target.value = ''; filterTools(''); }
      if (e.key === 'Enter') { const first = $('.directory .tool-card:not(.miss)'); if (first && e.target.value.trim()) go(first.dataset.tool); }
    },
  });
  const head = h('header', { class: 'home-head' },
    h('div', null,
      h('h1', null, greeting()),
      h('p', null, 'Pick a tool to get started. Your files are opened and saved right here on this Mac.')),
    h('label', { class: 'search' }, h('span', { html: ICON.search || '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' }), search));
  const recentIds = (S.recent || []).filter((id) => TOOL[id]).slice(0, 4);
  const recent = recentIds.length ? h('div', { class: 'recent' }, h('span', { class: 'recent-label' }, 'Recently used'),
    recentIds.map((id) => h('button', { type: 'button', class: 'recent-chip', onclick: () => go(id) }, toolIcon(TOOL[id], true), TOOL[id].name))) : null;
  const sections = GROUPS.map((g) => {
    const tools = orderedTools().filter((t) => t.group === g.id);
    const list = tools.map((t) => h('button', { type: 'button', class: 'tool-card', 'data-tool': t.id, onclick: () => go(t.id) },
      toolIcon(t, true), h('span', { class: 'tc-text' }, h('span', { class: 'tc-name' }, t.name), h('span', { class: 'tc-desc' }, t.blurb || t.desc))));
    return h('section', { class: 'tool-group', 'data-group': g.id }, h('h2', null, g.name), h('div', { class: 'tool-list' }, list));
  });
  // Four columns: Organize | Edit & sign + Optimize | Convert to PDF | Convert from PDF
  const colOf = { organize: 0, edit: 1, protect: 0, optimize: 1, topdf: 2, frompdf: 3 };
  const cols = [0, 1, 2, 3].map(() => h('div', { class: 'dir-col' }));
  GROUPS.forEach((g, i) => cols[colOf[g.id]].append(sections[i]));
  return {
    content: h('div', { class: 'home' }, head, recent, h('div', { class: 'directory' }, cols),
      h('p', { class: 'no-match', id: 'no-match', hidden: true }, 'No tool matches that. Try a word like “merge”, “sign” or “Word”.'),
      h('p', { class: 'home-foot' }, 'Inside a tool, drag files in or press ', h('kbd', null, '⌘'), ' ', h('kbd', null, 'O'), '. Press ', h('kbd', null, '/'), ' here to search.'),
      updateFoot()),
  };
}

/* ---------- Garbage collection ---------- */
/* Frees files that no tool uses any more, so long sessions with big scans stay quick. */
function collectGarbage() {
  const live = new Set();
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
  $('#drop-target').textContent = t ? t.title : '';
  $('#mobile-title').textContent = t ? t.name : 'All tools';
  document.title = t ? `${t.title} – Folio` : 'Folio';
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
  const accepts = () => !!TOOL[S.tool] && TOOL[S.tool].accept.length > 0;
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
    // Find a tool: "/" on the home screen, Command-K anywhere.
    if ((mod && e.key.toLowerCase() === 'k') || (!t && !typing && e.key === '/')) {
      e.preventDefault();
      if (t) go('home');
      const q = $('#tool-search');
      if (q) { q.focus(); q.select(); }
    }
  });
  window.addEventListener('beforeunload', (e) => {
    // Unsaved edits would be lost on reload.
    if (TOOLS.some((t) => t.dirty && t.dirty())) { e.preventDefault(); e.returnValue = ''; }
  });
  $('#stamp').addEventListener('click', () => {
    toast('Your files never leave this computer. This page’s security settings block every connection except the scan helper on this computer (if you start it) and the update check, which only asks GitHub for the newest version number. Try it with Wi‑Fi turned off.', 'info', 11000);
  });
  render();
  updateStart();
}
