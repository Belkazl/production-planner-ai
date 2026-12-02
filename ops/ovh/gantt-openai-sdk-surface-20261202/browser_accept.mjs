import {createRequire} from "node:module";
import {patchPreview,patchSource} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";

const base="https://app.liftorbit.app",live=process.env.PP_GANTT_OPENAI_SDK_LIVE==="1";
assert.equal(patchPreview("<html>login</html>"),"<html>login</html>");assert.ok(patchSource("/* PP_PRODUCTION_SDK_SURFACES_V1 PP_HEADER_SIDEBAR_SDK_V1 */\nconst assistantHtml=renderPage();\n").includes("ppGanttOpenAiSdkPage(renderPage());"));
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
  email:"gantt-sdk-qa-"+randomUUID().replaceAll("-","")+"@liftorbit.invalid",
  password:randomBytes(25).toString("base64url"),company:"Disposable Gantt styling QA"
 });
 assert.equal(created.status,200);
 const id="prj_gantt_"+randomUUID().replaceAll("-","").slice(0,12),plan=makePlan();
 const stored=await api("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([{id,name:"Gantt style test",model,revision:7,lastPlan:plan}]),"prodplan.project.active.v2":id}});
 assert.equal(stored.status,200);
 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),html=await response.text(),out=patchPreview(html);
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
 const verify=async(mode,expectedRows)=>{
  await page.waitForFunction(mode=>window.__PP_UNIFIED_GANTT_V2__?.activeMode===mode&&document.getElementById("planView")?.dataset.ppUnifiedGantt===String(mode),mode,{timeout:15000});
  const result=await page.evaluate(()=>{
   const host=document.getElementById("ppGanttToolV2"),sheet=document.getElementById("ppGanttOpenAiSdkStyle").sheet;
   const get=(e)=>{const s=getComputedStyle(e);return {background:s.backgroundColor,color:s.color,border:s.borderBottomColor,shadow:s.boxShadow,font:s.fontFamily,size:s.fontSize,radius:s.borderRadius}};
   const bars=()=>[...host.querySelectorAll(".pg2-bar")].map(b=>{
    const rect=b.getBoundingClientRect(),lane=b.parentElement.getBoundingClientRect();
    const st=getComputedStyle(b);
    return {left:rect.left-lane.left,width:rect.width,top:rect.top-lane.top,height:rect.height,inlineLeft:b.style.left,inlineWidth:b.style.width,kind:b.__ppKind||"",title:b.title,order:b.__ppOperation?.order??null,start:b.__ppOperation?.start_min??null,end:b.__ppOperation?.end_min??null,background:st.backgroundColor,backgroundImage:st.backgroundImage};
   });
   const geom=()=>({rows:[...host.querySelectorAll(".pg2-row")].map(e=>e.getBoundingClientRect().height),laneWidths:[...host.querySelectorAll(".pg2-lane")].map(e=>e.getBoundingClientRect().width),ticks:[...host.querySelectorAll(".pg2-tick")].map(e=>e.style.left),bars:bars()});
   sheet.disabled=true;const original=geom();sheet.disabled=false;const styled=geom();
   const style={axis:get(host.querySelector(".pg2-axis")),label:get(host.querySelector(".pg2-axis>.pg2-name")),number:get(host.querySelector(".pg2-number")),row:get(host.querySelector(".pg2-row")),name:get(host.querySelector(".pg2-row .pg2-name")),title:get(host.querySelector(".pg2-title")),sub:get(host.querySelector(".pg2-sub")),tick:get(host.querySelector(".pg2-tick")),card:get(document.querySelector("#planView .gantt-card")),bar:get(host.querySelector(".pg2-bar")),grid:get(host.querySelector(".pg2-grid"))};
   return {original,styled,style,mode:window.__PP_UNIFIED_GANTT_V2__.activeMode,rows:styled.rows.length,engine:window.__PP_UNIFIED_GANTT_V2__.engine,zoom:window.__PP_GANTT_TOOL_V2__?.zoom};
  });
  assert.equal(result.rows,expectedRows);assert.equal(result.engine,"PP_GANTT_TOOL_V2");
  assert.ok(result.styled.bars.length>0);
  assert.deepEqual(result.styled.rows,result.original.rows,"Row height changed");
  assert.deepEqual(result.styled.laneWidths,result.original.laneWidths,"Time axis width changed");
  assert.deepEqual(result.styled.ticks,result.original.ticks,"Time ticks changed");
  for(let i=0;i<result.original.bars.length;i++){
   const before=result.original.bars[i],after=result.styled.bars[i];
   const {background:b1,...x}=before,{background:b2,...y}=after;
   assert.deepEqual(y,x,"Bar geometry, metadata or break shading changed");
   if(before.kind==="operation")assert.equal(b2,b1,"Order color changed");
  }
  const s=result.style;assert.equal(s.axis.background,"rgb(249, 249, 249)");assert.equal(s.label.background,s.axis.background);
  assert.equal(s.card.background,"rgb(255, 255, 255)");assert.equal(s.card.radius,"16px");assert.equal(s.row.background,"rgb(255, 255, 255)");assert.equal(s.name.background,s.row.background);
  assert.equal(s.title.color,"rgb(13, 13, 13)");assert.equal(s.sub.color,"rgb(93, 93, 93)");assert.equal(s.number.background,"rgb(237, 237, 237)");assert.equal(s.bar.radius,"6px");assert.equal(s.bar.shadow,"none");
  assert.ok(s.title.font.includes("system-ui")||s.title.font.includes("ui-sans-serif"));
  console.log("GANTT_SDK_STYLE_CHECK",JSON.stringify({mode,rows:result.rows,bars:result.styled.bars.length,zoom:result.zoom,style:s,geometryPreserved:true,colorsPreserved:true}));
  return result;
 };
 await tabs.nth(0).click();await verify(0,14);
 await tabs.nth(1).click();await verify(1,5);
 await page.evaluate(()=>document.getElementById("zoomIn").click());
 await page.waitForFunction(()=>window.__PP_GANTT_TOOL_V2__?.zoom>1,null,{timeout:10000});await verify(1,5);
 await tabs.nth(3).click();await verify(3,12);
 await tabs.nth(2).click();
 await page.waitForFunction(()=>window.__PP_UNIFIED_GANTT_V2__?.activeMode===2,null,{timeout:12000});
 const material=await page.evaluate(()=>{
  const canvas=document.querySelector("#ppTabsView .pp3-canvas");
  if(!canvas||!canvas.getClientRects().length)return {visible:false};
  const axis=canvas.querySelector(".pp3-axis"),row=canvas.querySelector(".pp3-row");
  return {visible:true,axis:getComputedStyle(axis).backgroundColor,row:getComputedStyle(row).backgroundColor,events:canvas.querySelectorAll(".pp3-bar").length};
 });
 if(material.visible){assert.equal(material.axis,"rgb(249, 249, 249)");assert.equal(material.row,"rgb(255, 255, 255)");assert.ok(material.events>0)}
 console.log("GANTT_MATERIAL_CHECK",JSON.stringify(material));
 for(const n of [4,5]){await tabs.nth(n).click();await page.waitForFunction(n=>window.__PP_UNIFIED_GANTT_V2__?.activeMode===n,n,{timeout:12000});assert.equal(await page.locator("#planView .gantt-card").isVisible(),false)}
 await tabs.nth(0).click();await verify(0,14);
 const progress=await api("/api/plan-progress");assert.equal(progress.status,200);assert.equal(progress.body.running,false);
 assert.deepEqual(errors,[],"No JavaScript exceptions");
 console.log("GANTT_OPENAI_SDK_VERIFIED",JSON.stringify({equipment:true,employees:true,orders:true,material,zoom:true,geometryPreserved:true,colorsPreserved:true,errors}));
}catch(error){console.log("GANTT_OPENAI_SDK_FAILURE",String(error?.stack||error).slice(0,3000));console.log("GANTT_JS_ERRORS",JSON.stringify(errors.slice(-10)));process.exitCode=1}
finally{await browser.close()}
