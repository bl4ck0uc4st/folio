/* ---------- Sign PDF: signatures and initials ---------- */
const SIG_KEY = 'pdf-toolkit/signatures';
const SIG_FONTS = [
  ['"Snell Roundhand", "Savoye LET", cursive', 'Snell Roundhand'],
  ['"Savoye LET", "Snell Roundhand", cursive', 'Savoye'],
  ['"Apple Chancery", "Lucida Calligraphy", cursive', 'Chancery'],
  ['"Bradley Hand", "Segoe Script", cursive', 'Bradley Hand'],
  ['"Noteworthy", "Comic Sans MS", cursive', 'Noteworthy'],
];
const SIG_INKS = ['#1D2126', '#1F3A93'];
const sigCurrent = { signature: null, initials: null };
function savedSigs() {
  try { return JSON.parse(localStorage.getItem(SIG_KEY) || '{}') || {}; } catch { return {}; }
}
function storeSig(kind, dataUrl) {
  try {
    const all = savedSigs();
    if (dataUrl) all[kind] = dataUrl; else delete all[kind];
    localStorage.setItem(SIG_KEY, JSON.stringify(all));
    return true;
  } catch { return false; }
}
async function entryFromDataUrl(url) {
  const res = base64ToBytes(url.split(',')[1] || '');
  const img = await blobToImage(new Blob([res], { type: 'image/png' }));
  const id = uid('img');
  const entry = { id, bytes: res, type: 'image/png', w: img.naturalWidth, h: img.naturalHeight, url };
  edImages.set(id, entry);
  return entry;
}
/* Crops a canvas to the area that has ink, with a little breathing room. */
function trimCanvas(c, padding = 8) {
  const ctx = c.getContext('2d');
  const { width: w, height: hgt } = c;
  const d = ctx.getImageData(0, 0, w, hgt).data;
  let x0 = w, y0 = hgt, x1 = -1, y1 = -1;
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - padding); y0 = Math.max(0, y0 - padding); x1 = Math.min(w - 1, x1 + padding); y1 = Math.min(hgt - 1, y1 + padding);
  const out = canvasFor(x1 - x0 + 1, y1 - y0 + 1);
  out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
/* Makes the paper around a photographed signature transparent. */
function liftInk(c) {
  const ctx = c.getContext('2d');
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const a = clamp((205 - lum) / 85, 0, 1);
    d[i + 3] = Math.round(a * 255 * (d[i + 3] / 255));
    if (a > 0) { const k = Math.min(1, lum / 160); d[i] = d[i] * k; d[i + 1] = d[i + 1] * k; d[i + 2] = d[i + 2] * k; }
  }
  ctx.putImageData(img, 0, 0);
}

