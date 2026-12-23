/* ---------- import covers: many images or ebooks, matched to books ---------- */
let covItems=[];
const normFile=n=>normT(n.replace(/\.[^.]+$/,'').replace(/[_.]+/g,' ').replace(/\b(cover|front|book|hi ?res|large|final|ebook)\b/gi,' ').replace(/\s*[\[(][^\])]*[\])]\s*/g,' '));
function matchBook(hint){
 // hint: {isbn, title, author, name}
 const all=[...books.entries()];
 if(hint.isbn){const hit=all.find(([,b])=>isbnOK(b.isbn)===hint.isbn);if(hit)return {id:hit[0],why:'ISBN '+hint.isbn}}
 if(hint.title){const t=normT(hint.title),ak=hint.author?entKey(splitAuthors(hint.author)[0]||''):'';
  const hit=all.find(([,b])=>normT(b.title)===t&&(!ak||splitAuthors(b.author).some(a=>entKey(a)===ak)))||all.find(([,b])=>normT(b.title)===t);
  if(hit)return {id:hit[0],why:'title in the ebook'}}
 const nf=normFile(hint.name||'');if(!nf)return null;
 let best=null,score=0;
 for(const [id,b] of all){const t=normT(b.title);if(t.length<2)continue;let sc=0;
  if(nf===t)sc=100;else if(t.length>=4&&(' '+nf+' ').includes(' '+t+' '))sc=50+t.length;else continue;
  const last=nrm(splitAuthors(b.author)[0]||'').split(/\s+/).pop();if(last&&last.length>2&&(' '+nf+' ').includes(' '+last+' '))sc+=20;
  if(!b.cover)sc+=1;if(sc>score){score=sc;best=id}}
 return best?{id:best,why:'file name'}:null;
}
function covMissingLine(){const miss=[...books.values()].filter(b=>!b.cover).length,blur=[...books.values()].filter(b=>b.cover&&covBlurry(COVSHAPE.get(b.cover))).length;
 const a=books.size?(miss?`${miss} of your ${books.size} books don’t have a cover yet.`:'Every book in your library has a cover.'):'';
 const b=books.size&&blur?(blur===1?'1 cover looks blurry: Download covers can find a sharper one.':`${blur} covers look blurry: Download covers can find sharper ones.`):'';
 $('covMissing').replaceChildren(...[a,b].filter(Boolean).flatMap((t,i)=>i?[' ',Object.assign(document.createElement('span'),{textContent:t})]:[t]))}
