(function(){
"use strict";
if(window.__PP_PLAN_OVERVIEW_DETAILS_V1__)return;
const info=window.__PP_PLAN_OVERVIEW_DETAILS_V1__={layout:false,details:false};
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
 if(common!==card&&common.children.length===4)common.classList.add("pp-plan-kpi-grid");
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