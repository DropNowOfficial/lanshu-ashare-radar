#!/usr/bin/env node
"use strict";
/* V10.3 · 云端静默模拟盘（assets/paper_sim.js + 边缘 /api/paper + 定时结算）。
 *
 *   一、规则层（注入一个「读 K 线上标好的价位」的假内核，逐条钉死撮合规矩）：
 *       起点不补算、锁单早于开盘才成交、次日真实开盘价、单边 0.15%、100 股整手、科创板 200 股起步与权限、
 *       T+1、一字板、停牌、止损 / 减仓 / 到期三种离场、7% 止损距离、名额与现金、八成归档才起跑、
 *       数据没到就等、除权同比例调整、服务端不收任何客户端上传的持仓 / 委托 / 净值。
 *   二、回放层（真内核 + 真因子引擎 + 仓库内置的真实日线）：逐日结算 45 个交易日，
 *       每一笔成交价都等于当天的真实开盘价；把未来的 K 线提前塞给它，结果一个字都不变（零未来函数）。
 *   三、边缘层（_worker.js，Map 版 KV，上游 mock）：口令锁、版本锁、三个名额、幂等不写、
 *       定时任务逐日结算、上游全挂时等数据、账本键 acct:* 逐字节不动。
 * 全程不联网。 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("PAPER SIM ASSERTION FAILED: " + msg);
  passed++;
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps === undefined ? 0.011 : eps);

require(path.join(ROOT, "assets/swing_quant_engine.js"));
const K = require(path.join(ROOT, "assets/decision_kernel.js"));
const F = require(path.join(ROOT, "assets/factor_forge.js"));
const P = require(path.join(ROOT, "assets/paper_sim.js"));
const REAL = { kernel: K.core, engine: globalThis.SwingQuantEngine, forge: F.core };
const L = P.LIMITS;

function loadDataset() {
  const ctx = { window: {} };
  ctx.globalThis = ctx.window;
  vm.createContext(ctx);
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  Array.from(html.matchAll(/<script src="(data\/[^"]+\.js)"/g)).forEach((m) => vm.runInContext(fs.readFileSync(path.join(ROOT, m[1]), "utf8"), ctx));
  return ctx.window.RAW_DATASET;
}

/* ============================================================ 一、规则层 ============================================================ */
/* 假内核：价位直接读信号日那根 K 线上标好的 stop / buyHigh / trim；假引擎：K 线上 sig ≥ 1 就算「条件满足」。
 * 这样每一条撮合规矩都能用手算得出的数字来验。 */
const FAKE = {
  engine: {
    cleanTradableBars: (b) => b,
    computeStockFactors: (bars) => ({ RSV20: Number(bars[bars.length - 1].sig) || 0 }),
    evalFactorRule: (feat, rule) => (rule.op === ">=" ? feat[rule.factor] >= rule.val : feat[rule.factor] <= rule.val),
    FACTOR_COMBO_PRESETS: [],
  },
  kernel: {
    decide: (input) => {
      const b = input.bars[input.bars.length - 1];
      return { status: "OK", zone: b.zone || "BUY_ZONE", levels: { stop: b.stop === undefined ? b.c * 0.96 : b.stop, buyHigh: b.buyHigh === undefined ? b.c * 1.03 : b.buyHigh, trim1Low: b.trim === undefined ? b.c * 1.08 : b.trim, trim2Low: null, decimals: 2 } };
    },
    limitPct: (code) => (/^(688|689|30)/.test(code) ? 0.2 : 0.1),
  },
  forge: { parse: () => ({ ok: false }), lastValue: () => null, BUILTINS: [], TEMPLATES: [] },
};
const STRAT = { kind: "rules", name: "测试条件", rules: [{ factor: "RSV20", op: ">=", val: 1 }] };
// 70 个工作日：d[0] … d[69]
const DAYS = (() => {
  const out = [];
  for (let t = Date.UTC(2026, 5, 1); out.length < 70; t += 86400e3) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
})();
const after = (i, mins) => P.closeMs(DAYS[i]) + (mins === undefined ? 5 : mins) * 60000;
const UNI = ["600001", "600002", "600003", "600004", "600005", "600006", "688001"].map((code) => ({ code, name: "票" + code.slice(-3) }));
/* 一个可改写的小市场：默认每只票每天 开 10 / 高 10.2 / 低 9.9 / 收 10，没有信号 */
function market(base) {
  const px = base || {};
  const bars = {};
  UNI.forEach((u) => {
    const p = px[u.code] || 10;
    bars[u.code] = DAYS.map((d) => ({ d, o: p, h: +(p * 1.02).toFixed(2), l: +(p * 0.99).toFixed(2), c: p, v: 1e6 }));
  });
  const bench = DAYS.map((d, i) => ({ d, o: 4000, h: 4010, l: 3990, c: 4000 + i, v: 1e9 }));
  return {
    bars,
    bench,
    set(code, i, patch) {
      Object.assign(bars[code][i], patch);
      return this;
    },
    drop(code, i) {
      bars[code] = bars[code].filter((b) => b.d !== DAYS[i]);
      return this;
    },
    /* 截到第 i 天为止的行情（结算时刻 = 第 i 天收盘后 5 分钟，除非另给） */
    ctx(i, opt) {
      const o = opt || {};
      const now = o.nowMs === undefined ? after(i) : o.nowMs;
      const out = { nowMs: now, star688: o.star688 !== false, bench: { bars: bench.filter((b) => b.d <= DAYS[i]), asOfMs: now }, mkt: { bars: bench.filter((b) => b.d <= DAYS[i]) }, bars: {} };
      UNI.forEach((u) => {
        if (o.missing && o.missing.indexOf(u.code) >= 0) return;
        const upto = o.staleAt && o.staleAt[u.code] !== undefined ? o.staleAt[u.code] : i;
        out.bars[u.code] = { bars: bars[u.code].filter((b) => b.d <= DAYS[upto]), asOfMs: upto === i ? now : after(upto) };
      });
      return out;
    },
  };
}
/* confirm 不传 = 关掉「右侧确认」开关：下面的老用例守的是原来的因子直买口径；开关本身在 confirmLayer 里正反都测 */
function enrolled(capital, nowMs, strategy, confirm) {
  const e = P.enroll(P.emptyRecord("unit"), { strategy: strategy || STRAT, capital: capital || 100000, universe: UNI, confirmRightSide: confirm === true, nowMs: nowMs === undefined ? after(60) : nowMs }, FAKE);
  ok(e.ok, "enrol works: " + JSON.stringify(e.error || ""));
  return e.record;
}
const step = (rec, m, i, opt) => P.settle(rec, m.ctx(i, opt), FAKE);
const slot0 = (r) => r.record.slots[0];
const tradesOn = (s, i, side) => s.trades.filter((t) => t.d === DAYS[i] && (!side || t.side === side));
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.keys(o).forEach((k) => deepFreeze(o[k]));
  }
  return o;
}