function openCovers(files){
 if(!canEdit){toast('Only people who can edit this library can add covers.');return}
 $('moreMenu').open=false;covItems.forEach(x=>x.url&&URL.revokeObjectURL(x.url));covItems=[];
 $('covList').innerHTML='';$('covMsg').textContent='';$('covGo').disabled=true;covMissingLine();
 $('cov').classList.add('on');
 if(!assets){$('covMsg').textContent='Covers need upload access, which isn’t available in this view.'}
 if(files&&files.length)addCoverFiles(files);
}
async function addCoverFiles(files){
 const list=[...files].filter(f=>/^image\//.test(f.type)||EB_RE.test(f.name));
 if(!list.length){$('covMsg').textContent='Those aren’t images or ebook files.';return}
 $('covMsg').textContent='Reading files…';
 for(const f of list){
  const it={name:f.name,blob:null,url:'',id:null,why:'',err:''};
  try{
   if(/^image\//.test(f.type)){it.blob=f;const isb=(f.name.match(/97[89][\d-]{10,14}|\b\d{9}[\dXx]\b/)||[])[0];it.hint={name:f.name,isbn:isb?isbnOK(isb):''}}
   else{const m=await readEbook(f);if(!m.cover)throw new Error('This ebook has no cover image inside.');it.blob=m.cover;it.hint={name:f.name,isbn:m.isbn,title:m.title,author:m.author}}
   const hit=matchBook(it.hint);if(hit){it.id=hit.id;it.why='Matched by '+hit.why}else it.why='No match — pick the book';
   it.url=URL.createObjectURL(it.blob);
  }catch(e){it.err=e.message||'Couldn’t read this file.'}
  covItems.push(it);
 }
 // the same book matched twice: keep the first
 const seen=new Set();for(const it of covItems){if(it.id&&seen.has(it.id)){it.id=null;it.why='Same book as another file — pick one'}else if(it.id)seen.add(it.id)}
 renderCovers();$('covMsg').textContent='';
}
function renderCovers(){
 const opts=[...books.entries()].sort((a,b)=>(a[1].cover?1:0)-(b[1].cover?1:0)||a[1].title.localeCompare(b[1].title));
 const rep=$('covReplace').checked;
 $('covList').innerHTML=covItems.map((it,i)=>{
  const b=it.id&&books.get(it.id),has=b&&b.cover;
  return `<div class="covrow${it.err?' err':''}${it.done?' done':''}" data-i="${i}">${it.url?`<img src="${it.url}" alt="">`:'<span class="noimg"></span>'}
   <div><div class="fn" title="${esc(it.name)}">${esc(it.name)}</div><div class="why">${esc(it.err||(it.done?'Imported ✓':it.why+(has&&!rep?' · already has a cover (tick “Replace” to swap it)':'')))}</div></div>
   ${it.err||it.done?'<span></span>':`<select data-ci="${i}" aria-label="Book for ${esc(it.name)}"><option value="">— Skip this file —</option>${opts.map(([id,bk])=>`<option value="${esc(id)}"${id===it.id?' selected':''}>${esc(bk.title)}${bk.author?' — '+esc(bk.author):''}${bk.cover?' (has cover)':''}</option>`).join('')}</select>`}</div>`}).join('');
 const ready=covItems.filter(it=>it.id&&!it.done&&!it.err&&(rep||!books.get(it.id)?.cover)).length;
 $('covGo').disabled=!ready||!assets;$('covGo').textContent=ready?`Import ${ready} cover${ready>1?'s':''}`:'Import covers';
}
$('covList').addEventListener('change',e=>{const s2=e.target.closest('[data-ci]');if(s2){covItems[+s2.dataset.ci].id=s2.value||null;covItems[+s2.dataset.ci].why=s2.value?'Chosen by you':'Skipped';renderCovers()}});
$('covReplace').addEventListener('change',renderCovers);
$('covFiles').addEventListener('change',e=>{const fs=[...e.target.files];e.target.value='';addCoverFiles(fs)});
$('covDrop').addEventListener('dragover',e=>{e.preventDefault();$('covDrop').classList.add('over')});
$('covDrop').addEventListener('dragleave',()=>$('covDrop').classList.remove('over'));
$('covDrop').addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();$('covDrop').classList.remove('over');addCoverFiles(e.dataTransfer.files)});
$('covBtn').onclick=()=>openCovers();
$('covClose').onclick=()=>$('cov').classList.remove('on');
$('cov').addEventListener('click',e=>{if(e.target===$('cov'))$('cov').classList.remove('on')});
$('covGo').onclick=async()=>{
 if(!assets)return;const rep=$('covReplace').checked;$('covGo').disabled=true;let n=0,fail=0;
 const todo=covItems.filter(it=>it.id&&!it.done&&!it.err&&(rep||!books.get(it.id)?.cover));
 for(const it of todo){$('covMsg').textContent=`Importing ${n+fail+1} of ${todo.length}…`;
  try{const up=await assets.upload(await toCoverBlob(it.blob),{type:'image/jpeg'});const b=books.get(it.id);if(!b)throw 0;await put(it.id,clean({...b,cover:up.id}));it.done=true;n++;if(col)await new Promise(r=>setTimeout(r,150))}
  catch(e){fail++;it.err=e&&e.code==='quota_or_state'?'Cover storage is full.':e&&e.code==='rate_limited'?'Too many uploads — try again in a minute.':'Couldn’t import this one.';if(e&&e.code==='quota_or_state')break}
  renderCovers()}
 $('covMsg').textContent=`Imported ${n} cover${n===1?'':'s'}${fail?` · ${fail} failed`:''}.`;covMissingLine();renderCovers();
 if(n)toast(`Imported ${n} cover${n===1?'':'s'}.`);
};

