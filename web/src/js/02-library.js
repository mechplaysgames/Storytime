/* ---------- storage: shared db when available, else this browser ---------- */
const local={load(){try{return JSON.parse(localStorage.getItem(LS)||'{}')}catch(e){return {}}},
 // (a browser that keeps nothing still works until it's closed; one that's full has to say so)
 save(){try{localStorage.setItem(LS,JSON.stringify(Object.fromEntries(books)))}catch(e){if(e&&(e.name==='QuotaExceededError'||e.name==='NS_ERROR_DOM_QUOTA_REACHED'))throw {code:'quota_exceeded'}}}};
async function put(id,b){
 // a new book picks up its cover from the cover library
 const isNew=!books.has(id);
 if(!b.cover&&isNew){const c=COVERS.get(coverKey(b.title,b.author));if(c&&c.asset)b={...b,cover:c.asset}}
 // a new book gets its missing details looked up in the background
 if(isNew&&canEdit&&b.title&&!b.meta&&!(isbnOK(b.isbn||'')&&b.year&&b.pages&&b.publisher&&b.genre&&(b.cover||!desk)))b={...b,meta:'pending'};
 if(col){await col.doc(id).set(b)} else {const was=books;books=new Map(books).set(id,b);try{local.save()}catch(e){books=was;throw e}render()}
 if(b.meta==='pending')autoMeta();
 if(b.cover)registerCover(b,'library').catch(()=>{});
}
const COV_LS=LS+'-covers';
try{for(const [k,v] of Object.entries(JSON.parse(localStorage.getItem(COV_LS)||'{}')))COVERS.set(k,v)}catch(e){}
async function coverPut(key,doc){
 if(db)await db.collection('covers').doc(key).set(doc);
 else{COVERS.set(key,doc);try{localStorage.setItem(COV_LS,JSON.stringify(Object.fromEntries(COVERS)))}catch(e){}render()}
}
async function registerCover(b,src){
 if(!canEdit||!b.title||!b.cover)return;const key=coverKey(b.title,b.author),cur=COVERS.get(key);
 if(cur&&cur.asset===b.cover)return;
 await coverPut(key,{t:String(b.title).slice(0,300),a:String(b.author||'').slice(0,200),isbn:isbnOK(b.isbn||'')||'',asset:b.cover,src:src||'library',at:new Date().toISOString()});
}
async function drop(id){
 if(col){await col.doc(id).delete()} else {books=new Map(books);books.delete(id);local.save();render()}
}
// the line about saving: problems at the top of the books; the routine "saved" note quietly under them
function setNotice(t){const n=$('notice'),ok=/^(Saved|Demo:)/.test(t||'');n.textContent=t;n.classList.toggle('ok',ok);
 const w=n.parentNode;if(ok)w.appendChild(n);else if(w.firstElementChild!==n)w.prepend(n)}
function useLocal(msg){
 col=null;booted=true;const saved=local.load();books=new Map(Object.entries(saved));setTimeout(autoMeta,1500);setTimeout(fillGenres,2500);setTimeout(tidyExistingAuthors,1200);setTimeout(tidyGenres,1800);setTimeout(tidySeries,2200);
 setNotice(msg);render();
}

/* ---------- render ---------- */
function stats(){
 // the numbers are for the place you're in: Books, Comics or Audiobooks (the yearly goal stays for everything)
 renderKinds();const every=[...books.values()],all=kindOn?every.filter(b=>bookKind(b)===libKind):every,own=all.filter(b=>b.status!=='wishlist'&&b.status!=='interested');
 const read=all.filter(b=>b.status==='read');
 const pages=read.reduce((s,b)=>s+(b.pages||0),0);
 const g={};own.forEach(b=>{if(b.genre)g[b.genre]=(g[b.genre]||0)+1});
 const top=Object.entries(g).sort((a,b)=>b[1]-a[1])[0];
 const rated=all.filter(b=>b.rating>0),avgR=rated.length?Math.round(rated.reduce((s,b)=>s+b.rating,0)/rated.length*100)/100:0;
 const yr=String(new Date().getFullYear()),thisYear=every.reduce((n,b)=>n+finishes(b).filter(r=>r.f.startsWith(yr)).length,0);
 const goal=+goals[yr]||0;
 // (wishlist and interested books are in the library but not owned: when there are some, the number says so)
 const o=own.length!==all.length;
 const items=[[own.length,kindOn&&libKind==='comic'?(o?'comics owned':'comics'):kindOn&&libKind==='audio'?(o?'audiobooks owned':'audiobooks'):o?'books owned':'books'],[thisYear,'read in '+yr,goal?goalRing(thisYear,goal,+yr):canEdit?'<button type="button" class="lnk sgoal" data-setgoal>Set a goal</button>':''],[all.filter(b=>b.status==='reading').length,'reading now'],[all.filter(b=>b.status==='tbr').length,'to be read'],[avgR?avgR.toFixed(2)+' ★':'—','average rating']];
 $('stats').innerHTML=items.map(([v,l,x])=>x&&x.startsWith('<svg')?`<a class="stat sgoalc" href="#years" title="Your reading goal — open Years">${x}<span class="sgt"><b>${esc(v)}<small> of ${goal}</small></b><span>${esc(goalPace(thisYear,goal,+yr))}</span></span></a>`
  :`<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span>${x||''}</div>`).join('');
}
// a ring that fills as you near the year's goal
function goalRing(done,goal,Y){const f=Math.min(1,done/goal),r=19,c=2*Math.PI*r;
 return `<svg class="gring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="${r}" class="gr0"/><circle cx="24" cy="24" r="${r}" class="gr1${done>=goal?' won':''}" stroke-dasharray="${(c*f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 24 24)"/><text x="24" y="28" text-anchor="middle">${Math.round(f*100)}%</text></svg>`}
function goalPace(done,goal,Y){
 if(done>=goal)return 'Goal reached!';
 const cur=new Date().getFullYear();if(Y<cur)return `${goal-done} short of the goal`;
 const len=Y%4===0?366:365,doy=Math.ceil((Date.now()-new Date(Y,0,1))/864e5),ahead=Math.round(done-goal*doy/len);
 return (ahead>0?`${ahead} ahead of pace`:ahead<0?`${-ahead} behind pace`:'right on pace')+` · ${goal-done} to go`
}
// per book, worked out once and kept as long as that book is unchanged (the storage only replaces the books
// that change, so with a big library almost everything here is reused on each redraw): the row the list
// is drawn from, the text a search looks in, and what it's sorted by
const DERIV=new WeakMap(),COLL=new Intl.Collator(I18N.locale).compare;
function der(id,b){let d=DERIV.get(b);if(!d||d.id!==id){d={id,row:{id,...b},hay:null,kind:null,ser:null,alast:null};DERIV.set(b,d)}return d}
const hayOf=d=>{if(d.hay==null){const b=d.row;d.hay=[b.title,b.author,b.isbn,b.notes,b.desc,b.publisher,b.location,b.genre,b.lentTo,b.series,...(b.tags||[]),...(b.moods||[]),b.pace?b.pace+' pace':''].join(' ').toLowerCase()}return d.hay};
// the books with each status, worked out once per change to the library (rows: don't change them)
let stIdx=null,stIdxKey=null;
function statusRows(st){if(stIdxKey!==books){stIdx=new Map();for(const [id,b] of books){const r=der(id,b).row;(stIdx.get(b.status)||stIdx.set(b.status,[]).get(b.status)).push(r)}stIdxKey=books}return stIdx.get(st)||[]}
const kindOf=d=>d.kind??=bookKind(d.row),serOf=d=>d.ser??=serKey(d.row.series),alastOf=d=>d.alast??=(String(d.row.author||'').split(' ').pop()||'');
function view(){
 const q=$('q').value.trim().toLowerCase(),fs=$('fStatus').value,fg=$('fGenre').value,ft=$('fTag').value.toLowerCase(),s=$('sort').value;
 renderKinds();
 const cs=comicSer&&comicPlace()?serKey(comicSer):'';
 const out=[];
 // everything in this order already (sorted once per change to the library or the sort), so a search or a
 // filter only has to pick
 for(const d of sortedAll(s)){const r=d.row;
  if(fs&&r.status!==fs)continue;if(fg&&r.genre!==fg)continue;
  if(ft&&!(r.tags||[]).some(t=>t.toLowerCase()===ft))continue;
  if(kindOn&&kindOf(d)!==libKind)continue;
  if(cs&&!(r.series&&serOf(d)===cs))continue;
  if(q&&!hayOf(d).includes(q))continue;
  out.push(r)}
 return out;
}
let sortMemo={books:null,s:null,all:null};
function sortedAll(s){
 if(sortMemo.books===books&&sortMemo.s===s)return sortMemo.all;
 const ds=[];for(const [id,b] of books)ds.push(der(id,b));
 const T=(a,b)=>COLL(a.row.title,b.row.title),S=(x,y)=>(x=String(x??''),y=String(y??''),x<y?-1:x>y?1:0); // (dates: plain order is right and quicker)
 const by={due:(a,b)=>(!a.row.lentDue)-(!b.row.lentDue)||S(a.row.lentDue,b.row.lentDue)||T(a,b),
  series:(a,b)=>(!a.row.series)-(!b.row.series)||COLL(serOf(a),serOf(b))||(a.row.seriesN??999)-(b.row.seriesN??999)||T(a,b),title:T,
  author:(a,b)=>COLL(alastOf(a),alastOf(b))||T(a,b),year:(a,b)=>(b.row.year||0)-(a.row.year||0),
  rating:(a,b)=>(b.row.rating||-1)-(a.row.rating||-1)||T(a,b),ratingAsc:(a,b)=>(a.row.rating||9)-(b.row.rating||9)||T(a,b),
  pages:(a,b)=>(b.row.pages||0)-(a.row.pages||0),finished:(a,b)=>S(b.row.finished||'',a.row.finished||'')||T(a,b),
  added:(a,b)=>S(b.row.added,a.row.added)};
 ds.sort(by[s]||by.added);sortMemo={books,s,all:ds};return ds}
