/* ---------- import / export ---------- */
function parseCSV(t){
 const rows=[];let row=[],cell='',q=false;
 for(let i=0;i<t.length;i++){const c=t[i];
  if(q){if(c==='"'){if(t[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c}
  else if(c==='"')q=true;else if(c===','){row.push(cell);cell=''}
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
function importRows(rows){
 const head=rows[0].map(importHead);
 const ix=(...names)=>{for(const n of names){const i=head.indexOf(n);if(i>=0)return i}return -1};
 const source=head.includes('read status')||head.includes('isbn/uid')||head.includes('star rating')?'StoryGraph':head.includes('exclusive shelf')||head.includes('book id')?'Goodreads':head.includes('title sort')||head.includes('author sort')||head.includes('series index')?'Calibre':'';
 const m={title:ix('title','book title'),author:ix('author','authors','author(s)','author name','author names','primary author'),
  isbn:ix('isbn13','isbn 13','isbn','isbn/uid','isbn10','isbn 10'),isbn10:ix('isbn','isbn10','isbn 10'),
  year:ix('original publication year','year published','publication year','published year','year','published','publication date','release date','pubdate'),identifiers:ix('identifiers'),formats:ix('formats'),
  pages:ix('number of pages','pages','page count','num pages','total pages'),publisher:ix('publisher'),
  rating:ix('my rating','star rating','rating','your rating','user rating','stars'),
  shelf:ix('exclusive shelf','read status','reading status','status','shelf'),
  genre:ix('genre','genres'),shelves:ix('bookshelves','tags','shelves','lists'),review:ix('my review','review','notes','thoughts'),pnotes:ix('private notes'),
  location:ix('location','shelf location'),added:ix('date added','added','added at','added on','created at'),
  finished:ix('date read','last date read','finished','date finished','finish date','finished at','finished on','date completed','completed','end date','read date'),
  datesRead:ix('dates read'),started:ix('started','date started','start date','started at','started on'),progress:ix('progress'),
  mode:ix('mode'),format:ix('format','binding','edition format','reading format','read format'),series:ix('series','series name'),moods:ix('moods','mood'),pace:ix('pace'),seriesN:ix('seriesn','series number','series index','series #','number in series','book number'),readCount:ix('read count')};
 // dates as written: "2024/03/14", "2024-3-4", "2024-03-14T00:00:00+00:00" keep their day in every time zone
 const dt=v=>{const t=String(v||'').trim();if(!t)return null;const m=t.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if(m){const y=+m[1],mo=+m[2],da=+m[3];return mo>=1&&mo<=12&&da>=1&&da<=31?`${m[1]}-${String(mo).padStart(2,'0')}-${String(da).padStart(2,'0')}`:null}
  const x=new Date(t);return isNaN(x)?null:ymd(x)};
 const isbnOk=v=>{const d=String(v||'').replace(/[^\dXx]/g,'');return /^(\d{9}[\dXx]|\d{13})$/.test(d)?d:''};
 const plain=h=>String(h||'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
 const books=rows.slice(1).map(r=>{
  const g=k=>m[k]>=0?String(r[m[k]]||'').replace(/^="?|"$/g,'').trim():'';
  // StoryGraph keeps every reading as "start-end", newest last
  let started=dt(g('started')),finished=dt(g('finished'));
  const spans=g('datesRead').split(/,\s*/).filter(Boolean);
  if(spans.length){const [s1,e1]=spans[spans.length-1].split(/\s*-\s*(?=\d{4})/);started=started||dt(s1);finished=finished||dt(e1)}
  const reads=spans.slice(0,-1).map(sp=>{const [a,z]=sp.split(/\s*-\s*(?=\d{4})/);return {s:dt(a),f:dt(z)}}).filter(r=>r.f);
  const shelvesAll=g('shelves').split(/[,;]/).map(x=>x.trim()).filter(Boolean),shelves=shelvesAll.filter(x=>!SHELF_SKIP.test(x));
  const genre=g('genre')||shelves[0]||'';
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
  const yv=g('year'),yy=/^\d{4}-\d\d/.test(yv)?yv.slice(0,4):yv;
  const rec={moods:g('moods'),pace:g('pace'),series:g('series'),seriesN:g('seriesN'),title:g('title'),author:g('author'),isbn:isbnOk(g('isbn'))||isbnOk(g('isbn10'))||isbnOk(idIsbn),year:+yy>=1000?yy:(/^\d{4}$/.test(yy)?'':yy),pages:g('pages'),publisher:g('publisher'),
   rating:g('rating'),status,genre:genre.replace(/-/g,' ').replace(/^\w/,c=>c.toUpperCase()).slice(0,60),
   notes:[plain(g('review')),plain(g('pnotes'))].filter(Boolean).join('\n\n'),location:g('location'),
   tags:tagsIn,started,finished:status==='read'||status==='dnf'?finished:null,reads,progress:g('progress'),mode:g('mode'),
   format:importFormat(g('format'))||importFormat(g('formats'))||(source?'':undefined),added:added?added+'T12:00:00.000Z':undefined};
  if(!rec.format)delete rec.format;
  return rec}).filter(b=>b.title);
 // Calibre stores ratings out of 10 in some exports
 if(source==='Calibre'&&books.some(b=>Number(b.rating)>5))books.forEach(b=>{if(b.rating)b.rating=Number(b.rating)/2});
 return {source,books};
}
function toBooks(text){
 const t=text.trim();if(!t)return {source:'',books:[]};
 const rows=parseCSV(t);
 if(rows.length>1&&rows[0].some(h=>['title','book title'].includes(importHead(h)))){const r=importRows(rows);return {source:r.source,books:r.books.map(clean)}}
 return {source:'',books:t.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>{const [title,author]=l.split(/\s+(?:—|–|-|by)\s+/i);return clean({title,author})}).filter(b=>b.title)};
}
$('importBtn').onclick=()=>{
 $('ioTitle').textContent='Import books';$('ioGo').hidden=false;$('ioFile').hidden=false;$('ioText').value='';$('ioText').readOnly=false;$('ioMsg').textContent='';
 $('ioHint').textContent='Choose a Goodreads export (My Books → Import and export → Export library), a StoryGraph export (Manage account → Export StoryGraph library) or a Calibre catalog (Convert books → Create a catalog → CSV), and your shelves, ratings, reviews and dates come across. You can also paste any CSV with a Title column, or one book per line (“Title — Author”).';
 $('io').classList.add('on');$('ioText').focus();
};
$('ioFile').addEventListener('change',async e=>{const f=e.target.files[0];if(f)$('ioText').value=await f.text()});
$('ioClose').onclick=()=>$('io').classList.remove('on');
$('ioGo').onclick=async()=>{
 const {source,books:list}=toBooks($('ioText').value);if(!list.length){$('ioMsg').textContent='No books found in that text.';return}
 const key=b=>(b.title+'|'+b.author).toLowerCase(),seen=new Set([...books.values()].map(key)),isbns=new Set([...books.values()].map(b=>b.isbn).filter(Boolean));
 const fresh=list.filter(b=>{if(seen.has(key(b))||(b.isbn&&isbns.has(b.isbn)))return false;seen.add(key(b));if(b.isbn)isbns.add(b.isbn);return true});
 $('ioGo').disabled=true;let n=0;
 try{for(const b of fresh){await put(newId(),b);n++;$('ioMsg').textContent=`Importing ${n} of ${fresh.length}…`;if(col)await new Promise(r=>setTimeout(r,120))}
  $('io').classList.remove('on');toast(`Imported ${n} book${n===1?'':'s'}${source?' from '+source:''}${list.length>fresh.length?` · skipped ${list.length-fresh.length} already on the shelf`:''}.`)}
 catch(err){$('ioMsg').textContent=`Stopped after ${n} books: `+(err&&err.code==='quota_exceeded'?'the library is full.':'please try again in a moment.')}
 finally{$('ioGo').disabled=false}
};