/* ---------- Claude's picks, on the Discover page (inside Claude only) ----------
   Stored in meta/recs {items, at, basedOn, dismissed}; dismissed covers everything Discover suggests. */
let recs={items:[],at:'',basedOn:[],dismissed:[]},recsRef=null,recBusy=false,recErr='';
try{recs={...recs,...JSON.parse(localStorage.getItem(LS+'-recs')||'{}')}}catch(e){}
const recKey=(t,a)=>normT(t)+'|'+entKey(splitAuthors(a||'')[0]||'');
async function saveRecs(next){recs={...recs,...next};renderDiscover();try{if(recsRef)await recsRef.set(recs);else localStorage.setItem(LS+'-recs',JSON.stringify(recs))}catch(e){}}
// the reads that shape recommendations: newest finishes first, then what you're reading now
function recentReads(){
 const all=[...books.entries()].map(([id,b])=>({id,...b}));
 const fin=all.filter(b=>b.status==='read').sort((a,b)=>String(b.finished||'').localeCompare(String(a.finished||''))||String(b.updated||'').localeCompare(String(a.updated||'')));
 const now=all.filter(b=>b.status==='reading');
 return {recent:[...now,...fin].slice(0,14),dnf:all.filter(b=>b.status==='dnf').slice(0,6)};
}
// Claude's picks that are still worth showing
function recShown(){const dis=new Set(recs.dismissed||[]);return (recs.items||[]).filter(r=>!dis.has(recKey(r.t,r.a))&&!inLibrary({title:r.t,author:r.a}))}
function renderRecs(){
 const {recent}=recentReads(),ai=recShown();
 $('recSec').hidden=!ai.length&&!(sampleOK&&canEdit&&recent.length);if($('recSec').hidden)return;
 $('recGo').hidden=!sampleOK||!canEdit||!recent.length;
 $('recGo').disabled=recBusy;$('recGo').textContent=recBusy?'Thinking…':ai.length?'Refresh picks':'Get recommendations';
 $('recAiSub').textContent=recErr||(recBusy?'Claude is reading your recent books…':ai.length?`Picked by Claude${recs.at?' on '+fmtD(recs.at.slice(0,10)):''} from your recent reads, ratings and thoughts. Refresh after you finish a few more.`:'Press “Get recommendations” for picks tailored to your recent reads.');
 $('recAi').innerHTML=ai.map(r=>discCard({...r,g:canonGenre(r.g,r.d||r.why)},[r.y,canonGenre(r.g,r.d||r.why),r.p?r.p+' pages':''].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join(' · '),'',r.why||(r.because?`Because you read ${r.because}`:''))).join('');
}
// covers for books shown on Discover and Series: fetched one at a time into the cover library (desktop apps),
// always working through whatever is on screen now
const pcTried=new Set();const pc={run:false,list:[],page:'',status:'',sel:'',left:0};
function pickCovers(list,page,status,sel){
 Object.assign(pc,{list,page,status,sel});
 if(pc.run||!canDownload()||!assets||!canEdit)return;
 pcLoop();
}
async function pcLoop(){
 const need=()=>pc.list.filter(r=>!COVERS.has(coverKey(r.t,r.a))&&!pcTried.has(coverKey(r.t,r.a)));
 let todo=need();if(!todo.length)return;
 pc.run=true;
 try{if(await needFullAccess()!=='granted')return;
  while(todo.length&&!$(pc.page).hidden&&!$(pc.page).classList.contains('offpage')){
   const r=todo[0],ck=coverKey(r.t,r.a);pcTried.add(ck);pc.left=todo.length;
   const st=$(pc.status);if(st)st.textContent=`Downloading covers… ${pc.left} to go`;
   try{let f=null;
    if(r.img){const img=await grabImage(r.img.replace(/([?&])zoom=\d/,'$1zoom=1'));if(img)f={blob:img,src:/openlibrary\.org/.test(r.img)?'Open Library':'Google Books'}}
    if(!f)f=await findCover({title:r.t,author:r.a,isbn:r.i});
    if(f){const up=await assets.upload(await toCoverBlob(f.blob),{type:'image/jpeg'});
     await coverPut(ck,{t:r.t,a:r.a,isbn:isbnOK(r.i)||'',asset:up.id,src:f.src.replace(/ \(ISBN\)/,''),at:new Date().toISOString()});
     document.querySelectorAll(pc.sel).forEach(c=>{if(!c.dataset.id&&coverKey(c.dataset.t,c.dataset.a)===ck){const old=c.querySelector('.cv');if(old)old.outerHTML=coverHTML({title:r.t,author:r.a})}})}}
   catch(e){if(e&&e.code==='quota_or_state')break;if(/ENOENT|spawn|EPERM/i.test(String(e&&e.message||'')))break}
   todo=need();
  }
 }finally{pc.run=false;pc.left=0;const st=$(pc.status);if(st)st.textContent='';
  if(need().length&&!$(pc.page).hidden)pcLoop()} // the list changed while finishing up
}
async function getRecs(){
 if(recBusy||!canEdit)return;const s=await claude.use('sample');if(!s)return;
 const {recent,dnf}=recentReads();if(!recent.length)return;
 recBusy=true;recErr='';renderDiscover();
 const line=b=>`- ${b.title}${b.author?' by '+b.author:''}${b.genre?' ['+b.genre+']':''}${b.rating?' — rated '+fmtR(b.rating)+'/5':b.status==='reading'?' — reading now ('+pctTxt(b)+')':''}${(b.thoughts||[]).length?' — their notes: "'+b.thoughts.slice(0,2).map(t=>t.text.slice(0,140)).join(' / ')+'"':''}`;
 const owned=[...books.values()].map(b=>b.title+(b.author?' — '+b.author:'')).slice(0,400);
 const prompt=`Recommend books for a reader based on what they have read recently.

Recent reads, most recent first:
${recent.map(line).join('\n')}
${dnf.length?`\nBooks they started but did not finish (avoid similar ones):\n${dnf.map(line).join('\n')}`:''}
${(recs.dismissed||[]).length?`\nThey said "not for me" to: ${(recs.dismissed||[]).slice(-30).join('; ')}`:''}

They already have these, so do not recommend any of them:
${owned.join('\n')}

Give 12 real, published books (well-known enough to find in any bookshop) that this reader is likely to love, weighting their higher-rated and more recent reads. Mix close matches with a few that stretch their taste. Answer with JSON only:
{"items":[{"title":string,"author":string,"year":number,"genre":string (one or two words),"pages":number (typical, 0 if unsure),"because":string (exactly the title of the ONE recent read above it is most connected to),"why":string (one sentence, specific to that connection, no spoilers)}]}`;
 try{let r;if(typeof s.json==='function')r=await s.json(prompt,{modelTier:'default'});else{const t=(await s(prompt,{modelTier:'default'})).text;r=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}
  const titles=new Map(recent.map(b=>[normT(b.title),b.title]));
  const items=((r&&r.items)||[]).filter(x=>x&&x.title).map(x=>({t:strip(x.title).slice(0,300),a:strip(x.author).slice(0,200),y:yr(x.year),g:strip(x.genre||'').slice(0,60),p:num(x.pages)||null,
   because:titles.get(normT(x.because||''))||'',why:strip(x.why||'').slice(0,300)})).filter(x=>!inLibrary({title:x.t,author:x.a})).slice(0,12);
  if(!items.length)recErr='Claude couldn’t come up with picks just now — try again.';
  else await saveRecs({items,at:new Date().toISOString(),basedOn:recent.map(b=>b.id)});
 }catch(e){recErr=e&&e.code==='rate_limited'?'Too many requests — try again in a minute.':e&&e.code==='not_granted'?'':'Claude couldn’t make recommendations just now.'}
 recBusy=false;renderDiscover();
}
$('recGo').onclick=getRecs;

