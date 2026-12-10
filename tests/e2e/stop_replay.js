#!/usr/bin/env node
"use strict";
/* 浏览器级回放：同一只票，行情跳 N 次、页面上的日线被新旧响应来回覆盖，
 * 屏幕上所有显示止损的位置必须始终是同一个数。只打本地开发服务器。
 * 用法：node tests/e2e/stop_replay.js [--base http://127.0.0.1:8788] [--code 002081] [--polls 200] */
const { chromium } = require("playwright");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("--base", "http://127.0.0.1:8788");
const CODE = arg("--code", "002081");
const POLLS = Number(arg("--polls", 200));
const LEGACY = process.argv.includes("--legacy"); // 对旧版本跑同一回放，只统计、不判定
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) { console.error("refusing non-local base: " + BASE); process.exit(2); }
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [], foreign = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  page.on("requestfinished", (r) => { if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(r.url()) && !/^(data|blob):/.test(r.url())) foreign.push(r.url()); });
  await page.addInitScript(() => { try { localStorage.setItem("guanchao_ui_mode_v1", "pro"); } catch (e) {} });
  // 页面会一直轮询，不等 networkidle；一切非本机请求直接掐掉（测试绝不出本机）
  await page.route("**/*", (route) => (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(route.request().url()) ? route.continue() : route.abort()));
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.LanShuApp && window.LanShuApp.getSim().stocks.length > 0);
  const out = await page.evaluate(async ({ CODE, POLLS }) => {
    const app = window.LanShuApp, st = app.getState();
    // 走用户真实的一键路径（搜索/点股票 → 行情图表），不直接改内部状态
    if (window.__LANSHU_SELECT_STOCK__) window.__LANSHU_SELECT_STOCK__(CODE); else { st.activeCode = CODE; st.selectedStock = CODE; }
    if (app.switchView && st.activeView !== "viewChart") app.switchView("viewChart");
    app.rerender();
    await new Promise((r) => setTimeout(r, 600));
    const full = st.data.stock_bars[CODE].slice();
    const sim0 = app.getSim().stocks.find((x) => x.code === CODE);
    const K = window.GuanChaoKernel;
    const expected = K ? K.stopFor(sim0) : null;
    const basePx = sim0.px;
    const sels = ["#rStopPx", "#chMeta", "#gcChartActionBanner", "#rUnifiedSwingPlanBox", '#alertList .alert-item[data-jump="' + CODE + '"]', '[data-hold-row="' + CODE + '"]', "#viewHoldings", "#elderPortfolioCards"];
    const seen = {}, perSel = {};
    let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < POLLS; i++) {
      // 行情跳动（±6% 内）
      const px = +(basePx * (0.94 + rnd() * 0.12)).toFixed(2);
      const q = st.liveQuotes[CODE] || (st.liveQuotes[CODE] = { code: CODE });
      q.price = px; q.pct = +(100 * (px / basePx - 1)).toFixed(2); q.isSeed = false; q.high = Math.max(px, basePx); q.low = Math.min(px, basePx);
      // 页面上的日线被不同来源来回覆盖：完整 / 截短 / 旧的 / 补了盘中这根的 / 空
      const k = i % 5;
      const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
      st.data.stock_bars[CODE] = k === 0 ? full.slice() : k === 1 ? full.slice(0, 40) : k === 2 ? full.slice(0, full.length - 3) : k === 3 ? full.concat([{ d: today, o: basePx, h: px * 1.01, l: px * 0.99, c: px, v: 12345 }]) : [];
      app.rerender();
      await new Promise((r) => setTimeout(r, 0));
      sels.forEach((sel) => {
        document.querySelectorAll(sel).forEach((el) => {
          const txt = (el.innerText || el.textContent || "");
          const scope = sel === "#viewHoldings" || sel === "#elderPortfolioCards" ? "" : txt;
          const re = sel === "#rStopPx" ? /(\d+\.\d{2})/g : /(?:止损|保护价|割肉|止)\s*[¥￥]?\s*(\d+\.\d{2})/g; let m;
          while ((m = re.exec(scope))) { seen[m[1]] = (seen[m[1]] || 0) + 1; (perSel[sel] = perSel[sel] || {})[m[1]] = 1; }
        });
      });
    }
    return { expected, seen, perSel: Object.fromEntries(Object.entries(perSel).map(([k, v]) => [k, Object.keys(v)])), kernelNow: K ? K.stopFor(app.getSim().stocks.find((x) => x.code === CODE)) : null };
  }, { CODE, POLLS });
  await browser.close();
  const distinct = Object.keys(out.seen);
  console.log(JSON.stringify({ code: CODE, polls: POLLS, expected: out.expected, kernelAfter: out.kernelNow, distinctStopsOnScreen: distinct, samples: out.seen, where: out.perSel, pageErrors: errors.length, foreignRequests: foreign.length }, null, 1));
  if (LEGACY) { console.log("LEGACY RUN: " + distinct.length + " distinct stop value(s) on screen"); process.exit(0); }
  const pass = distinct.length === 1 && Number(distinct[0]) === out.expected && out.kernelNow === out.expected && errors.length === 0 && foreign.length === 0;
  if (errors.length) console.log("page errors:", errors.slice(0, 5));
  console.log(pass ? "STOP REPLAY PASSED" : "STOP REPLAY FAILED");
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
