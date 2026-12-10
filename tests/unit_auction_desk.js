#!/usr/bin/env node
"use strict";
/* U10 / U12 · 内核：集合竞价时钟、竞价读数（撤单陷阱 / 尾盘砸盘抢筹 / 盘后固定价格）、
 * 龙虎榜与席位快讯标签、次日竞价分歧剧本、昨涨停溢价与昨炸板闷杀、唯一情绪温度、四条外盘传导链。
 * 样本全部是测试里写明的合成数字；标题样本逐字来自 2026-12-10 的真实快讯抓取或写明为合成。 */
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
const bj = (s) => Date.parse(s + "+08:00");
const DAY = "2026-12-11"; // 周五
const at = (hms) => bj(DAY + "T" + hms);
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/;

// ---------- 1. 竞价时钟 ----------
{
  const c = (hms) => core.auctionClock(at(hms));
  const table = [
    ["09:14:59", "PRE", false, null],
    ["09:15:00", "OPEN_CANCEL", true, true],
    ["09:19:59", "OPEN_CANCEL", true, true],
    ["09:20:00", "OPEN_LOCKED", true, false],
    ["09:24:59", "OPEN_LOCKED", true, false],
    ["09:25:00", "OPEN_MATCH", false, null],
    ["09:30:00", "AM", false, null],
    ["11:30:00", "LUNCH", false, null],
    ["13:00:00", "PM", false, null],
    ["14:56:59", "PM", false, null],
    ["14:57:00", "CLOSE_CALL", true, false],
    ["14:59:59", "CLOSE_CALL", true, false],
    ["15:00:00", "CLOSED_GAP", false, null],
    ["15:05:00", "AFTER_FIXED", false, null],
    ["15:29:59", "AFTER_FIXED", false, null],
    ["15:30:00", "CLOSED", false, null],
  ];
  for (const [t, phase, auction, cancelable] of table) {
    const r = c(t);
    ok(r.phase === phase && r.isAuction === auction && r.cancelable === cancelable, t + " → " + phase + " (got " + r.phase + "/" + r.isAuction + "/" + r.cancelable + ")");
  }
  const r = c("09:19:50");
  ok(r.secondsToNext === 10 && r.nextPhase === "OPEN_LOCKED" && r.hms === "09:19:50" && r.date === DAY && Object.isFrozen(r), "09:19:50: ten seconds before orders can no longer be cancelled");
  ok(/可撤单/.test(r.label) && /09:20/.test(r.note), "the label says orders are cancellable and the note names 09:20");
  ok(/不可撤单/.test(c("09:21:00").label) && /不可撤单/.test(c("14:58:00").label), "locked windows say so");
  const sat = core.auctionClock(bj("2026-12-12T09:20:00"));
  ok(sat.phase === "CLOSED" && sat.isAuction === false && /周末/.test(sat.label), "Saturday 09:20 is not an auction");
  ok(/节假日/.test(c("09:20:00").calendarNote), "the clock says it does not know the holiday calendar");
  ok(core.auctionClock(at("09:16:00")).et === "20:16" && /美东/.test(core.auctionClock(at("09:16:00")).etLabel), "Eastern time for the owner: 09:16 Beijing = 20:16 ET (winter)");
  ok(core.auctionClock(bj("2026-07-10T09:16:00")).et === "21:16", "in summer the same moment is 21:16 ET (daylight saving)");
}

