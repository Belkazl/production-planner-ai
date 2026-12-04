import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
const base="https://app.liftorbit.app";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
const context=await browser.newContext({viewport:{width:1900,height:1000}});
const page=await context.newPage();
const api=(path,method="GET",data)=>page.evaluate(async({path,method,data})=>{
 const init={method,cache:"no-store",credentials:"same-origin",headers:{accept:"application/json"}};
 if(data!==undefined){init.headers["content-type"]="application/json";init.body=JSON.stringify(data)}
 const r=await fetch(path,init);let body={};try{body=await r.json()}catch{}
 return {status:r.status,body};
},{path,method,data});
const order=["deadlines","duration","wait","idle","cycles"],posts=[],errors=[];
let realRun=false;
page.on("pageerror",error=>errors.push(String(error).slice(0,200)));
try{
 const first=await page.goto(base,{waitUntil:"domcontentloaded",timeout:60000});
 assert.equal(first.status(),200);
 // Preserve the established unauthenticated page title; progress applies only after login.
 assert.equal(await page.title(),"Sign in — LiftOrbit");
 const created=await api("/api/auth/register","POST",{email:"tab-progress-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Disposable tab progress QA"});
 assert.equal(created.status,200);
 const resource=(kind,id)=>({resource_type:kind,resource_ref:id,resource_refs:[id],match_mode:"specific",quantity:1});
 const machines=[
  {id:"E1",name:"QA throughput",kind:"pressing",capacity:40,capacity_unit:"m2",timing_profile:{timing_mode:"throughput",throughput_per_hour:600}},
  {id:"E2",name:"QA drying",kind:"drying",capacity:40,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:5}}
 ];
 const actualModel={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-12-02T08:00:00",
  equipment:machines,autoclaves:machines,
  orders:[81.25,62.5,47.25,95.75,112.5,84.25].map((q,i)=>({id:i?"QA"+(i+1):"QA",quantity:q,area:q,unit:"m2",technical_process_id:"TP",...(i<2?{ship_by:i?"2026-12-10T10:30":"2026-12-10T08:00"}:{})})),
  technical_processes:[{id:"TP",name:"Synthetic precision process",operations:[
   {id:"OP1",name:"Throughput",sequence:1,duration_min:1,resource_requirements:[resource("equipment","E1"),resource("employee","EMP")]},
   {id:"OP2",name:"Drying",sequence:2,duration_min:5,resource_requirements:[resource("equipment","E2"),resource("employee","EMP")]}
  ]}],employees:[{id:"EMP",name:"QA operator",role:"operator",shift:"day"}],
  shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},materials:[],setup_rules:[],constraints:[]};

 actualModel.orders[0].ship_by="2026-12-02T08:30";
 const id="tab-progress-"+randomUUID();
 const stored=await api("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Tab progress QA",model:actualModel,revision:1,optimizationPriorities:order}]),"prodplan.project.active.v2":id}});
 assert.equal(stored.status,200);
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_FIRST_PAINT_V1__?.phase==="ready"&&window.__PP_OPTIMIZER_DEPTH__?.installed&&window.__PP_STOP_DEBUG__?.()?.reconnecting===false&&typeof model==="object"&&model?.orders?.length===6,null,{timeout:45000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 await page.waitForFunction(()=>window.__PP_PRIORITY_ORDER_V1__?.mounted&&!window.__PP_PRIORITY_ORDER_V1__.locked(),null,{timeout:20000});
 assert.deepEqual(await page.locator("#ppPlanOverview .pp-plan-kpi-grid > .kpi").evaluateAll(els=>els.map(e=>e.dataset.ppPriorityKey)),order);
 const serverModel=await api("/api/model");assert.equal(serverModel.body.model?.orders?.length,6);
 // Only adjust the synthetic QA request budget. Do not intercept SSE, progress or any response.
 await page.route("**/api/plan",async route=>{
  if(route.request().method()!=="POST")return route.continue();
  const original=route.request().postDataJSON();assert.deepEqual(original.priority_order,order);
  const post={...original,generations:posts.length?300:30,population:12,seed:123};posts.push({generations:post.generations,population:post.population,priority_order:post.priority_order,continue:post.continue});
  await route.continue({postData:JSON.stringify(post)});
 });
 
 assert.equal(await page.title(),"LiftOrbit");
 // Mutation observer records browser tab title changes without polling the API.
 await page.evaluate(()=>{
  window.__qaTitles=[];
  const capture=()=>{const s=window.__PP_SSE_PROGRESS_V1__?.state;if(s)window.__qaTitles.push({title:document.title,active:s.active,complete:s.completed,percent:s.percent})};
  const observer=new MutationObserver(capture);
  observer.observe(document.querySelector("title"),{childList:true,subtree:true,characterData:true});
  capture();
 });
 await page.waitForFunction(()=>!document.getElementById("opt")?.disabled,null,{timeout:20000});
 realRun=true;
 await page.locator("#opt").click({timeout:15000,noWaitAfter:true});
 await page.waitForFunction(()=>{const s=window.__PP_SSE_PROGRESS_V1__?.state;return s?.active&&s.percent>0&&s.percent<100&&document.title===s.percent+"% — LiftOrbit"},null,{timeout:90000});
 console.log("TAB_PROGRESS_REAL_RUNNING_PASS",await page.title());
 const second=await context.newPage();
 await second.goto("about:blank");
 await second.bringToFront();
 console.log("TAB_PROGRESS_SECOND_TAB_OPENED");
 await page.waitForFunction(()=>{const s=window.__PP_SSE_PROGRESS_V1__?.state;return s?.completed&&s.percent===100&&document.title==="✓ 100% — LiftOrbit"},null,{timeout:210000,polling:250});
 await second.close();
 await page.bringToFront();
 const finished=await api("/api/plan-progress");
 assert.equal(finished.body.success,true);
 assert.equal(finished.body.result?.valid,true);
 realRun=false;
 const titles=await page.evaluate(()=>window.__qaTitles);
 assert(titles.some(x=>x.title==="0% — LiftOrbit"));
 assert(titles.some(x=>x.active&&x.percent>0&&x.percent<100&&x.title===x.percent+"% — LiftOrbit"));
 assert(titles.filter(x=>x.title.includes("100%")).every(x=>x.complete&&x.percent===100));
 console.log("TAB_PROGRESS_REAL_COMPLETE_PASS",JSON.stringify({samples:titles.length,final:await page.title()}));
 await page.waitForFunction(()=>!document.getElementById("opt")?.disabled,null,{timeout:20000});
 realRun=true;
 await page.locator("#opt").click({timeout:15000,noWaitAfter:true});
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__?.state.active&&/^\d+% — LiftOrbit$/.test(document.title),null,{timeout:30000});
 await page.locator("#ppStopOptimizer").waitFor({state:"visible",timeout:20000});
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__?.state.jobId!=null,null,{timeout:30000});
 await page.locator("#ppStopOptimizer").click({timeout:20000,noWaitAfter:true});
 await page.waitForFunction(()=>!window.__PP_SSE_PROGRESS_V1__?.state.active&&document.title==="LiftOrbit",null,{timeout:90000});
 realRun=false;
 assert.equal(posts.length,2);
 assert.deepEqual(errors,[]);
 console.log("TAB_PROGRESS_REAL_STOP_PASS");
}finally{
 if(realRun)try{await page.request.post(base+"/api/optimizer-stop",{data:{},timeout:15000})}catch{}
 try{await api("/api/auth/logout","POST",{})}catch{}
 await browser.close();
}
