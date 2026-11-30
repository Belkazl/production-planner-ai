import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-operation-split-qa/node_modules/playwright-core");
const base="https://app.liftorbit.app";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
async function verifyMultibatch() {
 const startTime="08:00";
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const request=async(path,method="GET",body=null)=>page.evaluate(async({path,method,body})=>{
   const r=await fetch(path,{method,credentials:"same-origin",headers:{"Content-Type":"application/json"},...(body===null?{}:{body:JSON.stringify(body)})});
   return {status:r.status,data:await r.json().catch(()=>null)};
 },{path,method,body});
 const registered=await request("/api/auth/register","POST",{email:"packing-multi-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Isolated multi-batch early fit QA"});
 assert.equal(registered.status,200,"isolated QA registration");
 const date=new Date();date.setUTCDate(date.getUTCDate()+2);while([0,5,6].includes(date.getUTCDay()))date.setUTCDate(date.getUTCDate()+1);
 const day=date.toISOString().slice(0,10);
 const id="prj_split_"+randomUUID().replaceAll("-","").slice(0,13);
 const requirement=(resource_type,resource_ref)=>({resource_type,match_mode:"specific",resource_ref,resource_refs:[resource_ref],quantity:1,unit:"pcs",...(resource_type==="employee"?{consumption_rule:"during_operation"}:{})});
 // Seven-stage ceramic workflow, including actual order-to-order changeovers.
 // First batch: 13+75+12+10+70+30=210 minutes, ready at 11:30.
 const stages=[
  ["PRESS","OP_PRESS","Pressing","pressing",13,true],
  ["DRY","OP_DRY","Drying","drying",75,false],
  ["GLAZE","OP_GLAZE","Glazing","glazing",12,true],
  ["PRINT","OP_DECOR","Digital decoration","decoration",10,true],
  ["FIRE","OP_FIRE","Firing","firing",70,false],
  ["SORT","OP_SORT","Сортировка и контроль","sorting",30,true],
  ["PACK","OP_PACK","Упаковка","packaging",30,true]
 ];
 const equipment=stages.map(([id,op,name,kind,duration])=>({id,__ppid:id,name:"QA "+name,kind,capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:duration}}));
 const employees=stages.filter(s=>s[5]).map(([id,op,name])=>({id:"E_"+id,name:"QA "+name+" operator",role:"operator",shift:"day"}));
 const orders=[400,200,400].map((quantity,i)=>({id:"QA-"+(i+1),quantity,area:quantity,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:String(i)}}));
 const model={scheduler_mode:"resource",quantity_unit:"m2",start:day+"T"+startTime+":00",equipment,autoclaves:structuredClone(equipment),employees,shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},orders,technical_processes:[{id:"P",name:"QA ceramic seven-stage flow",operations:stages.map(([id,op,name,kind,duration,staff],i)=>({id:op,name,sequence:i+1,duration_min:duration,resource_requirements:[requirement("equipment",id),...(staff?[requirement("employee","E_"+id)]:[])]}))}],materials:[],constraints:[],setup_rules:[{id:"QA_COLOR_SETUP",equipment_ref:"*",setup_parameter:"color",from_state:"*",to_state:"*",duration_min:10,employee_count:0}]};
 assert.equal((await request("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Isolated multi-batch early fit QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id}})).status,200);
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(id=>localStorage.getItem("prodplan.project.active.v2")===id&&typeof model==="object"&&model?.orders?.length===3,id,{timeout:40000});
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
 assert.ok(persisted&&persisted.orders?.length===3&&persisted.orders.reduce((s,o)=>s+Number(o.quantity),0)===1000,"exact synthetic quantity persisted");
 console.log("QA_MODEL_TIMING",JSON.stringify({start:persisted.start,equipment:(persisted.equipment||persisted.autoclaves||[]).map(e=>({id:e.id,capacity:e.capacity,timing_profile:e.timing_profile,performance:e.performance,performance_unit:e.performance_unit})),operations:persisted.technical_processes?.[0]?.operations?.map(o=>({id:o.id,name:o.name,duration_min:o.duration_min}))}));
 assert.equal(persisted.setup_rules?.[0]?.id,"QA_COLOR_SETUP","known changeover schema persisted");
 assert.equal(new Set(persisted.orders.map(o=>o.parameters?.color)).size,3,"distinct changeover states persisted");
 console.log("QA_SETUP_INPUT_CONFIRMED",JSON.stringify({ruleCount:persisted.setup_rules.length,stateCount:new Set(persisted.orders.map(o=>o.parameters?.color)).size}));
 const opt=page.locator("#opt");await opt.waitFor({state:"visible"});
 const posted=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/plan"&&r.request().method()==="POST",{timeout:30000});
 await opt.click();assert.ok((await posted).status()<400,"optimizer request accepted");
 let final;
 let previousPhase=null;
 for(let i=0;i<200;i++){
   const p=await request("/api/plan-progress");
   const phase=String(p.data?.phase||"");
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
   await page.waitForTimeout(1000);
 }
 assert.ok(final,"valid native optimization completed");
 const rows=final.operations||[];
 assert.ok(rows.length>=35,"At least five complete seven-stage batches");
 const pack=rows.filter(r=>r.operation_id==="OP_PACK");
 const sort=rows.filter(r=>r.operation_id==="OP_SORT");
 assert.ok(pack.length>=5,"Multiple final packing batches");
 const sameBatch=(a,b)=>a.order===b.order&&a.batch_id===b.batch_id;
 const shared=(a,b)=>["equipment_ids","employee_ids"].some(k=>(a[k]||[]).some(id=>(b[k]||[]).includes(id)));
 const reservations=[...rows,...(final.setup_operations||[])];
 const setups=reservations.filter(r=>r.is_setup===true||r.phase==="setup"||r.type==="setup");
 console.log("QA_SETUP_OUTPUT",JSON.stringify({setupRows:setups.length,reported:final.setup_operation_count??null,detached:final.setup_operations?.length??0,production:rows.filter(r=>!r.is_setup).length}));
 assert.ok(setups.length>0,"Fixture must produce real changeovers");
 const windows=[];
 for(let dayIndex=0;dayIndex<=Math.ceil(final.duration_minutes/1440)+1;dayIndex++){
  windows.push([dayIndex*1440,dayIndex*1440+240],[dayIndex*1440+300,dayIndex*1440+540]);
 }
 const opportunities=[];
 for(const p of pack){
  const chain=rows.filter(r=>sameBatch(r,p)&&!r.is_setup&&r.phase!=="setup"&&r.type!=="setup"&&r.sequence<p.sequence);
  assert.ok(chain.length>=6,"Full predecessor chain");
  const actualReady=Math.max(...chain.map(r=>r.end_min));
  // Preserve all preceding production/setup reservations on the same machine;
  // do not suggest moving an operation across a configuration transition.
  const previousMachine=reservations.filter(r=>r!==p&&(r.equipment_ids||[]).some(id=>(p.equipment_ids||[]).includes(id))&&r.end_min<=p.start_min+1e-8);
  const ready=Math.max(actualReady,...previousMachine.map(r=>r.end_min));
  const busy=reservations.filter(r=>r!==p&&shared(r,p));
  const duration=Number(p.duration_min);
  const starts=[ready,...windows.map(w=>w[0]),...busy.map(r=>r.end_min)].filter(s=>s>=ready-1e-8&&s<p.start_min-1e-8).sort((a,b)=>a-b);
  const earlier=starts.find(s=>windows.some(([a,b])=>s>=a-1e-8&&s+duration<=b+1e-8)&&!busy.some(r=>s<r.end_min-1e-8&&s+duration>r.start_min+1e-8));
  if(earlier!==undefined)opportunities.push({order:p.order,batch:p.batch,batch_id:p.batch_id,actualReady,ready,start:p.start_min,end:p.end_min,earlier,quantity:p.batch_quantity});
 }
 console.log("CERAMIC_REAL_SETUP_AUDIT",JSON.stringify({count:rows.length,setupCount:setups.length,pack:pack.length,sort:sort.length,first:pack.slice().sort((a,b)=>a.start_min-b.start_min).slice(0,5).map(p=>({order:p.order,batch:p.batch,start:p.start_min,end:p.end_min,quantity:p.batch_quantity,ready:Math.max(...rows.filter(r=>sameBatch(r,p)&&!r.is_setup&&r.sequence<p.sequence).map(r=>r.end_min))})),opportunities}));
 assert.equal(opportunities.length,0,"Every terminal packing operation uses an available earlier contiguous slot when possible");
 console.log("CERAMIC_REAL_SETUP_EARLY_FIT_PASS");
 await page.close();
}
try { await verifyMultibatch(); } finally { await browser.close(); }
