/* ---------- desktop app: installable, with its own window, icon, menus and Dock badge ---------- */
let desk=null;const deskInfo={d:null,state:null,checked:false};
function instExplain(){
 const s=deskInfo.state,ua=navigator.userAgent,inApp=/Electron|Claude/i.test(ua);
 if(s==='available')return null;
 if(s==='installed')return `<p><b>It’s already installed on this computer.</b> Open <b>Storytime</b> from your Applications folder, Launchpad or Dock (Mac), or the Start menu (Windows).</p>`;
 if(!deskInfo.checked)return `<p>Still checking whether this window can install apps… try again in a moment.</p>`;
 if(!deskInfo.d)return `<p><b>Desktop apps aren’t available for this account here.</b> Claude didn’t offer this page any install option, which usually means one of these:</p>
  <ul><li>You’re signed out, or using a web browser rather than the Claude desktop app.</li><li>Your Claude desktop app is an older version — update it (Claude menu → Check for Updates) and reopen this page.</li><li>On a Team or Enterprise plan, desktop apps may be switched off by your organization; an admin can turn them on.</li></ul>`;
 return `<p><b>This view can’t install apps.</b> ${inApp?'You’re in the Claude desktop app, but installing only works from certain places in it.':'This looks like a web browser — installing only works in the Claude desktop app.'}</p>
  <ol><li>In the Claude desktop app, open this artifact on its <b>full page</b> — not a pop-out window or a small preview. (Use the artifact’s “open” or full-screen option, or open the link from your artifacts list.)</li>
  <li>Look for <b>Install as app</b> at the top right of the page, or in the artifact’s own menu (⋯).</li>
  <li>Still nothing? Update the Claude desktop app and try again.</li></ol>`;
}
async function showInstall(){
 $('moreMenu').open=false;
 if(deskInfo.state==='available'&&deskInfo.d){const r=await deskInfo.d.install.request().catch(()=> 'failed');
  if(r==='installed'){toast('Installing Storytime — it opens in its own window with its own icon.');$('installBtn').hidden=true;return}
  if(r==='cancelled')return;deskInfo.state=r==='unavailable'?'unavailable':'available'}
 $('instBody').innerHTML=instExplain()||'<p>The install didn’t go through. Try again from the Claude desktop app’s full page for this artifact.</p>';
 $('inst').classList.add('on');
}
function drawAppIcon(){
 const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');
 const rr=(X,Y,W,H,R)=>{x.beginPath();x.moveTo(X+R,Y);x.arcTo(X+W,Y,X+W,Y+H,R);x.arcTo(X+W,Y+H,X,Y+H,R);x.arcTo(X,Y+H,X,Y,R);x.arcTo(X,Y,X+W,Y,R);x.closePath()};
 const g=x.createLinearGradient(0,0,0,256);g.addColorStop(0,'#5e3f2c');g.addColorStop(1,'#3b2619');rr(8,8,240,240,54);x.fillStyle=g;x.fill();
 x.fillStyle='#24160e';x.fillRect(36,184,184,14); // shelf
 const bk=[[46,76,34,108,'#9c2341'],[84,62,28,122,'#1f4e5f'],[116,92,30,92,'#d9a441'],[150,70,26,114,'#2d5a3d']];
 for(const [X,Y,W,H,col] of bk){x.fillStyle=col;x.fillRect(X,Y,W,H);x.fillStyle='rgba(255,255,255,.35)';x.fillRect(X,Y+12,W,4);x.fillRect(X,Y+H-16,W,4);x.fillStyle='rgba(0,0,0,.18)';x.fillRect(X+W-5,Y,5,H)}
 x.save();x.translate(196,186);x.rotate(-0.32);x.fillStyle='#f1e6d8';x.fillRect(-14,-100,26,100);x.fillStyle='rgba(0,0,0,.15)';x.fillRect(8,-100,4,100);x.restore(); // leaning book
 x.fillStyle='#e0657f';x.beginPath();x.moveTo(90,62);x.lineTo(104,62);x.lineTo(104,100);x.lineTo(97,92);x.lineTo(90,100);x.closePath();x.fill(); // ribbon
 return c.toDataURL('image/png');
}
function deskMenu(){
 if(!desk||!desk.Menu)return;
 const go=h=>()=>{location.hash=h;desk.window.show().catch(()=>{})};
 desk.Menu.setApplicationMenu([
  {label:'File',submenu:[{label:'Add a Book',accelerator:'CmdOrCtrl+N',click:()=>{if(canEdit)openBook()}},{label:'Import…',click:()=>$('importBtn').click()},{label:'Export…',click:()=>$('exportBtn').click()}]},
  {role:'editMenu'},
  {label:'Find',submenu:[{label:'Search or Find Books…',accelerator:'CmdOrCtrl+F',click:()=>openSearch()},{label:'Search Online…',accelerator:'CmdOrCtrl+Shift+F',click:()=>{openSearch();}}]},
  {label:'View',submenu:[{label:'Library',accelerator:'CmdOrCtrl+1',click:go('#library')},{label:'Authors',accelerator:'CmdOrCtrl+2',click:go('#authors')},{label:'Publishers',accelerator:'CmdOrCtrl+3',click:go('#publishers')},
   {label:'Years',accelerator:'CmdOrCtrl+4',click:go('#years')},{label:'Top 5',accelerator:'CmdOrCtrl+5',click:go('#top-5')},{label:'Discover',accelerator:'CmdOrCtrl+6',click:go('#discover')},{type:'separator'},
   {label:'Currently Reading',click:go('#reading')},{label:'To Be Read',click:go('#tbr')},{label:'Interested',click:go('#interested')},{label:'Read',click:go('#read')}]},
  {role:'windowMenu'}
 ]).catch(()=>{});
}
let lastBadge=null;
function deskBadge(){if(!desk||!desk.app)return;const n=[...books.values()].filter(b=>b.status==='reading').length,t=n?String(n):'';if(t!==lastBadge){lastBadge=t;desk.app.dock.setBadge(t).catch(()=>{})}}
(async()=>{
 const d=window.claude&&claude.use?await claude.use('desktop').catch(()=>null):null;deskInfo.d=d;deskInfo.checked=true;if(!d)return;
 if(!d.window){ // a browser or the Claude app's panel: offer to install
  const st=await d.install?.state().catch(()=> 'unavailable');deskInfo.state=st||'unavailable';
  if(st==='available'){const b=$('installBtn');b.hidden=false;b.onclick=async()=>{b.disabled=true;
   const r=await d.install.request().catch(()=> 'failed');b.disabled=false;
   if(r==='installed'){b.hidden=true;toast('Installing Storytime — it opens in its own window with its own icon.')}else if(r==='failed'||r==='unavailable')toast('The app couldn’t be installed here. Try from the Claude desktop app.')}}
  return;
 }
 // inside the installed app's own window
 desk=d;deskInfo.state='inside';$('installMi').hidden=true;$('genreBtn').hidden=false;
 d.app.dock.setIcon(drawAppIcon()).catch(()=>{});
 const plat=await d.os.platform().catch(()=> '');
 if(plat==='darwin'){document.documentElement.classList.add('desk-mac');d.window.setOptions({titleBarStyle:'hiddenInset',dragHeight:36,minWidth:380,minHeight:480}).catch(()=>{})}
 else d.window.setOptions({minWidth:380,minHeight:480}).catch(()=>{});
 deskMenu();deskBadge();
})();

