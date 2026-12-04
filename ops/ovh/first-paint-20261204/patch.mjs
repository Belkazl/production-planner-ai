import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Presentation-only startup barrier; the existing language, navigation,
// project, and KPI implementations remain authoritative.
function installFirstPaint(timeout) {
  "use strict";
  timeout = timeout || 30000;
  const root = document.documentElement;
  const key = "prodplan.ui.language.v1";
  function preferredLanguage() {
    try {
      const language = sessionStorage.getItem(key) || localStorage.getItem(key);
      if (language === "en" || language === "ru") return language;
    } catch {}
    return "en";
  }
  const language = preferredLanguage();
  const state = window.__PP_FIRST_PAINT_V1__ = {
    language, phase: "pending", checks: null, startedAt: performance.now()
  };
  let frame = 0, deadline = 0, stopped = false, stable = 0;
  function stop() {
    stopped = true;
    cancelAnimationFrame(frame);
    clearTimeout(deadline);
  }
  function initialized() {
    const body = document.body;
    const top = document.querySelector(".top.pp-sdk-header");
    const side = document.querySelector(".side.pp-sdk-sidebar");
    const select = document.getElementById("ppLanguageSelect");
    const plan = document.getElementById("planView");
    const planVisible = !!plan && !body?.classList.contains("projects-mode") &&
      plan.getClientRects().length > 0;
    const checks = {
      parsed: document.readyState !== "loading",
      language: !!window.__PP_LANGUAGE__?.installed &&
        root.lang === language && select?.value === language,
      shell: !!(window.__PP_HEADER_SIDEBAR_SDK_V1__ && top && side &&
        document.getElementById("ppProtectedAccount") &&
        top.querySelector(".nav>[data-pp-sdk-current]")),
      navigation: !!window.__PP_PLAN_DEFAULT_NAV_V1__,
      // Project creation controls are view-specific; the parsed native manager
      // is shared by Planning and Projects, including accounts without pmCreate.
      projects: !!document.getElementById("projectManagerJsV2"),
      overview: !planVisible || !!(
        window.__PP_PLAN_OVERVIEW_DETAILS_V1__?.layout &&
        window.__PP_PRIORITY_ORDER_V1__?.mounted &&
        document.querySelectorAll("#ppPlanOverview .pp-plan-kpi-grid > .kpi").length === 5
      )
    };
    state.checks = checks;
    return Object.values(checks).every(Boolean);
  }
  function reveal() {
    stop();
    state.phase = "ready";
    state.revealedAt = performance.now();
    root.removeAttribute("data-pp-first-paint");
    root.removeAttribute("aria-busy");
  }
  function tick() {
    if (stopped) return;
    try { stable = initialized() ? stable + 1 : 0; } catch { stable = 0; }
    if (stable >= 2) return reveal();
    frame = requestAnimationFrame(tick);
  }
  function recover() {
    if (stopped) return;
    // Background tabs can suspend animation frames, even when ready.
    try { if (initialized()) return reveal(); } catch {}
    stop();
    state.phase = "failed";
    const panel = document.createElement("section");
    panel.id = "ppFirstPaintRecovery";
    panel.setAttribute("role", "alert");
    panel.lang = language;
    const message = document.createElement("p");
    message.textContent = language === "ru"
      ? "Не удалось загрузить интерфейс. Попробуйте обновить страницу."
      : "The interface could not finish loading. Please reload the page.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = language === "ru" ? "Обновить" : "Reload";
    retry.addEventListener("click", () => location.reload());
    panel.append(message, retry);
    (document.body || root).append(panel);
    for (const child of document.body?.children || []) {
      if (child !== panel) child.inert = true;
    }
    root.setAttribute("data-pp-first-paint", "failed");
    root.removeAttribute("aria-busy");
    retry.focus();
  }
  // The head script executes before the browser encounters the body.
  // If scripts are disabled, the gate is never set.
  deadline = setTimeout(recover, timeout);
  root.setAttribute("data-pp-first-paint", "pending");
  root.setAttribute("aria-busy", "true");
  frame = requestAnimationFrame(tick);
}

const css = [
  'html[data-pp-first-paint="pending"]{background:#f7f7f7!important;color-scheme:light}',
  'html[data-pp-first-paint="pending"] body{opacity:0!important;pointer-events:none!important}',
  'html[data-pp-first-paint="pending"]::after{content:"";position:fixed;z-index:2147483647;top:50%;left:50%;width:24px;height:24px;box-sizing:border-box;margin:-12px 0 0 -12px;border:2px solid #dedede;border-top-color:#777;border-radius:50%;animation:ppFirstPaintSpin .8s linear infinite;pointer-events:none}',
  '@keyframes ppFirstPaintSpin{to{transform:rotate(360deg)}}',
  '@media(prefers-reduced-motion:reduce){html[data-pp-first-paint="pending"]::after{animation:none}}',
  'html[data-pp-first-paint="failed"] body>:not(#ppFirstPaintRecovery){visibility:hidden!important}',
  '#ppFirstPaintRecovery{position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;background:#f7f7f7;color:#0d0d0d;text-align:center;font:400 14px/1.5 system-ui,sans-serif}',
  '#ppFirstPaintRecovery button{border:0;border-radius:9999px;background:#0d0d0d;color:white;padding:10px 20px;font:inherit;cursor:pointer}'
].join("\n");

function transform(html, style, script) {
  if (typeof html !== "string" || html.includes('id="ppFirstPaintStyle"')) return html;
  const required = ["const assistantState=", "ppLanguageUiJs", "prodplan.ui.language.v1",
    "ppHeaderSidebarSdkStyle", "projectManagerJsV2"];
  if (!required.every(marker => html.includes(marker))) return html;
  if (html.split("</head>").length !== 2) return html;
  // All native styles retain their original order. Nothing is loaded from
  // an external service and no preference or project data is rewritten.
  return html.replace("</head>", () =>
    '<style id="ppFirstPaintStyle">' + style + '</style>' +
    '<script id="ppFirstPaintJs">(' + script + ')();</script></head>');
}

export function patchPreview(html) {
  return transform(html, css, installFirstPaint.toString());
}

export function patchSource(source) {
  if (source.includes("function ppFirstPaintPage(")) return source;
  const anchor = "const assistantHtml=";
  assert.equal(source.split(anchor).length, 2, "Authenticated HTML assignment drift");
  assert(source.includes("PP_PROJECT_ACTIVATION_BARRIER_V1"), "Expected approved project runtime");
  assert(source.includes("PP_PRIORITY_ORDER_V1"), "Expected approved KPI runtime");
  const lines = source.split("\n");
  const index = lines.findIndex(line => line.includes(anchor));
  assert(lines[index].trimEnd().endsWith(";"));
  lines[index] = lines[index].replace(anchor, anchor + "ppFirstPaintPage(")
    .replace(/;\s*$/, ");");
  return lines.join("\n") + "\nfunction ppFirstPaintPage(html){return (" +
    transform.toString() + ")(html," + JSON.stringify(css) + "," +
    JSON.stringify(installFirstPaint.toString()) + ");}\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [before, after] = process.argv.slice(2);
  assert(before && after);
  writeFileSync(after, patchSource(readFileSync(before, "utf8")), { mode: 0o600 });
  console.log("FIRST_PAINT_SOURCE_PASS");
}
