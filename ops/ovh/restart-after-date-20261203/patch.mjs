import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
function once(s,a,b){
 assert.equal(s.split(a).length,2,"Restart readiness anchor drift: "+a.slice(0,100));
 return s.replace(a,()=>b);
}
const scope=String.raw`// PP_RESTART_MODEL_READINESS_V2
function restartRecord(project){
 if(!project||currentProject()!==project)throw restartError(project?"project_changed":"no_project");
 let record=null;
 try{
  const rows=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]");
  record=Array.isArray(rows)?rows.find(p=>String(p?.id)===String(project)):null;
 }catch(_){}
 if(!record||!Array.isArray(record.model?.orders)||!record.model.orders.length)throw restartError("no_model");
 return record;
}
// Use the same canonical comparison as the existing project import guard.
// Only editor-generated __ppid metadata is ignored, never production inputs,
// order quantities, dates, equipment, calendars, or technical processes.
function restartCanonical(v){
 return Array.isArray(v)?v.map(restartCanonical):
  v&&typeof v==="object"?Object.fromEntries(Object.keys(v).filter(k=>k!=="__ppid").sort().map(k=>[k,restartCanonical(v[k])])):v;
}
const restartModelKey=v=>JSON.stringify(restartCanonical(v));
function restartStamp(record){return {revision:record.revision,key:restartModelKey(record.model)}}
function restartSameStamp(record,stamp){
 return record.revision===stamp.revision&&restartModelKey(record.model)===stamp.key;
}
function restartScope(project){
 const record=restartRecord(project);
 let ready=false;
 try{ready=typeof model!=="undefined"&&Array.isArray(model?.orders)&&model.orders.length>0&&
  (typeof modelReady==="undefined"||modelReady!==false)}catch(_){}
 if(!ready)throw restartError("no_model");
 return record;
}
function restartUnchanged(project,stamp){
 const record=restartRecord(project);
 if(!restartSameStamp(record,stamp))throw restartError("model_changed");
 return record;
}
let restartReadinessChecks=0,restartReadinessRecoveries=0;
window.__PP_RESTART_READINESS_V2__=()=>({checks:restartReadinessChecks,recoveries:restartReadinessRecoveries});
async function restartRead(path){
 let response;
 try{response=await fetch(path,{method:"GET",cache:"no-store",credentials:"same-origin",headers:{Accept:"application/json"},signal:AbortSignal.timeout(6000)})}
 catch(_){throw restartError("unavailable")}
 if(response.status===401||response.status===403)throw restartError("auth",response.status);
 let data;
 try{data=await response.json()}catch(_){throw restartError("unavailable",response.status)}
 if(!response.ok||data?.ok===false)throw restartError("unavailable",response.status);
 return data;
}
async function ensureRestartScope(project,stamp,force=false){
 const initial=restartUnchanged(project,stamp);
 if(!force){
  try{return restartScope(project)}catch(error){if(error.ppRestartCode!=="no_model")throw error}
 }
 // No write, import, reset or guessed readiness. A local false flag is
 // recoverable only when authenticated storage and GET /api/model confirm
 // the exact selected saved revision and complete production model.
 // Retry a bounded synchronization window for a just-saved date/order edit.
 const delays=[0,200,500,900];
 for(const delay of delays){
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  restartUnchanged(project,stamp);
  if(window.__PP_STOP_DEBUG__?.()?.running||window.__PP_STOP_DEBUG__?.()?.reconnecting||
     window.__ppOptimizationInFlight===true)throw restartError("running");
  restartReadinessChecks++;
  let db,server;
  try{
   db=await restartRead("/api/db-storage");
   server=await restartRead("/api/model");
  }catch(error){
   if(error.ppRestartCode==="auth")throw error;
   if(delay===delays.at(-1))throw error;
   continue;
  }
  restartUnchanged(project,stamp);
  const storage=db?.storage||{};
  let remoteRows=storage["prodplan.projects.v2"];
  try{if(typeof remoteRows==="string")remoteRows=JSON.parse(remoteRows)}catch(_){remoteRows=null}
  const remote=Array.isArray(remoteRows)?remoteRows.find(p=>String(p?.id)===String(project)):null;
  if(String(storage["prodplan.project.active.v2"]||"")!==String(project)||
     !remote||!restartSameStamp(remote,stamp)||
     !server?.model||restartModelKey(server.model)!==stamp.key)continue;
  if(server.model_ready!==true)throw restartError("model_invalid");
  // A different nonempty runtime model may contain unsaved edits. Never
  // replace it, or certify an outdated browser copy.
  let current=null;
  try{current=typeof model==="undefined"?null:model}catch(_){}
  if(current&&restartModelKey(current)!==stamp.key)throw restartError("model_changed");
  try{
   if(!current)model=structuredClone(server.model);
   if(typeof modelReady!=="undefined")modelReady=server.model_ready===true;
  }catch(_){throw restartError("model_sync")}
  restartReadinessRecoveries++;
  return restartScope(project);
 }
 throw restartError("model_sync");
}
`;
export function patchSource(source){
 if(source.includes("// PP_RESTART_MODEL_READINESS_V2"))return source;
 assert(source.includes("PP_FRESH_RESET_TRANSPORT_V1"),"Existing guarded fresh reset transport required");
 const a=source.indexOf("function restartScope(project){"),b=source.indexOf("async function requestFreshReset(project){",a);
 assert(a>=0&&b>a,"Current readiness function not found");
 const oldScope=source.slice(a,b);
 assert(oldScope.includes('modelReady!==false')&&oldScope.includes('throw restartError("no_model")'),"Readiness guard contract changed");
 source=source.slice(0,a)+scope+source.slice(b);
 source=once(source,'  no_model:restartText("The selected production model is not ready. Open the project and check its orders.","Модель выбранного производства не готова. Откройте проект и проверьте заказы."),',`  no_model:restartText("The selected production model has no orders. Open the project and check its orders.","В модели выбранного производства нет заказов. Откройте проект и проверьте заказы."),
  model_invalid:restartText("The server reports that the production model is not ready. Check the orders and assigned resources.","Сервер сообщает, что модель производства не готова. Проверьте заказы и назначенные ресурсы."),
  model_changed:restartText("The production model changed while checking readiness. Save the changes and restart.","Модель производства изменилась во время проверки. Сохраните изменения и повторите запуск."),
  model_sync:restartText("The saved project and the server model are not synchronized yet. Retry optimization; the saved project is unchanged.","Сохранённый проект и модель на сервере ещё не синхронизированы. Повторите запуск оптимизации; сохранённый проект не изменён."),`);
 source=once(source,"async function requestFreshReset(project){","async function requestFreshReset(project,stamp){");
 source=once(source,"  restartScope(project);\n  if(window.__PP_STOP_DEBUG__?.()?.running", "  await ensureRestartScope(project,stamp);\n  if(window.__PP_STOP_DEBUG__?.()?.running");
 source=once(source,"  // Never apply a response to a different project, even after a network error.\n  restartScope(project);", "  // Never apply a response to a different project or changed revision.\n  restartUnchanged(project,stamp);");
 source=once(source,'   if(data?.error==="model_not_ready")throw restartError("no_model",status);',`   if(data?.error==="model_not_ready"||data?.error==="account_model_not_ready"){
    if(attempt===2)throw restartError("model_invalid",status);
    await ensureRestartScope(project,stamp,true);
    continue;
   }`);
 source=once(source,"  const project=currentProject();\n  restartScope(project);\n  await requestFreshReset(project);\n  restartScope(project);",`  const project=currentProject();
  const stamp=restartStamp(restartRecord(project));
  await ensureRestartScope(project,stamp);
  await requestFreshReset(project,stamp);
  restartUnchanged(project,stamp);
  await ensureRestartScope(project,stamp);`);
 return source;
}
export function patchPreview(html){
 const re=/(<script\b[^>]*id=["']pp-restart-optimizer-ui["'][^>]*>)([\s\S]*?)(<\/script\s*>)/i;
 assert(re.test(html),"Authenticated restart UI script missing");
 return html.replace(re,(_,a,s,b)=>a+patchSource(s)+b);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [before,after]=process.argv.slice(2);
 assert(before&&after);
 const src=readFileSync(before,"utf8"),out=patchSource(src);
 assert.equal(patchSource(out),out);
 writeFileSync(after,out,{mode:0o600});
 console.log("RESTART_MODEL_READINESS_PATCH_PASS");
}
