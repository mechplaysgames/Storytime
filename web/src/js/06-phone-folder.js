/* ---------- QR codes (byte mode, error correction M, versions 1–10) ---------- */
function qrMatrix(text){
 const data=[...new TextEncoder().encode(text)];
 const ECC=[0,10,16,26,18,24,16,18,22,22,26],BLK=[0,1,1,1,2,2,4,4,4,5,5];
 const raw=v=>{let r=(16*v+128)*v+64;if(v>=2){const n=Math.floor(v/7)+2;r-=(25*n-10)*n-55;if(v>=7)r-=36}return r};
 const cap=v=>Math.floor(raw(v)/8)-ECC[v]*BLK[v];
 let ver=1;for(;ver<=10;ver++)if(4+(ver<10?8:16)+data.length*8<=cap(ver)*8)break;if(ver>10)throw new Error('too long');
 // the bit stream: mode, length, bytes, terminator, padding
 const bits=[],put=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push(v>>>i&1)};
 put(4,4);put(data.length,ver<10?8:16);data.forEach(b=>put(b,8));
 const dc=cap(ver);put(0,Math.min(4,dc*8-bits.length));while(bits.length%8)bits.push(0);
 const cw=[];for(let i=0;i<bits.length;i+=8)cw.push(parseInt(bits.slice(i,i+8).join(''),2));for(let p=0xEC;cw.length<dc;p^=0xEC^0x11)cw.push(p);
 // Reed–Solomon error correction over GF(256)
 const mul=(x,y)=>{let z=0;for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11D);z^=((y>>>i)&1)*x}return z&255};
 const ecLen=ECC[ver],div=new Array(ecLen).fill(0);div[ecLen-1]=1;let root=1;
 for(let i=0;i<ecLen;i++){for(let j=0;j<ecLen;j++){div[j]=mul(div[j],root);if(j+1<ecLen)div[j]^=div[j+1]}root=mul(root,2)}
 const rem=d=>{const r=new Array(ecLen).fill(0);for(const b of d){const f=b^r.shift();r.push(0);div.forEach((c,i)=>r[i]^=mul(c,f))}return r};
 const nb=BLK[ver],rawCw=Math.floor(raw(ver)/8),nShort=nb-rawCw%nb,shortLen=Math.floor(rawCw/nb),blocks=[];
 for(let i=0,k=0;i<nb;i++){const d=cw.slice(k,k+shortLen-ecLen+(i<nShort?0:1));k+=d.length;const e=rem(d);if(i<nShort)d.push(0);blocks.push(d.concat(e))}
 const all=[];for(let i=0;i<blocks[0].length;i++)blocks.forEach((b,j)=>{if(i!==shortLen-ecLen||j>=nShort)all.push(b[i])});
 // the grid: finders, timing, alignment, version, dark module
 const n=ver*4+17,m=[...Array(n)].map(()=>new Array(n).fill(false)),fn=[...Array(n)].map(()=>new Array(n).fill(false));
 const set=(x,y,d)=>{m[y][x]=d;fn[y][x]=true};
 for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
 const finder=(cx,cy)=>{for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const x=cx+dx,y=cy+dy,d=Math.max(Math.abs(dx),Math.abs(dy));if(x>=0&&x<n&&y>=0&&y<n)set(x,y,d!==2&&d!==4)}};
 finder(3,3);finder(n-4,3);finder(3,n-4);
 if(ver>1){const na=Math.floor(ver/7)+2,step=Math.ceil((ver*4+4)/(na*2-2))*2,pos=[6];for(let p=n-7;pos.length<na;p-=step)pos.splice(1,0,p);
  for(let i=0;i<na;i++)for(let j=0;j<na;j++){if((i===0&&j===0)||(i===0&&j===na-1)||(i===na-1&&j===0))continue;
   for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(pos[i]+dx,pos[j]+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1)}}
 const format=mask=>{let d=(0<<3)|mask,r=d;for(let i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537);const b=((d<<10)|r)^0x5412,bit=i=>(b>>>i&1)===1;
  for(let i=0;i<=5;i++)set(8,i,bit(i));set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));for(let i=9;i<15;i++)set(14-i,8,bit(i));
  for(let i=0;i<8;i++)set(n-1-i,8,bit(i));for(let i=8;i<15;i++)set(8,n-15+i,bit(i));set(8,n-8,true)};
 format(0);
 if(ver>=7){let r=ver;for(let i=0;i<12;i++)r=(r<<1)^((r>>>11)*0x1F25);const b=(ver<<12)|r;for(let i=0;i<18;i++){const d=(b>>>i&1)===1,a=n-11+i%3,c=Math.floor(i/3);set(a,c,d);set(c,a,d)}}
 // the data, in the zigzag
 let i=0;for(let right=n-1;right>=1;right-=2){if(right===6)right=5;for(let v=0;v<n;v++)for(let j=0;j<2;j++){const x=right-j,up=((right+1)&2)===0,y=up?n-1-v:v;
  if(!fn[y][x]&&i<all.length*8){m[y][x]=(all[i>>>3]>>>(7-(i&7))&1)===1;i++}}}
 // the mask that leaves the fewest confusing patterns
 const masks=[(x,y)=>(x+y)%2===0,(x,y)=>y%2===0,(x,y)=>x%3===0,(x,y)=>(x+y)%3===0,(x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,(x,y)=>x*y%2+x*y%3===0,(x,y)=>(x*y%2+x*y%3)%2===0,(x,y)=>((x+y)%2+x*y%3)%2===0];
 const apply=k=>{for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(!fn[y][x]&&masks[k](x,y))m[y][x]=!m[y][x]};
 // the standard penalty: long runs, 2×2 blocks, finder-like patterns (the edge counts as light) and dark/light balance
 const penalty=()=>{let p=0,dark=0;
  const addH=(len,h)=>{if(h[0]===0)len+=n;h.pop();h.unshift(len)};
  const count=h=>{const k=h[1],core=k>0&&h[2]===k&&h[3]===k*3&&h[4]===k&&h[5]===k;return (core&&h[0]>=k*4&&h[6]>=k?1:0)+(core&&h[6]>=k*4&&h[0]>=k?1:0)};
  for(let a=0;a<2;a++)for(let i=0;i<n;i++){let rc=false,rl=0;const h=[0,0,0,0,0,0,0];
   for(let j=0;j<n;j++){const c=a?m[j][i]:m[i][j];if(c===rc){rl++;if(rl===5)p+=3;else if(rl>5)p++}else{addH(rl,h);if(!rc)p+=count(h)*40;rc=c;rl=1}}
   if(rc){addH(rl,h);rl=0}rl+=n;addH(rl,h);p+=count(h)*40}
  for(let y=0;y<n-1;y++)for(let x=0;x<n-1;x++){const c=m[y][x];if(c===m[y][x+1]&&c===m[y+1][x]&&c===m[y+1][x+1])p+=3}
  for(const r of m)for(const c of r)if(c)dark++;p+=(Math.ceil(Math.abs(dark*20-n*n*10)/(n*n))-1)*10;return p};
 let best=0,bp=Infinity;for(let k=0;k<8;k++){apply(k);format(k);const p=penalty();if(p<bp){bp=p;best=k}apply(k)}
 apply(best);format(best);
 return m;
}
function qrSVG(text){const m=qrMatrix(text),n=m.length,q=4;let d='';
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(m[y][x])d+=`M${x+q},${y+q}h1v1h-1z`;
 return `<svg viewBox="0 0 ${n+2*q} ${n+2*q}" role="img" aria-label="QR code" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`}

