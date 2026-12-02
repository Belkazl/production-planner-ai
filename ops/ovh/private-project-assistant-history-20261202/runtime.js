;(function(){
"use strict";
if(window.__PP_PRIVATE_CHAT_V1__)return;
const root=document.getElementById("messages"),input=document.getElementById("chatInput"),send=document.getElementById("chatSend");
if(!root||!input||!send||typeof assistantState==="undefined"||typeof assistantSyncProject!=="function"||typeof assistantBubble!=="function")return;
const tr=(en,ru)=>String(document.getElementById("ppLanguageSelect")?.value||document.documentElement.lang||"en").startsWith("ru")?ru:en;
const ownProject=()=>{try{const id=localStorage.getItem("prodplan.project.active.v2")||"";const rows=JSON.parse(localStorage.getItem("prodplan.projects.v2")||"[]");return rows.some(p=>String(p.id)===id)?id:""}catch{return ""}};
const uuid=()=>crypto.randomUUID();
const empty=()=>({version:1,active:null,chats:[]});
function normalize(raw){
 try{const x=typeof raw==="string"?JSON.parse(raw):raw;
 if(!x||x.version!==1||!Array.isArray(x.chats))return empty();
 const chats=x.chats.filter(c=>c&&typeof c.id==="string"&&Array.isArray(c.messages)).map(c=>({id:c.id,title:String(c.title||"").slice(0,100),createdAt:c.createdAt||"",messages:c.messages.filter(m=>m&&["user","assistant","note"].includes(m.role)&&typeof m.content==="string").map(m=>({role:m.role,content:m.content,at:m.at||""}))}));
 return {version:1,active:chats.some(c=>c.id===x.active)?x.active:null,chats}
 }catch{return empty()}
}
let project="",store=empty(),ready=false,loading=false,rendering=false,epoch=0,dirty=false,saveError=false,sessionInvalid=false,queue=Promise.resolve(),currentLoad=null;
const pending=new Map(),ownedNodes=new WeakSet();
function ownNode(node){if(node){ownedNodes.add(node);node.dataset.ppChatOwned="1"}return node}
const PROJECTS_KEY="prodplan.projects.v2";
function ownRecords(){const rows=JSON.parse(localStorage.getItem(PROJECTS_KEY)||"[]");if(!Array.isArray(rows))throw Error("invalid_project_store");return rows}
function historyFromStorage(storage,id){const rows=JSON.parse(storage?.[PROJECTS_KEY]||"[]");const p=rows.find(p=>String(p.id)===id);return p?.assistantChats?JSON.stringify(p.assistantChats):null}
let historyMenu,newButton,status;
const originalSync=assistantSyncProject,originalBubble=assistantBubble;
const originalSend=sendChat;
const legacyWelcome=()=>tr("Ask about your production or describe a new production model.","Задайте вопрос о производстве или опишите новую производственную модель.");
const active=()=>store.chats.find(c=>c.id===store.active)||null;
function createChat(){const c={id:uuid(),title:"",createdAt:new Date().toISOString(),messages:[]};store.chats.unshift(c);store.active=c.id;return c}
function modelContext(){
 const c=active(),recent=c?.messages.filter(m=>m.role==="user"||m.role==="assistant")||[];
 // Only complete recent user/assistant turns enter the model request.
 const turns=[];
 for(const m of recent){if(m.role==="user")turns.push([{role:"user",content:m.content.slice(0,1800)}]);else if(turns.length&&turns.at(-1).length===1)turns.at(-1).push({role:"assistant",content:m.content.slice(0,1800)})}
 let h=turns.filter(t=>t.length===2).slice(-3).flat();
 while(h.reduce((n,m)=>n+m.content.length,0)>3600)h=h.slice(2);
 assistantState.history=h;
 assistantState.includeProject=true;
}
function makeBubble(m){
 const node=document.createElement("div");node.className="bubble"+(m.role==="user"?" me":"");node.dataset.groqMessage=m.role==="user"?"user":"assistant";node.dataset.ppChatOwned="1";node.style.whiteSpace="pre-wrap";node.style.overflowWrap="anywhere";
 if(m.role==="note")node.classList.add("pp-chat-note");
 node.textContent=m.content;return ownNode(node);
}
function draw(){
 rendering=true;
 try{root.replaceChildren();const c=active();
 if(c?.messages.length)for(const m of c.messages)root.append(makeBubble(m));
 else if(ready){const e=document.createElement("div");e.className="pp-chat-empty";e.dataset.ppChatOwned="1";e.textContent=project?legacyWelcome():tr("Open a project to use the assistant.","Откройте проект, чтобы использовать AI-помощник.");root.append(ownNode(e))}
 else{const e=document.createElement("div");e.className="pp-chat-empty";e.dataset.ppChatOwned="1";e.textContent=sessionInvalid?tr("Session changed. Reload this page.","Сессия изменена. Обновите страницу."):saveError?tr("Could not load conversation. Click Retry.","Не удалось загрузить диалог. Повторите попытку."):tr("Loading conversation…","Загрузка диалога…");root.append(ownNode(e))}
 root.scrollTop=root.scrollHeight;modelContext()
 }finally{rendering=false}
 updateControls();
}
function updateControls(){
 if(!newButton||!historyMenu)return;
 const busy=assistantState.busy||window.__ppGroqApplyingEdit||loading||!ready||!project||sessionInvalid;
 newButton.disabled=!!busy;historyMenu.disabled=!!busy||!store.chats.length;
 newButton.textContent=tr("New chat","Новый чат");
 newButton.title=tr("Start a new chat; previous conversations are kept.","Начать новый диалог; предыдущие сохраняются.");
 const options=[...store.chats].map((c,i)=>({id:c.id,name:c.title||tr("New conversation","Новый диалог")+(i?" "+(i+1):"")}));
 const sig=JSON.stringify(options);
 if(historyMenu.dataset.signature!==sig){historyMenu.replaceChildren();for(const c of options){const o=document.createElement("option");o.value=c.id;o.textContent=c.name;historyMenu.append(o)}historyMenu.dataset.signature=sig}
 historyMenu.value=store.active||"";
 historyMenu.title=tr("Chat history for this project","История диалогов этого проекта");
 if(status)status.textContent=sessionInvalid?tr("Session changed. Reload this page.","Сессия изменена. Обновите страницу."):saveError?(ready?tr("History not saved. Retry before leaving.","История не сохранена. Повторите попытку перед выходом."):tr("Retry loading history","Повторить загрузку истории")):dirty?tr("Saving…","Сохранение…"):"";
}
function invalidateSession(){
 if(sessionInvalid)return;
 sessionInvalid=true;epoch++;ready=false;loading=false;saveError=true;store=empty();pending.clear();
 assistantState.sequence++;assistantState.history=[];draw()
}
async function checkSession(){
 if(sessionInvalid)return false;
 try{
  const r=await fetch("/api/assistant-history?session=1",{credentials:"same-origin",cache:"no-store",headers:{"X-PP-Chat-Session":SESSION},signal:AbortSignal.timeout(10000)});
  if(r.status===401||r.status===403){invalidateSession();return false}
  return r.ok
 }catch{return false}
}
async function request(method,id){
 const r=await fetch("/api/assistant-history?projectId="+encodeURIComponent(id),{method,credentials:"same-origin",cache:"no-store",headers:{"Accept":"application/json","X-PP-Chat-Session":SESSION},signal:AbortSignal.timeout(20000)});
 if(!r.ok){if(r.status===401||r.status===403)invalidateSession();const e=Error("chat_history_"+r.status);e.status=r.status;throw e}
 const d=await r.json();if(!d.ok||typeof d.etag!=="string")throw Error("chat_history_rejected");return d;
}
async function confirmNativeSave(){
 // The existing db-persistence shim drains all pending snapshot writes before
 // GET. Never send a partial DB snapshot or write the database independently.
 const r=await fetch("/api/db-storage",{credentials:"same-origin",cache:"no-store",headers:{"Accept":"application/json","X-PP-Chat-Session":SESSION},signal:AbortSignal.timeout(30000)});
 if(!r.ok){if(r.status===401||r.status===403)invalidateSession();throw Error("chat_native_save_"+r.status)}
 const d=await r.json();if(!d.storage||typeof d.storage!=="object")throw Error("chat_native_save_unconfirmed");return d.storage;
}
function persist(){
 if(!ready||!project||sessionInvalid)return;
 const id=project,at=epoch,snapshot=JSON.stringify(store);pending.set(id,snapshot);dirty=true;saveError=false;
 try{
  const rows=ownRecords(),p=rows.find(p=>String(p.id)===id);
  if(!p||ownProject()!==id)throw Error("project_not_found");
  // Only this property changes; revision, model, orders, plans and other
  // projects remain exactly as held by the native planner.
  p.assistantChats=JSON.parse(snapshot);
  localStorage.setItem(PROJECTS_KEY,JSON.stringify(rows));
 }catch(e){saveError=true;updateControls();console.warn("PP_CHAT_SAVE_FAILED",String(e));return}
 updateControls();
 queue=queue.catch(()=>{}).then(async()=>{
  if(sessionInvalid)return;
  try{
   const saved=await confirmNativeSave();
   const latest=pending.get(id);
   if(latest&&historyFromStorage(saved,id)===latest)pending.delete(id);
   else if(latest===snapshot)throw Error("chat_native_save_unconfirmed");
   if(project===id&&epoch===at&&!pending.has(id)){dirty=false;saveError=false;updateControls()}
  }catch(e){if(project===id&&epoch===at){dirty=true;saveError=true;updateControls()}console.warn("PP_CHAT_SAVE_FAILED",String(e));throw e}
 });
 queue.catch(()=>{});
}
function importLegacy(html){
 if(Array.isArray(html)){
  const ms=html.filter(m=>m&&["user","assistant","note"].includes(m.role)).map(m=>({role:m.role,content:String(m.text??m.content??""),at:String(m.at||"")})).filter(m=>m.content);
  if(ms.length){const c=createChat();c.messages=ms;c.title=ms.find(m=>m.role==="user")?.content.slice(0,70)||tr("Previous conversation","Предыдущий диалог")}
  return
 }
 if(typeof html!=="string"||!html||html.length>2000000)return;
 const doc=new DOMParser().parseFromString(html,"text/html"),nodes=Array.from(doc.querySelectorAll(".bubble"));
 let seenUser=false;
 const ms=nodes.filter(n=>{const user=n.dataset.groqMessage==="user"||n.classList.contains("me")||n.classList.contains("user");if(user)seenUser=true;return seenUser||n.dataset.groqMessage||n.dataset.groqAction}).map(n=>({role:n.dataset.groqMessage==="user"||n.classList.contains("me")||n.classList.contains("user")?"user":"assistant",content:(n.textContent||"").trim(),at:""})).filter(m=>m.content);
 if(!ms.length)return;
 const c=createChat();c.messages=ms;c.title=ms.find(m=>m.role==="user")?.content.slice(0,70)||tr("Previous conversation","Предыдущий диалог");
}
async function load(id){
 const version=++epoch;project=id;store=empty();ready=false;loading=true;dirty=false;saveError=false;assistantState.sequence++;assistantState.history=[];draw();
 try{
  await queue.catch(()=>{});
  if(epoch!==version||project!==id)return;
  if(!id){ready=true;loading=false;draw();return}
  await confirmNativeSave();
  if(epoch!==version||project!==id)return;
  let d;
  for(let n=0;n<3;n++){
   try{d=await request("GET",id);break}catch(e){if(![404,502,503,504].includes(e.status)||n===2)throw e;await new Promise(r=>setTimeout(r,350*(n+1)));if(epoch!==version||project!==id)return}
  }
  if(epoch!==version||project!==id||ownProject()!==id)return;
  const unsaved=pending.get(id);store=normalize(unsaved||d.history);if(!unsaved&&!d.history&&d.legacy)importLegacy(d.legacy);
  ready=true;loading=false;draw();if(unsaved||!d.history&&store.chats.length)persist();
 }catch(e){if(epoch===version&&project===id){loading=false;ready=false;saveError=true;draw();console.warn("PP_CHAT_LOAD_FAILED",String(e))}}
}
function sync(){
 if(sessionInvalid)return "";
 const id=ownProject();
 if(id!==project||!ready&&!loading&&!saveError){currentLoad=load(id)}
 return id;
}
assistantSyncProject=function(){const id=originalSync.apply(this,arguments);sync();if(ready)modelContext();return id};
function append(role,content){
 if(!ready||!project||ownProject()!==project)return;
 let c=active();if(!c)c=createChat();
 if(role==="user"&&!c.title)c.title=String(content).trim().replace(/\s+/g," ").slice(0,70);
 c.messages.push({role,content:String(content),at:new Date().toISOString()});
 persist();
}
assistantBubble=function(text,user=false){
 sync();if(!ready||!project||ownProject()!==project)return;
 const c=active();if(!c?.messages.length&&root.querySelector(".pp-chat-empty"))root.replaceChildren();
 const out=originalBubble.apply(this,arguments);
 const node=root.lastElementChild;ownNode(node);
 append(user?"user":"assistant",text);
 return out;
};
// Preserve native proposals and their click handlers while this conversation
// is open. Persist only their final text, never executable markup or handlers.
if(typeof ppGroqShowProposal==="function"){
 const originalProposal=ppGroqShowProposal;
 ppGroqShowProposal=function(){
  sync();if(!ready||!project)return;
  const before=root.lastElementChild,c=active(),id=project,chatId=c?.id;
  const out=originalProposal.apply(this,arguments);
  const n=root.lastElementChild;
  if(n&&n!==before&&n.dataset.groqAction){
   ownNode(n);
   const capture=()=>{if(!n.isConnected||project!==id||active()?.id!==chatId)return;
    const state=n.dataset.groqAction||"";if(state==="pending")return;
    if(n.dataset.ppChatRecorded)return;n.dataset.ppChatRecorded="1";
    append("note",n.textContent.trim());observer.disconnect()};
   const observer=new MutationObserver(capture);observer.observe(n,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["data-groq-action"]});capture()
  }
  return out;
 };
}
sendChat=async function(){
 if(!await checkSession())return;
 sync();if(!ready||!project){if(saveError&&!loading){saveError=false;currentLoad=load(ownProject())}return}
 modelContext();return originalSend.apply(this,arguments)
};
send.onclick=sendChat;
function startNew(){
 if(!ready||!project||assistantState.busy||window.__ppGroqApplyingEdit)return;
 if(active()&&!active().messages.length)return;
 createChat();assistantState.sequence++;assistantState.history=[];draw();persist();input.focus()
}
function mount(){
 const head=document.querySelector(".assist .hrow");if(!head)return;
 const tools=document.createElement("div");tools.className="pp-chat-tools";
 newButton=document.createElement("button");newButton.id="ppAssistantNewChat";newButton.type="button";newButton.className="pp-chat-new";newButton.addEventListener("click",startNew);
 historyMenu=document.createElement("select");historyMenu.id="ppAssistantChatHistory";historyMenu.setAttribute("aria-label",tr("Chat history","История чатов"));
 historyMenu.addEventListener("change",()=>{if(!ready||assistantState.busy)return;store.active=historyMenu.value;assistantState.sequence++;draw();persist()});
 status=document.createElement("button");status.type="button";status.className="pp-chat-status";status.addEventListener("click",()=>{if(sessionInvalid){location.reload();return}if(ready&&saveError)persist();else if(!ready&&!loading){saveError=false;currentLoad=load(ownProject())}});
 tools.append(historyMenu,newButton,status);head.insertAdjacentElement("afterend",tools);
 const style=document.createElement("style");style.textContent=".assist .pp-chat-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 8px;flex-shrink:0}.assist .pp-chat-tools select,.assist .pp-chat-new{height:30px;border:1px solid var(--color-border,#d9d9d9);background:var(--color-surface,#fff);color:var(--color-text,#0d0d0d);border-radius:9999px;padding:0 10px;font:inherit;font-size:12px;min-width:0}.assist .pp-chat-tools select{flex:1;max-width:100%;text-overflow:ellipsis}.assist .pp-chat-new{flex:none;cursor:pointer}.assist .pp-chat-new:hover:not(:disabled){background:var(--color-background-primary-soft,#ededed)}.assist .pp-chat-tools :disabled{opacity:.5;cursor:not-allowed}.assist .pp-chat-status{border:0;background:none;color:var(--color-text-secondary,#666);padding:0;text-align:left;font:inherit;font-size:11px;width:100%;cursor:pointer}.assist .pp-chat-status:empty{display:none}.assist .pp-chat-empty{color:var(--color-text-secondary,#666);font-size:13px;line-height:1.55;padding:6px 0}.assist .pp-chat-note{color:var(--color-text-secondary,#666)}";document.head.append(style);
 // Native project opening may restore a stale legacy DOM. Do not copy it
 // into another conversation. The account-scoped store is authoritative.
 new MutationObserver(()=>{
  if(rendering)return;
  const id=ownProject();
  if(id!==project){sync();return}
  if(!root.children.length||[...root.children].some(n=>!ownedNodes.has(n))){if(ready||loading)draw()}
 }).observe(root,{childList:true});
 window.addEventListener("storage",()=>sync());
 window.addEventListener("focus",()=>{void checkSession()});
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void checkSession()});
 setInterval(()=>{sync();updateControls()},500);
 window.addEventListener("beforeunload",e=>{if(pending.size){e.preventDefault();e.returnValue=""}});
 draw();sync()
}
window.__PP_PRIVATE_CHAT_V1__={version:1,ready:()=>ready,project:()=>project,flush:()=>queue,chat:()=>active()?.id||null};
mount();
})();