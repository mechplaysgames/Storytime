/* ---------- reading timer: time a reading session, then say how far you got ---------- */
let timerNow=null;try{timerNow=JSON.parse(localStorage.getItem(LS+'-timer')||'null')}catch(e){}
let timerTick=0;
const timerSave=()=>{try{timerNow?localStorage.setItem(LS+'-timer',JSON.stringify(timerNow)):localStorage.removeItem(LS+'-timer')}catch(e){}};
const timerMins=()=>timerNow?Math.max(0,(Date.now()-timerNow.start)/60000):0;
function timerDraw(){
 const on=!!(timerNow&&books.has(timerNow.id));$('timerPill').hidden=!on;clearInterval(timerTick);if(!on)return;
 const b=books.get(timerNow.id);$('timerBook').textContent=b.title;
 const f=()=>{const s=Math.floor((Date.now()-timerNow.start)/1000),h=Math.floor(s/3600),m=Math.floor(s/60)%60;$('timerClock').textContent=(h?h+':'+String(m).padStart(2,'0'):m)+':'+String(s%60).padStart(2,'0')};
 f();timerTick=setInterval(f,1000);
}
function timerStart(id){const b=books.get(id);if(!b||!canEdit)return;
 if(timerNow&&timerNow.id!==id){toast(`Stop the timer for “${books.get(timerNow.id)?.title||'your other book'}” first.`);return}
 timerNow={id,start:Date.now(),p0:pct(b)};timerSave();timerDraw();renderReading();toast(`Timing your reading of “${b.title}”. Stop when you put it down.`)}
function timerStop(){if(!timerNow)return;const b=books.get(timerNow.id);if(!b){timerNow=null;timerSave();timerDraw();return}
 const m=Math.round(timerMins());$('tstopSum').textContent=m>=1?`You read “${b.title}” for ${hm(m)}. How far did you get?`:`That was under a minute. Where did you get to in “${b.title}”?`;
 const T=b.mode==='time',P=b.mode==='percent';$('tstopLbl').textContent=T?'Listened to':P?'At':'Page';
 $('tstopIn').type=T?'text':'number';$('tstopIn').value=T?hmc((b.progress||0)+m):Math.round(b.progress||0);$('tstopIn').placeholder=T?'h:mm':'';
 $('tstopUnit').textContent=T?(b.mins?`of ${hm(b.mins)}`:''):P?'%':b.pages?`of ${b.pages.toLocaleString()}`:'';
 $('tstop').classList.add('on');setTimeout(()=>{$('tstopIn').focus();$('tstopIn').select()},30)}
function timerToggle(){if(timerNow)return timerStop();
 const r=[...books.entries()].filter(([,b])=>b.status==='reading').sort((x,y)=>String(y[1].updated).localeCompare(String(x[1].updated)))[0];
 if(!r){toast('Start reading a book first, then time your sessions.');return}timerStart(r[0])}
$('timerStopBtn').onclick=timerStop;
$('tstopKeep').onclick=()=>$('tstop').classList.remove('on');
$('tstopDiscard').onclick=()=>{timerNow=null;timerSave();timerDraw();$('tstop').classList.remove('on');renderReading();toast('Timer stopped. Nothing was logged.')};
$('tstopSave').onclick=async()=>{const t=timerNow;if(!t)return;const id=t.id,old=books.get(id);if(!old)return;
 const m=Math.max(1,Math.round(timerMins())),v=old.mode==='time'?parseHM($('tstopIn').value):Number($('tstopIn').value)||0;
 $('tstop').classList.remove('on');timerNow=null;timerSave();timerDraw();
 let nb=withProgress(clean(old),v,old);const p1=pct(nb);
 nb={...nb,sessions:cleanSessions([...(old.sessions||[]),{d:today(),m,p0:t.p0??pct(old),p1}])};
 try{await put(id,clean(nb));toast(nb.status==='read'&&old.status!=='read'?`Finished “${nb.title}” — nicely done.`:`Logged ${hm(m)} of reading.`,()=>put(id,old))}catch(e){toast('Could not save. Please try again.')}};
