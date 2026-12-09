import {checkSealed,checkWebp,openPhoto} from './photo-seal.mjs';
import {createHash} from 'node:crypto';
import {openSync,fstatSync,readSync,closeSync,constants,readFileSync} from 'node:fs';
const home='/industries/', prefix='/assets/industries/', origin='https://liftorbit.app';
const limit=18*1024*1024, dir='/run/liftorbit-editorial/';
const file=dir+'industries-current.json';
const STYLE=prefix+'walkthrough-v1.css';
const STYLES=Buffer.from('.case-walkthrough{margin-top:2rem}.case-walkthrough video{display:block;width:100%;height:auto;aspect-ratio:80/37;background:#111;border-radius:12px}.case-walkthrough .viz{margin:0}.case-walkthrough figcaption{padding-top:.75rem}');
const types={mp4:'video/mp4',vtt:'text/vtt; charset=utf-8',sealed:'image/webp',webp:'image/webp',csv:'text/csv; charset=utf-8',json:'application/json; charset=utf-8'};
const roles={cover:'webp',chart:'webp',overview:'webp',finish:'webp',project:'json',manual:'csv',optimized:'csv'};
const builtin={cover:'roastery-photo.webp',chart:'before-after.webp',overview:'liftorbit-screenshot.webp',finish:'liftorbit-finish.webp',project:'coffee-roastery.prodplan.json',manual:'manual-plan.csv',optimized:'liftorbit-plan.csv'};
const sha=x=>createHash('sha256').update(x).digest('hex');
const must=(yes,msg)=>{if(!yes)throw Error(msg);};
const safe=s=>s.replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x]);
const isc=o=>o&&typeof o==='object'&&!Array.isArray(o);
const keys=(o,a)=>isc(o)&&Object.keys(o).sort().join(',')===a.slice().sort().join(',');
const text=(s,n)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=n&&!/[\x00-\x1f\x7f]/.test(s);
const slug=s=>typeof s==='string'&&s.length<=56&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const rolesList=Object.keys(roles);
const maxAsset=type=>type==='mp4'?5_000_000:type==='vtt'?16_000:2_000_000;
function checkVideo(b){
 must(b.length>=32&&b.toString('ascii',4,8)==='ftyp','invalid MP4 file');
 let off=0,seen=new Set();
 while(off+8<=b.length){
  const size=b.readUInt32BE(off),type=b.toString('ascii',off+4,off+8);
  must(size>=8&&off+size<=b.length&&/^[a-zA-Z0-9 ]{4}$/.test(type),'invalid MP4 box');
  if(type==='mdat')must(seen.has('moov'),'MP4 needs fast-start metadata');
  seen.add(type);off+=size;
 }
 must(off===b.length&&seen.has('moov')&&seen.has('mdat'),'incomplete MP4');
}
function checkCaptions(b){
 const s=new TextDecoder('utf-8',{fatal:true}).decode(b);
 must(s.startsWith('WEBVTT\n\n')&&!/[\u0000]/.test(s),'invalid captions');
 const cues=s.trimEnd().slice(8).split('\n\n');
 must(cues.length>=1&&cues.length<=100&&cues.every(x=>/^(?:\d{2}:)?\d{2}:\d{2}\.\d{3} --> (?:\d{2}:)?\d{2}:\d{2}\.\d{3}\n[^<>\n][^<>]*$/.test(x)),'invalid caption cues');
}
function parseAsset(a){
 must(keys(a,['id','type','base64'])&&hex(a.id)&&Object.hasOwn(types,a.type),'invalid asset entry');
 must(typeof a.base64==='string'&&a.base64.length<=Math.ceil(maxAsset(a.type)/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(a.base64),'invalid encoded asset');
 const b=Buffer.from(a.base64,'base64');
 must(b.toString('base64')===a.base64&&b.length<=maxAsset(a.type)&&sha(b)===a.id,'asset integrity failure');
 if(a.type==='webp')checkWebp(b);
 if(a.type==='mp4')checkVideo(b);
 if(a.type==='vtt')checkCaptions(b);
 if(a.type==='sealed')checkSealed(b);
 if(a.type==='json'){
  const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
  must(p?.format==='prodplan-project-v2'&&Array.isArray(p?.project?.model?.orders)&&p.project.model.orders.length>0&&p.project.model.orders.length<=2500,'invalid demo project');
 }
 if(a.type==='csv'){
  const x=new TextDecoder('utf-8',{fatal:true}).decode(b);
  must(/^(Order|order)[,;]/.test(x)&&x.includes('\n')&&!x.includes('\0'),'invalid schedule CSV');
  // Do not publish spreadsheet formulas in untrusted schedule data.
  must(!/(?:^|[,;\r\n])\s*"*[=@+\-](?!\d+(?:[.,]\d+)?(?:[,;"\r\n]|$))/m.test(x),'CSV contains a formula');
 }
 return {...a,body:b};
}
const routeAsset=(id,ext)=>prefix+'data/'+id+'.'+(ext==='sealed'?'webp':ext);
export function validate(raw){
 must(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=limit,'snapshot too large');
 const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
 must(keys(obj,['version','cases','assets'])&&obj.version===1&&Array.isArray(obj.cases)&&obj.cases.length<=40&&Array.isArray(obj.assets)&&obj.assets.length<=120,'invalid Industries snapshot');
 const assets=new Map(),used=new Set();
 for(const x of obj.assets){const a=parseAsset(x);must(!assets.has(a.id),'duplicate asset');assets.set(a.id,a);}
 const unique=new Set();
 const cases=obj.cases.map(o=>{
  must(keys(o,['slug','title','category','description','summary','manual','optimized','effect','outcome','method','process','credit','files',...(Object.hasOwn(o??{},'walkthrough')?['walkthrough']:[])])&&slug(o.slug)&&!unique.has(o.slug),'invalid/duplicate case');
  unique.add(o.slug);
  for(const [k,max] of Object.entries({title:100,category:100,description:190,summary:550,manual:32,optimized:32,effect:70,outcome:420,method:1000}))must(text(o[k],max),'invalid '+k);
  must(Array.isArray(o.process)&&o.process.length>=1&&o.process.length<=12&&o.process.every(s=>text(s,360)),'invalid process');
  must(keys(o.credit,['author','source','license','nonAI'])&&text(o.credit.author,85)&&o.credit.nonAI===true&&['CC0','CC BY 4.0','CC BY-SA 4.0','Magnific Stock'].includes(o.credit.license),'missing real-photo credit');
  const credit=new URL(o.credit.source),magnific=o.credit.license==='Magnific Stock';
  must(!credit.hash&&!credit.search&&!credit.username&&!credit.password,'unverified photo source URL');
  if(magnific)must(credit.origin==='https://www.magnific.com'&&/^\/free-photo\/[a-z0-9_-]+_[0-9]+\.htm$/i.test(credit.pathname),'invalid Magnific stock source');
  else must(credit.origin==='https://commons.wikimedia.org'&&credit.pathname.startsWith('/wiki/File:'),'unverified photo source URL');
  must(keys(o.files,rolesList),'wrong file roles');
  const urls={};
  for(const [role,ref] of Object.entries(o.files)){
   if(ref==='builtin'){must((!magnific||role!=='cover')&&o.slug==='coffee-roasting','built-in asset belongs to coffee');urls[role]=prefix+'coffee-roasting/'+builtin[role];}
   else{const a=assets.get(ref);must(a?.type===(magnific&&role==='cover'?'sealed':roles[role]),'wrong/missing asset for '+role);used.add(ref);urls[role]=routeAsset(ref,a.type);}
  }
  if(o.walkthrough!==undefined){
   must(keys(o.walkthrough,['movie','captions','poster']),'wrong walkthrough roles');
   for(const [role,type] of Object.entries({movie:'mp4',captions:'vtt',poster:'webp'})){
    const ref=o.walkthrough[role],a=assets.get(ref);
    must(a?.type===type,'wrong/missing asset for '+role);
    used.add(ref);urls[role]=routeAsset(ref,type);
   }
  }
  return {...o,path:home+o.slug+'/',urls,credit:{...o.credit,source:credit.href}};
 });
 must(used.size===assets.size,'unreferenced assets');
 return {cases,assets,rev:sha(raw)};
}
const mimeHtml='text/html; charset=utf-8';
const marker=rev=>'<meta name="liftorbit-industries-revision" content="'+rev+'">';
const attr=(s)=>safe(String(s));
const heading=t=>'<h2>'+safe(t)+'</h2>';
function layout(p,title,description,rev,body,video=false){
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="'+attr(description)+'">'+marker(rev)+'<link rel="canonical" href="'+origin+p+'"><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/industries/industry.css">'+(video?'<link rel="stylesheet" href="'+STYLE+'">':'')+'<title>'+safe(title)+' | LiftOrbit</title></head><body><header><div class="nav"><a class="brand" href="/">LiftOrbit</a><nav aria-label="Main"><a href="/industries/">Industries</a><a href="/resources/">Resources</a><a class="btn" href="/go/planner?from='+p+'">Open planner</a></nav></div></header><main id="main">'+body+'</main><footer class="lo-footer"><div class="lo-wrap">LiftOrbit · Production planning for small manufacturers</div></footer></body></html>';
}
function fig(url,caption){
 return '<figure class="viz"><a href="'+attr(url)+'"><img loading="lazy" src="'+attr(url)+'" alt="'+attr(caption)+'"></a><figcaption>'+safe(caption)+'</figcaption></figure>';
}
const license={'Magnific Stock':'https://www.magnific.com/ai/docs/usage-rights-general-rules','CC0':'https://creativecommons.org/publicdomain/zero/1.0/','CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/','CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/'};
function credit(o){
 return 'Illustrative photo: <a href="'+attr(o.credit.source)+'">'+safe(o.credit.author)+(o.credit.license==='Magnific Stock'?' / Magnific':' / Wikimedia Commons')+'</a> · <a href="'+license[o.credit.license]+'">'+safe(o.credit.license)+'</a>.';
}
function card(o){
 return '<a class="card" href="'+o.path+'"><img class="card-photo" src="'+o.urls.cover+'" alt="Illustrative production equipment"><p class="eyebrow">'+safe(o.category)+'</p><h3>'+safe(o.title)+'</h3><p class="muted">'+safe(o.description)+'</p><p><strong>'+safe(o.manual)+' → '+safe(o.optimized)+'</strong></p><span class="view">View case study</span></a>';
}
function walkthrough(u){
 return '<section class="section case-walkthrough" aria-labelledby="case-walkthrough"><h2 id="case-walkthrough">Watch the 29-second walkthrough</h2><p class="explain">See the production inputs and the optimized schedule on the Gantt chart.</p><figure class="viz"><video controls playsinline preload="none" width="1920" height="888" aria-labelledby="case-walkthrough" poster="'+u.poster+'"><source src="'+u.movie+'" type="video/mp4"><track kind="captions" src="'+u.captions+'" srclang="en" label="English"></video><figcaption>Recorded in LiftOrbit. English narration and captions. <a href="'+u.movie+'">Open video file</a></figcaption></figure></section>';
}
function detail(o,rev){
 const u=o.urls;
 const tiles=[['Manual plan',o.manual],['LiftOrbit',o.optimized],['Result',o.effect]].map(([k,v])=>'<div class="tile"><b>'+safe(k)+'</b><strong>'+safe(v)+'</strong></div>').join('');
 const dl=(url,label,tag)=>'<a class="file" href="'+url+'" download>'+label+'<span>'+tag+'</span></a>';
 return layout(o.path,o.title,o.description,rev,'<p class="crumb"><a href="/industries/">Industries</a> / '+safe(o.title)+'</p><p class="eyebrow">'+safe(o.category)+'</p><h1>'+safe(o.title)+'</h1><p class="lead">'+safe(o.summary)+'</p><div class="score" aria-label="Schedule comparison">'+tiles+'</div><p class="explain">'+safe(o.outcome)+'</p>'+(u.movie?walkthrough(u):'')+'<div class="action"><a class="btn" href="'+u.project+'" download>Download the LiftOrbit project</a><a class="btn secondary" href="#schedule">See both Gantts</a></div>'+
 '<section class="section" aria-labelledby="liftorbit-result" data-liftorbit-proof="order-gantt"><h2 id="liftorbit-result">The optimized plan in LiftOrbit</h2><p class="explain">Open either screenshot to read it at full size.</p><div class="proof-grid">'+fig(u.overview,'Schedule and key metrics')+fig(u.finish,'Orders and final operations')+'</div></section>'+
 '<section class="section">'+heading('How production works')+'<ul class="data">'+o.process.map(t=>'<li>'+safe(t)+'</li>').join('')+'</ul></section>'+
 '<section class="section" aria-labelledby="schedule"><h2 id="schedule">Manual vs. optimized schedule</h2><p class="explain">'+safe(o.method)+'</p>'+fig(u.chart,'Manual schedule above; LiftOrbit optimizer output below.')+'</section>'+
 '<section class="section">'+heading('Download and try the example')+'<p class="explain">In LiftOrbit, go to <strong>Projects → Import → Choose file</strong> and select the project JSON. Open the project and run optimization. The CSVs let you inspect both schedules.</p><div class="files">'+dl(u.project,'LiftOrbit project','JSON')+dl(u.manual,'Manual schedule','CSV · baseline')+dl(u.optimized,'Optimized schedule','CSV · LiftOrbit result')+'</div><p class="credit muted small">'+credit(o)+'</p></section>',Boolean(u.movie));
}
export function attachIndustries({memory,publicPaths,policies,contentHashes,csp},pathname=file,stockKeyPath=new URL('./industries-stock-key.pem',import.meta.url)){
 const baseHub=memory.get(home);
 must(baseHub?.body&&memory.has(home+'coffee-roasting/'),'Industries fallback missing');
 let lastKey='',rev='',applied=new Map(),active=[],previousSitemap=null;
 function candidate(path){
  let fd,keep=false;
  try{
   fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   const s=fstatSync(fd);
   if(!s.isFile()||s.size<1||s.size>limit)return null;
   const key=[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
   if(path===pathname&&key===lastKey)return null;
   if(path===pathname)lastKey=key;
   // Bound reads even if a publisher erroneously mutates an opened inode.
   const b=Buffer.alloc(s.size+1);
   keep=true;return {b,s,fd};
  }catch{return null;}
  finally{if(fd!==undefined&&!keep)closeSync(fd);}
 }
 function read(path){
  const c=candidate(path);
  if(!c)return null;
  try{
   let off=0;
   while(off<c.b.length){const n=readSync(c.fd,c.b,off,c.b.length-off,null);if(!n)break;off+=n;}
   const end=fstatSync(c.fd);
   if(off!==c.s.size||end.size!==c.s.size||end.mtimeMs!==c.s.mtimeMs||end.ctimeMs!==c.s.ctimeMs)return null;
   return c.b.subarray(0,off);
  }finally{closeSync(c.fd);}
 }
 function restore(path,before){
  for(const [map,old] of [[memory,before.r],[policies,before.c],[contentHashes,before.h]]){if(old===undefined)map.delete(path);else map.set(path,old);}
  if(before.p)publicPaths.add(path);else publicPaths.delete(path);
 }
 function commit(snapshot){
  const next=new Map(), hasCoffee=snapshot.cases.some(o=>o.slug==='coffee-roasting');
  const all=snapshot.cases.map(card);
  const oldCard=baseHub.body.match(/<a class="card" href="\/industries\/coffee-roasting\/">[\s\S]*?<\/a>/)?.[0];
  const oldCredit=baseHub.body.match(/<p class="credit muted small">[\s\S]*?<\/p>/)?.[0];
  if(!hasCoffee)all.unshift(oldCard||'<a class="card" href="/industries/coffee-roasting/">Coffee Roasting</a>');
  const courses=snapshot.cases.map(o=>'<li>'+credit(o)+'</li>').join('');
  next.set(home,{type:mimeHtml,body:layout(home,'Industries','Production planning examples with downloadable LiftOrbit projects.',snapshot.rev,'<p class="eyebrow">Production planning examples</p><h1>Industries</h1><p class="lead">Compare manual and optimized schedules built from the same production constraints.</p><div class="grid section">'+all.join('')+'</div>'+(!hasCoffee?(oldCredit||''):'')+(courses?'<ul class="credit muted small">'+courses+'</ul>':''))});
  for(const o of snapshot.cases)next.set(o.path,{type:mimeHtml,body:detail(o,snapshot.rev)});
  if(snapshot.cases.some(o=>o.urls.movie))next.set(STYLE,{type:'text/css; charset=utf-8',body:STYLES});
  for(const a of snapshot.assets.values())next.set(routeAsset(a.id,a.type),{body:a.type==='sealed'?openPhoto(a.body,readFileSync(stockKeyPath)):a.body,type:types[a.type]});
  for(const path of next.keys())must(!memory.has(path)||applied.has(path)||path===home||path===home+'coffee-roasting/','route collision');
  for(const [p,b] of applied)restore(p,b);
  applied=new Map();
  for(const [p,r] of next){
   applied.set(p,{r:memory.get(p),c:policies.get(p),h:contentHashes.get(p),p:publicPaths.has(p)});
   memory.set(p,r);
   if(r.type===mimeHtml){
    let policy=csp();
    if(r.body.includes('<video controls')){
     must(typeof policy==='string','unexpected landing content policy');
     // Permit this case's own audio/video and caption assets only, without modifying other routes.
     policy=policy.replace(/(?:^|;)\s*media-src[^;]*/g,'').trim().replace(/;$/,'')+"; media-src 'self'";
    }
    publicPaths.add(p);policies.set(p,policy);contentHashes.set(p,sha(r.body));
   }
  }
  active=snapshot.cases.map(o=>o.path).filter(p=>p!==home+'coffee-roasting/');
  rev=snapshot.rev;
 }
 function syncSitemap(){
  const v=memory.get('/sitemap.xml');
  if(!v||v===previousSitemap?.result&&previousSitemap?.revision===rev)return;
  const clean=v===previousSitemap?.result?previousSitemap.base:v;
  if(!clean.body.includes('</urlset>'))return;
  const extra=active.filter(p=>!clean.body.includes('<loc>'+origin+p+'</loc>')).map(p=>'<url><loc>'+origin+p+'</loc></url>').join('');
  const result=extra?{...clean,body:clean.body.replace('</urlset>',extra+'</urlset>')}:clean;
  memory.set('/sitemap.xml',result);
  previousSitemap={result,base:clean,revision:rev};
 }
 let nextCheck=0;
 return {refresh(){
  const now=Date.now();
  if(now>=nextCheck){
   nextCheck=now+500;
   try{const b=read(pathname);if(b)commit(validate(b));}catch{console.warn('LIFTORBIT_INDUSTRIES_SNAPSHOT_REJECTED');}
   if(!rev){try{const b=read(pathname.replace(/current\.json$/,'previous.json'));if(b)commit(validate(b));}catch{}}
  }
  if(rev)syncSitemap();return rev;
 }};
}
