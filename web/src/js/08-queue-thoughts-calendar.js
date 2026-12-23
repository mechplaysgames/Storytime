/* ---------- Claude fill-in ---------- */
$('aiBtn').onclick=async()=>{
 const s=await claude.use('sample');if(!s){$('aiBtn').hidden=true;return}
 const title=$('title').value.trim(),author=$('author').value.trim(),isbn=$('isbn').value.trim();
 if(!title&&!isbn){$('aiMsg').textContent='Type a title or ISBN first.';return}
 $('aiBtn').disabled=true;$('aiMsg').textContent='Looking it up…';const no=editNo;
 const prompt=`You are a librarian. Identify this book and give its catalog details.\nTitle: ${title||'(unknown)'}\nAuthor: ${author||'(unknown)'}\nISBN: ${isbn||'(unknown)'}\n`+
  `Answer with JSON only: {"title":string,"author":string,"isbn":string (ISBN-13 of a common edition, or ""),"year":number (first published),"pages":number (typical edition),"publisher":string,"genre":string (one or two words, e.g. "Science fiction"),"known":boolean}. Use "" or 0 for anything you are not confident about. Set known to false if you cannot identify the book.`;
 try{
  let r;
  if(typeof s.json==='function')r=await s.json(prompt,{modelTier:'quick'});
  else{const t=(await s(prompt,{modelTier:'quick'})).text;r=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}
  if(no!==editNo)return; // the form shows another book now
  if(!r||r.known===false){$('aiMsg').textContent='Claude could not identify that book. Try adding the author.';return}
  let n=0;for(const k of ['title','author','isbn','year','pages','publisher','genre']){const v=r[k];if(v&&!$(k).value.trim()){$(k).value=String(v).slice(0,300);n++}}
  $('aiMsg').textContent=n?`Filled ${n} field${n>1?'s':''}. Check them before saving.`:'Nothing new to fill in.';
 }catch(e){
  if(e&&e.code==='not_granted'){$('aiBtn').hidden=true}
  if(no===editNo)$('aiMsg').textContent=e&&e.code==='rate_limited'?'Too many lookups — wait a minute.':'The lookup did not work this time.';
 }finally{$('aiBtn').disabled=false}
};

/* ---------- up next: TBR queue + interested ---------- */
let tbrN=CHUNK;
document.addEventListener('click',e=>{if(e.target.closest('[data-qmore]')){tbrN+=CHUNK;renderNext()}});
const tbrSorted=()=>statusRows('tbr').slice()
 .sort((a,b)=>(a.queue??1e15)-(b.queue??1e15)||String(a.added).localeCompare(String(b.added)));
