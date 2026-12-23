/* ---------- comics: series, issue, year from the file name; details and covers from Comic Vine or Metron ---------- */
// Most comic files are named the same way: "Saga 001 (2012) (Digital) (Scanner).cbz", "Batman v3 #50.cbz",
// "Invincible Vol. 01.cbz", "Spider-Man 2099 012 - The Fall.cbz". The folder can name the series too.
function parseComicName(name,folder){
 let s=String(name||'').replace(/^.*[\\/]/,'').replace(/\.(cbz|cbr|cb7|cbt|pdf|zip|rar)$/i,'').replace(/_/g,' ').trim();
 const out={};
 const yrIn=s.match(/\((?:[^)]*?\b)?(19[3-9]\d|20[0-4]\d)\)/);if(yrIn)out.year=+yrIn[1];
 s=s.replace(/\s*[\[({][^\])}]*[\])}]/g,' ').replace(/\s+/g,' ').trim();
 // "Saga 001 - The Beginning": what comes after the issue is its title
 const dash=s.match(/^(.*?\d)\s+[-–—]\s+(.+)$/);if(dash&&/[a-z]/i.test(dash[2])){out.title=dash[2].trim();s=dash[1].trim()}
 s=s.replace(/\s*\(?\bof\s+\d+\)?$/i,'').trim();           // "4 of 6"
 const vol=s.match(/\s+(?:v|vol\.?|volume|tpb|book)\s*0*(\d{1,4})\b/i);
 if(vol){out.volume=+vol[1];s=(s.slice(0,vol.index)+' '+s.slice(vol.index+vol[0].length)).replace(/\s+/g,' ').trim()}
 const iss=s.match(/^(.*?[a-z].*?)\s*(#\s*)?(-?\d{1,5}(?:\.\d{1,2})?|½)([a-z]?)\s*$/i);
 if(iss&&(iss[2]||!(+iss[3]>=1930&&+iss[3]<=2049&&!/\d/.test(iss[1].slice(-2))&&iss[3].length===4))){
  out.series=iss[1].replace(/[\s,:–—-]+$/,'').trim();out.number=iss[3]==='½'?'0.5':String(+iss[3]);if(iss[4])out.number+=iss[4].toUpperCase();
 }else if(/[a-z]/i.test(s))out.series=s;
 // "Issue 01", "Chapter 3": the word isn't the series — the folder is
 const generic=/^(issue|chapter|ch\.?|part|episode|ep\.?|no\.?|number|#)$/i.test(out.series||'');
 const genW=generic?out.series:'';if(generic)delete out.series;
 if(folder){
  // the folders, innermost first: "Saga (2012)/Vol 2/" means Saga, volume 2
  var volF=false;const parts=String(folder).split(/[\\/]/).filter(Boolean).reverse();
  for(const f of parts){
   const fy=f.match(/\((19[3-9]\d|20[0-4]\d)\)/);const fn=f.replace(/\s*[\[(][^\])]*[\])]/g,'').replace(/_/g,' ').trim();
   const fv=fn.match(/^(?:v|vol\.?|volume|tpb|book|season)\s*0*(\d{1,4})$/i);
   if(fv){if(!out.volume&&out.number==null){out.volume=+fv[1];volF=true}continue}
   if(!fn||!/[a-z]/i.test(fn)||/^(comics?|downloads?|books?|storytime|inbox|manga|issues?|chapters?)$/i.test(fn))break;
   if(!out.series||(out.number==null&&!out.volume))out.series=fn;
   if(!out.year&&fy)out.year=+fy[1];
   break}}
 if(!out.series&&genW)out.series=genW;
 // "001.cbz" in a series folder: just the issue number
 if(out.series&&out.number==null&&(!out.volume||volF)){const bare=s.match(/^(?:(?:issue|chapter|ch\.?|part|episode|ep\.?|no\.?|number)\s*)?#?\s*0*(\d{1,4}(?:\.\d{1,2})?)$/i);
  if(bare&&!(bare[1].length===4&&+bare[1]>=1930&&+bare[1]<=2049))out.number=String(+bare[1])}
 if(out.volume&&out.number==null)out.collected=true;
 return out}
// the book fields for a comic: "Saga #1", in the series Saga at number 1
function comicTitle(c){
 if(!c.series)return c.title||'';
 const n=c.number!=null?' #'+c.number:c.volume?', Vol. '+c.volume:'';
 return c.series+n+(c.title&&normT(c.title)!==normT(c.series)?': '+c.title:'')}

/* ---- the comic databases, through the desktop app (which keeps the key and password) ---- */
let CDB=null; // {cv,metron} once asked
const cdbOK=()=>!!(CDB&&(CDB.cv||CDB.metron));
async function cdbInfo(){if(!window.__STORYTIME_STANDALONE)return null;try{const r=await fetch('/api/comicdb',{headers:{'X-Storytime':'1'}});if(r.ok)CDB=await r.json()}catch(e){}return CDB}
async function cdbGet(src,path,q){
 const u=new URLSearchParams({src,path,...q});
 const r=await fetch('/api/comicdb/get?'+u,{headers:{'X-Storytime':'1'}});
 if(r.status===401||r.status===403)throw Object.assign(new Error(src==='cv'?'Comic Vine didn’t accept the API key.':'Metron didn’t accept the username or password.'),{code:'auth'});
 if(r.status===420||r.status===429)throw Object.assign(new Error(src==='cv'?'Comic Vine says to slow down. Try again in a while.':'Metron says to slow down. Try again in a minute.'),{code:'rate'});
 if(!r.ok)throw new Error('The comic database didn’t answer.');
 const j=await r.json();
 if(src==='cv'&&j&&j.status_code!==1){if(j.status_code===100)throw Object.assign(new Error('Comic Vine didn’t accept the API key.'),{code:'auth'});if(j.status_code===107)throw Object.assign(new Error('Comic Vine says to slow down. Try again in a while.'),{code:'rate'})}
 return j}
const cdbYear=d=>{const m=String(d||'').match(/^(\d{4})/);return m?+m[1]:null};
const cdbText=h=>strip(String(h||'').replace(/<\/(p|div|h\d|li)>/gi,'\n').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&rsquo;/g,'’').replace(/&lt;/g,'<').replace(/&gt;/g,'>')).replace(/\n{3,}/g,'\n\n').trim();
const cdbNum=n=>String(n??'').replace(/^0+(?=\d)/,'').toLowerCase();
async function cdbSearchCV(c){
 const vols=((await cdbGet('cv','search/',{query:c.series,resources:'volume',limit:'10',field_list:'id,name,start_year,publisher,count_of_issues'})).results||[])
  .filter(v=>v&&v.id&&(normT(v.name)===normT(c.series)||normT(v.name).startsWith(normT(c.series))));
 vols.sort((a,b)=>(normT(b.name)===normT(c.series))-(normT(a.name)===normT(c.series))||(c.year?Math.abs((+a.start_year||0)-c.year)-Math.abs((+b.start_year||0)-c.year):0));
 const out=[];
 for(const v of vols.slice(0,3)){
  if(c.number==null)continue;
  const r=await cdbGet('cv','issues/',{filter:`volume:${v.id},issue_number:${c.number}`,field_list:'id,name,issue_number,cover_date,store_date,image,volume,description,site_detail_url',limit:'5'});
  for(const i of r.results||[])out.push({src:'cv',id:i.id,series:(i.volume&&i.volume.name)||v.name,number:cdbNum(i.issue_number),title:i.name||'',year:cdbYear(i.cover_date)||cdbYear(i.store_date),
   seriesYear:+v.start_year||null,publisher:(v.publisher&&v.publisher.name)||'',summary:cdbText(i.description).slice(0,2000),image:i.image&&(i.image.super_url||i.image.medium_url||i.image.original_url)||'',thumb:i.image&&(i.image.thumb_url||i.image.small_url)||'',url:i.site_detail_url||''});
 }
 return out}
