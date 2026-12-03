import {chromium} from "playwright-core";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview} from "./patch.mjs";
const base="https://app.liftorbit.app",live=process.env.PP_ANALYTICS_SOLAR_ICONS_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const register=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Disposable analytics icon QA"})})).status,{email:"analytics-icons-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url")});
 assert.equal(register,200);
 // Open a valid synthetic project, since the empty-account Projects screen
 // hides the planner chat until a project is active.
 const id="prj_units_"+randomUUID().replaceAll("-","").slice(0,13);
 const seeded=await page.evaluate(async id=>{
  const model={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-11-25T00:00:00",
   equipment:[{id:"M1",__ppid:"M1",name:"Тестовый пресс",kind:"press",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}},{id:"M2",__ppid:"M2",name:"Тестовая печь",kind:"oven",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}}],
   orders:[{id:"2601",quantity:600,area:600,unit:"m2",technical_process_id:"P",parameters:{color:"A"},ship_by:"2099-12-01T08:00"}],
   employees:[{id:"E1",name:"Synthetic operator",role:"operator",shift:"day"}],materials:[{id:'M',name:'Synthetic powder',unit:'kg',initial_stock:1000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
   technical_processes:[{id:"P",name:"Synthetic process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"}]},{id:"OP2",name:"Fire",sequence:2,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M2",resource_refs:["M2"],quantity:1,unit:"pcs"}]}]}]};
  model.autoclaves=structuredClone(model.equipment);
  const storage={"prodplan.projects.v2":JSON.stringify([{id,name:"Disposable analytics icon QA",model,revision:1,lastPlan:null}]),"prodplan.project.active.v2":id};
  return (await fetch("/api/db-storage",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({storage})})).status;
 },id);
 assert.equal(seeded,200);
 const errors=[];page.on("pageerror",e=>errors.push(String(e.stack||e).split("\n").slice(0,4).join("\n").slice(0,1000)));
 const ready=async()=>{await page.reload({waitUntil:"domcontentloaded",timeout:45000});await page.waitForFunction(()=>window.__PP_LANGUAGE__?.installed&&window.__PP_ANALYTICS_SDK_V1__&&window.__PP_ANALYTICS_SOLAR_ICONS_V1__&&typeof model==="object"&&model?.orders?.length===1,null,{timeout:30000});await page.locator("#ppLanguageSelect").selectOption("en");if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click()};
 const analytics=()=>page.locator(".side .item").filter({hasText:/^(Analytics|Аналитика)$/});
 const scenarios=()=>page.locator(".side .item").filter({hasText:/^(Scenarios|Сценарии)$/});
 if(!live)await page.route("**/",async route=>{
   if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
   const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
   assert.notEqual(out,old,"authenticated analytics must receive Solar headings");assert.equal(patchPreview(out),out);
   await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await ready();
 const dash=page.locator("[data-pp-analytics-dashboard]");
 assert(!(await scenarios().isVisible()));
 await analytics().click();await dash.waitFor({state:"visible"});
 assert((await dash.innerText()).includes("No current calculated plan"));

 const plan={valid:true,duration_minutes:1440,generic_schedule:true,batch_count:3,operator_wait_minutes:73,machine_idle_minutes:120,generic_operations:[
  {operation_id:"OP",order:"2601",start_min:480,end_min:720,equipment_ids:["M1"],employee_ids:["E1"],batch_quantity:200,materials:[{id:"M",quantity:100}]},
  {operation_id:"OP",order:"2601",start_min:780,end_min:900,equipment_ids:["M1"],employee_ids:["E1"],batch_quantity:200,materials:[{id:"M",quantity:80}]},
  {operation_id:"OP2",order:"2601",start_min:0,end_min:1080,equipment_ids:["M2"],employee_ids:[],batch_quantity:200}
 ]};
 const setPlan=async stale=>page.evaluate(({plan,stale})=>{const key="prodplan.projects.v2",id=localStorage.getItem("prodplan.project.active.v2"),list=JSON.parse(localStorage.getItem(key)),p=list.find(x=>x.id===id);p.lastPlan={...plan,_revision:Number(p.revision)+(stale?1:0)};localStorage.setItem(key,JSON.stringify(list));return JSON.stringify(p.model)},{plan,stale});
 const original=await setPlan(false);
 await page.locator(".side .item").filter({hasText:/^(Orders|Заказы)$/}).click();await analytics().click();
 await dash.locator('[data-pp-kpi="duration"]').waitFor({state:"visible"});
 const expected=["plan","production","analytics","equipment","employees","materials"];
 async function verify(label){
  try{
   await page.waitForFunction(keys=>{
    const dash=document.querySelector("[data-pp-analytics-dashboard]");
    return dash&&keys.every(key=>dash.querySelectorAll('[data-pp-ana-icon-heading="'+key+'"] > svg[data-pp-ana-solar-icon="'+key+'"]').length===1);
   },expected,{timeout:15000});
  }catch(e){console.log("ANALYTICS_SOLAR_HEADINGS_DIAGNOSTICS",JSON.stringify(await dash.locator("h2,h3,h4").evaluateAll(es=>es.map(el=>({text:el.textContent,html:el.outerHTML.slice(0,500)})))));throw e}
  const actual=await dash.evaluate(root=>[...root.querySelectorAll("[data-pp-ana-icon-heading]")].map(h=>{
   const icon=h.querySelector(":scope > svg[data-pp-ana-solar-icon]");
   const key=icon.dataset.ppAnaSolarIcon;
   const source=document.querySelector('.side [data-pp-solar-holder="'+key+'"] svg[data-pp-solar-icon]');
   const r=icon.getBoundingClientRect(),hr=h.getBoundingClientRect(),cs=getComputedStyle(icon);
   return {key,text:h.textContent.trim(),same:source?.innerHTML===icon.innerHTML,viewBox:source?.getAttribute("viewBox")===icon.getAttribute("viewBox"),
     width:r.width,height:r.height,center:Math.abs(r.top+r.height/2-hr.top-hr.height/2),gap:parseFloat(cs.marginRight),foreground:cs.color===getComputedStyle(h).color,
     hidden:icon.getAttribute("aria-hidden"),first:h.firstChild===icon};
  }));
  console.log("ANALYTICS_SOLAR_HEADERS_"+label,JSON.stringify(actual));
  assert.deepEqual(actual.map(x=>x.key).sort(),[...expected].sort());
  for(const x of actual){assert(x.same&&x.viewBox&&x.first&&x.foreground&&x.hidden==="true"&&x.width===20&&x.height===20&&x.gap===8&&x.center<1,JSON.stringify(x))}
 }
 await verify("EN");
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await page.waitForFunction(()=>document.querySelector("[data-pp-analytics-dashboard] h2")?.textContent==="Аналитика");
 await verify("RU");
 await page.locator("#ppLanguageSelect").selectOption("en");
 await page.waitForFunction(()=>document.querySelector("[data-pp-analytics-dashboard] h2")?.textContent==="Analytics");
 await page.locator(".side .item").filter({hasText:/^(Orders|Заказы)$/}).click();await analytics().click();
 await verify("RETURN");
 assert.equal(await page.evaluate(()=>{const id=localStorage.getItem("prodplan.project.active.v2");return JSON.stringify(JSON.parse(localStorage.getItem("prodplan.projects.v2")).find(p=>p.id===id).model)}),original);
 await page.setViewportSize({width:1120,height:900});await verify("NARROW");
 assert.deepEqual(errors,[]);
 console.log("ANALYTICS_SOLAR_ICONS_BROWSER_"+(live?"LIVE":"CANDIDATE")+"_PASS");
}finally{await browser.close()}
