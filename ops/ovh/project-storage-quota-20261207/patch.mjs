import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function patchShim(shim) {
  function once(input, before, after) {
    if (input.split(before).length !== 2) throw Error("PROJECT_QUOTA_SHIM_ANCHOR_DRIFT");
    return input.replace(before, () => after);
  }
  if (shim.includes("PP_PROJECT_QUOTA_CACHE_V1")) return shim;
  if (!shim.includes("window.__PP_ASYNC_DB_SYNC__=true;") ||
      !shim.includes("function ppWaitForSaves()") ||
      !shim.includes("JSON.stringify({storage:snap()})")) throw Error("PROJECT_QUOTA_WRONG_SHIM");
  const original = ' function snap(){var o={};for(var i=0;i<S.length;i++){var k=S.key(i);o[k]=nget.call(S,k);}return o;}';
  const fallback = ` // PP_PROJECT_QUOTA_CACHE_V1: the authenticated DB remains authoritative.
 var ppProjectStorageKey="prodplan.projects.v2",ppProjectShadow=null;
 function ppProjectCacheSet(key,value){
   if(String(key)!==ppProjectStorageKey)return nset.call(S,key,value);
   var serialized=String(value);
   try{var result=nset.call(S,key,serialized);ppProjectShadow=null;return result;}
   catch(e){if(!e||e.name!=="QuotaExceededError")throw e;ppProjectShadow=serialized;}
 }
 function snap(){var o={};for(var i=0;i<S.length;i++){var k=S.key(i);o[k]=nget.call(S,k);}
   if(ppProjectShadow!==null)o[ppProjectStorageKey]=ppProjectShadow;
   return o;
 }`;
  let out=once(shim,original,fallback);
  out=once(out,'if(ks.length){nclear.call(S);ks.forEach(function(k){nset.call(S,k,String(r[k]));});}',
    'if(ks.length){nclear.call(S);ppProjectShadow=null;ks.forEach(function(k){ppProjectCacheSet(k,String(r[k]));});}');
  out=once(out,
    ' P.setItem=function(k,v){var r=nset.call(this,k,v);if(this===S)sync();return r;};',
    ' P.getItem=function(k){if(this===S&&String(k)===ppProjectStorageKey&&ppProjectShadow!==null)return ppProjectShadow;return nget.call(this,k);};\n P.setItem=function(k,v){if(this!==S)return nset.call(this,k,v);var r=ppProjectCacheSet(k,v);sync();return r;};');
  out=once(out,
    ' P.removeItem=function(k){var r=nrem.call(this,k);if(this===S)sync();return r;};',
    ' P.removeItem=function(k){var r=nrem.call(this,k);if(this===S){if(String(k)===ppProjectStorageKey)ppProjectShadow=null;sync();}return r;};');
  out=once(out,
    ' P.clear=function(){var r=nclear.call(this);if(this===S)sync();return r;};',
    ' P.clear=function(){var r=nclear.call(this);if(this===S){ppProjectShadow=null;sync();}return r;};');
  // A large snapshot cannot be durably sent using sendBeacon's small payload
  // limit. Preserve the existing queue and warn only while an overflow write
  // has not finished, without scheduling a second unauthenticated write.
  out=once(out,
    "if(!ppPendingSave&&!ppSaving)return;try{navigator.sendBeacon",
    "if(!ppPendingSave&&!ppSaving)return;if(ppProjectShadow!==null){if(event){event.preventDefault();event.returnValue=true;}return;}try{navigator.sendBeacon");
  out=once(out,"'beforeunload',function(){","'beforeunload',function(event){");
  return out;
}

export function patchHtml(html, transform=patchShim) {
  if(typeof html!=="string") return html;
  const re=/(<script\b[^>]*\bid=["']db-persistence-shim["'][^>]*>)([\s\S]*?)(<\/script\s*>)/gi;
  const found=[...html.matchAll(re)];
  if(found.length===0)return html;
  if(found.length!==1)throw Error("PROJECT_QUOTA_HTML_ANCHOR_DRIFT");
  return html.replace(re,(_,a,s,b)=>a+transform(s)+b);
}

export function patchSource(source) {
  if(source.includes("PP_PROJECT_QUOTA_AUTH_V1"))return source;
  const inner=/const\s+out\s*=\s*ppPrivateChatHtml\(\s*html\s*,\s*ppChatSession\(\s*req\s*\)\s*\)\s*;/g;
  const count=[...source.matchAll(inner)].length;
  const helpers="\n// PP_PROJECT_QUOTA_AUTH_V1\nconst ppProjectQuotaShim="+patchShim.toString()+";\n"+
    "const ppProjectQuotaHtml="+patchHtml.toString()+";\n";
  if(count===1)return source.replace(inner,"const out=ppProjectQuotaHtml(ppPrivateChatHtml(html,ppChatSession(req)),ppProjectQuotaShim);")+helpers;
  assert.equal(count,0,"PROJECT_QUOTA_AUTH_ANCHOR_AMBIGUOUS");
  const outer=/async\s+function\s+ppAuthenticatedHandler\s*\(\s*req\s*\)\s*\{/g;
  const outerCount=[...source.matchAll(outer)].length;
  if(outerCount!==1){
    const shape={handlerName:source.includes("ppAuthenticatedHandler"),sameOrigin:source.includes("ppRequireSameOrigin"),storage:source.includes("/api/db-storage"),compatHtml:source.includes("etalon-modules-compat"),privateWrapper:source.includes("ppPrivateChatHtml")};
    console.log("PROJECT_QUOTA_AUTH_SHAPE",JSON.stringify(shape));
    throw Error("PROJECT_QUOTA_AUTH_ANCHOR_DRIFT");
  }
  return source.replace(outer,"async function ppProjectQuotaOriginalHandler(req){")+helpers+`
async function ppAuthenticatedHandler(req){
  const response=await ppProjectQuotaOriginalHandler(req);
  if(req.method!=="GET"||new URL(req.url).pathname!=="/"||!response.ok||
    !response.headers.get("content-type")?.includes("text/html"))return response;
  const html=await response.clone().text();
  const out=ppProjectQuotaHtml(html,ppProjectQuotaShim);
  if(out===html)return response;
  const headers=new Headers(response.headers);
  headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");
  headers.set("cache-control","no-store");
  return new Response(out,{status:response.status,statusText:response.statusText,headers});
}
`;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [from,to]=process.argv.slice(2);assert(from&&to);
  writeFileSync(to,patchSource(readFileSync(from,"utf8")),{mode:0o600});
  console.log("PROJECT_QUOTA_AUTH_PATCH_PREPARED");
}