async function cdbSearchMetron(c){
 if(c.number==null)return [];
 const q={series_name:c.series,number:c.number};
 let r=await cdbGet('metron','issue/',c.year?{...q,cover_year:String(c.year)}:q);
 if(!(r.results||[]).length&&c.year)r=await cdbGet('metron','issue/',q);
 return (r.results||[]).slice(0,8).map(i=>({src:'metron',id:i.id,series:(i.series&&i.series.name)||c.series,number:cdbNum(i.number),title:'',year:cdbYear(i.cover_date)||cdbYear(i.store_date),
  seriesYear:i.series&&+i.series.year_began||null,publisher:'',summary:'',image:i.image||'',thumb:i.image||'',url:'https://metron.cloud/issue/'+i.id+'/',label:i.issue||''}))}
// both databases, best matches first
async function cdbSearch(c){
 if(!c||!c.series)return [];
 if(!CDB)await cdbInfo();
 const jobs=[];if(CDB&&CDB.metron)jobs.push(cdbSearchMetron(c));if(CDB&&CDB.cv)jobs.push(cdbSearchCV(c));
 if(c.manga||c.anyKind)jobs.push(mangaSearch(c)); // AniList + MangaDex: no account needed
 const got=await Promise.allSettled(jobs),all=[];let err=null;
 for(const g of got){if(g.status==='fulfilled')all.push(...g.value);else err=err||g.reason}
 if(!all.length&&err)throw err;
 const score=x=>(normT(x.series)===normT(c.series)?4:0)+(c.number!=null&&x.number===cdbNum(c.number)?4:0)+(c.year&&x.year?Math.max(0,3-Math.abs(x.year-c.year)):0);
 // the same issue from both databases is one match; the other one stands by in case the first won't answer
 const seen=new Map();
 return all.map(x=>({...x,score:score(x)})).sort((a,b)=>b.score-a.score).filter(x=>{const k=normT(x.series)+'|'+x.number+'|'+x.year,had=seen.get(k);if(had){if(!had.alt&&had.src!==x.src)had.alt=x;return false}seen.set(k,x);return true})}
