/* ---------- comics and PDFs: their own viewer ----------
   Pages are pictures, so they skip the text layout: one page or a two-page spread at a time (or a
   webtoon strip), with zoom, right-to-left reading, fit choices, trimmed scan borders and swipes that
   follow your finger. Places are saved the way the reader saves them (groups of 20 pages). */
const CV_LS=LS+'-comics';
function cvPrefs(){try{return JSON.parse(localStorage.getItem(CV_LS)||'{}')}catch(e){return {}}}
function cvBookPref(k){const p=cvPrefs()[RD.id]||{};return p[k]}
function cvSetBookPref(k,v){try{const all=cvPrefs();all[RD.id]={...(all[RD.id]||{}),[k]:v};localStorage.setItem(CV_LS,JSON.stringify(all))}catch(e){}}
const cvRTL=()=>{const v=cvBookPref('rtl');return v!=null?!!v:!!(RD.doc&&RD.doc.manga)};
const cvCoverAlone=()=>cvBookPref('pair')!==true; // two-page spreads start with the cover on its own
function cvMode(){const L=RS.clayout||'auto';if(L==='strip')return 'strip';if(RS.cpanel&&cvFit()==='page')return 'single';
 const W=$('rdStage').clientWidth,H=$('rdStage').clientHeight;
 if(L==='double')return W>=640?'double':'single';if(L==='single')return 'single';return W>=1000&&W/H>1.2?'double':'single'}
// for the settings panel, also when no comic is open
const cvFitNow=()=>['page','width','actual'].includes(RS.cfit)?RS.cfit:'page',cvRTLNow=()=>!!(RD.cv&&cvRTL()),cvCoverAloneNow=()=>!RD.cv||cvCoverAlone();
const cvFit=()=>['page','width','actual'].includes(RS.cfit)?RS.cfit:'page';

// ---- page pictures: from the book, trimmed if asked, sizes learned as they load ----
const cvTrimCache=picCache(48);
function cvLearn(i,w,h){const cv=RD.cv;if(!cv||!w||!h)return;const was=cv.sizes.get(i);cv.sizes.set(i,{w,h});
 // a wide page found after the spreads were laid out: lay them out again, staying on the same page
 if(cv.mode==='double'&&(!was||(was.w>was.h*1.05)!==(w>h*1.05))&&cvWide(i))cvRelayoutSoon()}
// a double-page spread: a wide picture, or a page the comic's ComicInfo.xml calls one
const cvWide=i=>{if(RD.doc&&RD.doc.wideHint&&RD.doc.wideHint.has(i))return true;const s=RD.cv&&RD.cv.sizes.get(i);return !!s&&s.w>s.h*1.05};
// the spreads worked out again (a page turned out wide, or two pages turned out to be one picture), redrawing
// only if what's on the screen changes
function cvRelayoutSoon(){const cv=RD.cv;if(!cv)return;clearTimeout(cv.reflowT);cv.reflowT=setTimeout(()=>{if(RD.cv!==cv||cv.mode!=='double')return;
 const cur=(cv.views[cv.v]||[]).join();cv.views=cvViews();cv.v=cvViewOf(cv.i);if((cv.views[cv.v]||[]).join()!==cur)cvDraw(0)},60)}
// every page's shape, read from the start of its picture in the background, so spreads are right from the start
async function cvSurvey(cv){const doc=RD.doc,get=doc.dims?i=>doc.dims(i):doc.size?i=>doc.size(i):null;if(!get)return;
 const n=Math.min(doc.pageCount,doc.dims?2000:300);let wide=false;
 for(let i=0;i<n;i++){if(RD.cv!==cv)return;if(cv.sizes.has(i))continue;
  let d=null;try{d=await get(i)}catch(e){}if(RD.cv!==cv)return;
  if(d&&d.w&&d.h&&!cv.sizes.has(i)){cv.sizes.set(i,{w:d.w,h:d.h});if(d.w>d.h*1.05)wide=true}
  if(i%50===49)await new Promise(res=>setTimeout(res,0))}
 if(wide)cvRelayoutSoon()}

// ---- two halves of one picture: a double-page spread scanned as two pages ----
// Where one page's edge carries straight on into the next page's edge (the same shapes and colours, row
// by row), they're kept together as a spread, even when the pairing would otherwise split them.
const cvLoaded=new Map(); // page → its loaded picture, for the few pages around where you are
function cvSeamOf(a,b){ // does a's right edge meet b's left edge?
 if(!a||!b||!a.naturalWidth||!b.naturalWidth)return false;
 // the same shape (halves of one picture are)
 if(Math.abs(a.naturalHeight/a.naturalWidth-b.naturalHeight/b.naturalWidth)>.06)return false;
 const H=180,c=document.createElement('canvas');c.width=8;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});
 const sa=Math.max(1,a.naturalWidth*.006),sb=Math.max(1,b.naturalWidth*.006);
 try{x.drawImage(a,a.naturalWidth-sa*4,0,sa*4,a.naturalHeight,0,0,4,H);x.drawImage(b,0,0,sb*4,b.naturalHeight,4,0,4,H)}catch(e){return false}
 let d;try{d=x.getImageData(0,0,8,H).data}catch(e){return false}
 const L=(col,y)=>{const p=(y*8+col)*4;return (d[p]*3+d[p+1]*6+d[p+2])/10};
 let cross=0,inner=0,ma=0,mb=0;const A=[],B=[];
 for(let y=0;y<H;y++){const ea=L(3,y),eb=L(4,y);A.push(ea);B.push(eb);ma+=ea;mb+=eb;cross+=Math.abs(ea-eb);inner+=(Math.abs(L(2,y)-ea)+Math.abs(eb-L(5,y)))/2}
 ma/=H;mb/=H;cross/=H;inner/=H;let va=0,vb=0,cov=0;for(let y=0;y<H;y++){va+=(A[y]-ma)**2;vb+=(B[y]-mb)**2;cov+=(A[y]-ma)*(B[y]-mb)}
 const sdA=Math.sqrt(va/H),sdB=Math.sqrt(vb/H);
 // a plain edge (a margin) is the edge of a page, not the middle of a picture
 if(sdA<14||sdB<14)return false;
 const corr=cov/Math.sqrt(va*vb);
 return corr>.88&&cross<Math.max(12,inner*2)}