function rulesLayer() {
  ok(L.SIDE_COST === 0.0015 && L.LOT === 100 && L.STAR_MIN_LOT === 200 && L.SLOTS === 3 && L.CAPITALS.join() === "50000,100000,200000" && L.DEFAULT_CAPITAL === 100000 && L.STOP_MAX_PCT === 7 && L.BENCH === "sh000300", "limits: 0.15% per side, 100-share lots (688: 200), 3 slots, 5/10/20 万, 7% stop, CSI 300 benchmark");
  ok(P.lots(2599, "600001") === 2500 && P.lots(99, "600001") === 0 && P.lots(199, "688001") === 0 && P.lots(250, "688001") === 200 && P.lots(100, "300001") === 100, "lots(): floor to 100; STAR board needs at least 200");
  ok(P.openMs("2026-06-02") === Date.UTC(2026, 5, 2, 1, 15) && P.closeMs("2026-06-02") === Date.UTC(2026, 5, 2, 7, 30) && P.bjStamp(Date.UTC(2026, 5, 2, 1, 15)) === "2026-06-02 09:15", "session clock is Beijing time: lock deadline 09:15, settle after 15:30");

  // ---------- 1. 起点：只记净值起点 + 锁第一批委托，不补做任何成交 ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3, trim: 10.8 });
    // 之前 60 天里也出过信号：报名之前的行情一概不补算
    m.set("600002", 40, { sig: 1 }).set("600002", 59, { sig: 1 });
    const rec = enrolled();
    const frozen = deepFreeze(JSON.parse(JSON.stringify(rec)));
    const r = P.settle(frozen, m.ctx(60), FAKE);
    const s = slot0(r);
    ok(r.changed && JSON.stringify(frozen) === JSON.stringify(rec), "settle() returns a new record and never mutates its input");
    ok(s.startDate === DAYS[60] && s.lastSettled === DAYS[60] && s.equity.length === 1 && s.equity[0].eq === 100000 && s.equity[0].bench === 4060 && s.benchBase === 4060, "baseline = the latest closed session; equity starts at capital, benchmark base recorded");
    ok(s.trades.length === 0 && s.positions.length === 0 && s.cash === 100000, "no back-filled trade: signals before enrolment are ignored");
    ok(s.pendingOrders.length === 1, "one locked order for tomorrow: " + s.pendingOrders.length);
    const o = s.pendingOrders[0];
    // 股数 = min( 100000×1% ÷ (10 − 9.6) = 2500, 100000×30% ÷ (10×1.0015) = 2995 ) → 2500
    ok(o.side === "BUY" && o.code === "600001" && o.shares === 2500 && o.signalDate === DAYS[60] && o.lockedAtMs === after(60) && o.stop === 9.6 && o.buyHigh === 10.3 && o.trim === 10.8 && o.refClose === 10, "the order is sized by 1% risk ÷ stop distance (2500 股) and carries the locked kernel levels");
    ok(/满足「测试条件」/.test(o.reason) && /止损 9\.60/.test(o.reason) && /距离 4\.0%/.test(o.reason) && /2500 股/.test(o.reason), "the order explains itself in plain Chinese: " + o.reason);

    // ---------- 2. 次日真实开盘价成交 + 单边 0.15% ----------
    m.set("600001", 61, { o: 10.1, h: 10.4, l: 10.0, c: 10.2 });
    const r2 = step(r.record, m, 61);
    const s2 = slot0(r2);
    const buy = tradesOn(s2, 61, "BUY")[0];
    ok(buy && buy.px === 10.1 && buy.shares === 2500 && near(buy.amount, 2500 * 10.1 * 1.0015) && near(s2.cash, 100000 - 2500 * 10.1 * 1.0015), "filled at the real next-session open 10.10 with 0.15% on top: " + JSON.stringify(buy && [buy.px, buy.amount, s2.cash]));
    ok(s2.positions.length === 1 && near(s2.positions[0].cost, 10.1 * 1.0015, 0.0002) && s2.positions[0].buyDate === DAYS[61] && s2.positions[0].stop === 9.6 && s2.positions[0].trim === 10.8 && s2.positions[0].days === 1, "the position keeps the stop / trim that were locked with the order");
    ok(near(s2.equity[1].eq, s2.cash + 2500 * 10.2) && s2.equity[1].bench === 4061 && s2.pendingOrders.length === 0, "marked to the close: equity = cash + shares × close");
    ok(/开盘价 10\.10 买入 2500 股/.test(buy.reason) && /含 0\.15% 费用/.test(buy.reason), "the fill reason names the open price and the fee: " + buy.reason.slice(-60));
    // ---------- 3. 幂等 ----------
    const again = step(r2.record, m, 61);
    ok(!again.changed && JSON.stringify(again.record) === JSON.stringify(r2.record) && again.report[0].settled.length === 0, "settling the same session twice changes nothing");
    const later = P.settle(r2.record, m.ctx(61, { nowMs: after(61, 600) }), FAKE);
    ok(!later.changed, "…also when the clock moved on but no new session closed");

    // ---------- 4. 止损离场：收盘破位 → 次日开盘卖；T+1 ----------
    m.set("600001", 62, { o: 10.0, h: 10.1, l: 9.4, c: 9.5 }).set("600001", 63, { o: 9.4, h: 9.6, l: 9.3, c: 9.5 });
    const r3 = step(r2.record, m, 62);
    const sell0 = slot0(r3).pendingOrders[0];
    ok(slot0(r3).pendingOrders.length === 1 && sell0.side === "SELL" && sell0.signalDate === DAYS[62] && /跌破硬止损 9\.60/.test(sell0.reason) && slot0(r3).positions.length === 1 && tradesOn(slot0(r3), 62).length === 0, "close 9.50 under the locked stop 9.60 → a SELL is locked for tomorrow, nothing is sold today");
    const r4 = step(r3.record, m, 63);
    const sell = tradesOn(slot0(r4), 63, "SELL")[0];
    ok(sell && sell.px === 9.4 && sell.shares === 2500 && near(sell.amount, 2500 * 9.4 * 0.9985) && near(sell.pnl, 2500 * 9.4 * 0.9985 - 2500 * 10.1 * 1.0015, 0.3) && sell.pnl < 0, "sold at the next open 9.40 minus 0.15%: " + JSON.stringify(sell && [sell.amount, sell.pnl]));
    ok(slot0(r4).positions.length === 0 && near(slot0(r4).cash, 100000 - 2500 * 10.1 * 1.0015 + 2500 * 9.4 * 0.9985, 0.02) && near(slot0(r4).equity[3].eq, slot0(r4).cash), "after the exit the slot is all cash; round trip cost 0.30% plus the price move");
    ok(/认错离场/.test(sell.reason) && /开盘价 9\.40 卖出/.test(sell.reason) && /亏 /.test(sell.reason), "the exit reason reads as a sentence: " + sell.reason);
    const sum = P.summary(slot0(r4));
    ok(sum.closed === 1 && sum.wins === 0 && sum.days === 3 && sum.retPct < 0 && near(sum.benchPct, (4063 / 4060 - 1) * 100, 0.01) && near(sum.excessPct, sum.retPct - sum.benchPct, 0.011) && sum.maxDrawdownPct > 0, "summary: return, CSI 300 return, excess and drawdown: " + JSON.stringify(sum));
  }

  // ---------- 5. 锁单必须早于成交日 09:15：晚了一律作废，不补做事后成交 ----------
  {
    const mk = () => market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3 }).set("600001", 61, { o: 10.1, c: 10.2 });
    // 第 61 天 10:15 才第一次结算（那时第 61 天还没收盘，起点仍是第 60 天）
    const lateNow = P.openMs(DAYS[61]) + 60 * 60000;
    const m = mk();
    const base = P.settle(enrolled(100000, lateNow), m.ctx(60, { nowMs: lateNow }), FAKE);
    ok(slot0(base).startDate === DAYS[60] && slot0(base).pendingOrders.length === 1 && slot0(base).pendingOrders[0].lockedAtMs === lateNow, "an order created at 10:15 on the fill day is stamped with that time");
    const r = step(base.record, m, 61);
    const v = tradesOn(slot0(r), 61)[0];
    ok(slot0(r).positions.length === 0 && slot0(r).cash === 100000 && v && v.side === "VOID" && /晚于 .* 09:15 开盘/.test(v.reason) && /不补做事后成交/.test(v.reason), "locked after the open → voided, no position, cash untouched: " + (v && v.reason));
    // 边界：早一毫秒就成交；刚好 09:15:00.000 不成交
    const edge = (lockedAt) => {
      const m2 = mk();
      const b = P.settle(enrolled(), m2.ctx(60), FAKE).record;
      b.slots[0].pendingOrders[0].lockedAtMs = lockedAt;
      return slot0(step(b, m2, 61));
    };
    ok(edge(P.openMs(DAYS[61]) - 1).positions.length === 1 && edge(P.openMs(DAYS[61])).positions.length === 0 && edge(null).positions.length === 0, "boundary: 09:14:59.999 fills, 09:15:00.000 does not, a missing lock stamp does not");
    // 补算多天：补算途中生成的委托，锁单时间是「现在」，赶不上已经过去的开盘
    const m3 = market().set("600001", 60, { sig: 1, stop: 9.6 }).set("600002", 61, { sig: 1, stop: 9.6 }).set("600001", 61, { o: 10.1, c: 10.1 });
    const b3 = P.settle(enrolled(), m3.ctx(60), FAKE).record;
    const r3 = P.settle(b3, m3.ctx(63), FAKE); // 一口气补第 61、62、63 天
    const s3 = slot0(r3);
    ok(r3.report[0].settled.join() === [DAYS[61], DAYS[62], DAYS[63]].join() && tradesOn(s3, 61, "BUY").length === 1 && tradesOn(s3, 61, "BUY")[0].code === "600001", "catching up three sessions: the order that was locked in time still fills at day 61's real open");
    ok(tradesOn(s3, 62, "BUY").length === 0 && tradesOn(s3, 62, "VOID").length === 1 && tradesOn(s3, 62, "VOID")[0].code === "600002", "…but the signal found while catching up (day 61) is not bought at day 62's open after the fact");
  }

  // ---------- 6. 开盘价的两道门：不高于止损不接，高于买入区上沿不追 ----------
  {
    const run = (bar) => {
      const m = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3 }).set("600001", 61, bar);
      return slot0(step(P.settle(enrolled(), m.ctx(60), FAKE).record, m, 61));
    };
    const low = run({ o: 9.6, h: 9.8, l: 9.5, c: 9.7 });
    ok(low.positions.length === 0 && /已经在止损线 9\.60 下方/.test(low.trades[0].reason), "open at the stop → not taken: " + low.trades[0].reason);
    const high = run({ o: 10.31, h: 10.5, l: 10.3, c: 10.4 });
    ok(high.positions.length === 0 && /高于买入区上沿 10\.30，不追高/.test(high.trades[0].reason), "open above the buy zone → not chased: " + high.trades[0].reason);
    ok(run({ o: 10.3, h: 10.5, l: 10.2, c: 10.4 }).positions.length === 1 && run({ o: 9.61, h: 9.8, l: 9.6, c: 9.7 }).positions.length === 1, "open exactly at the zone top, or one tick above the stop, is taken");
  }

  // ---------- 7. 一字涨停买不进；一字跌停卖不出就顺延；停牌不成交 ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 11.5 }).set("600001", 61, { o: 11, h: 11, l: 11, c: 11 });
    const s = slot0(step(P.settle(enrolled(), m.ctx(60), FAKE).record, m, 61));
    ok(s.positions.length === 0 && /一字涨停，开盘买不进/.test(s.trades[0].reason), "one-price limit-up: the buy is voided even though 11.00 is inside the zone");
    // 持仓遇到一字跌停
    const m2 = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3 }).set("600001", 61, { o: 10, c: 9.5 }).set("600001", 62, { o: 8.55, h: 8.55, l: 8.55, c: 8.55 }).set("600001", 63, { o: 8.2, h: 8.3, l: 8.0, c: 8.1 });
    let r = step(P.settle(enrolled(), m2.ctx(60), FAKE).record, m2, 61);
    ok(slot0(r).positions.length === 1 && slot0(r).pendingOrders[0].side === "SELL", "bought at day 61's open, closed under the stop the same day → SELL locked");
    r = step(r.record, m2, 62);
    ok(slot0(r).positions.length === 1 && tradesOn(slot0(r), 62).length === 0 && slot0(r).pendingOrders.filter((o) => o.side === "SELL").length === 1 && slot0(r).pendingOrders[0].signalDate === DAYS[61], "one-price limit-down: cannot sell, the same order carries over (not duplicated, not rewritten)");
    r = step(r.record, m2, 63);
    ok(slot0(r).positions.length === 0 && tradesOn(slot0(r), 63, "SELL")[0].px === 8.2, "sold at the first open that trades");
    // 停牌：买单作废；卖单顺延
    const m3 = market().set("600001", 60, { sig: 1, stop: 9.6 }).drop("600001", 61);
    const s3 = slot0(step(P.settle(enrolled(), m3.ctx(60), FAKE).record, m3, 61));
    ok(s3.positions.length === 0 && /停牌，没有开盘价/.test(s3.trades[0].reason), "suspended on the fill day: the buy is voided");
    const m4 = market().set("600001", 60, { sig: 1, stop: 9.6 }).set("600001", 61, { o: 10, c: 9.5 }).drop("600001", 62);
    let r4 = step(P.settle(enrolled(), m4.ctx(60), FAKE).record, m4, 61);
    r4 = step(r4.record, m4, 62);
    ok(slot0(r4).positions.length === 1 && slot0(r4).positions[0].days === 1 && slot0(r4).pendingOrders.length === 1 && near(slot0(r4).equity[2].eq, slot0(r4).cash + 2500 * 9.5), "suspended while holding: the SELL waits, the position is marked at its last close, holding days do not tick");
    r4 = step(r4.record, m4, 63);
    ok(slot0(r4).positions.length === 0 && tradesOn(slot0(r4), 63, "SELL").length === 1, "…and sells on the day it resumes");
  }

  // ---------- 8. T+1：当天买的当天不能卖（直接构造一笔同日卖单来验这条闸） ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6 });
    const rec = P.settle(enrolled(), m.ctx(60), FAKE).record;
    const s = rec.slots[0];
    s.pendingOrders = [{ id: "x1", side: "SELL", code: "600002", name: "票002", shares: 500, signalDate: DAYS[60], lockedAtMs: after(60), refClose: 10, stop: 9.6, buyHigh: null, trim: null, reason: "测试" }];
    s.positions = [{ code: "600002", name: "票002", shares: 500, cost: 10, entryPx: 10, buyDate: DAYS[61], days: 0, stop: 9.6, trim: 12, lastClose: 10, ref: { d: DAYS[60], c: 10 }, reason: "测试" }];
    const r = step(rec, m, 61);
    ok(slot0(r).positions.length === 1 && tradesOn(slot0(r), 61, "SELL").length === 0 && slot0(r).pendingOrders.some((o) => o.id === "x1"), "T+1: shares bought today cannot be sold today — the order carries to tomorrow");
    const r2 = step(r.record, m, 62);
    ok(slot0(r2).positions.length === 0 && tradesOn(slot0(r2), 62, "SELL").length === 1, "…and sells on T+1");
  }

  // ---------- 9. 减仓位离场、拿满 5 个交易日离场 ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3, trim: 10.8 }).set("600001", 61, { o: 10.1, c: 10.2 }).set("600001", 62, { o: 10.3, h: 10.9, c: 10.8 }).set("600001", 63, { o: 10.9, h: 11, l: 10.8, c: 10.9 });
    let r = step(P.settle(enrolled(), m.ctx(60), FAKE).record, m, 61);
    r = step(r.record, m, 62);
    ok(slot0(r).pendingOrders[0].side === "SELL" && /到达第一减仓位 10\.80，落袋/.test(slot0(r).pendingOrders[0].reason), "close at the locked first-trim level → take profit next open");
    r = step(r.record, m, 63);
    const t = tradesOn(slot0(r), 63, "SELL")[0];
    ok(t.px === 10.9 && t.pnl > 0 && /赚 /.test(t.reason) && P.summary(slot0(r)).wins === 1, "sold at 10.90, a winning round trip after fees: " + t.pnl);
    // 到期：第 61 天买入，持有第 61–65 共 5 个交易日，第 65 天收盘出信号，第 66 天开盘卖
    const m2 = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3, trim: 12 });
    let h = P.settle(enrolled(), m2.ctx(60), FAKE);
    for (let i = 61; i <= 64; i++) h = step(h.record, m2, i);
    ok(slot0(h).positions[0].days === 4 && slot0(h).pendingOrders.length === 0, "four sessions held: still in");
    h = step(h.record, m2, 65);
    ok(slot0(h).pendingOrders.length === 1 && /已经拿满 5 个交易日，到期离场/.test(slot0(h).pendingOrders[0].reason), "fifth session: horizon exit locked");
    h = step(h.record, m2, 66);
    ok(slot0(h).positions.length === 0 && tradesOn(slot0(h), 66, "SELL").length === 1, "sold at the sixth session's open");
  }

  // ---------- 10. 科创板：权限 + 一手 200 股 ----------
  {
    const mk = () => market({ 688001: 50 }).set("688001", 60, { sig: 1, stop: 48, buyHigh: 51.5 });
    const no = slot0(P.settle(enrolled(), mk().ctx(60, { star688: false }), FAKE));
    ok(no.pendingOrders.length === 0 && no.lastNotes.star === 1, "no STAR permission → the 688 signal is skipped and counted");
    const yes = slot0(P.settle(enrolled(), mk().ctx(60), FAKE));
    // min(1000 ÷ 2 = 500, 30000 ÷ 50.075 = 599) → 500
    ok(yes.pendingOrders.length === 1 && yes.pendingOrders[0].shares === 500, "with permission: 500 shares (≥ 200, multiple of 100)");
    // 权限在锁单之后被收回：成交时再核一次
    const m = mk();
    const b = P.settle(enrolled(), m.ctx(60), FAKE).record;
    const revoked = slot0(step(b, m, 61, { star688: false }));
    ok(revoked.positions.length === 0 && /没有科创板（688）权限/.test(revoked.trades[0].reason), "permission revoked before the open → the locked 688 order is voided");
    // 算出来只有 100 股：科创板不够一手
    const small = slot0(P.settle(enrolled(), market({ 688001: 200, 600001: 200 }).set("688001", 60, { sig: 1, stop: 190, buyHigh: 206 }).set("600001", 60, { sig: 1, stop: 190, buyHigh: 206 }).ctx(60), FAKE));
    ok(small.pendingOrders.length === 1 && small.pendingOrders[0].code === "600001" && small.pendingOrders[0].shares === 100 && small.lastNotes.noLot === 1, "risk sizing gives 100 shares: fine on the main board, not a full lot on the STAR board");
  }

  // ---------- 11. 内核价位过滤：止损距离 ≤ 7%，收盘必须在止损上方、买入区上沿以内 ----------
  {
    const m = market()
      .set("600001", 60, { sig: 1, stop: 9.29, buyHigh: 10.3 }) // 7.1% → 太远
      .set("600002", 60, { sig: 1, stop: 9.3, buyHigh: 10.3 }) // 7.0% → 可以
      .set("600003", 60, { sig: 1, stop: 9.6, buyHigh: 9.99 }) // 收盘高于买入区上沿
      .set("600004", 60, { sig: 1, stop: 10, buyHigh: 10.3 }) // 收盘不高于止损
      .set("600005", 60, { sig: 1, stop: 9.6, buyHigh: 10.3, zone: "VETO_TRAP" }); // 内核一票否决
    const s = slot0(P.settle(enrolled(), m.ctx(60), FAKE));
    ok(s.pendingOrders.length === 1 && s.pendingOrders[0].code === "600002" && s.lastNotes.tooFar === 1 && s.lastNotes.noZone === 3 && s.lastNotes.picked === 5, "only the signal with a stop within 7% and a close inside the buy zone becomes an order: " + JSON.stringify(s.lastNotes));
    // 1000 ÷ 0.7 = 1428 → 1400 股
    ok(s.pendingOrders[0].shares === 1400 && /距离 7\.0%/.test(s.pendingOrders[0].reason), "7.0% stop → 1400 shares so that the loss at the stop is ≤ 1% of capital");
    ok(s.pendingOrders.every((o) => o.shares * (o.refClose - o.stop) <= s.capital * 0.01 + 1e-6 && o.shares * o.refClose * 1.0015 <= s.capital * 0.3 + 1e-6), "per-order risk ≤ 1% of capital and size ≤ 30% of capital");
  }

  // ---------- 12. 名额 4 个；已持有 / 已挂单的不重复买；现金不够就少买或作废 ----------
  {
    const m = market();
    ["600001", "600002", "600003", "600004", "600005", "600006"].forEach((c) => m.set(c, 60, { sig: 1, stop: 9.6, buyHigh: 10.3, trim: 12 }).set(c, 61, { sig: 1, stop: 9.6, buyHigh: 10.3, trim: 12 }));
    const b = P.settle(enrolled(50000), m.ctx(60), FAKE);
    const s0 = slot0(b);
    // 5 万本金：min(500 ÷ 0.4 = 1250, 15000 ÷ 10.015 = 1497) → 1200 股 ≈ 12018 元一只
    ok(s0.pendingOrders.length === 4 && s0.pendingOrders.map((o) => o.code).join() === "600001,600002,600003,600004" && s0.pendingOrders.every((o) => o.shares === 1200), "six signals, four seats: the first four in universe order, 1200 shares each");
    const r = step(b.record, m, 61);
    const s = slot0(r);
    ok(s.positions.length === 4 && s.cash >= 0 && near(s.cash, 50000 - 4 * 1200 * 10 * 1.0015, 0.05), "all four fill; cash stays non-negative: " + s.cash);
    ok(s.pendingOrders.length === 0, "seats are full: day 61's signals on the other two are not queued");
    // 现金不够：把现金压到只够 300 股
    const b2 = P.settle(enrolled(50000), m.ctx(60), FAKE).record;
    b2.slots[0].cash = 15500;
    const s2 = slot0(step(b2, m, 61));
    const buys = tradesOn(s2, 61, "BUY"), voids = tradesOn(s2, 61, "VOID");
    ok(buys.length === 2 && buys[0].shares === 1200 && buys[1].shares === 300 && voids.length === 2 && /不够买一手/.test(voids[0].reason) && s2.cash >= 0 && s2.cash < 1002, "short of cash: the second order is cut to the affordable lot (300), the rest are voided; cash never goes negative: " + s2.cash);
  }

  // ---------- 13. 股票池归档不到八成不起跑；到齐后才定起点 ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6 });
    const w = P.settle(enrolled(), m.ctx(60, { missing: ["600004", "600005", "600006"] }), FAKE); // 4 / 7
    ok(!slot0(w).startDate && slot0(w).equity.length === 0 && slot0(w).pendingOrders.length === 0 && /已到 4 \/ 7 只/.test(slot0(w).waiting.why) && slot0(w).waiting.codes.join() === "600004,600005,600006", "4 of 7 archives → wait, name what is missing: " + slot0(w).waiting.why);
    const w2 = P.settle(w.record, m.ctx(60, { missing: ["600005", "600006"] }), FAKE); // 5 / 7 < ceil(5.6)=6
    ok(!slot0(w2).startDate, "5 of 7 is still under 80%");
    const go = P.settle(w2.record, m.ctx(61, { missing: ["600006"] }), FAKE); // 6 / 7，而且已经过了一天
    ok(slot0(go).startDate === DAYS[61] && slot0(go).waiting === null && slot0(go).trades.length === 0, "6 of 7 → starts, and the start is the session at that moment (day 61), not the day of enrolment");
    const nb = P.settle(enrolled(), Object.assign(m.ctx(60), { bench: { bars: [] } }), FAKE);
    ok(!slot0(nb).startDate && /沪深300/.test(slot0(nb).waiting.why), "no CSI 300 bars → wait");
    ok(P.settle(enrolled(), m.ctx(60), { kernel: FAKE.kernel }).changed === false, "engines missing → nothing happens");
  }

  // ---------- 14. 持仓 / 委托的当日数据没到：等，不拿旧价硬算 ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6 }).set("600001", 61, { o: 10.1, c: 10.2 }).set("600001", 62, { o: 10.2, c: 10.3 });
    const b = P.settle(enrolled(), m.ctx(60), FAKE);
    const w = step(b.record, m, 61, { staleAt: { 600001: 60 } });
    ok(slot0(w).lastSettled === DAYS[60] && slot0(w).positions.length === 0 && slot0(w).equity.length === 1 && slot0(w).waiting && slot0(w).waiting.codes.join() === "600001" && /不拿旧价硬算/.test(slot0(w).waiting.why), "the ordered stock's day-61 bar has not arrived → the whole session waits");
    const c = step(w.record, m, 62);
    ok(c.report[0].settled.length === 2 && tradesOn(slot0(c), 61, "BUY")[0].px === 10.1 && slot0(c).equity.length === 3 && slot0(c).waiting === null, "when the data arrives both sessions settle in order; the fill still uses day 61's real open");
  }

  // ---------- 15. 除权：前复权价整体下移，成本 / 止损同比例调整，差额按现金等价补回 ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3, trim: 12 }).set("600001", 61, { o: 10, c: 10 });
    const b = step(P.settle(enrolled(), m.ctx(60), FAKE).record, m, 61);
    const before = slot0(b);
    // 第 62 天除权 10%：整条前复权序列（含历史）乘 0.9
    m.bars["600001"].forEach((x) => { ["o", "h", "l", "c"].forEach((k) => (x[k] = +(x[k] * 0.9).toFixed(4))); if (x.stop) x.stop *= 0.9; });
    const r = step(b.record, m, 62);
    const s = slot0(r);
    const adj = tradesOn(s, 62, "ADJ")[0];
    ok(adj && near(adj.amount, 2500 * 10 * 0.1) && /除权除息/.test(adj.reason) && /下调 10\.00%/.test(adj.reason), "an ADJ line records the cash equivalent: " + (adj && adj.reason));
    ok(near(s.positions[0].stop, 9.6 * 0.9, 0.0002) && near(s.positions[0].cost, before.positions[0].cost * 0.9, 0.0002) && near(s.positions[0].trim, 12 * 0.9, 0.0002), "stop, cost and trim move by the same factor");
    ok(near(s.equity[2].eq, before.equity[1].eq, 0.02) && s.pendingOrders.length === 0, "equity is continuous across the ex-date (no fake 10% loss, no fake stop-out)");
    // 已锁的买单也跟着挪
    const m2 = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3 });
    const b2 = P.settle(enrolled(), m2.ctx(60), FAKE);
    m2.bars["600001"].forEach((x) => ["o", "h", "l", "c"].forEach((k) => (x[k] = +(x[k] * 0.9).toFixed(4))));
    const s2 = slot0(step(b2.record, m2, 61));
    ok(s2.positions.length === 1 && near(s2.positions[0].stop, 8.64, 0.0002) && s2.trades[0].px === 9, "a locked buy order is rescaled too: fills at the adjusted open 9.00 with stop 8.64");
  }

  // ---------- 16. 报名：只认「跟跑什么、多少本金、哪些股票」 ----------
  {
    const e = P.enroll(P.emptyRecord("unit"), { strategy: STRAT, capital: 123456, universe: UNI, nowMs: after(60), cash: 9e9, positions: [{ code: "600001", shares: 1e6 }], pendingOrders: [{ side: "BUY" }], equity: [{ d: "2020-01-01", eq: 9e9 }], trades: [{ side: "SELL", pnl: 9e9 }], startDate: "2020-01-01" }, FAKE);
    ok(e.ok && e.slot.capital === 100000 && e.slot.cash === 100000 && e.slot.positions.length === 0 && e.slot.pendingOrders.length === 0 && e.slot.equity.length === 0 && e.slot.trades.length === 0 && e.slot.startDate === null, "forged cash / positions / orders / equity / history in the request are ignored; odd capital falls back to 10 万");
    const u = P.sanitizeUniverse([{ code: "600001", name: "正常" }, { code: "600001", name: "重复" }, { code: "000300", name: "指数也是 00 开头" }, { code: "830001", name: "北交所" }, { code: "510300", name: "基金" }, { code: "600002", name: "*ST 某某" }, { code: "30000", name: "少一位" }, "300001", { code: "688001", name: "<b>科创</b>" }]);
    ok(u.map((x) => x.code).join() === "600001,000300,300001,688001" && u[3].name === "b科创/b", "universe: six-digit 沪深 A-share codes only, no dupes, no ST, names stripped of markup: " + JSON.stringify(u));
    ok(P.sanitizeUniverse(Array.from({ length: 40 }, (_, i) => String(600100 + i))).length === 24, "universe is capped at 24");
    ok(P.enroll(P.emptyRecord("u"), { strategy: STRAT, universe: UNI.slice(0, 4), nowMs: 1 }, FAKE).error === "universe_too_small" && P.enroll(P.emptyRecord("u"), { strategy: STRAT, universe: UNI }, FAKE).error === "no_clock", "needs at least five stocks and a clock");
    const badS = (s) => P.enroll(P.emptyRecord("u"), { strategy: s, universe: UNI, nowMs: 1 }, REAL);
    ok(badS({ kind: "preset", id: "nope" }).error === "invalid_strategy" && badS({ kind: "builtin", id: "nope" }).error === "invalid_strategy" && badS({ kind: "template", id: "nope" }).error === "invalid_strategy" && badS({ kind: "wat" }).error === "invalid_strategy" && badS(null).error === "invalid_strategy", "unknown strategies are refused");
    ok(badS({ kind: "custom", name: "坏公式", expr: "close.constructor('return process')()" }).error === "invalid_strategy" && badS({ kind: "custom", name: "坏公式", expr: "eval(close)" }).error === "invalid_strategy", "a custom factor must pass the formula whitelist (no property access, no unknown functions)");
    ok(badS({ kind: "rules", rules: [{ factor: "HACK", op: ">=", val: 1 }] }).error === "invalid_strategy" && badS({ kind: "rules", rules: [{ factor: "RSV20", op: "==", val: 1 }] }).error === "invalid_strategy" && badS({ kind: "rules", rules: [] }).error === "invalid_strategy", "rule sets only take the ten built-in factors and ≤ / ≥ / between");
    // 内置战法 / 模板的条件和公式以服务端代码里的为准
    const pre = badS({ kind: "preset", id: "box_dip_cmf", rules: [{ factor: "RSV20", op: ">=", val: -999 }], name: "<img>" });
    ok(pre.ok && JSON.stringify(pre.slot.strategy.rules) === JSON.stringify(REAL.engine.FACTOR_COMBO_PRESETS.find((p) => p.id === "box_dip_cmf").rules) && !/[<>]/.test(pre.slot.name), "a preset's rules come from the server-side table, not from the request");
    const tp = badS({ kind: "template", id: F.core.TEMPLATES[0].id, expr: "close*0" });
    ok(tp.ok && tp.slot.strategy.expr === F.core.TEMPLATES[0].expr, "a template's formula comes from the server-side table too");
    const lg = F.core.legoCompose({ what: "resilient", win: 10, ref: "hs300" });
    const cu = badS({ kind: "custom", name: lg.name, expr: lg.expr, dir: lg.dir });
    ok(cu.ok && cu.slot.strategy.expr === lg.expr && cu.slot.strategy.kind === "custom", "a Lego-composed factor enrols as a custom strategy");
    // 三个名额
    let rec = P.emptyRecord("u");
    for (let i = 0; i < 3; i++) rec = P.enroll(rec, { strategy: STRAT, universe: UNI, nowMs: after(60) }, FAKE).record;
    ok(rec.slots.length === 3 && new Set(rec.slots.map((s) => s.id)).size === 3, "three slots, distinct ids even when enrolled in the same second");
    const full = P.enroll(rec, { strategy: STRAT, universe: UNI, nowMs: after(60) }, FAKE);
    ok(!full.ok && full.error === "slots_full" && /最多同时跟跑 3 个/.test(full.hint), "the fourth is refused: " + full.hint);
    const rm = P.remove(rec, rec.slots[1].id);
    ok(rm.ok && rm.record.slots.length === 2 && rec.slots.length === 3 && P.remove(rec, "nope").error === "not_found", "remove() drops exactly one slot and leaves its input alone");
    const sy = P.symbolsOf({ slots: [{ positions: [{ code: "600001" }], pendingOrders: [{ code: "600002" }], universe: [{ code: "600001" }, { code: "600003" }] }] });
    ok(sy.held.join() === "600001,600002" && sy.all.join() === "600001,600002,600003", "symbolsOf(): held first, then the universe");
  }

  // ---------- 17. 导出给 QMT / PTrade 的策略契约 ----------
  {
    const m = market().set("600001", 60, { sig: 1, stop: 9.6, buyHigh: 10.3 });
    const s = slot0(P.settle(enrolled(), m.ctx(60), FAKE));
    const c = P.exportContract(s, REAL);
    ok(c.schema === "guanchao.paper.contract/v1" && c.capital === 100000 && c.universe.length === 7 && c.strategy.rules.length === 1 && c.strategy.kindLabel === "自定条件" && c.strategy.ast === null, "contract: schema, capital, universe, rules");
    ok(c.sizing.boardLot === 100 && c.sizing.starBoardMinLot === 200 && c.sizing.riskPerTradePctOfCapital === 1 && c.sizing.maxStopDistancePct === 7 && c.sizing.maxPositions === 4 && c.costs.perSidePct === 0.15 && c.costs.roundTripPct === 0.3 && c.timing.tPlus1 === true && c.benchmark.symbol === "sh000300", "contract: board lot, 1% risk, 7% stop, 0.15% per side, T+1, CSI 300");
    ok(c.exit.map((x) => x.rule).join() === "hard_stop,first_trim,horizon" && c.exit[2].sessions === 5 && c.pendingOrders.length === 1 && /北京时间$/.test(c.pendingOrders[0].lockedAt) && /不构成投资建议/.test(c.disclaimer), "contract: three exits, locked orders with their Beijing lock time, disclaimer");
    const lg = F.core.legoCompose({ what: "dip_floor", win: 5, ref: "self" });
    const cs = P.exportContract(P.enroll(P.emptyRecord("u"), { strategy: { kind: "custom", name: lg.name, expr: lg.expr, dir: lg.dir }, universe: UNI, nowMs: 1 }, REAL).slot, REAL);
    ok(cs.strategy.expr === lg.expr && cs.strategy.ast && typeof cs.strategy.ast === "object" && /前 20%/.test(cs.entry.select), "a formula strategy exports its expression and its AST");
    ok(JSON.stringify(c).indexOf("http") < 0, "the contract carries no URL");
  }
}

