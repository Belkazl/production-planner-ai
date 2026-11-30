// Replay only the two isolated fixture plans. All source and evaluation stay on OVH.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('./typescript.js');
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
let complete=false;
for(const symbol of names){
 const results=['1115','1615'].map(t=>{
   const model=JSON.parse(fs.readFileSync(t+'.json')), plan=JSON.parse(fs.readFileSync(t+'-plan.json'));
   const checkPlan=(candidate,currentModel)=>evaluate(symbol,currentModel,candidate);
   const raw=checkPlan(plan,model);
   if(raw===null)return null;
   const owned=evaluate('owned',model,plan,{checkPlan});
   console.log('SYNTHETIC_RESULT_CONTRACT',JSON.stringify({raw,owned,checks:[...tests]}));
   return raw===true&&owned===true;
 });
 if(results.every(x=>x===true))complete=true;
}
if(!complete){console.log('SYNTHETIC_CONTRACT_STATUS', names.size?'binding_located':'binding_unresolved',[...issues].join(','));process.exitCode=1;}