/* ---------- download covers (desktop app: curl on the person's own computer) ----------
   Sources, in order: Open Library cover by ISBN → Open Library search (title + author) → Google Books.
   The browser page can't download images, so this needs the installed app and its "full-access" permission. */
const canDownload=()=>!!(desk&&desk.fs&&desk.childProcess);
let dlTmp=null,dlRunning=false;
function curl(args,ms=25000){return new Promise((res,rej)=>{let out='',done=false;
 const p=desk.childProcess.spawn('curl',['-fsSL','--max-time',String(Math.round(ms/1000)),'-A','Storytime/1.0 (personal book catalog)',...args]);
 const t=setTimeout(()=>{if(!done){done=true;p.kill().catch(()=>{});res({code:-1,out})}},ms+3000);
 p.stdout.on('data',c=>{out+=c});p.on('error',e=>{if(!done){done=true;clearTimeout(t);rej(e)}});
 p.on('close',code=>{if(!done){done=true;clearTimeout(t);res({code,out})}})})}
async function needFullAccess(){
 let st=await desk.permissions.state('full-access').catch(()=> 'unavailable');
 if(st==='prompt'){const r=await desk.permissions.request(['full-access']).catch(()=>null);st=r?r['full-access']:'unavailable'}
 return st;
}
const magic=u=>u[0]===0xFF&&u[1]===0xD8?'image/jpeg':u[0]===0x89&&u[1]===0x50?'image/png':u[0]===0x47&&u[1]===0x49?'image/gif':(u[8]===0x57&&u[9]===0x45)?'image/webp':'';
async function grabImage(url){
 if(!/^https:\/\//.test(url))return null;
 if(!dlTmp){const t=await desk.os.tmpdir();dlTmp=t.replace(/[\\/]+$/,'')+'/storytime-covers';await desk.fs.mkdir(dlTmp,{recursive:true}).catch(()=>{})}
 const f=`${dlTmp}/c${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}.img`;
 const r=await curl(['-o',f,url]);if(r.code!==0){desk.fs.rm(f,{force:true}).catch(()=>{});return null}
 let b64='';try{b64=await desk.fs.readFile(f,'base64')}catch(e){return null}finally{desk.fs.rm(f,{force:true}).catch(()=>{})}
 const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
 const type=magic(u);if(!type||u.length<2500)return null; // tiny files are "no cover" placeholders
 return new Blob([u],{type});
}
async function findCover(b){
 const isbn=isbnOK(b.isbn||'');
 if(isbn){const img=await grabImage(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`);if(img)return {blob:img,src:'Open Library (ISBN)'}}
 // by title: the whole of it, then without its subtitle, which finds nothing when the site keeps it apart. Only
 // this book's cover will do: the first book found can be another one in the series
 const au=splitAuthors(b.author||'')[0]||b.author||'',best=(list,t)=>{let x=null,top=0;for(const d of list){const k=titleFit(d,t);if(k>top){top=k;x=d}}return x};
 for(const t of [b.title,titleHead(b.title)]){if(!t)continue;
  const r=await curl([`https://openlibrary.org/search.json?title=${encodeURIComponent(t)}${au?'&author='+encodeURIComponent(au):''}&limit=8&fields=title,subtitle,author_name,cover_i`],NET_WAIT*1e3);
  if(r.code===0){try{const d=best((JSON.parse(r.out).docs||[]).filter(d=>d.cover_i&&d.title),b.title);
   if(d){const img=await grabImage(`https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg?default=false`);if(img)return {blob:img,src:'Open Library'}}}catch(e){}}
 }
 if(b.title){
  const g=await curl([`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`intitle:${titleHead(b.title)||b.title}${au?' inauthor:'+au:''}`)}&maxResults=10&printType=books&fields=items(volumeInfo(title,subtitle,imageLinks))`],NET_WAIT*1e3);
  if(g.code===0){try{const v=best((JSON.parse(g.out).items||[]).map(x=>x.volumeInfo||{}).filter(v=>v.imageLinks&&v.title),b.title);
   if(v){const L=v.imageLinks;for(const u of [L.extraLarge,L.large,L.medium,L.thumbnail].filter(Boolean)){const img=await grabImage(String(u).replace(/^http:/,'https:').replace('&edge=curl',''));if(img)return {blob:img,src:'Google Books'}}}}catch(e){}}
 }
 return null;
}
// a cover is blurry when its picture is under 400 pixels tall (sizes are learnt as covers are shown)
const blurryOf=b=>!!b.cover&&covBlurry(COVSHAPE.get(b.cover));
function dlList(){const all=$('dlAll').checked,blur=$('dlBlur').checked;return [...books.entries()].filter(([id,b])=>all||!b.cover||blur&&blurryOf(b)||dlState.has(id)).sort((a,b)=>(a[1].cover?1:0)-(b[1].cover?1:0)||a[1].title.localeCompare(b[1].title))}
const dlState=new Map(); // id -> {st, msg, url}
function renderDl(){
 const body=$('dlBody');
 if(!canDownload()){
  $('dlFoot').hidden=false;$('dlGo').hidden=true;$('dlAllLbl').hidden=true;$('dlMsg').textContent='';
  const miss=[...books.entries()].filter(([,b])=>!b.cover);
  body.innerHTML=`<div class="dlnote"><b>Automatic downloads work in the Storytime app.</b> A web page isn’t allowed to download pictures from other sites, but the installed app can — it fetches each cover on your computer and saves it to your library. ${$('installBtn').hidden?'Open this page in the Claude desktop app and choose <b>Install as app</b>.':'<button type="button" class="pri sm" id="dlInstall">Install as app</button>'}</div>
   ${miss.length?`<p class="hint">Or find them yourself: open a link, save the cover image, then use <button type="button" class="lnk" id="dlToImport">Import covers</button> to add them all at once.</p>`+miss.slice(0,80).map(([,b])=>{const q=encodeURIComponent(b.title+(b.author?' '+b.author:''));
    return `<div class="dlman"><span><b>${esc(b.title)}</b>${b.author?' · '+esc(b.author):''}</span><span><a href="https://openlibrary.org/search?q=${q}" target="_blank" rel="noopener">Open Library ↗</a><a href="https://www.google.com/search?tbm=isch&q=${q}%20book%20cover" target="_blank" rel="noopener">Image search ↗</a></span></div>`}).join(''):'<p class="hint">Every book already has a cover.</p>'}`;
  return;
 }
 $('dlGo').hidden=false;$('dlAllLbl').hidden=false;
 const nBlur=[...books.values()].filter(blurryOf).length;$('dlBlurN').textContent='('+nBlur+')';$('dlBlurLbl').hidden=!nBlur&&!$('dlBlur').checked;
 const list=dlList();
 body.innerHTML=`<p class="hint">Covers come from Open Library (by ISBN, then title and author) and Google Books. Untick any you want to skip.</p>`+
  (list.length?`<div class="covlist">${list.map(([id,b])=>{const st=dlState.get(id)||{};
   return `<div class="dlrow" data-id="${esc(id)}"><input type="checkbox" data-pick${st.skip?'':' checked'}${dlRunning||st.st==='ok'?' disabled':''} aria-label="Download a cover for ${esc(b.title)}">
    <div class="thumb">${st.url?`<img src="${st.url}" alt="">`:coverHTML(b)}</div><div><div class="t">${esc(b.title)}</div><div class="a">${esc(b.author||'')}${b.isbn?' · ISBN '+esc(b.isbn):''}</div></div>
    <span class="st ${st.st||''}">${esc(st.msg||(blurryOf(b)?'Blurry cover':b.cover?'Has a cover':''))}</span></div>`}).join('')}</div>`:'<p class="hint">Every book already has a cover. Tick the box below to look again for all of them.</p>');
 const n=list.filter(([id])=>!(dlState.get(id)||{}).skip&&(dlState.get(id)||{}).st!=='ok').length;
 $('dlGo').disabled=dlRunning||!n;$('dlGo').textContent=dlRunning?'Downloading…':n?`Download ${n} cover${n>1?'s':''}`:'Download covers';
}
function openDl(){$('moreMenu').open=false;dlState.clear();$('dlMsg').textContent='';$('dl').classList.add('on');renderDl()}
$('dlBtn').onclick=openDl;
$('installMi').onclick=showInstall;$('instClose').onclick=()=>$('inst').classList.remove('on');
$('inst').addEventListener('click',e=>{if(e.target===$('inst'))$('inst').classList.remove('on')});
$('dlClose').onclick=()=>$('dl').classList.remove('on');
$('dl').addEventListener('click',e=>{if(e.target===$('dl'))$('dl').classList.remove('on');
 if(e.target.id==='dlToImport'){$('dl').classList.remove('on');openCovers()}
 if(e.target.id==='dlInstall')$('installBtn').click()});
$('dlAll').addEventListener('change',renderDl);
$('dlBlur').addEventListener('change',renderDl);
$('dlBody').addEventListener('change',e=>{const c=e.target.closest('[data-pick]');if(!c)return;const id=c.closest('.dlrow').dataset.id;const st=dlState.get(id)||{};st.skip=!c.checked;dlState.set(id,st);renderDl()});
$('dlGo').onclick=async()=>{
 if(!canDownload()||dlRunning)return;
 if(!assets){$('dlMsg').textContent='Saving covers needs edit access to this library.';return}
 const perm=await needFullAccess();
 if(perm!=='granted'){$('dlMsg').innerHTML=perm==='denied'?'Downloading needs the app’s “full access” permission. <button type="button" class="lnk" id="dlPerm">Open permissions</button>':'Downloading isn’t available in this app window.';
  const pb=$('dlPerm');if(pb)pb.onclick=()=>desk.permissions.manage().catch(()=>{});return}
 dlRunning=true;let ok=0,miss=0;const todo=dlList().filter(([id])=>!(dlState.get(id)||{}).skip&&(dlState.get(id)||{}).st!=='ok');
 renderDl();
 for(const [i,[id,b]] of todo.entries()){
  dlState.set(id,{st:'',msg:'Searching…'});renderDl();$('dlMsg').textContent=`${i+1} of ${todo.length}`;
  try{let f=await findCover(b);
   // replacing a blurry cover: only with a clearly sharper one
   if(f&&blurryOf(b)){const old=COVSHAPE.get(b.cover);let h=0;try{const bm=await createImageBitmap(f.blob);h=bm.height;bm.close()}catch(e){}
    if(!(h>=400&&h>=old[1]*1.3)){dlState.set(id,{st:'no',msg:'No sharper cover found'});miss++;renderDl();continue}}
   if(!f){dlState.set(id,{st:'no',msg:'No cover found'});miss++}
   else{const up=await assets.upload(await toCoverBlob(f.blob),{type:'image/jpeg'});const cur=books.get(id);if(cur)await put(id,clean({...cur,cover:up.id}));
    dlState.set(id,{st:'ok',msg:'✓ '+f.src,url:URL.createObjectURL(f.blob)});ok++;if(col)await new Promise(r=>setTimeout(r,150))}
  }catch(e){const m=String(e&&e.message||'');dlState.set(id,{st:'no',msg:/ENOENT|spawn/i.test(m)?'curl isn’t available on this computer':e&&e.code==='quota_or_state'?'Cover storage is full':'Couldn’t download'});miss++;if(/ENOENT|spawn|EPERM/i.test(m))break}
  renderDl();
 }
 dlRunning=false;renderDl();$('dlMsg').textContent=`Downloaded ${ok} cover${ok===1?'':'s'}${miss?` · ${miss} not found`:''}.`;
 if(ok)toast(`Downloaded ${ok} cover${ok===1?'':'s'}.`);
};
// one book, from its card
// every cover we can find for a book: its ISBN, the covers of its other editions, and Google Books
async function coverChoices(b){
 const out=[],seen=new Set(),add=(url,src,note)=>{if(url&&!seen.has(url)&&out.length<18){seen.add(url);out.push({url,src,note})}};
 const isbn=isbnOK(b.isbn||''),t=titleWords(b.title),like=x=>titleFit(x,b.title)||titleWords(x.title).startsWith(t+' '),au=splitAuthors(b.author)[0]||b.author||'';
 if(isbn)add(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`,'Open Library','this ISBN');
 const jget=async u=>{try{const r=await curl([u],NET_WAIT*1e3);return r.code===0?JSON.parse(r.out):null}catch(e){return null}};
 if(b.title){
  const head=titleHead(b.title),olAsk=t=>jget(`https://openlibrary.org/search.json?title=${encodeURIComponent(t)}${au?'&author='+encodeURIComponent(au):''}&limit=10&fields=key,title,subtitle,cover_i,edition_count`);
  const [ol,gb]=await Promise.all([
   olAsk(b.title).then(j=>head&&!((j&&j.docs)||[]).length?olAsk(head):j),
   jget(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent('intitle:"'+(head||b.title)+'"'+(au?' inauthor:"'+au+'"':''))}&maxResults=20&printType=books&fields=items(volumeInfo(title,subtitle,publishedDate,publisher,imageLinks))`)]);
  const docs=((ol&&ol.docs)||[]).filter(d=>d.title&&like(d)).sort((x,y)=>titleFit(y,b.title)-titleFit(x,b.title));
  for(const d of docs)if(d.cover_i)add(`https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg?default=false`,'Open Library','');
  // the work's other editions often have their own covers (paperback, hardcover, other countries)
  const work=docs[0];
  if(work&&work.key){const ed=await jget(`https://openlibrary.org${work.key}/editions.json?limit=60`);
   for(const e of (ed&&ed.entries)||[]){const c=(e.covers||[]).find(x=>x>0);if(c)add(`https://covers.openlibrary.org/b/id/${c}-L.jpg?default=false`,'Open Library',[e.physical_format,e.publish_date].filter(Boolean).join(', '))}}
  for(const it of (gb&&gb.items)||[]){const v=it.volumeInfo||{};if(!v.title||!like(v))continue;const L=v.imageLinks||{};
   const u=String(L.extraLarge||L.large||L.medium||L.thumbnail||'').replace(/^http:/,'https:').replace('&edge=curl','').replace(/([?&])zoom=\d/,'$1zoom=1');
   add(u,'Google Books',[v.publisher,String(v.publishedDate||'').slice(0,4)].filter(Boolean).join(', '))}
 }
 return out;
}
let cvPicks=[],cvSel=-1;
$('cvDl').onclick=async()=>{
 const b={title:$('title').value.trim(),author:$('author').value.trim(),isbn:$('isbn').value.trim()};
 if(!b.title&&!isbnOK(b.isbn)){$('cvMsg').textContent='Type the title (or ISBN) first.';return}
 if(!canDownload()){openDl();return}
 const perm=await needFullAccess();if(perm!=='granted'){$('cvMsg').textContent=perm==='denied'?'Downloading needs the app’s full-access permission (app menu → Permissions).':'Downloading isn’t available in this window.';return}
 cvPicks.forEach(p=>URL.revokeObjectURL(p.obj));cvPicks=[];cvSel=-1;
 $('cvGrid').innerHTML='';$('cvPickUse').disabled=true;$('cvPickMsg').textContent='Looking for covers…';$('cvPick').classList.add('on');
 $('cvDl').disabled=true;
 try{
  const list=await coverChoices(b);
  if(!list.length){$('cvPickMsg').textContent='No covers found online for this book.';return}
  $('cvPickMsg').textContent=`Downloading ${list.length} possible covers…`;
  const sigs=new Set();let left=list.length;
  // three at a time; each appears as soon as it arrives, and repeats of the same picture are skipped
  const q=[...list];
  await Promise.all([0,1,2].map(async()=>{while(q.length&&$('cvPick').classList.contains('on')){const c=q.shift();
   try{const blob=await grabImage(c.url);if(blob){
     const buf=new Uint8Array(await blob.slice(0,4096).arrayBuffer());const sig=blob.size+':'+[...buf.slice(-64)].join(',');
     if(!sigs.has(sig)){sigs.add(sig);let w=0,h=0;try{const bm=await createImageBitmap(blob);w=bm.width;h=bm.height}catch(e){}
      if(w>=80){const i=cvPicks.length;cvPicks.push({...c,blob,obj:URL.createObjectURL(blob),w,h});
       $('cvGrid').insertAdjacentHTML('beforeend',`<button type="button" class="cvopt" role="option" aria-selected="false" data-i="${i}"><img src="${cvPicks[i].obj}" alt=""><span><b>${esc(c.src)}</b>${esc([c.note,w&&h?w+'×'+h:''].filter(Boolean).join(' · '))}</span></button>`)}}}}
   catch(e){}
   left--;if(left>0)$('cvPickMsg').textContent=`Downloading… ${cvPicks.length} found so far`}}));
  $('cvPickMsg').textContent=cvPicks.length?`${cvPicks.length} cover${cvPicks.length>1?'s':''} found. Pick the one you want.`:'None of the covers found could be downloaded.';
 }catch(e){$('cvPickMsg').textContent='Couldn’t look for covers just now.'}
 finally{$('cvDl').disabled=false}
};
$('cvGrid').addEventListener('click',e=>{const o=e.target.closest('.cvopt');if(!o)return;cvSel=+o.dataset.i;
 $('cvGrid').querySelectorAll('.cvopt').forEach(x=>x.setAttribute('aria-selected',x===o));$('cvPickUse').disabled=false});
$('cvGrid').addEventListener('dblclick',e=>{if(e.target.closest('.cvopt'))$('cvPickUse').click()});
const closeCvPick=()=>{$('cvPick').classList.remove('on');setTimeout(()=>{cvPicks.forEach(p=>URL.revokeObjectURL(p.obj));cvPicks=[];$('cvGrid').innerHTML=''},300)};
$('cvPickClose').onclick=closeCvPick;
$('cvPick').addEventListener('click',e=>{if(e.target===$('cvPick'))closeCvPick()});
$('cvPickUse').onclick=async()=>{const p=cvPicks[cvSel];if(!p)return;$('cvPickUse').disabled=true;
 if(await uploadCover(p.blob,$('cvMsg')))$('cvMsg').textContent=`Cover from ${p.src}. Save the book to keep it.`;
 closeCvPick()};

// "More" menu: close on outside click, Escape, or after choosing
document.addEventListener('click',e=>{const m=$('moreMenu');if(m.open&&!m.contains(e.target))m.open=false});
$('moreMenu').addEventListener('click',e=>{if(e.target.closest('.mi')&&!e.target.closest('label'))$('moreMenu').open=false});
$('ebMany').addEventListener('change',()=>{$('moreMenu').open=false});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('moreMenu').open){$('moreMenu').open=false;$('moreMenu').querySelector('summary').focus()}});
$('moreMenu').addEventListener('keydown',e=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)||!$('moreMenu').open)return;
 const it=[...$('moreMenu').querySelectorAll('.menu .mi,.menu .mgh[tabindex]')].filter(x=>x.offsetParent),i=it.indexOf(document.activeElement.closest('.mi,.mgh'));if(!it.length)return;e.preventDefault();
 const n=e.key==='Home'?0:e.key==='End'?it.length-1:e.key==='ArrowDown'?(i+1)%it.length:(i<=0?it.length-1:i-1);it[n].tabIndex=0;it[n].focus()});

