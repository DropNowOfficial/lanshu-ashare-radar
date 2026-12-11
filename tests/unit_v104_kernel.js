#!/usr/bin/env node
"use strict";
/* V10.4 · 买入区三处缺陷各钉成一条性质（在仓库内置的全部真实日线上逐日检查，不挑样本）：
 *   P1 假趋势：已收盘日线不足 50 根时算不出 MA50，任何一天都不许亮「买入」。
 *   P2 文案与代码一致：亮「买入」的那一天，最近一根收盘日线必须是缩量阳线，且现价没有跌破它的最低价；
 *      价格在买入区但少一项，就是「回踩观察」，标签点名缺的是哪一项。
 *   P3 大盘闸门：给了指数日线时，指数收在自己 20 日均线下方的日子不许亮「买入」；没给就写「未核验」，不拦。
 *   P4 没有未来函数：把信号日之后的个股日线和指数日线改得面目全非，之前的信号一个都不变。
 *   P5 回放、剧本、两行签名、条件单都认「回踩观察」，不会把它当成买入。 */
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const loadDataset = require("./helpers/load_dataset.js");
const { synthBars, confirmDip } = require("./helpers/synth_bars.js");
const SQ = globalThis.SwingQuantEngine;
const core = K.core;
const ds = loadDataset();
const NOW = Date.parse("2026-12-11T20:00:00+08:00");
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const OPTS = { mode: "SWING", closedBarsOnly: true, priceDecimals: 2 };
const codes = Object.keys(ds.stock_bars).filter((c) => ds.stock_bars[c].filter((b) => b.v > 0).length >= 60);
ok(codes.length >= 50, "the bundled dataset has at least 50 stocks with 60+ tradable bars (" + codes.length + ")");
const sse = ds.sse_bars;
ok(Array.isArray(sse) && sse.length >= 100, "the bundled dataset carries the index bars");
// 指数每一天是否在自己的 MA20 上方（独立于引擎再算一遍）
const mktOk = {};
sse.forEach((b, i) => {
  if (i < 19) return;
  let s = 0;
  for (let j = i - 19; j <= i; j++) s += sse[j].c;
  mktOk[b.d] = b.c >= s / 20;
});
const planAt = (code, bars, t, extra) => {
  const hist = bars.slice(0, t + 1);
  return SQ.computeUnifiedSwingPlan({ code: code, name: code, px: hist[t].c, ret1: 0 }, hist, null, null, Object.assign({}, OPTS, extra || {}));
};

// ---------- P1 + P2 + P3：逐股逐日 ----------
let seen = { early: 0, earlyInZone: 0, buy: 0, watch: 0, headwindWatch: 0, buyNoMarket: 0, missVol: 0, missCandle: 0 };
codes.forEach((code) => {
  const bars = ds.stock_bars[code].filter((b) => b.v > 0);
  for (let t = 20; t < bars.length; t++) {
    const p = planAt(code, bars, t, { marketBars: sse });
    const dc = p.dipCheck;
    ok(dc && typeof dc.confirmed === "boolean" && Array.isArray(dc.missing), code + " " + bars[t].d + ": every swing plan carries a dip check");
    if (t + 1 < 50) {
      seen.early++;
      ok(p.trendKnown === false && p.state !== "DIP_BUY", code + " " + bars[t].d + ": " + (t + 1) + " bars cannot prove an MA50 trend → never a buy (got " + p.state + ")");
      if (p.state === "DIP_WATCH") {
        seen.earlyInZone++;
        ok(/趋势未核验/.test(p.stateLabel), code + " " + bars[t].d + ": the watch label says the trend is unverified");
      }
      continue;
    }
    ok(p.trendKnown === true, code + " " + bars[t].d + ": 50+ bars → the trend is known");
    const last = bars[t],
      prev = bars[t - 1];
    let vs = 0;
    for (let i = t - 20; i < t; i++) vs += bars[i].v;
    const shrink = last.v <= vs / 20;
    const bull = last.c > last.o && last.c >= prev.c;
    if (p.state === "DIP_BUY") {
      seen.buy++;
      ok(shrink && bull, code + " " + last.d + ": a buy day is a shrinking-volume up candle (vol " + last.v + " vs avg " + Math.round(vs / 20) + ", o " + last.o + " c " + last.c + " prev " + prev.c + ")");
      ok(mktOk[last.d] === true && dc.market === "OK" && dc.marketDate === last.d, code + " " + last.d + ": a buy day has the index at or above its own MA20");
      ok(p.px >= p.buyLow && p.px <= p.buyHigh && dc.inZone && dc.confirmed && dc.missing.length === 0, code + " " + last.d + ": a buy day is inside the zone with nothing missing");
      ok(/缩量阳线/.test(p.actionHeadline) && p.actionHeadline.indexOf(last.d.slice(5)) >= 0, code + " " + last.d + ": the headline names the confirming candle's date");
    }
    if (p.state === "DIP_WATCH") {
      seen.watch++;
      ok(dc.inZone && !dc.confirmed && dc.missing.length >= 1 && p.badgeTone === "warn", code + " " + last.d + ": watch = in the zone with at least one item missing");
      ok(p.stateLabel === "回踩观察 · " + dc.missingText && /先不买/.test(p.actionHeadline), code + " " + last.d + ": the label lists exactly what is missing and the headline says not to buy");
      if (!shrink) {
        seen.missVol++;
        ok(/没有缩量/.test(p.stateLabel), code + " " + last.d + ": heavy volume is named");
      }
      if (!bull) {
        seen.missCandle++;
        ok(/没有收阳/.test(p.stateLabel), code + " " + last.d + ": a down candle is named");
      }
      if (mktOk[last.d] === false) {
        seen.headwindWatch++;
        ok(/大盘逆风/.test(p.stateLabel) && dc.market === "HEADWIND", code + " " + last.d + ": the index below its MA20 is named");
      }
      // 同一天不给指数日线：大盘那一项变成未核验，不再因为它拦
      const q = planAt(code, bars, t);
      ok(q.dipCheck.market === "UNKNOWN" && !/大盘逆风/.test(q.stateLabel), code + " " + last.d + ": no index bars → market is unverified, never called a headwind");
      if (q.state === "DIP_BUY") {
        seen.buyNoMarket++;
        ok(shrink && bull && mktOk[last.d] === false, code + " " + last.d + ": the only thing that held this day back was the index");
      }
    }
  }
});
ok(seen.early > 1000 && seen.earlyInZone > 50, "P1 was exercised on real bars (" + seen.early + " early days, " + seen.earlyInZone + " of them inside the zone)");
ok(seen.buy >= 20 && seen.watch >= 100, "P2 saw both confirmed buys and watches (" + seen.buy + " / " + seen.watch + ")");
ok(seen.missVol >= 20 && seen.missCandle >= 20 && seen.headwindWatch >= 20 && seen.buyNoMarket >= 1, "each missing item occurs in the real data " + JSON.stringify(seen));

