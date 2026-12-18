/* ---------- Lock PDF and Unlock PDF ---------- */
/* What a locked PDF blocks, in words ("printing and copying"). */
function protectBlocked(crypt) {
  const p = crypt.P | 0;
  const off = (bit) => !(p & (1 << (bit - 1)));
  const out = [];
  if (off(3)) out.push('printing');
  if (off(5)) out.push('copying');
  if (off(4) || off(6) || (crypt.R > 2 && (off(9) || off(11)))) out.push('editing');
  return out;
}
const andList = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0] || '');
/* A file row: thumbnail, name, a short status, remove button. */
function protectRow(st, it, status, cls) {
  const src = sources.get(it.srcId);
  return h('div', { class: 'row protect-row', 'data-key': it.key },
    h('div', { class: 'slot' }, sheet(src, 0)),
    h('div', null,
      h('div', { class: 'row-name', title: src.name }, src.name),
      h('div', { class: 'row-meta' }, describe(src), status ? h('span', { class: cls || null }, `, ${status}`) : null)),
    h('div', { class: 'result' }),
    h('div', { class: 'row-actions' }, iconBtn('x', 'Remove', () => removeItem(st, it.key))));
}

defineTool({
  id: 'lock', group: 'protect', order: 1, icon: 'lock',
  name: 'Lock PDF', title: 'Lock PDF',
  desc: 'Password-protect PDFs so only people who know the password can open them.',
  blurb: 'Add a password so only the right people can open it.',
  accept: ['pdf'], multi: true, dz: 'Every PDF you add gets the same password.',
  state: { items: [], pw: '', pw2: '', show: false, print: true, copy: true },
  // The password itself is never saved.
  loadPrefs(p) { this.state.print = p.print !== false; this.state.copy = p.copy !== false; },
  savePrefs() { return { print: this.state.print, copy: this.state.copy }; },
  attach(src) { this.state.items.push({ key: uid(), srcId: src.id }); },
  live() { return itemsLive(this.state.items); },
  view() {
    const st = this.state;
    if (!st.items.length) return { content: dropZone(this) };
    const rows = h('div', { class: 'rows' }, st.items.map((it) => {
      const src = sources.get(it.srcId);
      let status = null, cls = null;
      if (willFlatten(src)) { status = 'pages will be saved as images'; cls = 'warn'; }
      else if (src.crypt) status = src.crypt.hasOpenPassword ? 'has a password now, it gets the new one' : 'locked now, it gets your password';
      return protectRow(st, it, status, cls);
    }));
    const input = (id, label, value) => h('input', {
      type: st.show ? 'text' : 'password', class: 'text pw-field', id, value, placeholder: label, 'aria-label': label,
      autocomplete: 'new-password', spellcheck: 'false', autocapitalize: 'off',
    });
    const pw1 = input('lock-pw', 'Password', st.pw);
    const pw2 = input('lock-pw2', 'Type it again', st.pw2);
    const err = h('span', { class: 'field-error', id: 'lock-err', 'aria-live': 'polite' });
    const label = st.items.length > 1 ? 'Lock PDFs' : 'Lock PDF';
    const go2 = primary(label, () => this.run());
    const update = () => {
      st.pw = pw1.value;
      st.pw2 = pw2.value;
      err.textContent = st.pw && st.pw2 && st.pw !== st.pw2 && !st.pw.startsWith(st.pw2) ? 'The passwords don\u2019t match.' : '';
      go2.disabled = !st.pw || st.pw !== st.pw2;
      go2.title = !st.pw ? 'Type a password first' : st.pw !== st.pw2 ? 'Type the same password twice' : '';
    };
    pw1.addEventListener('input', update);
    pw2.addEventListener('input', update);
    pw2.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go2.disabled) this.run(); });
    pw2.addEventListener('blur', () => { if (st.pw2 && st.pw !== st.pw2) err.textContent = 'The passwords don\u2019t match.'; });
    const showBtn = h('button', { type: 'button', class: 'btn quiet small pw-show', 'aria-pressed': String(st.show) }, st.show ? 'Hide' : 'Show');
    showBtn.addEventListener('click', () => {
      st.show = !st.show;
      pw1.type = pw2.type = st.show ? 'text' : 'password';
      showBtn.textContent = st.show ? 'Hide' : 'Show';
      showBtn.setAttribute('aria-pressed', String(st.show));
    });
    update();
    const set = (key) => (v) => { st[key] = v; savePrefs(); render(); };
    const restricted = !st.print || !st.copy;
    const note = h('div', { class: 'note-card' }, ico('lock'),
      h('div', null,
        h('strong', null, 'Keep the password somewhere safe. '),
        'Nobody can open a locked PDF without it, not even Folio. Locked PDFs open in Preview, Acrobat, Chrome, Edge and Safari.',
        restricted ? ` People who know the password still can't ${andList([!st.print && 'print it', !st.copy && 'copy its text'].filter(Boolean))}.` : ''));
    return {
      actions: [addMoreBtn(), clearBtn(() => { st.items = []; })],
      content: h('div', null, rows, note),
      bar: bar([
        field('Password', h('div', { class: 'inline-group pw-group' }, pw1, pw2, showBtn)),
        err,
        check('Allow printing', st.print, set('print')),
        check('Allow copying text', st.copy, set('copy')),
      ], [go2]),
    };
  },
  async run() {
    const st = this.state;
    if (!st.pw || st.pw !== st.pw2) return;
    const restricted = !st.print || !st.copy;
    await runJob('Locking', async (b) => {
      const files = [];
      let k = 0;
      for (const it of st.items) {
        const src = sources.get(it.srcId);
        await b.update(k, st.items.length, st.items.length > 1 ? `Locking \u201c${src.name}\u201d` : 'Locking\u2026');
        let doc = await loadFresh(src);
        if (!doc) doc = await buildDoc(allRefs(src), null, null);
        // With printing or copying turned off, the owner password is random so nobody can lift the limits.
        const data = await PdfCrypt.saveLocked(doc, { password: st.pw, ownerPassword: restricted ? randomToken(32) : st.pw, print: st.print, copy: st.copy });
        files.push({ name: `${baseName(src.name)} (locked).pdf`, data });
        k++;
      }
      if (files.length === 1) download(files[0].data, files[0].name);
      else download(await makeZip(files), 'Locked PDFs.zip');
    });
  },
});

