#!/usr/bin/env node
"use strict";
/* U6 · /api/global：日涨跌幅必须是「相对上一交易日收盘」，并且每一项都带上游给的行情时间。
 * 线上 v4.1.0 的真实缺陷（tests/fixtures/global_20261210.json 留有原始应答）：
 *   Yahoo 走 range=5d 时 meta.chartPreviousClose 是 5 个交易日前的收盘价，拿它算出来的是 5 日涨跌幅，却当日涨跌幅展示；
 *   time 字段写死「实时边缘抓取」，没有任何行情时间。
 * 这里用故障注入验证修复：上游应答是按 Yahoo chart 接口的公开结构手工构造的，不是真实行情。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("WORKER U6 ASSERTION FAILED: " + msg);
  passed++;
}
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
const env = { ASSETS: { fetch: async () => new Response("ASSET") } };
const T0 = 1797000000; // 行情时间（秒）
const yahoo = (closes, price, opts) => JSON.stringify({ chart: { result: [{ meta: Object.assign({ regularMarketPrice: price, regularMarketTime: T0, chartPreviousClose: 95 }, opts || {}), timestamp: closes.map((_, i) => T0 - (closes.length - 1 - i) * 86400), indicators: { quote: [{ close: closes }] } }] } });

(async () => {
  const handler = await loadWorker();
  let em = "down";
  let yh = "ok";
  // 东财应答的行。默认是 2026-12-10 线上核到的形态：要了 7 个，只回 5 个——SOX、VIX 被悄悄漏掉，
  // 100.NDX 给的是纳斯达克综指（约 23,398），不是纳斯达克 100（约 26,081）。
  const EM_LIVE_SHAPE = [
    { f12: "KS11", f14: "KOSPI", f2: 5300.5, f3: -1.12, f18: 5360.5, f124: T0 },
    { f12: "N225", f14: "日经225", f2: 59800, f3: 0.7, f18: 59384 }, // 没有时间字段
    { f12: "NDX", f14: "纳斯达克", f2: 23398.1, f3: -2.1, f18: 23900, f124: T0 },
    { f12: "CN00Y", f14: "A50期指", f2: 15000, f3: 0.2, f18: 14970, f124: T0 },
    { f12: "USDCNH", f14: "美元离岸人民币", f2: 6.6832, f3: 0.05, f18: 6.68, f124: T0 },
  ];
  let emRows = EM_LIVE_SHAPE;
  let fxRmt = T0;
  let fxLastT = T0;
  const DAY0 = Math.floor(T0 / 86400) * 86400; // 行情时间当天 00:00（外汇日线的时间戳就落在这里）
  const seen = [];
  global.fetch = async (u) => {
    const s = String(u);
    seen.push(s);
    if (/eastmoney\.com/.test(s)) {
      if (em === "down") return new Response("x", { status: 500 });
      const rows = emRows;
      return new Response(JSON.stringify({ data: { diff: rows } }), { status: 200 });
    }
    if (/finance\.yahoo\.com/.test(s)) {
      if (yh === "down") return new Response("x", { status: 503 });
      if (/000660\.KS/.test(s)) return new Response(yahoo([100, 101, 102, 103, null], 103, { regularMarketTime: T0 - 86400 + 23400 }), { status: 200 }); // 末尾是空值；行情时间落在最后一根有效日线当天
      if (/N225/.test(s)) return new Response(yahoo([100, 101, 102, 103], 104.5, { regularMarketTime: T0 + 86400 + 3600 }), { status: 200 }); // 今天这根日线还没出现在序列里
      if (/005930\.KS/.test(s)) return new Response(yahoo([null, null, null, null, 50], 50), { status: 200 }); // 只有一个有效收盘
      if (/%5ENDX/.test(s)) return new Response(yahoo([26500, 26852.44, 26081.2], 26081.2), { status: 200 }); // 纳斯达克 100
      if (/CNH=X/.test(s)) {
        // 24 小时外汇：当天既有一根 00:00 的日线，又有一根时间戳等于行情时间的「活」线——两根是同一个交易日
        const fx = { chart: { result: [{ meta: { regularMarketPrice: 6.6832, regularMarketTime: fxRmt, chartPreviousClose: 6.75 }, timestamp: [DAY0 - 3 * 86400, DAY0 - 2 * 86400, DAY0 - 86400, DAY0, fxLastT], indicators: { quote: [{ close: [6.7, 6.69, 6.68, 6.683, 6.6832] }] } }] } };
        return new Response(JSON.stringify(fx), { status: 200 });
      }
      if (/%5EVIX/.test(s)) return new Response(yahoo([20, 21], 21, { regularMarketTime: undefined }), { status: 200 }); // 没有行情时间
      return new Response(yahoo([100, 101, 102, 103, 104.5], 104.5), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
  const get = async () => {
    const r = await handler.fetch(new Request("https://edge.test/api/global"), env);
    return { status: r.status, j: await r.json() };
  };
  const item = (j, key) => j.items.find((x) => x.key === key);

  // 1) 东财不可用 → Yahoo：日涨跌幅按最近两个有效日收盘算，不用 chartPreviousClose
  {
    const { status, j } = await get();
    ok(status === 200 && j.ok && j.source === "yahoo_edge_fallback", "falls back to Yahoo");
    const sox = item(j, "SOX");
    ok(sox.price === 104.5 && sox.prevClose === 103 && Math.abs(sox.chgPct - 1.46) < 0.005, "daily change = 104.5 vs previous daily close 103 → +1.46% (not +10% vs chartPreviousClose 95)");
    ok(sox.chgBasis === "prev_daily_close" && sox.asOf === new Date(T0 * 1000).toISOString(), "each item says what the change is measured against and carries the upstream quote time");
    const hynix = item(j, "SKHYNIX");
    ok(hynix.prevClose === 102 && Math.abs(hynix.chgPct - 0.98) < 0.005, "trailing null close is skipped and the last valid bar is the quote's own session: 103 vs 102 → +0.98%");
    const n225 = item(j, "N225");
    ok(n225.prevClose === 103 && Math.abs(n225.chgPct - 1.46) < 0.005, "today's bar not in the series yet → the last valid close IS the previous close: 104.5 vs 103 → +1.46%");
    const sam = item(j, "SAMSUNG");
    ok(sam.price === 50 && sam.chgPct === null && sam.prevClose === null && sam.chgBasis === null, "only one valid close → change is null, never a made-up figure");
    const vix = item(j, "VIX");
    ok(vix.asOf === null && Math.abs(vix.chgPct - 5) < 0.005, "no upstream time → asOf null (the client then refuses to use the leg)");
    ok(j.items.every((x) => !("time" in x) || x.time !== "实时边缘抓取"), "the hard-coded 实时边缘抓取 label is gone");
    // 外汇：当天的日线和「活」线是同一个交易日，昨收要取上一个交易日那根（6.68），不是当天 00:00 那根（6.683）
    const fx = item(j, "USDCNH");
    ok(fx && fx.price === 6.6832 && fx.prevClose === 6.68 && Math.abs(fx.chgPct - 0.05) < 0.005 && fx.chgBasis === "prev_daily_close", "24h FX: previous close is the prior distinct session (6.68), got prevClose " + (fx && fx.prevClose) + " chgPct " + (fx && fx.chgPct));
    // 「活」线的时间戳比行情时间晚两秒（上游两个字段不同步）：它仍然是当天这根，不能被当成昨收
    fxLastT = T0 + 2;
    const fx2 = item((await get()).j, "USDCNH");
    ok(fx2.prevClose === 6.68 && Math.abs(fx2.chgPct - 0.05) < 0.005, "bar stamped 2s after the quote time is still today's bar → prevClose stays 6.68 (got " + fx2.prevClose + ")");
    // 行情时间刚过零点：只有「活」线落在当天，前一根 00:00 的日线已是上一个交易日
    fxRmt = DAY0 + 86400 + 60;
    fxLastT = fxRmt;
    const fx3 = item((await get()).j, "USDCNH");
    ok(fx3.prevClose === 6.683 && fx3.chgPct !== null, "just after the daily rollover the previous session is the bar that closed at 6.683 (got " + fx3.prevClose + ")");
    fxRmt = T0;
    fxLastT = T0;
  }
  // 2) 东财可用但漏项（线上核到的形态）：八个规定项缺的、不全的都从 Yahoo 并行补；纳斯达克 100 一律用 Yahoo
  {
    em = "ok";
    seen.length = 0;
    const { status, j } = await get();
    ok(status === 200 && j.source === "eastmoney", "eastmoney primary");
    ok(seen.some((u) => /f124/.test(u)), "asks eastmoney for the quote-time field");
    ok(item(j, "KOSPI").asOf === new Date(T0 * 1000).toISOString() && item(j, "KOSPI").chgBasis === "prev_daily_close" && item(j, "KOSPI").price === 5300.5, "a complete eastmoney row is served as is, with its own quote time");
    const CANON = ["KOSPI", "SKHYNIX", "SAMSUNG", "N225", "SOX", "NDX", "VIX", "USDCNH"];
    ok(CANON.every((k) => !!item(j, k)), "all eight canonical legs are present although eastmoney returned five rows; missing: " + CANON.filter((k) => !item(j, k)).join(","));
    const sox = item(j, "SOX");
    ok(sox && sox.price === 104.5 && Math.abs(sox.chgPct - 1.46) < 0.005 && sox.asOf === new Date(T0 * 1000).toISOString(), "SOX silently dropped by eastmoney → backfilled from Yahoo with price, daily change and quote time");
    const vix = item(j, "VIX");
    ok(vix && vix.price === 21 && Math.abs(vix.chgPct - 5) < 0.005, "VIX silently dropped by eastmoney → backfilled from Yahoo");
    const ndx = item(j, "NDX");
    ok(ndx && ndx.price === 26081.2 && ndx.prevClose === 26852.44, "NDX is the Nasdaq-100 from Yahoo (26081.2), never eastmoney's Nasdaq Composite row (23398.1); got " + (ndx && ndx.price));
    ok(item(j, "N225").asOf !== null && item(j, "N225").price === 104.5, "an eastmoney row without a quote time is incomplete → replaced by the complete Yahoo row");
    ok(item(j, "USDCNH").price === 6.6832 && item(j, "USDCNH").chgPct === 0.05 && item(j, "USDCNH").asOf === new Date(T0 * 1000).toISOString(), "a complete eastmoney FX row is kept");
    ok(item(j, "SKHYNIX") && item(j, "SKHYNIX").asOf && item(j, "SAMSUNG"), "SK Hynix and Samsung are added from Yahoo (eastmoney list has no Korean single stocks)");
    ok(item(j, "A50") && item(j, "A50").price === 15000, "extra eastmoney rows (A50) are still served");
    ok(j.items.filter((x) => x.key === "NDX").length === 1 && new Set(j.items.map((x) => x.key)).size === j.items.length, "no leg is listed twice");
    ok(Array.isArray(j.backfilled) && ["SOX", "VIX", "NDX", "N225", "SKHYNIX", "SAMSUNG"].every((k) => j.backfilled.indexOf(k) >= 0) && j.backfilled.indexOf("KOSPI") < 0, "the response says which legs came from the backfill: " + JSON.stringify(j.backfilled));
    const yahooCalls = seen.filter((u) => /finance\.yahoo\.com/.test(u));
    ok(!yahooCalls.some((u) => /KS11/.test(u)) && !yahooCalls.some((u) => /CNH=X/.test(u)), "complete eastmoney legs are not re-fetched from Yahoo");
    yh = "down";
    const r2 = await get();
    ok(r2.status === 200 && !item(r2.j, "SKHYNIX") && item(r2.j, "KOSPI"), "Yahoo down → eastmoney rows still returned, Korean single stocks simply absent");
    ok(item(r2.j, "N225") && item(r2.j, "N225").asOf === null && item(r2.j, "N225").price === 59800, "Yahoo down → the incomplete eastmoney row is kept as it is: asOf null, the client marks it unverified");
    ok(!item(r2.j, "NDX"), "Yahoo down → no NDX at all rather than the Nasdaq Composite under a Nasdaq-100 label");
    ok(!item(r2.j, "SOX") && !item(r2.j, "VIX") && r2.j.backfilled.length === 0, "Yahoo down → SOX and VIX are absent, nothing is made up");
    // 东财哪天把 SOX、VIX 补全了：直接用东财的，不多打 Yahoo
    yh = "ok";
    emRows = EM_LIVE_SHAPE.concat([{ f12: "SOX", f14: "SOX", f2: 9000, f3: -2.4, f18: 9221.3, f124: T0 - 3600 }, { f12: "VIX", f14: "VIX", f2: 25.8, f3: 24.6, f18: 20.7, f124: T0 }]);
    seen.length = 0;
    const r3 = await get();
    ok(item(r3.j, "SOX").price === 9000 && item(r3.j, "SOX").asOf === new Date((T0 - 3600) * 1000).toISOString() && item(r3.j, "VIX").price === 25.8, "complete eastmoney SOX / VIX rows are used when eastmoney does send them");
    ok(!seen.some((u) => /%5ESOX|%5EVIX/.test(u)) && seen.some((u) => /%5ENDX/.test(u)), "…and only the legs that need it go to Yahoo (NDX always does)");
    emRows = EM_LIVE_SHAPE;
  }
  // 3) 全挂 → 结构化 502
  {
    em = "down";
    yh = "down";
    const { status, j } = await get();
    ok(status === 502 && j.ok === false && typeof j.error === "string", "all sources down → structured 502");
  }
  // 4) 上游挂起不回（不报错也不断开）→ 每个外盘请求都带超时，接口照样在时限内应答
  {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = () => realTimeout(60); // 把超时压到 60ms，测试不用真等 5 秒
    const base = global.fetch;
    const hang = (init) => new Promise((_res, rej) => {
      const sig = init && init.signal;
      if (!sig) return; // 没带超时信号：永远挂着（修复前的行为）
      sig.addEventListener("abort", () => { const e = new Error("The operation was aborted due to timeout"); e.name = "TimeoutError"; rej(e); });
    });
    const within = (p, ms) => Promise.race([p, new Promise((res) => setTimeout(() => res("HUNG"), ms))]);
    try {
      em = "ok";
      yh = "ok";
      global.fetch = async (u, init) => (/finance\.yahoo\.com/.test(String(u)) ? hang(init) : base(u, init));
      const a = await within(get(), 1500);
      ok(a !== "HUNG", "Yahoo hangs → /api/global still answers (the Korea legs carry a timeout)");
      ok(a.status === 200 && a.j.ok && a.j.source !== "yahoo_edge_fallback" && !!item(a.j, "KOSPI") && !item(a.j, "SKHYNIX"), "Yahoo hangs → Eastmoney items are served, the Yahoo-only legs are simply absent");
      global.fetch = async (u, init) => (/eastmoney\.com/.test(String(u)) ? hang(init) : base(u, init));
      const b = await within(get(), 1500);
      ok(b !== "HUNG" && b.status === 200 && b.j.source === "yahoo_edge_fallback", "Eastmoney hangs → falls back to Yahoo instead of hanging");
    } finally {
      AbortSignal.timeout = realTimeout;
      global.fetch = base;
    }
  }
  console.log("=== WORKER U6 SUITE PASSED: " + passed + " assertions ===");
})().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
