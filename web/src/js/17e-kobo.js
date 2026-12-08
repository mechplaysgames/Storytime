/* ---------- Kobo: send books to one plugged in by USB, and bring back what's been read on it ----------
   The desktop app's server finds the Kobo (a drive with a .kobo folder), copies book files into a
   Storytime folder on it, and reads its own database for what's been finished, how far each book is, and
   the highlights and notes. Only on the computer the Kobo is plugged into. */
let KOBO=null,koboPoll=0,koboSeen='',koboOn=new Set(),koboPlan=null,koboLooking=false;
const koboSel=new Set();
const KOBO_KINDS=['epub','cbz','pdf','txt'];
const koboHere=()=>!!(window.__STORYTIME_STANDALONE&&/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname));
async function koboApi(path,body){
 let r;try{r=await fetch(path,{method:body?'POST':'GET',headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})}
 catch(e){throw new Error('Couldn’t reach the Storytime app.')}
 let j={};try{j=await r.json()}catch(e){}
 if(!r.ok)throw new Error(j.error||'Couldn’t reach the Storytime app.');return j}
const koboGB=n=>(n/1e9).toLocaleString(I18N.locale,{maximumFractionDigits:n>=1e10?0:1});

function openKobo(){$('moreMenu').open=false;koboPlan=null;koboSeen='';$('koboPlan').hidden=true;$('koboBring').hidden=true;
 $('koboSendMsg').textContent='';$('koboBackMsg').textContent='';$('koboQ').value='';
 $('koboDlg').classList.add('on');koboLook();clearInterval(koboPoll);koboPoll=setInterval(koboLook,3000)}
function closeKobo(){clearInterval(koboPoll);koboPoll=0;$('koboDlg').classList.remove('on')}

// is a Kobo plugged in? (checked every few seconds while the window is open; never two checks at once)
async function koboLook(){if(koboLooking)return;koboLooking=true;try{await koboLook1()}finally{koboLooking=false}}
async function koboLook1(){
 let devs=[];try{devs=(await koboApi('/api/kobo')).devices||[]}catch(e){$('koboState').textContent=e.message;$('koboBody').hidden=true;return}
 KOBO=devs[0]||null;
 if(!KOBO){koboSeen='';$('koboBody').hidden=true;$('koboEject').hidden=true;
  $('koboState').textContent='Plug your Kobo into this computer with its USB cable, and tap Connect on the Kobo.';return}
 $('koboState').textContent=`Your Kobo is connected (${KOBO.name}) · ${koboGB(KOBO.free)} GB free`;
 $('koboBody').hidden=false;$('koboEject').hidden=false;
 // a Kobo just plugged in: which of your books are on it already
 if(koboSeen!==KOBO.path){koboSeen=KOBO.path;koboOn=new Set();koboDraw();
  try{const j=await koboApi('/api/kobo/reading?path='+encodeURIComponent(KOBO.path));for(const k of j.books||[]){const id=koboMatch(k);if(id)koboOn.add(id)}}catch(e){}
  koboDraw()}}

// the book here that a book on the Kobo is: the one Storytime sent, or the same ISBN, or the same title by the
// same author. A title alone is enough only when one side has no author; another author's book of the same
// title is a different book.
function koboMatch(k){if(k.bookId&&books.has(k.bookId))return k.bookId;
 const isbn=isbnOK(k.isbn||'');if(isbn){for(const [id,b] of books)if(isbnOK(b.isbn||'')===isbn)return id}
 const t=normT(k.title||'');if(!t)return null;
 // the Kobo's authors: "A; B", "A & B", and "Last, First" (as Calibre writes them) turned round
 const ka=String(k.author||'').split(/\s*(?:;|&|\band\b)\s*/).map(a=>a.trim()).filter(Boolean).map(a=>{const m=/^([^,]+),\s*([^,]+)$/.exec(a);return entKey(m?`${m[2]} ${m[1]}`:a)});
 let loose=null;
 for(const [id,b] of books){if(normT(b.title||'')!==t)continue;const ba=splitAuthors(b.author||'').map(entKey);
  if(ka.length&&ba.length){if(ba.some(a=>ka.includes(a)))return id;continue}
  if(!loose)loose=id}
 return loose}

