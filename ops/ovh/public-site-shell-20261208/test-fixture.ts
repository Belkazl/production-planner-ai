import { readFile } from "node:fs/promises";
import { join } from "node:path";
const dir=process.env.LO_FIXTURE!;
const growth=await import(join(dir,"growth.mjs"));
const conversion=await import(join(dir,"public-preview.mjs"));
const patched=await readFile(join(dir,"patched.js"),"utf8");
const mod=await import("data:text/javascript;base64,"+Buffer.from(patched+"\nexport {loPublicSiteShell};").toString("base64"));
const read=f=>readFile(join(dir,f),"utf8");
const home=conversion.enhanceConversionHome(growth.enhanceHome(await read("index.html")))
  .replace('<div class="container footer-bottom">','<div class="container footer-bottom"><button id="lo-ga4-settings">Cookie settings</button>')
  .replace("</body>",'<script id="lo-ga4-script" src="/test-cookie.js"></script><div hidden id="fixture-cookie-panel">Analytics settings</div></body>');
const routes=new Map(Array.from(growth.growthRoutes,([p,r])=>[p,{...r,body:r.type.startsWith("text/html")?conversion.enhanceResource(r.body,p):r.body}]));
for(const [p,r] of conversion.conversionRoutes)routes.set(p,r);
routes.set("/",{type:"text/html; charset=utf-8",body:home});
for(const [p,f] of [["/industries/","index.html"],["/industries/coffee-roasting/","coffee-roasting.html"],["/industries/cabinet-shop-scheduling/","coffee-roasting.html"],["/industries/industry.css","industry.css"]]){
  routes.set(p,{body:await read("industries/"+f),type:f.endsWith(".css")?"text/css":"text/html; charset=utf-8"});
}
for(const [f,type] of [["site.css","text/css"],["site.js","application/javascript"],["favicon.svg","image/svg+xml"]])
  routes.set("/"+f,{body:await read(f),type});
routes.set("/test-cookie.js",{type:"application/javascript",body:'document.querySelector("#lo-ga4-settings").onclick=()=>{document.querySelector("#fixture-cookie-panel").hidden=false}'});
const badge='<a data-liftorbit-uneed="1" href="https://www.uneed.best/tool/liftorbit"><img src="https://www.uneed.best/EMBED3.png" alt="Launching Soon on Uneed" style="width:172px"></a><a data-liftorbit-apprater="1" href="https://apprater.net"><img src="https://apprater.net/badge.svg" alt="AppRater" style="width:204px"></a>';
const settings='<button id="lo-ga4-settings">Cookie settings</button>';
const policies="default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; object-src 'none'";
const srv=Bun.serve({port:0,hostname:"127.0.0.1",async fetch(req){
 const {pathname}=new URL(req.url);
 if(pathname==="/go/planner")return new Response(null,{status:302,headers:{location:"https://app.liftorbit.app/"}});
 const r=routes.get(pathname);
 if(!r)return new Response("Not Found",{status:404});
 const geo=req.headers.get("x-liftorbit-country");
 const locked=r.type.startsWith("text/html") && geo==="SI";
 const body=locked?'<html><head><title>LiftOrbit — Private preview</title></head><body><main>This is a private preview.</main><form action="/_preview/unlock"></form></body></html>':r.body;
 return mod.loPublicSiteShell(req,new Response(req.method==="HEAD"?null:body,{headers:{
  "content-type":r.type,"content-security-policy":policies,...(locked?{"x-robots-tag":"noindex, nofollow"}:{})}}),new Set(routes.keys()),badge,settings);
}});
console.log(srv.url.href);
