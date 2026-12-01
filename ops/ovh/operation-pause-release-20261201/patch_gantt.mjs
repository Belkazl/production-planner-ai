import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const [src,target]=process.argv.slice(2);
let text=readFileSync(src,"utf8");
const anchor='  if(op&&Number.isFinite(minutes)&&minutes>=0)item("Длительность",Math.round(minutes*100)/100+" мин",fields);';
assert.equal(text.split(anchor).length,2,"Gantt duration anchor");
text=text.replace(anchor,`
  if(kind==="operation"&&op&&Array.isArray(op.work_intervals)&&op.work_intervals.length>1){
   const ru=String(document.querySelector("#ppLanguageSelect")?.value||document.documentElement.lang||"en").toLowerCase().startsWith("ru");
   const tr=(r,e)=>ru?r:e;
   const mins=v=>String(Math.round(Number(v)*1000000)/1000000)+tr(" мин"," min");
   const add=(r,e,v)=>{item(tr(r,e),v,fields);const children=fields.children;children[children.length-2]?.setAttribute("translate","no");children[children.length-1]?.setAttribute("translate","no");};
   add("Календарная продолжительность","Calendar duration",mins(op.calendar_duration_min));
   add("Рабочая продолжительность","Working duration",mins(op.work_duration_min));
   add("Перерывы","Pause duration",mins(op.pause_duration_min));
   add("Рабочие интервалы","Working intervals",op.work_intervals.map(w=>clock(plan,w.start_min)+" — "+clock(plan,w.end_min)).join("; "));
  }else if(op&&Number.isFinite(minutes)&&minutes>=0)item("Длительность",Math.round(minutes*100)/100+" мин",fields);
`);
writeFileSync(target,text);
