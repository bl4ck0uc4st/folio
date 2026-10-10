/* ---------- Typesetting: breaking paragraphs into lines (shared by Word, PowerPoint and Excel) ----------
   Units are points. A paragraph is a list of pieces:
     { text, font }                text in one style
     { tab: true, font }           a tab character
     { br: 'line'|'page'|'column', font }
     { box: { w, h, draw } }       a picture sitting on the baseline
     { field: 'PAGE'|'NUMPAGES'|..., font }   text filled in when the page is known
   font: { name, bold, italic, size, color, underline, strike, caps, smallCaps, vert, highlight, spacing, link } */

const fontCache = new Map();
/* The PDF font, width scale and line metrics for a font as Word would use it. */
function fontSpec(font) {
  const key = `${font.name}|${font.bold ? 1 : 0}${font.italic ? 1 : 0}|${font.size}|${font.vert || ''}|${font.spacing || 0}|${font.smallCaps ? 1 : 0}`;
  let f = fontCache.get(key);
  if (f) return f;
  const m = mapFont(font.name || 'Calibri');
  let size = font.size || 11;
  if (font.vert === 'superscript' || font.vert === 'subscript') size *= 0.65;
  f = { family: m.family, bold: !!font.bold, italic: !!font.italic, size, scale: m.scale, spacing: font.spacing || 0, lh: m.lh, desc: m.desc };
  if (font.smallCaps) f.size = size * 0.8;
  fontCache.set(key, f);
  return f;
}
const SPACE_RE = /^[  - 　]+$/;
/* Splits a paragraph into measured pieces: words, spaces, tabs, breaks and boxes. */
function measurePieces(pieces, ctx = {}) {
  const out = [];
  for (const p of pieces) {
    if (p.box) { out.push({ kind: 'box', w: p.box.w, h: p.box.h, p }); continue; }
    if (p.tab) { out.push({ kind: 'tab', w: 0, p, f: fontSpec(p.font || {}) }); continue; }
    if (p.br) { out.push({ kind: 'br', br: p.br, w: 0, p, f: fontSpec(p.font || {}) }); continue; }
    let text = p.field ? fieldText(p.field, ctx) : p.text;
    if (!text) continue;
    if (p.font.caps || p.font.smallCaps) text = text.toUpperCase();
    const f = fontSpec(p.font);
    // Words and spaces; a word may break after a hyphen.
    for (const tok of text.match(/[  - 　]+|[^  - 　]+/g) || []) {
      if (SPACE_RE.test(tok)) { out.push({ kind: 'space', text: tok, w: textWidth(winNormalize(tok), f), f, p }); continue; }
      const parts = splitHyphens(tok);
      parts.forEach((part, i) => out.push({ kind: 'word', text: part, w: textWidth(winNormalize(part), f), f, p, joinNext: i < parts.length - 1 }));
    }
  }
  return out;
}
/* A word may break after a hyphen or slash between letters ("well-known", "and/or"). */
function splitHyphens(tok) {
  const parts = [];
  let cur = '';
  for (let i = 0; i < tok.length; i++) {
    cur += tok[i];
    if ('-\u2010\u2013\u2014/'.includes(tok[i]) && i > 0 && i < tok.length - 1 && /\p{L}/u.test(tok[i - 1]) && /\p{L}/u.test(tok[i + 1])) { parts.push(cur); cur = ''; }
  }
  if (cur) parts.push(cur);
  return parts;
}
function fieldText(name, ctx) {
  if (name === 'PAGE') return String(ctx.page || 1);
  if (name === 'NUMPAGES' || name === 'SECTIONPAGES') return String(ctx.pages || 1);
  return '';
}
/* Ascent and descent a piece adds to its line. */
function pieceMetrics(it) {
  if (it.kind === 'box') return [it.h, 0];
  const f = it.f;
  const vshift = it.p && it.p.font && it.p.font.vert === 'superscript' ? f.size * 0.5 : 0;
  return [f.size * (f.lh - f.desc) + vshift, f.size * f.desc];
}

/* Breaks measured pieces into lines.
   opts: { width, left, right, firstLine (+indent / -hanging), align, tabs: [{ pos, align, leader }], defaultTab, markFont,
           lineRule: 'auto'|'exact'|'atLeast', line (multiple for auto, points otherwise), justifyBreaks, maxLines } */
