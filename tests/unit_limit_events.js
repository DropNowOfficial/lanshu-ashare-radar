#!/usr/bin/env node
"use strict";
/* U4 · 涨停封住 / 炸板事件 + 当日禁买锁 + 消息与盘面背离。
 * 样本是 2026-12-10 14:24 的真实抓取（tests/fixtures/live_20261210.json）：
 *   688203 海正生材：现价 20.74 = 涨停价，卖一为空，买一 20.74 × 13,798 手；快讯 10:33:15「涨停」。
 *   000034 神州数码：最高 27.54 = 涨停价，现价 25.59；快讯 11:00:12「涨停，获 8.70 亿订单」→ 11:00:57「遭大额净卖出」。
 *   688008 澜起科技 / 588200 科创芯片ETF：没有碰板。
 * 逐笔成交没有，所以「开板次数」只能是未核验；封单只按抓取那一刻的买一挂单量计。 */
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
require(path.join(__dirname, "../assets/ashare_ledger.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const OP = require(path.join(__dirname, "../assets/conditional_order_planner.js"));
const feed = require("./helpers/load_feed.js")();
const { synthBars, confirmDip } = require("./helpers/synth_bars.js");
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
const NOW = Date.parse("2026-12-10T14:24:30+08:00");
const Q = (sym) => feed.parseTencentQuote(sym, FIX.quotes[sym]);
const near = (a, b, tol) => Math.abs(a - b) <= (tol || 1e-9);
const evHas = (e, rx) => e.evidence.some((x) => rx.test(x.text));

ok(typeof core.limitEvent === "function" && typeof core.newsTape === "function", "kernel exposes limitEvent and newsTape");

// ---- 1. 688203：封住 ----
{
  const e = core.limitEvent({ code: "688203", name: "海正生材", quote: Q("sh688203"), catalysts: FIX.catalysts.sh688203.type2, nowMs: NOW });
  ok(Object.isFrozen(e) && e.state === "SEALED", "688203: px == limit-up and ask side empty → SEALED");
  ok(e.limitUp === 20.74 && e.limitSource === "feed" && e.tradeDate === "2026-12-10" && e.isToday === true, "limit price comes from the feed, dated today");
  ok(e.sealLots === 13798 && near(e.sealAmountYuan, 13798 * 100 * 20.74, 1), "seal = bid1 lots × 100 × limit price (¥28.6M)");
  ok(e.sealToTurnoverPct > 6.5 && e.sealToTurnoverPct < 6.65 && e.sealGrade === "THIN", "seal is 6.6% of the day's turnover → graded THIN, not dressed up as strong");
  ok(e.breakCount === null && /开板次数未核验/.test(e.detail), "break count is UNVERIFIED without ticks, and the text says so");
  ok(e.flashAt === "10:33:15" && evHas(e, /海正生材涨停，现价20\.74元/), "the 10:33:15 flash is quoted as when the board was reported");
  ok(e.evidence.some((x) => /腾讯/.test(x.source) && /13,?798 手/.test(x.text) && /2026-12-10 14:23/.test(x.asOf)), "L1 evidence: source, bid1 lots, quote time");
  ok(/封/.test(e.label) && e.tone === "seal" && /2,?862 万/.test(e.label + e.detail), "label and tone identify a sealed board with the seal amount");
  // 没有快讯也能判封板，只是没有时间
  const bare = core.limitEvent({ code: "688203", name: "海正生材", quote: Q("sh688203"), catalysts: null, nowMs: NOW });
  ok(bare.state === "SEALED" && bare.flashAt === null && /未取到/.test(bare.detail), "no flashes fetched → still SEALED from the book, time says 未取到");
}
// ---- 2. 000034：炸板 ----
{
  const e = core.limitEvent({ code: "000034", name: "神州数码", quote: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2, nowMs: NOW });
  ok(e.state === "BROKEN" && e.limitUp === 27.54 && e.high === 27.54 && e.px === 25.59, "000034: high == limit-up, px below → BROKEN");
  ok(near(e.offBoardPct, -7.08, 0.01), "price is 7.08% below the board");
  ok(e.flashAt === "11:00:12" && e.sellFlashAt === "11:00:57" && e.sellFlashGapSec === 45, "flash at 11:00:12 reports the limit; 45 s later a flash reports heavy net selling");
  ok(evHas(e, /神州数码涨停，获8\.70亿昇腾算力订单/) && evHas(e, /遭大额净卖出/), "both flashes are quoted verbatim");
  ok(e.tone === "broken" && /炸板/.test(e.label) && /27\.54/.test(e.detail) && /25\.59/.test(e.detail) && /7\.1%/.test(e.detail), "label says 炸板; detail carries board price, last price and the gap");
  ok(e.sealAmountYuan === null && e.sealGrade === null, "a broken board has no seal");
  // 次日开盘前：行情还是 12-10 的收盘快照 → 仍判炸板，但不再说「今日」
  const next = core.limitEvent({ code: "000034", name: "神州数码", quote: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2, nowMs: Date.parse("2026-12-11T08:40:00+08:00") });
  ok(next.state === "BROKEN" && next.isToday === false && /12-10/.test(next.label) && !/今日/.test(next.label), "before the next open the event is labelled with its own date, not 今日");
}
// ---- 3. 没碰板 ----
{
  const a = core.limitEvent({ code: "688008", name: "澜起科技", quote: Q("sh688008"), catalysts: null, nowMs: NOW });
  const b = core.limitEvent({ code: "588200", name: "科创芯片ETF嘉实", quote: Q("sh588200"), catalysts: null, nowMs: NOW });
  ok(a.state === "NONE" && b.state === "NONE" && a.label === "" && b.label === "", "688008 / 588200: no limit event, no label");
  const idx = core.limitEvent({ code: "sh000001", name: "上证指数", quote: { price: 3900, high: 3920, prevClose: 3880, limitUp: 0, limitDown: 0, isSeed: false }, nowMs: NOW });
  ok(idx.state === "NONE", "an index has no price limit");
}
// ---- 4. 拿不到 → 未核验 ----
{
  const none = core.limitEvent({ code: "000034", name: "神州数码", quote: null, nowMs: NOW });
  const seed = core.limitEvent({ code: "000034", name: "神州数码", quote: Object.assign({}, Q("sz000034"), { isSeed: true }), nowMs: NOW });
  const noLimit = core.limitEvent({ code: "000034", name: "神州数码", quote: Object.assign({}, Q("sz000034"), { limitUp: 0, limitDown: 0 }), nowMs: NOW });
  [none, seed, noLimit].forEach((e, i) => ok(e.state === "UNVERIFIED" && e.evidence.length === 0 && /未核验/.test(e.detail) && e.label === "", "no live quote / seed quote / no limit price → UNVERIFIED (#" + i + ")"));
}
// ---- 5. 边界 ----
{
  const base = Q("sh688203");
  const askLeft = core.limitEvent({ code: "688203", name: "海正生材", quote: Object.assign({}, base, { asks: [{ px: 20.74, vol: 320 }] }), nowMs: NOW });
  ok(askLeft.state === "AT_LIMIT" && askLeft.sealAmountYuan === null && /卖一/.test(askLeft.detail), "at the limit price but ask1 still has 320 lots → AT_LIMIT, not SEALED");
  const noBook = core.limitEvent({ code: "688203", name: "海正生材", quote: Object.assign({}, base, { hasLiveL1: false, bids: [], asks: [] }), nowMs: NOW });
  ok(noBook.state === "AT_LIMIT" && noBook.sealAmountYuan === null && /盘口未取到/.test(noBook.detail), "at the limit price without an order book → AT_LIMIT, seal 未核验");
  const fuzzy = core.limitEvent({ code: "000034", name: "神州数码", quote: Object.assign({}, Q("sz000034"), { high: 27.540000000000003 }), nowMs: NOW });
  ok(fuzzy.state === "BROKEN", "float noise in the high does not hide a touched board");
  const computed = core.limitEvent({ code: "000034", name: "神州数码", quote: Object.assign({}, Q("sz000034"), { limitsFromFeed: false }), nowMs: NOW });
  ok(computed.state === "BROKEN" && computed.limitSource === "computed" && /按昨收推算/.test(computed.detail), "limit price not from the feed → still judged, labelled as computed");
  const dn = core.limitEvent({ code: "000034", name: "神州数码", quote: Object.assign({}, Q("sz000034"), { price: 22.54, low: 22.54, high: 25.3, bids: [{ px: 0, vol: 0 }], asks: [{ px: 22.54, vol: 91234 }] }), nowMs: NOW });
  ok(dn.state === "DOWN_SEALED" && dn.tone === "broken" && /跌停/.test(dn.label) && /卖不出/.test(dn.detail), "px == limit-down with an empty bid side → DOWN_SEALED: sell orders will not fill");
  const eps = core.limitEvent({ code: "588200", name: "科创芯片ETF嘉实", quote: Object.assign({}, Q("sh588200"), { price: 1.128, high: 1.129 }), nowMs: NOW });
  ok(eps.state === "BROKEN" && near(eps.offBoardPct, -0.09, 0.01), "ETF ticks are 0.001: 1.128 vs 1.129 is a broken board, not a rounding tie");
}
// ---- 6. 消息 vs 盘面 ----
{
  const e034 = core.limitEvent({ code: "000034", name: "神州数码", quote: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2, nowMs: NOW });
  const t034 = core.newsTape({ code: "000034", name: "神州数码", quote: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2, event: e034, nowMs: NOW });
  ok(t034.kind === "TRAP" && /利好/.test(t034.label) && t034.tone === "broken", "000034: good news + broken board → TRAP");
  ok(t034.evidence.some((x) => /8\.70亿昇腾算力订单/.test(x.text)) && t034.evidence.some((x) => /炸板|27\.54/.test(x.text)), "TRAP quotes the news and the tape side by side");
  const e203 = core.limitEvent({ code: "688203", name: "海正生材", quote: Q("sh688203"), catalysts: FIX.catalysts.sh688203.type2, nowMs: NOW });
  const t203 = core.newsTape({ code: "688203", name: "海正生材", quote: Q("sh688203"), catalysts: FIX.catalysts.sh688203.type2, event: e203, nowMs: NOW });
  ok(t203.kind === "CONFIRMED" && t203.tone === "seal" && /三季报业绩大增/.test(t203.evidence.map((x) => x.text).join("|")), "688203: catalyst + sealed board → CONFIRMED, quoting the catalyst");
  ok(/封单偏薄/.test(t203.detail), "CONFIRMED still tells the truth about a thin seal");
  const unv = core.newsTape({ code: "688008", name: "澜起科技", quote: Q("sh688008"), catalysts: null, event: core.limitEvent({ code: "688008", quote: Q("sh688008"), nowMs: NOW }), nowMs: NOW });
  ok(unv.kind === "UNVERIFIED" && unv.label === "" && /未取到/.test(unv.detail), "no flashes fetched → UNVERIFIED, no label");
  const old = core.newsTape({ code: "000034", name: "神州数码", quote: Q("sz000034"), catalysts: [{ time: "2026-12-01 09:00:00", title: "神州数码获订单" }], event: e034, nowMs: NOW });
  ok(old.kind === "NO_NEWS" && /当日没有/.test(old.detail), "flashes fetched but none from the event day → NO_NEWS (tape moved without news)");
  const dull = core.newsTape({ code: "688008", name: "澜起科技", quote: Q("sh688008"), catalysts: [{ time: "2026-12-10 09:40:00", title: "澜起科技获大额订单" }], event: core.limitEvent({ code: "688008", quote: Q("sh688008"), nowMs: NOW }), nowMs: NOW });
  ok(dull.kind === "NEUTRAL" && dull.label === "", "good news and an ordinary +1% day → NEUTRAL, nothing to flag");
}
// ---- 7. 当日禁买锁：炸板覆盖「买入区」 ----
{
  const bars = confirmDip(synthBars("2026-12-09", 80, 25.04, 1, { vol: 0.03, drift: 0 })); // 合成日线，只为让 25.59 落在买入区里；最后一根改成缩量阳线（V10.4 起买入区要确认）
  const input = { code: "000034", name: "神州数码", bars, marketBars: bars.map(b=>({...b,c:100})), nowMs: NOW, quote: { px: 25.59, pct: 2.2, live: true }, holding: null };
  const free = core.decide(input);
  ok(free.status === "OK" && free.zone === "DIP_BUY" && free.plan.addLots > 0 && /可分两笔建仓/.test(free.plan.actionHeadline) && free.buyLock === null && free.event === null, "precondition: without tape data this price is a plain buy zone");
  const locked = core.decide(Object.assign({}, input, { tape: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2 }));
  ok(locked.event && locked.event.state === "BROKEN", "decision carries the limit event");
  ok(locked.buyLock && locked.buyLock.kind === "BROKEN_BOARD" && locked.buyLock.date === "2026-12-10" && /炸板/.test(locked.buyLock.reason) && /27\.54/.test(locked.buyLock.reason), "BROKEN → buy lock with the reason and the day");
  ok(locked.zone === "BUY_LOCKED" && locked.plan.state === "BUY_LOCKED" && /炸板/.test(locked.zoneLabel) && /不买/.test(locked.zoneLabel) && locked.tone === "danger", "zone is BUY_LOCKED, not DIP_BUY");
  ok(locked.plan.addLots === undefined && !/可分两笔|建仓，合计/.test(locked.plan.actionHeadline) && /不买|不开新仓/.test(locked.plan.actionHeadline) && /炸板/.test(locked.plan.addRuleText), "plan view offers no buy: no sizing fields, headline and add rule say why");
  ok(locked.levels === free.levels && locked.plan.hardStop === free.plan.hardStop && !("buyLow" in locked.plan) && locked.levels.buyLow === free.plan.buyLow, "the lock changes the action, never the price levels (same frozen object)");
  ok(locked.plan.stopRuleText === free.plan.stopRuleText && locked.plan.trimRuleText === "", "flat lock keeps the defensive line and omits hypothetical trim");
  ok(Object.isFrozen(locked.plan) && free.plan.state === "DIP_BUY", "the engine's own plan object is not mutated");
  // 持有人：卖出规则照旧，加仓被锁
  const holding = { code: "000034", shares: 600, availableShares: 600, cost: 24.8, lots: [{ shares: 600, price: 24.8, date: "2026-11-20" }] };
  const hFree = core.decide(Object.assign({}, input, { holding }));
  const hLocked = core.decide(Object.assign({}, input, { holding, tape: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2 }));
  ok(hLocked.buyLock && hLocked.plan.addLots === undefined && /炸板/.test(hLocked.plan.addRuleText) && hLocked.plan.stopRuleText === hFree.plan.stopRuleText && hLocked.levels === hFree.levels, "holder: add is locked, stop rule and levels unchanged");
  // 封板：排不进去，也不追
  const sBars = synthBars("2026-12-09", 80, 17.28, 7, { vol: 0.03, drift: 0 });
  const sealed = core.decide({ code: "688203", name: "海正生材", bars: sBars, nowMs: NOW, quote: { px: 20.74, pct: 20.02, live: true }, holding: null, tape: Q("sh688203"), catalysts: FIX.catalysts.sh688203.type2 });
  ok(sealed.event.state === "SEALED" && sealed.buyLock && sealed.buyLock.kind === "SEALED_BOARD" && sealed.plan.addLots === undefined && sealed.plan.state !== "DIP_BUY", "SEALED → no chase: buy locked while the board is sealed");
  // 没碰板：不加锁，方案对象原样
  const plain = core.decide(Object.assign({}, input, { code: "688008", name: "澜起科技", tape: Q("sh688008"), bars: synthBars("2026-12-09", 80, 145.9, 3, { vol: 0.03, drift: 0 }), quote: { px: 147.54, pct: 1.12, live: true } }));
  ok(plain.event.state === "NONE" && plain.buyLock === null && plain.zone === plain.plan.state && plain.zone !== "BUY_LOCKED", "no limit event → no lock");
  // 行情拿不到：不加锁也不装作核验过
  const blind = core.decide(Object.assign({}, input, { tape: Object.assign({}, Q("sz000034"), { isSeed: true }) }));
  ok(blind.event.state === "UNVERIFIED" && blind.buyLock === null && blind.zone === "DIP_BUY", "seed quote → event UNVERIFIED, no lock invented");

  // ---- 8. 条件单：被锁的票不出买入行 ----
  const mk = (d) => OP.buildConditionalOrders({ plans: { "000034": d.plan }, holdings: [], candidates: ["000034"], quotes: { "000034": { last: 25.59, prevClose: 25.04 } }, tradingDate: "2026-12-10", permissionCheck: () => ({ permitted: true }), budgetCheck: (o) => ({ approved: true, shares: o.shares }) });
  const sFree = mk(free);
  const sLocked = mk(locked);
  const buy = (s) => s.rows.filter((r) => r.side === "BUY");
  ok(buy(sFree).length === 1 && buy(sFree)[0].status === "READY", "precondition: the unlocked plan yields a READY buy row");
  ok(buy(sLocked).length === 1 && buy(sLocked)[0].status !== "READY" && /炸板/.test(buy(sLocked)[0].skipReason || ""), "locked plan → no READY buy row; the skip reason names the broken board");
}
// ---- 9. 页面适配层：行情和快讯从页面状态里取 ----
{
  const vm = require("vm");
  const bars = synthBars("2026-12-09", 80, 25.04, 1, { vol: 0.03, drift: 0 });
  const state = { data: { stock_bars: { "000034": bars }, as_of_date: "2026-12-09" }, holdings: [], liveQuotes: { "000034": Q("sz000034") } };
  const sandbox = { console, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }, LanShuApp: { getState: () => state, rerender() {} } };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  ["assets/swing_quant_engine.js", "assets/decision_kernel.js"].forEach((rel) => vm.runInContext(fs.readFileSync(path.join(__dirname, "..", rel), "utf8"), sandbox, { filename: rel }));
  const G = sandbox.GuanChaoKernel;
  const d = G.decisionFor({ code: "000034", name: "神州数码", px: 25.59, ret1: 2.2 });
  ok(d.event && d.event.state === "BROKEN" && d.buyLock && d.plan.state === "BUY_LOCKED", "page adapter feeds the live quote into the decision → lock applies on the page");
  ok(G.planFor({ code: "000034", name: "神州数码", px: 25.59, ret1: 2.2 }).addLots === undefined, "planFor (what every view reads) carries the lock");
  ok(typeof G.eventFor === "function" && G.eventFor({ code: "000034", name: "神州数码" }).state === "BROKEN", "eventFor gives views the event without recomputing a plan");
}
console.log("[PASS] unit_limit_events: " + n + " assertions");
