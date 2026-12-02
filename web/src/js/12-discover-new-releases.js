/* ---------- Discover: a shared database of popular books ----------
   One document per list in the "popular" collection: {name, group:"live"|"curated", src, updated, order, books:[{t,a,y,g,p,d,i}]}.
   Curated lists are written once (by Claude); live lists come from Open Library through Parallel. */
let dPage=0;const D_PER=25; // Discover shows 25 books a page
const POP=new Map();let popList='all';
try{for(const [k,v] of Object.entries(JSON.parse(localStorage.getItem(LS+'-popular')||'{}')))POP.set(k,v)}catch(e){}
async function popPut(id,doc){if(db)await db.collection('popular').doc(id).set(doc);else{POP.set(id,doc);try{localStorage.setItem(LS+'-popular',JSON.stringify(Object.fromEntries(POP)))}catch(e){}renderDiscover()}}
const cleanPop=(b,i)=>({t:strip(b.t||b.title).slice(0,300),a:strip(b.a||b.author).slice(0,200),y:yr(b.y??b.year),g:canonGenre(strip(b.g||b.genre||'').slice(0,60),b.d||b.description||''),p:num(b.p??b.pages)||null,d:strip(b.d||b.description||'').slice(0,300),i:isbnOK(b.i||b.isbn||'')||'',r:i+1});
const LIVE=[
 ['live-week','Trending this week','https://openlibrary.org/trending/weekly.json?limit=40','works',1],
 ['live-year','Trending this year','https://openlibrary.org/trending/yearly.json?limit=50','works',2],
 ['live-alltime','Most read of all time','https://openlibrary.org/trending/forever.json?limit=50','works',3],
 ...[['fantasy','Fantasy'],['science_fiction','Science fiction'],['mystery','Mystery'],['romance','Romance'],['horror','Horror'],['history','History']].map(([sub,nm],i)=>
  ['live-'+sub.replace('_','-'),'Most read: '+nm,`https://openlibrary.org/search.json?q=subject:%22${sub}%22&sort=readinglog&limit=30&fields=key,title,author_name,first_publish_year,number_of_pages_median`,'docs',4+i])];
async function refreshLive(){
 if(!mcpNS||!canEdit)return;const btn=$('discRefresh');btn.disabled=true;let ok=0,fail=0,lastErr=null;
 const s=sampleOK?await claude.use('sample'):null;
 for(const [id,name,url,key,order] of LIVE){
  $('discMsg').textContent=`Fetching “${name}” from Open Library… (${ok+fail+1} of ${LIVE.length})`;
  try{const r=await netCall('web_fetch',{url,objective:`Return the raw JSON list of books for: ${name}`});const text=textOf(r),j=jsonIn(text,key);
   let rows=((j&&j[key])||[]).map(w=>({t:w.title,a:(w.author_name||[]).slice(0,2).join(', '),y:w.first_publish_year,p:w.number_of_pages_median}));
   if(!rows.length&&s&&text.trim()){const p=`This text is Open Library's list "${name}". Extract the books in order. Answer with JSON only: {"books":[{"title":string,"author":string,"year":number}]}\n\n${text.slice(0,14000)}`;
    try{const rr=typeof s.json==='function'?await s.json(p,{modelTier:'quick'}):JSON.parse((t=>t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))((await s(p,{modelTier:'quick'})).text));rows=((rr&&rr.books)||[]).map(b=>({t:b.title,a:b.author,y:b.year}))}catch(e){}}
   const seen=new Set(),list=[];for(const b of rows){const c=cleanPop(b,list.length);const k2=normT(c.t)+'|'+entKey(splitAuthors(c.a)[0]||'');if(!c.t||seen.has(k2)||JUNK.test(c.t))continue;seen.add(k2);list.push({...c,r:list.length+1})}
   if(!list.length)throw {code:'empty'};
   await popPut(id,{name,group:'live',src:'Open Library',updated:new Date().toISOString(),order,books:list});ok++;
   if(db)await new Promise(r=>setTimeout(r,250));
  }catch(e){fail++;lastErr=e}
 }
 btn.disabled=false;
 $('discMsg').textContent=ok?`Updated ${ok} live list${ok>1?'s':''} from Open Library${fail?` · ${fail} couldn’t be fetched`:''}.`:(lastErr&&lastErr.code!=='empty'?netErr(lastErr):'Open Library didn’t return any lists just now.');
}
$('discRefresh').onclick=refreshLive;
function popLists(){return [...POP.entries()].map(([id,v])=>({id,...v})).filter(l=>Array.isArray(l.books)&&l.books.length)
 .sort((a,b)=>(a.group==='live'?0:1)-(b.group==='live'?0:1)||(a.order||99)-(b.order||99)||String(a.name).localeCompare(String(b.name)))}
