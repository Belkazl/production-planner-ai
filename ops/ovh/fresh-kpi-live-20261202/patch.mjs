import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const [from,to]=process.argv.slice(2);
assert(from&&to,"FRESH_KPI_SOURCE_TARGET_REQUIRED");
let s=readFileSync(from,"utf8");
const resetMarker='if(id)localStorage.removeItem("pp.kpi.first-best.v1."';
assert(s.includes(resetMarker)&&s.includes("pp:fresh-gantt-cleared"),"FRESH_KPI_RESET_PREREQUISITE_MISSING");
const installed="function ppFreshKpiDisplayGuard(){";
if(s.includes(installed)){
 assert(s.includes("FRESH_KPI_LIVE_GUARD_V2"),"Unexpected existing fresh KPI guard");
 writeFileSync(to,s);console.log("FRESH_KPI_LIVE_ALREADY_INSTALLED");process.exit(0);
}
function one(a,b){assert.equal(s.split(a).length,2,"source drift: "+a);s=s.replace(a,b);}
const addon=function ppFreshKpiDisplayGuard(){
 "use strict";
 const version="FRESH_KPI_LIVE_GUARD_V2";
 const ids=["dur","cycles","waitKpi","idleKpi"],deltas=["durDelta","cyclesDelta","waitDelta","idleDelta"];
 const keys=["duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes"];
 let state=null,queued=false;
 const active=()=>{try{return localStorage.getItem("prodplan.project.active.v2")}catch(_){return null}};
 const scoped=()=>!!state&&state.project===active();
 const valid=m=>!!m&&keys.every(k=>m[k]!=null&&Number.isFinite(Number(m[k]))&&Number(m[k])>=0);
 function put(id,value){const el=document.getElementById(id);if(el&&el.textContent!==value)el.textContent=value}
 const style=document.createElement("style");
 style.textContent="html.pp-fresh-kpi-guard #durDelta,html.pp-fresh-kpi-guard #cyclesDelta,html.pp-fresh-kpi-guard #waitDelta,html.pp-fresh-kpi-guard #idleDelta{display:none!important}";
 (document.head||document.documentElement).append(style);
 function sync(){
  queued=false;
  const guard=scoped();
  document.documentElement.classList.toggle("pp-fresh-kpi-guard",guard);
  if(!guard)return;
  // The first complete new plan is authoritative even when no SSE preview arrived.
  const ref=window.__ppFreshReferencePlan;
  if((state.waiting||state.values)&&!window.__ppFreshRestartPending&&valid(ref)){
   state.waiting=false;state.values=null;
   if(typeof window.renderKpisWithDelta==="function")window.renderKpisWithDelta(ref);
  }
  for(const id of deltas)put(id,"");
  if(state.waiting)for(const id of ids)put(id,"—");
  else if(state.values)for(const id of ids)if(state.values[id]!=null)put(id,state.values[id]);
 }
 function schedule(){if(state&&!queued){queued=true;queueMicrotask(sync)}}
 function begin(){
  const project=active();
  state=project?{project,waiting:true,values:null}:null;
  sync();
 }
 // A successful fresh reset emits this event after clearing prior plan references.
 // A cancelled or failed reset must not blank the current plan.
 window.addEventListener("pp:fresh-gantt-cleared",begin);
 window.addEventListener("pp:optimizer-started",schedule);
 window.addEventListener("focus",schedule);
 window.addEventListener("storage",schedule);
 const observer=new MutationObserver(schedule);
 const observe=()=>observer.observe(document.body,{childList:true,subtree:true,characterData:true});
 if(document.body)observe();else document.addEventListener("DOMContentLoaded",observe,{once:true});
 window.__PP_FRESH_KPI_DISPLAY_GUARD__={
  version,
  preview(metrics){
   if(!scoped()||!valid(metrics))return;
   state.waiting=false;state.values=null;
  },
  capture(){
   if(!scoped()||state.waiting)return;
   state.values=Object.fromEntries(ids.map(id=>[id,document.getElementById(id)?.textContent??null]));
   sync();
  },
  complete(){
   if(!scoped())return;
   state.waiting=false;state.values=null;sync();
  },
  continueRun(){
   if(!scoped())return;
   state=null;sync();
  },
  get waiting(){return scoped()&&state.waiting}
 };
};
const old=' render(metrics);\n kpiUpdates++;lastKpiMetrics={...metrics};';
one(old,' window.__PP_FRESH_KPI_DISPLAY_GUARD__?.preview(metrics);\n render(metrics);\n window.__PP_FRESH_KPI_DISPLAY_GUARD__?.capture();\n kpiUpdates++;lastKpiMetrics={...metrics};');
// Explicit Stop selection is a complete, authoritative result; its own renderer follows.
const selection=' if(!save(p,data,false,reason))return false;';
one(selection,selection+'\n window.__PP_FRESH_KPI_DISPLAY_GUARD__?.complete();');
// Release the percentage guard ONLY after an accepted continuation reference is saved.
const continuation='  save(p,base,true,selectedByUser?record.selectedSource:"latest_accepted");';
one(continuation,'  if(save(p,base,true,selectedByUser?record.selectedSource:"latest_accepted"))window.__PP_FRESH_KPI_DISPLAY_GUARD__?.continueRun();');
s+="\n;("+addon.toString()+")();\n";
writeFileSync(to,s);
console.log("FRESH_KPI_LIVE_PATCH_PASS");
