import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview,patchSource} from "./patch.mjs";
assert.equal(patchPreview("<html>login</html>"),"<html>login</html>");assert.ok(patchSource("/* PP_HEADER_SIDEBAR_SDK_V1 */\nconst assistantHtml=renderPage();\n").includes("ppSharedSdkDialogsPage(renderPage());"));

const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.PP_SHARED_SDK_DIALOGS_LIVE==="1";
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

 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),html=await response.text(),out=patchPreview(html);
  assert.notEqual(out,html);assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 await ready();
 await page.waitForFunction(()=>window.__PP_SHARED_SDK_DIALOGS_V1__);
 const card=page.locator(".pm-card:visible").first(),lang=page.locator("#ppLanguageSelect");
 const align=await card.evaluate(e=>{
  const name=e.querySelector(".pm-name"),status=name.querySelector(".pm-status"),date=name.querySelector("small"),n=name.getBoundingClientRect(),s=status.getBoundingClientRect(),d=date.getBoundingClientRect();
  return {right:n.right-s.right,gap:s.left-d.right,dateY:d.top+d.height/2,statusY:s.top+s.height/2,layout:getComputedStyle(name).display};
 });
 assert.equal(align.layout,"grid");assert.ok(Math.abs(align.right)<1,JSON.stringify(align));assert.ok(align.gap>=-1,JSON.stringify(align));assert.ok(Math.abs(align.dateY-align.statusY)<1,JSON.stringify(align));
 const verifyHeader=async key=>{
  await page.waitForFunction(key=>[...document.querySelectorAll(".top .nav>span[data-pp-sdk-current]")].some(e=>e.getClientRects().length&&e.dataset.ppEnLabel===key),key);
  const x=await page.evaluate(()=>{
   const tabs=[...document.querySelectorAll(".top .nav>span")],visible=tabs.filter(e=>e.getClientRects().length),style=e=>getComputedStyle(e);
   return {all:tabs.map(e=>({label:e.dataset.ppEnLabel||e.textContent.trim(),hidden:!e.getClientRects().length,duplicate:e.hasAttribute("data-pp-duplicate-top-tab")})),visible:visible.map(e=>({label:e.dataset.ppEnLabel||e.textContent.trim(),active:e.hasAttribute("data-pp-sdk-current"),bg:style(e).backgroundColor,color:style(e).color,border:style(e).borderBottomWidth})),line:style(document.querySelector(".top")).borderBottomWidth,navLine:style(document.querySelector(".top .nav")).borderBottomWidth};
  });
  assert.equal(x.visible.length,3,JSON.stringify(x));assert.ok(x.all.filter(t=>t.duplicate).every(t=>t.hidden),JSON.stringify(x));
  assert.equal(x.line,"0px");assert.equal(x.navLine,"0px");
  assert.equal(x.visible.filter(t=>t.active).length,1);
  const active=x.visible.find(t=>t.active);assert.equal(active.label,key);assert.equal(active.bg,"rgb(13, 13, 13)");assert.equal(active.color,"rgb(255, 255, 255)");
  assert.ok(x.visible.every(t=>t.border==="0px"));console.log("HEADER_CHECK",JSON.stringify(x));return x;
 };
 await verifyHeader("Projects");
 const modal=page.locator(".pm-modal:visible");
 const show=async(action,heading,language)=>{
  await action.click();await modal.waitFor({state:"visible"});
  await page.waitForFunction(heading=>document.querySelector(".pm-modal.pp-sdk-dialog h3")?.textContent.trim()===heading,heading,{timeout:10000});
  const d=await modal.evaluate(e=>{
   const style=n=>getComputedStyle(n),rect=n=>n.getBoundingClientRect(),input=e.querySelector("#pmModalInput"),wrap=input?.parentElement;
   const buttons=[...e.querySelectorAll("button")].map(b=>({label:b.textContent.trim(),variant:b.dataset.variant,color:b.dataset.color,height:rect(b).height,radius:style(b).borderRadius,fill:style(b,"::before").backgroundColor,inner:!!b.querySelector(".pp-sdk-ButtonInner")}));
   return {title:e.querySelector("h3").textContent.trim(),description:e.querySelector("p")?.textContent.trim(),label:e.querySelector("label")?.textContent.trim(),input:input?{value:input.value,h:rect(input).height,radius:style(wrap).borderRadius,border:style(input).borderTopWidth,wrapper:wrap.classList.contains("pp-sdk-InputContainer"),shadow:style(wrap).boxShadow}:null,bg:style(e).backgroundColor,fg:style(e).color,padding:style(e).padding,radius:style(e).borderRadius,backdrop:style(e.parentElement).backgroundColor,buttons};
  });
  console.log("PROJECT_DIALOG_CHECK",language,JSON.stringify(d));
  assert.equal(d.bg,"rgb(255, 255, 255)");assert.equal(d.fg,"rgb(13, 13, 13)");assert.equal(d.padding,"24px");assert.equal(d.radius,"16px");assert.equal(d.backdrop,"rgba(0, 0, 0, 0.4)");
  if(d.input){assert.ok(d.input.wrapper);assert.equal(d.input.h,40);assert.ok(parseFloat(d.input.radius)>=20,JSON.stringify(d.input));assert.equal(d.input.border,"0px");assert.notEqual(d.input.shadow,"none");assert.equal(d.label,language==="en"?"Project name":"Название проекта");}
  for(const b of d.buttons)assert.ok(b.inner&&Math.abs(b.height-40)<1&&parseFloat(b.radius)>=20,JSON.stringify(b));
  assert.equal(d.buttons[0].label,language==="en"?"Cancel":"Отмена");assert.equal(d.buttons[0].variant,"outline");assert.equal(d.buttons.at(-1).variant,"solid");return d;
 };
 const cancel=async()=>{await modal.locator("[data-cancel]").click();await modal.waitFor({state:"hidden"})};
 const records=async()=>page.evaluate(()=>JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]"));
 const original=await records();
 for(const language of ["en","ru"]){
  await lang.selectOption(language);await page.waitForTimeout(300);
  const rename=await show(card.locator('[data-action="rename"]'),language==="en"?"Rename project":"Переименовать проект",language);
  assert.equal(rename.input.value,"Тестовый проект","User project name must never be translated");assert.equal(rename.buttons.at(-1).label,language==="en"?"Save":"Сохранить");
  await cancel();
  const create=await show(page.locator("#pmCreate"),language==="en"?"New project":"Новый проект",language);
  assert.equal(create.input.value,language==="en"?"New production":"Новое производство");
  assert.equal(create.description,language==="en"?"Create a separate production facility. After opening it, describe your production process to the AI assistant.":"Создайте отдельное производство. После открытия опишите его через AI-помощника.");
  assert.equal(create.buttons.at(-1).label,language==="en"?"Create":"Создать");await cancel();
  const remove=await show(card.locator('[data-action="delete"]'),language==="en"?"Delete project?":"Удалить проект?",language);
  assert.equal(remove.buttons.at(-1).color,"danger");assert.equal(remove.description,language==="en"?"The project “Тестовый проект” and its saved history will be deleted from this browser.":"Проект «Тестовый проект» и сохранённая история будут удалены из этого браузера.");await cancel();
  const duplicate=await show(card.locator('[data-action="duplicate"]'),language==="en"?"Duplicate project":"Дублировать проект",language);assert.equal(duplicate.input.value,language==="en"?"Тестовый проект — copy":"Тестовый проект — копия");assert.equal(duplicate.description,language==="en"?"An independent copy of the model and its history will be created.":"Будет создана независимая копия модели и истории.");assert.equal(duplicate.buttons.at(-1).label,language==="en"?"Create copy":"Создать копию");await cancel();
 }
 assert.deepEqual((await records()).map(p=>p.name),original.map(p=>p.name),"Cancelled dialogs must not modify project data");
 await lang.selectOption("en");
 await show(card.locator('[data-action="rename"]'),"Rename project","en");
 await modal.locator("#pmModalInput").fill("QA renamed project");
 await modal.locator("[data-ok]").click();await modal.waitFor({state:"hidden"});
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").some(p=>p.name==="QA renamed project"));
 await page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]').click();
 const nav=page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="plan"]')});await nav.click();
 await page.locator("#planView .tabs").waitFor({state:"visible"});
 await verifyHeader("Planning");
 const inspectPlan=()=>page.locator("#planView .tabs").evaluate(e=>{
  const st=n=>getComputedStyle(n);return {border:st(e).borderBottomWidth,shadow:st(e).boxShadow,tabs:[...e.querySelectorAll(":scope>:is(div,button)")].filter(n=>n.getClientRects().length).map(n=>({label:n.textContent.trim(),active:n.matches('.a,.active,[aria-selected="true"],[aria-current="page"]'),bg:st(n).backgroundColor,color:st(n).color,border:st(n).borderBottomWidth,radius:st(n).borderRadius}))};
 });
 const checkPlan=async()=>{const p=await inspectPlan();console.log("PLAN_TABS_CHECK",JSON.stringify(p));assert.equal(p.border,"0px");assert.equal(p.shadow,"none");assert.equal(p.tabs.length,6);assert.equal(p.tabs.filter(t=>t.active).length,1);const a=p.tabs.find(t=>t.active);assert.equal(a.bg,"rgb(13, 13, 13)");assert.equal(a.color,"rgb(255, 255, 255)");assert.ok(p.tabs.every(t=>t.border==="0px"&&parseFloat(t.radius)>=20));return p};
 const plan=await checkPlan();await page.locator("#planView .tabs > :is(div,button):visible").nth(1).click();await page.waitForTimeout(250);await checkPlan();
 await page.waitForFunction(()=>window.__PP_GANTT_BLOCK_DETAILS_V1__?.open,{},{timeout:20000});
 await page.evaluate(()=>{
  const bar=document.createElement("button");bar.className="pg2-bar";bar.__ppOperation={operation_id:"OP_DRY",operation_name:"Сушка",order:"2604",batch:4};bar.__ppKind="operation";document.body.append(bar);bar.click();bar.remove();
 });
 const gantt=page.locator("#ppGanttOperationDetails .pgd-panel.pp-sdk-dialog");await gantt.waitFor({state:"visible",timeout:10000});
 assert.equal(await gantt.locator("#pgdTitle").textContent(),"Сушка");
 const ganttStyle=await gantt.evaluate(e=>({bg:getComputedStyle(e).backgroundColor,padding:getComputedStyle(e).padding,radius:getComputedStyle(e).borderRadius,close:e.querySelector(".pgd-close")?.classList.contains("pp-sdk-Button")}));
 assert.equal(ganttStyle.bg,"rgb(255, 255, 255)");assert.equal(ganttStyle.padding,"24px");assert.ok(ganttStyle.close);await gantt.locator(".pgd-close").click();await gantt.waitFor({state:"hidden"});
 const docs=page.locator('.top .nav>span[aria-controls="ppDocumentsView"]');await docs.click();await page.locator("#ppDocumentsView").waitFor({state:"visible"});await verifyHeader("Documents");
 assert.deepEqual(errors,[],"No uncaught errors");
 console.log("SHARED_SDK_DIALOGS_VERIFIED",JSON.stringify({align,ganttStyle,bilingual:true,renamePersisted:true,createCancel:true,deleteCancel:true,planTabs:plan,errors}));
}finally{await browser.close()}