function cvCheckSeams(i){const cv=RD.cv;if(!cv||cv.mode!=='double')return;if(!cv.seams)cv.seams=new Map();
 for(const k of [i-1,i]){if(k<0||cv.seams.has(k))continue;const a=cvLoaded.get(RD.id+':'+k),b=cvLoaded.get(RD.id+':'+(k+1));if(!a||!b)continue;
  // manga: the later page is drawn on the left
  const yes=cvRTL()?cvSeamOf(b,a):cvSeamOf(a,b);cv.seams.set(k,yes);if(yes)cvRelayoutSoon()}}
async function cvURL(i){const doc=RD.doc;let u=await doc.url(i);
 if(RS.ctrim&&!doc.textOK){const c=cvTrimCache.get(RD.id+':'+i);if(c)return c.url;try{const t=await cvTrimmed(u);if(t){cvTrimCache.set(RD.id+':'+i,{url:t});u=t}}catch(e){}}
 return u}
// white (or black) margins around a scanned page: find where the picture starts and cut the rest off
async function cvTrimmed(src){
 const im=new Image();im.src=src;await im.decode();const W=im.naturalWidth,H=im.naturalHeight;if(W<50||H<50)return null;
 const k=Math.min(1,320/Math.max(W,H)),w=Math.max(1,Math.round(W*k)),h=Math.max(1,Math.round(H*k));
 const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,w,h);
 const d=x.getImageData(0,0,w,h).data;const lum=(i)=>(d[i]*299+d[i+1]*587+d[i+2]*114)/1000;
 const corner=[0,(w-1)*4,(h-1)*w*4,((h-1)*w+w-1)*4].map(lum);const white=corner.filter(v=>v>232).length>=3,black=corner.filter(v=>v<24).length>=3;if(!white&&!black)return null;
 const ink=(px,py)=>{const v=lum((py*w+px)*4);return white?v<215:v>40};
 const rowHas=y=>{let n=0;for(let px=0;px<w;px++)if(ink(px,y))n++;return n>w*.012},colHas=X=>{let n=0;for(let py=0;py<h;py++)if(ink(X,py))n++;return n>h*.012};
 let t=0,b=h-1,l=0,r=w-1;while(t<b&&!rowHas(t))t++;while(b>t&&!rowHas(b))b--;while(l<r&&!colHas(l))l++;while(r>l&&!colHas(r))r--;
 // keep a sliver of margin, and leave pages alone when there's little to gain (or almost nothing left)
 const pad=2;t=Math.max(0,t-pad);l=Math.max(0,l-pad);b=Math.min(h-1,b+pad);r=Math.min(w-1,r+pad);
 const cw=(r-l+1)/w,ch=(b-t+1)/h;if((cw>.96&&ch>.96)||cw<.35||ch<.35)return null;
 const o=document.createElement('canvas');o.width=Math.round(cw*W);o.height=Math.round(ch*H);
 o.getContext('2d').drawImage(im,l/k,t/k,o.width,o.height,0,0,o.width,o.height);
 const blob=await new Promise(res=>o.toBlob(res,'image/jpeg',.92));o.width=o.height=c.width=c.height=0;return blob?URL.createObjectURL(blob):null}
// load a page in the background: the picture is ready and its size known before you get there
const cvWarm=new Set();
function cvPreload(i){const cv=RD.cv;if(!cv||i<0||i>=RD.doc.pageCount||cvWarm.has(RD.id+':'+i))return;cvWarm.add(RD.id+':'+i);
 cvURL(i).then(u=>{const im=new Image();im.src=u;return im.decode().then(()=>{cvLearn(i,im.naturalWidth,im.naturalHeight);
   const key=RD.id+':'+i;cvLoaded.delete(key);cvLoaded.set(key,im);while(cvLoaded.size>16)cvLoaded.delete(cvLoaded.keys().next().value);cvCheckSeams(i)})}).catch(()=>{}).finally(()=>setTimeout(()=>cvWarm.delete(RD.id+':'+i),30000))}

// ---- spreads ----
function cvViews(){const n=RD.doc.pageCount,V=[];
 if(RD.cv.mode!=='double'){for(let i=0;i<n;i++)V.push([i]);return V}
 let i=0;if(cvCoverAlone()&&n>1){V.push([0]);i=1}
 const seam=k=>!!(RD.cv.seams&&RD.cv.seams.get(k));
 // a page whose next one is the other half of its picture is left on its own when pairing it would split them
 while(i<n){if(cvWide(i)||i===n-1||cvWide(i+1)||(seam(i+1)&&!seam(i))){V.push([i]);i++}else{V.push([i,i+1]);i+=2}}
 return V}
const cvViewOf=i=>{const V=RD.cv.views;for(let k=0;k<V.length;k++)if(V[k].includes(i))return k;return 0};

