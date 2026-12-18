const deskRoot = document.documentElement;
const deskStore = 'folio-mac/glacier/';
function getDeskSetting(key, fallback) {
  try { return JSON.parse(localStorage.getItem(deskStore+key)) ?? fallback; } catch { return fallback; }
}
function saveDeskSetting(key, value) {
  try { localStorage.setItem(deskStore+key, JSON.stringify(value)); } catch { /* session only */ }
}
let deskCategory = 'all';
let deskOrder = getDeskSetting('saved',[]);
if (!Array.isArray(deskOrder)) deskOrder=[];
let deskLayout = getDeskSetting('layout','grid');
const DESK_GROUPS = [
  ['all','All tools','grid'],['saved','Favorites','star'],['history','Recent','time'],
  ['organize','Organize','pages'],['edit','Edit & sign','edit'],['convert','Convert','convert'],
  ['protect','Protect PDF','shield'],['optimize','Optimize','optimize']
];
const deskQs = ['edit','merge','compress','sign','scan'];
function deskBtn(cls, label, fn, ...parts) {
  return h('button',{class:cls,type:'button',title:label,'aria-label':label,onclick:fn},parts);
}
function nameInitials() {
  return greetingName().trim().split(/[\s\-_]+/).slice(0,2).map(name => [...name][0] || '').join('').toUpperCase();
}
function refreshInitials() {
  for (const node of $$('.desk-person')) node.replaceChildren(nameInitials() || symbol('user'));
}
function launchGroup(cat) {
  deskCategory=cat;
  if (S.tool !=='home') go('home');
  else { render(); $('#content').scrollTop=0; }
}
// A theme change never re-renders a tool, clears an edit or changes PDF colours.
function setTheme(theme) {
  deskRoot.dataset.theme=theme;
  for (const button of $$('.theme-choice'))
    button.setAttribute('aria-pressed',String(button.dataset.theme===theme));
}
function themePicker() {
  const picker=h('div',{class:'theme-picker',role:'group','aria-label':'Appearance'});
  for (const [id,label,icon] of [['light','Light','sun'],['dark','Dark','moon']]) {
    const button=deskBtn('theme-choice',label,()=>{
      setTheme(id);
      saveDeskSetting('theme',id);
    },symbol(icon),h('span',null,label));
    button.dataset.theme=id;
    picker.append(button);
  }
  return picker;
}
function menuGroup(cat) {
  const [id,label,icon] = DESK_GROUPS.find(x=>x[0]===cat);
  return deskBtn('desk-filter',label,()=>launchGroup(id),symbol(icon),h('span',{class:'menu-title'},label));
}
function buildDesktop(){
  const brand=h('a',{class:'brand',href:FOLIO_REPO,target:'_blank',rel:'noopener noreferrer',
    title:'Folio for Mac on GitHub','aria-label':'Folio for Mac on GitHub (opens in a new tab)'});
  brand.append(h('span',{class:'desk-mark',html:GLACIER_MARK}), h('span',{class:'brand-text'},'Folio'));
  $('#app-icon').href='data:image/svg+xml,'+encodeURIComponent(GLACIER_MARK);
  const menu=h('nav',{id:'nav',class:'desk-menu','aria-label':'Workspace'});
  DESK_GROUPS.forEach(([id],i)=>{
    if(i===3) menu.append(h('div',{class:'desk-group-heading'},'Toolbox'));
    const btn=menuGroup(id);
    btn.dataset.group=id;menu.append(btn);
  });
  const stamp=deskBtn('desk-privacy','How your files stay private',null,symbol('shield'),h('span',{class:'nav-about'},'On this Mac'));
  stamp.id='stamp';
  const profile=deskBtn('desk-person','Personalize',personalizeGreeting,nameInitials()||symbol('user'));
  const home=deskBtn('desk-home','All tools',()=>launchGroup('all'),symbol('home'),h('span',null,'All tools'));
  home.id='mobile-home';
  const chrome=h('div',{class:'bar-side'},brand,menu,
    h('div',{class:'desk-lower'},deskBtn('key-tips','Keyboard shortcuts',showKeys,symbol('key'),h('span',null,'Shortcuts')),themePicker()));
  const top=h('header',{class:'desk-top'},home,
    h('div',{class:'desk-crumb'},symbol('grid'),h('span',null,'Workspace'),symbol('chevron'),h('b',{id:'mobile-title'},'All tools')),
    h('div',{class:'desk-top-search'}),h('div',{class:'desk-top-end'},stamp,profile));
  $('.sidebar').replaceChildren(chrome,top);
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const followSystem = () => {
    const chosen = getDeskSetting('theme', null);
    if (chosen !== 'dark' && chosen !== 'light') setTheme(systemTheme.matches ? 'dark' : 'light');
    else setTheme(chosen);
  };
  followSystem();
  if (systemTheme.addEventListener) systemTheme.addEventListener('change', followSystem);
}
function showKeys(){
  const keys = [['⌘O','Open files'],['⌘K','Search all tools'],['/','Search from home'],['Enter','Open the first result'],['Esc','Clear search or close dialog'],['⌘Z','Undo an edit'],['⇧⌘Z','Redo an edit'],['⌘D','Duplicate a selected annotation']];
  openModal({title:'Keyboard shortcuts',body:h('div',{class:'desk-keys'},keys.map(([a,b])=>h('div',null,b,h('kbd',null,a)))),actions:[{label:'Done',primary:true}]});
}
function syncDesktop(tool){
  deskRoot.dataset.view = tool?'work':'home';
  const items = $$('.desk-menu .desk-filter');
  for (const button of items) {
    const active=!tool && button.dataset.group===deskCategory;
    button.classList.toggle('selected',active);
    if(active) button.setAttribute('aria-current','page'); else button.removeAttribute('aria-current');
  }
  const slot=$('.desk-top-search');
  if (tool) slot.replaceChildren(deskBtn('desk-find','Find another tool',()=>{
    deskCategory='all';go('home');$('#tool-search').focus();
  },symbol('search'),'Find a tool',h('kbd',null,'⌘K')));
  else slot.replaceChildren();
}
async function importAtHome(files) {
  if (!files.length || S.tool!=='home') return;
  const kinds=new Set();
  for(const f of files) kinds.add(await classify(f));
  if(S.tool!=='home')return;
  let id;
  if(kinds.size===1) {
    const kind=[...kinds][0];
    id=kind==='pdf' ? (files.length>1?'merge':'reader') :
      ({image:'images',docx:'word2pdf',pptx:'ppt2pdf',xlsx:'xls2pdf',csv:'xls2pdf'})[kind];
  } else if ([...kinds].every(k=>k==='pdf'||k==='image')) id='merge';
  else if ([...kinds].every(k=>k==='xlsx'||k==='csv')) id='xls2pdf';
  if (kinds.has('legacy')) {
    const f = files.find(f => LEGACY[extOf(f.name)]);
    if (f) { explainSkipped([{f, kind:'legacy'}]); return; }
  }
  if(!id) { toast('Choose a PDF, images, or files of one Office type.','warn'); return; }
  go(id);
  await addFilesNow(files,id);
}
function toolOrder() {
  const order=['reader','organize','split','rotate','crop','xfa','numbers','watermark','lock','unlock','remove','images','word2pdf','pdf2word','toimg','pdf2excel','xls2pdf','ppt2pdf','pdf2ppt',...deskQs];
  return [...new Set(order.concat(orderedTools().map(t=>t.id)))].map(id=>TOOL[id]).filter(Boolean);
}
function inCategory(t,cat) {
  if (cat==='all') return true;
  if (cat==='saved') return deskOrder.includes(t.id);
  if (cat==='history') return (S.recent||[]).includes(t.id);
  return cat==='convert' ? ['topdf','frompdf'].includes(t.group) : t.group===cat;
}
function switchLayout(layout) {
  deskLayout=layout;saveDeskSetting('layout',deskLayout);
  $('.directory').dataset.layout=layout;
  for (const btn of $$('.layout-switch button')) btn.setAttribute('aria-pressed',String(btn.dataset.layout===layout));
}
function toggleBookmark(t,btn){
  const active=!deskOrder.includes(t.id);
  deskOrder=active?[...deskOrder,t.id]:deskOrder.filter(id=>id!==t.id);
  saveDeskSetting('saved',deskOrder);
  btn.setAttribute('aria-pressed',String(active));
  btn.title=(active?'Remove from favorites: ':'Add to favorites: ')+t.name;
  if(deskCategory==='saved')filterTools($('#tool-search').value);
}
function deskCard(t) {
  const pinned=deskOrder.includes(t.id);
  const save=deskBtn('save-tool','Favorite '+t.name,e=>toggleBookmark(t,e.currentTarget),symbol('star'));
  save.title=(pinned?'Remove from favorites: ':'Add to favorites: ')+t.name;
  save.setAttribute('aria-pressed',String(pinned));
  const title=h('span',{class:'tc-name'},t.name);
  const line=deskBtn('tool-card nav-item',t.name,()=>go(t.id),
    toolMark(t),h('span',{class:'tc-text'},title,h('span',{class:'tc-desc'},toolHints[t.id]||t.blurb)));
  line.dataset.tool=t.id;
  return h('div',{class:'tool-unit'},line,save);
}
function filterTools(value) {
  const dir=$('.directory');
  if (!dir) return;
  const words=value.toLowerCase().split(/\s+/).filter(Boolean);
  const searching=words.length>0;
  const cat=searching?'all':deskCategory;
  const units=$$('.tool-unit',dir);
  let shown=0;
  for(const el of units) {
    const card=$('.tool-card',el),t=TOOL[card.dataset.tool];
    const terms=[t.name,t.title,t.desc,t.blurb,toolHints[t.id],TOOL_WORDS[t.id]].join(' ').toLowerCase();
    const yes=inCategory(t,cat)&&words.every(word=>terms.includes(word));
    card.classList.toggle('miss',!yes);el.hidden=!yes;
    if(yes)shown++;
  }
  const home=$('.home');
  home.classList.toggle('desk-searching',searching);
  home.classList.toggle('desk-subset',!searching&&cat!=='all');
  const extra=$('.desk-intro');
  extra.hidden=searching||cat!=='all';
  $('.desk-clear').hidden=!value;
  $('.desk-directory-title').textContent=searching?'Search results':DESK_GROUPS.find(x=>x[0]===cat)[1];
  $('.result-total').textContent=String(shown);
  $('#no-match').hidden=shown!==0;
  $('#no-match').textContent=searching?'No tools found. Try “merge”, “sign” or “Word”.':cat==='history'?'Choose a tool to see it here next time.':'Select the star beside a tool to keep it here.';
  $('.recent-desk')?.toggleAttribute('hidden',searching||cat!=='all');
  for (const node of $$('.desk-filter')) {
    const selected = node.dataset.group===cat;
    node.classList.toggle('selected',selected);
    if(selected) node.setAttribute('aria-current','page'); else node.removeAttribute('aria-current');
  }
  $('#mobile-title').textContent=$('.desk-directory-title').textContent;
  $('.desk-search kbd').hidden=searching;
  $('.desk-directory-head .layout-switch').hidden=shown===0;
}
function makeSearch() {
  const search=h('input',{type:'search',id:'tool-search',placeholder:'Find a tool',autocomplete:'off',spellcheck:'false','aria-label':'Find a tool',
    oninput:()=>{filterTools(search.value);$('#content').scrollTop=0;},
    onkeydown:e=>{
      if(e.key==='Escape') {e.preventDefault();search.value='';filterTools('');}
      if(e.key==='Enter' && search.value.trim()){
        const result=$('.directory .tool-card:not(.miss)');if(result)go(result.dataset.tool);
      }
    }});
  return h('div',{class:'desk-search'},symbol('search'),search,h('kbd',null,'⌘K'),
    deskBtn('desk-clear','Clear search',()=>{search.value='';filterTools('');search.focus();},symbol('cross')));
}

