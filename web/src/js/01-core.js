{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STATUS={unread:'On the shelf',tbr:'To be read',reading:'Reading now',read:'Read',dnf:'Did not finish',interested:'Interested',wishlist:'Wishlist',lent:'Lent out'};
const NOT_STARTED=['unread','tbr','interested','wishlist'];
const CLOTH=['#7b2335','#1f4e5f','#5b3a6e','#2d5a3d','#8a5a1c','#34405e','#6e2f1f','#3f5f6b','#7a4e63','#4d4a1f','#24384f','#8c3b2a'];
// each profile on a shared device keeps its own copy of what's saved in the browser
const LS='storytime-books'+(()=>{try{const w=localStorage.getItem('storytime-who');return w&&w!=='main'?'-p-'+w:''}catch(e){return ''}})();
// the app's original name: move saved settings across once
try{const old=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith('home-library-books'))old.push(k)}
 for(const k of old){const n='storytime-books'+k.slice(18);if(localStorage.getItem(n)===null)localStorage.setItem(n,localStorage.getItem(k));localStorage.removeItem(k)}}catch(e){}
let books=new Map(), db=null, col=null, canEdit=true, editing=null, rating=0, toastT, undoFn=null;

const hash=s=>{let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))|0;return Math.abs(h)};
const newId=()=>'b'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
// (a decimal part is dropped, not read as more digits: spreadsheets write 352 pages as "352.0")
const num=v=>{if(typeof v==='number')return Number.isFinite(v)?Math.abs(Math.round(v)):null;if(/^\s*\d[\d,\s]*\.\d{1,2}\s*$/.test(String(v)))v=String(v).split('.')[0];
 const n=parseInt(String(v).replace(/[^\d]/g,''),10);return Number.isFinite(n)?n:null};
// ratings are kept in quarter stars: 0 = unrated, 0.25 … 5
const qr=v=>{const n=parseFloat(String(v??'').replace(',','.'));return Number.isFinite(n)?Math.max(0,Math.min(5,Math.round(n*4)/4)):0};
const fmtR=r=>r?(Number.isInteger(r)?r.toFixed(0):String(r)):'';
// a row of five stars: faint base, accent fill clipped to the rating (quarter stars show as quarter fills)
const starRow=r=>`<span class="sb"></span><span class="sf" style="width:${(r/5*100).toFixed(2)}%"></span>`;
const clampP=v=>{const n=Number(v);return Number.isFinite(n)?Math.max(0,Math.min(100,Math.round(n*10)/10)):null};
const cleanThoughts=t=>Array.isArray(t)?t.filter(x=>x&&String(x.text||'').trim()).slice(-2000).map(x=>({id:String(x.id||newId()).replace(/[^\w-]/g,'').slice(0,40)||newId(),
 text:String(x.text).slice(0,4000),at:String(x.at||new Date().toISOString()).slice(0,40),p:x.p==null||x.p===''?null:clampP(x.p),page:num(x.page),edited:x.edited?String(x.edited).slice(0,40):undefined})):[];
const rawKey=name=>{const s=String(name||'').normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,90);return s||('n'+hash(String(name)).toString(36))};
// the same author written different ways ("Ursula Le Guin" / "Ursula K. Le Guin") shares one key
const AUTH_ALIAS=new Map();
const entKey=name=>{const k=rawKey(name);return AUTH_ALIAS.get(k)||k};
/* ---------- author names ----------
   "King, Stephen" is one author, Stephen King; "Terry Pratchett, Neil Gaiman" is two. */
