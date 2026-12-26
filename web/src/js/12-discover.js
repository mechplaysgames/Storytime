/* ---------- Discover: what to read next, worked out from your own library ----------
   Three lists, each saying why a book is in it:
   - Next in your series: the next book of every series you've started (from the series look-ups)
   - New from your authors: books from the past year, and announced ones, by authors you follow or have enjoyed
   - Picks for you: the best-known books you don't have by authors you rated highly; inside Claude, Claude's picks too
   Authors are looked up on Open Library, one at a time, and kept (new books for a day, the rest for two weeks). */
const DISC_DAY=864e5,DISC_NEW=DISC_DAY,DISC_OLD=14*DISC_DAY;
let DISC={};try{DISC=JSON.parse(localStorage.getItem(LS+'-disc2')||'{}')||{};localStorage.removeItem(LS+'-disc1')}catch(e){} // (disc1 could hold books by someone else of the same name)
const discSave=()=>{try{localStorage.setItem(LS+'-disc2',JSON.stringify(DISC))}catch(e){}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let discBusy=false,discNote='';const discQueue=[],discTried=new Set();let discDay='';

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
// a fetch that tries again when the site is busy
async function patientGet(url,obj){
 let last=null;
 for(const wait of [0,1500]){if(wait)await sleep(wait);
  try{return await webGet(url,obj)}catch(e){last=e;if(e&&/HTTP (40[0-4]|504)/.test(String(e.message||'')))break}}
 throw last||new Error('no answer');
}

/* ---- reading Open Library's answer: plain functions, so they can be tested ---- */
// a date as Open Library writes it: '2026-11-18', '2026-11' when there's no day, or '2026' when only the year is known
const DISC_MON={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
function olDate(x){
 const s=String(x||'').trim(),p=n=>String(n).padStart(2,'0');let m;
 if((m=s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/)))return m[1]+'-'+m[2]+(m[3]?'-'+m[3]:'');
 if((m=s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?(\d{4})$/))&&DISC_MON[m[1].toLowerCase()])return m[3]+'-'+p(DISC_MON[m[1].toLowerCase()])+(m[2]?'-'+p(m[2]):'');
 if((m=s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})$/))&&DISC_MON[m[2].toLowerCase()])return m[3]+'-'+p(DISC_MON[m[2].toLowerCase()])+'-'+p(m[1]);
 return /^\d{4}$/.test(s)?s:'';
}
// a title without its edition or subtitle, to tell a reissue from a new book
const discBase=t=>normT(String(t||'').replace(/\s*[([].*$/,'').replace(/\s*[:;].*$/,'')||t);
// sets, samplers and placeholders aren't new books
const DISC_JUNK=/\b(box(ed)? ?set|collection set|books? collection|omnibus|bundle|sampler|excerpt|untitled|slipcase|\d+ books?|books? \d+\s*[-–&]\s*\d+|(collector|anniversary|special|deluxe|signed|exclusive|limited|illustrated)\S* edition)\b/i;
/* Several authors can share a name ("David Mitchell" the novelist, the comedian, the mushroom expert). Open Library
   keeps each under a key of their own. Yours are the ones who wrote a book you have; a second record of the same person
   (Open Library has those too) is told by a book it shares with the first. With nothing to go by, the first one listed */
const keysOf=(d,me)=>(d.author_name||[]).map((x,i)=>entKey(x)===me?(d.author_key||[])[i]:'').filter(Boolean);
function authorKeys(docs,name,own){
 const me=entKey(name),by=new Map();
 for(const d of docs||[])if(d&&d.title)for(const k of keysOf(d,me)){if(!by.has(k))by.set(k,new Set());by.get(k).add(discBase(d.title))}
 if(by.size<2)return [...by.keys()];
 const mine=new Set([...by].filter(([,ts])=>[...ts].some(t=>own.has(t))).map(x=>x[0]));
 if(!mine.size)return null;
 const theirs=new Set([...mine].flatMap(k=>[...by.get(k)]));
 for(const [k,ts] of by)if([...ts].some(t=>theirs.has(t)))mine.add(k);
 return [...mine];
}
// the books of the right one: by keys when they're known (a record without keys is left in), or of the first one listed
function byAuthor(docs,name,own,keys){
 const me=entKey(name);let ks=keys;
 if(!ks){const f=(docs||[]).find(d=>d&&keysOf(d,me).length);ks=f?keysOf(f,me):[]}
 return ks.length?(docs||[]).filter(d=>{const k=d?keysOf(d,me):[];return !k.length||k.some(x=>ks.includes(x))}):docs||[];
}
function discDocs(docs,name){
 const me=entKey(name);
 return (docs||[]).filter(d=>d&&d.title&&(d.author_name||[]).some(x=>entKey(x)===me)&&!JUNK.test(d.title)&&!/ \/ /.test(d.title)&&!DISC_JUNK.test(d.title+' '+(d.subtitle||''))); // (“A / B / C” is several books in one)
}
function discBook(d,date){
 const isbns=olISBNs(d),subj=(d.subject||[]).slice(0,20).join(' / '),t=strip(d.title).slice(0,300);
 return {t,a:(d.author_name||[]).slice(0,2).map(x=>strip(x)).join(', '),y:yr(date?date.slice(0,4):d.first_publish_year),g:newGenre(canonGenre(subj,'')||'',subj,t)||'',p:num(d.number_of_pages_median)||null,
  i:isbns.find(x=>x.length===13)||isbns[0]||'',img:d.cover_i?`https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg?default=false`:'',...(date?{d:date}:{})};
}
// the author's new and announced books. A new edition of an older book isn't new: every record with the same title
// counts towards when it first came out, and so do the years already known (old: title → year)
function discNew(docs,name,now,old){
 const list=discDocs(docs,name),first=new Map(old||[]);
 for(const d of (docs||[]))if(d&&d.title&&d.first_publish_year){const k=discBase(d.title),y=first.get(k);if(!y||d.first_publish_year<y)first.set(k,d.first_publish_year)}
 const from=ymd(new Date(+now-365*DISC_DAY)),to=ymd(new Date(+now+540*DISC_DAY)),out=new Map();
 for(const d of list){
  const k=discBase(d.title),fy=first.get(k);if(fy&&fy<+from.slice(0,4))continue;
  const ds=[...new Set((d.publish_date||[]).map(olDate).filter(Boolean))];
  // the first full date; a bare year only when it's all there is
  const full=ds.filter(x=>x.length>4).sort(),date=full[0]||ds.sort()[0]||(d.first_publish_year?String(d.first_publish_year):'');
  if(!date||(date.length>4?date<from.slice(0,date.length)||date>to:+date<+from.slice(0,4)+1||+date>+to.slice(0,4)))continue;
  const b=discBook(d,date),cur=out.get(k);
  if(!cur){out.set(k,b);continue}
  if(cur.d.length===4&&b.d.length>4||(b.d.length>4&&b.d<cur.d))cur.d=b.d;
  for(const f of ['p','i','img','g'])if(!cur[f]&&b[f])cur[f]=b[f];
  if(b.t.length<cur.t.length)cur.t=b.t;
 }
 return [...out.values()].sort((a,b)=>b.d.localeCompare(a.d));
}
// the author's best-known books, most read first
function discBest(docs,name){
 const out=new Map();
 for(const d of discDocs(docs,name)){
  // not a short story on its own, or the middle of a series
  const k=discBase(d.title),n=(d.title.match(/#\s*(\d+)/)||[])[1];if((d.number_of_pages_median&&d.number_of_pages_median<60)||n>1)continue;if(!out.has(k))out.set(k,discBook(d))}
 return [...out.values()].slice(0,20);
}
const discSoon=(d,today)=>d.length===4?+d>+today.slice(0,4):d>today.slice(0,d.length);

/* ---- who and what to look up ---- */
// authors you follow, then the ones you've enjoyed most, newest reads counting for more
function discAuthors(){
 const idx=[...entIndex('authors').values()],out=[];
 const newest=[...books.entries()].filter(([,b])=>b.status==='read').sort((a,b)=>String(b[1].finished||'').localeCompare(String(a[1].finished||''))).map(x=>x[0]),at=new Map(newest.map((id,i)=>[id,i]));
 for(const e of idx){
  const fol=!!(e.rec&&e.rec.follow);let w=0,best=null;
  for(const id of e.books){const b=books.get(id);if(!b||b.status!=='read')continue;
   w+=(b.rating?b.rating-3:.4)*(.4+.6*Math.pow(.97,at.get(id)??99));if(b.rating&&(!best||b.rating>best.rating))best=b}
  if(e.rec&&e.rec.fav)w+=1;
  if(fol||w>.5)out.push({key:e.key,name:e.name,fol,w:fol?Math.max(w,.6):w,avg:e.avg,best})}
 out.sort((a,b)=>b.fol-a.fol||b.w-a.w);
 const fol=out.filter(a=>a.fol);return [...fol.slice(0,40),...out.filter(a=>!a.fol).slice(0,12)];
}
const discOld=a=>{const m=new Map(),add=(t,y)=>{const k=discBase(t);if(y&&(!m.has(k)||y<m.get(k)))m.set(k,y)};
 const r=ENT.authors.map.get(a.key);for(const w of (r&&r.works)||[])add(w.t,w.y);
 const e=entIndex('authors').get(a.key);for(const id of (e&&e.books)||[]){const b=books.get(id);if(b)add(b.title,b.year)}return m};
// have it already? “Mistborn: The Final Empire” on your shelf is also “The Final Empire”
const discParts=t=>[t,...String(t).split(/\s*[:(–—]\s*|\)\s*/)].map(normT).filter(Boolean);
function discHave(a){const e=entIndex('authors').get(a.key),own=new Set(((e&&e.books)||[]).flatMap(id=>books.has(id)?discParts(books.get(id).title):[]));
 return t=>own.has(normT(t))||own.has(discBase(t))||!!inLibrary({title:t,author:a.name})}
const discAge=x=>x?Date.now()-new Date(x):Infinity;
const discURL=(name,sort,n)=>`https://openlibrary.org/search.json?author=${encodeURIComponent(name)}&sort=${sort}&limit=${n}&language=eng&fields=title,subtitle,author_name,author_key,first_publish_year,publish_date,cover_i,number_of_pages_median,subject,${OL_ED}`;
// the titles you have by an author, and which of the people with that name they are
const ownTitles=key=>{const e=entIndex('authors').get(key);return new Set(((e&&e.books)||[]).flatMap(id=>books.has(id)?[...discParts(books.get(id).title),discBase(books.get(id).title)]:[]).filter(Boolean))};
async function discWho(a,docs,own){
 const ks=authorKeys(docs,a.name,own);if(ks||!own.size)return ks;
 // none of the books just listed is one of yours: ask for yours by name (the best known first, a few at most)
 const e=entIndex('authors').get(a.key),ts=((e&&e.books)||[]).map(id=>books.get(id)).filter(Boolean).sort((x,y)=>(y.rating||0)-(x.rating||0)).slice(0,4)
  .map(b=>String(titleHead(b.title)||b.title).replace(/["\\]/g,' ').trim()).filter(Boolean);
 const q=`author:"${a.name.replace(/["\\]/g,' ')}" AND (${ts.map(t=>`title:"${t}"`).join(' OR ')})`;
 const j=jsonIn(textOf(await patientGet(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=20&fields=title,author_name,author_key`,`Return the raw JSON list of books by ${a.name}`)),'docs');
 await sleep(1100);
 const d2=((j&&j.docs)||[]),k2=authorKeys(d2.filter(d=>own.has(discBase(d.title))),a.name,own);
 return k2&&k2.length?authorKeys([...docs,...d2],a.name,own)||k2:null;
}
async function discAuthor(a){
 const cur={...(DISC[a.key]||{}),name:a.name};
 const get=async(sort,n)=>{const j=jsonIn(textOf(await patientGet(discURL(a.name,sort,n),`Return the raw JSON list of books by ${a.name}`)),'docs');if(!j||!Array.isArray(j.docs))throw new Error('no answer');return j.docs};
 // what came is kept even when the other question failed. A second between questions is what Open Library asks for
 const keep=()=>{DISC[a.key]=cur;discSave()};let err=null;
 // both lists are asked for before either is read: together they say which people share this name (the best-known
 // books alone when there are no new ones to look for)
 let fresh=null,best=null;const own=ownTitles(a.key);
 if(discAge(cur.oldAt)>DISC_OLD||!cur.who)try{best=await get('readinglog',40);await sleep(1100)}catch(e){err=e}
 if(discAge(cur.newAt)>DISC_NEW||a.force)try{fresh=await get('new',100);await sleep(1100)}catch(e){err=e}
 const docs=[...(best||[]),...(fresh||[])];if(!docs.length){if(err)throw err;if(best||fresh){cur.fresh=cur.fresh||[];cur.best=cur.best||[]}}
 // (which one it is is worked out anew with every new list of best-known books, as your library grows)
 let who=best||!cur.who?null:cur.who;
 if(docs.length&&!who)try{who=await discWho(a,docs,own)}catch(e){if(!cur.who)throw e;err=e;who=cur.who} // (not a guess that would stay for weeks)
 if(who&&who.length)who=[...new Set([...who,...(authorKeys(docs.filter(d=>keysOf(d,entKey(a.name)).length),a.name,new Set([...own,...docs.filter(d=>keysOf(d,entKey(a.name)).some(k=>who.includes(k))).map(d=>discBase(d.title))]))||[])])];
 // with nothing to go by, the best-known of them
 if(!who||!who.length){const f=docs.find(d=>keysOf(d,entKey(a.name)).length);who=f?keysOf(f,entKey(a.name)):[]}
 const mine=ds=>byAuthor(ds,a.name,own,who);cur.who=who;
 if(fresh){cur.fresh=discNew(mine(fresh),a.name,new Date(),discOld(a));cur.newAt=new Date().toISOString()}
 if(best&&discAge(cur.oldAt)>DISC_OLD){cur.best=discBest(mine(best),a.name);cur.oldAt=new Date().toISOString()}
 keep();
 if(err)throw err;
}
// series you've started that nobody has looked up, or that look finished and may have a new book since
const discSeriesDue=()=>seriesGroups().filter(e=>{if(!e.started||discTried.has('s:'+e.key)||serBusy.has(e.key))return false;const n=SER_NET[e.key];
 return !n?!e.next||!e.next.own:discAge(n.at)>((n.items||[]).length?(e.done?60:180):7)*DISC_DAY});
const discDue=()=>discAuthors().filter(a=>!discTried.has(a.key)&&(discAge(DISC[a.key]&&DISC[a.key].newAt)>DISC_NEW||discAge(DISC[a.key]&&DISC[a.key].oldAt)>DISC_OLD));
// look things up one at a time while the page is showing, drawing each answer as it comes
async function discCheck(force){
 if(discBusy||!booted||!(desk||mcpNS))return;
 if(force||discDay!==today()){discTried.clear();discDay=today()} // left open for days: a new day looks again
 const as=force?discAuthors().map(a=>({...a,force:true})):discDue(),ss=canEdit?discSeriesDue().slice(0,6):[];
 if(!as.length&&!ss.length)return;
 discBusy=true;discNote='';let fail=0,run=0,n=0;const total=as.length+ss.length;
 const say=()=>{if($('discMsg'))$('discMsg').textContent=`Looking for new books… (${++n} of ${total})`};
 $('discGo').disabled=true;
 try{
  for(const g of ss){if($('discPage').hidden)return;discTried.add('s:'+g.key);say();const now=seriesGroups().find(x=>x.key===g.key);if(now)await lookupSeries(now);renderDiscover()}
  for(const a of as){if($('discPage').hidden)return;discTried.add(a.key);say();
   try{await discAuthor(a);run=0}catch(e){fail++;if(++run>=3){as.forEach(x=>discTried.add(x.key));break}} // the site isn't answering: stop asking
   renderDiscover()}
  if(fail)discNote=run>=3?'Open Library isn’t answering just now. Showing what was found before.':`Open Library didn’t answer for ${fail} author${fail>1?'s':''}. Try again later.`;
 }finally{discBusy=false;renderDiscover()}
}
// just followed: look them up straight away
async function discFollow(a){if(!(desk||mcpNS))return;try{await discAuthor(a)}catch(e){}renderDiscover()}

/* ---- the lists ---- */
const discDismissed=()=>new Set(recs.dismissed||[]);
function discSeries(){
 const dis=discDismissed(),when=e=>e.books.reduce((m,b)=>{const x=String(b.finished||(b.status==='reading'?b.updated:'')||'');return x>m?x:m},'');
 return seriesGroups().filter(e=>e.started&&e.next&&!(e.next.own&&e.next.own.status==='reading')&&!e.books.some(b=>b.status==='reading'))
  .filter(e=>!dis.has(recKey(e.next.own?e.next.own.title:e.next.miss.t,e.author)))
  .map(e=>({e,at:when(e)})).sort((a,b)=>b.at.localeCompare(a.at)).map(({e})=>{const o=e.next.own,m=e.next.miss;
   return {id:o?o.id:'',b:o||null,t:o?o.title:m.t,a:e.author,y:o?o.year:m.y,s:e.name,n:e.next.n,why:`${e.read} of ${e.total} read`}});
}
function discFresh(authors){
 const dis=discDismissed(),seen=new Map();
 for(const a of authors){const have=discHave(a);
  for(const b of (DISC[a.key]&&DISC[a.key].fresh)||[]){const k=recKey(b.t,a.name);if(dis.has(k)||dis.has(recKey(b.t,b.a))||seen.has(k)||have(b.t))continue;seen.set(k,{...b,fol:a.fol,by:a.name})}}
 const t=today(),all=[...seen.values()];
 return [...all.filter(b=>!discSoon(b.d,t)).sort((a,b)=>b.d.localeCompare(a.d)),...all.filter(b=>discSoon(b.d,t)).sort((a,b)=>a.d.localeCompare(b.d))];
}
function discPicks(authors,skip){
 const dis=discDismissed(),out=[];
 for(const a of authors){if(!a.best||a.best.rating<4)continue;let n=0;const have=discHave(a);
  const fresh=new Set(((DISC[a.key]&&DISC[a.key].fresh)||[]).map(b=>discBase(b.t)));
  for(const [i,b] of ((DISC[a.key]&&DISC[a.key].best)||[]).entries()){const k=discBase(b.t);
   if(skip.has(k)||fresh.has(k)||dis.has(recKey(b.t,a.name))||dis.has(recKey(b.t,b.a))||have(b.t))continue;
   out.push({...b,because:a.best.title,why:`You gave “${a.best.title}” ${fmtR(a.best.rating)} ★`,score:a.w*Math.pow(.6,n)*Math.pow(.97,i)});if(++n>=3)break}}
 return out.sort((x,y)=>y.score-x.score).slice(0,12);
}
const DISC_ADD='<option value="">+ Add…</option><option value="tbr">To be read</option><option value="interested">Interested</option><option value="wishlist">Wishlist</option><option value="unread">On my shelf</option><option value="read">I’ve read it</option>';
function discCard(b,line,tag,why){
 const own=b.b;
 return `<div class="dc${own?' have':''}" data-t="${esc(b.t)}" data-a="${esc(b.a)}" data-y="${b.y||''}" data-p="${b.p||''}" data-g="${esc(b.g||'')}" data-i="${esc(b.i||'')}" data-s="${esc(b.s||'')}" data-n="${b.n??''}"${own?` data-id="${esc(b.id)}"`:''}>
  ${tag?`<span class="rk soon">${esc(tag)}</span>`:''}
  ${own?`<button type="button" class="dcv" data-open aria-label="${esc(b.t+' by '+b.a)}">${coverHTML(own)}</button>`:`<span class="dcv" aria-hidden="true">${coverHTML({title:b.t,author:b.a})}</span>`}
  <div class="t">${esc(b.t)}</div><div class="a">${esc(b.a)}</div>
  ${line?`<div class="meta">${line}</div>`:''}
  ${why?`<span class="because">${esc(why)}</span>`:''}
  ${own?`<div class="own"><span class="pill ${esc(own.status)}">${esc(STATUS[own.status])}</span></div>`:canEdit?`<select data-dadd aria-label="Add ${esc(b.t)} to your library">${DISC_ADD}</select>`:''}
  ${canEdit?'<button type="button" class="nope" data-nope>Not for me</button>':''}
 </div>`;
}
const discWhen=(d,t)=>{const x=new Date(d.length===4?d+'-06-15T12:00':d.length===7?d+'-15T12:00':d+'T12:00'),o=d.length===4?{year:'numeric'}:d.length===7?{month:'short',year:'numeric'}:{month:'short',day:'numeric',year:'numeric'};
 return (discSoon(d,t)?'Out ':'')+x.toLocaleDateString(I18N.locale,o)};
function renderDiscover(){
 if($('discPage').hidden)return;
 const authors=discAuthors(),ser=discSeries(),fresh=discFresh(authors),t=today(),can=!!(desk||mcpNS);
 const skip=new Set(seriesGroups().flatMap(e=>e.missing.map(m=>discBase(m.t)).filter(Boolean)));
 const picks=discPicks(authors,skip),empty=![...books.values()].some(b=>b.status==='read'||b.status==='reading')&&!authors.length;
 $('discGo').hidden=!can||!authors.length;$('discGo').disabled=discBusy;
 if(!discBusy)$('discMsg').textContent=discNote||(!can&&!empty?'Looking up new books needs the desktop app, or the Parallel Search connector in Claude.':'');
 $('discEmpty').hidden=!empty;
 $('discSer').hidden=!ser.length;$('discNew').hidden=empty;$('discPick').hidden=!picks.length;
 $('dSer').innerHTML=ser.slice(0,12).map(b=>discCard(b,[b.n!=null?`<span>${esc(`Book ${b.n}`)}</span>`:'',`<span data-noi18n>${esc(b.s)}</span>`].filter(Boolean).join(' · '),'',b.why)).join('');
 $('dSerAll').hidden=ser.length<=12;
 $('dNew').innerHTML=fresh.slice(0,24).map(b=>discCard(b,[discWhen(b.d,t),b.g,b.p?b.p+' pages':''].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join(' · '),discSoon(b.d,t)?'Soon':'',b.fol?'You follow this author':'')).join('');
 $('dNewSub').textContent=!authors.length?'Rate a few books, or open an author and press Follow, and their new books show up here.':fresh.length?'Out in the past year or announced, by authors you follow or have enjoyed.':discBusy||!can?'':'Nothing new from your authors right now.';
 $('dPick').innerHTML=picks.map(b=>discCard(b,[b.y,b.g,b.p?b.p+' pages':''].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join(' · '),'',b.why)).join('');
 renderRecs();
 const shown=[...ser.slice(0,12).filter(b=>!b.b),...fresh.slice(0,24),...picks,...recShown()].map(b=>({t:b.t,a:b.a,i:b.i||'',img:b.img||''}));
 const lack=shown.filter(r=>!COVERS.has(coverKey(r.t,r.a))).length;
 $('discCv').textContent=pc.run&&pc.page==='discPage'?`Downloading covers… ${pc.left} to go`:lack&&!canDownload()?'Some of these show a drawn cover. Real covers download by themselves in the desktop apps.':'';
 pickCovers(shown,'discPage','discCv','#discPage .dc');
 if(!discBusy&&can&&booted&&(discDue().length||(canEdit&&discSeriesDue().length)))setTimeout(()=>discCheck(),0);
}
$('discGo').onclick=()=>discCheck(true);
$('discPage').addEventListener('click',e=>{const c=e.target.closest('.dc');if(!c)return;
 if(e.target.closest('[data-open]')&&c.dataset.id){openBook(c.dataset.id);return}
 if(!e.target.closest('[data-nope]'))return;
 const key=recKey(c.dataset.t,c.dataset.a),before=recs.dismissed||[];
 saveRecs({dismissed:[...new Set([...before,key])].slice(-300)});toast(`Got it — “${c.dataset.t}” won’t be suggested again.`,()=>saveRecs({dismissed:before}))});
$('discPage').addEventListener('change',async e=>{const sel=e.target.closest('[data-dadd]');if(!sel||!sel.value||!canEdit)return;const c=sel.closest('.dc'),status=sel.value,d=c.dataset;
 const b=clean({title:d.t,author:d.a,year:d.y,pages:d.p,genre:d.g,isbn:d.i,desc:d.d,series:d.s,seriesN:d.n,status});if(status==='tbr')b.queue=endOfQueue();
 sel.disabled=true;try{await put(newId(),b);toast(`Added “${b.title}” — ${STATUS[status]}.`)}catch(err){sel.disabled=false;toast('Could not add it.')}});