/* ---------- use on your phone (desktop apps) ---------- */
const phoneApi=async(method,body)=>{const r=await fetch('/api/phone',{method,headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});let j={};try{j=await r.json()}catch(e){}return {ok:r.ok,j}};
function drawPhone(j){
 $('phoneOn').checked=!!j.on;$('phoneMsg').textContent='';
 if(!j.on){$('phoneBody').innerHTML='';return}
 if(!j.links||!j.links.length){$('phoneBody').innerHTML='<p class="libwarn">This computer doesn’t seem to be on a Wi-Fi or home network right now.</p>';return}
 const link=j.links[0];
 $('phoneBody').innerHTML=`<div class="phoneqr">${qrSVG(link)}<ol><li>Connect your phone to the same Wi-Fi as this computer.</li><li>Point your phone’s camera at the code and open the link.</li><li>Add it to your home screen for one-tap access (in the browser’s share menu).</li></ol></div>
  <p class="phonelink">Or type: ${esc(link)}</p>${j.links.length>1?`<p class="hint">If that doesn’t work, this computer has other addresses too: ${j.links.slice(1).map(esc).join(', ')}</p>`:''}
  <p class="hint">Keep Storytime open on this computer while you use it on your phone. If your phone can’t connect, your computer’s firewall may be blocking it: allow port ${j.port}.</p>`;
}
$('phoneBtn').onclick=async()=>{$('moreMenu').open=false;$('phone').classList.add('on');$('phoneBody').innerHTML='';try{drawPhone((await phoneApi('GET')).j)}catch(e){$('phoneMsg').textContent='Couldn’t reach the Storytime app.'}};
$('phoneOn').onchange=async()=>{const on=$('phoneOn').checked;$('phoneOn').disabled=true;
 try{const {ok,j}=await phoneApi('POST',{on});if(!ok){$('phoneMsg').textContent=j.error||'That didn’t work.';$('phoneOn').checked=false}else{drawPhone(j);if(!on)$('phoneMsg').textContent='Turned off. Phones are disconnected.'}}
 catch(e){$('phoneMsg').textContent='Couldn’t reach the Storytime app.'}finally{$('phoneOn').disabled=false}};
