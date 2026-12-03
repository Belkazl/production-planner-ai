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
export function patchPreview(html){
 if(typeof html!=="string"||!html.includes('id="ppEquipmentSDKScript"'))return html;
 const oldStyle=/<style id="ppDateTimeSdkStyle">[\s\S]*?<\/style>/g;
 const oldScript=/<script id="ppDateTimeSdkScript">[\s\S]*?<\/script>/g;
 if(html.includes('id="ppDateTimeSdkScript"')){
  assert.equal([...html.matchAll(oldStyle)].length,1,"existing picker stylesheet anchor drift");
  assert.equal([...html.matchAll(oldScript)].length,1,"existing picker script anchor drift");
  return html.replace(oldStyle,()=>'<style id="ppDateTimeSdkStyle">'+css+'</style>')
   .replace(oldScript,()=>'<script id="ppDateTimeSdkScript">'+js+'</script>');
 }
 return injectPickerPage(html,css,js);
}
export function patchSource(source){
 const marker="/* PP_OPENAI_DATETIME_SDK_V1 */";
 const version="/* PP_OPENAI_DATETIME_SDK_INCREMENTAL_V3 */";
 const cssLine="const ppDateTimeCss=Buffer.from("+JSON.stringify(Buffer.from(css,"utf8").toString("base64"))+",\"base64\").toString(\"utf8\");";
 const jsLine="const ppDateTimeJs=Buffer.from("+JSON.stringify(Buffer.from(js,"utf8").toString("base64"))+",\"base64\").toString(\"utf8\");";
 if(source.includes(marker)){
  for(const key of ["ppDateTimeCss","ppDateTimeJs"]){
   const re=new RegExp("^const "+key+"=Buffer\\.from\\(\"[A-Za-z0-9+/=]+\",\"base64\"\\)\\.toString\\(\"utf8\"\\);$","gm");
   assert.equal([...source.matchAll(re)].length,1,"Existing encoded SDK asset anchor drift: "+key);
   source=source.replace(re,()=>key==="ppDateTimeCss"?cssLine:jsLine);
  }
  if(!source.includes(version))source=source.replace(marker,()=>marker+"\n"+version);
  return source;
 }
 assert(source.includes("PP_LOGIN_LANGUAGE_SDK_V2")&&source.includes("PP_SHARED_PLANNER_SELECTS_V1"),"Existing authenticated SDK prerequisites absent");
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Authenticated handler anchor drift");
 return source.replace(anchor,"async function ppDateTimeOriginalHandler(req){")+"\n"+[
  "/* PP_OPENAI_DATETIME_SDK_V1 */",
  "/* PP_OPENAI_DATETIME_SDK_INCREMENTAL_V3 */",
  // auth-bridge.ts inserts this entire runtime via String.replace(from,to).
  // Encode the opaque browser assets so replacement-string metacharacters
  // cannot interpolate any pre-authentication server source. Decode once,
  // on the server, preserving exactly the tested CSS and JS bytes.
  "const ppDateTimeCss=Buffer.from("+JSON.stringify(Buffer.from(css,"utf8").toString("base64"))+",\"base64\").toString(\"utf8\");",
  "const ppDateTimeJs=Buffer.from("+JSON.stringify(Buffer.from(js,"utf8").toString("base64"))+",\"base64\").toString(\"utf8\");",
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
  // Reproduce the compiler's exact replacement semantics. Do not escape or
  // remove any security invariant in the server build.
  const sourceWithPatch=patchSource(src);
  const anchor="__PP_AUTH_BRIDGE_LITERAL_FIXTURE__";
  const prefix="/* fixture prefix: not part of the runtime */\n";
  const suffix="\n/* fixture suffix: not part of the runtime */";
  assert.equal((prefix+anchor+suffix).replace(anchor,sourceWithPatch),prefix+sourceWithPatch+suffix,"Authentication compiler must insert every byte literally");
  assert(!["ppActiveObjectiveRun=null","const UPSTREAM=(typeof Bun","await handler(req)}catch(e)"].some(s=>sourceWithPatch.includes(s)),"Authentication source invariant must stay intact");
  // Exercise the precise appended handler, including decoding of the bundle,
  // not just a separate HTML preview. Use an isolated fake original handler.
  const marker="/* PP_OPENAI_DATETIME_SDK_V1 */";
  const wrapper=sourceWithPatch.slice(sourceWithPatch.indexOf(marker));
  const html='<html><head></head><body><script id="ppEquipmentSDKScript"></script></body></html>';
  const protectedHandler=new Function("ppDateTimeOriginalHandler","Buffer",wrapper+"\nreturn ppAuthenticatedHandler;");
  const original=async req=>new Response(new URL(req.url).pathname==="/"?html:"{}",{headers:{"content-type":new URL(req.url).pathname==="/"?"text/html; charset=utf-8":"application/json"}});
  const handle=protectedHandler(original,Buffer);
  assert.equal(await (await handle(new Request("https://fixture.invalid/"))).text(),patchPreview(html),"Encoded production handler and tested browser preview must be byte-identical");
  assert.equal(await (await handle(new Request("https://fixture.invalid/api/model"))).text(),"{}","API output must remain untouched");
  const denied=protectedHandler(async()=>new Response("forbidden",{status:403}),Buffer);
  assert.equal((await denied(new Request("https://fixture.invalid/"))).status,403,"Do not change authentication rejection");
  console.log("OPENAI_DATETIME_LITERAL_AUTH_COMPILER_AND_HANDLER_PASS");
 writeFileSync(after,out,{mode:0o600});
 console.log("OPENAI_DATETIME_AUTH_SOURCE_PATCH_PASS",out.length-src.length);
}
