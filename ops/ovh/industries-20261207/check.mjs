import assert from 'node:assert/strict';
import {registerIndustries} from './install-industries.mjs';
const m=new Map([
 ['/',{type:'text/html',body:'<a href="/resources/">Resources</a><script>window.fixture=true</script>'}],
 ['/resources/',{type:'text/html',body:'Existing resources'}],
 ['/sitemap.xml',{type:'application/xml',body:'<urlset><url><loc>https://liftorbit.app/resources/</loc></url></urlset>'}]
]);
const publicPaths=new Set(['/','/resources/']),policies=new Map(),contentHashes=new Map();
await registerIndustries({memory:m,publicPaths,policies,contentHashes,csp:()=>"default-src 'self'"});
const p='/industries/coffee-roasting/',a='/assets/industries/coffee-roasting/';
assert(publicPaths.has(p));
assert(publicPaths.has('/industries/'));
assert(m.get('/').body.includes('href="/industries/"'));
assert(m.get('/').body.includes('<script>window.fixture=true</script>'));
assert.equal(m.get('/resources/').body,'Existing resources');
assert(m.get('/sitemap.xml').body.includes('https://liftorbit.app'+p));
assert.match(m.get(p).body,/74 h.*<\/strong>|74 h/s);
assert(m.get(p).body.includes('54 h 43 min'));
assert.equal(JSON.parse(m.get(a+'coffee-roastery.prodplan.json').body).project.model.orders.length,12);
for(const n of ['manual-plan.csv','liftorbit-plan.csv'])assert.equal(m.get(a+n).body.toString().split('\n').filter(l=>l.includes('seal and label')).length,22);
for(const n of ['roastery-photo.webp','before-after.webp','liftorbit-screenshot.webp'])assert.equal(m.get(a+n).body.toString('ascii',8,12),'WEBP');
await assert.rejects(registerIndustries({memory:m,publicPaths,policies,contentHashes,csp:()=>''}),/anchor changed/);
console.log('INDUSTRIES_ROUTE_ASSETS_AND_DOWNLOAD_CONTENT_PASS');
