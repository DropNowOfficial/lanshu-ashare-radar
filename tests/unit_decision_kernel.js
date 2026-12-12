#!/usr/bin/env node
"use strict";
/* 决策内核 · 价位的唯一拥有者。
 * 核心不变量：买卖点与止损只由「已收盘的日线 + 持仓 + 账户口径」决定，盘中的现价只决定「现在处在哪个区」。
 * 所以同一版本的日线下，无论轮询多少次、现价怎么跳，屏幕上任何位置读到的价位都是同一个数。
 * 样本：688008 的盘中行情串是 2026-12-10 14:24 的真实抓取（tests/fixtures）；历史日线是按真实昨收 145.90 反推的
 * 确定性合成序列（沙箱取不到真实历史 K 线），只用于验证「不变」这件事，不代表真实走势。 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/live_20261210.json"), "utf8"));
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const core = K.core;
const r2 = (v) => Math.round(v * 100) / 100;
// 确定性伪随机
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
// 交易日序列（跳过周末），以 endDate 结尾共 count 天
function tradingDays(endDate, count) {
  const out = [];
  let t = Date.parse(endDate + "T00:00:00Z");
  while (out.length < count) { const d = new Date(t); if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.unshift(d.toISOString().slice(0, 10)); t -= 86400000; }
  return out;
}
function synthBars(endDate, count, lastClose, seed) {
  const rnd = rng(seed), days = tradingDays(endDate, count), cl = [lastClose];
  for (let i = 1; i < count; i++) cl.unshift(r2(cl[0] / (1 + (rnd() - 0.48) * 0.05)));
  return days.map((d, i) => { const c = cl[i], pc = i ? cl[i - 1] : c, h = r2(Math.max(c, pc) * (1 + rnd() * 0.02)), l = r2(Math.min(c, pc) * (1 - rnd() * 0.02)); return { d, o: pc, h, l, c, v: 100000 + Math.floor(rnd() * 50000) }; });
}
const q = FIX.quotes.sh688008.split("~");
const REAL = { px: +q[3], prevClose: +q[4], open: +q[5], high: +q[33], low: +q[34] };
const BJ = (s) => Date.parse(s + "+08:00");
const T_MID = BJ("2026-12-10T14:24:00"), T_AFTER = BJ("2026-12-10T15:30:00"), T_NEXT = BJ("2026-12-11T09:40:00");
const hist = synthBars("2026-12-09", 120, REAL.prevClose, 688008);
const todayBar = (c, h, l) => ({ d: "2026-12-10", o: REAL.open, h, l, c, v: 250000 });

// ---- 1. 已收盘日线：盘中那根不算 ----
{
  const withToday = hist.concat([todayBar(REAL.px, REAL.high, REAL.low)]);
  ok(core.closedBars(withToday, T_MID).length === 120 && core.closedBars(withToday, T_MID).slice(-1)[0].d === "2026-12-09", "intraday: today's unfinished bar is excluded");
  ok(core.closedBars(withToday, T_AFTER).length === 121, "after 15:05 Beijing the bar counts as closed");
  ok(core.closedBars(withToday, T_NEXT).length === 121, "next morning yesterday's bar is closed");
  ok(core.closedBars(hist.concat([{ d: "2026-12-15", o: 1, h: 1, l: 1, c: 1, v: 1 }]), T_MID).length === 120, "bars dated in the future are never used");
  const shuffled = withToday.slice().reverse().concat([hist[5]]);
  const cb = core.closedBars(shuffled, T_MID);
  ok(cb.length === 120 && cb.every((b, i) => !i || b.d > cb[i - 1].d), "bars are sorted and de-duplicated by date");
  ok(core.closedBars(null, T_MID).length === 0 && core.closedBars([{ d: "x" }, null, { d: "2026-12-01", c: 0 }], T_MID).length === 0, "garbage rows dropped");
}
// ---- 2. 价位 = 已收盘日线的函数；与现价、与行情对象上带的任何均线字段无关 ----
const base = { code: "688008", name: "澜起科技", bars: hist, nowMs: T_MID, holding: null };
const d0 = core.decide(Object.assign({}, base, { quote: { px: REAL.px, pct: 1.12 } }));
{
  const closes = hist.map((b) => b.c);
  const ma20 = closes.slice(-20).reduce((a, b) => a + b, 0) / 20;
  let atr = 0;
  for (let i = hist.length - 14; i < hist.length; i++) atr += Math.max(hist[i].h - hist[i].l, Math.abs(hist[i].h - hist[i - 1].c), Math.abs(hist[i].l - hist[i - 1].c));
  atr /= 14;
  const R = Math.min(Math.max(2.2 * atr, 0.055 * ma20), 0.09 * ma20);
  ok(d0.status === "OK" && d0.levels && Math.abs(d0.levels.stop - r2(ma20 - R)) < 0.011, "stop = MA20 − clip(2.2·ATR14, 5.5%, 9%) on closed bars (got " + (d0.levels && d0.levels.stop) + ", want " + r2(ma20 - R) + ")");
  ok(Math.abs(d0.levels.ma20 - r2(ma20)) < 0.011 && d0.levels.lastClosedDate === "2026-12-09" && d0.barsVersion.indexOf("2026-12-09") === 0, "decision names the bar date it was computed from");
  ok(d0.levels.buyLow > d0.levels.stop && d0.levels.buyHigh > d0.levels.buyLow && d0.levels.trim1Low > d0.levels.buyHigh, "levels are ordered: stop < buy zone < first trim");
  ok(Object.isFrozen(d0) && Object.isFrozen(d0.levels), "decision and its levels are immutable");
  const poisoned = core.decide(Object.assign({}, base, { quote: { px: REAL.px, pct: 1.12, simMa20: 9999, simMa5: 1, ma50: 5, ma20: 77 } }));
  ok(JSON.stringify(poisoned.levels) === JSON.stringify(d0.levels), "stray MA fields on the quote object cannot move a level");
}
// ---- 3. 200 次轮询回放：现价在当天真实高低点之间跳，盘中那根 K 线也跟着变，价位一个数都不许动 ----
{
  const rnd = rng(20261210);
  const stops = new Set(), all = new Set(), zones = new Set();
  let px = REAL.open;
  for (let i = 0; i < 200; i++) {
    px = r2(Math.min(REAL.high, Math.max(REAL.low, px + (rnd() - 0.5) * 1.6)));
    // 一半的轮询带着盘中那根未收盘的 K 线（它的收盘价/高低点每次都不同），另一半不带
    const bars = i % 2 ? hist.concat([todayBar(px, Math.max(px, REAL.open), Math.min(px, REAL.open))]) : hist;
    const d = core.decide(Object.assign({}, base, { bars, quote: { px, pct: r2((px / REAL.prevClose - 1) * 100) } }));
    stops.add(d.levels.stop);
    all.add(JSON.stringify(d.levels));
    zones.add(d.zone);
    ok(d.px === px, "decision carries the live price it was asked about");
  }
  ok(stops.size === 1, "200 polls → exactly one stop value (got " + Array.from(stops).join(" / ") + ")");
  ok(all.size === 1, "200 polls → every level identical (got " + all.size + " variants)");
  ok(zones.size >= 1, "zone may change with price; levels may not");
}
// ---- 4. 日线只升不降：晚到的旧响应不能把价位改回去 ----
{
  const store = K.createStore();
  const seed = hist.slice(0, 100).slice(-60); // 旧快照：止于更早的日期
  const hydrated = hist; // 补全：到 12-09
  const seq = [["seed", seed], ["hydrate", hydrated], ["seed(late)", seed], ["partial", hist.slice(-30)], ["enrich", hist.concat([todayBar(REAL.px, REAL.high, REAL.low)])], ["seed(late)", seed], ["empty", []]];
  const seen = [];
  for (const [, bars] of seq) {
    store.offerBars("688008", bars, { nowMs: T_MID });
    const d = store.decide({ code: "688008", name: "澜起科技", quote: { px: REAL.px, pct: 1.12 }, nowMs: T_MID, holding: null });
    seen.push(d.levels ? d.levels.stop : null);
  }
  const distinct = Array.from(new Set(seen));
  ok(distinct.length === 2 && seen[0] !== seen[1] && seen.slice(1).every((v) => v === seen[1]), "one upgrade when real bars arrive, then never back (sequence " + seen.join(",") + ")");
  ok(store.barsVersion("688008", T_MID).indexOf("2026-12-09") === 0, "store keeps the newest closed date");
  ok(store.offerBars("688008", seed, { nowMs: T_MID }) === false && store.offerBars("688008", hist, { nowMs: T_MID }) === false, "older or identical offers are refused");
  const a = store.decide({ code: "688008", name: "澜起科技", quote: { px: 150, pct: 0 }, nowMs: T_MID, holding: null });
  const b = store.decide({ code: "688008", name: "澜起科技", quote: { px: 146, pct: 0 }, nowMs: T_MID, holding: null });
  ok(a.levels === b.levels, "same bars version → the very same levels object is handed to every reader");
  // 收盘后同一批数据：今天那根转正，版本前进一次
  const after = store.decide({ code: "688008", name: "澜起科技", quote: { px: REAL.px, pct: 1.12 }, nowMs: T_AFTER, holding: null });
  ok(after.barsVersion.indexOf("2026-12-09") === 0, "a bar captured mid-session is not trusted as a close, even once the clock passes 15:05");
  ok(store.offerBars("688008", hist.concat([todayBar(147.9, REAL.high, REAL.low)]), { nowMs: T_AFTER }) === true, "the settled bar fetched after the close replaces the mid-session copy");
  const settled = store.decide({ code: "688008", name: "澜起科技", quote: { px: 147.9, pct: 1.37 }, nowMs: T_AFTER, holding: null });
  ok(settled.barsVersion.indexOf("2026-12-10") === 0 && settled.levels.lastClosedDate === "2026-12-10" && settled.levels.lastClose === 147.9, "only then does the day's bar become part of the basis");
}
// ---- 5. 日线不够：不出数，绝不拿现价硬凑 ----
{
  const few = core.decide(Object.assign({}, base, { bars: hist.slice(-12), quote: { px: REAL.px, pct: 1 } }));
  ok(few.status === "UNVERIFIED" && few.levels === null && few.zone === "UNVERIFIED" && /21/.test(few.reason), "fewer than 21 closed bars → UNVERIFIED with no levels");
  ok(few.plan && few.plan.unverified === true && few.plan.hardStop === null && !("buyLow" in few.plan || "buyHigh" in few.plan || "addLots" in few.plan) && !few.plan.entryAllowed, "legacy plan view carries nulls, not numbers made from the price");
  const none = core.decide({ code: "688008", name: "澜起科技", bars: [], quote: { px: REAL.px }, nowMs: T_MID });
  ok(none.status === "UNVERIFIED" && none.levels === null, "no bars at all → UNVERIFIED");
  const noPx = core.decide(Object.assign({}, base, { quote: {} }));
  ok(noPx.status === "OK" && noPx.zone === "UNVERIFIED" && noPx.levels && noPx.px === null, "levels without a live price: levels shown, zone not judged");
}
// ---- 6. 持仓口径进入版本：成本或成交变了才会变，其余时候不变 ----
{
  const h = { code: "688008", shares: 400, availableShares: 400, cost: 150, lots: [{ type: "BUY", shares: 400, priceCents: 15000 }] };
  const a = core.decide(Object.assign({}, base, { holding: h, quote: { px: REAL.px } }));
  const b = core.decide(Object.assign({}, base, { holding: Object.assign({}, h), quote: { px: 151 } }));
  ok(a.levels.stop === b.levels.stop && a.id.split("@")[1] === b.id.split("@")[1], "same holding → same levels and same basis id");
  ok(a.levels.stop >= r2(150 * 0.93) - 0.011, "holder stop honours the 7%-below-cost bound");
  ok(a.plan.hardStop === a.levels.stop && a.plan.t1TrimLow === a.levels.trim1Low && (a.plan.entryAllowed ? a.plan.buyLow === a.levels.buyLow : !("buyLow" in a.plan)), "legacy plan view and levels are the same numbers");
}
// ---- 7. 标的类型 ----
{
  ok(core.instrumentKind("588200", "科创芯片ETF嘉实") === "ETF" && core.instrumentKind("512480", "") === "ETF" && core.instrumentKind("511990", "华宝添益") === "ETF" && core.instrumentKind("159915", "") === "ETF", "ETF codes recognised");
  ok(core.instrumentKind("688008", "澜起科技") === "STOCK" && core.instrumentKind("000034", "神州数码") === "STOCK" && core.instrumentKind("sh000001", "上证指数") === "INDEX", "stocks and indices recognised");
}
// ---- 8. 同构：没有 window / document 的环境里照样能算（Worker、长辈单文件都能跑） ----
{
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/swing_quant_engine.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/decision_kernel.js"), "utf8"), ctx);
  ctx.__in = JSON.stringify(Object.assign({}, base, { quote: { px: REAL.px, pct: 1.12 } }));
  const out = vm.runInContext("JSON.stringify(GuanChaoKernel.core.decide(JSON.parse(__in)).levels)", ctx);
  ok(out === JSON.stringify(d0.levels), "bare global scope produces the identical levels");
  const src = fs.readFileSync(path.join(__dirname, "../assets/decision_kernel.js"), "utf8");
  const coreSrc = src.slice(0, src.indexOf("/* ==== BROWSER ADAPTER ==== */"));
  ok(src.indexOf("/* ==== BROWSER ADAPTER ==== */") > 0 && !/\b(document|window|localStorage|fetch)\b/.test(coreSrc.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")), "core section touches no browser API");
}
// ---- 9. 仓库里存的是自己的副本：页面事后原地改写日线，不会改到价位 ----
{
  const store = K.createStore();
  const mine = hist.map((b) => Object.assign({}, b));
  store.offerBars("688008", mine, { nowMs: T_MID });
  const before = store.decide({ code: "688008", name: "澜起科技", quote: { px: REAL.px }, nowMs: T_MID, holding: null }).levels.stop;
  mine[mine.length - 1].c = 99.99; mine[mine.length - 1].l = 90; mine[mine.length - 3].h = 400;
  const after = store.decide({ code: "688008", name: "澜起科技", quote: { px: REAL.low }, nowMs: T_MID + 3000, holding: null }).levels.stop;
  ok(before === after, "mutating the page's bar objects after the offer does not move the stop");
}
// ---- 10. 浏览器适配层：页面只问内核要计划；页面手里的日线被旧数据覆盖也不影响 ----
{
  const page = { data: { stock_bars: { "688008": hist.map((b) => Object.assign({}, b)) } }, holdings: [], liveQuotes: {} };
  globalThis.LanShuApp = { getState: () => page, getSim: () => ({ stocks: [] }) };
  const realNow = Date.now;
  Date.now = () => T_MID;
  try {
    const stock = { code: "688008", name: "澜起科技", px: REAL.px, ret1: 1.12, simMa20: 1, simMa5: 2 };
    const p1 = K.planFor(stock);
    ok(p1 && p1.hardStop === d0.levels.stop && K.stopFor(stock) === d0.levels.stop, "planFor / stopFor return the kernel's level");
    ok(K.decisionFor(stock).levels === K.decisionFor(Object.assign({}, stock, { px: REAL.low })).levels, "every reader gets the same levels object");
    page.data.stock_bars["688008"] = hist.slice(0, 60); // 晚到的旧响应覆盖了页面上的日线
    ok(K.stopFor(Object.assign({}, stock, { px: REAL.high })) === d0.levels.stop, "a late, shorter response overwriting the page's bars does not move the stop");
    // 备用源的未复权日线（带 degraded 标记）不进仓库：已有的价位不动；只有它时就是未核验
    const exRights = hist.map((b, k) => (k < hist.length - 8 ? Object.assign({}, b, { o: +(b.o * 1.3).toFixed(2), h: +(b.h * 1.3).toFixed(2), l: +(b.l * 1.3).toFixed(2), c: +(b.c * 1.3).toFixed(2) }) : Object.assign({}, b)));
    exRights.push(todayBar(REAL.px, REAL.high, REAL.low)); // 比仓库里的新一天：没有标记的话仓库会收下它
    exRights.degraded = true;
    exRights.adj = "none";
    page.data.stock_bars["688008"] = exRights;
    Date.now = () => T_AFTER; // 收盘后：今天这根已收盘，仓库若收下这份日线，价位会按被放大的历史重算
    ok(K.stopFor(stock) === d0.levels.stop, "an unadjusted fallback series (10-for-3 style gap inside the window) does not move the stop");
    Date.now = () => T_MID;
    page.data.stock_bars["600000"] = Object.assign(hist.map((b) => Object.assign({}, b)), { degraded: true, adj: "none" });
    const dDeg = K.decisionFor({ code: "600000", name: "浦发银行", px: REAL.px, ret1: 0.1 });
    ok(dDeg.status === "UNVERIFIED" && dDeg.levels === null && /未复权/.test(dDeg.reason), "with only an unadjusted fallback series there are no levels, and the reason says so: " + dDeg.reason);
    page.data.stock_bars["688008"] = hist.map((b) => Object.assign({}, b));
    page.data.stock_bars["688008"] = hist.concat([todayBar(REAL.px, REAL.high, REAL.low)]); // 盘中补到今天这根
    ok(K.stopFor(stock) === d0.levels.stop, "today's unfinished bar arriving mid-session does not move the stop");
    // 持仓：不传就按账本里的算；显式传 null 表示按空仓算
    page.holdings = [{ code: "688008", name: "澜起科技", shares: 200, availableShares: 200, cost: 150 }];
    const held = K.stopFor(stock);
    ok(held >= r2(150 * 0.93) && K.planFor(stock).hasHolding === true, "holding is looked up from the ledger when not passed");
    ok(K.stopFor(stock, null) === d0.levels.stop, "explicit null means: as if not held");
    // 拿不到日线的代码：没有数，不拿现价硬凑
    const cold = { code: "600000", name: "浦发银行", px: 10.5, ret1: 0.3, simMa20: 10.2 };
    ok(K.stopFor(cold) === null && K.planFor(cold).unverified === true && K.planFor(cold).hardStop === null, "no daily bars → no stop (not 6.5% below price)");
    page.data.stock_bars["600000"] = [{ d: "2026-12-08", o: 10, h: 10, l: 10, c: 10, v: 5e4 }, { d: "2026-12-09", o: 10, h: 10.5, l: 10, c: 10.5, v: 6e4 }];
    ok(K.stopFor(cold) === null, "two placeholder bars are not enough for a stop either");
    ok(K.fmtStop(cold) === "未核验" && /^\d+\.\d{2}$/.test(K.fmtStop(stock)), "fmtStop: number with 2 decimals, or 未核验");
  } finally {
    Date.now = realNow;
    delete globalThis.LanShuApp;
  }
}
// ---- 11. 日线自身不可信（疑似未复权 / 错数据）时不出价位 ----
{
  // 降级来源（新浪）是未复权数据：遇到除权日，收盘价会出现涨跌停幅度以外的跳变，均线和波幅都会算错
  const split = hist.map((b, i) => (i < 100 ? Object.assign({}, b, { o: b.o * 2, h: b.h * 2, l: b.l * 2, c: b.c * 2 }) : b));
  const d = core.decide(Object.assign({}, base, { bars: split, quote: { px: REAL.px } }));
  ok(d.status === "UNVERIFIED" && d.levels === null && /复权|跳变/.test(d.reason), "a close-to-close jump beyond any price limit → UNVERIFIED, not a level computed across the gap");
  const limitUp = hist.map((b) => Object.assign({}, b));
  const k = limitUp.length - 10;
  for (let i = k; i < limitUp.length; i++) ["o", "h", "l", "c"].forEach((f) => (limitUp[i][f] = r2(limitUp[i][f] * 1.2)));
  ok(core.decide(Object.assign({}, base, { bars: limitUp, quote: { px: REAL.px } })).status === "OK", "a 20% limit-up day is normal data");
  const old = hist.map((b, i) => (i < 30 ? Object.assign({}, b, { o: b.o * 2, h: b.h * 2, l: b.l * 2, c: b.c * 2 }) : b));
  ok(core.decide(Object.assign({}, base, { bars: old, quote: { px: REAL.px } })).status === "OK", "a jump older than the 60-bar window that levels are built from does not block");
}
console.log("=== DECISION KERNEL SUITE PASSED: " + n + " assertions ===");