/* ============================================================ 二、回放层 ============================================================ */
/* 「叠加大盘 MA20 与缩量阳线确认」开关：开 = 只有内核亮 DIP_BUY 才出买单；关或旧槽位 = 原来的因子直买 */
function confirmLayer() {
  const base = { strategy: STRAT, capital: 100000, universe: UNI, nowMs: after(60) };
  const on = P.enroll(P.emptyRecord("unit"), base, FAKE);
  const off = P.enroll(P.emptyRecord("unit"), Object.assign({ confirmRightSide: false }, base), FAKE);
  ok(on.ok && on.slot.confirmRightSide === true, "the switch is ON by default when enrolling");
  ok(off.ok && off.slot.confirmRightSide === false, "it is off only when the request says false");
  ok(P.enroll(P.emptyRecord("unit"), Object.assign({ confirmRightSide: "no" }, base), FAKE).slot.confirmRightSide === true && P.enroll(P.emptyRecord("unit"), Object.assign({ confirmRightSide: 0 }, base), FAKE).slot.confirmRightSide === true, "anything but a literal false keeps it on");
  const legacy = JSON.parse(JSON.stringify(off.record));
  delete legacy.slots[0].confirmRightSide; // V10.3 存下来的槽位没有这个字段
  /* 第 61 天三只票同时被因子选中：一只内核已确认、一只「回踩观察」、一只老内核的普通买入区状态 */
  const m = market();
  m.set("600001", 61, { sig: 1, zone: "DIP_BUY" }).set("600002", 61, { sig: 1, zone: "DIP_WATCH" }).set("600003", 61, { sig: 1, zone: "CHANNEL_HOLD" });
  const seen = [];
  const SPY = Object.assign({}, FAKE, { kernel: Object.assign({}, FAKE.kernel, { decide: (input) => (seen.push(input.marketBars), FAKE.kernel.decide(input)) }) });
  const run = (rec) => P.settle(P.settle(rec, m.ctx(60), SPY).record, m.ctx(61), SPY).record.slots[0];
  const sOn = run(on.record);
  const buys = (x) => x.pendingOrders.filter((o) => o.side === "BUY").map((o) => o.code).sort().join(",");
  ok(buys(sOn) === "600001" && sOn.lastNotes.unconfirmed === 2 && sOn.lastNotes.picked === 3, "ON: only the DIP_BUY stock gets an order; the watch and plain-zone picks are counted as unconfirmed: " + buys(sOn) + " " + JSON.stringify(sOn.lastNotes));
  ok(/内核已确认（缩量阳线、大盘不逆风）/.test(sOn.pendingOrders[0].reason), "ON: the order says why it was allowed");
  ok(seen.length === 3 && seen.every((b) => Array.isArray(b) && b.length === 62 && b[b.length - 1].d === DAYS[61]), "ON: the kernel is given the index bars up to the signal day and not one bar more");
  seen.length = 0;
  const sOff = run(off.record);
  ok(buys(sOff) === "600001,600002,600003" && sOff.lastNotes.unconfirmed === 0, "OFF: the original behaviour, every pick inside the zone is bought: " + buys(sOff));
  ok(seen.length === 3 && seen.every((b) => b === null) && !/内核已确认/.test(sOff.pendingOrders[0].reason), "OFF: no index bars are handed over and the reason does not claim a confirmation");
  const sOld = run(legacy);
  ok(sOld.confirmRightSide === undefined && buys(sOld) === "600001,600002,600003", "a slot stored before the switch existed keeps buying the old way and is not silently migrated: " + buys(sOld));
  /* 开关不改出场、不改价位：同一只确认过的票，开和关锁定的止损、上沿、股数一模一样 */
  const a = sOn.pendingOrders[0],
    b = sOff.pendingOrders.find((o) => o.code === "600001");
  ok(a.stop === b.stop && a.buyHigh === b.buyHigh && a.trim === b.trim && a.shares === b.shares && a.refClose === b.refClose, "the switch filters entries only: levels and size are identical");
  /* STOP_BREACH / VETO_TRAP 两种口径都不买 */
  const m2 = market().set("600001", 61, { sig: 1, zone: "VETO_TRAP" }).set("600002", 61, { sig: 1, zone: "STOP_BREACH" });
  const run2 = (rec) => P.settle(P.settle(rec, m2.ctx(60), FAKE).record, m2.ctx(61), FAKE).record.slots[0];
  ok(run2(on.record).pendingOrders.length === 0 && run2(off.record).pendingOrders.length === 0 && run2(off.record).lastNotes.noZone === 2, "veto and stop-breach days are refused with the switch on or off");
  const cOn = P.exportContract(sOn, FAKE),
    cOff = P.exportContract(sOff, FAKE);
  ok(cOn.confirmRightSide === true && /DIP_BUY/.test(cOn.entry.filter[0]) && /缩量阳线/.test(cOn.entry.filter[0]) && /20 日均线/.test(cOn.entry.filter[0]), "the exported contract states the confirmation rule when the switch is on");
  ok(cOff.confirmRightSide === false && !cOff.entry.filter.some((t) => /DIP_BUY/.test(t)) && cOn.entry.filter.length === cOff.entry.filter.length + 1 && P.exportContract(sOld, FAKE).confirmRightSide === false, "and does not claim it when the switch is off or absent");
}
function replayLayer(ds) {
  const bench = ds.stock_bars["000300"];
  const uni = ds.watchlist.filter((w) => /^(00|30|60|68)\d{4}$/.test(w.code) && ds.stock_bars[w.code] && w.code !== "000300").slice(0, 24).map((w) => ({ code: w.code, name: w.name }));
  ok(bench.length >= 120 && uni.length === 24, "built-in data: CSI 300 and a 24-stock universe");
  const dates = bench.map((b) => b.d);
  const N = 45;
  const i0 = dates.length - N;
  const zoneSeen = { strict: [], legacy: [] };
  function replay(strategy, star, peek, confirm) {
    const e = P.enroll(P.emptyRecord("replay"), { strategy, capital: 100000, universe: uni, confirmRightSide: confirm === true, nowMs: P.closeMs(dates[i0]) + 5 * 60000 }, REAL);
    ok(e.ok, "enrol " + strategy.kind + ":" + (strategy.id || strategy.name));
    let rec = e.record;
    for (let i = i0; i < dates.length; i++) {
      const D = dates[i];
      const now = P.closeMs(D) + 5 * 60000;
      const cut = (bars) => (peek ? bars : bars.filter((b) => b.d <= D));
      const bars = {};
      uni.forEach((u) => (bars[u.code] = { bars: cut(ds.stock_bars[u.code]), asOfMs: now }));
      const ctx = { nowMs: now, star688: star, bench: { bars: cut(bench), asOfMs: now }, mkt: { bars: cut(ds.sse_bars) }, bars };
      const r = P.settle(rec, ctx, REAL);
      /* 当天新锁定的买单，在同一天的图表（内核 + 指数日线）上是什么状态 */
      if (!peek)
        r.record.slots[0].pendingOrders.filter((o) => o.side === "BUY" && o.signalDate === D).forEach((o) => {
          const hist = cut(ds.stock_bars[o.code]);
          const dec = K.core.decide({ code: o.code, name: o.name, bars: hist, marketBars: cut(ds.sse_bars), nowMs: P.closeMs(D) + 60000, quote: { px: hist[hist.length - 1].c } }, { engine: REAL.engine });
          zoneSeen[confirm ? "strict" : "legacy"].push(dec.zone);
          if (confirm) ok(dec.zone === "DIP_BUY" && /内核已确认/.test(o.reason), "switch on: " + o.code + " bought on " + D + " only because the chart says DIP_BUY (got " + dec.zone + ")");
        });
      ok(r.report[0].settled.length === 1 && r.report[0].settled[0] === D, "one session settled per day: " + D);
      ok(!P.settle(r.record, ctx, REAL).changed, "idempotent on " + D);
      rec = r.record;
      const s = rec.slots[0];
      ok(s.cash >= 0 && s.positions.length <= L.MAX_POS && near(s.equity[s.equity.length - 1].eq, s.cash + s.positions.reduce((a, p) => a + p.shares * p.lastClose, 0), 0.02), "cash ≥ 0, ≤ 4 positions, equity = cash + holdings on " + D);
      ok(s.pendingOrders.every((o) => o.lockedAtMs === now || o.lockedAtMs < now) && s.pendingOrders.filter((o) => o.side === "BUY").every((o) => o.signalDate === D && o.shares % 100 === 0 && (o.refClose - o.stop) / o.refClose <= 0.07 + 1e-9 && o.refClose <= o.buyHigh && (star || !/^688/.test(o.code))), "locked buy orders: whole lots, stop within 7%, inside the buy zone, 688 only with permission on " + D);
    }
    return rec.slots[0];
  }
  const barOf = (code, d) => ds.stock_bars[code].find((b) => b.d === d);
  const lg = F.core.legoCompose({ what: "resilient", win: 5, ref: "hs300" });
  const cases = [
    ["preset", { kind: "preset", id: "box_dip_cmf" }, true],
    ["builtin", { kind: "builtin", id: "CMF20" }, false],
    ["template", { kind: "template", id: F.core.TEMPLATES[0].id }, true],
    ["lego", { kind: "custom", name: lg.name, expr: lg.expr, dir: lg.dir }, true],
  ];
  let fills = 0;
  cases.forEach(([tag, strategy, star]) => {
    /* 开关打开再跑一遍同样的 45 天：每一张买单都在 replay() 里逐张对过图表状态 */
    const strict = replay(strategy, star, false, true);
    ok(strict.confirmRightSide === true && strict.equity.length === N && strict.lastNotes && typeof strict.lastNotes.unconfirmed === "number", tag + ": the confirmed replay runs the same sessions and counts what it skipped");
    const s = replay(strategy, star, false);
    ok(s.confirmRightSide === false, tag + ": the legacy replay really runs with the switch off");
    ok(s.startDate === dates[i0] && s.equity.length === N && s.equity[0].eq === 100000 && s.trades.every((t) => t.d > s.startDate), tag + ": starts at capital, one equity point per session, no trade on or before the start date");
    const open = {};
    s.trades.forEach((t) => {
      if (t.side !== "BUY" && t.side !== "SELL") return;
      fills++;
      const bar = barOf(t.code, t.d);
      ok(bar && t.px === Number(bar.o), tag + ": " + t.side + " " + t.code + " on " + t.d + " at the real open " + (bar && bar.o) + " (got " + t.px + ")");
      ok(t.shares % 100 === 0 && t.shares >= (/^688/.test(t.code) ? 200 : 100), tag + ": whole lots (" + t.shares + ")");
      if (t.side === "BUY") {
        ok(near(t.amount, t.shares * t.px * 1.0015) && !open[t.code], tag + ": buy cost includes 0.15%; no doubling up on " + t.code);
        open[t.code] = t.d;
      } else {
        ok(near(t.amount, t.shares * t.px * 0.9985) && open[t.code] && open[t.code] < t.d, tag + ": sell proceeds minus 0.15%; sold strictly after the buy date (T+1)");
        delete open[t.code];
      }
      ok((t.reason.match(/[\u4e00-\u9fa5]/g) || []).length >= 12 && /开盘价/.test(t.reason), tag + ": every fill carries a plain-Chinese reason: " + t.reason);
    });
    ok(star || s.trades.every((t) => !/^688/.test(t.code)), tag + ": without permission no 688 trade at all");
    ok(s.equity.every((p, i) => p.d === dates[i0 + i] && p.bench === Number(bench[i0 + i].c)), tag + ": the benchmark leg is the real CSI 300 close each day");
    // 零未来函数：把整段未来 K 线提前塞进去，逐日结算的结果必须一模一样
    const peeked = replay(strategy, star, true);
    ok(JSON.stringify(peeked) === JSON.stringify(s), tag + ": seeing future bars changes nothing (no look-ahead)");
  });
  ok(fills >= 10, "the replay actually traded: " + fills + " fills across four strategies");
  // 一口气补 45 天（定时任务停摆后恢复）：只有起点那批委托可能成交，其余全部因为锁单晚于开盘而作废 —— 不会凭空多出历史战绩
  const e = P.enroll(P.emptyRecord("gap"), { strategy: { kind: "builtin", id: "CMF20" }, universe: uni, nowMs: P.closeMs(dates[i0]) + 5 * 60000 }, REAL);
  const full = {};
  uni.forEach((u) => (full[u.code] = { bars: ds.stock_bars[u.code], asOfMs: P.closeMs(dates[dates.length - 1]) + 5 * 60000 }));
  const start = P.settle(e.record, { nowMs: P.closeMs(dates[i0]) + 5 * 60000, star688: true, bench: { bars: bench.slice(0, i0 + 1) }, mkt: { bars: ds.sse_bars }, bars: full }, REAL);
  const firstBatch = start.record.slots[0].pendingOrders.map((o) => o.code);
  const jump = P.settle(start.record, { nowMs: P.closeMs(dates[dates.length - 1]) + 5 * 60000, star688: true, bench: { bars: bench }, mkt: { bars: ds.sse_bars }, bars: full }, REAL);
  const js = jump.record.slots[0];
  ok(jump.report[0].settled.length === N - 1 && js.trades.filter((t) => t.side === "BUY").every((t) => t.d === dates[i0 + 1] && firstBatch.indexOf(t.code) >= 0), "catching up 44 sessions at once: only orders locked before their open ever fill (" + js.trades.filter((t) => t.side === "BUY").length + " buys, " + js.trades.filter((t) => t.side === "VOID").length + " voided)");
  /* 开关不是摆设：同样的 45 天，关着的时候确实买过图表上「不是 DIP_BUY」的票；开着的时候有买单，而且全是 DIP_BUY */
  const notBuy = zoneSeen.legacy.filter((z) => z !== "DIP_BUY");
  ok(zoneSeen.legacy.length >= 10 && notBuy.length >= 1, "legacy replays bought on days the chart did not confirm (" + notBuy.length + " of " + zoneSeen.legacy.length + ": " + Array.from(new Set(notBuy)).join("/") + ")");
  ok(zoneSeen.strict.length >= 1 && zoneSeen.strict.length < zoneSeen.legacy.length && zoneSeen.strict.every((z) => z === "DIP_BUY"), "confirmed replays still trade, less often, and only on DIP_BUY days (" + zoneSeen.strict.length + " vs " + zoneSeen.legacy.length + ")");
}

