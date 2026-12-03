import assert from "node:assert/strict";
import {css,loginSdkCss,loginSdkScript,patchPage,patchSource} from "./patch.mjs";
function legacyPatchPage(html,style){
 if(typeof html!=="string"||html.includes("PP_LOGIN_PLAN_OPENAI_STYLE_V1"))return html;
 const match=html.match(/<\/head\s*>/i);
 if(!match)throw Error("Authenticated HTML head anchor missing");
 return html.slice(0,match.index)+'<style id="ppLoginPlanOpenAiStyle">'+style+"</style>"+html.slice(match.index);
}
const html='<!doctype html><html><head><title>LiftOrbit</title></head><body><div class="box"><button class="go">Sign in</button></div><div id="planView"><button id="ppOptimizerStartOver">Start optimization again</button></div></body></html>';
const out=patchPage(html,css,loginSdkCss,loginSdkScript);
assert.ok(out.includes('id="ppLoginPlanOpenAiStyle"'));
assert.ok(out.includes(".box .go"));
assert.ok(out.includes("#ppOptimizerStartOver"));
assert.ok(out.includes("var(--color-background-info-solid,#0285ff)"));
assert.ok(out.includes("var(--color-background-primary-solid)"));
assert.equal(patchPage(out,css,loginSdkCss,loginSdkScript),out,"HTML style injection is idempotent");
const loginHtml='<html><head></head><body><div class="box"><label class="pp-language-control" id="ppLanguageControl"><select id="ppLanguageSelect"><option value="en">English</option><option value="ru">Русский</option></select></label></div></body></html>';
const loginOut=patchPage(loginHtml,css,loginSdkCss,loginSdkScript);
assert.ok(loginOut.includes('id="ppLoginLanguageSdkStyle"'));
assert.ok(loginOut.includes('id="ppLoginLanguageSdkScript"'));
assert.ok(loginOut.includes("pp-sdk-SelectControl"));
assert.ok(loginOut.includes("pp-sdk-MenuList"));
assert.equal(patchPage(loginOut,css,loginSdkCss,loginSdkScript),loginOut,"Login SDK injection is idempotent");
const appHtml='<html><head></head><body><div id="ppProtectedAccount"><select id="ppLanguageSelect"></select></div><script id="ppEquipmentSDKScript"></script></body></html>';
const appOut=patchPage(appHtml,css,loginSdkCss,loginSdkScript);
assert.ok(!appOut.includes('id="ppLoginLanguageSdkStyle"'),"Authenticated app keeps its existing shared SDK selector");
assert.throws(()=>patchPage("<html><body></body></html>",css,loginSdkCss,loginSdkScript),/head anchor/);
const source='async function ppAuthenticatedHandler(req){const url=new URL(req.url);return new Response(`<html><head></head><body><div class="box"><label class="pp-language-control"><select id="ppLanguageSelect"></select></label></div></body></html>`,{headers:{"content-type":"text/html; charset=utf-8","content-length":"44"}})}';
const patched=patchSource(source);
assert.ok(patched.includes("ppOpenAiLoginPlanOriginalHandler"));
assert.equal(patchSource(patched),patched,"Server source patch is idempotent");
const handler=new Function(patched+";return ppAuthenticatedHandler;")();
const page=await handler(new Request("https://app.liftorbit.app/"));
assert.equal(page.status,200);
const pageHtml=await page.text();
assert.ok(pageHtml.includes("PP_LOGIN_PLAN_OPENAI_STYLE_V1"));
assert.ok(pageHtml.includes("ppLoginLanguageSdkStyle"));
assert.ok(pageHtml.includes("ppLoginLanguageSdkScript"));
assert.equal(page.headers.get("content-length"),null);
const api=await handler(new Request("https://app.liftorbit.app/api/auth/me"));
assert.equal((await api.text()).includes("PP_LOGIN_PLAN_OPENAI_STYLE_V1"),false);
assert.equal(api.headers.get("content-length"),"44");
// The production login HTML is emitted before localization inserts its language select.
const rawLogin='<html><head></head><body><div class="box"><div id="loginPanel"></div></div></body></html>';
const rawOut=patchPage(rawLogin,css,loginSdkCss,loginSdkScript);
assert.ok(rawOut.includes('id="ppLoginLanguageSdkStyle"'));
assert.ok(rawOut.includes('id="ppLoginLanguageSdkScript"'));
// A previous V1 release must be upgraded instead of treated as already current.
const oldFixtureSource=source.replace("async function ppAuthenticatedHandler(req){","async function ppOpenAiLoginPlanOriginalHandler(req){")+
 "\n/* PP_LOGIN_PLAN_OPENAI_STYLE_V1 */\nconst ppLoginPlanOpenAiCss="+JSON.stringify(css)+";\nconst ppLoginPlanOpenAiPatch="+legacyPatchPage.toString()+";\n\n"+
 "async function ppAuthenticatedHandler(req){\n const response=await ppOpenAiLoginPlanOriginalHandler(req);\n const html=await response.text();\n const output=ppLoginPlanOpenAiPatch(html,ppLoginPlanOpenAiCss);\n return new Response(output,{headers:response.headers});\n}";
const upgraded=patchSource(oldFixtureSource);
assert.ok(upgraded.includes("/* PP_LOGIN_LANGUAGE_SDK_V2 */"));
assert.notEqual(upgraded,oldFixtureSource);
assert.equal(patchSource(upgraded),upgraded);
const upgradedHandler=new Function(upgraded+";return ppAuthenticatedHandler;")();
assert.ok((await (await upgradedHandler(new Request("https://app.liftorbit.app/"))).text()).includes('id="ppLoginLanguageSdkScript"'));
const legacyStyled=legacyPatchPage(rawLogin,css);
const upgradedHtml=patchPage(legacyStyled,css,loginSdkCss,loginSdkScript);
assert.equal(upgradedHtml.split('id="ppLoginPlanOpenAiStyle"').length,2);
assert.ok(upgradedHtml.includes('id="ppLoginLanguageSdkScript"'));
console.log("LOGIN_PLAN_OPENAI_STYLE_UNIT_PASS");
