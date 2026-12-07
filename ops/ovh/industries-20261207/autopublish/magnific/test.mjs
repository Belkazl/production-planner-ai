import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {sealPhoto,openPhoto,checkSealed} from '../photo-seal.mjs';
import {registerIndustries} from '../../install-industries.mjs';
import {attachIndustries,validate} from '../renderer-stock.mjs';
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,
 publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const b=await readFile(new URL('../../industry-bundle/files/liftorbit-screenshot.webp',import.meta.url));
const sha=p=>createHash('sha256').update(p).digest('hex');
const sealed=sealPhoto(b,publicKey);const id=sha(sealed);
assert.equal(checkSealed(sealed),sha(b));assert.deepEqual(openPhoto(sealed,privateKey),b);
assert(!sealed.includes(b));
const corrupted=Buffer.from(sealed);corrupted[corrupted.length-1]^=1;
assert.throws(()=>openPhoto(corrupted,privateKey));
const caseData={slug:'coffee-roasting',title:'Specialty coffee roasting',category:'Food',description:'Batch process',summary:'Plan 12 coffee orders.',manual:'74 h',optimized:'54 h 43 min',effect:'19 h 17 min earlier',outcome:'12 of 12 orders on time.',method:'Same input model for both.',process:['Roast and rest the coffee.'],credit:{author:'QA stock fixture',source:'https://www.magnific.com/free-photo/test-fixture_123.htm',license:'Magnific Stock',nonAI:true},files:{cover:id,chart:'builtin',overview:'builtin',finish:'builtin',project:'builtin',manual:'builtin',optimized:'builtin'}};
const raw=bytes=>Buffer.from(JSON.stringify({version:1,cases:[{...caseData,files:{...caseData.files,cover:sha(bytes)}}],assets:[{id:sha(bytes),type:'sealed',base64:bytes.toString('base64')} ]})+'\n');
assert.equal(validate(raw(sealed)).cases.length,1);
const tmp=await mkdtemp(join(tmpdir(),'stock-test-')),path=join(tmp,'industries-current.json'),key=join(tmp,'test-key.pem');
let instant=1_000_000;const real=Date.now;Date.now=()=>instant;
try{
 await writeFile(key,privateKey,{mode:0o400});
 const m=new Map([['/',{body:'<a href="/resources/">Resources</a>',type:'text/html'}],['/sitemap.xml',{body:'<urlset></urlset>',type:'application/xml'}]]);
 const state={memory:m,publicPaths:new Set(['/']),policies:new Map(),contentHashes:new Map(),csp:()=>"default-src 'self'"};
 await registerIndustries(state);
 const ref='/assets/industries/data/'+id+'.webp',manual='/assets/industries/coffee-roasting/manual-plan.csv',old=m.get(manual).body;
 const atom=async bytes=>{await writeFile(path+'.next',bytes);await rename(path+'.next',path);instant+=1000;};
 const h=attachIndustries(state,path,key);
 await atom(raw(sealed));assert.equal(h.refresh(),sha(raw(sealed)));
 assert.equal(m.get(ref).type,'image/webp');assert.deepEqual(m.get(ref).body,b);
 assert(m.get('/industries/').body.includes(ref));assert(m.get('/industries/').body.includes(' / Magnific'));
 assert(m.get('/industries/coffee-roasting/').body.includes('54 h 43 min'));assert.equal(m.get(manual).body,old);
 await atom(raw(corrupted));assert.equal(h.refresh(),sha(raw(sealed)));assert.deepEqual(m.get(ref).body,b);
 console.log('INDUSTRIES_STOCK_VALIDATION_AND_ROLLBACK_PASS');
}finally{Date.now=real;await rm(tmp,{recursive:true,force:true});}
