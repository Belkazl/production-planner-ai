import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview,patchSource} from "./patch.mjs";
assert.equal(patchPreview("<html>login</html>"),"<html>login</html>");assert.ok(patchSource("/* PP_ORDERS_MATERIALS_SDK_V1 */\nconst assistantHtml=renderPage();\n").includes("ppSharedDeleteButtonsPage(renderPage());"));
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.PP_SHARED_DELETE_BUTTONS_LIVE==="1";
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
 const section=page.locator("#sectionView");
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_SHARED_DELETE_BUTTONS_V1__&&typeof model==="object"&&model?.orders?.length>=1,null,{timeout:30000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 const visibility=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=="hidden";
 const details=async button=>button.evaluate(b=>{
  const s=getComputedStyle(b),before=getComputedStyle(b,"::before"),inner=b.querySelector(":scope>.pp-sdk-ButtonInner"),i=getComputedStyle(inner),r=b.getBoundingClientRect(),ir=inner.getBoundingClientRect();
  return {width:r.width,height:r.height,radius:s.borderRadius,font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,color:s.color,background:s.backgroundColor,border:s.borderTopWidth,shadow:s.boxShadow,hoverBackground:before.backgroundColor,hoverOpacity:before.opacity,innerDisplay:i.display,innerAlign:i.alignItems,innerJustify:i.justifyContent,innerWidth:ir.width,innerHeight:ir.height,variant:b.dataset.variant,uniform:b.hasAttribute("data-uniform"),pill:b.hasAttribute("data-pill"),glyph:inner.textContent.trim()};
 });
 const visibleButtons=()=>section.locator("button.pp-shared-delete:visible");
 const navigate=async key=>{
  await nav(key).click();
  await page.waitForFunction(()=>[...document.querySelectorAll("#sectionView button.pp-shared-delete")].some(b=>b.getClientRects().length),null,{timeout:20000});
 };
 await navigate("materials");
 const ref=visibleButtons().first();await ref.scrollIntoViewIfNeeded();await page.mouse.move(0,0);await page.waitForTimeout(200);
 const baseline=await details(ref);
 assert.equal(baseline.width,32);assert.equal(baseline.height,32);assert.equal(baseline.radius,"9999px");assert.equal(baseline.border,"0px");assert.equal(baseline.glyph,"×");assert.equal(baseline.variant,"ghost");assert.equal(baseline.hoverOpacity,"0");
 await ref.hover();await page.waitForTimeout(250);const hover=await details(ref);assert.equal(hover.hoverOpacity,"1");assert.notEqual(hover.hoverBackground,"rgba(0, 0, 0, 0)");
 const seen={};
 const compare=async key=>{
  await navigate(key);await page.mouse.move(0,0);await page.waitForTimeout(200);
  const buttons=visibleButtons(),n=await buttons.count();assert.ok(n>0,key+" must have delete controls");
  for(let k=0;k<n;k++){
   const b=buttons.nth(k),actual=await details(b);
   assert.deepEqual(actual,baseline,key+" delete style differs at "+k+" "+JSON.stringify(actual));
  }
  const b=buttons.first();await b.scrollIntoViewIfNeeded();await b.hover();await page.waitForTimeout(250);
  assert.deepEqual(await details(b),hover,key+" hover differs");
  const missing=await section.evaluate(s=>[...s.querySelectorAll("button")].filter(b=>b.getClientRects().length&&/^[×✕✖✗xX]$/.test(b.textContent.trim())&&!!b.closest("table,.pp-edit-wrap,.pp-sdk-production-op-card,.pp-sdk-equipment-card,#ppEquipmentSetupEditor,[data-pp-weekly-calendar],.pp-sdk-prod-card")&&!b.closest(".titlebar,[data-pp-legacy-setup-editor]")&&!b.classList.contains("pp-shared-delete")).map(b=>b.outerHTML.slice(0,300)));
  assert.deepEqual(missing,[],key+" has an old delete control");seen[key]=n;
 };
 for(const key of ["materials","equipment","orders","employees","production"])await compare(key);
 // Exercise an actual row deletion and save on the synthetic project. No user project is touched.
 await navigate("equipment");
 const setup=section.locator("#ppEquipmentSetupEditor"),row=setup.locator('tr[data-pp-rule-index="0"]');
 await row.locator("button.pp-shared-delete").click();
 assert.equal(await setup.locator("tr[data-pp-rule-index]").count(),0);
 const save=page.waitForResponse(r=>r.url().includes("/api/project/model/import")&&r.request().method()==="POST",{timeout:30000});
 await setup.locator("[data-pp-save-setup]").click();assert.ok((await save).ok());
 for(let n=0;n<40;n++){
  const saved=await page.evaluate(async()=>{const r=await fetch("/api/model",{cache:"no-store"});return r.ok?await r.json():null});
  if(saved?.model?.setup_rules?.length===0)break;
  if(n===39)assert.fail("Setup rule deletion did not persist");
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 assert.deepEqual(errors,[],"No uncaught errors");
 console.log("SHARED_DELETE_BUTTONS_VERIFIED",JSON.stringify({seen,base:baseline,hover,setupDeletionPersisted:true,errors}));
}finally{await browser.close()}
