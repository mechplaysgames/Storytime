/* ---------- authors + publishers database ---------- */
// Records live in their own collections ("authors", "publishers"), keyed by a slug of the name.
// Everyone named on a book appears automatically; a record adds what you know about them.
const ENT={authors:{map:new Map(),one:'author',One:'Author',Many:'Authors'},publishers:{map:new Map(),one:'publisher',One:'Publisher',Many:'Publishers'}};
const ENT_FIELDS={
 authors:[['born','Born (year)','number'],['died','Died (year)','number'],['from','From','text','e.g. Ohio, USA'],['known','Known for','text','Best-known books or series'],['website','Website','url','https://'],['bio','About','textarea','A few lines about them'],['notes','Your notes','textarea','Why you like them, what to read next…']],
 publishers:[['founded','Founded (year)','number'],['basedIn','Based in','text','e.g. London'],['parent','Part of','text','Parent company or group'],['website','Website','url','https://'],['bio','About','textarea','Imprints, what they’re known for'],['notes','Your notes','textarea','']]};
let entKind='authors',entOpen=null;
const namesOf=(kind,b)=>kind==='authors'?splitAuthors(b.author):(b.publisher&&b.publisher.trim()?[b.publisher.trim()]:[]);
const yr=v=>{const n=parseInt(v,10);return n>0&&n<3000?n:null};
const WKINDS={novel:'Novels',novella:'Novellas',collection:'Story collections',poetry:'Poetry',play:'Plays',nonfiction:'Non-fiction',children:'For children',other:'Other'};
const cleanWorks=w=>Array.isArray(w)?w.filter(x=>x&&String(x.t||x.title||'').trim()).slice(0,300).map(x=>({t:String(x.t||x.title).trim().slice(0,200),y:yr(x.y??x.year),e:yr(x.e??x.englishYear),
 k:WKINDS[x.k||x.kind]?(x.k||x.kind):'other',s:String(x.s||x.series||'').trim().slice(0,80),n:Number(x.n||x.seriesNumber)>0?Math.round(Number(x.n||x.seriesNumber)*10)/10:null,o:String(x.o||x.originalTitle||'').trim().slice(0,200),p:num(x.p||x.pages)||null,i:isbnOK(x.i||x.isbn||'')||''})):[];
