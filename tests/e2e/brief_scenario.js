"use strict";
/* 「今晚简报」的端到端场景：行情、日线、快讯全部是 2026-12-10 的真实抓取样本，页面时钟固定在当晚。
 * 只连本机 dev server；账本的读请求由这里直接应答、写请求原地吞掉，所以连本机的内存账本也不会被改。
 *
 * 两样不是行情数据的东西，明说在这里：
 *   1. 账本（SCENARIO_LEDGER）是演示用的持仓假设：外婆账本里 688203 原 8,000 股、12-10 涨停价卖出 5,000 股、剩 3,000 股
 *      （成本 17.28 是「卖在 +20%」倒推的假设），另放 600 股 000034 用来展示炸板剧本。
 *   2. 隔夜外盘默认用线上 v4.1.0 的真实应答（没有行情时间 → 页面显示未核验）。
 *      opts.lead === "demo" 时换成 DEMO_GLOBAL：只为看版式，数字是占位，不是行情。 */
const fs = require("fs");
const path = require("path");
const { installMarket, FIX } = require("./mock_market.js");
const KL = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/kline_20261210.json"), "utf8")).bars;
const GLOBAL_REAL = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/global_20261210.json"), "utf8")).payload;
const NOW_ISO = "2026-12-10T21:30:00+08:00"; // 北京 12-10 晚（美东 08:30）：12-10 已收盘，读的是「下一交易日」剧本
const DEMO_GLOBAL = {
  ok: true,
  source: "layout_demo_not_market_data",
  items: [
    { key: "SOX", name: "费城半导体 SOX", market: "隔夜美股", price: null, chgPct: -2.4, chgBasis: "prev_daily_close", asOf: "2026-12-09T21:00:00.000Z" },
    { key: "SKHYNIX", name: "SK海力士", market: "韩国芯片风向标", price: null, chgPct: -3.1, chgBasis: "prev_daily_close", asOf: "2026-12-10T06:30:00.000Z" },
    { key: "SAMSUNG", name: "三星电子", market: "韩国芯片风向标", price: null, chgPct: -1.8, chgBasis: "prev_daily_close", asOf: "2026-12-10T06:30:00.000Z" },
    { key: "KOSPI", name: "韩国 KOSPI", market: "亚太", price: null, chgPct: -1.5, chgBasis: "prev_daily_close", asOf: "2026-12-10T06:30:00.000Z" },
  ],
};
const lot = (ts, type, shares, priceCents) => ({ ts, type, shares, priceCents, totalCents: shares * priceCents });
const holding = (code, name, shares, cost, lots, extra) =>
  Object.assign({ code, name, pod: "SWING", shares, totalShares: shares, availableShares: shares, lockedBuyShares: 0, cost, bareAvgYuan: cost, lots }, extra || {});
const SCENARIO_LEDGER = {
  schemaVersion: "4.1.0",
  account: "family-elder",
  label: "外婆/家人关爱账本",
  rev: 7,
  updatedAt: "2026-12-10T03:00:00.000Z",
  costBasis: "diluted",
  feeConfig: { commRate: 0.00025, waiveMin5: false },
  holdings: [
    holding("688203", "海正生材", 3000, 17.28, [lot("2026-11-18 10:02", "ANCHOR", 8000, 1728), lot("2026-12-10 10:40", "SELL", 5000, 2074)]),
    holding("000034", "神州数码", 600, 25.2, [lot("2026-12-03 10:15", "ANCHOR", 600, 2520)]),
  ],
  stars: ["688203", "000034", "688008"],
  elderMode: false,
};
const SCENARIO_OWNER = {
  schemaVersion: "4.1.0",
  account: "lanshu-master",
  label: "演示主账本",
  rev: 5,
  updatedAt: "2026-12-10T03:00:00.000Z",
  costBasis: "diluted",
  feeConfig: { commRate: 0.00025, waiveMin5: false },
  holdings: [holding("000034", "神州数码", 600, 25.2, [lot("2026-12-03 10:15", "ANCHOR", 600, 2520)])],
  stars: ["000034", "688203"],
  elderMode: false,
  accountProfile: {
    schemaVersion: 1,
    accountId: "lanshu-master",
    principalCents: 51000000,
    floorCents: 50000000,
    drawdownBudgetCents: 1600000,
    trialSizeMinCents: 6000000,
    trialSizeMaxCents: 8000000,
    permissions: { MAIN: true, GEM: true, STAR: false, BSE: false, HK: false },
  },
};
const SCENARIO_USERS = {
  ok: true,
  rev: 1,
  vaultLock: false,
  users: [
    { key: "lanshu-master", label: "演示主账本", capitalYuan: 510000, star688: false, elderMode: false, archived: false },
    { key: "family-elder", label: "外婆/家人关爱账本", capitalYuan: null, star688: true, elderMode: false, archived: false },
  ],
};
/* opts: { account: "family-elder" | 不传（演示主账本）, lead: "real" | "demo", now: ISO } */
async function installBriefScenario(page, opts) {
  const o = opts || {};
  const stats = await installMarket(page, o.market);
  await page.clock.setFixedTime(new Date(o.now || NOW_ISO));
  const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
  await page.route(/\/api\/kline\?/, (route) => {
    const u = new URL(route.request().url());
    const sym = u.searchParams.get("code");
    if (u.searchParams.get("period") === "day" && KL[sym]) {
      const count = Number(u.searchParams.get("count")) || 240;
      return json(route, { ok: true, symbol: sym, period: "day", adj: "qfq", bars: KL[sym].slice(-count), asOf: new Date(o.now || NOW_ISO).toISOString(), source: "fixture_kline_20261210" });
    }
    return route.continue();
  });
  await page.route(/\/api\/global/, (route) => json(route, o.lead === "demo" ? DEMO_GLOBAL : GLOBAL_REAL));
  const acct = o.account || "lanshu-master";
  const ledger = acct === "family-elder" ? SCENARIO_LEDGER : SCENARIO_OWNER;
  await page.addInitScript((a) => {
    try {
      localStorage.setItem("lanshu_account_key", a);
    } catch (e) {}
  }, acct);
  await page.route(/\/api\/users/, (route) => json(route, SCENARIO_USERS));
  await page.route(/\/api\/portfolio\?/, (route) => {
    const req = route.request();
    if (req.method() !== "GET") return json(route, { ok: true, rev: ledger.rev, account: acct, scenario: "write swallowed" });
    return json(route, Object.assign({ ok: true }, ledger, { account: acct }));
  });
  return stats;
}
module.exports = { installBriefScenario, SCENARIO_LEDGER, SCENARIO_OWNER, SCENARIO_USERS, DEMO_GLOBAL, GLOBAL_REAL, NOW_ISO, KL, FIX };
