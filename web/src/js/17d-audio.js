/* ---------- audiobooks: MP3, M4B and M4A files, played here ----------
   The file is kept like an ebook (desktop apps only: audiobooks are big) and played straight from the
   app's server, which lets the player jump anywhere without loading it all. Chapters come from the file
   itself (M4B chapter lists, MP3 chapter frames); the place you reached is kept in seconds, and the book's
   progress follows it in time. */
const AUD_LS=LS+'-aud';
const AU={open:false,id:null,ch:[],dur:0,saveT:0,played:0,lastT:0,sleepAt:0,sleepCh:-1,fade:0};
function audPrefs(){try{return {rate:1,sleep:'',...JSON.parse(localStorage.getItem(AUD_LS)||'{}')}}catch(e){return {rate:1,sleep:''}}}
function audSetPref(k,v){try{localStorage.setItem(AUD_LS,JSON.stringify({...audPrefs(),[k]:v}))}catch(e){}}
const audEl=()=>$('audEl');
const audTime=s=>{s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s/60)%60,x=s%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(x).padStart(2,'0')};

// ---- reading the file's own details: from a File (adding a book) or from the server (playing) ----
const audFileSrc=f=>({size:f.size,read:async(a,n)=>new Uint8Array(await f.slice(a,Math.min(f.size,a+n)).arrayBuffer())});
async function audUrlSrc(url){
 const r=await fetch(url,{headers:{Range:'bytes=0-15'}});if(r.status!==206){try{r.body&&r.body.cancel()}catch(e){}return null}
 const size=Number(String(r.headers.get('Content-Range')||'').split('/')[1])||0;await r.arrayBuffer();if(!size)return null;
 return {size,read:async(a,n)=>{const z=Math.min(size,a+n)-1;if(z<a)return new Uint8Array(0);const q=await fetch(url,{headers:{Range:`bytes=${a}-${z}`}});
  if(q.status!==206)throw new Error('no ranges');return new Uint8Array(await q.arrayBuffer())}}}
const audStr=(u,a,n)=>{let s='';for(let i=a;i<a+n&&i<u.length;i++)s+=String.fromCharCode(u[i]);return s};
const audDV=u=>new DataView(u.buffer,u.byteOffset,u.byteLength);
async function audMeta(src){if(!src||src.size<16)return {chapters:[]};const h=await src.read(0,16);
 try{if(audStr(h,0,3)==='ID3')return await audID3(src);if(audStr(h,4,4)==='ftyp')return await audMP4(src)}catch(e){}
 return {chapters:[]}}
