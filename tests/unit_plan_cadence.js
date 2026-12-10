#!/usr/bin/env node
"use strict";
/* 交易计划节奏档：区间宽度由波动率（ATR）和持有周期决定，仓位大小由止损距离反推。
 * 「短线箱体」档保持 v4.0 的口径不变；「波段」档给出更宽的止损、更远的第一减仓位和一段明确的「持有等待区」。 */
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const SQ = globalThis.SwingQuantEngine;
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const r2 = (v) => Math.round(v * 100) / 100;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 0.011);
// 造一段日线：closes 给定，日内振幅 rangePct，自动补 ma5/ma20/ma50
function mkBars(closes, rangePct) {
  const bars = closes.map((c, i) => {
    const pc = i ? closes[i - 1] : c;
    return { d: "2026-10-" + String(i + 1).padStart(2, "0"), o: pc, c, h: Math.max(c, pc) * (1 + rangePct / 2), l: Math.min(c, pc) * (1 - rangePct / 2), v: 1000 + i };
  });
  const ma = (i, k) => { const s = bars.slice(Math.max(0, i - k + 1), i + 1); return s.reduce((a, b) => a + b.c, 0) / s.length; };
  bars.forEach((b, i) => { b.ma5 = ma(i, 5); b.ma20 = ma(i, 20); b.ma50 = ma(i, 50); });
  return bars;
}
function atr14(bars) {
  let s = 0;
  for (let i = bars.length - 14; i < bars.length; i++) s += Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c));
  return s / 14;
}
const flat = Array.from({ length: 60 }, (_, i) => 10 + 0.15 * Math.sin(i / 3));
const bars = mkBars(flat, 0.03);
const last = bars[bars.length - 1];
const stock = { code: "600176", name: "中国巨石", px: last.c, ret1: 0 };
const A = atr14(bars);
const ma20 = last.ma20;

// ---- 1. 不指定节奏时仍是 v4.0 的短线箱体口径（旧测试与旧数字不动） ----
ok(SQ.getPlanProfile().mode === "TACTICAL", "engine default profile is TACTICAL");
const tac = SQ.computeUnifiedSwingPlan(stock, bars, null, null);
ok(tac.hardStop === r2(0.98 * ma20), "TACTICAL stop stays at 0.98 × MA20");
ok(tac.cadence && tac.cadence.mode === "TACTICAL", "plan reports its cadence");

// ---- 2. 波段档：止损距离 = 2.2 ATR，夹在 MA20 的 5.5% ~ 9% 之间 ----
const sw = SQ.computeUnifiedSwingPlan(stock, bars, null, null, { mode: "SWING" });
const R = Math.min(Math.max(2.2 * A, 0.055 * ma20), 0.09 * ma20);
ok(sw.cadence.mode === "SWING", "opts.mode selects SWING");
ok(near(sw.hardStop, ma20 - R), "SWING stop = MA20 − clip(2.2 ATR, 5.5%, 9%) (got " + sw.hardStop + ", want " + r2(ma20 - R) + ")");
ok(sw.hardStop < tac.hardStop - 0.2, "SWING stop is clearly wider than the tactical one");
ok(near(sw.buyLow, ma20 - 0.8 * A) && near(sw.buyHigh, ma20 + 0.5 * A), "SWING buy zone spans MA20 − 0.8 ATR … + 0.5 ATR");
ok(sw.buyLow > sw.hardStop, "buy zone sits above the stop");
// 未持仓：第一减仓位 = 参考入场（MA20）+ max(8%, 1.5R)
ok(near(sw.t1TrimLow, ma20 + Math.max(0.08 * ma20, 1.5 * R)), "SWING first trim = entry + max(8%, 1.5R)");
ok(sw.t1TrimHigh > sw.t1TrimLow && sw.trimLow > sw.t1TrimHigh && sw.trimHigh > sw.trimLow, "trim zones are ordered");
ok(sw.cadence.stopPct < -5 && sw.cadence.stopPct > -10 && sw.cadence.t1Pct >= 7.5, "cadence summary carries stop and first-target distance in %");
ok(sw.state === "DIP_BUY" || sw.state === "CHANNEL_HOLD", "price near MA20 is a buy-zone or hold state");

