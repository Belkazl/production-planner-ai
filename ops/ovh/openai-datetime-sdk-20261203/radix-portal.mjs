import React from "react";
import {Popover as OriginalPopover} from "radix-ui";
export * from "radix-ui";
// Keep the library's portal inside an open native modal when needed. Otherwise
// retain its normal document.body portal, so scrollable tables cannot clip it.
let topLayer=null;
function remember(event){
 const target=event.target;
 if(target instanceof Element&&target.closest(".pp-dt-root"))topLayer=target.closest("dialog:modal,[popover]:popover-open");
}
document.addEventListener("pointerdown",remember,true);
document.addEventListener("focusin",remember,true);
const Portal=props=>{
 const layer=topLayer?.isConnected&&topLayer.matches("dialog:modal,[popover]:popover-open")?topLayer:
   [...document.querySelectorAll("dialog:modal")].at(-1);
 return React.createElement(OriginalPopover.Portal,{...props,container:props.container||layer||undefined});
};
export const Popover={...OriginalPopover,Portal};