$('tstopIn').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('tstopSave').click()}});
// reading speed from timed sessions: pages (or percent) an hour
function speedOf(b){const ss=(b.sessions||[]).filter(x=>x.p1!=null&&x.p0!=null&&x.p1>x.p0);const mins=ss.reduce((a,x)=>a+x.m,0);if(mins<20)return null;
 const dp=ss.reduce((a,x)=>a+(x.p1-x.p0),0);if(b.mode==='time')return null;
 if(b.pages)return {ph:dp/100*b.pages/mins*60,txt:`~${Math.round(dp/100*b.pages/mins*60)} pages/hour`};return {ph:null,txt:`~${Math.round(dp/mins*60)}% an hour`}}
const minsOn=(b,from,to)=>(b.sessions||[]).filter(x=>x.d>=from&&x.d<=to).reduce((a,x)=>a+x.m,0);

/* ---------- bulk edit: select many books and change them together ---------- */
let selMode=false;const selIds=new Set();
function toggleSel(id,on){if(on??!selIds.has(id))selIds.add(id);else selIds.delete(id);
 if(!document.querySelector('#rows [data-sel],#bgrid [data-sel]')){render();return}
 const yes=selIds.has(id);document.querySelectorAll(`#rows tr[data-id="${CSS.escape(id)}"],#bgrid .gc[data-id="${CSS.escape(id)}"]`).forEach(el=>{el.classList.toggle('sel',yes);const c=el.querySelector('[data-sel]');if(c)c.checked=yes});drawBulk()}
function drawBulk(){
 $('selTog').hidden=!canEdit;$('selTog').setAttribute('aria-pressed',selMode);$('selTog').textContent=selMode?'☑ Selecting…':'☑ Select';
 for(const id of [...selIds])if(!books.has(id))selIds.delete(id);
 $('bulkBar').hidden=!selMode;if(!selMode)return;
 const n=selIds.size;$('bulkN').textContent=`${n} selected`;
 $('bulkSt').innerHTML='<option value="">Set status…</option>'+Object.entries(STATUS).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('');
 $('bulkGenre').innerHTML='<option value="">Set genre…</option>'+GENRES.map(g=>`<option>${esc(g)}</option>`).join('');
 $('bulkBar').querySelectorAll('select,input,button:not(#bulkDone):not(#bulkAll)').forEach(x=>x.disabled=!n);
}
async function bulkApply(fn,msg){
 const ids=[...selIds].filter(id=>books.has(id));if(!ids.length)return;
 const olds=ids.map(id=>[id,books.get(id)]);let n=0;
 for(const [id,b] of olds){const nb=fn(b);if(!nb)continue;try{await put(id,clean(nb));n++}catch(e){}if(col)await new Promise(r=>setTimeout(r,80))}
 toast(msg(n),async()=>{for(const [id,b] of olds)await put(id,b)});
}
$('selTog').onclick=()=>{selMode=!selMode;if(!selMode)selIds.clear();render()};
$('bulkDone').onclick=()=>{selMode=false;selIds.clear();render()};
$('bulkAll').onclick=()=>{const all=view().map(b=>b.id),every=all.every(id=>selIds.has(id));all.forEach(id=>every?selIds.delete(id):selIds.add(id));render()};
$('bulkSt').onchange=()=>{const st=$('bulkSt').value;if(!st)return;bulkApply(b=>{let x={...b,status:st};if(st==='read'&&!b.finished)x.finished=today();
  if(st!=='read')x=moveOn(b,st);if(st==='reading'&&!x.started)x.started=today();if(st==='tbr'&&b.queue==null)x.queue=endOfQueue();return x},n=>`Moved ${n} book${n===1?'':'s'} to ${STATUS[st]}.`)};