// M4B / M4A: the 'moov' box has the details, a Nero chapter list ('chpl') and/or a QuickTime chapter track
async function audMP4(src){const out={chapters:[]};let pos=0,moov=null;
 for(let k=0;k<200&&pos+8<=src.size;k++){const h=await src.read(pos,16),dv=audDV(h);let size=dv.getUint32(0);const type=audStr(h,4,4);
  if(size===1)size=Number(dv.getBigUint64(8));else if(size===0)size=src.size-pos;if(size<8)break;
  if(type==='moov'){if(size<=80e6)moov=await src.read(pos,size);break}pos+=size}
 if(!moov)return out;
 const dv=audDV(moov);
 const kids=(s,e)=>{const r=[];let p=s;while(p+8<=e){let n=dv.getUint32(p),hl=8;const t=audStr(moov,p+4,4);if(n===1){n=Number(dv.getBigUint64(p+8));hl=16}else if(n===0)n=e-p;if(n<hl||p+n>e)break;r.push({t,s:p+hl,e:p+n});p+=n}return r};
 const one=(list,t)=>list.find(x=>x.t===t);
 const top=kids(8,moov.length);
 const mvhd=one(top,'mvhd');if(mvhd){const v=moov[mvhd.s];const ts=v?dv.getUint32(mvhd.s+20):dv.getUint32(mvhd.s+12),d=v?Number(dv.getBigUint64(mvhd.s+24)):dv.getUint32(mvhd.s+16);if(ts)out.duration=d/ts}
 const udta=one(top,'udta');
 if(udta){const u=kids(udta.s,udta.e);const meta=one(u,'meta');
  if(meta){const ilst=one(kids(meta.s+4,meta.e),'ilst');
   if(ilst)for(const it of kids(ilst.s,ilst.e)){const d=one(kids(it.s,it.e),'data');if(!d)continue;const kind=dv.getUint32(d.s)&0xffffff,val=moov.subarray(d.s+8,d.e);
    const txt=()=>new TextDecoder().decode(val).replace(/\0+$/,'').trim();
    if(it.t==='\xa9nam')out.title=txt();else if(it.t==='\xa9ART'||it.t==='aART')out.author=out.author||txt();else if(it.t==='\xa9alb')out.album=txt();
    else if(it.t==='\xa9day')out.year=(txt().match(/\d{4}/)||[''])[0];else if(it.t==='\xa9wrt')out.narrator=txt();
    else if(it.t==='covr'&&!out.cover&&val.length>100)out.cover=new Blob([val.slice()],{type:kind===14?'image/png':'image/jpeg'})}}
  const chpl=one(u,'chpl');
  if(chpl){let p=chpl.s;const ver=moov[p];p+=4;if(ver)p+=4;let n=moov[p++];
   for(let i=0;i<n&&p+9<=chpl.e;i++){const t=Number(dv.getBigUint64(p))/1e7,l=moov[p+8];const title=new TextDecoder().decode(moov.subarray(p+9,p+9+l));p+=9+l;out.chapters.push({t,title})}}}
 // a QuickTime chapter track (what ffmpeg and most M4B tools write)
 // (a Nero list stops at 255 chapters, so a longer book's comes from here too)
 if(!out.chapters.length||out.chapters.length>=255){const traks=top.filter(x=>x.t==='trak').map(tk=>{const c=kids(tk.s,tk.e);const tkhd=one(c,'tkhd');
   const id=tkhd?(moov[tkhd.s]?dv.getUint32(tkhd.s+20):dv.getUint32(tkhd.s+12)):0;const tref=one(c,'tref'),chap=tref&&one(kids(tref.s,tref.e),'chap');
   return {id,c,chap:chap?Array.from({length:(chap.e-chap.s)/4},(_,i)=>dv.getUint32(chap.s+i*4)):[]}});
  const want=new Set(traks.flatMap(t=>t.chap));const said=traks.filter(t=>want.has(t.id)),words=t=>{const m=one(t.c,'mdia'),h=m&&one(kids(m.s,m.e),'hdlr');return !!h&&/^(text|sbtl)$/.test(audStr(moov,h.s+8,4))};
  // chapter pictures are listed the same way as chapter names: the names are the ones wanted
  const tr=said.find(words)||said[0],nero=out.chapters;
  if(tr){out.chapters=[];const mdia=one(tr.c,'mdia'),m=kids(mdia.s,mdia.e),mdhd=one(m,'mdhd'),ts=moov[mdhd.s]?dv.getUint32(mdhd.s+20):dv.getUint32(mdhd.s+12);
   const minf=one(m,'minf'),stbl=one(kids(minf.s,minf.e),'stbl'),st=kids(stbl.s,stbl.e);
   const stts=one(st,'stts'),stsz=one(st,'stsz'),stsc=one(st,'stsc'),stco=one(st,'stco')||one(st,'co64'),big=stco&&stco.t==='co64';
   const times=[];let t=0;for(let i=0,n=dv.getUint32(stts.s+4);i<n;i++){const c=dv.getUint32(stts.s+8+i*8),d=dv.getUint32(stts.s+12+i*8);for(let j=0;j<c;j++){times.push(t/ts);t+=d}}
   const fixed=dv.getUint32(stsz.s+4),count=dv.getUint32(stsz.s+8),sizes=Array.from({length:count},(_,i)=>fixed||dv.getUint32(stsz.s+12+i*4));
   const chunks=Array.from({length:dv.getUint32(stco.s+4)},(_,i)=>big?Number(dv.getBigUint64(stco.s+8+i*8)):dv.getUint32(stco.s+8+i*4));
   const runs=Array.from({length:dv.getUint32(stsc.s+4)},(_,i)=>[dv.getUint32(stsc.s+8+i*12),dv.getUint32(stsc.s+12+i*12)]);
   const offs=[];let si=0;for(let ci=0;ci<chunks.length&&si<count;ci++){const run=runs.filter(r=>r[0]<=ci+1).pop();let o=chunks[ci];for(let j=0;j<(run?run[1]:1)&&si<count;j++){offs.push(o);o+=sizes[si++]}}
   if(offs.length&&count<2000){const lo=Math.min(...offs),hi=Math.max(...offs.map((o,i)=>o+sizes[i]));
    const blob=hi-lo<4e6?await src.read(lo,hi-lo):null;
    for(let i=0;i<offs.length;i++){const b=blob?blob.subarray(offs[i]-lo,offs[i]-lo+sizes[i]):await src.read(offs[i],sizes[i]);if(b.length<2)continue;
     const l=(b[0]<<8)|b[1],raw=b.subarray(2,2+l);const title=raw[0]===0xfe&&raw[1]===0xff?new TextDecoder('utf-16be').decode(raw.subarray(2)):raw[0]===0xff&&raw[1]===0xfe?new TextDecoder('utf-16le').decode(raw.subarray(2)):new TextDecoder().decode(raw);
     out.chapters.push({t:times[i]||0,title})}}
   if(out.chapters.length<nero.length)out.chapters=nero}}
 out.chapters=out.chapters.filter(c=>Number.isFinite(c.t)).sort((a,b)=>a.t-b.t);return out}
