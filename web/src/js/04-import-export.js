/* ---------- import / export ---------- */
// (Excel separates with ; or tabs where the comma is the decimal sign)
function parseCSV(t,sep=','){
 const rows=[];let row=[],cell='',q=false;
 for(let i=0;i<t.length;i++){const c=t[i];
  if(q){if(c==='"'){if(t[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c}
  // (a quote only starts a quoted cell at its beginning: 12" Records is just a title)
  else if(c==='"'&&!cell.trim()){q=true;cell=''}else if(c===sep){row.push(cell);cell=''}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&t[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}
  else cell+=c}
 if(cell||row.length){row.push(cell);rows.push(row)}
 return rows.filter(r=>r.some(x=>x.trim()));
}
// rows of a CSV (first row = headings) → plain book records. Understands Goodreads and
// StoryGraph exports as they come, and any list with a Title column.
const IMPORT_STATUS={'read':'read','finished':'read','completed':'read','done':'read','on hold':'reading','in progress':'reading','want to buy':'wishlist','owned':'unread','currently-reading':'reading','currently reading':'reading','reading':'reading','paused':'reading',
 'to-read':'tbr','to read':'tbr','tbr':'tbr','want-to-read':'tbr','want to read':'tbr','interested':'interested','wishlist':'wishlist','unread':'unread',
 'on the shelf':'unread','lent':'lent','lent out':'lent','dnf':'dnf','did-not-finish':'dnf','did not finish':'dnf','abandoned':'dnf'};
const SHELF_SKIP=/^(read|to-read|currently-reading|did-not-finish|dnf|paused|favou?rites?|owned|owned-books|books-i-own|my-books|kindle|ebooks?|audiobooks?|library|wishlist|tbr|\d{4}.*)$/i;
function importFormat(v){
 const f=String(v||'').toLowerCase();if(!f)return '';
 if(/audio/.test(f))return 'Audiobook';
 if(/kindle|e-?book|digital|nook|kobo|epub|pdf|tandem|mobi|azw/.test(f))return 'E-book';
 if(/paperback|mass market|trade/.test(f))return 'Paperback';
 if(/hardcover|hardback|board book|library binding/.test(f))return 'Hardcover';
 return '';
}
const importHead=h=>String(h||'').replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[_]+/g,' ').replace(/\s+/g,' ');
// "Imported 12 books from Goodreads, skipping 3 already on the shelf." (kept to a few shapes, so it can be translated)
const importedMsg=(n,src,skip,noFile)=>{const bk=`Imported ${n} book${n===1?'':'s'}${src?' from '+src:''}`;
 return noFile&&src?`${bk}; ${noFile} ebook${noFile===1?' was':'s were'} too big to attach.`:skip?`${bk}, skipping ${skip} already on the shelf.`:bk+'.'};
const stoppedMsg=(n,full)=>`Stopped after ${n} book${n===1?'':'s'}: ${full?'the library is full.':'please try again in a moment.'}`;
/* Which comes first in dates like 03/04/2024? One day above 12 anywhere in the file settles it, and dots mean the day.
   Otherwise it's {day, sure:false}: this computer's own habit, for you to check. ISO dates don't need any of this */
const DATE_DMY=/^(\d{1,2})([-\/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/;
function dateOrder(cells,lang){
 let a=0,b=0,dots=0,open=0;
 for(const c of cells){const m=DATE_DMY.exec(String(c||'').trim());if(!m)continue;const x=+m[1],y=+m[3];
  if(x>12&&y<=12)a++;else if(y>12&&x<=12)b++;else if(m[2]==='.')dots++;else if(x!==y)open++}
 if(a!==b)return {day:a>b,sure:true};
 if(dots)return {day:true,sure:true};
 return {day:!/^en-(US|PH)$|^en$/i.test(String(lang||'')),sure:!open};
}
const importLang=()=>typeof navigator==='undefined'?'':navigator.language;
function importRows(rows,dayFirst){
 const head=rows[0].map(importHead);
 const ix=(...names)=>{for(const n of names){const i=head.indexOf(n);if(i>=0)return i}return -1};
 const source=head.includes('read status')||head.includes('isbn/uid')||head.includes('star rating')?'StoryGraph':head.includes('exclusive shelf')||head.includes('book id')?'Goodreads':head.includes('title sort')||head.includes('author sort')||head.includes('series index')?'Calibre':'';
 const m={title:ix('title','book title'),author:ix('author','authors','author(s)','author name','author names','primary author'),
  isbn:ix('isbn13','isbn 13','isbn','isbn/uid','isbn10','isbn 10'),isbn10:ix('isbn','isbn10','isbn 10'),
  year:ix('original publication year','year published','publication year','published year','year','published','publication date','release date','pubdate'),identifiers:ix('identifiers'),formats:ix('formats'),
  pages:ix('number of pages','pages','page count','num pages','total pages'),publisher:ix('publisher'),
  rating:ix('my rating','star rating','rating','your rating','user rating','stars'),
  shelf:ix('exclusive shelf','read status','reading status','status','shelf'),
  genre:ix('genre','genres'),shelves:ix('bookshelves','tags','shelves','lists'),desc:ix('description','summary','synopsis',...(source==='Calibre'?['comments']:[])),review:ix('my review','review','notes','thoughts'),pnotes:ix('private notes'),
  location:ix('location','shelf location'),added:ix('date added','added','added at','added on','created at'),
  finished:ix('date read','last date read','finished','date finished','finish date','finished at','finished on','date completed','completed','end date','read date'),
  datesRead:ix('dates read'),started:ix('started','date started','start date','started at','started on'),progress:ix('progress'),
  mode:ix('mode'),format:ix('format','binding','edition format','reading format','read format'),series:ix('series','series name'),moods:ix('moods','mood'),pace:ix('pace'),seriesN:ix('seriesn','series number','series index','series #','number in series','book number'),readCount:ix('read count'),
  mins:ix('mins'),narrator:ix('narrator'),lentTo:ix('lentto','lent to'),lentDue:ix('lentdue','due back')};
 // dates as written: "2024/03/14", "2024-3-4", "2024-03-14T00:00:00+00:00" keep their day in every time zone
 // (day or month first: as the file itself shows, or as asked for)
 const order=typeof dayFirst==='boolean'?{day:dayFirst,sure:true}:dateOrder(rows.slice(1).flatMap(r=>['added','finished','started','lentDue'].map(k=>m[k]>=0?r[m[k]]:'')),importLang());
 const dt=v=>{const t=String(v||'').trim();if(!t)return null;const m=t.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if(m){const y=+m[1],mo=+m[2],da=+m[3];return mo>=1&&mo<=12&&da>=1&&da<=31?`${m[1]}-${String(mo).padStart(2,'0')}-${String(da).padStart(2,'0')}`:null}
  const s=DATE_DMY.exec(t);
  if(s){let da=+(order.day?s[1]:s[3]),mo=+(order.day?s[3]:s[1]),y=+s[4];if(mo>12&&da<=12)[da,mo]=[mo,da];if(s[4].length===2)y+=y>new Date().getFullYear()%100+1?1900:2000;
   return mo>=1&&mo<=12&&da>=1&&da<=31?`${y}-${String(mo).padStart(2,'0')}-${String(da).padStart(2,'0')}`:null}
  const x=new Date(t);return isNaN(x)?null:ymd(x)};
 const isbnOk=v=>{const d=String(v||'').replace(/[^\dXx]/g,'');return /^(\d{9}[\dXx]|\d{13})$/.test(d)?d:''};
 const plain=h=>String(h||'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
 const books=rows.slice(1).map(r=>{
  const g=k=>m[k]>=0?String(r[m[k]]||'').trim().replace(/^="?(.*?)"?$/s,'$1').trim():'';
  // 3,5 is three and a half where the comma is the decimal sign
  const dec=k=>g(k).replace(/^(\d+),(\d{1,2})$/,'$1.$2');
  // StoryGraph keeps every reading as "start-end", newest last
  let started=dt(g('started')),finished=dt(g('finished'));
  const spans=g('datesRead').split(/,\s*/).filter(Boolean);
  if(spans.length){const [s1,e1]=spans[spans.length-1].split(/\s*-\s*(?=\d{4})/);started=started||dt(s1);finished=finished||dt(e1)}
  const reads=spans.slice(0,-1).map(sp=>{const [a,z]=sp.split(/\s*-\s*(?=\d{4})/);return {s:dt(a),f:dt(z)}}).filter(r=>r.f);
  const shelvesAll=g('shelves').split(/[,;]/).map(x=>x.trim()).filter(Boolean),shelves=shelvesAll.filter(x=>!SHELF_SKIP.test(x));
  const genre=g('genre')||shelves.find(x=>canonGenre(x,'')||canonGenre(x.replace(/-/g,' '),''))||'';
  // shelves (Goodreads), tags (StoryGraph, Calibre) become your tags; ones that are just the genre are left out
  // a favourites shelf is never the genre, but it is worth keeping as a tag
  const tagsIn=shelvesAll.filter(x=>x!==genre&&(!SHELF_SKIP.test(x)||/^favou?rites?$/i.test(x))).map(x=>x.replace(/-/g,' ')).filter(x=>!(GENRE_SET.has(canonGenre(x,''))&&canonGenre(x,'').toLowerCase()===x.toLowerCase()));
  // Goodreads only counts readings (no dates for the earlier ones): mark the book as a reread instead
  if(+g('readCount')>=2&&!reads.length&&!tagsIn.some(x=>/^re[- ]?read(s|ing)?$/i.test(x)))tagsIn.push('reread');
  const st=g('shelf').toLowerCase();
  const status=IMPORT_STATUS[st]||IMPORT_STATUS[st.replace(/_/g,'-')]||IMPORT_STATUS[st.replace(/[_-]+/g,' ')]||'unread';
  const added=dt(g('added'));
  // Calibre: "isbn:978…,goodreads:123" identifiers, ISO publication dates, ratings out of 10, "epub, pdf" formats
  const idIsbn=(g('identifiers').match(/isbn:([\dXx-]{10,17})/i)||[])[1]||'';
  const yv=dec('year'),yy=/^\d{4}-\d\d/.test(yv)?yv.slice(0,4):yv;
  const rec={moods:g('moods'),pace:g('pace'),series:g('series'),seriesN:dec('seriesN'),title:g('title'),author:g('author'),isbn:isbnOk(g('isbn'))||isbnOk(g('isbn10'))||isbnOk(idIsbn),year:+yy>=1000?yy:(/^\d{4}$/.test(yy)?'':yy),pages:dec('pages'),publisher:g('publisher'),
   rating:dec('rating'),status,genre:genre.replace(/-/g,' ').replace(/^\w/,c=>c.toUpperCase()).slice(0,60),
   desc:plain(g('desc')),notes:[plain(g('review')),plain(g('pnotes'))].filter(Boolean).join('\n\n'),location:g('location'),
   tags:tagsIn,started,finished:status==='read'||status==='dnf'?finished:null,reads,progress:g('progress'),mode:g('mode'),mins:g('mins'),narrator:g('narrator'),lentTo:g('lentTo'),lentDue:dt(g('lentDue'))||'',
   format:importFormat(g('format'))||importFormat(g('formats'))||(source?'':undefined),added:added?added+'T12:00:00.000Z':undefined};
  if(+g('readCount')>0)rec.times=+g('readCount');
  if(!rec.format)delete rec.format;
  return rec}).filter(b=>b.title);
 // Calibre stores ratings out of 10 in some exports
 if(source==='Calibre'&&books.some(b=>Number(b.rating)>5))books.forEach(b=>{if(b.rating)b.rating=Number(b.rating)/2});
 return {source,books,guessed:!order.sure,dayFirst:order.day};
}
// "Title — Author" or "Title by Author": the last dash, or else the last "by" ("Stand by Me by …")
function titleBy(l){const m=/^(.+)\s+(?:—|–|-)\s+(.+)$/.exec(l)||/^(.+)\s+by\s+(.+)$/i.exec(l);return m?[m[1],m[2]]:[l]}
// the rows of a list whose headings include a title, whichever way its columns are separated
function tableRows(t){
 let sep='';t=t.replace(/^\uFEFF?sep=(.)\r?\n/i,(_,c)=>{sep=c;return ''}); // (Excel's own note of what it is)
 const top=t.slice(0,t.search(/[\r\n]|$/)),titled=r=>!!r&&r.some(h=>['title','book title'].includes(importHead(h)));
 for(const s of sep?[sep]:[',',';','\t'])if(titled(parseCSV(top,s)[0])){const rows=parseCSV(t,s);return rows.length>1?rows:null}
 return null;
}
function toBooks(text,dayFirst){
 const t=text.replace(/^[\r\n ]+|\s+$/g,'');if(!t)return {source:'',books:[]};
 const rows=tableRows(t);
 if(rows){const r=importRows(rows,dayFirst);return {...r,books:r.books.map(b=>b.times?{...clean(b),times:b.times}:clean(b)),cut:r.books.filter(b=>b.notes.length>NOTES_MAX).length}}
 return {source:'',books:t.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>{const [title,author]=titleBy(l);return clean({title,author})}).filter(b=>b.title)};
}
/* ---- books you already have ---- */
// which of your books each one in the file is: by ISBN, by title and author, then by a title written another way
// ("Circe" and "Circe: A Novel"). Numbers in the titles have to agree, or volume 2 would pass for volume 1
const bookKey=b=>(b.title+'|'+b.author).toLowerCase();
const titleNums=t=>(titleWords(t).match(/\d+|\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g)||[]).join();
function importMatcher(have){
 const isbns=new Map(),keys=new Map(),by=new Map(),who=b=>entKey(splitAuthors(b.author)[0]||''),add=(m,k,x)=>{if(k)(m.get(k)||m.set(k,[]).get(k)).push(x)};
 for(const [id,b] of have){add(isbns,b.isbn,[id,b]);add(keys,bookKey(b),[id,b]);if(b.author)add(by,who(b),[id,b])}
 const audio=b=>b.format==='Audiobook';
 return x=>{
  // (of a paper copy and an audiobook, the one of the same kind)
  const of=l=>l&&l.length?(l.find(([,b])=>audio(b)===audio(x))||l[0])[0]:null;
  return of(isbns.get(x.isbn))||of(keys.get(bookKey(x)))||(x.author?of((by.get(who(x))||[]).filter(([,b])=>
   titleFit({title:x.title},b.title)>=2&&titleNums(x.title)===titleNums(b.title)&&(x.seriesN==null||b.seriesN==null||x.seriesN===b.seriesN))):null)};
}
// What a newer export adds to a book you have. Blanks are filled in, a finished book is marked read, and a new finish
// is one more reading; nothing you wrote or chose here is replaced, except ratings if you ask for the file's
const sameRead=(a,b)=>Math.abs(new Date(a+'T12:00')-new Date(b+'T12:00'))<14*864e5; // (sites differ by some days: the day you finished, or the day you said so)
const blankVal=v=>v==null||v===''||(Array.isArray(v)&&!v.length);
function importUpdate(b,x,fileRatings){
 const o={...b},what=[],had=finishes(b).map(r=>r.f);
 // (a file that counts as many readings as you have here knows of no other: its date is just a different one)
 const fresh=f=>f&&!(x.times&&had.length>=x.times)&&!had.some(h=>sameRead(h,f));
 const back=(s,f)=>{o.reads=[...(o.reads||[]),{s:s&&s<=f?s:null,f}];had.push(f);if(!what.includes('dates'))what.push('dates')};
 for(const r of x.reads||[])if(fresh(r.f))back(r.s,r.f);
 const f=x.finished,to=(st,s,end)=>{if(o.status!==st&&o.status!=='lent'){o.status=st;if(st==='read'&&!what.includes('status'))what.push('status')}
  o.started=s&&(!end||s<=end)?s:null;o.finished=end||null;if(end&&!what.includes('status')&&!what.includes('dates'))what.push('dates')};
 if(x.status==='read'){
  if(f&&fresh(f)){
   if(hasRead(b)&&b.finished){if(f>b.finished){back(b.started,b.finished);to('read',x.started,f)}else back(x.started,f)}
   // reading it again since then: that finish was an earlier one
   else if(b.status==='reading'&&b.started&&b.started>f)back(x.started,f);
   else if(b.status==='dnf'&&b.finished&&b.finished>f)back(x.started,f);
   else to('read',x.started||b.started,f)}
  // no date: only that it was read, which a book you've read before already says
  else if(!f&&!had.length&&!['read','lent','dnf'].includes(b.status))to('read',b.started,null)}
 else if(x.status==='dnf'&&!hasRead(b)&&!had.length&&!['dnf','lent'].includes(b.status)){o.status='dnf';o.finished=f||null;what.push('status')}
 else if(x.status==='reading'&&!hasRead(b)&&!['reading','dnf','lent'].includes(b.status)){o.status='reading';o.started=x.started||b.started||null;what.push('status')}
 if(!o.started&&x.started&&o.finished&&f&&sameRead(o.finished,f)&&x.started<=o.finished){o.started=x.started;if(!what.length)what.push('dates')}
 // Goodreads has whole stars only: its 4 is no news about your 4.25
 const other=x.rating>0&&b.rating>0&&x.rating!==b.rating&&!(Number.isInteger(x.rating)&&Math.abs(x.rating-b.rating)<=.5);
 if(x.rating>0&&(!b.rating||(other&&fileRatings))){o.rating=x.rating;what.push('rating')}
 const n0=String(b.notes||'').trim(),n1=String(x.notes||'').trim();
 if(n1&&n1!==n0&&(!n0||n1.startsWith(n0))){o.notes=n1;what.push('review')}
 let more=false;const fill=k=>{if(blankVal(b[k])&&!blankVal(x[k])){o[k]=x[k];more=true}};
 for(const k of ['author','isbn','year','pages','publisher','genre','location','narrator','mins','pace','moods','desc','tags'])fill(k);
 if(blankVal(b.series)){fill('series');if(o.series&&x.seriesN!=null)o.seriesN=x.seriesN}else if(b.series===x.series)fill('seriesN');
 if(more)what.push('details');
 if(o.status==='read'&&b.status!=='read')o.progress=fullOf(o);
 return {b:what.length?clean({...o,added:b.added}):null,what,other};
}
/* ---- the import window ---- */
let ioOld=[],ioOrder=null; // [your book's id, the file's] for books you already had, and how you said its dates are written
const IO_SHOW=200;
function ioReset(){ioOld=[];ioOrder=null;$('ioUp').hidden=true;$('ioDates').hidden=true;$('ioText').hidden=false;$('ioHint').hidden=false;$('ioUpGo').hidden=true;$('ioUpGo').disabled=false}
// (several rows of the file can be the same book: each adds to what the one before it made)
function ioUpdates(tick){
 const m=new Map();let other=0;
 for(const [id,x] of ioOld){const b=books.get(id);if(!b)continue;const e=m.get(id)||{id,old:b,b,what:[]},r=importUpdate(e.b,x,tick);if(r.other)other++;
  if(r.b){e.b=r.b;e.what=[...new Set([...e.what,...r.what])];m.set(id,e)}}
 return {list:[...m.values()],other};
}
function ioDrawUp(){
 const {list,other}=ioUpdates($('ioRate').checked),n=list.length;
 const say=e=>e.what.flatMap(w=>w==='status'?[STATUS[e.b.status],e.b.status==='read'&&e.b.finished?'Finished '+fmtD(e.b.finished):''].filter(Boolean):w==='dates'?'Reading dates':w==='rating'?'★ '+fmtR(e.b.rating):w==='review'?'Review':'Details');
 $('ioUpSub').textContent=n?`This file has something new about ${n} book${n===1?'':'s'} you already have. Blanks are filled in and new reading dates are added; your own notes and highlights stay as they are.`:'Some ratings in this file differ from yours.';
 $('ioUpList').innerHTML=list.slice(0,IO_SHOW).map(e=>`<li><b data-noi18n>${esc(e.b.title)}</b> ${say(e).map(t=>`<span>${esc(t)}</span>`).join(' ')}</li>`).join('')+(n>IO_SHOW?`<li class="hint">${esc(`and ${n-IO_SHOW} more`)}</li>`:'');
 $('ioRateRow').hidden=!other;$('ioRateN').textContent=`Use the file’s ratings where they differ from yours (${other})`;
 $('ioUpGo').disabled=!n;$('ioUpGo').textContent=n===1?'Update 1 book':`Update ${n} books`;
 return n+other;
}
$('ioRate').onchange=ioDrawUp;
$('ioUpGo').onclick=async()=>{
 const {list}=ioUpdates($('ioRate').checked),done=[];$('ioUpGo').disabled=true;$('ioRate').disabled=true;
 // (what each book is now, in case it changed while this was open)
 try{for(const e of list){$('ioMsg').textContent=`Updating ${done.length+1} of ${list.length}…`;await put(e.id,e.b);done.push(undoOf(e.id,e.old,e.b));await importRest(120)}
  $('io').classList.remove('on')}
 catch(err){$('ioMsg').textContent=stoppedMsg(done.length,err&&err.code==='quota_exceeded')}
 finally{$('ioUpGo').disabled=false;$('ioRate').disabled=false}
 if(done.length)toast(done.length===1?'Updated 1 book.':`Updated ${done.length} books.`,async()=>{for(const u of done){await u();await importRest(120)}});
};
// a pause between saves for the shared library in Claude; Storytime's own server needs none
const importRest=ms=>col&&!window.__STORYTIME_STANDALONE?new Promise(r=>setTimeout(r,ms)):null;
$('importBtn').onclick=()=>{ioReset();
 $('ioTitle').textContent='Import books';$('ioGo').hidden=false;$('ioFile').hidden=false;$('ioCalRow').hidden=false;$('ioFile').value='';$('ioText').value='';$('ioText').readOnly=false;$('ioMsg').textContent='';
 $('ioHint').textContent='Choose a Goodreads export (My Books → Import and export → Export library), a StoryGraph export (Manage account → Export StoryGraph library) or a Calibre catalog (Convert books → Create a catalog → CSV), and your shelves, ratings, reviews and dates come across. You can also paste any CSV with a Title column, or one book per line (“Title — Author”).';
 $('io').classList.add('on');$('ioText').focus();
};
$('ioFile').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;ioOrder=null;$('ioDates').hidden=true;$('ioMsg').textContent='';$('ioText').value=plainText(await f.arrayBuffer())});
$('ioText').addEventListener('input',()=>{ioOrder=null;$('ioDates').hidden=true});
$('ioOrder').onchange=()=>{ioOrder=$('ioOrder').value==='day'};
$('ioClose').onclick=()=>$('io').classList.remove('on');
$('ioGo').onclick=async()=>{
 const {source,books:list,guessed,dayFirst,cut}=toBooks($('ioText').value,ioOrder??undefined);if(!list.length){$('ioMsg').textContent='No books found in that text.';return}
 // nothing in the file tells whether 03/04 is in March or April: ask, with this computer's habit filled in
 if(guessed){ioOrder=dayFirst;$('ioOrder').value=dayFirst?'day':'month';$('ioDates').hidden=false;$('ioMsg').textContent='Check the order of the dates, then choose Import books again.';$('ioOrder').focus();return}
 const have=importMatcher(books),seen=new Set(),isbns=new Set();ioOld=[];
 const fresh=list.filter(b=>{const id=have(b);if(id){ioOld.push([id,b]);return false}
  if(seen.has(bookKey(b))||(b.isbn&&isbns.has(b.isbn)))return false;seen.add(bookKey(b));if(b.isbn)isbns.add(b.isbn);return true});
 $('ioGo').disabled=true;let n=0;
 try{for(const {times,...b} of fresh){await put(newId(),b);n++;$('ioMsg').textContent=`Importing ${n} of ${fresh.length}…`;await importRest(120)}
  const msg=cut?(cut===1?'1 review was too long to keep whole.':`${cut} reviews were too long to keep whole.`):'';
  $('ioRate').checked=false;
  if(ioDrawUp()){$('ioTitle').textContent='Update books you already have';for(const k of ['ioText','ioHint','ioFile','ioCalRow','ioDates','ioGo'])$(k).hidden=true;$('ioUp').hidden=false;$('ioUpGo').hidden=false;
   $('ioMsg').innerHTML=[n?importedMsg(n,source,0):'',msg].filter(Boolean).map(t=>`<span>${esc(t)}</span>`).join(' ');$('ioUpGo').disabled?$('ioRate').focus():$('ioUpGo').focus()}
  else{$('io').classList.remove('on');toast(msg||importedMsg(n,source,list.length-fresh.length))}}
 catch(err){$('ioMsg').textContent=stoppedMsg(n,err&&err.code==='quota_exceeded')}
 finally{$('ioGo').disabled=false}
};

/* ---------- a Calibre library folder ----------
   Calibre keeps a metadata.opf next to each book ("Author/Title (12)/metadata.opf"), with cover.jpg and the
   book's files beside it, so the folder can be read without Calibre's database. */
function calibreOPF(xml){
 const doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))return null;
 const all=t=>[...doc.getElementsByTagNameNS('*',t)],txt=t=>(all(t)[0]?.textContent||'').trim();
 const meta=n=>{const m=all('meta').find(e=>e.getAttribute('name')===n);return m?m.getAttribute('content')||'':''};
 const role=e=>e.getAttribute('opf:role')||e.getAttributeNS('*','role')||e.getAttribute('role')||'aut';
 const authors=all('creator').filter(e=>role(e)==='aut').map(e=>e.textContent.trim()).filter(Boolean);
 let isbn='';for(const e of all('identifier')){const sch=(e.getAttribute('opf:scheme')||e.getAttribute('scheme')||'').toLowerCase(),v=e.textContent.trim();
  const m=v.match(/^(?:urn:)?isbn:([\dXx-]+)$/i);const d=(sch==='isbn'?v:m?m[1]:'').replace(/[^\dXx]/g,'');if(/^(\d{9}[\dXx]|\d{13})$/.test(d)){isbn=d;break}}
 const subjects=all('subject').map(e=>e.textContent.trim()).filter(Boolean);
 let genre='';const tags=[];for(const x of subjects){const g=canonGenre(x,'');if(!genre&&g&&!/^Other/.test(g))genre=g;else tags.push(x)}
 const date=txt('date'),yr=/^\d{4}/.test(date)&&!date.startsWith('0101')?date.slice(0,4):'';
 const r=parseFloat(meta('calibre:rating'));
 return {title:txt('title'),author:authors.join(' & '),isbn,year:yr,publisher:txt('publisher'),genre,tags,
  series:meta('calibre:series'),seriesN:meta('calibre:series_index'),rating:r>0?Math.round(r)/2:'',status:'unread',format:'E-book'};
}
async function readCalibreFolder(files){
 const dirs=new Map();
 for(const f of files){const p=f.webkitRelativePath||f.name,i=p.lastIndexOf('/'),d=i<0?'':p.slice(0,i);(dirs.get(d)||dirs.set(d,[]).get(d)).push(f)}
 const out=[];
 for(const fs of dirs.values()){
  const opf=fs.find(f=>f.name==='metadata.opf');if(!opf)continue;
  const rec=calibreOPF(await opf.text());if(!rec||!rec.title)continue;
  const cover=fs.find(f=>/^cover\.(jpe?g|png)$/i.test(f.name))||null;
  const book=fs.find(f=>/\.epub$/i.test(f.name))||fs.find(f=>/\.txt$/i.test(f.name))||null;
  out.push({rec,cover,book});
 }
 return out;
}
$('ioCal').addEventListener('change',async e=>{
 const files=[...e.target.files];e.target.value='';if(!files.length)return;
 $('ioMsg').textContent='Reading your Calibre library…';
 let found;try{found=await readCalibreFolder(files)}catch(err){found=[]}
 if(!found.length){$('ioMsg').textContent='No Calibre books found there. Choose the folder that holds metadata.db.';return}
 const key=b=>(b.title+'|'+b.author).toLowerCase(),seen=new Set([...books.values()].map(key)),isbns=new Set([...books.values()].map(b=>b.isbn).filter(Boolean));
 const fresh=found.filter(({rec})=>{const b=clean(rec);if(seen.has(key(b))||(b.isbn&&isbns.has(b.isbn)))return false;seen.add(key(b));if(b.isbn)isbns.add(b.isbn);return true});
 $('ioGo').disabled=true;$('ioCal').disabled=true;let n=0,noFile=0;
 try{for(const it of fresh){
   $('ioMsg').textContent=`Importing ${n+1} of ${fresh.length}…`;
   const b=clean(it.rec);
   if(it.cover&&assets)try{b.cover=(await assets.upload(await toCoverBlob(it.cover),{type:'image/jpeg'})).id}catch(e){if(e&&e.code==='quota_or_state')throw e}
   if(it.book&&assets)try{b.file=await uploadBookFile(it.book)}catch(e){noFile++}
   await put(newId(),b);n++;await importRest(150)}
  $('io').classList.remove('on');
  toast(importedMsg(n,'Calibre',found.length-fresh.length,noFile))}
 catch(err){$('ioMsg').textContent=stoppedMsg(n,err&&(err.code==='quota_or_state'||err.code==='quota_exceeded'))}
 finally{$('ioGo').disabled=false;$('ioCal').disabled=false}
});

