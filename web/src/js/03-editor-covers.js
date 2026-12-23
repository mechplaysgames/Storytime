/* ---------- editor ---------- */
$('status').innerHTML=Object.entries(STATUS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
$('fStatus').innerHTML+=Object.entries(STATUS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
const F=['title','author','isbn','genre','status','year','pages','series','seriesN','narrator','publisher','location','format','lentTo','lentDue','desc','notes'];
// the narrator, for audiobooks (or when one is already filled in)
function syncNarr(){$('narrWrap').hidden=$('format').value!=='Audiobook'&&!$('narrator').value.trim()}
$('format').addEventListener('change',syncNarr);
function drawRate(show){
 const v=show??rating,el=$('rate');
 el.innerHTML=starRow(v);
 el.setAttribute('aria-valuenow',rating);el.setAttribute('aria-valuetext',rating?`${fmtR(rating)} out of 5 stars`:'Not rated');
 el.setAttribute('aria-disabled',String(!canEdit));
 $('rateVal').innerHTML=v?`${fmtR(v)} <small>/ 5</small>`:'<small>Not rated</small>';
 $('rateClear').hidden=!rating||!canEdit;
}
// pointer position → quarter star (the far edge of a quarter counts, so a tap on a star's left edge gives .25)
const rateAt=(e,el=$('rate'))=>{const r=el.getBoundingClientRect(),x=Math.max(0,Math.min(r.width,e.clientX-r.left));return Math.max(.25,Math.ceil(x/r.width*20)/4)};
let rDrag=false;
$('rate').addEventListener('pointerdown',e=>{if(!canEdit)return;rDrag=true;$('rate').setPointerCapture(e.pointerId);rating=rateAt(e);drawRate()});
$('rate').addEventListener('pointermove',e=>{if(!canEdit)return;if(rDrag){rating=rateAt(e);drawRate()}else if(e.pointerType==='mouse')drawRate(rateAt(e))});
$('rate').addEventListener('pointerup',()=>{rDrag=false});
$('rate').addEventListener('pointercancel',()=>{rDrag=false;drawRate()});
$('rate').addEventListener('pointerleave',()=>{if(!rDrag)drawRate()});
$('rate').addEventListener('keydown',e=>{if(!canEdit)return;
 const k=e.key,step=e.shiftKey?1:.25;let v=rating;
 if(k==='ArrowRight'||k==='ArrowUp')v+=step;else if(k==='ArrowLeft'||k==='ArrowDown')v-=step;else if(k==='Home')v=0;else if(k==='End')v=5;
 else if(/^[0-5]$/.test(k))v=+k;else return;
 e.preventDefault();rating=qr(v);drawRate()});
$('rateClear').onclick=()=>{rating=0;drawRate();$('rate').focus()};
// clicking the Rating column header toggles highest/lowest first
$('rateTh').addEventListener('click',()=>{$('sort').value=$('sort').value==='rating'?'ratingAsc':'rating';$('sort').dispatchEvent(new Event('change'));render()});
const toggleLent=()=>{$('lentWrap').style.visibility=$('status').value==='lent'?'visible':'hidden'};
$('status').addEventListener('change',toggleLent);
let pmode='pages';
// the progress box holds pages, a percentage, or (audiobooks) hours:minutes
const progVal=()=>pmode==='time'?parseHM($('progress').value):(Number($('progress').value)||0);
const setProgVal=v=>{$('progress').type=pmode==='time'?'text':'number';$('progress').value=pmode==='time'?hmc(v):Math.round(v||0)};
function syncProg(from){
 const pages=num($('pages').value),mins=parseHM($('mins').value),r=$('progRange'),T=pmode==='time';
 $('progress').type=T?'text':'number';$('progress').placeholder=T?'h:mm':'';$('progress').style.width=T?'8ch':'';$('minsWrap').hidden=!T;
 r.max=pmode==='percent'?100:T?(mins||100):(pages||100);
 r.disabled=!canEdit||(pmode==='pages'&&!pages)||(T&&!mins);
 if(from==='range')setProgVal(Number(r.value));else r.value=progVal();
 const v=progVal(),p=pmode==='percent'?Math.min(100,v):T?(mins?Math.min(100,v/mins*100):0):(pages?Math.min(100,v/pages*100):0);
 $('progBar').style.width=p.toFixed(1)+'%';
 $('progUnit').textContent=pmode==='percent'?'% read':T?(mins?`listened · ${Math.round(p)}%`:'listened · add the audiobook’s length (hours:minutes)'):(pages?`of ${pages.toLocaleString()} pages · ${Math.round(p)}%`:'pages read · add the page count to see a percentage');
 $('progress').setAttribute('aria-label',pmode==='percent'?'Percent read':T?'Time listened, hours and minutes':'Current page');
 document.querySelectorAll('.prog .seg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===pmode));
}
document.querySelector('.prog .seg').addEventListener('click',e=>{
 const m=e.target.closest('[data-mode]')?.dataset.mode;if(!m||m===pmode||!canEdit)return;
 const pages=num($('pages').value),mins=parseHM($('mins').value),v=progVal();
 // keep the same place: work out the percentage, then express it in the new unit
 const p=pmode==='percent'?v:pmode==='time'?(mins?v/mins*100:0):(pages?v/pages*100:0);
 pmode=m;setProgVal(m==='percent'?p:m==='time'?(mins?p/100*mins:0):(pages?p/100*pages:0));syncProg();
});
$('progress').addEventListener('input',()=>syncProg());
$('progRange').addEventListener('input',()=>syncProg('range'));
$('pages').addEventListener('input',()=>syncProg());
$('mins').addEventListener('input',()=>syncProg());
// a new audiobook is tracked by time
$('format').addEventListener('change',()=>{if($('format').value==='Audiobook'&&pmode==='pages'&&!progVal()){pmode='time';syncProg()}});

/* ---------- covers ---------- */
let assets=null,editCover='';
// counts each time the book form is opened or closed, so a look-up, cover or file that arrives late can tell
// that the form now shows another book, and leaves it alone
let editNo=0;
function drawCoverPrev(){
 $('cvPrev').innerHTML=coverHTML({title:$('title').value||'Untitled',author:$('author').value,cover:editCover},'',false);
 $('cvRemove').hidden=!editCover||!canEdit;
 $('cvUpLabel').querySelector('input').disabled=!assets;
 $('cvUpLabel').style.display=assets&&canEdit?'':'none';$('cvDl').hidden=!(assets&&canEdit);
}
$('title').addEventListener('input',()=>{if(!editCover)drawCoverPrev()});
$('author').addEventListener('input',()=>{if(!editCover)drawCoverPrev()});
// shrink to a sensible cover size before storing
async function toCoverBlob(blob){
 let bmp;try{bmp=await createImageBitmap(blob)}catch(e){throw {code:'bad_image'}}
 const sc=Math.min(1,600/bmp.height,400/bmp.width),c=document.createElement('canvas');
 c.width=Math.round(bmp.width*sc);c.height=Math.round(bmp.height*sc);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
 return await new Promise((r,j)=>c.toBlob(b=>b?r(b):j({code:'bad_image'}),'image/jpeg',.86));
}
async function uploadCover(blob,msgEl){
 if(!assets){msgEl.textContent='Only people who can edit this library can add covers.';return false}
 msgEl.textContent='Uploading cover…';const no=editNo;
 try{const up=await assets.upload(await toCoverBlob(blob),{type:'image/jpeg'});if(no!==editNo)return false;editCover=up.id;drawCoverPrev();msgEl.textContent='Cover added. Save the book to keep it.';return true}
 catch(e){if(no!==editNo)return false;msgEl.textContent=e&&e.code==='bad_image'?'That file isn’t an image this browser can read.':e&&e.code==='quota_or_state'?'Cover storage is full.':e&&e.code==='rate_limited'?'Too many uploads — try again in a minute.':'The cover could not be uploaded.';return false}
}
$('cvFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)await uploadCover(f,$('cvMsg'))});
$('cvRemove').onclick=()=>{editCover='';drawCoverPrev();$('cvMsg').textContent='Cover removed. Save the book to keep this.'};
$('f').addEventListener('paste',e=>{const it=[...(e.clipboardData?.items||[])].find(i=>i.type.startsWith('image/'));if(it&&canEdit){e.preventDefault();uploadCover(it.getAsFile(),$('cvMsg'))}});
$('cvPrev').addEventListener('dragover',e=>e.preventDefault());
$('cvPrev').addEventListener('drop',e=>{e.preventDefault();const f=[...e.dataTransfer.files].find(f=>f.type.startsWith('image/'));if(f&&canEdit)uploadCover(f,$('cvMsg'))});
// a book from the library: its own page (the cover, what's known about it, and other books below); the editor
// for a new book, or from the page's Edit button
function openBook(id){if(id&&books.has(id)){location.hash='#book/'+encodeURIComponent(id);return}editBook(id)}
function editBook(id){
 editNo++;
 if(typeof drawEntLists==='function'&&(dlDrawn.q||!dlDrawn.a))drawEntLists(); // the author suggestions, if they're still waiting
 editing=id||null;const b=id?books.get(id):{status:'unread',format:'Hardcover'};
 F.forEach(k=>$(k).value=b[k]??'');if(!b.format)$('format').value='Hardcover';syncNarr();
 $('genre').value=canonGenre(b.genre,b.desc||b.notes); // an older free-text genre shows as its place on the list
 $('dStart').value=b.started||'';$('dFin').value=hasRead(b)||b.status==='dnf'?(b.finished||''):'';
 $('dStart').max=$('dFin').max=today();$('dHint').classList.remove('err');
 $('dHint').textContent='Set or change when you read it. Adding a finish date marks the book as read.';
 rating=qr(b.rating);drawRate();toggleLent();pendingFile=null;rdDrawRow();
 $('tags').value=(b.tags||[]).join(', ');drawTagSug();
 editMoods=[...(b.moods||[])];editPace=b.pace||'';drawMoods();
 editReads=cleanReads(b.reads);rhAdding=false;$('dnfWhy').value=b.dnfWhy||'';drawHist();
 editCover=b.cover||'';$('cvMsg').textContent='Upload a photo or a saved image. You can also paste an image here.';
 {const lib=!editCover&&b.title&&COVERS.get(coverKey(b.title,b.author));if(lib&&lib.asset&&canEdit){editCover=lib.asset;$('cvMsg').textContent='Cover found in your cover library — save the book to keep it.'}}
 pmode=['percent','time'].includes(b.mode)?b.mode:'pages';$('mins').value=b.mins?hmc(b.mins):'';setProgVal(b.progress||0);syncProg();
 const pc=id&&b.status==='reading'&&pace(b);
 $('progInfo').textContent=[b.started?'Started '+fmtD(b.started):'',b.finished?'Finished '+fmtD(b.finished):'',
  pc?`On pace to finish around ${fmtD(pc.eta)}`:'',!id?'Track by page number or by percentage; reaching the end marks the book as read.':''].filter(Boolean).join(' · ');
 $('mTitle').textContent=id?(canEdit?'Edit book':b.title):'Add a book';
 $('delBtn').hidden=!id||!canEdit;$('save').hidden=!canEdit;
 $('f').querySelectorAll('input,select,textarea').forEach(el=>el.disabled=!canEdit);
 whoEditor(b);cdbFormShow(b);
 $('f').style.setProperty('--c',id?CLOTH[hash(b.title+b.author)%CLOTH.length]:'');
 descMoveShow();
 drawCoverPrev();$('webRow').hidden=!canEdit;$('aiMsg').textContent='';$('webMsg').textContent='';
 $('aiMsg').textContent='';
 thEditing=null;$('thText').value='';resetThPos();renderThoughts();
 editWas=id?{b,v:formNow()}:null;
 $('m').classList.add('on');setTimeout(()=>(canEdit?$('title'):$('cancel')).focus(),30);
}
// descriptions used to be kept in the notes: one click moves them over
function descMoveShow(){$('notesToDesc').hidden=!canEdit||!!$('desc').value.trim()||!$('notes').value.trim()}
$('notesToDesc').onclick=()=>{$('desc').value=$('notes').value.trim();$('notes').value='';descMoveShow();$('desc').focus()};
['desc','notes'].forEach(k=>$(k).addEventListener('input',descMoveShow));
// the form as it was when it opened: if the book changes elsewhere meanwhile (read on a phone, details found
// online), saving keeps those changes in everything you didn't touch
let editWas=null;
const formNow=()=>({...Object.fromEntries([...F,'dStart','dFin'].map(k=>[k,$(k).value])),prog:[pmode,progVal(),$('mins').value].join('|'),rating,cover:editCover});
const closeBook=()=>{$('m').classList.remove('on');editing=null;editNo++};
// moods (chips) and pace in the editor
let editMoods=[],editPace='';
function drawMoods(){
 $('moodChips').innerHTML=MOODS.map(m=>`<button type="button" class="moodc" data-mood="${m}" aria-pressed="${editMoods.includes(m)}">${m}</button>`).join('');
 $('paceSeg').querySelectorAll('[data-pace]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pace===editPace));
}
$('moodChips').addEventListener('click',e=>{const b=e.target.closest('[data-mood]');if(!b||!canEdit)return;const m=b.dataset.mood;
 editMoods=editMoods.includes(m)?editMoods.filter(x=>x!==m):editMoods.length<5?[...editMoods,m]:editMoods;drawMoods()});
$('paceSeg').addEventListener('click',e=>{const b=e.target.closest('[data-pace]');if(!b||!canEdit)return;editPace=editPace===b.dataset.pace?'':b.dataset.pace;drawMoods()});
// tags you've used before, one click to add
function drawTagSug(){const have=new Set(cleanTags($('tags').value).map(t=>t.toLowerCase()));
 $('tagSug').innerHTML=canEdit?allTags().filter(x=>!have.has(x.t.toLowerCase())).slice(0,12).map(x=>`<button type="button" class="tagc add" data-tadd="${esc(x.t)}">＋ ${esc(x.t)}</button>`).join(''):''}
$('tags').addEventListener('input',drawTagSug);
$('tagSug').addEventListener('click',e=>{const b=e.target.closest('[data-tadd]');if(!b)return;$('tags').value=cleanTags([...cleanTags($('tags').value),b.dataset.tadd]).join(', ');drawTagSug()});
// reading history in the editor: earlier reads, with their dates, and a way to start again
let editReads=[],rhAdding=false;
function drawHist(){
 const st=$('status').value,b=editing&&books.get(editing),cur=b&&hasRead(b)&&b.finished?{s:b.started,f:b.finished}:null;
 $('dnfRow').hidden=st!=='dnf';
 const span=r=>r.s&&r.s!==r.f?`${fmtD(r.s)} – ${fmtD(r.f)}`:`Finished ${fmtD(r.f)}`;
 const all=[...editReads.map((r,i)=>({...r,i})),...(cur?[{...cur,cur:true}]:[])];
 $('rHist').innerHTML=(all.length>1||editReads.length?`<label>Reading history</label><ul>${all.map((r,k)=>`<li><b>${nth(k+1)} read</b><span>${esc(span(r))}</span>${!r.cur&&canEdit?`<button type="button" class="lnk" data-rhdel="${r.i}">Remove</button>`:''}</li>`).join('')}</ul>`:'')
  +(!canEdit?'':rhAdding?`<div class="rhadd"><div><label for="rhS">Started</label><input type="date" id="rhS" max="${today()}"></div><div><label for="rhF">Finished</label><input type="date" id="rhF" max="${today()}"></div><button type="button" class="sm pri" id="rhOk">Add this read</button><button type="button" class="sm" id="rhNo">Cancel</button></div>`
   :`<div class="acts">${editing&&b&&b.status==='read'?'<button type="button" class="sm" id="rhAgain">↻ Read it again</button><button type="button" class="sm" id="rhNot" title="Marked as read by mistake? Put it back on the shelf, not read.">✕ Not read</button>':''}<button type="button" class="sm" id="rhAdd">＋ Add an earlier read</button></div>`);
}
$('status').addEventListener('change',()=>{const st=$('status').value;
 // a finish date only belongs to read and did-not-finish books; left in place, saving would mark the book read again
 // (a book you've read and lend out keeps it)
 if(st==='lent'&&editing&&(books.get(editing)||{}).status==='dnf')$('dFin').value='';
 if(st!=='read'&&st!=='dnf'&&st!=='lent'){$('dFin').value='';const b=editing&&books.get(editing);if(b&&hasRead(b)){setProgVal(0);syncProg()}}
 drawHist()});
$('rHist').addEventListener('click',async e=>{
 const t=e.target;
 if(t.id==='rhAdd'){rhAdding=true;drawHist();$('rhF').focus();return}
 if(t.id==='rhNo'){rhAdding=false;drawHist();return}
 if(t.id==='rhOk'){const s=$('rhS').value||null,f=$('rhF').value;
  if(!f){$('rhF').focus();return}if(s&&s>f){$('dHint').textContent='That read’s start is after its finish.';$('dHint').classList.add('err');return}
  editReads=cleanReads([...editReads,{s,f}]);rhAdding=false;drawHist();$('dHint').classList.remove('err');$('dHint').textContent='Earlier read added. Save the book to keep it.';return}
 const del=t.closest('[data-rhdel]');if(del){editReads.splice(+del.dataset.rhdel,1);drawHist();$('dHint').textContent='Read removed. Save the book to keep the change.';return}
 if(t.id==='rhNot'){const id=editing;t.disabled=true;if(await markNotRead(id))editBook(id);else t.disabled=false;return}
 if(t.id==='rhAgain'){const id=editing,b=books.get(id);if(!b)return;
  // the finished read moves into the history; this one starts from the beginning today
  const nb=clean({...b,reads:[...(b.reads||[]),{s:b.started||null,f:b.finished}],status:'reading',progress:0,started:today(),finished:null});
  t.disabled=true;try{await put(id,nb);toast(`Started your ${nth(finishes(nb).length+1)} read of “${b.title}”.`,()=>put(id,b));editBook(id)}catch(err){t.disabled=false;toast('Could not save. Please try again.')}}
});
$('cancel').onclick=closeBook;
$('m').addEventListener('click',e=>{if(e.target===$("m"))closeBook()});
// Escape closes the window on top: checked in this order, with the book editor and import last
const ESC_CLOSE=[['cdbDlg'],['koboDlg',()=>closeKobo()],['kidsDlg'],['who',()=>{if($('who').dataset.required!=='1')$('who').classList.remove('on')}],['people'],['away',()=>{clearTimeout(awayPoll);$('away').classList.remove('on')}],['phone'],['dup'],['prt'],['keys'],['@select'],['libf'],['bak',()=>bakShut()],['scan',()=>scanStop()],['share'],['kin'],['pick'],
 ['cvPick',()=>closeCvPick()],['clib'],['inst'],['dl'],['cov'],['srch',()=>closeSearch()],['ent',()=>closeEnt()],['web'],
 ['day',()=>{$('day').classList.remove('on');dayOpen=null}]];
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 for(const [id,close] of ESC_CLOSE){
  if(id==='@select'){if(selMode&&!document.querySelector('.modal.on')){selMode=false;selIds.clear();render();return}continue}
  if($(id).classList.contains('on')){if(close)close();else $(id).classList.remove('on');return}
 }
 closeBook();$('io').classList.remove('on');
});
$('f').addEventListener('submit',async e=>{
 e.preventDefault();if(!canEdit)return;
 // everything the book has, with the form laid over it: what the form doesn't show is kept
 const raw={...(editing&&books.get(editing))};F.forEach(k=>raw[k]=$(k).value);raw.rating=rating;
 const old=editing&&books.get(editing);
 if(!$('kidsRow').hidden)raw.kids=$('kidsChk').checked;
 if(!raw.file&&pendingFile)raw.file=pendingFile;
 raw.tags=cleanTags($('tags').value);raw.moods=editMoods;raw.pace=editPace;
 raw.mode=pmode;raw.progress=progVal();raw.mins=parseHM($('mins').value)||null;raw.cover=editCover;
 let ds=$('dStart').value||'',df=$('dFin').value||'';
 if(old&&editWas&&editWas.b!==old){const was=editWas.v,now=formNow(),b0=editWas.b;
  for(const k of [...F,'rating','cover'])if(now[k]===was[k]&&b0[k]!==old[k])raw[k]=old[k];
  if(now.prog===was.prog){raw.mode=old.mode;raw.progress=old.progress;raw.mins=old.mins}
  if(now.dStart===was.dStart)ds=old.started||'';
  if(now.dFin===was.dFin&&now.status===was.status)df=hasRead(old)||old.status==='dnf'?old.finished||'':''}
 // moving a finished book back to "reading" or "on the shelf" starts it over
 const pv=Number(raw.progress)||0,pg=num(raw.pages);
 const mn=raw.mins,lentBack=old&&old.status==='lent'&&hasRead(old)&&!['read','lent','dnf'].includes(raw.status);
 // (one you'd read before lending it keeps that read in its history)
 if(lentBack){editReads=cleanReads([...editReads,{s:old.started,f:old.finished}]);raw.progress=0;raw.finished=null;raw.started=null;if(ds===(old.started||''))ds=''}
 if(old&&old.status==='read'&&raw.status!=='read'&&raw.status!=='lent'&&(raw.mode==='percent'?pv>=100:raw.mode==='time'?(mn&&pv>=mn):(pg&&pv>=pg))){raw.progress=0;raw.finished=null;if(raw.status==='reading')raw.started=today()}
 // reading dates typed in the editor
 if(ds&&df&&df<ds){$('dHint').textContent='The finish date is before the start date.';$('dHint').classList.add('err');$('dFin').focus();return}
 if(ds>today()||df>today()){$('dHint').textContent='Those dates are in the future.';$('dHint').classList.add('err');return}
 raw.started=ds||null;
 if(df){raw.finished=df;if(raw.status!=='dnf'&&raw.status!=='lent')raw.status='read'}else if(raw.status==='dnf'||raw.status==='lent')raw.finished=null;
 const id=editing||newId();let b=withProgress(clean(raw),raw.progress,old||null);
 if(df&&b.status==='read'){
  b.finished=df;
  // the reading calendar follows: the day it was finished moves to the new date
  const log=(b.log||[]).map(x=>{
   if(old&&old.finished&&x.d===old.finished&&old.finished!==df&&x.p>=100)return {...x,d:df};
   if(x.d===today()&&x.p>=100&&df!==today()&&!(old&&(old.log||[]).some(o=>o.d===today())))return {...x,d:df};
   return x}).filter(x=>!(x.d>df));
  const seen=new Map();for(const x of log)seen.set(x.d,Math.max(seen.get(x.d)||0,x.p));
  b={...b,log:[...seen].map(([d,p])=>({d,p})).sort((x,y)=>x.d.localeCompare(y.d))};
  if(!b.started||b.started>df)b.started=ds||b.log[0]?.d||df;
 }
 if(ds)b.started=ds;
 b={...b,reads:cleanReads(editReads),dnfWhy:b.status==='dnf'?$('dnfWhy').value.trim().slice(0,300):''};
 $('save').disabled=true;
 try{await put(id,b);pendingFile=null;closeBook();toast(old?'Saved changes.':`Added “${b.title}”.`)}
 catch(err){toast(err&&err.code==='quota_exceeded'?'The library is full — remove some books first.':'Could not save. Please try again.')}
 finally{$('save').disabled=false}
});
$('delBtn').onclick=async()=>{
 const id=editing,b=books.get(id);if(!b)return;
 try{await drop(id);closeBook();toast(`Removed “${b.title}”.`,()=>put(id,b))}catch(e){toast('Could not remove it. Please try again.')}
};
$('shelf').addEventListener('click',e=>{const s=e.target.closest('.fb');if(s)openBook(s.dataset.id)});
$('rows').addEventListener('click',e=>{const r=e.target.closest('tr[data-id]');if(!r)return;if(selMode){e.preventDefault();toggleSel(r.dataset.id);return}if(e.target.closest('[data-read]')){e.stopPropagation();openReader(r.dataset.id);return}openBook(r.dataset.id)});
$('rows').addEventListener('keydown',e=>{if(e.key==='Enter'&&!selMode){const r=e.target.closest('tr[data-id]');if(r)openBook(r.dataset.id)}});
$('addBtn').onclick=()=>openBook();
// a search redraws just the list, once per frame however fast you type
let qT=0;$('q').addEventListener('input',()=>{if(!qT)qT=requestAnimationFrame(()=>{qT=0;renderList()})});
['fGenre','fTag','sort'].forEach(id=>$(id).addEventListener('input',()=>renderList()));$('fStatus').addEventListener('input',()=>render());
// genre and tag sit behind a Filters button, which says how many are on (and opens when one is turned on elsewhere,
// such as by clicking a tag, so you can see why the list is shorter; it stays shut if you close it)
let filtN=0;
function filtSync(){const n=[$('fGenre').value,$('fTag').value].filter(Boolean).length;
 $('filtLbl').textContent=n?(n===1?'Filters · 1':`Filters · ${n}`):'Filters';$('filtBtn').classList.toggle('on',!!n);$('filtClear').hidden=!n;
 if(n>filtN&&$('fPanel').hidden)filtOpen(true);filtN=n}
function filtOpen(on){$('fPanel').hidden=!on;$('filtBtn').setAttribute('aria-expanded',String(on))}
$('filtBtn').addEventListener('click',()=>{filtOpen($('fPanel').hidden);if(!$('fPanel').hidden)$('fGenre').focus()});
$('filtClear').addEventListener('click',()=>{$('fGenre').value='';$('fTag').value='';render();$('filtBtn').focus();filtOpen(false)});
// clicking a tag on a book shows every book with that tag
$('rows').addEventListener('click',e=>{const t=e.target.closest('[data-tag]');if(!t)return;e.stopPropagation();$('fTag').value=t.dataset.tag;filtOpen(true);if($('fTag').value!==t.dataset.tag){$('fTag').insertAdjacentHTML('beforeend',`<option>${esc(t.dataset.tag)}</option>`);$('fTag').value=t.dataset.tag}render();$('fTag').scrollIntoView({block:'nearest'})},true);
try{const s=localStorage.getItem(LS+'-sort');if(s)$('sort').value=s}catch(e){}
let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(render,150)});

let actFn=null;
function toast(msg,undo){
 clearTimeout(toastT);$('toastMsg').textContent=msg;undoFn=undo||null;actFn=null;$('toastBtn').textContent='Undo';$('toastBtn').hidden=!undo;
 $('toast').classList.add('on');toastT=setTimeout(()=>$('toast').classList.remove('on'),undo?7000:3200);
}
// background notes don't push aside a note that's waiting for a click
const quietToast=msg=>{if(actFn&&$('toast').classList.contains('on'))return;toast(msg)};
// a note with a button that does something (rather than undoing)
function toastAct(msg,label,fn){
 clearTimeout(toastT);$('toastMsg').textContent=msg;undoFn=null;actFn=fn;$('toastBtn').textContent=label;$('toastBtn').hidden=false;
 $('toast').classList.add('on');toastT=setTimeout(()=>$('toast').classList.remove('on'),10000);
}
// what went wrong, in enough detail to fix it: shown nowhere, copied for a bug report
function errText(e,depth=0){if(!e||depth>2)return '';if(typeof e!=='object')return String(e);
 const line=String(e.stack||'').split('\n').find(l=>/\d+:\d+/.test(l))||'';
 return [e.name&&e.name!=='Error'?e.name:'',e.message||'',e.code?`code ${e.code}`:'',e.status?`status ${e.status}`:'',line.trim()].filter(Boolean).join(' · ')+(e.cause?` ← ${errText(e.cause,depth+1)}`:'')}
function errReport(what,items){return [`Storytime ${typeof APP_VERSION!=='undefined'?APP_VERSION:''} · ${typeof PLATFORM!=='undefined'?PLATFORM:''} · ${navigator.userAgent}`,what,...items].join('\n')}
const fileDesc=f=>f?`${f.name} (${(f.size/1048576).toFixed(2)} MB, ${f.type||'no type'})`:'';
// a note about something that failed, with the details one click away
function toastErr(msg,what,items){const rep=errReport(what,items);console.warn(rep);
 toastAct(msg,'Copy details',async()=>{try{await navigator.clipboard.writeText(rep);toast('Details copied. Paste them into More → Report a problem.')}
  catch(e){prompt('Copy these details for your report:',rep)}})}
$('toastBtn').onclick=async()=>{if(actFn){const f=actFn;actFn=null;$('toast').classList.remove('on');f();return}
 const f=undoFn;undoFn=null;$('toast').classList.remove('on');if(f){try{await f();toast('Restored.')}catch(e){toast('Could not undo.')}}};


// the book form's parts: buttons at the top jump to Details, Reading or Notes & tags (without touching the page's address)
$('f').querySelector('.fsecnav').addEventListener('click',e=>{const b=e.target.closest('[data-fsec]');if(!b)return;
 const h=$(b.dataset.fsec);h.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 const f=h.nextElementSibling&&h.nextElementSibling.querySelector('input,select,textarea,[tabindex="0"]');if(f)setTimeout(()=>f.focus({preventScroll:true}),350)});
