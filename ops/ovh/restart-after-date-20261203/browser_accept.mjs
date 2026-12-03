import {chromium} from "playwright-core";
import {writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";

import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const browser=await chromium.launch({headless:true,channel:"chrome",
 args:["--no-sandbox","--disable-dev-shm-usage"]});
const page=await browser.newPage({viewport:{width:1700,height:950}});
const installed=process.env.PP_RESTART_MODEL_READINESS_LIVE==="1";
import {patchPreview,patchSource} from "./patch.mjs";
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
  scheduler_mode:"resource",start:"2026-11-30T08:00:00",
  equipment,employees,shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},
  orders:ids.map((id,i)=>({id,quantity:[35,40,25,45,30,38][i],
   unit:"m2",technical_process_id:"PROC",parameters:{color:String(i%4)},...(i===0?{ship_by:"2026-12-07T10:30"}:i===5?{ship_by:"2026-12-05T08:30"}:{})})),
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
  assert(match,"Authenticated reset UI script missing");
  const original=match[1];
  for(const key of ["const isBusy","function isBusy","fresh.onclick=async function(){","function updateDisabled","function currentProject"]){
   const pos=original.indexOf(key);if(pos>=0)console.log("RESTART_ACTUAL_CLICK_GUARD",key,original.slice(pos,pos+1800));
  }
  const planning=html.match(/<script\b[^>]*id=["']ppPlanningStartJs["'][^>]*>([\s\S]*?)<\/script\s*>/i)?.[1]||"";
  for(const key of ["committing=true","committing=false","window.__PP_PLANNING_START_V1__=","addEventListener(\"click\""]){
   let pos=-1,n=0;
   while((pos=planning.indexOf(key,pos+1))>=0&&n++<4)console.log("RESTART_ACTUAL_DATE_GUARD",key,planning.slice(Math.max(0,pos-250),pos+1100));
  }
  const source=patchSource(match[1]);
  const temp=mkdtempSync(join(tmpdir(),"restart-readiness-qa-"));
  try{
   const runtime=join(temp,"restart-optimizer-ui.js");writeFileSync(runtime,source);
   const child=spawnSync(process.execPath,["ops/ovh/restart-after-date-20261203/unit.cjs",runtime],{stdio:"inherit",timeout:90000});
   assert.equal(child.status,0,"Actual patched runtime readiness cases failed");
  }finally{rmSync(temp,{recursive:true,force:true})}
  const out=patchPreview(html);
  assert(out.includes("// PP_RESTART_MODEL_READINESS_V2"));
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await page.reload({waitUntil:"domcontentloaded",timeout:90000});
 await page.waitForFunction(()=>window.__PP_FRESH_RESET_TRANSPORT_V1__&&window.__PP_RESTART_READINESS_V2__&&document.getElementById("ppOptimizerStartOver")&&typeof model==="object"&&model?.orders?.length===6,null,{timeout:35000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 await page.locator("#ppPlanningStartDate").waitFor({state:"attached"});
 const diag=async(label)=>{
  const result=await page.evaluate(async()=>{
   const p=localStorage.getItem("prodplan.project.active.v2");
   const row=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(x=>x.id===p);
   const r=await fetch("/api/model",{cache:"no-store"});
   const data=await r.json().catch(()=>({}));
   return {local:{orders:row?.model?.orders?.length,start:row?.model?.start,revision:row?.revision},
    runtime:{orders:typeof model==="object"?model?.orders?.length:null,start:typeof model==="object"?model?.start:null,ready:typeof modelReady==="undefined"?null:modelReady,hasResult:typeof hasResult==="undefined"?null:hasResult,busy:typeof busy==="undefined"?null:busy},
    server:{status:r.status,orders:data.model?.orders?.length,start:data.model?.start,ready:data.ready,model_ready:data.model_ready,keys:Object.keys(data)},
    inputs:[...document.querySelectorAll('#planView input[type=date],#planView input[type=time]')].map(e=>({id:e.id,value:e.value})),
    buttons:[...document.querySelectorAll("#planView button")].filter(e=>/apply|применить|start optimization again|начать.*заново/i.test(e.textContent)).slice(0,8).map(e=>({id:e.id,text:e.textContent.trim(),disabled:e.disabled})),
    validator:document.getElementById("validator")?.textContent?.slice(0,400)};
  });
  console.log("RESTART_DATE_DIAG",label,JSON.stringify(result));return result;
 };
 await diag("before");
 const date=page.locator("#ppPlanningStartDate");
 const target=await date.evaluate(e=>{const day=new Date(e.value+"T12:00:00");day.setDate(day.getDate()+4);return [day.getFullYear(),String(day.getMonth()+1).padStart(2,"0"),String(day.getDate()).padStart(2,"0")].join("-")});
 await date.evaluate((e,value)=>{e.value=value;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))},target);
 await page.waitForTimeout(500);
 await diag("edited-before-apply");
 const apply=page.locator("#planView button").filter({hasText:/^(Apply|Применить)$/}).filter({visible:true}).first();
 assert(await apply.isEnabled(),"planning start must become dirty");
 await page.evaluate(()=>{try{window.__PP_OPTIMIZER_DEPTH__?.set("quick")}catch{}});

 const modelBefore=await page.evaluate(()=>structuredClone(model));
 await apply.click();
 await page.waitForFunction(target=>{
  const id=localStorage.getItem("prodplan.project.active.v2");
  const p=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(x=>x.id===id);
  return p?.model?.start?.slice(0,10)===target&&model?.start?.slice(0,10)===target&&
    p.revision===11&&document.getElementById("ppPlanningStartApply")?.disabled;
 },target,{timeout:25000});
 const applied=await page.evaluate(()=>structuredClone(model));
 assert.equal(applied.start.slice(0,10),target);
 assert.deepEqual(applied.orders,modelBefore.orders,"Date changes cannot modify the orders");
 // Reproduce the exact stale browser flag rather than hoping for a race.
 // The account backend retains the newly saved, valid model.
 await page.waitForFunction(()=>!window.__PP_STOP_DEBUG__?.()?.running&&!window.__PP_STOP_DEBUG__?.()?.reconnecting,null,{timeout:20000});
 const savedBefore=await page.evaluate(()=>{
  const id=localStorage.getItem("prodplan.project.active.v2");
  const p=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(x=>x.id===id);
  localStorage.setItem("prodplan.saved.plans.v2",'[{"id":"QA-SAVED-PLAN","label":"Keep this"}]');
  return {id,revision:p.revision,model:p.model,saved:localStorage.getItem("prodplan.saved.plans.v2")};
 });
 let navs=0;page.on("framenavigated",f=>{if(f===page.mainFrame())navs++});
 let observed=[];
 page.on("response",async r=>{
  const path=new URL(r.url()).pathname;
  if(["/api/optimizer-reset","/api/plan"].includes(path)){
   let data={};try{data=await r.json()}catch{}
   observed.push({path,status:r.status(),error:data.error,ok:data.ok,started:data.started});
  }
 });
 // A disabled Apply button alone is not evidence that the asynchronous
 // save has finished. Confirm both the account model and persisted revision.
 await page.waitForFunction(async({id,revision,start})=>{
  try{
   const [r,d]=await Promise.all([fetch("/api/model",{cache:"no-store"}),fetch("/api/db-storage",{cache:"no-store"})]);
   if(!r.ok||!d.ok)return false;
   const a=await r.json(),s=(await d.json()).storage||{};
   let rows=s["prodplan.projects.v2"];if(typeof rows==="string")rows=JSON.parse(rows);
   const p=Array.isArray(rows)?rows.find(x=>x.id===id):null;
   return s["prodplan.project.active.v2"]===id&&p?.revision===revision&&p.model?.start===start&&a.model?.start===start&&a.model_ready===true;
  }catch{return false}
 },{id:savedBefore.id,revision:savedBefore.revision,start:savedBefore.model.start},{timeout:20000,polling:300});
 await page.waitForTimeout(1200);
 const injected=await page.evaluate(()=>{
  const btn=document.getElementById("ppOptimizerStartOver");
  if(btn.disabled)throw Error("Restart must be available after Apply");
  const marker=window.__PP_RESTART_READINESS_V2__();
  // Inject the stale flag immediately before a genuine pointer-generated
  // click reaches the application; do not call HTMLElement.click().
  window.__qaClickSeen=0;
  document.addEventListener("click",event=>{
   if(event.target.closest("#ppOptimizerStartOver")){
    modelReady=false;window.__qaClickSeen++;
    console.log("QA_STALE_FLAG_AT_TRUSTED_CLICK",event.isTrusted);
   }
  },{capture:true,once:true});
  return marker;
 });
 const ackPromise=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/plan"&&r.request().method()==="POST",{timeout:25000});
 await page.locator("#ppOptimizerStartOver").click({timeout:15000});
 assert.equal(await page.evaluate(()=>window.__qaClickSeen),1,"Actual restart click reached document");
 let ack;
 try{ack=await ackPromise}catch(e){
  const diagnostics=await page.evaluate(async()=>{
   const norm=v=>Array.isArray(v)?v.map(norm):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).filter(k=>k!=="__ppid").sort().map(k=>[k,norm(v[k])])):v;
   const difference=(a,b,path="model",out=[])=>{
    if(out.length>=30)return out;
    if(a===b)return out;
    if(a&&b&&typeof a==="object"&&typeof b==="object"){
     for(const k of new Set([...Object.keys(a),...Object.keys(b)]))difference(a[k],b[k],path+"."+k,out);
    }else out.push({path,kind:[typeof a,typeof b],equal:false});
    return out;
   };
   const id=localStorage.getItem("prodplan.project.active.v2");
   const local=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>p.id===id);
   const get=async path=>{const r=await fetch(path,{cache:"no-store"});return {status:r.status,data:await r.json()}};
   const [db,api]=await Promise.all([get("/api/db-storage"),get("/api/model")]);
   const store=db.data.storage||{};let rows=store["prodplan.projects.v2"];
   if(typeof rows==="string")rows=JSON.parse(rows);
   const remote=rows?.find(p=>p.id===id);
   return {validator:document.getElementById("validator")?.textContent,
    status:window.__PP_FRESH_RESET_TRANSPORT_V1__?.(),stats:window.__PP_RESTART_READINESS_V2__?.(),
    flags:{modelReady,busy,hasResult,qaClickSeen:window.__qaClickSeen,planningStart:typeof window.__PP_PLANNING_START_V1__==="function"?window.__PP_PLANNING_START_V1__():null,optimizationInFlight:window.__ppOptimizationInFlight,stop:window.__PP_STOP_DEBUG__?.()},
    remoteActiveMatches:store["prodplan.project.active.v2"]===id,localRev:local?.revision,remoteRev:remote?.revision,
    serverReady:api.data.model_ready,apiStatus:api.status,dbStatus:db.status,
    localRuntimeDiff:difference(norm(local?.model),norm(model)),
    localServerDiff:difference(norm(local?.model),norm(api.data.model)),
    localRemoteDiff:difference(norm(local?.model),norm(remote?.model))};
  });
  console.log("RESTART_LIVE_FAILURE_DIAGNOSTICS",JSON.stringify({diagnostics,observed,errors,posts}));
  throw e;
 }
 const data=await ack.json();
 assert.equal(ack.status(),202,JSON.stringify({data,observed,errors}));
 assert.equal(data.started,true);
 await page.waitForFunction(before=>window.__PP_RESTART_READINESS_V2__().recoveries>before.recoveries,injected,{timeout:15000});
 const after=await page.evaluate(()=>{
  const id=localStorage.getItem("prodplan.project.active.v2");
  const p=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(x=>x.id===id);
  return {id,revision:p.revision,model:p.model,saved:localStorage.getItem("prodplan.saved.plans.v2"),ready:modelReady,stats:window.__PP_RESTART_READINESS_V2__()};
 });
 assert.equal(navs,0,"Must recover without reloading");
 assert.equal(after.ready,true);assert.equal(after.id,savedBefore.id);assert.equal(after.revision,savedBefore.revision);
 assert.deepEqual(after.model,savedBefore.model);assert.equal(after.saved,savedBefore.saved);
 assert.equal(posts[0].continue,false);assert.equal(posts[0].hasResume,false);
 console.log("RESTART_DATE_STALE_FLAG_REAL_GA_ACCEPTED_PASS",JSON.stringify({start:after.model.start,orders:after.model.orders.length,status:ack.status(),recoveries:after.stats.recoveries,withoutReload:navs===0,savedPlansPreserved:true}));
 // Verify actual worker completion rather than only a button state.
 let completed=null;
 for(let i=0;i<100;i++){
  const p=await page.evaluate(async()=>{
   try{const r=await fetch("/api/plan-progress?ppForce=1",{cache:"no-store"});return await r.json()}catch{return null}
  });
  if(p?.phase==="completed"&&p.result?.valid===true){completed=p.result;break}
  if(["failed","invalid","cancelled","stale","interrupted","timed_out"].includes(p?.phase))throw Error("Unexpected worker terminal state "+p.phase+" "+p.error);
  await page.waitForTimeout(1000);
 }
 assert(completed?.operations?.length>0,"A valid real production plan must complete");
 assert.deepEqual(errors.filter(x=>!/Failed to fetch|NetworkError/i.test(x)),[]);
 console.log("RESTART_DATE_READINESS_REAL_WORKER_"+(installed?"LIVE":"CANDIDATE")+"_PASS",JSON.stringify({duration:completed.duration_minutes,operations:completed.operations.length}));
}finally{try{await page.evaluate(async()=>{if(window.__PP_STOP_DEBUG__?.()?.running===true)await fetch("/api/optimizer-stop",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})})}catch{}await browser.close()}
