/* ---------- Top 5 page ---------- */
const TOPKEY=LS+'-top5';let top={all:[],years:{}},topRef=null,topYear=String(new Date().getFullYear());
const cleanPicks=a=>Array.isArray(a)?a.filter(x=>x&&typeof x.id==='string').slice(0,5).map(x=>({id:x.id.slice(0,40),why:String(x.why||'').slice(0,200)})):[];
function setTop(t){t=t||{};const ys={};for(const [y,v] of Object.entries(t.years||{}))if(/^\d{4}$/.test(y))ys[y]=cleanPicks(v);top={all:cleanPicks(t.all),years:ys}}
try{setTop(JSON.parse(localStorage.getItem(TOPKEY)||'{}'))}catch(e){}
async function saveTop(next){
 const prev=top;setTop(next);renderTop();
 try{if(topRef)await topRef.set(top);else localStorage.setItem(TOPKEY,JSON.stringify(top))}
 catch(e){top=prev;renderTop();toast('Could not save your Top 5. Please try again.')}
}
const yearOfFinish=b=>b.finished?String(b.finished).slice(0,4):'';
const rankScore=(a,b)=>(b.rating||0)-(a.rating||0)||String(b.finished||'').localeCompare(String(a.finished||''))||a.title.localeCompare(b.title);
function eligible(kind){
 const all=[...books.entries()].map(([id,b])=>({id,...b}));
 return kind==='all'?all.filter(b=>b.status==='read'||b.rating>0):all.filter(b=>yearOfFinish(b)===topYear);
}
function picksFor(kind){return (kind==='all'?top.all:(top.years[topYear]||[])).filter(p=>books.has(p.id))}
function renderTopList(kind,box,sub){
 const picks=picksFor(kind),pool=eligible(kind);
 let shown=picks,sugg=false;
 const ownKey=kind==='all'?'all':'yr'+topYear;
 if(!picks.length&&!pickOwn[ownKey]){shown=[...pool].filter(b=>b.rating>0).sort(rankScore).slice(0,5).map(b=>({id:b.id,why:''}));sugg=shown.length>0}
 sub.textContent=kind==='all'?`Chosen from ${pool.length} book${pool.length===1?'':'s'} you’ve read`:`${pool.length} book${pool.length===1?'':'s'} finished in ${topYear}`;
 if(!shown.length&&!canEdit){box.innerHTML='<div class="topempty">No picks yet.</div>';return}
 if(!pool.length&&!picks.length){box.innerHTML=`<div class="topempty">${kind==='all'?'Mark books as read (or rate them) and they’ll be ready to rank here.':`No books finished in ${topYear} yet. Books get a finish date when you mark them read.`}</div>`;return}
 const card=(p,i)=>{const b=books.get(p.id);
  return `<article class="pk${i===0?' first':''}" data-id="${esc(p.id)}" data-kind="${kind}"><span class="rk">${i+1}</span>${coverHTML(b)}
   <div><div class="t" data-open>${esc(b.title)}</div><div class="a">${esc(b.author)}</div>
    <div class="pmeta">${b.rating?`<span class="srow" style="--s:14px">${starRow(b.rating)}</span><span>${fmtR(b.rating)}</span>`:''}${b.finished?`<span>Finished ${esc(fmtD(b.finished))}</span>`:''}</div>
    ${!sugg&&canEdit?`<input class="whyin" data-why maxlength="200" placeholder="Why it’s here (optional)" value="${esc(p.why)}" aria-label="Why ${esc(b.title)} is in your top 5">`:p.why?`<div class="why">${esc(p.why)}</div>`:''}
    ${!sugg&&canEdit?`<div class="ops"><button type="button" data-mv="-1" aria-label="Move up"${i?'':' disabled'}>↑</button><button type="button" data-mv="1" aria-label="Move down"${i<shown.length-1?'':' disabled'}>↓</button><button type="button" data-rm>Remove</button></div>`:''}</div></article>`};
 const used=new Set(picks.map(p=>p.id)),left=pool.filter(b=>!used.has(b.id)).sort(rankScore);
 const others=kind==='all'?[]:[...books.entries()].map(([id,b])=>({id,...b})).filter(b=>b.status==='read'&&yearOfFinish(b)!==topYear&&!used.has(b.id)).sort(rankScore);
 const adder=!sugg&&canEdit&&picks.length<5&&(left.length||others.length)?`<div class="slot5"><label for="add-${kind}">Add #${picks.length+1}</label><select id="add-${kind}" data-add="${kind}"><option value="">Choose a book…</option>
   ${left.length?`<optgroup label="${kind==='all'?'Read':'Finished in '+topYear}">${left.map(b=>`<option value="${esc(b.id)}">${esc(b.title)}${b.rating?' — '+fmtR(b.rating)+'★':''}</option>`).join('')}</optgroup>`:''}
   ${others.length?`<optgroup label="Other read books">${others.map(b=>`<option value="${esc(b.id)}">${esc(b.title)}</option>`).join('')}</optgroup>`:''}</select></div>`:'';
 const cards=shown.map(card);
 box.innerHTML=(sugg?`<div class="suggbar"><span>Suggested from your ratings.</span>${canEdit?`<button type="button" class="pri" data-keep="${kind}">Use these</button><button type="button" data-pick="${kind}">Pick my own</button>`:''}</div>`:'')+
  `<div class="podium${sugg?' sugg':''}">${cards[0]||adder}<div class="rest">${cards.slice(1).join('')}${cards.length?adder:''}</div></div>`;
 box.dataset.sugg=sugg?'1':'';
}
const pickOwn={};
function renderTop(){
 const ys=new Set([String(new Date().getFullYear()),topYear,...Object.keys(top.years||{})]);
 for(const b of books.values()){const y=yearOfFinish(b);if(y)ys.add(y)}
 $('topYear').innerHTML=[...ys].sort().reverse().map(y=>`<option${y===topYear?' selected':''}>${y}</option>`).join('');
 renderTopList('all',$('allList'),$('allSub'));renderTopList('yr',$('yrList'),$('yrSub'));
}
function topPatch(kind,fn){const n={all:[...top.all],years:{...top.years}};const cur=kind==='all'?n.all:[...(n.years[topYear]||[])];const out=fn(cur);if(kind==='all')n.all=out;else n.years[topYear]=out;return saveTop(n)}
['allList','yrList'].forEach(bid=>{
 const box=$(bid);
 box.addEventListener('click',e=>{
  const keep=e.target.closest('[data-keep]');
  if(keep){const kind=keep.dataset.keep,pool=eligible(kind).filter(b=>b.rating>0).sort(rankScore).slice(0,5);return topPatch(kind,()=>pool.map(b=>({id:b.id,why:''})))}
  const pick=e.target.closest('[data-pick]');
  if(pick){const kind=pick.dataset.pick;pickOwn[kind==='all'?'all':'yr'+topYear]=true;renderTop();box.querySelector('select')?.focus();return}
  const card=e.target.closest('.pk');if(!card)return;const id=card.dataset.id,kind=card.dataset.kind;
  if(e.target.closest('[data-open]'))return openBook(id);
  const mv=e.target.closest('[data-mv]');
  if(mv)return topPatch(kind,cur=>{const i=cur.findIndex(p=>p.id===id),j=i+Number(mv.dataset.mv);if(i<0||j<0||j>=cur.length)return cur;[cur[i],cur[j]]=[cur[j],cur[i]];return cur});
  if(e.target.closest('[data-rm]')){const before=kind==='all'?top.all:(top.years[topYear]||[]);return topPatch(kind,cur=>cur.filter(p=>p.id!==id)).then(()=>toast(`Removed “${books.get(id)?.title||'book'}” from your Top 5.`,()=>topPatch(kind,()=>before)))}
 });
 box.addEventListener('change',e=>{
  const sel=e.target.closest('[data-add]');if(sel&&sel.value){const id=sel.value,kind=sel.dataset.add;topPatch(kind,cur=>cur.some(p=>p.id===id)||cur.length>=5?cur:[...cur,{id,why:''}])}
  const w=e.target.closest('[data-why]');if(w){const card=w.closest('.pk'),id=card.dataset.id,kind=card.dataset.kind,v=w.value.trim().slice(0,200);
   topPatch(kind,cur=>cur.map(p=>p.id===id?{...p,why:v}:p))}
 });
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-why]'))e.target.blur()});
});
$('topYear').addEventListener('change',()=>{topYear=$('topYear').value;renderTop()});
function topText(kind){
 const picks=picksFor(kind).length?picksFor(kind):[];if(!picks.length)return '';
 return (kind==='all'?'My top 5 books of all time':`My top 5 books of ${topYear}`)+':\n'+picks.map((p,i)=>{const b=books.get(p.id);return `${i+1}. ${b.title}${b.author?' by '+b.author:''}${b.rating?` (${fmtR(b.rating)}★)`:''}${p.why?' — '+p.why:''}`}).join('\n');
}
[['allCopy','all'],['yrCopy','yr']].forEach(([bid,kind])=>$(bid).addEventListener('click',async()=>{
 const t=topText(kind);if(!t){toast('Pick some books first.');return}
 try{await navigator.clipboard.writeText(t);toast('Copied your list.')}catch(e){toast('Copy didn’t work in this browser.')}
}));
// pages: #library (default), #authors, #publishers, #top-5
// which parts of the Library page each tab shows: Reading has the progress cards, TBR and Interested
// their own lists with quick-add, All the shelf; the other tabs (and Reading with nothing on the go) the book list
let curView='books';
function libPanels(){
 const on=curView==='books',t=libTab,rd=on&&t==='reading'&&!$('readingBand').hidden;
 $('stats').classList.toggle('offpage',!on);
 $('readingBand').classList.toggle('offpage',!(on&&t==='reading'));
 $('caseBand').classList.toggle('offpage',!(on&&t==='library'));
 $('nextBand').classList.toggle('offpage',!(on&&(t==='tbr'||t==='interested')));
 $('tbrCol').classList.toggle('offpage',t!=='tbr');$('intCol').classList.toggle('offpage',t!=='interested');
 $('nextGrid').classList.toggle('one',true);
 $('serBand').classList.toggle('offpage',!(on&&t==='series'));
 document.querySelector('main.bookspg').classList.toggle('offpage',!on||t==='tbr'||t==='interested'||t==='series'||rd);
}
const NAV_GROUPS=[['navDiscG','gsubDisc',['rec','discover','new']],['navStatsG','gsubStats',['cal','years','top','authors','publishers']]],navLast={};
// each page you go to remembers the one you came from (kept with the browser's own history, so it's still right
// after Back, Forward or a reload); true when it's a page newly gone to, not one gone back to
let lastHash=null;
function trail(){
 const st=history.state,fresh=!(st&&st.stFrom!==undefined),first=lastHash===null;
 if(fresh)try{history.replaceState({...(st||{}),stFrom:lastHash},'')}catch(e){}
 lastHash=location.hash||'#library';return fresh&&!first}
