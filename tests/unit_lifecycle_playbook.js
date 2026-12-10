#!/usr/bin/env node
"use strict";
/* U5 · 持仓生命周期状态机（FLAT → ENTRY → HOLD → TRIMMED → RUNNER → EXIT）+ 次日 If-Then 剧本。
 * 真实样本：2026-12-10 14:24 的行情抓取（688203 封板、000034 炸板）与账本里的两笔真实持仓结构。
 * 人工样本（只在本测试里，绝不进种子数据）：
 *   - 「奶奶仓」：688203 原持 8,000 股，涨停日卖出 5,000 股，剩 3,000 股。成本 16.50 是测试假设。
 *   - 合成日线：沙箱取不到真实历史 K 线，用 tests/helpers/synth_bars.js 往回推，只验证逻辑。 */
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const feed = require("./helpers/load_feed.js")();
const { synthBars } = require("./helpers/synth_bars.js");
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/live_20261210.json"), "utf8"));
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
function throws(fn, rx, m) {
  let err = null;
  try {
    fn();
  } catch (e) {
    err = e;
  }
  ok(err && rx.test(String(err.message)), m + (err ? " (got: " + err.message + ")" : " (did not throw)"));
}
const core = K.core;
const Q = (sym) => feed.parseTencentQuote(sym, FIX.quotes[sym]);
const T_INTRADAY = Date.parse("2026-12-10T14:24:30+08:00");
const T_AFTER = Date.parse("2026-12-10T15:30:00+08:00");
const T_NEXT_AUCTION = Date.parse("2026-12-11T09:20:00+08:00");
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/;
const allText = (pb) => [pb.title].concat(pb.lines.map((l) => l.when + "→" + l.then)).join("\n");

