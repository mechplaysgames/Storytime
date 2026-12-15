/* ---------- a book's own page (#book/ID) ----------
   The cover on the left and what's known about the book beside it, with Read or Listen and Edit; below, the
   rest of its series, more by the same author, and more like it from your library. Opening a book anywhere
   (the shelf, the list, the covers, search, the series...) comes here; Edit opens the editor as before.
   It's drawn with the panels (see drawPanels), so a change to the book shows here straight away. */
let bookFrom='#library',bookTitle='';
const bookId=()=>{const m=/^#book\/(.+)$/.exec(location.hash);return m?decodeURIComponent(m[1]):''};
// a small cover with its title, for the rows below
const bpCard=(b,cur)=>`<button type="button" class="sbk bpk${cur?' cur':''}" data-bp="${esc(b.id)}"${cur?' aria-current="true"':''} aria-label="${esc(b.title)}${b.series&&b.seriesN!=null?', '+esc(serLabel(b)):''}">${b.seriesN!=null&&b.series?`<span class="n">${esc(serNum(b.seriesN))}</span>`:''}${coverHTML(b,'cv')}<span class="t">${esc(b.title)}</span><span class="st">${esc(b.status==='read'&&b.rating?'★ '+fmtR(b.rating):STATUS[b.status]||'')}</span></button>`;
const bpRow=(title,list,curId,more='')=>list.length?`<section class="bprow"><div class="serhead"><h3>${title}</h3>${more}</div><div class="serrowb">${list.map(b=>bpCard(b,b.id===curId)).join('')}</div></section>`:'';
// what's like this book: the same genre, shared moods and tags, the same pace (not the same author or series)
function likeThis(b,id){
 const mine=new Set([...(b.moods||[]),...(b.tags||[]).map(t=>'#'+t.toLowerCase())]),ak=entKey(splitAuthors(b.author)[0]||''),sk=b.series?serKey(b.series):'',kind=bookKind(b),out=[];
 for(const [oid,o] of books){if(oid===id)continue;const r=der(oid,o).row;
  if(kindOf(der(oid,o))!==kind)continue;if(sk&&r.series&&serKey(r.series)===sk)continue;if(ak&&entKey(splitAuthors(r.author)[0]||'')===ak)continue;
  let s=(b.genre&&r.genre===b.genre?3:0)+(b.pace&&r.pace===b.pace?1:0);
  for(const m of r.moods||[])if(mine.has(m))s++;for(const t of r.tags||[])if(mine.has('#'+t.toLowerCase()))s++;
  if(s>=3)out.push([s+(r.rating||0)/10,r])}
 return out.sort((x,y)=>y[0]-x[0]).slice(0,14).map(x=>x[1])}
function renderBookPage(){
 const id=bookId(),el=$('bookPage');if(!id||el.hidden)return;
 const raw=books.get(id);
 if(!raw){el.querySelector('.wrap').innerHTML=books.size||booted?`<p class="bpback"><button type="button" class="lnk" data-bpback>← Back</button></p><p class="hint">This book isn’t in the library any more.</p>`:'';return}
 const b={id,...raw},rows=[],dd=(k,v)=>v!==''&&v!=null?rows.push(`<div><dt>${k}</dt><dd>${v}</dd></div>`):0;
 const authors=splitAuthors(b.author||'');
 const authorLinks=authors.map(a=>`<button type="button" class="lnk" data-bpauthor="${esc(a)}">${esc(a)}</button>`).join(', ');
 const prog=b.status==='reading'||(pct(b)>0&&pct(b)<100&&b.status!=='read'&&b.status!=='dnf');
 dd('Status',`<span class="pill ${esc(b.status)}${loanLate(b)>0?' late':''}">${esc(STATUS[b.status]||'')}</span>${b.status==='lent'&&b.lentTo?' to '+esc(b.lentTo):''}${b.status==='lent'&&b.lentDue?` · ${esc(loanTxt(b))}`:''}`);
 if(prog)dd('Progress',`${esc(progTxt(b))}<div class="bar"><i style="width:${pct(b).toFixed(1)}%"></i></div>`);
 if(b.status==='read'&&b.finished)dd('Finished',esc(fmtD(b.finished))+(finishes(b).length>1?` · read ${finishes(b).length}×`:''));
 if(b.status==='dnf')dd('Stopped',esc(progTxt(b))+(b.dnfWhy?' · '+esc(b.dnfWhy):''));
 if(b.started&&b.status!=='read')dd('Started',esc(fmtD(b.started)));
 if(b.rating)dd('Rating',`<span class="stars" role="img" aria-label="${fmtR(b.rating)} out of 5 stars"><span class="srow" style="--s:18px">${starRow(b.rating)}</span><b>${fmtR(b.rating)}</b></span>`);
 dd('Genre',esc(b.genre||''));
 if(b.narrator)dd('Narrator',esc(b.narrator));
 dd('Format',esc(b.format||''));
 if(b.pages)dd('Pages',esc(b.pages.toLocaleString(I18N.locale)));else if(b.mins)dd('Length',esc(hm(b.mins)));
 dd('Published',esc([b.publisher,b.year].filter(Boolean).join(', ')));
 dd('ISBN',esc(b.isbn||''));
 dd('Where it is',esc(b.location||''));
 if((b.moods||[]).length||b.pace)dd('Mood',esc([...(b.moods||[]),b.pace?b.pace+' pace':''].filter(Boolean).join(' · ')));
 if((b.tags||[]).length)dd('Tags',b.tags.map(t=>`<button type="button" class="chip" data-bptag="${esc(t)}">${esc(t)}</button>`).join(' '));
 dd('Added',esc(b.added?fmtD(String(b.added).slice(0,10)):''));
 const th=(b.thoughts||[]).length;
 const acts=[b.file?(b.file.type==='audio'?`<button type="button" class="pri" data-bpread>🎧 ${pct(b)>0&&b.status!=='read'?'Keep listening':'Listen'}</button>`:`<button type="button" class="pri" data-bpread>📖 ${pct(b)>0&&b.status!=='read'?'Keep reading':'Read'}</button>`):'',
  canEdit?`<button type="button" data-bpedit>✎ Edit</button>`:'',
  th?`<button type="button" class="lnk" data-bpthoughts>${th} thought${th>1?'s':''}</button>`:''].filter(Boolean).join('');
 // the rows below: the series, the author's other books, then books like it
 const sk=b.series?serKey(b.series):'',ak=entKey(authors[0]||''),kind=bookKind(b);
 const ser=sk?[...books.entries()].filter(([,o])=>o.series&&serKey(o.series)===sk).map(([oid,o])=>der(oid,o).row).sort((x,y)=>(x.seriesN??999)-(y.seriesN??999)||COLL(x.title,y.title)):[];
 const byA=ak?[...books.entries()].filter(([oid,o])=>oid!==id&&!(sk&&o.series&&serKey(o.series)===sk)&&splitAuthors(o.author||'').some(a=>entKey(a)===ak)).map(([oid,o])=>der(oid,o).row).sort((x,y)=>(y.year||0)-(x.year||0)||COLL(x.title,y.title)).slice(0,24):[];
 const like=likeThis(b,id);
 const recent=!ser.length&&!byA.length&&!like.length?sortedAll('added').filter(d=>d.id!==id&&kindOf(d)===kind).slice(0,14).map(d=>d.row):[];
 el.querySelector('.wrap').innerHTML=`<p class="bpback"><button type="button" class="lnk" data-bpback>← ${esc(bookFrom==='#library'||!bookFrom?'Library':'Back')}</button></p>
  <article class="bphero" aria-labelledby="bpTitle">
   <div class="bpcov">${coverHTML(b,'cv')}</div>
   <div class="bpinfo">
    <h2 id="bpTitle">${esc(b.title)}</h2>
    ${b.series?`<p class="bpser"><button type="button" class="lnk" data-bpseries>${esc(serLabel(b))}</button></p>`:''}
    ${authors.length?`<p class="bpby">by ${authorLinks}</p>`:''}
    <div class="bpacts">${acts}</div>
    <dl class="bpdl">${rows.join('')}</dl>
    ${b.notes?`<div class="bpnotes">${esc(b.notes)}</div>`:''}
   </div>
  </article>
  ${bpRow(`${esc(b.series)}${ser.length?` <span class="hint">${ser.filter(x=>x.status==='read').length} of ${ser.length} read</span>`:''}`,ser.length>1?ser:[],id)}
  ${bpRow(`More by ${esc(authors[0]||'')}`,byA,id)}
  ${bpRow('More like this',like,id)}
  ${bpRow('More in your library',recent,id)}`;
 document.title=`${b.title} · Storytime`;
}
// leaving the page: back to where you came from (or the library)
function bookBack(){if(history.length>1&&bookFrom)history.back();else location.hash='#library'}
$('bookPage').addEventListener('click',e=>{
 const id=bookId(),t=e.target;
 const c=t.closest('[data-bp]');if(c){if(c.dataset.bp!==id){location.hash='#book/'+encodeURIComponent(c.dataset.bp);scrollTo({top:0})}return}
 if(t.closest('[data-bpback]'))return bookBack();
 if(t.closest('[data-bpedit]'))return editBook(id);
 if(t.closest('[data-bpread]'))return openReader(id);
 if(t.closest('[data-bpthoughts]')){editBook(id);setTimeout(()=>{$('thSec').scrollIntoView({block:'start'})},60);return}
 const a=t.closest('[data-bpauthor]');if(a)return openEnt('authors',entKey(a.dataset.bpauthor));
 if(t.closest('[data-bpseries]')){const b=books.get(id);if(b&&bookKind(b)==='comic'&&typeof openComicSeries==='function'){location.hash=KIND_HASH.comic;setTimeout(()=>openComicSeries(b.series),50)}else location.hash='#series';return}
 const tg=t.closest('[data-bptag]');if(tg){location.hash='#library';setTimeout(()=>{$('fTag').value=tg.dataset.bptag;renderList()},50)}
});
// Escape goes back, unless it's closing something first (looked at before anything else handles the key)
addEventListener('keydown',e=>{if(e.key!=='Escape'||curView!=='book'||e.defaultPrevented)return;
 if(document.querySelector('.modal.on,.ov.on,dialog[open],[role=dialog].on')||(typeof RD!=='undefined'&&RD.open)||($('aud')&&!$('aud').hidden)||/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||''))return;
 e.preventDefault();bookBack()},true);
