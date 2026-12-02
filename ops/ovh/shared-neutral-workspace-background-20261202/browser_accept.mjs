import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview,patchSource} from "./patch.mjs";
assert.equal(patchPreview("<html>login</html>"),"<html>login</html>");assert.ok(patchSource("/* PP_PRODUCTION_SDK_SURFACES_V1 PP_HEADER_SIDEBAR_SDK_V1 */\nconst assistantHtml=renderPage();\n").includes("ppSharedWorkspaceSurfacePage(renderPage());"));
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.PP_SHARED_WORKSPACE_SURFACE_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const register=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Synthetic plan production SDK QA"})})).status,{email:"plan-production-sdk-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url")});
 assert.equal(register,200);
 // Open a valid synthetic project, since the empty-account Projects screen
 // hides the planner chat until a project is active.
 const id="prj_units_"+randomUUID().replaceAll("-","").slice(0,13);
 const seeded=await page.evaluate(async id=>{
  const model={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-11-25T00:00:00",
   equipment:[{id:"M1",__ppid:"M1",name:"Тестовый пресс",kind:"press",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}},{id:"M2",__ppid:"M2",name:"Тестовая печь",kind:"oven",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}}],
   orders:[{id:"2601",quantity:600,area:600,unit:"m2",technical_process_id:"P",parameters:{color:"A",size:"S"}}],
   employees:[{id:"E1",name:"Synthetic operator",role:"operator",shift:"day"}],materials:[{id:"M",name:"Synthetic powder",unit:"kg",initial_stock:10000,deliveries:[]},{id:"MAT2",name:"Synthetic boxes",unit:"pcs",initial_stock:10000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[{id:"QA_SETUP",equipment_ref:"press",setup_parameter:"color",from_state:"A",to_state:"B",duration_min:15,employee_ref:"",employee_count:0}],
   technical_processes:[{id:"P",name:"Synthetic process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,setup_parameter:"color",resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"},{id:"R3",resource_type:"material",match_mode:"specific",resource_ref:"M",resource_refs:["M"],quantity:1,unit:"kg",consumption_rule:"per_m2"}]},{id:"OP2",name:"Fire",sequence:2,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M2",resource_refs:["M2"],quantity:1,unit:"pcs"}]}]}]};
  model.autoclaves=structuredClone(model.equipment);
  const storage={"prodplan.projects.v2":JSON.stringify([{id,name:"Synthetic plan production SDK QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id};
  return (await fetch("/api/db-storage",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({storage})})).status;
 },id);
 assert.equal(seeded,200);
 const errors=[];page.on("pageerror",e=>{const message=String(e.stack||e).split("\n").slice(0,5).join("\n").slice(0,1500);errors.push(message);console.log("SHARED_SELECT_PAGE_ERROR",message)});

 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
  assert.notEqual(out,old,"Authenticated HTML must include the native save hook");assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });


 const nav=key=>page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="'+key+'"]')});
 const top=key=>page.locator(".top .nav > span").filter({hasText:key});
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>document.getElementById("ppSharedWorkspaceSurfaceStyle")&&window.__PP_HEADER_SIDEBAR_SDK_V1__&&typeof model==="object"&&model?.orders?.length>=1,null,{timeout:30000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await top(/^(Planning|Планирование)$/).click();
 const paint=async selector=>page.locator(selector).evaluate(s=>{
  const style=e=>getComputedStyle(e), info=e=>({tag:e.tagName,id:e.id,cls:String(e.className),bg:style(e).backgroundColor,color:style(e).color});
  return {view:info(s),parent:info(s.parentElement),body:info(document.body),assistant:info(document.querySelector(".assist")),header:info(document.querySelector(".top")),cards:[...s.querySelectorAll(".pp-edit-wrap,.pp-sdk-equipment-card,.pp-sdk-prod-card,.pp-sdk-production-main-surface,#ppEquipmentSetupEditor,.pp-sdk-production-op-card")].filter(e=>e.getClientRects().length).map(info)};
 });
 const verifyHeader=async expected=>{
  await page.waitForFunction(expected=>{
   const selected=[...document.querySelectorAll(".top .nav>span[data-pp-sdk-current]")].filter(e=>e.getClientRects().length);
   const labels={Planning:["Planning","Планирование"],Projects:["Projects","Проекты"],Documents:["Documents","Документы"],"Планирование":["Planning","Планирование"]};
   return selected.length===1&&(!expected||(labels[expected]||[expected]).some(label=>[selected[0].textContent.trim(),selected[0].dataset.ppEnLabel?.trim()].includes(label)));
  },expected,{timeout:15000}).catch(async e=>{console.log("HEADER_SELECTION_DIAG",JSON.stringify(await page.locator(".top .nav>span").evaluateAll(nodes=>nodes.map(n=>({label:n.textContent,english:n.dataset.ppEnLabel,current:n.hasAttribute("data-pp-sdk-current"),className:n.className,visible:n.getClientRects().length,attrs:[...n.attributes].map(a=>[a.name,a.value])})))));throw e});
  await page.mouse.move(0,0);await page.waitForTimeout(200);
  const tabs=await page.locator(".top .nav>span:visible").evaluateAll(nodes=>nodes.map(e=>({label:e.textContent.trim(),active:e.hasAttribute("data-pp-sdk-current"),bg:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color,height:e.getBoundingClientRect().height,radius:getComputedStyle(e).borderRadius})));
  for(const t of tabs){assert.equal(t.bg,t.active?"rgb(13, 13, 13)":"rgba(0, 0, 0, 0)",JSON.stringify(t));if(t.active)assert.equal(t.color,"rgb(255, 255, 255)");assert.ok(Math.abs(t.height-40)<1&&parseFloat(t.radius)>=20,JSON.stringify(t))}
  await page.locator(".top .nav>span[data-pp-sdk-current]").hover();await page.waitForTimeout(200);
  assert.equal(await page.locator(".top .nav>span[data-pp-sdk-current]").evaluate(e=>getComputedStyle(e).backgroundColor),"rgb(13, 13, 13)");
  await page.mouse.move(0,0);
  return tabs;
 };
 const colors={},headerTabs={};
 await nav("production").click();await page.locator("#sectionView.pp-sdk-production-editor").waitFor({state:"visible"});
 const baseline=await paint("#sectionView");assert.equal(baseline.view.bg,"rgb(249, 249, 249)");assert.equal(baseline.parent.bg,baseline.view.bg);
 for(const key of ["production","orders","materials","equipment","employees","plan","analytics"]){
  await nav(key).click();
  const target=key==="plan"?"#planView":"#sectionView";
  await page.locator(target).waitFor({state:"visible"});
  await page.waitForTimeout(300);
  const d=await paint(target);colors[key]=d;
  assert.equal(d.view.bg,baseline.view.bg,key+" workspace "+JSON.stringify(d));assert.equal(d.parent.bg,baseline.view.bg,key+" workspace parent "+JSON.stringify(d));
  assert.equal(d.assistant.bg,baseline.assistant.bg,"Assistant surface changed");
  assert.equal(d.header.bg,baseline.header.bg,"Header surface changed");
  for(const c of d.cards)assert.equal(c.bg,"rgb(255, 255, 255)",key+" card "+JSON.stringify(c));
  console.log("WORKSPACE_VIEW_CHECK",key,JSON.stringify({view:d.view,parent:d.parent}));headerTabs[key]=await verifyHeader("Planning");
 }
 await top(/^(Projects|Проекты)$/).click();await page.waitForFunction(()=>document.body.classList.contains("projects-mode"),null,{timeout:10000});
 const projectCard=page.locator(".pm-card:visible").first();await projectCard.waitFor({state:"visible",timeout:10000}).catch(async e=>{console.log("PROJECTS_DOM_DIAG",JSON.stringify(await page.evaluate(()=>({body:document.body.className,main:[...document.querySelectorAll(".main,.pm-card,[id*=Project],[id*=project]")].map(n=>({tag:n.tagName,id:n.id,cls:String(n.className),display:getComputedStyle(n).display,bg:getComputedStyle(n).backgroundColor,visible:!!n.getClientRects().length})).slice(0,40),tabs:[...document.querySelectorAll(".top .nav>span")].map(n=>({label:n.textContent,attrs:[...n.attributes].map(a=>[a.name,a.value])}))}))));throw e});
 const projectSurface=await projectCard.evaluate(e=>({card:getComputedStyle(e).backgroundColor,parent:getComputedStyle(e.parentElement).backgroundColor}));
 assert.equal(projectSurface.parent,baseline.view.bg);headerTabs.projects=await verifyHeader("Projects");
 await top(/^(Planning|Планирование)$/).click();await verifyHeader("Planning");
 const docs=top(/^(Documents|Документы)$/);
 if(await docs.isVisible()){
  await docs.click();await page.locator("#ppDocumentsView").waitFor({state:"visible"});
  const d=await paint("#ppDocumentsView");assert.equal(d.view.bg,baseline.view.bg);assert.equal(d.parent.bg,baseline.view.bg);colors.documents=d;headerTabs.documents=await verifyHeader("Documents");
  await top(/^(Planning|Планирование)$/).click();await page.locator("#ppDocumentsView").waitFor({state:"hidden"});await verifyHeader("Planning");
 }
 await page.locator("#ppLanguageSelect").selectOption("ru");await verifyHeader("Планирование");
 await nav("orders").click();await page.locator("#sectionView").waitFor({state:"visible"});assert.equal((await paint("#sectionView")).view.bg,baseline.view.bg);
 assert.deepEqual(errors,[],"No uncaught errors");
 console.log("SHARED_WORKSPACE_SURFACE_VERIFIED",JSON.stringify({background:baseline.view.bg,assistant:baseline.assistant.bg,views:Object.keys(colors),projectSurface,headerTabs,errors}));
}finally{await browser.close()}
