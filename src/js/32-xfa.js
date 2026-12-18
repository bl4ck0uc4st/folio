/* ---------- Fill Adobe form ---------- */
/* Dynamic XFA forms (IRCC immigration forms, many tax and government forms) hold a "Please wait…" page plus an XML
   form that only Adobe Reader lays out. pdf.js can lay that XML out as HTML (enableXfa), which is what this tool
   shows. Answers live in the pdf.js document's annotationStorage. Saving writes them into the form's own data as an
   incremental update, so the file stays an Adobe form that Adobe Reader and Folio reopen with the answers in place.
   The form's own scripts (IRCC's Validate button, for one) don't run here. */

const FORM_TOOL = 'xfa';
const PRINT_SCALE = 96 / 72; // CSS pixels per point on paper

/* pdf.js asks a "link service" to wire up links inside a form. Web links open in a new tab; nothing else is needed. */
const FORM_LINKS = {
  externalLinkEnabled: true, eventBus: null, page: 0, pagesCount: 0, rotation: 0, isInPresentationMode: false,
  addLinkAttributes(a, url) {
    if (/^https?:\/\//i.test(url || '')) { a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; }
  },
  getDestinationHash: () => '#', getAnchorUrl: () => '#',
  goToDestination() {}, goToPage() {}, executeNamedAction() {}, executeSetOCGState() {}, setHash() {}, cachePageRef() {},
};

/* Passwords typed this session (memory only), so a locked form isn't asked for twice: this tool opens its own
   copy of the file, with pdf.js's form support switched on. */
const typedPasswords = new Map();
{
  const ask = askPassword;
  askPassword = (name, wrong) => ask(name, wrong).then((pw) => { if (pw != null) typedPasswords.set(name, pw); return pw; });
}

/* Opens a PDF with XFA support. With ask = false it never asks for a password; it gives up instead. */
function openFormDoc(src, ask) {
  let cancelled = false, tries = 0;
  const pw = src.password || typedPasswords.get(src.name);
  const task = pdfjsLib.getDocument({
    data: src.bytes.slice(), password: pw || undefined, enableXfa: true,
    isEvalSupported: false, disableAutoFetch: true, disableStream: true, verbosity: 0,
  });
  task.onPassword = (update) => {
    if (!ask) { cancelled = true; task.destroy(); return; }
    askPassword(src.name, tries++ > 0).then((p) => { if (p == null) { cancelled = true; task.destroy(); } else update(p); });
  };
  return task.promise.catch((e) => { throw cancelled ? Object.assign(new Error('No password'), { cancelled: true }) : e; });
}
const xfaViewport = (p, scale) => pdfjsLib.getXfaPageViewport(p.xfa, { scale }).clone({ dontFlip: true });

/* Forms often name fonts that aren't in the file or on this computer (Myriad Pro). The bundled Carlito stands in:
   it's a little narrower than Myriad, so labels still fit the boxes the form measured for them. */
let formFontsAdded = false;
function addFormFonts() {
  if (formFontsAdded) return;
  formFontsAdded = true;
  const styles = { regular: {}, bold: { weight: '700' }, italic: { style: 'italic' }, bolditalic: { weight: '700', style: 'italic' } };
  for (const [style, desc] of Object.entries(styles)) {
    try { document.fonts.add(new FontFace('Folio Form Sans', fflate.unzlibSync(base64ToBytes(fontData().carlito[style].ttf)), desc)); } catch (e) { console.warn(e); }
  }
}
function fallbackFonts(family) {
  const f = family.toLowerCase();
  if (/courier|mono|consol|ocr/.test(f)) return '"Courier New", Courier, monospace';
  if (/times|minion|garamond|georgia|cambria|palatino|baskerville|serif/.test(f) && !/sans/.test(f)) return '"Times New Roman", Times, serif';
  return '"Folio Form Sans", "Helvetica Neue", Arial, sans-serif';
}
/* Small fixes after pdf.js draws a form page. */
function tidyXfa(layer) {
  for (const el of layer.querySelectorAll('[style*="font-family"]')) {
    const fam = el.style.fontFamily;
    if (fam && !fam.includes(',')) el.style.fontFamily = `${fam}, ${fallbackFonts(fam)}`;
  }
  // IRCC forms show "JavaScript has been disabled…" until their own script hides it. The note above the pages covers that.
  for (const el of layer.querySelectorAll('[xfaname*="javascript" i]')) if (!el.querySelector('input, select, textarea, button')) el.classList.add('xf-script-note');
}

/* Runs for every PDF added anywhere. A dynamic Adobe form's pages only say "Please wait…" outside this tool, so
   point the person here. The cheap metadata check (an XFA form without regular form fields) clears almost every PDF;
   only those few get opened with XFA on, to be sure pdf.js can lay them out. */
async function noteAdobeForm(src) {
  if (S.tool === FORM_TOOL) return;
  try {
    const { info } = await (await getPdfjs(src)).getMetadata();
    if (!info || !info.IsXFAPresent || info.IsAcroFormPresent) return;
    const pd = await openFormDoc(src, false);
    src.adobeForm = pd.isPureXfa;
    pd.destroy();
  } catch { return; }
  if (!src.adobeForm || S.tool === FORM_TOOL || !sources.has(src.id)) return;
  const name = TOOL[FORM_TOOL].name;
  toast(`“${src.name}” is an Adobe form. Open it in ${name} to see and fill it.`, 'info', 15000, { label: `Open ${name}`, run: () => openInFormTool(src) });
}
function openInFormTool(src) {
  const tool = TOOL[FORM_TOOL];
  for (const t of $$('#toasts .toast')) if (t.textContent.includes(src.name)) t.remove();
  if (tool.state.srcId !== src.id) {
    if (sources.has(src.id) && src.bytes) tool.attach(src);
    else { go(FORM_TOOL); addFiles([src.file]); return; }
  }
  go(FORM_TOOL);
}

class FormFiller {
  constructor(tool) {
    this.tool = tool;
    this.st = tool.state;
    this.pd = null;
    this.pages = [];
    this.pageEls = [];
    this.root = null;
    this.printing = null;
    window.addEventListener('resize', () => {
      if (S.tool === tool.id && this.root && !this.st.zoom) { clearTimeout(this._rz); this._rz = setTimeout(() => this.layout(), 120); }
    });
    // The browser's own Print menu should print the form too, not Folio's window.
    window.addEventListener('beforeprint', () => { if (S.tool === tool.id && this.root && !this.printing) this.printing = this.printView(); });
    window.addEventListener('afterprint', () => this.endPrint());
  }
  get src() { return this.st.srcId && sources.get(this.st.srcId); }

  open(src) {
    const cur = this.src;
    if (!this.st.dirty || !cur || cur.id === src.id) { this.load(src); return; }
    this.pending = src; // keeps the new file alive while the person decides
    openModal({
      title: 'Open a different form?',
      body: h('p', null, `Your answers in “${cur.name}” aren't saved yet. To keep them, choose Cancel, then Save filled form.`),
      actions: [{ label: 'Cancel', value: null }, { label: 'Open the new form', primary: true }],
      onClose: (v) => { this.pending = null; if (v === true) this.load(src); else render(); },
    });
  }
  close() {
    this.token = null;
    this.endPrint();
    if (this.pd) this.pd.destroy();
    this.pd = null;
    this.pages = [];
    this.pageEls = [];
    this.root = null;
    this.saved = false;
  }
  async load(src) {
    const st = this.st;
    this.close();
    Object.assign(st, { srcId: src.id, phase: 'loading', dirty: false });
    const token = (this.token = {});
    if (S.tool === this.tool.id) render();
    await nextFrame(); // let "Opening…" show: laying out a big form keeps the page busy for a moment
    let pd = null;
    try {
      pd = await openFormDoc(src, true);
      if (token !== this.token) { pd.destroy(); return; }
      if (pd.isPureXfa) {
        const kids = (pd.allXfaHtml && pd.allXfaHtml.children) || [];
        if (!kids.length) throw new Error('The form has no pages');
        this.pages = kids.map((xfa) => { const vp = pdfjsLib.getXfaPageViewport(xfa, { scale: 1 }); return { w: vp.width, h: vp.height, xfa }; });
        st.phase = 'xfa';
      } else {
        const fields = await pd.getFieldObjects();
        const fillable = fields && Object.values(fields).some((list) => list.some((f) => ['text', 'checkbox', 'radiobutton', 'combobox', 'listbox'].includes(f.type)));
        st.phase = fillable ? 'acroform' : 'none';
        pd.destroy();
        pd = null;
      }
    } catch (e) {
      if (token !== this.token) return;
      if (pd) pd.destroy();
      if (e && e.cancelled) {
        Object.assign(st, { srcId: null, phase: null });
        toast(`Skipped “${src.name}”. It needs its password to open.`, 'error');
      } else {
        console.warn(e);
        st.phase = 'failed';
      }
      if (S.tool === this.tool.id) render();
      return;
    }
    if (pd) {
      this.pd = pd;
      pd.annotationStorage.onSetModified = () => { st.dirty = true; this.refreshBar(); };
      pd.annotationStorage.onResetModified = () => { st.dirty = false; this.refreshBar(); };
      this.build();
    }
    if (S.tool === this.tool.id) render();
  }

  /* ----- Pages ----- */
  build() {
    addFormFonts();
    this.scale = this.scaleFor();
    this.root = h('div', { class: 'xf-pages' });
    this.root.addEventListener('click', (e) => {
      if (e.target.closest('.xfaButton')) toast('Buttons inside the form, like Validate, run Adobe scripts, so they only work in Adobe Reader.', 'info', 7000);
    });
    this.pageEls = this.pages.map((p, i) => {
      const layer = h('div');
      const el = h('div', { class: 'xf-page' }, layer);
      el._layer = layer;
      pdfjsLib.XfaLayer.render({ viewport: xfaViewport(p, this.scale), div: layer, xfaHtml: p.xfa, annotationStorage: this.pd.annotationStorage, linkService: FORM_LINKS, intent: 'display' });
      tidyXfa(layer);
      this.root.append(h('div', { class: 'xf-page-wrap' }, el, h('div', { class: 'xf-page-num' }, `Page ${i + 1} of ${this.pages.length}`)));
      return el;
    });
  }
  scaleFor() {
    if (this.st.zoom) return this.st.zoom;
    const content = $('#content');
    const avail = Math.max(280, (content ? content.clientWidth : 900) - 64);
    return clamp(Math.min(avail, 920) / Math.max(...this.pages.map((p) => p.w), 1), 0.4, 2.2);
  }
  layout() {
    if (!this.root || !this.root.isConnected) return;
    const s = (this.scale = this.scaleFor());
    this.pageEls.forEach((el, i) => {
      const p = this.pages[i];
      el.style.width = `${p.w * s}px`;
      el.style.height = `${p.h * s}px`;
      pdfjsLib.XfaLayer.update({ viewport: xfaViewport(p, s), div: el._layer });
    });
    if (this.zoomLabel) this.zoomLabel.textContent = `${Math.round(s * 100)}%`;
  }
  setZoom(z) {
    const c = $('#content');
    const mid = c.scrollHeight ? (c.scrollTop + c.clientHeight / 2) / c.scrollHeight : 0;
    this.st.zoom = z ? clamp(z, 0.4, 3) : null;
    this.layout();
    c.scrollTop = mid * c.scrollHeight - c.clientHeight / 2;
  }

  /* ----- View ----- */
  view() {
    const st = this.st, src = this.src;
    if (!src || !st.phase) return { content: dropZone(this.tool) };
    const another = button('Choose another PDF', null, openPicker);
    if (st.phase === 'loading') return { actions: [another], content: h('div', { class: 'xf-status' }, `Opening “${src.name}”…`) };
    if (st.phase !== 'xfa') return { actions: [another], content: this.noteView(src) };
    this.zoomLabel = h('span', { class: 'zoom-label' });
    this.sumEl = summary('');
    this.refreshBar();
    return {
      layout: 'form',
      actions: [
        h('div', { class: 'zoom' },
          iconBtn('zoomout', 'Zoom out', () => this.setZoom(this.scale / 1.25)),
          this.zoomLabel,
          iconBtn('zoomin', 'Zoom in', () => this.setZoom(this.scale * 1.25)),
          button('Fit', null, () => this.setZoom(null), 'btn quiet small')),
        another,
      ],
      content: h('div', { class: 'xf-scroll' },
        h('div', { class: 'note-card xf-note' }, ico('info'), h('div', null,
          h('p', null, h('strong', null, `Adobe form, ${plural(this.pages.length, 'page')}.`), ' Type in the shaded boxes (red ones are required), then click Save filled form. It stays a form you can open and change again.'),
          h('p', null, 'Buttons inside the form, like Validate, only work in Adobe Reader. If the form asks you to validate it, do that last step there.'))),
        this.root),
      bar: bar([hint('Tab moves to the next box. Your answers stay on this Mac.')],
        [this.sumEl, button('Print or save as PDF…', null, () => this.print()), primary('Save filled form', () => this.save())]),
      after: () => {
        this.layout();
        if (this.keepScroll != null) { $('#content').scrollTop = this.keepScroll; this.keepScroll = null; }
      },
    };
  }
  noteView(src) {
    const open = (id) => button(`Open in ${TOOL[id].name}`, null, () => { TOOL[id].attach(src); go(id); });
    const [icon, title, text, tools] = {
      failed: ['alert', `Folio can't lay out “${src.name}”.`, "Parts of this form are too advanced for Folio. Open it in Adobe Acrobat Reader (it's free) to fill it in.", []],
      acroform: ['info', `“${src.name}” is a regular fillable PDF.`, "It isn't an Adobe-only form, so most PDF apps can fill it in. If the form asks for Adobe Reader (IRCC forms do), use that. You can also type on it with Edit PDF.", ['edit']],
      none: ['info', `“${src.name}” has no boxes to fill in.`, 'To type on it anyway, use Edit PDF. To sign it, use Sign PDF.', ['edit', 'sign']],
    }[this.st.phase];
    return h('div', { class: 'note-card xf-note xf-plain' }, ico(icon), h('div', null,
      h('p', null, h('strong', null, title)), h('p', null, text),
      tools.length ? h('div', { class: 'btn-row xf-note-actions' }, tools.map(open)) : null));
  }
  refreshBar() {
    if (this.sumEl) this.sumEl.textContent = this.st.dirty ? 'Not saved yet' : this.saved ? 'Saved' : '';
  }

  /* ----- Saving and printing ----- */
  async save() {
    const src = this.src, pd = this.pd;
    if (!pd) return;
    if (!pd.annotationStorage.size) { toast('Nothing to save yet. Type your answers in the shaded boxes first.'); return; }
    await runJob('Saving the form', async () => {
      const bytes = await pd.saveDocument();
      this.saved = true;
      this.refreshBar();
      download(bytes, `${baseName(src.name)} (filled).pdf`);
    }, { rerender: false });
  }
  print() {
    if (!this.pd) return;
    const start = () => { this.endPrint(); this.printing = this.printView(); window.print(); };
    if (this.st.skipPrintTip) { start(); return; }
    let skip = false;
    openModal({
      title: 'Print, or save a regular PDF',
      className: 'xf-print-tip',
      body: h('div', null,
        h('p', null, "Your browser's print window opens next."),
        h('p', null, 'For a regular PDF that opens anywhere (Preview, Chrome, phones), choose ', h('strong', null, 'Save as PDF'), " as the printer. In Safari, it's in the PDF menu at the bottom."),
        h('p', null, "That copy can't be filled in any more, so keep the filled form too."),
        check("Don't show this again", false, (v) => { skip = v; })),
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Open print window', primary: true, run: () => { if (skip) { this.st.skipPrintTip = true; savePrefs(); } setTimeout(start, 80); } },
      ],
    });
  }
  /* Draws every page again for paper (pdf.js's "print" intent shows answers as plain values) into a container that
     only print media shows. Returns the clean-up function. */
  printView() {
    const box = h('div', { id: 'xf-print', 'aria-hidden': 'true' });
    for (const p of this.pages) {
      const layer = h('div');
      box.append(h('div', { class: 'xf-print-page', style: { width: `${p.w * PRINT_SCALE}px`, height: `${p.h * PRINT_SCALE}px` } }, layer));
      pdfjsLib.XfaLayer.render({ viewport: xfaViewport(p, PRINT_SCALE), div: layer, xfaHtml: p.xfa, annotationStorage: this.pd.annotationStorage, linkService: FORM_LINKS, intent: 'print' });
      tidyXfa(layer);
      for (const el of layer.querySelectorAll('.xfaPrintOnly')) el.classList.remove('xfaPrintOnly');
    }
    const first = this.pages[0];
    const size = h('style', { id: 'xf-page-size' }, `@page { size: ${first.w}pt ${first.h}pt; margin: 0; }`);
    document.head.append(size);
    document.body.append(box);
    document.body.classList.add('xf-printing');
    return () => { box.remove(); size.remove(); document.body.classList.remove('xf-printing'); };
  }
  endPrint() {
    if (this.printing) { this.printing(); this.printing = null; }
  }
  onKey(e, { mod }) {
    if (!mod || e.shiftKey || !this.root) return false;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); this.save(); return true; }
    if (k === 'p') { e.preventDefault(); this.print(); return true; }
    return false;
  }
}