// ---- opening, drawing, moving ----
function cvOpen(i){
 const stage=$('rdStage');stage.innerHTML='';$('rdSpine').hidden=true;
 // another file (or another book): nothing kept from the last one's pages, which share their numbers
 if(cvOpen.doc!==RD.doc){cvOpen.doc=RD.doc;cvWarm.clear();cvLoaded.clear();cvTrimCache.clear()}
 const el=document.createElement('div');el.className='cvw';el.tabIndex=-1;stage.append(el);
 RD.cv={el,i:Math.max(0,Math.min(RD.doc.pageCount-1,i)),sizes:new Map(),z:1,tx:0,ty:0,views:[],v:0,mode:'',ptrs:new Map()};
 if(RD.doc.fmt==='pdf'&&window.ResizeObserver){RD.cv.ro=new ResizeObserver(()=>cvPlaceAll());RD.cv.ro.observe(el)}
 RD.flow=null;RD.root=null;RD.chText='';RD.chLen=0;RD.busy=false;
 cvWire(el);cvBuild(false);
 // the first pages' sizes, so the first spread is right, then every page's
 for(let k=-1;k<6;k++)cvPreload(RD.cv.i+k);
}
function cvClose(){if(RD.cv&&RD.cv.io)RD.cv.io.disconnect();if(RD.cv&&RD.cv.ro)RD.cv.ro.disconnect();RD.cv=null}
function cvBuild(keep){const cv=RD.cv;if(!cv)return;
 cv.mode=cvMode();cv.views=cvViews();cv.v=cvViewOf(cv.i);
 const el=cv.el;el.className='cvw fit-'+cvFit()+(cv.mode==='strip'?' strip':'')+(cvRTL()?' rtl':'');
 el.dataset.bg=RS.cbg||'page';
 RD.scroll=cv.mode==='strip';RD.dbl=cv.mode==='double';
 if(cv.mode==='strip')cvStrip();else cvDraw(0);
 // every page's shape, read in the background: for a comic (cheap: the start of each picture) always, as it
 // also keeps a strip from jumping; for a PDF (each page has to be looked at) only when spreads need it
 if(!cv.surveyed&&(RD.doc.fmt!=='pdf'||cv.mode==='double')){cv.surveyed=true;cvSurvey(cv)}
}
function cvSetPos(i){const s=Math.floor(i/PIC_GROUP);RD.s=s;RD.pages=RD.doc.sizes[s];RD.page=i-s*PIC_GROUP;RD.f=RD.pages>1?RD.page/RD.pages:0}
// keep: {z, at:'start'|'end'} to stay zoomed in on the new page, at its first (or, going back, its last) corner
async function cvDraw(dir,keep){
 const cv=RD.cv;if(!cv)return;const seq=cv.seq=(cv.seq||0)+1;
 const view=cv.views[cv.v]||[0];cv.i=view[0];cvSetPos(cv.i);if(!cv.panels)cv.panels=new Map();
 const box=document.createElement('div');box.className='cvp';box.style.setProperty('--n',view.length);
 const order=cvRTL()?[...view].reverse():view;
 for(const i of order){const im=document.createElement('img');im.alt=`Page ${i+1}`;im.draggable=false;im.dataset.i=i;
  const s=cv.sizes.get(i);if(s)im.style.aspectRatio=`${s.w} / ${s.h}`;
  if(RD.doc.fmt==='pdf'&&cvFit()==='actual'&&RD.doc.size)RD.doc.size(i).then(z=>{im.style.width=z.w+'px'}).catch(()=>{});
  im.onload=()=>{cvLearn(i,im.naturalWidth,im.naturalHeight);im.style.aspectRatio='';if(im.isConnected){cvAddLayer(im);cvPlaceAll()}};box.append(im)}
 // the pictures are made ready before the turn, so the new page slides in whole rather than blank (a slow
 // page still turns after a moment, and fills in when it's ready)
 const ims=[...box.querySelectorAll('img')];
 const ready=Promise.all(ims.map(async im=>{try{im.src=await cvURL(+im.dataset.i);if(im.decode)await im.decode()}catch(e){if(!im.getAttribute('src'))im.alt='This page couldn’t be shown.'}}));
 await Promise.race([ready,new Promise(res=>setTimeout(res,350))]);
 // a quicker turn came after this one: that one shows
 if(seq!==cv.seq||RD.cv!==cv)return;
 // (zoom is let go without touching the old page, which may still be where a swipe left it)
 cv.z=1;cv.tx=cv.ty=0;cv.el.classList.remove('zoomed');cv.pi=null;cv.el.classList.remove('panelled');{const m=cv.el.querySelector('.cvmask');if(m)m.hidden=true}
 // slide in from the side it came from (no movement when you'd rather not have it, or when staying zoomed in)
 const olds=[...cv.el.querySelectorAll('.cvp')],old=olds.pop();olds.forEach(o=>o.remove());
 if(old&&dir&&!keep&&!cvPanelOn()&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const W=cv.el.clientWidth;const sgn=dir*(cvRTL()?-1:1);
  // from wherever a swipe left it, so the turn carries on from your finger
  const m=/translateX\((-?[\d.]+)px\)/.exec(old.style.transform||''),from=m?+m[1]:0;
  box.style.transform=`translateX(${sgn*W+from}px)`;cv.el.append(box);
  const ms=Math.round(140+100*Math.min(1,Math.abs(sgn*W+from)/W));
  requestAnimationFrame(()=>{box.style.transition=old.style.transition=`transform ${ms}ms cubic-bezier(.2,.7,.3,1)`;box.style.transform='';old.style.transform=`translateX(${-sgn*W}px)`;setTimeout(()=>old.remove(),ms+30)})}
 else{cv.el.querySelectorAll('.cvp').forEach(o=>o.remove());cv.el.append(box)}
 cv.box=box;cv.el.scrollTop=0;cv.el.scrollLeft=0;
 for(const im of ims)if(im.complete&&im.naturalWidth){cvAddLayer(im)}cvPlaceAll();
 if(keep&&keep.z>1){cv.z=keep.z;const {x,y}=cvLimits(),first=(keep.at!=='end')!==cvRTL();
  cv.tx=first?x.hi:x.lo;cv.ty=keep.at!=='end'?y.hi:y.lo;cv.zAnim=false;cvApply()}
 await ready;if(seq!==cv.seq)return;
 // the next spreads (and the one before) get ready while you read
 for(const k of [cv.v+1,cv.v+2,cv.v+3,cv.v-1])for(const i of (cv.views[k]||[]))cvPreload(i);
 rdAfterMove(true);
 if(cvPanelOn())cvPanelsReady(dir);
}
// zoomed in: Next looks along the page in reading order (across, then down), and only then turns it,
// staying zoomed in on the next page's first corner. Prev goes back the same way.
function cvZoomStep(d){const cv=RD.cv;if(!cv||cv.z<=1||cv.pi!=null||cv.mode==='strip')return false;
 const W=cv.el.clientWidth,H=cv.el.clientHeight,{x,y}=cvLimits(),sx=W*.9,sy=H*.9,e=1;
 // in reading order, "along" is towards the left edge for manga
 const dirX=cvRTL()?1:-1,startX=dirX<0?x.hi:x.lo,endX=dirX<0?x.lo:x.hi;
 const atXEnd=d>0?Math.abs(cv.tx-endX)<=e:Math.abs(cv.tx-startX)<=e,atYEnd=d>0?cv.ty<=y.lo+e:cv.ty>=y.hi-e;
 if(!atXEnd){cv.tx=d>0?(dirX<0?Math.max(endX,cv.tx-sx):Math.min(endX,cv.tx+sx)):(dirX<0?Math.min(startX,cv.tx+sx):Math.max(startX,cv.tx-sx))}
 else if(!atYEnd){cv.tx=d>0?startX:endX;cv.ty=d>0?Math.max(y.lo,cv.ty-sy):Math.min(y.hi,cv.ty+sy)}
 else return false;
 cv.zAnim=!matchMedia('(prefers-reduced-motion: reduce)').matches;cvApply();return true}
function cvGo(i,dir=0){const cv=RD.cv;if(!cv)return;i=Math.max(0,Math.min(RD.doc.pageCount-1,i));
 if(cv.mode==='strip'){const p=cv.el.querySelector(`[data-i="${i}"]`);if(p){cv.el.scrollTop=p.offsetTop;cv.i=i;cvSetPos(i);rdAfterMove(false)}return}
 cv.i=i;cv.v=cvViewOf(i);cvDraw(dir)}
