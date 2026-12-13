#!/usr/bin/env node
"use strict";
/*
 * 观潮 · 条件单参数表 / 美东作息时钟 / QMT·Ptrade 只读信号导出 —— 单元测试（GC-21、GC-22）
 * 纯 Node 脚本，无测试框架：node tests/unit_conditional_order_planner.js
 *
 * 行情样本：仓库静态数据集（data/*.js，最后一根日线 2026-12-09）；持仓是演示假设：
 *   002081 3,000 股 @ 4.60（一笔期初底仓）、000400 600 股 @ 26.00（分三笔等量买入）。
 * 人工样本：mkPlan() 构造的边界方案只用于覆盖状态分支，价格是测试用数字，不代表任何行情。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;

function show(v) {
  try {
    return typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v);
  } catch (e) {
    return String(v);
  }
}
function ok(cond, msg) {
  if (!cond) throw new Error("CONDITIONAL ORDER PLANNER ASSERTION FAILED: " + msg);
  passed++;
}
function eq(actual, expected, msg) {
  ok(Object.is(actual, expected), msg + " (expected " + show(expected) + ", got " + show(actual) + ")");
}
function throws(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch (e) {
    threw = true;
  }
  ok(threw, msg + " (expected an exception)");
}

function run() {
  const L = require("../assets/ashare_ledger.js");
  const P = require("../assets/conditional_order_planner.js");

  // ------------------------------------------------------------------
  // 0. 模块外形
  // ------------------------------------------------------------------
  eq(P.VERSION, "4.1.0", "VERSION is 4.1.0");
  ok(globalThis.GuanChaoOrderPlanner === P, "UMD wrapper publishes globalThis.GuanChaoOrderPlanner");
  [
    "usEasternDstWindowUtcMs", "isUsEasternDst", "toEastern", "toBeijing", "easternToUtcMs", "beijingToUtcMs",
    "asharePhase", "sessionClock", "buildConditionalOrders", "toTableRows", "toCsv",
    "sha256Hex", "utf8Encode", "canonicalJson", "toVendorCode", "planToSignal",
    "buildSignalManifest", "verifySignalManifest", "exportSignalsForQmt", "exportSignalsForPtrade"
  ].forEach((fn) => ok(typeof P[fn] === "function", "exports function " + fn));
  ok(typeof P.COMPLIANCE_NOTICE === "string" && P.COMPLIANCE_NOTICE.length > 40, "exports COMPLIANCE_NOTICE");

  const src = fs.readFileSync(path.join(ROOT, "assets/conditional_order_planner.js"), "utf8");
  ok(src.startsWith('"use strict";\n(function (root, factory) {'), "source opens with the same UMD shape as ashare_ledger.js");
  ok(/root\.GuanChaoOrderPlanner = api;/.test(src) && /module\.exports = api;/.test(src), "UMD assigns root global and module.exports");
  [
    [/Date\.now\s*\(/, "Date.now()"],
    [/new Date\(\s*\)/, "new Date() without argument"],
    [/\bfetch\s*\(/, "fetch("],
    [/XMLHttpRequest/, "XMLHttpRequest"],
    [/\bdocument\./, "document."],
    [/localStorage/, "localStorage"],
    [/Math\.random/, "Math.random"],
    [/require\(\s*["']crypto["']\s*\)/, "require('crypto')"],
    [/\bIntl\./, "Intl."],
    [/\?\?/, "ES2020 nullish coalescing"],
    [/\?\.[A-Za-z_$(\[]/, "ES2020 optional chaining"],
    [/\d+n\b(?![A-Za-z"'])/, "BigInt literal"]
  ].forEach((pair) => ok(!pair[0].test(src), "source is pure / ES2019: no " + pair[1]));

  // ------------------------------------------------------------------
  // 1. 美东夏令时：第一性原理（3 月第二个周日 02:00 → 11 月第一个周日 02:00）
  // ------------------------------------------------------------------
  const U = Date.UTC;
  const KNOWN_DST = {
    2024: [10, 3], 2025: [9, 2], 2026: [8, 1], 2027: [14, 7], 2028: [12, 5], 2029: [11, 4], 2030: [10, 3]
  };
  Object.keys(KNOWN_DST).forEach((yStr) => {
    const y = Number(yStr);
    const w = P.usEasternDstWindowUtcMs(y);
    eq(w.startMs, U(y, 2, KNOWN_DST[y][0], 7, 0, 0), y + " DST starts second Sunday of March 02:00 EST (07:00 UTC)");
    eq(w.endMs, U(y, 10, KNOWN_DST[y][1], 6, 0, 0), y + " DST ends first Sunday of November 02:00 EDT (06:00 UTC)");
    eq(new Date(w.startMs).getUTCDay(), 0, y + " DST start falls on a Sunday");
    eq(new Date(w.endMs).getUTCDay(), 0, y + " DST end falls on a Sunday");
  });

  // 2026 春季切换瞬间：01:59:59 EST → 03:00:00 EDT
  const springBefore = P.toEastern(U(2026, 2, 8, 6, 59, 59));
  const springAt = P.toEastern(U(2026, 2, 8, 7, 0, 0));
  eq(P.isUsEasternDst(U(2026, 2, 8, 6, 59, 59)), false, "one second before the March switch is still EST");
  eq(P.isUsEasternDst(U(2026, 2, 8, 7, 0, 0)), true, "the March switch instant is EDT");
  eq(springBefore.date + " " + springBefore.time + " " + springBefore.abbr, "2026-03-08 01:59:59 EST", "March switch: last EST second");
  eq(springAt.date + " " + springAt.time + " " + springAt.abbr, "2026-03-08 03:00:00 EDT", "March switch: clock jumps to 03:00 EDT");
  eq(springBefore.offsetMinutes, -300, "EST offset is -300 minutes");
  eq(springAt.offsetMinutes, -240, "EDT offset is -240 minutes");

  // 2026 秋季切换瞬间：01:59:59 EDT → 01:00:00 EST
  const fallBefore = P.toEastern(U(2026, 10, 1, 5, 59, 59));
  const fallAt = P.toEastern(U(2026, 10, 1, 6, 0, 0));
  eq(P.isUsEasternDst(U(2026, 10, 1, 5, 59, 59)), true, "one second before the November switch is still EDT");
  eq(P.isUsEasternDst(U(2026, 10, 1, 6, 0, 0)), false, "the November switch instant is EST");
  eq(fallBefore.date + " " + fallBefore.time + " " + fallBefore.abbr, "2026-11-01 01:59:59 EDT", "November switch: last EDT second");
  eq(fallAt.date + " " + fallAt.time + " " + fallAt.abbr, "2026-11-01 01:00:00 EST", "November switch: clock falls back to 01:00 EST");

  // 两个时制各取一个普通日期
  const winter = P.toEastern(U(2026, 11, 10, 1, 15, 0));
  eq(winter.date + " " + winter.hhmm, "2026-12-09 20:15", "winter: 2026-12-10 01:15Z is 2026-12-09 20:15 ET");
  eq(winter.isDst, false, "December is standard time");
  eq(winter.label, "美东冬令时", "winter label");
  eq(winter.weekday, 3, "2026-12-09 is a Wednesday in ET");
  eq(winter.weekdayLabel, "周三", "weekday label in Chinese");
  const summer = P.toEastern(U(2026, 6, 15, 1, 15, 0));
  eq(summer.date + " " + summer.hhmm, "2026-07-14 21:15", "summer: 2026-07-15 01:15Z is 2026-07-14 21:15 ET");
  eq(summer.isDst, true, "July is daylight time");
  eq(summer.label, "美东夏令时", "summer label");

  // 北京时间无夏令时
  const bj = P.toBeijing(U(2026, 11, 10, 1, 15, 0));
  eq(bj.date + " " + bj.time, "2026-12-10 09:15:00", "Beijing is UTC+8");
  eq(bj.offsetMinutes, 480, "Beijing offset is +480 minutes");
  eq(bj.weekday, 4, "2026-12-10 is a Thursday in Beijing");
  eq(P.toBeijing(U(2026, 6, 15, 1, 15, 0)).time, "09:15:00", "Beijing has no DST: same 09:15 in July");
  eq(P.toBeijing(U(2026, 11, 31, 16, 0, 0)).date, "2027-01-01", "Beijing date rolls over the year boundary");

  // 本地时间 → UTC
  eq(P.beijingToUtcMs(2026, 12, 10, 9, 15, 0), U(2026, 11, 10, 1, 15, 0), "beijingToUtcMs");
  eq(P.easternToUtcMs(2026, 12, 9, 22, 0, 0), U(2026, 11, 10, 3, 0, 0), "easternToUtcMs in winter (EST, +5h)");
  eq(P.easternToUtcMs(2026, 7, 14, 22, 0, 0), U(2026, 6, 15, 2, 0, 0), "easternToUtcMs in summer (EDT, +4h)");
  eq(P.easternToUtcMs(2026, 3, 8, 1, 59, 59), U(2026, 2, 8, 6, 59, 59), "easternToUtcMs just before spring forward");
  eq(P.easternToUtcMs(2026, 3, 8, 3, 0, 0), U(2026, 2, 8, 7, 0, 0), "easternToUtcMs at 03:00 EDT on the switch day");
  eq(P.easternToUtcMs(2026, 3, 8, 2, 30, 0), U(2026, 2, 8, 7, 30, 0), "non-existent 02:30 is read as standard time (lands on 03:30 EDT)");
  eq(P.easternToUtcMs(2026, 11, 1, 1, 30, 0), U(2026, 10, 1, 5, 30, 0), "ambiguous 01:30 resolves to the first (EDT) occurrence");
  eq(P.easternToUtcMs(2026, 11, 1, 2, 0, 0), U(2026, 10, 1, 7, 0, 0), "02:00 after fall back is EST");

  // 用 Node 自带 ICU 的 America/New_York 做旁证（模块本身不依赖 Intl）
  let intlOk = false;
  try {
    intlOk = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" })
      .format(new Date(U(2026, 0, 1, 17, 0, 0))) === "12";
  } catch (e) {
    intlOk = false;
  }
  if (intlOk) {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
    });
    const STEP = (3 * 60 + 17) * 60000; // 3 小时 17 分步长，跨 2024–2030
    for (let y = 2024; y <= 2030; y++) {
      let mismatch = null;
      let samples = 0;
      for (let t = U(y, 0, 1); t < U(y + 1, 0, 1) && !mismatch; t += STEP) {
        const parts = {};
        fmt.formatToParts(new Date(t)).forEach((p) => { parts[p.type] = p.value; });
        const want = parts.year + "-" + parts.month + "-" + parts.day + " " + parts.hour + ":" + parts.minute + ":" + parts.second;
        const mine = P.toEastern(t);
        if (mine.date + " " + mine.time !== want) mismatch = new Date(t).toISOString() + " want " + want + " got " + mine.date + " " + mine.time;
        samples++;
      }
      ok(!mismatch && samples > 2600, y + " toEastern matches ICU America/New_York on " + samples + " samples" + (mismatch ? ": " + mismatch : ""));
    }
    // 切换瞬间前后逐秒对照
    [U(2026, 2, 8, 7, 0, 0), U(2026, 10, 1, 6, 0, 0), U(2027, 2, 14, 7, 0, 0), U(2027, 10, 7, 6, 0, 0)].forEach((edge) => {
      let bad = null;
      for (let t = edge - 5000; t <= edge + 5000 && !bad; t += 1000) {
        const parts = {};
        fmt.formatToParts(new Date(t)).forEach((p) => { parts[p.type] = p.value; });
        const want = parts.year + "-" + parts.month + "-" + parts.day + " " + parts.hour + ":" + parts.minute + ":" + parts.second;
        const mine = P.toEastern(t);
        if (mine.date + " " + mine.time !== want) bad = new Date(t).toISOString();
      }
      ok(!bad, "toEastern matches ICU second-by-second around " + new Date(edge).toISOString() + (bad ? " (first mismatch " + bad + ")" : ""));
    });
  } else {
    console.log("  (note) this Node build has no America/New_York ICU data; skipped the Intl cross-check");
  }

  // ------------------------------------------------------------------
  // 2. A 股交易阶段：每个边界分钟
  // ------------------------------------------------------------------
  const bjt = (y, mo, d, h, mi, s) => U(y, mo - 1, d, h - 8, mi, s || 0);
  const BOUNDARIES = [
    ["00:00:00", "PRE_MARKET"], ["09:14:59", "PRE_MARKET"],
    ["09:15:00", "OPEN_AUCTION_CANCELABLE"], ["09:19:59", "OPEN_AUCTION_CANCELABLE"],
    ["09:20:00", "OPEN_AUCTION_LOCKED"], ["09:24:59", "OPEN_AUCTION_LOCKED"],
    ["09:25:00", "PRE_OPEN_GAP"], ["09:29:59", "PRE_OPEN_GAP"],
    ["09:30:00", "AM_CONTINUOUS"], ["11:29:59", "AM_CONTINUOUS"],
    ["11:30:00", "LUNCH_BREAK"], ["12:59:59", "LUNCH_BREAK"],
    ["13:00:00", "PM_CONTINUOUS"], ["14:56:59", "PM_CONTINUOUS"],
    ["14:57:00", "CLOSE_AUCTION"], ["14:59:59", "CLOSE_AUCTION"],
    ["15:00:00", "CLOSED"], ["23:59:59", "CLOSED"]
  ];
  [[2026, 12, 10, "winter"], [2026, 7, 15, "summer"]].forEach((day) => {
    BOUNDARIES.forEach((b) => {
      const hms = b[0].split(":").map(Number);
      const ph = P.asharePhase(bjt(day[0], day[1], day[2], hms[0], hms[1], hms[2]));
      eq(ph.code, b[1], "phase at " + b[0] + " BJT (" + day[3] + " weekday)");
    });
  });

  const LABELS = {
    PRE_MARKET: "盘前", OPEN_AUCTION_CANCELABLE: "集合竞价", OPEN_AUCTION_LOCKED: "集合竞价", AM_CONTINUOUS: "连续竞价上午",
    LUNCH_BREAK: "午休", PM_CONTINUOUS: "连续竞价下午", CLOSE_AUCTION: "收盘集合竞价", CLOSED: "已收盘"
  };
  BOUNDARIES.forEach((b) => {
    if (!LABELS[b[1]]) return;
    const hms = b[0].split(":").map(Number);
    const ph = P.asharePhase(bjt(2026, 12, 10, hms[0], hms[1], hms[2]));
    ok(ph.label.indexOf(LABELS[b[1]]) === 0, "phase label for " + b[1] + " starts with " + LABELS[b[1]] + " (got " + ph.label + ")");
  });

  // 09:20 不可撤单边界
  const p0919 = P.asharePhase(bjt(2026, 12, 10, 9, 19, 59));
  const p0920 = P.asharePhase(bjt(2026, 12, 10, 9, 20, 0));
  eq(p0919.canCancel, true, "09:19:59 auction orders can still be cancelled");
  eq(p0920.canCancel, false, "09:20:00 auction orders can no longer be cancelled");
  ok(p0919.isAuction && p0920.isAuction, "09:15–09:25 is the opening call auction");
  ok(/可撤单/.test(p0919.label) && /不可撤单/.test(p0920.label), "auction labels state the cancel rule");
  eq(p0919.endsAt, "09:20", "cancelable window ends at 09:20");
  eq(p0920.startsAt + "–" + p0920.endsAt, "09:20–09:25", "locked window is 09:20–09:25");
  eq(P.asharePhase(bjt(2026, 12, 10, 9, 17, 30)).minutesToEnd, 3, "09:17:30 → 3 minutes (rounded up) to the 09:20 boundary");
  eq(P.asharePhase(bjt(2026, 12, 10, 14, 57, 0)).canCancel, false, "closing call auction does not accept cancels");
  eq(P.asharePhase(bjt(2026, 12, 10, 10, 0, 0)).canCancel, true, "continuous trading accepts cancels");
  eq(P.asharePhase(bjt(2026, 12, 10, 10, 0, 0)).isContinuous, true, "10:00 is continuous trading");
  eq(P.asharePhase(bjt(2026, 12, 10, 12, 0, 0)).isContinuous, false, "lunch break is not continuous trading");
  eq(P.asharePhase(bjt(2026, 12, 10, 9, 27, 0)).canCancel, false, "09:25–09:30 gap: cancels are not processed");

  // 周末按北京日期判断
  eq(P.asharePhase(bjt(2026, 12, 12, 10, 0, 0)).code, "WEEKEND", "Saturday (Beijing) is weekend");
  eq(P.asharePhase(bjt(2026, 12, 13, 10, 0, 0)).code, "WEEKEND", "Sunday (Beijing) is weekend");
  eq(P.asharePhase(bjt(2026, 12, 12, 10, 0, 0)).label, "周末", "weekend label");
  const friEveningEt = P.easternToUtcMs(2026, 12, 11, 20, 30, 0); // 周五晚美东 = 周六上午北京
  eq(P.toEastern(friEveningEt).weekday, 5, "sanity: that instant is Friday in ET");
  eq(P.asharePhase(friEveningEt).code, "WEEKEND", "Friday evening ET is Saturday in Beijing → weekend");
  const sunEveningEt = P.easternToUtcMs(2026, 12, 13, 20, 15, 0); // 周日晚美东 = 周一 09:15 北京
  eq(P.toEastern(sunEveningEt).weekday, 0, "sanity: that instant is Sunday in ET");
  eq(P.asharePhase(sunEveningEt).code, "OPEN_AUCTION_CANCELABLE", "Sunday 20:15 ET is Monday 09:15 Beijing → auction, not weekend");

  // 休市日历：未提供时不装懂
  const noCal = P.sessionClock(bjt(2026, 12, 10, 10, 0, 0));
  eq(noCal.tradingDay.calendarNote, "休市日历未提供", "no holiday calendar → says 休市日历未提供");
  eq(noCal.tradingDay.isHoliday, null, "no calendar → isHoliday is null (unknown)");
  eq(noCal.tradingDay.isTradingDay, null, "no calendar → weekday trading status is unknown, not asserted");
  eq(noCal.tradingDay.isWeekend, false, "weekday is not weekend");
  const withCal = P.sessionClock(bjt(2026, 12, 10, 10, 0, 0), { holidays: ["2026-12-25"] });
  eq(withCal.tradingDay.calendarNote, null, "calendar supplied → no note");
  eq(withCal.tradingDay.isHoliday, false, "calendar supplied, date not listed → not a holiday");
  eq(withCal.tradingDay.isTradingDay, true, "calendar supplied → weekday is a trading day");
  const onHoliday = P.sessionClock(bjt(2026, 12, 10, 10, 0, 0), { holidays: ["2026-12-10"] });
  eq(onHoliday.phase.code, "HOLIDAY", "listed holiday → HOLIDAY phase");
  eq(onHoliday.tradingDay.isHoliday, true, "listed holiday → isHoliday true");
  eq(onHoliday.tradingDay.isTradingDay, false, "listed holiday → not a trading day");
  eq(onHoliday.session.date, "2026-12-11", "holiday → next session is the following weekday");
  const wk = P.sessionClock(bjt(2026, 12, 12, 10, 0, 0));
  eq(wk.tradingDay.isWeekend, true, "Saturday → isWeekend");
  eq(wk.tradingDay.isTradingDay, false, "weekend is certainly not a trading day even without a calendar");
  eq(wk.session.date, "2026-12-14", "weekend → next session is Monday");

  // ------------------------------------------------------------------
  // 3. sessionClock：早盘黄金 90 分钟与 ET 22:00 条件单截止
  // ------------------------------------------------------------------
  const c1 = P.sessionClock(bjt(2026, 12, 10, 9, 15, 0));
  eq(c1.utcIso, "2026-12-10T01:15:00.000Z", "utcIso");
  eq(c1.beijing.date + " " + c1.beijing.hhmm, "2026-12-10 09:15", "clock Beijing time");
  eq(c1.eastern.date + " " + c1.eastern.hhmm, "2026-12-09 20:15", "clock Eastern time (winter)");
  eq(c1.eastern.isDst, false, "clock reports ET not in DST");
  eq(c1.beijingAheadHours, 13, "Beijing is 13h ahead of ET in winter");
  eq(c1.phase.code, "OPEN_AUCTION_CANCELABLE", "clock phase at 09:15");
  eq(c1.session.date, "2026-12-10", "session date is today's Beijing date before the close");
  eq(c1.windows.golden90.beijingStart + "–" + c1.windows.golden90.beijingEnd, "09:15–10:45", "golden 90 is BJT 09:15–10:45");
  eq(c1.windows.golden90.easternStart + "–" + c1.windows.golden90.easternEnd, "20:15–21:45", "golden 90 is ET 20:15–21:45 in winter");
  eq(c1.windows.golden90.easternDate, "2026-12-09", "golden 90 falls on the previous ET calendar day");
  eq(c1.windows.golden90.status, "ACTIVE", "golden 90 is active at 09:15");
  eq(c1.windows.golden90.minutesToStart, 0, "golden 90 already started");
  eq(c1.windows.golden90.minutesToEnd, 90, "90 minutes left at the start");
  eq(c1.windows.golden90.endMs - c1.windows.golden90.startMs, 90 * 60000, "golden window spans exactly 90 minutes");
  eq(c1.windows.orderDeadline.easternTime, "22:00", "order deadline is ET 22:00");
  eq(c1.windows.orderDeadline.easternDate, "2026-12-09", "order deadline ET date");
  eq(c1.windows.orderDeadline.beijingDate + " " + c1.windows.orderDeadline.beijingTime, "2026-12-10 11:00", "ET 22:00 is BJT 11:00 in winter");
  eq(c1.windows.orderDeadline.deadlineMs, U(2026, 11, 10, 3, 0, 0), "deadline instant (winter)");
  eq(c1.windows.orderDeadline.minutesRemaining, 105, "105 minutes to the deadline at ET 20:15");
  eq(c1.windows.orderDeadline.passed, false, "deadline not passed");

  const c2 = P.sessionClock(bjt(2026, 7, 15, 9, 15, 0));
  eq(c2.eastern.date + " " + c2.eastern.hhmm, "2026-07-14 21:15", "clock Eastern time (summer)");
  eq(c2.eastern.isDst, true, "clock reports ET in DST");
  eq(c2.beijingAheadHours, 12, "Beijing is 12h ahead of ET in summer");
  eq(c2.windows.golden90.easternStart + "–" + c2.windows.golden90.easternEnd, "21:15–22:45", "golden 90 is ET 21:15–22:45 in summer");
  eq(c2.windows.orderDeadline.beijingDate + " " + c2.windows.orderDeadline.beijingTime, "2026-07-15 10:00", "ET 22:00 is BJT 10:00 in summer");
  eq(c2.windows.orderDeadline.minutesRemaining, 45, "45 minutes to the deadline at ET 21:15 in summer");

  const c3 = P.sessionClock(bjt(2026, 12, 10, 8, 0, 0));
  eq(c3.phase.code, "PRE_MARKET", "08:00 is pre-market");
  eq(c3.windows.golden90.status, "UPCOMING", "golden 90 upcoming at 08:00");
  eq(c3.windows.golden90.minutesToStart, 75, "75 minutes to the golden window at BJT 08:00 (ET 19:00)");
  eq(c3.windows.golden90.minutesToEnd, 165, "165 minutes to the end of the golden window");
  eq(c3.windows.orderDeadline.minutesRemaining, 180, "180 minutes to the ET 22:00 deadline");
  eq(P.sessionClock(bjt(2026, 12, 10, 9, 14, 30)).windows.golden90.minutesToStart, 1, "30 seconds before the window rounds up to 1 minute");

  const c4 = P.sessionClock(bjt(2026, 12, 10, 10, 45, 0));
  eq(c4.windows.golden90.status, "ENDED", "golden 90 ended at 10:45:00");
  eq(c4.windows.golden90.minutesToEnd, 0, "no minutes left once ended");
  eq(c4.windows.orderDeadline.minutesRemaining, 15, "15 minutes from the end of the golden window to ET 22:00 in winter");
  eq(P.sessionClock(bjt(2026, 12, 10, 10, 44, 59)).windows.golden90.status, "ACTIVE", "golden 90 still active at 10:44:59");

  const c5 = P.sessionClock(bjt(2026, 12, 10, 13, 30, 0));
  eq(c5.phase.code, "PM_CONTINUOUS", "13:30 afternoon session");
  eq(c5.session.date, "2026-12-10", "afternoon still belongs to today's session");
  eq(c5.windows.orderDeadline.passed, true, "deadline passed in the afternoon");
  eq(c5.windows.orderDeadline.minutesRemaining, 0, "no minutes remaining after the deadline");
  eq(P.sessionClock(U(2026, 11, 10, 3, 0, 0)).windows.orderDeadline.passed, true, "deadline counts as passed at exactly ET 22:00:00");
  eq(P.sessionClock(U(2026, 11, 10, 2, 59, 59)).windows.orderDeadline.passed, false, "deadline not passed at ET 21:59:59");

  const c6 = P.sessionClock(bjt(2026, 12, 10, 15, 0, 0));
  eq(c6.phase.code, "CLOSED", "15:00 closed");
  eq(c6.session.date, "2026-12-11", "after the close the clock targets the next trading day");
  eq(c6.session.isToday, false, "next session is not today");
  eq(c6.windows.golden90.status, "UPCOMING", "next golden window is upcoming");
  eq(c6.windows.golden90.minutesToStart, 18 * 60 + 15, "18h15m from the close to the next 09:15");
  eq(c6.windows.golden90.easternDate, "2026-12-10", "next golden window ET date");
  eq(P.sessionClock(bjt(2026, 12, 11, 16, 0, 0)).session.date, "2026-12-14", "Friday after the close → Monday");
  eq(P.sessionClock(bjt(2026, 12, 11, 16, 0, 0), { holidays: ["2026-12-14"] }).session.date, "2026-12-15", "Friday after the close with Monday holiday → Tuesday");

  // 换时制的那一周：窗口映射自动跟随
  eq(P.sessionClock(bjt(2026, 10, 30, 8, 0, 0)).windows.golden90.easternStart, "21:15", "Fri 2026-10-30 (before fall back): golden window starts ET 21:15");
  const novMon = P.sessionClock(bjt(2026, 11, 2, 8, 0, 0));
  eq(novMon.windows.golden90.easternStart, "20:15", "Mon 2026-11-02 (after fall back): golden window starts ET 20:15");
  eq(novMon.windows.golden90.easternDate, "2026-11-01", "Mon 2026-11-02 golden window is on Sunday 11-01 in ET");
  eq(novMon.windows.orderDeadline.beijingTime, "11:00", "after fall back the deadline is BJT 11:00");
  eq(P.sessionClock(bjt(2026, 3, 6, 8, 0, 0)).windows.golden90.easternStart, "20:15", "Fri 2026-03-06 (before spring forward): ET 20:15");
  const marMon = P.sessionClock(bjt(2026, 3, 9, 8, 0, 0));
  eq(marMon.windows.golden90.easternStart, "21:15", "Mon 2026-03-09 (after spring forward): ET 21:15");
  eq(marMon.windows.orderDeadline.beijingTime, "10:00", "after spring forward the deadline is BJT 10:00");
  throws(() => P.sessionClock(NaN), "sessionClock rejects a non-finite nowMs instead of reading the system clock");
  throws(() => P.sessionClock(), "sessionClock requires nowMs");

  // ------------------------------------------------------------------
  // 4. 真实数据：用仓库静态数据集调用 computeUnifiedSwingPlan
  // ------------------------------------------------------------------
  const ctx = {
    window: {},
    document: { readyState: "loading", addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [] },
    setTimeout: () => {},
    setInterval: () => {}
  };
  ctx.globalThis = ctx.window;
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  [
    "data/radar_meta_a.js", "data/radar_meta_b.js",
    "data/radar_bars_1.js", "data/radar_bars_2.js", "data/radar_bars_3.js", "data/radar_bars_4.js",
    "data/radar_v340_a.js", "data/radar_v340_b.js", "data/radar_v340_c.js",
    "assets/symbol_resolver.js", "assets/feed_engine.js", "assets/swing_quant_engine.js"
  ].forEach((rel) => vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), ctx));
  const SQ = ctx.window.SwingQuantEngine;
  const ds = ctx.window.RAW_DATASET;
  const RA = { STOCK_ADVISORY: (ctx.window.LanShuFeed || {}).GUIDANCE_LEDGER };
  ok(SQ && typeof SQ.computeUnifiedSwingPlan === "function" && ds && Array.isArray(ds.watchlist), "static dataset and swing engine load in a vm context");

  eq(L.createDefaultHoldings().length, 0, "shipped ledger default is empty; this suite brings its own demo positions");
  const DEMO = require("./fixtures/demo_ledger.js");
  const realHoldings = [
    Object.assign(DEMO.anchorHolding(), {
      code: "002081", name: "金螳螂", shares: 3000, availableShares: 3000, cost: 4.6, bareAvgYuan: 4.6, mwaCostPoolCents: 1380000, cycleBuyCostCents: 1380000,
      lots: [{ id: "lot-a-1", ts: "2026-12-05 14:50", type: "ANCHOR", shares: 3000, priceCents: 460, feeCents: 500, totalCents: 1380000, note: "演示样本" }]
    }),
    Object.assign(DEMO.threeLotHolding(), {
      code: "000400", name: "许继电气", shares: 600, availableShares: 600, cost: 26, bareAvgYuan: 25.97, mwaCostPoolCents: 1559900, cycleBuyCostCents: 1559900,
      lots: [
        { id: "lot-b-1", ts: "2026-12-08 09:42", type: "BUY", shares: 200, priceCents: 2590, feeCents: 500, totalCents: 518500, note: "演示样本" },
        { id: "lot-b-2", ts: "2026-12-08 10:38", type: "BUY", shares: 200, priceCents: 2600, feeCents: 500, totalCents: 520500, note: "演示样本" },
        { id: "lot-b-3", ts: "2026-12-08 14:22", type: "BUY", shares: 200, priceCents: 2602, feeCents: 500, totalCents: 520900, note: "演示样本" }
      ]
    })
  ].map((h) => Object.assign(h, { pod: "SWING" }));
  const holdingByCode = {};
  realHoldings.forEach((h) => { holdingByCode[h.code] = h; });
  eq(holdingByCode["002081"].shares + "@" + holdingByCode["002081"].cost, "3000@4.6", "fixture: demo position A");
  eq(holdingByCode["000400"].shares + "@" + holdingByCode["000400"].cost, "600@26", "fixture: demo position B");

  const realPlans = ds.watchlist.map((w) => SQ.computeUnifiedSwingPlan(w, ds.stock_bars[w.code], holdingByCode[w.code] || null, RA.STOCK_ADVISORY[w.code]));
  const planByCode = {};
  realPlans.forEach((p) => { planByCode[p.code] = p; });
  const realQuotes = {};
  ds.watchlist.forEach((w) => {
    const bars = ds.stock_bars[w.code];
    const lastClose = L.yuanToCents(bars[bars.length - 1].c); // 数据集最后一根日线（2026-12-09）收盘
    realQuotes[w.code] = { prevCloseCents: lastClose, lastCents: lastClose };
  });
  eq(realPlans.length, 57, "57 real plans built");
  eq(planByCode["002081"].state, "ROLLOVER_DEFENSE", "real 002081 plan is ROLLOVER_DEFENSE");
  eq(planByCode["000400"].state, "CHANNEL_HOLD", "real 000400 plan is CHANNEL_HOLD");

  const sheet = P.buildConditionalOrders({
    plans: realPlans,
    holdings: realHoldings,
    quotes: realQuotes,
    tradingDate: "2026-12-10"
  });
  const rowOf = (sh, id) => sh.rows.find((r) => r.id === id);
  eq(sheet.title, "次日后半场券商条件单参数表", "sheet title");
  eq(sheet.version, "4.1.0", "sheet carries the module version");
  eq(sheet.tradingDate, "2026-12-10", "sheet trading date");
  ok(Array.isArray(sheet.rows) && sheet.rows.length > 0, "sheet has rows");

  // --- 002081 金螳螂：冲高回落退守态 ---
  const jStop = rowOf(sheet, "002081-STOP");
  ok(jStop, "002081 stop-loss row exists");
  eq(jStop.kind, "破位止损", "002081 stop row kind");
  eq(jStop.side, "SELL", "stop row sells");
  eq(jStop.status, "READY", "002081 stop row is ready");
  eq(jStop.triggerCents, 439, "002081 stop trigger = hardStop 4.39");
  eq(jStop.triggerOp, "<=", "stop triggers on <=");
  ok(jStop.triggerText.indexOf("≤") >= 0 && jStop.triggerText.indexOf("4.39") >= 0, "stop trigger text shows ≤ 4.39");
  eq(jStop.orderCents, 436, "002081 stop order price = trigger − max(3 ticks, 0.5%) = 4.36");
  ok(jStop.orderCents < jStop.triggerCents, "sell order price sits below the trigger");
  eq(jStop.shares, 3000, "002081 stop sells the full available position");
  eq(jStop.validity, "当日有效", "default validity is 当日有效");
  eq(jStop.estFeeCents, 1154, "002081 stop fee estimate: ¥5 min commission + 0.05% stamp duty on ¥13,080");
  eq(jStop.skipReason, null, "ready row has no skipReason");
  eq(jStop.limitDownCents, 398, "002081 limit-down from the 4.42 reference close");
  eq(jStop.limitUpCents, 486, "002081 limit-up from the 4.42 reference close");

  const jTp = rowOf(sheet, "002081-TP1");
  ok(jTp, "002081 take-profit row exists");
  eq(jTp.kind, "回落止盈", "take-profit row kind");
  eq(jTp.status, "READY", "002081 take-profit row is ready");
  eq(jTp.triggerCents, 453, "ROLLOVER_DEFENSE uses the rebound-trim band low 4.53, not the T1 band 4.91");
  eq(jTp.triggerOp, ">=", "take-profit triggers on >=");
  ok(jTp.triggerText.indexOf("≥") >= 0 && jTp.triggerText.indexOf("4.53") >= 0, "take-profit trigger text shows ≥ 4.53");
  eq(jTp.pullbackBps, 50, "default trailing pullback is 0.50%");
  eq(jTp.orderCents, 448, "take-profit floor price: 4.53 × 99.5% = 4.50, then minus 2 ticks");
  eq(jTp.shares, 1000, "002081 take-profit uses trimLots = 1,000 (35% of 3,000 = 1,050, whole lots)");
  eq(jTp.estFeeCents, 724, "002081 take-profit fee estimate: ¥5 min commission + 0.05% stamp duty on ¥4,480");
  ok(jTp.note.indexOf("4.53") >= 0 && jTp.note.indexOf("4.62") >= 0, "take-profit note names the rebound band 4.53~4.62");
  ok(!rowOf(sheet, "002081-TP2"), "ROLLOVER_DEFENSE has no second-tier take-profit row");

  const jDip = rowOf(sheet, "002081-DIP");
  ok(jDip, "002081 dip-buy slot is reported");
  eq(jDip.kind, "低吸埋伏", "dip-buy row kind");
  eq(jDip.side, "BUY", "dip-buy row buys");
  eq(jDip.status, "SKIPPED", "ROLLOVER_DEFENSE generates NO buy row");
  ok(/未收阳前严禁补/.test(jDip.skipReason), "ROLLOVER_DEFENSE skip reason says 未收阳前严禁补");
  eq(jDip.orderCents, null, "skipped row has no order price");
  eq(jDip.triggerCents, null, "skipped row has no trigger price");

  // --- 000400 许继电气：通道中轨持仓 ---
  const xStop = rowOf(sheet, "000400-STOP");
  eq(xStop.status, "READY", "000400 stop row is ready");
  eq(xStop.triggerCents, 2537, "000400 stop trigger = hardStop 25.37");
  eq(xStop.orderCents, 2524, "000400 stop order price = 25.37 − max(3 ticks, ceil(0.5%)=13) = 25.24");
  eq(xStop.shares, 600, "000400 stop sells the full position");
  eq(xStop.estFeeCents, 1257, "000400 stop fee estimate: ¥5 min commission + 0.05% stamp duty on ¥15,144");
  eq(xStop.limitUpCents, 2888, "000400 limit-up from 26.25");
  eq(xStop.limitDownCents, 2363, "000400 limit-down from 26.25");

  const xTp1 = rowOf(sheet, "000400-TP1");
  eq(xTp1.status, "READY", "000400 first take-profit row is ready");
  eq(xTp1.triggerCents, 2651, "000400 first take-profit activates at T1 band low 26.51");
  eq(xTp1.orderCents, 2631, "000400 first take-profit floor price: floor(26.51 × 99.5%) = 26.37, minus ceil(0.2%)=6 = 26.31");
  eq(xTp1.shares, 200, "000400 first take-profit uses trimLots = 200 (34% of 600 in whole lots)");
  eq(xTp1.tier, 1, "first tier");
  eq(xTp1.estFeeCents, 763, "000400 first take-profit fee estimate (¥5 min commission + stamp duty on ¥5,262)");
  ok(/5 元/.test(xTp1.note) && /保底佣金/.test(xTp1.note), "small sell notes the ¥5 minimum commission");

  const xTp2 = rowOf(sheet, "000400-TP2");
  ok(xTp2, "000400 has a second-tier take-profit row (trimLow 27.14 > t1TrimHigh 26.85 + 0.15, 400 shares left)");
  eq(xTp2.status, "READY", "000400 second take-profit row is ready");
  eq(xTp2.triggerCents, 2714, "second tier activates at the box upper band low 27.14");
  eq(xTp2.orderCents, 2694, "second tier floor price 26.94");
  eq(xTp2.shares, 200, "second tier sells another trimLots");
  eq(xTp2.tier, 2, "second tier");
  ok(xTp1.shares + xTp2.shares <= 600, "take-profit tiers never exceed available shares");

  const xDip = rowOf(sheet, "000400-DIP");
  eq(xDip.status, "SKIPPED", "CHANNEL_HOLD holding gets no add row (only DIP_BUY state does)");
  ok(xDip.skipReason && xDip.skipReason.length > 4, "skipped add row explains why");

  // --- 备选股 ---
  const heldCodes = { "002081": 1, "000400": 1 };
  const candidateRows = sheet.rows.filter((r) => !heldCodes[r.code]);
  eq(candidateRows.length, 55, "each of the 55 non-held plans gets exactly one candidate row");
  ok(candidateRows.every((r) => r.kind === "低吸埋伏" && r.side === "BUY"), "candidate rows are all dip-buy rows");
  const readyBuys = candidateRows.filter((r) => r.status === "READY");
  eq(readyBuys.length, 12, "12 of the 15 real DIP_BUY plans yield a ready dip-buy row");
  ok(readyBuys.every((r) => planByCode[r.code].state === "DIP_BUY"), "ready buys only come from DIP_BUY plans");
  ["600900", "600019", "601158"].forEach((code) => {
    const r = rowOf(sheet, code + "-DIP");
    eq(r.status, "ALREADY_CROSSED", code + " reference price is at/below buyLow → flagged, not emitted");
    eq(r.orderCents, null, code + " crossed row carries no order price");
    ok(/已/.test(r.skipReason), code + " crossed row explains the reason");
  });
  realPlans.filter((p) => !heldCodes[p.code] && p.state !== "DIP_BUY").forEach((p) => {
    const r = rowOf(sheet, p.code + "-DIP");
    ok(r && r.status === "SKIPPED" && r.orderCents === null && typeof r.skipReason === "string" && r.skipReason.length > 0,
      p.code + " (" + p.state + ") gets a skipped row with a reason, never a buy order");
  });
  const vetoCodes = realPlans.filter((p) => p.state === "VETO_TRAP").map((p) => p.code);
  /* 原来 7 只里有 4 只是靠冻结的「12-09 技术点评」被否决的（放量派发、破位长阴之类）；点评档案删除后，
   * 这 4 只改由当日日线自己说话，剩下的否决来自监管 / 立案 / 有出处的基本面记录。 */
  eq(vetoCodes.length, 5, "sanity: 5 real VETO_TRAP plans (regulatory or sourced fundamentals only)");
  ok(vetoCodes.every((c) => rowOf(sheet, c + "-DIP").status === "SKIPPED"), "VETO_TRAP never gets a buy row");

  const mob = rowOf(sheet, "600941-DIP");
  eq(mob.triggerCents, 10507, "600941 dip trigger = midpoint of 104.11~106.02");
  eq(mob.triggerOp, "<=", "dip-buy triggers on <=");
  eq(mob.orderCents, 10529, "600941 dip order price = trigger + max(2 ticks, ceil(0.2%)=22)");
  ok(mob.orderCents > mob.triggerCents, "buy order price sits above the trigger");
  eq(mob.shares, 100, "600941 default quantity is one board lot");
  eq(mob.estFeeCents, 511, "600941 buy fee estimate (¥5 min commission + SH transfer fee)");
  eq(mob.permission, "unchecked", "no permission hook → unchecked, not approved");
  eq(mob.budget, "unchecked", "no budget hook → unchecked, not approved");
  ok(/未校验/.test(mob.note), "unchecked hooks are stated in the note");
  ok(mob.note.indexOf("103.15") >= 0, "dip-buy note names the stop line 103.15");

  const shenhua = rowOf(sheet, "601088-DIP");
  eq(shenhua.triggerCents, 4987, "601088 midpoint already crossed → trigger steps down to buyLow 49.87");
  eq(shenhua.orderCents, 4997, "601088 order price 49.97");
  const kingsoft = rowOf(sheet, "688111-DIP");
  eq(kingsoft.status, "READY", "688111 (STAR) dip-buy row is ready");
  eq(kingsoft.triggerCents, 22207, "688111 trigger = midpoint 222.07");
  eq(kingsoft.orderCents, 22252, "688111 order price 222.52");
  eq(kingsoft.shares, 200, "STAR board minimum buy is 200 shares");
  eq(kingsoft.estFeeCents, 1158, "688111 buy fee estimate");
  eq(rowOf(sheet, "600030-DIP").shares, 300, "sub-¥30 candidate defaults to 300 shares like the engine's plan text");
  eq(rowOf(sheet, "300059-DIP").shares, 300, "ChiNext candidate quantity is a multiple of 100");

  // --- 全表不变量 ---
  const STATUSES = ["READY", "SKIPPED", "ALREADY_CROSSED", "ACT_AT_OPEN", "BLOCKED"];
  const KINDS = ["回落止盈", "破位止损", "低吸埋伏"];
  const REQUIRED_KEYS = ["id", "code", "name", "kind", "side", "status", "triggerCents", "triggerOp", "triggerText", "orderCents", "shares", "validity", "estFeeCents", "note", "skipReason"];
  sheet.rows.forEach((r) => {
    ok(REQUIRED_KEYS.every((k) => Object.prototype.hasOwnProperty.call(r, k)), r.id + " has every required field");
    ok(STATUSES.indexOf(r.status) >= 0 && KINDS.indexOf(r.kind) >= 0, r.id + " has a known status and kind");
    if (r.status !== "READY") {
      ok(typeof r.skipReason === "string" && r.skipReason.length > 0 && r.orderCents === null, r.id + " non-ready row has a reason and no order price");
      return;
    }
    const plan = planByCode[r.code];
    const q = realQuotes[r.code];
    const profile = L.getBoardProfile(r.code, r.name);
    const limits = L.calcPriceLimitsCents(q.prevCloseCents, profile);
    ok(Number.isInteger(r.triggerCents) && Number.isInteger(r.orderCents) && Number.isInteger(r.shares) && r.shares > 0, r.id + " ready row has integer cents and shares");
    ok(r.orderCents >= limits.downCents && r.orderCents <= limits.upCents, r.id + " order price is inside the price-limit band");
    ok(r.triggerCents >= limits.downCents && r.triggerCents <= limits.upCents, r.id + " trigger is reachable inside the price-limit band");
    ok(r.skipReason === null && typeof r.note === "string" && r.note.length > 0, r.id + " ready row has a note and no skipReason");
    ok(Number.isInteger(r.estFeeCents) && r.estFeeCents >= 500, r.id + " fee estimate present");
    if (r.side === "SELL") {
      const anchor = r.kind === "回落止盈" ? r.fireFloorCents : r.triggerCents;
      ok(r.orderCents <= anchor && anchor - r.orderCents >= 2, r.id + " sell is priced at least 2 ticks below its firing price");
      const v = L.validateOrder({ side: "SELL", code: r.code, name: r.name, priceCents: r.orderCents, shares: r.shares, prevCloseCents: q.prevCloseCents, refPriceCents: anchor, availableShares: holdingByCode[r.code].availableShares });
      ok(v.ok, r.id + " passes the ledger's validateOrder: " + v.errors.join(" | "));
      ok(r.shares <= holdingByCode[r.code].availableShares, r.id + " sells no more than available shares");
    } else {
      ok(r.orderCents > r.triggerCents, r.id + " buy is priced above its trigger");
      ok(r.triggerCents >= L.yuanToCents(plan.buyLow) && r.orderCents <= L.yuanToCents(plan.buyHigh), r.id + " trigger and order price stay inside [buyLow, buyHigh]");
      ok(r.triggerCents > L.yuanToCents(plan.hardStop), r.id + " buy trigger stays above the stop line");
      ok(r.triggerCents < q.lastCents, r.id + " buy trigger is below the reference price (would not fire instantly)");
      const v = L.validateOrder({ side: "BUY", code: r.code, name: r.name, priceCents: r.orderCents, shares: r.shares, prevCloseCents: q.prevCloseCents, refPriceCents: r.triggerCents });
      ok(v.ok, r.id + " passes the ledger's validateOrder: " + v.errors.join(" | "));
      ok(r.shares % profile.buyStep === 0 && r.shares >= profile.minBuyQty, r.id + " buy quantity is lot-valid for " + profile.board);
    }
  });
  eq(sheet.summary.total, sheet.rows.length, "summary.total counts rows");
  eq(sheet.summary.ready, sheet.rows.filter((r) => r.status === "READY").length, "summary.ready counts ready rows");
  eq(sheet.summary.ready, 5 + 12, "5 ready sell rows for the two holdings + 12 ready buys");
  eq(sheet.summary.alreadyCrossed, 3, "summary counts already-crossed rows");
  ok(sheet.notes.some((n) => /休市日历未提供/.test(n)), "sheet notes say the holiday calendar was not supplied");
  ok(sheet.notes.some((n) => /不下单|不代为下单/.test(n)), "sheet notes state the system does not place orders");
  eq(sheet.tradingDay.isWeekend, false, "2026-12-10 is a weekday");

  // plans 也接受 {code: plan} 映射；candidates 可以点名
  const sheetMap = P.buildConditionalOrders({ plans: planByCode, holdings: realHoldings, candidates: ["600941", { code: "688111", shares: 300 }], quotes: realQuotes, tradingDate: "2026-12-10" });
  eq(sheetMap.rows.filter((r) => !heldCodes[r.code]).length, 2, "explicit candidates list limits the candidate rows");
  eq(rowOf(sheetMap, "688111-DIP").shares, 300, "explicit candidate quantity is honoured when lot-valid");
  eq(rowOf(sheetMap, "002081-STOP").orderCents, 436, "plans passed as a map give the same result");
  const sheetNoHold = P.buildConditionalOrders({ plans: [planByCode["002081"], planByCode["000400"]], quotes: realQuotes, tradingDate: "2026-12-10" });
  eq(rowOf(sheetNoHold, "002081-STOP").shares, 3000, "without a holdings argument the plan's own availShares is used");
  eq(rowOf(sheetNoHold, "000400-TP1").shares, 200, "without a holdings argument the plan's trimLots is used");

  // ------------------------------------------------------------------
  // 5. 人工边界样本（价格为测试数字，不代表行情）
  // ------------------------------------------------------------------
  function mkPlan(over) {
    return Object.assign({
      code: "600000", name: "测试股份", px: 10.0, ma5: 10.05, ma20: 10.0, atr14: 0.3,
      hardStop: 9.8, buyLow: 9.87, buyHigh: 10.09,
      t1TrimLow: 10.4, t1TrimHigh: 10.6, trimLow: 10.8, trimHigh: 10.95,
      reboundTrimLow: 10.2, reboundTrimHigh: 10.35,
      state: "CHANNEL_HOLD", hasHolding: false, totalShares: 0, availShares: 0, costYuan: null, trimLots: 0, addLots: 0
    }, over || {});
  }
  const held = (over) => mkPlan(Object.assign({ hasHolding: true, totalShares: 1000, availShares: 1000, costYuan: 9.9, trimLots: 300, addLots: 300 }, over || {}));
  const build = (plan, quote, extra) => P.buildConditionalOrders(Object.assign({
    plans: [plan],
    quotes: quote === undefined ? { [plan.code]: { prevCloseCents: 1000, lastCents: 1000 } } : (quote ? { [plan.code]: quote } : {}),
    tradingDate: "2026-12-10"
  }, extra || {}));

  // --- STOP_BREACH：开盘处理，不挂条件单 ---
  const sb = build(held({ state: "STOP_BREACH", px: 9.7 }), { prevCloseCents: 1000, lastCents: 970 });
  const sbStop = rowOf(sb, "600000-STOP");
  eq(sbStop.status, "ACT_AT_OPEN", "STOP_BREACH stop row says act at the open");
  eq(sbStop.orderCents, null, "STOP_BREACH parks no conditional order price");
  eq(sbStop.triggerCents, null, "STOP_BREACH parks no conditional trigger");
  eq(sbStop.shares, 1000, "STOP_BREACH row still names the sellable quantity to act on");
  ok(/开盘/.test(sbStop.skipReason) && /9\.80/.test(sbStop.skipReason) && /1000/.test(sbStop.skipReason), "STOP_BREACH reason names the open, the stop line and the quantity");
  eq(rowOf(sb, "600000-TP1").status, "SKIPPED", "STOP_BREACH has no take-profit order");
  eq(rowOf(sb, "600000-DIP").status, "SKIPPED", "STOP_BREACH has no buy order");
  eq(sb.summary.ready, 0, "STOP_BREACH holding yields zero ready conditional orders");
  eq(sb.summary.actAtOpen, 1, "summary counts act-at-open rows");
  const sb2 = build(held({ state: "STOP_BREACH", px: 9.9 }), { prevCloseCents: 1000, lastCents: 990 });
  eq(rowOf(sb2, "600000-STOP").status, "ACT_AT_OPEN", "STOP_BREACH (medium-term downtrend, price still above the stop) is also act-at-open");
  const sbCand = build(mkPlan({ state: "STOP_BREACH", px: 9.7 }), { prevCloseCents: 1000, lastCents: 970 });
  eq(sbCand.rows.length, 1, "non-held STOP_BREACH yields one candidate row");
  eq(sbCand.rows[0].status, "SKIPPED", "non-held STOP_BREACH gets no buy row");

  // --- VETO_TRAP ---
  const vetoCand = build(mkPlan({ state: "VETO_TRAP", px: 9.95 }), { prevCloseCents: 1000, lastCents: 995 });
  eq(vetoCand.rows[0].status, "SKIPPED", "VETO_TRAP candidate is skipped");
  ok(/否决/.test(vetoCand.rows[0].skipReason), "VETO_TRAP skip reason");
  const vetoForced = build(mkPlan({ state: "VETO_TRAP", px: 9.95 }), { prevCloseCents: 1000, lastCents: 995 }, { options: { dipBuyStates: ["DIP_BUY", "VETO_TRAP", "ROLLOVER_DEFENSE", "STOP_BREACH"] } });
  eq(vetoForced.rows[0].status, "SKIPPED", "VETO_TRAP cannot be opted back in through dipBuyStates");
  const vetoHeld = build(held({ state: "VETO_TRAP" }));
  eq(rowOf(vetoHeld, "600000-STOP").status, "READY", "held VETO_TRAP still gets a protective stop row");
  eq(rowOf(vetoHeld, "600000-DIP").status, "SKIPPED", "held VETO_TRAP never gets a buy row");

  // --- ROLLOVER_DEFENSE（人工）：反抽带 + 无买单，即便调用方放宽状态也不买 ---
  const roll = build(held({ state: "ROLLOVER_DEFENSE", trimLots: 600, addLots: 0 }), undefined, { options: { dipBuyStates: ["DIP_BUY", "ROLLOVER_DEFENSE"] } });
  eq(rowOf(roll, "600000-TP1").triggerCents, 1020, "ROLLOVER_DEFENSE take-profit activates at reboundTrimLow");
  eq(rowOf(roll, "600000-TP1").shares, 600, "ROLLOVER_DEFENSE take-profit uses trimLots");
  ok(!rowOf(roll, "600000-TP2"), "ROLLOVER_DEFENSE never has a second tier");
  eq(rowOf(roll, "600000-DIP").status, "SKIPPED", "ROLLOVER_DEFENSE cannot be opted into buying");

  // --- DIP_BUY 持仓：加仓行 ---
  const dipHeld = build(held({ state: "DIP_BUY", px: 10.0 }));
  const dipHeldRow = rowOf(dipHeld, "600000-DIP");
  eq(dipHeldRow.status, "READY", "DIP_BUY holding gets an add row");
  eq(dipHeldRow.triggerCents, 998, "add trigger = midpoint of 9.87~10.09");
  eq(dipHeldRow.orderCents, 1000, "add order price = trigger + 2 ticks");
  eq(dipHeldRow.shares, 300, "add row uses the plan's addLots");

  // --- 触发价已被越过 ---
  const crossedStop = build(held(), { prevCloseCents: 1000, lastCents: 978 });
  eq(rowOf(crossedStop, "600000-STOP").status, "ALREADY_CROSSED", "reference price below the stop → flagged, not emitted");
  eq(rowOf(crossedStop, "600000-STOP").orderCents, null, "crossed stop has no order price");
  ok(/9\.78/.test(rowOf(crossedStop, "600000-STOP").skipReason) && /9\.80/.test(rowOf(crossedStop, "600000-STOP").skipReason), "crossed stop reason quotes both prices");
  eq(rowOf(build(held(), { prevCloseCents: 1000, lastCents: 980 }), "600000-STOP").status, "ALREADY_CROSSED", "reference price exactly at the stop counts as crossed (≤)");
  eq(rowOf(build(held(), { prevCloseCents: 1000, lastCents: 981 }), "600000-STOP").status, "READY", "one tick above the stop is not crossed");
  const crossedTp = build(held(), { prevCloseCents: 1000, lastCents: 1045 });
  eq(rowOf(crossedTp, "600000-TP1").status, "ALREADY_CROSSED", "reference price above the take-profit activation → flagged");
  eq(rowOf(crossedTp, "600000-TP2").status, "READY", "second tier above the reference price is still emitted");
  eq(rowOf(build(held(), { prevCloseCents: 1000, lastCents: 1040 }), "600000-TP1").status, "ALREADY_CROSSED", "reference price exactly at the activation counts as crossed (≥)");
  const crossedDip = build(mkPlan({ state: "DIP_BUY", px: 9.85 }), { prevCloseCents: 1000, lastCents: 985 });
  eq(crossedDip.rows[0].status, "ALREADY_CROSSED", "reference price below buyLow → dip-buy flagged");
  const lastOnly = build(held({ px: 9.7 }), { prevCloseCents: 1000 });
  eq(rowOf(lastOnly, "600000-STOP").status, "ALREADY_CROSSED", "without a live quote the plan's px is the reference price");

  // --- T+1：今日买入不可卖 ---
  const t1 = build(held({ totalShares: 2000, availShares: 1200, trimLots: 400 }), undefined, {
    holdings: [{ code: "600000", name: "测试股份", shares: 2000, availableShares: 1200, lockedBuyShares: 800, cost: 9.9 }]
  });
  eq(rowOf(t1, "600000-STOP").shares, 1200, "stop quantity excludes today's 800 locked shares");
  ok(/T\+1/.test(rowOf(t1, "600000-STOP").note) && /800/.test(rowOf(t1, "600000-STOP").note), "stop note states the 800 T+1 locked shares");
  eq(rowOf(t1, "600000-TP1").shares, 400, "take-profit quantity within available shares");
  const t1b = build(held({ totalShares: 2000, availShares: 2000, trimLots: 700 }), undefined, {
    holdings: [{ code: "600000", shares: 2000, availableShares: 500, lockedBuyShares: 1500, cost: 9.9 }]
  });
  eq(rowOf(t1b, "600000-STOP").shares, 500, "the holdings record's availableShares overrides a stale plan");
  eq(rowOf(t1b, "600000-TP1").shares, 500, "trimLots is capped by available shares");
  ok(!rowOf(t1b, "600000-TP2"), "no second tier when the first tier already uses all available shares");
  const t1c = build(held({ totalShares: 1000, availShares: 0, trimLots: 0 }), undefined, {
    holdings: [{ code: "600000", shares: 1000, availableShares: 0, lockedBuyShares: 1000, cost: 9.9 }]
  });
  eq(rowOf(t1c, "600000-STOP").status, "SKIPPED", "everything bought today → no stop order can be parked");
  ok(/T\+1/.test(rowOf(t1c, "600000-STOP").skipReason), "T+1 skip reason");
  eq(rowOf(t1c, "600000-TP1").status, "SKIPPED", "everything bought today → no take-profit order");
  eq(t1c.rows.filter((r) => r.side === "SELL" && r.status === "READY").length, 0, "no ready sell rows when nothing is sellable");
  const odd = build(held({ totalShares: 250, availShares: 250, trimLots: 250 }));
  eq(rowOf(odd, "600000-TP1").shares, 250, "main board: odd lot is sold together with the full balance");
  const odd2 = build(held({ totalShares: 350, availShares: 350, trimLots: 150 }));
  eq(rowOf(odd2, "600000-TP1").shares, 100, "main board: partial sells are rounded down to 100-share lots");

  // --- 涨跌停 / 价格笼子钳制 ---
  const ld = build(held({ hardStop: 9.02 }), { prevCloseCents: 1000, lastCents: 1000 });
  eq(rowOf(ld, "600000-STOP").triggerCents, 902, "stop trigger 9.02 just above limit-down 9.00");
  eq(rowOf(ld, "600000-STOP").orderCents, 900, "stop order price is clamped to limit-down 9.00, not 8.97");
  eq(rowOf(ld, "600000-STOP").clampedBy, "LIMIT_DOWN", "clamp source is the limit-down price");
  ok(/跌停/.test(rowOf(ld, "600000-STOP").note), "note mentions the limit-down clamp");
  const unreachableStop = build(held({ hardStop: 8.9 }), { prevCloseCents: 1000, lastCents: 1000 });
  eq(rowOf(unreachableStop, "600000-STOP").status, "SKIPPED", "stop below limit-down cannot trigger that day → skipped with reason");
  ok(/跌停/.test(rowOf(unreachableStop, "600000-STOP").skipReason), "unreachable stop reason mentions limit-down");
  const unreachableTp = build(held({ t1TrimLow: 11.2, t1TrimHigh: 11.4, trimLow: 11.5, trimHigh: 11.6 }), { prevCloseCents: 1000, lastCents: 1000 });
  eq(rowOf(unreachableTp, "600000-TP1").status, "SKIPPED", "take-profit above limit-up cannot trigger that day → skipped");
  ok(/涨停/.test(rowOf(unreachableTp, "600000-TP1").skipReason) && /11\.00/.test(rowOf(unreachableTp, "600000-TP1").skipReason), "unreachable take-profit reason quotes limit-up 11.00");
  const cageSell = build(held(), undefined, { options: { stopSlippageBps: 500 } });
  eq(rowOf(cageSell, "600000-STOP").orderCents, 960, "5% slippage request is clamped to the 2% price cage floor (9.80 × 98% = 9.60)");
  eq(rowOf(cageSell, "600000-STOP").clampedBy, "PRICE_CAGE", "clamp source is the price cage");
  ok(/笼子/.test(rowOf(cageSell, "600000-STOP").note), "note mentions the price-cage clamp");
  const luPlan = mkPlan({ state: "DIP_BUY", px: 9.9, hardStop: 9.6, buyLow: 9.8, buyHigh: 10.2 });
  const lu = build(luPlan, { prevCloseCents: 900, lastCents: 990 }, { options: { slippageBps: 200 } });
  eq(lu.rows[0].status, "READY", "dip-buy near limit-up is still emitted");
  eq(lu.rows[0].triggerCents, 980, "midpoint 10.00 is above the reference 9.90 → trigger steps down to buyLow 9.80");
  eq(lu.rows[0].orderCents, 990, "buy order price is clamped to limit-up 9.90");
  eq(lu.rows[0].clampedBy, "LIMIT_UP", "clamp source is the limit-up price");
  ok(/涨停/.test(lu.rows[0].note), "note mentions the limit-up clamp");
  const bandClamp = build(mkPlan({ state: "DIP_BUY", px: 10.2, buyLow: 9.9, buyHigh: 10.0 }), { prevCloseCents: 1000, lastCents: 1020 }, { options: { slippageTicks: 9 } });
  eq(bandClamp.rows[0].triggerCents, 995, "trigger at the midpoint 9.95");
  eq(bandClamp.rows[0].orderCents, 1000, "buy order price never exceeds buyHigh");
  eq(bandClamp.rows[0].clampedBy, "BUY_BAND", "clamp source is the dip-buy band");
  const stLimit = build(held({ code: "600001", name: "*ST测试", hardStop: 9.02 }), { prevCloseCents: 1000, lastCents: 1000 });
  eq(rowOf(stLimit, "600001-STOP").limitDownCents, L.calcPriceLimitsCents(1000, L.getBoardProfile("600001", "*ST测试")).downCents, "limit band comes from the ledger's board profile, not re-implemented here");
  const chinext = build(held({ code: "300001", name: "创业测试", hardStop: 8.5 }), { prevCloseCents: 1000, lastCents: 1000 });
  eq(rowOf(chinext, "300001-STOP").status, "READY", "ChiNext ±20%: a stop at 8.50 is reachable (limit-down 8.00)");
  eq(rowOf(chinext, "300001-STOP").limitDownCents, 800, "ChiNext limit-down is 20%");

  // --- 科创板 / 北交所整手规则 ---
  const starCand = build(mkPlan({ code: "688001", name: "科创测试", state: "DIP_BUY", px: 10.0 }), undefined, { candidates: [{ code: "688001", shares: 100 }] });
  eq(starCand.rows[0].status, "SKIPPED", "STAR: an explicit 100-share buy is below the 200-share minimum → not generated");
  ok(/200/.test(starCand.rows[0].skipReason), "STAR minimum is quoted in the reason");
  const starCand2 = build(mkPlan({ code: "688001", name: "科创测试", state: "DIP_BUY", px: 10.0 }), undefined, { candidates: [{ code: "688001", shares: 250 }] });
  eq(starCand2.rows[0].shares, 250, "STAR: 250 shares is valid (≥200, 1-share step)");
  const starDefault = build(mkPlan({ code: "688001", name: "科创测试", state: "DIP_BUY", px: 10.0 }));
  eq(starDefault.rows[0].shares, 300, "STAR sub-¥30 default is 300 shares (≥ 200 minimum)");
  const starHeld = build(held({ code: "688001", name: "科创测试", totalShares: 300, availShares: 300, trimLots: 100 }));
  eq(rowOf(starHeld, "688001-TP1").shares, 200, "STAR: a 100-share trim is raised to the 200-share minimum sell");
  eq(rowOf(starHeld, "688001-STOP").shares, 300, "STAR: stop sells the full balance");
  ok(!rowOf(starHeld, "688001-TP2") || rowOf(starHeld, "688001-TP2").shares === 100, "STAR: remaining 100 shares (<200) may only go out in one piece");
  const starOdd = build(held({ code: "688001", name: "科创测试", totalShares: 150, availShares: 150, trimLots: 100 }));
  eq(rowOf(starOdd, "688001-TP1").shares, 150, "STAR: balance under 200 must be sold in one order");
  const mainCand = build(mkPlan({ state: "DIP_BUY" }), undefined, { candidates: [{ code: "600000", shares: 250 }] });
  eq(mainCand.rows[0].shares, 200, "main board: 250 requested → rounded down to 200");
  const bse = build(mkPlan({ code: "920001", name: "北交测试", state: "DIP_BUY", px: 10.0 }), undefined, { candidates: [{ code: "920001", shares: 150 }] });
  eq(bse.rows[0].shares, 150, "BSE: 150 shares is valid (≥100, 1-share step)");
  eq(bse.rows[0].limitUpCents, 1300, "BSE limit-up is 30%");

  // --- 权限 / 预算钩子 ---
  const dipCand = mkPlan({ state: "DIP_BUY", px: 10.0 });
  const seen = [];
  const hooked = build(dipCand, undefined, {
    permissionCheck: (code) => { seen.push("perm:" + code); return { permitted: true, note: "主板权限已开通" }; },
    budgetCheck: (order) => { seen.push("budget:" + order.code + ":" + order.shares + ":" + order.orderCents + ":" + order.side); return { approved: true, note: "占用预算 0.6%" }; }
  });
  eq(hooked.rows[0].status, "READY", "approved by both hooks → ready");
  eq(hooked.rows[0].permission, "permitted", "permission hook result recorded");
  eq(hooked.rows[0].budget, "approved", "budget hook result recorded");
  eq(seen.join(","), "perm:600000,budget:600000:300:1000:BUY", "hooks are called once with the code / the drafted order");
  ok(/主板权限已开通/.test(hooked.rows[0].note) && /占用预算 0\.6%/.test(hooked.rows[0].note), "hook notes are carried into the row note");
  const denied = build(dipCand, undefined, { permissionCheck: () => ({ permitted: false, note: "未开通该板块交易权限" }) });
  eq(denied.rows[0].status, "BLOCKED", "permission denied → blocked");
  eq(denied.rows[0].orderCents, null, "blocked row has no order price");
  ok(/未开通该板块交易权限/.test(denied.rows[0].skipReason), "blocked reason carries the hook's note");
  eq(denied.rows[0].permission, "denied", "permission recorded as denied");
  const vetoed = build(dipCand, undefined, { budgetCheck: () => ({ approved: false, note: "单票上限已满" }) });
  eq(vetoed.rows[0].status, "BLOCKED", "budget veto → blocked");
  eq(vetoed.rows[0].budget, "vetoed", "budget recorded as vetoed");
  ok(/单票上限已满/.test(vetoed.rows[0].skipReason), "veto reason carries the hook's note");
  const resized = build(dipCand, undefined, { budgetCheck: () => ({ approved: true, shares: 200, note: "按预算缩到 200 股" }) });
  eq(resized.rows[0].status, "READY", "resized order is still ready");
  eq(resized.rows[0].shares, 200, "budget hook resized the quantity");
  eq(resized.rows[0].budget, "resized", "budget recorded as resized");
  eq(resized.rows[0].estFeeCents, L.calcAshareFeesCents({ side: "BUY", code: "600000", priceCents: 1000, shares: 200 }).totalFeeCents, "fee re-estimated after the resize");
  const resizedOdd = build(dipCand, undefined, { budgetCheck: () => ({ approved: true, shares: 250 }) });
  eq(resizedOdd.rows[0].shares, 200, "a resize to 250 is floored to a valid 200-share lot, never rounded up");
  const resizedTiny = build(dipCand, undefined, { budgetCheck: () => ({ approved: true, shares: 60 }) });
  eq(resizedTiny.rows[0].status, "BLOCKED", "a resize below one board lot cannot be placed → blocked, not bumped up");
  const hookThrows = build(dipCand, undefined, { budgetCheck: () => { throw new Error("risk engine offline"); } });
  eq(hookThrows.rows[0].status, "BLOCKED", "a throwing hook fails closed");
  const hookSilent = build(dipCand, undefined, { permissionCheck: () => undefined, budgetCheck: () => null });
  eq(hookSilent.rows[0].permission + "/" + hookSilent.rows[0].budget, "unchecked/unchecked", "hooks that return nothing do not count as approval");
  const viaOptions = build(dipCand, undefined, { options: { permissionCheck: () => ({ permitted: false, note: "x" }) } });
  eq(viaOptions.rows[0].status, "BLOCKED", "hooks may also be passed inside options");
  const sellNoHooks = build(held(), undefined, { permissionCheck: () => ({ permitted: false, note: "x" }), budgetCheck: () => ({ approved: false }) });
  eq(rowOf(sellNoHooks, "600000-STOP").status, "READY", "sell rows are never blocked by buy-side hooks");
  eq(rowOf(sellNoHooks, "600000-STOP").permission, null, "sell rows carry no permission verdict");

  // --- 有效期 ---
  const v5 = build(held(), undefined, { options: { validityDays: 5 } });
  eq(rowOf(v5, "600000-STOP").validity, "5 个交易日有效（至 2026-12-16）", "5 trading days from Thu 2026-12-10 ends Wed 2026-12-16 (weekend skipped)");
  eq(rowOf(v5, "600000-STOP").validUntil, "2026-12-16", "validUntil");
  eq(rowOf(v5, "600000-STOP").validityDays, 5, "validityDays");
  const v5h = build(held(), undefined, { options: { validityDays: 5, holidays: ["2026-12-14"] } });
  eq(rowOf(v5h, "600000-STOP").validUntil, "2026-12-17", "a supplied holiday pushes the end date by one day");
  ok(!v5h.notes.some((n) => /休市日历未提供/.test(n)), "no calendar note when holidays are supplied");
  ok(v5.notes.some((n) => /昨收/.test(n)), "multi-day validity warns that limits are only computed for the first day");
  const v5tp = build(held({ t1TrimLow: 11.2, t1TrimHigh: 11.4, trimLow: 11.5, trimHigh: 11.6 }), undefined, { options: { validityDays: 5 } });
  eq(rowOf(v5tp, "600000-TP1").status, "READY", "with multi-day validity an activation above today's limit-up is kept");
  ok(/首日/.test(rowOf(v5tp, "600000-TP1").note), "…and the note says it cannot trigger on the first day");
  eq(rowOf(build(held()), "600000-STOP").validUntil, "2026-12-10", "当日有效 ends on the trading date");
  const weekendSheet = build(held(), undefined, { tradingDate: "2026-12-12" });
  eq(weekendSheet.tradingDay.isWeekend, true, "weekend trading date is detected");
  ok(weekendSheet.notes.some((n) => /2026-12-12/.test(n) && /周六/.test(n)), "weekend trading date is called out in the notes");
  const noDate = build(held(), undefined, { tradingDate: undefined });
  eq(noDate.tradingDate, null, "missing trading date stays null");
  eq(rowOf(noDate, "600000-STOP").validUntil, null, "no trading date → no validUntil");
  throws(() => build(held(), undefined, { tradingDate: "2026/12/10" }), "malformed trading date is rejected");

  // --- 缺数据时不编造 ---
  const noPlan = P.buildConditionalOrders({ plans: [], holdings: [{ code: "600000", name: "测试股份", shares: 1000, availableShares: 1000, cost: 9.9 }], quotes: {}, tradingDate: "2026-12-10" });
  eq(noPlan.rows.length, 1, "holding without a plan yields one explanatory row");
  eq(noPlan.rows[0].status, "SKIPPED", "holding without a plan is skipped");
  ok(/方案/.test(noPlan.rows[0].skipReason), "missing-plan reason");
  const noQuote = build(held(), null);
  eq(rowOf(noQuote, "600000-STOP").status, "READY", "without a quote the plan's px is used as the reference");
  eq(rowOf(noQuote, "600000-STOP").limitBasis, "PLAN_PX", "…and the row flags that limits are based on plan px");
  ok(noQuote.notes.some((n) => /昨收/.test(n) && /600000/.test(n)), "sheet warns that the reference close was not supplied");
  eq(rowOf(build(held()), "600000-STOP").limitBasis, "QUOTE", "with a quote the limit basis is the quote");
  const yuanQuote = build(held(), { prevClose: 10, last: 10 });
  eq(rowOf(yuanQuote, "600000-STOP").limitUpCents, 1100, "quotes may be given in yuan (prevClose / last)");
  const badPlan = build(held({ hardStop: NaN, t1TrimLow: null }));
  eq(rowOf(badPlan, "600000-STOP").status, "SKIPPED", "non-finite hardStop → skipped, not guessed");
  eq(rowOf(badPlan, "600000-TP1").status, "SKIPPED", "missing take-profit band → skipped, not guessed");
  const noRef = build(held({ px: null }), null);
  ok(noRef.rows.every((r) => r.status === "SKIPPED" && /参考价/.test(r.skipReason)), "no reference price at all → every row skipped");
  const noTrim = build(held({ trimLots: 0 }));
  eq(rowOf(noTrim, "600000-TP1").status, "SKIPPED", "trimLots = 0 → no take-profit quantity is invented");
  const empty = P.buildConditionalOrders({});
  eq(empty.rows.length, 0, "empty input yields an empty sheet");
  eq(empty.summary.total, 0, "empty summary");

  // --- 可调参数 ---
  const tuned = build(held(), undefined, { options: { stopSlippageTicks: 5, stopSlippageBps: 0, slippageTicks: 1, slippageBps: 0, trailPullbackBps: 100, secondTier: false } });
  eq(rowOf(tuned, "600000-STOP").orderCents, 975, "stop slippage in ticks only: 9.80 − 5 ticks");
  eq(rowOf(tuned, "600000-TP1").pullbackBps, 100, "trailing pullback is configurable");
  eq(rowOf(tuned, "600000-TP1").fireFloorCents, 1029, "fire floor = floor(10.40 × 99%) = 10.29");
  eq(rowOf(tuned, "600000-TP1").orderCents, 1028, "take-profit slippage in ticks only");
  ok(!rowOf(tuned, "600000-TP2"), "secondTier: false disables the second tier");
  const lowDip = build(mkPlan({ state: "DIP_BUY", px: 10.0 }), undefined, { options: { dipTriggerPosition: 0 } });
  eq(lowDip.rows[0].triggerCents, 987, "dipTriggerPosition 0 puts the trigger at buyLow");
  const wide = build(mkPlan({ state: "CHANNEL_HOLD", px: 10.3 }), { prevCloseCents: 1000, lastCents: 1030 }, { options: { dipBuyStates: ["DIP_BUY", "CHANNEL_HOLD"] } });
  eq(wide.rows[0].status, "READY", "dipBuyStates can be widened to CHANNEL_HOLD by the caller");
  const tp = rowOf(build(held()), "600000-TP1");
  ok(Number.isInteger(tp.cageSafeUpToCents) && tp.cageSafeUpToCents >= tp.fireFloorCents, "trailing row reports up to which bid its fixed price stays inside the price cage");
  eq(L.calcPriceCageCents(tp.cageSafeUpToCents, null, L.getBoardProfile("600000")).floorCents <= tp.orderCents, true, "cageSafeUpToCents is inside the cage");
  eq(L.calcPriceCageCents(tp.cageSafeUpToCents + 1, null, L.getBoardProfile("600000")).floorCents > tp.orderCents, true, "one tick above cageSafeUpToCents is outside the cage");

  // ------------------------------------------------------------------
  // 6. 渲染：toTableRows / toCsv
  // ------------------------------------------------------------------
  const table = P.toTableRows(sheet);
  eq(table.length, sheet.rows.length, "one display row per sheet row");
  ok(Array.isArray(P.TABLE_COLUMNS) && P.TABLE_COLUMNS.length >= 12, "TABLE_COLUMNS describes the display columns");
  ok(table.every((r) => P.TABLE_COLUMNS.every((c) => typeof r[c.key] === "string" && r[c.key].length > 0)), "every display cell is a non-empty string");
  const tStop = table.find((r) => r.code === "002081" && r.kind === "破位止损");
  eq(tStop.triggerPrice, "4.39", "display trigger price");
  eq(tStop.orderPrice, "4.36", "display order price");
  eq(tStop.shares, "3000", "display shares");
  eq(tStop.side, "卖出", "display side in Chinese");
  eq(tStop.estFee, "11.54", "display fee in yuan");
  eq(tStop.pullback, "--", "stop row has no pullback → --");
  eq(tStop.skipReason, "--", "ready row has no skip reason → --");
  eq(tStop.tradingDate, "2026-12-10", "display trading date");
  const tTp = table.find((r) => r.code === "002081" && r.kind === "回落止盈");
  eq(tTp.pullback, "0.50%", "display pullback percentage");
  const tDip = table.find((r) => r.code === "002081" && r.kind === "低吸埋伏");
  eq(tDip.triggerPrice, "--", "skipped row shows -- for the trigger price");
  eq(tDip.orderPrice, "--", "skipped row shows -- for the order price");
  eq(tDip.shares, "--", "skipped row shows -- for shares");
  eq(tDip.estFee, "--", "skipped row shows -- for the fee");
  ok(/未收阳前严禁补/.test(tDip.skipReason), "skipped row shows its reason");
  eq(P.toTableRows(noDate)[0].tradingDate, "--", "unknown trading date shows --");

  function parseCsv(text) {
    const out = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ",") {
        row.push(cell); cell = "";
      } else if (ch === "\r" && text[i + 1] === "\n") {
        row.push(cell); out.push(row); row = []; cell = ""; i++;
      } else {
        cell += ch;
      }
    }
    if (cell.length || row.length) { row.push(cell); out.push(row); }
    return out;
  }
  const csv = P.toCsv(sheet);
  eq(csv.charCodeAt(0), 0xFEFF, "CSV starts with a UTF-8 BOM (U+FEFF)");
  const csvBytes = Buffer.from(csv, "utf8");
  eq(csvBytes[0] + "," + csvBytes[1] + "," + csvBytes[2], "239,187,191", "BOM encodes to EF BB BF");
  ok(csv.endsWith("\r\n") && csv.split("\r\n").length === sheet.rows.length + 2, "CSV uses CRLF line endings: header + one line per row");
  const parsed = parseCsv(csv.slice(1));
  eq(parsed.length, sheet.rows.length + 1, "CSV parses back to header + rows");
  eq(parsed[0].join("|"), P.TABLE_COLUMNS.map((c) => c.label).join("|"), "CSV header uses the Chinese column labels");
  ok(parsed.every((r) => r.length === P.TABLE_COLUMNS.length), "every CSV record has the same number of fields");
  const codeCol = P.TABLE_COLUMNS.findIndex((c) => c.key === "code");
  eq(parsed[1][codeCol], "002081.SZ", "CSV code column carries the exchange suffix so Excel keeps leading zeros");
  ok(parsed.slice(1).every((r) => /^\d{6}\.(SH|SZ|BJ)$/.test(r[codeCol])), "all CSV codes are suffixed");

  const trickyPlan = held({ name: '测试,"股"\n份' });
  const trickySheet = build(trickyPlan);
  const trickyCsv = P.toCsv(trickySheet);
  ok(trickyCsv.indexOf('"测试,""股""\n份"') >= 0, "RFC-4180: commas, quotes and newlines are quoted and quotes doubled");
  const trickyParsed = parseCsv(trickyCsv.slice(1));
  const nameCol = P.TABLE_COLUMNS.findIndex((c) => c.key === "name");
  eq(trickyParsed[1][nameCol], '测试,"股"\n份', "tricky name survives a CSV round trip");
  eq(trickyParsed.length, trickySheet.rows.length + 1, "embedded newline does not break the record count");
  const noteCol = P.TABLE_COLUMNS.findIndex((c) => c.key === "note");
  const tableTricky = P.toTableRows(trickySheet);
  ok(trickyParsed.slice(1).every((r, i) => r[noteCol] === tableTricky[i].note), "notes survive the CSV round trip");
  eq(P.toCsv(empty), "﻿" + P.TABLE_COLUMNS.map((c) => c.label).join(",") + "\r\n", "empty sheet → BOM + header only");

  // 文案：不出现口号或收益承诺
  const HYPE = /必涨|稳赚|包赚|保证盈利|翻倍|暴富|躺赢|无脑|梭哈|！|!/;
  const allText = [];
  [sheet, sb, v5, t1, ld, cageSell, lu, denied, weekendSheet, noQuote].forEach((sh) => {
    sh.notes.forEach((n) => allText.push(n));
    sh.rows.forEach((r) => { allText.push(r.note); allText.push(r.skipReason || ""); allText.push(r.triggerText || ""); allText.push(r.validity || ""); });
  });
  allText.push(P.COMPLIANCE_NOTICE);
  ok(allText.every((s) => typeof s === "string" && !HYPE.test(s)), "user-facing text has no slogans, exclamation marks or profit promises: " + (allText.find((s) => HYPE.test(s)) || ""));
  ok(allText.every((s) => !/undefined|NaN|null/.test(s)), "user-facing text never leaks undefined / NaN / null");

  // ------------------------------------------------------------------
  // 7. SHA-256（纯 JS）对照 Node crypto
  // ------------------------------------------------------------------
  const nodeSha = (input) => crypto.createHash("sha256").update(input).digest("hex");
  eq(P.sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "SHA-256 of the empty string");
  eq(P.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA-256 of abc (FIPS 180-4 vector)");
  eq(P.sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1", "SHA-256 of the 448-bit FIPS 180-4 vector");
  [
    "a", "观潮", "观潮 · A股波段雷达：600001 样本公司甲 1,200 股 @ 9.87 元；600002 样本公司乙 500 股 @ 31.55 元",
    "破位止损／回落止盈／低吸埋伏", "涨跌停±10%（主板）、±20%（科创板/创业板）、±30%（北交所）",
    "mixed ASCII 与 中文 and emoji 📈🧧 plus ½ € ß \u0000 \u007f \u0080 ߿ ࠀ ￿",
    "𠀀𠮷𩸽", "line1\nline2\r\n\ttabbed \"quoted\" \\ backslash"
  ].forEach((s, i) => eq(P.sha256Hex(s), nodeSha(Buffer.from(s, "utf8")), "SHA-256 matches Node crypto for text sample #" + i));
  // 分组边界：55/56/57/63/64/65/119/120/128 字节等
  [0, 1, 54, 55, 56, 57, 62, 63, 64, 65, 110, 111, 112, 118, 119, 120, 121, 127, 128, 129, 191, 192, 1000, 4096, 65537].forEach((n) => {
    const s = "a".repeat(n);
    eq(P.sha256Hex(s), nodeSha(s), "SHA-256 matches Node crypto for " + n + " × 'a'");
  });
  ["潮".repeat(21), "潮".repeat(22), "潮".repeat(43), "潮".repeat(300)].forEach((s) => {
    eq(P.sha256Hex(s), nodeSha(Buffer.from(s, "utf8")), "SHA-256 matches Node crypto for " + s.length + " × 潮 (3-byte UTF-8 across block boundaries)");
  });
  eq(P.sha256Hex("a".repeat(1000000)), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0", "SHA-256 of one million 'a' (FIPS 180-4 vector)");
  // 任意字节：确定性伪随机序列（线性同余），不依赖 Math.random
  let seed = 20261210;
  const nextByte = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) & 0xff; };
  let byteMismatch = null;
  for (let len = 0; len <= 300 && byteMismatch === null; len++) {
    const bytes = [];
    for (let i = 0; i < len; i++) bytes.push(nextByte());
    if (P.sha256Hex(bytes) !== nodeSha(Buffer.from(bytes))) byteMismatch = len;
    if (len % 37 === 0 && P.sha256Hex(Uint8Array.from(bytes)) !== nodeSha(Buffer.from(bytes))) byteMismatch = len;
  }
  ok(byteMismatch === null, "SHA-256 matches Node crypto for byte arrays of every length 0..300" + (byteMismatch === null ? "" : " (first mismatch at length " + byteMismatch + ")"));
  ok(/^[0-9a-f]{64}$/.test(P.sha256Hex("x")), "sha256Hex returns 64 lowercase hex characters");

  // UTF-8 编码
  const utf8Same = (s) => Buffer.from(P.utf8Encode(s)).equals(Buffer.from(s, "utf8"));
  ok(utf8Same("abc") && utf8Same("观潮") && utf8Same("📈") && utf8Same("\u0080߿ࠀ￿") && utf8Same("𠮷a潮"), "utf8Encode matches Node for 1–4 byte sequences");
  eq(Buffer.from(P.utf8Encode("\ud83d")).toString("hex"), "efbfbd", "a lone surrogate encodes as U+FFFD, like TextEncoder");
  eq(Buffer.from(P.utf8Encode("a\udc00b")).toString("hex"), "61efbfbd62", "a lone low surrogate encodes as U+FFFD");

  // 规范化 JSON：键序稳定
  eq(P.canonicalJson({ b: 1, a: [3, { d: null, c: "x" }], c: true }), '{"a":[3,{"c":"x","d":null}],"b":1,"c":true}', "canonicalJson sorts keys recursively and keeps array order");
  eq(P.canonicalJson({ z: 1, a: 2 }), P.canonicalJson({ a: 2, z: 1 }), "canonicalJson is independent of key insertion order");
  eq(P.canonicalJson({ a: undefined, b: 1, f: function () {} }), '{"b":1}', "undefined and function members are dropped like JSON.stringify");
  eq(P.canonicalJson([undefined, 1]), "[null,1]", "undefined array slots become null like JSON.stringify");
  eq(P.canonicalJson("观潮\n\"q\""), '"观潮\\n\\"q\\""', "strings use JSON escaping, non-ASCII stays literal");
  eq(P.canonicalJson({ p: 25.37, q: 26.5, r: 100, s: -0 }), '{"p":25.37,"q":26.5,"r":100,"s":0}', "numbers use shortest round-trip form");
  throws(() => P.canonicalJson({ a: NaN }), "canonicalJson rejects NaN");
  throws(() => P.canonicalJson({ a: Infinity }), "canonicalJson rejects Infinity");
  const cyc = {};
  cyc.self = cyc;
  throws(() => P.canonicalJson(cyc), "canonicalJson rejects circular structures");

  // ------------------------------------------------------------------
  // 8. 证券代码后缀映射
  // ------------------------------------------------------------------
  const VENDOR_CASES = [
    ["600519", "600519.SH"], ["601088", "601088.SH"], ["603259", "603259.SH"], ["605499", "605499.SH"],
    ["688111", "688111.SH"], ["689009", "689009.SH"], ["510300", "510300.SH"], ["588000", "588000.SH"], ["900901", "900901.SH"],
    ["000001", "000001.SZ"], ["000400", "000400.SZ"], ["001979", "001979.SZ"], ["002081", "002081.SZ"], ["003816", "003816.SZ"],
    ["300059", "300059.SZ"], ["301236", "301236.SZ"], ["159915", "159915.SZ"], ["200002", "200002.SZ"],
    ["920001", "920001.BJ"], ["920799", "920799.BJ"], ["830799", "830799.BJ"], ["871981", "871981.BJ"], ["430047", "430047.BJ"],
    ["sh000001", "000001.SH"], ["SH000300", "000300.SH"], ["sz399001", "399001.SZ"], ["sz399006", "399006.SZ"], ["bj899050", "899050.BJ"],
    ["sh600519", "600519.SH"], ["sz000001", "000001.SZ"], ["bj920001", "920001.BJ"], ["SZ.000400", "000400.SZ"], ["sh.600519", "600519.SH"],
    ["600519.SH", "600519.SH"], ["600519.SS", "600519.SH"], ["000001.sz", "000001.SZ"], ["920001.BJ", "920001.BJ"], [" 600519 ", "600519.SH"]
  ];
  VENDOR_CASES.forEach((c) => eq(P.toVendorCode(c[0]), c[1], "toVendorCode(" + JSON.stringify(c[0]) + ")"));
  eq(P.toVendorCode("000001"), "000001.SZ", "bare 000001 is the stock 平安银行 on SZ");
  eq(P.toVendorCode("sh000001"), "000001.SH", "the SSE Composite index must be passed with the sh prefix");
  eq(P.toVendorCode("600519", "PTRADE"), "600519.SS", "Ptrade uses .SS for Shanghai");
  eq(P.toVendorCode("000001", "PTRADE"), "000001.SZ", "Ptrade uses .SZ for Shenzhen");
  eq(P.toVendorCode("sh000001", "PTRADE"), "000001.SS", "Ptrade suffix for a prefixed Shanghai index");
  eq(P.toVendorCode("600519.SS", "QMT"), "600519.SH", "QMT uses .SH for Shanghai");
  eq(P.toVendorCode("920001", "QMT"), "920001.BJ", "QMT uses .BJ for Beijing");
  eq(P.toVendorCode(600519), "600519.SH", "numeric input is accepted when it has 6 digits");
  ["", "12345", "1234567", "abc", "700001", "400001", "x600519", "600519.XX", "hk00700", null, undefined, 1].forEach((bad) => {
    throws(() => P.toVendorCode(bad), "toVendorCode rejects " + JSON.stringify(bad) + " instead of guessing an exchange");
  });
  throws(() => P.toVendorCode("600519", "UNKNOWN_STYLE"), "toVendorCode rejects an unknown vendor style");
  ds.watchlist.forEach((w) => {
    eq(P.toVendorCode(w.code).slice(7), L.getBoardProfile(w.code, w.name).market, "exchange for real watchlist code " + w.code + " agrees with the ledger's board profile");
  });

  // ------------------------------------------------------------------
  // 9. 只读信号清单（GC-22）
  // ------------------------------------------------------------------
  const GEN_MS = U(2026, 11, 10, 3, 0, 0); // 美东 2026-12-09 22:00 = 北京 2026-12-10 11:00
  const sigJ = P.planToSignal(planByCode["002081"], { targetPositionCapPct: 10 });
  eq(sigJ.code, "002081", "planToSignal keeps the raw code");
  eq(sigJ.signalType, "DEFEND", "ROLLOVER_DEFENSE maps to DEFEND");
  eq(sigJ.stopAnchor, 4.39, "stop anchor is the plan's hardStop");
  eq(sigJ.entryBand, null, "defense carries no entry band");
  for (const state of ["DIP_WATCH","STOP_BREACH","MID_DOWNTREND","BUY_LOCKED","VETO_TRAP","UNKNOWN"]) {
    eq(P.planToSignal({...planByCode["600941"],state}).entryBand, null, state + " denies raw legacy band");
  }
  ok(P.planToSignal(planByCode["600941"]).entryBand.low>0, "positive entry has a band");
  eq(sigJ.pod, "SWING", "default pod is SWING");
  eq(sigJ.targetPositionCapPct, 10, "caller-supplied position cap is used");
  eq(P.planToSignal(planByCode["000400"]).signalType, "HOLD", "CHANNEL_HOLD maps to HOLD");
  eq(P.planToSignal(planByCode["000400"]).targetPositionCapPct, null, "no cap supplied → null, not invented");
  eq(P.planToSignal(planByCode["600941"]).signalType, "DIP_BUY", "DIP_BUY maps to DIP_BUY");
  const sigVeto = P.planToSignal(planByCode[vetoCodes[0]], { targetPositionCapPct: 15 });
  eq(sigVeto.signalType, "AVOID", "VETO_TRAP maps to AVOID");
  eq(sigVeto.targetPositionCapPct, 0, "VETO_TRAP position cap is forced to 0");
  eq(sigVeto.entryBand, null, "VETO_TRAP has no entry band");
  eq(P.planToSignal(mkPlan({ state: "STOP_BREACH" })).signalType, "EXIT", "STOP_BREACH maps to EXIT");
  eq(P.planToSignal(mkPlan({ state: "UPPER_TRIM" })).signalType, "TRIM", "UPPER_TRIM maps to TRIM");
  eq(P.planToSignal(mkPlan({ state: "CHANNEL_HOLD_WARN" })).signalType, "WATCH", "CHANNEL_HOLD_WARN maps to WATCH");
  eq(P.planToSignal(mkPlan({ state: "SOMETHING_NEW" })).signalType, "UNKNOWN", "an unknown engine state is exported as UNKNOWN, not guessed");
  eq(P.planToSignal(planByCode["600941"], { pod: "VALUE_CRISIS" }).pod, "VALUE_CRISIS", "pod can be VALUE_CRISIS");

  const signals = [
    sigJ,
    P.planToSignal(planByCode["000400"], { targetPositionCapPct: 10 }),
    P.planToSignal(planByCode["600941"], { targetPositionCapPct: 15 }),
    P.planToSignal(planByCode["688111"], { targetPositionCapPct: 15 }),
    { code: "600519", name: "贵州茅台", signalType: "CRISIS_LADDER", targetPositionCapPct: 20, stopAnchor: null, entryBand: null, pod: "VALUE_CRISIS" },
    { code: "920001", name: "北交测试", signalType: "WATCH", pod: "SWING" }
  ];
  const manifest = P.buildSignalManifest({ signals: signals, generatedAtMs: GEN_MS, account: "guanchao-main", strategyTag: "gc-swing-v41" });
  eq(manifest.schema, "guanchao.signal-manifest", "manifest schema id");
  ok(/^\d+\.\d+\.\d+$/.test(manifest.schemaVersion), "manifest schema version is semver");
  eq(manifest.readOnly, true, "manifest is flagged read-only");
  eq(manifest.generatedAt.epochMs, GEN_MS, "manifest keeps the supplied timestamp");
  eq(manifest.generatedAt.utc, "2026-12-10T03:00:00.000Z", "manifest UTC timestamp is ISO-8601");
  eq(manifest.generatedAt.beijing, "2026-12-10T11:00:00+08:00", "manifest Beijing timestamp is ISO-8601 with +08:00");
  eq(manifest.account, "guanchao-main", "manifest account label");
  eq(manifest.strategyTag, "gc-swing-v41", "manifest strategy tag");
  eq(manifest.complianceNotice, P.COMPLIANCE_NOTICE, "manifest embeds the compliance notice");
  eq(manifest.entries.length, 6, "manifest has one entry per signal");
  eq(manifest.entryCount, 6, "manifest entryCount");
  eq(manifest.entries.map((e) => e.code).join(","), "002081.SZ,000400.SZ,600941.SH,688111.SH,600519.SH,920001.BJ", "entries use vendor-style codes in input order");
  const e0 = manifest.entries[0];
  eq(e0.symbol + "/" + e0.exchange, "002081/SZ", "entry keeps the bare symbol and exchange");
  eq(e0.name, "金螳螂", "entry name");
  eq(e0.signalType, "DEFEND", "entry signalType");
  eq(e0.targetPositionCapPct, 10, "entry targetPositionCapPct");
  eq(e0.stopAnchor, 4.39, "entry stopAnchor");
  eq(e0.entryBand, null, "defensive manifest omits entry pricing");
  eq(e0.pod, "SWING", "entry pod");
  eq(manifest.entries[4].pod, "VALUE_CRISIS", "VALUE_CRISIS pod entry");
  eq(manifest.entries[4].stopAnchor, null, "unknown stop anchor stays null");
  eq(manifest.entries[5].targetPositionCapPct, null, "unknown position cap stays null");
  eq(manifest.entries[5].entryBand, null, "unknown entry band stays null");
  ok(/^[0-9a-f]{64}$/.test(manifest.signature), "signature is 64 hex characters");
  eq(manifest.signatureAlgorithm, "SHA-256", "signature algorithm is named");

  const payload = Object.assign({}, manifest);
  delete payload.signature;
  eq(manifest.signature, nodeSha(Buffer.from(P.canonicalJson(payload), "utf8")), "signature = SHA-256 (Node crypto) over the canonical payload incl. Chinese names");
  const sortDeep = (v) => {
    if (Array.isArray(v)) return v.map(sortDeep);
    if (v && typeof v === "object") {
      const o = {};
      Object.keys(v).sort().forEach((k) => { o[k] = sortDeep(v[k]); });
      return o;
    }
    return v;
  };
  eq(manifest.signature, nodeSha(Buffer.from(JSON.stringify(sortDeep(payload)), "utf8")), "canonical form equals JSON.stringify of a recursively key-sorted copy (reproducible outside this module)");

  const v1 = P.verifySignalManifest(manifest);
  eq(v1.ok, true, "verifySignalManifest accepts an untouched manifest");
  eq(v1.expected, manifest.signature, "verify reports the recomputed hash");
  eq(P.verifySignalManifest(JSON.parse(JSON.stringify(manifest))).ok, true, "manifest verifies after a JSON round trip");
  const reversed = {};
  Object.keys(manifest).reverse().forEach((k) => { reversed[k] = manifest[k]; });
  eq(P.verifySignalManifest(reversed).ok, true, "verification does not depend on key order");
  eq(P.buildSignalManifest({ signals: signals, generatedAtMs: GEN_MS, account: "guanchao-main", strategyTag: "gc-swing-v41" }).signature, manifest.signature, "same input → same signature (deterministic)");
  ok(P.buildSignalManifest({ signals: signals, generatedAtMs: GEN_MS + 1000, account: "guanchao-main", strategyTag: "gc-swing-v41" }).signature !== manifest.signature, "a different timestamp changes the signature");

  // 篡改检测
  const tamper = (mutate) => {
    const copy = JSON.parse(JSON.stringify(manifest));
    mutate(copy);
    return P.verifySignalManifest(copy);
  };
  eq(tamper((m) => { m.entries[0].stopAnchor = 4.29; }).ok, false, "tamper: changed stop anchor is detected");
  eq(tamper((m) => { m.entries[2].targetPositionCapPct = 60; }).ok, false, "tamper: raised position cap is detected");
  eq(tamper((m) => { m.entries[0].signalType = "DIP_BUY"; }).ok, false, "tamper: changed signal type is detected");
  eq(tamper((m) => { m.entries[1].code = "000401.SZ"; }).ok, false, "tamper: changed code is detected");
  eq(tamper((m) => { m.entries[0].name = "金螳蜋"; }).ok, false, "tamper: one changed Chinese character is detected");
  eq(tamper((m) => { m.entries.pop(); }).ok, false, "tamper: removed entry is detected");
  eq(tamper((m) => { m.entries.push(JSON.parse(JSON.stringify(m.entries[0]))); }).ok, false, "tamper: appended entry is detected");
  eq(tamper((m) => { m.entries.reverse(); }).ok, false, "tamper: reordered entries are detected");
  eq(tamper((m) => { m.strategyTag = "other"; }).ok, false, "tamper: changed strategy tag is detected");
  eq(tamper((m) => { m.generatedAt.utc = "2026-12-11T03:00:00.000Z"; }).ok, false, "tamper: changed timestamp is detected");
  eq(tamper((m) => { m.readOnly = false; }).ok, false, "tamper: flipped readOnly flag is detected");
  eq(tamper((m) => { m.extra = 1; }).ok, false, "tamper: injected field is detected");
  eq(tamper((m) => { m.signature = m.signature.replace(/^./, (c) => (c === "0" ? "1" : "0")); }).ok, false, "tamper: altered signature is detected");
  eq(tamper((m) => { delete m.signature; }).ok, false, "a manifest without a signature does not verify");
  eq(P.verifySignalManifest(null).ok, false, "verify handles null");
  eq(P.verifySignalManifest("not a manifest").ok, false, "verify handles non-objects");
  ok(typeof tamper((m) => { m.readOnly = false; }).reason === "string", "failed verification explains why");

  // 输入校验：不猜
  const one = (over) => P.buildSignalManifest({ signals: [Object.assign({ code: "600519", signalType: "HOLD" }, over)], generatedAtMs: GEN_MS, strategyTag: "t" });
  throws(() => one({ code: "12345" }), "manifest rejects an unrecognisable code");
  throws(() => one({ signalType: "" }), "manifest rejects an empty signalType");
  throws(() => one({ pod: "DAYTRADE" }), "manifest rejects an unknown pod");
  throws(() => one({ targetPositionCapPct: 120 }), "manifest rejects a position cap above 100%");
  throws(() => one({ targetPositionCapPct: -1 }), "manifest rejects a negative position cap");
  throws(() => one({ stopAnchor: -3 }), "manifest rejects a negative stop anchor");
  throws(() => one({ entryBand: { low: 12, high: 11 } }), "manifest rejects an inverted entry band");
  throws(() => P.buildSignalManifest({ signals: [], strategyTag: "t" }), "manifest requires generatedAtMs (never reads the system clock)");
  throws(() => P.buildSignalManifest({ signals: [{ code: "600519", signalType: "HOLD" }, { code: "sh600519", signalType: "TRIM" }], generatedAtMs: GEN_MS }), "manifest rejects duplicate code within one pod");
  eq(P.buildSignalManifest({ signals: [{ code: "600519", signalType: "HOLD" }, { code: "600519", signalType: "CRISIS_LADDER", pod: "VALUE_CRISIS" }], generatedAtMs: GEN_MS }).entries.length, 2, "the same code may appear once per pod");
  eq(one({}).entries[0].pod, "SWING", "missing pod defaults to SWING");
  eq(one({ entryBand: [1456.2, 1482.97] }).entries[0].entryBand.high, 1482.97, "entry band may be given as [low, high]");
  const emptyManifest = P.buildSignalManifest({ signals: [], generatedAtMs: GEN_MS });
  eq(emptyManifest.entries.length, 0, "empty signal list is allowed");
  eq(emptyManifest.account, null, "missing account stays null");
  eq(P.verifySignalManifest(emptyManifest).ok, true, "empty manifest verifies");
  const idx = P.buildSignalManifest({ signals: [{ code: "sh000001", name: "上证指数", signalType: "REGIME_REFERENCE" }, { code: "000001", name: "平安银行", signalType: "HOLD" }], generatedAtMs: GEN_MS });
  eq(idx.entries.map((e) => e.code).join(","), "000001.SH,000001.SZ", "prefixed index and bare stock with the same digits stay distinct");

  // ------------------------------------------------------------------
  // 10. QMT / Ptrade 适配
  // ------------------------------------------------------------------
  const qmtJson = P.exportSignalsForQmt(manifest, { format: "json" });
  eq(qmtJson.vendor, "QMT", "QMT export vendor");
  eq(qmtJson.format, "json", "QMT export format");
  ok(/\.json$/.test(qmtJson.filename) && /20261210/.test(qmtJson.filename) && /qmt/i.test(qmtJson.filename), "QMT file name carries vendor and Beijing date");
  const qmtObj = JSON.parse(qmtJson.content);
  eq(qmtObj.readOnly, true, "QMT JSON is flagged read-only");
  eq(qmtObj.manifestSignature, manifest.signature, "QMT JSON carries the manifest signature");
  eq(qmtObj.signals.length, 6, "QMT JSON has all signals");
  eq(qmtObj.signals.map((s) => s.stock_code).join(","), "002081.SZ,000400.SZ,600941.SH,688111.SH,600519.SH,920001.BJ", "QMT uses xtquant-style stock_code (.SH/.SZ/.BJ)");
  eq(qmtObj.signals[0].signal_type, "DEFEND", "QMT signal_type");
  eq(qmtObj.signals[0].stop_anchor, 4.39, "QMT stop_anchor");
  eq(qmtObj.signals[0].entry_low + "~" + qmtObj.signals[0].entry_high, "null~null", "QMT cannot publish an entry band for defense");
  eq(qmtObj.signals[0].target_position_cap_pct, 10, "QMT target_position_cap_pct");
  eq(qmtObj.signals[0].strategy_name, "gc-swing-v41", "QMT strategy_name comes from strategyTag");
  eq(qmtObj.signals[4].stop_anchor, null, "QMT JSON keeps unknown values as null");
  ok(Array.isArray(qmtJson.fieldMapping) && qmtJson.fieldMapping.some((f) => f.field === "stock_code" && /600519\.SH/.test(f.note)), "QMT field mapping documents stock_code");
  ok(P.QMT_FIELD_MAPPING === qmtJson.fieldMapping || JSON.stringify(P.QMT_FIELD_MAPPING) === JSON.stringify(qmtJson.fieldMapping), "QMT_FIELD_MAPPING is exported");
  ok(qmtJson.fieldMapping.every((f) => Object.prototype.hasOwnProperty.call(qmtObj.signals[0], f.field)), "every documented QMT field exists in the rows");

  const qmtCsv = P.exportSignalsForQmt(manifest, { format: "csv" });
  ok(qmtCsv.content.charCodeAt(0) !== 0xFEFF, "machine-read signal CSV has no BOM by default");
  const qmtRows = parseCsv(qmtCsv.content);
  eq(qmtRows.length, 7, "QMT CSV: header + 6 rows");
  eq(qmtRows[0].join(","), P.QMT_FIELD_MAPPING.map((f) => f.field).join(","), "QMT CSV header equals the documented fields");
  eq(qmtRows[1][0], "002081.SZ", "QMT CSV first column is stock_code");
  eq(qmtRows[5][qmtRows[0].indexOf("stop_anchor")], "", "QMT CSV leaves unknown numbers empty so scripts parse them as missing");
  eq(qmtRows[1][qmtRows[0].indexOf("manifest_signature")], manifest.signature, "QMT CSV rows carry the manifest signature");
  eq(qmtRows[1][qmtRows[0].indexOf("generated_at_beijing")], "2026-12-10T11:00:00+08:00", "QMT CSV rows carry the Beijing timestamp");
  eq(P.exportSignalsForQmt(manifest, { format: "csv", bom: true }).content.charCodeAt(0), 0xFEFF, "BOM can be requested for Excel");
  eq(P.exportSignalsForQmt(manifest).format, "json", "default export format is JSON");

  const ptJson = P.exportSignalsForPtrade(manifest, { format: "json" });
  const ptObj = JSON.parse(ptJson.content);
  eq(ptObj.vendor, "PTRADE", "Ptrade export vendor");
  eq(ptObj.signals.map((s) => s.security).join(","), "002081.SZ,000400.SZ,600941.SS,688111.SS,600519.SS,920001.BJ", "Ptrade uses .SS for Shanghai and .SZ for Shenzhen");
  eq(ptObj.signals[2].signal_type, "DIP_BUY", "Ptrade signal_type");
  eq(ptObj.signals[2].strategy_tag, "gc-swing-v41", "Ptrade strategy_tag");
  ok(ptJson.fieldMapping.some((f) => f.field === "security" && /600519\.SS/.test(f.note)), "Ptrade field mapping documents security");
  const ptCsv = P.exportSignalsForPtrade(manifest, { format: "csv" });
  const ptRows = parseCsv(ptCsv.content);
  eq(ptRows[0].join(","), P.PTRADE_FIELD_MAPPING.map((f) => f.field).join(","), "Ptrade CSV header equals the documented fields");
  eq(ptRows[3][0], "600941.SS", "Ptrade CSV security column");
  ok(/\.csv$/.test(ptCsv.filename) && /ptrade/i.test(ptCsv.filename), "Ptrade CSV file name");
  ok(ptRows.every((r) => r.length === ptRows[0].length), "Ptrade CSV records all have the same number of fields");

  const broken = JSON.parse(JSON.stringify(manifest));
  broken.entries[0].targetPositionCapPct = 100;
  throws(() => P.exportSignalsForQmt(broken), "QMT export refuses a manifest whose signature does not verify");
  throws(() => P.exportSignalsForPtrade(broken, { format: "csv" }), "Ptrade export refuses a manifest whose signature does not verify");
  throws(() => P.exportSignalsForQmt(manifest, { format: "xlsx" }), "unknown export format is rejected");

  // 合规声明
  ["只读", "不下单", "不登录券商", "抓包", "第三方", "QMT", "Ptrade", "本人"].forEach((kw) => {
    ok(P.COMPLIANCE_NOTICE.indexOf(kw) >= 0, "COMPLIANCE_NOTICE mentions " + kw);
  });
  ok(qmtObj.notice === P.COMPLIANCE_NOTICE && ptObj.notice === P.COMPLIANCE_NOTICE, "vendor JSON exports embed the compliance notice");

  // ------------------------------------------------------------------
  // 11. 浏览器形态：无 module / require，靠 globalThis.LanShuLedger
  // ------------------------------------------------------------------
  const bctx = { window: {} };
  bctx.globalThis = bctx.window;
  vm.createContext(bctx);
  vm.runInContext(src, bctx); // 先加载本模块，后加载账本：依赖在调用时才解析
  const BP = bctx.window.GuanChaoOrderPlanner;
  ok(BP && BP.VERSION === "4.1.0", "module registers on the browser-style global without module/require");
  eq(BP.sessionClock(bjt(2026, 12, 10, 9, 15, 0)).windows.golden90.easternStart, "20:15", "clock works in the browser-style context");
  throws(() => BP.buildConditionalOrders({ plans: [held()], quotes: {}, tradingDate: "2026-12-10" }), "without LanShuLedger the sheet builder fails loudly instead of re-implementing board rules");
  vm.runInContext(fs.readFileSync(path.join(ROOT, "assets/ashare_ledger.js"), "utf8"), bctx);
  const bSheet = BP.buildConditionalOrders({ plans: [planByCode["002081"], planByCode["000400"]], holdings: realHoldings, quotes: realQuotes, tradingDate: "2026-12-10" });
  eq(JSON.stringify(bSheet.rows), JSON.stringify(sheet.rows.filter((r) => heldCodes[r.code])), "browser-style context produces identical rows for the two real holdings");
  eq(BP.buildSignalManifest({ signals: signals, generatedAtMs: GEN_MS, account: "guanchao-main", strategyTag: "gc-swing-v41" }).signature, manifest.signature, "browser-style context produces the same signature");
}

try {
  run();
  console.log("=== CONDITIONAL ORDER PLANNER SUITE PASSED: " + passed + " assertions ===");
} catch (err) {
  console.error(err && err.stack ? err.stack : err);
  console.error("=== CONDITIONAL ORDER PLANNER SUITE FAILED after " + passed + " assertions ===");
  process.exit(1);
}
