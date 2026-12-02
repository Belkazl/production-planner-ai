import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const helper="// PP_FRESH_RESET_TRANSPORT_V1\nwindow.__PP_FRESH_RESET_TRANSPORT_V1__=()=>({resetting,project:currentProject(),pending:window.__ppFreshRestartPending===true});\nfunction restartLocale(){\n const lang=document.getElementById(\"ppLanguageSelect\")?.value||window.__PP_LANGUAGE__?.current||document.documentElement.lang;\n return String(lang||\"en\").toLowerCase().startsWith(\"ru\")?\"ru\":\"en\";\n}\nfunction restartText(en,ru){return restartLocale()===\"ru\"?ru:en}\nfunction restartError(code,status){\n const messages={\n  no_project:restartText(\"Open a project before starting optimization.\",\"Откройте проект перед запуском оптимизации.\"),\n  no_model:restartText(\"The selected production model is not ready. Open the project and check its orders.\",\"Модель выбранного производства не готова. Откройте проект и проверьте заказы.\"),\n  project_changed:restartText(\"The active project changed. Start optimization in the selected project.\",\"Активный проект изменился. Запустите оптимизацию в выбранном проекте.\"),\n  auth:restartText(\"Your session has expired. Sign in again.\",\"Сессия истекла. Войдите снова.\"),\n  running:restartText(\"Stop the current optimization before starting a new one.\",\"Остановите текущую оптимизацию перед новым запуском.\"),\n  unavailable:restartText(\"The optimization service is temporarily unavailable. The project and saved plans are unchanged. Try again.\",\"Сервис оптимизации временно недоступен. Проект и сохранённые планы не изменены. Повторите попытку.\"),\n  rejected:restartText(\"The server did not confirm the new optimization. The previous plan was not cleared.\",\"Сервер не подтвердил новый запуск. Предыдущий план не очищен.\")\n };\n const error=new Error(messages[code]||messages.rejected);\n error.ppRestartCode=code;error.ppHttpStatus=status||0;return error;\n}\nfunction restartScope(project){\n if(!project||currentProject()!==project)throw restartError(project?\"project_changed\":\"no_project\");\n let record=null;\n try{const rows=JSON.parse(localStorage.getItem(\"prodplan.projects.v2\")||\"[]\");record=Array.isArray(rows)?rows.find(p=>String(p?.id)===String(project)):null}catch(_){}\n if(!record||!Array.isArray(record.model?.orders)||!record.model.orders.length)throw restartError(\"no_model\");\n let ready=false;\n try{ready=typeof model!==\"undefined\"&&Array.isArray(model?.orders)&&model.orders.length>0&&\n  (typeof modelReady===\"undefined\"||modelReady!==false)}catch(_){}\n if(!ready)throw restartError(\"no_model\");\n return record;\n}\nasync function requestFreshReset(project){\n // Reset only prepares a fresh search on the server. It must not clear the\n // current Gantt or send the GA POST until an explicit, valid JSON acknowledgement.\n const transient=[408,425,429,500,502,503,504];\n for(let attempt=0;attempt<3;attempt++){\n  restartScope(project);\n  if(window.__PP_STOP_DEBUG__?.()?.running||window.__ppOptimizationInFlight===true)throw restartError(\"running\");\n  let response,data=null,status=0;\n  try{\n   response=await fetch(\"/api/optimizer-reset\",{\n    method:\"POST\",cache:\"no-store\",credentials:\"same-origin\",\n    headers:{\"Content-Type\":\"application/json\",\"Accept\":\"application/json\"},body:\"{}\"\n   });\n   status=Number(response.status||0);\n   try{data=await response.json()}catch(_){}\n  }catch(_){}\n  // Never apply a response to a different project, even after a network error.\n  restartScope(project);\n  if(response?.ok&&data?.ok===true)return data;\n  if(status===401||status===403)throw restartError(\"auth\",status);\n  if(status===409){\n   if(data?.error===\"model_not_ready\")throw restartError(\"no_model\",status);\n   if(data?.error===\"optimization_running_stop_first\")throw restartError(\"running\",status);\n   throw restartError(\"rejected\",status);\n  }\n  const retryable=!response||transient.includes(status)||(response.ok&&data===null);\n  if(!retryable)throw restartError(\"rejected\",status);\n  if(attempt===2)throw restartError(\"unavailable\",status);\n  await new Promise(resolve=>setTimeout(resolve,attempt===0?350:900));\n }\n throw restartError(\"unavailable\");\n}\n";
export function patchSource(source){
 if(source.includes("PP_FRESH_RESET_TRANSPORT_V1"))return source;
 const start=source.indexOf('if(window.__ppFreshOptimizerUiInstalled)return;');
 const end=source.indexOf("// Production optimization depth",start);
 assert(start>=0&&end>start,"Fresh optimizer module bounds missing");
 let code=source.slice(start,end);
 const anchor="fresh.onclick=async function(){";
 assert.equal(code.split(anchor).length,2,"Fresh button handler drift");
 assert(code.includes('fetch("/api/optimizer-reset"')&&code.includes("window.__ppFreshRestartMode=true;")&&code.includes("pp:fresh-gantt-cleared"),"Fresh reset prerequisites missing");
 code=code.replace(anchor,helper+"\n"+anchor);
 const open=code.lastIndexOf(anchor);
 const prefix=code.slice(0,open),handler=code.slice(open);
 const first=handler.indexOf('  const response=await fetch("/api/optimizer-reset"');
 const last=handler.indexOf("  window.__ppFreshRestartMode=true;",first);
 assert(first>=0&&last>first,"Reset request/acknowledgement block drift");
 let next=handler.slice(0,first)+'  const project=currentProject();\n  restartScope(project);\n  await requestFreshReset(project);\n  restartScope(project);\n'+handler.slice(last);
 assert.equal(next.split("window.__ppFreshRestartProject=currentProject();").length,2,"Project scope assignment drift");
 next=next.replace("window.__ppFreshRestartProject=currentProject();","window.__ppFreshRestartProject=project;");
 next=next.replace("  window.__ppFreshReferencePlan=null;","  window.__ppFreshDisplayBaseline=null;\n  window.__ppFreshReferencePlan=null;");
 // The existing successful path, fresh Gantt clearing, first baseline and
 // optimizer click chain stay intact. A failed reset must never enter it.
 const catchText=/const text="Не удалось начать заново: "\+String\(err\?\.message\|\|err\);/;
 if(catchText.test(next))next=next.replace(catchText,'const text=restartText("Could not restart optimization: ","Не удалось начать заново: ")+String(err?.message||err);');
 next=next.replace('("Не удалось начать заново: "+String(err?.message||err))','(restartText("Could not restart optimization: ","Не удалось начать заново: ")+String(err?.message||err))');
 assert(next.includes("await requestFreshReset(project);")&&next.includes("window.__ppFreshRestartProject=project;"));
 code=prefix+next;
 return source.slice(0,start)+code+source.slice(end);
}
export function patchPreview(html){
 const re=/(<script\b[^>]*id=["']pp-restart-optimizer-ui["'][^>]*>)([\s\S]*?)(<\/script\s*>)/i;
 if(!re.test(html))return html;
 return html.replace(re,(_,a,s,b)=>a+patchSource(s)+b);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [from,to]=process.argv.slice(2);assert(from&&to);
 writeFileSync(to,patchSource(readFileSync(from,"utf8")),{mode:0o600});
 console.log("FRESH_RESET_TRANSPORT_PATCH_PASS");
}