// MP3: an ID3v2 tag at the start, with chapter frames (CHAP) where the file has them
async function audID3(src){const out={chapters:[]};const h=await src.read(0,10),ver=h[3],flags=h[5];
 const ss=(b,p)=>((b[p]&127)<<21)|((b[p+1]&127)<<14)|((b[p+2]&127)<<7)|(b[p+3]&127);
 const size=ss(h,6);if(ver<3||ver>4)return out;let tag=await src.read(10,Math.min(size,16e6));
 if(flags&0x80&&ver===3){const r=[];for(let i=0;i<tag.length;i++){r.push(tag[i]);if(tag[i]===0xff&&tag[i+1]===0)i++}tag=new Uint8Array(r)}
 const dv=audDV(tag);let p=0;if(flags&0x40)p=ver===4?ss(tag,0):dv.getUint32(0)+4;
 const text=(b)=>{const enc=b[0];let s=b.subarray(1);
  const d=enc===0?new TextDecoder('latin1'):enc===3?new TextDecoder():enc===2?new TextDecoder('utf-16be'):s[0]===0xfe?new TextDecoder('utf-16be'):new TextDecoder('utf-16le');
  if(enc===1&&(s[0]===0xff||s[0]===0xfe))s=s.subarray(2);return d.decode(s).replace(/\0[\s\S]*$/,'').trim()};
 const frames=(buf,from,to,fn)=>{const v=audDV(buf);let q=from;while(q+10<=to){const id=audStr(buf,q,4);if(!/^[A-Z0-9]{4}$/.test(id))break;
   const n=ver===4?ss(buf,q+4):v.getUint32(q+4);if(n<=0||q+10+n>to)break;fn(id,buf.subarray(q+10,q+10+n));q+=10+n}};
 frames(tag,p,tag.length,(id,b)=>{
  if(id==='TIT2')out.title=text(b);else if(id==='TPE1')out.author=text(b);else if(id==='TALB')out.album=text(b);else if(id==='TPE2')out.author=out.author||text(b);
  else if((id==='TYER'||id==='TDRC')&&!out.year)out.year=(text(b).match(/\d{4}/)||[''])[0];
  else if(id==='TLEN'){const ms=Number(text(b));if(ms>0)out.duration=ms/1000}
  else if(id==='APIC'&&!out.cover){const enc=b[0];let q=1;while(q<b.length&&b[q])q++;const mime=audStr(b,1,q-1)||'image/jpeg';q+=2;
   if(enc===1||enc===2){while(q+1<b.length&&(b[q]||b[q+1]))q+=2;q+=2}else{while(q<b.length&&b[q])q++;q++}
   if(b.length-q>100)out.cover=new Blob([b.slice(q)],{type:/png/.test(mime)?'image/png':'image/jpeg'})}
  else if(id==='CHAP'){let q=0;while(q<b.length&&b[q])q++;q++;const v=audDV(b);if(q+16>b.length)return;const t=v.getUint32(q)/1000;let title='';
   frames(b,q+16,b.length,(sid,sb)=>{if(sid==='TIT2')title=text(sb)});out.chapters.push({t,title})}});
 out.chapters.sort((a,b)=>a.t-b.t);return out}
