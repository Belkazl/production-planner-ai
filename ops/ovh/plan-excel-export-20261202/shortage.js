;(function(){
"use strict";
if(window.__PP_MATERIAL_SHORTAGES_V1__)return;
const arr=x=>Array.isArray(x)?x:[],str=x=>x==null?"":String(x),n=x=>x==null||x===""||!Number.isFinite(Number(x))?null:Number(x),eps=1e-6;
const order=x=>str(x.order??x.order_id??str(x.batch_id).split(".")[0]).replace(/^__ppb__(.+?)__\d+$/,"$1");
const batch=x=>str(x.batch_id??x.batch), opId=x=>str(x.operation_id??x.operation_name??x.name);
const key=x=>JSON.stringify([order(x),batch(x),opId(x),n(x.start_min)]);
const rows=p=>{const a=arr(p.operations),b=arr(p.generic_operations);return a.some(x=>x?.is_setup===true)||!b.length?a:b};
const isWork=x=>x&&!x.is_setup&&!x.is_break&&!/^(setup|break|pause)$/i.test(str(x.phase));
const modelOf=(project,p)=>p.model_snapshot??p.input_model??project.model_snapshot??project.model??{};
function consumption(op){
 // Canonical quantities take precedence per material, including zero.
 const native=arr(op.materials),legacy=arr(op.resources).filter(x=>x?.resource_type==="material");
 const getId=x=>str(x?.id??x?.material_id??x?.resource_ref??x?.name);
 const canonical=new Set(native.filter(x=>n(x?.quantity)!=null).map(getId));
 return [...native,...legacy.filter(x=>!canonical.has(getId(x)))].filter(x=>getId(x)&&n(x?.quantity)!=null&&n(x.quantity)>=0).map(x=>({id:getId(x),name:x.name,quantity:n(x.quantity),unit:x.unit}));
}
function audit(project,p){
 const m=modelOf(project,p),start=p.start??p.start_at??p.planning_start??m.start,zero=Date.parse(start||"");
 const data=new Map(), byBatch=new Map(),due=new Map(arr(p.order_deadlines).map(x=>[order(x),x]));
 for(const mat of arr(m.materials)){
  const id=str(mat.id??mat.name),initial=n(mat.initial_stock??mat.initial_stock_kg??mat.stock??mat.stock_kg);
  if(!id||initial==null||!Number.isFinite(zero))continue;
  const raw=arr(mat.deliveries);
  const supply=raw.map(x=>({at:(Date.parse(x.at??x.delivery_at??x.date??"")-zero)/60000,q:n(x.quantity??x.delivery_kg??x.amount)}));
  if(supply.some(x=>!Number.isFinite(x.at)||x.q==null||x.q<0))continue;
  supply.sort((a,b)=>a.at-b.at); data.set(id,{id,name:str(mat.name??id),unit:str(mat.unit),initial,supply,usage:[]});
 }
 for(const x of rows(p).filter(isWork)){
  const a=n(x.start_min),b=n(x.end_min);
  if(a==null||b==null||a>b)continue;
  const bid=JSON.stringify([order(x),batch(x)]);
  if(!byBatch.has(bid))byBatch.set(bid,[]);byBatch.get(bid).push(x);
  for(const item of consumption(x)){
   const d=data.get(item.id);
   if(d)d.usage.push({at:a,q:item.quantity,key:key(x)});
  }
 }
 const prefix=(xs,sign)=>{let sum=0;return xs.sort((a,b)=>a.at-b.at).map(x=>[x.at,sum+=sign*x.q])};
 const sumBy=(xs,at)=>{let a=0,b=xs.length;while(a<b){const m=(a+b)>>1;if(xs[m][0]<=at+eps)a=m+1;else b=m}return a?xs[a-1][1]:0};
 for(const d of data.values()){
  d.in=prefix(d.supply,1);d.out=prefix(d.usage,-1);
 }
 const findings=[];
 const dates=new Map(arr(m.orders).map(x=>[str(x.id),x.ship_by??x.shipment_at??x.shipping_at??x.due_at??x.due_date??x.deadline??x.delivery_at]));
 function record(x,entry){
  const oid=order(x),deadline=due.get(oid);
  findings.push({order:oid,batch:batch(x),operation:str(x.operation_name??x.name??x.operation_id),key:key(x),...entry,
   shipmentRisk:!!(deadline?.status==="late"||deadline?.status==="not_planned"||(entry.blocked&&dates.get(oid)))});
 }
 for(const group of byBatch.values()){
  group.sort((a,b)=>a.start_min-b.start_min||a.end_min-b.end_min);
  let prev=null;
  for(const x of group){
   const ready=prev==null?Math.max(0,(Date.parse(datesRelease(m,order(x))||"")-zero)/60000||0):n(prev.end_min);
   prev=x;
   const actual=n(x.start_min);
   if(ready==null||actual<=ready+eps)continue;
   const demands=new Map();
   for(const c of consumption(x))demands.set(c.id,(demands.get(c.id)||0)+c.quantity);
   let found=false;
   for(const [id,needed] of demands){
    const d=data.get(id);if(!d||needed<=0)continue;
    const availableAt=at=>d.initial+sumBy(d.in,at)+sumBy(d.out,at)+(actual<=at+eps?needed:0);
    const available=Math.max(0,availableAt(ready)),missing=needed-available;
    if(missing<eps)continue;
    // Report only a replenishment verified to make the amount available before
    // the real scheduled start. Remaining wait can be due to shifts/resources.
    const arrival=d.supply.find(z=>z.at>ready+eps&&z.at<=actual+eps&&availableAt(z.at)>=needed-eps);
    if(!arrival)continue;
    record(x,{material:id,name:d.name,unit:d.unit,needed,available,missing,ready,arrival:arrival.at,actual,blocked:false});found=true;
   }
   if(found)break; // first affected operation per batch
  }
 }
 for(const x of arr(p.blocked_orders)){
  const reason=str(x.reason??x.error??x.status);
  if(reason&&!/material|stock|shortage|материал|сырь/i.test(reason))continue;
  for(const item of arr(x.materials)){
   const id=str(item?.id??item?.material_id??item?.name);if(!id)continue;
   const d=data.get(id),needed=n(item.required??item.needed??item.required_quantity),available=n(item.available??item.available_quantity);
   const missing=n(item.shortage??item.missing??item.shortage_quantity)??(needed!=null&&available!=null?Math.max(0,needed-available):null);
   if(missing===0)continue;
   const at=n(item.delivery_min), dated=(Date.parse(item.delivery_at??item.next_delivery_at??"")-zero)/60000;
   record(x,{material:id,name:str(item.name??d?.name??id),unit:str(item.unit??d?.unit),needed,available,missing,ready:n(item.ready_min??item.start_min),arrival:at??(Number.isFinite(dated)?dated:null),actual:null,blocked:true});
  }
 }
 return {start,findings};
}
function datesRelease(m,id){
 const o=arr(m.orders).find(x=>str(x.id)===id)||{};
 return o.release_at??o.earliest_start??o.available_from??o.start_at;
}
function preflight(m){
 const findings=[], demand=new Map(),process=new Map(arr(m.technical_processes).map(x=>[str(x.id),x]));
 const discrete=new Set(["pcs","pc","piece","pieces","ea","each","unit","units","шт","штука","штуки"]);
 const units=new Map(arr(m.materials).map(x=>[str(x.id??x.name),x.unit]));
 const isDiscrete=x=>discrete.has(str(x).trim().toLowerCase().replace(/\.+$/,""));
 for(const o of arr(m.orders)){
  const q=n(o.quantity??o.area),p=process.get(str(o.technical_process_id));if(q==null||q<=0||!p)continue;
  for(const step of arr(p.operations))for(const r of arr(step.resource_requirements)){
   if(r.resource_type!=="material"||r.consumption_rule!=="per_unit")continue;
   const id=str(r.resource_ref),rate=n(r.quantity);if(!id||rate==null||rate<=0)continue;
   const x=demand.get(id)||{needed:0,orders:new Set()}, raw=q*rate;
   if(!Number.isFinite(raw))continue;
   // At least one consumption per order/step. Splitting into batches may
   // increase piece-unit demand; never round the totals across orders.
   const min=isDiscrete(units.get(id)||r.unit)?Math.max(0,Math.ceil(raw-1e-9*Math.max(1,raw))):raw;
   x.needed+=min;x.orders.add(str(o.id));demand.set(id,x);
  }
 }
 for(const mat of arr(m.materials)){
  const id=str(mat.id??mat.name),x=demand.get(id),initial=n(mat.initial_stock??mat.initial_stock_kg??mat.stock??mat.stock_kg);
  if(!x||initial==null||(!Array.isArray(mat.deliveries)&&(mat.delivery_at||mat.delivery_kg!=null)))continue;
  const deliveries=arr(mat.deliveries).map(d=>n(d.quantity??d.delivery_kg??d.amount));
  if(deliveries.some(q=>q==null||q<0))continue;
  const available=initial+deliveries.reduce((a,b)=>a+b,0),missing=x.needed-available;
  if(missing>eps)findings.push({name:str(mat.name??id),material:id,needed:x.needed,available,missing,unit:str(mat.unit),orders:[...x.orders]});
 }
 return findings;
}
window.__PP_MATERIAL_SHORTAGES_V1__={audit,preflight,consumption,modelOf,key,order};
})();
