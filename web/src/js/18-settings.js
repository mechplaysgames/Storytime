/* ---------- back up / restore ---------- */
const BLOB_RE=/^[\w-]{8,64}$/;
// one piece of text can hold about 500 MB in a browser, and files grow by a third on the way in
const BAK_MAX=360*1048576,BAK_BIG='Your book files are too big for one backup. Untick “Include cover images, photos and book files” to back up everything else.';
let bakMissed=0;
async function makeBackup(withImg){
 bakMissed=0;
 const o={app:'storytime',v:1,at:new Date().toISOString(),books:Object.fromEntries(books),authors:Object.fromEntries(ENT.authors.map),publishers:Object.fromEntries(ENT.publishers.map),
  covers:Object.fromEntries(COVERS),meta:{top5:top,goals,recs,look:{look,mode},reader:RS,name:appName},blobs:{}};
 if(withImg){const ids=new Set();for(const b of books.values())if(b.cover&&BLOB_RE.test(b.cover))ids.add(b.cover);
  for(const c of COVERS.values())if(c.asset&&BLOB_RE.test(c.asset))ids.add(c.asset);
  for(const k of ['authors','publishers'])for(const r of ENT[k].map.values())if(r.photo&&BLOB_RE.test(r.photo))ids.add(r.photo);
  for(const b of books.values())if(b.file)for(const f of [b.file,...(b.file.parts||[])])if(BLOB_RE.test(f.id))ids.add(f.id);
  let i=0,size=0;for(const id of ids){i++;$('bakMsg').textContent=`Packing images… ${i} of ${ids.size}`;
   try{const r=await fetch('/_blob/'+id);if(!r.ok){bakMissed++;continue}const b=await r.blob();size+=b.size;if(size>BAK_MAX)throw {code:'too_big'};o.blobs[id]=await new Promise(res=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.readAsDataURL(b)})}catch(e){if(e&&e.code==='too_big')throw e;bakMissed++}}}
 return JSON.stringify(o);
}
const bakName=()=>`storytime-backup-${today()}.json`;
$('bakBtn').onclick=()=>{$('moreMenu').open=false;$('bakMsg').textContent='';$('bakText').hidden=true;$('bakGo').hidden=true;
 for(const id of ['bakOpen','bakPaste'])$(id).hidden=!canEdit;
 // with profiles, text to copy (and a backup made on a phone) can only hold the open profile's reading
 $('bakCopy').hidden=bakHere()&&WHO.on;$('bakWho').hidden=!WHO.on;
 $('bakWho').textContent=bakHere()?'The backup file holds every profile’s reading.':'This backup holds only your own reading. To back up every profile, use Storytime on the computer.';
 $('bakDays').hidden=true;if(bakHere())bakDays();$('bak').classList.add('on')};
// the desktop apps, on the computer itself: the server makes one file with every profile and every book file in it,
// however big, and keeps the daily copies
const bakHere=()=>!!window.__STORYTIME_STANDALONE&&!REMOTE&&!whoKid();
async function bakDays(){
 let days=[];try{const r=await fetch('/api/backups/days',{headers:{'X-Storytime':'1'}});if(r.ok)days=(await r.json()).days||[]}catch(e){}
 $('bakDays').hidden=!days.length;
 $('bakDay').innerHTML=days.map(d=>{const bk=`${d.books.toLocaleString()} book${d.books===1?'':'s'}`,on=fmtD(d.day);
  // (a copy made as a restore began carries its time: there can be several in a day)
  return `<option value="${esc(d.name)}">${esc(d.at?`Before a restore: ${on}, ${new Date(d.at).toLocaleTimeString(I18N.locale,{hour:'numeric',minute:'2-digit'})} · ${bk}`:`${on} · ${bk}`)}</option>`}).join('')}
$('bakDayGo').onclick=async()=>{
 const o=$('bakDay').selectedOptions[0];if(!o||bakBusy)return;
 if(!await bakAsk('Go back to this copy?\n\nEverything changed since then is undone, for every profile and on your other devices. The library as it is now is kept in the list, so you can come back to it.'))return;
 bakBusy=true;$('bakDayGo').disabled=true;$('bakMsg').textContent='Going back…';
 try{if(window.__storytimeFlush)await window.__storytimeFlush();
  const {ok,j}=await bakApi('POST',{mode:'day',name:o.value});
  if(ok){$('bakMsg').textContent='Done. Reloading…';setTimeout(()=>location.reload(),600);return}
  $('bakMsg').textContent=j.error||'That didn’t work.'}
 catch(e){$('bakMsg').textContent='Couldn’t reach the Storytime app.'}
 bakBusy=false;$('bakDayGo').disabled=false};
const bakSize=n=>n<1048576?'1 MB':n<1073741824?Math.round(n/1048576)+' MB':(n/1073741824).toFixed(1)+' GB';
async function bakPack(){
 $('bakMsg').textContent='Getting the backup ready…';if(window.__storytimeFlush)await window.__storytimeFlush();
 const {ok,j}=await bakApi('POST',{mode:'pack',files:$('bakImg').checked});if(!ok)throw 0;
 const a=document.createElement('a');a.href='/backup.zip?key='+encodeURIComponent(j.key);a.download=bakName().replace('.json','.zip');document.body.append(a);a.click();a.remove();
 $('bakMsg').textContent=`Saving ${a.download} (about ${bakSize(j.size)}) to your downloads. Keep Storytime open until it’s finished.`}
async function restoreZip(f){
 if(bakBusy)return;bakBusy=true;let key='';$('bakOpen').disabled=true;
 try{$('bakMsg').textContent='Reading the backup…';
  const r=await fetch('/api/backups/open',{method:'POST',headers:{'X-Storytime':'1','Content-Type':'application/zip'},body:f}),j=await r.json().catch(()=>({}));
  if(!r.ok){$('bakMsg').textContent=j.error||'That didn’t work.';return}
  key=j.key;
  if(!await bakAsk(`Restore ${j.books} book${j.books===1?'':'s'} from this backup (made ${String(j.at||'').slice(0,10)})?\n\nEverything in the backup is added to this library, for every profile; any with the same entry are replaced.`))return;
  $('bakMsg').textContent='Restoring…';if(window.__storytimeFlush)await window.__storytimeFlush();
  const k=key;key='';const x=await bakApi('POST',{mode:'restore',key:k});
  if(!x.ok){$('bakMsg').textContent=x.j.error||'That didn’t work.';return}
  $('bakMsg').textContent='Done. Reloading…';setTimeout(()=>location.reload(),600)}
 catch(e){$('bakMsg').textContent='Couldn’t reach the Storytime app.'}
 finally{bakBusy=false;$('bakOpen').disabled=false;if(key)bakApi('POST',{mode:'forget',key}).catch(()=>{})}}
const bakShut=()=>{if(bakAnswer)bakAnswer(false);$('bak').classList.remove('on')};
$('bakClose').onclick=bakShut;
$('bakSave').onclick=async()=>{$('bakSave').disabled=true;try{if(bakHere()){await bakPack();return}const j=await makeBackup($('bakImg').checked);
  const dl=window.claude&&claude.use&&!window.__STORYTIME_STANDALONE?await claude.use('downloads').catch(()=>null):null;
  if(dl){try{await dl.save({filename:bakName(),data:j});$('bakMsg').textContent=bakMissed?`Saved ${bakName()}, but ${bakMissed} images or book files couldn’t be read, so they aren’t in it.`:`Saved ${bakName()} (${(j.length/1048576).toFixed(1)} MB).`}catch(e){$('bakMsg').textContent='The file wasn’t saved. You can use Copy backup instead.'}return}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([j],{type:'application/json'}));a.download=bakName();document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60e3);$('bakMsg').textContent=bakMissed?`Saved ${bakName()}, but ${bakMissed} images or book files couldn’t be read, so they aren’t in it.`:`Saved ${bakName()} (${(j.length/1048576).toFixed(1)} MB) to your downloads.`}
 catch(e){$('bakMsg').textContent=e&&e.code==='too_big'?BAK_BIG:'Couldn’t make the backup.'}finally{$('bakSave').disabled=false}};
$('bakCopy').onclick=async()=>{$('bakCopy').disabled=true;try{const j=await makeBackup($('bakImg').checked);
  try{await navigator.clipboard.writeText(j);$('bakMsg').textContent=`Copied (${(j.length/1048576).toFixed(1)} MB). Paste it into a text file, or straight into “Restore from pasted text” in the other copy.`}
  catch(e){$('bakText').hidden=false;$('bakText').value=j;$('bakText').select();$('bakMsg').textContent='Select all the text above and copy it.'}}
 catch(e){$('bakMsg').textContent=e&&e.code==='too_big'?BAK_BIG:'Couldn’t make the backup.'}
 finally{$('bakCopy').disabled=false}};
