// Replay only the two isolated fixture plans. All source and evaluation stay on OVH.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('./typescript.js');
const {patchSource,ppValidOperationSegments}=require('./patch_segment_bridge.cjs');
const app=path.join(process.env.HOME,'liftorbit-migration/sources/ovh-app/current');
const files=['python-ga-upstream.mjs','python-ga-upstream-build.ts','tenant-model-runtime.js','tenant-model-build.ts','index.ts','baselines/2026-10-10/aps-setup-bridge/index.ts'];
const defs=new Map(), names=new Set(), tests=new Set(), issues=new Set();
function index(text,depth=0){
 if(depth>2||text.length>25e6)return;
 const tree=ts.createSourceFile('contract.ts',text,ts.ScriptTarget.Latest,true);
 function visit(n){
   if(ts.isFunctionDeclaration(n)&&n.name&&n.body)add(n.name.text,n.getText(tree).replace(/^export\s+(default\s+)?/,''));
   if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.initializer&&(ts.isFunctionExpression(n.initializer)||ts.isArrowFunction(n.initializer)))add(n.name.text,'const '+n.name.text+'='+n.initializer.getText(tree)+';');
   if(ts.isShorthandPropertyAssignment(n)&&n.name.text==='checkPlan')names.add('checkPlan');
   if(ts.isPropertyAssignment(n)&&n.name.getText(tree).replace(/['"]/g,'')==='checkPlan'){
     if(ts.isIdentifier(n.initializer))names.add(n.initializer.text);
     else if(ts.isArrowFunction(n.initializer)||ts.isFunctionExpression(n.initializer)){add('qaCheck','const qaCheck='+n.initializer.getText(tree)+';');names.add('qaCheck');}
   }
   if(ts.isStringLiteralLike(n)&&(/\bcheckPlan\s*:/.test(n.text)||(n.text.length>120&&/function\s+[A-Za-z_$]/.test(n.text)&&/plan/i.test(n.text))))index(n.text,depth+1);
   ts.forEachChild(n,visit);
 }
 function add(name,fn){if(!defs.has(name))defs.set(name,new Set());defs.get(name).add(fn);}
 visit(tree);
}
for(const f of files){let p=path.join(app,f);if(fs.existsSync(p))index(fs.readFileSync(p,'utf8'));}
function fieldGroups(condition){
 const labels=[];
 for(const [name,re] of Object.entries({batch_volume:/batch_quantity|batch_capacity/,segment_volume:/operation_quantity|\.quantity|\.area/,logical_count:/\.length|\.size/,time:/duration_min|start_min|end_min/,operation_id:/operation_id|sequence/,resource_id:/equipment_ids|employee_ids|resources/,order_id:/\.order\b|order_id/,batch_id:/batch_id|\.batch\b/})){
   if(re.test(condition))labels.push(name);
 }
 return labels.length?labels.join("+"):"other_check";
}
function traceReturns(fn){
 const tree=ts.createSourceFile("predicate.ts",fn,ts.ScriptTarget.Latest,true);
 const edits=[];
 function visit(n){
   if(ts.isReturnStatement(n)&&n.expression?.kind===ts.SyntaxKind.FalseKeyword){
     let parent=n.parent;while(parent&&!ts.isIfStatement(parent)&&!ts.isFunctionLike(parent))parent=parent.parent;
     const label=fieldGroups(parent&&ts.isIfStatement(parent)?parent.expression.getText(tree):"");
     edits.push([n.getStart(tree),n.end,`{mark(${JSON.stringify(label)});return false;}`]);
   }
   ts.forEachChild(n,visit);
 }
 visit(tree);for(const [a,b,code] of edits.reverse())fn=fn.slice(0,a)+code+fn.slice(b);return fn;
}
function evaluate(name,model,plan,bindings={}){
 const group=defs.get(name);
 if(!group||group.size!==1){issues.add(group?'multiple_bindings':'unresolved_binding');return null;}
 let selected=traceReturns([...group][0]);const loaded=new Set([name]);
 for(let tries=0;tries<32;tries++){
   try{
     const source=ts.transpile(selected+'\n'+name+'(plan, model)',{target:ts.ScriptTarget.ES2022});
     const out=vm.runInNewContext(source,{...bindings,model,plan,mark:label=>tests.add(label)},{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
     if(typeof out!=='boolean'){issues.add('nonboolean');return null;}
     return out;
   }catch(e){
     const missing=e.name==='ReferenceError'&&/^([a-zA-Z_$][\w$]*) is not defined$/.exec(e.message)?.[1];
     if(!missing){issues.add(['TypeError','SyntaxError','ReferenceError'].includes(e.name)?e.name:'evaluation_failure');return null;}
     if(loaded.has(missing)){issues.add('dependency_cycle');return null;}
     let candidates=defs.get(missing);
     if(!candidates){
       const rootFiles=fs.readdirSync(app).filter(f=>/\.(?:m?js|ts)$/.test(f));
       for(const f of rootFiles){const p=path.join(app,f);if(fs.statSync(p).size>12e6)continue;
         const text=fs.readFileSync(p,'utf8');
         if(text.includes('function '+missing+'(')||text.includes('const '+missing+' ' )||text.includes('const '+missing+'='))index(text);
       }
       candidates=defs.get(missing);
     }
     if(!candidates||candidates.size!==1){issues.add(candidates?'multiple_dependencies':'unresolved_dependency');return null;}
     loaded.add(missing);selected=traceReturns([...candidates][0])+'\n'+selected;
   }
 }
 return null;
}
const failedChecks=new Set();
function instrument(source){
 const tree=ts.createSourceFile('bridge.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const funcs=new Map(), active=new Set();
 function scan(n){
   const k=ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.initializer&&ts.isFunctionLike(n.initializer)?[n.name.text,n.initializer]:
           ts.isFunctionDeclaration(n)&&n.name?[n.name.text,n]:null;
   if(k)funcs.set(...k);
   ts.forEachChild(n,scan);
 }
 scan(tree);
 function follow(k){
   if(active.has(k)||!funcs.has(k))return;
   active.add(k);
   const visit=n=>{if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression))follow(n.expression.text);ts.forEachChild(n,visit);};
   visit(funcs.get(k).body);
 }
 follow('owned');
 const ids=new Set([...active].map(k=>funcs.get(k)));
 const flags=['batch','capacity','volume','count','size','length','quantity','area','order','equipment','employee','material','operation','sequence','process','resource','duration','start','end','null','finite','valid','preview','normaliz','id','setup','signature','segment','duplicate','time','match','key','calendar','policy','trace','model'];
 const label=n=>{const x=n.getText(tree).toLowerCase();return flags.filter(k=>x.includes(k)).slice(0,12).join('+')||'other';};
 const transformed=ts.transform(tree,[ctx=>{
   const trace=(node,owner=null)=>{
     const scoped=ids.has(node)?([...active].find(k=>funcs.get(k)===node)||"owned"):owner;
     const result=ts.visitEachChild(node,n=>trace(n,scoped),ctx);
     if(!scoped)return result;
     const line=tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1;
     function record(expression,tag){
       return ts.factory.createCallExpression(ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('globalThis'),'__qaReturn'),undefined,
         [ts.factory.createStringLiteral(scoped+':'+line+':'+tag+':'+label(node)),expression]);
     }
     if(ts.isThrowStatement(node)){
       return ts.factory.updateThrowStatement(result,ts.factory.createCallExpression(ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('globalThis'),'__qaThrow'),undefined,[ts.factory.createStringLiteral(scoped+':'+line+':throw:'+label(node)),result.expression]));
     }
     if(ts.isCatchClause(node)){
       const ident=result.variableDeclaration?.name;
       const v=ident&&ts.isIdentifier(ident)?ident:ts.factory.createIdentifier('__qaCaught');
       const d=result.variableDeclaration||ts.factory.createVariableDeclaration(v);
       return ts.factory.updateCatchClause(result,d,ts.factory.updateBlock(result.block,[ts.factory.createExpressionStatement(ts.factory.createCallExpression(ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('globalThis'),'__qaCatch'),undefined,[ts.factory.createStringLiteral(scoped+':'+line+':catch'),v])),...result.block.statements]));
     }
     if(ts.isReturnStatement(node)&&result.expression)return ts.factory.updateReturnStatement(result,record(result.expression,'return'));
     if(ts.isArrowFunction(node)&&!ts.isBlock(node.body))return ts.factory.updateArrowFunction(result,result.modifiers,result.typeParameters,result.parameters,result.type,result.equalsGreaterThanToken,record(result.body,'arrow'));
     return result;
   };return root=>trace(root);
 }]).transformed[0];
 return ts.createPrinter().printFile(transformed);
}
globalThis.__qaReturn=(label,value)=>{if(value===false||value==null)failedChecks.add(label);return value;};
globalThis.__qaThrow=(label,value)=>{failedChecks.add(label);return value;};
globalThis.__qaCatch=(label,error)=>{failedChecks.add(label+':'+(['Error','TypeError','RangeError','ReferenceError','SyntaxError'].includes(error?.name)?error.name:'other'));};
globalThis.__qaFailed=failedChecks;
const bridgeURL=require('node:url').pathToFileURL(fs.realpathSync(path.join(app,'python-ga-upstream.mjs'))).href;
let traceInstalled=false;
require('node:module').registerHooks({load(url,context,next){
 const r=next(url,context);if(url!==bridgeURL)return r;
 traceInstalled=true;
 const original=typeof r.source==='string'?r.source:Buffer.from(r.source).toString('utf8');
 // This release changes only the worker. Replay the exact deployed web
 // validator unchanged; the segment-aware guard was installed previously.
 const assert=require('node:assert/strict');
 assert.ok(original.includes(ppValidOperationSegments.toString()),'deployed segment guard differs from the verified release');
 const candidate=original;
 fs.writeFileSync('verified-bridge-original.mjs',original,{mode:0o600});
 fs.writeFileSync('verified-bridge-candidate.mjs',candidate,{mode:0o600});
 return {...r,source:process.env.QA_BRIDGE_TRACE==="1"?instrument(candidate):candidate};
}});
async function main(){
 const {createPythonGAUpstream}=await import(require('node:url').pathToFileURL(path.join(app,'python-ga-upstream.mjs')).href);
 let complete=false;
 for(const symbol of names){
  const outcomes=[];
  for(const t of ['1115','1615','sorting-1115','sorting-1615','finishing-1115','finishing-1615','multi-gap','setup-exact','setup-split']){
   const model=JSON.parse(fs.readFileSync(t+'.json')),plan=JSON.parse(fs.readFileSync(t+'-plan.json'));
   const assert=require('node:assert/strict');
   const isSetup=r=>r.is_setup===true||r.phase==='setup';
   const validate=(p,m=model)=>ppValidOperationSegments(p.operations,m,p,isSetup);
   assert.equal(validate(plan),true,'valid native segments must pass the new guard');
   if(plan.operations.some(r=>r.segment_index)){
   const negative=[
     ['duplicate_segment',p=>p.operations.push(structuredClone(p.operations.find(r=>r.segment_index===1)))],
     ['lost_quantity',p=>p.operations.find(r=>r.segment_index===1).operation_quantity-=1],
     ['missing_segment',p=>p.operations.splice(p.operations.findIndex(r=>r.segment_index===1),1)],
     ['overlap',p=>{const parts=p.operations.filter(r=>r.segment_index);parts[1].start_min=parts[0].start_min;parts[1].end_min=parts[1].start_min+parts[1].duration_min;}],
     ['wrong_batch_total',p=>p.operations.filter(r=>r.segment_index).forEach(r=>r.batch_quantity+=1)],
     ['wrong_order',p=>p.operations.find(r=>r.segment_index===1).order='foreign-order'],
     ['wrong_resource',p=>p.operations.find(r=>r.segment_index===1).equipment_ids=['foreign-machine']],
     ['setup_fragment',p=>p.operations.find(r=>r.segment_index===1).is_setup=true],
   ];
   for(const [name,mutate] of negative){
      const bad=structuredClone(plan);mutate(bad);assert.equal(validate(bad),false,name);
   }
   const disabled=structuredClone(model);
   const disabledOp=disabled.technical_processes[0].operations[1];
   disabledOp.allow_interrupt=false;
   disabledOp.allow_split=false;
   assert.equal(validate(plan,disabled),false,'explicitly forbidden split');
   console.log('SEGMENT_IDENTITY_GUARD_PASS',t,negative.length+1);
   }

   const seen=[];
   const checkPlan=(candidate,model)=>{const value=evaluate(symbol,model,candidate);seen.push(value);return value;};
   if(checkPlan(plan,model)!==true)break;
   let saved=null;
   const bridge=createPythonGAUpstream({enabled:true,origin:'http://ga-worker-qa.railway.internal:8080',token:'synthetic-test-token-only-00000000',upstreamUrl:()=>'/unused',
     sessionKey:async()=>'synthetic-project',verifyLogin:async()=>true,readAccountModel:async()=>model,hashModel:JSON.stringify,
     checkPlan,stateStore:{load:async()=>saved,save:async(_,v)=>{saved=structuredClone(v)}},
     fetchImpl:async(url,options)=>{
       if(new URL(url).pathname==='/internal/jobs'&&options.method==='POST')return Response.json({job_id:'a'.repeat(32)},{status:202});
       if(new URL(url).pathname==='/internal/jobs/'+'a'.repeat(32))return Response.json({status:'completed',progress:100,result:plan,best_preview:plan});
       throw Error('unexpected_test_transport');
     }});
   const req=(route,method='GET')=>new Request('https://app.liftorbit.app'+route,{method,headers:{cookie:'test_session=synthetic','x-liftorbit-qa-trace':'1'}});
   const start=await bridge.fetch(req('/api/plan','POST'),{body:JSON.stringify({__pp_async_start:true,generations:3,population:6})});
   if(start.status!==202){console.log('SYNTHETIC_BRIDGE_START',start.status);break;}
   failedChecks.clear();seen.length=0;
   const res=await bridge.fetch(req('/api/plan-progress'));const data=await res.json();
   const d=data.diagnostic||{};
   const ok=data.success===true&&data.result?.valid===true&&data.result.operations?.length===plan.operations.length;
   console.log('SYNTHETIC_BRIDGE_RESULT',JSON.stringify({ok,status:res.status,mismatch:data.error==='account_plan_mismatch',modelMatches:d.modelVersionMatches,terminalValid:d.terminalValid,terminalOwned:d.terminalOwned,terminalPresent:d.terminalPresent,delegateChecks:seen,traceInstalled,failedChecks:[...failedChecks].slice(-48)}));
   outcomes.push(ok);
  }
  if(outcomes.length===9&&outcomes.every(Boolean))complete=true;
 }
 if(!complete)process.exitCode=1;
}
main().catch(e=>{console.log('SYNTHETIC_BRIDGE_REPLAY_FAILED', ['Error','TypeError','SyntaxError','ReferenceError'].includes(e.name)?e.name:'test_environment');process.exitCode=1;});
