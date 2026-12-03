import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const js=readFileSync(new URL("./runtime.js",import.meta.url),"utf8");
const css=readFileSync(new URL("./overview.css",import.meta.url),"utf8");
function inject(html,css,js){
 if(typeof html!=="string"||html.includes('id="ppPlanOverviewDetailsJs"')||!html.includes('id="ppGanttOpenAiSdkStyle"'))return html;
 if(!/<\/head\s*>/i.test(html)||!/<\/body\s*>/i.test(html))throw Error("Planning HTML anchors missing");
 return html.replace(/<\/head\s*>/i,()=>'<style id="ppPlanOverviewDetailsCss">'+css+'</style></head>')
  .replace(/<\/body\s*>/i,()=>'<script id="ppPlanOverviewDetailsJs">'+js+'</script></body>');
}
export function patchPreview(html){
 if(typeof html!=="string"||!html.includes('id="ppGanttOpenAiSdkStyle"'))return html;
 if(html.includes('id="ppPlanOverviewDetailsJs"')){
  const re=/<style id="ppPlanOverviewDetailsCss">[\s\S]*?<\/style>/g;
  assert.equal([...html.matchAll(re)].length,1,"Installed overview stylesheet anchor drift");
  return html.replace(re,()=>'<style id="ppPlanOverviewDetailsCss">'+css+'</style>');
 }
 return inject(html,css,js);
}
export function patchSource(source){
 if(source.includes("/* PP_PLAN_OVERVIEW_DETAILS_V1 */")){
  const re=/^const ppPlanOverviewCss=Buffer\.from\("[A-Za-z0-9+/=]+","base64"\)\.toString\("utf8"\);$/gm;
  assert.equal([...source.matchAll(re)].length,1,"Installed overview stylesheet asset anchor drift");
  const encoded=JSON.stringify(Buffer.from(css,"utf8").toString("base64"));
  return source.replace(re,()=>"const ppPlanOverviewCss=Buffer.from("+encoded+",\"base64\").toString(\"utf8\");");
 }
 assert(source.includes("PP_GANTT_OPENAI_SDK_V1"),"Existing Gantt surface missing");
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 // Use literal encoded assets for compatibility with the native auth compiler.
 const encoded=(s)=>JSON.stringify(Buffer.from(s,"utf8").toString("base64"));
 return source.replace(anchor,"async function ppPlanOverviewOriginalHandler(req){")+"\n"+[
  "/* PP_PLAN_OVERVIEW_DETAILS_V1 */",
  "const ppPlanOverviewCss=Buffer.from("+encoded(css)+",\"base64\").toString(\"utf8\");",
  "const ppPlanOverviewJs=Buffer.from("+encoded(js)+",\"base64\").toString(\"utf8\");",
  "const ppPlanOverviewInject="+inject.toString()+";",
  "async function ppAuthenticatedHandler(req){",
  " const response=await ppPlanOverviewOriginalHandler(req);",
  ' if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;',
  " const html=await response.text();",
  " const output=ppPlanOverviewInject(html,ppPlanOverviewCss,ppPlanOverviewJs);",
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
 const marker="__AUTH_BRIDGE_LITERAL_QA__";
 assert.equal(("/*prefix*/"+marker+"/*suffix*/").replace(marker,out),"/*prefix*/"+out+"/*suffix*/","Auth compiler must insert source literally");
 writeFileSync(after,out,{mode:0o600});
 console.log("PLAN_OVERVIEW_SOURCE_PASS");
}
