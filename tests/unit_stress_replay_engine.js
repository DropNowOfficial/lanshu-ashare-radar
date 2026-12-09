#!/usr/bin/env node
"use strict";
/*
 * 观潮 v4.1 · GC-23 跨牛熊黑天鹅压力回放引擎 —— 单元测试
 *
 * 重要声明：本文件里的全部 K 线都是手工编造的【合成夹具 SYNTHETIC FIXTURE】。
 *   - 日期统一放在 2099 年，代码用 sz009998 / sh609999 / sz309998 这类占位代码；
 *   - 只用于验证撮合、指标与校验逻辑，不代表任何真实行情，不得拷贝到产品数据里；
 *   - 断言里的期望值全部是按夹具手算出来的常数，推导过程写在旁边的注释里。
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const ENGINE_PATH = path.join(ROOT, "assets", "stress_replay_engine.js");

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("STRESS REPLAY ASSERTION FAILED: " + msg);
  passed++;
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + " (got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected) + ")");
}
function deepEq(actual, expected, msg) {
  let same = true;
  try {
    assert.deepStrictEqual(actual, expected);
  } catch (e) {
    same = false;
  }
  ok(same, msg + (same ? "" : " (got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected) + ")"));
}
function throws(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch (e) {
    threw = true;
  }
  ok(threw, msg);
}
function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

const Ledger = require(path.join(ROOT, "assets", "ashare_ledger.js"));
const SR = require(ENGINE_PATH);

// ---------------------------------------------------------------------------
// 合成夹具构造器（SYNTHETIC FIXTURE BUILDERS）
// ---------------------------------------------------------------------------
function weekdays(startIso, n) {
  const out = [];
  let t = Date.parse(startIso + "T00:00:00Z");
  while (out.length < n) {
    const wd = new Date(t).getUTCDay();
    if (wd >= 1 && wd <= 5) out.push(new Date(t).toISOString().slice(0, 10));
    t += 86400000;
  }
  return out;
}
function bar(d, o, h, l, c, v) {
  return { d: d, o: o, h: h, l: l, c: c, v: v };
}
// 40 个连续工作日：D[0]=2099-01-05（周一）… D[39]=2099-02-27（周五），每 5 根恰好一周。
const D = weekdays("2099-01-05", 40);
const SYN_INDEX = "sh000001"; // 夹具里充当基准的指数代码（数值是合成的）
const SYN_SWING = "sz009998"; // 合成波段标的（深市主板占位代码，±10%）
const SYN_VALUE = "sh609999"; // 合成价值标的（沪市主板占位代码，±10%）

function syntheticIndexFromCloses(closes) {
  return closes.map(function (c, k) {
    const o = k === 0 ? c : closes[k - 1];
    return bar(D[k], o, Math.max(o, c) + 5, Math.min(o, c) - 5, c, 200000000);
  });
}
// 基准 A：平稳小涨，全程不触发危机。
const SYN_BENCH_CALM = syntheticIndexFromCloses(D.map(function (_, k) { return 3000 + k; }));
// 基准 B：D10 单日 -3.0%（3000 -> 2910），之后每天 +2 点。
const SYN_BENCH_CRASH_D10 = syntheticIndexFromCloses(D.map(function (_, k) {
  return k < 10 ? 3000 : 2910 + (k - 10) * 2;
}));
// 基准 C：D18 单日 -3.0%（3000 -> 2910），之后每天 +1 点。
const SYN_BENCH_CRASH_D18 = syntheticIndexFromCloses(D.map(function (_, k) {
  return k < 18 ? 3000 : 2910 + (k - 18);
}));

/*
 * 合成波段标的 sz009998（40 根）：
 *   D0~D19  横盘 10.00
 *   D20     回踩 9.60（最低 9.50）
 *   D21     9.50（最低 9.40）
 *   D22     收阳 10.20，重新站上 MA20 -> 入场信号
 *   D23     开 10.00 成交，收 9.30（-7% 触发 -6.5% 止损）
 *   D24     一字跌停 8.37（卖不出）
 *   D25     一字跌停 7.53（卖不出）
 *   D26     开 7.00 才卖出
 *   D27~D39 每天 +0.05 缓慢回升到 7.95，始终在 MA20 下方
 */
function buildSyntheticSwingStock() {
  const bars = [];
  for (let k = 0; k < 20; k++) bars.push(bar(D[k], 10.0, 10.1, 9.9, 10.0, 1000000));
  bars.push(bar(D[20], 10.0, 10.0, 9.5, 9.6, 1200000));
  bars.push(bar(D[21], 9.6, 9.7, 9.4, 9.5, 900000));
  bars.push(bar(D[22], 9.6, 10.3, 9.55, 10.2, 1500000));
  bars.push(bar(D[23], 10.0, 10.05, 9.25, 9.3, 2000000));
  bars.push(bar(D[24], 8.37, 8.37, 8.37, 8.37, 5000));
  bars.push(bar(D[25], 7.53, 7.53, 7.53, 7.53, 5000));
  bars.push(bar(D[26], 7.0, 7.4, 6.9, 7.3, 3000000));
  let prev = 7.3;
  for (let k = 27; k < 40; k++) {
    const c = (735 + 5 * (k - 27)) / 100;
    bars.push(bar(D[k], prev, c + 0.02, prev - 0.02, c, 1000000));
    prev = c;
  }
  return bars;
}
const SYN_SWING_BARS = buildSyntheticSwingStock();

/*
 * 合成价值标的 sh609999（40 根）：先阴跌、三档接完后再砸到 12.00，最后 V 形拉回 17.20。
 */
function buildSyntheticValueStock() {
  const rows = [
    // k, o, h, l, c
    [10, 20.0, 20.0, 18.9, 19.0],
    [11, 18.5, 18.6, 17.9, 18.0],
    [12, 18.0, 18.1, 16.9, 17.0],
    [13, 17.0, 17.1, 16.7, 16.8],
    [14, 16.8, 17.0, 16.7, 16.9],
    [15, 16.9, 17.0, 16.8, 16.9],
    [16, 16.8, 16.9, 16.4, 16.5],
    [17, 16.5, 16.6, 15.9, 16.0],
    [18, 16.0, 16.1, 15.5, 15.6],
    [19, 15.6, 15.7, 15.2, 15.4],
    [20, 15.4, 15.6, 15.3, 15.5],
    [21, 15.5, 15.7, 15.4, 15.6],
    [22, 15.6, 15.8, 15.5, 15.7],
    [23, 15.7, 16.0, 15.6, 15.9],
    [24, 15.9, 16.1, 15.8, 16.0],
    [25, 16.1, 16.2, 15.9, 16.0],
    [26, 16.0, 16.0, 14.9, 15.0],
    [27, 15.0, 15.1, 13.9, 14.0],
    [28, 14.0, 14.1, 12.9, 13.0],
    [29, 13.0, 13.1, 12.3, 12.4],
    [30, 12.4, 12.5, 11.9, 12.0],
    [31, 12.0, 12.7, 12.0, 12.6],
    [32, 12.6, 13.5, 12.5, 13.4],
    [33, 13.4, 14.3, 13.3, 14.2],
    [34, 14.2, 15.1, 14.1, 15.0],
    [35, 15.0, 15.9, 14.9, 15.8],
    [36, 15.8, 16.5, 15.7, 16.4],
    [37, 16.4, 16.9, 16.3, 16.8],
    [38, 16.8, 17.1, 16.7, 17.0],
    [39, 17.0, 17.3, 16.9, 17.2]
  ];
  const bars = [];
  for (let k = 0; k < 10; k++) bars.push(bar(D[k], 20.0, 20.2, 19.8, 20.0, 1000000));
  rows.forEach(function (r) { bars.push(bar(D[r[0]], r[1], r[2], r[3], r[4], 1000000)); });
  return bars;
}
const SYN_VALUE_BARS = buildSyntheticValueStock();

const SYN_SCENARIO = {
  id: "SYNTHETIC_FIXTURE_40D",
  title: "合成夹具 40 根（非历史数据）",
  description: "单元测试专用的手工序列。",
  start: D[0],
  end: D[39],
  benchmarks: [SYN_INDEX]
};
const SYN_SOURCES = [{ symbol: "*", source: "SYNTHETIC_FIXTURE", note: "unit test only" }];

function swingConfig(extra) {
  const base = {
    initialCapitalCents: 51000000, // 51 万
    floorCents: 50000000, // 50 万
    swing: { symbols: [SYN_SWING], budgetCents: 7000000, riskPerTradeCents: 100000, maxPositionCents: 8000000 }
  };
  return Object.assign(base, extra || {});
}
function valueConfig(extra) {
  const base = {
    initialCapitalCents: 51000000,
    floorCents: 50000000,
    fees: false, // 价值舱夹具的手算不含手续费；手续费在波段夹具里单独核对
    value: { symbols: [SYN_VALUE], budgetCents: 12000000 }
  };
  return Object.assign(base, extra || {});
}
function replay(bars, config, scenario) {
  return SR.replayDualPod({ scenario: scenario || SYN_SCENARIO, bars: bars, config: config, dataSources: SYN_SOURCES });
}
function mustOk(r, label) {
  ok(r && r.status === "ok", label + " replay status ok (got " + (r && r.status) + " " + JSON.stringify(r && (r.errors || r.validation || r.message)) + ")");
  return r;
}
function row(r, k) {
  return r.equityCurve.filter(function (x) { return x.date === D[k]; })[0];
}