// ---- sending ----
const koboCan=b=>b.file&&KOBO_KINDS.includes(b.file.type);
function koboDraw(){const q=normT($('koboQ').value||'');
 const all=[...books.entries()].map(([id,b])=>({...b,id})).filter(koboCan);
 const list=all.filter(b=>!q||normT(b.title+' '+(b.author||'')+' '+(b.series||'')).includes(q))
  .sort((a,b)=>(koboSel.has(b.id)-koboSel.has(a.id))||((b.status==='reading')-(a.status==='reading'))||a.title.localeCompare(b.title));
 const shown=list.slice(0,200);
 $('koboList').innerHTML=all.length?shown.map(b=>`<label><input type="checkbox" data-kb="${esc(b.id)}"${koboSel.has(b.id)?' checked':''}><span class="kbt">${esc(b.title)}<small>${esc([b.author,FILE_KIND_NAME[b.file.type]].filter(Boolean).join(' · '))}</small></span>${koboOn.has(b.id)?'<span class="kon">On your Kobo</span>':''}</label>`).join('')+(list.length>shown.length?`<div class="kmore">${list.length-shown.length} more: type to find them</div>`:'')
  :'<div class="kmore">None of your books have an EPUB, PDF, text or comic file yet.</div>';
 koboCount()}
function koboCount(){const n=koboSel.size;$('koboSend').disabled=!n||!KOBO;$('koboSend').textContent=n?`Send ${n} to Kobo`:'Send to Kobo'}
$('koboList').addEventListener('change',e=>{const c=e.target.closest('[data-kb]');if(!c)return;c.checked?koboSel.add(c.dataset.kb):koboSel.delete(c.dataset.kb);koboCount()});
$('koboQ').addEventListener('input',koboDraw);
$('koboReading').onclick=()=>{for(const [id,b] of books)if(koboCan(b)&&b.status==='reading')koboSel.add(id);koboDraw()};
$('koboNone').onclick=()=>{koboSel.clear();koboDraw()};
$('koboSend').onclick=async()=>{if(!KOBO||!koboSel.size)return;
 const items=[...koboSel].map(id=>[id,books.get(id)]).filter(([,b])=>b&&koboCan(b))
  .map(([id,b])=>({id,blob:b.file.id,kind:b.file.type,name:(splitAuthors(b.author||'')[0]?splitAuthors(b.author)[0]+' - ':'')+b.title}));
 $('koboSend').disabled=true;$('koboSendMsg').textContent=`Sending ${items.length}…`;
 try{const j=await koboApi('/api/kobo/send',{path:KOBO.path,items});
  for(const it of items)if(!(j.failed||[]).includes(it.name))koboOn.add(it.id);
  const parts=[];if(j.sent)parts.push(`Sent ${j.sent} to your Kobo.`);if(j.already)parts.push(`${j.already} already there.`);
  if((j.failed||[]).length)parts.push(`Couldn’t send ${j.failed.join(', ')}.`);
  $('koboSendMsg').textContent=parts.join(' ')||'Nothing to send.';koboSel.clear();
  if(typeof j.free==='number')KOBO.free=j.free;koboDraw()}
 catch(e){$('koboSendMsg').textContent=e.message;koboCount()}};

// ---- bringing your reading back ----
const koboDay=s=>{const d=new Date(s||'');return isNaN(d)?null:ymd(d)};
$('koboCheck').onclick=async()=>{if(!KOBO)return;$('koboCheck').disabled=true;$('koboBackMsg').textContent='Reading your Kobo…';
 try{const j=await koboApi('/api/kobo/reading?path='+encodeURIComponent(KOBO.path));koboPlan=koboChanges(j.books||[]);koboShowPlan()}
 catch(e){$('koboBackMsg').textContent=e.message}
 finally{$('koboCheck').disabled=false}};
