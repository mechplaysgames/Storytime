/* ---------- more places to look a book up ----------
   Besides Open Library and Google Books, the desktop apps also ask:
   - Apple Books: big covers, descriptions, genres (no account needed)
   - Hardcover: series and the book's place in it, pages, genres and moods (with your own free API token,
     kept on this computer; set it up in More → Book & comic databases)
   - Audible, for audiobooks: narrator, length, series, publisher and cover (no account needed)
   - AniList and MangaDex, for manga: writers, artists, genres, a summary, and each volume's own cover
   Each one only adds what the others didn't have: the first answer for a detail is kept, and nothing you
   typed is replaced. The parsers below are plain functions of a site's answer, so they can be tested. */

// a site's answer, read into the shape netFind uses
function fromApple(j){
 return ((j&&j.results)||[]).filter(r=>r&&(r.trackName||r.collectionName)).map(r=>{
  const audio=r.wrapperType==='audiobook',art=String(r.artworkUrl100||'');
  // the cover's file name is often the edition's ISBN
  const isbn=isbnOK((art.match(/\b97[89]\d{10}\b/)||[''])[0])||'';
  return {title:strip(String((audio?r.collectionName:r.trackName)||'').replace(/\s*\((un)?abridged\)\s*$/i,'')),author:strip(r.artistName||''),year:yearOf(r.releaseDate),pages:null,isbn,publisher:'',
   genre:genreFrom(audio?[r.primaryGenreName||'']:(r.genres||[]).filter(g=>g!=='Books')),description:cdbText(r.description).slice(0,4000),
   cover:art?[art.replace(/\/\d+x\d+bb\.(jpg|png)$/i,'/1200x1200bb.jpg')]:[],src:['Apple Books'],links:[['Apple Books',String(r.trackViewUrl||r.collectionViewUrl||'').replace(/\?uo=\d+$/,'')]]}})}
function fromHardcover(j){
 let res=j&&j.data&&j.data.search&&j.data.search.results;
 if(typeof res==='string'){try{res=JSON.parse(res)}catch(e){res=null}}
 return ((res&&res.hits)||[]).map(h=>h&&h.document).filter(d=>d&&d.title).map(d=>{
  const fs=d.featured_series&&typeof d.featured_series==='object'?d.featured_series:{};
  const series=strip((fs.series&&fs.series.name)||(d.series_names||[])[0]||'');
  const pos=series?Number(fs.position??d.featured_series_position):NaN;
  const isbns=(d.isbns||[]).map(isbnOK).filter(Boolean);
  return {title:strip(d.title),author:(d.author_names||[]).slice(0,3).join(', '),year:yearOf(d.release_year),pages:num(d.pages)||null,isbn:isbns.find(x=>x.length===13)||isbns[0]||'',publisher:'',
   genre:genreFrom(d.genres||[]),description:strip(d.description||'').slice(0,4000),series,seriesN:Number.isFinite(pos)&&pos>=0?pos:null,
   moods:(d.moods||[]).map(m=>String(m).toLowerCase().trim()).filter((m,i,a)=>MOODS.includes(m)&&a.indexOf(m)===i).slice(0,5),
   cover:d.image&&d.image.url?[d.image.url]:[],src:['Hardcover'],links:[['Hardcover',d.slug?'https://hardcover.app/books/'+d.slug:'']]}})}
function fromAudible(j){
 const ps=((j&&j.products)||[]).filter(p=>p&&p.title);
 // the English edition when there is one (the same book narrated in Italian is a different recording)
 const en=ps.filter(p=>!p.language||/english/i.test(p.language));
 return (en.length?en:ps).map(p=>{
  const s=(p.series||[])[0],n=s?parseFloat(String(s.sequence||'').replace(',','.')):NaN,img=p.product_images||{};
  const ladders=(p.category_ladders||[]).flatMap(l=>(l.ladder||[]).map(x=>x.name)).filter(Boolean);
  return {title:strip(p.title),author:(p.authors||[]).map(a=>a.name).filter(Boolean).slice(0,3).join(', '),narrator:(p.narrators||[]).map(a=>a.name).filter(Boolean).slice(0,4).join(', '),
   year:yearOf(p.release_date||p.issue_date),mins:num(p.runtime_length_min)||null,pages:null,isbn:'',publisher:strip(p.publisher_name||''),genre:genreFrom(ladders),
   description:cdbText(p.merchandising_summary||p.publisher_summary||'').slice(0,4000),series:s?strip(s.title||''):'',seriesN:Number.isFinite(n)&&n>=0?n:null,
   cover:[img['1024'],img['500']].filter(Boolean),src:['Audible'],links:[['Audible',p.asin?'https://www.audible.com/pd/'+p.asin:'']]}})}
