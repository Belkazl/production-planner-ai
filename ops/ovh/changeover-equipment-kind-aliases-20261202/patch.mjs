import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const pairs=[["  const equipmentOptions=value=>options([[\"*\",t(\"All equipment\",\"Всё оборудование\")],...equipment().map(e=>[e.id??e.__ppid??e.name,e.name??e.id]),...Array.from(new Set(equipment().map(e=>e.kind).filter(Boolean))).map(k=>[\"kind:\"+k,t(\"Type: \",\"Тип: \")+k])],value);","  // PP_SETUP_EQUIPMENT_KIND_ALIASES_V1: canonicalize display only; untouched stored rules retain their original reference.\n  const equipmentKinds=()=>{\n   const kinds=new Map();\n   for(const e of equipment()){const k=String(e.kind??\"\").trim();if(k&&!kinds.has(k.toLowerCase()))kinds.set(k.toLowerCase(),k)}\n   return kinds;\n  };\n  const displayEquipmentRef=value=>{\n   const ref=String(value??\"*\"),folded=ref.trim().toLowerCase(),kinds=equipmentKinds();\n   if(folded.startsWith(\"kind:\")){const kind=kinds.get(folded.slice(5).trim());if(kind)return \"kind:\"+kind}\n   if(equipment().some(e=>[e.id,e.__ppid,e.name].some(v=>v!=null&&String(v).trim().toLowerCase()===folded)))return ref;\n   const kind=kinds.get(folded);return kind?\"kind:\"+kind:ref;\n  };\n  const equipmentOptions=value=>options([[\"*\",t(\"All equipment\",\"Всё оборудование\")],...equipment().map(e=>[e.id??e.__ppid??e.name,e.name??e.id]),...Array.from(equipmentKinds().values()).map(k=>[\"kind:\"+k,t(\"Type: \",\"Тип: \")+k])],displayEquipmentRef(value));"],["   if(type===\"select\"){for(const [value,name] of choices){const option=el(\"option\",name);option.value=value;x.append(option)}x.value=String(r[key]??\"\")}","   if(type===\"select\"){for(const [value,name] of choices){const option=el(\"option\",name);option.value=value;x.append(option)}x.value=key===\"equipment_ref\"?displayEquipmentRef(r[key]):String(r[key]??\"\")}"]];
function transform(html,pairs){
 if(typeof html!=="string"||html.includes("PP_SETUP_EQUIPMENT_KIND_ALIASES_V1")||!html.includes("PP_SETUP_STATE_SELECTS_V1"))return html;
 const start=html.indexOf("function ppEquipmentSetupInstall(){"),finish=html.indexOf("async function save(next,section){",start);
 if(start<0||finish<=start)throw Error("Native setup editor boundaries missing");
 let editor=html.slice(start,finish);
 for(const [a,b] of pairs){if(editor.split(a).length!==2)throw Error("Setup equipment alias anchor drift: "+a.slice(0,100));editor=editor.replace(a,()=>b)}
 return html.slice(0,start)+editor+html.slice(finish);
}
export function patchPreview(html){return transform(html,pairs)}
export function patchSource(source){
 const anchor="const assistantHtml=";
 assert(source.includes("PP_SETUP_STATE_SELECTS_V1"),"Previous Equipment setup SDK required");
 assert(!source.includes("PP_SETUP_EQUIPMENT_KIND_ALIASES_V1"),"Already installed");
 assert.equal(source.split(anchor).length,2,"Authenticated page assignment");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));assert(lines[i].trimEnd().endsWith(";"));
 lines[i]=lines[i].replace(anchor,anchor+"ppSetupEquipmentKindAliasesPage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppSetupEquipmentKindAliasesPage(html){return ("+transform.toString()+")(html,"+JSON.stringify(pairs)+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
