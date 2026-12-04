import assert from "node:assert/strict";
import vm from "node:vm";
import { chromium } from "playwright-core";
import { patchPreview, patchSource } from "./patch.mjs";
import { svg } from "../shared-favicon-20261203/patch.mjs";

const fixture = '<!doctype html><html lang="en"><head><style id="ppHeaderSidebarSdkStyle">body{margin:0}.top{height:60px;padding:8px 16px;box-sizing:border-box;display:flex;align-items:center;gap:40px}.brand{font:700 18px system-ui}.brand small{display:block;font:10px system-ui}.nav{white-space:nowrap}#ppProtectedAccount{margin-left:auto}</style><script id="ppFirstPaintJs"></script></head><body><header class="top pp-sdk-header"><div class="brand"><div>LiftOrbit</div><small>Production made clear</small></div><div class="nav">Projects Planning Documents</div><div id="ppProtectedAccount">Account</div></header><script id="projectManagerJsV2"></script></body></html>';
const changed = patchPreview(fixture);
assert.notEqual(changed, fixture);
assert.equal(patchPreview(changed), changed);
const login = '<html><head></head><body>Sign in</body></html>';
assert.equal(patchPreview(login), login);
const source = '// LIFTORBIT_SHARED_FAVICON_V1\nfunction ppFirstPaintPage(html){return html}\nfunction make(){\n const assistantHtml=ppFirstPaintPage(' + JSON.stringify(fixture) + ');\n return assistantHtml;\n}\n';
const patched = patchSource(source);
assert.equal(patchSource(patched), patched);
const ctx = {};
vm.createContext(ctx);
vm.runInContext(patched, ctx);
assert.equal(ctx.make(), changed);

const browser = await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.route("https://liftorbit.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    return path === "/favicon.svg"
      ? route.fulfill({contentType:"image/svg+xml",body:svg})
      : route.fulfill({contentType:"text/html",body:changed});
  });
  await page.goto("https://liftorbit.test/");
  assert.equal(await page.locator(".brand").textContent(),"LiftOrbitProduction made clear");
  assert.equal(await page.locator(".pp-header-brand-mark").count(),1,"Adjacent title and tagline must not prevent mounting");
  for (const width of [1120,1280,1440,1920]) {
    await page.setViewportSize({width,height:900});
    const mark = page.locator(".pp-header-brand-mark");
    await mark.waitFor({state:"visible"});
    await mark.evaluate(img => img.decode());
    assert.equal(await mark.count(),1);
    const d = await page.evaluate(() => {
      const box = e => {const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
      const img = document.querySelector(".pp-header-brand-mark");
      return {image:box(img),title:box(document.querySelector(".brand>div")),brand:box(img.parentElement),nav:box(document.querySelector(".nav")),top:box(document.querySelector(".top")),text:img.parentElement.textContent,src:img.getAttribute("src"),natural:img.naturalWidth};
    });
    assert.equal(d.image.width,32);
    assert.equal(d.image.height,32);
    assert.equal(d.natural,64);
    assert.equal(d.src,"/favicon.svg?v=20261203");
    assert(d.image.right+4<=d.title.x,JSON.stringify(d));
    assert(d.image.y>=d.top.y&&d.image.bottom<=d.top.bottom,JSON.stringify(d));
    assert(d.brand.right<=d.nav.x,JSON.stringify(d));
    assert.equal(d.text,"LiftOrbitProduction made clear");
  }
  await page.reload();
  await page.locator(".pp-header-brand-mark").waitFor({state:"visible"});
  assert.equal(await page.locator(".pp-header-brand-mark").count(),1);
  // Exercise an unlabeled native brand container as well as a .brand container.
  const fallback = patchPreview(fixture.replace('class="brand"','class="native-heading"'));
  await page.setContent(fallback);
  assert.equal(await page.locator(".native-heading > .pp-header-brand-mark").count(),1);
  // Never attach the mark to the navigation or account controls.
  const navOnly = patchPreview(fixture.replace('<div class="brand"><div>LiftOrbit</div><small>Production made clear</small></div>','').replace('Projects Planning Documents','LiftOrbit Projects'));
  await page.setContent(navOnly);
  assert.equal(await page.locator(".pp-header-brand-mark").count(),0);
  assert.deepEqual(errors,[]);
  console.log("HEADER_LOGO_OFFLINE_BROWSER_PASS");
} finally {
  await browser.close();
}
