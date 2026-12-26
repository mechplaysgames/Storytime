// ---- the internet, through the viewer's "Parallel Search" connector (web_search / web_fetch)
const NET='Parallel Search';let mcpNS=null;const netSchema={};
let net={q:'',list:null,busy:false,err:''};
async function describeNet(tool){if(netSchema[tool])return netSchema[tool];try{const d=await mcpNS.describeTool(NET,tool);netSchema[tool]=d.inputSchema||{};return netSchema[tool]}catch(e){return null}}
// build the tool's input from its published schema; before the first allow, use the usual shape
function netInput(tool,schema,intent){
 if(!schema)return tool==='web_fetch'?{urls:[intent.url],objective:intent.objective}:{objective:intent.objective||intent.query,search_queries:[intent.query]};
 const props=schema.properties||{},req=new Set(schema.required||[]),out={};
 for(const [k,p] of Object.entries(props)){const t=Array.isArray(p.type)?p.type[0]:(p.type||(p.items?'array':'string'));let v;
  if(/url/i.test(k))v=intent.url;else if(k==='wait')v=intent.wait;else if(/quer|search|keyword|^q$|term/i.test(k))v=intent.query||intent.objective;else if(/objective|task|question|prompt|goal|instruction|purpose/i.test(k))v=intent.objective||intent.query;
  else if(req.has(k)&&/max|limit|num|count/i.test(k)&&(t==='integer'||t==='number'))v=5;
  if(v==null)continue;out[k]=t==='array'?[v]:v}
 return out;
}
async function netCall(tool,intent){
 if(!mcpNS)throw {code:'not_granted'};
 let schema=await describeNet(tool);
 try{return await mcpNS.callTool(NET,tool,netInput(tool,schema,intent),{cache:{staleTime:6*3600e3,gcTime:24*3600e3}})}
 catch(e){
  // first use: the call above asked for permission; now the real input format can be read
  if(!schema&&(e.code==='tool_error'||e.code==='bad_request')){schema=await describeNet(tool);if(schema)return await mcpNS.callTool(NET,tool,netInput(tool,schema,intent),{cache:{staleTime:6*3600e3,gcTime:24*3600e3}})}
  throw e}
}
const textOf=r=>{const out=[];const walk=x=>{if(x==null)return;if(typeof x==='string')out.push(x);else if(Array.isArray(x))x.forEach(walk);else if(typeof x==='object')Object.values(x).forEach(walk)};
 walk(r&&r.payload!==undefined?r.payload:r&&r.content&&r.content.map(c=>c.text));return out.join('\n')};
function jsonIn(text,key){
 try{const j=JSON.parse(text);if(j&&j[key])return j}catch(e){}
 const i=text.indexOf('{'),k=text.lastIndexOf('}');if(i<0||k<=i)return null;
 try{const j=JSON.parse(text.slice(i,k+1));if(j&&j[key])return j}catch(e){}
 const m=text.indexOf('"'+key+'"');if(m<0)return null;const st=text.lastIndexOf('{',m);if(st<0)return null;
 try{const j=JSON.parse(text.slice(st,k+1));return j&&j[key]?j:null}catch(e){return null}
}
const netErr=e=>{const c=e&&e.code;
 return c==='server_not_connected'||c==='selection_required'?'Connect “Parallel Search” in claude.ai Settings → Connectors to search the internet from here.'
  :c==='needs_reauth'?'Reconnect “Parallel Search” in claude.ai Settings → Connectors.'
  :c==='not_in_manifest'?'Internet access is turned off for this page. You can allow it when the page asks, or in the connector settings.'
  :c==='approval_required'?'Searching the web needs your approval — click the button again and choose Allow.'
  :c==='blocked_by_policy'?'Your organization blocks this connector.'
  :c==='server_unavailable'||c==='rate_limited'?'The web search service is busy — try again in a moment.'
  :c==='not_granted'||c==='capability_disabled'||c==='capability_removed'?'Internet access isn’t available in this view.'
  :c==='tool_error'?'The web search reported a problem: '+String(e.message||'').slice(0,160):'The web search didn’t work this time.'};
// sites that aren't answering: how many times in a row, and until when they're left out
const NET_WAIT=10,NET_REST=12e4,netQuiet=new Map();
/* the answers of several sites, as Promise.allSettled gives them. With someone waiting for them (grace, in ms), once
   one of the first few (main) has books, the others get only that much longer: a slow one is left out */
function settleSoon(jobs,grace,main,has){
 if(!grace)return Promise.allSettled(jobs);
 const out=jobs.map(()=>({status:'rejected',reason:{code:'server_unavailable'}}));
 return new Promise(done=>{let left=jobs.length,t=0;const end=()=>{clearTimeout(t);done(out.slice())};
  jobs.forEach((p,i)=>Promise.resolve(p).then(value=>{out[i]={status:'fulfilled',value};if(!t&&i<main&&has(value))t=setTimeout(end,grace)},
   reason=>{out[i]={status:'rejected',reason}}).then(()=>{if(!--left)end()}))})}