function route(){
 const fresh=trail(),was0=curView;
 const h=location.hash,t=h.slice(1),hk=HASH_KIND[t];
 // Books, Comics and Audiobooks: the Library page for that kind
 const kindMoved=hk?setKind(hk):t==='library'?setKind('book'):false;
 const view=/^#book\//.test(h)?'book':hk?'books':h==='#for-you'?'rec':h==='#discover'?'discover':h==='#new-releases'?'new':h==='#top-5'?'top':h==='#years'?'years':h==='#authors'?'authors':h==='#publishers'?'publishers':h==='#calendar'?'cal':'books';
 curView=view; // set first: the panels drawn below depend on which page is showing
 // the Library page is home; #reading, #tbr and the other tabs open it on that tab
 if(view==='books'){const nt=LTABS.some(x=>x[0]===t)?t:'library';if(nt!==libTab||!route.done){libTab=nt;route.done=true;applyLibTab()}else if(kindMoved)applyLibTab()}
 else if(!route.done){route.done=true;applyLibTab()}
 document.querySelectorAll('.books').forEach(el=>el.classList.toggle('offpage',view!=='books'));
 libPanels();
 document.querySelectorAll('.calpg').forEach(el=>el.classList.toggle('offpage',view!=='cal'));
 // a book's own page
 {const was=!$('bookPage').hidden;$('bookPage').hidden=view!=='book';if(view==='book'){if(!was)bookTitle=document.title;renderBookPage()}else if(was&&bookTitle){document.title=bookTitle;bookTitle=''}}
 if(view==='cal')renderCal();
 $('topPage').hidden=view!=='top';$('discPage').hidden=view!=='discover';$('newPage').hidden=view!=='new';if(view==='new')renderNew();$('recPage').hidden=view!=='rec';if(view==='rec')renderRecs();if(view==='discover')renderDiscover();$('yrPage').hidden=view!=='years';if(view==='years')renderYears();$('entPage').hidden=view!=='authors'&&view!=='publishers';
 $('navLib').setAttribute('href',!kindOn&&libTab&&libTab!=='library'?'#'+libTab:'#library');
 renderKinds();
 [['navCal','cal'],['navRec','rec'],['navDisc','discover'],['navNew','new'],['navAuth','authors'],['navPub','publishers'],['navYears','years'],['navTop','top']].forEach(([id,v])=>$(id).setAttribute('aria-current',v===view?'page':'false'));
 // the pages are in groups: Discover (For you, Popular, New releases) and Stats (Calendar, Years, Top 5, Authors,
 // Publishers); a group's tab opens the page last seen in it, and its pages show as a second row of tabs
 for(const [g,sub,views] of NAV_GROUPS){const on=views.includes(view);$(sub).hidden=!on;$(g).setAttribute('aria-current',on?'page':'false');
  if(on){navLast[g]=h;$(g).setAttribute('href',h)}}
 if(view==='top')renderTop();
 if(view==='authors'||view==='publishers'){if(entKind!==view){entKind=view;$('entQ').value='';$('entShow').value=''}renderEnt()}
 // a page you go to starts at its top; one you go back to stays where the browser puts it
 if(fresh&&(view!==was0||view==='book'))scrollTo({top:0});
}
addEventListener('hashchange',route);

