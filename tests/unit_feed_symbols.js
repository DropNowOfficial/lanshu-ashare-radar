#!/usr/bin/env node
"use strict";
/* GC-01 前端半边：行情引擎不再把裸码 000001 当成上证指数，
 * 指数与同号个股的行情、K线在任何缓存里都不会互相覆盖；边缘返回串码数据时直接拒收。 */
const path = require("path");

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("FEED SYMBOL ASSERTION FAILED: " + msg);
  passed++;
}
function eq(a, b, msg) {
  ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}

// 模拟浏览器环境里的边缘接口
const calls = [];
let responder = null;
global.window = { location: { origin: "http://edge.test", protocol: "http:" } };
global.fetch = async (url) => {
  calls.push(String(url));
  const body = responder(String(url));
  return { ok: true, status: 200, json: async () => body };
};
const feed = require(path.join(__dirname, "../assets/feed_engine.js"));

// ───────── 1. 符号映射：裸码 = 个股；指数必须带前缀 ─────────
eq(feed.toTxSym("000001"), "sz000001", "bare 000001 is 平安银行, never the index");
eq(feed.toTxSym("sh000001"), "sh000001", "prefixed index symbol passes through");
eq(feed.toTxSym("SZ399006"), "sz399006", "prefix is case-insensitive");
eq(feed.toTxSym("600176"), "sh600176", "中国巨石 → sh");
eq(feed.toTxSym("688008"), "sh688008", "澜起科技 → sh");
eq(feed.toTxSym("511990"), "sh511990", "华宝添益 (货币ETF) → sh");
eq(feed.toTxSym("511880"), "sh511880", "银华日利 → sh");
eq(feed.toTxSym("159915"), "sz159915", "深市 ETF → sz");
eq(feed.toTxSym("002081"), "sz002081", "金螳螂 → sz");
eq(feed.toTxSym("920593"), "bj920593", "北交所新码 → bj");
eq(feed.toTxSym("873593"), "bj920593", "旧码重定向保持不变");
eq(feed.toEmSecid("sh000001"), "1.000001", "index secid from prefixed symbol");
eq(feed.toEmSecid("000001"), "0.000001", "bare 000001 secid is the Shenzhen stock");
eq(feed.toEmSecid("sz399001"), "0.399001", "Shenzhen index secid");
eq(feed.toEmSecid("sh000300"), "1.000300", "CSI300 secid");
eq(feed.toEmSecid("511990"), "1.511990", "Shanghai ETF secid uses market 1 (4.0 sent 0.511990)");
eq(feed.toEmSecid("600176"), "1.600176", "Shanghai stock secid");
eq(feed.toEmSecid("920593"), "0.920593", "BSE secid");

// ───────── 2. 行情解析：指数与同号个股有不同的状态键 ─────────
function txFields(name, code, price, prev) {
  const f = new Array(60).fill("");
  f[1] = name; f[2] = code; f[3] = String(price); f[4] = String(prev); f[5] = String(prev);
  f[6] = "1000"; f[30] = "20261209150003"; f[31] = String(+(price - prev).toFixed(2)); f[32] = String(+((price / prev - 1) * 100).toFixed(2));
  f[33] = String(price); f[34] = String(prev); f[36] = "1000"; f[37] = "5000";
  return f.join("~");
}
const qIdx = feed.parseTencentQuote("sh000001", txFields("上证指数", "000001", 3635.07, 3639.59));
const qStk = feed.parseTencentQuote("sz000001", txFields("平安银行", "000001", 12.34, 12.2));
ok(qIdx && qStk, "both quotes parse");
eq(qIdx.key, "sh000001", "index quote carries a prefixed state key");
eq(qStk.key, "000001", "stock quote keeps its bare state key");
ok(qIdx.key !== qStk.key, "…so the two can never overwrite each other in a quotes map");
eq(qIdx.code, "000001", "numeric code is still reported");
eq(qIdx.limitUp, null, "an index has no price limit");
ok(qStk.limitUp > 13.4 && qStk.limitUp < 13.5, "平安银行 gets a ±10% limit (4.0 returned null because it mistook it for the index)");
eq(feed.calcBoardLimits("000001", "平安银行", 12.2).limitPct, 10, "calcBoardLimits: bare 000001 is a main-board stock");
eq(feed.calcBoardLimits("sh000001", "上证指数", 3639.59).limitUp, null, "calcBoardLimits: prefixed index has no limit");
eq(feed.calcBoardLimits("sz399006", "创业板指", 2300).limitUp, null, "calcBoardLimits: ChiNext index has no limit");
eq(feed.parseTencentQuote("sz399001", txFields("深证成指", "399001", 10667.45, 10768.6)).key, "sz399001", "Shenzhen index state key");
eq(feed.parseTencentQuote("sh600176", txFields("中国巨石", "600176", 12.5, 12.4)).key, "600176", "ordinary stock state key");

