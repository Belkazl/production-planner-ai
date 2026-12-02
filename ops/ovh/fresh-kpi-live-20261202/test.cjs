const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright-core");
const s=fs.readFileSync(process.argv[2],"utf8");
const i=s.lastIndexOf(";(function ppFreshKpiDisplayGuard()");
assert(i>0);assert(s.includes("FRESH_KPI_LIVE_GUARD_V2"));
for(const x of ["__PP_FRESH_KPI_DISPLAY_GUARD__?.preview(metrics)","__PP_FRESH_KPI_DISPLAY_GUARD__?.capture()","__PP_FRESH_KPI_DISPLAY_GUARD__?.complete()","__PP_FRESH_KPI_DISPLAY_GUARD__?.continueRun()"])assert(s.includes(x),x);
(async()=>{
 const b=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 try{
  const p=await b.newPage();
  const ids=["dur","cycles","waitKpi","idleKpi"],deltas=["durDelta","cyclesDelta","waitDelta","idleDelta"];
  await p.route("https://unit.liftorbit.test/**",r=>r.fulfill({contentType:"text/html",body:'<button id="ppOptimizerStartOver">Start</button>'+[...ids,...deltas].map(x=>'<div id="'+x+'">OLD</div>').join("")}));
  await p.goto("https://unit.liftorbit.test");
  await p.evaluate(()=>localStorage.setItem("prodplan.project.active.v2","P"));
  await p.addScriptTag({content:s.slice(i)});
  await p.click("#ppOptimizerStartOver");
  assert.equal(await p.locator("#dur").textContent(),"OLD","Cancelled reset must preserve current KPI");
  await p.evaluate(()=>window.dispatchEvent(new CustomEvent("pp:fresh-gantt-cleared")));
  const stale=()=>p.evaluate(()=>{for(const id of ["dur","cycles","waitKpi","idleKpi","durDelta","cyclesDelta","waitDelta","idleDelta"])document.getElementById(id).textContent="STALE";});
  await stale();
  await p.waitForFunction(()=>["dur","cycles","waitKpi","idleKpi"].every(id=>document.getElementById(id).textContent==="—")&&["durDelta","cyclesDelta","waitDelta","idleDelta"].every(id=>document.getElementById(id).textContent===""));
  await p.evaluate(()=>{
   const guard=window.__PP_FRESH_KPI_DISPLAY_GUARD__;
   guard.preview({duration_minutes:100,batch_count:2,operator_wait_minutes:3,machine_idle_minutes:4});
   ["dur","cycles","waitKpi","idleKpi"].forEach((id,i)=>document.getElementById(id).textContent=String([100,2,3,4][i]));
   document.getElementById("durDelta").textContent="+20%";
   guard.capture();
  });
  await stale();
  await p.waitForFunction(()=>document.getElementById("dur").textContent==="100"&&document.getElementById("durDelta").textContent==="");
  for(const id of deltas)assert.equal(await p.locator("#"+id).isVisible(),false,"No comparison throughout first run");
  await p.evaluate(()=>{
   window.__ppFreshRestartPending=false;
   window.renderKpisWithDelta=()=>{document.getElementById("dur").textContent="90";document.getElementById("durDelta").textContent="+9%"};
   window.__ppFreshReferencePlan={duration_minutes:90,batch_count:2,operator_wait_minutes:3,machine_idle_minutes:4};
   document.getElementById("dur").textContent="STALE";
  });
  await p.waitForFunction(()=>document.getElementById("dur").textContent==="90"&&document.getElementById("durDelta").textContent==="");
  assert.equal(await p.locator("#durDelta").isVisible(),false,"First accepted result has no comparison");
  await p.evaluate(()=>{
   window.__PP_FRESH_KPI_DISPLAY_GUARD__.continueRun();
   document.getElementById("durDelta").textContent="+5%";
  });
  assert.equal(await p.locator("#durDelta").isVisible(),true,"Explicit Continue restores comparison");
  assert.equal(await p.locator("#durDelta").textContent(),"+5%");
  await p.evaluate(()=>{
   window.__ppFreshReferencePlan=null;
   window.dispatchEvent(new CustomEvent("pp:fresh-gantt-cleared"));
   localStorage.setItem("prodplan.project.active.v2","Q");
   document.getElementById("durDelta").textContent="+7%";
  });
  await p.waitForFunction(()=>!document.documentElement.classList.contains("pp-fresh-kpi-guard"));
  assert.equal(await p.locator("#durDelta").textContent(),"+7%","Different project untouched");
  console.log("FRESH_KPI_LIVE_STALE_REPAINT_REGRESSION_PASS");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
