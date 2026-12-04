import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {client} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/lo-ga4-planner-test/node_modules/playwright-core");
const base="https://app.liftorbit.app";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 const seen=[],unexpected=[],errors=[];
 page.on("pageerror",e=>errors.push(String(e.message)));
 await page.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==base){unexpected.push(u.origin);return route.abort()}
  if(u.pathname==="/"){
   const html='<html lang="en"><head><script>'+client+'</script></head><body><aside class="side"></aside><button id="pmCreate">Create project</button><script>document.getElementById("pmCreate").onclick=()=>fetch("/api/db-storage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({storage:{"prodplan.projects.v2":JSON.stringify([{id:"synthetic"}])}})})</script></body></html>';
   return route.fulfill({contentType:"text/html",body:html,headers:{"content-security-policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'"}});
  }
  seen.push({path:u.pathname,headers:req.headers()});
  return route.fulfill({contentType:"application/json",body:JSON.stringify({ok:true})});
 });
 await page.goto(base+"/");
 const banner=page.locator("#lo-ga4-planner-consent");
 const settings=page.locator("#lo-ga4-planner-settings");
 await banner.waitFor({state:"visible"});
 const api=async(path,method="POST")=>page.evaluate(async({path,method})=>{await fetch(path,{method})},{path,method});
 await api("/api/auth/register");
 assert(!seen.at(-1).headers["x-liftorbit-ga4-consent"]);
 await page.getByRole("button",{name:"Reject analytics",exact:true}).click();
 await banner.waitFor({state:"hidden"});
 await api("/api/auth/register");assert(!seen.at(-1).headers["x-liftorbit-ga4-consent"]);
 await page.reload();await settings.waitFor({state:"visible"});
 await page.waitForTimeout(300);assert(!(await banner.isVisible()));
 await settings.click();
 await page.getByRole("button",{name:"Accept analytics",exact:true}).click();
 await api("/api/auth/register");assert.match(seen.at(-1).headers["x-liftorbit-ga4-consent"],/^v1:\d+\.\d+:\d+$/);
 await api("/api/assistant");assert(!seen.at(-1).headers["x-liftorbit-ga4-consent"]);
 const save=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/db-storage");
 await page.locator("#pmCreate").click();await save;
 assert.match(seen.at(-1).headers["x-liftorbit-ga4-project"],/^[a-f0-9-]{36}:1$/);
 await api("/api/plan");assert(seen.at(-1).headers["x-liftorbit-ga4-consent"]);
 await api("/api/plan-progress?ppNoCache=1","GET");assert(seen.at(-1).headers["x-liftorbit-ga4-consent"]);
 await settings.click();await page.getByRole("button",{name:"Reject analytics",exact:true}).click();
 await api("/api/plan");assert(!seen.at(-1).headers["x-liftorbit-ga4-consent"]);
 assert.equal((await page.context().cookies()).length,0,"Planner analytics must never set cookies");
 assert.equal(unexpected.length,0);assert.equal(errors.length,0);
 console.log("GA4_PLANNER_BROWSER_CONSENT_PASS");
}finally{await browser.close()}
