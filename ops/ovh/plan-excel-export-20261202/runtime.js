;(function ppPlanExcelExport(){
"use strict";
if(window.__PP_PLAN_EXCEL_V1__)return;
// PP_PLAN_EXCEL_SHORTAGE_V3: snapshot-consistent shortages and native material entries.
const MIME="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const arr=v=>Array.isArray(v)?v:[];
const str=v=>v==null?"":String(v);
const num=v=>v==null||v===""||!Number.isFinite(Number(v))?null:Number(v);
const value=(...a)=>a.find(x=>x!=null&&x!=="");
const ru=()=>String(document.getElementById("ppLanguageSelect")?.value||window.__PP_LANGUAGE__?.current||document.documentElement.lang||"en").toLowerCase().startsWith("ru");
const label=(en,rr)=>ru()?rr:en;
const startOf=(p,m)=>value(p.start,p.start_at,p.planning_start,m.start);
const orderId=o=>str(value(o.order,o.order_id,str(o.batch_id).split(".")[0])).replace(/^__ppb__(.+?)__\d+$/,"$1");
const batchId=o=>str(value(o.batch_id,o.batch,o.batch_index));
const isSetup=o=>o.is_setup===true||/setup|changeover|переналад/i.test(str(value(o.phase,o.operation_name,o.name)));
const isBreak=o=>o.is_break===true||/^(break|pause|перерыв)$/i.test(str(value(o.phase,o.operation_name,o.name)));
const operations=p=>{
 const a=arr(p.operations),b=arr(p.generic_operations);
 return (a.some(o=>o&&o.is_setup===true)?a:(b.length?b:a)).filter(o=>o&&typeof o==="object");
};
const dateCell=(v,offset=0)=>{
 if(v==null||v===""||offset==null)return null;
 const d=new Date(v),t=Number(offset);
 if(!Number.isFinite(d.getTime())||!Number.isFinite(t))return null;
 const x=new Date(d.getTime()+t*60000);
 // Excel stores local calendar values, without a timezone. Match the Gantt clock.
 const day=Date.UTC(x.getFullYear(),x.getMonth(),x.getDate(),x.getHours(),x.getMinutes(),x.getSeconds(),x.getMilliseconds())/86400000+25569;
 return Number.isFinite(day)?{date:day}:null;
};
const ids=(o,kind)=>{
 const direct=arr(o[kind==="employee"?"employee_ids":"equipment_ids"]);
 const single=o[kind==="employee"?"employee_id":"equipment_id"];
 const res=arr(o.resources).filter(r=>r?.resource_type===kind).map(r=>value(r.id,r.resource_ref,r.name));
 return [...new Set((direct.length?direct:single!=null?[single]:res).map(str).filter(Boolean))];
};
function workbookData(project,plan,language){
 const t=(en,rr)=>language==="ru"?rr:en;
 const p=plan, snapshot=p.model_snapshot??p.input_model??project.model_snapshot??null;
 const shortageAPI=window.__PP_MATERIAL_SHORTAGES_V1__;
 const m=shortageAPI.modelOf(project,p),ops=operations(p),start=startOf(p,m);
 const eq=arr(m.equipment).length?arr(m.equipment):arr(m.autoclaves);
 const em=arr(m.employees),orders=arr(m.orders),materials=arr(m.materials).length?arr(m.materials):m.material?[m.material]:[];
 const proc=arr(m.technical_processes);
 const by=(xs,id)=>xs.find(x=>str(x.id??x.__ppid??x.name)===str(id)||str(x.name)===str(id));
 const resourceName=(xs,id)=>str(by(xs,id)?.name||id);
 const type=o=>isSetup(o)?t("Changeover","Переналадка"):isBreak(o)?t("Break","Перерыв"):t("Operation","Операция");
 const begin=o=>num(o.start_min),end=o=>num(o.end_min);
 const elapsed=o=>begin(o)!=null&&end(o)!=null?end(o)-begin(o):null;
 const clock=(o,k)=>dateCell(start,k==="start"?begin(o):end(o));
 const unit=o=>str(value(o.unit,by(orders,orderId(o))?.unit,m.quantity_unit));
 const opName=o=>str(value(o.operation_name,o.name,o.operation_id));
 const sorted=ops.map((o,i)=>({o,n:i+1})).sort((a,b)=>(begin(a.o)??Infinity)-(begin(b.o)??Infinity)||a.n-b.n);
 const blocked=arr(p.blocked_orders);
 const sheets=[];
 const add=(name,headers,rows,widths)=>sheets.push({name,headers,rows,widths});
 const finish=value(p.finish,p.end_at);
 const dueOf=o=>value(o.ship_by,o.shipment_at,o.shipping_at,o.due_at,o.due_date,o.deadline,o.delivery_at);
 const deadlineRows=new Map(arr(p.order_deadlines).map(r=>[str(value(r.order_id,r.order)),r]));
 const deadlineFor=o=>{
  const stored=deadlineRows.get(str(o.id)),due=dueOf(o);
  if(!due&&!stored)return null;
  const at=due?dateCell(due):dateCell(start,num(stored?.deadline_min));
  const rows=ops.filter(x=>orderId(x)===str(o.id)&&!isSetup(x)&&!isBreak(x));
  const completion=stored?num(stored.completion_min):null;
  // A partial/blocked order cannot be declared on time merely because its
  // last scheduled operation happened before the due date.
  const dueOffset=at&&dateCell(start)?(at.date-dateCell(start).date)*1440:null;
  const late=stored&&stored.status==="on_time"?0:stored&&stored.status==="late"?num(stored.late_minutes):null;
  const status=stored?.status==="on_time"?t("On time","Вовремя"):stored?.status==="late"?t("Late","Просрочен"):stored?.status==="not_planned"?t("Not planned","Не запланирован"):t("Not verified","Не проверено");
  return {at,completion,late,status,verified:!!stored&&["on_time","late","not_planned"].includes(stored.status)};
 };
 const metricRows=[
  [t("Project","Проект"),str(project.name||project.id),""],
  [t("Planning start","Начало планирования"),dateCell(start),""],
  [t("Planning finish","Окончание планирования"),finish?dateCell(finish):dateCell(start,num(p.duration_minutes)),""],
  [t("Total duration","Общая длительность"),num(p.duration_minutes),t("min","мин")],
  [t("Cycles / batches","Циклы / партии"),num(p.batch_count),""],
  [t("Employee waiting","Ожидание сотрудников"),num(p.operator_wait_minutes),t("min","мин")],
  [t("Equipment idle time","Простой оборудования"),num(p.machine_idle_minutes),t("min","мин")],
  [t("Operations in export","Операции в выгрузке"),ops.length,""],
  [t("Changeovers","Переналадки"),ops.filter(isSetup).length,""],
  [t("Orders in model","Заказы в модели"),orders.length,""],
  [t("Blocked orders","Заблокированные заказы"),blocked.length,""],
  [t("Equipment in model","Оборудование в модели"),eq.length,""],
  [t("Employees in model","Сотрудники в модели"),em.length,""],
  [t("Optimization run","Запуск оптимизации"),num(p.optimization_run),""],
  [t("Total generations","Всего поколений"),num(p.total_generations),""],
  [t("Exported at","Дата выгрузки"),dateCell(new Date()),""],
  [t("Timing convention","Правило времени"),t("Start/end match the Gantt. Elapsed duration includes any pauses inside an interval; processing time is shown only when supplied by the plan.","Начало и конец соответствуют Ганту. Длительность интервала включает перерывы внутри него; время обработки указано только при наличии в плане."),""],
  [t("Scope","Источник данных"),t("Last accepted result of this project. Missing values are left blank. Material quantities are recorded in the supplied units; no unverified stock balance is calculated.","Последний принятый результат этого проекта. Отсутствующие данные оставлены пустыми. Материалы указаны в исходных единицах; непроверенный остаток не рассчитывается."),""]
 ];
 add(t("Summary","Сводка"),[t("Indicator","Показатель"),t("Value","Значение"),t("Unit","Ед.")],metricRows,[34,88,16]);
 const headers=[t("Row","Строка"),t("Order","Заказ"),t("Batch","Партия"),t("Operation ID","ID операции"),t("Operation","Операция"),t("Type","Тип"),t("Start","Начало"),t("Finish","Окончание"),t("Start offset, min","От начала, мин"),t("Finish offset, min","Конец, мин от начала"),t("Elapsed, min","Длительность, мин"),t("Processing, min","Обработка, мин"),t("Equipment","Оборудование"),t("Employees","Сотрудники"),t("Batch quantity","Объём партии"),t("Unit","Ед.")];
 const operationRow=({o,n})=>[n,orderId(o),batchId(o),str(o.operation_id),opName(o),type(o),clock(o,"start"),clock(o,"end"),begin(o),end(o),elapsed(o),num(value(o.work_duration_min,o.processing_minutes,o.processing_duration_min,o.work_minutes,o.working_duration_min)),ids(o,"equipment").map(x=>resourceName(eq,x)).join("; "),ids(o,"employee").map(x=>resourceName(em,x)).join("; "),num(value(o.batch_quantity,o.quantity,o.area)),unit(o)];
 add(t("Operations","Операции"),headers,sorted.map(operationRow),[10,16,16,19,32,18,23,23,19,20,20,20,36,36,18,12]);
 const resourceRows=(kind,items)=>sorted.flatMap(({o,n})=>ids(o,kind).map(id=>[id,resourceName(items,id),n,orderId(o),batchId(o),opName(o),type(o),clock(o,"start"),clock(o,"end"),begin(o),end(o),elapsed(o)]));
 const resourceHeaders=[t("Resource ID","ID ресурса"),t("Resource","Ресурс"),t("Operation row","Строка операции"),t("Order","Заказ"),t("Batch","Партия"),t("Operation","Операция"),t("Type","Тип"),t("Start","Начало"),t("Finish","Окончание"),t("Start offset, min","От начала, мин"),t("Finish offset, min","Конец, мин от начала"),t("Elapsed, min","Длительность, мин")];
 add(t("Equipment","Оборудование"),resourceHeaders,resourceRows("equipment",eq),[19,34,18,16,16,30,18,23,23,19,20,20]);
 add(t("Employees","Сотрудники"),resourceHeaders,resourceRows("employee",em),[19,34,18,16,16,30,18,23,23,19,20,20]);
 // Totals use interval unions per resource, not a naive sum of overlapping assignments.
 const covered=intervals=>{
  const a=intervals.filter(x=>x[0]!=null&&x[1]!=null&&x[1]>=x[0]).sort((x,y)=>x[0]-y[0]);
  let sum=0,left=null,right=null;
  for(const [a0,b0] of a){if(left==null){left=a0;right=b0}else if(a0<=right)right=Math.max(right,b0);else{sum+=right-left;left=a0;right=b0}}
  return left==null?0:sum+right-left;
 };
 const totals=[];
 for(const [kind,items] of [["equipment",eq],["employee",em]]){
  const known=new Map(items.map(x=>[str(value(x.id,x.__ppid,x.name)),x]));
  for(const {o} of sorted)for(const id of ids(o,kind))if(!by(items,id)&&!known.has(id))known.set(id,{id,name:id});
  for(const [id,r] of known){
   const assigned=ops.filter(o=>ids(o,kind).includes(id)||ids(o,kind).includes(str(r.name)));
   const ranges=a=>a.map(o=>[begin(o),end(o)]);
   totals.push([t(kind==="equipment"?"Equipment":"Employee",kind==="equipment"?"Оборудование":"Сотрудник"),id,str(r.name||id),str(value(r.kind,r.role)),str(r.shift),assigned.length,covered(ranges(assigned)),covered(ranges(assigned.filter(isSetup))),covered(ranges(assigned.filter(isBreak)))]);
  }
 }
 add(t("Resource totals","Загрузка ресурсов"),[t("Resource type","Тип ресурса"),t("Resource ID","ID ресурса"),t("Resource","Ресурс"),t("Kind / role","Тип / роль"),t("Shift","Смена"),t("Assignments","Назначения"),t("Allocated elapsed, min","Интервалы занятости, мин"),t("Changeover, min","Переналадки, мин"),t("Explicit breaks, min","Отдельные перерывы, мин")],totals,[22,20,32,24,16,18,27,23,25]);
 const range=a=>{
  let first=null,last=null;
  for(const o of a){const s=begin(o),e=end(o);if(s!=null)first=first==null?s:Math.min(first,s);if(e!=null)last=last==null?e:Math.max(last,e)}
  return [first,last];
 };
 const orderRows=orders.map(o=>{
  const id=str(o.id),rows=ops.filter(x=>orderId(x)===id&&!isSetup(x)&&!isBreak(x));
  const [a,b]=range(rows),bs=new Set(rows.map(batchId).filter(Boolean));
  return [id,str(value(o.name,o.description)),num(value(o.quantity,o.area,o.volume)),str(value(o.unit,m.quantity_unit)),str(by(proc,o.technical_process_id)?.name||o.technical_process_id||""),bs.size||null,rows.length,dateCell(start,a),dateCell(start,b),deadlineFor(o)?.at??null,blocked.some(x=>orderId(x)===id)?t("Blocked","Заблокирован"):rows.length?t("Has scheduled operations","Есть операции в плане"):t("No scheduled operations","Нет операций в плане"),deadlineFor(o)?.status??"",deadlineFor(o)?.late??null];
 });
 add(t("Orders","Заказы"),[t("Order","Заказ"),t("Name","Название"),t("Quantity","Объём"),t("Unit","Ед."),t("Process","Техпроцесс"),t("Identified batches","Определённые партии"),t("Operations","Операции"),t("First operation","Первая операция"),t("Last operation","Последняя операция"),t("Shipment / due date","Отгрузка / срок"),t("Schedule status","Статус в плане"),t("Shipment status","Статус отгрузки"),t("Delay, min","Просрочка, мин")],orderRows,[17,32,17,12,30,21,15,23,23,23,30,25,20]);
 // The native material timeline uses actual operation resource quantities and
 // falls back to explicitly linked legacy batch consumption.
 const events=[],materialRows=[];
 const rel=at=>{const a=Date.parse(at||""),b=Date.parse(start||"");return Number.isFinite(a)&&Number.isFinite(b)?(a-b)/60000:null};
 for(const mat of materials){
  const id=str(value(mat.id,mat.name)),name=str(value(mat.name,id)),mu=str(mat.unit);
  const initial=num(value(mat.initial_stock,mat.initial_stock_kg,mat.stock,mat.stock_kg));
  if(initial!=null)events.push([id,name,t("Initial stock","Начальный остаток"),dateCell(start),"","","",initial,mu]);
  const deliveries=Array.isArray(mat.deliveries)?mat.deliveries:mat.delivery_at||mat.delivery_kg!=null?[{at:mat.delivery_at,quantity:mat.delivery_kg}]:[];
  for(const d of deliveries){
   const at=value(d.at,d.delivery_at,d.date);
   events.push([id,name,t("Delivery","Поставка"),dateCell(at),rel(at),"","",num(value(d.quantity,d.delivery_kg,d.amount)),str(value(d.unit,mu))]);
  }
  const consumed=[];
  for(const {o} of sorted)for(const r of shortageAPI.consumption(o)){
   if(![str(r.id),str(r.name)].some(x=>x&&[id,name].includes(x)))continue;
   consumed.push([id,name,t("Consumption","Расход"),clock(o,"start"),begin(o),orderId(o),batchId(o),num(r.quantity),str(value(r.unit,mu))]);
  }
  if(!consumed.length)for(const b of arr(p.batches)){
   const oid=orderId(b),o=by(orders,oid);
   if(str(o?.material_id)!==id&&!arr(mat.order_ids).map(str).includes(oid))continue;
   const q=num(value(b.quantity,b.area)),rate=num(mat.consumption_per_unit),amount=num(b.material_kg)??(q!=null&&rate!=null?q*rate:null);
   consumed.push([id,name,t("Consumption","Расход"),dateCell(start,num(b.start_min)),num(b.start_min),oid,batchId(b),amount,mu]);
  }
  events.push(...consumed);
  const sum=rows=>rows.length&&rows.every(r=>r[7]!=null&&r[8]===mu)?rows.reduce((s,r)=>s+r[7],0):null;
  materialRows.push([id,name,mu,initial,sum(events.filter(r=>r[0]===id&&r[2]===t("Delivery","Поставка"))),sum(consumed),consumed.length]);
 }
 add(t("Materials","Материалы"),[t("Material ID","ID материала"),t("Material","Материал"),t("Unit","Ед."),t("Initial stock","Начальный остаток"),t("Recorded deliveries","Поставки по данным модели"),t("Recorded consumption","Расход по плану"),t("Consumption events","События расхода")],materialRows,[20,35,12,20,27,25,23]);
 events.sort((a,b)=>a[0].localeCompare(b[0])||((a[3]?.date??-Infinity)-(b[3]?.date??-Infinity)));
 add(t("Material events","Движение материалов"),[t("Material ID","ID материала"),t("Material","Материал"),t("Event","Событие"),t("Date and time","Дата и время"),t("Offset, min","От начала, мин"),t("Order","Заказ"),t("Batch","Партия"),t("Quantity","Количество"),t("Unit","Ед.")],events,[20,34,24,23,20,16,16,19,12]);
 // Export the exact model available to the export, including all nested
 // parameters, calendars, BOM and setup rules. 8k chunks avoid Excel cell truncation.
 // A saved model snapshot is authoritative; otherwise identify the current
 // project model explicitly instead of pretending it is a historical snapshot.
 const modelJson=JSON.stringify(snapshot??m,null,2);
 const chunks=[];
 for(let i=0;i<modelJson.length;){let end=Math.min(i+8000,modelJson.length);if(end<modelJson.length&&/[\uD800-\uDBFF]/.test(modelJson[end-1]))end--;chunks.push([chunks.length+1,modelJson.slice(i,end)]);i=end;}
 add(t("Input model","Входная модель"),[t("Part","Часть"),t("JSON (ordered parts)","JSON (части по порядку)")],chunks,[12,115]);
 metricRows.push([t("Input model source","Источник входной модели"),snapshot?t("Saved model snapshot","Сохранённый снимок модели"):t("Current project model at export; historical snapshot not guaranteed","Текущая модель проекта при выгрузке; исторический снимок не гарантирован"),""]);
 for(const [code,en,rr] of [["on_time","Dated orders on time","Заказы со сроком — вовремя"],["late","Dated orders late","Заказы со сроком — просрочены"],["not_planned","Dated orders not planned","Заказы со сроком — не запланированы"]]){
  metricRows.push([t(en,rr),deadlineRows.size?[...deadlineRows.values()].filter(r=>r.status===code).length:null,""]);
 }
 const report=shortageAPI.audit(project,p),flags=report.findings;
 add(t("Material shortages","Дефицит материалов"),
  [t("Order","Заказ"),t("Batch","Партия"),t("Operation","Операция"),t("Material","Материал"),t("Required","Нужно"),t("Available","В наличии"),t("Missing","Не хватает"),t("Unit","Ед."),t("Readiness","Готовность партии"),t("Delivery","Поставка"),t("Scheduled start","Старт по плану"),t("Status","Статус"),t("Shipment at risk","Отгрузка под угрозой")],
  flags.map(x=>[x.order,x.batch,x.operation,x.name,x.needed,x.available,x.missing,x.unit,dateCell(report.start,x.ready),dateCell(report.start,x.arrival),dateCell(report.start,x.actual),x.blocked?(x.arrival==null?t("Blocked — no confirmed delivery date","Заблокировано — нет подтверждённой даты поставки"):t("Blocked","Заблокировано")):t("Shortage before delivery","Дефицит до поставки"),x.shipmentRisk?t("Yes","Да"):""]),
  [16,18,28,30,15,16,16,12,23,23,23,46,24]);
 metricRows.push([t("Confirmed shortage events","Подтверждённые случаи дефицита"),flags.length,""]);
 const intervals=sorted.flatMap(({o,n})=>arr(o.work_intervals).map((w,i)=>[n,orderId(o),batchId(o),str(o.operation_id),i+1,num(w.start_min),num(w.end_min),dateCell(start,num(w.start_min)),dateCell(start,num(w.end_min))]));
 add(t("Work intervals","Рабочие интервалы"),[t("Operation row","Строка операции"),t("Order","Заказ"),t("Batch","Партия"),t("Operation ID","ID операции"),t("Interval","Интервал"),t("Start offset, min","Начало, мин"),t("Finish offset, min","Конец, мин"),t("Start","Начало"),t("Finish","Окончание")],intervals,[18,18,18,22,12,20,20,23,23]);
 if(blocked.length)add(t("Blocked orders","Заблокированные заказы"),[t("Order","Заказ"),t("Reason","Причина"),t("Materials","Материалы"),t("Details","Подробности")],blocked.map(o=>[orderId(o),str(value(o.reason,o.error,o.status)),arr(o.materials).map(x=>str(value(x.name,x.id,x.material_id))).join("; "),JSON.stringify(o)]),[18,32,40,65]);
 return sheets;
}
// Minimal, standards-compliant Office Open XML package. Stored ZIP entries
// avoid network/CDN dependencies and retain numeric and date cell types.
const encoder=new TextEncoder();
const xml=s=>str(s).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,"").slice(0,32767).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
const mainNS="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relNS="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkgNS="http://schemas.openxmlformats.org/package/2006/relationships";
const prolog='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function colName(n){let out="";for(n++;n>0;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;return out}
function cell(v,ref,header=false,wrap=false){
 if(v==null||v==="")return '<c r="'+ref+'"/>';
 if(typeof v==="object"&&Number.isFinite(v.date))return '<c r="'+ref+'" s="3"><v>'+v.date+'</v></c>';
 if(typeof v==="number"&&Number.isFinite(v))return '<c r="'+ref+'" s="2"><v>'+v+'</v></c>';
 return '<c r="'+ref+'" t="inlineStr" s="'+(header?1:wrap?4:0)+'"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
}
function worksheet(s,index){
 const rows=[s.headers,...s.rows],last=colName(s.headers.length-1)+rows.length;
 if(rows.length>1048576)throw Error(label("The export exceeds the Excel row limit.","Выгрузка превышает ограничение Excel по количеству строк."));
 const cols=s.widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("");
 const data=rows.map((r,i)=>{
  const cells=r.map((v,j)=>cell(v,colName(j)+(i+1),i===0,index===0&&j===1)).join("");
  return '<row r="'+(i+1)+'"'+(i===0?' ht="26" customHeight="1"':index===0&&typeof r[1]==="string"&&r[1].length>105?' ht="45" customHeight="1"':"")+'>'+cells+'</row>';
 }).join("");
 return prolog+'<worksheet xmlns="'+mainNS+'"><dimension ref="A1:'+last+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>'+cols+'</cols><sheetData>'+data+'</sheetData>'+(index===0?"":'<autoFilter ref="A1:'+last+'"/>')+'</worksheet>';
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function zip(files){
 const parts=[],central=[];let off=0,cdSize=0;
 const u16=(v,i,x)=>v.setUint16(i,x,true),u32=(v,i,x)=>v.setUint32(i,x,true);
 for(const [name,content] of files){
  const n=encoder.encode(name),b=encoder.encode(content),crc=crc32(b);
  if(off+b.length+30+n.length>0xffffffff)throw Error("Excel file is too large");
  const h=new Uint8Array(30),v=new DataView(h.buffer);
  u32(v,0,0x04034b50);u16(v,4,20);u16(v,6,0x800);u16(v,12,0x21);
  u32(v,14,crc);u32(v,18,b.length);u32(v,22,b.length);u16(v,26,n.length);
  parts.push(h,n,b);
  const c=new Uint8Array(46),w=new DataView(c.buffer);
  u32(w,0,0x02014b50);u16(w,4,20);u16(w,6,20);u16(w,8,0x800);u16(w,14,0x21);
  u32(w,16,crc);u32(w,20,b.length);u32(w,24,b.length);u16(w,28,n.length);u32(w,42,off);
  central.push(c,n);cdSize+=c.length+n.length;off+=h.length+n.length+b.length;
 }
 const e=new Uint8Array(22),d=new DataView(e.buffer);
 u32(d,0,0x06054b50);u16(d,8,files.length);u16(d,10,files.length);u32(d,12,cdSize);u32(d,16,off);
 return new Blob([...parts,...central,e],{type:MIME});
}
function build(project,plan,language){
 const sheets=workbookData(project,plan,language);
 const types=prolog+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>';
 const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="'+relNS+'/'+type+'" Target="'+target+'"/>';
 const rels=rows=>prolog+'<Relationships xmlns="'+pkgNS+'">'+rows.join("")+'</Relationships>';
 const wb=prolog+'<workbook xmlns="'+mainNS+'" xmlns:r="'+relNS+'"><bookViews><workbookView/></bookViews><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>';
 const styles=prolog+'<styleSheet xmlns="'+mainNS+'"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/><numFmt numFmtId="165" formatCode="#,##0.00##"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/><color rgb="FF202020"/></font><font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF252525"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
 return zip([["[Content_Types].xml",types],["_rels/.rels",rels([rel("rId1","officeDocument","xl/workbook.xml")])],["xl/workbook.xml",wb],["xl/_rels/workbook.xml.rels",rels([...sheets.map((_,i)=>rel("rId"+(i+1),"worksheet","worksheets/sheet"+(i+1)+".xml")),rel("rId"+(sheets.length+1),"styles","styles.xml")])],["xl/styles.xml",styles],...sheets.map((s,i)=>["xl/worksheets/sheet"+(i+1)+".xml",worksheet(s,i)])]);
}
let cacheRaw=null,cacheRows=[],button=null,working=false;
function projectSelection(){
 try{
  const id=localStorage.getItem("prodplan.project.active.v2");
  if(!id)return null;
  const raw=localStorage.getItem("prodplan.projects.v2")||"[]";
  if(raw!==cacheRaw){cacheRows=arr(JSON.parse(raw));cacheRaw=raw}
  const project=cacheRows.find(x=>str(x.id)===id);
  return project?{project,id}:null;
 }catch(_){return null}
}
function selection(){
 try{
  const {project,id}=projectSelection()||{},plan=project?.lastPlan;
  if(!project||!plan||plan.valid===false||plan.ok===false||plan.partial===true||!operations(plan).length)return null;
  const status=window.__PP_STOP_DEBUG__?.();
  if(status?.running||status?.reconnecting||window.__ppOptimizationInFlight===true||window.__ppFreshRestartPending===true||window.__PP_FRESH_RESET_TRANSPORT_V1__?.().resetting===true)return null;
  if(window.__ppFreshRestartMode===true&&str(window.__ppFreshRestartProject)===id&&!window.__ppFreshReferencePlan)return null;
  // Active project persistence is authoritative. Never export a global plan
  // left behind by a different project or an unaccepted intermediate preview.
  return {project,plan,id};
 }catch(_){return null}
}
function setButtonText(b,text){const inner=b.querySelector(".pp-sdk-ButtonInner")||b;if(inner.textContent!==text)inner.textContent=text}
function sync(){
 const view=document.getElementById("planView"),anchor=document.getElementById("ppOptimizerStartOver");
 if(!view||!anchor||!view.contains(anchor))return;
 if(!button?.isConnected){
  button=document.createElement("button");button.id="ppExportPlanExcel";button.type="button";
  button.setAttribute("translate","no");
  button.addEventListener("click",download);
  anchor.insertAdjacentElement("beforebegin",button);
 }
 // Reuse the adjacent outline button's exact SDK classes/size and tokens.
 const classes=[...anchor.classList].filter(x=>/^pp-sdk-/.test(x)&&!/running|disabled|selected|active/i.test(x));
 const cls=[...classes,"pp-excel-export"].join(" ");
 if(button.className!==cls)button.className=cls;
 for(const key of ["size","variant","color","pill"]){
  const attr="data-"+key,v=anchor.getAttribute(attr);
  if(v!=null&&button.getAttribute(attr)!==v)button.setAttribute(attr,v);
 }
 if(!button.querySelector(".pp-sdk-ButtonInner")&&anchor.querySelector(".pp-sdk-ButtonInner")){
  const inner=document.createElement("span");inner.className="pp-sdk-ButtonInner";button.replaceChildren(inner);
 }
 const accepted=selection();
 try{window.__PP_MATERIAL_SHORTAGE_UI_SYNC__?.(accepted,accepted?null:projectSelection())}catch(e){console.warn("PP_MATERIAL_SHORTAGE_UI",e)}
 const available=!!accepted&&!working;
 if(button.disabled===available)button.disabled=!available;
 button.toggleAttribute("data-disabled",!available);
 const title=working?label("Exporting…","Выгрузка…"):label("Export to Excel","Экспорт в Excel");
 setButtonText(button,title);
 button.setAttribute("aria-label",title);
 button.title=available?label("Download the current accepted plan as an Excel workbook.","Скачать текущий принятый план в формате Excel."):label("Complete or open a valid plan before exporting.","Завершите расчёт или откройте корректный план для выгрузки.");
}
function download(){
 const data=selection();if(!data||working)return;
 working=true;sync();
 try{
  const blob=build(data.project,data.plan,ru()?"ru":"en");
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  const name=str(data.project.name||"LiftOrbit").replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_").trim().slice(0,90)||"LiftOrbit";
  const date=new Date(),day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
  a.href=url;a.download=name+" - "+label("Production plan","План производства")+" - "+day+".xlsx";
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }catch(e){const validator=document.getElementById("validator");if(validator)validator.textContent=label("Excel export failed: ","Ошибка экспорта Excel: ")+str(e?.message||e);console.error("PP_PLAN_EXCEL_EXPORT",e)}
 finally{working=false;sync()}
}
const style=document.createElement("style");style.id="ppPlanExcelStyle";
style.textContent="#planView #ppExportPlanExcel{flex:0 0 auto;white-space:nowrap;box-sizing:border-box;font-family:var(--font-sans,system-ui,sans-serif);height:var(--control-size-xl,40px);min-height:var(--control-size-xl,40px);border-radius:9999px}#planView #ppExportPlanExcel:not(.pp-sdk-Button){display:inline-flex;align-items:center;justify-content:center;padding:0 16px;font-size:13px;font-weight:500;line-height:20px;border:1px solid var(--color-border,#d9d9d9);background:var(--color-surface,#fff);color:var(--color-text,#0d0d0d)}#planView #ppExportPlanExcel:not(.pp-sdk-Button):hover:not(:disabled){background:var(--color-background-primary-ghost-hover,#eaeaea)}#planView #ppExportPlanExcel:disabled{opacity:.5;cursor:not-allowed}";
(document.head||document.documentElement).append(style);
window.__PP_PLAN_EXCEL_V1__={version:1,build,workbookData,sync,available:()=>!!selection()};
function mount(){sync();setInterval(sync,650);window.addEventListener("storage",sync);window.addEventListener("pp:fresh-gantt-cleared",sync);window.addEventListener("pp:optimizer-started",sync);document.addEventListener("change",e=>{if(e.target?.id==="ppLanguageSelect")sync()})}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();