$('bakOpen').onclick=()=>$('bakFile').click();
$('bakFile').onchange=async()=>{const f=$('bakFile').files[0];$('bakFile').value='';if(!f)return;
 if(/\.zip$/i.test(f.name)){if(bakHere())restoreZip(f);else $('bakMsg').textContent='Restore this backup in Storytime on the computer.';return}
 let t;try{t=await f.text()}catch(e){$('bakMsg').textContent='That file is too big to open here.';return}restoreBackup(t)};
$('bakPaste').onclick=()=>{$('bakText').hidden=false;$('bakText').value='';$('bakText').focus();$('bakGo').hidden=false;$('bakMsg').textContent='Paste the backup, then press Restore.'};
$('bakGo').onclick=()=>restoreBackup($('bakText').value);
// asked in the page, not with confirm(): inside Claude the page is in a frame where pop-ups do nothing
let bakAnswer=null;
const bakAsk=text=>new Promise(r=>{if(bakAnswer)bakAnswer(false);
 bakAnswer=ok=>{bakAnswer=null;$('bakAsk').hidden=true;r(ok)};
 $('bakAskT').textContent=_t(text);$('bakAsk').hidden=false;$('bakMsg').textContent='';$('bakYes').focus()});
$('bakYes').onclick=()=>{if(bakAnswer)bakAnswer(true)};$('bakNo').onclick=()=>{if(bakAnswer)bakAnswer(false)};
let bakBusy=false;
async function restoreBackup(text){
 if(bakBusy)return;
 let o;try{o=JSON.parse(text)}catch(e){$('bakMsg').textContent='That isn’t a Storytime backup.';return}
 if(!o||(o.app!=='storytime'&&o.app!=='home-library')||!o.books||typeof o.books!=='object'){$('bakMsg').textContent='That isn’t a Storytime backup.';return}
 const nb=Object.keys(o.books).length;
 if(!await bakAsk(`Restore ${nb} book${nb===1?'':'s'} from this backup (made ${String(o.at||'').slice(0,10)})?\n\nBooks, authors and publishers from the backup are added to this library; any with the same entry are replaced.`))return;
 bakBusy=true;$('bakGo').disabled=true;
 try{
  // images first, so records can point at their new copies
  const map=new Map(),ids=Object.keys(o.blobs||{});let i=0;
  if(ids.length&&assets)for(const id of ids){i++;$('bakMsg').textContent=`Restoring images… ${i} of ${ids.length}`;
   try{const r=await fetch(o.blobs[id]);const b=await r.blob();const up=await assets.upload(b,{type:b.type||'image/jpeg'});map.set(id,up.id)}catch(e){}}
  const fix=v=>JSON.parse(JSON.stringify(v).replace(/"([\w-]{8,64})"/g,(m,id)=>map.has(id)?`"${map.get(id)}"`:m));
  const jobs=[];let saved=0;
  for(const [id,b] of Object.entries(o.books))jobs.push(async()=>{await put(id,clean({...fix(b),meta:b.meta||'done',gq:b.gq||(b.genre?0:1)}));saved++});
  for(const k of ['authors','publishers'])for(const [id,r] of Object.entries(o[k]||{}))jobs.push(()=>entPut(k,id,cleanEnt(k,fix(r))));
  for(const [id,c] of Object.entries(o.covers||{}))jobs.push(()=>coverPut(id,fix(c)));
  const m=o.meta||{};
  if(m.top5)jobs.push(async()=>{setTop(fix(m.top5));if(topRef)await topRef.set(top);else{try{localStorage.setItem(TOPKEY,JSON.stringify(top))}catch(e){}}});
  if(m.goals)jobs.push(()=>saveGoals(m.goals));
  if(m.recs)jobs.push(()=>saveRecs(m.recs));
  if(m.name)jobs.push(async()=>saveName(m.name));
  if(m.reader)jobs.push(async()=>{RS={...RD_DEF,...m.reader};rdSaveSettings()});
  if(m.look&&m.look.mode)jobs.push(async()=>applyMode(m.look.mode,true));
  if(m.look&&m.look.look)jobs.push(async()=>applyLook(m.look.look,true));
  let n=0,full=false;for(const j of jobs){n++;if(n%5===0||n===jobs.length)$('bakMsg').textContent=`Restoring… ${n} of ${jobs.length}`;try{await j()}catch(e){if(e&&e.code==='quota_exceeded')full=true}if(db&&n%20===0)await new Promise(r=>setTimeout(r,50))}
  // what came back, and what didn't
  const lost=assets?ids.length-map.size:0;
  $('bakMsg').textContent=saved<nb?(full?`Restored ${saved} of ${nb} books: the library is full.`:`Restored ${saved} of ${nb} books. The others couldn’t be saved; try again.`)
   :lost?`Restored ${nb} book${nb===1?'':'s'}, but ${lost} of ${ids.length} images and book files couldn’t be saved.`
   :`Restored ${nb} book${nb===1?'':'s'}${map.size?` and ${map.size} image${map.size===1?'':'s'}`:''}.`;
  if(saved===nb){$('bakText').hidden=true;$('bakGo').hidden=true}render();
 }finally{bakBusy=false;$('bakGo').disabled=false}
}

/* ---------- version ---------- */
const APP_VERSION='2.9.0';
$('appVer').textContent=APP_VERSION;
const REPO='mechplaysgames/Storytime';
const PLATFORM=(()=>{const u=navigator.userAgent;
 if(!window.__STORYTIME_STANDALONE)return /mechplaysgames\.github\.io/.test(location.hostname)?'Live demo':'Claude artifact';
 if(window.__STORYTIME_FLATPAK)return 'Flatpak';
 const mac=/Macintosh|Mac OS X/.test(u),el=/Electron/.test(u);
 return /Windows/.test(u)?'Windows app':mac?(el?'Mac Desktop app':'Mac app'):el?'Linux Desktop AppImage':'Linux AppImage'})();
// "Report a problem" opens the bug form with the version and platform already filled in
$('bugBtn').addEventListener('click',()=>{$('moreMenu').open=false});
$('bugBtn').href='https://github.com/'+REPO+'/issues/new?template=bug.yml&version='+encodeURIComponent(APP_VERSION)+'&platform='+encodeURIComponent(PLATFORM);
// update notices (desktop apps only): look at the latest GitHub release once a day; can be turned off
const verNum=v=>String(v||'').replace(/^v/i,'').split(/[.+-]/).slice(0,3).map(n=>parseInt(n,10)||0);
const newerVer=(a,b)=>{const x=verNum(a),y=verNum(b);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i]}return false};
const updOn=()=>{try{return localStorage.getItem(LS+'-upd')!=='off'}catch(e){return true}};
function updShow(){const on=updOn();$('updChk').checked=on;$('updBtn').setAttribute('aria-checked',on);$('updSub').textContent=on?'Checks GitHub once a day':'Off · tick to turn on'}
async function updCheck(force){
 if(!window.__STORYTIME_STANDALONE||!updOn())return;
 try{const last=+localStorage.getItem(LS+'-updlast')||0;if(!force&&Date.now()-last<864e5)return;localStorage.setItem(LS+'-updlast',String(Date.now()))}catch(e){}
 try{
  const r=await fetch('/api/fetch?url='+encodeURIComponent('https://api.github.com/repos/'+REPO+'/releases/latest'),{headers:{'X-Storytime':'1'}});
  if(!r.ok){if(force)toast('Couldn’t reach GitHub to check for updates.');return}
  const j=await r.json(),tag=j&&j.tag_name;
  if(!tag||j.draft||j.prerelease)return;
  if(!newerVer(tag,APP_VERSION)){if(force)toast('You have the latest version.');return}
  let seen='';try{seen=localStorage.getItem(LS+'-updseen')||''}catch(e){}
  if(!force&&seen===tag)return;
  try{localStorage.setItem(LS+'-updseen',tag)}catch(e){}
  const url=/^https:\/\/github\.com\//.test(j.html_url||'')?j.html_url:'https://github.com/'+REPO+'/releases/latest';
  updAvailSet(tag,url);
  const how=await updHow();
  toastAct('Storytime '+tag.replace(/^v/i,'')+' is available.',how==='self'?'Update now':how==='flatpak'?'How to update':'Get it',()=>updAct(tag,url));
 }catch(e){if(force)toast('Couldn’t check for updates.')}
}
// how this copy gets a new version: the Linux AppImages fetch and swap it in themselves; the Flatpak is updated
// by Flatpak (Discover, GNOME Software, or one command); the others open the release page
async function updHow(){if(window.__STORYTIME_FLATPAK)return 'flatpak';
 try{if((await (await fetch('/api/update',{headers:{'X-Storytime':'1'}})).json()).can)return 'self'}catch(e){}return 'page'}
