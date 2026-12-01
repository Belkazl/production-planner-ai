import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.PP_SETUP_EDITOR_RESTORE_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const register=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Synthetic production surfaces QA"})})).status,{email:"production-surfaces-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url")});
 assert.equal(register,200);
 // Open a valid synthetic project, since the empty-account Projects screen
 // hides the planner chat until a project is active.
 const id="prj_units_"+randomUUID().replaceAll("-","").slice(0,13);
 const seeded=await page.evaluate(async id=>{
  const model={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-11-25T00:00:00",
   equipment:[{id:"M1",__ppid:"M1",name:"Тестовый пресс",kind:"press",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}},{id:"M2",__ppid:"M2",name:"Тестовая печь",kind:"oven",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}}],
   orders:[{id:"2601",quantity:200,area:200,unit:"m2",technical_process_id:"P",parameters:{color:"A"}},{id:"2602",quantity:200,area:200,unit:"m2",technical_process_id:"P",parameters:{color:"B"}}],
   employees:[{id:"E1",name:"Synthetic operator",role:"operator",shift:"day"}],materials:[{id:"M",name:"Synthetic powder",unit:"kg",initial_stock:10000,deliveries:[]},{id:"MAT2",name:"Synthetic boxes",unit:"pcs",initial_stock:10000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[{id:"SETUP_QA",equipment_ref:"M1",setup_parameter:"color",from_state:"A",to_state:"B",duration_min:10,employee_count:0}],
   technical_processes:[{id:"P",name:"Synthetic process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,setup_parameter:"color",allow_interrupt:false,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"},{id:"R3",resource_type:"material",match_mode:"specific",resource_ref:"M",resource_refs:["M"],quantity:1,unit:"kg",consumption_rule:"per_m2"}]},{id:"OP2",name:"Fire",sequence:2,duration_min:10,allow_interrupt:false,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M2",resource_refs:["M2"],quantity:1,unit:"pcs"}]}]}]};
  model.autoclaves=structuredClone(model.equipment);
  const storage={"prodplan.projects.v2":JSON.stringify([{id,name:"Synthetic production surfaces QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id};
  return (await fetch("/api/db-storage",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({storage})})).status;
 },id);
 assert.equal(seeded,200);
 const errors=[];page.on("pageerror",e=>errors.push(String(e.stack||e).split("\n").slice(0,4).join("\n").slice(0,1000)));
 const ready=async()=>{await page.reload({waitUntil:"domcontentloaded",timeout:45000});await page.waitForFunction(()=>window.__PP_LANGUAGE__?.installed&&window.__PP_PRODUCTION_SDK_SURFACES_V1__&&typeof model==="object"&&model?.orders?.length>=1,null,{timeout:30000});await page.locator("#ppLanguageSelect").selectOption("en");if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click()};
 const analytics=()=>page.locator(".side .item").filter({hasText:/^(Analytics|Аналитика)$/});
 const scenarios=()=>page.locator(".side .item").filter({hasText:/^(Scenarios|Сценарии)$/});
 if(!live)await page.route("**/",async route=>{
   if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
   const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
   assert.notEqual(out,old,"authenticated page must receive the restored setup editor");assert.equal(patchPreview(out),out);
   await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await ready();

 const request=(path,method="GET",body)=>page.evaluate(async({path,method,body})=>{
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 },{path,method,body});
 const nav=label=>page.locator(".side .item").filter({hasText:label});
 const section=page.locator("#sectionView");



 const modelNow=async()=>{const r=await request("/api/model");assert.equal(r.status,200);assert.ok(r.data?.model);return r.data.model};
 const equipment=async()=>{await nav(/^(Equipment|Оборудование)$/).click();await page.locator("#ppSetupRuleEditor").waitFor({state:"visible"});};
 const setup=page.locator("#ppSetupRuleEditor");
 const rows=setup.locator("tr[data-setup-rule]");
 const field=(i,name)=>rows.nth(i).locator('[data-setup-field="'+name+'"]');
 const save=async(button)=>{const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/project/model/import"&&r.request().method()==="POST",{timeout:30000});await button.click();assert.ok((await response).ok(),"native save request accepted");};
 const waitModel=async(predicate)=>{for(let n=0;n<40;n++){const m=await modelNow();if(predicate(m))return m;await page.waitForTimeout(300)}throw Error("model changes not persisted")};
 await equipment();
 assert.equal(await rows.count(),1);
 assert.equal(await field(0,"setup_parameter").inputValue(),"color");
 assert.equal(await field(0,"duration_min").inputValue(),"10");
 await field(0,"duration_min").fill("15");
 await field(0,"employee_ref").selectOption("E1");
 await field(0,"employee_count").fill("1");
 await setup.locator("[data-setup-add]").click();
 assert.equal(await rows.count(),2);
 await field(1,"equipment_ref").selectOption("M1");
 await field(1,"setup_parameter").fill("color");
 await field(1,"from_state").fill("B");
 await field(1,"to_state").fill("A");
 await field(1,"duration_min").fill("20");
 await field(1,"employee_ref").selectOption("E1");
 await field(1,"employee_count").fill("1");
 await save(setup.locator("[data-setup-save]"));
 const saved=await waitModel(m=>m.setup_rules?.length===2&&m.setup_rules[0].duration_min===15);
 assert.equal(saved.setup_rules[0].id,"SETUP_QA");
 assert.equal(saved.setup_rules[0].employee_ref,"E1");
 assert.equal(saved.setup_rules[0].employee_count,1);
 assert.equal(saved.setup_rules[1].from_state,"B");
 assert.equal(saved.setup_rules[1].to_state,"A");
 assert.equal(saved.setup_rules[1].duration_min,20);
 assert.equal(saved.orders.length,2);
 assert.equal(saved.technical_processes[0].operations[0].setup_parameter,"color");
 console.log("SETUP_EDITOR_SAVED",JSON.stringify(saved.setup_rules));
 await ready();await equipment();
 assert.equal(await rows.count(),2);
 assert.equal(await field(0,"duration_min").inputValue(),"15");
 assert.equal(await field(1,"duration_min").inputValue(),"20");
 // Test validation and deletion without touching existing rules.
 await setup.locator("[data-setup-add]").click();
 await field(2,"duration_min").fill("-1");
 await setup.locator("[data-setup-save]").click();
 await page.waitForTimeout(500);
 assert.equal((await modelNow()).setup_rules.length,2);
 await rows.nth(2).locator("[data-setup-delete]").click();
 await setup.locator("[data-setup-add]").click();
 await field(2,"equipment_ref").selectOption("M2");
 await field(2,"setup_parameter").fill("color");
 await field(2,"from_state").fill("A");
 await field(2,"to_state").fill("B");
 await field(2,"duration_min").fill("5");
 await field(2,"forbidden").selectOption("1");
 await save(setup.locator("[data-setup-save]"));
 await waitModel(m=>m.setup_rules?.length===3&&m.setup_rules[2].forbidden===true);
 await ready();await equipment();
 assert.equal(await rows.count(),3);
 assert.equal(await field(2,"forbidden").inputValue(),"1");
 await rows.nth(2).locator("[data-setup-delete]").click();
 await save(setup.locator("[data-setup-save]"));
 await waitModel(m=>m.setup_rules?.length===2);
 await nav(/^(Production|Производство)$/).click();
 const first=section.locator('[data-op][data-id="OP"]'),second=section.locator('[data-op][data-id="OP2"]');
 await first.locator('[data-of="setup_parameter"]').waitFor({state:"visible"});
 assert.equal(await first.locator('[data-of="setup_parameter"]').inputValue(),"color");
 assert.equal(await second.locator('[data-of="setup_parameter"]').inputValue(),"");
 await second.locator('[data-of="setup_parameter"]').selectOption("color");
 await save(section.locator("[data-save]"));
 await waitModel(m=>m.technical_processes[0].operations[1].setup_parameter==="color");
 await ready();await nav(/^(Production|Производство)$/).click();
 await second.locator('[data-of="setup_parameter"]').waitFor({state:"visible"});
 assert.equal(await second.locator('[data-of="setup_parameter"]').inputValue(),"color");
 await second.locator('[data-of="setup_parameter"]').selectOption("");
 await save(section.locator("[data-save]"));
 const modelFinal=await waitModel(m=>!m.technical_processes[0].operations[1].setup_parameter);
 assert.equal(modelFinal.technical_processes[0].operations[0].setup_parameter,"color");
 assert.equal(modelFinal.technical_processes[0].operations[0].allow_interrupt,false);
 assert.equal(modelFinal.setup_rules.length,2);
 const started=await request("/api/plan","POST",{generations:2,population:4,seed:1729,objective:"duration",__pp_async_start:true});
 assert.equal(started.status,202,"native optimizer accepted the restored editor model");
 let plan;
 for(let n=0;n<90;n++){const r=await request("/api/plan-progress");if(r.data?.result?.valid&&r.data.running!==true){plan=r.data.result;break}if(r.data?.running!==true&&["failed","invalid","timed_out"].includes(r.data?.phase))throw Error("Native setup optimization failed: "+r.data.phase);await page.waitForTimeout(1000)}
 assert.ok(plan?.valid,"setup rule changes are accepted by the optimizer");
 const all=[...(plan.operations||[]),...(plan.setup_operations||[]),...(plan.generic_operations||[])];
 const setups=all.filter(r=>r.is_setup===true||r.phase==="setup"||r.type==="setup");

 console.log("SETUP_EDITOR_ACTUAL_TRANSITIONS",JSON.stringify({
  start:modelFinal.start,
  rules:modelFinal.setup_rules.map(r=>({id:r.id,equipment_ref:r.equipment_ref,parameter:r.setup_parameter,from:r.from_state,to:r.to_state,duration:r.duration_min,employee:r.employee_ref,count:r.employee_count})),
  operations:modelFinal.technical_processes.map(p=>p.operations.map(o=>({id:o.id,parameter:o.setup_parameter,allow_interrupt:o.allow_interrupt,duration:o.duration_min}))),
  rows:[["operations",plan.operations||[]],["setup_operations",plan.setup_operations||[]],["generic_operations",plan.generic_operations||[]]].map(([source,rows])=>({source,rows:rows.map(r=>Object.fromEntries(["order","batch_id","operation_id","phase","type","is_setup","setup_rule_id","setup_parameter","from_state","to_state","duration_min","start_min","end_min","employee_ids","equipment_ids"].filter(k=>r[k]!==undefined).map(k=>[k,r[k]])))}))
 }));
 assert.ok(setups.length>0,"actual setup rows exist");
 assert.ok(setups.every(r=>[15,20].some(d=>Math.abs(Number(r.duration_min)-d)<1e-5)),"setup duration comes from saved rule");
 assert.ok(setups.every(r=>r.employee_ids?.includes("E1")),"setup uses selected employee");
 assert.equal((plan.operations||[]).filter(r=>!r.is_setup&&r.phase!=="setup"&&r.type!=="setup").length,4,"original batches and operations preserved");
 console.log("SETUP_EDITOR_OPTIMIZER_PASS",JSON.stringify({rules:modelFinal.setup_rules.length,setupDurations:[...new Set(setups.map(r=>r.duration_min))],operations:4}));
 assert.deepEqual(errors,[],"no browser exceptions");
 console.log("SETUP_EDITOR_ACCEPTED");
 await page.close();
}finally{await browser.close()}
