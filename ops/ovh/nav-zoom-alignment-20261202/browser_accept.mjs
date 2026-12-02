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
 const errors=[];page.on("pageerror",e=>{const message=String(e.stack||e).split("\n").slice(0,5).join("\n").slice(0,1500);errors.push(message);console.log("SHARED_SELECT_PAGE_ERROR",message)});
 const selectTrigger=key=>page.locator('.pp-sdk-SelectControl[data-pp-shared-select="'+key+'"]');
 const menu=()=>page.locator('.pp-sdk-MenuList:popover-open');
 const native=key=>key==="language"?page.locator("#ppLanguageSelect"):key==="depth"?page.locator("#ppOptimizerDepthSelect"):page.locator("#planView select.pp-sdk-optimizer-select").filter({has:page.locator('option[value="duration"]')});
 const choose=async(key,value)=>{
  const source=native(key),trigger=selectTrigger(key);
  await trigger.waitFor({state:"visible"});
  const info=await source.evaluate((s,value)=>[...s.options].filter(o=>!o.disabled&&!o.hidden).map(o=>o.value).indexOf(value),value);
  assert.ok(info>=0,"Missing native option "+value);
  if(await trigger.getAttribute("aria-expanded")!=="true")await trigger.click();
  await menu().getByRole("option").nth(info).click();
  await page.waitForFunction(({key,value})=>document.querySelector('[data-pp-shared-select="'+key+'"]')?.previousElementSibling?.value===value,{key,value});
  assert.equal(await source.inputValue(),value);
 };
 const ready=async()=>{
  await page.reload({waitUntil:"domcontentloaded",timeout:45000});
  await page.waitForFunction(()=>window.__PP_LANGUAGE__?.installed&&window.__PP_PLAN_PRODUCTION_SDK_V1__&&typeof model==="object"&&model?.orders?.length>=1&&document.querySelector('[data-pp-shared-select="language"]'),null,{timeout:30000});
  if(await native("language").inputValue()!=="en")await choose("language","en");
  if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 };
 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
  assert.notEqual(out,old,"Authenticated HTML must receive shared SDK controls");assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 const nav=key=>page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="'+key+'"]')});
 const checkAlignment=async locale=>{
  await page.waitForFunction(()=>document.getElementById("ppNavZoomAlignmentStyle")&&document.querySelector("#planView .tabs")?.getClientRects().length&&document.getElementById("zoomLabel")?.getClientRects().length);
  const a=await page.evaluate(()=>{
   const round=v=>Math.round(v*100)/100;
   const box=(e)=>{const r=e.getBoundingClientRect();return {h:round(r.height),w:round(r.width),cy:r.top+r.height/2}};
   const item=e=>{
    const s=getComputedStyle(e),b=box(e),label=e.querySelector(":scope > .pp-i18n-route-label"),ls=label?getComputedStyle(label):null,after=label?getComputedStyle(label,"::after"):null;
    let offset,lh;
    if(label){offset=round(box(label).cy-b.cy);lh=ls.lineHeight}
    else{
     const range=document.createRange();range.selectNodeContents(e);
     const r=range.getBoundingClientRect();offset=round(r.top+r.height/2-b.cy);lh=s.lineHeight;
    }
    return {name:e.getAttribute("aria-label")||e.textContent.trim(),height:b.h,offset,lineHeight:lh,display:s.display,align:s.alignItems,justify:s.justifyContent,paddingTop:s.paddingTop,paddingBottom:s.paddingBottom,labelDisplay:ls?.display||null,afterHeight:after?.lineHeight||null,afterDisplay:after?.display||null,active:e.hasAttribute("data-pp-sdk-current")||e.classList.contains("a")};
   };
   const buttons=[...document.querySelectorAll(".top.pp-sdk-header .nav > span")].filter(e=>e.getClientRects().length).map(item);
   const tabs=[...document.querySelectorAll("#planView .tabs > :is(div,button)")].filter(e=>e.getClientRects().length).map(item);
   const controls=["zoomOut","zoomLabel","zoomIn"].map(id=>document.getElementById(id));
   const group=controls[0].parentElement,gs=getComputedStyle(group);
   return {buttons,tabs,group:{same:controls.every(c=>c.parentElement===group),border:[gs.borderTopWidth,gs.borderRightWidth,gs.borderBottomWidth,gs.borderLeftWidth],shadow:gs.boxShadow,outline:gs.outlineStyle,background:gs.backgroundColor,gap:gs.columnGap,align:gs.alignItems},zoom:controls.map(e=>{const s=getComputedStyle(e),b=box(e);return {id:e.id,height:b.h,width:b.w,offset:round(b.cy-box(group).cy),align:s.alignItems,justify:s.justifyContent,border:s.borderTopWidth}})};
  });
  console.log("NAV_ZOOM_ALIGNMENT_MEASUREMENTS",locale,JSON.stringify(a));
  assert.ok(a.buttons.length>=3&&a.tabs.length===6,"All header and planner navigation items present");
  assert.ok(a.buttons.some(x=>x.active)&&a.tabs.some(x=>x.active),"Active route styling preserved");
  for(const item of [...a.buttons,...a.tabs]){
   assert.ok(item.height>=40,JSON.stringify(item));
   assert.ok(Math.abs(item.offset)<=1.5,"Label not vertically centered: "+JSON.stringify(item));
   assert.equal(item.lineHeight,"20px",item.name);
   assert.equal(item.align,"center",item.name);assert.equal(item.justify,"center",item.name);
   assert.equal(item.paddingTop,"0px",item.name);assert.equal(item.paddingBottom,"0px",item.name);
   if(item.labelDisplay)assert.ok(["inline-flex","flex"].includes(item.labelDisplay),item.name+" must be a flex label");
   if(locale==="en"&&item.labelDisplay){assert.equal(item.afterHeight,"20px",item.name);assert.equal(item.afterDisplay,"block",item.name)}
  }
  assert.equal(a.group.same,true);assert.deepEqual(a.group.border,["0px","0px","0px","0px"]);assert.equal(a.group.shadow,"none");assert.equal(a.group.outline,"none");assert.equal(a.group.background,"rgba(0, 0, 0, 0)");assert.equal(a.group.gap,"4px");
  for(const item of a.zoom){assert.ok(item.width>0&&item.height>0,JSON.stringify(item));assert.ok(Math.abs(item.offset)<=.5,JSON.stringify(item));assert.equal(item.align,"center");assert.equal(item.justify,"center");assert.equal(item.border,"1px","Keep the individual control outline")}
  console.log("NAV_ZOOM_ALIGNMENT_"+locale.toUpperCase()+"_PASS",JSON.stringify(a));
 };
 const look=async trigger=>{
  await trigger.waitFor({state:"visible"});
  // Compare the same resting state, not an interpolated hover/focus
  // transition left over from the previous popup or locale change.
  await page.mouse.move(1,1);
  await trigger.evaluate(async t=>{
   if(document.activeElement===t)t.blur();
   const style=()=>getComputedStyle(t,"::before").boxShadow;
   let previous=style(),stable=0;
   for(let i=0;i<60&&stable<5;i++){
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const next=style();
    const animating=t.getAnimations({subtree:true}).some(a=>a.playState==="running");
    stable=next===previous&&!animating?stable+1:0;previous=next;
   }
   if(stable<5)throw Error("SDK resting style did not settle");
  });
  const closed=await trigger.evaluate(t=>{
   const s=getComputedStyle(t),before=getComputedStyle(t,"::before"),r=t.getBoundingClientRect();
   const native=t.previousElementSibling,ns=getComputedStyle(native);
   return {height:r.height,width:r.width,font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,radius:s.borderRadius,color:s.color,background:before.backgroundColor,shadow:before.boxShadow,variant:t.dataset.variant,sizeAttr:t.dataset.size,pill:t.hasAttribute("data-pill"),hiddenNative:ns.opacity==="0"&&ns.pointerEvents==="none"&&native.tabIndex===-1,chevron:!!t.querySelector(".pp-sdk-DropdownIconChevron")};
  });
  assert.equal(closed.height,40);assert.equal(closed.weight,"400");assert.equal(closed.size,"14px");assert.equal(closed.variant,"outline");assert.equal(closed.sizeAttr,"xl");assert.equal(closed.pill,true);assert.equal(closed.hiddenNative,true);assert.equal(closed.chevron,true);
  await trigger.click();
  const expectedMenu=await trigger.getAttribute("aria-controls");
  assert.equal(await menu().getAttribute("id"),expectedMenu,"Opened popup belongs to clicked select");
  // A language change schedules layout and translation asynchronously.
  // Wait for the selected check to be actually painted, rather than sampling
  // an SVG during a transient style/layout invalidation.
  try{
   const key=await trigger.getAttribute("data-pp-shared-select");
   await page.waitForFunction(({id,key})=>{
    const t=key?document.querySelector('[data-pp-shared-select="'+key+'"]'):null;
    const m=document.getElementById(t?.getAttribute("aria-controls")||id);
    const check=m?.querySelector('[role=option][data-selected] .pp-sdk-OptionCheck');
    if(!m?.matches(":popover-open")||!check?.isConnected)return false;
    const r=check.getBoundingClientRect(),cs=getComputedStyle(check);
    return cs.visibility==="visible"&&cs.display!=="none"&&r.width>0&&r.height>0;
   },{id:expectedMenu,key},{timeout:5000});
  }catch(e){
   console.log("SHARED_SELECT_CHECK_DIAGNOSTICS",JSON.stringify(await trigger.evaluate(t=>{
    const m=document.getElementById(t.getAttribute("aria-controls")),selected=m?.querySelector('[role=option][data-selected]'),check=selected?.querySelector(".pp-sdk-OptionCheck");
    const detail=e=>e?{outer:e.outerHTML.slice(0,800),connected:e.isConnected,rect:e.getBoundingClientRect().toJSON(),visibility:getComputedStyle(e).visibility,display:getComputedStyle(e).display}:null;
    return {key:t.dataset.ppSharedSelect||"equipment",lang:document.getElementById("ppLanguageSelect")?.value,menu:detail(m),selected:detail(selected),check:detail(check),active:document.activeElement?.outerHTML.slice(0,220)};
   })));
   throw e;
  }
  assert.equal(await menu().getAttribute("id"),await trigger.getAttribute("aria-controls"),"Popup stays attached to the live select");
  const opened=await menu().evaluate(m=>{
   const item=m.querySelector('[role=option][data-selected]'),inner=m.querySelector(".pp-sdk-MenuInner"),row=item?.querySelector(".pp-sdk-OptionInner");
   const s=getComputedStyle(m),i=getComputedStyle(inner),o=getComputedStyle(item),rr=getComputedStyle(row);
   return {radius:s.borderRadius,shadow:s.boxShadow,background:s.backgroundColor,innerRadius:i.borderRadius,innerBg:i.backgroundColor,optionFont:o.fontSize,optionWeight:o.fontWeight,optionHeight:item.getBoundingClientRect().height,check:getComputedStyle(row.querySelector(".pp-sdk-OptionCheck")).visibility,rowFont:rr.fontFamily,selected:item.getAttribute("aria-selected"),optionCount:m.querySelectorAll('[role=option]').length};
  });
  console.log("SHARED_SELECT_RENDERED",JSON.stringify({key:await trigger.getAttribute("data-pp-shared-select")||"equipment",...opened}));
  assert.equal(opened.selected,"true");assert.equal(opened.check,"visible");assert.ok(opened.optionCount>=2);
  const focus=await trigger.evaluate(t=>({key:t.dataset.ppSharedSelect||"equipment",insideLabel:!!t.closest("label"),focusedOption:document.activeElement?.matches(".pp-sdk-Option")===true}));
  console.log("SHARED_SELECT_POPUP_FOCUS",JSON.stringify(focus));
  assert.equal(focus.focusedOption,true,"Native label must not steal focus from the SDK listbox");
  await page.keyboard.press("Escape");await menu().waitFor({state:"hidden",timeout:3000});
  assert.equal(await menu().count(),0);
  assert.equal(await trigger.getAttribute("aria-expanded"),"false");
  return {closed,opened};
 };
 const compare=(a,b,key)=>{
  for(const k of Object.keys(a.closed).filter(k=>k!=="width"))assert.equal(a.closed[k],b.closed[k],key+" trigger "+k);
  for(const k of Object.keys(a.opened).filter(k=>k!=="optionCount"))assert.equal(a.opened[k],b.opened[k],key+" menu "+k);
 };
 await ready();
 await nav("equipment").click();
 const equipment=page.locator("#sectionView .pp-sdk-equipment-table .pp-sdk-SelectControl").first();
 const baseline=await look(equipment);
 console.log("EQUIPMENT_SHARED_SELECT",JSON.stringify(baseline));
 await nav("plan").click();
 await checkAlignment("en");
 const origObjective=await native("objective").inputValue(),origDepth=await native("depth").inputValue();
 for(const key of ["objective","depth","language"]){
  const actual=await look(selectTrigger(key));
  console.log("SHARED_SELECT_"+key,JSON.stringify(actual));compare(baseline,actual,key);
 }
 assert.equal(await selectTrigger("objective").evaluate(e=>e.getBoundingClientRect().width),await selectTrigger("depth").evaluate(e=>e.getBoundingClientRect().width));
 // Actual popup and keyboard controls, not selectOption on a native picker.
 await choose("objective",origObjective==="duration"?"cycles":"duration");
 await choose("objective",origObjective);
 await choose("depth","quick");await choose("depth","standard");await choose("depth",origDepth);
 await selectTrigger("objective").focus();await page.keyboard.press("Enter");
 await menu().waitFor({state:"visible"});await page.keyboard.press("ArrowDown");await page.keyboard.press("Enter");await menu().waitFor({state:"hidden",timeout:3000});assert.equal(await menu().count(),0);
 await choose("objective",origObjective);
 // Native disable changes must reach the visible SDK control immediately.
 await selectTrigger("depth").click();await menu().waitFor({state:"visible"});
 await native("depth").evaluate(s=>s.disabled=true);
 await page.waitForFunction(()=>document.querySelector('[data-pp-shared-select="depth"]')?.getAttribute("aria-disabled")==="true"&&!document.querySelector(".pp-sdk-MenuList:popover-open"));
 await selectTrigger("depth").click({force:true});assert.equal(await menu().count(),0);assert.equal(await native("depth").inputValue(),origDepth);
 await native("depth").evaluate(s=>s.disabled=false);
 await page.waitForFunction(()=>document.querySelector('[data-pp-shared-select="depth"]')?.getAttribute("aria-disabled")==="false");
 await choose("language","ru");
 await page.waitForFunction(()=>document.getElementById("ppOptimizerDepthLabel")?.textContent?.trim()==="Тщательность оптимизации"&&[...document.querySelectorAll("[data-pp-shared-select]")].every(t=>t.querySelector(".pp-sdk-TriggerText")?.textContent===t.previousElementSibling?.selectedOptions?.[0]?.textContent?.trim()),null,{timeout:15000});
 await checkAlignment("ru");
 for(const key of ["objective","depth","language"]){
  const actual=await look(selectTrigger(key));compare(baseline,actual,key+" RU");
  assert.equal(await selectTrigger(key).locator(".pp-sdk-TriggerText").textContent(),await native(key).evaluate(s=>s.selectedOptions[0].textContent.trim()));
 }
 await choose("language","en");
 await ready();await nav("plan").click();
 for(const key of ["objective","depth","language"])await selectTrigger(key).waitFor({state:"visible"});
 assert.equal(await page.locator("[data-pp-shared-select]").count(),3);
 assert.deepEqual(errors,[],"No uncaught page errors");
 await checkAlignment("en");
 console.log("NAV_ZOOM_ALIGNMENT_"+(live?"LIVE":"CANDIDATE")+"_PASS");
}finally{await browser.close()}
