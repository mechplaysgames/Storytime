/* ---------- Years page: books + pages per year ---------- */
let yView=String(new Date().getFullYear()),goals={},goalsRef=null;
try{goals=JSON.parse(localStorage.getItem(LS+'-goals')||'{}')||{}}catch(e){}
const MON=[...Array(12)].map((_,i)=>new Date(2026,i,1).toLocaleDateString(I18N.locale,{month:'short'}));
function typicalPages(){const k=[...books.values()].map(b=>b.pages).filter(n=>n>20).sort((a,b)=>a-b);return k.length>=3?k[Math.floor(k.length/2)]:320}
// a book's length: its page count, else Claude's estimate, else the library's typical length
function lenOf(b,typ){return b.pages?{n:b.pages,est:false}:b.pagesEst?{n:b.pagesEst,est:true,src:'claude'}:{n:typ,est:true,src:'typical'}}
// percent read as of the end of a date key (keys compare as strings; "2026-03-00" = before March)
// one period per read: [s, e) with its finish day f
function periods(b){
 const past=b.reads||[];
 if(!past.length)return [{s:'0000',e:'9999',f:b.status==='read'?b.finished:null}];
 const out=[];let prevF='0000';
 for(const r of past){const s=r.s&&r.s>prevF?r.s:(prevF==='0000'?'0000':nextDay(prevF));out.push({s,f:r.f});prevF=r.f}
 const cs=b.started&&b.started>prevF?b.started:nextDay(prevF);
 out.push({s:cs,f:b.status==='read'?b.finished:null});
 for(let i=0;i<out.length;i++)out[i].e=i+1<out.length?out[i+1].s:'9999';
 return out}
const nextDay=d=>{const x=new Date(d+'T12:00');x.setDate(x.getDate()+1);return ymd(x)};
function pctIn(b,P,key){if(key<P.s)return 0;if(P.f&&P.f<=key)return 100;let p=0;for(const x of b.log||[])if(x.d>=P.s&&x.d<P.e&&x.d<=key&&x.p>p)p=x.p;return p}
function pctAt(b,key){const ps=periods(b);let P=ps[0];for(const x of ps)if(x.s<=key)P=x;return pctIn(b,P,key)}
function pagesIn(b,from,to,typ){let d=0;for(const P of periods(b))d+=Math.max(0,pctIn(b,P,to)-pctIn(b,P,from));if(d<=0)return {n:0,est:false};const L=lenOf(b,typ);return {n:L.n*d/100,est:L.est}}
// worked out once per year until a book changes, so the "every year" table and coming back are quick
const yearCache=new Map();let yearCacheKey=null;
function yearStats(Y,typ){
 const ck=books.size+'/'+booksVer;if(yearCacheKey!==books||yearCache.ck!==ck){yearCache.clear();yearCacheKey=books;yearCache.ck=ck}
 const key=Y+'/'+typ;if(!yearCache.has(key))yearCache.set(key,yearStatsNow(Y,typ));return yearCache.get(key)}
function yearStatsNow(Y,typ){
 const from=`${Y-1}-12-31`,to=`${Y}-12-31`,fin=[],all=[];
 // only books with some reading history can count towards a year
 for(const [id,b] of books){if(!(b.log||[]).length&&!(b.reads||[]).length&&!(b.status==='read'&&b.finished))continue;
  all.push(b);for(const r of finishes(b))if(r.f.startsWith(Y))fin.push({id,...b,started:r.s,finished:r.f,readN:r.n})}
 fin.sort((a,b)=>a.finished.localeCompare(b.finished));
 let pages=0,est=false,estN=0;const months=MON.map(()=>({pages:0,books:0}));
 for(const b of all){const r=pagesIn(b,from,to,typ);if(r.n>0){pages+=r.n;if(r.est){est=true;estN++}}else continue;
  for(let m=0;m<12;m++){const mm=String(m+1).padStart(2,'0'),nx=m===11?`${Y}-12-31`:`${Y}-${String(m+2).padStart(2,'0')}-00`;months[m].pages+=pagesIn(b,`${Y}-${mm}-00`,nx,typ).n}}
 fin.forEach(b=>months[+b.finished.slice(5,7)-1].books++);
 const rated=fin.filter(b=>b.rating>0),lens=fin.map(b=>lenOf(b,typ).n);
 const act=activity(),days=Object.keys(act).filter(d=>d.startsWith(Y)&&Object.keys(act[d]).some(id=>books.has(id))).length;
 const g={};fin.forEach(b=>{if(b.genre)g[b.genre]=(g[b.genre]||0)+1});
 return {fin,pages:Math.round(pages),est,estN,months,days,avgR:rated.length?rated.reduce((s,b)=>s+b.rating,0)/rated.length:0,
  avgLen:lens.length?Math.round(lens.reduce((a,b)=>a+b,0)/lens.length):0,genres:Object.entries(g).sort((a,b)=>b[1]-a[1]),lenEst:fin.some(b=>!b.pages)};
}
// a year up to a day in it ("-06-30"): books finished, pages and reading days
function yearUpTo(Y,md,typ){const s=yearStats(Y,typ),to=Y+md,act=activity();let pages=0;
 for(const b of books.values())if((b.log||[]).length||(b.reads||[]).length||(b.status==='read'&&b.finished))pages+=pagesIn(b,`${Y-1}-12-31`,to,typ).n;
 return {books:s.fin.filter(b=>b.finished<=to).length,pages:Math.round(pages),days:Object.keys(act).filter(d=>d.startsWith(String(Y))&&d<=to&&Object.keys(act[d]).some(id=>books.has(id))).length}}