/* ---------- Audiobookshelf ----------
   Read through the local server (/api/abs), since the server is usually plain http on the home network.
   The API key is only held in this dialog while it is open. */
const absCall=async(path,blob)=>{const r=await fetch('/api/abs',{method:'POST',headers:{'X-Storytime':'1','Content-Type':'application/json'},
  body:JSON.stringify({server:$('absServer').value.trim(),key:$('absKey').value.trim(),path})});
 if(!r.ok){const e=new Error(String(r.status));e.status=r.status;throw e}return blob?r.blob():r.json()};
const absErr=e=>e&&e.status===401?'Audiobookshelf didn’t accept that API key.':e&&e.status===400?'Type the server address, starting with http:// or https://, and the API key.':'Couldn’t reach Audiobookshelf at that address.';
// "The Expanse #3" (or "#3.5"), and several series joined with commas: the first one counts
const absSeries=s=>{const m=String(s||'').split(/,\s*/)[0].match(/^(.*?)\s*#\s*([\d.]+)\s*$/);return m?{series:m[1],seriesN:m[2]}:{series:String(s||'').split(/,\s*/)[0],seriesN:''}};
function absBook(it,pr){
 const md=(it.media&&it.media.metadata)||{},mins=Math.round(((it.media&&it.media.duration)||0)/60),gs=md.genres||[];
 let genre='';const tags=[];for(const x of gs){const g=canonGenre(x,'');if(!genre&&g&&!/^Other/.test(g))genre=g;else tags.push(x)}
 const day=ms=>ms?ymd(new Date(ms)):null;
 const b={title:md.title||'',author:md.authorName||'',...absSeries(md.seriesName),year:md.publishedYear||'',publisher:md.publisher||'',
  isbn:md.isbn||'',genre,tags,format:'Audiobook',mode:'time',mins:mins||null,status:'unread'};
 if(pr&&pr.isFinished){b.status='read';b.started=day(pr.startedAt);b.finished=day(pr.finishedAt||pr.lastUpdate)}
 else if(pr&&pr.progress>0){b.status='reading';b.started=day(pr.startedAt);b.progress=Math.round((pr.currentTime||0)/60);
  const p=Math.round(pr.progress*100);if(p>0)b.log=[{d:day(pr.lastUpdate)||today(),p}]}
 return b}
$('absBtn').onclick=()=>{$('moreMenu').open=false;$('absMsg').textContent='';$('absKey').value='';$('absLibRow').hidden=true;$('absGo').hidden=true;
 try{$('absServer').value=localStorage.getItem(LS+'-abs')||''}catch(e){}$('absDlg').classList.add('on');($('absServer').value?$('absKey'):$('absServer')).focus()};
const absShut=()=>{$('absKey').value='';$('absDlg').classList.remove('on')};
$('absClose').onclick=absShut;
$('absDlg').addEventListener('click',e=>{if(e.target===$('absDlg'))absShut()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('absDlg').classList.contains('on'))absShut()});
$('absConnect').onclick=async()=>{$('absMsg').textContent='Connecting…';$('absGo').hidden=true;$('absLibRow').hidden=true;
 try{const j=await absCall('/api/libraries'),libs=(j.libraries||[]).filter(l=>l.mediaType!=='podcast');
  try{localStorage.setItem(LS+'-abs',$('absServer').value.trim())}catch(e){}
  if(!libs.length){$('absMsg').textContent='That server has no audiobook libraries.';return}
  $('absLib').innerHTML=libs.map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');
  $('absLibRow').hidden=libs.length<2;$('absGo').hidden=false;$('absMsg').textContent='Connected. Choose Import audiobooks to bring them in.'}
 catch(e){$('absMsg').textContent=absErr(e)}};
$('absGo').onclick=async()=>{
 const lib=$('absLib').value;if(!/^[\w-]+$/.test(lib))return;$('absGo').disabled=true;$('absConnect').disabled=true;$('absMsg').textContent='Reading your audiobooks…';let n=0;
 try{
  const [items,me]=await Promise.all([absCall(`/api/libraries/${lib}/items?limit=0&minified=1`),absCall('/api/me')]);
  const prog=new Map((me.mediaProgress||[]).filter(p=>!p.episodeId).map(p=>[p.libraryItemId,p]));
  const list=(items.results||[]).map(it=>({it,b:clean(absBook(it,prog.get(it.id)))})).filter(x=>x.b.title);
  const key=b=>(b.title+'|'+b.author).toLowerCase(),seen=new Set([...books.values()].map(key));
  const fresh=list.filter(({b})=>{if(seen.has(key(b)))return false;seen.add(key(b));return true});
  for(const {it,b} of fresh){$('absMsg').textContent=`Importing ${n+1} of ${fresh.length}…`;
   if(assets&&/^[\w-]+$/.test(it.id))try{b.cover=(await assets.upload(await toCoverBlob(await absCall(`/api/items/${it.id}/cover`,true)),{type:'image/jpeg'})).id}catch(e){if(e&&e.code==='quota_or_state')throw e}
   await put(newId(),b);n++;await importRest(150)}
  $('absKey').value='';$('absDlg').classList.remove('on');
  toast(importedMsg(n,'Audiobookshelf',list.length-fresh.length))}
 catch(e){$('absMsg').textContent=n?stoppedMsg(n,e&&e.code==='quota_or_state'):absErr(e)}
 finally{$('absGo').disabled=false;$('absConnect').disabled=false}
};
// the desktop apps only: the request has to go through Storytime's own server on this computer
$('absBtn').hidden=!(window.__STORYTIME_STANDALONE&&/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname));