// how long it plays, from the browser itself
function audDuration(url){return new Promise(res=>{const a=new Audio();let done=false;const fin=v=>{if(done)return;done=true;a.removeAttribute('src');try{a.load()}catch(e){}res(v)};
 a.preload='metadata';a.onloadedmetadata=()=>fin(Number.isFinite(a.duration)?a.duration:0);a.onerror=()=>fin(0);setTimeout(()=>fin(0),15000);a.src=url})}
// adding an audiobook file: its details, as readEbook gives them for ebooks
async function readAudio(file){const m=await audMeta(audFileSrc(file));const u=URL.createObjectURL(file);
 let dur=m.duration||0;if(!dur)dur=await audDuration(u);URL.revokeObjectURL(u);
 return {kind:'audio',title:m.album||m.title||'',author:m.author||'',year:m.year||'',cover:m.cover||null,mins:dur?Math.round(dur/60):null,chapters:m.chapters.length}}

// ---- the player ----
const audBook=()=>AU.id&&books.get(AU.id);
const audChAt=t=>{let k=-1;for(let i=0;i<AU.ch.length;i++)if(AU.ch[i].t<=t+.25)k=i;return k};
async function openAudio(id,sync){const b=books.get(id);if(!b||!b.file)return;
 if(!window.__STORYTIME_STANDALONE){toast('Audiobooks play in the Storytime desktop apps.');return}
 if(AU.open)closeAudio();
 const kept=await keptBlob(b.file.id);
 Object.assign(AU,{open:true,loaded:false,id,ch:[],dur:(b.mins||0)*60,played:0,lastT:performance.now(),sleepAt:0,sleepCh:-1,sess:null,p0:null,offer:'',from:null,url:kept?URL.createObjectURL(kept):''});
 $('audMatch').hidden=true;$('audRead').hidden=!twinOf(id);
 const el=audEl(),pr=audPrefs();
 $('aud').hidden=false;document.body.classList.add('listening');$('audTitle').textContent=b.title;$('audSub').textContent=b.author||'';
 $('audArt').innerHTML=coverHTML(b,'audcv');$('audList').hidden=true;$('audChBtn').setAttribute('aria-pressed','false');
 $('audRate').value=String(pr.rate);$('audSleep').value='';$('audCh').textContent='';audDrawList();
 el.src=AU.url||'/_blob/'+b.file.id;el.playbackRate=Number(pr.rate)||1;el.defaultPlaybackRate=el.playbackRate;
 const start=Math.max(0,Number(b.apos)||0);
 // come from the ebook: the place is worked out once the length and the chapters are both in
 let ready=sync?2:0;const both=()=>{if(--ready===0&&AU.open&&AU.id===id&&AU.dur)swSeek(sync)};
 el.onloadedmetadata=()=>{if(Number.isFinite(el.duration))AU.dur=el.duration;if(start&&start<AU.dur-3)el.currentTime=start;AU.loaded=true;if(sync)both();AU.p0=Math.round(start/Math.max(1,AU.dur)*1000)/10;audDraw();
  // the length in minutes, for the book's progress
  const bb=audBook();if(bb&&canEdit&&AU.dur&&Math.round(AU.dur/60)!==bb.mins)put(AU.id,clean({...bb,mins:Math.round(AU.dur/60),mode:'time'})).catch(()=>{})};
 el.play().catch(()=>{});audDraw();
 (kept?Promise.resolve(audFileSrc(kept)):audUrlSrc(el.src)).then(s=>s?audMeta(s):{chapters:[]}).then(m=>{if(AU.id!==id)return;AU.ch=(m.chapters||[]).filter((c,i,a)=>!i||c.t>a[i-1].t);audDrawList();audDraw()}).catch(()=>{}).then(()=>{if(sync)both()});
 audMedia(b);setTimeout(()=>$('audPlay').focus(),50)}
