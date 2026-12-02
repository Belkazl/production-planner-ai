import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {patchPreview} from "./patch.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-equipment-sdk-toolbar-test/node_modules/playwright-core");
const live=process.env.PP_PROJECTS_SDK_LIVE==="1";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:"Europe/Ljubljana"});
 const request=(path,method="GET",body)=>page.evaluate(async({path,method,body})=>{
  const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 },{path,method,body});
 await page.goto("https://app.liftorbit.app/",{waitUntil:"domcontentloaded",timeout:45000});
 assert.equal((await request("/api/auth/register","POST",{email:"projects-sdk-qa-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(25).toString("base64url"),company:"Synthetic Projects SDK QA"})).status,200);
 const id="prj_start_"+randomUUID().replaceAll("-","").slice(0,13);
 const m={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-10-05T08:00:00",
  equipment:[{id:"M1",__ppid:"M1",name:"QA press",kind:"pressing",capacity:200,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:30}}],
  orders:[{id:"2601",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"},ship_by:"2099-12-01T08:00"},{id:"2602",quantity:200,area:200,unit:"m2",technical_process_id:"P",process_hours:1,parameters:{color:"A"}}],
  employees:[{id:"E1",name:"QA operator",role:"operator",shift:"day"}],materials:[{id:"M",name:"QA material",unit:"kg",initial_stock:1000,deliveries:[]}],shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
  technical_processes:[{id:"P",name:"QA process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:30,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"},{resource_type:"employee",match_mode:"specific",resource_ref:"E1",resource_refs:["E1"],quantity:1,unit:"pcs",consumption_rule:"during_operation"}]}]}]};
 m.autoclaves=structuredClone(m.equipment);
 const record={id,name:"Ceramic production QA",model:m,revision:1,lastPlan:null,messages:[{role:'user',text:'First project QA message'},{role:'assistant',text:'First project QA response'}]};
 assert.equal((await request("/api/db-storage","POST",{storage:{"prodplan.projects.v2":JSON.stringify([record,{...record,id:id+"_other",name:"Paint shop QA",model:structuredClone(m),messages:[{role:"user",text:"Second project QA message"}]},{...record,id:id+"_third",name:"Third facility QA",model:structuredClone(m),messages:[]}]),"prodplan.project.active.v2":id}})).status,200);
 if(!live)await page.route("**/",async route=>{
  if(!route.request().isNavigationRequest()||new URL(route.request().url()).pathname!=="/")return route.continue();
  const response=await route.fetch(),old=await response.text(),out=patchPreview(old);
  if(old.includes('id="loginTab"'))return route.fulfill({response,body:old});
  assert.notEqual(out,old,"authenticated page must receive revised Projects layout");assert.equal(patchPreview(out),out);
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


 const projects=page.locator(".top .nav > span").filter({hasText:/^(Projects|Проекты)$/});
 const openProjects=async()=>{
  if(!await page.locator("#sectionView .pm-wrap").isVisible())await projects.click();
  await page.waitForFunction(()=>window.__PP_PROJECTS_SDK_V1__&&document.querySelector("#sectionView .pm-wrap #pmSearch")?.parentElement.classList.contains("pp-sdk-InputContainer")&&document.querySelectorAll(".pm-card button.pp-sdk-Button").length>=5,null,{timeout:20000});
 };
 const inspect=async(label,expectedCount)=>{
  await page.mouse.move(0,0);
  await page.waitForTimeout(140);
  const d=await page.evaluate(()=>{
   const root=document.querySelector("#sectionView .pm-wrap"),s=e=>getComputedStyle(e),r=e=>e.getBoundingClientRect();
   const pack=e=>({bg:s(e).backgroundColor,color:s(e).color,border:s(e).borderTopColor,radius:parseFloat(s(e).borderRadius),font:s(e).fontFamily,size:s(e).fontSize,weight:s(e).fontWeight,h:r(e).height,w:r(e).width,left:r(e).left,right:r(e).right,scroll:e.scrollWidth,client:e.clientWidth});
   const button=e=>({...pack(e),text:e.textContent.trim(),action:e.dataset.action||e.id,variant:e.dataset.variant,tone:e.dataset.color,fill:getComputedStyle(e,"::before").backgroundColor,inner:!!e.querySelector(":scope>.pp-sdk-ButtonInner"),sizeToken:e.dataset.size});
   return {page:pack(document.querySelector(".main")),root:pack(root),viewport:innerWidth,heading:pack(root.querySelector("h1")),input:pack(root.querySelector("#pmSearch")),inputFrame:pack(root.querySelector("#pmSearch").parentElement),count:root.querySelector(".pm-count").textContent.trim(),toolbar:[...root.querySelectorAll(".pm-head-actions button")].map(button),cards:[...root.querySelectorAll(".pm-card")].map(c=>({...pack(c),active:c.classList.contains("active"),icon:pack(c.querySelector(".pm-icon")),status:pack(c.querySelector(".pm-status")),stats:[...c.querySelectorAll(".pm-stat")].map(pack),title:pack(c.querySelector("h3")),actions:[...c.querySelectorAll("button")].map(button)}))};
  });
  assert.equal(d.page.bg,"rgb(249, 249, 249)",JSON.stringify(d.page));
  assert.equal(d.heading.color,"rgb(13, 13, 13)");
  assert.ok(d.root.font.includes("system-ui"));
  assert.equal(d.input.size,"14px");assert.equal(d.input.weight,"400");
  assert.ok(Math.abs(d.inputFrame.h-40)<1,JSON.stringify(d.inputFrame));
  assert.ok(Math.abs(d.input.h-40)<2,JSON.stringify(d.input));
  assert.equal(d.cards.length,expectedCount);
  assert.ok(d.root.right<=d.viewport+2&&d.root.left>=-2);
  assert.equal(d.toolbar.length,3);
  assert.equal(d.toolbar.find(b=>b.action==="pmCreate").variant,"solid");
  for(const b of d.toolbar){assert.ok(b.inner&&b.radius>=20&&Math.abs(b.h-40)<1&&b.size==="14px",JSON.stringify(b));}
  for(const c of d.cards){
   assert.equal(c.bg,"rgb(255, 255, 255)");assert.equal(c.color,"rgb(13, 13, 13)");assert.equal(c.radius,16);
   assert.ok(c.left>=d.root.left-2&&c.right<=d.root.right+2&&c.scroll<=c.client+2,JSON.stringify(c));
   assert.ok(c.icon.color==="rgb(13, 13, 13)"&&c.icon.bg!=="rgb(219, 234, 254)");
   assert.equal(c.title.size,"16px");assert.equal(c.stats.length,4);
   for(const k of c.stats){assert.equal(k.bg,"rgb(249, 249, 249)");assert.equal(k.size,"12px");}
   assert.deepEqual(c.actions.map(b=>b.action),["open","rename","duplicate","export","delete"]);
   assert.equal(c.actions[0].variant,"solid");assert.equal(c.actions.at(-1).tone,"danger");
   for(const b of c.actions){assert.ok(b.inner&&b.radius>=16&&b.sizeToken==="md"&&b.right<=c.right+2&&b.left>=c.left-2,JSON.stringify(b));}
  }
  console.log("PROJECTS_SDK_LAYOUT_"+label,JSON.stringify({cards:d.cards.length,cardBg:d.cards[0]?.bg,background:d.page.bg,searchHeight:d.inputFrame.h,searchFont:d.input.size,buttonHeight:d.toolbar[0].h,cardActionHeight:d.cards[0]?.actions[0]?.h,solidFill:d.toolbar.find(b=>b.action==="pmCreate").fill,activeBorder:d.cards.find(c=>c.active)?.border,toolbar:d.toolbar.map(b=>({action:b.action,variant:b.variant,tone:b.tone})),horizontalOverflow:d.root.scroll>d.root.client+2}));
  return d;
 };
 await openProjects();
 const first=await inspect("EN",3);
 assert.equal(first.cards.filter(c=>c.active).length,1);
 const search=page.locator("#pmSearch");
 await search.fill("Paint shop");
 await page.waitForFunction(()=>document.querySelectorAll(".pm-card").length===1&&document.querySelector(".pm-card h3")?.textContent.includes("Paint shop"));
 await inspect("SEARCH",1);
 await search.fill("No such facility QA");
 await page.waitForFunction(()=>document.querySelectorAll(".pm-card").length===0);
 assert.equal(await page.locator("#pmCreate").isVisible(),true);
 assert.equal(await page.locator("#pmSearch").isVisible(),true);
 // Native Projects can replace its entire view on every search, including
 // the empty-result view. Reacquire the actual input and emulate a clear
 // action even when the recreated input already has an empty value.
 const beforeReset=await page.locator("#pmSearch").inputValue();
 if(beforeReset==="")await page.locator("#pmSearch").dispatchEvent("input");
 else await page.locator("#pmSearch").fill("");
 try{await page.waitForFunction(()=>document.querySelectorAll(".pm-card").length===3,null,{timeout:5000});}catch(error){
  console.log("PROJECTS_SEARCH_RESET_DIAGNOSTIC",JSON.stringify(await page.evaluate(()=>({value:document.getElementById("pmSearch")?.value,cards:document.querySelectorAll(".pm-card").length,count:document.querySelector(".pm-count")?.textContent.trim(),grid:document.querySelector(".pm-grid")?.children.length}))));
  throw error;
 }
 await inspect("RESET",3);
 const exported=page.waitForEvent("download",{timeout:15000});
 await page.locator('.pm-card[data-project="'+id+'"] [data-action="export"]').click();
 const file=await exported;assert.ok(file.suggestedFilename().endsWith(".json"));
 const exportAll=page.waitForEvent("download",{timeout:15000});
 await page.locator("#pmExportAll").click();assert.ok((await exportAll).suggestedFilename().endsWith(".json"));
 // Only disposable account records are used. Existing model contents and
 // navigation remain untouched by the scoped visual adapter.
 await page.locator("#ppLanguageSelect").selectOption("ru");
 await inspect("RU",3);
 await page.setViewportSize({width:1120,height:900});await inspect("NARROW",3);
 await page.setViewportSize({width:1773,height:832});await inspect("WIDE",3);
 await page.locator("#ppLanguageSelect").selectOption("en");
 await page.screenshot({path:"/tmp/projects-sdk-"+(live?"live":"candidate")+".png",fullPage:true});
 await page.locator('.pm-card[data-project="'+id+'_other"] [data-action="open"]').click();
 await waitPlan(id+"_other");
 assert.ok((await page.locator("#messages").innerText()).includes("Second project QA message"));
 assert.equal(await page.locator("#sectionView .pm-wrap").isVisible(),false);
 await openProjects();
 await page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]').click();
 await waitPlan(id);
 const stored=JSON.parse((await request("/api/db-storage")).data.storage["prodplan.projects.v2"]);
 assert.equal(stored.length,3);
 assert.equal(stored.find(p=>p.id===id).revision,1);
 assert.equal(stored.find(p=>p.id===id).model.orders[0].ship_by,m.orders[0].ship_by);
 assert.equal(stored.find(p=>p.id===id).messages[1].text,"First project QA response");
 assert.deepEqual(errors,[],"No uncaught page errors");
 console.log("PROJECTS_SDK_BROWSER_"+(live?"LIVE":"CANDIDATE")+"_PASS");
}finally{await browser.close()}
