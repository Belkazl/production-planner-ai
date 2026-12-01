import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const editor=readFileSync(new URL("./editor.js",import.meta.url),"utf8");
const css=`
#sectionView #ppSetupRuleEditor{margin-top:24px;padding:0;box-sizing:border-box}
#sectionView #ppSetupRuleEditor .pp-edit-scroll{overflow:auto}
#sectionView #ppSetupRuleEditor .pp-setup-rule-table{min-width:1120px;width:100%;table-layout:auto}
#sectionView #ppSetupRuleEditor .pp-setup-rule-table :is(td,th){padding:8px;white-space:normal}
#sectionView #ppSetupRuleEditor [data-setup-field]{min-width:84px;max-width:100%;width:100%;box-sizing:border-box}
#sectionView #ppSetupRuleEditor :is([data-setup-field="duration_min"],[data-setup-field="employee_count"]){min-width:60px}
#sectionView .pp-operation-setup-parameter{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 0;font-size:14px}
#sectionView .pp-operation-setup-parameter select{min-width:180px;max-width:100%}
`;
function operationParameter(o){
 const ru=String(document.querySelector("#ppLanguageSelect")?.value||document.documentElement.lang||"en").toLowerCase().startsWith("ru");
 const keys=new Set();
 for(const order of model.orders||[])for(const key of Object.keys(order.parameters||order.production_parameters||{}))keys.add(key);
 for(const rule of model.setup_rules||[])if(rule.setup_parameter)keys.add(String(rule.setup_parameter));
 if(o.setup_parameter)keys.add(String(o.setup_parameter));
 const opts=['<option value="">'+(ru?"Нет":"None")+'</option>',...[...keys].sort().map(key=>'<option value="'+esc(key)+'" '+(key===String(o.setup_parameter||"")?"selected":"")+'>'+esc(key)+'</option>')].join("");
 return '<label class="pp-operation-setup-parameter" translate="no"><span>'+(ru?"Параметр переналадки":"Setup parameter")+'</span><select class="pp-edit-input" data-of="setup_parameter">'+opts+'</select></label>';
}
function transform(html,editor,parameter,css){
 if(typeof html!=="string"||!html.includes('id="ppEditableTablesJs"')||!html.includes('id="ppTechProcessJs"')||html.includes('id="ppSetupEditorRestoreStyle"'))return html;
 function once(s,a,b){if(s.split(a).length!==2)throw Error("Setup editor native anchor: "+a.slice(0,100));return s.replace(a,()=>b)}
 function block(html,id,edit){
  const anchor='<script id="'+id+'">',a=html.indexOf(anchor),b=html.indexOf("</script>",a+anchor.length);
  if(a<0||b<0)throw Error("Missing script "+id);
  return html.slice(0,a+anchor.length)+edit(html.slice(a+anchor.length,b))+html.slice(b);
 }
 html=block(html,"ppEditableTablesJs",s=>{
  const bind="root.querySelector('[data-pp-save]').onclick=()=>collectAndSave(name);";
  s=once(s,bind,bind+"\n    if(name==='Оборудование')ppMountSetupRules(q('sectionView'));\n");
  const collect="const next=clone(model),rows=[...q('sectionView').querySelectorAll('tr[data-row]')];";
  s=once(s,collect,collect+"\n    if(name==='Оборудование'){try{const rules=ppReadSetupRules(q('sectionView'));if(rules!==null)next.setup_rules=rules;}catch(e){toast(e.message,false);return;}}\n");
  // Function declarations live in the existing editor closure.
  return once(s,"  function collectAndSave(name){",editor+"\n  function collectAndSave(name){");
 });
 html=block(html,"ppTechProcessJs",s=>{
  s=once(s,"function op(o){",parameter+"\nfunction op(o){");
  const anchor='<div class="pp-op-body"><div class="pp-operation-pause-setting"';
  s=once(s,anchor,'<div class="pp-op-body">'+"'+"+"operationParameter(o)+"+"'"+'<div class="pp-operation-pause-setting"');
  const collect="allow_interrupt:o.querySelector('[data-of=allow_interrupt]').checked,";
  return once(s,collect,collect+"...(o.querySelector('[data-of=setup_parameter]').value?{setup_parameter:o.querySelector('[data-of=setup_parameter]').value}:{}),");
 });
 if(html.split("</head>").length!==2)throw Error("Setup editor style boundary");
 return html.replace("</head>",()=>'<style id="ppSetupEditorRestoreStyle">'+css+'</style></head>');
}
export function patchPreview(html){return transform(html,editor,operationParameter.toString(),css)}
export function patchSource(source){
 assert(!source.includes("function ppRestoreSetupEditorPage("),"Setup editor already restored");
 const anchor="const assistantHtml=ppOperationPauseUiPage(";
 assert.equal(source.split(anchor).length,2,"Current authenticated UI page chain");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));
 assert(lines[i].trimEnd().endsWith(";"));
 lines[i]=lines[i].replace(anchor,"const assistantHtml=ppRestoreSetupEditorPage(ppOperationPauseUiPage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppRestoreSetupEditorPage(html){return ("+transform.toString()+")(html,"+[editor,operationParameter.toString(),css].map(JSON.stringify).join(",")+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
}