let bview='list',gsize='m',shelves=false;try{bview=localStorage.getItem(LS+'-bview')||'list';gsize=localStorage.getItem(LS+'-gsize')||'m';shelves=localStorage.getItem(LS+'-shelves')==='1'}catch(e){}
function renderGrid(list){
 const g=$('bgrid'),grid=bview==='grid';
 g.hidden=!grid;$('rows').closest('table').hidden=grid;$('gSize').hidden=!grid;g.dataset.gs=gsize;
 // Shelves: the covers stand on wooden shelves, a row at a time
 $('shelfTog').hidden=!grid;$('shelfTog').setAttribute('aria-pressed',String(shelves));g.classList.toggle('shelves',shelves);
 document.querySelectorAll('[data-bv]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.bv===bview)));
 document.querySelectorAll('[data-gs]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.gs===gsize)));
 if(!grid){g.innerHTML='';drawSerBar();return}
 drawSerBar();const items=comicStacks(list);
 g.innerHTML=items.slice(0,gridN).map(x=>x.stack?stackHTML(x):gridHTML(x)).join('')+moreMark('grid',items.length-gridN);watchMore();
}
document.querySelector('.bookspg .tools').addEventListener('click',e=>{
 const v=e.target.closest('[data-bv]');if(v){bview=v.dataset.bv;try{localStorage.setItem(comicPlace()?LS+'-bview-comic':LS+'-bview',bview)}catch(err){}renderList();return}
 const z=e.target.closest('[data-gs]');if(z){gsize=z.dataset.gs;try{localStorage.setItem(LS+'-gsize',gsize)}catch(err){}renderGrid(view())}
 if(e.target.closest('#shelfTog')){shelves=!shelves;try{localStorage.setItem(LS+'-shelves',shelves?'1':'0')}catch(err){}renderGrid(view())}});
$('bgrid').addEventListener('click',e=>{const st=e.target.closest('[data-stack]');if(st){openComicSeries(st.dataset.stack);return}const c=e.target.closest('.gc');if(!c)return;if(selMode){e.preventDefault();toggleSel(c.dataset.id);return}if(e.target.closest('[data-read]')){e.stopPropagation();openReader(c.dataset.id);return}openBook(c.dataset.id)});
$('bgrid').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.classList.contains('gc')){e.preventDefault();if(e.target.dataset.stack)openComicSeries(e.target.dataset.stack);else openBook(e.target.dataset.id)}});
/* big libraries: the list, the grid and the shelf are drawn in chunks; more appear as you scroll to the end */
// what's drawn at first is a little more than a screenful; scrolling near the end draws the next lot
const CHUNK=150,FIRST=60,SHELF_FIRST=48;let curList=[],curKey='',rowsN=FIRST,gridN=FIRST,shelfN=SHELF_FIRST;
const moreIO='IntersectionObserver' in window?new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting)showMore(e.target.dataset.more)}),{rootMargin:'600px 0px'}):null;
function moreMark(kind,left){if(left<=0)return '';const btn=`<button type="button" class="lnk" data-more-btn="${kind}">Show ${Math.min(CHUNK,left).toLocaleString()} more · ${left.toLocaleString()} to go</button>`;
 return kind==='rows'?`<tr class="morer" data-more="rows"><td colspan="7">${btn}</td></tr>`:`<div class="morer" data-more="${kind}">${btn}</div>`}
function watchMore(){if(moreIO)document.querySelectorAll('[data-more]').forEach(el=>moreIO.observe(el))}
function showMore(kind){
 const el=document.querySelector(`[data-more="${kind}"]`);if(!el)return;if(moreIO)moreIO.unobserve(el);
 const from=kind==='rows'?rowsN:kind==='grid'?gridN:shelfN,to=from+CHUNK;
 if(kind==='rows')rowsN=to;else if(kind==='grid')gridN=to;else shelfN=to;
 const f=kind==='rows'?rowHTML:kind==='grid'?gridHTML:shelfHTML;
 el.insertAdjacentHTML('beforebegin',curList.slice(from,to).map(f).join('')+moreMark(kind,curList.length-to));el.remove();watchMore();
 if(kind==='shelf')requestAnimationFrame(clampShelf);
}
document.addEventListener('click',e=>{const m=e.target.closest('[data-more-btn]');if(m){e.stopPropagation();showMore(m.dataset.moreBtn)}},true);
// one redraw for a burst of saves (bulk edits, imports, background lookups)
// while a big batch of files is being added, the shelf is redrawn every couple of seconds rather than after
// every single book (redrawing a big library a thousand times over is what made large imports crawl)
let renderQ=0,renderT=0,BULK=0;
// while a book or comic is open, the library behind it isn't redrawn for every change (background lookups
// change one book a second); it's drawn once when the reader closes
let renderHeld=false;
function renderSoon(why){if(why!=='books')dirtyAll=true;
 if(typeof RD!=='undefined'&&RD.open){renderHeld=true;dirtyAll=true;return}
 if(BULK){dirtyAll=true;if(!renderT)renderT=setTimeout(()=>{renderT=0;render()},2500);return}
 if(!renderQ)renderQ=requestAnimationFrame(()=>{renderQ=0;render(true)})}
const shelfHTML=b=>{
  const p=pct(b),showP=b.status==='reading'||((b.status==='lent'||b.status==='unread'||b.status==='tbr')&&p>0&&p<100);
  const cls=[b.status==='wishlist'||b.status==='interested'?'wish':'',b.status==='dnf'?'dnf':'',b.status==='lent'?'lent':'',b.status==='read'?'done':''].filter(Boolean).join(' ');
  const label=b.title+(b.author?' by '+b.author:'')+(showP?`, ${Math.round(p)}% read`:'')+', '+STATUS[b.status];
  return `<div class="slot"><button class="fb ${cls}" data-id="${esc(b.id)}" title="${esc(b.title)}${b.author?' — '+esc(b.author):''}" aria-label="${esc(label)}">${coverHTML(b)}${showP?`<span class="pct">${Math.round(p)}%</span>`:''}${b.status==='tbr'?'<span class="tag">TBR</span>':''}${b.status==='lent'?'<span class="tag">Lent</span>':''}${b.status==='dnf'?'<span class="tag">DNF</span>':''}</button></div>`};