const FLATPAK_CMD='flatpak update --user io.github.mechplaysgames.Storytime';
async function updAct(tag,url){const how=await updHow();
 if(how==='self')return updNow(tag);
 if(how==='flatpak'){toastAct('Update Storytime in Discover or GNOME Software, or with this command: '+FLATPAK_CMD,'Copy command',()=>{
  (navigator.clipboard?navigator.clipboard.writeText(FLATPAK_CMD):Promise.reject()).then(()=>toast('Copied. Paste it into a terminal, then open Storytime again.'),()=>toast(FLATPAK_CMD))});return}
 window.open(url||'https://github.com/'+REPO+'/releases/latest','_blank','noopener')}
// a newer version stays in the More menu (with a dot on More) until it's installed, so a missed notice isn't lost
function updAvailSet(tag,url){try{localStorage.setItem(LS+'-updavail',JSON.stringify({tag,url}))}catch(e){}updAvailShow()}
function updAvailShow(){let a=null;try{a=JSON.parse(localStorage.getItem(LS+'-updavail')||'null')}catch(e){}
 const on=!!(a&&a.tag&&newerVer(a.tag,APP_VERSION)&&window.__STORYTIME_STANDALONE);
 if(a&&!on)try{localStorage.removeItem(LS+'-updavail')}catch(e){}
 $('updAvail').hidden=!on;$('updDot').hidden=!on;if(on)$('updAvailSub').textContent='Version '+a.tag.replace(/^v/i,'')+' is ready';
 $('updAvail').onclick=on?()=>{$('moreMenu').open=false;updAct(a.tag,a.url)}:null}
// one-click update: download (checked against the release's checksums), swap in, restart
async function updNow(tag){
 const api=(body)=>fetch('/api/update',{method:body?'POST':'GET',headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}).then(r=>r.json());
 try{let s=await api({tag});
  while(s.state==='downloading'){quietToast(s.total?`Downloading the update… ${Math.floor(s.done/s.total*100)}%`:'Downloading the update…');await new Promise(r=>setTimeout(r,700));s=await api()}
  if(s.state!=='ready'){toast(s.error||'The update didn’t work. Try again later.');return}
  toastAct(`Storytime ${tag.replace(/^v/i,'')} is ready.`,'Restart',async()=>{
   toast('Restarting…');await api({mode:'restart'}).catch(()=>{});
   // the Desktop app: closing the window ends this copy, and the new one opens in a moment
   if(/Electron/.test(navigator.userAgent)){setTimeout(()=>window.close(),300);return}
   // the small AppImage: the new copy takes over the same address, so this page just reloads
   let down=false;for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,1000));
    const ok=await fetch('/api/ping',{headers:{'X-Storytime':'1'},cache:'no-store'}).then(r=>r.ok,()=>false);
    if(!ok)down=true;else if(down||i>8){location.reload();return}}
   toast('Close Storytime and open it again to finish updating.')})}
 catch(e){toast('The update didn’t work. Try again later.')}
}
// every installed copy looks (the Flatpak too: it comes from Storytime's own Flatpak repository, not Flathub)
if(window.__STORYTIME_STANDALONE){
 updAvailShow();
 $('updBtn').hidden=false;updShow();
 $('updChk').addEventListener('change',()=>{const on=$('updChk').checked;try{localStorage.setItem(LS+'-upd',on?'on':'off')}catch(e){}updShow();if(on)updCheck(true);else toast('Update notices are off.')});
 setTimeout(()=>updCheck(false),8000);
}

// "What's new": shown once, the first time a newer version opens (not on a first install or in the demo),
// and any time from More → What's new. Keep only the newest version's notes here; the CHANGELOG has the rest.
const NEWS={v:'2.9.0',items:[
 'Audiobooks in several files play as one. They keep playing in a small bar while you look around, and have bookmarks with notes.',
 'Closing Storytime right after turning a page keeps your place, and changes made to the same book on two devices are both kept.',
 'Back up or restore can take you back to an earlier day, and the backup file holds every profile’s reading.',
 'A newer Goodreads or StoryGraph export can update books you already have. Discover no longer mixes up authors who share a name.',
 'On Linux, Read aloud now works in the Desktop app.'
]};
function newsShow(){$('moreMenu').open=false;$('newsSubH').textContent='Storytime '+NEWS.v;
 $('newsList').innerHTML=NEWS.items.map(t=>`<li>${esc(t)}</li>`).join('');$('newsDlg').classList.add('on')}
$('newsBtn').onclick=newsShow;
$('newsClose').onclick=()=>$('newsDlg').classList.remove('on');
$('newsDlg').addEventListener('click',e=>{if(e.target===$('newsDlg'))$('newsDlg').classList.remove('on')});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('newsDlg').classList.contains('on'))$('newsDlg').classList.remove('on')});
{let prev='';try{prev=localStorage.getItem(LS+'-seenver')||'';localStorage.setItem(LS+'-seenver',APP_VERSION)}catch(e){}
 if(prev&&newerVer(APP_VERSION,prev)&&NEWS.v===APP_VERSION&&!document.getElementById('demoBar'))setTimeout(newsShow,1500)}

/* ---------- the library's name ---------- */
const NAME_DEF='Storytime';
let appName=NAME_DEF,nameRef=null;try{appName=localStorage.getItem(LS+'-name')||NAME_DEF}catch(e){}
function applyName(n){
 appName=String(n||'').replace(/\s+/g,' ').trim().slice(0,60)||NAME_DEF;
 const h=$('appName');if(h.getAttribute('contenteditable')!=='true')h.textContent=appName;
 document.title=appName;
 try{if(desk&&desk.window&&desk.window.setOptions)desk.window.setOptions({title:appName}).catch(()=>{})}catch(e){}
}
async function saveName(n){
 applyName(n);try{localStorage.setItem(LS+'-name',appName)}catch(e){}
 if(nameRef&&canEdit)try{await nameRef.set({name:appName,at:new Date().toISOString()})}catch(e){}
}
function startRename(){
 if(!canEdit)return;const h=$('appName');if(h.getAttribute('contenteditable')==='true')return;
 h.setAttribute('contenteditable','true');h.setAttribute('role','textbox');h.setAttribute('aria-label','Library name');h.focus();
 const r=document.createRange();r.selectNodeContents(h);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
 const before=appName;
 const done=keep=>{h.removeEventListener('keydown',key);h.removeEventListener('blur',blur);h.setAttribute('contenteditable','false');h.removeAttribute('role');h.removeAttribute('aria-label');
  if(keep){const v=h.textContent.replace(/\s+/g,' ').trim();saveName(v);if(v&&v!==before)toast(`Renamed to “${appName}”.`,()=>saveName(before));else if(!v)toast('Back to “'+NAME_DEF+'”.')}else applyName(before)};
 const key=e=>{if(e.key==='Enter'){e.preventDefault();done(true)}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(false)}};
 const blur=()=>done(true);
 h.addEventListener('keydown',key);h.addEventListener('blur',blur);
}
$('appName').addEventListener('click',startRename);
$('renameBtn').onclick=()=>{$('moreMenu').open=false;startRename()};
applyName(appName);

/* ---------- themes ---------- */
const LOOKS=[['classic','Classic','Walnut shelves and oxblood'],['beach','Beach','Sun, surf and sand'],['forest','Forest','Pines and deep greens'],['mountains','Mountains','Snowy ridges and cool blues'],
 ['volcano','Volcano','Smouldering reds and basalt'],['patio','Patio','String lights and terracotta'],['campfire','Campfire','Stars, embers and woodsmoke'],['galaxy','Galaxy','Nebulae, planets and stardust']];