function closeAudio(){if(!AU.open)return;const el=audEl();audSave(true);
 // closed before the player stops: stopping and unloading it must not save a place of 0
 AU.open=false;el.pause();clearTimeout(AU.fadeT);clearTimeout(AU.saveT);el.volume=1;$('aud').hidden=true;document.body.classList.remove('listening');el.removeAttribute('src');try{el.load()}catch(e){}if(AU.url)URL.revokeObjectURL(AU.url);AU.url='';
 try{navigator.mediaSession.metadata=null}catch(e){}render()}
function audDraw(){if(!AU.open)return;const el=audEl(),t=el.currentTime||0,d=AU.dur||el.duration||0;
 $('audNow').textContent=audTime(t);$('audLeft').textContent='−'+audTime(Math.max(0,d-t)/(el.playbackRate||1));
 if(!AU.seeking)$('audSeek').value=d?Math.round(t/d*1000):0;$('audSeek').setAttribute('aria-valuetext',`${audTime(t)} of ${audTime(d)}`);
 const k=audChAt(t);$('audCh').textContent=k>=0?(AU.ch[k].title||I18N.t(`Chapter ${k+1}`)):'';
 const playing=!el.paused;$('audPlay').textContent=playing?'❚❚':'▶';$('audPlay').setAttribute('aria-label',playing?'Pause':'Play');
 $('audPrevCh').disabled=$('audNextCh').disabled=!AU.ch.length;
 $('audSleepLeft').textContent=AU.sleepAt?`${Math.max(1,Math.ceil((AU.sleepAt-Date.now())/60000))} min`:AU.sleepCh>=0?I18N.t('end of chapter'):'';
 const cur=$('audList').querySelector('[aria-current]'),nw=$('audList').querySelector(`[data-ach="${k}"]`);if(cur!==nw){if(cur)cur.removeAttribute('aria-current');if(nw)nw.setAttribute('aria-current','true')}
 try{if(d&&navigator.mediaSession.setPositionState)navigator.mediaSession.setPositionState({duration:d,position:Math.min(t,d),playbackRate:el.playbackRate||1})}catch(e){}}
function audDrawList(){const L=$('audList');
 L.innerHTML=AU.ch.length?`<ol>${AU.ch.map((c,i)=>`<li><button type="button" data-ach="${i}"><span data-noi18n>${esc(c.title||I18N.t(`Chapter ${i+1}`))}</span><small>${audTime(c.t)}</small></button></li>`).join('')}</ol>`:`<p class="hint">${esc(I18N.t('This audiobook has no chapter list.'))}</p>`}
function audSeekTo(t){const el=audEl();t=Math.max(0,Math.min((AU.dur||el.duration||0)-.5,t));el.currentTime=t;
 // set to stop at the end of the chapter: that's now the end of the one gone to
 if(AU.sleepCh>=0)AU.sleepCh=Math.max(0,audChAt(t));audDraw();clearTimeout(AU.saveT);AU.saveT=setTimeout(()=>audSave(false),1500)}
function audChapter(dir){const el=audEl(),t=el.currentTime,k=audChAt(t);if(!AU.ch.length){audSeekTo(t+dir*300);return}
 // back: the start of this chapter, or the one before if you're just past its start
 if(dir<0)audSeekTo(k>0&&t-AU.ch[k].t<4?AU.ch[k-1].t:k>=0?AU.ch[k].t:0);else if(k+1<AU.ch.length)audSeekTo(AU.ch[k+1].t)}