// the quick button on a book with a file: read it, or listen to an audiobook
const rdTag=b=>b.file.type==='audio'?'<button type="button" class="rdtag" data-read title="Listen to this audiobook">🎧 Listen</button>':'<button type="button" class="rdtag" data-read title="Read this book">📖 Read</button>';
// the column names, on each cell, for phones (where the table becomes a stack of cards)
let TH_L=[];const thLabels=()=>{TH_L=[...$('rows').closest('table').tHead.rows[0].cells].map(c=>esc(c.textContent.trim()))};
const rowHTML=b=>`<tr data-id="${esc(b.id)}" tabindex="0"${selMode&&selIds.has(b.id)?' class="sel"':''}><td data-l="${TH_L[0]}"><div class="tcell">${selMode?`<input type="checkbox" class="selbox" data-sel tabindex="-1" aria-label="Select ${esc(b.title)}"${selIds.has(b.id)?' checked':''}>`:''}<div class="tcw${b.status==='wishlist'||b.status==='interested'?' wish':''}">${coverHTML(b,'tcv')}${(b.status==='reading'||(pct(b)>0&&pct(b)<100&&b.status!=='read'&&b.status!=='dnf'))?`<span class="tpct">${Math.round(pct(b))}%</span>`:pctBadge(b,'tpct')}</div><div><div class="t">${esc(b.title)}${b.file?rdTag(b):''}</div><div class="a">${b.series?`<span class="tser">${esc(serLabel(b))}</span> · `:''}${esc(b.author)}${b.thoughts&&b.thoughts.length?` · ${b.thoughts.length} thought${b.thoughts.length>1?'s':''}`:''}</div>${(b.moods||[]).length||b.pace?`<div class="tmoods">${esc([...(b.moods||[]),b.pace?b.pace+' pace':''].filter(Boolean).join(' · '))}</div>`:''}${(b.tags||[]).length?`<div class="ttags">${b.tags.map(t=>`<button type="button" class="tagc" data-tag="${esc(t)}" title="Show books tagged ${esc(t)}">${esc(t)}</button>`).join('')}</div>`:''}</div></div></td>
  <td data-l="${TH_L[1]}">${esc(b.genre)}</td><td data-l="${TH_L[2]}"><span class="pill ${esc(b.status)}${loanLate(b)>0?' late':''}">${esc(STATUS[b.status])}${b.status==='lent'&&b.lentTo?' · '+esc(b.lentTo):''}${b.status==='reading'?' · '+pctTxt(b):''}</span>${b.status==='lent'&&b.lentDue?`<div class="a">${esc(loanTxt(b))}</div>`:''}
   ${b.status==='reading'||(b.status==='lent'&&pct(b)>0)?`<div class="bar"><i style="width:${pct(b).toFixed(1)}%"></i></div>`:''}${b.status==='read'&&b.finished?`<div class="a">Finished ${esc(fmtD(b.finished))}${(b.reads||[]).length?`<span class="rrtag">Read ${finishes(b).length}×</span>`:''}</div>`:''}${b.status==='reading'&&(b.reads||[]).length?`<div class="a">${esc(nth(b.reads.length+1))} read</div>`:''}${b.status==='dnf'?`<div class="a">Stopped at ${esc(progTxt(b))}${b.dnfWhy?' · '+esc(b.dnfWhy):''}</div>`:''}</td>
  <td data-l="${TH_L[3]}">${b.rating?`<span class="stars" role="img" aria-label="${fmtR(b.rating)} out of 5 stars"><span class="srow" style="--s:16px">${starRow(b.rating)}</span><b>${fmtR(b.rating)}</b></span>`:''}</td>
  <td data-l="${TH_L[4]}" class="n">${esc(b.year??'')}</td><td data-l="${TH_L[5]}" class="n">${b.pages?esc(b.pages.toLocaleString()):b.mins?esc(hm(b.mins)):''}</td><td data-l="${TH_L[6]}">${esc(b.location)}</td></tr>`;
// on the All tab every cover shows how far through it you are: 0% not started, 100% finished
const pctBadge=(b,cls)=>{if(libTab!=='library')return '';const p=pct(b);
 // only what tells you something: a tick when it's finished, how far along when it's started; nothing on the rest
 if(b.status==='read')return cls==='gpct'?'<span class="gdone" title="Finished" aria-hidden="true">✓</span>':`<span class="${cls} done" title="Finished">✓</span>`;
 if(b.status==='dnf'||!(p>0)||p>=100)return '';
 return `<span class="${cls}">${Math.round(p)}%</span>`+(cls==='gpct'?`<span class="gbar"><i style="width:${p.toFixed(1)}%"></i></span>`:'')};
// Keep reading: the books you last had open in the reader, one tap from where you stopped (All tab only)
function renderKeep(){const row=$('keepRow');if(!row)return;
 const on=libTab==='library'&&!$('q').value&&!$('fGenre').value&&!$('fTag').value;
 if(on&&comicPlace()&&!comicSer)return renderUpNext(row);
 $('keepT').textContent='Keep reading';
 const list=on?[...books.entries()].filter(([,b])=>(!kindOn||!libKind||bookKind(b)===libKind)&&b.file&&b.pos&&b.status!=='read'&&b.status!=='dnf'&&pct(b)<100).sort((x,y)=>String(y[1].updated||'').localeCompare(String(x[1].updated||''))).slice(0,3):[];
 row.hidden=!list.length;if(!list.length){$('keepCards').innerHTML='';return}
 $('keepCards').innerHTML=list.map(([id,b])=>{const p=Math.round(pct(b));return `<div class="kcard">${coverHTML(b,'kcv')}<div class="kbody"><b>${esc(b.title)}</b>${b.author?`<span>${esc(b.author)}</span>`:''}
  <span class="kbar" role="img" aria-label="${p}% read"><i style="width:${p}%"></i></span><span class="kp">${p}%</span></div><button type="button" class="pri sm" data-keep="${esc(id)}">${b.file.type==='audio'?'🎧':'📖'} Continue</button></div>`}).join('')}
// the issue to read next in a series (its issues in order): the one you're partway through (the latest you
// opened, if more than one); otherwise the first not yet read after the furthest one you've read; otherwise
// the first not yet read. Only issues with a file to read count.
function upNextOf(its){const open=b=>b.status!=='read'&&b.status!=='dnf'&&!!b.file;
 const reading=its.filter(b=>open(b)&&b.pos&&pct(b)<100).sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||'')))[0];
 if(reading)return reading;
 let far=-1;its.forEach((b,i)=>{if(b.status==='read')far=i});
 return its.slice(far+1).find(open)||its.find(open)||null}
// in Comics: each series you've started, with the issue to read next (the one you're in, or the first unread
// one after what you've read), most recently read first; and a comic outside any series that you're partway through
function renderUpNext(row){
 const groups=new Map(),solo=[];
 for(const [id,b] of books){if(bookKind(b)!=='comic')continue;const x={...b,id};
  if(b.series){const k=serKey(b.series);(groups.get(k)||groups.set(k,[]).get(k)).push(x)}
  else if(b.file&&b.pos&&b.status!=='read'&&b.status!=='dnf'&&pct(b)<100)solo.push({next:x,at:String(b.updated||''),its:[x]})}
 const cards=[];
 for(const its of groups.values()){its.sort((a,b)=>(a.seriesN??999)-(b.seriesN??999)||a.title.localeCompare(b.title));
  if(!its.some(b=>b.status==='read'||b.pos))continue;
  const next=upNextOf(its);if(!next)continue;
  cards.push({next,its,at:its.reduce((m,b)=>(b.status==='read'||b.pos)&&String(b.updated||'')>m?String(b.updated||''):m,'')})}
 const list=cards.concat(solo).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,4);
 $('keepT').textContent='Up next in your series';
 row.hidden=!list.length;if(!list.length){$('keepCards').innerHTML='';return}
 $('keepCards').innerHTML=list.map(({next:b,its})=>{const rd=its.filter(x=>x.status==='read').length,p=Math.round(pct(b)),n=its.length;
  const line=b.series?(rd?`${esc(b.series)} · ${rd} of ${n} read`:esc(b.series)):(b.author?esc(b.author):'');
  return `<div class="kcard">${coverHTML(b,'kcv')}<div class="kbody"><b>${esc(serLabel(b)||b.title)}</b>${line?`<span>${line}</span>`:''}
  ${p>0?`<span class="kbar" role="img" aria-label="${p}% read"><i style="width:${p}%"></i></span><span class="kp">${p}%</span>`:''}</div><button type="button" class="pri sm" data-keep="${esc(b.id)}">📖 ${p>0?'Continue':'Read'}</button></div>`}).join('')}
const gridHTML=b=>{const p=pct(b),inProg=b.status==='reading'||(p>0&&p<100&&b.status!=='read'&&b.status!=='dnf');
  const cls=[b.status==='wishlist'||b.status==='interested'?'wish':'',b.status==='dnf'?'dnf':''].filter(Boolean).join(' ');
  return `<div class="gc ${cls}${selMode&&selIds.has(b.id)?' sel':''}" role="button" tabindex="0" data-id="${esc(b.id)}" aria-label="${esc(b.title+(b.author?' by '+b.author:'')+', '+STATUS[b.status]+(inProg||libTab==='library'?`, ${Math.round(p)}% read`:''))}">
   <div class="gcw">${selMode?`<input type="checkbox" class="selbox" data-sel tabindex="-1" aria-label="Select ${esc(b.title)}"${selIds.has(b.id)?' checked':''}>`:''}${coverHTML(b,'gcv')}${inProg?`<span class="gpct">${Math.round(p)}%</span><span class="gbar"><i style="width:${p.toFixed(1)}%"></i></span>`:libTab==='library'?pctBadge(b,'gpct'):b.status==='read'?'<span class="gdone" title="Finished" aria-hidden="true">✓</span>':''}${b.file?`<button type="button" class="gread" data-read tabindex="0">${b.file.type==='audio'?'🎧 Listen':'📖 Read'}</button>`:''}</div>
   <div class="gt">${esc(b.title)}</div>${b.series?`<div class="gser" title="${esc(serLabel(b))}">${esc(serLabel(b))}</div>`:''}${b.author?`<div class="ga">${esc(b.author)}</div>`:''}${b.rating?`<span class="stars" role="img" aria-label="${fmtR(b.rating)} out of 5 stars"><span class="srow" style="--s:13px">${starRow(b.rating)}</span></span>`:''}</div>`};