$('bulkGenre').onchange=()=>{const g=$('bulkGenre').value;if(!g)return;bulkApply(b=>({...b,genre:g}),n=>`Set the genre of ${n} book${n===1?'':'s'} to ${g}.`)};
$('bulkTagAdd').onclick=()=>{const t=cleanTags($('bulkTag').value);if(!t.length){$('bulkTag').focus();return}bulkApply(b=>({...b,tags:cleanTags([...(b.tags||[]),...t])}),n=>`Tagged ${n} book${n===1?'':'s'} “${t.join(', ')}”.`)};
$('bulkTagRm').onclick=()=>{const t=cleanTags($('bulkTag').value).map(x=>x.toLowerCase());if(!t.length){$('bulkTag').focus();return}bulkApply(b=>(b.tags||[]).some(x=>t.includes(x.toLowerCase()))?{...b,tags:(b.tags||[]).filter(x=>!t.includes(x.toLowerCase()))}:null,n=>`Removed the tag from ${n} book${n===1?'':'s'}.`)};
$('bulkLocSet').onclick=()=>{const l=$('bulkLoc').value.trim();bulkApply(b=>({...b,location:l}),n=>l?`Moved ${n} book${n===1?'':'s'} to “${l}”.`:`Cleared the shelf on ${n} book${n===1?'':'s'}.`)};
$('bulkTag').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('bulkTagAdd').click()}});
$('bulkLoc').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('bulkLocSet').click()}});
$('bulkDesc').onclick=()=>bulkApply(b=>String(b.notes||'').trim()&&!b.desc?{...b,desc:b.notes,notes:''}:null,n=>`Moved the notes of ${n} book${n===1?'':'s'} to the description.`);
$('bulkDel').onclick=async()=>{const ids=[...selIds].filter(id=>books.has(id));if(!ids.length)return;
 const olds=ids.map(id=>[id,books.get(id)]);let n=0;for(const [id] of olds){try{await drop(id);n++}catch(e){}if(col)await new Promise(r=>setTimeout(r,80))}
 selIds.clear();render();toast(`Removed ${n} book${n===1?'':'s'}.`,async()=>{for(const [id,b] of olds)await put(id,b)})};