// in the desktop app: if the page is ever stuck for over two seconds, a line goes into desktop.log saying
// what it was doing (no titles or other details of your books), so a freeze can be traced afterwards
if(window.__STORYTIME_STANDALONE&&/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname)&&typeof PerformanceObserver!=='undefined'){
 let diagAt=0;
 try{new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.duration<2000||Date.now()-diagAt<30000)continue;diagAt=Date.now();
  const cv=typeof RD!=='undefined'&&RD.cv,mem=performance.memory?Math.round(performance.memory.usedJSHeapSize/1e6):0;
  const what=[`page stuck ${(e.duration/1000).toFixed(1)}s`,`view ${location.hash||'#library'}`,`${books.size} books`,
   typeof RD!=='undefined'&&RD.open?`reading ${RD.doc?RD.doc.fmt:'?'}${cv?` ${cv.mode} page ${cv.i+1}/${RD.doc.pageCount} fit ${cvFit()}`:''}`:'',
   typeof metaRun!=='undefined'&&metaRun?'details lookup on':'',typeof cdbRunning!=='undefined'&&cdbRunning?'comic lookup on':'',
   BULK?'adding files':'',mem?`memory ${mem} MB`:''].filter(Boolean).join(', ');
  fetch('/api/diag',{method:'POST',headers:{'X-Storytime':'1'},body:what}).catch(()=>{})}}).observe({entryTypes:['longtask']})}catch(e){}}
