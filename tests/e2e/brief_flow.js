#!/usr/bin/env node
"use strict";
/* 浏览器级：今晚简报的整条动线。只打本地开发服务器，行情用 tests/fixtures 的真实样本回放（见 brief_scenario.js）。
 *   1. 打开就是今晚简报；三个去处都在；没有页面报错、没有出本机的请求
 *   2. 任何一只票 / ETF / 指数，点一下就到完整图表；按 "/" 搜索回车也是一步到图表
 *   3. 简报上的每个抽屉入口都通到还在的 V10 能力（条件单、账户与双舱、危机定性、压力推演、外盘、题材、快讯）
 *   4. 简报上的数和别处是同一个数（止损、保级线、风险预算）
 *   5. 手机：底部三个去处够得着，点得中
 * 用法：node tests/e2e/brief_flow.js [--base http://127.0.0.1:8788] */
const { chromium, devices } = require("playwright");
const { installBriefScenario } = require("./brief_scenario.js");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("--base", "http://127.0.0.1:8788");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) { console.error("refusing non-local base: " + BASE); process.exit(2); }
let n = 0;
const fails = [];
const ok = (c, m) => { if (c) n++; else { fails.push(m); console.error("[FAIL] " + m); } };
const state = (page) => page.evaluate(() => {
  const s = window.LanShuApp.getState();
  const active = document.querySelector(".view-panel.active");
  return { view: active ? active.id : null, code: s.activeCode, dest: document.documentElement.getAttribute("data-gc-dest") };
});
async function open(browser, ctxOpts, scenario) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  // mock_market 接管所有非本机请求：行情用真实样本回放，其余一律掐掉（stats.foreign 记的就是被掐掉的）
  const stats = await installBriefScenario(page, scenario);
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.LanShuApp && window.GuanChaoBrief && document.querySelector("#viewBrief .gb-brief"));
  await page.waitForFunction(() => document.querySelectorAll("#viewBrief .gb-art").length >= 2, null, { timeout: 15000 });
  return { ctx, page, errors, stats };
}
const toBrief = async (page) => {
  await page.click('#gcDest .gc-dest-btn[data-dest="brief"]');
  await page.waitForFunction(() => document.querySelector("#viewBrief.active .gb-brief"));
};
(async () => {
  const browser = await chromium.launch();
  // ================= 桌面：外婆账本情景（688203 奔跑仓 + 000034 炸板） =================
  {
    const { ctx, page, errors, stats } = await open(browser, { viewport: { width: 1440, height: 900 } }, { account: "family-elder", lead: "demo" });
    let s = await state(page);
    ok(s.view === "viewBrief" && s.dest === "brief", "boot lands on Tonight's Brief (got " + JSON.stringify(s) + ")");
    const dests = await page.$$eval("#gcDest .gc-dest-btn", (els) => els.map((e) => e.getAttribute("data-dest") + ":" + e.textContent.trim() + ":" + (e.offsetParent !== null)));
    ok(dests.join("|") === "brief:今晚简报:true|chart:个股图表:true|risk:双舱持仓与风控:true", "exactly three destinations, all visible: " + dests.join("|"));

    // —— 一次点击到图表：今晚要做的事 / 持仓名 / 观察名单 / ETF 雷达 / 指数 ——
    await page.click('#viewBrief .gb-todo [data-gb-jump="688203"]');
    await page.waitForFunction(() => document.querySelector("#viewChart.active"));
    s = await state(page);
    ok(s.view === "viewChart" && s.code === "688203" && s.dest === "chart", "todo line → chart of 688203 in one click (got " + JSON.stringify(s) + ")");
    ok(await page.evaluate(() => { const c = document.querySelector("#viewChart canvas"); return !!c && c.getBoundingClientRect().width > 300; }), "the full interactive chart canvas is on screen");
    await toBrief(page);
    await page.click('#viewBrief .gb-art [data-gb-jump="000034"]');
    s = await state(page);
    ok(s.view === "viewChart" && s.code === "000034", "holding name → chart of 000034 in one click");
    await toBrief(page);
    await page.click('#gbRadar [data-gb-jump="588200"]');
    await page.waitForFunction(() => window.LanShuApp.getState().activeCode === "588200", null, { timeout: 8000 });
    s = await state(page);
    ok(s.view === "viewChart" && s.code === "588200", "ETF chip on the squeeze radar → chart of 588200 in one click (off-pool code)");
    await toBrief(page);
    await page.click('#indexTape [data-idx="sh000688"]');
    s = await state(page);
    ok(s.view === "viewChart" && s.code === "sh000688" && s.dest === "chart", "index chip → chart of 科创50 in one click from the Brief");

    // —— "/" 搜索：从简报出发，回车一步到图表 ——
    await toBrief(page);
    await page.keyboard.press("/");
    await page.waitForFunction(() => { const o = document.getElementById("gcSearchOverlay"); return o && !o.hidden; });
    await page.keyboard.type("512480");
    await page.waitForFunction(() => document.querySelectorAll("#gcSearchList > *").length > 0, null, { timeout: 8000 });
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.LanShuApp.getState().activeCode === "512480", null, { timeout: 8000 });
    s = await state(page);
    ok(s.view === "viewChart" && s.code === "512480" && s.dest === "chart", 'press "/" on the Brief, type a code, Enter → its chart (got ' + JSON.stringify(s) + ")");
    await toBrief(page);
    await page.click("#gcSearchBtn");
    ok(await page.evaluate(() => { const o = document.getElementById("gcSearchOverlay"); return !!o && !o.hidden; }), "the persistent top search bar opens search from the Brief");
    await page.keyboard.press("Escape");

    // —— 抽屉入口都通到还在的能力 ——
    const links = [
      ['#gbFloor [data-gb-anchor="v10OrderBox"]', "viewV10", "v10OrderBox", "risk"],
      ['#gbFloor [data-gb-anchor="v10PodBox"]', "viewV10", "v10PodBox", "risk"],
      ['#gbFloor [data-gb-view="viewStress"]', "viewStress", null, "risk"],
      ['#gbLead [data-gb-view="viewMacroAuction"]', "viewMacroAuction", null, "brief"],
      ['#gbRadar [data-gb-view="viewThemes"]', "viewThemes", null, "brief"],
      ['#gbNewsTape [data-gb-view="viewNews"]', "viewNews", null, "brief"],
    ];
    for (const [sel, view, anchor, dest] of links) {
      await toBrief(page);
      await page.click(sel);
      await page.waitForTimeout(250);
      s = await state(page);
      const filled = await page.evaluate(({ view, anchor }) => {
        const el = document.getElementById(anchor || view);
        if (!el) return "missing";
        const r = el.getBoundingClientRect();
        return el.textContent.trim().length > 20 && r.height > 20 ? "ok" : "empty(" + el.textContent.trim().length + "," + Math.round(r.height) + ")";
      }, { view, anchor });
      ok(s.view === view && s.dest === dest && filled === "ok", sel + " → " + view + (anchor ? "#" + anchor : "") + " in destination " + dest + " (got " + JSON.stringify(s) + ", " + filled + ")");
    }
    // 双舱页里：条件单导出、契约卡、压力回放的入口都在
    await page.evaluate(() => window.LanShuApp.switchView("viewV10"));
    await page.waitForTimeout(300);
    const v10 = await page.evaluate(() => ({
      order: document.getElementById("v10OrderBox").textContent,
      pod: document.getElementById("v10PodBox").textContent,
      replay: !!document.getElementById("v10RunReplay"),
      lock: !!document.getElementById("v10LockContract"),
      exportBtns: Array.from(document.querySelectorAll("#v10OrderBox button")).map((b) => b.textContent.trim()).join("|"),
    }));
    ok(v10.replay && v10.lock && /QMT|导出|复制/.test(v10.exportBtns), "V10 workbench still offers order export, contract lock and stress replay (" + v10.exportBtns + ")");

    // —— 同一个数：简报上的止损 = 内核的止损 = 图表页的止损 ——
    await toBrief(page);
    const same = await page.evaluate(() => {
      const K = window.GuanChaoKernel, app = window.LanShuApp, st = app.getState();
      const vm = window.GuanChaoBrief.build();
      return vm.holdings.map((c) => {
        const h = st.holdings.find((x) => x.code === c.code);
        const stock = app.getSim().stocks.find((x) => x.code === c.code) || { code: c.code, name: c.name };
        return { code: c.code, card: c.stopText, kernel: K.fmtStop(stock, h), art: document.getElementById("gbCard-" + c.code).textContent };
      });
    });
    ok(same.length === 2 && same.every((x) => x.card === x.kernel && /^\d+\.\d{2}$/.test(x.card)), "Brief stop = kernel stop for every holding: " + same.map((x) => x.code + " " + x.card + "/" + x.kernel).join(", "));
    await page.click('#viewBrief .gb-art [data-gb-jump="000034"]');
    await page.waitForTimeout(700);
    const chartStop = await page.evaluate(() => (document.getElementById("rStopPx") || {}).textContent || "");
    ok(chartStop.indexOf(same.find((x) => x.code === "000034").card) >= 0, "the chart page shows the same stop as the Brief card (" + chartStop.trim().slice(0, 30) + ")");

    // —— 抽屉：点开「依据与出处」，重画后仍然开着 ——
    await toBrief(page);
    await page.click('#gbCard-688203 details[data-gb-key="ev-688203"] > summary');
    await page.waitForTimeout(3400); // 等过一次 3 秒定时重画
    ok(await page.evaluate(() => document.querySelector('#gbCard-688203 details[data-gb-key="ev-688203"]').open), "an opened evidence drawer survives the periodic re-render");
    ok(errors.length === 0, "no page errors: " + errors.slice(0, 3).join(" | "));
    ok(stats.quoteHits > 0, "quotes came from the fixture replay; every other off-machine request was aborted by the mock (" + stats.foreign.length + " aborted)");
    await ctx.close();
  }
  // ================= 桌面：主理人账本，保级线与风险预算和双舱页是同一口径 =================
  {
    const { ctx, page, errors } = await open(browser, { viewport: { width: 1440, height: 900 } }, { lead: "real" });
    const a = await page.evaluate(() => {
      const s = window.GuanChaoV10.summary();
      const f = document.getElementById("gbFloor").textContent;
      const fmt = (v) => Math.round(v).toLocaleString("en-US");
      return { s, f, hasFloor: f.indexOf(fmt(s.floorYuan)) >= 0, hasCushion: f.indexOf(fmt(s.cushionYuan)) >= 0, hasBudget: f.indexOf(fmt(s.budgetYuan)) >= 0, hasUsed: f.indexOf(fmt(s.usedYuan)) >= 0, lead: document.getElementById("gbLead").textContent };
    });
    ok(a.s.configured && a.s.principalYuan === 510000 && a.s.floorYuan === 500000 && a.s.budgetYuan === 16000, "account summary: principal 510,000 / STAR floor 500,000 / risk budget 16,000");
    ok(a.hasFloor && a.hasCushion && a.hasBudget && a.hasUsed, "the Brief prints the summary's floor, cushion, budget and used amounts");
    ok(/未核验/.test(a.lead) && !/[+−-]\d+\.\d%/.test(a.lead), "production v4.1.0 global payload (no quote time) → lead is 未核验 with no numbers");
    await page.evaluate(() => window.LanShuApp.switchView("viewV10"));
    await page.waitForTimeout(400);
    const v10txt = await page.evaluate(() => document.getElementById("v10AccountBox").textContent.replace(/\s+/g, ""));
    const usedFmt = Math.round(a.s.usedYuan).toLocaleString("en-US");
    const remFmt = Math.round(a.s.remainingYuan).toLocaleString("en-US");
    ok(v10txt.indexOf(usedFmt) >= 0 || v10txt.indexOf(remFmt) >= 0, "the V10 account box shows the same used/remaining budget figure as the Brief (" + usedFmt + " / " + remFmt + ")");
    ok(errors.length === 0, "no page errors (owner ledger): " + errors.slice(0, 3).join(" | "));
    await ctx.close();
  }
  // ================= 手机 390×844 =================
  {
    const { ctx, page, errors } = await open(browser, Object.assign({}, devices["iPhone 13"], { viewport: { width: 390, height: 844 } }), { account: "family-elder", lead: "demo" });
    const m = await page.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const bar = Array.from(document.querySelectorAll("#gcDest .gc-dest-btn")).map((e) => { const r = e.getBoundingClientRect(); return { h: Math.round(r.height), bottom: Math.round(r.bottom), top: Math.round(r.top) }; });
      const small = Array.from(document.querySelectorAll("#viewBrief button, #viewBrief summary")).filter(vis).filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.className + ":" + Math.round(e.getBoundingClientRect().height));
      return { bar, small, scrollW: document.documentElement.scrollWidth, vw: window.innerWidth, vh: window.innerHeight, firstIf: (document.querySelector("#viewBrief .gb-todo li") || document.body).getBoundingClientRect().top };
    });
    ok(m.bar.length === 3 && m.bar.every((b) => b.h >= 44 && b.bottom <= m.vh + 1 && b.top > m.vh * 0.8), "mobile: three destinations sit in a thumb-reach bottom bar, each ≥ 44px tall " + JSON.stringify(m.bar));
    ok(m.small.length === 0, "mobile: every tap target on the Brief is ≥ 44px tall (offenders: " + m.small.slice(0, 5).join(", ") + ")");
    ok(m.scrollW <= m.vw + 1, "mobile: no horizontal scroll (" + m.scrollW + " vs " + m.vw + ")");
    ok(m.firstIf > 0 && m.firstIf < m.vh * 0.6, "mobile: the first thing to do tonight is in the first screen (y=" + Math.round(m.firstIf) + ")");
    await page.tap('#viewBrief .gb-todo [data-gb-jump="688203"]');
    await page.waitForFunction(() => document.querySelector("#viewChart.active"));
    const s = await state(page);
    const canvasVisible = await page.evaluate(() => { const c = document.querySelector("#viewChart canvas"); if (!c) return false; const r = c.getBoundingClientRect(); return r.width > 200 && r.top < window.innerHeight && r.bottom > 0; });
    ok(s.view === "viewChart" && s.code === "688203" && canvasVisible, "mobile: one tap on a todo line shows that chart");
    ok(errors.length === 0, "no page errors (mobile): " + errors.slice(0, 3).join(" | "));
    await ctx.close();
  }
  await browser.close();
  if (fails.length) { console.error("[FAIL] brief_flow: " + fails.length + " failed, " + n + " passed"); process.exit(1); }
  console.log("[PASS] brief_flow: " + n + " assertions");
})().catch((e) => { console.error("[FAIL] brief_flow threw: " + (e && e.stack ? e.stack : e)); process.exit(1); });
