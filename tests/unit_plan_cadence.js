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
ok(sw.state === "DIP_BUY" || sw.state === "DIP_WATCH" || sw.state === "CHANNEL_HOLD", "price near MA20 is a buy-zone, watch or hold state (got " + sw.state + ")");
ok(sw.state !== "DIP_BUY" || (sw.dipCheck && sw.dipCheck.confirmed === true), "a buy state always carries a confirmed dip check");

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
// 长辈版卡片上的「安心保护价」与计划里的止损是同一个数：两处都只问决策内核（GuanChaoKernel.stopFor）。
// 引擎不再提供「现价打折」的兜底守线；日线不够就是没有数。
{
  const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
  const holder = { code: stock.code, shares: 1000, cost: stock.px };
  const day = (i) => new Date(Date.UTC(2026, 0, 5) + i * 86400000).toISOString().slice(0, 10);
  const dated = bars.map((b, i) => Object.assign({}, b, { d: day(i) }));
  const now = Date.parse(day(dated.length + 2) + "T10:00:00+08:00");
  const d = K.core.decide({ code: stock.code, name: stock.name, bars: dated, nowMs: now, quote: { px: stock.px }, holding: holder });
  const direct = SQ.computeUnifiedSwingPlan(stock, dated, holder, null, { mode: "SWING", closedBarsOnly: true });
  ok(d.status === "OK" && d.levels.stop === direct.hardStop && d.plan.hardStop === direct.hardStop, "kernel stop equals the swing plan's stop on closed bars");
  const tacPlan = SQ.computeUnifiedSwingPlan(stock, dated, holder, null, { mode: "TACTICAL" });
  ok(d.levels.stop < tacPlan.hardStop, "and the swing one is wider than the old tactical box");
  const few = K.core.decide({ code: "x", name: "x", bars: dated.slice(-10), nowMs: now, quote: { px: stock.px }, holding: holder });
  ok(few.status === "UNVERIFIED" && few.levels === null && few.plan.hardStop === null, "too few bars → no stop at all (the old 6.5%-below-price rule is gone)");
  ok(SQ.guardPriceFor === undefined, "engine no longer exposes guardPriceFor");
}
// ---- 7. 0 和「不知道」不是一回事 ----
{
  SQ.setPlanProfile({ mode: "SWING", riskPerTradeYuan: 0, maxPositionYuan: 80000 });
  const z = SQ.computeUnifiedSwingPlan(stock, bars, null, null);
  ok(z.addLots === 0 && z.cadence.sizing === "risk", "known zero risk budget → 0 shares (got " + z.addLots + ")");
  ok(/风险预算已用完/.test(z.addRuleText) && !/[1-9]\d*00 股/.test(z.addRuleText), "and the text says the budget is used up, not a lot count");
  SQ.setPlanProfile({ riskPerTradeYuan: 4000, maxPositionYuan: 0 });
  const c0 = SQ.computeUnifiedSwingPlan(stock, bars, null, null);
  ok(c0.addLots === 0 && /单票上限/.test(c0.addRuleText), "known zero cap → 0 shares, text names the cap");
  SQ.setPlanProfile({ riskPerTradeYuan: 4000, maxPositionYuan: null });
  const nc = SQ.computeUnifiedSwingPlan(stock, bars, null, null);
  const e2 = (nc.buyLow + nc.buyHigh) / 2;
  ok(nc.addLots === Math.floor(4000 / (e2 - nc.hardStop) / 100) * 100 && nc.addLots > 0, "unknown cap → sized by risk alone");
  SQ.setPlanProfile({ riskPerTradeYuan: null, maxPositionYuan: null });
  ok(SQ.getPlanProfile().riskPerTradeYuan === null && SQ.getPlanProfile().maxPositionYuan === null, "null clears the profile back to unknown");
  const u = SQ.computeUnifiedSwingPlan(stock, bars, null, null);
  ok(u.cadence.sizing === "lot" && u.addLots >= 100, "unknown budget → whole-lot hint, as before");
}
// ---- 8. 减仓有记忆：卖过一次，下一档就往上挪一格，不会每次刷新都喊「再卖一半」 ----
{
  const C0 = 8.8;
  const mk = (shares, lots) => ({ code: "600176", shares, availableShares: shares, cost: C0, lots });
  const at = (px) => ({ code: "600176", name: "中国巨石", px: r2(px), ret1: 1 });
  const run = (px, h) => SQ.computeUnifiedSwingPlan(at(px), bars, h, null);
  // 当天涨得多，ATR 跟着变大，档位会略微上移；找一个「按当时的计划已经到位」的价格
  const reach = (h) => { let px = 9.5; for (let i = 0; i < 80; i++) { const q = run(px, h); if (q.px >= q.t1TrimLow) return q.px; px = q.t1TrimLow + 0.03; } throw new Error("level never reached"); };
  const buy = { type: "BUY", shares: 2000, priceCents: 880 };
  const h0 = mk(2000, [buy]);
  const base = run(last.c, h0);
  const step = Math.max(0.08 * C0, 1.5 * R);
  ok(base.trimStage === 0 && near(base.t1TrimLow, C0 + step), "no earlier profit sell → stage 0, first level = cost + max(8%, 1.5R)");
  const px0 = reach(h0);
  const p0 = run(px0, h0);
  ok(p0.state === "UPPER_TRIM" && p0.trimLots === 1000, "stage 0 at the first level → sell half");
  const h1 = mk(1000, [buy, { type: "SELL", shares: 1000, priceCents: Math.round(px0 * 100) }]);
  const p1 = run(px0, h1);
  ok(p1.trimStage === 1 && near(p1.t1TrimLow - C0, 2 * (p0.t1TrimLow - C0), 0.03), "after one profit sell the next level moves up one step (got " + p1.t1TrimLow + ")");
  ok(p1.state !== "UPPER_TRIM", "same price, already trimmed once → no second sell signal (state " + p1.state + ")");
  ok(/已减过 1 次/.test(p1.trimRuleText), "text says a trim has been done");
  const px1 = reach(h1);
  const p1b = run(px1, h1);
  ok(p1b.state === "UPPER_TRIM" && p1b.trimLots === 500, "next level reached → sell half of what is left (got " + p1b.trimLots + ")");
  const h2 = mk(500, h1.lots.concat([{ type: "SELL", shares: 500, priceCents: Math.round(px1 * 100) }]));
  const p2 = run(px1, h2);
  ok(p2.trimStage === 2 && p2.t1TrimLow > p1b.t1TrimLow + 0.5 && p2.state !== "UPPER_TRIM", "second trim done → level moves up again");
  ok(run(last.c, mk(1500, [buy, { type: "SELL", shares: 500, priceCents: 850 }])).trimStage === 0, "a sell below cost is not a profit trim");
  ok(run(last.c, mk(1500, h1.lots.concat([{ type: "BUY", shares: 500, priceCents: 950 }]))).trimStage === 0, "buying again starts a new cycle");
  ok(run(last.c, { code: "600176", shares: 2000, availableShares: 2000, cost: C0 }).trimStage === 0, "holding without lot history → stage 0");
  // 减过仓以后，剩下的止损抬到成本价
  const hc1 = { code: "600176", shares: 1000, availableShares: 1000, cost: 10.0, lots: [{ type: "BUY", shares: 2000, priceCents: 1000 }, { type: "SELL", shares: 1000, priceCents: 1120 }] };
  const pc1 = run(10.6, hc1);
  ok(pc1.hardStop === 10 && /成本价/.test(pc1.stopRuleText), "after a profit trim the stop is raised to cost (got " + pc1.hardStop + ")");
  // 乖离过大只在第一次提醒减仓，卖过以后不再因为乖离反复触发
  ok(run(ma20 * 1.16, hc1).state !== "UPPER_TRIM" || run(ma20 * 1.16, hc1).px >= run(ma20 * 1.16, hc1).t1TrimLow, "bias alone does not re-trigger after a trim");
  // 只有一手：不拆
  const one = mk(100, [{ type: "BUY", shares: 100, priceCents: 880 }]);
  const po = run(px0, one);
  ok(po.state !== "UPPER_TRIM" && po.trimLots === 0 && /只有一手/.test(po.actionHeadline + po.trimRuleText), "one lot → no split, trail instead (state " + po.state + ")");
  // 今天买的还在 T+1 锁定：到位也不提示卖 0 股
  const locked = { code: "600176", shares: 2000, availableShares: 0, cost: C0, lots: [buy] };
  const pl = run(px0, locked);
  ok(pl.trimLots === 0 && !/卖出 0 股/.test(pl.actionHeadline) && /T\+1/.test(pl.actionHeadline), "nothing sellable today → says so instead of 'sell 0 shares'");
}
// ---- 9. 波段档下的禁入标的：文案不再带短线档的 0.98×MA20 ----
{
  SQ.setPlanProfile({ mode: "SWING", riskPerTradeYuan: null, maxPositionYuan: null });
  const st = { code: "600001", name: "*ST 测试", px: last.c, ret1: 0, isStStock: true };
  const v = SQ.computeUnifiedSwingPlan(st, bars, null, null);
  ok(v.state === "VETO_TRAP" && !/0\.98/.test(v.stopRuleText + v.trimRuleText + v.addRuleText) && v.addLots === 0, "non-holder veto: no legacy wording, no size");
  const vh = SQ.computeUnifiedSwingPlan(st, bars, { code: "600001", shares: 1000, availableShares: 1000, cost: 10 }, null);
  ok(vh.state === "VETO_TRAP" && !/0\.98/.test(vh.stopRuleText) && /不加仓/.test(vh.actionHeadline) && !/安心持股/.test(vh.actionHeadline), "holder veto: told not to add, stop text matches the swing stop");
  // 持仓涨得离 MA20 很远，是减仓问题，不是「禁入」
  const far = SQ.computeUnifiedSwingPlan({ code: "600176", name: "中国巨石", px: r2(ma20 * 1.22), ret1: 3 }, bars, { code: "600176", shares: 2000, availableShares: 2000, cost: 10, lots: [{ type: "BUY", shares: 2000, priceCents: 1000 }] }, null);
  ok(far.state === "UPPER_TRIM", "holder 22% above MA20 → trim signal, not the entry veto (state " + far.state + ")");
  SQ.setPlanProfile({ mode: "TACTICAL" });
}
console.log("=== PLAN CADENCE SUITE PASSED: " + n + " assertions ===");