// pages an hour in each month of a year, from timed reading (a month needs 20 minutes of it to count)
function speedMonths(Y){const m=MON.map(()=>({p:0,t:0}));
 for(const b of books.values()){if(!b.pages||b.mode==='time')continue;
  for(const x of b.sessions||[]){if(!x.d.startsWith(String(Y))||x.p0==null||x.p1==null||x.p1<=x.p0)continue;const k=m[+x.d.slice(5,7)-1];k.p+=(x.p1-x.p0)/100*b.pages;k.t+=x.m}}
 return m.map(k=>k.t>=20?Math.round(k.p/k.t*60):0)}
const ap=(n,est)=>`${est?'<span class="approx">≈</span>':''}${Math.round(n).toLocaleString()}`;
function hbars(rows,max){return rows.length?rows.map(([nm,v,lbl])=>`<div class="hb"><span class="nm" title="${esc(nm)}">${esc(nm)}</span><span class="tr"><i style="width:${(v/max*100).toFixed(1)}%"></i></span><span class="v">${esc(lbl??v)}</span></div>`).join(''):'<p class="hint">Nothing yet.</p>'}
function renderYears(){
 const typ=typicalPages(),cur=String(new Date().getFullYear());
 const ys=new Set([cur,yView]);for(const b of books.values()){if(b.finished)ys.add(String(b.finished).slice(0,4));(b.log||[]).forEach(x=>ys.add(x.d.slice(0,4)));(b.reads||[]).forEach(r=>ys.add(r.f.slice(0,4)))}
 const years=[...ys].filter(y=>/^\d{4}$/.test(y)).sort();
 $('ySel').innerHTML=[...years].reverse().map(y=>`<option${y===yView?' selected':''}>${y}</option>`).join('');
 $('yPrev').disabled=years.indexOf(yView)<=0;$('yNext').disabled=years.indexOf(yView)>=years.length-1;
 const Y=+yView,st=yearStats(Y,typ),isCur=yView===cur;
 const doy=isCur?Math.ceil((Date.now()-new Date(Y,0,1))/864e5):(Y%4===0?366:365);
 $('yHero').innerHTML=[
  ['big',st.fin.length,`book${st.fin.length===1?'':'s'} finished`,st.lenEst&&st.fin.length?'':''],
  ['big',ap(st.pages,st.est),'pages read',st.est?`includes ${st.estN} book${st.estN>1?'s':''} with an estimated length`:'from your logged progress'],
  ['',st.days,'reading days',`of ${doy}${isCur?' so far':''}`],
  ...(()=>{const tm=[...books.values()].reduce((a,b)=>a+minsOn(b,`${Y}-01-01`,`${Y}-12-31`),0);const ns=[...books.values()].reduce((a,b)=>a+(b.sessions||[]).filter(x=>x.d.startsWith(String(Y))).length,0);return tm?[['',hm(tm),'timed reading',`${ns} session${ns===1?'':'s'}`]]:[]})(),
  ['',st.pages?Math.round(st.pages/doy).toLocaleString():'0','pages a day','on average'],
  ['',st.avgLen?ap(st.avgLen,st.lenEst):'—','average length','pages per finished book'],
  ['',st.avgR?st.avgR.toFixed(2)+'<i class="u" aria-hidden="true">★</i>':'—','average rating',`${st.fin.filter(b=>b.rating>0).length} rated`]
 ].map(([c,v,l,sm])=>`<div class="yh ${c}"><b>${/^\d/.test(v)&&/\p{L}/u.test(v)&&!/</.test(v)?String(v).replace(/\p{L}[\p{L}.]*/gu,'<i class="u">$&</i>'):v}</b><span>${esc(l)}</span>${sm?`<small>${esc(sm)}</small>`:''}</div>`).join('');
 // goal
 const goal=+goals[yView]||0;
 if(goal&&!goalEdit){const done=st.fin.length,exp=isCur?goal*doy/(Y%4===0?366:365):goal,ahead=Math.round(done-exp);
  $('yGoal').innerHTML=`<span>Goal: <b>${done} of ${goal}</b> books</span><span class="bar"><i style="width:${Math.min(100,done/goal*100).toFixed(1)}%"></i></span>
   <span class="hint">${done>=goal?'Goal reached!':isCur?(ahead>=0?`${ahead?ahead+' ahead of':'right on'} pace`:`${-ahead} behind pace`)+` · ${goal-done} to go`:`${goal-done} short`}</span>${canEdit?'<button type="button" class="sm" data-goal>Change</button>':''}`}
 else $('yGoal').innerHTML=canEdit?`<span>Reading goal for ${esc(yView)}:</span><input type="number" min="1" max="999" id="goalIn" value="${goal||''}" placeholder="e.g. 24" aria-label="Books to read in ${esc(yView)}"><span class="hint">books</span><button type="button" class="sm" id="goalSet">${goal?'Save':'Set goal'}</button>${goal?'<button type="button" class="sm" id="goalClear">Remove goal</button>':''}`:'';
 $('yGoal').hidden=!goal&&!canEdit;
 renderChallenges();
 // months
 const maxP=Math.max(1,...st.months.map(m=>m.pages)),nowM=isCur?new Date().getMonth():-1;
 $('yMonths').innerHTML=st.months.map((m,i)=>`<div class="mo${i===nowM?' now':''}" title="${esc(MON[i])}: ${Math.round(m.pages).toLocaleString()} pages, ${m.books} finished"><span class="bk">${m.books||''}</span>
  <span class="col"><i style="height:${(m.pages/maxP*100).toFixed(1)}%"></i></span><span class="pg">${m.pages?Math.round(m.pages).toLocaleString():''}</span><span class="ml">${esc(MON[i])}</span></div>`).join('');
 // breakdowns
 const gr=st.genres.slice(0,7);$('yGenres').innerHTML=hbars(gr,gr[0]?.[1]||1);
 const au={};st.fin.forEach(b=>splitAuthors(b.author).forEach(a=>au[a]=(au[a]||0)+1));const ar=Object.entries(au).sort((a,b)=>b[1]-a[1]).slice(0,7);
 $('yAuthors').innerHTML=hbars(ar,ar[0]?.[1]||1);
 const rb=[5,4,3,2,1,0].map(n=>[n===5?'5 stars':n===0?'Under 1':`${n}–${n}¾`,st.fin.filter(b=>b.rating>0&&Math.min(5,Math.floor(b.rating))===n).length]).filter(r=>r[0]!=='Under 1'||r[1]);
 $('yRatings').innerHTML=hbars(rb,Math.max(1,...rb.map(r=>r[1])))+(st.fin.some(b=>!b.rating)?`<p class="hint">${st.fin.filter(b=>!b.rating).length} not rated</p>`:'');
 const byLen=[...st.fin].sort((a,b)=>lenOf(b,typ).n-lenOf(a,typ).n),top=[...st.fin].filter(b=>b.rating).sort((a,b)=>b.rating-a.rating)[0];
 const speed=st.fin.filter(b=>b.started&&b.finished>=b.started).map(b=>({b,d:Math.round((new Date(b.finished+'T12:00')-new Date(b.started+'T12:00'))/864e5)+1})).sort((a,b)=>a.d-b.d);
 const hl=st.fin.length?[['Longest',byLen[0],`${ap(lenOf(byLen[0],typ).n,!byLen[0].pages)} pages`],['Shortest',byLen[byLen.length-1],`${ap(lenOf(byLen[byLen.length-1],typ).n,!byLen[byLen.length-1].pages)} pages`],
  ['Top rated',top,top?fmtR(top.rating)+' ★':''],['Quickest read',speed[0]?.b,speed[0]?`${speed[0].d} day${speed[0].d>1?'s':''}`:''],['First of the year',st.fin[0],fmtD(st.fin[0].finished)],['Latest',st.fin[st.fin.length-1],fmtD(st.fin[st.fin.length-1].finished)]].filter(r=>r[1]):[];
 $('yHigh').innerHTML=hl.length?hl.map(([l,b,v])=>`<div class="hl"><span>${l}</span><span><b>${esc(b.title)}</b> · ${v}</span></div>`).join(''):'<p class="hint">Finish a book this year to see highlights.</p>';
 // the year before: up to the same day while the year is still going, whole years afterwards
 {const upTo=isCur?today().slice(4):'-12-31',a=yearUpTo(Y,upTo,typ),b=yearUpTo(Y-1,upTo,typ);
  $('yCmpCard').hidden=!(b.books||b.pages);
  $('yCmpSub').textContent=isCur?'Up to the same day last year':'';
  $('yCmp').innerHTML=[['Books',a.books,b.books],['Pages read',a.pages,b.pages],['Reading days',a.days,b.days]].map(([l,x,z])=>{const m=Math.max(1,x,z),d=x-z;
   return `<div class="yc"><b>${l}</b><span class="yd${d>0?' up':''}">${d>0?'+':d<0?'−':''}${Math.abs(d).toLocaleString(I18N.locale)}</span>
    <span class="yn">${Y}</span><span class="tr"><i style="width:${(x/m*100).toFixed(1)}%"></i></span><span class="v">${x.toLocaleString(I18N.locale)}</span>
    <span class="yn">${Y-1}</span><span class="tr was"><i style="width:${(z/m*100).toFixed(1)}%"></i></span><span class="v">${z.toLocaleString(I18N.locale)}</span></div>`}).join('')}
 const tally=f=>{const c={};st.fin.forEach(b=>[].concat(f(b)||[]).forEach(k=>{if(k)c[k]=(c[k]||0)+1}));return Object.entries(c).sort((x,y)=>y[1]-x[1])};
 const fm=tally(b=>b.format),mo=tally(b=>b.moods).slice(0,7),pc=tally(b=>b.pace),none=t=>`<p class="hint">${t}</p>`;
 $('yFormats').innerHTML=hbars(fm,fm[0]?.[1]||1);
 $('yMoods').innerHTML=mo.length?hbars(mo,mo[0][1]):none('Pick moods for a book in its editor to see them here.');
 $('yPace').innerHTML=pc.length?hbars(PACES.map(p=>[p,(pc.find(x=>x[0]===p)||[0,0])[1]]),pc[0][1]):none('Set a book’s pace in its editor to see it here.');
 {const sp=speedMonths(Y),mx=Math.max(0,...sp);
  $('ySpeed').innerHTML=mx?`<div class="months spd">${sp.map((v,i)=>`<div class="mo"><span class="bk">${v||''}</span><span class="col"><i style="height:${v?(v/mx*100).toFixed(1):0}%"></i></span><span class="ml">${esc(MON[i])}</span></div>`).join('')}</div>`
   :none('Read in Storytime, or use the reading timer, to see your speed here.')}
 // shelf of the year
 $('yShelfSub').textContent=st.fin.length?`In the order you finished them`:'';
 $('yShelf').innerHTML=st.fin.length?st.fin.map(b=>`<button type="button" data-id="${esc(b.id)}" title="${esc(b.title)}">${coverHTML(b)}<span>${esc(fmtD(b.finished).replace(/,\s*\d{4}$/,''))}${b.readN>1?' · reread':''}</span></button>`).join('')
  :`<p class="hint">No books finished in ${esc(yView)} yet. Books get a finish date when you mark them read.</p>`;
 // every year
 $('yAll').innerHTML=[...years].reverse().map(y=>{const s2=yearStats(+y,typ);if(!s2.fin.length&&!s2.pages)return '';
  return `<tr class="${y===yView?'cur':''}" data-y="${y}"><td>${y}</td><td class="n">${s2.fin.length}</td><td class="n">${ap(s2.pages,s2.est)}</td><td class="n">${s2.avgLen?ap(s2.avgLen,s2.lenEst):'—'}</td><td class="n">${s2.avgR?s2.avgR.toFixed(2):'—'}</td><td>${esc(s2.genres[0]?.[0]||'—')}</td></tr>`}).join('')||'<tr><td colspan="6" class="hint">Nothing logged yet.</td></tr>';
 // estimates
 const noLen=[...books.values()].filter(b=>!b.pages&&!b.pagesEst&&(b.status==='read'||b.status==='reading'||(b.log||[]).length)).length;
 const clEst=[...books.values()].filter(b=>!b.pages&&b.pagesEst).length;
 $('yEst').innerHTML=(noLen||clEst)?`<span>≈ marks approximate figures.${clEst?` ${clEst} book${clEst>1?'s use':' uses'} Claude’s estimate of its length.`:''}${noLen?` ${noLen} book${noLen>1?'s have':' has'} no page count and ${noLen>1?'are':'is'} counted at a typical ${typ.toLocaleString()} pages.`:''}</span>${noLen&&canEdit&&sampleOK?'<button type="button" class="sm" id="estBtn">Estimate lengths with Claude</button>':''}`:'';
}
$('ySel').addEventListener('change',()=>{yView=$('ySel').value;goalEdit=false;renderYears()});
/* ---------- reading challenges: goals beyond a book count ---------- */
const CH_KINDS={genre:['Books in a genre','genre'],tag:['Books with a tag','tag'],author:['Books by an author','author'],long:['Long books','pages',500],short:['Short books','pages',200],genres:['Different genres',''],authors:['Different authors',''],series:['Books in a series',''],reread:['Rereads','']};
const chList=()=>Array.isArray(goals._ch)?goals._ch:[];
function chCount(c,Y){
 const fin=[...books.values()].flatMap(b=>finishes(b).filter(r=>r.f.startsWith(String(Y))).map(r=>({...b,readN:r.n})));
 const v=String(c.v??'').toLowerCase(),n=Number(c.v)||CH_KINDS[c.k]?.[2]||0;
 const hit={genre:b=>String(b.genre||'').toLowerCase()===v,tag:b=>(b.tags||[]).some(t=>t.toLowerCase()===v),author:b=>splitAuthors(b.author).some(a=>entKey(a)===entKey(c.v||'')),
  long:b=>(b.pages||b.pagesEst||0)>=n,short:b=>(b.pages||b.pagesEst)&&(b.pages||b.pagesEst)<n,series:b=>!!b.series,reread:b=>b.readN>1}[c.k];
 if(c.k==='genres'){const s=new Set(fin.map(b=>b.genre).filter(Boolean));return {n:s.size,which:[...s]}}
 if(c.k==='authors'){const s=new Set(fin.map(b=>splitAuthors(b.author)[0]).filter(Boolean));return {n:s.size,which:[...s]}}
 const got=hit?fin.filter(hit):[];return {n:got.length,which:got.map(b=>b.title)};
}
const chName=c=>{const n=c.n;return c.k==='genre'?`${n} ${c.v} book${n===1?'':'s'}`:c.k==='tag'?`${n} book${n===1?'':'s'} tagged “${c.v}”`:c.k==='author'?`${n} book${n===1?'':'s'} by ${c.v}`
 :c.k==='long'?`${n} book${n===1?'':'s'} of ${c.v||500}+ pages`:c.k==='short'?`${n} book${n===1?'':'s'} under ${c.v||200} pages`:c.k==='genres'?`${n} different genres`:c.k==='authors'?`${n} different authors`:c.k==='series'?`${n} books in a series`:`${n} rereads`};