const cvAtEnd=()=>{const cv=RD.cv;if(!cv)return false;if(cv.mode==='strip'){const e=cv.el;return e.scrollTop+e.clientHeight>=e.scrollHeight-4}
 return cv.v>=cv.views.length-1&&!(cvPanelOn()&&(cv.pi==null||cv.pi<(cv.pn||1)-1))};
// reading a series straight through: past the last page of an issue, the next one opens at its first page,
// and the one just read is marked finished (on unless turned off in the comic settings)
let cvOnwardBusy=false;
async function cvOnward(){if(cvOnwardBusy||RS.cnext===false||!RD.doc||RD.doc.fmt!=='cbz')return false;
 const nx=nextInSeries(RD.id);if(!nx||!nx[1].file||nx[1].file.type!=='cbz')return false;
 cvOnwardBusy=true;const from=RD.id;
 try{const b=books.get(from);if(canEdit&&b&&b.status!=='read'&&b.status!=='dnf')await markDone(from);
  closeReader();await openReader(nx[0]);toast(`On to ${serLabel(nx[1])||nx[1].title}`)}finally{cvOnwardBusy=false}
 return true}
const cvEndTurn=()=>{if(!$('rdEnd').hidden)cvOnward().then(ok=>{if(!ok)rdEndReached()});else rdEndReached()};
function cvNext(){const cv=RD.cv;if(!cv)return;
 if(cvPanelStep(1))return;
 if(cvZoomStep(1))return;
 if(cv.z>1&&cv.pi==null&&cv.mode!=='strip'){if(cv.v>=cv.views.length-1){cvEndTurn();return}cv.v++;cvDraw(1,{z:cv.z,at:'start'});return}
 if(cv.mode==='strip'){const e=cv.el;if(cvAtEnd()){cvEndTurn();return}e.scrollBy({top:e.clientHeight*.9,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});return}
 // fit width: read down the page first
 if(cvFit()!=='page'&&cv.z===1){const e=cv.el;if(e.scrollTop+e.clientHeight<e.scrollHeight-4){e.scrollBy({top:e.clientHeight*.85,behavior:'smooth'});return}}
 if(cv.v>=cv.views.length-1){cvEndTurn();return}cv.v++;cvDraw(1)}
function cvPrev(){const cv=RD.cv;if(!cv)return;
 if(cvPanelStep(-1))return;
 if(cvZoomStep(-1))return;
 if(cv.z>1&&cv.pi==null&&cv.mode!=='strip'){if(cv.v<=0)return;cv.v--;cvDraw(-1,{z:cv.z,at:'end'});return}
 if(cv.mode==='strip'){cv.el.scrollBy({top:-cv.el.clientHeight*.9,behavior:'smooth'});return}
 if(cvFit()!=='page'&&cv.z===1&&cv.el.scrollTop>4){cv.el.scrollBy({top:-cv.el.clientHeight*.85,behavior:'smooth'});return}
 if(cv.v<=0)return;cv.v--;cvDraw(-1)}

// ---- webtoon strip: every page one under the other, no gaps, pictures loaded as they come near ----
function cvStrip(){const cv=RD.cv,el=cv.el;el.innerHTML='';const col=document.createElement('div');col.className='cvs';
 for(let i=0;i<RD.doc.pageCount;i++){const im=document.createElement('img');im.dataset.i=i;im.alt=`Page ${i+1}`;im.draggable=false;
  const s=cv.sizes.get(i);im.style.aspectRatio=s?`${s.w} / ${s.h}`:'2 / 3';
  im.onload=()=>{cvLearn(i,im.naturalWidth,im.naturalHeight);im.style.aspectRatio=`${im.naturalWidth} / ${im.naturalHeight}`;cvAddLayer(im)};col.append(im)}
 el.append(col);cv.box=col;
 if(cv.io)cv.io.disconnect();
 cv.io=new IntersectionObserver(es=>{for(const e of es){const im=e.target,i=+im.dataset.i;
   if(e.isIntersecting){if(!im.getAttribute('src'))cvURL(i).then(u=>{im.src=u}).catch(()=>{})}
   // far away pictures are let go, keeping their space so nothing jumps
   else if(im.getAttribute('src')&&Math.abs(i-cv.i)>20){const r=im.getBoundingClientRect();im.style.aspectRatio=`${r.width} / ${r.height}`;im.removeAttribute('src');const L=cvLayerOf(i);if(L)L.remove()}}},{root:el,rootMargin:'150% 0px'});
 col.querySelectorAll('img').forEach(im=>cv.io.observe(im));
 const target=col.querySelector(`[data-i="${cv.i}"]`);requestAnimationFrame(()=>{if(RD.cv!==cv)return;if(target)el.scrollTop=target.offsetTop;cvSetPos(cv.i);rdAfterMove(false)});
 let raf=0;el.onscroll=()=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;if(RD.cv!==cv||cv.mode!=='strip')return;const y=el.scrollTop+el.clientHeight*.3;
  const ims=cv.ims||(cv.ims=[...col.querySelectorAll('img')]);let lo=0,hi=ims.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(ims[mid].offsetTop<=y)lo=mid;else hi=mid-1}
  if(lo!==cv.i){cv.i=lo;cvSetPos(lo);rdAfterMove(true)}else rdUpdateChrome();if(cvAtEnd())rdEndReached();else $('rdEnd').hidden=true})}}

// ---- zoom and pan ----
function cvApply(){const cv=RD.cv;if(!cv||!cv.box||cv.mode==='strip')return;cv.box.style.transition=cv.zAnim?'transform .18s ease':'none';
 cv.box.style.transform=cv.z===1&&!cv.tx&&!cv.ty?'':`translate(${cv.tx}px,${cv.ty}px) scale(${cv.z})`;cv.el.classList.toggle('zoomed',cv.z>1)}
// how far the page can be moved at this zoom, each way. A page can be bigger than the window before it's zoomed (Fit
// width, Actual size), so it goes by where the page itself is: m is its middle in the window, x and y the two ends
function cvLimits(){const cv=RD.cv,b=cv.box,e=cv.el,one=(size,at,view)=>{const m=at+size/2,h=cv.z*size/2,a=h-m,c=view-m-h;return {m,lo:Math.min(a,c),hi:Math.max(a,c)}};
 return {x:one(b.offsetWidth,b.offsetLeft-e.scrollLeft,e.clientWidth),y:one(b.offsetHeight,b.offsetTop-e.scrollTop,e.clientHeight)}}
