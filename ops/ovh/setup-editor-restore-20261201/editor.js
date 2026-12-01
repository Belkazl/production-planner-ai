/* Restore setup rules in the native equipment editor. Uses its existing
   model collector and saveModel, never an independent model/data store. */
function ppSetupRuleChoices(m){
 const equipment=m.equipment?.length?m.equipment:m.autoclaves||[];
 const staff=m.employees||[];
 const keys=new Set();
 const values=new Set(["*"]);
 for(const o of m.orders||[]){
  for(const [key,value] of Object.entries(o.parameters||o.production_parameters||{})){
   keys.add(key);if(value!=null&&typeof value!=="object")values.add(String(value));
  }
 }
 for(const r of m.setup_rules||[]){
  if(r.setup_parameter)keys.add(String(r.setup_parameter));
  for(const v of [r.from_state,r.to_state])if(v!=null)values.add(String(v));
 }
 for(const p of m.technical_processes||[])for(const o of p.operations||[])if(o.setup_parameter)keys.add(String(o.setup_parameter));
 return {equipment,staff,keys:[...keys].sort(),values:[...values]};
}
function ppSetupRuleText(en,ru){
 return String(document.querySelector("#ppLanguageSelect")?.value||document.documentElement.lang||"en").toLowerCase().startsWith("ru")?ru:en;
}
function ppSetupRuleNode(tag,text,cls){
 const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node;
}
function ppSetupRuleInput(field,value,list){
 const el=ppSetupRuleNode("input",null,"pp-edit-input");
 el.type="text";el.dataset.setupField=field;el.value=String(value??"");el.defaultValue=el.value;
 if(list)el.setAttribute("list",list);
 if(field==="duration_min"||field==="employee_count")el.inputMode=field==="employee_count"?"numeric":"decimal";
 return el;
}
function ppSetupRuleSelect(field,value,options){
 const el=ppSetupRuleNode("select",null,"pp-edit-input");el.dataset.setupField=field;
 const v=String(value??"");
 const unique=new Map(options);
 if(!unique.has(v))unique.set(v,v);
 for(const [id,label] of unique){
  const opt=ppSetupRuleNode("option",label);opt.value=id;opt.selected=id===v;el.append(opt);
 }
 return el;
}
function ppSetupRuleDatalist(id,values){
 const el=ppSetupRuleNode("datalist");el.id=id;
 for(const v of values){const o=ppSetupRuleNode("option");o.value=v;el.append(o)}
 return el;
}
function ppSetupRuleRow(rule,m){
 const t=ppSetupRuleText,choices=ppSetupRuleChoices(m),r=ppSetupRuleNode("tr");
 r.dataset.setupRule="";r.__ppSetupOriginal=structuredClone(rule);
 const equipment=[["*",t("All equipment","Всё оборудование")],...choices.equipment.map(e=>[String(e.id),String(e.name||e.id)]),...[...new Set(choices.equipment.map(e=>e.kind).filter(Boolean))].map(k=>["kind:"+k,t("Type: ","Тип: ")+k])];
 const employees=[["",t("Any employee","Любой сотрудник")],...choices.staff.map(e=>[String(e.id),String(e.name||e.id)]),...[...new Set(choices.staff.map(e=>e.role).filter(Boolean))].map(k=>["role:"+k,t("Role: ","Роль: ")+k])];
 const cells=[
  ppSetupRuleSelect("equipment_ref",rule.equipment_ref??"*",equipment),
  ppSetupRuleInput("setup_parameter",rule.setup_parameter,"ppSetupParameters"),
  ppSetupRuleInput("from_state",rule.from_state??"*","ppSetupStates"),
  ppSetupRuleInput("to_state",rule.to_state??"*","ppSetupStates"),
  ppSetupRuleInput("duration_min",rule.duration_min??0),
  ppSetupRuleSelect("employee_ref",rule.employee_ref??"",employees),
  ppSetupRuleInput("employee_count",rule.employee_count??0),
  ppSetupRuleSelect("forbidden",rule.forbidden===true?"1":"0",[["0",t("Allowed","Разрешён")],["1",t("Forbidden","Запрещён")]])
 ];
 for(const el of cells){const td=ppSetupRuleNode("td");td.append(el);r.append(td)}
 const td=ppSetupRuleNode("td"),del=ppSetupRuleNode("button","×","pp-edit-del");
 del.type="button";del.dataset.setupDelete="";del.setAttribute("aria-label",t("Delete setup rule","Удалить правило переналадки"));
 del.onclick=()=>r.remove();td.append(del);r.append(td);
 return r;
}
function ppReadSetupRules(root){
 const panel=root.querySelector("#ppSetupRuleEditor");
 if(!panel)return null;
 const ids=new Set(),keys=new Set(),rules=[];
 const fail=(en,ru)=>{throw Error(ppSetupRuleText(en,ru))};
 for(const row of panel.querySelectorAll("tr[data-setup-rule]")){
  const value=key=>row.querySelector('[data-setup-field="'+key+'"]').value.trim();
  const base=structuredClone(row.__ppSetupOriginal||{});
  const durationRaw=value("duration_min"),staffRaw=value("employee_count");
  const duration=Number(durationRaw.replace(",",".")),count=Number(staffRaw);
  if(!durationRaw||!Number.isFinite(duration)||duration<0||!staffRaw||!Number.isInteger(count)||count<0)
   fail("Use a nonnegative duration and a whole employee count.","Укажите неотрицательную длительность и целое число сотрудников.");
  const key=value("setup_parameter"),from=value("from_state"),to=value("to_state");
  if(!key||!from||!to)fail("Specify the order parameter and both transition values.","Укажите параметр заказа и оба значения перехода.");
  const id=String(base.id||("SETUP-"+crypto.randomUUID()));
  if(ids.has(id))fail("Setup rule IDs must be unique.","ID правил переналадки должны быть уникальными.");
  const ref=value("equipment_ref")||"*",employee=value("employee_ref"),forbidden=value("forbidden")==="1";
  const transition=JSON.stringify([ref,key,from,to]);
  if(keys.has(transition))fail("Duplicate setup transition.","Повторяющийся переход переналадки.");
  ids.add(id);keys.add(transition);
  Object.assign(base,{id,equipment_ref:ref,setup_parameter:key,from_state:from,to_state:to,duration_min:duration});
  if(count||Object.hasOwn(base,"employee_count"))base.employee_count=count;
  if(employee||Object.hasOwn(base,"employee_ref"))base.employee_ref=employee;
  if(forbidden||Object.hasOwn(base,"forbidden"))base.forbidden=forbidden;
  rules.push(base);
 }
 return rules;
}
function ppMountSetupRules(root){
 if(root.querySelector("#ppSetupRuleEditor")||!model||typeof model!=="object")return;
 const t=ppSetupRuleText,panel=ppSetupRuleNode("section",null,"pp-edit-wrap pp-sdk-equipment-card");
 panel.id="ppSetupRuleEditor";panel.setAttribute("translate","no");
 const head=ppSetupRuleNode("div",null,"pp-edit-head"),info=ppSetupRuleNode("div");
 info.append(ppSetupRuleNode("b",t("Equipment setup rules","Переналадки оборудования")),ppSetupRuleNode("div",t("Define actual transitions between order parameter values. * means any value. Missing transitions add no setup time.","Настройте реальные переходы между значениями параметра заказа. * — любое значение. При отсутствии правила время переналадки не добавляется."),"pp-edit-status"));
 const actions=ppSetupRuleNode("div",null,"pp-edit-actions");
 const add=ppSetupRuleNode("button",t("+ Add rule","+ Добавить правило"),"pp-edit-btn"),save=ppSetupRuleNode("button",t("Save setup rules","Сохранить переналадки"),"pp-edit-btn primary");
 add.type=save.type="button";add.dataset.setupAdd="";save.dataset.setupSave="";
 actions.append(add,save);head.append(info,actions);panel.append(head);
 const scroll=ppSetupRuleNode("div",null,"pp-edit-scroll"),table=ppSetupRuleNode("table",null,"pp-edit-table pp-sdk-equipment-table pp-setup-rule-table");
 const thead=ppSetupRuleNode("thead"),tr=ppSetupRuleNode("tr");
 for(const [en,ru] of [["Equipment","Оборудование"],["Order parameter","Параметр заказа"],["From value","Из значения"],["To value","В значение"],["Duration, min","Время, мин"],["Employee","Сотрудник"],["Employees","Кол-во"],["Transition","Переход"],["",""]])tr.append(ppSetupRuleNode("th",t(en,ru)));
 thead.append(tr);const tbody=ppSetupRuleNode("tbody");table.append(thead,tbody);scroll.append(table);panel.append(scroll);
 const choices=ppSetupRuleChoices(model);
 panel.append(ppSetupRuleDatalist("ppSetupParameters",choices.keys),ppSetupRuleDatalist("ppSetupStates",choices.values));
 for(const rule of model.setup_rules||[])tbody.append(ppSetupRuleRow(rule,model));
 add.onclick=()=>{const row=ppSetupRuleRow({equipment_ref:"*",setup_parameter:choices.keys[0]||"",from_state:"*",to_state:"*",duration_min:0,employee_count:0},model);tbody.append(row);row.querySelector('[data-setup-field="setup_parameter"]').focus()};
 // Both buttons use the native equipment collector. This preserves any
 // equipment edits and imports the complete model atomically via the same API.
 save.onclick=()=>root.querySelector("[data-pp-save]")?.click();
 root.append(panel);
}