/* ---------- duplicates: the same book entered twice ---------- */
const DUP_OK=LS+'-dupok';
const dupKeep=()=>{try{return new Set(JSON.parse(localStorage.getItem(DUP_OK)||'[]'))}catch(e){return new Set()}};
function dupGroups(){
 const all=[...books.entries()],parent=new Map(all.map(([id])=>[id,id])),find=x=>{while(parent.get(x)!==x)x=parent.get(x);return x},join=(a,b)=>parent.set(find(a),find(b));
 const why=new Map(),seen=new Map();
 const link=(key,id,w)=>{if(!key)return;const o=seen.get(key);if(o){join(o,id);why.set(find(id),w)}else seen.set(key,id)};
 // an ebook and its audiobook are a pair, each with its own file and place, not the same book twice
 for(const [id,b] of all){const ib=isbnOK(b.isbn||''),au=bookKind(b)==='audio'?'a:':'';if(ib)link(au+'i:'+ib,id,'Same ISBN');
  const t=normT(b.title);if(t.length>1)link(au+'t:'+t+'|'+entKey(splitAuthors(b.author)[0]||''),id,'Same title and author')}
 const g=new Map();for(const [id] of all){const r=find(id);(g.get(r)||g.set(r,[]).get(r)).push(id)}
 const ok=dupKeep();
 return [...g.entries()].filter(([,ids])=>ids.length>1&&!ok.has([...ids].sort().join('|'))).map(([r,ids])=>({ids,why:why.get(r)||'Same title and author'}));
}
const STATUS_RANK={read:7,reading:6,dnf:5,lent:4,tbr:3,unread:2,wishlist:1,interested:0};
const bookScore=b=>Object.values(b).filter(v=>v!==''&&v!=null&&!(Array.isArray(v)&&!v.length)).length+(b.thoughts||[]).length+(b.log||[]).length+(b.cover?3:0)+(b.file?5:0);
function mergeBooks(a,b){
 const o={...a};
 for(const k of ['title','author','isbn','year','pages','pagesEst','publisher','genre','series','seriesN','location','format','lentTo','lentDue','cover','mins','narrator','pace','queue','notes','desc'])if((o[k]==null||o[k]==='')&&b[k]!=null&&b[k]!=='')o[k]=b[k];
 if(!o.rating&&b.rating)o.rating=b.rating;if(b.kids)o.kids=true;
 o.moods=[...new Set([...(a.moods||[]),...(b.moods||[])])];
 // a place belongs to its file: it comes along only with it (or when both copies have the same one)
 if(b.file&&(!a.file||a.file.id===b.file.id))for(const k of ['file','pos','apos','adev','sync','abm'])if(o[k]==null&&b[k]!=null)o[k]=b[k];
 if((STATUS_RANK[b.status]??0)>(STATUS_RANK[a.status]??0)){o.status=b.status;if(b.mode===a.mode||!a.progress){o.mode=b.mode;o.progress=b.progress}}
 if(a.mode===b.mode)o.progress=Math.max(a.progress||0,b.progress||0);
 if(a.notes&&b.notes&&a.notes.trim()!==b.notes.trim())o.notes=a.notes+'\n\n'+b.notes;
 const uniq=(arr,key)=>{const s=new Set();return arr.filter(x=>{const k=key(x);if(s.has(k))return false;s.add(k);return true})};
 o.thoughts=uniq([...(a.thoughts||[]),...(b.thoughts||[])],t=>t.text.trim());
 o.tags=cleanTags([...(a.tags||[]),...(b.tags||[])]);
 // both finished, on different days: the earlier one is an earlier read
 const ends=[a,b].filter(x=>hasRead(x)&&x.finished).sort((x,y)=>x.finished<y.finished?-1:1);
 o.reads=cleanReads(uniq([...(a.reads||[]),...(b.reads||[]),...(ends.length>1&&ends[0].finished!==ends[1].finished?[{s:ends[0].started,f:ends[0].finished}]:[])],r=>r.f));
 o.sessions=uniq([...(a.sessions||[]),...(b.sessions||[])],x=>[x.d,x.m,x.p0,x.p1].join('|')).sort((x,y)=>x.d.localeCompare(y.d));
 o.bm=uniq([...(a.bm||[]),...(b.bm||[])],x=>x.id);o.hl=uniq([...(a.hl||[]),...(b.hl||[])],x=>x.id);
 const lg=new Map();for(const x of [...(a.log||[]),...(b.log||[])])lg.set(x.d,Math.max(lg.get(x.d)||0,x.p));o.log=[...lg].map(([d,p])=>({d,p})).sort((x,y)=>x.d.localeCompare(y.d));
 const mn=(x,y)=>x&&y?(x<y?x:y):x||y,mx=(x,y)=>x&&y?(x>y?x:y):x||y;
 const last=ends[ends.length-1];
 o.started=ends.length>1&&ends[0].finished!==last.finished?last.started:mn(a.started,b.started);o.finished=hasRead({...o,finished:1})&&last?last.finished:o.status==='dnf'?mx(a.finished,b.finished):null;o.added=mn(a.added,b.added);
 return o;
}
async function mergeGroup(ids){
 const bs=ids.map(id=>[id,books.get(id)]).filter(x=>x[1]).sort((x,y)=>bookScore(y[1])-bookScore(x[1]));if(bs.length<2)return 0;
 let m=bs[0][1];for(const [,b] of bs.slice(1))m=mergeBooks(m,b);
 await put(bs[0][0],clean(m));for(const [id] of bs.slice(1)){await drop(id);if(col)await new Promise(r=>setTimeout(r,80))}
 return bs.length-1;
}
function drawDups(){
 const gs=dupGroups();
 $('dupSub').textContent=gs.length?`${gs.length} book${gs.length===1?' seems':'s seem'} to be in your library more than once. Merging keeps everything from both: progress, ratings, thoughts, tags, reading history and covers.`:'No duplicates found. Every book is in your library once.';
 $('dupAll').hidden=!gs.length||!canEdit;
 $('dupList').innerHTML=gs.map(g=>`<div class="dupg" data-ids="${esc(g.ids.join(' '))}"><div class="why">${esc(g.why)}</div><div class="dupbs">${g.ids.map(id=>{const b=books.get(id);
  return `<div class="dupb">${coverHTML(b)}<div><b>${esc(b.title)}</b><br>${esc(b.author||'')}<br><span class="hint" style="margin:0">${esc([STATUS[b.status],b.format,b.isbn?'ISBN '+b.isbn:'',b.added?'added '+fmtD(String(b.added).slice(0,10)):''].filter(Boolean).join(' · '))}</span></div></div>`}).join('')}</div>
  ${canEdit?`<div class="acts"><button type="button" class="sm" data-dupkeep>Keep both</button><button type="button" class="sm pri" data-dupmerge>Merge</button></div>`:''}</div>`).join('');
}
$('dupBtn').onclick=()=>{$('moreMenu').open=false;$('dupMsg').textContent='';drawDups();$('dup').classList.add('on')};
$('dupClose').onclick=()=>$('dup').classList.remove('on');
$('dup').addEventListener('click',async e=>{if(e.target===$('dup')){$('dup').classList.remove('on');return}
 const g=e.target.closest('.dupg');if(!g)return;const ids=g.dataset.ids.split(' ');
 if(e.target.closest('[data-dupkeep]')){const ok=dupKeep();ok.add([...ids].sort().join('|'));try{localStorage.setItem(DUP_OK,JSON.stringify([...ok]))}catch(err){}drawDups();return}
 if(e.target.closest('[data-dupmerge]')){e.target.disabled=true;try{await mergeGroup(ids);$('dupMsg').textContent='Merged.'}catch(err){$('dupMsg').textContent='Couldn’t merge those.'}drawDups()}});
