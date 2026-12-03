import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {randomUUID,randomBytes} from "node:crypto";
const origin="https://app.liftorbit.app";
const live=process.env.PP_LOGIN_PLAN_OPENAI_LIVE==="1";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1600,height:950}});
 page.on("pageerror",e=>errors.push(String(e).slice(0,240)));
 await page.goto(origin+"/?openai-style-qa=20261203",{waitUntil:"domcontentloaded",timeout:45000});
 await page.locator("#pp-sdk-login-language-trigger").waitFor({state:"visible",timeout:20000});
 const login=await page.locator(".box").evaluate(el=>{
  const style=getComputedStyle(el),body=getComputedStyle(document.body),button=el.querySelector(".go"),input=el.querySelector("input:not([type=checkbox])"),select=el.querySelector("#ppLanguageSelect"),trigger=select?.nextElementSibling;
  const ts=trigger?getComputedStyle(trigger):null,tr=trigger?.getBoundingClientRect();
  return {styleId:!!document.getElementById("ppLoginPlanOpenAiStyle"),sdkStyle:!!document.getElementById("ppLoginLanguageSdkStyle"),sdkScript:!!document.getElementById("ppLoginLanguageSdkScript"),body:body.backgroundColor,card:style.backgroundColor,border:style.borderColor,radius:style.borderRadius,button:button?{background:getComputedStyle(button).backgroundColor,color:getComputedStyle(button).color,height:getComputedStyle(button).height,radius:getComputedStyle(button).borderRadius}:null,input:input?{height:getComputedStyle(input).height,radius:getComputedStyle(input).borderRadius}:null,select:select?{hidden:select.classList.contains("pp-sdk-native-select"),value:select.value}:null,trigger:trigger?{className:trigger.className,height:tr.height,radius:ts.borderRadius,fontSize:ts.fontSize,text:trigger.textContent.trim()}:null}
 });
 assert.equal(login.styleId,true,JSON.stringify(login));
 assert.equal(login.sdkStyle,true,JSON.stringify(login));
 assert.equal(login.sdkScript,true,JSON.stringify(login));
 assert.equal(login.body,"rgb(247, 247, 248)",JSON.stringify(login));
 assert.equal(login.card,"rgb(255, 255, 255)",JSON.stringify(login));
 assert.equal(login.radius,"16px",JSON.stringify(login));
 assert.equal(login.button.background,"rgb(24, 24, 24)",JSON.stringify(login));
 assert.equal(login.button.color,"rgb(255, 255, 255)",JSON.stringify(login));
 assert.equal(login.button.height,"44px",JSON.stringify(login));
 assert.equal(login.input.height,"44px",JSON.stringify(login));
 assert.equal(login.select.hidden,true,JSON.stringify(login));
 assert.equal(login.trigger.className,"pp-sdk-SelectControl",JSON.stringify(login));
 assert.equal(login.trigger.height,40,JSON.stringify(login));
 assert.equal(login.trigger.radius,"9999px",JSON.stringify(login));
 console.log("LOGIN_OPENAI_STYLE_BROWSER_PASS",JSON.stringify(login));
 const loginTrigger=page.locator("#pp-sdk-login-language-trigger");
 await loginTrigger.click();
 await page.waitForFunction(()=>document.getElementById("pp-sdk-login-language-options")?.matches(":popover-open"));
 const loginMenu=page.locator("#pp-sdk-login-language-options");
 assert.equal(await loginMenu.locator(".pp-sdk-Option").count(),2);
 await loginMenu.locator(".pp-sdk-Option").filter({hasText:"Русский"}).click();
 await page.waitForFunction(()=>document.documentElement.lang==="ru"&&document.getElementById("ppLanguageSelect")?.value==="ru");
 assert.equal((await loginTrigger.textContent()).trim(),"Русский");
 await loginTrigger.click();
 await page.waitForFunction(()=>document.getElementById("pp-sdk-login-language-options")?.matches(":popover-open"));
 await loginMenu.locator(".pp-sdk-Option").filter({hasText:"English"}).click();
 await page.waitForFunction(()=>document.documentElement.lang==="en"&&document.getElementById("ppLanguageSelect")?.value==="en");
 assert.equal((await loginTrigger.textContent()).trim(),"English");
 console.log("LOGIN_LANGUAGE_SHARED_SDK_BROWSER_PASS");
 // Verify the tab logic remains active before creating a disposable QA account.
 const regTab=page.locator("#regTab");if(await regTab.count()){await regTab.click();await page.locator("#companyWrap").waitFor({state:"visible"});await page.locator("#loginTab").click()}
 const email="login-plan-style-qa-"+randomUUID()+"@liftorbit.invalid",password=randomBytes(25).toString("base64url");
 const register=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Disposable OpenAI style QA"})})).status,{email,password});
 assert.equal(register,200);
 const id="prj_style_"+randomUUID().replaceAll("-","").slice(0,14);
 const seeded=await page.evaluate(async id=>{
  const model={scheduler_mode:"resource",quantity_unit:"m2",start:"2026-11-25T00:00:00",
   equipment:[{id:"M1",name:"QA press",kind:"press",capacity:100,capacity_unit:"m2",timing_profile:{timing_mode:"fixed",duration_min:10}}],
   orders:[{id:"O1",quantity:20,area:20,unit:"m2",technical_process_id:"P",parameters:{color:"A"}}],
   employees:[{id:"E1",name:"QA operator",role:"operator",shift:"day"}],materials:[],
   shifts:{day:[["08:00","12:00"],["13:00","17:00"]]},constraints:[],setup_rules:[],
   technical_processes:[{id:"P",name:"QA process",operations:[{id:"OP",name:"Press",sequence:1,duration_min:10,resource_requirements:[{resource_type:"equipment",match_mode:"specific",resource_ref:"M1",resource_refs:["M1"],quantity:1,unit:"pcs"}]}]}]};
  model.autoclaves=structuredClone(model.equipment);
  const plan={valid:true,_revision:1,duration_minutes:10,generic_schedule:true,generic_operations:[{operation_id:"OP",start_min:0,end_min:10,equipment_ids:["M1"],employee_ids:[]}]};
  const rows=[{id,name:"OpenAI style QA",model,revision:1,lastPlan:plan,updatedAt:"2026-11-25T10:00:00Z",createdAt:"2026-11-25T09:00:00Z"}];
  return (await fetch("/api/db-storage",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({storage:{"prodplan.projects.v2":JSON.stringify(rows),"prodplan.project.active.v2":id}})})).status;
 },id);
 assert.equal(seeded,200);
 await page.goto(origin+"/",{waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>window.__PP_ASYNC_DB_SYNC__===true&&typeof model==="object",null,{timeout:35000});
 const headerTrigger=page.locator('#ppProtectedAccount .pp-sdk-SelectControl[data-pp-shared-select="language"]');
 await headerTrigger.waitFor({state:"visible",timeout:20000});
 const headerStyle=await headerTrigger.evaluate(el=>({height:el.getBoundingClientRect().height,radius:getComputedStyle(el).borderRadius,text:el.textContent.trim()}));
 assert.equal(headerStyle.height,40,JSON.stringify(headerStyle));
 assert.equal(headerStyle.radius,"9999px",JSON.stringify(headerStyle));
 console.log("HEADER_LANGUAGE_SDK_UNCHANGED_PASS",JSON.stringify(headerStyle));
 const open=async()=>{
  if(await page.evaluate(()=>document.body.classList.contains("projects-mode"))){
   await page.locator('.pm-card[data-project="'+id+'"] [data-action="open"]').click({timeout:20000});
  }
  await page.waitForFunction(id=>localStorage.getItem("prodplan.project.active.v2")===id&&!document.body.classList.contains("projects-mode"),id,{timeout:25000});
 };
 await open();
 const planNav=page.locator(".side .item").filter({hasText:/^(Plan|План)$/});
 if(await planNav.count())await planNav.first().click();
 const button=page.locator('#ppOptimizerStartOver, #planView button[aria-label="Start optimization again"], #planView button[title^="Reset the current search"]').first();
 await button.waitFor({state:"visible",timeout:30000});
 const computed=await button.evaluate(el=>{
  const originalDisabled=el.disabled,disabledOpacity=getComputedStyle(el).opacity;
  el.disabled=false;
  const s=getComputedStyle(el),r=el.getBoundingClientRect();
  const enabled={id:el.id,label:el.getAttribute("aria-label"),background:s.backgroundColor,color:s.color,border:s.borderColor,radius:s.borderRadius,height:r.height,font:s.fontFamily,size:s.fontSize,opacity:s.opacity,title:el.title};
  el.disabled=originalDisabled;
  return {...enabled,disabled:originalDisabled,disabledOpacity,restoredDisabled:el.disabled};
 });
 assert.equal(computed.background,"rgb(2, 133, 255)",JSON.stringify(computed));
 assert.equal(computed.color,"rgb(255, 255, 255)",JSON.stringify(computed));
 assert.equal(computed.height,40,JSON.stringify(computed));
 assert.equal(computed.radius,"9999px",JSON.stringify(computed));
 assert.equal(computed.opacity,"1",JSON.stringify(computed));
 assert.equal(computed.restoredDisabled,computed.disabled,JSON.stringify(computed));
 if(computed.disabled)assert.equal(computed.disabledOpacity,"0.55",JSON.stringify(computed));
 assert.deepEqual(errors.filter(x=>/OpenAiStyle|ppOptimizerStartOver|ppLoginPlan/i.test(x)),[]);
 console.log("PLAN_PRIMARY_ACTION_OPENAI_STYLE_BROWSER_PASS",JSON.stringify(computed));
 console.log("LOGIN_AND_PLAN_OPENAI_STYLE_LIVE_PASS");
}finally{await browser.close()}
