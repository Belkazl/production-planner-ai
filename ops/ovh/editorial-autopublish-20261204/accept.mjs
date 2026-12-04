// Real HTTP acceptance inside the isolated candidate container.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const phase=process.env.LO_EDITORIAL_PHASE||process.argv[2],want=process.env.LO_EDITORIAL_EXPECTED||process.argv[3],base=process.env.LO_EDITORIAL_BASE||process.argv[4]||'http://127.0.0.1:3000';
assert(['base','published'].includes(phase),'invalid acceptance phase');
assert(/^[a-f0-9]{64}$/.test(want),'invalid expected revision');
const qa='/guides/editorial-publisher-qa-only/';
const originals=['/guides/production-scheduling-small-manufacturers/','/guides/how-to-create-production-schedule/','/guides/free-production-planning-excel-template/','/guides/ai-production-scheduling/','/guides/reduce-machine-idle-time/','/guides/ceramics-production-planning/','/tools/production-capacity-calculator/'];
const get=(p,c='US')=>fetch(base+p,{headers:{'X-LiftOrbit-Country':c},redirect:'manual'});
async function publicHTML(p){
 const r=await get(p),h=await r.text();
 assert.equal(r.status,200,p);assert(!r.headers.get('x-robots-tag'),p);assert(!/this is a private preview/i.test(h),p);
 assert(h.includes('id="lo-ga4-script"'),p+' consent script');
 const js=h.match(/<script id="lo-ga4-script">([\s\S]*?)<\/script>/)?.[1];assert(js,p+' script');
 assert((r.headers.get('content-security-policy')||'').includes('sha256-'+createHash('sha256').update(js).digest('base64')),p+' CSP');
 assert(!/<script\b[^>]*\bsrc=["']https:\/\/www\.googletagmanager\.com/i.test(h),p+' unconditional tracking');
 return h;
}
async function locked(p,c){
 const r=await get(p,c),h=await r.text();
 assert.equal(r.status,200,p+' locked');
 assert(/this is a private preview/i.test(h),p+' private gate');
 assert(/noindex/i.test(r.headers.get('x-robots-tag')||''),p+' noindex');
 assert(!h.includes('G-4907YG5CNY'),p+' no analytics on locked page');
}
const home=await publicHTML('/');
assert(home.includes('data-liftorbit-uneed="1"')&&home.includes('data-liftorbit-apprater="1"'));
const hub=await publicHTML('/resources/');
assert(hub.includes('name="liftorbit-editorial-revision" content="'+want+'"'),'revision not active');
for(const p of originals){await publicHTML(p);assert(hub.includes('href="'+p+'"'),'original resource missing '+p)}
const xml=await (await get('/sitemap.xml')).text();
for(const p of originals)assert(xml.includes('https://liftorbit.app'+p),'original sitemap entry missing '+p);
await locked('/','SI');await locked('/resources/','SI');await locked('/resources/','XX');
const workbook=await get('/assets/resources/production-planning-template.xlsx');
assert.equal(workbook.status,200);assert((workbook.headers.get('content-type')||'').includes('spreadsheetml'));
const bytes=Buffer.from(await workbook.arrayBuffer());assert(bytes[0]===80&&bytes[1]===75);
if(phase==='published'){
 const h=await publicHTML(qa);
 assert(h.includes('rel="canonical" href="https://liftorbit.app'+qa+'"'));
 assert(h.includes('name="liftorbit-editorial-revision" content="'+want+'"'));
 assert(h.includes('&lt;script&gt;alert(1)&lt;/script&gt;')&&!h.includes('<script>alert(1)</script>'));
 assert(hub.includes('href="'+qa+'"'));assert(xml.includes('https://liftorbit.app'+qa));
 const photoPaths=[...h.matchAll(/<img src="(\/assets\/resources\/editorial\/([a-f0-9]{64})\.webp)"/g)];
 assert.equal(photoPaths.length,2);
 for(const [,p,id] of photoPaths){
  const r=await get(p),b=Buffer.from(await r.arrayBuffer());
  assert.equal(r.status,200);assert((r.headers.get('content-type')||'').includes('image/webp'));
  assert.equal(createHash('sha256').update(b).digest('hex'),id);
 }
 await locked(qa,'SI');await locked(qa,'XX');
}else{
 assert(!hub.includes('href="'+qa+'"')&&!xml.includes('https://liftorbit.app'+qa));
 assert.equal((await get(qa)).status,404);
}
console.log('LIFTORBIT_EDITORIAL_HTTP_'+phase.toUpperCase()+'_PASS');