// ---- 0. 行情：科创板成交量字段是「股」不是「手」，均价不能因此丢掉 ----
{
  const q = Q("sh688203");
  ok(q.avgPx !== null && q.avgPx > 19.6 && q.avgPx < 19.8, "688203 VWAP = amount / volume ≈ 19.68 (STAR volume is in shares)");
  ok(Q("sz000034").avgPx === 25.98 && Q("sh588200").avgPx === 0.968, "other instruments keep their VWAP");
}
// ---- 1. 转移表：合法的走得通，不合法的抛错 ----
{
  const next = core.lifecycleNext;
  ok(typeof next === "function" && core.LIFECYCLE && Array.isArray(core.LIFECYCLE.states), "kernel exposes the lifecycle table");
  ok(core.LIFECYCLE.states.join(",") === "FLAT,ENTRY,HOLD,TRIMMED,RUNNER,EXIT", "six states, in order");
  ok(next("FLAT", "BUY") === "ENTRY" && next("ENTRY", "SETTLE") === "HOLD" && next("ENTRY", "BUY") === "ENTRY", "FLAT → ENTRY → HOLD");
  ok(next("HOLD", "TRIM", { soldFraction: 0.25 }) === "TRIMMED" && next("TRIMMED", "TRIM", { soldFraction: 0.625 }) === "RUNNER", "HOLD → TRIMMED → RUNNER as the sold fraction crosses one half");
  ok(next("HOLD", "TRIM", { soldFraction: 0.625 }) === "RUNNER" && next("TRIMMED", "TRIM", { soldFraction: 0.4 }) === "TRIMMED" && next("RUNNER", "TRIM", { soldFraction: 0.8 }) === "RUNNER", "one big profit sale goes straight to RUNNER; a runner stays a runner");
  ok(next("HOLD", "REDUCE") === "HOLD" && next("TRIMMED", "REDUCE") === "TRIMMED" && next("RUNNER", "REDUCE") === "RUNNER", "a sale at a loss shrinks the position without promoting it");
  ok(["HOLD", "TRIMMED", "RUNNER"].every((s) => next(s, "CLOSE") === "EXIT") && next("EXIT", "RESET") === "FLAT" && next("EXIT", "BUY") === "ENTRY", "any settled position can CLOSE; EXIT resets or re-enters");
  ok(next("HOLD", "BUY") === "HOLD" && next("TRIMMED", "BUY") === "HOLD" && next("RUNNER", "BUY") === "HOLD", "buying more resets profit-taking progress: back to HOLD (runner status is lost)");
  throws(() => next("ENTRY", "CLOSE"), /ENTRY.*CLOSE/, "T+1: a position opened today cannot be closed today");
  throws(() => next("FLAT", "TRIM", { soldFraction: 0.5 }), /FLAT.*TRIM/, "cannot trim a flat position");
  throws(() => next("FLAT", "CLOSE"), /FLAT.*CLOSE/, "cannot close a flat position");
  throws(() => next("EXIT", "TRIM", { soldFraction: 0.5 }), /EXIT.*TRIM/, "cannot trim after exit");
  throws(() => next("ENTRY", "TRIM", { soldFraction: 0.5 }), /ENTRY.*TRIM/, "T+1: shares bought today cannot be trimmed before they settle");
  throws(() => next("HOLD", "SETTLE"), /HOLD.*SETTLE/, "nothing to settle on a settled position");
  throws(() => next("HOLD", "DANCE"), /DANCE/, "unknown event");
  throws(() => next("LIMBO", "BUY"), /LIMBO/, "unknown state");
  throws(() => next("HOLD", "TRIM", {}), /soldFraction/, "TRIM needs the sold fraction");
}
// ---- 2. 从分笔记录推出当前状态 ----
const GRANDMA = { code: "688203", name: "海正生材", shares: 3000, availableShares: 3000, lockedBuyShares: 0, cost: 16.5, lots: [{ ts: "2026-11-18 10:02", type: "ANCHOR", shares: 8000, priceCents: 1650, totalCents: 13200000 }, { ts: "2026-12-10 10:40", type: "SELL", shares: 5000, priceCents: 2074, totalCents: 10360000 }] };
{
  const flat = core.lifecycle(null);
  ok(flat.state === "FLAT" && flat.shares === 0 && Object.isFrozen(flat), "no holding → FLAT");
  const jtl = core.lifecycle({ code: "002081", shares: 2000, availableShares: 2000, lockedBuyShares: 0, cost: 4.48, lots: [{ ts: "2026-12-05 14:50", type: "ANCHOR", shares: 2000, priceCents: 448 }] });
  ok(jtl.state === "HOLD" && jtl.verified === true && jtl.peakShares === 2000 && jtl.soldFractionPct === 0, "002081 (one anchor lot of 2,000) → HOLD");
  const xj = { code: "000400", shares: 300, availableShares: 300, lockedBuyShares: 0, cost: 26.29, lots: [100, 100, 100].map((s, i) => ({ ts: "2026-12-08 0" + (9 + i) + ":40", type: "BUY", shares: s, priceCents: i ? 2615 : 2642 })) };
  ok(core.lifecycle(xj).state === "HOLD" && core.lifecycle(xj).path.join(">") === "FLAT>ENTRY>HOLD", "000400 (three settled buys) → HOLD via ENTRY");
  ok(core.lifecycle(Object.assign({}, xj, { availableShares: 0, lockedBuyShares: 300 })).state === "ENTRY", "everything bought today, nothing sellable yet → ENTRY");
  const part = core.lifecycle(Object.assign({}, xj, { availableShares: 200, lockedBuyShares: 100 }));
  ok(part.state === "HOLD" && part.lockedShares === 100 && /100 股今天买入/.test(part.detail), "an add-on with older sellable shares stays HOLD and reports the locked part");
  const g = core.lifecycle(GRANDMA);
  ok(g.state === "RUNNER" && g.verified && g.peakShares === 8000 && g.soldProfitShares === 5000 && g.soldFractionPct === 62.5 && g.shares === 3000, "8,000 → sold 5,000 at a profit → RUNNER (62.5% sold)");
  ok(g.path.join(">") === "FLAT>HOLD>RUNNER" && near(g.avgSellYuan, 20.74) && near(g.lockedProfitYuan, 5000 * (20.74 - 16.5)) && /62\.5%/.test(g.label + g.detail), "runner carries its path, average sale price and locked profit");
  const trimmed = core.lifecycle(Object.assign({}, GRANDMA, { shares: 6000, availableShares: 6000, lots: [GRANDMA.lots[0], { ts: "2026-12-10 10:40", type: "SELL", shares: 2000, priceCents: 2074 }] }));
  ok(trimmed.state === "TRIMMED" && trimmed.soldFractionPct === 25, "sold a quarter at a profit → TRIMMED");
  const cut = core.lifecycle(Object.assign({}, GRANDMA, { shares: 6000, availableShares: 6000, lots: [GRANDMA.lots[0], { ts: "2026-12-02 10:40", type: "SELL", shares: 2000, priceCents: 1580 }] }));
  ok(cut.state === "HOLD" && cut.reducedAtLossShares === 2000 && cut.soldFractionPct === 0, "a sale below cost is a reduction, not a profit trim");
  const out = core.lifecycle(Object.assign({}, GRANDMA, { shares: 0, availableShares: 0, lots: GRANDMA.lots.concat([{ ts: "2026-12-11 14:00", type: "SELL", shares: 3000, priceCents: 2100 }]) }));
  ok(out.state === "EXIT" && out.shares === 0 && out.path[out.path.length - 1] === "EXIT", "everything sold → EXIT");
  const rebuy = core.lifecycle(Object.assign({}, GRANDMA, { shares: 4000, availableShares: 4000, lots: GRANDMA.lots.concat([{ ts: "2026-12-12 10:00", type: "BUY", shares: 1000, priceCents: 1990 }]) }));
  ok(rebuy.state === "HOLD" && rebuy.soldFractionPct === 0 && rebuy.peakShares === 4000, "buying again resets the trim count (same rule the plan engine uses)");
  const broken = core.lifecycle({ code: "600000", shares: 900, availableShares: 900, lockedBuyShares: 0, cost: 10, lots: [{ type: "BUY", shares: 500, priceCents: 1000 }] });
  ok(broken.state === "HOLD" && broken.verified === false && /对不上/.test(broken.detail), "lots that do not add up to the position → HOLD, flagged unverified (no invented history)");
  const noLots = core.lifecycle({ code: "600000", shares: 900, availableShares: 900, cost: 10 });
  ok(noLots.state === "HOLD" && noLots.verified === false, "no lot history → HOLD, unverified");
}
function near(a, b, tol) {
  return Math.abs(a - b) <= (tol || 1e-6);
}
// ---- 3. 奔跑仓的方案：没有固定止盈位，只有一条跟踪线 ----
const BARS_203 = synthBars("2026-12-09", 80, 17.28, 7, { vol: 0.03, drift: 0 }); // 合成
const DAY_203 = { d: "2026-12-10", o: 17.2, h: 20.74, l: 17.2, c: 20.74, v: 22123509 }; // 真实行情的当日四价
{
  const d = core.decide({ code: "688203", name: "海正生材", bars: BARS_203.concat([DAY_203]), barsCapturedMs: T_AFTER, nowMs: T_NEXT_AUCTION, quote: { px: 20.74, pct: 20.02 }, holding: GRANDMA });
  ok(d.status === "OK" && d.lifecycle && d.lifecycle.state === "RUNNER", "decision carries the lifecycle");
  ok(d.plan.state === "RUNNER_TRAIL" && d.zone === "RUNNER_TRAIL" && /奔跑仓/.test(d.zoneLabel) && d.plan.trimLots === 0, "runner: no fixed trim target is offered");
  ok(d.trail && d.trail.line === Math.max(d.levels.stop, d.levels.ma10) && d.trail.line >= 16.5 && /MA10|成本/.test(d.trail.basis), "trailing line = the higher of the stop (already at cost after a profit trim) and MA10");
  ok(/不设固定止盈/.test(d.plan.trimRuleText) && d.plan.trimRuleText.indexOf(d.trail.line.toFixed(2)) >= 0 && /3,?000 股/.test(d.plan.trimRuleText), "trim rule text states the trailing rule with the exact line and the remaining shares");
  ok(d.levels.stop >= 16.5 && d.levels.stopBasis === "breakeven", "levels still come from the engine: stop was lifted to cost");
  // 一句话结论不能和次日剧本打架：剧本里可以另有“次日守线”，所以结论只说“底线”，不说“只守一条线”
  const pbR = core.playbook(d);
  const otherLines = pbR.lines.filter((x) => x.when.indexOf(d.trail.line.toFixed(2)) < 0).length;
  ok(/底线/.test(d.plan.actionHeadline) && d.plan.actionHeadline.indexOf(d.trail.line.toFixed(2)) >= 0 && !/只守一条线/.test(d.plan.actionHeadline), "runner headline names the trailing line as the floor and does not claim it is the only line (the playbook has " + otherLines + " line(s) at other prices)");
  const dUnder = core.decide({ code: "688203", name: "海正生材", bars: BARS_203.concat([DAY_203]), barsCapturedMs: T_AFTER, nowMs: T_NEXT_AUCTION, quote: { px: d.trail.line - 0.5, pct: -20 }, holding: GRANDMA });
  ok(/已经在线下/.test(dUnder.plan.actionHeadline) && !/今天/.test(dUnder.plan.actionHeadline), "runner under its line: the headline does not assume a session is still running ('today')");
  const flatD = core.decide({ code: "688203", name: "海正生材", bars: BARS_203.concat([DAY_203]), barsCapturedMs: T_AFTER, nowMs: T_NEXT_AUCTION, quote: { px: 20.74, pct: 20.02 }, holding: null });
  ok(flatD.lifecycle.state === "FLAT" && flatD.trail === null && flatD.plan.state !== "RUNNER_TRAIL", "no holding → no runner overlay");
}
// ---- 4. 次日剧本 ----
{
  ok(typeof core.playbook === "function", "kernel exposes playbook");
  // 4a. 奔跑仓 + 涨停封板日（收盘后，日线还没更新，只有行情快照）
  const base = { code: "688203", name: "海正生材", bars: BARS_203, nowMs: T_AFTER, quote: { px: 20.74, pct: 20.02, live: true }, holding: GRANDMA, tape: Q("sh688203"), catalysts: FIX.catalysts.sh688203.type2 };
  const d1 = core.decide(base);
  const p1 = core.playbook(d1);
  ok(Object.isFrozen(p1) && p1.status === "OK" && p1.tag === "RUNNER" && p1.anchor.date === "2026-12-10" && p1.anchor.source === "tape" && p1.anchor.board === "SEALED", "runner script is anchored on the sealed session (tape, final)");
  ok(p1.forSession === "下一交易日", "after the close the script is for the next session");
  const t1 = allText(p1);
  ok(/21\.40/.test(t1) && /23\.00/.test(t1) && /19\.50/.test(t1), "exact triggers: spike zone 21.40–23.00, hold line 19.50");
  ok(/1,?500 股/.test(t1) && /均价线/.test(t1), "spike that loses the session VWAP → sell half of what is left (1,500 shares)");
  ok(p1.lines.map((l) => l.slot).join(",") === "OPEN30,CLOSE,CLOSE", "each line says when in the session it is checked: morning spike → OPEN30, the two close conditions → CLOSE");
  ok(core.SLOTS && core.SLOTS.OPEN30.bj === "09:30–10:00" && core.SLOTS.CLOSE.bj === "14:50–15:00" && core.SLOTS.INTRADAY.bj === "09:30–15:00", "slot clock table is exported (Beijing time)");
  ok(p1.lines.length >= 3 && p1.lines.every((l) => l.when && l.then && /\d/.test(l.when)) && p1.lines.some((l) => l.kind === "sell") && p1.lines.some((l) => l.kind === "hold"), "every line is an If with a number and a Then");
  ok(p1.invalidation && /16\.50|成本/.test(p1.invalidation) && /\d+\.\d\d/.test(p1.invalidation), "script names its invalidation level");
  ok(p1.basis.some((b) => /20\.74/.test(b) && /20%/.test(b)), "basis shows how the numbers were derived (limit close 20.74, 20% band)");
  ok(!BANNED.test(t1 + p1.invalidation), "no hedging clichés");
  // 4b. 次日集合竞价：行情快照已经换成新一天（没有最高价）→ 事件从已收盘日线推出，数字一样
  const d2 = core.decide({ code: "688203", name: "海正生材", bars: BARS_203.concat([DAY_203]), barsCapturedMs: T_AFTER, nowMs: T_NEXT_AUCTION, quote: { px: 20.74, pct: 0 }, holding: GRANDMA, tape: Object.assign({}, Q("sh688203"), { timeRaw: "20261211092000", exchangeTs: 20261211092000, price: 20.9, high: 0, low: 0, open: 0, prevClose: 20.74, limitUp: 24.89, limitDown: 16.59, bids: [], asks: [], hasLiveL1: false }) });
  const p2 = core.playbook(d2);
  ok(p2.anchor.source === "bar" && p2.anchor.date === "2026-12-10" && p2.anchor.board === "SEALED" && p2.forSession === "本交易日", "next morning: anchored on the closed bar, script is for the session about to open");
  const t2 = allText(p2);
  ok(/21\.40/.test(t2) && /23\.00/.test(t2) && /1,?500 股/.test(t2), "same triggers whether the anchor came from the tape or the bar");
  ok(p2.lines.map((l) => l.when).join("|") === p1.lines.map((l) => l.when).join("|"), "identical conditions from both sources");
  // 4c. 盘中：行情怎么跳，剧本里的价位都不动；只标记哪一条被触发
  const live = (px, hi) => core.playbook(core.decide({ code: "688203", name: "海正生材", bars: BARS_203.concat([DAY_203]), barsCapturedMs: T_AFTER, nowMs: Date.parse("2026-12-11T10:10:00+08:00"), quote: { px, pct: (px / 20.74 - 1) * 100, live: true }, holding: GRANDMA, tape: Object.assign({}, Q("sh688203"), { timeRaw: "20261211101000", exchangeTs: 20261211101000, price: px, high: hi, low: 20.3, open: 20.9, prevClose: 20.74, limitUp: 24.89, limitDown: 16.59, avgPx: 21.9, bids: [{ px: px, vol: 50 }], asks: [{ px: +(px + 0.01).toFixed(2), vol: 60 }] }) }));
  const a = live(21.1, 21.2);
  const b = live(22.4, 22.6);
  const c = live(21.5, 22.6);
  ok([a, b, c].every((p) => p.lines.map((l) => l.when).join("|") === p2.lines.map((l) => l.when).join("|")), "intraday prices never move the script's levels");
  ok(a.lines.every((l) => l.hit !== true) && b.lines.some((l) => l.hit === true && /21\.40/.test(l.when)) === false, "below the zone nothing fires; inside the zone but above VWAP nothing fires either");
  ok(c.lines.some((l) => l.hit === true && l.kind === "sell" && /21\.40/.test(l.when)), "spiked into the zone (high 22.60) and now under VWAP 21.90 → the sell line is marked as triggered");
  // 4d. 炸板日（持有人）：均价线是分水岭
  const hold034 = { code: "000034", name: "神州数码", shares: 600, availableShares: 600, lockedBuyShares: 0, cost: 24.8, lots: [{ ts: "2026-11-20 10:00", type: "BUY", shares: 600, priceCents: 2480 }] };
  const bars034 = synthBars("2026-12-09", 80, 25.04, 1, { vol: 0.03, drift: 0 });
  const d3 = core.decide({ code: "000034", name: "神州数码", bars: bars034, nowMs: T_AFTER, quote: { px: 25.59, pct: 2.2, live: true }, holding: hold034, tape: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2 });
  const p3 = core.playbook(d3);
  const t3 = allText(p3);
  ok(p3.tag === "BROKEN" && p3.anchor.board === "BROKEN" && /25\.98/.test(t3) && /30 分钟/.test(t3), "broken board: the session VWAP 25.98 is the line to reclaim in the first 30 minutes");
  ok(/600 股/.test(t3) && /不补仓/.test(t3) && p3.lines.some((l) => l.kind === "exit"), "fails to reclaim → sell the 600 sellable shares on the bounce, no averaging down");
  ok(p3.lines.map((l) => l.slot).join(",") === "OPEN30,CLOSE,CLOSE", "broken-board script: first 30 minutes, then two close checks");
  ok(t3.indexOf(d3.levels.stop.toFixed(2)) >= 0 && !BANNED.test(t3), "the hard stop is in the script; no clichés");
  const p3flat = core.playbook(core.decide({ code: "000034", name: "神州数码", bars: bars034, nowMs: T_AFTER, quote: { px: 25.59, pct: 2.2, live: true }, holding: null, tape: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2 }));
  ok(p3flat.tag === "BROKEN" && /不买/.test(allText(p3flat)) && /25\.98/.test(allText(p3flat)) && !p3flat.lines.some((l) => l.kind === "exit"), "broken board, no position: do not buy until 25.98 is reclaimed");
  const buyLine = p3flat.lines.find((l) => l.kind === "buy");
  ok(buyLine && !/25\.08|25\.70/.test(buyLine.when) && /25\.08~25\.70/.test(buyLine.then), "the unlock condition (close back above 25.98) is not mixed with the buy zone below it; the zone is the follow-up step");
  const failLine = p1.lines.find((l) => /跌破 19\.50/.test(l.when));
  ok(failLine && failLine.kind === "sell" && /1,?500 股/.test(failLine.then) && failLine.then.indexOf(d1.trail.line.toFixed(2)) >= 0, "runner losing the hold line sells half and keeps the rest on the trailing line (levels stay ordered: 19.50 above the trail)");
  // 4e. 炸板只能从日线看出来时（没有均价）：用振幅中点，并写明
  const p3bar = core.playbook(core.decide({ code: "000034", name: "神州数码", bars: bars034.concat([{ d: "2026-12-10", o: 25.19, h: 27.54, l: 25.0, c: 25.59, v: 1588006 }]), barsCapturedMs: T_AFTER, nowMs: T_NEXT_AUCTION, quote: { px: 25.59, pct: 0 }, holding: hold034 }));
  ok(p3bar.tag === "BROKEN" && p3bar.anchor.source === "bar" && /26\.27/.test(allText(p3bar)) && p3bar.basis.some((x) => /振幅中点/.test(x)), "bar-only broken board: reclaim line is the range midpoint (27.54+25.00)/2 = 26.27, labelled as such");
  // 4f. 普通持有
  const jtlBars = synthBars("2026-12-09", 80, 4.42, 11, { vol: 0.025, drift: 0.005 });
  const dj = core.decide({ code: "002081", name: "金螳螂", bars: jtlBars, nowMs: T_NEXT_AUCTION, quote: { px: 4.42, pct: -0.4 }, holding: { code: "002081", shares: 2000, availableShares: 2000, lockedBuyShares: 0, cost: 4.48, lots: [{ ts: "2026-12-05 14:50", type: "ANCHOR", shares: 2000, priceCents: 448 }] } });
  const pj = core.playbook(dj);
  const tj = allText(pj);
  ok(pj.status === "OK" && pj.tag === "HOLD" && tj.indexOf(dj.levels.stop.toFixed(2)) >= 0 && tj.indexOf(dj.levels.trim1Low.toFixed(2)) >= 0 && /2,?000 股/.test(tj) && /1,?000 股/.test(tj), "plain holder: stop (sell all 2,000) and first trim (sell 1,000) with exact prices");
  ok(pj.lines.every((l) => /\d+\.\d\d/.test(l.when)) && !BANNED.test(tj), "every condition carries a price; no clichés");
  // 4f2. 止损已经被收盘确认跌破、当下又不在盘中：剧本说下一交易日开盘怎么做，不能再写“今天收盘”
  const deep = { code: "002081", shares: 2000, availableShares: 2000, lockedBuyShares: 0, cost: 5.2, lots: [{ ts: "2026-12-01 14:50", type: "ANCHOR", shares: 2000, priceCents: 520 }] };
  const dB = core.decide({ code: "002081", name: "金螳螂", bars: jtlBars, nowMs: T_NEXT_AUCTION, quote: { px: 4.42, pct: -0.4 }, holding: deep });
  const pB = core.playbook(dB);
  const lastC = jtlBars[jtlBars.length - 1].c;
  ok(dB.plan.state === "STOP_BREACH" && lastC < dB.levels.stop && !dB.live, "precondition: the last closed bar (" + lastC.toFixed(2) + ") is under the stop (" + dB.levels.stop.toFixed(2) + ") and no session is running");
  ok(!/今天收盘/.test(allText(pB)), "outside a session the script never says 'today's close': " + allText(pB).replace(/\n/g, " / "));
  ok(pB.lines[0].kind === "exit" && pB.lines[0].hit === true && pB.lines[0].slot === "OPEN30" && pB.lines[0].when.indexOf(lastC.toFixed(2)) >= 0 && pB.lines[0].when.indexOf(dB.levels.stop.toFixed(2)) >= 0 && /2,?000 股/.test(pB.lines[0].then), "close-confirmed breach → first line: sell all 2,000 in the opening 30 minutes, quoting the close and the stop, marked as already triggered");
  // 4f3. 盘中现价在止损线下方：照旧看今天的收盘
  const dL = core.decide({ code: "000034", name: "神州数码", bars: bars034, nowMs: T_INTRADAY, quote: { px: 25.59, pct: 2.2, live: true }, holding: { code: "000034", shares: 600, availableShares: 600, lockedBuyShares: 0, cost: 30, lots: [{ ts: "2026-12-03 10:15", type: "ANCHOR", shares: 600, priceCents: 3000 }] }, tape: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2 });
  const pL = core.playbook(dL);
  ok(dL.plan.state === "STOP_BREACH" && !!dL.live && /今天收盘仍在/.test(allText(pL)) && /今天收盘收回/.test(allText(pL)), "during the session the script still hinges on today's close");
  // 4g. 空仓观察 + 在买入区
  const pf = core.playbook(core.decide({ code: "000034", name: "神州数码", bars: bars034, nowMs: T_NEXT_AUCTION, quote: { px: 25.3, pct: 1 }, holding: null }));
  ok(pf.tag === "WATCH" && pf.lines.some((l) => l.kind === "buy" && /25\.08/.test(l.when) && /25\.70/.test(l.when)) && pf.lines.some((l) => /24\.06/.test(l.when + l.then)), "watchlist name: buy zone 25.08–25.70 and the stop that goes with it");
  // 4h. 日线没就绪 → 不出剧本
  const pu = core.playbook(core.decide({ code: "688008", name: "澜起科技", bars: [], nowMs: T_AFTER, quote: { px: 147.54 }, holding: null }));
  ok(pu.status === "UNVERIFIED" && pu.lines.length === 0 && /未核验/.test(pu.title), "no daily bars → no script, says 未核验");
}
// ---- 5. 状态图文档与代码同源 ----
{
  const gen = require(path.join(__dirname, "../scripts/gen_statechart.js"));
  const doc = fs.readFileSync(path.join(__dirname, "../docs/v10/statechart.md"), "utf8");
  ok(typeof gen.mermaid === "function" && /stateDiagram-v2/.test(gen.mermaid()), "statechart generator emits Mermaid");
  ok(doc.indexOf(gen.mermaid()) >= 0, "docs/v10/statechart.md contains exactly what the kernel's table generates (run: node scripts/gen_statechart.js --write)");
  core.LIFECYCLE.transitions.forEach((t) => ok(gen.mermaid().indexOf(t.from + " --> " + t.to) >= 0, "diagram has " + t.from + " → " + t.to));
}
console.log("[PASS] unit_lifecycle_playbook: " + n + " assertions");
