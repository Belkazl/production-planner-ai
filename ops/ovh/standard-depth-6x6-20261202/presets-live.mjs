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
 const created=await api("/api/auth/register","POST",{email:"three-depth-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Disposable three depth QA"});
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
 const id="three-depth-"+randomUUID();
 const stored=await api("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Three depth QA",model:actualModel,revision:1,optimizationPriorities:order}]),"prodplan.project.active.v2":id}});
 assert.equal(stored.status,200);
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_FIRST_PAINT_V1__?.phase==="ready"&&window.__PP_OPTIMIZER_DEPTH__?.installed&&window.__PP_STOP_DEBUG__?.()?.reconnecting===false&&typeof model==="object"&&model?.orders?.length===6,null,{timeout:45000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode"))){
  const tabs=page.locator(".top .nav > span");
  const i=await tabs.evaluateAll(es=>es.findIndex(e=>/planning|планирование/i.test([e.dataset.ppEnLabel,e.dataset.ppRuLabel,e.getAttribute("aria-label"),e.textContent].join(" "))));
  assert(i>=0);await tabs.nth(i).click();
 }
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 await page.waitForFunction(()=>window.__PP_PRIORITY_ORDER_V1__?.mounted&&!window.__PP_PRIORITY_ORDER_V1__.locked(),null,{timeout:20000});
 assert.deepEqual(await page.locator("#ppPlanOverview .pp-plan-kpi-grid > .kpi").evaluateAll(els=>els.map(e=>e.dataset.ppPriorityKey)),order);
 const serverModel=await api("/api/model");assert.equal(serverModel.body.model?.orders?.length,6);

 const select=page.locator("#ppOptimizerDepthSelect");
 assert.deepEqual(await select.locator("option").evaluateAll(es=>es.map(e=>e.value)),["quick","standard","thorough"]);
 assert.equal(await select.inputValue(),"standard");
 assert.equal(await page.locator(".pp-header-brand-mark").count(),1,"Preserve approved header logo");
 const configurations={quick:3,standard:6,thorough:12};
 for(const [mode,generations] of Object.entries(configurations)){
  const result=await page.evaluate(mode=>{
   const d=window.__PP_OPTIMIZER_DEPTH__;return {set:d.set(mode),config:d.get()};
  },mode);
  assert.equal(result.set,true);
  assert.equal(result.config.mode,mode);
  assert.equal(result.config.generations,generations);
  assert.equal(result.config.population,6);
  assert.equal(await select.inputValue(),mode);
 }
 assert.equal(await page.evaluate(()=>window.__PP_OPTIMIZER_DEPTH__.set("maximum")),true);
 assert.equal(await select.inputValue(),"thorough");
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_FIRST_PAINT_V1__?.phase==="ready"&&window.__PP_OPTIMIZER_DEPTH__?.get().mode==="thorough"&&typeof model==="object"&&model?.orders?.length===6,null,{timeout:45000});
 const language=page.locator("#ppLanguageSelect");
 await language.selectOption("ru");
 await page.waitForFunction(()=>document.getElementById("ppOptimizerDepthLabel")?.textContent==="Тщательность оптимизации");
 assert.deepEqual(await select.locator("option").allTextContents(),["Быстрая","Стандартная · рекомендуется","Тщательная"]);
 await language.selectOption("en");
 await page.waitForFunction(()=>document.getElementById("ppOptimizerDepthLabel")?.textContent==="Optimization depth");
 assert.deepEqual(await select.locator("option").allTextContents(),["Quick","Standard · recommended","Thorough"]);
 assert.equal(await page.title(),"LiftOrbit");
 console.log("THREE_DEPTH_LIVE_OPTIONS_AND_PERSISTENCE_PASS");
 // Verify one actual Thorough run with the unmodified native payload.
 // All three payload configurations are exercised by the pre-install test.
 page.on("request",r=>{
  if(new URL(r.url()).pathname==="/api/plan"&&r.method()==="POST"){
   const post=r.postDataJSON();posts.push({generations:post.generations,population:post.population,continue:post.continue});
  }
 });
 await page.waitForFunction(()=>!document.getElementById("opt")?.disabled,null,{timeout:25000});
 realRun=true;
 await page.locator("#opt").click({timeout:15000,noWaitAfter:true});
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__?.state.active&&document.title.includes("%"),null,{timeout:90000});
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__?.state.completed&&document.title==="✓ 100% — LiftOrbit",null,{timeout:210000,polling:250});
 const final=await api("/api/plan-progress");
 assert.equal(final.body.success,true);
 assert.equal(final.body.result?.valid,true);
 assert.equal(posts.length,1);
 assert.equal(posts[0].generations,12);
 assert.equal(posts[0].population,6);
 realRun=false;
 assert.deepEqual(errors,[]);
 console.log("THREE_DEPTH_LIVE_THOROUGH_12X6_PASS",JSON.stringify(posts));
}finally{
 if(realRun)try{await page.request.post(base+"/api/optimizer-stop",{data:{},timeout:15000})}catch{}
 try{await api("/api/auth/logout","POST",{})}catch{}
 await browser.close();
}