function rnd(seed){let s=seed>>>0||1;return ()=>((s=Math.imul(s^s>>>15,2246822507)^Math.imul(s^s>>>13,3266489909),(s^=s>>>16)>>>0)/4294967296)}
const SF=v=>`style="fill:var(--${v})"`;
// a jagged ridge across the strip
function ridge(r,base,amp,step,v,extra=''){let d=`M0 200 L0 ${base}`;for(let x=0;x<=1440+step;x+=step)d+=` L${x} ${(base-r()*amp).toFixed(1)}`;return `<path d="${d} L1440 200Z" ${SF(v)} ${extra}/>`}
function pine(x,y,h,v){const w=h*.42;let p='';for(let i=0;i<3;i++){const t=y-h+i*h*.28,b=t+h*.45,ww=w*(.55+i*.22);p+=`M${x} ${t.toFixed(1)}L${(x+ww/2).toFixed(1)} ${b.toFixed(1)}L${(x-ww/2).toFixed(1)} ${b.toFixed(1)}Z`}
 return `<path d="${p}M${x-h*.04} ${y-h*.12}h${h*.08}V${y}h-${h*.08}Z" ${SF(v)}/>`}
function stars(r,n,maxY){let s='';for(let i=0;i<n;i++){const x=r()*1440,y=r()*maxY,rr=.6+r()*1.3;s+=`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${rr.toFixed(1)}" fill="#fff" class="tw" style="animation-delay:${(r()*3).toFixed(2)}s;opacity:.85"/>`}return s}
function wave(y,v,amp,cls){let d=`M0 ${y}`;for(let x=0;x<1800;x+=90)d+=` q22 -${amp} 45 0 t45 0`;return `<path class="${cls}" d="${d} V200 H0Z" ${SF(v)}/>`}
// a theme preview draws the same scene as the page: its ids get a suffix so the two never clash
const pvIds=svg=>svg.replace(/\bid="([^"]+)"/g,'id="$1-pv"').replace(/url\(#([^)]+)\)/g,'url(#$1-pv)').replace(/href="#([^"]+)"/g,'href="#$1-pv"');
function sceneSVG(look){const sid=look;
 const r=rnd(hash(look)),sky=`<defs><linearGradient id="sky-${sid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--k1)"/><stop offset="1" style="stop-color:var(--k2)"/></linearGradient>
  <radialGradient id="glo-${sid}"><stop offset="0" style="stop-color:var(--l4);stop-opacity:.9"/><stop offset="1" style="stop-color:var(--l4);stop-opacity:0"/></radialGradient></defs><rect width="1440" height="200" fill="url(#sky-${sid})"/>`;
 let g='';
 if(look==='beach'){
  g+=`<circle cx="1130" cy="96" r="46" ${SF('sun')}/>`;
  // day: seagulls gliding and flapping across the sky
  g+=`<g class="day">`+[[60,40,26,0],[200,62,34,-9],[900,30,30,-17],[1040,52,40,-4],[640,22,46,-30]].map(([x,y,dur,del],i)=>{const sc=(1.05+r()*.5).toFixed(2),fl=(.5+r()*.25).toFixed(2);
   return `<g class="gull" style="animation-duration:${dur}s;animation-delay:${del}s"><g transform="translate(${x} ${y}) scale(${sc})"><path style="fill:none;stroke:var(--gull);stroke-width:2;stroke-linecap:round;stroke-linejoin:round" d="M-11 -1 Q-5 -7 0 0 Q5 -7 11 -1">
    <animate attributeName="d" values="M-11 -1 Q-5 -7 0 0 Q5 -7 11 -1;M-11 3 Q-5 2 0 0 Q5 2 11 3;M-11 -1 Q-5 -7 0 0 Q5 -7 11 -1" dur="${fl}s" begin="${(i*.17).toFixed(2)}s" repeatCount="indefinite"/></path></g></g>`}).join('')+`</g>`;
  g+=wave(132,'l1',7,'drift slow');
  // a dolphin leaps out of the sea every 20 seconds
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const T='dur="20s" repeatCount="indefinite"',x0=450,x1=670;
   g+=`<g class="day"><g opacity="0"><g transform="scale(1.6)"><path d="M26 2 L20 0 Q16 -1 14 -5 Q8 -10 -2 -9 L-4 -9 Q-6 -14 -12 -16 Q-10 -12 -11 -8 Q-18 -6 -24 -3 L-30 -5 Q-34 -5 -35 -3 Q-31 -1 -29 0 Q-33 1 -35 3 Q-33 5 -30 4 L-24 2 Q-12 6 2 6 Q12 6 18 3Z" style="fill:var(--dol)"/>
     <path d="M19 3 Q10 5.5 -4 5 Q6 2.5 17 2Z" style="fill:var(--k2);opacity:.55"/><path d="M4 5 q-2 5 -7 7 q3 -4 3 -7Z" style="fill:var(--dol)"/><circle cx="14" cy="-2" r="1" fill="#16232b"/></g>
    <animateMotion path="M${x0} 154 Q${(x0+x1)/2} 26 ${x1} 154" rotate="auto" keyPoints="0;0;1;1" keyTimes="0;.45;.555;1" calcMode="linear" ${T}/>
    <animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;.449;.45;.554;.555;1" ${T}/></g>`;
   const splash=[];
   // splashes where it leaves and re-enters the water
   for(const [x,t0] of [[x0+6,.45],[x1-6,.548]])for(let k=0;k<7;k++){const dx=(k-3)*5+(r()-.5)*4,h=12+r()*14,t1=(t0+.022).toFixed(3);
    splash.push(`<circle cx="${x}" cy="148" r="${(1.4+r()*1.4).toFixed(1)}" style="fill:var(--foam)" opacity="0">
     <animate attributeName="cy" values="148;148;${(148-h).toFixed(0)};150;150" keyTimes="0;${t0};${(t0+.011).toFixed(3)};${t1};1" ${T}/>
     <animate attributeName="cx" values="${x};${x};${(x+dx).toFixed(0)};${(x+dx*1.6).toFixed(0)};${x}" keyTimes="0;${t0};${(t0+.011).toFixed(3)};${t1};1" ${T}/>
     <animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;${t0};${(t0+.004).toFixed(3)};${t1};1" ${T}/></circle>`)}
   g+=splash.join('')+`</g>`;
  }
  // night: a shark fin cruises back and forth between the waves
  g+=`<g class="night"><g class="finx"><g class="finbob"><g class="finflip"><g transform="scale(1.45)">
   <path d="M-12 0 Q-6 -9 -8 -22 Q5 -15 12 0Z" style="fill:var(--fin);stroke:var(--finEdge);stroke-width:.8;stroke-linejoin:round"/>
   <path d="M-30 1 q6 -3 12 0 M-46 2 q6 -2 10 0" style="fill:none;stroke:var(--foam);stroke-width:1.2;stroke-linecap:round;opacity:.55"/></g></g></g></g></g>`.replace('<g class="finx">','<g transform="translate(400 146)"><g class="finx">')+'</g>';
  g+=wave(150,'l2',9,'drift');
  g+=`<path d="M0 200 L0 170 Q360 156 720 168 T1440 162 L1440 200Z" ${SF('l3')}/>`;
  // a palm on the right
  g+=`<path d="M1310 200 Q1300 140 1328 92" style="fill:none;stroke:var(--l4);stroke-width:9;stroke-linecap:round"/>`;
  for(const [dx,dy] of [[-62,10],[-40,-22],[0,-30],[44,-14],[60,16]])g+=`<path d="M1328 92 q${dx/2} ${dy-20} ${dx} ${dy+18} q${-dx/3} ${-dy/2-8} ${-dx} ${-dy-18}Z" ${SF('l4')}/>`;
 }else if(look==='forest'){
  g+=`<circle cx="260" cy="70" r="30" ${SF('sun')} opacity=".9"/>`+ridge(r,120,30,60,'l1');
  for(let i=0;i<34;i++){const x=r()*1480-20;g+=pine(Math.round(x),168+r()*8,50+r()*30,'l2')}
  // day: a grazing deer, a hopping rabbit and birds overhead
  const birds=[[120,34,38,0],[160,46,38,-1.2],[760,28,52,-20]].map(([x,y,dur,del],i)=>`<g class="gull" style="animation-duration:${dur}s;animation-delay:${del}s"><g transform="translate(${x} ${y}) scale(.75)"><path style="fill:none;stroke:var(--bird);stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round" d="M-11 -1 Q-5 -7 0 0 Q5 -7 11 -1"><animate attributeName="d" values="M-11 -1 Q-5 -7 0 0 Q5 -7 11 -1;M-11 3 Q-5 2 0 0 Q5 2 11 3;M-11 -1 Q-5 -7 0 0 Q5 -7 11 -1" dur="${(.35+i*.05).toFixed(2)}s" repeatCount="indefinite"/></path></g></g>`).join('');
  const deer=`<g transform="translate(330 170) scale(1.25)" style="fill:var(--deer)">
    <path d="M-10 -14 l-1 14 M-6 -13 l0 13 M7 -13 l1 13 M10 -14 l2 14" style="fill:none;stroke:var(--deer);stroke-width:1.8;stroke-linecap:round"/>
    <ellipse cx="0" cy="-16" rx="13" ry="5.5"/><path d="M-13 -18 l-3 -1 l1 3Z" style="fill:#f3eadf"/>
    <g class="graze"><path d="M9 -19 Q13 -24 15 -29 L19 -28 Q15 -22 12 -15Z"/><ellipse cx="19" cy="-29.5" rx="4.2" ry="2.4" transform="rotate(18 19 -29.5)"/><path d="M15 -31 l-2 -4 l3 2Z M17 -31.5 l0 -4.4 l2 3Z"/><circle cx="19" cy="-30.5" r=".6" fill="#1b140e"/></g></g>`;
  const rabbit=`<g class="rabx"><g class="rabhop"><g transform="translate(540 184) scale(1.35)" style="fill:var(--rab)"><ellipse cx="0" cy="-4" rx="6" ry="4"/><circle cx="5" cy="-8" r="3"/><path d="M4 -10 q-1 -6 1 -7 q1 2 0 7Z M6 -10 q1 -6 3 -6 q0 3 -2 6Z"/><circle cx="-6" cy="-5" r="1.6" fill="#f3eadf"/></g></g></g>`;
  g+=`<g class="day">${birds}${deer}</g>`;
  // night: something big walks through the trees, and fireflies drift
  const bf=`<g class="bfx"><g class="bfbob"><g transform="translate(0 174) scale(1.15)" style="fill:var(--bf)">
    <g class="bleg"><path d="M0 -18 L-2 -9 L-5 0 h-5 l4 -2 l2 -16Z"/></g><g class="bleg b"><path d="M4 -18 L6 -9 L9 0 h5 l-4 -2 l-4 -16Z"/></g>
    <g class="barm b"><path d="M2 -34 q-6 6 -6 16 q0 2 2 2 q1 -8 6 -15Z"/></g>
    <path d="M-5 -16 Q-8 -30 -3 -37 Q2 -41 8 -38 Q12 -32 10 -16 Q3 -13 -5 -16Z"/>
    <path d="M2 -38 Q2 -46 7 -47 Q12 -46 11 -38 Q8 -36 2 -38Z"/><circle cx="8.6" cy="-42.6" r=".8" fill="#ffcf6e" class="tw"/><circle cx="10.4" cy="-42.6" r=".8" fill="#ffcf6e" class="tw"/>
    <g class="barm"><path d="M6 -34 q7 6 6 16 q0 2 -2 2 q-2 -8 -6 -14Z"/></g></g></g></g>`;
  let ff='';for(let i=0;i<14;i++)ff+=`<circle cx="${(r()*1440).toFixed(0)}" cy="${(120+r()*50).toFixed(0)}" r="1.6" fill="#e9f58a" class="ffly" style="animation-delay:${(r()*6).toFixed(2)}s;animation-duration:${(4+r()*4).toFixed(1)}s"/>`;
  g+=`<g class="night">${bf}${ff}</g>`;
  for(let i=0;i<22;i++){const x=r()*1480-20;g+=pine(Math.round(x),196+r()*6,70+r()*45,'l3')}
  g+=`<path d="M0 200 L0 188 Q720 176 1440 190 L1440 200Z" ${SF('l4')}/>`;
  g+=`<g class="day">${rabbit}</g>`;
 }else if(look==='mountains'){
  // constellations behind the peaks: they swell brighter over a 10-second cycle, dim, and shine again
  const CONS=[
   {n:'Big Dipper',p:[[60,58],[92,52],[118,60],[142,72],[150,96],[186,98],[192,72]],l:[[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,3]]},
   {n:'Cassiopeia',p:[[300,40],[324,62],[350,48],[374,66],[400,44]],l:[[0,1],[1,2],[2,3],[3,4]]},
   {n:'Orion',p:[[560,30],[606,34],[574,62],[584,64],[594,66],[556,96],[612,92],[584,20]],l:[[0,2],[1,4],[2,3],[3,4],[2,5],[4,6],[0,7],[7,1]]},
   {n:'Lyra',p:[[1290,24],[1300,44],[1318,46],[1312,70],[1294,68]],l:[[0,1],[0,2],[1,2],[1,4],[2,3],[3,4]]},
   {n:'Cygnus',p:[[1060,22],[1066,48],[1072,74],[1040,44],[1094,52],[1076,98]],l:[[0,1],[1,2],[2,5],[3,1],[1,4]]},
   {n:'Leo',p:[[760,74],[776,56],[796,52],[812,60],[804,82],[850,80],[880,96]],l:[[0,1],[1,2],[2,3],[0,4],[4,5],[5,6],[3,4]]}];
  g+=`<defs><radialGradient id="sg"><stop offset="0" style="stop-color:var(--star);stop-opacity:.9"/><stop offset="1" style="stop-color:var(--star);stop-opacity:0"/></radialGradient></defs>`;
  g+=stars(r,40,150).replace(/fill="#fff"/g,'style="fill:var(--star)"');
  CONS.forEach((c,i)=>{const lines=c.l.map(([a,b])=>`M${c.p[a][0]} ${c.p[a][1]}L${c.p[b][0]} ${c.p[b][1]}`).join('');
   g+=`<g class="cons"><title>${c.n}</title><path d="${lines}" class="cl" style="fill:none;stroke:var(--star);stroke-width:.8"/>`+
    c.p.map(([x,y],k)=>`<circle cx="${x}" cy="${y}" r="${k%3?6:8}" fill="url(#sg)" class="halo"/><circle cx="${x}" cy="${y}" r="${k%3?1.4:1.9}" style="fill:var(--star)"/>`).join('')+`</g>`});
  g+=`<circle cx="1180" cy="58" r="28" ${SF('sun')}/>`;
  // snowy back range: peaks with caps
  let back='',caps='';for(const [x,h,w] of [[120,120,260],[380,150,300],[640,110,240],[900,160,320],[1180,125,280],[1420,140,280]]){const top=Math.round(200-h*.92-8);back+=`M${x-w/2} 200 L${x} ${top} L${x+w/2} 200Z`;caps+=`M${x} ${top} l${w*.09} ${h*.16} l-${w*.04} -${h*.03} l-${w*.04} ${h*.05} l-${w*.04} -${h*.06} l-${w*.04} ${h*.04}Z`}
  g+=`<path d="${back}" ${SF('l1')}/><path d="${caps}" ${SF('l4')} opacity=".9"/>`+ridge(r,150,34,48,'l2')+ridge(r,178,20,36,'l3');
 }else if(look==='volcano'){
  // a 15-second cycle: quiet → rumbling → eruption → settling, then it starts again
  const mo=!matchMedia('(prefers-reduced-motion: reduce)').matches,D=15;
  const A=(attr,vals,times,extra='')=>mo?`<animate attributeName="${attr}" values="${vals}" keyTimes="${times}" dur="${D}s" repeatCount="indefinite"${extra}/>`:'';
  g+=`<ellipse cx="900" cy="80" rx="300" ry="95" fill="url(#glo-${sid})" opacity="${mo?.25:.5}">${A('opacity','.25;.3;.7;1;1;.25','0;.4;.68;.74;.9;1')}${A('ry','90;90;105;125;120;90','0;.4;.68;.76;.9;1')}</ellipse>`;
  g+=ridge(r,150,30,70,'l1');
  g+=`<path d="M670 200 L868 102 Q900 94 932 102 L1130 200Z" ${SF('l2')}/>`;
  // lava flows down the slopes (drawn in during the eruption, then they cool and fade)
  for(const [d,w] of [['M888 104 q-8 30 -34 52 q-10 12 -10 40',5],['M912 104 q12 24 30 42 q8 12 8 30',4],['M900 104 q-2 24 -20 38 q-26 20 -54 34',3.5],['M920 106 q26 18 52 36 q16 12 36 22',3]]){
   g+=`<path d="${d}" pathLength="1" style="fill:none;stroke:var(--l4);stroke-width:${w};stroke-linecap:round;stroke-dasharray:1 1" stroke-dashoffset="${mo?1:0}">${A('stroke-dashoffset','1;1;0;0','0;.72;.9;1')}${A('opacity','1;1;1;0;0','0;.88;.95;.995;1')}</path>`}
  // the crater brightens as pressure builds
  g+=`<path d="M870 104 Q900 113 930 104 L926 98 Q900 92 874 98Z" ${SF('l4')} opacity=".55">${A('opacity','.45;.5;.9;1;1;.45','0;.4;.66;.72;.9;1')}</path>`;
  // ash column
  if(mo)for(let i=0;i<6;i++){const s0=.66+i*.035,e0=Math.min(.99,s0+.24),dx=(r()-.4)*80;
   g+=`<circle cx="900" cy="96" r="8" style="fill:var(--ash)" opacity="0">${A('cy',`96;96;${8+r()*14};${8+r()*14}`,`0;${s0.toFixed(3)};${e0.toFixed(3)};1`)}${A('cx',`900;900;${(900+dx).toFixed(0)};${(900+dx).toFixed(0)}`,`0;${s0.toFixed(3)};${e0.toFixed(3)};1`)}${A('r',`8;8;${34+r()*18};${34+r()*18}`,`0;${s0.toFixed(3)};${e0.toFixed(3)};1`)}${A('opacity','0;0;.85;0;0',`0;${s0.toFixed(3)};${(s0+.05).toFixed(3)};${e0.toFixed(3)};1`)}</circle>`}
  // lava fountain: glowing blobs thrown out of the crater in arcs
  if(mo)for(let i=0;i<22;i++){const s0=.7+i*.009+r()*.01,e0=Math.min(.985,s0+.05+r()*.03),dx=(r()-.5)*280,peak=4+r()*36,land=118+r()*50+Math.abs(dx)*.2;
   const path=`M900 98 Q${(900+dx*.5).toFixed(0)} ${peak.toFixed(0)} ${(900+dx).toFixed(0)} ${Math.min(200,land).toFixed(0)}`;
   g+=`<circle r="${(2.5+r()*3).toFixed(1)}" style="fill:${r()<.35?'var(--sun)':'var(--l4)'}" opacity="0"><animateMotion path="${path}" keyPoints="0;0;1;1" keyTimes="0;${s0.toFixed(3)};${e0.toFixed(3)};1" calcMode="linear" dur="${D}s" repeatCount="indefinite"/>${A('opacity','0;0;1;1;0;0',`0;${s0.toFixed(3)};${(s0+.004).toFixed(3)};${(e0-.01).toFixed(3)};${e0.toFixed(3)};1`)}</circle>`}
  // steady wisps of smoke the rest of the time
  for(let i=0;i<5;i++)g+=`<circle cx="${890+i*6}" cy="86" r="${14+i*4}" style="fill:var(--mut);animation-delay:${i*1.4}s" class="smoke" opacity="0"/>`;
  g+=ridge(r,182,16,40,'l3');
 }else if(look==='patio'){
  g+=`<circle cx="210" cy="62" r="24" ${SF('sun')} opacity=".85"/>`;
  // two strings of lights
  for(const [y0,sag,off] of [[18,46,0],[10,34,60]]){let d='',bulbs='';for(let x=-40;x<1480;x+=240){d+=`M${x} ${y0} Q${x+120} ${y0+sag*2} ${x+240} ${y0}`;for(let t=.1;t<1;t+=.2){const bx=x+240*t,by=(1-t)*(1-t)*y0+2*(1-t)*t*(y0+sag*2)+t*t*y0;
    bulbs+=`<circle cx="${(bx+off/6).toFixed(0)}" cy="${(by+7).toFixed(0)}" r="5" ${SF('sun')} class="tw" style="animation-delay:${(r()*3).toFixed(2)}s"/>`}}
   g+=`<path d="${d}" style="fill:none;stroke:var(--l4);stroke-width:1.6;opacity:.7"/>`+bulbs}
  // tiles + plants
  g+=`<path d="M0 200 L0 170 L1440 170 L1440 200Z" ${SF('l1')}/>`;for(let x=0;x<1440;x+=60)g+=`<path d="M${x} 170 V200" style="stroke:var(--l2);stroke-width:2"/>`;
  for(const x of [90,460,820,1230]){g+=`<path d="M${x-22} 140 h44 l-6 32 h-32Z" ${SF('l2')}/>`;for(let k=0;k<7;k++){const a=-1.2+k*.4,len=34+r()*18;g+=`<path d="M${x} 140 q${(Math.cos(a-1.57)*len*.4).toFixed(0)} -${(len*.6).toFixed(0)} ${(Math.sin(a)*len*.9).toFixed(0)} -${(len*.95).toFixed(0)}" style="fill:none;stroke:var(--l3);stroke-width:5;stroke-linecap:round"/>`}}
  g+=`<path d="M1010 170 v-34 h50 v34 M1006 136 h58 M1020 136 v-30 h30 v30" style="fill:none;stroke:var(--l4);stroke-width:4;stroke-linejoin:round"/>`;
  // two lounge chairs with striped cushions
  for(const x of [560,680]){
   g+=`<g transform="translate(${x} 170)"><path d="M4 0 v-12 M84 0 v-12 M30 0 v-12 M60 0 v-12" style="stroke:var(--l4);stroke-width:3;stroke-linecap:round"/>
    <path d="M0 -12 H88 l4 -3 H24 L8 -42 L2 -40 L18 -15 H0Z" style="fill:var(--l4)"/>
    <path d="M24 -18 H90 q3 0 3 3 v0 H22Z M7 -40 L22 -17 L27 -18 L12 -41Z" style="fill:var(--cush)"/>
    <path d="M38 -18 v3 M52 -18 v3 M66 -18 v3 M80 -18 v3 M12 -34 l4 -2 M16 -28 l4 -2 M20 -22 l4 -2" style="stroke:var(--k2);stroke-width:2;opacity:.8"/></g>`}
  // the dog (and, after dark, what it turns into)
  const dog=(tailCls)=>`<g style="fill:var(--dog)"><ellipse cx="5" cy="-9" rx="10" ry="8.5"/><path d="M-11 0 v-15 q-2 -8 2 -14 l8 2 q2 8 0 14 l-3 13Z"/>
    <path d="M-9 0 h-5 v-2 h3Z M2 0 h-6 v-3 h4Z"/>
    <g class="${tailCls}"><path d="M13 -6 q8 -2 9 -12 q-1 6 -9 9Z" style="fill:none;stroke:var(--dog);stroke-width:3;stroke-linecap:round"/></g>
    <ellipse cx="-9" cy="-31" rx="7" ry="6"/><path d="M-14 -33 q-6 0 -9 3 q1 3 5 3 l4 -1Z"/><circle cx="-22.5" cy="-30.5" r="1.4" fill="#1b140e"/>
    <path d="M-6 -36 q5 0 6 7 q-1 3 -3 2 q-1 -4 -4 -6Z" style="fill:var(--dogEar)"/><circle cx="-12" cy="-32.5" r=".9" fill="#1b140e"/><path d="M-12 -24 h6 v2 h-6Z" style="fill:var(--acc)"/></g>`;
  const wolfBody=`<path d="M10 -22 Q22 -20 27 -8 Q20 -13 12 -13Z"/>
    <path d="M8 -44 Q17 -34 15 -22 L17 -18 L15 -18 L14 -20 L13 -17 L12 -20 L11 -18 Q11 -30 4 -38Z"/>
    <path d="M4 -24 L12 -14 L8 -4 L12 0 L2 0 L2 -4 L4 -12 L-2 -20Z"/><path d="M-6 -24 L-2 -14 L-8 -4 L-4 0 L-14 0 L-12 -4 L-8 -14 L-12 -22Z"/>
    <path d="M-14 -22 Q-18 -36 -12 -46 l-4 -2 l3 -2 l-3 -3 l5 0 Q-6 -54 4 -52 Q14 -48 14 -36 Q14 -26 8 -20 L6 -16 L3 -21 L0 -16 L-3 -21 L-6 -16 L-8 -21 L-11 -17Z"/>
    <path d="M-10 -44 Q-20 -36 -20 -24 L-22 -20 L-20 -20 L-19 -22 L-18 -19 L-17 -22 L-16 -19 Q-14 -30 -6 -38Z"/>
    <g class="howl"><path d="M-8 -50 Q-8 -58 -4 -60 L2 -58 Q4 -52 2 -48Z"/><ellipse cx="-4" cy="-62" rx="7" ry="6"/><path d="M-3 -66 l1 -9 l4 8Z M1 -65 l5 -7 l0 8Z"/>
     <path d="M-9 -65 L-22 -74 L-21 -71 L-10 -60Z"/><path d="M-9 -60 L-20 -66 L-19 -63.5 L-8 -57Z"/><circle cx="-6.5" cy="-63.5" r="1" fill="#ffd166"/></g>`;
  const wolf=`<g transform="translate(-1.2 -.7)" style="fill:var(--wolfRim);opacity:.7">${wolfBody}</g><g style="fill:var(--wolf)">${wolfBody.replace('fill="#ffd166"','fill="#ffd166" class="wolfeye"')}</g>`;
  g+=`<g transform="translate(320 170) scale(1.2)"><g class="day">${dog('wag')}</g>
   <g class="night"><g class="dogm">${dog('wag')}</g><g class="wolfm">${wolf}<path class="howlw" d="M-28 -84 q-4 -4 -2 -9 M-34 -87 q-6 -6 -3 -14 M-40 -90 q-8 -8 -4 -19" style="fill:none;stroke:var(--sun);stroke-width:1.2;stroke-linecap:round"/></g></g></g>`;
 }else if(look==='galaxy'){
  g+=`<defs><radialGradient id="neb1"><stop offset="0" style="stop-color:var(--l1);stop-opacity:.75"/><stop offset="1" style="stop-color:var(--l1);stop-opacity:0"/></radialGradient>
   <radialGradient id="neb2"><stop offset="0" style="stop-color:var(--l2);stop-opacity:.6"/><stop offset="1" style="stop-color:var(--l2);stop-opacity:0"/></radialGradient>
   <radialGradient id="core"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".25" style="stop-color:var(--sun);stop-opacity:.7"/><stop offset="1" style="stop-color:var(--l3);stop-opacity:0"/></radialGradient>
   <filter id="mwb" x="-10%" y="-200%" width="120%" height="500%"><feGaussianBlur stdDeviation="14"/></filter><linearGradient id="pl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--sun)"/><stop offset="1" style="stop-color:var(--l1)"/></linearGradient></defs>`;
  // nebula clouds and a band of the milky way
  g+=`<ellipse cx="300" cy="90" rx="360" ry="90" fill="url(#neb1)" class="gl"/><ellipse cx="1050" cy="120" rx="420" ry="80" fill="url(#neb2)" class="gl" style="animation-delay:1.2s"/>`;
  g+=`<g transform="rotate(-8 720 100)"><ellipse cx="720" cy="100" rx="780" ry="34" style="fill:var(--l3);opacity:.4" filter="url(#mwb)"/>`;
  for(let i=0;i<160;i++){const x=r()*1500-30,y=100+(r()-.5)*(r()*60);g+=`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(1)}" r="${(.4+r()*.9).toFixed(1)}" fill="#fff" opacity="${(.3+r()*.6).toFixed(2)}"/>`}
  g+=`</g>`+stars(r,90,200);
  // a spiral galaxy
  g+=`<g transform="translate(560 70) rotate(-25) scale(1 .42)"><circle r="70" fill="url(#core)"/>`;
  for(let a=0;a<2;a++){let d='';for(let t=0;t<=1;t+=.04){const ang=a*Math.PI+t*Math.PI*2.4,rad=8+t*64;d+=`${t?'L':'M'}${(Math.cos(ang)*rad).toFixed(1)} ${(Math.sin(ang)*rad).toFixed(1)}`}g+=`<path d="${d}" style="fill:none;stroke:var(--l4);stroke-width:5;opacity:.35;stroke-linecap:round"/>`}
  g+=`</g>`;
  // ringed planet and a small moon
  g+=`<circle cx="1210" cy="92" r="34" fill="url(#pl)"/><ellipse cx="1210" cy="92" rx="62" ry="12" transform="rotate(-18 1210 92)" style="fill:none;stroke:var(--l4);stroke-width:3;opacity:.7"/>
   <path d="M1152 104 a62 12 -18 0 0 116 -24" transform="rotate(0)" style="fill:none;stroke:var(--l4);stroke-width:3;opacity:0"/><circle cx="1300" cy="56" r="8" style="fill:var(--l2)"/>`;
  // a comet that streaks across now and then
  g+=`<defs><linearGradient id="ctail" x1="0" y1="0" x2="1" y2="0"><stop offset="0" style="stop-color:var(--l2);stop-opacity:0"/><stop offset=".7" style="stop-color:var(--l3);stop-opacity:.45"/><stop offset="1" stop-color="#fff" stop-opacity=".95"/></linearGradient>
   <radialGradient id="chead"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#fff" stop-opacity=".9"/><stop offset="1" style="stop-color:var(--l2);stop-opacity:0"/></radialGradient></defs>
   <g transform="translate(0 30) rotate(7)"><g class="comet"><path d="M-260 0 L-6 -4.5 Q0 0 -6 4.5Z" fill="url(#ctail)"/><path d="M-200 0 L-4 -1.6 L-4 1.6Z" fill="#fff" opacity=".7"/><circle r="9" fill="url(#chead)"/><circle r="2.6" fill="#fff"/></g></g>`;
 }else if(look==='campfire'){
  g+=stars(r,70,120)+`<circle cx="1220" cy="44" r="18" ${SF('sun')}/><circle cx="1229" cy="38" r="16" style="fill:var(--k1)"/>`;
  for(let i=0;i<40;i++){const x=r()*1480-20;g+=pine(Math.round(x),186+r()*6,60+r()*50,'l1')}
  g+=`<path d="M0 200 L0 184 Q720 176 1440 186 L1440 200Z" ${SF('l2')}/>`;
  const cx=720;g+=`<ellipse cx="${cx}" cy="170" rx="140" ry="60" fill="url(#glo-${sid})" class="gl" opacity=".6"/>`;
  g+=`<path d="M${cx-48} 192 L${cx+40} 172 l6 8 L${cx-42} 200Z M${cx+48} 192 L${cx-40} 172 l-6 8 L${cx+42} 200Z" ${SF('l3')}/>`;
  g+=`<path class="flame" d="M${cx} 186 c-26 0 -30 -22 -18 -40 c6 -10 4 -20 2 -28 c14 8 24 22 22 36 c6 -6 8 -14 6 -22 c12 14 18 30 10 42 c-4 8 -12 12 -22 12Z" ${SF('l4')}/>`;
  g+=`<path class="flame" style="fill:#fff3c4;animation-delay:.3s" d="M${cx} 186 c-12 0 -16 -10 -10 -20 c4 -6 4 -12 4 -16 c8 6 14 14 12 24 c2 -2 4 -6 4 -10 c6 8 6 18 0 22Z"/>`;
  for(let i=0;i<9;i++)g+=`<circle class="spark" cx="${cx-20+r()*40}" cy="${150+r()*10}" r="1.6" ${SF('l4')} style="animation-delay:${(r()*2.6).toFixed(2)}s" opacity="0"/>`;
  // folks around the fire, lit on the side facing it
  const torso=`<path d="M-5 0 Q-7 -14 -2 -22 Q2 -25 6 -22 Q8 -12 6 0Z"/><circle cx="3" cy="-28" r="4.6"/><path d="M-4 0 L12 -2 L13 9 L8.5 9 L8.5 2 L-2 4Z"/>`;
  const roaster=`${torso}<path d="M4 -18 L14 -12 L13 -9.5 L3 -15Z"/>`;
  const strummer=`${torso}<g transform="rotate(-24 6 -6)" class="gtr"><rect x="10" y="-7.2" width="20" height="2.4"/><rect x="29" y="-8" width="4.5" height="4" rx="1"/><ellipse cx="5" cy="-6" rx="7.5" ry="5"/><circle cx="7" cy="-6" r="1.6" style="fill:#1a0f08"/></g><g class="strum"><path d="M2 -18 L10 -9 L8.5 -7.5 L1 -15Z"/></g>`;
  const hugger=`<path d="M-6 0 Q-8 -12 -1 -21 Q3 -23 6 -19 Q5 -10 4 0Z"/><circle cx="5" cy="-24" r="4.4"/><path d="M-4 0 L6 -12 L11 -11 L10 8 L6 8 L6 -4 L0 3Z"/><path d="M1 -17 L9 -10 L7 -8 L0 -13Z"/>`;
  const folk=(x,flip,body,sc=1,extra='')=>`<g transform="translate(${x} 177) scale(${flip*sc} ${sc})"><ellipse cx="2" cy="3" rx="15" ry="4.5" ${SF('l3')}/>
   <g transform="translate(1.1 -.4)" style="fill:var(--l4);opacity:.55">${body}</g><g style="fill:var(--folk)">${body.replace('class="gtr"','class="gtr" style="fill:#7a4524"')}</g>${extra}</g>`;
  const stick=`<g class="roast"><path d="M14 -11 L44 -22" style="stroke:var(--folk);stroke-width:1.2;stroke-linecap:round"/><ellipse cx="45.5" cy="-22.5" rx="2.6" ry="2" fill="#fff4dc"/><ellipse cx="46.5" cy="-22" rx="1.4" ry="1.6" style="fill:var(--l4);opacity:.6"/></g>`;
  g+=folk(cx-88,1,roaster,1.15,stick)+folk(cx+92,-1,strummer,1.15)+folk(cx-150,1,hugger,1);
  // a UFO streaks across every 20 seconds
  g+=`<g transform="translate(0 46)"><g class="ufo"><g class="ufowob">
   <path d="M-10 18 L10 18 L22 70 L-22 70Z" class="beam" style="fill:var(--ufoBeam)"/>
   <ellipse cx="0" cy="-5" rx="9" ry="7.5" style="fill:var(--ufoDome);opacity:.85"/><ellipse cx="0" cy="0" rx="25" ry="6.5" style="fill:#8f98aa"/><ellipse cx="0" cy="-1.5" rx="25" ry="3" style="fill:#b7bfce"/><ellipse cx="0" cy="3" rx="15" ry="3" style="fill:#5d6577"/>
   ${[-18,-9,0,9,18].map((x,i)=>`<circle cx="${x}" cy="1.5" r="1.7" class="ufol" style="fill:${i%2?'#7cf2ff':'#c4ff7a'};animation-delay:${(i*.15).toFixed(2)}s"/>`).join('')}</g></g></g>`;
 }
 return `<svg viewBox="0 0 1440 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${sky}${g}</svg>`;
}
let look='classic';try{look=localStorage.getItem(LS+'-look')||'classic'}catch(e){}
let lookRef=null;
let mode='auto';try{mode=localStorage.getItem(LS+'-mode')||'auto'}catch(e){}
function applyMode(m,save){
 if(!['light','dark','auto'].includes(m))m='auto';mode=m;
 if(m==='auto')delete document.documentElement.dataset.mode;else document.documentElement.dataset.mode=m;
 document.querySelectorAll('#modeSeg [data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===m)));
 if(save){try{localStorage.setItem(LS+'-mode',m)}catch(e){}if(lookRef&&canEdit)lookRef.set({look,mode,at:new Date().toISOString()}).catch(()=>{})}
}
$('modeSeg').addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(b)applyMode(b.dataset.mode,true)});
applyMode(mode);
function applyLook(l,save){
 if(!LOOKS.some(x=>x[0]===l))l='classic';look=l;
 document.documentElement.dataset.look=l;
 const sc=$('scene');sc.hidden=l==='classic';sc.innerHTML=l==='classic'?'':sceneSVG(l);
 const m=document.querySelector('meta[name=theme-color]');if(m)m.content=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
 if(save){try{localStorage.setItem(LS+'-look',l)}catch(e){}if(lookRef&&canEdit)lookRef.set({look:l,mode,at:new Date().toISOString()}).catch(()=>{})}
 renderLooks();
}
function renderLooks(){const g=$('thGrid');if(!g||!$('themeDlg').classList.contains('on'))return;
 g.innerHTML=LOOKS.map(([k,n,d])=>`<button type="button" class="thopt" data-look="${k}" data-pick="${k}" aria-pressed="${k===look}"><div class="pv${k==='classic'?' classic':''}">${k==='classic'?'Aa':pvIds(sceneSVG(k))}</div>
  <div><b>${n}</b><br><span>${d}</span></div><div class="thsw"><i style="background:var(--bg)"></i><i style="background:var(--card)"></i><i style="background:var(--acc)"></i><i style="background:var(--ink)"></i></div></button>`).join('')}
