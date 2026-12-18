/* ---------- PDF Reader ---------- */
function attachPdfSources(tool, list) {
  for (const src of list) {
    // Editing or signing an XFA placeholder would silently omit the actual form.
    if (src.xfa && (tool.id === 'edit' || tool.id === 'sign')) {
      if (S.tool === tool.id) {
        TOOL.reader.attach(src);
        go('reader');
        toast('Opened this Adobe form in Reader to keep its fields intact. Choose Fill Adobe form to enter answers.');
      }
    } else {
      tool.attach(src);
    }
  }
}

// Show PDF.js's layout only. No active links, scripts, HTML injection, form
// submission or external resources, even if the form describes such actions.
function readOnlyXfa(root, vp) {
  const tags = new Set('div p span b i em strong sub sup u br ol ul li a img label button input textarea select option svg path line rect ellipse circle polygon polyline g'.split(' '));
  const attrs = new Set('class xfaName type alt role aria-label aria-level aria-required aria-checked width height x y x1 y1 x2 y2 rx ry cx cy r d points fill stroke viewBox value selected checked title textContent'.split(' '));
  const safeValue = v => typeof v === 'string' && !/url\s*\(|\\|@import|expression\s*\(/i.test(v);
  function clean(node) {
    if (!node || node.name === '#text') return node;
    if (!tags.has(node.name)) return null;
    const attr = {};
    for (const [key,value] of Object.entries(node.attributes || {})) {
      if (value == null) continue;
      if (key === 'style') {
        attr.style = Object.fromEntries(Object.entries(value).filter(([k,v]) =>
          /^[a-zA-Z-]+$/.test(k) && k !== 'cssText' && k !== 'behavior' &&
          (typeof v === 'number' || safeValue(v)) && !(k === 'position' && /fixed|sticky/i.test(v))));
      } else if (key === 'class' && Array.isArray(value)) attr.class = value.filter(c => /^xfa\w+$/.test(c));
      else if (key === 'xmlns' && value === 'http://www.w3.org/2000/svg') attr.xmlns = value;
      else if (key === 'src' && node.name === 'img' && /^(blob:|data:image\/(jpeg|png|gif|webp);base64,)/i.test(value)) attr.src = value;
      else if (key === 'type' && node.name === 'input') attr.type = ['radio','checkbox'].includes(value) ? value : 'text';
      else if (attrs.has(key) && !(['fill','stroke'].includes(key) && !safeValue(value))) attr[key] = value;
    }
    return {name:node.name, value:node.value, attributes:attr, children:(node.children || []).map(clean).filter(Boolean)};
  }
  addFormFonts();
  const div = h('div', {inert:true});
  const tree = clean(root);
  if (!tree || !tree.children.length) throw new Error('Empty form');
  pdfjsLib.XfaLayer.render({xfaHtml:tree, viewport:vp, div, linkService:{addLinkAttributes(){}}});
  for (const control of $$('input, textarea, select, button', div)) control.disabled = true;
  tidyXfa(div);
  return div;
}

defineTool({
  id: 'reader', group: 'organize', order: -1, icon: 'eye', name: 'PDF Reader', title: 'PDF Reader',
  desc: 'Read PDFs and supported Adobe XFA forms on this Mac.',
  blurb: 'Read PDFs and Adobe forms, including IRCC.',
  multi: false, readOnly: true, dz: 'Choose a PDF, including a form that normally shows “Please wait…”.',
  state: { srcId: null, page: 1, zoom: 0 },
  attach(src) { Object.assign(this.state, { srcId: src.id, page: 1, zoom: 0 }); },
  live() { return this.state.srcId ? [this.state.srcId] : []; },
  turn(n) {
    const src = sources.get(this.state.srcId);
    if (!src) return;
    this.state.page = clamp(Math.trunc(n) || 1, 1, src.pages);
    render();
    $('#content').scrollTop = 0;
  },
  onKey(e, { mod, typing }) {
    if (typing || mod || e.altKey || e.shiftKey || !this.state.srcId) return false;
    const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!dir) return false;
    e.preventDefault();
    this.turn(this.state.page + dir);
    return true;
  },
  leave() { this.observer?.disconnect(); },
  view() {
    this.observer?.disconnect();
    const st = this.state, src = sources.get(st.srcId);
    if (!src) return { content: dropZone(this) };
    const page = st.page;
    const prev = button('Previous', null, () => this.turn(page - 1), 'btn small');
    const next = button('Next', null, () => this.turn(page + 1), 'btn small');
    prev.disabled = page === 1;
    next.disabled = page === src.pages;
    const pageInput = numberInput(page, {
      min: 1, max: src.pages, label: 'Page number', onChange: (n) => this.turn(n), width: '65px',
    });
    pageInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') pageInput.blur(); });
    const zoom = h('select', { class: 'select', 'aria-label': 'Zoom' }, [0, .75, 1, 1.25, 1.5, 2, 3].map((n) =>
      h('option', { selected: st.zoom === n, value: String(n) }, n ? Math.round(n * 100) + '%' : 'Fit width')));
    zoom.onchange = () => { st.zoom = Number(zoom.value); render(); };
    const surface = h('div', { class: 'pdf-paper', role: 'region', 'aria-label': `Page ${page}` }, hint('Opening page…'));
    const stage = h('div', { class: 'pdf-reader' }, surface);
    const actions = [button('Choose another PDF', null, openPicker), clearBtn(() => { st.srcId = null; })];
    if (src.encrypted) actions.unshift(button('Remove PDF Password', 'unlock', () => {
      // Pass only the original file. The user must confirm its password to export a new copy.
      const queued = TOOL.remove.state.items.some(item => sources.get(item.srcId)?.file === src.file);
      go('remove');
      if (!queued) addFiles([src.file]);
    }));
    if (src.xfa) actions.unshift(button('Fill Adobe form', 'form', () => openInFormTool(src)));
    const status = h('span', { class: 'pdf-filename', title: src.name }, src.name);
    const warning = 'Read-only preview. Use Acrobat Reader to validate forms and generate IRCC barcodes.';
    const protectedNote = src.needsPassword ? 'Open for this session only. The original still needs its password.'
      : 'This PDF opens without a password. Enter the owner password to remove any restrictions.';
    return {
      actions,
      toolbar: h('div', { class: 'pdf-reader-header' }, status,
        src.xfa ? h('span', { class: 'pdf-caution' }, warning) : src.encrypted && hint(protectedNote)),
      content: stage,
      bar: bar([prev, field('Page', pageInput), summary('of ' + src.pages), next], [field('Zoom', zoom)]),
      after: async () => {
        try {
          const pd = await getPdfjs(src);
          const pdfPage = await pd.getPage(page);
          if (!stage.isConnected) return;
          const xfa = pd.isPureXfa ? await pdfPage.getXfa() : null;
          const viewport = (scale) => xfa ? xfaViewport({ xfa }, scale) : pdfPage.getViewport({ scale });
          const unit = viewport(1);
          const initialWidth = stage.clientWidth;
          const scale = st.zoom || clamp((initialWidth - 6) / unit.width, .1, 2);
          const vp = viewport(scale);
          let view;
          if (xfa) {
            view = readOnlyXfa(xfa, vp);
          } else {
            if (src.xfa && src.pages === 1) {
              const content = await pdfPage.getTextContent();
              if (/please\s*wait/i.test(content.items.map((i) => i.str).join(' '))) throw new Error('Unsupported form');
            }
            const factor = clamp(window.devicePixelRatio || 1, 1.5, 2);
            const result = await renderPdfPage(src, page - 1, { dpi: 72 * scale * factor });
            view = result.canvas;
          }
          if (!surface.isConnected) return;
          Object.assign(surface.style, { width: vp.width + 'px', height: vp.height + 'px' });
          surface.replaceChildren(view);
          if (!st.zoom) {
            let timer;
            this.observer = new ResizeObserver(() => {
              clearTimeout(timer);
              if (stage.clientWidth !== initialWidth) timer = setTimeout(() => {
                if (stage.isConnected) render();
              }, 130);
            });
            this.observer.observe(stage);
          }
        } catch {
          if (!surface.isConnected) return;
          surface.replaceChildren(h('p', { class: 'pdf-caution' }, src.xfa
            ? 'Folio can’t preview this Adobe form. Open the original in desktop Adobe Acrobat Reader.'
            : 'Couldn’t display this page. Try another page or check the original PDF.'));
        }
      },
    };
  },
});
