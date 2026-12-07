;(function(){
"use strict";
if(window.__PP_MATERIAL_SHORTAGE_UI_V1__)return;
window.__PP_MATERIAL_SHORTAGE_UI_V1__=true;
let cachedPlan,cachedReport,cachedId,cachedLanguage,cachedStage,revision=null,revisionBar=null;
const el=(tag,cls,text)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(text!=null)a.textContent=text;return a};
const styles=el("style");styles.textContent=`
#ppMaterialShortageSummary,#ppMaterialPreflight{margin:8px 0 12px;color:#981b35}
#ppMaterialShortageSummary>summary,#ppMaterialPreflight>summary{cursor:pointer;background:#fff2f3;border:1px solid #f5cad1;border-radius:10px;padding:10px 14px;font-weight:650;font-size:13px}
#ppMaterialShortageSummary>ul{margin:8px 0 0;padding:0;display:grid;gap:6px;max-height:14rem;overflow:auto;list-style:none}
#ppMaterialShortageSummary li button{border:1px solid #e6d7da;background:var(--color-surface,#fff);color:#981b35;border-radius:8px;padding:6px 12px;text-align:left;cursor:pointer;width:100%}
.pp-material-delay{position:absolute;top:3px;height:7px;box-sizing:border-box;border:1px dashed #c9143c;border-radius:4px;background:#ffe5e9;pointer-events:none;z-index:3}
.pp-material-marker{position:absolute;top:0;min-width:20px;height:20px;padding:0 3px;border:1px solid #b91837;border-radius:7px;background:#fff1f4;color:#9e1230;line-height:18px;font-size:14px;cursor:pointer;z-index:4}
.pp-material-arrival{position:absolute;top:0;bottom:0;border-left:1px dashed #2864d7;z-index:2;pointer-events:none}
#ppMaterialShortageDialog{color:var(--color-text,#121826);background:var(--color-surface,#fff);border:1px solid #ebd3d8;border-radius:14px;max-width:min(440px,85vw);padding:20px 24px;box-shadow:0 14px 45px #1c162525;font:14px system-ui}
#ppMaterialShortageDialog::backdrop{background:#1b233533}
#ppMaterialShortageDialog h3{margin:0 0 12px;color:#a51936;font-size:18px}
#ppMaterialShortageDialog p{margin:8px 0}#ppMaterialShortageDialog button{margin-top:10px;border:1px solid #ddd;border-radius:8px;background:var(--color-surface,#fff);color:inherit;cursor:pointer;padding:7px 12px}
`;document.head.append(styles);
const isRU=()=>String(document.getElementById("ppLanguageSelect")?.value||document.documentElement.lang).startsWith("ru");
const t=(a,b)=>isRU()?b:a;
const count=(n,a,b)=> n+" "+t(a,b);
function clock(start,offset){
 const x=new Date(Date.parse(start||"")+offset*60000);
 return offset!=null&&Number.isFinite(+x)?new Intl.DateTimeFormat(isRU()?"ru":"en-GB",{dateStyle:"short",timeStyle:"short"}).format(x):"";
}
function info(r,entry){
 document.getElementById("ppMaterialShortageDialog")?.remove();
 const dialog=el("dialog");dialog.id="ppMaterialShortageDialog";dialog.setAttribute("aria-labelledby","ppMaterialShortageHeading");
 const heading=el("h3",null,t("Material shortage: ","Дефицит: ")+entry.name);heading.id="ppMaterialShortageHeading";dialog.append(heading);
 const amount=x=>x==null?"—":new Intl.NumberFormat(isRU()?"ru":"en-GB",{maximumFractionDigits:4}).format(x)+(entry.unit?" "+entry.unit:"");
 const line=(en,ru,v)=>dialog.append(el("p",null,t(en,ru)+": "+v));
 line("Order","Заказ",entry.order+(entry.batch?" · "+t("Batch ","Партия ")+entry.batch:""));
 if(entry.operation)line("Operation","Операция",entry.operation);
 if(entry.needed!=null||entry.available!=null){line("Required","Нужно",amount(entry.needed));line("Available","В наличии",amount(entry.available))}
 if(entry.missing!=null)line("Missing","Не хватает",amount(entry.missing));
 line("Delivery","Поставка",clock(r.start,entry.arrival)||t("No confirmed date","Нет подтверждённой даты"));
 if(entry.blocked)dialog.append(el("p",null,t("Blocked by material availability","Заблокировано из-за дефицита материала")));
 else line("Scheduled start (shifts and resources included)","Старт по плану (с учётом смен и ресурсов)",clock(r.start,entry.actual));
 if(entry.shipmentRisk)dialog.append(el("p",null,t("Shipment at risk","Срок отгрузки под угрозой")));
 const close=el("button",null,t("Close","Закрыть"));close.type="button";close.onclick=()=>dialog.close();
 dialog.append(close);dialog.addEventListener("close",()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
}
let preflightModel,preflightLang;
function preflight(pre){
 const existing=document.getElementById("ppMaterialPreflight");
 if(!pre?.project?.model){existing?.remove();preflightModel=null;return;}
 const m=pre.project.model,language=isRU(),view=document.getElementById("planView");
 if(!view||preflightModel===m&&preflightLang===language)return;
 preflightModel=m;preflightLang=language;existing?.remove();
 const shortages=window.__PP_MATERIAL_SHORTAGES_V1__.preflight(m);if(!shortages.length)return;
 const box=el("details");box.id="ppMaterialPreflight";
 box.append(el("summary",null,t("Current model: insufficient materials even with planned deliveries","В текущей модели не хватает материалов даже с учётом поставок")));
 const list=el("ul");box.append(list);
 const number=x=>new Intl.NumberFormat(language?"ru":"en-GB",{maximumFractionDigits:4}).format(x);
 for(const x of shortages)list.append(el("li",null,x.name+" · "+t("Required at least ","Нужно не менее ")+number(x.needed)+" "+x.unit+" · "+t("Stock + deliveries ","Остаток и поставки ")+number(x.available)+" "+x.unit+" · "+t("Missing at least ","Не хватает не менее ")+number(x.missing)+" "+x.unit+" · "+t("Orders: ","Заказы: ")+x.orders.join(", ")));
 const anchor=view.querySelector(".card.gantt-card");if(anchor)anchor.before(box);else view.prepend(box);
}
function update(selection,standalone){
 preflight(standalone);
 const api=window.__PP_MATERIAL_SHORTAGES_V1__,stage=document.getElementById("ppGanttToolV2");
 const prev=document.getElementById("ppMaterialShortageSummary");
 if(!selection||!api||!stage){prev?.remove();stage?.querySelectorAll(".pp-material-marker,.pp-material-delay,.pp-material-arrival").forEach(x=>x.remove());revision=null;revisionBar=null;return;}
 const {project,plan,id}=selection,lang=isRU();
 if(plan!==cachedPlan||id!==cachedId){cachedReport=api.audit(project,plan);cachedPlan=plan;cachedId=id;revision=null}
 const first=stage.hidden?null:stage.querySelector(".pg2-row"), firstBar=stage.hidden?null:stage.querySelector(".pg2-bar");
 if(stage!==cachedStage||lang!==cachedLanguage||first!==revision||firstBar!==revisionBar){
  cachedStage=stage;cachedLanguage=lang;revision=first;revisionBar=firstBar;
  prev?.remove();stage.querySelectorAll(".pp-material-marker,.pp-material-delay,.pp-material-arrival").forEach(x=>x.remove());
  document.getElementById("ppMaterialShortageDialog")?.close();
  const report=cachedReport,find=report.findings;
  if(!find.length)return;
  // Do not annotate a stale Gantt if the active account/project was switched.
  const real=stage.hidden?[]:Array.from(stage.querySelectorAll(".pg2-bar")).filter(x=>x.__ppOperation);
  const hits=new Map(find.map(x=>[x.key,[]]));const blocked=new Set(find.filter(x=>x.blocked).map(x=>x.order));
  const rendered=new Set(real.slice(0,20).map(x=>api.key(x.__ppOperation)));
  const matches=[...(plan.operations||[]),...(plan.generic_operations||[])].some(x=>rendered.has(api.key(x)));
  if(real.length&&!matches)return;
  for(const bar of real){const k=api.key(bar.__ppOperation);if(hits.has(k))hits.get(k).push(bar)}
  const materials=new Set(find.map(x=>x.material)),batches=new Set(find.filter(x=>x.batch&&!x.blocked).map(x=>JSON.stringify([x.order,x.batch]))),risk=new Set(find.filter(x=>x.shipmentRisk).map(x=>x.order));
  const details=el("details");details.id="ppMaterialShortageSummary";
  details.append(el("summary",null,t("Material shortages","Дефицит материалов")+": "+[count(materials.size,"materials","мат."),count(batches.size,"delayed batches","задерж. партий"),...(blocked.size?[count(blocked.size,"blocked orders","блок. заказов")]:[]),...(risk.size?[count(risk.size,"shipments at risk","отгрузок под угрозой")]:[])].join(" · ")));
  const list=el("ul");details.append(list);
  const alertLabel=x=>x.name+" · "+t("Order ","Заказ ")+x.order+(x.batch?" · "+t("Batch ","Партия ")+x.batch:"");
  for(const x of find){
   const li=el("li"),btn=el("button",null,alertLabel(x));btn.type="button";btn.onclick=()=>info(report,x);li.append(btn);list.append(li);
  }
  const done=new Set(),arrivals=new Set();
  for(const x of find){
   if(done.has(x.key)||x.blocked)continue;done.add(x.key);
   const related=find.filter(e=>e.key===x.key);
   for(const bar of hits.get(x.key)||[]){
    const lane=bar.closest(".pg2-lane"),start=parseFloat(bar.style.left),width=parseFloat(bar.style.width),span=Number(bar.__ppOperation.end_min)-x.actual;
    if(!lane||!Number.isFinite(start)||!Number.isFinite(width)||span<=0)continue;
    const px=width/span,left=Math.max(0,start-(x.actual-Math.min(...related.map(e=>e.ready)))*px);
    const delay=el("span","pp-material-delay");delay.setAttribute("aria-hidden","true");delay.style.left=left+"px";delay.style.width=Math.max(3,start-left)+"px";lane.append(delay);
    const marker=el("button","pp-material-marker","⚠");marker.type="button";marker.style.left=left+"px";marker.title=alertLabel(x);marker.setAttribute("aria-label",alertLabel(x));marker.onclick=e=>{e.stopPropagation();info(report,x)};lane.append(marker);
    const axis=stage.querySelector(".pg2-axis-track");
    if(axis)for(const e of related)if(!arrivals.has(e.arrival)){
     arrivals.add(e.arrival);const v=el("span","pp-material-arrival");v.title=t("Delivery","Поставка")+" "+clock(report.start,e.arrival);
     v.style.left=Math.max(0,start-(x.actual-e.arrival)*px)+"px";axis.append(v);
    }
   }
  }
  const scroll=document.getElementById("ganttScroll");if(scroll?.contains(stage))scroll.before(details);else stage.before(details);
 }
}
window.__PP_MATERIAL_SHORTAGE_UI_SYNC__=update;
})();