// dialogs and the keyboard: focus moves into a dialog when it opens and back where it was when it closes,
// and Tab stays inside the dialog on top, so keyboard and screen-reader users aren't left behind it
{const before=new Map();
 const stops=m=>[...m.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"])')]
  .filter(e=>!e.disabled&&e.getClientRects().length&&!e.closest('[hidden]'));
 const top=()=>{const ms=[...document.querySelectorAll('.modal.on')];return ms[ms.length-1]||null};
 const watch=new MutationObserver(list=>{for(const r of list){const m=r.target,on=m.classList.contains('on');
  if(on&&!before.has(m)){before.set(m,document.activeElement);
   setTimeout(()=>{if(m.classList.contains('on')&&!m.contains(document.activeElement)){const f=m.querySelector('[autofocus]')||stops(m).find(e=>!e.matches('.x,[data-close],[aria-label="Close"]'))||stops(m)[0];if(f)f.focus({preventScroll:true})}},80)}
  else if(!on&&before.has(m)){let back=before.get(m);before.delete(m);
   setTimeout(()=>{if(top())return;const d=back&&back.closest&&back.closest('details:not([open])');if(d)back=d.querySelector('summary');
    if(back&&back.isConnected&&back.getClientRects().length&&back!==document.body)back.focus({preventScroll:true})},0)}}});
 document.querySelectorAll('.modal').forEach(m=>watch.observe(m,{attributes:true,attributeFilter:['class']}));
 document.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const m=top();if(!m)return;const f=stops(m);if(!f.length)return;
  const a=f[0],z=f[f.length-1],cur=document.activeElement;
  if(!m.contains(cur)){e.preventDefault();a.focus();return}
  if(e.shiftKey&&cur===a){e.preventDefault();z.focus()}else if(!e.shiftKey&&cur===z){e.preventDefault();a.focus()}},true)}
