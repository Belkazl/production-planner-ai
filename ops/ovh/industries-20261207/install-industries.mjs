import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const css='/industries/industry.css';
const pages = [['/industries/','index.html'],['/industries/coffee-roasting/','coffee-roasting.html']];
const files = [
 ['coffee-roastery.prodplan.json','application/json; charset=utf-8'],
 ['manual-plan.csv','text/csv; charset=utf-8'],
 ['liftorbit-plan.csv','text/csv; charset=utf-8'],
 ['before-after.webp','image/webp'],
 ['liftorbit-screenshot.webp','image/webp'],
 ['liftorbit-finish.webp','image/webp'],
 ['roastery-photo.webp','image/webp']
];
const assets = '/assets/industries/coffee-roasting/';
const read = (file,enc)=>readFile(new URL('./industry-bundle/'+file,import.meta.url), enc);
const hash = body => createHash('sha256').update(body).digest('hex');

export async function registerIndustries({memory,publicPaths,policies,contentHashes,csp}) {
 const home=memory.get('/'), sitemap=memory.get('/sitemap.xml');
 if(!home?.body || !sitemap?.body)throw new Error('Industries requires the current landing page and sitemap.');
 const resourceLink=/<a\b[^>]*\bhref="\/resources\/"[^>]*>\s*Resources\s*<\/a>/i;
 if(!resourceLink.test(home.body) || home.body.includes('href="/industries/"'))throw new Error('Homepage Resources navigation anchor changed.');
 if(!sitemap.body.includes('</urlset>') || sitemap.body.includes('/industries/'))throw new Error('Unexpected base sitemap.');
 const routes=new Map();
 for(const [path,file] of pages) routes.set(path,{type:'text/html; charset=utf-8',body:await read(file,'utf8')});
 routes.set(css,{type:'text/css; charset=utf-8',body:await read('industry.css','utf8')});
 for(const [name,type] of files)routes.set(assets+name,{type,body:await read('files/'+name)});
 if([...routes.keys()].some(path=>memory.has(path)||publicPaths.has(path)))throw new Error('Industries route already registered.');
 for(const [p,r] of routes){
  memory.set(p,r);
  if(r.type.startsWith('text/html')){policies.set(p,csp());contentHashes.set(p,hash(r.body));}
 }
 // Preserve the deployed geographic/preview checks. URL registration happens
 // before the editorial snapshot so article refresh retains both sitemap entries.
 for(const [path] of pages)publicPaths.add(path);
 const upgradedHome=home.body.replace(resourceLink,a=>a+'<a href="/industries/">Industries</a>');
 memory.set('/',{...home,body:upgradedHome});
 contentHashes.set('/',hash(upgradedHome));
 const entries=pages.map(([p])=>'<url><loc>https://liftorbit.app'+p+'</loc></url>').join('');
 memory.set('/sitemap.xml',{...sitemap,body:sitemap.body.replace('</urlset>',entries+'</urlset>')});
}
