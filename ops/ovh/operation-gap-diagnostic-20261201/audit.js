// Read-only inspection of the plan already loaded in the authenticated UI.
// No requests, persistence, or modification of plan/model.
function ppAuditOperationGap(plan,model,op) {
 const eps=1e-6;
 const num=x=>x===null||x===undefined||x===""?NaN:Number(x);
 const id=x=>String(x??"").trim();
 const valid=x=>Number.isFinite(num(x.start_min))&&Number.isFinite(num(x.end_min))&&num(x.end_min)>=num(x.start_min);
 const isSetup=x=>x.is_setup===true||String(x.phase||"").toLowerCase()==="setup"||String(x.type||"").toLowerCase()==="setup";
 const sameBatch=(a,b)=>id(a.order??a.order_id)===id(b.order??b.order_id)&&
  (a.batch_id!=null&&b.batch_id!=null?id(a.batch_id)===id(b.batch_id):a.batch!=null&&b.batch!=null&&id(a.batch)===id(b.batch));
 const ids=(r,kind)=>[...new Set([...(Array.isArray(r[kind+"_ids"])?r[kind+"_ids"]:[]),
  ...(r[kind+"_id"]!=null?[r[kind+"_id"]]:[]),
  ...(Array.isArray(r.resources)?r.resources.filter(x=>x.resource_type===kind).map(x=>x.id??x.resource_ref):[])].map(id).filter(Boolean))].sort();
 const key=r=>JSON.stringify([isSetup(r),id(r.order??r.order_id),id(r.batch_id??r.batch),id(r.operation_id??r.id),id(r.segment_index),num(r.start_min),num(r.end_min),ids(r,"equipment"),ids(r,"employee")]);
 const operationKey=op&&key(op);
 if(!plan||!op||!valid(op)||isSetup(op)||!Number.isFinite(num(op.sequence)))return null;
 const native=Array.isArray(plan.operations)?plan.operations.filter(Boolean):[];
 const generic=Array.isArray(plan.generic_operations)?plan.generic_operations.filter(Boolean):[];
 const choices=[native,generic].filter(list=>list.some(r=>key(r)===operationKey));
 if(!choices.length)return null;
 choices.sort((a,b)=>b.filter(r=>!isSetup(r)).length-a.filter(r=>!isSetup(r)).length||b.filter(isSetup).length-a.filter(isSetup).length);
 const rows=choices[0].filter(valid);
 const production=rows.filter(r=>!isSetup(r));
 const predecessors=production.filter(r=>sameBatch(r,op)&&(
  num(r.sequence)<num(op.sequence)-eps ||
  (id(r.operation_id)===id(op.operation_id)&&num(r.segment_index)<num(op.segment_index))));
 if(!predecessors.length)return null;
 const ready=Math.max(...predecessors.map(r=>num(r.end_min)));
 const start=num(op.start_min),duration=num(op.end_min)-start;
 if(!Number.isFinite(ready)||start-ready<=eps||duration<=eps)return null;
 const eq=ids(op,"equipment"),emp=ids(op,"employee");
 if(!eq.length&&!emp.length)return null;
 const all=new Map();
 for(const r of rows)all.set(key(r),r);
 // Detached setup rows may omit the is_setup flag; normalize a copy.
 for(const r of Array.isArray(plan.setup_operations)?plan.setup_operations:[]){
  if(r&&valid(r)){const row={...r,is_setup:true};all.set(key(row),row);}
 }
 const hits=(a,b)=>a.some(x=>b.includes(x));
 const shared=r=>hits(eq,ids(r,"equipment"))||hits(emp,ids(r,"employee"));
 const reservations=[...all.values()].filter(r=>key(r)!==operationKey&&shared(r)&&num(r.start_min)<start-eps&&num(r.end_min)>ready+eps);
 const windowsFrom=(spec,base)=>{
  if(!Array.isArray(spec)||!spec.length)return null;
  const minute=s=>{
   const m=String(s).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
   if(!m)return NaN;
   const h=Number(m[1]),n=Number(m[2]),sec=Number(m[3]||0);
   return h<=24&&n<60&&sec<60&&(h!==24||n===0&&sec===0)?h*60+n+sec/60:NaN;
  };
  const out=[];
  for(const w of spec){
   if(!Array.isArray(w)||w.length!==2)return null;
   const a=minute(w[0]),b=minute(w[1]);
   if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return null;
   out.push([a-base,b-base]);
  }
  return out.sort((a,b)=>a[0]-b[0]);
 };
 const intersect=(a,b)=>a.flatMap(x=>b.map(y=>[Math.max(x[0],y[0]),Math.min(x[1],y[1])]).filter(z=>z[1]-z[0]>eps));
 const subtract=(windows,a,b)=>windows.flatMap(([x,y])=>a>=y-eps||b<=x+eps?[[x,y]]:[[x,Math.min(a,y)],[Math.max(b,x),y]].filter(z=>z[1]-z[0]>eps));
 const civil=String(plan.start||model?.start||"").match(/T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?/);
 let base=civil?Number(civil[1])*60+Number(civil[2])+Number(civil[3]||0)/60+Number("0."+ (civil[4]||"0"))/60:NaN;
 const day=Math.floor((base+ready)/1440);
 const oneDay=Number.isFinite(base)&&Math.floor((base+start-eps)/1440)===day;
 // We only claim calendar availability when the complete relevant simple
 // daily calendar is known. Unsupported calendars remain explicitly unknown.
 let calendarKnown=!!model&&oneDay;
 if(oneDay)base-=day*1440;
 let windows=[[ready,start]], unknown=[];
 const employees=Array.isArray(model?.employees)?model.employees:[];
 const equipment=Array.isArray(model?.equipment)&&model.equipment.length?model.equipment:(Array.isArray(model?.autoclaves)?model.autoclaves:[]);
 for(const eid of emp){
  const employee=employees.find(e=>id(e.id)===eid);
  const shifts=employee&&model?.shifts;
  const spec=shifts&&typeof shifts==="object"?shifts[employee.shift]:null;
  const special=employee&&["calendar","work_schedule","schedule","availability","days_off","vacations","absences"].some(k=>employee[k]!=null);
  const spans=oneDay&&!special?windowsFrom(spec,base):null;
  if(spans)windows=intersect(windows,spans);
  else{calendarKnown=false;unknown.push(eid);}
 }
 for(const qid of eq){
  const machine=equipment.find(e=>id(e.id)===qid);
  const special=machine&&["calendar","work_schedule","schedule","shift","availability","maintenance","downtime"].some(k=>machine[k]!=null&&machine[k]!=="");
  if(!machine||special){calendarKnown=false;unknown.push(qid);}
 }
 // Preserve the actual machine sequence, including all earlier changeovers.
 // Do not suggest jumping ahead of a setup that establishes the next state.
 const machineBoundary=Math.max(ready,...[...all.values()].filter(r=>
  key(r)!==operationKey&&hits(eq,ids(r,"equipment"))&&num(r.end_min)<=start+eps).map(r=>num(r.end_min)));
 windows=intersect(windows,[[machineBoundary,start]]);
 for(const r of reservations)windows=subtract(windows,num(r.start_min),num(r.end_min));
 windows.sort((a,b)=>a[0]-b[0]);
 const largest=windows.reduce((best,w)=>w[1]-w[0]>best[1]-best[0]?w:best,[ready,ready]);
 const full=calendarKnown?windows.find(w=>w[1]-w[0]+eps>=duration)||null:null;
 return {ready,start,duration,wait:start-ready,calendarKnown,unknown,largest,full,machineBoundary,
  reservations:reservations.sort((a,b)=>num(a.start_min)-num(b.start_min)).map(r=>({setup:isSetup(r),order:id(r.order??r.order_id),operation:id(r.operation_id??r.id),start:num(r.start_min),end:num(r.end_min),resources:[...ids(r,"equipment"),...ids(r,"employee")]}))};
}
