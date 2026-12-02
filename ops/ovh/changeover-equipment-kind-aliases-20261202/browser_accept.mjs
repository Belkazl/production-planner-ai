import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview,patchSource} from "./patch.mjs";
assert.equal(patchPreview("<html>login</html>"),"<html>login</html>");assert.ok(patchSource("/* PP_SETUP_STATE_SELECTS_V1 */\nconst assistantHtml=renderPage();\n").includes("ppSetupEquipmentKindAliasesPage(renderPage());"));
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const base="https://app.liftorbit.app",live=process.env.PP_SETUP_EQUIPMENT_ALIASES_LIVE==="1";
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
 const panel=page.locator("#ppEquipmentSetupEditor"),row=i=>panel.locator('tr[data-pp-rule-index="'+i+'"]'),field=(i,key)=>row(i).locator('[data-pp-rule-field="'+key+'"]');
 const ready=async()=>{
  await page.reload({waitUntil:"domcontentloaded",timeout:45000});
  await page.waitForFunction(()=>window.__PP_EQUIPMENT_SETUP_EDITOR_V1__&&document.getElementById("ppEquipmentSetupEditorStyle")?.textContent.includes(".pp-setup-custom")&&typeof model==="object"&&model?.orders?.length>=1,null,{timeout:30000});
  if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
  await nav("equipment").click();await panel.waitFor({state:"visible",timeout:15000});
  await row(0).waitFor({state:"visible",timeout:15000});
 };
 const persisted=async(predicate,label)=>{
  for(let n=0;n<40;n++){
   const response=await page.evaluate(async()=>{const r=await fetch("/api/model",{credentials:"same-origin",cache:"no-store"});return r.ok?await r.json():null});
   if(response?.model&&predicate(response.model))return response.model;
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.fail(label+" was not persisted");
 };
 const save=async()=>{
  const [request,response]=await Promise.all([
   page.waitForRequest(r=>r.url().includes("/api/project/model/import")&&r.method()==="POST",{timeout:20000}),
   page.waitForResponse(r=>r.url().includes("/api/project/model/import")&&r.request().method()==="POST",{timeout:30000}),
   panel.locator("[data-pp-save-setup]").click()
  ]);
  assert.ok(response.ok(),"Native model import must succeed");return request.postDataJSON().model;
 };
 await ready();
 assert.match(await panel.locator("h2").innerText(),/^(Переналадки|Changeovers)$/);
 assert.equal(await field(0,"duration_min").inputValue(),"15");
 assert.equal(await field(0,"setup_parameter").inputValue(),"color");
 assert.equal(await field(0,"equipment_ref").inputValue(),"kind:press");
 assert.equal(await page.evaluate(()=>model.setup_rules[0].equipment_ref),"press");
 const equipmentChoices=await field(0,"equipment_ref").evaluate(s=>[...s.options].map(o=>({value:o.value,text:o.textContent})));
 assert.equal(equipmentChoices.filter(o=>o.value==="kind:press").length,1);
 assert.equal(equipmentChoices.filter(o=>o.value==="press").length,0);
 assert.equal(equipmentChoices.filter(o=>o.value==="kind:oven").length,1);
 assert.ok(equipmentChoices.some(o=>o.value==="M1")&&equipmentChoices.some(o=>o.value==="M2"));
 assert.match(equipmentChoices.find(o=>o.value==="kind:press").text,/^(Type:|Тип:) press$/);
 assert.equal(await row(0).locator("[data-pp-rule-field]").count(),8);
 assert.equal(await row(0).locator("select").count(),5);
 assert.equal(await panel.locator("datalist").count(),0);
 const trigger=(i,key)=>row(i).locator('select[data-pp-rule-field="'+key+'"] + .pp-sdk-SelectControl');
 const menu=()=>page.locator(".pp-sdk-MenuList:popover-open");
 const choose=async(i,key,value)=>{
  const native=field(i,key),control=trigger(i,key);
  await control.waitFor({state:"visible"});
  const index=await native.evaluate((s,value)=>[...s.options].filter(o=>!o.disabled&&!o.hidden).findIndex(o=>o.value===value),value);
  assert.ok(index>=0,"Missing SDK option "+value);
  await control.scrollIntoViewIfNeeded();
  await control.click();
  await menu().getByRole("option").nth(index).click();
 };
 const appearance=async(i,key)=>trigger(i,key).evaluate(e=>{
  const s=getComputedStyle(e),r=e.getBoundingClientRect();
  return {height:r.height,display:s.display,radius:s.borderRadius,border:s.borderTopWidth,font:s.fontSize,weight:s.fontWeight,align:s.alignItems};
 });
 await trigger(0,"setup_parameter").waitFor({state:"visible"});
 await trigger(0,"from_state").waitFor({state:"visible"});
 await trigger(0,"to_state").waitFor({state:"visible"});
 const baseline=await appearance(0,"setup_parameter");
 const numericStyle=await field(0,"duration_min").evaluate(input=>{
  const wrap=input.parentElement,w=getComputedStyle(wrap),s=getComputedStyle(input),r=wrap.getBoundingClientRect();
  return {pill:wrap.hasAttribute("data-pill"),height:r.height,radius:w.borderRadius,inputBorder:s.borderTopWidth,inputShadow:s.boxShadow,spinner:getComputedStyle(input,"::-webkit-inner-spin-button").webkitAppearance};
 });
 assert.equal(numericStyle.pill,true);assert.equal(numericStyle.height,baseline.height);assert.equal(numericStyle.inputBorder,"0px");assert.equal(numericStyle.inputShadow,"none");
 assert.ok(parseFloat(numericStyle.radius)>=numericStyle.height/2,"Number input must have the SDK pill outline");
 const checkboxStyle=await field(0,"forbidden").evaluate(input=>{
  const box=input.nextElementSibling;return {nativeOpacity:getComputedStyle(input).opacity,boxClass:box?.className,width:box?.getBoundingClientRect().width,height:box?.getBoundingClientRect().height};
 });
 assert.equal(checkboxStyle.nativeOpacity,"0");assert.equal(checkboxStyle.boxClass,"pp-sdk-calendar-Checkbox");assert.equal(checkboxStyle.width,18);assert.equal(checkboxStyle.height,18);
 await field(0,"forbidden").check({force:true});assert.equal(await field(0,"forbidden").evaluate(e=>e.nextElementSibling.dataset.state),"checked");
 await field(0,"forbidden").uncheck({force:true});assert.equal(await field(0,"forbidden").evaluate(e=>e.nextElementSibling.dataset.state),"unchecked");

 assert.deepEqual(await appearance(0,"from_state"),baseline,"From must share the parameter SDK component");
 assert.deepEqual(await appearance(0,"to_state"),baseline,"To must share the parameter SDK component");
 assert.equal(await field(0,"from_state").inputValue(),"A");assert.equal(await field(0,"to_state").inputValue(),"B");
 await choose(0,"setup_parameter","size");
 await page.waitForFunction(()=>[...document.querySelector('#ppEquipmentSetupEditor tr[data-pp-rule-index="0"] select[data-pp-rule-field="from_state"]').options].some(o=>o.value==="S"));
 await choose(0,"setup_parameter","color");
 await page.waitForFunction(()=>![...document.querySelector('#ppEquipmentSetupEditor tr[data-pp-rule-index="0"] select[data-pp-rule-field="from_state"]').options].some(o=>o.value==="S"));
 assert.equal(await field(0,"from_state").inputValue(),"A");
 const custom=panel.locator("#ppSetupCustomValue");
 const customValue=async(i,key)=>field(i,key).evaluate(s=>[...s.options].at(-1).value);
 const geom=await panel.evaluate(e=>{const r=e.getBoundingClientRect();return {width:r.width,top:r.top,viewport:innerHeight}});
 assert.ok(geom.width>0&&geom.top<geom.viewport,"Equipment rules must be immediately discoverable");
 const verifySingleEditor=async()=>{
  const forms=await page.evaluate(()=>{
   const root=document.getElementById("sectionView"),legacy=root.querySelectorAll(".pp-setup-box:has(#ppSetupBody),[data-pp-legacy-setup-editor]"),current=root.querySelectorAll("#ppEquipmentSetupEditor");
   const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=="hidden";
   return {legacy:legacy.length,legacyVisible:[...legacy].filter(visible).length,current:current.length,currentVisible:[...current].filter(visible).length};
  });
  if(forms.legacy!==1){
   console.log("NATIVE_SETUP_DOM_DIAG",JSON.stringify(await page.evaluate(()=>({
    titles:[...document.querySelectorAll("h1,h2,h3,h4,b,strong")].filter(e=>/setup rules|правила переналад|переналадки/i.test(e.textContent.trim())&&e.textContent.trim().length<80).map(e=>({text:e.textContent.trim(),id:e.id,cls:e.className,parent:e.parentElement?.className,inSection:!!e.closest("#sectionView")})),
    buttons:[...document.querySelectorAll("button")].filter(e=>!e.closest("#ppEquipmentSetupEditor")&&(/setup|переналад/i.test(e.textContent+" "+[...e.attributes].map(a=>a.name+"="+a.value).join(" ")))).map(e=>({text:e.textContent.trim(),attrs:[...e.attributes].map(a=>[a.name,a.value]),ancestors:(()=>{const a=[];for(let p=e.parentElement;p&&a.length<6;p=p.parentElement)a.push({tag:p.tagName,id:p.id,cls:String(p.className),tables:p.querySelectorAll("table").length,heads:[...p.querySelectorAll("th")].slice(0,12).map(x=>x.textContent.trim())});return a})()}))
   }))));
  }
  assert.equal(forms.legacy,1,"Regression fixture must contain the old native form");
  assert.equal(forms.legacyVisible,0,"Legacy duplicate must be hidden");
  assert.equal(forms.current,1);assert.equal(forms.currentVisible,1);
  return forms;
 };
 const forms=await verifySingleEditor();

 await field(0,"duration_min").fill("-1");
 await panel.locator("[data-pp-save-setup]").click();
 await page.waitForFunction(()=>document.querySelector("#ppEquipmentSetupEditor .pp-setup-status")?.textContent.length>0);
 assert.equal(await page.evaluate(()=>model.setup_rules[0].duration_min),15);
 await field(0,"duration_min").fill("25");
 await panel.locator("[data-pp-add-setup]").click();
 await row(1).waitFor({state:"visible"});
 await field(1,"equipment_ref").selectOption("M2",{force:true});
 await field(1,"setup_parameter").selectOption("color",{force:true});
 await choose(1,"from_state","B");
 assert.equal(await field(1,"from_state").inputValue(),"B");
 await choose(1,"to_state",await customValue(1,"to_state"));
 await custom.waitFor({state:"visible"});await custom.fill("cancelled QA value");
 await panel.locator("[data-pp-setup-custom-cancel]").click();
 assert.equal(await field(1,"to_state").inputValue(),"*");
 await choose(1,"to_state",await customValue(1,"to_state"));
 await custom.waitFor({state:"visible"});await custom.fill("QA custom value");
 await panel.locator("[data-pp-setup-custom-apply]").click();
 assert.equal(await field(1,"to_state").inputValue(),"QA custom value");
 assert.equal(await panel.locator("datalist").count(),0);
 assert.deepEqual(await appearance(1,"to_state"),baseline);
 await field(1,"duration_min").fill("35");await field(1,"employee_ref").selectOption("E1",{force:true});await field(1,"employee_count").fill("1");
 const submitted=await save();
 assert.equal(submitted.setup_rules.length,2);
 assert.equal(submitted.setup_rules[0].id,"QA_SETUP");assert.equal(submitted.setup_rules[0].duration_min,25);assert.equal(submitted.setup_rules[0].equipment_ref,"press");
 const rule=submitted.setup_rules[1];assert.equal(rule.equipment_ref,"M2");assert.equal(rule.setup_parameter,"color");assert.equal(rule.from_state,"B");assert.equal(rule.to_state,"QA custom value");assert.equal(rule.duration_min,35);assert.equal(rule.employee_ref,"E1");assert.equal(rule.employee_count,1);
 assert.equal(submitted.orders.length,1);assert.equal(submitted.equipment.length,2);
 assert.equal(submitted.technical_processes[0].operations[0].setup_parameter,"color");
 await persisted(m=>m.setup_rules?.length===2&&m.setup_rules.some(r=>r.id===rule.id&&r.duration_min===35&&r.employee_count===1),"Add and edit");
 await ready();assert.equal(await field(0,"equipment_ref").inputValue(),"kind:press");assert.equal(await field(0,"duration_min").inputValue(),"25");assert.equal(await field(1,"duration_min").inputValue(),"35");assert.equal(await field(1,"to_state").inputValue(),"QA custom value");
 await row(1).locator("[data-pp-remove-setup]").click();
 await save();
 await persisted(m=>m.setup_rules?.length===1&&m.setup_rules[0].id==="QA_SETUP"&&m.setup_rules[0].duration_min===25,"Delete");
 await ready();assert.equal(await panel.locator("tr[data-pp-rule-index]").count(),1);await verifySingleEditor();
 await nav("production").click();
 await page.waitForFunction(()=>/^(Production|Производство)$/i.test(document.querySelector("#sectionView .titlebar h1")?.textContent.trim()||""),null,{timeout:15000});
 const operation=await page.evaluate(()=>({field:!!document.querySelector('#sectionView [data-of="setup_parameter"]'),value:model.technical_processes[0].operations[0].setup_parameter}));
 assert.equal(operation.value,"color");
 console.log("SETUP_EQUIPMENT_ALIASES_VERIFIED",JSON.stringify({added:true,edited:true,deleted:true,reloaded:true,identicalSDKSelects:true,customValueSaved:true,parameterValuesRefreshed:true,operationParameterPreserved:true,nativeOperationControl:operation.field,visible:geom,forms,numericStyle,checkboxStyle,equipmentChoices,legacyReferencePreserved:true,errors}));
 assert.equal(errors.filter(e=>/ppEquipmentSetup|setup editor/i.test(e)).length,0);
}finally{await browser.close()}