function cvClamp(){const cv=RD.cv,{x,y}=cvLimits();cv.tx=Math.max(x.lo,Math.min(x.hi,cv.tx));cv.ty=Math.max(y.lo,Math.min(y.hi,cv.ty))}
function cvZoomAt(nz,cx,cy,anim){const cv=RD.cv;if(!cv||cv.mode==='strip')return;nz=Math.max(1,Math.min(5,nz));
 if(!cv.box)return;const r=cv.el.getBoundingClientRect(),L=cvLimits(),px=cx-r.left-L.x.m,py=cy-r.top-L.y.m;
 cv.tx=px-(px-cv.tx)*(nz/cv.z);cv.ty=py-(py-cv.ty)*(nz/cv.z);cv.z=nz;if(nz===1){cv.tx=cv.ty=0}cvClamp();cv.zAnim=!!anim;cvApply()}
function cvResetZoom(quiet){const cv=RD.cv;if(!cv)return;cv.z=1;cv.tx=cv.ty=0;cv.zAnim=!quiet;cvApply()}
function cvZoomBy(f){const cv=RD.cv;if(!cv)return;const r=cv.el.getBoundingClientRect();cvZoomAt(cv.z*f,r.left+r.width/2,r.top+r.height/2,true)}

// ---- touch, mouse and wheel ----
function cvWire(el){
 let start=null,moved=false,lastTap=0,tapT=0,pinch=null;
 el.addEventListener('pointerdown',e=>{const cv=RD.cv;if(!cv)return;cv.ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(cv.ptrs.size===2&&cv.mode!=='strip'){const [a,b]=[...cv.ptrs.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y),z:cv.z};start=null;return}
  start={x:e.clientX,y:e.clientY,t:Date.now(),tx:cv.tx,ty:cv.ty,type:e.pointerType};moved=false;
  if(cv.mode!=='strip'&&(cv.z>1||e.pointerType==='touch'))try{el.setPointerCapture(e.pointerId)}catch(err){}});
 el.addEventListener('pointermove',e=>{const cv=RD.cv;if(!cv||!cv.ptrs.has(e.pointerId))return;cv.ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pinch&&cv.ptrs.size===2){const [a,b]=[...cv.ptrs.values()];cvZoomAt(pinch.z*Math.hypot(a.x-b.x,a.y-b.y)/pinch.d,(a.x+b.x)/2,(a.y+b.y)/2);return}
  if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(Math.abs(dx)>6||Math.abs(dy)>6)moved=true;
  if(cv.mode==='strip')return;
  // zoomed in: drag to look around
  if(cv.z>1&&cv.pi!=null)return; // panel view: a swipe moves to the next panel instead
  if(cv.z>1){cv.tx=start.tx+dx;cv.ty=start.ty+dy;cvClamp();cv.zAnim=false;cvApply();return}
  // a swipe moves the page with your finger
  if(start.type==='touch'&&cvFit()==='page'&&Math.abs(dx)>Math.abs(dy)&&cv.box){cv.box.style.transition='none';cv.box.style.transform=`translateX(${dx}px)`}});
 const end=e=>{const cv=RD.cv;if(!cv)return;cv.ptrs.delete(e.pointerId);if(pinch){if(cv.ptrs.size<2)pinch=null;start=null;return}
  if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y,dt=Date.now()-start.t,s=start;start=null;
  if(cv.mode==='strip'){if(!moved)cvTap(e,s);return}
  if(cv.pi!=null&&moved){if(Math.abs(dx)>Math.abs(dy)&&Math.abs(dx)>30){((dx<0)!==cvRTL())?cvNext():cvPrev()}return}
  if(cv.z>1){if(!moved)cvTap(e,s);return}
  if(s.type==='touch'&&moved&&cvFit()==='page'){const W=el.clientWidth;
   if(Math.abs(dx)>Math.abs(dy)&&(Math.abs(dx)>W*.18||(Math.abs(dx)>40&&dt<300))){const fwd=(dx<0)!==cvRTL();
    if(fwd?cv.v<cv.views.length-1:cv.v>0){fwd?cvNext():cvPrev();return}}
   if(cv.box){cv.box.style.transition='transform .18s ease';cv.box.style.transform=''}return}
  if(!moved)cvTap(e,s)};
 el.addEventListener('pointerup',end);el.addEventListener('pointercancel',e=>{const cv=RD.cv;if(cv)cv.ptrs.delete(e.pointerId);pinch=null;start=null;if(cv&&cv.box&&cv.z===1){cv.box.style.transform=''}});
 // taps: the sides turn the page (the other way round for manga), the middle shows the bars; a double tap zooms
 const cvTap=(e,s)=>{const cv=RD.cv,r=el.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;
  // PDF text: a highlight opens its menu, and picking words isn't a page turn
  const sel=document.getSelection();if(sel&&!sel.isCollapsed&&el.contains(sel.anchorNode))return;
  const under=document.elementFromPoint(e.clientX,e.clientY),mk=under&&under.closest&&under.closest('mark.hl');if(mk&&el.contains(mk)){rdHlPop(mk);return}
  const onText=s.type==='mouse'&&under&&under.closest&&!!under.closest('.textLayer span');
  const now=Date.now(),dbl=now-lastTap<320&&Math.abs(e.clientX-(cv.lastTapX||0))<40;lastTap=now;cv.lastTapX=e.clientX;
  if(dbl&&onText)return;
  if(dbl&&cv.mode!=='strip'&&cv.pi==null){clearTimeout(tapT);cv.z>1?cvResetZoom():cvZoomAt(2.5,e.clientX,e.clientY,true);return}
  const side=x<.28?-1:x>.72?1:0;
  if(side&&RS.tap!=='off'){let fwd=RS.tap==='forward'?true:RS.tap==='reverse'?side<0:side>0;if(cvRTL()&&RS.tap!=='forward')fwd=!fwd;fwd?rdNext():rdPrev();return}
  clearTimeout(tapT);tapT=setTimeout(()=>rdShowChrome(!RD.chrome),cv.mode==='strip'?0:260)};
 el.addEventListener('wheel',e=>{const cv=RD.cv;if(!cv)return;
  if(e.ctrlKey||e.metaKey){e.preventDefault();cvZoomAt(cv.z*Math.exp(-e.deltaY*.0025),e.clientX,e.clientY);return}
  if(cv.mode==='strip')return; // the strip scrolls by itself
  if(cv.pi!=null){e.preventDefault();if(Math.abs(e.deltaY)+Math.abs(e.deltaX)>30&&Date.now()-(cv.wheelT||0)>350){cv.wheelT=Date.now();(e.deltaY||e.deltaX)>0?cvNext():cvPrev()}return}
  if(cv.z>1){e.preventDefault();cv.tx-=e.deltaX;cv.ty-=e.deltaY;cvClamp();cv.zAnim=false;cvApply();return}
  if(cvFit()!=='page'){const atB=el.scrollTop+el.clientHeight>=el.scrollHeight-2,atT=el.scrollTop<=1;if(!(e.deltaY>0&&atB)&&!(e.deltaY<0&&atT))return}
  e.preventDefault();const d=Math.abs(e.deltaY)>Math.abs(e.deltaX)?e.deltaY:e.deltaX;if(Math.abs(d)<8)return;
  const now=Date.now();if(now-(cv.wheelAt||0)<380)return;cv.wheelAt=now;d>0?rdNext():rdPrev()},{passive:false});
}