// how long each part of a redraw takes, kept when timing is on (localStorage "storytime-perf" set to 1, or the
// speed checks): window.__storytimePerf lists them, so a part that grows slow shows up
const PERF=(()=>{try{return localStorage.getItem('storytime-perf')==='1'}catch(e){return false}})(),perfLog={};
if(PERF)window.__storytimePerf=perfLog;
function pt(n,f){if(!PERF)return f();const t=performance.now();try{return f()}finally{const e=perfLog[n]||(perfLog[n]={n:0,ms:0,last:0});e.n++;e.last=performance.now()-t;e.ms+=e.last}}
// A redraw has two halves. The list (shelf, rows or covers, and its counts) follows the search, filters, sort and
// view, and is all that changes while you search or filter. The panels around it (numbers, tabs, Reading now,
// series, loans, Discover, the calendar...) follow the whole library, and are drawn after it.
// When only a few books changed (a save, a lookup, another device), and the list still holds the same books in
// the same order, just their rows and covers are drawn again, and the panels follow when the page is idle.
let dirtyAll=true,dirtyIds=new Set(),drawnIds='',drawnKey='',panelIdle=0;
function render(fromQueue){
 const ids=fromQueue===true&&!dirtyAll&&dirtyIds.size&&dirtyIds.size<=60?dirtyIds:null;
 dirtyAll=false;dirtyIds=new Set();
 booksVer++;
 if(renderQ){cancelAnimationFrame(renderQ);renderQ=0}
 drawList(true,ids);
 if(ids){if(!panelIdle)panelIdle=(window.requestIdleCallback||setTimeout)(()=>{panelIdle=0;drawPanels()},{timeout:400})}
 else{if(panelIdle){(window.cancelIdleCallback||clearTimeout)(panelIdle);panelIdle=0}drawPanels()}
}
// the search, filters, sort and view: just the list
function renderList(){drawList(false,null)}
function drawList(lib,ids){
 pt('filtSync',()=>filtSync());
 // keep the keyboard highlight and focus on the same book through a redraw
 const kfId=document.querySelector('#rows tr.kfocus,#bgrid .gc.kfocus')?.dataset.id,ae=document.activeElement,actId=ae&&ae.closest&&ae.closest('#rows tr[data-id],#bgrid .gc')?.dataset.id;
 {const sv=$('sort').value;$('rateArr').textContent=sv==='rating'?'▼':sv==='ratingAsc'?'▲':'';
  $('rateTh').setAttribute('aria-sort',sv==='rating'?'descending':sv==='ratingAsc'?'ascending':'none')}
 if(lib)pt('filterLists',drawFilterLists);
 const list=pt('view',view);curList=list;if(!TH_L.length||lib)thLabels();
 {const k=[$('q').value,$('fStatus').value,$('fGenre').value,$('fTag').value,$('sort').value,libTab,libKind,bview,comicSer].join('\u0001');if(k!==curKey){curKey=k;rowsN=gridN=FIRST;shelfN=shelfOpen?CHUNK:SHELF_FIRST}}
 const order=list.map(b=>b.id).join('\n'),key=[curKey,shelfOpen,selMode,bview,gsize,shelves].join('\u0001'); // (more drawn by scrolling still matches)
 if(!(ids&&order===drawnIds&&key===drawnKey&&pt('patch',()=>patchList(list,ids)))){
  // face-out covers; a progress badge sits in the top-right corner of books in progress
  pt('shelf',()=>{$('shelf').innerHTML=list.length?list.slice(0,shelfN).map(shelfHTML).join('')+moreMark('shelf',list.length-shelfN)
   :Array.from({length:10},()=>`<div class="slot"><div class="ghost"></div></div>`).join('')});
  // the table only in list view (the covers only in covers view)
  pt('rows',()=>{$('rows').innerHTML=bview==='grid'?'':list.slice(0,rowsN).map(rowHTML).join('')+moreMark('rows',list.length-rowsN)});
  pt('grid',()=>renderGrid(list));watchMore();
  drawnIds=order;drawnKey=key}
 requestAnimationFrame(clampShelf);
 const inKind=libCounts().inKind;
 $('shelfCount').textContent=books.size?`Showing ${list.length} of ${inKind} books`:'An empty shelf, ready for your first book';
 pt('drawBulk',()=>drawBulk());
 {const q=id=>id&&document.querySelector(`${bview==='grid'?'#bgrid .gc':'#rows tr'}[data-id="${CSS.escape(id)}"]`);const k=q(kfId);if(k)k.classList.add('kfocus');const a=q(actId);if(a&&a!==document.activeElement)a.focus({preventScroll:true})}
 $('vCount').textContent=books.size?`${list.length} of ${inKind} book${inKind===1?'':'s'}`:'';
 const e=$('empty');
 e.hidden=list.length>0;
 $('rows').closest('table').classList.toggle('noloc',!list.some(b=>b.location));
 e.textContent=books.size?($('q').value||$('fGenre').value||$('fTag').value?'No books match these filters.':LTAB_EMPTY[libTab]||'No books match these filters.'):(canEdit?'Your catalog is empty. Add a book, or import a list or a Goodreads export.':'This library has no books yet.');
 pt('renderKeep',()=>renderKeep());
}
// just the changed books' row, cover and shelf slot, drawn again in place (false: the whole list is needed)
function patchList(list,ids){
 const at=new Map();list.forEach((b,i)=>{if(ids.has(b.id))at.set(b.id,i)});
 const no=w=>{if(PERF)perfLog.patchMiss=w;return false}; // (why not, when timing is on)
 if(at.size!==[...ids].filter(id=>books.has(id)).length)return no('count'); // a book came or went
 const grid=bview==='grid',stacked=grid&&comicStacks(list)!==list,todo=[];
 for(const [id,i] of at){const b=list[i],sel=`[data-id="${CSS.escape(id)}"]`;
  if(!grid&&i<rowsN){const el=$('rows').querySelector('tr'+sel);if(!el)return no('row');todo.push([el,rowHTML(b)])}
  if(grid&&i<gridN){if(stacked)return no('stack');const el=$('bgrid').querySelector('.gc'+sel);if(!el)return no('card');todo.push([el,gridHTML(b)])}
  if(i<shelfN&&list.length){const el=$('shelf').querySelector('.fb'+sel)?.closest('.slot');if(!el)return no('slot');todo.push([el,shelfHTML(b)])}}
 for(const [el,html] of todo)el.outerHTML=html;
 return true}
// the genre and tag choices in the filters, and the editor's genres: from the whole library
function drawFilterLists(){
 const genres=[...new Set([...books.values()].map(b=>b.genre).filter(Boolean))].sort();
 {const tg=allTags(),ft=$('fTag'),tc=ft.value;ft.hidden=!tg.length&&!tc;ft.closest('.tools').classList.toggle('hastags',!ft.hidden);
  ft.innerHTML='<option value="">All tags</option>'+tg.map(x=>`<option value="${esc(x.t)}"${x.t.toLowerCase()===tc.toLowerCase()?' selected':''}>${esc(x.t)} (${x.n})</option>`).join('')+(tc&&!tg.some(x=>x.t.toLowerCase()===tc.toLowerCase())?`<option selected>${esc(tc)}</option>`:'')}
 const fg=$('fGenre'),cur=fg.value;
 fg.innerHTML='<option value="">All genres</option>'+genres.map(g=>`<option${g===cur?' selected':''}>${esc(g)}</option>`).join('');
 const gsel=$('genre'),gcur=gsel.value;
 if(gsel.options.length!==GENRES.length+1)gsel.innerHTML='<option value="">—</option>'+GENRES.map(g=>`<option>${esc(g)}</option>`).join('');gsel.value=GENRE_SET.has(gcur)?gcur:'';
}
// how many books of each kind and status: worked out once per change to the library
let countsOf=null,countsKey=null;
function libCounts(){
 if(countsKey!==books||countsOf.ver!==booksVer||countsOf.kind!==libKind||countsOf.on!==kindOn){
  const n=kindCounts(),st={};
  for(const [id,b] of books){const k=kindOf(der(id,b));if(!kindOn||!libKind||k===libKind)st[b.status]=(st[b.status]||0)+1}
  countsKey=books;countsOf={ver:booksVer,kind:libKind,on:kindOn,kinds:n,status:st,inKind:kindOn?n[libKind]||0:books.size}}
 return countsOf}
