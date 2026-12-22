/* ---------- switching between an audiobook and its ebook ----------
   Two entries with the same title and author, one with an audiobook file and one with an EPUB or text file,
   are the same book. The files don't say which second goes with which sentence, so it's worked out: chapters
   with the same number or name in both are lined up, and the place in between is estimated from how far through
   the text you are. When that lands on the wrong sentence, picking the right one matches the two there for
   good, and everywhere near it gets closer too. Matches are kept on the audiobook ("sync"). */
const SW_NUM={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
function swNumber(w){ // "12", "xii", "twelve", "twenty-one"
 if(/^\d+$/.test(w))return +w;
 const p=w.split('-');if(p.every(x=>SW_NUM[x]))return p.reduce((a,x)=>a+SW_NUM[x],0);
 if(/^(?=[ivxlc])(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(w)){const V={i:1,v:5,x:10,l:50,c:100};let n=0;for(let i=0;i<w.length;i++)n+=V[w[i]]<(V[w[i+1]]||0)?-V[w[i]]:V[w[i]];return n}
 return null}
// the names a chapter can be matched by: its number, and its title
function swKeys(label){
 let s=String(label||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’']/g,'').replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(one|two|three|four|five|six|seven|eight|nine)\b/g,'$1-$2').replace(/[^\p{L}\p{N}-]+/gu,' ').trim();
 const out=[];let m=/^(chapter|ch|part|book)\s+(\S+)\s*-*\s*(.*)$/.exec(s),n=m&&swNumber(m[2]);
 if(m&&n!=null){out.push((m[1][0]==='c'?'c':m[1][0])+n);s=m[3]}
 else{m=/^(\S+)\s*-*\s*(.*)$/.exec(s);n=m&&(/^\d+$/.test(m[1])||!m[2])?swNumber(m[1]):null;if(n!=null){out.push('c'+n);s=m[2]}}
 s=s.replace(/^[-\s]+|[-\s]+$/g,'');if(s.length>2)out.push('t:'+s);return out}
// points where both are known, in order: [place in the ebook 0-1, seconds]. Matches made by hand come first;
// chapters that would run backwards against them, or against each other, are left out
function swPoints(toc,chs,dur,hand=[]){
 const one=(list,keys)=>{const m=new Map();list.forEach((x,i)=>keys(x).forEach(k=>m.set(k,m.has(k)?-1:i)));return m};
 const T=one(toc,x=>swKeys(x.label)),C=one(chs,x=>swKeys(x.title)),pairs=new Map();
 for(const [k,i] of T){const j=C.get(k);if(i>=0&&j>=0&&j!=null&&!pairs.has(i))pairs.set(i,j)}
 const cand=[...pairs].map(([i,j])=>[toc[i].x,chs[j].t]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 // the longest run that goes forward in both
 const len=[],prev=[];let best=-1;cand.forEach((c,i)=>{len[i]=1;prev[i]=-1;for(let j=0;j<i;j++)if(cand[j][0]<c[0]&&cand[j][1]<c[1]&&len[j]+1>len[i]){len[i]=len[j]+1;prev[i]=j}if(best<0||len[i]>len[best])best=i});
 const run=[];for(let i=best;i>=0;i=prev[i])run.unshift(cand[i]);
 const pts=[[0,0],[1,dur]];
 const fit=p=>{if(!(p[0]>0&&p[0]<1&&p[1]>0&&p[1]<dur))return;let i=pts.findIndex(q=>q[0]>=p[0]);if(pts[i][0]>p[0]&&pts[i][1]>p[1]&&pts[i-1][1]<p[1])pts.splice(i,0,p)};
 [...hand].reverse().forEach(fit);run.forEach(fit);
 return {pts,chapters:run.length}}
function swAcross(pts,v,from){const to=1-from;let i=pts.findIndex(p=>p[from]>=v);if(i<0)return pts[pts.length-1][to];if(!i)return pts[0][to];
 const a=pts[i-1],b=pts[i];return a[to]+(b[to]-a[to])*(v-a[from])/((b[from]-a[from])||1)}
// a new match: older ones it contradicts, or that are for the same spot, go
const swAdd=(p,x,t)=>[...p.filter(q=>Math.abs(q[1]-t)>=20&&(q[0]-x)*(q[1]-t)>0),[x,t]];
// where the sentence around a character starts and ends
function swSentence(text,o){const re=/[.!?…]+["”’)\]]*\s+|\n\s*/g;let a=0,z=text.length,m;const from=Math.max(0,o-1500);re.lastIndex=from;a=from;
 while((m=re.exec(text))){const e=m.index+m[0].length;if(e<=o)a=e;else{z=m.index+m[0].trimEnd().length;break}}
 while(a<z&&/\s/.test(text[a]))a++;return [a,Math.max(a+1,z)]}

// ---- the other half of a book ----
const swTitle=t=>nrm(t).replace(/\([^)]*\)|\[[^\]]*\]/g,' ').replace(/\b(unabridged|abridged)\b/g,' ').replace(/[:,-]\s*a (novel|memoir)\s*$/,'').replace(/^(the|a|an)\s+/,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const swKind=b=>b.file?(b.file.type==='audio'?'a':b.file.type==='epub'||b.file.type==='txt'?'e':''):'';
function twinOf(id){const b=books.get(id);if(!b||!window.__STORYTIME_STANDALONE)return null;const k=swKind(b);if(!k)return null;
 const t=swTitle(b.title),who=splitAuthors(b.author).map(entKey);if(!t)return null;
 for(const [oid,o] of books){if(oid===id)continue;const ok=swKind(o);if(!ok||ok===k||swTitle(o.title)!==t)continue;
  if(b.seriesN!=null&&o.seriesN!=null&&b.seriesN!==o.seriesN)continue;
  const w=splitAuthors(o.author).map(entKey);if(who.length&&w.length&&!w.some(x=>who.includes(x)))continue;return oid}
 return null}
// the open ebook's chapters, by how far into the book each starts
function swToc(){const seen=new Set();return RD.doc.toc.filter(t=>!seen.has(t.s)&&seen.add(t.s)).map(t=>({x:RD.cum[t.s]/RD.total,label:t.label}))}
const swHand=(ab,fid)=>ab&&ab.sync&&ab.sync.f===fid?ab.sync.p:[];
const swX=o=>Math.min(1,(RD.cum[RD.s]+Math.min(1,o/(RD.chLen||1))*RD.doc.sizes[RD.s])/RD.total);

// reading → listening, from a character in the chapter (or the first one on the page)
function swListen(off){const id=RD.id,b=rdBook(),tw=twinOf(id);if(!tw||!RD.doc||RD.cv)return;
 const [a]=swSentence(RD.chText,off??rdPageStartOffset()),sync={x:swX(a),toc:swToc(),fid:b.file.id};closeReader();openAudio(tw,sync)}
// listening → reading
function swRead(){const id=AU.id,tw=twinOf(id);if(!tw)return;const heard={id,t:audEl().currentTime||0,ch:AU.ch,dur:AU.dur};closeAudio();openReader(tw,heard)}
// in the reader, once the book is loaded: the place that was being listened to
function swPlace(h){const b=rdBook(),r=swPoints(swToc(),h.ch,h.dur,swHand(books.get(h.id),b.file.id));RD.heard={id:h.id,t:h.t};return rdFromOverall(swAcross(r.pts,h.t,1))}
// (a few characters on, so a place matched to a sentence's first letter isn't rounded into the one before)
function swShow(f){if(RD.cv||!RD.flow)return;const [a,z]=swSentence(RD.chText,Math.min(RD.chLen-1,Math.floor(f*RD.chLen)+3));rdGoOffset(a);
 rdWrap(a,z-a,el=>{el.className='find'});const root=RD.flow;setTimeout(()=>root.querySelectorAll('mark.find').forEach(m=>{const p=m.parentNode;m.replaceWith(...m.childNodes);p.normalize()}),5000);
 toast('This is about where you were. If it’s off, select the sentence you last heard and choose “I was here”.')}
async function swMatch(aid,fid,x,t){const ab=books.get(aid);if(!ab||!canEdit)return;
 try{await put(aid,clean({...ab,sync:{f:fid,p:swAdd(swHand(ab,fid),x,t)}}));toast('Matched. Switching near here will be closer from now on.')}catch(e){toast('Could not save. Please try again.')}}
// in the player: go to the place that was being read, once the audiobook's length and chapters are known
function swSeek(sync){const r=swPoints(sync.toc,AU.ch,AU.dur,swHand(audBook(),sync.fid)),t=Math.max(0,swAcross(r.pts,sync.x,0)-2);
 AU.from=sync;audEl().currentTime=t;$('audMatch').hidden=!canEdit;
 toast('This is about where you were. If it’s off, find the sentence and choose “Match to the page”.')}
$('audRead').onclick=swRead;
$('audMatch').onclick=()=>{const s=AU.from;if(!s)return;$('audMatch').hidden=true;swMatch(AU.id,s.fid,s.x,audEl().currentTime||0)};
$('rdListen').onclick=()=>swListen();
