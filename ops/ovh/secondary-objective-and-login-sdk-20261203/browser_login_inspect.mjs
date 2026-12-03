import {chromium} from "playwright-core";
import {randomUUID,randomBytes} from "node:crypto";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto("https://app.liftorbit.app/?login-selector-inspect=20261203",{waitUntil:"domcontentloaded",timeout:45000});
 const login=await page.evaluate(()=>{
  const box=document.querySelector(".box"),css=document.getElementById("ppLanguageUiCss");
  return {title:document.title,box:box?.outerHTML?.slice(0,6000),languageCss:css?.textContent||"",
   select:[...document.querySelectorAll(".box select")].map(s=>({id:s.id,options:[...s.options].map(o=>[o.value,o.textContent]),trigger:s.nextElementSibling?.outerHTML||null}))};
 });
 console.log("LIVE_LOGIN_SELECTOR_DOM",JSON.stringify(login));
 const email="selector-qa-"+randomUUID()+"@liftorbit.invalid",password=randomBytes(25).toString("base64url");
 const reg=await page.evaluate(async({email,password})=>(await fetch("/api/auth/register",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,company:"Disposable selector QA"})})).status,{email,password});
 if(reg!==200)throw Error("Disposable selector QA registration failed: "+reg);
 await page.goto("https://app.liftorbit.app/?sdk-selector-inspect=20261203",{waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>!!document.querySelector("#ppProtectedAccount #ppLanguageSelect"),null,{timeout:30000});
 const app=await page.evaluate(()=>{
  const s=document.querySelector("#ppProtectedAccount #ppLanguageSelect"),t=s?.nextElementSibling,m=document.querySelector(".pp-sdk-MenuList");
  const style=id=>document.getElementById(id)?.textContent||"";
  const computed=e=>{if(!e)return null;const c=getComputedStyle(e),r=e.getBoundingClientRect();return {tag:e.tagName,className:String(e.className),text:e.textContent?.trim(),background:c.backgroundColor,color:c.color,border:c.borderColor,radius:c.borderRadius,height:r.height,font:c.fontFamily,size:c.fontSize}};
  return {title:document.title,selector:s?.outerHTML,trigger:t?.outerHTML,triggerComputed:computed(t),
   sdkStyleLength:style("ppEquipmentSDKStyle").length,sharedStyle:style("ppSharedPlannerSelectStyle"),
   equipmentScriptLength:document.getElementById("ppEquipmentSDKScript")?.textContent.length||0,
   equipmentScriptStart:document.getElementById("ppEquipmentSDKScript")?.textContent.slice(0,900)||"",
   menu:m?.outerHTML?.slice(0,3000),menuComputed:computed(m),
   headerLanguageCss:style("ppLanguageUiCss")};
 });
 console.log("LIVE_HEADER_SDK_SELECTOR",JSON.stringify(app));
}finally{await browser.close()}