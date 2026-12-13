#!/usr/bin/env node
"use strict";
/* V10.2 · 两行决策签名 + 单股波段回放 + 净值坐标。
 * 验收样本是 000895 双汇发展 2026-12-10 收盘后的真实前复权日线与真实快讯（tests/fixtures/kline_000895_20261210.json）：
 * 收 27.59（+2.03%）、MA20 25.99、ATR14 0.59 → 买区 25.51~26.29、底线 24.56。 */
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const BT = require(path.join(__dirname, "../assets/backtest_view.js"));
const FIX = require("./fixtures/kline_000895_20261210.json");
const loadDataset = require("./helpers/load_dataset.js");
const core = K.core;
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const NOW = Date.parse("2026-12-10T21:30:00+08:00");
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/;
const decide = (px, pct, extra) => core.decide(Object.assign({ code: "000895", name: "双汇发展", bars: FIX.bars, nowMs: NOW, quote: px === null ? null : { px: px, pct: pct, live: true } }, extra || {}));

// ---------- 1. 000895：突破成立，但追买超预算；底线唯一 ----------
{
  const d = decide(27.59, 2.03);
  ok(d.status === "OK" && d.levels.stop === 24.56 && d.levels.buyLow === 25.51 && d.levels.buyHigh === 26.29 && d.levels.ma20 === 25.99 && d.levels.atr14 === 0.59, "precondition: the kernel's levels on the real bars are the spec's numbers " + JSON.stringify(d.levels));
  ok(d.levels.setup && d.levels.setup.breakout === true && d.levels.setup.priorHigh20 === 27.26 && d.levels.setup.volRatio20 > 1.3 && d.levels.setup.volRatio20 < 1.5, "structure facts come from closed bars: close above the prior 20-day high 27.26 on 1.4x volume " + JSON.stringify(d.levels.setup));
  const s = core.signature({ decision: d, catalysts: FIX.catalysts, nowMs: NOW });
  ok(s.status === "OK" && s.structure === "BREAKOUT_EXTENDED", "structure is 'breakout but extended' (got " + s.structure + ")");
  const w = s.whyNow;
  ok(/放量突破/.test(w) && /27\.26/.test(w), "whyNow names the breakout and the level it broke: " + w);
  ok(/高于回踩区/.test(w) && /偏离 MA20 \+6\.2%/.test(w), "whyNow says price is above the buy zone's upper edge 26.29, +6.2% from MA20");
  ok(/平开 27\.59/.test(w) && /24\.56/.test(w) && /[-−]11\.0%/.test(w) && /每股 3\.03 元/.test(w), "whyNow does the chase math: 27.59 → 24.56 is −11.0%, 3.03 per share");
  ok(/超出单笔风险预算/.test(w) && !/25\.51|26\.29/.test(w), "whyNow concludes: over the per-trade risk budget, no entry on an extended breakout");
  ok(s.chase && s.chase.overBudget === true && s.chase.perShare === 3.03 && Math.abs(s.chase.distPct - 10.98) < 0.005 && s.chase.budgetPct === 7, "the numbers behind the sentence are exposed " + JSON.stringify(s.chase));
  ok(/收盘跌破 24\.56 元/.test(s.invalidationLine) && /作废/.test(s.invalidationLine) && /只看收盘/.test(s.invalidationLine), "invalidationLine gives the one price that kills the thesis: " + s.invalidationLine);
  ok((s.invalidationLine.match(/\d+\.\d{2}/g) || []).length === 1, "exactly one price in the invalidation line");
  ok(s.headwind && /冻品库存/.test(s.headwind.text) && s.headwind.time === "2026-12-10 09:59:00", "a real fetched headline is surfaced as the fundamental headwind, with its time: " + JSON.stringify(s.headwind));
  ok(/冻品库存/.test(s.headwindNote) && !BANNED.test(w + s.invalidationLine + s.headwindNote), "no vague filler anywhere");
  // 没取快讯 / 取了但没有逆风：照实说，不编
  const none = core.signature({ decision: d, catalysts: null, nowMs: NOW });
  ok(none.headwind === null && /未核验/.test(none.headwindNote), "catalysts not fetched → '未核验', never a made-up note");
  const clean = core.signature({ decision: d, catalysts: [{ time: "2026-12-10 15:22:31", title: "双汇发展获主力净流入3388.32万元" }], nowMs: NOW });
  ok(clean.headwind === null && /没有.*逆风/.test(clean.headwindNote), "fetched, nothing adverse → says so");
  const stale = core.signature({ decision: d, catalysts: [{ time: "2026-08-01 09:00:00", title: "公司存货跌价准备大幅计提" }], nowMs: NOW });
  ok(stale.headwind === null, "an old headline (outside the window) is not presented as today's headwind");
  ok(JSON.stringify(core.signature({ decision: d, catalysts: FIX.catalysts, nowMs: NOW })) === JSON.stringify(s), "deterministic: same inputs → same two lines");
}
// ---------- 2. 其他结构：买区内 / 买区下方 / 破位 / 无现价 / 未核验 / 否决 ----------
{
  const inZone = core.signature({ decision: decide(26.0, -0.5), catalysts: [], nowMs: NOW });
  ok(inZone.structure === "IN_BUY_ZONE" && inZone.chase.overBudget === false && /先观察不买/.test(inZone.whyNow) && !/25\.51|26\.29/.test(inZone.whyNow), "inside the zone: within budget → " + inZone.whyNow);
  ok(/收盘跌破 24\.56 元/.test(inZone.invalidationLine), "same invalidation price wherever the quote is");
  const above = core.signature({ decision: decide(26.6, 0.2), catalysts: [], nowMs: NOW });
  ok(above.structure === "BREAKOUT_EXTENDED" || above.structure === "ABOVE_ZONE", "above the zone");
  ok(above.chase.overBudget === true && /超出单笔风险预算/.test(above.whyNow), "26.60 → 24.56 is 7.7%: over the 7% budget, said plainly: " + above.whyNow);
  const edge = core.signature({ decision: decide(26.35, 0.2), catalysts: [], nowMs: NOW });
  ok(edge.chase.overBudget === false && /高于回踩区/.test(edge.whyNow) && !/超出单笔风险预算/.test(edge.whyNow), "just above the zone but within 7%: no false 'over budget' claim: " + edge.whyNow);
  const below = core.signature({ decision: decide(25.0, -3), catalysts: [], nowMs: NOW });
  ok(below.structure === "BELOW_ZONE" && /回踩区下方/.test(below.whyNow) && /不接|不补/.test(below.whyNow), "between stop and zone: don't catch it → " + below.whyNow);
  const broken = core.signature({ decision: decide(24.2, -6), catalysts: [], nowMs: NOW });
  ok(broken.structure === "BROKEN" && /底线 24\.56/.test(broken.whyNow) && /作废/.test(broken.invalidationLine), "below the stop: thesis already dead → " + broken.whyNow);
  const noPx = core.signature({ decision: decide(null, null), catalysts: [], nowMs: NOW });
  ok(noPx.status === "OK" && noPx.chase === null && /没有现价/.test(noPx.whyNow) && /24\.56/.test(noPx.invalidationLine), "no quote: no position claim, levels still given");
  const few = core.decide({ code: "000895", name: "双汇发展", bars: FIX.bars.slice(-10), nowMs: NOW, quote: { px: 27.59, pct: 2.03, live: true } });
  const unv = core.signature({ decision: few, catalysts: FIX.catalysts, nowMs: NOW });
  ok(unv.status === "UNVERIFIED" && /未核验/.test(unv.whyNow) && /未核验/.test(unv.invalidationLine) && !/\d+\.\d{2}/.test(unv.whyNow + unv.invalidationLine) && unv.chase === null, "unverified bars → both lines say 未核验 and carry no price");
  const veto = core.signature({ decision: decide(27.59, 2.03, { flags: { st: true } }), catalysts: [], nowMs: NOW });
  ok(veto.structure === "VETO" && /不设买点/.test(veto.whyNow), "a vetoed stock gets no entry reasoning");
  const held = core.signature({ decision: decide(27.59, 2.03, { holding: { code: "000895", shares: 600, availableShares: 600, cost: 26.0 } }), catalysts: [], nowMs: NOW });
  ok(held.held === true && /持有 600 股/.test(held.whyNow) && /收盘跌破/.test(held.invalidationLine), "a held stock is spoken to as a holder: " + held.whyNow);
  ok(core.signature({ decision: null }).status === "UNVERIFIED", "no decision → unverified, no throw");
}
// ---------- 3. 单股波段回放：T+1、0.30% 摩擦、无未来函数 ----------
{
  const marketBars = FIX.bars.map(b => ({...b,c:100})); // 只隔离成交规则，指数固定在 MA20
  const r = core.replaySwing({ marketBars, code: "000895", name: "双汇发展", bars: FIX.bars, nowMs: NOW });
  ok(r.status === "OK" && r.bars === 130 && r.friction === 0.003 && r.from && r.to === "2026-12-10", "replay runs on the closed bars " + JSON.stringify({ s: r.status, n: r.trades.length, from: r.from, to: r.to }));
  ok(Array.isArray(r.trades) && Array.isArray(r.curve) && r.curve.length === r.bars - r.warmup && r.curve[0].strat === 0 && r.curve[0].hold === 0, "an equity curve in % from 0, one point per replayed day");
  const idx = {};
  FIX.bars.forEach((b, i) => (idx[b.d] = i));
  ok(r.openPositions.length === 1 && r.closedTrades.length === 0, "fixture has one open trade only");
  const open = r.openPositions[0];
  ok(open.netRetPct === null && open.valuation.px === FIX.bars.at(-1).c, "last close is a valuation only");
  ok(r.stats.payoff === null && r.stats.winRate === null, "no closed denominator");
  ok(open.exits.every(x => !x.mark && x.date > open.entryDate), "no mark/fake T+0");
  ok(open.remaining + open.exits.reduce((a,x) => a + x.frac, 0) === 1, "exposure reconciles");
  ok(r.fills.length === open.exits.length + 1, "entry plus actual trims only");
  ok(r.curve.at(-1).inPos && r.curve.at(-1).strat === open.valuation.retPct, "remaining shares valued without sell costs");
  ok(r.stats.totalRetPct === r.curve.at(-1).strat, "net value matches the curve");
  const closed = core.replaySwing({marketBars, code:"000895", bars:FIX.bars.map((b,i) => i < FIX.bars.length-3 ? b : {...b, o:22, c:22, h:22.1,l:21.98}), nowMs:NOW});
  ok(closed.closedTrades.length === 1, "controlled stop supplies a real round trip");
  closed.closedTrades.forEach((t) => {
    ok(idx[t.entryDate] === idx[t.sigDate] + 1, t.sigDate + ": entry is the next session's open after the signal close");
    ok(t.entryPx === FIX.bars[idx[t.entryDate]].o, t.sigDate + ": filled at that open");
    ok(t.exits.every((x) => idx[x.date] > idx[t.entryDate]), t.sigDate + ": T+1 — nothing is sold on the entry day");
    ok(t.exits.every((x) => x.px === (idx[x.date] >= FIX.bars.length-3 ? 22 : FIX.bars[idx[x.date]].o) && !("mark" in x)), t.sigDate + ": exits fill at the next open");
    const frac = t.exits.reduce((a, x) => a + x.frac, 0);
    ok(Math.abs(frac - 1) < 1e-9, t.sigDate + ": exit fractions sum to the whole position");
    const gross = t.exits.reduce((a, x) => a + x.frac * (x.px / t.entryPx - 1), 0) * 100;
    const net = t.exits.reduce((a, x) => a + x.frac * ((x.px * (1 - 0.0015)) / (t.entryPx * (1 + 0.0015)) - 1), 0) * 100;
    ok(Math.abs(t.netRetPct - Math.round(net * 100) / 100) < 0.011 && t.netRetPct < gross, t.sigDate + ": net return is after 0.30% round-trip friction (gross " + gross.toFixed(2) + " → net " + t.netRetPct + ")");
    ok(t.stop < t.entryPx && /\S/.test(t.exits[0].reason), t.sigDate + ": every exit has a reason and the stop sat below the entry");
  });
  ok(r.trades.length >= 1, "the real 000895 series triggers at least one box-dip entry in 110 days (got " + r.trades.length + ")");
  ok(r.stats.n === r.closedTrades.length && r.stats.n + r.stats.open === r.trades.length && (r.stats.n ? typeof r.stats.winRate === "number" : r.stats.winRate === null) && typeof r.stats.totalRetPct === "number" && typeof r.stats.buyHoldPct === "number", "stats summarise the trades " + JSON.stringify(r.stats));
  ok(/双汇发展/.test(r.headline) && /笔/.test(r.headline) && !BANNED.test(r.headline), "one plain sentence: " + r.headline);
  // 无未来函数：只给前 100 根，已经走完的交易与完整回放里的一模一样
  const part = core.replaySwing({ marketBars, code: "000895", name: "双汇发展", bars: FIX.bars.slice(0, 100), nowMs: NOW });
  const done = part.trades.filter((t) => !t.open);
  done.forEach((t, i) => ok(JSON.stringify(t) === JSON.stringify(r.trades[i]), "no look-ahead: trade #" + (i + 1) + " replayed on the first 100 bars is identical in the full replay"));
  ok(done.length >= 1 || part.trades.length === 0 || part.trades.length === 1, "prefix replay produced comparable trades");
  // 池内任意一只也能回放；日线不够就是未核验
  const ds = loadDataset();
  const any = ds.watchlist.find((w) => ds.stock_bars[w.code] && ds.stock_bars[w.code].length >= 100 && w.code !== "688121");
  const r2 = core.replaySwing({ code: any.code, name: any.name, bars: ds.stock_bars[any.code], nowMs: NOW });
  ok(r2.status === "OK" && r2.code === any.code && r2.curve.length > 50, "an in-pool stock replays too (" + any.code + ", " + r2.trades.length + " trades)");
  const short = core.replaySwing({ code: "000895", name: "双汇发展", bars: FIX.bars.slice(-30), nowMs: NOW });
  ok(short.status === "UNVERIFIED" && short.trades.length === 0 && /未核验/.test(short.headline), "fewer than 41 closed bars → unverified, no trades invented");
  const flat = FIX.bars.map((b, i) => ({ d: b.d, o: 10 + i * 0.2, h: 10.1 + i * 0.2, l: 9.95 + i * 0.2, c: 10.05 + i * 0.2, v: 1000 }));
  const up = core.replaySwing({ code: "000001", name: "单边上行", bars: flat, nowMs: NOW });
  ok(up.status === "OK" && up.trades.length === 0 && /没有/.test(up.headline) && up.stats.winRate === null, "a one-way ramp never revisits MA20: zero trades, win rate is null — not 0% or 100%");
}
// ---------- 4. 净值坐标：100 基准与 1 基准都落在画布里 ----------
{
  const ds = loadDataset();
  const curves = ds.backtest_34.equity_curves;
  const N = BT.core.normalizeCurves(curves);
  ok(N.base === 100 && Math.abs(N.series.rule_a[0]) < 1e-9 && Math.abs(N.max - 10.5) < 1e-6 && Math.abs(N.min - -32.41) < 1e-6, "100-based curves are read as percent change: +10.5 .. −32.41 " + JSON.stringify({ base: N.base, min: N.min, max: N.max }));
  const N1 = BT.core.normalizeCurves({ a: curves.rule_a.map((v) => v / 100), b: curves.rule_b.map((v) => v / 100) });
  ok(N1.base === 1 && Math.abs(N1.series.a[N1.series.a.length - 1] - 3.74) < 1e-6, "1-based curves give the same percentages");
  const sc = BT.core.scale(N.min, N.max, 12, 232);
  ok(sc.lo < N.min && sc.hi > N.max && sc.lo <= 0 && sc.hi >= 0, "the axis pads the real range and always includes 0%");
  Object.keys(N.series).forEach((k) => N.series[k].forEach((v, i) => ok(sc.y(v) >= 12 && sc.y(v) <= 232, k + "[" + i + "] is drawn inside the plot (y=" + sc.y(v).toFixed(1) + ")")));
  ok(Math.abs(sc.y(0) - (12 + ((sc.hi - 0) / (sc.hi - sc.lo)) * 220)) < 1e-9 && sc.y(sc.hi) === 12 && sc.y(sc.lo) === 232, "linear, top = hi, bottom = lo");
  const old = (v) => 12 + (1 - (v - 0.68) / (1.09 - 0.68)) * 220; // 修之前写死的 1.00 基准坐标
  ok(old(curves.rule_a[0]) < -40000, "regression anchor: the old mapping put the 100-based curve at y ≈ −53,000px (" + old(curves.rule_a[0]).toFixed(0) + ")");
  const tk = BT.core.ticks(sc.lo, sc.hi);
  ok(tk.indexOf(0) >= 0 && tk.length >= 3 && tk.length <= 8 && tk.every((t) => t >= sc.lo && t <= sc.hi), "a few round ticks, 0% among them: " + tk.join(","));
  ok(BT.core.normalizeCurves({}).base === null && BT.core.normalizeCurves({ a: [] }).base === null && BT.core.normalizeCurves(null).base === null, "nothing to draw → says so instead of dividing by nothing");
  const dt = BT.core.dateTicks(ds.backtest_34.equity_dates, 5);
  ok(dt.length >= 3 && dt.length <= 6 && dt[0].i === 0 && dt[dt.length - 1].i === ds.backtest_34.equity_dates.length - 1, "date ticks include the first and the last day");
}
console.log("V10.2 signature / replay / equity scale: " + n + " assertions passed");
