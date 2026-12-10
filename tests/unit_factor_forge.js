#!/usr/bin/env node
"use strict";
/* V10.2 · 自建因子工坊：安全公式解释器（零 eval）、六个积木模板、JSON 导入导出、
 * 滚动样本外体检（样本内定阈值 → 11 日禁运 → 冻结样本外；T+1、0.30% 摩擦、Bailey DSR）与三盏灯。 */
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const F = require(path.join(__dirname, "../assets/factor_forge.js"));
const FIX = require("./fixtures/kline_000895_20261210.json");
const loadDataset = require("./helpers/load_dataset.js");
const Q = globalThis.SwingQuantEngine;
const core = F.core;
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const near = (a, b, e) => Math.abs(a - b) <= (e || 1e-9);
const bars = Q.cleanTradableBars(FIX.bars);
const L = bars.length - 1;
const last = (expr, bb) => {
  const r = core.compute(expr, bb || bars);
  if (!r.ok) throw new Error(expr + " → " + r.error);
  return r.series[r.series.length - 1];
};

// ---------- 1. 算术、比较、优先级 ----------
{
  ok(last("1 + 2 * 3") === 7 && last("(1 + 2) * 3") === 9 && last("10 - 4 - 3") === 3 && last("2 * 3 / 4") === 1.5, "precedence and left-associativity");
  ok(last("-close") === -bars[L].c && last("--close") === bars[L].c && last("3 - -2") === 5, "unary minus");
  ok(last("close > open") === (bars[L].c > bars[L].o ? 1 : 0) && last("1 >= 1") === 1 && last("1 != 1") === 0 && last("2 == 2") === 1 && last("1 < 0") === 0 && last("0 <= 0") === 1, "comparisons give 1 / 0");
  ok(Number.isNaN(last("1 / 0")) && Number.isNaN(last("close / (open - open)")), "division by zero is NaN, never Infinity");
  ok(last("close") === 27.59 && last("open") === 26.99 && last("high") === 27.7 && last("low") === 26.9 && last("vol") === 215021, "the five price / volume names read the bar");
  ok(Number.isNaN(last("turn")), "turn is NaN when the daily bars carry no turnover field — not a guess");
  ok(last("turn", bars.map((b) => Object.assign({}, b, { turn: 0.62 }))) === 0.62, "…and is read when the bars do carry it");
  ok(last("1.5e0 + .5") === 2 && last("  close  *  1  ") === 27.59, "numbers and whitespace");
}
// ---------- 2. 序列函数，对着手算核 ----------
{
  const c = bars.map((b) => b.c);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  ok(near(last("ma(close, 20)"), mean(c.slice(-20))) && near(Math.round(last("ma(close, 20)") * 100) / 100, 25.99), "ma(close,20) = 25.99, the kernel's MA20");
  ok(last("delay(close, 1)") === c[L - 1] && last("delay(close, 20)") === c[L - 20], "delay looks back, never forward");
  ok(last("max(high, 20)") === Math.max(...bars.slice(-20).map((b) => b.h)) && last("min(low, 20)") === Math.min(...bars.slice(-20).map((b) => b.l)), "rolling max / min");
  ok(last("max(open, close)") === Math.max(bars[L].o, bars[L].c) && last("min(open, close)") === Math.min(bars[L].o, bars[L].c), "max / min of two series is element-wise");
  ok(last("delay(max(high, 20), 1)") === 27.26, "prior 20-day high = 27.26 (the level 000895 broke)");
  const w = c.slice(-5), m5 = mean(w);
  ok(near(last("std(close, 5)"), Math.sqrt(w.reduce((a, v) => a + (v - m5) * (v - m5), 0) / 4)), "std is the sample standard deviation");
  ok(near(Math.round(last("atr(14)") * 100) / 100, 0.59), "atr(14) = 0.59, the kernel's ATR14 (got " + last("atr(14)") + ")");
  const rsiEngine = Q.computeStockFactors(FIX.bars, null).RSI14;
  ok(near(last("rsi(14)"), rsiEngine, 1e-6), "rsi(14) equals the engine's Wilder RSI14 (" + rsiEngine + ")");
  const rk = last("rank_pct(close, 20)");
  ok(rk === 1, "rank_pct: today's close is the highest of 20 → 1 (got " + rk + ")");
  ok(near(last("rank_pct(low, 60)"), bars.slice(-60).filter((b) => b.l <= bars[L].l).length / 60), "rank_pct is the share of the window at or below today");
  const e = core.compute("ema(close, 10)", bars).series;
  ok(Number.isNaN(e[8]) && Number.isFinite(e[9]) && near(e[L], e[L - 1] + (2 / 11) * (c[L] - e[L - 1])), "ema warms up, then follows the recursion");
  ok(last("abs(0 - 3)") === 3, "abs");
  const s = core.compute("ma(close, 20)", bars).series;
  ok(s.length === bars.length && Number.isNaN(s[18]) && Number.isFinite(s[19]), "one value per bar; NaN until the window is full");
  // 截断不变：第 t 天的值只取决于 t 及之前的 K 线
  const full = core.compute("(close / delay(max(high, 20), 1) - 1) * (vol / ma(vol, 20))", bars).series;
  const cut = core.compute("(close / delay(max(high, 20), 1) - 1) * (vol / ma(vol, 20))", bars.slice(0, 90)).series;
  ok(cut.every((v, i) => (Number.isNaN(v) && Number.isNaN(full[i])) || v === full[i]), "no look-ahead: values on the first 90 bars do not change when later bars are appended");
  const mk = core.compute("mkt / delay(mkt, 1)", bars, { mkt: bars.map((b) => ({ d: b.d, c: 3000 })) });
  ok(mk.ok && mk.series[L] === 1 && Number.isNaN(last("mkt")), "mkt is the benchmark close aligned by date; NaN when no benchmark is given");
}
// ---------- 3. 拒收：一切不在白名单里的东西 ----------
{
  const bad = ["", "   ", "eval(1)", "Function(1)", "close.constructor", "constructor", "__proto__", "window", "globalThis", "this", "a = 1", "close[0]", "'x'", '"x"', "`x`", "close;open", "close +", "(close", "close)", "ma(close)", "ma(close, 0)", "ma(close, 500)", "ma(close, 2.5)", "ma(close, vol)", "delay(close, -1)", "delay(close, 0)", "atr(close)", "rsi(14, 2)", "foo", "foo(1)", "close close", "1 2", "close ** 2", "close % 2", "a => 1", "close ? 1 : 2", "{}", "close & 1", "\\u0065val(1)", "ma(close, 20", "close,open", "1e999", "close > open > 1"];
  bad.forEach((x) => {
    const p = core.parse(x);
    ok(p.ok === false && typeof p.error === "string" && /[一-龥]/.test(p.error), "rejected with a Chinese reason: " + JSON.stringify(x) + " → " + (p.error || "ACCEPTED"));
  });
  ok(core.parse("x".repeat(400)).ok === false && core.parse(new Array(70).fill("close").join(" + ")).ok === false && core.parse("(".repeat(40) + "close" + ")".repeat(40)).ok === false, "length, node count and nesting are capped");
  ok(/没有.*未来|只能往回看/.test(core.parse("delay(close, -1)").error), "a negative delay is called what it is: peeking at the future — " + core.parse("delay(close, -1)").error);
  const p = core.parse("ma(close, 20) / close");
  ok(p.ok && JSON.stringify(p.ast).indexOf("function") < 0 && Object.isFrozen(p.ast), "the AST is plain frozen data");
  ok(core.compute("close", null).ok === false && core.compute("close", []).ok === false, "no bars → not ok");
}
// ---------- 4. 六个积木模板 ----------
{
  const T = core.TEMPLATES;
  ok(T.length === 6 && T.map((t) => t.name).join("|") === "缩量回踩比|放量突破推力|长上影抛压比|20日抗跌相对强度|波动率压缩比|资金持续吸筹斜率", "six templates, in order: " + T.map((t) => t.name).join("|"));
  const ds = loadDataset();
  T.forEach((t) => {
    ok(core.parse(t.expr).ok, t.name + " parses: " + t.expr);
    ok((t.dir === 1 || t.dir === -1) && t.plain.length >= 12 && t.teach.length >= 20 && t.tweak.length >= 12, t.name + " says what it captures, teaches the K-line behaviour, and how to tweak it");
    ok(!/[A-Za-z]{4,}/.test(t.plain + t.teach) && /[一-龥]/.test(t.tweak), t.name + " is explained in plain Chinese");
    // 仓库内置的大盘日线只到 12-07，所以取最后一个算得出来的交易日
    const v = core.compute(t.expr, bars, { mkt: ds.sse_bars }).series.filter(Number.isFinite).pop();
    ok(Number.isFinite(v), t.name + " gives a finite reading on 000895: " + v);
  });
  ok(new Set(T.map((t) => t.id)).size === 6 && T.every((t) => /^tpl_/.test(t.id)), "template ids are unique");
  ok(T.some((t) => /每改一次|多试一次|试得越多/.test(t.tweak)), "the tweak advice warns that every retry counts against you");
}
// ---------- 5. 自建因子的校验与 JSON 导入导出 ----------
{
  const good = core.validateFactor({ name: "我的缩量", expr: "ma(vol, 3) / ma(vol, 20)", dir: -1 });
  ok(good.ok && good.factor.id && good.factor.name === "我的缩量" && good.factor.dir === -1 && good.factor.expr === "ma(vol, 3) / ma(vol, 20)", "a valid factor is normalised");
  ok(core.validateFactor({ name: "", expr: "close" }).ok === false && core.validateFactor({ name: "x", expr: "eval(1)" }).ok === false && core.validateFactor({ name: "x", expr: "close", dir: 5 }).ok === false && core.validateFactor(null).ok === false, "bad name / bad formula / bad direction are refused");
  ok(core.validateFactor({ name: "<img src=x onerror=1>", expr: "close" }).ok === false, "markup in a name is refused");
  const list = [good.factor, core.validateFactor({ name: "突破", expr: core.TEMPLATES[1].expr, dir: 1, note: "模板改的" }).factor];
  const text = core.exportJson(list);
  const j = JSON.parse(text);
  ok(j.kind === "guanchao-factors" && j.v === 1 && j.factors.length === 2 && !/eval|function/i.test(text), "export is a small versioned JSON document");
  const back = core.importJson(text);
  ok(back.ok && back.factors.length === 2 && back.rejected.length === 0 && back.factors[1].expr === list[1].expr && back.factors[1].note === "模板改的", "round trip");
  const mixed = core.importJson(JSON.stringify({ kind: "guanchao-factors", v: 1, factors: [{ name: "好的", expr: "close / ma(close, 20)", dir: 1 }, { name: "坏的", expr: "fetch('x')", dir: 1 }, { name: "也坏", expr: "close.constructor('x')()", dir: 1 }, 7, null] }));
  ok(mixed.ok && mixed.factors.length === 1 && mixed.rejected.length === 4 && mixed.rejected.every((r) => /[一-龥]/.test(r.why)), "import keeps the valid ones and names why each other one was refused");
  ok(core.importJson("not json").ok === false && core.importJson('{"kind":"other"}').ok === false && core.importJson("[]").ok === false && core.importJson("x".repeat(70000)).ok === false, "garbage, wrong kind, oversized → refused");
  const many = core.importJson(JSON.stringify({ kind: "guanchao-factors", v: 1, factors: new Array(40).fill(0).map((_, i) => ({ name: "f" + i, expr: "close", dir: 1 })) }));
  ok(many.ok && many.factors.length === core.MAX_FACTORS && core.MAX_FACTORS === 24 && many.rejected.length === 16, "at most 24 factors are kept");
  const dup = core.importJson(JSON.stringify({ kind: "guanchao-factors", v: 1, factors: [{ id: "a", name: "一", expr: "close", dir: 1 }, { id: "a", name: "二", expr: "open", dir: 1 }] }));
  ok(dup.factors.length === 2 && dup.factors[0].id !== dup.factors[1].id, "duplicate ids are re-issued, not overwritten");
}
// ---------- 6. 滚动样本外体检（真实内置 58 股日线） ----------
{
  const ds = loadDataset();
  const st = core.evaluate({ id: "t", name: "放量突破推力", expr: core.TEMPLATES[1].expr, dir: 1 }, ds, { trials: 1 });
  ok(st.status === "OK", "evaluates on the shipped pool: " + JSON.stringify({ s: st.status, why: st.reason }));
  const sp = st.split;
  ok(sp.embargo === 11 && sp.isDates + sp.embargoDates + sp.oosDates === sp.totalDates && sp.embargoDates === 11 && sp.isEnd < sp.oosStart, "in-sample | 11-day embargo | frozen out-of-sample, in date order " + JSON.stringify(sp));
  ok(sp.oosDates >= 15 && sp.isDates > sp.oosDates, "the out-of-sample window is the most recent part");
  ok(st.friction === 0.003 && st.horizon === 5 && st.tPlus1 === true, "T+1, 0.30% friction, 5-day horizon are stated");
  ok(Number.isFinite(st.threshold) && st.thresholdFrom === "IS", "the trigger threshold is fitted in-sample only");
  ["is", "oos"].forEach((k) => {
    const x = st[k];
    ok(Number.isFinite(x.ic) && Math.abs(x.ic) <= 1 && x.icDates >= 8 && x.n >= 0 && (x.n === 0 || (x.winRate >= 0 && x.winRate <= 100)), k + " block has a rank IC over ≥8 dates and a net win rate " + JSON.stringify(x));
  });
  ok(st.recent && st.recent.dates <= 20 && (st.recent.ic === null || Math.abs(st.recent.ic) <= 1), "a last-20-day reading " + JSON.stringify(st.recent));
  ok(typeof st.dsrPct === "number" && st.dsrPct >= 0 && st.dsrPct <= 100 && st.trials === 1, "Bailey deflated Sharpe is carried, with the trial count");
  // 阈值冻结：把样本外那段的 K 线全部抹平，阈值一个字不变
  const cutDs = Object.assign({}, ds, { stock_bars: {} });
  Object.keys(ds.stock_bars).forEach((c) => {
    const bb = Q.cleanTradableBars(ds.stock_bars[c]);
    cutDs.stock_bars[c] = bb.filter((b) => b.d <= sp.isEnd).concat(bb.filter((b) => b.d > sp.isEnd).map((b) => ({ d: b.d, o: b.o, h: b.o * 1.001, l: b.o * 0.999, c: b.o, v: 1 })));
  });
  const st2 = core.evaluate({ id: "t", name: "x", expr: core.TEMPLATES[1].expr, dir: 1 }, cutDs, { trials: 1 });
  ok(st2.threshold === st.threshold, "frozen: rewriting every out-of-sample bar does not move the in-sample threshold (" + st.threshold + " vs " + st2.threshold + ")");
  // 试得越多，DSR 越低
  const st9 = core.evaluate({ id: "t", name: "x", expr: core.TEMPLATES[1].expr, dir: 1 }, ds, { trials: 50 });
  ok(st9.dsrPct <= st.dsrPct && st9.trials === 50, "more trials → the deflated Sharpe can only go down (" + st.dsrPct + " → " + st9.dsrPct + ")");
  // 常数、算不出来的、坏公式
  const flat = core.evaluate({ id: "c", name: "常数", expr: "1", dir: 1 }, ds, {});
  ok(flat.status === "UNVERIFIED" && /区分/.test(flat.reason), "a constant has nothing to rank: unverified — " + flat.reason);
  const tn = core.evaluate({ id: "c", name: "换手", expr: "turn", dir: 1 }, ds, {});
  ok(tn.status === "UNVERIFIED" && /换手率|算不出/.test(tn.reason), "a factor on data we do not have is unverified, not zero — " + tn.reason);
  ok(core.evaluate({ id: "c", name: "坏", expr: "eval(1)", dir: 1 }, ds, {}).status === "UNVERIFIED" && core.evaluate({ id: "c", name: "x", expr: "close", dir: 1 }, { watchlist: [], stock_bars: {} }, {}).status === "UNVERIFIED", "bad formula / empty pool → unverified");
  // 排行榜：内置 + 模板 + 自建
  const mine = [core.validateFactor({ name: "我的缩量", expr: "ma(vol, 3) / ma(vol, 20)", dir: -1 }).factor];
  const board = core.leaderboard(ds, mine, { trials: 3 });
  ok(board.rows.length === core.BUILTINS.length + core.TEMPLATES.length + 1 && core.BUILTINS.length === 10, "leaderboard = 10 built-ins + 6 templates + mine (" + board.rows.length + ")");
  ok(board.rows.filter((r) => r.kind === "mine").length === 1 && board.rows.filter((r) => r.kind === "builtin").length === 10 && board.trials >= board.rows.length, "every row counts as a trial: " + board.trials);
  board.rows.forEach((r) => {
    const h = K.core.factorHealth(r.stats);
    ok(["GREEN", "YELLOW", "RED", "UNVERIFIED"].indexOf(h.light) >= 0 && h.aim && h.money && h.state && h.headline, r.name + " → " + h.light + " · " + h.headline);
  });
  const lights = board.rows.map((r) => K.core.factorHealth(r.stats).light);
  ok(lights.filter((l) => l === "GREEN").length <= board.rows.length / 2, "the lamp is not handing out green to most factors (" + lights.join(",") + ")");
  const b2 = core.leaderboard(ds, mine, { trials: 3 });
  ok(JSON.stringify(b2.rows.map((r) => r.stats)) === JSON.stringify(board.rows.map((r) => r.stats)), "deterministic");
}
// ---------- 7. 三盏灯的判定（合成统计） ----------
{
  const H = K.core.factorHealth;
  const S = (o) => Object.assign({ status: "OK", dir: 1, horizon: 5, friction: 0.003, trials: 4, dsrPct: 90, split: { embargo: 11, isDates: 50, oosDates: 30, isEnd: "2026-09-01", oosStart: "2026-09-17" }, is: { ic: 0.08, icDates: 50, n: 120, winRate: 58, payoff: 1.5, meanRet: 1.2 }, oos: { ic: 0.06, icDates: 30, n: 60, winRate: 56, payoff: 1.4, meanRet: 0.9 }, recent: { ic: 0.05, dates: 20 } }, o);
  const g = H(S());
  ok(g.light === "GREEN" && /有效/.test(g.lightLabel) && /准/.test(g.aim.text) && /56/.test(g.money.text) && /1\.40|1\.4/.test(g.money.text), "holds up out of sample → green: " + g.headline);
  const red = H(S({ oos: { ic: -0.04, icDates: 30, n: 60, winRate: 41, payoff: 0.8, meanRet: -0.7 } }));
  ok(red.light === "RED" && /过拟合/.test(red.lightLabel) && /样本外/.test(red.state.text), "good in sample, reversed out of sample → over-fit red: " + red.state.text);
  const fade = H(S({ recent: { ic: -0.03, dates: 20 } }));
  ok(fade.light === "YELLOW" && /衰减/.test(fade.lightLabel) && /最近/.test(fade.state.text), "fine overall but the last 20 days flipped → decaying yellow: " + fade.state.text);
  const weak = H(S({ oos: { ic: 0.025, icDates: 30, n: 60, winRate: 51, payoff: 1.1, meanRet: 0.2 } }));
  ok(weak.light === "YELLOW", "out-of-sample IC shrank by more than half → yellow");
  const dsr = H(S({ dsrPct: 40 }));
  ok(dsr.light === "YELLOW" && /试/.test(dsr.state.text), "low deflated Sharpe (too many tries) → yellow, and says why: " + dsr.state.text);
  const dead = H(S({ is: { ic: 0.005, icDates: 50, n: 120, winRate: 49, payoff: 1, meanRet: 0 }, oos: { ic: -0.004, icDates: 30, n: 60, winRate: 48, payoff: 0.9, meanRet: -0.2 }, recent: { ic: 0, dates: 20 } }));
  ok(dead.light === "RED" && /没有预测力/.test(dead.lightLabel), "no edge anywhere → red 'no predictive power', not mislabelled as over-fit");
  const thin = H(S({ oos: { ic: 0.06, icDates: 30, n: 6, winRate: 83, payoff: 3, meanRet: 2 } }));
  ok(thin.light === "UNVERIFIED" && /样本/.test(thin.headline) && !/83/.test(thin.headline), "6 out-of-sample trades: unverified — an 83% win rate on 6 trades is not shown as a headline");
  const flip = H(S({ dir: -1, is: { ic: -0.08, icDates: 50, n: 120, winRate: 58, payoff: 1.5, meanRet: 1.2 }, oos: { ic: -0.06, icDates: 30, n: 60, winRate: 56, payoff: 1.4, meanRet: 0.9 }, recent: { ic: -0.05, dates: 20 } }));
  ok(flip.light === "GREEN", "a 'smaller is better' factor with negative IC is working as declared → green");
  ok(H(null).light === "UNVERIFIED" && H({ status: "UNVERIFIED", reason: "常数" }).light === "UNVERIFIED" && /常数/.test(H({ status: "UNVERIFIED", reason: "常数" }).headline), "no stats → unverified with the reason");
  [g, red, fade, weak, dsr, dead, thin].forEach((h) => ok(!/[A-Za-z]{3,}/.test(h.headline + h.aim.text + h.money.text + h.state.text), "plain Chinese, no jargon: " + h.headline));
}
console.log("V10.2 factor forge: " + n + " assertions passed");
