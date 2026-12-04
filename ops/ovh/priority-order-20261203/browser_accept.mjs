import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";

const base="https://app.liftorbit.app";

const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox"]});
const page=await browser.newPage({viewport:{width:1900,height:1000}});
const errors=[],posts=[];
let realRun=false;
page.on("request",r=>{if(new URL(r.url()).pathname==="/api/plan"&&r.method()==="POST"){try{const p=r.postDataJSON();posts.push({priority_order:p.priority_order,continue:p.continue,generations:p.generations,population:p.population})}catch{}}});
page.on("pageerror",error=>errors.push(String(error).slice(0,250)));
const api=(path,method="GET",data)=>page.evaluate(async({path,method,data})=>{
 const init={method,cache:"no-store",credentials:"same-origin",headers:{accept:"application/json"}};
 if(data!==undefined){init.headers["content-type"]="application/json";init.body=JSON.stringify(data)}
 const r=await fetch(path,init);let body={};try{body=await r.json()}catch{}
 return {status:r.status,body};
},{path,method,data});
const ids=Array.from({length:12},(_,i)=>"QA"+(2601+i));
const model={
 start:"2026-10-05T08:00:00",finish:"2026-10-08T20:00:00",
 equipment:Array.from({length:14},(_,i)=>({id:"QA_EQ"+i,name:"QA machine "+i,kind:"pressing"})),
 autoclaves:Array.from({length:14},(_,i)=>({id:"QA_EQ"+i,name:"QA machine "+i,kind:"pressing",capacity:600})),
 employees:Array.from({length:5},(_,i)=>({id:"QA_EMP"+i,name:"QA employee "+i,role:"operator",shift:"day"})),
 orders:ids.map((id,i)=>({id,technical_process_id:"QA_TP",quantity:80,unit:"m2",...(i<2?{ship_by:"2026-10-07T08:00:00"}:{})})),
 technical_processes:[{id:"QA_TP",name:"QA production"}],materials:[{id:"QA_MAT",name:"QA material",unit:"kg",initial_stock:1000,deliveries:[{at:"2026-10-05T12:00:00",quantity:500}]}]
};
function makePlan(duration=2880){
 const operations=Array.from({length:84},(_,i)=>({
  order:ids[i%12],start_min:i*30+0.27945,end_min:i*30+25.27945,is_setup:i<8,
  operation_name:i<8?"Setup: Press format":"Pressing",
  equipment_ids:["QA_EQ"+(i%14)],employee_ids:["QA_EMP"+(i%5)],
  phase:i<8?"setup":"process",resources:[{resource_type:"material",id:"QA_MAT",name:"QA material",quantity:5}]
 }));
 return {valid:true,ok:true,partial:false,_revision:7,
  duration_minutes:duration,batch_count:118,operator_wait_minutes:413124,
  machine_idle_minutes:16859,start:model.start,finish:model.finish,
  operations,generic_operations:operations,batches:[]};
}

