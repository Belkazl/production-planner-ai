;(function installMetricPriorityOrder(){
"use strict";
if(window.__PP_PRIORITY_ORDER_V1__)return;
const defaultOrder=["deadlines","duration","cycles","wait","idle"];
const labels={duration:["Duration","Длительность"],cycles:["Cycles","Циклы"],wait:["Operator wait","Ожидание сотрудников"],idle:["Equipment idle time","Простой оборудования"],deadlines:["Orders on time","Заказы в срок"]};
const ids={duration:"dur",cycles:"cycles",wait:"waitKpi",idle:"idleKpi",deadlines:"ppShipByKpi"};
const projectKey="prodplan.projects.v2",activeKey="prodplan.project.active.v2";
let mounted=null,scope=null,runOrder=null,runProject=null,drag=null,observer=null,notice=null;
function activeId(){try{return localStorage.getItem(activeKey)}catch{return null}}
function context(){
 try{
  const id=activeId(),rows=JSON.parse(localStorage.getItem(projectKey)||"[]");
  const project=Array.isArray(rows)?rows.find(p=>String(p.id)===String(id)):null;
  return {id,rows,project};
 }catch{return {id:null,rows:[],project:null}}
}
function locale(){return document.documentElement.lang==="ru"?1:0}
function preferred(){return ppPriorityNormalize(context().project?.optimizationPriorities)||defaultOrder.slice()}
function locked(){
 try{return !!(window.__ppOptimizationInFlight||window.__PP_STOP_DEBUG__?.()?.running||
    window.__PP_STOP_DEBUG__?.()?.reconnecting||window.__PP_SSE_PROGRESS_V1__?.state?.active||
    window.__ppFreshRestartPending||window.__ppStopRequestPending||typeof busy!=="undefined"&&busy)}
 catch{return true}
}
function save(order){
 const next=ppPriorityNormalize(order),c=context();
 if(!next||!c.project||locked())return false;
 // Persist only project metadata, never model, revision, or saved plans.
 // The existing account-scoped storage layer synchronizes this same key.
 try{
  c.project.optimizationPriorities=next;
  localStorage.setItem(projectKey,JSON.stringify(c.rows));
  runOrder=null;runProject=null;paint();return true;
 }catch{return false}
}
function currentRun(){
 const c=context();
 if(runProject===c.id&&runOrder)return runOrder.slice();
 return null;
}
function compare(a,b){
 const c=context();
 const order=currentRun()||ppPriorityNormalize(a?.optimization_priorities);
 return order&&c.project?.model?ppPriorityCompare(a,b,c.project.model,order):null;
}
function begin(){
 const c=context();runOrder=preferred();runProject=c.id;
 return runOrder.slice();
}
function move(from,to,after=false){
 if(locked()||from===to)return false;
 const order=preferred(),at=order.indexOf(from);
 if(at<0||!order.includes(to))return false;
 order.splice(at,1);order.splice(order.indexOf(to)+(after?1:0),0,from);
 return save(order);
}
function removeOldSelector(){
 const toolbar=document.querySelector("#planView .toolbar");
 if(!toolbar)return;
 const select=[...toolbar.querySelectorAll("select")].find(el=>{
  const vals=[...el.options].map(o=>o.value);
  return ["duration","wait","idle","cycles"].every(k=>vals.includes(k));
 });
 if(!select)return;
 let holder=select.closest(".pp-sdk-optimizer-setting");
 if(!holder||holder.querySelectorAll("select").length!==1)holder=select.parentElement;
 if(holder&&holder!==toolbar&&holder.querySelectorAll("select").length===1){
  holder.classList.add("pp-priority-old-objective");
  // Keep the existing transport's legacy control mounted but out of sight.
  select.value="duration";
  window.ppOptimizerObjective=()=>"duration";
  info.legacySelectorHidden=true;
 }
}
function cards(grid){
 return Object.fromEntries(Object.entries(ids).map(([k,id])=>[k,document.getElementById(id)?.closest(".kpi")]));
}
function paint(){
 const grid=mounted;
 if(!grid?.isConnected)return;
 const c=context(),disabled=locked(),order=disabled?(currentRun()||preferred()):preferred(),map=cards(grid);
 if(Object.values(map).some(el=>!el||el.parentElement!==grid))return;
 for(let i=0;i<order.length;i++){
  const key=order[i],card=map[key],handle=card.querySelector(".pp-priority-handle");
  if(grid.children[i]!==card)grid.insertBefore(card,grid.children[i]||null);
  card.dataset.ppPriorityKey=key;
  card.dataset.ppPriorityRank=String(i+1);
  if(handle){
   const number=handle.querySelector(".pp-priority-number");if(number.textContent!==String(i+1))number.textContent=String(i+1);
   handle.draggable=!disabled;handle.disabled=disabled;
   handle.setAttribute("aria-label",(locale()? "Приоритет ":"Priority ")+(i+1)+": "+labels[key][locale()]+(locale()?". Перетащите или используйте стрелки.":". Drag or use arrow keys."));
  }
 }
 grid.classList.toggle("pp-priorities-locked",disabled);
 if(notice){
  const instruction=locale()?(disabled?"Приоритеты зафиксированы на время расчёта":"Перетащите карточки: слева направо по приоритету"):(disabled?"Priorities locked during optimization":"Drag cards to set priority, left to right");
  if(notice.textContent!==instruction)notice.textContent=instruction;
 }
 scope=c.id;removeOldSelector();
}
function mount(){
 const grid=document.querySelector("#ppPlanOverview .pp-plan-kpi-grid");
 if(!grid||Object.values(cards(grid)).some(el=>!el||el.parentElement!==grid))return false;
 if(mounted===grid){paint();return true}
 mounted=grid;
 const map=cards(grid);
 for(const [key,card] of Object.entries(map)){
  card.dataset.ppPriorityKey=key;
  if(card.querySelector(".pp-priority-handle"))continue;
  const button=document.createElement("button");
  button.type="button";button.className="pp-priority-handle";
  button.innerHTML='<span class="pp-priority-number"></span><svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true"><circle cx="4" cy="3" r="1"/><circle cx="8" cy="3" r="1"/><circle cx="4" cy="7" r="1"/><circle cx="8" cy="7" r="1"/><circle cx="4" cy="11" r="1"/><circle cx="8" cy="11" r="1"/></svg>';
  card.append(button);
  button.addEventListener("dragstart",e=>{
   if(locked()){e.preventDefault();return}
   drag={key,id:context().id};e.dataTransfer.effectAllowed="move";
   e.dataTransfer.setData("text/plain",key);
   if(e.dataTransfer.setDragImage)e.dataTransfer.setDragImage(card,Math.min(card.clientWidth/2,80),20);
   card.classList.add("pp-priority-dragging");
  });
  button.addEventListener("dragend",()=>{drag=null;grid.querySelectorAll(".pp-priority-dragging,.pp-priority-target").forEach(el=>el.classList.remove("pp-priority-dragging","pp-priority-target"))});
  card.addEventListener("dragover",e=>{
   if(!drag||drag.id!==context().id||locked()||drag.key===key)return;
   e.preventDefault();e.dataTransfer.dropEffect="move";card.classList.add("pp-priority-target");
  });
  card.addEventListener("dragleave",e=>{if(!card.contains(e.relatedTarget))card.classList.remove("pp-priority-target")});
  card.addEventListener("drop",e=>{
   if(!drag||drag.id!==context().id||locked())return;
   e.preventDefault();const from=drag.key,rect=card.getBoundingClientRect();
   card.classList.remove("pp-priority-target");drag=null;move(from,key,e.clientX>rect.x+rect.width/2);
  });
  button.addEventListener("keydown",e=>{
   if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)||locked())return;
   e.preventDefault();const order=preferred(),i=order.indexOf(key),step=["ArrowLeft","ArrowUp"].includes(e.key)?-1:1;
   if(order[i+step]&&move(key,order[i+step],step>0))button.focus();
  });
 }
 notice=document.createElement("div");notice.className="pp-priority-instruction";notice.setAttribute("aria-live","polite");grid.before(notice);
 info.mounted=true;paint();
 return true;
}
const info=window.__PP_PRIORITY_ORDER_V1__={version:1,mounted:false,get:preferred,set:save,begin,compare,rank:(p)=>ppPriorityRank(p,context().project?.model,currentRun()||preferred()),locked,legacySelectorHidden:false};
function refresh(){if(!mount())return;paint()}
window.addEventListener("pp:optimizer-started",()=>{begin();paint()});
window.addEventListener("pp:candidate-metrics",event=>{
 const d=event.detail,order=ppPriorityNormalize(d?.optimization_priorities);
 if(d?.verified_best===true&&order&&locked()){
  runOrder=order;runProject=activeId();paint();
 }
});
for(const event of ["pp:optimizer-finished","pp:optimizer-stopped","pp:optimizer-reconnect-pending","pp:language-changed","storage","focus"])window.addEventListener(event,()=>queueMicrotask(refresh));
function install(){
 if(!mount()){
  observer=new MutationObserver(()=>{if(mount())observer.disconnect()});
  const view=document.getElementById("planView");
  if(view)observer.observe(view,{childList:true,subtree:true});
  setTimeout(()=>observer?.disconnect(),10000);
 }
 // Check the cheap active project ID, never scan or observe Gantt content.
 setInterval(()=>{if(activeId()!==scope||!mounted?.isConnected)refresh();else if(mounted.classList.contains("pp-priorities-locked")!==locked())paint()},600);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",install,{once:true});else install();
})();