function createSignature(kind) {
  return new Promise((resolve) => {
    const isInit = kind === 'initials';
    let tab = 'draw', ink = SIG_INKS[0], fontIdx = 0, uploaded = null, remember = false;
    const W = isInit ? 300 : 560, H = 190;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pad = canvasFor(W * dpr, H * dpr);
    pad.className = 'sig-pad';
    pad.style.width = `${W}px`;
    pad.style.height = `${H}px`;
    const pctx = pad.getContext('2d');
    pctx.scale(dpr, dpr);
    let strokes = [], cur = null;
    const redraw = () => {
      pctx.clearRect(0, 0, W, H);
      pctx.lineCap = 'round'; pctx.lineJoin = 'round'; pctx.strokeStyle = ink; pctx.fillStyle = ink;
      for (const s of strokes) {
        if (s.length === 1) { pctx.beginPath(); pctx.arc(s[0].x, s[0].y, s[0].w / 2, 0, Math.PI * 2); pctx.fill(); continue; }
        for (let i = 1; i < s.length; i++) {
          const a = s[i - 1], b = s[i];
          const m0 = i > 1 ? { x: (s[i - 2].x + a.x) / 2, y: (s[i - 2].y + a.y) / 2 } : a;
          const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          pctx.beginPath();
          pctx.lineWidth = (a.w + b.w) / 2;
          pctx.moveTo(m0.x, m0.y);
          pctx.quadraticCurveTo(a.x, a.y, m1.x, m1.y);
          pctx.stroke();
        }
      }
      placeholder.hidden = strokes.length > 0;
      updateOk();
    };
    const at = (e) => { const r = pad.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      const p = at(e);
      cur = [{ ...p, w: isInit ? 3.2 : 2.8 }];
      strokes.push(cur);
      redraw();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!cur) return;
      const p = at(e), last = cur[cur.length - 1];
      const dist = Math.hypot(p.x - last.x, p.y - last.y);
      if (dist < 1.2) return;
      const speed = dist / Math.max(1, p.t - last.t);
      const target = clamp(3.6 - speed * 1.1, 1.3, 3.6) * (isInit ? 1.1 : 1);
      cur.push({ ...p, w: last.w * 0.6 + target * 0.4 });
      redraw();
    });
    const endStroke = () => { cur = null; };
    pad.addEventListener('pointerup', endStroke);
    pad.addEventListener('pointercancel', endStroke);
    const placeholder = h('div', { class: 'sig-placeholder' }, isInit ? 'Draw your initials here' : 'Sign here with your trackpad or mouse');
    const drawPane = h('div', { class: 'sig-pane' },
      h('div', { class: 'sig-pad-wrap', style: { width: `${W}px` } }, pad, h('div', { class: 'sig-line' }), placeholder),
      h('div', { class: 'sig-pad-actions' }, button('Clear', null, () => { strokes = []; redraw(); }, 'btn quiet small'), h('span', { class: 'hint' }, 'Tip: draw slowly for smoother lines.')));
    const nameInput = h('input', { class: 'text full', type: 'text', placeholder: isInit ? 'Your initials' : 'Your full name', autocomplete: 'name', maxlength: isInit ? '6' : '60' });
    const fontList = h('div', { class: 'sig-fonts' });
    const renderFonts = () => {
      const v = nameInput.value.trim() || (isInit ? 'AB' : 'Your Name');
      fontList.replaceChildren(...SIG_FONTS.map(([fam, label], i) => h('button', {
        type: 'button', class: 'sig-font' + (i === fontIdx ? ' on' : ''), title: label,
        style: { fontFamily: fam, color: ink }, onclick: () => { fontIdx = i; renderFonts(); updateOk(); },
      }, v)));
    };
    nameInput.addEventListener('input', () => { renderFonts(); updateOk(); });
    const typePane = h('div', { class: 'sig-pane' }, nameInput, fontList);
    const uploadPreview = h('div', { class: 'sig-upload-preview' }, h('span', { class: 'hint' }, 'A clear photo of your signature on white paper works best.'));
    const uploadPane = h('div', { class: 'sig-pane' },
      button('Choose a picture…', 'image', async () => {
        const input = h('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true });
        input.addEventListener('change', async () => {
          const f = input.files[0];
          input.remove();
          if (!f) return;
          try {
            const el = await blobToImage(f);
            const k = Math.min(1, 1600 / Math.max(el.naturalWidth, el.naturalHeight));
            const c = canvasFor(el.naturalWidth * k, el.naturalHeight * k);
            c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
            liftInk(c);
            uploaded = trimCanvas(c, 6) || c;
            uploadPreview.replaceChildren(h('img', { src: uploaded.toDataURL('image/png'), alt: 'Your signature' }));
            updateOk();
          } catch { toast(`Couldn't read “${f.name}” as an image.`, 'error'); }
        });
        document.body.append(input);
        input.click();
      }),
      uploadPreview);
    const panes = { draw: drawPane, type: typePane, upload: uploadPane };
    const paneBox = h('div', { class: 'sig-pane-box' });
    const tabs = h('div');
    const inks = h('div', { class: 'swatches' });
    const renderTabs = () => {
      tabs.replaceChildren(seg([['draw', 'Draw'], ['type', 'Type'], ['upload', 'Upload']], tab, (v) => { tab = v; renderTabs(); }, 'Signature method'));
      inks.replaceChildren(...SIG_INKS.map((c) => h('button', { type: 'button', class: 'swatch' + (c === ink ? ' on' : ''), style: { background: c }, 'aria-label': c === SIG_INKS[0] ? 'Black ink' : 'Blue ink', title: c === SIG_INKS[0] ? 'Black' : 'Blue', onclick: () => { ink = c; renderTabs(); redraw(); renderFonts(); } })));
      paneBox.replaceChildren(panes[tab]);
      inks.hidden = tab === 'upload';
      updateOk();
      if (tab === 'type') setTimeout(() => nameInput.focus(), 20);
    };
    const rememberBox = check('Remember on this Mac', remember, (v) => { remember = v; }, '(saved only in this browser)');
    let okBtn = null;
    function updateOk() {
      if (!okBtn) okBtn = document.getElementById('sig-ok');
      if (!okBtn) return;
      okBtn.disabled = tab === 'draw' ? !strokes.length : tab === 'type' ? !nameInput.value.trim() : !uploaded;
    }
    const finish = async () => {
      let c;
      if (tab === 'draw') {
        const big = canvasFor(W * 3, H * 3);
        const bctx = big.getContext('2d');
        bctx.drawImage(pad, 0, 0, big.width, big.height);
        c = trimCanvas(big, 12);
        freeCanvas(big);
      } else if (tab === 'type') {
        const text = nameInput.value.trim();
        const px = isInit ? 150 : 120;
        const fam = SIG_FONTS[fontIdx][0];
        const m = canvasFor(10, 10).getContext('2d');
        m.font = `${px}px ${fam}`;
        const tw = Math.ceil(m.measureText(text).width);
        const big = canvasFor(tw + px, px * 2);
        const bctx = big.getContext('2d');
        bctx.font = `${px}px ${fam}`;
        bctx.fillStyle = ink;
        bctx.textBaseline = 'alphabetic';
        bctx.fillText(text, px / 2, px * 1.3);
        c = trimCanvas(big, 10);
        freeCanvas(big);
      } else {
        c = uploaded;
      }
      if (!c) return null;
      const dataUrl = c.toDataURL('image/png');
      const entry = await imageEntryFromCanvas(c, true);
      if (remember && !storeSig(kind, dataUrl)) toast("Couldn't remember it in this browser, but you can still use it now.", 'warn');
      sigCurrent[kind] = entry.id;
      return entry;
    };
    let result = null;
    const modal = openModal({
      title: isInit ? 'Create your initials' : 'Create your signature',
      wide: true,
      className: 'sig-modal',
      body: h('div', { class: 'sig-body' }, h('div', { class: 'sig-top' }, tabs, inks), paneBox, h('div', { class: 'sig-foot' }, rememberBox)),
      actions: [
        { label: 'Cancel', value: null },
        { label: isInit ? 'Use these initials' : 'Use this signature', primary: true, id: 'sig-ok', run: () => { finish().then((e) => { result = e; modal.close(true); }); return false; } },
      ],
      onClose: () => resolve(result),
    });
    renderTabs();
    renderFonts();
  });
}

