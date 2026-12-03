(function(){
 function installLoginLanguageSdkSelect(){
 "use strict";
 if(window.__PP_LOGIN_LANGUAGE_SDK_SELECT__)return;
 const select=document.getElementById("ppLanguageSelect");
 const scope=document.getElementById("ppLanguageControl")||select?.closest(".pp-language-control");
 if(!select||!scope)return;
 const existing=select.nextElementSibling;
 if(existing?.classList.contains("pp-sdk-SelectControl")){window.__PP_LOGIN_LANGUAGE_SDK_SELECT__=true;return;}
 window.__PP_LOGIN_LANGUAGE_SDK_SELECT__=true;
 const make=(tag,cls)=>{const el=document.createElement(tag);if(cls)el.className=cls;return el};
 const svg=(path,cls,viewBox)=>{
  const el=document.createElementNS("http://www.w3.org/2000/svg","svg");
  el.setAttribute("class",cls);el.setAttribute("viewBox",viewBox);el.setAttribute("fill","none");el.setAttribute("aria-hidden","true");
  const p=document.createElementNS(el.namespaceURI,"path");
  p.setAttribute("d",path);p.setAttribute("stroke","currentColor");p.setAttribute("stroke-width","1.5");p.setAttribute("stroke-linecap","round");p.setAttribute("stroke-linejoin","round");el.append(p);return el;
 };
 const trigger=make("span","pp-sdk-SelectControl");
 trigger.id="pp-sdk-login-language-trigger";
 trigger.setAttribute("role","combobox");
 trigger.setAttribute("aria-haspopup","listbox");
 trigger.setAttribute("aria-expanded","false");
 trigger.setAttribute("aria-label",select.getAttribute("aria-label")||"Language");
 trigger.setAttribute("aria-disabled","false");
 trigger.setAttribute("data-size","xl");
 trigger.setAttribute("data-variant","outline");
 trigger.setAttribute("data-pill","");
 trigger.setAttribute("data-selected","true");
 trigger.setAttribute("data-pp-shared-select","language");
 trigger.tabIndex=0;
 const text=make("span","pp-sdk-TriggerText");
 const indicator=make("span","pp-sdk-IndicatorWrapper");
 indicator.append(svg("M1 1l4.5 4 4.5-4","pp-sdk-DropdownIcon pp-sdk-DropdownIconChevron","0 0 11 6"));
 trigger.append(text,indicator);
 select.classList.add("pp-sdk-native-select");
 select.tabIndex=-1;
 select.setAttribute("aria-hidden","true");
 select.insertAdjacentElement("afterend",trigger);
 const menu=make("div","pp-sdk-MenuList");
 menu.id="pp-sdk-login-language-options";
 menu.setAttribute("popover","manual");
 menu.setAttribute("role","listbox");
 menu.setAttribute("aria-label",select.getAttribute("aria-label")||"Language");
 trigger.setAttribute("aria-controls",menu.id);
 const inner=make("div","pp-sdk-MenuInner");
 inner.tabIndex=-1;
 const options=make("div","pp-sdk-OptionsList");
 inner.append(options);menu.append(inner);document.body.append(menu);
 let highlighted=Math.max(0,[...select.options].findIndex(o=>o.value===select.value));
 let isOpen=false;
 const optionNodes=[];
 function selectedIndex(){return Math.max(0,[...select.options].findIndex(o=>o.value===select.value))}
 function refresh(){
  const idx=selectedIndex(),option=select.options[idx];
  text.textContent=option?.textContent?.trim()||select.value;
  trigger.setAttribute("data-selected",option?"true":"false");
  optionNodes.forEach((node,i)=>{
   const selected=i===idx,highlight=i===highlighted;
   node.toggleAttribute("data-selected",selected);
   node.toggleAttribute("data-highlight",highlight&&isOpen);
   node.setAttribute("aria-selected",selected?"true":"false");
  });
 }
 function buildOptions(){
  options.replaceChildren();optionNodes.length=0;
  [...select.options].forEach((option,index)=>{
   const node=make("div","pp-sdk-Option");
   node.id="pp-sdk-login-language-option-"+index;
   node.setAttribute("role","option");node.setAttribute("aria-selected",option.value===select.value?"true":"false");
   const press=make("div","pp-sdk-PressableInner"),row=make("div","pp-sdk-OptionInner");
   row.append(svg("M3 8l3 3 7-7","pp-sdk-OptionCheck","0 0 16 16"));
   const label=make("span");label.textContent=option.textContent?.trim()||option.value;
   row.append(label);press.append(row);node.append(press);
   node.addEventListener("pointermove",()=>{highlighted=index;refresh()});
   node.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();choose(index)});
   options.append(node);optionNodes.push(node);
  });
  refresh();
 }
 function position(){
  const r=trigger.getBoundingClientRect();
  const spacing=getComputedStyle(menu).getPropertyValue("--spacing").trim();
  const unit=spacing.endsWith("rem")?parseFloat(spacing)*parseFloat(getComputedStyle(document.documentElement).fontSize):parseFloat(spacing)||4;
  const width=Math.max(r.width,110);
  menu.style.setProperty("--pp-sdk-trigger-width",width+"px");
  menu.style.left=Math.max(unit,Math.min(r.left,innerWidth-width-unit))+"px";
  const height=menu.getBoundingClientRect().height||Math.min(160,optionNodes.length*38+16);
  menu.style.top=Math.max(unit,r.bottom+unit+height<=innerHeight?r.bottom+unit:r.top-height-unit)+"px";
 }
 function open(){
  if(isOpen)return;
  isOpen=true;highlighted=selectedIndex();refresh();position();
  if(typeof menu.showPopover==="function")menu.showPopover();else menu.style.display="block";
  trigger.setAttribute("aria-expanded","true");
  trigger.setAttribute("data-state","open");
  trigger.setAttribute("aria-controls",menu.id);
  trigger.setAttribute("aria-activedescendant",optionNodes[highlighted]?.id||"");
 }
 function close(restoreFocus=false){
  if(!isOpen)return;
  isOpen=false;
  try{if(typeof menu.hidePopover==="function"&&menu.matches(":popover-open"))menu.hidePopover();else menu.style.display="none"}catch{menu.style.display="none"}
  trigger.setAttribute("aria-expanded","false");
  trigger.removeAttribute("data-state");
  trigger.removeAttribute("aria-activedescendant");
  refresh();
  if(restoreFocus)trigger.focus({preventScroll:true});
 }
 function choose(index){
  const option=select.options[index];if(!option)return;
  select.value=option.value;
  select.dispatchEvent(new Event("input",{bubbles:true}));
  select.dispatchEvent(new Event("change",{bubbles:true}));
  close(true);
 }
 function move(delta){
  if(!isOpen)open();
  highlighted=(highlighted+delta+optionNodes.length)%optionNodes.length;
  refresh();trigger.setAttribute("aria-activedescendant",optionNodes[highlighted]?.id||"");
  optionNodes[highlighted]?.scrollIntoView({block:"nearest"});
 }
 trigger.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();isOpen?close():open()});
 trigger.addEventListener("keydown",event=>{
  if(event.key==="ArrowDown"){event.preventDefault();move(1)}
  else if(event.key==="ArrowUp"){event.preventDefault();move(-1)}
  else if(event.key==="Home"){event.preventDefault();if(!isOpen)open();highlighted=0;refresh()}
  else if(event.key==="End"){event.preventDefault();if(!isOpen)open();highlighted=optionNodes.length-1;refresh()}
  else if(event.key==="Enter"||event.key===" "){event.preventDefault();isOpen?choose(highlighted):open()}
  else if(event.key==="Escape"){event.preventDefault();close(true)}
  else if(event.key==="Tab")close();
 });
 document.addEventListener("pointerdown",event=>{
  if(isOpen&&!menu.contains(event.target)&&!trigger.contains(event.target))close();
 },true);
 window.addEventListener("resize",()=>{if(isOpen)position()},{passive:true});
 window.addEventListener("scroll",()=>{if(isOpen)position()},{passive:true,capture:true});
 select.addEventListener("change",refresh);
 buildOptions();
 }
 installLoginLanguageSdkSelect();
 if(!window.__PP_LOGIN_LANGUAGE_SDK_SELECT__){
  const observer=new MutationObserver(()=>{
   installLoginLanguageSdkSelect();
   if(window.__PP_LOGIN_LANGUAGE_SDK_SELECT__)observer.disconnect();
  });
  observer.observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>{installLoginLanguageSdkSelect();if(window.__PP_LOGIN_LANGUAGE_SDK_SELECT__)observer.disconnect()},{once:true});
 }
})();