/* ---------- library tabs ---------- */
// each tab is a #name view of the Library page: it sets the status filter and shows the panels that fit
const LTABS=[['library','All',''],['reading','Reading','reading'],['tbr','TBR','tbr'],['interested','Interested','interested'],['read','Read','read'],['series','Series','#series'],
 ['shelf','On the shelf','unread'],['wishlist','Wishlist','wishlist'],['lent','Lent out','lent'],['dnf','Did not finish','dnf']];
const LTAB_EMPTY={reading:'You’re not reading anything right now. Start something from your TBR!',tbr:'Your TBR is empty — add a title above or promote one from Interested.',
 interested:'Nothing here yet. Add books you’re curious about above.',read:'No finished books yet.',shelf:'No unread books on your shelf.',wishlist:'Your wishlist is empty.',lent:'You haven’t lent any books out.',dnf:'You’ve finished everything you started. Impressive.'};
let libTab='library';
// what kind of book: an audiobook, a comic (a comic file, the Comic format, or a comics, manga or graphic-novel genre or tag), or a book
const COMIC_RE=/\b(comics?|comic books?|graphic novels?|manga|manhwa|manhua|webtoons?|bandes? dessinées?)\b/i;
function bookKind(b){if(b.format==='Audiobook'||(b.file&&b.file.type==='audio'))return 'audio';
 if(b.format==='Comic'||(b.file&&b.file.type==='cbz')||COMIC_RE.test(b.genre||'')||(b.tags||[]).some(t=>COMIC_RE.test(t)))return 'comic';return 'book'}
// books, comics and audiobooks each have their own place: Books (the Library tab), Comics and Audiobooks in the
// page tabs, once the library has more than one kind. Each has its own Reading, TBR and other lists.
const KIND_HASH={book:'#library',comic:'#comics',audio:'#audiobooks'},HASH_KIND={comics:'comic',audiobooks:'audio'};
let libKind='book',kindOn=false;try{libKind=localStorage.getItem(LS+'-kind')||'book'}catch(e){}if(!KIND_HASH[libKind])libKind='book';
function setKind(k){if(k===libKind)return false;libKind=k;try{localStorage.setItem(LS+'-kind',k)}catch(e){}return true}
function renderKinds(){const n=kindCounts();
 const several=Object.values(n).filter(Boolean).length>1;kindOn=several;
 $('navComics').hidden=!several||!n.comic;$('navAudio').hidden=!several||!n.audio;$('navLib').querySelector('.nl').textContent=several?'Books':'Library';
 // the place you were in has nothing left (its last comic was deleted, say): back to the books
 if(several&&!n[libKind]&&booted){setKind(n.book?'book':n.comic?'comic':'audio');if(curView==='books'&&location.hash!==KIND_HASH[libKind]&&(HASH_KIND[location.hash.slice(1)]||location.hash==='#library'))history.replaceState(history.state,'',KIND_HASH[libKind])}
 // (a book's own page belongs to the place its kind of book lives)
 const onBook=curView==='book',bk=onBook&&books.get(bookId()),at=bk?bookKind(bk):libKind;
 const cur=curView==='books'||onBook;$('navLib').setAttribute('aria-current',cur&&(!several||at==='book')?'page':'false');
 $('navComics').setAttribute('aria-current',cur&&several&&at==='comic'?'page':'false');$('navAudio').setAttribute('aria-current',cur&&several&&at==='audio'?'page':'false')}