try{
 const first=await page.goto(base,{waitUntil:"domcontentloaded",timeout:60000});
 assert.equal(first.status(),200);
 const created=await api("/api/auth/register","POST",{
  email:"plan-overview-qa-"+randomUUID().replaceAll("-","")+"@liftorbit.invalid",
  password:randomBytes(25).toString("base64url"),company:"Disposable plan overview QA"
 });
 assert.equal(created.status,200);
 const id="prj_gantt_"+randomUUID().replaceAll("-","").slice(0,12),plan=makePlan();
 const stored=await api("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Gantt style test",model,revision:7,lastPlan:plan}]),"prodplan.project.active.v2":id}});
 assert.equal(stored.status,200);
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>document.getElementById("ppGanttOpenAiSdkStyle")&&window.__PP_UNIFIED_GANTT_V2__?.installed&&window.__PP_GANTT_TOOL_V2_INSTALLED__&&window.__PP_SECONDARY_GANTTS_V3__?.installed&&typeof model==="object"&&model?.orders?.length===12,null,{timeout:35000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 await page.evaluate(({fixture,plan})=>{
  model=fixture;modelReady=true;
  window.__ppTabPlan=plan;window.__ppGenericPlan=plan;window.__ppOptimizerCommittedPlan=plan;
  renderPlan(plan);
 },{fixture:model,plan});
 const tabs=page.locator("#planView .tabs > div");assert.equal(await tabs.count(),6);



 const grid=page.locator("#ppPlanOverview .pp-plan-kpi-grid");
 const ready=async()=>{
  await page.waitForFunction(()=>window.__PP_PRIORITY_ORDER_V1__?.mounted&&window.__PP_PRIORITY_ORDER_V1__.legacySelectorHidden,null,{timeout:20000});
 };
 await ready();
 const keys=()=>grid.locator(":scope > .kpi").evaluateAll(els=>els.map(e=>e.dataset.ppPriorityKey));
 const original=["deadlines","duration","cycles","wait","idle"];
 assert.deepEqual(await keys(),original);
 const modelBefore=await page.evaluate(()=>JSON.parse(localStorage.getItem("prodplan.projects.v2"))[0].model);
 // Exercise keyboard and real pointer-based drag (not direct mutation).
 await grid.locator('[data-pp-priority-key="deadlines"] .pp-priority-handle').press("ArrowRight");
 assert.deepEqual(await keys(),["duration","deadlines","cycles","wait","idle"]);
 const handle=grid.locator('[data-pp-priority-key="idle"] .pp-priority-handle');
 const target=grid.locator('[data-pp-priority-key="duration"]');
 await handle.dragTo(target,{targetPosition:{x:3,y:20}});
 const next=["idle","duration","deadlines","cycles","wait"];
 await page.waitForFunction(order=>JSON.stringify([...document.querySelectorAll("#ppPlanOverview .pp-plan-kpi-grid > .kpi")].map(e=>e.dataset.ppPriorityKey))===JSON.stringify(order),next,{timeout:12000});
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem("prodplan.projects.v2"))[0]);
 assert.deepEqual(saved.optimizationPriorities,next);
 assert.deepEqual(saved.model,modelBefore);
 assert.equal(saved.revision,7);
 // Existing account storage sync must persist the actual preference.
 await page.waitForFunction(async({id,order})=>{
  try{
   const r=await fetch("/api/db-storage",{cache:"no-store"});
   const data=await r.json();let rows=data.storage?.["prodplan.projects.v2"];
   if(typeof rows==="string")rows=JSON.parse(rows);
   return JSON.stringify(rows?.find(p=>p.id===id)?.optimizationPriorities)===JSON.stringify(order);
  }catch{return false}
 },{id,order:next},{timeout:20000,polling:500});
 // Reopen the same account/project and verify its persisted rank.
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await ready();
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 assert.deepEqual(await keys(),next);
 const visible=await page.evaluate(()=>{
  const objective=document.querySelector("#planView .pp-priority-old-objective");
  const controls=document.querySelectorAll("#planView .toolbar select");
  return {oldHidden:objective&&getComputedStyle(objective).display==="none",visibleDepth:[...controls].some(el=>el.id==="ppOptimizerDepth"||[...el.options].some(o=>o.value==="standard"))};
 });
 assert(visible.oldHidden&&visible.visibleDepth,JSON.stringify(visible));
 console.log("PP_PRIORITY_DRAG_AND_ACCOUNT_PERSIST_PASS",JSON.stringify(next));
 // Exercise a real isolated worker via the native browser start button.
 // This valid fixture matches the independently successful real-worker test.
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
 const runId="prj_priority_live_"+randomUUID().replaceAll("-","").slice(0,12);
 const store=await page.evaluate(async({runId,actualModel,next})=>{
  const rows=JSON.stringify([{id:runId,name:"Priority real browser QA",model:actualModel,revision:1,optimizationPriorities:next}]);
  localStorage.setItem("prodplan.projects.v2",rows);localStorage.setItem("prodplan.project.active.v2",runId);
  const r=await fetch("/api/db-storage",{method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({storage:{"prodplan.projects.v2":rows,"prodplan.project.active.v2":runId}})});
  return r.status;
 },{runId,actualModel,next});
 assert.equal(store,200);
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_OPTIMIZER_DEPTH__?.installed&&
  window.__PP_STOP_DEBUG__?.()?.reconnecting===false&&typeof model==="object"&&model?.orders?.length===6,null,{timeout:45000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 await ready();
 assert.deepEqual(await keys(),next);
 const serverModel=await api("/api/model");
 assert.equal(serverModel.status,200);assert.equal(serverModel.body.model?.orders?.length,6);
 const idle=await api("/api/plan-progress");
 assert.equal(idle.status,200);assert.equal(idle.body.running,false);
 await page.waitForFunction(()=>!window.__PP_PRIORITY_ORDER_V1__.locked(),null,{timeout:20000});
 assert.equal(await page.evaluate(()=>window.__PP_OPTIMIZER_DEPTH__.set("quick")),true);
 const gate=await page.evaluate(()=>({disabled:document.getElementById("opt").disabled,ready:typeof modelReady!=="undefined"&&modelReady,
  running:window.__PP_STOP_DEBUG__?.()?.running}));
 // No fake optimizer events or fake terminal results: wait for the real
 // ready state, then use the same user-facing button as production.
 console.log("PP_PRIORITY_NATIVE_RUN_GATE",JSON.stringify(gate));
 await page.waitForFunction(()=>!document.getElementById("opt")?.disabled,null,{timeout:20000});
 const posted=page.waitForRequest(r=>new URL(r.url()).pathname==="/api/plan"&&r.method()==="POST",{timeout:30000});
 await page.locator("#opt").click({timeout:15000,noWaitAfter:true});
 realRun=true;
 const request=await posted;
 assert.deepEqual(request.postDataJSON().priority_order,next,"real native POST must carry the ordered metrics");
 await page.waitForFunction(()=>{const h=[...document.querySelectorAll(".pp-priority-handle")];return h.length===5&&h.every(e=>e.disabled&&!e.draggable)},null,{timeout:15000});
 assert.equal(await page.evaluate(()=>window.__PP_PRIORITY_ORDER_V1__.set(["deadlines","duration","cycles","wait","idle"])),false);
 assert.deepEqual(await keys(),next);
 console.log("PP_PRIORITY_REAL_BROWSER_LOCK_PASS",JSON.stringify(posts));
 // Independent authenticated HTTP readback: does not alter the page's SSE
 // transport or fake a completion event.
 let completed=null;
 for(let i=0;i<180;i++){
  const response=await page.request.get(base+"/api/plan-progress",{timeout:15000});
  assert.equal(response.status(),200);
  const p=await response.json();
  if(!p.running&&p.success){completed=p.result;realRun=false;break}
  if(!p.running&&["failed","cancelled","interrupted","timed_out","stale","invalid"].includes(p.phase))
   throw Error("Real browser optimizer failed: "+p.phase+" "+String(p.error||"").slice(0,160));
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 assert(completed?.valid===true&&completed.operations?.length,"real browser run must complete");
 assert.deepEqual(completed.optimization_priorities,next);
 await page.waitForFunction(()=>{
  const h=[...document.querySelectorAll(".pp-priority-handle")];
  return h.length===5&&h.every(e=>!e.disabled&&e.draggable);
 },null,{timeout:45000});
 assert.deepEqual(await keys(),next);
 console.log("PP_PRIORITY_REAL_BROWSER_TERMINAL_UNLOCK_PASS",JSON.stringify({priorities:completed.optimization_priorities,metrics:completed.duration_minutes}));
 assert.equal(await grid.locator(":scope > .kpi").count(),5);
 assert.deepEqual(errors,[]);
 console.log("PP_PRIORITY_DRAG_KEYBOARD_PERSIST_RELOAD_LOCK_PASS",JSON.stringify(next));
}catch(error){
 console.log("PP_PRIORITY_BROWSER_FAILURE",String(error?.stack||error).slice(0,1400));
 try{
  console.log("PP_PRIORITY_BROWSER_DIAGNOSTICS",JSON.stringify(await page.evaluate(()=>({
   mounted:window.__PP_PRIORITY_ORDER_V1__?.mounted,locked:window.__PP_PRIORITY_ORDER_V1__?.locked?.(),
   stop:window.__PP_STOP_DEBUG__?.(),sse:window.__PP_SSE_PROGRESS_V1__?.state,
   inFlight:!!window.__ppOptimizationInFlight,busy:typeof busy!=="undefined"?!!busy:null,
   reset:!!window.__ppFreshRestartPending,stopPending:!!window.__ppStopRequestPending,
   controls:[...document.querySelectorAll(".pp-priority-handle")].map(e=>({disabled:e.disabled,draggable:e.draggable})),
   opt:document.getElementById("opt")?.textContent?.slice(0,100),validator:document.getElementById("validator")?.textContent?.slice(0,200)
  }))));
 }catch{}
 throw error;
}finally{
 if(realRun)try{await page.request.post(base+"/api/optimizer-stop",{data:{},timeout:15000})}catch{}
 await browser.close()
}