function renderDiscover(){
 if($('discPage').hidden)return;
 const lists=popLists();
 const all=[];const seen=new Map();
 for(const l of lists)for(const b of l.books){const k=normT(b.t)+'|'+entKey(splitAuthors(b.a)[0]||'');if(!seen.has(k)){const x={...b,lists:[l.name],live:l.group==='live',rank:b.r+(l.group==='live'?0:1000)};seen.set(k,x);all.push(x)}else{const x=seen.get(k);x.lists.push(l.name);x.rank=Math.min(x.rank,b.r+(l.group==='live'?0:1000));if(!x.d&&b.d)x.d=b.d;if(!x.p&&b.p)x.p=b.p;if(!x.g&&b.g)x.g=b.g}}
 $('discSub').textContent=lists.length?`${all.length} popular books in ${lists.length} lists`:'';
 $('discRefresh').hidden=!(mcpNS&&canEdit);
 if(popList!=='all'&&!POP.has(popList))popList='all';
 $('dLists').innerHTML=lists.length?`<button type="button" role="tab" data-l="all" aria-selected="${popList==='all'}">All<span>${all.length}</span></button>`+lists.map(l=>`<button type="button" role="tab" data-l="${esc(l.id)}" aria-selected="${popList===l.id}">${l.group==='live'?'<span class="live">Live</span>':''}${esc(l.name)}<span>${l.books.length}</span></button>`).join(''):'';
 const cur=popList==='all'?null:POP.get(popList);
 let items=popList==='all'?all:cur.books.map(b=>{const k=normT(b.t)+'|'+entKey(splitAuthors(b.a)[0]||'');return {...(seen.get(k)||b),...b,rank:b.r}});
 $('dSrc').innerHTML=cur?(cur.group==='live'?`<span class="live">Live</span>From Open Library via Parallel${cur.updated?' · updated '+esc(fmtD(cur.updated.slice(0,10))):''} · ranked by readers’ activity.`:`Compiled by Claude from widely read and recommended books (as of ${esc(String(cur.updated||'').slice(0,4)||'2026')}). Refresh the live lists for what’s popular right now.`)
  :lists.length?'Every list together. Live lists come from Open Library; the rest were compiled by Claude.':'';
 const q=nrm($('dQ').value.trim()),show=$('dShow').value,sort=$('dSort').value;
 items=items.map(b=>({...b,have:inLibrary({title:b.t,author:b.a})}));
 if(q)items=items.filter(b=>nrm(b.t+' '+b.a+' '+(b.g||'')).includes(q));
 if(show==='new')items=items.filter(b=>!b.have);else if(show==='have')items=items.filter(b=>b.have);
 const by={rank:(a,b)=>a.rank-b.rank,title:(a,b)=>a.t.localeCompare(b.t),new:(a,b)=>(b.y||0)-(a.y||0),old:(a,b)=>(a.y||9999)-(b.y||9999)};
 items.sort(by[sort]||by.rank);
 if(!lists.length){$('dGrid').innerHTML=`<div class="dempty">${mcpNS&&canEdit?'No lists yet. Press <b>Refresh live lists</b> to pull what’s popular from Open Library.':'No popular-book lists yet.'+(canEdit&&!mcpNS?' Connect the free Parallel Search connector to pull live lists from Open Library.':'')}</div>`;return}
 // 25 books a page
 const pages=Math.max(1,Math.ceil(items.length/D_PER));dPage=Math.min(Math.max(0,dPage),pages-1);
 const pageItems=items.slice(dPage*D_PER,(dPage+1)*D_PER);
 $('dGrid').innerHTML=items.length?pageItems.map((b,i)=>{const own=b.have&&books.get(b.have);
  return `<div class="dc${own?' have':''}" data-t="${esc(b.t)}" data-a="${esc(b.a)}" data-y="${b.y||''}" data-p="${b.p||''}" data-g="${esc(b.g||'')}" data-i="${esc(b.i||'')}" data-d="${esc(b.d||'')}"${own?` data-id="${esc(b.have)}"`:''}>
   ${sort==='rank'&&popList!=='all'?`<span class="rk">${b.rank}</span>`:''}
   <button type="button" class="dcv"${own?' data-open':' tabindex="-1"'} aria-label="${esc(b.t+' by '+b.a)}">${coverHTML(own?{...own}:{title:b.t,author:b.a})}</button>
   <div class="t">${esc(b.t)}</div><div class="a">${esc(b.a)}</div>
   <div class="meta">${[b.y,canonGenre(b.g,b.d),b.p?b.p+' pages':''].filter(Boolean).map(esc).join(' · ')}</div>
   ${b.d?`<div class="blurb">${esc(b.d)}</div>`:''}
   ${own?`<div class="own"><span class="pill ${esc(own.status)}">${esc(STATUS[own.status])}${own.status==='reading'?' · '+pctTxt(own):''}</span>${own.rating?`<span class="stars"><span class="srow" style="--s:11px">${starRow(own.rating)}</span></span>`:''}</div>`
    :canEdit?`<select data-dadd aria-label="Add ${esc(b.t)} to your library"><option value="">+ Add…</option><option value="tbr">To be read</option><option value="interested">Interested</option><option value="wishlist">Wishlist</option><option value="unread">On my shelf</option><option value="read">I’ve read it</option></select>`:''}
  </div>`}).join('')
  :'<div class="dempty">No books match.</div>';
 $('dPager').innerHTML=pages>1?pagerHTML(dPage,pages,items.length):'';
 {const shown=pageItems.filter(b=>!b.have).map(b=>({t:b.t,a:b.a,i:b.i||''})),lack=shown.filter(r=>!COVERS.has(coverKey(r.t,r.a))).length;
  $('dCv').textContent=pc.run&&pc.page==='discPage'?`Downloading covers… ${pc.left} to go`:lack&&!canDownload()?`${lack} book${lack>1?'s':''} show a drawn cover. Real covers download automatically in the desktop apps.`:'';
  pickCovers(shown,'discPage','dCv','#dGrid .dc')}
}
// page buttons: first, last, and the pages around the current one
function pagerHTML(cur,pages,total){
 const nums=[...new Set([0,pages-1,cur-1,cur,cur+1].filter(n=>n>=0&&n<pages))].sort((a,b)=>a-b);
 let h=`<button type="button" data-dp="${cur-1}"${cur===0?' disabled':''} aria-label="Previous page">‹ Prev</button>`,last=-1;
 for(const n of nums){if(n>last+1)h+='<span class="gap">…</span>';h+=`<button type="button" data-dp="${n}"${n===cur?' aria-current="page"':''}>${n+1}</button>`;last=n}
 h+=`<button type="button" data-dp="${cur+1}"${cur>=pages-1?' disabled':''} aria-label="Next page">Next ›</button>`;
 return h+`<span class="hint">${cur*D_PER+1}–${Math.min(total,(cur+1)*D_PER)} of ${total}</span>`;
}
$('dLists').addEventListener('click',e=>{const b=e.target.closest('[data-l]');if(b){popList=b.dataset.l;dPage=0;renderDiscover()}});
['dQ','dSort','dShow'].forEach(k=>$(k).addEventListener('input',()=>{dPage=0;renderDiscover()}));
$('dPager').addEventListener('click',e=>{const b=e.target.closest('[data-dp]');if(!b||b.disabled)return;dPage=+b.dataset.dp;renderDiscover();$('dLists').scrollIntoView({block:'start',behavior:'smooth'})});
$('dGrid').addEventListener('click',e=>{const c=e.target.closest('.dc');if(c&&e.target.closest('[data-open]')&&c.dataset.id)openBook(c.dataset.id)});
$('dGrid').addEventListener('change',async e=>{const sel=e.target.closest('[data-dadd]');if(!sel||!sel.value||!canEdit)return;const c=sel.closest('.dc'),status=sel.value;
 const b=clean({title:c.dataset.t,author:c.dataset.a,year:c.dataset.y,pages:c.dataset.p,genre:c.dataset.g,isbn:c.dataset.i,notes:c.dataset.d,status});if(status==='tbr')b.queue=endOfQueue();
 sel.disabled=true;try{await put(newId(),b);toast(`Added “${b.title}” — ${STATUS[status]}.`)}catch(err){sel.disabled=false;toast('Could not add it.')}});