function renderChallenges(){
 const Y=yView,list=chList().filter(c=>String(c.y)===String(Y));
 $('yChalCard').hidden=!list.length&&!canEdit;
 $('yChalSub').textContent=list.length?`${list.filter(c=>chCount(c,Y).n>=c.n).length} of ${list.length} complete`:'Set yourself a challenge for the year';
 $('yChal').innerHTML=list.map(c=>{const r=chCount(c,Y),done=r.n>=c.n;
  return `<div class="chi${done?' done':''}" title="${esc(r.which.slice(0,30).join(', '))}"><span class="nm">${esc(chName(c))}</span><span class="ct">${Math.min(r.n,c.n)} of ${c.n}${canEdit?` <button type="button" class="lnk" data-chdel="${esc(c.id)}" aria-label="Delete this challenge">✕</button>`:''}</span><span class="bar"><i style="width:${Math.min(100,r.n/c.n*100).toFixed(1)}%"></i></span></div>`}).join('');
 if(!canEdit){$('yChalAdd').innerHTML='';return}
 if(!$('chKind')){
  $('yChalAdd').innerHTML=`<select id="chKind" aria-label="Kind of challenge">${Object.entries(CH_KINDS).map(([k,[l]])=>`<option value="${k}">${l}</option>`).join('')}</select><span id="chVal"></span><label class="hint" style="margin:0">Target <input type="number" id="chN" min="1" max="999" value="12" aria-label="How many"></label><button type="button" class="sm" id="chAdd">＋ Add challenge</button>`;
  const val=()=>{const k=$('chKind').value,t=CH_KINDS[k][1];
   $('chVal').innerHTML=t==='genre'?`<select id="chV" aria-label="Genre">${GENRES.map(g=>`<option>${esc(g)}</option>`).join('')}</select>`:t==='tag'?`<input id="chV" list="chTags" placeholder="Tag" aria-label="Tag"><datalist id="chTags">${allTags().map(x=>`<option value="${esc(x.t)}">`).join('')}</datalist>`
    :t==='author'?`<input id="chV" list="authorList" placeholder="Author" aria-label="Author">`:t==='pages'?`<label class="hint" style="margin:0">${k==='long'?'at least':'under'} <input type="number" id="chV" value="${CH_KINDS[k][2]}" min="1" aria-label="Pages"> pages</label>`:''};
  $('chKind').onchange=val;val();
  $('chAdd').onclick=()=>{const k=$('chKind').value,v=$('chV')?$('chV').value.trim():'',n=parseInt($('chN').value,10);
   if(CH_KINDS[k][1]&&!v){$('chV').focus();return}if(!(n>0)){$('chN').focus();return}
   saveGoals({...goals,_ch:[...chList(),{id:newId(),y:String(yView),k,v,n}]})};
 }
}
$('yChal').addEventListener('click',e=>{const d=e.target.closest('[data-chdel]');if(d)saveGoals({...goals,_ch:chList().filter(c=>c.id!==d.dataset.chdel)})});
/* ---------- share my year: a 1080×1350 picture of the year ---------- */
const loadImg=src=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.onerror=()=>r(null);i.src=src});
function wrapText(c,t,x,y,w,lh,max){const words=String(t).split(/\s+/);let line='',n=0;
 for(let i=0;i<words.length;i++){const test=line?line+' '+words[i]:words[i];
  if(c.measureText(test).width>w&&line){if(n===max-1){while(line&&c.measureText(line+'…').width>w)line=line.slice(0,-1);c.fillText(line.replace(/[\s,.;:]+$/,'')+'…',x,y);return n+1}c.fillText(line,x,y);y+=lh;n++;line=words[i]}else line=test}
 if(line){c.fillText(line,x,y);n++}return n}
