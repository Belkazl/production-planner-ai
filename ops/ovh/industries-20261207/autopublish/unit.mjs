import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {registerIndustries} from '../install-industries.mjs';
import {attachIndustries,validate} from './renderer.mjs';
const seed={version:1,assets:[],cases:[{
 slug:'coffee-roasting',title:'Specialty coffee roasting',category:'Food & beverage',description:'Batch production example.',summary:'Plan 12 coffee orders.',manual:'74 h',optimized:'54 h 43 min',effect:'19 h 17 min earlier',outcome:'12 of 12 orders on time.',method:'Same input model for both.',process:['Roast and rest the coffee.'],
 credit:{author:'Rramirezj',source:'https://commons.wikimedia.org/wiki/File:Coffee_roasting_machine_at_C%C3%BAcuta,_Colombia.jpg',license:'CC0',nonAI:true},
 files:Object.fromEntries(['cover','chart','overview','finish','project','manual','optimized'].map(role=>[role,'builtin']))
}]};
const digest=b=>createHash('sha256').update(b).digest('hex');
const assets=[],refs={},map={cover:'roastery-photo.webp',chart:'before-after.webp',overview:'liftorbit-screenshot.webp',finish:'liftorbit-finish.webp',project:'coffee-roastery.prodplan.json',manual:'manual-plan.csv',optimized:'liftorbit-plan.csv'};
const dir=dirname(fileURLToPath(import.meta.url));
for(const [role,file] of Object.entries(map)){
 const bytes=await readFile(join(dir,'..','industry-bundle','files',file));
 const id=digest(bytes),type=file.split('.').at(-1);refs[role]=id;
 assets.push({id,type,base64:bytes.toString('base64')});
}
const coffee=seed.cases[0];assert(coffee.files.manual==='builtin');
const extra={...coffee,slug:'qa-batch-example',title:'QA & test batch example',files:refs};
const encoded=x=>Buffer.from(JSON.stringify(x)+'\n');
const initial=encoded(seed),expanded=encoded({...seed,cases:[coffee,extra],assets}),broken=encoded({...seed,cases:[coffee,{...extra,slug:'../resources'}],assets});
assert.throws(()=>validate(broken));
assert.throws(()=>validate(encoded({...seed,assets})));
const tmp=await mkdtemp(join(tmpdir(),'industries-tests-')),current=join(tmp,'industries-current.json'),previous=join(tmp,'industries-previous.json');
let instant=1_000_000;const realNow=Date.now;Date.now=()=>instant;
const core=()=>({memory:new Map([
 ['/',{body:'<a href="/resources/">Resources</a>',type:'text/html'}],
 ['/resources/',{body:'existing resource',type:'text/html'}],
 ['/sitemap.xml',{body:'<urlset><url><loc>https://liftorbit.app/resources/</loc></url></urlset>',type:'application/xml'}]]) ,publicPaths:new Set(['/','/resources/']),policies:new Map(),contentHashes:new Map(),csp:()=>"default-src 'self'"});
const atom=async(path,b)=>{await writeFile(path+'.next',b);await rename(path+'.next',path);instant+=700;};
const qp='/industries/qa-batch-example/';
try{
 const api=core(),m=api.memory,p=api.publicPaths;
 await registerIndustries(api);const baseXml=m.get('/sitemap.xml'),baseManual=m.get('/assets/industries/coffee-roasting/manual-plan.csv').body;
 await atom(current,initial);await atom(previous,initial);
 const hook=attachIndustries(api,current);
 assert.equal(hook.refresh(),digest(initial));
 assert(m.get('/industries/coffee-roasting/').body.includes('54 h 43 min'));
 assert(m.get('/industries/coffee-roasting/').body.includes('liftorbit-finish.webp'));
 assert(!m.get('/industries/coffee-roasting/').body.includes('<details>'));
 assert.deepEqual(m.get('/assets/industries/coffee-roasting/manual-plan.csv').body,baseManual);
 await atom(current,expanded);
 assert.equal(hook.refresh(),digest(expanded));
 assert(p.has(qp)&&m.get(qp).body.includes('QA &amp; test batch example'));
 assert(m.get('/sitemap.xml').body.includes(qp));
 assert.equal(digest(m.get('/assets/industries/data/'+refs.finish+'.webp').body),refs.finish);
 // Simulate a simultaneous editorial refresh replacing the sitemap object.
 m.set('/sitemap.xml',{...baseXml,body:baseXml.body.replace('</urlset>','<url><loc>https://liftorbit.app/guides/latest/</loc></url></urlset>')});
 hook.refresh();
 assert(m.get('/sitemap.xml').body.includes(qp)&&m.get('/sitemap.xml').body.includes('/guides/latest/'));
 await atom(current,broken);
 assert.equal(hook.refresh(),digest(expanded));assert(p.has(qp));
 // First boot falls back to the previous validated snapshot.
 const boot=core();await registerIndustries(boot);
 assert.equal(attachIndustries(boot,current).refresh(),digest(initial));
 await atom(current,initial);
 assert.equal(hook.refresh(),digest(initial));assert(!p.has(qp)&&!m.has(qp));
 assert(!m.get('/sitemap.xml').body.includes(qp)&&m.get('/sitemap.xml').body.includes('/guides/latest/'));
 assert.equal(m.get('/resources/').body,'existing resource');
 console.log('INDUSTRIES_HOT_PUBLICATION_FALLBACK_OLD_PLAN_AND_SITEMAP_PASS');
}finally{Date.now=realNow;await rm(tmp,{recursive:true,force:true});}