let kindsOf=null,kindsKey=null,kindsVer=-1;
function kindCounts(){if(kindsKey!==books||kindsVer!==booksVer){const n={book:0,comic:0,audio:0};for(const [id,b] of books)n[kindOf(der(id,b))]++;kindsKey=books;kindsVer=booksVer;kindsOf=n}return kindsOf}
function drawPanels(){
 pt('stats',()=>stats());
 pt('renderTabs',()=>renderTabs());
 pt('renderReading',()=>renderReading());
 pt('renderNext',()=>renderNext());
 pt('renderSeries',()=>renderSeries());
 pt('renderLoans',()=>renderLoans());
 pt('timerDraw',()=>timerDraw());
 pt('deskBadge',()=>deskBadge());
 if(!$('topPage').hidden)pt('renderTop',()=>renderTop());
 if(!$('yrPage').hidden)pt('renderYears',()=>renderYears());
 pt('renderDiscover',()=>renderDiscover());
 pt('renderEntAll',()=>renderEntAll());
 pt('renderCal',()=>renderCal());
 if(curView==='book')pt('renderBookPage',()=>renderBookPage());
 if(editing&&$('m').classList.contains('on'))pt('renderThoughts',()=>renderThoughts());
}

let shelfOpen=false;
function clampShelf(){const sh=$('shelf'),btn=$('shelfMore');const mobile=matchMedia('(max-width:600px)').matches;
 sh.classList.toggle('clamp',!shelfOpen&&!mobile);
 const over=!mobile&&(shelfOpen||sh.scrollHeight>sh.clientHeight+4);btn.hidden=!over;
 btn.textContent=shelfOpen?'Show less':`Show all ${curList.length.toLocaleString()} books`}
document.addEventListener('click',e=>{if(e.target.id==='shelfMore'){shelfOpen=!shelfOpen;shelfN=shelfOpen?Math.max(shelfN,CHUNK):SHELF_FIRST;$('shelf').innerHTML=curList.slice(0,shelfN).map(shelfHTML).join('')+moreMark('shelf',curList.length-shelfN);watchMore();clampShelf();if(!shelfOpen)$('caseBand').scrollIntoView({block:'start'})}});

/* ---------- what to read next: one pick from your TBR (and shelf), by length and genre ---------- */
let pickLen='',pickCur=null,pickSeen=[];
function pickPool(){
 const typ=typicalPages(),g=$('pickGenre').value,sts=$('pickShelf').checked?['tbr','unread']:['tbr'];
 const md=$('pickMood').value;
 return [...books.entries()].map(([id,b])=>({id,...b})).filter(b=>sts.includes(b.status)&&(!g||b.genre===g)&&(!md||(md.startsWith('pace:')?b.pace===md.slice(5):(b.moods||[]).includes(md)))&&(()=>{const n=b.pages||b.pagesEst||0;
  return !pickLen||(n&&(pickLen==='short'?n<250:pickLen==='mid'?n>=250&&n<=450:n>450))})());
}
function pickWhy(b){
 const tbr=tbrSorted(),i=tbr.findIndex(x=>x.id===b.id);
 // the next book in a series you've started beats everything else
 const g=b.series&&seriesGroups().find(x=>x.key===serKey(b.series));
 if(g&&g.next&&g.next.own&&g.next.own.id===b.id&&g.read)return `Next in ${g.name}: you’ve read ${g.read} of ${g.total}.`;
 if(i===0)return 'Top of your TBR.';
 if(i>0)return `Number ${i+1} on your TBR.`;
 const days=b.added?Math.round((Date.now()-new Date(b.added))/864e5):0;
 return days>60?`On your shelf for ${days>=730?Math.floor(days/365)+' years':days>=365?'over a year':Math.round(days/30)+' months'}.`:'On your shelf.';
}
function drawPick(){
 const pool=pickPool();
 if(!pool.length){pickCur=null;$('pickRes').className='pickres none';$('pickRes').innerHTML=`<p class="hint">Nothing ${$('pickShelf').checked?'on your TBR or shelf':'on your TBR'} matches. ${$('pickShelf').checked?'':'Try including books on your shelf, or '}try another length or genre.</p>`;$('pickStart').disabled=$('pickAgain').disabled=true;return}
 // series you're in the middle of, and the top of the TBR, come up more often
 const w=b=>{let x=1;const g=b.series&&seriesGroups().find(s=>s.key===serKey(b.series));if(g&&g.read&&g.next&&g.next.own&&g.next.own.id===b.id)x+=3;const i=tbrSorted().findIndex(t=>t.id===b.id);if(i>=0&&i<3)x+=3-i;if(pickSeen.includes(b.id))x*=0.05;return x};
 const tot=pool.reduce((s,b)=>s+w(b),0);let r=Math.random()*tot,b=pool[0];for(const x of pool){r-=w(x);if(r<=0){b=x;break}}
 pickCur=b.id;pickSeen=[b.id,...pickSeen.filter(x=>x!==b.id)].slice(0,Math.max(1,pool.length-1));
 $('pickRes').className='pickres';$('pickStart').disabled=$('pickAgain').disabled=false;$('pickAgain').disabled=pool.length<2;
 $('pickRes').innerHTML=`${coverHTML(b)}<div><h3>${esc(b.title)}</h3><div class="hint" style="margin:0">${esc([b.author,b.series?serLabel(b):'',b.genre,(b.pages||b.pagesEst)?(b.pages||b.pagesEst)+' pages':''].filter(Boolean).join(' · '))}</div>
  ${(b.moods||[]).length||b.pace?`<div class="tmoods">${esc([...(b.moods||[]),b.pace?b.pace+' pace':''].filter(Boolean).join(' · '))}</div>`:''}<div class="why">${esc(pickWhy(b))}</div><p><button type="button" class="lnk" data-pickopen>Open the book</button></p></div>`;
}
$('pickBtn').onclick=()=>{const gs=[...new Set([...books.values()].filter(b=>['tbr','unread'].includes(b.status)).map(b=>b.genre).filter(Boolean))].sort();
 $('pickGenre').innerHTML='<option value="">Any genre</option>'+gs.map(g=>`<option>${esc(g)}</option>`).join('');
 {const pool=[...books.values()].filter(b=>['tbr','unread'].includes(b.status)),ms=MOODS.filter(m=>pool.some(b=>(b.moods||[]).includes(m))),ps=PACES.filter(p=>pool.some(b=>b.pace===p));
  $('pickMood').innerHTML='<option value="">Any mood</option>'+ms.map(m=>`<option value="${m}">${m[0].toUpperCase()+m.slice(1)}</option>`).join('')+ps.map(p=>`<option value="pace:${p}">${p[0].toUpperCase()+p.slice(1)} pace</option>`).join('');$('pickMood').hidden=!ms.length&&!ps.length}
 $('pickShelf').checked=![...books.values()].some(b=>b.status==='tbr');pickSeen=[];drawPick();$('pick').classList.add('on');$('pickStart').hidden=!canEdit};
$('pick').addEventListener('click',e=>{if(e.target===$('pick'))$('pick').classList.remove('on');
 const l=e.target.closest('[data-plen]');if(l){pickLen=l.dataset.plen;$('pick').querySelectorAll('[data-plen]').forEach(x=>x.setAttribute('aria-pressed',x===l));pickSeen=[];drawPick()}
 if(e.target.closest('[data-pickopen]')&&pickCur){$('pick').classList.remove('on');openBook(pickCur)}});
['pickGenre','pickShelf','pickMood'].forEach(k=>$(k).addEventListener('change',()=>{pickSeen=[];drawPick()}));
$('pickAgain').onclick=drawPick;$('pickClose').onclick=()=>$('pick').classList.remove('on');
$('pickStart').onclick=()=>{const id=pickCur,b=id&&books.get(id);if(!b)return;$('pick').classList.remove('on');setStatus(id,'reading',{progress:0},`Started “${b.title}”. Enjoy!`)};

/* ---------- loans that are overdue, or due in the next few days ---------- */
function renderLoans(){
 const late=statusRows('lent').filter(b=>b.lentDue&&loanLate(b)>=-2).sort((a,b)=>a.lentDue.localeCompare(b.lentDue));
 // on the All tab only, and in red only when a book is more than two weeks late
 const el=$('loanWarn');el.hidden=!late.length||libTab!=='library';if(el.hidden){el.innerHTML='';return}
 el.classList.toggle('late',late.some(b=>loanLate(b)>14));
 const over=late.filter(b=>loanLate(b)>0).length;
 el.innerHTML=`<span>${over?`<b>${over} loan${over>1?'s are':' is'} overdue.</b>`:'<b>Due back soon:</b>'}</span>`+late.slice(0,4).map(b=>`<button type="button" class="lnk" data-loan="${esc(b.id)}">${esc(b.title)}</button><span class="hint" style="margin:0">${esc((b.lentTo?b.lentTo+' · ':'')+loanTxt(b).replace(/^Overdue by/,'overdue by').replace(/^Due back/,'due'))}</span>`).join(' ')+(late.length>4?`<a class="lnk" href="#lent">and ${late.length-4} more</a>`:'');
}
$('loanWarn').addEventListener('click',e=>{const b=e.target.closest('[data-loan]');if(b)openBook(b.dataset.loan)});
/* ---------- series: your books in order, what's next, and the ones you don't have yet ---------- */
const SER_NET={};try{Object.assign(SER_NET,JSON.parse(localStorage.getItem(LS+'-series1')||'{}'))}catch(e){}
const serSave=()=>{try{localStorage.setItem(LS+'-series1',JSON.stringify(SER_NET))}catch(e){}};
let serBusy=new Set();
// worked out once per change to the library, the author records or the series look-ups (the tabs, the series
// page, Up next and the pick all ask for it)
let serMemo=null,serNetVer=0;
function seriesGroups(){
 if(serMemo&&serMemo.books===books&&serMemo.ents===ENT.authors.map&&serMemo.net===serNetVer)return serMemo.out;
 const out=seriesGroups1();serMemo={books,ents:ENT.authors.map,net:serNetVer,out};return out}
