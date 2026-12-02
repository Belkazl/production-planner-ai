import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
// Use the existing pinned Apps SDK foreground and surface tokens for the
// solid active state. The rail, layout, icon spacing and hover remain intact.
const css=`
.side.pp-sdk-sidebar .item.active,
.side.pp-sdk-sidebar .item.active:hover {
  background:var(--gray-1000,#0d0d0d)!important;
  color:var(--gray-0,#fff)!important;
}
.side.pp-sdk-sidebar .item.active :is([data-pp-solar-holder],svg,.pp-i18n-route-label),
.side.pp-sdk-sidebar .item.active .pp-i18n-route-label::after {
  color:inherit!important;
}
`;
function transform(html,css){
 if(typeof html!=="string"||!html.includes("PP_SIDEBAR_ICON_GAP_V1")||html.includes("PP_SIDEBAR_ACTIVE_SOLID_V1"))return html;
 if(html.split("</head>").length!==2)throw Error("Sidebar active style HTML anchor");
 return html.replace("</head>",()=>'<style id="ppSidebarActiveSolidStyle">/* PP_SIDEBAR_ACTIVE_SOLID_V1 */\n'+css+"</style></head>");
}
export function patchPreview(html){return transform(html,css)}
export function patchSource(source){
 const anchor="function ppSidebarIconGapPage(html){";
 assert(source.includes("PP_SIDEBAR_ICON_GAP_V1")&&source.includes("PP_HEADER_SIDEBAR_SDK_V1"),"Existing sidebar styles must be present");
 assert(!source.includes("PP_SIDEBAR_ACTIVE_SOLID_V1"),"Already installed");
 assert.equal(source.split(anchor).length,2,"Existing sidebar transform");
 const renamed=source.replace(anchor,"function ppSidebarIconGapOriginalPage(html){");
 return renamed+"\nfunction ppSidebarIconGapPage(html){return ("+transform.toString()+")(ppSidebarIconGapOriginalPage(html),"+JSON.stringify(css)+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
