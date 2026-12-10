#!/usr/bin/env node
"use strict";
/* U10 / U12 · 内核的页面侧：竞价轨迹留样、/api/market-pulse 与 /api/boards 的取数、
 * 由页面行情算出的唯一情绪温度 / 四链 / 溢价计。全部是测试里写明的合成数字。 */
const path = require("path");
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const bj = (s) => Date.parse(s + "+08:00");
const DAY = "2026-12-11";
let NOW = bj(DAY + "T09:21:30");
const realNow = Date.now;
Date.now = () => NOW;
const state = { liveQuotes: {} };
let rerenders = 0;
globalThis.LanShuApp = { getState: () => state, rerender: () => rerenders++ };
globalThis.location = { origin: "http://127.0.0.1:1", protocol: "http:", hostname: "127.0.0.1" };
const calls = [];
let replies = {};
globalThis.fetch = (u) => {
  calls.push(String(u));
  const key = Object.keys(replies).find((k) => String(u).indexOf(k) >= 0);
  if (!key || replies[key] === "down") return Promise.reject(new Error("down"));
  return Promise.resolve({ json: () => Promise.resolve(replies[key]) });
};
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const tick = () => new Promise((r) => setImmediate(r));
const raw = (hms) => DAY.replace(/-/g, "") + hms.replace(/:/g, "");
const auctionQuote = (hms, px, ub, us) => ({ code: "600036", name: "招商银行", price: px, prevClose: 40, open: 0, timeRaw: raw(hms), bids: [{ px: px, vol: 3000 }, { px: 0, vol: ub }], asks: [{ px: px, vol: 3000 }, { px: 0, vol: us }] });

