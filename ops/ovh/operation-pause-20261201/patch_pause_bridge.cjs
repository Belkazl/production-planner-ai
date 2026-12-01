// Add pause integrity checks without altering existing native ownership/segment guards.
const assert=require('node:assert/strict');
function ppValidOperationPauses(rows,model,plan,isSetup){
  const fields=['work_intervals','work_duration_min','pause_duration_min','calendar_duration_min'];
  const has=(r,k)=>Object.hasOwn(r,k);
  const finite=x=>typeof x==='number'&&Number.isFinite(x);
  const same=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=2e-6;
  const id=x=>x==null?'':String(x);
  const equipment=new Map((model.equipment||model.autoclaves||[]).map(e=>[id(e.id),e]));
  const orders=new Map((model.orders||[]).map(o=>[id(o.id),o]));
  const employees=new Set((model.employees||[]).map(e=>id(e.id)));
  const processes=new Map((model.technical_processes||[]).map(t=>[id(t.id),t]));
  const knownIds=new Set(['OP_PACK','PACK_OP','OP_SORT','SORT_OP']);
  const knownNames=new Set(['packaging','packing','упаковка','qa packing','sorting','sorting and quality control','quality control','сортировка и контроль','сортировка','контроль качества','qa sorting']);
  const identity=r=>JSON.stringify([id(r.order??r.order_id),id(r.batch_id??r.batch),id(r.operation_id??r.id),Number(r.sequence)]);
  const counts=new Map();
  for(const r of rows){
    if(!r||typeof r!=='object')return false;
    if(!isSetup(r))counts.set(identity(r),(counts.get(identity(r))||0)+1);
  }
  for(const r of rows){
    if(!fields.some(k=>has(r,k)))continue;
    if(isSetup(r)||!fields.every(k=>has(r,k))||has(r,'segment_index')||has(r,'segment_count')||counts.get(identity(r))!==1)return false;
    const order=orders.get(id(r.order??r.order_id));
    const tp=order&&processes.get(id(order.technical_process_id));
    const op=tp&&(tp.operations||[]).find(o=>id(o.id)===id(r.operation_id)&&Number(o.sequence)===Number(r.sequence));
    if(!op||!Array.isArray(r.equipment_ids)||!r.equipment_ids.length||!Array.isArray(r.employee_ids)||!r.employee_ids.length)return false;
    if(!r.employee_ids.every(e=>employees.has(id(e)))||!r.equipment_ids.every(e=>equipment.has(id(e))))return false;
    const defaultAllowed=knownIds.has(id(op.id).toUpperCase())||knownNames.has(id(op.name).trim().toLowerCase());
    const rate=e=>['rate','throughput','per_unit','unit_rate','units_per_hour','min_per_unit'].includes(id(e.timing_profile?.timing_mode??e.timing_profile?.mode).toLowerCase());
    const allowed=has(op,'allow_interrupt')?op.allow_interrupt===true:
      (op.allow_split===true&&r.equipment_ids.every(e=>rate(equipment.get(id(e)))))||
      ((defaultAllowed||op.allow_split===true)&&r.equipment_ids.every(e=>['sorting','packaging'].includes(id(equipment.get(id(e)).kind).trim().toLowerCase())));
    if(!allowed)return false;
    const a=r.start_min,b=r.end_min,d=r.duration_min,w=r.work_duration_min,p=r.pause_duration_min;
    if(![a,b,d,w,p,r.calendar_duration_min].every(finite)||b<=a||w<=0||p<=0||!same(b-a,d)||!same(d,w+p)||!same(d,r.calendar_duration_min))return false;
    const spans=r.work_intervals;
    if(!Array.isArray(spans)||spans.length<2||spans.length>4096)return false;
    let last=null,sum=0;
    for(const span of spans){
      if(!span||!finite(span.start_min)||!finite(span.end_min)||span.end_min<=span.start_min||last!==null&&span.start_min<=last+1e-8)return false;
      sum+=span.end_min-span.start_min;last=span.end_min;
    }
    if(!same(spans[0].start_min,a)||!same(last,b)||!same(sum,w))return false;
    if(!finite(r.batch_quantity)||r.batch_quantity<=0||r.batch_quantity>Number(order.quantity??order.area)+2e-6)return false;
    if(r.quantity!=null&&!same(r.quantity,r.batch_quantity))return false;
    if(r.operation_quantity!=null&&!same(r.operation_quantity,r.batch_quantity))return false;
    if(!Array.isArray(plan.batches))return false;
    const batch=plan.batches.find(x=>id(x.order??x.order_id)===id(r.order??r.order_id)&&id(x.batch_id??x.batch)===id(r.batch_id??r.batch));
    if(!batch||!same(Number(batch.quantity??batch.area??batch.batch_quantity),r.batch_quantity))return false;
  }
  return true;
}

