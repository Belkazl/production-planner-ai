import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview} from "./patch.mjs";
import {svg} from "../shared-favicon-20261203/patch.mjs";

const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const live=process.env.PP_HEADER_SIDEBAR_SDK_LIVE==="1";
const base="https://app.liftorbit.app";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
const context=await browser.newContext({locale:"en-US",viewport:{width:1440,height:900}});
const page=await context.newPage();
const errors=[];
page.on("pageerror",e=>errors.push(String(e.message).slice(0,200)));
const api=(path,body)=>page.evaluate(async({path,body})=>{
 const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 return r.status;
},{path,body});
// Resolve the native navigation from its language metadata and visible labels.
async function nav(name){
 const entries=await page.locator(".top .nav > span").evaluateAll(items=>items.map((e,i)=>({
  i,text:e.textContent.trim(),en:e.dataset.ppEnLabel||"",ru:e.dataset.ppRuLabel||"",
  label:e.getAttribute("aria-label")||"",controls:e.getAttribute("aria-controls")||"",
  after:getComputedStyle(e,"::after").content,before:getComputedStyle(e,"::before").content,
  visible:!!e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden"
 })));
 const patterns={
  projects:/\bprojects?\b|проекты/i,
  planning:/\bplanning\b|планирование/i,
  documents:/\bdocuments?\b|документы/i
 };
 const selected=entries.filter(e=>e.visible&&[e.en,e.ru,e.label,e.controls,e.text,e.after,e.before].some(v=>patterns[name].test(v)||name==="documents"&&v==="ppDocumentsView"));
 assert.equal(selected.length,1,"Navigation "+name+": "+JSON.stringify(entries));
 return page.locator(".top .nav > span").nth(selected[0].i);
}
async function clickNav(name){
 const item=await nav(name);
 await item.click({timeout:15000});
 await item.evaluate(e=>new Promise((resolve,reject)=>{
  const deadline=performance.now()+10000;
  const check=()=>{
   if(e.hasAttribute("data-pp-sdk-current"))return resolve();
   if(performance.now()>deadline)return reject(Error("Navigation did not become active"));
   requestAnimationFrame(check);
  };
  check();
 }));
}
const ready=()=>page.waitForFunction(()=>window.__PP_FIRST_PAINT_V1__?.phase==="ready"&&window.__PP_HEADER_SIDEBAR_SDK_V1__&&window.__PP_LANGUAGE__?.installed,null,{timeout:45000});
async function check(label){
 const mark=page.locator(".top .pp-header-brand-mark");
 await mark.waitFor({state:"visible",timeout:15000});
 assert.equal(await mark.count(),1);
 await mark.evaluate(img=>img.decode());
 const geometry=await page.evaluate(()=>{
  const img=document.querySelector(".top .pp-header-brand-mark"),brand=img.parentElement,top=document.querySelector(".top");
  const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height}};
  const walker=document.createTreeWalker(brand,NodeFilter.SHOW_TEXT);let title=null,n;
  while(n=walker.nextNode()){
   const at=n.data.indexOf("LiftOrbit");
   if(at>=0){const r=document.createRange();r.setStart(n,at);r.setEnd(n,at+9);title=rect(r);break;}
  }
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
  const tabs=[...top.querySelectorAll(".nav>span")].filter(visible).map(rect);
  const account=document.getElementById("ppProtectedAccount");
  return {image:rect(img),title,brand:rect(brand),top:rect(top),tabs,account:account&&visible(account)?rect(account):null,src:img.getAttribute("src"),natural:img.naturalWidth,text:brand.textContent.trim(),active:top.querySelectorAll(".nav>[data-pp-sdk-current]").length};
 });
 const g=geometry;
 assert(g.title&&g.image.w===32&&g.image.h===32&&g.natural===64,JSON.stringify(g));
 assert.equal(g.src,"/favicon.svg?v=20261203");
 assert(g.image.right+4<=g.title.x,JSON.stringify(g));
 assert(g.image.y>=g.top.y-1&&g.image.bottom<=g.top.bottom+1,JSON.stringify(g));
 assert(g.text.includes("LiftOrbit")&&g.text.length>9,JSON.stringify(g));
 assert.equal(g.active,1);
 const overlaps=(a,b)=>a.x<b.right-2&&a.right>b.x+2&&a.y<b.bottom-2&&a.bottom>b.y+2;
 for(const t of g.tabs){
  assert(!overlaps(g.brand,t),"Brand/navigation overlap: "+JSON.stringify(g));
  if(g.account)assert(!overlaps(t,g.account),"Navigation/account overlap: "+JSON.stringify(g));
 }
 assert(!g.account||g.account.right<=g.top.right+2,JSON.stringify(g));
 assert.equal(await page.evaluate(()=>!!window.__PP_SSE_PROGRESS_V1__?.installed),true);
 assert.equal(await page.title(),"LiftOrbit");
 console.log("HEADER_BRAND_LAYOUT_PASS",label,JSON.stringify(g));
}
try{
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 assert.equal(await page.locator("#ppHeaderBrandMarkJs").count(),0,"Login unchanged");
 assert.equal(await api("/api/auth/register",{email:"header-brand-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(27).toString("base64url"),company:"Disposable header layout QA"}),200);
 const icon=await page.request.get(base+"/favicon.svg?v=20261203");
 assert.equal(icon.status(),200);
 assert.equal(await icon.text(),svg,"Use the established brand artwork");
 if(!live)await page.route(base+"/",async route=>{
  if(!route.request().isNavigationRequest())return route.continue();
  const response=await route.fetch(),html=await response.text();
  if(!html.includes("ppFirstPaintJs"))return route.fulfill({response});
  const out=patchPreview(html);
  assert.notEqual(out,html,"Candidate logo must be added to actual authenticated page");
  assert.equal(patchPreview(out),out);
  const headers={...response.headers()};
  delete headers["content-length"];delete headers["content-encoding"];delete headers["etag"];
  return route.fulfill({response,body:out,headers});
 });
 const id="prj_"+randomUUID();
 const resource=(kind,id)=>({resource_type:kind,resource_ref:id,resource_refs:[id],match_mode:"specific",quantity:1});
 const equipment=[{id:"E1",name:"QA machine",kind:"pressing",capacity:40,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:5}}];
 const model={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-12-04T08:00:00",equipment,autoclaves:equipment,orders:[{id:"QA1",quantity:80,area:80,unit:"m2",technical_process_id:"TP"}],employees:[{id:"EMP",name:"QA operator",shift:"day",role:"operator"}],materials:[],technical_processes:[{id:"TP",name:"QA process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:5,resource_requirements:[resource("equipment","E1"),resource("employee","EMP")]}]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[]};
 assert.equal(await api("/api/db-storage",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Logo QA",model,revision:1,messages:[]}]),"prodplan.project.active.v2":id}}),200);
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await ready();
 await page.waitForFunction(()=>typeof model==="object"&&model?.orders?.length===1,null,{timeout:45000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await clickNav("planning");
 await page.waitForFunction(()=>!document.body.classList.contains("projects-mode")&&document.getElementById("planView")?.getClientRects().length>0,null,{timeout:20000});
 await check("planning");
 assert.equal(await page.locator("#ppPlanOverview .pp-plan-kpi-grid > .kpi").count(),5);
 assert.equal(await page.locator("#chatInput").isVisible(),true);
 for(const key of ["production","orders","materials","equipment","employees","plan","analytics"]){
  const item=page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="'+key+'"]')});
  await item.click();
  await page.waitForFunction(key=>document.querySelector('.side .item.active [data-pp-solar-holder="'+key+'"]')!=null,key,{timeout:15000});
  assert.equal(await page.locator("#chatInput").isVisible(),true);
  await check(key);
 }
 await clickNav("projects");
 await page.waitForFunction(()=>document.body.classList.contains("projects-mode"));
 await check("projects");
 await clickNav("planning");
 await page.waitForFunction(()=>!document.body.classList.contains("projects-mode"));
 const documents=await nav("documents");
 if(await documents.isVisible()){
  await documents.click();
  await page.locator("#ppDocumentsView").waitFor({state:"visible"});
  await page.waitForFunction(()=>document.querySelector(".top .nav>[aria-controls=ppDocumentsView]")?.hasAttribute("data-pp-sdk-current"));
  await check("documents");
  await clickNav("planning");
  await page.locator("#ppDocumentsView").waitFor({state:"hidden"});
 }
 for(const width of [1280,1920,1120,1440]){
  await page.setViewportSize({width,height:900});
  await check(String(width));
 }
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await page.waitForFunction(()=>document.documentElement.lang==="ru");
 await check("RU");
 await page.locator("#ppLanguageSelect").selectOption("en");
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await ready();
 await check("reload");
 assert.deepEqual(errors,[]);
 if(!live)await page.unroute(base+"/");
 await api("/api/auth/logout",{});
 console.log(live?"HEADER_BRAND_LIVE_PASS":"HEADER_BRAND_CANDIDATE_PASS");
}finally{
 await browser.close();
}
