import {chromium} from "playwright-core";
import {patchPreview,patchSource} from "./patch.mjs";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";

const base="https://app.liftorbit.app",live=process.env.PP_PLAN_OVERVIEW_LIVE==="1";
assert.equal(patchPreview("<html>login</html>"),"<html>login</html>");assert.ok(patchSource("/* PP_GANTT_OPENAI_SDK_V1 */\nasync function ppAuthenticatedHandler(req){return new Response(\"\")}").includes("/* PP_PLAN_OVERVIEW_DETAILS_V1 */"));
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox"]});
const page=await browser.newPage({viewport:{width:1900,height:1000}});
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
 orders:ids.map((id,i)=>({id,technical_process_id:"QA_TP",quantity:80,unit:"m2",...(i<2?{ship_by:"2026-10-07T08:00:00"}:{})})),
 technical_processes:[{id:"QA_TP",name:"QA production"}],materials:[{id:"QA_MAT",name:"QA material",unit:"kg",initial_stock:1000,deliveries:[{at:"2026-10-05T12:00:00",quantity:500}]}]
};
function makePlan(duration=2880){
 const operations=Array.from({length:84},(_,i)=>({
  order:ids[i%12],start_min:i*30+0.27945,end_min:i*30+25.27945,is_setup:i<8,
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
  email:"plan-overview-qa-"+randomUUID().replaceAll("-","")+"@liftorbit.invalid",
  password:randomBytes(25).toString("base64url"),company:"Disposable plan overview QA"
 });
 assert.equal(created.status,200);
 const id="prj_gantt_"+randomUUID().replaceAll("-","").slice(0,12),plan=makePlan();
 const stored=await api("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Gantt style test",model,revision:7,lastPlan:plan}]),"prodplan.project.active.v2":id}});
 assert.equal(stored.status,200);
 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),html=await response.text(),out=patchPreview(html);
  assert(out.includes("ppPlanOverviewDetailsJs"),"Planning overview runtime missing");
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


 await page.waitForFunction(()=>window.__PP_PLAN_OVERVIEW_DETAILS_V1__?.layout&&window.__PP_PLAN_OVERVIEW_DETAILS_V1__?.details,null,{timeout:20000}).catch(async e=>{
  console.log("PLAN_OVERVIEW_LAYOUT_DIAGNOSTICS",JSON.stringify(await page.evaluate(()=>({
   state:window.__PP_PLAN_OVERVIEW_DETAILS_V1__,children:[...document.getElementById("planView").children].map(el=>({id:el.id,cls:el.className})),
   metricParents:["dur","cycles","waitKpi","idleKpi"].map(id=>{let el=document.getElementById(id);return Array.from({length:5},()=>{const x=el;el=el?.parentElement;return x?{id:x.id,cls:x.className,tag:x.tagName}:null})})
  }))));throw e;
 });
 await page.locator("#ppLanguageSelect").selectOption("en");
 const layout=()=>page.evaluate(()=>{
  const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
  const card=document.querySelector("#ppPlanOverview .pp-plan-kpi-card"),controls=document.getElementById("ppPlanOverviewControls");
  return {range:getComputedStyle(document.getElementById("range")).display,card:rect(card),controls:rect(controls),toolbar:rect(document.querySelector("#planView .toolbar")),
   metrics:["dur","cycles","waitKpi","idleKpi"].map(id=>({id,count:document.querySelectorAll("#"+id).length,inCard:card.contains(document.getElementById(id)),text:document.getElementById(id).textContent,rect:rect(document.getElementById(id))})),
   validator:!!document.getElementById("validator"),validatorOutsideKpi:!card.contains(document.getElementById("validator")),originalPanel:card.classList.contains("panel"),remainingPanels:document.querySelectorAll("#planView .krow > .panel").length,start:document.getElementById("ppPlanningStartDate").value};
 });
 await page.evaluate(plan=>renderKpisWithDelta(plan),plan);
 let l=await layout();
 assert.notEqual(l.range,"none");
 assert.equal(await page.locator("#range").innerText(),"05.10.2026 08:00 — 07.10.2026 08:00");
 for(const [id,value] of [["ppPlanningStartDate","2026-10-05"],["ppPlanningStartTime","08:00"]]){
  const field=page.locator("#"+id);assert.equal(await field.inputValue(),value);
  const sdk=field.locator("+ .pp-dt-root");
  assert(await sdk.count()?await sdk.isVisible():await field.isVisible(),"Planning date/time control must remain visible: "+id);
 }
 async function verifyCompactPlanningStart(){
  const row=page.locator("#ppPlanningStart");
  await row.locator(".pp-dt-date-trigger").waitFor({state:"visible"});
  await row.locator(".pp-dt-time-trigger").waitFor({state:"visible"});
  const dimensions=await row.evaluate(el=>{
   const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,width:r.width,height:r.height}};
   const measure=(selector,pattern)=>{
    const trigger=el.querySelector(selector);
    const walker=document.createTreeWalker(trigger,NodeFilter.SHOW_TEXT);
    let node,value=null;
    while(node=walker.nextNode()){
     if(pattern.test(node.textContent.trim())){
      const r=document.createRange();r.selectNodeContents(node);value={...rect(r),text:node.textContent.trim()};break;
     }
    }
    const icon=trigger.querySelector("svg");
    return {...rect(trigger),text:value,icon:icon?rect(icon):null,scrollWidth:trigger.scrollWidth,clientWidth:trigger.clientWidth};
   };
   return {row:rect(el),date:measure(".pp-dt-date-trigger",/^\d{2}\.\d{2}\.\d{4}$/),time:measure(".pp-dt-time-trigger",/^\d{2}:\d{2}$/),
    label:rect(el.querySelector(".pp-planning-start-label")),now:rect(el.querySelector("#ppPlanningStartNow")),apply:rect(el.querySelector("#ppPlanningStartApply"))};
  });
  for(const field of [dimensions.date,dimensions.time]){
   assert(field.text&&field.icon,JSON.stringify(dimensions));
   assert(field.text.x>=field.x-1&&field.text.right<=field.right+1,JSON.stringify(dimensions));
   assert(field.icon.x>=field.x-1&&field.icon.right<=field.text.x+1,JSON.stringify(dimensions));
   assert(field.width<=field.text.width+field.icon.width+60,JSON.stringify(dimensions));
   assert(field.scrollWidth<=field.clientWidth+1,JSON.stringify(dimensions));
   assert(field.height>=38,JSON.stringify(dimensions));
  }
  assert(dimensions.date.width>dimensions.time.width,JSON.stringify(dimensions));
  assert(dimensions.date.width<150&&dimensions.time.width<115,JSON.stringify(dimensions));
  // At the desktop viewport the original four controls must be on one row.
  assert(Math.abs(dimensions.apply.y-dimensions.date.y)<3&&Math.abs(dimensions.now.y-dimensions.date.y)<3,JSON.stringify(dimensions));
  assert(dimensions.apply.right<=dimensions.row.right+1,JSON.stringify(dimensions));
  console.log("PLAN_OVERVIEW_COMPACT_DATE_TIME_PASS",JSON.stringify(dimensions));
 }
 await verifyCompactPlanningStart();
 await page.waitForFunction(()=>document.getElementById("ppShipByKpi")?.textContent.replace(/\s/g,"")==="2/2",null,{timeout:10000}).catch(async e=>{
  console.log("PLAN_OVERVIEW_DEADLINE_DIAGNOSTICS",JSON.stringify(await page.evaluate(()=>{
   const x=window.__PP_PLAN_OVERVIEW_DETAILS_V1__;
   const card=document.querySelector(".pp-ship-kpi");
   const id=localStorage.getItem("prodplan.project.active.v2");
   const p=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>p.id===id);
   return {metric:card?.textContent,attrs:card?.dataset,current:x?.currentShipment,
    savedDates:p?.model?.orders?.filter(o=>o.ship_by).map(o=>o.ship_by),
    runtimeDates:typeof model==="object"?model?.orders?.filter(o=>o.ship_by).map(o=>o.ship_by):null};
  })));throw e;
 });
 assert.equal(await page.locator(".pp-ship-kpi").getAttribute("data-ship-state"),"on-time");
 const shipment=await page.evaluate(({fixture,plan})=>{
  const f=window.__PP_PLAN_OVERVIEW_DETAILS_V1__.deadlineSummary;
  const late=structuredClone(plan);
  late.operations.push({...late.operations.at(-1),order:fixture.orders[1].id,end_min:3000,is_setup:false,phase:"process"});
  return {all:f(fixture,plan),late:f(fixture,late),none:f({...fixture,orders:fixture.orders.map(o=>({...o,ship_by:""}))},plan),pending:f(fixture,null)};
 },{fixture:model,plan});
 assert.deepEqual(shipment.all,{total:2,on_time:2,late:0,not_planned:0});
 assert.deepEqual(shipment.late,{total:2,on_time:1,late:1,not_planned:0});
 assert.deepEqual(shipment.none,{total:0,on_time:0,late:0,not_planned:0});
 assert.deepEqual(shipment.pending,{total:2,on_time:0,late:0,not_planned:2});
 console.log("PLAN_OVERVIEW_RANGE_AND_SHIPMENT_KPI_PASS",JSON.stringify(shipment));
 assert(l.card.x>=l.controls.right-1&&l.card.y<l.toolbar.y&&l.card.bottom<=l.toolbar.y+1,JSON.stringify(l));
 assert(l.metrics.every(m=>m.count===1&&m.inCard&&m.rect.width>0&&m.rect.height>0),JSON.stringify(l));
 assert(l.validator&&l.validatorOutsideKpi&&l.originalPanel&&l.remainingPanels===1&&l.start,JSON.stringify(l));
 assert(l.metrics[0].text.replace(/\s|,/g,"").includes("2880")&&l.metrics[1].text.includes("118"),JSON.stringify(l));
 console.log("PLAN_OVERVIEW_TOP_RIGHT_PASS",JSON.stringify(l));
 async function verifyCardStyles(){
  const styles=await page.evaluate(()=>{
   const root=document.querySelector("#ppPlanOverview .pp-plan-kpi-card");
   const grid=root.querySelector(".pp-plan-kpi-grid");
   const info=e=>{const s=getComputedStyle(e);const r=e.getBoundingClientRect();return {
    background:s.backgroundColor,image:s.backgroundImage,borders:["Top","Right","Bottom","Left"].map(k=>s["border"+k+"Width"]),
    borderStyles:["Top","Right","Bottom","Left"].map(k=>s["border"+k+"Style"]),shadow:s.boxShadow,outline:s.outlineStyle,radius:s.borderRadius,width:r.width,height:r.height,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth
   }};
   return {outer:info(root),grid:info(grid),cards:[...grid.children].map(e=>({...info(e),text:e.textContent.trim()}))};
  });
  for(const s of [styles.outer,styles.grid]){
   assert.equal(s.background,"rgba(0, 0, 0, 0)",JSON.stringify(styles));
   assert.equal(s.image,"none",JSON.stringify(styles));
   assert.deepEqual(s.borders,["0px","0px","0px","0px"],JSON.stringify(styles));
   assert.equal(s.shadow,"none",JSON.stringify(styles));
  }
  assert.equal(styles.outer.outline,"none");
  assert.equal(styles.cards.length,5);
  for(const s of styles.cards){
   assert.equal(s.background,"rgb(255, 255, 255)",JSON.stringify(styles));
   assert.equal(s.image,"none",JSON.stringify(styles));
   assert.deepEqual(s.borders,["1px","1px","1px","1px"],JSON.stringify(styles));
   assert.deepEqual(s.borderStyles,["solid","solid","solid","solid"],JSON.stringify(styles));
   assert.equal(s.radius,"12px",JSON.stringify(styles));
   assert.equal(s.shadow,"none",JSON.stringify(styles));
   assert(s.width>0&&s.height>0&&s.scrollWidth<=s.clientWidth+1,JSON.stringify(styles));
  }
  const typography=await page.evaluate(()=>{
   const value=document.getElementById("dur"),shipment=document.getElementById("ppShipByKpi"),delta=document.getElementById("durDelta"),status=document.querySelector(".pp-ship-status");
   const properties=["fontFamily","fontSize","fontWeight","lineHeight","letterSpacing","marginTop","marginBottom","display"];
   const read=(el,keys=properties)=>Object.fromEntries(keys.map(k=>[k,getComputedStyle(el)[k]]));
   const label=(el,v,d)=>{
    const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;
    while(n=walk.nextNode())if(n.nodeValue.trim()&&!v.contains(n)&&!d.contains(n))return n.parentElement;
    return null;
   };
   const nativeLabel=label(value.closest(".kpi"),value,delta),shipLabel=label(shipment.closest(".kpi"),shipment,status);
   const typography=properties.slice(0,5);
   return {native:read(value),ship:read(shipment),nativeLabel:nativeLabel&&read(nativeLabel,typography),shipLabel:shipLabel&&read(shipLabel,typography),nativeDelta:read(delta,typography),shipStatus:read(status,typography),statusClass:status.className,
    heights:[...shipment.closest(".pp-plan-kpi-grid").children].map(el=>el.getBoundingClientRect().height),nativeTemplate:window.__PP_PLAN_OVERVIEW_DETAILS_V1__?.nativeKpiTypography===true};
  });
  assert(typography.nativeTemplate,JSON.stringify(typography));
  assert.deepEqual(typography.ship,typography.native,JSON.stringify(typography));
  assert.deepEqual(typography.shipLabel,typography.nativeLabel,JSON.stringify(typography));
  assert.deepEqual(typography.shipStatus,typography.nativeDelta,JSON.stringify(typography));
  assert(typography.statusClass.includes("kpi-delta"));
  assert(Math.max(...typography.heights)-Math.min(...typography.heights)<=1,JSON.stringify(typography));
  console.log("PLAN_OVERVIEW_NATIVE_KPI_TYPOGRAPHY_PASS",JSON.stringify(typography));
  console.log("PLAN_OVERVIEW_INDIVIDUAL_WHITE_KPI_CARDS_PASS",JSON.stringify(styles));
 }
 await verifyCardStyles();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent("pp:candidate-metrics",{detail:{verified_best:true,metrics:{duration_minutes:2880},ship_by:{total:2,on_time:1,late:1,not_planned:0}}})));
 await page.waitForFunction(()=>document.getElementById("ppShipByKpi")?.textContent.replace(/\s/g,"")==="1/2");
 assert.equal(await page.locator(".pp-ship-kpi").getAttribute("data-ship-state"),"late");
 assert.match(await page.locator(".pp-ship-status").getAttribute("class"),/\bbad\b/);
 await verifyCardStyles();
 await page.evaluate(plan=>renderKpisWithDelta(plan),plan);
 await page.waitForFunction(()=>document.getElementById("ppShipByKpi")?.textContent.replace(/\s/g,"")==="2/2");
 // Large values shown in the user's screenshot must fit the separate cards.
 await page.evaluate(plan=>renderKpisWithDelta({...plan,duration_minutes:16232,batch_count:124,operator_wait_minutes:1010098,machine_idle_minutes:195301}),plan);
 await verifyCardStyles();
 await page.evaluate(plan=>renderKpisWithDelta({...plan,duration_minutes:2879,operator_wait_minutes:413120}),plan);
 assert((await layout()).metrics[0].text.replace(/\s|,/g,"").includes("2879"),"Original KPI renderer must still update the relocated fields");
 await tabs.nth(1).click();await page.waitForFunction(()=>window.__PP_UNIFIED_GANTT_V2__.activeMode===1,null,{timeout:15000});
 await tabs.nth(0).click();await page.waitForFunction(()=>window.__PP_UNIFIED_GANTT_V2__.activeMode===0,null,{timeout:15000});
 await page.setViewportSize({width:1120,height:900});
 l=await layout();assert(l.card.y>=l.controls.bottom-1&&l.card.right<=l.toolbar.right+2,JSON.stringify(l));
 await verifyCardStyles();
 await page.setViewportSize({width:1900,height:1000});
 await verifyCompactPlanningStart();
 const bar=page.locator("#ppGanttToolV2 .pg2-bar").filter({visible:true}).last();
 await bar.click({timeout:15000});
 const overlay=page.locator("#ppGanttOperationDetails");
 await overlay.waitFor({state:"visible"});
 const sample=await overlay.locator(".pgd-value").allTextContents();
 assert(sample.length>2,JSON.stringify(sample));
 assert(!sample.some(s=>/\b\d{2}:\d{2}:\d{2}[.,]\d+\b/.test(s)),JSON.stringify(sample));
 // Regress the exact long values from the reported screenshot using
 // ordinary detail rows in the already-open real modal (QA account only).
 await overlay.locator(".pgd-fields").evaluate(el=>{
  for(const [label,value] of [
   ["Free interval before start","04.12.2026, 10:26:16,767 — 04.12.2026, 10:35:38,683 (9.365273 min)"],
   ["Resource reservations","Operation 2613 / E5, EMP_GLAZE · 04.12.2026, 10:35:38,683 — 04.12.2026, 10:47:20,575"],
   ["Wait after predecessor","21.063473 min"]
  ]){
   const k=document.createElement("div"),v=document.createElement("div");k.className="pgd-label";k.textContent=label;v.className="pgd-value";v.textContent=value;v.dataset.qaReadable=label;el.append(k,v);
  }
 });
 await page.waitForFunction(()=>document.querySelector('[data-qa-readable="Free interval before start"]')?.textContent==="04.12.2026\n10:26:16 — 10:35:38\n9.37 min",null,{timeout:10000});
 const dense=await overlay.locator("[data-qa-readable]").evaluateAll(els=>els.map(e=>({label:e.dataset.qaReadable,text:e.textContent,whiteSpace:getComputedStyle(e).whiteSpace})));
 assert.equal(dense[1].text,"Operation 2613 / E5, EMP_GLAZE\n04.12.2026\n10:35:38 — 10:47:20");
 assert.equal(dense[2].text,"21.06 min");assert(dense.slice(0,2).every(e=>e.whiteSpace==="pre-line"),JSON.stringify(dense));
 console.log("PLAN_OVERVIEW_DETAILS_FORMAT_PASS",JSON.stringify({sample,dense}));
 await page.keyboard.press("Escape");await overlay.waitFor({state:"hidden"});
 assert.deepEqual(errors,[]);
 console.log("PLAN_OVERVIEW_"+(live?"LIVE":"CANDIDATE")+"_PASS");
}finally{await browser.close()}