function seriesGroups1(){
 const g=new Map();
 for(const [id,b] of books){if(!b.series)continue;const k=serKey(b.series);if(!k)continue;
  const e=g.get(k)||{key:k,names:{},authors:{},books:[]};e.names[b.series]=(e.names[b.series]||0)+1;
  const a=splitAuthors(b.author)[0];if(a)e.authors[a]=(e.authors[a]||0)+1;e.books.push({id,...b});g.set(k,e)}
 const top=o=>Object.entries(o).sort((x,y)=>y[1]-x[1])[0]?.[0]||'';
 for(const e of g.values()){e.name=top(e.names);e.author=top(e.authors);
  e.books.sort((x,y)=>(x.seriesN??999)-(y.seriesN??999)||(x.year||9999)-(y.year||9999)||x.title.localeCompare(y.title));
  // the books you don't have: from a series look-up, and from the author's list of works
  const own=new Set(e.books.map(b=>normT(b.title))),ownN=new Set(e.books.map(b=>b.seriesN).filter(n=>n!=null)),miss=new Map();
  const addMiss=(t,n,y,src)=>{const k=normT(t);if(!t||own.has(k)||(n!=null&&ownN.has(n)))return;const cur=miss.get(k);if(!cur||(cur.n==null&&n!=null))miss.set(k,{t,n:n??(cur&&cur.n)??null,y:y||(cur&&cur.y)||null,src})};
  const net=SER_NET[e.key];if(net)for(const x of net.items||[])addMiss(x.t,x.n,x.y,net.src);
  const rec=e.author&&ENT.authors.map.get(entKey(e.author));
  for(const w of (rec&&rec.works)||[])if(w.s&&serKey(w.s)===e.key)addMiss(w.t,w.n,w.y,'works');
  e.missing=[...miss.values()].sort((x,y)=>(x.n??999)-(y.n??999)||(x.y||9999)-(y.y||9999));
  // numbered gaps nobody has told us about yet (you own 1 and 3: 2 is missing)
  const nums=[...ownN,...e.missing.map(m=>m.n).filter(n=>n!=null)].filter(n=>Number.isInteger(n)&&n>0),max=nums.length?Math.max(...nums):0,
   far=max-new Set(nums).size>100; // (issue 1000 of a comic, or a year typed as the number: not a thousand missing books)
  if(!far)for(let n=1;n<max;n++)if(!nums.includes(n))e.missing.push({t:'',n,y:null,src:'gap'});
  e.missing.sort((x,y)=>(x.n??999)-(y.n??999));
  // the ebook and the audiobook of one book are one book here: finish either and it's read
  const eds=new Map();for(const b of e.books){const k=(b.seriesN??'')+'|'+normT(b.title);(eds.get(k)||eds.set(k,[]).get(k)).push(b)}
  const heard=new Set();let twice=0;e.read=0;
  for(const l of eds.values()){const au=l.filter(b=>bookKind(b)==='audio').length,other=l.length-au,done=l.filter(hasRead).length;
   if(au===1&&other===1){twice++;if(done){e.read++;l.forEach(b=>heard.add(b.id))}}else e.read+=done}
  e.total=Math.max(e.books.length-twice+e.missing.length,far?0:max);
  // what to read next: the first one in order you haven't finished, owned or not
  const all=[...e.books.map(b=>({own:b,n:b.seriesN})),...e.missing.map(m=>({miss:m,n:m.n}))].sort((x,y)=>(x.n??999)-(y.n??999));
  e.started=e.books.some(b=>hasRead(b)||b.status==='reading'||pct(b)>0);
  e.next=all.find(x=>x.own?!(heard.has(x.own.id)||hasRead(x.own)||x.own.status==='dnf'):x.miss.t)||null;
  e.done=e.read>0&&!e.next;
 }
 return [...g.values()];
}
function renderSeries(){
 const dl=$('seriesList');if(dl)dl.innerHTML=[...new Set([...books.values()].map(b=>b.series).filter(Boolean))].sort().map(x=>`<option value="${esc(x)}">`).join('');
 if($('serBand').classList.contains('offpage'))return;
 const all=seriesGroups(),q=nrm($('serQ').value.trim()),show=$('serShow').value;
 $('serSub').textContent=all.length?`${all.length} series · ${all.filter(e=>e.done).length} finished · ${all.filter(e=>e.started&&!e.done).length} on the go`:'';
 let list=all.filter(e=>(!q||nrm(e.name+' '+e.author+' '+e.books.map(b=>b.title).join(' ')).includes(q))&&(!show||(show==='done'?e.done:show==='going'?e.started&&!e.done:!e.started)));
 list.sort((a,b)=>(b.started&&!b.done)-(a.started&&!a.done)||a.done-b.done||a.name.localeCompare(b.name));
 const stTxt=b=>b.status==='reading'?`Reading · ${Math.round(pct(b))}%`:STATUS[b.status];
 $('serList').innerHTML=list.length?list.map(e=>{
  const nx=e.next,busy=serBusy.has(e.key),net=SER_NET[e.key];
  const nextTxt=e.done?'You’ve read every book here. ✓':!nx?'':nx.own?`${nx.own.status==='reading'?'Reading now':'Next up'}: <b>${esc(serNum(nx.n)||'')}</b> ${esc(nx.own.title)} <span class="hint">· ${esc(STATUS[nx.own.status])}</span>`
   :`Next up: <b>${esc(serNum(nx.n)||'')}</b> ${esc(nx.miss.t)} <span class="hint">· not in your library yet</span>`;
  const items=[...e.books.map(b=>({b,n:b.seriesN})),...e.missing.map(m=>({m,n:m.n}))].sort((x,y)=>(x.n??999)-(y.n??999));
  return `<div class="sercard" data-ser="${esc(e.key)}">
   <div class="serhead"><h3 class="serif">${esc(e.name)}</h3><p class="hint">${esc([e.author,`${e.read} of ${e.total} read`,e.books.length<e.total?`${e.books.length} in your library`:''].filter(Boolean).join(' · '))}</p>
    <div class="acts">${(desk||mcpNS)?`<button type="button" class="sm" data-serlook${busy?' disabled':''}>${busy?'Looking…':net?'Look again online':'Find the other books'}</button>`:''}</div></div>
   <div class="serbar" aria-hidden="true"><i style="width:${e.total?Math.round(e.read/e.total*100):0}%"></i></div>
   ${nextTxt?`<div class="sernext">${nextTxt}</div>`:''}
   ${(()=>{const gaps=e.missing.filter(m=>m.n!=null&&m.n<=Math.max(0,...e.books.map(b=>b.seriesN||0))).map(m=>serNum(m.n));
    return gaps.length?`<div class="sergap">${esc(`Missing from your library: ${gaps.join(', ')}`)}</div>`:''})()}
   <div class="serrowb">${items.map(x=>x.b?`<button type="button" class="sbk${x.b.status==='read'?' done':''}" data-id="${esc(x.b.id)}" aria-label="${esc((serNum(x.n)?serNum(x.n)+' ':'')+x.b.title+', '+STATUS[x.b.status])}">${x.n!=null?`<span class="n">${esc(serNum(x.n))}</span>`:''}${coverHTML(x.b)}<span class="t">${esc(x.b.title)}</span><span class="st">${esc(stTxt(x.b))}</span></button>`
    :`<div class="sbk miss" data-t="${esc(x.m.t)}" data-a="${esc(e.author)}" data-n="${x.n??''}" data-y="${x.m.y||''}">${x.m.t?coverHTML({title:x.m.t,author:e.author}):`<div class="ph">${esc(serNum(x.n))}</div>`}${x.m.t&&x.n!=null?`<span class="n">${esc(serNum(x.n))}</span>`:''}<span class="t">${esc(x.m.t||'Missing')}</span><span class="st">${x.m.t?(x.m.y?esc(x.m.y)+' · ':'')+'Not in library':'You don’t have this one'}</span>${!x.m.t?`<button type="button" class="lnk sm" data-serfind="${esc(e.name+(x.n!=null?' '+serNum(x.n):''))}">Look it up</button>`:''}
     ${x.m.t&&canEdit?`<select data-seradd aria-label="Add ${esc(x.m.t)}"><option value="">+ Add…</option><option value="tbr">To be read</option><option value="wishlist">Wishlist</option><option value="interested">Interested</option><option value="unread">On my shelf</option></select>`:''}</div>`).join('')}</div>
   ${net&&net.note?`<p class="hint">${esc(net.note)}</p>`:''}
  </div>`}).join('')
  :`<div class="topempty">${all.length?'No series match.':'No series yet. Add the series name and book number to a book (in the book editor) and its series appears here. Goodreads imports fill them in for you.'}</div>`;
 const shown=list.flatMap(e=>e.missing.filter(m=>m.t).map(m=>({t:m.t,a:e.author,i:'',img:''})));
 if(shown.length)pickCovers(shown,'serBand','serMsg','#serList .sbk.miss');
}
['serQ','serShow'].forEach(k=>$(k).addEventListener('input',renderSeries));
$('serList').addEventListener('click',e=>{const b=e.target.closest('.sbk[data-id]');if(b){openBook(b.dataset.id);return}
 const l=e.target.closest('[data-serlook]');if(l){const k=l.closest('.sercard').dataset.ser,g=seriesGroups().find(x=>x.key===k);if(g)lookupSeries(g)}});
