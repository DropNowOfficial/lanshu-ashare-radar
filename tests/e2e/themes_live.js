#!/usr/bin/env node
"use strict";
/* 浏览器级：板块题材页（资金主线前五 + 陷阱前三 + 全部板块抽屉）。只打本地开发服务器；数据全是 tests/fixtures/demo_market.js 的合成样本。
 *   1. 主线按主力净流入排，带涨跌、净流入、封板 / 炸板家数、封住的龙头、龙头最新快讯
 *   2. 陷阱三条规则各带数字理由；60 日拥挤度按需现算，算不出写“未核验”
 *   3. 一点股票直达图表；全部板块收在可搜索抽屉，行业 / 概念可切
 *   4. 板块接口挂了 → 两张榜都写未核验，不出任何卡片；涨停名单挂了 → 主线仍出，但不编封板家数
 * 用法：node tests/e2e/themes_live.js [--base http://127.0.0.1:8788] */
const { chromium, devices } = require("playwright");
const { installBriefScenario } = require("./brief_scenario.js");
const M = require("../fixtures/demo_market.js");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("--base", "http://127.0.0.1:8788");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) { console.error("refusing non-local base: " + BASE); process.exit(2); }
let n = 0;
const fails = [];
const ok = (c, m) => { if (c) n++; else { fails.push(m); console.error("[FAIL] " + m); } };
const DAY = "2026-12-11";
const PREV = "2026-12-10";
const iso = (hms) => DAY + "T" + hms + "+08:00";
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考/;
const hist = Array.from({ length: 60 }, (_, i) => 0.01 + i * 0.0005);
const CROWD = {
  BK1036: { ok: true, mode: "board", shareHistory: hist, shareToday: hist[29], lastDate: PREV },
  BK0447: { ok: true, mode: "board", shareHistory: hist, shareToday: 0.2, lastDate: PREV },
  BK0475: { ok: false, error: "no_proxy_for_board" },
  BK0437: { ok: true, mode: "board", shareHistory: hist, shareToday: hist[5], lastDate: PREV },
};

async function open(browser, ctxOpts, hms, opt) {
  const o = opt || {};
  const ctx = await browser.newContext(ctxOpts || {});
  const page = await ctx.newPage();
  const errors = [];
  const hits = { crowd: [], concept: 0, writes: 0 };
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  await installBriefScenario(page, { now: iso(hms), market: { quotes: {} } });
  const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
  const now = new Date(iso(hms)).toISOString();
  await page.route(/\/api\/market-pulse/, (route) => (o.pulse === "down" ? json(route, { ok: false, error: "upstream_unavailable" }, 502) : json(route, M.pulse(DAY, PREV, now))));
  await page.route(/\/api\/boards\/crowding\?/, (route) => {
    const code = new URL(route.request().url()).searchParams.get("code");
    hits.crowd.push(code);
    const body = CROWD[code] || { ok: false, error: "no_proxy_for_board" };
    return json(route, body, body.ok ? 200 : 404);
  });
  await page.route(/\/api\/boards\?|\/api\/boards$/, (route) => {
    if (o.boards === "down") return json(route, { ok: false, error: "upstream_unavailable" }, 502);
    if (/kind=concept/.test(route.request().url())) {
      hits.concept++;
      return json(route, { ok: true, kind: "3", source: "eastmoney_clist", flowLabel: "主力净流入", asOf: now, stale: false, items: [{ code: "BK0800", name: "合成概念甲", pct: 4.1, mainNetInflow: 1.1e9, netInflow: 1.1e9, amount: 9e9 }, { code: "BK0801", name: "合成概念乙", pct: -2.2, mainNetInflow: -4e8, netInflow: -4e8, amount: 5e9 }] });
    }
    return json(route, M.boards(now));
  });
  await page.route(/\/api\/catalyst\?/, (route) => json(route, M.catalyst(new URL(route.request().url()).searchParams.get("code"), now)));
  page.on("request", (req) => { if (/\/api\/portfolio/.test(req.url()) && req.method() !== "GET") hits.writes++; });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.LanShuApp && window.GuanChaoMarketDesk && window.LanShuApp.getState().cloudReadyFor);
  await page.evaluate(() => window.LanShuApp.switchView("viewThemes"));
  await page.waitForSelector("#gcThemes #gcThemeMain .gc-md-hd");
  return { ctx, page, errors, hits };
}
const names = (page, sel) => page.$$eval(sel + " .gc-th header b", (els) => els.map((e) => e.textContent.replace(/^\d+\s·\s/, "")));
const card = (page, sel, code) => page.evaluate(([s, c]) => { const r = document.querySelector(s + ' [data-theme-code="' + c + '"]'); return r ? r.innerText.replace(/\s+/g, " ") : null; }, [sel, code]);

