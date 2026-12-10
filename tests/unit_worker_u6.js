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
  const seen = [];
  global.fetch = async (u) => {
    const s = String(u);
    seen.push(s);
    if (/eastmoney\.com/.test(s)) {
      if (em === "down") return new Response("x", { status: 500 });
      const rows = [
        { f12: "KS11", f14: "KOSPI", f2: 5300.5, f3: -1.12, f18: 5360.5, f124: T0 },
        { f12: "SOX", f14: "SOX", f2: 9000, f3: -2.4, f18: 9221.3, f124: T0 - 3600 },
        { f12: "NDX", f14: "NDX", f2: 26000, f3: 0.5, f18: 25870 }, // 没有时间字段
      ];
      return new Response(JSON.stringify({ data: { diff: rows } }), { status: 200 });
    }
    if (/finance\.yahoo\.com/.test(s)) {
      if (yh === "down") return new Response("x", { status: 503 });
      if (/000660\.KS/.test(s)) return new Response(yahoo([100, 101, 102, 103, null], 103, { regularMarketTime: T0 - 86400 + 23400 }), { status: 200 }); // 末尾是空值；行情时间落在最后一根有效日线当天
      if (/N225/.test(s)) return new Response(yahoo([100, 101, 102, 103], 104.5, { regularMarketTime: T0 + 86400 + 3600 }), { status: 200 }); // 今天这根日线还没出现在序列里
      if (/005930\.KS/.test(s)) return new Response(yahoo([null, null, null, null, 50], 50), { status: 200 }); // 只有一个有效收盘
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
  }
  // 2) 东财可用：带时间字段的给 asOf，不带的给 null；韩国两只个股另从 Yahoo 补
  {
    em = "ok";
    seen.length = 0;
    const { status, j } = await get();
    ok(status === 200 && j.source === "eastmoney", "eastmoney primary");
    ok(seen.some((u) => /f124/.test(u)), "asks eastmoney for the quote-time field");
    ok(item(j, "KOSPI").asOf === new Date(T0 * 1000).toISOString() && item(j, "KOSPI").chgBasis === "prev_daily_close" && item(j, "SOX").asOf === new Date((T0 - 3600) * 1000).toISOString(), "eastmoney rows carry their own quote time");
    ok(item(j, "NDX").asOf === null, "a row without the time field → asOf null");
    ok(item(j, "SKHYNIX") && item(j, "SKHYNIX").asOf && item(j, "SAMSUNG"), "SK Hynix and Samsung are added from Yahoo (eastmoney list has no Korean single stocks)");
    yh = "down";
    const r2 = await get();
    ok(r2.status === 200 && !item(r2.j, "SKHYNIX") && item(r2.j, "KOSPI"), "Yahoo down → eastmoney rows still returned, Korean single stocks simply absent");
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
      ok(a.status === 200 && a.j.ok && a.j.source !== "yahoo_edge_fallback" && !!item(a.j, "SOX") && !item(a.j, "SKHYNIX"), "Yahoo hangs → Eastmoney items are served, the Yahoo-only legs are simply absent");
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
