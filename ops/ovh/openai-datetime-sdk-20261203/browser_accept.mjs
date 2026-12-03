import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {randomUUID,randomBytes} from "node:crypto";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {patchPreview} from "./patch.mjs";
async function verifySearchFrameChain(searchField,phase,index){
 const frame=await searchField.evaluate(input=>{
  const search=input.closest('[class*="Search"]');
  if(!search)throw Error("Official SDK Search container not found");
  const owner=search.querySelector('[data-variant="outline"][data-has-start-adornment]');
  if(!owner||!owner.contains(input))throw Error("Official SDK Input.Container not found");
  const snap=(node,pseudo)=>{
   const s=getComputedStyle(node,pseudo);
   const widths=["Top","Right","Bottom","Left"].map(x=>s["border"+x+"Width"]);
   const styles=["Top","Right","Bottom","Left"].map(x=>s["border"+x+"Style"]);
   return {display:s.display,borders:widths,styles,shadow:s.boxShadow,outline:s.outlineStyle,outlineWidth:s.outlineWidth,content:pseudo?s.content:undefined};
  };
  const chain=[];
  for(let n=input;n;n=n.parentElement){
   chain.push({tag:n.tagName,cls:typeof n.className==="string"?n.className:"",owner:n===owner,
    main:snap(n),before:snap(n,"::before"),after:snap(n,"::after")});
   if(n===search)break;
  }
  return {chain,ownerWidth:owner.getBoundingClientRect().width,inputWidth:input.getBoundingClientRect().width};
 });
 const hasBorder=s=>s.borders.some((n,i)=>parseFloat(n)>0&&s.styles[i]!=="none"&&s.styles[i]!=="hidden");
 const paints=s=>s.display!=="none"&&s.display!=="contents"&&(hasBorder(s)||s.shadow!=="none"||(s.outline!=="none"&&parseFloat(s.outlineWidth)>0));
 const actual=frame.chain.filter(node=>paints(node.main));
 assert.equal(actual.length,1,JSON.stringify({phase,index,frame}));
 assert.equal(actual[0].owner,true,JSON.stringify({phase,index,frame}));
 assert.equal((actual[0].main.shadow.match(/inset/g)||[]).length,1,JSON.stringify({phase,index,frame}));
 for(const node of frame.chain){
  for(const p of [node.before,node.after]){
   if(p.content!=="none"&&p.content!=="normal")assert.equal(paints(p),false,JSON.stringify({phase,index,node}));
  }
 }
 assert.ok(frame.ownerWidth>=140&&frame.inputWidth>=60,JSON.stringify({phase,index,frame}));
 console.log("OPENAI_DATETIME_SEARCH_FRAME_CHAIN_PASS",JSON.stringify({phase,index,chain:frame.chain.map(x=>({cls:x.cls,owner:x.owner,display:x.main.display,borders:x.main.borders,shadow:x.main.shadow}))}));
}
async function verifyTimeMenu(page,index){
 const menu=page.locator(".pp-dt-time-options-menu:visible");
 await menu.waitFor({state:"visible"});
 const metrics=await menu.evaluate((el,index)=>{
  const box=el.getBoundingClientRect();
  const search=el.querySelector('input[role="combobox"]');
  const options=[...el.querySelectorAll(".pp-dt-time-option")];
  const labels=options.map(o=>{
   const label=o.querySelector(".pp-dt-time-option-label");
   const range=document.createRange();range.selectNodeContents(label);
   const text=range.getBoundingClientRect(),outer=o.getBoundingClientRect();
   let left=box.left,right=box.right;
   for(let p=label.parentElement;p&&p!==el;p=p.parentElement){
    const c=getComputedStyle(p),r=p.getBoundingClientRect();
    if(/hidden|clip|auto|scroll/.test(c.overflowX)){left=Math.max(left,r.left+p.clientLeft);right=Math.min(right,r.left+p.clientLeft+p.clientWidth)}
   }
   return {value:label.textContent,visibleWidth:Math.max(0,Math.min(text.right,right)-Math.max(text.left,left)),textWidth:text.width,textHeight:text.height,rowWidth:outer.width};
  });
  const list=options[0]?.parentElement;
  return {index,width:box.width,search:search?.getBoundingClientRect().width,count:labels.length,scrollWidth:list?.scrollWidth,clientWidth:list?.clientWidth,labels};
 },index);
 assert.equal(metrics.count,index===0?24:60,JSON.stringify(metrics));
 assert.ok(metrics.width>=179&&metrics.width<=181,JSON.stringify(metrics));
 assert.ok(metrics.search>=60,JSON.stringify(metrics));
 assert.ok(metrics.scrollWidth<=metrics.clientWidth+1,JSON.stringify(metrics));
 for(const label of metrics.labels){
  assert.match(label.value,/^\d\d$/);
  assert.ok(label.textWidth>=12&&label.textHeight<=24&&label.rowWidth>=100&&label.visibleWidth>=label.textWidth-1,JSON.stringify({metrics:{...metrics,labels:undefined},label}));
 }
 const searchField=menu.locator('input[role="combobox"]');
 await searchField.focus();
 const border=await searchField.evaluate(input=>{
  const outer=input.closest('[data-variant="outline"][data-has-start-adornment]');
  if(!outer)throw Error("Official SDK Input.Container not found");
  const a=getComputedStyle(input),b=getComputedStyle(outer);
  const widths=s=>[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth];
  return {inputBorders:widths(a),inputShadow:a.boxShadow,inputOutline:a.outlineStyle,inputRadius:a.borderRadius,
    inputBackground:a.backgroundColor,inputPaddingLeft:a.paddingLeft,outerBorders:widths(b),outerOutline:b.outlineStyle,
    outerShadow:b.boxShadow,outerRadius:b.borderRadius,focused:document.activeElement===input};
 });
 assert.ok(border.focused,JSON.stringify(border));
 assert.deepEqual(border.inputBorders,["0px","0px","0px","0px"],JSON.stringify(border));
 assert.equal(border.inputShadow,"none",JSON.stringify(border));
 assert.equal(border.inputOutline,"none",JSON.stringify(border));
 assert.equal(border.inputRadius,"0px",JSON.stringify(border));
 assert.equal(border.inputBackground,"rgba(0, 0, 0, 0)",JSON.stringify(border));
 assert.equal(border.inputPaddingLeft,"0px",JSON.stringify(border));
 assert.deepEqual(border.outerBorders,["0px","0px","0px","0px"],JSON.stringify(border));
 assert.equal(border.outerOutline,"none",JSON.stringify(border));
 assert.equal((border.outerShadow.match(/inset/g)||[]).length,1,JSON.stringify(border));
 assert.notEqual(border.outerRadius,"0px",JSON.stringify(border));
 // Let legacy DOM decoration and delayed CSS/focus transitions finish.
 await page.waitForTimeout(900);
 await verifySearchFrameChain(searchField,"settled-focused",index);
 await searchField.blur();
 await page.waitForTimeout(180);
 await verifySearchFrameChain(searchField,"settled-unfocused",index);
 await searchField.focus();
 console.log("OPENAI_DATETIME_SEARCH_SINGLE_OUTLINE_PASS",JSON.stringify({index,...border}));
 console.log("OPENAI_DATETIME_NUMERIC_MENU_LAYOUT_PASS",JSON.stringify({...metrics,labels:metrics.labels.slice(0,2)}));
}
const origin="https://app.liftorbit.app";
const candidate=process.argv.includes("--candidate");
const session=process.env.PP_DATETIME_QA_SESSION;
assert(session,"Disposable QA session path required");
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const stored=existsSync(session)?JSON.parse(readFileSync(session,"utf8")):null;
 const context=await browser.newContext({viewport:{width:1600,height:950},timezoneId:"Europe/Ljubljana",locale:"en-US",...(stored?{storageState:stored.state}:{})});
 const page=await context.newPage();
 const request=(path,method="GET",body)=>page.evaluate(async({path,method,body})=>{
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 },{path,method,body});
 await page.goto(origin+"/",{waitUntil:"domcontentloaded",timeout:45000});
 let id=stored?.id;
 if(!stored){
  assert(candidate,"Live QA must reuse the isolated candidate session");
  const account=await request("/api/auth/register","POST",{email:"datetime-sdk-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Disposable date/time picker QA"});
  assert.equal(account.status,200);
  id="prj_start_"+randomUUID().replaceAll("-","").slice(0,13);
 }
 // Reset only the disposable QA account's synthetic model before each pass.
 const m={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-11-30T08:00:00",
  equipment:[{id:"M1",__ppid:"M1",name:"QA press",kind:"pressing",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:30}}],
  orders:[{id:"2601",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"},ship_by:"2099-12-01T08:00"},{id:"2602",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"}}],
  employees:[{id:"E1",name:"QA operator",role:"operator",shift:"day"}],
  materials:[{id:"M",name:"QA material",unit:"kg",initial_stock:1000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
  technical_processes:[{id:"P",name:"QA process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:30,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"}]}]}]};
 m.autoclaves=structuredClone(m.equipment);
 const record={id,name:"Synthetic date/time picker QA",model:m,revision:1,lastPlan:null};
 assert.equal((await request("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([record]),"prodplan.project.active.v2":id}})).status,200);
 writeFileSync(session,JSON.stringify({id,state:await context.storageState()}),{mode:0o600});
 if(candidate)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
  assert.notEqual(out,old,"Authenticated candidate HTML must contain SDK roots");
  assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 const errors=[];
 page.on("pageerror",e=>{errors.push(e.message.slice(0,200));console.log("OPENAI_DATETIME_REAL_PAGE_ERROR",e.message.slice(0,300))});
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_DATE_TIME_SDK__?.installed&&window.__PP_LANGUAGE__?.installed&&typeof model==="object"&&model?.orders?.length===2,null,{timeout:35000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode"))){
  const card=page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]');
  if(await card.count())await card.click();else await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 }
 const nav=key=>page.locator(".side .item").filter({has:page.locator('[data-pp-solar-holder="'+key+'"]')});
 const inspect=async section=>{
  await page.waitForFunction(()=>{
   const controls=[...document.querySelectorAll('input:is([type=date],[type=time],[type=datetime-local])')].filter(i=>!i.hidden&&i.getClientRects().length&&getComputedStyle(i).display!=="none");
   return controls.every(i=>i.dataset.ppDtNative==="1"&&i.nextElementSibling?.matches('.pp-dt-root[data-ready="1"]'));
  },null,{timeout:20000});
  const found=await page.evaluate(()=>{
   const visible=e=>e&&e.getClientRects().length>0&&getComputedStyle(e).display!=="none";
   return [...document.querySelectorAll('input:is([type=date],[type=time],[type=datetime-local])')].filter(visible).map(i=>{
    const host=i.nextElementSibling;
    return {type:i.type,id:i.id,field:i.dataset.f||i.dataset.ppCalendarField||"",value:i.value,managed:i.dataset.ppDtNative==="1",triggers:[...host.querySelectorAll(".pp-dt-date-trigger,.pp-dt-time-trigger")].map(e=>({label:e.textContent.trim(),height:e.getBoundingClientRect().height,radius:getComputedStyle(e).borderRadius,font:getComputedStyle(e).fontSize}))};
   });
  });
  for(const field of found){assert(field.managed);assert.equal(field.triggers.length,field.type==="datetime-local"?2:1,JSON.stringify(field));for(const t of field.triggers){assert.ok(Math.abs(t.height-40)<1,JSON.stringify(t));assert.equal(t.radius,"9999px",JSON.stringify(t));assert.equal(t.font,"14px",JSON.stringify(t))}}
  console.log("OPENAI_DATETIME_REAL_SECTION",section,JSON.stringify(found));
  return found;
 };
 async function chooseDate(trigger,day){
  await trigger.click();
  const calendar=page.locator('[data-calendar]:visible').last();await calendar.waitFor({state:"visible"});
  await calendar.locator("button").filter({hasText:new RegExp("^"+day+"$")}).click();
  await page.locator('[data-calendar]:visible').waitFor({state:"hidden",timeout:5000});
 }
 async function chooseTime(trigger,h,m){
  await trigger.click();
  const panel=page.locator(".pp-dt-time-panel:visible");await panel.waitFor({state:"visible"});
  for(const [index,v] of [[0,h],[1,m]]){
   await panel.locator(".pp-dt-time-part-"+index).click();
   await verifyTimeMenu(page,index);
   await page.getByRole("option",{name:v,exact:true}).filter({visible:true}).click();
   await page.waitForFunction(({index,v})=>document.querySelector(".pp-dt-time-panel .pp-dt-time-part-"+index)?.textContent.trim()===v,{index,v});
  }
  await panel.getByRole("button",{name:"Apply",exact:true}).click();
  await panel.waitFor({state:"hidden",timeout:5000});
 }
 await nav("plan").click();
 const plan=page.locator("#planView");
 const planDate=plan.locator('input[type=date]').first(),planTime=plan.locator('input[type=time]').first();
 await planDate.locator("+ .pp-dt-root[data-ready='1']").waitFor({state:"visible",timeout:20000});
 await planTime.locator("+ .pp-dt-root[data-ready='1']").waitFor({state:"visible",timeout:20000});
 const fields=await inspect("Plan");assert(fields.some(f=>f.type==="date")&&fields.some(f=>f.type==="time"));
 for(const field of [planDate,planTime])assert.equal(await field.locator('+ .pp-dt-root button[aria-label="Clear current value"]').count(),0,"No clear buttons on planning start");
 assert.equal(await page.evaluate(()=>window.__PP_DATE_TIME_SDK__.version),"openai-apps-sdk-ui-0.2.2-incremental-v5");
 await page.waitForTimeout(750);
 const beforeGantt=await page.evaluate(()=>window.__PP_DATE_TIME_SDK__.stats());
 await page.evaluate(async()=>{
  const area=document.createElement("div");area.style.cssText="position:absolute;left:-20000px;top:0;contain:strict;width:600px;height:200px";
  document.getElementById("planView").append(area);
  for(let f=0;f<12;f++){
   const frag=document.createDocumentFragment();
   for(let i=0;i<500;i++){const bar=document.createElement("span");bar.textContent="QA "+i;frag.append(bar)}
   area.replaceChildren(frag);await new Promise(requestAnimationFrame);
  }
  area.remove();
 });
 await page.waitForTimeout(750);
 const afterGantt=await page.evaluate(()=>window.__PP_DATE_TIME_SDK__.stats());
 assert.equal(afterGantt.fullScans,beforeGantt.fullScans);
 assert.equal(afterGantt.renders,beforeGantt.renders);
 assert.ok(afterGantt.checked-beforeGantt.checked<=4,JSON.stringify({beforeGantt,afterGantt}));
 console.log("OPENAI_DATETIME_REAL_GANTT_MUTATION_ISOLATION_PASS",JSON.stringify({beforeGantt,afterGantt}));
 // The planner initializes its date/time from the current planning context,
 // not necessarily the synthetic model's historical start date.
 const actualStart=await planDate.inputValue();
 const dateTarget=await planDate.evaluate(el=>{
  const [year,month,day]=el.value.split("-").map(Number);
  const end=new Date(year,month,0).getDate();
  const candidates=[25,...Array.from({length:end},(_,i)=>i+1)];
  for(const n of candidates){
   if(n===day||n>end)continue;
   const v=el.value.slice(0,8)+String(n).padStart(2,"0"),probe=el.cloneNode(false);
   probe.value=v;
   if(probe.validity.valid)return {value:v,day:n};
  }
  throw Error("No alternative valid date in the currently selected month");
 });
 async function waitValue(locator,expected,label){
  try{
   await page.waitForFunction(({id,expected})=>document.getElementById(id)?.value===expected,{id:await locator.getAttribute("id"),expected},{timeout:10000});
  }catch(e){console.log("OPENAI_DATETIME_REAL_VALUE_DIAGNOSTICS",JSON.stringify({label,expected,actual:await locator.inputValue(),errors,adapter:await page.evaluate(()=>window.__PP_DATE_TIME_SDK__?.inspect())}));throw e}
 }
 await chooseDate(planDate.locator("+ .pp-dt-root .pp-dt-date-trigger"),dateTarget.day);
 await waitValue(planDate,dateTarget.value,"planning start date");
 const timeTarget=await planTime.inputValue()==="09:15"?"10:30":"09:15";
 await chooseTime(planTime.locator("+ .pp-dt-root .pp-dt-time-trigger"),...timeTarget.split(":"));
 await waitValue(planTime,timeTarget,"planning start time");
 console.log("OPENAI_DATETIME_REAL_PLANNING_DATE_CHANGE",JSON.stringify({before:actualStart,after:dateTarget.value,time:timeTarget}));
 console.log("OPENAI_DATETIME_REAL_PLANNING_START_PASS");
 await nav("orders").click();
 const deadline=page.locator('#sectionView input[data-f="ship_by"]').first();
 await deadline.locator("+ .pp-dt-root[data-ready='1']").waitFor({state:"visible",timeout:20000});
 assert((await inspect("Orders")).some(f=>f.type==="datetime-local"));
 await chooseDate(deadline.locator("+ .pp-dt-root .pp-dt-date-trigger"),2);
 await chooseTime(deadline.locator("+ .pp-dt-root .pp-dt-time-trigger"),"19","15");
 assert.equal(await deadline.inputValue(),"2099-12-02T19:15");
 const imported=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/project/model/import"&&r.request().method()==="POST",{timeout:30000});
 await page.locator("#sectionView [data-order-save]").click();assert.ok((await imported).ok());
 await page.waitForFunction(()=>model?.orders?.[0]?.ship_by==="2099-12-02T19:15",null,{timeout:20000});
 console.log("OPENAI_DATETIME_REAL_ORDER_DEADLINE_PERSISTENCE_PASS");
 await nav("employees").click();
 const calendarPanel=page.locator("[data-pp-weekly-calendar]");
 await calendarPanel.waitFor({state:"visible"});
 const start=calendarPanel.locator('input[data-pp-calendar-field="start"]').first();
 await start.locator("+ .pp-dt-root[data-ready='1']").waitFor({state:"visible",timeout:20000});
 assert((await inspect("Work schedules")).some(f=>f.type==="time"));
 await chooseTime(start.locator("+ .pp-dt-root .pp-dt-time-trigger"),"08","30");
 assert.equal(await start.inputValue(),"08:30");
 await calendarPanel.locator("[data-pp-add-break]").first().click();
 await calendarPanel.locator("[data-pp-calendar-break] .pp-dt-time-trigger").last().waitFor({state:"visible",timeout:15000});
 await inspect("Dynamically added break");
 // Restore the unsaved work-schedule test by navigating away; no other model is affected.
 await nav("materials").click();await page.locator("#sectionView").waitFor({state:"visible"});await inspect("Materials");
 // Exercise every accessible top-level production view. Any native date or time
 // fields created by another editor are handled by the same global adapter.
 for(const key of ["equipment","production","analytics"]){
  const item=nav(key);if(await item.count()&&await item.first().isVisible()){await item.first().click();await page.waitForTimeout(600);await inspect(key)}
 }
 await nav("orders").click();await deadline.locator("+ .pp-dt-root[data-ready='1']").waitFor({state:"visible"});
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await page.waitForFunction(()=>document.documentElement.lang==="ru");
 await inspect("Orders RU");
 await page.locator("#ppLanguageSelect").selectOption("en");
 assert.deepEqual(errors,[],"No uncaught browser errors in candidate or live application");
 console.log("OPENAI_DATETIME_ALL_REAL_VIEWS_"+(candidate?"CANDIDATE":"LIVE")+"_PASS");
}finally{await browser.close()}
