import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-operation-split-qa/node_modules/playwright-core");
const base="https://app.liftorbit.app";
const operationKind=process.env.QA_OPERATION_KIND||"packaging";
const sorting=operationKind==="sorting",finishing=operationKind==="finishing";
assert.ok(["packaging","sorting","finishing"].includes(operationKind));
const operationId=sorting?"OP_SORT":finishing?"FINISH":"PACK_OP";
const operationName=sorting?"QA sorting":finishing?"QA finishing":"QA packing";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
async function verifyWindow(startTime, nextOffset) {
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
 const equipment=[{id:"OVEN",__ppid:"OVEN",name:"QA full-cycle oven",kind:"firing",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:30}},{id:"PACK",__ppid:"PACK",name:"QA packing station",kind:operationKind,capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"rate",rate_value:240,rate_unit:"m2/h",performance:240,performance_unit:"m2/h",rate_per_hour:240,quantity_per_hour:240,duration_min:50},performance:240,performance_unit:"m2/h"}];
 const model={scheduler_mode:"resource",quantity_unit:"m2",start:day+"T"+startTime+":00",equipment,autoclaves:structuredClone(equipment),employees:[{id:"E1",name:"QA furnace operator",role:"operator",shift:"day"},{id:"E2",name:"QA packer",role:"operator",shift:"day"}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},orders:[{id:"SPLIT-QA-1",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"}}],technical_processes:[{id:"P",name:"QA furnace and packing",operations:[{id:"FIRE",name:"QA furnace",sequence:1,duration_min:30,resource_requirements:[requirement("equipment","OVEN"),requirement("employee","E1")]},{id:operationId,name:operationName,sequence:2,...(finishing?{allow_interrupt:true,allow_split:false}:{}),duration_min:50,resource_requirements:[requirement("equipment","PACK"),requirement("employee","E2")]}]}],materials:[],constraints:[],setup_rules:[]};
 assert.equal((await request("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Isolated operation split QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id}})).status,200);
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(id=>localStorage.getItem("prodplan.project.active.v2")===id&&typeof model==="object"&&model?.orders?.length===1,id,{timeout:40000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({hasText:/^(Plan|План)$/}).click();
 const dateField=page.locator("#ppPlanningStartDate"),timeField=page.locator("#ppPlanningStartTime");
 if(await dateField.isVisible()){
   await dateField.fill(day);await timeField.fill(startTime);
   await page.locator("#ppPlanningStartApply").click();
   await page.waitForFunction(()=>document.querySelector(".pp-planning-start-status")?.textContent.includes("Saved")&&!window.__ppPlanningStartSaving,null,{timeout:45000});
 }
 const state=await request("/api/model");
 const persisted=state.data?.model;
 assert.ok(persisted&&persisted.orders?.[0]?.quantity===200,"exact synthetic quantity persisted");
 if(finishing)assert.equal(persisted.technical_processes[0].operations[1].allow_interrupt,true,"interrupt policy survives model persistence");
 console.log("QA_MODEL_TIMING",JSON.stringify({start:persisted.start,equipment:(persisted.equipment||persisted.autoclaves||[]).map(e=>({id:e.id,capacity:e.capacity,timing_profile:e.timing_profile,performance:e.performance,performance_unit:e.performance_unit})),operations:persisted.technical_processes?.[0]?.operations?.map(o=>({id:o.id,name:o.name,duration_min:o.duration_min}))}));
 if(process.env.QA_FIXTURE_DIR){
   assert.equal(persisted.orders.length,1);
   assert.equal(persisted.orders[0].id,"SPLIT-QA-1");
   const {writeFile}=await import("node:fs/promises");
   await writeFile(process.env.QA_FIXTURE_DIR+"/"+startTime.replace(":","")+".json",JSON.stringify(persisted),{mode:0o600});
   await page.close();
   return;
 }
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
 const quantities=packs.map(number);
 const sum=quantities.reduce((a,b)=>a+b,0);
 const result={fullFurnace:fires.length===1&&Math.abs(number(fires[0])-200)<1e-6,packCount:packs.length,packQuantities:quantities,packTotal:sum};
 console.log("OPERATION_SPLIT_QA_RESULT",JSON.stringify(result));
 // Verify the fixture's rate/calendar first in the printed native schedule; do not infer support from upstream splitting or ambiguous schemas.
 if(!result.fullFurnace||!Number.isFinite(sum)||Math.abs(sum-200)>1e-6)throw Error("INCONCLUSIVE_FIXTURE_OR_UPSTREAM_BATCHING");
 assert.equal(packs.length,2,"Exactly two packaging segments");
 const interval=row=>[row.start_min,row.end_min,number(row)];
 assert.deepEqual(interval(fires[0]),[0,30,200],"Single full upstream cycle");
 packs.sort((a,b)=>a.start_min-b.start_min);
 assert.deepEqual(packs.map(interval),[[30,45,60],[nextOffset,nextOffset+35,140]],"Quantities and exact working windows");
 console.log("OPERATION_SPLIT_CALENDAR_PASS", day, startTime);
 await page.close();
}
try {
 const failures=[];
 for(const [startTime,nextOffset] of [["11:15",105],["16:15",945]]){
   try { await verifyWindow(startTime,nextOffset); }
   catch(error){ failures.push(new Error(startTime+" "+error.message)); }
 }
 if(failures.length) throw new AggregateError(failures,"Operation split acceptance failed");
} finally { await browser.close(); }