function deskTabs(){
  const tabs=h('nav',{class:'desk-tabs','aria-label':'Filter tools'});
  for(const [id] of DESK_GROUPS){
    const btn=menuGroup(id);btn.dataset.group=id;tabs.append(btn);
  }
  return tabs;
}
function opener() {
  return deskBtn('open-doc','Open files',openPicker,symbol('folder'),'Open files');
}
function welcome() {
  const heading=h('h1',{id:'home-greeting'},greeting());
  const intro=h('div',{class:'welcome-copy'},
    heading, h('p',null,'Open a document or drop your files here.'),
    h('div',{class:'desk-cta'},opener(),deskBtn('open-scan','Scan from phone',()=>go('scan'),symbol('scan'),'Scan from phone')));
  return h('section',{class:'desk-welcome'},intro,h('div',{class:'desk-art','aria-hidden':'true',html:GLACIER_SCENE}));
}
function deskShortcuts(){
  const shortcuts=deskQs.map(id=>{
    const t=TOOL[id];
    const btn=deskBtn('shortcut shortcut-'+id,t.name,()=>go(id),
      h('span',{class:'shortcut-img','aria-hidden':'true',html:quickDrawing(id)}),
      h('span',{class:'shortcut-name'},t.name),symbol('arrow'));
    btn.dataset.shortcut=id;return btn;
  });
  return h('section',{class:'desk-quick'},h('h2',null,'Quick actions'),h('div',{class:'quick-set'},shortcuts));
}
function homeView() {
  const search=makeSearch();
  $('.desk-top-search').replaceChildren(search);
  const dir=h('div',{class:'directory'},h('div',{class:'tool-group'},
    (deskCategory==='history' ? [...new Set([...(S.recent||[]).map(id=>TOOL[id]).filter(Boolean),...toolOrder()])] : toolOrder()).map(deskCard)));
  const modes=h('div',{class:'layout-switch',role:'group','aria-label':'Tool layout'},
    ['grid','list'].map(layout=>{
      const btn=deskBtn('layout-view',layout==='grid'?'Grid view':'List view',()=>switchLayout(layout),symbol(layout));btn.dataset.layout=layout;return btn;
    }));
  const recent=(S.recent||[]).filter(id=>TOOL[id]).slice(0,4);
  const heading=h('div',{class:'desk-directory-head'},
    h('h2',null,h('span',{class:'desk-directory-title'}),h('span',{class:'result-total','aria-live':'polite'})),
    deskTabs(),modes);
  return {
    content:h('div',{class:'home desk-home-view'},
      h('div',{class:'desk-intro'},welcome(),deskShortcuts()),
      recent.length ? h('div',{class:'recent-desk'},symbol('time'),h('span',null,'Recent'),
        recent.map(id=>deskBtn('recent-go',TOOL[id].name,()=>go(id),TOOL[id].name))) : null,
      heading,dir,h('p',{id:'no-match',class:'no-match',role:'status'}),updateInfoRow()),
    after:()=>{
      switchLayout(deskLayout === 'list' ? 'list':'grid');
      filterTools($('#tool-search').value);
    }
  };
}
