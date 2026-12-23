/* ---------- ebook catalogs (OPDS): Project Gutenberg, and any catalog you add ----------
   OPDS is the catalog format of Project Gutenberg, Calibre's content server, Calibre-Web, Kavita, Komga,
   COPS and others: Atom feeds of books, with links to download them. The desktop apps fetch them through
   their own server (so any site works, and catalogs on your home network too); the page reads the feed,
   shows it, and adds a book you pick like an ebook file you dropped in. */
const OPDS_BUILTIN=[{name:'Project Gutenberg',url:'https://www.gutenberg.org/ebooks/search.opds/',note:'Over 70,000 free ebooks whose copyright has run out'}];
const OPDS_NS='http://www.w3.org/2005/Atom';
const OPDS_KINDS=[['application/epub+zip','EPUB'],['application/pdf','PDF'],['application/x-cbz','CBZ'],['application/vnd.comicbook+zip','CBZ'],['text/plain','TXT']];
const OP={list:[],stack:[],cur:null,busy:false,tok:0};
const opdsOK=()=>!!window.__STORYTIME_STANDALONE;
// through the desktop app's server: no cross-site limits; a link with user:password@ signs in
async function opdsGet(url,bin){const r=await fetch('/api/fetch?'+(bin?'bin=1&':'')+'url='+encodeURIComponent(url),{headers:{'X-Storytime':'1'}});
 if(r.status===401||r.status===403)throw new Error('This catalog needs a user name and password. Add them to its link: https://name:password@…');
 if(r.status===413)throw new Error('That file is too big to download here.');
 if(!r.ok)throw new Error(r.status===502?'Couldn’t reach the catalog. Check the link and your internet connection.':`The catalog answered with an error (${r.status}).`);
 return bin?r.blob():r.text()}
// (a full link back to the same catalog keeps its user name and password; one to anywhere else never gets them)
const opdsAbs=(href,base)=>{try{const u=new URL(href,base),b=new URL(base);if(b.username&&!u.username&&u.origin===b.origin){u.username=b.username;u.password=b.password}return u.href}catch(e){return ''}};
// one page of a catalog: its title, links (next page, search) and entries (more catalogs, or books)
function opdsParse(xml,base){
 const d=new DOMParser().parseFromString(xml,'application/xml');
 if(d.querySelector('parsererror')||d.documentElement.localName!=='feed')throw new Error('That link isn’t an OPDS catalog.');
 const kids=(el,n)=>[...el.children].filter(c=>c.localName===n);
 const txt=(el,n)=>{const c=kids(el,n)[0];return c?c.textContent.replace(/\s+/g,' ').trim():''};
 const links=el=>kids(el,'link').map(l=>({rel:l.getAttribute('rel')||'',type:(l.getAttribute('type')||'').toLowerCase(),href:opdsAbs(l.getAttribute('href')||'',base),title:l.getAttribute('title')||''})).filter(l=>l.href);
 const root=d.documentElement,fl=links(root);
 const feed={title:txt(root,'title')||'Catalog',next:(fl.find(l=>l.rel==='next')||{}).href||'',search:fl.find(l=>l.rel==='search'),entries:[]};
 for(const e of kids(root,'entry')){const ls=links(e);
  const acq=ls.filter(l=>/^http:\/\/opds-spec\.org\/acquisition/.test(l.rel)||l.rel==='enclosure')
   .map(l=>({...l,kind:(OPDS_KINDS.find(([t])=>l.type.startsWith(t))||[])[1]||''})).filter(l=>l.kind);
  const nav=ls.find(l=>/profile=opds-catalog|application\/atom\+xml/.test(l.type)&&!/acquisition|image|thumbnail/.test(l.rel));
  const img=ls.find(l=>/thumbnail/.test(l.rel))||ls.find(l=>/opds-spec\.org\/image$|\/cover$/.test(l.rel));
  const author=kids(e,'author').map(a=>txt(a,'name')).filter(Boolean).join(', ');
  const summary=(txt(e,'summary')||txt(e,'content')).slice(0,300);
  feed.entries.push({title:txt(e,'title')||'Untitled',author,summary,acq,nav:acq.length?'':(nav&&nav.href)||'',img:img?img.href:''})}
 return feed}
// OpenSearch: the catalog says where its search is
async function opdsSearchURL(feed){const s=feed.search;if(!s)return '';
 if(s.href.includes('{searchTerms}'))return s.href;
 try{const d=new DOMParser().parseFromString(await opdsGet(s.href),'application/xml');
  const u=[...d.getElementsByTagName('*')].filter(x=>x.localName==='Url').find(x=>/atom|opds/.test(x.getAttribute('type')||''))||[...d.getElementsByTagName('*')].find(x=>x.localName==='Url');
  return u?opdsAbs(u.getAttribute('template')||'',s.href):''}catch(e){return ''}}