async function yearImage(Y){
 const typ=typicalPages(),st=yearStats(Y,typ),W=1080,H=1350,cv=document.createElement('canvas');cv.width=W;cv.height=H;const c=cv.getContext('2d');
 {const ft=c.fillText.bind(c),mt=c.measureText.bind(c);c.fillText=(s,...a)=>ft(_t(String(s)),...a);c.measureText=s=>mt(_t(String(s)))}// in the chosen language
 const css=getComputedStyle(document.documentElement),acc=(css.getPropertyValue('--acc')||'#b0306a').trim()||'#b0306a';
 const serif='"Young Serif", Literata, Georgia, serif',sans='"Inter Tight", system-ui, sans-serif';
 try{await document.fonts.ready}catch(e){}
 // night-sky background with a soft glow
 const g=c.createLinearGradient(0,0,W,H);g.addColorStop(0,'#1a1230');g.addColorStop(.55,'#2a1838');g.addColorStop(1,'#120d1c');c.fillStyle=g;c.fillRect(0,0,W,H);
 const rg=c.createRadialGradient(W*.8,H*.12,10,W*.8,H*.12,520);rg.addColorStop(0,'rgba(196,120,255,.28)');rg.addColorStop(1,'rgba(196,120,255,0)');c.fillStyle=rg;c.fillRect(0,0,W,H);
 let seed=Y;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
 for(let i=0;i<120;i++){c.fillStyle=`rgba(255,255,255,${.15+rnd()*.5})`;c.beginPath();c.arc(rnd()*W,rnd()*H*.45,rnd()*1.6+.3,0,7);c.fill()}
 const P=72;c.textBaseline='alphabetic';
 c.fillStyle='rgba(255,255,255,.7)';c.font=`600 26px ${sans}`;c.fillText(String(appName||'Storytime').toUpperCase().split('').join(String.fromCharCode(8202)),P,P+20);
 c.fillStyle='#fff';c.font=`86px ${serif}`;c.fillText(`My ${Y}`,P,P+130);c.fillText('in books',P,P+225);
 // the three big numbers
 const big=[[st.fin.length,st.fin.length===1?'book':'books'],[Math.round(st.pages).toLocaleString(),'pages'],[st.days,st.days===1?'reading day':'reading days']];
 big.forEach(([v,l],i)=>{const x=P+i*320;c.fillStyle='#fff';c.font=`72px ${serif}`;c.fillText(String(v),x,P+360);c.fillStyle='rgba(255,255,255,.65)';c.font=`500 28px ${sans}`;c.fillText(l,x,P+402)});
 // covers of the year, newest last, up to 12
 const covs=st.fin.slice(-12),cw=150,ch=225,gap=(W-2*P-6*cw)/5,y0=P+460;
 for(let i=0;i<covs.length;i++){const b=covs[i],x=P+(i%6)*(cw+gap),y=y0+Math.floor(i/6)*(ch+28);
  c.save();c.shadowColor='rgba(0,0,0,.45)';c.shadowBlur=18;c.shadowOffsetY=8;c.fillStyle=colorOf(b);c.fillRect(x,y,cw,ch);c.restore();
  const id=coverOf(b),img=id&&/^[\w-]{8,64}$/.test(id)?await loadImg('/_blob/'+id):null;
  if(img){const r=Math.max(cw/img.width,ch/img.height),iw=img.width*r,ih=img.height*r;c.save();c.beginPath();c.rect(x,y,cw,ch);c.clip();c.drawImage(img,x+(cw-iw)/2,y+(ch-ih)/2,iw,ih);c.restore()}
  else{c.fillStyle='rgba(255,255,255,.9)';c.font=`19px ${serif}`;wrapText(c,b.title,x+12,y+34,cw-24,23,4);c.fillStyle='rgba(255,255,255,.6)';c.font=`13px ${sans}`;wrapText(c,b.author,x+12,y+ch-16,cw-24,16,1)}}
 if(!covs.length){c.fillStyle='rgba(255,255,255,.6)';c.font=`30px ${sans}`;c.fillText('No books finished yet. Plenty of year left!',P,y0+60)}
 // a few highlights
 const rows=covs.length>6?2:covs.length?1:1,y1=y0+rows*(ch+28)+40;
 const au={};st.fin.forEach(b=>splitAuthors(b.author).forEach(a=>au[a]=(au[a]||0)+1));const topA=Object.entries(au).sort((a,b)=>b[1]-a[1])[0];
 const fav=[...st.fin].filter(b=>b.rating).sort((a,b)=>b.rating-a.rating)[0],longest=[...st.fin].sort((a,b)=>lenOf(b,typ).n-lenOf(a,typ).n)[0];
 const goal=+goals[String(Y)]||0;
 const hl=[fav?['Favourite',`${fav.title} · ${fmtR(fav.rating)}★`]:null,st.genres[0]?['Top genre',st.genres[0][0]]:null,topA&&topA[1]>1?['Most-read author',`${topA[0]} · ${topA[1]} books`]:null,
  longest&&st.fin.length>1?['Longest',`${longest.title} · ${lenOf(longest,typ).n.toLocaleString()} pages`]:null,goal?['Reading goal',st.fin.length>=goal?`${goal} books — reached! 🎉`:`${st.fin.length} of ${goal} books`]:null].filter(Boolean).slice(0,4);
 hl.forEach(([k,v],i)=>{const y=y1+i*62;c.fillStyle=acc;c.fillRect(P,y-24,6,30);c.fillStyle='rgba(255,255,255,.6)';c.font=`500 24px ${sans}`;c.fillText(k,P+24,y);c.fillStyle='#fff';c.font=`600 30px ${sans}`;
  let t=v;while(c.measureText(t).width>W-2*P-300&&t.length>4)t=t.slice(0,-2);if(t!==v)t=t.replace(/\s*\S?$/,'')+'…';c.fillText(t,P+300,y)});
 // a small credit along the bottom, unless it's turned off
 if(shareCredit()){c.fillStyle='rgba(255,255,255,.5)';c.font=`500 22px ${sans}`;c.textAlign='center';c.fillText('Made with Storytime · mechplaysgames.github.io/Storytime',W/2,H-34);c.textAlign='left'}
 return cv;
}
let shareBlob=null;
const shareCredit=()=>{try{return localStorage.getItem(LS+'-sharecredit')!=='off'}catch(e){return true}};
$('shareCred').checked=shareCredit();
$('shareCred').onchange=()=>{try{localStorage.setItem(LS+'-sharecredit',$('shareCred').checked?'on':'off')}catch(e){}$('yShare').onclick()};
$('yShare').onclick=async()=>{$('share').classList.add('on');$('shareMsg').textContent='Drawing…';$('shareImg').removeAttribute('src');$('shareSave').disabled=$('shareCopy').disabled=true;
 try{const cv=await yearImage(+yView);shareBlob=await new Promise(r=>cv.toBlob(r,'image/png'));$('shareImg').src=URL.createObjectURL(shareBlob);$('shareMsg').textContent='';$('shareSave').disabled=$('shareCopy').disabled=false;
  $('shareCopy').hidden=!(navigator.clipboard&&window.ClipboardItem)}
 catch(e){$('shareMsg').textContent='Couldn’t draw the picture.'}};
