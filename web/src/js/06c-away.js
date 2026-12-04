/* ---------- away from home: Tailscale, or your own web address with HTTPS (desktop apps) ---------- */
const awayApi=async(method,body)=>{const r=await fetch('/api/away',{method,headers:{'X-Storytime':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 return {ok:r.ok,j:await r.json().catch(()=>({}))}};
let awayNow=null,awayMode='tailscale',awayPoll=0;
function awaySetMode(m){awayMode=m;$('awayMode').querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===m?'true':'false'));
 $('awayTs').hidden=m!=='tailscale';$('awayDom').hidden=m!=='domain';drawAway()}
function drawAway(){
 const j=awayNow;if(!j)return;
 const same=j.on&&j.mode===awayMode;
 $('awayOff').hidden=!j.on;$('awayGo').textContent=same?(awayMode==='domain'?'Save changes':'Show the code again'):'Turn on';
 $('awayGo').hidden=same&&awayMode==='tailscale';
 $('awayBoot').checked=!!j.boot;$('awayBoot').closest('label').hidden=!j.canBoot;
 $('awayTsState').innerHTML=j.ts&&j.ts.length?`Tailscale is running on this computer (${esc(j.ts[0])}).`
  :`<span class="awaywarn">Tailscale isn’t running on this computer yet.</span> <button type="button" class="lnk" id="awayRecheck">Check again</button>`;
 $('awayHomeIp').textContent=j.home&&j.home.length?`Its address on your home network is ${j.home[0]}.`:'';
 if(!$('awayDomain').value&&j.domain)$('awayDomain').value=j.domain;
 if(j.port&&document.activeElement!==$('awayPort'))$('awayPort').value=j.port;
 $('awayToken').placeholder=j.hasToken?'Saved. Leave empty to keep it.':'';
 $('awayPw').placeholder=$('awayPw2').placeholder=j.hasPw?'Set. Leave empty to keep it.':'';
 let h='';
 if(same&&awayMode==='tailscale'){
  h=j.link?`<div class="phoneqr">${qrSVG(j.link)}<ol><li>Turn Tailscale on on your phone.</li><li>Point your phone’s camera at the code and open the link.</li><li>Add it to your home screen. It works at home and away.</li></ol></div><p class="phonelink">Or type: ${esc(j.link)}</p>`
   :`<p class="awaywarn">Turned on, but Tailscale isn’t running on this computer, so there’s no address for your phone yet.</p>`}
 else if(same&&awayMode==='domain'){
  if(j.cert==='getting'||(!j.listening&&!j.certErr))h=`<p class="awaywait">Getting a certificate from Let’s Encrypt. This takes a minute or two…</p>`;
  else if(j.certErr)h=`<p class="awaywarn">${esc(j.certErr)}</p>`;
  if(j.listening&&j.link)h+=`<div class="phoneqr">${qrSVG(j.link)}<ol><li>Point your phone’s camera at the code and open the link.</li><li>Add it to your home screen.</li><li>On any other device, open ${esc(j.url)} and sign in with your library password.</li></ol></div>
   <p class="hint">Certificate valid until ${esc(fmtD(new Date(j.until*1000).toISOString().slice(0,10)))}. Storytime renews it on its own.</p>`;
  if(j.ipErr)h+=`<p class="awaywarn">${esc(j.ipErr)}</p>`;
 }
 if(j.on)h+=`<p class="hint">Storytime keeps running with its window closed while this is on.</p>`;
 $('awayBody').innerHTML=h;
 clearTimeout(awayPoll);
 if($('away').classList.contains('on')&&j.on&&j.mode==='domain'&&!j.listening&&!j.certErr)awayPoll=setTimeout(awayLoad,3000);
}
async function awayLoad(){try{const {j}=await awayApi('GET');awayNow=j;drawAway()}catch(e){$('awayMsg').textContent='Couldn’t reach the Storytime app.'}}
$('awayBtn').onclick=async()=>{$('moreMenu').open=false;$('awayMsg').textContent='';$('awayBody').innerHTML='';$('away').classList.add('on');
 await awayLoad();if(awayNow)awaySetMode(awayNow.on&&awayNow.mode?awayNow.mode:'tailscale');
 setTimeout(()=>{const b=$('awayMode').querySelector('[aria-pressed=true]');if(b)b.focus()},30)};
$('awayMode').addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(b){$('awayMsg').textContent='';awaySetMode(b.dataset.mode)}});
$('awayTs').addEventListener('click',e=>{if(e.target.id==='awayRecheck')awayLoad()});
async function awaySend(body){$('awayGo').disabled=true;$('awayMsg').textContent='Working…';
 try{const {ok,j}=await awayApi('POST',body);if(!ok){$('awayMsg').textContent=j.error||'That didn’t work.';return false}
  awayNow=j;$('awayMsg').textContent='';drawAway();return true}
 catch(e){$('awayMsg').textContent='Couldn’t reach the Storytime app.';return false}finally{$('awayGo').disabled=false}}
$('awayGo').onclick=async()=>{
 const body={on:true,mode:awayMode,boot:$('awayBoot').checked};
 if(awayMode==='domain'){
  const pw=$('awayPw').value;if(pw!==$('awayPw2').value){$('awayMsg').textContent='The two passwords don’t match.';$('awayPw2').focus();return}
  Object.assign(body,{domain:$('awayDomain').value,port:$('awayPort').value,token:$('awayToken').value,password:pw})}
 if(await awaySend(body)){$('awayToken').value='';$('awayPw').value='';$('awayPw2').value=''}};
$('awayDom').addEventListener('submit',e=>{e.preventDefault();$('awayGo').click()});
$('awayOff').onclick=async()=>{if(await awaySend({on:false}))$('awayMsg').textContent='Turned off. Devices away from home are disconnected.'};
$('awayBoot').onchange=()=>{if(awayNow&&awayNow.on)awaySend({op:'boot',boot:$('awayBoot').checked})};
$('awayClose').onclick=()=>{clearTimeout(awayPoll);$('away').classList.remove('on')};
$('away').addEventListener('click',e=>{if(e.target===$('away')){clearTimeout(awayPoll);$('away').classList.remove('on')}});
if(window.__STORYTIME_STANDALONE&&!REMOTE)$('awayBtn').hidden=false;
