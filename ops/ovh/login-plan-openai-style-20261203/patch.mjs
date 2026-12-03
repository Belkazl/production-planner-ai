import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
export const css="/* PP_LOGIN_PLAN_OPENAI_STYLE_V1 — pinned OpenAI Apps SDK semantic tokens. */\n.box{\n --font-sans:ui-sans-serif,-apple-system,system-ui,\"Segoe UI\",\"Noto Sans\",\"Helvetica\",\"Arial\",\"Apple Color Emoji\",\"Segoe UI Emoji\",\"Segoe UI Symbol\",sans-serif;\n --color-text:#0d0d0d;--color-text-secondary:#6e6e80;--color-border:#e5e5e5;\n --color-border-primary-outline:#d9d9d9;--color-background-primary-solid:#181818;\n --color-background-primary-solid-hover:#303030;--color-text-primary-solid:#fff;\n --color-ring:#0169cc;--radius-full:9999px;--radius-xl:16px;--spacing:4px;\n color-scheme:light;color:var(--color-text)!important;font-family:var(--font-sans)!important;\n}\nbody:has(.box){background:#f7f7f8!important;color:#0d0d0d!important;font-family:var(--font-sans)!important}\n.box{box-sizing:border-box;width:min(100%,460px)!important;max-width:460px!important;padding:32px!important;border:1px solid var(--color-border)!important;border-radius:var(--pp-login-card-radius,16px)!important;background:#fff!important;box-shadow:0 12px 40px rgb(0 0 0 / 4%)!important}\n.box .logo{color:#0d0d0d!important;font-family:var(--font-sans)!important;font-size:24px!important;font-weight:700!important;letter-spacing:-.6px!important}\n.box .desc{color:var(--color-text-secondary)!important;font-family:var(--font-sans)!important;font-size:13px!important;line-height:20px!important}\n.box .tabs{display:flex;gap:4px!important;border-bottom:1px solid var(--color-border)!important}\n.box .tabs button{min-height:42px;padding:0 12px!important;border:0!important;border-bottom:2px solid transparent!important;border-radius:0!important;background:transparent!important;color:var(--color-text-secondary)!important;box-shadow:none!important;font:500 14px/20px var(--font-sans)!important}\n.box .tabs button:hover{color:#0d0d0d!important;background:rgb(13 13 13 / 4%)!important}\n.box .tabs button.on{color:#0d0d0d!important;border-bottom-color:#0d0d0d!important;font-weight:600!important}\n.box label{color:#303030!important;font:600 13px/18px var(--font-sans)!important;margin:16px 0 7px!important}\n.box input:not([type=\"checkbox\"]){box-sizing:border-box!important;width:100%!important;min-height:44px!important;height:44px!important;padding:0 14px!important;border:1px solid var(--color-border-primary-outline)!important;border-radius:12px!important;background:#fff!important;color:#0d0d0d!important;box-shadow:none!important;font:400 14px/20px var(--font-sans)!important;transition:border-color .15s ease,box-shadow .15s ease}\n.box input:not([type=\"checkbox\"]):hover{border-color:#b4b4b4!important}\n.box input:not([type=\"checkbox\"]):focus{border-color:var(--color-ring)!important;outline:0!important;box-shadow:0 0 0 3px rgb(1 105 204 / 14%)!important}\n.box select,.box .language-select{box-sizing:border-box!important;min-height:36px!important;height:36px!important;padding:0 12px!important;border:1px solid var(--color-border-primary-outline)!important;border-radius:var(--radius-full)!important;background:#fff!important;color:#303030!important;box-shadow:none!important;font:400 13px/18px var(--font-sans)!important}\n.box select:focus-visible{outline:2px solid var(--color-ring)!important;outline-offset:2px!important}\n.box a{color:#0169cc!important;font:500 13px/18px var(--font-sans)!important;text-decoration:none!important}\n.box a:hover{text-decoration:underline!important}\n.box .go{box-sizing:border-box!important;display:flex!important;align-items:center!important;justify-content:center!important;width:100%!important;min-height:44px!important;height:44px!important;margin-top:24px!important;padding:0 18px!important;border:1px solid var(--color-background-primary-solid)!important;border-radius:var(--radius-full)!important;background:var(--color-background-primary-solid)!important;color:var(--color-text-primary-solid)!important;box-shadow:none!important;font:600 14px/20px var(--font-sans)!important;cursor:pointer;transition:background-color .15s ease,border-color .15s ease,transform .15s ease}\n.box .go:hover:not(:disabled){border-color:var(--color-background-primary-solid-hover)!important;background:var(--color-background-primary-solid-hover)!important}\n.box .go:active:not(:disabled){transform:translateY(1px)}\n.box .go:focus-visible{outline:2px solid var(--color-ring)!important;outline-offset:3px!important}\n.box .go:disabled{opacity:.55!important;cursor:wait!important}\n.box .err{color:#b42318!important;font:400 12px/18px var(--font-sans)!important}\n/* OpenAI SDK info-solid action: brighter primary CTA, original click handler untouched. */\n#planView{--pp-openai-action:var(--color-background-info-solid,#0285ff);--pp-openai-action-hover:var(--color-background-info-solid-hover,#0169cc);--pp-openai-action-active:var(--color-background-info-solid-active,#0169cc);--pp-openai-action-text:var(--color-text-info-solid,#fff);--pp-openai-ring:var(--color-ring,#0169cc);--pp-openai-font:var(--font-sans,ui-sans-serif,-apple-system,system-ui,\"Segoe UI\",sans-serif)}\n#ppOptimizerStartOver,#planView button[aria-label=\"Start optimization again\"],#planView button[title^=\"Reset the current search\"]{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:max-content!important;min-height:40px!important;height:40px!important;max-height:40px!important;padding:0 16px!important;border:1px solid var(--pp-openai-action)!important;border-radius:9999px!important;background:var(--pp-openai-action)!important;color:var(--pp-openai-action-text)!important;box-shadow:none!important;font:600 14px/20px var(--pp-openai-font)!important;white-space:nowrap!important;cursor:pointer!important;transition:background-color .15s ease,border-color .15s ease,transform .15s ease!important}\n#ppOptimizerStartOver:hover:not(:disabled),#planView button[aria-label=\"Start optimization again\"]:hover:not(:disabled),#planView button[title^=\"Reset the current search\"]:hover:not(:disabled){border-color:var(--pp-openai-action-hover)!important;background:var(--pp-openai-action-hover)!important}\n#ppOptimizerStartOver:active:not(:disabled),#planView button[aria-label=\"Start optimization again\"]:active:not(:disabled),#planView button[title^=\"Reset the current search\"]:active:not(:disabled){border-color:var(--pp-openai-action-active)!important;background:var(--pp-openai-action-active)!important;transform:translateY(1px)}\n#ppOptimizerStartOver:focus-visible,#planView button[aria-label=\"Start optimization again\"]:focus-visible,#planView button[title^=\"Reset the current search\"]:focus-visible{outline:2px solid var(--pp-openai-ring)!important;outline-offset:3px!important}\n#ppOptimizerStartOver:disabled,#planView button[aria-label=\"Start optimization again\"]:disabled,#planView button[title^=\"Reset the current search\"]:disabled{opacity:.55!important;cursor:not-allowed!important}\n@media(prefers-reduced-motion:reduce){.box .go,#ppOptimizerStartOver{transition:none!important}}";
export const loginSdkCss=readFileSync(new URL("../secondary-objective-and-login-sdk-20261203/sdk-select.css",import.meta.url),"utf8");
export const loginSdkScript=readFileSync(new URL("../secondary-objective-and-login-sdk-20261203/sdk-select.js",import.meta.url),"utf8");
export function patchPage(html,style,sdkCss,sdkScript){
 if(typeof html!=="string")return html;
 let output=html;
 if(!output.includes('id="ppLoginPlanOpenAiStyle"')){
  const match=output.match(/<\/head\s*>/i);
  if(!match)throw Error("Authenticated HTML head anchor missing");
  output=output.slice(0,match.index)+'<style id="ppLoginPlanOpenAiStyle">'+style+"</style>"+output.slice(match.index);
 }
 const loginSelect=!output.includes('id="ppEquipmentSDKScript"')&&(output.includes('id="loginPanel"')||(output.includes('id="ppLanguageSelect"')&&output.includes("pp-language-control")&&output.includes('class="box"')));
 if(loginSelect){
  if(!output.includes('id="ppLoginLanguageSdkStyle"')){
   const head=output.match(/<\/head\s*>/i);
   if(!head)throw Error("Login SDK head anchor missing");
   output=output.slice(0,head.index)+'<style id="ppLoginLanguageSdkStyle">'+sdkCss+"</style>"+output.slice(head.index);
  }
  if(!output.includes('id="ppLoginLanguageSdkScript"')){
   const body=output.match(/<\/body\s*>/i);
   if(!body)throw Error("Login SDK body anchor missing");
   output=output.slice(0,body.index)+'<script id="ppLoginLanguageSdkScript">'+sdkScript+"</script>"+output.slice(body.index);
  }
 }
 return output;
}
export function patchSource(source){
 if(source.includes("/* PP_LOGIN_LANGUAGE_SDK_V2 */"))return source;
 if(source.includes("/* PP_LOGIN_PLAN_OPENAI_STYLE_V1 */")){
  const marker="/* PP_LOGIN_PLAN_OPENAI_STYLE_V1 */";
  const a=source.indexOf(marker);
  const cssAnchor="const ppLoginPlanOpenAiCss=";
  const fnAnchor="const ppLoginPlanOpenAiPatch=";
  const cssStart=source.indexOf(cssAnchor,a);
  const fnStart=source.indexOf(fnAnchor,cssStart);
  const fnEnd=source.indexOf("\n};",fnStart);
  assert(cssStart>a&&fnStart>cssStart&&fnEnd>fnStart,"Existing login style helper anchor drift");
  const oldCall="const output=ppLoginPlanOpenAiPatch(html,ppLoginPlanOpenAiCss);";
  const newCall="const output=ppLoginPlanOpenAiPatch(html,ppLoginPlanOpenAiCss,ppLoginLanguageSdkCss,ppLoginLanguageSdkScript);";
  const currentCall=source.includes(newCall)?newCall:oldCall;
  assert.equal(source.split(currentCall).length,2,"Existing login style wrapper anchor drift");
  const helper=[
   "/* PP_LOGIN_LANGUAGE_SDK_V2 */",
   "const ppLoginPlanOpenAiCss="+JSON.stringify(css)+";",
   "const ppLoginLanguageSdkCss="+JSON.stringify(loginSdkCss)+";",
   "const ppLoginLanguageSdkScript="+JSON.stringify(loginSdkScript)+";",
   "const ppLoginPlanOpenAiPatch="+patchPage.toString()+";"
  ].join("\n");
  return (source.slice(0,cssStart)+helper+source.slice(fnEnd+3)).replace(currentCall,newCall);
 }
 const anchor="async function ppAuthenticatedHandler(req){";
 assert.equal(source.split(anchor).length,2,"Current authenticated handler anchor drift");
 const original=source.replace(anchor,"async function ppOpenAiLoginPlanOriginalHandler(req){");
 const helper=[
  "",
  "/* PP_LOGIN_PLAN_OPENAI_STYLE_V1 */",
  "/* PP_LOGIN_LANGUAGE_SDK_V2 */",
  "const ppLoginPlanOpenAiCss="+JSON.stringify(css)+";",
  "const ppLoginLanguageSdkCss="+JSON.stringify(loginSdkCss)+";",
  "const ppLoginLanguageSdkScript="+JSON.stringify(loginSdkScript)+";",
  "const ppLoginPlanOpenAiPatch="+patchPage.toString()+";",
  ""
 ].join("\n");
 const wrapper=[
  "async function ppAuthenticatedHandler(req){",
  " const response=await ppOpenAiLoginPlanOriginalHandler(req);",
  " const url=new URL(req.url);",
  ' if(req.method!=="GET"||url.pathname!=="/"||!response.ok||!response.headers.get("content-type")?.toLowerCase().includes("text/html"))return response;',
  " const html=await response.text();",
  " const output=ppLoginPlanOpenAiPatch(html,ppLoginPlanOpenAiCss,ppLoginLanguageSdkCss,ppLoginLanguageSdkScript);",
  " const headers=new Headers(response.headers);",
  ' headers.delete("content-length");headers.delete("content-encoding");headers.delete("etag");',
  " return new Response(output,{status:response.status,statusText:response.statusText,headers});",
  "}",
  ""
 ].join("\n");
 return original+helper+wrapper;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,output]=process.argv.slice(2);assert(input&&output);
 writeFileSync(output,patchSource(readFileSync(input,"utf8")),{mode:0o600});
 console.log("LOGIN_PLAN_OPENAI_STYLE_PATCH_PASS");
}