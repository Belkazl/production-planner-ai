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

 await page.reload({waitUntil:"domcontentloaded",timeout:60000});
 await page.waitForFunction(()=>window.__PP_FRESH_RESET_TRANSPORT_V1__&&document.getElementById("ppOptimizerStartOver")&&typeof model==="object"&&model?.orders?.length===6,null,{timeout:35000});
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
 const source=await page.evaluate(()=>{
  const keys=["ppPlanningStartDate","ppPlanningStartApply","async function applyPlanningStart","function applyPlanningStart","modelReady=false","modelReady = false","modelReady=true","async function loadModel","async function loadProject","async function openProject","async function fetchModel","async function syncModel","async function applyModel","/api/model","/api/project/model/import","async function saveProject","function restartScope","async function requestFreshReset"];
  return [...document.scripts].flatMap((script,idx)=>{
   if(script.id==="ppDateTimeSdkScript")return [];
   const code=script.textContent||"";
   const matches=[];
   for(const key of keys){
    let pos=-1,count=0;
    while((pos=code.indexOf(key,pos+1))>=0&&count++<5){
     const chunk=code.slice(Math.max(0,pos-350),pos+1000);
     if(!/password|secret|private.key|api.key|database_url|authorization|cookie|Bearer/i.test(chunk))matches.push({key,chunk});
    }
   }
   return matches.length?[{id:script.id,index:idx,length:code.length,matches}]:[];
  });
 });
 for(const script of source)for(const m of script.matches)console.log("RESTART_DATE_CLIENT_SOURCE",JSON.stringify({id:script.id,index:script.index,key:m.key,chunk:m.chunk}));

 const date=page.locator("#ppPlanningStartDate");
 const target=await date.evaluate(e=>{const day=new Date(e.value+"T12:00:00");day.setDate(day.getDate()+4);return [day.getFullYear(),String(day.getMonth()+1).padStart(2,"0"),String(day.getDate()).padStart(2,"0")].join("-")});
 await date.evaluate((e,value)=>{e.value=value;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))},target);
 await page.waitForTimeout(500);
 await diag("edited-before-apply");
 const apply=page.locator("#planView button").filter({hasText:/^(Apply|Применить)$/}).filter({visible:true}).first();
 assert(await apply.isEnabled(),"planning start must become dirty");
 await page.evaluate(()=>{try{window.__PP_OPTIMIZER_DEPTH__?.set("quick")}catch{}});
 await apply.click();
 // Do not wait between applying the start and pressing restart. This is the suspected save/readiness race.
 let observed=[];
 page.on("response",async r=>{const path=new URL(r.url()).pathname;if(["/api/optimizer-reset","/api/plan","/api/project/model/import"].includes(path)){let data={};try{data=await r.json()}catch{}observed.push({path,status:r.status(),error:data.error,ok:data.ok,started:data.started});console.log("RESTART_DATE_RESPONSE",JSON.stringify(observed.at(-1)))}});

 await page.locator("#ppOptimizerStartOver").click({timeout:15000});
 await page.waitForTimeout(2000);
 await diag("after-restart");
 console.log("RESTART_DATE_OBSERVED",JSON.stringify({observed,errors,posts}));
}finally{try{await page.evaluate(async()=>{if(window.__PP_STOP_DEBUG__?.()?.running===true)await fetch("/api/optimizer-stop",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})})}catch{}await browser.close()}