// live book data: Open Library + Google Books, merged
async function webGet(url,objective,wait=NET_WAIT){
 // (Storytime's own desktop apps have one way out, their own server: asked once, and it says what went wrong)
 // A connection that drops (Open Library does that at times) is tried once more after a moment; a refusal isn't
 // A site that says nothing is given NET_WAIT seconds, not asked again at once, and after two of those in a row left out for two minutes
 if(window.__STORYTIME_STANDALONE){let host='';try{host=new URL(url).host}catch(e){}
  const q=netQuiet.get(host);if(q&&q.until>Date.now())throw {code:'server_unavailable',message:'HTTP 504'};
  for(let i=0;;i++)try{const r=await netCall('web_fetch',{url,objective,wait});netQuiet.delete(host);return r}
  catch(e){const m=String(e&&e.message||'');
   if(/HTTP 504/.test(m)){const n=(q?q.n:0)+1;netQuiet.set(host,{n,until:n>1?Date.now()+NET_REST:0});throw {code:'server_unavailable',message:m}}
   if(!i&&/HTTP 50[23]/.test(m)){await sleep(1200);continue}throw /HTTP 429/.test(m)?{code:'rate_limited',message:m}:e}}
 if(desk){try{const r=await curl([url],20000);if(r.code===0&&r.out)return {payload:r.out}}catch(e){}}
 return await netCall('web_fetch',{url,objective});
}
// an Open Library book has every edition's ISBN in one long list, in no order, so its first one is often a
// Polish or large-print edition. Asked for with these fields it also names the one edition that fits best (without the key it names none)
const OL_ED='key,editions,editions.key,editions.title,editions.isbn,editions.language,editions.publisher';
const olEdition=d=>((d&&d.editions&&d.editions.docs)||[])[0]||{};
const olISBNs=d=>(olEdition(d).isbn||d.isbn||[]).map(isbnOK).filter(Boolean);
/* is a find the book that was asked for? Sites write one title in many ways: "Sapiens" with "A Brief History of
   Humankind" as a subtitle, "The Final Empire" for "Mistborn: The Final Empire". 3: the same title; 2: the same without
   its series name or a note such as "(Hierarchy #1)"; 1: the same up to a subtitle only one of them has; 0: another
   book ("Mistborn: The Well of Ascension" isn't "Mistborn: The Final Empire", though both start the same) */
