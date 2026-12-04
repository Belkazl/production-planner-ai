import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import {client} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/lo-ga4-engagement-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.GA4_LIVE==="1";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({locale:"en-US",viewport:{width:1280,height:800}});
 const seen=[],unexpected=[],errors=[];
 page.on("pageerror",e=>errors.push(String(e.message)));
 if(!live){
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
 }
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});await page.bringToFront();
 const banner=page.locator("#lo-ga4-planner-consent");
 const settings=page.locator("#lo-ga4-planner-settings");
 await banner.waitFor({state:"visible",timeout:20000});
 const api=async(path,method="POST")=>page.evaluate(async({path,method})=>{await fetch(path,{method})},{path,method});
 if(!live){
  await page.waitForTimeout(1400);assert.equal(seen.length,0,"No analytics before consent");
  await api("/api/auth/register");
  assert(!seen.at(-1).headers["x-liftorbit-ga4-consent"]);
  await page.getByRole("button",{name:"Reject analytics",exact:true}).click();
  await banner.waitFor({state:"hidden"});
  await page.waitForTimeout(1400);assert(!seen.some(x=>x.headers["x-liftorbit-ga4-pageview"]));
  await page.reload();await settings.waitFor({state:"visible"});
  await page.waitForTimeout(200);assert(!(await banner.isVisible()));
  await settings.click();
 }
 const pv=page.waitForResponse(async r=>new URL(r.url()).pathname==="/api/auth/me"&&(await r.request().allHeaders())["x-liftorbit-ga4-pageview"]==="1",{timeout:20000});
 await page.getByRole("button",{name:/^(Accept analytics|Разрешить)$/}).click();
 const view=await pv,viewHeaders=await view.request().allHeaders();
 assert([200,401].includes(view.status()));
 assert.match(viewHeaders["x-liftorbit-ga4-consent"],/^v1:\d+\.\d+:\d+$/);
 const m=viewHeaders["x-liftorbit-ga4-engagement"].match(/^[a-f0-9-]{36}:(\d+)$/);
 assert(m&&Number(m[1])>=800,"Real foreground engagement time required");
 if(live){
  assert.equal(await page.locator("#regTab").isVisible(),true);
  await page.locator("#regTab").click();await page.locator("#companyWrap").waitFor({state:"visible"});
  await page.locator("#email").fill("ga4-engagement-qa-"+randomUUID()+"@liftorbit.invalid");
  await page.locator("#password").fill(randomBytes(27).toString("base64url"));
  await page.locator("#company").fill("Synthetic analytics acceptance QA");
  const response=page.waitForResponse(r=>r.url()===base+"/api/auth/register"&&r.request().method()==="POST",{timeout:30000});
  const navigation=page.waitForEvent("framenavigated",{predicate:f=>f===page.mainFrame(),timeout:45000});
  const [signup]=await Promise.all([response,navigation,page.locator("#go").click()]);
  assert.equal(signup.status(),200);
  const h=await signup.request().allHeaders();
  assert.match(h["x-liftorbit-ga4-consent"],/^v1:\d+\.\d+:\d+$/);
  assert.match(h["x-liftorbit-ga4-engagement"],/^[a-f0-9-]{36}:\d+$/);
  await page.waitForLoadState("domcontentloaded",{timeout:45000});
  await page.locator("#loginPanel").waitFor({state:"detached",timeout:30000});
  assert.equal((await page.context().request.get(base+"/api/auth/me")).status(),200);
  console.log("GA4_LIVE_SIGNUP_AND_ANALYTICS_HEADER_PASS");
 }else{
  await api("/api/auth/register");assert(seen.at(-1).headers["x-liftorbit-ga4-engagement"]);
  await api("/api/assistant");assert(!seen.at(-1).headers["x-liftorbit-ga4-consent"]);
  const save=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/db-storage");
  await page.locator("#pmCreate").click();await save;
  assert.match(seen.at(-1).headers["x-liftorbit-ga4-project"],/^[a-f0-9-]{36}:1$/);
  await api("/api/plan");assert(seen.at(-1).headers["x-liftorbit-ga4-consent"]);
  await api("/api/plan-progress?ppNoCache=1","GET");assert(seen.at(-1).headers["x-liftorbit-ga4-consent"]);
  await settings.click();await page.getByRole("button",{name:"Reject analytics",exact:true}).click();
  await api("/api/plan");assert(!seen.at(-1).headers["x-liftorbit-ga4-consent"]);
  assert.equal((await page.context().cookies()).length,0,"No analytics cookies set by planner");
  assert.equal(seen.filter(x=>x.headers["x-liftorbit-ga4-pageview"]).length,1);
  assert.equal(unexpected.length,0);
  assert.equal(errors.length,0);
  console.log("GA4_ENGAGEMENT_BROWSER_PASS");
 }
}finally{await browser.close()}
