import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.PP_PLAN_PRODUCTION_SDK_LIVE==="1";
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
   orders:[{id:"2601",quantity:600,area:600,unit:"m2",technical_process_id:"P",parameters:{color:"A"}}],
   employees:[{id:"E1",name:"Synthetic operator",role:"operator",shift:"day"}],materials:[{id:"M",name:"Synthetic powder",unit:"kg",initial_stock:10000,deliveries:[]},{id:"MAT2",name:"Synthetic boxes",unit:"pcs",initial_stock:10000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
   technical_processes:[{id:"P",name:"Synthetic process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"},{id:"R3",resource_type:"material",match_mode:"specific",resource_ref:"M",resource_refs:["M"],quantity:1,unit:"kg",consumption_rule:"per_m2"}]},{id:"OP2",name:"Fire",sequence:2,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M2",resource_refs:["M2"],quantity:1,unit:"pcs"}]}]}]};
  model.autoclaves=structuredClone(model.equipment);
  const storage={"prodplan.projects.v2":JSON.stringify([{id,name:"Synthetic plan production SDK QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id};
  return (await fetch("/api/db-storage",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({storage})})).status;
 },id);
 assert.equal(seeded,200);
 const errors=[];page.on("pageerror",e=>errors.push(String(e.stack||e).split("\n").slice(0,4).join("\n").slice(0,1000)));
 const ready=async()=>{await page.reload({waitUntil:"domcontentloaded",timeout:45000});await page.waitForFunction(()=>window.__PP_LANGUAGE__?.installed&&window.__PP_PLAN_PRODUCTION_SDK_V1__&&typeof model==="object"&&model?.orders?.length>=1,null,{timeout:30000});await page.locator("#ppLanguageSelect").selectOption("en");if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click()};
 const analytics=()=>page.locator(".side .item").filter({hasText:/^(Analytics|Аналитика)$/});
 const scenarios=()=>page.locator(".side .item").filter({hasText:/^(Scenarios|Сценарии)$/});
 if(!live)await page.route("**/",async route=>{
   if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
   const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
   assert.notEqual(out,old,"authenticated Plan and Production must receive SDK styles");assert.equal(patchPreview(out),out);
   await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await ready();
 await page.locator('.side .item').filter({has:page.locator('[data-pp-solar-holder="plan"]')}).click();
 await page.waitForFunction(()=>document.querySelectorAll("#planView select.pp-sdk-optimizer-select").length===2,null,{timeout:20000});
 const inspect=async(label)=>{
  const d=await page.evaluate(()=>{
   const depth=document.getElementById("ppOptimizerDepthSelect");
   const fields=[...document.querySelectorAll("#planView select.pp-sdk-optimizer-select")];
   const r=e=>{const s=getComputedStyle(e),b=e.getBoundingClientRect();return {id:e.id,tag:e.tagName,text:e.textContent.trim().slice(0,200),width:b.width,height:b.height,y:b.y,font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,radius:s.borderRadius,border:s.borderTopColor,borderWidth:s.borderTopWidth,bg:s.backgroundColor,color:s.color,padding:s.padding,display:s.display,gap:s.gap,html:e.outerHTML.slice(0,500)}};
   return {style:!!document.getElementById("ppOptimizerSettingsSdkStyle"),fields:fields.map(s=>({...r(s),value:s.value,options:[...s.options].map(o=>({value:o.value,text:o.textContent})),group:s.closest(".pp-sdk-optimizer-setting")?r(s.closest(".pp-sdk-optimizer-setting")):null,labels:[...s.closest(".pp-sdk-optimizer-setting")?.querySelectorAll(".pp-sdk-optimizer-setting-label")||[]].map(r)})),depth:depth?.id};
  });
  console.log("OPTIMIZER_SETTINGS_"+label,JSON.stringify(d));
  assert.equal(d.style,true);assert.equal(d.fields.length,2);
  const [a,b]=d.fields;
  for(const p of d.fields){
   assert.ok(p.group&&["inline-flex","flex"].includes(p.group.display),JSON.stringify(p));
   assert.ok(Math.abs(p.height-40)<1&&p.size==="14px"&&p.weight==="400"&&parseFloat(p.radius)>=20,JSON.stringify(p));
   assert.equal(p.group.bg,"rgba(0, 0, 0, 0)");
   assert.equal(p.group.borderWidth,"0px");
   assert.equal(p.group.size,"14px");
   assert.ok(p.width>=240);
  }
  for(const k of ["width","height","font","size","weight","radius","border","borderWidth","bg","color","padding"])assert.equal(a[k],b[k],"Shared SDK control "+k);
  assert.ok(Math.abs(a.y-b.y)<2,"Same row alignment");
  return d;
 };
 const en=await inspect("EN");
 const objective=page.locator("#planView select.pp-sdk-optimizer-select").filter({has:page.locator('option[value="duration"]')});
 const depth=page.locator("#ppOptimizerDepthSelect");
 const originalObjective=await objective.inputValue(),originalDepth=await depth.inputValue();
 const objectiveChoice=en.fields.find(x=>x.id!=="ppOptimizerDepthSelect").options.find(x=>x.value!==originalObjective);
 if(objectiveChoice){await objective.selectOption(objectiveChoice.value);assert.equal(await objective.inputValue(),objectiveChoice.value);}
 await depth.selectOption("quick");assert.equal(await depth.inputValue(),"quick");
 await depth.selectOption("standard");assert.equal(await depth.inputValue(),"standard");
 await inspect("STANDARD");
 await objective.selectOption(originalObjective);await depth.selectOption(originalDepth);
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await page.waitForFunction(()=>document.getElementById("ppOptimizerDepthLabel")?.textContent?.trim()==="Тщательность оптимизации",null,{timeout:15000});
 await inspect("RU");
 await page.locator("#ppLanguageSelect").selectOption("en");
 await ready();
 await page.waitForFunction(()=>document.querySelectorAll("#planView select.pp-sdk-optimizer-select").length===2,null,{timeout:20000});
 await inspect("RELOAD");
 assert.deepEqual(errors,[],"No uncaught page errors");
 console.log("OPTIMIZER_SETTINGS_SDK_"+(live?"LIVE":"CANDIDATE")+"_PASS");
}finally{await browser.close()}