// ---- the window ----
async function opdsLoadList(){let mine=[];try{const s=await db.doc('meta/opds').get();mine=s.exists&&Array.isArray(s.data().list)?s.data().list:[]}catch(e){}
 OP.list=[...OPDS_BUILTIN,...mine.filter(c=>c&&/^https?:\/\//.test(c.url||'')).map(c=>({name:String(c.name||'').slice(0,80)||c.url,url:String(c.url),mine:true}))]}
async function opdsSaveList(){const mine=OP.list.filter(c=>c.mine).map(c=>({name:c.name,url:c.url}));await db.doc('meta/opds').set({list:mine})}
// a link shown without its password
const opdsShowURL=u=>{try{const x=new URL(u);return `${x.protocol}//${x.username?decodeURIComponent(x.username)+(x.password?':•••':'')+'@':''}${x.host}${x.pathname}${x.search}`}catch(e){return u}};
function opdsHome(){OP.stack=[];OP.cur=null;$('opSearchF').hidden=true;$('opBack').hidden=true;$('opTitle').textContent=I18N.t('Ebook catalogs');
 $('opBody').innerHTML=`<ul class="oplist">${OP.list.map((c,i)=>`<li><button type="button" class="opcat" data-cat="${i}"><b data-noi18n>${esc(c.name)}</b><small>${esc(c.note?I18N.t(c.note):opdsShowURL(c.url))}</small></button>${c.mine&&canEdit?`<button type="button" class="lnk" data-catdel="${i}">${esc(I18N.t('Remove'))}</button>`:''}</li>`).join('')}</ul>
  ${canEdit?`<details class="opadd"><summary>${esc(I18N.t('Add a catalog'))}</summary><form id="opAddF"><label for="opAddName">${esc(I18N.t('Name'))}</label><input id="opAddName" maxlength="80" autocomplete="off">
  <label for="opAddUrl">${esc(I18N.t('Catalog link (OPDS)'))}</label><input id="opAddUrl" type="url" required placeholder="http://192.168.1.20:8083/opds" autocomplete="off" spellcheck="false" data-noi18n>
  <p class="hint">${esc(I18N.t('Calibre, Calibre-Web, Kavita, Komga and COPS all have one. For a catalog that asks you to sign in, put your user name and password in the link: http://name:password@…'))}</p>
  <div class="row"><span class="hint" id="opAddMsg" aria-live="polite"></span><button class="pri" style="margin-left:auto">${esc(I18N.t('Add'))}</button></div></form></details>`:''}`;
 const f=$('opAddF');if(f)f.onsubmit=async e=>{e.preventDefault();const url=$('opAddUrl').value.trim();$('opAddMsg').textContent=I18N.t('Checking the catalog…');
  try{const feed=opdsParse(await opdsGet(url),url);OP.list.push({name:$('opAddName').value.trim()||feed.title,url,mine:true});await opdsSaveList();opdsHome()}
  catch(err){$('opAddMsg').textContent=I18N.t(err.message||'That didn’t work.')}}}
async function opdsOpen(url,{push=true,title=''}={}){const tok=++OP.tok;
 if(push&&OP.cur)OP.stack.push(OP.cur);
 $('opBack').hidden=false;$('opBody').innerHTML=`<p class="hint">${esc(I18N.t('Loading…'))}</p>`;
 try{const feed=opdsParse(await opdsGet(url),url);if(tok!==OP.tok)return;
  OP.cur={url,feed:{...feed,title:title||feed.title},more:[]};
  const su=await opdsSearchURL(feed);if(tok!==OP.tok)return;OP.cur.searchURL=su||((OP.stack[0]||{}).searchURL)||'';
  opdsDraw()}
 catch(e){if(tok!==OP.tok)return;OP.cur={url,feed:{title:title||'',entries:[]},error:e.message};$('opBody').innerHTML=`<p class="hint">${esc(I18N.t(e.message||'Couldn’t open the catalog.'))}</p>`}}
const opdsHave=x=>{const t=normT(x.title);return [...books.entries()].find(([,b])=>normT(b.title)===t&&(!x.author||!b.author||splitAuthors(b.author).some(a=>splitAuthors(x.author).some(y=>entKey(y)===entKey(a)))))};
function opdsDraw(){const c=OP.cur,f=c.feed,all=[...f.entries,...c.more];$('opTitle').textContent=f.title;
 $('opSearchF').hidden=!c.searchURL;
 $('opBody').innerHTML=all.length?`<ul class="oplist">${all.map((x,i)=>{
   if(x.nav)return `<li><button type="button" class="opcat" data-nav="${i}" data-noi18n><b>${esc(x.title)}</b>${x.summary?`<small>${esc(x.summary.slice(0,140))}</small>`:''}</button></li>`;
   const h=opdsHave(x),hasFile=h&&h[1].file,best=x.acq.find(a=>a.kind==='EPUB')||x.acq[0];
   return `<li class="opbook">${x.img?`<img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(x.img)}">`:'<span class="opnoimg"></span>'}<span class="opinfo" data-noi18n><b>${esc(x.title)}</b>${x.author?`<small>${esc(x.author)}</small>`:''}${x.summary?`<span class="opsum">${esc(x.summary)}</span>`:''}</span>
    ${hasFile?`<button type="button" data-opread="${esc(h[0])}">📖 ${esc(I18N.t('Read'))}</button>`:best&&canEdit?`<button type="button" class="pri" data-get="${i}">${esc(I18N.t('Add'))}${x.acq.length>1||best.kind!=='EPUB'?` · ${best.kind}`:''}</button>`:''}</li>`}).join('')}</ul>`
  :`<p class="hint">${esc(I18N.t('Nothing here.'))}</p>`;
 if(f.next)$('opBody').insertAdjacentHTML('beforeend',`<div class="row"><button type="button" id="opMore" style="margin:10px auto">${esc(I18N.t('Show more'))}</button></div>`)}
async function opdsGetBook(x,btn){const a=x.acq.find(l=>l.kind==='EPUB')||x.acq[0];if(!a)return;
 btn.disabled=true;btn.textContent=I18N.t('Downloading…');
 try{const blob=await opdsGet(a.href,true);const ext={EPUB:'epub',PDF:'pdf',CBZ:'cbz',TXT:'txt'}[a.kind];
  const name=(x.title.replace(/[\\/:*?"<>|]+/g,' ').trim().slice(0,80)||'book')+'.'+ext;
  const res=await addReadable([new File([blob],name,{type:a.type})]);
  if(res&&res.ok.has(name)){const id=res.ids.get(name);btn.outerHTML=id?`<button type="button" data-opread="${esc(id)}">📖 ${esc(I18N.t('Read'))}</button>`:''}else{btn.disabled=false;btn.textContent=I18N.t('Try again')}}
 catch(e){btn.disabled=false;btn.textContent=I18N.t('Try again');toastErr(I18N.t(e.message||'Couldn’t download that book.'),'Downloading from a catalog',[a.href.replace(/\/\/[^@/]*@/,'//'),errText(e)])}}
$('opBody').addEventListener('click',async e=>{
 const cat=e.target.closest('[data-cat]');if(cat){const c=OP.list[+cat.dataset.cat];opdsOpen(c.url,{title:c.name});return}
 const del=e.target.closest('[data-catdel]');if(del){OP.list.splice(+del.dataset.catdel,1);await opdsSaveList();opdsHome();return}
 const nav=e.target.closest('[data-nav]');if(nav){const x=[...OP.cur.feed.entries,...OP.cur.more][+nav.dataset.nav];opdsOpen(x.nav,{title:x.title});return}
 const get=e.target.closest('[data-get]');if(get){opdsGetBook([...OP.cur.feed.entries,...OP.cur.more][+get.dataset.get],get);return}
 const rd=e.target.closest('[data-opread]');if(rd){$('opDlg').classList.remove('on');openReader(rd.dataset.opread);return}
 if(e.target.closest('#opMore')){const c=OP.cur,b=e.target.closest('#opMore');b.disabled=true;
  try{const f=opdsParse(await opdsGet(c.feed.next),c.feed.next);if(OP.cur!==c)return;c.more.push(...f.entries);c.feed.next=f.next;const y=$('opBody').scrollTop;opdsDraw();$('opBody').scrollTop=y}catch(err){b.disabled=false;toast(I18N.t(err.message))}}});
$('opBack').onclick=()=>{const prev=OP.stack.pop();if(!prev){opdsHome();return}OP.cur=prev;OP.tok++;opdsDraw()};
$('opSearchF').onsubmit=e=>{e.preventDefault();const q=$('opQ').value.trim();if(!q||!OP.cur||!OP.cur.searchURL)return;
 opdsOpen(OP.cur.searchURL.replace('{searchTerms}',encodeURIComponent(q)).replace(/\{[^}]*\?\}/g,''),{title:`“${q}”`})};
$('opdsBtn').onclick=async()=>{$('moreMenu').open=false;$('opDlg').classList.add('on');$('opQ').value='';await opdsLoadList();opdsHome()};
$('opClose').onclick=()=>$('opDlg').classList.remove('on');
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('opDlg').classList.contains('on')&&$('reader').hidden)$('opDlg').classList.remove('on')});
$('opdsBtn').hidden=!opdsOK();
