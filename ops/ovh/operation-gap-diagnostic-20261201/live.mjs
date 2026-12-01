import {createRequire} from "node:module";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("/tmp/liftorbit-operation-gap-qa/node_modules/playwright-core");
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox"]});
try{
 const page=await browser.newPage();
 await page.goto("https://app.liftorbit.app/",{waitUntil:"domcontentloaded"});
 const status=await page.evaluate(async credentials=>(await fetch("/api/auth/register",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(credentials)})).status,{email:"gap-audit-"+randomUUID()+"@liftorbit.invalid",password:randomBytes(28).toString("base64url"),company:"Isolated read-only gap diagnostic QA"});
 assert.equal(status,200);
 await page.reload({waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>window.__PP_GANTT_BLOCK_DETAILS_V1__?.open,null,{timeout:45000});
 await page.locator("#ppLanguageSelect").selectOption("en");
 const before=await page.evaluate(()=>{
  const snapshot=JSON.stringify(typeof model!=="undefined"?model:null);
  const sort={order:2601,batch:1,batch_id:"2601.1",operation_id:"OP_SORT",sequence:6,equipment_ids:["E12"],employee_ids:["EMP_QC"],start_min:180.1,end_min:210.1};
  const pack={order:2601,batch:1,batch_id:"2601.1",operation_id:"OP_PACK",operation_name:"Упаковка",sequence:7,equipment_ids:["E13"],employee_ids:["EMP_PACK"],start_min:300,end_min:330};
  const bar=document.createElement("button");bar.className="pg2-bar";
  bar.__ppOperation=pack;bar.__ppKind="operation";bar.__ppPlan={start:"2026-11-30T08:00:00",operations:[sort,pack]};document.body.append(bar);bar.click();
  return snapshot;
 });
 await page.waitForFunction(()=>document.querySelector("#ppGanttOperationDetails")?.textContent.includes("Predecessor complete"));
 const content=await page.locator("#ppGanttOperationDetails").innerText();
 assert.match(content,/11:30:06/);assert.match(content,/89\.9 min/);assert.match(content,/Interval check/);
 assert.equal(await page.evaluate(()=>JSON.stringify(typeof model!=="undefined"?model:null)),before);
 console.log("GANTT_GAP_DIAGNOSTIC_LIVE_PASS");
}finally{await browser.close();}