function run() {
  // =========================================================================
  // 1. API 外形、场景窗口、零伪造守卫
  // =========================================================================
  eq(SR.VERSION, "4.1.0", "VERSION is 4.1.0");
  ok(globalThis.GuanChaoStressReplay === SR, "UMD exposes globalThis.GuanChaoStressReplay");
  deepEq(SR.SCENARIOS.map(function (s) { return s.id; }), ["2015_deleverage", "2018_bear", "2020_covid_open", "2024_microcap"], "four scenario ids in order");
  const wantWindows = {
    "2015_deleverage": ["2015-06-01", "2016-02-29"],
    "2018_bear": ["2018-01-02", "2019-01-31"],
    "2020_covid_open": ["2020-01-02", "2020-04-30"],
    "2024_microcap": ["2023-12-01", "2024-03-29"]
  };
  SR.SCENARIOS.forEach(function (s) {
    eq(s.start, wantWindows[s.id][0], s.id + " start");
    eq(s.end, wantWindows[s.id][1], s.id + " end");
    deepEq(Array.from(s.benchmarks), ["sh000001", "sh000300"], s.id + " benchmarks are exchange-prefixed sh000001 + sh000300");
    ok(typeof s.title === "string" && /^20\d\d/.test(s.title), s.id + " has a Chinese title starting with the year");
    ok(typeof s.description === "string" && s.description.length >= 10, s.id + " has a description");
    ok(!/[%％]/.test(s.description) && !/\d\s*点/.test(s.description), s.id + " description states no drawdown % or index level");
    ok(Object.isFrozen(s), s.id + " scenario object is frozen");
    ok(SR.getScenario(s.id) === s, "getScenario returns " + s.id);
  });
  ok(Object.isFrozen(SR.SCENARIOS), "SCENARIOS array is frozen");
  eq(SR.getScenario("1929_crash"), null, "getScenario(unknown) is null");

  const src = fs.readFileSync(ENGINE_PATH, "utf8");
  ok(!/\[\s*(?:-?\d+(?:\.\d+)?\s*,\s*){8,}/.test(src), "engine source embeds no numeric series (zero fabricated history)");
  ok(!/Math\.random|Date\.now|new Date\(|fetch\(|XMLHttpRequest|document\.|localStorage/.test(src), "engine source has no randomness / clock / network / DOM access");
  ok(/^"use strict";/.test(src), "engine starts with use strict");
  ok(src.indexOf("root.GuanChaoStressReplay = api;") > 0 && src.indexOf('typeof module === "object" && module.exports') > 0, "engine uses the ledger-style UMD wrapper");

  // =========================================================================
  // 2. 代码分类 / 涨跌停幅度 / 数据请求契约
  // =========================================================================
  deepEq(SR.classifySymbol("sh000001"), { valid: true, symbol: "sh000001", exchange: "sh", code: "000001", kind: "index" }, "sh000001 is the SSE index");
  eq(SR.classifySymbol("sz000001").kind, "stock", "sz000001 is a stock (平安银行), not the index");
  eq(SR.classifySymbol("sh000300").kind, "index", "sh000300 is an index");
  eq(SR.classifySymbol("sz399001").kind, "index", "sz399001 is an index");
  eq(SR.classifySymbol("sh600900").kind, "stock", "sh600900 is a stock");
  eq(SR.classifySymbol("000001").valid, false, "bare 000001 is rejected as ambiguous");
  eq(SR.classifySymbol("SH600900").valid, false, "upper-case prefix is rejected");
  eq(SR.classifySymbol(null).valid, false, "null symbol is rejected");

  eq(SR.limitPctFor("sh600900", "2015-07-08"), 10, "main board limit 10%");
  eq(SR.limitPctFor("sz300750", "2020-08-21"), 10, "ChiNext limit 10% before 2020-08-24");
  eq(SR.limitPctFor("sz300750", "2020-08-24"), 20, "ChiNext limit 20% from 2020-08-24");
  eq(SR.limitPctFor("sh688981", "2024-01-22"), 20, "STAR limit 20%");
  eq(SR.limitPctFor("bj920001", "2024-01-22"), 30, "BSE limit 30%");
  eq(SR.limitPctFor("sh600900", "2015-07-08", { sh600900: 5 }), 5, "caller override (e.g. ST 5%) wins");
  eq(SR.limitPctFor("sh000001", "2015-07-08"), null, "indices have no price limit");

  const req = SR.buildDataRequest("2015_deleverage", ["sh600900", "sz000651", "sh600900", "sh000300"]);
  deepEq(req.map(function (x) { return x.symbol; }), ["sh000001", "sh000300", "sh600900", "sz000651"], "request = scenario benchmarks first, then caller symbols, de-duplicated");
  req.forEach(function (x) {
    eq(x.start, "2015-06-01", x.symbol + " request start = window start");
    eq(x.end, "2016-02-29", x.symbol + " request end = window end");
    eq(x.period, "day", x.symbol + " request period day");
  });
  eq(req[0].adj, "none", "index request is unadjusted");
  eq(req[1].adj, "none", "second index request is unadjusted");
  eq(req[2].adj, "qfq", "stock request is qfq");
  eq(req[3].adj, "qfq", "second stock request is qfq");
  eq(req[0].kind, "index", "request carries kind=index");
  eq(req[2].kind, "stock", "request carries kind=stock");
  // 预热起点 = 窗口起点往前 45 个自然日：2015-06-01 -> 2015-04-17（4 月剩 13 天 + 5 月 31 天 + 6 月 1 天 = 45）
  eq(SR.WARMUP_CALENDAR_DAYS, 45, "warm-up is 45 calendar days");
  eq(req[0].warmupStart, "2015-04-17", "warmupStart is 45 calendar days before the window start");
  eq(SR.buildDataRequest("2024_microcap", []).length, 2, "no caller symbols -> only the two benchmarks");
  eq(SR.buildDataRequest("2024_microcap", [])[0].warmupStart, "2023-10-17", "2023-12-01 minus 45 days = 2023-10-17");
  throws(function () { SR.buildDataRequest("2015_deleverage", ["000001"]); }, "buildDataRequest rejects bare 000001");
  throws(function () { SR.buildDataRequest("nope", []); }, "buildDataRequest rejects unknown scenario");
  eq(SR.buildDataRequest(SYN_SCENARIO, [SYN_SWING]).length, 2, "custom scenario object accepted by buildDataRequest");

  // =========================================================================
  // 3. validateBars：只校验、只拒绝、不修补
  // =========================================================================
  const win = { symbol: SYN_SWING, start: D[0], end: D[9] };
  function goodBars() {
    return D.slice(0, 10).map(function (d, k) { return bar(d, 10 + k * 0.1, 10.3 + k * 0.1, 9.9 + k * 0.1, 10.1 + k * 0.1, 1000 + k); });
  }
  const g0 = goodBars();
  const g0copy = clone(g0);
  const vOk = SR.validateBars(g0, win);
  deepEq(g0, g0copy, "validateBars does not mutate its input");
  eq(vOk.ok, true, "valid series passes");
  eq(vOk.status, "ok", "valid series status ok");
  eq(vOk.kind, "stock", "report carries kind");
  eq(vOk.errors.length, 0, "valid series has no errors");
  eq(vOk.coverage.firstDate, D[0], "coverage firstDate");
  eq(vOk.coverage.lastDate, D[9], "coverage lastDate");
  eq(vOk.coverage.count, 10, "coverage count");
  eq(vOk.coverage.inWindowCount, 10, "coverage inWindowCount");
  eq(vOk.coverage.headGapDays, 0, "coverage head gap 0");
  eq(vOk.coverage.tailGapDays, 0, "coverage tail gap 0");
  eq(vOk.coverage.complete, true, "coverage complete");
  ok(SR.validateBars(g0.map(function (b) { return { date: b.d, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; }), win).ok, "bars keyed by `date` instead of `d` are accepted");

  function codes(rep) { return rep.errors.map(function (e) { return e.code; }); }
  function reject(mutator, code, label, opts) {
    const b = goodBars();
    const mutated = mutator(b) || b;
    const rep = SR.validateBars(mutated, opts || win);
    ok(rep.ok === false, label + " -> ok=false");
    ok(codes(rep).indexOf(code) >= 0, label + " -> error code " + code + " (got " + codes(rep).join(",") + ")");
    return rep;
  }
  eq(reject(function (b) { const t = b[3]; b[3] = b[4]; b[4] = t; }, "not_ascending", "unsorted dates").status, "invalid", "unsorted dates status invalid");
  reject(function (b) { b[4].d = b[3].d; }, "duplicate_date", "duplicate date");
  reject(function (b) { b[2].h = 9.0; b[2].l = 9.5; }, "high_below_body", "h < l bar");
  reject(function (b) { b[2].h = b[2].c - 0.01; }, "high_below_body", "h below close");
  reject(function (b) { b[2].l = b[2].o + 0.01; }, "low_above_body", "l above open");
  reject(function (b) { b[5].c = NaN; }, "bad_number", "NaN close");
  reject(function (b) { b[5].o = 0; }, "bad_number", "zero open");
  reject(function (b) { b[5].l = -1; }, "bad_number", "negative low");
  reject(function (b) { b[5].h = "10.9"; }, "bad_number", "string high");
  reject(function (b) { b[5].c = Infinity; }, "bad_number", "infinite close");
  reject(function (b) { b[6].v = -1; }, "bad_volume", "negative volume");
  reject(function (b) { delete b[6].v; }, "bad_volume", "missing volume");
  reject(function (b) { b[7].d = "2099-02-30"; }, "bad_date", "impossible calendar date");
  reject(function (b) { b[7].d = "20990114"; }, "bad_date", "non-ISO date");
  reject(function (b) { b.unshift(bar("2099-01-02", 10, 10.2, 9.9, 10.1, 1000)); }, "out_of_window", "bar before window start");
  reject(function (b) { b.push(bar("2099-01-19", 11, 11.2, 10.9, 11.1, 1000)); }, "out_of_window", "bar after window end");
  eq(SR.validateBars("nope", win).status, "invalid", "non-array input is invalid");
  ok(codes(SR.validateBars("nope", win)).indexOf("not_array") >= 0, "non-array input -> not_array");
  eq(SR.validateBars([], win).status, "empty", "empty array -> status empty");
  eq(SR.validateBars([], win).ok, false, "empty array -> ok=false");
  eq(SR.validateBars(goodBars(), { symbol: "000001", start: D[0], end: D[9] }).status, "invalid", "bare symbol in validateBars is invalid");

  // 预热段：窗口起点之前的 K 线只有在 warmupStart 声明后才被接受
  const withWarm = [bar("2099-01-02", 10, 10.2, 9.9, 10.1, 1000)].concat(goodBars());
  const vWarm = SR.validateBars(withWarm, { symbol: SYN_SWING, start: D[0], end: D[9], warmupStart: "2098-12-20" });
  eq(vWarm.ok, true, "warm-up bar accepted when warmupStart covers it");
  eq(vWarm.coverage.warmupCount, 1, "coverage warmupCount 1");
  eq(vWarm.coverage.inWindowCount, 10, "coverage inWindowCount excludes warm-up");
  eq(vWarm.coverage.firstInWindowDate, D[0], "coverage firstInWindowDate");

  // 截断：窗口 D0..D39，但数据从 D15(2099-01-26) 才开始 -> 头部缺 21 个自然日 > 容忍 12 天
  const full40 = SYN_SWING_BARS;
  const vHead = SR.validateBars(full40.slice(15), { symbol: SYN_SWING, start: D[0], end: D[39] });
  eq(vHead.ok, false, "truncated head rejected");
  eq(vHead.status, "truncated", "truncated head status");
  ok(codes(vHead).indexOf("truncated_head") >= 0, "truncated head error code");
  eq(vHead.coverage.firstDate, D[15], "truncated head reports the real first date");
  eq(vHead.coverage.headGapDays, 21, "truncated head gap 21 calendar days");
  eq(vHead.coverage.count, 25, "truncated head reports the real bar count");
  eq(vHead.coverage.complete, false, "truncated head coverage incomplete");
  // 数据到 D24(2099-02-06) 就没了 -> 尾部缺 21 个自然日
  const vTail = SR.validateBars(full40.slice(0, 25), { symbol: SYN_SWING, start: D[0], end: D[39] });
  eq(vTail.status, "truncated", "truncated tail status");
  ok(codes(vTail).indexOf("truncated_tail") >= 0, "truncated tail error code");
  eq(vTail.coverage.lastDate, D[24], "truncated tail reports the real last date");
  eq(vTail.coverage.tailGapDays, 21, "truncated tail gap 21 calendar days");
  // 头部只缺 7 个自然日（长假量级）-> 放行，但如实报告缺口
  const vHoliday = SR.validateBars(full40.slice(5), { symbol: SYN_SWING, start: D[0], end: D[39] });
  eq(vHoliday.ok, true, "7-day head gap is within tolerance");
  eq(vHoliday.coverage.headGapDays, 7, "7-day head gap is still reported");
  eq(SR.validateBars(full40.slice(5), { symbol: SYN_SWING, start: D[0], end: D[39], maxEdgeGapDays: 3 }).status, "truncated", "caller can tighten the edge tolerance");

  // 跳变体检：个股单日 ±35% 以外、指数 ±12% 以外 -> suspect
  function jumpSeries(mult) {
    const b = goodBars();
    const base = b[4].c;
    for (let k = 5; k < 10; k++) {
      const c = base * mult;
      b[k] = bar(D[k], c, c + 0.2, c - 0.2, c, 1000);
    }
    return b;
  }
  const vJump = SR.validateBars(jumpSeries(1.4), win);
  eq(vJump.ok, false, "40% one-day jump on a stock is rejected");
  eq(vJump.status, "suspect", "40% jump status suspect");
  eq(vJump.suspects.length, 1, "exactly one suspect day");
  eq(vJump.suspects[0].date, D[5], "suspect day date");
  eq(vJump.suspects[0].changePct, 40, "suspect day change 40%");
  eq(vJump.suspects[0].limitPct, 35, "stock jump threshold 35%");
  eq(SR.validateBars(jumpSeries(1.4), Object.assign({ relistingDates: [D[5]] }, win)).ok, true, "caller-marked relisting day is exempt");
  eq(SR.validateBars(jumpSeries(1.3), win).ok, true, "30% move on a stock is inside the 35% threshold");
  eq(SR.validateBars(jumpSeries(0.6), win).status, "suspect", "-40% one-day move is suspect too");
  const idxWin = { symbol: SYN_INDEX, start: D[0], end: D[9] };
  eq(SR.validateBars(jumpSeries(1.13), idxWin).status, "suspect", "13% one-day move on an index is suspect");
  eq(SR.validateBars(jumpSeries(1.13), idxWin).suspects[0].limitPct, 12, "index jump threshold 12%");
  eq(SR.validateBars(jumpSeries(1.11), idxWin).ok, true, "11% move on an index is inside the 12% threshold");
  deepEq(SR.JUMP_LIMIT_PCT, { index: 12, stock: 35 }, "JUMP_LIMIT_PCT constants");

  // =========================================================================
  // 4. 指标：回撤 / 日收益 / 最差单日 / 水下天数 / 滚动统计
  // =========================================================================
  function curveOf(values) { return values.map(function (v, k) { return { date: D[k], value: v }; }); }
  const c1 = curveOf([100, 120, 90, 96, 80, 110, 121, 130]);
  const dd1 = SR.maxDrawdown(c1);
  eq(dd1.depthPct, 33.3333, "max drawdown depth (120 -> 80) = 33.3333%");
  eq(dd1.peakDate, D[1], "drawdown peak date");
  eq(dd1.peakValue, 120, "drawdown peak value");
  eq(dd1.troughDate, D[4], "drawdown trough date");
  eq(dd1.troughValue, 80, "drawdown trough value");
  eq(dd1.recoveryDate, D[6], "drawdown recovery date (first close >= 120)");
  eq(dd1.declineBars, 3, "peak -> trough took 3 bars");
  eq(dd1.recoveryBars, 2, "trough -> recovery took 2 bars");
  eq(SR.maxDrawdown(curveOf([100, 120, 90, 96, 80, 110])).recoveryDate, null, "unrecovered drawdown -> recoveryDate null");
  const ddPlateau = SR.maxDrawdown(curveOf([100, 100, 100, 90, 95]));
  eq(ddPlateau.peakDate, D[2], "plateau peak date = last day at the high");
  eq(ddPlateau.troughDate, D[3], "plateau trough date");
  eq(ddPlateau.depthPct, 10, "plateau depth 10%");
  const ddNone = SR.maxDrawdown(curveOf([1, 2, 3]));
  eq(ddNone.depthPct, 0, "monotonic curve has 0 drawdown");
  eq(ddNone.peakDate, null, "no drawdown -> peakDate null");
  eq(ddNone.troughDate, null, "no drawdown -> troughDate null");
  const ddTwin = SR.maxDrawdown(curveOf([100, 90, 100, 90]));
  eq(ddTwin.peakDate, D[0], "equal-depth drawdowns -> the first one is reported");
  eq(ddTwin.troughDate, D[1], "equal-depth drawdowns -> first trough");
  eq(ddTwin.recoveryDate, D[2], "equal-depth drawdowns -> first recovery");
  eq(SR.maxDrawdown([]), null, "empty curve -> null");
  throws(function () { SR.maxDrawdown([{ date: D[0], value: NaN }]); }, "NaN in curve throws");
  eq(SR.maxDrawdown(c1.map(function (p) { return { date: p.date, totalCents: p.value }; }), "totalCents").depthPct, 33.3333, "maxDrawdown accepts a value key");

  deepEq(SR.dailyReturns(c1), [
    { date: D[1], retPct: 20 },
    { date: D[2], retPct: -25 },
    { date: D[3], retPct: 6.6667 },
    { date: D[4], retPct: -16.6667 },
    { date: D[5], retPct: 37.5 },
    { date: D[6], retPct: 10 },
    { date: D[7], retPct: 7.438 }
  ], "daily return series");
  deepEq(SR.worstDay(c1), { date: D[2], retPct: -25 }, "worst day");
  eq(SR.worstDay(curveOf([5])), null, "single-point curve has no worst day");
  const uw = SR.daysUnderWater(c1);
  eq(uw.days, 4, "4 days below the running high (90, 96, 80, 110)");
  eq(uw.longestStreak, 4, "longest under-water streak 4");
  eq(uw.longestStreakStart, D[2], "under-water streak start");
  eq(uw.longestStreakEnd, D[5], "under-water streak end");
  eq(uw.endsUnderWater, false, "curve ends at a new high");
  eq(SR.daysUnderWater(curveOf([100, 90, 95])).endsUnderWater, true, "curve ending below the high is flagged");

  // 滚动窗口 2：[100,110,99] -> 区间 -1%，日收益 +10%/-10% 样本标准差 = sqrt(0.02) = 14.1421%，窗口内回撤 10%
  const roll = SR.rollingStats(curveOf([100, 110, 99, 108.9]), 2);
  eq(roll.length, 2, "rolling stats rows = n - window");
  deepEq(roll[0], { date: D[2], returnPct: -1, volatilityPct: 14.1421, maxDrawdownPct: 10 }, "rolling stats row 1");
  deepEq(roll[1], { date: D[3], returnPct: -1, volatilityPct: 14.1421, maxDrawdownPct: 10 }, "rolling stats row 2");
  deepEq(SR.rollingStats(curveOf([100, 110, 99, 108.9, 50]), 2).slice(0, 2), roll, "rolling stats rows do not change when later points are appended (no look-ahead)");
  const sum1 = SR.summarizeCurve(c1);
  eq(sum1.startValue, 100, "summary start");
  eq(sum1.endValue, 130, "summary end");
  eq(sum1.returnPct, 30, "summary return 30%");
  eq(sum1.maxDrawdown.depthPct, 33.3333, "summary embeds max drawdown");
  eq(sum1.worstDay.date, D[2], "summary embeds worst day");
  eq(sum1.underWater.days, 4, "summary embeds under-water days");

  // =========================================================================
  // 5. 小零件：危机触发 / 一字板 / 波段入场信号 / 费用
  // =========================================================================
  function idxBars(closes) { return closes.map(function (c, k) { return bar(D[k], c, c + 1, c - 1, c, 1); }); }
  const t1 = SR.detectCrisisTriggers(idxBars([1000, 972, 972]));
  eq(t1.length, 1, "exactly -2.8% in one day triggers once");
  eq(t1[0].date, D[1], "one-day trigger date");
  deepEq(t1[0].reasons, ["DAY_DROP"], "one-day trigger reason");
  eq(t1[0].dayChangePct, -2.8, "one-day trigger change");
  eq(SR.detectCrisisTriggers(idxBars([1000, 972.1, 972.1])).length, 0, "-2.79% does not trigger");
  // 连跌 5 天每天 -1.5%：1000 -> 927.22，5 日累计 -7.278% <= -7%，但没有单日 >= 2.8%
  const t5 = SR.detectCrisisTriggers(idxBars([1000, 985, 970.23, 955.68, 941.34, 927.22, 927.22]));
  eq(t5.length, 1, "5-day cumulative drop triggers once");
  eq(t5[0].date, D[5], "5-day trigger date");
  deepEq(t5[0].reasons, ["CUM_DROP"], "5-day trigger reason");
  eq(t5[0].cumChangePct, -7.278, "5-day cumulative change");
  eq(SR.detectCrisisTriggers(idxBars([1000, 985, 970.23, 955.68, 941.34, 927.22, 927.22]), { cumDropPct: 8 }).length, 0, "5-day threshold is a parameter");
  eq(SR.detectCrisisTriggers(idxBars([1000, 960, 950]), { dayDropPct: 5 }).length, 0, "1-day threshold is a parameter");

  eq(SR.limitLockState(bar(D[1], 9, 9, 9, 9, 10), 10, 10), "LIMIT_DOWN_LOCKED", "one-price bar at -10% is a locked limit-down");
  eq(SR.limitLockState(bar(D[1], 11, 11, 11, 11, 10), 10, 10), "LIMIT_UP_LOCKED", "one-price bar at +10% is a locked limit-up");
  eq(SR.limitLockState(bar(D[1], 9.5, 9.5, 9.5, 9.5, 10), 10, 10), "NONE", "one-price bar at -5% on a 10% board is not a limit lock");
  eq(SR.limitLockState(bar(D[1], 9.5, 9.5, 9.5, 9.5, 10), 10, 5), "LIMIT_DOWN_LOCKED", "one-price bar at -5% on a 5% board is locked");
  eq(SR.limitLockState(bar(D[1], 9.3, 9.4, 9, 9, 10), 10, 10), "NONE", "limit-down close with an intraday range is not a one-price lock");
  eq(SR.limitLockState(bar(D[1], 7.53, 7.53, 7.53, 7.53, 10), 8.37, 10), "LIMIT_DOWN_LOCKED", "8.37 -> 7.53 one-price is locked (rounding tolerance)");

  // 入场信号（默认 MA20 / 20 日箱体 / 回看 10 根 / 箱体下 35%）在合成波段标的上的手算：
  //   D22: MA20 = (17*10 + 9.6 + 9.5 + 10.2)/20 = 9.965，收 10.20 > 9.965；
  //        D21 收 9.50 <= MA20(D21) = (18*10 + 9.6 + 9.5)/20 = 9.955；收阳 10.20 > 开 9.60；
  //        前 20 根(D2..D21)箱体 高 10.10 / 低 9.40，下 35% 线 = 9.40 + 0.35*0.70 = 9.645；近 10 根最低 9.40 <= 9.645。
  const sig22 = SR.swingEntrySignal(SYN_SWING_BARS, 22);
  eq(sig22.signal, true, "entry signal fires on D22");
  eq(sig22.reason, "RECLAIM_MA_AFTER_PULLBACK", "entry signal reason");
  ok(Math.abs(sig22.ma - 9.965) < 1e-9, "entry signal MA20 = 9.965");
  ok(Math.abs(sig22.maPrev - 9.955) < 1e-9, "entry signal previous MA20 = 9.955");
  ok(Math.abs(sig22.boxHigh - 10.1) < 1e-9 && Math.abs(sig22.boxLow - 9.4) < 1e-9, "entry signal box 9.40~10.10");
  ok(Math.abs(sig22.pullbackThreshold - 9.645) < 1e-9, "entry signal lower-box line 9.645");
  eq(SR.swingEntrySignal(SYN_SWING_BARS, 21).signal, false, "no entry on D21 (close below MA20)");
  eq(SR.swingEntrySignal(SYN_SWING_BARS, 23).signal, false, "no entry on D23");
  eq(SR.swingEntrySignal(SYN_SWING_BARS, 19).reason, "INSUFFICIENT_BARS", "fewer than 21 bars -> no signal");
  deepEq(SR.swingEntrySignal(SYN_SWING_BARS.slice(0, 23), 22), sig22, "entry signal is identical when later bars are cut off (no look-ahead)");
  eq(SR.swingEntrySignal(SYN_SWING_BARS, 22, { lowerBoxFrac: 0 }).signal, true, "pullback touched the box low itself");
  // 反例：箱体低点 9.00 出现在 D5（早于近 10 根），下 35% 线 = 9.00 + 0.35*1.10 = 9.385；近 10 根最低 9.40 > 9.385 -> 不算回踩到下沿
  const noPullback = clone(SYN_SWING_BARS);
  noPullback[5].l = 9.0;
  eq(SR.swingEntrySignal(noPullback, 22).signal, false, "reclaim without a pullback into the lower box is not an entry");
  eq(SR.swingEntrySignal(noPullback, 22).reason, "NO_PULLBACK", "no-pullback rejection reason");
  eq(SR.swingEntrySignal(noPullback, 22, { lowerBoxFrac: 0.5 }).signal, true, "lower-box fraction is a parameter (0.5 -> line 9.55)");
  eq(SR.swingEntrySignal(SYN_SWING_BARS, 21).reason, "NO_RECLAIM", "close still below MA20 -> NO_RECLAIM");
  const downCandle = clone(SYN_SWING_BARS);
  downCandle[22].o = 10.25; // 收 10.20 < 开 10.25 -> 不是阳线
  eq(SR.swingEntrySignal(downCandle, 22).signal, false, "reclaim on a down candle is not an entry");
  eq(SR.swingEntrySignal(downCandle, 22).reason, "NOT_UP_CANDLE", "down-candle rejection reason");
  eq(SR.swingEntrySignal(downCandle, 22, { requireUpCandle: false }).signal, true, "up-candle requirement is a parameter");

  // 费用：通过 LanShuLedger.calcAshareFeesCents 计算；卖出印花税按成交日取 0.1%（2023-08-28 前）或 0.05%
  const feeBuy = SR.calcFeesCents({ symbol: SYN_SWING, side: "BUY", grossCents: 1500000, date: D[23] });
  eq(feeBuy.feeCents, 500, "buy 15,000 yuan on SZ: commission 3.75 -> 5 yuan minimum, no stamp duty");
  eq(feeBuy.source, "LanShuLedger", "fees come from LanShuLedger");
  const feeSell = SR.calcFeesCents({ symbol: SYN_SWING, side: "SELL", grossCents: 1050000, date: D[26] });
  eq(feeSell.feeCents, 1025, "sell 10,500 yuan on SZ in 2099: 5 yuan commission + 5.25 yuan stamp duty (0.05%)");
  eq(SR.calcFeesCents({ symbol: "sz000651", side: "SELL", grossCents: 10000000, date: "2015-07-08" }).feeCents, 2500 + 10000, "2015 sell 100,000 yuan on SZ: 25 commission + 100 stamp duty (0.1%)");
  eq(SR.calcFeesCents({ symbol: "sz000651", side: "SELL", grossCents: 10000000, date: "2023-08-25" }).feeCents, 2500 + 10000, "2023-08-25 still 0.1% stamp duty");
  eq(SR.calcFeesCents({ symbol: "sz000651", side: "SELL", grossCents: 10000000, date: "2023-08-28" }).feeCents, 2500 + 5000, "2023-08-28 onwards 0.05% stamp duty");
  eq(SR.calcFeesCents({ symbol: "sh600900", side: "BUY", grossCents: 10000000, date: "2024-02-05" }).feeCents, 2500 + 100, "SH buy 100,000 yuan: 25 commission + 1 yuan transfer fee");
  eq(SR.calcFeesCents({ symbol: "sz000651", side: "SELL", grossCents: 10000000, date: "2015-07-08", fees: { stampDutyRate: 0.0005 } }).feeCents, 2500 + 5000, "caller can override the stamp duty rate");
  eq(SR.calcFeesCents({ symbol: "sz000651", side: "SELL", grossCents: 10000000, date: "2015-07-08", fees: false }).feeCents, 0, "fees:false -> zero fees");
  eq(SR.calcFeesCents({ symbol: "sz000651", side: "SELL", grossCents: 10000000, date: "2015-07-08", fees: false }).source, "disabled", "fees:false -> source disabled");
  eq(feeSell.feeCents, Ledger.calcAshareFeesCents({ code: "009998", side: "SELL", priceCents: 700, shares: 1500 }).totalFeeCents, "engine fee equals a direct ledger call");

  // =========================================================================
  // 6. needs_data：没有 K 线就明确说缺什么，绝不合成
  // =========================================================================
  const nd = SR.replayDualPod({
    scenarioId: "2015_deleverage",
    bars: {},
    config: { initialCapitalCents: 51000000, swing: { symbols: ["sz000651"], budgetCents: 7000000, riskPerTradeCents: 100000 }, value: { symbols: ["sh600900"], budgetCents: 12000000 } }
  });
  eq(nd.status, "needs_data", "no bars -> needs_data");
  eq(nd.ok, false, "needs_data is not ok");
  deepEq(nd.missing.map(function (m) { return m.symbol; }), ["sh000001", "sh000300", "sz000651", "sh600900"], "needs_data lists every missing symbol");
  nd.missing.forEach(function (m) {
    eq(m.start, "2015-06-01", "needs_data " + m.symbol + " start");
    eq(m.end, "2016-02-29", "needs_data " + m.symbol + " end");
    eq(m.period, "day", "needs_data " + m.symbol + " period");
  });
  deepEq(nd.missing.map(function (m) { return m.adj; }), ["none", "none", "qfq", "qfq"], "needs_data adj per symbol");
  deepEq(nd.required, nd.missing, "with no bars at all, required == missing");
  ok(nd.equityCurve === undefined && nd.trades === undefined && nd.drawdown === undefined && nd.comparison === undefined, "needs_data carries no equity curve, trades, drawdown or comparison");
  ok(typeof nd.message === "string" && nd.message.indexOf("4") >= 0 && /不会用模拟数据/.test(nd.message), "needs_data message says how many symbols are missing and that nothing is synthesised");
  eq(nd.scenario.id, "2015_deleverage", "needs_data echoes the scenario");
  const ndNoBars = SR.replayDualPod({ scenarioId: "2020_covid_open", config: { initialCapitalCents: 51000000 } });
  eq(ndNoBars.status, "needs_data", "bars omitted entirely -> needs_data");
  deepEq(ndNoBars.missing.map(function (m) { return [m.symbol, m.start, m.end]; }), [["sh000001", "2020-01-02", "2020-04-30"], ["sh000300", "2020-01-02", "2020-04-30"]], "needs_data for 2020 window lists both benchmarks with exact dates");
  const ndPartial = SR.replayDualPod({ scenario: SYN_SCENARIO, bars: { sh000001: SYN_BENCH_CALM, sz009998: [] }, config: swingConfig() });
  eq(ndPartial.status, "needs_data", "an empty bar array still counts as missing");
  deepEq(ndPartial.missing.map(function (m) { return m.symbol; }), [SYN_SWING], "only the symbol without bars is listed as missing");
  eq(ndPartial.required.length, 2, "required still lists everything");

  // =========================================================================
  // 7. 只有现金：默认 0 利率；给了年化才计息
  // =========================================================================
  const cashFlat = mustOk(replay({ sh000001: SYN_BENCH_CALM }, { initialCapitalCents: 51000000, floorCents: 50000000 }), "cash-only");
  eq(cashFlat.equityCurve.length, 40, "cash-only curve has 40 rows");
  ok(cashFlat.equityCurve.every(function (x) { return x.totalCents === 51000000 && x.cashCents === 51000000 && x.swingCents === 0 && x.valueCents === 0 && x.stockCents === 0; }), "default yield is 0: cash stays exactly flat");
  eq(cashFlat.trades.length, 0, "cash-only has no trades");
  eq(cashFlat.drawdown.total.depthPct, 0, "cash-only drawdown 0");
  eq(cashFlat.config.cashAnnualYieldPct, 0, "resolved config shows the 0% default");
  // 365,000 元、年化 3.65%：每自然日 1 bp。逐日四舍五入到分并滚入本金：
  //   D1 +3650 -> 36,503,650；D2 +3650(3650.365) -> 36,507,300；D3 +3651(3650.73) -> 36,510,951；
  //   D4 +3651(3651.0951) -> 36,514,602；D5 跨周末 3 天 +10954(10954.3806) -> 36,525,556
  const cashYield = mustOk(replay({ sh000001: SYN_BENCH_CALM }, { initialCapitalCents: 36500000, cashAnnualYieldPct: 3.65 }), "cash-yield");
  deepEq(cashYield.equityCurve.slice(0, 6).map(function (x) { return x.totalCents; }), [36500000, 36503650, 36507300, 36510951, 36514602, 36525556], "interest accrues per calendar day, weekend counted as 3 days");
  eq(cashYield.pods.cash.interestCents, cashYield.equityCurve[39].totalCents - 36500000, "cash interest total is reported");
  eq(cashYield.floor.checked, false, "no floor supplied -> floor not checked");
  eq(cashYield.floor.breached, null, "no floor supplied -> breached is null, not false");

  // =========================================================================
  // 8. 波段舱：次日开盘成交 / T+1 / -6.5% 止损 / 一字跌停卖不出顺延
  // =========================================================================
  const sw = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, swingConfig()), "swing");
  const swDec = sw.decisions.map(function (d) { return [d.date, d.pod, d.symbol, d.action, d.reason]; });
  deepEq(swDec, [
    [D[22], "SWING", SYN_SWING, "ENTRY", "RECLAIM_MA_AFTER_PULLBACK"],
    [D[23], "SWING", SYN_SWING, "EXIT", "STOP_LOSS"]
  ], "swing decisions: entry on D22 close, stop-loss exit on D23 close");
  eq(sw.trades.length, 2, "swing fixture produces exactly one round trip");
  const buy = sw.trades[0];
  const sell = sw.trades[1];
  // 买入：信号 D22 收盘 -> D23 开盘 10.00 成交。仓位 = 风险预算 1,000 元 / (10.00 * 6.5%) = 1538 股 -> 取整手 1500 股
  eq(buy.side, "BUY", "first trade is a buy");
  eq(buy.pod, "SWING", "buy belongs to SWING pod");
  eq(buy.signalDate, D[22], "buy signal date D22");
  eq(buy.date, D[23], "buy fills on D23 (next day), not on the signal bar");
  eq(buy.price, 10, "buy fills at D23 open 10.00, not D22 close 10.20");
  eq(buy.shares, 1500, "risk-sized position: 1000 yuan / 0.65 yuan = 1538 -> 1500 shares");
  eq(buy.shares % 100, 0, "buy is in 100-share lots");
  eq(buy.grossCents, 1500000, "buy gross 15,000 yuan");
  eq(buy.feeCents, 500, "buy fee 5 yuan minimum commission");
  eq(buy.netCents, -1500500, "buy cash flow -15,005 yuan");
  eq(buy.reason, "RECLAIM_MA_AFTER_PULLBACK", "buy reason");
  ok(typeof buy.reasonText === "string" && buy.reasonText.length > 8, "buy has a Chinese reason text");
  // 卖出：D23 收 9.30 <= 10.00*(1-6.5%) = 9.35 -> 止损信号；D23 当天买的不能卖（T+1），D24/D25 一字跌停卖不出，D26 开盘 7.00 成交
  eq(sell.side, "SELL", "second trade is a sell");
  eq(sell.signalDate, D[23], "sell signal date D23 (same day as the buy fill)");
  ok(sell.date > buy.date, "T+1: shares bought on D23 are not sold on D23");
  eq(sell.date, D[26], "sell is deferred past two locked limit-down days to D26");
  eq(sell.price, 7, "sell fills at D26 open 7.00");
  eq(sell.shares, 1500, "sell closes the whole position");
  eq(sell.grossCents, 1050000, "sell gross 10,500 yuan");
  eq(sell.feeCents, 1025, "sell fee = 5 yuan commission + 5.25 yuan stamp duty");
  eq(sell.netCents, 1048975, "sell cash flow +10,489.75 yuan");
  eq(sell.reason, "STOP_LOSS", "sell reason");
  eq(sell.stuckLimitDownDays, 2, "sell was stuck for 2 limit-down days");
  eq(sell.pnlCents, -451525, "round-trip P&L = 1,048,975 - 1,500,500 = -4,515.25 yuan");
  eq(sw.stuck.limitDownDays, 2, "stuck limit-down day count = 2");
  eq(sw.stuck.suspendedDays, 0, "no suspended days");
  deepEq(sw.events.map(function (e) { return [e.date, e.type, e.symbol]; }), [
    [D[24], "SELL_STUCK_LIMIT_DOWN", SYN_SWING],
    [D[25], "SELL_STUCK_LIMIT_DOWN", SYN_SWING]
  ], "stuck days are logged as events on D24 and D25");
  // 净值：现金底仓 44 万不动；波段舱 7 万
  eq(row(sw, 22).totalCents, 51000000, "D22 total unchanged (signal only, no fill yet)");
  eq(row(sw, 23).totalCents, 50894500, "D23 total = 510,000 - 15,005 + 1500*9.30");
  eq(row(sw, 23).swingCents, 6894500, "D23 swing pod = 54,995 cash + 13,950 stock");
  eq(row(sw, 23).stockCents, 1395000, "D23 stock exposure 13,950 yuan");
  eq(row(sw, 24).totalCents, 50755000, "D24 total marks the locked position at 8.37");
  eq(row(sw, 25).totalCents, 50629000, "D25 total marks the locked position at 7.53");
  eq(row(sw, 26).totalCents, 50548475, "D26 total after the sell");
  eq(row(sw, 39).totalCents, 50548475, "flat after the exit (no re-entry below MA20)");
  ok(sw.equityCurve.every(function (x) { return x.cashCents === 44000000 && x.valueCents === 0; }), "cash sleeve 440,000 untouched; value pod absent");
  ok(sw.equityCurve.every(function (x) { return x.totalCents === x.cashCents + x.swingCents + x.valueCents; }), "total = cash + swing + value on every day");
  // 回撤：高点 510,000（最后一天在高点是 D22）-> 低点 505,484.75（D26），深度 4515.25/510000 = 0.8853%
  eq(sw.drawdown.total.depthPct, 0.8853, "combined max drawdown 0.8853%");
  eq(sw.drawdown.total.peakDate, D[22], "combined drawdown peak date D22");
  eq(sw.drawdown.total.troughDate, D[26], "combined drawdown trough date D26");
  eq(sw.drawdown.total.recoveryDate, null, "combined drawdown not recovered inside the window");
  eq(sw.drawdown.swing.depthPct, 6.4504, "swing pod drawdown 4515.25/70000 = 6.4504%");
  eq(sw.drawdown.value.depthPct, 0, "value pod drawdown 0 (not used)");
  eq(sw.drawdown.cash.depthPct, 0, "cash sleeve drawdown 0");
  deepEq(sw.stats.total.worstDay, { date: D[24], retPct: -0.2741 }, "worst day of the combined book is the first locked limit-down day (-139,500/50,894,500)");
  eq(sw.stats.total.underWater.days, 17, "17 days under water (D23..D39)");
  eq(sw.stats.total.returnPct, -0.8853, "window return -0.8853%");
  eq(sw.floor.checked, true, "floor checked");
  eq(sw.floor.floorCents, 50000000, "floor echoed");
  eq(sw.floor.breached, false, "500,000 floor not breached with a 1,000-yuan risk budget");
  eq(sw.floor.firstBreachDate, null, "no breach date");
  eq(sw.floor.minTotalCents, 50548475, "lowest close of the book");
  eq(sw.floor.minTotalDate, D[26], "date of the lowest close");
  eq(sw.floor.minHeadroomCents, 548475, "smallest headroom above the floor");
  eq(sw.pods.swing.roundTrips.length, 1, "one swing round trip recorded");
  deepEq([sw.pods.swing.roundTrips[0].entryDate, sw.pods.swing.roundTrips[0].exitDate, sw.pods.swing.roundTrips[0].pnlCents, sw.pods.swing.roundTrips[0].exitReason], [D[23], D[26], -451525, "STOP_LOSS"], "round trip summary");
  eq(sw.pods.swing.openPositions.length, 0, "no open swing position at the end");
  eq(sw.tradingDays, 40, "tradingDays");
  deepEq(sw.barCounts[SYN_SWING], { total: 40, inWindow: 40, warmup: 0, firstDate: D[0], lastDate: D[39] }, "bar counts are reported per symbol");
  deepEq(sw.dataSources, SYN_SOURCES, "dataSources echoed as given");
  eq(sw.scenario.custom, true, "custom scenario is labelled custom");
  eq(sw.benchmarkSymbol, SYN_INDEX, "benchmark symbol reported");

  // 8b. 保底线被击穿：把风险预算放大到 5,000 元/笔
  //   股数 = 5000/0.65 = 7692 -> 7600 股（76,000 元，未超 80,000 上限），买入佣金 19 元
  //   D23 总资产 = 510,000 - 76,019 + 7600*9.30(70,680) = 504,661 ；D24 = 510,000 - 76,019 + 7600*8.37(63,612) = 497,593 < 500,000
  const br = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, swingConfig({
    swing: { symbols: [SYN_SWING], budgetCents: 20000000, riskPerTradeCents: 500000, maxPositionCents: 8000000 }
  })), "floor-breach");
  eq(br.trades[0].shares, 7600, "bigger risk budget -> 7600 shares");
  eq(br.trades[0].feeCents, 1900, "buy commission 19 yuan");
  eq(row(br, 23).totalCents, 50466100, "D23 total 504,661 still above the floor");
  eq(row(br, 24).totalCents, 49759300, "D24 total 497,593 below the floor");
  eq(br.floor.breached, true, "floor breached");
  eq(br.floor.firstBreachDate, D[24], "first breach is the first locked limit-down day");
  // D26 卖出：7600*7.00 = 53,200；佣金 13.30 + 印花税 26.60 -> 净 53,160.10；总资产 = 510,000 - 76,019 + 53,160.10 = 487,141.10
  eq(br.floor.minTotalCents, 48714110, "lowest total 487,141.10");
  eq(br.floor.minHeadroomCents, -1285890, "worst shortfall below the floor");
  eq(br.floor.breachDays, 16, "16 closes below the floor (D24..D39)");
  eq(br.trades[1].netCents, 5316010, "sell net proceeds 53,160.10");

  // 8c. 单票上限生效：上限 12,000 元 -> 1200 股
  const cap = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, swingConfig({
    swing: { symbols: [SYN_SWING], budgetCents: 7000000, riskPerTradeCents: 100000, maxPositionCents: 1200000 }
  })), "position-cap");
  eq(cap.trades[0].shares, 1200, "per-position cap 12,000 yuan -> 1200 shares");
  // 8d. 舱内现金不够：预算只有 8,000 元 -> 最多 7 手（7000 + 5 元佣金 <= 8000）
  const poor = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, swingConfig({
    swing: { symbols: [SYN_SWING], budgetCents: 800000, riskPerTradeCents: 100000, maxPositionCents: 8000000 }
  })), "pod-cash-limit");
  eq(poor.trades[0].shares, 700, "pod cash 8,000 yuan -> 700 shares (fees included)");

  // 8e. 次日一字涨停买不进 -> 放弃这次入场
  const luBars = clone(SYN_SWING_BARS);
  luBars[23] = bar(D[23], 11.22, 11.22, 11.22, 11.22, 4000);
  const lu = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: luBars }, swingConfig()), "limit-up-cancel");
  eq(lu.trades.length, 0, "locked limit-up open -> no fill");
  ok(lu.events.some(function (e) { return e.date === D[23] && e.type === "ENTRY_CANCELLED_LIMIT_UP"; }), "limit-up cancellation is logged");
  eq(lu.decisions[0].action, "ENTRY", "the D22 decision itself is still recorded");
  // 8f. 次日开盘已在 0.98*MA20(=9.7657) 下方 -> 放弃
  const gapBars = clone(SYN_SWING_BARS);
  gapBars[23] = bar(D[23], 9.7, 9.8, 9.25, 9.3, 2000000);
  const gap = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: gapBars }, swingConfig()), "gap-cancel");
  eq(gap.trades.length, 0, "open below the stop line -> no fill");
  ok(gap.events.some(function (e) { return e.date === D[23] && e.type === "ENTRY_CANCELLED_GAP_BELOW_STOP"; }), "gap-below-stop cancellation is logged");
  // 8g. 停牌日（没有 K 线）卖不出：去掉 D24，D25 一字跌停（相对 D23 收盘 -19%），D26 才卖出
  const susBars = SYN_SWING_BARS.filter(function (b) { return b.d !== D[24]; });
  const sus = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: susBars }, swingConfig()), "suspended-exit");
  eq(sus.trades[1].date, D[26], "exit waits through the suspended day and the locked day");
  eq(sus.stuck.suspendedDays, 1, "one suspended stuck day");
  eq(sus.stuck.limitDownDays, 1, "one limit-down stuck day");
  eq(row(sus, 24).swingCents, row(sus, 23).swingCents, "suspended day is valued at the last close");
  // 8h. 破 0.98*MA20 离场（未到 -6.5%）：D23 收 9.70（-3%），MA20(D23) = (16*10+9.6+9.5+10.2+9.7)/20 = 9.95，线 = 9.751
  const maBars = clone(SYN_SWING_BARS);
  maBars[23] = bar(D[23], 10.0, 10.05, 9.65, 9.7, 2000000);
  maBars[24] = bar(D[24], 9.6, 9.7, 9.5, 9.6, 1000000);
  maBars[25] = bar(D[25], 9.6, 9.7, 9.5, 9.6, 1000000);
  maBars[26] = bar(D[26], 9.6, 9.7, 8.9, 9.0, 1000000);
  maBars[27] = bar(D[27], 9.0, 9.0, 7.3, 7.35, 1000000);
  const ma = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: maBars }, swingConfig()), "ma-floor-exit");
  eq(ma.decisions[1].reason, "BREAK_MA_FLOOR", "close below 0.98*MA20 exits even without -6.5%");
  eq(ma.decisions[1].date, D[23], "MA-floor exit decided on D23");
  eq(ma.trades[1].date, D[24], "MA-floor exit fills on D24 open");
  eq(ma.trades[1].price, 9.6, "MA-floor exit price 9.60");
  eq(ma.stuck.limitDownDays, 0, "no stuck days in the MA-floor variant");

  // =========================================================================
  // 9. 危机期间冻结波段新开仓
  // =========================================================================
  const fz = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D18, sz009998: SYN_SWING_BARS }, swingConfig()), "freeze");
  deepEq(fz.crisis.triggers.map(function (t) { return [t.date, t.reasons.join("+"), t.dayChangePct]; }), [[D[18], "DAY_DROP", -3]], "benchmark -3% on D18 is the only crisis trigger");
  eq(fz.trades.length, 0, "entry signal on D22 falls inside the 10-day freeze -> no trade");
  deepEq(fz.decisions.map(function (d) { return [d.date, d.action, d.reason]; }), [[D[22], "ENTRY_FROZEN", "CRISIS_FREEZE"]], "the frozen signal is logged, not silently dropped");
  eq(fz.crisis.frozenDays, 11, "freeze covers the trigger day plus 10 trading days (D18..D28)");
  ok(fz.equityCurve.every(function (x) { return x.totalCents === 51000000; }), "frozen run stays in cash");
  const fz3 = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D18, sz009998: SYN_SWING_BARS }, swingConfig({ crisis: { freezeDays: 3 } })), "freeze-3");
  eq(fz3.trades.length, 2, "freezeDays=3 ends on D21, so the D22 signal trades");
  eq(fz3.trades[0].date, D[23], "freezeDays=3: buy on D23");
  eq(fz3.crisis.frozenDays, 4, "freezeDays=3 -> D18..D21");
  eq(fz3.config.crisis.dayDropPct, 2.8, "partial crisis config keeps the 2.8% default");
  eq(fz3.config.crisis.freezeDays, 3, "resolved config echoes the override");

  // =========================================================================
  // 10. 价值舱三档金字塔：30/35/35、间隔 >= 5 个交易日、不设价格止损
  // =========================================================================
  const va = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D10, sh609999: SYN_VALUE_BARS }, valueConfig()), "value");
  eq(va.pods.value.armedDate, D[10], "value pod arms on the benchmark -3% day");
  deepEq(va.decisions.map(function (d) { return [d.date, d.action, d.tier, d.reason]; }), [
    [D[10], "TIER_BUY", 1, "TIER1_CRISIS_TRIGGER"],
    [D[15], "TIER_BUY", 2, "TIER2_PRICE_DROP"],
    [D[24], "TIER_BUY", 3, "TIER3_WEEKLY_STABILISE"]
  ], "pyramid decisions");
  eq(va.trades.length, 3, "three tier buys, no sells");
  ok(va.trades.every(function (t) { return t.side === "BUY" && t.pod === "VALUE_CRISIS"; }), "value pod never sells (no price stop)");
  // 第 1 档：预算 12 万 * 30% = 36,000；D11 开 18.50 -> 19 手 = 1900 股 = 35,150
  deepEq([va.trades[0].date, va.trades[0].price, va.trades[0].shares, va.trades[0].grossCents, va.trades[0].tier], [D[11], 18.5, 1900, 3515000, 1], "tier 1 fill");
  // 第 2 档：D12 收 17.00 已 <= 18.50*0.92 = 17.02，但距第 1 档不足 5 个交易日；D15 收 16.90 才下单，D16 开 16.80 成交
  //   累计目标 65% = 78,000，已用 35,150，剩 42,850 -> 25 手 = 2500 股 = 42,000
  deepEq([va.trades[1].signalDate, va.trades[1].date, va.trades[1].price, va.trades[1].shares, va.trades[1].grossCents, va.trades[1].tier], [D[15], D[16], 16.8, 2500, 4200000, 2], "tier 2 fill");
  // 第 3 档：第 2 档成交后的首个完整周（D20..D24）周收 16.00 > 上周收 15.40，周低 15.30 >= 上周低 15.20 -> D24 下单，D25 开 16.10 成交
  //   累计目标 100% = 120,000，已用 77,150，剩 42,850 -> 26 手 = 2600 股 = 41,860
  deepEq([va.trades[2].signalDate, va.trades[2].date, va.trades[2].price, va.trades[2].shares, va.trades[2].grossCents, va.trades[2].tier], [D[24], D[25], 16.1, 2600, 4186000, 3], "tier 3 fill");
  const fillIdx = va.trades.map(function (t) { return D.indexOf(t.date); });
  deepEq(fillIdx, [11, 16, 25], "tier fill days");
  ok(fillIdx[1] - fillIdx[0] >= 5 && fillIdx[2] - fillIdx[1] >= 5, "at least 5 trading days between tiers");
  eq(new Set(va.trades.map(function (t) { return t.date; })).size, 3, "never two tiers on the same day");
  const spent = va.trades.reduce(function (s, t) { return s + t.grossCents; }, 0);
  eq(spent, 11901000, "total deployed 119,010 of the 120,000 budget");
  ok(va.trades[0].grossCents <= 3600000 && va.trades[0].grossCents + va.trades[1].grossCents <= 7800000 && spent <= 12000000, "cumulative tier targets 30% / 65% / 100% are never exceeded");
  // 价值舱净值：D30 收 12.00 -> 7000*12 + 990 = 84,990；D39 收 17.20 -> 121,390
  eq(row(va, 10).valueCents, 12000000, "value pod still all cash on D10");
  eq(row(va, 11).valueCents, 11905000, "D11 value pod = 84,850 cash + 1900*18.00");
  eq(row(va, 16).valueCents, 11545000, "D16 value pod = 42,850 cash + 4400*16.50");
  eq(row(va, 25).valueCents, 11299000, "D25 value pod = 990 cash + 7000*16.00");
  eq(row(va, 30).valueCents, 8499000, "D30 value pod trough 84,990 (held, no stop)");
  eq(row(va, 39).valueCents, 12139000, "D39 value pod 121,390 after the rebound");
  eq(va.pods.value.openPositions[0].shares, 7000, "value pod still holds 7000 shares at the end");
  eq(va.drawdown.value.depthPct, 29.175, "value pod drawdown (120,000 -> 84,990) = 29.175%");
  eq(va.drawdown.value.peakDate, D[10], "value pod peak date D10");
  eq(va.drawdown.value.troughDate, D[30], "value pod trough date D30");
  eq(va.drawdown.value.recoveryDate, D[39], "value pod recovers on D39");
  eq(va.drawdown.total.depthPct, 6.8647, "combined drawdown 35,010/510,000 = 6.8647%");
  eq(va.drawdown.total.troughDate, D[30], "combined trough D30");
  eq(va.drawdown.swing.depthPct, 0, "swing pod unused");
  // 保底线：D25 总资产 502,990；D26 = 390,000 + 105,990 = 495,990 < 500,000
  eq(row(va, 25).totalCents, 50299000, "D25 total 502,990");
  eq(row(va, 26).totalCents, 49599000, "D26 total 495,990");
  eq(va.floor.breached, true, "pyramid without a stop breaches the 500,000 floor");
  eq(va.floor.firstBreachDate, D[26], "first breach date D26");
  eq(va.floor.breachDays, 9, "9 closes below the floor (D26..D34)");
  eq(va.floor.minTotalCents, 47499000, "lowest total 474,990");
  eq(va.floor.minTotalDate, D[30], "lowest total on D30");
  eq(va.stuck.limitDownDays, 0, "no stuck days in the value fixture");
  // 对比行：只波段 / 双舱 / 只现金
  deepEq(va.comparison.map(function (c) { return c.mode; }), ["swing_only", "dual_pod", "cash_only"], "comparison rows in fixed order");
  const cmp = {};
  va.comparison.forEach(function (c) { cmp[c.mode] = c; });
  eq(cmp.dual_pod.endCents, 51139000, "dual-pod end 511,390");
  eq(cmp.dual_pod.maxDrawdownPct, 6.8647, "dual-pod drawdown");
  eq(cmp.dual_pod.floorBreached, true, "dual-pod breached the floor");
  eq(cmp.dual_pod.floorBreachDate, D[26], "dual-pod breach date");
  eq(cmp.dual_pod.returnPct, 0.2725, "dual-pod return 1,390/510,000 = 0.2725%");
  eq(cmp.dual_pod.tradeCount, 3, "dual-pod trade count");
  eq(cmp.swing_only.endCents, 51000000, "swing-only end (no swing symbols -> all cash)");
  eq(cmp.swing_only.maxDrawdownPct, 0, "swing-only drawdown 0");
  eq(cmp.swing_only.floorBreached, false, "swing-only keeps the floor");
  eq(cmp.cash_only.endCents, 51000000, "cash-only end");
  eq(cmp.cash_only.tradeCount, 0, "cash-only has no trades");
  ok(va.comparison.every(function (c) { return typeof c.label === "string" && c.label.length > 0; }), "comparison rows carry Chinese labels");
  eq(cmp.dual_pod.endCents, va.equityCurve[39].totalCents, "dual-pod row equals the main result");

  // 10b. 第 2 档由“恐慌放量日”触发：D11~D14 守在 18.2 上方，D15 单日 -5.49% 且量 = 3 倍 10 日均量
  const pvBars = clone(SYN_VALUE_BARS);
  pvBars[11] = bar(D[11], 18.5, 18.6, 18.3, 18.4, 1000000);
  pvBars[12] = bar(D[12], 18.4, 18.5, 18.2, 18.3, 1000000);
  pvBars[13] = bar(D[13], 18.3, 18.4, 18.1, 18.2, 1000000);
  pvBars[14] = bar(D[14], 18.2, 18.3, 18.1, 18.2, 1000000);
  pvBars[15] = bar(D[15], 18.2, 18.2, 17.1, 17.2, 3000000);
  pvBars[16] = bar(D[16], 17.2, 17.3, 16.4, 16.5, 1000000);
  const pv = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D10, sh609999: pvBars }, valueConfig({ value: { symbols: [SYN_VALUE], budgetCents: 12000000, volumeLookback: 10 } })), "panic-volume");
  deepEq([pv.decisions[1].date, pv.decisions[1].tier, pv.decisions[1].reason], [D[15], 2, "TIER2_PANIC_VOLUME"], "tier 2 can be triggered by a panic-volume day (17.20 is still above 17.02)");
  eq(pv.trades[1].date, D[16], "panic-volume tier 2 fills next open");
  eq(pv.trades[1].price, 17.2, "panic-volume tier 2 price");
  const pvOff = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D10, sh609999: pvBars }, valueConfig()), "panic-volume-default-lookback");
  ok(pvOff.decisions[1].date > D[15], "with the default 20-bar volume lookback there is not enough history on D15, so no panic-volume trigger");

  // 10c. 价值标的 D11 停牌（没有 K 线）-> 第 1 档顺延到 D12 开盘 18.00：36,000 / 1,800 = 20 手
  const vsBars = SYN_VALUE_BARS.filter(function (b) { return b.d !== D[11]; });
  const vs = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D10, sh609999: vsBars }, valueConfig()), "value-suspended");
  deepEq([vs.trades[0].date, vs.trades[0].price, vs.trades[0].shares], [D[12], 18, 2000], "tier 1 deferred to the first tradable day");
  ok(vs.events.some(function (e) { return e.date === D[11] && e.type === "BUY_DEFERRED_SUSPENDED"; }), "deferral is logged");
  ok(D.indexOf(vs.trades[1].date) - D.indexOf(vs.trades[0].date) >= 5, "tier spacing counts from the actual fill day");

  // 10d. 一手都买不起：预算 5,000 元，第 1 档 1,500 元 < 一手 1,850 元 -> 记事件、不成交，额度滚到下一档
  const tiny = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D10, sh609999: SYN_VALUE_BARS }, valueConfig({ value: { symbols: [SYN_VALUE], budgetCents: 500000 } })), "value-tiny-budget");
  ok(tiny.events.some(function (e) { return e.date === D[11] && e.type === "TIER_NO_LOT"; }), "tier too small for one lot is logged");
  // 第 2 档累计目标 65% = 3,250 元，D16 开 16.80 -> 1 手 1,680；第 3 档累计 5,000 - 1,680 = 3,320，D25 开 16.10 -> 2 手 3,220
  deepEq(tiny.trades.map(function (t) { return [t.date, t.tier, t.shares]; }), [[D[16], 2, 100], [D[25], 3, 200]], "unspent tier budget rolls into the next tier");

  // =========================================================================
  // 11. 双舱同时运行：物理隔离（各舱曲线与单独运行完全一致）
  // =========================================================================
  const comboBars = { sh000001: SYN_BENCH_CRASH_D10, sz009998: SYN_SWING_BARS, sh609999: SYN_VALUE_BARS };
  function comboConfig() {
    return {
      initialCapitalCents: 51000000,
      floorCents: 50000000,
      swing: { symbols: [SYN_SWING], budgetCents: 7000000, riskPerTradeCents: 100000, maxPositionCents: 8000000 },
      value: { symbols: [SYN_VALUE], budgetCents: 12000000 }
    };
  }
  const combo = mustOk(replay(comboBars, comboConfig()), "combo");
  const onlySwing = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D10, sz009998: SYN_SWING_BARS }, swingConfig()), "combo-swing-part");
  const onlyValue = mustOk(replay({ sh000001: SYN_BENCH_CRASH_D10, sh609999: SYN_VALUE_BARS }, valueConfig({ fees: undefined })), "combo-value-part");
  deepEq(combo.equityCurve.map(function (x) { return x.swingCents; }), onlySwing.equityCurve.map(function (x) { return x.swingCents; }), "swing pod curve is identical with or without the value pod");
  deepEq(combo.equityCurve.map(function (x) { return x.valueCents; }), onlyValue.equityCurve.map(function (x) { return x.valueCents; }), "value pod curve is identical with or without the swing pod");
  ok(combo.equityCurve.every(function (x) { return x.cashCents === 32000000; }), "cash sleeve = 510,000 - 70,000 - 120,000 = 320,000");
  eq(combo.trades.filter(function (t) { return t.pod === "SWING"; }).length, 2, "combo: swing round trip present (D22 is outside the D10..D20 freeze)");
  eq(combo.trades.filter(function (t) { return t.pod === "VALUE_CRISIS"; }).length, 3, "combo: three value tiers present");
  ok(combo.trades.every(function (t, k) { return k === 0 || combo.trades[k - 1].date <= t.date; }), "trades are listed in date order");
  ok(combo.trades.every(function (t) { return t.signalDate < t.date; }), "every fill happens strictly after its signal day (no same-bar fill)");
  const cc = {};
  combo.comparison.forEach(function (c) { cc[c.mode] = c; });
  eq(cc.dual_pod.endCents, combo.equityCurve[39].totalCents, "combo dual-pod row = main curve end");
  eq(cc.swing_only.endCents, 51000000 - 451525, "combo swing-only row = cash + swing round-trip loss");
  eq(cc.cash_only.endCents, 51000000, "combo cash-only row");
  eq(cc.dual_pod.endCents - cc.swing_only.endCents, combo.equityCurve[39].valueCents - 12000000, "dual minus swing-only = value pod P&L");
  eq(combo.benchmarks.length, 1, "benchmark stats reported");
  eq(combo.benchmarks[0].symbol, SYN_INDEX, "benchmark stats symbol");
  eq(combo.benchmarks[0].maxDrawdown.depthPct, 3, "benchmark own drawdown from supplied bars: 3000 -> 2910 = 3%");
  eq(combo.benchmarks[0].returnPct, -1.0667, "benchmark own return (2968/3000 - 1)");

  // =========================================================================
  // 12. 零未来函数：改动 t 日之后的 K 线，t 日及之前的任何决策、成交、净值都不变
  // =========================================================================
  function mutateAfter(barsBySymbol, t) {
    const out = {};
    Object.keys(barsBySymbol).forEach(function (sym) {
      const mult = sym === SYN_INDEX ? 0.96 : 1.04;
      out[sym] = barsBySymbol[sym].map(function (b) {
        if (b.d <= D[t]) return clone(b);
        return bar(b.d, b.o * mult, b.h * mult, b.l * mult, b.c * mult, b.v * 2);
      });
    });
    return out;
  }
  function upTo(list, t) { return list.filter(function (x) { return x.date <= D[t]; }); }
  let lookaheadChecks = 0;
  let futureActuallyChanged = 0;
  for (let t = 3; t <= 38; t++) {
    const alt = replay(mutateAfter(comboBars, t), comboConfig());
    eq(alt.status, "ok", "look-ahead probe t=" + t + " still validates");
    deepEq(upTo(alt.decisions, t), upTo(combo.decisions, t), "decisions on/before D" + t + " unchanged when later bars change");
    deepEq(upTo(alt.trades, t), upTo(combo.trades, t), "fills on/before D" + t + " unchanged when later bars change");
    deepEq(upTo(alt.equityCurve, t), upTo(combo.equityCurve, t), "equity on/before D" + t + " unchanged when later bars change");
    deepEq(upTo(alt.events, t), upTo(combo.events, t), "events on/before D" + t + " unchanged when later bars change");
    deepEq(upTo(alt.crisis.triggers, t), upTo(combo.crisis.triggers, t), "crisis triggers on/before D" + t + " unchanged when later bars change");
    lookaheadChecks++;
    if (JSON.stringify(alt.equityCurve) !== JSON.stringify(combo.equityCurve) || JSON.stringify(alt.crisis) !== JSON.stringify(combo.crisis)) futureActuallyChanged++;
  }
  eq(lookaheadChecks, 36, "look-ahead probe ran for every cut day");
  ok(futureActuallyChanged >= 30, "the probe really changes the future (so the prefix equality is meaningful)");

  // =========================================================================
  // 13. 确定性 / 输入不被改写 / 与 bars 键顺序无关
  // =========================================================================
  const barsSnapshot = clone(comboBars);
  const cfgObj = comboConfig();
  const cfgSnapshot = clone(cfgObj);
  const runA = replay(comboBars, cfgObj);
  const runB = replay(comboBars, cfgObj);
  deepEq(runA, runB, "two runs with the same inputs are deep-equal");
  eq(JSON.stringify(runA), JSON.stringify(runB), "two runs serialise identically");
  deepEq(comboBars, barsSnapshot, "replay does not mutate the bars");
  deepEq(cfgObj, cfgSnapshot, "replay does not mutate the config");
  const reordered = { sh609999: SYN_VALUE_BARS, sz009998: SYN_SWING_BARS, sh000001: SYN_BENCH_CRASH_D10 };
  eq(JSON.stringify(replay(reordered, comboConfig())), JSON.stringify(runA), "result does not depend on the key order of the bars object");
  eq(JSON.stringify(replay(Object.assign({ sz009997: SYN_SWING_BARS }, comboBars), comboConfig()).equityCurve), JSON.stringify(runA.equityCurve), "unused extra symbols are ignored");

  // =========================================================================
  // 14. 坏数据 / 坏配置一律拒绝，不修补
  // =========================================================================
  const unsorted = clone(SYN_SWING_BARS);
  const tmp = unsorted[7]; unsorted[7] = unsorted[8]; unsorted[8] = tmp;
  const bad1 = replay({ sh000001: SYN_BENCH_CALM, sz009998: unsorted }, swingConfig());
  eq(bad1.status, "invalid_data", "unsorted bars reject the whole replay");
  eq(bad1.ok, false, "invalid_data is not ok");
  eq(bad1.validation[SYN_SWING].status, "invalid", "per-symbol validation report attached");
  eq(bad1.validation[SYN_INDEX].status, "ok", "the healthy symbol is reported as ok");
  ok(bad1.equityCurve === undefined && bad1.trades === undefined, "invalid_data carries no results");
  const saturday = clone(SYN_SWING_BARS);
  saturday.splice(5, 0, bar("2099-01-10", 10, 10.1, 9.9, 10, 1000000));
  const bad2 = replay({ sh000001: SYN_BENCH_CALM, sz009998: saturday }, swingConfig());
  eq(bad2.status, "invalid_data", "a stock bar on a day the benchmark did not trade is rejected");
  ok(bad2.validation[SYN_SWING].errors.some(function (e) { return e.code === "calendar_mismatch" && e.date === "2099-01-10"; }), "calendar mismatch is reported with its date");
  const jumpy = clone(SYN_SWING_BARS);
  for (let k = 30; k < 40; k++) { ["o", "h", "l", "c"].forEach(function (f) { jumpy[k][f] = jumpy[k][f] * 1.5; }); }
  const bad3 = replay({ sh000001: SYN_BENCH_CALM, sz009998: jumpy }, swingConfig());
  eq(bad3.status, "invalid_data", "a 50% one-day jump rejects the replay");
  eq(bad3.validation[SYN_SWING].status, "suspect", "jump is reported as suspect");
  const okRelist = replay({ sh000001: SYN_BENCH_CALM, sz009998: jumpy }, swingConfig({ relistingDates: { sz009998: [D[30]] } }));
  eq(okRelist.status, "ok", "the same series is accepted once the caller marks the relisting day");
  const longScenario = Object.assign({}, SYN_SCENARIO, { end: "2099-03-20" });
  const bad4 = replay({ sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, swingConfig(), longScenario);
  eq(bad4.status, "invalid_data", "bars that stop 21 days before the window end are rejected as truncated");
  eq(bad4.validation[SYN_INDEX].status, "truncated", "truncation reported on the benchmark");
  eq(bad4.validation[SYN_INDEX].coverage.lastDate, D[39], "truncation report shows the real last date");

  function badConfig(config, needle, label, scenarioArg) {
    const r = SR.replayDualPod(Object.assign({ bars: { sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS, sh609999: SYN_VALUE_BARS }, config: config }, scenarioArg || { scenario: SYN_SCENARIO }));
    eq(r.status, "invalid_config", label + " -> invalid_config");
    ok(r.errors.join("|").indexOf(needle) >= 0, label + " -> error mentions " + needle + " (got " + r.errors.join("|") + ")");
  }
  badConfig({ swing: { symbols: [SYN_SWING], budgetCents: 7000000, riskPerTradeCents: 100000 } }, "initialCapitalCents", "missing capital");
  badConfig({ initialCapitalCents: 51000000, swing: { symbols: [SYN_SWING], budgetCents: 7000000 } }, "riskPerTradeCents", "missing risk budget");
  badConfig({ initialCapitalCents: 51000000, swing: { symbols: [SYN_SWING], riskPerTradeCents: 100000 } }, "swing.budgetCents", "missing swing budget");
  badConfig({ initialCapitalCents: 51000000, value: { symbols: [SYN_VALUE] } }, "value.budgetCents", "missing value budget");
  badConfig({ initialCapitalCents: 10000000, swing: { symbols: [SYN_SWING], budgetCents: 7000000, riskPerTradeCents: 100000 }, value: { symbols: [SYN_VALUE], budgetCents: 12000000 } }, "超过", "budgets above capital");
  badConfig({ initialCapitalCents: 51000000, swing: { symbols: [SYN_VALUE], budgetCents: 7000000, riskPerTradeCents: 100000 }, value: { symbols: [SYN_VALUE], budgetCents: 12000000 } }, "串舱", "same symbol in both pods");
  badConfig({ initialCapitalCents: 51000000, swing: { symbols: ["sh000001"], budgetCents: 7000000, riskPerTradeCents: 100000 } }, "指数", "index used as a tradable symbol");
  badConfig({ initialCapitalCents: 51000000, swing: { symbols: ["009998"], budgetCents: 7000000, riskPerTradeCents: 100000 } }, "交易所前缀", "bare code in config");
  badConfig({ initialCapitalCents: 51000000, cashAnnualYieldPct: -1 }, "cashAnnualYieldPct", "negative yield");
  badConfig({ initialCapitalCents: 51000000, value: { symbols: [SYN_VALUE], budgetCents: 12000000, tierWeightsPct: [50, 50, 50] } }, "tierWeightsPct", "tier weights not summing to 100");
  badConfig({ initialCapitalCents: 51000000 }, "场景", "unknown scenario id", { scenarioId: "1987_black_monday" });
  badConfig({ initialCapitalCents: 51000000 }, "start", "custom scenario with bad dates", { scenario: { id: "X", title: "x", start: "2099-02-30", end: "2099-03-01", benchmarks: [SYN_INDEX] } });

  // =========================================================================
  // 15. 预热段：只喂指标，不产生净值行；没有预热就老实地没有信号
  // =========================================================================
  const lateScenario = Object.assign({}, SYN_SCENARIO, { id: "SYNTHETIC_FIXTURE_WARMUP", start: D[20] });
  const warm = mustOk(replay({ sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, swingConfig(), lateScenario), "warm-up");
  eq(warm.equityCurve.length, 20, "equity curve covers the window only (D20..D39)");
  eq(warm.equityCurve[0].date, D[20], "equity curve starts at the window start");
  deepEq(warm.barCounts[SYN_SWING], { total: 40, inWindow: 20, warmup: 20, firstDate: D[0], lastDate: D[39] }, "warm-up bars are counted separately");
  eq(warm.trades[0].date, D[23], "with warm-up bars MA20 exists from day 1, so the D22 signal still trades");
  eq(warm.trades.length, 2, "warm-up run reproduces the round trip");
  const cold = mustOk(replay({ sh000001: SYN_BENCH_CALM.slice(20), sz009998: SYN_SWING_BARS.slice(20) }, swingConfig(), lateScenario), "no-warm-up");
  eq(cold.trades.length, 0, "without warm-up bars there is no MA20 on D22 -> no signal, nothing invented");
  eq(cold.decisions.length, 0, "without warm-up bars no decisions");

  // =========================================================================
  // 16. 诚实标注：数据来源 / K 线数量 / caveats / 手续费口径
  // =========================================================================
  const caveatText = sw.caveats.join("\n");
  ok(Array.isArray(sw.caveats) && sw.caveats.length >= 6, "caveats listed");
  ok(/前复权/.test(caveatText), "caveat: qfq adjustment");
  ok(/幸存者偏差/.test(caveatText), "caveat: survivor bias of today's whitelist");
  ok(/机械规则/.test(caveatText), "caveat: mechanical rules are not discretionary execution");
  ok(/佣金/.test(caveatText) && /印花税/.test(caveatText), "caveat: fee basis");
  ok(/滑点/.test(caveatText), "caveat: no slippage");
  ok(/收盘/.test(caveatText) && /盘中/.test(caveatText), "caveat: floor checked on closes only");
  ok(/自定义窗口/.test(caveatText), "caveat: custom window is labelled");
  ok(!/稳赚|必涨|保证收益|暴富|无风险套利/.test(JSON.stringify(sw)), "no hype or promise wording anywhere in the result");
  ok(/手续费/.test(va.caveats.join("\n")) && /偏乐观/.test(va.caveats.join("\n")), "fees:false is called out as optimistic");
  eq(va.fees.enabled, false, "fees:false is reflected in the result");
  eq(sw.fees.enabled, true, "fees enabled by default when the ledger is present");
  eq(sw.fees.source, "LanShuLedger", "fee source reported");
  eq(sw.fees.totalFeeCents, 1525, "total fees = 5 + 10.25 yuan");
  const noSrc = SR.replayDualPod({ scenario: SYN_SCENARIO, bars: { sh000001: SYN_BENCH_CALM }, config: { initialCapitalCents: 51000000 } });
  deepEq(noSrc.dataSources, [], "missing dataSources -> empty list, nothing invented");
  ok(/未声明数据来源/.test(noSrc.caveats.join("\n")), "missing dataSources is called out");
  ok(!/未声明数据来源/.test(caveatText), "declared dataSources -> no such caveat");
  eq(sw.version, "4.1.0", "result carries the engine version");

  // 没有 LanShuLedger 的环境（纯浏览器沙箱）：不计费，并明确写进 caveats
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: "stress_replay_engine.js" });
  const SRbare = sandbox.GuanChaoStressReplay;
  ok(SRbare && SRbare.VERSION === "4.1.0", "engine loads in a bare VM context (no module, no require)");
  const bare = SRbare.replayDualPod({ scenario: SYN_SCENARIO, bars: { sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, config: swingConfig(), dataSources: SYN_SOURCES });
  eq(bare.status, "ok", "bare-context replay ok");
  eq(bare.fees.enabled, false, "no ledger -> fees not applied");
  eq(bare.fees.source, "unavailable", "no ledger -> source unavailable");
  eq(bare.trades[0].feeCents, 0, "no ledger -> zero fee on the buy");
  eq(bare.trades[1].pnlCents, -450000, "no ledger -> P&L is the raw 1500 * (7.00 - 10.00)");
  ok(/LanShuLedger/.test(bare.caveats.join("\n")) && /未计/.test(bare.caveats.join("\n")), "no ledger -> caveat says fees were not charged");
  const injected = SRbare.replayDualPod({ scenario: SYN_SCENARIO, bars: { sh000001: SYN_BENCH_CALM, sz009998: SYN_SWING_BARS }, config: swingConfig({ ledger: Ledger }), dataSources: SYN_SOURCES });
  eq(injected.trades[1].pnlCents, -451525, "a ledger passed through config.ledger is used");

  console.log("=== STRESS REPLAY ENGINE SUITE PASSED: " + passed + " assertions ===");
}

try {
  run();
} catch (e) {
  console.error(e);
  process.exit(1);
}
