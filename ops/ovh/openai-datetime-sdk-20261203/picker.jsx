import "./foundation.css";
import React,{useEffect,useMemo,useState} from "react";
import {createRoot} from "react-dom/client";
import {DateTime,Settings} from "luxon";
import {DatePicker} from "@openai/apps-sdk-ui/components/DatePicker";
import {Popover} from "@openai/apps-sdk-ui/components/Popover";
import {Select} from "@openai/apps-sdk-ui/components/Select";
import {SelectControl} from "@openai/apps-sdk-ui/components/SelectControl";
import {Button} from "@openai/apps-sdk-ui/components/Button";
import {Clock} from "@openai/apps-sdk-ui/components/Icon";

const SELECTOR='input:is([type="date"],[type="time"],[type="datetime-local"])';
const entries=new Map();
const tracked=new Set(),dirty=new Set(),hostOwners=new WeakMap(),observedValues=new WeakMap();
const stats={fullScans:0,reconciles:0,checked:0,renders:0,mounts:0,retired:0};
const isPickerInput=node=>node instanceof HTMLInputElement&&node.matches(SELECTOR);
const mustKeepValue=input=>input.required||/^ppPlanningStart(Date|Time)$/.test(input.id)||!!input.closest("[data-pp-weekly-calendar]");
const pad=n=>String(n).padStart(2,"0");
const options=n=>Array.from({length:n},(_,i)=>({label:pad(i),value:pad(i)}));
const hours=options(24),minutes=options(60);
const TimeOption=({label})=><span className="pp-dt-time-option-label">{label}</span>;
const locale=()=>/^ru/i.test(document.getElementById("ppLanguageSelect")?.value||document.documentElement.lang)?"ru":"en-GB";
const ru=lang=>lang==="ru";
const localDate=lang=>DateTime.local().setLocale(lang).toISODate();
const validDate=(value,lang)=>{if(!value)return null;const d=DateTime.fromISO(value.split("T")[0],{locale:lang});return d.isValid?d:null;};
const asTime=value=>String(value||"").split("T").pop();
function accessibleName(input,lang){
 const direct=input.getAttribute("aria-label")||input.getAttribute("title");
 if(direct)return direct;
 const label=Array.from(input.labels||[]).map(l=>Array.from(l.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join(" ").trim()).filter(Boolean).join(" ");
 if(label)return label;
 const cell=input.closest("td"),table=cell?.closest("table");
 const th=cell&&table?.querySelector("thead tr:last-child")?.children[cell.cellIndex];
 if(th?.textContent.trim())return th.textContent.trim();
 if(input.id)return input.id.replace(/([a-z])([A-Z])/g,"$1 $2");
 return input.type==="time"?(ru(lang)?"Время":"Time"):(ru(lang)?"Дата":"Date");
}
function getSnapshot(input){
 const lang=locale();
 const disabled=input.matches(":disabled")||input.readOnly;
 return {value:input.value,type:input.type,min:input.min,max:input.max,step:input.step,required:mustKeepValue(input),
  disabled,lang,name:accessibleName(input,lang)};
}
function TimePicker({id,value,disabled,clearable,lang,name,seconds,onChange}){
 const [open,setOpen]=useState(false);
 const [draft,setDraft]=useState(["00","00","00"]);
 const [message,setMessage]=useState("");
 const start=next=>{
  if(next){
   const parts=value?.split(":")||[];
   setDraft([parts[0]||"00",parts[1]||"00",parts[2]?.split(".")[0]||"00"]);
   setMessage("");
  }
  setOpen(next&&!disabled);
 };
 useEffect(()=>{setOpen(false)},[value,disabled]);
 const apply=()=>{
  const next=draft.slice(0,seconds?3:2).join(":");
  if(onChange(next)){setOpen(false);setMessage("")}
  else setMessage(ru(lang)?"Выберите допустимое время.":"Select a valid time.");
 };
 const title=ru(lang)?"Выбор времени":"Select time";
 return <Popover open={open} onOpenChange={start}>
  <Popover.Trigger>
   <SelectControl id={id} className="pp-dt-time-trigger" aria-label={name}
     size="xl" variant="outline" pill block selected={!!value} disabled={disabled}
     StartIcon={Clock} dropdownIconType="none"
     onClearClick={clearable?()=>onChange(""):undefined}>
    <span className="tabular-nums">{value?(seconds?value.slice(0,8):value.slice(0,5)):"HH:mm"}</span>
   </SelectControl>
  </Popover.Trigger>
  <Popover.Content minWidth={seconds?280:236} align="start" sideOffset={8} className="pp-dt-time-panel">
   <div className="pp-dt-time-content" aria-label={title}>
    <div className="pp-dt-time-heading">{title}</div>
    <div className="pp-dt-time-select-row">
     {[(ru(lang)?"Часы":"Hour"),(ru(lang)?"Минуты":"Minute"),(ru(lang)?"Секунды":"Second")].slice(0,seconds?3:2).map((text,index)=>
      <div className="pp-dt-time-part" key={index}>
       <div className="pp-dt-time-label" id={id+"-label-"+index}>{text}</div>
       <Select id={id+"-part-"+index} options={index===0?hours:minutes}
        value={draft[index]} onChange={option=>setDraft(old=>old.map((x,i)=>i===index?option.value:x))}
        size="xl" variant="outline" pill block dropdownIconType="chevronDown"
        listWidth={180} listMinWidth={180} listMaxWidth={180} align="start" alignOffset={0}
        optionClassName="pp-dt-time-option" OptionView={TimeOption} triggerClassName={"pp-dt-time-part-"+index}
        searchPlaceholder={ru(lang)?"Поиск":"Search"}/>
      </div>
     )}
    </div>
    {message&&<div role="alert" className="pp-dt-message">{message}</div>}
    <Button className="pp-dt-apply" color="primary" variant="solid" pill size="xl" block onClick={apply}>{ru(lang)?"Применить":"Apply"}</Button>
   </div>
  </Popover.Content>
 </Popover>;
}
function Picker({entry,snapshot}){
 const {input,id}=entry;
 const {value,type,min,max,step,required,disabled,lang,name}=snapshot;
 const [error,setError]=useState("");
 const hasDate=type!=="time",hasTime=type!=="date",combined=type==="datetime-local";
 const date=useMemo(()=>validDate(value,lang),[value,lang]);
 const bounds=useMemo(()=>{
  const a=validDate(min,lang)?.startOf("day"),b=validDate(max,lang)?.endOf("day");
  return a&&b&&a.toMillis()>=b.toMillis()?{}:{min:a||undefined,max:b||undefined};
 },[min,max,lang]);
 const time=value&&hasTime?asTime(value):"";
 const withSeconds=hasTime&&((step==="any"&&time.length>5)||(Number(step)>0&&Number(step)<60)||time.length>5);
 function commit(next){
  if(!input.isConnected||input.matches(":disabled")||input.readOnly)return false;
  const probe=input.cloneNode(false);
  probe.value=next;
  // Validate using the native control's actual type, step, range and required rules.
  if((!next&&required)||(next&&probe.value==="")||!probe.validity.valid){
   setError(ru(lang)?"Недопустимое значение.":"Choose a valid value.");
   return false;
  }
  setError("");
  if(input.value!==probe.value){
   const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
   setter.call(input,probe.value);
   input.dispatchEvent(new Event("input",{bubbles:true}));
   input.dispatchEvent(new Event("change",{bubbles:true}));
  }
  schedule(input);
  return true;
 }
 function chooseDate(next){
  if(!next){commit("");return}
  const day=next.toISODate();
  if(!combined){commit(day);return}
  let clock=time||"00:00";
  if(!time&&min?.startsWith(day+"T"))clock=asTime(min);
  commit(day+"T"+clock);
 }
 function chooseTime(next){
  if(!next)return commit("");
  if(!combined)return commit(next);
  const day=date?.toISODate()||validDate(min,lang)?.toISODate()||localDate(lang);
  return commit(day+"T"+next);
 }
 useEffect(()=>{
  Settings.defaultLocale=lang;
  const dateTrigger=entry.host.querySelector(".pp-dt-date-trigger");
  if(dateTrigger)dateTrigger.setAttribute("aria-label",combined?name+" · "+(ru(lang)?"Дата":"Date"):name);
  // Hide the native picker only when React has successfully painted its replacement.
  entry.ready=true;
  entry.host.dataset.ready="1";
  input.dataset.ppDtNative="1";
  input.tabIndex=-1;
  input.setAttribute("aria-hidden","true");
  if(entry.wrapper)entry.wrapper.dataset.ppDtWrapper="1";
 },[snapshot]);
 return <>
  {hasDate&&<DatePicker id={id+"-date"} value={date} {...bounds} onChange={chooseDate}
   size="xl" variant="outline" pill block disabled={disabled} clearable={!required}
   placeholder="DD.MM.YYYY" triggerDateFormat="dd.MM.yyyy" triggerClassName="pp-dt-date-trigger"
   triggerShowIcon dropdownIconType="none" align="start"/>}
  {hasTime&&<TimePicker id={id+"-time"} value={time} disabled={disabled} clearable={!required&&!combined}
   lang={lang} name={combined?name+" · "+(ru(lang)?"Время":"Time"):name}
   seconds={withSeconds} onChange={chooseTime}/>}
  {error&&<span role="alert" className="pp-dt-error">{error}</span>}
 </>;
}
class PickerBoundary extends React.Component{
 constructor(props){super(props);this.state={failed:false}}
 static getDerivedStateFromError(){return {failed:true}}
 componentDidCatch(error){console.error("PP_DATE_TIME_SDK_RENDER_FAILED",String(error));this.props.entry.failed=true;restoreNative(this.props.entry)}
 render(){return this.state.failed?null:this.props.children}
}
let serial=0,queued=false,observer=null,resize=null,timer=null;
function restoreNative(entry){
 const {input,host,wrapper}=entry;
 delete input.dataset.ppDtNative;
 if(entry.oldTab===null)input.removeAttribute("tabindex");else input.setAttribute("tabindex",entry.oldTab);
 if(entry.oldAria===null)input.removeAttribute("aria-hidden");else input.setAttribute("aria-hidden",entry.oldAria);
 if(wrapper?.dataset.ppDtWrapper)delete wrapper.dataset.ppDtWrapper;
 delete host.dataset.ready;
 host.hidden=true;
 entry.ready=false;
}
function retire(entry){
 restoreNative(entry);
 entry.input.removeEventListener("invalid",entry.invalid);
 entry.input.removeEventListener("click",entry.nativeClick);
 entry.input.removeEventListener("focus",entry.nativeFocus);
 try{entry.root.unmount()}catch{}
 hostOwners.delete(entry.host);
 entry.host.remove();
 entries.delete(entry.input);
 stats.retired++;
}
function nativeVisible(input){
 return input.isConnected&&!input.hidden&&getComputedStyle(input).display!=="none"&&
  (input.getClientRects().length>0||input.parentElement?.getClientRects().length>0);
}
function mount(input){
 const host=document.createElement("span");
 host.className="pp-dt-root";
 host.dataset.theme="light";
 host.dataset.kind=input.type;
 const width=input.getBoundingClientRect().width;
 host.style.setProperty("--pp-dt-width",Math.max(input.type==="datetime-local"?248:input.type==="date"?148:112,Math.round(width||0))+"px");
 host.addEventListener("click",e=>{if(host.closest("label"))e.preventDefault()});
 const wrapper=input.parentElement?.classList.contains("pp-sdk-InputContainer")?input.parentElement:null;
 const entry={input,host,wrapper,id:"pp-dt-"+(++serial),oldTab:input.getAttribute("tabindex"),oldAria:input.getAttribute("aria-hidden"),signature:null,ready:false,failed:false};
 entry.nativeClick=e=>{if(entry.ready){e.preventDefault();host.querySelector("[role=button]")?.focus()}};
 entry.nativeFocus=()=>{if(entry.ready)host.querySelector("[role=button]")?.focus()};
 entry.invalid=()=>{if(entry.ready)host.querySelector("[role=button]")?.focus()};
 input.addEventListener("click",entry.nativeClick);
 input.addEventListener("focus",entry.nativeFocus);
 input.addEventListener("invalid",entry.invalid);
 hostOwners.set(host,input);
 input.after(host);
 entry.root=createRoot(host);
 entries.set(input,entry);
 stats.mounts++;
 return entry;
}
function sync(){
 queued=false;
 const work=[...dirty];dirty.clear();
 if(!work.length)return;
 stats.reconciles++;
 for(const input of work){
  stats.checked++;
  let entry=entries.get(input);
  if(!input.isConnected||!isPickerInput(input)){
   if(entry)retire(entry);
   tracked.delete(input);resize?.unobserve(input);observedValues.delete(input);
   continue;
  }
  observedValues.set(input,input.value);
  if(entry&&entry.host.dataset.kind!==input.type){retire(entry);entry=null}
  if(entry?.failed)continue;
  const visible=nativeVisible(input);
  if(!visible){if(entry&&!entry.host.hidden)entry.host.hidden=true;continue}
  if(!entry)entry=mount(input);
  const parent=input.parentElement,wrapper=parent?.classList.contains("pp-sdk-InputContainer")?parent:null;
  if(entry.wrapper!==wrapper){
   if(entry.wrapper)delete entry.wrapper.dataset.ppDtWrapper;
   entry.wrapper=wrapper;
   if(wrapper&&entry.ready)wrapper.dataset.ppDtWrapper="1";
  }
  if(input.nextElementSibling!==entry.host)input.after(entry.host);
  if(entry.host.hidden)entry.host.hidden=false;
  const snapshot=getSnapshot(input),signature=JSON.stringify(snapshot);
  if(signature!==entry.signature){
   entry.signature=signature;stats.renders++;
   entry.root.render(<PickerBoundary entry={entry}><Picker entry={entry} snapshot={snapshot}/></PickerBoundary>);
  }
 }
}
function schedule(input){
 if(input)dirty.add(input);else for(const i of tracked)dirty.add(i);
 if(dirty.size&&!queued){queued=true;requestAnimationFrame(sync)}
}
function track(input){
 if(!isPickerInput(input))return;
 if(!tracked.has(input)){
  tracked.add(input);observedValues.set(input,input.value);
  resize?.observe(input);
 }
 schedule(input);
}
function visitInputs(node,fn){
 if(!(node instanceof Element))return;
 if(isPickerInput(node)){fn(node);return}
 // Unrelated chart bars and labels are leaf elements. Do not query their
 // subtrees, and never query the entire document after initialization.
 if(node.childElementCount===0||node.classList.contains("pp-dt-root")||node.classList.contains("pp-dt-portal"))return;
 for(const el of node.getElementsByTagName("input"))if(isPickerInput(el))fn(el);
}
function start(){
 if(window.__PP_DATE_TIME_SDK__?.installed)return;
 window.__PP_DATE_TIME_SDK__={installed:true,version:"openai-apps-sdk-ui-0.2.2-incremental-v5",
  scan:()=>schedule(),stats:()=>({...stats,tracked:tracked.size,active:entries.size}),
  inspect:()=>[...entries.values()].map(e=>({type:e.input.type,id:e.input.id,ready:e.ready,failed:e.failed,value:e.input.value}))};
 resize=new ResizeObserver(records=>{for(const r of records)if(tracked.has(r.target))schedule(r.target)});
 observer=new MutationObserver(records=>{
  for(const m of records){
   if(m.type==="attributes"){
    const input=m.target;
    if(m.attributeName==="lang"&&input===document.documentElement){schedule();continue}
    if(isPickerInput(input))track(input);
    else if(tracked.has(input))schedule(input);
    else if(input.tagName==="FIELDSET"&&m.attributeName==="disabled")visitInputs(input,track);
    continue;
   }
   if(m.target instanceof Element&&m.target.closest(".pp-dt-root,.pp-dt-portal"))continue;
   for(const node of m.addedNodes)visitInputs(node,track);
   for(const node of m.removedNodes){
    if(node instanceof Element&&hostOwners.has(node))schedule(hostOwners.get(node));
    visitInputs(node,input=>{if(tracked.has(input))schedule(input)});
   }
  }
 });
 observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["type","disabled","readonly","min","max","step","required","value","hidden","lang"]});
 for(const name of ["input","change"])document.addEventListener(name,event=>{
  if(isPickerInput(event.target))track(event.target);
  else if(event.target?.id==="ppLanguageSelect")schedule();
 },true);
 document.addEventListener("reset",()=>requestAnimationFrame(()=>schedule()),true);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)schedule()});
 // Existing app code sometimes sets input.value without dispatching events.
 // Poll only the already-known value strings; no selector, style or layout
 // queries and no React updates when values remain unchanged.
 timer=setInterval(()=>{
  if(document.hidden)return;
  for(const input of tracked)if(!input.isConnected||input.value!==observedValues.get(input))schedule(input);
 },500);
 stats.fullScans++;
 for(const input of document.querySelectorAll(SELECTOR))track(input);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