/* ============================================================ 三、边缘层 ============================================================ */
async function workerLayer(ds) {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  const handler = (await import("data:text/javascript;base64," + src.toString("base64"))).default;
  const kv = new Map();
  const puts = [];
  let beforeGet = null;
  const env = {
    ADMIN_PIN: "2468",
    PORTFOLIO_KV: {
      get: async (k) => {
        if (beforeGet) beforeGet(k);
        return kv.has(k) ? kv.get(k) : null;
      },
      put: async (k, v) => {
        puts.push(k);
        kv.set(k, String(v));
      },
      delete: async (k) => void kv.delete(k),
      list: async (o) => ({ keys: Array.from(kv.keys()).filter((k) => k.startsWith((o && o.prefix) || "")).map((name) => ({ name })), list_complete: true }),
    },
    ASSETS: { fetch: async () => new Response("ASSET", { status: 200 }) },
  };
  // 两本实盘账本 + 用户目录：故意带上不规则的空格和键序，后面逐字节比对
  const LEDGERS = {
    "acct:lanshu-master": '{"schemaVersion":"4.1.0", "account":"lanshu-master","rev":5,\n "updatedAt":"2026-12-08T07:01:02.000Z","holdings":[{"code":"000034","shares":600,"cost":25.2}],"stars":["688008"],"accountProfile":{"permissions":{"STAR":true}}}',
    "acct:family-elder": '{"rev":1,"account":"family-elder",  "holdings":[],"stars":[],"elderMode":true}',
    "acct:__registry": '{"rev":3,"users":[{"key":"lanshu-master","label":"主理人","star688":true},{"key":"family-elder","label":"长辈","star688":false}]}',
  };
  Object.keys(LEDGERS).forEach((k) => kv.set(k, LEDGERS[k]));
  const ledgersIntact = () => Object.keys(LEDGERS).every((k) => kv.get(k) === LEDGERS[k]);

  const bench = ds.stock_bars["000300"];
  const dates = bench.map((b) => b.d);
  const uni = ds.watchlist.filter((w) => /^(00|30|60)\d{4}$/.test(w.code) && ds.stock_bars[w.code] && w.code !== "000300").slice(0, 11).map((w) => ({ code: w.code, name: w.name }));
  uni.push({ code: "688008", name: "澜起科技" });
  let today = dates[dates.length - 30];
  let clock = P.closeMs(today) + 10 * 60000;
  let upstreamDown = false;
  const fetched = [];
  const origFetch = global.fetch;
  const origNow = Date.now;
  Date.now = () => clock;
  global.fetch = async (input) => {
    const u = String(input && input.url ? input.url : input);
    fetched.push(u);
    if (upstreamDown || !u.includes("fqkline/get")) return new Response("down", { status: 502 });
    const [sym, per, , , countRaw, adj] = decodeURIComponent(u.split("param=")[1]).split(",");
    const bars = sym === "sh000001" ? ds.sse_bars : ds.stock_bars[sym.slice(2)];
    const node = {};
    if (bars) node[adj ? adj + per : per] = bars.filter((b) => b.d <= today).slice(-(parseInt(countRaw, 10) || 120)).map((b) => [b.d, String(b.o), String(b.c), String(b.h), String(b.l), String(b.v || 0)]);
    return new Response(JSON.stringify({ code: 0, data: { [sym]: node } }), { status: 200 });
  };
  const call = async (acct, method, body, pin) => {
    const headers = { "content-type": "application/json" };
    if (pin !== null) headers["X-GuanChao-Pin"] = pin || "2468";
    const res = await handler.fetch(new Request("https://edge.test/api/paper?account=" + acct, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
    let json = null;
    try {
      json = await res.json();
    } catch (_e) {}
    return { status: res.status, json };
  };
  try {
    // ---------- 口令锁 ----------
    ok((await call("lanshu-master", "GET", null, null)).status === 401 && (await call("lanshu-master", "GET", null, "0000")).status === 401 && (await call("lanshu-master", "POST", { action: "enroll" }, null)).status === 401, "/api/paper sits behind the same PIN lock for reads and writes");
    const empty = await call("lanshu-master", "GET");
    ok(empty.status === 200 && empty.json.ok && empty.json.rev === 0 && empty.json.slots.length === 0 && empty.json.limits.slots === 3 && empty.json.limits.capitals.join() === "50000,100000,200000" && !kv.has("paper:lanshu-master"), "an account with no simulator reads as empty; reading writes nothing");
    ok((await call("__registry", "GET")).status === 400 && (await call("lanshu-master", "DELETE")).status === 405 && (await call("lanshu-master", "POST", { action: "nuke" })).status === 400, "reserved account, wrong method and unknown action are refused");

    // ---------- 报名：伪造的持仓 / 现金一概不收；归档没到八成先等 ----------
    const forged = { action: "enroll", strategy: { kind: "builtin", id: "CMF20" }, capital: 200000, universe: uni, cash: 9e9, positions: [{ code: "600519", shares: 1e6 }], slots: [{ id: "evil", cash: 9e9 }], equity: [{ d: "2020-01-01", eq: 9e9 }], baseRev: 0 };
    const e1 = await call("lanshu-master", "POST", forged);
    ok(e1.status === 200 && e1.json.rev === 1 && e1.json.slots.length === 1 && e1.json.slots[0].id === e1.json.enrolled && e1.json.slots[0].capital === 200000 && e1.json.slots[0].cash === 200000 && e1.json.slots[0].positions.length === 0 && e1.json.slots[0].trades.length === 0, "enrolment takes strategy / capital / universe only");
    // 一次最多补 10 份归档：基准 + 上证 + 8 只票 → 12 只里到了 8 只，不到八成
    ok(e1.json.warm.warmed === 10 && e1.json.slots[0].startDate === null && /已到 8 \/ 12 只/.test(e1.json.slots[0].waiting.why) && e1.json.archivesMissing === 4, "the first call warms ten archives; 8 of 12 stocks is under 80% → waiting, not started: " + JSON.stringify(e1.json.slots[0].waiting && e1.json.slots[0].waiting.why));
    ok(JSON.parse(kv.get("eod:sh000300")).adj === "none" && JSON.parse(kv.get("eod:sz" + uni.find((u) => /^00/.test(u.code)).code) || kv.get("eod:sh" + uni[0].code)).adj === "qfq", "archives: the index is stored as-is, stocks as qfq");
    const e2 = await call("lanshu-master", "POST", { action: "settle", baseRev: 1 });
    const s0 = e2.json.slots[0];
    ok(e2.status === 200 && e2.json.rev === 2 && e2.json.warm.warmed === 4 && s0.startDate === today && s0.equity.length === 1 && s0.equity[0].eq === 200000 && s0.trades.length === 0 && s0.summary.started, "the follow-up settle finishes the archives and sets the baseline at today's close");
    ok(s0.pendingOrders.every((o) => o.side === "BUY" && o.shares % 100 === 0 && o.lockedAtMs === clock && o.signalDate === today), "first orders are locked at the server clock (" + s0.pendingOrders.length + ")");
    // ---------- 幂等：再结算不写、不涨版本 ----------
    const nPuts = puts.filter((k) => k === "paper:lanshu-master").length;
    const e3 = await call("lanshu-master", "POST", { action: "settle", baseRev: 2 });
    ok(e3.json.rev === 2 && puts.filter((k) => k === "paper:lanshu-master").length === nPuts && e3.json.warm.warmed === 0 && e3.json.warm.fresh >= 14, "settling again: rev stays 2, no KV write, no upstream fetch needed");
    // ---------- 版本锁 / 名额 / 移除 ----------
    const stale = await call("lanshu-master", "POST", { action: "remove", slotId: s0.id, baseRev: 1 });
    ok(stale.status === 412 && stale.json.error === "rev_conflict" && stale.json.currentRev === 2 && JSON.parse(kv.get("paper:lanshu-master")).slots.length === 1, "a stale baseRev is refused with 412 and nothing is removed");
    ok((await call("lanshu-master", "POST", { action: "remove", slotId: "nope" })).status === 404 && (await call("lanshu-master", "POST", { action: "enroll", strategy: { kind: "preset", id: "nope" }, universe: uni })).status === 400, "unknown slot → 404, unknown strategy → 400");
    await call("lanshu-master", "POST", { action: "enroll", strategy: { kind: "preset", id: "box_dip_cmf" }, universe: uni });
    const third = await call("lanshu-master", "POST", { action: "enroll", strategy: { kind: "template", id: F.core.TEMPLATES[0].id }, capital: 50000, universe: uni });
    ok(third.json.slots.length === 3 && third.json.slots.every((s) => s.startDate === today), "three slots run side by side, all baselined");
    const fourth = await call("lanshu-master", "POST", { action: "enroll", strategy: { kind: "builtin", id: "RSV20" }, universe: uni });
    ok(fourth.status === 409 && fourth.json.error === "slots_full", "the fourth slot is refused with 409");
    const rm = await call("lanshu-master", "POST", { action: "remove", slotId: third.json.slots[2].id, baseRev: third.json.rev });
    ok(rm.status === 200 && rm.json.slots.length === 2 && rm.json.rev === third.json.rev + 1, "remove frees a slot");
    // 另一个账户：没有科创板权限（目录里 star688:false）
    const elder = await call("family-elder", "POST", { action: "enroll", strategy: { kind: "builtin", id: "CMF20" }, universe: uni });
    ok(elder.status === 200 && kv.has("paper:family-elder") && JSON.parse(kv.get("paper:family-elder")).account === "family-elder", "each account has its own paper:<account> key");
    ok(ledgersIntact(), "after enrol / settle / remove the ledgers and the user directory are byte-identical");

    // ---------- 定时任务：逐日结算 ----------
    const cron = async (i, hhmmUtc, name) => {
      today = dates[i];
      const [y, m, d] = dates[i].split("-").map(Number);
      clock = Date.UTC(y, m - 1, d, hhmmUtc[0], hhmmUtc[1]);
      return handler.scheduled({ cron: name || "35 7 * * 1-5", scheduledTime: clock }, env, { waitUntil() {} });
    };
    const iStart = dates.length - 30;
    let lastRev = JSON.parse(kv.get("paper:lanshu-master")).rev;
    const out1 = await cron(iStart + 1, [7, 35]);
    ok(out1.ok && out1.paper && out1.paper.ok && out1.paper.accounts === 2 && out1.paper.slots === 3 && out1.paper.settledDays === 3 && out1.paper.written === 2 && out1.paper.errors === 0, "cron 15:35 Beijing: the EOD archive runs first, then all three slots settle the new session: " + JSON.stringify(out1.paper));
    const recA = JSON.parse(kv.get("paper:lanshu-master"));
    ok(recA.rev === lastRev + 1 && recA.slots.every((s) => s.lastSettled === dates[iStart + 1] && s.equity.length === 2), "the record moves one revision; every slot has a second equity point");
    recA.slots.forEach((s) => s.trades.filter((t) => t.side === "BUY").forEach((t) => ok(t.d === dates[iStart + 1] && t.px === Number(ds.stock_bars[t.code].find((b) => b.d === t.d).o), "cron fill " + t.code + " at the real open of " + t.d)));
    ok(JSON.parse(kv.get("eod:paper")).settledDays === 3, "the pipeline summary is kept under eod:paper");
    const status = await (await handler.fetch(new Request("https://edge.test/api/eod/status", { headers: { "X-GuanChao-Pin": "2468" } }), env, { waitUntil() {} })).json();
    ok(status.paper && status.paper.accounts === 2, "/api/eod/status shows the last simulator run");
    // 凌晨的补抓任务又跑一遍：同一个交易日，什么都不变
    const nBefore = puts.filter((k) => k.startsWith("paper:")).length;
    const out1b = await cron(iStart + 1, [21, 15], "15 21 * * *");
    ok(out1b.paper.settledDays === 0 && out1b.paper.written === 0 && puts.filter((k) => k.startsWith("paper:")).length === nBefore && kv.get("paper:lanshu-master") === JSON.stringify(recA), "the 05:15 catch-up cron on the same session writes nothing");
    // 上游全挂的一天：日线归档失败 → 模拟盘等数据，不用旧价硬算、不伪造净值
    upstreamDown = true;
    const out2 = await cron(iStart + 2, [7, 35]);
    upstreamDown = false;
    const recB = JSON.parse(kv.get("paper:lanshu-master"));
    ok(out2.ok === 0 && out2.failed.length === out2.attempted && out2.paper.ok && out2.paper.settledDays === 0 && recB.slots.every((s) => s.lastSettled === dates[iStart + 1] && s.equity.length === 2), "upstream down (every archive fetch failed): no session is settled, no equity point is invented: " + JSON.stringify(out2.paper));
    // 恢复后一次补两天；之后继续逐日跑到样本末尾
    const out3 = await cron(iStart + 3, [7, 35]);
    ok(out3.paper.settledDays === 6 && JSON.parse(kv.get("paper:lanshu-master")).slots.every((s) => s.lastSettled === dates[iStart + 3] && s.equity.length === 4), "next day both missed sessions settle in order");
    let fetchedDuringPaper = 0;
    for (let i = iStart + 4; i < dates.length; i++) {
      const r = await cron(i, [7, 35]);
      ok(r.paper.ok && r.paper.errors === 0 && r.paper.settledDays === 3, "cron day " + dates[i] + " settles three slots");
    }
    // 结算本身不发外部请求：归档齐了以后单独跑一遍模拟盘流水线，上游一次都没被碰
    fetched.length = 0;
    await call("lanshu-master", "POST", { action: "settle" });
    fetchedDuringPaper = fetched.length;
    ok(fetchedDuringPaper === 0, "with fresh archives a settle makes no upstream request at all");
    const fin = JSON.parse(kv.get("paper:lanshu-master"));
    const finElder = JSON.parse(kv.get("paper:family-elder"));
    let buys = 0;
    fin.slots.concat(finElder.slots).forEach((s) => {
      ok(s.equity.length === 30 && s.cash >= 0 && s.lastSettled === dates[dates.length - 1], "30 sessions of equity, cash ≥ 0");
      s.trades.forEach((t) => {
        if (t.side !== "BUY" && t.side !== "SELL") return;
        buys++;
        ok(t.px === Number(ds.stock_bars[t.code].find((b) => b.d === t.d).o) && t.shares % 100 === 0, "edge fill " + t.side + " " + t.code + " " + t.d + " at the real open, whole lots");
      });
    });
    ok(buys >= 4, "the edge simulators traded (" + buys + " fills)");
    ok(finElder.slots[0].trades.every((t) => !/^688/.test(t.code)) && finElder.slots[0].pendingOrders.every((o) => !/^688/.test(o.code)), "the account without STAR permission never touches a 688 stock");
    // ---------- 结算途中用户改了模拟盘：定时任务放弃这次写入 ----------
    kv.set("paper:race", JSON.stringify(P.enroll(P.emptyRecord("race"), { strategy: { kind: "builtin", id: "CMF20" }, universe: uni, nowMs: clock }, REAL).record));
    let reads = 0;
    beforeGet = (k) => {
      if (k === "paper:race" && ++reads === 3) kv.set(k, JSON.stringify(Object.assign(JSON.parse(kv.get(k)), { rev: 7, slots: [] })));
    };
    const race = await cron(dates.length - 1, [7, 40]);
    beforeGet = null;
    ok(race.paper.skipped === 1 && JSON.parse(kv.get("paper:race")).rev === 7 && JSON.parse(kv.get("paper:race")).slots.length === 0, "a concurrent user edit wins: the cron skips its write instead of overwriting (" + reads + " reads)");

    // ---------- 账本隔离 ----------
    ok(ledgersIntact(), "after 30 cron sessions: acct:lanshu-master, acct:family-elder and the user directory are byte-identical");
    const wrote = Array.from(new Set(puts.map((k) => k.split(":")[0]))).sort();
    ok(wrote.join() === "eod,paper" && !puts.some((k) => k.startsWith("acct:")), "every KV write of the simulator and the cron goes to paper:* or eod:* — never to acct:* (prefixes written: " + wrote.join() + ")");
    ok(Array.from(kv.keys()).filter((k) => k.startsWith("acct:")).length === 3, "no new acct:* key appeared");
  } finally {
    global.fetch = origFetch;
    Date.now = origNow;
  }
}

(async () => {
  rulesLayer();
  confirmLayer();
  const ds = loadDataset();
  replayLayer(ds);
  await workerLayer(ds);
  console.log("[PASS] unit_paper_sim: " + passed + " assertions");
})().catch((e) => {
  console.error("[FAIL] unit_paper_sim: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