/* ---------- New releases: the newest books in each genre, live from Google Books ----------
   Books out in the last four months and those coming in the next four. Kept for 12 hours, then checked again. */
const NEW_Q=[['Fantasy','fantasy'],['Fantasy','fantasy epic'],['Science fiction','science fiction'],['Science fiction','space opera'],['Horror','horror'],['Mystery & thriller','thrillers'],['Mystery & thriller','mystery'],['Mystery & thriller','crime'],['Mystery & thriller','suspense'],
 ['Romance','romance'],['Romance','romance contemporary'],['Romantasy','romantasy'],['Romantasy','fantasy romance'],['Historical fiction','historical fiction'],['Literary fiction','literary fiction'],['Literary fiction','fiction literary'],['Young adult','young adult fiction'],["Children's",'juvenile fiction'],
 ['Comics & graphic novels','comics & graphic novels'],['Poetry & drama','poetry'],['Biography & memoir','biography & autobiography'],['History','history'],
 ['Science & nature','science'],['Self-help & psychology','self-help'],['Other nonfiction','true crime'],['Other fiction','fiction']];
let NEWREL={at:'',items:[]},nGenre='all',nPage=0,nBusy=false,nErr='';
// the newest books by authors you follow, looked up one author at a time
let FOL={};try{FOL=JSON.parse(localStorage.getItem(LS+'-newfol1')||'{}')||{}}catch(e){}
const folBusy=new Set();
const followed=()=>[...ENT.authors.map].filter(([,r])=>r&&r.follow).map(([k,r])=>({key:k,name:r.name}));
function olDay(x){const m=String(x).match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2},\s+)?(\d{4})$/)||String(x).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/)||String(x).match(/^(\d{4})$/);
 if(!m)return '';if(m.length===2)return m[1]+'-01-01';const dt=/^\d/.test(m[1])?new Date(`${m[1]}-${m[2]}-${m[3]||'01'}T12:00`):new Date(`${m[1]} ${m[2]?parseInt(m[2]):1} ${m[3]} 12:00`);return isNaN(dt)?'':ymd(dt)}
