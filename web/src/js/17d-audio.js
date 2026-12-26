/* ---------- audiobooks: MP3, M4B and M4A files, played here ----------
   The file is kept like an ebook (desktop apps only: audiobooks are big) and played straight from the
   app's server, which lets the player jump anywhere without loading it all. Chapters come from the file
   itself (M4B chapter lists, MP3 chapter frames); the place you reached is kept in seconds, and the book's
   progress follows it in time. */
const AUD_LS=LS+'-aud';
const AU={open:false,id:null,parts:[],k:0,want:null,mini:false,list:'',ch:[],dur:0,saveT:0,played:0,lastT:0,sleepAt:0,sleepCh:-1,fade:0};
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
    else if(it.t==='\xa9day')out.year=(txt().match(/\d{4}/)||[''])[0];else if(it.t==='\xa9wrt')out.narrator=txt();else if(it.t==='trkn'&&val.length>3)out.no=(val[2]<<8)|val[3];else if(it.t==='disk'&&val.length>3)out.disc=(val[2]<<8)|val[3];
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
  else if(id==='TRCK')out.no=parseInt(text(b),10)||0;else if(id==='TPOS')out.disc=parseInt(text(b),10)||0;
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
 return {kind:'audio',title:m.album||m.title||'',author:m.author||'',year:m.year||'',narrator:m.narrator||'',cover:m.cover||null,mins:dur?Math.round(dur/60):null,chapters:m.chapters.length,dur,album:m.album||'',track:m.title||'',ch:m.chapters.length>1?m.chapters.map(c=>[c.t,c.title]):null}}

