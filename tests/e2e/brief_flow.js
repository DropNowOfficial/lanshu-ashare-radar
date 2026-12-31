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
  require("./page_errors.js").watchErrors(page, errors);
  // mock_market 接管所有非本机请求：行情用真实样本回放，其余一律掐掉（stats.foreign 记的就是被掐掉的）
  const stats = await installBriefScenario(page, scenario);
  await page.goto(BASE + "/?appendix=1", { waitUntil: "domcontentloaded" });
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

    // 没打开过的分区不预先渲染：简报首屏只背自己的节点，点进去才画
    const count = (id) => page.evaluate((i) => document.querySelectorAll("#" + i + " *").length, id);
    const cold = {};
    for (const v of ["viewThemes", "viewScreener", "viewRisk", "viewNews", "viewQuantLab", "viewMacroAuction"]) cold[v] = await count(v);
    const totalCold = await page.evaluate(() => document.querySelectorAll("body *").length);
    ok(Object.values(cold).every((c) => c < 260), "views that were never opened are not pre-rendered: " + JSON.stringify(cold));
    ok(totalCold < 4200, "home DOM is under 4,200 nodes (was 8,266 before U7): " + totalCold);
    for (const v of ["viewThemes", "viewScreener", "viewRisk", "viewNews"]) {
      await page.evaluate((x) => window.LanShuApp.switchView(x), v);
      await page.waitForTimeout(350);
      const warm = await count(v);
      // 板块题材页现在只画内核给的两张榜：没有板块数据时只有两个标题和一句“未核验”，所以不按节点数判
      if (v === "viewThemes") ok(cold[v] < 30 && warm > cold[v] && (await page.$$eval("#gcThemeMain .gc-md-hd, #gcThemeTraps .gc-md-hd", (e) => e.length)) === 2, v + " draws its two lists only when opened (" + cold[v] + " → " + warm + " nodes)");
      else if (v === "viewNews") ok(warm > cold[v] + 20, v + " draws its (now lean) desk only when opened (" + cold[v] + " → " + warm + " nodes)");
      else ok(warm > cold[v] + 100, v + " renders when opened (" + cold[v] + " → " + warm + " nodes)");
      if (v === "viewNews") {
        // 沙箱里快讯上游一条都接不上：列表必须是空的并说明原因，不能拿旧存档顶上
        const news = await page.evaluate(() => ({ list: document.getElementById("newsTimelineList").innerText, all: document.getElementById("viewNews").innerText }));
        ok(/没接上/.test(news.list) && /未核验/.test(news.list) && !/无匹配当前筛选条件/.test(news.list), "news with no upstream says it is not connected and unverified: " + news.list.slice(0, 60));
        ok(!/12-0[89]收盘|离线复盘快讯基线|收盘终审/.test(news.all), "the news view shows no archived flashes and no frozen closing verdict");
      }
    }
    await toBrief(page);
    // 雷达上的两只 ETF 不在股票池里，也要跟着轮询行情：隔夜传导里的「昨收」用三位小数的真实报价，不用两位的日线
    const rq = await page.evaluate(() => { const q = window.LanShuApp.getState().liveQuotes["588200"]; return q ? { px: q.price, seed: !!q.isSeed } : null; });
    ok(rq && !rq.seed && rq.px > 0, "radar ETF quotes are polled without the user opening them (got " + JSON.stringify(rq) + ")");
    // 简报上每只票（持仓 + 观察名单）的日线都要是开页后现取的：没点开过图表的池内票不能一直用随包存档的旧日线算价位
    await page.waitForTimeout(1500);
    const hyd = await page.evaluate(() => {
      const st = window.LanShuApp.getState();
      const v = window.GuanChaoBrief.build();
      return v.holdings.concat(v.watch).map((c) => { const b = st.data.stock_bars[c.code] || []; return { code: c.code, focused: st.activeCode === c.code, fetched: st.enrichedKlineSet.has(c.code), last: b.length ? b[b.length - 1].d : null }; });
    });
    ok(hyd.length >= 3 && hyd.some((x) => !x.focused) && hyd.every((x) => x.fetched && x.last === "2026-12-10"), "every Brief card runs on daily bars fetched after load (last bar 2026-12-10), not only the focused stock: " + JSON.stringify(hyd));
    // 隔夜传导标题的颜色跟行情走：和同方向那条腿的涨跌幅是同一个颜色（实际算出来的颜色，不只是类名）
    const leadColor = await page.evaluate(() => {
      const L = window.GuanChaoBrief.build().lead;
      const col = (el) => (el ? getComputedStyle(el).color : null);
      const probe = document.createElement("span");
      probe.className = L.bias === "TAILWIND" ? "up" : "down";
      document.querySelector("#viewBrief .gb-brief").appendChild(probe);
      const want = col(probe);
      probe.remove();
      return { bias: L.bias, want, deck: col(document.querySelector("#viewBrief .gb-deck")), title: col(document.querySelector("#gbLead .gb-title")), ink: col(document.querySelector("#viewBrief .gb-kicker")) };
    });
    ok(/^(TAILWIND|HEADWIND)$/.test(leadColor.bias) && leadColor.deck === leadColor.want && leadColor.title === leadColor.want && leadColor.want !== leadColor.ink, "lead headline is painted in the market colour of its direction: " + JSON.stringify(leadColor));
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
    // 场内 ETF 不是公司：不查个股盈利，也不拿一个默认 PE 冒充；相对强弱按指数真实的 20 日涨幅算
    const etf = await page.evaluate(() => {
      const st = window.LanShuApp.getState();
      const row = st.data.watchlist.find((w) => w.code === "588200");
      const sim = window.LanShuApp.getSim().stocks.find((x) => x.code === "588200");
      const bars = st.data.stock_bars["588200"] || [], idx = st.data.sse_bars || [];
      const last = bars[bars.length - 1], base = bars[bars.length - 21];
      const iLast = last && idx.find((b) => b.d === last.d), iBase = base && idx.find((b) => b.d === base.d);
      const expect = last && base && iLast && iBase ? +(100 * (last.c / base.c - 1) - 100 * (iLast.c / iBase.c - 1)).toFixed(2) : null;
      return { pe: row ? row.pe : "norow", g2: sim ? sim.gates[1].val : "", g2pass: sim ? sim.gates[1].pass : null, rs20: row ? row.rs20_pct : "norow", expect, aligned: !!(iLast && iBase), nbars: bars.length, g4: sim ? sim.gates[3].val : "" };
    });
    ok(etf.pe === null && /ETF/.test(etf.g2) && !/亏损|PE 20/.test(etf.g2) && etf.g2pass === true, "ETF row carries no invented PE and G2 says it is an ETF (got pe=" + etf.pe + ", " + etf.g2 + ")");
    ok(etf.nbars > 21 && etf.rs20 === etf.expect && (etf.aligned || /--/.test(etf.g4)), "RS20 = the ETF's 20-day return minus the index's over the same dates, or unverified when the dates do not line up (got " + etf.rs20 + ", expected " + etf.expect + ", aligned " + etf.aligned + ")");
    // 行情和日线都取不到时退回公告档案：只有两个真实收盘价，其余一律未核验
    await page.evaluate(() => window.LanShuApp.resolveAndOpen("603607"));
    await page.waitForFunction(() => window.LanShuApp.getState().activeCode === "603607", null, { timeout: 8000 });
    await page.waitForTimeout(600);
    const seed = await page.evaluate(async () => {
      const app = window.LanShuApp, st = app.getState();
      const bars = st.data.stock_bars["603607"] || [];
      const sim = app.getSim().stocks.find((x) => x.code === "603607");
      const bad = [];
      for (const v of ["viewScreener", "viewRisk", "viewPortfolio", "viewChart"]) {
        app.switchView(v);
        await new Promise((r) => setTimeout(r, 250));
        document.querySelectorAll(".view-panel.active, #paneLeft, #paneRight").forEach((el) => { const m = el.innerText.match(/.{0,24}(NaN|undefined|Infinity|Qnull|null\/100).{0,12}/g); if (m) bad.push(el.id + ": " + m[0]); });
      }
      return { n: bars.length, vols: bars.map((b) => b.v), seedFlags: bars.map((b) => b.seed === true), label: sim ? sim.simLabel : "", bias: sim ? sim.simBias : "nosim", ma20: sim ? sim.simMa20 : "nosim", ruleA: sim ? sim.simRuleA : null, ruleC: sim ? sim.simRuleC : null, stop: window.GuanChaoKernel.fmtStop(sim || { code: "603607" }), bad };
    });
    ok(seed.n === 2 && seed.vols.every((v) => v === null) && seed.seedFlags.every(Boolean), "archive fallback: two placeholder bars, volume unknown (null), flagged as seed");
    ok(/未核验/.test(seed.label) && seed.bias === null && seed.ma20 === null && seed.ruleA === false && seed.ruleC === false && seed.stop === "未核验", "archive fallback: no MA / bias / rule verdict is invented (label: " + seed.label + ", bias " + seed.bias + ", ma20 " + seed.ma20 + ")");
    ok(seed.bad.length === 0, "archive fallback row prints no NaN / Infinity / undefined anywhere: " + seed.bad.slice(0, 3).join(" | "));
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
    // —— 压力测试的假想价只留在压力测试页：离开就复原，简报与长辈页只显示真实行情 ——
    await page.evaluate(() => window.LanShuApp.switchView("viewStress"));
    await page.evaluate(() => document.querySelector('#viewStress [data-sh="-4.9"]').click());
    const inStress = await page.evaluate(() => ({ shock: window.LanShuApp.getState().shockPct, sim: (window.LanShuApp.getSim().stocks.find((x) => x.code === "688203") || {}).px, real: window.LanShuApp.getState().liveQuotes["688203"].price }));
    ok(inStress.shock === -4.9 && inStress.sim < inStress.real, "inside the stress page the slider shifts the simulated prices (" + inStress.sim + " < " + inStress.real + ")");
    const briefUnderShock = await page.evaluate(() => { const c = window.GuanChaoBrief.build().holdings.find((x) => x.code === "688203"); return { px: c.px, live: c.pxLive }; });
    ok(briefUnderShock.px === inStress.real && briefUnderShock.live === true, "even while the shock is on, the Brief model uses the real quote");
    await toBrief(page);
    const afterStress = await page.evaluate(() => ({ shock: window.LanShuApp.getState().shockPct, slider: document.getElementById("stressSlider").value, sim: (window.LanShuApp.getSim().stocks.find((x) => x.code === "688203") || {}).px, card: (document.querySelector("#gbCard-688203 .gb-px") || {}).textContent || "" }));
    ok(afterStress.shock === 0 && Number(afterStress.slider) === 0 && afterStress.sim === inStress.real, "leaving the stress page resets the shock (state " + afterStress.shock + ", slider " + afterStress.slider + ", sim px " + afterStress.sim + ")");
    ok(afterStress.card.indexOf(inStress.real.toFixed(2)) === 0, "the Brief card prints the real price " + inStress.real.toFixed(2) + " (got " + afterStress.card.trim().slice(0, 16) + ")");
    await page.evaluate(() => { window.LanShuApp.switchView("viewStress"); document.querySelector('#viewStress [data-sh="-2.2"]').click(); window.LanShuApp.setElderMode(true); });
    ok(await page.evaluate(() => window.LanShuApp.getState().shockPct) === 0, "turning on the elder page also resets the shock");
    await page.evaluate(() => window.LanShuApp.setElderMode(false));
    await toBrief(page);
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
