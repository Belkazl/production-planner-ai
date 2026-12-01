import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-operation-split-qa/node_modules/playwright-core");
const base="https://app.liftorbit.app";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
async function verifyOrigin(scenario) {
 const startTime=scenario.origin||"08:00";
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const request=async(path,method="GET",body=null)=>page.evaluate(async({path,method,body})=>{
   const r=await fetch(path,{method,credentials:"same-origin",headers:{"Content-Type":"application/json"},...(body===null?{}:{body:JSON.stringify(body)})});
   return {status:r.status,data:await r.json().catch(()=>null)};
 },{path,method,body});
 const registered=await request("/api/auth/register","POST",{email:"packing-multi-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Isolated multi-batch early fit QA"});
 assert.equal(registered.status,200,"isolated QA registration");
 const date=new Date();date.setUTCDate(date.getUTCDate()+2);while([0,5,6].includes(date.getUTCDay()))date.setUTCDate(date.getUTCDate()+1);
 const day="2026-11-30";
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
 // The earlier verified setup-aware regression used 12 orders and 14
 // machines. Preserve that input contract and exercise 144 complete batches.
 const equipment=[...stages.map(([id,op,name,kind])=>({id,name:"QA "+name,kind,capacity:200,capacity_unit:"m2"})),...stages.map(([id,op,name,kind])=>({id:id+"_ALT",name:"QA alternate "+name,kind,capacity:200,capacity_unit:"m2"}))];
 const employees=stages.filter(s=>s[5]).map(([id,op,name])=>({id:"E_"+id,name:"QA "+name+" operator",shift:"day"}));
 const orders=Array.from({length:2},(_,i)=>({id:"QA-"+(i+1),quantity:scenario.single?200:2000,unit:"m2",technical_process_id:"P",parameters:{color:String(i%4)}}));
 const model={scheduler_mode:"resource",start:day+"T"+startTime+":00",equipment,employees,shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},orders,technical_processes:[{id:"P",name:"QA ceramic seven-stage flow",operations:stages.map(([id,op,name,kind,duration,staff],i)=>({id:op,name,sequence:i+1,setup_parameter:'color',duration_min:duration,resource_requirements:[{resource_type:"equipment",resource_ref:id,resource_refs:[id],match_mode:"specific",quantity:1},...(staff?[{resource_type:"employee",resource_ref:"E_"+id,resource_refs:["E_"+id],match_mode:"specific",quantity:1}]:[])]}))}],materials:[],setup_rules:["0","1","2","3"].flatMap(from=>["0","1","2","3"].filter(to=>to!==from).map(to=>({id:"QA_COLOR_SETUP_"+from+to,equipment_ref:"*",setup_parameter:"color",from_state:from,to_state:to,duration_min:10,employee_count:0})))};
 if(scenario.weekly)model.shift_calendars={day:{days:[1,2,3,4,5],start:"08:00",end:"17:00",breaks:[["12:00","13:00"]]}};
 if(scenario.noSetups)model.setup_rules=[];
 if(scenario.explicit)for(const o of model.technical_processes[0].operations)o.allow_interrupt=["OP_SORT","OP_PACK"].includes(o.id);
 if(scenario.single)for(const o of model.technical_processes[0].operations){const req=o.resource_requirements.find(r=>r.resource_type==="equipment");req.resource_refs=[req.resource_ref];}
 assert.equal((await request("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Isolated multi-batch early fit QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id}})).status,200);
 const state=await request("/api/model");
 const persisted=state.data?.model;
 assert.ok(persisted&&persisted.orders?.length===2&&persisted.orders.reduce((s,o)=>s+Number(o.quantity),0)===(scenario.single?400:4000),"exact synthetic quantity persisted");
 console.log("QA_MODEL_TIMING",JSON.stringify({start:persisted.start,equipment:(persisted.equipment||persisted.autoclaves||[]).map(e=>({id:e.id,capacity:e.capacity,timing_profile:e.timing_profile,performance:e.performance,performance_unit:e.performance_unit})),operations:persisted.technical_processes?.[0]?.operations?.map(o=>({id:o.id,name:o.name,duration_min:o.duration_min}))}));
 assert.equal(persisted.setup_rules?.length,scenario.noSetups?0:12,"all directional color changeovers persisted");
 assert.equal(new Set(persisted.orders.map(o=>o.parameters?.color)).size,2,"distinct changeover states persisted");
 console.log("QA_SETUP_INPUT_CONFIRMED",JSON.stringify({ruleCount:persisted.setup_rules.length,stateCount:new Set(persisted.orders.map(o=>o.parameters?.color)).size}));
 const started=await request("/api/plan","POST",{generations:2,population:4,objective:"duration",seed:1729,__pp_async_start:true});
 assert.equal(started.status,202,"direct quick optimizer accepted");
 assert.equal(started.data?.started,true,"optimizer started");
 let final;
 let previousPhase=null;
 for(let i=0;i<360;i++){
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

 const rows=(final.operations||[]).filter(r=>!r.is_setup&&r.phase!=="setup"&&r.type!=="setup");
 const first=Math.min(...rows.filter(r=>r.operation_id==="OP_PRESS").map(r=>Number(r.start_min)));
 const expected=scenario.origin==="00:00"?480:0;
 const breaks=rows.filter(r=>r.work_intervals?.length>1).length;
 const setupCount=(final.operations||[]).filter(r=>r.is_setup||r.phase==="setup"||r.type==="setup").length;
 const wallTime=new Date(new Date(persisted.start+"Z").getTime()+first*60000).toISOString();
 const ok=Math.abs(first-expected)<3e-6&&rows.length===(scenario.single?14:140);
 console.log("CALENDAR_ORIGIN_QA_RESULT",JSON.stringify({name:scenario.name,origin:persisted.start,shift:persisted.shifts,weekly:!!persisted.shift_calendars,firstOffset:first,firstAt:wallTime,expected,operations:rows.length,breaks,setupCount,valid:final.valid,ok}));
 await page.close();
 return ok;
}
try{
 let ok=true;
 for(const scenario of [
  {name:"daily-20-batches",explicit:true},
  {name:"weekly-20-batches",weekly:true,explicit:true},
  {name:"weekly-single-batch",weekly:true,single:true,explicit:true},
  {name:"weekly-no-setup",weekly:true,noSetups:true,explicit:true},
  {name:"midnight-origin",weekly:true,origin:"00:00",explicit:true}
 ]){
  try{if(!await verifyOrigin(scenario))ok=false}
  catch(e){ok=false;console.log("CALENDAR_ORIGIN_CASE_FAILURE",scenario.name,String(e.message).slice(0,200))}
 }
 if(!ok)process.exitCode=1;
}finally{await browser.close()}
