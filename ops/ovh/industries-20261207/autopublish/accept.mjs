import assert from 'node:assert/strict';
const mode=process.env.LO_EXPECT_INDUSTRIES;
const modern=mode==='1'||mode==='2'||mode==='3';
const base='http://127.0.0.1:3000';
const hub='/industries/', detail=hub+'coffee-roasting/', assets='/assets/industries/coffee-roasting/';
const get=(p,c='US',method='GET')=>fetch(base+p,{headers:{'X-LiftOrbit-Country':c},redirect:'manual',method});
const ok=async (p,type,c='US')=>{const r=await get(p,c);assert.equal(r.status,200,p);assert((r.headers.get('content-type')||'').includes(type),p);return r;};
const publicHtml=async p=>{const r=await ok(p,'text/html'); const h=await r.text();assert(!/private preview/i.test(h),p); assert(!/noindex/i.test(r.headers.get('x-robots-tag')||''),p); assert(h.includes('id="lo-ga4-script"'),p+' consent script');assert(h.includes('id="lo-ga4-settings"'),p+' consent controls');return h;};
const blocked=async p=>{const r=await get(p,'SI'); assert(/noindex/i.test(r.headers.get('x-robots-tag')||''),p);assert(/private preview/i.test(await r.text()),p);};
await ok('/health','application/json');const h=await publicHtml('/');await publicHtml('/resources/');const sitemap=await (await ok('/sitemap.xml','xml')).text();
assert(sitemap.includes('https://liftorbit.app/resources/'));await blocked('/');await blocked('/resources/');
if(modern){
 assert(h.includes('href="/industries/"'));
 if(mode==='3')assert((await publicHtml(hub)).includes('name="liftorbit-industries-revision" content="'+process.env.LO_INDUSTRIES_EXPECT_REV+'"'),'content reader marker missing');
 assert((await publicHtml(hub)).includes('href="'+detail+'"'));
 assert(sitemap.includes('https://liftorbit.app'+hub)&&sitemap.includes('https://liftorbit.app'+detail));
 const page=await publicHtml(detail);assert(page.includes('74 h')&&page.includes('54 h 43 min')&&page.includes('19 h 17 min'));
 if(mode==='2'||mode==='3'){assert(page.includes('data-liftorbit-proof="order-gantt"'));assert(!page.includes('<details>'));for(const name of ['liftorbit-screenshot.webp','liftorbit-finish.webp']){assert(page.includes('src="'+assets+name+'"'));assert.equal(Buffer.from(await (await ok(assets+name,'image/webp')).arrayBuffer()).toString('ascii',8,12),'WEBP');}}
 const project=await (await ok(assets+'coffee-roastery.prodplan.json','application/json')).json();
 assert.equal(project.format,'prodplan-project-v2');assert.equal(project.project.model.orders.length,12);
 for(const file of ['manual-plan.csv','liftorbit-plan.csv'])assert.equal((await (await ok(assets+file,'text/csv')).text()).split('\n').filter(l=>l.includes('seal and label')).length,22);
 for(const file of ['before-after.webp','liftorbit-screenshot.webp','roastery-photo.webp'])assert.equal(Buffer.from(await (await ok(assets+file,'image/webp')).arrayBuffer()).toString('ascii',8,12),'WEBP');
 await ok('/industries/industry.css','text/css');
 assert.equal((await get(detail.slice(0,-1))).status,308);
 assert.equal((await get(detail,'US','HEAD')).status,200);
 await blocked(hub);await blocked(detail);
}
console.log(modern?'INDUSTRIES_LANDING_CANDIDATE_VERIFIED':'INDUSTRIES_EXISTING_LANDING_VERIFIED');
