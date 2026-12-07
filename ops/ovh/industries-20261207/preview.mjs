import http from 'node:http';
import {registerIndustries} from './install-industries.mjs';
const m=new Map([
 ['/',{type:'text/html',body:'<html lang="en"><title>LiftOrbit preview</title><a href="/resources/">Resources</a></html>'}],
 ['/resources/',{type:'text/html',body:'<p>Resources fixture</p>'}],
 ['/sitemap.xml',{type:'application/xml',body:'<urlset><url><loc>https://liftorbit.app/resources/</loc></url></urlset>'}]
]);
await registerIndustries({memory:m,publicPaths:new Set(['/','/resources/']),policies:new Map(),contentHashes:new Map(),csp:()=>"default-src 'self'"});
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://127.0.0.1').pathname, r=m.get(p);
 res.writeHead(r?200:404,{'Content-Type':r?.type||'text/plain','Content-Security-Policy':"default-src 'self'"}).end(req.method==='HEAD'?'':r?.body||'Not found');
});
server.listen(Number(process.env.PORT||8723),'127.0.0.1');
