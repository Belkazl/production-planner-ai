import {chromium} from "playwright-core";
import {patchPreview,patchSource} from "./patch.mjs";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";

const base="https://app.liftorbit.app",live=process.env.PP_PLAN_TAB_LABELS_LIVE==="1";
assert.equal(patchPreview("<html>login</html>"),"<html>login</html>");assert.ok(patchSource("/* PP_GANTT_OPENAI_SDK_V1 */\nasync function ppAuthenticatedHandler(req){return new Response(\"\")}").includes("/* PP_PLAN_TAB_LABELS_V1 */"));
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox"]});
const page=await browser.newPage({viewport:{width:1640,height:940}});
const errors=[];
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
 orders:ids.map(id=>({id,technical_process_id:"QA_TP",quantity:80,unit:"m2"})),
 technical_processes:[{id:"QA_TP",name:"QA production"}],materials:[{id:"QA_MAT",name:"QA material",unit:"kg",initial_stock:1000,deliveries:[{at:"2026-10-05T12:00:00",quantity:500}]}]
};
function makePlan(duration=2880){
 const operations=Array.from({length:84},(_,i)=>({
  order:ids[i%12],start_min:i*30,end_min:i*30+25,is_setup:i<8,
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
  email:"plan-tabs-qa-"+randomUUID().replaceAll("-","")+"@liftorbit.invalid",
  password:randomBytes(25).toString("base64url"),company:"Disposable plan tab label QA"
 });
 assert.equal(created.status,200);
 const id="prj_gantt_"+randomUUID().replaceAll("-","").slice(0,12),plan=makePlan();
 const stored=await api("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Gantt style test",model,revision:7,lastPlan:plan}]),"prodplan.project.active.v2":id}});
 assert.equal(stored.status,200);
 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),html=await response.text(),out=patchPreview(html);
  assert(out.includes("PP_PLAN_TAB_LABELS_NATIVE_V2"),"Short labels must be part of the actual localization script");
  assert.notEqual(out,html);assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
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

 await page.waitForFunction(()=>window.__PP_PLAN_TAB_LABELS_V1__===true&&document.getElementById("ppLanguageUiJs")?.textContent.includes("PP_PLAN_TAB_LABELS_NATIVE_V2"),null,{timeout:15000});
 const verify=async(expected)=>{
  try{await page.waitForFunction(expected=>{
   const els=[...document.querySelectorAll("#planView .tabs > div")];
   return els.length===6&&els[0].textContent.trim()===expected[0]&&els[1].textContent.trim()===expected[1];
  },expected,{timeout:15000})}catch(e){console.log("PLAN_TAB_LABELS_DIAGNOSTICS",JSON.stringify(await page.evaluate(()=>({language:document.getElementById("ppLanguageSelect")?.value,labels:[...document.querySelectorAll("#planView .tabs > div")].map(e=>({label:e.textContent,html:e.outerHTML.slice(0,700)})),patched:document.getElementById("ppLanguageUiJs")?.textContent.includes("PP_PLAN_TAB_LABELS_NATIVE_V2")}))));throw e}
  const result=await tabs.allTextContents();
  assert.equal(result.length,6);
  assert.deepEqual(result.slice(0,2).map(s=>s.trim()),expected);
  console.log("PLAN_TAB_LABELS",JSON.stringify(result));
  return result.map(s=>s.trim());
 };
 await page.locator("#ppLanguageSelect").selectOption("en");
 const en=await verify(["Equipment","Employee"]);
 await tabs.nth(1).click();
 await page.waitForFunction(()=>window.__PP_UNIFIED_GANTT_V2__.activeMode===1,null,{timeout:15000});
 await tabs.nth(0).click();
 await page.waitForFunction(()=>window.__PP_UNIFIED_GANTT_V2__.activeMode===0,null,{timeout:15000});
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await verify(["Оборудование","Сотрудники"]);
 await page.locator("#ppLanguageSelect").selectOption("en");
 assert.deepEqual(await verify(["Equipment","Employee"]),en);
 await page.waitForTimeout(800);
 assert.deepEqual(await verify(["Equipment","Employee"]),en);
 assert.deepEqual(errors,[]);
 console.log("PLAN_TAB_LABELS_"+(live?"LIVE":"CANDIDATE")+"_PASS");
}finally{await browser.close()}
