/* ---------- people: a profile for each reader of one library (desktop apps and their phones) ---------- */
// The books are shared; each person's reading (status, place, ratings, highlights, thoughts, goals) is
// their own. The server keeps them apart and decides what a kids' profile can see; this is the page side.
let WHO={on:false,me:'main',kid:false,people:[],manage:false};
const whoKid=()=>WHO.on&&WHO.kid;
const peopleApi=async(method,path='',body)=>{const r=await fetch('/api/people'+path,{method,headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 return {ok:r.ok,status:r.status,j:await r.json().catch(()=>({}))}};
const whoHue=id=>hash(String(id))%360;
const whoFace=(p,big)=>`<span class="whoface${big?' big':''}" style="--h:${whoHue(p.id)}" aria-hidden="true">${esc(p.emoji||String(p.name||'?').trim().charAt(0).toUpperCase()||'?')}</span>`;
const whoMe=()=>WHO.people.find(p=>p.id===WHO.me)||null;
const whoKey='storytime-who';
const whoStored=()=>{try{return localStorage.getItem(whoKey)||'main'}catch(e){return 'main'}};
const whoStore=id=>{try{if(id&&id!=='main')localStorage.setItem(whoKey,id);else localStorage.removeItem(whoKey)}catch(e){}};

// before the library loads: find out who's reading on this device (and ask, if nobody has chosen yet)
async function whoStart(){
 if(!window.__STORYTIME_STANDALONE)return;
 let r;try{r=await peopleApi('GET')}catch(e){return} // a phone away from the Wi-Fi carries on with its own copy
 if(!r.ok)return;
 WHO={...WHO,...r.j};
 if(WHO.on&&!WHO.me){showWho(true);return new Promise(()=>{})} // choosing reloads the page
 const me=WHO.on?WHO.me:'main';if(window.__storytimeWho)window.__storytimeWho(me);
 // (only when the choice could be kept: with this browser's storage blocked, reloading would never end)
 if(me!==whoStored()){whoStore(me);if(whoStored()===me){location.reload();return new Promise(()=>{})}}
 applyWho();
}
function applyWho(){
 const me=whoMe(),b=$('whoBtn');
 b.hidden=!WHO.on||!me;
 if(me){b.innerHTML=whoFace(me)+`<span class="whoname">${esc(me.name||'Me')}</span>`;b.title='Switch profile';b.setAttribute('aria-label',`${me.name||'Me'}: switch profile`)}
 document.body.classList.toggle('kidmode',whoKid());
 $('peopleBtn').hidden=!window.__STORYTIME_STANDALONE||REMOTE||whoKid();
}
function drawWho(required){
 $('whoGrid').innerHTML=WHO.people.map(p=>`<button type="button" class="whoopt${p.id===WHO.me?' cur':''}" data-pid="${esc(p.id)}">${whoFace(p,1)}<span>${esc(p.name||'Me')}</span>${p.pin?'<small>🔒 PIN</small>':p.kid?'<small>Kids</small>':''}</button>`).join('');
 $('whoPin').hidden=true;$('whoGrid').hidden=false;$('whoMsg').textContent='';
 $('whoClose').hidden=required;$('whoManage').hidden=required||!WHO.manage||whoKid()||REMOTE;
}
function showWho(required){
 drawWho(required);$('who').classList.add('on');$('who').dataset.required=required?'1':'';
 setTimeout(()=>{const c=$('whoGrid').querySelector('.cur')||$('whoGrid').querySelector('button');if(c)c.focus()},30);
}
let whoPicked=null;
async function whoUse(id,pin){
 $('whoMsg').textContent='Opening…';
 try{
  // anything not yet saved goes out as the person who made it
  if(window.__storytimeFlush)await window.__storytimeFlush();
  const {ok,status,j}=await peopleApi('POST','/use',{id,pin});
  if(ok){whoStore(id);location.reload();return}
  if(status===403){$('whoMsg').textContent='That PIN isn’t right.';$('whoPinIn').select();return}
  if(status===429){$('whoMsg').textContent=`Too many wrong PINs. Try again in ${j.wait||30} seconds.`;return}
  $('whoMsg').textContent=j.error||'That didn’t work.';
 }catch(e){$('whoMsg').textContent='Couldn’t reach the Storytime app.'}
}
$('whoGrid').addEventListener('click',e=>{const b=e.target.closest('[data-pid]');if(!b)return;const p=WHO.people.find(x=>x.id===b.dataset.pid);if(!p)return;
 if(p.id===WHO.me&&$('who').dataset.required!=='1'){$('who').classList.remove('on');return}
 if(p.pin){whoPicked=p.id;$('whoGrid').hidden=true;$('whoPin').hidden=false;$('whoPinL').textContent=`${p.name||'Me'}’s PIN`;$('whoPinIn').value='';$('whoMsg').textContent='';$('whoPinIn').focus();return}
 whoUse(p.id)});
$('whoPin').addEventListener('submit',e=>{e.preventDefault();if(whoPicked)whoUse(whoPicked,$('whoPinIn').value)});
$('whoPinBack').onclick=()=>{$('whoPin').hidden=true;$('whoGrid').hidden=false;$('whoMsg').textContent='';const b=$('whoGrid').querySelector(`[data-pid="${whoPicked}"]`);if(b)b.focus()};
$('whoBtn').onclick=()=>showWho(false);
$('whoClose').onclick=()=>$('who').classList.remove('on');
$('who').addEventListener('click',e=>{if(e.target===$('who')&&$('who').dataset.required!=='1')$('who').classList.remove('on')});
$('whoManage').onclick=()=>{$('who').classList.remove('on');openPeople()};
// the profile this device was using was removed, or its PIN changed: choose again
window.addEventListener('storytime-pick',()=>{peopleApi('GET').then(({j})=>{WHO={...WHO,...j,me:null};showWho(true)}).catch(()=>{})});

/* managing profiles: on the computer, by a grown-up */
function drawPeople(){
 const list=WHO.on?WHO.people:[];
 $('pplMeRow').hidden=WHO.on;$('pplTip').hidden=!list.some(p=>p.kid)||list.every(p=>p.kid||p.pin);
 $('pplList').innerHTML=list.map(p=>`<div class="pplrow" data-pid="${esc(p.id)}">${whoFace(p,1)}
  <div class="pplmain"><div class="pplgrid"><div><label for="pn_${esc(p.id)}">Name</label><input id="pn_${esc(p.id)}" data-f="name" maxlength="40" value="${esc(p.name||'')}" autocomplete="off"></div>
   <div><label for="pe_${esc(p.id)}">Picture</label><input id="pe_${esc(p.id)}" data-f="emoji" maxlength="16" value="${esc(p.emoji||'')}" autocomplete="off" placeholder="🙂"></div></div>
   <div class="pplacts">${p.id===WHO.me?'<span class="pplyou">This is you</span>':''}
    ${p.kid?`<button type="button" class="sm" data-do="books">Choose their books</button>`:`<button type="button" class="sm" data-do="pin">${p.pin?'Change PIN':'Set a PIN'}</button>${p.pin?'<button type="button" class="sm" data-do="nopin">Remove PIN</button>':''}`}
    ${p.id!=='main'?`<label class="tog sm"><input type="checkbox" data-do="kid"${p.kid?' checked':''}> Kids’ profile</label><button type="button" class="sm danger" data-do="remove">Remove</button>`:''}</div>
   <form class="pplpin" hidden><label for="pp_${esc(p.id)}">New PIN <span class="hint">· 4 or more numbers or letters</span></label><input id="pp_${esc(p.id)}" type="password" autocomplete="new-password" inputmode="numeric" maxlength="64"><button class="pri sm">Save PIN</button></form>
   <div class="pplconfirm" hidden><b>Remove ${esc(p.name||'this profile')}?</b> Their reading (places, ratings, highlights, thoughts) goes with them. The books stay. <button type="button" class="sm danger" data-do="removeyes">Remove</button> <button type="button" class="sm" data-do="removeno">Keep</button></div>
  </div></div>`).join('');
 $('pplAddBtn').textContent=WHO.on?'Add':'Set up profiles';
}
// a change made in the window counts for more than a look-up that set off before it (and came back after)
let pplSeq=0;
async function pplDo(body){pplSeq++;
 $('pplMsg').textContent='Working…';
 try{const {ok,j}=await peopleApi('POST','',body);
  if(!ok){$('pplMsg').textContent=j.error==='pinlen'?'A PIN needs at least 4 numbers or letters.':j.error==='name'?'Give them a name.':(j.error||'That didn’t work.');return null}
  const first=!WHO.on&&j.on;
  WHO.people=j.people||WHO.people;WHO.on=!!j.on;if(first)WHO.me='main';if(!WHO.on)WHO.me='main';
  $('pplMsg').textContent='';drawPeople();applyWho();renderKidsRowHint();return j}
 catch(e){$('pplMsg').textContent='Couldn’t reach the Storytime app.';return null}
}
function openPeople(){$('moreMenu').open=false;drawPeople();$('pplMsg').textContent='';$('people').classList.add('on');
 const seq=pplSeq;peopleApi('GET').then(({j})=>{if(j&&j.people&&seq===pplSeq){WHO={...WHO,...j};drawPeople()}}).catch(()=>{});
 setTimeout(()=>(WHO.on?$('pplName'):$('pplMe')).focus(),30)}
$('peopleBtn').onclick=openPeople;
$('pplAdd').addEventListener('submit',async e=>{e.preventDefault();
 const name=$('pplName').value.trim();if(!name){$('pplMsg').textContent='Give them a name.';$('pplName').focus();return}
 const j=await pplDo({op:'add',name,emoji:$('pplEmoji').value.trim(),kid:$('pplKid').checked,mainName:$('pplMe').value.trim()});
 if(j){$('pplName').value='';$('pplEmoji').value='';const kid=$('pplKid').checked;$('pplKid').checked=false;
  $('pplMsg').textContent=kid?`Added ${name}. Choose which books they can see.`:`Added ${name}.`;
  if(kid&&j.id)openKids();else $('pplName').focus()}});
$('pplList').addEventListener('change',e=>{const row=e.target.closest('[data-pid]');if(!row)return;const id=row.dataset.pid;
 if(e.target.dataset.f)pplDo({op:'edit',id,[e.target.dataset.f]:e.target.value.trim()});
 else if(e.target.dataset.do==='kid')pplDo({op:'edit',id,kid:e.target.checked})});
$('pplList').addEventListener('click',async e=>{const b=e.target.closest('[data-do]');if(!b||b.tagName==='INPUT')return;const row=b.closest('[data-pid]'),id=row.dataset.pid;
 const d=b.dataset.do;
 if(d==='pin'){const f=row.querySelector('.pplpin');f.hidden=!f.hidden;if(!f.hidden)f.querySelector('input').focus()}
 else if(d==='nopin')pplDo({op:'pin',id,pin:''});
 else if(d==='books')openKids();
 else if(d==='remove'){row.querySelector('.pplconfirm').hidden=false;row.querySelector('[data-do=removeno]').focus()}
 else if(d==='removeno')row.querySelector('.pplconfirm').hidden=true;
 else if(d==='removeyes'){const j=await pplDo({op:'remove',id});if(j){$('pplMsg').textContent='Removed.';if(!j.on){whoStore('main')}}}});
$('pplList').addEventListener('submit',async e=>{e.preventDefault();const row=e.target.closest('[data-pid]');const pin=e.target.querySelector('input').value;
 const j=await pplDo({op:'pin',id:row.dataset.pid,pin});if(j)$('pplMsg').textContent='PIN saved.'});
$('pplClose').onclick=()=>$('people').classList.remove('on');
$('people').addEventListener('click',e=>{if(e.target===$('people'))$('people').classList.remove('on')});

/* which books kids' profiles see */
let kidsSel=new Set();
function drawKids(){
 const q=$('kidsQ').value.trim().toLowerCase();
 const all=[...books.entries()].filter(([,b])=>b.title).sort((a,b)=>String(a[1].title).localeCompare(String(b[1].title)));
 const shown=all.filter(([,b])=>!q||(b.title+' '+(b.author||'')).toLowerCase().includes(q));
 $('kidsList').innerHTML=shown.length?shown.slice(0,600).map(([id,b])=>`<label class="kidsbook"><input type="checkbox" data-id="${esc(id)}"${kidsSel.has(id)?' checked':''}> <span><b>${esc(b.title)}</b>${b.author?` <span class="hint">${esc(b.author)}</span>`:''}</span></label>`).join('')
  :`<p class="hint">${q?'No books match.':'Your library is empty.'}</p>`;
 $('kidsMsg').textContent=`${kidsSel.size} book${kidsSel.size===1?'':'s'} ticked`;
}
function openKids(){kidsSel=new Set([...books.entries()].filter(([,b])=>b.kids).map(([id])=>id));$('kidsQ').value='';drawKids();$('kidsDlg').classList.add('on');setTimeout(()=>$('kidsQ').focus(),30)}
$('kidsQ').addEventListener('input',drawKids);
$('kidsList').addEventListener('change',e=>{const id=e.target.dataset.id;if(!id)return;if(e.target.checked)kidsSel.add(id);else kidsSel.delete(id);$('kidsMsg').textContent=`${kidsSel.size} book${kidsSel.size===1?'':'s'} ticked`});
$('kidsAll').onclick=()=>{for(const [id,b] of books)if(/children|kids|middle grade|picture book/i.test((b.genre||'')+' '+(b.tags||[]).join(' ')))kidsSel.add(id);drawKids()};
$('kidsSave').onclick=async()=>{$('kidsSave').disabled=true;let n=0;
 try{for(const [id,b] of books){const want=kidsSel.has(id);if(!!b.kids!==want){const nb={...b};if(want)nb.kids=true;else delete nb.kids;await put(id,nb);n++}}
  $('kidsDlg').classList.remove('on');toast(n?`Updated ${n} book${n===1?'':'s'} for kids’ profiles.`:'Nothing changed.')}
 finally{$('kidsSave').disabled=false}};
$('kidsClose').onclick=()=>$('kidsDlg').classList.remove('on');
$('kidsDlg').addEventListener('click',e=>{if(e.target===$('kidsDlg'))$('kidsDlg').classList.remove('on')});

// the book editor: grown-ups choose whether a book shows in kids' profiles; kids change only their own reading
function renderKidsRowHint(){$('kidsRow').hidden=!(WHO.on&&WHO.people.some(p=>p.kid))||whoKid()}
function whoEditor(b){
 renderKidsRowHint();$('kidsChk').checked=!!(b&&b.kids);
 if(whoKid()){F.forEach(k=>{if(k!=='status')$(k).disabled=true});$('tags').disabled=true;$('delBtn').hidden=true;$('webRow').hidden=true;$('cvActs').hidden=true}
}