// ---------- 2. 竞价读数 ----------
const book = (px, matched, ub, us) => ({ bids: [{ px, vol: matched }, { px: 0, vol: ub }], asks: [{ px, vol: matched }, { px: 0, vol: us }] });
const Q = (o) => Object.assign({ code: "688981", name: "中芯国际", prevClose: 100, price: 0, open: 0, timeRaw: "", limitUp: 120, limitDown: 80 }, o);
{
  // 2a. 09:16 可撤单阶段：高开 6%，买方未匹配多 —— 只报数，不下结论
  const q = Q(Object.assign({ timeRaw: "20261211091600" }, book(106, 5000, 9000, 1000)));
  const r = core.auctionRead({ quote: q, nowMs: at("09:16:02"), trail: [] });
  ok(r.status === "OK" && r.phase === "OPEN_CANCEL" && r.virtualPx === 106 && r.gapPct === 6, "virtual match price 106 vs prev close 100 → gap +6%");
  ok(r.matchedLots === 5000 && r.unmatchedBuyLots === 9000 && r.unmatchedSellLots === 1000 && r.committeeDiff === 8000 && r.committeeRatio === 80, "matched 5,000 / unmatched buy 9,000 / sell 1,000 → 委差 +8,000 手, 委比 +80%");
  ok(r.cancelable === true && r.cancelTrap === null && r.trapChecked === false && /可以撤/.test(r.lines.join("")), "before 09:20 nothing is concluded: the bids can still be pulled");
  ok(/09:16:00/.test(r.asOf) && r.source === "腾讯行情 L1", "carries the quote's own time and source");

  // 2b. 09:20 之后：高开没了、买方未匹配撤掉一多半 → 撤单陷阱
  const trail = [
    { ms: at("09:16:00"), px: 106, matched: 5000, ub: 9000, us: 1000 },
    { ms: at("09:19:40"), px: 108, matched: 6000, ub: 12000, us: 900 },
  ];
  const q2 = Q(Object.assign({ timeRaw: "20261211092030" }, book(101.5, 7000, 2000, 2500)));
  const r2 = core.auctionRead({ quote: q2, nowMs: at("09:20:32"), trail });
  ok(r2.phase === "OPEN_LOCKED" && r2.cancelable === false && r2.trapChecked === true, "09:20:32 is the locked window and there are samples from before 09:20");
  ok(r2.cancelTrap && r2.cancelTrap.kind === "PULLED_BIDS" && r2.cancelTrap.peakGapPct === 8 && r2.cancelTrap.nowGapPct === 1.5 && r2.cancelTrap.peakUnmatchedBuyLots === 12000 && r2.cancelTrap.nowUnmatchedBuyLots === 2000, "gap fell from +8% to +1.5% and unmatched bids from 12,000 to 2,000 → pulled bids");
  ok(/撤/.test(r2.cancelTrap.text) && /8\.0%/.test(r2.cancelTrap.text) && /1\.5%/.test(r2.cancelTrap.text) && !BANNED.test(r2.cancelTrap.text), "the trap text states both numbers");
  // 没撤：高开还在
  const r3 = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211092030" }, book(107.6, 9000, 11000, 800))), nowMs: at("09:20:32"), trail });
  ok(r3.cancelTrap === null && r3.trapChecked === true && /没有撤/.test(r3.lines.join("")), "bids still there after 09:20 → no trap, and the read says so");
  // 反向：09:20 前压低，之后拉回 → 诱空撤单
  const trailDn = [{ ms: at("09:17:00"), px: 94, matched: 4000, ub: 500, us: 15000 }];
  const r4 = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211092100" }, book(99.2, 6000, 3000, 2000))), nowMs: at("09:21:02"), trail: trailDn });
  ok(r4.cancelTrap && r4.cancelTrap.kind === "PULLED_OFFERS" && r4.cancelTrap.peakGapPct === -6 && r4.cancelTrap.nowGapPct === -0.8, "scare-low before 09:20 that vanished → pulled offers");
  // 锁定阶段但没有 09:20 前的样本：不判断
  const r5 = core.auctionRead({ quote: q2, nowMs: at("09:20:32"), trail: [] });
  ok(r5.cancelTrap === null && r5.trapChecked === false && /没有 09:20 前的样本/.test(r5.lines.join("")), "no pre-09:20 samples → the trap check is reported as not done");
  // 小幅变化不报
  const r6 = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211092030" }, book(107, 7000, 7000, 900))), nowMs: at("09:20:32"), trail });
  ok(r6.cancelTrap === null, "a one-point drift with 40% fewer bids is not called a trap");
  // 价格掉了很多，但买方挂单只少了三成：是卖盘压下来的，不是买单撤了 —— 不叫撤单陷阱
  const peakUb = Math.max.apply(null, trail.map((x) => x.ub));
  const r7 = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211092030" }, book(101.2, 6500, Math.round(peakUb * 0.7), 5200))), nowMs: at("09:20:32"), trail });
  ok(r7.cancelTrap === null && r7.trapChecked === true, "gap collapsed but only 30% of the bids left → not a pulled-bids trap (checked, none found)");
  const r8 = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211092030" }, book(101.2, 6500, Math.round(peakUb * 0.5), 5200))), nowMs: at("09:20:32"), trail });
  ok(r8.cancelTrap && r8.cancelTrap.kind === "PULLED_BIDS", "exactly half of the bids gone is the boundary: it is a trap");

  // 2c. 行情时间不在竞价窗口里（行情停在昨天）：不当成今天的竞价
  const stale = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261210150003", price: 100 }, book(106, 5000, 9000, 1000))), nowMs: at("09:16:02"), trail: [] });
  ok(stale.status === "UNVERIFIED" && stale.virtualPx === null && /2026-12-10 15:00:03/.test(stale.label), "a quote stamped yesterday is not read as today's auction");
  // 2d. 竞价窗口里但盘口不是竞价形态（买一≠卖一）：未核验
  const odd = core.auctionRead({ quote: Q({ timeRaw: "20261211091700", bids: [{ px: 105, vol: 10 }], asks: [{ px: 106, vol: 10 }] }), nowMs: at("09:17:02"), trail: [] });
  ok(odd.status === "UNVERIFIED" && odd.gapPct === null, "bid1 ≠ ask1 inside the window → no virtual price is invented");
  ok(core.auctionRead({ quote: null, nowMs: at("09:17:02") }).status === "UNVERIFIED", "no quote → unverified");

  // 2e. 非竞价时段：只给标签和当天真实开盘缺口
  const off = core.auctionRead({ quote: Q({ timeRaw: "20261211103015", price: 103, open: 104, bids: [{ px: 102.99, vol: 5 }], asks: [{ px: 103, vol: 7 }] }), nowMs: at("10:30:20"), trail: [] });
  ok(off.status === "OFF_WINDOW" && off.label === "非竞价时段 · 最近快照截至 10:30:15" && off.openGapPct === 4 && off.virtualPx === null, "outside the windows: the label with the snapshot time, plus today's real opening gap +4%");

  // 2f. 收盘集合竞价：相对 14:57 前最后一笔连续竞价价
  const pmTrail = [{ ms: at("14:56:50"), px: 103, continuous: true }];
  const dump = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211145830", price: 103 }, book(100.5, 3000, 400, 6000))), nowMs: at("14:58:32"), trail: pmTrail });
  ok(dump.phase === "CLOSE_CALL" && dump.closing && dump.closing.kind === "DUMP" && dump.closing.devPct === -2.43 && /砸/.test(dump.closing.text), "closing call 2.43% under the last continuous price with sell-side excess → dump");
  const grab = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211145830", price: 103 }, book(105.4, 3000, 7000, 300))), nowMs: at("14:58:32"), trail: pmTrail });
  ok(grab.closing && grab.closing.kind === "GRAB" && grab.closing.devPct === 2.33, "closing call 2.33% above with buy-side excess → grab");
  const calm = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211145830", price: 103 }, book(103.4, 3000, 700, 600))), nowMs: at("14:58:32"), trail: pmTrail });
  ok(calm.closing === null && calm.status === "OK", "0.4% is inside the noise band for a 20% board (threshold 2%)");
  const main = core.auctionRead({ quote: Q(Object.assign({ code: "600036", name: "招商银行", limitUp: 110, limitDown: 90, timeRaw: "20261211145830", price: 103 }, book(101.8, 3000, 400, 6000))), nowMs: at("14:58:32"), trail: pmTrail });
  ok(main.closing && main.closing.kind === "DUMP" && main.closing.thresholdPct === 1, "a 10% board uses a 1% threshold: −1.17% is a dump there");
  const noRef = core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211145830" }, book(100.5, 3000, 400, 6000))), nowMs: at("14:58:32"), trail: [] });
  ok(noRef.closing === null && /没有 14:57 前的成交价/.test(noRef.lines.join("")), "without a pre-14:57 price the closing deviation is not computed");

  // 2g. 盘后固定价格交易：只对科创板 / 创业板
  const fx = core.auctionRead({ quote: Q({ timeRaw: "20261211151000", price: 104.2 }), nowMs: at("15:10:00"), trail: [] });
  ok(fx.phase === "AFTER_FIXED" && fx.fixedPrice && fx.fixedPrice.eligible === true && fx.fixedPrice.px === 104.2 && /15:05/.test(fx.fixedPrice.rule) && /收盘价/.test(fx.fixedPrice.rule), "STAR stock at 15:10: fixed-price session at the close 104.20");
  const fxMain = core.auctionRead({ quote: Q({ code: "600036", name: "招商银行", timeRaw: "20261211151000", price: 40 }), nowMs: at("15:10:00"), trail: [] });
  ok(fxMain.fixedPrice && fxMain.fixedPrice.eligible === false && /主板/.test(fxMain.fixedPrice.rule), "main-board stock: no fixed-price session");
  const fxGem = core.auctionRead({ quote: Q({ code: "300750", name: "宁德时代", timeRaw: "20261211151000", price: 250 }), nowMs: at("15:10:00"), trail: [] });
  ok(fxGem.fixedPrice.eligible === true, "ChiNext is eligible too");
}