function renderNext(){
 const tbr=tbrSorted(),int=statusRows('interested').slice().sort((a,b)=>String(b.added).localeCompare(String(a.added)));
 $('tbrCount').textContent=tbr.length?`${tbr.length} book${tbr.length>1?'s':''}${tbr.some(b=>b.pages)?' · '+tbr.reduce((s,b)=>s+(b.pages||0),0).toLocaleString()+' pages':''}`:'';
 $('intCount').textContent=int.length?`${int.length}`:'';
 $('tbrQuick').hidden=$('intQuick').hidden=!canEdit;
 if($('nextBand').classList.contains('offpage')){$('tbrList').innerHTML=$('intList').innerHTML='';return}
 $('tbrList').innerHTML=tbr.length?tbr.slice(0,tbrN).map((b,i)=>`<li class="qi" data-id="${esc(b.id)}"${canEdit?' draggable="true"':''}><span class="n">${i+1}</span>${coverHTML(b)}
   <div><div class="t" data-open>${esc(b.title)}</div><div class="a">${esc(b.author)}${b.pages?' · '+b.pages.toLocaleString()+' pp':''}</div></div>
   ${canEdit?`<div class="ops"><button type="button" class="ic" data-up aria-label="Move up"${i?'':' disabled'}>↑</button><button type="button" class="ic" data-down aria-label="Move down"${i<tbr.length-1?'':' disabled'}>↓</button><button type="button" class="pri" data-start>Start reading</button><button type="button" data-tointerest>Not now</button></div>`:''}</li>`).join('')+(tbr.length>tbrN?`<li class="morer"><button type="button" class="lnk" data-qmore>Show ${Math.min(CHUNK,tbr.length-tbrN).toLocaleString()} more · ${(tbr.length-tbrN).toLocaleString()} to go</button></li>`:'')
  :'<li class="qempty">Nothing queued. Add a title above, or promote something from Interested.</li>';
 $('intList').innerHTML=int.length?int.map(b=>`<li class="qi" data-id="${esc(b.id)}">${coverHTML(b)}
   <div><div class="t" data-open>${esc(b.title)}</div><div class="a">${esc(b.author)}</div>${b.notes||b.desc?`<div class="why">${esc((b.notes||b.desc).split('\n')[0])}</div>`:''}</div>
   ${canEdit?`<div class="ops"><button type="button" class="pri" data-totbr>Add to TBR</button><button type="button" data-drop aria-label="Remove ${esc(b.title)}">Remove</button></div>`:''}</li>`).join('')
  :'<li class="qempty">Heard about a book? Drop it here so you don’t forget it.</li>';
}
const endOfQueue=()=>{const q=tbrSorted().map(b=>b.queue).filter(v=>v!=null);return q.length?Math.max(...q)+1000:1000};
async function quickAdd(input,status){
 const raw=input.value.trim();if(!raw||!canEdit)return;
 const [title,author]=titleBy(raw);
 const dup=[...books.values()].find(b=>b.title.toLowerCase()===title.trim().toLowerCase()&&(!author||b.author.toLowerCase()===author.trim().toLowerCase()));
 if(dup){toast(`“${dup.title}” is already in your library — use its card to move it.`);return}
 const b=clean({title,author,status});if(status==='tbr')b.queue=endOfQueue();
 try{await put(newId(),b);input.value='';toast(`Added “${b.title}” to ${STATUS[status]}.`)}catch(e){toast('Could not add it. Please try again.')}
}
$('tbrQuick').addEventListener('submit',e=>{e.preventDefault();quickAdd($('tbrIn'),'tbr')});
$('intQuick').addEventListener('submit',e=>{e.preventDefault();quickAdd($('intIn'),'interested')});
// move one book to sit between its new neighbours: a single write, whatever the queue length
async function placeAt(id,toIndex){
 const q=tbrSorted().filter(b=>b.id!==id);toIndex=Math.max(0,Math.min(q.length,toIndex));
 const before=q[toIndex-1],after=q[toIndex];
 const lo=before?(before.queue??(toIndex-1)*1000):null,hi=after?(after.queue??toIndex*1000):null;
 const v=lo==null&&hi==null?1000:lo==null?hi-1000:hi==null?lo+1000:(lo+hi)/2;
 const b=books.get(id);if(!b)return;
 // if neighbours were never numbered, number the whole queue once
 if(q.some(x=>x.queue==null)||lo===hi){const all=[...q];all.splice(toIndex,0,{id,...b});for(let i=0;i<all.length;i++){const x=books.get(all[i].id);if(x&&x.queue!==(i+1)*1000)await put(all[i].id,clean({...x,queue:(i+1)*1000}))}return}
 try{await put(id,clean({...b,queue:v}))}catch(e){toast('Could not reorder. Please try again.')}
}
async function setStatus(id,status,extra={},msg){
 const old=books.get(id);if(!old)return;
 let nb=clean({...old,status,...extra});
 if(status==='reading'&&!nb.started)nb.started=today();
 try{await put(id,nb);if(msg)toast(msg,undoOf(id,old,nb))}catch(e){toast('Could not save. Please try again.')}
}
['tbrList','intList'].forEach(lid=>$(lid).addEventListener('click',e=>{
 const li=e.target.closest('.qi');if(!li)return;const id=li.dataset.id,b=books.get(id);if(!b)return;
 if(e.target.closest('[data-open]'))return openBook(id);
 const idx=tbrSorted().findIndex(x=>x.id===id);
 if(e.target.closest('[data-up]'))return placeAt(id,idx-1);
 if(e.target.closest('[data-down]'))return placeAt(id,idx+1);
 if(e.target.closest('[data-start]'))return setStatus(id,'reading',{},`Started “${b.title}”. Happy reading!`);
 if(e.target.closest('[data-tointerest]'))return setStatus(id,'interested',{},`Moved “${b.title}” to Interested.`);
 if(e.target.closest('[data-totbr]'))return setStatus(id,'tbr',{queue:endOfQueue()},`Added “${b.title}” to your TBR.`);
 if(e.target.closest('[data-drop]'))return drop(id).then(()=>toast(`Removed “${b.title}”.`,()=>put(id,b))).catch(()=>toast('Could not remove it.'));
}));
// drag to reorder the TBR
let dragId=null;
// only things meant to be dragged can be: a quick click on a cover or link otherwise starts a tiny drag,
// and in the desktop app on Wayland a stuck drag stops the window taking clicks
document.addEventListener('dragstart',e=>{const el=e.target.nodeType===1?e.target:e.target.parentElement;if(!el||el.closest('[draggable="true"],input,textarea'))return;e.preventDefault()},true);
$('tbrList').addEventListener('dragstart',e=>{const li=e.target.closest('.qi');if(!li)return;dragId=li.dataset.id;li.classList.add('drag');e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',dragId)}catch(_){}});
$('tbrList').addEventListener('dragend',()=>{dragId=null;document.querySelectorAll('#tbrList .qi').forEach(x=>x.classList.remove('drag','over'))});
$('tbrList').addEventListener('dragover',e=>{if(!dragId)return;e.preventDefault();const li=e.target.closest('.qi');document.querySelectorAll('#tbrList .qi.over').forEach(x=>x!==li&&x.classList.remove('over'));if(li&&li.dataset.id!==dragId)li.classList.add('over')});
$('tbrList').addEventListener('drop',e=>{e.preventDefault();if(!dragId)return;const li=e.target.closest('.qi');const ids=tbrSorted().map(b=>b.id).filter(x=>x!==dragId);
 const full=tbrSorted().map(b=>b.id),from=full.indexOf(dragId);
 let to=ids.length;if(li&&li.dataset.id!==dragId){const over=full.indexOf(li.dataset.id);to=ids.indexOf(li.dataset.id)+(from<over?1:0)}
 const id=dragId;dragId=null;placeAt(id,to)});

/* ---------- thoughts: notes pinned to a place in the book ---------- */
let thSort='place',thEditing=null;
// where the reader is right now, from the form (so unsaved progress counts too)
function formPlace(){
 const pages=num($('pages').value),v=progVal();
 if(pmode==='percent')return {p:clampP(v),page:pages?Math.round(v/100*pages):null};
 if(pmode==='time'){const mins=parseHM($('mins').value);return {p:mins?clampP(v/mins*100):null,page:null}}
 return {p:pages?clampP(v/pages*100):null,page:Math.round(v)};
}
const usePages=()=>!!num($('pages').value)&&pmode==='pages';
function resetThPos(){const f=formPlace();$('thPos').value=usePages()?(f.page??0):Math.round(f.p??0);syncThUnit()}
function syncThUnit(){
 const pages=num($('pages').value),v=Number($('thPos').value)||0;
 $('thPos').max=usePages()?pages:100;
 $('thUnit').textContent=usePages()?`of ${pages.toLocaleString()} pages · ${Math.round(Math.min(100,v/pages*100))}%`:'% through'+(pages?` · about page ${Math.round(Math.min(100,v)/100*pages)}`:'');
}
$('thPos').addEventListener('input',syncThUnit);
$('thPos').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addThought()}});
$('thText').addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();addThought()}});
const placeLbl=t=>t.page!=null&&t.page>0?{big:`p. ${t.page.toLocaleString()}`,small:t.p!=null?`${Math.round(t.p)}% in`:''}:{big:t.p!=null?`${Math.round(t.p)}%`:'—',small:t.p!=null?'through':''};
const when=iso=>{const d=new Date(iso);return isNaN(d)?'':d.toLocaleDateString(I18N.locale,{month:'short',day:'numeric',year:'numeric'})+' · '+d.toLocaleTimeString(I18N.locale,{hour:'numeric',minute:'2-digit'})};
function renderThoughts(){
 const b=editing&&books.get(editing),list=b?[...(b.thoughts||[])]:[];
 $('thNew').hidden=!b||!canEdit;$('thNote').hidden=!!b||!canEdit;
 $('thCount').textContent=list.length?`· ${list.length}`:'';
 document.querySelectorAll('#thSec .seg button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.s===thSort));
 if(thSort==='place')list.sort((x,y)=>(x.p??101)-(y.p??101)||x.at.localeCompare(y.at));else list.sort((x,y)=>y.at.localeCompare(x.at));
 // timeline of the book: how far you are, and a dot for each thought
 const now=b?pct(b):0;
 $('thLine').hidden=!b||!list.length;
 $('thLine').innerHTML=`<span class="trk"></span><span class="now" style="width:${now.toFixed(1)}%"></span>`+
  list.filter(t=>t.p!=null).map(t=>`<button type="button" class="dot" data-go="${esc(t.id)}" style="left:${t.p}%" title="${esc(placeLbl(t).big+': '+t.text.slice(0,80))}" aria-label="${esc(placeLbl(t).big+': '+t.text.slice(0,80))}"></button>`).join('')+
  `<span class="end" style="left:0">Start</span><span class="end" style="right:0">End</span>`;
 $('thList').innerHTML=list.length?list.map(t=>{const l=placeLbl(t);
  return `<article class="th" id="th-${esc(t.id)}" data-id="${esc(t.id)}"><div class="thpos"><b>${esc(l.big)}</b><span>${esc(l.small)}</span>${t.p!=null?`<div class="bar"><i style="width:${t.p}%"></i></div>`:''}</div>
   <div class="thbody">${thEditing===t.id?`<textarea data-edit>${esc(t.text)}</textarea><div class="thmeta"><button type="button" class="pri" data-save>Save</button><button type="button" data-cancel>Cancel</button></div>`
    :`<p>${esc(t.text)}</p><div class="thmeta"><span>${esc(when(t.at))}${t.edited?' · edited':''}</span>${canEdit?'<button type="button" data-ed>Edit</button><button type="button" data-del>Delete</button>':''}</div>`}</div></article>`}).join('')
  :(b?'<p class="hint">No thoughts yet. Jot one down whenever something strikes you — it’ll be pinned to where you are in the book.</p>':'');
}
async function saveThoughts(id,thoughts,undoMsg,prev){
 const b=books.get(id);if(!b)return false;
 try{await put(id,clean({...b,thoughts}));if(undoMsg)toast(undoMsg,()=>put(id,clean({...books.get(id)||b,thoughts:prev})));return true}
 catch(e){toast(e&&e.code==='quota_exceeded'?'Storage is full.':'Could not save the thought. Please try again.');return false}
}
async function addThought(){
 const id=editing,b=id&&books.get(id),text=$('thText').value.trim();if(!b||!canEdit)return;
 if(!text){$('thText').focus();return}
 const pages=num($('pages').value),v=Math.max(0,Number($('thPos').value)||0);
 const place=usePages()?{page:Math.min(v,pages),p:clampP(v/pages*100)}:{p:clampP(v),page:pages?Math.round(Math.min(v,100)/100*pages):null};
 $('thAdd').disabled=true;
 const ok=await saveThoughts(id,[...(b.thoughts||[]),{id:newId(),text,at:new Date().toISOString(),...place}]);
 $('thAdd').disabled=false;if(ok){$('thText').value='';resetThPos();renderThoughts()}
}
$('thAdd').onclick=addThought;
document.querySelector('#thSec .seg').addEventListener('click',e=>{const s=e.target.closest('[data-s]');if(s){thSort=s.dataset.s;renderThoughts()}});
$('thLine').addEventListener('click',e=>{const d=e.target.closest('[data-go]');if(!d)return;const el=$('th-'+d.dataset.go);if(el){el.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1400)}});
$('thList').addEventListener('click',async e=>{
 const art=e.target.closest('.th');if(!art)return;const tid=art.dataset.id,id=editing,b=books.get(id);if(!b)return;
 const list=b.thoughts||[];
 if(e.target.closest('[data-ed]')){thEditing=tid;renderThoughts();art.ownerDocument.querySelector('#th-'+tid+' textarea')?.focus();return}
 if(e.target.closest('[data-cancel]')){thEditing=null;renderThoughts();return}
 if(e.target.closest('[data-save]')){const txt=art.querySelector('[data-edit]').value.trim();if(!txt)return;
  thEditing=null;await saveThoughts(id,list.map(t=>t.id===tid?{...t,text:txt,edited:new Date().toISOString()}:t));renderThoughts();return}
 if(e.target.closest('[data-del]')){await saveThoughts(id,list.filter(t=>t.id!==tid),'Thought deleted.',list);renderThoughts()}
});
['progress','progRange','pages'].forEach(k=>$(k).addEventListener('input',()=>{if(!$('thText').value)resetThPos()}));
document.querySelectorAll('.prog .seg button').forEach(b=>b.addEventListener('click',()=>{if(!$('thText').value)resetThPos()}));

