import assert from "node:assert/strict";
import {files,links,svg,patchHead,patchApp,patchLanding} from "./patch.mjs";
const html='<!doctype html><html><head><title>LiftOrbit</title><link rel="stylesheet" href="/site.css"><link rel="shortcut icon" href="/old.ico"></head><body>unchanged</body></html>';
const csp="default-src 'none'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'";
const orig='async function ppAuthenticatedHandler(req){if(new URL(req.url).pathname.startsWith("/api/"))return Response.json({error:"authentication_required"},{status:401});return new Response('+JSON.stringify(html)+',{headers:{"content-type":"text/html","content-security-policy":'+JSON.stringify(csp)+'}})}';
const appSource=patchApp(orig);
assert.equal(patchApp(appSource),appSource);
const handler=new Function(appSource+"\nreturn ppAuthenticatedHandler;")();
const request=(path,method="GET")=>new Request("https://app.liftorbit.app"+path,{method});
for(const [path,f] of Object.entries(files)){
 const res=await handler(request(path+"?v=20261203"));assert.equal(res.status,200);assert.equal(res.headers.get("content-type"),f.type);
 const body=Buffer.from(await res.arrayBuffer());assert.equal(body.toString("base64"),f.base64);
 if(f.type==="image/png"){assert.equal(body.readUInt32BE(0),0x89504e47);assert.equal(body.readUInt32BE(16),path.includes("apple")?180:64);assert.equal(body.readUInt32BE(20),body.readUInt32BE(16))}
 if(path.endsWith(".ico")){assert.equal(body.readUInt16LE(2),1);assert.equal(body.readUInt16LE(4),4);assert.deepEqual([0,1,2,3].map(i=>body[6+i*16]),[16,32,48,64]);for(let i=0;i<4;i++){const p=6+i*16;assert.equal(body.readUInt32BE(body.readUInt32LE(p+12)),0x89504e47)}}
 assert.equal((await handler(request(path,"HEAD"))).status,200);
 assert.equal((await handler(request(path,"POST"))).status,405);
}
const p=await handler(request("/"));const out=await p.text();assert.ok(out.includes(links));assert.ok(out.includes('href="/site.css"'));assert.ok(!out.includes("/old.ico"));assert.ok(out.includes("<body>unchanged</body>"));
assert.equal(p.headers.get("content-security-policy"),csp+"; img-src 'self'");
assert.equal((await handler(request("/api/auth/me"))).status,401);
assert.equal((await handler(request("/api/db-storage"))).status,401);
assert.equal(patchHead(out,links),out);
const landingSource=patchLanding('const app=Bun.serve({\n async fetch(req){\n  const locked=req.headers.get("x-liftorbit-country")==="SI";\n  return new Response('+JSON.stringify(html)+'.replace("unchanged",locked?"Private preview":"Public site"),{headers:{"content-type":"text/html",...(locked?{"x-robots-tag":"noindex"}:{}),"content-security-policy":'+JSON.stringify(csp)+'}});\n },error(error){throw error}});');
assert.equal(patchLanding(landingSource),landingSource);
const landing=new Function("Bun",landingSource+"\nreturn app.fetch;")({serve:c=>c});
for(const country of ["US","SI"]){
 const get=path=>landing(new Request("https://liftorbit.app"+path,{headers:{"x-liftorbit-country":country}}));
 const r=await get("/");const body=await r.text();assert.ok(body.includes(links));assert.equal(body.includes("Private preview"),country==="SI");assert.equal(r.headers.get("x-robots-tag"),country==="SI"?"noindex":null);
 const i=await get("/favicon.svg");assert.equal(i.status,200);assert.equal(await i.text(),svg);
}
console.log("SHARED_FAVICON_UNIT_PASS: SVG ICO PNG, HTML links, cache, CSP, account and geo guards preserved");