const titleWords=t=>nrm(String(t||'').replace(/[‘’'´`]/g,'')).replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/^(the|a|an) (?=.)/,'');
const titleParts=t=>{const m=/^(.+?)\s*(?:[:;]\s+|\s[–—-]\s+|\s*[([])(.+?)[)\]]?$/.exec(String(t||'').trim());return m?[titleWords(m[1]),titleWords(m[2])]:[titleWords(t),'']};
const TITLE_NOTE=/\d+$|^((?!graphic)\w+ ){0,3}(novel|novella|memoir|edition|unabridged)$|\b(book|volume|vol|part) (one|two|three|four|five|six|seven|eight|nine|ten)$/;
const fullTitle=f=>f.title+(f.subtitle?': '+f.subtitle:'');
function titleFit(f,title){
 const t=titleWords(title),ft=titleWords(f.title);if(!t||!ft)return 0;
 if(t===ft||t===titleWords(fullTitle(f)))return 3;
 const [h,x]=titleParts(title),[fh,fx]=titleParts(fullTitle(f)),note=s=>!s||TITLE_NOTE.test(s);
 if((x.length>3&&x===ft)||(fx.length>3&&fx===t))return 2;
 if(h!==fh)return 0;
 return note(x)&&note(fx)?2:!x||!fx||note(x)||note(fx)?1:0;
}
// the title without its subtitle, series or note, to ask again when the whole of it finds nothing
const titleHead=t=>{const m=/^(.+?)\s*(?:[:;]\s|[([])/.exec(String(t||'').trim());return m&&titleWords(m[1]).length>2?m[1]:''};
// the best match online for a book: by its ISBN, then its title and author
async function bestFind({title,author,isbn},kind,grace){
 const a=splitAuthors(author||'')[0]||'',by=x=>!a||!x.author||splitAuthors(x.author).some(y=>entKey(y)===entKey(a));
 const pick=list=>{let best=null,top=0;for(const x of list){const k=by(x)?titleFit(x,title):0;if(k>top){top=k;best=x}}return best};
 if(isbn){let list=[];try{list=await netFind('isbn:'+isbn,kind,grace)}catch(e){if(!title)throw e}
  const f=list.find(x=>x.isbn===isbn)||(title?pick(list):null);if(f)return f}
 if(!title)return null;
 for(const t of [title,titleHead(title)]){if(!t)continue;
  const f=pick(await netFind([t.replace(/[:;()[\]]/g,' '),a].filter(Boolean).join(' '),kind,grace));if(f)return f}
 return null;
}
/* ---------- new books: details filled in automatically ----------
   Open Library + Google Books (directly in the desktop app, else through Parallel), else Claude's knowledge.
   Only blank fields are filled; in the desktop app a cover is downloaded too. */
const metaTried=new Set();let metaRun=false,metaTimer=0,metaLog=[];
// background lookups wait while a book or comic is open: reading comes first
const notWhileReading=async()=>{while(typeof RD!=='undefined'&&RD.open)await new Promise(r=>setTimeout(r,3000))};
function autoMeta(){clearTimeout(metaTimer);metaTimer=setTimeout(runMeta,700)}
async function lookupMeta(b){
 const isbn=isbnOK(b.isbn||'');
 if(desk||mcpNS){
  let f=null;try{f=await bestFind({title:b.title,author:b.author,isbn},bookKind(b))}catch(e){if(!sampleOK)throw e}
  if(f)return {...f,src:f.src.join(' + ')};
 }
 if(sampleOK){const s=await claude.use('sample');if(!s)return null;
  const p=`Give catalog details for the book "${b.title}"${b.author?` by ${b.author}`:''}${isbn?` (ISBN ${isbn})`:''}. Answer with JSON only: {"known":boolean,"author":string,"year":number (first published),"pages":number (typical English edition),"publisher":string (original English-language publisher),"isbn":string (a real ISBN-13 only if sure, else ""),"genre":string (one or two words, e.g. "Science fiction")}. Use 0 or "" for anything you are not confident about; set known false if you don't recognise this book.`;
  const r=typeof s.json==='function'?await s.json(p,{modelTier:'quick'}):JSON.parse((t=>t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))((await s(p,{modelTier:'quick'})).text));
  if(r&&r.known!==false)return {author:strip(r.author||''),year:yr(r.year),pages:num(r.pages)||null,publisher:strip(r.publisher||''),isbn:isbnOK(r.isbn||'')||'',genre:strip(r.genre||'').slice(0,60),src:'Claude'};
 }
 return null;
}
// the open book card picks new details up in its blank fields, so saving it doesn't put the blanks back
function formPickUp(id,b){
 if(editing!==id||!$('m').classList.contains('on'))return;
 for(const k of ['author','isbn','year','pages','publisher','genre','series','seriesN','narrator','desc'])if(!$(k).value.trim()&&b[k]!=null&&b[k]!=='')$(k).value=b[k];
 if(!editMoods.length&&(b.moods||[]).length){editMoods=[...b.moods];drawMoods()}
 if(!$('mins').value.trim()&&b.mins)$('mins').value=hmc(b.mins);
 if(!editCover&&b.cover){editCover=b.cover;drawCoverPrev()}
 syncProg();descMoveShow();
}
async function runMeta(){
 if(metaRun||!canEdit||!booted)return;
 if(!(desk||mcpNS||sampleOK)){return}
 metaRun=true;
 try{for(let i=0;i<200;i++){
  await notWhileReading();
  // Open Library knows the most: while it isn't answering, new books wait for it rather than go without
  if((netQuiet.get('openlibrary.org')||{}).until>Date.now()){setTimeout(autoMeta,NET_REST);break}
  const next=[...books.entries()].find(([id,b])=>b.meta==='pending'&&!metaTried.has(id));if(!next)break;
  const [id]=next;metaTried.add(id);
  let f=null;
  try{f=await lookupMeta(books.get(id))}catch(e){if(e&&e.code==='rate_limited'){metaTried.delete(id);setTimeout(autoMeta,90e3);break}continue} // other failures: try again next visit
  // the cover first: it can take a while, and the book may be changed meanwhile (marked as reading, rated),
  // so what's saved starts from the book as it is after that
  let b=books.get(id),cover='';if(!b||b.meta!=='pending')continue;
  if(desk&&assets&&!coverOf(b)){try{const c=await foundCover(f)||await findCover({...b,author:b.author||f&&f.author||'',isbn:b.isbn||f&&f.isbn||''});if(c)cover=(await assets.upload(await toCoverBlob(c.blob),{type:'image/jpeg'})).id}catch(e){}
   b=books.get(id);if(!b||b.meta!=='pending')continue}
  const nb={...b,meta:'done'},got=[];
  if(f){for(const [k,l] of [['author','author'],['isbn','ISBN'],['year','year'],['pages','pages'],['publisher','publisher'],['genre','genre'],['narrator','narrator']])if(f[k]&&!nb[k]){nb[k]=f[k];got.push(l)}
   if(f.description&&!nb.desc){nb.desc=f.description;got.push('description')}
   if(f.series&&!nb.series){nb.series=f.series;if(f.seriesN!=null&&nb.seriesN==null)nb.seriesN=f.seriesN;got.push('series')}
   if(f.mins&&!nb.mins&&bookKind(nb)==='audio'){nb.mins=f.mins;got.push('length')}
   if((f.moods||[]).length&&!(nb.moods||[]).length){nb.moods=f.moods;got.push('moods')}}
  if(cover&&!coverOf(nb)){nb.cover=cover;got.push('cover')}
  try{await put(id,clean(nb))}catch(e){break}
  formPickUp(id,nb);
  metaLog.push({t:b.title,n:got.length,src:f&&f.src||''});
  await new Promise(r=>setTimeout(r,db?500:150));
 }}finally{
  metaRun=false;
  if(metaLog.length){const L=metaLog;metaLog=[];const filled=L.filter(x=>x.n);
   if(L.length===1)quietToast(filled.length?`Filled in ${L[0].n} detail${L[0].n>1?'s':''} for “${L[0].t}” from ${L[0].src||'the web'}.`:`Couldn’t find more details for “${L[0].t}”.`);
   else quietToast(`Filled in details for ${filled.length} of ${L.length} new books.`)}
 }
}
/* ---------- genres for books already in the library ----------
   Runs once by itself for books with no genre; More → Fill in missing genres runs it again. */
let genreRun=false;
async function fillGenres(manual){
 if(genreRun||!canEdit||!booted)return;
 const todo=[...books.entries()].filter(([id,b])=>b.title&&!String(b.genre||'').trim()&&b.meta!=='pending'&&(manual||!b.gq));
 if(!todo.length){if(manual)toast('Every book already has a genre.');return}
 const s=sampleOK?await claude.use('sample'):null;
 if(!s&&!desk&&!mcpNS){if(manual)toast('Looking up genres needs Claude or the Parallel connector.');return}
 genreRun=true;$('genreBtn').disabled=true;let n=0,done=0,stop='';
 const known=[...new Set([...books.values()].map(b=>String(b.genre||'').trim()).filter(Boolean))].sort();
 if(manual||todo.length>2)(manual?toast:quietToast)(`Looking up genres for ${todo.length} book${todo.length>1?'s':''}…`);
 try{for(let i=0;i<todo.length;i+=40){await notWhileReading();
  const chunk=todo.slice(i,i+40),got=new Map();
  if(s){
   const p=`Give the main genre of each book below. Pick exactly one from this list: ${GENRES.join(', ')}. Use "" for a book you don't recognise and can't place from its title and author.
${chunk.map(([id,b],j)=>`${j}: ${b.title}${b.author?' — '+b.author:''}${b.year?' ('+b.year+')':''}`).join('\n')}
Answer with JSON only: {"genres":[{"i":number,"genre":string}]}`;
   try{const r=typeof s.json==='function'?await s.json(p,{modelTier:'quick'}):JSON.parse((t=>t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))((await s(p,{modelTier:'quick'})).text));
    for(const x of (r&&r.genres)||[]){const g=strip(x&&x.genre||'').slice(0,60);if(g&&chunk[+x.i])got.set(chunk[+x.i][0],g[0].toUpperCase()+g.slice(1))}}
   catch(e){if(e&&e.code==='rate_limited'){stop='Claude is busy — the rest will be looked up next time.';break}continue}
  }else{
   for(const [id,b] of chunk){try{const f=await lookupMeta(b);if(f&&f.genre)got.set(id,f.genre)}catch(e){if(e&&e.code==='rate_limited'){stop='The web search is busy — the rest will be looked up next time.';break}}}
  }
  for(const [id] of chunk){const cur=books.get(id);if(!cur||String(cur.genre||'').trim())continue;const g=got.get(id)||'';
   if(!g&&!s&&!got.size)continue; // nothing came back at all: leave it to try again
   try{await put(id,clean({...cur,genre:g,gq:1}))}catch(e){stop='Couldn’t save — try again later.';break}
   done++;if(g)n++;if(db)await new Promise(r=>setTimeout(r,60))}
  if(stop)break;
 }}finally{genreRun=false;$('genreBtn').disabled=false}
 if(manual||todo.length>2||n)(manual?toast:quietToast)(stop||(n?`Added a genre to ${n} of ${todo.length} book${todo.length>1?'s':''}.`+(done>n?` ${done-n} couldn’t be placed.`:''):'Couldn’t find genres for those books.'));
}
$('genreBtn').onclick=()=>fillGenres(true);
const NET_GRACE=2500; // someone is watching: what the first site found, and what the others add soon after
async function netFind(q,kind,grace){
 const enc=encodeURIComponent(q),asked=/^isbn:/i.test(q)?isbnOK(q.slice(5)):null; // asked for by ISBN: that's the edition it is
 const olURL=`https://openlibrary.org/search.json?q=${enc}&limit=8&fields=title,subtitle,author_name,first_publish_year,number_of_pages_median,subject,${OL_ED}`;
 const gbURL=`https://www.googleapis.com/books/v1/volumes?q=${enc}&maxResults=8&printType=books&fields=items(volumeInfo(title,subtitle,authors,publishedDate,pageCount,publisher,categories,description,industryIdentifiers,infoLink))`;
 const obj=`Return the raw JSON response for this book search: ${q}`;
 // Apple Books, Hardcover and (for audiobooks, asked first) Audible, alongside: see 15b-sources.js
 const more=moreSources(q,kind),audibleFirst=kind==='audio'&&more.length>0;
 const [ol,gb,...extra]=await settleSoon([webGet(olURL,obj),webGet(gbURL,obj),...more],grace,2,r=>/"(title|volumeInfo)"/.test(textOf(r)));
 if(ol.status==='rejected'&&gb.status==='rejected'&&!extra.some(x=>x.status==='fulfilled'&&x.value.length))throw ol.reason;
 const list=[],texts=[];
 if(audibleFirst&&extra[0].status==='fulfilled')for(const f of extra[0].value)mergeFound(list,f);
 if(ol.status==='fulfilled'){const t=textOf(ol.value);texts.push(t);const j=jsonIn(t,'docs');
  for(const d of (j&&j.docs)||[]){const isbns=asked?[asked]:olISBNs(d);
   mergeFound(list,{title:strip(d.title),subtitle:strip(d.subtitle||''),author:(d.author_name||[]).slice(0,3).join(', '),year:yr(d.first_publish_year),pages:num(d.number_of_pages_median)||null,
    isbn:isbns.find(x=>x.length===13)||isbns[0]||'',publisher:strip((olEdition(d).publisher||d.publisher||[])[0]||''),genre:genreFrom((d.subject||[]).slice(0,6)),description:'',
    src:['Open Library'],links:[['Open Library',d.key?'https://openlibrary.org'+d.key:'']]})}}
 if(gb.status==='fulfilled'){const t=textOf(gb.value);texts.push(t);const j=jsonIn(t,'items');
  for(const it of (j&&j.items)||[]){const v=it.volumeInfo||{},ids=asked?[asked]:(v.industryIdentifiers||[]).map(x=>isbnOK(x.identifier)).filter(Boolean);
   mergeFound(list,{title:strip(v.title),subtitle:strip(v.subtitle||''),author:(v.authors||[]).slice(0,3).join(', '),year:yearOf(v.publishedDate),pages:num(v.pageCount)||null,isbn:ids.find(x=>x.length===13)||ids[0]||'',
    publisher:strip(v.publisher||''),genre:genreFrom(v.categories||[]),description:strip(v.description||'').slice(0,4000),src:['Google Books'],links:[['Google Books',String(v.infoLink||'').replace(/^http:/,'https:')]]})}}
 extra.forEach((x,i)=>{if(x.status==='fulfilled'&&!(audibleFirst&&i===0))for(const f of x.value)mergeFound(list,f)});
 // the fetch tool may hand back page text rather than raw JSON: let Claude read it
 if(!list.length&&texts.join('').trim()&&sampleOK){const s=await claude.use('sample');if(s){
  const p=`These are web search results for books matching "${q}". Extract the books listed. Answer with JSON only: {"books":[{"title":string,"author":string,"year":number,"pages":number,"publisher":string,"isbn":string,"genre":string,"description":string}]} (at most 8; 0 or "" when the text doesn't say).\n\n${texts.join('\n\n').slice(0,14000)}`;
  try{const r=typeof s.json==='function'?await s.json(p,{modelTier:'quick'}):JSON.parse((t=>t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))((await s(p,{modelTier:'quick'})).text));
   for(const b of (r&&r.books)||[])if(b&&b.title)list.push({title:strip(b.title),author:strip(b.author),year:yr(b.year),pages:num(b.pages)||null,publisher:strip(b.publisher),isbn:isbnOK(b.isbn||'')||'',genre:strip(b.genre).slice(0,60),description:strip(b.description).slice(0,400),src:['Open Library / Google Books']})}catch(e){}}}
 return list.filter(f=>f.title).slice(0,10);
}
function netSection(q){
 if(!mcpNS)return `<div class="netbox"><b>Search the internet from here</b>Connect the free <b>Parallel Search</b> connector in claude.ai Settings → Connectors, then reload this page. Your library can then pull live book details from Open Library and Google Books.</div>`;
 if(net.q===q&&net.busy)return '<p class="hint">Searching Open Library and Google Books…</p>';
 if(net.q===q&&net.err)return `<div class="netbox">${esc(net.err)}</div><p><button type="button" class="pri" id="sNet">Try again</button></p>`;
 if(net.q===q&&net.list)return net.list.length?net.list.map((f,i)=>renderFound(f,i,'net')).join(''):'<p class="hint">Nothing found online for that. Try fewer words, or the title and author.</p>';
 return `<p><button type="button" class="pri" id="sNet">Search online for “${esc(q.length>60?q.slice(0,60)+'…':q)}”</button> <span class="hint">Books and authors from Open Library + Google Books, live</span></p>`;
}
async function netFindUI(){
 const q=$('sIn').value.trim();if(!q)return;net={q,list:null,busy:true,err:''};anet={q,list:null,busy:true};runSearch();
 const again=()=>{if($('srch').classList.contains('on')&&$('sIn').value.trim()===q)runSearch()};
 netAuthors(q).then(list=>{anet={q,list,busy:false}},()=>{anet={q,list:[],busy:false}}).then(again);
 try{net={q,list:await netFind(q,'',NET_GRACE),busy:false,err:''}}catch(e){net={q,list:null,busy:false,err:netErr(e)}}
 again();
}
// authors anywhere, from Open Library's author index: name, life years, best-known book, how many works
let anet={q:'',list:null,busy:false};
async function netAuthors(q){
 const words=nrm(q).split(/\s+/).filter(w=>w.length>1);
 const nameFits=n=>{const x=nrm(n);return words.length&&words.every(w=>x.includes(w))};
 const olURL=`https://openlibrary.org/search/authors.json?q=${encodeURIComponent(q)}&limit=12`;
 const [ol,gb]=await Promise.allSettled([netCall('web_fetch',{url:olURL,wait:NET_WAIT,objective:`Return the raw JSON list of authors matching "${q}"`}),gbAuthorBooks(q)]);
 const out=new Map();
 const keyOf=n=>{const p=nameParts(n);return p?p.first+'|'+p.last:entKey(n)};
 if(ol.status==='fulfilled'){const j=jsonIn(textOf(ol.value),'docs');
  for(const d of (j&&j.docs)||[]){if(!d||!d.name)continue;
   // authors with no works counted are kept only when their name really is what was typed
   if(!(d.work_count>0)&&!nameFits(d.name))continue;
   const k=keyOf(d.name);if(out.has(k))continue;
   out.set(k,{name:strip(d.name),born:String(d.birth_date||'').match(/\d{4}/)?.[0]||'',died:String(d.death_date||'').match(/\d{4}/)?.[0]||'',
    top:strip(d.top_work||''),works:d.work_count||0,subjects:(d.top_subjects||[]).slice(0,3).map(strip).filter(Boolean),src:['Open Library']})}}
 if(gb.status==='fulfilled'){
  const by=new Map();
  for(const v of gb.value)for(const a of v.authors||[]){if(!nameFits(a))continue;const k=keyOf(a);const g=by.get(k)||{name:strip(a),books:[]};g.books.push(v);by.set(k,g)}
  for(const [k,g] of by){const titles=[...new Set(g.books.map(v=>normT(v.title)))],ys=g.books.map(v=>yearOf(v.publishedDate)).filter(Boolean).sort();
   const cats=[...new Set(g.books.flatMap(v=>v.categories||[]).map(strip))].slice(0,3);
   GB_AUTH.set(entKey(g.name),g.books);
   const cur=out.get(k);
   if(cur){cur.src.push('Google Books');if(!cur.top)cur.top=strip(g.books[0].title);if(!cur.subjects.length)cur.subjects=cats;cur.works=Math.max(cur.works,titles.length)}
   else out.set(k,{name:g.name,born:'',died:'',top:strip(g.books[0].title),works:titles.length,subjects:cats,src:['Google Books'],
    span:ys.length?(ys[0]===ys[ys.length-1]?String(ys[0]):`${ys[0]}–${ys[ys.length-1]}`):''})}
 }
 if(ol.status==='rejected'&&gb.status==='rejected')throw ol.reason;
 // nobody with that exact spelling: look for names that are close to it ("Rucchio" → "Ruocchio")
 if(![...out.values()].some(a=>nameFits(a.name))&&words.length){
  const near=await nearAuthors(q);
  if(near.length)return near;
 }
 // closest names first, then the most prolific
 return [...out.values()].sort((a,b)=>(nameFits(b.name)-nameFits(a.name))||b.works-a.works).slice(0,6);
}
// how alike two names are, 0–1 (edit distance over the longer name)
function nameSim(a,b){a=nrm(a);b=nrm(b);if(!a||!b)return 0;const m=a.length,n=b.length;let prev=[...Array(n+1).keys()];
 for(let i=1;i<=m;i++){const cur=[i];for(let j=1;j<=n;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=cur}
 return 1-prev[n]/Math.max(m,n)}
// a misspelt name: ask both sites more loosely, then keep the names that look like what was typed
async function nearAuthors(q){
 const ws=nrm(q).split(/\s+/).filter(Boolean),last=ws[ws.length-1],first=ws.slice(0,-1).join(' ');
 const olq=[`${first} ${last.slice(0,2)}*`.trim(),`${last}~`,`${first} ${last}~`.trim()].filter((x,i,a)=>x&&a.indexOf(x)===i);
 const reqs=olq.map(x=>netCall('web_fetch',{url:`https://openlibrary.org/search/authors.json?q=${encodeURIComponent(x)}&limit=40`,wait:NET_WAIT,objective:`Return the raw JSON list of authors matching "${x}"`}));
 reqs.push(webGet(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=30&printType=books&fields=items(volumeInfo(title,authors,publishedDate,categories))`,`Return the raw JSON book search results for ${q}`));
 const res=await Promise.allSettled(reqs),cand=new Map();
 const add=(name,extra)=>{const sim=nameSim(name,q);if(sim<0.72)return;const k=entKey(name),c=cand.get(k);
  if(!c||sim>c.sim||(sim===c.sim&&(extra.works||0)>(c.works||0)))cand.set(k,{...(c||{}),...extra,name:strip(name),sim,guess:true})};
 res.forEach((r,i)=>{if(r.status!=='fulfilled')return;const t=textOf(r.value);
  if(i<olq.length){const j=jsonIn(t,'docs');for(const d of (j&&j.docs)||[])if(d&&d.name&&d.work_count>0)add(d.name,{born:String(d.birth_date||'').match(/\d{4}/)?.[0]||'',died:String(d.death_date||'').match(/\d{4}/)?.[0]||'',top:strip(d.top_work||''),works:d.work_count||0,subjects:(d.top_subjects||[]).slice(0,3).map(strip).filter(Boolean),src:['Open Library']})}
  else{const j=jsonIn(t,'items');const by=new Map();for(const it of (j&&j.items)||[]){const v=it.volumeInfo||{};for(const a of v.authors||[]){const g=by.get(a)||[];g.push(v);by.set(a,g)}}
   for(const [a,vs] of by){const ys=vs.map(v=>yearOf(v.publishedDate)).filter(Boolean).sort();
    add(a,{born:'',died:'',top:strip(vs[0].title),works:new Set(vs.map(v=>normT(v.title))).size,subjects:[...new Set(vs.flatMap(v=>v.categories||[]))].slice(0,3).map(strip),src:['Google Books'],span:ys.length?(ys[0]===ys[ys.length-1]?String(ys[0]):`${ys[0]}–${ys[ys.length-1]}`):''})}}});
 let list=[...cand.values()].sort((a,b)=>b.sim-a.sim||(b.works||0)-(a.works||0)).slice(0,4);
 // still nothing, and Claude is here: ask it for the author the reader most likely means
 if(!list.length&&sampleOK){try{const s=await claude.use('sample');
  const r=s&&await quickJSON(s,`A reader typed "${q}" into a book app's author search, possibly misspelt. Which published book author do they most likely mean? Answer with JSON only: {"name":string (correct full spelling, or "" if you have no confident guess),"knownFor":string (their best-known book)}`);
  if(r&&r.name&&nameSim(r.name,q)>=0.5)list=[{name:strip(r.name),born:'',died:'',top:strip(r.knownFor||''),works:0,subjects:[],src:['Claude'],guess:true}];
 }catch(e){}}
 return list;
}
function authorNetHTML(q){
 if(anet.q!==q)return '';
 if(anet.busy)return '<p class="hint">Looking for authors…</p>';
 // nobody found under that name: still offer to look them up as an author
 if(!anet.list||!anet.list.length)return /^[\p{L}][\p{L}.'\- ]{2,60}$/u.test(q)&&q.trim().includes(' ')?`<h4><span>Authors</span></h4><button type="button" class="sr" data-nauth="-1">${avHTML('authors',{key:entKey(q),name:q}).replace('class="av','style="width:40px;height:40px;font-size:15px" class="av')}<div><div class="t">${esc(q)}</div><div class="a">No author by this name on Open Library or Google Books. Try looking up their books anyway.</div></div><div class="side"><span class="lnk">Look up as an author →</span></div></button>`:'';
 const idx=entIndex('authors');
 return `<h4><span>${anet.list[0].guess?'Did you mean…':'Authors · '+anet.list.length}</span><span>Open Library + Google Books</span></h4>`+anet.list.map((a,i)=>{const k=entKey(a.name),e=idx.get(k);
  const life=a.born?`${a.born}–${a.died||''}`:a.span?`Books ${a.span}`:'';
  return `<button type="button" class="sr" data-nauth="${i}">${avHTML('authors',{key:k,name:a.name,rec:e&&e.rec}).replace('class="av','style="width:40px;height:40px;font-size:15px" class="av')}<div><div class="t">${esc(a.name)}</div>
   <div class="a">${esc([life,a.top?'Best known for '+a.top:''].filter(Boolean).join(' · '))}</div>${a.subjects.length?`<div class="snip">${esc(a.subjects.join(' · '))}</div>`:''}</div>
   <div class="side">${a.works?`<span>${a.works.toLocaleString()} work${a.works===1?'':'s'}</span>`:''}${e&&e.books.length?`<span class="pill read">${e.books.length} in your library</span>`:''}<span class="lnk">See their works →</span></div></button>`}).join('');
}
// open an author's page from search: their details and full bibliography, whether or not you own their books
function openAuthorFromSearch(name,a){
 const k=entKey(name),idx=entIndex('authors'),e=idx.get(k);
 closeSearch();openEnt('authors',e?e.key:null,name);
 // what Open Library already told us goes into any blank fields straight away
 if(a)for(const [f,v] of [['born',a.born],['died',a.died],['known',a.top]]){const el=$('ef-'+f);if(el&&v&&!el.value.trim())el.value=v}
 const rec=ENT.authors.map.get(k);
 if(!(rec&&rec.works)&&(sampleOK||mcpNS))lookupWorks(k,name);
 if(canEdit&&!(rec&&rec.infoAt)&&!$('entAI').hidden)$('entAI').click();
}
// fill a book's missing details from the web
async function netFillBook(){
 const t=$('title').value.trim(),a=$('author').value.trim(),isbn=$('isbn').value.trim(),kind=$('format').value==='Audiobook'?'audio':$('format').value==='Comic'?'comic':'book';
 if(!t&&!isbnOK(isbn)){$('webMsg').textContent='Type a title or ISBN first.';return}
 $('webMsg').textContent='Looking it up online…';$('netFill').disabled=true;const no=editNo; // (closed, or another book opened, before the answer came: it's not for that one)
 try{const f=await bestFind({title:t,author:a,isbn:isbnOK(isbn)},kind,NET_GRACE);if(no!==editNo)return;
  if(!f){$('webMsg').textContent='Couldn’t find a confident match online. Check the title and author.';return}
  let n=0;for(const [k,v] of [['title',f.title],['author',f.author],['isbn',f.isbn],['year',f.year],['pages',f.pages],['publisher',f.publisher],['genre',f.genre],['desc',f.description],['series',f.series],['seriesN',f.series?f.seriesN:null],['narrator',f.narrator]])
   if(v!=null&&v!==''&&!$(k).value.trim()){$(k).value=String(v);n++}
  syncProg();if(!editCover)drawCoverPrev();
  // and the cover, when there isn't one yet
  if(desk&&assets&&!editCover){const c=await foundCover(f).catch(()=>null);if(c&&no===editNo&&await uploadCover(c.blob,$('cvMsg')))n++}
  if(no!==editNo)return;
  $('webMsg').textContent=n?`Filled ${n} detail${n>1?'s':''} from ${f.src.join(' + ')}. Check them before saving.`:`Found it on ${f.src.join(' + ')} — nothing missing to fill.`;
 }catch(e){if(no===editNo)$('webMsg').textContent=netErr(e)}
 finally{$('netFill').disabled=false}
}

// ---- find books beyond your library
let found2={q:'',list:null,busy:false,err:''};
function findSection(q){
 const enc=encodeURIComponent(q);
 const links=[['Open Library',`https://openlibrary.org/search?q=${enc}`],['Google Books',`https://www.google.com/search?tbm=bks&q=${enc}`],['Goodreads',`https://www.goodreads.com/search?q=${enc}`],
  ['StoryGraph',`https://app.thestorygraph.com/browse?search_term=${enc}`],['Amazon',`https://www.amazon.com/s?i=stripbooks&k=${enc}`]];
 let h=`<div class="sfind">`+authorNetHTML(q)+`<h4><span>Find books · not just yours</span></h4>`;
 h+=netSection(q);
 if(sampleOK){
  if(found2.q===q&&found2.busy)h+='<p class="hint">Claude is looking it up…</p>';
  else if(found2.q===q&&found2.list)h+=found2.list.length?found2.list.map(renderFound).join('')+`<p class="shint">Details come from Claude’s knowledge of published books, not a live website — check anything important against the links below.</p>`:'<p class="hint">Claude didn’t recognise a book for that. Try the sites below.</p>';
  else h+=`<p><button type="button" class="${mcpNS?'':'pri'}" id="sFind">${mcpNS?'Or ask Claude':'Look up'} “${esc(q.length>60?q.slice(0,60)+'…':q)}”${mcpNS?'':' with Claude'}</button></p>`;
  if(found2.q===q&&found2.err)h+=`<p class="hint">${esc(found2.err)}</p>`;
 }
 h+=`<div class="slinks"><span class="hint">Search the web:</span>${links.map(([n,u])=>`<a href="${esc(u)}" target="_blank" rel="noopener">${n} ↗</a>`).join('')}</div>
  <p class="shint">Found it on one of those sites? Click your <b>Grab book info</b> bookmark there, then use “Add a book → Get details from a web page” to bring in its details${canEdit?' — <button type="button" class="lnk" id="sFromWeb">start that now</button>':''}.</p></div>`;
 return h;
}
var libTitles=memoB(function(){const m=new Map();for(const [id,b] of books){const k=normT(b.title);if(!m.has(k))m.set(k,[]);m.get(k).push([id,b])}return m});
function inLibrary(f){const t=normT(f.title),ak=splitAuthors(f.author).map(entKey);for(const [id,b] of libTitles().get(t)||[])if((!ak.length||splitAuthors(b.author).some(a=>ak.includes(entKey(a)))))return id;return null}
function renderFound(f,i,set='ai'){
 const have=inLibrary(f),meta=[f.year,f.pages?f.pages+' pages':'',f.publisher,f.genre,f.series?f.series+((f.seriesNumber??f.seriesN)!=null?' #'+(f.seriesNumber??f.seriesN):''):'',f.isbn?'ISBN '+f.isbn:''].filter(Boolean).join(' · ');
 const ol=f.isbn?`https://openlibrary.org/isbn/${encodeURIComponent(f.isbn)}`:`https://openlibrary.org/search?q=${encodeURIComponent(f.title+' '+f.author)}`;
 return `<div class="fr" data-f="${i}" data-set="${set}">${coverHTML(f)}<div><div class="t">${esc(f.title)}</div><div class="a">${esc(f.author)}</div>${meta?`<div class="meta">${esc(meta)}</div>`:''}${f.description?`<div class="desc">${esc(f.description.length>320?f.description.slice(0,320)+'…':f.description)}</div>`:''}
  <div class="meta" style="margin-top:4px">${f.src?`<span class="live">Live · ${esc(f.src.join(' + '))}</span> `:''}${(f.links||[[ 'Open Library',ol]]).filter(([,u])=>/^https:\/\//.test(u)).map(([n,u])=>`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join(' ')}</div></div>
  <div class="ops">${have?`<span class="have">In your library</span><button type="button" data-fopen="${esc(have)}">Open</button>`:canEdit?'<button type="button" class="pri" data-fadd="tbr">+ TBR</button><button type="button" data-fadd="interested">+ Interested</button><button type="button" data-fadd="unread">+ On my shelf</button><button type="button" data-fadd="read">I’ve read it</button>':''}</div></div>`;
}
async function findBooks(){
 const s=await claude.use('sample');if(!s)return;const q=$('sIn').value.trim();if(!q)return;
 found2={q,list:null,busy:true,err:''};runSearch();
 const prompt=`Someone is searching for books with: "${q}". It may be a title, an author, a series, a topic or a description of a book.
Return the published books that best match (at most 8, best match first). Only include books you are confident really exist, with accurate details.
Answer with JSON only: {"books":[{"title":string,"author":string,"year":number (first published),"pages":number (typical print edition, 0 if unsure),"publisher":string (original or main English-language publisher),"isbn":string (ISBN-13 of a common edition, "" if unsure),"genre":string (one or two words),"series":string,"seriesNumber":number,"description":string (one sentence, no spoilers)}]}`;
 try{let r;if(typeof s.json==='function')r=await s.json(prompt,{modelTier:'default'});else{const t=(await s(prompt,{modelTier:'default'})).text;r=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}
  const list=(Array.isArray(r&&r.books)?r.books:[]).filter(b=>b&&b.title).slice(0,8).map(b=>({title:strip(b.title).slice(0,300),author:strip(b.author).slice(0,200),year:yr(b.year),pages:num(b.pages)||null,
   publisher:strip(b.publisher).slice(0,120),isbn:isbnOK(b.isbn||'')||'',genre:strip(b.genre).slice(0,60),series:strip(b.series).slice(0,80),seriesNumber:Number(b.seriesNumber)>0?Number(b.seriesNumber):null,description:strip(b.description).slice(0,400)}));
  found2={q,list,busy:false,err:''};
 }catch(err){found2={q,list:null,busy:false,err:err&&err.code==='rate_limited'?'Too many lookups — wait a minute.':'The lookup didn’t work this time.'}}
 if($('srch').classList.contains('on')&&$('sIn').value.trim()===q)runSearch();
}

async function askClaude(){
 const s=await claude.use('sample');if(!s)return;const q=$('sIn').value.trim();if(!q)return;
 const btn=$('sAsk');btn.disabled=true;$('sAns').innerHTML='<p class="hint">Reading your catalog…</p>';
 const rows=[...books.entries()].slice(0,700).map(([id,b])=>[id,b.title,b.author,b.status,b.rating||'',b.pages||'',b.genre||'',b.year||'',b.started||'',b.finished||'',b.format||'',b.lentTo||'',(b.thoughts||[]).length].join(' | '));
 const prompt=`You answer questions about the user's personal book catalog. Today is ${today()}.
Columns: id | title | author | status | rating (0-5, quarter stars; blank = unrated) | pages | genre | year published | started | finished | format | lent to | number of thoughts
${rows.join('\n')}

Question: ${q}

Answer from the catalog only. Answer with JSON only: {"answer": string (1-3 sentences, plain text), "ids": [ids of the books your answer refers to, most relevant first, at most 20]}.`;
 try{let r;if(typeof s.json==='function')r=await s.json(prompt,{modelTier:'default'});else{const t=(await s(prompt,{modelTier:'default'})).text;r=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}
  const ids=(Array.isArray(r&&r.ids)?r.ids:[]).map(String).filter(id=>books.has(id)).slice(0,20);
  const box=$('sAns');box.innerHTML='';const p=document.createElement('p');p.className='ans';p.textContent=String(r&&r.answer||'Claude didn’t find an answer in your catalog.');box.append(p);
  if(ids.length)box.insertAdjacentHTML('beforeend',ids.map(id=>{const b={id,...books.get(id)};return `<button type="button" class="sr" data-book="${esc(id)}">${coverHTML(b)}<div><div class="t">${esc(b.title)}</div><div class="a">${esc(b.author)}</div></div><div class="side"><span class="pill ${esc(b.status)}">${esc(STATUS[b.status])}</span></div></button>`}).join(''));
 }catch(err){$('sAns').innerHTML=`<p class="hint">${err&&err.code==='rate_limited'?'Too many questions — wait a minute.':'Claude couldn’t answer that just now.'}</p>`}
 finally{if($('sAsk'))btn.disabled=false}
}

