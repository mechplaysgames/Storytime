/* ---------- details from other sites ---------- */
// Bookmarklet: runs on the book's page, copies its structured data + text for pasting here.
const BM=`(async()=>{const q=s=>[...document.querySelectorAll(s)];const o={_grab:1,url:location.href,title:document.title,`+
 `ld:q('script[type="application/ld+json"]').map(s=>s.textContent).slice(0,12),`+
 `meta:Object.fromEntries(q('meta[property],meta[name],meta[itemprop]').map(m=>[m.getAttribute('property')||m.getAttribute('name')||m.getAttribute('itemprop'),m.content]).filter(x=>x[0]&&x[1])),`+
 `text:(String(getSelection())||document.body.innerText).slice(0,15000)};`+
 `const el=document.querySelector('#landingImage,#imgBlkFront,#ebooksImgBlkFront,.BookCover__image img,img.ResponsiveImage,img[itemprop=image],.cover img,.bookcover img');`+
 `let im=el&&(el.getAttribute('data-old-hires')||el.currentSrc||el.src)||(document.querySelector('meta[property="og:image"],meta[name="og:image"]')||{}).content||'';`+
 `if(im)try{const r=await Promise.race([fetch(im),new Promise((_,j)=>setTimeout(()=>j(0),4000))]);const bm=await createImageBitmap(await r.blob());`+
 `const k=Math.min(1,600/bm.height,400/bm.width),c=document.createElement('canvas');c.width=Math.round(bm.width*k);c.height=Math.round(bm.height*k);`+
 `c.getContext('2d').drawImage(bm,0,0,c.width,c.height);if(c.width>40)o.cover=c.toDataURL('image/jpeg',.85)}catch(e){o.coverMissed=1}`+
 `const s=JSON.stringify(o);`+
 `navigator.clipboard.writeText(s).then(()=>alert('Book info copied'+(o.cover?' (with cover)':'')+'. Paste it into Storytime.'),()=>prompt('Copy this, then paste it into Storytime:',s))})()`;
$('bm').setAttribute('href','javascript:'+BM);
$('bm').addEventListener('click',e=>{e.preventDefault();$('webState').textContent='Drag the button to your bookmarks bar, then click it on a book’s page.'});
$('bmCopy').onclick=async()=>{try{await navigator.clipboard.writeText('javascript:'+BM);$('webState').textContent='Bookmarklet code copied.'}catch(e){$('webText').value='javascript:'+BM;$('webText').select();$('webState').textContent='Select and copy the code in the box.'}};

const LABEL={title:'Title',author:'Author',isbn:'ISBN',year:'Year',pages:'Pages',publisher:'Publisher',genre:'Genre',desc:'Description'};
let pastedHTML='',found=null;
$('webText').addEventListener('paste',e=>{pastedHTML=e.clipboardData?.getData('text/html')||''});
$('webText').addEventListener('input',()=>{if(!$('webText').value)pastedHTML=''});