// ---------- 现价跌破确认阳线的最低价 → 确认作废 ----------
{
  const bars = confirmDip(synthBars("2026-12-09", 80, 25.04, 1, { vol: 0.03, drift: 0 }));
  const last = bars[bars.length - 1];
  const at = (px) => SQ.computeUnifiedSwingPlan({ code: "000034", name: "合成", px: px, ret1: 0 }, bars, null, null, OPTS);
  const good = at(last.c);
  ok(good.state === "DIP_BUY" && good.dipCheck.holdLow === true, "synthetic confirmed dip at the close is a buy (" + good.state + " · " + good.stateLabel + ")");
  const under = at(Math.max(good.buyLow, last.l - 0.01));
  if (under.px < last.l && under.px >= under.buyLow) ok(under.state === "DIP_WATCH" && /跌破确认阳线低点/.test(under.stateLabel), "a live price under the confirming candle's low voids the confirmation");
  else ok(under.state !== "DIP_BUY" || under.px >= last.l, "below-low probe fell outside the zone; nothing to void");
  // 非 SWING 口径下，不足 50 根同样不许因为「MA50 拿 MA20 顶替」而亮买入
  const short = synthBars("2026-12-09", 40, 25.04, 3, { vol: 0.02, drift: 0 });
  const tac = SQ.computeUnifiedSwingPlan({ code: "000001", name: "合成", px: short[39].c, ret1: 0 }, short, null, null, { mode: "TACTICAL", closedBarsOnly: true });
  ok(tac.trendKnown === false && tac.state !== "DIP_BUY", "tactical mode on 40 closed bars: unknown trend is never a buy either (" + tac.state + ")");
}

// ---------- P5：回放、剧本、签名、条件单 ----------
let replayTrades = 0,
  earlySignals = 0;
