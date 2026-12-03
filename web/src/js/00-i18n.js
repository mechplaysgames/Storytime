// Translations. The page is written in English; when another language is chosen, this swaps the
// words on screen as they appear. Each language is a file in web/src/lang/ that fills in
// I18N_LANGS[code] = {name, strings, patterns}:
//   strings:  {"English text": "translation"}, matched against whole pieces of text
//   patterns: {"Show {n} more": "Mostrar {} más"}. In the English, {} stands for any text, {n} for a
//             number and {d} for something with a digit in it, like a date; use {n} and {d} wherever
//             you can, so a book title can't be mistaken for the pattern. In the translation, {} fills
//             in the pieces in order, or {1} {2} … pick them by place, and {1|book|books} picks the
//             word that agrees with the number in piece 1 (forms in the order one, few, many, other).
// Book titles, authors, notes and anything else people typed are left alone: only text that
// matches an entry exactly is changed, and the reader's pages, inputs and [data-noi18n] are skipped.
const I18N_LANGS={};
const I18N=(()=>{
 const KEY='storytime-lang',ATTRS=['placeholder','title','aria-label','alt','data-tip'];
 let lang='en',dict=null,pats=[],byWord=new Map(),obs=null,busy=false;
 const done=new WeakMap();   // text node → the text we last put there (so our own change isn't redone)
 const norm=s=>s.replace(/\s+/g,' ').trim();
 const pick=()=>{let v='';try{v=localStorage.getItem(KEY)||''}catch(e){}
  if(v)return v;const n=(navigator.language||'en').slice(0,2).toLowerCase();return I18N_LANGS[n]?n:'en'};
 function compile(p){
  // "Show {n} more" → /^Show (\d[\d.,]*) more$/ ; words outside the {} index it for a quick lookup
  const CAP={'{}':'(.+?)','{n}':'(\\d[\\d.,\\u00a0\\u202f]*)','{d}':'(.*?\\d.*?)'};
  const parts=p.split(/\{[nd]?\}/),caps=p.match(/\{[nd]?\}/g)||[];
  const re=new RegExp('^'+parts.map((x,i)=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+(i<caps.length?CAP[caps[i]]:'')).join('')+'$');
  const w=(parts.join(' ').toLowerCase().match(/[a-z’']{3,}/g)||[]).sort((a,b)=>b.length-a.length)[0]||'';
  return {re,w};
 }
 function load(code){
  const L=I18N_LANGS[code];lang=code;dict=null;pats=[];byWord=new Map();plural=null;
  if(!L||code==='en')return;
  dict=new Map(Object.entries(L.strings||{}).map(([k,v])=>[norm(k),v]));
  for(const [k,v] of Object.entries(L.patterns||{})){const c=compile(norm(k));c.to=v;c.len=k.replace(/\{[nd]?\}/g,'').length;pats.push(c);
   if(!byWord.has(c.w))byWord.set(c.w,[]);byWord.get(c.w).push(c)}
 }
 // {1|книга|книги|книг} picks the word that goes with the number in piece 1, in the order the
 // language's plural forms come (one, few, many, other); a missing form falls back to the last one
 let plural=null;
 function form(num,forms){const n=parseFloat(String(num).replace(/[^\d.]/g,''))||0;
  if(!plural)try{plural=new Intl.PluralRules(lang)}catch(e){return forms[forms.length-1]}
  const cat=plural.select(n),want=['one','few','many','other'].filter(c=>c==='other'||plural.resolvedOptions().pluralCategories.includes(c)).indexOf(cat);
  return forms[Math.min(want<0?forms.length-1:want,forms.length-1)]}
 function fill(to,caps){let i=0;return to.replace(/\{(\d*|n|d)((?:\|[^|}]*)+)?\}/g,(_,n,f)=>{
  if(f){const c=caps[/\d/.test(n)?+n-1:0];return form(c,f.slice(1).split('|'))}
  const c=caps[/\d/.test(n)?+n-1:i++];return c==null?'':c})}
 // translate one piece of text, or return null when there's nothing for it
 const memo=new Map();   // text seen before → its translation (or null), so long lists are quick
 function tr(s,deep=0){
  if(!dict)return null;const k=norm(s);if(!k||!/[A-Za-z]/.test(k))return null;
  const hit=dict.get(k);if(hit!=null)return hit;
  if(deep>2)return null;
  if(!deep){if(memo.has(k))return memo.get(k);if(memo.size>20000)memo.clear();const r=match(k,0);memo.set(k,r);return r}
  return match(k,deep);
 }
 function match(k,deep){
  // the most specific pattern wins: try the ones with the most fixed text first
  const cand=[];for(const w of new Set([...(k.toLowerCase().match(/[a-z’']{3,}/g)||[]),''])){const l=byWord.get(w);if(l)cand.push(...l)}
  cand.sort((a,b)=>b.len-a.len);
  {for(const p of cand){const m=p.re.exec(k);if(!m)continue;
    // a piece that is itself something to translate (a status, a month) is translated too
    const caps=m.slice(1).map(c=>{const t=tr(c,deep+1);return t==null?c:t});
    return fill(p.to,caps)}}
  return null;
 }
 // places whose text is never translated: the reader's pages, code, inputs and anything marked data-noi18n
 const SKIPSEL='[data-noi18n],script,style,textarea,code,pre,svg,canvas,video,audio,iframe,[contenteditable]:not([contenteditable=false])';
 const ATTRSEL=ATTRS.map(a=>`[${a}]`).join(',')+',input[type=button],input[type=submit]';
 const skip=el=>!el||!!el.closest(SKIPSEL);
 // a label, placeholder or tooltip is the app's own words even on a text box; only marked-off areas keep theirs
 const skipAttr=el=>!el||!!el.closest('[data-noi18n]');
 function textNode(n){
  const v=n.nodeValue;if(done.get(n)===v)return;
  const t=tr(v);if(t==null){done.delete(n);return}
  // an <option> without a value uses its text as the value: keep the English there so the app still finds it
  const o=n.parentElement;if(o&&o.nodeName==='OPTION'&&!o.hasAttribute('value'))o.setAttribute('value',o.value);
  const m=/^(\s*)[\s\S]*?(\s*)$/.exec(v),out=m[1]+t+m[2];done.set(n,out);if(out!==v)n.nodeValue=out;
 }
 function attrs(el){
  for(const a of ATTRS){const v=el.getAttribute(a);if(!v)continue;const t=tr(v);if(t!=null&&t!==v)el.setAttribute(a,t)}
  if(el.nodeName==='INPUT'&&(el.type==='button'||el.type==='submit')&&el.value){const t=tr(el.value);if(t!=null)el.value=t}
 }
 function walk(root){
  if(root.nodeType===3){if(!skip(root.parentElement))textNode(root);return}
  if(root.nodeType!==1||skipAttr(root))return;
  attrs(root);const noi=!!root.querySelector('[data-noi18n]');for(const el of root.querySelectorAll(ATTRSEL))if(!noi||!skipAttr(el))attrs(el);
  if(skip(root))return;
  const inner=!!root.querySelector(SKIPSEL);   // only check each node's ancestors when there's something to skip
  const it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  for(let n=it.nextNode();n;n=it.nextNode()){if(!/[A-Za-z]/.test(n.nodeValue))continue;if(inner&&skip(n.parentElement))continue;textNode(n)}
 }
 function onMut(list){
  if(busy)return;busy=true;
  try{for(const m of list){
   if(m.type==='childList')m.addedNodes.forEach(walk);
   else if(m.type==='characterData'){if(!skip(m.target.parentElement))textNode(m.target)}
   else if(m.type==='attributes'&&!skipAttr(m.target)){const v=m.target.getAttribute(m.attributeName);if(v){const t=tr(v);if(t!=null&&t!==v)m.target.setAttribute(m.attributeName,t)}}
  }}finally{obs.takeRecords();busy=false}
 }
 let loaded=false;
 const ensure=()=>{if(!loaded){loaded=true;lang=pick();load(lang)}};
 function start(){
  ensure();
  document.documentElement.lang=lang;
  if(!dict)return;
  walk(document.body);const tt=tr(document.title);if(tt)document.title=tt;
  obs=new MutationObserver(onMut);
  obs.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRS});
  // when the app measures something (an element's size or position) right after drawing, translate first:
  // otherwise the page is laid out once in English and again in this language, which is slow for big lists
  const flush=()=>{if(!busy){const r=obs.takeRecords();if(r.length)onMut(r)}};
  const wrap=(proto,names)=>{for(const k of names){const d=Object.getOwnPropertyDescriptor(proto,k);if(!d)continue;
   if(d.get)Object.defineProperty(proto,k,{...d,get(){flush();return d.get.call(this)}});
   else if(typeof d.value==='function'){const f=d.value;Object.defineProperty(proto,k,{...d,value:function(...a){flush();return f.apply(this,a)}})}}};
  wrap(HTMLElement.prototype,['offsetLeft','offsetTop','offsetWidth','offsetHeight']);
  wrap(Element.prototype,['getBoundingClientRect','getClientRects','clientWidth','clientHeight','scrollWidth','scrollHeight']);
 }
 queueMicrotask(start);
 return {
  get lang(){return lang},
  // the language's letters aren't all in the heading font, so the reader's fonts (Literata) are loaded too
  get needsFonts(){return !!(dict&&I18N_LANGS[lang]&&I18N_LANGS[lang].fonts)},
  // the locale for dates: the chosen language, or the computer's own when it's English
  get locale(){ensure();const l=lang;return l==='en'||!I18N_LANGS[l]?undefined:l},
  t:s=>{ensure();const r=tr(String(s));return r==null?s:r},
  list:()=>[['en','English'],...Object.entries(I18N_LANGS).map(([k,L])=>[k,L.name])],
  set(code){try{code==='auto'?localStorage.removeItem(KEY):localStorage.setItem(KEY,code)}catch(e){}location.reload()},
  chosen(){try{return localStorage.getItem(KEY)||'auto'}catch(e){return 'auto'}},
  // for tests and for finding text that still needs translating
  _tr:tr,_load:load,
 };
})();
const _t=I18N.t;