const cleanEnt=(kind,r)=>{const o={name:String(r.name||'').trim().slice(0,160),fav:!!r.fav,follow:kind==='authors'&&!!r.follow,photo:/^[A-Za-z0-9_-]{8,64}$/.test(String(r.photo||''))?String(r.photo):'',updated:new Date().toISOString()};
 if(kind==='authors'){o.infoAt=String(r.infoAt||'').slice(0,40);o.infoSrc=String(r.infoSrc||'').slice(0,60);o.wiki=/^https:\/\/[a-z]{2,3}\.wikipedia\.org\//.test(String(r.wiki||''))?String(r.wiki).slice(0,300):''}
 if(kind==='authors'&&Array.isArray(r.works)){o.works=cleanWorks(r.works);o.worksAt=String(r.worksAt||'').slice(0,40);o.worksMore=!!r.worksMore;o.worksSrc=String(r.worksSrc||'').slice(0,60)}
 for(const [k,,t] of ENT_FIELDS[kind])o[k]=t==='number'?yr(r[k]):String(r[k]||'').trim().slice(0,t==='textarea'?3000:200);
 if(o.website&&!/^https:\/\//i.test(o.website))o.website=/^[\w.-]+\.[a-z]{2,}/i.test(o.website)?'https://'+o.website.replace(/^http:\/\//i,''):'';
 return o};
const ENT_LS=k=>LS+'-'+k;
for(const k of Object.keys(ENT)){try{ENT[k].map=new Map(Object.entries(JSON.parse(localStorage.getItem(ENT_LS(k))||'{}')))}catch(e){}}
async function entPut(kind,id,data){if(db)await db.collection(kind).doc(id).set(data);else{ENT[kind].map.set(id,data);try{localStorage.setItem(ENT_LS(kind),JSON.stringify(Object.fromEntries(ENT[kind].map)))}catch(e){}renderEntAll()}}
async function entDrop(kind,id){if(db)await db.collection(kind).doc(id).delete();else{ENT[kind].map.delete(id);try{localStorage.setItem(ENT_LS(kind),JSON.stringify(Object.fromEntries(ENT[kind].map)))}catch(e){}renderEntAll()}}
// every author/publisher: from books, plus records with no books yet
// once per change to the library or to the records (it's asked for many times per redraw)
const entMemo={};
function entIndex(kind){
 const m=entMemo[kind];if(m&&m.books===books&&m.recs===ENT[kind].map)return m.idx;
 const idx=new Map();
 if(kind==='authors')rebuildAuthorAliases();
 for(const [id,b] of books)for(const nm of namesOf(kind,b)){const k=entKey(nm);const e=idx.get(k)||{key:k,spell:{},books:[]};e.spell[nm]=(e.spell[nm]||0)+1;e.books.push(id);idx.set(k,e)}
 for(const [k,r] of ENT[kind].map){if(idx.has(k)||AUTH_ALIAS.has(k))continue;if(kind==='authors'&&r&&r.infoAt&&!r.fav&&!r.follow&&!r.notes&&!r.photo&&!(r.works&&r.works.length))continue;idx.set(k,{key:k,spell:{},books:[]})}
 for(const e of idx.values()){const r=ENT[kind].map.get(e.key);e.rec=r||null;e.name=r&&r.name||Object.entries(e.spell).sort((a,b)=>b[1]-a[1])[0]?.[0]||e.key;
  const bs=e.books.map(id=>books.get(id)).filter(Boolean),rated=bs.filter(b=>b.rating>0);
  e.read=bs.filter(hasRead).length;e.avg=rated.length?rated.reduce((s,b)=>s+b.rating,0)/rated.length:0;
  e.pagesRead=bs.filter(hasRead).reduce((s,b)=>s+(b.pages||0),0);e.tbr=bs.filter(b=>b.status==='tbr').length}
 entMemo[kind]={books,recs:ENT[kind].map,idx};
 return idx;
}
const initials=n=>String(n).split(/\s+/).filter(w=>/^[\p{L}\p{N}]/u.test(w)).map(w=>w[0]).filter((c,i,a)=>i===0||i===a.length-1).join('').toUpperCase().slice(0,2)||'?';
const avHTML=(kind,e,big)=>`<div class="av${kind==='publishers'?' pub':''}${big?' big':''}" style="--c:${CLOTH[hash(e.key)%CLOTH.length]}">${esc(initials(e.name))}${e.rec&&e.rec.photo?`<img src="/_blob/${esc(e.rec.photo)}" alt="" loading="lazy" data-fb>`:''}</div>`;
function renderEnt(){
 const kind=entKind,E=ENT[kind],idx=[...entIndex(kind).values()];
 $('entH').textContent=E.Many;$('entNew').textContent='New '+E.one;$('entNew').hidden=!canEdit;
 const q=$('entQ').value.trim().toLowerCase(),show=$('entShow').value,sort=$('entSort').value;
 let list=idx.filter(e=>!q||[e.name,...Object.keys(e.spell),e.rec&&Object.values(e.rec).join(' ')].join(' ').toLowerCase().includes(q));
 if(show==='fav')list=list.filter(e=>e.rec&&e.rec.fav);else if(show==='fol')list=list.filter(e=>e.rec&&e.rec.follow);else if(show==='rec')list=list.filter(e=>e.rec);else if(show==='none')list=list.filter(e=>!e.books.length);
 const by={books:(a,b)=>b.books.length-a.books.length||a.name.localeCompare(b.name),name:(a,b)=>(kind==='authors'?(a.name.split(' ').pop()||'').localeCompare(b.name.split(' ').pop()||''):0)||a.name.localeCompare(b.name),
  rating:(a,b)=>(b.avg||-1)-(a.avg||-1)||b.books.length-a.books.length,read:(a,b)=>b.read-a.read||b.pagesRead-a.pagesRead};
 list.sort((a,b)=>((b.rec&&b.rec.fav)?1:0)-((a.rec&&a.rec.fav)?1:0)||by[sort](a,b));
 const recs=idx.filter(e=>e.rec).length;
 $('entSub').textContent=`${idx.length} ${idx.length===1?E.one:E.Many.toLowerCase()} · ${recs} with a record`;
 $('entGrid').innerHTML=list.length?list.map(e=>{const r=e.rec||{};
  const sub=kind==='authors'?[r.born?(r.born+(r.died?'–'+r.died:'')):'',r.from].filter(Boolean).join(' · '):[r.founded?'Founded '+r.founded:'',r.basedIn].filter(Boolean).join(' · ');
  const covers=e.books.slice(0,6).map(id=>coverHTML(books.get(id))).join('');
  return `<button type="button" class="ec" data-key="${esc(e.key)}">${avHTML(kind,e)}<div><div class="nm">${esc(e.name)}</div>
   <div class="mt">${e.books.length} book${e.books.length===1?'':'s'}${e.read?` · ${e.read} read`:''}${e.avg?` · ${e.avg.toFixed(2)} ★`:''}</div>${sub?`<div class="mt">${esc(sub)}</div>`:''}
   ${covers?`<div class="strip">${covers}</div>`:''}</div>${r.fav?'<span class="fav" aria-label="Favourite">★</span>':''}${r.follow?'<span class="folpill">Following</span>':''}</button>`}).join('')
  :`<div class="topempty">${idx.length?'Nobody matches.':`No ${E.Many.toLowerCase()} yet. They appear here as soon as a book names them.`}</div>`;
}
const dlDrawn={};
function drawEntLists(){dlDrawn.q=0;const ai=entIndex('authors'),pi=entIndex('publishers');
 if(ai!==dlDrawn.a){dlDrawn.a=ai;$('authorList').innerHTML=[...ai.values()].map(e=>`<option value="${esc(e.name)}">`).join('')}
 if(pi!==dlDrawn.p){dlDrawn.p=pi;$('pubList').innerHTML=[...pi.values()].map(e=>`<option value="${esc(e.name)}">`).join('')}}
function renderEntAll(){
 const page=location.hash==='#authors'||location.hash==='#publishers';
 if(page)renderEnt();
 if(entOpen&&$('ent').classList.contains('on')){renderEntBooks();renderWorks()}
 autoAuthors();
 // the editor's author and publisher suggestions: when the page is idle (they're only needed in the editor)
 if(!dlDrawn.q)dlDrawn.q=(window.requestIdleCallback||setTimeout)(drawEntLists,{timeout:2000});
}
['entQ','entSort','entShow'].forEach(k=>$(k).addEventListener('input',renderEnt));
$('entGrid').addEventListener('click',e=>{const c=e.target.closest('.ec');if(c)openEnt(entKind,c.dataset.key)});
// --- the record dialog
let entPhoto='',entFavV=false;
function openEnt(kind,key,draftName){
 entKind=kind;const idx=entIndex(kind),e=key?idx.get(key):null,r=e&&e.rec||{};
 entOpen={kind,key:e?e.key:null,origName:e?e.name:''};
 const E=ENT[kind];$('entKindLbl').textContent=E.One;
 $('entName').value=e?e.name:(draftName||'');entPhoto=r.photo||'';entFavV=!!r.fav;
 $('entFields').innerHTML=ENT_FIELDS[kind].map(([k,l,t,ph])=>`<div class="${t==='textarea'?'full':''}"><label for="ef-${k}">${l}</label>${t==='textarea'?`<textarea id="ef-${k}" placeholder="${esc(ph||'')}"></textarea>`:`<input id="ef-${k}" type="${t==='number'?'number':'text'}"${t==='number'?' inputmode="numeric"':t==='url'?' inputmode="url"':''} placeholder="${esc(ph||'')}" autocomplete="off">`}</div>`).join('')
  +((r.website&&/^https:\/\//.test(r.website))||r.wiki?`<div class="full elinks">${r.website&&/^https:\/\//.test(r.website)?`<a href="${esc(r.website)}" target="_blank" rel="noopener">Open website ↗</a>`:''}${r.wiki?`<a href="${esc(r.wiki)}" target="_blank" rel="noopener">Wikipedia ↗</a>`:''}</div>`:'')
  +(kind==='authors'&&r.infoAt&&r.infoSrc&&r.infoSrc!=='none'?`<div class="full hint">Details filled in automatically from ${esc(r.infoSrc)}. Edit anything that’s wrong — your changes are kept.</div>`:'');
 for(const [k] of ENT_FIELDS[kind])$('ef-'+k).value=r[k]??'';
 $('entForm').querySelectorAll('input,textarea').forEach(el=>{if(el.type!=='file'&&el.type!=='checkbox')el.readOnly=!canEdit});
 ['entSave','entDel','entAddBook'].forEach(id=>$(id).hidden=!canEdit);$('entDel').hidden=!canEdit||!e||!e.rec;
 $('entPhotoLbl').style.display=canEdit&&assets?'':'none';$('entPhotoTxt').textContent=kind==='authors'?'Add photo':'Add logo';
 $('entAI').hidden=!canEdit||!(sampleOK||mcpNS||desk);$('entMsg').textContent='';$('entRename').hidden=true;
 drawEntHead();renderEntBooks();wFilter='all';renderWorks(true);
 $('ent').classList.add('on');setTimeout(()=>(e?$('entClose'):$('entName')).focus(),30);
}
function drawEntHead(){
 const k=entOpen.kind,name=$('entName').value||'?';
 $('entAv').outerHTML=avHTML(k,{key:entOpen.key||entKey(name),name,rec:{photo:entPhoto}},true).replace('<div class="av','<div id="entAv" class="av');
 $('entPhotoRm').hidden=!entPhoto||!canEdit;
 {const r=ENT.authors.map.get(entOpen.key||entKey(name)),on=k==='authors'&&!!(r&&r.follow);
  $('entFol').hidden=k!=='authors'||!canEdit;$('entFol').setAttribute('aria-pressed',on);$('entFol').textContent=on?'✓ Following':'＋ Follow'}
 $('entFav').setAttribute('aria-pressed',entFavV);$('entFav').textContent=(entFavV?'★':'☆')+' Favourite';$('entFav').hidden=!canEdit&&!entFavV;
}
function renderEntBooks(){
 const {kind,key}=entOpen,e=key&&entIndex(kind).get(key),ids=e?e.books:[];
 const bs=ids.map(id=>({id,...books.get(id)})).filter(b=>b.title).sort((a,b)=>(a.year||9999)-(b.year||9999)||a.title.localeCompare(b.title));
 const st=[[bs.length,'in your library'],[bs.filter(b=>b.status==='read').length,'read'],[e&&e.avg?e.avg.toFixed(2)+' ★':'—','average rating'],
  [(e?e.pagesRead:0).toLocaleString(),'pages read'],[bs.filter(b=>b.status==='tbr').length,'to be read']];
 $('entStats').innerHTML=st.map(([v,l])=>`<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
 $('entBooks').innerHTML=bs.length?bs.map(b=>`<button type="button" class="eb" data-id="${esc(b.id)}">${coverHTML(b)}<span class="t">${esc(b.title)}</span>
   <span class="a">${esc([b.year,STATUS[b.status]].filter(Boolean).join(' · '))}</span>${b.rating?`<span class="stars"><span class="srow" style="--s:12px">${starRow(b.rating)}</span><b>${fmtR(b.rating)}</b></span>`:''}</button>`).join('')
  :'<p class="hint">No books by this name in your library yet.</p>';
 // a changed name offers to fix the books too
 const nk=entKey($('entName').value);
 if(entOpen.key&&nk!==entOpen.key&&bs.length){$('entRename').hidden=false;$('entRenameTxt').textContent=`Also change the ${ENT[kind].one} on ${bs.length} book${bs.length>1?'s':''} to “${$('entName').value.trim()}”`}
 else if(entOpen.key&&$('entName').value.trim()!==entOpen.origName&&bs.length&&nk===entOpen.key){$('entRename').hidden=false;$('entRenameTxt').textContent=`Also update the spelling on ${bs.length} book${bs.length>1?'s':''}`}
 else $('entRename').hidden=true;
}
$('entName').addEventListener('input',()=>{drawEntHead();renderEntBooks()});
$('entFav').onclick=()=>{if(!canEdit)return;entFavV=!entFavV;drawEntHead()};
// following saves straight away: it's a choice about Discover, not part of the record you're editing
$('entFol').onclick=async()=>{if(!canEdit||!entOpen||entOpen.kind!=='authors')return;const name=($('entName').value||entOpen.origName||'').trim();if(!name)return;
 const key=entOpen.key||entKey(name),cur=ENT.authors.map.get(key)||{name},on=!cur.follow;
 $('entFol').disabled=true;
 try{await entPut('authors',key,cleanEnt('authors',{...cur,name:cur.name||name,follow:on}));if(!entOpen.key&&entOpen)entOpen.key=key;drawEntHead();
  toast(on?`Following ${name}. Their new books appear in Discover.`:`Stopped following ${name}.`);if(on)discFollow({key,name})}
 catch(e){toast('Could not save that.')}finally{$('entFol').disabled=false}};
$('entPhoto').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f||!assets)return;$('entMsg').textContent='Uploading…';
 try{entPhoto=(await assets.upload(await toCoverBlob(f),{type:'image/jpeg'})).id;drawEntHead();$('entMsg').textContent='Added. Save to keep it.'}catch(err){$('entMsg').textContent='The image could not be uploaded.'}});
$('entPhotoRm').onclick=()=>{entPhoto='';drawEntHead()};
$('entBooks').addEventListener('click',e=>{const b=e.target.closest('.eb');if(!b)return;closeEnt();openBook(b.dataset.id)});
const closeEnt=()=>{$('ent').classList.remove('on');entOpen=null};
$('entClose').onclick=closeEnt;
$('ent').addEventListener('click',e=>{if(e.target===$('ent'))closeEnt()});
$('entAddBook').onclick=()=>{const {kind}=entOpen,name=$('entName').value.trim();closeEnt();openBook();$(kind==='authors'?'author':'publisher').value=name;$('title').focus()};
// rewrite the name inside each book's author/publisher field
function renameIn(kind,b,oldKey,newName){
 if(kind==='publishers')return {...b,publisher:newName};
 const parts=splitAuthors(b.author),seen=new Set();
 return {...b,author:parts.map(p=>entKey(p)===oldKey?newName:p).filter(p=>{const k=entKey(p);if(seen.has(k))return false;seen.add(k);return true}).join(', ')};
}
$('entForm').addEventListener('submit',async ev=>{
 ev.preventDefault();if(!canEdit||!entOpen)return;
 const {kind,key:oldKey}=entOpen,name=$('entName').value.trim();if(!name)return;
 const cur=ENT[kind].map.get(oldKey||entKey(name))||{};
 const newKey=entKey(name),raw={name,photo:entPhoto,fav:entFavV,follow:cur.follow,works:cur.works,worksAt:cur.worksAt,worksMore:cur.worksMore,worksSrc:cur.worksSrc,infoAt:cur.infoAt,infoSrc:cur.infoSrc,wiki:cur.wiki};for(const [k] of ENT_FIELDS[kind])raw[k]=$('ef-'+k).value;
 const target=ENT[kind].map.get(newKey);let rec=cleanEnt(kind,raw);
 if(oldKey&&newKey!==oldKey&&target){for(const k in target)if(!rec[k]&&target[k])rec[k]=target[k]} // merging into an existing record keeps its details
 $('entSave').disabled=true;$('entMsg').textContent='Saving…';
 try{
  if(oldKey&&!$('entRename').hidden&&$('entRenameBooks').checked){
   const ids=entIndex(kind).get(oldKey)?.books||[];let n=0;
   for(const id of ids){const b=books.get(id);if(!b)continue;await put(id,clean(renameIn(kind,b,oldKey,name)));n++;$('entMsg').textContent=`Updating books… ${n} of ${ids.length}`;if(col)await new Promise(r=>setTimeout(r,120))}
  }
  await entPut(kind,newKey,rec);
  if(oldKey&&newKey!==oldKey&&ENT[kind].map.has(oldKey))await entDrop(kind,oldKey);
  closeEnt();toast(`Saved ${name}.`);
 }catch(e){$('entMsg').textContent=e&&e.code==='quota_exceeded'?'Storage is full.':'Could not save. Please try again.'}
 finally{$('entSave').disabled=false}
});
$('entDel').onclick=async()=>{const {kind,key}=entOpen,old=ENT[kind].map.get(key);if(!old)return;
 try{await entDrop(kind,key);closeEnt();toast(`Deleted the record for ${old.name}. Their books are untouched.`,()=>entPut(kind,key,old))}catch(e){$('entMsg').textContent='Could not delete.'}};
$('entNew').onclick=()=>openEnt(entKind,null);
document.querySelectorAll('[data-entopen]').forEach(b=>b.addEventListener('click',()=>{
 const kind=b.dataset.entopen,v=$(kind==='authors'?'author':'publisher').value.trim();if(!v){$(kind==='authors'?'author':'publisher').focus();return}
 const first=kind==='authors'?splitAuthors(v)[0]:v,k=entKey(first);openEnt(kind,entIndex(kind).has(k)?k:null,first)}));
// ---- bibliography: every work available in English, matched against the library
let wFilter='all',wView='covers';try{wView=localStorage.getItem(LS+'-wview')||'covers'}catch(e){}
const worksBusy=new Set();
const normTC=new Map();
const normT=t=>{const k=String(t||'');let r=normTC.get(k);if(r===undefined){r=normT0(k);if(normTC.size>50000)normTC.clear();normTC.set(k,r)}return r};
const normT0=t=>String(t||'').toLowerCase().replace(/[‘’']/g,'').split(/\s*[:(]\s*/)[0].replace(/^(the|a|an)\s+/,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function worksMatch(e){ // title -> book id, for this author's books
 const m=new Map();for(const id of (e&&e.books)||[]){const b=books.get(id);if(b)m.set(normT(b.title),id)}return m;
}
function renderWorks(opening){
 if(!entOpen)return;const {kind,key}=entOpen;
 $('worksSec').hidden=kind!=='authors';if(kind!=='authors')return;
 const name=$('entName').value.trim()||entOpen.origName,k=key||entKey(name),rec=ENT.authors.map.get(k),e=entIndex('authors').get(k);
 document.querySelectorAll('#worksSeg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.w===wFilter));
 document.querySelectorAll('#worksView button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.wv===wView));
 const busy=worksBusy.has(k);
 if(!rec||!rec.works){
  $('worksSeg').hidden=true;$('worksView').hidden=true;$('worksSub').textContent='';
  $('worksBody').innerHTML=busy?`<div class="wload">${mcpNS?'Pulling their books from Open Library…':'Claude is compiling their bibliography — this can take a few seconds…'}</div>`
   :(sampleOK||mcpNS)?`<div class="wload"><span>See everything ${esc(name||'they')} wrote that’s available in English, and what you’ve read.</span><button type="button" class="pri" data-wlook>Look up their works</button></div>`
   :'<div class="wload">Bibliography lookups need Claude, which isn’t available in this view.</div>';
  if(opening&&!busy&&(sampleOK||mcpNS)&&name&&e&&e.books.length)lookupWorks(k,name);
  return;
 }
 $('worksSeg').hidden=false;$('worksView').hidden=false;
 const have=worksMatch(e),ws=rec.works.map(w=>({...w,id:have.get(normT(w.t))||null}));
 const owned=ws.filter(w=>w.id),read=owned.filter(w=>books.get(w.id).status==='read');
 const when=rec.worksAt?new Date(rec.worksAt).toLocaleDateString(I18N.locale,{month:'short',day:'numeric',year:'numeric'}):'';
 $('worksSub').innerHTML=`${ws.length} work${ws.length===1?'':'s'}${rec.worksMore?' (their best-known; they wrote more)':''} · ${owned.length} in your library · ${read.length} read
  <div class="wbar"><i style="width:${ws.length?(read.length/ws.length*100).toFixed(1):0}%"></i></div>
  ${rec.worksSrc==='Open Library'||rec.worksSrc==='Google Books'?`<span class="live">Live</span>From ${esc(rec.worksSrc)}${when?', '+esc(when):''}${sampleOK?' — Claude sorted them by kind and series.':'.'}`:`Compiled by Claude${when?' on '+esc(when):''} from what it knows — it can miss very recent or obscure titles.`} ${canEdit?'<button type="button" class="lnk" data-wlook>Look up again</button>':''}${bibLine(k,name,ws)}`;
 bibCovers(k,name,ws);
 const shown=ws.filter(w=>wFilter==='all'||(wFilter==='have'?w.id:!w.id));
 const groups=Object.keys(WKINDS).map(k2=>[k2,shown.filter(w=>w.k===k2).sort((a,b)=>(a.y||9999)-(b.y||9999)||a.t.localeCompare(b.t))]).filter(g=>g[1].length);
 if(groups.length&&wView==='covers'){
  // a shelf of covers: your own cover when you have the book, a drawn one when you don't
  $('worksBody').innerHTML=groups.map(([k2,list])=>`<div class="wgroup"><h4>${WKINDS[k2]} · ${list.length}</h4><div class="wgrid">${list.map(w=>{
   const b=w.id&&books.get(w.id),p=b?pct(b):0,showP=b&&(b.status==='reading'||(p>0&&p<100&&b.status!=='read'));
   const ser=w.s?w.s+(w.n?' #'+w.n:''):'';
   return `<div class="wc${b?' have':' missing'}" data-t="${esc(w.t)}" data-y="${w.y||''}" data-p="${w.p||''}" data-i="${esc(w.i||'')}"${b?` data-id="${esc(w.id)}"`:''}>
    <button type="button" class="wcv"${b?' data-open':''} aria-label="${esc(w.t+(w.y?', '+w.y:'')+(b?', '+STATUS[b.status]:', not in your library'))}"${b?'':' tabindex="-1"'}>${coverHTML(b?{...b}:{title:w.t,author:name})}${showP?`<span class="pct">${Math.round(p)}%</span>`:''}${b&&b.status==='read'?'<span class="wdone" aria-hidden="true">✓</span>':''}</button>
    <div class="wct">${esc(w.t)}</div><div class="wcy">${[w.y,ser,w.p?w.p+' pp':''].filter(Boolean).map(esc).join(' · ')||'&nbsp;'}</div>
    ${b?`<div class="wcs"><span class="pill ${esc(b.status)}">${esc(STATUS[b.status])}</span>${b.rating?`<span class="stars"><span class="srow" style="--s:11px">${starRow(b.rating)}</span></span>`:''}</div>`
     :canEdit?`<select class="wcadd" data-wsel aria-label="Add ${esc(w.t)} to your library"><option value="">+ Add…</option><option value="tbr">To be read</option><option value="interested">Interested</option><option value="unread">On my shelf</option><option value="read">I’ve read it</option></select>`:''}
   </div>`}).join('')}</div></div>`).join('');
  return;
 }
 $('worksBody').innerHTML=groups.length?groups.map(([k2,list])=>`<div class="wgroup"><h4>${WKINDS[k2]} · ${list.length}</h4><ul class="wl">${list.map(w=>{
   const b=w.id&&books.get(w.id);
   const sub=[w.s?w.s+(w.n?' #'+w.n:''):'',w.o?'Originally “'+w.o+'”'+(w.e&&w.e!==w.y?', in English '+w.e:''):''].filter(Boolean).join(' · ');
   return `<li class="wi${b?' have':''}" data-t="${esc(w.t)}" data-y="${w.y||''}" data-p="${w.p||''}" data-i="${esc(w.i||'')}"${b?` data-id="${esc(w.id)}"`:''}><span class="y">${w.y||'—'}</span>
    <div><div class="wt"${b?' data-open':''}>${esc(w.t)}</div>${sub?`<div class="ws">${esc(sub)}</div>`:''}</div>
    <div class="wops">${b?`<span class="pill ${esc(b.status)}">${esc(STATUS[b.status])}</span>${b.rating?`<span class="stars"><span class="srow" style="--s:12px">${starRow(b.rating)}</span></span>`:''}`
     :canEdit?'<button type="button" data-wadd="tbr">+ TBR</button><button type="button" data-wadd="interested">+ Interested</button><button type="button" data-wadd="read">Read it</button>':''}</div></li>`}).join('')}</ul></div>`).join('')
  :`<p class="hint">${wFilter==='have'?'None of their works are in your library yet.':'You have everything on the list!'}</p>`;
}
// covers for works you don't own yet: downloaded into the cover library (desktop app only — the page itself can't load web images)
const bibTried=new Set();let bibRun=null,bibLeft=0;
function bibNeed(name,ws){return ws.filter(w=>!w.id&&!COVERS.has(coverKey(w.t,name))&&!bibTried.has(coverKey(w.t,name)))}
function bibLine(k,name,ws){
 const lack=ws.filter(w=>!w.id&&!COVERS.has(coverKey(w.t,name))).length;if(!lack)return '';
 if(bibRun===k&&bibLeft)return `<div class="hint bibline">Downloading covers for books you don’t have yet… ${bibLeft} to go</div>`;
 if(!canDownload())return `<div class="hint bibline">${lack} of these show a drawn cover. Real covers for books you don’t own yet download automatically when the library runs as an installed desktop app.</div>`;
 return '';
}
async function bibCovers(k,name,ws){
 if(bibRun||!canDownload()||!assets||!canEdit||wView!=='covers')return;
 let todo=bibNeed(name,ws);if(!todo.length)return;
 bibRun=k;
 try{if(await needFullAccess()!=='granted')return;
 while(todo.length&&entOpen&&(entOpen.key||entKey($('entName').value))===k){
  const w=todo[0],ck=coverKey(w.t,name);bibTried.add(ck);bibLeft=todo.length;renderWorks();
  try{const f=await findCover({title:w.t,author:name,isbn:w.i});
   if(f){const up=await assets.upload(await toCoverBlob(f.blob),{type:'image/jpeg'});
    await coverPut(ck,{t:w.t,a:name,isbn:isbnOK(w.i)||'',asset:up.id,src:f.src.replace(/ \(ISBN\)/,''),at:new Date().toISOString()})}}
  catch(e){if(e&&e.code==='quota_or_state')break;if(/ENOENT|spawn|EPERM/i.test(String(e&&e.message||'')))break}
  todo=bibNeed(name,ws);
 }}finally{bibRun=null;bibLeft=0;if(entOpen)renderWorks()}
}
// live bibliography: Open Library's English-language works, fetched through Parallel
const JUNK=/\b(study guide|summary of|sparknotes|cliffs ?notes|analysis of|workbook|quicklet|trivia|book club|conversation starters|novel units|lesson plans?|coloring|calendar)\b/i;
function kindGuess(subj){const s=subj.join(' | ').toLowerCase();
 return /short stor/.test(s)?'collection':/\bpoe(try|ms)\b/.test(s)?'poetry':/\bdrama\b|\bplays?\b/.test(s)?'play':/juvenile|children/.test(s)?'children':/novella/.test(s)?'novella'
  :/fiction|novel/.test(s)?'novel':/biograph|history|essays|criticism|philosophy|memoir|nonfiction|non-fiction|politic|science\b/.test(s)?'nonfiction':'novel'}
async function netWorks(name,s){
 const enc=encodeURIComponent(name);
 const url=`https://openlibrary.org/search.json?author=${enc}&language=eng&sort=editions&limit=150&fields=title,subtitle,first_publish_year,number_of_pages_median,subject,author_name,author_key,edition_count,${OL_ED}`;
 const r=await netCall('web_fetch',{url,wait:NET_WAIT*2,objective:`Return the raw JSON search results listing books by ${name}`});
 const text=textOf(r),j=jsonIn(text,'docs');
 const ak=entKey(name),last=nrm(name).split(/\s+/).pop();
 let list=[];
 if(j){const seen=new Map();
  for(const d of byAuthor(j.docs||[],name,ownTitles(ak),authorKeys(j.docs||[],name,ownTitles(ak))||[])){const au=d.author_name||[];if(!au.length||!(entKey(au[0])===ak||(au.length<=2&&au.some(a=>entKey(a)===ak))||(nrm(au[0]).endsWith(' '+last)&&au.length===1)))continue;
   const t=strip(d.title);if(!t||JUNK.test(t+' '+(d.subtitle||'')))continue;const nk=normT(t);
   const isbns=olISBNs(d);
   const w={title:t,year:yr(d.first_publish_year),pages:num(d.number_of_pages_median)||null,isbn:isbns.find(x=>x.length===13)||isbns[0]||'',kind:kindGuess(d.subject||[]),ed:d.edition_count||0};
   const prev=seen.get(nk);if(!prev||(w.year&&(!prev.year||w.year<prev.year))){if(prev){w.ed+=prev.ed;w.pages=w.pages||prev.pages;w.isbn=w.isbn||prev.isbn}seen.set(nk,w)}}
  list=[...seen.values()];
 } else if(s&&text.trim()){ // the fetch came back as page text: have Claude read it
  const p=`This text is Open Library's list of English-language books by ${name}. Extract the books. Answer with JSON only: {"works":[{"title":string,"year":number,"pages":number}]}.\n\n${text.slice(0,16000)}`;
  try{const rr=typeof s.json==='function'?await s.json(p,{modelTier:'quick'}):JSON.parse((t=>t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))((await s(p,{modelTier:'quick'})).text));
   list=((rr&&rr.works)||[]).filter(w=>w&&w.title&&!JUNK.test(w.title)).map(w=>({title:strip(w.title),year:yr(w.year),pages:num(w.pages)||null,isbn:'',kind:'novel'}))}catch(e){}
 }
 let src='Open Library';
 if(!list.length){try{list=await gbWorks(name);src='Google Books'}catch(e){}}
 if(!list.length)throw {code:'empty'};
 // Claude sorts the live list into kinds and series, and drops anything that isn't really their book (box sets, other authors)
 if(s&&list.length){
  const p=`Here are English-language books listed by Open Library for the author ${name}:\n${list.map((w,i)=>`${i}: ${w.title}${w.year?' ('+w.year+')':''}`).join('\n')}\n\nFor each, give its kind and series. Mark "drop": true for box sets, omnibus bundles, excerpts, duplicates under another title, or books not actually written by ${name}. Do not add books that are not listed.
Answer with JSON only: {"items":[{"i":number,"kind":"novel"|"novella"|"collection"|"poetry"|"play"|"nonfiction"|"children"|"other","series":string,"seriesNumber":number,"drop":boolean}]}`;
  try{const rr=typeof s.json==='function'?await s.json(p,{modelTier:'quick'}):JSON.parse((t=>t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))((await s(p,{modelTier:'quick'})).text));
   const by=new Map(((rr&&rr.items)||[]).map(x=>[+x.i,x]));
   list=list.map((w,i)=>{const x=by.get(i);if(!x)return w;if(x.drop)return null;return {...w,kind:WKINDS[x.kind]?x.kind:w.kind,series:strip(x.series||''),seriesNumber:Number(x.seriesNumber)>0?Number(x.seriesNumber):0}}).filter(Boolean);
  }catch(e){}
 }
 const out=list.sort((a,b)=>(a.year||9999)-(b.year||9999)).slice(0,200);out.src=src;return out;
}
// an author's books from Google Books, which lists many self-published and small-press titles Open Library doesn't
const GB_AUTH=new Map();
async function gbAuthorBooks(q){
 const url=`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent('inauthor:"'+q+'"')}&maxResults=40&printType=books&fields=items(volumeInfo(title,subtitle,authors,publishedDate,pageCount,categories,industryIdentifiers,language))`;
 const j=jsonIn(textOf(await webGet(url,`Return the raw JSON list of books by the author ${q}`)),'items');
 return ((j&&j.items)||[]).map(it=>it.volumeInfo||{}).filter(v=>v.title&&(v.authors||[]).length);
}
async function gbWorks(name){
 const ak=entKey(name),words=nrm(name).split(/\s+/).filter(Boolean);
 const vols=GB_AUTH.get(ak)||await gbAuthorBooks(name);
 const seen=new Map();
 for(const v of vols){if(!(v.authors||[]).some(a=>entKey(a)===ak||words.every(w=>nrm(a).includes(w))))continue;
  const t=strip(v.title);if(!t||JUNK.test(t+' '+(v.subtitle||'')))continue;const nk=normT(t);
  const ids=(v.industryIdentifiers||[]).map(x=>isbnOK(x.identifier)).filter(Boolean);
  const w={title:t,year:yearOf(v.publishedDate),pages:num(v.pageCount)||null,isbn:ids.find(x=>x.length===13)||ids[0]||'',kind:kindGuess(v.categories||[])};
  const prev=seen.get(nk);if(!prev||(w.year&&(!prev.year||w.year<prev.year)))seen.set(nk,{...prev,...w,pages:w.pages||prev&&prev.pages,isbn:w.isbn||prev&&prev.isbn})}
 return [...seen.values()];
}
async function lookupWorks(k,name){
 if(worksBusy.has(k))return;const s=sampleOK?await claude.use('sample'):null;if(!s&&!mcpNS)return;
 worksBusy.add(k);renderWorks();
 let works=null,src='',more=false,msg='';
 if(mcpNS){try{works=await netWorks(name,s);src=works.src||'Open Library'}catch(e){msg=e&&e.code==='empty'?`Open Library and Google Books had no English-language books listed for ${name}.`:netErr(e);if(s)msg+=' Used Claude’s knowledge instead.'}}
 if(!works&&s){
  const e=entIndex('authors').get(k),titles=((e&&e.books)||[]).map(id=>books.get(id)?.title).filter(Boolean).slice(0,10);
  const prompt=`List the published books by the author ${name}${titles.length?` (the author of ${titles.join('; ')})`:''} that are available in English — written in English or published in English translation.
Include novels, novellas, short-story collections, poetry collections, plays, non-fiction books and children's books. Leave out individual short stories, essays, articles, and anthologies they only edited (unless famous). Use each book's English title.
Answer with JSON only: {"known":boolean,"more":boolean,"works":[{"title":string,"year":number (first published, any language),"englishYear":number (first English edition if translated, else 0),"kind":"novel"|"novella"|"collection"|"poetry"|"play"|"nonfiction"|"children"|"other","series":string (or ""),"seriesNumber":number (or 0),"originalTitle":string (only if translated, else "")}]}
List works in order of year. Include at most 150; if they wrote more, include the best-known and set "more": true. Only include books you are confident exist. Set "known": false if you don't recognise this author.`;
  try{let r;if(typeof s.json==='function')r=await s.json(prompt,{modelTier:'default'});else{const t=(await s(prompt,{modelTier:'default'})).text;r=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}
   if(r&&r.known!==false&&Array.isArray(r.works)&&r.works.length){works=r.works;more=!!r.more;src='Claude'}
   else msg=(msg?msg.replace(' Used Claude’s knowledge instead.','')+' ':'')+`Claude doesn’t know enough about ${name} to list their works.`;
  }catch(err){msg=err&&err.code==='rate_limited'?'Too many lookups — wait a minute and try again.':err&&err.code==='not_granted'?msg:'The lookup did not work this time.'}
 }
 if(works){const base=ENT.authors.map.get(k)||{name};const rec={...base,name:base.name||name,works,worksAt:new Date().toISOString(),worksMore:more,worksSrc:src};
  if(canEdit){try{await entPut('authors',k,cleanEnt('authors',rec))}catch(err){ENT.authors.map.set(k,cleanEnt('authors',rec));msg='Couldn’t save the list, so it will need looking up again next time.'}}
  else ENT.authors.map.set(k,cleanEnt('authors',rec));}
 worksBusy.delete(k);
 if(entOpen&&(entOpen.key||entKey($('entName').value))===k){renderWorks();if(msg)$('worksBody').insertAdjacentHTML('afterbegin',`<p class="hint">${esc(msg)}</p>`)}
}
async function addWork(li,status,name,ctl){
 const b=clean({title:li.dataset.t,author:name,year:li.dataset.y,pages:li.dataset.p,isbn:li.dataset.i,status});
 if(status==='tbr')b.queue=endOfQueue();
 if(ctl)ctl.disabled=true;
 try{await put(newId(),b);toast(status==='read'?`Marked “${b.title}” as read.`:`Added “${b.title}” to ${status==='tbr'?'your TBR':status==='interested'?'Interested':'your shelf'}.`)}
 catch(e){toast('Could not add it.');if(ctl)ctl.disabled=false}
}
$('worksSec').addEventListener('change',ev=>{const sel=ev.target.closest('[data-wsel]');if(!sel||!sel.value||!entOpen||!canEdit)return;
 addWork(sel.closest('.wc'),sel.value,$('entName').value.trim()||entOpen.origName,sel)});
$('worksSec').addEventListener('click',async ev=>{
 if(!entOpen)return;const k=entOpen.key||entKey($('entName').value),name=$('entName').value.trim()||entOpen.origName;
 if(ev.target.closest('[data-wlook]')){lookupWorks(k,name);return}
 const seg=ev.target.closest('[data-w]');if(seg){wFilter=seg.dataset.w;renderWorks();return}
 const vw=ev.target.closest('[data-wv]');if(vw){wView=vw.dataset.wv;try{localStorage.setItem(LS+'-wview',wView)}catch(e){}renderWorks();return}
 const li=ev.target.closest('.wi,.wc');if(!li)return;
 if(ev.target.closest('[data-open]')&&li.dataset.id){const id=li.dataset.id;closeEnt();openBook(id);return}
 const add=ev.target.closest('[data-wadd]');
 if(add&&canEdit){const status=add.dataset.wadd;
  addWork(li,status,name,add)}
});

let sampleOK=false;
/* ---------- author details, filled in automatically ----------
   Sources: Wikipedia's summary (directly in the desktop app, else through Parallel), read by Claude;
   Claude's own knowledge when Wikipedia has nothing. Only blank fields are ever filled. */
const WRITERISH=/\b(writer|author|novelist|poet|playwright|dramatist|essayist|journalist|historian|biographer|illustrator|cartoonist|screenwriter|philosopher|critic|scholar|memoirist|columnist|scientist|translator|lyricist|storyteller)\b/i;
async function wikiFetch(title){
 const url=`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g,'_'))}?redirect=true`;
 let text='';
 if(desk){try{const r=await curl([url],15000);if(r.code===0)text=r.out}catch(e){}}
 if(!text&&mcpNS){try{text=textOf(await netCall('web_fetch',{url,objective:`Return the raw JSON summary of the Wikipedia article "${title}"`}))}catch(e){if(e&&(e.code==='rate_limited'))throw e}}
 if(!text)return null;
 let j=jsonIn(text,'extract');if(!j)j=jsonIn(text,'title');
 if(j&&j.extract)return j;
 // came back as page text rather than JSON
 return text.length>200&&!/may refer to|404|not found/i.test(text.slice(0,400))?{extract:text.slice(0,4000),title,raw:true}:null;
}
async function wikiFor(name,titles){
 for(const t of [name,name+' (writer)',name+' (author)',name+' (novelist)']){
  let j=null;try{j=await wikiFetch(t)}catch(e){throw e}
  if(!j||j.type==='disambiguation'||/may refer to/i.test(j.extract||''))continue;
  const hay=(j.description||'')+' '+(j.extract||'').slice(0,600);
  const nl=nrm(name).split(/\s+/).pop();
  if(!nrm(hay).includes(nl))continue;
  if(WRITERISH.test(hay)||titles.some(x=>x&&nrm(j.extract||'').includes(normT(x))))return j;
 }
 return null;
}
const quickJSON=async(s,p,tier='quick')=>typeof s.json==='function'?await s.json(p,{modelTier:tier}):(t=>JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1)))((await s(p,{modelTier:tier})).text);
// born/died straight from the article's opening, for when Claude isn't available
function lifeYears(ex){const m=String(ex||'').match(/\(([^()]{0,160})\)/);if(!m)return {};const ys=(m[1].match(/\b(1[0-9]{3}|20[0-2][0-9])\b/g)||[]).map(Number);
 return /\bborn\b|\bb\.\s/i.test(m[1])?{born:ys[0]||null}:ys.length>=2?{born:ys[0],died:ys[ys.length-1]}:{}}
async function authorInfo(name,titles){
 const s=sampleOK?await claude.use('sample'):null;
 let wiki=null;try{wiki=await wikiFor(name,titles)}catch(e){if(e&&e.code==='rate_limited'&&!s)throw e}
 const pageURL=wiki&&!wiki.raw?(wiki.content_urls?.desktop?.page||`https://en.wikipedia.org/wiki/${encodeURIComponent(String(wiki.title||name).replace(/ /g,'_'))}`):'';
 const want='{"known":boolean,"born":number,"died":number,"from":string (where they are from: city/region, country),"knownFor":string (their 2-4 best-known books or series, comma-separated),"website":string (official https URL only if sure, else ""),"bio":string (2-3 plain sentences: who they are, what they write, why they matter)}';
 if(s){
  const p=wiki?`Here is the Wikipedia summary for the author ${name}${titles.length?` (in my library: ${titles.join('; ')})`:''}:\n\n${String(wiki.extract).slice(0,3500)}\n\nUsing it, plus what you reliably know, give reference details. Answer with JSON only: ${want}. Use 0 or "" for anything not confident. Set known false only if the summary is clearly about a different person than the author of those books.`
   :`Give reference details for the book author "${name}"${titles.length?` (the author of: ${titles.join('; ')})`:''}. Answer with JSON only: ${want}. Use 0 or "" for anything you are not confident about; set known false if you don't recognise this author.`;
  const r=await quickJSON(s,p);
  if(!r||r.known===false)return wiki?{fields:{bio:String(wiki.extract).split(/(?<=\.)\s+/).slice(0,3).join(' ')},src:'Wikipedia',wiki:pageURL}:null;
  return {fields:{born:r.born,died:r.died,from:r.from,known:r.knownFor,website:r.website,bio:r.bio},src:wiki?'Wikipedia':'Claude',wiki:pageURL};
 }
 if(wiki)return {fields:{...lifeYears(wiki.extract),bio:String(wiki.extract).split(/(?<=\.)\s+/).slice(0,3).join(' ')},src:'Wikipedia',wiki:pageURL};
 return null;
}
const cleanVal=(k,v)=>{if(v==null||v===''||String(v)==='0')return '';if(k==='website'&&!/^https:\/\//.test(v))return '';return String(v).trim().slice(0,3000)};
// background queue: every author named on a book, once each
const authTried=new Set();let authRun=false,authTimer=0,authLeft=0,authDone=0,authPause=0;
function autoAuthors(soon){clearTimeout(authTimer);authTimer=setTimeout(runAuthors,soon?50:1500)}
function authorsPending(){return [...entIndex('authors').values()].filter(e=>e.books.length&&!(e.rec&&e.rec.infoAt)&&!authTried.has(e.key))}
async function runAuthors(){
 if(authRun||!canEdit||!booted||!(sampleOK||mcpNS||desk))return;
 if(Date.now()<authPause){autoAuthors();return}
 authRun=true;
 try{for(let i=0;i<60;i++){
  let list=authorsPending();if(!list.length)break;
  const openK=entOpen&&entOpen.kind==='authors'&&entOpen.key;
  list.sort((a,b)=>(b.key===openK)-(a.key===openK)||b.books.length-a.books.length);
  authLeft=list.length;drawAuthStatus();
  const e=list[0];authTried.add(e.key);
  const titles=e.books.map(id=>books.get(id)?.title).filter(Boolean).slice(0,8);
  let info=null;
  try{info=await authorInfo(e.name,titles)}catch(err){if(err&&err.code==='rate_limited'){authTried.delete(e.key);authPause=Date.now()+90e3;break}continue} // other failures: try again next visit
  const cur=ENT.authors.map.get(e.key)||{name:e.name},rec={...cur,name:cur.name||e.name,infoAt:new Date().toISOString(),infoSrc:info?info.src:'none'};
  let n=0;
  if(info){for(const [k,v] of Object.entries(info.fields)){const val=cleanVal(k,v);if(val&&!String(rec[k]??'').trim()){rec[k]=val;n++}}
   if(info.wiki&&!rec.wiki)rec.wiki=info.wiki;}
  try{await entPut('authors',e.key,cleanEnt('authors',rec))}catch(err){break}
  authDone++;
  if(entOpen&&entOpen.kind==='authors'&&entOpen.key===e.key){ // the open dialog gets the new details in its blank fields
   for(const [k] of ENT_FIELDS.authors){const el=$('ef-'+k);if(el&&!el.value.trim()&&rec[k])el.value=rec[k]}
   if(n)$('entMsg').textContent=`Filled in ${n} detail${n>1?'s':''} from ${info.src}.`}
  await new Promise(r=>setTimeout(r,900));
 }}finally{authRun=false;authLeft=authorsPending().length;drawAuthStatus();if(authLeft&&Date.now()<authPause)autoAuthors()}
}
function drawAuthStatus(){const el=$('entAuto');if(!el)return;
 el.textContent=authRun&&authLeft?` · Filling in author details… ${authLeft} to go`:'';}
// "Look up details": runs the same lookup now and fills the blank fields for you to check
$('entAI').onclick=async()=>{
 const {kind}=entOpen,name=$('entName').value.trim();if(!name)return;
 const titles=(entOpen.key&&entIndex(kind).get(entOpen.key)?.books||[]).map(id=>books.get(id)?.title).filter(Boolean).slice(0,8);
 $('entAI').disabled=true;$('entMsg').textContent='Looking them up…';
 try{
  let info=null;
  if(kind==='authors')info=await authorInfo(name,titles);
  else{const s=await claude.use('sample');if(!s){$('entMsg').textContent='Lookups aren’t available here.';return}
   const r=await quickJSON(s,`Give reference details for the book publisher "${name}"${titles.length?` (publisher of: ${titles.join('; ')})`:''}. Answer with JSON only: {"known":boolean,"founded":number,"basedIn":string,"parent":string (parent company/group),"website":string (official https URL only if sure),"bio":string (2-3 sentences on what they publish)}. Use 0 or "" for anything you are not confident about; set known false if you don't recognise them.`);
   if(r&&r.known!==false)info={fields:r,src:'Claude'}}
  if(!info){$('entMsg').textContent=`Couldn’t find anything about this ${ENT[kind].one}.`;return}
  let n=0;for(const [k] of ENT_FIELDS[kind]){if(k==='notes')continue;const v=cleanVal(k,info.fields[k]);if(v&&!$('ef-'+k).value.trim()){$('ef-'+k).value=v;n++}}
  $('entMsg').textContent=n?`Filled ${n} field${n>1?'s':''} from ${info.src}. Check them, then save.`:'Nothing new to add.';
 }catch(e){$('entMsg').textContent=e&&e.code==='rate_limited'?'Too many lookups — wait a minute.':'The lookup did not work this time.'}
 finally{$('entAI').disabled=false}
};

