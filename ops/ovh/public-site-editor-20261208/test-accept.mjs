import {strict as assert} from 'node:assert';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';

const read = f => readFile(new URL(f,import.meta.url), 'utf8');
const sandbox=await mkdtemp(join(tmpdir(),'liftorbit-site-accept-'));
const paths=['/','/resources/','/industries/','/industries/coffee-roasting/','/industries/cabinet-shop-scheduling/',
 '/demo/','/partners/','/product-status/','/guides/production-scheduling-small-manufacturers/','/tools/production-capacity-calculator/'];
const hash=x=>createHash('sha256').update(x).digest('hex');
const csp=()=>"default-src 'self'; style-src 'self' 'sha256-Zml4dHVyZQ=='; script-src 'self'; img-src 'self' data:; object-src 'none'";
const badge='<a data-liftorbit-uneed="1" href="https://www.uneed.best/tool/liftorbit">Uneed</a><a data-liftorbit-apprater="1" href="https://apprater.net">AppRater</a>';
const settings='<button id="lo-ga4-settings">Cookie settings</button>';
let state='before';
const snapshot=join(sandbox,'public-site-current.json');
await writeFile(snapshot,await read('smoke.json'));
await writeFile(join(sandbox,'editor.mjs'),(await read('editor.mjs')).replace('/run/liftorbit-editorial/public-site-current.json',snapshot));
await writeFile(join(sandbox,'shell.mjs'),
 "import { publicSite as loCurrentPublicSite, escape as loPublicEscape } from './editor.mjs';\n"+
 await read('shell.js')+"\nexport {loPublicSiteShell};");
const mod=await import(pathToFileURL(join(sandbox,'shell.mjs')).href);
const editor=await import(pathToFileURL(join(sandbox,'editor.mjs')).href);
const memory=new Map(),publicPaths=new Set(paths),policies=new Map(),contentHashes=new Map();
const baseMap={body:'<urlset>'+paths.map(p=>'<url><loc>https://liftorbit.app'+p+'</loc></url>').join('')+'</urlset>'};
memory.set('/sitemap.xml',baseMap);
const page=p=>'<!doctype html><html lang="en"><head><title>Fixture '+p+'</title></head><body>'+
 '<header class="previous">Original header</header><main><h1>Page '+p+'</h1><p>Unchanged &amp; useful</p></main>'+
 '<footer>'+badge+(p==='/'?settings:'')+'</footer>'+(p==='/'?'<script id="lo-ga4-script" src="/cookie.js"></script>':'')+'</body></html>';

const srv=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
 const path=new URL(req.url).pathname;
 const geo=req.headers.get('x-liftorbit-country');
 const withSmoke=state==='smoke';
 if(withSmoke){await editor.refreshPublicSite();editor.applyPublicRoutes({memory,publicPaths,policies,contentHashes,csp});}
 if(path==='/health')return Response.json({ok:true});
 if(path==='/favicon.svg')return new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}});
 if(path==='/sitemap.xml')return new Response(memory.get(path).body,{headers:{'content-type':'application/xml'}});
 if(path==='/go/planner')return Response.redirect('https://app.liftorbit.app/',302);
 if(!paths.includes(path)&&!publicPaths.has(path))return new Response('Not found',{status:404});
 const locked=geo!=='US';
 const html=locked?'<html><head><title>LiftOrbit — Private preview</title></head><body><main>This is a private preview.</main><form action="/_preview/unlock"></form></body></html>':memory.get(path)?.body??page(path);
 const response=new Response(html,{headers:{'content-type':'text/html; charset=utf-8','x-content-sha256':hash(html),'content-security-policy':csp(),...(locked?{'x-robots-tag':'noindex, nofollow'}:{})}});
 if(state==='before')return response;
 const result=await mod.loPublicSiteShell(req,response,publicPaths,badge,settings);
 if(state!=='duplicate'||locked)return result;
 return new Response((await result.text()).replace('</body>','<header data-lo-site="header">Duplicate</header></body>'),{headers:result.headers});
}});
async function run(file,expect,shouldPass=true) {
 const result=Bun.spawn([process.execPath,fileURLToPath(new URL(file,import.meta.url))],{
  env:{...process.env,LO_ACCEPT_PORT:String(srv.port),LO_EXPECT_SHELL:String(expect)},stdout:"pipe",stderr:"pipe"
 });
 const [code,out,err]=await Promise.all([result.exited,new Response(result.stdout).text(),new Response(result.stderr).text()]);
 if(shouldPass)assert.equal(code,0,err);
 else {assert.notEqual(code,0);assert(err.includes('/ shared page elements'),err);}
 return out.trim();
}
try{
 const original=JSON.parse(await run('accept.mjs',0));
 state='candidate';
 // This is the full production acceptance code on a test server, not a second copy of its assertions.
 assert.deepEqual(JSON.parse(await run('accept.mjs',1)),original);
 state='duplicate';
 await run('accept.mjs',1,false);
 state='smoke';
 assert.equal(await run('smoke.mjs',1),'LIFTORBIT_PUBLIC_SITE_EDITOR_SMOKE_PASS');
 console.log('LIFTORBIT_INSTALL_ACCEPTANCE_REGRESSION_PASS');
}finally{srv.stop(true);await rm(sandbox,{recursive:true,force:true});}