$('dupAll').onclick=async()=>{$('dupAll').disabled=true;let n=0;try{for(const g of dupGroups())n+=await mergeGroup(g.ids)}finally{$('dupAll').disabled=false}$('dupMsg').textContent=`Merged ${n} duplicate${n===1?'':'s'}.`;drawDups()};

/* ---------- print a list ---------- */
const PRT_COLS=[['author','Author',1],['series','Series',0],['year','Year',0],['pages','Pages',0],['isbn','ISBN',0],['status','Status',1],['location','Shelf',0],['rating','Rating',0],['tags','Tags',0],['box','Tick box',0]];
$('printBtn').onclick=()=>{$('moreMenu').open=false;
 const c={};for(const b of books.values())c[b.status]=(c[b.status]||0)+1;
 $('prtList').innerHTML=`<option value="view">What’s shown in the library now (${view().length})</option><option value="all">Whole library (${books.size})</option>`+Object.entries(STATUS).filter(([k])=>c[k]).map(([k,v])=>`<option value="${k}">${esc(v)} (${c[k]})</option>`).join('');
 let saved={};try{saved=JSON.parse(localStorage.getItem(LS+'-prtcols')||'{}')}catch(e){}
 $('prtCols').innerHTML=PRT_COLS.map(([k,l,d])=>`<label><input type="checkbox" data-pc="${k}"${(saved[k]??d)?' checked':''}> ${l}</label>`).join('');
 const sync=()=>{const v=$('prtList').value;$('prtTitle').value=`${appName||'Storytime'} — ${v==='view'?'My books':v==='all'?'Whole library':STATUS[v]}`};sync();$('prtList').onchange=sync;
 $('prtMsg').textContent='';$('prt').classList.add('on')};
