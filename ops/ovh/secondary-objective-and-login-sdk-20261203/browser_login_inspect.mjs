import {chromium} from "playwright-core";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto("https://app.liftorbit.app/?login-selector-inspect=20261203",{waitUntil:"domcontentloaded",timeout:45000});
 const data=await page.evaluate(()=>{
  const box=document.querySelector(".box");
  return {title:document.title,bodyClass:document.body.className,box:box?.outerHTML?.slice(0,12000),
   selects:[...document.querySelectorAll("select")].map(s=>({id:s.id,aria:s.getAttribute("aria-label"),value:s.value,options:[...s.options].map(o=>({value:o.value,text:o.textContent})),parent:s.parentElement?.outerHTML?.slice(0,1200)})),
   languageNodes:[...document.querySelectorAll("[id*=lang i],[class*=lang i]")].map(x=>({tag:x.tagName,id:x.id,className:String(x.className),text:x.textContent?.trim().slice(0,120),html:x.outerHTML.slice(0,600)})),
   scripts:[...document.scripts].map(x=>x.id||x.src||"inline").slice(0,30)};
 });
 console.log("LIVE_LOGIN_SELECTOR_DOM",JSON.stringify(data));
}finally{await browser.close()}