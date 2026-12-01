import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview} from "./patch.mjs";
const live=process.env.PP_OPERATION_PAUSE_UI_LIVE==="1";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-operation-split-qa/node_modules/playwright-core");
const base="https://app.liftorbit.app";
const operationKind=process.env.QA_OPERATION_KIND||"packaging";
const sorting=operationKind==="sorting",finishing=operationKind==="finishing";
assert.ok(["packaging","sorting","finishing"].includes(operationKind));
const operationId=sorting?"OP_SORT":finishing?"FINISH":"PACK_OP";
const operationName=sorting?"QA sorting":finishing?"QA finishing":"QA packing";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
async function verifyWindow(scenario) {
 const {startTime,firstDuration,workDuration,fixed,allowed,expectedStart,expectedEnd,expectedPause}=scenario;
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const request=async(path,method="GET",body=null)=>page.evaluate(async({path,method,body})=>{
   const r=await fetch(path,{method,credentials:"same-origin",headers:{"Content-Type":"application/json"},...(body===null?{}:{body:JSON.stringify(body)})});
   return {status:r.status,data:await r.json().catch(()=>null)};
 },{path,method,body});
 const registered=await request("/api/auth/register","POST",{email:"operation-split-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Isolated operation split QA"});
 assert.equal(registered.status,200,"isolated QA registration");
 const date=new Date();date.setUTCDate(date.getUTCDate()+2);while([0,5,6].includes(date.getUTCDay()))date.setUTCDate(date.getUTCDate()+1);
 const day=date.toISOString().slice(0,10);
 const id="prj_split_"+randomUUID().replaceAll("-","").slice(0,13);
 const requirement=(resource_type,resource_ref)=>({resource_type,match_mode:"specific",resource_ref,resource_refs:[resource_ref],quantity:1,unit:"pcs",...(resource_type==="employee"?{consumption_rule:"during_operation"}:{})});
 const rate=200*60/workDuration;
 const equipment=[{id:"OVEN",__ppid:"OVEN",name:"QA full-cycle oven",kind:"firing",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:firstDuration}},
 {id:"PACK",__ppid:"PACK",name:"QA packing station",kind:operationKind,capacity:200,capacity_unit:"m2",...(fixed?{timing_profile:{timing_mode:"fixed",duration_min:workDuration}}:{timing_profile:{timing_mode:"rate",rate_value:rate,rate_unit:"m2/h",performance:rate,performance_unit:"m2/h",rate_per_hour:rate,quantity_per_hour:rate,duration_min:workDuration},performance:rate,performance_unit:"m2/h"})}];
 const model={scheduler_mode:"resource",quantity_unit:"m2",start:day+"T"+startTime+":00",equipment,autoclaves:structuredClone(equipment),employees:[{id:"E1",name:"QA furnace operator",role:"operator",shift:"day"},{id:"E2",name:"QA packer",role:"operator",shift:"day"}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},orders:[{id:"PAUSE-QA-1",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"}}],technical_processes:[{id:"P",name:"QA one-operation calendar pause",operations:[{id:"FIRE",name:"QA furnace",sequence:1,duration_min:firstDuration,resource_requirements:[requirement("equipment","OVEN"),requirement("employee","E1")]},{id:operationId,name:operationName,sequence:2,allow_interrupt:!allowed,allow_split:false,duration_min:workDuration,resource_requirements:[requirement("equipment","PACK"),requirement("employee","E2")]}]}],materials:[],constraints:[],setup_rules:[{id:"QA_SETUP",equipment_ref:"PACK",setup_parameter:"color",from_state:"*",to_state:"*",duration_min:10,employee_count:0}]};
 assert.equal((await request("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Isolated operation split QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id}})).status,200);
 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest())return route.continue();
  const response=await route.fetch(),html=await response.text(),patched=patchPreview(html);
  assert.notEqual(patched,html,"real authenticated editor transformed");
  assert.equal(patchPreview(patched),patched,"idempotent preview");
  await route.fulfill({response,body:patched,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(id=>localStorage.getItem("prodplan.project.active.v2")===id&&typeof model==="object"&&model?.orders?.length===1,id,{timeout:40000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 const nav=label=>page.locator(".side .item").filter({hasText:label});
 await nav(/^(Production|Производство)$/).click();
 const checkbox=page.locator('#sectionView [data-op][data-id="'+operationId+'"] input[data-of="allow_interrupt"]');
 await checkbox.waitFor({state:"visible"});
 assert.equal(await checkbox.isChecked(),!allowed,"saved explicit value shown");
 assert.equal(await page.locator('#sectionView [data-op][data-id="FIRE"] input[data-of="allow_interrupt"]').isChecked(),false,"uninterruptible default");
 await checkbox.setChecked(allowed);
 const save=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/project/model/import"&&r.request().method()==="POST",{timeout:30000});
 await page.locator("#sectionView [data-save]").click();assert.ok((await save).ok());
 await page.waitForFunction(({operationId,allowed})=>model.technical_processes[0].operations.find(o=>o.id===operationId)?.allow_interrupt===allowed,{operationId,allowed},{timeout:20000});
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(id=>localStorage.getItem("prodplan.project.active.v2")===id&&typeof model==="object"&&model?.orders?.length===1,id,{timeout:40000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await nav(/^(Production|Производство)$/).click();
 await checkbox.waitFor({state:"visible"});
 assert.equal(await checkbox.isChecked(),allowed,"setting restored after reload");
 await page.waitForFunction(()=>[...document.querySelectorAll(".pp-operation-pause-caption")].every(e=>e.textContent==="Allow operation to pause"));
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await page.waitForFunction(()=>[...document.querySelectorAll(".pp-operation-pause-caption")].length===2&&[...document.querySelectorAll(".pp-operation-pause-caption")].every(e=>e.textContent==="Разрешить прерывание операции"));
 await page.locator("#ppLanguageSelect").selectOption("en");
 console.log("OPERATION_PAUSE_EDITOR_PERSISTED",JSON.stringify({name:scenario.name,allowed}));
 await nav(/^(Plan|План)$/).click();
 const dateField=page.locator("#ppPlanningStartDate"),timeField=page.locator("#ppPlanningStartTime");
 if(await dateField.isVisible()){
   await dateField.fill(day);await timeField.fill(startTime);
   await page.locator("#ppPlanningStartApply").click();
   await page.waitForFunction(()=>document.querySelector(".pp-planning-start-status")?.textContent.includes("Saved")&&!window.__ppPlanningStartSaving,null,{timeout:45000});
 }
 const state=await request("/api/model");
 const persisted=state.data?.model;
 assert.ok(persisted&&persisted.orders?.[0]?.quantity===200,"exact synthetic quantity persisted");
 assert.equal(persisted.technical_processes[0].operations[1].allow_interrupt,allowed,"interrupt policy survives model persistence");
 assert.notEqual(persisted.technical_processes[0].operations[1].allow_split,true,"no product split");
 console.log("QA_MODEL_TIMING",JSON.stringify({start:persisted.start,equipment:(persisted.equipment||persisted.autoclaves||[]).map(e=>({id:e.id,capacity:e.capacity,timing_profile:e.timing_profile,performance:e.performance,performance_unit:e.performance_unit})),operations:persisted.technical_processes?.[0]?.operations?.map(o=>({id:o.id,name:o.name,duration_min:o.duration_min}))}));
 const opt=page.locator("#opt");await opt.waitFor({state:"visible"});
 const posted=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/plan"&&r.request().method()==="POST",{timeout:30000});
 // One order has a single sequencing permutation. Exercise the real planner with a bounded search.
 await page.route("**/api/plan", async route=>{
   if(route.request().method()!=="POST") return route.continue();
   const settings=route.request().postDataJSON();
   return route.continue({postData:JSON.stringify({...settings,generations:3,population:6})});
 });
 await opt.click();
 const launch=await posted;
 assert.ok(launch.status()<400,"optimizer request accepted");
 const receipt=await launch.json();
 assert.notEqual(receipt.ok,false,"site accepted the optimization");
 const storedPlan=()=>page.evaluate(id=>JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>p.id===id)?.lastPlan||null,id);
 const observe=async()=>{
   const response=await page.request.get(base+"/api/plan-progress",{headers:{"Cache-Control":"no-cache"}});
   assert.equal(response.status(),200);
   return response.json();
 };
 let final;
 let previousPhase=null;
 for(let i=0;i<65;i++){
   const p={data:await observe(),status:200};
   const phase=String(p.data?.phase||"");
   if(i%10===0){
      const pstate=p.data||{};
      console.log("SYNTHETIC_PLAN_STATUS", JSON.stringify({elapsedPolls:i, running:pstate.running===true, valid:pstate.result?.valid===true,
        stage:["queued","loading_runtime","validating_model","installing_model","building_first_plan","optimizing","finalizing","completed"].includes(pstate.stage)?pstate.stage:null, percent:pstate.percent,done:pstate.done,success:pstate.success, hasResult:!!pstate.result, generation:Number.isFinite(pstate.generation)?pstate.generation:null,
        hasError:!!pstate.error, hasPreview:!!pstate.best_preview, storedValid:(await storedPlan())?.valid===true}));
   }
   if(phase!==previousPhase){
      console.log("SYNTHETIC_OPTIMIZER_PHASE", phase.replace(/[^a-z0-9_-]/gi,"").slice(0,64),p.status);
      previousPhase=phase;
   }
   if(p.data?.result?.valid===true&&p.data?.running!==true){final=p.data.result;break;}
   if(p.data?.running!==true&&["failed","invalid","timed_out","interrupted","stale"].includes(phase)){
     const known=String(p.data?.error||"").match(/^[a-z][a-z0-9_]{2,80}$/);
     console.log("SYNTHETIC_OPTIMIZER_FAILURE",phase,known?known[0]:"unclassified");
     throw Error("native optimizer failed: "+phase);
   }
   const saved=await storedPlan();
   if(saved?.valid===true && !saved.partial && !p.data?.running){final=saved;break;}
   await page.waitForTimeout(1000);
 }
 if(!final)await page.request.post(base+"/api/optimizer-stop",{data:{}});
 assert.ok(final,"valid native optimization completed");
 const rows=(final.operations||[]).filter(o=>o.operation_id==="FIRE"||o.operation_id===operationId||/QA furnace|QA packing|QA sorting/.test(String(o.operation_name||o.name||"")));
 assert.ok(rows.length>=2,"expected native operation rows");
 // Output only synthetic schedule rows, not user data, credentials or closed source.
 console.log("OPERATION_SPLIT_QA_ROWS",JSON.stringify(rows));
 const number=o=>Number(o.quantity??o.qty??o.area??o.batch_quantity??o.batch_size??o.volume);
 const name=o=>String(o.operation_id||o.operation_name||o.name||"");
 const fires=rows.filter(o=>/FIRE|furnace/i.test(name(o))),packs=rows.filter(o=>name(o)===operationId||/packing|sorting/i.test(name(o)));
 const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<3e-6,`expected ${b}, got ${a}`);
 assert.equal(fires.length,1,"one indivisible upstream cycle");
 assert.equal(packs.length,1,"one logical packing operation, never extra rows");
 assert.equal(final.operations.filter(r=>!r.is_setup).length,2,"exact original operation count");
 const p=packs[0];
 assert.equal(p.batch_id,fires[0].batch_id,"same original batch");
 assert.equal(number(p),200,"whole quantity");assert.equal(p.batch_quantity,200);
 assert.equal(p.segment_count,undefined);assert.equal(p.segment_index,undefined);
 near(fires[0].end_min,firstDuration);near(p.start_min,expectedStart);near(p.end_min,expectedEnd);near(p.duration_min,expectedEnd-expectedStart);
 if(expectedPause){
   near(p.work_duration_min,workDuration);near(p.pause_duration_min,expectedPause);near(p.calendar_duration_min,expectedEnd-expectedStart);
   assert.equal(p.work_intervals.length,2);
   near(p.work_intervals[0].start_min,expectedStart);
   near(p.work_intervals[1].end_min,expectedEnd);
   near(p.work_intervals.reduce((sum,w)=>sum+w.end_min-w.start_min,0),workDuration);
 }else assert.equal(p.work_intervals,undefined,"no pause where not allowed");
 console.log("ONE_OPERATION_PAUSE_LIVE_PASS",JSON.stringify({name:scenario.name,start:p.start_min,end:p.end_min,work:p.work_duration_min??p.duration_min,pause:p.pause_duration_min??0,quantity:number(p),rows:packs.length,work_intervals:p.work_intervals??[]}));

 await page.waitForFunction(id=>JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>p.id===id)?.lastPlan?.valid===true,id,{timeout:60000});
 const tabs=page.locator("#planView .tabs > div");
 for(const tab of [0,1,3]){
  await tabs.nth(tab).click();
  await page.waitForFunction(({operationId,expectedPause})=>{
   const bars=[...document.querySelectorAll("#planView .pg2-bar")].filter(b=>b.__ppOperation?.operation_id===operationId);
   return bars.length>0&&bars.every(b=>b.querySelectorAll(".pp-operation-pause-segment").length===(expectedPause?1:0));
  },{operationId,expectedPause},{timeout:15000});
  const data=await page.evaluate(operationId=>[...document.querySelectorAll("#planView .pg2-bar")].filter(b=>b.__ppOperation?.operation_id===operationId).map(b=>({
    barWidth:b.getBoundingClientRect().width,segment:[...b.querySelectorAll(".pp-operation-pause-segment")].map(s=>({left:parseFloat(s.style.left),width:parseFloat(s.style.width),background:getComputedStyle(s).backgroundColor,start:Number(s.dataset.startMin),end:Number(s.dataset.endMin),pointer:getComputedStyle(s).pointerEvents})),title:b.title
  })),operationId);
  assert.ok(data.length);
  for(const bar of data){
   if(expectedPause){
    assert.equal(bar.segment.length,1);const g=bar.segment[0];
    near(g.start,p.work_intervals[0].end_min);near(g.end,p.work_intervals[1].start_min);
    // Chromium serializes CSS percentages to six significant digits.
    // Keep minute-level schedule comparisons above at the original 3e-6 tolerance.
    const nearCssPercent=(actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<0.0001,`CSS percentage expected ${expected}, got ${actual}`);
    nearCssPercent(g.width,100*expectedPause/(p.end_min-p.start_min));
    nearCssPercent(g.left,100*(g.start-p.start_min)/(p.end_min-p.start_min));
    assert.equal(g.background,"rgb(156, 163, 175)");assert.equal(g.pointer,"none");assert.match(bar.title,/Break/);
   }else assert.equal(bar.segment.length,0);
  }
  console.log("OPERATION_PAUSE_GANTT_PASS",JSON.stringify({name:scenario.name,tab,bars:data.length,segments:data[0].segment}));
 }
 if(expectedPause){
  await page.evaluate(()=>document.getElementById("zoomIn").click());
  await page.waitForFunction(()=>window.__PP_GANTT_TOOL_V2__?.zoom>1);
  await page.waitForFunction(()=>document.querySelector("#planView .pg2-bar .pp-operation-pause-segment"));
  await page.locator("#ppLanguageSelect").selectOption("ru");
  await page.waitForFunction(()=>document.querySelector(".pp-operation-pause-label")?.textContent==="Перерыв");
  console.log("OPERATION_PAUSE_ZOOM_LANGUAGE_PASS");
 }
 await page.close();
}
try {
 const scenarios=[
  {name:"fractional-fixed",startTime:"08:00",firstDuration:210+1/3,workDuration:30,fixed:true,allowed:true,expectedStart:210+1/3,expectedEnd:300+1/3,expectedPause:60},
  {name:"fractional-rate",startTime:"08:00",firstDuration:210+1/3,workDuration:30,fixed:false,allowed:true,expectedStart:210+1/3,expectedEnd:300+1/3,expectedPause:60},
  {name:"explicit-denial",startTime:"08:00",firstDuration:210+1/3,workDuration:30,fixed:true,allowed:false,expectedStart:300,expectedEnd:330,expectedPause:0},
  {name:"overnight",startTime:"16:15",firstDuration:30,workDuration:50,fixed:true,allowed:true,expectedStart:30,expectedEnd:980,expectedPause:900}
 ];
 for(const scenario of scenarios.filter(s=>["fractional-fixed","explicit-denial"].includes(s.name)))await verifyWindow(scenario);
}finally{await browser.close();}
