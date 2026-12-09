import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {registerIndustries} from '../../install-industries.mjs';
import {attachIndustries,validate} from '../renderer-video.mjs';
const arg=process.argv[2];if(!arg)throw Error('Provide the packed Industries snapshot');
const raw=await readFile(arg);
const snap=JSON.parse(raw);
assert.equal(validate(raw).cases.length,2);
const coffee=snap.cases.find(x=>x.slug==='coffee-roasting');
const assets=snap.assets.filter(x=>Object.values(coffee.walkthrough).includes(x.id));
assert.equal(assets.length,3);
const dir=await mkdtemp(join(tmpdir(),'walkthrough-test-'));
const path=join(dir,'industries-current.json');
const digest=b=>createHash('sha256').update(b).digest('hex');
const base={memory:new Map([['/',{body:'<a href="/resources/">Resources</a>',type:'text/html'}],['/resources/',{body:'Resources',type:'text/html'}],['/sitemap.xml',{body:'<urlset></urlset>',type:'text/xml'}]]),publicPaths:new Set(['/','/resources/']),policies:new Map(),contentHashes:new Map(),csp:()=>"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; frame-ancestors 'none'"};
const coffeePath='/industries/coffee-roasting/';
const alt='https://commons.wikimedia.org/wiki/File:Demo_only.jpg';
const simple={...coffee,credit:{author:'Local test placeholder',source:alt,license:'CC0',nonAI:true},files:{...coffee.files,cover:'builtin'}};
// The production file is validated as-is. The fixture avoids using any deployment-only private stock key.
const fixture={version:1,assets,cases:[simple]};
const fmt=x=>Buffer.from(JSON.stringify(x)+'\n');
const mount=async x=>{const b=fmt(x);await writeFile(path+'.next',b);await rename(path+'.next',path);return digest(b);};
let ms=1e6;const now=Date.now;Date.now=()=>ms;
try{
 await registerIndustries(base);
 const expected=await mount(fixture);
 const hook=attachIndustries(base,path);
 assert.equal(hook.refresh(),expected);
 const html=base.memory.get(coffeePath).body;
 assert.match(html,/19 h 17 min earlier[\s\S]+<video controls playsinline preload="none"/);
 assert.match(html,/<track kind="captions".+srclang="en"/);
 assert.match(html,/data-liftorbit-proof="order-gantt"/);
 assert.match(html,/Download the LiftOrbit project/);
 assert.equal(base.policies.get(coffeePath),base.csp()+"; media-src 'self'");
 assert.equal(base.policies.get('/industries/'),base.csp());
 for(const [role,id] of Object.entries(coffee.walkthrough)){
  const a=assets.find(x=>x.id===id);
  const served=base.memory.get('/assets/industries/data/'+id+'.'+a.type);
  assert.equal(digest(served.body),a.id);
  if(role==='movie')assert.equal(served.type,'video/mp4');
  if(role==='captions')assert.match(served.type,/^text\/vtt/);
 }
 assert(base.memory.has('/assets/industries/walkthrough-v1.css'));
 assert.throws(()=>validate(fmt({...fixture,cases:[{...simple,walkthrough:{...simple.walkthrough,movie:'../evil.mp4'}}]})));
 assert.throws(()=>validate(fmt({...fixture,assets:assets.map(a=>a.type==='mp4'?{...a,base64:'YQ=='}:a)})));
 const {walkthrough,...legacy}=simple;
 const old=await mount({version:1,assets:[],cases:[legacy]});ms+=700;
 assert.equal(hook.refresh(),old);
 assert.doesNotMatch(base.memory.get(coffeePath).body,/<video/);
 assert.equal(base.policies.get(coffeePath),base.csp());
 for(const a of assets) assert(!base.memory.has('/assets/industries/data/'+a.id+'.'+a.type));
 assert(!base.memory.has('/assets/industries/walkthrough-v1.css'));
 console.log('COFFEE_WALKTHROUGH_RENDER_MEDIA_CAPTIONS_LEGACY_ROLLBACK_PASS');
}finally{Date.now=now;await rm(dir,{recursive:true,force:true});}