// ---------- 3. 快讯标签：龙虎榜 / 席位 / 净流入 / 风险提示（逐字标题 + 时间，不编席位） ----------
const FLASH = [
  { time: "2026-12-10 17:02:11", title: "龙虎榜丨海正生材今日涨停，量化席位买入3200万元，机构专用席位净卖出1800万元" }, // 合成
  { time: "2026-12-10 11:00:00", title: "神州数码遭大额净卖出，估值消化压力显著" }, // 真实抓取
  { time: "2026-12-10 10:33:15", title: "海正生材涨停，现价20.74元" }, // 真实抓取
  { time: "2026-12-09 18:20:00", title: "某某股份：控股股东拟减持不超过2%股份" }, // 合成
  { time: "2026-12-09 17:30:00", title: "龙虎榜丨两家知名游资营业部合计买入1.2亿元" }, // 合成
  { time: "2026-12-09 16:10:00", title: "沪股通净买入某某股份2.1亿元" }, // 合成
  { time: "2026-12-08 19:00:00", title: "某某股份：股票交易严重异常波动公告" }, // 合成
  { time: "2026-12-08 18:00:00", title: "某某股份收到上交所问询函" }, // 合成
];
{
  const t = core.catalystTags(FLASH);
  const tagsOf = (i) => t.items[i].tags.join(",");
  ok(t.items.length === FLASH.length && t.items[0].title === FLASH[0].title && t.items[0].time === FLASH[0].time && Object.isFrozen(t), "items keep the verbatim title and time, newest first");
  ok(tagsOf(0) === "DRAGON_TIGER,SEAT_QUANT,SEAT_INSTITUTION,NET_OUTFLOW", "dragon-tiger flash naming a quant seat and an institution net sell: " + tagsOf(0));
  ok(tagsOf(1) === "NET_OUTFLOW", "net-sell flash: " + tagsOf(1));
  ok(tagsOf(2) === "", "a plain limit-up flash carries no seat tag");
  ok(tagsOf(3) === "REDUCE" && tagsOf(4) === "DRAGON_TIGER,SEAT_HOT_MONEY" && tagsOf(5) === "NORTHBOUND,NET_INFLOW" && tagsOf(6) === "ABNORMAL" && tagsOf(7) === "INQUIRY", "reduce / hot money / northbound / abnormal / inquiry");
  ok(t.has.DRAGON_TIGER && t.has.SEAT_QUANT && !t.has.LIFT_BAN && t.latest.DRAGON_TIGER.time === "2026-12-10 17:02:11", "summary flags and the latest item per tag");
  ok(core.catalystTags(null).status === "UNVERIFIED" && core.catalystTags([]).status === "EMPTY" && t.status === "OK", "not fetched ≠ fetched-and-empty");
  ok(core.catalystTags([{ time: "2026-12-10 10:00:00", title: "量子计算概念走强" }]).items[0].tags.length === 0, "「量子」is not a quant seat");
}

