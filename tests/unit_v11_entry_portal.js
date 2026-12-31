"use strict";
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
let failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(msg);
    console.error("FAIL:", msg);
  }
}

function makeAssetsMock(prettyUrlRedirects) {
  const entryHtml = read("entry.html");
  const familyHtml = read("family.html");
  const indexHtml = read("index.html");
  return {
    fetch: async (req) => {
      const u = new URL(req.url);
      const p = u.pathname;
      if (prettyUrlRedirects) {
        // Simulate Cloudflare Pages pretty-URL 308 redirects on .html paths
        if (p === "/entry.html") return new Response(null, { status: 308, headers: { Location: "/entry" } });
        if (p === "/family.html") return new Response(null, { status: 308, headers: { Location: "/family" } });
        if (p === "/index.html") return new Response(null, { status: 308, headers: { Location: "/" } });
        if (p === "/entry") return new Response(entryHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        if (p === "/family") return new Response(familyHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        if (p === "/") return new Response(indexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        return new Response("NOT_FOUND", { status: 404 });
      }
      if (p === "/entry.html") return new Response(entryHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      if (p === "/family.html") return new Response(familyHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      if (p === "/index.html") return new Response(indexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      return new Response("NOT_FOUND", { status: 404 });
    }
  };
}

async function main() {
  // 1. entry.html 体积、零外链、双卡片、触控热区、偏好双写与异步红绿灯检查
  const entryHtml = read("entry.html");
  const entryBytes = Buffer.byteLength(entryHtml, "utf8");
  ok(entryBytes <= 12 * 1024, "entry.html size <= 12KB (got " + entryBytes + " bytes)");
  ok(entryBytes <= 12000, "entry.html size <= 12000 bytes (got " + entryBytes + " bytes)");
  ok(!/<link\b/i.test(entryHtml), "entry.html has 0 external <link> tags");
  ok(!/<script\b[^>]*\bsrc=/i.test(entryHtml), "entry.html has 0 external <script src>");
  ok(!/https?:\/\//i.test(entryHtml), "entry.html has 0 external http(s) URLs");
  ok(/id="gcEntryPortal"/.test(entryHtml), "entry.html contains #gcEntryPortal root");
  ok(/id="btnEnterPro"[^>]*href="\/pro"/.test(entryHtml), "entry.html Pro CTA links to canonical /pro");
  ok(/id="btnEnterFamily"[^>]*href="\/family"/.test(entryHtml), "entry.html Family CTA links to canonical /family");
  ok(/id="rememberChoice"/.test(entryHtml), "entry.html contains #rememberChoice toggle");
  ok(/document\.cookie/.test(entryHtml) && /localStorage/.test(entryHtml), "entry.html dual-writes Cookie and localStorage");
  ok(/fetch\(["']\/api\/family-brief["']/.test(entryHtml), "entry.html asynchronously fetches /api/family-brief");
  ok(/min-height:58px/.test(entryHtml) && /min-height:62px/.test(entryHtml) && /min-height:56px/.test(entryHtml), "entry.html tap targets >= 56px");
  ok(/location\.hash/.test(entryHtml) && /#\/elder/.test(entryHtml), "entry.html forwards #/elder hash seamlessly to /pro#/elder");

  // 2. 双向 1 键切换入口与 wrangler.jsonc 检查
  const idxHtml = read("index.html");
  const famHtml = read("family.html");
  const wranglerRaw = read("wrangler.jsonc");
  ok(/id="btnBackFamilyHome"[^>]*href="\/family"/.test(idxHtml), "index.html top switcher links to /family");
  ok(/id="btnChooseVersion"[^>]*href="\/\?choose=1"/.test(idxHtml), "index.html top switcher links to /?choose=1");
  ok(/id="fhSwitchPro"[^>]*href="\/pro"/.test(famHtml), "family.html top switcher links to /pro");
  ok(/id="fhSwitchEntry"[^>]*href="\/\?choose=1"/.test(famHtml), "family.html top switcher links to /?choose=1");
  ok(/id="fhFullAppendixLink"[^>]*href="\/pro\?appendix=1"/.test(famHtml), "family.html appendix link uses canonical /pro?appendix=1");
  ok(/"\/pro"/.test(wranglerRaw) && /"\/pro\/"/.test(wranglerRaw), "wrangler.jsonc run_worker_first includes /pro and /pro/");

  // 3. 自动化路由矩阵测试：10 条入口路径 × 3 种偏好态 × 2 种 ASSETS 行为（直出 & Pages 308）= 60 次端到端验算
  const workerSrc = fs.readFileSync(path.join(ROOT, "_worker.js"));
  const handler = (await import("data:text/javascript;base64," + workerSrc.toString("base64"))).default;

  const PREFS = [
    { name: "none", cookie: "" },
    { name: "pro", cookie: "gc_mode=pro" },
    { name: "family", cookie: "gc_mode=family" }
  ];

  // Expected page markers:
  // ENTRY  -> id="gcEntryPortal"
  // PRO    -> id="btnChooseVersion"
  // FAMILY -> id="gcFamilyHome"
  // ELDER_302 -> HTTP 302 Location: https://edge.test/#/elder
  const ROUTES = [
    { path: "/", expect: { none: "ENTRY", pro: "PRO", family: "FAMILY" } },
    { path: "/?choose=1", expect: { none: "ENTRY", pro: "ENTRY", family: "ENTRY" } },
    { path: "/?pro=1", expect: { none: "PRO", pro: "PRO", family: "PRO" } },
    { path: "/?appendix=1", expect: { none: "PRO", pro: "PRO", family: "PRO" } },
    { path: "/pro", expect: { none: "PRO", pro: "PRO", family: "PRO" } },
    { path: "/pro/", expect: { none: "PRO", pro: "PRO", family: "PRO" } },
    { path: "/family", expect: { none: "FAMILY", pro: "FAMILY", family: "FAMILY" } },
    { path: "/family/", expect: { none: "FAMILY", pro: "FAMILY", family: "FAMILY" } },
    { path: "/elder", expect: { none: "ELDER_302", pro: "ELDER_302", family: "ELDER_302" } },
    { path: "/elder/", expect: { none: "ELDER_302", pro: "ELDER_302", family: "ELDER_302" } }
  ];

  for (const prettyMode of [false, true]) {
    const modeTag = prettyMode ? "pages-308" : "direct";
    const env = { ASSETS: makeAssetsMock(prettyMode) };
    for (const route of ROUTES) {
      for (const pref of PREFS) {
        const headers = pref.cookie ? { Cookie: pref.cookie } : {};
        const req = new Request("https://edge.test" + route.path, { headers });
        const resp = await handler.fetch(req, env);
        const want = route.expect[pref.name];
        const label = `[${modeTag}] ${route.path} (pref=${pref.name}) -> ${want}`;
        if (want === "ELDER_302") {
          const loc = resp.headers.get("Location") || "";
          ok(resp.status === 302 && loc === "https://edge.test/#/elder", label + " (got " + resp.status + " " + loc + ")");
        } else {
          const body = await resp.text();
          ok(resp.status === 200, label + " status 200 (got " + resp.status + ")");
          ok(resp.status !== 404 && !(resp.status >= 300 && resp.status < 400), label + " no 404/redirect loop");
          if (want === "ENTRY") {
            ok(body.includes('id="gcEntryPortal"'), label + " serves entry.html");
          } else if (want === "PRO") {
            ok(body.includes('id="btnChooseVersion"') && body.includes('id="btnBackFamilyHome"'), label + " serves index.html (pro)");
          } else if (want === "FAMILY") {
            ok(body.includes('id="gcFamilyHome"') && body.includes('id="fhSwitchPro"'), label + " serves family.html (elder)");
          }
          if (route.path === "/" || route.path.startsWith("/?")) {
            ok((resp.headers.get("Vary") || "").includes("Cookie"), label + " sets Vary: Cookie");
          }
          ok((resp.headers.get("Cache-Control") || "").includes("no-store"), label + " sets Cache-Control: no-store");
        }
      }
    }
  }

  console.log(`[PASS] unit_v11_entry_portal: ${passed} assertions (entry.html=${entryBytes}B)`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
