/* ---------- the reader: read EPUB and text files right here ---------- */
const RD_DEF={strip:'',font:'literata',size:19,lh:1.6,margin:7,align:'justify',hyph:true,indent:true,layout:'auto',theme:'paper',bright:100,wpm:250,rate:1,voice:'',
 tidy:true,words:true,sleep:0,wake:true,log:true,tap:'normal',auto:4,clayout:'auto',cfit:'page',cbg:'page',ctrim:false,cpanel:false};
let RS={...RD_DEF};try{Object.assign(RS,JSON.parse(localStorage.getItem(LS+'-reader')||'{}'))}catch(e){}
// text removed from every book: each phrase also catches "www." / "https://" in front of it
function stripRes(){const ps=String(RS.strip||'').split('\n').map(x=>x.trim()).filter(x=>x.length>=3).slice(0,40);
 return ps.map(p=>new RegExp('(?:https?:\\/\\/)?(?:www\\.)?'+p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'))}
const stripText=t=>{let o=String(t||'');const rs=stripRes();if(!rs.some(re=>(re.lastIndex=0,re.test(o))))return o;for(const re of rs){re.lastIndex=0;o=o.replace(re,'')}
 return o.replace(/[(\[{<]\s*[)\]}>]/g,'').replace(/ {2,}/g,' ').replace(/ ([.,;:!?])/g,'$1')};
// for names and details: also tidy the gaps the phrase leaves behind
const stripName=t=>stripText(t).replace(/^[_\s]+|[_\s]+$/g,'').replace(/[_\s]*[-–—|:]+[_\s]*$/,'').replace(/^[_\s]*[-–—|:]+[_\s]*/,'').replace(/_{2,}/g,'_').replace(/\s{2,}/g,' ').trim();
const RD_FONTS={literata:['Literata','"Literata",Georgia,serif'],georgia:['Georgia','Georgia,"Times New Roman",serif'],palatino:['Palatino','"Palatino Linotype",Palatino,"Book Antiqua","URW Palladio L",serif'],
 charter:['Charter','Charter,"Bitstream Charter","Sitka Text",Cambria,serif'],merri:['Merriweather','"Merriweather",Georgia,serif'],atkinson:['Atkinson Hyperlegible','"Atkinson Hyperlegible",Verdana,sans-serif'],
 inter:['Inter','"Inter",system-ui,sans-serif'],system:['System sans','system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif'],mono:['Monospace','"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace'],
 dyslexic:['OpenDyslexic','"OpenDyslexic","Atkinson Hyperlegible",Verdana,sans-serif']};
const RD_THEMES={paper:['Paper','#fbfaf6','#1d1a16','#726b63','#9c2341'],sepia:['Sepia','#f3e9d2','#3b2e20','#6f624d','#9a4a1c'],gray:['Gray','#45484f','#e7e3dc','#bfbcb7','#f0b76a'],
 night:['Night','#111214','#c9c3b8','#88837b','#d98a5b'],match:['Match theme','','','','']};
const HL_COLORS={y:['Yellow','rgba(255,214,64,.45)','Highlight yellow'],g:['Green','rgba(120,210,120,.42)','Highlight green'],b:['Blue','rgba(110,170,255,.40)','Highlight blue'],p:['Pink','rgba(255,120,170,.40)','Highlight pink']};
let rdFontsLoaded=false;
function rdLoadFonts(){if(rdFontsLoaded)return;rdFontsLoaded=true;try{const l=document.createElement('link');l.rel='stylesheet';
 l.href='https://fonts.googleapis.com/css2?family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400&family=Merriweather:ital,wght@0,400;0,700;1,400&family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=Inter:wght@400;600&family=JetBrains+Mono&display=swap';document.head.append(l)}catch(e){}}
// OpenDyslexic isn't on Google Fonts: the desktop apps bundle it, the web loads it from Fontsource
const OD_CDN='https://cdn.jsdelivr.net/fontsource/fonts/opendyslexic@5.3.0/latin-';
let rdODLoaded=false;
function rdLoadOD(){if(rdODLoaded)return;rdODLoaded=true;try{const st=document.createElement('style');
 st.textContent=['400','700'].flatMap(w=>['normal','italic'].map(it=>`@font-face{font-family:'OpenDyslexic';font-style:${it};font-weight:${w};font-display:swap;src:${window.__STORYTIME_STANDALONE?`url(/fonts/od-${w}-${it}.woff2) format('woff2'),`:''}url(${OD_CDN}${w}-${it}.woff2) format('woff2')}`)).join('\n');
 document.head.append(st)}catch(e){}}
function rdSaveSettings(){try{localStorage.setItem(LS+'-reader',JSON.stringify(RS))}catch(e){}if(rdRef&&canEdit)rdRef.set({...RS,at:new Date().toISOString()}).catch(()=>{})}
let rdRef=null;

// files: EPUB or plain text, kept with the book
const fileKind=(f)=>/\.(mp3|m4b|m4a)$/i.test(f.name)||/^audio\/(mpeg|mp3|mp4|x-m4a|x-m4b|aac)/.test(f.type)?'audio':/\.epub$/i.test(f.name)||f.type==='application/epub+zip'?'epub':/\.(cbz|cbr|cb7)$/i.test(f.name)||/comicbook\+zip|x-cbz/.test(f.type)?'cbz':
 /\.pdf$/i.test(f.name)||f.type==='application/pdf'?'pdf':(/\.txt$/i.test(f.name)||f.type==='text/plain'?'txt':null);
const FILE_KIND_NAME={epub:'EPUB',txt:'Text',cbz:'Comic',pdf:'PDF',audio:'Audiobook'};
// Claude's file storage takes text but not EPUB, so an EPUB is stored as base64 text
// behind a short header, and unpacked again when the book is opened.
const EPUB_TAG='STORYTIME-EPUB-BASE64\n';
const b64of=u=>{let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s)};
// a text file's words, whichever way it was saved: UTF-8, UTF-16 (Notepad's "Unicode") or the older Windows letters
function plainText(buf){const u=new Uint8Array(buf);
 let enc=u[0]===0xFF&&u[1]===0xFE?'utf-16le':u[0]===0xFE&&u[1]===0xFF?'utf-16be':'';
 if(!enc){const n=Math.min(u.length,4000)&~1;let ev=0,od=0;for(let i=0;i<n;i+=2){if(!u[i])ev++;if(!u[i+1])od++}if(n>8&&od>n*.2&&!ev)enc='utf-16le';else if(n>8&&ev>n*.2&&!od)enc='utf-16be'}
 if(enc)return new TextDecoder(enc).decode(u);
 const t=new TextDecoder().decode(u),bad=(t.match(/\uFFFD/g)||[]).length;if(!bad)return t;
 // a few broken letters in a file with plenty of good ones is a damaged UTF-8 file; otherwise it never was UTF-8
 return bad>(t.match(/[\u0080-\uFFFC]/g)||[]).length?new TextDecoder('windows-1252').decode(u):t}
async function uploadBookFile(f){
 const t=fileKind(f);if(!t||!assets)return null;
 let blob,type='text/plain',retry=null;
 // audiobooks: the desktop apps only (they're big), up to 2 GB, kept with their type so they play
 if(t==='audio'){if(!window.__STORYTIME_STANDALONE)throw new Error('Audiobooks can be kept in the Storytime desktop apps.');
  if(f.size>2048*1024*1024)throw new Error('That audiobook is over 2 GB — too big to keep here.');
  type=/\.mp3$/i.test(f.name)||/mpeg|mp3/.test(f.type)?'audio/mpeg':'audio/mp4';
  // sent straight from disk (an audiobook can be a gigabyte or more); read in first only if that fails (the Flatpak's portal)
  blob=f.slice(0,f.size,type);retry=f.size<1536*1024*1024?async()=>new Blob([await f.arrayBuffer()],{type}):null}
 // the desktop apps keep files as they are, up to 400 MB; elsewhere binary files go in as text
 else if(t!=='txt'&&window.__STORYTIME_STANDALONE){if(f.size>400*1024*1024)throw new Error('That file is over 400 MB — too big to keep here.');
  // read it in first: a file dropped into the Flatpak comes through the desktop's document portal,
  // and the browser engine won't send one of those straight from disk
  blob=new Blob([await f.arrayBuffer()],{type:'application/octet-stream'});type='application/octet-stream'}
 else if(t!=='txt'){if(f.size>14.5*1024*1024)throw new Error(t==='epub'?'That EPUB is over 14 MB — too big to keep here.':'That file is over 14 MB — too big to keep here. The desktop apps take files up to 400 MB.');
  blob=new Blob([EPUB_TAG,b64of(new Uint8Array(await f.arrayBuffer()))],{type:'text/plain'})}
 else{if(f.size>19*1024*1024)throw new Error('That text file is over 19 MB — too big to keep here.');
  // stored as UTF-8 whatever its original encoding
  blob=new Blob([plainText(await f.arrayBuffer())],{type:'text/plain'})}
 let up;try{try{up=await assets.upload(blob,{type})}catch(e){if(!retry)throw e;up=await assets.upload(await retry(),{type})}}
 catch(e){const err=new Error(e&&e.code==='too_large'?'That file is too big to keep here.':e&&e.code==='quota_or_state'?'Storage for this library is full.':'Couldn’t keep that file here'+(e&&e.code?` (${e.code})`:'')+'.');err.cause=e;throw err}
 // a CBR or CB7 made into a CBZ is remembered by its own name and size, so adding it again finds it
 const rec={id:up.id,type:t,name:keptName(f.origName||f.name),size:f.origSize||f.size};
 // a tidied EPUB (or a CBR made into a CBZ): its own size too, so the tidied file in a folder is known as well
 if(f.origSize&&f.origSize!==f.size)rec.alt=f.size;
 return rec;
}
// the stored bytes, unpacked if they were stored as base64 text
async function bookFileBytes(file){
 const kept=await keptBlob(file.id);let buf;
 if(kept)buf=await kept.arrayBuffer();
 else{let r;try{r=await fetch('/_blob/'+file.id)}catch(e){if(KEPT_ON)throw new Error('Your computer can’t be reached, and this book isn’t kept on this device.');throw e}
  if(!r.ok)throw new Error('The book file couldn’t be loaded.');buf=await r.arrayBuffer()}
 const head=new TextDecoder().decode(new Uint8Array(buf,0,Math.min(buf.byteLength,EPUB_TAG.length)));
 if(head!==EPUB_TAG)return buf;
 const bin=atob(new TextDecoder().decode(new Uint8Array(buf,EPUB_TAG.length)).replace(/\s+/g,''));const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u.buffer;
}
// the name a kept file goes by (and, with its size, how a file already in the library is recognised)
function keptName(n){return (stripName(String(n).replace(/\.[a-z0-9]+$/i,''))||'book')+(String(n).match(/\.[a-z0-9]+$/i)||[''])[0]}
const cleanFile=f=>f&&/^[A-Za-z0-9_-]{8,64}$/.test(String(f.id||''))&&['epub','txt','cbz','pdf','audio'].includes(f.type)?{id:String(f.id),type:f.type,name:String(f.name||'').slice(0,200),size:Number(f.size)||0,...(Number(f.alt)>0?{alt:Number(f.alt)}:{}),...(f.type==='audio'&&cleanParts(f.parts)?{parts:cleanParts(f.parts)}:{})}:null;
// an audiobook in several files: each one's file, name and length, and its own chapters where it has them
const cleanParts=a=>{if(!Array.isArray(a))return null;const l=a.filter(x=>x&&/^[A-Za-z0-9_-]{8,64}$/.test(String(x.id||''))&&Number(x.dur)>0).slice(0,2000).map(x=>({id:String(x.id),name:String(x.name||'').slice(0,200),size:Number(x.size)||0,dur:Math.round(Number(x.dur)*1000)/1000,
 ...(Array.isArray(x.ch)&&x.ch.length>1?{ch:x.ch.slice(0,500).map(c=>[Math.max(0,Math.round(Number(c&&c[0])*1000)/1000||0),String(c&&c[1]||'').slice(0,200)])}:{})}));return l.length>1&&l.length===Math.min(a.length,2000)?l:null};
const cleanPos=p=>p&&Number.isFinite(Number(p.s))?{s:Math.max(0,Math.floor(Number(p.s))),f:Math.max(0,Math.min(1,Number(p.f)||0)),p:Math.max(0,Math.min(100,Number(p.p)||0)),...(/^[\w-]{1,24}$/.test(String(p.dev||''))?{dev:String(p.dev)}:{})}:null;
const cleanMarks=a=>Array.isArray(a)?a.filter(x=>x&&x.id).slice(0,500).map(x=>({id:String(x.id).slice(0,40),s:Math.max(0,Math.floor(Number(x.s)||0)),f:Math.max(0,Math.min(1,Number(x.f)||0)),p:Math.max(0,Math.min(100,Number(x.p)||0)),label:String(x.label||'').slice(0,160),at:String(x.at||'')})):[];
const cleanHls=a=>Array.isArray(a)?a.filter(x=>x&&x.id&&x.q).slice(0,2000).map(x=>({id:String(x.id).slice(0,40),s:Math.max(0,Math.floor(Number(x.s)||0)),...(Number.isFinite(Number(x.pg))&&x.pg!==null&&x.pg!==''?{pg:Math.max(0,Math.floor(Number(x.pg)))}:{}),o:Math.max(0,Math.floor(Number(x.o)||0)),l:Math.max(1,Math.min(5000,Math.floor(Number(x.l)||1))),
 q:String(x.q).slice(0,5000),c:HL_COLORS[x.c]?x.c:'y',n:String(x.n||'').slice(0,4000),p:Math.max(0,Math.min(100,Number(x.p)||0)),at:String(x.at||'')})):[];

// ---- turning a file into chapters ----
const RD_KEEP=new Set('a abbr address article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i img ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span strong sub sup table tbody td tfoot th thead time tr tt u ul var wbr svg image'.split(' '));
const RD_DROP=new Set('script style link meta iframe object embed form input button select textarea video audio canvas noscript template base frame frameset applet head title math'.split(' '));
const MIME={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',avif:'image/avif',bmp:'image/bmp'};
// a chapter file as a document: strict first, as EPUBs should be, and forgiving when it isn't quite right
function epubDoc(b){const t=markupText(b),p=new DOMParser(),d=p.parseFromString(t,'application/xhtml+xml');if(!d.getElementsByTagName('parsererror').length)return d;
 // <title/> and <a id="x"/> are complete in an EPUB, but left open in a web page (an open title swallows the whole chapter)
 return p.parseFromString(t.replace(/<([a-z][\w:-]*)((?:\s+[\w:.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/>/gi,(m,n,a)=>/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(n)?m:`<${n}${a}></${n}>`),'text/html')}
// a language as browsers know it: "eng" is "en", and "unknown" is nothing
const LANG3={eng:'en',ger:'de',deu:'de',fre:'fr',fra:'fr',spa:'es',ita:'it',por:'pt',dut:'nl',nld:'nl',rus:'ru',pol:'pl',jpn:'ja',kor:'ko',chi:'zh',zho:'zh',swe:'sv',dan:'da',nor:'no',nob:'nb',fin:'fi',cze:'cs',ces:'cs',gre:'el',ell:'el',tur:'tr',hun:'hu',ara:'ar',heb:'he',per:'fa',fas:'fa',urd:'ur',ukr:'uk',lat:'la'};
function rdLangCode(l){l=String(l||'').trim().replace(/_/g,'-');if(!/^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(l)||/^(und|mul|zxx|mis)\b/i.test(l))return '';const [a,...r]=l.split('-');return [LANG3[a.toLowerCase()]||a,...r].join('-')}
async function epubBook(buf){
 const z=openZip(buf,2048*1024*1024);
 const cont=await z.read('META-INF/container.xml');if(!cont)throw new Error('This EPUB is missing its table of contents file.');
 const opfPath=(byLocal(xmlOf(cont),'rootfile')[0]||{getAttribute:()=>null}).getAttribute('full-path');
 const opfBytes=opfPath&&await z.read(opfPath);if(!opfBytes)throw new Error('This EPUB is damaged.');
 const tryRead=p=>z.read(p).catch(()=>null); // a damaged picture or style sheet is left out, not the whole chapter
 const opf=xmlOf(opfBytes),base=opfPath.includes('/')?opfPath.slice(0,opfPath.lastIndexOf('/')):'';
 const man=new Map();for(const it of byLocal(opf,'item'))man.set(it.getAttribute('id'),{path:joinPath(base,it.getAttribute('href')||''),type:it.getAttribute('media-type')||'',props:it.getAttribute('properties')||''});
 const spineEl=byLocal(opf,'spine')[0];
 const spine=byLocal(opf,'itemref').map(r=>man.get(r.getAttribute('idref'))).filter(x=>x&&/html|xml/.test(x.type)).map(x=>x.path);
 if(!spine.length)throw new Error('This EPUB has no readable chapters.');
 // encrypted (DRM) books can't be read
 const enc=await z.read('META-INF/encryption.xml');
 if(enc){const ex=xmlOf(enc);const encd=byLocal(ex,'CipherReference').map(c=>joinPath('',c.getAttribute('URI')||''));if(encd.some(p=>spine.includes(p)))throw new Error('This book is protected (DRM), so it can’t be opened here.')}
 const sizes=spine.map(p=>{const k=z.find(p);return k?(z.files.get(k).usize||z.files.get(k).csize||1):1});
 // table of contents: EPUB 3 nav, else EPUB 2 NCX
 let toc=[];
 const navItem=[...man.values()].find(x=>/\bnav\b/.test(x.props));
 if(navItem){const b=await tryRead(navItem.path);if(b){const d=epubDoc(b);
   const navs=[...d.getElementsByTagName('nav')];const nav=navs.find(n=>/toc/.test(n.getAttribute('epub:type')||n.getAttributeNS('http://www.idpf.org/2007/ops','type')||''))||navs[0];
   const nb=navItem.path.includes('/')?navItem.path.slice(0,navItem.path.lastIndexOf('/')):'';
   const walk=(ol,depth)=>{for(const li of ol.children){if(li.localName!=='li')continue;const a=[...li.children].find(c=>c.localName==='a'||c.localName==='span');
     if(a&&a.getAttribute('href')){const h=a.getAttribute('href');toc.push({label:a.textContent.replace(/\s+/g,' ').trim(),path:joinPath(nb,h),frag:h.includes('#')?pctDec(h.split('#')[1]):'',depth})}
     const sub=[...li.children].find(c=>c.localName==='ol');if(sub)walk(sub,depth+1)}};
   const ol=nav&&[...nav.getElementsByTagName('ol')][0];if(ol)walk(ol,0)}}
 if(!toc.length){const ncxId=spineEl&&spineEl.getAttribute('toc');const ncx=ncxId&&man.get(ncxId)||[...man.values()].find(x=>/ncx/.test(x.type));
  if(ncx){const b=await tryRead(ncx.path);if(b){const d=xmlOf(b),nb=ncx.path.includes('/')?ncx.path.slice(0,ncx.path.lastIndexOf('/')):'';
   const walk=(el,depth)=>{for(const np of el.children){if(np.localName!=='navPoint')continue;const lab=byLocal(np,'text')[0],c=byLocal(np,'content')[0];
     if(c){const h=c.getAttribute('src')||'';toc.push({label:(lab?lab.textContent:'').replace(/\s+/g,' ').trim(),path:joinPath(nb,h),frag:h.includes('#')?pctDec(h.split('#')[1]):'',depth})}walk(np,depth+1)}};
   const nm=byLocal(d,'navMap')[0];if(nm)walk(nm,0)}}}
 toc=toc.map(t=>({...t,label:stripName(t.label)})).filter(t=>t.label).map(t=>({...t,s:spine.indexOf(t.path)})).filter(t=>t.s>=0);
 const urls=new Map();
 const res=async path=>{if(urls.has(path))return urls.get(path);const b=await tryRead(path);if(!b){urls.set(path,'');return ''}
  const ext=(path.split('.').pop()||'').toLowerCase();const u=URL.createObjectURL(new Blob([b],{type:MIME[ext]||'application/octet-stream'}));urls.set(path,u);return u};
 res.strip=true;res.bytes=tryRead;
 res.made=(key,make)=>{if(!urls.has(key))urls.set(key,URL.createObjectURL(make()));return urls.get(key)};
 // the book's style sheets as they are: only for its drawings, which may be coloured by them
 let cssP=null;res.css=()=>cssP||(cssP=(async()=>{let o='';for(const x of man.values())if(/css/.test(x.type)&&o.length<3e5){const b=await tryRead(x.path);if(b)o+=new TextDecoder().decode(b)+'\n'}return o})());
 // the book's own styles, read once for what they mean (a centred line, a big bold title), never for how they look
 let stylesP=null;
 res.styles=()=>stylesP||(stylesP=(async()=>{const m=new Map();let total=0;
  for(const x of man.values()){if(!/css/.test(x.type)||total>3e6)continue;const b=await tryRead(x.path);if(!b)continue;total+=b.length;rdCssMeaning(new TextDecoder().decode(b),m)}
  return m})());
 const lang=((byLocal(opf,'language')[0]||{}).textContent||'').trim().slice(0,20);
 return {kind:'epub',lang,spine,sizes,toc,
  async chapter(i){const path=spine[i],b=await z.read(path);if(!b)return {html:document.createElement('div'),path};
   const d=epubDoc(b),body=d.getElementsByTagName('body')[0]||d.documentElement;
   let cls=null;if(RS.tidy){cls=new Map(await res.styles());for(const st of d.getElementsByTagName('style'))rdCssMeaning(st.textContent||'',cls)}
   const html=await rdSanitize(body,path,res,cls);
   // its language (for hyphens, and the shapes of letters) and which way it reads
   const at=(e,k)=>e&&(e.getAttribute(k)||k==='lang'&&e.getAttribute('xml:lang'))||'',l=rdLangCode(at(body,'lang')||at(d.documentElement,'lang')||lang),dir=(at(body,'dir')||at(d.documentElement,'dir')).toLowerCase();
   if(l)html.lang=l;if(dir==='rtl'||dir!=='ltr'&&/^(ar|he|fa|ur|yi|ps|sd|ug|dv)\b/i.test(l))html.dir='rtl';
   return {html,path}},
  async text(i){const b=await z.read(spine[i]);if(!b)return '';const d=epubDoc(b),bd=d.getElementsByTagName('body')[0];return (bd&&bd.textContent||'').replace(/\s+/g,' ')},
  // when a book's own contents list is missing or thin, name each section from its opening line
  async guessToc(){const out=[];
   for(let i=0;i<spine.length;i++){const b=await tryRead(spine[i]);if(!b)continue;const bd=epubDoc(b).getElementsByTagName('body')[0];if(!bd)continue;
    const all=stripText(bd.textContent||'').replace(/\s+/g,' ').trim();if(all.length<200&&i>0)continue;
    const first=[...bd.querySelectorAll('h1,h2,h3,h4,p,div')].map(e=>stripName(e.textContent.replace(/\s+/g,' ').trim())).find(t=>t);
    const label=first&&first.length<=70?first:(all.length<200?(first||'Start').slice(0,70):'Section '+(out.length+1));
    out.push({label,s:i,frag:'',depth:0})}
   return out},
  close(){for(const u of urls.values())if(u)URL.revokeObjectURL(u)}};
}
// ---- tidying a book's layout: the reader never uses a publisher's styles for how things look, but they say what
// things are. A class the book makes centred, bold, italic, small caps or big is drawn that way in your style,
// a short big line is a chapter title, and scene breaks (* * *, a little picture, a blank line) become one ornament.
// Nothing is taken out of the text, so highlights and places stay where they were.
function rdCssFlags(st){const f={};
 const ta=(st.textAlign||'').toLowerCase();if(ta)f.c=ta==='center',f.r=ta==='right'||ta==='end';
 const fw=(st.fontWeight||'').toLowerCase();if(fw)f.bd=/bold/.test(fw)||parseInt(fw,10)>=600;
 const fs=(st.fontStyle||'').toLowerCase();if(fs)f.it=/italic|oblique/.test(fs);
 const fv=((st.fontVariantCaps||'')+' '+(st.fontVariant||'')).toLowerCase();if(fv.trim())f.sc=/small-caps/.test(fv);
 const sz=(st.fontSize||'').toLowerCase().trim();
 if(sz){const n=parseFloat(sz);f.big=/^(large|x-large|xx-large|xxx-large|larger)$/.test(sz)||(/em$/.test(sz)&&n>=1.2)||(/%$/.test(sz)&&n>=120)||(/px$/.test(sz)&&n>=20)||(/pt$/.test(sz)&&n>=15)}
 return f}
function rdCssMeaning(text,m){
 text=String(text||'').replace(/@import[^;]*;/g,'');if(text.length>2e6)return m;
 let rules=[];
 try{const sh=new CSSStyleSheet();sh.replaceSync(text);const walk=rs=>{for(const r of rs){if(r.selectorText!=null)rules.push([r.selectorText,r.style]);else if(r.cssRules)walk(r.cssRules)}};walk(sh.cssRules)}
 catch(e){rules=[];const tmp=document.createElement('i');for(const mm of text.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}@]+)\{([^{}]*)\}/g)){tmp.setAttribute('style',mm[2]);rules.push([mm[1],{...rdStyleCopy(tmp.style)}])}}
 for(const [sel,st] of rules){const f=rdCssFlags(st);if(!Object.keys(f).length)continue;
  for(const one of sel.split(',')){const k=one.trim().match(/^(?:[a-z][a-z0-9]*)?\.([\w-]+)$/i);if(k){const key=k[1].toLowerCase();m.set(key,{...(m.get(key)||{}),...f})}}}
 return m}
const rdStyleCopy=st=>({textAlign:st.textAlign,fontWeight:st.fontWeight,fontStyle:st.fontStyle,fontVariant:st.fontVariant,fontVariantCaps:st.fontVariantCaps,fontSize:st.fontSize});
const RD_SB_CLASS=/\b(scene-?break|scenebreak|sb|break|sep|separator|space-?break|tb|section-?break|transition|ornament|orn|dinkus|asterism|fleuron|divider)\b/;
const RD_SB_PIC=/(orn|fleur|divid|break|sep|dingbat|asterism|scene|squiggle|flourish|dinkus)/i;
const RD_HEAD_CLASS=/(^|[\s_-])(chapter|chap|ch|title|heading|head|ct|cn|chapnum|chapter-?num(ber)?|chapter-?title|part-?title)(\d*)($|[\s_-])/;
// a line with no words, only marks: * * *, #, ~, ⁂, ❧, o o o…
const rdIsMarks=t=>{const x=t.replace(/[\s ]+/g,'');return x.length>0&&x.length<=20&&!/[a-np-wyz0-9]/i.test(x)&&!/^[.,;:!?'"’”)]+$/.test(x)||/^(\s*[oOxX]\s*){3,5}$/.test(t)&&/\s/.test(t.trim())};
function rdTidy(out){
 // blank paragraphs: between two paragraphs of text, a scene break; anywhere else, just space. A book that puts
 // a blank line between every paragraph only meant spacing.
 const blocks=[...out.querySelectorAll('p,div')].filter(el=>!el.querySelector('p,div,img,svg,.mth,table,hr,ul,ol,h1,h2,h3,h4,h5,h6'));
 const blank=blocks.filter(el=>!el.textContent.replace(/[\s ]+/g,''));
 const texty=blocks.length-blank.length;
 const isText=el=>el&&/^(P|DIV)$/.test(el.tagName)&&!el.classList.contains('sb')&&el.textContent.replace(/[\s ]+/g,'').length>0;
 for(const el of blank){if(el.classList.contains('sb'))continue;
  if(blank.length>3&&blank.length>texty*.3){el.classList.add('gap');continue}
  if(isText(el.previousElementSibling)&&isText(el.nextElementSibling))el.classList.add('sb');else el.classList.add('gap')}
 // paragraphs that start with spaces to fake an indent
 for(const el of blocks)if(/^[    ]{2,}|^ /.test(el.textContent))el.classList.add('ni');
}
// an equation (MathML), rebuilt from the parts that only draw. It goes in a box of its own, so its letters aren't
// counted in the chapter's text: places and highlights saved before equations were shown still line up.
const MML='http://www.w3.org/1998/Math/MathML';
const MML_KEEP=new Set('math mi mn mo ms mtext mspace mrow mfrac msqrt mroot mstyle merror mpadded mphantom msub msup msubsup munder mover munderover mmultiscripts mprescripts none mtable mtr mtd'.split(' '));
const MML_ATTR='display displaystyle scriptlevel mathvariant dir stretchy fence separator form lspace rspace minsize maxsize symmetric largeop movablelimits accent accentunder linethickness width height depth voffset rowspan columnspan'.split(' ');
function rdMath(n){
 const mk=t=>document.createElementNS(MML,t),op=t=>{const o=mk('mo');o.textContent=t;return o};
 const add=(c,into)=>{
  if(c.nodeType===3){into.append(document.createTextNode(c.nodeValue));return}
  if(c.nodeType!==1)return;const t=c.localName.toLowerCase();
  if(t==='semantics'){const k=[...c.children].find(x=>!/^annotation/i.test(x.localName));if(k)add(k,into);return}
  if(/^(annotation|annotation-xml|script|style)$/.test(t))return;
  // browsers don't draw the brackets of <mfenced>
  if(t==='mfenced'){const row=mk('mrow'),at=(k,d)=>c.hasAttribute(k)?c.getAttribute(k).trim():d,seps=[...at('separators',',').replace(/\s+/g,'')];
   row.append(op(at('open','(')));[...c.children].forEach((k,i)=>{if(i&&seps.length)row.append(op(seps[Math.min(i-1,seps.length-1)]));add(k,row)});row.append(op(at('close',')')));into.append(row);return}
  if(!MML_KEEP.has(t)){const row=/^(mi|mn|mo|ms|mtext)$/.test(into.localName)?into:mk('mrow');for(const k of c.childNodes)add(k,row);if(row!==into)into.append(row);return}
  const e=mk(t);for(const a of MML_ATTR)if(c.hasAttribute(a))e.setAttribute(a,c.getAttribute(a));
  for(const k of c.childNodes)add(k,e);into.append(e)};
 const box=document.createElement('span');box.className='mth'+(n.getAttribute('display')==='block'?' blk':'');
 box.setAttribute('role','math');box.setAttribute('aria-label',(n.getAttribute('alttext')||n.textContent).replace(/\s+/g,' ').trim().slice(0,500));
 add(n,box.attachShadow({mode:'open'}));return box}
// a drawing (SVG shapes, not only a picture in a frame) is shown as a picture: nothing inside one can run or load
const rdDrawn=n=>[...n.getElementsByTagName('*')].some(x=>!/^(svg|g|image|title|desc|defs|metadata)$/i.test(x.localName));
async function rdDrawing(n,dir,res,key){
 const c=n.cloneNode(true),SV='http://www.w3.org/2000/svg',XL='http://www.w3.org/1999/xlink';
 for(const im of c.querySelectorAll('image')){const h=im.getAttribute('href')||im.getAttributeNS(XL,'href')||im.getAttribute('xlink:href');if(!h||/^[a-z]+:/i.test(h))continue;
  const pth=joinPath(dir,h),b=await res.bytes(pth);if(b)im.setAttribute('href','data:'+(MIME[(pth.split('.').pop()||'').toLowerCase()]||'image/png')+';base64,'+b64of(b))}
 if(c.hasAttribute('class')||c.querySelector('[class]')){const st=document.createElementNS(SV,'style');
  st.textContent=await res.css()+[...n.ownerDocument.getElementsByTagName('style')].filter(x=>!n.contains(x)).map(x=>x.textContent).join('\n');c.prepend(st)}
 return res.made(key,()=>new Blob([new XMLSerializer().serializeToString(c)],{type:'image/svg+xml'}))}
async function rdSanitize(src,path,res,bcs){
 let drawn=0;
 const dir=path.includes('/')?path.slice(0,path.lastIndexOf('/')):'';
 const out=document.createElement('div'),waits=[];
 const copy=(node,into)=>{
  for(const n of [...node.childNodes]){
   if(n.nodeType===3){const t=res.strip?stripText(n.nodeValue):n.nodeValue;if(t)into.append(document.createTextNode(t));continue}
   if(n.nodeType!==1)continue;
   const tag=n.localName.toLowerCase();
   if(tag==='math'){into.append(rdMath(n));continue}
   // an equation with a stand-in for readers that can't show it: the stand-in, as before
   if(tag==='switch'){const d=[...n.children].find(x=>x.localName==='default'),k=d&&(d.textContent.trim()||d.querySelector('img,svg'))?d:n;copy(k,into);continue}
   if(tag==='svg'&&res.bytes&&rdDrawn(n)){const im=document.createElement('img'),t=[...n.children].find(x=>/^(title|desc)$/i.test(x.localName));
    im.className='drawn';im.alt=(n.getAttribute('aria-label')||(t&&t.textContent)||'').replace(/\s+/g,' ').trim();if(n.id)im.id=n.id;into.append(im);
    waits.push(rdDrawing(n,dir,res,path+'#svg'+drawn++).then(u=>{im.src=u}).catch(()=>{}));continue}
   if(RD_DROP.has(tag))continue;
   if(!RD_KEEP.has(tag)){copy(n,into);continue} // unknown wrapper: keep its contents
   let el;
   if(tag==='svg'){el=document.createElementNS('http://www.w3.org/2000/svg','svg');for(const a of ['viewBox','preserveAspectRatio','width','height'])if(n.getAttribute(a))el.setAttribute(a,n.getAttribute(a))}
   else if(tag==='image'){el=document.createElementNS('http://www.w3.org/2000/svg','image');const h=n.getAttribute('href')||n.getAttributeNS('http://www.w3.org/1999/xlink','href')||n.getAttribute('xlink:href');
    for(const a of ['width','height','x','y','preserveAspectRatio'])if(n.getAttribute(a))el.setAttribute(a,n.getAttribute(a));
    if(h&&!/^[a-z]+:/i.test(h))waits.push(res(joinPath(dir,h)).then(u=>{if(u)el.setAttribute('href',u)}))}
   else{
    // what the book's styles say this is (tidying on)
    let fl=null,mk='';
    if(bcs){fl={};const cn=(n.getAttribute('class')||'').toLowerCase();for(const c of cn.split(/\s+/))if(c&&bcs.has(c))Object.assign(fl,bcs.get(c));
     const inl=n.getAttribute('style');if(inl){const tmp=document.createElement('i');tmp.setAttribute('style',inl);Object.assign(fl,rdCssFlags(tmp.style))}
     if(/^(p|div|center|h[1-6])$/.test(tag)&&!n.getElementsByTagNameNS('*','math').length){const txt=(n.textContent||'').replace(/[\s\u00a0]+/g,' ').trim();
      const pics=n.getElementsByTagName('img'),solo=pics.length===1&&!txt;
      if(txt&&rdIsMarks(txt)||RD_SB_CLASS.test(cn)&&(!txt||rdIsMarks(txt))&&!pics.length||solo&&RD_SB_PIC.test(pics[0].getAttribute('src')||''))mk='sb';
      else if(/^(p|div)$/.test(tag)&&txt&&txt.length<=100&&!n.querySelector('p,div,table,ul,ol,img,blockquote')&&
       (fl.big||RD_HEAD_CLASS.test(cn)&&txt.length<=80||fl.c&&fl.bd&&bcs.blockN<3&&txt.length<=60))mk='head';
      if(txt)bcs.blockN=(bcs.blockN||0)+1}}
    el=document.createElement(mk==='head'?'h2':tag==='center'?'div':tag);
    if(mk==='head')el.classList.add('ph');if(mk==='sb')el.classList.add('sb');
    if(fl){if(fl.c)el.classList.add('c');if(fl.r)el.classList.add('r');if(fl.sc)el.classList.add('sc');if(fl.it&&mk!=='head')el.classList.add('it');if(fl.bd&&mk!=='head'&&!/^h[1-6]$/.test(tag))el.classList.add('bd')}
    const id=n.getAttribute('id');if(id)el.id=id;
    const et=n.getAttribute('epub:type')||n.getAttributeNS('http://www.idpf.org/2007/ops','type')||n.getAttribute('role')||'';if(et)el.dataset.et=et;
    for(const a of ['lang','dir','colspan','rowspan','title','alt','start','reversed'])if(n.getAttribute(a)!=null)el.setAttribute(a,n.getAttribute(a));
    if(!el.lang&&n.getAttribute('xml:lang'))el.lang=n.getAttribute('xml:lang');
    if(tag==='img'){const s=n.getAttribute('src');if(/^data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]/i.test(s||''))el.src=s;else if(s&&!/^[a-z]+:/i.test(s))waits.push(res(joinPath(dir,s)).then(u=>{if(u)el.src=u}));el.alt=n.getAttribute('alt')||'';el.loading='eager'}
    if(tag==='a'){const h=n.getAttribute('href');if(h&&res.strip&&stripText(h)!==h){copy(n,into);continue}
     if(h){if(/^https:\/\//i.test(h)){el.href=h;el.target='_blank';el.rel='noopener noreferrer'}
      else if(!/^[a-z]+:/i.test(h)){const [p,f]=h.split('#');el.dataset.link=(p?joinPath(dir,p):path)+'#'+(f?pctDec(f):'')}}}
    const cls=(n.getAttribute('class')||'').toLowerCase();
    if(/\b(center|centered|centre)\b/.test(cls))el.classList.add('c');if(/\b(right)\b/.test(cls))el.classList.add('r');
    if(/\b(smallcaps|small-caps|sc)\b/.test(cls))el.classList.add('sc');if(/\b(italic|ital)\b/.test(cls))el.classList.add('it');if(/\b(bold)\b/.test(cls))el.classList.add('bd');}
   // a table in a frame of its own, so one wider than the page can be moved sideways
   if(tag==='table'&&!into.closest('table')){const tw=document.createElement('div');tw.className='tw';tw.append(el);into.append(tw)}else into.append(el);
   if(tag!=='image')copy(n,el);
  }};
 if(bcs)bcs.blockN=0;
 copy(src,out);await Promise.all(waits);
 if(bcs)rdTidy(out);
 // paragraphs left empty once a phrase is removed go too
 if(res.strip)for(const el of [...out.querySelectorAll('p,div,span,a,h1,h2,h3,h4,h5,h6,li,center')].reverse())if(!el.textContent.trim()&&!el.matches('.sb,.mth')&&!el.querySelector('img,svg,.mth,br,hr,table'))el.remove();
 return out;
}
function txtBook(buf){
 let t=plainText(buf);
 t=t.replace(/\r\n?/g,'\n').replace(/^\uFEFF/,'');
 // Project Gutenberg wrappers
 const sm=t.match(/\*\*\* ?START OF (?:THE|THIS) PROJECT GUTENBERG[^\n]*\n/i),em=t.match(/\*\*\* ?END OF (?:THE|THIS) PROJECT GUTENBERG/i);
 if(sm)t=t.slice(sm.index+sm[0].length);if(em){const e=t.search(/\*\*\* ?END OF (?:THE|THIS) PROJECT GUTENBERG/i);if(e>0)t=t.slice(0,e)}
 const heads=[...t.matchAll(/^[ \t]*((?:chapter|book|part|prologue|epilogue|preface|introduction|letter)\b[^\n]{0,70}|[IVXLC]{1,7}\.?)[ \t]*$/gim)].filter(m=>/\n\s*\n\s*$/.test(t.slice(Math.max(0,m.index-4),m.index))||m.index<3);
 let parts=[];
 if(heads.length>=2){if(heads[0].index>200)parts.push({title:'Opening',text:t.slice(0,heads[0].index)});
  heads.forEach((h,i)=>parts.push({title:h[1].trim(),text:t.slice(h.index,i+1<heads.length?heads[i+1].index:t.length)}))}
 else{let i=0;while(i<t.length){let e=Math.min(t.length,i+30000);if(e<t.length){const k=t.indexOf('\n\n',e);e=k<0?t.length:k}parts.push({title:'Part '+(parts.length+1),text:t.slice(i,e)});i=e}}
 parts=parts.filter(p=>p.text.trim());if(!parts.length)parts=[{title:'Text',text:t}];
 const blankLines=/\n\s*\n/.test(t);
 return {kind:'txt',spine:parts.map((_,i)=>'t'+i),sizes:parts.map(p=>p.text.length),toc:parts.map((p,i)=>({label:p.title,s:i,frag:'',depth:0})),
  async chapter(i){const p=parts[i],div=document.createElement('div');
   // (long lines are paragraphs of their own, even when there's a blank line here and there)
   const paras=blankLines?p.text.split(/\n\s*\n/).flatMap(x=>{const L=x.split('\n').filter(l=>l.trim());return L.length>1&&L.filter(l=>l.length>100).length*2>=L.length?L:[x]}):p.text.split('\n');
   paras.forEach((x,k)=>{const s=stripText(x).replace(/\s*\n\s*/g,' ').trim();if(!s)return;const el=document.createElement(k===0&&/^(chapter|book|part|prologue|epilogue|preface|introduction|letter|[IVXLC]{1,7}\.?)\b/i.test(s)&&s.length<90?'h2':'p');el.textContent=s;div.append(el)});
   return {html:div,path:'t'+i}},
  async text(i){return parts[i].text.replace(/\s+/g,' ')},close(){}};
}

// ---- comics (CBZ) and PDFs: every page is a picture, handed out one at a time ----
// Positions still count in groups of 20 pages (s = group, f = place in it), as 1.8 saved them.
const PIC_GROUP=20;
const natCmp=(a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'});
function picGroups(n){const sp=[],sizes=[],toc=[];for(let i=0;i*PIC_GROUP<n;i++){const a=i*PIC_GROUP+1,z=Math.min(n,a+PIC_GROUP-1);sp.push('g'+i);sizes.push(z-a+1);toc.push({label:`Pages ${a}–${z}`,s:i,frag:'p'+(a-1),depth:0})}return {spine:sp,sizes,toc}}
// object URLs for pages, the least recently used let go once there are too many
function picCache(max=80){const m=new Map();return {
 get(k){if(!m.has(k))return null;const v=m.get(k);m.delete(k);m.set(k,v);return v},
 set(k,v){m.set(k,v);while(m.size>max){const [ok,ov]=m.entries().next().value;m.delete(ok);if(ov&&ov.url)setTimeout(()=>URL.revokeObjectURL(ov.url),4000)}},
 clear(){for(const v of m.values())if(v&&v.url)URL.revokeObjectURL(v.url);m.clear()}}}
const CBZ_PIECES=32*1024*1024; // comics bigger than this are read in pieces
async function cbzBook(buf){
 const z=buf&&buf.read?buf:openZip(buf,64*1024*1024*1024);
 const pages=[...z.files.keys()].filter(k=>/\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(k)&&!/(^|\/)(__MACOSX|\.)/.test(k)).sort(natCmp);
 if(!pages.length)throw new Error('This comic has no pages Storytime can show.');
 // ComicInfo.xml says when a comic is manga, read right to left
 let manga=false;const ci=[...z.files.keys()].find(k=>/(^|\/)comicinfo\.xml$/i.test(k));
 // …and which pages are double-page spreads (its Page list counts the pictures in order, from 0)
 const wideHint=new Set();
 if(ci){try{const x=xmlOf(await z.read(ci));manga=/^yesandrighttoleft$/i.test(((byLocal(x,'Manga')[0]||{}).textContent||'').trim());
  for(const p of byLocal(x,'Page'))if(/^true$/i.test(p.getAttribute('DoublePage')||'')){const n=parseInt(p.getAttribute('Image'),10);if(n>=0&&n<pages.length)wideHint.add(n)}}catch(e){}}
 const g=picGroups(pages.length),cache=picCache();
 return {kind:'pics',fmt:'cbz',pageCount:pages.length,manga,...g,
  async url(i){const c=cache.get(i);if(c)return c.url;const name=pages[i];const b=await z.read(name);if(!b)throw new Error('page');
   const u=URL.createObjectURL(new Blob([b],{type:MIME[(name.split('.').pop()||'').toLowerCase()]||'image/jpeg'}));cache.set(i,{url:u});return u},
  thumb(i){return this.url(i)},
  // a page's size from the first bytes of its picture: every page's shape is known before it's shown
  async dims(i){try{const d=picDims(await z.head(pages[i]));return d&&d.w>0&&d.h>0?d:null}catch(e){return null}},
  wideHint,
  async text(){return ''},close(){cache.clear()}};
}
// PDF.js: bundled with the desktop apps, otherwise loaded from the web the first time a PDF is opened
const PDFJS_CDN='https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/build/';
let rdPdfLib=null;
async function rdLoadPdfLib(){if(rdPdfLib)return rdPdfLib;
 const tries=[...(window.__STORYTIME_STANDALONE?[['/fonts/pdf-min.mjs','/fonts/pdf-worker.mjs']]:[]),[PDFJS_CDN+'pdf.min.mjs',PDFJS_CDN+'pdf.worker.min.mjs']];
 for(const [lib,worker] of tries){try{const m=await import(lib);m.GlobalWorkerOptions.workerSrc=new URL(worker,location.href).href;return rdPdfLib=m}catch(e){}}
 throw new Error('PDF support couldn’t be loaded. Check your internet connection and try again.')}
async function pdfBook(buf){
 const lib=await rdLoadPdfLib();let pdf;
 const root=PDFJS_CDN.replace(/build\/$/,'');
 try{pdf=await lib.getDocument({data:new Uint8Array(buf),isEvalSupported:false,cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',wasmUrl:root+'wasm/'}).promise}
 catch(e){throw new Error(e&&e.name==='PasswordException'?'This PDF is protected with a password, so it can’t be opened here.':'This PDF couldn’t be opened.')}
 const n=pdf.numPages,g=picGroups(n),cache=picCache(80),thumbs=picCache(160),sizes=new Map();
 // the book's own outline, where it has one
 try{const out=await pdf.getOutline();if(out&&out.length){const t=[];
   // (parts within parts too: many PDFs keep every chapter under the book's title)
   const walk=async(list,depth)=>{for(const o of list){if(t.length>=1000)return;
    try{const d=typeof o.dest==='string'?await pdf.getDestination(o.dest):o.dest;if(d){const idx=typeof d[0]==='number'?d[0]:await pdf.getPageIndex(d[0]);
     t.push({label:String(o.title||'').replace(/\s+/g,' ').trim().slice(0,160),s:Math.floor(idx/PIC_GROUP),frag:'p'+idx,depth})}}catch(e){}
    if(o.items&&o.items.length&&depth<6)await walk(o.items,depth+1)}};
   await walk(out,0);
   if(t.filter(x=>x.label).length>=2)g.toc=t.filter(x=>x.label)}}catch(e){}
 const render=async(i,height)=>{const pg=await pdf.getPage(i+1);const v1=pg.getViewport({scale:1});sizes.set(i,{w:v1.width*96/72,h:v1.height*96/72});
  const vp=pg.getViewport({scale:Math.max(.2,Math.min(5,height/v1.height))});
  const c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);
  await pg.render({canvas:c,canvasContext:c.getContext('2d'),viewport:vp}).promise;pg.cleanup();
  const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.9));c.width=c.height=0;return URL.createObjectURL(b)};
 const busy=new Map(),tcs=new Map(),texts=new Map(),ends=new Map();
 const once=(key,f)=>{if(busy.has(key))return busy.get(key);const p=f().finally(()=>busy.delete(key));busy.set(key,p);return p};
 return {kind:'pics',fmt:'pdf',pageCount:n,...g,
  // sharp enough to zoom into: about twice the screen's height
  async url(i){const c=cache.get(i);if(c)return c.url;return once('u'+i,async()=>{const H=Math.min(4200,Math.max(900,($('rdStage').clientHeight||900)*(devicePixelRatio||1)*2));const u=await render(i,H);cache.set(i,{url:u});return u})},
  async thumb(i){const c=thumbs.get(i);if(c)return c.url;return once('t'+i,async()=>{const u=await render(i,260);thumbs.set(i,{url:u});return u})},
  async size(i){if(sizes.has(i))return sizes.get(i);const pg=await pdf.getPage(i+1);const v=pg.getViewport({scale:1});const s={w:v.width*96/72,h:v.height*96/72};sizes.set(i,s);return s},
  // the words on each page: kept for a few pages (to lay over the pictures) and as plain text for all (to search)
  async tc(i){if(tcs.has(i))return tcs.get(i);return once('x'+i,async()=>{const pg=await pdf.getPage(i+1);const tc=await pg.getTextContent();const vp=pg.getViewport({scale:1});
   const r={tc,vp,w:vp.width,h:vp.height};tcs.set(i,r);if(tcs.size>40)tcs.delete(tcs.keys().next().value);if(!texts.has(i)){const its=tc.items.filter(x=>x.str!==undefined);texts.set(i,its.map(x=>x.str).join(''));
    // where its lines end: the words either side aren't one word
    const at=[];let n=0;for(const x of its){n+=x.str.length;if(x.hasEOL)at.push(n)}ends.set(i,at)}return r})},
  lineEnds:i=>ends.get(i)||[],
  async pageText(i){if(texts.has(i))return texts.get(i);await this.tc(i);return texts.get(i)||''},
  // scanned pages are only pictures: no words to select, search or read aloud
  async hasText(){for(let i=0;i<Math.min(n,8);i++){try{if((await this.pageText(i)).replace(/\s+/g,'').length>=10)return true}catch(e){}}return false},
  async text(){return ''},close(){cache.clear();thumbs.clear();tcs.clear();texts.clear();ends.clear();try{pdf.destroy()}catch(e){}}};
}

// ---- the reader window ----
const RD={open:false,id:null,doc:null,s:0,page:0,pages:1,f:0,host:null,root:null,flow:null,cw:0,gap:0,step:0,dbl:false,scroll:false,chText:'',chLen:0,
 turnedAt:0,saveT:0,lastSaved:null,chrome:true,speaking:false,speakQ:[],busy:false,panel:'',trail:[],anchor:null,landed:null,peek:false,turns:0};
function rdEl(){return $('reader')}
function rdBook(){return RD.id&&books.get(RD.id)}
async function openReader(id,heard){
 const b=books.get(id);if(!b||!b.file){toast('Attach an EPUB, PDF, comic or text file to this book to read it here.');return}
 if(b.file.type==='audio'){openAudio(id);return}
 if(AU.open&&!audEl().paused)audEl().pause(); // (the audiobook in the bar waits while you read)
 rdLoadFonts();rdVoices();if(RS.font==='dyslexic')rdLoadOD();RD.id=id;RD.heard=null;$('rdListen').hidden=!twinOf(id);RD.open=true;RD.panel='';RD.trail=[];RD.landed=null;RD.peek=false;RD.turns=0;rdBackDraw();RD.actMs=0;RD.sess=null;RD.tickAt=Date.now();RD.lastAct=Date.now();RD.auto=false;$('rdAuto').hidden=true;$('rdKeys').hidden=true;rdWake();
 rdEl().hidden=false;document.body.classList.add('reading');
 $('rdTitle').textContent=b.title;$('rdSub').textContent=b.author||'';
 $('rdStage').innerHTML='<div class="rdload">Opening the book…</div>';rdApplyTheme();rdShowChrome(true);rdFullSync();
 // nothing of the last book is left to be saved as this one's, and a book closed (or changed for another) while it
 // was still loading goes no further
 if(RD.doc&&RD.doc.close)RD.doc.close();cvClose();RD.doc=RD.flow=RD.root=RD.view=null;RD.busy=false;RD.pendF=null;RD.chText='';RD.chLen=0;RD.total=0;
 const tok=RD.openTok=(RD.openTok||0)+1,gone=()=>RD.openTok!==tok||!RD.open;let doc=null;
 const left=()=>{if(!gone())return false;if(doc&&doc.close)doc.close();return true};
 try{
  // a big comic is read page by page from the file, not loaded whole first
  let buf=null;
  if(b.file.type==='cbz'&&Math.max(b.file.size||0,b.file.alt||0)>(window.__cbzPieces||CBZ_PIECES))try{buf=await openZipFile(await keptBlob(b.file.id)||await rangeOpen('/_blob/'+b.file.id))}catch(e){buf=null}
  if(!buf)buf=await bookFileBytes(b.file);
  if(gone())return;
  doc=b.file.type==='epub'?await epubBook(buf):b.file.type==='cbz'?await cbzBook(buf):b.file.type==='pdf'?await pdfBook(buf):txtBook(buf);
 }catch(e){if(gone())return;$('rdStage').innerHTML=`<div class="rdload"><div>${esc(e&&e.message||'This book couldn’t be opened.')}<br><button type="button" class="lnk" id="rdErrCopy">Copy details</button></div></div>`;
  const rep=errReport('Opening a book in the reader',[`${b.file.name} (${b.file.type}, ${(b.file.size/1048576).toFixed(2)} MB)`,errText(e)]);
  $('rdErrCopy').onclick=async()=>{try{await navigator.clipboard.writeText(rep);toast('Details copied. Paste them into More → Report a problem.')}catch(err){
   // copying isn't allowed here: the details themselves, ready to copy by hand (a browser's own box doesn't open inside Claude)
   const t=document.createElement('textarea');t.readOnly=true;t.rows=6;t.style.cssText='display:block;width:min(90vw,460px);margin:10px auto 0';t.value=rep;t.setAttribute('aria-label',I18N.t('Copy details'));$('rdErrCopy').replaceWith(t);t.focus();t.select()}};return}
 if(left())return;
 if(doc.guessToc&&doc.toc.length<Math.min(4,Math.ceil(doc.spine.length/2))){try{const g=await doc.guessToc();if(g.length>doc.toc.length)doc.toc=g}catch(e){}}
 if(doc.fmt==='pdf')try{doc.textOK=await doc.hasText()}catch(e){}
 if(left())return;RD.doc=doc;
 rdEl().classList.toggle('pics',RD.doc.kind==='pics');rdEl().classList.remove('pdftext');
 // a PDF with words: known before the first page is drawn (its pages aren't trimmed, so the words stay on them)
 if(doc.fmt==='pdf')rdEl().classList.toggle('pdftext',!!doc.textOK);
 RD.total=RD.doc.sizes.reduce((a,c)=>a+c,0);RD.cum=[];let c=0;for(const x of RD.doc.sizes){RD.cum.push(c);c+=x}
 // start where you left off: saved place, else the progress you'd logged
 let s=0,f=0;const p=cleanPos(b.pos);
 if(p&&p.s<RD.doc.spine.length){s=p.s;f=p.f}
 else if(pct(b)>0&&pct(b)<100){[s,f]=rdFromOverall(pct(b)/100)}
 if(heard)[s,f]=swPlace(heard);
 // (until its chapter is on the screen, the place is the one it was opened at)
 RD.s=s;RD.f=f;RD.page=0;RD.pages=1;RD.lastSaved=JSON.stringify({s,f:Math.round(f*1e4)/1e4});
 await rdLoadChapter(s,{f});if(gone())return;if(heard)swShow(f);
 RD.lastSaved=JSON.stringify({s:RD.s,f:Math.round(RD.f*1e4)/1e4});RD.offerKey='';RD.p0=Math.round(rdOverall()*1000)/10;
 setTimeout(()=>$('rdStage').focus(),50);
}
function rdFromOverall(x){const t=x*RD.total;let s=0;for(let i=0;i<RD.cum.length;i++)if(RD.cum[i]<=t)s=i;return [s,Math.max(0,Math.min(0.999,(t-RD.cum[s])/(RD.doc.sizes[s]||1)))]}
const rdOverall=()=>RD.total?Math.min(1,(RD.cum[RD.s]+RD.f*RD.doc.sizes[RD.s])/RD.total):0;
// closing a book: how today has gone, in one line
function readingToday(){const t=today(),act=activity();let mins=0,pages=0;
 for(const b of books.values()){mins+=minsOn(b,t,t);
  const log=(b.log||[]).filter(x=>x.d<=t).sort((x,y)=>x.d.localeCompare(y.d)),i=log.findIndex(x=>x.d===t);
  if(i>=0&&b.pages){const before=i>0?log[i-1].p:0;pages+=Math.max(0,Math.round((log[i].p-before)/100*b.pages))}}
 let streak=0;const c=new Date();if(!act[ymd(c)])c.setDate(c.getDate()-1);
 while(act[ymd(c)]&&Object.keys(act[ymd(c)]).some(id=>books.has(id))){streak++;c.setDate(c.getDate()-1)}
 return {mins:Math.round(mins),pages,streak}}
function rdDaySummary(){if(!RS.log)return;const r=readingToday();if(r.mins<1&&!r.pages)return;
 // each piece translated on its own, then the sentence around them
 const parts=[r.mins>=1?I18N.t(`${hm(r.mins)} of reading`):'',r.pages?I18N.t(r.pages===1?'1 page':`${r.pages} pages`):'',r.streak>1?I18N.t(`a ${r.streak}-day streak`):''].filter(Boolean);
 toast(I18N.t(`Today: ${parts.join(' · ')}.`))}
function closeReader(){
 if(!RD.open)return;clearTimeout(rdRelayT);rdSpeakStop();rdAutoStop();rdTick();rdLogTime();rdWakeOff();rdSavePos(true);RD.open=false;RD.openTok=(RD.openTok||0)+1;$('rdKeys').hidden=true;rdEl().classList.remove('pics','pdftext');
 rdEl().hidden=true;document.body.classList.remove('reading');$('rdStage').innerHTML='';cvClose();
 if(RD.doc&&RD.doc.close)RD.doc.close();RD.doc=null;setTimeout(()=>{if(!RD.open)rdDaySummary()},900);
 RD.barsOff=false;rdFullSync();try{if(document.fullscreenElement)document.exitFullscreen()}catch(e){}
 renderHeld=false;render();
}
function rdCSS(){
 const th=RS.theme==='match'?null:RD_THEMES[RS.theme];
 const font=RD_FONTS[RS.font]?RD_FONTS[RS.font][1]:RD_FONTS.literata[1];
 return `:host{all:initial;display:block;position:absolute;inset:0;overflow:hidden;contain:strict}
 .view{position:absolute;inset:0;overflow:hidden}
 .flow{box-sizing:border-box;font-family:${font};${RS.font==='dyslexic'?'word-spacing:.08em;':''}font-size:${RS.size}px;line-height:${RS.lh};color:var(--rd-ink);text-align:${RS.align==='left'?'start':RS.align};
  hyphens:${RS.hyph?'auto':'manual'};-webkit-hyphens:${RS.hyph?'auto':'manual'};overflow-wrap:break-word;widows:2;orphans:2;font-kerning:normal;font-variant-ligatures:common-ligatures;text-rendering:optimizeLegibility}
 .paged .flow{position:absolute;top:var(--pt);left:var(--px);height:var(--ph);width:var(--pw);column-width:var(--cw);column-gap:var(--gap);column-fill:auto;transition:transform .28s ease}
 .scroll{overflow-y:auto;scroll-behavior:smooth}.scroll .flow{max-width:min(42em,calc(100% - 2*var(--px)));margin:0 auto;padding:var(--pt) 0 1em}
 .paged .chnav{display:none}.chnav{text-align:center;padding-bottom:1em;margin-bottom:32vh}
 .chnav button{font:600 15px "Inter Tight",system-ui,sans-serif;color:var(--rd-ink);background:none;border:1px solid var(--rd-line);border-radius:10px;padding:12px 20px;cursor:pointer}.chnav button:hover{background:var(--rd-line)}.chnav button:focus-visible{outline:2px solid var(--rd-acc);outline-offset:2px}
 @media(prefers-reduced-motion:reduce){.paged .flow{transition:none}.scroll{scroll-behavior:auto}}
 p{margin:0}${RS.indent?'p+p{text-indent:1.5em}':'p{margin:0 0 .85em}'}
 h1,h2,h3,h4,h5,h6{line-height:1.25;text-align:start;hyphens:manual;break-after:avoid;font-weight:600;margin:1.2em 0 .7em;text-indent:0}
 h1{font-size:1.6em}h2{font-size:1.35em}h3{font-size:1.15em}h4,h5,h6{font-size:1em}
 h1+p,h2+p,h3+p,h4+p,hr+p,.c+p,blockquote+p,figure+p{text-indent:0}
 blockquote{margin:1em 1.4em;font-style:italic}pre{white-space:pre-wrap;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.85em}
 ul,ol{padding-inline-start:1.4em;margin:.6em 0}li{margin:.2em 0}
 img,svg{max-width:100%;max-height:calc(var(--ph) - 2em);height:auto;width:auto;object-fit:contain;display:block;margin:.8em auto;break-inside:avoid}
 figure{margin:1em 0;break-inside:avoid}figcaption{font-size:.85em;text-align:center;color:var(--rd-mut)}
 table{border-collapse:collapse;font-size:.9em;margin:1em 0}td,th{border:1px solid var(--rd-line);padding:.3em .5em}
 .tw.wide{overflow:auto;max-height:calc(var(--ph) - 2em);overscroll-behavior-x:contain;break-inside:avoid;margin:1em 0}.tw.wide table{margin:0}
 .tw:focus-visible,.mth:focus-visible{outline:2px solid var(--rd-acc);outline-offset:2px}
 .mth{text-indent:0;hyphens:manual;-webkit-hyphens:manual}.mth.blk{display:block;text-align:center;margin:.8em 0;padding:.1em 0;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;break-inside:avoid}
 img.drawn{background:var(--rd-draw,none);border-radius:4px}
 hr{border:0;text-align:center;margin:1.4em 0;break-after:avoid}hr::after{content:"⁂";color:var(--rd-mut)}
 .sb{font-size:0;line-height:0;text-align:center;text-indent:0;margin:1.4em 0;break-after:avoid;color:transparent}.sb *{display:none}.sb::after{content:"⁂";font-size:${RS.size}px;line-height:1.6;color:var(--rd-mut);display:inline-block}
 .sb+p,.sb+div,.ph+p,.ph+div,.ni{text-indent:0}.gap{display:none}
 h2.ph{font-size:1.35em;margin:1.4em 0 1em}h2.ph:first-child{margin-top:.4em}
 a{color:var(--rd-acc);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px;cursor:pointer}
 sup,sub{line-height:0}.c{text-align:center;text-indent:0}.r{text-align:right}.sc{font-variant:small-caps}.it{font-style:italic}.bd{font-weight:600}
 aside.fnh{display:none}[data-et*=footnotes],[data-et*=endnotes],[data-et*=rearnotes]{font-size:.85em;color:var(--rd-mut)}
 mark{background:none;color:inherit}mark.hl{border-radius:2px;cursor:pointer;padding:0 .04em}
 ${Object.entries(HL_COLORS).map(([k,[,c]])=>`mark.hl.${k}{background:${c}}`).join('')}
 mark.hl.note{text-decoration:underline dotted var(--rd-mut) 1.5px;text-underline-offset:3px}
 mark.find{background:rgba(255,170,0,.55);border-radius:2px}
 .speaking{background:color-mix(in srgb,var(--rd-acc) 16%,transparent);border-radius:4px}
 ::highlight(rd-word){background-color:color-mix(in srgb,var(--rd-acc) 42%,transparent);color:inherit}
 .pics .pg{break-before:column;break-inside:avoid;height:var(--ph);display:flex;align-items:center;justify-content:center;overflow:hidden}
 .scroll .pics .pg{height:auto;min-height:40vh;margin:0 0 12px}
 .pics .pg img{height:100%;width:auto;max-width:100%;max-height:100%;margin:0;object-fit:contain;display:block;background:color-mix(in srgb,var(--rd-ink) 5%,transparent)}
 .scroll .pics .pg img{height:auto;width:100%;max-height:none}
 .pics .pg img[src]{background:none}
 ::selection{background:color-mix(in srgb,var(--rd-acc) 30%,transparent)}`;
}
function rdApplyTheme(){
 const el=rdEl(),th=RD_THEMES[RS.theme];
 if(RS.theme==='match'){for(const k of ['bg','ink','mut','acc'])el.style.removeProperty('--rd-'+k);el.dataset.rdt='match'}
 else{el.style.setProperty('--rd-bg',th[1]);el.style.setProperty('--rd-ink',th[2]);el.style.setProperty('--rd-mut',th[3]);el.style.setProperty('--rd-acc',th[4]);el.dataset.rdt=RS.theme}
 el.style.setProperty('--rd-dim',String(1-(RS.bright||100)/100));
 // drawings are mostly black lines: on a dark page they get white paper of their own
 const bg=getComputedStyle(el).backgroundColor,c=(bg.match(/[\d.]+/g)||[255,255,255]).slice(0,3).map(x=>Number(x)*(/^color\(/.test(bg)?255:1));
 el.style.setProperty('--rd-draw',(c[0]*3+c[1]*6+c[2])/10<128?'#fff':'none');
}
function rdLayoutMode(){const w=$('rdStage').clientWidth,h=$('rdStage').clientHeight;
 if(RS.layout==='scroll')return 'scroll';if(RS.layout==='double')return w>=640?'double':'single';if(RS.layout==='single')return 'single';
 return w>=1000&&w/h>1.2?'double':'single'}
// a chapter, or a line saying it's damaged: one broken file doesn't stop the rest of the book
async function rdChapter(doc,s){try{return await doc.chapter(s)}catch(e){const html=document.createElement('div'),p=document.createElement('p');p.textContent=I18N.t('This part of the book is damaged and can’t be shown.');html.append(p);return {html,path:doc.spine[s],bad:true}}}
async function rdLoadChapter(s,{f=0,last=false,frag='',off=null}={}){
 if(!RD.doc)return;s=Math.max(0,Math.min(RD.doc.spine.length-1,s));
 // comics and PDFs: their own viewer, at the page this place points to
 if(RD.doc.kind==='pics'){const n=RD.doc.sizes[s]||1,i=frag&&/^p\d+$/.test(frag)?Number(frag.slice(1)):s*PIC_GROUP+(last?n-1:Math.min(n-1,Math.round(f*n)));
  if(!RD.cv)cvOpen(i);else cvGo(i);RD.view=RD.cv.el;rdUpdateChrome();return}
 RD.busy=true;RD.relayLater=false;
 // a newer load, or the reader closing, makes this one stop where it is
 const doc=RD.doc,tok=RD.loadTok=(RD.loadTok||0)+1,stale=()=>RD.doc!==doc||RD.loadTok!==tok||!RD.open;
 const ch=await rdChapter(doc,s);if(stale())return void(RD.loadTok===tok&&(RD.busy=false));RD.s=s;RD.path=ch.path;
 const stage=$('rdStage');stage.innerHTML='';
 const host=document.createElement('div');host.className='rdhost';stage.append(host);
 const root=host.attachShadow({mode:'open'});
 const st=document.createElement('style');st.textContent=rdCSS();root.append(st);
 const view=document.createElement('div');view.className='view';root.append(view);
 const flow=document.createElement('div');flow.className='flow';flow.append(ch.html);view.append(flow);rdTocOffsets(s,ch.html);
 // footnotes kept beside the text open from their number, so they're not shown there; a page of notes shows them all
 {const to=new Set([...flow.querySelectorAll('a[data-link]')].filter(a=>!a.closest('aside')).map(a=>a.dataset.link));
  for(const el of flow.querySelectorAll('aside[data-et*=note]'))if([el,...el.querySelectorAll('[id]')].some(x=>x.id&&to.has(ch.path+'#'+x.id)))el.classList.add('fnh')}
 // scroll layout: on to the next chapter from the end of this one
 const nav=document.createElement('div');nav.className='chnav';if(s<doc.spine.length-1){const nb=document.createElement('button');nb.type='button';nb.textContent=I18N.t('Next chapter');nb.onclick=e=>{e.stopPropagation();rdMoved();rdLoadChapter(RD.s+1)};nav.append(nb)}view.append(nav);
 RD.host=host;RD.root=root;RD.view=view;RD.flow=flow;
 RD.chText=flow.textContent;RD.chLen=RD.chText.length;
 rdPaintHighlights();
 root.addEventListener('click',rdClickInBook);
 view.addEventListener('scroll',()=>{if(RD.scroll){RD.f=view.scrollHeight>view.clientHeight?Math.min(.999,view.scrollTop/(view.scrollHeight-view.clientHeight+1)):0;rdAfterMove(true)}},{passive:true});
 await rdLayout();if(stale())return void(RD.loadTok===tok&&(RD.busy=false));
 // wait for images so pages are measured right
 const imgs=[...flow.querySelectorAll('img')];if(imgs.length)await Promise.race([Promise.all(imgs.map(i=>i.complete?0:new Promise(r=>{i.onload=i.onerror=r}))),new Promise(r=>setTimeout(r,2500))]);
 if(stale())return void(RD.loadTok===tok&&(RD.busy=false));await rdLayout();if(stale())return void(RD.loadTok===tok&&(RD.busy=false));
 if(off!=null)rdGoOffset(off);else if(frag)rdGoFrag(frag);else if(last)rdGoEnd(true);else rdGo(Math.round(f*RD.pages),true,f);
 RD.busy=false;rdUpdateChrome();
 if(RD.relayLater){RD.relayLater=false;rdRelayout()}
}
async function rdLayout(){
 if(!RD.flow)return;const stage=$('rdStage'),W=stage.clientWidth,H=stage.clientHeight;
 const mode=rdLayoutMode();RD.scroll=mode==='scroll';RD.dbl=mode==='double';
 let px=Math.round(Math.max(16,W*(RS.margin/100)*(RD.dbl?.6:1)));const pt=Math.max(28,Math.round(H*.06));
 // keep lines a comfortable length on wide screens
 const maxLine=Math.round(RS.size*(RD.dbl?34:38)*(RD.dbl?2:1)*(1.25-RS.margin/40)+(RD.dbl?Math.max(48,px):0));
 if(!RD.scroll&&W-2*px>maxLine)px=Math.round((W-maxLine)/2);
 const pw=W-2*px,ph=H-2*pt;
 RD.view.className='view '+(RD.scroll?'scroll':'paged');
 const gap=RD.dbl?Math.max(48,px):2*px;
 const cw=RD.dbl?Math.floor((pw-gap)/2):pw;
 RD.cw=cw;RD.gap=gap;RD.step=RD.dbl?pw+gap:cw+gap;
 const hs=RD.host.style;hs.setProperty('--px',px+'px');hs.setProperty('--pt',pt+'px');hs.setProperty('--pw',pw+'px');hs.setProperty('--ph',ph+'px');hs.setProperty('--cw',cw+'px');hs.setProperty('--gap',gap+'px');
 $('rdSpine').hidden=!RD.dbl;
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 for(const t of RD.flow.querySelectorAll('.tw,.mth.blk')){const w=t.classList.contains('tw')?t.firstElementChild.offsetWidth>t.clientWidth+1:t.scrollWidth>t.clientWidth+1;
  t.classList.toggle('wide',w);if(w)t.tabIndex=0;else t.removeAttribute('tabindex')}
 RD.tocPg=null; // (where each part begins is worked out again)
 if(RD.scroll){RD.pages=1;return}
 const end=document.createElement('span');RD.flow.append(end);
 const fr=RD.flow.getBoundingClientRect(),er=end.getBoundingClientRect();end.remove();
 const cols=Math.max(1,Math.floor((er.left-fr.left+1)/(cw+gap))+1);
 RD.cols=cols;RD.pages=Math.max(1,RD.dbl?Math.ceil(cols/2):cols);
}
function rdGo(page,instant,f){
 if(RD.cv){cvGo(RD.s*PIC_GROUP+(f!=null?Math.min(RD.pages-1,Math.round(f*RD.pages)):Math.max(0,Math.min(RD.pages-1,page))));return}
 if(!RD.flow||!RD.view)return; // the book is still opening: no page to move yet
 if(RD.scroll){const v=RD.view;v.style.scrollBehavior=instant?'auto':'';const ff=f!=null?f:(page/(RD.pages||1));v.scrollTop=ff*(v.scrollHeight-v.clientHeight);RD.f=ff;v.style.scrollBehavior='';rdAfterMove(true);return}
 // a place to go back to (f) while the pages can't be counted yet (the window still opening, or hidden):
 // it's kept as it is, and gone to once they can be, rather than rounded down to the chapter's start
 // (which was then saved over a place another device had reached)
 if(f!=null&&f>0&&RD.pages<=1){RD.pendF=f;RD.page=0;RD.f=f;rdAfterMove(false);return}
 RD.pendF=null;
 RD.page=Math.max(0,Math.min(RD.pages-1,page));
 RD.flow.style.transition=instant?'none':'';RD.flow.style.transform=`translateX(${-RD.page*RD.step}px)`;
 if(instant)requestAnimationFrame(()=>{if(RD.flow)RD.flow.style.transition=''});
 RD.f=RD.pages>1?RD.page/RD.pages:0;rdAfterMove(!instant);
}
// scroll layout: the end of the chapter is where its last line and the button after it can be seen
const rdScrollMax=()=>{const v=RD.view,n=v.querySelector('.chnav');return Math.max(0,Math.min(v.scrollHeight-v.clientHeight,n.offsetTop+n.offsetHeight-v.clientHeight))};
function rdGoEnd(instant){if(RD.cv||!RD.scroll||!RD.view){rdGo(RD.pages-1,instant);return}
 const v=RD.view;if(instant)v.style.scrollBehavior='auto';v.scrollTop=rdScrollMax();v.style.scrollBehavior='';
 if(instant){RD.f=Math.min(.999,v.scrollTop/(v.scrollHeight-v.clientHeight+1));rdAfterMove(true)}}
function rdAfterMove(user){
 if(!RD.doc||!RD.open)return;
 // reading speed: learn it from how long each page stays open
 const now=Date.now();
 if(user&&RD.turnedAt&&!RD.scroll){const dt=(now-RD.turnedAt)/1000,words=RD.chLen/5.8/(RD.pages||1)*(RD.dbl?1:1);
  if(dt>4&&dt<240&&words>40){const w=words/(dt/60);if(w>60&&w<1200){RS.wpm=Math.round(RS.wpm*.85+w*.15);try{localStorage.setItem(LS+'-reader',JSON.stringify(RS))}catch(e){}}}}
 RD.turnedAt=now;if(user&&RD.auto)RD.autoPageAt=performance.now();rdUpdateChrome();clearTimeout(RD.saveT);RD.saveT=setTimeout(()=>rdSavePos(),2500);
 if(RD.cv){if(cvAtEnd()&&!RD.scroll)rdEndReached();else if(!RD.scroll)$('rdEnd').hidden=true}
 else if(RD.page>=RD.pages-1&&RD.s>=RD.doc.spine.length-1&&!RD.scroll&&!RD.peek)rdEndReached();else $('rdEnd').hidden=true;
}
async function rdNext(){rdMoved();if(RD.cv){cvNext();return}if(RD.busy||!RD.doc)return;
 if(RD.scroll){const v=RD.view;if(v.scrollTop>=rdScrollMax()-4){if(RD.s<RD.doc.spine.length-1)await rdLoadChapter(RD.s+1);else rdEndReached()}else v.scrollTop+=v.clientHeight*.9;return}
 if(RD.page<RD.pages-1)rdGo(RD.page+1);else if(RD.s<RD.doc.spine.length-1)await rdLoadChapter(RD.s+1);else rdEndReached()}
async function rdPrev(){rdMoved();if(RD.cv){cvPrev();return}if(RD.busy||!RD.doc)return;
 if(RD.scroll){const v=RD.view;if(v.scrollTop<=2){if(RD.s>0)await rdLoadChapter(RD.s-1,{last:true})}else v.scrollTop-=v.clientHeight*.9;return}
 if(RD.page>0)rdGo(RD.page-1);else if(RD.s>0)await rdLoadChapter(RD.s-1,{last:true})}
function rdEndReached(){const b=rdBook();$('rdEnd').hidden=false;$('rdEndDone').hidden=!canEdit||!b||b.status==='read';
 // the next book in the series, ready to open when you have its file
 const nx=nextInSeries(RD.id),nb=$('rdEndNext');nb.hidden=!nx;
 if(nx){nb.dataset.id=nx[0];nb.textContent=nx[1].file?`Next: ${nx[1].title}`:`Next in the series: ${nx[1].title}`}
 const on=!!(RD.cv&&RD.doc.fmt==='cbz'&&RS.cnext!==false&&nx&&nx[1].file&&nx[1].file.type==='cbz');$('rdEndOn').hidden=!on;
 if(on)$('rdEndOn').textContent=`Turn the page again to go on to ${serLabel(nx[1])||nx[1].title}.`}
// comics without their own contents list open on the page pictures
const rdTocTab=()=>RD.doc&&RD.doc.kind==='pics'&&RD.doc.fmt==='cbz'?'pages':'toc';
// where the place in the chapter is, as a character offset (for search, highlights, read aloud)
function rdRangeAt(off,len=0){const w=document.createTreeWalker(RD.flow,NodeFilter.SHOW_TEXT);let n,last=null,acc=0,r=document.createRange(),started=false;
 while((n=w.nextNode())){const L=n.nodeValue.length;last=n;if(!started&&acc+L>off){r.setStart(n,Math.max(0,off-acc));started=true;if(!len){r.collapse(true);return r}}
  if(started&&acc+L>=off+len){r.setEnd(n,Math.max(0,off+len-acc));return r}acc+=L}
 // (the very end of the chapter)
 if(!started&&last&&off<=acc){r.setStart(last,last.nodeValue.length);r.collapse(true);return r}
 return started?r:null}
function rdPageOfRect(rect){const fr=RD.flow.getBoundingClientRect();const col=Math.floor((rect.left-fr.left+2)/(RD.cw+RD.gap));return RD.dbl?Math.floor(col/2):col}
function rdGoOffset(off){const r=rdRangeAt(off);if(!r){rdGo(0,true);return}
 if(RD.scroll){const rc=r.getBoundingClientRect(),vr=RD.view.getBoundingClientRect();RD.view.scrollTop+=rc.top-vr.top-RD.view.clientHeight*.3;rdAfterMove(false);return}
 const rects=r.getClientRects();rdGo(rdPageOfRect(rects[0]||r.getBoundingClientRect()),true)}
function rdGoFrag(frag){let el=null;try{el=RD.root.getElementById(frag)}catch(e){}if(!el){rdGo(0,true);return}
 if(RD.scroll){el.scrollIntoView();rdAfterMove(false);return}
 rdGo(rdPageOfRect(el.getBoundingClientRect()),true)}
// first character showing on this page
function rdPageStartOffset(){
 if(!RD.flow)return 0;const w=document.createTreeWalker(RD.flow,NodeFilter.SHOW_TEXT);let n,acc=0;const vr=$('rdStage').getBoundingClientRect();
 while((n=w.nextNode())){if(n.nodeValue.trim()){const r=document.createRange();r.selectNodeContents(n);const rs=[...r.getClientRects()];
   if(rs.some(x=>x.width&&x.right>vr.left+4&&x.left<vr.right-4&&x.bottom>vr.top+4&&x.top<vr.bottom-4)){
    // walk into the node to find the first visible character
    let lo=0,hi=n.nodeValue.length;while(lo<hi){const mid=(lo+hi)>>1;const rr=document.createRange();rr.setStart(n,mid);rr.setEnd(n,Math.min(n.nodeValue.length,mid+1));const q=rr.getClientRects()[0];
     if(q&&(q.right<vr.left+4||q.bottom<vr.top+4))lo=mid+1;else hi=mid}
    return acc+lo}}
  acc+=n.nodeValue.length}
 return 0}
function rdPageText(){const o=rdPageStartOffset();return RD.chText.slice(o,o+400).replace(/\s+/g,' ').trim()}

// ---- top and bottom bars ----
function rdShowChrome(v){RD.chrome=v;rdEl().classList.toggle('bare',!v);clearTimeout(rdBarsT);if(v&&RD.full)rdBarsT=setTimeout(rdBarsRest,3000)}
// full screen: only the page. The bars lie over it when asked for, and go again once they're not being used
let rdBarsT=0,rdMouseY=-1;
const rdWinMq=window.matchMedia?matchMedia('(display-mode: fullscreen)'):null;
const rdBoxOpen=()=>!!RD.panel||['rdSet','rdPop','rdKeys'].some(i=>!$(i).hidden);
function rdBarsBusy(){return rdBoxOpen()||[...rdEl().querySelectorAll('.rdbar')].some(b=>{const r=b.getBoundingClientRect();return b.querySelector(':focus-visible')||rdMouseY>=r.top&&rdMouseY<=r.bottom})}
function rdBarsRest(){if(!RD.open||!RD.full)return;if(rdBarsBusy())rdBarsT=setTimeout(rdBarsRest,1000);else rdShowChrome(false)}
// full by the reader's own button, by the whole window (F11, the Desktop app's menu), or, where a browser has
// no full screen (iPhone, inside Claude), by only clearing the bars away
function rdFullSync(){
 const win=!!(RD.deskFull||rdWinMq&&rdWinMq.matches);if(!win)RD.winOff=false;
 const full=RD.open&&(!!document.fullscreenElement||!!RD.barsOff||win&&!RD.winOff);
 if(full===!!RD.full)return;RD.full=full;rdEl().classList.toggle('full',full);$('rdFull').setAttribute('aria-pressed',String(full));
 rdShowChrome(!full||rdBoxOpen());
 if(full)try{if(!localStorage.getItem(LS+'-fullhint')){localStorage.setItem(LS+'-fullhint','1');toast('Tap the middle of the page, or move the mouse to its top or bottom edge, to bring back the bars.')}}catch(e){}}
async function rdFullToggle(){
 if(RD.full){RD.barsOff=false;RD.winOff=true;if(document.fullscreenElement)try{await document.exitFullscreen()}catch(e){}}
 else if(RD.winOff)RD.winOff=false;
 // the whole page goes full screen, not just the reader, so messages and dialogs still show over the book
 else try{await document.documentElement.requestFullscreen()}catch(e){RD.barsOff=true}
 rdFullSync()}
document.addEventListener('fullscreenchange',rdFullSync);
if(rdWinMq&&rdWinMq.addEventListener)rdWinMq.addEventListener('change',rdFullSync);
window.__winFull=v=>{RD.deskFull=!!v;rdFullSync()}; // the Desktop app says when its window is full screen
// the part of the contents a place is in: the last one that begins at or before it. Many books keep several chapters
// in one file, so where each begins inside its file counts too (o: how many letters in)
function rdTocOffsets(s,html){const ts=RD.doc?RD.doc.toc.filter(t=>t.s===s&&t.frag&&t.o==null):[];if(!ts.length)return;const r=document.createRange();
 for(const t of ts){let el=null;try{el=html.querySelector('#'+CSS.escape(t.frag))}catch(e){}t.o=0;if(el){r.setStart(html,0);r.setEndBefore(el);t.o=r.toString().length}}}
const rdPicOf=t=>/^p\d+$/.test(t.frag)?+t.frag.slice(1):t.s*PIC_GROUP;
function rdTocLast(before){let k=-1,ks=-1,ko=-1;RD.doc.toc.forEach((t,i)=>{const [s,o]=before(t,i)||[-1,0];if(s<0)return;if(s>ks||s===ks&&o>=ko){k=i;ks=s;ko=o}});return k}
const rdTocAt=(s,o,pg)=>pg!=null?rdTocLast(t=>rdPicOf(t)<=pg?[rdPicOf(t),0]:null):rdTocLast(t=>t.s<s||t.s===s&&(t.o||0)<=o?[t.s,t.o||0]:null);
function rdTocNow(){if(!RD.doc)return -1;if(RD.cv)return rdTocAt(0,0,RD.cv.i);
 if(!RD.tocPg&&RD.flow){RD.tocPg=new Map();const base=RD.scroll?RD.view.getBoundingClientRect().top-RD.view.scrollTop:0;
  RD.doc.toc.forEach((t,i)=>{if(t.s!==RD.s||!t.frag)return;let el=null;try{el=RD.root.getElementById(t.frag)}catch(e){}if(el){const r=el.getBoundingClientRect();if(r.width||r.height)RD.tocPg.set(i,RD.scroll?r.top-base:rdPageOfRect(r))}})}
 const here=RD.scroll?RD.view?RD.view.scrollTop+RD.view.clientHeight*.35:0:RD.page,at=i=>RD.tocPg&&RD.tocPg.get(i)||0;
 const k=rdTocLast((t,i)=>t.s<RD.s||t.s===RD.s&&at(i)<=here?[t.s,at(i)]:null);
 return k>=0?k:RD.doc.toc.findIndex(t=>t.s===RD.s)}
function rdChapterLabel(){const k=rdTocNow();return k>=0?RD.doc.toc[k].label:''}
function rdUpdateChrome(){
 if(!RD.doc)return;const b=rdBook();const ov=rdOverall();
 $('rdChap').textContent=RD.cv&&RD.doc.fmt==='cbz'?'':rdChapterLabel();
 {const pn=RD.cv&&RD.cv.pi!=null&&cvPanelOn();$('rdPanelInfo').hidden=!pn;$('rdPanelInfo').textContent=pn?`Panel ${RD.cv.pi+1} of ${RD.cv.pn}`:''}
 $('rdPanels').hidden=!(RD.cv&&RD.cv.mode!=='strip');$('rdPanels').setAttribute('aria-pressed',String(!!RS.cpanel));
 const left=RD.scroll?null:RD.pages-RD.page-1;
 const wordsLeftCh=RD.chLen/5.8*(1-RD.f);const minCh=Math.ceil(wordsLeftCh/(RS.wpm||250));
 const charsPerByte=RD.chLen/(RD.doc.sizes[RD.s]||1);const wordsLeftBook=(RD.total*(1-ov))*charsPerByte/5.8;const minBook=Math.ceil(wordsLeftBook/(RS.wpm||250));
 const fmt=m=>m<60?`${m} min`:`${Math.floor(m/60)} h ${m%60?m%60+' min':''}`.trim();
 if(RD.cv){const N=RD.doc.pageCount,v=RD.cv.mode==='strip'?[RD.cv.i]:(RD.cv.views[RD.cv.v]||[RD.cv.i]),a=Math.min(...v)+1,z=Math.max(...v)+1;
  $('rdPageInfo').textContent=z>a?`Pages ${a}–${z} of ${N}`:`Page ${a} of ${N}`;$('rdTime').textContent=''}
 else{
 $('rdPageInfo').textContent=RD.scroll?`${Math.round(RD.f*100)}% of chapter`:(RD.dbl?`Pages ${RD.page*2+1}–${Math.min(RD.cols,RD.page*2+2)} of ${RD.cols}`:`Page ${RD.page+1} of ${RD.pages}`)+' in chapter';
 $('rdTime').textContent=`${minCh<=1?'Less than a minute':fmt(minCh)} left in chapter · ${fmt(minBook)} in book`}
 $('rdPct').textContent=Math.round(ov*100)+'%';
 const sl=$('rdSlider');if(document.activeElement!==sl)sl.value=Math.round(ov*1000);
 $('rdPrevBtn').disabled=RD.cv?(RD.cv.mode==='strip'?RD.cv.el.scrollTop<=2:RD.cv.v===0):RD.s===0&&(RD.page===0||RD.scroll&&RD.view&&RD.view.scrollTop<=2);
 // is this page bookmarked?
 const m=rdMarkHere();$('rdMark').setAttribute('aria-pressed',String(!!m));$('rdMark').title=m?'Remove bookmark':'Bookmark this page';
 if(RD.panel)rdRenderPanel();
}
function rdMarkHere(){const b=rdBook();if(!b)return null;const per=RD.scroll?.08:1/(RD.pages||1);return (b.bm||[]).find(m=>m.s===RD.s&&m.f>=RD.f-1e-6&&m.f<RD.f+per-1e-6)}

// ---- saving your place (and your progress in the catalog) ----
async function rdSavePos(final){
 clearTimeout(RD.saveT);const b=rdBook();if(!b||!RD.doc||!canEdit)return;
 if(RD.pendF!=null)return; // still waiting to go to the saved place: nothing has moved
 const pos={s:RD.s,f:Math.round(RD.f*1e4)/1e4,p:Math.round(rdOverall()*1000)/10};const key=JSON.stringify({s:pos.s,f:pos.f});
 // the place is only written when you've moved: another device may have read further meanwhile
 const moved=key!==RD.lastSaved;if(!moved&&!final)return;RD.lastSaved=key;
 rdSessKept();
 let nb=clean({...b,...(moved?{pos:{...pos,dev:RD_DEV}}:{}),...(RD.sess?{sessions:RD.sess}:{})});
 const ov=pos.p;
 // (a look at a linked page, such as a note at the back, isn't reading that far)
 if(!RD.peek&&b.status!=='read'&&ov>pct(b)+.05&&ov<100){const md=b.mode==='time'?(b.mins?'time':'percent'):b.mode==='percent'||!b.pages?'percent':'pages';nb=withProgress(clean({...nb,mode:md}),md==='percent'?Math.round(ov):md==='time'?Math.round(ov/100*b.mins):Math.round(ov/100*b.pages),b)}
 try{await put(RD.id,nb)}catch(e){if(RD.lastSaved===key)RD.lastSaved=null}
}

// this browser or app, so a place saved by another device can be told apart
const RD_DEV=(()=>{try{let d=localStorage.getItem(LS+'-dev');if(!d){d=newId().slice(0,12);localStorage.setItem(LS+'-dev',d)}return d}catch(e){return 'x'+Math.random().toString(36).slice(2,10)}})();
// another device read further while the book is open here: offer to catch up (once for each place)
// time that has reached the library isn't written again: another device, or the timer, may add more after it
function rdSessKept(){const b=rdBook();if(RD.sess&&b&&JSON.stringify(cleanSessions(RD.sess))===JSON.stringify(cleanSessions(b.sessions)))RD.sess=null}
function rdRemotePos(){rdSessKept();const b=rdBook();if(!RD.open||!b||!b.pos||!RD.doc)return;const p=b.pos;
 if(!p.dev||p.dev===RD_DEV||RD.offerKey===p.dev+':'+p.p)return;
 if(p.p<=rdOverall()*100+.5)return;RD.offerKey=p.dev+':'+p.p;
 const id=RD.id;toastAct(`You’ve read further on another device (${Math.round(p.p)}%).`,'Go there',()=>{if(RD.open&&RD.id===id)rdJump(()=>rdLoadChapter(Math.min(p.s,RD.doc.spine.length-1),{f:p.f}))})}

// ---- jumps, and the way back ----
// a link, a chapter, a search result or the slider takes you away from your page: Back (or Backspace) returns to it.
// Looking through several places in a row still goes back to the page you were reading.
function rdPlace(){return RD.cv?{pg:RD.cv.i}:{s:RD.s,f:RD.f,off:RD.scroll?null:rdPageStartOffset()}}
const rdPlaceKey=()=>RD.cv?'p'+RD.cv.i:RD.s+':'+(RD.scroll?Math.round(RD.f*1e4):RD.page);
async function rdJump(go,link){
 if(!RD.doc)return;const doc=RD.doc,was=rdPlaceKey(),stay=!link&&RD.trail.length&&RD.landed!=null&&(!RD.cv||RD.landed===RD.cv.i);
 const from=stay?null:rdPlace();RD.peek=!!link;await go();if(RD.doc!==doc||!RD.open)return;
 if(from&&rdPlaceKey()!==was){RD.trail.push(from);if(RD.trail.length>30)RD.trail.shift()}
 RD.landed=RD.cv?RD.cv.i:0;RD.turns=0;rdBackDraw();if(RD.full&&RD.trail.length)rdShowChrome(true)}
function rdBackDraw(){$('rdBack').hidden=!RD.trail.length}
// reading on from where a jump landed: after a while there's nothing to go back to
function rdMoved(){RD.landed=null;RD.peek=false;if(RD.trail.length&&++RD.turns>=20){RD.trail=[];rdBackDraw()}}
async function rdBack(){const p=RD.trail.pop();if(!p||!RD.doc)return;RD.peek=false;RD.landed=null;RD.turns=0;
 if(document.activeElement===$('rdBack')&&!RD.trail.length)$('rdStage').focus();rdBackDraw();
 if(p.pg!=null){if(RD.cv)cvGo(p.pg);return}
 const off=RD.scroll?null:p.off;
 if(p.s!==RD.s)await rdLoadChapter(p.s,{f:p.f,off});else if(off!=null)rdGoOffset(off);else rdGo(Math.round(p.f*RD.pages),true,p.f)}

// ---- contents, bookmarks, highlights, search ----
function rdOpenPanel(name){RD.panel=RD.panel===name?'':name;$('rdPanel').hidden=!RD.panel;
 document.querySelectorAll('#reader [data-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.panel===RD.panel||(b.dataset.panel==='toc'&&RD.panel==='pages'))));
 if(RD.panel){if(RD.full)rdShowChrome(true);rdRenderPanel();if(RD.panel==='search')setTimeout(()=>$('rdFind')&&$('rdFind').focus(),30)}}
function rdRenderPanel(){
 const p=$('rdPanelBody'),b=rdBook();if(!b||!RD.doc)return;
 $('rdPanelTabs').querySelectorAll('[data-tab]').forEach(t=>t.setAttribute('aria-selected',String(t.dataset.tab===RD.panel)));
 if(RD.panel==='pages'){if(!RD.cv){p.innerHTML='';return}
  // page pictures: drawn once, then only the current page moves
  if(!p.querySelector('.cvthumbs'))cvThumbs(p);else{const c=p.querySelector('[aria-current]'),n=p.querySelector(`[data-pg="${RD.cv.i}"]`);if(c!==n){if(c)c.removeAttribute('aria-current');if(n)n.setAttribute('aria-current','true')}}return}
 if(RD.panel==='toc'){
  const cur=rdTocNow();
  p.innerHTML=RD.doc.toc.length?`<ol class="rdtoc">${RD.doc.toc.map((t,i)=>`<li style="--d:${t.depth}"${i===cur?' aria-current="true"':''}><button type="button" data-toc="${i}">${esc(t.label)}</button></li>`).join('')}</ol>`:'<p class="hint">This book has no table of contents.</p>';
  const c=p.querySelector('[aria-current]');if(c&&!p.dataset.scrolled){c.scrollIntoView({block:'center'});p.dataset.scrolled=1}
 }else if(RD.panel==='marks'){
  const bm=[...(b.bm||[])].sort((x,y)=>x.p-y.p);
  p.innerHTML=bm.length?`<ul class="rdlist">${bm.map(m=>`<li><button type="button" class="rdjump" data-bm="${esc(m.id)}"><b>${Math.round(m.p)}%</b> ${esc(m.label||'Bookmark')}</button>${canEdit?`<button type="button" class="lnk" data-bmdel="${esc(m.id)}" aria-label="Remove bookmark">Remove</button>`:''}</li>`).join('')}</ul>`:'<p class="hint">No bookmarks yet. Use the ribbon at the top to mark a page.</p>';
  if(RD.cv&&bm.length)cvMarkThumbs(p);
 }else if(RD.panel==='notes'){
  const hl=[...(b.hl||[])].sort((x,y)=>x.s-y.s||(x.pg||0)-(y.pg||0)||x.o-y.o);
  p.innerHTML=hl.length?`<p class="hint">${hl.length} highlight${hl.length>1?'s':''}. Select text in the book to add more.</p><div class="rdexp"><span>Export</span><button type="button" data-exp="md">Markdown</button><button type="button" data-exp="txt">Text</button></div><ul class="rdlist">${hl.map(h=>`<li class="rdhl"><button type="button" class="rdjump" data-hl="${esc(h.id)}"><span class="sw ${h.c}"></span><span><q>${esc(h.q.length>220?h.q.slice(0,220)+'…':h.q)}</q>${h.n?`<em>${esc(h.n)}</em>`:''}<small>${Math.round(h.p)}%</small></span></button></li>`).join('')}</ul>`
   :'<p class="hint">Select any text in the book to highlight it or add a note.</p>';
 }else if(RD.panel==='search'){
  if(!p.querySelector('#rdFind')){p.innerHTML=`<form id="rdFindF" class="rdfind"><input type="search" id="rdFind" placeholder="Search this book" aria-label="Search this book"><button type="submit">Search</button></form><div id="rdFindRes" aria-live="polite"></div>`;
   $('rdFindF').onsubmit=e=>{e.preventDefault();rdSearch($('rdFind').value)}}
 }
}
let rdFindToken=0;
// text as search compares it: capitals, accents (é = e), curly quotes, dashes and line breaks make no difference.
// at/end say where each letter came from, so a match can be shown in the text as printed.
const FOLD_CH={'‘':"'",'’':"'",'‚':"'",'‛':"'",'ʼ':"'",'′':"'",'“':'"','”':'"','„':'"','‟':'"','″':'"','«':'"','»':'"','‐':'-','‑':'-','‒':'-','–':'-','—':'-','―':'-','−':'-','…':'...','ё':'е','Ё':'е'};
function rdFoldMap(src){let t='';const at=[],end=[];let i=0;
 for(const ch of String(src||'')){const a=i;i+=ch.length;let o;
  if(ch>='a'&&ch<='z')o=ch;
  else if(/\s/.test(ch)){if(t.endsWith(' ')){end[end.length-1]=i;continue}o=' '}
  else if(ch<'\x80')o=ch.toLowerCase();
  else if(/[\u00ad\u200b-\u200d\u2060\ufeff\u0300-\u036f]/.test(ch)){if(end.length&&ch>='\u0300'&&ch<='\u036f')end[end.length-1]=i;continue}
  else o=FOLD_CH[ch]||(/[\p{Script=Latin}\p{Script=Greek}]/u.test(ch)?ch.normalize('NFKD').replace(/\p{M}/gu,''):ch).toLowerCase();
  for(let k=0;k<o.length;k++){at.push(a);end.push(i)}t+=o}
 return {t,at,end}}
async function rdSearch(q){q=q.trim();const out=$('rdFindRes');if(q.length<2){out.innerHTML='<p class="hint">Type at least two letters.</p>';return}
 const tok=++rdFindToken;out.innerHTML='<p class="hint">Searching…</p>';const res=[];const ql=rdFoldMap(q).t.trim();if(ql.length<2){out.innerHTML='<p class="hint">Type at least two letters.</p>';return}
 const hits=(t,at)=>{const m=rdFoldMap(t);for(let k=m.t.indexOf(ql);k>=0&&res.length<300;k=m.t.indexOf(ql,k+ql.length)){const o=m.at[k],z=m.end[k+ql.length-1];
  res.push({...at,o,l:z-o,pre:t.slice(Math.max(0,o-50),o),hit:t.slice(o,z),post:t.slice(z,z+70)})}};
 // a PDF: the words of each page, the same text that lies over its picture
 if(RD.cv&&RD.doc.pageText){const n=RD.doc.pageCount;
  for(let i=0;i<n&&res.length<300;i++){let t='',at=[];try{t=await RD.doc.pageText(i);at=RD.doc.lineEnds(i)}catch(e){}if(tok!==rdFindToken||!RD.doc)return;
   // read with a space where each line ends, then counted without them, as the words over the picture are
   let s='',p=0;for(const x of at){s+=t.slice(p,x)+'\n';p=x}s+=t.slice(p);const from=res.length;hits(s,{pg:i});
   for(const r of res.slice(from)){const back=o=>o-at.filter((x,k)=>x+k<o).length,z=back(r.o+r.l);r.o=back(r.o);r.l=z-r.o}
   if(i%25===24)out.innerHTML=`<p class="hint">${esc(I18N.t('Searching…'))} ${i+1} / ${n}</p>`}}
 else for(let s=0;s<RD.doc.spine.length&&res.length<300;s++){
  // search the text exactly as the reader shows it, so the hits line up
  const doc=RD.doc,ch=await rdChapter(doc,s);if(tok!==rdFindToken||RD.doc!==doc)return;if(ch.bad)continue;rdTocOffsets(s,ch.html);hits(ch.html.textContent,{s})}
 out.innerHTML=res.length?`<p class="hint">${res.length>=300?'300+':res.length} result${res.length===1?'':'s'}</p><ul class="rdlist">${res.map((r,k)=>`<li><button type="button" class="rdjump" data-find="${k}"><small>${r.pg!=null?esc(I18N.t(`Page ${r.pg+1}`)):esc((RD.doc.toc[rdTocAt(r.s,r.o)]||{label:''}).label)}</small><span>…${esc(r.pre.replace(/\s+/g,' '))}<mark>${esc(r.hit)}</mark>${esc(r.post.replace(/\s+/g,' '))}…</span></button></li>`).join('')}</ul>`:'<p class="hint">No matches.</p>';
 RD.found=res;
}
$('rdPanelBody').addEventListener('click',async e=>{
 const ex=e.target.closest('[data-exp]');if(ex){rdExport(ex.dataset.exp==='md');return}
 const pg=e.target.closest('[data-pg]');if(pg&&RD.cv){rdJump(()=>cvGo(+pg.dataset.pg));if(innerWidth<700)rdOpenPanel('');return}
 const t=e.target.closest('[data-toc]');if(t){const x=RD.doc.toc[+t.dataset.toc];await rdJump(()=>rdLoadChapter(x.s,{frag:x.frag}));if(innerWidth<700)rdOpenPanel('');return}
 const bmd=e.target.closest('[data-bmdel]');if(bmd){const b=rdBook();await put(RD.id,clean({...b,bm:(b.bm||[]).filter(m=>m.id!==bmd.dataset.bmdel)}));rdRenderPanel();rdUpdateChrome();return}
 const bm=e.target.closest('[data-bm]');if(bm){const m=(rdBook().bm||[]).find(x=>x.id===bm.dataset.bm);if(m)await rdJump(()=>rdLoadChapter(m.s,{f:m.f}));return}
 const hl=e.target.closest('[data-hl]');if(hl){const h=(rdBook().hl||[]).find(x=>x.id===hl.dataset.hl);if(h){if(h.pg!=null&&RD.cv){rdJump(()=>{cvGoFlash(h.pg,h.o,h.l)});return}await rdJump(async()=>{await rdLoadChapter(h.s,{off:h.o});const o=rdHlAt(h);if(o>=0&&o!==h.o)rdGoOffset(o);rdFlash(o<0?h.o:o,h.l)})}return}
 const fd=e.target.closest('[data-find]');if(fd){const r=RD.found[+fd.dataset.find];if(r.pg!=null){if(RD.cv)rdJump(()=>{cvGoFlash(r.pg,r.o,r.l)});if(innerWidth<700)rdOpenPanel('');return}await rdJump(async()=>{await rdLoadChapter(r.s,{off:r.o});rdFlash(r.o,r.l)});return}
});
$('rdPanelTabs').addEventListener('click',e=>{const t=e.target.closest('[data-tab]');if(t&&t.dataset.tab!==RD.panel){RD.panel='';delete $('rdPanelBody').dataset.scrolled;$('rdPanelBody').innerHTML='';rdOpenPanel(t.dataset.tab)}});
function rdFlash(o,l){if(!RD.flow)return;const ms=[];rdWrap(o,l,m=>{m.className='find';ms.push(m)});setTimeout(()=>{for(const m of ms)if(m.parentNode)m.replaceWith(...m.childNodes)},2200)}

// highlights: kept as character offsets in the chapter, re-drawn whenever the chapter opens
// where a highlight's words are now: where they were saved, else the nearest place with the same words
function rdHlAt(h){if(RD.chText.substr(h.o,Math.min(h.l,40))===h.q.slice(0,40))return h.o;
 const q=h.q.slice(0,200);let best=-1;for(let k=RD.chText.indexOf(q);k>=0;k=RD.chText.indexOf(q,k+1)){if(best<0||Math.abs(k-h.o)<Math.abs(best-h.o))best=k;if(k>h.o)break}return best}
function rdPaintHighlights(){if(RD.cv){cvPaintAll();return}const b=rdBook();if(!b||!RD.flow)return;
 for(const h of (b.hl||[]).filter(h=>h.s===RD.s)){
  const o=rdHlAt(h);if(o<0)continue;
  rdWrap(o,h.l,el=>{el.className='hl '+h.c+(h.n?' note':'');el.dataset.hl=h.id})}}
function rdWrap(off,len,decorate,root=RD.flow){
 const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n,acc=0;const parts=[];
 while((n=w.nextNode())){const L=n.nodeValue.length;const a=Math.max(off,acc),z=Math.min(off+len,acc+L);if(a<z)parts.push([n,a-acc,z-acc]);acc+=L;if(acc>=off+len)break}
 for(const [node,a,z] of parts){let t=node;if(a>0)t=t.splitText(a);if(z-a<t.nodeValue.length)t.splitText(z-a);const m=document.createElement('mark');decorate(m);t.replaceWith(m);m.append(t)}}
function rdUnwrapHl(id){const root=RD.flow||(RD.cv&&RD.cv.el);if(!root)return;root.querySelectorAll(`mark.hl[data-hl="${CSS.escape(id)}"]`).forEach(m=>{const p=m.parentNode;m.replaceWith(...m.childNodes);p.normalize()})}
function rdSelOffsets(){if(RD.cv)return cvSelOffsets();if(!RD.flow)return null;
 const sel=(RD.root.getSelection?RD.root.getSelection():document.getSelection());if(!sel||sel.isCollapsed||!sel.rangeCount)return null;
 const r=sel.getRangeAt(0);if(!RD.flow.contains(r.commonAncestorContainer))return null;
 const pre=document.createRange();pre.setStart(RD.flow,0);pre.setEnd(r.startContainer,r.startOffset);
 const o=pre.toString().length,q=r.toString();if(!q.trim())return null;return {o,l:q.length,q,rect:r.getBoundingClientRect()}}
function rdPop(html,rect){const pop=$('rdPop');pop.innerHTML=html;pop.hidden=false;
 const sr=$('reader').getBoundingClientRect(),pw=pop.offsetWidth,ph=pop.offsetHeight;
 let x=rect.left+rect.width/2-pw/2-sr.left,y=rect.top-ph-10-sr.top;if(y<8)y=rect.bottom+10-sr.top;
 pop.style.left=Math.max(8,Math.min(sr.width-pw-8,x))+'px';pop.style.top=Math.max(8,y)+'px'}
const rdHidePop=()=>{$('rdPop').hidden=true;$('rdPop').innerHTML=''};
function rdSelMenu(){const s=rdSelOffsets();if(!s){return}
 RD.sel=s;rdPop(`<div class="rdsw" role="group" aria-label="Highlight colour">${Object.entries(HL_COLORS).map(([k,[,,lab]])=>`<button type="button" class="sw ${k}" data-hlc="${k}" aria-label="${lab}" title="${lab}"></button>`).join('')}</div>
  ${canEdit?`<button type="button" data-hlnote>Note</button><button type="button" data-thought>Add thought</button>`:''}${rdLookable(s.q)?'<button type="button" data-define>Define</button>':''}<button type="button" data-copy>Copy</button><button type="button" data-look>Search</button>${!RD.cv&&twinOf(RD.id)?'<button type="button" data-swlisten>🎧 Listen from here</button>':''}${RD.heard&&canEdit&&!RD.cv?'<button type="button" data-swhere>I was here</button>':''}`,s.rect)}
async function rdAddHl(c,note){const b=rdBook(),s=RD.sel;if(!b||!s||!canEdit)return null;const pg=s.pg;
 // in a PDF a highlight belongs to a page: s is its group of pages (as places are saved), pg the page
 const h=pg!=null?{id:newId(),s:Math.floor(pg/PIC_GROUP),pg,o:s.o,l:s.l,q:s.q.slice(0,5000),c,n:note||'',p:Math.round((pg+.5)/RD.doc.pageCount*1000)/10,at:new Date().toISOString()}
  :{id:newId(),s:RD.s,o:s.o,l:s.l,q:s.q.slice(0,5000),c,n:note||'',p:Math.round((RD.cum[RD.s]+s.o/(RD.chLen||1)*RD.doc.sizes[RD.s])/RD.total*1000)/10,at:new Date().toISOString()};
 await put(RD.id,clean({...b,hl:[...(b.hl||[]),h]}));
 if(pg!=null)cvPaintHl(cvLayerOf(pg));else rdWrap(h.o,h.l,el=>{el.className='hl '+h.c+(h.n?' note':'');el.dataset.hl=h.id});
 rdGetSel().removeAllRanges();return h}
const rdGetSel=()=>RD.root&&RD.root.getSelection?RD.root.getSelection():document.getSelection();
function rdNoteBox(title,val,onSave,rect,extra=''){
 rdPop(`<form class="rdnote"><b>${esc(title)}</b><textarea rows="4" placeholder="Write a note">${esc(val||'')}</textarea><div class="row">${extra}<span style="flex:1"></span><button type="button" data-cancelpop>Cancel</button><button class="pri">Save</button></div></form>`,rect);
 const f=$('rdPop').querySelector('form');f.onsubmit=async e=>{e.preventDefault();await onSave(f.querySelector('textarea').value.trim());rdHidePop()};setTimeout(()=>f.querySelector('textarea').focus(),20)}
$('rdPop').addEventListener('click',async e=>{
 const t=e.target;
 if(t.closest('[data-cancelpop]')){rdHidePop();return}
 if(t.closest('[data-notego]')){const go=RD.noteGo;rdHidePop();if(go)await go();return}
 const c=t.closest('[data-hlc]');if(c){await rdAddHl(c.dataset.hlc);rdHidePop();return}
 if(t.closest('[data-hlnote]')){const rect=RD.sel.rect;rdNoteBox('Note on this passage','',async n=>{await rdAddHl('y',n)},rect);return}
 if(t.closest('[data-thought]')){const s=RD.sel,rect=s.rect;rdNoteBox('Add a thought here','',async n=>{const b=rdBook();const ov=Math.round(rdOverall()*1000)/10;
   const text=(s.q.length<400?`“${s.q.trim()}”`+(n?'\n\n'+n:''):n)||`“${s.q.trim().slice(0,400)}…”`;
   const ok=await saveThoughts(RD.id,[...(b.thoughts||[]),{id:newId(),text,at:new Date().toISOString(),p:ov,page:b.pages?Math.round(ov/100*b.pages):null}]);if(ok)toast('Added to your thoughts on this book.')},rect);return}
 if(t.closest('[data-define]')){const q=RD.sel.q,rect=RD.sel.rect;rdGetSel().removeAllRanges();rdDefine(q,rect);return}
 const dw=t.closest('[data-defword]');if(dw){rdDefine(dw.dataset.defword,$('rdPop').getBoundingClientRect());return}
 if(t.closest('[data-copy]')){try{await navigator.clipboard.writeText(RD.sel.q);toast('Copied.')}catch(e){}rdHidePop();return}
 if(t.closest('button[data-look]')){const q=RD.sel.q.trim().slice(0,80);rdHidePop();RD.panel='';rdOpenPanel('search');setTimeout(()=>{$('rdFind').value=q;rdSearch(q)},40);return}
 if(t.closest('[data-swlisten]')){const o=RD.sel.o;rdHidePop();swListen(o);return}
 if(t.closest('[data-swhere]')){const h=RD.heard,x=swX(RD.sel.o);rdHidePop();rdGetSel().removeAllRanges();RD.heard=null;await swMatch(h.id,rdBook().file.id,x,h.t);return}
 // an existing highlight
 const hc=t.closest('[data-hlset]');if(hc){const b=rdBook(),id=RD.hlOpen;await put(RD.id,clean({...b,hl:(b.hl||[]).map(h=>h.id===id?{...h,c:hc.dataset.hlset}:h)}));rdUnwrapHl(id);rdPaintHighlights();rdHidePop();return}
 if(t.closest('[data-hldel]')){const b=rdBook(),id=RD.hlOpen;await put(RD.id,clean({...b,hl:(b.hl||[]).filter(h=>h.id!==id)}));rdUnwrapHl(id);rdHidePop();return}
 if(t.closest('[data-hledit]')){const b=rdBook(),id=RD.hlOpen,h=(b.hl||[]).find(x=>x.id===id);const rect=$('rdPop').getBoundingClientRect();
  rdNoteBox('Note',h&&h.n,async n=>{const bb=rdBook();await put(RD.id,clean({...bb,hl:(bb.hl||[]).map(x=>x.id===id?{...x,n}:x)}));rdUnwrapHl(id);rdPaintHighlights()},rect);return}
});
// clicks inside the book: links, footnotes, highlights, page turns
function rdHlPop(mk){const h=(rdBook().hl||[]).find(x=>x.id===mk.dataset.hl);if(!h)return;RD.hlOpen=h.id;
  rdPop(`${h.n?`<p class="rdpn">${esc(h.n)}</p>`:''}${canEdit?`<div class="rdsw">${Object.entries(HL_COLORS).map(([k,[n]])=>`<button type="button" class="sw ${k}${k===h.c?' on':''}" data-hlset="${k}" aria-label="${n}" title="${n}"></button>`).join('')}</div><button type="button" data-hledit>${h.n?'Edit note':'Add note'}</button><button type="button" data-hldel>Remove</button>`:''}`,mk.getBoundingClientRect())}
// what a note says, its paragraphs apart
const rdNoteText=el=>{const ps=[...el.querySelectorAll('p')].filter(p=>p.textContent.trim());
 return (ps.length>1?ps:[el]).map(p=>p.textContent.replace(/\s+/g,' ').trim()).join('\n\n').replace(/\s*[↩↵⏎^]\ufe0e?$/,'')};
// is this link the number a note starts with (which leads back to the text), rather than the mark in the text?
function rdLeadsBack(a){const bl=a.closest('li,p,dd,td,div');if(!bl||/^[↩↵⏎^]/.test(a.textContent.trim()))return true;
 const w=document.createTreeWalker(bl,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode()))if(n.nodeValue.trim())return a.contains(n);return true}
// the note a link points to, or null when it's a link to somewhere to go
function rdNoteAt(a,el,local){
 const et=a.dataset.et||'',ref=/noteref/.test(et);
 if(/backlink/.test(et)||!ref&&rdLeadsBack(a))return null;
 let box=el.localName==='dt'?el.nextElementSibling:el.closest('aside,li')||el.closest('tr,dd,p')||el;if(!box)return null;
 if(!box.textContent.trim())box=box.nextElementSibling;
 if(!box||/^(h[1-6]|section|article)$/.test(box.localName)||box.querySelector('h1,h2,h3'))return null;
 let t=rdNoteText(box);if(/^\W*\w{0,4}\W*$/.test(t)&&box.nextElementSibling)t=(t+' '+rdNoteText(box.nextElementSibling)).trim();
 if(!t||t.length>3000)return null;
 const num=a.textContent.replace(/[\s[\](){}.:]+/g,''),ids=[a.id,a.parentElement&&a.parentElement.id].filter(Boolean).map(i=>RD.path+'#'+i);
 const sure=ref||/note/.test(et+(el.dataset.et||'')+(box.dataset.et||''))||box.localName==='aside'||a.closest('sup')||a.querySelector('sup')||
  num&&t.replace(/^[[({\s]+/,'').startsWith(num)&&!/^[\p{L}\p{N}]/u.test(t.replace(/^[[({\s]+/,'').slice(num.length))||
  [...box.querySelectorAll('a')].some(x=>ids.includes(x.dataset.link))||local&&num.length<=4&&t.length<1500;
 return sure?{t,hid:!!el.closest('aside.fnh')}:null}
// a link in the book: a note opens over the page, wherever in the book it's kept; anything else is gone to
async function rdFollow(a){
 const [p,frag]=a.dataset.link.split('#'),s=RD.doc.spine.indexOf(p);if(s<0)return;
 const doc=RD.doc,tok=RD.loadTok,rect=a.getBoundingClientRect(),go=()=>rdJump(()=>rdLoadChapter(s,{frag}),true);
 if(frag&&(/noteref/.test(a.dataset.et||'')||a.textContent.trim().length<=6||a.closest('sup')||s===RD.s)){
  let root=RD.flow;if(s!==RD.s)try{root=(await doc.chapter(s)).html}catch(e){root=null}
  if(RD.doc!==doc||RD.loadTok!==tok||!RD.open)return;
  const el=root&&root.querySelector('#'+CSS.escape(frag)),note=el&&rdNoteAt(a,el,s===RD.s);
  if(note){rdPop(`<div class="rdfn">${esc(note.t)}</div>${note.hid?'':'<button type="button" data-notego>Go to the note</button>'}`,rect);RD.noteGo=go;return}}
 await go()}
function rdClickInBook(e){
 const sel=rdGetSel();if(sel&&!sel.isCollapsed)return;
 const mk=e.target.closest&&e.target.closest('mark.hl');
 if(mk){e.stopPropagation();rdHlPop(mk);return}
 const a=e.target.closest&&e.target.closest('a');
 if(a){if(a.dataset.link){e.preventDefault();e.stopPropagation();rdFollow(a)}
  return}
 // taps: left side back, right side forward, middle shows or hides the bars
 if(RD.scroll||RS.tap==='off'){rdShowChrome(!RD.chrome);return}
 const r=$('rdStage').getBoundingClientRect(),x=(e.clientX-r.left)/r.width,side=x<.28?-1:x>.72?1:0;
 if(!side){rdShowChrome(!RD.chrome);return}
 const fwd=RS.tap==='forward'?true:RS.tap==='reverse'?side<0:side>0;fwd?rdNext():rdPrev();
}

// ---- read aloud ----
function rdVoices(){try{return speechSynthesis.getVoices()}catch(e){return []}}
// browsers fill the list of voices a moment after it's first asked for (sooner or later: on Linux it can be thousands long)
function rdVoicesReady(ms=4000){return new Promise(res=>{const t0=Date.now(),look=()=>{if(rdVoices().length||Date.now()-t0>ms)res(rdVoices());else setTimeout(look,150)};look()})}
// the voices offered in the settings. A computer with a few has them all; Linux lists every voice in every
// language, each with dozens of variants ("English+Adam"), so there it's the ones for the book's language and the app's
function rdVoiceList(all,langs,chosen){
 if(all.length<=80)return all;
 const base=l=>String(l||'').toLowerCase().split(/[-_]/)[0],want=new Set(langs.map(base)),plain=all.filter(v=>!/\+/.test(v.name)||v.voiceURI===chosen);
 const mine=plain.filter(v=>want.has(base(v.lang))||v.voiceURI===chosen);return (mine.length?mine:plain).slice(0,200)}
const rdHasWordHl=()=>!!(window.Highlight&&window.CSS&&CSS.highlights);
function rdWordClear(){try{if(rdHasWordHl())CSS.highlights.delete('rd-word')}catch(e){}}
function rdSpeakStop(why){const was=RD.speaking;RD.speaking=false;RD.sleepStarted=false;clearTimeout(RD.sleepT);RD.sleepAt=0;try{speechSynthesis.cancel()}catch(e){}rdWordClear();
 RD.flow&&RD.flow.querySelectorAll('.speaking').forEach(x=>x.classList.remove('speaking'));$('rdSpeak').setAttribute('aria-pressed','false');$('rdSpeak').title='Read aloud (R)';
 if(was&&why==='sleep')toast('Sleep timer: stopped reading aloud.')}
// the text of a paragraph as it is spoken (spaces squeezed), and where each spoken character sits in the page
const rdTextIn=el=>{const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT),out=[];let n;while((n=w.nextNode()))if(n.nodeType===3||n.localName==='br')out.push(n);return out};
// a chapter as stretches of text to speak, in order: a paragraph, a heading, a line of a list, or words straight in a
// div (some books have no paragraphs at all). Footnotes that aren't shown, and scene-break marks, are passed over
const RD_BLOCK='p,h1,h2,h3,h4,h5,h6,li,blockquote,dd,dt,figcaption,pre,div,td,th,caption,section,article,aside,header,footer,main,nav,figure,address,center';
function rdStretches(from){const out=[];let cur=null,acc=0;
 for(const n of rdTextIn(RD.flow)){const el=n.parentElement.closest(RD_BLOCK)||RD.flow;
  if(!cur||cur.el!==el){cur={el,nodes:[],end:0};out.push(cur)}
  if(n.nodeType===3){acc+=n.nodeValue.length;cur.end=acc;if(n.parentElement.closest('rt,rp'))continue}
  cur.nodes.push(n)}
 return out.filter(x=>x.end>from&&x.nodes.some(n=>n.nodeType===3&&n.nodeValue.trim())&&!x.el.closest('.sb')&&x.el.getClientRects().length)}
const rdSpokenMap=el=>rdSpoken(rdTextIn(el));
function rdSpoken(nodes){const map=[];let text='',sp=true;
 for(const n of nodes){if(n.nodeType===1){if(n.localName==='br'&&!sp){text+=' ';map.push(map[map.length-1]);sp=true}continue}const v=n.nodeValue;for(let i=0;i<v.length;i++){if(/\s/.test(v[i])){if(!sp){text+=' ';map.push([n,i]);sp=true}}else{text+=v[i];map.push([n,i]);sp=false}}}
 if(text.endsWith(' ')){text=text.slice(0,-1);map.pop()}return {text,map}}
function rdWordAt(sm,ci,cl){
 if(!(cl>0)){const m=sm.text.slice(ci).match(/^[\p{L}\p{N}\p{M}'’\-]+/u)||sm.text.slice(ci).match(/^\S+/);cl=m?m[0].length:0}
 if(!cl||ci<0||ci+cl>sm.map.length)return null;
 const [sn,so]=sm.map[ci],[en,eo]=sm.map[ci+cl-1];const r=document.createRange();try{r.setStart(sn,so);r.setEnd(en,eo+1)}catch(e){return null}return r}
function rdShowWord(r){
 if(rdHasWordHl()){try{CSS.highlights.set('rd-word',new Highlight(r))}catch(e){}}
 const rc=r.getClientRects()[0];if(!rc)return;
 // keep the word on screen: turn the page, or scroll, when reading runs past it
 if(!RD.scroll){const p=rdPageOfRect(rc);if(p!==RD.page&&p>=0&&p<RD.pages)rdGo(p)}
 else{const vr=RD.view.getBoundingClientRect();if(rc.bottom>vr.bottom-60||rc.top<vr.top+20)RD.view.scrollTop+=rc.top-vr.top-RD.view.clientHeight*.35}}
// the language to read in: the book's own, when it's a proper language code ("en", "pt-BR"), else the app's
function rdSpeechLang(){const l=String((RD.doc&&RD.doc.lang)||'').trim().replace('_','-');
 return /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(l)&&!/^(eng|und|mul)$/i.test(l)?l:(document.documentElement.lang||'en')}
function rdSleepLeft(){return RD.sleepAt?Math.max(0,Math.ceil((RD.sleepAt-Date.now())/60000)):0}
// one stretch of text, in the chosen voice; onWord follows along word by word where the voice reports its place
function rdUtter(text,next,onWord){
 const u=new SpeechSynthesisUtterance(text);u.rate=RS.rate||1;
 const v=rdVoices().find(x=>x.voiceURI===RS.voice);if(v)u.voice=v;u.lang=(v&&v.lang)||rdSpeechLang();
 if(RS.words!==false&&onWord)u.onboundary=e=>{if(!RD.speaking||e.name&&e.name!=='word')return;onWord(e.charIndex,e.charLength)};
 u.onend=()=>{RD.speakErrs=0;next()};
 // a voice that fails on every paragraph would otherwise race silently through the book
 u.onerror=e=>{if(!RD.speaking||e&&/interrupted|canceled/.test(e.error||''))return;
  if(++RD.speakErrs>=2){rdSpeakStop();toast('Read aloud stopped: the voice couldn’t read this book. Try another voice in Aa → Read aloud.');return}next()};
 speechSynthesis.speak(u)}
function rdSpeak(){
 if(RD.speaking){rdSpeakStop();return}
 if(!RD.doc||(RD.doc.kind==='pics'&&!cvHasText()))return;
 if(!('speechSynthesis' in window)){toast('Read aloud needs a text-to-speech voice on this computer.');return}
 // no voices yet: wait a moment for them, once
 if(!rdVoices().length){if(RD.voiceWait)return;RD.voiceWait=true;const doc=RD.doc;
  rdVoicesReady().then(v=>{RD.voiceWait=false;if(RD.doc!==doc||!RD.open||RD.speaking)return;if(v.length)rdSpeak();else toast('Read aloud needs a text-to-speech voice on this computer.')});return}
 rdAutoStop();RD.peek=false;RD.speaking=true;$('rdSpeak').setAttribute('aria-pressed','true');
 // sleep timer: stop at the end of the paragraph once the time is up, or at the end of the chapter
 if(!RD.sleepStarted){RD.sleepStarted=true;RD.sleepAt=Number(RS.sleep)>0?Date.now()+Number(RS.sleep)*60000:0;
  if(RD.sleepAt)toast(`Reading aloud. The sleep timer stops it in ${Number(RS.sleep)} min.`);else if(RS.sleep==='ch')toast('Reading aloud until the end of this chapter.')}
 $('rdSpeak').title=RD.sleepAt?`Stop reading aloud (sleep timer: ${rdSleepLeft()} min left)`:'Stop reading aloud (R)';
 RD.speakErrs=0;if(RD.cv){cvSpeak();return}
 const start=rdPageStartOffset();
 const list=rdStretches(start);
 let i=0;
 const next=()=>{if(!RD.speaking)return;RD.flow.querySelectorAll('.speaking').forEach(x=>x.classList.remove('speaking'));rdWordClear();
  if(RD.sleepAt&&Date.now()>=RD.sleepAt){rdSpeakStop('sleep');return}
  if(RD.sleepAt)$('rdSpeak').title=`Stop reading aloud (sleep timer: ${rdSleepLeft()} min left)`;
  if(i>=list.length){
   if(RS.sleep==='ch'){rdSpeakStop('sleep');return}
   if(RD.s<RD.doc.spine.length-1)rdLoadChapter(RD.s+1).then(()=>{if(!RD.speaking)return;RD.speaking=false;rdSpeak()});else rdSpeakStop();return}
  const {el,nodes}=list[i++];if(el!==RD.flow)el.classList.add('speaking');
  const first=document.createRange();first.selectNodeContents(nodes.find(n=>n.nodeType===3&&n.nodeValue.trim()));
  if(!RD.scroll){const p=rdPageOfRect(first.getClientRects()[0]||el.getBoundingClientRect());if(p!==RD.page&&p>=0)rdGo(p)}else el.scrollIntoView({block:'center'});
  const sm=rdSpoken(nodes);
  rdUtter(sm.text,next,(ci,cl)=>{const r=rdWordAt(sm,ci,cl);if(r)rdShowWord(r)})};
 RD.speakErrs=0;
 next();
}

// ---- look up a word (Wiktionary) ----
const rdLookable=q=>{const t=String(q||'').trim();return t.length>0&&t.length<=40&&t.split(/\s+/).length<=3&&/\p{L}/u.test(t)};
function rdBookLang(){const l=String((RD.doc&&RD.doc.lang)||document.documentElement.lang||'en').toLowerCase().split(/[-_]/)[0]||'en';return /^(eng|english)$/.test(l)?'en':l}
// ---- the offline dictionary (desktop apps): Open English WordNet, bundled as /fonts/dict-en.gz ----
let rdDictP=null;
function rdDict(){if(!window.__STORYTIME_STANDALONE||!window.DecompressionStream)return Promise.resolve(null);
 return rdDictP||(rdDictP=(async()=>{const r=await fetch('/fonts/dict-en.gz');if(!r.ok)return null;
  const j=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();return j&&j.w&&j.d?j:null})().catch(()=>null))}
const DICT_POS={n:'noun',v:'verb',a:'adjective',r:'adverb'};
// the word as the dictionary keeps it: "mice" → mouse, "running" → run, "happier" → happy
// (a form that has been changed says what it likely is: "-ing" a verb, "-er" an adjective, so those meanings come first)
const DICT_SFX=[["'s",'','n'],['ies','y',''],['ves','f','n'],['ves','fe','n'],['es','',''],['s','',''],['ied','y','v'],['ed','e','v'],['ed','','v'],['ing','e','v'],['ing','','v'],['ier','y','a'],['iest','y','a'],['er','e','a'],['er','','a'],['est','e','a'],['est','','a'],['ly','','r']];
function rdDictFind(D,word){const w=word.toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ');const tries=[[w,'']];if(D.f&&D.f[w])tries.push([D.f[w],'v']);
 const m=w.match(/^(.*?)([bdfgklmnprtvz])\2(ed|ing|er|est)$/);if(m)tries.push([m[1]+m[2],/^e/.test(m[3])&&m[3]!=='ed'?'a':'v']);
 for(const [a,b,p] of DICT_SFX)if(w.endsWith(a)&&w.length>a.length+2)tries.push([w.slice(0,-a.length)+b,p]);
 const found=tries.filter(([t])=>D.w[t]);if(!found.length)return null;const [t,p]=found[0];
 // "stopped" is also a form of "stop": offer that too
 const also=(found.find(([x])=>x!==t)||[])[0]||'';return {word:t,list:D.w[t],pref:p,also}}
// a couple of meanings from each part of speech first, then more, six at most
function rdDictItems(D,hit){const parts=hit.list.split(';').map(p=>({k:p[0],pos:DICT_POS[p[0]]||'',ks:p.slice(1).split('.')}));
 if(hit.pref)parts.sort((x,y)=>(y.k===hit.pref)-(x.k===hit.pref));const pick=parts.map(()=>[]);let n=0;
 for(const lim of [2,99])parts.forEach((p,i)=>{while(pick[i].length<Math.min(lim,p.ks.length)&&n<6){pick[i].push(p.ks[pick[i].length]);n++}});
 return parts.flatMap((p,i)=>pick[i].map(k=>({pos:p.pos,t:D.d[+k],ex:(D.e&&D.e[k])||''})))}
async function rdDefine(word,rect){
 word=word.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'');if(!word)return;
 const lang=rdBookLang(),wiki=`https://en.wiktionary.org/wiki/${encodeURIComponent(word.replace(/ /g,'_'))}`;
 const links=`<div class="rddefl"><a href="${wiki}" target="_blank" rel="noopener noreferrer">Wiktionary</a><a href="https://${esc(lang)}.wikipedia.org/w/index.php?search=${encodeURIComponent(word)}" target="_blank" rel="noopener noreferrer">Wikipedia</a></div>`;
 rdPop(`<div class="rddef"><b>${esc(word)}</b><p class="rdpn">Looking it up…</p></div>`,rect);
 const tok=RD.defTok=(RD.defTok||0)+1;
 // English books in the desktop apps: the dictionary that comes with them, no internet needed
 const D=lang==='en'?await rdDict():null;if(tok!==RD.defTok)return;
 // offline: the meanings of a word found in the bundled dictionary
 const offline=(D,hit)=>{const items=rdDictItems(D,hit);
  rdPop(`<div class="rddef" data-offline><b>${esc(hit.word===word.toLowerCase()?word:hit.word)}</b><ol>${items.map(x=>`<li>${x.pos?`<i>${esc(I18N.t(x.pos))}</i> `:''}${esc(x.t)}${x.ex?`<span class="rdex">“${esc(x.ex)}”</span>`:''}</li>`).join('')}</ol>${hit.also?`<p class="rdpn">${esc(I18N.t('See also:'))} <button type="button" class="lnk" data-defword="${esc(hit.also)}">${esc(hit.also)}</button></p>`:''}<p class="rdsrc">Open English WordNet</p>${links}</div>`,rect);};
 const hit=D&&rdDictFind(D,word);
 if(hit){offline(D,hit);return}
 const get=async w=>{const r=await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(w.replace(/ /g,'_'))}`,{headers:{Accept:'application/json'}});if(r.status===404)return null;if(!r.ok)throw new Error('lookup');return r.json()};
 let j=null;
 try{j=await get(word);if(!j&&word!==word.toLowerCase())j=await get(word.toLowerCase())}
 catch(e){
  // no internet: the bundled English dictionary may still know it (a PDF or comic doesn't say its language)
  if(!D){const D2=await rdDict(),h2=D2&&rdDictFind(D2,word);if(tok!==RD.defTok)return;if(h2){offline(D2,h2);return}}
  if(tok===RD.defTok)rdPop(`<div class="rddef"><b>${esc(word)}</b><p class="rdpn">${D?'Not in the dictionary. Look it up online when you’re connected.':'Couldn’t look that up. Check your internet connection.'}</p>${links}</div>`,rect);return}
 if(tok!==RD.defTok)return;
 // the book's language first, then English, then whatever Wiktionary has
 const secs=j?(j[lang]||j.en||Object.values(j)[0]||[]):[];
 const plain=h=>{const d=new DOMParser().parseFromString(`<div>${h||''}</div>`,'text/html');return (d.body.textContent||'').replace(/\s+/g,' ').trim()};
 const items=[];for(const sec of secs){for(const d of (sec.definitions||[])){const t=plain(d.definition);if(t&&items.length<4)items.push({pos:sec.partOfSpeech||'',t})}}
 rdPop(`<div class="rddef"><b>${esc(word)}</b>${items.length?`<ol>${items.map(x=>`<li>${x.pos?`<i>${esc(x.pos)}</i> `:''}${esc(x.t)}</li>`).join('')}</ol>`:'<p class="rdpn">No definition found.</p>'}${links}</div>`,rect);
}

// ---- export highlights and notes ----
async function rdSaveFile(name,text,type){
 const dl=window.claude&&claude.use&&!window.__STORYTIME_STANDALONE?await claude.use('downloads').catch(()=>null):null;
 if(dl){try{await dl.save({filename:name,data:text});toast(`Saved ${name}.`);return}catch(e){}}
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60e3);
 toast(`Saved ${name} to your downloads.`)}
function rdExportText(md){const b=rdBook();if(!b)return '';
 const chap=h=>((RD.doc&&RD.doc.toc[rdTocAt(h.s,h.o,h.pg)])||{label:''}).label;
 const hl=[...(b.hl||[])].sort((x,y)=>x.s-y.s||(x.pg||0)-(y.pg||0)||x.o-y.o),bm=[...(b.bm||[])].sort((x,y)=>x.p-y.p);
 const L=[];const q=t=>t.replace(/\s+/g,' ').trim();
 L.push(md?`# ${b.title}`:b.title);if(b.author)L.push(md?`*${b.author}*`:b.author);
 L.push('',`Highlights and notes · ${today()} · Storytime`,'');
 let last=null;
 for(const h of hl){const c=chap(h);if(c!==last){L.push(md?`## ${c||'—'}`:`== ${c||'—'} ==`,'');last=c}
  L.push(md?`> ${q(h.q)}`:`“${q(h.q)}”`);if(h.n)L.push('',md?`**Note:** ${h.n}`:`Note: ${h.n}`);L.push(md?`<sub>${Math.round(h.p)}%</sub>`:`(${Math.round(h.p)}%)`,'')}
 if(bm.length){L.push(md?'## Bookmarks':'== Bookmarks ==','');for(const m of bm)L.push(`${md?'- ':''}${Math.round(m.p)}% ${q(m.label||'')}`);L.push('')}
 return L.join('\n')}
async function rdExport(md){const b=rdBook();if(!b)return;
 // which chapter each highlight is in, where a file holds several
 const doc=RD.doc;if(doc&&!RD.cv)for(const s of new Set((b.hl||[]).map(h=>h.s)))if(doc.toc.some(t=>t.s===s&&t.frag&&t.o==null)){const ch=await rdChapter(doc,s);if(RD.doc!==doc)return;rdTocOffsets(s,ch.html)}
 const base=(stripName(b.title)||'book').replace(/[\\/:*?"<>|]+/g,'').slice(0,80).trim()||'book';
 await rdSaveFile(`${base} - highlights.${md?'md':'txt'}`,rdExportText(md),md?'text/markdown':'text/plain')}

// ---- keep the screen on while the book is open ----
// Browsers only offer a screen wake lock over https or in the desktop app. A phone on your Wi-Fi gets
// the old way instead: a tiny silent video playing out of sight, which phones keep the screen on for.
const RD_KA={mp4:'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAW+bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwAAAld0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHPbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABem1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAATpzdGJsAAAAtnN0c2QAAAAAAAAAAQAAAKZhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALGF2Y0MBQsAK/+EAFWdCwAraewEQAAADABAAAAMAIPEiagEABGjOPIAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAKZAAACmQAAAAYc3R0cwAAAAAAAAABAAAAAgAAQAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAAQAAAAEAAAAcc3RzegAAAAAAAAAAAAAAAgAAApAAAAAJAAAAGHN0Y28AAAAAAAAAAgAABgMAAAizAAACkXRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAIAAAAAAAAH0AAAAAAAAAAAAAAAAQEAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAB9AAAAQAAAEAAAAAAgltZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAAB9AAABCgFXEAAAAAAAtaGRscgAAAAAAAAAAc291bgAAAAAAAAAAAAAAAFNvdW5kSGFuZGxlcgAAAAG0bWluZgAAABBzbWhkAAAAAAAAAAAAAAAkZGluZgAAABxkcmVmAAAAAAAAAAEAAAAMdXJsIAAAAAEAAAF4c3RibAAAAH5zdHNkAAAAAAAAAAEAAABubXA0YQAAAAAAAAABAAAAAAAAAAAAAQAQAAAAAB9AAAAAAAA2ZXNkcwAAAAADgICAJQACAASAgIAXQBUAAAAAAB9AAAABPwWAgIAFFYhW5QAGgICAAQIAAAAUYnRydAAAAAAAAB9AAAABPwAAACBzdHRzAAAAAAAAAAIAAAAQAAAEAAAAAAEAAAKAAAAAKHN0c2MAAAAAAAAAAgAAAAEAAAABAAAAAQAAAAIAAAAIAAAAAQAAAFhzdHN6AAAAAAAAAAAAAAARAAAAFQAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAcc3RjbwAAAAAAAAADAAAF7gAACJMAAAi8AAAAGnNncGQBAAAAcm9sbAAAAAIAAAAB//8AAAAcc2JncAAAAAByb2xsAAAAAQAAABEAAAABAAAAYnVkdGEAAABabWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAtaWxzdAAAACWpdG9vAAAAHWRhdGEAAAABAAAAAExhdmY2MC4xNi4xMDAAAAAIZnJlZQAAAvZtZGF03gIATGF2YzYwLjMxLjEwMgACMEAOAAACegYF//923EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzEwOCAzMWUxOWY5IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyMyAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTAgcmVmPTEgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MToweDEgbWU9aGV4IHN1Ym1lPTIgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MCBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTAgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9MCB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIHN0aXRjaGFibGU9MSBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD0xMCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAOZYiEBn///w9FAAFPf4ABGCAHARggBwEYIAcBGCAHARggBwEYIAcBGCAHARggBwAAAAVBmiAY9QEYIAcBGCAHARggBwEYIAcBGCAHARggBwEYIAcBGCAH',webm:'data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAeFEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggGETbuMU6uEHFO7a1Osggdv7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiECfYAAAAAAAFlSua0CmrgEAAAAAAAA414EBc8WI+1JaMBRsrVKcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4Q7msoA4ImwgRC6gRCagQKuAQAAAAAAAFzXgQJzxYjiPr4Xc4r/a5yBACK1nIN1bmSIgQCGhkFfT1BVU1aqg2MuoFa7hATEtACDgQLhkZ+BAbWIQL9AAAAAAABiZIEQY6KTT3B1c0hlYWQBATgBQB8AAAAAABJUw2dA1nNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjAuMTYuMTAwc3PWY8CLY8WI+1JaMBRsrVJnyKFFo4dFTkNPREVSRIeUTGF2YzYwLjMxLjEwMiBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAyLjAwMDAwMDAwMABzc9djwItjxYjiPr4Xc4r/a2fIokWjh0VOQ09ERVJEh5VMYXZjNjAuMzEuMTAyIGxpYm9wdXNnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAyLjAwODAwMDAwMAAfQ7Z1RQnngQCji4IAAIAIC+Y7I6tgo6OBAACAEAIAnQEqEAAQAABHCIWFiJmEiAICAAwNYAD+/6tQgKOKggAVgAgIrLMOxqOKggApgAgIrLMOxqOKggA9gAgIrLMOxqOKggBRgAgIrLMOxqOKggBlgAgIrLMOxqOKggB5gAgIrLMOxqOKggCNgAgIrLMOxqOKggChgAgIrLMOxqOKggC1gAgIrLMOxqOKggDJgAgIrLMOxqOKggDdgAgIrLMOxqOKggDxgAgIrLMOxqOKggEFgAgIrLMOxqOKggEZgAgIrLMOxqOKggEtgAgIrLMOxqOKggFBgAgIrLMOxqOKggFVgAgIrLMOxqOKggFpgAgIrLMOxqOKggF9gAgIrLMOxqOKggGRgAgIrLMOxqOKggGlgAgIrLMOxqOKggG5gAgIrLMOxqOKggHNgAgIrLMOxqOKggHhgAgIrLMOxqOKggH1gAgIrLMOxqOKggIJgAgIrLMOxqOKggIdgAgIrLMOxqOKggIxgAgIrLMOxqOKggJFgAgIrLMOxqOKggJZgAgIrLMOxqOKggJtgAgIrLMOxqOKggKBgAgIrLMOxqOKggKVgAgIrLMOxqOKggKpgAgIrLMOxqOKggK9gAgIrLMOxqOKggLRgAgIrLMOxqOKggLlgAgIrLMOxqOKggL5gAgIrLMOxqOKggMNgAgIrLMOxqOKggMhgAgIrLMOxqOKggM1gAgIrLMOxqOKggNJgAgIrLMOxqOKggNdgAgIrLMOxqOKggNxgAgIrLMOxqOKggOFgAgIrLMOxqOKggOZgAgIrLMOxqOKggOtgAgIrLMOxqOKggPBgAgIrLMOxqOKggPVgAgIrLMOxqOKggPpgAgIrLMOxqOZgQPoALEBAAEQEAAYADA/9AwAAAD+/6tQgKOKggP9gAgIrLMOxqOKggQRgAgIrLMOxqOKggQlgAgIrLMOxqOKggQ5gAgIrLMOxqOKggRNgAgIrLMOxqOKggRhgAgIrLMOxqOKggR1gAgIrLMOxqOKggSJgAgIrLMOxqOKggSdgAgIrLMOxqOKggSxgAgIrLMOxqOKggTFgAgIrLMOxqOKggTZgAgIrLMOxqOKggTtgAgIrLMOxqOKggUBgAgIrLMOxqOKggUVgAgIrLMOxqOKggUpgAgIrLMOxqOKggU9gAgIrLMOxqOKggVRgAgIrLMOxqOKggVlgAgIrLMOxqOKggV5gAgIrLMOxqOKggWNgAgIrLMOxqOKggWhgAgIrLMOxqOKggW1gAgIrLMOxqOKggXJgAgIrLMOxqOKggXdgAgIrLMOxqOKggXxgAgIrLMOxqOKggYFgAgIrLMOxqOKggYZgAgIrLMOxqOKggYtgAgIrLMOxqOKggZBgAgIrLMOxqOKggZVgAgIrLMOxqOKggZpgAgIrLMOxqOKggZ9gAgIrLMOxqOKggaRgAgIrLMOxqOKggalgAgIrLMOxqOKgga5gAgIrLMOxqOKggbNgAgIrLMOxqOKggbhgAgIrLMOxqOKggb1gAgIrLMOxqOKggcJgAgIrLMOxqOKggcdgAgIrLMOxqOKggcxgAgIrLMOxqOKggdFgAgIrLMOxqOKggdZgAgIrLMOxqOKggdtgAgIrLMOxqOKggeBgAgIrLMOxqOKggeVgAgIrLMOxqOKggepgAgIrLMOxqOKgge9gAgIrLMOxqCToYqCB9EACAissw7GdaKEAM3+YBxTu2uRu4+zgQC3iveBAfGCAmDwgRA='};
let rdKA=null;
function rdWakeVideo(on){
 if(on&&!rdKA){rdKA=document.createElement('video');rdKA.muted=true;rdKA.defaultMuted=true;rdKA.loop=true;rdKA.playsInline=true;
  rdKA.setAttribute('muted','');rdKA.setAttribute('playsinline','');rdKA.setAttribute('aria-hidden','true');rdKA.tabIndex=-1;
  rdKA.style.cssText='position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';
  rdKA.src=rdKA.canPlayType('video/mp4')?RD_KA.mp4:RD_KA.webm;document.body.append(rdKA)}
 if(!rdKA)return;if(on){const p=rdKA.play();if(p&&p.catch)p.catch(()=>{})}else rdKA.pause()}
const rdWakeLockOK=()=>!!navigator.wakeLock&&window.isSecureContext;
async function rdWake(){
 if(!RD.open||!RS.wake||document.hidden||RD.wl)return;
 if(!rdWakeLockOK()){rdWakeVideo(true);return}
 try{RD.wl=await navigator.wakeLock.request('screen');RD.wl.addEventListener('release',()=>{RD.wl=null})}catch(e){RD.wl=null;rdWakeVideo(true)}}
function rdWakeOff(){try{RD.wl&&RD.wl.release()}catch(e){}RD.wl=null;rdWakeVideo(false)}
const rdWakeOK=()=>true;

// ---- time spent in the reader counts as reading (shows in the calendar and your year) ----
const RD_IDLE=3*60e3;
function rdActive(){RD.lastAct=Date.now()}
function rdTick(){if(!RD.open||document.hidden)return;const now=Date.now();
 if(RD.speaking||RD.auto||now-(RD.lastAct||0)<RD_IDLE)RD.actMs=(RD.actMs||0)+(now-(RD.tickAt||now));RD.tickAt=now;
 if(RD.actMs>=5*60e3)rdLogTime()}
async function rdLogTime(){
 const ms=RD.actMs||0,m=Math.floor(ms/60000);if(m<1||!RS.log||!canEdit)return;
 const b=rdBook();if(!b||(typeof timerNow!=='undefined'&&timerNow&&timerNow.id===RD.id)){RD.actMs=0;return}
 RD.actMs=ms-m*60000;const d=today(),p1=Math.round(rdOverall()*1000)/10,ss=[...(RD.sess||b.sessions||[])];
 const k=ss.findIndex(x=>x.d===d&&x.r);
 if(k>=0)ss[k]={...ss[k],m:ss[k].m+m,p1};else ss.push({d,m,p0:RD.p0??p1,p1,r:1});
 // saved together with your place, so neither write undoes the other
 RD.sess=ss;await rdSavePos(true)}
setInterval(rdTick,15000);
['pointerdown','keydown','wheel','touchstart'].forEach(t=>rdEl().addEventListener(t,rdActive,{passive:true}));

// ---- auto-scroll: the page moves on by itself ----
function rdAutoRate(){return Math.max(1,Math.min(10,Number(RS.auto)||4))}
function rdAutoStart(){if(!RD.doc)return;if(RD.speaking)rdSpeakStop();RD.auto=true;$('rdAuto').hidden=false;rdAutoDraw();RD.autoT0=performance.now();RD.autoAt=performance.now();rdShowChrome(false);requestAnimationFrame(rdAutoStep)}
function rdAutoStop(){if(!RD.auto)return;RD.auto=false;RD.autoPaused=false;RD.autoPageAt=0;$('rdAuto').hidden=true;cancelAnimationFrame(RD.autoRaf);if(RD.open)rdShowChrome(true)}
function rdAutoDraw(){$('rdAutoSpd').textContent=rdAutoRate();$('rdAutoPause').textContent=RD.autoPaused?'▶':'❚❚';$('rdAutoPause').setAttribute('aria-label',RD.autoPaused?'Resume':'Pause');$('rdAutoPause').title=RD.autoPaused?'Resume':'Pause'}
function rdAutoStep(t){
 if(!RD.auto||!RD.open)return;RD.autoRaf=requestAnimationFrame(rdAutoStep);
 const dt=Math.min(.25,(t-(RD.autoLast||t))/1000);RD.autoLast=t;if(RD.autoPaused||RD.busy||document.hidden||!RD.flow&&!RD.cv)return;
 if(RD.scroll){const v=RD.view;RD.autoAcc=(RD.autoAcc||0)+rdAutoRate()*7*dt;const px=Math.floor(RD.autoAcc);if(px<1)return;RD.autoAcc-=px;
  v.style.scrollBehavior='auto';const before=v.scrollTop;v.scrollTop+=px;
  if(v.scrollTop===before&&v.scrollTop+v.clientHeight>=v.scrollHeight-2){if(!RD.cv&&RD.s<RD.doc.spine.length-1)rdLoadChapter(RD.s+1);else{rdAutoStop();rdEndReached()}}return}
 // pages: time per page from your reading speed, faster or slower with the setting
 if(!RD.autoPageAt)RD.autoPageAt=t;
 const words=RD.doc.kind==='pics'?0:RD.chLen/5.8/(RD.pages||1);
 const secs=RD.doc.kind==='pics'?Math.max(2,24/rdAutoRate()*2):Math.max(3,Math.min(300,words/(RS.wpm||250)*60*4/rdAutoRate()));
 if(t-RD.autoPageAt>=secs*1000){RD.autoPageAt=t;if(RD.cv?cvAtEnd():RD.page>=RD.pages-1&&RD.s>=RD.doc.spine.length-1){rdAutoStop();rdEndReached();return}rdNext()}}
function rdAutoToggle(){RD.auto?rdAutoStop():rdAutoStart()}

// ---- go to a page, a percentage or a chapter ----
const rdFold=t=>String(t||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
function rdGotoOptions(q){
 const b=rdBook(),out=[];q=q.trim();if(!q||!RD.doc)return out;
 const num=q.match(/^\D*?(\d+(?:[.,]\d+)?)\s*(%?)\s*$/);
 const pics=RD.doc.kind==='pics',pages=pics?RD.doc.pageCount:(b&&b.pages)||0;
 if(num){const n=Number(num[1].replace(',','.'));
  if(num[2]==='%'||!pages){if(n>=0&&n<=100)out.push({label:`${n}%`,x:n/100})}
  else{if(n>=1&&n<=pages)out.push({label:`Page ${Math.round(n)} of ${pages}`,x:pics?null:(n-1)/pages,pg:pics?Math.round(n)-1:null});if(n<=100)out.push({label:`${n}%`,x:n/100})}}
 const f=rdFold(q),named=[];
 if(f.length>=2)RD.doc.toc.forEach((t,i)=>{if(out.length+named.length<9&&rdFold(t.label).includes(f))named.push({label:t.label,toc:i})});
 // "chapter 12" is a chapter before it's a page, and Chapter 1 comes before Chapter 10
 const whole=x=>rdFold(x.label)===f||new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}])','u').test(rdFold(x.label));
 named.sort((x,y)=>whole(y)-whole(x));return /^\D*\p{L}/u.test(q)?[...named,...out]:[...out,...named]}
async function rdGotoPick(o){rdHidePop();
 if(o.toc!=null){const x=RD.doc.toc[o.toc];await rdJump(()=>rdLoadChapter(x.s,{frag:x.frag}));return}
 if(o.pg!=null){if(RD.cv)await rdJump(()=>cvGo(o.pg));return}
 const [s,f]=rdFromOverall(Math.max(0,Math.min(.999,o.x)));await rdJump(()=>s!==RD.s?rdLoadChapter(s,{f}):rdGo(Math.round(f*RD.pages),true,f))}
function rdGoto(){if(!RD.doc)return;if(RD.full)rdShowChrome(true);const b=rdBook(),pics=RD.doc.kind==='pics',pages=pics?RD.doc.pageCount:(b&&b.pages)||0;
 rdPop(`<form class="rdgoto"><b>Go to</b><input type="text" autocomplete="off" aria-label="Go to" placeholder="${pages?'A page, a percentage or a chapter':'A percentage or a chapter'}"><ul class="rdgol" role="listbox"></ul></form>`,$('rdPct').getBoundingClientRect());
 const f=$('rdPop').querySelector('form'),inp=f.querySelector('input'),ul=f.querySelector('ul');let opts=[];
 const draw=()=>{opts=rdGotoOptions(inp.value);ul.innerHTML=opts.map((o,i)=>`<li><button type="button" data-go="${i}">${esc(o.label)}</button></li>`).join('')||(inp.value.trim()?'<li class="hint">Nothing matches.</li>':'')};
 inp.addEventListener('input',draw);ul.addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)rdGotoPick(opts[+b.dataset.go])});
 f.onsubmit=e=>{e.preventDefault();if(opts[0])rdGotoPick(opts[0])};setTimeout(()=>inp.focus(),20)}

// ---- keyboard shortcuts ----
const RD_KEYS=[['→ ← · Space','Next and previous page'],['] [','Next and previous chapter'],['Home End','Start and end of the chapter'],['G','Go to a page, percentage or chapter'],['Backspace','Back to where you were, after a jump'],
 ['T','Contents'],['/','Search'],['N','Highlights and notes'],['M','Bookmarks'],['B','Bookmark this page'],['R','Read aloud'],['A','Auto-scroll'],['+ −','Text size, or zoom in comics'],['0','Whole page (comics)'],['V','Panel view (comics)'],['F','Full screen'],['?','These shortcuts'],['Esc','Close']];
function rdKeysShow(){const d=$('rdKeys');d.hidden=false;
 d.querySelector('tbody').innerHTML=RD_KEYS.map(([k,t])=>`<tr><td>${k.split(' ').map(x=>x==='·'?' ':`<kbd>${esc(x)}</kbd>`).join(' ')}</td><td>${esc(t)}</td></tr>`).join('');
 setTimeout(()=>$('rdKeysClose').focus(),20)}
function rdKeysHide(){$('rdKeys').hidden=true;$('rdStage').focus()}

// ---- reading settings ----
function rdRenderSettings(){
 const v=rdVoiceList(rdVoices(),[rdSpeechLang(),document.documentElement.lang||'en'],RS.voice);rdLoadOD();
 $('rdSet').innerHTML=`<div class="rdsetg" data-text><span class="lab">Font</span><div class="chips">${Object.entries(RD_FONTS).map(([k,[n,f]])=>`<button type="button" data-font="${k}" aria-pressed="${RS.font===k}" style="font-family:${esc(f)}">${esc(n)}</button>`).join('')}</div></div>
 <div class="rdsetg" data-text><span class="lab">Size</span><div class="rng"><button type="button" data-step="size:-1" aria-label="Smaller text">A−</button><input type="range" min="12" max="36" step="1" value="${RS.size}" data-r="size" aria-label="Text size"><button type="button" data-step="size:1" aria-label="Larger text">A+</button><output>${RS.size}px</output></div></div>
 <div class="rdsetg" data-text><span class="lab">Line spacing</span><div class="rng"><input type="range" min="1.1" max="2.4" step="0.05" value="${RS.lh}" data-r="lh" aria-label="Line spacing"><output>${RS.lh.toFixed(2)}</output></div></div>
 <div class="rdsetg" data-text><span class="lab">Margins</span><div class="rng"><input type="range" min="0" max="22" step="1" value="${RS.margin}" data-r="margin" aria-label="Margins"><output>${RS.margin}%</output></div></div>
 <div class="rdsetg" data-text><span class="lab">Layout</span><div class="seg2">${[['auto','Auto'],['single','One page'],['double','Two pages'],['scroll','Scroll']].map(([k,n])=>`<button type="button" data-layout="${k}" aria-pressed="${RS.layout===k}">${n}</button>`).join('')}</div></div>
 <div class="rdsetg" data-text><span class="lab">Text</span><div class="seg2"><button type="button" data-align="left" aria-pressed="${RS.align==='left'}">Ragged</button><button type="button" data-align="justify" aria-pressed="${RS.align==='justify'}">Justified</button></div>
  <div class="seg2"><button type="button" data-indent="1" aria-pressed="${!!RS.indent}">Indented paragraphs</button><button type="button" data-indent="0" aria-pressed="${!RS.indent}">Spaced</button></div>
  <label class="tog"><input type="checkbox" data-hyph ${RS.hyph?'checked':''}> Hyphenate words</label>
  <label class="tog"><input type="checkbox" data-tidy ${RS.tidy?'checked':''}> Tidy each book’s layout</label>
  <span class="hint" style="margin:0;font-size:12.5px">Chapter titles, centred lines and scene breaks look the same in every book. Turn off to see a book’s paragraphs just as they come.</span></div>
 <div class="rdsetg" data-pics><span class="lab">Comics and PDFs</span>
  <div class="seg2" role="group" aria-label="Layout">${[['auto','Auto'],['single','One page'],['double','Two pages'],['strip','Webtoon strip']].map(([k,n])=>`<button type="button" data-cl="${k}" aria-pressed="${(RS.clayout||'auto')===k}">${n}</button>`).join('')}</div>
  <div class="seg2" role="group" aria-label="Fit">${[['page','Fit page'],['width','Fit width'],['actual','Actual size']].map(([k,n])=>`<button type="button" data-cfit="${k}" aria-pressed="${cvFitNow()===k}">${n}</button>`).join('')}</div>
  <div class="seg2" role="group" aria-label="Reading direction"><button type="button" data-rtl="0" aria-pressed="${!cvRTLNow()}">Left to right</button><button type="button" data-rtl="1" aria-pressed="${cvRTLNow()}">Right to left (manga)</button></div>
  <div class="seg2" role="group" aria-label="Two-page spreads"><button type="button" data-pair="0" aria-pressed="${cvCoverAloneNow()}">Cover on its own</button><button type="button" data-pair="1" aria-pressed="${!cvCoverAloneNow()}">Pair from page 1</button></div>
  <div class="seg2" role="group" aria-label="Around the page">${[['page','Page colour'],['gray','Gray'],['black','Black']].map(([k,n])=>`<button type="button" data-cbg="${k}" aria-pressed="${(RS.cbg||'page')===k}">${n}</button>`).join('')}</div>
  <label class="tog"><input type="checkbox" data-ctrim ${RS.ctrim?'checked':''}> Trim white borders from scanned pages</label>
  <label class="tog"><input type="checkbox" data-cnext ${RS.cnext!==false?'checked':''}> Go on to the next issue at the end of one</label>
  <span class="hint" style="margin:0;font-size:12.5px">Zoom with Ctrl and the wheel, a pinch, + and −, or a double tap. Direction and spreads are kept for each book.</span></div>
 <div class="rdsetg"><span class="lab">Page</span><div class="pagec">${Object.entries(RD_THEMES).map(([k,[n,bg,ink]])=>`<button type="button" data-pt="${k}" aria-pressed="${RS.theme===k}" style="${k==='match'?'background:var(--bg);color:var(--ink)':`background:${bg};color:${ink}`}"><span>Aa</span>${esc(n)}</button>`).join('')}</div>
  <div class="rng"><span aria-hidden="true">☼</span><input type="range" min="35" max="100" step="1" value="${RS.bright}" data-r="bright" aria-label="Brightness"><output>${RS.bright}%</output></div></div>
 ${v.length?`<div class="rdsetg" data-text data-speech><span class="lab">Read aloud</span><select data-voice aria-label="Voice"><option value="">Default voice</option>${v.map(x=>`<option value="${esc(x.voiceURI)}"${x.voiceURI===RS.voice?' selected':''}>${esc(x.name)} (${esc(x.lang)})</option>`).join('')}</select>
  <div class="rng"><span>Speed</span><input type="range" min="0.6" max="2" step="0.1" value="${RS.rate}" data-r="rate" aria-label="Reading speed"><output>${(RS.rate||1).toFixed(1)}×</output></div>
  ${rdHasWordHl()?`<label class="tog"><input type="checkbox" data-words ${RS.words!==false?'checked':''}> Highlight each word as it’s read</label>`:''}
  <label class="rdsel"><span>Sleep timer</span><select data-sleep aria-label="Sleep timer">${[[0,'Off'],[15,'15 minutes'],[30,'30 minutes'],[45,'45 minutes'],[60,'1 hour'],['ch','End of chapter']].map(([k,n])=>`<option value="${k}"${String(RS.sleep||0)===String(k)?' selected':''}>${n}</option>`).join('')}</select></label></div>`:''}
 <div class="rdsetg"><span class="lab">Auto-scroll</span><div class="rng"><button type="button" data-autogo>${RD.auto?'Stop auto-scroll':'Start auto-scroll'}</button><span>Speed</span><input type="range" min="1" max="10" step="1" value="${rdAutoRate()}" data-r="auto" aria-label="Auto-scroll speed"><output>${rdAutoRate()}</output></div>
  <span class="hint" style="margin:0;font-size:12.5px">Turns the pages (or scrolls) for you. Press A to start or stop.</span></div>
 <div class="rdsetg"><span class="lab">Tapping the sides of the page</span><div class="seg2">${[['normal','Left back, right forward'],['reverse','Left forward, right back'],['forward','Both go forward'],['off','Off']].map(([k,n])=>`<button type="button" data-tap="${k}" aria-pressed="${(RS.tap||'normal')===k}">${n}</button>`).join('')}</div></div>
 <div class="rdsetg"><span class="lab">While reading</span>
  <label class="tog"><input type="checkbox" data-wake ${RS.wake?'checked':''}> Keep the screen on</label>
  <label class="tog"><input type="checkbox" data-log ${RS.log!==false?'checked':''}> Count time in the reader toward your reading stats</label></div>
 <div class="rdsetg" data-text><span class="lab">Remove text from books</span><textarea data-strip rows="3" placeholder="One phrase per line" aria-label="Text to remove from books, one phrase per line">${esc(RS.strip||'')}</textarea><span class="hint" style="margin:0;font-size:12.5px">Hidden wherever it appears in a book, its contents and its file name. One per line.</span></div>
 <div class="row"><button type="button" class="lnk" data-reset>Reset to defaults</button><button type="button" class="lnk" data-keys>Keyboard shortcuts</button></div>`;
}
let rdRelayT=0,rdStripT=0;
async function rdRelayout(keep=true){
 if(RD.cv){cvBuild(true);rdUpdateChrome();return}
 if(!RD.flow)return;
 // a chapter still loading lays itself out at the end; laying out now would note where the half-loaded page is
 // and go back there after the load had gone to your place (it opened at the chapter's start)
 if(RD.busy){RD.relayLater=true;return}
 // laid out again before you've moved: still from the words you were at, so going back and forth between sizes doesn't creep
 const tok=RD.loadTok,pend=RD.pendF,anc=RD.anchor,off=keep&&pend==null?(anc&&anc.tok===tok&&anc.key===rdPlaceKey()?anc.off:rdPageStartOffset()):0;
 RD.root.querySelector('style').textContent=rdCSS();await rdLayout();
 if(!RD.open||!RD.doc||RD.loadTok!==tok||RD.busy)return; // closed, or another chapter asked for, while laying out
 if(pend!=null)rdGo(Math.round(pend*RD.pages),true,pend);else if(keep){rdGoOffset(off);RD.anchor=RD.scroll?null:{tok,key:rdPlaceKey(),off}}rdUpdateChrome()}
function rdSet(k,v,instant){RS[k]=v;rdSaveSettings();
 if(k==='theme'||k==='bright'){rdApplyTheme();if(k==='theme')rdRenderSettings();return}
 if(['rate','voice','words','sleep','wake','log','tap','auto'].includes(k)){if(k==='wake'){v?rdWake():rdWakeOff()}
  if(k==='sleep'&&RD.speaking)RD.sleepAt=Number(v)>0?Date.now()+Number(v)*60000:0;if(k==='auto'&&RD.auto)rdAutoDraw();return}
 clearTimeout(rdRelayT);rdRelayT=setTimeout(()=>rdRelayout(),instant?0:120)}
$('rdSet').addEventListener('click',e=>{
 const t=e.target.closest('button,[data-hyph]');if(!t||t.matches('[data-hyph]'))return;
 if(t.dataset.font){rdSet('font',t.dataset.font,true);rdRenderSettings();return}
 if(t.dataset.tap){rdSet('tap',t.dataset.tap);rdRenderSettings();return}
 if(t.dataset.cl){RS.clayout=t.dataset.cl;rdSaveSettings();if(RD.cv)cvBuild(true);rdRenderSettings();return}
 if(t.dataset.cfit){RS.cfit=t.dataset.cfit;if(RS.cfit!=='page'&&RS.cpanel){RS.cpanel=false;$('rdPanels').setAttribute('aria-pressed','false');if(RD.cv){RD.cv.pi=null;RD.cv.el.classList.remove('panelled');RD.cv.el.querySelector('.cvmask')?.remove()}}rdSaveSettings();if(RD.cv)cvBuild(true);rdRenderSettings();return}
 if(t.dataset.cbg){RS.cbg=t.dataset.cbg;rdSaveSettings();if(RD.cv)RD.cv.el.dataset.bg=RS.cbg;rdRenderSettings();return}
 if(t.dataset.rtl){if(RD.cv){cvSetBookPref('rtl',t.dataset.rtl==='1');RD.cv.seams=null;cvBuild(true)}rdRenderSettings();return}
 if(t.dataset.pair){if(RD.cv){cvSetBookPref('pair',t.dataset.pair==='1');cvBuild(true)}rdRenderSettings();return}
 if('autogo' in t.dataset){$('rdSet').hidden=true;$('rdAa').setAttribute('aria-pressed','false');rdAutoToggle();return}
 if('keys' in t.dataset){$('rdSet').hidden=true;$('rdAa').setAttribute('aria-pressed','false');rdKeysShow();return}
 if(t.dataset.layout){rdSet('layout',t.dataset.layout,true);rdRenderSettings();return}
 if(t.dataset.align){rdSet('align',t.dataset.align,true);rdRenderSettings();return}
 if(t.dataset.indent){rdSet('indent',t.dataset.indent==='1',true);rdRenderSettings();return}
 if(t.dataset.pt){rdSet('theme',t.dataset.pt);return}
 if(t.dataset.step){const [k,d]=t.dataset.step.split(':');rdSet(k,Math.max(12,Math.min(36,RS[k]+Number(d))),true);rdRenderSettings();return}
 if('reset' in t.dataset){const w=RS.wpm,st=RS.strip;RS={...RD_DEF,wpm:w,strip:st};rdSaveSettings();rdApplyTheme();rdRelayout();rdRenderSettings();return}
});
$('rdSet').addEventListener('input',e=>{const r=e.target.closest('[data-r]');
 if(r){const k=r.dataset.r,v=Number(r.value);const o=r.parentElement.querySelector('output');
  if(o)o.textContent=k==='size'?v+'px':k==='lh'?v.toFixed(2):k==='rate'?v.toFixed(1)+'×':k==='auto'?String(v):v+'%';rdSet(k,v);return}
 if(e.target.matches('[data-hyph]'))rdSet('hyph',e.target.checked,true);
 if(e.target.matches('[data-tidy]')){RS.tidy=e.target.checked;rdSaveSettings();if(RD.open&&RD.flow&&RD.doc&&RD.doc.kind==='epub'){const f=RD.f;rdLoadChapter(RD.s,{f})}}
 if(e.target.matches('[data-words]')){rdSet('words',e.target.checked);if(!e.target.checked)rdWordClear()}
 if(e.target.matches('[data-wake]'))rdSet('wake',e.target.checked);
 if(e.target.matches('[data-ctrim]')){RS.ctrim=e.target.checked;rdSaveSettings();if(RD.cv)cvBuild(true)}
 if(e.target.matches('[data-cnext]')){RS.cnext=e.target.checked;rdSaveSettings();if(RD.cv&&!$('rdEnd').hidden)rdEndReached()}
 if(e.target.matches('[data-log]'))rdSet('log',e.target.checked);
 if(e.target.matches('[data-strip]')){RS.strip=e.target.value.slice(0,2000);rdSaveSettings();clearTimeout(rdStripT);rdStripT=setTimeout(()=>{if(RD.open&&RD.flow){const f=RD.f;rdLoadChapter(RD.s,{f})}},700)}
 if(e.target.matches('[data-voice]'))rdSet('voice',e.target.value)});
$('rdSet').addEventListener('change',e=>{if(e.target.matches('[data-voice]'))rdSet('voice',e.target.value);
 if(e.target.matches('[data-sleep]')){const v=e.target.value;rdSet('sleep',v==='ch'?'ch':Number(v)||0)}});
try{speechSynthesis.onvoiceschanged=()=>{if(!$('rdSet').hidden)rdRenderSettings()}}catch(e){}

// ---- controls ----
$('rdClose').onclick=closeReader;
$('rdNextBtn').onclick=()=>rdNext();$('rdPrevBtn').onclick=()=>rdPrev();
$('rdAa').onclick=()=>{const s=$('rdSet');s.hidden=!s.hidden;$('rdAa').setAttribute('aria-pressed',String(!s.hidden));if(!s.hidden)rdRenderSettings()};
document.querySelectorAll('#reader [data-panel]').forEach(b=>b.onclick=()=>{delete $('rdPanelBody').dataset.scrolled;$('rdPanelBody').innerHTML='';
 rdOpenPanel(b.dataset.panel==='toc'&&RD.panel!=='pages'&&RD.panel!=='toc'?rdTocTab():b.dataset.panel==='toc'&&RD.panel==='pages'?'pages':b.dataset.panel)});
$('rdPanelClose').onclick=()=>rdOpenPanel('');
$('rdSpeak').onclick=rdSpeak;
$('rdPanels').onclick=()=>{cvSetPanel(!RS.cpanel);toast(RS.cpanel?'Panel view: one panel at a time. Tap or use the arrow keys to move on.':'Panel view off.')};
$('rdFull').onclick=rdFullToggle;
$('rdMark').onclick=async()=>{const b=rdBook();if(!b||!canEdit||!RD.doc)return;const m=rdMarkHere();
 const bm=m?(b.bm||[]).filter(x=>x.id!==m.id):[...(b.bm||[]),{id:newId(),s:RD.s,f:RD.f,p:Math.round(rdOverall()*1000)/10,label:RD.cv?`Page ${RD.cv.i+1}`:rdPageText().slice(0,120),at:new Date().toISOString()}];
 await put(RD.id,clean({...b,bm}));rdUpdateChrome();toast(m?'Bookmark removed.':'Page bookmarked.')};
$('rdSlider').addEventListener('change',async e=>{const [s,f]=rdFromOverall(Number(e.target.value)/1000);await rdJump(()=>s!==RD.s?rdLoadChapter(s,{f}):rdGo(Math.round(f*RD.pages),true,f))});
$('rdBack').onclick=()=>rdBack();
$('rdSlider').addEventListener('input',e=>{$('rdPct').textContent=Math.round(Number(e.target.value)/10)+'%';
 // comics and PDFs: a look at the page you'd land on
 if(RD.cv&&RD.doc&&RD.doc.thumb){const v=Number(e.target.value)/1000,[s,f]=rdFromOverall(v),i=Math.max(0,Math.min(RD.doc.pageCount-1,s*PIC_GROUP+Math.round(f*(RD.doc.sizes[s]||1))));
  const pk=$('rdPeek'),sl=e.target.getBoundingClientRect(),bar=pk.parentElement.getBoundingClientRect();pk.hidden=false;pk.style.left=Math.max(0,Math.min(bar.width-110,sl.left-bar.left+v*sl.width-55))+'px';
  pk.querySelector('span').textContent=String(i+1);pk.dataset.i=i;RD.doc.thumb(i).then(u=>{if(pk.dataset.i===String(i))pk.querySelector('img').src=u}).catch(()=>{})}});
['change','pointerup','blur'].forEach(t=>$('rdSlider').addEventListener(t,()=>{$('rdPeek').hidden=true}));
$('rdEndDone').onclick=async()=>{await markDone(RD.id);$('rdEndDone').hidden=true};
$('rdEndClose').onclick=closeReader;
$('rdEndNext').onclick=()=>{const id=$('rdEndNext').dataset.id,nb=id&&books.get(id);if(!nb)return;closeReader();if(nb.file)openReader(id);else openBook(id)};
$('rdStage').addEventListener('pointerup',e=>{setTimeout(()=>{if(!RD.flow&&!RD.cv)return;const s=rdSelOffsets();if(s)rdSelMenu();else if(!$('rdPop').contains(document.activeElement)&&!e.target.closest('#rdPop'))0},10)});
document.addEventListener('pointerdown',e=>{if(!RD.open)return;if(!e.target.closest('#rdPop')&&!$('rdPop').hidden&&!$('rdPop').querySelector('textarea'))rdHidePop();
 if(!e.target.closest('#rdSet,#rdAa')&&!$('rdSet').hidden){$('rdSet').hidden=true;$('rdAa').setAttribute('aria-pressed','false')}},true);
// hidden bars come back when the pointer nears the top or bottom edge
rdEl().addEventListener('mousemove',e=>{if(RD.chrome)return;const r=rdEl().getBoundingClientRect();if(e.clientY-r.top<70||r.bottom-e.clientY<70)rdShowChrome(true)});
['pointermove','pointerdown'].forEach(t=>rdEl().addEventListener(t,e=>{rdMouseY=e.pointerType==='mouse'?e.clientY:-1},{capture:true,passive:true}));
rdEl().addEventListener('pointerleave',()=>{rdMouseY=-1});
// using the bars keeps them a little longer
document.querySelectorAll('#reader .rdbar').forEach(b=>['pointerdown','input','focusin'].forEach(t=>b.addEventListener(t,()=>{if(RD.full)rdShowChrome(true)})));
// swipes
let rdTouch=null;
// a wide table or equation under the finger or the wheel, which moves sideways itself
const rdWideAt=e=>(e.composedPath?e.composedPath():[]).find(x=>x.classList&&x.classList.contains('wide'))||null;
const rdAtTop=()=>RD.view.scrollTop<=2,rdAtBottom=()=>RD.view.scrollTop+RD.view.clientHeight>=RD.view.scrollHeight-4;
$('rdStage').addEventListener('touchstart',e=>{if(e.touches.length===1)rdTouch={x:e.touches[0].clientX,y:e.touches[0].clientY,t:Date.now(),wide:rdWideAt(e),top:RD.scroll&&RD.flow&&rdAtTop(),bot:RD.scroll&&RD.flow&&rdAtBottom()};else rdTouch=null},{passive:true});
$('rdStage').addEventListener('touchend',e=>{if(!rdTouch||RD.cv)return;const t=e.changedTouches[0],dx=t.clientX-rdTouch.x,dy=t.clientY-rdTouch.y;
 // scroll layout: pulling on past the end (or the start) goes to the next chapter (or the one before)
 if(RD.scroll){const w=rdTouch,sel=rdGetSel();rdTouch=null;if(w.wide||RD.busy||Math.abs(dy)<80||Math.abs(dy)<Math.abs(dx)*1.5||sel&&!sel.isCollapsed)return;
  if(dy<0&&w.bot)rdNext();else if(dy>0&&w.top)rdPrev();else rdMoved();return}
 if(rdTouch.wide){rdTouch=null;return}
 if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5&&Date.now()-rdTouch.t<700){dx<0?rdNext():rdPrev();e.preventDefault()}rdTouch=null});
let rdWheelAt=0;
// scroll layout: rolling on at the end of a chapter goes to the next one, at its start to the one before. It takes a new
// roll of the wheel (or a long push), so a fast scroll stops at the end instead of flying past it.
const rdRoll={at:0,dn:false,sum:0,edge:false,used:false};
function rdWheelEdge(e,d){if(e.ctrlKey||!RD.flow||!d)return;const w=rdRoll,now=performance.now(),dn=d>0,edge=dn?rdAtBottom():rdAtTop();
 if(now-w.at>180||w.dn!==dn)Object.assign(w,{sum:0,edge,used:false});w.at=now;w.dn=dn;
 if(!edge){RD.landed=null;RD.peek=false;return}
 if(w.used||RD.busy)return;w.sum+=Math.abs(d);if(w.edge||w.sum>1500){w.used=true;dn?rdNext():rdPrev()}}
$('rdStage').addEventListener('wheel',e=>{if(!RD.open||RD.cv)return;const side=Math.abs(e.deltaX)>=Math.abs(e.deltaY)||e.shiftKey,d=side?e.deltaX||e.deltaY:e.deltaY,wide=rdWideAt(e);
 if(wide&&(side||(d>0?wide.scrollTop+wide.clientHeight<wide.scrollHeight-1:wide.scrollTop>0)))return;
 if(RD.scroll){if(!side)rdWheelEdge(e,d);return}if(Math.abs(d)<8)return;e.preventDefault();
 const now=Date.now();if(now-rdWheelAt<380)return;rdWheelAt=now;d>0?rdNext():rdPrev()},{passive:false});
document.addEventListener('keydown',e=>{
 if(!RD.open)return;const typing=e.target.closest&&e.target.closest('input,textarea,select');
 if(e.key==='Escape'){if(!$('rdKeys').hidden){rdKeysHide();return}if(!$('rdPop').hidden){rdHidePop();return}if(!$('rdSet').hidden){$('rdSet').hidden=true;return}if(RD.panel){rdOpenPanel('');return}if(RD.auto){rdAutoStop();return}if(document.fullscreenElement||RD.barsOff){rdFullToggle();return}closeReader();e.stopImmediatePropagation();return}
 if(e.key==='Tab'&&RD.full)rdShowChrome(true);
 if(typing||e.ctrlKey||e.metaKey||e.altKey)return;
 if(!$('rdKeys').hidden){if(e.key==='?'){e.preventDefault();rdKeysHide()}return}
 const words=!RD.cv||cvHasText(); // (a PDF with words has these too)
 // a wide table or equation that has the focus moves sideways with the arrow keys
 if((e.key==='ArrowLeft'||e.key==='ArrowRight')&&RD.root&&RD.root.activeElement&&RD.root.activeElement.classList.contains('wide'))return;
 // manga: the arrow keys follow the pages, so ← goes forward
 const key=RD.cv&&cvRTL()&&(e.key==='ArrowLeft'||e.key==='ArrowRight')?(e.key==='ArrowLeft'?'ArrowRight':'ArrowLeft'):e.key;
 if(['ArrowRight','PageDown',' '].includes(key)&&!(key===' '&&e.shiftKey)){e.preventDefault();rdNext()}
 else if(['ArrowLeft','PageUp'].includes(key)||(key===' '&&e.shiftKey)){e.preventDefault();rdPrev()}
 else if(RD.cv&&(e.key==='+'||e.key==='=')){e.preventDefault();cvZoomBy(1.25)}else if(RD.cv&&e.key==='-'){e.preventDefault();cvZoomBy(.8)}else if(RD.cv&&e.key==='0'){cvResetZoom()}
 else if(e.key==='Backspace'){e.preventDefault();rdBack()}
 else if(RD.cv&&(e.key==='Home'||e.key==='End')){e.preventDefault();rdJump(()=>cvGo(e.key==='Home'?0:RD.doc.pageCount-1))}
 else if(e.key==='Home'){e.preventDefault();rdGo(0)}else if(e.key==='End'){e.preventDefault();rdGoEnd()}
 else if(e.key==='+'||e.key==='='){rdSet('size',Math.min(36,RS.size+1),true)}else if(e.key==='-'){rdSet('size',Math.max(12,RS.size-1),true)}
 else if(e.key==='b'||e.key==='B')$('rdMark').click();else if(e.key==='t'||e.key==='T')rdOpenPanel(rdTocTab());else if(e.key==='/'&&words){e.preventDefault();rdOpenPanel('search')}
 else if(e.key==='f'||e.key==='F')$('rdFull').click();
 else if(RD.cv&&(e.key==='v'||e.key==='V')&&!$('rdPanels').hidden)$('rdPanels').click();
 else if(e.key===']'){e.preventDefault();if(RD.doc&&RD.s<RD.doc.spine.length-1)rdLoadChapter(RD.s+1)}else if(e.key==='['){e.preventDefault();if(RD.s>0)rdLoadChapter(RD.s-1)}
 else if(e.key==='n'||e.key==='N'){if(words)rdOpenPanel('notes')}else if(e.key==='m'||e.key==='M')rdOpenPanel('marks')
 else if(e.key==='r'||e.key==='R'){if(words)rdSpeak()}else if(e.key==='a'||e.key==='A')rdAutoToggle()
 else if(e.key==='g'||e.key==='G'){e.preventDefault();rdGoto()}else if(e.key==='?'){e.preventDefault();rdKeysShow()}
},true);
new ResizeObserver(()=>{if(RD.open&&RD.cv){clearTimeout(rdRelayT);rdRelayT=setTimeout(()=>{if(RD.cv)cvBuild(true)},150);return}if(RD.open&&RD.flow){clearTimeout(rdRelayT);rdRelayT=setTimeout(()=>rdRelayout(),150)}}).observe($('rdStage'));
addEventListener('pagehide',()=>{if(RD.open){rdTick();rdLogTime();rdSavePos(true)}});
document.addEventListener('visibilitychange',()=>{if(!RD.open)return;if(document.hidden){rdTick();rdLogTime();rdSavePos(true)}else{RD.tickAt=Date.now();rdWake()}});
// a word picked by long-press on a phone gets the menu too
let rdSelT=0;document.addEventListener('selectionchange',()=>{if(!RD.open)return;clearTimeout(rdSelT);rdSelT=setTimeout(()=>{if((RD.flow||RD.cv)&&$('rdPop').hidden&&rdSelOffsets())rdSelMenu()},450)});
// auto-scroll controls
$('rdAutoSlow').onclick=()=>{RS.auto=Math.max(1,rdAutoRate()-1);rdSaveSettings();rdAutoDraw()};
$('rdAutoFast').onclick=()=>{RS.auto=Math.min(10,rdAutoRate()+1);rdSaveSettings();rdAutoDraw()};
$('rdAutoPause').onclick=()=>{RD.autoPaused=!RD.autoPaused;RD.autoPageAt=performance.now();rdAutoDraw()};
$('rdAutoStop').onclick=()=>rdAutoStop();
$('rdKeysClose').onclick=rdKeysHide;
$('rdPct').onclick=()=>rdGoto();

// ---- attaching a file to a book (book card) ----
let pendingFile=null;
function rdDrawRow(){
 const b=editing&&books.get(editing),f=(b&&b.file)||pendingFile;
 $('rdRow').hidden=!canEdit&&!f;
 $('rdFileTxt').textContent=f?`${stripName(f.name||'')||'Book file'} · ${FILE_KIND_NAME[f.type]||'Text'} · ${(f.size/1048576).toFixed(1)} MB`:'Attach an EPUB, PDF, comic (CBZ, CBR, CB7) or text file to read this book here, or an audiobook (MP3, M4B) to listen.';
 const au=!!f&&f.type==='audio';$('rdOpen').textContent=au?'🎧 Listen':'📖 Read';$('rdRowH').textContent=au?'Listen in Storytime':'Read in Storytime';
 $('rdOpen').hidden=!(b&&b.file);$('rdRemove').hidden=!f||!canEdit;$('rdAttachL').hidden=!canEdit;
 $('rdAttachL').firstChild.textContent=f?'Replace file':'Attach file';
}
$('rdOpen').onclick=()=>{const id=editing;closeBook();openReader(id)};
$('rdAttach').addEventListener('change',async e=>{let f=e.target.files[0];e.target.value='';if(!f)return;
 if(!fileKind(f)){toast('Storytime can read EPUB, PDF, comic (CBZ, CBR, CB7) and text (.txt) files, and play MP3 and M4B audiobooks.');return}
 $('rdFileTxt').textContent='Uploading '+f.name+'…';
 try{f=await asCbz(f);f=await asTidyEpub(f);const rec=await uploadBookFile(f);if(!rec)throw new Error('Couldn’t keep that file here.');
  if(editing&&books.get(editing)){const b=books.get(editing),au=rec.type==='audio';
   // an audiobook file makes the book an audiobook, its progress counted in time (its length is learned when it first plays)
   await put(editing,clean({...b,file:rec,pos:null,apos:0,...(au?{format:'Audiobook',mode:'time'}:{})}));toast(au?'File attached — you can listen to it now.':'File attached — you can read it now.')}else{pendingFile=rec;if(rec.type==='audio'){$('format').value='Audiobook'}}
 }catch(err){toastErr(err&&err.message||'Couldn’t attach that file.','Attaching a file to a book',[fileDesc(f),errText(err)])}
 rdDrawRow()});
$('rdRemove').onclick=async()=>{if(editing&&books.get(editing)){const b=books.get(editing);await put(editing,clean({...b,file:null,pos:null,apos:0}))}pendingFile=null;rdDrawRow()};