// ---- page thumbnails (the Pages tab) and bookmarks with pictures ----
function cvThumbs(p){const n=RD.doc.pageCount,cur=RD.cv?RD.cv.i:0;
 p.innerHTML=`<div class="cvthumbs">${Array.from({length:n},(_,i)=>`<button type="button" data-pg="${i}"${i===cur?' aria-current="true"':''} aria-label="Page ${i+1}"><img alt="" data-ti="${i}"><span>${i+1}</span></button>`).join('')}</div>`;
 const io=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){const im=e.target;io.unobserve(im);RD.doc.thumb(+im.dataset.ti).then(u=>{im.src=u}).catch(()=>{})}},{root:p,rootMargin:'300px 0px'});
 p.querySelectorAll('img[data-ti]').forEach(im=>io.observe(im));
 const c=p.querySelector('[aria-current]');if(c)c.scrollIntoView({block:'center'})}
function cvMarkThumbs(p){p.querySelectorAll('[data-bm]').forEach(b=>{const m=(rdBook().bm||[]).find(x=>x.id===b.dataset.bm);if(!m)return;
 const i=Math.min(RD.doc.pageCount-1,m.s*PIC_GROUP+Math.round(m.f*RD.doc.sizes[m.s]));const im=document.createElement('img');im.className='cvbm';im.alt='';b.prepend(im);
 RD.doc.thumb(i).then(u=>{im.src=u}).catch(()=>{})})}

// ---- the next issue in the series, offered at the end ----
function nextInSeries(id){const b=books.get(id);if(!b||!b.series)return null;const key=String(b.series).trim().toLowerCase(),n=Number(b.seriesN);
 if(!Number.isFinite(n))return null;
 let best=null;for(const [k,x] of books){if(k===id||!x.series||String(x.series).trim().toLowerCase()!==key)continue;const m=Number(x.seriesN);
  if(Number.isFinite(m)&&m>n&&(!best||m<Number(best[1].seriesN)||(m===Number(best[1].seriesN)&&x.file&&!best[1].file)))best=[k,x]}
 return best}

// ---- PDF text: the page's words laid invisibly over its picture, to select, highlight, search and read aloud ----
const cvHasText=()=>!!(RD.cv&&RD.doc&&RD.doc.fmt==='pdf'&&rdEl().classList.contains('pdftext'));
const cvLayerOf=i=>RD.cv?RD.cv.el.querySelector(`.textLayer[data-li="${i}"]`):null;
// where the picture sits inside its box (pictures keep their shape, so there can be space either side)
function cvPlaceLayer(im,L){if(!im.naturalWidth||!L._w||!im.isConnected)return;
 const bw=im.offsetWidth,bh=im.offsetHeight,k=Math.min(bw/im.naturalWidth,bh/im.naturalHeight),cw=im.naturalWidth*k,ch=im.naturalHeight*k;
 const [px,py]=getComputedStyle(im).objectPosition.split(' ').map(v=>/right|bottom/.test(v)?1:/left|top/.test(v)?0:parseFloat(v)/100);
 L.style.left=(im.offsetLeft+(bw-cw)*(isNaN(px)?.5:px))+'px';L.style.top=(im.offsetTop+(bh-ch)*(isNaN(py)?.5:py))+'px';
 L.style.setProperty('--total-scale-factor',cw/L._w)}
document.addEventListener('pointerup',()=>{document.querySelectorAll('.textLayer.selecting').forEach(l=>l.classList.remove('selecting'))});
function cvPlaceAll(){const cv=RD.cv;if(!cv)return;cv.el.querySelectorAll('.textLayer').forEach(L=>{const im=L.previousElementSibling;if(im&&im.localName==='img')cvPlaceLayer(im,L)})}
function cvAddLayer(im){const cv=RD.cv,doc=RD.doc;if(!cv||!doc||doc.fmt!=='pdf'||!doc.tc||!im.isConnected)return Promise.resolve(null);const i=+im.dataset.i;
 // a trimmed picture no longer lines up with the page's words
 if(RS.ctrim&&cvTrimCache.get(RD.id+':'+i))return Promise.resolve(null);
 let L=im.nextElementSibling&&im.nextElementSibling.classList.contains('textLayer')?im.nextElementSibling:null;
 if(!L){L=document.createElement('div');L.className='textLayer';L.dataset.li=i;im.after(L);
  L._ready=(async()=>{const r=await doc.tc(i);if(!L.isConnected||RD.doc!==doc)return L;L._w=r.w;L._h=r.h;cvPlaceLayer(im,L);
   const lib=await rdLoadPdfLib();await new lib.TextLayer({textContentSource:r.tc,container:L,viewport:r.vp}).render();
   // as in PDF.js's own viewer: while dragging, a cover behind the words keeps the selection from jumping between lines
   const end=document.createElement('div');end.className='endOfContent';L.append(end);
   L.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse')L.classList.add('selecting')});
   cvPlaceLayer(im,L);cvPaintHl(L);return L})().catch(()=>L)}
 else cvPlaceLayer(im,L);
 return L._ready}
// wait for a page's words (the picture loads first)
async function cvWaitLayer(i){for(let k=0;k<80&&RD.cv;k++){const im=RD.cv.el.querySelector(`img[data-i="${i}"]`);
  if(im&&im.complete&&im.naturalWidth)return await cvAddLayer(im);await new Promise(r=>setTimeout(r,100))}return null}