let tabsShown=null;
function renderTabs(){
 renderKinds();
 const c={...libCounts().status};
 c['#series']=seriesGroups().length;
 $('stabs').innerHTML=LTABS.filter(([k,,st])=>!st||c[st]||k===libTab||['reading','tbr'].includes(k))
  .map(([k,l,st])=>`<a href="${k==='library'&&kindOn?KIND_HASH[libKind]:'#'+k}"${k===libTab?' aria-current="page"':''}>${esc(l)}<span>${st?(c[st]||0):kindOn&&libKind?Object.values(c).reduce((a,x)=>a+x,0)-(c['#series']||0):books.size}</span></a>`).join('');
 // the current tab scrolled into view (on a narrow screen), once the page has been laid out: measuring it here,
 // in the middle of a redraw, made the browser lay out the whole page an extra time
 if(libTab!==tabsShown){tabsShown=libTab;requestAnimationFrame(()=>{const cur=$('stabs').querySelector('[aria-current]');if(cur){const r=$('stabs'),o=cur.offsetLeft-r.offsetLeft;if(o<r.scrollLeft||o+cur.offsetWidth>r.scrollLeft+r.clientWidth)r.scrollLeft=Math.max(0,o-16)}})}
}
function applyLibTab(){
 const t=LTABS.find(x=>x[0]===libTab)||LTABS[0],all=t[0]==='library';
 $('fStatus').value=t[2]&&t[2][0]!=='#'?t[2]:'';
 // the list sorts by what matters for the tab (series order in Comics), unless you've picked a sort yourself for this place
 renderKinds();$('sort').value=placeSort(libTab);bview=placeView();comicSer='';
 render();
}
$('sort').addEventListener('change',()=>{try{localStorage.setItem(SORT_KEY(),$('sort').value)}catch(e){}});

