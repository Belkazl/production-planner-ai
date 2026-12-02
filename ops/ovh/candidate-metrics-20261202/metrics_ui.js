/* Candidate telemetry only. Never render, store, or accept a schedule here. */
;(function ppCandidateMetricsOnly(){
"use strict";
if(window.__PP_CANDIDATE_METRICS_V1__?.installed)return;
const keys=["duration_minutes","batch_count","operator_wait_minutes","machine_idle_minutes"];
const aliases=["duration","cycles","wait","idle"];
const ids=["durDelta","cyclesDelta","waitDelta","idleDelta"];
const project=()=>{
 try{
  const id=localStorage.getItem("prodplan.project.active.v2");
  return JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>String(p.id)===String(id))||null;
 }catch{return null}
};
const scope=p=>p?JSON.stringify([String(p.id),Number(p.revision||0)]):null;
function values(raw){
 if(!raw||!keys.every(k=>typeof raw[k]==="number"&&Number.isFinite(raw[k])&&raw[k]>=0)||
    !Number.isInteger(raw.batch_count))return null;
 return Object.fromEntries(keys.map(k=>[k,raw[k]]));
}
function reference(p){
 const accepted=plan=>plan?.valid!==false&&plan?.partial!==true&&
  (plan?.operations?.length||plan?.generic_operations?.length)&&
  (plan._revision==null||Number(plan._revision)===Number(p.revision))&&values(plan);
 const record=window.__PP_KPI_SELECTED_REFERENCE_V2__?.snapshot;
 if(record&&String(record.projectId)===String(p.id)&&Number(record.revision)===Number(p.revision)&&
   (record.compare===true||["explicit_selection","stop_selected","stop_previous"].includes(record.selectedSource))){
  const v=values(Object.fromEntries(keys.map((k,i)=>[k,record.metrics?.[aliases[i]]])));
  if(v)return v;
 }
 const current=[p.lastPlan].find(accepted);
 return current?values(current):null;
}
const css=document.createElement("style");
css.id="ppCandidateMetricsCss";
css.textContent="#ppLivePreview{display:none!important}html.pp-current-candidate-metrics :is(#durDelta,#cyclesDelta,#waitDelta,#idleDelta){display:block!important}html.pp-current-candidate-metrics .pp-candidate-good{color:var(--color-text-success,#15803d)!important}html.pp-current-candidate-metrics .pp-candidate-bad{color:var(--color-text-danger,#b91c1c)!important}html.pp-current-candidate-metrics .pp-candidate-same{color:var(--color-text-secondary,#6b7280)!important}";
(document.head||document.documentElement).appendChild(css);
let active=false,projectScope=null,job=null,seq=0,base=null,last=null,updates=0,closedJob=null,epoch=0;
function start(){
 const p=project();
 if(!p)return;
 if(job)closedJob=job;
 epoch++;active=true;projectScope=scope(p);job=null;seq=0;base=reference(p);last=null;updates=0;
}
function clear(){
 if(job)closedJob=job;
 epoch++;active=false;projectScope=null;job=null;seq=0;base=null;last=null;
 document.documentElement.classList.remove("pp-current-candidate-metrics");
 for(const id of ids)document.getElementById(id)?.classList.remove("pp-candidate-good","pp-candidate-bad","pp-candidate-same");
}
function deltas(m,b){
 return keys.map(k=>{
  const d=m[k]-b[k],zero=Math.abs(d)<1e-8;
  return {key:k,delta:zero?0:d,percent:b[k]===0?(zero?0:null):100*d/b[k],
   kind:zero?"same":d<0?"good":"bad"};
 });
}
function display(m){
 const render=window.renderKpisWithDelta;
 if(typeof render!=="function")return false;
 // The existing KPI renderer owns the four large numbers. The immutable
 // run reference below owns only their signed absolute/percentage deltas.
 render(m);
 const ru=String(document.querySelector("#ppLanguageSelect")?.value||document.documentElement.lang||"en").toLowerCase().startsWith("ru");
 const nf=new Intl.NumberFormat(ru?"ru":"en",{maximumFractionDigits:2,useGrouping:false});
 const signed=v=>(v>0?"+":v<0?"−":"")+nf.format(Math.abs(v));
 const ds=deltas(m,base);
 document.documentElement.classList.add("pp-current-candidate-metrics");
 for(let i=0;i<ids.length;i++){
  const el=document.getElementById(ids[i]);if(!el)continue;
  const d=ds[i],unit=i===1?(ru?" циклов":" cycles"):(ru?" мин":" min");
  el.textContent=signed(d.delta)+unit+" ("+(d.percent===null?"—":signed(d.percent)+"%")+")";
  el.classList.remove("pp-candidate-good","pp-candidate-bad","pp-candidate-same");
  el.classList.add("pp-candidate-"+d.kind);
 }
 return true;
}
function receive(msg){
 if(!msg||msg.job_id===closedJob||!/^[a-f0-9]{32}$/.test(String(msg.job_id||""))||
   !Number.isSafeInteger(msg.sequence)||msg.sequence<1)return false;
 const m=values(msg.metrics);if(!m)return false;
 const p=project();if(!p)return false;
 if(!active)start();
 if(!active||scope(p)!==projectScope||(job&&msg.job_id!==job)||msg.sequence<=seq)return false;
 if(!base)base={...m};
 if(!display(m))return false;
 job=msg.job_id;seq=msg.sequence;last={...m};updates++;
 return true;
}
window.addEventListener("pp:optimizer-started",start);
window.addEventListener("pp:optimizer-stopped",clear);
window.addEventListener("pp:sse-verified-complete",clear);
window.addEventListener("pp:candidate-metrics",e=>receive(e.detail));
// The normal REST status path remains a fallback when native SSE is
// unavailable. Do not start another stream or a second polling loop.
const previousFetch=window.fetch;
window.fetch=async function ppCandidateMetricsStatus(input,init){
 const requestScope=scope(project()),requestEpoch=epoch;
 const response=await previousFetch.apply(this,arguments);
 try{
  const url=new URL(typeof input==="string"?input:input?.url,location.href);
  if(url.origin===location.origin&&url.pathname==="/api/plan-progress"&&
     String(init?.method||input?.method||"GET").toUpperCase()==="GET"&&response.ok){
   response.clone().json().then(data=>{
    if(requestScope!==scope(project())||requestEpoch!==epoch)return;
    if(data?.running&&data.candidate_metrics)receive(data.candidate_metrics);
    else if(!data?.running&&["completed","cancelled","failed","timed_out","invalid","interrupted","stale"].includes(data?.phase))clear();
   }).catch(()=>{});
  }
 }catch{}
 return response;
};
window.__PP_CANDIDATE_METRICS_V1__={
 installed:true,receive,start,clear,deltas,
 get state(){return {active,job,seq,updates,base:base&&{...base},last:last&&{...last}}}
};
})();