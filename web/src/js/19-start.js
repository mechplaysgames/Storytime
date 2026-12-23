/* ---------- start ---------- */
let booted=false;
render();route();
// the desktop app reached its computer, but the change couldn't be written there: said at the top until it is
window.addEventListener('storytime-unsaved',e=>setNotice(e.detail?'Your latest changes aren’t saved yet: the disk may be full, or the library’s drive isn’t there. Keep Storytime open and it will keep trying.':canEdit?'Saved automatically and kept in sync across your devices.':''));
(async()=>{
 if(!window.claude||!claude.use){useLocal('Saved in this browser only.');return}
 await whoStart();
 const [d,u,s,a,mc]=await Promise.all([claude.use('db'),claude.use('user'),claude.use('sample'),claude.use('assets'),claude.use('mcp')]);
 mcpNS=mc;$('netFill').hidden=!mc;
 assets=a;drawCoverPrev();
 if(s){$('aiBtn').hidden=false;sampleOK=true;renderDiscover()}
 $('genreBtn').hidden=!(s||mc);
 if(u){const c=await u.canEdit();if(c===false){canEdit=false;$('appName').classList.remove('can');$('appName').removeAttribute('title');$('renameBtn').hidden=true;$('editActs').querySelectorAll('#addBtn,#importBtn,#ebHead,#ebDirMi,#scanBtn,#kinBtn,#dupBtn,#genreBtn,#dlBtn,#covBtn').forEach(b=>b.hidden=true);$('sub').textContent='Browse this library. Click any book for its catalog card.'}}
 if(!d){useLocal('Saved in this browser only — sign in to keep your library everywhere.');return}
 db=d;col=db.collection('books');
 topRef=db.doc('meta/top5');nameRef=db.doc('meta/name');nameRef.onSnapshot(d=>{const n=d.exists&&d.data().name;if(n&&n!==appName&&$('appName').getAttribute('contenteditable')!=='true'){applyName(n);try{localStorage.setItem(LS+'-name',appName)}catch(e){}}},()=>{});rdRef=db.doc('meta/reader');rdRef.onSnapshot(d=>{if(d.exists){const x=d.data();delete x.at;const before=JSON.stringify(RS);RS={...RD_DEF,...x,wpm:RS.wpm};if(JSON.stringify(RS)!==before){try{localStorage.setItem(LS+'-reader',JSON.stringify(RS))}catch(e){}if(RD.open){rdApplyTheme();rdRelayout()}}}},()=>{});lookRef=db.doc('meta/look');lookRef.onSnapshot(d=>{const x=d.exists?d.data():{},l=x.look,m=x.mode;if(m&&m!==mode){applyMode(m);try{localStorage.setItem(LS+'-mode',m)}catch(e){}}if(l&&l!==look){applyLook(l);try{localStorage.setItem(LS+'-look',l)}catch(e){}}},()=>{});goalsRef=db.doc('meta/goals');
 goalsRef.onSnapshot(d=>{goals=d.exists?d.data():{};stats();if(!$('yrPage').hidden)renderYears()},()=>{});
 db.collection('covers').onSnapshot(snap=>{COVERS.clear();snap.docs.forEach(x=>COVERS.set(x.id,x.data()));renderSoon();renderClib()},()=>{});
 recsRef=db.doc('meta/recs');recsRef.onSnapshot(d=>{if(d.exists)recs={items:[],dismissed:[],...d.data()};renderDiscover()},()=>{});
 for(const k of Object.keys(ENT))db.collection(k).onSnapshot(snap=>{ENT[k].map=new Map(snap.docs.map(x=>[x.id,x.data()]));renderEntAll()},()=>{});
 topRef.onSnapshot(doc=>{setTop(doc.exists?doc.data():{});if(!$('topPage').hidden)renderTop()},()=>{});
 const timer=setTimeout(()=>{setNotice(books.size?'Showing your saved copy; it may be out of date.':'Your library can’t be reached yet — still trying.')},10000);
 col.onSnapshot(snap=>{
  // just the books that changed, when the storage can say which: the others keep their objects, so what's
  // worked out about them (search text, sort keys, drawn rows) is kept too
  if(snap.incremental&&books.size&&typeof snap.docChanges==='function'){const m=new Map(books),ch=snap.docChanges();
   for(const c of ch){if(c.type==='removed')m.delete(c.doc.id);else m.set(c.doc.id,c.doc.data());dirtyIds.add(c.doc.id)}books=m}
  else{books=new Map(snap.docs.map(x=>[x.id,x.data()]));dirtyAll=true}
  if(RD.open)setTimeout(rdRemotePos,0);if(AU.open)setTimeout(audRemote,0);
  if(!snap.metadata.fromCache){clearTimeout(timer);setNotice(canEdit?'Saved automatically and kept in sync across your devices.':'')}
  if(booted)renderSoon('books');else render();if(!snap.metadata.fromCache&&!booted){booted=true;autoAuthors();autoMeta();setTimeout(fillGenres,2500);setTimeout(tidyExistingAuthors,1200);setTimeout(tidyGenres,1800);setTimeout(tidySeries,2200);setTimeout(tidyKeptEpubs,9000)}
 },err=>{clearTimeout(timer);setNotice(err&&err.code==='revoked'?'':'Your library could not be loaded right now.')});
})();
// a language whose letters the heading font lacks loads Literata as well (after translations start)
queueMicrotask(()=>{if(I18N.needsFonts)rdLoadFonts()});
}