$('phoneClose').onclick=()=>$('phone').classList.remove('on');
$('phone').addEventListener('click',e=>{if(e.target===$('phone'))$('phone').classList.remove('on')});

/* ---------- library folder (desktop apps): keep the library in a synced folder ---------- */
const libApi=async(method,body)=>{const r=await fetch('/api/library',{method,headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 let j={};try{j=await r.json()}catch(e){}return {ok:r.ok,status:r.status,j}};
let libInfoNow=null;
async function libShow(){
 const {j}=await libApi('GET');libInfoNow=j;
 $('libCur').textContent=j.path||'';$('libKind').textContent=j.isDefault?'On this computer':'Shared folder';
 $('libWarn').hidden=!j.missing;$('libWarn').textContent=j.missing?`Your library folder (${j.missing}) isn’t available right now, so this is the library saved on this computer. Check that the drive or sync folder is there, then reopen Storytime.`:'';
 $('libDefault').hidden=!!j.isDefault;$('libRes').innerHTML='';
 if(!$('libPath').value)$('libPath').placeholder=/Windows/.test(navigator.userAgent)?'e.g. C:\\Users\\you\\Dropbox\\Storytime':/Macintosh/.test(navigator.userAgent)?'e.g. ~/Dropbox/Storytime':'e.g. ~/Sync/Storytime';
}
async function libDo(mode){
 const path=$('libPath').value.trim();$('libRes').textContent=mode==='check'?'Checking…':'Working…';
 const {ok,status,j}=await libApi('POST',{path,mode});
 if(!ok){$('libRes').textContent=status===409?'A library appeared in that folder. Check it again.':(j.error||'That didn’t work.');return}
 if(mode==='check'){
  if(j.same){$('libRes').textContent='That’s the folder you’re using now.';return}
  const n=libInfoNow?libInfoNow.books:0;
  $('libRes').innerHTML=j.existing
   ?`<b>There’s already a Storytime library here${j.books>=0?` with ${j.books} book${j.books===1?'':'s'}`:''}.</b> Use it to see the same library as your other computer. Your current library (${n} book${n===1?'':'s'}) stays where it is, untouched.<div class="acts"><button type="button" class="pri" data-libgo="use">Use the library that’s there</button></div>`
   :`<b>${esc(j.path)}</b> is ready. Your library (${n} book${n===1?'':'s'}, with its covers and ebooks) will be copied there and saved there from now on. The copy in the old folder stays as a backup until you delete it.<div class="acts"><button type="button" class="pri" data-libgo="move">Move my library here</button></div>`;
  return}
 $('libRes').textContent='Done. Reloading…';setTimeout(()=>location.reload(),400);
}
$('libBtn').onclick=()=>{$('moreMenu').open=false;$('libPath').value='';$('libFlat').hidden=!window.__STORYTIME_FLATPAK;$('libf').classList.add('on');$('bakRes').textContent='';$('inbRes').textContent='';bakApi('GET').then(({j})=>bakShow(j)).catch(()=>{});inbApi('GET').then(({j})=>inbShow(j)).catch(()=>{});libShow().catch(()=>{$('libRes').textContent='Couldn’t reach the Storytime app.'})};
$('libCheck').onclick=()=>libDo('check');
$('libPath').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();libDo('check')}});
$('libRes').addEventListener('click',e=>{const b=e.target.closest('[data-libgo]');if(b){b.disabled=true;libDo(b.dataset.libgo)}});
$('libDefault').onclick=async()=>{$('libRes').textContent='Working…';const {ok,j}=await libApi('POST',{mode:'default'});if(ok){$('libRes').textContent='Done. Reloading…';setTimeout(()=>location.reload(),400)}else $('libRes').textContent=j.error||'That didn’t work.'};
// daily backups: where they go
const bakApi=async(method,body)=>{const r=await fetch('/api/backups',{method,headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {ok:r.ok,j:await r.json().catch(()=>({}))}};
const bakShow=j=>{$('bakCur').textContent=j.path||'';$('bakDefault').hidden=!!j.isDefault;
 if(j.missing)$('bakRes').textContent=`The backup folder isn’t available right now (${j.missing}), so backups are going to the folder above.`};
async function bakSet(body){$('bakRes').textContent='Working…';try{const {ok,j}=await bakApi('POST',body);if(ok){bakShow(j);$('bakPath').value='';$('bakRes').textContent=body.mode==='default'?'Backups are kept on this computer again.':'Backups are now saved in that folder. Today’s copy is already there.'}else $('bakRes').textContent=j.error||'That didn’t work.'}catch(e){$('bakRes').textContent='Couldn’t reach the Storytime app.'}}
$('bakSet').onclick=()=>bakSet({path:$('bakPath').value});
$('bakPath').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();bakSet({path:$('bakPath').value})}});
$('bakDefault').onclick=()=>bakSet({mode:'default'});
// the inbox folder: books dropped into it (downloads, other apps, a sync app) are added on their own
const inbApi=async(method,path='',body)=>{const r=await fetch('/api/inbox'+path,{method,headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {ok:r.ok,j:await r.json().catch(()=>({}))}};
const inbShow=j=>{$('inbOn').checked=!!j.on;$('inbCur').textContent=j.on?j.path:j.default||'';$('inbMore').hidden=!j.on;$('inbDefault').hidden=!j.on||j.path===j.default;
 if(j.missing)$('inbRes').textContent=`The inbox folder isn’t available right now (${j.missing}).`};
async function inbSet(body){$('inbRes').textContent='Working…';try{const {ok,j}=await inbApi('POST','',body);if(ok){inbShow(j);$('inbPath').value='';
  $('inbRes').textContent=j.on?'Books you put in this folder are added to your library within a few seconds.':'The inbox folder is off.';if(j.on)setTimeout(inbCheck,500)}
  else{$('inbRes').textContent=j.error||'That didn’t work.';inbApi('GET').then(r=>inbShow(r.j)).catch(()=>{})}}catch(e){$('inbRes').textContent='Couldn’t reach the Storytime app.'}}
$('inbOn').onchange=()=>inbSet({mode:$('inbOn').checked?'on':'off'});
$('inbSet').onclick=()=>inbSet({path:$('inbPath').value});
$('inbPath').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();inbSet({path:$('inbPath').value})}});
$('inbDefault').onclick=()=>inbSet({mode:'on'});
// every few seconds while Storytime is open: add what's there, then move it into "Added to Storytime"
let inbBusy=false;const inbTries=new Map();
async function inbCheck(){if(inbBusy||!canEdit||!assets||document.hidden)return;inbBusy=true;
 try{const {ok,j}=await inbApi('GET');if(!ok||!j.on)return;
  // a file that couldn't be added twice stays in the folder (and in the list) until Storytime restarts
  const want=(j.files||[]).filter(f=>(inbTries.get(f.name)||0)<2&&fileKind({name:f.name,type:''})).slice(0,20);if(!want.length)return;
  const got=[];for(const f of want){try{const r=await fetch('/api/inbox/file?name='+encodeURIComponent(f.name),{headers:{'X-Storytime':'1'}});if(r.ok)got.push(new File([await r.blob()],f.name))}catch(e){}}
  if(!got.length)return;
  const res=await addReadable(got);
  for(const f of got){if(res&&res.ok.has(f.name)){
    // added: move it aside; if the folder won't let us, don't add it again every few seconds
    const r=await inbApi('POST','/done',{name:f.name}).catch(()=>({ok:false}));
    if(!r.ok){inbTries.set(f.name,9);toast(`Added “${f.name}”, but couldn’t move it into “Added to Storytime”. Check that Storytime can save in the inbox folder.`)}}
   else inbTries.set(f.name,(inbTries.get(f.name)||0)+1)}
 }catch(e){}finally{inbBusy=false}}