function breakLines(items, opts) {
  const lines = [];
  const W = opts.width;
  const startOf = (first) => opts.left + (first ? opts.firstLine || 0 : 0);
  const endX = W - (opts.right || 0);
  let line = null;
  let usedH = 0;
  const begin = () => {
    const first = lines.length === 0 || lines.every((l) => l.spacer);
    let lo = startOf(first), hi = endX;
    if (opts.lineBox) {
      for (let guard = 0; guard < 20; guard++) {
        const b = opts.lineBox(lines.length, usedH);
        if (b && b.skip > 0) { const sp = { items: [], trailing: [], spacer: true, height: b.skip, baseline: b.skip, descent: 0, ascent: 0, used: lo, avail: hi, end: 'spacer' }; lines.push(sp); usedH += b.skip; continue; }
        if (b) { lo = Math.max(lo, b.minX ?? lo); hi = Math.min(hi, b.maxX ?? hi); }
        break;
      }
    }
    line = { items: [], first, x: lo, start: lo, endX: hi, tabAt: -1, pending: null };
  };
  const stopsAfter = (x) => {
    const custom = (opts.tabs || []).filter((t) => t.align !== 'clear' && t.align !== 'bar').sort((a, b) => a.pos - b.pos);
    const cands = custom.filter((t) => t.pos > x + 0.01);
    // A hanging indent acts as a tab stop on the first line.
    if (line.first && (opts.firstLine || 0) < 0 && opts.left > x + 0.01) cands.push({ pos: opts.left, align: 'left' });
    const dt = opts.defaultTab || 36;
    const lastCustom = custom.length ? custom[custom.length - 1].pos : 0;
    let d = Math.max(lastCustom, Math.floor(x / dt) * dt);
    while (d <= x + 0.01) d += dt;
    cands.push({ pos: d, align: 'left' });
    cands.sort((a, b) => a.pos - b.pos);
    return cands[0];
  };
  const resolvePending = () => {
    const pd = line.pending;
    if (!pd) return;
    line.pending = null;
    const segW = line.x - pd.start;
    let shift;
    if (pd.align === 'right') shift = pd.stop - pd.start - segW;
    else if (pd.align === 'center') shift = pd.stop - pd.start - segW / 2;
    else { // decimal
      let before = 0;
      for (let i = pd.index + 1; i < line.items.length; i++) {
        const it = line.items[i];
        const k = it.text ? it.text.search(/[.,]/) : -1;
        if (k >= 0) { before += textWidth(winNormalize(it.text.slice(0, k)), it.f); break; }
        before += it.w;
      }
      shift = pd.stop - pd.start - before;
    }
    shift = Math.max(0, shift);
    line.items[pd.index].w = shift;
    for (let i = pd.index + 1; i < line.items.length; i++) line.items[i].x += shift;
    line.x += shift;
  };
  const finish = (end) => {
    resolvePending();
    const endX = line.endX;
    // Spaces at the end of a line hang into the margin and don't count.
    let n = line.items.length;
    while (n > 0 && line.items[n - 1].kind === 'space') n--;
    const used = n ? line.items[n - 1].x + line.items[n - 1].w : line.start;
    const body = line.items.slice(0, n);
    const all = line.items;
    line.items = body;
    line.trailing = all.slice(n);
    line.end = end;
    line.used = used;
    line.avail = endX;
    // Alignment applies to the text after the last tab.
    const lastTab = body.reduce((k, it, i) => (it.kind === 'tab' ? i : k), -1);
    const extra = endX - used;
    const align = opts.align || 'left';
    const justify = (align === 'justify' && (end === 'wrap' || (end === 'br' && opts.justifyBreaks !== false))) || align === 'distribute';
    if (extra > 0.01 && lastTab < 0) {
      if (align === 'center') for (const it of body) it.x += extra / 2;
      else if (align === 'right') for (const it of body) it.x += extra;
    }
    if (justify && extra > 0.01) {
      const spaces = body.filter((it, i) => i > lastTab && it.kind === 'space');
      if (spaces.length) {
        const add = extra / spaces.length;
        let shift = 0;
        for (let i = lastTab + 1; i < body.length; i++) {
          body[i].x += shift;
          if (body[i].kind === 'space') { body[i].w += add; shift += add; }
        }
      }
    }
    // Height of the line.
    let asc = 0, desc = 0;
    for (const it of body.length ? body : all) { const [a, d] = pieceMetrics(it); asc = Math.max(asc, a); desc = Math.max(desc, d); }
    if (!body.length && !all.some((it) => it.kind !== 'br')) {
      const f = fontSpec(opts.markFont || {});
      asc = f.size * (f.lh - f.desc); desc = f.size * f.desc;
    }
    const natural = asc + desc;
    let H, baseline;
    if (opts.lineRule === 'exact') { H = opts.line; baseline = H - desc; }
    else if (opts.lineRule === 'atLeast') { H = Math.max(natural, opts.line); baseline = H - desc; }
    else {
      // "Multiple" spacing: Word adds the extra room below each line (even the last one).
      H = natural * (opts.line || 1);
      baseline = opts.extraAbove ? H - desc : Math.min(asc, H - desc);
    }
    line.height = H;
    line.descent = desc;
    line.ascent = asc;
    line.baseline = baseline;
    delete line.pending;
    lines.push(line);
    usedH += H;
  };
  const add = (it) => {
    it.x = line.x;
    line.items.push(it);
    line.x += it.w;
  };
  begin();
  let i = 0;
  while (i < items.length) {
    const it = items[i];
    if (it.kind === 'br') {
      add({ ...it });
      finish(it.br === 'line' ? 'br' : it.br);
      begin();
      i++;
      continue;
    }
    if (it.kind === 'tab') {
      resolvePending();
      let stop = stopsAfter(line.x);
      if (it.p && it.p.ptab) {
        const a = it.p.ptab;
        stop = { pos: a === 'right' ? line.endX : a === 'center' ? (line.start + line.endX) / 2 : line.start, align: a, leader: it.p.leader };
        if (a === 'left') stop = { pos: Math.max(line.x, line.start), align: 'left' };
      }
      const t = { ...it, leader: stop.leader, w: 0 };
      if (stop.align === 'left' || !stop.align || stop.pos > line.endX + 400) {
        t.w = Math.max(0, stop.pos - line.x);
        add(t);
      } else {
        add(t);
        line.pending = { index: line.items.length - 1, stop: stop.pos, align: stop.align, start: line.x };
      }
      i++;
      continue;
    }
    if (it.kind === 'space') { add({ ...it }); i++; continue; }
    // A word group: pieces with no break opportunity between them (a word split across styles stays together).
    let j = i, gw = 0;
    while (j < items.length) {
      const x = items[j];
      if (x.kind !== 'word' && x.kind !== 'box') break;
      gw += x.w;
      j++;
      if (x.kind === 'box' || x.joinNext) break;
      if (j < items.length && items[j].kind === 'box') break;
    }
    if (j === i) j = i + 1;
    const group = items.slice(i, j);
    const limit = line.pending ? Math.max(line.endX, line.pending.stop) : line.endX;
    const hasContent = line.items.some((x) => x.kind === 'word' || x.kind === 'box');
    const fitsAt = line.x + gw <= limit + 0.01;
    if (!fitsAt && hasContent) {
      finish('wrap');
      begin();
      continue;
    }
    if (!fitsAt && !hasContent && gw > line.endX - line.start + 0.01 && group.length === 1 && group[0].kind === 'word' && group[0].text.length > 1) {
      // A single word wider than the line: break it between letters.
      const w0 = group[0];
      let k = 1;
      while (k < w0.text.length && line.x + textWidth(winNormalize(w0.text.slice(0, k + 1)), w0.f) <= line.endX) k++;
      const head = { ...w0, text: w0.text.slice(0, k), w: textWidth(winNormalize(w0.text.slice(0, k)), w0.f), joinNext: false };
      const tail = { ...w0, text: w0.text.slice(k), w: textWidth(winNormalize(w0.text.slice(k)), w0.f) };
      add(head);
      finish('wrap');
      begin();
      items.splice(i, 1, tail);
      continue;
    }
    for (const g of group) add({ ...g });
    i = j;
  }
  // A line break at the very end still leaves the paragraph mark on a new line, as in Word.
  // After a page or column break the mark stays with the break unless the document says otherwise.
  const lastEnd = lines.length ? lines[lines.length - 1].end : null;
  if (line.items.length || !lines.length || lines.every((l) => l.spacer) || lastEnd === 'br' || (opts.splitBreakMark && (lastEnd === 'page' || lastEnd === 'column'))) finish('para');
  return lines;
}

