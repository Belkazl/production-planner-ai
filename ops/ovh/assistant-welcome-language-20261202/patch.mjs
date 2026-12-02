import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
export const labels=[["Опишите производство обычным текстом: оборудование, смены, длительности операций, заказы, материалы и ограничения. Я соберу из этого модель.","Describe your production in plain language: equipment, shifts, operation durations, orders, materials, and constraints. I'll build a model from this information."],["Задайте вопрос о производстве или опишите новую производственную модель.","Ask about your production or describe a new production model."]];
function transform(html,labels){
 if(typeof html!=="string"||html.includes("PP_ASSISTANT_WELCOME_LANGUAGE_V1")||!html.includes("const assistantState="))return html;
 const matches=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(m=>/\bid=["']ppLanguageUiJs["']/.test(m[1]));
 if(matches.length!==1)throw Error("Native language layer missing");
 const match=matches[0],source=match[2];
 const anchor=' if(parent.closest("#messages")&&!String(node.nodeValue||"").trim().startsWith("Демо «"))return;';
 if(source.split(anchor).length!==2)throw Error("Native chat exclusion drift");
 const addition=' /* PP_ASSISTANT_WELCOME_LANGUAGE_V1 */\n const ppWelcomeLabels='+JSON.stringify(labels)+';\n const ppWelcomeText=String(node.nodeValue||"").trim();\n if(parent.matches("#messages > [data-pp-system-welcome],#messages > .pp-chat-empty")&&ppWelcomeLabels.some(pair=>pair.includes(ppWelcomeText))){\n  const pair=ppWelcomeLabels.find(pair=>pair.includes(ppWelcomeText));\n  const desired=pair[lang==="ru"?0:1];\n  if(node.nodeValue!==desired)node.nodeValue=desired;\n  return;\n }\n';
 const offset=match.index+match[0].indexOf(">")+1;
 const updated=html.slice(0,offset)+source.replace(anchor,()=>addition+anchor)+html.slice(offset+source.length);
 // Mark only the built-in welcome bubble in the original page. Its markup
 // is subsequently cloned by the project manager, retaining this marker.
 const greeting=/([<]div\b[^>]*\bclass=["']bubble["'][^>]*)(>)(\s*Опишите производство обычным текстом: оборудование, смены, длительности операций, заказы, материалы и ограничения\. Я соберу из этого модель\.\s*)(<\/div>)/g;
 let count=0;
 const out=updated.replace(greeting,(_,a,b,c,d)=>{count++;return a+' data-pp-system-welcome="1"'+b+c+d});
 if(count!==1)throw Error("Built-in welcome markup drift: "+count);
 return out;
}
export function patchPreview(html){return transform(html,labels)}
export function patchSource(source){
 if(source.includes("PP_ASSISTANT_WELCOME_LANGUAGE_V1"))return source;
 const anchor="const assistantHtml=";
 assert.equal(source.split(anchor).length,2,"Authenticated page assignment drift");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));
 assert(lines[i].trimEnd().endsWith(";"));
 lines[i]=lines[i].replace(anchor,anchor+"ppAssistantWelcomeLanguagePage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppAssistantWelcomeLanguagePage(html){return ("+transform.toString()+")(html,"+JSON.stringify(labels)+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [from,to]=process.argv.slice(2);assert(from&&to);
 writeFileSync(to,patchSource(readFileSync(from,"utf8")),{mode:0o600});
 console.log("ASSISTANT_WELCOME_LANGUAGE_PATCH_PASS");
}
