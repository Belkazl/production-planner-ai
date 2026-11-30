// Patch only the verified canonical identity contract. Do not replace the
// tenant checks, model/version checks, constraint validator, or fingerprint.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const ts=require('./typescript.js');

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
  const allow=op=>Object.hasOwn(op,'allow_split')?op.allow_split===true:knownIds.has(String(op.id||'').toUpperCase())||knownNames.has(String(op.name||'').trim().toLowerCase());
  const rate=e=>e?.kind==='packaging'&&['rate','throughput','per_unit','unit_rate','units_per_hour','min_per_unit'].includes(String(e?.timing_profile?.timing_mode??e?.timing_profile?.mode??'').toLowerCase());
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
  const tree=ts.createSourceFile('bridge.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const canonical=[];
  function visit(n){
    if(ts.isFunctionDeclaration(n)&&n.name?.text==='ppCanonicalNativeResult')canonical.push(n);
    ts.forEachChild(n,visit);
  }
  visit(tree);
  assert.equal(canonical.length,1,'canonical native function shape');
  assert(!source.includes('function ppValidOperationSegments('),'segment canonical guard already present');
  const target=canonical[0],ids=[],combined=[];
  function inside(n){
    if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)){
      if(n.name.text==='identity')ids.push(n);
      if(n.name.text==='combined')combined.push(n);
    }
    ts.forEachChild(n,inside);
  }
  inside(target);
  assert.equal(ids.length,1);
  assert.equal(combined.length,1);
  const identity=ids[0].initializer;
  assert(ts.isArrowFunction(identity)&&identity.parameters.length===1&&identity.parameters[0].name.getText(tree)==='row');
  const call=identity.body;
  assert(ts.isCallExpression(call)&&call.expression.getText(tree)==='encode'&&call.arguments.length===1&&ts.isArrayLiteralExpression(call.arguments[0]));
  const array=call.arguments[0];
  const old=array.getText(tree);
  for(const field of ['row.operation_id','row.order','row.batch_id','row.sequence','row.equipment_ids'])assert(old.includes(field),'canonical identity fields changed');
  const decl=combined[0].parent.parent;
  assert(ts.isVariableStatement(decl),'combined row contract changed');
  const edits=[
    [array.end-1,array.end-1,', ...(row.segment_index == null ? [] : [row.segment_index])'],
    [decl.end,decl.end,'\n    if (!ppValidOperationSegments(primary, model, plan, isSetup) || !ppValidOperationSegments(combined, model, plan, isSetup)) return null;'],
    [target.getStart(tree),target.getStart(tree),ppValidOperationSegments.toString()+'\n']
  ];
  edits.sort((a,b)=>b[0]-a[0]);
  for(const [a,b,replacement] of edits)source=source.slice(0,a)+replacement+source.slice(b);
  const output=ts.createSourceFile('candidate.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  assert.equal(output.parseDiagnostics.length,0,'candidate parse error');
  return source;
}

module.exports={patchSource,ppValidOperationSegments};
if(require.main===module){
  const [input,output]=process.argv.slice(2);
  assert(input&&output&&input!==output,'private candidate destination required');
  fs.writeFileSync(output,patchSource(fs.readFileSync(input,'utf8')),{mode:0o600});
}