function ppValidOperationSegments(rows,model,plan,isSetup){
  const marked=r=>r&&('segment_index' in r||'segment_count' in r);
  if(!rows.some(marked))return true;
  const groups=new Map(),whole=new Set();
  const id=(v)=>v==null?null:String(v);
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  const same=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
  const keyOf=r=>JSON.stringify([id(r.order??r.order_id),id(r.batch_id??r.batch),id(r.operation_id??r.id),r.sequence??null]);
  const resourceKey=(r,k)=>JSON.stringify((Array.isArray(r[k])?r[k]:[]).map(String).sort());
  const orders=new Map((model.orders||[]).map(o=>[id(o.id),o]));
  const processes=new Map((model.technical_processes||[]).map(t=>[id(t.id),t]));
  const equipment=new Map((model.equipment||model.autoclaves||[]).map(e=>[id(e.id),e]));
  const knownIds=new Set(['OP_PACK','PACK_OP','OP_SORT','SORT_OP']);
  const knownNames=new Set(['packaging','packing','упаковка','qa packing','sorting','sorting and quality control','quality control','сортировка и контроль','сортировка','контроль качества','qa sorting']);
  const allow=op=>Object.hasOwn(op,'allow_interrupt')?op.allow_interrupt===true:Object.hasOwn(op,'allow_split')?op.allow_split===true:knownIds.has(String(op.id||'').toUpperCase())||knownNames.has(String(op.name||'').trim().toLowerCase());
  const rate=e=>['rate','throughput','per_unit','unit_rate','units_per_hour','min_per_unit'].includes(String(e?.timing_profile?.timing_mode??e?.timing_profile?.mode??'').toLowerCase());
  for(const r of rows){
    if(!r||typeof r!=='object')return false;
    if(isSetup(r)){
      if(marked(r))return false;
      continue;
    }
    const key=keyOf(r);
    if(!marked(r)){whole.add(key);continue;}
    if(!Number.isInteger(r.segment_index)||!Number.isInteger(r.segment_count)||r.segment_count<2||r.segment_count>64||r.segment_index<1||r.segment_index>r.segment_count)return false;
    if(r.operation_id==null||(r.batch_id??r.batch)==null||(r.order??r.order_id)==null||r.sequence==null||!finite(Number(r.sequence)))return false;
    const order=orders.get(id(r.order??r.order_id));
    if(!order)return false;
    const tp=processes.get(id(order.technical_process_id));
    if(!tp||(r.technical_process_id!=null&&id(r.technical_process_id)!==id(tp.id)))return false;
    const op=(tp.operations||[]).find(o=>id(o.id)===id(r.operation_id)&&Number(o.sequence)===Number(r.sequence));
    if(!op||!allow(op))return false;
    if(!Array.isArray(r.equipment_ids)||!r.equipment_ids.length||!r.equipment_ids.every(e=>rate(equipment.get(id(e)))))return false;
    if(!Array.isArray(r.employee_ids)||!r.employee_ids.length)return false;
    if(!finite(r.batch_quantity)||r.batch_quantity<=0||!finite(r.operation_quantity)||r.operation_quantity<=0||!same(r.operation_quantity,r.quantity??r.operation_quantity))return false;
    if(!finite(r.start_min)||!finite(r.end_min)||r.end_min<=r.start_min||!same(r.duration_min,r.end_min-r.start_min))return false;
    const unit=String(r.batch_unit??order.unit??model.quantity_unit??'').toLowerCase();
    if(['pcs','pc','piece','pieces','unit','units','шт'].includes(unit)&&!same(r.operation_quantity,Math.round(r.operation_quantity)))return false;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  for(const [key,group] of groups){
    const first=group[0],n=group.length;
    if(whole.has(key)||n!==first.segment_count||n<2)return false;
    const list=group.slice().sort((a,b)=>a.segment_index-b.segment_index);
    const order=orders.get(id(first.order??first.order_id));
    const orderQty=Number(order.quantity??order.area);
    if(!finite(orderQty)||orderQty+1e-7<first.batch_quantity)return false;
    // Match the declared upstream batch instead of accepting a fragment's own
    // claimed total. The original ownership and plan checks still run below.
    if(!Array.isArray(plan.batches))return false;
    const batch=plan.batches.find(b=>id(b.order??b.order_id)===id(first.order??first.order_id)&&id(b.batch_id??b.batch)===id(first.batch_id??first.batch));
    if(!batch||!same(Number(batch.quantity??batch.area??batch.batch_quantity),first.batch_quantity))return false;
    let sum=0,last=-Infinity,ratePerMinute=null;
    for(let i=0;i<n;i++){
      const r=list[i];
      if(r.segment_index!==i+1||r.segment_count!==n||!same(r.batch_quantity,first.batch_quantity)||r.start_min<last-1e-7)return false;
      if(resourceKey(r,'equipment_ids')!==resourceKey(first,'equipment_ids')||resourceKey(r,'employee_ids')!==resourceKey(first,'employee_ids'))return false;
      const currentRate=r.operation_quantity/r.duration_min;
      if(ratePerMinute===null)ratePerMinute=currentRate;
      else if(!same(currentRate,ratePerMinute))return false;
      sum+=r.operation_quantity;
      last=r.end_min;
    }
    if(!same(sum,first.batch_quantity))return false;
  }
  return true;
}
function patchSource(source){
  const expected=ppValidOperationSegments.toString();
  assert.equal(source.split(expected).length,2,'verified legacy guard differs');
  const signature='function ppValidOperationSegments(rows,model,plan,isSetup){';
  const updated=expected.replace(signature,signature+'\n  if(!ppValidOperationPauses(rows,model,plan,isSetup))return false;');
  return source.replace(expected,()=>ppValidOperationPauses.toString()+'\n'+updated);
}
module.exports={patchSource,ppValidOperationPauses,ppValidOperationSegments};