$('serList').addEventListener('change',async e=>{const sel=e.target.closest('[data-seradd]');if(!sel||!sel.value||!canEdit)return;
 const c=sel.closest('.sbk'),g=seriesGroups().find(x=>x.key===sel.closest('.sercard').dataset.ser);if(!g)return;const status=sel.value;
 const b=clean({title:c.dataset.t,author:g.author,series:g.name,seriesN:c.dataset.n,year:c.dataset.y,status});if(status==='tbr')b.queue=endOfQueue();
 sel.disabled=true;try{await put(newId(),b);toast(`Added “${b.title}” — ${STATUS[status]}.`)}catch(err){sel.disabled=false;toast('Could not add it.')}});
const WORDN={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,first:1,second:2,third:3,fourth:4,fifth:5,sixth:6,seventh:7,eighth:8,ninth:9,tenth:10};
// what Open Library says about a book's place in a series: null when it isn't listed in it, else {n, set}; n is null
// when only the series is given, and set is true for several books in one ("1-7")
function olSeries(d,key){
 const names=[].concat(d.series_name||[]),i=names.findIndex(x=>serKey(x)===key);
 if(i>=0){const p=String([].concat(d.series_position||[])[i]??'').trim(),one=/^\d+(\.\d+)?$/.test(p);return {n:one?+p:null,set:!one&&/\d\s*[-–,&]\s*\d/.test(p)}}
 return (d.subject||[]).some(s=>/^series:/i.test(s)&&serKey(s.slice(7).replace(/_/g,' '))===key)?{n:null,set:false}:null;
}
// the whole series online: Wikidata knows the order of well-known series; Google Books and Open Library fill in the rest
async function lookupSeries(g){
 if(serBusy.has(g.key))return;serBusy.add(g.key);renderSeries();
 const found=new Map(),srcs=new Set(),last=nrm(g.author).split(/\s+/).pop()||'';
 const add=(t,n,y,src,sure)=>{t=strip(t).replace(SER_TITLE,'$1').replace(/\s*[:(]\s*(a novel|book \w+|volume \w+|the \w+ (series|saga|trilogy))\)?\s*$/i,'').trim();if(!t||t.length>150)return;
  if(!sure&&serKey(t)===g.key||/\b(box(ed)? ?set|collection|books? \d+\s*[-–&]\s*\d+|omnibus|bundle|trilogy|series)\b/i.test(t))return;
  const k=normT(t),cur=found.get(k);if(!cur){found.set(k,{t,n:n??null,y:y||null});srcs.add(src)}else{if(cur.n==null&&n!=null)cur.n=n;if(!cur.y&&y)cur.y=y}};
 const numIn=(txt)=>{const sk=g.key.split(' ').filter(w=>w.length>2);const T=nrm(txt);if(!sk.length||!sk.every(w=>T.includes(w)))return undefined;
  const m=T.match(new RegExp(`(?:book|volume|vol\\.?|part|#)\\s*(\\d{1,2}(?:\\.5)?|${Object.keys(WORDN).join('|')})\\b`))||T.match(new RegExp(`\\b(${Object.keys(WORDN).filter(w=>/st$|nd$|rd$|th$/.test(w)).join('|')}) (?:book|novel|volume|installment|instalment)`));
  return m?(WORDN[m[1]]??Number(m[1])):null};
 // a site that couldn't be reached says nothing about the series, unlike one that found nothing
 let asked=0,failed=0;const ask=async f=>{asked++;try{await f()}catch(e){failed++}};
 try{
  // 1. Wikidata: the series item, then every work that's part of it with its number
  await ask(async()=>{const sr=jsonIn(textOf(await webGet(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(g.name)}&language=en&type=item&limit=10&format=json`,`Return the raw JSON search results for ${g.name}`)),'search');
   const cands=((sr&&sr.search)||[]).filter(x=>/series|saga|trilogy|sequence|cycle|novels/i.test(x.description||'')&&(!last||nrm(x.description||'').includes(last)||serKey(x.label||'')===g.key));
   const pick=cands.find(x=>!last||nrm(x.description||'').includes(last))||cands[0];
   if(pick&&/^Q\d+$/.test(pick.id)){
    const q=`SELECT ?item ?itemLabel ?ord (MIN(?date) AS ?d) WHERE { ?item p:P179 ?st . ?st ps:P179 wd:${pick.id} . OPTIONAL { ?st pq:P1545 ?ord } OPTIONAL { ?item wdt:P577 ?date } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } GROUP BY ?item ?itemLabel ?ord LIMIT 80`;
    const r=jsonIn(textOf(await webGet(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`,`Return the raw JSON results of this Wikidata query`)),'results');
    for(const x of (r&&r.results&&r.results.bindings)||[]){const t=x.itemLabel&&x.itemLabel.value;if(!t||/^Q\d+$/.test(t))continue;
     const n=x.ord&&Number(x.ord.value);add(t,Number.isFinite(n)&&n>=0?n:null,x.d?yr(String(x.d.value).slice(0,4)):null,'Wikidata')}}
  });
  // 2. Google Books: the author's books that call themselves part of the series
  await ask(async()=>{const j=jsonIn(textOf(await webGet(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent('"'+g.name.replace(/^the\s+/i,'')+'"'+(g.author?' inauthor:"'+g.author+'"':''))}&maxResults=40&printType=books&langRestrict=en&fields=items(volumeInfo(title,subtitle,authors,publishedDate,description,seriesInfo))`,`Return the raw JSON book search results for the ${g.name} series`)),'items');
   for(const it of (j&&j.items)||[]){const v=it.volumeInfo||{};if(g.author&&!(v.authors||[]).some(a=>entKey(a)===entKey(g.author)||nrm(a).includes(last)))continue;
    const n=numIn([v.title,v.subtitle].filter(Boolean).join(' '))??numIn(String(v.description||'').slice(0,400));
    const si=v.seriesInfo&&v.seriesInfo.bookDisplayNumber;
    if(n===undefined&&!si)continue;add(v.title,si?Number(si):n,yr(String(v.publishedDate||'').slice(0,4)),'Google Books')}
  });
  // 3. Open Library: books it lists in the series (some with their place in it), and titles shaped like "Name (Series #2)"
  await ask(async()=>{const j=jsonIn(textOf(await webGet(`https://openlibrary.org/search.json?q=${encodeURIComponent(g.name.replace(/^the\s+/i,''))}${g.author?'&author='+encodeURIComponent(g.author):''}&limit=40&fields=title,subtitle,first_publish_year,series_name,series_position,subject,language`,`Return the raw JSON search results for the ${g.name} series`)),'docs');
   const docs=((j&&j.docs)||[]).filter(d=>d&&d.title).map(d=>({d,s:olSeries(d,g.key)})),taken=new Set(docs.filter(x=>x.s&&x.s.n!=null).map(x=>x.s.n));
   for(const {d,s} of docs){const n=s&&s.n!=null?s.n:numIn([d.title,d.subtitle].filter(Boolean).join(' '));if(s?s.set:n===undefined)continue;
    // one that only mentions the series: not a translation, a set, or another version of a book that has its place
    if(!s&&(taken.has(n)||(d.language&&!d.language.includes('eng'))||DISC_JUNK.test(d.title)||/ \/ /.test(d.title)))continue;
    add(d.title,n,d.first_publish_year,'Open Library',!!s&&s.n!=null)}
  });
  const old=SER_NET[g.key];
  if(failed===asked){ // offline: what was found before stays, and it's asked again next time
   serNetVer++;SER_NET[g.key]={at:'',items:[],src:'',...old,note:'The web search didn’t work this time.'};serSave();return}
  if(failed)for(const x of (old&&old.items)||[])if(!found.has(normT(x.t))){found.set(normT(x.t),x);if(old.src)for(const s of old.src.split(' + '))srcs.add(s)}
  const items=[...found.values()];
  // the books you own count as found, so they aren't listed twice under a slightly different title
  serNetVer++;SER_NET[g.key]={at:new Date().toISOString(),items,src:[...srcs].join(' + '),
   note:items.length?`Found ${items.length} book${items.length>1?'s':''} in this series on ${[...srcs].join(' + ')}.`:'Couldn’t find more of this series online. You can add the others yourself.'};
  serSave();
  // fill in missing numbers on books you own when the look-up knows them
  if(canEdit)for(const b of g.books){if(b.seriesN!=null)continue;const hit=found.get(normT(b.title));if(hit&&hit.n!=null){try{await put(b.id,clean({...books.get(b.id),seriesN:hit.n}))}catch(e){}}}
 }finally{serBusy.delete(g.key);renderSeries()}
}

