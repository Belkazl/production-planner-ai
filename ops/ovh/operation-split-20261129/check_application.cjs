// Replay only the two isolated fixture plans. All source and evaluation stay on OVH.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('./typescript.js');
const app=path.join(process.env.HOME,'liftorbit-migration/sources/ovh-app/current');
const files=['python-ga-upstream-build.ts','tenant-model-runtime.js','tenant-model-build.ts','index.ts','baselines/2026-10-10/aps-setup-bridge/index.ts'];
const defs=new Map(), names=new Set(), tests=new Set();
function index(text,depth=0){
 if(depth>2||text.length>25e6)return;
 const tree=ts.createSourceFile('contract.ts',text,ts.ScriptTarget.Latest,true);
 function visit(n){
   if(ts.isFunctionDeclaration(n)&&n.name&&n.body)add(n.name.text,n.getText(tree).replace(/^export\s+(default\s+)?/,''));
   if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.initializer&&(ts.isFunctionExpression(n.initializer)||ts.isArrowFunction(n.initializer)))add(n.name.text,'const '+n.name.text+'='+n.initializer.getText(tree)+';');
   if(ts.isPropertyAssignment(n)&&n.name.getText(tree).replace(/['"]/g,'')==='checkPlan'){
     if(ts.isIdentifier(n.initializer))names.add(n.initializer.text);
     else if(ts.isArrowFunction(n.initializer)||ts.isFunctionExpression(n.initializer)){add('qaCheck','const qaCheck='+n.initializer.getText(tree)+';');names.add('qaCheck');}
   }
   if(ts.isStringLiteralLike(n)&&/\bcheckPlan\s*:|function\s+\w*(?:PlanOwned|PlanMatchesModel)\w*\s*\(/i.test(n.text))index(n.text,depth+1);
   ts.forEachChild(n,visit);
 }
 function add(name,fn){if(!defs.has(name))defs.set(name,new Set());defs.get(name).add(fn);}
 visit(tree);
}
for(const f of files){let p=path.join(app,f);if(fs.existsSync(p))index(fs.readFileSync(p,'utf8'));}
function category(condition){
 for(const [name,re] of Object.entries({batch_volume:/batch_quantity|batch_capacity/,segment_volume:/operation_quantity|\.quantity|\.area/,logical_count:/\.length|\.size/,time:/duration_min|start_min|end_min/,operation_id:/operation_id|sequence/,resource_id:/equipment_ids|employee_ids|resources/,order_id:/\.order\b|order_id/,batch_id:/batch_id|\.batch\b/})){
   if(re.test(condition))tests.add(name);
 }
}
function evaluate(name,model,plan){
 const todo=[name],loaded=new Set(),code=[];
 while(todo.length){
    const k=todo.pop();if(loaded.has(k))continue;loaded.add(k);
    const group=defs.get(k);if(!group||group.size!==1)return null;
    const fn=[...group][0];code.push(fn);
    for(const token of fn.matchAll(/[A-Za-z_$][\w$]*/g)){if(defs.has(token[0])&&!loaded.has(token[0]))todo.push(token[0]);}
 }
 try{
   const source=ts.transpile(code.join('\n')+'\n'+name+'(plan, model)',{target:ts.ScriptTarget.ES2022});
   const out=vm.runInNewContext(source,{model,plan},{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}});
   if(typeof out!=='boolean')return null;
   if(!out){
     for(const fn of code){const tree=ts.createSourceFile('predicate.ts',fn,ts.ScriptTarget.Latest,true);
       const visit=n=>{if(ts.isIfStatement(n)&&/return\s+false/.test(n.thenStatement.getText(tree)))category(n.expression.getText(tree));ts.forEachChild(n,visit);};visit(tree);
     }
   }
   return out;
 }catch{return null;}
}
let complete=false;
for(const symbol of names){
 const results=['1115','1615'].map(t=>evaluate(symbol,JSON.parse(fs.readFileSync(t+'.json')),JSON.parse(fs.readFileSync(t+'-plan.json'))));
 if(results.includes(null))continue;
 console.log('SYNTHETIC_APPLICATION_ACCEPTANCE',results.every(Boolean)?'accepted':'rejected');
 if(results.every(Boolean))complete=true;
}
if(!complete){console.log('SYNTHETIC_CONTRACT_STATUS',names.size?'binding_located':'binding_unresolved');process.exitCode=1;}