(async () => {
  // ---------- 1. 竞价轨迹：09:20 前挂高、09:20 后撤掉 ----------
  ok(K.auctionFor("600036").status === "UNVERIFIED", "no quote → unverified, never a number");
  state.liveQuotes["600036"] = auctionQuote("09:18:00", 43.2, 9000, 100);
  K.noteQuotes(state.liveQuotes);
  K.noteQuotes(state.liveQuotes); // 同一笔不重复留样
  state.liveQuotes["600036"] = auctionQuote("09:21:00", 40.4, 500, 100);
  K.noteQuotes(state.liveQuotes);
  const read = K.auctionFor("600036");
  ok(read.status === "OK" && read.phase === "OPEN_LOCKED" && read.trapChecked === true, "locked phase with a pre-09:20 sample is checked");
  ok(read.cancelTrap && read.cancelTrap.kind === "PULLED_BIDS" && read.cancelTrap.peakGapPct === 8 && read.cancelTrap.nowGapPct === 1, "pulled bids detected from the recorded trail: " + JSON.stringify(read.cancelTrap));
  // 没留样的另一只：同样的 09:21 盘口，但查不了撤单
  state.liveQuotes["600900"] = Object.assign(auctionQuote("09:21:00", 40.4, 500, 100), { code: "600900", name: "长江电力" });
  K.noteQuotes(state.liveQuotes);
  const blind = K.auctionFor("600900");
  ok(blind.status === "OK" && blind.trapChecked !== true && !blind.cancelTrap, "without a pre-09:20 sample the trap is not claimed either way");
  // 种子行情不留样、不出数
  state.liveQuotes["300750"] = Object.assign(auctionQuote("09:21:00", 40.4, 500, 100), { code: "300750", isSeed: true });
  ok(K.auctionFor("300750").status === "UNVERIFIED", "bundled seed quotes never become auction data");
  // 隔天：旧样本作废
  NOW = bj("2026-12-14T09:21:30");
  state.liveQuotes["600036"] = Object.assign(auctionQuote("09:21:00", 40.4, 500, 100), { timeRaw: "20261214092100" });
  K.noteQuotes(state.liveQuotes);
  const nextDay = K.auctionFor("600036");
  ok(nextDay.status === "OK" && nextDay.trapChecked !== true, "yesterday's samples are not used for today's auction");
  NOW = bj(DAY + "T10:15:00");

  // ---------- 2. 取数：两个接口各取一次，TTL 内不重取 ----------
  const pulse = {
    ok: true,
    asOf: "2026-12-11T02:15:00.000Z",
    session: { date: DAY, source: "eastmoney_zt_pool", empty: false, ztCount: 42, zbCount: 18, zt: [], zb: [] },
    prev: {
      date: "2026-12-10",
      source: "eastmoney_zt_pool",
      zt: [{ code: "600001", name: "甲" }, { code: "600002", name: "乙" }, { code: "600003", name: "丙" }, { code: "600004", name: "丁" }],
      zb: [{ code: "600005", name: "戊" }, { code: "600006", name: "己" }, { code: "600007", name: "庚" }],
      quotes: {
        "600001": { pct: 10, time: "2026-12-11 10:14:57" },
        "600002": { pct: 2, time: "2026-12-11 10:14:57" },
        "600003": { pct: -3, time: "2026-12-11 10:14:57" },
        "600004": { pct: 1, time: "2026-12-11 10:14:57" },
        "600005": { pct: -6, time: "2026-12-11 10:14:57" },
        "600006": { pct: -4, time: "2026-12-11 10:14:57" },
        "600007": { pct: 1, time: "2026-12-11 10:14:57" },
      },
    },
    sectors: [],
    margin: { date: "2026-12-10", balanceYi: 18650.5, chgYi: -32.1, source: "eastmoney_datacenter" },
  };
  const boards = { ok: true, asOf: "2026-12-11T02:15:00.000Z", flowLabel: "主力净流入", items: [{ code: "BK1", name: "半导体", pct: -2.4, netInflow: -3.1e9 }, { code: "BK2", name: "银行", pct: 0.6, netInflow: 8e8 }] };
  replies = { "/api/market-pulse": pulse, "/api/boards": boards };
  ok(K.marketNow().pulse === null && K.premiumNow().status === "UNVERIFIED", "before any fetch: no pulse, premium unverified");
  ok(K.loadMarket() === true && calls.filter((u) => /market-pulse/.test(u)).length === 1 && calls.filter((u) => /\/api\/boards$/.test(u)).length === 1, "first load hits each endpoint once");
  await tick();
  await tick();
  ok(K.marketNow().pulse === pulse && K.marketNow().boards === boards && rerenders >= 2, "payloads stored and the page asked to re-render");
  ok(K.loadMarket() === false && calls.length === 2, "inside the TTL nothing is fetched again");

  // ---------- 3. 温度：页面行情 + 脉搏 ----------
  const idx = (sym, pct) => ({ code: sym, price: 100 + pct, prevClose: 100, high: 102, low: 98, pct: pct, timeRaw: raw("10:14:57") });
  ["sh000001", "sz399001", "sz399006", "sh000688", "bj899050", "sh000300"].forEach((s, i) => (state.liveQuotes[s] = idx(s, i % 2 ? 1 : -1)));
  const t = K.temperatureNow();
  const direct = K.core.marketTemperature({
    indices: ["sh000001", "sz399001", "sz399006", "sh000688", "bj899050", "sh000300"].map((s, i) => ({ sym: s, price: 100 + (i % 2 ? 1 : -1), high: 102, low: 98, pct: i % 2 ? 1 : -1, prevClose: 100 })),
    pulse: { ztCount: 42, zbCount: 18 },
    margin: pulse.margin,
    nowMs: NOW,
  });
  ok(t.status === "OK" && t.score === direct.score && t.score === 58 && t.label === "中性", "temperature = kernel maths on page quotes + pulse: " + t.score + " " + t.label);
  ok(/2026-12-10/.test(t.components[2].value) && /18,650\.5/.test(t.components[2].value), "margin shows its real T-1 date: " + t.components[2].value);
  ok(t.asOf === "2026-12-11 10:14:57", "temperature carries the index quote time: " + t.asOf);
  state.liveQuotes.sh000001.isSeed = true;
  state.liveQuotes.sz399001 = null;
  state.liveQuotes.sz399006 = null;
  state.liveQuotes.sh000688 = null;
  ok(K.temperatureNow().status === "UNVERIFIED" && K.temperatureNow().score === null, "fewer than three live indices → no score");
  state.liveQuotes.sh000001.isSeed = false;
  state.liveQuotes.sz399001 = idx("sz399001", 1);

  // ---------- 4. 溢价计、四链 ----------
  const p = K.premiumNow();
  ok(p.status === "OK" && p.cohortDate === "2026-12-10" && p.zt.premiumPct === 2.5 && p.zt.upSharePct === 75 && p.zb.covered === 3, "premium meter from the stored pulse: " + JSON.stringify(p.zt));
  const tr = K.transmissionNow();
  ok(tr.chains.length === 4 && tr.chains.every((c) => c.status === "UNVERIFIED"), "no overseas data yet → four unverified chains");
  const G = (key, chg, price) => ({ key, chgPct: chg, price: price === undefined ? 100 : price, asOf: "2026-12-11T00:10:00.000Z" });
  replies["/api/global"] = { ok: true, items: [G("SOX", -3.2), G("SKHYNIX", -4.1), G("SAMSUNG", -2.2), G("KOSPI", -1.8), G("NDX", -1.9), G("USDCNH", 0.1, 7.21), G("VIX", 12, 24.5)] };
  K.loadRadar();
  for (let i = 0; i < 6; i++) await tick();
  const tr2 = K.transmissionNow();
  ok(tr2.chains[0].status === "OK" && tr2.chains[0].relation === "CONFIRMED_DOWN" && tr2.chains[0].home.pct === -2.4, "chip chain: overseas headwind confirmed by the live board: " + tr2.chains[0].relation);
  ok(tr2.chains[0].insulated.some((b) => b.name === "银行" && b.pct === 0.6), "insulated boards are named with their live change");
  ok(tr2.chains[3].status === "OK" && tr2.chains[3].capFactor === 0.5, "VIX 24.5 → half-size cap");

  // ---------- 5. 接口挂了：说明原因，旧数不丢，温度退到只按指数 ----------
  NOW += 10 * 60 * 1000;
  replies = { "/api/market-pulse": { ok: false, error: "upstream_unavailable" }, "/api/boards": "down" };
  ok(K.loadMarket() === true, "after the TTL it fetches again");
  await tick();
  await tick();
  const m = K.marketNow();
  ok(/upstream_unavailable/.test(m.pulseErr) && /没有连上/.test(m.boardsErr) && m.pulse === pulse, "errors are reported, the last real payload stays with its own asOf");

  // ---------- 6. 竞价剧本：公告没取到就是未核验 ----------
  ok(K.auctionPlaybookFor({ code: "600036", name: "招商银行" }, null).status === "UNVERIFIED", "no catalyst fetch yet → playbook unverified");
  Date.now = realNow;
  console.log("[PASS] unit_market_page: " + n + " assertions");
})().catch((e) => {
  console.error("[FAIL] " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
