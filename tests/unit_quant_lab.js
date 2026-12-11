#!/usr/bin/env node
"use strict";
/* U13 · 量化因子三步向导：内核把严格统计（11 日禁运、T+1、0.30% 摩擦、Bailey 降偏夏普）翻成大白话和一盏灯。
 * 统计数字全部来自 SwingQuantEngine；这里只测翻译和灯的判定，输入是合成数字。 */
const path = require("path");
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const core = K.core;
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/;
const LATIN = /[A-Za-z]{2,}/;
const gates = (a, b, c) => [
  { id: "G_NEFF", status: a, detail: "d1" },
  { id: "G_OOS", status: b, detail: "d2" },
  { id: "G_DOF", status: c, detail: "d3" },
];
const combo = (o) =>
  Object.assign(
    {
      rulesCount: 3,
      historicalCount: 182,
      horizonStats: { 1: { n: 182, winRate: 52.1, meanRet: 0.2, medianRet: 0.1, payoff: 1.1 }, 3: { n: 182, winRate: 55, meanRet: 0.6, medianRet: 0.4, payoff: 1.2 }, 5: { n: 182, winRate: 61.2, meanRet: 1.48, medianRet: 1.35, payoff: 1.62, maeP50: -1.9, maeP10: -5.2 }, 10: { n: 180, winRate: 63, meanRet: 2.2, medianRet: 1.9, payoff: 1.7 } },
      overfit: { overall: "green", nRaw: 182, nEff: 41.5, dsrPct: 93.4, isWinRate5d: 62, oosWinRate5d: 60, oosCount: 70, gates: gates("green", "green", "green") },
      liveHits: [{ code: "600900", name: "长江电力", px: 28.5 }],
    },
    o || {}
  );

