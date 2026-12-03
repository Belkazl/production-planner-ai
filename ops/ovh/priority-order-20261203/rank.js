/* PP_LEXICOGRAPHIC_RANK_V1. Smaller rank always wins. No weights. */
function ppPriorityNormalize(order){
 const keys=["deadlines","duration","cycles","wait","idle"];
 return Array.isArray(order)&&order.length===keys.length&&
  new Set(order).size===keys.length&&order.every(k=>keys.includes(k))?order.slice():null;
}
function ppPriorityRank(plan,model,order){
 const keys={duration:"duration_minutes",cycles:"batch_count",wait:"operator_wait_minutes",idle:"machine_idle_minutes"};
 if(!ppPriorityNormalize(order)||!plan||plan.valid===false||plan.partial===true)return null;
 const due=(model?.orders||[]).filter(o=>typeof o.ship_by==="string"&&o.ship_by.trim());
 const parse=v=>{
  if(typeof v!=="string")return NaN;
  // Planning dates are wall-clock times. Match Python's naive ISO start.
  const s=v.trim().replace(" ","T").replace(/(?:Z|[+-]\d\d:\d\d)$/i,"");
  return Date.parse(s+(s.length===10?"T00:00:00Z":"Z"));
 };
 const start=parse(model?.start||plan.start);
 const ends=new Map();
 if(due.length){
  if(!Number.isFinite(start)||!Array.isArray(plan.operations))return null;
  const ids=new Set(due.map(o=>String(o.id)));
  for(const op of plan.operations){
   if(op.is_setup||String(op.phase||op.type||"").toLowerCase()==="setup")continue;
   const id=String(op.order??op.order_id);
   if(!ids.has(id))continue;
   const end=op.end_min;if(typeof end!=="number"||!Number.isFinite(end)||end<0)return null;
   ends.set(id,Math.max(ends.get(id)??0,end));
  }
 }
 let late=0;
 for(const o of due){
  const limit=parse(o.ship_by),end=ends.get(String(o.id));
  if(!Number.isFinite(limit)||end===undefined)return null;
  if(end-(limit-start)/60000>1e-7)late++;
 }
 const result=[];
 for(const criterion of order){
  if(criterion==="deadlines"){result.push(late);continue}
  let v=plan[keys[criterion]];
  if(criterion==="cycles"&&v==null&&Array.isArray(plan.batches))v=plan.batches.length;
  if(typeof v!=="number"||!Number.isFinite(v)||v<0)return null;
  if(criterion==="cycles"){if(!Number.isSafeInteger(v))return null;result.push(v)}
  else{const n=Math.floor(v*100+0.5);if(!Number.isSafeInteger(n))return null;result.push(n)}
 }
 return result;
}
function ppPriorityCompare(candidate,prior,model,order){
 const a=ppPriorityRank(candidate,model,order),b=ppPriorityRank(prior,model,order);
 if(!a)return b?1:0;
 if(!b)return -1;
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i]?-1:1;
 return 0;
}