function audToggle(){const el=audEl();if(el.paused){el.volume=1;el.play().catch(()=>{})}else el.pause()}
// listening counts as reading: progress in time, and today's time logged like the reader's
async function audSave(final){const b=audBook(),el=audEl();// (until the file has loaded and gone to your place, the player is at 0, which isn't where you are)
 if(!AU.open||!AU.loaded||!b||!canEdit||!AU.dur||!el.getAttribute('src'))return;const t=el.currentTime||0;
 const mins=Math.floor(AU.played/60);
 if(!final&&Math.abs(t-(Number(b.apos)||0))<2&&mins<1)return;
 const p=Math.round(t/AU.dur*1000)/10;let nb={...b,apos:Math.round(t),adev:RD_DEV,pos:{s:0,f:Math.round(t/AU.dur*1e4)/1e4,p,dev:RD_DEV}};
 if(mins>=1&&RS.log){AU.played-=mins*60;const d=today(),ss=[...(b.sessions||[])],k=ss.findIndex(x=>x.d===d&&x.r);
  if(k>=0)ss[k]={...ss[k],m:ss[k].m+mins,p1:p};else ss.push({d,m:mins,p0:AU.p0??p,p1:p,r:1});nb.sessions=ss}
 nb=clean({...nb,mode:'time',mins:Math.round(AU.dur/60)});
 // progress only moves forward, as in the reader, and never finishes the book by itself (a seek to the end
 // shouldn't mark it read): the end of the audiobook offers that instead
 const m=Math.round(t/60);if(b.status!=='read'&&t<AU.dur-5&&m>(Number(b.progress)||0))nb=withProgress(nb,m,b);
 try{await put(AU.id,nb)}catch(e){}}
// another device listened further: offer to catch up
function audRemote(){const b=audBook();if(!AU.open||!b||!b.adev||b.adev===RD_DEV)return;const t=Number(b.apos)||0,here=audEl().currentTime||0;
 if(t<=here+30||AU.offer===b.adev+':'+t)return;AU.offer=b.adev+':'+t;const id=AU.id;
 toastAct(`You’ve listened further on another device (${audTime(t)}).`,'Go there',()=>{if(AU.open&&AU.id===id)audSeekTo(t)})}
// lock screen and headphone buttons
function audMedia(b){if(!('mediaSession' in navigator))return;
 try{const art=document.querySelector('#audArt img');navigator.mediaSession.metadata=new MediaMetadata({title:b.title,artist:b.author||'',album:b.series||'',artwork:art&&art.src?[{src:art.src}]:[]})}catch(e){}
 const set=(a,f)=>{try{navigator.mediaSession.setActionHandler(a,f)}catch(e){}};
 set('play',()=>{audEl().play().catch(()=>{})});set('pause',()=>audEl().pause());
 set('seekbackward',e=>audSeekTo(audEl().currentTime-(e&&e.seekOffset||15)));set('seekforward',e=>audSeekTo(audEl().currentTime+(e&&e.seekOffset||30)));
 set('previoustrack',()=>audChapter(-1));set('nexttrack',()=>audChapter(1));set('seekto',e=>{if(e&&Number.isFinite(e.seekTime))audSeekTo(e.seekTime)})}
// sleep timer: a gentle fade, then pause
function audSleepCheck(){if(!AU.open)return;const el=audEl();if(el.paused)return;
 const stop=()=>{AU.sleepAt=0;AU.sleepCh=-1;$('audSleep').value='';let v=1;const step=()=>{v-=.1;if(v<=0){el.pause();el.volume=1;toast('Sleep timer: paused.');return}el.volume=Math.max(0,v);AU.fadeT=setTimeout(step,400)};step()};
 if(AU.sleepAt&&Date.now()>=AU.sleepAt)stop();
 else if(AU.sleepCh>=0){const k=audChAt(el.currentTime);if(k!==AU.sleepCh&&k>=0)stop()}}
