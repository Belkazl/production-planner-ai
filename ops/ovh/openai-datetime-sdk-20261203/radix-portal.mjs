import React from "react";
import {Popover as OriginalPopover} from "radix-ui";
export * from "radix-ui";
// Explicit isolated portal containers eliminate the global :has() selector
// that forced style invalidation across unrelated Gantt DOM changes.
const containers=new WeakMap();
let topLayer=null;
function remember(event){
 const target=event.target;
 if(target instanceof Element&&target.closest(".pp-dt-root"))topLayer=target.closest("dialog:modal,[popover]:popover-open");
}
document.addEventListener("pointerdown",remember,true);
document.addEventListener("focusin",remember,true);
function containerFor(parent){
 let container=containers.get(parent);
 if(!container?.isConnected){
  container=document.createElement("div");
  container.className="pp-dt-portal";
  container.dataset.theme="light";
  parent.append(container);
  containers.set(parent,container);
 }
 return container;
}
const Portal=props=>{
 const layer=topLayer?.isConnected&&topLayer.matches("dialog:modal,[popover]:popover-open")?topLayer:document.querySelector("dialog:modal");
 return React.createElement(OriginalPopover.Portal,{...props,container:containerFor(props.container||layer||document.body)});
};
// Only SDK numeric Select menus pass these custom properties. Mark their
// popup content explicitly so integration CSS never affects other popovers.
const Content=React.forwardRef((props,ref)=>{
 const numeric=props.style&&Object.keys(props.style).some(k=>k.startsWith("--select-list-"));
 return React.createElement(OriginalPopover.Content,{
  ...props,ref,className:[props.className,numeric?"pp-dt-time-options-menu":null].filter(Boolean).join(" ")
 });
});
export const Popover={...OriginalPopover,Portal,Content};