// ---------- 4. 次日竞价分歧剧本 ----------
{
  const tags = core.catalystTags([FLASH[0], FLASH[2]]);
  const pb = core.auctionPlaybook({ code: "688203", name: "海正生材", lifeState: "RUNNER", shares: 3000, availableShares: 3000, prevClose: 20.74, tags: tags, nowMs: at("08:30:00") });
  ok(pb.status === "OK" && pb.lines.length >= 2 && Object.isFrozen(pb), "a runner with a quant-seat dragon-tiger flash gets an auction script");
  const txt = pb.lines.map((l) => l.when + "→" + l.then).join("\n");
  ok(/量化/.test(txt) && /1,500 股/.test(txt) && /21\.98/.test(txt), "it names the seat type, the half position (1,500) and the +6% gap price 21.98 (20.74 × 1.06): " + txt);
  ok(pb.lines.every((l) => l.evidence && l.evidence.title === FLASH[0].title && l.evidence.time === FLASH[0].time), "every line cites the flash verbatim with its time");
  ok(!BANNED.test(txt), "no filler");
  const main = core.auctionPlaybook({ code: "600036", name: "招商银行", lifeState: "HOLD", shares: 600, availableShares: 600, prevClose: 40, tags: core.catalystTags([FLASH[4]]), nowMs: at("08:30:00") });
  ok(/41\.20/.test(main.lines.map((l) => l.when).join("")), "10% board: the gap line is +3% (41.20)");
  const risk = core.auctionPlaybook({ code: "600036", name: "招商银行", lifeState: "HOLD", shares: 600, availableShares: 600, prevClose: 40, tags: core.catalystTags([FLASH[3], FLASH[7]]), nowMs: at("08:30:00") });
  ok(risk.lines.some((l) => /不加仓|不买/.test(l.then)) && risk.lines.some((l) => l.evidence.title === FLASH[7].title), "risk notices (reduce / inquiry) → no adding at the auction, citing the notice");
  const none = core.auctionPlaybook({ code: "600036", name: "招商银行", lifeState: "HOLD", shares: 600, availableShares: 600, prevClose: 40, tags: core.catalystTags([FLASH[2]]), nowMs: at("08:30:00") });
  ok(none.status === "NONE" && none.lines.length === 0, "no seat / flow / risk flash → no auction script is invented");
  const unv = core.auctionPlaybook({ code: "600036", name: "招商银行", lifeState: "HOLD", shares: 600, availableShares: 600, prevClose: 40, tags: core.catalystTags(null), nowMs: at("08:30:00") });
  ok(unv.status === "UNVERIFIED" && unv.lines.length === 0, "flashes not fetched → unverified");
  const old = core.auctionPlaybook({ code: "688203", name: "海正生材", lifeState: "RUNNER", shares: 3000, availableShares: 3000, prevClose: 20.74, tags: tags, nowMs: bj("2026-12-18T08:30:00") });
  ok(old.status === "NONE", "a dragon-tiger flash from a week ago does not drive tomorrow's auction");
}