codes.forEach((code) => {
  const bars = ds.stock_bars[code];
  const tradable = bars.filter((b) => b.v > 0);
  const idx = {};
  tradable.forEach((b, i) => (idx[b.d] = i));
  const r = core.replaySwing({ code: code, name: code, bars: bars, marketBars: sse, nowMs: NOW });
  if (r.status !== "OK") return;
  r.trades.forEach((t) => {
    replayTrades++;
    if (idx[t.sigDate] + 1 < 50) earlySignals++;
    ok(idx[t.sigDate] + 1 >= 50, code + ": replay signal on " + t.sigDate + " had " + (idx[t.sigDate] + 1) + " bars — entries need a real MA50");
    ok(mktOk[t.sigDate] === true, code + ": replay never enters on a day the index closed under its MA20 (" + t.sigDate + ")");
  });
});
ok(replayTrades >= 30 && earlySignals === 0, "the replay still trades, and none of its entries is a fake-trend one (" + replayTrades + " trades)");
{
  // 找一个真实的「大盘逆风 + 在买入区」的日子，核对剧本与签名
  let hit = null;
  for (const code of codes) {
    const bars = ds.stock_bars[code].filter((b) => b.v > 0);
    for (let t = 60; t < bars.length && !hit; t++) {
      const p = planAt(code, bars, t, { marketBars: sse });
      if (p.state === "DIP_WATCH" && p.dipCheck.market === "HEADWIND") hit = { code: code, bars: bars.slice(0, t + 1) };
    }
    if (hit) break;
  }
  ok(!!hit, "a real headwind-watch day exists in the dataset");
  const last = hit.bars[hit.bars.length - 1];
  const now = Date.parse(last.d + "T20:00:00+08:00");
  const d = core.decide({ code: hit.code, name: hit.code, bars: hit.bars, marketBars: sse, nowMs: now, quote: { px: last.c, pct: 0, live: false }, holding: null });
  ok(d.status === "OK" && d.zone === "DIP_WATCH" && d.tone === "warn" && /回踩观察/.test(d.zoneLabel), "decide() surfaces the watch state " + d.zoneLabel);
  const pb = core.playbook(d);
  const kinds = pb.lines.map((l) => l.kind);
  ok(kinds.indexOf("buy") < 0 && pb.lines.some((l) => l.kind === "avoid" && /大盘逆风/.test(l.then) && /不开新仓/.test(l.then)), "playbook under a headwind has no buy line, and one avoid line that says why " + JSON.stringify(pb.lines.map((l) => l.kind + ":" + l.then)));
  const sig = core.signature({ decision: d, catalysts: null, nowMs: now });
  ok(/还没确认/.test(sig.whyNow) && /先观察不买/.test(sig.whyNow), "the two-line signature says it is not confirmed: " + sig.whyNow);
  // 不给指数日线：剧本写明大盘未核验，买入条件点名「缩量阳线」
  const d2 = core.decide({ code: hit.code, name: hit.code, bars: hit.bars, nowMs: now, quote: { px: last.c, pct: 0, live: false }, holding: null });
  const pb2 = core.playbook(d2);
  ok(pb2.basis.some((x) => /大盘是否逆风未核验/.test(x)), "without index bars the playbook says the market check is unverified");
  ok(pb2.lines.some((l) => l.kind === "buy" && /收盘是缩量阳线/.test(l.when)), "the buy line's condition names the shrinking-volume up candle");
  // 条件单：回踩观察不生成买单，信号类型是 WATCH
  const P = require(path.join(__dirname, "../assets/conditional_order_planner.js"));
  const src = require("fs").readFileSync(path.join(__dirname, "../assets/conditional_order_planner.js"), "utf8");
  ok(/DIP_WATCH: "WATCH"/.test(src) && /state === "DIP_WATCH"\) return "[^"]*不生成低吸单/.test(src) && !!P, "the order planner maps the watch state to WATCH and refuses to stage a dip order");
}

// ---------- P4：没有未来函数（个股与指数都改掉未来） ----------
{
  const code = codes[0];
  const bars = ds.stock_bars[code].filter((b) => b.v > 0);
  const cut = 90;
  const wreck = (arr, from) => arr.map((b) => (b.d > from ? Object.assign({}, b, { o: b.o * 3, h: b.h * 3, l: b.l * 3, c: b.c * 3, v: b.v * 9 }) : b));
  const day = bars[cut].d;
  for (let t = 50; t <= cut; t++) {
    const a = planAt(code, bars, t, { marketBars: sse });
    const b = planAt(code, wreck(bars, day), t, { marketBars: wreck(sse, day) });
    ok(a.state === b.state && a.stateLabel === b.stateLabel && a.hardStop === b.hardStop && a.buyLow === b.buyLow, code + " " + bars[t].d + ": bars after " + day + " cannot change this day's plan");
  }
  const full = core.replaySwing({ code: code, name: code, bars: bars, marketBars: sse, nowMs: NOW });
  const part = core.replaySwing({ code: code, name: code, bars: bars.slice(0, cut + 1), marketBars: wreck(sse, day), nowMs: NOW });
  const done = part.trades.filter((t) => !t.open);
  done.forEach((t, i) => ok(JSON.stringify(t) === JSON.stringify(full.trades[i]), "prefix replay trade #" + (i + 1) + " is identical in the full replay even with the future index bars wrecked"));
  ok(part.status === "OK" && full.status === "OK", "both replays ran (" + done.length + " closed trades compared)");
}

console.log("=== V10.4 KERNEL SUITE PASSED: " + n + " assertions ===");