function cvPaintHl(L){const b=rdBook();if(!L||!b||L._painting)return;const i=+L.dataset.li;
 L.querySelectorAll('mark.hl').forEach(m=>{const p=m.parentNode;m.replaceWith(...m.childNodes);p.normalize()});
 const t=L.textContent;
 // (compared without spaces: what was picked has one where a line ends, the words over the picture don't)
 const sq=s=>s.replace(/\s+/g,'');
 for(const h of (b.hl||[]).filter(h=>h.pg===i)){let o=h.o;const q=sq(h.q);if(!sq(t.substr(o,h.l)).startsWith(q.slice(0,40))){const at=[];let s='';for(let k=0;k<t.length;k++)if(!/\s/.test(t[k])){s+=t[k];at.push(k)}const k=s.indexOf(q.slice(0,200));if(k<0)continue;o=at[k]}
  rdWrap(o,h.l,m=>{m.className='hl '+h.c+(h.n?' note':'');m.dataset.hl=h.id},L)}}
function cvPaintAll(){const cv=RD.cv;if(cv)cv.el.querySelectorAll('.textLayer').forEach(cvPaintHl)}
// the words picked on a page: where they start in its text (a pick running onto the next page stops at the end of this one)
function cvSelOffsets(){const sel=document.getSelection();if(!sel||sel.isCollapsed||!sel.rangeCount||!RD.cv)return null;const r=sel.getRangeAt(0);
 const st=r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement,L=st&&st.closest('.textLayer');if(!L||!RD.cv.el.contains(L))return null;
 let rr=r;if(!L.contains(r.endContainer)){rr=r.cloneRange();rr.setEnd(L,L.childNodes.length)}
 const pre=document.createRange();pre.setStart(L,0);pre.setEnd(rr.startContainer,rr.startOffset);
 const raw=rr.toString(),c=rr.cloneContents();for(const br of [...c.querySelectorAll('br')])br.replaceWith(' ');const q=c.textContent;
 if(!q.trim())return null;return {o:pre.toString().length,l:raw.length,q,rect:rr.getBoundingClientRect(),pg:+L.dataset.li}}
// go to a page and show where a search hit or highlight is
async function cvGoFlash(i,o,l){if(!RD.cv)return;cvGo(i);const L=await cvWaitLayer(i);if(!L||!L.isConnected)return;
 try{rdWrap(o,l,m=>{m.className='find'},L);const m=L.querySelector('mark.find');if(m&&RD.cv&&(RD.cv.mode==='strip'||cvFit()!=='page')&&RD.cv.z===1)m.scrollIntoView({block:'center'})}catch(e){}
 setTimeout(()=>{L.querySelectorAll('mark.find').forEach(m=>{const p=m.parentNode;m.replaceWith(...m.childNodes);p.normalize()})},2200)}
// read aloud, page by page, a few sentences at a time
function cvChunks(t){const out=[];let a=0;const re=/[^.!?…]+[.!?…]*["”’»)\]]*\s*/g;let m,cur=0;
 while((m=re.exec(t))){if(m.index+m[0].length-a>220&&m.index>a){out.push([a,m.index]);a=m.index}cur=m.index+m[0].length;if(!m[0].length)break}
 if(cur<t.length)cur=t.length;if(cur>a)out.push([a,cur]);
 // very long sentences: cut at spaces
 return out.flatMap(([x,z])=>{const r=[];while(z-x>400){let c=t.lastIndexOf(' ',x+400);if(c<=x)c=x+400;r.push([x,c]);x=c}r.push([x,z]);return r}).filter(([x,z])=>t.slice(x,z).trim())}
async function cvSpeak(){let i=RD.cv.i,empty=0;const i0=i;
 const page=async()=>{const cv=RD.cv;if(!RD.speaking||!cv)return;
  if(i>=RD.doc.pageCount){rdSpeakStop();return}
  if(RS.sleep==='ch'&&i>i0&&i%PIC_GROUP===0){rdSpeakStop('sleep');return}
  if(cv.mode==='strip'?cv.i!==i:!(cv.views[cv.v]||[]).includes(i))cvGo(i,1);
  const L=await cvWaitLayer(i);if(!RD.speaking)return;
  const sm=L?rdSpokenMap(L):{text:'',map:[]};
  if(!sm.text.trim()){if(++empty>=8){rdSpeakStop();toast('Read aloud stopped: these pages have no words to read (they may be scanned pictures).');return}i++;page();return}
  empty=0;const parts=cvChunks(sm.text);let k=0;
  const say=()=>{if(!RD.speaking)return;rdWordClear();
   if(RD.sleepAt&&Date.now()>=RD.sleepAt){rdSpeakStop('sleep');return}
   if(k>=parts.length){i++;page();return}
   const [a,z]=parts[k++];rdUtter(sm.text.slice(a,z),say,(ci,cl)=>{const r=rdWordAt(sm,a+ci,cl);if(r&&rdHasWordHl()){try{CSS.highlights.set('rd-word',new Highlight(r))}catch(e){}}})};
  say()};
 page()}

// ---- panel view: one panel at a time, zoomed to fill the screen ----
// The panels are found in the picture itself: the gutters between them are rows and columns of the page's
// own background colour (usually white or black), so the page is cut along them, rows first, then the
// panels in each row, left to right (right to left for manga). A page with no clear gutters is one panel.
function cvFindPanels(im){
 const nw=im.naturalWidth,nh=im.naturalHeight;if(!nw||!nh)return null;
 const sc=Math.min(1,500/Math.max(nw,nh)),W=Math.max(8,Math.round(nw*sc)),H=Math.max(8,Math.round(nh*sc));
 let d;try{const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,W,H);d=x.getImageData(0,0,W,H).data}catch(e){return null}
 const g=new Uint8Array(W*H);for(let i=0;i<W*H;i++)g[i]=(d[i*4]*3+d[i*4+1]*6+d[i*4+2])/10;
 // the background: the most common shade around the edge
 const hist=new Uint32Array(256);for(let x=0;x<W;x++){hist[g[x]]++;hist[g[(H-1)*W+x]]++}for(let y=0;y<H;y++){hist[g[y*W]]++;hist[g[y*W+W-1]]++}
 let bg=0;for(let v=1;v<256;v++)if(hist[v]>hist[bg])bg=v;
 const isBg=v=>Math.abs(v-bg)<=40;
 const rowClear=(y,x0,x1)=>{let n=0;for(let x=x0;x<x1;x++)if(!isBg(g[y*W+x]))if(++n>(x1-x0)*0.015)return false;return true};
 const colClear=(x,y0,y1)=>{let n=0;for(let y=y0;y<y1;y++)if(!isBg(g[y*W+x]))if(++n>(y1-y0)*0.015)return false;return true};
 const minGap=Math.max(2,Math.round(Math.min(W,H)*0.006)),out=[];
 // the stretches between gutters along one direction
 const bands=(n,clear,min)=>{const r=[];let s=-1,gap=0;
  for(let i=0;i<n;i++){if(clear(i)){gap++;if(s>=0&&gap>=minGap){r.push([s,i-gap+1]);s=-1}}else{if(s<0)s=i;gap=0}}
  if(s>=0)r.push([s,n]);return r.filter(([a,b])=>b-a>=min)};
 const cut=(x0,y0,x1,y1,depth,horiz)=>{
  const rows=bands(y1-y0,i=>rowClear(y0+i,x0,x1),H*0.04).map(([a,b])=>[y0+a,y0+b]);
  const cols=bands(x1-x0,i=>colClear(x0+i,y0,y1),W*0.06).map(([a,b])=>[x0+a,x0+b]);
  if(depth<6&&horiz&&rows.length>1){for(const [a,b] of rows)cut(x0,a,x1,b,depth+1,false);return}
  if(depth<6&&cols.length>1){const cs=cvRTL()?cols.slice().reverse():cols;for(const [a,b] of cs)cut(a,y0,b,y1,depth+1,true);return}
  if(depth<6&&!horiz&&rows.length>1){for(const [a,b] of rows)cut(x0,a,x1,b,depth+1,false);return}
  // a panel: trimmed to what's drawn in it
  const ys=rows.length?[rows[0][0],rows[rows.length-1][1]]:[y0,y1],xs=cols.length?[cols[0][0],cols[cols.length-1][1]]:[x0,x1];
  out.push({x:xs[0]/W,y:ys[0]/H,w:(xs[1]-xs[0])/W,h:(ys[1]-ys[0])/H})};
 cut(0,0,W,H,0,true);
 const ps=out.filter(p=>p.w*p.h>0.012);
 return ps.length>=2&&ps.length<=24?ps:[{x:0,y:0,w:1,h:1}]}