{
  const tool = defineTool({
    id: FORM_TOOL, group: 'edit', order: 2.5, icon: 'form',
    name: 'Fill Adobe form', title: 'Fill Adobe form',
    desc: 'Open and fill forms that only work in Adobe Reader, like IRCC immigration forms. Keep them as forms, or save regular PDFs.',
    blurb: 'Open forms that only work in Adobe Reader, like IRCC forms.',
    accept: ['pdf'], multi: false,
    dz: 'Choose a form that only says “Please wait…” in other apps, like an IRCC application. Its pages open here, ready to type in.',
    state: { srcId: null, phase: null, zoom: null, dirty: false, skipPrintTip: false },
    loadPrefs(p) { this.state.skipPrintTip = p.skipPrintTip === true; },
    savePrefs() { return { skipPrintTip: this.state.skipPrintTip }; },
    attach(src) { this.ff.open(src); },
    live() { return [this.state.srcId, this.ff.pending && this.ff.pending.id].filter(Boolean); },
    dirty() { return this.state.dirty; },
    view() { return this.ff.view(); },
    leave() { this.ff.keepScroll = $('#content').scrollTop; this.ff.endPrint(); },
    onKey(e, ctx) { return this.ff.onKey(e, ctx); },
  });
  tool.ff = new FormFiller(tool);
  TOOL_WORDS[FORM_TOOL] = 'xfa adobe acrobat reader ircc immigration visa government tax form forms please wait fillable fill';
  window.PDFToolkit = Object.assign(window.PDFToolkit || {}, {
    formPrint: { start: () => { tool.ff.endPrint(); tool.ff.printing = tool.ff.printView(); }, end: () => tool.ff.endPrint() },
  });
}
