import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,renameSync,unlinkSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {fixture,TEST_PATH} from './fixture.mjs';
import {validateSnapshot,createEditorialRefresh,digest,photoPath,renderArticle} from './editorial.mjs';
const dir=mkdtempSync(join(tmpdir(),'lo-editorial-'));
const photos=process.argv[2],growth=process.argv[3];
const snap=fixture(photos),raw=Buffer.from(JSON.stringify(snap)+'\n');
const parsed=validateSnapshot(raw);assert.equal(parsed.articles.length,1);assert.equal(parsed.assets.size,2);
assert(renderArticle(snap.articles[0]).body.includes('&lt;script&gt;'));
for(const mutate of [
 x=>x.articles[0].path='/demo/',
 x=>x.articles[0].blocks.push({type:'html',text:'<script>alert(1)</script>'}),
 x=>x.articles[0].blocks.push({type:'links',items:[{text:'X',href:'javascript:alert(1)'}]}),
 x=>x.articles[0].blocks.push({type:'links',items:[{text:'X',href:'//evil.test'}]}),
 x=>x.articles[0].cover.nonAI=false,
 x=>x.articles[0].cover.source='https://evil.test/wiki/File:wrong',
 x=>x.articles[0].cover.license='unknown',
 x=>x.assets[0].data=x.assets[1].data,
 x=>x.articles[0].blocks[2].photo.asset=x.articles[0].cover.asset,
 x=>x.articles[0].published='9999-12-31',
 x=>x.articles[0].__proto__=null,
 x=>x.articles[0].extra='invalid'
]){
 const x=structuredClone(snap);mutate(x);
 if(!Object.getPrototypeOf(x.articles[0]))continue;
 assert.throws(()=>validateSnapshot(Buffer.from(JSON.stringify(x))));
}
const {renderPage,renderEditorialHub,growthRoutes,enhanceSitemap,enhanceLlms,pages}=await import(pathToFileURL(growth).href);
const memory=new Map(growthRoutes);
memory.set('/sitemap.xml',{body:enhanceSitemap('<urlset></urlset>'),type:'application/xml'});
memory.set('/llms.txt',{body:enhanceLlms(''),type:'text/plain'});
memory.set('/',{body:'unchanged home',type:'text/html'});
const store=join(dir,'current.json');
const empty=Buffer.from('{"version":1,"articles":[],"assets":[]}\n');
function put(b){const p=join(dir,'next');writeFileSync(p,b);renameSync(p,store)}
const options={memory,policies:new Map(),contentHashes:new Map(),publicPaths:new Set(['/',...pages.map(p=>p.path)]),csp:hashes=>"script-src 'self' "+hashes,renderPage,renderEditorialHub,store};
try{
 put(empty);
 const refresh=createEditorialRefresh(options);
 assert.equal(refresh.refresh(),digest(empty));assert.equal(memory.get('/').body,'unchanged home');
 const original=memory.get('/guides/how-to-create-production-schedule/').body;
 put(raw);assert.equal(refresh.refresh(),digest(raw));
 assert(memory.get(TEST_PATH).body.includes('&lt;script&gt;'));
 assert(!memory.get(TEST_PATH).body.includes('<script>alert(1)</script>'));
 assert(memory.get('/resources/').body.includes(TEST_PATH));
 assert(memory.get('/sitemap.xml').body.includes(TEST_PATH));
 assert(memory.get('/llms.txt').body.includes(TEST_PATH));
 assert(options.publicPaths.has(TEST_PATH));assert(options.policies.get(TEST_PATH).includes('sha256-'));
 assert.equal(memory.get('/guides/how-to-create-production-schedule/').body,original);
 assert.equal(memory.get(photoPath(snap.assets[0].id)).type,'image/webp');
 // New snapshot may edit only the authorized original five editorial pages.
 const x=structuredClone(snap);x.articles[0].path='/guides/how-to-create-production-schedule/';
 const revised=Buffer.from(JSON.stringify(x));put(revised);assert.equal(refresh.refresh(),digest(revised));
 assert(!memory.has(TEST_PATH));assert(memory.get(x.articles[0].path).body.includes('isolated acceptance test'));
 const forbidden=structuredClone(snap);forbidden.articles[0].path='/guides/ceramics-production-planning/';
 put(Buffer.from(JSON.stringify(forbidden)));assert.equal(refresh.refresh(),digest(revised));
 put(Buffer.from('{broken'));assert.equal(refresh.refresh(),digest(revised));
 unlinkSync(store);symlinkSync('/etc/passwd',store);assert.equal(refresh.refresh(),digest(revised));unlinkSync(store);
 put(empty);assert.equal(refresh.refresh(),digest(empty));assert.equal(memory.get(x.articles[0].path).body,original);
 assert(!memory.has(photoPath(snap.assets[0].id)));assert(!options.publicPaths.has(TEST_PATH));
 // New instance can recover a valid prior snapshot if current is corrupted.
 writeFileSync(join(dir,'previous.json'),raw);put(Buffer.from('{bad'));
 const independent=new Map(memory);
 const fallback=createEditorialRefresh({...options,memory:independent,policies:new Map(),contentHashes:new Map(),publicPaths:new Set(options.publicPaths)});
 assert.equal(fallback.refresh(),digest(raw));assert(independent.has(TEST_PATH));
 console.log('LIFTORBIT_EDITORIAL_AUTOPUBLISH_UNIT_PASS');
}finally{rmSync(dir,{recursive:true,force:true})}
