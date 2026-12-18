/* ---------- Protect PDF ---------- */
// Unlock is a reading session. Only Remove PDF Password writes an unprotected copy.
defineTool({
  id: 'unlock', group: 'protect', order: 2, icon: 'unlock', name: 'Unlock PDF', title: 'Unlock PDF',
  desc: 'Open a PDF for reading on this Mac. The file keeps its password.',
  blurb: 'Read a protected document without making a copy.',
  dz: 'Enter the current password to open this PDF in Reader.',
  multi: false, readOnly: true,
  view() {
    return { content: dropZone(this, button('Remove PDF Password', null, () => go('remove'), 'btn quiet',
      'Save a separate copy that opens without a password')) };
  },
  attach(src) {
    TOOL.reader.attach(src);
    go('reader');
  },
});

function pdfPasswordError(password, confirmation) {
  if (password.includes('\0')) return 'A password cannot contain a null character.';
  if (confirmation === undefined) return password.length ? '' : 'Enter the current password.';
  if (!password.trim()) return 'Choose a password to open your PDF.';
  if (new TextEncoder().encode(password.normalize('NFKC')).length > 127) {
    return 'Use at most 127 bytes (fewer characters for some languages).';
  }
  if (password !== confirmation) return 'The passwords don’t match.';
  return '';
}

async function passwordFreeCopy(src, password) {
  const handler = PdfCrypt.open(src.bytes, password);
  if (!handler) throw new Error('This PDF is already unlocked. No password needs to be removed.');
  if (!handler.hasOpenPassword && !handler.owner) throw new Error('Enter the owner password to remove editing restrictions.');
  // Decrypt a fresh copy to preserve text, links, form fields and page geometry.
  // Never flatten pages or fall back to a rasterized copy if this operation fails.
  const doc = await PdfCrypt.load(src.bytes, handler);
  const originalCount = doc.getPageCount();
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  const copy = await PDFDocument.load(bytes, { updateMetadata: false });
  if (copy.isEncrypted || !originalCount || copy.getPageCount() !== originalCount) {
    throw new Error('Couldn’t verify the password-free copy. The original PDF is unchanged.');
  }
  return bytes;
}

async function lockCopy(src, password, st) {
  let doc = await loadFresh(src);
  if (!doc) doc = await buildDoc(allRefs(src), null, null);
  const restricted = !st.print || !st.copy;
  return PdfCrypt.saveLocked(doc, {
    password, ownerPassword: restricted ? randomToken(32) : password, print: st.print, copy: st.copy,
  });
}