/* ---------- Cover library view + bulk filling ---------- */
// every book the app knows about: your library, what Discover found, Claude's picks, author bibliographies
function knownBooks(scope){
 const m=new Map(),add=(t,a,isbn,where)=>{if(!t)return;const k=coverKey(t,a);if(!m.has(k))m.set(k,{key:k,title:t,author:a||'',isbn:isbn||'',where})};
 for(const b of books.values())add(b.title,b.author,b.isbn,'library');
 if(scope!=='library'){
  for(const a of discAuthors())for(const p of [...((DISC[a.key]||{}).fresh||[]),...((DISC[a.key]||{}).best||[])])add(p.t,p.a,p.i,'discover');
  for(const r of (recs.items||[]))add(r.t,r.a,'','for you');
  for(const r of ENT.authors.map.values())for(const w of (r.works||[]))add(w.t,r.name,w.i,'bibliography');
 }
 return [...m.values()];
}
let clibRunning=false,clibStop=false;
function renderClib(){
 if(!$('clib').classList.contains('on'))return;
 // redrawn while open (covers arrive one by one): keep the keyboard focus inside the window
 const fin=$('clib').contains(document.activeElement)||document.activeElement===document.body;
 queueMicrotask(()=>{if(fin&&$('clib').classList.contains('on')&&!$('clib').contains(document.activeElement)){const f=$('clib').querySelector('button:not([disabled]),[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');if(f)f.focus()}});
 const lib=knownBooks('library'),all=knownBooks('all'),has=x=>COVERS.has(x.key)||[...books.values()].some(b=>b.cover&&coverKey(b.title,b.author)===x.key);
 const libHave=lib.filter(has).length,allHave=all.filter(has).length;
 $('clibStats').innerHTML=`<div><b>${COVERS.size}</b><span>covers stored</span></div>
  <div><b>${libHave} / ${lib.length}</b><span>your books with a cover</span><div class="bar"><i style="width:${lib.length?libHave/lib.length*100:0}%"></i></div></div>
  <div><b>${allHave} / ${all.length}</b><span>every book in the app</span><div class="bar"><i style="width:${all.length?allHave/all.length*100:0}%"></i></div></div>`;
 const missLib=lib.length-libHave,missAll=all.length-allHave;
 $('clibFill').innerHTML=!canEdit?'<span>Only people who can edit this library can add covers.</span>'
  :canDownload()?`<span>Fill the gaps:</span><select id="clibScope" aria-label="Which books"><option value="library">My library (${missLib} missing)</option><option value="all">Every book in the app (${missAll} missing)</option></select>
    <button type="button" class="pri sm" id="clibGo"${clibRunning?' hidden':''}>Download missing covers</button><button type="button" class="sm" id="clibHalt"${clibRunning?'':' hidden'}>Stop</button>
    <span class="hint">From Open Library and Google Books, on this computer.</span>`
  :`<span>To fill the gaps automatically, use the installed Storytime app (<button type="button" class="lnk" id="clibInstall">how</button>). In a browser you can add covers with <button type="button" class="lnk" id="clibImport">Import covers</button> — they’re saved here too.</span>`;
 const q=nrm($('clibQ').value.trim()),show=$('clibShow').value;
 let items;
 if(show==='miss')items=all.filter(x=>!has(x)).map(x=>({...x,miss:true}));
 else items=[...COVERS.entries()].map(([key,c])=>({key,title:c.t,author:c.a,src:c.src,asset:c.asset}));
 if(q)items=items.filter(x=>nrm(x.title+' '+x.author).includes(q));
 items.sort((a,b)=>a.title.localeCompare(b.title));
 $('clibGrid').innerHTML=items.length?items.slice(0,400).map(x=>`<figure class="${x.miss?'missing':''}" data-key="${esc(x.key)}">${coverHTML({title:x.title,author:x.author,cover:x.asset||''},'',!x.asset)}
   ${x.src&&x.src!=='library'?`<span class="src">${esc(x.src)}</span>`:''}<figcaption>${esc(x.title)}<small>${esc(x.miss?x.where:x.author)}</small></figcaption>
   ${!x.miss&&canEdit?'<button type="button" class="rm" data-rm>Remove cover</button>':''}</figure>`).join('')+(items.length>400?`<p class="hint">Showing 400 of ${items.length}.</p>`:'')
  :`<p class="hint">${show==='miss'?'Nothing missing — every book has a cover.':'No covers stored yet.'}</p>`;
}
async function openClib(){$('moreMenu').open=false;$('clibMsg').textContent='';$('clib').classList.add('on');renderClib();
 // covers your books already had before the cover library existed
 if(canEdit){const add=[...books.values()].filter(b=>b.cover&&!COVERS.has(coverKey(b.title,b.author)));
  for(const b of add){await registerCover(b,'library').catch(()=>{});if(db)await new Promise(r=>setTimeout(r,120))}
  if(add.length)renderClib()}}
