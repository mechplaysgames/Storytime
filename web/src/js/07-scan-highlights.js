/* ---------- barcode scanning: the camera reads the ISBN (EAN-13) on the back of a book ---------- */
// widths of the four bars/spaces of each digit, in modules; G codes are L codes reversed
const EAN_L=['3211','2221','2122','1411','1132','1231','1114','1312','1213','3112'].map(x=>[...x].map(Number));
const EAN_G=EAN_L.map(w=>[...w].reverse());
const EAN_FIRST=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
// one row of brightness values → a valid EAN-13 string, or '' (the barcode may be upside down)
function decodeEAN(row){return decodeEAN1(row)||decodeEAN1(Uint8Array.from(row).reverse())}
function decodeEAN1(row){
 const n=row.length;if(n<95)return '';
 // threshold between the darkest and lightest parts of the row, smoothed a little
 const sm=new Float32Array(n);for(let i=0;i<n;i++)sm[i]=(row[Math.max(0,i-1)]+2*row[i]+row[Math.min(n-1,i+1)])/4;
 let lo=255,hi=0;for(const v of sm){if(v<lo)lo=v;if(v>hi)hi=v}if(hi-lo<40)return '';
 const th=(lo+hi)/2,runs=[];let cur=sm[0]<th,w=0;
 for(let i=0;i<n;i++){const d=sm[i]<th;if(d===cur)w++;else{runs.push([cur,w]);cur=d;w=1}}runs.push([cur,w]);
 const near=(v,m,t)=>Math.abs(v-m)<=t;
 for(let i=1;i+59<=runs.length;i++){
  if(!runs[i][0])continue; // start on a bar
  const r=runs.slice(i,i+59).map(x=>x[1]),total=r.reduce((a,b)=>a+b,0),mod=total/95;
  if(mod<1)continue;
  // quiet zone before, and the 1-1-1 guards at both ends and the 1-1-1-1-1 middle
  if(runs[i-1][1]<mod*4)continue;
  if(![0,1,2,27,28,29,30,31,56,57,58].every(k=>near(r[k],mod,mod*.75)))continue;
  const digit=(ws,tbls)=>{const s=ws.reduce((a,b)=>a+b,0),nw=ws.map(x=>x*7/s);let best=null,bd=9;
   for(const [tag,tbl] of tbls)tbl.forEach((p,d)=>{const e=p.reduce((a,v,j)=>a+Math.abs(v-nw[j]),0);if(e<bd){bd=e;best=[d,tag]}});return bd<1.6?best:null};
  let par='',ds=[],ok=true;
  for(let k=0;k<6&&ok;k++){const x=digit(r.slice(3+k*4,7+k*4),[['L',EAN_L],['G',EAN_G]]);if(!x)ok=false;else{ds.push(x[0]);par+=x[1]}}
  for(let k=0;k<6&&ok;k++){const x=digit(r.slice(32+k*4,36+k*4),[['R',EAN_L]]);if(!x)ok=false;else ds.push(x[0])}
  if(!ok)continue;
  const first=EAN_FIRST.indexOf(par);if(first<0)continue;
  const code=[first,...ds];const sum=code.slice(0,12).reduce((a,v,j)=>a+v*(j%2?3:1),0);
  if((10-sum%10)%10!==code[12])continue;
  return code.join('');
 }
 return '';
}
// many rows across the middle of the frame, both ways round
function scanFrame(img,w,h){
 const rows=[];for(let k=0;k<17;k++)rows.push(Math.round(h*(.3+.4*k/16)));
 for(const y of rows){const row=new Uint8Array(w);for(let x=0;x<w;x++){const o=(y*w+x)*4;row[x]=(img[o]*299+img[o+1]*587+img[o+2]*114)/1000}
  const a=decodeEAN(row);if(a)return a}
 return '';
}
let scanState=null;
async function scanStart(single){
 scanState={single,stream:null,timer:0,last:'',hits:0,found:[]};
 $('scanList').innerHTML='';$('scanMsg').textContent='';$('scanAdd').disabled=true;
 $('scanSt').innerHTML=['unread','tbr','read','wishlist','interested'].map(k=>`<option value="${k}">Add as: ${esc(STATUS[k])}</option>`).join('');
 $('scanH').textContent=single?'Scan the barcode':'Scan barcodes';$('scanAdd').hidden=$('scanSt').hidden=!!single||!canEdit;
 $('scanHint').textContent=single?'Hold the barcode on the back of the book up to your camera, inside the frame.':'Hold each book’s barcode up to your camera, inside the frame. Every book you scan is listed below; add them all at once when you’re done.';
 $('scan').classList.add('on');
 $('scanPhotoL').hidden=true;$('scanVid').parentElement.hidden=false;
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
  // phones reach Storytime over plain http, where live camera isn't allowed: a photo works instead
  $('scanVid').parentElement.hidden=true;$('scanPhotoL').hidden=false;
  $('scanHint').textContent=single?'Take a photo of the barcode on the back of the book, close up and in focus.':'Take a photo of each book’s barcode, close up and in focus. Every book is listed below; add them all at once when you’re done.';return}
 try{scanState.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:1280},height:{ideal:720}},audio:false})}
 catch(e){$('scanMsg').textContent=e&&e.name==='NotAllowedError'?'Storytime wasn’t allowed to use the camera. Allow it in your browser’s site settings, then try again.':e&&e.name==='NotFoundError'?'No camera found. Plug one in, or type the ISBN instead.':'The camera couldn’t be started.';return}
 const v=$('scanVid');v.srcObject=scanState.stream;try{await v.play()}catch(e){}
 const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
 const tick=()=>{if(!scanState||!scanState.stream)return;
  if(v.videoWidth){const W=Math.min(960,v.videoWidth),H=Math.round(v.videoHeight*W/v.videoWidth);cv.width=W;cv.height=H;cx.drawImage(v,0,0,W,H);
   const code=scanFrame(cx.getImageData(0,0,W,H).data,W,H);
   // the same number twice in a row before trusting it
   if(code){if(code===scanState.last)scanState.hits++;else{scanState.last=code;scanState.hits=1}if(scanState.hits===2)scanHit(code)}}
  scanState.timer=setTimeout(tick,110)};
 tick();
}
// a still photo: rows across the whole picture, and turned on its side in case the barcode was upright
async function scanImage(file){
 const bm=await createImageBitmap(file),cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
 for(const rot of [0,90]){const W0=rot?bm.height:bm.width,H0=rot?bm.width:bm.height,k=Math.min(1,1600/W0),W=Math.round(W0*k),H=Math.round(H0*k);
  cv.width=W;cv.height=H;cx.save();if(rot){cx.translate(W,0);cx.rotate(Math.PI/2)}cx.drawImage(bm,0,0,rot?H:W,rot?W:H);cx.restore();
  const img=cx.getImageData(0,0,W,H).data;
  for(let k2=0;k2<60;k2++){const y=Math.round(H*(.05+.9*k2/59)),row=new Uint8Array(W);for(let x=0;x<W;x++){const o=(y*W+x)*4;row[x]=(img[o]*299+img[o+1]*587+img[o+2]*114)/1000}
   const c=decodeEAN(row);if(c)return c}}
 return '';
}
$('scanPhoto').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f||!scanState)return;$('scanMsg').textContent='Reading the barcode…';
 try{const code=await scanImage(f);if(code)scanHit(code);else $('scanMsg').textContent='Couldn’t read a barcode in that photo. Try again closer, with the barcode filling most of the picture.'}catch(err){$('scanMsg').textContent='Couldn’t open that photo.'}});