// ---------- 5. 昨涨停溢价率 / 昨炸板闷杀率 ----------
{
  const zt = [1, 2, 3, 4, 5, 6].map((i) => ({ code: "60000" + i, name: "样本" + i }));
  const zb = [1, 2, 3, 4, 5].map((i) => ({ code: "00000" + i, name: "炸" + i }));
  const quotes = { "600001": { pct: 10.0, limitPct: 10 }, "600002": { pct: 4 }, "600003": { pct: -2 }, "600004": { pct: 0 }, "600005": { pct: 6 }, "000001": { pct: -6 }, "000002": { pct: -5 }, "000003": { pct: 1 }, "000004": { pct: -9.9 } };
  const m = core.premiumMeter({ cohortDate: "2026-12-10", ztCohort: zt, zbCohort: zb, quotes: quotes, asOf: "2026-12-11 09:45:00", source: "东方财富涨停池 + 腾讯行情 L1" });
  ok(m.status === "OK" && m.zt.count === 6 && m.zt.covered === 5 && m.zt.premiumPct === 3.6, "yesterday's limit-ups: 5 of 6 quoted, mean today +3.6% ((10+4−2+0+6)/5)");
  ok(m.zt.upSharePct === 60 && m.zt.promoted === 1, "60% are up, 1 hit the limit again");
  ok(m.zb.count === 5 && m.zb.covered === 4 && m.zb.killRatePct === 75, "yesterday's broken boards: 3 of 4 quoted are ≤ −5% → 75%");
  ok(/2026-12-10/.test(m.label) && m.asOf === "2026-12-11 09:45:00" && /东方财富/.test(m.source) && Object.isFrozen(m), "labelled with the cohort date, as-of and source");
  const empty = core.premiumMeter({ cohortDate: "2026-12-10", ztCohort: [], zbCohort: [], quotes: {}, asOf: "x" });
  ok(empty.status === "UNVERIFIED" && empty.zt.premiumPct === null && empty.zb.killRatePct === null, "an empty cohort is unverified, never 0%");
  const thin = core.premiumMeter({ cohortDate: "2026-12-10", ztCohort: zt, zbCohort: zb, quotes: { "600001": { pct: 10 } }, asOf: "x" });
  ok(thin.zt.premiumPct === null && /1\/6/.test(thin.zt.note), "one quote out of six is not a market reading");
  ok(core.premiumMeter(null).status === "UNVERIFIED", "no input → unverified");
  // 行情时间还停在名单当天（周末、节假日、还没开盘）：那是涨停当天自己的涨幅，不是“今天的表现”
  const sameDay = {};
  Object.keys(quotes).forEach((k) => (sameDay[k] = Object.assign({ time: "20261210150003" }, quotes[k])));
  const wk = core.premiumMeter({ cohortDate: "2026-12-10", ztCohort: zt, zbCohort: zb, quotes: sameDay, asOf: "x" });
  ok(wk.status === "UNVERIFIED" && wk.zt.premiumPct === null && wk.zt.covered === 0 && /2026-12-10/.test(wk.zt.note) && /还没有/.test(wk.zt.note), "quotes still stamped on the cohort day are not read as today's premium: " + wk.zt.note);
  const nextDay = {};
  Object.keys(quotes).forEach((k) => (nextDay[k] = Object.assign({ time: "20261211094500" }, quotes[k])));
  ok(core.premiumMeter({ cohortDate: "2026-12-10", ztCohort: zt, zbCohort: zb, quotes: nextDay, asOf: "x" }).zt.premiumPct === 3.6, "quotes stamped on a later day count");
}

