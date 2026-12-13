"use strict";
(function (root, factory) {
  const api = factory(root);
  root.GuanChaoOrderPlanner = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  /*
   * 观潮 · 美东作息时钟 + 睡前券商条件单参数表 + QMT / Ptrade 只读信号导出（GC-21、GC-22）
   *
   * 约定：
   *   - 全部是纯函数：不碰页面、不联网、不读系统时钟；时间一律由调用方传入 UTC 毫秒（nowMs）。
   *   - 价格在内部一律用整数「分」；1 跳 = 1 分（0.01 元）。
   *   - 板块、整手、涨跌停、价格笼子、费用规则全部取自 assets/ashare_ledger.js（LanShuLedger），这里不重写。
   *   - 本模块只生成给人看的参数表和只读信号文件，不下单、不连接券商。
   */
  const VERSION = "4.1.0";
  const MIN_MS = 60000;
  const DAY_MS = 86400000;
  const TICK_CENTS = 1;
  const BEIJING_OFFSET_MIN = 480;
  const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function assertFiniteMs(ms, who) {
    if (typeof ms !== "number" || !Number.isFinite(ms)) {
      throw new TypeError(who + "：必须传入 UTC 毫秒时间戳（nowMs），本模块不读取系统时钟。");
    }
  }

  // ====================================================================
  // 一、跨时区时钟（GC-21）
  // ====================================================================

  // 某月第 nth 个周日是几号（monthIndex 从 0 起）
  function nthSundayOfMonth(year, monthIndex, nth) {
    const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
    const firstSunday = 1 + ((7 - firstWeekday) % 7);
    return firstSunday + (nth - 1) * 7;
  }

  /*
   * 美国夏令时（2007 年起的现行规则）：
   *   开始 = 3 月第二个周日 当地 02:00（此刻仍是 EST，UTC-5 → 07:00 UTC）
   *   结束 = 11 月第一个周日 当地 02:00（此刻仍是 EDT，UTC-4 → 06:00 UTC）
   * 中国不实行夏令时，北京时间恒为 UTC+8。
   */
  function usEasternDstWindowUtcMs(year) {
    return {
      startMs: Date.UTC(year, 2, nthSundayOfMonth(year, 2, 2), 7, 0, 0),
      endMs: Date.UTC(year, 10, nthSundayOfMonth(year, 10, 1), 6, 0, 0)
    };
  }

  function isUsEasternDst(nowMs) {
    assertFiniteMs(nowMs, "isUsEasternDst");
    const win = usEasternDstWindowUtcMs(new Date(nowMs).getUTCFullYear());
    return nowMs >= win.startMs && nowMs < win.endMs;
  }

  function localParts(nowMs, offsetMinutes) {
    const d = new Date(nowMs + offsetMinutes * MIN_MS);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    const second = d.getUTCSeconds();
    const weekday = d.getUTCDay();
    return {
      year: year,
      month: month,
      day: day,
      hour: hour,
      minute: minute,
      second: second,
      weekday: weekday,
      weekdayLabel: WEEKDAY_LABELS[weekday],
      date: year + "-" + pad2(month) + "-" + pad2(day),
      time: pad2(hour) + ":" + pad2(minute) + ":" + pad2(second),
      hhmm: pad2(hour) + ":" + pad2(minute),
      minuteOfDay: hour * 60 + minute,
      secondOfDay: hour * 3600 + minute * 60 + second,
      offsetMinutes: offsetMinutes
    };
  }

  function toEastern(nowMs) {
    const dst = isUsEasternDst(nowMs);
    const parts = localParts(nowMs, dst ? -240 : -300);
    parts.zone = "ET";
    parts.isDst = dst;
    parts.abbr = dst ? "EDT" : "EST";
    parts.label = dst ? "美东夏令时" : "美东冬令时";
    return parts;
  }

  function toBeijing(nowMs) {
    assertFiniteMs(nowMs, "toBeijing");
    const parts = localParts(nowMs, BEIJING_OFFSET_MIN);
    parts.zone = "BJT";
    parts.isDst = false;
    parts.abbr = "BJT";
    parts.label = "北京时间";
    return parts;
  }

  function beijingToUtcMs(year, month, day, hour, minute, second) {
    return Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0) - BEIJING_OFFSET_MIN * MIN_MS;
  }

  /*
   * 美东当地时间 → UTC 毫秒。
   *   - 春季拨快当天 02:00–02:59 这一小时并不存在：按冬令时读，结果落在 03:xx EDT。
   *   - 秋季拨慢当天 01:00–01:59 出现两次：取第一次（EDT）。
   */
  function easternToUtcMs(year, month, day, hour, minute, second) {
    const wall = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0);
    const asDaylight = wall + 240 * MIN_MS;
    if (isUsEasternDst(asDaylight)) return asDaylight;
    return wall + 300 * MIN_MS;
  }

  // ---------- 交易日历（只认周末；节假日必须由调用方给） ----------

  function parseIsoDate(iso) {
    if (typeof iso !== "string") return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const ms = Date.UTC(year, month - 1, day);
    const back = new Date(ms);
    if (back.getUTCFullYear() !== year || back.getUTCMonth() + 1 !== month || back.getUTCDate() !== day) return null;
    return { year: year, month: month, day: day, ms: ms, weekday: back.getUTCDay(), iso: m[1] + "-" + m[2] + "-" + m[3] };
  }

  function isoFromUtcMs(ms) {
    const d = new Date(ms);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }

  // holidays：北京日期的 ISO 字符串数组。没给就是 null —— 引擎不知道哪天休市，也不假装知道。
  function normalizeHolidays(list) {
    if (!Array.isArray(list)) return null;
    const set = {};
    list.forEach(function (item) {
      const parsed = parseIsoDate(String(item));
      if (parsed) set[parsed.iso] = true;
    });
    return set;
  }

  function describeTradingDate(iso, holidaySet) {
    const parsed = parseIsoDate(iso);
    if (!parsed) return null;
    const isWeekend = parsed.weekday === 0 || parsed.weekday === 6;
    const isHoliday = holidaySet ? Boolean(holidaySet[parsed.iso]) : null;
    let isTradingDay = null;
    if (isWeekend || isHoliday === true) isTradingDay = false;
    else if (holidaySet) isTradingDay = true;
    return {
      date: parsed.iso,
      weekday: parsed.weekday,
      weekdayLabel: WEEKDAY_LABELS[parsed.weekday],
      isWeekend: isWeekend,
      isHoliday: isHoliday,
      isTradingDay: isTradingDay,
      calendarProvided: Boolean(holidaySet),
      calendarNote: holidaySet ? null : "休市日历未提供"
    };
  }

  function isSessionDate(iso, holidaySet) {
    const info = describeTradingDate(iso, holidaySet);
    return Boolean(info) && !info.isWeekend && info.isHoliday !== true;
  }

  // 下一个可开市日期；inclusive 为真时 iso 本身合格就返回它
  function nextSessionDate(iso, holidaySet, inclusive) {
    const parsed = parseIsoDate(iso);
    if (!parsed) return null;
    let ms = parsed.ms + (inclusive ? 0 : DAY_MS);
    for (let guard = 0; guard < 800; guard++) {
      const candidate = isoFromUtcMs(ms);
      if (isSessionDate(candidate, holidaySet)) return candidate;
      ms += DAY_MS;
    }
    return null;
  }

  // 从 iso 起数第 n 个交易日（iso 本身若开市算第 1 个）
  function addTradingDays(iso, n, holidaySet) {
    let current = nextSessionDate(iso, holidaySet, true);
    for (let i = 1; i < n && current; i++) {
      current = nextSessionDate(current, holidaySet, false);
    }
    return current;
  }

  // ---------- A 股交易阶段（北京时间） ----------

  function hm(h, m) {
    return h * 3600 + m * 60;
  }

  const PHASE_TABLE = [
    { code: "PRE_MARKET", start: 0, end: hm(9, 15), startsAt: "00:00", endsAt: "09:15", label: "盘前", detail: "09:15 开始集合竞价。", canCancel: false, isAuction: false, isContinuous: false },
    { code: "OPEN_AUCTION_CANCELABLE", start: hm(9, 15), end: hm(9, 20), startsAt: "09:15", endsAt: "09:20", label: "集合竞价（09:15–09:20 可撤单）", detail: "此时的挂单可以撤，虚拟开盘价仅供参考。", canCancel: true, isAuction: true, isContinuous: false },
    { code: "OPEN_AUCTION_LOCKED", start: hm(9, 20), end: hm(9, 25), startsAt: "09:20", endsAt: "09:25", label: "集合竞价（09:20–09:25 不可撤单）", detail: "交易所不接受撤单，此时的竞价价量才可作为高开真假的依据。", canCancel: false, isAuction: true, isContinuous: false },
    { code: "PRE_OPEN_GAP", start: hm(9, 25), end: hm(9, 30), startsAt: "09:25", endsAt: "09:30", label: "竞价结束待开盘（09:25–09:30）", detail: "开盘价已产生；这 5 分钟的申报和撤单要到 09:30 才处理。", canCancel: false, isAuction: false, isContinuous: false },
    { code: "AM_CONTINUOUS", start: hm(9, 30), end: hm(11, 30), startsAt: "09:30", endsAt: "11:30", label: "连续竞价上午", detail: "09:30–11:30 连续竞价。", canCancel: true, isAuction: false, isContinuous: true },
    { code: "LUNCH_BREAK", start: hm(11, 30), end: hm(13, 0), startsAt: "11:30", endsAt: "13:00", label: "午休", detail: "11:30–13:00 休市。", canCancel: false, isAuction: false, isContinuous: false },
    { code: "PM_CONTINUOUS", start: hm(13, 0), end: hm(14, 57), startsAt: "13:00", endsAt: "14:57", label: "连续竞价下午", detail: "13:00–14:57 连续竞价。", canCancel: true, isAuction: false, isContinuous: true },
    { code: "CLOSE_AUCTION", start: hm(14, 57), end: hm(15, 0), startsAt: "14:57", endsAt: "15:00", label: "收盘集合竞价（14:57–15:00 不可撤单）", detail: "交易所不接受撤单，15:00 一次撮合出收盘价。", canCancel: false, isAuction: true, isContinuous: false },
    { code: "CLOSED", start: hm(15, 0), end: hm(24, 0), startsAt: "15:00", endsAt: "24:00", label: "已收盘", detail: "当日连续交易已结束。", canCancel: false, isAuction: false, isContinuous: false }
  ];

  function closedPhase(code, label, detail, beijingDate) {
    return {
      code: code,
      label: label,
      detail: detail,
      canCancel: false,
      isAuction: false,
      isContinuous: false,
      startsAt: null,
      endsAt: null,
      minutesToEnd: null,
      beijingDate: beijingDate
    };
  }

  /*
   * 交易阶段。周末按北京日期判断；节假日只有在 opts.holidays 里列出时才识别。
   * canCancel 指「交易所此刻是否处理撤单」：09:20–09:25、14:57–15:00 不接受，09:25–09:30 暂不处理。
   */
  function asharePhase(nowMs, opts) {
    assertFiniteMs(nowMs, "asharePhase");
    const bj = toBeijing(nowMs);
    const holidaySet = normalizeHolidays(opts && opts.holidays);
    if (bj.weekday === 0 || bj.weekday === 6) {
      return closedPhase("WEEKEND", "周末", "周六、周日休市。", bj.date);
    }
    if (holidaySet && holidaySet[bj.date]) {
      return closedPhase("HOLIDAY", "休市", "休市日历标注 " + bj.date + " 不开市。", bj.date);
    }
    const sec = bj.secondOfDay;
    let row = PHASE_TABLE[PHASE_TABLE.length - 1];
    for (let i = 0; i < PHASE_TABLE.length; i++) {
      if (sec >= PHASE_TABLE[i].start && sec < PHASE_TABLE[i].end) {
        row = PHASE_TABLE[i];
        break;
      }
    }
    return {
      code: row.code,
      label: row.label,
      detail: row.detail,
      canCancel: row.canCancel,
      isAuction: row.isAuction,
      isContinuous: row.isContinuous,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      minutesToEnd: Math.ceil((row.end - sec) / 60),
      beijingDate: bj.date
    };
  }

  function minutesUntil(targetMs, nowMs) {
    return Math.max(0, Math.ceil((targetMs - nowMs) / MIN_MS));
  }

  /*
   * 美东作息时钟。
   *   session.date    当前要盯的那个北京交易日：今天还没收盘就是今天，否则是下一个开市日。
   *   windows.golden90        早盘黄金 90 分钟，北京 09:15–10:45（冬令时 = 美东 20:15–21:45，夏令时 = 21:15–22:45）。
   *   windows.orderDeadline   同一个美东晚上的 22:00（冬令时 = 北京 11:00，夏令时 = 北京 10:00），睡前生成条件单的截止点。
   * 没有传 holidays 时 tradingDay.calendarNote 为「休市日历未提供」，工作日是否开市记为未知（null）。
   */
  function sessionClock(nowMs, opts) {
    assertFiniteMs(nowMs, "sessionClock");
    const holidaySet = normalizeHolidays(opts && opts.holidays);
    const beijing = toBeijing(nowMs);
    const eastern = toEastern(nowMs);
    const phase = asharePhase(nowMs, opts);
    const today = describeTradingDate(beijing.date, holidaySet);

    const closeTodayMs = beijingToUtcMs(beijing.year, beijing.month, beijing.day, 15, 0, 0);
    const todayOpen = isSessionDate(beijing.date, holidaySet);
    const sessionDate = todayOpen && nowMs < closeTodayMs ? beijing.date : nextSessionDate(beijing.date, holidaySet, false);
    const sd = parseIsoDate(sessionDate);
    if (!sd) throw new RangeError("sessionClock：休市日历里找不到下一个交易日，请检查 holidays。");

    const startMs = beijingToUtcMs(sd.year, sd.month, sd.day, 9, 15, 0);
    const endMs = startMs + 90 * MIN_MS;
    const etStart = toEastern(startMs);
    const etEnd = toEastern(endMs);
    let goldenStatus = "ENDED";
    let goldenLabel = "已结束";
    if (nowMs < startMs) {
      goldenStatus = "UPCOMING";
      goldenLabel = "未开始";
    } else if (nowMs < endMs) {
      goldenStatus = "ACTIVE";
      goldenLabel = "进行中";
    }

    const deadlineMs = easternToUtcMs(etStart.year, etStart.month, etStart.day, 22, 0, 0);
    const bjDeadline = toBeijing(deadlineMs);

    return {
      nowMs: nowMs,
      utcIso: new Date(nowMs).toISOString(),
      beijing: beijing,
      eastern: eastern,
      beijingAheadHours: (BEIJING_OFFSET_MIN - eastern.offsetMinutes) / 60,
      phase: phase,
      tradingDay: today,
      session: {
        date: sessionDate,
        isToday: sessionDate === beijing.date,
        weekdayLabel: WEEKDAY_LABELS[sd.weekday]
      },
      windows: {
        golden90: {
          label: "早盘黄金 90 分钟",
          beijingDate: sessionDate,
          beijingStart: "09:15",
          beijingEnd: "10:45",
          easternDate: etStart.date,
          easternStart: etStart.hhmm,
          easternEnd: etEnd.hhmm,
          startMs: startMs,
          endMs: endMs,
          status: goldenStatus,
          statusLabel: goldenLabel,
          minutesToStart: minutesUntil(startMs, nowMs),
          minutesToEnd: minutesUntil(endMs, nowMs)
        },
        orderDeadline: {
          label: "美东 22:00 前生成条件单",
          easternDate: etStart.date,
          easternTime: "22:00",
          beijingDate: bjDeadline.date,
          beijingTime: bjDeadline.hhmm,
          deadlineMs: deadlineMs,
          minutesRemaining: minutesUntil(deadlineMs, nowMs),
          passed: nowMs >= deadlineMs
        }
      }
    };
  }

  // ====================================================================
  // 二、《次日后半场券商条件单参数表》（GC-21）
  // ====================================================================

  const ORDER_KIND = Object.freeze({
    TRAIL_TAKE_PROFIT: "回落止盈",
    STOP_LOSS: "破位止损",
    DIP_BUY: "低吸埋伏"
  });

  const ORDER_STATUS = Object.freeze({
    READY: "READY",
    SKIPPED: "SKIPPED",
    ALREADY_CROSSED: "ALREADY_CROSSED",
    ACT_AT_OPEN: "ACT_AT_OPEN",
    BLOCKED: "BLOCKED"
  });

  const STATUS_LABELS = Object.freeze({
    READY: "可录入",
    SKIPPED: "未生成",
    ALREADY_CROSSED: "已越过触发价",
    ACT_AT_OPEN: "开盘手动处理",
    BLOCKED: "已拦截"
  });

  const SHEET_TITLE = "次日后半场券商条件单参数表";

  /*
   * 默认参数（都可在 options 里覆盖）：
   *   slippageTicks / slippageBps          止盈卖单、低吸买单的让价：取「跳数」与「触发价万分比」中较大者，至少 1 跳。
   *   stopSlippageTicks / stopSlippageBps  止损卖单的让价，默认更宽，急跌时更容易挂上。
   *   trailPullbackBps                     回落止盈的回落幅度（50 = 0.50%）。
   *   dipTriggerPosition                   低吸触发价在 [buyLow, buyHigh] 里的位置，0 = 下沿，1 = 上沿。
   *   dipBuyStates                         允许生成低吸单的方案状态。VETO_TRAP / STOP_BREACH / ROLLOVER_DEFENSE 写进来也无效。
   *   secondTier                           是否按方案条件生成第二档止盈（大箱体上沿）。
   *   validityDays                         1 = 当日有效；N > 1 仅在券商支持多日有效时使用。
   *   holidays                             休市日历（北京日期 ISO 数组）；不给就只跳过周末。
   *   feeConfig                            传给账本的费用设置 { commRate, waiveMin5, separateSzTransfer }。
   *   candidateShares                      备选股默认买入股数；不给则「现价低于 30 元 300 股，否则一手」，与方案文案一致。
   */
  const DEFAULT_ORDER_OPTIONS = Object.freeze({
    slippageTicks: 2,
    slippageBps: 20,
    stopSlippageTicks: 3,
    stopSlippageBps: 50,
    trailPullbackBps: 50,
    dipTriggerPosition: 0.5,
    dipBuyStates: Object.freeze(["DIP_BUY"]),
    secondTier: true,
    validityDays: 1,
    holidays: null,
    feeConfig: null,
    candidateShares: null
  });

  const NEVER_BUY_STATES = Object.freeze(["VETO_TRAP", "STOP_BREACH", "MID_DOWNTREND", "DIP_WATCH", "BUY_LOCKED", "ROLLOVER_DEFENSE"]);

  let cachedLedger = null;
  function requireLedger() {
    if (root && root.LanShuLedger) return root.LanShuLedger;
    if (cachedLedger) return cachedLedger;
    if (typeof module === "object" && module.exports && typeof require === "function") {
      cachedLedger = require("./ashare_ledger.js");
      return cachedLedger;
    }
    throw new Error("GuanChaoOrderPlanner：需要先加载 assets/ashare_ledger.js（LanShuLedger），板块、涨跌停与费用规则由账本模块提供。");
  }

  function nonNegNumber(value, fallback) {
    const n = Number(value);
    return value !== null && value !== undefined && value !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  function resolveOrderOptions(raw) {
    const o = raw || {};
    const d = DEFAULT_ORDER_OPTIONS;
    const states = Array.isArray(o.dipBuyStates) ? o.dipBuyStates : d.dipBuyStates;
    const validityDays = Math.floor(nonNegNumber(o.validityDays, d.validityDays));
    const candidateShares = Math.floor(nonNegNumber(o.candidateShares, 0));
    return {
      slippageTicks: Math.floor(nonNegNumber(o.slippageTicks, d.slippageTicks)),
      slippageBps: nonNegNumber(o.slippageBps, d.slippageBps),
      stopSlippageTicks: Math.floor(nonNegNumber(o.stopSlippageTicks, d.stopSlippageTicks)),
      stopSlippageBps: nonNegNumber(o.stopSlippageBps, d.stopSlippageBps),
      trailPullbackBps: Math.min(2000, Math.max(1, nonNegNumber(o.trailPullbackBps, d.trailPullbackBps))),
      dipTriggerPosition: Math.min(1, nonNegNumber(o.dipTriggerPosition, d.dipTriggerPosition)),
      dipBuyStates: states.map(String).filter(function (s) { return NEVER_BUY_STATES.indexOf(s) < 0; }),
      secondTier: o.secondTier !== false,
      validityDays: validityDays >= 1 ? validityDays : 1,
      holidays: Array.isArray(o.holidays) ? o.holidays.slice() : null,
      feeConfig: o.feeConfig && typeof o.feeConfig === "object" ? o.feeConfig : null,
      candidateShares: candidateShares > 0 ? candidateShares : null
    };
  }

  function normCode(value) {
    const m = /\d{6}/.exec(String(value === null || value === undefined ? "" : value));
    return m ? m[0] : null;
  }

  function yuanText(cents) {
    return cents === null || cents === undefined || !Number.isFinite(Number(cents)) ? "--" : (Number(cents) / 100).toFixed(2);
  }

  function pctText(bps) {
    return bps === null || bps === undefined || !Number.isFinite(Number(bps)) ? "--" : (Number(bps) / 100).toFixed(2) + "%";
  }

  function toCents(ledger, yuan) {
    if (yuan === null || yuan === undefined || yuan === "") return null;
    const n = Number(yuan);
    if (!Number.isFinite(n) || n <= 0) return null;
    const cents = ledger.yuanToCents(n);
    return cents > 0 ? cents : null;
  }

  function readQuoteCents(ledger, quote, centsKey, yuanKey) {
    if (!quote || typeof quote !== "object") return null;
    const rawCents = quote[centsKey];
    if (rawCents !== null && rawCents !== undefined && Number.isFinite(Number(rawCents)) && Number(rawCents) > 0) {
      return Math.round(Number(rawCents));
    }
    return toCents(ledger, quote[yuanKey]);
  }

  // 让价：跳数与万分比取大，至少 1 跳
  function slippageCents(anchorCents, ticks, bps) {
    const byBps = bps > 0 ? Math.ceil((anchorCents * bps) / 10000) : 0;
    return Math.max(TICK_CENTS, ticks * TICK_CENTS, byBps);
  }

  function indexPlans(plans) {
    const map = {};
    const order = [];
    const list = Array.isArray(plans)
      ? plans
      : (plans && typeof plans === "object" ? Object.keys(plans).map(function (k) { return plans[k]; }) : []);
    list.forEach(function (plan) {
      const code = plan ? normCode(plan.code) : null;
      if (!code || map[code]) return;
      map[code] = plan;
      order.push(code);
    });
    return { map: map, order: order };
  }

  // 持仓口径：传了 holdings 就以它为准（T+1 可卖数最新）；没传则用方案里自带的持仓数字。
  function resolveHoldings(holdings, planIndex) {
    const out = [];
    const seen = {};
    function push(code, name, total, avail, locked, costYuan) {
      if (!code || seen[code] || !(total > 0)) return;
      seen[code] = true;
      out.push({ code: code, name: name, total: total, avail: avail, locked: locked, costYuan: costYuan });
    }
    if (holdings && typeof holdings === "object") {
      const list = Array.isArray(holdings)
        ? holdings
        : Object.keys(holdings).map(function (k) { return Object.assign({ code: k }, holdings[k]); });
      list.forEach(function (h) {
        if (!h) return;
        const code = normCode(h.code);
        const total = Math.max(0, Math.round(Number(h.shares !== undefined ? h.shares : h.totalShares) || 0));
        const lockedRaw = h.lockedBuyShares !== undefined ? h.lockedBuyShares : h.t1LockedShares;
        const lockedGiven = Math.max(0, Math.min(total, Math.round(Number(lockedRaw) || 0)));
        const avail = h.availableShares !== undefined && Number.isFinite(Number(h.availableShares))
          ? Math.max(0, Math.min(total, Math.round(Number(h.availableShares))))
          : total - lockedGiven;
        const plan = code ? planIndex.map[code] : null;
        const cost = Number(h.cost) > 0 ? Number(h.cost) : (plan && Number(plan.costYuan) > 0 ? Number(plan.costYuan) : null);
        push(code, h.name || (plan && plan.name) || code, total, avail, total - avail, cost);
      });
      return out;
    }
    planIndex.order.forEach(function (code) {
      const plan = planIndex.map[code];
      const total = Math.max(0, Math.round(Number(plan.totalShares) || 0));
      if (!plan.hasHolding || total <= 0) return;
      const avail = Math.max(0, Math.min(total, Math.round(Number(plan.availShares) || 0)));
      push(code, plan.name || code, total, avail, total - avail, Number(plan.costYuan) > 0 ? Number(plan.costYuan) : null);
    });
    return out;
  }

  function resolveCandidates(candidates, planIndex, heldSet) {
    const out = [];
    const seen = {};
    function push(code, shares) {
      if (!code || seen[code] || heldSet[code]) return;
      seen[code] = true;
      out.push({ code: code, shares: shares });
    }
    if (Array.isArray(candidates)) {
      candidates.forEach(function (c) {
        if (c && typeof c === "object") {
          const n = Math.floor(Number(c.shares));
          push(normCode(c.code), Number.isFinite(n) && n > 0 ? n : null);
        } else {
          push(normCode(c), null);
        }
      });
      return out;
    }
    planIndex.order.forEach(function (code) {
      push(code, null);
    });
    return out;
  }

  // 卖出股数：不超过可卖；余额不足一手只能一次卖完；主板/创业板按 100 股整数倍；科创板 200 股起、北交所 100 股起。
  function normalizeSellShares(desired, avail, profile) {
    const want = Math.floor(Number(desired) || 0);
    if (avail <= 0 || want <= 0) return 0;
    if (want >= avail) return avail;
    if (avail < profile.oddThreshold) return avail;
    if (profile.buyStep > 1) {
      const lots = Math.floor(want / profile.buyStep) * profile.buyStep;
      return lots > 0 ? lots : Math.min(avail, profile.buyStep);
    }
    return Math.min(avail, Math.max(want, profile.oddThreshold));
  }

  // 买入股数：只向下取整到合法手数；不足最低买入单位就不生成，不替调用方加码。
  function normalizeBuyShares(wanted, profile) {
    const asked = Math.floor(Number(wanted) || 0);
    if (asked <= 0) return { shares: 0, reason: "买入股数无效。" };
    let n = asked;
    if (profile.buyStep > 1) n = Math.floor(n / profile.buyStep) * profile.buyStep;
    if (n < profile.minBuyQty) {
      return { shares: 0, reason: profile.label + " 单笔买入最低 " + profile.minBuyQty + " 股，" + asked + " 股不够一笔。" };
    }
    if (n > profile.maxLimitOrderQty) n = Math.floor(profile.maxLimitOrderQty / profile.buyStep) * profile.buyStep;
    return { shares: n, reason: null, adjusted: n !== asked, asked: asked };
  }

  function cagePctText(profile) {
    return (profile.cageBps / 100) + "%";
  }

  function makeRow(ctx, suffix, kind, side) {
    return {
      id: ctx.code + "-" + suffix,
      code: ctx.code,
      name: ctx.name,
      board: ctx.profile.label,
      vendorCode: ctx.vendorCode,
      kind: kind,
      tier: null,
      side: side,
      status: null,
      triggerCents: null,
      triggerOp: null,
      triggerText: null,
      pullbackBps: null,
      fireFloorCents: null,
      orderCents: null,
      slippageCents: null,
      clampedBy: null,
      cageSafeUpToCents: null,
      shares: null,
      amountCents: null,
      estFeeCents: null,
      validity: null,
      validityDays: null,
      validUntil: null,
      refPriceCents: ctx.refPriceCents,
      refCloseCents: ctx.refCloseCents,
      limitBasis: ctx.limitBasis,
      limitUpCents: ctx.limits ? ctx.limits.upCents : null,
      limitDownCents: ctx.limits ? ctx.limits.downCents : null,
      permission: null,
      budget: null,
      note: "",
      skipReason: null
    };
  }

  function reject(row, status, reason, keepShares) {
    row.status = status;
    row.skipReason = reason;
    row.triggerCents = null;
    row.triggerOp = null;
    row.triggerText = null;
    row.pullbackBps = null;
    row.fireFloorCents = null;
    row.orderCents = null;
    row.slippageCents = null;
    row.clampedBy = null;
    row.cageSafeUpToCents = null;
    row.amountCents = null;
    row.estFeeCents = null;
    row.validity = null;
    row.validityDays = null;
    row.validUntil = null;
    if (!keepShares) row.shares = null;
    row.note = "";
    return row;
  }

  function finalize(ctx, row, notes) {
    const fee = ctx.ledger.calcAshareFeesCents(Object.assign({}, ctx.opts.feeConfig || {}, {
      side: row.side,
      profile: ctx.profile,
      priceCents: row.orderCents,
      shares: row.shares
    }));
    row.amountCents = fee.grossCents;
    row.estFeeCents = fee.totalFeeCents;
    if (fee.hitMin5) notes.push("成交额不足 2 万元，按 5 元保底佣金估算");
    if (ctx.limitBasis === "PLAN_PX") notes.push("未提供昨收，涨跌停按方案现价 " + yuanText(ctx.refCloseCents) + " 元估算，录入前请核对");
    if (ctx.profile.isEtf) notes.push("场内基金最小报价 0.001 元，本表按 0.01 元取整");
    row.status = ORDER_STATUS.READY;
    row.validity = ctx.validity.text;
    row.validityDays = ctx.validity.days;
    row.validUntil = ctx.validity.until;
    row.skipReason = null;
    row.note = notes.join("；") + "。";
    return row;
  }

  // 账本的委托校验做最后一道闸：价格在涨跌停和笼子内、股数合乎整手规则。
  function ledgerVeto(ctx, row, anchorCents, availShares, lockedShares) {
    const check = ctx.ledger.validateOrder({
      side: row.side,
      code: ctx.code,
      name: ctx.name,
      priceCents: row.orderCents,
      shares: row.shares,
      prevCloseCents: ctx.refCloseCents,
      refPriceCents: anchorCents,
      availableShares: availShares,
      lockedBuyShares: lockedShares,
      feeConfig: ctx.opts.feeConfig || undefined
    });
    return check.ok ? null : "未通过账本委托校验：" + check.errors[0];
  }

  // 卖单保护价：锚点价下方让出若干分，再抬回价格笼子下限与跌停价之上。
  function protectSell(ctx, anchorCents, ticks, bps) {
    const offset = slippageCents(anchorCents, ticks, bps);
    let price = anchorCents - offset;
    let clampedBy = null;
    if (ctx.profile.cageBps > 0) {
      const cage = ctx.ledger.calcPriceCageCents(anchorCents, null, ctx.profile);
      if (price < cage.floorCents) {
        price = cage.floorCents;
        clampedBy = "PRICE_CAGE";
      }
    }
    if (price < ctx.limits.downCents) {
      price = ctx.limits.downCents;
      clampedBy = "LIMIT_DOWN";
    }
    if (price < 1) price = 1;
    return { price: price, offset: anchorCents - price, clampedBy: clampedBy };
  }

  function sellClampNote(ctx, row, notes) {
    if (row.clampedBy === "PRICE_CAGE") {
      notes.push("让价超出 " + cagePctText(ctx.profile) + " 价格笼子，委托价已抬到笼子下限 " + yuanText(row.orderCents) + " 元");
    } else if (row.clampedBy === "LIMIT_DOWN") {
      notes.push("委托价已抬到跌停价 " + yuanText(row.orderCents) + " 元，跌停封板时可能卖不出");
    }
  }

  // 固定卖出价在买一价涨到多高之前仍处于价格笼子内（之后再回落触发会被交易所拒单）
  function cageSafeBid(ctx, fromCents, orderCents) {
    if (!(ctx.profile.cageBps > 0)) return null;
    let lo = fromCents;
    let hi = Math.max(fromCents, ctx.limits.upCents);
    const inside = function (bid) {
      return ctx.ledger.calcPriceCageCents(bid, null, ctx.profile).floorCents <= orderCents;
    };
    if (!inside(lo)) return lo;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (inside(mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function lockedNote(st, notes) {
    if (st.locked > 0) notes.push("今日买入 " + st.locked + " 股受 T+1 限制，未计入可卖");
  }

  function noSharesReason(st) {
    return st.locked > 0
      ? "可卖 0 股：今日买入的 " + st.locked + " 股受 T+1 限制，当日不能卖出。"
      : "可卖 0 股，无法挂卖单。";
  }

  // ---------- 破位止损 ----------
  function buildStopRow(ctx, st, hasTakeProfit) {
    const row = makeRow(ctx, "STOP", ORDER_KIND.STOP_LOSS, "SELL");
    const plan = ctx.plan;
    const stopCents = toCents(ctx.ledger, plan.hardStop);
    if (st.avail <= 0) return reject(row, ORDER_STATUS.SKIPPED, noSharesReason(st));
    row.shares = st.avail;
    if (plan.state === "STOP_BREACH") {
      const lead = stopCents !== null && ctx.refPriceCents <= stopCents
        ? "参考价 " + yuanText(ctx.refPriceCents) + " 元已低于止损线 " + yuanText(stopCents) + " 元"
        : "方案状态为硬止损破位（STOP_BREACH），止损线 " + yuanText(stopCents) + " 元";
      return reject(row, ORDER_STATUS.ACT_AT_OPEN, lead + "。不挂条件单：开盘后手动卖出可卖的 " + st.avail + " 股。", true);
    }
    if (stopCents === null) return reject(row, ORDER_STATUS.SKIPPED, "方案缺少有效的止损线（hardStop），无法计算触发价。");
    if (ctx.refPriceCents <= stopCents) {
      return reject(row, ORDER_STATUS.ALREADY_CROSSED,
        "参考价 " + yuanText(ctx.refPriceCents) + " 元已不高于止损触发价 " + yuanText(stopCents) + " 元，条件单一录入就会触发；请按止损纪律手动处理 " + st.avail + " 股。", true);
    }
    const notes = ["止损线 " + yuanText(stopCents) + " 元，卖出全部可卖 " + st.avail + " 股"];
    const reachable = stopCents >= ctx.limits.downCents;
    if (!reachable) {
      if (ctx.validity.days <= 1) {
        return reject(row, ORDER_STATUS.SKIPPED,
          "止损触发价 " + yuanText(stopCents) + " 元低于当日跌停价 " + yuanText(ctx.limits.downCents) + " 元，当日价格到不了这里；若跌停请按纪律手动处理。");
      }
      notes.push("首日跌停价 " + yuanText(ctx.limits.downCents) + " 元高于触发价，首日不会触发");
    }
    const priced = protectSell(ctx, stopCents, ctx.opts.stopSlippageTicks, ctx.opts.stopSlippageBps);
    row.triggerCents = stopCents;
    row.triggerOp = "<=";
    row.triggerText = "最新价 ≤ " + yuanText(stopCents) + " 元";
    row.orderCents = priced.price;
    row.slippageCents = priced.offset;
    row.clampedBy = priced.clampedBy;
    notes.push("委托价比触发价低 " + priced.offset + " 分");
    sellClampNote(ctx, row, notes);
    notes.push("若跳空跌破 " + yuanText(row.orderCents) + " 元，限价单挂在上方不会成交，需人工处理");
    lockedNote(st, notes);
    if (hasTakeProfit) notes.push("止盈单先成交后，本单数量要改为剩余可卖股数");
    if (reachable) {
      const veto = ledgerVeto(ctx, row, stopCents, st.avail, st.locked);
      if (veto) return reject(row, ORDER_STATUS.SKIPPED, veto);
    }
    return finalize(ctx, row, notes);
  }

  // ---------- 回落止盈 ----------
  function buildTakeProfitRow(ctx, st, spec) {
    const row = makeRow(ctx, "TP" + spec.tier, ORDER_KIND.TRAIL_TAKE_PROFIT, "SELL");
    row.tier = spec.tier;
    if (ctx.plan.state === "STOP_BREACH") return reject(row, ORDER_STATUS.SKIPPED, "方案已是破位状态，先按止损处理，不挂止盈单。");
    if (spec.lowCents === null || spec.highCents === null) {
      return reject(row, ORDER_STATUS.SKIPPED, "方案缺少有效的" + spec.bandLabel + "，无法计算止盈触发价。");
    }
    if (st.avail <= 0) return reject(row, ORDER_STATUS.SKIPPED, noSharesReason(st));
    if (!(spec.shares > 0)) return reject(row, ORDER_STATUS.SKIPPED, "方案没有给出减仓股数（trimLots 为 0），不代为决定卖出数量。");
    const trigger = spec.lowCents;
    row.shares = spec.shares;
    if (ctx.refPriceCents >= trigger) {
      return reject(row, ORDER_STATUS.ALREADY_CROSSED,
        "参考价 " + yuanText(ctx.refPriceCents) + " 元已不低于止盈启动价 " + yuanText(trigger) + " 元（" + spec.bandLabel + " " + yuanText(spec.lowCents) + "~" + yuanText(spec.highCents) + " 元），条件单一录入就会进入触发；请手动处理 " + spec.shares + " 股。", true);
    }
    const pullbackBps = ctx.opts.trailPullbackBps;
    const pullbackText = pctText(pullbackBps);
    const notes = [spec.bandLabel + " " + yuanText(spec.lowCents) + "~" + yuanText(spec.highCents) + " 元：涨到 " + yuanText(trigger) + " 元后，从最高价回落 " + pullbackText + " 卖出 " + spec.shares + " 股"];
    const reachable = trigger <= ctx.limits.upCents;
    if (!reachable) {
      if (ctx.validity.days <= 1) {
        return reject(row, ORDER_STATUS.SKIPPED,
          "止盈启动价 " + yuanText(trigger) + " 元高于当日涨停价 " + yuanText(ctx.limits.upCents) + " 元，当日价格到不了这里。");
      }
      notes.push("首日涨停价 " + yuanText(ctx.limits.upCents) + " 元低于启动价，首日不会触发");
    }
    const fireFloor = Math.floor((trigger * (10000 - pullbackBps)) / 10000);
    const priced = protectSell(ctx, fireFloor, ctx.opts.slippageTicks, ctx.opts.slippageBps);
    row.triggerCents = trigger;
    row.triggerOp = ">=";
    row.triggerText = "最新价 ≥ " + yuanText(trigger) + " 元后，自最高价回落 " + pullbackText;
    row.pullbackBps = pullbackBps;
    row.fireFloorCents = fireFloor;
    row.orderCents = priced.price;
    row.slippageCents = priced.offset;
    row.clampedBy = priced.clampedBy;
    notes.push("委托价 " + yuanText(row.orderCents) + " 元是最低可接受价（启动价回落 " + pullbackText + " 后再让 " + priced.offset + " 分）");
    sellClampNote(ctx, row, notes);
    if (reachable) {
      const safeBid = cageSafeBid(ctx, fireFloor, row.orderCents);
      row.cageSafeUpToCents = safeBid;
      if (safeBid !== null && safeBid < ctx.limits.upCents) {
        notes.push("买一价高过 " + yuanText(safeBid) + " 元之后才回落触发时，这个固定价会低于 " + cagePctText(ctx.profile) + " 价格笼子下限而被拒单；券商支持时改选买一价或最新价委托");
      }
    }
    const costCents = toCents(ctx.ledger, st.costYuan);
    if (costCents !== null && row.orderCents < costCents) {
      notes.push("委托价低于持仓成本 " + yuanText(costCents) + " 元，这一笔属于降险减仓");
    }
    lockedNote(st, notes);
    if (reachable) {
      const veto = ledgerVeto(ctx, row, fireFloor, st.avail, st.locked);
      if (veto) return reject(row, ORDER_STATUS.SKIPPED, veto);
    }
    return finalize(ctx, row, notes);
  }

  // ---------- 低吸埋伏 ----------
  function dipStateReason(state, dipBuyStates) {
    if (state === "VETO_TRAP") return "方案为否决状态（VETO_TRAP：监管、高乖离或基本面风险），不生成买入单。";
    if (state === "ROLLOVER_DEFENSE") return "冲高回落退守状态：未收阳前严禁补仓，不生成低吸单。";
    if (state === "MID_DOWNTREND") return "中期空头，不生成低吸单。";
    if (state === "BUY_LOCKED") return "禁买锁生效，不生成低吸单。";
    if (state === "STOP_BREACH") return "方案为破位状态，不抄底，不生成低吸单。";
    if (dipBuyStates.indexOf(state) >= 0) return null;
    if (state === "UPPER_TRIM") return "现价已在波段上沿，不追高；等回到低吸带后再生成。";
    if (state === "CHANNEL_HOLD") return "方案状态为通道中轨（CHANNEL_HOLD），不是低吸窗口；本表只对 DIP_BUY 状态生成埋伏单。";
    if (state === "CHANNEL_HOLD_WARN") return "回踩支撑但基本面承压，方案已降级观察，不生成低吸单。";
    if (state === "DIP_WATCH") return "回踩还没确认（缩量阳线 / 大盘 / 趋势至少缺一项），方案为回踩观察，不生成低吸单。";
    return "方案状态 " + String(state || "--") + " 不在可低吸状态内，不生成低吸单。";
  }

  function hookVetoed(res) {
    return res === false || Boolean(res && typeof res === "object" && (res.approved === false || res.permitted === false || res.ok === false));
  }

  function hookApproved(res) {
    return res === true || Boolean(res && typeof res === "object" && (res.approved === true || res.permitted === true || res.ok === true));
  }

  function hookNote(res) {
    return res && typeof res === "object" && typeof res.note === "string" && res.note.trim() ? res.note.trim() : null;
  }

  function buildDipRow(ctx, wantedShares, explicitShares, isAdd) {
    const row = makeRow(ctx, "DIP", ORDER_KIND.DIP_BUY, "BUY");
    const plan = ctx.plan;
    const opts = ctx.opts;
    // 内核的当日禁买锁（炸板 / 封板）优先于一切：原因直接用内核给的那句
    const stateReason = plan.state === "BUY_LOCKED" || plan.buyLock ? "当日禁买锁：" + String((plan.buyLock && plan.buyLock.reason) || "涨停炸板或封板中，不生成买入单。") : dipStateReason(plan.state, opts.dipBuyStates);
    if (stateReason) return reject(row, ORDER_STATUS.SKIPPED, stateReason);

    const low = toCents(ctx.ledger, plan.buyLow);
    const high = toCents(ctx.ledger, plan.buyHigh);
    const stopCents = toCents(ctx.ledger, plan.hardStop);
    if (low === null || high === null || low > high) {
      return reject(row, ORDER_STATUS.SKIPPED, "方案缺少有效的低吸带（buyLow / buyHigh），无法计算触发价。");
    }
    if (stopCents === null) {
      return reject(row, ORDER_STATUS.SKIPPED, "方案缺少有效的止损线（hardStop），买入后没有退出依据，不生成低吸单。");
    }
    const ref = ctx.refPriceCents;
    // 触发价必须低于参考价（否则一录入就成交），且高于止损线（否则买入即破位）
    const usable = function (t) {
      return t < ref && t > stopCents;
    };
    const preferred = low + Math.round((high - low) * opts.dipTriggerPosition);
    let trigger = null;
    let steppedDown = false;
    if (usable(preferred)) {
      trigger = preferred;
    } else if (usable(low)) {
      trigger = low;
      steppedDown = true;
    }
    if (trigger === null) {
      if (ref <= low) {
        return reject(row, ORDER_STATUS.ALREADY_CROSSED,
          "参考价 " + yuanText(ref) + " 元已不高于低吸带下沿 " + yuanText(low) + " 元，条件单一录入就会触发；这个位置贴近止损线 " + yuanText(stopCents) + " 元，请盘中确认企稳后再手动决定。");
      }
      return reject(row, ORDER_STATUS.SKIPPED,
        "低吸带 " + yuanText(low) + "~" + yuanText(high) + " 元内找不到既低于参考价 " + yuanText(ref) + " 元、又高于止损线 " + yuanText(stopCents) + " 元的触发价。");
    }
    const notes = [(isAdd ? "持仓加仓：" : "") + "低吸带 " + yuanText(low) + "~" + yuanText(high) + " 元，买入后止损线 " + yuanText(stopCents) + " 元"];
    if (steppedDown) {
      notes.push("参考价 " + yuanText(ref) + " 元已不高于带内默认触发价 " + yuanText(preferred) + " 元，触发价改用下沿 " + yuanText(low) + " 元");
    }
    const reachable = trigger >= ctx.limits.downCents;
    if (!reachable) {
      if (ctx.validity.days <= 1) {
        return reject(row, ORDER_STATUS.SKIPPED,
          "低吸触发价 " + yuanText(trigger) + " 元低于当日跌停价 " + yuanText(ctx.limits.downCents) + " 元，当日价格到不了这里。");
      }
      notes.push("首日跌停价 " + yuanText(ctx.limits.downCents) + " 元高于触发价，首日不会触发");
    }

    const sized = normalizeBuyShares(wantedShares, ctx.profile);
    if (!(sized.shares > 0)) return reject(row, ORDER_STATUS.SKIPPED, sized.reason);
    let shares = sized.shares;
    if (sized.adjusted && explicitShares) notes.push("股数按整手规则由 " + sized.asked + " 股取整为 " + shares + " 股");

    // 委托价：触发价上方让出若干分，但不高于低吸带上沿、价格笼子上限和涨停价。
    const offset = slippageCents(trigger, opts.slippageTicks, opts.slippageBps);
    let price = trigger + offset;
    let clampedBy = null;
    if (price > high) {
      price = high;
      clampedBy = "BUY_BAND";
    }
    if (ctx.profile.cageBps > 0) {
      const cage = ctx.ledger.calcPriceCageCents(trigger, null, ctx.profile);
      if (price > cage.ceilCents) {
        price = cage.ceilCents;
        clampedBy = "PRICE_CAGE";
      }
    }
    if (reachable && price > ctx.limits.upCents) {
      price = ctx.limits.upCents;
      clampedBy = "LIMIT_UP";
    }
    if (price <= trigger) {
      return reject(row, ORDER_STATUS.SKIPPED,
        "触发价 " + yuanText(trigger) + " 元上方没有让价空间（上限 " + yuanText(price) + " 元），买单大概率挂不上，不生成。");
    }

    // 交易权限：没有钩子就标记为未校验，不替账户风控做主。
    let permission = "unchecked";
    if (typeof ctx.permissionCheck === "function") {
      let res;
      try {
        res = ctx.permissionCheck(ctx.code);
      } catch (err) {
        row.permission = "denied";
        return reject(row, ORDER_STATUS.BLOCKED, "交易权限校验出错（" + String(err && err.message ? err.message : err) + "），按未通过处理，不生成买入单。");
      }
      if (hookVetoed(res)) {
        row.permission = "denied";
        return reject(row, ORDER_STATUS.BLOCKED, "交易权限未通过：" + (hookNote(res) || "账户风控未放行该代码") + "。");
      }
      if (hookApproved(res)) {
        permission = "permitted";
        if (hookNote(res)) notes.push("权限：" + hookNote(res));
      }
    }
    row.permission = permission;

    // 仓位预算：钩子可以否决，也可以把股数改小（或改成它核定的股数）。
    let budget = "unchecked";
    if (typeof ctx.budgetCheck === "function") {
      const draftFee = ctx.ledger.calcAshareFeesCents(Object.assign({}, opts.feeConfig || {}, { side: "BUY", profile: ctx.profile, priceCents: price, shares: shares }));
      let res;
      try {
        res = ctx.budgetCheck({
          code: ctx.code,
          name: ctx.name,
          kind: ORDER_KIND.DIP_BUY,
          side: "BUY",
          isAdd: Boolean(isAdd),
          triggerCents: trigger,
          orderCents: price,
          shares: shares,
          amountCents: draftFee.grossCents,
          estFeeCents: draftFee.totalFeeCents,
          stopCents: stopCents,
          tradingDate: ctx.tradingDate
        });
      } catch (err) {
        row.budget = "vetoed";
        return reject(row, ORDER_STATUS.BLOCKED, "仓位预算校验出错（" + String(err && err.message ? err.message : err) + "），按未通过处理，不生成买入单。");
      }
      if (hookVetoed(res)) {
        row.budget = "vetoed";
        return reject(row, ORDER_STATUS.BLOCKED, "仓位预算未通过：" + (hookNote(res) || "账户风控否决该笔买入") + "。");
      }
      let granted = shares;
      if (res && typeof res === "object") {
        if (Number.isFinite(Number(res.shares)) && res.shares !== null) granted = Math.floor(Number(res.shares));
        if (Number.isFinite(Number(res.maxShares)) && res.maxShares !== null) granted = Math.min(granted, Math.floor(Number(res.maxShares)));
      }
      if (granted !== shares) {
        const resized = normalizeBuyShares(granted, ctx.profile);
        if (!(resized.shares > 0)) {
          row.budget = "vetoed";
          return reject(row, ORDER_STATUS.BLOCKED, "仓位预算核定 " + Math.max(0, granted) + " 股，不够一笔合法委托（" + ctx.profile.label + " 最低 " + ctx.profile.minBuyQty + " 股），不生成买入单。");
        }
        notes.push("仓位预算把股数由 " + shares + " 股调整为 " + resized.shares + " 股");
        shares = resized.shares;
        budget = "resized";
      } else if (hookApproved(res)) {
        budget = "approved";
      }
      if (budget !== "unchecked" && hookNote(res)) notes.push("预算：" + hookNote(res));
    }
    row.budget = budget;
    if (permission === "unchecked") notes.push("交易权限未校验");
    if (budget === "unchecked") notes.push("仓位预算未校验");

    row.triggerCents = trigger;
    row.triggerOp = "<=";
    row.triggerText = "最新价 ≤ " + yuanText(trigger) + " 元";
    row.orderCents = price;
    row.slippageCents = price - trigger;
    row.clampedBy = clampedBy;
    row.shares = shares;
    notes.push("委托价比触发价高 " + (price - trigger) + " 分");
    if (clampedBy === "BUY_BAND") notes.push("委托价不超过低吸带上沿 " + yuanText(high) + " 元");
    else if (clampedBy === "PRICE_CAGE") notes.push("让价超出 " + cagePctText(ctx.profile) + " 价格笼子，委托价已压到笼子上限 " + yuanText(price) + " 元");
    else if (clampedBy === "LIMIT_UP") notes.push("委托价已压到涨停价 " + yuanText(price) + " 元");
    notes.push("条件单只按价格触发，无法确认是否缩量企稳");
    if (reachable) {
      const veto = ledgerVeto(ctx, row, trigger, 0, 0);
      if (veto) return reject(row, ORDER_STATUS.SKIPPED, veto);
    }
    return finalize(ctx, row, notes);
  }

  function defaultBuyShares(ctx) {
    if (ctx.opts.candidateShares) return ctx.opts.candidateShares;
    const pxCents = toCents(ctx.ledger, ctx.plan.px);
    const basis = pxCents !== null ? pxCents : ctx.refPriceCents;
    return Math.max(ctx.profile.minBuyQty, basis < 3000 ? 300 : ctx.profile.minBuyQty);
  }

  function buildCodeContext(env, code, plan, fallbackName) {
    const ledger = env.ledger;
    const name = String((plan && plan.name) || fallbackName || code);
    const profile = ledger.getBoardProfile(code, name);
    const quote = env.quotes[code];
    const planPx = plan ? toCents(ledger, plan.px) : null;
    const quoteClose = readQuoteCents(ledger, quote, "prevCloseCents", "prevClose");
    const quoteLast = readQuoteCents(ledger, quote, "lastCents", "last");
    const refCloseCents = quoteClose !== null ? quoteClose : planPx;
    const refPriceCents = quoteLast !== null ? quoteLast : (planPx !== null ? planPx : quoteClose);
    let vendorCode = null;
    try {
      vendorCode = toVendorCode(code);
    } catch (err) {
      vendorCode = null;
    }
    return {
      ledger: ledger,
      opts: env.opts,
      validity: env.validity,
      tradingDate: env.tradingDate,
      permissionCheck: env.permissionCheck,
      budgetCheck: env.budgetCheck,
      code: code,
      name: name,
      plan: plan,
      profile: profile,
      vendorCode: vendorCode,
      refCloseCents: refCloseCents,
      refPriceCents: refPriceCents,
      limitBasis: refCloseCents === null ? null : (quoteClose !== null ? "QUOTE" : "PLAN_PX"),
      limits: refCloseCents !== null ? ledger.calcPriceLimitsCents(refCloseCents, profile) : null
    };
  }

  const NO_REFERENCE_REASON = "缺少参考价：既没有传入行情（quotes），方案里也没有有效现价，无法计算涨跌停和触发价。";

  function buildHoldingRows(env, st) {
    const plan = env.planIndex.map[st.code] || null;
    const ctx = buildCodeContext(env, st.code, plan, st.name);
    if (!plan) {
      const row = makeRow(ctx, "PLAN", null, null);
      return [reject(row, ORDER_STATUS.SKIPPED, "没有找到 " + st.code + " 的波段方案，无法计算触发价；请先生成方案。")];
    }
    const kinds = [["STOP", ORDER_KIND.STOP_LOSS, "SELL"], ["TP1", ORDER_KIND.TRAIL_TAKE_PROFIT, "SELL"], ["DIP", ORDER_KIND.DIP_BUY, "BUY"]];
    if (ctx.refPriceCents === null || ctx.limits === null) {
      return kinds.map(function (k) {
        return reject(makeRow(ctx, k[0], k[1], k[2]), ORDER_STATUS.SKIPPED, NO_REFERENCE_REASON);
      });
    }
    const ledger = env.ledger;
    const rollover = plan.state === "ROLLOVER_DEFENSE";
    const trimLots = Math.max(0, Math.floor(Number(plan.trimLots) || 0));
    const firstBand = rollover
      ? { low: plan.reboundTrimLow, high: plan.reboundTrimHigh, label: "弱反抽减仓带" }
      : { low: plan.t1TrimLow, high: plan.t1TrimHigh, label: "第一压力带" };
    const tp1Shares = normalizeSellShares(trimLots, st.avail, ctx.profile);
    const tp1 = buildTakeProfitRow(ctx, st, {
      tier: 1,
      bandLabel: firstBand.label,
      lowCents: toCents(ledger, firstBand.low),
      highCents: toCents(ledger, firstBand.high),
      shares: tp1Shares
    });

    // 第二档：沿用方案里的条件——大箱体上沿比第一压力带高出 0.15 元以上，且卖完第一档还剩至少 200 股。
    let tp2 = null;
    const t1High = toCents(ledger, plan.t1TrimHigh);
    const boxLow = toCents(ledger, plan.trimLow);
    const boxHigh = toCents(ledger, plan.trimHigh);
    const leftAfterFirst = st.avail - tp1Shares;
    if (env.opts.secondTier && !rollover && plan.state !== "STOP_BREACH" && tp1Shares > 0 && leftAfterFirst > 0 &&
        t1High !== null && boxLow !== null && boxHigh !== null && boxLow > t1High + 15 && st.total - tp1Shares >= 200) {
      tp2 = buildTakeProfitRow(ctx, st, {
        tier: 2,
        bandLabel: "大箱体上沿",
        lowCents: boxLow,
        highCents: boxHigh,
        shares: normalizeSellShares(trimLots, leftAfterFirst, ctx.profile)
      });
    }
    const hasTakeProfit = tp1.status === ORDER_STATUS.READY || Boolean(tp2 && tp2.status === ORDER_STATUS.READY);
    const stop = buildStopRow(ctx, st, hasTakeProfit);
    const addLots = Math.floor(Number(plan.addLots) || 0);
    const dip = buildDipRow(ctx, addLots > 0 ? addLots : defaultBuyShares(ctx), addLots > 0, true);
    const rows = [stop, tp1];
    if (tp2) rows.push(tp2);
    rows.push(dip);
    return rows;
  }

  function buildCandidateRow(env, cand) {
    const plan = env.planIndex.map[cand.code] || null;
    const ctx = buildCodeContext(env, cand.code, plan, cand.code);
    const row = makeRow(ctx, "DIP", ORDER_KIND.DIP_BUY, "BUY");
    if (!plan) return reject(row, ORDER_STATUS.SKIPPED, "没有找到 " + cand.code + " 的波段方案，无法判断是否可低吸。");
    if (ctx.refPriceCents === null || ctx.limits === null) return reject(row, ORDER_STATUS.SKIPPED, NO_REFERENCE_REASON);
    const explicit = cand.shares !== null;
    return buildDipRow(ctx, explicit ? cand.shares : defaultBuyShares(ctx), explicit, false);
  }

  function resolveValidity(tradingDay, opts, holidaySet) {
    const days = opts.validityDays;
    if (days <= 1) {
      return { days: 1, text: "当日有效", until: tradingDay ? tradingDay.date : null };
    }
    const until = tradingDay ? addTradingDays(tradingDay.date, days, holidaySet) : null;
    return { days: days, text: days + " 个交易日有效" + (until ? "（至 " + until + "）" : ""), until: until };
  }

  /*
   * 生成《次日后半场券商条件单参数表》。
   *
   * input:
   *   plans        computeUnifiedSwingPlan 的结果，数组或 { code: plan }。
   *   holdings     持仓记录（数组或 { code: holding }），字段 shares / availableShares / lockedBuyShares / cost。
   *                不传时用方案自带的 totalShares / availShares。SELL 行一律不超过可卖股数（T+1：今日买入不可卖）。
   *   candidates   备选股：代码字符串，或 { code, shares } 对象；不传 = 所有未持仓的方案。
   *   quotes       { code: { prevCloseCents | prevClose, lastCents | last } }
   *                prevClose = tradingDate 当天涨跌停的基准收盘价；last = 生成参数表时的参考价（判断触发价是否已被越过）。
   *                缺 prevClose 时用方案现价估算并在行内标记 limitBasis = "PLAN_PX"。
   *   tradingDate  条件单生效的北京交易日 "YYYY-MM-DD"。
   *   options      见 DEFAULT_ORDER_OPTIONS。
   *   permissionCheck(code) → { permitted, note }      只用于买入行。
   *   budgetCheck(order)    → { approved, shares, note } 只用于买入行；可否决或改股数。
   *                两个钩子也可以放在 options 里；没给就标记 unchecked，不视为放行。
   *
   * 返回 sheet.rows：每行含 code / name / kind / side / status / triggerCents / triggerOp / triggerText /
   * orderCents / shares / validity / estFeeCents / note / skipReason 等；没有生成的行 status 不是 READY，原因写在 skipReason。
   */
  function buildConditionalOrders(input) {
    const args = input || {};
    const ledger = requireLedger();
    const opts = resolveOrderOptions(args.options);
    const holidaySet = normalizeHolidays(opts.holidays);

    let tradingDay = null;
    if (args.tradingDate !== undefined && args.tradingDate !== null && args.tradingDate !== "") {
      tradingDay = describeTradingDate(String(args.tradingDate), holidaySet);
      if (!tradingDay) throw new TypeError("buildConditionalOrders：tradingDate 需为 YYYY-MM-DD 格式的有效日期。");
    }
    const validity = resolveValidity(tradingDay, opts, holidaySet);
    const rawOptions = args.options || {};
    const planIndex = indexPlans(args.plans);
    const env = {
      ledger: ledger,
      opts: opts,
      validity: validity,
      tradingDate: tradingDay ? tradingDay.date : null,
      quotes: args.quotes && typeof args.quotes === "object" ? args.quotes : {},
      planIndex: planIndex,
      permissionCheck: typeof args.permissionCheck === "function" ? args.permissionCheck : (typeof rawOptions.permissionCheck === "function" ? rawOptions.permissionCheck : null),
      budgetCheck: typeof args.budgetCheck === "function" ? args.budgetCheck : (typeof rawOptions.budgetCheck === "function" ? rawOptions.budgetCheck : null)
    };

    const holdingList = resolveHoldings(args.holdings, planIndex);
    const heldSet = {};
    holdingList.forEach(function (h) { heldSet[h.code] = true; });
    const candidateList = resolveCandidates(args.candidates, planIndex, heldSet);

    let rows = [];
    holdingList.forEach(function (st) {
      rows = rows.concat(buildHoldingRows(env, st));
    });
    candidateList.forEach(function (cand) {
      rows.push(buildCandidateRow(env, cand));
    });

    const count = function (status) {
      return rows.filter(function (r) { return r.status === status; }).length;
    };
    const ready = rows.filter(function (r) { return r.status === ORDER_STATUS.READY; });

    const notes = ["本表只列参数，需本人在券商 App 逐条核对后录入；观潮不连接券商、不下单。"];
    if (!tradingDay) {
      notes.push("未提供交易日期，有效期只按天数描述。");
    } else if (tradingDay.isWeekend) {
      notes.push("交易日 " + tradingDay.date + " 是" + tradingDay.weekdayLabel + "，不是交易日；请改用下一个交易日重新生成。");
    } else if (tradingDay.isHoliday === true) {
      notes.push("交易日 " + tradingDay.date + " 在休市日历内，不是交易日；请改用下一个交易日重新生成。");
    }
    if (!holidaySet) notes.push("休市日历未提供：只按周末判断交易日，节假日请自行核对。");
    if (validity.days > 1) {
      notes.push("有效期 " + validity.days + " 个交易日：涨跌停和价格笼子只按首日昨收计算，次日起请按新的昨收复核；券商不支持多日有效时改为当日有效并每日重挂。");
    }
    const planPxCodes = [];
    ready.forEach(function (r) {
      if (r.limitBasis === "PLAN_PX" && planPxCodes.indexOf(r.code) < 0) planPxCodes.push(r.code);
    });
    if (planPxCodes.length) {
      notes.push("以下代码未提供昨收，涨跌停按方案现价估算，录入前请核对：" + planPxCodes.join("、") + "。");
    }
    const stopCodes = {};
    ready.forEach(function (r) { if (r.kind === ORDER_KIND.STOP_LOSS) stopCodes[r.code] = true; });
    if (ready.some(function (r) { return r.kind === ORDER_KIND.TRAIL_TAKE_PROFIT && stopCodes[r.code]; })) {
      notes.push("同一只股票的止盈单成交后，止损单数量会大于剩余可卖股数，部分券商会拒单；请确认券商是否按可用数量委托，或改用止盈止损联动单。");
    }

    return {
      version: VERSION,
      title: SHEET_TITLE,
      tradingDate: tradingDay ? tradingDay.date : null,
      tradingDay: tradingDay,
      validity: validity,
      options: opts,
      rows: rows,
      summary: {
        total: rows.length,
        ready: ready.length,
        readySell: ready.filter(function (r) { return r.side === "SELL"; }).length,
        readyBuy: ready.filter(function (r) { return r.side === "BUY"; }).length,
        skipped: count(ORDER_STATUS.SKIPPED),
        alreadyCrossed: count(ORDER_STATUS.ALREADY_CROSSED),
        actAtOpen: count(ORDER_STATUS.ACT_AT_OPEN),
        blocked: count(ORDER_STATUS.BLOCKED)
      },
      notes: notes
    };
  }

  // ---------- 展示与导出 ----------

  const TABLE_COLUMNS = Object.freeze([
    { key: "tradingDate", label: "交易日" },
    { key: "code", label: "代码" },
    { key: "name", label: "名称" },
    { key: "kind", label: "条件单类型" },
    { key: "side", label: "方向" },
    { key: "trigger", label: "触发条件" },
    { key: "triggerPrice", label: "触发价(元)" },
    { key: "pullback", label: "回落幅度" },
    { key: "orderPrice", label: "委托价(元)" },
    { key: "shares", label: "委托股数" },
    { key: "validity", label: "有效期" },
    { key: "estFee", label: "预估费用(元)" },
    { key: "status", label: "状态" },
    { key: "note", label: "备注" },
    { key: "skipReason", label: "未生成原因" }
  ]);

  function dash(value) {
    if (value === null || value === undefined) return "--";
    const s = String(value);
    return s.length ? s : "--";
  }

  // 展示行：全部是字符串，未知一律 "--"
  function toTableRows(sheet) {
    const rows = sheet && Array.isArray(sheet.rows) ? sheet.rows : [];
    const tradingDate = dash(sheet && sheet.tradingDate);
    return rows.map(function (r) {
      return {
        tradingDate: tradingDate,
        code: dash(r.code),
        name: dash(r.name),
        kind: dash(r.kind),
        side: r.side === "SELL" ? "卖出" : (r.side === "BUY" ? "买入" : "--"),
        trigger: dash(r.triggerText),
        triggerPrice: yuanText(r.triggerCents),
        pullback: pctText(r.pullbackBps),
        orderPrice: yuanText(r.orderCents),
        shares: dash(r.shares),
        validity: dash(r.validity),
        estFee: yuanText(r.estFeeCents),
        status: dash(STATUS_LABELS[r.status]),
        note: dash(r.note),
        skipReason: dash(r.skipReason)
      };
    });
  }

  // RFC 4180：含逗号、引号、回车或换行的字段加引号，引号写两遍
  function csvCell(value) {
    const s = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function csvJoin(records) {
    return records.map(function (rec) { return rec.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  /*
   * 参数表 CSV：UTF-8 带 BOM（中文 Windows 的 Excel 才能正确识别编码），CRLF 换行。
   * 代码列带交易所后缀（如 .SZ），避免 Excel 把代码当数字吞掉前导零。
   */
  function toCsv(sheet) {
    const display = toTableRows(sheet);
    const source = sheet && Array.isArray(sheet.rows) ? sheet.rows : [];
    const records = [TABLE_COLUMNS.map(function (c) { return c.label; })];
    display.forEach(function (row, i) {
      records.push(TABLE_COLUMNS.map(function (c) {
        if (c.key === "code" && source[i] && source[i].vendorCode) return source[i].vendorCode;
        return row[c.key];
      }));
    });
    return "﻿" + csvJoin(records);
  }

  // ====================================================================
  // 三、QMT / Ptrade 只读信号清单（GC-22）
  // ====================================================================

  const COMPLIANCE_NOTICE = "本文件是只读的参考信号清单，仅供账户持有人本人在券商官方的迅投 QMT 或恒生 Ptrade 客户端内，由本地策略脚本读取。观潮不下单、不登录券商账户、不保存交易密码，也不使用抓包或任何第三方下单接口；是否委托、委托多少，由本人在券商客户端内自行决定并承担结果。";

  const SIGNAL_SCHEMA = "guanchao.signal-manifest";
  const SIGNAL_SCHEMA_VERSION = "1.0.0";
  const SIGNAL_PODS = Object.freeze(["SWING", "VALUE_CRISIS"]);

  // 方案状态 → 信号类型（给脚本用的稳定枚举）
  const STATE_TO_SIGNAL = Object.freeze({
    DIP_BUY: "DIP_BUY",
    CHANNEL_HOLD: "HOLD",
    CHANNEL_HOLD_WARN: "WATCH",
    DIP_WATCH: "WATCH",
    UPPER_TRIM: "TRIM",
    ROLLOVER_DEFENSE: "DEFEND",
    STOP_BREACH: "EXIT",
    MID_DOWNTREND: "AVOID",
    BUY_LOCKED: "AVOID",
    VETO_TRAP: "AVOID"
  });

  // ---------- SHA-256（FIPS 180-4），纯 JS、同步 ----------

  const SHA256_INIT = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  // 字符串 → UTF-8 字节数组；落单的代理项按 U+FFFD 编码（与 TextEncoder 一致）
  function utf8Encode(str) {
    const s = String(str);
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let cp = s.charCodeAt(i);
      if (cp >= 0xd800 && cp <= 0xdbff) {
        const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
        if (next >= 0xdc00 && next <= 0xdfff) {
          cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
          i++;
        } else {
          cp = 0xfffd;
        }
      } else if (cp >= 0xdc00 && cp <= 0xdfff) {
        cp = 0xfffd;
      }
      if (cp < 0x80) {
        out.push(cp);
      } else if (cp < 0x800) {
        out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
      } else if (cp < 0x10000) {
        out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      }
    }
    return out;
  }

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  // 输入：字符串（按 UTF-8 编码）或字节数组 / Uint8Array。输出：64 位小写十六进制。
  function sha256Hex(input) {
    const bytes = typeof input === "string" ? utf8Encode(input) : input;
    if (!bytes || typeof bytes.length !== "number") {
      throw new TypeError("sha256Hex：输入必须是字符串或字节数组。");
    }
    const len = bytes.length;
    const total = (((len + 8) >> 6) + 1) << 6;
    const msg = new Uint8Array(total);
    for (let i = 0; i < len; i++) msg[i] = bytes[i] & 0xff;
    msg[len] = 0x80;
    const bitsHigh = Math.floor(len / 0x20000000);
    const bitsLow = (len << 3) >>> 0;
    msg[total - 8] = (bitsHigh >>> 24) & 0xff;
    msg[total - 7] = (bitsHigh >>> 16) & 0xff;
    msg[total - 6] = (bitsHigh >>> 8) & 0xff;
    msg[total - 5] = bitsHigh & 0xff;
    msg[total - 4] = (bitsLow >>> 24) & 0xff;
    msg[total - 3] = (bitsLow >>> 16) & 0xff;
    msg[total - 2] = (bitsLow >>> 8) & 0xff;
    msg[total - 1] = bitsLow & 0xff;

    const h = SHA256_INIT.slice();
    const w = new Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) {
        const j = off + i * 4;
        w[i] = ((msg[j] << 24) | (msg[j + 1] << 16) | (msg[j + 2] << 8) | msg[j + 3]) | 0;
      }
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15];
        const y = w[i - 2];
        const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
        const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = h[0];
      let b = h[1];
      let c = h[2];
      let d = h[3];
      let e = h[4];
      let f = h[5];
      let g = h[6];
      let hh = h[7];
      for (let i = 0; i < 64; i++) {
        const big1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (hh + big1 + ch + SHA256_K[i] + w[i]) | 0;
        const big0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (big0 + maj) | 0;
        hh = g;
        g = f;
        f = e;
        e = (d + t1) | 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0;
      h[1] = (h[1] + b) | 0;
      h[2] = (h[2] + c) | 0;
      h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0;
      h[5] = (h[5] + f) | 0;
      h[6] = (h[6] + g) | 0;
      h[7] = (h[7] + hh) | 0;
    }
    let hex = "";
    for (let i = 0; i < 8; i++) {
      hex += ("00000000" + (h[i] >>> 0).toString(16)).slice(-8);
    }
    return hex;
  }

  /*
   * 规范化 JSON：对象键按字典序、无空白、数组保持原顺序；undefined 与函数成员丢弃（数组里记为 null），
   * NaN / Infinity 直接报错。同一份内容无论键的书写顺序如何，得到的字符串都一样。
   */
  function canonicalJson(value) {
    return canonicalize(value, []);
  }

  function canonicalize(value, ancestors) {
    if (value === null) return "null";
    const type = typeof value;
    if (type === "string") return JSON.stringify(value);
    if (type === "boolean") return value ? "true" : "false";
    if (type === "number") {
      if (!Number.isFinite(value)) throw new TypeError("canonicalJson：不接受 NaN 或 Infinity。");
      return JSON.stringify(value);
    }
    if (type !== "object") throw new TypeError("canonicalJson：不支持的类型 " + type + "。");
    if (ancestors.indexOf(value) >= 0) throw new TypeError("canonicalJson：对象存在循环引用。");
    const chain = ancestors.concat([value]);
    if (Array.isArray(value)) {
      return "[" + value.map(function (item) {
        return item === undefined || typeof item === "function" ? "null" : canonicalize(item, chain);
      }).join(",") + "]";
    }
    const parts = [];
    Object.keys(value).sort().forEach(function (key) {
      const item = value[key];
      if (item === undefined || typeof item === "function") return;
      parts.push(JSON.stringify(key) + ":" + canonicalize(item, chain));
    });
    return "{" + parts.join(",") + "}";
  }

  // ---------- 证券代码 → 交易所后缀 ----------

  const VENDOR_SUFFIX = Object.freeze({
    QMT: Object.freeze({ SH: "SH", SZ: "SZ", BJ: "BJ" }),
    PTRADE: Object.freeze({ SH: "SS", SZ: "SZ", BJ: "BJ" })
  });

  // 只有 6 位数字、没有前缀时按号段判断；判断不了就报错，不猜。
  function deriveExchange(symbol) {
    if (/^(920|43|83|87|88)/.test(symbol)) return "BJ";
    if (/^[569]/.test(symbol)) return "SH";
    if (/^[0123]/.test(symbol)) return "SZ";
    throw new RangeError("toVendorCode：无法从代码 " + symbol + " 判断交易所，请带 sh / sz / bj 前缀。");
  }

  /*
   * 解析证券代码。接受：
   *   sh600519 / SZ000001 / bj920001 / sh.600519   显式前缀，优先级最高（指数必须这样传，例如 sh000001 是上证指数）
   *   600519.SH / 600519.SS / 000001.SZ / 920001.BJ   已带后缀
   *   600519                                        纯 6 位数字按股票号段判断（000001 = 平安银行，深圳）
   */
  function parseSymbol(input) {
    let text = input;
    if (typeof text === "number" && Number.isInteger(text)) text = String(text);
    if (typeof text !== "string") throw new TypeError("toVendorCode：代码必须是字符串。");
    const s = text.trim().toUpperCase();
    let m = /^(SH|SZ|BJ)\.?(\d{6})$/.exec(s);
    if (m) return { symbol: m[2], exchange: m[1] };
    m = /^(\d{6})\.(SH|SS|SZ|BJ)$/.exec(s);
    if (m) return { symbol: m[1], exchange: m[2] === "SS" ? "SH" : m[2] };
    m = /^(\d{6})$/.exec(s);
    if (m) return { symbol: m[1], exchange: deriveExchange(m[1]) };
    throw new RangeError("toVendorCode：无法识别的证券代码 " + JSON.stringify(text) + "。");
  }

  // style："QMT"（默认，.SH/.SZ/.BJ）或 "PTRADE"（.SS/.SZ/.BJ）
  function toVendorCode(input, style) {
    const suffixes = VENDOR_SUFFIX[style === undefined ? "QMT" : String(style).toUpperCase()];
    if (!suffixes) throw new RangeError("toVendorCode：未知的代码风格 " + String(style) + "。");
    const parsed = parseSymbol(input);
    return parsed.symbol + "." + suffixes[parsed.exchange];
  }

  // ---------- 方案 → 信号 ----------

  /*
   * 把一份波段方案压成一条只读信号。opts：{ pod, targetPositionCapPct, note }。
   * 仓位上限由账户风控给；没给就是 null。否决（AVOID）与离场（EXIT）的仓位上限固定为 0，且不带买入区间。
   */
  function planToSignal(plan, opts) {
    const o = opts || {};
    const p = plan || {};
    const signalType = STATE_TO_SIGNAL[p.state] || "UNKNOWN";
    const flat = signalType === "AVOID" || signalType === "EXIT";
    const cap = Number.isFinite(Number(o.targetPositionCapPct)) && o.targetPositionCapPct !== null && o.targetPositionCapPct !== ""
      ? Number(o.targetPositionCapPct)
      : null;
    const stop = Number(p.hardStop) > 0 ? Number(p.hardStop) : null;
    const low = Number(p.buyLow) > 0 ? Number(p.buyLow) : null;
    const high = Number(p.buyHigh) > 0 ? Number(p.buyHigh) : null;
    return {
      code: String(p.code || ""),
      name: p.name ? String(p.name) : null,
      signalType: signalType,
      pod: o.pod || "SWING",
      targetPositionCapPct: flat ? 0 : cap,
      stopAnchor: stop,
      entryBand: p.state !== "DIP_BUY" || p.entryAllowed === false || p.buyLock || low === null || high === null || low > high ? null : { low: low, high: high },
      note: o.note ? String(o.note) : (p.stateLabel ? String(p.stateLabel) : null)
    };
  }

  function optionalNumber(value, label, min, max) {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max) {
      throw new RangeError("buildSignalManifest：" + label + " 超出范围（" + String(value) + "）。");
    }
    return n;
  }

  function normalizeEntryBand(band, label) {
    if (band === null || band === undefined) return null;
    const lowRaw = Array.isArray(band) ? band[0] : band.low;
    const highRaw = Array.isArray(band) ? band[1] : band.high;
    const low = Number(lowRaw);
    const high = Number(highRaw);
    if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high < low) {
      throw new RangeError("buildSignalManifest：" + label + " 的 entryBand 无效（需要 0 < low ≤ high）。");
    }
    return { low: low, high: high };
  }

  function beijingIso(ms) {
    const bj = toBeijing(ms);
    return bj.date + "T" + bj.time + "+08:00";
  }

  function manifestSignature(manifest) {
    const payload = {};
    Object.keys(manifest).forEach(function (key) {
      if (key !== "signature") payload[key] = manifest[key];
    });
    return sha256Hex(canonicalJson(payload));
  }

  /*
   * 生成只读信号清单。
   *   signals        [{ code, name, signalType, targetPositionCapPct, stopAnchor, entryBand, pod, note }]
   *                  code 可带 sh/sz/bj 前缀；pod 只能是 SWING 或 VALUE_CRISIS，缺省 SWING。
   *   generatedAtMs  生成时间（UTC 毫秒），必填。
   *   account        账户别名（建议用别名，不要写资金账号）。
   *   strategyTag    策略标签。
   *
   * signature = SHA-256( canonicalJson(除 signature 外的全部字段) 的 UTF-8 字节 ) 的十六进制。
   * 这是不带密钥的完整性校验：能发现文件被改动或传坏，不能证明文件出自谁手。
   * 本地 Python 脚本复算：
   *   payload = {k: v for k, v in manifest.items() if k != "signature"}
   *   text = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
   *   hashlib.sha256(text.encode("utf-8")).hexdigest() == manifest["signature"]
   */
  function buildSignalManifest(input) {
    const args = input || {};
    assertFiniteMs(args.generatedAtMs, "buildSignalManifest");
    const list = Array.isArray(args.signals) ? args.signals : [];
    const seen = {};
    const entries = list.map(function (sig, index) {
      const label = "第 " + (index + 1) + " 条信号";
      if (!sig || typeof sig !== "object") throw new TypeError("buildSignalManifest：" + label + " 不是对象。");
      const parsed = parseSymbol(sig.code);
      const signalType = typeof sig.signalType === "string" ? sig.signalType.trim() : "";
      if (!signalType) throw new TypeError("buildSignalManifest：" + label + " 缺少 signalType。");
      const pod = sig.pod === undefined || sig.pod === null || sig.pod === "" ? "SWING" : String(sig.pod);
      if (SIGNAL_PODS.indexOf(pod) < 0) throw new RangeError("buildSignalManifest：" + label + " 的 pod 只能是 SWING 或 VALUE_CRISIS。");
      const code = parsed.symbol + "." + VENDOR_SUFFIX.QMT[parsed.exchange];
      const key = code + "|" + pod;
      if (seen[key]) throw new RangeError("buildSignalManifest：" + code + " 在 " + pod + " 内重复出现。");
      seen[key] = true;
      return {
        code: code,
        symbol: parsed.symbol,
        exchange: parsed.exchange,
        name: sig.name === undefined || sig.name === null || sig.name === "" ? null : String(sig.name),
        signalType: signalType,
        pod: pod,
        targetPositionCapPct: optionalNumber(sig.targetPositionCapPct, label + " 的 targetPositionCapPct", 0, 100),
        stopAnchor: optionalNumber(sig.stopAnchor, label + " 的 stopAnchor", Number.MIN_VALUE, Number.MAX_VALUE),
        entryBand: normalizeEntryBand(sig.entryBand, label),
        note: sig.note === undefined || sig.note === null || sig.note === "" ? null : String(sig.note)
      };
    });
    const manifest = {
      schema: SIGNAL_SCHEMA,
      schemaVersion: SIGNAL_SCHEMA_VERSION,
      generator: "GuanChaoOrderPlanner/" + VERSION,
      generatedAt: {
        epochMs: args.generatedAtMs,
        utc: new Date(args.generatedAtMs).toISOString(),
        beijing: beijingIso(args.generatedAtMs)
      },
      account: args.account === undefined || args.account === null || args.account === "" ? null : String(args.account),
      strategyTag: args.strategyTag === undefined || args.strategyTag === null || args.strategyTag === "" ? null : String(args.strategyTag),
      readOnly: true,
      complianceNotice: COMPLIANCE_NOTICE,
      signatureAlgorithm: "SHA-256",
      entryCount: entries.length,
      entries: entries
    };
    manifest.signature = manifestSignature(manifest);
    return manifest;
  }

  // 重新计算签名并比对。返回 { ok, expected, actual, reason }。
  function verifySignalManifest(manifest) {
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
      return { ok: false, expected: null, actual: null, reason: "清单不是对象。" };
    }
    const actual = typeof manifest.signature === "string" ? manifest.signature : null;
    let expected = null;
    try {
      expected = manifestSignature(manifest);
    } catch (err) {
      return { ok: false, expected: null, actual: actual, reason: "清单内容无法规范化：" + String(err && err.message ? err.message : err) };
    }
    if (actual === null) return { ok: false, expected: expected, actual: null, reason: "清单缺少 signature 字段。" };
    if (actual !== expected) return { ok: false, expected: expected, actual: actual, reason: "签名与内容不一致，清单在生成后被改动或已损坏。" };
    return { ok: true, expected: expected, actual: actual, reason: null };
  }

  // ---------- 迅投 QMT / 恒生 Ptrade 适配 ----------

  /*
   * 两份映射表本身就是文档：field = 导出文件里的列名 / 键名，from = 清单里的来源字段。
   * 文件只供本地策略脚本读取后自行决定是否委托，本模块不调用任何下单接口。
   * 机器读取的 CSV 默认不带 BOM（Python 用 utf-8 读取即可）；想用 Excel 打开可传 { bom: true }。
   */
  const QMT_FIELD_MAPPING = Object.freeze([
    { field: "stock_code", from: "entries[].code", note: "xtquant 代码格式，例如 600519.SH、000001.SZ、920001.BJ。" },
    { field: "name", from: "entries[].name", note: "证券简称，仅供核对。" },
    { field: "signal_type", from: "entries[].signalType", note: "信号类型：DIP_BUY / HOLD / WATCH / TRIM / DEFEND / EXIT / AVOID 等。" },
    { field: "target_position_cap_pct", from: "entries[].targetPositionCapPct", note: "单票目标仓位上限（占总资产百分比）；未知为空。" },
    { field: "stop_anchor", from: "entries[].stopAnchor", note: "止损锚点价（元）；未知为空。" },
    { field: "entry_low", from: "entries[].entryBand.low", note: "买入区间下沿（元）；没有买入区间时为空。" },
    { field: "entry_high", from: "entries[].entryBand.high", note: "买入区间上沿（元）；没有买入区间时为空。" },
    { field: "pod", from: "entries[].pod", note: "SWING（波段战术舱）或 VALUE_CRISIS（价值与危机战略舱）。" },
    { field: "strategy_name", from: "strategyTag", note: "策略标签；本地脚本如自行委托，可用作 xtquant 的 strategy_name 备注。" },
    { field: "generated_at_utc", from: "generatedAt.utc", note: "生成时间（UTC，ISO 8601）。" },
    { field: "generated_at_beijing", from: "generatedAt.beijing", note: "生成时间（北京时间，ISO 8601）。" },
    { field: "manifest_signature", from: "signature", note: "原始清单的 SHA-256 签名，用于和清单 JSON 对账。" }
  ]);

  const PTRADE_FIELD_MAPPING = Object.freeze([
    { field: "security", from: "entries[].code", note: "Ptrade 代码格式：上海 600519.SS、深圳 000001.SZ；北交所后缀以券商 Ptrade 版本文档为准，这里写 .BJ。" },
    { field: "name", from: "entries[].name", note: "证券简称，仅供核对。" },
    { field: "signal_type", from: "entries[].signalType", note: "信号类型：DIP_BUY / HOLD / WATCH / TRIM / DEFEND / EXIT / AVOID 等。" },
    { field: "target_position_cap_pct", from: "entries[].targetPositionCapPct", note: "单票目标仓位上限（占总资产百分比）；未知为空。" },
    { field: "stop_anchor", from: "entries[].stopAnchor", note: "止损锚点价（元）；未知为空。" },
    { field: "entry_low", from: "entries[].entryBand.low", note: "买入区间下沿（元）；没有买入区间时为空。" },
    { field: "entry_high", from: "entries[].entryBand.high", note: "买入区间上沿（元）；没有买入区间时为空。" },
    { field: "pod", from: "entries[].pod", note: "SWING（波段战术舱）或 VALUE_CRISIS（价值与危机战略舱）。" },
    { field: "strategy_tag", from: "strategyTag", note: "策略标签。" },
    { field: "generated_at_utc", from: "generatedAt.utc", note: "生成时间（UTC，ISO 8601）。" },
    { field: "generated_at_beijing", from: "generatedAt.beijing", note: "生成时间（北京时间，ISO 8601）。" },
    { field: "manifest_signature", from: "signature", note: "原始清单的 SHA-256 签名，用于和清单 JSON 对账。" }
  ]);

  function exportSignals(vendor, codeField, tagField, mapping, manifest, opts) {
    const check = verifySignalManifest(manifest);
    if (!check.ok) throw new Error("信号清单签名校验未通过，拒绝导出：" + check.reason);
    const o = opts || {};
    const format = o.format === undefined ? "json" : String(o.format).toLowerCase();
    if (format !== "json" && format !== "csv") throw new RangeError("导出格式只支持 json 或 csv。");
    const suffixes = VENDOR_SUFFIX[vendor];
    const rows = manifest.entries.map(function (entry) {
      const row = {};
      row[codeField] = entry.symbol + "." + suffixes[entry.exchange];
      row.name = entry.name;
      row.signal_type = entry.signalType;
      row.target_position_cap_pct = entry.targetPositionCapPct;
      row.stop_anchor = entry.stopAnchor;
      row.entry_low = entry.entryBand ? entry.entryBand.low : null;
      row.entry_high = entry.entryBand ? entry.entryBand.high : null;
      row.pod = entry.pod;
      row[tagField] = manifest.strategyTag;
      row.generated_at_utc = manifest.generatedAt.utc;
      row.generated_at_beijing = manifest.generatedAt.beijing;
      row.manifest_signature = manifest.signature;
      return row;
    });
    const fields = mapping.map(function (f) { return f.field; });
    const stamp = String(manifest.generatedAt.beijing).slice(0, 10).replace(/-/g, "");
    let content;
    if (format === "json") {
      content = JSON.stringify({
        vendor: vendor,
        readOnly: true,
        notice: COMPLIANCE_NOTICE,
        schemaVersion: manifest.schemaVersion,
        generatedAtUtc: manifest.generatedAt.utc,
        generatedAtBeijing: manifest.generatedAt.beijing,
        strategyTag: manifest.strategyTag,
        manifestSignature: manifest.signature,
        signals: rows
      }, null, 2);
    } else {
      const records = [fields].concat(rows.map(function (row) {
        return fields.map(function (f) { return row[f]; });
      }));
      content = (o.bom ? "﻿" : "") + csvJoin(records);
    }
    return {
      vendor: vendor,
      format: format,
      filename: "guanchao_signals_" + vendor.toLowerCase() + "_" + stamp + "." + format,
      mimeType: format === "json" ? "application/json" : "text/csv",
      fieldMapping: mapping,
      rows: rows,
      content: content
    };
  }

  // 迅投 QMT（xtquant 代码风格）。opts：{ format: "json" | "csv", bom }
  function exportSignalsForQmt(manifest, opts) {
    return exportSignals("QMT", "stock_code", "strategy_name", QMT_FIELD_MAPPING, manifest, opts);
  }

  // 恒生 Ptrade（.SS / .SZ 后缀）。opts：{ format: "json" | "csv", bom }
  function exportSignalsForPtrade(manifest, opts) {
    return exportSignals("PTRADE", "security", "strategy_tag", PTRADE_FIELD_MAPPING, manifest, opts);
  }

  return {
    VERSION: VERSION,
    // 时钟
    usEasternDstWindowUtcMs: usEasternDstWindowUtcMs,
    isUsEasternDst: isUsEasternDst,
    toEastern: toEastern,
    toBeijing: toBeijing,
    easternToUtcMs: easternToUtcMs,
    beijingToUtcMs: beijingToUtcMs,
    asharePhase: asharePhase,
    sessionClock: sessionClock,
    // 条件单参数表
    ORDER_KIND: ORDER_KIND,
    ORDER_STATUS: ORDER_STATUS,
    DEFAULT_ORDER_OPTIONS: DEFAULT_ORDER_OPTIONS,
    TABLE_COLUMNS: TABLE_COLUMNS,
    buildConditionalOrders: buildConditionalOrders,
    toTableRows: toTableRows,
    toCsv: toCsv,
    // 只读信号
    COMPLIANCE_NOTICE: COMPLIANCE_NOTICE,
    QMT_FIELD_MAPPING: QMT_FIELD_MAPPING,
    PTRADE_FIELD_MAPPING: PTRADE_FIELD_MAPPING,
    sha256Hex: sha256Hex,
    utf8Encode: utf8Encode,
    canonicalJson: canonicalJson,
    toVendorCode: toVendorCode,
    planToSignal: planToSignal,
    buildSignalManifest: buildSignalManifest,
    verifySignalManifest: verifySignalManifest,
    exportSignalsForQmt: exportSignalsForQmt,
    exportSignalsForPtrade: exportSignalsForPtrade
  };
});
