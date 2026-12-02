import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
function transform(html){
 if(typeof html!=="string"||html.includes("PP_SHARED_WORKSPACE_SURFACE_V1")||!html.includes("PP_PRODUCTION_SDK_SURFACES_V1"))return html;
 const marker='<style id="ppProductionSdkSurfacesStyle">',a=html.indexOf(marker),b=html.indexOf("</style>",a+marker.length);
 if(a<0||b<=a)throw Error("Production surface source missing");
 const css=html.slice(a+marker.length,b);
 const match=css.match(/#sectionView\.pp-sdk-production-editor,\s*:not\(body\):has\([^\n]+\)\s*\{([^}]+)\}/);
 if(!match||!match[1].includes("background:var(--color-surface-secondary)!important;"))throw Error("Production surface token source missing");
 const declarations=match[1].split(";").map(x=>x.trim()).filter(x=>/^(color-scheme:|--color-surface-secondary:|--gray-50:|--gray-100:)/.test(x)).join(";\n");
 if(!declarations.includes("--gray-50:")||!declarations.includes("--gray-100:"))throw Error("Production background dependencies missing");
 const shared="/* PP_SHARED_WORKSPACE_SURFACE_V1 */\n"+
 "body:has(.top.pp-sdk-header),\n"+
 "#sectionView,#planView,#ppDocumentsView,\n"+
 ':not(body):has(> :is(#sectionView,#planView,#ppDocumentsView):not([hidden]):not([style*="display: none"]):not([style*="display:none"])),\n'+
 "body.projects-mode :is(main,section,div):has(.pm-card):not(.pm-card):not(:has(.top,.side,.assist)) {\n"+
 declarations+";\nbackground:var(--color-surface-secondary)!important;\n}\n"+
 ".top.pp-sdk-header .nav>span[data-pp-sdk-current],\n"+
 ".top.pp-sdk-header .nav>span[data-pp-sdk-current]:hover {\n"+
 " background:var(--gray-1000,#0d0d0d)!important;\n color:var(--gray-0,#fff)!important;\n}\n"+
 ".top.pp-sdk-header .nav>span[data-pp-sdk-current] * {\n color:inherit!important;\n}\n"+
 ".top.pp-sdk-header .nav>span[data-pp-sdk-current]::after {\n color:inherit!important;\n}\n";
 if(html.split("</head>").length!==2)throw Error("Workspace surface HTML anchor");
 return html.replace("</head>",()=>'<style id="ppSharedWorkspaceSurfaceStyle">'+shared+'</style></head>');
}
export function patchPreview(html){return transform(html)}
export function patchSource(source){
 const anchor="const assistantHtml=";
 assert(source.includes("PP_PRODUCTION_SDK_SURFACES_V1")&&source.includes("PP_HEADER_SIDEBAR_SDK_V1"),"Existing SDK surface and header required");
 assert(!source.includes("PP_SHARED_WORKSPACE_SURFACE_V1"),"Already installed");
 assert.equal(source.split(anchor).length,2,"Authenticated page assignment");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));assert(lines[i].trimEnd().endsWith(";"));
 lines[i]=lines[i].replace(anchor,anchor+"ppSharedWorkspaceSurfacePage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppSharedWorkspaceSurfacePage(html){return ("+transform.toString()+")(html);}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
