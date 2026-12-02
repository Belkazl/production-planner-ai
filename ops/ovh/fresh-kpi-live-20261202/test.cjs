const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright-core");
const s=fs.readFileSync(process.argv[2],"utf8");
const i=s.lastIndexOf(";(function ppFreshKpiDisplayGuard()");
assert(i>0);assert(s.includes("__PP_FRESH_KPI_DISPLAY_GUARD__?.preview(metrics)"));
(async()=>{const b=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});try{
const p=await b.newPage();await p.route("https://unit.liftorbit.test/**",r=>r.fulfill({contentType:"text/html",body:'<button id="ppOptimizerStartOver">Start</button>'+["dur","cycles","waitKpi","idleKpi","durDelta","cyclesDelta","waitDelta","idleDelta"].map(x=>'<div id="'+x+'">OLD</div>').join("")}));
await p.goto("https://unit.liftorbit.test");await p.evaluate(()=>localStorage.setItem("prodplan.project.active.v2","P"));
await p.addScriptTag({content:s.slice(i)});await p.click("#ppOptimizerStartOver");
await p.evaluate(()=>{for(const id of ["dur","cycles","waitKpi","idleKpi","durDelta","cyclesDelta","waitDelta","idleDelta"])document.getElementById(id).textContent="STALE";});
await p.waitForFunction(()=>document.getElementById("dur").textContent==="—"&&document.getElementById("durDelta").textContent==="");
await p.evaluate(()=>{window.__PP_FRESH_KPI_DISPLAY_GUARD__.preview({duration_minutes:100});document.getElementById("dur").textContent="100";document.getElementById("durDelta").textContent="+20%";});
await p.waitForFunction(()=>document.getElementById("dur").textContent==="100"&&document.getElementById("durDelta").textContent==="");
assert.equal(await p.locator("#durDelta").isVisible(),false);
console.log("FRESH_KPI_LIVE_STALE_REPAINT_REGRESSION_PASS");
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