// 低波动票：2.2 ATR 不足 5.5% 时用 5.5% 托底；高波动票封顶 9%
const calm = mkBars(Array.from({ length: 60 }, () => 20), 0.006);
const pc = SQ.computeUnifiedSwingPlan({ code: "601398", name: "工商银行", px: 20, ret1: 0 }, calm, null, null, { mode: "SWING" });
ok(near(pc.hardStop, 20 * (1 - 0.055)), "calm stock: stop floor 5.5% below MA20 (got " + pc.hardStop + ")");
const wild = mkBars(Array.from({ length: 60 }, (_, i) => 30 + (i % 2 ? 1.2 : -1.2)), 0.07);
const pw = SQ.computeUnifiedSwingPlan({ code: "300750", name: "宁德时代", px: wild[59].c, ret1: 0 }, wild, null, null, { mode: "SWING" });
ok(near(pw.hardStop, wild[59].ma20 * (1 - 0.09), 0.02), "wild stock: stop capped 9% below MA20 (got " + pw.hardStop + ")");

// ---- 3. 持仓：第一减仓位以成本为锚，至少 +8% ----
const hold = { code: "600176", shares: 2000, availableShares: 2000, cost: 10.0 };
const sh = SQ.computeUnifiedSwingPlan(stock, bars, hold, null, { mode: "SWING" });
ok(sh.t1TrimLow >= r2(10.0 * 1.08) - 0.011 && near(sh.t1TrimLow, 10 + Math.max(0.8, 1.5 * R)), "holder: first trim anchored on cost, ≥ +8%");
ok(sh.trimLots === 1000, "holder: first trim sells half in whole lots (got " + sh.trimLots + ")");
ok(/收盘/.test(sh.stopRuleText) && !/0\.98/.test(sh.stopRuleText), "SWING stop text is on a closing basis and drops the 0.98×MA20 wording");
ok(/MA10/.test(sh.trimRuleText), "remainder trails MA10 instead of a fixed second sell point");

// 成本高于 MA20 的持仓：止损不低于成本下方 7%（账户硬止损上限），买入区仍在止损上方
const hiCost = { code: "600176", shares: 1000, availableShares: 1000, cost: r2(ma20 * 1.04) };
const hc = SQ.computeUnifiedSwingPlan(stock, bars, hiCost, null, { mode: "SWING" });
ok(near(hc.hardStop, Math.max(ma20 - R, hiCost.cost * 0.93)) && hc.hardStop >= r2(hiCost.cost * 0.93) - 0.011, "holder stop never sits more than 7% below cost (got " + hc.hardStop + ")");
ok(hc.buyLow > hc.hardStop, "buy zone stays above a cost-capped stop");
ok(/成本下方 7%/.test(hc.stopRuleText), "stop text names the bound that is actually in force");
ok(/2\.2 倍|5\.5%|9%/.test(sw.stopRuleText) && !/成本下方/.test(sw.stopRuleText), "ATR-based stop text names its own bound");
// ---- 4. 冲高回落的单日噪音：波段档不触发减仓动作 ----
const spike = flat.slice();
spike[58] = spike[57] * 1.052;
spike[59] = spike[58] * 0.955;
const sb = mkBars(spike, 0.03);
sb[59].h = sb[58].c; sb[59].l = sb[59].c * 0.998;
const sStock = { code: "002081", name: "金螳螂", px: sb[59].c, ret1: -4.5 };
const tRoll = SQ.computeUnifiedSwingPlan(sStock, sb, hold, null, { mode: "TACTICAL" });
const sRoll = SQ.computeUnifiedSwingPlan(sStock, sb, hold, null, { mode: "SWING" });
ok(tRoll.state === "ROLLOVER_DEFENSE", "fixture really is a tactical rollover day");
ok(sRoll.state !== "ROLLOVER_DEFENSE" && sRoll.state !== "STOP_BREACH", "SWING ignores the one-day rollover (state " + sRoll.state + ")");
ok(/持有/.test(sRoll.stateLabel + sRoll.actionHeadline), "SWING tells the holder to hold inside the band");

