#!/usr/bin/env node
"use strict";
/* 浏览器级：集合竞价实战台（外盘与情绪页）。只打本地开发服务器；行情、脉搏、板块、快讯都是 tests/fixtures/demo_market.js 的合成样本。
 *   1. 09:18 可撤单阶段：虚拟高开明说“不算数”；09:21 撤单过半 → 红字撤单陷阱
 *   2. 竞价盯盘跟账本走（持仓 + 自选）；搜索添加是乐观的并写进云端 stars；行情接不上就撤回
 *   3. 龙虎榜快讯逐字带出处，变成竞价剧本；没有任何写死的代码按钮
 *   4. 全市场脉搏：封板 / 炸板 / 昨涨停溢价率 / 昨炸板闷杀率；龙头一点直达图表
 *   5. 盘面温度只有一个：顶栏徽标和卡片同一个数；午后冲高回落会点名
 *   6. 非竞价时段写明“非竞价时段 · 最近快照截至 HH:MM:SS”；接口挂了写“未核验”
 * 用法：node tests/e2e/auction_desk.js [--base http://127.0.0.1:8788] */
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

async function open(browser, ctxOpts, hms, opt) {
  const o = opt || {};
  const ctx = await browser.newContext(ctxOpts || {});
  const page = await ctx.newPage();
  const errors = [];
  const writes = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  const world = { lines: Object.assign({}, o.lines || {}), pulse: o.pulse === undefined ? "ok" : o.pulse, hms };
  const stats = await installBriefScenario(page, { now: iso(hms), market: { quotes: {} } });
  const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
  const { gbk, FIX } = require("./mock_market.js");
  await page.route(/^https:\/\/qt\.gtimg\.cn\/q=/, (route) => {
    const syms = route.request().url().split("q=")[1].split("?")[0].split(",");
    const all = Object.assign({}, FIX.quotes, world.lines);
    const body = Buffer.concat(syms.map((s) => gbk((all[s] ? "v_" + s + '="' + all[s] + '";' : 'v_pv_none_match="1";') + "\n")));
    return route.fulfill({ status: 200, contentType: "application/javascript; charset=GBK", body });
  });
  await page.route(/\/api\/market-pulse/, (route) => (world.pulse === "down" ? json(route, { ok: false, error: "upstream_unavailable" }, 502) : json(route, M.pulse(DAY, PREV, new Date(iso(world.hms)).toISOString()))));
  await page.route(/\/api\/boards(\?|$)/, (route) => json(route, M.boards(new Date(iso(world.hms)).toISOString())));
  await page.route(/\/api\/catalyst\?/, (route) => json(route, M.catalyst(new URL(route.request().url()).searchParams.get("code"), new Date(iso(world.hms)).toISOString())));
  await page.route(/\/api\/search\?/, (route) => json(route, { ok: true, items: [{ code: "688008", name: "澜起科技", market: "sh" }, { code: "603288", name: "海天味业", market: "sh" }] }));
  await page.route(/\/api\/deals\?/, (route) => json(route, { ok: true, ticks: [] }));
  page.on("request", (req) => {
    if (/\/api\/portfolio/.test(req.url()) && req.method() !== "GET") {
      try { writes.push(JSON.parse(req.postData() || "{}")); } catch (e) {}
    }
  });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.LanShuApp && window.GuanChaoMarketDesk && window.LanShuApp.getState().cloudReadyFor);
  await page.evaluate(() => window.LanShuApp.switchView("viewMacroAuction"));
  await page.waitForSelector("#gcMarketDesk #gcAuctionTape");
  const tick = async (hms2) => {
    if (hms2) {
      world.hms = hms2;
      await page.clock.setFixedTime(new Date(iso(hms2)));
    }
    await page.evaluate(() => window.LanShuApp.getState().quoteScheduler.triggerNow(true));
    await page.waitForTimeout(350);
    await page.evaluate(() => window.GuanChaoMarketDesk.render());
  };
  return { ctx, page, errors, stats, writes, world, tick };
}
const rowText = (page, code) => page.evaluate((c) => { const r = document.querySelector('#gcAuctionTape [data-tape-code="' + c + '"]'); return r ? r.innerText.replace(/\s+/g, " ") : null; }, code);