// keep the More menu on screen when the buttons sit at the left (a long tagline in some languages wraps them)
// on a phone the menu is its four headings; tapping one opens it (an update that's ready shows either way)
const MENU_PH=matchMedia('(max-width:760px)');
function menuGroups(open){for(const h of $('moreMenu').querySelectorAll('.mgh')){const g=h.closest('.mgrp'),ph=MENU_PH.matches,on=!ph||h===open;
 g.classList.toggle('shut',!on);if(ph){h.setAttribute('role','menuitem');h.tabIndex=0;h.setAttribute('aria-expanded',String(on))}else{h.removeAttribute('role');h.removeAttribute('tabindex');h.removeAttribute('aria-expanded')}}}
MENU_PH.addEventListener('change',()=>menuGroups());menuGroups();
$('moreMenu').addEventListener('click',e=>{const h=e.target.closest('.mgh');if(h&&MENU_PH.matches)menuGroups(h.getAttribute('aria-expanded')==='true'?null:h)});
$('moreMenu').addEventListener('keydown',e=>{const h=e.target.closest('.mgh');if(h&&MENU_PH.matches&&(e.key==='Enter'||e.key===' ')){e.preventDefault();h.click()}});
$('moreMenu').addEventListener('toggle',()=>{if($('moreMenu').open)menuGroups()});
$('moreMenu').addEventListener('toggle',()=>{const m=$('moreMenu').querySelector('.menu');m.style.right='';
 if(!$('moreMenu').open||innerWidth<=760)return;const r=m.getBoundingClientRect();if(r.left<8)m.style.right=(r.left-8)+'px'});