// ---- an audiobook in several files: numbered MP3s in a folder (or a folder for each disc) become one book ----
const audIsPart=f=>fileKind(f)==='audio'&&!/\.m4b$/i.test(f.name); // (an M4B is a whole book)
const audStem=n=>String(n||'').replace(/\.[a-z0-9]{2,4}$/i,'').toLowerCase().replace(/\d+/g,' ').replace(/[^\p{L}]+/gu,' ').trim();
const audAlbum=t=>String(t||'').toLowerCase().replace(/[\s([,:-]*\b(cd|dis[ck]|part|vol(ume)?)\s*\d+(\s*(of|\/)\s*\d+)?\b[\s)\]]*/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const audByPath=(a,b)=>(relPath(a)||a.name).localeCompare(relPath(b)||b.name,undefined,{numeric:true,sensitivity:'base'});
// which files belong together: [{name, files}], the rest being books of their own
async function audGroups(files){
 const parts=files.filter(audIsPart),by=new Map(),groups=[];
 for(const f of parts){const d=relPath(f).split('/').slice(0,-1);while(d.length>1&&/^(cd|dis[ck]|part)[\s_-]*\d+$/i.test(d[d.length-1]))d.pop();const k=d.join('/');(by.get(k)||by.set(k,[]).get(k)).push(f)}
 for(const [dir,g] of by){if(g.length<2)continue;g.sort(audByPath);
  const tag=new Map(),at=new Map(),read=async l=>{for(const f of l)if(!tag.has(f)){const m=await audMeta(audFileSrc(f)).catch(()=>({}));tag.set(f,audAlbum(m.album));at.set(f,m.no?(m.disc||0)*1e4+m.no:0)}};
  const numbered=l=>l.filter(f=>/\d/.test(f.name.replace(/\.[^.]+$/,''))).length>=l.length*.6;
  if(dir){
   // names without numbers ("Prologue", "The Storm"): one book if they all say so and give their place in it
   if(!numbered(g)){if(g.length>400)continue;await read(g);const ns=new Set(g.map(f=>at.get(f)));
    if(tag.get(g[0])&&new Set(tag.values()).size===1&&!ns.has(0)&&ns.size===g.length)groups.push({name:dir.split('/').pop(),files:g.sort((a,b)=>at.get(a)-at.get(b))});continue}
   // a few of them, spread through the folder, say whether it's one book. A folder of whole books ("1 - Dune",
   // "2 - Dune Messiah") has an album name for each, or big files with names of their own
   const step=Math.max(1,Math.floor(g.length/10));await read(g.filter((f,i)=>i%step===0||i===g.length-1));
   const said=[...tag.values()].filter(Boolean),albums=new Set(said),stems=new Set(g.map(f=>audStem(f.name))),big=g.reduce((a,f)=>a+f.size,0)/g.length>1e8;
   if(albums.size>said.length/2&&albums.size>1||!albums.size&&big&&stems.size===g.length)continue;
   groups.push({name:dir.split('/').pop(),files:g})}
  else{ // picked or dropped one by one: only files that say they're the same book
   await read(g.slice(0,400));const same=new Map();
   for(const f of g){const a=tag.get(f),s=audStem(f.name),k=a?'a:'+a:s&&/\d/.test(f.name)?'s:'+s:'';if(k)(same.get(k)||same.set(k,[]).get(k)).push(f)}
   for(const l of same.values())if(l.length>1&&numbered(l))groups.push({name:'',files:l})}}
 const inG=new Set(groups.flatMap(g=>g.files));return {groups,rest:files.filter(f=>!inG.has(f))}}
// what a part is called in the chapter list: its own title, else its file name; a bare number says nothing (it's then "Chapter 3")
function audPartNames(ms,files){const t=ms.map(m=>(m.track||'').trim()),own=t.every(Boolean)&&new Set(t).size===t.length;
 return files.map((f,i)=>{const n=own?t[i]:f.name.replace(/\.[^.]+$/,'').replace(/_+/g,' ').trim();return /^(track|file|audio)?[\s_-]*\d+$/i.test(n)?'':n.slice(0,200)})}
const audGroupSize=g=>g.files.reduce((a,f)=>a+f.size,0);
// one such book onto the shelf (or onto the audiobook already there without a file); {id,title,added|attached|had} or an error to show
async function addAudioParts(g){
 const n=g.files.length,first=g.files[0],what=g.name||first.name,ms=[];
 for(const [i,f] of g.files.entries()){if(i%5===0)toast(`Reading ${i+1} of ${n}: ${f.name}`);
  let m=null;try{m=await readAudio(f)}catch(e){}
  // (the length a file's own tag gives can be wrong, and here every place after it depends on it)
  if(m){const u=URL.createObjectURL(f);m.dur=await audDuration(u)||0;URL.revokeObjectURL(u)}
  if(!m||!m.dur)throw new Error(`Left out “${what}”: the file “${f.name}” couldn’t be read.`);ms.push(m)}
 const m0=ms[0],pick=k=>(ms.find(m=>m[k])||{})[k]||'',fn=fromFilename(stripName(g.name||first.name.replace(/\.[^.]+$/,'').replace(/[\s_-]*\d+\s*$/,''))||what);
 const title=strip(stripName(pick('album')||fn.title||what)).slice(0,300),author=strip(stripName(m0.author||pick('author')||fn.author||'')).slice(0,200),mins=Math.round(ms.reduce((a,m)=>a+m.dur,0)/60);
 const hit=[...books.entries()].find(([,b])=>normT(b.title)===normT(title)&&(!author||!b.author||splitAuthors(b.author).some(a=>splitAuthors(author).some(x=>entKey(x)===entKey(a))))&&(b.format==='Audiobook'||b.file&&b.file.type==='audio'));
 if(hit&&hit[1].file)return {id:hit[0],title:hit[1].title,had:true};
 const names=audPartNames(ms,g.files),parts=[];
 for(const [i,f] of g.files.entries()){toast(`Adding “${title}”: file ${i+1} of ${n}…`);const r=await uploadBookFile(f);if(!r)throw new Error('Couldn’t keep that file here.');
  parts.push({id:r.id,name:names[i],size:f.size,dur:ms[i].dur,...(ms[i].ch?{ch:ms[i].ch}:{})})}
 const file={id:parts[0].id,type:'audio',name:stripName(g.name||title)||'book',size:audGroupSize(g),parts};
 if(hit&&books.get(hit[0])){const b=books.get(hit[0]);await put(hit[0],clean({...b,file,pos:null,apos:0,mode:'time',mins}));return {id:hit[0],title:b.title,attached:true}}
 let cover='';const pic=pick('cover')||g.pic;if(pic&&assets)try{cover=(await assets.upload(await toCoverBlob(pic),{type:'image/jpeg'})).id}catch(e){}
 const id=newId();await put(id,clean({title,author,year:pick('year'),narrator:strip(pick('narrator')),format:'Audiobook',mode:'time',mins,status:'unread',cover,file}));
 return {id,title,added:true}}
// …and all of them, saying at the end what came in
async function addAudioGroups(groups){const done=[],bad=[],why=[];
 if(!window.__STORYTIME_STANDALONE){toast('Audiobooks can be kept in the Storytime desktop apps.');return}
 for(const g of groups)try{done.push(await addAudioParts(g))}catch(e){bad.push(e&&e.message||'Couldn’t keep that file here.');why.push(`${g.name||g.files[0].name} (${g.files.length} files): ${errText(e)}`)}
 const listen=d=>()=>openReader(d.id);
 if(done.length===1){const d=done[0];toastAct(d.added?`Added “${d.title}” — ready to listen.`:d.attached?`“${d.title}” was already on your shelf — it’s ready to listen to now.`:`“${d.title}” is already on your shelf and ready to listen to.`,'🎧 Listen now',listen(d))}
 else if(done.length)toastAct(`${done.length} books ready.`,`🎧 Listen to “${done[0].title.slice(0,24)}”`,listen(done[0]));
 if(bad.length)setTimeout(()=>toastErr(bad.map(m=>I18N.t(m)).join(' '),'Adding an audiobook in several files',why),done.length?10500:0)}

// ---- the player ----
// An audiobook is one file, or a list of them (file.parts) that plays as one: places are always seconds from the
// start of the whole book. AU.parts says where each file begins, AU.k is the one in the player, and AU.want is the
// place being gone to while a file loads (until then the player itself is at 0, which isn't where you are).
const audBook=()=>AU.id&&books.get(AU.id);
const audSame=b=>!!(b&&b.file&&b.file.id===AU.fid); // still the file that's playing
const audChAt=t=>{let k=-1;for(let i=0;i<AU.ch.length;i++)if(AU.ch[i].t<=t+.25)k=i;return k};
const audStarts=ps=>{let t=0;return ps.map(p=>{const o={...p,t0:t};t+=p.dur||0;return o})};
const audPartAt=(ps,t)=>{let k=0;for(let i=0;i<ps.length;i++)if(ps[i].t0<=t+.01)k=i;return k};
// the chapters of a book in parts: each file is one, or has its own
const audPartCh=ps=>ps.flatMap(p=>p.ch&&p.ch.length>1?p.ch.map(([t,title])=>({t:p.t0+t,title})):[{t:p.t0,title:p.name}]);
function audPos(){if(AU.want!=null)return AU.want;const el=audEl(),p=AU.parts[AU.k],t=el.currentTime||0;
 // (a file that plays a moment longer than was counted doesn't run into the next one's time)
 return !p?t:AU.parts.length>1?p.t0+Math.min(t,p.dur):t}
const audLen=()=>AU.dur||(AU.parts.length<2&&audEl().duration)||0;
// a file into the player, at a place in the book
function audLoad(k,t,play){const el=audEl(),p=AU.parts[k],n=AU.loadN=(AU.loadN||0)+1;AU.k=k;AU.want=t;AU.loaded=false;
 // (a file that isn't kept on this device goes in at once: a phone with its screen off may not let the next one start later)
 const go=kept=>{if(!AU.open||AU.loadN!==n)return;
  if(AU.url){URL.revokeObjectURL(AU.url);AU.url=''}if(kept)AU.url=URL.createObjectURL(kept);
  const pr=Number(audPrefs().rate)||1;el.src=AU.url||'/_blob/'+p.id;el.playbackRate=el.defaultPlaybackRate=pr;
  AU.srcReady&&AU.srcReady(kept);AU.srcReady=null;if(play)el.play().catch(()=>{});audDraw()};
 if(!keptKnown||KEPT.has(p.id))keptBlob(p.id).then(go,()=>go(null));else go(null)}
function audLoaded(){const el=audEl();if(!AU.open||AU.want==null)return;const one=AU.parts.length<2,p=AU.parts[AU.k];
 if(one&&Number.isFinite(el.duration))AU.dur=p.dur=el.duration;
 const t=AU.want-p.t0,end=one?AU.dur-3:Math.min(p.dur,el.duration||p.dur);if(t>0&&t<end)el.currentTime=t;else if(t>=end&&!one)el.currentTime=Math.max(0,end-.5);
 AU.want=null;AU.loaded=true;const first=AU.onFirst;AU.onFirst=null;if(first)first();audDraw()}
async function openAudio(id,sync){const b=books.get(id);if(!b||!b.file)return;
 if(!window.__STORYTIME_STANDALONE){toast('Audiobooks play in the Storytime desktop apps.');return}
 // already playing in the bar at the bottom: just the whole player again
 if(AU.open&&AU.id===id&&!sync){audMini(false);audEl().play().catch(()=>{});return}
 if(AU.open)closeAudio();
 const ps=audStarts(b.file.parts||[{id:b.file.id,name:b.file.name,dur:(b.mins||0)*60}]),many=ps.length>1,start=Math.max(0,Number(b.apos)||0);
 Object.assign(AU,{open:true,loaded:false,id,fid:b.file.id,parts:ps,k:0,want:null,ch:many?audPartCh(ps):[],dur:many?ps[ps.length-1].t0+ps[ps.length-1].dur:(b.mins||0)*60,played:0,lastT:performance.now(),sleepAt:0,sleepCh:-1,p0:null,offer:'',from:null,url:'',list:''});
 $('audMatch').hidden=true;$('audRead').hidden=!twinOf(id);$('audMark').hidden=!canEdit;
 const pr=audPrefs();
 $('audTitle').textContent=$('aubTitle').textContent=b.title;$('audSub').textContent=b.author||'';
 $('audArt').innerHTML=coverHTML(b,'audcv');$('aubArt').innerHTML=coverHTML(b,'aubcv');audShowList('');
 $('audRate').value=String(pr.rate);$('audSleep').value='';$('audCh').textContent=$('aubCh').textContent='';audMini(false);
 // come from the ebook: the place is worked out once the length and the chapters are both in
 let ready=sync?2:0;const both=()=>{if(--ready===0&&AU.open&&AU.id===id&&AU.dur)swSeek(sync)};
 AU.onFirst=()=>{if(sync)both();AU.p0=Math.round(start/Math.max(1,AU.dur)*1000)/10;
  // the length in minutes, for the book's progress
  const bb=audBook();if(bb&&canEdit&&AU.dur&&Math.round(AU.dur/60)!==bb.mins)put(AU.id,clean({...bb,mins:Math.round(AU.dur/60),mode:'time'})).catch(()=>{})};
 if(many){if(sync)both()}
 else AU.srcReady=kept=>{(kept?Promise.resolve(audFileSrc(kept)):audUrlSrc(audEl().src)).then(s=>s?audMeta(s):{chapters:[]}).then(m=>{if(AU.id!==id||!AU.open)return;AU.ch=(m.chapters||[]).filter((c,i,a)=>!i||c.t>a[i-1].t);audDrawList();audDraw()}).catch(()=>{}).then(()=>{if(sync)both()})};
 // (a place at the very end starts the book over, as a file played to its end does)
 const at=many&&start>=AU.dur-3?0:start;audLoad(audPartAt(ps,at),at,true);audDraw();
 audMedia(b);setTimeout(()=>{if(!AU.mini)$('audPlay').focus()},50)}
function closeAudio(){if(!AU.open)return;const el=audEl(),bar=AU.mini;audSave(true);
 // closed before the player stops: stopping and unloading it must not save a place of 0
 AU.open=false;AU.loadN=(AU.loadN||0)+1;AU.srcReady=AU.onFirst=null;el.pause();clearTimeout(AU.fadeT);clearTimeout(AU.saveT);el.volume=1;
 $('aud').hidden=$('audBar').hidden=true;AU.mini=false;document.body.classList.remove('listening','audbarred');el.removeAttribute('src');try{el.load()}catch(e){}if(AU.url)URL.revokeObjectURL(AU.url);AU.url='';
 try{navigator.mediaSession.metadata=null}catch(e){}if(!bar)render()}
// the player over the whole window, or only a bar at the bottom while you look around the library
function audMini(on){if(!AU.open)return;AU.mini=on;$('aud').hidden=on;$('audBar').hidden=!on;
 document.body.classList.toggle('listening',!on);document.body.classList.toggle('audbarred',on);
 if(on){audShowList('');audSave(false);render();audDraw();$('aubOpen').focus({preventScroll:true})}else setTimeout(()=>{if(AU.open&&!AU.mini)$('audPlay').focus()},30)}
function audDraw(){if(!AU.open)return;const el=audEl(),t=audPos(),d=audLen();
 $('audNow').textContent=audTime(t);$('audLeft').textContent='−'+audTime(Math.max(0,d-t)/(el.playbackRate||1));
 if(!AU.seeking)$('audSeek').value=d?Math.round(t/d*1000):0;$('audSeek').setAttribute('aria-valuetext',`${audTime(t)} of ${audTime(d)}`);
 const k=audChAt(t),ch=k>=0?(AU.ch[k].title||I18N.t(`Chapter ${k+1}`)):'';if($('audCh').textContent!==ch)$('audCh').textContent=ch;
 const sub=[ch,d?'−'+audTime(Math.max(0,d-t)/(el.playbackRate||1)):''].filter(Boolean).join(' · ');if($('aubCh').textContent!==sub)$('aubCh').textContent=sub;
 $('aubDone').style.width=(d?Math.min(100,t/d*100):0).toFixed(1)+'%';
 const playing=!el.paused;for(const id of ['audPlay','aubPlay']){const x=$(id);x.textContent=playing?'❚❚':'▶';x.setAttribute('aria-label',playing?'Pause':'Play')}
 $('audPrevCh').disabled=$('audNextCh').disabled=!AU.ch.length;
 $('audSleepLeft').textContent=AU.sleepAt?`${Math.max(1,Math.ceil((AU.sleepAt-Date.now())/60000))} min`:AU.sleepCh>=0?I18N.t('end of chapter'):'';
 const cur=$('audList').querySelector('[aria-current]'),nw=$('audList').querySelector(`[data-ach="${k}"]`);if(cur!==nw){if(cur)cur.removeAttribute('aria-current');if(nw)nw.setAttribute('aria-current','true')}
 try{if(d&&navigator.mediaSession.setPositionState)navigator.mediaSession.setPositionState({duration:d,position:Math.min(t,d),playbackRate:el.playbackRate||1})}catch(e){}}
// the list at the side: the chapters, or your bookmarks
function audShowList(which){AU.list=which;const L=$('audList');L.hidden=!which;
 $('audChBtn').setAttribute('aria-pressed',String(which==='ch'));$('audBmBtn').setAttribute('aria-pressed',String(which==='bm'));audDrawList();
 if(which==='ch'){audDraw();const c=L.querySelector('[aria-current]');if(c)c.scrollIntoView({block:'center'})}}
function audDrawList(){const L=$('audList');
 if(AU.list==='bm'){const b=audBook(),l=[...(b&&b.abm||[])].sort((x,y)=>x.t-y.t);
  L.innerHTML=l.length?`<ul>${l.map(m=>{const k=audChAt(m.t),ch=k>=0?AU.ch[k].title||I18N.t(`Chapter ${k+1}`):'';
   return `<li class="aubm"><button type="button" data-abm="${esc(m.id)}"><span data-noi18n>${esc(m.note||ch||I18N.t('Bookmark'))}</span><small>${audTime(m.t)}</small></button>${m.note&&ch?`<small data-noi18n>${esc(ch)}</small>`:''}${canEdit?`<div><button type="button" class="lnk" data-abmnote="${esc(m.id)}">${m.note?'Edit note':'Add note'}</button><button type="button" class="lnk" data-abmdel="${esc(m.id)}">Remove</button></div>`:''}</li>`}).join('')}</ul>`
   :'<p class="hint">No bookmarks yet. Press 🔖 Bookmark while you listen to mark a place.</p>';return}
 L.innerHTML=AU.ch.length?`<ol>${AU.ch.map((c,i)=>`<li><button type="button" data-ach="${i}"><span data-noi18n>${esc(c.title||I18N.t(`Chapter ${i+1}`))}</span><small>${audTime(c.t)}</small></button></li>`).join('')}</ol>`:`<p class="hint">${esc(I18N.t('This audiobook has no chapter list.'))}</p>`}
function audSeekTo(t,play){const el=audEl(),d=audLen();t=Math.max(0,d?Math.min(d-.5,t):t);const k=audPartAt(AU.parts,t);
 if(k!==AU.k)audLoad(k,t,play||!el.paused||el.ended);else{if(AU.loaded)el.currentTime=t-AU.parts[k].t0;else AU.want=t;if(play&&el.paused)el.play().catch(()=>{})}
 // set to stop at the end of the chapter: that's now the end of the one gone to
 if(AU.sleepCh>=0)AU.sleepCh=Math.max(0,audChAt(t));audDraw();clearTimeout(AU.saveT);AU.saveT=setTimeout(()=>audSave(false),1500)}
function audChapter(dir){const t=audPos(),k=audChAt(t);if(!AU.ch.length){audSeekTo(t+dir*300);return}
 // back: the start of this chapter, or the one before if you're just past its start
 if(dir<0)audSeekTo(k>0&&t-AU.ch[k].t<4?AU.ch[k-1].t:k>=0?AU.ch[k].t:0);else if(k+1<AU.ch.length)audSeekTo(AU.ch[k+1].t)}
function audToggle(){const el=audEl();if(el.paused){el.volume=1;el.play().catch(()=>{})}else el.pause()}
// listening counts as reading: progress in time, and today's time logged like the reader's
async function audSave(final){const b=audBook(),el=audEl();// (until the file has loaded and gone to your place, the player is at 0, which isn't where you are)
 if(!AU.open||!AU.loaded||!audSame(b)||!canEdit||!AU.dur||!el.getAttribute('src'))return;const t=audPos();
 const mins=Math.floor(AU.played/60);
 if(!final&&Math.abs(t-(Number(b.apos)||0))<2&&mins<1)return;
 const p=Math.round(t/AU.dur*1000)/10;let nb={...b,apos:Math.round(t),adev:RD_DEV,pos:{s:0,f:Math.round(t/AU.dur*1e4)/1e4,p,dev:RD_DEV}};
 if(mins>=1&&RS.log){AU.played-=mins*60;const d=today(),ss=[...(b.sessions||[])],k=ss.findIndex(x=>x.d===d&&x.r);
  if(k>=0)ss[k]={...ss[k],m:ss[k].m+mins,p1:p};else ss.push({d,m:mins,p0:AU.p0??p,p1:p,r:1});nb.sessions=ss}
 nb=clean({...nb,mode:'time',mins:Math.round(AU.dur/60)});
 // progress only moves forward, as in the reader, and never finishes the book by itself (a seek to the end
 // shouldn't mark it read): the end of the audiobook offers that instead
 const m=Math.min(Math.floor(t/60),Math.round(AU.dur/60)-1);if(b.status!=='read'&&t<AU.dur-5&&m>(Number(b.progress)||0))nb=withProgress(nb,m,b);
 try{await put(AU.id,nb)}catch(e){}}
// another device listened further: offer to catch up
function audRemote(){const b=audBook();if(!AU.open)return;if(!audSame(b)){closeAudio();return} // (the book was deleted, or has another file now)
 if(AU.list==='bm'&&!$('audList').querySelector('textarea'))audDrawList();
 if(!b.adev||b.adev===RD_DEV)return;const t=Number(b.apos)||0,here=audPos();
 if(t<=here+30||AU.offer===b.adev+':'+t)return;AU.offer=b.adev+':'+t;const id=AU.id;
 toastAct(`You’ve listened further on another device (${audTime(t)}).`,'Go there',()=>{if(AU.open&&AU.id===id)audSeekTo(t)})}
// ---- bookmarks: a place in the audiobook, with a note if you like ----
const cleanAbm=a=>Array.isArray(a)?a.filter(x=>x&&x.id&&Number(x.t)>=0).slice(0,500).map(x=>({id:String(x.id).slice(0,40),t:Math.round(Number(x.t)*10)/10,note:String(x.note||'').slice(0,4000),at:String(x.at||'').slice(0,40)})):[];
async function audSetMarks(id,f){const b=books.get(id);if(!b||!canEdit)return false;
 try{await put(id,clean({...b,abm:f(b.abm||[])}))}catch(e){toast('Could not save. Please try again.');return false}
 if(AU.open&&AU.id===id)audDrawList();return true}
async function audBookmark(){if(!AU.open||!canEdit)return;const id=AU.id,t=audPos(),near=(audBook().abm||[]).find(m=>Math.abs(m.t-t)<2);
 if(near){toast('This place is bookmarked already.');return}
 const m={id:newId(),t,note:'',at:new Date().toISOString()};
 if(await audSetMarks(id,l=>[...l,m]))toastAct(`Bookmarked ${audTime(t)}.`,'Add note',()=>{if(AU.open&&AU.id===id){if(AU.mini)audMini(false);audShowList('bm');audNoteBox(m.id)}})}
function audNoteBox(mid){const b=audBook(),m=b&&(b.abm||[]).find(x=>x.id===mid),li=$('audList').querySelector(`[data-abmnote="${CSS.escape(mid)}"]`)?.closest('li');if(!m||!li)return;
 li.innerHTML=`<form class="aubnote"><label><span>Note at ${audTime(m.t)}</span><textarea rows="4">${esc(m.note)}</textarea></label><div class="row"><button type="button" data-abmcancel>Cancel</button><button class="pri">Save</button></div></form>`;
 const f=li.querySelector('form'),ta=f.querySelector('textarea'),id=AU.id;ta.focus();
 f.onsubmit=e=>{e.preventDefault();audSetMarks(id,l=>l.map(x=>x.id===mid?{...x,note:ta.value.trim()}:x))}}
// lock screen and headphone buttons
function audMedia(b){if(!('mediaSession' in navigator))return;
 try{const art=document.querySelector('#audArt img');navigator.mediaSession.metadata=new MediaMetadata({title:b.title,artist:b.author||'',album:b.series||'',artwork:art&&art.src?[{src:art.src}]:[]})}catch(e){}
 const set=(a,f)=>{try{navigator.mediaSession.setActionHandler(a,f)}catch(e){}};
 set('play',()=>{audEl().play().catch(()=>{})});set('pause',()=>audEl().pause());
 set('seekbackward',e=>audSeekTo(audPos()-(e&&e.seekOffset||15)));set('seekforward',e=>audSeekTo(audPos()+(e&&e.seekOffset||30)));
 set('previoustrack',()=>audChapter(-1));set('nexttrack',()=>audChapter(1));set('seekto',e=>{if(e&&Number.isFinite(e.seekTime))audSeekTo(e.seekTime)})}
// sleep timer: a gentle fade, then pause
function audSleepCheck(){if(!AU.open)return;const el=audEl();if(el.paused)return;
 const stop=()=>{AU.sleepAt=0;AU.sleepCh=-1;$('audSleep').value='';let v=1;const step=()=>{v-=.1;if(v<=0){el.pause();el.volume=1;toast('Sleep timer: paused.');return}el.volume=Math.max(0,v);AU.fadeT=setTimeout(step,400)};step()};
 if(AU.sleepAt&&Date.now()>=AU.sleepAt)stop();
 else if(AU.sleepCh>=0){const k=audChAt(audPos());if(k!==AU.sleepCh&&k>=0)stop()}}
(()=>{const el=audEl();
 el.addEventListener('loadedmetadata',audLoaded);
 el.addEventListener('timeupdate',()=>{const now=performance.now();if(!el.paused){AU.played+=Math.min(2,(now-AU.lastT)/1000)}AU.lastT=now;audDraw();audSleepCheck()});
 el.addEventListener('play',()=>{AU.lastT=performance.now();audDraw()});
 // (paused while the sleep timer was fading it out: playing on starts at full volume, with no fade left running)
 // (the end of one file of several isn't a pause: the next follows)
 el.addEventListener('pause',()=>{if(el.ended&&AU.k<AU.parts.length-1)return;clearTimeout(AU.fadeT);el.volume=1;audDraw();audSave(false)});
 el.addEventListener('ended',async()=>{if(!AU.open)return;
  if(AU.k<AU.parts.length-1){const k=AU.k+1;audLoad(k,AU.parts[k].t0,true);return}
  audDraw();await audSave(true);const b=audBook();if(b&&canEdit&&b.status!=='read')toastAct(`Finished “${b.title}”.`,'Mark as read',()=>markDone(AU.id||b.id))});
 el.addEventListener('error',()=>{if(AU.open&&el.getAttribute('src'))toast('This audiobook file couldn’t be played.')});
 setInterval(()=>{if(AU.open&&!el.paused)audSave(false)},20000);
 $('audPlay').onclick=$('aubPlay').onclick=audToggle;$('audBack').onclick=$('aubBack').onclick=()=>audSeekTo(audPos()-15);$('audFwd').onclick=()=>audSeekTo(audPos()+30);
 $('audPrevCh').onclick=()=>audChapter(-1);$('audNextCh').onclick=()=>audChapter(1);
 $('audSeek').addEventListener('input',()=>{AU.seeking=true;$('audNow').textContent=audTime($('audSeek').value/1000*audLen())});
 $('audSeek').addEventListener('change',()=>{AU.seeking=false;audSeekTo($('audSeek').value/1000*audLen())});
 $('audRate').onchange=()=>{const r=Number($('audRate').value)||1;el.playbackRate=el.defaultPlaybackRate=r;audSetPref('rate',r);audDraw()};
 $('audSleep').onchange=()=>{const v=$('audSleep').value;clearTimeout(AU.fadeT);el.volume=1;AU.sleepAt=/^\d+$/.test(v)?Date.now()+Number(v)*60000:0;AU.sleepCh=v==='ch'?audChAt(audPos()):-1;
  if(v==='ch'&&AU.sleepCh<0&&!AU.ch.length){AU.sleepAt=Date.now()+30*60000;toast('This audiobook has no chapters: the timer is set for 30 minutes.')}audDraw()};
 $('audChBtn').onclick=()=>audShowList(AU.list==='ch'?'':'ch');$('audBmBtn').onclick=()=>audShowList(AU.list==='bm'?'':'bm');
 $('audMark').onclick=audBookmark;
 $('audList').addEventListener('click',e=>{const c=e.target.closest('[data-ach]'),m=e.target.closest('[data-abm]'),n=e.target.closest('[data-abmnote]'),x=e.target.closest('[data-abmdel]');
  if(e.target.closest('[data-abmcancel]')){audDrawList();return}
  if(n){audNoteBox(n.dataset.abmnote);return}
  if(x){audSetMarks(AU.id,l=>l.filter(y=>y.id!==x.dataset.abmdel));return}
  const at=c?AU.ch[+c.dataset.ach]:m?(audBook().abm||[]).find(y=>y.id===m.dataset.abm):null;
  if(at)audSeekTo(at.t,true)});
 $('audClose').onclick=$('aubClose').onclick=closeAudio;$('audMin').onclick=()=>audMini(true);$('aubOpen').onclick=()=>audMini(false);
 document.addEventListener('keydown',e=>{if(!AU.open||AU.mini||RD.open)return;
  if(e.key==='Escape'){if(e.target.closest('.aubnote'))audDrawList();else if(AU.list)audShowList('');else audMini(true);e.stopImmediatePropagation();return}
  if(e.target.closest('input,select,textarea'))return;
  if(e.key===' '&&!e.target.closest('button')){e.preventDefault();audToggle()}
  else if(e.key==='ArrowLeft'){e.preventDefault();audSeekTo(audPos()-15)}else if(e.key==='ArrowRight'){e.preventDefault();audSeekTo(audPos()+30)}
  else if(e.key==='[')audChapter(-1);else if(e.key===']')audChapter(1);
  else if(e.key==='b'||e.key==='B')audBookmark();
  // the library's own shortcuts stay quiet behind the player
  e.stopPropagation()},true);
 addEventListener('pagehide',()=>{if(AU.open)audSave(true)});
 document.addEventListener('visibilitychange',()=>{if(AU.open&&document.hidden)audSave(true)});
})();
