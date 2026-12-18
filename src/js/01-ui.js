/* ---------- Toasts ---------- */
function toast(message, type = 'info', ms = 5200, action) {
  const icon = { ok: 'check', error: 'alert', warn: 'alert', info: 'info' }[type] || 'info';
  const el = h('div', { class: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' },
    ico(icon, 't-ico'),
    h('div', { class: 't-body' }, message),
    action && h('button', { class: 't-act', type: 'button', onclick: () => action.run() }, action.label));
  const box = $('#toasts');
  for (const old of [...box.children]) if (old.querySelector('.t-body').textContent === message) old.remove();
  while (box.children.length >= 2) box.firstElementChild.remove();
  box.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 260); }, ms);
}

/* ---------- Busy overlay ---------- */
let busyDepth = 0;
function busy(text) {
  const el = $('#busy'), label = $('#busy-label'), fill = $('#busy-fill');
  busyDepth++;
  label.textContent = text;
  fill.style.width = '0%';
  el.classList.add('indeterminate');
  el.hidden = false;
  let lastPaint = 0;
  return {
    async update(i, n, t) {
      if (t) label.textContent = t;
      if (n) { el.classList.remove('indeterminate'); fill.style.width = `${Math.round((i / n) * 100)}%`; }
      else if (i === null) el.classList.add('indeterminate');
      const now = performance.now();
      if (now - lastPaint > 60) { lastPaint = now; await nextFrame(); }
    },
    done() { busyDepth = Math.max(0, busyDepth - 1); if (!busyDepth) el.hidden = true; },
  };
}
let jobRunning = false;
async function runJob(label, fn, { rerender = true } = {}) {
  if (jobRunning) return;
  jobRunning = true;
  const b = busy(`${label}…`);
  try {
    await nextFrame();
    await fn(b);
  } catch (e) {
    console.error(e);
    toast(`${label} didn't finish: ${e && e.message ? e.message : e}`, 'error', 9000);
  } finally {
    b.done();
    jobRunning = false;
    if (rerender) render();
  }
}

/* ---------- Modal dialogs ---------- */
function openModal({ title, body, actions = [], wide = false, className = '', onClose }) {
  const backdrop = h('div', { class: 'modal' });
  const card = h('div', { class: `modal-card ${wide ? 'wide' : ''} ${className}`.trim(), role: 'dialog', 'aria-modal': 'true' });
  const close = (value) => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose(value);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(null); }
  };
  if (title) card.append(h('h3', null, title));
  if (body) card.append(body);
  if (actions.length) {
    card.append(h('div', { class: 'modal-actions' }, actions.map((a) => h('button', {
      type: 'button',
      class: `btn ${a.primary ? 'primary' : ''} ${a.cls || ''}`.trim(),
      disabled: !!a.disabled,
      id: a.id || null,
      onclick: () => { const r = a.run ? a.run() : undefined; if (r !== false) close(a.value === undefined ? true : a.value); },
    }, a.label))));
  }
  backdrop.append(card);
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) backdrop._downOnBackdrop = true; });
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop && backdrop._downOnBackdrop) close(null); backdrop._downOnBackdrop = false; });
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey, true);
  const focusable = card.querySelector('input, textarea, select, button.primary, button');
  if (focusable) setTimeout(() => focusable.focus(), 30);
  return { close, card };
}

function askPassword(name, wrong) {
  return new Promise((resolve) => {
    const input = h('input', { class: 'text full', id: 'pw-input', type: 'password', autocomplete: 'off', 'aria-label': 'Password' });
    const form = h('form', null,
      h('p', { id: 'pw-msg' }, wrong ? "That password didn't work. Try again." : 'Type its password to open it. The password never leaves this Mac.'),
      input);
    let done = false;
    const m = openModal({
      title: `“${name}” is password protected`,
      body: form,
      actions: [
        { label: 'Skip this file', value: null },
        { label: 'Open', primary: true, run: () => { done = true; m.close(input.value); return false; } },
      ],
      onClose: (v) => resolve(done ? v : (v === true ? input.value : null)),
    });
    m.card.id = 'pw-modal';
    form.addEventListener('submit', (e) => { e.preventDefault(); done = true; m.close(input.value); });
    setTimeout(() => input.focus(), 40);
  });
}