const shareName=()=>`my-${yView}-in-books.png`;
$('shareSave').onclick=async()=>{if(!shareBlob)return;
 const dl=window.claude&&claude.use&&!window.__STORYTIME_STANDALONE?await claude.use('downloads').catch(()=>null):null;
 if(dl){try{await dl.save({filename:shareName(),data:shareBlob});$('shareMsg').textContent=`Saved ${shareName()}.`;return}catch(e){}}
 const a=document.createElement('a');a.href=URL.createObjectURL(shareBlob);a.download=shareName();document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60e3);
 $('shareMsg').textContent=`Saved ${shareName()} to your downloads.`};
$('shareCopy').onclick=async()=>{if(!shareBlob)return;try{await navigator.clipboard.write([new ClipboardItem({'image/png':shareBlob})]);$('shareMsg').textContent='Copied. Paste it into a post or message.'}catch(e){$('shareMsg').textContent='Copying images isn’t allowed here. Use Save image instead.'}};
$('shareClose').onclick=()=>$('share').classList.remove('on');
$('share').addEventListener('click',e=>{if(e.target===$('share'))$('share').classList.remove('on')});
$('stats').addEventListener('click',e=>{if(e.target.closest('[data-setgoal]')){yView=String(new Date().getFullYear());goalEdit=true;location.hash='#years';setTimeout(()=>{renderYears();$('goalIn')&&$('goalIn').focus()},60)}});
$('yPrev').onclick=()=>{const o=[...$('ySel').options].map(x=>x.value).reverse(),i=o.indexOf(yView);if(i>0){yView=o[i-1];renderYears()}};
$('yNext').onclick=()=>{const o=[...$('ySel').options].map(x=>x.value).reverse(),i=o.indexOf(yView);if(i<o.length-1){yView=o[i+1];renderYears()}};
$('yShelf').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)openBook(b.dataset.id)});
$('yAll').addEventListener('click',e=>{const r=e.target.closest('tr[data-y]');if(r){yView=r.dataset.y;renderYears();$('yrPage').scrollIntoView({block:'start'})}});
async function saveGoals(next){const prev=goals;goals=next;renderYears();stats();try{if(goalsRef)await goalsRef.set(goals);else localStorage.setItem(LS+'-goals',JSON.stringify(goals))}catch(e){goals=prev;renderYears();toast('Could not save the goal.')}}
let goalEdit=false;
$('yGoal').addEventListener('click',e=>{
 if(e.target.id==='goalSet'){const n=parseInt($('goalIn').value,10);if(n>0&&n<1000){goalEdit=false;saveGoals({...goals,[yView]:n})}else $('goalIn').focus()}
 if(e.target.id==='goalClear'){const g={...goals};delete g[yView];goalEdit=false;saveGoals(g)}
 if(e.target.closest('[data-goal]')){goalEdit=true;renderYears();$('goalIn').focus()}
});
$('yGoal').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='goalIn'){e.preventDefault();$('goalSet').click()}});
// Claude estimates typical page counts for books that have none
$('yEst').addEventListener('click',async e=>{
 if(e.target.id!=='estBtn')return;const s=await claude.use('sample');if(!s)return;
 const need=[...books.entries()].filter(([,b])=>!b.pages&&!b.pagesEst).slice(0,60);if(!need.length)return;
 e.target.disabled=true;e.target.textContent='Estimating…';
 const prompt=`Estimate the typical printed page count of each book (a standard paperback or hardcover edition). Answer with JSON only: {"pages":{"<id>":number}} using the ids given; use 0 if you don't recognise a book.\n`+need.map(([id,b])=>`${id}: ${b.title}${b.author?' by '+b.author:''}${b.year?' ('+b.year+')':''}`).join('\n');
 try{let r;if(typeof s.json==='function')r=await s.json(prompt,{modelTier:'quick'});else{const t=(await s(prompt,{modelTier:'quick'})).text;r=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}
  let n=0;for(const [id] of need){const v=Math.round(Number(r&&r.pages&&r.pages[id]));const b=books.get(id);if(b&&v>10&&v<5000&&!b.pages){await put(id,clean({...b,pagesEst:v}));n++;if(col)await new Promise(r=>setTimeout(r,120))}}
  toast(n?`Estimated the length of ${n} book${n>1?'s':''}.`:'Claude couldn’t estimate those.');
 }catch(err){toast(err&&err.code==='rate_limited'?'Too many lookups — try again in a minute.':'The estimate did not work this time.')}
 renderYears();
});