const NAME_SUFFIX=/^(jr|sr|junior|senior|ii|iii|iv|v|phd|md|esq|obe|cbe|kbe)\.?$/i;
const NAME_PARTICLE=/^(le|la|de|du|des|di|da|del|della|van|von|der|den|ter|ten|st|saint|al|el|bin|ibn|mac|mc|o)$/i;
const nWords=x=>String(x).trim().split(/\s+/).filter(Boolean);
const hasInitial=x=>nWords(x).some(w=>/^\p{L}\.?$/u.test(w)||/^(\p{L}\.){2,}$/u.test(w));
function invertedPair(a,b){
 const wa=nWords(a),wb=nWords(b);if(!wa.length||!wb.length||wa.length>3||wb.length>3)return false;
 if(/\d/.test(a+b))return false;
 return wa.length===1||wb.length===1||hasInitial(b)||NAME_PARTICLE.test(wa[0]);
}
function splitAuthors(str){
 const out=[];
 for(const chunk of String(str||'').split(/\s*(?:;|&|\band\b|\bwith\b|\/)\s*/i)){
  const parts=chunk.split(',').map(x=>x.trim()).filter(Boolean);
  for(let i=0;i<parts.length;i++){
   const a=parts[i],b=parts[i+1];
   if(b&&NAME_SUFFIX.test(b)){out.push(a+' '+b);i++;continue}
   if(b&&invertedPair(a,b)){
    const c=parts[i+2];
    if(c&&NAME_SUFFIX.test(c)){out.push(`${b} ${a} ${c}`);i+=2}else{out.push(`${b} ${a}`);i++}
    continue}
   out.push(a)}
 }
 return out.map(x=>x.replace(/\s+/g,' ').trim()).filter(x=>x.length>1);
}
// a book's author line with "Last, First" turned round; anything else is left as written
function tidyAuthors(str){
 const s0=String(str||'').trim();if(!s0||!s0.includes(','))return s0;
 const names=splitAuthors(s0);
 const plain=s0.split(/\s*(?:;|,|&|\band\b|\bwith\b|\/)\s*/i).map(x=>x.trim()).filter(x=>x.length>1);
 if(names.length===plain.length&&names.every((n,i)=>n===plain[i]))return s0;
 return names.join(names.length===2?' & ':', ').replace(/, ([^,]+)$/,' & $1');
}
// first and last name with middle initials set aside, for spotting variants
function nameParts(name){
 let t=String(name).normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/\./g,'. ').toLowerCase().replace(/[^a-z\s'-]/g,' ').split(/\s+/).filter(Boolean).filter(w=>!NAME_SUFFIX.test(w));
 if(t.length<2)return null;
 let last=[t.pop()];while(t.length>1&&NAME_PARTICLE.test(t[t.length-1]))last.unshift(t.pop());
 const first=t.shift(),mid=t;
 if(first.length===1)return null; // "S. King" is too thin to match on
 if(mid.some(w=>w.length>1))return {first,last:last.join(' '),mid:null};
 return {first,last:last.join(' '),mid:mid.join('')};
}
// books already on the shelf with "Last, First" authors are turned round once, in the background
let tidyDone=false;
// genres saved before the fixed list are moved onto it once; books with no genre get one from their description when it's clear
let genresTidied=false;
// once: series written into titles ("… (The Sun Eater, #1)") or notes ("Series: …") move into the series fields
let seriesTidied=false;
async function tidySeries(){
 if(seriesTidied||!canEdit)return;seriesTidied=true;
 const todo=[...books.entries()].filter(([,b])=>!b.series&&(SER_TITLE.test(b.title||'')||SER_NOTE.test(b.notes||'')));
 let n=0;for(const [id,b] of todo){try{await put(id,clean(b));n++}catch(e){}if(db)await new Promise(r=>setTimeout(r,60))}
 if(n)quietToast(`Found the series for ${n} book${n===1?'':'s'}. See them under Library → Series.`);
}
async function tidyGenres(){
 if(genresTidied||!canEdit)return;genresTidied=true;
 let done=false;try{done=localStorage.getItem(LS+'-genres2')==='1'}catch(e){}
 const todo=[...books.entries()].map(([id,b])=>{const g=b.genre?canonGenre(b.genre,b.desc||b.notes):(done?'':genreInText(b.desc||b.notes));return [id,b,g]}).filter(([,b,g])=>g!==String(b.genre||''));
 let n=0;for(const [id,b,g] of todo){try{await put(id,clean({...b,genre:g}));n++}catch(e){}if(db)await new Promise(r=>setTimeout(r,60))}
 try{localStorage.setItem(LS+'-genres2','1')}catch(e){}
 if(n)quietToast(`Simplified the genres on ${n} book${n===1?'':'s'}.`);
}
async function tidyExistingAuthors(){
 if(tidyDone||!canEdit)return;tidyDone=true;
 const todo=[...books.entries()].filter(([,b])=>b.author&&tidyAuthors(b.author)!==b.author);if(!todo.length)return;
 const ex=todo[0][1].author;
 for(const [id,b] of todo){try{await put(id,clean(b))}catch(e){}if(db)await new Promise(r=>setTimeout(r,60))}
 quietToast(`Tidied ${todo.length} author name${todo.length===1?'':'s'} — e.g. “${ex}” is now “${tidyAuthors(ex)}”.`);
}
function rebuildAuthorAliases(){
 // once per change to the library or the author records
 const me=rebuildAuthorAliases;if(me.books===books&&me.recs===ENT.authors.map)return;me.books=books;me.recs=ENT.authors.map;
 AUTH_ALIAS.clear();
 const groups=new Map(),seen=new Map();
 const note=(nm,id)=>{const k=rawKey(nm);if(!seen.has(k))seen.set(k,{k,name:nm,books:0,rec:ENT.authors.map.get(k)});if(id)seen.get(k).books++};
 for(const [id,b] of books)for(const nm of splitAuthors(b.author))note(nm,id);
 for(const [k,r] of ENT.authors.map)if(!seen.has(k)&&r&&r.name)seen.set(k,{k,name:r.name,books:0,rec:r});
 for(const e of seen.values()){const p=nameParts(e.name);if(!p||p.mid===null)continue;const g=p.first+'|'+p.last;if(!groups.has(g))groups.set(g,[]);groups.get(g).push({...e,mid:p.mid})}
 for(const list of groups.values()){
  if(list.length<2)continue;
  // only merge when the middle initials agree (one may simply leave them out)
  const mids=[...new Set(list.map(x=>x.mid).filter(Boolean))];if(mids.some(m=>mids.some(n=>!n.startsWith(m)&&!m.startsWith(n))))continue;
  const keep=[...list].sort((x,y)=>(!!y.rec-!!x.rec)||(y.books-x.books)||(y.name.length-x.name.length))[0];
  for(const x of list)if(x.k!==keep.k)AUTH_ALIAS.set(x.k,keep.k);
 }
}
/* ---------- genres: one short, fixed list ----------
   Anything a website, an export or Claude calls a genre is turned into one of these. */
const GENRES=['Fantasy','Romantasy','Science fiction','Horror','Mystery & thriller','Romance','Historical fiction','Literary fiction','Classics','Young adult',"Children's",
 'Comics & graphic novels','Poetry & drama','Other fiction','Biography & memoir','History','Science & nature','Self-help & psychology','Other nonfiction'];
// checked in order: the first match wins, so the specific comes before the general
const GENRE_MAP=[
 [/\btrue crime\b/,'Other nonfiction'],
 [/graphic novel|\bcomics?\b|\bmanga\b/,'Comics & graphic novels'],
 [/young adult|\bya\b|\bteen/,'Young adult'],
 [/child|juvenile|picture book|middle grade|kids/,"Children's"],
 [/\bpoe(m|try|ms)\b|\bdrama\b|\bplays?\b/,'Poetry & drama'],
 [/memoir|biograph|autobiograph/,'Biography & memoir'],
 [/self.?help|psycholog|personal (development|growth)|self.?improvement|mindful|motivation|habits|productivity/,'Self-help & psychology'],
 [/\bclassics?\b/,'Classics'],
 [/horror|ghost|supernatural|paranormal|occult|vampire|zombie|slasher|haunt|gothic|monster/,'Horror'],
 [/historical (fiction|novel|romance)/,'Historical fiction'],
 // romance in a fantasy world: its own genre, checked before plain romance and plain fantasy
 [/romantasy|romantic fantasy|fantasy romance|romance\W+(\w+\W+){0,3}fantasy|fantasy\W+(\w+\W+){0,3}romance|fae romance|dragon romance/,'Romantasy'],
 [/romanc|love stor|chick lit/,'Romance'],
 [/science.?fiction|sci.?fi|\bsf\b|space opera|dystop|apocalyp|end of the world|cyberpunk|time travel|\baliens?\b|robots?|first contact/,'Science fiction'],
 [/fantasy|fairy|magic|dragons?|wizard|witch|myth|sword|fae\b/,'Fantasy'],
 [/myster|thriller|crime|detective|suspense|noir|espionage|\bspy\b|cozy|cosy|murder|whodunit|legal fiction/,'Mystery & thriller'],
 [/literary|contemporary|literature|family saga|domestic fiction/,'Literary fiction'],
 [/histor|\bwars?\b|military/,'History'],
 [/science|nature|physics|biology|astronom|mathemat|environment|animals|medicine|medical|technology|ecology|climate/,'Science & nature'],
 [/business|econom|politic|philosoph|religio|spiritual|travel|cook|food|essays?|nonfiction|non-fiction|reference|\bart\b|music|sports?|health|education|social|language|law|parenting|humou?r/,'Other nonfiction'],
 [/fiction|novels?|stories|short stor|general/,'Other fiction'],
];
const GENRE_SET=new Set(GENRES);
// the strongest genre words in a description, for books whose genre says nothing ("Fiction", "General")
function genreInText(t){
 const text=String(t||'').toLowerCase();if(!text)return '';
 const tally={};
 for(const [re,g] of GENRE_MAP){if(/^Other/.test(g))continue;const n=(text.match(new RegExp(re.source,'g'))||[]).length;if(n)tally[g]=(tally[g]||0)+n}
 const best=Object.entries(tally).sort((a,b)=>b[1]-a[1])[0];return best?best[0]:'';
}
function canonGenre(raw,text){
 const r=String(raw||'').trim();if(!r)return '';
 if(GENRE_SET.has(r))return r; // already one of ours (including a choice made in the app)
 const l=r.toLowerCase();let g='';
 for(const [re,name] of GENRE_MAP)if(re.test(l)){g=name;break}
 if((!g||g==='Other fiction')&&text){const t=genreInText(text);if(t)g=t}
 return g;
}
const NOTES_MAX=20000; // (long reviews, such as Goodreads allows, come across whole)
const clean=b=>(b=withSeries(b),{title:String(b.title||'').trim().slice(0,300),author:tidyAuthors(b.author).slice(0,200),isbn:String(b.isbn||'').replace(/[^\dXx]/g,'').slice(0,13),
 genre:canonGenre(b.genre,b.desc||b.notes),status:STATUS[b.status]?b.status:'unread',year:num(b.year),pages:num(b.pages),pagesEst:num(b.pagesEst),publisher:String(b.publisher||'').trim().slice(0,120),...(String(b.narrator||'').trim()?{narrator:String(b.narrator).trim().slice(0,200)}:{}),
 series:String(b.series||'').trim().slice(0,120),seriesN:b.series&&b.seriesN!==''&&b.seriesN!=null&&Number.isFinite(Number(b.seriesN))&&Number(b.seriesN)>=0?Math.round(Number(b.seriesN)*10)/10:null,
 tags:cleanTags(b.tags),moods:(Array.isArray(b.moods)?b.moods:String(b.moods||'').split(/[,;]/)).map(x=>String(x).trim().toLowerCase()).filter((x,i,a)=>MOODS.includes(x)&&a.indexOf(x)===i).slice(0,5),pace:PACES.includes(String(b.pace||'').toLowerCase())?String(b.pace).toLowerCase():'',sessions:cleanSessions(b.sessions),
 lentDue:b.status==='lent'&&ISO_D.test(String(b.lentDue||''))?String(b.lentDue):'',
 location:String(b.location||'').trim().slice(0,120),format:String(b.format||'Hardcover').slice(0,20),lentTo:String(b.lentTo||'').trim().slice(0,80),
 rating:qr(b.rating),notes:String(b.notes||'').slice(0,NOTES_MAX),...(String(b.desc||'').trim()?{desc:String(b.desc).trim().slice(0,4000)}:{}),...(cleanSync(b.sync)?{sync:cleanSync(b.sync)}:{}),added:b.added||new Date().toISOString(),updated:new Date().toISOString(),...(b.kids?{kids:true}:{}),
 cover:/^[A-Za-z0-9_-]{8,64}$/.test(String(b.cover||''))?String(b.cover):'',thoughts:cleanThoughts(b.thoughts),queue:Number.isFinite(Number(b.queue))&&b.queue!==null&&b.queue!==''?Number(b.queue):null,mode:['percent','time'].includes(b.mode)?b.mode:'pages',mins:num(b.mins)>0&&num(b.mins)<100000?num(b.mins):null,progress:Math.max(0,Number(b.progress)||0),started:b.started||null,finished:b.finished||null,
 reads:cleanReads(b.reads),dnfWhy:b.status==='dnf'?String(b.dnfWhy||'').trim().slice(0,300):'',
 meta:['pending','done'].includes(b.meta)?b.meta:'',...(Number(b.apos)>0&&Number(b.apos)<1e6?{apos:Math.round(Number(b.apos))}:{}),...(/^[\w-]{1,24}$/.test(String(b.adev||''))?{adev:String(b.adev)}:{}),gq:b.gq?1:0,file:cleanFile(b.file),pos:cleanPos(b.pos),bm:cleanMarks(b.bm),...(cleanAbm(b.abm).length?{abm:cleanAbm(b.abm)}:{}),hl:cleanHls(b.hl),log:Array.isArray(b.log)?b.log.filter(x=>x&&x.d).slice(-400).map(x=>({d:String(x.d),p:Math.max(0,Math.min(100,Math.round(Number(x.p)||0)))})):[]});
/* places matched by hand between an audiobook and its ebook (kept on the audiobook): the ebook's file, and
   pairs of [how far into the ebook 0-1, seconds into the audiobook] */
const cleanSync=x=>{if(!x||!/^[A-Za-z0-9_-]{8,64}$/.test(String(x.f||''))||!Array.isArray(x.p))return null;
 const p=x.p.filter(a=>Array.isArray(a)&&Number(a[0])>=0&&Number(a[0])<=1&&Number(a[1])>=0&&Number(a[1])<1e6).slice(-60).map(a=>[Math.round(Number(a[0])*1e7)/1e7,Math.round(Number(a[1])*10)/10]);
 return p.length?{f:String(x.f),p}:null};
/* moods and pace, as StoryGraph uses them */
const MOODS=['adventurous','challenging','dark','emotional','funny','hopeful','informative','inspiring','lighthearted','mysterious','reflective','relaxing','sad','tense'];
const PACES=['slow','medium','fast'];
/* reading sessions from the timer or the reader (r): day, minutes, and how far the book got (percent before and after) */
const cleanSessions=a=>Array.isArray(a)?a.filter(x=>x&&ISO_D.test(String(x.d||''))&&Number(x.m)>0).slice(-500).map(x=>({d:String(x.d),m:Math.min(24*60,Math.round(Number(x.m))),p0:clampP(x.p0)??null,p1:clampP(x.p1)??null,...(x.r?{r:1}:{})})):[];
/* tags: your own labels ("book club", "signed copy"); "a, b" or ["a","b"] */
function cleanTags(t){const out=[],seen=new Set();
 for(let x of (Array.isArray(t)?t:String(t||'').split(/[,;\n]/))){x=String(x).replace(/^#/,'').replace(/\s+/g,' ').trim().slice(0,40);const k=x.toLowerCase();if(x&&!seen.has(k)){seen.add(k);out.push(x)}}
 return out.slice(0,20)}
const allTags=()=>{const c=new Map();for(const b of books.values())for(const t of b.tags||[]){const k=t.toLowerCase(),e=c.get(k)||{t,n:0};e.n++;c.set(k,e)}return [...c.values()].sort((a,b)=>b.n-a.n||a.t.localeCompare(b.t))};
/* lending: how many days a loan is overdue (0 or less: not yet due) */
const loanLate=b=>b.status==='lent'&&b.lentDue?Math.round((new Date(today()+'T12:00')-new Date(b.lentDue+'T12:00'))/864e5):0;
const loanTxt=b=>{const d=loanLate(b);return d>0?`Overdue by ${d} day${d>1?'s':''} (due ${fmtD(b.lentDue)})`:d===0?'Due back today':`Due back ${fmtD(b.lentDue)}`};
/* rereads: each earlier read keeps its own dates; the book's started/finished are the latest read */
const ISO_D=/^\d{4}-\d{2}-\d{2}$/;
const cleanReads=a=>Array.isArray(a)?a.filter(r=>r&&ISO_D.test(String(r.f||''))).slice(-100).map(r=>({s:ISO_D.test(String(r.s||''))&&String(r.s)<=String(r.f)?String(r.s):null,f:String(r.f)})).sort((x,y)=>x.f.localeCompare(y.f)):[];
// every finished read of a book, oldest first: n is 1 for the first read, 2 for the first reread…
// a book lent out keeps its finish date when you'd read it: you still have
function hasRead(b){return b.status==='read'||(b.status==='lent'&&!!b.finished)}
function finishes(b){const r=(b.reads||[]).map((x,i)=>({s:x.s,f:x.f,n:i+1}));if(hasRead(b)&&b.finished)r.push({s:b.started||null,f:b.finished,n:r.length+1});return r}
const nth=n=>n+(n%100>=11&&n%100<=13?'th':['th','st','nd','rd'][n%10]||'th');
/* series: "Empire of Silence (The Sun Eater, #1)" and a "Series: The Sun Eater #1" line in the notes both become series fields */
const SER_TITLE=/^(.+?)\s*\(([^()]+?),?\s+#\s*(\d+(?:\.\d+)?)\)\s*$/;
const SER_NOTE=/^\s*Series:\s*(.+?)\s*(?:#\s*(\d+(?:\.\d+)?))?\s*$/im;
function withSeries(b){
 if(!b||typeof b!=='object')return b;let o=b;
 const t=String(b.title||'').match(SER_TITLE);
 if(t&&t[1].trim()){o={...o,title:t[1].trim()};if(!String(o.series||'').trim())o.series=t[2].trim().replace(/^(.*), The$/,'The $1'),o.seriesN=t[3]}
 const n=String(b.notes||'').match(SER_NOTE);
 // (a line about something else, on a book that has its series, is just a note)
 if(n&&(!String(o.series||'').trim()||n[1].toLowerCase().includes(String(o.series).trim().toLowerCase()))){o={...o,notes:String(b.notes).replace(SER_NOTE,'').replace(/^\s*\n/,'').trim()};if(!String(o.series||'').trim())o.series=n[1].replace(/[,;:]\s*$/,'').trim(),o.seriesN=n[2]??o.seriesN}
 return o}
const serKey=s=>nrm(s).replace(/^the\s+/,'').replace(/\s+(series|saga|trilogy|cycle|sequence|chronicles?)$/,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const serNum=n=>n==null?'':'#'+(Number.isInteger(n)?n:n.toFixed(1).replace(/\.0$/,''));
const serLabel=b=>b.series?b.series+(b.seriesN!=null?' '+serNum(b.seriesN):''):'';
/* progress: stored as pages read or percent, depending on the book's mode */
const pct=b=>{if(b.status==='read')return 100;const p=Number(b.progress)||0;
 return Math.max(0,Math.min(100,b.mode==='percent'?p:b.mode==='time'?(b.mins?p/b.mins*100:0):(b.pages?p/b.pages*100:0)))};
const pctTxt=b=>Math.round(pct(b))+'%';
const progTxt=b=>b.mode==='percent'?`${Math.round(b.progress||0)}%`:b.mode==='time'?(b.mins?`${hm(b.progress||0)} of ${hm(b.mins)}`:`${hm(b.progress||0)} in`):(b.pages?`p. ${b.progress||0} of ${b.pages}`:`p. ${b.progress||0}`);
// audiobook times: minutes ↔ "4h 12m"; typed as "4:12", "4h 12m", "45m" or plain minutes
// hours and minutes, with the units in the chosen language ("unit:h" and "unit:m" in its file)
const hmU=(k,en)=>{const t=_t('unit:'+k);return t==='unit:'+k?en:t};
const hm=m=>{m=Math.max(0,Math.round(m||0));const h=Math.floor(m/60),r=m%60,H=hmU('h','h'),M=hmU('m','m');return h?(r?`${h}${H} ${r}${M}`:`${h}${H}`):`${r}${M}`};
const hmc=m=>{m=Math.max(0,Math.round(m||0));return `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`};
function parseHM(v){const s=String(v??'').trim().toLowerCase();if(!s)return 0;
 let m=s.match(/^(\d+):(\d{1,2})(?::\d{1,2})?$/);if(m)return +m[1]*60+ +m[2];
 m=s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?$/);if(m&&(m[1]||m[2]))return Math.round((+m[1]||0)*60+(+m[2]||0));
 const n=parseFloat(s);return Number.isFinite(n)?Math.round(n):0}
const capOf=b=>b.mode==='percent'?100:b.mode==='time'?(b.mins||Infinity):(b.pages||Infinity);
const fullOf=b=>b.mode==='percent'?100:b.mode==='time'?(b.mins||b.progress):(b.pages||b.progress);
// dates are stored as YYYY-MM-DD in your own time zone
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const today=()=>ymd(new Date());
const colorOf=b=>CLOTH[hash((b.title||'')+(b.author||''))%CLOTH.length];
// a book's cover: the uploaded image, or a drawn cloth cover with its title
// cover library: one entry per book (title + first author), shared by every view. covers/<key> = {t,a,isbn,asset,src,at}
const COVERS=new Map();
const coverKey=(t,a)=>(entKey(normT(t||''))+'--'+entKey(splitAuthors(a||'')[0]||'')).slice(0,180);
const coverOf=b=>b.cover||(COVERS.get(coverKey(b.title,b.author))||{}).asset||'';
// covers that aren't book-shaped (square audiobook art, wide comic covers) are shown whole, on a blur of
// themselves, instead of having their edges cut off; each cover's size is remembered so it's right at once
const COVSHAPE=(()=>{try{return new Map(JSON.parse(localStorage.getItem(LS+'-covshape')||'[]'))}catch(e){return new Map()}})();
let covShapeT=0;
const covOdd=d=>d&&d[0]>0&&d[1]>0&&Math.abs(d[0]/d[1]-2/3)>.09;
const covBlurry=d=>d&&d[1]>0&&d[1]<400;
document.addEventListener('load',e=>{const t=e.target;if(!t||t.tagName!=='IMG'||!t.hasAttribute('data-fb')||!t.naturalWidth)return;
 const m=/(?:^|\/)_blob\/([\w-]{8,64})$/.exec(t.getAttribute('src')||'');if(!m)return;const d=[t.naturalWidth,t.naturalHeight],old=COVSHAPE.get(m[1]);
 const cv=t.parentElement;if(cv&&cv.classList.contains('cv')&&covOdd(d)&&!cv.classList.contains('fit')){cv.classList.add('fit');cv.style.setProperty('--bgi',`url("${t.getAttribute('src')}")`)}
 if(!old||old[0]!==d[0]||old[1]!==d[1]){COVSHAPE.set(m[1],d);if(COVSHAPE.size>30000)COVSHAPE.delete(COVSHAPE.keys().next().value);
  clearTimeout(covShapeT);covShapeT=setTimeout(()=>{try{localStorage.setItem(LS+'-covshape',JSON.stringify([...COVSHAPE]))}catch(e){}},3000)}},true);
const coverHTML=(b,cls='',lookup=true)=>{const cid=lookup?coverOf(b):b.cover;const t=String(b.title||''),lw=Math.max(0,...t.split(/\s+/).map(w=>w.length)),fit=lw>=10||t.length>42?' tlong':'';
 const odd=cid&&covOdd(COVSHAPE.get(cid));
 return `<div class="cv ${cls} cs${hash(t+'|')%3}${fit}${odd?' fit':''}" style="--c:${colorOf(b)}${odd?`;--bgi:url(_blob/${esc(cid)})`:''}">${cid&&/^[\w-]{8,64}$/.test(cid)?`<img src="/_blob/${esc(cid)}" alt="" loading="lazy" decoding="async" data-fb>`:''}<span class="ct">${esc(b.title)}</span><span class="ca">${esc(b.author)}</span></div>`};
document.addEventListener('error',e=>{const t=e.target;if(t&&t.tagName==='IMG'&&t.hasAttribute('data-fb'))t.remove()},true);
const FMT_D=new Intl.DateTimeFormat(I18N.locale,{month:'short',day:'numeric',year:'numeric'}),fmtDC=new Map();
const fmtD=d=>{if(!d)return '';let r=fmtDC.get(d);if(r!==undefined)return r;const x=new Date(d+(d.length===10?'T12:00':''));r=isNaN(x)?'':FMT_D.format(x);if(fmtDC.size>20000)fmtDC.clear();fmtDC.set(d,r);return r};
/* apply progress rules: clamp, auto-start, auto-finish, log the day's reading */
// "not read": undo a finish that shouldn't have happened. Back on the shelf with no progress or dates,
// and the day it hit 100% taken out of the log so it doesn't count as pages read. Earlier reads are kept.
function notReadOf(b,status='unread'){const log=[...(b.log||[])].sort((x,y)=>x.d.localeCompare(y.d));while(log.length&&log[log.length-1].p>=100)log.pop();
 return {...b,status,progress:0,finished:null,started:null,log}}
// a finished book given another status starts over. One that was lent out keeps that read in its history.
function moveOn(b,st){if(st==='read'||st==='dnf'||st==='lent')return {...b,status:st,finished:b.status==='dnf'&&st==='lent'?null:b.finished};
 if(!hasRead(b))return {...b,status:st};
 return b.status==='lent'?{...b,status:st,reads:cleanReads([...(b.reads||[]),{s:b.started,f:b.finished}]),progress:0,started:null,finished:null}:notReadOf(b,st)}
// Undo for a change to one book: puts back what that change changed, and keeps anything saved since
// (a highlight, the place you've reached)
function undoOf(id,old,nb){return ()=>{const cur=books.get(id);if(!cur)return put(id,old);const b={...cur};
 for(const k of new Set([...Object.keys(old),...Object.keys(nb)]))if(JSON.stringify(old[k])!==JSON.stringify(nb[k])){if(old[k]===undefined)delete b[k];else b[k]=old[k]}
 return put(id,b)}}
function withProgress(b,value,prev){
 const n={...b};const cap=capOf(n);
 n.progress=Math.max(0,Math.min(cap,Math.round(Number(value)||0)));
 const raw=pct({...n,status:'x'}),moved=!prev||n.progress!==Math.round(prev.progress||0);
 // lowering progress on a finished book re-opens it
 if(n.status==='read'&&prev&&prev.status==='read'&&moved&&raw<100)n.status='reading';
 if(n.progress>0&&raw<100&&NOT_STARTED.includes(n.status))n.status='reading';
 if(raw>=100&&n.status!=='lent')n.status='read';
 if(n.status==='read'){n.progress=fullOf(n);if(!n.finished)n.finished=today()}
 else if(n.status!=='dnf'&&n.status!=='lent')n.finished=null; // (the day you stopped, or finished it before lending it)
 if(n.status==='reading'&&!n.started)n.started=today();
 const log=(n.log||[]).filter(x=>x.d!==today()).sort((a,b)=>a.d.localeCompare(b.d));const pr=Math.round(pct(n));
 const last=log.length?log[log.length-1].p:0;
 if(pr!==last)log.push({d:today(),p:pr});
 n.log=log.sort((a,b)=>a.d.localeCompare(b.d)).slice(-400);return n;
}