$('libClose').onclick=()=>$('libf').classList.remove('on');
$('libf').addEventListener('click',e=>{if(e.target===$('libf'))$('libf').classList.remove('on')});
// the desktop apps: show the menu item, and warn if the shared folder is missing
// on a phone, the computer-only settings stay on the computer
const REMOTE=!!window.__STORYTIME_STANDALONE&&!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
if(window.__STORYTIME_STANDALONE&&!REMOTE){$('libBtn').hidden=false;$('phoneBtn').hidden=false;
 setTimeout(inbCheck,4000);setInterval(inbCheck,15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(inbCheck,800)});
 setTimeout(()=>libApi('GET').then(({j})=>{if(j&&j.missing)toast(`Your library folder isn’t available right now (${j.missing}). Showing the library saved on this computer.`)}).catch(()=>{}),1500)}
// another computer changed the shared library: refresh, once nothing is open for editing
// (the changes themselves come in through the storage; this just redraws once they have)
window.addEventListener('storytime-library-changed',()=>setTimeout(()=>{if(typeof renderSoon==='function')renderSoon()},1500));
// on a phone: the Wi-Fi dropped, or came back (the storage keeps changes on the phone meanwhile)
window.addEventListener('storytime-offline',()=>toast('Can’t reach your computer. Changes are kept on this phone and sent when you’re back on the Wi-Fi.'));
window.addEventListener('storytime-online',()=>toast('Connected to your computer again. Your changes are saved there.'));
