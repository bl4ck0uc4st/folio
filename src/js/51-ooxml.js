/* ---------- Writing Word, PowerPoint and Excel files (Office Open XML) ---------- */
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  s: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
};
const REL = {
  doc: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  app: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
  styles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
  settings: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  master: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  layout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  presProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps',
  viewProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps',
  tableStyles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles',
  sheet: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet',
  hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
};
// Characters XML can't hold are dropped; the rest are escaped.
function dropLoneSurrogates(s) {
  if (!/[\uD800-\uDFFF]/.test(s)) return s;
  let out = '';
  for (const ch of s) { const c = ch.codePointAt(0); if (c < 0xD800 || c > 0xDFFF) out += ch; }
  return out;
}
const xmlEsc = (s) => dropLoneSurrogates(String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const twip = (pt) => Math.round(pt * 20);
const emu = (pt) => Math.round(pt * 12700);
const hex6 = (c) => rgbToHex(c || [0, 0, 0]);
const isBlack = (c) => !c || (c[0] < 0.08 && c[1] < 0.08 && c[2] < 0.08);
function relsXml(rels) {
  return XML_HEAD + `<Relationships xmlns="${NS.rel}">` + rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${xmlEsc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('') + '</Relationships>';
}
function contentTypesXml(defaults, overrides) {
  return XML_HEAD + `<Types xmlns="${NS.ct}">` +
    Object.entries({ rels: 'application/vnd.openxmlformats-package.relationships+xml', xml: 'application/xml', ...defaults }).map(([e, t]) => `<Default Extension="${e}" ContentType="${t}"/>`).join('') +
    overrides.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('') + '</Types>';
}
function docPropsXml(title, app) {
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return {
    'docProps/core.xml': XML_HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${xmlEsc(title)}</dc:title><dc:creator>PDF Toolkit</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    'docProps/app.xml': XML_HEAD + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${xmlEsc(app)}</Application></Properties>`,
  };
}
const CT_CORE = ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'];
const CT_APP = ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml'];
const ROOT_RELS = (main) => relsXml([{ id: 'rId1', type: REL.doc, target: main }, { id: 'rId2', type: REL.core, target: 'docProps/core.xml' }, { id: 'rId3', type: REL.app, target: 'docProps/app.xml' }]);
function zipPackage(files) {
  const enc = new TextEncoder();
  const input = {};
  for (const [path, data] of Object.entries(files)) {
    // Pictures are already compressed; XML squeezes down well.
    input[path] = typeof data === 'string' ? [enc.encode(data), { level: 6 }] : [data, { level: 0 }];
  }
  return fflate.zipSync(input);
}

/* ---------- Word ---------- */
class DocxWriter {
  constructor() {
    this.body = [];
    this.media = [];
    this.rels = [{ id: 'rId1', type: REL.styles, target: 'styles.xml' }, { id: 'rId2', type: REL.settings, target: 'settings.xml' }];
    this.drawingId = 1;
    this.font = 'Calibri';
    this.size = 11;
  }
  image(bytes, ext) {
    const n = this.media.length + 1;
    const name = `image${n}.${ext}`;
    this.media.push({ name, bytes });
    const id = `rIdImg${n}`;
    this.rels.push({ id, type: REL.image, target: `media/${name}` });
    return id;
  }
  static run(r, { tab = false, text = r.text } = {}) {
    const rp = [];
    const f = xmlEsc(r.family || 'Arial');
    rp.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`);
    if (r.bold) rp.push('<w:b/><w:bCs/>');
    if (r.italic) rp.push('<w:i/><w:iCs/>');
    if (!isBlack(r.color)) rp.push(`<w:color w:val="${hex6(r.color)}"/>`);
    if (r.rise) rp.push(`<w:position w:val="${Math.round(r.rise * 2)}"/>`);
    const sz = Math.max(2, Math.round((r.size || 11) * 2));
    rp.push(`<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`);
    if (r.vert) rp.push(`<w:vertAlign w:val="${r.vert}"/>`);
    return `<w:r><w:rPr>${rp.join('')}</w:rPr>${tab ? '<w:tab/>' : ''}${text ? `<w:t xml:space="preserve">${xmlEsc(text)}</w:t>` : ''}</w:r>`;
  }
  drawing(rid, wPt, hPt, { anchor = null, behind = false } = {}) {
    const id = this.drawingId++;
    const cx = emu(wPt), cy = emu(hPt);
    const graphic = `<a:graphic xmlns:a="${NS.a}"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="${NS.pic}"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    if (!anchor) {
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Picture ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS.a}" noChangeAspect="1"/></wp:cNvGraphicFramePr>${graphic}</wp:inline></w:drawing></w:r>`;
    }
    return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${behind ? 0 : 251658240 + id}" behindDoc="${behind ? 1 : 0}" locked="${behind ? 1 : 0}" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(anchor.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(anchor.y)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${behind ? 'Page background' : 'Picture'} ${id}"/><wp:cNvGraphicFramePr/>${graphic}</wp:anchor></w:drawing></w:r>`;
  }
  static sect({ w, h, margins }) {
    const [t, r, b, l] = margins;
    return `<w:sectPr><w:pgSz w:w="${twip(w)}" w:h="${twip(h)}"${w > h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${twip(t)}" w:right="${twip(r)}" w:bottom="${twip(b)}" w:left="${twip(l)}" w:header="0" w:footer="0" w:gutter="0"/><w:cols w:space="720"/></w:sectPr>`;
  }
  build(lastSect, title) {
    const doc = XML_HEAD + `<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}"><w:body>${this.body.join('')}${lastSect}</w:body></w:document>`;
    const f = xmlEsc(this.font);
    const sz = Math.round(this.size * 2);
    const heading = (id, name, size, level) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="${level}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
    const styles = XML_HEAD + `<w:styles xmlns:w="${NS.w}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
      heading('Heading1', 'heading 1', 32, 0) + heading('Heading2', 'heading 2', 26, 1) + heading('Heading3', 'heading 3', 24, 2) + '</w:styles>';
    const settings = XML_HEAD + `<w:settings xmlns:w="${NS.w}"><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
    const files = {
      '[Content_Types].xml': contentTypesXml({ jpeg: 'image/jpeg', png: 'image/png' }, [
        ['/word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
        ['/word/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml'],
        ['/word/settings.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml'],
        CT_CORE, CT_APP]),
      '_rels/.rels': ROOT_RELS('word/document.xml'),
      'word/document.xml': doc,
      'word/styles.xml': styles,
      'word/settings.xml': settings,
      'word/_rels/document.xml.rels': relsXml(this.rels),
      ...docPropsXml(title, 'PDF Toolkit'),
    };
    for (const m of this.media) files[`word/media/${m.name}`] = m.bytes;
    return zipPackage(files);
  }
}

/* The font and size used most in a set of pages, for the document's defaults. */
function commonStyle(pages) {
  const fam = new Map(), sz = new Map();
  for (const pg of pages) for (const L of pg.lines) for (const sg of L.segs) for (const r of sg.runs) {
    fam.set(r.family, (fam.get(r.family) || 0) + r.text.length);
    sz.set(r.size, (sz.get(r.size) || 0) + r.text.length);
  }
  const top = (m, d) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? d;
  return { family: top(fam, 'Calibri'), size: top(sz, 11) };
}

/* Lines whose baselines nearly touch are folded into one line, with the second line's words raised or lowered. */
function foldCloseLines(lines) {
  const out = [];
  for (const L of lines) {
    const prev = out[out.length - 1];
    if (prev && L.y - prev.y < Math.max(L.size, prev.size) * 0.72) {
      const overlap = L.segs.some((a) => prev.segs.some((b) => a.x0 < b.x1 + 1 && b.x0 < a.x1 + 1));
      if (!overlap) {
        const dy = L.y - prev.y;
        for (const sg of L.segs) for (const r of sg.runs) r.rise = Math.round((r.rise - dy) * 2) / 2;
        prev.segs = [...prev.segs, ...L.segs].sort((a, b) => a.x0 - b.x0);
        prev.x0 = prev.segs[0].x0;
        prev.x1 = Math.max(...prev.segs.map((s) => s.x1));
        prev.bottom = Math.max(prev.bottom, L.bottom);
        continue;
      }
    }
    out.push(L);
  }
  return out;
}

/* Font measurements Word uses when placing lines (descent and single line height, as fractions of the size). */
const lineFamily = (ln) => (ln.segs[0] && ln.segs[0].runs[0] ? ln.segs[0].runs[0].family : 'Arial');
const descentOf = (ln) => ln.size * mapFont(lineFamily(ln)).desc;
const naturalOf = (ln) => ln.size * mapFont(lineFamily(ln)).lh;

/* Right edges shared by several lines on a page: where justified text ends. */
function justifyEdges(lines) {
  const counts = new Map();
  for (const ln of lines) if (ln.segs.length === 1) { const k = Math.round(ln.x1); counts.set(k, (counts.get(k) || 0) + 1); }
  const edges = [];
  for (const [k, n] of counts) {
    const near = n + (counts.get(k - 1) || 0) + (counts.get(k + 1) || 0);
    if (near >= 3) edges.push(k);
  }
  return edges;
}
/* Groups lines into paragraphs where the PDF had justified text, so Word stretches them the same way. */
function keepLayoutGroups(lines) {
  const edges = justifyEdges(lines);
  const edgeOf = (ln) => (ln.segs.length === 1 ? edges.find((e) => Math.abs(ln.x1 - e) <= 1.5) : undefined);
  const plain = (ln) => ln.segs.length === 1 && ln.segs.every((sg) => sg.runs.every((r) => !r.rise));
  const groups = [];
  let i = 0;
  while (i < lines.length) {
    const a = lines[i];
    const edge = edgeOf(a);
    if (edge === undefined || !plain(a) || i + 1 >= lines.length) { groups.push({ lines: [a] }); i++; continue; }
    const ref = lines[i + 1];
    const gap = ref.y - a.y;
    const g = { lines: [a], edge, gap, refX: ref.x0 };
    let j = i + 1;
    while (j < lines.length) {
      const prev = lines[j - 1], cur = lines[j];
      if (!plain(cur) || Math.abs(cur.x0 - g.refX) > 1.5 || Math.abs(cur.y - prev.y - gap) > 0.6 || Math.abs(cur.size - a.size) > 0.6) break;
      g.lines.push(cur);
      j++;
      if (edgeOf(cur) === undefined) break; // the paragraph's short last line
    }
    if (g.lines.length < 2 || Math.abs(a.x0 - g.refX) > a.size * 4) { groups.push({ lines: [a] }); i++; continue; }
    groups.push(g);
    i = j;
  }
  return groups;
}

/* Word, keeping the look: every line stays where it was; pictures and shapes sit behind the text. */
async function docxKeepLayout(pages, title, progress) {
  const dw = new DocxWriter();
  const cs = commonStyle(pages);
  dw.font = cs.family; dw.size = cs.size;
  // One set of margins for the whole document, small enough for every page.
  let L = 72, T = 72, B = 36;
  for (const pg of pages) {
    if (!pg.lines.length) continue;
    L = Math.min(L, ...pg.lines.map((x) => x.x0));
    T = Math.min(T, pg.lines[0].y - pg.lines[0].size * 1.05);
    B = Math.min(B, pg.h - Math.max(...pg.lines.map((x) => x.bottom)) - 2);
  }
  L = clamp(Math.floor(L), 0, 72); T = clamp(Math.floor(T), 0, 72); B = clamp(Math.floor(B), 0, 36);
  const R = 18;
  let k = 0;
  const sections = [];
  for (let pi = 0; pi < pages.length; pi++) {
    const pg = pages[pi];
    const geom = { w: pg.w, h: pg.h, margins: [T, R, B, L] };
    const prev = sections[sections.length - 1];
    const newSection = prev && (Math.abs(prev.w - pg.w) > 0.5 || Math.abs(prev.h - pg.h) > 0.5);
    if (!prev || newSection) sections.push({ ...geom, firstPara: dw.body.length });
    let bgRun = '';
    if (pg.bgBytes) bgRun = dw.drawing(dw.image(pg.bgBytes, 'jpeg'), pg.w, pg.h, { anchor: { x: 0, y: 0 }, behind: true });
    const lines = foldCloseLines(pg.lines);
    const breakBefore = pi > 0 && !newSection;
    if (!lines.length) {
      dw.body.push(`<w:p><w:pPr>${breakBefore ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${bgRun}</w:p>`);
    }
    // Word and LibreOffice place text in a tall exact-height line differently, so lines keep a natural height
    // and any extra room becomes "space before", which every app handles the same way.
    let cursor = T;
    let firstPara = true;
    const place = (ln, fixedH) => {
      const d = descentOf(ln);
      const room = ln.y + d - cursor;
      let H = fixedH || naturalOf(ln);
      let before = room - H;
      if (before < 0) { if (fixedH) return null; H = Math.max(room, ln.size * 0.7); before = 0; }
      cursor += before + H;
      return { H, before };
    };
    const pPr = (inner) => `<w:pPr>${firstPara && breakBefore ? '<w:pageBreakBefore/>' : ''}<w:widowControl w:val="0"/>${inner}</w:pPr>`;
    const push = (ppr, runs) => {
      dw.body.push(`<w:p>${ppr}${firstPara ? bgRun : ''}${runs}</w:p>`);
      firstPara = false;
    };
    const spacing = (sp) => `<w:spacing w:before="${twip(sp.before)}" w:after="0" w:line="${Math.max(20, twip(sp.H))}" w:lineRule="exact"/>`;
    const colRight = pg.w - R;
    for (const g of keepLayoutGroups(lines)) {
      if (g.lines.length > 1) {
        // A justified paragraph: one exact line height, lines broken where the PDF broke them.
        const save = cursor;
        const sp = place(g.lines[0], g.gap);
        if (sp) {
          const first = g.lines[0], last = g.lines[g.lines.length - 1];
          const fl = first.x0 - g.refX;
          const runs = g.lines.map((ln, li) => ln.segs[0].runs.map((r) => DocxWriter.run(r)).join('') + (li < g.lines.length - 1 ? '<w:r><w:br/></w:r>' : '')).join('');
          const ind = `<w:ind w:left="${twip(Math.max(0, g.refX - L))}" w:right="${twip(Math.max(0, colRight - g.edge))}"${fl > 0.5 ? ` w:firstLine="${twip(fl)}"` : fl < -0.5 ? ` w:hanging="${twip(-fl)}"` : ''}/>`;
          push(pPr(`${spacing(sp)}${ind}<w:jc w:val="both"/>`), runs);
          cursor = last.y + descentOf(last);
          continue;
        }
        cursor = save;
      }
      for (const ln of g.lines) {
        const sp = place(ln);
        const tabs = [];
        const runs = [];
        ln.segs.forEach((sg, si) => {
          if (si > 0) {
            const lastSeg = si === ln.segs.length - 1;
            const rightAligned = lastSeg && sg.x1 > pg.w - 72 && sg.x1 - sg.x0 < pg.w * 0.45;
            tabs.push(rightAligned ? `<w:tab w:val="right" w:pos="${twip(sg.x1 - L)}"/>` : `<w:tab w:val="left" w:pos="${twip(sg.x0 - L)}"/>`);
          }
          sg.runs.forEach((r, ri) => runs.push(DocxWriter.run(r, { tab: si > 0 && ri === 0 })));
        });
        // Lines centered on the page, or ending at the right margin, stay centered or right-aligned
        // even if the font comes out slightly wider or narrower.
        let jc = 'left', ind = `<w:ind w:left="${twip(Math.max(0, ln.x0 - L))}" w:right="-${twip(R)}"/>`;
        const c = (ln.x0 + ln.x1) / 2;
        if (ln.segs.length === 1 && Math.abs(c - pg.w / 2) < 4 && ln.x0 > L + 18) {
          const shift = 2 * c - L - colRight; // left indent minus right indent that puts the column's middle at c
          jc = 'center';
          ind = `<w:ind w:left="${twip(Math.max(0, shift))}" w:right="${twip(Math.max(0, -shift))}"/>`;
        } else if (ln.segs.length === 1 && ln.x0 > pg.w * 0.55 && ln.x1 > colRight - 54) {
          jc = 'right';
          ind = `<w:ind w:left="0" w:right="${twip(colRight - ln.x1)}"/>`;
        }
        push(pPr(`${tabs.length ? `<w:tabs>${tabs.join('')}</w:tabs>` : ''}${spacing(sp)}${ind}<w:jc w:val="${jc}"/>`), runs.join(''));
      }
    }
    if (newSection) {
      // End the previous section in its last paragraph.
      const sec = sections[sections.length - 2];
      const lastIdx = sections[sections.length - 1].firstPara - 1;
      dw.body[lastIdx] = dw.body[lastIdx].replace('</w:pPr>', `${DocxWriter.sect(sec)}</w:pPr>`);
    }
    if (progress) await progress.update(++k, pages.length, `Writing page ${k} of ${pages.length}`);
  }
  return dw.build(DocxWriter.sect(sections[sections.length - 1]), title);
}

/* Word, as flowing text that's easy to edit: paragraphs re-flow, pictures sit between them. */
async function docxFlowing(pages, title, progress) {
  const dw = new DocxWriter();
  const cs = commonStyle(pages);
  dw.font = cs.family; dw.size = cs.size;
  let L = 72, T = 72;
  for (const pg of pages) {
    for (const x of pg.lines) L = Math.min(L, x.x0);
    if (pg.lines.length) T = Math.min(T, pg.lines[0].y - pg.lines[0].size * 1.05);
  }
  L = clamp(Math.floor(L), 18, 72);
  T = clamp(Math.floor(T), 18, 72);
  const first = pages[0] || { w: 612, h: 792 };
  let k = 0;
  for (let pi = 0; pi < pages.length; pi++) {
    const pg = pages[pi];
    const ordered = readingOrder(pg.lines, pg.w);
    const paras = groupParagraphs(ordered, pg.w);
    const blocks = paras.map((p) => ({ kind: 'p', y: p.top, p }));
    for (const im of pg.pictures || []) blocks.push({ kind: 'img', y: im.y, im });
    // Pictures go where they were on the page, between the paragraphs around them.
    blocks.sort((a, b) => (a.kind === 'img' || b.kind === 'img' ? a.y - b.y : 0));
    let prevBottom = T; // where the previous block's last line box ended
    let firstOnPage = true;
    for (const b of blocks) {
      const brk = firstOnPage && pi > 0 ? '<w:pageBreakBefore/>' : '';
      firstOnPage = false;
      if (b.kind === 'img') {
        const { im } = b;
        const rid = dw.image(im.bytes, 'jpeg');
        const center = Math.abs(im.x + im.w / 2 - pg.w / 2) < pg.w * 0.06;
        const before = clamp(im.y - prevBottom, 0, 144);
        dw.body.push(`<w:p><w:pPr>${brk}<w:spacing w:before="${twip(before)}" w:after="0"/><w:ind w:left="${center ? 0 : twip(Math.max(0, im.x - L))}"/><w:jc w:val="${center ? 'center' : 'left'}"/></w:pPr>${dw.drawing(rid, im.w, im.h)}</w:p>`);
        prevBottom = im.y + im.h;
        continue;
      }
      const { p } = b;
      const firstLine = p.lines[0], lastLine = p.lines[p.lines.length - 1];
      // Space before = gap between the previous line box and this paragraph's first line box.
      const natural = naturalOf(firstLine);
      const lineH = p.lines.length > 1 ? Math.max(p.lineGap, natural) : natural;
      const firstTop = firstLine.y + descentOf(firstLine) - lineH;
      const before = clamp(firstTop - prevBottom, 0, 200);
      prevBottom = lastLine.y + descentOf(lastLine);
      const runs = [];
      const tabs = [];
      p.lines.forEach((ln, li) => {
        ln.segs.forEach((sg, si) => {
          if (si > 0) {
            const rightAligned = si === ln.segs.length - 1 && sg.x1 > pg.w - 72 && sg.x1 - sg.x0 < pg.w * 0.45;
            tabs.push(rightAligned ? `<w:tab w:val="right" w:pos="${twip(Math.min(sg.x1, pg.w - Math.max(36, L)) - L)}"/>` : `<w:tab w:val="left" w:pos="${twip(sg.x0 - L)}"/>`);
          }
          sg.runs.forEach((r, ri) => {
            let text = r.text;
            const lastRun = ri === sg.runs.length - 1 && si === ln.segs.length - 1;
            if (lastRun && li < p.lines.length - 1) {
              const next = p.lines[li + 1].text;
              if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(next)) text = text.slice(0, -1);
              else text += ' ';
            }
            const vert = r.rise > r.size * 0.25 && r.size < p.size * 0.85 ? 'superscript' : r.rise < -r.size * 0.12 && r.size < p.size * 0.85 ? 'subscript' : null;
            runs.push(DocxWriter.run({ ...r, rise: 0, vert }, { tab: si > 0 && ri === 0, text }));
          });
        });
      });
      let ind;
      if (p.bullet) ind = `<w:ind w:left="${twip(Math.max(0, p.textX - L))}" w:hanging="${twip(Math.max(0, p.textX - firstLine.x0))}"/>`;
      else {
        const restX = p.lines.length > 1 ? Math.min(...p.lines.slice(1).map((x) => x.x0)) : firstLine.x0;
        const leftPt = p.align === 'center' || p.align === 'right' ? 0 : Math.max(0, restX - L);
        const fl = p.align === 'center' || p.align === 'right' ? 0 : firstLine.x0 - L - leftPt;
        ind = `<w:ind w:left="${twip(leftPt)}"${fl > 1 ? ` w:firstLine="${twip(fl)}"` : fl < -1 ? ` w:hanging="${twip(-fl)}"` : ''}/>`;
      }
      const jc = { left: 'left', center: 'center', right: 'right', justify: 'both' }[p.align] || 'left';
      const lineRule = p.lines.length > 1 ? `w:line="${twip(p.lineGap)}" w:lineRule="atLeast"` : 'w:line="240" w:lineRule="auto"';
      const style = p.heading ? `<w:pStyle w:val="${p.size >= cs.size * 1.6 ? 'Heading1' : 'Heading2'}"/>` : '';
      dw.body.push(`<w:p><w:pPr>${style}${brk}${p.heading ? '<w:keepNext/>' : ''}${tabs.length ? `<w:tabs>${tabs.join('')}</w:tabs>` : ''}<w:spacing w:before="${twip(before)}" w:after="0" ${lineRule}/>${ind}<w:jc w:val="${jc}"/></w:pPr>${runs.join('')}</w:p>`);
    }
    if (!blocks.length) dw.body.push(`<w:p><w:pPr>${pi > 0 ? '<w:pageBreakBefore/>' : ''}</w:pPr></w:p>`);
    if (progress) await progress.update(++k, pages.length, `Writing page ${k} of ${pages.length}`);
  }
  return dw.build(DocxWriter.sect({ w: first.w, h: first.h, margins: [T, Math.max(36, L), 36, L] }), title);
}

/* ---------- PowerPoint ---------- */
const PPTX_THEME = XML_HEAD + `<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements>` +
  '<a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>' +
  '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
  '<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="80000"/></a:schemeClr></a:solidFill></a:fillStyleLst>' +
  '<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln></a:lnStyleLst>' +
  '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
  '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="90000"/></a:schemeClr></a:solidFill></a:bgFillStyleLst></a:fmtScheme>' +
  '</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
const EMPTY_TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const PNS = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const lvlStyle = (sz) => `<a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="${sz}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr>`;

/* slides: [{ w, h, bg: bytes|null, boxes: [{ x, y, w, h, runs: [run], align }] }] in points. */
function buildPptx(slides, title) {
  const W = slides.length ? slides[0].w : 720, H = slides.length ? slides[0].h : 540;
  const cx = clamp(emu(W), 914400, 51206400), cy = clamp(emu(H), 914400, 51206400);
  const files = {};
  const overrides = [
    ['/ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'],
    ['/ppt/slideMasters/slideMaster1.xml', 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml'],
    ['/ppt/slideLayouts/slideLayout1.xml', 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml'],
    ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'],
    ['/ppt/presProps.xml', 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml'],
    ['/ppt/viewProps.xml', 'application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml'],
    ['/ppt/tableStyles.xml', 'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml'],
    CT_CORE, CT_APP,
  ];
  const presRels = [{ id: 'rId1', type: REL.master, target: 'slideMasters/slideMaster1.xml' }];
  const sldIds = [];
  slides.forEach((s, i) => {
    const n = i + 1;
    overrides.push([`/ppt/slides/slide${n}.xml`, 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml']);
    presRels.push({ id: `rId${n + 10}`, type: REL.slide, target: `slides/slide${n}.xml` });
    sldIds.push(`<p:sldId id="${255 + n}" r:id="rId${n + 10}"/>`);
    // Pages that aren't the same shape as the first are scaled to fit and centered.
    const k = Math.min(W / s.w, H / s.h);
    const ox = (W - s.w * k) / 2, oy = (H - s.h * k) / 2;
    const rels = [{ id: 'rId1', type: REL.layout, target: '../slideLayouts/slideLayout1.xml' }];
    let shapes = '';
    let id = 2;
    if (s.bg) {
      files[`ppt/media/slide${n}.jpeg`] = s.bg;
      rels.push({ id: 'rId2', type: REL.image, target: `../media/slide${n}.jpeg` });
      shapes += `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Page ${n}" descr="Page background"/><p:cNvPicPr><a:picLocks noGrp="1" noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${emu(ox)}" y="${emu(oy)}"/><a:ext cx="${emu(s.w * k)}" cy="${emu(s.h * k)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      id++;
    }
    for (const b of s.boxes) {
      const paras = b.lines.map((runs) => `<a:p><a:pPr algn="${b.align || 'l'}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc></a:pPr>${runs.map((r) => {
        const sz = Math.max(100, Math.round(r.size * k * 100));
        const f = xmlEsc(r.family || 'Arial');
        const base = r.rise ? ` baseline="${Math.round(clamp(r.rise / r.size, -0.9, 0.9) * 100000)}"` : '';
        return `<a:r><a:rPr lang="en-US" sz="${sz}" b="${r.bold ? 1 : 0}" i="${r.italic ? 1 : 0}"${base} dirty="0"><a:solidFill><a:srgbClr val="${hex6(r.color)}"/></a:solidFill><a:latin typeface="${f}"/><a:cs typeface="${f}"/></a:rPr><a:t>${xmlEsc(r.text)}</a:t></a:r>`;
      }).join('')}</a:p>`).join('');
      shapes += `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(ox + b.x * k)}" y="${emu(oy + b.y * k)}"/><a:ext cx="${emu(b.w * k)}" cy="${emu(b.h * k)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
      id++;
    }
    files[`ppt/slides/slide${n}.xml`] = XML_HEAD + `<p:sld ${PNS}><p:cSld><p:spTree>${EMPTY_TREE}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = relsXml(rels);
  });
  presRels.push({ id: 'rId2', type: REL.theme, target: 'theme/theme1.xml' }, { id: 'rId3', type: REL.presProps, target: 'presProps.xml' }, { id: 'rId4', type: REL.viewProps, target: 'viewProps.xml' }, { id: 'rId5', type: REL.tableStyles, target: 'tableStyles.xml' });
  Object.assign(files, {
    '[Content_Types].xml': contentTypesXml({ jpeg: 'image/jpeg', png: 'image/png' }, overrides),
    '_rels/.rels': ROOT_RELS('ppt/presentation.xml'),
    'ppt/presentation.xml': XML_HEAD + `<p:presentation ${PNS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${sldIds.join('')}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${lvlStyle(1800)}</p:defaultTextStyle></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relsXml(presRels),
    'ppt/slideMasters/slideMaster1.xml': XML_HEAD + `<p:sldMaster ${PNS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${EMPTY_TREE}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${lvlStyle(4400)}</p:titleStyle><p:bodyStyle>${lvlStyle(2800)}</p:bodyStyle><p:otherStyle>${lvlStyle(1800)}</p:otherStyle></p:txStyles></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': relsXml([{ id: 'rId1', type: REL.layout, target: '../slideLayouts/slideLayout1.xml' }, { id: 'rId2', type: REL.theme, target: '../theme/theme1.xml' }]),
    'ppt/slideLayouts/slideLayout1.xml': XML_HEAD + `<p:sldLayout ${PNS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${EMPTY_TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': relsXml([{ id: 'rId1', type: REL.master, target: '../slideMasters/slideMaster1.xml' }]),
    'ppt/theme/theme1.xml': PPTX_THEME,
    'ppt/presProps.xml': XML_HEAD + `<p:presentationPr ${PNS}/>`,
    'ppt/viewProps.xml': XML_HEAD + `<p:viewPr ${PNS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`,
    'ppt/tableStyles.xml': XML_HEAD + `<a:tblStyleLst xmlns:a="${NS.a}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`,
    ...docPropsXml(title, 'PDF Toolkit'),
  });
  return zipPackage(files);
}

/* Text boxes for one slide: each run of text on a line becomes a box at its exact spot. */
function slideBoxes(lines) {
  const boxes = [];
  for (const L of lines) {
    for (const sg of L.segs) {
      const size = Math.max(...sg.runs.map((r) => r.size));
      boxes.push({ x: sg.x0, y: L.y - size * 0.93, w: Math.max(4, (sg.x1 - sg.x0) * 1.04 + 2), h: size * 1.25, lines: [sg.runs] });
    }
  }
  return boxes;
}

/* ---------- Excel ---------- */
function colName(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
/* Turns cell text into a number when it clearly is one ("$1,234.56", "(12.50)", "15%"). */
function cellValue(text) {
  const t = text.trim();
  const m = t.match(/^(\(?)([-+−]?)\s*([$€£¥₹]?)\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%?)(\)?)(\s*(CR|DR|Cr|Dr))?$/);
  if (m && (!m[1] || m[7])) {
    let v = parseFloat((m[4] + (m[5] || '')).replace(/,/g, ''));
    if (m[2] === '-' || m[2] === '−' || m[1] || /DR/i.test(m[9] || '')) v = -v;
    const dec = m[5] ? m[5].length - 1 : 0;
    if (m[6]) return { v: v / 100, fmt: dec ? '0.00%' : '0%' };
    if (m[3]) return { v, fmt: `"${m[3]}"#,##0.00` };
    if (m[4].includes(',')) return { v, fmt: dec ? '#,##0.00' : '#,##0' };
    if (dec === 2) return { v, fmt: '0.00' };
    if (/^0\d/.test(m[4])) return null; // account numbers and codes keep their leading zeros
    if (m[4].length > 15) return null;
    return { v, fmt: null };
  }
  const d = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (d) {
    const ms = Date.UTC(+d[1], +d[2] - 1, +d[3]);
    if (!Number.isNaN(ms)) return { v: ms / 86400000 + 25569, fmt: 'yyyy-mm-dd' };
  }
  return null;
}
/* Finds the columns in a set of lines: the x positions that no word crosses in the lines that look like table rows. */
function columnEdges(lines) {
  let rows = lines.filter((L) => L.segs.length >= 3);
  if (rows.length < 3) rows = lines.filter((L) => L.segs.length >= 2);
  if (!rows.length) return [];
  const maxX = Math.ceil(Math.max(...lines.map((L) => L.x1))) + 2;
  const cover = new Uint16Array(maxX + 2);
  for (const L of rows) for (const sg of L.segs) for (let x = Math.max(0, Math.floor(sg.x0)); x <= Math.min(maxX, Math.ceil(sg.x1)); x++) cover[x]++;
  // A stray line may cross a column gap; a real gap is empty in nearly every row.
  const noise = Math.floor(rows.length * 0.04);
  const edges = [];
  let x = Math.floor(Math.min(...rows.map((L) => L.x0)));
  const end = Math.ceil(Math.max(...rows.map((L) => L.x1)));
  while (x < end) {
    if (cover[x] <= noise) {
      let x2 = x;
      while (x2 < end && cover[x2] <= noise) x2++;
      if (x2 - x >= 2) edges.push((x + x2) / 2);
      x = x2;
    } else x++;
  }
  return edges;
}
/* One sheet's rows of cells from lines of text. */
function sheetRows(lines, edges) {
  const col = (x) => { let c = 0; while (c < edges.length && x > edges[c]) c++; return c; };
  return lines.map((L) => {
    const cells = [];
    for (const sg of L.segs) {
      const c = col((sg.x0 + Math.min(sg.x1, sg.x0 + 40)) / 2);
      const bold = sg.runs.every((r) => r.bold);
      if (cells[c]) cells[c].text += ' ' + sg.text;
      else cells[c] = { text: sg.text, bold };
    }
    return cells;
  });
}
function buildXlsx(sheets, title) {
  const fmts = new Map([['0.00', 2], ['0%', 9], ['0.00%', 10], ['#,##0', 3], ['#,##0.00', 4]]);
  let nextFmt = 164;
  const custom = [];
  const xfs = [{ font: 0, fmt: 0 }];
  const xfIndex = (bold, fmt) => {
    let id = 0;
    if (fmt) {
      if (!fmts.has(fmt)) { fmts.set(fmt, nextFmt); custom.push([nextFmt, fmt]); nextFmt++; }
      id = fmts.get(fmt);
    }
    const font = bold ? 1 : 0;
    let i = xfs.findIndex((x) => x.font === font && x.fmt === id);
    if (i < 0) { xfs.push({ font, fmt: id }); i = xfs.length - 1; }
    return i;
  };
  const used = new Set();
  const sheetXml = sheets.map((sh) => {
    let cols = [];
    const rowsXml = sh.rows.map((cells, ri) => {
      const cs = [];
      cells.forEach((cell, ci) => {
        if (!cell || !cell.text) return;
        const ref = colName(ci) + (ri + 1);
        const width = Math.min(60, cell.text.length * 1.1 + 2);
        cols[ci] = Math.max(cols[ci] || 8, width);
        const num = cellValue(cell.text);
        if (num) cs.push(`<c r="${ref}" s="${xfIndex(cell.bold, num.fmt)}"><v>${num.v}</v></c>`);
        else cs.push(`<c r="${ref}" t="inlineStr" s="${xfIndex(cell.bold, null)}"><is><t xml:space="preserve">${xmlEsc(cell.text)}</t></is></c>`);
      });
      return cs.length ? `<row r="${ri + 1}">${cs.join('')}</row>` : '';
    }).join('');
    cols = Array.from({ length: cols.length }, (_, i) => cols[i] || 8);
    const colsXml = cols.length ? `<cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols>` : '';
    return XML_HEAD + `<worksheet xmlns="${NS.s}" xmlns:r="${NS.r}"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>${colsXml}<sheetData>${rowsXml}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
  });
  const names = sheets.map((sh, i) => {
    let n = String(sh.name || `Sheet ${i + 1}`).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || `Sheet ${i + 1}`;
    let k = 2;
    while (used.has(n.toLowerCase())) n = `${n.slice(0, 27)} (${k++})`;
    used.add(n.toLowerCase());
    return n;
  });
  const styles = XML_HEAD + `<styleSheet xmlns="${NS.s}">${custom.length ? `<numFmts count="${custom.length}">${custom.map(([id, f]) => `<numFmt numFmtId="${id}" formatCode="${xmlEsc(f)}"/>`).join('')}</numFmts>` : ''}` +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.map((x) => `<xf numFmtId="${x.fmt}" fontId="${x.font}" fillId="0" borderId="0" xfId="0"${x.fmt ? ' applyNumberFormat="1"' : ''}${x.font ? ' applyFont="1"' : ''}/>`).join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><\/styleSheet>';
  const files = {
    '[Content_Types].xml': contentTypesXml({}, [
      ['/xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'],
      ['/xl/styles.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml'],
      ...sheets.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']),
      CT_CORE, CT_APP]),
    '_rels/.rels': ROOT_RELS('xl/workbook.xml'),
    'xl/workbook.xml': XML_HEAD + `<workbook xmlns="${NS.s}" xmlns:r="${NS.r}"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relsXml([...sheets.map((_, i) => ({ id: `rId${i + 1}`, type: REL.sheet, target: `worksheets/sheet${i + 1}.xml` })), { id: `rId${sheets.length + 1}`, type: REL.styles, target: 'styles.xml' }]),
    'xl/styles.xml': styles,
    ...docPropsXml(title, 'PDF Toolkit'),
  };
  sheetXml.forEach((x, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = x; });
  return zipPackage(files);
}
