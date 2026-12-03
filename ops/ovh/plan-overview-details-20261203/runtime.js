(function(){
"use strict";
if(window.__PP_PLAN_OVERVIEW_DETAILS_V1__)return;
const info=window.__PP_PLAN_OVERVIEW_DETAILS_V1__={layout:false,details:false,version:4};
let lastFull=null,lastScope=null,liveBest=null,rangeObserver=null,rangeText="",metricCard=null,shipLabelNode=null,hooked=false,kpiObserver=null,overviewQueued=false,resetScope=null;
function activeProject(){
 try{
  const id=localStorage.getItem("prodplan.project.active.v2");
  return JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]").find(p=>String(p.id)===String(id))||null;
 }catch{return null}
}
function activeModel(){
 // Shipment dates belong to the saved production project. The legacy
 // scheduling runtime may omit ship_by while normalizing its own model.
 const p=activeProject();
 if(Array.isArray(p?.model?.orders)&&p.model.orders.length)return p.model;
 try{if(typeof model==="object"&&Array.isArray(model?.orders))return model}catch{}
 return p?.model||null;
}
function scopeKey(){
 const p=activeProject(),m=activeModel();
 return JSON.stringify([p?.id??null,p?.revision??null,m?.start??null,
   (m?.orders||[]).map(o=>[String(o.id),o.ship_by??null,o.quantity??o.area??null,o.technical_process_id??null])]);
}
// The production model uses local wall-clock ISO timestamps. Treat a date
// without an offset consistently, independent of the browser's timezone.
function stamp(value){
 if(typeof value!=="string"||!value.trim())return NaN;
 const s=value.trim().replace(" ","T");
 return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(s)?s:s+(s.length===10?"T00:00:00Z":"Z"));
}
function completePlan(plan){
 return !!plan&&plan.valid===true&&plan.partial!==true&&Array.isArray(plan.operations)&&plan.operations.length>0;
}
function deadlineSummary(m,plan){
 const due=(m?.orders||[]).filter(o=>typeof o.ship_by==="string"&&o.ship_by.trim());
 const empty={total:due.length,on_time:0,late:0,not_planned:due.length};
 if(!due.length||!completePlan(plan))return empty;
 const start=stamp(m?.start||plan.start);
 if(!Number.isFinite(start))return empty;
 const ends=new Map();
 for(const op of plan.operations){
  if(op.is_setup||String(op.phase||op.type||"").toLowerCase()==="setup")continue;
  const id=String(op.order??op.order_id),end=Number(op.end_min);
  if(!Number.isFinite(end)||end<0)continue;
  ends.set(id,Math.max(ends.get(id)??0,end));
 }
 const result={total:due.length,on_time:0,late:0,not_planned:0};
 for(const o of due){
  const limit=stamp(o.ship_by),end=ends.get(String(o.id));
  if(!Number.isFinite(limit)||end===undefined)result.not_planned++;
  else if(start+end*60000<=limit+0.006)result.on_time++;
  else result.late++;
 }
 return result;
}
function validShipment(s){
 return !!s&&["total","on_time","late","not_planned"].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)&&s.on_time+s.late+s.not_planned===s.total;
}
function formatStamp(ms){
 const d=new Date(ms),pad=n=>String(n).padStart(2,"0");
 return pad(d.getUTCDate())+"."+pad(d.getUTCMonth()+1)+"."+d.getUTCFullYear()+" "+pad(d.getUTCHours())+":"+pad(d.getUTCMinutes());
}
function durationRange(startValue,duration){
 const start=stamp(startValue);
 if(!Number.isFinite(start)||typeof duration!=="number"||!Number.isFinite(duration)||duration<0)return "";
 return formatStamp(start)+" — "+formatStamp(start+Math.round(duration*60000));
}
function planRange(m,p){
 return completePlan(p)?durationRange(p.start||m?.start,p.duration_minutes):"";
}
function currentPlan(){
 const p=activeProject(),m=activeModel(),scope=scopeKey();
 const candidates=[lastScope===scope?lastFull:null,window.__ppOptimizerCommittedPlan,window.__ppGenericPlan,p?.lastPlan];
 const orders=new Set((m?.orders||[]).map(o=>String(o.id)));
 return candidates.find(x=>completePlan(x)&&(!x.start||!m?.start||stamp(x.start)===stamp(m.start))&&
   (x._revision==null||p?.revision==null||Number(x._revision)===Number(p.revision))&&
   x.operations.every(op=>op.is_setup||String(op.phase||op.type||"").toLowerCase()==="setup"||orders.has(String(op.order??op.order_id))))||null;
}
function setText(node,value){if(node&&node.textContent!==value)node.textContent=value}
function paintRange(){
 const range=document.getElementById("range");
 if(!range)return;
 const ready=!!rangeText;
 if(range.dataset.ppPlanRangeReady!==String(+ready))range.dataset.ppPlanRangeReady=String(+ready);
 if(ready)setText(range,rangeText);
}
function refreshOverview(plan){
 const m=activeModel(),scope=scopeKey(),ru=document.documentElement.lang==="ru";
 if(!metricCard)return;
 if(lastScope!==scope){lastFull=null;lastScope=null}
 if(liveBest?.scope!==scope)liveBest=null;
 if(resetScope!==null&&resetScope!==scope)resetScope=null;
 if(completePlan(plan)){lastFull=plan;lastScope=scope;liveBest=null;resetScope=null}
 const full=resetScope===scope?null:currentPlan();
 const summary=liveBest?.summary||deadlineSummary(m,full);
 info.currentShipment={...summary};
 metricCard.dataset.total=String(summary.total);
 metricCard.dataset.onTime=String(summary.on_time);
 const value=summary.total===0?"—":summary.not_planned===summary.total?"— / "+summary.total:summary.on_time+" / "+summary.total;
 setText(metricCard.querySelector("#ppShipByKpi"),value);
 setText(shipLabelNode,ru?"Заказы в срок":"Orders on time");
 const state=summary.total===0?"neutral":summary.not_planned?"pending":summary.late?"late":"on-time";
 const sub=summary.total===0?(ru?"Нет заданных сроков":"No deadlines set"):
  summary.not_planned?(ru?summary.not_planned+" не рассчитано":summary.not_planned+" not planned"):
  summary.late?(ru?summary.late+" с опозданием":summary.late+" late"):
  ru?"Все сроки соблюдены":"All deadlines met";
 const status=metricCard.querySelector(".pp-ship-status");
 setText(status,sub);
 const statusClass="kpi-delta pp-ship-status "+(state==="late"?"bad":state==="on-time"?"good":"neutral");
 if(status.className!==statusClass)status.className=statusClass;
 metricCard.dataset.shipState=state;
 rangeText=liveBest?durationRange(m?.start,liveBest.duration):planRange(m,full);
 paintRange();
}
function scheduleOverview(){
 if(overviewQueued)return;
 overviewQueued=true;queueMicrotask(()=>{overviewQueued=false;refreshOverview()});
}
function installOverviewHooks(grid){
 if(hooked)return;
 hooked=true;
 // Use the real native KPI template, including its value tag, label
 // typography and delta class. Do not copy IDs, data or event handlers.
 const nativeValue=document.getElementById("dur"),nativeDelta=document.getElementById("durDelta");
 const nativeCard=nativeValue?.closest(".kpi");
 if(!nativeCard||!nativeDelta||!nativeCard.contains(nativeDelta)){
  hooked=false;return;
 }
 metricCard=document.createElement(nativeCard.localName);metricCard.className=nativeCard.className+" pp-ship-kpi";
 const value=document.createElement(nativeValue.localName);value.id="ppShipByKpi";value.className=nativeValue.className;
 // In the native card the label can be a plain text node or a styled
 // child. Preserve that structure rather than introducing a new line box.
 const walker=document.createTreeWalker(nativeCard,NodeFilter.SHOW_TEXT);
 let sampleLabel=null,node;
 while(node=walker.nextNode()){
  if(node.nodeValue.trim()&&!nativeValue.contains(node)&&!nativeDelta.contains(node)){sampleLabel=node;break}
 }
 const status=document.createElement(nativeDelta.localName);status.className="kpi-delta pp-ship-status neutral";
 metricCard.append(value);
 if(sampleLabel?.parentElement&&sampleLabel.parentElement!==nativeCard){
  const label=document.createElement(sampleLabel.parentElement.localName);
  label.className=sampleLabel.parentElement.className+" pp-ship-label";
  shipLabelNode=label;metricCard.append(label);
 }else{
  shipLabelNode=document.createTextNode("");metricCard.append(shipLabelNode);
 }
 metricCard.append(status);grid.append(metricCard);
 info.nativeKpiTypography=true;
 const range=document.getElementById("range");
 if(range){
  rangeObserver=new MutationObserver(paintRange);
  rangeObserver.observe(range,{childList:true,characterData:true,subtree:true});
 }
 // Preserve the native renderer and all four existing KPI values/IDs.
 const original=window.renderKpisWithDelta;
 if(typeof original==="function"){
  window.renderKpisWithDelta=function(...args){
   const result=original.apply(this,args);
   refreshOverview(args[0]);
   return result;
  };
 }
 // A renderer installed later can replace the wrapper above. Watch only
 // the four native KPI text nodes as a fallback, never the full Gantt DOM.
 kpiObserver=new MutationObserver(scheduleOverview);
 for(const id of ["dur","cycles","waitKpi","idleKpi"]){
  const node=document.getElementById(id);
  if(node)kpiObserver.observe(node,{childList:true,characterData:true,subtree:true});
 }
 window.addEventListener("pp:candidate-metrics",event=>{
  const d=event.detail,summary=d?.ship_by,duration=d?.metrics?.duration_minutes;
  const total=(activeModel()?.orders||[]).filter(o=>typeof o.ship_by==="string"&&o.ship_by.trim()).length;
  if(d?.verified_best!==true||!validShipment(summary)||summary.not_planned!==0||
    summary.total!==total||typeof duration!=="number"||!Number.isFinite(duration)||duration<0)return;
  liveBest={scope:scopeKey(),summary:{...summary},duration};refreshOverview();
 });
 // Recompute only on actual locale or planning-date changes.
 document.getElementById("ppLanguageSelect")?.addEventListener("change",scheduleOverview);
 document.getElementById("ppPlanningStartApply")?.addEventListener("click",()=>{
  lastFull=null;lastScope=null;liveBest=null;rangeText="";paintRange();scheduleOverview();
 });
 document.getElementById("ppOptimizerStartOver")?.addEventListener("click",()=>{
  resetScope=scopeKey();lastFull=null;lastScope=null;liveBest=null;refreshOverview();
 });
 refreshOverview();
}
info.deadlineSummary=deadlineSummary;
info.planRange=planRange;
info.refreshOverview=refreshOverview;
function layout(){
 const view=document.getElementById("planView");
 if(!view||info.layout)return;
 const start=document.getElementById("ppPlanningStart"),tabs=view.querySelector(".tabs");
 const ids=["dur","cycles","waitKpi","idleKpi"];
 const metrics=ids.map(id=>document.getElementById(id));
 if(!start||!tabs||metrics.some(el=>!el)||start.parentElement!==view||tabs.parentElement!==view)return;
 let common=metrics[0];
 while(common&&common!==view&&!metrics.every(el=>common.contains(el)))common=common.parentElement;
 if(!common||common===view)return;
 // The native production markup is .krow > .panel > .kpis > .kpi.
 // Locate the original KPI panel by the four existing metric nodes.
 const card=common.closest(".panel,.card");
 const parent=card?.parentElement;
 if(!card||!parent?.classList.contains("krow")||!view.contains(card)||card.contains(document.getElementById("validator")))return;
 const outer=document.createElement("div");outer.id="ppPlanOverview";
 const row=document.createElement("div");row.className="pp-plan-overview-row";
 const controls=document.createElement("div");controls.id="ppPlanOverviewControls";
 // Retain original DOM nodes, handlers, KPI IDs, and state. No copies.
 start.before(outer);outer.append(row);row.append(controls,card);
 controls.append(start,tabs);
 card.classList.add("pp-plan-kpi-card");
 if(common!==card&&common.children.length===4){common.classList.add("pp-plan-kpi-grid");installOverviewHooks(common)}
 if(parent.children.length===1&&parent.contains(document.getElementById("validator")))parent.classList.add("pp-plan-validator-only");
 info.layout=true;
}
const datePattern="(\\d{2}\\.\\d{2}\\.\\d{4})";
const timePattern="(\\d{2}:\\d{2}(?::\\d{2})?)";
const rangePattern=new RegExp(datePattern+",?\\s+"+timePattern+"\\s+[—–-]\\s+"+datePattern+",?\\s+"+timePattern,"g");
function formatValue(raw){
 let s=String(raw).replace(/\b(\d{2}:\d{2}:\d{2})[.,]\d{1,6}\b/g,(_,t)=>t);
 // Display precision only; never modify model or operation data.
 s=s.replace(/\b(\d+[.,]\d{3,})(\s*(?:min\b|мин(?:\.|(?=\s|$|\)))))/gi,(_,n,unit)=>{
  const x=Number(n.replace(",","."));if(!Number.isFinite(x))return n+unit;
  const rounded=String(Math.round(x*100)/100);
  return (n.includes(",")?rounded.replace(".",","):rounded)+unit;
 });
 const hadRange=new RegExp(rangePattern.source).test(s);
 if(hadRange){
  s=s.replace(rangePattern,(_,a,b,c,d)=>a===c?a+"\n"+b+" — "+d:a+", "+b+"\n— "+c+", "+d);
  s=s.replace(/[ \t]*[·•][ \t]*(?=\d{2}\.\d{2}\.\d{4})/g,()=>"\n");
  s=s.replace(/[ \t]+\((\d+(?:[.,]\d+)?\s*(?:min|мин\.?))\)/gi,(_,n)=>"\n"+n);
  s=s.replace(/;\s*(?=(?:Operation|Операция)\s)/gi,()=>"\n\n");
 }
 return s;
}
info.formatValue=formatValue;
let pending=false,observer;
function formatDetails(){
 pending=false;
 const overlay=document.getElementById("ppGanttOperationDetails");
 if(!overlay||overlay.hidden)return;
 for(const node of overlay.querySelectorAll(".pgd-value")){
  // Current details are plain text. Do not remove any interactive content.
  if(node.children.length)continue;
  const old=node.textContent,next=formatValue(old);
  if(next!==old)node.textContent=next;
  if(next.includes("\n"))node.classList.add("pp-readable-interval");
 }
}
function attachDetails(){
 const overlay=document.getElementById("ppGanttOperationDetails");
 if(!overlay||info.details)return;
 info.details=true;
 observer=new MutationObserver(()=>{
  if(!pending){pending=true;queueMicrotask(formatDetails)}
 });
 observer.observe(overlay,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["hidden"]});
 formatDetails();
}
function install(){
 layout();attachDetails();
 // The planning start row may be initialized after the static HTML. Observe
 // only direct children, stop observing immediately once both features mount.
 const view=document.getElementById("planView");
 if(info.layout&&info.details)return;
 const retry=new MutationObserver(()=>{
  layout();attachDetails();if(info.layout&&info.details)retry.disconnect();
 });
 if(view)retry.observe(view,{childList:true});
 retry.observe(document.body,{childList:true});
 setTimeout(()=>{layout();attachDetails();retry.disconnect()},10000);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install,{once:true});else install();
})();