import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const css="\n/* PP_NAV_ZOOM_ALIGNMENT_V1: preserve the SDK controls, remove legacy group chrome. */\n#planView .zoom:has(> #zoomOut):has(> #zoomLabel):has(> #zoomIn),\n#planView .pp3-zoom {\n display:inline-flex!important;align-items:center!important;justify-content:center!important;\n gap:var(--spacing,4px)!important;padding:0!important;border:0!important;\n outline:0!important;box-shadow:none!important;background:transparent!important;\n border-radius:0!important;box-sizing:border-box;\n}\n#planView .zoom > :is(#zoomOut,#zoomLabel,#zoomIn),\n#planView .pp3-zoom > :is(button,span) {\n display:inline-flex!important;align-items:center!important;justify-content:center!important;\n flex:0 0 auto;margin:0!important;box-sizing:border-box;\n line-height:var(--font-text-sm-line-height,20px)!important;\n}\n.top.pp-sdk-header .nav > span,\n#planView .tabs > :is(div,button) {\n display:inline-flex!important;align-items:center!important;justify-content:center!important;\n box-sizing:border-box;min-height:var(--control-size-xl,40px)!important;\n padding-block:0!important;\n line-height:var(--font-text-sm-line-height,20px)!important;\n text-align:center;\n}\n#planView .tabs > :is(div,button) {\n height:auto!important;align-self:stretch;\n}\n.top.pp-sdk-header .nav > span > .pp-i18n-route-label,\n#planView .tabs > :is(div,button) > .pp-i18n-route-label {\n display:inline-flex!important;align-items:center!important;justify-content:center!important;\n align-self:center;max-width:100%;margin:0!important;padding:0!important;\n line-height:var(--font-text-sm-line-height,20px)!important;\n font-weight:inherit!important;vertical-align:middle;\n}\nhtml[lang=\"en\"] .top.pp-sdk-header .nav > span > .pp-i18n-route-label::after,\nhtml[lang=\"en\"] #planView .tabs > :is(div,button) > .pp-i18n-route-label::after {\n display:block!important;\n font-size:var(--font-text-sm-size,14px)!important;\n line-height:var(--font-text-sm-line-height,20px)!important;\n margin:0!important;padding:0!important;\n}\n";
function transform(html,css){
 if(typeof html!=="string"||html.includes("PP_NAV_ZOOM_ALIGNMENT_V1"))return html;
 if(!html.includes("PP_SHARED_PLANNER_SELECTS_V1")||!html.includes("PP_HEADER_SIDEBAR_SDK_V1"))return html;
 if(html.split("</head>").length!==2)throw Error("Navigation alignment HTML anchor");
 return html.replace("</head>",()=>'<style id="ppNavZoomAlignmentStyle">'+css+"</style></head>");
}
export function patchPreview(html){return transform(html,css)}
export function patchSource(source){
 const anchor="const assistantHtml=";
 assert(source.includes("PP_SHARED_PLANNER_SELECTS_V1")&&source.includes("PP_HEADER_SIDEBAR_SDK_V1"),"Existing authenticated SDK prerequisites missing");
 assert(!source.includes("PP_NAV_ZOOM_ALIGNMENT_V1"),"Already installed");
 assert.equal(source.split(anchor).length,2,"Authenticated page assignment");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));
 assert(lines[i].trimEnd().endsWith(";"));
 lines[i]=lines[i].replace(anchor,anchor+"ppNavZoomAlignmentPage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppNavZoomAlignmentPage(html){return ("+transform.toString()+")(html,"+JSON.stringify(css)+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