// the rest of one issue's details: writers, artists, summary, publisher (from the other database if the first won't say)
async function cdbDetails(x){
 try{return await cdbDetails1(x)}catch(e){if(x.alt&&!(e&&e.code==='rate'&&x.alt.src===x.src))return await cdbDetails1(x.alt);throw e}}
async function cdbDetails1(x){
 const out={...x,writers:[],artists:[]};
 if(x.src==='manga')return {...out,writers:x.writers||[],artists:x.artists||[]}; // already all there
 if(x.src==='cv'){
  const r=(await cdbGet('cv','issue/4000-'+x.id+'/',{field_list:'person_credits,description,name,volume,cover_date,store_date,image'})).results||{};
  for(const p of r.person_credits||[]){const role=String(p.role||'').toLowerCase();if(/writer|plotter|script/.test(role))out.writers.push(p.name);else if(/pencil|artist|inker/.test(role))out.artists.push(p.name)}
  if(r.description)out.summary=cdbText(r.description).slice(0,2000);if(r.name)out.title=r.name;
 }else{
  const r=await cdbGet('metron','issue/'+x.id+'/',{});
  out.publisher=(r.publisher&&r.publisher.name)||'';out.series=(r.series&&r.series.name)||out.series;
  out.title=r.title||(Array.isArray(r.name)?r.name.filter(Boolean).join(' / '):'')||'';out.summary=cdbText(r.desc).slice(0,2000);out.pages=+(r.page_count||r.page)||null;
  out.genre=r.series&&Array.isArray(r.series.genres)&&r.series.genres[0]&&r.series.genres[0].name||'';
  for(const c of r.credits||[]){const roles=(c.role||[]).map(x=>String(x.name||'').toLowerCase()).join(',');if(/writer|script|plot|story/.test(roles))out.writers.push(c.creator);else if(/pencil|artist|inks?\b|inker/.test(roles))out.artists.push(c.creator)}
  if(r.image)out.image=r.image;
 }
 out.writers=[...new Set(out.writers)].slice(0,4);out.artists=[...new Set(out.artists)].slice(0,4);
 return out}