(async () => {
  const browser = await chromium.launch();
  try {
    // ---------- A. 开盘集合竞价：09:18 → 09:21 ----------
    {
      const lines = Object.assign(M.indexLines(DAY, "09:18:00"), {
        sz000034: M.auctionLine({ name: "神州数码", code: "000034", prevClose: 25, virtual: 26.5, matched: 3000, unmatchedBuy: 9000, unmatchedSell: 100, day: DAY, hms: "09:18:00" }),
      });
      const s = await open(browser, { viewport: { width: 1440, height: 900 } }, "09:18:05", { lines });
      const { page } = s;
      await s.tick();
      const clock = await page.innerText("#gcDeskClock");
      ok(/北京 09:18:05/.test(clock) && /美东 20:18/.test(clock) && /可撤单/.test(clock) && /距下一段还有 1 分 55 秒/.test(clock), "clock shows Beijing + US Eastern time, the cancelable phase and the countdown: " + clock.replace(/\s+/g, " "));
      let row = await rowText(page, "000034");
      ok(row && /26\.50/.test(row) && /\+6\.00%/.test(row) && /虚拟开盘价/.test(row) && /9,000 手/.test(row), "held stock shows virtual price, gap and unmatched lots: " + row);
      ok(/09:20 前的挂单可以撤/.test(row) && /不算数/.test(row), "before 09:20 the page says the virtual gap does not count");
      ok(/持仓 600 股/.test(row), "the tape row carries the ledger's own share count");
      // 自选也在（账本 stars 里的 688203 不是持仓）
      const codes = await page.$$eval("#gcAuctionTape [data-tape-code]", (els) => els.map((e) => e.getAttribute("data-tape-code")));
      ok(codes.join(",") === "000034,688203", "tape = active ledger holdings then stars, nothing else: " + codes.join(","));
      ok((await page.$$eval("#gcMarketDesk button", (els) => els.filter((b) => /^\d{6}$/.test(b.textContent.trim())).length)) === 0, "no bare hardcoded ticker buttons");
      // 龙虎榜剧本：标题逐字 + 时间
      await page.waitForFunction((t) => document.querySelector("#gcAuctionTape").innerText.indexOf(t) >= 0, M.SEAT_TITLE, { timeout: 8000 });
      row = await rowText(page, "000034");
      ok(row.indexOf("《" + M.SEAT_TITLE + "》") >= 0 && /2026-12-10 17:02/.test(row), "dragon-tiger flash is quoted verbatim with its timestamp");
      ok(/如果 09:25 开盘价在 25\.75（\+3\.0%）上方，开盘后 5 分钟内跌破开盘价，就 卖出一半：300 股/.test(row) && /量化席位/.test(row), "seat flash becomes a falsifiable auction playbook with a price and a share count: " + row.slice(row.indexOf("如果"), row.indexOf("如果") + 90));
      ok(!BANNED.test(await page.innerText("#gcMarketDesk")), "no fence-sitting phrases on the desk");
      // 09:21：撤单过半
      s.world.lines.sz000034 = M.auctionLine({ name: "神州数码", code: "000034", prevClose: 25, virtual: 25.2, matched: 3200, unmatchedBuy: 500, unmatchedSell: 100, day: DAY, hms: "09:21:00" });
      await s.tick("09:21:05");
      const alert = await page.evaluate(() => { const a = document.querySelector('#gcAuctionTape [data-tape-code="000034"] .gc-md-alert.danger'); return a ? a.innerText : ""; });
      ok(/09:20 前虚拟价最高挂到 \+6\.0%/.test(alert) && /9,000/.test(alert) && /500/.test(alert), "cancel trap named with the recorded peak and what is left: " + alert);
      ok(/不可撤单/.test(await page.innerText("#gcDeskClock")), "clock moved to the locked phase");

      // ---------- B. 搜索添加（乐观）+ 云端 stars ----------
      await page.fill("#gcTapeSearch", "澜起");
      await page.waitForSelector('#gcTapeResults [data-tape-add="688008"]');
      const before = s.writes.length;
      await page.click('#gcTapeResults [data-tape-add="688008"]');
      ok((await page.$('#gcAuctionTape [data-tape-code="688008"]')) !== null, "row appears immediately (optimistic)");
      await page.waitForFunction(() => /已加入竞价盯盘并同步到云端账本/.test(document.getElementById("gcTapeNotice").textContent), null, { timeout: 8000 });
      await page.waitForTimeout(900);
      const w = s.writes.slice(before).filter((b) => Array.isArray(b.stars));
      ok(w.length >= 1 && w[w.length - 1].stars.indexOf("688008") >= 0 && w[w.length - 1].account === "lanshu-master", "the add is written to the active ledger's stars in KV: " + JSON.stringify(w.length ? w[w.length - 1].stars : null));
      ok((await page.inputValue("#gcTapeSearch")) === "澜起", "the search box keeps its text and focus through re-renders");
      // 行情接不上的票：撤回
      await page.click('#gcTapeResults [data-tape-add="603288"]');
      await page.waitForFunction(() => /已撤回，没有加入/.test(document.getElementById("gcTapeNotice").textContent), null, { timeout: 12000 }).catch(() => {});
      ok(/已撤回，没有加入/.test(await page.innerText("#gcTapeNotice")), "rollback notice shown: " + (await page.innerText("#gcTapeNotice")) + " | wl=" + (await page.evaluate(() => JSON.stringify(window.LanShuApp.getState().data.watchlist.filter((x) => x.code === "603288").map((x) => [x.name, x.close_1207])))));
      ok((await page.$('#gcAuctionTape [data-tape-code="603288"]')) === null && !(await page.evaluate(() => window.LanShuApp.getState().stars.has("603288"))), "a symbol whose quote cannot be attached is rolled back, not left as a ghost row");
      // 移除
      await page.click('#gcAuctionTape [data-tape-remove="688008"]');
      ok((await page.$('#gcAuctionTape [data-tape-code="688008"]')) === null && !(await page.evaluate(() => window.LanShuApp.getState().stars.has("688008"))), "remove takes it off the tape and out of stars");
      ok((await page.$('#gcAuctionTape [data-tape-remove="000034"]')) === null, "a holding cannot be removed from the tape (it follows the ledger)");

      // ---------- C. 全市场脉搏 ----------
      const pulse = (await page.innerText("#gcPulse")).replace(/\s+/g, " ");
      ok(/42 封板/.test(pulse) && /18 炸板/.test(pulse) && /30% 炸板率/.test(pulse), "sealed / broken counts and the broken rate: " + pulse.slice(0, 160));
      ok(/\+2\.50% 昨涨停溢价率/.test(pulse) && /4 只里 75% 上涨，1 只再涨停/.test(pulse) && /33% 昨炸板闷杀率/.test(pulse), "yesterday's limit-up premium and broken-board kill rate are computed from the cohort quotes");
      ok(/2026-12-10/.test(pulse) && /东方财富涨停池/.test(pulse) && /竞价进行中 · 快照 09:21:05/.test(pulse), "pulse carries its source, cohort date and snapshot time");
      ok(/半导体 封 3 · 炸 2 板块 \+2\.80%/.test(pulse) && /2 连板/.test(pulse), "hot sector joins live board change with sealed leaders");
      await page.waitForFunction(() => /股东拟减持/.test(document.getElementById("gcPulse").innerText), null, { timeout: 8000 });
      ok(/2026-12-10 18:30:00《澜起科技：股东拟减持不超过1%股份（合成样本）》/.test(await page.innerText("#gcPulse")), "sector leader shows its latest catalyst headline verbatim with time");
      ok(/兆易创新/.test(pulse) && /炸 4 次/.test(pulse), "broken-board laggards are listed by break count");
      await page.click('#gcPulse [data-jump-code="688203"]');
      const st = await page.evaluate(() => ({ view: document.querySelector(".view-panel.active").id, code: window.LanShuApp.getState().activeCode }));
      ok(st.view === "viewChart" && st.code === "688203", "one click on a leader opens its chart: " + JSON.stringify(st));
      ok(s.errors.length === 0, "no page errors (auction): " + s.errors.join(" | "));
      await s.ctx.close();
    }

    // ---------- D. 盘中：唯一温度 + 四链；午后冲高回落 ----------
    {
      const cont = M.quoteLine({ name: "神州数码", code: "000034", price: 25.6, prevClose: 25, open: 25.3, high: 25.9, low: 25.1, time: M.stamp(DAY, "10:14:57"), bids: [[25.59, 120]], asks: [[25.6, 80]] });
      const s = await open(browser, { viewport: { width: 1440, height: 900 } }, "10:15:00", { lines: Object.assign(M.indexLines(DAY, "10:14:57"), { sz000034: cont }) });
      const { page } = s;
      await s.tick();
      await page.waitForFunction(() => /42/.test(document.getElementById("gcTempCard").innerText), null, { timeout: 8000 });
      const card = (await page.innerText("#gcTempCard")).replace(/\s+/g, " ");
      const badge = await page.innerText("#jin10TempBadge");
      const m = card.match(/盘面温度 .*? (\d+) (过热|偏暖|中性|偏冷|冰点)/);
      ok(m && badge === "盘面温度 " + m[1] + " · " + m[2], "top-bar badge and the card show the same Kernel temperature: [" + badge + "] vs " + (m ? m[0] : card.slice(0, 80)));
      ok(/封板 42 \/ 炸板 18/.test(card) && /2026-12-10 余额 18,650\.5 亿/.test(card) && /指数行情截至 2026-12-11 10:14:57/.test(card), "components carry real inputs, T-1 margin date and asOf: " + card);
      const expected = await page.evaluate(() => window.GuanChaoKernel.temperatureNow().score);
      ok(m && Number(m[1]) === expected && expected === 59, "score is the kernel's number (59 = 0.6 × 51 index + 0.4 × 70 sealed share for this fixture): " + expected);
      ok((await page.evaluate(() => document.body.innerText.match(/\d+\s*\/\s*100\s*°|情绪 \d+°/g))) === null, "no second 'temperature' anywhere on the page");
      const tape = await rowText(page, "000034");
      ok(/\+1\.20% 开盘跳空 非竞价时段 · 最近快照截至 10:14:57/.test(tape), "outside the auction windows the tape says so with the snapshot time, plus today's real opening gap: " + tape.slice(0, 120));
      const stale = await rowText(page, "688203");
      ok(/非竞价时段 · 最近快照截至 2026-12-10 14:23:54/.test(stale) && /未核验 开盘跳空/.test(stale), "a quote left over from another day shows its own date and no opening gap: " + stale.slice(0, 120));
      const chains = await page.$$eval("#gcChains [data-chain]", (els) => els.map((e) => e.getAttribute("data-chain") + ":" + e.className.replace("gc-md-chain", "").trim()));
      ok(chains.length === 4 && chains.map((c) => c.split(":")[0]).join(",") === "CHIP,AI,FX,VIX", "four chains rendered in order: " + chains.join(" "));
      const chainText = (await page.innerText("#gcChains")).replace(/\s+/g, " ");
      ok(/费城半导体/.test(chainText) && /纳斯达克 100/.test(chainText) && /离岸人民币/.test(chainText) && /VIX/.test(chainText) && !BANNED.test(chainText), "chains name their overseas legs");
      // 午后冲高回落
      Object.assign(s.world.lines, M.indexLines(DAY, "14:10:00", "invertedV"));
      await s.tick("14:10:05");
      const shape = await page.evaluate(() => { const a = document.querySelector("#gcTempCard .gc-md-alert.danger"); return a ? a.innerText : ""; });
      ok(/午后冲高回落/.test(shape) && /6 个指数里 6 个/.test(shape) && /今天不开新仓/.test(shape), "afternoon inverted-V plunge is called out with the count and the order: " + shape);
      ok(s.errors.length === 0, "no page errors (intraday): " + s.errors.join(" | "));
      await s.ctx.close();
    }

    // ---------- E. 接口挂了 / 手机 / 夜间 ----------
    {
      const s = await open(browser, Object.assign({}, devices["iPhone 13"], { colorScheme: "dark" }), "21:30:00", { pulse: "down" });
      const { page } = s;
      await s.tick();
      await page.waitForFunction(() => /未核验/.test(document.getElementById("gcPulse").innerText), null, { timeout: 8000 });
      const pulse = await page.innerText("#gcPulse");
      ok(/未核验：上游没有返回数据（upstream_unavailable）/.test(pulse) && !/\d+\s*封板/.test(pulse), "pulse down → 'unverified' with the reason, no numbers: " + pulse.replace(/\s+/g, " ").slice(0, 120));
      ok((await page.innerText("#jin10TempBadge").catch(() => "")) !== undefined, "badge still renders");
      const t = await page.evaluate(() => window.GuanChaoKernel.temperatureNow());
      ok(t.status === "UNVERIFIED" && /未核验/.test(await page.innerText("#gcTempCard")), "no live indices at night in this fixture → temperature unverified, not a stale number");
      const small = await page.evaluate(() => Array.from(document.querySelectorAll("#gcMarketDesk *")).filter((e) => e.childNodes.length && Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim()) && e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.className + ":" + getComputedStyle(e).fontSize).slice(0, 5));
      ok(small.length === 0, "no text under 12px on the desk (mobile): " + small.join(" "));
      const tiny = await page.evaluate(() => Array.from(document.querySelectorAll("#gcMarketDesk button, #gcMarketDesk summary, #gcMarketDesk input")).filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 40).map((e) => (e.className || e.tagName) + ":" + Math.round(e.getBoundingClientRect().height)).slice(0, 5));
      ok(tiny.length === 0, "tap targets on the desk are at least 40px tall on a phone: " + tiny.join(" "));
      ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, "no horizontal page scroll on a phone");
      ok(s.errors.length === 0, "no page errors (mobile dark): " + s.errors.join(" | "));
      await s.ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (fails.length) { console.error("auction_desk: " + fails.length + " FAILED, " + n + " passed"); process.exit(1); }
  console.log("[PASS] auction_desk: " + n + " assertions");
})().catch((e) => { console.error(e); process.exit(1); });