$('clibBtn').onclick=openClib;
$('clibClose').onclick=()=>$('clib').classList.remove('on');
['clibQ','clibShow'].forEach(k=>$(k).addEventListener('input',renderClib));
$('clib').addEventListener('click',async e=>{
 if(e.target===$('clib'))$('clib').classList.remove('on');
 if(e.target.id==='clibImport'){$('clib').classList.remove('on');openCovers()}
 if(e.target.id==='clibInstall'){$('clib').classList.remove('on');showInstall()}
 if(e.target.id==='clibHalt'){clibStop=true;$('clibMsg').textContent='Stopping after this one…'}
 if(e.target.id==='clibGo')fillCovers($('clibScope').value);
 const rm=e.target.closest('[data-rm]');if(rm&&canEdit){const key=rm.closest('figure').dataset.key,old=COVERS.get(key);
  try{if(db)await db.collection('covers').doc(key).delete();else{COVERS.delete(key);localStorage.setItem(COV_LS,JSON.stringify(Object.fromEntries(COVERS)))}
   COVERS.delete(key);renderClib();render();toast('Cover removed from the cover library. Your books keep the covers they already have.',()=>coverPut(key,old))}catch(err){toast('Could not remove it.')}}
});
async function fillCovers(scope){
 if(!canDownload()||clibRunning)return;
 if(!assets){$('clibMsg').textContent='Saving covers needs edit access.';return}
 const perm=await needFullAccess();if(perm!=='granted'){$('clibMsg').textContent=perm==='denied'?'Downloading needs the app’s full-access permission (app menu → Permissions).':'Downloading isn’t available in this window.';return}
 const todo=knownBooks(scope).filter(x=>!COVERS.has(x.key)&&![...books.values()].some(b=>b.cover&&coverKey(b.title,b.author)===x.key));
 clibRunning=true;clibStop=false;renderClib();let ok=0,miss=0;
 for(const [i,x] of todo.entries()){
  if(clibStop)break;$('clibMsg').textContent=`${i+1} of ${todo.length}: ${x.title}`;
  try{const f=await findCover({title:x.title,author:x.author,isbn:x.isbn});
   if(!f){miss++;continue}
   const up=await assets.upload(await toCoverBlob(f.blob),{type:'image/jpeg'});
   await coverPut(x.key,{t:x.title,a:x.author,isbn:isbnOK(x.isbn)||'',asset:up.id,src:f.src.replace(/ \(ISBN\)/,''),at:new Date().toISOString()});
   // books in your library without a cover get this one too
   for(const [id,b] of books)if(!b.cover&&coverKey(b.title,b.author)===x.key)await put(id,clean({...b,cover:up.id}));
   ok++;if(db)await new Promise(r=>setTimeout(r,150));
  }catch(e){const m=String(e&&e.message||'');miss++;if(e&&e.code==='quota_or_state'){$('clibMsg').textContent='Cover storage is full.';break}if(/ENOENT|spawn|EPERM/i.test(m)){$('clibMsg').textContent='curl isn’t available on this computer.';break}}
  if(i%5===4)renderClib();
 }
 clibRunning=false;renderClib();$('clibMsg').textContent=`Added ${ok} cover${ok===1?'':'s'}${miss?` · ${miss} not found`:''}${clibStop?' · stopped':''}.`;
 if(ok)toast(`Added ${ok} cover${ok===1?'':'s'} to the cover library.`);
}