// language: "Automatic" follows the computer's language when Storytime has it
{const sel=$('langSel'),cur=I18N.chosen();
 sel.innerHTML=`<option value="auto">${esc(_t('Automatic'))}</option>`+I18N.list().map(([k,n])=>`<option value="${k}">${esc(n)}</option>`).join('')+`<option value="help">${esc(_t('Help translate…'))}</option>`;
 const keep=()=>sel.value=I18N.list().some(([k])=>k===I18N.chosen())?I18N.chosen():'auto';keep();
 sel.onclick=e=>e.stopPropagation();
 // the last choice opens the "Fix a translation" form for the language in use, instead of switching
 sel.onchange=()=>{if(sel.value!=='help')return I18N.set(sel.value);
  const n=(I18N.list().find(([k])=>k===I18N.lang)||[])[1];
  window.open('https://github.com/'+REPO+'/issues/new?template=translation.yml'+(n?'&language='+encodeURIComponent(n):'')+'&version='+encodeURIComponent(APP_VERSION),'_blank','noopener');keep()}}
$('themeBtn').onclick=()=>{$('moreMenu').open=false;$('themeDlg').classList.add('on');applyMode(mode);renderLooks();setTimeout(()=>$('thGrid').querySelector('[aria-pressed=true]')?.focus(),30)};
$('thGrid').addEventListener('click',e=>{const b=e.target.closest('[data-pick]');if(b)applyLook(b.dataset.pick,true)});
$('thClose').onclick=()=>$('themeDlg').classList.remove('on');
$('themeDlg').addEventListener('click',e=>{if(e.target===$('themeDlg'))$('themeDlg').classList.remove('on')});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('themeDlg').classList.contains('on'))$('themeDlg').classList.remove('on')});
applyLook(look);