const strip=s=>String(s??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').replace(/\s+([.,;:!?])/g,'$1').trim();
const isbnOK=s=>{s=String(s).replace(/[^\dXx]/g,'').toUpperCase();
 if(s.length===13&&/^\d+$/.test(s))return [...s].reduce((t,d,i)=>t+(+d)*(i%2?3:1),0)%10===0?s:null;
 if(s.length===10&&/^\d{9}[\dX]$/.test(s))return [...s].reduce((t,d,i)=>t+(d==='X'?10:+d)*(10-i),0)%11===0?s:null;return null};
const yearOf=v=>{const m=String(v??'').match(/\b(1[4-9]\d\d|20\d\d)\b/);return m?+m[1]:null};
const nameOf=v=>Array.isArray(v)?v.map(nameOf).filter(Boolean).join(', '):(v&&typeof v==='object'?strip(v.name):strip(v));
function cleanTitle(t,author){
 t=strip(t).replace(/\s*[|–—-]\s*(Goodreads|Open Library|Google Books|Barnes\s*&\s*Noble|Bookshop\.org|Waterstones|Amazon[^|]*|StoryGraph|LibraryThing|Penguin[^|]*|HarperCollins[^|]*)\s*$/i,'');
 if(/amazon\./i.test(t)||/:\s*\d{10,13}\s*:/.test(t))t=t.split(/\s*:\s*/)[0];
 if(author)t=t.replace(new RegExp('\\s+by\\s+'+author.split(',')[0].replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'.*$','i'),'');
 return t.replace(/\s+by\s+[A-Z][^|]{2,60}$/,'').trim();
}
// 1. schema.org data (Goodreads, Google Books, many shops and publishers)
function fromLD(blocks){
 const nodes=[];const walk=x=>{if(!x||typeof x!=='object')return;if(Array.isArray(x))return x.forEach(walk);nodes.push(x);walk(x['@graph']);walk(x.workExample);walk(x.mainEntity)};
 blocks.forEach(t=>{try{walk(JSON.parse(t))}catch(e){}});
 const typ=n=>[].concat(n['@type']||[]).join(' ');
 const b=nodes.find(n=>/\bBook\b/.test(typ(n)))||nodes.find(n=>/Product|CreativeWork/.test(typ(n))&&(n.isbn||n.author));
 if(!b)return {};
 const ex=nodes.find(n=>n!==b&&/Book/.test(typ(n))&&(n.isbn||n.numberOfPages))||{};
 return {title:b.name||b.headline,author:nameOf(b.author||b.creator),isbn:isbnOK(b.isbn||ex.isbn||b.gtin13||b.gtin)||'',
  pages:b.numberOfPages||ex.numberOfPages,year:yearOf(b.datePublished||ex.datePublished||b.copyrightYear),
  publisher:nameOf(b.publisher||ex.publisher),genre:nameOf([].concat(b.genre||[])[0]||''),desc:strip(b.description).slice(0,4000)};
}
// 2. meta tags (Open Graph book:*, Google Books, Open Library)
function fromMeta(m){
 const g=(...k)=>{for(const x of k){if(m[x])return m[x]}return ''};
 const author=g('books:author','book:author','author','citation_author','dc.creator');
 return {title:g('og:title','twitter:title','citation_title','dc.title'),author:/^https?:/.test(author)?'':author,
  isbn:isbnOK(g('books:isbn','book:isbn','isbn','citation_isbn'))||'',pages:g('books:page_count','book:page_count'),
  year:yearOf(g('book:release_date','books:release_date','citation_publication_date','dc.date')),publisher:g('citation_publisher','dc.publisher'),
  desc:strip(g('og:description','description','twitter:description')).slice(0,4000)};
}
// 3. visible page text (Amazon product details, anything else)
function fromText(t){
 const o={};t=String(t||'');
 const cand=[...t.matchAll(/ISBN[-\s]?(?:1[03])?\s*[:#]?\s*([\dXx][\d\-\s]{8,16}[\dXx])/gi)].map(x=>isbnOK(x[1])).filter(Boolean);
 const bare=[...t.matchAll(/\b(97[89][\d\-]{10,14})\b/g)].map(x=>isbnOK(x[1])).filter(Boolean);
 o.isbn=cand.find(x=>x.length===13)||cand[0]||bare[0]||'';
 const pg=t.match(/(?:Print length|Pages?|Hardcover|Paperback)\s*[:\n]?\s*(\d{2,4})\s*pages?/i)||t.match(/\b(\d{2,4})\s+pages\b/i);if(pg)o.pages=pg[1];
 const pub=t.match(/Publisher\s*[:\n‏‎\s]+([^\n;(]{2,80})/i);if(pub)o.publisher=pub[1].replace(/[‏‎:]/g,'').trim();
 const yr=t.match(/(?:First published|Published|Publication date|Release date|Publisher[^\n]*\()[^\n]{0,60}?\b(1[4-9]\d\d|20\d\d)\b/i);if(yr)o.year=+yr[1];
 const au=t.match(/\bby\s+([A-Z][^\n(,]{2,60}?)\s*\((?:Author|Autor|Auteur)\)/);if(au)o.author=au[1].trim();
 if(au){const first=t.split('\n').map(x=>x.trim()).find(Boolean)||'';const ti=first.split(/\s+(?:Paperback|Hardcover|Kindle Edition|Mass Market|Audible)\b/)[0];if(ti&&ti.length<200)o.title=ti.replace(/\s*\((?:[^)]*(?:Classics|Edition|Series|Book \d)[^)]*)\)\s*$/i,'')}
 return o;
}
// 4. a bare link
function fromURL(u){
 const o={};let url;try{url=new URL(u.trim())}catch(e){return o}
 let p=url.pathname;try{p=decodeURIComponent(p)}catch(e){} // a stray % in the address: read as it stands
 const i=p.match(/\/(?:isbn|dp|gp\/product|ISBN)\/([\dXx-]{10,17})/i)||p.match(/\b(97[89]\d{10})\b/);if(i&&isbnOK(i[1]))o.isbn=isbnOK(i[1]);
 const gr=p.match(/\/book\/show\/\d+[-.]([^/?]+)/);if(gr)o.title=gr[1].replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
 const slug=!o.title&&p.match(/\/([a-z0-9]+(?:-[a-z0-9]+){1,})\/?(?:dp\/|$)/i);if(slug)o.title=slug[1].replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
 return o;
}
let webNo=0; // counts openings of this box, so an answer for the last book isn't offered for this one
async function readWeb(){
 const no=webNo;
 const raw=$('webText').value.trim();if(!raw&&!pastedHTML){$('webState').textContent='Paste something first.';return}
 $('webGo').disabled=true;$('webUse').hidden=true;$('webOut').hidden=true;$('webState').textContent='Reading…';
 let grab=null,src='',out={},from={};
 try{const j=JSON.parse(raw);if(j&&j._grab)grab=j}catch(e){}
 const onlyURL=!grab&&/^https?:\/\/\S+$/.test(raw);
 const html=grab||onlyURL?null:(pastedHTML||(/<(html|head|meta|script|div|body)\b/i.test(raw)?raw:''));
 if(!grab&&html){const d=new DOMParser().parseFromString(html,'text/html'),q=s=>[...d.querySelectorAll(s)];
  grab={title:d.title,url:(d.querySelector('link[rel=canonical]')||{}).href||'',ld:q('script[type="application/ld+json"]').map(s=>s.textContent),
   meta:Object.fromEntries(q('meta').map(m=>[m.getAttribute('property')||m.getAttribute('name')||m.getAttribute('itemprop'),m.getAttribute('content')]).filter(x=>x[0]&&x[1])),
   text:(d.body?d.body.textContent:'').replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n')}}
 if(!grab)grab={title:'',url:onlyURL?raw:'',ld:[],meta:{},text:onlyURL?'':raw};
 const metaLow=Object.fromEntries(Object.entries(grab.meta||{}).map(([k,v])=>[k.toLowerCase(),strip(v)]));
 try{src=new URL(grab.url).hostname.replace(/^www\./,'')}catch(e){}
 const layers=[['page data',fromLD(grab.ld||[])],['page tags',fromMeta(metaLow)],['page text',fromText(grab.text)],['link',fromURL(grab.url||'')]];
 for(const [name,o] of layers)for(const k in LABEL){const v=o[k];if(v&&!out[k]){out[k]=String(v).trim();from[k]=name}}
 if(out.title)out.title=cleanTitle(out.title,out.author);
 if(!out.title&&grab.title){out.title=cleanTitle(grab.title,out.author);from.title='page title'}
 // 5. Claude reads the page text for whatever is still missing
 const s=window.claude&&claude.use?await claude.use('sample'):null;
 const missing=['title','author','year','pages','publisher','genre'].filter(k=>!out[k]);
 if(s&&missing.length&&(grab.text||out.title||out.isbn)){
  $('webState').textContent='Asking Claude to read the page…';
  const prompt=`Extract catalog details for the ONE book this web page is about. Use only what the page says; for genre you may name the book's usual genre.\n`+
   `Known so far: ${JSON.stringify(out)}\nPage title: ${String(grab.title||'').slice(0,200)}\nPage text:\n${String(grab.text||'').slice(0,9000)}\n\n`+
   `Answer with JSON only: {"title":string,"author":string,"isbn":string,"year":number,"pages":number,"publisher":string,"genre":string (one or two words),"description":string (max 400 chars)}. Use "" or 0 when the page doesn't say.`;
  try{let r;if(typeof s.json==='function')r=await s.json(prompt,{modelTier:'quick'});
   else{const t=(await s(prompt,{modelTier:'quick'})).text;r=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}
   if(r){r.desc=r.description;if(r.isbn)r.isbn=isbnOK(r.isbn)||'';
    for(const k in LABEL){const v=r[k];if(v&&String(v)!=='0'&&!out[k]){out[k]=String(v).trim().slice(0,600);from[k]='Claude'}}}
  }catch(e){if(e&&e.code==='rate_limited')$('webState').textContent='Claude is busy; showing what the page itself gave.'}
 }
 $('webGo').disabled=false;if(no!==webNo)return;
 const keys=Object.keys(LABEL).filter(k=>out[k]);
 if(!keys.length&&!grab.cover){$('webState').textContent='No book details found there. Try the Grab book info bookmark on the book’s own page.';return}
 if(grab.cover&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(grab.cover)&&grab.cover.length<3e6){out.cover=grab.cover}
 found=out;const over=$('webOver').checked;
 const covRow=out.cover?`<tr><td>Cover</td><td><img src="${out.cover}" alt="" style="height:96px;border-radius:3px;display:block">${editCover&&!over?'<div class="hint">Keeping your current cover</div>':''}</td><td class="src">page image</td></tr>`
  :grab.coverMissed?'<tr><td>Cover</td><td class="hint">This site wouldn’t share its cover image. Save the picture and use “Add cover image”.</td><td></td></tr>':'';
 $('webOut').innerHTML='<table>'+covRow+keys.map(k=>{const cur=$(k).value.trim(),keep=cur&&!over&&cur!==out[k];
  return `<tr><td>${LABEL[k]}</td><td class="${keep?'keep':''}">${esc(k==='desc'?out[k].slice(0,220)+(out[k].length>220?'…':''):out[k])}${keep?`<div class="hint" style="text-decoration:none">Keeping yours: ${esc(cur.slice(0,80))}</div>`:''}</td><td class="src">${esc(from[k])}</td></tr>`}).join('')+'</table>';
 $('webOut').hidden=false;$('webUse').hidden=false;
 $('webState').textContent=`Found ${keys.length} detail${keys.length>1?'s':''}${src?' on '+src:''}. Check them, then use them.`;
}
$('webGo').onclick=readWeb;
$('webOver').addEventListener('change',()=>{if(found)readWeb()});
$('webBtn').onclick=()=>{webNo++;$('webText').value='';pastedHTML='';found=null;$('webOut').hidden=true;$('webUse').hidden=true;$('webState').textContent='';$('web').classList.add('on');setTimeout(()=>$('webText').focus(),30)};
$('webClose').onclick=()=>$('web').classList.remove('on');
$('web').addEventListener('click',e=>{if(e.target===$('web'))$('web').classList.remove('on')});
$('webUse').onclick=()=>{
 if(!found)return;const over=$('webOver').checked;let n=0;
 for(const k of Object.keys(LABEL)){const v=found[k];if(!v)continue;if($(k).value.trim()&&!over)continue;
  $(k).value=k==='year'||k==='pages'?(num(v)??''):v;n++}
 syncProg();$('web').classList.remove('on');
 if(found.cover&&(!editCover||over)){const [h,b64]=found.cover.split(',');const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  uploadCover(new Blob([u],{type:h.slice(5).split(';')[0]}),$('cvMsg'))}
 $('webMsg').textContent=n?`Filled ${n} field${n>1?'s':''} from the web page. Check them before saving.`:'Nothing new to fill in.';
};

/* ---------- ebook files: read the metadata inside EPUB, PDF and Kindle files ---------- */
const EB_RE=/\.(epub|pdf|mobi|azw3?|prc|txt|cbz|cbr|cb7|mp3|m4b|m4a)$/i;
// CBR (RAR) and CB7 (7-Zip) comics: the desktop app turns them into CBZ as they're added (pictures copied as
// they are), so everything after this only knows CBZ. A "CBR" that's really a ZIP just gets the right name.
// EPUBs from some download sites carry the site's name in every chapter (OceanofPDF ends each one with a
// link to itself). In the desktop apps an EPUB is tidied as it's added: the app takes those out (and nothing
// else) and keeps the tidied book, remembering the file as it was added so adding it again still finds it.
// Anything going wrong just keeps the book as it is.
async function asTidyEpub(f){
 if(!/\.epub$/i.test(f.origName||f.name)||!window.__STORYTIME_STANDALONE||f.size>400*1024*1024)return f;
 try{const r=await fetch('/api/cleanepub',{method:'POST',headers:{'X-Storytime':'1'},body:f});
  if(!r.ok||!/epub/.test(r.headers.get('Content-Type')||''))return f;
  const n=new File([await r.blob()],f.name,{type:'application/epub+zip',lastModified:f.lastModified});
  n.stPath=f.stPath||relPath(f);n.origName=f.origName||f.name;n.origSize=f.origSize||f.size;return n}
 catch(e){return f}}
// books already here: each EPUB is looked at once, in the background, on the computer that keeps the library
// (meta/tidy remembers which files have been looked at, so a book added from a phone or the web is looked at
// next time the app opens). A tidied book keeps its reading place and remembers both sizes.
async function tidyKeptEpubs(){
 if(!koboHere()||!canEdit||whoKid()||!db)return;
 const ref=db.doc('meta/tidy');let seen;
 try{const s=await ref.get();seen=new Set(s.exists&&Array.isArray(s.data().ids)?s.data().ids:[])}catch(e){return}
 const todo=[...books.entries()].filter(([,b])=>b.file&&b.file.type==='epub'&&!b.file.alt&&!seen.has(b.file.id));
 if(!todo.length)return;
 const save=()=>{const live=new Set([...books.values()].map(b=>b.file&&b.file.id).filter(Boolean));
  return ref.set({ids:[...seen].filter(x=>live.has(x))}).catch(()=>{})};
 let n=0,i=0;
 for(const [id,b] of todo){
  await notWhileReading();
  try{const r=await fetch('/api/cleanepub',{method:'POST',headers:{'X-Storytime':'1'},body:await bookFileBytes(b.file)});
   if(r.status===422){seen.add(b.file.id);continue}          // not a book this can open: leave it be
   if(!r.ok)continue;                                         // try again next time
   if(!/epub/.test(r.headers.get('Content-Type')||'')){seen.add(b.file.id);continue}  // nothing to take out
   const f=new File([await r.blob()],b.file.name,{type:'application/epub+zip'});
   const rec=await uploadBookFile(f);const now=books.get(id);
   if(!now||!now.file||now.file.id!==b.file.id)continue;     // changed meanwhile
   await put(id,clean({...now,file:{...rec,name:b.file.name,size:b.file.size,alt:f.size}}));n++}
  catch(e){}
  if(++i%25===0)await save()}
 await save();
 if(n)quietToast(n===1?'Took the download site’s name out of 1 book.':`Took the download site’s name out of ${n} books.`)}
window.__storytimeTidy=()=>tidyKeptEpubs();   // (for the desktop check)
// does a file name (of a file the same size as this book's) still name this book? Its words, against the
// book's kept file name or its title and series: the author's name doesn't count (every book by them has it),
// nor do site tags (OceanofPDF, z-library) or little words, and 002 is 2. At least one word has to be shared,
// and most of the shorter list has to be in the longer one.
function fileWords(s){return new Set(String(s||'').toLowerCase().replace(/\.[a-z0-9]{2,5}$/,'').split(/[^\p{L}\p{N}]+/u)
 .filter(w=>w&&!/^(oceanofpdf|com|z|library|lib|1lib|sk|org|net|epub|pdf|cbz|cbr|the|a|an|of|and)$/.test(w)).map(w=>/^\d+$/.test(w)?String(+w):w))}
function sameBookFile(name,b){if(!b||!b.file)return false;
 const ext=n=>(String(n).match(/\.([a-z0-9]{2,5})$/i)||['',''])[1].toLowerCase(),a=ext(name),k=ext(b.file.name);
 if(a&&k&&a!==k&&!(a==='cbz'&&/^cb[r7]$/.test(k))&&!(k==='cbz'&&/^cb[r7]$/.test(a)))return false;
 const by=fileWords(b.author),less=set=>new Set([...set].filter(x=>!by.has(x)));
 const w=less(fileWords(name));if(!w.size)return false;
 const close=o=>{o=less(o);const [sh,lo]=w.size<=o.size?[w,o]:[o,w];if(!sh.size)return false;let n=0;for(const x of sh)if(lo.has(x))n++;return n>=1&&n>=Math.ceil(sh.size*2/3)};
 return close(fileWords(b.file.name))||close(fileWords([b.title,b.series,b.seriesN].filter(x=>x!=null&&x!=='').join(' ')))}
async function asCbz(f){
 if(!/\.(cbr|cb7)$/i.test(f.name))return f;
 const head=new Uint8Array(await f.slice(0,4).arrayBuffer());
 const keep=blob=>{const n=new File([blob],f.name.replace(/\.(cbr|cb7)$/i,'.cbz'),{type:'application/vnd.comicbook+zip',lastModified:f.lastModified});
  n.stPath=relPath(f).replace(/\.(cbr|cb7)$/i,'.cbz');n.origName=f.name;n.origSize=f.size;return n};
 if(head[0]===0x50&&head[1]===0x4B)return keep(f);
 if(!window.__STORYTIME_STANDALONE)throw new Error('CBR and CB7 comics can be added in the Storytime app on your computer.');
 toast(`Unpacking ${f.name}…`);
 let r;try{r=await fetch('/api/tocbz',{method:'POST',headers:{'X-Storytime':'1'},body:f})}catch(e){throw new Error('Couldn’t reach Storytime on your computer to unpack it.')}
 if(!r.ok){let m='';try{m=(await r.json()).error}catch(e){}throw new Error(m||'Couldn’t open this comic.')}
 return keep(await r.blob());
}
// minimal zip reader (EPUBs are zips); inflates with the browser's own DecompressionStream
// limits for ebook files, which are zip archives: real books stay far below these
const ZIP_MAX_ENTRIES=20000,ZIP_MAX_FILE=64*1024*1024,ZIP_MAX_TOTAL=512*1024*1024;
function openZip(buf,maxTotal=ZIP_MAX_TOTAL){
 const u=new Uint8Array(buf),dv=new DataView(buf);let e=-1;
 for(let i=u.length-22;i>=Math.max(0,u.length-70000);i--)if(dv.getUint32(i,true)===0x06054b50){e=i;break}
 if(e<0)throw new Error('not a zip');let used=0;
 const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const files=new Map(),td=new TextDecoder();
 if(n>ZIP_MAX_ENTRIES)throw new Error('too many files in this ebook');
 for(let k=0;k<n&&p+46<=u.length&&dv.getUint32(p,true)===0x02014b50;k++){
  const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),usize=dv.getUint32(p+24,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
  files.set(td.decode(u.subarray(p+46,p+46+nl)),{method,csize,usize,off});p+=46+nl+xl+cl;
 }
 const find=name=>{if(files.has(name))return name;const l=name.toLowerCase();for(const k of files.keys())if(k.toLowerCase()===l)return k;return null};
 return {files,find,async read(name){
  const k=find(name);if(!k)return null;const f=files.get(k),lo=f.off;
  if(lo+30>u.length)throw new Error('damaged ebook');
  const start=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true),raw=u.subarray(start,start+f.csize);
  if(f.method===0){if(raw.length>ZIP_MAX_FILE)throw new Error('a file in this ebook is too big');used+=raw.length;if(used>maxTotal)throw new Error('this ebook unpacks too big');return raw.slice()}
  if(f.method!==8||typeof DecompressionStream==='undefined')throw new Error('unsupported');
  // unpack in pieces and stop early, so a booby-trapped file can't fill the memory
  const rd=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[];let got=0;
  for(;;){const {done,value}=await rd.read();if(done)break;got+=value.length;used+=value.length;
   if(got>ZIP_MAX_FILE||used>maxTotal){rd.cancel().catch(()=>{});throw new Error(got>ZIP_MAX_FILE?'a file in this ebook is too big':'this ebook unpacks too big')}
   parts.push(value)}
  const out=new Uint8Array(got);let o=0;for(const x of parts){out.set(x,o);o+=x.length}return out;
 },
 // the first bytes of a file (a picture's size is near its start), without unpacking all of it
 async head(name,max=65536){
  const k=find(name);if(!k)return null;const f=files.get(k),lo=f.off;if(lo+30>u.length)return null;
  const start=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true),raw=u.subarray(start,start+f.csize);
  if(f.method===0)return raw.subarray(0,max);
  if(f.method!==8||typeof DecompressionStream==='undefined')return null;
  const rd=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[];let got=0;
  try{while(got<max){const {done,value}=await rd.read();if(done)break;parts.push(value);got+=value.length}}finally{rd.cancel().catch(()=>{})}
  const out=new Uint8Array(got);let o=0;for(const x of parts){out.set(x,o);o+=x.length}return out}};
}
// a picture's width and height from its first bytes (PNG, JPEG, GIF, WebP, BMP), or null
function picDims(b){if(!b||b.length<26)return null;const dv=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(b[0]===0x89&&b[1]===0x50)return {w:dv.getUint32(16),h:dv.getUint32(20)};
 if(b[0]===0x47&&b[1]===0x49&&b[2]===0x46)return {w:dv.getUint16(6,true),h:dv.getUint16(8,true)};
 if(b[0]===0x42&&b[1]===0x4D)return {w:Math.abs(dv.getInt32(18,true)),h:Math.abs(dv.getInt32(22,true))};
 if(b[0]===0x52&&b[1]===0x49&&b[8]===0x57&&b[9]===0x45&&b.length>=30){const t=String.fromCharCode(b[12],b[13],b[14],b[15]);
  if(t==='VP8 ')return {w:dv.getUint16(26,true)&0x3fff,h:dv.getUint16(28,true)&0x3fff};
  if(t==='VP8L'){const v=dv.getUint32(21,true);return {w:(v&0x3fff)+1,h:((v>>14)&0x3fff)+1}}
  if(t==='VP8X')return {w:1+(b[24]|b[25]<<8|b[26]<<16),h:1+(b[27]|b[28]<<8|b[29]<<16)};return null}
 if(b[0]===0xFF&&b[1]===0xD8){let p=2;
  while(p+9<b.length){if(b[p]!==0xFF){p++;continue}const m=b[p+1];if(m===0xFF){p++;continue}
   if(m===0xD8||m===0x01||(m>=0xD0&&m<=0xD7)){p+=2;continue}
   const len=dv.getUint16(p+2);
   if(m>=0xC0&&m<=0xCF&&m!==0xC4&&m!==0xC8&&m!==0xCC)return {h:dv.getUint16(p+5),w:dv.getUint16(p+7)};
   p+=2+len}}
 return null}
// a comic straight from the file on disk: only its table of contents and the pages asked for are read,
// not the whole file (a folder of big comics would otherwise go through memory twice each)
async function openZipFile(file){
 const sz=file.size,tailN=Math.min(sz,70000),tail=new Uint8Array(await file.slice(sz-tailN).arrayBuffer()),tv=new DataView(tail.buffer);let e=-1;
 for(let i=tail.length-22;i>=0;i--)if(tv.getUint32(i,true)===0x06054b50){e=i;break}
 if(e<0)throw new Error('not a zip');
 const n=tv.getUint16(e+10,true),cdSize=tv.getUint32(e+12,true),cdOff=tv.getUint32(e+16,true);
 if(n>ZIP_MAX_ENTRIES)throw new Error('too many files in this ebook');
 if(cdOff+cdSize>sz)throw new Error('damaged ebook');
 const cd=new Uint8Array(await file.slice(cdOff,cdOff+cdSize).arrayBuffer()),dv=new DataView(cd.buffer),files=new Map(),td=new TextDecoder();
 for(let k=0,p=0;k<n&&p+46<=cd.length&&dv.getUint32(p,true)===0x02014b50;k++){
  const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),usize=dv.getUint32(p+24,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
  files.set(td.decode(cd.subarray(p+46,p+46+nl)),{method,csize,usize,off});p+=46+nl+xl+cl}
 const find=name=>{if(files.has(name))return name;const l=name.toLowerCase();for(const k of files.keys())if(k.toLowerCase()===l)return k;return null};
 return {files,find,async read(name){
  const k=find(name);if(!k)return null;const f=files.get(k);
  if(f.csize>ZIP_MAX_FILE)throw new Error('a file in this ebook is too big');
  const lh=new DataView(await file.slice(f.off,f.off+30).arrayBuffer());
  if(lh.byteLength<30||lh.getUint32(0,true)!==0x04034b50)throw new Error('damaged ebook');
  const start=f.off+30+lh.getUint16(26,true)+lh.getUint16(28,true);
  const raw=new Uint8Array(await file.slice(start,start+f.csize).arrayBuffer());
  return openZipEntry(raw,f)},
 // the first bytes of a file (a picture's size is near its start), reading only a little of the zip
 async head(name,max=65536){
  const k=find(name);if(!k)return null;const f=files.get(k);
  const lh=new DataView(await file.slice(f.off,f.off+30).arrayBuffer());
  if(lh.byteLength<30||lh.getUint32(0,true)!==0x04034b50)return null;
  const start=f.off+30+lh.getUint16(26,true)+lh.getUint16(28,true);
  const raw=new Uint8Array(await file.slice(start,start+Math.min(f.csize,f.method===0?max:max*2)).arrayBuffer());
  if(f.method===0)return raw;
  if(f.method!==8||typeof DecompressionStream==='undefined')return null;
  // a piece of a packed file: unpack what's there (it ends early, which is fine for a size)
  const rd=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[];let got=0;
  try{while(got<max){const {done,value}=await rd.read();if(done)break;parts.push(value);got+=value.length}}catch(e){}finally{rd.cancel().catch(()=>{})}
  const out=new Uint8Array(got);let o=0;for(const x of parts){out.set(x,o);o+=x.length}return out}};
}
// a stored file read in pieces from the server (HTTP ranges) instead of all at once: a big comic opens at
// once and only the pages you look at are read. Anything that can't be read in pieces says so (RANGE_NO).
const RANGE_NO=new Error('ranges not served');
async function rangeOpen(url){
 const r=await fetch(url,{headers:{Range:'bytes=0-3'}});const m=/\/(\d+)\s*$/.exec(r.headers.get('Content-Range')||'');
 if(r.status!==206||!m){try{r.body&&r.body.cancel()}catch(e){}throw RANGE_NO}
 const h=new Uint8Array(await r.arrayBuffer());if(h[0]!==0x50||h[1]!==0x4b)throw RANGE_NO; // not a plain zip (an EPUB kept as text, say)
 return rangeFile(url,Number(m[1]))}
function rangeFile(url,size){return {size,slice(a,b=size){a=Math.max(0,a);b=Math.min(size,b);return {async arrayBuffer(){if(b<=a)return new ArrayBuffer(0);
 const r=await fetch(url,{headers:{Range:`bytes=${a}-${Math.max(a,b-1)}`}});if(r.status!==206){try{r.body&&r.body.cancel()}catch(e){}throw RANGE_NO}return r.arrayBuffer()}}}}}
// one entry's bytes, unpacked (in pieces, stopping early, so a booby-trapped file can't fill the memory)
async function openZipEntry(raw,f){
 if(f.method===0){if(raw.length>ZIP_MAX_FILE)throw new Error('a file in this ebook is too big');return raw}
 if(f.method!==8||typeof DecompressionStream==='undefined')throw new Error('unsupported');
 const rd=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[];let got=0;
 for(;;){const {done,value}=await rd.read();if(done)break;got+=value.length;
  if(got>ZIP_MAX_FILE){rd.cancel().catch(()=>{});throw new Error('a file in this ebook is too big')}
  parts.push(value)}
 const out=new Uint8Array(got);let o=0;for(const x of parts){out.set(x,o);o+=x.length}return out}
// the text of an XML or HTML file, in the encoding it says it's in (UTF-8 unless it starts or declares otherwise)
function markupText(bytes){const u=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 let enc=u[0]===0xFF&&u[1]===0xFE||u[0]===0x3C&&u[1]===0?'utf-16le':u[0]===0xFE&&u[1]===0xFF||u[0]===0&&u[1]===0x3C?'utf-16be':'';
 if(!enc&&!(u[0]===0xEF&&u[1]===0xBB)){const h=new TextDecoder('latin1').decode(u.subarray(0,1024)),m=/^\s*<\?xml[^>]*?encoding\s*=\s*["']([\w.:-]+)/i.exec(h)||/<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(h);
  // (a file that got this far isn't UTF-16, whatever it says)
  if(m&&!/^utf-?(8|16)/i.test(m[1]))enc=m[1]}
 try{return new TextDecoder(enc||'utf-8').decode(u)}catch(e){return new TextDecoder().decode(u)}}
const xmlOf=bytes=>new DOMParser().parseFromString(markupText(bytes),'application/xml');
const byLocal=(root,name)=>[...root.getElementsByTagName('*')].filter(e=>e.localName===name);
// %20 and the like in a link; a % that isn't one of those ("100%.xhtml") stays as it is
const pctDec=s=>String(s).replace(/(?:%[0-9a-f]{2})+/gi,x=>{try{return decodeURIComponent(x)}catch(e){return x}});
const joinPath=(base,href)=>{const parts=(base?base.split('/'):[]).concat(pctDec(href.split('#')[0]).split('/')),out=[];for(const p of parts){if(p==='..')out.pop();else if(p&&p!=='.')out.push(p)}return out.join('/')};
const titleCase=t=>t.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());
function genreFrom(subjects){
 for(const sub of subjects){let g=String(sub).trim();if(!g)continue;
  if(g.includes('/')){const parts=g.split('/').map(x=>x.trim()).filter(x=>x&&!/^general$/i.test(x));g=parts[1]||parts[0]||''}
  g=g.replace(/\s*\(.*\)$/,'').replace(/^(fiction|nonfiction)\s*[-–:]\s*/i,'');
  if(g&&g.length<=40)return /^[A-Z\s&,]+$/.test(g)?titleCase(g):g.charAt(0).toUpperCase()+g.slice(1)}
 return '';
}
// comics: details from ComicInfo.xml when there is one (most comic tools write it), the first page as the cover
async function readCbz(buf){
 const z=buf instanceof Blob?await openZipFile(buf):openZip(buf),out={kind:'comic'};
 const pages=[...z.files.keys()].filter(k=>/\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(k)&&!/(^|\/)(__MACOSX|\.)/.test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}));
 if(!pages.length)throw new Error('This comic has no pages Storytime can show.');
 out.pages=pages.length;
 const ciName=[...z.files.keys()].find(k=>/(^|\/)comicinfo\.xml$/i.test(k));
 if(ciName){try{const x=xmlOf(await z.read(ciName)),g=t=>((byLocal(x,t)[0]||{}).textContent||'').trim();
   const ser=g('Series'),no=g('Number');out.title=g('Title')||(ser?ser+(no?' #'+no:''):'');out.series=ser?ser+(no?' #'+no:''):'';
   out.comic={series:ser,number:no?String(no).replace(/^0+(?=\d)/,''):null,volume:+g('Volume')||null,title:g('Title'),year:+g('Year')||null};
   // the page the tagger marked as the front cover
   const fc=byLocal(x,'Page').find(e=>/frontcover/i.test(e.getAttribute('Type')||''));if(fc&&pages[+fc.getAttribute('Image')])out.coverPage=pages[+fc.getAttribute('Image')];
   out.author=g('Writer');out.publisher=g('Publisher');out.year=g('Year');out.genre=g('Genre').split(',')[0].trim();out.desc=g('Summary').slice(0,2000);
   if(Number(g('PageCount'))>0)out.pages=Number(g('PageCount'));if(/^yes/i.test(g('Manga')))out.manga=true}catch(e){}}
 // otherwise the first page, unless it's a small credits or scanner page in front of the real cover
 let cp=out.coverPage;
 if(!cp){cp=pages[0];const sz=pages.slice(0,12).map(k=>(z.files.get(k)||{}).usize||0),mid=[...sz].sort((a,b)=>a-b)[sz.length>>1];
  for(let i=0;i<Math.min(3,pages.length-1);i++){if(sz[i]&&mid&&sz[i]<mid*0.35&&sz[i+1]>=mid*0.35){cp=pages[i+1];break}if(!(sz[i]&&mid&&sz[i]<mid*0.35))break}}
 delete out.coverPage;
 const first=await z.read(cp).catch(()=>null);
 if(first){const ext=(cp.split('.').pop()||'').toLowerCase();out.cover=new Blob([first],{type:ext==='png'?'image/png':ext==='webp'?'image/webp':ext==='gif'?'image/gif':'image/jpeg'})}
 return out}
async function readEpub(buf){
 const z=openZip(buf),out={kind:'EPUB'};
 const cont=await z.read('META-INF/container.xml');if(!cont)throw new Error('no container');
 const opfPath=(byLocal(xmlOf(cont),'rootfile')[0]||{getAttribute:()=>null}).getAttribute('full-path');
 const opfBytes=opfPath&&await z.read(opfPath);if(!opfBytes)throw new Error('no opf');
 const opf=xmlOf(opfBytes),base=opfPath.includes('/')?opfPath.slice(0,opfPath.lastIndexOf('/')):'';
 const meta=byLocal(opf,'metadata')[0]||opf,dc=n=>byLocal(meta,n).map(e=>e.textContent.trim()).filter(Boolean);
 out.title=dc('title')[0]||'';
 const creators=byLocal(meta,'creator'),refines=byLocal(meta,'meta');
 const isAuthor=c=>{const r=c.getAttribute('opf:role')||c.getAttributeNS('*','role')||c.getAttribute('role');if(r)return r==='aut';const id=c.getAttribute('id');
  const rm=id&&refines.find(m=>m.getAttribute('refines')==='#'+id&&m.getAttribute('property')==='role');return !rm||rm.textContent.trim()==='aut'};
 out.author=creators.filter(isAuthor).map(c=>c.textContent.trim()).filter(Boolean).join(', ')||(creators[0]?creators[0].textContent.trim():'');
 out.publisher=dc('publisher')[0]||'';
 out.year=yearOf(dc('date')[0]||'')||yearOf((refines.find(m=>m.getAttribute('property')==='dcterms:modified')||{}).textContent)||null;
 out.isbn=dc('identifier').map(t=>isbnOK(t.replace(/^urn:isbn:/i,'')||'')).find(Boolean)||'';
 out.desc=strip(dc('description')[0]||'').slice(0,4000);
 out.genre=genreFrom(dc('subject'));
 const ser=refines.find(m=>m.getAttribute('name')==='calibre:series'),si=refines.find(m=>m.getAttribute('name')==='calibre:series_index');
 if(ser){out.series=ser.getAttribute('content')+(si?' #'+(+si.getAttribute('content')||si.getAttribute('content')):'')}
 // cover image
 const items=byLocal(opf,'item'),byId=id=>items.find(i=>i.getAttribute('id')===id);
 const coverMeta=refines.find(m=>m.getAttribute('name')==='cover');
 let ci=items.find(i=>/\bcover-image\b/.test(i.getAttribute('properties')||''))||(coverMeta&&byId(coverMeta.getAttribute('content')))
  ||items.find(i=>/^image\//.test(i.getAttribute('media-type')||'')&&/cover/i.test((i.getAttribute('id')||'')+(i.getAttribute('href')||'')));
 if(ci&&/^image\//.test(ci.getAttribute('media-type')||'')){const b=await z.read(joinPath(base,ci.getAttribute('href')));if(b)out.cover=new Blob([b],{type:ci.getAttribute('media-type')})}
 // page estimate from the text of the reading order (about 1,800 characters a printed page)
 try{let chars=0;const spine=byLocal(opf,'itemref').map(r=>byId(r.getAttribute('idref'))).filter(Boolean);
  for(const it of spine.slice(0,400)){const b=await z.read(joinPath(base,it.getAttribute('href')));if(b)chars+=new TextDecoder().decode(b).replace(/<style[\s\S]*?<\/style>/gi,'').replace(/<[^>]+>/g,' ').replace(/&\w+;/g,' ').replace(/\s+/g,' ').length}
  if(chars>4000){out.pages=Math.round(chars/1800);out.pagesEstimated=true}}catch(e){}
 return out;
}
// PDF: Info dictionary + XMP metadata + page-tree count (no rendering)
function pdfStr(s){
 if(s.startsWith('<'))s=s.slice(1,-1).replace(/\s/g,'').replace(/(..)/g,(m,h)=>String.fromCharCode(parseInt(h,16)));
 else s=s.slice(1,-1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g,(m,c)=>/^[0-7]/.test(c)?String.fromCharCode(parseInt(c,8)):({n:'\n',r:'\r',t:'\t',b:'',f:''}[c]??c));
 if(s.charCodeAt(0)===0xFE&&s.charCodeAt(1)===0xFF){let o='';for(let i=2;i+1<s.length;i+=2)o+=String.fromCharCode(s.charCodeAt(i)<<8|s.charCodeAt(i+1));return o.trim()}
 return s.trim();
}
function readPdf(buf){
 const u=new Uint8Array(buf),dec=new TextDecoder('latin1'),M=6e6;
 const txt=u.length>2*M?dec.decode(u.subarray(0,M))+'\n'+dec.decode(u.subarray(u.length-M)):dec.decode(u);
 const out={kind:'PDF'},info=k=>{const m=txt.match(new RegExp('/'+k+'\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]+>)'));return m?pdfStr(m[1]):''};
 const xmp=(txt.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/)||[''])[0],xv=tag=>{const m=xmp.match(new RegExp('<'+tag+'[^>]*>[\\s\\S]*?<rdf:li[^>]*>([\\s\\S]*?)</rdf:li>'));return m?strip(m[1]):''};
 out.title=xv('dc:title')||info('Title');out.author=xv('dc:creator')||info('Author');
 out.publisher=xv('dc:publisher');out.desc=(xv('dc:description')||info('Subject')).slice(0,4000);
 out.year=yearOf((xmp.match(/<(?:xmp:CreateDate|dc:date)[^>]*>([^<]+)/)||[])[1]||info('CreationDate'))||null;
 let pages=0;for(const m of txt.matchAll(/<<((?:(?!<<|>>)[\s\S])*?\/Type\s*\/Pages\b(?:(?!<<|>>)[\s\S])*?)>>/g)){const c=m[1].match(/\/Count\s+(\d+)/);if(c)pages=Math.max(pages,+c[1])}
 if(pages)out.pages=pages;
 const isb=[...txt.matchAll(/ISBN[-\s]?(?:1[03])?\s*:?\s*([\dXx][\d\-\s]{8,16}[\dXx])/gi)].map(x=>isbnOK(x[1])).find(Boolean);if(isb)out.isbn=isb;
 // generic producer names are not titles
 const junk=/^(untitled|unknown|anonymous|unspecified|none|null|author|microsoft word.*|document\d*|\s*)$/i;
 for(const k of ['title','author','desc','publisher'])if(junk.test(out[k]||''))out[k]='';
 return out;
}
// Kindle MOBI / AZW / AZW3: PalmDB + EXTH records
function readMobi(buf){
 const dv=new DataView(buf),u=new Uint8Array(buf),td=new TextDecoder(),out={kind:'Kindle'};
 const n=dv.getUint16(76),rec=i=>dv.getUint32(78+i*8),r0=rec(0);
 if(td.decode(u.subarray(r0+16,r0+20))!=='MOBI')throw new Error('not mobi');
 const hl=dv.getUint32(r0+20),firstImg=dv.getUint32(r0+108),flags=dv.getUint32(r0+128);
 const fno=dv.getUint32(r0+84),fnl=dv.getUint32(r0+88);out.title=td.decode(u.subarray(r0+fno,r0+fno+fnl)).trim();
 const ex={};if(flags&0x40){let p=r0+16+hl;if(td.decode(u.subarray(p,p+4))==='EXTH'){const cnt=dv.getUint32(p+8);p+=12;
  for(let i=0;i<cnt&&p+8<=u.length;i++){const t=dv.getUint32(p),l=dv.getUint32(p+4);const d=u.subarray(p+8,p+l);(ex[t]=ex[t]||[]).push(d);p+=l}}}
 const s=t=>ex[t]?ex[t].map(d=>td.decode(d).trim()).filter(Boolean):[];
 out.title=s(503)[0]||out.title;out.author=s(100).join(', ');out.publisher=s(101)[0]||'';out.desc=strip(s(103)[0]||'').slice(0,4000);
 out.isbn=s(104).map(isbnOK).find(Boolean)||'';out.year=yearOf(s(106)[0]||'')||null;out.genre=genreFrom(s(105));
 const cov=ex[201]&&ex[201][0]&&ex[201][0].length>=4?new DataView(ex[201][0].buffer,ex[201][0].byteOffset,4).getUint32(0):null;
 if(cov!=null&&firstImg!==0xFFFFFFFF&&firstImg+cov<n){const a=rec(firstImg+cov),b=firstImg+cov+1<n?rec(firstImg+cov+1):u.length,img=u.subarray(a,b);
  const type=img[0]===0xFF&&img[1]===0xD8?'image/jpeg':img[0]===0x89&&img[1]===0x50?'image/png':img[0]===0x47&&img[1]===0x49?'image/gif':'';
  if(type)out.cover=new Blob([img.slice()],{type})}
 return out;
}
// "Author - Title.epub" / "Title - Author.epub" / "Title.epub"
function fromFilename(name){
 const base=name.replace(/\.[^.]+$/,'').replace(/[_]+/g,' ').replace(/\s*[\[(][^\])]*[\])]\s*/g,' ').trim();
 const parts=base.split(/\s+-\s+/);return parts.length>=2?{title:parts.slice(1).join(' - '),author:parts[0]}:{title:base,author:''};
}
async function readEbook(file){
 let m;
 if(fileKind(file)==='audio')m=await readAudio(file);
 else{
 if(file.size>400*1024*1024)throw new Error('That file is too large to read here.');
 // a comic: just the parts needed, read from the file (falling back to reading it all, as before)
 if(/\.cbz$/i.test(file.name)&&file.size>4*1024*1024)m=await readCbz(file).catch(()=>null);
 }
 if(!m){
 const buf=await file.arrayBuffer(),u=new Uint8Array(buf,0,Math.min(buf.byteLength,80)),head=new TextDecoder('latin1').decode(u);
 if(u[0]===0x50&&u[1]===0x4B)m=/\.cbz$/i.test(file.name)?await readCbz(buf):await readEpub(buf);
 else if(head.startsWith('%PDF'))m=readPdf(buf);
 else if(/BOOKMOBI|TEXtREAd/.test(head))m=readMobi(buf);
 else if(/\.txt$/i.test(file.name)||file.type==='text/plain'){const w=(new TextDecoder().decode(buf).match(/\S+/g)||[]).length;m={kind:'text',pages:w>2000?Math.round(w/275):null,pagesEstimated:true}}
 else throw new Error('Not an EPUB, PDF, Kindle, comic or text file.');
 }
 // comics: series, issue and year from ComicInfo.xml, then the file and folder names
 if(m.kind==='comic'){
  const p=parseComicName(file.name,relPath(file).split('/').slice(0,-1).join('/')),ci=m.comic||{};
  const c={...p};for(const k of ['series','number','volume','title','year'])if(ci[k]!=null&&ci[k]!=='')c[k]=ci[k];
  if(c.series){m.title=comicTitle(c);m.series=c.series+(c.number!=null?' #'+c.number:c.volume?' #'+c.volume:'')}
  if(!m.year&&c.year)m.year=c.year;delete m.comic;
  // manga: marked so in ComicInfo.xml, or kept in a folder called Manga (looked up on AniList and MangaDex)
  if(m.manga||/(^|\/)manga(\/|$)/i.test(relPath(file)))m.tags=['manga'];
 }
 const fn=fromFilename(stripName(file.name.replace(/\.[a-z0-9]+$/i,''))+(file.name.match(/\.[a-z0-9]+$/i)||[''])[0]);
 for(const k of ['title','author','publisher','notes','desc','series','description'])if(typeof m[k]==='string')m[k]=stripName(m[k]);
 if(!m.title){m.title=fn.title;m.titleFromName=true}if(!m.author&&fn.author&&m.titleFromName)m.author=fn.author;
 m.title=strip(m.title).slice(0,300);m.author=strip(m.author).replace(/\s*;\s*/g,', ').slice(0,200);
 if(m.series&&!m.notes)m.notes='Series: '+m.series;else if(m.series)m.notes='Series: '+m.series+'\n'+m.notes;
 return m;
}
const EB_FIELDS=['title','author','isbn','year','pages','publisher','genre','desc','notes','narrator'];
// one file into the open book form: fills empty fields (all fields for a brand-new book)
async function ebookIntoForm(file){
 $('webMsg').textContent='Reading '+file.name+'…';const no=editNo,id=editing;
 let m;try{m=await readEbook(file)}catch(e){if(no===editNo)$('webMsg').textContent=e.message&&!/zip|opf|container|mobi/.test(e.message)?e.message:'Couldn’t read that file — it may be damaged or protected (DRM).';return}
 if(no!==editNo)return; // the form was closed, or shows another book now
 const fresh=!id;let n=0;
 for(const k of EB_FIELDS){const v=m[k];if(!v)continue;if($(k).value.trim()&&!fresh)continue;$(k).value=k==='year'||k==='pages'?(num(v)??''):String(v);n++}
 if(m.kind==='audio')$('format').value='Audiobook';else if(!id||$('format').value!=='E-book'){$('format').value='E-book'}
 syncProg();if(!editCover)drawCoverPrev();
 $('webMsg').textContent=n?`Read ${n} detail${n>1?'s':''} from the ${m.kind} file${m.pagesEstimated&&$('pages').value?' (page count estimated from its length)':''}. Check them before saving.`:'That file had no details the form was missing.';
 if(m.cover&&(!editCover||fresh))await uploadCover(m.cover,$('cvMsg'));
 // keep EPUB and text files with the book so they can be read here
 // (a big file takes a while: it goes to the book it was chosen for, whatever the form shows by then)
 if(no===editNo&&fileKind(file)&&canEdit){try{const rec=await uploadBookFile(file);if(rec){if(id&&books.get(id)&&!books.get(id).file){const bb=books.get(id);await put(id,clean({...bb,file:rec}))}else if(!id&&no===editNo)pendingFile=rec;if(no===editNo)rdDrawRow()}}catch(e){if(no===editNo)$('webMsg').textContent+=' '+(e&&e.message||'The file couldn’t be kept for reading.')}}
 if(!fresh||no!==editNo)return;$('title').focus();
}
$('netFill').onclick=netFillBook;
$('ebFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)await ebookIntoForm(f)});
// many files: add each as an e-book on the shelf
// EPUB and text files go straight onto the shelf, ready to read; a book you already have gets the file
async function addReadable(files){
 const done=[],errs=[],why=[];let unreachable=0;
 const bulk=files.length>3;if(bulk)BULK++;
 try{
 for(let [i,f] of files.entries()){
  // a file dragged in from a folder the Flatpak may not open arrives empty
  if(!f.size){unreachable++;why.push(`${fileDesc(f)}: arrived empty (a folder the app can't open?)`);continue}
  toast(files.length>1?`Reading ${i+1} of ${files.length}: ${f.name}`:`Opening ${f.name}…`);
  try{f=await asCbz(f)}catch(e){errs.push(f.name);why.push(`${fileDesc(f)}: unpacking it: ${errText(e)}`);continue}
  f=await asTidyEpub(f);
  let m;try{m=await readEbook(f)}catch(e){errs.push(f.name);why.push(`${fileDesc(f)}: reading it: ${errText(e)}`);continue}
  const sameAuthor=b=>!m.author||!b.author||splitAuthors(b.author).some(a=>splitAuthors(m.author).some(x=>entKey(x)===entKey(a)));
  // an audiobook is its own book on the shelf, next to the ebook or paper copy
  const au=m.kind==='audio',fmtOK=b=>au?b.format==='Audiobook'||(b.file&&b.file.type==='audio'):!(b.file&&b.file.type==='audio')&&b.format!=='Audiobook';
  const hit=[...books.entries()].find(([,b])=>normT(b.title)===normT(m.title)&&sameAuthor(b)&&fmtOK(b));
  if(hit&&hit[1].file){done.push({id:hit[0],title:hit[1].title,had:true,name:f.origName||f.name,au});continue}
  let file=null;try{file=await uploadBookFile(f)}catch(e){errs.push(`${f.name} (${e&&e.message||'couldn’t be kept'})`);why.push(`${fileDesc(f)}: keeping it: ${errText(e)}`);continue}
  if(hit){const [id,b]=hit;await put(id,clean({...b,file,pos:null,format:b.format||(au?'Audiobook':'E-book'),...(au&&m.mins&&!b.mins?{mode:'time',mins:m.mins}:{})}));done.push({id,title:b.title,attached:true,name:f.origName||f.name,au});continue}
  let cover='';if(m.cover&&assets){try{cover=(await assets.upload(await toCoverBlob(m.cover),{type:'image/jpeg'})).id}catch(e){}}
  const id=newId();await put(id,clean({...Object.fromEntries(EB_FIELDS.map(k=>[k,m[k]])),...(au?{format:'Audiobook',mode:'time',mins:m.mins||null}:{format:m.kind==='comic'?'Comic':'E-book'}),...(m.tags?{tags:m.tags}:{}),status:'unread',cover,file}));done.push({id,title:m.title,added:true,name:f.origName||f.name,au});
  if(m.kind==='comic')cdbAuto(id);
  if(col&&!bulk)await new Promise(r=>setTimeout(r,150));
 }
 }finally{if(bulk){BULK--;if(!BULK){clearTimeout(renderT);renderT=0;render()}}}
 // what was just added shows where it went: comics in Comics, audiobooks in Audiobooks
 {const ks=[...new Set(done.filter(d=>d.added).map(d=>d.au?'audio':/\.(cbz|cbr|cb7)$/i.test(d.name)?'comic':'book'))];
  if(ks.length===1&&ks[0]!==libKind&&curView==='books')setTimeout(()=>{renderKinds();if(kindOn)location.hash=KIND_HASH[ks[0]]},600)}
 if(unreachable)setTimeout(()=>toastErr(window.__STORYTIME_FLATPAK?`Storytime can’t open files dragged in from that folder. Use More → Add ebook files to pick them, or move them into Downloads first.`:`That file came through empty. Try More → Add ebook files to pick it instead.`,'Adding ebook files',why),done.length?10500:0);
 const bad=errs.length?` Couldn’t open ${errs.join(', ')}.`:'';
 if(done.length===1){const d=done[0];
  toastAct((d.au?(d.added?`Added “${d.title}” — ready to listen.`:d.attached?`“${d.title}” was already on your shelf — it’s ready to listen to now.`:`“${d.title}” is already on your shelf and ready to listen to.`):d.added?`Added “${d.title}” — ready to read.`:d.attached?`“${d.title}” was already on your shelf — it’s ready to read now.`:`“${d.title}” is already on your shelf and ready to read.`)+bad,d.au?'🎧 Listen now':'📖 Read now',()=>openReader(d.id))}
 else if(done.length){const a=done.filter(d=>d.added).length;toastAct(`${done.length} books ready${a&&a<done.length?` (${a} new)`:''}.`+bad,`${done[0].au?'🎧 Listen to':'📖 Read'} “${done[0].title.slice(0,24)}”`,()=>openReader(done[0].id))}
 else if(!why.length)toast(bad.trim()||'Nothing to add.');
 // anything that went wrong comes with its details, for a bug report
 if(errs.length)setTimeout(()=>toastErr(done.length?bad.trim():bad.trim()||'Nothing to add.','Adding ebook files',why),done.length?10500:0);
 return {ok:new Set(done.map(d=>d.name)),ids:new Map(done.map(d=>[d.name,d.id]))};
}
async function addEbooks(files,sorted){
 files=[...files].filter(f=>EB_RE.test(f.name)||/epub|pdf|mobipocket|text\/plain|^audio\//.test(f.type));
 if(!files.length){toast('Those aren’t EPUB, PDF, Kindle, comic, text or audiobook files.');return}
 if(!canEdit){toast('Only people who can edit this library can add books.');return}
 // the files of one audiobook, picked or dropped together
 if(!sorted&&assets&&window.__STORYTIME_STANDALONE&&files.filter(audIsPart).length>1){const {groups,rest}=await audGroups(files);
  if(groups.length){if(rest.length)await addEbooks(rest,true);await addAudioGroups(groups);return}}
 // readable files are added and ready to open; the rest (PDF, Kindle) work as before
 const readable=assets?files.filter(f=>fileKind(f)):[],rest=files.filter(f=>!readable.includes(f));
 if(readable.length){await addReadable(readable);if(!rest.length)return}
 files=rest;
 if(files.length===1&&!readable.length){openBook();await ebookIntoForm(files[0]);return}
 const have=new Set([...books.values()].map(b=>(b.title+'|'+b.author).toLowerCase()));
 let added=0,skipped=0,failed=[],fileErr='';const why=[];
 for(const [i,f] of files.entries()){
  toast(`Reading ${i+1} of ${files.length}: ${f.name}`);
  try{const m=await readEbook(f);const key=(m.title+'|'+m.author).toLowerCase();if(have.has(key)){skipped++;continue}
   let cover='';if(m.cover&&assets){try{cover=(await assets.upload(await toCoverBlob(m.cover),{type:'image/jpeg'})).id}catch(e){}}
   let file=null;try{file=await uploadBookFile(f)}catch(e){fileErr=e&&e.message;why.push(`${fileDesc(f)}: keeping it: ${errText(e)}`)}
   const b=clean({...Object.fromEntries(EB_FIELDS.map(k=>[k,m[k]])),format:'E-book',status:'unread',cover,file});
   await put(newId(),b);have.add(key);added++;if(col)await new Promise(r=>setTimeout(r,150));
  }catch(e){failed.push(f.name);why.push(`${fileDesc(f)}: reading it: ${errText(e)}`)}
 }
 const sum=`Added ${added} ebook${added===1?'':'s'}`+(skipped?` · ${skipped} already in your library`:'')+(failed.length?` · couldn’t read ${failed.length}`:'')+'.'+(fileErr?' '+fileErr:'');
 if(why.length)toastErr(sum,'Adding ebook files',why);else toast(sum);
}
$('ebMany').addEventListener('change',async e=>{const fs=[...e.target.files];e.target.value='';await addEbooks(fs)});
/* ---- a whole folder: dropped on the page, or picked with More → Add a folder ---- */
// every book, comic and audiobook in it and its folders, in name order (so a series comes in issue by issue);
// the folder names come along, so a comic in "Saga/" knows its series
const FOLDER_MAX=2000;
const relPath=f=>f&&(f.stPath||f.webkitRelativePath)||'';
// the files under dropped folders (a plain function, so the tests can give it folders of their own)
function folderFiles(ents){return (async()=>{
 const out=[];let more=false,failed=0;
 const walk=async(ent,path)=>{
  if(out.length>=FOLDER_MAX){more=true;return}
  if(!ent||/^\./.test(ent.name)||ent.name==='__MACOSX')return;
  if(ent.isFile){const f=await new Promise((res,rej)=>ent.file(res,rej)).catch(()=>null);if(!f)failed++;
   if(f){try{Object.defineProperty(f,'stPath',{value:path+(f.name||ent.name)})}catch(e){}out.push(f)}return}
  if(!ent.isDirectory)return;
  const rd=ent.createReader();let batch;
  do{batch=await new Promise((res,rej)=>rd.readEntries(res,rej)).catch(()=>{failed++;return []});for(const c of batch)await walk(c,path+ent.name+'/')}while(batch.length&&out.length<FOLDER_MAX)};
 for(const e of ents)await walk(e,'');
 return {files:out,more,failed}})()}
function folderName(files){const p=relPath(files[0]);return p.includes('/')?p.split('/')[0]:''}
async function addFolder(files,more){
 if(!canEdit){toast('Only people who can edit this library can add books.');return}
 const name=folderName(files);
 // a readme or notes file beside the comics isn't a book
 const note=f=>/\.txt$/i.test(f.name)&&(/^(read[ _-]?me|license|licence|notes?|info|changelog|credits|comicinfo|scanner|release)\b/i.test(f.name)||f.size<1500);
 const fs=files.filter(f=>(EB_RE.test(f.name)||/^audio\//.test(f.type))&&!note(f)&&!/(^|\/)(\.|__MACOSX\/)/.test(relPath(f))).sort((a,b)=>relPath(a).localeCompare(relPath(b),undefined,{numeric:true,sensitivity:'base'}));
 // an audiobook in parts (a folder of numbered MP3s) is one book, not dozens
 const {groups}=await audGroups(fs),dirOf=f=>relPath(f).split('/').slice(0,-1).join('/');
 if(groups.length){const inG=new Set(groups.flatMap(g=>g.files));for(let i=fs.length-1;i>=0;i--)if(inG.has(fs[i]))fs.splice(i,1);
  // a picture beside the files is the cover, for files without one inside
  for(const g of groups){const d=dirOf(g.files[0]),ps=files.filter(f=>/\.(jpe?g|png|webp)$/i.test(f.name)&&(dirOf(f)===d||d.startsWith(dirOf(f)+'/')));g.pic=ps.find(f=>/cover|folder|front/i.test(f.name))||ps[0]||null}}
 if(!fs.length&&!groups.length){toast(name?`No books, comics or audiobooks in “${name}”.`:'No books, comics or audiobooks in that folder.');return}
 // the same folder again: what's already in the library isn't opened again: the same file name and size, or
 // a renamed file of the same size whose name still names the same book
 const kept=new Set(),bySize=new Map();
 for(const b of books.values())if(b.file&&b.file.size)for(const sz of [b.file.size,b.file.alt].filter(Boolean)){kept.add(b.file.name+'|'+sz);(bySize.get(sz)||bySize.set(sz,[]).get(sz)).push(b)}
 const isKept=f=>kept.has(keptName(f.name)+'|'+f.size)||(bySize.get(f.size)||[]).some(b=>sameBookFile(f.name,b));
 const total=fs.length;for(let i=fs.length-1;i>=0;i--)if(isKept(fs[i]))fs.splice(i,1);
 const had=total-fs.length,skipped=files.length-total-groups.reduce((a,g)=>a+g.files.length,0);
 for(let i=groups.length-1;i>=0;i--)if(kept.has((stripName(groups[i].name)||'book')+'|'+audGroupSize(groups[i])))groups.splice(i,1);
 if(!fs.length&&!groups.length){toast(name?`Everything in “${name}” is already in your library.`:'Everything in that folder is already in your library.');return}
 if(!fs.length){await addAudioGroups(groups);return}
 toast(had?(name?`Adding ${fs.length} new from “${name}” (${had} already in your library)…`:`Adding ${fs.length} new from the folder (${had} already in your library)…`)
  :name?`Adding ${fs.length} from “${name}”…`:`Adding ${fs.length} from the folder…`);
 await new Promise(r=>setTimeout(r,600));
 await addEbooks(fs,true);
 if(groups.length)await addAudioGroups(groups);
 const later=[];
 if(more)later.push(`Only the first ${FOLDER_MAX} files in the folder were looked at.`);
 if(skipped>0)later.push(skipped===1?'Left out 1 other file (a picture, a note or the like).':`Left out ${skipped} other files (pictures, notes and the like).`);
 later.forEach((m,i)=>setTimeout(()=>toast(m),11000+i*6000))}
$('ebDir').addEventListener('change',async e=>{const fs=[...e.target.files];e.target.value='';$('moreMenu').open=false;if(fs.length)await addFolder(fs,false)});
// drag ebook files anywhere onto the page
let dragDepth=0;
const hasFiles=e=>[...(e.dataTransfer?.types||[])].includes('Files');
addEventListener('dragenter',e=>{if(!hasFiles(e)||!canEdit)return;dragDepth++;$('dropzone').hidden=false});
addEventListener('dragleave',e=>{if(!hasFiles(e))return;dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)$('dropzone').hidden=true});
addEventListener('dragover',e=>{if(hasFiles(e)&&canEdit)e.preventDefault()});
addEventListener('drop',e=>{if(!hasFiles(e))return;dragDepth=0;$('dropzone').hidden=true;
 if($('cov').classList.contains('on')){if(!e.target.closest||!e.target.closest('#covDrop')){e.preventDefault();e.stopPropagation();addCoverFiles(e.dataTransfer.files)}return}
 // a folder (or several): everything in them; its entries have to be taken now, before the drop is over
 {const ents=[...(e.dataTransfer.items||[])].map(i=>i.kind==='file'&&i.webkitGetAsEntry?i.webkitGetAsEntry():null).filter(Boolean);
  if(ents.some(x=>x.isDirectory)&&!$('m').classList.contains('on')){e.preventDefault();e.stopPropagation();
   toast('Looking through the folder…');folderFiles(ents).then(r=>!r.files.length&&r.failed?toast(window.__STORYTIME_FLATPAK?'Storytime can’t open a folder dragged in from there. Use More → Add a folder to pick it, or move it into Downloads first.':'That folder couldn’t be read. Try More → Add a folder to pick it instead.'):addFolder(r.files,r.more)).catch(()=>toast('That folder couldn’t be read.'));return}}
 const fs=[...e.dataTransfer.files];const eb=fs.filter(f=>EB_RE.test(f.name));
 if(!eb.length){if(!e.target.closest||!e.target.closest('#cvPrev,#covDrop')){e.preventDefault();
   const imgs=fs.filter(f=>/^image\//.test(f.type));if(imgs.length&&canEdit&&!$('m').classList.contains('on')){e.stopPropagation();if($('cov').classList.contains('on'))addCoverFiles(imgs);else openCovers(imgs)}}
  return} // images dropped on the book editor's cover box are handled there
 e.preventDefault();e.stopPropagation();
 if(eb.length===1&&$('m').classList.contains('on'))ebookIntoForm(eb[0]);else addEbooks(eb);
},true);

