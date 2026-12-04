import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const css = [
  ".top .pp-header-brand-with-mark{position:relative!important;box-sizing:border-box!important;padding-inline-start:40px!important;min-height:32px!important;flex-shrink:0}",
  ".top .pp-header-brand-mark{position:absolute!important;inset-inline-start:0;top:50%;transform:translateY(-50%);width:32px!important;height:32px!important;max-width:none!important;display:block!important;object-fit:contain;pointer-events:none}"
].join("\n");

function installBrandMark() {
  const top = document.querySelector(".top");
  if (!top || top.querySelector(".pp-header-brand-mark")) return;
  // Adjacent title and tagline nodes can produce "LiftOrbitProduction..."
  // in textContent. Prefer an explicit direct brand container, then a
  // direct header child whose visible branding begins with the name.
  const children = [...top.children].filter(el =>
    !el.matches(".nav,#ppProtectedAccount,nav,script,style")
  );
  const hasBrandName = el => /^LiftOrbit/i.test((el.textContent || "").trim());
  const brand = children.find(el => el.matches(".brand,.logo") && hasBrandName(el)) ||
    children.find(hasBrandName);
  if (!brand) return;
  const img = document.createElement("img");
  img.className = "pp-header-brand-mark";
  img.src = "/favicon.svg?v=20261203";
  img.alt = "";
  img.width = img.height = 32;
  img.setAttribute("aria-hidden", "true");
  img.loading = "eager";
  brand.classList.add("pp-header-brand-with-mark");
  brand.prepend(img);
}
function transform(html, style, script) {
  if (typeof html !== "string" ||
      html.includes('id="ppHeaderBrandMarkStyle"') ||
      !["ppHeaderSidebarSdkStyle", "ppFirstPaintJs", "projectManagerJsV2"].every(s => html.includes(s))) return html;
  if (html.split("</head>").length !== 2 || html.split("</body>").length !== 2) return html;
  return html.replace("</head>", () =>
    '<link rel="preload" as="image" href="/favicon.svg?v=20261203"><style id="ppHeaderBrandMarkStyle">' + style + "</style></head>"
  ).replace("</body>", () =>
    '<script id="ppHeaderBrandMarkJs">(' + script + ")();</script></body>"
  );
}
export function patchPreview(html) {
  return transform(html, css, installBrandMark.toString());
}
export function patchSource(source) {
  if (source.includes("function ppHeaderBrandMarkPage(")) return source;
  assert(source.includes("function ppFirstPaintPage("), "Approved first-paint wrapper required");
  assert(source.includes("LIFTORBIT_SHARED_FAVICON_V1"), "Shared brand asset required");
  const anchor = "const assistantHtml=ppFirstPaintPage(";
  assert.equal(source.split(anchor).length, 2, "Authenticated HTML wrapper drift");
  const lines = source.split("\n");
  const i = lines.findIndex(l => l.includes(anchor));
  assert(lines[i].trimEnd().endsWith(";"));
  lines[i] = lines[i].replace(anchor, "const assistantHtml=ppHeaderBrandMarkPage(ppFirstPaintPage(").replace(/;\s*$/, ");");
  return lines.join("\n") + "\nfunction ppHeaderBrandMarkPage(html){return (" +
    transform.toString() + ")(html," + JSON.stringify(css) + "," +
    JSON.stringify(installBrandMark.toString()) + ");}\n";
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [before, after] = process.argv.slice(2);
  assert(before && after);
  writeFileSync(after, patchSource(readFileSync(before, "utf8")), { mode: 0o600 });
}
