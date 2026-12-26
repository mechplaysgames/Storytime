/* ---------- books kept on this phone or tablet ----------
   A book's file is copied into this browser's own storage, so it opens with the computer off or far away.
   The place you reach is sent when the computer can be reached again (see web/shim.js). Opening Storytime
   itself without the computer needs its secure address (Use away from home): browsers only keep a page for
   offline use from one of those. */
const keptApi=window.__storytimeKept||null,KEPT_ON=!!keptApi,KEPT=new Map(),keptBusy=new Map();
const keptReady=KEPT_ON?keptApi.list().then(l=>{for(const x of l)KEPT.set(x.id,x);if(l.length&&curView==='book')renderBookPage()}).catch(()=>{}):Promise.resolve();
let keptKnown=false;keptReady.then(()=>{keptKnown=true});
async function keptBlob(id){if(!KEPT_ON)return null;await keptReady;if(!KEPT.has(id))return null;const b=await keptApi.get(id).catch(()=>null);return b instanceof Blob?b:null}
const keptMB=n=>n>=1073741824?(n/1073741824).toFixed(1)+' GB':Math.max(1,Math.round(n/1048576))+' MB';
function keptBtn(f){const p=keptBusy.get(f.id);
 return `<button type="button" data-keep id="bpKeep" aria-pressed="${KEPT.has(f.id)}">${p!=null?`Keeping… ${p}%`:KEPT.has(f.id)?'✓ On this device':'⤓ Keep on this device'}</button>`}
async function keptToggle(id){const b=books.get(id),f=b&&b.file;if(!f||keptBusy.has(f.id))return;
 if(KEPT.has(f.id)){await keptDrop(f.id);toast('Taken off this device. It’s still in your library.');renderBookPage();return}
 keptBusy.set(f.id,0);renderBookPage();
 try{
  // an audiobook in several files: each is kept on its own, the first (which stands for the book) last,
  // so the book only counts as kept once it's all here
  const all=f.parts||[{id:f.id,size:f.size}],total=all.reduce((a,x)=>a+(x.size||0),0);let before=0,sum=0;
  for(const pt of [...all.slice(1),all[0]]){
   const old=KEPT.get(pt.id);if(old){before+=pt.size||0;sum+=old.size;continue}
   const r=await fetch('/_blob/'+pt.id);if(!r.ok)throw new Error();
   const size=Number(r.headers.get('Content-Length'))||pt.size||0,type=r.headers.get('Content-Type')||'',rd=r.body.getReader(),bits=[];let got=0;
   for(;;){const {done,value}=await rd.read();if(done)break;bits.push(value);got+=value.length;const p=total||size?Math.min(99,Math.floor((before+got)/(total||size)*100)):0;
    if(p!==keptBusy.get(f.id)){keptBusy.set(f.id,p);const el=$('bpKeep');if(el&&bookId()===id)el.textContent=`Keeping… ${p}%`}}
   if(size&&got<size&&!r.headers.get('Content-Encoding'))throw new Error();
   before+=got;sum+=got;const rec=pt.id===f.id?{id:f.id,size:sum,title:b.title,at:Date.now()}:{id:pt.id,size:got,of:f.id,at:Date.now()};
   await keptApi.put(rec,new Blob(bits,{type}));KEPT.set(pt.id,rec)}
  try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist()}catch(e){}
  if(f.type==='pdf')rdLoadPdfLib().catch(()=>{});
  toast(window.isSecureContext?`“${b.title}” is on this device now.`:`“${b.title}” is on this device now. Leave Storytime open before you go out, or open it from its away-from-home address to start it anywhere.`)
 }catch(e){for(const x of [...KEPT.values()])if(x.of===f.id&&!KEPT.has(f.id))await keptDrop(x.id);
  toast(e&&e.name==='QuotaExceededError'?'There isn’t enough space on this device for that book.':'That book couldn’t be copied here. Check the connection and try again.')}
 keptBusy.delete(f.id);if(curView==='book')renderBookPage()}
async function keptDrop(fid){for(const id of [fid,...[...KEPT.values()].filter(x=>x.of===fid).map(x=>x.id)]){KEPT.delete(id);await keptApi.del(id).catch(()=>{})}}
// More → Books on this device
function keptDraw(){const by=new Map();for(const [id,b] of books)if(b.file)by.set(b.file.id,[id,b]);
 const l=[...KEPT.values()].filter(x=>!x.of).sort((a,b)=>b.at-a.at),n=l.reduce((a,x)=>a+x.size,0);
 $('keptSum').textContent=l.length?`${l.length} book${l.length===1?'':'s'} · ${keptMB(n)}`:'None yet. Open a book’s page and choose “Keep on this device”.';
 $('keptList').innerHTML=l.map(x=>{const b=by.get(x.id);return `<div class="kept"><span data-noi18n>${esc(b?b[1].title:x.title)}</span><small>${keptMB(x.size)}</small>${b?`<button type="button" class="sm" data-kopen="${esc(b[0])}">Open</button>`:'<span></span>'}<button type="button" class="sm" data-kdrop="${esc(x.id)}" aria-label="Take ${esc(x.title)} off this device">Remove</button></div>`}).join('')}
$('keptMenu').hidden=!KEPT_ON;
$('keptMenu').onclick=async()=>{$('moreMenu').open=false;await keptReady;keptDraw();$('keptDlg').classList.add('on');setTimeout(()=>$('keptClose').focus(),30)};
$('keptClose').onclick=()=>$('keptDlg').classList.remove('on');
$('keptDlg').addEventListener('click',async e=>{if(e.target===$('keptDlg'))return $('keptDlg').classList.remove('on');
 const o=e.target.closest('[data-kopen]');if(o){$('keptDlg').classList.remove('on');openReader(o.dataset.kopen);return}
 const d=e.target.closest('[data-kdrop]');if(d){await keptDrop(d.dataset.kdrop);keptDraw();$('keptClose').focus()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('keptDlg').classList.contains('on'))$('keptDlg').classList.remove('on')});