// ---------- 1. 四个预设都有大白话名字，不带英文术语、不带写死的胜率 ----------
{
  const ids = ["box_dip_cmf", "alpha54_pinbar", "oversold_er_revert", "overfit_demo_warn"];
  ids.forEach((id) => {
    const p = core.labPreset(id);
    ok(p && p.title && p.plain && !LATIN.test(p.title + p.plain), id + " has a plain-Chinese title and one-liner without Latin jargon: " + (p && p.title));
    ok(!/\d+\s*%/.test(p.title + p.plain), id + " carries no hardcoded win rate");
  });
  ok(core.labPreset("overfit_demo_warn").demo === true && core.labPreset("box_dip_cmf").demo === false, "the over-fitting preset is marked as a counter-example");
  ok(core.labPreset("nope") === null, "an unknown preset has no invented description");
}
// ---------- 2. 每个因子一句大白话 + 当前读数怎么读 ----------
{
  const ids = ["RSV20", "RESI20", "IMXD20", "ER20", "CORD20", "WVMA20", "CMF20", "ALPHA54", "RSI14", "BIAS20"];
  ids.forEach((id) => {
    const f = core.factorPlain(id, 0.3);
    ok(f && f.label && f.what && !LATIN.test(f.label + f.what) && f.reading, id + " → plain label, what it measures, and a reading: " + (f && f.label));
  });
  ok(/靠近.*下沿/.test(core.factorPlain("RSV20", 0.2).reading) && /靠近.*上沿/.test(core.factorPlain("RSV20", 0.9).reading) && /中段/.test(core.factorPlain("RSV20", 0.55).reading), "RSV20 reading follows the value");
  ok(/20%/.test(core.factorPlain("RSV20", 0.2).reading), "the reading carries the number, in a unit a person reads");
  ok(/跌过头/.test(core.factorPlain("RSI14", 25).reading) && /涨过头/.test(core.factorPlain("RSI14", 78).reading), "RSI14 bands at 30 / 70");
  ok(/下方 3\.0%/.test(core.factorPlain("BIAS20", -0.03).reading) && /上方 5\.0%/.test(core.factorPlain("BIAS20", 0.05).reading), "BIAS20 is spoken as distance from the 20-day average");
  ok(/未核验/.test(core.factorPlain("RSV20", NaN).reading) && /未核验/.test(core.factorPlain("CMF20", null).reading), "no value → 'unverified', never a default reading");
  ok(core.factorPlain("MADE_UP", 1) === null, "an unknown factor is not described");
  // 规则翻译
  ok(core.rulePlain({ factor: "RSV20", op: "between", min: 0.1, max: 0.42 }) === "20日箱体水位在 10% ～ 42% 之间" && core.rulePlain({ factor: "NOPE", op: ">=", val: 1 }) === "", "between rule → plain: " + core.rulePlain({ factor: "RSV20", op: "between", min: 0.1, max: 0.42 }));
  ok(core.rulePlain({ factor: "RSI14", op: "<=", val: 36 }) === "涨跌力气占比不高于 36", "<= rule → plain: " + core.rulePlain({ factor: "RSI14", op: "<=", val: 36 }));
  ok(core.rulePlain({ factor: "BIAS20", op: ">=", val: -0.02 }) === "离20日均价远近不低于 −2.0%", ">= rule with percent unit: " + core.rulePlain({ factor: "BIAS20", op: ">=", val: -0.02 }));
  ok(!LATIN.test(core.rulePlain({ factor: "ALPHA54", op: ">=", val: 0.55 })), "rule text has no Latin jargon");
}
// ---------- 3. 灯：扣费净胜率 + 防过拟合三道门，一句能被证伪的话 ----------
{
  const g = core.labRead({ presetId: "box_dip_cmf", combo: combo(), barsAsOf: "2026-12-09", nowMs: Date.parse("2026-12-10T02:00:00Z") });
  ok(g.status === "OK" && g.light === "GREEN" && g.lightLabel === "绿灯", "green: all three gates pass and the net win rate is ≥ 55% with a positive median");
  ok(/过去出现 182 次/.test(g.headline) && /第二天开盘买/.test(g.headline) && /拿 5 个交易日/.test(g.headline) && /0\.30%/.test(g.headline) && /61\.2%/.test(g.headline) && /\+1\.35%/.test(g.headline), "headline is a falsifiable sentence with n, horizon, friction, net win rate and median: " + g.headline);
  ok(g.math.length === 4 && /11 个交易日/.test(g.math[0]) && /T\+1/.test(g.math[1]) && /0\.30%/.test(g.math[2]) && /93\.4%/.test(g.math[3]) && /降偏夏普/.test(g.math[3]), "the strict maths is stated, not hidden: " + g.math.join(" | "));
  ok(g.gates.length === 3 && g.gates.every((x) => x.verdict === "通过" && x.title && !LATIN.test(x.title)), "three gates in plain Chinese with a verdict each");
  ok(g.gates[0].detail === "d1", "the engine's own detail travels with the gate (for the drawer)");
  ok(/2026-12-09/.test(g.dataNote) && /不是今天的实时盘面/.test(g.dataNote), "data note names the bar date and says it is not today's live tape (Beijing 12-10): " + g.dataNote);
  ok(g.step === 3 && /进图表/.test(g.next), "with a usable light and a hit, the guide points at step 3: " + g.next);
  ok(g.worst && /−5\.2%/.test(g.worst), "the bad case is stated too (10th percentile drawdown): " + g.worst);

  const same = core.labRead({ presetId: "box_dip_cmf", combo: combo(), barsAsOf: "2026-12-10", nowMs: Date.parse("2026-12-10T08:00:00Z") });
  ok(/2026-12-10/.test(same.dataNote) && !/不是今天/.test(same.dataNote), "bars dated today → no stale warning");

  const y = core.labRead({ presetId: "box_dip_cmf", combo: combo({ overfit: { overall: "yellow", dsrPct: 64, gates: gates("green", "yellow", "green") } }), barsAsOf: "2026-12-09", nowMs: 0 });
  ok(y.light === "YELLOW" && /小仓/.test(y.next) && y.gates[1].verdict === "勉强", "yellow: a gate is only marginal → small size only: " + y.next);
  const y2 = core.labRead({ presetId: "box_dip_cmf", combo: combo({ horizonStats: { 5: { n: 182, winRate: 52, meanRet: 0.4, medianRet: 0.2, payoff: 1.1 } } }), barsAsOf: "2026-12-09", nowMs: 0 });
  ok(y2.light === "YELLOW", "green gates but a 52% net win rate is yellow, not green");
  const r = core.labRead({ presetId: "overfit_demo_warn", combo: combo({ rulesCount: 6, historicalCount: 9, horizonStats: { 5: { n: 9, winRate: 77.8, meanRet: 3.1, medianRet: 2.5, payoff: 2.9 } }, overfit: { overall: "red", dsrPct: 21, gates: gates("red", "yellow", "red") } }), barsAsOf: "2026-12-09", nowMs: 0 });
  ok(r.light === "RED" && /不要用这组条件下单/.test(r.next) && r.step === 1, "red: a 78% win rate on 9 samples is still a red light, and the guide sends you back to step 1: " + r.next);
  ok(/只出现过 9 次/.test(r.headline) || /9 次/.test(r.headline), "red headline still gives the count");
  const lose = core.labRead({ presetId: "box_dip_cmf", combo: combo({ horizonStats: { 5: { n: 182, winRate: 44, meanRet: -0.6, medianRet: -0.4, payoff: 0.8 } } }), barsAsOf: "2026-12-09", nowMs: 0 });
  ok(lose.light === "RED" && /扣费后不赚钱/.test(lose.why), "gates pass but the median is negative after fees → red with the reason: " + lose.why);
  const none = core.labRead({ presetId: "box_dip_cmf", combo: combo({ historicalCount: 0, horizonStats: { 5: { n: 0, winRate: null, meanRet: null, medianRet: null, payoff: null } }, overfit: { overall: "red", dsrPct: 0, gates: gates("red", "red", "red") } }), barsAsOf: "2026-12-09", nowMs: 0 });
  ok(none.status === "UNVERIFIED" && none.light === "GREY" && /未核验/.test(none.lightLabel) && /没有出现过/.test(none.headline), "no historical sample → grey / unverified, not red-with-a-number");
  ok(core.labRead({ presetId: "box_dip_cmf", combo: null }).status === "UNVERIFIED" && core.labRead(null).status === "UNVERIFIED", "no engine output → unverified");
  const noHit = core.labRead({ presetId: "box_dip_cmf", combo: combo({ liveHits: [] }), barsAsOf: "2026-12-09", nowMs: 0 });
  ok(noHit.light === "GREEN" && noHit.step === 2 && /没有股票同时满足/.test(noHit.next), "green but no hit → the guide says so instead of pointing at an empty list: " + noHit.next);
  [g, y, y2, r, lose, none, noHit].forEach((x, i) => ok(!BANNED.test(JSON.stringify(x)), "no fence-sitting phrase in case " + i));
  ok(Object.isFrozen(g) && Object.isFrozen(g.gates), "output is frozen");
}
console.log("[PASS] unit_quant_lab: " + n + " assertions");
