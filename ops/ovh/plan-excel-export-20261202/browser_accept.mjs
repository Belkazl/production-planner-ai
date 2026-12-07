import "./shortage.test.mjs";
import {chromium} from "playwright-core";
import {writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {patchPreview} from "./patch.mjs";
const installed=process.env.PP_PLAN_EXCEL_LIVE==="1";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const browser=await chromium.launch({headless:true,channel:"chrome",
 args:["--no-sandbox","--disable-dev-shm-usage"]});
const page=await browser.newPage({viewport:{width:1700,height:950},acceptDownloads:true});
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

 const model={
  scheduler_mode:"resource",start:"2026-11-17T08:00:00",quantity_unit:"m2",
  equipment,employees,shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},
  orders:ids.map((id,i)=>({id,quantity:[35.25,40,25,45,30,38][i],unit:"m2",technical_process_id:"PROC",parameters:{color:String(i%4)},...(i===0?{ship_by:"2026-11-18T16:00"}:{})})),
  technical_processes:[{id:"PROC",name:"Seven ceramic stages",operations:
   Array.from({length:7},(_,i)=>({id:"STEP-"+i,name:kinds[operationEquipment[i]],sequence:i+1,duration_min:10,
    resource_requirements:[resource("equipment","EQ-"+operationEquipment[i]),resource("employee","EMP-"+(i%6))]}))}],
  materials:[{id:"MAT-0",name:"Глазурь & pigment",unit:"kg",initial_stock:1000,deliveries:[{at:"2026-11-17T10:00:00",quantity:25.5}]},{id:"MAT-1",name:"Unused",unit:"kg",initial_stock:0}],
  setup_rules:[{id:"COLOR",equipment_ref:"*",setup_parameter:"color",from_state:"*",to_state:"*",duration_min:10,employee_count:0}]
 };
 const ops=[
  {order:"2601",batch_id:"2601.1",batch_quantity:35.25,operation_id:"STEP-0",operation_name:"=literal text & <test>",phase:"process",start_min:0,end_min:30,work_duration_min:25,work_intervals:[{start_min:0,end_min:10},{start_min:15,end_min:30}],equipment_ids:["EQ-0"],employee_ids:["EMP-0","EMP-1"],resources:[{resource_type:"material",id:"MAT-0",quantity:12.34,unit:"kg"}]},
  {order:"2601",batch_id:"2601.1",batch_quantity:35.25,operation_id:"STEP-1",operation_name:"Drying",phase:"process",start_min:30,end_min:50,equipment_ids:["EQ-2"],employee_ids:["EMP-1"]},
  {order:"2602",operation_id:"SETUP",operation_name:"Changeover",is_setup:true,phase:"setup",start_min:30,end_min:45,equipment_ids:["EQ-0"],employee_ids:["EMP-0"]},
  {order:"2602",batch_id:"2602.1",batch_quantity:40,operation_id:"STEP-0",operation_name:"Pressing",phase:"process",start_min:45,end_min:65,equipment_ids:["EQ-0"],employee_ids:["EMP-0"],resources:[{resource_type:"material",id:"MAT-0",quantity:5.66,unit:"kg"}]},
  {order:"2602",operation_id:"BREAK",operation_name:"Break",phase:"break",is_break:true,start_min:65,end_min:70,equipment_ids:["EQ-0"]}
 ];
 const plan={ok:true,valid:true,partial:false,_revision:10,start:model.start,finish:"2026-11-17T09:10:00",
  duration_minutes:70,batch_count:2,operator_wait_minutes:5,machine_idle_minutes:19,
  operations:ops,generic_operations:ops.filter(o=>!o.is_setup),order_deadlines:[{order_id:"2601",deadline_min:1920,completion_min:50,late_minutes:0,status:"on_time"}],blocked_orders:[{order:"2606",reason:"Insufficient material",materials:[{id:"MAT-1",name:"Unused"}]}]};
 const project="qa-excel-"+randomUUID().replaceAll("-",""),name="Керамика & Excel";
 const projects=JSON.stringify([{id:project,name,model,revision:10,lastPlan:plan},{id:project+"-empty",name:"Empty project",model,revision:10,lastPlan:null}]);
 const db=await page.evaluate(async({projects,project})=>{
  const r=await fetch("/api/db-storage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({storage:{"prodplan.projects.v2":projects,"prodplan.project.active.v2":project}})});
  return r.status;
 },{projects,project});
 assert.equal(db,200);
 if(!installed)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),html=await response.text(),out=patchPreview(html);
  assert.notEqual(out,html);assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await page.reload({waitUntil:"domcontentloaded",timeout:60000});
 await page.waitForFunction(()=>window.__PP_PLAN_EXCEL_V1__?.version===1&&typeof model==="object"&&model?.orders?.length===6&&!!localStorage.getItem("prodplan.project.active.v2"),null,{timeout:45000});
 await page.waitForFunction(()=>window.__PP_STOP_DEBUG__?.().reconnecting===false,null,{timeout:45000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 // Use an isolated, deterministic fixture for all field and workbook checks.
 // Production result validation below then uses the actual optimizer output.
 await page.evaluate(({projects,project})=>{
  localStorage.setItem("prodplan.projects.v2",projects);localStorage.setItem("prodplan.project.active.v2",project);
  window.__ppOptimizationInFlight=false;window.__ppFreshRestartMode=false;window.__ppFreshRestartPending=false;
  window.__PP_PLAN_EXCEL_V1__.sync();
 },{projects,project});
 const button=page.locator("#ppExportPlanExcel"),lang=page.locator("#ppLanguageSelect");
 await lang.selectOption("en");await button.waitFor({state:"visible"});
 await page.waitForFunction(()=>!document.getElementById("ppExportPlanExcel").disabled&&document.getElementById("ppExportPlanExcel").textContent.trim()==="Export to Excel",null,{timeout:15000});
 const style=await page.evaluate(()=>{
  const a=document.getElementById("ppOptimizerStartOver"),b=document.getElementById("ppExportPlanExcel");
  const st=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {height:r.height,background:s.backgroundColor,radius:s.borderRadius,font:s.fontFamily,size:s.fontSize,classes:[...e.classList].filter(x=>x.startsWith("pp-sdk-"))}};
  return {a:st(a),b:st(b),buttons:document.querySelectorAll("#ppExportPlanExcel").length};
 });
 assert.equal(style.buttons,1);assert.ok(Math.abs(style.a.height-style.b.height)<1,JSON.stringify(style));assert.ok(parseFloat(style.b.radius)>=20,JSON.stringify(style));
 console.log("EXCEL_EXPORT_SDK_BUTTON_PASS",JSON.stringify(style));
 const snapshot=()=>page.evaluate(()=>({project:localStorage.getItem("prodplan.projects.v2"),active:localStorage.getItem("prodplan.project.active.v2"),saved:localStorage.getItem("prodplan.saved.plans.v2")}));
 const initial=await snapshot(),tmp=mkdtempSync(join(tmpdir(),"liftorbit-excel-"));
 try{
  async function checkFile(mode,language,expected){
   const before=await snapshot(),postCount=posts.length;
   const pending=page.waitForEvent("download",{timeout:20000});await button.click();
   const download=await pending;
   assert.match(download.suggestedFilename(),/\.xlsx$/i);
   assert.equal(await download.failure(),null);
   const path=join(tmp,mode+"-"+language+".xlsx");await download.saveAs(path);
   const exp=join(tmp,mode+"-"+language+".json");writeFileSync(exp,JSON.stringify(expected));
   const child=spawnSync("python3",["ops/ovh/plan-excel-export-20261202/verify_xlsx.py",path,exp,mode,language],{stdio:"inherit",timeout:45000});
   assert.equal(child.status,0,"Actual downloaded Excel workbook verification");
   assert.deepEqual(await snapshot(),before,"Downloading must not modify project data or saved plans");
   assert.equal(posts.length,postCount,"Downloading must not trigger optimization");
  }
  await checkFile("fixture","en",{name,model,plan});
 await page.locator("#planView .tabs > div").first().click();
 const demoPlan=structuredClone(plan);
 const demoModel=structuredClone(model);
 demoModel.materials[0].initial_stock=10;
 demoModel.materials[0].deliveries=[{at:"2026-11-17T08:20:00",quantity:25.5}];
 demoPlan.model_snapshot=demoModel;
 demoPlan.generic_schedule=true;
 demoPlan.batches=[];
 demoPlan.operations[0].start_min=30; demoPlan.operations[0].end_min=40;
 demoPlan.operations[0].materials=[{id:"MAT-0",quantity:12.34}];
 demoPlan.operations[0].work_intervals=[{start_min:30,end_min:40}];
 demoPlan.generic_operations=demoPlan.operations.filter(o=>!o.is_setup).map(o=>({...o,employee_ids:o.employee_ids||[]}));

 await page.evaluate(({projects,project,demoPlan})=>{
  const rows=JSON.parse(projects);rows.find(x=>x.id===project).lastPlan=demoPlan;
  localStorage.setItem("prodplan.projects.v2",JSON.stringify(rows));
  window.__ppTabPlan=demoPlan;renderPlan(demoPlan);window.__PP_PLAN_EXCEL_V1__.sync();
 },{projects,project,demoPlan});
 try{await page.locator("#ppMaterialShortageSummary").waitFor({state:"visible",timeout:12000})}catch(e){
  console.log("SHORTAGE_GANTT_STATE",await page.evaluate(()=>{
   const d=document.getElementById("ppGanttToolV2");
   return {mode:document.getElementById("planView")?.dataset.ppUnifiedGantt,hidden:d?.hidden,bars:d?.querySelectorAll(".pg2-bar").length,summary:!!document.getElementById("ppMaterialShortageSummary"),active:window.__PP_PLAN_EXCEL_V1__?.available(),errors:window.__PP_MATERIAL_SHORTAGES_V1__==null};
  }));throw e;
 }
 const mark=page.locator(".pp-material-marker").first();
 try{await mark.waitFor({state:"visible",timeout:12000})}catch(e){
  console.log("SHORTAGE_MARKER_STATE",await page.evaluate(()=>{
   const d=document.getElementById("ppGanttToolV2");
   return {gantt:window.__PP_UNIFIED_GANTT_V2__?.diagnostics,hidden:d?.hidden,bars:Array.from(d?.querySelectorAll(".pg2-bar")||[]).slice(0,8).map(x=>[x.__ppOperation?.operation_id,x.__ppOperation?.start_min,x.style.left,x.style.width]),summary:document.getElementById("ppMaterialShortageSummary")?.innerText};
  }));throw e;
 }
 await mark.click();
 const shortageDialog=page.locator("#ppMaterialShortageDialog");
 await shortageDialog.waitFor({state:"visible",timeout:12000});
 assert.match(await shortageDialog.innerText(),/Glaz|Глазурь/);
 assert.match(await shortageDialog.innerText(),/2.34/);
 assert.match(await shortageDialog.innerText(),/08:20/);
 await shortageDialog.getByRole("button",{name:"Close"}).click();
 await page.evaluate(({projects,plan})=>{
  localStorage.setItem("prodplan.projects.v2",projects);window.__ppTabPlan=plan;renderPlan({...plan,batches:[],generic_schedule:true});window.__PP_PLAN_EXCEL_V1__.sync();
 },{projects,plan});
 assert.equal(await page.locator(".pp-material-marker").count(),0);
 console.log("MATERIAL_SHORTAGE_GANTT_BROWSER_PASS");

 await page.evaluate(({projects,project,model})=>{
  const rows=JSON.parse(projects),p=rows.find(x=>x.id===project);
  p.lastPlan.model_snapshot=structuredClone(model);
  p.model.materials.push({id:"QA-BOX",name:"QA Shipping box",unit:"pcs",initial_stock:1,deliveries:[]});
  p.model.technical_processes[0].operations[0].resource_requirements.push({resource_type:"material",resource_ref:"QA-BOX",quantity:0.01,consumption_rule:"per_unit"});
  localStorage.setItem("prodplan.projects.v2",JSON.stringify(rows));window.__PP_PLAN_EXCEL_V1__.sync();
 },{projects,project,model});
 const preflight=page.locator("#ppMaterialPreflight");
 await preflight.locator("summary").click({timeout:15000});
 assert.match(await preflight.innerText(),/QA Shipping box.*Required at least 6 pcs.*Missing at least 5 pcs/);
 assert.equal(await button.isEnabled(),true,"Previously accepted plan remains exportable after edits");
 assert.equal(await page.evaluate(project=>{
  const p=JSON.parse(localStorage.getItem("prodplan.projects.v2")).find(x=>x.id===project);
  const workbook=window.__PP_PLAN_EXCEL_V1__.workbookData(p,p.lastPlan,"en");
  return workbook.find(x=>x.name==="Materials").rows.some(x=>x[0]==="QA-BOX");
 },project),false,"Edited stock must not affect historical workbook");
 await page.evaluate(projects=>{localStorage.setItem("prodplan.projects.v2",projects);window.__PP_PLAN_EXCEL_V1__.sync()},projects);
 await preflight.waitFor({state:"detached"});
 console.log("MATERIAL_SHORTAGE_EDITED_STOCK_WITH_ACCEPTED_PLAN_PASS");

  await lang.selectOption("ru");
  await page.waitForFunction(()=>document.getElementById("ppExportPlanExcel").textContent.trim()==="Экспорт в Excel",null,{timeout:10000});
  await checkFile("fixture","ru",{name,model,plan});
  await lang.selectOption("en");
  // A stale globally rendered plan must never be exported for an empty or
  // different project, nor while the optimizer is calculating.
  await page.evaluate(project=>{
   localStorage.setItem("prodplan.project.active.v2",project+"-empty");window.__ppTabPlan=JSON.parse(localStorage.getItem("prodplan.projects.v2"))[0].lastPlan;
   window.__PP_PLAN_EXCEL_V1__.sync();
  },project);
  assert.equal(await button.isDisabled(),true,"No accepted plan in another project");
  await page.evaluate(project=>{
   localStorage.setItem("prodplan.project.active.v2",project);window.__ppOptimizationInFlight=true;window.__PP_PLAN_EXCEL_V1__.sync();
  },project);
  assert.equal(await button.isDisabled(),true,"Do not export a running calculation");
  await page.evaluate(()=>{window.__ppOptimizationInFlight=false;window.__PP_PLAN_EXCEL_V1__.sync()});
  assert.equal(await button.isDisabled(),false);
  assert.deepEqual(await snapshot(),initial);
  console.log("EXCEL_EXPORT_PROJECT_ISOLATION_AND_READONLY_PASS");
  // Launch one real small calculation, wait for the application's accepted
  // result to be persisted, and download that exact result.
  await page.evaluate(()=>{window.__PP_OPTIMIZER_DEPTH__?.set("quick")});
  const firstPost=posts.length;
  await page.locator("#ppOptimizerStartOver").click({timeout:20000});
  await page.waitForFunction(()=>window.__ppFreshRestartPending===true||window.__PP_SSE_PROGRESS_V1__?.state?.active===true||window.__PP_SSE_PROGRESS_V1__?.state?.completed===true,null,{timeout:30000});
  try{
  await page.waitForFunction(({id,prior})=>{
   const data=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>p.id===id);
   const p=data?.lastPlan,ops=p?.operations||p?.generic_operations||[];
   return p&&p.valid!==false&&p.partial!==true&&ops.length>prior&&!window.__ppOptimizationInFlight&&window.__PP_PLAN_EXCEL_V1__.available();
  },{id:project,prior:plan.operations.length},{timeout:100000});
  }catch(error){
   const state=await page.evaluate(async()=>{
    const r=await fetch("/api/plan-progress"),p=await r.json().catch(()=>({}));
    return {http:r.status,running:p.running,success:p.success,phase:p.phase,error:typeof p.error==="string"?p.error.slice(0,120):null,valid:p.result?.valid,operations:p.result?.operations?.length};
   }).catch(()=>null);
   console.error("EXCEL_NATIVE_CALCULATION_DIAGNOSTIC",JSON.stringify({state,posts,responses,errors:errors.slice(-5)}));
   throw error;
  }
  assert.ok(posts.length>firstPost,"Native optimization was actually launched");
  const actual=await page.evaluate(id=>JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>p.id===id),project);
  assert.ok(actual.lastPlan.duration_minutes>0);
  await page.waitForFunction(()=>!document.getElementById("ppExportPlanExcel").disabled,null,{timeout:15000});
  await checkFile("actual","en",{name:actual.name,model:actual.model,plan:actual.lastPlan});
  assert.deepEqual(errors.filter(x=>!/Failed to fetch|NetworkError/i.test(x)),[]);
  console.log("PLAN_EXCEL_EXPORT_VERIFIED",JSON.stringify({language:["en","ru"],actualOperations:(actual.lastPlan.operations||actual.lastPlan.generic_operations).length,actualDuration:actual.lastPlan.duration_minutes,realDownload:true,nativeWorkbook:true,readOnly:true,projectIsolation:true}));
 }finally{rmSync(tmp,{recursive:true,force:true})}
}finally{try{await page.evaluate(async()=>{if(window.__PP_STOP_DEBUG__?.()?.running===true)await fetch("/api/optimizer-stop",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})})}catch{}await browser.close()}
