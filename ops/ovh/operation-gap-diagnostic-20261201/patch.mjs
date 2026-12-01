import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const [src,target]=process.argv.slice(2);
let source=readFileSync(src,"utf8");
const diagnostic=readFileSync("ops/ovh/operation-gap-diagnostic-20261201/audit.js","utf8");
function once(a,b){assert.equal(source.split(a).length,2,"Unexpected Gantt details source");source=source.replace(a,()=>b);}
assert(!source.includes("function ppAuditOperationGap("),"Already installed");
once("function close(){",diagnostic+"\nfunction close(){");
once('hour:"2-digit",minute:"2-digit"', 'hour:"2-digit",minute:"2-digit",second:"2-digit",...(d.getMilliseconds()?{fractionalSecondDigits:3}:{})');
const anchor='  item("ID операции",first(op,["operation_id","id"]),fields);';
once(anchor,anchor+`
  if(kind==="operation"&&op&&plan){
   let activeModel=null;
   try{activeModel=typeof model!=="undefined"?model:null;}catch(_){}
   const audit=ppAuditOperationGap(plan,activeModel,op);
   if(audit){
    const ru=String(document.querySelector("#ppLanguageSelect")?.value||document.documentElement.lang||"en").toLowerCase().startsWith("ru");
    const tr=(r,e)=>ru?r:e;
    const precise=n=>String(Math.round(n*1000000)/1000000);
    const mins=n=>precise(n)+tr(" мин"," min");
    const add=(r,e,v)=>{item(tr(r,e),v,fields);const children=fields.children;children[children.length-2]?.setAttribute("translate","no");children[children.length-1]?.setAttribute("translate","no");};
    add("Готовность партии","Predecessor complete",clock(plan,audit.ready));
    add("Ожидание после готовности","Wait after predecessor",mins(audit.wait));
    const length=audit.largest[1]-audit.largest[0];
    add("Свободный интервал до старта","Free interval before start",length>0?clock(plan,audit.largest[0])+" — "+clock(plan,audit.largest[1])+" ("+mins(length)+")":tr("Нет свободного интервала","No free interval"));
    if(audit.reservations.length){
     const rows=audit.reservations.slice(0,4).map(r=>(r.setup?tr("Переналадка","Setup"):tr("Операция","Operation"))+" "+r.order+" / "+r.resources.join(", ")+" · "+clock(plan,r.start)+" — "+clock(plan,r.end));
     if(audit.reservations.length>4)rows.push("+"+(audit.reservations.length-4));
     add("Занятые ресурсы","Resource reservations",rows.join("; "));
    }
    const reason=!audit.calendarKnown?
      tr("Календарь не подтверждён: ","Calendar not verified: ")+(audit.unknown.join(", ")||tr("другая дата/сложный график","different date/complex schedule")):
      audit.full?tr("Полная операция помещается по видимым ресурсам. Остальные ограничения требуют проверки.","Whole operation fits the visible resource calendars. Other constraints still require validation."):
      length>0?tr("Непрерывное окно меньше длительности операции.","Contiguous window shorter than operation duration."):
      tr("Нет доступного окна с сохранением последовательности переналадок.","No available window preserving machine/setup sequence.");
    add("Проверка интервала","Interval check",reason);
   }
  }`);
writeFileSync(target,source);
console.log("GANTT_GAP_DIAGNOSTIC_PATCH_OK");