// ---------- 6. 唯一的情绪温度 ----------
const IDX = (sym, name, px, hi, lo, pct, prev) => ({ sym, name, price: px, high: hi, low: lo, pct, prevClose: prev, asOf: "2026-12-11 14:10:00" });
{
  const strong = [IDX("sh000001", "上证指数", 3680, 3684, 3640, 1.1, 3640), IDX("sz399001", "深证成指", 11900, 11910, 11700, 1.6, 11712), IDX("sz399006", "创业板指", 2500, 2505, 2450, 2.0, 2451), IDX("sh000688", "科创50", 1200, 1202, 1170, 2.4, 1172), IDX("bj899050", "北证50", 1500, 1503, 1480, 1.2, 1482), IDX("sh000300", "沪深300", 4300, 4304, 4260, 0.9, 4262)];
  const t = core.marketTemperature({ indices: strong, pulse: { ztCount: 80, zbCount: 20, asOf: "2026-12-11 14:10:05", source: "东方财富涨停池" }, margin: null, nowMs: at("14:10:10") });
  ok(t.status === "OK" && t.score >= 75 && t.label === "过热" && Object.isFrozen(t), "everything near the high with 80 sealed vs 20 broken → hot (" + t.score + ")");
  const ci = t.components.find((c) => c.key === "index");
  const cb = t.components.find((c) => c.key === "board");
  const cm = t.components.find((c) => c.key === "margin");
  ok(ci.verified && ci.used === 6 && cb.verified && cb.score === 80 && cb.value === "封板 80 / 炸板 20", "components: 6 indices, seal rate 80%");
  ok(cm.verified === false && /未核验/.test(cm.value) && cm.weight === 0, "margin balance not fetched → shown as unverified, weight 0");
  ok(t.score === Math.round(ci.score * 0.6 + cb.score * 0.4), "score = 60% index + 40% boards, exactly");
  const weak = strong.map((x) => IDX(x.sym, x.name, x.low + (x.high - x.low) * 0.05, x.high, x.low, -1.8, x.prevClose));
  const cold = core.marketTemperature({ indices: weak, pulse: { ztCount: 8, zbCount: 30, asOf: "x" }, margin: null, nowMs: at("14:10:10") });
  ok(cold.score < 25 && cold.label === "冰点", "near the lows, −1.8%, seal rate 21% → ice (" + cold.score + ")");
  ok(cold.score !== t.score, "the score moves with the tape");
  // 只有指数
  const idxOnly = core.marketTemperature({ indices: strong, pulse: null, margin: null, nowMs: at("14:10:10") });
  ok(idxOnly.status === "PARTIAL" && idxOnly.score === Math.round(ci.score) && /涨停炸板家数未核验/.test(idxOnly.note), "no board counts → index only, flagged partial");
  // 指数不够
  const few = core.marketTemperature({ indices: strong.slice(0, 2), pulse: { ztCount: 80, zbCount: 20 }, margin: null, nowMs: at("14:10:10") });
  ok(few.status === "UNVERIFIED" && few.score === null && few.label === "未核验", "two indices are not a market: no score");
  ok(core.marketTemperature({ indices: [], pulse: null, margin: null }).score === null && core.marketTemperature(null).status === "UNVERIFIED", "nothing in → nothing out");
  // 家数太少不算
  const thin = core.marketTemperature({ indices: strong, pulse: { ztCount: 3, zbCount: 2 }, margin: null, nowMs: at("09:31:00") });
  ok(thin.components.find((c) => c.key === "board").verified === false && thin.status === "PARTIAL", "5 boards in total is too few to call a seal rate");
  // 两融：带真实日期的 T-1 徽标，不进分数
  const withM = core.marketTemperature({ indices: strong, pulse: { ztCount: 80, zbCount: 20 }, margin: { date: "2026-12-10", balanceYi: 18652.3, chgYi: -41.2, source: "交易所两融" }, nowMs: at("14:10:10") });
  const mm = withM.components.find((c) => c.key === "margin");
  ok(mm.verified && /T-1/.test(mm.label) && /2026-12-10/.test(mm.value) && /−41\.2 亿/.test(mm.value) && withM.score === t.score, "margin shows as a dated T-1 badge and does not move the live score");
  // 午后冲高回落（倒 V）
  const invV = strong.map((x) => IDX(x.sym, x.name, x.low + (x.high - x.low) * 0.1, x.high, x.low, -0.6, x.prevClose));
  const iv = core.marketTemperature({ indices: invV, pulse: { ztCount: 30, zbCount: 45 }, margin: null, nowMs: at("14:20:00") });
  ok(iv.shape === "INVERTED_V" && /冲高回落/.test(iv.shapeText) && /不开新仓|不追/.test(iv.shapeText), "afternoon: highs ≥ +0.5% earlier, now in the bottom quarter of the range → inverted V");
  ok(core.marketTemperature({ indices: invV, pulse: null, margin: null, nowMs: at("10:00:00") }).shape === null, "the same numbers at 10:00 are not an afternoon reversal");
  ok(t.shape === null, "a market at its highs is not an inverted V");
  const vRev = strong.map((x) => IDX(x.sym, x.name, x.low + (x.high - x.low) * 0.9, x.prevClose * 1.002, x.prevClose * 0.985, 0.1, x.prevClose));
  ok(core.marketTemperature({ indices: vRev, pulse: null, margin: null, nowMs: at("14:20:00") }).shape === "V_REVERSAL", "lows ≤ −0.5% earlier, now in the top quarter → V reversal");
}