async function fetchFollowed(keys){
 if(!desk&&!mcpNS)return;
 const list=followed().filter(a=>(!keys||keys.includes(a.key))&&!folBusy.has(a.key));if(!list.length)return;
 list.forEach(a=>folBusy.add(a.key));if(!$('newPage').hidden)renderNew();
 const now=new Date(),from=ymd(new Date(now-365*864e5)),to=ymd(new Date(+now+540*864e5));
 const one=async a=>{const found=new Map(),me=entKey(a.name);let ok=0;
  const keep=(k,x)=>{const cur=found.get(k);if(!cur){found.set(k,x);return}for(const f of ['p','i','pub','desc','img','g'])if(!cur[f]&&x[f])cur[f]=x[f];if(x.d>cur.d)cur.d=x.d};
  try{const j=jsonIn(textOf(await patientGet(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent('inauthor:"'+a.name+'"')}&orderBy=newest&maxResults=40&printType=books&langRestrict=en&fields=items(volumeInfo(title,subtitle,authors,publishedDate,categories,pageCount,description,industryIdentifiers,language,publisher,imageLinks))`,`Return the raw JSON list of the newest books by ${a.name}`)),'items');ok++;
   for(const it of (j&&j.items)||[]){const v=it.volumeInfo||{};if(!(v.authors||[]).some(x=>entKey(x)===me))continue;if(v.language&&v.language!=='en')continue;
    const d=olDay(v.publishedDate||'');if(!d||d<from||d>to)continue;const t=strip(v.title);if(!t||JUNK.test(t)||/\b(box ?set|bundle|omnibus|books? \d+-\d+)\b/i.test(t+' '+(v.subtitle||'')))continue;
    const ids=(v.industryIdentifiers||[]).map(x=>isbnOK(x.identifier)).filter(Boolean),cats=(v.categories||[]).join(' / ');
    keep(normT(t),{t,a:(v.authors||[]).slice(0,2).join(', '),d,y:+d.slice(0,4),g:newGenre(canonGenre(cats,v.description)||'',cats,[t,v.description].join(' '))||'',p:num(v.pageCount)||null,i:ids.find(x=>x.length===13)||ids[0]||'',pub:strip(v.publisher||''),desc:strip(v.description||'').slice(0,300),
     img:(L=>String(L.extraLarge||L.large||L.medium||L.thumbnail||'').replace(/^http:/,'https:').replace('&edge=curl',''))(v.imageLinks||{}),fol:me})}}catch(e){}
  try{const j=jsonIn(textOf(await patientGet(`https://openlibrary.org/search.json?author=${encodeURIComponent(a.name)}&sort=new&limit=40&language=eng&fields=title,subtitle,author_name,publish_date,cover_i,isbn,number_of_pages_median,publisher,subject`,`Return the raw JSON list of the newest books by ${a.name}`)),'docs');ok++;
   for(const doc of (j&&j.docs)||[]){if(!(doc.author_name||[]).some(x=>entKey(x)===me))continue;const t=strip(doc.title);if(!t||JUNK.test(t))continue;
    const ds=(doc.publish_date||[]).map(olDay).filter(d=>d&&d>=from&&d<=to).sort(),d=ds[ds.length-1];if(!d)continue;
    const isbns=(doc.isbn||[]).map(isbnOK).filter(Boolean);
    keep(normT(t),{t,a:(doc.author_name||[]).slice(0,2).join(', '),d,y:+d.slice(0,4),g:canonGenre((doc.subject||[]).slice(0,20).join(' / '),'')||'',p:num(doc.number_of_pages_median)||null,i:isbns.find(x=>x.length===13)||isbns[0]||'',pub:strip((doc.publisher||[])[0]||''),desc:'',
     img:doc.cover_i?`https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`:'',fol:me})}}catch(e){}
  if(ok)FOL[a.key]={at:new Date().toISOString(),name:a.name,items:[...found.values()]};else FOL[a.key]={...(FOL[a.key]||{items:[]}),err:1,at:new Date().toISOString()};
  folBusy.delete(a.key);try{localStorage.setItem(LS+'-newfol1',JSON.stringify(FOL))}catch(e){}if(!$('newPage').hidden)renderNew()};
 const q=[...list];await Promise.all([0,1].map(async()=>{while(q.length){await one(q.shift());await sleep(250)}}));
}
try{const x=JSON.parse(localStorage.getItem(LS+'-newrel4')||'null');if(x&&Array.isArray(x.items))NEWREL=x}catch(e){}
// Open Library's subject names for the same genres
const NEW_OL={'Fantasy':'fantasy','Science fiction':'science_fiction','Horror':'horror','Mystery & thriller':'thrillers','Romance':'romance','Romantasy':'romantasy','Historical fiction':'historical_fiction',
 'Literary fiction':'literary_fiction','Young adult':'young_adult_fiction',"Children's":'juvenile_fiction','Comics & graphic novels':'comics_&_graphic_novels','Poetry & drama':'poetry',
 'Biography & memoir':'biography','History':'history','Science & nature':'science','Self-help & psychology':'self-help','Other nonfiction':'true_crime','Other fiction':'fiction'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// a fantasy book that's really a love story, or a romance in a fantasy world, is Romantasy
const RT_LOVE=/\bromance\b|romantasy|love stor|enemies[- ]to[- ]lovers|lovers?\b|fated mates?|\bmate\b|slow[- ]burn|forbidden love|spicy|steamy|swoon|falls? (head over heels |madly )?in love|irresistible|seduc|desire|heart\b.*\b(fae|prince|king)/i;
const RT_MAGIC=/\bfae\b|\bfaerie|\bfairy|dragons?|magic|\bwitch|sorcer|\brealm|kingdom|\bcurse|\bthrone|\bcourt of\b|\bimmortal|\bshifter|\bvampire|\bgods?\b|\bprophecy|\bheir\b/i;
function newGenre(genre,cats,text){
 const c=String(cats||''),t=String(text||'');
 if(/romantasy|fantasy romance|romantic fantasy|romance\W+(\w+\W+){0,3}fantasy|fantasy\W+(\w+\W+){0,3}romance/i.test(c+' '+t))return 'Romantasy';
 if(genre==='Fantasy'&&(/romance/i.test(c)||(t.match(new RegExp(RT_LOVE.source,'gi'))||[]).length>=2))return 'Romantasy';
 if(genre==='Romance'&&(/fantasy|paranormal/i.test(c)||RT_MAGIC.test(t)))return 'Romantasy';
 return genre;
}
// a fetch that tries again when the site is busy, and says what went wrong when it gives up
async function patientGet(url,obj){
 let last=null;
 for(const wait of [0,1500]){if(wait)await sleep(wait);
  try{return await webGet(url,obj)}catch(e){last=e;if(e&&/HTTP 4(0[0-4])/.test(String(e.message||'')))break}}
 throw last||new Error('no answer');
}
const whyFail=e=>{const m=String(e&&(e.message||e.code)||'');return /429/.test(m)?'too many requests right now':/403/.test(m)?'it refused the request':/HTTP \d+/.test(m)?m.match(/HTTP \d+/)[0]:m?'no answer':'no answer'};
async function fetchNew(){
 if(nBusy)return;if(!desk&&!mcpNS){nErr='Looking up new releases needs the desktop app, or the Parallel Search connector in Claude.';renderNew();return}
 nBusy=true;nErr='';renderNew();
 const now=new Date(),from=ymd(new Date(now-120*864e5)),to=ymd(new Date(+now+120*864e5)),Y=now.getFullYear();
 const found=new Map();let gbOK=0,olOK=0,gbWhy='',olWhy='';
 const keep=(k,x)=>{const cur=found.get(k);if(!cur){found.set(k,x);return}for(const f of ['p','i','pub','desc','img'])if(!cur[f]&&x[f])cur[f]=x[f];if(x.g==='Romantasy')cur.g='Romantasy'};
 const okBook=t=>t&&!JUNK.test(t)&&!/\b(box ?set|collection set|books? \d+-\d+|bundle|omnibus)\b/i.test(t);
 // Google Books: the newest books on a subject, with exact release dates
 let gbFails=0;
 const gb=async([genre,subj])=>{
  for(let page=0;page<3;page++){
  if(gbFails>=3)return; // Google Books keeps refusing: stop asking it this time
  const url=`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent('subject:"'+subj+'"')}&orderBy=newest&startIndex=${page*40}&maxResults=40&printType=books&langRestrict=en&fields=items(volumeInfo(title,subtitle,authors,publishedDate,categories,pageCount,description,industryIdentifiers,language,publisher,imageLinks))`;
  let more=false;
  try{const j=jsonIn(textOf(await patientGet(url,`Return the raw JSON list of the newest ${subj} books`)),'items');gbOK++;
   const its=(j&&j.items)||[];
   // another page only if this one was full and still reached into the window
   const oldest=its.map(it=>String((it.volumeInfo||{}).publishedDate||'')).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0]||'';
   more=its.length>=40&&(!oldest||oldest>=from);
   for(const it of its){const v=it.volumeInfo||{};
    // a real new book: a full release date in the window, an author, and something to say about it
    const d=String(v.publishedDate||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||d<from||d>to)continue;
    if(!(v.authors||[]).length||(v.language&&v.language!=='en'))continue;
    const t=strip(v.title);if(!okBook(t+' '+(v.subtitle||''))||!t)continue;
    if(!v.description&&!(v.pageCount>60))continue;
    const ids=(v.industryIdentifiers||[]).map(x=>isbnOK(x.identifier)).filter(Boolean);
    const a=(v.authors||[]).slice(0,2).join(', ');
    const cats=(v.categories||[]).join(' / '),about=[t,v.subtitle,v.description].filter(Boolean).join(' ');
    const g=newGenre(genre==='Other fiction'?(canonGenre(cats,v.description)||genre):genre,cats,about);
    keep(normT(t)+'|'+entKey(splitAuthors(a)[0]||''),{t,a,d,y:+d.slice(0,4),g,p:num(v.pageCount)||null,i:ids.find(x=>x.length===13)||ids[0]||'',pub:strip(v.publisher||''),desc:strip(v.description||'').slice(0,300),
     img:(L=>String(L.extraLarge||L.large||L.medium||L.thumbnail||'').replace(/^http:/,'https:').replace('&edge=curl',''))(v.imageLinks||{})});
   }gbFails=0}catch(e){gbWhy=whyFail(e);gbFails++}
  if(!more)break;await sleep(250);
  }
 };
 // Open Library: books on a subject first published this year or next, newest first
 const ol=async([genre])=>{
  const subj=NEW_OL[genre];if(!subj)return;
  const url=`https://openlibrary.org/search.json?q=${encodeURIComponent(`subject_key:${subj} first_publish_year:[${Y-1} TO ${Y+1}]`)}&sort=new&limit=100&language=eng&fields=key,title,subtitle,author_name,first_publish_year,publish_date,cover_i,isbn,number_of_pages_median,publisher,subject`;
  try{const j=jsonIn(textOf(await patientGet(url,`Return the raw JSON list of new ${subj} books`)),'docs');olOK++;
   for(const doc of (j&&j.docs)||[]){
    const t=strip(doc.title);if(!t||!okBook(t+' '+(doc.subtitle||''))||!(doc.author_name||[]).length)continue;
    // the latest dated edition inside the window ("Nov 18, 2026", "November 2026")
    const ds=(doc.publish_date||[]).map(x=>{const m=String(x).match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2},\s+)?(\d{4})$/)||String(x).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
     if(!m)return '';const dt=/^\d/.test(m[1])?new Date(`${m[1]}-${m[2]}-${m[3]||'01'}T12:00`):new Date(`${m[1]} ${m[2]?parseInt(m[2]):1} ${m[3]} 12:00`);return isNaN(dt)?'':ymd(dt)})
     .filter(d=>d&&d>=from&&d<=to).sort();
    const d=ds[ds.length-1];if(!d)continue;
    const a=(doc.author_name||[]).slice(0,2).join(', '),isbns=(doc.isbn||[]).map(isbnOK).filter(Boolean);
    keep(normT(t)+'|'+entKey(splitAuthors(a)[0]||''),{t,a,d,y:+d.slice(0,4),g:newGenre(genre,(doc.subject||[]).slice(0,30).join(' / '),[t,doc.subtitle].filter(Boolean).join(' ')),p:num(doc.number_of_pages_median)||null,i:isbns.find(x=>x.length===13)||isbns[0]||'',
     pub:strip((doc.publisher||[])[0]||''),desc:'',img:doc.cover_i?`https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`:''});
   }}catch(e){olWhy=whyFail(e)}
 };
 // two at a time, with a short pause, so neither site is flooded
 const gq=NEW_Q.map(q=>()=>gb(q)),oq=Object.keys(NEW_OL).map(g=>()=>ol([g])),jobs=[];
 while(gq.length||oq.length){if(gq.length)jobs.push(gq.shift());if(oq.length)jobs.push(oq.shift())} // the two sites take turns
 await Promise.all([0,1,2].map(async()=>{while(jobs.length){await jobs.shift()();await sleep(200)}}));
 if(found.size){NEWREL={at:new Date().toISOString(),items:[...found.values()],src:[gbOK?'Google Books':'',olOK?'Open Library':''].filter(Boolean)};try{localStorage.setItem(LS+'-newrel4',JSON.stringify(NEWREL))}catch(e){}
  if(!gbOK&&gbWhy)nErr=`Google Books didn’t answer (${gbWhy}), so these come from Open Library only.`;}
 else nErr=gbOK||olOK?'Neither Google Books nor Open Library listed any new releases just now.'
  :`Couldn’t get new releases: Google Books — ${gbWhy||'no answer'}; Open Library — ${olWhy||'no answer'}. Try “Check again” in a few minutes.`;
 nBusy=false;renderNew();
}
function renderNew(){
 if($('newPage').hidden)return;
 const today=ymd(new Date());
 if(!nBusy&&!nErr&&(!NEWREL.at||Date.now()-new Date(NEWREL.at)>12*3600e3)){fetchNew();return}
 $('nRefresh').disabled=nBusy;$('nRefresh').textContent=nBusy?'Checking…':'Check again';
 $('nMsg').textContent=nBusy?'Looking up the newest books in every genre…':nErr;
 // authors you follow: refresh their lists twice a day
 const fols=followed(),fk=new Set(fols.map(a=>a.key));
 {const stale=fols.filter(a=>!folBusy.has(a.key)&&(!FOL[a.key]||Date.now()-new Date(FOL[a.key].at)>12*3600e3)).map(a=>a.key);if(stale.length&&(desk||mcpNS))setTimeout(()=>fetchFollowed(stale),0)}
 const isFol=b=>splitAuthors(b.a).some(x=>fk.has(entKey(x)));
 const all=NEWREL.items.map(b=>({...b,fol:isFol(b),have:inLibrary({title:b.t,author:b.a})}));
 const folMap=new Map();for(const b of all)if(b.fol)folMap.set(normT(b.t),b);
 for(const a of fols)for(const b of (FOL[a.key]&&FOL[a.key].items)||[]){const k=normT(b.t);if(!folMap.has(k))folMap.set(k,{...b,fol:true,have:inLibrary({title:b.t,author:b.a})})}
 const folAll=[...folMap.values()];
 $('nSub').textContent=all.length?`${all.length} books out in the last four months or coming in the next four · live from ${(NEWREL.src||['Google Books']).join(' and ')}${NEWREL.at?', checked '+fmtD(NEWREL.at.slice(0,10)):''}`:'';
 const counts={};all.forEach(b=>counts[b.g]=(counts[b.g]||0)+1);
 const gs=GENRES.filter(g=>counts[g]);
 if(nGenre!=='all'&&nGenre!=='fol'&&!counts[nGenre])nGenre='all';
 $('nGenres').innerHTML=`<button type="button" role="tab" data-ng="fol" aria-selected="${nGenre==='fol'}">★ Your authors<span>${folAll.length}</span></button>`+(all.length?`<button type="button" role="tab" data-ng="all" aria-selected="${nGenre==='all'}">All<span>${all.length}</span></button>`+gs.map(g=>`<button type="button" role="tab" data-ng="${esc(g)}" aria-selected="${nGenre===g}">${esc(g)}<span>${counts[g]}</span></button>`).join(''):'');
 const fb=[...folBusy].length;
 $('nFol').hidden=nGenre!=='fol';
 $('nFol').innerHTML=nGenre!=='fol'?'':fols.length?`<b>Following ${fols.length} author${fols.length>1?'s':''}:</b> ${fols.map(a=>`<button type="button" class="lnk" data-folopen="${esc(a.key)}">${esc(a.name)}</button>${FOL[a.key]&&FOL[a.key].items&&!folBusy.has(a.key)?` <span class="hint">(${FOL[a.key].items.length})</span>`:''}`).join(', ')}.
   ${fb?`<span class="hint">Checking ${fb} author${fb>1?'s':''}…</span>`:'<span class="hint">Their books from the past year and everything announced. Follow more from any author’s page.</span>'}`
  :`<b>Follow the authors you love</b> and their newest books — out now and announced — gather here. Open an author (the Authors tab, or search for any author) and click <b>＋ Follow</b>.`;
 const q=nrm($('nQ').value.trim()),show=$('nShow').value,sort=$('nSort').value;
 let items=(nGenre==='fol'?folAll:all).filter(b=>(nGenre==='all'||nGenre==='fol'||b.g===nGenre)&&(!q||nrm(b.t+' '+b.a).includes(q))&&(show!=='out'||b.d<=today)&&(show!=='soon'||b.d>today));
 const by={new:(a,b)=>(a.d>today)-(b.d>today)||b.d.localeCompare(a.d),soon:(a,b)=>(b.d>today)-(a.d>today)||((a.d>today)?a.d.localeCompare(b.d):b.d.localeCompare(a.d)),
  title:(a,b)=>a.t.localeCompare(b.t),genre:(a,b)=>GENRES.indexOf(a.g)-GENRES.indexOf(b.g)||b.d.localeCompare(a.d)};
 items.sort(by[sort]||by.new);
 const pages=Math.max(1,Math.ceil(items.length/D_PER));nPage=Math.min(Math.max(0,nPage),pages-1);
 const pageItems=items.slice(nPage*D_PER,(nPage+1)*D_PER);
 const when=d=>{const x=new Date(d+'T12:00');return (d>today?'Out ':'')+x.toLocaleDateString(I18N.locale,{month:'short',day:'numeric',year:'numeric'})};
 $('nGrid').innerHTML=pageItems.length?pageItems.map(b=>{const own=b.have&&books.get(b.have);
  return `<div class="dc${own?' have':''}" data-t="${esc(b.t)}" data-a="${esc(b.a)}" data-y="${b.y||''}" data-p="${b.p||''}" data-g="${esc(b.g||'')}" data-i="${esc(b.i||'')}" data-d="${esc(b.desc||'')}" data-pub="${esc(b.pub||'')}"${own?` data-id="${esc(b.have)}"`:''}>
   ${b.d>today?'<span class="rk soon">Soon</span>':''}
   <button type="button" class="dcv"${own?' data-open':' tabindex="-1"'} aria-label="${esc(b.t+' by '+b.a)}">${coverHTML(own?{...own}:{title:b.t,author:b.a})}</button>
   <div class="t">${esc(b.t)}</div><div class="a">${esc(b.a)}${b.fol&&nGenre!=='fol'?' <span class="folmark">· following</span>':''}</div>
   <div class="meta">${[when(b.d),b.g,b.p?b.p+' pages':''].filter(Boolean).map(esc).join(' · ')}</div>
   ${b.desc?`<div class="blurb">${esc(b.desc)}</div>`:''}
   ${own?`<div class="own"><span class="pill ${esc(own.status)}">${esc(STATUS[own.status])}</span></div>`
    :canEdit?`<select data-nadd aria-label="Add ${esc(b.t)} to your library"><option value="">+ Add…</option><option value="tbr">To be read</option><option value="interested">Interested</option><option value="wishlist">Wishlist</option><option value="unread">On my shelf</option></select>`:''}
  </div>`}).join(''):nBusy?'':`<div class="dempty">${nGenre==='fol'?(fols.length?(fb?'':'Nothing from your authors in the past year or announced yet.'):''):all.length?'No new releases match.':'No new releases loaded yet.'}</div>`;
 $('nPager').innerHTML=pages>1?pagerHTML(nPage,pages,items.length):'';
 const shown=pageItems.filter(b=>!b.have).map(b=>({t:b.t,a:b.a,i:b.i||'',img:b.img||''})),lack=shown.filter(r=>!COVERS.has(coverKey(r.t,r.a))).length;
 $('nCv').textContent=pc.run&&pc.page==='newPage'?`Downloading covers… ${pc.left} to go`:lack&&!canDownload()?`${lack} book${lack>1?'s':''} show a drawn cover. Real covers download automatically in the desktop apps.`:'';
 pickCovers(shown,'newPage','nCv','#nGrid .dc');
}
$('nRefresh').onclick=()=>{nErr='';fetchNew();fetchFollowed()};
$('nFol').addEventListener('click',e=>{const b=e.target.closest('[data-folopen]');if(b)openEnt('authors',b.dataset.folopen)});
$('nGenres').addEventListener('click',e=>{const b=e.target.closest('[data-ng]');if(b){nGenre=b.dataset.ng;nPage=0;renderNew()}});
['nQ','nSort','nShow'].forEach(k=>$(k).addEventListener('input',()=>{nPage=0;renderNew()}));
$('nPager').addEventListener('click',e=>{const b=e.target.closest('[data-dp]');if(!b||b.disabled)return;nPage=+b.dataset.dp;renderNew();$('nGenres').scrollIntoView({block:'start',behavior:'smooth'})});
$('nGrid').addEventListener('click',e=>{const c=e.target.closest('.dc');if(c&&e.target.closest('[data-open]')&&c.dataset.id)openBook(c.dataset.id)});
$('nGrid').addEventListener('change',async e=>{const sel=e.target.closest('[data-nadd]');if(!sel||!sel.value||!canEdit)return;const c=sel.closest('.dc'),status=sel.value;
 const b=clean({title:c.dataset.t,author:c.dataset.a,year:c.dataset.y,pages:c.dataset.p,genre:c.dataset.g,isbn:c.dataset.i,publisher:c.dataset.pub,notes:c.dataset.d,status});if(status==='tbr')b.queue=endOfQueue();
 sel.disabled=true;try{await put(newId(),b);toast(`Added “${b.title}” — ${STATUS[status]}.`);renderNew()}catch(err){sel.disabled=false;toast('Could not add it.')}});

