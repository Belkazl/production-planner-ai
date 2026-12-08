// Fixed runtime: publishes website data only, never runs an editor-supplied server script.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const file='/run/liftorbit-editorial/public-site-current.json';
const maxBytes=12*1024*1024;
const hash=value=>createHash('sha256').update(value).digest('hex');
const internal=/^\/(?!\/)(?:[a-z0-9._/-]*)(?:#[A-Za-z0-9_-]+)?$/;
const pathname=/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/){0,4}$/;
const fixedRoutes=new Set(['/api/','/go/','/assets/','/embed/','/_preview/','/auth/','/preview/']);
const denyPath=p=>[...fixedRoutes].some(x=>p.startsWith(x));
const types={webp:'image/webp',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2'};
const check=(x,s)=>{if(!x)throw new Error(s);};
const isObject=x=>!!x&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>isObject(x)&&Object.keys(x).sort().join(',')===keys.slice().sort().join(',');
const txt=(x,n)=>typeof x==='string'&&Buffer.byteLength(x)<=n&&!/\x00/.test(x);
export const escape=x=>x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const tagset=new Set('a abbr article aside b blockquote br caption code col colgroup dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img kbd li mark nav ol p picture pre section small span strong sub summary sup table tbody td th thead tr ul'.split(' '));
const attrs=new Set('alt aria-current aria-hidden aria-label aria-labelledby class colspan decoding height href id loading rel role rowspan scope src title width'.split(' '));
const safeUrl=(x,isImage)=>{
 if(internal.test(x)&&!x.includes('..'))return true;
 if(isImage)return false;
 return /^#[a-zA-Z0-9_-]+$/.test(x)||/^mailto:[a-z0-9._+-]+@[a-z0-9.-]+$/i.test(x)||(/^https:\/\//.test(x)&&!(/[\s<>"'\\]/.test(x)));
};
async function safeFragment(fragment){
 let invalid=false;
 const out=await new HTMLRewriter().on('*',{element(el){
  if(el.tagName==="body")return;
  if(!tagset.has(el.tagName.toLowerCase())){invalid=true;return;}
  for(const [key,value] of el.attributes){
   if(!attrs.has(key)||(['href','src'].includes(key)&&!safeUrl(value,key==='src'))||
      (key==='id'&&/^(?:top$|lo-ga4-|liftorbit-public-shell)/i.test(value)))invalid=true;
  }
 }}).transform(new Response('<!doctype html><body><div id="editor-bound">'+fragment+'</div></body>',{headers:{'content-type':'text/html'}})).text();
 check(!invalid&&!/<\/?(?:html|head|body|script|style|iframe|form|base|meta|svg)\b/i.test(fragment),'fragment contains a disallowed tag or URL');
 check(out.includes('id="editor-bound"'),'invalid HTML fragment');
 return fragment;
}
export async function decodePublicSite(raw){
 const x=JSON.parse(raw);
 check(exact(x,['schema','nav','css','pages','assets'])&&x.schema===1,'invalid snapshot fields');
 check(x.nav===null||(Array.isArray(x.nav)&&x.nav.length>=1&&x.nav.length<=5&&x.nav.every(a=>Array.isArray(a)&&a.length===2&&txt(a[0],32)&&a[0].trim()&&internal.test(a[1])&&!a[1].includes('..'))),'invalid navigation');
 check(txt(x.css,160000)&&!/[<>]/.test(x.css)&&!/@import\b/i.test(x.css),'invalid stylesheet');
 check(isObject(x.pages)&&Object.keys(x.pages).length<=80&&isObject(x.assets)&&Object.keys(x.assets).length<=120,'too many entries');
 const pages=new Map(),assets=new Map();
 for(const [p,v] of Object.entries(x.pages)){
  check(pathname.test(p)&&!denyPath(p)&&exact(v,['title','description','main'])&&txt(v.title,160)&&v.title.trim()&&txt(v.description,340)&&txt(v.main,1200000)&&v.main.trim(),'invalid public page '+p);
  pages.set(p,{...v,main:await safeFragment(v.main)});
 }
 for(const [name,b64] of Object.entries(x.assets)){
  const m=/^([a-f0-9]{64})\.(webp|png|jpg|woff2)$/.exec(name);
  check(m&&txt(b64,3*1024*1024)&&/^[A-Za-z0-9+/]+={0,2}$/.test(b64),'invalid media name or data');
  const bytes=Buffer.from(b64,'base64');
  check(bytes.toString('base64')===b64&&hash(bytes)===m[1],'asset digest mismatch');
  const [offset,mimeMagic]=({webp:[8,'57454250'],png:[0,'89504e470d0a1a0a'],jpg:[0,'ffd8ff'],woff2:[0,'774f4632']})[m[2]];
  check(bytes.subarray(offset,offset+mimeMagic.length/2).toString('hex')===mimeMagic,'asset type mismatch');
  assets.set('/assets/site/'+name,{type:types[m[2]],body:bytes});
 }
 return {nav:x.nav,css:x.css,pages,assets,rev:hash(raw)};
}
let current={nav:null,css:'',pages:new Map(),assets:new Map(),rev:'base'},at=0,stamp,loading;
export const publicSite=()=>current;
export async function refreshPublicSite(){
 const now=Date.now();if(now-at<500)return loading;
 at=now;
 if(loading)return loading;
 loading=(async()=>{
  let fd;
  try {
   fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   const s=fs.fstatSync(fd);
   const uid=s.uid;
   const fingerprint=[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs,uid].join(':');
   if(fingerprint===stamp)return;
   check(s.isFile()&&s.size>0&&s.size<=maxBytes,'invalid file');
   const raw=Buffer.alloc(s.size);
   check(fs.readSync(fd,raw,0,s.size,0)===s.size,'partial snapshot');
   const end=fs.fstatSync(fd);
   check(s.size===end.size&&s.ctimeMs===end.ctimeMs&&s.mtimeMs===end.mtimeMs,'snapshot changed');
   const next=await decodePublicSite(raw);
   current=next;
   stamp=fingerprint;
  }catch(e){if(e.code!=='ENOENT')console.warn('Invalid LiftOrbit public-site snapshot; retaining prior version');}
  finally{if(fd!==undefined)fs.closeSync(fd);}
 })();
 try{await loading;}finally{loading=null;}
}
const newPage=/^\/pages\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const generated=new Set();
export function applyPublicRoutes({memory,publicPaths,policies,contentHashes,csp}){
 const {pages,assets}=current;
 for(const p of generated){memory.delete(p);publicPaths.delete(p);policies.delete(p);contentHashes.delete(p);}
 generated.clear();
 for(const [p,asset] of assets){
  if(memory.has(p))continue;
  memory.set(p,asset);
  generated.add(p);
 }
 const urls=[];
 for(const [p,page] of pages){
  if(!newPage.test(p)||memory.has(p)||publicPaths.has(p))continue;
  const site='https://liftorbit.app'+p;
  const body='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+
    escape(page.title)+'</title><meta name="description" content="'+escape(page.description)+'"><link rel="canonical" href="'+site+
    '"><link rel="icon" href="/favicon.svg"></head><body><header></header><main id="content"></main><footer></footer></body></html>';
  memory.set(p,{type:'text/html; charset=utf-8',body});
  policies.set(p,csp());
  contentHashes.set(p,hash(body));
  publicPaths.add(p);
  generated.add(p);
  urls.push('<url><loc>'+site+'</loc></url>');
 }
 const map=memory.get('/sitemap.xml');
 if(map&&typeof map.body==='string'){
  const body=map.body.replace(/<!--lo-public-editor-->[\s\S]*?<!--\/lo-public-editor-->/g,'')
     .replace('</urlset>',(urls.length?'<!--lo-public-editor-->'+urls.join('')+'<!--/lo-public-editor-->':'')+'</urlset>');
  if(body!==map.body)memory.set('/sitemap.xml',{...map,body});
 }
}
