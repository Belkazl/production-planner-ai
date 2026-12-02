import {chromium} from "playwright-core";
import {writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {patchPreview,patchSource} from "./patch.mjs";
const installed=process.env.PP_FRESH_RESET_TRANSPORT_LIVE==="1";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const browser=await chromium.launch({headless:true,channel:"chrome",
 args:["--no-sandbox","--disable-dev-shm-usage"]});
const page=await browser.newPage({viewport:{width:1700,height:950}});
const errors=[],posts=[],responses=[];
page.on("pageerror",e=>errors.push(String(e).slice(0,280)));
page.on("request",req=>{
 try{
  if(new URL(req.url()).pathname!=="/api/plan"||req.method()!=="POST")return;
  const p=req.postDataJSON()||{};
  posts.push({continue:p.continue??null,continue_run:p.continue_run??null,
   hasResume:!!p.resume_plan,
   depth:p.optimization_depth??p.depth??null,
   first:Date.now()});
 }catch(e){errors.push("REQUEST_DIAG_"+String(e).slice(0,90))}
});
page.on("response",r=>{
 try{if(["/api/optimizer-reset","/api/plan"].includes(new URL(r.url()).pathname))
  responses.push({path:new URL(r.url()).pathname,status:r.status()})}catch{}
});
try{
 const base="https://app.liftorbit.app";
 const first=await page.goto(base,{waitUntil:"domcontentloaded",timeout:45000});
 assert.equal(first.status(),200);
 const email="fresh-baseline-"+randomUUID().replaceAll("-","")+"@liftorbit.invalid";
 const password=randomBytes(30).toString("base64url");
 const status=await page.evaluate(async ({email,password})=>{
  const r=await fetch("/api/auth/register",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({email,password,company:"Disposable fresh-baseline QA"})
  });
  return r.status;
 },{email,password});
 assert.equal(status,200,"Disposable test account registration");
 const resource=(kind,id)=>({resource_type:kind,resource_ref:id,
  resource_refs:[id],match_mode:"specific",quantity:1});
 const kinds=["pressing","pressing","drying","drying","glazing","glazing",
  "decoration","decoration","firing","firing","firing","sorting","packaging","packaging"];
 const equipment=kinds.map((kind,i)=>({id:"EQ-"+i,name:"Equipment "+i,
  kind,capacity:110,capacity_unit:"m2"}));
 const employees=Array.from({length:6},(_,i)=>({
  id:"EMP-"+i,name:"Operator "+i,shift:"day"}));
 const operationEquipment=[0,2,4,6,8,11,12];
 const ids=["2601","2602","2604","2605","2606","2610"];
 const oldOp={operation_id:"OLD-COMMITTED",order:"2601",equipment_ids:["EQ-0"],
  employee_ids:["EMP-0"],start_min:0,end_min:55};
 const oldPlan={ok:true,valid:true,partial:false,_revision:10,
  operations:[oldOp],generic_operations:[oldOp],
  duration_minutes:1,batch_count:1,operator_wait_minutes:0,machine_idle_minutes:0};
 const model={
  scheduler_mode:"resource",start:"2026-11-17T08:00:00",
  equipment,employees,shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},
  orders:ids.map((id,i)=>({id,quantity:[35,40,25,45,30,38][i],
   unit:"m2",technical_process_id:"PROC",parameters:{color:String(i%4)}})),
  technical_processes:[{id:"PROC",name:"Seven ceramic stages",operations:
   Array.from({length:7},(_,i)=>({id:"STEP-"+i,name:kinds[operationEquipment[i]],
    sequence:i+1,duration_min:10,
    resource_requirements:[resource("equipment","EQ-"+operationEquipment[i]),
      resource("employee","EMP-"+(i%6))]}))}],
  materials:Array.from({length:6},(_,i)=>({
   id:"MAT-"+i,name:"Material "+i,unit:"kg",stock:1e9,initial_stock:1e9})),
  setup_rules:[{id:"COLOR",equipment_ref:"*",setup_parameter:"color",
   from_state:"*",to_state:"*",duration_min:10,employee_count:0}]
 };
 const project="qa-fresh-reset-"+randomUUID().replaceAll("-","");
 const projects=JSON.stringify([{id:project,name:"Fresh baseline isolated QA",
  model,revision:10,lastPlan:oldPlan}]);
 const sentinel='[{"id":"SAVED-PLAN-NEVER-DELETE","label":"Saved plan","duration_minutes":12}]';
 await page.evaluate(({project,projects,sentinel})=>{
  localStorage.setItem("prodplan.projects.v2",projects);
  localStorage.setItem("prodplan.project.active.v2",project);
  localStorage.setItem("prodplan.saved.plans.v2",sentinel);
  localStorage.setItem("pp.kpi.first-best.v1."+project,JSON.stringify({
   projectId:project,revision:10,compare:true,
   metrics:{duration:999999,cycles:1,wait:11,idle:22}
  }));
 },{project,projects,sentinel});
 const db=await page.evaluate(async ({projects,project})=>{
  const r=await fetch("/api/db-storage",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({storage:{"prodplan.projects.v2":projects,
    "prodplan.project.active.v2":project}})
  });
  return r.status;
 },{project,projects});
 assert.equal(db,200,"Store disposable project");
 if(!installed)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),html=await response.text();
  const match=html.match(/<script\b[^>]*id=["']pp-restart-optimizer-ui["'][^>]*>([\s\S]*?)<\/script\s*>/i);
  assert(match,"Authenticated reset runtime script missing");
  const source=patchSource(match[1]);
  assert(source.includes("PP_FRESH_RESET_TRANSPORT_V1"));
  const temp=mkdtempSync(join(tmpdir(),"fresh-reset-qa-"));
  try{
   const runtime=join(temp,"restart-optimizer-ui.js");writeFileSync(runtime,source);
   const child=spawnSync(process.execPath,["ops/ovh/restart-optimizer-response-recovery-20261202/unit.cjs",runtime],{stdio:"inherit",timeout:60000});
   if(child.status!==0){const start=source.indexOf("function resetVisiblePlan(){"),end=source.indexOf("window.__PP_FRESH_OPTIMIZER_DEBUG__",start);console.log("CURRENT_RESET_UI_DIAG",source.slice(start,end).slice(0,12500))}
   assert.equal(child.status,0,"Isolated reset transport and state tests failed");
  }finally{rmSync(temp,{recursive:true,force:true})}
  const out=patchPreview(html);assert.notEqual(out,html);assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await page.reload({waitUntil:"domcontentloaded",timeout:90000});
 await page.waitForFunction(()=>window.__PP_FRESH_RESET_TRANSPORT_V1__ &&
  document.getElementById("ppOptimizerStartOver") &&
  window.__PP_OPTIMIZER_DEPTH__?.installed===true&&typeof model==="object"&&model?.orders?.length===6&&!!localStorage.getItem("prodplan.project.active.v2"),null,{timeout:45000});
 await page.waitForFunction(()=>window.__PP_STOP_DEBUG__?.().reconnecting===false,
  null,{timeout:45000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 const before=await page.evaluate(({sentinel})=>{
  // Account bootstrap hydrates localStorage from its server copy on reload;
  // install the untouched-saved-plan sentinel after that bootstrap.
  localStorage.setItem("prodplan.saved.plans.v2",sentinel);
  try{window.__PP_OPTIMIZER_DEPTH__?.set("quick")}catch(_){}
  window.__freshQa={cleared:null};
  window.addEventListener("pp:fresh-gantt-cleared",()=>{
   window.__freshQa.cleared={
    bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length,
    project:localStorage.getItem("prodplan.projects.v2"),
    saved:localStorage.getItem("prodplan.saved.plans.v2"),
    oldBaseline:window.__ppFreshDisplayBaseline,
    reference:window.__ppFreshReferencePlan,
    committed:window.__ppOptimizerCommittedPlan,
    pending:window.__ppFreshRestartPending,
    mode:window.__ppFreshRestartMode
   };
  });
  if(typeof window.renderPlan==="function")window.renderPlan(
   JSON.parse(localStorage.getItem("prodplan.projects.v2"))[0].lastPlan);
  const stage=document.getElementById("ppGanttToolV2");
  let seededOldBar=false;
  // The synthetic previous plan may be rejected by the strict native
  // validator. Model an already visible old Gantt bar in this isolated QA.
  if(stage&&!stage.querySelector(".pg2-bar")){
   const row=document.createElement("div");row.className="pg2-row";
   const lane=document.createElement("div");lane.className="pg2-lane";
   const bar=document.createElement("div");bar.className="pg2-bar";
   bar.textContent="OLD PLAN";lane.appendChild(bar);row.appendChild(lane);
   stage.appendChild(row);seededOldBar=true;
  }
  return {bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length,
   stagePresent:!!stage,seededOldBar,
   saved:localStorage.getItem("prodplan.saved.plans.v2"),
   depth:window.__PP_OPTIMIZER_DEPTH__?.get?.().mode};
 },{sentinel});
 assert(before.bars>0,"Initial Gantt must display an existing older plan");
 console.log("FRESH_QA_OLD_GANTT_CONFIRMED",JSON.stringify(before));
 // First reproduce the reported empty response without touching the actual backend.
 const button=page.locator("#ppOptimizerStartOver");
 const checkpoint=await page.evaluate(()=>({
  active:localStorage.getItem("prodplan.project.active.v2"),
  data:localStorage.getItem("prodplan.projects.v2"),
  saved:localStorage.getItem("prodplan.saved.plans.v2"),
  bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length
 }));
 let denied=0;
 const unavailable=async route=>{denied++;await route.fulfill({status:denied===2?200:502,contentType:"application/json",body:""})};
 await page.route("**/api/optimizer-reset",unavailable);
 await button.click({timeout:20000});
 await page.waitForFunction(()=>window.__PP_FRESH_RESET_TRANSPORT_V1__?.().resetting===false&&/temporarily unavailable|временно недоступен/i.test(document.getElementById("validator").textContent),null,{timeout:20000});
 const retained=await page.evaluate(()=>({
  active:localStorage.getItem("prodplan.project.active.v2"),
  data:localStorage.getItem("prodplan.projects.v2"),
  saved:localStorage.getItem("prodplan.saved.plans.v2"),
  bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length
 }));
 assert.equal(denied,3);assert.equal(posts.length,0);assert.deepEqual(retained,checkpoint,"Failed reset must preserve selected project, Gantt and saved plans");
 await page.unroute("**/api/optimizer-reset",unavailable);
 console.log("FRESH_RESET_REAL_PAGE_ERROR_PRESERVES_PROJECT_PASS",JSON.stringify({requests:denied,bars:retained.bars}));
 // Now reproduce the transient failure followed by the REAL server reset.
 let recovered=0;
 const recover=async route=>{recovered++;if(recovered===1){await route.fulfill({status:502,contentType:"text/html",body:""});return}await route.continue()};
 await page.route("**/api/optimizer-reset",recover);
 const acknowledged=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/optimizer-reset"&&r.status()===200,{timeout:30000});
 await button.click({timeout:20000});
 const response=await acknowledged,ack=await response.json();
 assert.equal(ack.ok,true,"The actual server must acknowledge the reset");
 assert.equal(recovered,2,"Exactly one retry after transient error");
 console.log("FRESH_RESET_ACTUAL_SERVER_ACK_PASS",JSON.stringify({status:response.status(),retries:recovered-1}));
 await page.unroute("**/api/optimizer-reset",recover);
 await page.waitForFunction(()=>window.__freshQa?.cleared!=null,null,{timeout:45000});
 const afterReset=await page.evaluate(()=>({
  cleared:window.__freshQa.cleared,
  kpiBaseline:window.__PP_KPI_FIRST_BEST_V1__?.snapshot,
  selected:window.__PP_KPI_SELECTED_REFERENCE_V2__?.snapshot,
  storedSaved:localStorage.getItem("prodplan.saved.plans.v2")
 }));
 assert.equal(afterReset.cleared.bars,0,"Old Gantt operations must disappear immediately");
 assert.equal(afterReset.cleared.oldBaseline,null,"Old plan must not return as provisional baseline");
 assert.equal(afterReset.cleared.reference,null);
 assert.equal(afterReset.cleared.committed,null);
 assert.equal(afterReset.cleared.pending,true);
 assert.equal(afterReset.cleared.mode,true);
 assert.equal(afterReset.cleared.saved,sentinel);
 assert.equal(afterReset.storedSaved,sentinel);
 assert.deepEqual(JSON.parse(afterReset.cleared.project)[0].model,model,
  "Orders/materials/equipment/processes must not be reset");
 assert(!afterReset.kpiBaseline?.compare,"Old KPI comparison must be cleared");
 assert(!afterReset.selected?.compare,"Old selected-plan comparison must be cleared");
 console.log("FRESH_QA_GANTT_EMPTY_WITH_NO_COMPARATOR_AND_SAVED_UNCHANGED_PASS",
  JSON.stringify({bars:afterReset.cleared.bars,oldReference:afterReset.cleared.reference,
   kpiComparison:afterReset.kpiBaseline?.compare??null,selectedComparison:afterReset.selected?.compare??null}));
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__?.state?.active===true||
    window.__PP_SSE_PROGRESS_V1__?.state?.completed===true,
   null,{timeout:45000});
 await page.waitForFunction(()=>window.__qaNoop===true || document.getElementById("opt")!=null,
   null,{timeout:10000});
 await page.waitForTimeout(1500);
 assert(posts.length>0,"Start optimization again must launch an actual new GA run");
 const firstPost=posts[0];
 assert(!firstPost.continue&&!firstPost.continue_run,
  "Fresh iteration cannot silently continue the old optimizer run: "+JSON.stringify(firstPost));
 assert.equal(firstPost.hasResume,false,
  "Fresh iteration must not inherit an old schedule/resume hint");
 console.log("FRESH_QA_REAL_GA_FIRST_POST_HAS_NO_OLD_RESUME_PASS",
   JSON.stringify({posts:posts.length,first:firstPost,responses}));
 // Complete a REAL GA run after the reset. The stored prior plan says 1 minute;
 // actual production model is much longer. Old client bug would mask the final
 // result with that previous plan; the fresh result must win regardless.
 let full=null;
 for(let i=0;i<65;i++){
   await page.waitForTimeout(1250);
   let data;
   try{
      data=await page.evaluate(async()=>{
       const r=await fetch("/api/plan-progress?ppForce=1",{cache:"no-store",credentials:"same-origin"});
       const str=await r.text();
       return {status:r.status,body:JSON.parse(str)};
      });
   }catch(e){console.log("FRESH_OLD_REAL_GA_TRANSIENT_PROGRESS",String(e).slice(0,70));continue}
   if(i%8===0)console.log("FRESH_OLD_REAL_GA_PROGRESS",i,
     JSON.stringify({status:data.status,phase:data.body.phase,pct:data.body.percent,
      best:data.body.best_preview?.duration_minutes}));
   if(data.body.phase==="completed"&&data.body.result?.valid===true){full=data.body;break}
   if(["failed","invalid","timed_out","stale","interrupted","cancelled"].includes(data.body.phase)){
      throw Error("FRESH_OLD_REAL_GA_BAD_TERMINAL_"+data.body.phase+"_"+data.body.error);
   }
 }
 assert(full?.result?.valid===true,"real fresh worker must complete");
 assert(full.result.operations?.length>15,"real complete schedule must have operations");
 assert(full.result.duration_minutes>1,"real schedule must exceed stored stale 1-minute plan");
 console.log("FRESH_OLD_REAL_GA_BACKEND_VALID",JSON.stringify({
   duration:full.result.duration_minutes,ops:full.result.operations.length,
   oldWasOneMinute:true,previousBestRestored:!!full.result.optimization_previous_best_preserved}));
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__?.state?.completed===true,
  null,{timeout:35000});
 await page.waitForFunction(()=>document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length>15,null,{timeout:10000}).catch(()=>{});
 const ui=await page.evaluate(()=>({
   minutes:Number(document.getElementById("dur")?.textContent?.replace(/[^0-9.]/g,"")),
   active:localStorage.getItem("prodplan.project.active.v2"),modelOrders:typeof model==="object"&&model?.orders?.length,modelEquipment:typeof model==="object"&&model?.equipment?.map(e=>({id:e.id,name:e.name})),stageHidden:document.getElementById("ppGanttToolV2")?.hidden,stageRows:document.querySelectorAll("#ppGanttToolV2 .pg2-row").length,stageDisplay:getComputedStyle(document.getElementById("ppGanttToolV2")).display,mode:window.__PP_UNIFIED_GANTT_V2__?.activeMode,engineState:window.__PP_GANTT_TOOL_V2__,committedOps:window.__ppOptimizerCommittedPlan?.operations?.slice(0,2).map(o=>({order:o.order,start:o.start_min,end:o.end_min,equipment:o.equipment_ids,resources:o.resources})),tabOps:window.__ppTabPlan?.operations?.length,renderState:window.__PP_SSE_PROGRESS_V1__?.state?.completed,
   bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length,
   reference:window.__ppFreshReferencePlan?.duration_minutes??null,
   persisted:JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]")[0]?.lastPlan?.duration_minutes??null,
   preserved:localStorage.getItem("prodplan.saved.plans.v2")
 }));
 console.log("FRESH_RESET_RESULT_UI_DIAG",JSON.stringify(ui));
 assert.equal(ui.minutes,full.result.duration_minutes,
   "rendered KPI must equal NEW worker result and never old 1-minute plan");
 assert(ui.bars>15,"Gantt must render the newly generated operations");
 assert.equal(ui.reference,full.result.duration_minutes,"fresh backend result must become next comparison baseline");
 assert.equal(ui.preserved,sentinel,"saved plans must not change");
 assert.equal(await page.evaluate(()=>localStorage.getItem("prodplan.project.active.v2")),project);
 assert.deepEqual(errors.filter(x=>!/Failed to fetch|NetworkError/i.test(x)),[]);
 console.log("FRESH_RESET_TRANSPORT_DEPLOYED_BROWSER_PASS",JSON.stringify({
   newMinutes:ui.minutes,oldMinutes:1,fullOperations:ui.bars,
   reference:ui.reference,persisted:ui.persisted,savedPlansIntact:true,
   noOldResume:!firstPost.hasResume}));
}finally{try{await page.evaluate(async()=>{if(window.__PP_STOP_DEBUG__?.()?.running===true)await fetch("/api/optimizer-stop",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})})}catch{}await browser.close()}
