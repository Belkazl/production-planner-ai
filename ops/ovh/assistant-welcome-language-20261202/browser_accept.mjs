import {chromium} from "playwright-core";
import {patchPreview,labels} from "./patch.mjs";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";

const base="https://app.liftorbit.app",live=process.env.PP_ASSISTANT_WELCOME_LANGUAGE_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(base+"/",{waitUntil:"domcontentloaded",timeout:45000});
 const register=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Synthetic project card localization QA"})})).status,{email:"assistant-welcome-language-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url")});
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


 await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest())return route.continue();
  const response=await route.fetch(),html=await response.text();
  if(!html.includes("const assistantState="))return route.fulfill({response});
  const out=patchPreview(html);
  if(live)assert.equal(out,html,"Production must contain the patch");
  else assert.ok(out.includes("PP_ASSISTANT_WELCOME_LANGUAGE_V1"),"Patched preview must include greeting localization");
  assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_ASYNC_DB_SYNC__===true&&typeof model==="object"&&model?.orders?.length===1,null,{timeout:30000});
 const open=async target=>{
  if(!await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Projects|Проекты)$/}).click();
  await page.locator('.pm-card[data-project="'+target+'"] [data-action="open"]').click({timeout:15000});
  await page.waitForFunction(id=>localStorage.getItem("prodplan.project.active.v2")===id&&!document.body.classList.contains("projects-mode"),target,{timeout:25000});
  await page.locator("#messages").waitFor({state:"visible"});
 };
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await open(id);
 const verify=async(lang)=>{
  await page.locator("#ppLanguageSelect").selectOption(lang);
  const i=lang==="ru"?0:1;
  await page.waitForFunction(({lang,values})=>{
   const e=document.querySelector("#messages > [data-pp-system-welcome],#messages > .pp-chat-empty");
   return document.documentElement.lang===lang&&e&&values.includes(e.textContent.trim());
  },{lang,values:labels.map(x=>x[i])},{timeout:20000});
  console.log("ASSISTANT_WELCOME_LANGUAGE_PASS",lang);
 };
 await verify("en");await verify("ru");await verify("en");
 await open(id+"_second");await verify("en");await verify("ru");
 await open(id);await verify("ru");await verify("en");
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>typeof model==="object"&&model?.orders?.length===1,null,{timeout:30000});
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await open(id);
 await verify("en");
 // User-authored chat that happens to repeat the greeting must remain intact.
 // Test the actual translation hook on live DOM without changing stored history.
 const preserved=await page.evaluate(async({ru,en})=>{
  const root=document.getElementById("messages"),box=document.createElement("div");
  box.className="bubble me";box.dataset.groqMessage="user";box.textContent=ru;
  root.appendChild(box);
  await new Promise(r=>setTimeout(r,150));
  const ok=!box.isConnected||box.textContent===ru;box.remove();return ok;
 },{ru:labels[0][0],en:labels[0][1]});
 assert.equal(preserved,true);
 assert.deepEqual(errors.filter(x=>/ppAssistantWelcome|language|i18n/i.test(x)),[]);
 console.log("ASSISTANT_WELCOME_BROWSER_PASS",JSON.stringify({en:true,ru:true,projectSwitch:true,reload:true,conversationUnchanged:true}));
}finally{await browser.close()}
