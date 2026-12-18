const PEN = {
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5"/>',
  moon:'<path d="M20.5 14.2a9 9 0 0 1-10.7-10.7 9 9 0 1 0 10.7 10.7Z"/>',
  passwordOff:'<path d="M4 4l16 16M6 10H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h11M10 10h9a2 2 0 0 1 2 2v5M7 7a5 5 0 0 1 10 0v3M8 15h.1m4 0h.1"/>',
  home:'<path d="M3 9.5 12 2l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  list:'<path d="M9 5h12M9 12h12M9 19h12M3 5h1m-1 7h1m-1 7h1"/>',
  plus:'<path d="M5 12h14M12 5v14"/>',
  star:'<path d="m12 2.5 3 6.1 6.7 1-4.85 4.73 1.14 6.67-6-3.16-6 3.16 1.15-6.67L2.3 9.6 9 8.6Z"/>',
  time:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  folder:'<path d="M3 17V6a2 2 0 0 1 2-2h5l2.5 3H20a1 1 0 0 1 1 1v2H6l-3 9a1 1 0 0 0 1 1h15l3-10H6"/>',
  pages:'<rect x="8" y="3" width="12" height="15" rx="2"/><path d="M15 21H5a2 2 0 0 1-2-2V8m8 0h6m-6 4h4"/>',
  edit:'<path d="m4 15 12-12a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1zM14 5l5 5M4 15l5 5M13 21h8"/>',
  convert:'<path d="M4 8h16l-5-5M20 16H4l5 5"/>',
  optimize:'<path d="M3 3l6 6m-6 0h6V3m12 18-6-6m6 0h-6v6M3 21l6-6m-6 0h6v6M21 3l-6 6m6 0h-6V3"/>',
  shield:'<path d="M12 2 3.8 5v6c0 5 3.7 8.5 8.2 11 4.5-2.5 8.2-6 8.2-11V5z"/><path d="m8.2 11.5 2.6 2.6 5-5"/>',
  search:'<circle cx="10.5" cy="10.5" r="7.2"/><path d="m16 16 5 5"/>',
  arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  up:'<path d="M6 18 18 6M7 6h11v11"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  cross:'<path d="m6 6 12 12M6 18 18 6"/>',
  book:'<path d="M12 6C9 4 6 4 2 4v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v15"/>',
  palette:'<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 1 0 0-18" fill="currentColor"/>',
  scan:'<path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3M2 12h20M8 8h8m-8 8h8"/>',
  merge:'<rect x="3" y="3" width="12" height="14" rx="2"/><rect x="9" y="7" width="12" height="14" rx="2" fill="var(--tile-fill,none)"/><path d="M12 14h6m-3-3v6"/>',
  sign:'<path d="M2 17c7-2 15-14 10-14S1 23 8 18s5-10 4-5 2 5 5 1 0 4 5 0M3 21h18"/>',
  split:'<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8.5 7.5 12 12m-12-3 12-12"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h5"/>',
  key:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M6 12h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M8 15h8"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>'
};
function symbol(name) {
  const svgCode = PEN[name] ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75">'+PEN[name]+'</svg>' : ICON[name] || ICON.doc;
  return h('span',{class:'fi','aria-hidden':'true',html:svgCode});
}
const toolHints = {
  xfa:'Fill and save Adobe forms', reader:'Read PDFs and Adobe forms', merge:'Combine PDFs and images', split:'Extract or remove pages',
  organize:'Reorder and arrange pages', rotate:'Turn pages upright', crop:'Trim edges and margins',
  edit:'Change text and add notes', sign:'Add a signature or initials', numbers:'Number your pages',
  watermark:'Stamp text or a logo', compress:'Reduce file size', lock:'Add a password',
  unlock:'Open for reading only', remove:'Save a password-free copy', scan:'Send photos to your Mac', images:'Convert photos to pages',
  word2pdf:'Convert a Word document', ppt2pdf:'Convert a slide deck', xls2pdf:'Convert sheets or CSV files',
  toimg:'Export pages as images', pdf2word:'Create an editable document',
  pdf2ppt:'Create a slide deck', pdf2excel:'Extract tables to a sheet'
};
function toolMark(t) {
  const format=t.chip && t.id!=='images' && t.id!=='toimg' ? t.chip.find(k=>k!=='pdf') : '';
  const group = ({merge:'blue',edit:'purple',sign:'mint',compress:'orange',scan:'sky',reader:'blue',xfa:'purple',
    split:'red',numbers:'blue',watermark:'purple',organize:'mint',rotate:'orange',crop:'purple',
    lock:'mint',unlock:'sky',remove:'orange',images:'orange',toimg:'orange'})[t.id] || ({docx:'blue',xlsx:'mint',pptx:'red'})[format] || 'blue';
  const glyph = ({reader:'book',remove:'passwordOff',merge:'merge',split:'split',edit:'edit',sign:'sign',compress:'optimize',scan:'scan',images:'image',toimg:'image'})[t.id] || t.icon;
  const letter = ({docx:'W',xlsx:'X',pptx:'P'})[format];
  return h('span',{class:'tool-emblem tint-'+group,'aria-hidden':'true'},
    letter ? h('span',{class:'letter-mark'},letter) : symbol(glyph));
}