// ---------- 7. 四条外盘传导链（双向） ----------
const G = (key, chg, price) => ({ key, chgPct: chg, price: price === undefined ? 100 : price, asOf: "2026-12-11T00:10:00.000Z" });
{
  const boards = [{ name: "半导体", pct: 2.1 }, { name: "存储芯片", pct: 3.0 }, { name: "CPO概念", pct: -2.4 }, { name: "算力", pct: -1.6 }, { name: "银行", pct: 0.3 }, { name: "电力", pct: 0.5 }, { name: "煤炭", pct: -0.1 }];
  const tr = core.transmission({ items: [G("SOX", -3.2), G("SKHYNIX", -5.1), G("SAMSUNG", -2.0), G("KOSPI", -1.5), G("NDX", -2.2), G("USDCNH", 0.45, 7.31), G("VIX", 18, 24.5)], boards: boards, csi300Pct: -0.9, nowMs: at("10:00:00") });
  ok(tr.chains.length === 4 && tr.chains.map((c) => c.key).join(",") === "CHIP,AI,FX,VIX" && Object.isFrozen(tr), "four chains in a fixed order");
  const chip = tr.chains[0];
  ok(chip.status === "OK" && chip.lead.bias === "HEADWIND" && chip.home.pct === 2.55 && chip.relation === "HOME_DEFIES_HEADWIND", "chips: overseas −3%, home boards +2.55% → home defies the headwind");
  ok(/独立/.test(chip.text) && /半导体/.test(chip.home.names.join("")) && chip.lead.legs.every((l) => l.asOf), "the text says the home tape is independent, names the boards, and every leg carries its time");
  const ai = tr.chains[1];
  ok(ai.relation === "CONFIRMED_DOWN" && ai.home.pct === -2 && /CPO概念/.test(ai.home.names.join("")), "AI: NDX −2.2% and home boards −2.0% → confirmed");
  const fx = tr.chains[2];
  ok(fx.lead.bias === "HEADWIND" && fx.relation === "CONFIRMED_DOWN" && /7\.31/.test(fx.text), "FX: USDCNH +0.45% (weaker yuan) with CSI 300 −0.9% → confirmed, with the level");
  const vix = tr.chains[3];
  ok(vix.capFactor === 0.5 && /24\.5/.test(vix.text) && /减半/.test(vix.text), "VIX 24.5 → single-position cap halved");
  ok(chip.insulated.length >= 2 && chip.insulated.every((b) => /银行|电力|煤炭/.test(b.name) && typeof b.pct === "number"), "insulated home sectors are named with their live change");
  // 双向：外盘大涨，国内不跟
  const up = core.transmission({ items: [G("SOX", 3.5), G("SKHYNIX", 4.0), G("SAMSUNG", 2.0), G("KOSPI", 1.2), G("NDX", 2.0), G("USDCNH", -0.4, 7.2), G("VIX", -8, 13.2)], boards: [{ name: "半导体", pct: -1.2 }, { name: "算力", pct: 2.5 }], csi300Pct: 1.1, nowMs: at("10:00:00") });
  ok(up.chains[0].relation === "HOME_FADES_TAILWIND" && /不接/.test(up.chains[0].text), "chips: overseas +3% but home −1.2% → the tailwind is being sold");
  ok(up.chains[1].relation === "CONFIRMED_UP" && up.chains[2].relation === "CONFIRMED_UP" && up.chains[3].capFactor === 1, "AI and FX confirmed up; VIX 13.2 → normal cap");
  // 开盘前：国内还没有数 → 给明早的 If-Then
  const pre = core.transmission({ items: [G("SOX", -3.2), G("SKHYNIX", -5.1), G("SAMSUNG", -2.0), G("KOSPI", -1.5)], boards: null, csi300Pct: null, nowMs: at("08:40:00") });
  ok(pre.chains[0].relation === "PENDING" && pre.chains[0].script.length === 2 && pre.chains[0].script.every((s) => s.when && s.then && !BANNED.test(s.when + s.then)), "before the open the chip chain gives two if-then lines for the auction");
  ok(pre.chains[1].status === "UNVERIFIED" && pre.chains[2].status === "UNVERIFIED" && pre.chains[3].status === "UNVERIFIED" && pre.chains[3].capFactor === null, "legs that were not fetched leave their chains unverified (no cap is invented)");
  // 过期 / 没时间戳
  const staleItems = [Object.assign(G("SOX", -3.2), { asOf: "2026-12-01T00:00:00.000Z" }), { key: "NDX", chgPct: -2 }];
  const st = core.transmission({ items: staleItems, boards: boards, csi300Pct: 0, nowMs: at("10:00:00") });
  ok(st.chains[0].status === "UNVERIFIED" && st.chains[1].status === "UNVERIFIED" && /过期|没有行情时间/.test(st.chains[0].text + st.chains[1].text), "stale or unstamped legs are refused");
  // VIX 档位
  const capOf = (lvl) => core.transmission({ items: [G("VIX", 0, lvl)], boards: null, nowMs: at("10:00:00") }).chains[3].capFactor;
  ok(capOf(15.9) === 1 && capOf(22) === 0.5 && capOf(29.9) === 0.5 && capOf(30) === 0, "VIX bands: <22 normal, 22–30 half, ≥30 no new positions");
  ok(core.transmission(null).chains.every((c) => c.status === "UNVERIFIED"), "no input → four unverified chains");
}
console.log("[PASS] unit_auction_desk: " + n + " assertions");