/* ---------- reading now: completion tracker ---------- */
const DAY=864e5;
function pace(b){
 const p=pct(b);if(!b.started||p<=0)return null;
 const days=Math.round((new Date(today()+'T12:00')-new Date(b.started+'T12:00'))/DAY)+1;
 if(!(days>=2))return null; // need a couple of days before a pace means anything
 const perDay=p/days,left=(100-p)/perDay,e=new Date(Date.now()+left*DAY);
 const eta=`${e.getFullYear()}-${String(e.getMonth()+1).padStart(2,'0')}-${String(e.getDate()).padStart(2,'0')}`;
 return {days,perDay,eta,pagesDay:b.mode!=='time'&&b.pages?perDay/100*b.pages:null,minsDay:b.mode==='time'&&b.mins?perDay/100*b.mins:null};
}
const FMT_MD=new Intl.DateTimeFormat(I18N.locale,{month:'short',day:'numeric'});
function renderReading(){
 const list=statusRows('reading').slice()
  .sort((a,b)=>String(b.updated).localeCompare(String(a.updated)));
 $('readingBand').hidden=!list.length;libPanels();if(!list.length){$('rlist').innerHTML='';return}
 const avg=Math.round(list.reduce((s,b)=>s+pct(b),0)/list.length);
 $('rSum').textContent=`${list.length} book${list.length>1?'s':''} on the go · ${avg}% average`;
 $('rlist').innerHTML=list.map(b=>{
  const p=pct(b),pc=pace(b),c=CLOTH[hash(b.title+b.author)%CLOTH.length];
  const left=b.mode==='pages'&&b.pages?`${(b.pages-(b.progress||0)).toLocaleString()} pages to go`:b.mode==='time'&&b.mins?`${hm(b.mins-(b.progress||0))} to go`:`${Math.round(100-p)}% to go`;
  const short=d=>{const x=new Date(d+'T12:00');return isNaN(x)?'':FMT_MD.format(x)};
  const sp=speedOf(b);
  const meta=[progTxt(b),sp?sp.txt:'',pc&&p<100&&pc.pagesDay&&!sp?`~${Math.max(1,Math.round(pc.pagesDay))} pages/day`:'',pc&&p<100&&pc.minsDay?`~${hm(Math.max(1,pc.minsDay))}/day`:'',pc&&p<100?`done ~${short(pc.eta)}`:left].filter(Boolean);
  const log=(b.log||[]).slice(-20);
  const step=b.mode==='percent'?[5,10]:b.mode==='time'?[30,60]:[10,25];
  return `<article class="rc" data-id="${esc(b.id)}" style="--c:${c}">
   <div class="rtop"><div class="rcv" data-open style="cursor:pointer">${coverHTML(b)}<span class="pct">${Math.round(p)}%</span></div><div class="rinfo"><div class="t" data-open>${esc(b.title)}</div><div class="a">${esc(b.author)}</div>
   <div class="bar"><i style="width:${p.toFixed(1)}%"></i></div>
   <div class="rmeta">${meta.map(esc).join(' · ')}</div>
</div></div>
   ${canEdit?`<div class="rform rprog">
    ${b.mode==='time'?`<label class="unit">At<input type="text" inputmode="numeric" value="${hmc(b.progress||0)}" placeholder="h:mm" aria-label="Time listened, hours and minutes" data-v style="width:7ch"></label>`
     :`<label class="unit">${b.mode==='percent'?'At':'Page'}<input type="number" min="0" inputmode="numeric" value="${Math.round(b.progress||0)}" aria-label="${b.mode==='percent'?'Percent read':'Current page'}" data-v>${b.mode==='percent'?'%':''}</label>`}
    <button type="button" data-go>Update</button>
    <button type="button" data-add="${step[0]}">+${b.mode==='time'?hm(step[0]):step[0]}${b.mode==='percent'?'%':''}</button>
   </div>
   <div class="rlinks">${b.file?(b.file.type==='audio'?'<button type="button" class="lnk" data-read><b>🎧 Keep listening</b></button>':'<button type="button" class="lnk" data-read><b>📖 Keep reading</b></button>'):''}<button type="button" class="lnk" data-th>Add a thought</button>${['pages','percent',...(b.format==='Audiobook'||b.mins||b.mode==='time'?['time']:[])].filter(m=>m!==b.mode).slice(0,b.format==='Audiobook'?2:1).map(m=>`<button type="button" class="lnk" data-m="${m}">Track by ${m==='percent'?'%':m}</button>`).join('')}<button type="button" class="lnk" data-timer>${timerNow&&timerNow.id===b.id?'⏱ Timing…':'⏱ Start timer'}</button><button type="button" class="lnk" data-dnf>Didn’t finish</button><button type="button" class="pri sm" data-done>Finished</button></div>`:''}
  </article>`}).join('');
}
const convert=(b,mode)=>{ // keep the same position when switching units
 if(mode===b.mode)return b.progress||0;
 const p=pct({...b,status:'x'});
 return mode==='percent'?Math.round(p):mode==='time'?(b.mins?Math.round(p/100*b.mins):0):(b.pages?Math.round(p/100*b.pages):0);
};
async function setProgress(id,value,mode){
 const old=books.get(id);if(!old)return;
 const base=clean({...old,mode:mode||old.mode});
 if(mode&&mode!==old.mode)value=convert(old,mode);
 if(mode==='pages'&&!old.pages){toast('Add the page count first — tap the title to edit the book.');return}
 if(mode==='time'&&!old.mins){toast('Add the audiobook’s length first — tap the title to edit the book.');return}
 const nb=withProgress(base,value,old);
 try{await put(id,nb);
  if(nb.status==='read'&&old.status!=='read')toast(`Finished “${nb.title}” — nicely done.`,undoOf(id,old,nb));
 }catch(e){toast('Could not save progress. Please try again.')}
}
$('rlist').addEventListener('click',e=>{
 const card=e.target.closest('.rc');if(!card)return;const id=card.dataset.id,b=books.get(id);if(!b)return;
 if(e.target.closest('[data-open]'))return openBook(id);
 if(e.target.closest('[data-read]'))return openReader(id);
 const m=e.target.closest('[data-m]');if(m)return setProgress(id,b.progress,m.dataset.m);
 const rv=()=>{const v=card.querySelector('[data-v]').value;return b.mode==='time'?parseHM(v):v};
 if(e.target.closest('[data-go]'))return setProgress(id,rv());
 const a=e.target.closest('[data-add]');if(a)return setProgress(id,(b.progress||0)+Number(a.dataset.add));
 if(e.target.closest('[data-done]'))return markDone(id);
 if(e.target.closest('[data-timer]'))return timerNow&&timerNow.id===id?timerStop():timerStart(id);
 if(e.target.closest('[data-dnf]'))return setStatus(id,'dnf',{},`Moved “${b.title}” to Did not finish — your progress is kept.`);
 if(e.target.closest('[data-th]')){editBook(id);setTimeout(()=>{$('thSec').scrollIntoView({block:'start'});$('thText').focus()},60);return}
});
async function markNotRead(id){
 const old=books.get(id);if(!old)return false;
 try{const nb=clean(notReadOf(old));await put(id,nb);toast(`“${old.title}” is back on the shelf, not read.`,undoOf(id,old,nb));return true}catch(e){toast('Could not save. Please try again.');return false}
}
async function markDone(id){
 const old=books.get(id);if(!old)return;
 const nb=withProgress(clean({...old,status:'read'}),fullOf(old),old);
 try{await put(id,nb);toast(`Finished “${nb.title}” — nicely done.`,undoOf(id,old,nb))}catch(e){toast('Could not save. Please try again.')}
}
$('rlist').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-v]')){const id=e.target.closest('.rc').dataset.id,b=books.get(id);setProgress(id,b&&b.mode==='time'?parseHM(e.target.value):e.target.value)}});


$('keepCards').addEventListener('click',e=>{const b=e.target.closest('[data-keep]');if(b)openReader(b.dataset.keep)});

// a gap in a series: search for it (in your library and online)
$('serList').addEventListener('click',e=>{const b=e.target.closest('[data-serfind]');if(b){e.stopPropagation();openSearch(b.dataset.serfind)}},true);
