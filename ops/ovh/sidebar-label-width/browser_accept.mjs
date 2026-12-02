import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const live=process.env.PP_SIDEBAR_LABEL_WIDTH_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:"Europe/Ljubljana"});
 const request=(path,method="GET",body)=>page.evaluate(async({path,method,body})=>{
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 },{path,method,body});
 await page.goto("https://app.liftorbit.app/",{waitUntil:"domcontentloaded",timeout:45000});
 assert.equal((await request("/api/auth/register","POST",{email:"sidebar-label-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Synthetic navigation QA"})).status,200);
 const id="prj_start_"+randomUUID().replaceAll("-","").slice(0,13);
 const m={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-10-05T08:00:00",
  equipment:[{id:"M1",__ppid:"M1",name:"QA press",kind:"pressing",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:30}}],
  orders:[{id:"2601",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"},ship_by:"2099-12-01T08:00"},{id:"2602",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"}}],
  employees:[{id:"E1",name:"QA operator",role:"operator",shift:"day"}],materials:[{id:"M",name:"QA material",unit:"kg",initial_stock:1000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
  technical_processes:[{id:"P",name:"QA process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:30,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"}]}]}]};
 m.autoclaves=structuredClone(m.equipment);
 const record={id,name:"Synthetic navigation QA",model:m,revision:1,lastPlan:null,messages:[{role:'user',text:'First project QA message'},{role:'assistant',text:'First project QA response'}]};
 assert.equal((await request("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([record,{...record,id:id+"_other",name:"Second navigation QA",model:structuredClone(m),messages:[{role:"user",text:"Second project QA message"}]}]),"prodplan.project.active.v2":id}})).status,200);
 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
  if(old.includes('id="loginTab"'))return route.fulfill({response,body:old});
  assert.notEqual(out,old,"authenticated page must receive revised navigation");assert.equal(patchPreview(out),out);
  await route.fulfill({response,body:out,headers:{...response.headers(),"content-type":"text/html; charset=utf-8"}});
 });
 const errors=[];page.on("pageerror",e=>errors.push(e.message.slice(0,200)));
 const nav=key=>page.locator('.side .item').filter({has:page.locator('[data-pp-solar-holder="'+key+'"]')});
 const expected=["production","orders","materials","equipment","employees","plan","analytics"];
 const waitPlan=async(projectId)=>{
  await page.waitForFunction(projectId=>localStorage.getItem("prodplan.project.active.v2")===projectId&&!document.body.classList.contains("projects-mode")&&document.querySelector('.side .item.active [data-pp-solar-holder="plan"]')&&document.getElementById("planView")?.getClientRects().length>0,projectId,{timeout:30000});
  assert.equal(await page.locator(".side .item.active").count(),1);
  assert.equal(await nav("chat").isVisible(),false);
  assert.equal(await nav("chat").getAttribute("aria-hidden"),"true");
  assert.equal(await page.locator("#chatInput").isVisible(),true);
 };
 const visibleKeys=()=>page.evaluate(()=>[...document.querySelectorAll(".side .item")].filter(e=>e.getClientRects().length&&getComputedStyle(e).display!=="none").map(e=>e.querySelector("[data-pp-solar-holder]")?.dataset.ppSolarHolder));
 await page.reload({waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_HEADER_SIDEBAR_SDK_V1__&&window.__PP_PLAN_DEFAULT_NAV_V1__&&window.__PP_LANGUAGE__?.installed&&typeof model==="object"&&model?.orders?.length===2,null,{timeout:30000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 if(await page.evaluate(()=>document.body.classList.contains("projects-mode")))await page.locator(".top .nav > span").filter({hasText:/^(Planning|Планирование)$/}).click();
 await waitPlan(id);


 const inspect=async(tag,lang)=>{
  await page.waitForTimeout(120);
  const d=await page.evaluate(()=>{
   const shell=document.querySelector(".shell"),side=shell.querySelector(".side"),rr=e=>e.getBoundingClientRect();
   const ctx=document.createElement("canvas").getContext("2d");
   const items=[...side.querySelectorAll(".item")].filter(e=>rr(e).width&&rr(e).height).map(e=>{
    const label=e.querySelector(".pp-i18n-route-label"),holder=e.querySelector("[data-pp-solar-holder]");
    const l=label&&getComputedStyle(label),p=label&&getComputedStyle(label,"::after");
    const pseudo=p&&p.content&&p.content!=="none"&&p.content!=="normal"&&p.content!=='""'&&parseFloat(p.fontSize)>0;
    const style=pseudo?p:l,text=pseudo?p.content.replace(/^["']|["']$/g,""):label?.textContent.trim();
    ctx.font=style?style.fontWeight+" "+style.fontSize+" "+style.fontFamily:"12px system-ui";
    const textW=ctx.measureText(text||"").width;
    const a=label&&rr(label),b=rr(e),h=holder&&rr(holder);
    const line=parseFloat(style?.lineHeight)||16;
    return {key:holder?.dataset.ppSolarHolder,text,textW,labelW:a?.width,labelH:a?.height,afterW:parseFloat(p?.width),afterH:parseFloat(p?.height),line,font:style?.fontSize,wrap:style?.whiteSpace,itemW:b.width,itemH:b.height,labelLeft:a?.left,labelRight:a?.right,itemLeft:b.left,itemRight:b.right,iconGap:a&&h?a.top-h.bottom:null,active:e.classList.contains("active"),scroll:e.scrollWidth,client:e.clientWidth};
   });
   return {lang:document.documentElement.lang,projectMode:document.body.classList.contains("projects-mode"),width:innerWidth,rail:rr(side).width,railRight:rr(side).right,children:[...shell.children].filter(e=>rr(e).width&&rr(e).height).map(e=>({class:e.className,x:rr(e).left,right:rr(e).right,w:rr(e).width})),items};
  });
  assert.equal(d.lang,lang);
  assert.equal(await page.locator("#ppSidebarLabelWidthStyle").count(),1);
  if(!d.projectMode)assert.deepEqual(d.items.map(x=>x.key),expected);
  for(const i of d.items){
   assert.ok(i.text&&i.labelW>=i.textW-1,JSON.stringify(i));
   assert.ok(i.labelH<=i.line+1&&i.labelH>=i.line-1,JSON.stringify(i));
   assert.ok(!Number.isFinite(i.afterH)||i.afterH===0||i.afterH<=i.line+1,JSON.stringify(i));
   assert.equal(i.wrap,"nowrap");
   assert.equal(i.font,"12px");
   assert.ok(i.iconGap>=2&&i.iconGap<=6,JSON.stringify(i));
   assert.ok(i.labelLeft>=i.itemLeft-1&&i.labelRight<=i.itemRight+1&&i.scroll<=i.client+1,JSON.stringify(i));
  }
  for(const c of d.children.filter(c=>!c.class.includes("pp-sdk-sidebar")))assert.ok(c.x>=d.railRight-1||!d.items.length,JSON.stringify(d));
  console.log("SIDEBAR_SINGLE_LINE_"+tag,JSON.stringify({lang:d.lang,viewport:d.width,rail:d.rail,projectMode:d.projectMode,items:d.items}));
 };
 for(const width of [1719,1440,1120]){
  await page.setViewportSize({width,height:900});
  for(const lang of ["en","ru"]){
   await page.locator("#ppLanguageSelect").selectOption(lang);
   await inspect("PLAN_"+width+"_"+lang,lang);
   await page.locator(".top .nav > span").filter({hasText:/^(Projects|Проекты)$/}).click();
   await page.locator(".pm-card").first().waitFor({state:"visible"});
   await inspect("PROJECTS_"+width+"_"+lang,lang);
   await page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]').click();
   await waitPlan(id);
  }
 }
 await page.locator("#ppLanguageSelect").selectOption("en");
 for(const key of expected){
  await nav(key).click();
  await page.waitForFunction(key=>document.querySelector('.side .item.active [data-pp-solar-holder="'+key+'"]'),key);
  await inspect(key.toUpperCase(),"en");
 }
 const stored=JSON.parse((await request("/api/db-storage")).data.storage["prodplan.projects.v2"]);
 assert.equal(stored.find(p=>p.id===id).revision,1);
 assert.deepEqual(errors,[],"No uncaught page errors");
 console.log("SIDEBAR_LABEL_WIDTH_BROWSER_"+(live?"LIVE":"CANDIDATE")+"_PASS");
}finally{await browser.close()}