// ---- 5. 止损与买入区之间：等待，不加不减；收盘跌破止损才是破位 ----
const between = { code: "600176", name: "中国巨石", px: r2((sw.hardStop + sw.buyLow) / 2), ret1: -1 };
const pb = SQ.computeUnifiedSwingPlan(between, bars, hold, null, { mode: "SWING" });
ok(pb.state === "CHANNEL_HOLD" && /等待|持有/.test(pb.stateLabel), "between stop and buy zone → hold and wait (state " + pb.state + ")");
const below = { code: "600176", name: "中国巨石", px: r2(sw.hardStop - 0.3), ret1: -6 };
ok(SQ.computeUnifiedSwingPlan(below, bars, hold, null, { mode: "SWING" }).state === "STOP_BREACH", "below the SWING stop → STOP_BREACH");

// ---- 6. 仓位由止损距离反推：同样的风险额度，止损越宽股数越少 ----
SQ.setPlanProfile({ mode: "SWING", riskPerTradeYuan: 4000, maxPositionYuan: 80000 });
ok(SQ.getPlanProfile().mode === "SWING" && SQ.getPlanProfile().riskPerTradeYuan === 4000, "profile stored");
const sized = SQ.computeUnifiedSwingPlan(stock, bars, null, null);
const entry = (sized.buyLow + sized.buyHigh) / 2;
const want = Math.floor(Math.min(4000 / (entry - sized.hardStop), 80000 / entry) / 100) * 100;
ok(sized.cadence.mode === "SWING" && sized.addLots === want && want >= 1000, "addLots = min(risk ÷ stop distance, cap ÷ price) in whole lots (got " + sized.addLots + ", want " + want + ")");
ok(sized.cadence.sizing === "risk", "plan says the size came from the risk budget");
SQ.setPlanProfile({ riskPerTradeYuan: 50, maxPositionYuan: 80000 });
ok(SQ.computeUnifiedSwingPlan(stock, bars, null, null).addLots === 0, "risk budget too small for one lot → 0 shares, not a forced minimum lot");
SQ.setPlanProfile({ mode: "nonsense" });
ok(SQ.getPlanProfile().mode === "SWING", "unknown mode is ignored");
SQ.setPlanProfile({ mode: "TACTICAL", riskPerTradeYuan: 0, maxPositionYuan: 0 });
ok(SQ.computeUnifiedSwingPlan(stock, bars, null, null).hardStop === tac.hardStop, "back to TACTICAL reproduces the original numbers");
// 长辈版卡片上的「安心保护价」必须和计划里的止损是同一个数，不能一张卡上出现两条线
{
  const holder = { code: stock.code, shares: 1000, cost: stock.px };
  SQ.setPlanProfile({ mode: "SWING" });
  const planSw = SQ.computeUnifiedSwingPlan(stock, bars, holder, null);
  ok(SQ.guardPriceFor(stock, bars, holder, null) === planSw.hardStop, "SWING: guard price equals the plan's stop");
  SQ.setPlanProfile({ mode: "TACTICAL" });
  const planTac = SQ.computeUnifiedSwingPlan(stock, bars, holder, null);
  ok(SQ.guardPriceFor(stock, bars, holder, null) === planTac.hardStop, "TACTICAL: guard price equals the plan's stop");
  ok(planSw.hardStop < planTac.hardStop, "and the swing one is the wider of the two");
  const few = bars.slice(-10);
  const legacy = Math.max(0.935 * stock.px, 0.98 * 9.5);
  ok(near(SQ.guardPriceFor({ code: "x", px: stock.px, simMa20: 9.5 }, few, holder, null), legacy, 1e-9), "too few bars for a plan → previous rule (max of 6.5% below price, 2% below MA20)");
  ok(near(SQ.guardPriceFor({ code: "x", px: 10 }, [], null, null), 9.35, 1e-9), "no MA20 at all → 6.5% below price");
  ok(SQ.guardPriceFor(null, bars, holder, null) === null, "no stock → null");
}
console.log("=== PLAN CADENCE SUITE PASSED: " + n + " assertions ===");