/* ---------- reading calendar ---------- */
let calY=new Date().getFullYear(),calM=new Date().getMonth(),dayOpen=null;
// date -> {bookId: {p, done, start}}
// answers that only change when the books do, worked out once per change
var booksVer=0;
function memoB(f){var k1,k2,v;return function(){if(k1!==books||k2!==booksVer){k1=books;k2=booksVer;v=f()}return v}}
function activity(){return activityM()}
var activityM=memoB(function(){
 const a={};const add=(d,id,k,v)=>{if(!d)return;(a[d]=a[d]||{});(a[d][id]=a[d][id]||{})[k]=v};
 for(const [id,b] of books){(b.log||[]).forEach(x=>add(x.d,id,'p',x.p));if(hasRead(b))add(b.finished,id,'done',true);add(b.started,id,'start',true);(b.reads||[]).forEach(r=>{add(r.f,id,'done',true);add(r.s,id,'start',true)})}
 return a;
});
// percent of a book read by the end of a day, and how much that day added
function dayPct(b,key,v){
 const prev=new Date(key+'T12:00');prev.setDate(prev.getDate()-1);
 const p=v&&v.done?100:Math.round(pctAt(b,key)),before=(b.reads||[]).some(r=>r.f===ymd(prev))||(b.reads||[]).some(r=>r.s===key)?0:Math.round(pctAt(b,ymd(prev)));
 // books tracked by pages are shown as the page reached and pages read that day
 if(b.mode!=='percent'&&b.pages>0){const pg=Math.round(b.pages*p/100),pg0=Math.round(b.pages*before/100),g=Math.max(0,pg-pg0);
  return {p,gain:Math.max(0,p-before),short:`p.${pg}`,html:`<i class="pp">p.</i>${pg}`,long:`Page ${pg} of ${b.pages} by the end of the day`,more:g>0?`+${g} page${g===1?'':'s'} that day`:''}}
 if(b.mode==='time'&&b.mins>0){const t=Math.round(b.mins*(v&&v.done?100:pctAt(b,key))/100),g=Math.max(0,t-Math.round(b.mins*before/100));
  return {p,gain:Math.max(0,p-before),short:hm(t),html:hm(t),long:`${hm(t)} of ${hm(b.mins)} listened by the end of the day`,more:g>0?`+${hm(g)} that day`:''}}
 const g=Math.max(0,p-before);
 return {p,gain:g,short:`${p}%`,html:`${p}%`,long:`${p}% read by the end of the day`,more:g>0?`+${g}% that day`:''};
}
function renderCal(){
 if(document.querySelector('.calpg.offpage'))return;
 const act=activity(),first=new Date(calY,calM,1),days=new Date(calY,calM+1,0).getDate(),lead=first.getDay(),t=today();
 $('calMonth').textContent=first.toLocaleDateString(I18N.locale,{month:'long',year:'numeric'});
 const wd=[...Array(7)].map((_,i)=>new Date(2026,10,1+i).toLocaleDateString(I18N.locale,{weekday:'short'}));
 const cells=[];
 for(let i=0;i<lead;i++)cells.push('<div class="day out" aria-hidden="true"></div>');
 const small=matchMedia('(max-width:700px)').matches,maxC=small?2:3;
 let readDays=0,done=new Set();
 for(let d=1;d<=days;d++){
  const key=ymd(new Date(calY,calM,d)),entries=Object.entries(act[key]||{}).filter(([id])=>books.has(id));
  if(entries.length)readDays++;entries.forEach(([id,v])=>{if(v.done)done.add(id)});
  entries.sort((x,y)=>(y[1].done?1:0)-(x[1].done?1:0));
  // each cover carries how far into the book you were by the end of the day
  const shown=entries.slice(0,maxC).map(([id,v],i)=>{const b=books.get(id),pr=dayPct(b,key,v);
   return coverHTML(b,v.done?'done':'').replace('style="','style="--r:'+((hash(id+key)%7)-3)+'deg;').replace(/<\/div>$/,
    `<span class="cpct" title="${esc(`${b.title}: ${pr.long}${pr.more?` (${pr.more})`:''}`)}">${pr.html}</span></div>`)});
  const label=`${new Date(calY,calM,d).toLocaleDateString(I18N.locale,{weekday:'long',month:'long',day:'numeric'})}: `+(entries.length?entries.map(([id,v])=>{const b=books.get(id);return b.title+(v.done?' (finished)':` (${dayPct(b,key,v).short.replace(/^p\./,'page ')})`)}).join(', '):'no reading logged');
  cells.push(`<button class="day${key===t?' today':''}" data-d="${key}" aria-label="${esc(label)}"><span class="dn">${d}</span>${entries.length?`<span class="covers">${shown.join('')}${entries.length>maxC?`<span class="more">+${entries.length-maxC}</span>`:''}</span>`:''}</button>`);
 }
 while(cells.length%7)cells.push('<div class="day out" aria-hidden="true"></div>');
 $('cal').innerHTML=wd.map(w=>`<div class="wd">${esc(w)}</div>`).join('')+cells.join('');
 // current streak of consecutive reading days, ending today or yesterday
 let streak=0,c=new Date();if(!act[ymd(c)])c.setDate(c.getDate()-1);
 while(act[ymd(c)]&&Object.keys(act[ymd(c)]).some(id=>books.has(id))){streak++;c.setDate(c.getDate()-1)}
 const mFrom=ymd(new Date(calY,calM,1)),mTo=ymd(new Date(calY,calM+1,0)),tm=[...books.values()].reduce((a,b)=>a+minsOn(b,mFrom,mTo),0);
 $('calSum').textContent=[`${readDays} reading day${readDays===1?'':'s'}`,`${done.size} finished this month`,tm?`${hm(tm)} timed`:'',streak>1?`${streak}-day streak`:''].filter(Boolean).join(' · ');
 if(dayOpen)renderDay();
}
$('calPrev').onclick=()=>{calM--;if(calM<0){calM=11;calY--}renderCal()};
$('calNext').onclick=()=>{calM++;if(calM>11){calM=0;calY++}renderCal()};
$('calToday').onclick=()=>{const n=new Date();calY=n.getFullYear();calM=n.getMonth();renderCal()};
$('cal').addEventListener('click',e=>{const d=e.target.closest('.day[data-d]');if(d){dayOpen=d.dataset.d;renderDay();$('day').classList.add('on');$('dayMsg').textContent=''}});
function renderDay(){
 const key=dayOpen,a=(activity()[key])||{};
 $('dayTitle').textContent=new Date(key+'T12:00').toLocaleDateString(I18N.locale,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
 const ids=Object.keys(a).filter(id=>books.has(id));
 $('dayList').innerHTML=ids.length?ids.map(id=>{const b=books.get(id),v=a[id];
  const pr=dayPct(b,key,v);
  const tm=minsOn(b,key,key);const what=[v.start?'Started':'',v.done?'Finished':pr.long,!v.done?pr.more:'',tm?`⏱ ${hm(tm)}`:''].filter(Boolean).join(' · ');
  return `<div class="dl" data-id="${esc(id)}">${coverHTML(b,v.done?'done':'')}<div><div class="t">${esc(b.title)}</div><div class="a">${esc(b.author)}</div><div class="hint">${esc(what)}</div></div>
   ${canEdit&&v.p!=null&&!v.done?'<button type="button" data-rm>Remove</button>':'<button type="button" data-open>Open</button>'}</div>`}).join('')
  :'<p class="hint">No reading logged on this day.</p>';
 $('dayAdd').hidden=!canEdit||key>today();
 // only books you're reading now can be logged on a day
 const opts=[...books.entries()].filter(([id,b])=>!a[id]&&b.status==='reading').sort((x,y)=>x[1].title.localeCompare(y[1].title));
 $('dayBook').innerHTML=opts.length?opts.map(([id,b])=>`<option value="${esc(id)}">${esc(b.title)}</option>`).join(''):'<option value="">No other books being read</option>';
 $('dayBook').disabled=!opts.length;$('dayGo').disabled=!opts.length;
}
// back-fill: mark a book as read on a past day, at the progress it had then
$('dayGo').onclick=async()=>{
 const id=$('dayBook').value,b=books.get(id),key=dayOpen;if(!b||!key)return;
 const log=[...(b.log||[])].sort((x,y)=>x.d.localeCompare(y.d));
 const before=log.filter(x=>x.d<key).pop(),p=before?before.p:(log.length?Math.max(0,log[0].p-1):Math.round(pct(b)));
 log.push({d:key,p});log.sort((x,y)=>x.d.localeCompare(y.d));
 const nb=clean({...b,log});if(!nb.started||key<nb.started)nb.started=key;
 if(NOT_STARTED.includes(nb.status))nb.status='reading';
 $('dayGo').disabled=true;
 try{await put(id,nb);$('dayMsg').textContent=`Added “${b.title}”.`}catch(e){$('dayMsg').textContent='Could not save. Please try again.'}finally{$('dayGo').disabled=false}
};
$('dayList').addEventListener('click',async e=>{
 const row=e.target.closest('.dl');if(!row)return;const id=row.dataset.id,b=books.get(id);if(!b)return;
 if(e.target.closest('[data-open]')){$('day').classList.remove('on');dayOpen=null;return openBook(id)}
 if(e.target.closest('[data-rm]')){
  const nb=clean({...b,log:(b.log||[]).filter(x=>x.d!==dayOpen)});
  if(nb.started===dayOpen){const f=nb.log[0];nb.started=f?f.d:(b.status==='reading'?b.started:null)}
  try{await put(id,nb);toast(`Removed “${b.title}” from this day.`,()=>put(id,b))}catch(err){$('dayMsg').textContent='Could not save. Please try again.'}
 }
});
$('dayClose').onclick=()=>{$('day').classList.remove('on');dayOpen=null};
$('day').addEventListener('click',e=>{if(e.target===$('day')){$('day').classList.remove('on');dayOpen=null}});

