import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=true;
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
   orders:[{id:"2601",quantity:600,area:600,unit:"m2",technical_process_id:"P",parameters:{color:"A"}}],
   employees:[{id:"E1",name:"Synthetic operator",role:"operator",shift:"day"}],materials:[{id:"M",name:"Synthetic powder",unit:"kg",initial_stock:10000,deliveries:[]},{id:"MAT2",name:"Synthetic boxes",unit:"pcs",initial_stock:10000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[{id:"SETUP_QA",equipment_ref:"M1",setup_parameter:"color",from_state:"A",to_state:"B",duration_min:10,employee_count:0}],
   technical_processes:[{id:"P",name:"Synthetic process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"},{id:"R3",resource_type:"material",match_mode:"specific",resource_ref:"M",resource_refs:["M"],quantity:1,unit:"kg",consumption_rule:"per_m2"}]},{id:"OP2",name:"Fire",sequence:2,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M2",resource_refs:["M2"],quantity:1,unit:"pcs"}]}]}]};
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
   assert.notEqual(out,old,"authenticated Production must receive SDK styles");assert.equal(patchPreview(out),out);
   await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await ready();

 const request=(path,method="GET",body)=>page.evaluate(async({path,method,body})=>{
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 },{path,method,body});
 const nav=label=>page.locator(".side .item").filter({hasText:label});
 const section=page.locator("#sectionView");


 console.log("SETUP_QA_MODEL",JSON.stringify((await request("/api/model")).data?.model?.setup_rules));
 console.log("SETUP_QA_NAV",JSON.stringify(await page.locator(".side .item").allTextContents()));
 await nav(/^(Equipment|Оборудование)$/).click();
 await page.waitForFunction(()=>document.querySelector("#sectionView h1")&&/^(Equipment|Оборудование)$/.test(document.querySelector("#sectionView h1").textContent.trim()));
 await page.waitForTimeout(1000);
 const snapshot=async(label)=>console.log(label,JSON.stringify(await section.evaluate(s=>({
   heading:s.querySelector("h1")?.textContent,
   text:s.innerText.slice(0,8000),
   tables:[...s.querySelectorAll("table")].map(t=>({head:[...t.querySelectorAll("th")].map(h=>h.innerText),visible:!!t.getClientRects().length,display:getComputedStyle(t).display,cls:t.className})),
   buttons:[...s.querySelectorAll("button")].map(b=>({label:b.innerText,attrs:[...b.attributes].filter(a=>a.name.startsWith("data-")).map(a=>[a.name,a.value])})),
   fields:[...s.querySelectorAll("input,select,textarea")].map(e=>({type:e.type,value:e.value,attrs:[...e.attributes].filter(a=>a.name.startsWith("data-")).map(a=>[a.name,a.value])})),
   setupNodes:[...s.querySelectorAll('[id*=setup i],[class*=setup i],[data-setup]')].map(e=>({tag:e.tagName,id:e.id,cls:e.className,visible:!!e.getClientRects().length,display:getComputedStyle(e).display,text:e.innerText?.slice(0,160)})).slice(0,30)
 }))));
 await snapshot("SETUP_QA_EQUIPMENT");
 for(const label of [/^(Production|Производство)$/]){
  const item=nav(label);if(await item.count()===1){await item.click();await page.waitForTimeout(600);await snapshot("SETUP_QA_OTHER_VIEW")}
 }
 const meta=await page.evaluate(()=>{
  const result=[];
  for(const script of document.scripts){
   const t=script.textContent||"";
   if(!/setup_rules|setupRules/.test(t))continue;
   const snippets=[];
   for(const match of t.matchAll(/setup_rules|setupRules|data-setup[a-z-]*|[Пп]ереналад[а-я]*/g)){
    const pos=match.index,part=t.slice(Math.max(0,pos-80),pos+140);
    if(!snippets.some(s=>s===part))snippets.push(part);
    if(snippets.length>=12)break;
   }
   result.push({script:script.id||"inline",size:t.length,snippets});
  }
  return result.slice(0,12);
 });
 console.log("SETUP_QA_EDITOR_BINDINGS",JSON.stringify(meta));
 console.log("SETUP_QA_SAVE_CONTRACT",JSON.stringify(await page.evaluate(()=>{
 const out=[];
 for(const script of document.scripts){
  const t=script.textContent||"";
  if(!/data-pp-save|data-save|\/api\/project\/model\/import/.test(t))continue;
  const snippets=[];
  for(const token of ["data-pp-save","[data-save]","/api/project/model/import","async function save","async function apply","function renderEquipment"]){
   let at=-1;
   for(let i=0;i<4;i++){at=t.indexOf(token,at+1);if(at<0)break;snippets.push({token,part:t.slice(Math.max(0,at-320),at+1000)});}
  }
  if(snippets.length)out.push({script:script.id||"inline",snippets});
 }
 return out.slice(0,12);
 })));
 console.log("SETUP_QA_ERRORS",JSON.stringify(errors.slice(0,3)));
 await page.close();
}finally{await browser.close()}
