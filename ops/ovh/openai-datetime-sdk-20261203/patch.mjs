import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const css=readFileSync(new URL("./dist/sdk-datetime.css",import.meta.url),"utf8").replace(/<\/style/gi,"<\\/style");
const js=readFileSync(new URL("./dist/sdk-datetime.js",import.meta.url),"utf8").replace(/<\/script/gi,"<\\/script");
export function injectPickerPage(html,css,js){
 if(typeof html!=="string"||html.includes('id="ppDateTimeSdkScript"'))return html;
 // Only the authenticated application, not the public sign-in or landing.
 if(!html.includes('id="ppEquipmentSDKScript"'))return html;
 const head=html.match(/<\/head\s*>/i),body=html.match(/<\/body\s*>/i);
 if(!head||!body)throw Error("Authenticated HTML picker anchor missing");
 return html.replace(/<\/head\s*>/i,()=>'<style id="ppDateTimeSdkStyle">'+css+'</style></head>')
  .replace(/<\/body\s*>/i,()=>'<script id="ppDateTimeSdkScript">'+js+'</script></body>');
}
export const patchPreview=html=>injectPickerPage(html,css,js);
export function patchSource(source){
 if(source.includes("/* PP_OPENAI_DATETIME_SDK_V1 */"))return source;
 assert(source.includes("PP_LOGIN_LANGUAGE_SDK_V2")&&source.includes("PP_SHARED_PLANNER_SELECTS_V1"),"Existing authenticated SDK prerequisites absent");
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 return source.replace(anchor,"async function ppDateTimeOriginalHandler(req){")+"\n"+[
  "/* PP_OPENAI_DATETIME_SDK_V1 */",
  "const ppDateTimeCss="+JSON.stringify(css)+";",
  "const ppDateTimeJs="+JSON.stringify(js)+";",
  "const ppDateTimeInject="+injectPickerPage.toString()+";",
  "async function ppAuthenticatedHandler(req){",
  " const response=await ppDateTimeOriginalHandler(req);",
  ' if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;',
  " const html=await response.text();",
  " const output=ppDateTimeInject(html,ppDateTimeCss,ppDateTimeJs);",
  " const headers=new Headers(response.headers);",
  ' headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");',
  " return new Response(output,{status:response.status,statusText:response.statusText,headers});",
  "}",
  ""
 ].join("\n");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [before,after]=process.argv.slice(2);
 assert(before&&after);
 const src=readFileSync(before,"utf8"),out=patchSource(src);
 assert.equal(patchSource(out),out);
 writeFileSync(after,out,{mode:0o600});
 console.log("OPENAI_DATETIME_AUTH_SOURCE_PATCH_PASS",out.length-src.length);
}