function scanStop(){if(scanState){clearTimeout(scanState.timer);if(scanState.stream)scanState.stream.getTracks().forEach(t=>t.stop());scanState.stream=null}$('scanVid').srcObject=null;$('scan').classList.remove('on')}
async function scanHit(code){
 const st=scanState;if(!st)return;
 $('scanFlash').classList.add('on');setTimeout(()=>$('scanFlash').classList.remove('on'),60);
 if(!/^97[89]/.test(code)){$('scanMsg').textContent=`That’s barcode ${code}, which isn’t a book’s ISBN. Look for the one starting 978 or 979.`;return}
 if(st.single){$('scanMsg').textContent=`Got it: ISBN ${code}`;scanStop();$('isbn').value=code;$('isbn').dispatchEvent(new Event('input'));
  if(!$('netFill').hidden&&!$('title').value.trim())$('netFill').click();else $('webMsg').textContent=`ISBN ${code} scanned.`;return}
 if(st.found.some(f=>f.isbn===code)){$('scanMsg').textContent=`Already scanned ISBN ${code}.`;return}
 const have=[...books.entries()].find(([,b])=>isbnOK(b.isbn||'')===code);
 const it={isbn:code,title:'',author:'',have:have&&have[0],f:null,busy:!have&&(desk||mcpNS)};st.found.push(it);
 $('scanMsg').textContent=have?`“${have[1].title}” is already in your library.`:`Scanned ISBN ${code}.`;drawScanList();
 if(it.busy){try{const list=await netFind('isbn:'+code,'',NET_GRACE);it.f=list.find(x=>isbnOK(x.isbn||'')===code)||list[0]||null}catch(e){}it.busy=false;drawScanList()}
}
function drawScanList(){
 const st=scanState;if(!st)return;
 $('scanList').innerHTML=st.found.slice().reverse().map(it=>{const f=it.f,t=it.have?books.get(it.have).title:f?f.title:'',a=it.have?books.get(it.have).author:f?f.author:'';
  return `<li>${coverHTML({title:t||'ISBN '+it.isbn,author:a})}<div><div class="t">${esc(t||(it.busy?'Looking it up…':'ISBN '+it.isbn))}</div><div class="a">${esc([a,'ISBN '+it.isbn].filter(Boolean).join(' · '))}</div></div><span class="hint" style="margin:0">${it.have?'In your library':''}</span></li>`}).join('');
 $('scanAdd').disabled=!st.found.some(it=>!it.have);$('scanAdd').textContent=`Add ${st.found.filter(it=>!it.have).length||''} to library`.replace('  ',' ');
}
$('scanBtn').onclick=()=>{$('moreMenu').open=false;scanStart(false)};
$('isbnScan').onclick=()=>scanStart(true);
$('scanClose').onclick=scanStop;
$('scan').addEventListener('click',e=>{if(e.target===$('scan'))scanStop()});
$('scanAdd').onclick=async()=>{const st=scanState;if(!st||!canEdit)return;const status=$('scanSt').value;$('scanAdd').disabled=true;let n=0;
 for(const it of st.found.filter(x=>!x.have)){const f=it.f||{};
  const b=clean({title:f.title||('ISBN '+it.isbn),author:f.author||'',isbn:it.isbn,year:f.year,pages:f.pages,publisher:f.publisher,genre:f.genre,series:f.series,seriesN:f.seriesNumber,desc:f.description||'',status});
  if(status==='tbr')b.queue=endOfQueue();
  try{const id=newId();await put(id,b);it.have=id;n++}catch(e){}}
 drawScanList();toast(`Added ${n} book${n===1?'':'s'} from the barcodes you scanned.`);
 // books found by ISBN alone get their details filled in automatically
 autoMeta()};

