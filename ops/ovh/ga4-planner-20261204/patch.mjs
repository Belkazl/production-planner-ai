import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
export const client=readFileSync(new URL("./client.js",import.meta.url),"utf8");
export const server=readFileSync(new URL("./server.js",import.meta.url),"utf8");
export const marker="/* LIFTORBIT_GA4_PLANNER_V1.";
const anchor="async function ppAuthenticatedHandler(req){";
export function patch(source){
 if(source.includes(marker)){
  assert.equal(source.split(marker).length,2,"Duplicate GA4 runtime");
  assert(source.includes("async function loGa4OriginalAuthenticatedHandler(req){"));
  return source;
 }
 assert.equal(source.split(anchor).length,2,"Expected exactly one current authentication handler");
 assert(source.includes("ppVerifyLogin")&&source.includes("ppSecureSessionKey")&&source.includes("ppRequireSameOrigin"),"Auth boundary changed");
 assert(!/<\/script\b/i.test(client),"Unsafe inline script delimiter");
 assert(!/\$(?:&|'|\x60|\d|<|\$)/.test(server),"Replacement-string metacharacter in server patch");
 const result=source.replace(anchor,"async function loGa4OriginalAuthenticatedHandler(req){")+
  "\nconst LO_GA4_CLIENT_BASE64="+JSON.stringify(Buffer.from(client).toString("base64"))+";\n"+server;
 assert.equal(result.split(anchor).length,2,"Existing handler must be wrapped once");
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [before,after]=process.argv.slice(2);
 assert(before&&after,"Expected input and output file paths");
 writeFileSync(after,patch(readFileSync(before,"utf8")),{mode:0o600});
 console.log("GA4_PLANNER_SOURCE_PATCH_PASS");
}