async function getSignature(kind) {
  const id = sigCurrent[kind];
  if (id && edImages.has(id)) return edImages.get(id);
  const saved = savedSigs()[kind];
  if (saved) {
    try {
      const entry = await entryFromDataUrl(saved);
      sigCurrent[kind] = entry.id;
      return entry;
    } catch { storeSig(kind, null); }
  }
  return createSignature(kind);
}

editorTool({
  id: 'sign', group: 'edit', order: 2, icon: 'sign',
  name: 'Sign PDF', title: 'Sign PDF',
  desc: 'Add your signature, initials, name, the date or checkmarks. Draw it, type it, or use a photo of it.',
  blurb: 'Sign with your trackpad, typed name or a photo, then add dates.',
  dz: 'Choose the PDF you need to sign.',
}, {
  suffix: 'signed',
  defaultMode: 'select',
  modes: [
    ['select', 'Select', 'cursor'], ['signature', 'Signature', 'sign'], ['initials', 'Initials', 'initials'],
    '|', ['name', 'Name', 'user', 'Type your name'], ['date', 'Date', 'calendar', "Add today's date"], ['text', 'Text', 'text'],
    ['tick', 'Check', 'tick', 'Add a checkmark'], ['cross', 'Cross', 'cross', 'Add an X'],
  ],
  getSignature,
  chipFor(kind) {
    const id = sigCurrent[kind];
    const entry = id && edImages.get(id);
    return entry ? h('span', { class: 'tb-sig' }, h('img', { src: entry.url, alt: '' })) : h('span', { class: 'tb-ico', html: ICON[kind === 'initials' ? 'initials' : 'sign'] });
  },
});
/* Picking Signature or Initials asks for one straight away if there isn't one yet. */
{
  const ed = TOOL.sign.ed;
  const baseSetMode = ed.setMode.bind(ed);
  ed.setMode = (m, keepSel) => {
    baseSetMode(m, keepSel);
    if ((m === 'signature' || m === 'initials') && !(sigCurrent[m] && edImages.has(sigCurrent[m]))) {
      getSignature(m).then((entry) => { if (!entry) baseSetMode('select'); else ed.renderToolbar(); });
    }
  };
  const baseProps = ed.propControls.bind(ed);
  ed.propControls = () => {
    const out = baseProps();
    const m = ed.st.mode;
    const o = ed.selObj;
    const kind = o && o.type === 'image' && (o.kind === 'signature' || o.kind === 'initials') ? o.kind : (m === 'signature' || m === 'initials' ? m : null);
    if (kind) {
      out.unshift(button(kind === 'initials' ? 'New initials…' : 'New signature…', 'pen', async () => {
        const entry = await createSignature(kind);
        if (entry) { if (o) ed.updateSel({ img: entry.id, h: o.w * (entry.h / entry.w) }); ed.renderToolbar(); }
      }, 'btn small'));
      if (savedSigs()[kind]) out.splice(1, 0, button('Forget on this Mac', null, () => { storeSig(kind, null); toast(kind === 'initials' ? 'Your initials are no longer saved in this browser.' : 'Your signature is no longer saved in this browser.', 'ok'); ed.renderToolbar(); }, 'btn quiet small'));
    }
    return out;
  };
}
