/* ---------- Comics: issues in series order, each series one stack you open ---------- */
// In Comics the list sorts by series and issue number unless you pick another order (Books keeps its own),
// and the covers view shows each series as a stack: its next unread issue on top, how many you've read.
let comicSer='';
const comicPlace=()=>kindOn&&libKind==='comic';
const SORT_KEY=()=>comicPlace()?LS+'-sort-comic':LS+'-sort';
function placeSort(tab){
 if(comicPlace()){let s='';try{s=localStorage.getItem(LS+'-sort-comic')||''}catch(e){}return s||(tab==='read'?'finished':'series')}
 let s='';try{s=localStorage.getItem(LS+'-sort')||''}catch(e){}
 return s||(tab==='read'?'finished':tab==='lent'?'due':'added')}
function placeView(){let v='';try{v=localStorage.getItem(comicPlace()?LS+'-bview-comic':LS+'-bview')||''}catch(e){}return v||(comicPlace()?'grid':'list')}
// the stacks: series with two or more issues here become one card each, in series order; the rest stay as they are
function comicStacks(list){
 if(!comicPlace()||comicSer||$('sort').value!=='series'||$('q').value.trim()||$('fGenre').value||$('fTag').value||selMode)return list;
 const groups=new Map();for(const b of list)if(b.series){const k=serKey(b.series);(groups.get(k)||groups.set(k,[]).get(k)).push(b)}
 const out=[],done=new Set();
 for(const b of list){
  const k=b.series?serKey(b.series):'',g=k&&groups.get(k);
  if(!g||g.length<2){out.push(b);continue}
  if(done.has(k))continue;done.add(k);
  const items=g.slice().sort((x,y)=>(x.seriesN??999)-(y.seriesN??999)||x.title.localeCompare(y.title));
  out.push({stack:true,series:items[0].series,items})}
 return out}
function stackHTML(s){
 const n=s.items.length,rd=s.items.filter(b=>b.status==='read').length,next=s.items.find(b=>b.status!=='read'&&b.status!=='dnf')||s.items[0];
 const p=n?Math.round(rd/n*100):0;
 return `<div class="gc gstack" role="button" tabindex="0" data-stack="${esc(s.series)}" aria-label="${esc(`${s.series}: ${n} issues, ${rd} read`)}">
  <div class="gcw"><span class="gstk" aria-hidden="true"></span>${coverHTML(next,'gcv')}<span class="gcount">${n}</span>${rd?`<span class="gbar"><i style="width:${p}%"></i></span>`:''}</div>
  <div class="gt">${esc(s.series)}</div><div class="gser">${rd===n?`All ${n} read`:rd?`${rd} of ${n} read`:`${n} issues`}</div>${next&&rd<n&&rd?`<div class="ga">Next: ${esc(serLabel(next)||next.title)}</div>`:''}</div>`}
function openComicSeries(name){comicSer=name;render();const b=$('cserBar');if(b)b.querySelector('button').focus()}
function closeComicSeries(){const was=comicSer;comicSer='';render();const c=was&&$('bgrid').querySelector(`[data-stack="${CSS.escape(was)}"]`);if(c)c.focus()}
function drawSerBar(){const bar=$('cserBar');if(!bar)return;const on=!!(comicSer&&comicPlace());bar.hidden=!on;if(!on)return;
 const its=[...books.entries()].map(([id,b])=>({...b,id})).filter(b=>bookKind(b)==='comic'&&b.series&&serKey(b.series)===serKey(comicSer)),rd=its.filter(b=>b.status==='read').length;
 $('cserName').textContent=comicSer;$('cserInfo').textContent=`${its.length} issue${its.length===1?'':'s'} · ${rd} read`;
 const next=its.sort((x,y)=>(x.seriesN??999)-(y.seriesN??999)).find(b=>b.status!=='read'&&b.status!=='dnf'&&b.file);
 $('cserNext').hidden=!next;if(next){$('cserNext').dataset.id=next.id;$('cserNext').textContent=`📖 Read ${serLabel(next)||next.title}`}}
$('cserBack').onclick=closeComicSeries;
$('cserNext').onclick=e=>{const id=e.currentTarget.dataset.id;if(id)openReader(id)};
