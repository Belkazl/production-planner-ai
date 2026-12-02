import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const [from,to]=process.argv.slice(2);
assert(from&&to,"FRESH_KPI_SOURCE_TARGET_REQUIRED");
let s=readFileSync(from,"utf8");
assert(s.includes('if(id)localStorage.removeItem("pp.kpi.first-best.v1."')&&s.includes("pp:fresh-gantt-cleared"),"FRESH_KPI_RESET_PREREQUISITE_MISSING");
const installed=";(function ppFreshKpiDisplayGuard(){";
function one(a,b){assert.equal(s.split(a).length,2,"source drift: "+a);s=s.replace(a,b);}
if(s.includes("FRESH_KPI_LIVE_GUARD_V3")){
 writeFileSync(to,s);console.log("FRESH_KPI_VALUES_ALREADY_INSTALLED");process.exit(0);
}
const addon=function ppFreshKpiDisplayGuard(){
 "use strict";
 const version="FRESH_KPI_LIVE_GUARD_V3";
 const deltas=["durDelta","cyclesDelta","waitDelta","idleDelta"];
 let project=null,queued=false;
 const active=()=>{try{return localStorage.getItem("prodplan.project.active.v2")}catch(_){return null}};
 const scoped=()=>project!==null&&project===active();
 const style=document.createElement("style");
 style.textContent="html.pp-fresh-kpi-guard #durDelta,html.pp-fresh-kpi-guard #cyclesDelta,html.pp-fresh-kpi-guard #waitDelta,html.pp-fresh-kpi-guard #idleDelta{display:none!important}";
 (document.head||document.documentElement).append(style);
 function clearDeltas(){for(const id of deltas){const el=document.getElementById(id);if(el&&el.textContent)el.textContent=""}}
 function sync(){
  queued=false;
  const guard=scoped();
  document.documentElement.classList.toggle("pp-fresh-kpi-guard",guard);
  if(guard)clearDeltas();
 }
 function schedule(){if(project!==null&&!queued){queued=true;queueMicrotask(sync)}}
 function begin(){project=active();sync()}
 // Only comparison labels are owned by this guard. Numeric values and
 // preview rendering remain exclusively owned by the native KPI renderer.
 window.addEventListener("pp:fresh-gantt-cleared",begin);
 window.addEventListener("pp:optimizer-started",schedule);
 window.addEventListener("focus",schedule);
 window.addEventListener("storage",schedule);
 const observer=new MutationObserver(schedule);
 const observe=()=>observer.observe(document.body,{childList:true,subtree:true,characterData:true});
 if(document.body)observe();else document.addEventListener("DOMContentLoaded",observe,{once:true});
 window.__PP_FRESH_KPI_DISPLAY_GUARD__={
  version,
  continueRun(){
   if(!scoped())return;
   clearDeltas();
   project=null;sync();
  }
 };
};
if(s.includes(installed)){
 assert(s.includes("FRESH_KPI_LIVE_GUARD_V2"),"Unexpected existing fresh KPI guard");
 const start=s.indexOf(installed),end=s.indexOf("\n})();",start);
 assert(start>=0&&end>start&&s.indexOf(installed,start+1)===-1,"FRESH_KPI_GUARD_BOUNDS_DRIFT");
 s=s.slice(0,start)+s.slice(end+"\n})();".length);
 one(' window.__PP_FRESH_KPI_DISPLAY_GUARD__?.preview(metrics);\n render(metrics);\n window.__PP_FRESH_KPI_DISPLAY_GUARD__?.capture();',' render(metrics);');
 one('\n window.__PP_FRESH_KPI_DISPLAY_GUARD__?.complete();','');
}else{
 const continuation='  save(p,base,true,selectedByUser?record.selectedSource:"latest_accepted");';
 one(continuation,'  if(save(p,base,true,selectedByUser?record.selectedSource:"latest_accepted"))window.__PP_FRESH_KPI_DISPLAY_GUARD__?.continueRun();');
}
// A Gantt redraw or its fog overlay must never block the numeric KPI stream.
const before='   // Text-only KPIs remain current even when another Gantt tab is selected.\n   updatePreviewKpis(preview);\n   previews++;lastPaint=Math.round(performance.now()-now);\n  }catch(e){errors++}';
const after='  }catch(e){errors++}\n  // KPI updates are independent of any Gantt painting failure.\n  try{updatePreviewKpis(preview)}catch(e){errors++}\n  previews++;lastPaint=Math.round(performance.now()-now);';
one(before,after);
assert(!s.includes("FRESH_KPI_LIVE_GUARD_V2")&&!s.includes("__PP_FRESH_KPI_DISPLAY_GUARD__?.capture()"));
s+="\n;("+addon.toString()+")();\n";
writeFileSync(to,s);
console.log("FRESH_KPI_VALUES_ONLY_DELTA_GUARD_PATCH_PASS");
