#!/usr/bin/env node
"use strict";
/* E2E · V11 免盯盘家庭默认首屏（GET /）：
 * 1. 首屏网络传输只请求 family.html + family_home.css + family_home.js + /api/family-brief，不请求 terminal_ui.js / decision_kernel.js，HTML+JS 总字节 <= 45KB；
 * 2. 首屏可见文字 0 个英文缩写 / 0 个拉丁字母，顶部 1 句话动作结论 + 3 个核心数字，简报正文 <= 8 行；
 * 3. 桌面 1440x900 与手机 390x844 零横向溢出、最小字号 >= 14px、零页面异常；
 * 4. 点击「研究员附录」展开后才按需懒加载 /index.html?appendix=1。 */
const { chromium, devices } = require("playwright");
const BASE = process.env.GC_BASE || "http://127.0.0.1:8788";
let n = 0;
const fails = [];
function ok(c, m) {
  if (c) n++;
  else {
    fails.push(m);
    console.error("[FAIL] " + m);
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    // 1. 桌面首屏网络载荷与零术语审计
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      const errs = [];
      require("./page_errors.js").watchErrors(page, errs);
      const loadedUrls = [];
      let syncHtmlJsBytes = 0;
      page.on("response", async (resp) => {
        const u = resp.url();
        loadedUrls.push(u);
        if (/\.(html|js)(\?|$)/.test(u) || u === BASE + "/") {
          try {
            const buf = await resp.body();
            syncHtmlJsBytes += buf.length;
          } catch (_e) {}
        }
      });
      await page.goto(BASE + "/", { waitUntil: "networkidle" });
      await page.waitForSelector("#gcFamilyHome #fhHeadline");

      ok(!loadedUrls.some((u) => /terminal_ui\.js|decision_kernel\.js|swing_quant_engine\.js/.test(u)), "initial / load fetches 0 bytes of heavy researcher bundles: " + loadedUrls.join(", "));
      ok(syncHtmlJsBytes > 0 && syncHtmlJsBytes <= 45 * 1024, "initial / HTML+JS bytes <= 45KB (got " + syncHtmlJsBytes + ")");

      const audit = await page.evaluate(() => {
        const root = document.getElementById("gcFamilyHome");
        const text = root ? root.innerText : "";
        const lines = (document.getElementById("fhBriefLines") ? document.getElementById("fhBriefLines").textContent : "").trim().split("\n").filter(Boolean);
        const nums = document.querySelectorAll("#fhCoreNums .fh-num-card").length;
        const appendixOpen = document.getElementById("gcResearchAppendix").open;
        let minFs = 99;
        document.querySelectorAll("#gcFamilyHome *").forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && Array.from(el.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim())) {
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if (fs < minFs) minFs = fs;
          }
        });
        return { text, linesCount: lines.length, nums, appendixOpen, minFs, overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth) };
      });

      ok(!/[A-Za-z]/.test(audit.text), "visible text on / has 0 English letters/abbreviations: " + (audit.text.match(/[A-Za-z]+/g) || []).join(","));
      ok(audit.linesCount >= 4 && audit.linesCount <= 8, "daily brief is strictly <= 8 lines (got " + audit.linesCount + ")");
      ok(audit.nums === 3, "hero shows 3 core numbers (got " + audit.nums + ")");
      ok(audit.appendixOpen === false, "Researcher Appendix starts collapsed");
      ok(audit.minFs >= 14 && audit.overflowX <= 1, "desktop min font >= 14px (" + audit.minFs + ") and overflowX=0 (" + audit.overflowX + ")");

      // 点击展开研究员附录 → 懒加载 iframe
      const frameResp = page.waitForResponse((r) => /index\.html\?appendix=1/.test(r.url()) && r.status() === 200);
      await page.click("#gcAppendixToggle");
      await page.waitForSelector("#gcAppendixFrame");
      await frameResp;
      ok(loadedUrls.some((u) => /index\.html\?appendix=1/.test(u)), "clicking Researcher Appendix lazy-loads /index.html?appendix=1");
      ok(errs.length === 0, "0 page errors on desktop /: " + errs.join(" | "));
      await ctx.close();
    }

    // 2. 手机 390x844 触控与零溢出审计
    {
      const ctx = await browser.newContext(Object.assign({}, devices["iPhone 13"], { viewport: { width: 390, height: 844 } }));
      const page = await ctx.newPage();
      const errs = [];
      require("./page_errors.js").watchErrors(page, errs);
      await page.goto(BASE + "/", { waitUntil: "networkidle" });
      const mob = await page.evaluate(() => ({
        vw: window.innerWidth,
        scrollW: document.documentElement.scrollWidth,
        btnHeights: Array.from(document.querySelectorAll("#gcFamilyHome .fh-btn, #gcFamilyHome .fh-select")).map((b) => Math.round(b.getBoundingClientRect().height))
      }));
      ok(mob.vw === 390 && mob.scrollW <= 391, "mobile 390px zero horizontal overflow (" + mob.scrollW + ")");
      ok(mob.btnHeights.every((h) => h >= 44), "mobile touch targets all >= 44px: " + mob.btnHeights.join(","));
      ok(errs.length === 0, "0 page errors on mobile /: " + errs.join(" | "));
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (fails.length) {
    console.error("v11_family_home FAILED (" + fails.length + ")");
    process.exit(1);
  }
  console.log("[PASS] e2e v11_family_home: " + n + " assertions");
})();