defineTool({
  id: 'unlock', group: 'protect', order: 2, icon: 'unlock',
  name: 'Unlock PDF', title: 'Unlock PDF',
  desc: 'Take the password off PDFs, along with any limits on printing, copying or editing. You need to know the password.',
  blurb: 'Remove a password you know, or printing and copying limits.',
  accept: ['pdf'], multi: true, dz: 'You\u2019ll be asked for each password. It never leaves this Mac.',
  state: { items: [] },
  attach(src) {
    this.state.items.push({ key: uid(), srcId: src.id });
    if (!src.crypt && !src.encrypted) toast(`\u201c${src.name}\u201d isn\u2019t locked, so there\u2019s nothing to remove.`, 'info', 6000);
  },
  live() { return itemsLive(this.state.items); },
  status(src) {
    if (src.encrypted && !src.crypt) return { kind: 'stuck', text: 'locked in a way Folio can\u2019t undo', cls: 'err' };
    if (!src.crypt) return { kind: 'plain', text: 'not locked, nothing to remove', cls: null };
    const blocked = protectBlocked(src.crypt);
    let text;
    if (src.crypt.hasOpenPassword) text = blocked.length ? `password to open, and ${andList(blocked)} blocked` : 'password to open';
    else text = blocked.length ? `${andList(blocked)} blocked` : 'encrypted, no limits';
    return { kind: 'locked', text, cls: 'locked' };
  },
  view() {
    const st = this.state;
    if (!st.items.length) return { content: dropZone(this) };
    const rows = h('div', { class: 'rows' }, st.items.map((it) => {
      const s = this.status(sources.get(it.srcId));
      return protectRow(st, it, s.text, s.cls);
    }));
    const n = st.items.filter((it) => this.status(sources.get(it.srcId)).kind === 'locked').length;
    const label = n > 1 ? 'Unlock PDFs' : 'Unlock PDF';
    return {
      actions: [addMoreBtn(), clearBtn(() => { st.items = []; })],
      content: rows,
      bar: bar([hint('The unlocked copy opens without a password and has no limits.')],
        [summary(n ? `${plural(n, 'file')} to unlock` : 'Nothing to unlock'), primary(label, () => this.run(), !n)]),
    };
  },
  async run() {
    const st = this.state;
    const todo = st.items.map((it) => sources.get(it.srcId)).filter((src) => this.status(src).kind === 'locked');
    if (!todo.length) return;
    await runJob('Unlocking', async (b) => {
      const files = [];
      let k = 0;
      for (const src of todo) {
        await b.update(k++, todo.length, todo.length > 1 ? `Unlocking \u201c${src.name}\u201d` : 'Unlocking\u2026');
        const doc = await loadFresh(src);
        if (!doc) { toast(`Couldn\u2019t unlock \u201c${src.name}\u201d.`, 'error'); continue; }
        files.push({ name: `${baseName(src.name)} (unlocked).pdf`, data: await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false }) });
      }
      if (files.length === 1) download(files[0].data, files[0].name);
      else if (files.length) download(await makeZip(files), 'Unlocked PDFs.zip');
    });
  },
});