// what would change: finished, further along, new highlights and notes (nothing goes backwards)
function koboChanges(list){const plan=[];let missing=0;
 for(const k of list){const id=koboMatch(k),b=id&&books.get(id);
  if(!b){if(k.status>0||(k.marks||[]).length)missing++;continue}
  if(k.status===2&&b.status!=='read')plan.push({id,kind:'fin',day:koboDay(k.lastRead),label:`${b.title}: finished`});
  else if(k.status===1&&b.status!=='read'&&b.mode!=='time'&&k.percent>pct(b)+1)plan.push({id,kind:'pct',p:Math.min(99,k.percent),label:`${b.title}: ${Math.round(k.percent)}% read`});
  if((k.marks||[]).length){const hk=t=>t.text.slice(0,3900).replace(/\n\nMy note:[\s\S]*$/,'');const seen=new Set((b.thoughts||[]).map(hk));
   const items=k.marks.map(m=>{const d=new Date(m.at||'');return {kind:m.text?'highlight':'note',text:m.text||'',note:m.note||'',at:isNaN(d)?new Date().toISOString():d.toISOString(),page:null,loc:null}});
   const fresh=clippingThoughts(items,b).filter(t=>!seen.has(hk(t)));
   if(fresh.length)plan.push({id,kind:'th',th:fresh,label:fresh.length===1?`${b.title}: 1 highlight or note`:`${b.title}: ${fresh.length} highlights and notes`})}}
 return {plan,missing}}
function koboShowPlan(){const {plan,missing}=koboPlan;
 $('koboPlan').hidden=!plan.length;$('koboBring').hidden=!plan.length||!canEdit;
 $('koboPlan').innerHTML=plan.map((c,i)=>`<label><input type="checkbox" data-kp="${i}" checked><span class="kbt">${esc(c.label)}</span></label>`).join('');
 $('koboBackMsg').textContent=[plan.length?'':'Everything on your Kobo is already here.',missing===1?'1 book read on the Kobo isn’t in your library.':missing?`${missing} books read on the Kobo aren’t in your library.`:''].filter(Boolean).join(' ')}
$('koboBring').onclick=async()=>{if(!koboPlan||!canEdit)return;
 const pick=[...$('koboPlan').querySelectorAll('[data-kp]')].filter(c=>c.checked).map(c=>koboPlan.plan[+c.dataset.kp]);if(!pick.length)return;
 $('koboBring').disabled=true;let n=0;
 try{const byBook=new Map();for(const c of pick)(byBook.get(c.id)||byBook.set(c.id,[]).get(c.id)).push(c);
  for(const [id,cs] of byBook){const old=books.get(id);if(!old)continue;let b={...old};
   for(const c of cs){
    if(c.kind==='fin'){b=withProgress(clean({...b,status:'read',finished:b.finished||c.day||null}),fullOf(b),b);n++}
    else if(c.kind==='pct'){const usePages=b.mode!=='percent'&&b.pages;b=withProgress(clean({...b,mode:usePages?b.mode:'percent'}),usePages?Math.round(c.p/100*b.pages):Math.round(c.p),b);n++}
    else if(c.kind==='th'){b={...b,thoughts:[...(b.thoughts||[]),...c.th]};n+=c.th.length}}
   await put(id,clean(b));if(col)await new Promise(r=>setTimeout(r,80))}
  $('koboBackMsg').textContent=`Brought in ${n===1?'1 change':n+' changes'} from your Kobo.`;$('koboPlan').hidden=true;$('koboBring').hidden=true;koboPlan=null}
 catch(e){$('koboBackMsg').textContent='Stopped: '+(e&&e.code==='quota_exceeded'?'the library is full.':'please try again.')}
 finally{$('koboBring').disabled=false}};

$('koboBtn').onclick=openKobo;
$('koboClose').onclick=closeKobo;
$('koboDlg').addEventListener('click',e=>{if(e.target===$('koboDlg'))closeKobo()});
$('koboBtn').hidden=!koboHere();