async function cdbImage(url){
 if(!/^https?:\/\//.test(url||''))return null;
 const r=await fetch('/api/fetch?bin=1&url='+encodeURIComponent(url),{headers:{'X-Storytime':'1'}});
 if(!r.ok)return null;const b=await r.blob();return /^image\//.test(b.type)||b.size>2000?b:null}
const cdbSrcName=(s,x)=>s==='cv'?'Comic Vine':s==='manga'?(x&&x.srcName||'AniList'):'Metron';
// what the form gets from a match
function cdbFields(d){
 return {title:comicTitle({series:d.series,number:d.number,title:d.title}),series:d.series,seriesN:d.number!=null&&/^\d+(\.\d+)?$/.test(d.number)?+d.number:null,
  author:d.writers.join(', '),publisher:d.publisher,year:d.year,pages:d.pages||null,desc:d.summary,genre:d.genre||''}}

/* ---- new comics: filled in on their own when the match is clear ---- */
const cdbQueue=[];let cdbRunning=false,cdbPause=0,cdbTimer=0;
// a big folder of comics is looked up one at a time at the pace the sites ask for; told to slow down,
// it waits a quarter of an hour and carries on where it stopped
function cdbAuto(id){if(!cdbOK()&&!isManga(books.get(id)))return;if(!cdbQueue.includes(id))cdbQueue.push(id);cdbLater(1500)}
function cdbLater(ms){clearTimeout(cdbTimer);cdbTimer=setTimeout(()=>{if(!cdbRunning)cdbRun()},Math.max(ms,cdbPause-Date.now()))}
async function cdbRun(){
 if(cdbRunning||!cdbQueue.length)return;if(Date.now()<cdbPause){cdbLater(0);return}
 cdbRunning=true;let n=0,t='';
 const wait=src=>new Promise(r=>setTimeout(r,src==='metron'?3200:1500)); // both sites ask for an unhurried pace
 const stop=(id,e)=>{if(e.code==='rate'){cdbQueue.unshift(id);cdbPause=Date.now()+15*60000;cdbLater(0)}else cdbQueue.length=0}; // a wrong key: nothing more to try
 try{while(cdbQueue.length){
  await notWhileReading();
  const id=cdbQueue.shift(),b=books.get(id);if(!b||!b.series)continue;
  let list;try{list=await cdbSearch({series:b.series,number:b.seriesN!=null?String(b.seriesN):null,year:b.year,manga:isManga(b)})}catch(e){if(e&&e.code){stop(id,e);break}await wait();continue}
  const top=list[0],next=list[1];
  // only a clear match: the same series and issue, and no second one just as likely
  if(!top||top.score<8||(next&&next.score>=top.score&&(next.year!==top.year))){await wait(top&&top.src);continue}
  let d;try{d=await cdbDetails(top)}catch(e){if(e&&e.code){stop(id,e);break}await wait(top.src);continue}
  // the cover first: it can take a while, and the book may be changed meanwhile, so it's read again after it
  let cover='';{const b=books.get(id);if(b&&!b.cover&&assets&&d.image){try{const bl=await cdbImage(d.image);if(bl)cover=(await assets.upload(await toCoverBlob(bl),{type:'image/jpeg'})).id}catch(e){}}}
  const cur=books.get(id);if(!cur)continue;
  const f=cdbFields(d),nb={...cur};
  for(const k of ['author','publisher','year','pages','genre'])if(f[k]&&!nb[k])nb[k]=f[k];
  if(f.desc&&!nb.desc)nb.desc=f.desc;
  if(d.title&&normT(cur.title)===normT(comicTitle({series:cur.series,number:cur.seriesN!=null?String(cur.seriesN):null})))nb.title=f.title;
  if(cover&&!nb.cover)nb.cover=cover;
  try{await put(id,clean(nb));n++;t=nb.title}catch(e){break}
  formPickUp(id,nb);
  await wait(d.src);
 }}finally{cdbRunning=false}
 if(n)quietToast(n===1?`Filled in details for “${t}” from the comic database.`:`Filled in details for ${n} comics from the comic databases.`)}

/* ---- the book form: Look up comic details ---- */
let cdbPicks=[];
function cdbFormComic(){return {series:$('series').value.trim(),number:$('seriesN').value.trim()||null,year:+$('year').value||null,anyKind:true}}
async function cdbLookForm(){
 const c=cdbFormComic();
 if(!c.series){const p=parseComicName($('title').value);Object.assign(c,{series:p.series||'',number:c.number||p.number||null,year:c.year||p.year||null})}
 if(!c.series){$('cdbMsg').textContent='Fill in the series (and issue number) first.';$('series').focus();return}
 $('cdbMsg').textContent='Looking it up…';$('cdbList').innerHTML='';$('cdbBtn').disabled=true;const no=editNo;
 try{const got=(await cdbSearch(c)).slice(0,6);if(no!==editNo)return; // the form shows another book now
  cdbPicks=got;
  if(!cdbPicks.length){$('cdbMsg').textContent=c.number==null?'No match. Add the issue number and try again.':'No match in the comic databases. Check the series name and issue number.';return}
  $('cdbMsg').textContent=cdbPicks.length===1?'Is this the one?':'Which one is it?';
  $('cdbList').innerHTML=cdbPicks.map((x,i)=>`<button type="button" class="cdbpick" data-i="${i}"><span class="cdbthumb" data-src="${esc(x.thumb||'')}"></span><span><b>${esc(x.label||comicTitle({series:x.series,number:x.number,title:x.title}))}</b><small>${[x.year,x.publisher,cdbSrcName(x.src)].filter(Boolean).map(esc).join(' · ')}</small></span></button>`).join('');
  for(const el of $('cdbList').querySelectorAll('.cdbthumb')){const u=el.dataset.src;if(u)cdbImage(u).then(b=>{if(b){const im=new Image();im.alt='';im.src=URL.createObjectURL(b);el.appendChild(im)}}).catch(()=>{})}
 }catch(e){if(no===editNo)$('cdbMsg').textContent=e&&e.message||'The comic database didn’t answer.'}
 finally{$('cdbBtn').disabled=false}}
async function cdbUse(i){
 const x=cdbPicks[i];if(!x)return;
 $('cdbMsg').textContent='Getting the details…';const no=editNo;
 try{const d=await cdbDetails(x),f=cdbFields(d);let n=0;if(no!==editNo)return;
  for(const k of ['title','series','seriesN','author','publisher','year','pages','genre']){const v=f[k];if(v==null||v==='')continue;$(k).value=String(v);n++}
  if(f.desc&&!$('desc').value.trim()){$('desc').value=f.desc;n++}
  if(!$('format').value||$('format').value==='E-book')$('format').value='Comic';
  syncProg();
  if(d.image){const b=await cdbImage(d.image).catch(()=>null);if(b&&no===editNo&&await uploadCover(b,$('cvMsg')))n++}
  if(no!==editNo)return;
  $('cdbList').innerHTML='';
  $('cdbMsg').innerHTML=`Filled in ${n} detail${n===1?'':'s'}. Check them, then save. <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Details from ${cdbSrcName(x.src,x)}</a>`;
 }catch(e){if(no===editNo)$('cdbMsg').textContent=e&&e.message||'The comic database didn’t answer.'}}
$('cdbBtn').onclick=cdbLookForm;
$('cdbList').addEventListener('click',e=>{const b=e.target.closest('[data-i]');if(b)cdbUse(+b.dataset.i)});
function cdbFormShow(b){
 const comic=$('format').value==='Comic'||(b&&(bookKind(b)==='comic'));
 $('cdbRow').hidden=!(window.__STORYTIME_STANDALONE&&comic&&canEdit&&!whoKid());$('cdbMsg').textContent='';$('cdbList').innerHTML='';
 $('cdbSetup').hidden=cdbOK()}  // manga look-ups work without an account, so the button is always there
$('format').addEventListener('change',()=>cdbFormShow(editing&&books.get(editing)));
$('cdbSetup').onclick=()=>openCdb();

/* ---- More → Comic databases: your Comic Vine key, your Metron account ---- */
async function openCdb(){$('moreMenu').open=false;await cdbInfo();drawCdb();$('cdbDlg').classList.add('on');setTimeout(()=>$('cdbCv').focus(),30)}
function drawCdb(){const c=CDB||{};$('cdbCv').value='';$('cdbCv').placeholder=c.cv?'Saved. Leave empty to keep it.':'';
 $('cdbMu').value=c.metronUser||'';$('cdbMp').value='';$('cdbMp').placeholder=c.metron?'Saved. Leave empty to keep it.':'';
 $('cdbState').textContent=c.cv&&c.metron?'Comic Vine and Metron are set up.':c.cv?'Comic Vine is set up.':c.metron?'Metron is set up.':'Neither is set up yet.';
 $('cdbClearCv').hidden=!c.cv;$('cdbClearM').hidden=!c.metron;$('cdbDlgMsg').textContent='';drawHc()}
async function cdbSave(body,msg){$('cdbDlgMsg').textContent='Saving…';
 try{const r=await fetch('/api/comicdb',{method:'POST',headers:{'X-Storytime':'1','Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));
  if(!r.ok){$('cdbDlgMsg').textContent=j.error||'That didn’t work.';return false}
  CDB=j;drawCdb();$('cdbDlgMsg').textContent=msg;cdbFormShow(editing&&books.get(editing));return true}
 catch(e){$('cdbDlgMsg').textContent='Couldn’t reach the Storytime app.';return false}}
$('cdbForm').addEventListener('submit',async e=>{e.preventDefault();const b={};
 if($('cdbCv').value.trim())b.cv=$('cdbCv').value.trim();
 if($('cdbMu').value.trim()!==(CDB&&CDB.metronUser||'')||$('cdbMp').value)b.metronUser=$('cdbMu').value.trim();
 if($('cdbMp').value)b.metronPass=$('cdbMp').value;
 if($('hcKey').value.trim())b.hardcover=$('hcKey').value.trim();
 if(b.metronUser&&!b.metronPass&&!(CDB&&CDB.metron)){$('cdbDlgMsg').textContent='Add your Metron password too.';$('cdbMp').focus();return}
 if(!Object.keys(b).length){$('cdbDlgMsg').textContent='Nothing to save.';return}
 if(await cdbSave(b,'Saved.'))cdbTest()});
async function cdbTest(){
 const c=CDB||{},res=[];
 if(c.cv){try{await cdbGet('cv','search/',{query:'Saga',resources:'volume',limit:'1',field_list:'id'});res.push('Comic Vine works.')}catch(e){res.push(e.message)}}
 if(c.metron){try{await cdbGet('metron','series/',{name:'Saga'});res.push('Metron works.')}catch(e){res.push(e.message)}}
 if(c.hardcover){try{await bookSourceGet('hardcover','Dune');res.push('Hardcover works.')}catch(e){res.push(e.message)}}
 if(res.length)$('cdbDlgMsg').innerHTML=res.map(r=>`<span>${esc(r)}</span>`).join(' ')}
$('cdbClearCv').onclick=()=>cdbSave({cv:''},'Removed the Comic Vine key.');
$('cdbClearM').onclick=()=>cdbSave({metronUser:''},'Removed the Metron account.');
$('cdbClose').onclick=()=>$('cdbDlg').classList.remove('on');
$('cdbDlg').addEventListener('click',e=>{if(e.target===$('cdbDlg'))$('cdbDlg').classList.remove('on')});
$('cdbMenu').onclick=openCdb;
if(window.__STORYTIME_STANDALONE&&!REMOTE)$('cdbMenu').hidden=false;
if(window.__STORYTIME_STANDALONE)cdbInfo();
