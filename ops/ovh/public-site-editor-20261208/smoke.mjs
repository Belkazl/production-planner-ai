import {strict as assert} from 'node:assert';
const root='http://127.0.0.1:'+(process.env.LO_ACCEPT_PORT || '3000');
const route='/pages/site-editor-smoke/';
const get=(p,g)=>fetch(root+p,{headers:{'X-LiftOrbit-Country':g},redirect:'manual'});
const r=await get(route,'US');
assert.equal(r.status,200);
const html=await r.text();
for(const s of ['<header data-lo-site="header"','<footer data-lo-site="footer"','Isolated LiftOrbit editor smoke','.lo-smoke{color:#147}','name="liftorbit-public-editor-revision"'])assert(html.includes(s),s);
const sitemap=await (await get('/sitemap.xml','US')).text();
assert(sitemap.includes('https://liftorbit.app'+route));
for(const c of ['SI','XX']){
 const locked=await get(route,c);
 assert(locked.headers.get('x-robots-tag')?.includes('noindex'));
 assert(!(await locked.text()).includes('Isolated LiftOrbit editor smoke'));
}
console.log('LIFTORBIT_PUBLIC_SITE_EDITOR_SMOKE_PASS');
