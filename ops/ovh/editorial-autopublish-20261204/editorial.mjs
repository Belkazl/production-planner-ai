// Trusted, administrator-installed renderer for untrusted editorial data.
// No eval, raw HTML, external image URLs, executable content or arbitrary file reads.
import { createHash } from 'node:crypto';
import { constants, lstatSync, openSync, fstatSync, closeSync } from 'node:fs';
export const STORE='/run/liftorbit-editorial/current.json';
export const LIMIT=32*1024*1024;
export const ORIGIN='https://liftorbit.app';
export const EDITABLE_STATIC=new Set([
 '/guides/production-scheduling-small-manufacturers/',
 '/guides/how-to-create-production-schedule/',
 '/guides/free-production-planning-excel-template/',
 '/guides/ai-production-scheduling/',
 '/guides/reduce-machine-idle-time/'
]);
const SCREENSHOTS=new Set(['starter-overview','starter-schedule','starter-orders','starter-equipment']);
const HASH=/^[a-f0-9]{64}$/;
const GUIDEPATH=/^\/guides\/[a-z0-9]+(?:-[a-z0-9]+){0,25}\/$/;
const licenses={
 'CC0 1.0':'https://creativecommons.org/publicdomain/zero/1.0/',
 'CC BY 2.0':'https://creativecommons.org/licenses/by/2.0/',
 'CC BY-SA 2.0':'https://creativecommons.org/licenses/by-sa/2.0/',
 'CC BY 2.5':'https://creativecommons.org/licenses/by/2.5/',
 'CC BY-SA 2.5':'https://creativecommons.org/licenses/by-sa/2.5/',
 'CC BY 3.0':'https://creativecommons.org/licenses/by/3.0/',
 'CC BY-SA 3.0':'https://creativecommons.org/licenses/by-sa/3.0/',
 'CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/',
 'CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/'
};
function require(ok,msg){if(!ok)throw new Error(msg)}
export const digest=b=>createHash('sha256').update(b).digest('hex');
export const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function fields(o,required,optional=[]){
 require(o&&typeof o==='object'&&!Array.isArray(o),'expected object');
 const keys=Object.keys(o);
 require(required.every(k=>Object.hasOwn(o,k))&&keys.every(k=>required.includes(k)||optional.includes(k)),'unexpected or missing fields');
}
function str(s,min,max){
 require(typeof s==='string'&&s.trim().length>=min&&s.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s),'invalid text');
 return s;
}
function date(s){require(typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s),'invalid date');const t=new Date(s+'T00:00:00Z');require(!Number.isNaN(+t)&&t.toISOString().slice(0,10)===s,'invalid calendar date');return s;}
function external(s){
 str(s,9,1800);const u=new URL(s);
 require(u.protocol==='https:'&&u.hostname&&u.username===''&&u.password===''&&!/[\s\\]/.test(s),'unsafe URL');return u;
}
function href(s){
 str(s,1,1800);
 if(s.startsWith('/')){require(/^\/(?:[a-zA-Z0-9_-]+\/)*(?:[a-zA-Z0-9_.-]+)?(?:#[a-zA-Z0-9_-]+)?$/.test(s)&&!s.includes('..')&&!s.startsWith('//'),'unsafe local link');return s;}
 return external(s).href;
}
export function webpSize(b){
 require(Buffer.isBuffer(b)&&b.length>=26&&b.length<=500000,'invalid photo size');
 require(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'&&b.readUInt32LE(4)===b.length-8,'invalid WebP');
 let pos=12,canvas=null,frame=null;
 while(pos+8<=b.length){
  const type=b.toString('ascii',pos,pos+4),n=b.readUInt32LE(pos+4),p=pos+8;
  require(p+n<=b.length,'truncated WebP');
  require(['VP8X','VP8 ','VP8L','ALPH'].includes(type),'unsupported or metadata-bearing WebP chunk');
  if(type==='VP8X'){
   require(n===10&&!canvas&&!(b[p]&0x2e),'invalid or animated WebP canvas');
   canvas=[1+b.readUIntLE(p+4,3),1+b.readUIntLE(p+7,3)];
  }else if(type==='VP8 '){
   require(n>=10&&!frame&&!(b[p]&1)&&b[p+3]===0x9d&&b[p+4]===1&&b[p+5]===0x2a,'invalid lossy frame');
   frame=[b.readUInt16LE(p+6)&0x3fff,b.readUInt16LE(p+8)&0x3fff];
  }else if(type==='VP8L'){
   require(n>=5&&!frame&&b[p]===0x2f,'invalid lossless frame');
   const bits=b.readUInt32LE(p+1);frame=[(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1];
  }
  pos=p+n+(n%2);
 }
 require(pos===b.length&&frame&&frame[0]>0&&frame[1]>0&&(!canvas||canvas[0]===frame[0]&&canvas[1]===frame[1]),'invalid WebP dimensions');
 return frame;
}
export const photoPath=id=>'/assets/resources/editorial/'+id+'.webp';
function photo(p,assets,used,role){
 fields(p,['asset','alt','caption','author','source','license','nonAI']);
 require(typeof p.asset==='string'&&HASH.test(p.asset)&&assets.has(p.asset),'photo missing');
 require(!used.has(p.asset),'duplicate photo');used.add(p.asset);
 const a=assets.get(p.asset),size=role==='cover'?[1440,810]:[1120,630];
 require(a.width===size[0]&&a.height===size[1],'incorrect photo dimensions');
 str(p.alt,5,220);str(p.caption,5,500);str(p.author,1,300);
 require(p.nonAI===true,'non-AI source confirmation required');
 const u=external(p.source);require(u.hostname==='commons.wikimedia.org'&&u.pathname.startsWith('/wiki/File:')&&!u.search&&!u.hash,'photo source must be a Wikimedia Commons file');
 require(Object.hasOwn(licenses,p.license),'unsupported photo license');
}
function array(a,min,max){require(Array.isArray(a)&&a.length>=min&&a.length<=max,'invalid list length');return a}
function block(b,assets,used){
 require(b&&typeof b.type==='string','invalid content block');
 switch(b.type){
 case 'heading':fields(b,['type','text']);str(b.text,3,200);break;
 case 'paragraph':case 'note':fields(b,['type','text']);str(b.text,3,6500);break;
 case 'list':fields(b,['type','items'],['ordered']);require(b.ordered===undefined||typeof b.ordered==='boolean','invalid list style');array(b.items,1,25).forEach(s=>str(s,1,1400));break;
 case 'table':
  fields(b,['type','headers','rows']);array(b.headers,2,8).forEach(s=>str(s,1,220));
  array(b.rows,1,30).forEach(r=>{require(Array.isArray(r)&&r.length===b.headers.length,'invalid table row');r.forEach(s=>str(s,1,1200))});break;
 case 'links':
  fields(b,['type','items']);array(b.items,1,12).forEach(l=>{fields(l,['text','href']);str(l.text,1,250);href(l.href)});break;
 case 'photo':fields(b,['type','photo']);photo(b.photo,assets,used,'inline');break;
 case 'screenshot':
  fields(b,['type','name','alt','caption']);require(SCREENSHOTS.has(b.name),'unapproved screenshot');str(b.alt,5,220);str(b.caption,5,500);break;
 default:throw new Error('unsupported content block');
 }
}
export function validateSnapshot(raw){
 require(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=LIMIT,'invalid snapshot size');
 const snap=JSON.parse(raw.toString('utf8'));fields(snap,['version','articles','assets']);require(snap.version===1,'unsupported version');
 const assets=new Map(),used=new Set(),paths=new Set(),titles=new Set(),today=new Date().toISOString().slice(0,10);
 for(const a of array(snap.assets,0,500)){
  fields(a,['id','data']);require(typeof a.id==='string'&&HASH.test(a.id)&&!assets.has(a.id),'invalid or duplicate asset');
  require(typeof a.data==='string'&&a.data.length<=666668&&/^[A-Za-z0-9+/]+={0,2}$/.test(a.data),'invalid photo encoding');
  const bytes=Buffer.from(a.data,'base64');require(bytes.toString('base64')===a.data&&digest(bytes)===a.id,'asset integrity failure');
  const [width,height]=webpSize(bytes);assets.set(a.id,{bytes,width,height});
 }
 for(const a of array(snap.articles,0,150)){
  fields(a,['path','title','description','lead','tag','published','modified','cover','blocks']);
  require(typeof a.path==='string'&&a.path.length<=160&&GUIDEPATH.test(a.path)&&!paths.has(a.path),'invalid or duplicate article path');paths.add(a.path);
  str(a.title,15,100);const title=a.title.trim().toLowerCase();require(!titles.has(title),'duplicate title');titles.add(title);
  str(a.description,40,190);str(a.lead,25,700);str(a.tag,3,65);
  date(a.published);date(a.modified);require(a.published<=a.modified&&a.modified<=today,'invalid publication chronology');
  photo(a.cover,assets,used,'cover');
  array(a.blocks,4,80).forEach(b=>block(b,assets,used));
  require(a.blocks.filter(b=>b.type==='heading').length>=2&&a.blocks.some(b=>b.type==='paragraph')&&a.blocks.some(b=>b.type==='photo'),'article needs headings, text and inline photo');
 }
 require(used.size===assets.size,'unreferenced assets');
 return {articles:snap.articles,assets,revision:digest(raw)};
}
function photoHtml(p,role){
 const [w,h]=role==='cover'?[1440,810]:[1120,630];
 const loading=role==='cover'?'fetchpriority="high"':'loading="lazy" decoding="async"';
 return '<figure class="lo-editorial-figure" style="margin:32px 0"><img src="'+photoPath(p.asset)+'" alt="'+esc(p.alt)+'" width="'+w+'" height="'+h+'" '+loading+' style="width:100%;height:auto;display:block;border-radius:12px"><figcaption class="lo-small">'+esc(p.caption)+'<br><a href="'+esc(external(p.source).href)+'" rel="noopener">'+esc(p.author)+' / Wikimedia Commons</a> · <a href="'+esc(licenses[p.license])+'" rel="noopener">'+esc(p.license)+'</a> · Cropped and resized.</figcaption></figure>';
}
function blockHtml(b){
 switch(b.type){
 case 'heading':return '<h2>'+esc(b.text)+'</h2>';
 case 'paragraph':return '<p>'+esc(b.text)+'</p>';
 case 'note':return '<aside class="lo-note"><p>'+esc(b.text)+'</p></aside>';
 case 'list':{const t=b.ordered?'ol':'ul';return '<'+t+'>'+b.items.map(x=>'<li>'+esc(x)+'</li>').join('')+'</'+t+'>'}
 case 'table':return '<div class="lo-table-wrap" tabindex="0" role="region" aria-label="Worked example table"><table><thead><tr>'+b.headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+b.rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 case 'links':return '<ul>'+b.items.map(l=>'<li><a href="'+esc(href(l.href))+'" rel="noopener">'+esc(l.text)+'</a></li>').join('')+'</ul>';
 case 'photo':return photoHtml(b.photo,'inline');
 case 'screenshot':{const p='/assets/tour/'+b.name+'.png';return '<figure style="margin:32px 0"><a href="'+p+'"><img src="'+p+'" alt="'+esc(b.alt)+'" width="1440" height="1000" loading="lazy" decoding="async" style="width:100%;height:auto;display:block;border:1px solid #dfe7e4;border-radius:12px"></a><figcaption class="lo-small">'+esc(b.caption)+'</figcaption></figure>'}
 default:throw new Error('unsupported block');
 }
}
export function renderArticle(a){
 return {path:a.path,type:'Article',tag:esc(a.tag),title:a.title,description:a.description,lead:a.lead,published:a.published,modified:a.modified,imagePath:photoPath(a.cover.asset),imageAlt:a.cover.alt,body:photoHtml(a.cover,'cover')+a.blocks.map(blockHtml).join('')+'<p class="lo-small">Editorial note: AI-assisted drafting; examples are illustrative unless otherwise stated. Photographs and product screenshots are not AI-generated.</p>'};
}
// The original growth renderer inserts tag as raw HTML. All other metadata is
// escaped by that renderer; JSON-LD script content uses its existing < escaping.
function withMarker(html,revision){
 require(html.includes('</head>'),'renderer missing head');
 return html.replace('</head>','<meta name="liftorbit-editorial-revision" content="'+revision+'"></head>');
}
function sitemap(base,articles){
 let xml=base;
 require(xml.includes('</urlset>'),'invalid base sitemap');
 for(const a of articles){
  const loc='<loc>'+ORIGIN+a.path+'</loc>';
  const entries=[...xml.matchAll(/<url(?:\s[^>]*)?>[\s\S]*?<\/url>/g)].filter(m=>m[0].includes(loc));
  require(entries.length<=1,'duplicate base sitemap path');
  if(entries.length===1){const before=entries[0][0];const after=/<lastmod>[^<]*<\/lastmod>/.test(before)?before.replace(/<lastmod>[^<]*<\/lastmod>/,'<lastmod>'+a.modified+'</lastmod>'):before.replace('</url>','<lastmod>'+a.modified+'</lastmod></url>');xml=xml.replace(before,after);}
  else xml=xml.replace('</urlset>','<url>'+loc+'<lastmod>'+a.modified+'</lastmod></url>\n</urlset>');
 }
 return xml;
}
function fileSignature(s){return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':')}
function readCandidate(path,previous){
 let fd;
 try{
  const ls=lstatSync(path,{bigint:true});
  if(!ls.isFile()||ls.size<=0n||ls.size>BigInt(LIMIT))return {key:'invalid:'+fileSignature(ls)};
  const key=fileSignature(ls);
  if(key===previous)return {key};
  fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const a=fstatSync(fd,{bigint:true});require(a.isFile()&&fileSignature(a)===key,'snapshot changed while opening');
  // Allocate no more than the verified size even if the publisher changes a file in place.
  const data=Buffer.alloc(Number(a.size));
  let n=0;
  // readFileSync on fd is intentionally not used: a malicious writer could extend the file during read.
  while(n<data.length){const got=readSyncBounded(fd,data,n,data.length-n);if(got===0)break;n+=got}
  const b=fstatSync(fd,{bigint:true});
  require(n===data.length&&fileSignature(b)===key,'snapshot changed while reading');
  return {key,raw:data};
 }catch{return {key:null}}
 finally{if(fd!==undefined)closeSync(fd)}
}
import { readSync as readSyncBounded } from 'node:fs';
export function createEditorialRefresh({memory,policies,contentHashes,publicPaths,csp,renderPage,renderEditorialHub,store=STORE}){
 const baseMemory=new Map(memory),basePolicies=new Map(policies),baseHashes=new Map(contentHashes),basePaths=new Set(publicPaths);
 let appliedKeys=new Set(),lastKey=null,revision=null;
 function restore(k){
  if(baseMemory.has(k))memory.set(k,baseMemory.get(k));else memory.delete(k);
  if(basePolicies.has(k))policies.set(k,basePolicies.get(k));else policies.delete(k);
  if(baseHashes.has(k))contentHashes.set(k,baseHashes.get(k));else contentHashes.delete(k);
  if(basePaths.has(k))publicPaths.add(k);else publicPaths.delete(k);
 }
 function prepare(raw){
  const next=validateSnapshot(raw),updates=new Map(),pages=next.articles.map(renderArticle);
  for(const p of pages){
   require(!baseMemory.has(p.path)||EDITABLE_STATIC.has(p.path),'cannot override existing non-editorial route');
   require(!basePaths.has(p.path)||EDITABLE_STATIC.has(p.path),'cannot override existing non-editorial page');
   updates.set(p.path,{body:withMarker(renderPage(p),next.revision),type:'text/html; charset=utf-8'});
  }
  // Existing HTML, other routes and static articles are retained; only hub,
  // sitemap, llms and allowed editorial routes can be updated.
  updates.set('/resources/',{body:withMarker(renderEditorialHub(pages),next.revision),type:'text/html; charset=utf-8'});
  const oldXml=baseMemory.get('/sitemap.xml'),oldLlms=baseMemory.get('/llms.txt');
  require(oldXml&&oldLlms,'existing index routes missing');
  updates.set('/sitemap.xml',{...oldXml,body:sitemap(oldXml.body,next.articles)});
  const replaced=new Set(pages.map(p=>ORIGIN+p.path));
  const lines=oldLlms.body.split('\n').filter(l=>![...replaced].some(u=>l.includes(']('+u+')')));
  updates.set('/llms.txt',{...oldLlms,body:lines.join('\n')+'\n\n## Editorial guides\n'+pages.map(p=>'- ['+p.title.replace(/[\[\]\r\n]/g,' ')+']('+ORIGIN+p.path+'): '+p.description.replace(/[\r\n]/g,' ')).join('\n')+'\n'});
  for(const [id,a] of next.assets){const path=photoPath(id);require(!baseMemory.has(path),'asset route collision');updates.set(path,{body:a.bytes,type:'image/webp'});}
  const security=new Map();
  for(const [path,r] of updates){if(!r.type.startsWith('text/html'))continue;
   const hashes=[...r.body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>"'sha256-"+createHash('sha256').update(m[1],'utf8').digest('base64')+"'").join(' ');
   security.set(path,{policy:csp(hashes),hash:digest(r.body)});
  }
  return {updates,security,revision:next.revision,pages};
 }
 function commit(prepared){
  for(const k of appliedKeys)restore(k);
  appliedKeys=new Set(prepared.updates.keys());
  for(const [path,r] of prepared.updates)memory.set(path,r);
  for(const [path,s] of prepared.security){policies.set(path,s.policy);contentHashes.set(path,s.hash);}
  for(const p of prepared.pages)publicPaths.add(p.path);
  revision=prepared.revision;
 }
 function refresh(){
  const candidate=readCandidate(store,lastKey);
  if(candidate.raw){
   lastKey=candidate.key;
   try{const p=prepare(candidate.raw);commit(p);console.info('LIFTORBIT_EDITORIAL_SNAPSHOT_ACCEPTED '+p.revision);}
   catch{console.warn('LIFTORBIT_EDITORIAL_SNAPSHOT_REJECTED');}
  }
  if(revision===null){
   const fallback=readCandidate(store.replace(/current\.json$/,'previous.json'),null);
   if(fallback.raw){try{commit(prepare(fallback.raw));console.warn('LIFTORBIT_EDITORIAL_FALLBACK_ACCEPTED');}catch{}}
  }
  return revision;
 }
 return {refresh,get revision(){return revision}};
}