(async () => {
  // ───────── 3. 边缘行情：按状态键入表 ─────────
  responder = () => ({
    ok: true,
    lines: {
      sh000001: txFields("上证指数", "000001", 3635.07, 3639.59),
      sz000001: txFields("平安银行", "000001", 12.34, 12.2),
    },
  });
  const quotes = await feed.tryFetchEdgeQuotes(["sh000001", "000001"]);
  ok(/list=sh000001%2Csz000001/.test(calls[calls.length - 1]), "edge quotes are requested with full prefixed symbols");
  eq(Object.keys(quotes).sort().join(","), "000001,sh000001", "both instruments survive in the result map");
  eq(quotes.sh000001.price, 3635.07, "index price under the index key");
  eq(quotes["000001"].price, 12.34, "stock price under the stock key");

  // ───────── 4. K线：请求带前缀，响应身份不符即拒收 ─────────
  function bars(n, start, step) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const c = +(start + i * step).toFixed(2);
      out.push({ d: "2026-10-" + String(i + 1).padStart(2, "0"), o: c, h: +(c * 1.004).toFixed(2), l: +(c * 0.996).toFixed(2), c, v: 1000 });
    }
    return out;
  }
  responder = (url) => {
    if (/code=sh000001/.test(url)) return { ok: true, symbol: "sh000001", kind: "index", adj: "none", bars: bars(70, 3500, 2) };
    return { ok: false };
  };
  const idxBars = await feed.fetchDailyKline("sh000001", 120, "day", "qfq");
  const lastCall = calls[calls.length - 1];
  ok(/code=sh000001/.test(lastCall), "the client sends the prefixed symbol (4.0 sent bare 000001 and got 平安银行)");
  ok(/adj=none/.test(lastCall), "index klines are requested unadjusted");
  eq(idxBars.length, 70, "index bars returned");
  ok(idxBars[69].ma60 > 0 && idxBars[69].ma20 > 0, "moving averages are filled in, MA60 for an index");

  // 4.0 事故复现：请求上证指数，边缘回了 12 元的平安银行
  responder = () => ({ ok: true, symbol: "sz000001", kind: "stock", adj: "qfq", bars: bars(70, 12, 0.01) });
  let err = null;
  try { await feed.fetchDailyKline("sh000001", 120, "day", "qfq"); } catch (e) { err = e; }
  ok(err && /instrument_mismatch/.test(err.message), "a response for a different instrument is rejected, not drawn (got " + (err && err.message) + ")");

  // 旧版边缘不回写身份：序列内出现不可能的指数跳变也要拒收
  responder = () => {
    const b = bars(70, 3500, 2);
    b[69] = { d: "2026-12-09", o: 12.3, h: 12.4, l: 12.2, c: 12.34, v: 1 };
    return { ok: true, bars: b };
  };
  err = null;
  try { await feed.fetchDailyKline("sh000001", 120, "day", "qfq"); } catch (e) { err = e; }
  ok(err && /sanity_gate/.test(err.message), "an impossible index jump inside the series fails the sanity gate (got " + (err && err.message) + ")");

  // 个股：前复权照常，35% 门限以内放行
  responder = (url) => (/code=sz002081/.test(url) ? { ok: true, symbol: "sz002081", kind: "stock", adj: "qfq", bars: bars(60, 4.2, 0.005) } : { ok: false });
  const stk = await feed.fetchDailyKline("002081", 120, "day", "qfq");
  ok(/code=sz002081/.test(calls[calls.length - 1]) && /adj=qfq/.test(calls[calls.length - 1]), "stocks are requested prefixed and forward-adjusted");
  eq(stk.length, 60, "stock bars returned");
  // 周线不做单日跳变检查
  responder = () => {
    const b = bars(60, 10, 0.01);
    b[30].c = 15; b[30].h = 15.2;
    return { ok: true, symbol: "sz002081", kind: "stock", bars: b };
  };
  ok((await feed.fetchDailyKline("002081", 120, "week", "qfq")).length === 60, "weekly bars may legitimately move more than the daily limit");

  // 备用源日线是未复权的：要了前复权却拿到未复权，必须原样标出来，不能冒充前复权
  responder = (url) => (/code=sz002081/.test(url) ? { ok: true, symbol: "sz002081", kind: "stock", adj: "none", degraded: true, source: "sina_kline_fallback", bars: bars(60, 4.2, 0.005) } : { ok: false });
  const deg = await feed.fetchDailyKline("002081", 120, "day", "qfq");
  ok(deg.length === 60 && deg.degraded === true && deg.adj === "none", "a fallback series that is not forward-adjusted is flagged on the returned bars (degraded=" + deg.degraded + ", adj=" + deg.adj + ")");
  ok(stk.degraded !== true && stk.adj === "qfq", "a normal forward-adjusted series carries no degraded flag");
  ok(idxBars.degraded !== true, "an index series (no adjustment exists) is not treated as degraded");

  console.log("=== FEED SYMBOL SUITE PASSED:", passed, "assertions ===");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