for (const locking of [true, false]) {
  const name = locking ? 'Lock PDF' : 'Remove PDF Password';
  defineTool({
    id: locking ? 'lock' : 'remove', group: 'protect', order: locking ? 1 : 3, icon: locking ? 'lock' : 'unlock',
    name, title: name, multi: true,
    desc: locking ? 'Require a password to open a new copy of your PDF.'
      : 'Save a new PDF that opens without a password. The original stays protected.',
    blurb: locking ? 'Protect a PDF with a password.' : 'Permanently remove the password from a new copy.',
    dz: locking ? 'Choose one or more PDFs to protect with the same password.'
      : 'Choose a protected PDF and enter its current password.',
    rawPdf: !locking,
    state: { items: [], print: true, copy: true },
    loadPrefs(p) { this.state.print = p.print !== false; this.state.copy = p.copy !== false; },
    savePrefs() { return locking ? { print: this.state.print, copy: this.state.copy } : undefined; },
    attach(src) { this.state.items.push({ key: uid(), srcId: src.id }); },
    live() { return itemsLive(this.state.items); },
    view() {
      const st = this.state;
      if (!st.items.length) return { content: dropZone(this) };
      const files = st.items.map((it) => sources.get(it.srcId));
      const batch = files.length > 1;
      const error = h('div', { class: 'field-error', id: locking ? 'lock-err' : 'remove-err', role: 'alert' });
      const success = h('div', { class: 'pdf-success', role: 'status', hidden: true });
      // Keep passwords in the visible controls only, never in preferences, tool state or the source.
      const passwordField = (label, id) => h('input', {
        type: 'password', class: 'text full', id, 'aria-label': label, autocomplete: 'new-password',
        spellcheck: 'false', autocapitalize: 'off',
      });
      const passwords = locking ? [passwordField('New password', 'lock-pw'), passwordField('Confirm password', 'lock-pw2')]
        : files.map((src, i) => passwordField(batch ? `Current password for ${src.name}` : 'Current password', 'remove-pw-' + i));
      const fieldFor = (input) => h('label', { class: 'pdf-label' }, input.getAttribute('aria-label'), input);
      const cards = files.map((src, i) => {
        let detail = src.pages ? describe(src) : fmtSize(src.size);
        if (locking && willFlatten(src)) detail += ' · Pages will be saved as images';
        else if (locking && src.encrypted) detail += ' · The existing password will change';
        const it = st.items[i];
        return [
          h('div', { class: 'pdf-info protect-row', 'data-key': it.key }, toolMark(this),
            h('div', { class: 'pdf-info-name' }, h('strong', { title: src.name }, src.name), hint(detail)),
            batch && iconBtn('x', `Remove ${src.name}`, () => removeItem(st, it.key))),
          !locking && batch && fieldFor(passwords[i]),
        ];
      });
      const show = check('Show password', false, (yes) => {
        for (const input of passwords) input.type = yes ? 'text' : 'password';
      });
      show.classList.add('pw-show');
      const permit = (key) => (yes) => { st[key] = yes; savePrefs(); };
      const controls = h('div', { class: 'pdf-options' }, show,
        locking && check('Allow printing', st.print, permit('print')),
        locking && check('Allow copying text', st.copy, permit('copy')));
      function fail(input, message) {
        error.textContent = message;
        input.focus();
        input.select();
      }
      const submit = async () => {
        if (jobRunning) return;
        success.hidden = true;
        error.textContent = '';
        if (locking) {
          const message = pdfPasswordError(passwords[0].value, passwords[1].value);
          if (message) return fail(passwords[0].value !== passwords[1].value ? passwords[1] : passwords[0], message);
        } else {
          for (const input of passwords) {
            const message = pdfPasswordError(input.value);
            if (message) return fail(input, message);
          }
        }
        await runJob(locking ? 'Locking PDF' : 'Removing PDF password', async (busy) => {
          const output = [];
          for (const [i, src] of files.entries()) {
            if (batch) await busy.update(i, files.length, `Processing “${src.name}”`);
            const input = passwords[locking ? 0 : i];
            try {
              const data = locking ? await lockCopy(src, input.value, st) : await passwordFreeCopy(src, input.value);
              output.push({ name: baseName(src.name) + (locking ? ' (locked).pdf' : ' (no password).pdf'), data });
            } catch (e) {
              const reason = e.code === 'password' ? 'That password didn’t work. Check it and try again.' : e.message;
              return fail(input, (batch ? `“${src.name}” — ` : '') + reason);
            }
          }
          const filename = batch ? (locking ? 'Locked PDFs.zip' : 'PDFs without passwords.zip') : output[0].name;
          download(batch ? await makeZip(output) : output[0].data, filename);
          for (const input of passwords) input.value = '';
          if (show.querySelector('input').checked) show.querySelector('input').click();
          if (!locking) {
            success.replaceChildren(h('strong', null, batch ? 'Passwords removed from the copies.' : 'Password removed from the copy.'),
              h('span', null, `Check your browser’s downloads for “${filename}”. Your original files are unchanged.`));
            success.hidden = false;
          }
        }, { rerender: false });
      };
      const panel = h('section', { class: 'pdf-panel pdf-password',
        oninput: () => { success.hidden = true; error.textContent = ''; },
        onkeydown: (e) => {
          if (e.key === 'Enter' && !e.isComposing && e.target.matches('input.text')) { e.preventDefault(); submit(); }
        },
      }, cards,
      (files.some((src) => src.signed) || !locking) && h('p', { class: 'pdf-caution' }, 'Rewriting a signed PDF can invalidate digital signatures.'),
      (locking || !batch) && passwords.map(fieldFor), controls,
      h('p', { class: 'hint' }, locking
        ? 'AES-256 encryption. Keep the password somewhere safe. Folio doesn’t store it and can’t recover it.'
        : 'Folio checks the new copy before download. If the PDF opens without a password but restricts editing, enter the owner password.'),
      error, primary(locking ? (batch ? 'Lock PDFs' : name) : 'Save without password', submit), success);
      return {
        actions: [addMoreBtn(), clearBtn(() => { st.items = []; })],
        content: panel, after: () => passwords[0].focus({ preventScroll: true }),
      };
    },
  });
}
