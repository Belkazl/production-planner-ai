import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
const base = "http://127.0.0.1:" + (process.env.LO_ACCEPT_PORT || "3000");
const paths = ["/","/resources/","/industries/","/industries/coffee-roasting/","/industries/cabinet-shop-scheduling/",
  "/demo/","/partners/","/product-status/","/guides/production-scheduling-small-manufacturers/","/tools/production-capacity-calculator/"];
const get = (path,country="US") => fetch(base+path,{headers:{"X-LiftOrbit-Country":country},redirect:"manual"});
const check = x=>createHash("sha256").update(x).digest("hex");
const capture = {};
async function inspectChrome(html) {
  const shape={headers:0,footers:0,sharedHeaders:0,sharedFooters:0,badges:0};
  await new HTMLRewriter()
    .on("body > header",{element(){shape.headers++;}})
    .on("body > footer",{element(){shape.footers++;}})
    .on('body > header[data-lo-site="header"]',{element(){shape.sharedHeaders++;}})
    .on('body > footer[data-lo-site="footer"]',{element(){shape.sharedFooters++;}})
    .on('body > footer [data-liftorbit-uneed="1"], body > footer [data-liftorbit-apprater="1"]',{element(){shape.badges++;}})
    .transform(new Response(html,{headers:{"content-type":"text/html; charset=utf-8"}})).text();
  return shape;
}
const gotHealth=await get("/health");
assert(gotHealth.ok);
const sitemap=await (await get("/sitemap.xml")).text();
for(const path of paths){
  const r=await get(path);
  const html=await r.text();
  assert.equal(r.status,200,path);
  assert(!r.headers.get("x-robots-tag")?.includes("noindex"),path);
  const main=html.match(/<main\b[\s\S]*?<\/main>/i)?.[0];
  const title=html.match(/<title>[\s\S]*?<\/title>/i)?.[0];
  assert(main&&title,path+" missing main or title");
  capture[path]={main:check(main),title,sourceHash:r.headers.get("x-content-sha256")};
  if(process.env.LO_EXPECT_SHELL==="1"){
    assert.deepEqual(await inspectChrome(html),{headers:1,footers:1,sharedHeaders:1,sharedFooters:1,badges:2},path+" shared page elements");
    for(const text of ['>Open planner</a>','data-liftorbit-uneed="1"','data-liftorbit-apprater="1"','For teams that make things.']){
      assert.equal(html.split(text).length>=2,true,path+" missing "+text);
    }
    assert.equal(html.match(/data-liftorbit-(?:uneed|apprater)="1"/g)?.length,2,path+" duplicate badges");
    for(const host of ["https://www.uneed.best","https://apprater.net"])assert(r.headers.get("content-security-policy").split(";").find(x=>x.trim().startsWith("img-src "))?.includes(host),path+" badge policy");
    const shell = html.match(/<style id="liftorbit-public-shell">([\s\S]+?)<\/style>/)?.[1];
    assert(shell,path+" CSS missing");
    const style = r.headers.get("content-security-policy").split(";").find(x=>x.trim().startsWith("style-src-elem "))||r.headers.get("content-security-policy").split(";").find(x=>x.trim().startsWith("style-src "));
    assert(style?.includes("'unsafe-inline'")||style?.includes("'sha256-"+createHash("sha256").update(shell).digest("base64")+"'"));
    if(path==="/"){
      assert.equal(html.split('id="lo-ga4-settings"').length,2);
      assert.equal(html.split('id="lo-ga4-script"').length,2);
      assert(!html.includes("FIRST WEBSITE PREVIEW"));
    }
  } else {
    assert(!html.includes('data-lo-site="header"'),"Shell already installed");
    if(path==="/")for(const mark of ['data-liftorbit-uneed="1"','data-liftorbit-apprater="1"','id="lo-ga4-settings"'])assert.equal(html.split(mark).length,2);
  }
  for(const geo of ["SI","XX"]){
    const l=await get(path,geo), text=await l.text();
    assert.equal(l.status,200);
    assert(/private preview/i.test(text)&&!text.includes('data-lo-site="header"')&&l.headers.get("x-robots-tag")?.includes("noindex"),path+" "+geo+" gate changed");
  }
  assert(sitemap.includes("https://liftorbit.app"+path),path+" missing from sitemap");
}
const to=await get("/go/planner?from=%2Findustries%2F");
assert.equal(to.status,302);
assert.equal(new URL(to.headers.get("location")).origin,"https://app.liftorbit.app");
const favicon=await get("/favicon.svg");
assert(favicon.ok && favicon.headers.get("content-type").includes("image/svg+xml"));
console.log(JSON.stringify({capture,sitemap:check(sitemap),favicon:check(Buffer.from(await favicon.arrayBuffer()))}));