const mangaWriter=r=>/story|original creator|^original|^creator|author/i.test(r)&&!/translat|letter|touch|assist|edit/i.test(r);
const mangaArtist=r=>/art|illustrat/i.test(r)&&!/translat|letter|touch|assist|edit|cover/i.test(r);
function fromAniList(j){
 return ((j&&j.data&&j.data.Page&&j.data.Page.media)||[]).filter(m=>m&&m.title).map(m=>{
  const edges=(m.staff&&m.staff.edges)||[],who=t=>[...new Set(edges.filter(e=>t(String(e.role||''))).map(e=>e.node&&e.node.name&&e.node.name.full).filter(Boolean))].slice(0,4);
  return {src:'anilist',names:[m.title.english,m.title.romaji].filter(Boolean),series:m.title.english||m.title.romaji,writers:who(mangaWriter),artists:who(mangaArtist),
   genre:(m.genres||[])[0]||'',year:m.startDate&&m.startDate.year||null,volumes:m.volumes||null,summary:cdbText(m.description).slice(0,2000),
   image:m.coverImage&&(m.coverImage.extraLarge||m.coverImage.large)||'',url:m.siteUrl||''}})}
function fromMangaDex(j){
 return ((j&&j.data)||[]).filter(m=>m&&m.id&&m.attributes).map(m=>{
  const a=m.attributes,rel=m.relationships||[],one=o=>o&&(o.en||Object.values(o)[0])||'';
  const names=[one(a.title),...(a.altTitles||[]).filter(t=>t&&(t.en||t['ja-ro'])).map(t=>t.en||t['ja-ro'])].filter(Boolean);
  const people=t=>[...new Set(rel.filter(r=>r.type===t&&r.attributes&&r.attributes.name).map(r=>r.attributes.name))].slice(0,4);
  const ca=rel.find(r=>r.type==='cover_art'&&r.attributes&&r.attributes.fileName);
  return {src:'mangadex',id:m.id,names,series:names[0],writers:people('author'),artists:people('artist'),year:a.year||null,
   genre:((a.tags||[]).find(t=>t.attributes&&t.attributes.group==='genre')||{attributes:{name:{}}}).attributes.name.en||'',
   summary:cdbText(one(a.description)).slice(0,2000),image:ca?`https://uploads.mangadex.org/covers/${m.id}/${ca.attributes.fileName}`:'',url:'https://mangadex.org/title/'+m.id}})}
// one volume's cover from MangaDex's list of covers (an English one when there is one)
function mangaDexCover(j,id,vol){
 const cs=((j&&j.data)||[]).filter(c=>c&&c.attributes&&c.attributes.fileName&&cdbNum(c.attributes.volume)===cdbNum(vol));
 const c=cs.find(c=>c.attributes.locale==='en')||cs.find(c=>c.attributes.locale==='ja')||cs[0];
 return c?`https://uploads.mangadex.org/covers/${id}/${c.attributes.fileName}`:''}

// two finds of the same book become one, the first answer for each detail kept
const sameFound=(x,f)=>(normT(x.title)===normT(f.title)||titleFit(x,fullTitle(f))>1)&&titleFit(x,fullTitle(f))>0&&(!x.author||!f.author||entKey(splitAuthors(x.author)[0])===entKey(splitAuthors(f.author)[0]));
function mergeFound(list,f){
 const same=list.find(x=>sameFound(x,f));
 if(!same){list.push({...f,src:[...f.src],links:[...(f.links||[])],cover:[...(f.cover||[])]});return}
 for(const k of ['author','year','pages','isbn','publisher','genre','description','subtitle','series','seriesN','narrator','mins'])if((same[k]==null||same[k]==='')&&f[k]!=null&&f[k]!=='')same[k]=f[k];
 if(f.year&&same.year&&f.year<same.year&&!f.narrator)same.year=f.year; // the first edition's year
 if(!(same.moods||[]).length&&(f.moods||[]).length)same.moods=f.moods;
 same.cover=[...(same.cover||[]),...(f.cover||[])];if(!same.src.includes(f.src[0]))same.src.push(...f.src);same.links=[...(same.links||[]),...(f.links||[])]}