/* Draws laid-out lines. x, y: top-left of the paragraph's box (the line positions are relative to it). */
function drawLines(pc, lines, x, y, ctx = {}) {
  let top = y;
  for (const line of lines) {
    const base = top + line.baseline;
    for (const it of line.items) {
      if (it.kind === 'box') { if (it.p.box.draw) it.p.box.draw(pc, x + it.x, base - it.h); continue; }
      const font = it.p.font || {};
      const f = it.f;
      if (it.kind === 'tab' && it.leader && it.leader !== 'none' && it.w > f.size) {
        const ch = { dot: '.', hyphen: '-', underscore: '_', heavy: '_', middleDot: '·' }[it.leader] || '.';
        const cw = textWidth(ch, f);
        if (cw > 0) {
          const n = Math.floor((it.w - f.size * 0.25) / cw);
          const lead = ch.repeat(Math.max(0, n));
          pc.text(lead, x + it.x + it.w - n * cw - f.size * 0.1, base, { ...f, color: font.color });
        }
        continue;
      }
      if (it.kind !== 'word' && it.kind !== 'space') continue;
      const vshift = font.vert === 'superscript' ? -(font.size || 11) * 0.33 : font.vert === 'subscript' ? (font.size || 11) * 0.14 : 0;
      const by = base + vshift + (font.position ? -font.position : 0);
      if (font.highlight) pc.fillRect(x + it.x, by - f.size * (f.lh - f.desc), it.w, f.size * f.lh, font.highlight);
      let text = it.kind === 'word' ? it.text : '';
      if (it.p.field) text = it.text;
      if (text) {
        if (font.caps || font.smallCaps) text = text.toUpperCase();
        const dot = it.p.glyph && it.p.glyph.dot;
        if (dot) {
          // The character stays (invisible) so copied text still has its bullet.
          pc.text(text, x + it.x, by, { ...f, render: 3 });
          pc.save();
          pc.fillColor(font.color || [0, 0, 0]);
          pc.ellipsePath(x + it.x + dot.cx * f.size, by - dot.cy * f.size, dot.r * f.size, dot.r * f.size);
          pc.fill();
          pc.restore();
        } else pc.text(text, x + it.x, by, { ...f, color: font.color || [0, 0, 0], opacity: font.opacity });
      }
      if (font.underline && font.underline !== 'none') {
        const uy = by + Math.max(1, f.size * 0.11);
        const th = Math.max(0.5, f.size * 0.055);
        pc.strokeLine(x + it.x, uy, x + it.x + it.w, uy, th, font.underlineColor || font.color || [0, 0, 0], font.underline === 'dotted' ? [th, th * 1.5] : font.underline === 'dash' ? [th * 4, th * 2] : null);
        if (font.underline === 'double') pc.strokeLine(x + it.x, uy + th * 2, x + it.x + it.w, uy + th * 2, th, font.color || [0, 0, 0]);
      }
      if (font.strike) {
        const sy = by - f.size * 0.27;
        pc.strokeLine(x + it.x, sy, x + it.x + it.w, sy, Math.max(0.5, f.size * 0.05), font.color || [0, 0, 0]);
        if (font.strike === 'double') pc.strokeLine(x + it.x, sy - f.size * 0.08, x + it.x + it.w, sy - f.size * 0.08, Math.max(0.5, f.size * 0.05), font.color || [0, 0, 0]);
      }
      if (font.link && it.kind === 'word' && ctx.links !== false) pc.link(x + it.x, by - f.size * 0.85, it.w, f.size * 1.1, font.link);
    }
    top += line.height;
  }
  return top - y;
}
const linesHeight = (lines) => lines.reduce((s, l) => s + l.height, 0);