(async () => {
  const browser = await chromium.launch();
  try {
    // ---------- A. 盘中 10:15：主线、陷阱、拥挤度、龙头快讯、直达图表、抽屉 ----------
    {
      const s = await open(browser, { viewport: { width: 1440, height: 900 } }, "10:15:00");
      const { page } = s;
      await page.waitForFunction(() => document.querySelectorAll("#gcThemeMain .gc-th").length === 5, null, { timeout: 8000 });
      const stamp = await page.innerText("#gcThemeStamp");
      ok(/板块快照 12-11 10:15 北京时间/.test(stamp) && /东方财富板块行情/.test(stamp) && /涨停炸板名单 10:15:00/.test(stamp), "stamp names the snapshot time and the upstream: " + stamp.replace(/\s+/g, " "));
      const main = await names(page, "#gcThemeMain");
      ok(main.join(",") === "半导体,互联网服务,消费电子,银行,塑料制品", "mainlines = rising boards ranked by net inflow (电力行业 is 6th and absent): " + main.join(","));
      let semi = await card(page, "#gcThemeMain", "BK1036");
      ok(/1 · 半导体/.test(semi) && /\+2\.80%/.test(semi) && /净流入 \+42\.0 亿/.test(semi) && /封 3 · 炸 2/.test(semi), "mainline card carries live change, net inflow and sealed / broken counts: " + semi.slice(0, 90));
      ok(/封住的/.test(semi) && /澜起科技/.test(semi) && /2 连板/.test(semi) && /长电科技/.test(semi), "sealed leaders are listed with their streak");
      await page.waitForFunction(() => /股东拟减持/.test(document.querySelector('#gcThemeMain [data-theme-code="BK1036"]').innerText), null, { timeout: 8000 });
      semi = await card(page, "#gcThemeMain", "BK1036");
      ok(semi.indexOf("澜起科技：股东拟减持不超过1%股份（合成样本）") >= 0 && /澜起科技 最新快讯/.test(semi), "the leader's latest flash is quoted verbatim on the card");
      // 拥挤度：现算；算不出写未核验
      await page.waitForFunction(() => /60 日拥挤度 100%/.test(document.querySelector('#gcThemeMain [data-theme-code="BK0447"]').innerText) && /未核验（/.test(document.querySelector('#gcThemeMain [data-theme-code="BK0475"]').innerText), null, { timeout: 8000 });
      ok(/60 日拥挤度 50%/.test(await card(page, "#gcThemeMain", "BK1036")), "crowding percentile computed from the fetched history (30 of 60 ≤ today → 50%)");
      const bank = await card(page, "#gcThemeMain", "BK0475");
      ok(/拥挤度 未核验（没有对应的行业 ETF 可代理）/.test(bank) && !/60 日拥挤度 \d/.test(bank), "no proxy → 'unverified' with the reason, never a number: " + bank.slice(0, 80));
      ok(s.hits.crowd.length === 6 && s.hits.crowd.indexOf("BK0437") < 0 && s.hits.crowd.indexOf("BK0428") < 0, "crowding is fetched only for boards on the two lists and the four largest by turnover, not all: " + s.hits.crowd.join(","));
      // 陷阱：半导体（炸板率 40%）+ 互联网服务（拥挤 100%）
      const traps = await names(page, "#gcThemeTraps");
      ok(traps.join(",") === "半导体,互联网服务", "traps = broken-board rate ≥ 40% and crowding > 90%: " + traps.join(","));
      const t1 = await card(page, "#gcThemeTraps", "BK1036");
      ok(/炸板 2 家、封板 3 家，炸板率 40%/.test(t1) && /炸过板的 兆易创新 603986 ?炸 4 次/.test(t1) && /士兰微 600460 ?炸 2 次/.test(t1), "trap reason carries the counts and names the broken-board laggards by break count: " + t1.slice(-60));
      const t2 = await card(page, "#gcThemeTraps", "BK0447");
      ok(/近 60 日成交占比分位 100%，高于 90%/.test(t2), "crowding trap reason carries the percentile: " + t2.slice(0, 110));
      ok(/今天不在这个板块开新仓/.test(t1) && /今天不在这个板块开新仓/.test(t2), "trap verdict is an instruction, not a mood");
      const all = await page.innerText("#gcThemes");
      ok(!BANNED.test(all), "no fence-sitting phrases on the themes page");
      ok(!/2026-12-0[89]/.test(all) && !/存档/.test(all), "no frozen archive dates on the themes page");
      ok((await page.$$eval("#gcThemes button", (els) => els.filter((b) => /^\d{6}$/.test(b.textContent.trim())).length)) === 0, "no bare hardcoded ticker buttons");
      // 抽屉
      ok((await page.$("#gcThemeTable table")) === null, "full table is not rendered until the drawer is opened");
      await page.click("#gcThemeAll > summary");
      await page.waitForSelector("#gcThemeTable table");
      ok((await page.$$eval("#gcThemeTable tbody tr", (r) => r.length)) === 8, "drawer lists every board the upstream returned");
      await page.fill("#gcThemeSearch", "半导");
      ok((await page.$$eval("#gcThemeTable tbody tr", (r) => r.map((x) => x.innerText.replace(/\s+/g, " ")).join("|"))).indexOf("半导体 +2.80% +42.0 亿 504 亿") === 0 && (await page.$$eval("#gcThemeTable tbody tr", (r) => r.length)) === 1, "search narrows the table to the matching board");
      await page.fill("#gcThemeSearch", "不存在的板块");
      ok(/没有名字里带“不存在的板块”的板块/.test(await page.innerText("#gcThemeTable")), "an empty search says so");
      await page.fill("#gcThemeSearch", "");
      const before = s.hits.crowd.length;
      await page.click('#gcThemeTable [data-theme-crowd="BK0437"]');
      await page.waitForFunction(() => /分位 10%/.test(document.getElementById("gcThemeTable").innerText), null, { timeout: 8000 });
      ok(s.hits.crowd.length === before + 1 && s.hits.crowd[before] === "BK0437", "'算一下' fetches that one board's crowding on demand");
      await page.click('#gcThemes [data-theme-kind="concept"]');
      await page.waitForFunction(() => /合成概念甲/.test(document.getElementById("gcThemeTable").innerText), null, { timeout: 8000 });
      ok(s.hits.concept === 1 && (await page.$$eval("#gcThemeTable tbody tr", (r) => r.length)) === 2, "concept toggle loads the concept boards once");
      // 一点直达图表
      await page.click('#gcThemeMain [data-theme-code="BK1036"] [data-jump-code="688008"]');
      const st = await page.evaluate(() => ({ view: document.querySelector(".view-panel.active").id, code: window.LanShuApp.getState().activeCode }));
      ok(st.view === "viewChart" && st.code === "688008", "one click on a leader lands on its chart: " + JSON.stringify(st));
      ok(s.hits.writes === 0, "browsing themes writes nothing to the ledger");
      ok(s.errors.length === 0, "no page errors (desktop): " + s.errors.join(" | "));
      await s.ctx.close();
    }
    // ---------- B. 板块接口挂了 ----------
    {
      const s = await open(browser, { viewport: { width: 1280, height: 800 } }, "10:15:00", { boards: "down" });
      const { page } = s;
      await page.waitForFunction(() => /未核验/.test(document.getElementById("gcThemeMain").innerText), null, { timeout: 8000 });
      const txt = await page.innerText("#gcThemes");
      ok((await page.$$eval("#gcThemes .gc-th", (e) => e.length)) === 0 && /板块行情未核验/.test(txt), "boards down → both lists say 'unverified' and no card is drawn: " + txt.replace(/\s+/g, " ").slice(0, 120));
      ok(s.hits.crowd.length === 0, "nothing is fetched for crowding when there are no boards");
      ok(s.errors.length === 0, "no page errors (boards down): " + s.errors.join(" | "));
      await s.ctx.close();
    }
    // ---------- C. 涨停名单挂了 + 手机夜间 ----------
    {
      const s = await open(browser, Object.assign({}, devices["iPhone 13"], { colorScheme: "dark" }), "14:10:00", { pulse: "down" });
      const { page } = s;
      await page.waitForFunction(() => document.querySelectorAll("#gcThemeMain .gc-th").length === 5, null, { timeout: 8000 });
      const semi = await card(page, "#gcThemeMain", "BK1036");
      ok(/\+2\.80%/.test(semi) && !/封 \d/.test(semi) && !/封住的/.test(semi), "pulse down → mainlines still rank by inflow but no sealed counts are invented: " + semi.slice(0, 90));
      ok(/涨停炸板名单未核验/.test(await page.innerText("#gcThemeStamp")), "stamp says the limit-up list is unverified");
      await page.waitForFunction(() => /分位 100%，高于 90%/.test(document.getElementById("gcThemeTraps").innerText), null, { timeout: 8000 });
      ok((await names(page, "#gcThemeTraps")).join(",") === "互联网服务", "without the limit-up list only the crowding trap remains");
      await page.click("#gcThemeAll > summary");
      await page.waitForSelector("#gcThemeTable table");
      const small = await page.evaluate(() => Array.from(document.querySelectorAll("#gcThemes *")).filter((e) => Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim()) && e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => (e.className || e.tagName) + ":" + getComputedStyle(e).fontSize).slice(0, 5));
      ok(small.length === 0, "no text under 12px on the themes page (mobile): " + small.join(" "));
      const tiny = await page.evaluate(() => Array.from(document.querySelectorAll("#gcThemes button, #gcThemes summary, #gcThemes input")).filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 40).map((e) => (e.className || e.tagName) + ":" + Math.round(e.getBoundingClientRect().height)).slice(0, 5));
      ok(tiny.length === 0, "tap targets are at least 40px tall on a phone: " + tiny.join(" "));
      ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, "no horizontal page scroll on a phone");
      ok(s.errors.length === 0, "no page errors (mobile dark): " + s.errors.join(" | "));
      await s.ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (fails.length) { console.error("themes_live: " + fails.length + " FAILED, " + n + " passed"); process.exit(1); }
  console.log("[PASS] themes_live: " + n + " assertions");
})().catch((e) => { console.error(e); process.exit(1); });