// the extra sources, asked alongside Open Library and Google Books (in the desktop apps)
const hcOK=()=>!!(window.__STORYTIME_STANDALONE&&CDB&&CDB.hardcover);
async function srcJSON(url){const t=textOf(await webGet(url,'Return the raw JSON response.'));try{return JSON.parse(t)}catch(e){return JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1))}}
async function bookSourceGet(src,q){
 const r=await fetch(`/api/books/${src}?q=${encodeURIComponent(q)}`,{headers:{'X-Storytime':'1'}});
 if(src==='hardcover'&&(r.status===401||r.status===403))throw Object.assign(new Error('Hardcover didn’t accept the API token. Get a new one at hardcover.app/account/api.'),{code:'auth'});
 if(r.status===429)throw Object.assign(new Error('Too many lookups for now. Try again in a minute.'),{code:'rate'});
 if(!r.ok)throw new Error('The book database didn’t answer.');
 return r.json()}
function moreSources(q,kind){
 // comics are left to the comic databases (and AniList and MangaDex for manga): a shop's listing of a single
 // issue runs the writer and artist together as one author
 if(!desk||kind==='comic')return [];
 const term=q.replace(/^isbn:/i,''),enc=encodeURIComponent(term),jobs=[];
 jobs.push(srcJSON(`https://itunes.apple.com/search?term=${enc}&media=${kind==='audio'?'audiobook':'ebook'}&limit=8`).then(fromApple));
 if(hcOK())jobs.push(bookSourceGet('hardcover',term).then(fromHardcover));
 if(kind==='audio')jobs.unshift(srcJSON(`https://api.audible.com/1.0/catalog/products?keywords=${enc}&num_results=8&products_sort_by=Relevance&response_groups=contributors,product_attrs,product_desc,media,series,category_ladders&image_sizes=500,1024`).then(fromAudible));
 return jobs}

// the cover a find came with (the biggest first), downloaded
async function foundCover(f){if(!f||!desk)return null;for(const u of [...new Set(f.cover||[])].slice(0,3)){const img=await grabImage(u).catch(()=>null);if(img)return {blob:img,src:f.src[0]}}return null}

/* ---- manga: AniList for the series, MangaDex for the series and each volume's cover ---- */
function isManga(b){return !!b&&[b.genre,...(b.tags||[])].some(t=>/\bmanga\b/i.test(String(t||'')))}
const mangaName=(x,s)=>x.names.some(n=>normT(n)===normT(s));
async function mangaSearch(c){
 if(!c||!c.series||!window.__STORYTIME_STANDALONE)return [];
 const enc=encodeURIComponent(c.series);
 const [al,md]=await Promise.allSettled([bookSourceGet('anilist',c.series).then(fromAniList),
  srcJSON(`https://api.mangadex.org/manga?title=${enc}&limit=5&includes%5B%5D=author&includes%5B%5D=artist&includes%5B%5D=cover_art&order%5Brelevance%5D=desc`).then(fromMangaDex)]);
 const a=al.status==='fulfilled'?al.value.find(x=>mangaName(x,c.series)):null,m=md.status==='fulfilled'?md.value.find(x=>mangaName(x,c.series)):null;
 if(!a&&!m){if(al.status==='rejected'&&md.status==='rejected')throw al.reason;return []}
 let volCover='';
 if(m&&c.number!=null){try{volCover=mangaDexCover(await srcJSON(`https://api.mangadex.org/cover?manga%5B%5D=${m.id}&volume%5B%5D=${encodeURIComponent(c.number)}&limit=20`),m.id,c.number)}catch(e){}}
 // the volume is known to exist when MangaDex has its cover, or AniList counts at least that many
 const has=c.number!=null&&(volCover||(a&&a.volumes&&+c.number<=a.volumes));
 const base=a||m,other=a&&m?m:null;
 const pick=k=>(base[k]&&(!Array.isArray(base[k])||base[k].length))?base[k]:other&&other[k]||base[k];
 return [{src:'manga',id:(a?'al'+a.url:'')+(m?'md'+m.id:''),series:base.series,number:has?cdbNum(c.number):null,title:'',year:pick('year'),seriesYear:pick('year'),publisher:'',
  summary:pick('summary')||'',writers:pick('writers')||[],artists:pick('artists')||[],genre:pick('genre')||'',image:volCover||(m&&m.image)||(a&&a.image)||'',thumb:volCover||(m&&m.image)||(a&&a.image)||'',
  url:(a&&a.url)||(m&&m.url)||'',label:base.series+(has?' · Vol. '+cdbNum(c.number):''),srcName:[a?'AniList':'',m?'MangaDex':''].filter(Boolean).join(' + ')}]}

/* ---- Hardcover's token, in the same dialog as the comic databases ---- */
function drawHc(){const on=!!(CDB&&CDB.hardcover);$('hcKey').value='';$('hcKey').placeholder=on?'Saved. Leave empty to keep it.':'';$('hcClear').hidden=!on}
$('hcClear').onclick=()=>cdbSave({hardcover:''},'Removed the Hardcover token.');