$('prtClose').onclick=()=>$('prt').classList.remove('on');
$('prt').addEventListener('click',e=>{if(e.target===$('prt'))$('prt').classList.remove('on')});
$('prtGo').onclick=()=>{
 const v=$('prtList').value,cols=[...$('prtCols').querySelectorAll('[data-pc]')].filter(x=>x.checked).map(x=>x.dataset.pc);
 try{localStorage.setItem(LS+'-prtcols',JSON.stringify(Object.fromEntries(PRT_COLS.map(([k])=>[k,cols.includes(k)]))))}catch(e){}
 let list=v==='view'?view():[...books.entries()].map(([id,b])=>({id,...b})).filter(b=>v==='all'||b.status===v);
 const so=$('prtSort').value,last=a=>(splitAuthors(a)[0]||'').split(' ').pop()||'';
 if(so==='title')list.sort((a,b)=>a.title.replace(/^(the|a|an)\s+/i,'').localeCompare(b.title.replace(/^(the|a|an)\s+/i,'')));
 else if(so==='author')list.sort((a,b)=>last(a.author).localeCompare(last(b.author))||(a.series||'').localeCompare(b.series||'')||(a.seriesN??0)-(b.seriesN??0)||a.title.localeCompare(b.title));
 else if(so==='series')list.sort((a,b)=>(!a.series)-(!b.series)||serKey(a.series||'').localeCompare(serKey(b.series||''))||(a.seriesN??0)-(b.seriesN??0)||a.title.localeCompare(b.title));
 const cell={author:b=>esc(b.author||''),series:b=>esc(serLabel(b)),year:b=>esc(b.year??''),pages:b=>b.pages?b.pages.toLocaleString():b.mins?esc(hm(b.mins)):'',isbn:b=>esc(b.isbn||''),status:b=>esc(STATUS[b.status]+(b.status==='lent'&&b.lentTo?' · '+b.lentTo:'')),
  location:b=>esc(b.location||''),rating:b=>b.rating?'★'.repeat(Math.floor(b.rating))+(b.rating%1?' '+fmtR(b.rating):''):'',tags:b=>esc((b.tags||[]).join(', ')),box:()=>'<i></i>'};
 const num=new Set(['year','pages']),head={box:''};
 $('printArea').innerHTML=`<h1>${esc($('prtTitle').value)}</h1><p class="sub">${list.length} book${list.length===1?'':'s'} · ${esc(fmtD(today()))}</p>
  <table><thead><tr>${cols.includes('box')?'<th class="box"></th>':''}<th>Title</th>${cols.filter(c=>c!=='box').map(c=>`<th${num.has(c)?' class="n"':''}>${esc(head[c]??PRT_COLS.find(x=>x[0]===c)[1])}</th>`).join('')}</tr></thead>
  <tbody>${list.map(b=>`<tr>${cols.includes('box')?`<td class="box">${cell.box()}</td>`:''}<td>${esc(b.title)}</td>${cols.filter(c=>c!=='box').map(c=>`<td${num.has(c)?' class="n"':''}>${cell[c](b)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
 $('prt').classList.remove('on');document.body.classList.add('printing');
 const done=()=>{document.body.classList.remove('printing');removeEventListener('afterprint',done)};addEventListener('afterprint',done);
 try{window.print()}catch(e){done();toast('Printing isn’t available in this window.')}
 setTimeout(()=>{if(document.body.classList.contains('printing')&&!matchMedia('print').matches)done()},60e3);
};

/* ---------- keyboard shortcuts ---------- */
$('keysBtn').onclick=()=>{$('moreMenu').open=false;$('keys').classList.add('on')};
$('keysClose').onclick=()=>$('keys').classList.remove('on');
$('keys').addEventListener('click',e=>{if(e.target===$('keys'))$('keys').classList.remove('on')});
let kGo=0;
document.addEventListener('keydown',e=>{
 if(e.metaKey||e.ctrlKey||e.altKey)return;
 const a=document.activeElement,typing=/INPUT|TEXTAREA|SELECT/.test(a?.tagName||'')||a?.isContentEditable;
 if(typing||document.querySelector('.modal.on')||!$('reader').hidden||$('moreMenu').open)return;
 const k=e.key;
 if(kGo&&Date.now()-kGo<1500){kGo=0;const to={l:'#library',c:'#calendar',y:'#years',a:'#authors',d:'#discover',p:'#publishers'}[k.toLowerCase()];if(to){e.preventDefault();location.hash=to}return}
 if(k==='g'){kGo=Date.now();return}
 if(k==='?'){e.preventDefault();$('keys').classList.add('on');return}
 if(k==='n'&&canEdit){e.preventDefault();openBook();return}
 if(k==='s'&&canEdit){e.preventDefault();scanStart(false);return}
 if(k==='r'){e.preventDefault();$('pickBtn').click();return}
 if(k==='t'&&typeof timerToggle==='function'){e.preventDefault();timerToggle();return}
 if(['j','k','e','x','Enter'].includes(k)&&curView==='books'){
  const items=[...document.querySelectorAll(bview==='grid'?'#bgrid .gc':'#rows tr[data-id]')].filter(x=>x.offsetParent);if(!items.length)return;
  let i=items.findIndex(x=>x.classList.contains('kfocus'));
  if(k==='j'||k==='k'){e.preventDefault();items.forEach(x=>x.classList.remove('kfocus'));if(k==='j'&&i>=items.length-1&&document.querySelector(`[data-more="${bview==='grid'?'grid':'rows'}"]`)){showMore(bview==='grid'?'grid':'rows');items.push(...[...document.querySelectorAll(bview==='grid'?'#bgrid .gc':'#rows tr[data-id]')].slice(items.length))}
   i=k==='j'?Math.min(items.length-1,i+1):Math.max(0,i<0?0:i-1);
   const el=items[i];el.classList.add('kfocus');el.focus({preventScroll:true});el.scrollIntoView({block:'nearest'});return}
  const cur=items[i]||(a&&a.closest&&a.closest('[data-id]'));if(!cur||!cur.dataset.id)return;
  if(k==='x'&&canEdit){e.preventDefault();if(!selMode){selMode=true}toggleSel(cur.dataset.id);requestAnimationFrame(()=>{const el=document.querySelector(`${bview==='grid'?'#bgrid .gc':'#rows tr'}[data-id="${CSS.escape(cur.dataset.id)}"]`);if(el){el.classList.add('kfocus');el.focus({preventScroll:true})}});return}
  if(k==='e'&&canEdit){e.preventDefault();editBook(cur.dataset.id);return}
  if(k==='e'||(k==='Enter'&&!selMode&&a===document.body)){e.preventDefault();openBook(cur.dataset.id)}}
});