/* ---------- smart search: understands plain-English filters + full-text across everything ---------- */
const nrm=s=>String(s??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const STOP=new Set('a an the and or of to in on for me my i im i\'m ive i\'ve show find list give get all any some books book titles title that which with what whats what\'s who whose are is was were did do does have has had about from please everything stuff things one ones novel novels'.split(' '));
const GENRE_SYN=[[/\b(sci-?fi|scifi)\b/,'science fiction'],[/\bnon-?fiction\b/,'non'],[/\b(ya|young adult)\b/,'young adult'],[/\blit ?fic\b/,'literary'],[/\bfantasy\b/,'fantasy'],[/\bmysteries\b/,'myster'],[/\bthrillers?\b/,'thriller'],[/\bclassics?\b/,'classic'],[/\bhorror\b/,'horror'],[/\bromance\b/,'romance'],[/\bpoetry\b/,'poetry'],[/\bhistory\b/,'histor'],[/\bbiograph(y|ies)\b/,'biograph'],[/\bmemoirs?\b/,'memoir']];
function parseQuery(q){
 const F=[],terms=[],O=' '+q+' ';let W=O.toLowerCase();
 const take=(re,fn)=>{const g=new RegExp(re.source,'g'+re.flags.replace('g',''));const hits=[];let m;while((m=g.exec(W))){if(!m[0]){g.lastIndex++;continue}hits.push([[...m],m.index])}
  for(const [m,i] of hits){if(W.slice(i,i+m[0].length).trim()!==m[0].trim())continue;const src=O.slice(i,i+m[0].length).trim();const f=fn(m,src);if(!f)continue;
   if(f!==true)(Array.isArray(f)?f:[f]).forEach(x=>F.push({src,...x}));W=W.slice(0,i)+' '.repeat(m[0].length)+W.slice(i+m[0].length)}};
 const yy=v=>+v,stat=(sts,label)=>({k:'Status',v:label,t:b=>sts.includes(b.status)});
 const rateF=(op,n)=>{n=Math.max(0,Math.min(5,+n));
  return op==='min'?{k:'Rating',v:`${fmtR(n)}★ or more`,t:b=>b.rating>=n}:op==='max'?{k:'Rating',v:`below ${fmtR(n)}★`,t:b=>b.rating>0&&b.rating<n}
   :Number.isInteger(n)?{k:'Rating',v:n===5?'5★':`${n}–${n}¾★`,t:b=>b.rating>0&&(n===5?b.rating===5:Math.floor(b.rating)===n)}:{k:'Rating',v:`${fmtR(n)}★`,t:b=>b.rating===n}};
 const opOf=w=>!w?null:/least|above|over|more|>|≥|\+|up|higher|plus|better|min/.test(w)?'min':/below|under|less|<|lower|max/.test(w)?'max':null;
 // quoted phrases stay together
 take(/"([^"]+)"/,m=>{terms.push(nrm(m[1]));return true});
 // key:value
 take(/\b(author|by|title|genre|publisher|status|year|published|finished|read|rating|stars|pages|format|lent|isbn|has|location|shelf)\s*:\s*("[^"]+"|\S+)/,m=>{
  const k=m[1],v=m[2].replace(/^"|"$/g,''),nv=nrm(v);
  if(k==='author'||k==='by')return {k:'Author',v,t:b=>nrm(b.author).includes(nv)};
  if(k==='title')return {k:'Title',v,t:b=>nrm(b.title).includes(nv)};
  if(k==='genre')return {k:'Genre',v,t:b=>nrm(b.genre).includes(nv)};
  if(k==='publisher')return {k:'Publisher',v,t:b=>nrm(b.publisher).includes(nv)};
  if(k==='location'||k==='shelf')return {k:'Location',v,t:b=>nrm(b.location).includes(nv)};
  if(k==='isbn')return {k:'ISBN',v,t:b=>String(b.isbn).includes(v.replace(/\D/g,''))};
  if(k==='lent')return {k:'Lent to',v,t:b=>b.status==='lent'&&nrm(b.lentTo).includes(nv)};
  if(k==='format')return {k:'Format',v,t:b=>nrm(b.format).replace('-','').includes(nv.replace('-',''))};
  if(k==='status'){const st=Object.keys(STATUS).find(x=>x===nv||nrm(STATUS[x]).includes(nv));return st?stat([st],STATUS[st]):null}
  if(k==='year'||k==='published'){const r=v.match(/^(<|>)?(\d{4})(?:-(\d{4}))?$/);if(!r)return null;const a=+r[2],z=r[3]?+r[3]:null;
   return r[1]==='<'?{k:'Published',v:'before '+a,t:b=>b.year&&b.year<a}:r[1]==='>'?{k:'Published',v:'after '+a,t:b=>b.year>a}:z?{k:'Published',v:a+'–'+z,t:b=>b.year>=a&&b.year<=z}:{k:'Published',v:String(a),t:b=>b.year===a}}
  if(k==='finished'||k==='read')return /^\d{4}(-\d\d)?$/.test(v)?{k:'Finished',v,t:b=>b.status==='read'&&String(b.finished||'').startsWith(v)}:null;
  if(k==='rating'||k==='stars'){const r=v.match(/^(>=|<=|>|<)?([0-5](?:\.\d+)?)(\+)?$/);return r?rateF(r[3]||/>/.test(r[1]||'')?'min':/</.test(r[1]||'')?'max':null,r[2]):null}
  if(k==='pages'){const r=v.match(/^(<|>)?(\d+)(?:-(\d+))?(\+)?$/);if(!r)return null;const a=+r[2],z=r[3]?+r[3]:null;
   return z?{k:'Length',v:`${a}–${z} pages`,t:b=>b.pages>=a&&b.pages<=z}:(r[1]==='<')?{k:'Length',v:`under ${a} pages`,t:b=>b.pages>0&&b.pages<a}:{k:'Length',v:`over ${a} pages`,t:b=>b.pages>a}}
  if(k==='has'){const h=nv;return /thought/.test(h)?{k:'Has',v:'thoughts',t:b=>(b.thoughts||[]).length>0}:/note/.test(h)?{k:'Has',v:'notes',t:b=>!!String(b.notes||'').trim()}:/cover/.test(h)?{k:'Has',v:'a cover',t:b=>!!b.cover}:null}
  return null});
 // finished / read in …
 take(/\b(?:read|finished|completed)\s+(this|last)\s+(year|month)\b/,m=>{const d=new Date();if(m[2]==='year'){const y=d.getFullYear()-(m[1]==='last'?1:0);return {k:'Finished',v:String(y),t:b=>b.status==='read'&&String(b.finished||'').startsWith(y)}}
  d.setDate(1);if(m[1]==='last')d.setMonth(d.getMonth()-1);const key=ymd(d).slice(0,7);return {k:'Finished',v:d.toLocaleDateString(I18N.locale,{month:'long',year:'numeric'}),t:b=>b.status==='read'&&String(b.finished||'').startsWith(key)}});
 take(/\b(?:i\s+)?(?:read|finished|completed)\s+(?:in|during)\s+(?:(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?\s*)?(\d{4})?\b/,m=>{
  if(!m[1]&&!m[2])return null;const y=m[2]||String(new Date().getFullYear()),mo=m[1]?String(MONTHS.indexOf(m[1].slice(0,3))+1).padStart(2,'0'):null,key=mo?`${y}-${mo}`:y;
  return {k:'Finished',v:mo?new Date(+y,+mo-1,1).toLocaleDateString(I18N.locale,{month:'long',year:'numeric'}):y,t:b=>b.status==='read'&&String(b.finished||'').startsWith(key)}});
 // by Author
 take(/\bby\s+([a-z\u00c0-\u024f][\w.'\u00c0-\u024f -]*?)(?=\s+(?:rated|from|in|published|written|with|without|under|over|between|that|which|i|and|or|before|after|on|about|read|finished|not|unread|tbr|having)\b|\s*,|\s*$)/i,(m,src)=>{
  const v=src.replace(/^by\s+/i,'').trim(),nv=nrm(v);if(nv.length<2)return null;
  if(![...books.values()].some(b=>nrm(b.author).includes(nv)))return null; // "recommended by mom" stays text
  return {k:'Author',v,t:b=>nrm(b.author).includes(nv)}});
 // lent to X
 take(/\blent(?:\s+out)?\s+to\s+([a-z][\w'-]*)/,(m,src)=>{const v=src.split(/\s+/).pop(),nv=nrm(v);return {k:'Lent to',v,t:b=>b.status==='lent'&&nrm(b.lentTo).includes(nv)}});
 // ratings
 take(/\b(?:rated\s+)?(?:(at least|above|over|more than|greater than|>=|>|≥|below|under|less than|lower than|<=|<)\s*)?([0-5](?:\.\d{1,2})?)\s*(\+)?\s*(?:stars?|★)(?:\s+(and up|or more|or higher|plus|or better|or less|or lower|and under))?/,m=>rateF(opOf(m[1]||m[3]||m[4]),m[2]));
 take(/\brated\s+(?:(at least|above|over|below|under)\s+)?([0-5](?:\.\d{1,2})?)(\+)?(?!\s*\d)/,m=>rateF(opOf(m[1]||m[3]),m[2]));
 take(/\b(highly rated|top rated|favou?rites?|loved)\b/,()=>({k:'Rating',v:'4½★ or more',t:b=>b.rating>=4.5}));
 take(/\b(unrated|not rated|no rating|without (?:a )?rating)\b/,()=>({k:'Rating',v:'not rated',t:b=>!b.rating}));
 // length
 take(/\bbetween\s+(\d{2,5})\s*(?:and|-|to)\s*(\d{2,5})\s*(?:pages?|pp)\b/,m=>({k:'Length',v:`${m[1]}–${m[2]} pages`,t:b=>b.pages>=+m[1]&&b.pages<=+m[2]}));
 take(/\b(under|less than|fewer than|below|shorter than|over|more than|above|longer than|at least)\s*(\d{2,5})\s*(?:pages?|pp)\b/,m=>{const n=+m[2];return opOf(m[1])==='max'||/fewer|shorter/.test(m[1])?{k:'Length',v:`under ${n} pages`,t:b=>b.pages>0&&b.pages<n}:{k:'Length',v:`over ${n} pages`,t:b=>b.pages>=n}});
 take(/\b(\d{2,5})\s*\+\s*(?:pages?|pp)\b/,m=>({k:'Length',v:`${m[1]}+ pages`,t:b=>b.pages>=+m[1]}));
 take(/\b(short|quick)(?:\s+(?:reads?|ones|books?))?\b/,()=>({k:'Length',v:'short (under 250 pages)',t:b=>b.pages>0&&b.pages<250}));
 take(/\b(long|big|chunky|doorstops?|doorstoppers?)\s+(?:reads?|ones|books?)\b/,()=>({k:'Length',v:'long (500+ pages)',t:b=>b.pages>=500}));
 // published
 take(/\b(?:published|written|released|came out|from)?\s*(before|after|since|prior to|pre|post)\s+(\d{4})\b/,m=>{const y=+m[2];return /before|prior|pre/.test(m[1])?{k:'Published',v:'before '+y,t:b=>b.year&&b.year<y}:{k:'Published',v:'after '+y,t:b=>b.year>=y}});
 take(/\b(?:published|written|released|came out|from)\s+(?:in\s+)?(?:the\s+)?(\d{3})0s\b/,m=>{const a=+(m[1]+'0');return {k:'Published',v:`the ${a}s`,t:b=>b.year>=a&&b.year<a+10}});
 take(/\b(?:the\s+)?(\d{3})0s\b/,m=>{const a=+(m[1]+'0');return {k:'Published',v:`the ${a}s`,t:b=>b.year>=a&&b.year<a+10}});
 take(/\b(?:published|written|released|came out)\s+(?:in\s+)?(\d{4})\b/,m=>({k:'Published',v:m[1],t:b=>b.year===+m[1]}));
 take(/\b(\d{1,2})(?:st|nd|rd|th)[-\s]century\b/,m=>{const c=+m[1],a=(c-1)*100;return {k:'Published',v:`${m[1]}th century`,t:b=>b.year>a&&b.year<=a+100}});
 // status words
 take(/\b(currently reading|reading now|in progress|i'?m reading|am reading|on the go)\b/,()=>stat(['reading'],'Reading now'));
 take(/\b(tbr|to be read|to-read|up next|queued)\b/,()=>stat(['tbr'],'To be read'));
 take(/\b(unread|not (?:yet )?read|haven'?t read|have not read|on (?:the|my) shelf)\b/,()=>stat(['unread','tbr'],'Not read yet'));
 take(/\b(dnf|did not finish|didn'?t finish|abandoned|gave up on)\b/,()=>stat(['dnf'],'Did not finish'));
 take(/\b(wish ?list|want to buy)\b/,()=>stat(['wishlist'],'Wishlist'));
 take(/\b(interested|curious about)\b/,()=>stat(['interested'],'Interested'));
 take(/\b(lent out|lent|borrowed|on loan)\b/,()=>stat(['lent'],'Lent out'));
 take(/\b(i'?ve read|have read|already read|finished|completed|books i read|i read|read)\b/,()=>stat(['read'],'Read'));
 // formats
 take(/\b(e-?books?|kindle|digital)\b/,()=>({k:'Format',v:'E-book',t:b=>b.format==='E-book'}));
 take(/\b(audio-?books?|audio)\b/,()=>({k:'Kind',v:'Audiobooks',t:b=>bookKind(b)==='audio'}));
 take(/\b(comics?|graphic novels?|manga)\b/,()=>({k:'Kind',v:'Comics',t:b=>bookKind(b)==='comic'}));
 take(/\b(audio ?books?|audible|audio)\b/,()=>({k:'Format',v:'Audiobook',t:b=>b.format==='Audiobook'}));
 take(/\b(paperbacks?)\b/,()=>({k:'Format',v:'Paperback',t:b=>b.format==='Paperback'}));
 take(/\b(hardcovers?|hardbacks?)\b/,()=>({k:'Format',v:'Hardcover',t:b=>b.format==='Hardcover'}));
 // has / missing
 take(/\b(?:with|has|have|having)\s+(?:my\s+)?(thoughts?|notes|covers?|a cover)\b/,m=>/thought/.test(m[1])?{k:'Has',v:'thoughts',t:b=>(b.thoughts||[]).length>0}:/note/.test(m[1])?{k:'Has',v:'notes',t:b=>!!String(b.notes||'').trim()}:{k:'Has',v:'a cover',t:b=>!!b.cover});
 take(/\b(?:without|no|missing)\s+(?:a\s+)?(covers?|page counts?|pages|genres?|isbns?)\b/,m=>{const w=m[1];
  return /cover/.test(w)?{k:'Missing',v:'cover',t:b=>!b.cover}:/page/.test(w)?{k:'Missing',v:'page count',t:b=>!b.pages}:/genre/.test(w)?{k:'Missing',v:'genre',t:b=>!b.genre}:{k:'Missing',v:'ISBN',t:b=>!b.isbn}});
 // genres in your library, then common synonyms
 const genres=[...new Set([...books.values()].map(b=>b.genre).filter(Boolean))].sort((a,b)=>b.length-a.length);
 for(const g of genres){const re=new RegExp('\\b'+g.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b');const gl=nrm(g);take(re,()=>({k:'Genre',v:g,t:b=>nrm(b.genre)===gl}))}
 for(const [re,frag] of GENRE_SYN)take(re,(m,src)=>({k:'Genre',v:src,t:b=>nrm(b.genre).includes(frag)}));
 // authors and publishers you have, by full name (or a distinctive surname)
 const auth=[...entIndex('authors').values()].sort((a,b)=>b.name.length-a.name.length);
 for(const a of auth){const re=new RegExp('\\b'+a.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b');const k=a.key;take(re,()=>({k:'Author',v:a.name,t:b=>splitAuthors(b.author).some(x=>entKey(x)===k)}))}
 const sn={};for(const a of auth){const w=nrm(a.name).split(/\s+/);for(const l of [w.slice(-2).join(' '),w[w.length-1]])if(w.length>2||l===w[w.length-1])if(l.length>=4)(sn[l]=sn[l]||[]).push(a)}
 for(const [l,arr] of Object.entries(sn).sort((x,y)=>y[0].length-x[0].length))if(new Set(arr).size===1){const a=arr[0],k=a.key;take(new RegExp('\\b'+l.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+"(?:'s)?\\b"),()=>({k:'Author',v:a.name,t:b=>splitAuthors(b.author).some(x=>entKey(x)===k)}))}
 for(const p of [...entIndex('publishers').values()].filter(p=>p.name.length>=4).sort((a,b)=>b.name.length-a.name.length)){const pk=p.key;take(new RegExp('\\b'+p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b'),()=>({k:'Publisher',v:p.name,t:b=>entKey(b.publisher)===pk}))}
 // a bare year: published or finished that year
 take(/\b(1[5-9]\d\d|20\d\d)\b/,m=>({k:'Year',v:m[1]+' (published or read)',t:b=>b.year===+m[1]||String(b.finished||'').startsWith(m[1])}));
 // what's left is text to look for
 W.split(/[^\p{L}\p{N}'-]+/u).map(w=>w.replace(/^['-]+|['-]+$/g,'')).filter(w=>w.length>1&&!STOP.has(w)).forEach(w=>terms.push(nrm(w)));
 // same kind of filter twice (e.g. two statuses) means either
 const merged=[];for(const f of F){const same=merged.find(x=>x.k===f.k&&x.k==='Status');if(same){const t1=same.t,t2=f.t;same.t=b=>t1(b)||t2(b);same.v+=' or '+f.v;same.src+='\u0000'+f.src}else merged.push({...f})}
 return {filters:merged,terms};
}
const fields=[['title','Title',10],['author','Author',6],['genre','Genre',4],['publisher','Publisher',3],['series','Series',3],['notes','Notes',2],['desc','Description',1],['location','Location',2],['lentTo','Lent to',2],['isbn','ISBN',5]];
function snippet(text,terms){const n=nrm(text);let i=Math.min(...terms.map(t=>{const k=n.indexOf(t);return k<0?1e9:k}));if(i>=1e9)i=0;
 const a=Math.max(0,i-50),z=Math.min(text.length,i+110);let out=esc((a?'…':'')+text.slice(a,z)+(z<text.length?'…':''));
 for(const t of terms){if(t.length<2)continue;const re=new RegExp('('+t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','gi');out=out.replace(re,'<mark>$1</mark>')}return out}
function runSearch(){
 const q=$('sIn').value.trim(),res=$('sRes'),chips=$('sChips');
 if(!q){chips.innerHTML='';res.innerHTML=searchExamples();return}
 const {filters,terms}=parseQuery(q);
 chips.innerHTML=(filters.length?'<span>Understood:</span>':'')+filters.map((f,i)=>`<span class="chip">${esc(f.k)} <i>${esc(f.v)}</i><button type="button" data-unchip="${i}" aria-label="Remove ${esc(f.k)} ${esc(f.v)}">×</button></span>`).join('')
  +(terms.length?`<span class="chip t">Text <i>${esc(terms.join(' '))}</i></span>`:'');
 chips.dataset.srcs=JSON.stringify(filters.map(f=>f.src));
 const all=[...books.entries()].map(([id,b])=>({id,...b}));
 const hits=[];
 for(const b of all){if(!filters.every(f=>f.t(b)))continue;let score=0,where=null;
  if(terms.length){const thoughts=(b.thoughts||[]).map(t=>t.text).join('\n');let ok=true;
   for(const t of terms){let hit=false;for(const [k,,w] of fields){if(nrm(b[k]).includes(t)){score+=w;hit=true;if(!where&&w<6)where=[k,b[k]]}}
    if(nrm(thoughts).includes(t)){score+=2;hit=true;if(!where)where=['thoughts',thoughts]}if(!hit){ok=false;break}}
   if(!ok)continue}
  hits.push({b,score,where})}
 hits.sort((x,y)=>y.score-x.score||(y.b.rating||0)-(x.b.rating||0)||x.b.title.localeCompare(y.b.title));
 // thoughts that match the text
 const th=[];if(terms.length){for(const b of all){if(filters.length&&!filters.every(f=>f.t(b)))continue;for(const t of b.thoughts||[]){if(terms.every(x=>nrm(t.text).includes(x)))th.push({b,t})}}}
 // authors / publishers whose record matches
 const ents=[];
 for(const f of filters)if(f.k==='Author'){const k=entKey(f.v),e=entIndex('authors').get(k)||[...entIndex('authors').values()].find(x=>nrm(x.name).includes(nrm(f.v)));if(e&&!ents.some(x=>x.e.key===e.key))ents.push({kind:'authors',e})}
 if(terms.length&&!filters.length){for(const kind of ['authors','publishers'])for(const e of entIndex(kind).values()){const hay=nrm([e.name,...Object.values(e.rec||{}).filter(v=>typeof v==='string')].join(' '));if(terms.every(t=>hay.includes(t)))ents.push({kind,e})}}
 const LBL=Object.fromEntries(fields.map(([k,l])=>[k,l]));LBL.thoughts='Thought';
 const bookRow=({b,where})=>`<button type="button" class="sr" data-book="${esc(b.id)}">${coverHTML(b)}<div><div class="t">${terms.length?snippet(b.title,terms):esc(b.title)}</div><div class="a">${terms.length?snippet(b.author||'',terms):esc(b.author)}${b.year?' · '+b.year:''}</div>
   ${where?`<div class="snip"><b>${LBL[where[0]]}:</b> ${snippet(String(where[1]),terms)}</div>`:''}</div>
   <div class="side"><span class="pill ${esc(b.status)}">${esc(STATUS[b.status])}${b.status==='reading'?' · '+pctTxt(b):''}</span>${b.rating?`<span class="stars"><span class="srow" style="--s:12px">${starRow(b.rating)}</span>${fmtR(b.rating)}</span>`:''}${b.status==='read'&&b.finished?`<span>${esc(fmtD(b.finished))}</span>`:''}</div></button>`;
 let html='';
 html+=`<h4><span>Books · ${hits.length}</span>${hits.length>1?`<span>${hits.reduce((s,h)=>s+(h.b.pages||0),0).toLocaleString()} pages</span>`:''}</h4>`;
 html+=hits.length?hits.slice(0,60).map(bookRow).join('')+(hits.length>60?`<p class="shint">Showing the first 60 — add more words to narrow it down.</p>`:''):`<div class="sempty">No books match${filters.length?' all of that':''}. ${filters.length?'Remove a chip above to widen the search.':''}</div>`;
 if(th.length)html+=`<h4><span>Thoughts · ${th.length}</span></h4>`+th.slice(0,30).map(({b,t})=>`<button type="button" class="sr th" data-book="${esc(b.id)}" data-th="${esc(t.id)}"><span class="pos">${esc(placeLbl(t).big)}</span><div><div class="snip" style="-webkit-line-clamp:3;color:var(--ink)">${snippet(t.text,terms)}</div><div class="a">${esc(b.title)} · ${esc(when(t.at))}</div></div></button>`).join('');
 if(ents.length)html+=`<h4><span>Authors & publishers · ${ents.length}</span></h4>`+ents.slice(0,20).map(({kind,e})=>`<button type="button" class="sr" data-ent="${kind}" data-key="${esc(e.key)}">${avHTML(kind,e).replace('class="av','style="width:40px;height:40px;font-size:15px" class="av')}<div><div class="t">${snippet(e.name,terms)}</div><div class="a">${kind==='authors'?'Author':'Publisher'} · ${e.books.length} book${e.books.length===1?'':'s'}</div></div></button>`).join('');
 html+=findSection(q);
 if(sampleOK)html+=`<div class="sask"><p class="hint">Want an answer rather than a list? Claude can read your catalog and reply.</p><div><button type="button" class="pri" id="sAsk">Ask Claude: “${esc(q.length>70?q.slice(0,70)+'…':q)}”</button></div><div id="sAns"></div></div>`;
 res.innerHTML=html;
}
function searchExamples(){
 const all=[...books.values()],g=Object.entries(all.reduce((o,b)=>{if(b.genre)o[b.genre]=(o[b.genre]||0)+1;return o},{})).sort((a,b)=>b[1]-a[1])[0]?.[0];
 const a=[...entIndex('authors').values()].sort((x,y)=>y.books.length-x.books.length)[0];
 const y=all.some(b=>String(b.finished||'').startsWith(String(new Date().getFullYear())))?new Date().getFullYear():new Date().getFullYear()-1;
 const ex=[g&&`${g.toLowerCase()} rated 4+ stars`,a&&`by ${a.name.split(' ').pop()}`,`read in ${y} under 300 pages`,'tbr short books','published before 1950',all.some(b=>(b.thoughts||[]).length)&&'with thoughts','not rated',all.some(b=>b.format==='E-book')&&'ebooks I haven’t read','missing cover'].filter(Boolean);
 return `<p class="shint">Type anything — titles, words from your notes or thoughts — and mix in filters in plain English: authors, genres, ratings (“4.5+ stars”), length (“under 300 pages”), when you read it (“read in March 2026”), when it was published (“the 1970s”), status (“tbr”, “dnf”, “lent to Sam”), format (“audiobooks”).</p>
  <div class="sex">${ex.map(x=>`<button type="button" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
}
function openSearch(prefill){$('srch').classList.add('on');if(prefill!=null)$('sIn').value=prefill;runSearch();setTimeout(()=>{$('sIn').focus();$('sIn').select()},20)}
function closeSearch(){$('srch').classList.remove('on')}
let sT;$('sIn').addEventListener('input',()=>{clearTimeout(sT);sT=setTimeout(runSearch,120)});
$('sIn').addEventListener('keydown',e=>{
 const items=[...$('sRes').querySelectorAll('.sr')];if(!items.length)return;let i=items.findIndex(x=>x.classList.contains('sel'));
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();items.forEach(x=>x.classList.remove('sel'));i=e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i-1);items[i].classList.add('sel');items[i].scrollIntoView({block:'nearest'})}
 if(e.key==='Enter'){e.preventDefault();(items[i]||items[0]).click()}});
$('srchBtn').onclick=()=>openSearch();
$('sClose').onclick=closeSearch;
$('srch').addEventListener('click',e=>{if(e.target===$('srch'))closeSearch()});
document.addEventListener('keydown',e=>{
 const typing=/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')||document.activeElement?.isContentEditable;
 if(((e.key==='k'||e.key==='K')&&(e.metaKey||e.ctrlKey))||(e.key==='/'&&!typing&&!document.querySelector('.modal.on'))){e.preventDefault();openSearch()}});
$('sChips').addEventListener('click',e=>{const b=e.target.closest('[data-unchip]');if(!b)return;const srcs=JSON.parse($('sChips').dataset.srcs||'[]');
 let q=$('sIn').value;for(const s0 of String(srcs[+b.dataset.unchip]||'').split('\u0000')){if(!s0)continue;const i=q.toLowerCase().indexOf(s0.toLowerCase());if(i>=0)q=q.slice(0,i)+q.slice(i+s0.length)}
 $('sIn').value=q.replace(/\s{2,}/g,' ').trim();runSearch();$('sIn').focus()});
$('sRes').addEventListener('click',async e=>{
 const ex=e.target.closest('[data-ex]');if(ex){$('sIn').value=ex.dataset.ex;runSearch();$('sIn').focus();return}
 const na=e.target.closest('[data-nauth]');if(na){if(na.dataset.nauth==='-1'){openAuthorFromSearch(titleCase($('sIn').value.trim()));return}const a=anet.list&&anet.list[+na.dataset.nauth];if(a)openAuthorFromSearch(a.name,a);return}
 const en=e.target.closest('[data-ent]');if(en){closeSearch();location.hash='#'+en.dataset.ent;setTimeout(()=>openEnt(en.dataset.ent,en.dataset.key),30);return}
 const bk=e.target.closest('[data-book]');if(bk){const id=bk.dataset.book,tid=bk.dataset.th;closeSearch();if(tid)editBook(id);else openBook(id);
  if(tid)setTimeout(()=>{const el=$('th-'+tid);if(el){el.scrollIntoView({block:'center'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1600)}},80);return}
 if(e.target.id==='sAsk')askClaude();
 if(e.target.id==='sFind')findBooks();
 if(e.target.id==='sNet')netFindUI();
 if(e.target.id==='sFromWeb'){closeSearch();openBook();$('webBtn').click();return}
 const fo=e.target.closest('[data-fopen]');if(fo){closeSearch();openBook(fo.dataset.fopen);return}
 const fa=e.target.closest('[data-fadd]');if(fa&&canEdit){const fr=fa.closest('.fr'),src=fr.dataset.set==='net'?net.list:found2.list;const f=src&&src[+fr.dataset.f];if(!f)return;const status=fa.dataset.fadd;
  const b=clean({title:f.title,author:f.author,year:f.year,pages:f.pages,publisher:f.publisher,isbn:f.isbn,genre:f.genre,status,notes:f.series?`Series: ${f.series}${f.seriesNumber?' #'+f.seriesNumber:''}`:'',desc:f.description});
  if(status==='tbr')b.queue=endOfQueue();
  fa.disabled=true;try{await put(newId(),b);toast(`Added “${b.title}” — ${STATUS[status]}.`);runSearch()}catch(err){fa.disabled=false;toast('Could not add it.')}}
});