/* ---------- Output ---------- */
async function makeZip(files) {
  const chunks = [];
  let failure = null;
  const zip = new fflate.Zip((err, chunk) => { if (err) failure = err; else chunks.push(chunk); });
  const used = new Set();
  for (const f of files) {
    let name = f.name, k = 2;
    while (used.has(name.toLowerCase())) name = f.name.replace(/(\.[^.]+)?$/, (ext) => ` (${k++})${ext || ''}`);
    used.add(name.toLowerCase());
    const data = f.data instanceof Blob ? await blobBytes(f.data) : f.data;
    const entry = f.compress ? new fflate.ZipDeflate(name, { level: 6 }) : new fflate.ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  }
  zip.end();
  if (failure) throw failure;
  return new Blob(chunks, { type: 'application/zip' });
}
function download(data, name, quiet) {
  // A neutral type makes every browser save the file instead of opening it over the toolkit.
  const blob = new Blob([data], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  if (!quiet) {
    toast(`“${name}” is ready (${fmtSize(blob.size)}). Check your browser’s downloads or save dialog.`, 'ok', 9000, { label: 'Save again', run: () => download(data, name, true) });
  }
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

/* ---------- Shared view helpers ---------- */
function seg(options, value, onChange, label) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label || null },
    options.map(([v, text, title]) => h('button', {
      type: 'button',
      class: v === value ? 'on' : null,
      title: title || null,
      'aria-pressed': String(v === value),
      onclick: () => { if (v !== value) onChange(v); },
    }, text)));
}
const field = (label, control) => h('div', { class: 'field' }, h('span', { class: 'flabel' }, label), control);
const summary = (text) => h('span', { class: 'summary' }, text);
const hint = (text) => h('span', { class: 'hint' }, text);
function primary(label, run, disabled, title) {
  return h('button', { type: 'button', class: 'btn primary', id: 'primary', disabled: !!disabled, title: title || null, onclick: run }, label);
}
function bar(left, right) {
  return h('div', { class: 'bar-inner' }, h('div', { class: 'bar-opts' }, left), h('div', { class: 'bar-end' }, right));
}
function button(label, icon, onClick, cls = 'btn', title) {
  return h('button', { type: 'button', class: cls, onclick: onClick, title: title || null }, icon && ico(icon, 'bi'), label);
}
function tileBtn(icon, label, onClick, extra = '') {
  return h('button', {
    type: 'button',
    class: `tile-btn ${extra}`.trim(),
    'aria-label': label,
    title: label,
    html: ICON[icon],
    onclick: (e) => { e.stopPropagation(); onClick(e); },
  });
}
function iconBtn(icon, label, onClick, cls = 'icon-btn') {
  return h('button', { type: 'button', class: cls, 'aria-label': label, title: label, html: ICON[icon], onclick: onClick });
}
function check(label, checked, onChange, note) {
  const input = h('input', { type: 'checkbox', checked: !!checked });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'check' }, input, h('span', null, label, note ? h('small', null, ` ${note}`) : null));
}
function numberInput(value, { min, max, step = 1, width, label, onChange }) {
  const input = h('input', { type: 'number', class: 'num', min: min ?? null, max: max ?? null, step, value: String(value), 'aria-label': label || null });
  if (width) input.style.width = width;
  input.addEventListener('change', () => {
    let v = Number(input.value);
    if (!Number.isFinite(v)) v = value;
    if (min != null) v = Math.max(min, v);
    if (max != null) v = Math.min(max, v);
    onChange(v);
  });
  return input;
}
