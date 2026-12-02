import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";

const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.PP_PROJECT_CARD_LANGUAGE_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const register=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Synthetic project card localization QA"})})).status,{email:"project-card-language-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url")});
 assert.equal(register,200);
 // Open a valid synthetic project, since the empty-account Projects screen
 // hides the planner chat until a project is active.
 const id="prj_units_"+randomUUID().replaceAll("-","").slice(0,13);
 const seeded=await page.evaluate(async id=>{
  const model={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-11-25T00:00:00",
   equipment:[{id:"M1",__ppid:"M1",name:"Тестовый пресс",kind:"press",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}},{id:"M2",__ppid:"M2",name:"Тестовая печь",kind:"oven",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}}],
   orders:[{id:"2601",quantity:600,area:600,unit:"m2",technical_process_id:"P",parameters:{color:"A"}}],
   employees:[{id:"E1",name:"Synthetic operator",role:"operator",shift:"day"}],materials:[{id:'M',name:'Synthetic powder',unit:'kg',initial_stock:1000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
   technical_processes:[{id:"P",name:"Synthetic process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"}]},{id:"OP2",name:"Fire",sequence:2,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M2",resource_refs:["M2"],quantity:1,unit:"pcs"}]}]}]};
  model.autoclaves=structuredClone(model.equipment);
  const plan={valid:true,_revision:1,duration_minutes:6,generic_schedule:true,generic_operations:[{operation_id:"OP",start_min:0,end_min:6,equipment_ids:["M1"],employee_ids:[]}]};
  const storage={"prodplan.projects.v2":JSON.stringify([{id,name:"Тестовый проект",model,revision:1,lastPlan:plan,updatedAt:"2026-11-27T10:00:00Z",createdAt:"2026-11-27T09:00:00Z"},{id:id+"_second",name:"Копия",model:structuredClone(model),revision:1,lastPlan:plan,updatedAt:"2026-11-27T10:00:00Z"}]),"prodplan.project.active.v2":id};
  return (await fetch("/api/db-storage",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({storage})})).status;
 },id);
 assert.equal(seeded,200);
 const errors=[];page.on("pageerror",e=>errors.push(String(e).slice(0,200)));
 const ready=async()=>{
  await page.reload({waitUntil:"domcontentloaded",timeout:45000});
  await page.waitForFunction(()=>window.__PP_LANGUAGE__?.installed&&typeof model==="object"&&model?.orders?.length===1&&JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").length===2,{},{timeout:30000});
  await page.locator("#ppLanguageSelect").selectOption("en");
  const projects=page.locator(".top .nav > span").filter({hasText:/^(Projects|Проекты)$/});
  // Saved-plan hydration may asynchronously return to Planning on reload.
  // Wait for hydration and check the route again before inspecting cards.
  await page.waitForTimeout(2000);
  if(!await page.evaluate(()=>document.body.classList.contains("projects-mode")))await projects.click();
  await page.locator(".pm-card").first().waitFor({state:"visible",timeout:15000});
  await page.waitForTimeout(500);
  if(!await page.evaluate(()=>document.body.classList.contains("projects-mode")))await projects.click();
  await page.waitForFunction(()=>document.querySelectorAll(".pm-card").length===2&&[...document.querySelectorAll(".pm-card h3")].some(e=>e.textContent.trim()==="Тестовый проект"),{},{timeout:15000});
 };

 await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest())return route.continue();
  const response=await route.fetch(),html=await response.text();
  const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  for(const s of scripts){
   const code=s[2],id=s[1].slice(0,150);
   if(/projectManagerJsV2|ppProjectsSdkJs/.test(id)){
    const lines=code.split("\n");
    for(const [i,l] of lines.entries())if(/pm-name|pm-modal|pm-dialog|pm-status|modal\(|Переименовать проект|Удалить|Удаление|Новое производство|Создайте отдельное производство|model ready|Модель готова|New project/i.test(l))console.log("PROJECT_SOURCE",id,i,l.slice(0,1800));
   }
  }
  for(const m of html.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi)){
   if(/projectManagerV2|ppProjectsSdkStyle/.test(m[1]))console.log("PROJECT_CSS",m[1],m[2].split("}").filter(l=>/pm-(?:name|status|modal|dialog|overlay|head)/i.test(l)).join("}\n").slice(0,7000));
  }
  await route.fulfill({response});
 });
 try{await ready()}catch(e){console.log("READY_ERROR",String(e));}
 const dom=await page.evaluate(()=>{
  const info=e=>({tag:e.tagName,id:e.id,cls:String(e.className),text:e.textContent.trim().slice(0,130),visible:!!e.getClientRects().length});
  return {body:document.body.className,card:document.querySelector(".pm-card")?.outerHTML.slice(0,5500),modals:[...document.querySelectorAll('dialog,[role=dialog],[aria-modal=true],[class*="modal"],[class*="dialog"],[id*="Modal"],[id*="Dialog"]')].map(info).slice(0,80),buttons:[...document.querySelectorAll('button')].filter(e=>e.getClientRects().length).map(e=>({label:e.textContent.trim().slice(0,80),attrs:[...e.attributes].map(a=>[a.name,a.value])})).slice(0,35)};
 });
 console.log("PROJECT_DOM",JSON.stringify(dom));
 const card=page.locator(".pm-card:visible").first();
 if(await card.count()){
  const rename=card.locator('button[data-action="rename"],button[data-action="name"]').first();
  if(await rename.count()){await rename.click();await page.waitForTimeout(200);console.log("RENAME_DOM",await page.locator(".pm-modal:visible").innerText());await page.locator(".pm-modal [data-cancel]").click()}
  await card.locator('[data-action="delete"]').click();await page.waitForTimeout(200);console.log("DELETE_DOM",JSON.stringify(await page.locator(".pm-modal:visible").evaluate(e=>e.outerHTML)));await page.locator(".pm-modal [data-cancel]").click();
 }
}finally{await browser.close()}