(()=>{const el=audEl();
 el.addEventListener('timeupdate',()=>{const now=performance.now();if(!el.paused){AU.played+=Math.min(2,(now-AU.lastT)/1000)}AU.lastT=now;audDraw();audSleepCheck()});
 el.addEventListener('play',()=>{AU.lastT=performance.now();audDraw()});
 // (paused while the sleep timer was fading it out: playing on starts at full volume, with no fade left running)
 el.addEventListener('pause',()=>{clearTimeout(AU.fadeT);el.volume=1;audDraw();audSave(false)});
 el.addEventListener('ended',async()=>{audDraw();await audSave(true);const b=audBook();if(b&&canEdit&&b.status!=='read')toastAct(`Finished “${b.title}”.`,'Mark as read',()=>markDone(AU.id||b.id))});
 el.addEventListener('error',()=>{if(AU.open&&el.getAttribute('src'))toast('This audiobook file couldn’t be played.')});
 setInterval(()=>{if(AU.open&&!el.paused)audSave(false)},20000);
 $('audPlay').onclick=audToggle;$('audBack').onclick=()=>audSeekTo(el.currentTime-15);$('audFwd').onclick=()=>audSeekTo(el.currentTime+30);
 $('audPrevCh').onclick=()=>audChapter(-1);$('audNextCh').onclick=()=>audChapter(1);
 $('audSeek').addEventListener('input',()=>{AU.seeking=true;const d=AU.dur||el.duration||0;$('audNow').textContent=audTime($('audSeek').value/1000*d)});
 $('audSeek').addEventListener('change',()=>{AU.seeking=false;audSeekTo($('audSeek').value/1000*(AU.dur||el.duration||0))});
 $('audRate').onchange=()=>{const r=Number($('audRate').value)||1;el.playbackRate=el.defaultPlaybackRate=r;audSetPref('rate',r);audDraw()};
 $('audSleep').onchange=()=>{const v=$('audSleep').value;clearTimeout(AU.fadeT);el.volume=1;AU.sleepAt=/^\d+$/.test(v)?Date.now()+Number(v)*60000:0;AU.sleepCh=v==='ch'?audChAt(el.currentTime):-1;
  if(v==='ch'&&AU.sleepCh<0&&!AU.ch.length){AU.sleepAt=Date.now()+30*60000;toast('This audiobook has no chapters: the timer is set for 30 minutes.')}audDraw()};
 $('audChBtn').onclick=()=>{const L=$('audList');L.hidden=!L.hidden;$('audChBtn').setAttribute('aria-pressed',String(!L.hidden));if(!L.hidden){const c=L.querySelector('[aria-current]');if(c)c.scrollIntoView({block:'center'})}};
 $('audList').addEventListener('click',e=>{const c=e.target.closest('[data-ach]');if(c){audSeekTo(AU.ch[+c.dataset.ach].t);if(el.paused)el.play().catch(()=>{})}});
 $('audClose').onclick=closeAudio;
 document.addEventListener('keydown',e=>{if(!AU.open||e.target.closest('input,select,textarea')&&e.key!=='Escape')return;
  if(e.key==='Escape'){if(!$('audList').hidden){$('audList').hidden=true;$('audChBtn').setAttribute('aria-pressed','false');return}closeAudio();e.stopImmediatePropagation();return}
  if(e.key===' '&&!e.target.closest('button')){e.preventDefault();audToggle()}
  else if(e.key==='ArrowLeft'){e.preventDefault();audSeekTo(el.currentTime-15)}else if(e.key==='ArrowRight'){e.preventDefault();audSeekTo(el.currentTime+30)}
  else if(e.key==='['){audChapter(-1)}else if(e.key===']'){audChapter(1)}
  // the library's own shortcuts stay quiet behind the player
  e.stopPropagation()},true);
 addEventListener('pagehide',()=>{if(AU.open)audSave(true)});
 document.addEventListener('visibilitychange',()=>{if(AU.open&&document.hidden)audSave(true)});
})();