/* ---------- a small SQLite file reader (enough to read a Kobo's KoboReader.sqlite) ---------- */
function sqliteTables(buf){
 const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
 if(String.fromCharCode(...buf.slice(0,15))!=='SQLite format 3')throw new Error('not sqlite');
 let ps=dv.getUint16(16);if(ps===1)ps=65536;const U=ps-buf[20],td=new TextDecoder();
 const pageOff=n=>(n-1)*ps;
 const varint=(o)=>{let v=0;for(let i=0;i<8;i++){const b=buf[o+i];v=v*128+(b&127);if(!(b&128))return [v,o+i+1]}return [v*256+buf[o+8],o+9]};
 // all the rows of a table b-tree: [rowid, payload bytes]
 function rows(root,out=[]){
  const stack=[root];
  while(stack.length){const pg=stack.pop(),base=pageOff(pg),h=base+(pg===1?100:0),type=buf[h],n=dv.getUint16(h+3),hdr=type===5||type===2?12:8;
   if(type===5){for(let i=0;i<n;i++)stack.push(dv.getUint32(base+dv.getUint16(h+hdr+i*2)));stack.push(dv.getUint32(h+8));continue}
   if(type!==13)continue;
   for(let i=0;i<n;i++){let o=base+dv.getUint16(h+hdr+i*2);let P,rowid;[P,o]=varint(o);[rowid,o]=varint(o);
    const X=U-35,M=Math.floor((U-12)*32/255)-23,K=M+(P-M)%(U-4),local=P<=X?P:(K<=X?K:M);
    const pay=new Uint8Array(P);pay.set(buf.subarray(o,o+local));
    if(P>local){let got=local,ov=dv.getUint32(o+local);while(ov&&got<P){const ob=pageOff(ov),take=Math.min(U-4,P-got);pay.set(buf.subarray(ob+4,ob+4+take),got);got+=take;ov=dv.getUint32(ob)}}
    out.push([rowid,pay])}}
  return out;
 }
 const record=pay=>{let hs;const v=[];const dvp=new DataView(pay.buffer,pay.byteOffset,pay.byteLength);
  let p=0;[hs,p]=(()=>{let x=0,i=0;for(;i<9;i++){const b=pay[i];x=x*128+(b&127);if(!(b&128))break}return [x,i+1]})();
  const types=[];while(p<hs){let x=0,i=0;for(;i<9;i++){const b=pay[p+i];x=x*128+(b&127);if(!(b&128))break}types.push(x);p+=i+1}
  let d=hs;for(const t of types){
   if(t===0){v.push(null)}else if(t>=1&&t<=6){const len=[0,1,2,3,4,6,8][t];let x=0;for(let i=0;i<len;i++)x=x*256+pay[d+i];if(pay[d]&128)x-=Math.pow(2,8*len);v.push(x);d+=len}
   else if(t===7){v.push(dvp.getFloat64(d));d+=8}else if(t===8||t===9){v.push(t-8)}
   else if(t>=12&&t%2===0){const len=(t-12)/2;v.push(pay.slice(d,d+len));d+=len}
   else if(t>=13){const len=(t-13)/2;v.push(td.decode(pay.subarray(d,d+len)));d+=len}}
  return v};
 // the schema: name → {root, columns}
 const tables={};
 for(const [,pay] of rows(1)){const [type,name,,root,sql]=record(pay);if(type!=='table'||!sql)continue;
  const body=sql.slice(sql.indexOf('(')+1,sql.lastIndexOf(')')),cols=[];let depth=0,cur='';
  for(const ch of body){if(ch==='('||ch==='[')depth++;if(ch===')'||ch===']')depth--;if(ch===','&&depth===0){cols.push(cur);cur=''}else cur+=ch}cols.push(cur);
  const names=cols.map(c=>c.trim()).filter(c=>c&&!/^(primary|unique|check|foreign|constraint)\b/i.test(c)).map(c=>{const m=c.match(/^("([^"]+)"|`([^`]+)`|\[([^\]]+)\]|(\S+))\s*(.*)$/);return {name:m[2]||m[3]||m[4]||m[5],ipk:/^integer\s+primary\s+key/i.test(m[6]||'')}});
  tables[name]={root,cols:names}}
 return {names:Object.keys(tables),read:name=>{const t=tables[name];if(!t)return [];return rows(t.root).map(([rowid,pay])=>{const v=record(pay),o={};t.cols.forEach((c,i)=>o[c.name]=c.ipk&&v[i]==null?rowid:v[i]??null);return o})}};
}
// Kobo: Bookmark rows (Text = highlight, Annotation = your note) joined to the book's title and author
function readKobo(buf){
 const db=sqliteTables(buf);if(!db.names.includes('Bookmark')||!db.names.includes('content'))throw new Error('not a Kobo database');
 const vols=new Map();for(const c of db.read('content'))if(String(c.ContentType)==='6')vols.set(c.ContentID,{title:c.Title||c.BookTitle||'',author:c.Attribution||''});
 const out=[];
 for(const b of db.read('Bookmark')){const text=String(b.Text||'').trim(),note=String(b.Annotation||'').trim();if(!text&&!note)continue;if(b.Hidden==='true'||b.Hidden===1)continue;
  const v=vols.get(b.VolumeID);if(!v||!v.title)continue;
  const d=new Date(b.DateCreated||'');
  out.push({title:v.title,author:tidyAuthors(String(v.author).replace(/\s*;\s*/g,', ')),kind:text?'highlight':'note',text,note,page:null,loc:null,at:isNaN(d)?new Date().toISOString():d.toISOString(),_sort:String(b.DateCreated||'')})}
 return out.sort((a,b)=>a.title.localeCompare(b.title)||a._sort.localeCompare(b._sort)).map(({_sort,...x})=>x);
}

/* ---------- Kindle highlights: My Clippings.txt → thoughts on the matching books ---------- */
function parseClippings(text){
 const out=[];
 for(const block of String(text).replace(/\uFEFF/g,'').split(/\r?\n?==========\r?\n?/)){
  const lines=block.split(/\r?\n/).map(l=>l.trim());while(lines.length&&!lines[0])lines.shift();
  if(lines.length<2)continue;
  const head=lines[0],meta=lines[1],body=lines.slice(2).join('\n').trim();
  const kind=/your\s+note|\bnote\b/i.test(meta)?'note':/highlight/i.test(meta)?'highlight':'';
  if(!kind||!body)continue; // bookmarks have no text
  // "Title (Last, First)" — the author is in the last brackets
  const m=head.match(/^(.*)\(([^()]*)\)\s*$/);let title=(m?m[1]:head).trim(),author=m?m[2].trim():'';
  if(/;/.test(author))author=author.split(';').map(a=>tidyAuthors(a)).join(', ');else author=tidyAuthors(author);
  const page=+(meta.match(/page\s+(\d+)/i)||[])[1]||null,loc=+(meta.match(/location\s+(\d+)/i)||[])[1]||null;
  const d=new Date((meta.match(/added on\s+(?:\w+,\s*)?(.+)$/i)||[])[1]||'');
  out.push({title,author,kind,page,loc,at:isNaN(d)?new Date().toISOString():d.toISOString(),text:body});
 }
 return out;
}
// one thought per highlight; a note right after a highlight at the same place joins it
function clippingThoughts(list,b){
 const th=[];
 for(const c of list){
  if(c.note!==undefined){const p=c.p!=null?clampP(c.p):c.page&&b.pages?clampP(c.page/b.pages*100):null;th.push({id:newId(),text:(c.text?`“${c.text}”`:'')+(c.text&&c.note?`\n\nMy note: ${c.note}`:c.note||''),at:c.at,p,page:c.page||null});continue}
  const last=th[th.length-1];
  if(c.kind==='note'&&last&&last._loc&&c.loc&&Math.abs(c.loc-last._loc)<=3&&!last._note){last.text+=`\n\nMy note: ${c.text}`;last._note=1;continue}
  const p=c.page&&b.pages?clampP(c.page/b.pages*100):null;
  th.push({id:newId(),text:c.kind==='note'?c.text:`“${c.text}”`,at:c.at,p,page:c.page||null,_loc:c.loc});
 }
 return th.map(({_loc,_note,...t})=>t);
}
let kinData=null;
function kinGroups(list){
 const g=new Map();
 for(const c of list){const k=normT(c.title)+'|'+entKey(splitAuthors(c.author)[0]||'');const e=g.get(k)||{title:c.title.replace(/\s*\((?:[^()]*(?:book|#|series|vol)[^()]*)\)\s*$/i,'').trim(),author:c.author,items:[]};e.items.push(c);g.set(k,e)}
 for(const e of g.values())e.id=matchBook({title:e.title,author:e.author})?.id||null;
 return [...g.values()];
}
$('kinBtn').onclick=()=>{$('moreMenu').open=false;kinData=null;$('kinFile').value='';$('kinSum').innerHTML='';$('kinMsg').textContent='';$('kinGo').disabled=true;$('kinAddL').hidden=true;$('kinAddL').style.display='none';$('kin').classList.add('on')};
$('kinClose').onclick=()=>$('kin').classList.remove('on');
$('kin').addEventListener('click',e=>{if(e.target===$('kin'))$('kin').classList.remove('on')});
$('kinFile').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;
 const buf=new Uint8Array(await f.arrayBuffer()),isDb=String.fromCharCode(...buf.slice(0,15))==='SQLite format 3';
 let list=[];
 if(isDb){try{list=readKobo(buf)}catch(err){$('kinSum').textContent='Couldn’t read that Kobo file. Eject the Kobo safely from your computer first (so it finishes saving), then try again.';$('kinGo').disabled=true;return}}
 else list=parseClippings(new TextDecoder().decode(buf));
 if(!list.length){$('kinSum').textContent=isDb?'No highlights or notes found on this Kobo.':'No highlights or notes found in that file. Choose My Clippings.txt from your Kindle’s documents folder.';$('kinGo').disabled=true;return}
 kinData=kinGroups(list);const have=kinData.filter(g=>g.id),miss=kinData.filter(g=>!g.id);
 const hs=list.filter(c=>c.kind==='highlight'||c.text).length,ns=list.filter(c=>c.kind==='note'||c.note).length;
 $('kinSum').innerHTML=`<b>${hs} highlight${hs===1?'':'s'}${ns?` and ${ns} note${ns===1?'':'s'}`:''} from ${kinData.length} book${kinData.length===1?'':'s'}.</b><ul>${kinData.sort((a,b)=>(!a.id)-(!b.id)||b.items.length-a.items.length).map(g=>`<li class="${g.id?'':'miss'}">${esc(g.title)}${g.author?' · '+esc(g.author):''} — ${g.items.length}${g.id?'':' · not in your library'}</li>`).join('')}</ul>`;
 $('kinAddL').hidden=!miss.length;$('kinAddL').style.display=miss.length?'':'none';$('kinAddT').textContent=`Also add the ${miss.length} book${miss.length===1?'':'s'} that ${miss.length===1?'isn’t':'aren’t'} in your library yet`;
 $('kinGo').disabled=!canEdit;$('kinMsg').textContent=have.length?'':'None of these books are in your library yet.'});
$('kinGo').onclick=async()=>{if(!kinData||!canEdit)return;$('kinGo').disabled=true;
 let books_=0,added=0,newB=0;const addMiss=$('kinAdd').checked;
 try{for(const g of kinData){
   let id=g.id,b=id&&books.get(id);
   if(!b){if(!addMiss)continue;id=newId();b=clean({title:g.title,author:g.author,status:'unread',format:'E-book'});newB++}
   // skip highlights already on the book (importing the same file twice adds nothing)
   const hk=t=>t.text.slice(0,3900).replace(/\n\nMy note:[\s\S]*$/,''); // thoughts are kept to 4,000 characters
   const seen=new Set((b.thoughts||[]).map(hk));
   const fresh=clippingThoughts(g.items,b).filter(t=>!seen.has(hk(t)));
   if(!fresh.length&&b===books.get(id))continue;
   await put(id,clean({...b,thoughts:[...(b.thoughts||[]),...fresh]}));books_++;added+=fresh.length;
   $('kinMsg').textContent=`Importing… ${books_} book${books_===1?'':'s'}`;if(col)await new Promise(r=>setTimeout(r,120))}
  $('kin').classList.remove('on');
  toast(added?`Added ${added} highlight${added===1?'':'s'} and notes to ${books_} book${books_===1?'':'s'}${newB?` (${newB} new to your library)`:''}. Open a book to see them under Thoughts.`:'Those highlights are already in your library.')}
 catch(err){$('kinMsg').textContent='Stopped: '+(err&&err.code==='quota_exceeded'?'the library is full.':'please try again.')}
 finally{$('kinGo').disabled=false}};

$('exportBtn').onclick=async()=>{ioReset();
 const cols=['title','author','series','seriesN','isbn','genre','tags','status','mode','progress','started','finished','rating','year','pages','publisher','format','location','lentTo','lentDue','narrator','mins','moods','pace','notes','description','added'];
 const q=v=>{const s=String(v??'');return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
 const csv=[cols.join(','),...view().map(b=>cols.map(c=>q(c==='tags'||c==='moods'?(b[c]||[]).join('; '):c==='description'?b.desc:b[c])).join(','))].join('\n');
 $('ioTitle').textContent='Export';$('ioGo').hidden=true;$('ioFile').hidden=true;$('ioCalRow').hidden=true;$('ioText').value=csv;$('ioText').readOnly=true;
 $('ioHint').textContent='Your catalog as CSV (the books currently shown). It is being copied to your clipboard; you can also select the text below.';
 $('io').classList.add('on');
 try{await navigator.clipboard.writeText(csv);$('ioMsg').textContent='Copied to clipboard.'}catch(e){$('ioText').select();$('ioMsg').textContent='Select all and copy.'}
};

