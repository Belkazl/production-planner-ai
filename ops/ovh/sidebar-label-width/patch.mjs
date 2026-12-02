import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

/* Keep the existing SDK typography and the verified 4px icon-to-label gap.
   Reserve enough space for complete English and Cyrillic navigation labels. */
const css=String.raw`
.side.pp-sdk-sidebar .item,
.side.pp-sdk-sidebar .item .pp-i18n-route-label,
.side.pp-sdk-sidebar .item .pp-i18n-route-label::after {
 white-space:nowrap!important;
 overflow-wrap:normal!important;
 word-break:normal!important;
}
.side.pp-sdk-sidebar .item .pp-i18n-route-label{
 min-width:max-content!important;
 max-width:none!important;
}
.side.pp-sdk-sidebar .item .pp-i18n-route-label::after{
 max-width:none!important;
}
`;

function transform(html,css){
 if(typeof html!=="string"||!html.includes("PP_SIDEBAR_ICON_GAP_V1")||html.includes('id="ppSidebarLabelWidthStyle"'))return html;
 // Only change the first track of the existing shell's CSS grid. Keep
 // assistant/main tracks, media breakpoints and project-mode rules intact.
 // English gets a 96px rail; Cyrillic gets 112px, including native padding.
 const width="var(--pp-sdk-nav-width, 112px)";
 let count=0;
 const updated=html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,block=>block.replace(/([^{};]+)\{([^{}]*)\}/g,(rule,selector,body)=>{
  if(!/(?:^|[\s>+~])\.shell(?:$|[\s:.\[>+~])/.test(selector.trim())||!/(?:^|;)\s*grid-template-columns\s*:\s*(?:72|82)px\b/.test(body))return rule;
  count++;
  return selector+"{"+body.replace(/((?:^|;)\s*grid-template-columns\s*:\s*)(?:72|82)px\b/,(m,a)=>a+width)+"}";
 }));
 if(count<2)throw Error("Existing shell grid contract changed: "+count);
 if(updated.split("</head>").length!==2)throw Error("Sidebar label CSS insertion anchor");
 return updated.replace("</head>",()=>'<style id="ppSidebarLabelWidthStyle">/* PP_SIDEBAR_LABEL_WIDTH_V1 */\nhtml{--pp-sdk-nav-width:112px}html[lang="en"]{--pp-sdk-nav-width:96px}\n'+css+"</style></head>");
}
export function patchPreview(html){return transform(html,css)}
export function patchSource(source){
 assert(!source.includes("function ppSidebarLabelWidthPage("),"Already installed");
 const anchor="const assistantHtml=";
 assert.equal(source.split(anchor).length,2,"Existing authenticated page chain");
 const lines=source.split("\n"),i=lines.findIndex(l=>l.includes(anchor));
 assert(lines[i].includes("ppProjectsSdkPage(")&&lines[i].trimEnd().endsWith(";"),"Current Projects styling");
 lines[i]=lines[i].replace(anchor,anchor+"ppSidebarLabelWidthPage(").replace(/;\s*$/,");");
 return lines.join("\n")+"\nfunction ppSidebarLabelWidthPage(html){return ("+transform.toString()+")(html,"+JSON.stringify(css)+");}\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)writeFileSync(process.argv[3],patchSource(readFileSync(process.argv[2],"utf8")),{mode:0o600});