const cvPanelOn=()=>!!RS.cpanel&&RD.cv&&RD.cv.mode!=='strip'&&cvFit()==='page';
// every panel on the screen, in reading order, as [image, rect in the picture]
function cvPanelList(){const cv=RD.cv;if(!cv||!cv.box)return [];const ims=[...cv.box.querySelectorAll('img')];if(cvRTL())ims.reverse();
 const all=[];for(const im of ims){const i=+im.dataset.i;let ps=cv.panels.get(i);
  if(!ps&&im.complete&&im.naturalWidth){ps=cvFindPanels(im)||[{x:0,y:0,w:1,h:1}];cv.panels.set(i,ps)}
  for(const p of ps||[{x:0,y:0,w:1,h:1}])all.push([im,p])}
 return all}
function cvShowPanel(k,anim=true){const cv=RD.cv;if(!cv)return;const list=cvPanelList();if(!list.length)return;
 k=Math.max(0,Math.min(list.length-1,k));cv.pi=k;cv.pn=list.length;
 const [im,p]=list[k];cv.z=1;cv.tx=cv.ty=0;cv.zAnim=false;cvApply();
 const er=cv.el.getBoundingClientRect(),r=im.getBoundingClientRect();
 // the drawn picture inside the image box (object-fit: contain)
 const s=Math.min(r.width/im.naturalWidth,r.height/im.naturalHeight),dw=im.naturalWidth*s,dh=im.naturalHeight*s,ox=r.left+(r.width-dw)/2,oy=r.top+(r.height-dh)/2;
 const pw=p.w*dw,ph=p.h*dh,cx=ox+(p.x+p.w/2)*dw-(er.left+er.width/2),cy=oy+(p.y+p.h/2)*dh-(er.top+er.height/2);
 const z=Math.max(1,Math.min(6,Math.min(er.width/pw,er.height/ph)*0.96));
 cv.z=z;cv.tx=-cx*z;cv.ty=-cy*z;cv.zAnim=anim&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(cvAtEnd())rdEndReached();else $('rdEnd').hidden=true;
 cv.box.style.transition=cv.zAnim?'transform .32s ease':'none';cv.box.style.transform=`translate(${cv.tx}px,${cv.ty}px) scale(${cv.z})`;cv.el.classList.add('zoomed','panelled');
 // everything around the panel is dimmed, so the next one doesn't show beside it
 let m=cv.el.querySelector('.cvmask');if(!m){m=document.createElement('div');m.className='cvmask';m.setAttribute('aria-hidden','true');cv.el.append(m)}
 const mw=pw*z,mh=ph*z;m.style.transition=cv.zAnim?'all .32s ease':'none';Object.assign(m.style,{left:(er.width-mw)/2+'px',top:(er.height-mh)/2+'px',width:mw+'px',height:mh+'px'});m.hidden=false;
 rdUpdateChrome()}
// after a page is drawn in panel view: its first panel (its last, going back)
async function cvPanelsReady(dir){const cv=RD.cv;if(!cvPanelOn()||!cv.box)return;
 await Promise.all([...cv.box.querySelectorAll('img')].map(im=>im.decode?im.decode().catch(()=>{}):null));
 if(!RD.cv||!cvPanelOn())return;cvShowPanel(dir<0?cvPanelList().length-1:0,false)}
function cvPanelStep(d){const cv=RD.cv;if(!cvPanelOn()||cv.pi==null)return false;
 const n=cvPanelList().length,k=cv.pi+d;if(k<0||k>=n)return false;cvShowPanel(k);return true}
function cvSetPanel(on){RS.cpanel=!!on;
 // panels are zoomed from the whole page, so panel view fits the page (from Fit width or Actual size too)
 if(on&&cvFit()!=='page'){RS.cfit='page';if(typeof rdRenderSettings==='function')rdRenderSettings()}
 rdSaveSettings();const cv=RD.cv;if(!cv)return;
 $('rdPanels').setAttribute('aria-pressed',String(!!on));
 // the layout changes with it (panel view shows one page at a time), so the page is drawn again
 cv.pi=null;cv.el.classList.remove('panelled');{const m=cv.el.querySelector('.cvmask');if(m)m.remove()}cvResetZoom(true);cvBuild(true)}
// a new window size: the same panel, fitted again
addEventListener('resize',()=>{const cv=RD.cv;if(cv&&cv.pi!=null&&cvPanelOn())requestAnimationFrame(()=>cvShowPanel(cv.pi,false))});
