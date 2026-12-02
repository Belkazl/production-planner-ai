const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright-core");
const s=fs.readFileSync(process.argv[2],"utf8");
function moduleSource(marker){
 const i=s.indexOf(marker),end=s.indexOf("\n})();",i);
 assert(i>=0&&end>i,"Missing module "+marker);
 return s.slice(i,end+"\n})();".length);
}
const guard=moduleSource(";(function ppFreshKpiDisplayGuard(){");
const stream=moduleSource(";(function ppOneSseProgressAndGantt(){");
assert(guard.includes("FRESH_KPI_LIVE_GUARD_V3"));
const handlerStart=stream.indexOf('stream.addEventListener("candidate_metrics"');
assert(handlerStart>=0,"Actual candidate_metrics listener missing");
assert(stream.slice(handlerStart,handlerStart+600).includes('new CustomEvent("pp:candidate-metrics"'),"SSE must forward candidate metrics to the application");
for(const m of s.matchAll(/["']pp:candidate-metrics["']/g)){
 const i=m.index;
 console.log("FRESH_KPI_NATIVE_CANDIDATE_EVENT_SOURCE",s.slice(Math.max(0,i-150),i+1200));
}
assert(!/waitKpi|idleKpi|renderKpisWithDelta|state\.values|state\.waiting/.test(guard),"Guard must never own primary KPI rendering");
assert(s.includes("__PP_FRESH_KPI_DISPLAY_GUARD__?.continueRun()"));
(async()=>{
 const b=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 try{
  const p=await b.newPage();
  const ids=["dur","cycles","waitKpi","idleKpi"],deltas=["durDelta","cyclesDelta","waitDelta","idleDelta"];
  await p.route("https://unit.liftorbit.test/**",r=>r.fulfill({contentType:"text/html",body:'<!doctype html><button id="opt">Optimize</button><button id="ppOptimizerStartOver">Start</button><div id="ppGanttToolV2"></div>'+[...ids,...deltas].map(x=>'<div id="'+x+'">OLD</div>').join("")}));
  p.on("pageerror",e=>console.log("FRESH_KPI_QA_PAGE_ERROR",String(e)));
  await p.goto("https://unit.liftorbit.test");
  await p.evaluate(()=>{
   localStorage.setItem("prodplan.project.active.v2","P");
   window.__qa={updates:0,gantt:0,throwGantt:false};
   window.__PP_UNIFIED_GANTT_V2__={activeMode:0};
   window.renderPlan=plan=>{
    window.__qa.gantt++;
    if(window.__qa.throwGantt)throw Error("Simulated Gantt repaint failure");
    const bar=document.createElement("div");bar.className="pg2-bar";bar.textContent=String(plan.operations[0].end_min);
    document.getElementById("ppGanttToolV2").replaceChildren(bar);
   };
   window.renderKpisWithDelta=m=>{
    window.__qa.updates++;
    ["duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes"].forEach((key,i)=>document.getElementById(["dur","cycles","waitKpi","idleKpi"][i]).textContent=String(m[key]));
    for(const id of ["durDelta","cyclesDelta","waitDelta","idleDelta"])document.getElementById(id).textContent="+20%";
   };
   // Exercise the real transport dispatch and the delta-only guard with
   // a controlled native renderer, not the retired Gantt preview path.
   window.__qa.received=0;
   window.addEventListener("pp:candidate-metrics",event=>{
    window.__qa.received++;
    window.renderKpisWithDelta(event.detail.metrics);
   });
   window.EventSource=class{
    constructor(){this.readyState=1;this.listeners=new Map();window.__qa.sse=this;setTimeout(()=>this.send("open",{}),0)}
    addEventListener(n,f){const a=this.listeners.get(n)||[];a.push(f);this.listeners.set(n,a)}
    close(){this.readyState=2}
    send(n,data){for(const f of this.listeners.get(n)||[])f({type:n,data:JSON.stringify(data)})}
   };
  });
  await p.addScriptTag({content:stream});
  await p.addScriptTag({content:guard});
  await p.click("#ppOptimizerStartOver");
  assert.equal(await p.locator("#dur").textContent(),"OLD","Cancelled reset must preserve current KPI");
  await p.evaluate(()=>{
   for(const id of ["dur","cycles","waitKpi","idleKpi"])document.getElementById(id).textContent="—";
   window.dispatchEvent(new CustomEvent("pp:fresh-gantt-cleared"));
   window.dispatchEvent(new Event("pp:optimizer-started"));
  });
  await p.waitForFunction(()=>window.__PP_SSE_PROGRESS_V1__?.state?.connected===true);
  await p.evaluate(()=>window.__qa.sse.send("progress",{job_id:"fresh-job",percent:28,phase:"running"}));
  async function preview(values,seq){
   await p.evaluate(({values,seq})=>{
    const [duration_minutes,batch_count,operator_wait_minutes,machine_idle_minutes]=values;
    const metrics={duration_minutes,batch_count,operator_wait_minutes,machine_idle_minutes};
    window.__qa.sse.send("candidate_metrics",{job_id:"fresh-job",seq,metrics});
   },{values,seq});
   try{
    await p.waitForFunction(({values})=>["dur","cycles","waitKpi","idleKpi"].every((id,i)=>document.getElementById(id).textContent===String(values[i])),{values},{timeout:8000});
   }catch(e){
    console.log("FRESH_KPI_PREVIEW_DIAGNOSTICS",JSON.stringify(await p.evaluate(()=>({
     sse:window.__PP_SSE_PROGRESS_V1__?.state,updates:window.__qa.updates,gantt:window.__qa.gantt,
     listeners:[...window.__qa.sse.listeners.keys()],
     displayed:["dur","cycles","waitKpi","idleKpi"].map(id=>document.getElementById(id)?.textContent)
    }))));
    throw e;
   }
   for(const id of deltas){
    assert.equal(await p.locator("#"+id).isVisible(),false,"No comparison during a fresh calculation");
    assert.equal(await p.locator("#"+id).textContent(),"");
   }
  }
  await preview([1200,12,30,40],1);
  await preview([1100,11,25,35],2);
  await preview([1000,10,20,30],3);
  assert.equal(await p.evaluate(()=>window.__qa.received),3,"All real transport events reach the app listener");
  assert.equal(await p.evaluate(()=>window.__qa.updates),3);
  // candidate_metrics is the current numeric-only transport; Gantt is unchanged.
  assert.equal(await p.evaluate(()=>window.__qa.gantt),0);
  // A normal native result render must not be overwritten with a dash or
  // with an earlier preview value by the delta guard.
  await p.evaluate(()=>window.renderKpisWithDelta({duration_minutes:900,batch_count:9,operator_wait_minutes:15,machine_idle_minutes:25}));
  await p.waitForFunction(()=>document.getElementById("dur").textContent==="900"&&document.getElementById("durDelta").textContent==="");
  assert.equal(await p.locator("#durDelta").isVisible(),false);
  await p.evaluate(()=>{
   window.__PP_FRESH_KPI_DISPLAY_GUARD__.continueRun();
   document.getElementById("durDelta").textContent="+5%";
  });
  assert.equal(await p.locator("#durDelta").isVisible(),true,"Explicit Continue restores comparison");
  assert.equal(await p.locator("#durDelta").textContent(),"+5%");
  await p.evaluate(()=>{
   window.dispatchEvent(new CustomEvent("pp:fresh-gantt-cleared"));
   localStorage.setItem("prodplan.project.active.v2","Q");
   document.getElementById("durDelta").textContent="+7%";
  });
  await p.waitForFunction(()=>!document.documentElement.classList.contains("pp-fresh-kpi-guard"));
  assert.equal(await p.locator("#durDelta").textContent(),"+7%");
  console.log("FRESH_KPI_VALUES_REAL_SSE_DISPATCH_CONTROLLED_NATIVE_RENDERER_PASS");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
