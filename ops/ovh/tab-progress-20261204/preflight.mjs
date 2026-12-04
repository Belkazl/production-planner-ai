import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chromium} from "playwright-core";
import {patch} from "./patch.mjs";
const browser=await chromium.launch({headless:true,channel:"chrome",args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 const context=await browser.newContext({viewport:{width:1280,height:800}});
 const page=await context.newPage();
 const errors=[];
 page.on("pageerror",e=>errors.push(String(e)));
 await page.setContent('<!doctype html><html lang="en"><head><title>LiftOrbit</title></head><body><button id="opt">Optimize</button></body></html>');
 await page.evaluate(()=>{
  window.__qa={calls:0,valid:false};
  window.fetch=async()=>{
   window.__qa.calls++;
   return Response.json(window.__qa.valid?{success:true,phase:"completed",result:{valid:true,operations:[{id:"A"}]}}:{success:false,phase:"running"});
  };
  window.EventSource=class{
   constructor(){this.listeners={};this.readyState=1;window.__qa.stream=this}
   addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
   close(){this.readyState=2}
   send(name,data){for(const fn of this.listeners[name]||[])fn({data:JSON.stringify(data)})}
  };
 });
 const source=patch(readFileSync("ops/ovh/sse-stream-v1-20261120/frontend.js.txt","utf8"));
 // Exercise the same existing SSE lifecycle, with synthetic network only in this offline fixture.
 // Accelerate the canonical animation cadence in the fixture, never in production.
 await page.addScriptTag({content:source.replace("const STEP_MS=250;","const STEP_MS=20;")});
 assert.equal(await page.title(),"LiftOrbit");
 await page.evaluate(()=>window.dispatchEvent(new Event("pp:optimizer-started")));
 assert.equal(await page.title(),"0% — LiftOrbit");
 await page.evaluate(()=>window.__qa.stream.send("progress",{job_id:"A",percent:37,phase:"running"}));
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__.state.percent===37);
 assert.equal(await page.title(),"37% — LiftOrbit");
 assert.equal(await page.locator("#opt").getAttribute("aria-valuenow"),"37");
 assert.equal(await page.evaluate(()=>window.__qa.calls),0);
 const second=await context.newPage();
 await second.goto("about:blank");
 await second.bringToFront();
 await page.evaluate(()=>window.__qa.stream.send("progress",{job_id:"A",percent:100,phase:"running"}));
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__.state.percent===99,null,{timeout:20000,polling:50});
 assert.equal(await page.title(),"99% — LiftOrbit");
 await page.evaluate(()=>{window.__qa.valid=true;window.__qa.stream.send("complete",{job_id:"A",percent:100})});
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__.state.completed,null,{timeout:10000,polling:50});
 assert.equal(await page.title(),"✓ 100% — LiftOrbit");
 assert.equal(await page.evaluate(()=>window.__qa.calls),1);
 await second.close();
 await page.bringToFront();
 await page.evaluate(()=>window.dispatchEvent(new Event("pp:optimizer-started")));
 assert.equal(await page.title(),"0% — LiftOrbit");
 await page.evaluate(()=>window.__qa.stream.send("progress",{job_id:"B",percent:12,phase:"running"}));
 await page.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__.state.percent===12);
 assert.equal(await page.title(),"12% — LiftOrbit");
 await page.evaluate(()=>window.dispatchEvent(new Event("pp:optimizer-stopped")));
 assert.equal(await page.title(),"LiftOrbit");
 assert.equal(await page.evaluate(()=>window.__PP_SSE_PROGRESS_V1__.state.active),false);
 assert.deepEqual(errors,[]);
 console.log("TAB_PROGRESS_OFFLINE_REAL_CHROMIUM_MULTITAB_COMPLETE_STOP_PASS");
}finally{await browser.close()}
