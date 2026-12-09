"use strict";
(function (root, factory) {
  const api = factory();
  root.GuanChaoStressReplay = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  /*
   * 观潮 v4.1 · GC-23 跨牛熊历史黑天鹅压力回放引擎（GuanChaoStressReplay）
   *
   * 这个模块只做三件事：
   *   1. 定义四个历史压力窗口（只有起止日期，不含任何指数点位、涨跌幅或 K 线）；
   *   2. 定义取数契约，并对调用方送来的日线做结构、覆盖度、跳变三项体检（不合格就拒绝，不修补）；
   *   3. 在真实日线上逐日回放“现金底仓 + 波段舱 + 价值舱”的机械规则，输出净值、成交、回撤与保底线核对。
   *
   * 零伪造：本文件不内置任何历史行情。没有送进 K 线时只返回 status:"needs_data" 和缺数清单。
   * 零未来函数：t 日的任何决定只读取 t 日及之前的 K 线；信号在 t 日收盘产生，t+1 日开盘成交。
   * 纯函数：不访问网络、页面、系统时钟或随机数；同样的输入必然得到同样的输出。
   *
   * K 线格式（与 /api/kline 输出一致）：{ d: "YYYY-MM-DD", o, h, l, c, v }，日期键也接受 date。
   * 金额一律用整数“分”；价格用“元”。代码一律带交易所前缀（sh/sz/bj + 6 位数字）。
   */
  const VERSION = "4.1.0";
  const LOT = 100;
  const EPS = 1e-9;
  const WARMUP_CALENDAR_DAYS = 45; // 窗口起点前可多取的自然日，只用于均线预热
  const MAX_REPORTED_ERRORS = 50;
  const JUMP_LIMIT_PCT = deepFreeze({ index: 12, stock: 35 });
  const CHINEXT_20PCT_FROM = "2020-08-24"; // 创业板涨跌幅由 10% 改为 20% 的生效日
  // 证券交易印花税（卖出单边）：2008-09-19 起 0.1%，2023-08-28 起减半为 0.05%。更早的口径本引擎不支持。
  const STAMP_DUTY_SCHEDULE = deepFreeze([
    { from: "2008-09-19", rate: 0.001 },
    { from: "2023-08-28", rate: 0.0005 }
  ]);

  const SCENARIOS = deepFreeze([
    {
      id: "2015_deleverage",
      title: "2015 去杠杆股灾",
      description: "场外配资清理引发的连续急跌与多轮反复；用来检验连续一字跌停、止损卖不出时的真实亏损。",
      start: "2015-06-01",
      end: "2016-02-29",
      benchmarks: ["sh000001", "sh000300"]
    },
    {
      id: "2018_bear",
      title: "2018 熊市",
      description: "全年单边阴跌的慢熊；用来检验波段舱反复止损的磨损和价值舱三档资金的消耗节奏。",
      start: "2018-01-02",
      end: "2019-01-31",
      benchmarks: ["sh000001", "sh000300"]
    },
    {
      id: "2020_covid_open",
      title: "2020-02 疫情后开盘",
      description: "春节长假后首个交易日前后的跳空低开；用来检验隔夜缺口和大面积跌停日的成交约束。",
      start: "2020-01-02",
      end: "2020-04-30",
      benchmarks: ["sh000001", "sh000300"]
    },
    {
      id: "2024_microcap",
      title: "2024-01 微盘流动性踩踏",
      description: "小微盘股集中踩踏阶段；用来检验小市值波段标的连续跌停、流动性缺失时的止损执行。",
      start: "2023-12-01",
      end: "2024-03-29",
      benchmarks: ["sh000001", "sh000300"]
    }
  ]);

  const DEFAULTS = deepFreeze({
    cashAnnualYieldPct: 0, // 不假设任何利率；调用方给了才计息
    maxEdgeGapDays: 12, // 首尾缺口容忍的自然日数（覆盖最长的法定长假），超过即判为截断
    limitTolerancePct: 0.6, // 判定一字板时给涨跌停幅度留的取整余量（百分点）
    crisis: {
      dayDropPct: 2.8, // 基准单日跌幅 >= 2.8%
      cumDropPct: 7, // 或 cumDays 日累计跌幅 >= 7%
      cumDays: 5,
      freezeDays: 10, // 触发日当天及其后 10 个交易日冻结波段新开仓
      freezeSwingEntries: true
    },
    swing: {
      maPeriod: 20,
      boxPeriod: 20,
      pullbackLookback: 10,
      lowerBoxFrac: 0.35,
      requireUpCandle: true,
      stopLossPct: 6.5,
      maFloorMult: 0.98
    },
    value: {
      tierWeightsPct: [30, 35, 35],
      tier2DropPct: 8, // 较第 1 档成交价再跌 8%（交接文档区间 8%~10% 的下限）
      tier3DropPct: 10, // 较第 2 档成交价再跌 10%
      minTierGapDays: 5,
      panicVolumeMult: 2, // 恐慌放量日：成交量 >= 前 volumeLookback 根均量的 2 倍
      panicDayDropPct: 5, // 且当日收盘跌幅 >= 5%
      volumeLookback: 20
    }
  });

  const REASON_LABELS = deepFreeze({
    RECLAIM_MA_AFTER_PULLBACK: "回踩箱体下沿后收阳站回均线",
    CRISIS_FREEZE: "危机期间冻结波段新开仓",
    STOP_LOSS: "跌破成本止损线",
    BREAK_MA_FLOOR: "收盘跌破 0.98×均线",
    TIER1_CRISIS_TRIGGER: "基准触发危机条件，第 1 档试仓",
    TIER2_PRICE_DROP: "较第 1 档成交价再跌到位，第 2 档",
    TIER2_PANIC_VOLUME: "恐慌放量日，第 2 档",
    TIER3_PRICE_DROP: "较第 2 档成交价再跌到位，第 3 档",
    TIER3_WEEKLY_STABILISE: "周线首次止跌企稳，第 3 档"
  });

  // ---------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------
  function deepFreeze(obj) {
    if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
      Object.keys(obj).forEach(function (k) { deepFreeze(obj[k]); });
      Object.freeze(obj);
    }
    return obj;
  }

  function isNum(x) {
    return typeof x === "number" && isFinite(x);
  }

  function isInt(x) {
    return typeof x === "number" && Number.isSafeInteger(x);
  }

  // 四舍五入到小数点后 4 位（对正负数对称），并把 -0 归一成 0。
  function r4(x) {
    const v = Math.round(Math.abs(x) * 10000) / 10000;
    return v === 0 ? 0 : (x < 0 ? -v : v);
  }

  function px(n) {
    return Number(n).toFixed(2);
  }

  function yuan(cents) {
    return (cents / 100).toFixed(2);
  }

  function uniqueList(list) {
    const seen = {};
    const out = [];
    list.forEach(function (x) {
      if (!Object.prototype.hasOwnProperty.call(seen, x)) {
        seen[x] = true;
        out.push(x);
      }
    });
    return out;
  }

  function barDate(bar) {
    if (!bar || typeof bar !== "object") return undefined;
    return bar.d !== undefined ? bar.d : bar.date;
  }

  function meanOf(bars, from, to, field) {
    let sum = 0;
    for (let k = from; k <= to; k++) sum += bars[k][field];
    return sum / (to - from + 1);
  }

  // ---------------------------------------------------------------------
  // 日期：纯整数运算（不读系统时钟，不受时区影响）
  // ---------------------------------------------------------------------
  const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function daysInMonth(y, m) {
    if (m === 2) return ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 29 : 28;
    return (m === 4 || m === 6 || m === 9 || m === 11) ? 30 : 31;
  }

  // 1970-01-01 记为第 0 天。
  function daysFromCivil(y, m, d) {
    const yy = m <= 2 ? y - 1 : y;
    const era = Math.floor(yy / 400);
    const yoe = yy - era * 400;
    const mp = (m + 9) % 12;
    const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }

  function isoToDayNumber(iso) {
    if (typeof iso !== "string") return null;
    const m = ISO_DATE_RE.exec(iso);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return daysFromCivil(y, mo, d);
  }

  function dayNumberToIso(n) {
    const z = n + 719468;
    const era = Math.floor(z / 146097);
    const doe = z - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    const m = mp < 10 ? mp + 3 : mp - 9;
    const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
    return String(y).padStart(4, "0") + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }

  // 0 = 周日 … 5 = 周五
  function weekdayOf(dayNumber) {
    return (((dayNumber + 4) % 7) + 7) % 7;
  }

  // 所在周的周一的日序号，用作“同一周”的键。
  function weekKeyOf(dayNumber) {
    return dayNumber - ((weekdayOf(dayNumber) + 6) % 7);
  }

  // ---------------------------------------------------------------------
  // 代码分类 / 涨跌停幅度
  // ---------------------------------------------------------------------
  const SYMBOL_RE = /^(sh|sz|bj)(\d{6})$/;

  /**
   * classifySymbol(symbol) -> { valid, symbol, exchange, code, kind }
   * kind: "index"（sh000xxx / sz399xxx / bj899xxx）或 "stock"（其余可交易证券）。
   * 不带前缀的 000001 既可能是上证指数也可能是平安银行，一律判为无效。
   */
  function classifySymbol(symbol) {
    const m = typeof symbol === "string" ? SYMBOL_RE.exec(symbol) : null;
    if (!m) {
      return { valid: false, symbol: typeof symbol === "string" ? symbol : null, exchange: null, code: null, kind: null };
    }
    const exchange = m[1];
    const code = m[2];
    const isIndex = (exchange === "sh" && code.slice(0, 3) === "000") ||
      (exchange === "sz" && code.slice(0, 3) === "399") ||
      (exchange === "bj" && code.slice(0, 3) === "899");
    return { valid: true, symbol: symbol, exchange: exchange, code: code, kind: isIndex ? "index" : "stock" };
  }

  /**
   * limitPctFor(symbol, date, overrides?) -> 涨跌停幅度（%）；指数返回 null。
   * 主板 10；科创板 20；创业板 2020-08-24 起 20、此前 10；北交所 30。
   * ST 的 5% 等特殊情况由调用方用 overrides[symbol] 指定。
   */
  function limitPctFor(symbol, date, overrides) {
    const info = classifySymbol(symbol);
    if (!info.valid || info.kind === "index") return null;
    if (overrides && isNum(overrides[symbol]) && overrides[symbol] > 0) return overrides[symbol];
    if (info.exchange === "bj") return 30;
    if (info.exchange === "sh" && /^68[89]/.test(info.code)) return 20;
    if (info.exchange === "sz" && /^30[012]/.test(info.code)) {
      return typeof date === "string" && date >= CHINEXT_20PCT_FROM ? 20 : 10;
    }
    return 10;
  }

  /**
   * limitLockState(bar, prevClose, limitPct, tolerancePct?) -> "LIMIT_DOWN_LOCKED" | "LIMIT_UP_LOCKED" | "NONE"
   * 只把“一字板”（最高 == 最低）且涨跌幅达到涨跌停幅度的 K 线判为锁死；盘中打开过的涨跌停不算。
   */
  function limitLockState(bar, prevClose, limitPct, tolerancePct) {
    if (!bar || !isNum(prevClose) || prevClose <= 0 || !isNum(limitPct) || limitPct <= 0) return "NONE";
    if (bar.h !== bar.l) return "NONE";
    const tol = isNum(tolerancePct) ? tolerancePct : DEFAULTS.limitTolerancePct;
    const changePct = (bar.c / prevClose - 1) * 100;
    if (changePct <= -(limitPct - tol)) return "LIMIT_DOWN_LOCKED";
    if (changePct >= limitPct - tol) return "LIMIT_UP_LOCKED";
    return "NONE";
  }

  // ---------------------------------------------------------------------
  // 场景与取数契约
  // ---------------------------------------------------------------------
  function getScenario(id) {
    for (let i = 0; i < SCENARIOS.length; i++) {
      if (SCENARIOS[i].id === id) return SCENARIOS[i];
    }
    return null;
  }

  function resolveScenario(input) {
    if (typeof input === "string") {
      const builtIn = getScenario(input);
      if (!builtIn) {
        return {
          scenario: null,
          errors: ["未知场景 id：" + input + "。内置场景为 " + SCENARIOS.map(function (s) { return s.id; }).join("、") + "。"]
        };
      }
      return { scenario: copyScenario(builtIn, false), errors: [] };
    }
    if (!input || typeof input !== "object") {
      return { scenario: null, errors: ["缺少场景：请传 scenarioId（内置场景）或 scenario（自定义窗口）。"] };
    }
    if (SCENARIOS.indexOf(input) >= 0) return { scenario: copyScenario(input, false), errors: [] };
    const errors = [];
    const startDn = isoToDayNumber(input.start);
    const endDn = isoToDayNumber(input.end);
    if (typeof input.id !== "string" || !input.id) errors.push("自定义场景缺少 id。");
    if (startDn === null || endDn === null || startDn >= endDn) {
      errors.push("自定义场景的 start / end 必须是 YYYY-MM-DD，且 start 早于 end。");
    }
    if (!Array.isArray(input.benchmarks) || input.benchmarks.length === 0) {
      errors.push("自定义场景的 benchmarks 至少要有一个基准代码。");
    } else {
      input.benchmarks.forEach(function (sym) {
        if (!classifySymbol(sym).valid) errors.push("基准代码 " + String(sym) + " 必须带交易所前缀（如 sh000001）。");
      });
    }
    if (errors.length) return { scenario: null, errors: errors };
    return { scenario: copyScenario(input, true), errors: [] };
  }

  function copyScenario(s, custom) {
    return {
      id: s.id,
      title: typeof s.title === "string" ? s.title : s.id,
      description: typeof s.description === "string" ? s.description : "",
      start: s.start,
      end: s.end,
      benchmarks: uniqueList(Array.from(s.benchmarks)),
      custom: custom
    };
  }

  function requestItem(scenario, symbol) {
    const info = classifySymbol(symbol);
    if (!info.valid) {
      throw new Error("代码 " + String(symbol) + " 必须带交易所前缀（sh/sz/bj + 6 位数字）；裸代码 000001 无法区分上证指数和平安银行。");
    }
    return {
      symbol: symbol,
      kind: info.kind,
      start: scenario.start,
      end: scenario.end,
      warmupStart: dayNumberToIso(isoToDayNumber(scenario.start) - WARMUP_CALENDAR_DAYS),
      period: "day",
      adj: info.kind === "index" ? "none" : "qfq"
    };
  }

  /**
   * buildDataRequest(scenarioIdOrObject, symbols) -> [{ symbol, kind, start, end, warmupStart, period:"day", adj }]
   * 场景基准排在前面，调用方代码随后，去重。指数不复权（none），个股前复权（qfq）。
   * start/end 是窗口边界；warmupStart 是可选的预热起点（多取的 K 线只喂均线，不产生交易和净值）。
   * 场景未知或代码不带前缀时直接抛错。
   */
  function buildDataRequest(scenarioOrId, symbols) {
    const res = resolveScenario(scenarioOrId);
    if (res.errors.length) throw new Error(res.errors.join(" "));
    const list = uniqueList(res.scenario.benchmarks.concat(Array.isArray(symbols) ? symbols : []));
    return list.map(function (sym) { return requestItem(res.scenario, sym); });
  }

  // ---------------------------------------------------------------------
  // K 线体检：只报告、只拒绝，不修补
  // ---------------------------------------------------------------------
  const NON_STRUCTURAL_CODES = { truncated_head: true, truncated_tail: true, index_gap: true, suspect_jump: true };

  /**
   * validateBars(bars, { symbol, start, end, warmupStart?, relistingDates?, maxEdgeGapDays? }) -> report
   * report: { ok, status, symbol, kind, errors[], errorCount, suspects[], coverage{} }
   * status: "ok" | "empty" | "invalid"（结构错误）| "truncated"（首尾或指数中段缺数）| "suspect"（单日跳变超限）
   *   - 结构：日期严格递增且唯一、落在窗口内；o/h/l/c 为有限正数；h >= max(o,c)；l <= min(o,c)；v >= 0。
   *   - 覆盖：如实报告首末日期和根数；窗口首尾缺口超过 maxEdgeGapDays 个自然日判为截断。
   *   - 跳变：收盘对收盘单日变动超过 ±12%（指数）或 ±35%（个股）标为 suspect；
   *           复牌/上市首日等无涨跌幅限制的日子由调用方放进 relistingDates 豁免。
   */
  function validateBars(bars, opts) {
    const o = opts || {};
    const info = classifySymbol(o.symbol);
    const startDn = isoToDayNumber(o.start);
    const endDn = isoToDayNumber(o.end);
    const warmDn = o.warmupStart === undefined || o.warmupStart === null ? null : isoToDayNumber(o.warmupStart);
    const maxEdgeGap = isNum(o.maxEdgeGapDays) && o.maxEdgeGapDays >= 0 ? o.maxEdgeGapDays : DEFAULTS.maxEdgeGapDays;
    const report = {
      ok: false,
      status: "invalid",
      symbol: info.valid ? info.symbol : (typeof o.symbol === "string" ? o.symbol : null),
      kind: info.kind,
      errors: [],
      errorCount: 0,
      suspects: [],
      coverage: {
        requestedStart: typeof o.start === "string" ? o.start : null,
        requestedEnd: typeof o.end === "string" ? o.end : null,
        warmupStart: typeof o.warmupStart === "string" ? o.warmupStart : null,
        firstDate: null,
        lastDate: null,
        count: Array.isArray(bars) ? bars.length : 0,
        firstInWindowDate: null,
        inWindowCount: 0,
        warmupCount: 0,
        headGapDays: null,
        tailGapDays: null,
        maxGapDays: null,
        gaps: [],
        complete: false
      }
    };
    const seenCodes = {};
    function addError(code, index, date, message) {
      seenCodes[code] = true;
      report.errorCount++;
      if (report.errors.length < MAX_REPORTED_ERRORS) {
        report.errors.push({ code: code, index: index, date: date, message: message });
      }
    }

    if (!info.valid) {
      addError("bad_symbol", null, null, "代码必须带交易所前缀（sh/sz/bj + 6 位数字）。");
      return report;
    }
    if (startDn === null || endDn === null || startDn > endDn || (o.warmupStart !== undefined && o.warmupStart !== null && warmDn === null)) {
      addError("bad_window", null, null, "窗口 start / end（及 warmupStart）必须是合法的 YYYY-MM-DD，且 start 不晚于 end。");
      return report;
    }
    if (!Array.isArray(bars)) {
      addError("not_array", null, null, "K 线必须是数组。");
      return report;
    }
    if (bars.length === 0) {
      report.status = "empty";
      addError("empty", null, null, "没有任何 K 线。");
      return report;
    }

    const lowerDn = warmDn !== null && warmDn < startDn ? warmDn : startDn;
    const jumpLimit = JUMP_LIMIT_PCT[info.kind];
    const exempt = {};
    if (Array.isArray(o.relistingDates)) o.relistingDates.forEach(function (d) { exempt[d] = true; });

    let prevDn = null;
    let prevDate = null;
    let prevClose = null;
    let minDn = null;
    let maxDn = null;
    let firstInWindowDn = null;
    let lastInWindowDn = null;
    let maxGap = null;

    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const date = barDate(b);
      const dn = isoToDayNumber(date);
      if (dn === null) {
        addError("bad_date", i, typeof date === "string" ? date : null, "第 " + (i + 1) + " 根的日期不是合法的 YYYY-MM-DD。");
        prevClose = null;
        continue;
      }
      let ordered = true;
      if (prevDn !== null) {
        if (dn < prevDn) {
          ordered = false;
          addError("not_ascending", i, date, date + " 排在 " + prevDate + " 之后，日期没有按升序排列。");
        } else if (dn === prevDn) {
          ordered = false;
          addError("duplicate_date", i, date, date + " 出现了两次。");
        } else {
          const gap = dn - prevDn;
          if (maxGap === null || gap > maxGap) maxGap = gap;
          if (gap > maxEdgeGap) {
            report.coverage.gaps.push({ from: prevDate, to: date, days: gap });
            if (info.kind === "index") {
              addError("index_gap", i, date, "指数在 " + prevDate + " 与 " + date + " 之间断了 " + gap + " 个自然日，中间缺数。");
            }
          }
        }
      }
      if (dn < lowerDn || dn > endDn) {
        addError("out_of_window", i, date, date + " 不在请求的日期范围内。");
      } else if (dn < startDn) {
        report.coverage.warmupCount++;
      } else {
        report.coverage.inWindowCount++;
        if (firstInWindowDn === null || dn < firstInWindowDn) firstInWindowDn = dn;
        if (lastInWindowDn === null || dn > lastInWindowDn) lastInWindowDn = dn;
      }
      if (minDn === null || dn < minDn) minDn = dn;
      if (maxDn === null || dn > maxDn) maxDn = dn;

      const pricesOk = isNum(b.o) && b.o > 0 && isNum(b.h) && b.h > 0 && isNum(b.l) && b.l > 0 && isNum(b.c) && b.c > 0;
      if (!pricesOk) {
        addError("bad_number", i, date, date + " 的开/高/低/收必须都是有限的正数。");
      } else {
        if (b.h < Math.max(b.o, b.c)) addError("high_below_body", i, date, date + " 的最高价 " + b.h + " 低于开盘或收盘价。");
        if (b.l > Math.min(b.o, b.c)) addError("low_above_body", i, date, date + " 的最低价 " + b.l + " 高于开盘或收盘价。");
      }
      if (!isNum(b.v) || b.v < 0) addError("bad_volume", i, date, date + " 的成交量必须是不小于 0 的数字。");

      if (pricesOk && ordered && prevClose !== null) {
        const changePct = (b.c / prevClose - 1) * 100;
        if (Math.abs(changePct) > jumpLimit + EPS && !exempt[date]) {
          report.suspects.push({ index: i, date: date, prevDate: prevDate, changePct: r4(changePct), limitPct: jumpLimit });
          addError("suspect_jump", i, date, date + " 收盘较 " + prevDate + " 变动 " + r4(changePct) + "%，超过 ±" + jumpLimit + "% 的体检线；若是复牌或上市首日，请放进 relistingDates。");
        }
      }
      prevClose = pricesOk ? b.c : null;
      prevDn = dn;
      prevDate = date;
    }

    const cov = report.coverage;
    cov.firstDate = minDn === null ? null : dayNumberToIso(minDn);
    cov.lastDate = maxDn === null ? null : dayNumberToIso(maxDn);
    cov.maxGapDays = maxGap;
    if (firstInWindowDn === null) {
      addError("truncated_head", null, null, "请求窗口 " + o.start + " ~ " + o.end + " 内没有任何 K 线。");
    } else {
      cov.firstInWindowDate = dayNumberToIso(firstInWindowDn);
      cov.headGapDays = firstInWindowDn - startDn;
      cov.tailGapDays = endDn - lastInWindowDn;
      if (cov.headGapDays > maxEdgeGap) {
        addError("truncated_head", null, cov.firstInWindowDate, "窗口从 " + o.start + " 开始，但数据最早只到 " + cov.firstInWindowDate + "，头部缺 " + cov.headGapDays + " 个自然日。");
      }
      if (cov.tailGapDays > maxEdgeGap) {
        addError("truncated_tail", null, cov.lastDate, "窗口到 " + o.end + " 结束，但数据最晚只到 " + dayNumberToIso(lastInWindowDn) + "，尾部缺 " + cov.tailGapDays + " 个自然日。");
      }
    }
    cov.complete = !seenCodes.truncated_head && !seenCodes.truncated_tail && !seenCodes.index_gap;

    const structural = Object.keys(seenCodes).some(function (code) { return !NON_STRUCTURAL_CODES[code]; });
    if (structural) report.status = "invalid";
    else if (!cov.complete) report.status = "truncated";
    else if (report.suspects.length) report.status = "suspect";
    else report.status = "ok";
    report.ok = report.status === "ok";
    return report;
  }

  // ---------------------------------------------------------------------
  // 指标（全部只用到当前点及之前的数据）
  // ---------------------------------------------------------------------
  function toSeries(curve, key) {
    if (!Array.isArray(curve)) throw new TypeError("净值曲线必须是数组。");
    const k = key || "value";
    return curve.map(function (p, i) {
      const v = p ? p[k] : undefined;
      if (!isNum(v)) throw new TypeError("净值曲线第 " + (i + 1) + " 个点的 " + k + " 不是有限数字。");
      return { date: p.date !== undefined ? p.date : (p.d !== undefined ? p.d : null), value: v };
    });
  }

  function rawReturns(series) {
    const out = [];
    for (let i = 1; i < series.length; i++) {
      out.push(series[i - 1].value > 0 ? series[i].value / series[i - 1].value - 1 : null);
    }
    return out;
  }

  /**
   * dailyReturns(curve, key?) -> [{ date, retPct }]（长度 n-1；前一日净值 <= 0 时 retPct 为 null）
   */
  function dailyReturns(curve, key) {
    const s = toSeries(curve, key);
    return rawReturns(s).map(function (r, i) {
      return { date: s[i + 1].date, retPct: r === null ? null : r4(r * 100) };
    });
  }

  function drawdownOfSeries(s) {
    const none = {
      depthPct: 0, peakDate: null, peakValue: null, peakIndex: null,
      troughDate: null, troughValue: null, troughIndex: null,
      recoveryDate: null, recoveryIndex: null, declineBars: 0, recoveryBars: null
    };
    let peakIdx = 0;
    let bestDepth = 0;
    let bestPeak = -1;
    let bestTrough = -1;
    for (let i = 1; i < s.length; i++) {
      if (s[i].value >= s[peakIdx].value) {
        peakIdx = i;
        continue;
      }
      const peakVal = s[peakIdx].value;
      const depth = peakVal > 0 ? (peakVal - s[i].value) / peakVal : 0;
      if (depth > bestDepth) {
        bestDepth = depth;
        bestPeak = peakIdx;
        bestTrough = i;
      }
    }
    if (bestPeak < 0) return none;
    let recovery = -1;
    for (let j = bestTrough + 1; j < s.length; j++) {
      if (s[j].value >= s[bestPeak].value) {
        recovery = j;
        break;
      }
    }
    return {
      depthPct: r4(bestDepth * 100),
      peakDate: s[bestPeak].date,
      peakValue: s[bestPeak].value,
      peakIndex: bestPeak,
      troughDate: s[bestTrough].date,
      troughValue: s[bestTrough].value,
      troughIndex: bestTrough,
      recoveryDate: recovery < 0 ? null : s[recovery].date,
      recoveryIndex: recovery < 0 ? null : recovery,
      declineBars: bestTrough - bestPeak,
      recoveryBars: recovery < 0 ? null : recovery - bestTrough
    };
  }

  /**
   * maxDrawdown(curve, key?) -> { depthPct, peakDate, peakValue, troughDate, troughValue, recoveryDate|null, ... } | null
   * depthPct 为正数（12.5 表示从高点回落 12.5%）。高点取“回落前最后一天还在最高位”的日期；
   * 深度相同时报告最早的一段；窗口内没有收复则 recoveryDate 为 null；从未回落则 depthPct = 0、日期为 null。
   */
  function maxDrawdown(curve, key) {
    const s = toSeries(curve, key);
    if (!s.length) return null;
    return drawdownOfSeries(s);
  }

  /**
   * worstDay(curve, key?) -> { date, retPct } | null
   */
  function worstDay(curve, key) {
    const s = toSeries(curve, key);
    const rets = rawReturns(s);
    let worst = null;
    let at = -1;
    for (let i = 0; i < rets.length; i++) {
      if (rets[i] !== null && (worst === null || rets[i] < worst)) {
        worst = rets[i];
        at = i + 1;
      }
    }
    return at < 0 ? null : { date: s[at].date, retPct: r4(worst * 100) };
  }

  /**
   * daysUnderWater(curve, key?) -> { days, longestStreak, longestStreakStart, longestStreakEnd, endsUnderWater }
   * “水下” = 当日净值低于此前（含当日）出现过的最高净值。
   */
  function daysUnderWater(curve, key) {
    const s = toSeries(curve, key);
    let peak = -Infinity;
    let days = 0;
    let streak = 0;
    let streakStart = null;
    let longest = 0;
    let longestStart = null;
    let longestEnd = null;
    for (let i = 0; i < s.length; i++) {
      if (s[i].value >= peak) {
        peak = s[i].value;
        streak = 0;
        streakStart = null;
        continue;
      }
      days++;
      if (streak === 0) streakStart = s[i].date;
      streak++;
      if (streak > longest) {
        longest = streak;
        longestStart = streakStart;
        longestEnd = s[i].date;
      }
    }
    return { days: days, longestStreak: longest, longestStreakStart: longestStart, longestStreakEnd: longestEnd, endsUnderWater: streak > 0 };
  }

  /**
   * rollingStats(curve, window, key?) -> [{ date, returnPct, volatilityPct, maxDrawdownPct }]
   * 第 i 行只用到 [i-window, i] 这 window+1 个点：区间收益、日收益样本标准差（未年化）、区间内最大回撤。
   */
  function rollingStats(curve, window, key) {
    if (!isInt(window) || window < 2) throw new RangeError("rollingStats 的 window 必须是不小于 2 的整数。");
    const s = toSeries(curve, key);
    const out = [];
    for (let i = window; i < s.length; i++) {
      const slice = s.slice(i - window, i + 1);
      const rets = rawReturns(slice).filter(function (r) { return r !== null; });
      let vol = null;
      if (rets.length >= 2) {
        const mean = rets.reduce(function (a, b) { return a + b; }, 0) / rets.length;
        const varSum = rets.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0);
        vol = r4(Math.sqrt(varSum / (rets.length - 1)) * 100);
      }
      out.push({
        date: s[i].date,
        returnPct: slice[0].value > 0 ? r4((s[i].value / slice[0].value - 1) * 100) : null,
        volatilityPct: vol,
        maxDrawdownPct: drawdownOfSeries(slice).depthPct
      });
    }
    return out;
  }

  /**
   * summarizeCurve(curve, key?) -> { points, startDate, endDate, startValue, endValue, returnPct, maxDrawdown, worstDay, underWater } | null
   */
  function summarizeCurve(curve, key) {
    const s = toSeries(curve, key);
    if (!s.length) return null;
    const first = s[0];
    const last = s[s.length - 1];
    return {
      points: s.length,
      startDate: first.date,
      endDate: last.date,
      startValue: first.value,
      endValue: last.value,
      returnPct: first.value > 0 ? r4((last.value / first.value - 1) * 100) : null,
      maxDrawdown: drawdownOfSeries(s),
      worstDay: worstDay(s),
      underWater: daysUnderWater(s)
    };
  }

  // ---------------------------------------------------------------------
  // 规则零件：危机触发 / 波段入场 / 恐慌放量 / 周线企稳 / 费用
  // ---------------------------------------------------------------------
  function crisisTriggerAt(bars, i, p) {
    if (i < 1) return null;
    const dayChange = (bars[i].c / bars[i - 1].c - 1) * 100;
    const cumChange = i >= p.cumDays ? (bars[i].c / bars[i - p.cumDays].c - 1) * 100 : null;
    const reasons = [];
    if (dayChange <= -p.dayDropPct + EPS) reasons.push("DAY_DROP");
    if (cumChange !== null && cumChange <= -p.cumDropPct + EPS) reasons.push("CUM_DROP");
    if (!reasons.length) return null;
    return { reasons: reasons, dayChangePct: r4(dayChange), cumChangePct: cumChange === null ? null : r4(cumChange) };
  }

  /**
   * detectCrisisTriggers(benchBars, params?) -> [{ index, date, reasons[], dayChangePct, cumChangePct }]
   * 触发条件（二者其一）：单日收盘跌幅 >= dayDropPct(2.8)；或 cumDays(5) 日累计跌幅 >= cumDropPct(7)。
   * 第 i 根的判断只读第 i、i-1、i-cumDays 根的收盘价。
   */
  function detectCrisisTriggers(benchBars, params) {
    const p = Object.assign({}, DEFAULTS.crisis, params || {});
    const out = [];
    if (!Array.isArray(benchBars)) return out;
    for (let i = 1; i < benchBars.length; i++) {
      const trig = crisisTriggerAt(benchBars, i, p);
      if (trig) {
        out.push({ index: i, date: barDate(benchBars[i]), reasons: trig.reasons, dayChangePct: trig.dayChangePct, cumChangePct: trig.cumChangePct });
      }
    }
    return out;
  }

  /**
   * swingEntrySignal(bars, i, params?) -> { signal, reason, ma, maPrev, boxHigh, boxLow, pullbackLow, pullbackThreshold }
   * 简化后的机械入场规则（全部条件只读第 i 根及之前的 K 线）：
   *   1) 站回均线：第 i 根收盘 > MA(maPeriod)，且第 i-1 根收盘 <= 它当天的 MA；
   *   2) 收阳：第 i 根收盘 > 开盘（requireUpCandle 可关）；
   *   3) 回踩过箱体下沿：取第 i 根之前的 boxPeriod 根为箱体（最高价/最低价），
   *      之前 pullbackLookback 根的最低价 <= 箱体低点 + lowerBoxFrac × 箱体高度。
   * reason: RECLAIM_MA_AFTER_PULLBACK | INSUFFICIENT_BARS | NO_RECLAIM | NOT_UP_CANDLE | NO_PULLBACK
   */
  function swingEntrySignal(bars, i, params) {
    const p = Object.assign({}, DEFAULTS.swing, params || {});
    const res = { signal: false, reason: "INSUFFICIENT_BARS", ma: null, maPrev: null, boxHigh: null, boxLow: null, pullbackLow: null, pullbackThreshold: null };
    const need = Math.max(p.maPeriod, p.boxPeriod, p.pullbackLookback);
    if (!Array.isArray(bars) || !isInt(i) || i < need || i >= bars.length) return res;
    res.ma = meanOf(bars, i - p.maPeriod + 1, i, "c");
    res.maPrev = meanOf(bars, i - p.maPeriod, i - 1, "c");
    let boxHigh = -Infinity;
    let boxLow = Infinity;
    for (let k = i - p.boxPeriod; k < i; k++) {
      if (bars[k].h > boxHigh) boxHigh = bars[k].h;
      if (bars[k].l < boxLow) boxLow = bars[k].l;
    }
    let pullbackLow = Infinity;
    for (let k = i - p.pullbackLookback; k < i; k++) {
      if (bars[k].l < pullbackLow) pullbackLow = bars[k].l;
    }
    res.boxHigh = boxHigh;
    res.boxLow = boxLow;
    res.pullbackLow = pullbackLow;
    res.pullbackThreshold = boxLow + p.lowerBoxFrac * (boxHigh - boxLow);
    const cur = bars[i];
    if (!(cur.c > res.ma && bars[i - 1].c <= res.maPrev + EPS)) res.reason = "NO_RECLAIM";
    else if (p.requireUpCandle && !(cur.c > cur.o)) res.reason = "NOT_UP_CANDLE";
    else if (!(pullbackLow <= res.pullbackThreshold + EPS)) res.reason = "NO_PULLBACK";
    else {
      res.signal = true;
      res.reason = "RECLAIM_MA_AFTER_PULLBACK";
    }
    return res;
  }

  // 恐慌放量日：当日收盘跌幅 >= panicDayDropPct，且成交量 >= 前 volumeLookback 根均量的 panicVolumeMult 倍。
  function isPanicVolumeDay(bars, i, p) {
    if (i < p.volumeLookback || i < 1) return false;
    const dayChange = (bars[i].c / bars[i - 1].c - 1) * 100;
    if (!(dayChange <= -p.panicDayDropPct + EPS)) return false;
    const avgVolume = meanOf(bars, i - p.volumeLookback, i - 1, "v");
    return avgVolume > 0 && bars[i].v >= p.panicVolumeMult * avgVolume - EPS;
  }

  /*
   * 周线首次止跌企稳：截至第 i 根，“最近一个已经走完的周”满足
   *   周收盘 > 上一周收盘，且周最低 >= 上一周最低；并且这一周整周都在 afterBarIdx（上一档成交那根）之后。
   * 一周是否走完只用当天日期判断：当天是周五，或者当天已经进入下一周。不读后面的 K 线。
   */
  function weeklyStabilised(bars, dayNums, i, afterBarIdx) {
    let endIdx = i;
    if (weekdayOf(dayNums[i]) !== 5) {
      const currentWeek = weekKeyOf(dayNums[i]);
      while (endIdx >= 0 && weekKeyOf(dayNums[endIdx]) === currentWeek) endIdx--;
    }
    if (endIdx < 0) return null;
    const week = weekKeyOf(dayNums[endIdx]);
    let startIdx = endIdx;
    while (startIdx - 1 >= 0 && weekKeyOf(dayNums[startIdx - 1]) === week) startIdx--;
    if (startIdx <= afterBarIdx) return null;
    const prevEnd = startIdx - 1;
    if (prevEnd < 0) return null;
    const prevWeek = weekKeyOf(dayNums[prevEnd]);
    let prevStart = prevEnd;
    while (prevStart - 1 >= 0 && weekKeyOf(dayNums[prevStart - 1]) === prevWeek) prevStart--;
    let weekLow = Infinity;
    for (let k = startIdx; k <= endIdx; k++) if (bars[k].l < weekLow) weekLow = bars[k].l;
    let prevLow = Infinity;
    for (let k = prevStart; k <= prevEnd; k++) if (bars[k].l < prevLow) prevLow = bars[k].l;
    const weekClose = bars[endIdx].c;
    const prevClose = bars[prevEnd].c;
    if (!(weekClose > prevClose && weekLow >= prevLow - EPS)) return null;
    return { weekEndDate: bars[endIdx].d, weekClose: weekClose, prevWeekClose: prevClose, weekLow: weekLow, prevWeekLow: prevLow };
  }

  function resolveLedger(explicit) {
    if (explicit && typeof explicit.calcAshareFeesCents === "function") return explicit;
    const g = typeof globalThis !== "undefined" ? globalThis : null;
    if (g && g.LanShuLedger && typeof g.LanShuLedger.calcAshareFeesCents === "function") return g.LanShuLedger;
    if (typeof module === "object" && module && module.exports && typeof require === "function") {
      try {
        const mod = require("./ashare_ledger.js");
        if (mod && typeof mod.calcAshareFeesCents === "function") return mod;
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  function feesDisabled(fees) {
    return fees === false || Boolean(fees && typeof fees === "object" && fees.enabled === false);
  }

  function stampDutyRateOn(date) {
    let rate = STAMP_DUTY_SCHEDULE[0].rate;
    for (let i = 0; i < STAMP_DUTY_SCHEDULE.length; i++) {
      if (typeof date === "string" && date >= STAMP_DUTY_SCHEDULE[i].from) rate = STAMP_DUTY_SCHEDULE[i].rate;
    }
    return rate;
  }

  /**
   * calcFeesCents({ symbol, side, grossCents, date, fees?, ledger? }) -> { feeCents, commissionCents, stampDutyCents, transferFeeCents, source }
   * source: "LanShuLedger"（按账本费率计费）| "disabled"（fees:false）| "unavailable"（找不到账本模块，不计费）
   * 佣金、最低 5 元、过户费沿用 LanShuLedger.calcAshareFeesCents 的默认值；卖出印花税按成交日取 0.1% 或 0.05%；
   * fees 里的 commRate / minCommCents / waiveMin5 / stampDutyRate / transferFeeRate / separateSzTransfer 优先。
   */
  function calcFeesCents(opts) {
    const o = opts || {};
    const zero = { feeCents: 0, commissionCents: 0, stampDutyCents: 0, transferFeeCents: 0, source: "disabled" };
    if (feesDisabled(o.fees)) return zero;
    const ledger = resolveLedger(o.ledger);
    if (!ledger) {
      zero.source = "unavailable";
      return zero;
    }
    const info = classifySymbol(o.symbol);
    const f = o.fees && typeof o.fees === "object" ? o.fees : {};
    const args = {
      code: info.valid ? info.code : "",
      side: o.side === "SELL" ? "SELL" : "BUY",
      // 账本按“价格(分) × 股数”算成交额；这里直接把成交额当作 1 股的价格传入，避免三位小数价格被四舍五入到分。
      priceCents: Math.max(0, Math.round(Number(o.grossCents) || 0)),
      shares: 1,
      stampDutyRate: f.stampDutyRate !== undefined ? f.stampDutyRate : stampDutyRateOn(o.date)
    };
    ["commRate", "minCommCents", "waiveMin5", "transferFeeRate", "separateSzTransfer"].forEach(function (k) {
      if (f[k] !== undefined) args[k] = f[k];
    });
    const r = ledger.calcAshareFeesCents(args);
    return {
      feeCents: r.totalFeeCents,
      commissionCents: r.commissionCents,
      stampDutyCents: r.stampDutyCents,
      transferFeeCents: r.transferFeeCents,
      source: "LanShuLedger"
    };
  }

  // ---------------------------------------------------------------------
  // 配置解析
  // ---------------------------------------------------------------------
  function cleanSymbols(list, label, errors) {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) {
      errors.push(label + ".symbols 必须是数组。");
      return [];
    }
    const out = [];
    uniqueList(list).forEach(function (sym) {
      const info = classifySymbol(sym);
      if (!info.valid) {
        errors.push(label + ".symbols 里的 " + String(sym) + " 必须带交易所前缀（sh/sz/bj + 6 位数字）。");
      } else if (info.kind === "index") {
        errors.push(label + ".symbols 里的 " + sym + " 是指数，不能当作可交易标的。");
      } else {
        out.push(sym);
      }
    });
    return out;
  }

  function checkNumber(errors, name, value, min, max) {
    if (!isNum(value) || value < min || value > max) errors.push(name + " 必须是 " + min + " ~ " + max + " 之间的数字。");
  }

  function checkInteger(errors, name, value, min) {
    if (!isInt(value) || value < min) errors.push(name + " 必须是不小于 " + min + " 的整数。");
  }

  function resolveConfig(config, scenario) {
    const c = config && typeof config === "object" ? config : {};
    const errors = [];
    const swIn = c.swing && typeof c.swing === "object" ? c.swing : {};
    const vaIn = c.value && typeof c.value === "object" ? c.value : {};
    const crisis = Object.assign({}, DEFAULTS.crisis, c.crisis && typeof c.crisis === "object" ? c.crisis : {});
    const swing = Object.assign({}, DEFAULTS.swing, swIn);
    const value = Object.assign({}, DEFAULTS.value, vaIn);
    swing.symbols = cleanSymbols(swIn.symbols, "swing", errors);
    value.symbols = cleanSymbols(vaIn.symbols, "value", errors);
    value.tierWeightsPct = Array.isArray(value.tierWeightsPct) ? value.tierWeightsPct.slice() : [];

    if (!isInt(c.initialCapitalCents) || c.initialCapitalCents <= 0) {
      errors.push("initialCapitalCents（初始总资金，单位分）必须是正整数；引擎不预设本金。");
    }
    const floorCents = c.floorCents === undefined || c.floorCents === null ? null : c.floorCents;
    if (floorCents !== null && (!isInt(floorCents) || floorCents < 0)) errors.push("floorCents（保底线，单位分）必须是非负整数。");
    const yieldPct = c.cashAnnualYieldPct === undefined ? DEFAULTS.cashAnnualYieldPct : c.cashAnnualYieldPct;
    checkNumber(errors, "cashAnnualYieldPct", yieldPct, 0, 100);
    const maxEdgeGapDays = c.maxEdgeGapDays === undefined ? DEFAULTS.maxEdgeGapDays : c.maxEdgeGapDays;
    checkNumber(errors, "maxEdgeGapDays", maxEdgeGapDays, 0, 3660);
    const limitTolerancePct = c.limitTolerancePct === undefined ? DEFAULTS.limitTolerancePct : c.limitTolerancePct;
    checkNumber(errors, "limitTolerancePct", limitTolerancePct, 0, 5);

    const benchmarkSymbol = c.benchmarkSymbol === undefined ? scenario.benchmarks[0] : c.benchmarkSymbol;
    if (!classifySymbol(benchmarkSymbol).valid) errors.push("benchmarkSymbol 必须带交易所前缀（如 sh000001）。");

    swing.symbols.forEach(function (sym) {
      if (value.symbols.indexOf(sym) >= 0) errors.push(sym + " 同时出现在波段舱和价值舱：两舱物理隔离，严禁串舱。");
    });

    if (swing.symbols.length) {
      if (!isInt(swIn.budgetCents) || swIn.budgetCents <= 0) errors.push("swing.budgetCents（波段舱预算，单位分）必须是正整数。");
      if (!isInt(swIn.riskPerTradeCents) || swIn.riskPerTradeCents <= 0) errors.push("swing.riskPerTradeCents（单笔可承受亏损，单位分）必须是正整数。");
    }
    swing.budgetCents = isInt(swIn.budgetCents) && swIn.budgetCents > 0 ? swIn.budgetCents : 0;
    swing.riskPerTradeCents = isInt(swIn.riskPerTradeCents) && swIn.riskPerTradeCents > 0 ? swIn.riskPerTradeCents : 0;
    swing.maxPositionCents = swIn.maxPositionCents === undefined ? swing.budgetCents : swIn.maxPositionCents;
    if (!isInt(swing.maxPositionCents) || swing.maxPositionCents < 0) errors.push("swing.maxPositionCents（单票上限，单位分）必须是非负整数。");
    if (value.symbols.length && (!isInt(vaIn.budgetCents) || vaIn.budgetCents <= 0)) {
      errors.push("value.budgetCents（价值舱预算，单位分）必须是正整数。");
    }
    value.budgetCents = isInt(vaIn.budgetCents) && vaIn.budgetCents > 0 ? vaIn.budgetCents : 0;
    if (isInt(c.initialCapitalCents) && swing.budgetCents + value.budgetCents > c.initialCapitalCents) {
      errors.push("波段舱预算 + 价值舱预算（" + yuan(swing.budgetCents + value.budgetCents) + " 元）超过了初始总资金（" + yuan(c.initialCapitalCents) + " 元）。");
    }

    checkInteger(errors, "swing.maPeriod", swing.maPeriod, 2);
    checkInteger(errors, "swing.boxPeriod", swing.boxPeriod, 2);
    checkInteger(errors, "swing.pullbackLookback", swing.pullbackLookback, 1);
    checkNumber(errors, "swing.lowerBoxFrac", swing.lowerBoxFrac, 0, 1);
    checkNumber(errors, "swing.stopLossPct", swing.stopLossPct, 0.01, 99);
    checkNumber(errors, "swing.maFloorMult", swing.maFloorMult, 0.5, 1.5);
    checkNumber(errors, "crisis.dayDropPct", crisis.dayDropPct, 0.01, 100);
    checkNumber(errors, "crisis.cumDropPct", crisis.cumDropPct, 0.01, 100);
    checkInteger(errors, "crisis.cumDays", crisis.cumDays, 1);
    checkInteger(errors, "crisis.freezeDays", crisis.freezeDays, 0);
    checkNumber(errors, "value.tier2DropPct", value.tier2DropPct, 0.01, 99);
    checkNumber(errors, "value.tier3DropPct", value.tier3DropPct, 0.01, 99);
    checkInteger(errors, "value.minTierGapDays", value.minTierGapDays, 1);
    checkNumber(errors, "value.panicVolumeMult", value.panicVolumeMult, 0.01, 1000);
    checkNumber(errors, "value.panicDayDropPct", value.panicDayDropPct, 0, 99);
    checkInteger(errors, "value.volumeLookback", value.volumeLookback, 1);
    const w = value.tierWeightsPct;
    const weightsOk = w.length === 3 && w.every(function (x) { return isNum(x) && x > 0; }) && Math.abs(w[0] + w[1] + w[2] - 100) < 1e-6;
    if (!weightsOk) errors.push("value.tierWeightsPct 必须是三个正数且合计 100（默认 30 / 35 / 35）。");

    if (errors.length) return { cfg: null, errors: errors };
    return {
      errors: [],
      cfg: {
        initialCapitalCents: c.initialCapitalCents,
        floorCents: floorCents,
        cashSleeveCents: c.initialCapitalCents - swing.budgetCents - value.budgetCents,
        cashAnnualYieldPct: yieldPct,
        benchmarkSymbol: benchmarkSymbol,
        maxEdgeGapDays: maxEdgeGapDays,
        limitTolerancePct: limitTolerancePct,
        crisis: crisis,
        swing: swing,
        value: value,
        fees: feesDisabled(c.fees) ? false : (c.fees && typeof c.fees === "object" ? Object.assign({}, c.fees) : {}),
        limitPctBySymbol: c.limitPctBySymbol && typeof c.limitPctBySymbol === "object" ? Object.assign({}, c.limitPctBySymbol) : {},
        relistingDates: c.relistingDates && typeof c.relistingDates === "object" ? Object.assign({}, c.relistingDates) : {}
      }
    };
  }

  // ---------------------------------------------------------------------
  // 逐日回放
  // ---------------------------------------------------------------------
  function minBuyShares(symbol) {
    return /^sh68[89]/.test(symbol) ? 200 : LOT; // 科创板 200 股起买
  }

  /*
   * simulate(ctx, mode)：mode = { swing: bool, value: bool }。
   * 每个交易日的固定顺序：
   *   ① 闲置资金按自然日计息 → ② 用当日开盘价撮合此前收盘留下的挂单 → ③ 按当日收盘价估值、记净值
   *   → ④ 只用当日及之前的 K 线生成新信号，留到下一个交易日开盘执行。
   */
  function simulate(ctx, mode) {
    const cfg = ctx.cfg;
    const sw = cfg.swing;
    const va = cfg.value;
    const days = ctx.days;
    const swingSymbols = mode.swing ? sw.symbols : [];
    const valueSymbols = mode.value ? va.symbols : [];
    const tradables = swingSymbols.concat(valueSymbols);
    const cash = { cash: cfg.cashSleeveCents, swing: sw.budgetCents, value: va.budgetCents };
    const interest = { cash: 0, swing: 0, value: 0 };
    const out = {
      equityCurve: [], trades: [], decisions: [], events: [], triggers: [], roundTrips: [],
      frozenDays: 0, stuckLimitDownDays: 0, stuckSuspendedDays: 0, feeCents: 0,
      armedDate: null, interest: interest, cash: cash, swingState: {}, valueState: {}
    };
    const lastBar = {};
    const today = {};
    tradables.forEach(function (sym) { lastBar[sym] = ctx.series[sym].firstWindowIdx - 1; });
    swingSymbols.forEach(function (sym) {
      out.swingState[sym] = { shares: 0, entryPrice: null, entryDayIdx: -1, entryDate: null, costCents: 0, pendingEntry: null, pendingExit: null };
    });
    const perSymbolBudget = valueSymbols.length ? Math.floor(va.budgetCents / valueSymbols.length) : 0;
    const cumWeights = [va.tierWeightsPct[0], va.tierWeightsPct[0] + va.tierWeightsPct[1], 100];
    valueSymbols.forEach(function (sym) {
      out.valueState[sym] = { budgetCents: perSymbolBudget, tiersDone: 0, shares: 0, spentCents: 0, lastFillDayIdx: -1, lastFillBarIdx: -1, lastFillPrice: null, pending: null, fills: [] };
    });
    let lastTriggerDay = -1;
    let lastTriggerDate = null;

    function feeOf(side, symbol, grossCents, date) {
      if (!ctx.feesOn) return 0;
      const fee = calcFeesCents({ symbol: symbol, side: side, grossCents: grossCents, date: date, fees: cfg.fees, ledger: ctx.ledger }).feeCents;
      out.feeCents += fee;
      return fee;
    }

    function grossOf(price, shares) {
      return Math.round(price * shares * 100);
    }

    // 在 budgetCents 之内（含手续费）最多能买几手。
    function affordableLots(wantLots, price, budgetCents, symbol, date) {
      const lotGross = grossOf(price, LOT);
      let lots = Math.min(wantLots, Math.floor(budgetCents / lotGross));
      while (lots > 0) {
        const gross = grossOf(price, lots * LOT);
        const fee = ctx.feesOn ? calcFeesCents({ symbol: symbol, side: "BUY", grossCents: gross, date: date, fees: cfg.fees, ledger: ctx.ledger }).feeCents : 0;
        if (gross + fee <= budgetCents) break;
        lots--;
      }
      return Math.max(0, lots);
    }

    function openInfo(symbol, date) {
      const S = ctx.series[symbol];
      const bi = today[symbol];
      if (bi < 0) return { bar: null, bi: -1, tradable: false, lock: "NONE" };
      const b = S.bars[bi];
      const tradable = b.v > 0;
      const lock = tradable && bi > 0
        ? limitLockState(b, S.bars[bi - 1].c, limitPctFor(symbol, date, cfg.limitPctBySymbol), cfg.limitTolerancePct)
        : "NONE";
      return { bar: b, bi: bi, tradable: tradable, lock: lock };
    }

    function pushTrade(t) {
      t.seq = out.trades.length + 1;
      out.trades.push(t);
    }

    function pushEvent(date, pod, symbol, type, text) {
      out.events.push({ date: date, pod: pod, symbol: symbol, type: type, text: text });
    }

    function fillSwing(symbol, t, date) {
      const st = out.swingState[symbol];
      if (!st.pendingExit && !st.pendingEntry) return;
      const info = openInfo(symbol, date);
      if (st.pendingExit) {
        const ord = st.pendingExit;
        if (!info.tradable) {
          ord.stuckSuspendedDays++;
          out.stuckSuspendedDays++;
          pushEvent(date, "SWING", symbol, "SELL_STUCK_SUSPENDED", symbol + " 当日停牌（没有 K 线或成交量为 0），" + ord.signalDate + " 的卖出指令顺延。");
          return;
        }
        if (info.lock === "LIMIT_DOWN_LOCKED") {
          ord.stuckLimitDownDays++;
          out.stuckLimitDownDays++;
          pushEvent(date, "SWING", symbol, "SELL_STUCK_LIMIT_DOWN", symbol + " 一字跌停（全天只有 " + px(info.bar.c) + " 元一个价），" + ord.signalDate + " 的卖出指令无法成交，顺延。");
          return;
        }
        if (st.entryDayIdx >= t) return; // T+1：当日买入的股份当日不可卖
        const price = info.bar.o;
        const gross = grossOf(price, st.shares);
        const fee = feeOf("SELL", symbol, gross, date);
        const net = gross - fee;
        const pnl = net - st.costCents;
        cash.swing += net;
        pushTrade({
          seq: 0, pod: "SWING", symbol: symbol, side: "SELL", signalDate: ord.signalDate, date: date, price: price, shares: st.shares,
          grossCents: gross, feeCents: fee, netCents: net, reason: ord.reason,
          reasonText: ord.text + " 实际在 " + date + " 开盘 " + px(price) + " 元卖出" +
            (ord.stuckLimitDownDays + ord.stuckSuspendedDays > 0 ? "（期间一字跌停 " + ord.stuckLimitDownDays + " 天、停牌 " + ord.stuckSuspendedDays + " 天卖不出）" : "") + "。",
          tier: null, stuckLimitDownDays: ord.stuckLimitDownDays, stuckSuspendedDays: ord.stuckSuspendedDays, pnlCents: pnl
        });
        out.roundTrips.push({
          symbol: symbol, entryDate: st.entryDate, exitDate: date, entryPrice: st.entryPrice, exitPrice: price, shares: st.shares,
          pnlCents: pnl, pnlPct: st.costCents > 0 ? r4(pnl / st.costCents * 100) : null, exitReason: ord.reason,
          holdingDays: t - st.entryDayIdx, stuckLimitDownDays: ord.stuckLimitDownDays, stuckSuspendedDays: ord.stuckSuspendedDays
        });
        st.shares = 0;
        st.entryPrice = null;
        st.entryDayIdx = -1;
        st.entryDate = null;
        st.costCents = 0;
        st.pendingExit = null;
        return;
      }
      // 入场指令只在信号后的第一个交易日有效，买不进就作废。
      const ord = st.pendingEntry;
      st.pendingEntry = null;
      if (!info.tradable) {
        pushEvent(date, "SWING", symbol, "ENTRY_CANCELLED_SUSPENDED", symbol + " 当日停牌，" + ord.signalDate + " 的入场信号作废。");
        return;
      }
      if (info.lock === "LIMIT_UP_LOCKED") {
        pushEvent(date, "SWING", symbol, "ENTRY_CANCELLED_LIMIT_UP", symbol + " 一字涨停（" + px(info.bar.c) + " 元）买不进，" + ord.signalDate + " 的入场信号作废。");
        return;
      }
      const price = info.bar.o;
      if (price < ord.stopLine - EPS) {
        pushEvent(date, "SWING", symbol, "ENTRY_CANCELLED_GAP_BELOW_STOP", symbol + " 开盘 " + px(price) + " 元已低于 " + sw.maFloorMult + "×MA" + sw.maPeriod + " = " + px(ord.stopLine) + " 元，" + ord.signalDate + " 的入场信号作废。");
        return;
      }
      const lotGross = grossOf(price, LOT);
      const riskPerLotCents = price * LOT * 100 * sw.stopLossPct / 100;
      let lots = Math.floor(sw.riskPerTradeCents / riskPerLotCents + EPS);
      lots = Math.min(lots, Math.floor(sw.maxPositionCents / lotGross + EPS));
      lots = affordableLots(lots, price, cash.swing, symbol, date);
      const shares = lots * LOT;
      if (shares < minBuyShares(symbol)) {
        pushEvent(date, "SWING", symbol, "ENTRY_CANCELLED_NO_LOT", symbol + " 开盘 " + px(price) + " 元，按风险预算、单票上限和舱内现金算下来不足最小买入单位，" + ord.signalDate + " 的入场信号作废。");
        return;
      }
      const gross = grossOf(price, shares);
      const fee = feeOf("BUY", symbol, gross, date);
      cash.swing -= gross + fee;
      st.shares = shares;
      st.entryPrice = price;
      st.entryDayIdx = t;
      st.entryDate = date;
      st.costCents = gross + fee;
      pushTrade({
        seq: 0, pod: "SWING", symbol: symbol, side: "BUY", signalDate: ord.signalDate, date: date, price: price, shares: shares,
        grossCents: gross, feeCents: fee, netCents: -(gross + fee), reason: ord.reason,
        reasonText: ord.text + " 按单笔风险 " + yuan(sw.riskPerTradeCents) + " 元 ÷ 每股止损距离 " + px(price * sw.stopLossPct / 100) + " 元定仓，开盘 " + px(price) + " 元买入 " + shares + " 股。",
        tier: null, stuckLimitDownDays: 0, stuckSuspendedDays: 0, pnlCents: null
      });
    }

    function fillValue(symbol, t, date) {
      const vs = out.valueState[symbol];
      if (!vs.pending) return;
      const info = openInfo(symbol, date);
      const ord = vs.pending;
      if (!info.tradable) {
        pushEvent(date, "VALUE_CRISIS", symbol, "BUY_DEFERRED_SUSPENDED", symbol + " 当日停牌，第 " + ord.tier + " 档买入顺延。");
        return;
      }
      if (info.lock === "LIMIT_UP_LOCKED") {
        pushEvent(date, "VALUE_CRISIS", symbol, "BUY_DEFERRED_LIMIT_UP", symbol + " 一字涨停买不进，第 " + ord.tier + " 档买入顺延。");
        return;
      }
      vs.pending = null;
      const price = info.bar.o;
      // 用“累计目标”控制额度：三档累计不超过预算的 30% / 65% / 100%，上一档因整手取整没花完的额度滚到下一档。
      const cumTarget = ord.tier === 3 ? vs.budgetCents : Math.floor(vs.budgetCents * cumWeights[ord.tier - 1] / 100);
      const room = Math.max(0, Math.min(cumTarget - vs.spentCents, cash.value));
      const lots = affordableLots(Math.floor(room / grossOf(price, LOT)), price, room, symbol, date);
      const shares = lots * LOT;
      vs.tiersDone = ord.tier;
      vs.lastFillDayIdx = t;
      vs.lastFillBarIdx = info.bi;
      vs.lastFillPrice = price;
      if (shares < minBuyShares(symbol)) {
        vs.fills.push({ tier: ord.tier, signalDate: ord.signalDate, date: date, price: price, shares: 0, grossCents: 0, feeCents: 0, reason: ord.reason });
        pushEvent(date, "VALUE_CRISIS", symbol, "TIER_NO_LOT", symbol + " 第 " + ord.tier + " 档可用额度 " + yuan(room) + " 元，开盘 " + px(price) + " 元买不起最小买入单位；本档记为已执行（0 股），额度滚入下一档。");
        return;
      }
      const gross = grossOf(price, shares);
      const fee = feeOf("BUY", symbol, gross, date);
      cash.value -= gross + fee;
      vs.shares += shares;
      vs.spentCents += gross + fee;
      vs.fills.push({ tier: ord.tier, signalDate: ord.signalDate, date: date, price: price, shares: shares, grossCents: gross, feeCents: fee, reason: ord.reason });
      pushTrade({
        seq: 0, pod: "VALUE_CRISIS", symbol: symbol, side: "BUY", signalDate: ord.signalDate, date: date, price: price, shares: shares,
        grossCents: gross, feeCents: fee, netCents: -(gross + fee), reason: ord.reason,
        reasonText: ord.text + " 开盘 " + px(price) + " 元买入 " + shares + " 股，本标的累计动用 " + yuan(vs.spentCents) + " / " + yuan(vs.budgetCents) + " 元。",
        tier: ord.tier, stuckLimitDownDays: 0, stuckSuspendedDays: 0, pnlCents: null
      });
    }

    function stockValue(symbols, stateMap) {
      let total = 0;
      symbols.forEach(function (sym) {
        const shares = stateMap[sym].shares;
        if (shares > 0) total += grossOf(ctx.series[sym].bars[lastBar[sym]].c, shares);
      });
      return total;
    }

    function signalSwing(symbol, t, date, frozen) {
      const st = out.swingState[symbol];
      const bi = today[symbol];
      if (bi < 0) return;
      const bars = ctx.series[symbol].bars;
      const b = bars[bi];
      if (st.shares > 0) {
        if (st.pendingExit) return;
        const stopPrice = st.entryPrice * (1 - sw.stopLossPct / 100);
        let reason = null;
        let text = "";
        if (b.c <= stopPrice + EPS) {
          reason = "STOP_LOSS";
          text = date + " 收盘 " + px(b.c) + " 元，低于成本 " + px(st.entryPrice) + " 元的 -" + sw.stopLossPct + "% 止损线 " + px(stopPrice) + " 元。";
        } else if (bi >= sw.maPeriod - 1) {
          const line = sw.maFloorMult * meanOf(bars, bi - sw.maPeriod + 1, bi, "c");
          if (b.c < line - EPS) {
            reason = "BREAK_MA_FLOOR";
            text = date + " 收盘 " + px(b.c) + " 元，跌破 " + sw.maFloorMult + "×MA" + sw.maPeriod + " = " + px(line) + " 元。";
          }
        }
        if (reason) {
          st.pendingExit = { signalDate: date, reason: reason, text: text, stuckLimitDownDays: 0, stuckSuspendedDays: 0 };
          out.decisions.push({ date: date, pod: "SWING", symbol: symbol, action: "EXIT", reason: reason, tier: null, text: text + " 下一个能成交的交易日开盘卖出。" });
        }
        return;
      }
      if (st.pendingEntry) return;
      const sig = swingEntrySignal(bars, bi, sw);
      if (!sig.signal) return;
      const text = date + " 收盘 " + px(b.c) + " 元收阳站回 MA" + sw.maPeriod + "（" + px(sig.ma) + " 元），此前 " + sw.pullbackLookback + " 根最低 " + px(sig.pullbackLow) +
        " 元回踩到 " + sw.boxPeriod + " 日箱体下沿区（" + px(sig.pullbackThreshold) + " 元以内）。";
      if (frozen && cfg.crisis.freezeSwingEntries) {
        out.decisions.push({
          date: date, pod: "SWING", symbol: symbol, action: "ENTRY_FROZEN", reason: "CRISIS_FREEZE", tier: null,
          text: text + " 但基准 " + cfg.benchmarkSymbol + " 在 " + lastTriggerDate + " 触发危机条件，触发日及其后 " + cfg.crisis.freezeDays + " 个交易日冻结波段新开仓，本次不买。"
        });
        return;
      }
      st.pendingEntry = { signalDate: date, reason: sig.reason, stopLine: sw.maFloorMult * sig.ma, text: text };
      out.decisions.push({ date: date, pod: "SWING", symbol: symbol, action: "ENTRY", reason: sig.reason, tier: null, text: text + " 下一个交易日开盘买入。" });
    }

    function queueTier(symbol, date, tier, reason, text) {
      out.valueState[symbol].pending = { tier: tier, signalDate: date, reason: reason, text: text };
      out.decisions.push({ date: date, pod: "VALUE_CRISIS", symbol: symbol, action: "TIER_BUY", reason: reason, tier: tier, text: text + " 下一个能成交的交易日开盘买入第 " + tier + " 档。" });
    }

    function signalValue(symbol, t, date) {
      const vs = out.valueState[symbol];
      if (vs.pending || vs.tiersDone < 1 || vs.tiersDone >= 3) return;
      // 两档成交日至少相隔 minTierGapDays 个交易日（最小为 1，因此同一天不可能成交两档）。
      if (t + 1 - vs.lastFillDayIdx < va.minTierGapDays) return;
      const bi = today[symbol];
      if (bi < 0) return;
      const S = ctx.series[symbol];
      const b = S.bars[bi];
      if (vs.tiersDone === 1) {
        const line = vs.lastFillPrice * (1 - va.tier2DropPct / 100);
        if (b.c <= line + EPS) {
          queueTier(symbol, date, 2, "TIER2_PRICE_DROP", date + " 收盘 " + px(b.c) + " 元，较第 1 档成交价 " + px(vs.lastFillPrice) + " 元再跌满 " + va.tier2DropPct + "%（" + px(line) + " 元）。");
        } else if (isPanicVolumeDay(S.bars, bi, va)) {
          queueTier(symbol, date, 2, "TIER2_PANIC_VOLUME", date + " 收盘 " + px(b.c) + " 元，当日跌幅不小于 " + va.panicDayDropPct + "% 且成交量达到前 " + va.volumeLookback + " 日均量的 " + va.panicVolumeMult + " 倍以上（恐慌放量日）。");
        }
        return;
      }
      const line3 = vs.lastFillPrice * (1 - va.tier3DropPct / 100);
      if (b.c <= line3 + EPS) {
        queueTier(symbol, date, 3, "TIER3_PRICE_DROP", date + " 收盘 " + px(b.c) + " 元，较第 2 档成交价 " + px(vs.lastFillPrice) + " 元再跌满 " + va.tier3DropPct + "%（" + px(line3) + " 元）。");
        return;
      }
      const wk = weeklyStabilised(S.bars, S.dayNums, bi, vs.lastFillBarIdx);
      if (wk) {
        queueTier(symbol, date, 3, "TIER3_WEEKLY_STABILISE", "第 2 档成交后的首个完整周（截至 " + wk.weekEndDate + "）周收盘 " + px(wk.weekClose) + " 元高于上一周的 " + px(wk.prevWeekClose) + " 元，且周最低 " + px(wk.weekLow) + " 元没有再创新低，周线止跌企稳。");
      }
    }

    for (let t = 0; t < days.length; t++) {
      const date = days[t];

      // ① 闲置资金计息（默认年化 0，不计）
      if (t > 0 && cfg.cashAnnualYieldPct > 0) {
        const gapDays = ctx.dayNums[t] - ctx.dayNums[t - 1];
        ["cash", "swing", "value"].forEach(function (k) {
          const add = Math.round(cash[k] * cfg.cashAnnualYieldPct * gapDays / 36500);
          cash[k] += add;
          interest[k] += add;
        });
      }

      tradables.forEach(function (sym) {
        const bi = ctx.series[sym].indexByDate[date];
        today[sym] = bi === undefined ? -1 : bi;
        if (bi !== undefined) lastBar[sym] = bi;
      });

      // ② 开盘撮合
      swingSymbols.forEach(function (sym) { fillSwing(sym, t, date); });
      valueSymbols.forEach(function (sym) { fillValue(sym, t, date); });

      // ③ 收盘估值
      const swingStock = stockValue(swingSymbols, out.swingState);
      const valueStock = stockValue(valueSymbols, out.valueState);
      const swingEquity = cash.swing + swingStock;
      const valueEquity = cash.value + valueStock;
      out.equityCurve.push({
        date: date,
        totalCents: cash.cash + swingEquity + valueEquity,
        cashCents: cash.cash,
        swingCents: swingEquity,
        valueCents: valueEquity,
        stockCents: swingStock + valueStock
      });

      // ④ 收盘后的信号（只读当日及之前的 K 线）
      const trig = crisisTriggerAt(ctx.benchBars, ctx.benchIdx[t], cfg.crisis);
      if (trig) {
        out.triggers.push({ date: date, reasons: trig.reasons, dayChangePct: trig.dayChangePct, cumChangePct: trig.cumChangePct });
        lastTriggerDay = t;
        lastTriggerDate = date;
      }
      const frozen = lastTriggerDay >= 0 && t - lastTriggerDay <= cfg.crisis.freezeDays;
      if (frozen && cfg.crisis.freezeSwingEntries) out.frozenDays++;

      swingSymbols.forEach(function (sym) { signalSwing(sym, t, date, frozen); });

      if (valueSymbols.length) {
        if (out.armedDate === null) {
          if (trig) {
            out.armedDate = date;
            const why = "基准 " + cfg.benchmarkSymbol + " 在 " + date + " 触发危机条件（单日 " + trig.dayChangePct + "%" +
              (trig.cumChangePct === null ? "" : "，" + cfg.crisis.cumDays + " 日累计 " + trig.cumChangePct + "%") + "），价值舱启动。";
            valueSymbols.forEach(function (sym) { queueTier(sym, date, 1, "TIER1_CRISIS_TRIGGER", why); });
          }
        } else {
          valueSymbols.forEach(function (sym) { signalValue(sym, t, date); });
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------
  // 结果整理
  // ---------------------------------------------------------------------
  function floorCheck(curve, floorCents) {
    let minTotal = null;
    let minDate = null;
    let firstBreach = null;
    let breachDays = 0;
    curve.forEach(function (rowItem) {
      if (minTotal === null || rowItem.totalCents < minTotal) {
        minTotal = rowItem.totalCents;
        minDate = rowItem.date;
      }
      if (floorCents !== null && rowItem.totalCents < floorCents) {
        breachDays++;
        if (firstBreach === null) firstBreach = rowItem.date;
      }
    });
    if (floorCents === null) {
      return { checked: false, floorCents: null, breached: null, firstBreachDate: null, breachDays: null, minTotalCents: minTotal, minTotalDate: minDate, minHeadroomCents: null };
    }
    return {
      checked: true,
      floorCents: floorCents,
      breached: breachDays > 0,
      firstBreachDate: firstBreach,
      breachDays: breachDays,
      minTotalCents: minTotal,
      minTotalDate: minDate,
      minHeadroomCents: minTotal - floorCents
    };
  }

  function comparisonRow(mode, label, sim, floorCents) {
    const sum = summarizeCurve(sim.equityCurve, "totalCents");
    const fl = floorCheck(sim.equityCurve, floorCents);
    return {
      mode: mode,
      label: label,
      endCents: sum.endValue,
      returnPct: sum.returnPct,
      maxDrawdownPct: sum.maxDrawdown.depthPct,
      maxDrawdownPeakDate: sum.maxDrawdown.peakDate,
      maxDrawdownTroughDate: sum.maxDrawdown.troughDate,
      worstDayPct: sum.worstDay ? sum.worstDay.retPct : null,
      worstDayDate: sum.worstDay ? sum.worstDay.date : null,
      floorBreached: fl.breached,
      floorBreachDate: fl.firstBreachDate,
      tradeCount: sim.trades.length,
      stuckLimitDownDays: sim.stuckLimitDownDays
    };
  }

  function openPositions(ctx, symbols, stateMap) {
    const out = [];
    symbols.forEach(function (sym) {
      const st = stateMap[sym];
      if (!st || st.shares <= 0) return;
      const S = ctx.series[sym];
      const lastClose = S.bars[S.lastWindowIdx].c;
      const marketValue = Math.round(lastClose * st.shares * 100);
      const cost = st.costCents !== undefined ? st.costCents : st.spentCents;
      out.push({ symbol: sym, shares: st.shares, costCents: cost, lastClose: lastClose, marketValueCents: marketValue, unrealisedPnlCents: marketValue - cost });
    });
    return out;
  }

  function pendingOrders(sim) {
    const out = [];
    Object.keys(sim.swingState).forEach(function (sym) {
      const st = sim.swingState[sym];
      if (st.pendingExit) out.push({ pod: "SWING", symbol: sym, side: "SELL", signalDate: st.pendingExit.signalDate, reason: st.pendingExit.reason });
      if (st.pendingEntry) out.push({ pod: "SWING", symbol: sym, side: "BUY", signalDate: st.pendingEntry.signalDate, reason: st.pendingEntry.reason });
    });
    Object.keys(sim.valueState).forEach(function (sym) {
      const vs = sim.valueState[sym];
      if (vs.pending) out.push({ pod: "VALUE_CRISIS", symbol: sym, side: "BUY", signalDate: vs.pending.signalDate, reason: vs.pending.reason });
    });
    return out;
  }

  function buildCaveats(scenario, cfg, dataSources, feeSource) {
    const c = [];
    c.push("本结果完全由调用方送入的日线计算；引擎不内置任何历史行情，也不会补造缺失的 K 线。");
    if (!dataSources.length) c.push("调用方未声明数据来源（dataSources 为空），本结果不能当作历史事实引用。");
    if (scenario.custom) c.push("本次是自定义窗口（" + scenario.start + " ~ " + scenario.end + "），不属于内置的四个历史场景。");
    c.push("个股按前复权（qfq）价格回放：复权价不等于当年的真实成交价，按复权价折算的整手股数和手续费会有偏差。");
    c.push("成交假设：t 日收盘出信号，t+1 日开盘价成交，未计滑点和冲击成本；一字跌停日卖不出、一字涨停日买不进，其余情况都按开盘价全部成交。");
    if (feeSource === "LanShuLedger") {
      c.push("已计入手续费：佣金和过户费按 LanShuLedger 的现行默认费率（佣金万 2.5、最低 5 元）估算，没有还原当年的实际佣金；卖出印花税按成交日取 0.1%（2023-08-28 之前）或 0.05%；调用方在 fees 里传入的费率优先。");
    } else if (feeSource === "disabled") {
      c.push("调用方关闭了手续费（fees: false），佣金、印花税、过户费都没有计入，结果偏乐观。");
    } else {
      c.push("没有找到 LanShuLedger 账本模块，本次未计佣金、印花税和过户费，结果偏乐观。");
    }
    c.push("幸存者偏差：标的清单是调用方按今天的名单给的，当年已退市、被 ST 或基本面变坏的公司不在其中，结果偏乐观。");
    c.push("机械规则不等于人工执行：回放里没有犹豫、提前割肉或临时加仓，真实操作的结果可能更差，也可能更好。");
    c.push("波段舱只模拟“回踩箱体下沿后收阳站回 MA" + cfg.swing.maPeriod + " 入场、-" + cfg.swing.stopLossPct + "% 或收盘跌破 " + cfg.swing.maFloorMult + "×MA" + cfg.swing.maPeriod + " 离场”，没有模拟箱体上沿分批止盈和连续止损后的冷静期。");
    c.push("价值舱没有接入估值和基本面数据：第 1 档用基准指数的危机触发代替“进入低估击球区”，基本面证伪止损无法用价格模拟，所以窗口内只买不卖。");
    c.push("危机条件只看基准 " + cfg.benchmarkSymbol + " 的跌幅（单日不小于 " + cfg.crisis.dayDropPct + "%，或 " + cfg.crisis.cumDays + " 日累计不小于 " + cfg.crisis.cumDropPct + "%），没有接入跌停家数、波动率指数等其他定性条件。");
    c.push("保底线只按每日收盘净值核对，没有检查盘中最低点；盘中实际可能更早跌破。");
    if (cfg.cashAnnualYieldPct > 0) {
      c.push("闲置资金（现金底仓和两舱未动用的预算）按调用方给定的年化 " + cfg.cashAnnualYieldPct + "% 逐自然日计息并滚入本金。");
    } else {
      c.push("闲置资金利率按 0 计：调用方没有提供年化收益率，引擎不假设任何利率。");
    }
    c.push("涨跌停幅度按板块推断（主板 10%，科创板 20%，创业板 " + CHINEXT_20PCT_FROM + " 起 20%、此前 10%，北交所 30%）；ST 股的 5% 需要调用方用 limitPctBySymbol 指定，否则一字板可能识别不到。");
    c.push("停牌日（没有 K 线或成交量为 0）按最近一个收盘价估值，挂单顺延；窗口结束时还没卖出的持仓按最后收盘价计入净值，没有做清仓。");
    return c;
  }

  function copyDataSources(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (x) { return x && typeof x === "object" ? Object.assign({}, x) : x; });
  }

  /**
   * replayDualPod({ scenarioId | scenario, bars: { [symbol]: Bar[] }, config, dataSources? }) -> result
   *
   * result.status:
   *   "needs_data"     缺 K 线：required / missing 列出每个标的要取的日期范围，绝不合成数据；
   *   "invalid_config" 配置或场景不合法：errors[]；
   *   "invalid_data"   K 线体检不过：validation[symbol]；
   *   "ok"             回放完成：equityCurve / trades / decisions / events / drawdown / stats / floor / stuck /
   *                    crisis / pods / benchmarks / comparison / fees / barCounts / dataSources / caveats。
   *
   * config（金额单位：分）：
   *   initialCapitalCents（必填）、floorCents、cashAnnualYieldPct（默认 0）、benchmarkSymbol（默认场景第一个基准）、
   *   swing { symbols, budgetCents, riskPerTradeCents, maxPositionCents, …DEFAULTS.swing }、
   *   value { symbols, budgetCents, …DEFAULTS.value }、crisis { …DEFAULTS.crisis }、
   *   fees（false 关闭，或费率覆盖对象）、limitPctBySymbol、relistingDates { symbol: [date] }、maxEdgeGapDays、ledger。
   *   现金底仓 = initialCapitalCents - swing.budgetCents - value.budgetCents；三块资金互不挪用。
   */
  function replayDualPod(input) {
    const inp = input || {};
    const sres = resolveScenario(inp.scenario !== undefined ? inp.scenario : inp.scenarioId);
    if (sres.errors.length) {
      return { status: "invalid_config", ok: false, version: VERSION, errors: sres.errors, message: sres.errors.join(" ") };
    }
    const scenario = sres.scenario;
    const cres = resolveConfig(inp.config, scenario);
    if (cres.errors.length) {
      return { status: "invalid_config", ok: false, version: VERSION, scenario: scenario, errors: cres.errors, message: cres.errors.join(" ") };
    }
    const cfg = cres.cfg;
    const dataSources = copyDataSources(inp.dataSources);
    const symbols = uniqueList(scenario.benchmarks.concat([cfg.benchmarkSymbol], cfg.swing.symbols, cfg.value.symbols));
    const required = symbols.map(function (sym) { return requestItem(scenario, sym); });
    const barsIn = inp.bars && typeof inp.bars === "object" ? inp.bars : {};
    const missing = required.filter(function (r) {
      const b = barsIn[r.symbol];
      return b === undefined || b === null || (Array.isArray(b) && b.length === 0);
    });
    if (missing.length) {
      return {
        status: "needs_data",
        ok: false,
        version: VERSION,
        scenario: scenario,
        required: required,
        missing: missing,
        dataSources: dataSources,
        message: "缺少 " + missing.length + " 个标的的日线数据，引擎不会用模拟数据代替；请按 missing 列表取到真实 K 线后重试。"
      };
    }

    // 体检：任何一个标的不合格都整体拒绝。
    const validation = {};
    let allOk = true;
    required.forEach(function (r) {
      validation[r.symbol] = validateBars(barsIn[r.symbol], {
        symbol: r.symbol,
        start: r.start,
        end: r.end,
        warmupStart: r.warmupStart,
        relistingDates: cfg.relistingDates[r.symbol],
        maxEdgeGapDays: cfg.maxEdgeGapDays
      });
      if (!validation[r.symbol].ok) allOk = false;
    });
    const benchReport = validation[cfg.benchmarkSymbol];
    if (benchReport.ok) {
      const calendar = {};
      barsIn[cfg.benchmarkSymbol].forEach(function (b) {
        const d = barDate(b);
        if (d >= scenario.start) calendar[d] = true;
      });
      if (benchReport.coverage.inWindowCount < 2) {
        benchReport.ok = false;
        benchReport.status = "invalid";
        benchReport.errorCount++;
        benchReport.errors.push({ code: "too_few_bars", index: null, date: null, message: "基准在窗口内不足 2 根 K 线，无法回放。" });
        allOk = false;
      }
      required.forEach(function (r) {
        const rep = validation[r.symbol];
        if (r.symbol === cfg.benchmarkSymbol || !rep.ok) return;
        barsIn[r.symbol].forEach(function (b, i) {
          const d = barDate(b);
          if (d >= scenario.start && !calendar[d]) {
            rep.ok = false;
            rep.status = "invalid";
            rep.errorCount++;
            if (rep.errors.length < MAX_REPORTED_ERRORS) {
              rep.errors.push({ code: "calendar_mismatch", index: i, date: d, message: r.symbol + " 在 " + d + " 有 K 线，但基准 " + cfg.benchmarkSymbol + " 当天没有交易，两份数据的交易日历对不上。" });
            }
            allOk = false;
          }
        });
      });
    }
    if (!allOk) {
      const badList = required.filter(function (r) { return !validation[r.symbol].ok; }).map(function (r) { return r.symbol + "（" + validation[r.symbol].status + "）"; });
      return {
        status: "invalid_data",
        ok: false,
        version: VERSION,
        scenario: scenario,
        validation: validation,
        dataSources: dataSources,
        message: "K 线体检未通过：" + badList.join("、") + "。引擎不修补数据，请修正来源后重试。"
      };
    }

    // 整理成内部序列（拷贝一份，不改调用方的数组）。
    const series = {};
    const barCounts = {};
    symbols.forEach(function (sym) {
      const bars = barsIn[sym].map(function (b) { return { d: barDate(b), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; });
      const indexByDate = {};
      const dayNums = [];
      let firstWindowIdx = -1;
      bars.forEach(function (b, i) {
        indexByDate[b.d] = i;
        dayNums.push(isoToDayNumber(b.d));
        if (firstWindowIdx < 0 && b.d >= scenario.start) firstWindowIdx = i;
      });
      series[sym] = { bars: bars, indexByDate: indexByDate, dayNums: dayNums, firstWindowIdx: firstWindowIdx, lastWindowIdx: bars.length - 1 };
      const cov = validation[sym].coverage;
      barCounts[sym] = { total: cov.count, inWindow: cov.inWindowCount, warmup: cov.warmupCount, firstDate: cov.firstDate, lastDate: cov.lastDate };
    });
    const bench = series[cfg.benchmarkSymbol];
    const days = [];
    const dayNumsOfDays = [];
    const benchIdx = [];
    for (let i = bench.firstWindowIdx; i < bench.bars.length; i++) {
      days.push(bench.bars[i].d);
      dayNumsOfDays.push(bench.dayNums[i]);
      benchIdx.push(i);
    }

    const ledger = feesDisabled(cfg.fees) ? null : resolveLedger(inp.config ? inp.config.ledger : null);
    const feeSource = feesDisabled(cfg.fees) ? "disabled" : (ledger ? "LanShuLedger" : "unavailable");
    const ctx = {
      cfg: cfg, series: series, days: days, dayNums: dayNumsOfDays, benchBars: bench.bars, benchIdx: benchIdx,
      ledger: ledger, feesOn: feeSource === "LanShuLedger"
    };

    const dual = simulate(ctx, { swing: true, value: true });
    const swingOnly = simulate(ctx, { swing: true, value: false });
    const cashOnly = simulate(ctx, { swing: false, value: false });
    const curve = dual.equityCurve;
    const lastRow = curve[curve.length - 1];

    const tiers = {};
    cfg.value.symbols.forEach(function (sym) { tiers[sym] = dual.valueState[sym].fills; });

    const benchmarkStats = uniqueList(scenario.benchmarks.concat([cfg.benchmarkSymbol])).map(function (sym) {
      const S = series[sym];
      const closeCurve = S.bars.slice(S.firstWindowIdx).map(function (b) { return { date: b.d, value: b.c }; });
      const sum = summarizeCurve(closeCurve);
      return { symbol: sym, firstDate: sum.startDate, lastDate: sum.endDate, bars: sum.points, returnPct: sum.returnPct, maxDrawdown: sum.maxDrawdown, worstDay: sum.worstDay };
    });

    return {
      status: "ok",
      ok: true,
      version: VERSION,
      scenario: scenario,
      benchmarkSymbol: cfg.benchmarkSymbol,
      dataSources: dataSources,
      barCounts: barCounts,
      validation: validation,
      tradingDays: days.length,
      firstDate: days[0],
      lastDate: days[days.length - 1],
      config: cfg,
      equityCurve: curve,
      trades: dual.trades,
      decisions: dual.decisions,
      events: dual.events,
      pendingAtEnd: pendingOrders(dual),
      drawdown: {
        total: maxDrawdown(curve, "totalCents"),
        cash: maxDrawdown(curve, "cashCents"),
        swing: maxDrawdown(curve, "swingCents"),
        value: maxDrawdown(curve, "valueCents")
      },
      stats: {
        total: summarizeCurve(curve, "totalCents"),
        cash: summarizeCurve(curve, "cashCents"),
        swing: summarizeCurve(curve, "swingCents"),
        value: summarizeCurve(curve, "valueCents")
      },
      floor: floorCheck(curve, cfg.floorCents),
      stuck: { limitDownDays: dual.stuckLimitDownDays, suspendedDays: dual.stuckSuspendedDays },
      crisis: {
        benchmarkSymbol: cfg.benchmarkSymbol,
        triggers: dual.triggers,
        firstTriggerDate: dual.triggers.length ? dual.triggers[0].date : null,
        frozenDays: dual.frozenDays
      },
      pods: {
        cash: { startCents: cfg.cashSleeveCents, endCents: lastRow.cashCents, interestCents: dual.interest.cash },
        swing: {
          enabled: cfg.swing.symbols.length > 0,
          symbols: cfg.swing.symbols.slice(),
          budgetCents: cfg.swing.budgetCents,
          endCents: lastRow.swingCents,
          interestCents: dual.interest.swing,
          roundTrips: dual.roundTrips,
          openPositions: openPositions(ctx, cfg.swing.symbols, dual.swingState)
        },
        value: {
          enabled: cfg.value.symbols.length > 0,
          symbols: cfg.value.symbols.slice(),
          budgetCents: cfg.value.budgetCents,
          endCents: lastRow.valueCents,
          interestCents: dual.interest.value,
          armedDate: dual.armedDate,
          tiers: tiers,
          openPositions: openPositions(ctx, cfg.value.symbols, dual.valueState)
        }
      },
      benchmarks: benchmarkStats,
      comparison: [
        comparisonRow("swing_only", "只运行波段舱（价值舱预算留作现金）", swingOnly, cfg.floorCents),
        comparisonRow("dual_pod", "双舱（波段舱 + 价值舱）", dual, cfg.floorCents),
        comparisonRow("cash_only", "全部留作现金", cashOnly, cfg.floorCents)
      ],
      fees: { enabled: feeSource === "LanShuLedger", source: feeSource, totalFeeCents: dual.feeCents },
      caveats: buildCaveats(scenario, cfg, dataSources, feeSource)
    };
  }

  return {
    VERSION: VERSION,
    SCENARIOS: SCENARIOS,
    DEFAULTS: DEFAULTS,
    JUMP_LIMIT_PCT: JUMP_LIMIT_PCT,
    WARMUP_CALENDAR_DAYS: WARMUP_CALENDAR_DAYS,
    STAMP_DUTY_SCHEDULE: STAMP_DUTY_SCHEDULE,
    REASON_LABELS: REASON_LABELS,
    getScenario: getScenario,
    classifySymbol: classifySymbol,
    limitPctFor: limitPctFor,
    limitLockState: limitLockState,
    buildDataRequest: buildDataRequest,
    validateBars: validateBars,
    dailyReturns: dailyReturns,
    maxDrawdown: maxDrawdown,
    worstDay: worstDay,
    daysUnderWater: daysUnderWater,
    rollingStats: rollingStats,
    summarizeCurve: summarizeCurve,
    detectCrisisTriggers: detectCrisisTriggers,
    swingEntrySignal: swingEntrySignal,
    calcFeesCents: calcFeesCents,
    replayDualPod: replayDualPod
  };
});
