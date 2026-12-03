const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright-core");
const file=process.argv[2];
if(!file)throw Error("FRESH_FIRST_BASELINE_TEST_SOURCE_REQUIRED");
const source=fs.readFileSync(file,"utf8");
const stop=source.indexOf("// Production optimization depth");
const opener='(function(){\n"use strict";\nif(window.__ppFreshOptimizerUiInstalled)return;';
if(stop<=0||!source.startsWith(opener))throw Error("FRESH_FIRST_TEST_MODULE_BOUNDARIES_DRIFT");
const isolated=source.slice(0,stop)+"\n})();";
// Verify current source behavior rather than requiring obsolete formatting or legacy helper names.
for(const part of ["PP_FRESH_RESET_TRANSPORT_V1","pp:fresh-gantt-cleared","window.__ppFreshRestartPending=true;","window.__ppFreshReferencePlan=null;"])assert(source.includes(part),"Missing restart guard "+part);
(async()=>{
 const browser=await chromium.launch({headless:true,channel:"chrome",
    args:["--no-sandbox","--disable-dev-shm-usage"]});
 try{
  const page=await browser.newPage();
  const html='<!doctype html><html lang="en"><body>'+
   '<main id="planView"><div id="ganttScroll"><div id="ppGanttToolV2">'+
   '<div class="pg2-row"><div class="pg2-bar">OLD PLAN</div></div></div></div>'+
   '<div id="meta">OLD</div><div id="valid">OLD</div><div id="validator">OLD</div>'+
   '<div id="dur">4300</div><div id="cycles">22</div><div id="waitKpi">500</div><div id="idleKpi">600</div>'+
   '<div id="durDelta">+7%</div><div id="cyclesDelta">+6%</div>'+
   '<div id="waitDelta">+5%</div><div id="idleDelta">+3%</div>'+
   '<button id="opt">Continue optimization</button></main></body></html>';
  // A real HTTPS origin is needed for localStorage; route every request in
  // memory so this unit test never touches the live LiftOrbit server.
  await page.route("https://unit.liftorbit.test/**",route=>
    route.fulfill({status:200,contentType:"text/html",body:html}));
  await page.goto("https://unit.liftorbit.test/",{waitUntil:"domcontentloaded"});
  await page.evaluate(()=>{
   const p={id:"TEST-PROJECT",revision:4,model:{
    orders:[{id:"O1",quantity:10}],equipment:[{id:"E1"}],
    materials:[{id:"M1",stock:30}]},
    lastPlan:{valid:true,operations:[{order:"O1"}],duration_minutes:4300}};
   const snapshots={savedPlans:'[{"id":"saved-A","duration_minutes":123}]',
    active:p.id,project:JSON.stringify([p])};
   localStorage.setItem("prodplan.project.active.v2",snapshots.active);
   localStorage.setItem("prodplan.projects.v2",snapshots.project);
   localStorage.setItem("prodplan.saved.plans.v2",snapshots.savedPlans);
   localStorage.setItem("pp.kpi.first-best.v1."+p.id,JSON.stringify({
    projectId:p.id,revision:4,metrics:{duration:4300,cycles:22,wait:500,idle:600},compare:true
   }));
   window.__qa={snapshots,clicked:false,resetCalls:0,clearCalls:0,repaint:0,cleared:null,
     replies:[],modelReads:0,storageReads:0,remoteReady:true,remoteMismatch:false,originalPlan:p.lastPlan,firstPlan:{valid:true,operations:[{order:"O1",start_min:0,end_min:55}],
      duration_minutes:1000,batch_count:2,operator_wait_minutes:20,machine_idle_minutes:30}};
   window.__PP_STOP_DEBUG__=()=>({running:false,reconnecting:false});
   window.model=p.model;
   window.modelReady=true;window.hasResult=true;window.busy=false;
   window.model_ready=()=>true;
   window.__ppOptimizerCommittedPlan=p.lastPlan;
   window.__ppTabPlan=p.lastPlan;
   window.__PP_LANGUAGE__={current:"en"};
   window.clearPlan=function(){
    window.__qa.clearCalls++;
    document.getElementById("ppGanttToolV2").replaceChildren();
    for(const id of ["dur","cycles","waitKpi","idleKpi"])
      document.getElementById(id).textContent="—";
   };
   window.renderPlan=function(plan){
    window.__qa.repaint++;
    const el=document.createElement("div");el.className="pg2-bar";
    el.textContent=String(plan?.duration_minutes);
    document.getElementById("ppGanttToolV2").appendChild(el);
   };
   window.fetch=async(url,init)=>{
    const q0=window.__qa;
    const mockResponse=body=>({status:200,ok:true,json:async()=>structuredClone(body)});
    if(url==="/api/db-storage"&&init?.method==="GET"){
     q0.storageReads++;
     return mockResponse({ok:true,storage:{
      "prodplan.project.active.v2":q0.remoteMismatch?"OTHER":q0.snapshots.active,
      "prodplan.projects.v2":q0.snapshots.project
     }});
    }
    if(url==="/api/model"&&init?.method==="GET"){
     q0.modelReads++;
     const saved=JSON.parse(q0.snapshots.project)[0].model;
     return mockResponse({ok:true,model:saved,model_ready:q0.remoteReady});
    }
    if(url!=="/api/optimizer-reset"||init?.method!=="POST")
      throw Error("Unexpected network request: "+String(url));
    const q=window.__qa;q.resetCalls++;
    const step=q.replies.shift()||{status:200,body:{ok:true}};
    if(step.changeProject)localStorage.setItem("prodplan.project.active.v2","OTHER");
    if(step.network)throw new TypeError("Failed to fetch");
    return {status:step.status,ok:step.status>=200&&step.status<300,json:async()=>{
     if(step.empty)throw new SyntaxError("Unexpected end of JSON input");
     return step.body;
    }};
   };
   document.getElementById("opt").onclick=async()=>{
    const q=window.__qa;
    q.clicked=true;
    q.beforeStart={
      bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length,
      deltas:["durDelta","cyclesDelta","waitDelta","idleDelta"].map(id=>document.getElementById(id).textContent),
      kpiReference:localStorage.getItem("pp.kpi.first-best.v1.TEST-PROJECT"),
      oldBaseline:window.__ppFreshDisplayBaseline,
      reference:window.__ppFreshReferencePlan,
      committed:window.__ppOptimizerCommittedPlan,
      tab:window.__ppTabPlan,
      pending:window.__ppFreshRestartPending,
      mode:window.__ppFreshRestartMode
    };
    window.__ppOptimizerCommittedPlan=q.firstPlan;
   };
   window.addEventListener("pp:fresh-gantt-cleared",()=>{
    window.__qa.cleared={
      bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length,
      project:localStorage.getItem("prodplan.projects.v2"),
      saved:localStorage.getItem("prodplan.saved.plans.v2"),
      priorBaseline:window.__ppFreshDisplayBaseline
    };
   });
  });

  await page.addScriptTag({content:isolated});
  assert(source.includes("PP_FRESH_RESET_TRANSPORT_V1"),"Recovery guard must be installed");
  const fresh=page.locator("#ppOptimizerStartOver");
  const read=()=>page.evaluate(()=>({
   qa:window.__qa,active:localStorage.getItem("prodplan.project.active.v2"),
   project:localStorage.getItem("prodplan.projects.v2"),saved:localStorage.getItem("prodplan.saved.plans.v2"),
   reference:localStorage.getItem("pp.kpi.first-best.v1.TEST-PROJECT"),
   bars:document.querySelectorAll("#ppGanttToolV2 .pg2-bar").length,
   message:document.getElementById("validator").textContent,
   disabled:document.getElementById("ppOptimizerStartOver").disabled
  }));
  const cases=[
   {name:"empty response and unavailable server",replies:[{status:502,empty:true},{status:200,empty:true},{status:503,empty:true}],calls:3,error:/temporarily unavailable/i},
   {name:"expired session",replies:[{status:401,empty:true}],calls:1,error:/session has expired/i},
   {name:"server rejects running job",replies:[{status:409,body:{ok:false,error:"optimization_running_stop_first"}}],calls:1,error:/stop the current optimization/i},
   {name:"server rejects invalid model",replies:[{status:409,body:{ok:false,error:"model_not_ready"}}],calls:1,remoteReady:false,error:/model is not ready/i},
   {name:"active project changes during reset",replies:[{status:200,body:{ok:true},changeProject:true}],calls:1,error:/active project changed/i},
   {name:"no active project",replies:[],calls:0,noProject:true,error:/open a project/i},
   {name:"server confirms genuinely invalid model",replies:[],calls:0,noModel:true,remoteReady:false,error:/model is not ready/i},
   {name:"remote active project differs",replies:[],calls:0,noModel:true,remoteMismatch:true,error:/not synchronized/i},
   {name:"runtime contains unsaved different model",replies:[],calls:0,noModel:true,runtimeMismatch:true,error:/model changed/i}
  ];
  for(const c of cases){
   await page.evaluate(c=>{
    const q=window.__qa;q.replies=c.replies;q.resetCalls=0;q.clicked=false;q.clearCalls=0;q.cleared=null;
    localStorage.setItem("prodplan.project.active.v2",q.snapshots.active);
    if(c.noProject)localStorage.removeItem("prodplan.project.active.v2");
    q.remoteReady=c.remoteReady!==false;q.remoteMismatch=!!c.remoteMismatch;
    q.modelReads=0;q.storageReads=0;
    window.model=JSON.parse(q.snapshots.project)[0].model;
    if(c.runtimeMismatch)window.model.orders[0].quantity=11;
    window.modelReady=!c.noModel;
    document.getElementById("validator").textContent="OLD";
   },c);
   await fresh.click();
   await page.waitForFunction(()=>document.getElementById("validator").textContent!=="OLD"&&window.__PP_FRESH_RESET_TRANSPORT_V1__?.().resetting===false,null,{timeout:10000});
   const state=await read();
   assert.equal(state.qa.resetCalls,c.calls,c.name);
   assert.match(state.message,c.error,c.name);
   assert.equal(state.qa.clicked,false,"Never start GA after failed reset");
   assert.equal(state.qa.clearCalls,0,"Never clear Gantt after failed reset");
   assert.equal(state.bars,1);
   assert.equal(state.project,state.qa.snapshots.project,"Model and last plan unchanged");
   assert.equal(state.saved,state.qa.snapshots.savedPlans,"Saved plans unchanged");
   assert.ok(state.reference,"Original KPI reference retained");
   assert.equal(state.disabled,false);
   console.log("FRESH_RESET_FAILURE_SAFE",c.name);
  }
  await page.evaluate(()=>{
   const q=window.__qa;
   localStorage.setItem("prodplan.project.active.v2",q.snapshots.active);
   window.model=JSON.parse(q.snapshots.project)[0].model;window.modelReady=false;
   q.remoteReady=true;q.remoteMismatch=false;q.modelReads=0;q.storageReads=0;
   q.resetCalls=0;q.clicked=false;q.clearCalls=0;q.cleared=null;
   q.replies=[{status:409,body:{ok:false,error:"model_not_ready"}},{status:502,empty:true},{status:200,body:{ok:true,reset:true}}];
  });
  await fresh.click();
  await page.waitForFunction(()=>window.__qa.clicked===true&&window.__ppFreshReferencePlan===window.__qa.firstPlan,null,{timeout:10000});
  const state=await read();
  assert.equal(state.qa.resetCalls,3);assert.equal(state.qa.clearCalls,1);
  assert.equal(state.qa.modelReads,2);assert.equal(state.qa.storageReads,2);
  assert.equal(await page.evaluate(()=>window.modelReady),true);
  assert.equal(await page.evaluate(()=>window.__PP_RESTART_READINESS_V2__().recoveries),2);
  console.log("RESTART_STALE_READINESS_AND_SERVER_409_RECOVERED_WITHOUT_RELOAD");
  assert.equal(state.qa.repaint,0);assert.equal(state.qa.cleared.bars,0);
  assert.equal(state.qa.beforeStart.bars,0);
  assert.deepEqual(state.qa.beforeStart.deltas,["","","",""]);
  assert.equal(state.qa.beforeStart.reference,null);
  assert.equal(state.qa.beforeStart.oldBaseline,null);
  assert.equal(state.qa.beforeStart.committed,null);
  assert.equal(state.qa.beforeStart.pending,true);
  assert.equal(state.qa.beforeStart.kpiReference,null);
  assert.equal(state.qa.cleared.project,state.qa.snapshots.project);
  assert.equal(state.saved,state.qa.snapshots.savedPlans);
  assert.equal(state.active,state.qa.snapshots.active);
  console.log("FRESH_RESET_RECOVERY_BROWSER_PASS",JSON.stringify({failedCases:cases.length,retries:state.qa.resetCalls,realClickChainInvoked:true,firstBaseline:true,modelPreserved:true,savedPreserved:true}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
