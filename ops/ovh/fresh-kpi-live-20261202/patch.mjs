import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const [from,to]=process.argv.slice(2);
let s=readFileSync(from,"utf8");
assert(s.includes("FRESH_KPI_RESET")||s.includes('if(id)localStorage.removeItem("pp.kpi.first-best.v1."'));
assert(s.includes("pp:fresh-gantt-cleared"));
const addon = function ppFreshKpiDisplayGuard(){
 const ids=["dur","cycles","waitKpi","idleKpi"], deltas=["durDelta","cyclesDelta","waitDelta","idleDelta"];
 let project=null,first=null,waiting=false,queued=false;
 const active=()=>localStorage.getItem("prodplan.project.active.v2");
 const scoped=()=>project!==null&&project===active();
 const clear=()=>{
  if(!scoped())return;
  for(const id of deltas){const el=document.getElementById(id);if(el&&el.textContent)el.textContent="";}
  if(waiting)for(const id of ids){const el=document.getElementById(id);if(el&&el.textContent!=="—")el.textContent="—";}
 };
 const begin=()=>{project=active();first=null;waiting=true;clear();};
 const style=document.createElement("style");
 style.textContent="html.pp-fresh-kpi-guard #durDelta,html.pp-fresh-kpi-guard #cyclesDelta,html.pp-fresh-kpi-guard #waitDelta,html.pp-fresh-kpi-guard #idleDelta{display:none!important}";
 document.head.append(style);
 function sync(){
  queued=false;
  const guard=scoped()&&(waiting||!first);
  document.documentElement.classList.toggle("pp-fresh-kpi-guard",guard);
  if(guard)clear();
 }
 function schedule(){if(!queued){queued=true;queueMicrotask(sync);}}
 window.addEventListener("pp:fresh-gantt-cleared",()=>{begin();sync();});
 document.addEventListener("click",e=>{if(e.target?.closest?.("#ppOptimizerStartOver")&&!e.target.closest("#ppOptimizerStartOver").disabled){begin();sync();}},true);
 window.addEventListener("pp:optimizer-started",schedule);
 const observer=new MutationObserver(schedule);
 observer.observe(document.body,{childList:true,subtree:true,characterData:true});
 window.__PP_FRESH_KPI_DISPLAY_GUARD__={
  preview(metrics){if(!scoped())return;waiting=false;if(!first)first={...metrics};sync();},
  complete(){if(!scoped())return;waiting=false;first=null;sync();},
  continueRun(){project=null;first=null;waiting=false;sync();},
  get waiting(){return scoped()&&waiting}
 };
};
const old=' render(metrics);\n kpiUpdates++;lastKpiMetrics={...metrics};';
assert.equal(s.split(old).length,2,"SSE renderer anchor");
s=s.replace(old,' window.__PP_FRESH_KPI_DISPLAY_GUARD__?.preview(metrics);\n render(metrics);\n kpiUpdates++;lastKpiMetrics={...metrics};');
const marker='function readyContinue(){\n const p=project();\n if(!p)return;';
assert.equal(s.split(marker).length,2);
s=s.replace(marker,marker+'\n if(!window.__ppFreshRestartPending&&window.__ppFreshReferencePlan)window.__PP_FRESH_KPI_DISPLAY_GUARD__?.continueRun();');
s+="\n;("+addon.toString()+")();\n";
writeFileSync(to,s);
