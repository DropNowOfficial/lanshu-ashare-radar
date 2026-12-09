"use strict";
(function (root, factory) {
  const api = factory();
  root.GuanChaoValueAnchor = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  /* 观潮 v4.1 — 价值定价锚引擎（GC-18 / 交接文档 5.3 节 + 5.4 节方向二）
   *
   * 内容：沪深300 ERP 温度计、股东真实回报率、伪低估价值陷阱识别、净现金安全垫、
   *       A+H 折价与税后股息率对照、皇冠白名单筛选、价值舱“够不够便宜”闸门、塔勒布杠铃配平器。
   *
   * 零伪造约定：
   * 1. 本文件只有计算器、数据结构和筛选规则，不内嵌任何公司的财务数字、估值、股息率或股价。
   *    全部数值由调用方在运行时传入（边缘数据管道或用户手填）。
   * 2. 任何一项输入缺失或不是有限数字，对应结果一律返回 null，并在 missing 里写明缺哪一项；
   *    数字存在但不在合理范围（如市值 ≤ 0）写进 invalid。绝不估算、绝不用 0 顶替。
   * 3. 每个结果对象原样带回输入里的 asOf / source / stale，方便界面标注数据日期与来源。
   *    asOf / source 可以是字符串，也可以是按字段分别给出的对象（多个数据源时），本模块不解析、只透传。
   * 4. 唯一内嵌的市场常数是交接文档写明的两个数（见 HANDOFF_BASELINE），带日期并标记为非实时。
   * 5. 各类阈值（白名单门槛、陷阱规则、提醒线、税率假设）都是“规则参数”而不是行情数据，
   *    全部以具名常量导出，并可在调用时逐项覆盖。
   *
   * 纯函数：不读写 DOM、不联网、不取当前时间、不改调用方传入的对象。
   */
  const VERSION = "4.1.0";

  // ───────────────────────────── 基础工具 ─────────────────────────────
  function deepFreeze(obj) {
    if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
      Object.keys(obj).forEach(function (k) { deepFreeze(obj[k]); });
      Object.freeze(obj);
    }
    return obj;
  }

  function asObject(input) {
    return input && typeof input === "object" && !Array.isArray(input) ? input : {};
  }

  /** 有限数字或数字字符串 → number；其余（null、NaN、Infinity、空串、布尔、对象）→ null */
  function toNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
      const s = v.trim();
      if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  function round(x, digits) {
    if (x === null || x === undefined || !Number.isFinite(x)) return null;
    const f = Math.pow(10, digits === undefined ? 4 : digits);
    const r = Math.round(x * f) / f;
    return r === 0 ? 0 : r; // 去掉 -0
  }

  function pushUnique(list, item) {
    if (list.indexOf(item) < 0) list.push(item);
  }

  function collector() {
    return { missing: [], invalid: [] };
  }

  /**
   * 读取一个数值字段。缺失/非有限数字 → 记入 missing；不满足 rule → 记入 invalid。两种情况都返回 null。
   * rule: "any" | "positive"（> 0）| "nonNegative"（≥ 0）| "pct"（0~100）
   */
  function need(c, obj, key, rule, label) {
    const name = label || key;
    const n = toNum(obj[key]);
    if (n === null) {
      pushUnique(c.missing, name);
      return null;
    }
    if ((rule === "positive" && !(n > 0)) || (rule === "nonNegative" && n < 0) || (rule === "pct" && (n < 0 || n > 100))) {
      pushUnique(c.invalid, name);
      return null;
    }
    return n;
  }

  function isAbsent(v) {
    return v === undefined || v === null || v === "";
  }

  /** 把输入里的数据日期、来源、是否过期原样带回；没给就是 null（未知），不替调用方假设“新鲜”。 */
  function meta(input) {
    const o = asObject(input);
    return {
      asOf: isAbsent(o.asOf) ? null : o.asOf,
      source: isAbsent(o.source) ? null : o.source,
      stale: o.stale === true ? true : (o.stale === false ? false : null)
    };
  }

  /** 用调用方传入的有限数字覆盖默认参数；其余字段保持默认。 */
  function mergeNumeric(defaults, override) {
    const out = {};
    const o = asObject(override);
    Object.keys(defaults).forEach(function (k) {
      const d = defaults[k];
      if (typeof d === "number") {
        const n = toNum(o[k]);
        out[k] = n === null ? d : n;
      } else {
        out[k] = d;
      }
    });
    return out;
  }

  // ───────────────────────────── 格式化（空值一律 "--"） ─────────────────────────────
  function groupThousands(fixed) {
    const neg = fixed.charAt(0) === "-";
    const body = neg ? fixed.slice(1) : fixed;
    const parts = body.split(".");
    const grouped = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const text = parts.length > 1 ? grouped + "." + parts[1] : grouped;
    const isZero = /^[0.,]*$/.test(text);
    return (neg && !isZero ? "-" : "") + text;
  }

  function fmtNum(value, digits) {
    const n = toNum(value);
    if (n === null) return "--";
    return groupThousands(n.toFixed(digits === undefined ? 2 : digits));
  }

  function fmtPct(value, digits) {
    const s = fmtNum(value, digits);
    return s === "--" ? s : s + "%";
  }

  function withSign(value, body) {
    if (body === "--") return body;
    return toNum(value) > 0 && !/^[0.,]*$/.test(body) ? "+" + body : body;
  }

  function fmtSignedPct(value, digits) {
    const s = fmtNum(value, digits);
    return s === "--" ? s : withSign(value, s) + "%";
  }

  function fmtSigma(value, digits) {
    const s = fmtNum(value, digits);
    return s === "--" ? s : withSign(value, s) + "σ";
  }

  function fmtYuan(yuan, digits) {
    const s = fmtNum(yuan, digits);
    return s === "--" ? s : s + " 元";
  }

  function fmtCentsAsYuan(cents, digits) {
    const n = toNum(cents);
    return n === null ? "--" : fmtYuan(n / 100, digits);
  }

  function centsToYuan(cents) {
    return round(cents / 100, 2);
  }

  // ───────────────────────────── 交接文档基准（唯一内嵌的市场常数） ─────────────────────────────
  const HANDOFF_BASELINE = deepFreeze({
    asOf: "2026-12-09",
    source: "产品交接文档 v4.1 第 5.3 节与 GC-18 行",
    label: "2026-12 口径，来自交接文档，非实时",
    stale: true,
    live: false,
    bond10yPctLow: 1.55,
    bond10yPctHigh: 1.57,
    bond10yPctMid: 1.56,
    csi300EarningsYieldPct: 7.48,
    note: "仅作带日期的静态基准展示。接入实时沪深300 PE_TTM 与 10 年期国债收益率后，应以实时值为准并隐藏本基准。"
  });

  // ───────────────────────────── 1. 沪深300 ERP 温度计 ─────────────────────────────
  const ERP_FORMULA = "ERP = 1 / PE_TTM(沪深300) − 中国10年期国债收益率";

  const ERP_SIGMA_BANDS = deepFreeze({
    bubbleBelow: -1, // z < -1σ：泡沫兑现区
    undervaluedFrom: 1, // z ≥ +1σ：偏低估配置区
    blackSwanFrom: 1.5, // z ≥ +1.5σ：历史级黑天鹅底部重仓区
    blackSwanUpper: 2 // +2σ 及以上仍属同一区，另以 beyondTwoSigma 标出
  });

  const ERP_ZONES = deepFreeze({
    bubble: { label: "泡沫兑现区", rule: "ERP 低于历史均值 1σ 以上" },
    neutral: { label: "中性区", rule: "ERP 在历史均值 ±1σ 之间（含 −1σ）" },
    undervalued: { label: "偏低估配置区", rule: "ERP 不低于历史均值 +1σ，未到 +1.5σ" },
    black_swan_bottom: { label: "历史级黑天鹅底部重仓区", rule: "ERP 不低于历史均值 +1.5σ（含 +2σ 及以上）" },
    unknown: { label: "分位未知", rule: "缺少历史均值或标准差，不做判定" }
  });

  const ERP_HISTORY_DEFAULTS = deepFreeze({
    windowYears: 10, // 只统计截至最后一个数据点的最近 10 年
    minSamples: 120, // 至少 120 个样本（10 年月频）；周频、日频自然满足
    minSpanYears: 9.5 // 首尾跨度不足 9.5 年不得称为“近 10 年”
  });

  /**
   * computeErp({pe300, bond10yPct, earningsYieldPct?, asOf?, source?, stale?})
   * ERP（百分点）= 100 / PE_TTM − 10 年期国债收益率（%）。
   * 给了 pe300 就按定义用 pe300；pe300 缺失时才用直接传入的 earningsYieldPct。pe300 ≤ 0 视为非法，不回退。
   */
  function computeErp(input) {
    const inp = asObject(input);
    const c = collector();
    let earningsYieldPct = null;
    let basis = null;
    let pe300 = null;
    const peRaw = toNum(inp.pe300);
    if (peRaw !== null) {
      if (peRaw > 0) {
        pe300 = peRaw;
        earningsYieldPct = 100 / peRaw;
        basis = "PE_TTM";
      } else {
        pushUnique(c.invalid, "pe300");
      }
    } else {
      const ey = toNum(inp.earningsYieldPct);
      if (ey !== null) {
        earningsYieldPct = ey;
        basis = "EARNINGS_YIELD";
      } else {
        pushUnique(c.missing, "pe300");
      }
    }
    const bond10yPct = need(c, inp, "bond10yPct", "any");
    const erpPct = earningsYieldPct !== null && bond10yPct !== null ? round(earningsYieldPct - bond10yPct, 4) : null;
    return Object.assign({
      ok: erpPct !== null,
      erpPct: erpPct,
      earningsYieldPct: round(earningsYieldPct, 4),
      bond10yPct: bond10yPct,
      pe300: pe300,
      basis: basis,
      formula: ERP_FORMULA,
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  function sigmaBands(meanPct, sdPct) {
    return {
      meanPct: round(meanPct, 4),
      minus1Pct: round(meanPct + ERP_SIGMA_BANDS.bubbleBelow * sdPct, 4),
      plus1Pct: round(meanPct + ERP_SIGMA_BANDS.undervaluedFrom * sdPct, 4),
      plus1_5Pct: round(meanPct + ERP_SIGMA_BANDS.blackSwanFrom * sdPct, 4),
      plus2Pct: round(meanPct + ERP_SIGMA_BANDS.blackSwanUpper * sdPct, 4)
    };
  }

  /**
   * classifyErpZone({erpPct, meanPct, sdPct, asOf?, source?, stale?})
   * 均值与标准差必须由调用方提供（通常来自 erpHistoryStats）；缺任何一项 → zone "unknown"，但原始 erpPct 照常带回。
   * 边界：z < −1 泡沫兑现区；−1 ≤ z < +1 中性；+1 ≤ z < +1.5 偏低估配置区；z ≥ +1.5 历史级黑天鹅底部重仓区。
   */
  function classifyErpZone(input) {
    const inp = asObject(input);
    const c = collector();
    const erpPct = need(c, inp, "erpPct", "any");
    const meanPct = need(c, inp, "meanPct", "any");
    const sdRaw = toNum(inp.sdPct);
    let sdPct = null;
    if (sdRaw === null) pushUnique(c.missing, "sdPct");
    else if (!(sdRaw > 0)) pushUnique(c.invalid, "sdPct");
    else sdPct = sdRaw;

    if (erpPct === null || meanPct === null || sdPct === null) {
      const why = erpPct === null
        ? "缺少当前 ERP，无法判定所处区间。"
        : "缺少可用的历史均值/标准差，无法判定所处区间；当前 ERP 为 " + fmtPct(erpPct) + "。";
      return Object.assign({
        zone: "unknown",
        label: ERP_ZONES.unknown.label,
        z: null,
        beyondTwoSigma: null,
        erpPct: erpPct,
        meanPct: meanPct,
        sdPct: sdPct,
        bands: null,
        text: why,
        missing: c.missing,
        invalid: c.invalid
      }, meta(inp));
    }

    const z = round((erpPct - meanPct) / sdPct, 4); // 先四舍五入再比较，避免浮点误差把“正好 −1σ”判进泡沫区
    const bands = sigmaBands(meanPct, sdPct);
    let zone;
    let text;
    const head = "ERP " + fmtPct(erpPct) + "，历史均值 " + fmtPct(meanPct) + "，偏离 " + fmtSigma(z);
    if (z < ERP_SIGMA_BANDS.bubbleBelow) {
      zone = "bubble";
      text = head + "，低于 −1σ 线 " + fmtPct(bands.minus1Pct) + "：股票相对国债的补偿偏薄，属泡沫兑现区。";
    } else if (z < ERP_SIGMA_BANDS.undervaluedFrom) {
      zone = "neutral";
      text = head + "，在 ±1σ（" + fmtPct(bands.minus1Pct) + " ~ " + fmtPct(bands.plus1Pct) + "）之间：中性区。";
    } else if (z < ERP_SIGMA_BANDS.blackSwanFrom) {
      zone = "undervalued";
      text = head + "，不低于 +1σ 线 " + fmtPct(bands.plus1Pct) + "：股票相对国债偏便宜，属偏低估配置区。";
    } else {
      zone = "black_swan_bottom";
      text = head + "，不低于 +1.5σ 线 " + fmtPct(bands.plus1_5Pct) + "：属历史级黑天鹅底部重仓区。是否动用价值舱，仍要过白名单与利差分位两道闸门。";
    }
    return Object.assign({
      zone: zone,
      label: ERP_ZONES[zone].label,
      z: z,
      beyondTwoSigma: z >= ERP_SIGMA_BANDS.blackSwanUpper,
      erpPct: erpPct,
      meanPct: meanPct,
      sdPct: sdPct,
      bands: bands,
      text: text,
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  const DAY_MS = 86400000;
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  /** 解析 YYYY-MM-DD / YYYY/MM/DD / YYYYMMDD（后面可带时间）；不存在的日期返回 null。 */
  function parseDay(v) {
    if (typeof v !== "string") return null;
    const m = /^(\d{4})[-\/]?(\d{2})[-\/]?(\d{2})/.exec(v.trim());
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1) return null;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const maxDay = mo === 2 && leap ? 29 : MONTH_DAYS[mo - 1];
    if (d > maxDay) return null;
    return { y: y, mo: mo, d: d, ms: Date.UTC(y, mo - 1, d), iso: m[1] + "-" + m[2] + "-" + m[3] };
  }

  function emptyHistoryStats(opts, reason, n, dropped, extra) {
    return Object.assign({
      sufficient: false,
      n: n,
      dropped: dropped,
      minSamples: opts.minSamples,
      windowYears: opts.windowYears,
      minSpanYears: opts.minSpanYears,
      spanYears: null,
      firstDate: null,
      lastDate: null,
      latestDate: null,
      latestErpPct: null,
      meanPct: null,
      sdPct: null,
      minPct: null,
      maxPct: null,
      percentile: null,
      bands: null,
      reason: reason,
      asOf: null,
      source: null,
      stale: null
    }, extra || {});
  }

  /**
   * erpHistoryStats(series, {windowYears?, minSamples?, minSpanYears?, currentErpPct?, asOf?, source?, stale?})
   * series = [{date: "YYYY-MM-DD", erpPct}]，由数据管道提供。只统计最近 windowYears 年。
   * 样本数不足 minSamples 或首尾跨度不足 minSpanYears → sufficient:false，均值/标准差/分位全部为 null。
   * 标准差为样本标准差（除以 n−1）；分位为中位秩：(小于当前值的个数 + 等于当前值个数的一半) / n × 100。
   * 分位越高表示 ERP 越高、股票相对国债越便宜。
   */
  function erpHistoryStats(series, options) {
    const o = asObject(options);
    const opts = mergeNumeric(ERP_HISTORY_DEFAULTS, o);
    const m = meta(o);
    if (!Array.isArray(series) || series.length === 0) {
      return emptyHistoryStats(opts, "未提供 ERP 历史序列，无法计算均值、标准差与分位。", 0, 0, { source: m.source, stale: m.stale });
    }
    const points = [];
    let dropped = 0;
    series.forEach(function (row) {
      const r = asObject(row);
      const day = parseDay(r.date);
      const v = toNum(r.erpPct);
      if (day === null || v === null) {
        dropped++;
        return;
      }
      points.push({ ms: day.ms, iso: day.iso, y: day.y, mo: day.mo, d: day.d, v: v });
    });
    if (points.length === 0) {
      return emptyHistoryStats(opts, "ERP 历史序列里没有可用数据点（日期或数值无效）。", 0, dropped, { source: m.source, stale: m.stale });
    }
    points.sort(function (a, b) { return a.ms - b.ms; });
    const last = points[points.length - 1];
    const cutoff = Number.isInteger(opts.windowYears)
      ? Date.UTC(last.y - opts.windowYears, last.mo - 1, last.d)
      : last.ms - opts.windowYears * 365.25 * DAY_MS;
    const win = points.filter(function (p) { return p.ms >= cutoff; });
    const n = win.length;
    const first = win[0];
    const spanYears = round((last.ms - first.ms) / (365.25 * DAY_MS), 2);
    const base = {
      spanYears: spanYears,
      firstDate: first.iso,
      lastDate: last.iso,
      latestDate: last.iso,
      latestErpPct: last.v,
      asOf: m.asOf === null ? last.iso : m.asOf,
      source: m.source,
      stale: m.stale
    };
    const minN = Math.max(2, opts.minSamples);
    if (n < minN) {
      return emptyHistoryStats(opts, "样本 " + n + " 个，少于最低要求 " + minN + " 个，不计算历史均值与分位。", n, dropped, base);
    }
    if (spanYears < opts.minSpanYears) {
      return emptyHistoryStats(opts, "历史跨度 " + fmtNum(spanYears, 2) + " 年，不足 " + fmtNum(opts.minSpanYears, 1) + " 年，不能当作近 " + opts.windowYears + " 年分位使用。", n, dropped, base);
    }
    let sum = 0;
    let min = win[0].v;
    let max = win[0].v;
    win.forEach(function (p) {
      sum += p.v;
      if (p.v < min) min = p.v;
      if (p.v > max) max = p.v;
    });
    const mean = sum / n;
    let sq = 0;
    win.forEach(function (p) { sq += (p.v - mean) * (p.v - mean); });
    const sd = Math.sqrt(sq / (n - 1));
    const supplied = toNum(o.currentErpPct);
    const current = supplied === null ? last.v : supplied;
    let below = 0;
    let equal = 0;
    win.forEach(function (p) {
      if (p.v < current) below++;
      else if (p.v === current) equal++;
    });
    const meanPct = round(mean, 4);
    const sdPct = round(sd, 4);
    return Object.assign({
      sufficient: true,
      n: n,
      dropped: dropped,
      minSamples: opts.minSamples,
      windowYears: opts.windowYears,
      minSpanYears: opts.minSpanYears,
      meanPct: meanPct,
      sdPct: sdPct,
      minPct: min,
      maxPct: max,
      percentile: round((below + equal / 2) / n * 100, 2),
      percentileOfPct: current,
      bands: sdPct > 0 ? sigmaBands(meanPct, sdPct) : null,
      reason: null
    }, base);
  }

  /**
   * erpThermometer({pe300, bond10yPct, earningsYieldPct?, history?, historyOptions?, meanPct?, sdPct?, asOf?, source?, stale?})
   * 一步得到 ERP、所处区间、z 值与历史分位。history（序列）优先；没有序列时可直接给 meanPct / sdPct。
   */
  function erpThermometer(input) {
    const inp = asObject(input);
    const erp = computeErp(inp);
    let stats = null;
    let meanPct = inp.meanPct;
    let sdPct = inp.sdPct;
    if (Array.isArray(inp.history)) {
      stats = erpHistoryStats(inp.history, Object.assign({}, asObject(inp.historyOptions), { currentErpPct: erp.erpPct }));
      meanPct = stats.meanPct;
      sdPct = stats.sdPct;
    }
    const zone = classifyErpZone({ erpPct: erp.erpPct, meanPct: meanPct, sdPct: sdPct });
    const missing = erp.missing.slice();
    const invalid = erp.invalid.slice();
    zone.missing.forEach(function (k) { if (!(k === "erpPct" && !erp.ok)) pushUnique(missing, k); });
    zone.invalid.forEach(function (k) { pushUnique(invalid, k); });
    let text = zone.text;
    if (zone.zone === "unknown" && stats && !stats.sufficient && stats.reason) {
      text = stats.reason + (erp.ok ? "当前 ERP 为 " + fmtPct(erp.erpPct) + "，区间未知。" : "");
    }
    return Object.assign({
      erpPct: erp.erpPct,
      earningsYieldPct: erp.earningsYieldPct,
      bond10yPct: erp.bond10yPct,
      pe300: erp.pe300,
      basis: erp.basis,
      formula: ERP_FORMULA,
      zone: zone.zone,
      label: zone.label,
      z: zone.z,
      beyondTwoSigma: zone.beyondTwoSigma,
      meanPct: zone.meanPct,
      sdPct: zone.sdPct,
      bands: zone.bands,
      percentile: stats && stats.sufficient && erp.ok ? stats.percentile : null,
      historyStats: stats,
      text: text,
      missing: missing,
      invalid: invalid
    }, meta(inp));
  }

  /** 用交接文档基准算出的 ERP：只作带日期的静态展示，stale 恒为 true，区间未知（文档未给历史均值与标准差）。 */
  function handoffBaselineErp() {
    const b = HANDOFF_BASELINE;
    const out = erpThermometer({
      earningsYieldPct: b.csi300EarningsYieldPct,
      bond10yPct: b.bond10yPctMid,
      asOf: b.asOf,
      source: b.source,
      stale: true
    });
    out.erpPctRange = [round(b.csi300EarningsYieldPct - b.bond10yPctHigh, 4), round(b.csi300EarningsYieldPct - b.bond10yPctLow, 4)];
    out.baselineLabel = b.label;
    out.text = "交接文档基准（" + b.label + "）：沪深300 盈余收益率约 " + fmtPct(b.csi300EarningsYieldPct) + "，10 年期国债 " +
      fmtPct(b.bond10yPctLow) + "~" + fmtPct(b.bond10yPctHigh) + "，ERP 约 " + fmtPct(out.erpPct) + "。未提供历史均值与标准差，区间未知。";
    return out;
  }

  // ───────────────────────────── 2. 股东真实回报率与伪低估价值陷阱 ─────────────────────────────
  /**
   * shareholderYield({fcf, ev, dividends, buybackCancelled, marketCap, buybackNonCancelled?, asOf?, source?, stale?})
   * FCF 收益率 = FCF / EV；股东回报率 = (年度现金分红 + 注销式回购) / 总市值。金额单位须一致（元或亿元均可）。
   * 只有注销式回购计入；buybackNonCancelled 仅作披露，不参与计算。buybackCancelled 缺失不会被当成 0。
   */
  function shareholderYield(input) {
    const inp = asObject(input);
    const c = collector();
    const fcf = need(c, inp, "fcf", "any");
    const ev = need(c, inp, "ev", "positive");
    const dividends = need(c, inp, "dividends", "nonNegative");
    const buyback = need(c, inp, "buybackCancelled", "nonNegative");
    const marketCap = need(c, inp, "marketCap", "positive");
    const notes = ["回购只计注销式回购；用于股权激励、员工持股或尚未注销的库存股不计入股东回报。"];
    let excludedBuyback = null;
    if (!isAbsent(inp.buybackNonCancelled)) {
      excludedBuyback = toNum(inp.buybackNonCancelled);
      if (excludedBuyback !== null) notes.push("另有非注销式回购 " + fmtNum(excludedBuyback) + "（与输入同单位），未计入。");
    }
    if (has(c.invalid, "ev")) notes.push("企业价值 EV 不为正，FCF / EV 没有意义，不计算。");
    if (fcf !== null && fcf < 0) notes.push("自由现金流为负，FCF 收益率为负值。");
    const fcfYieldPct = fcf !== null && ev !== null ? round(fcf / ev * 100, 4) : null;
    const dividendYieldPct = dividends !== null && marketCap !== null ? round(dividends / marketCap * 100, 4) : null;
    const cancelledBuybackYieldPct = buyback !== null && marketCap !== null ? round(buyback / marketCap * 100, 4) : null;
    const shareholderYieldPct = dividends !== null && buyback !== null && marketCap !== null
      ? round((dividends + buyback) / marketCap * 100, 4)
      : null;
    return Object.assign({
      fcfYieldPct: fcfYieldPct,
      dividendYieldPct: dividendYieldPct,
      cancelledBuybackYieldPct: cancelledBuybackYieldPct,
      shareholderYieldPct: shareholderYieldPct,
      excludedBuyback: excludedBuyback,
      notes: notes,
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  function has(list, item) {
    return list.indexOf(item) >= 0;
  }

  const VALUE_TRAP_THRESHOLDS = deepFreeze({
    cashHeavyPct: 30, // 账上现金 / 总市值 ≥ 30% 视为“大笔现金”
    noDividendYears: 3, // 连续不分红 ≥ 3 年视为“常年不分红”
    lowPayoutRatioPct: 10, // 近几年平均分红率 < 10% 视为象征性分红
    relatedPartyAcquisitionsMin: 2, // 统计期内向关联方收购资产 ≥ 2 次视为“频繁”
    cheapFcfYieldPct: 8, // FCF 收益率 ≥ 8% 属于“看着便宜”
    lowShareholderYieldPct: 1 // 股东回报率 < 1% 属于“股东基本拿不到”
  });

  /**
   * detectValueTrap({cashToMarketCapPct, payoutRatioPct, yearsWithoutDividend, relatedPartyAcquisitions,
   *                  fcfYieldPct, shareholderYieldPct, asOf?, source?, stale?}, thresholds?)
   * 两条定性规则（任一触发即标为“伪低估价值陷阱”）：
   *   cash_hoarding_no_payout —— 账上大笔现金却常年不分红或只象征性分红；
   *   related_party_asset_purchases —— 频繁向关联方收购资产。
   * 一条观察规则（只提示，不改变 isTrap）：fcf_not_returned —— FCF 收益率看着便宜，但股东回报率接近 0。
   * isTrap：true=已触发；false=两条定性规则都已核过且未触发；null=有规则因缺数据无法判定（未知不算过关）。
   * payoutRatioPct 应传近 3~5 年平均分红率；relatedPartyAcquisitions 应传近 3 年向关联方收购资产的次数。
   */
  function detectValueTrap(input, thresholds) {
    const inp = asObject(input);
    const T = mergeNumeric(VALUE_TRAP_THRESHOLDS, thresholds);
    const invalid = [];
    function read(key, rule) {
      const c = collector();
      const n = need(c, inp, key, rule);
      c.invalid.forEach(function (k) { pushUnique(invalid, k); });
      return n;
    }
    const cash = read("cashToMarketCapPct", "nonNegative");
    const payout = read("payoutRatioPct", "nonNegative");
    const years = read("yearsWithoutDividend", "nonNegative");
    const related = read("relatedPartyAcquisitions", "nonNegative");
    const fcfY = read("fcfYieldPct", "any");
    const shY = read("shareholderYieldPct", "any");
    const flags = [];

    // 规则一：大笔现金 + 常年不分红
    (function () {
      const miss = [];
      const bigCash = cash === null ? null : cash >= T.cashHeavyPct;
      const byYears = years === null ? null : years >= T.noDividendYears;
      const byPayout = payout === null ? null : payout < T.lowPayoutRatioPct;
      let noPayout = null;
      if (byYears === true || byPayout === true) noPayout = true;
      else if (byYears === false && byPayout === false) noPayout = false;
      let triggered = null;
      if (bigCash === false || noPayout === false) triggered = false;
      else if (bigCash === true && noPayout === true) triggered = true;
      if (triggered === null) {
        if (cash === null) miss.push("cashToMarketCapPct");
        if (noPayout === null) {
          if (payout === null) miss.push("payoutRatioPct");
          if (years === null) miss.push("yearsWithoutDividend");
        }
      }
      let detail;
      if (triggered === true) {
        detail = "账上现金占总市值 " + fmtPct(cash) + "（≥ " + fmtPct(T.cashHeavyPct) + "），" +
          (byYears === true ? "已连续 " + fmtNum(years, 0) + " 年不分红（≥ " + T.noDividendYears + " 年）" : "平均分红率仅 " + fmtPct(payout) + "（< " + fmtPct(T.lowPayoutRatioPct) + "）") +
          "：钱在账上，股东拿不到。";
      } else if (triggered === false) {
        detail = bigCash === false
          ? "账上现金占总市值 " + fmtPct(cash) + "，未到 " + fmtPct(T.cashHeavyPct) + "，不属于囤现金不分红。"
          : "现金占比" + (cash === null ? "未知" : " " + fmtPct(cash)) + "，但分红正常：连续不分红 " + fmtNum(years, 0) + " 年，平均分红率 " + fmtPct(payout) + "。";
      } else {
        detail = "数据不足，无法判定是否囤现金不分红。";
      }
      flags.push({ id: "cash_hoarding_no_payout", severity: "trap", label: "账上大笔现金却常年不分红", triggered: triggered, detail: detail, missing: miss });
    })();

    // 规则二：频繁向关联方收购资产
    (function () {
      const triggered = related === null ? null : related >= T.relatedPartyAcquisitionsMin;
      const detail = triggered === null
        ? "缺少关联方资产收购次数，无法判定。"
        : "统计期内向关联方收购资产 " + fmtNum(related, 0) + " 次，" + (triggered ? "已达到" : "未达到") + " " + T.relatedPartyAcquisitionsMin + " 次的“频繁”标准。";
      flags.push({ id: "related_party_asset_purchases", severity: "trap", label: "频繁向关联方收购资产", triggered: triggered, detail: detail, missing: triggered === null ? ["relatedPartyAcquisitions"] : [] });
    })();

    // 观察规则：FCF 看着便宜，但回报没到股东手里
    (function () {
      const miss = [];
      const cheap = fcfY === null ? null : fcfY >= T.cheapFcfYieldPct;
      const starved = shY === null ? null : shY < T.lowShareholderYieldPct;
      let triggered = null;
      if (cheap === false || starved === false) triggered = false;
      else if (cheap === true && starved === true) triggered = true;
      if (triggered === null) {
        if (fcfY === null) miss.push("fcfYieldPct");
        if (shY === null) miss.push("shareholderYieldPct");
      }
      const detail = triggered === true
        ? "FCF 收益率 " + fmtPct(fcfY) + " 看着便宜，但股东回报率只有 " + fmtPct(shY) + "（< " + fmtPct(T.lowShareholderYieldPct) + "）：现金流没有回到股东手里，需查明去向。"
        : (triggered === false ? "FCF 收益率 " + fmtPct(fcfY) + "，股东回报率 " + fmtPct(shY) + "：未出现“便宜但不回报”的背离。" : "数据不足，无法比较 FCF 收益率与股东回报率。");
      flags.push({ id: "fcf_not_returned", severity: "watch", label: "现金流没有回到股东手里", triggered: triggered, detail: detail, missing: miss });
    })();

    const trapFlags = flags.filter(function (f) { return f.severity === "trap"; });
    const triggeredIds = trapFlags.filter(function (f) { return f.triggered === true; }).map(function (f) { return f.id; });
    const watchIds = flags.filter(function (f) { return f.severity === "watch" && f.triggered === true; }).map(function (f) { return f.id; });
    let isTrap = null;
    if (triggeredIds.length > 0) isTrap = true;
    else if (trapFlags.every(function (f) { return f.triggered === false; })) isTrap = false;
    const missing = [];
    flags.forEach(function (f) { f.missing.forEach(function (k) { pushUnique(missing, k); }); });
    return Object.assign({
      isTrap: isTrap,
      label: isTrap === true ? "伪低估价值陷阱" : (isTrap === false ? "未触发价值陷阱规则" : "数据不足，无法判定"),
      flags: flags,
      triggeredIds: triggeredIds,
      watchIds: watchIds,
      thresholds: T,
      missing: missing,
      invalid: invalid
    }, meta(inp));
  }

  // ───────────────────────────── 3. 净现金安全垫 ─────────────────────────────
  const NET_CASH_THRESHOLDS = deepFreeze({
    heavyPct: 30 // 净现金 / 总市值 ≥ 30% 视为重度安全垫
  });

  /**
   * netCashRatio({cash, tradingFinancialAssets, interestBearingDebt, offBalanceGuarantees, marketCap, asOf?, source?, stale?}, thresholds?)
   * 净现金占比 = (货币资金 + 交易性金融资产 − 全部有息负债 − 表外担保) / 总市值。五项缺一不可，表外担保没有也要显式传 0。
   */
  function netCashRatio(input, thresholds) {
    const inp = asObject(input);
    const T = mergeNumeric(NET_CASH_THRESHOLDS, thresholds);
    const c = collector();
    const cash = need(c, inp, "cash", "nonNegative");
    const tfa = need(c, inp, "tradingFinancialAssets", "nonNegative");
    const debt = need(c, inp, "interestBearingDebt", "nonNegative");
    const guarantees = need(c, inp, "offBalanceGuarantees", "nonNegative");
    const marketCap = need(c, inp, "marketCap", "positive");
    if (c.missing.length > 0 || c.invalid.length > 0) {
      return Object.assign({
        netCash: null,
        netCashRatioPct: null,
        tier: "unknown",
        label: "数据不足",
        text: "净现金占比需要货币资金、交易性金融资产、有息负债、表外担保、总市值五项齐全；缺项不估算。",
        thresholds: T,
        missing: c.missing,
        invalid: c.invalid
      }, meta(inp));
    }
    const netCash = cash + tfa - debt - guarantees;
    const ratio = round(netCash / marketCap * 100, 4);
    let tier;
    let label;
    if (ratio < 0) {
      tier = "net_debt";
      label = "净负债";
    } else if (ratio >= T.heavyPct) {
      tier = "heavy_cushion";
      label = "重度净现金安全垫";
    } else {
      tier = "net_cash";
      label = netCash === 0 ? "净现金为零" : "净现金为正";
    }
    const text = "净现金 = 货币资金 " + fmtNum(cash) + " + 交易性金融资产 " + fmtNum(tfa) + " − 有息负债 " + fmtNum(debt) + " − 表外担保 " + fmtNum(guarantees) +
      " = " + fmtNum(netCash) + "，占总市值 " + fmtPct(ratio) + "（" + label + "；重度安全垫线 " + fmtPct(T.heavyPct) + "）。";
    return Object.assign({
      netCash: netCash,
      netCashRatioPct: ratio,
      tier: tier,
      label: label,
      text: text,
      thresholds: T,
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  // ───────────────────────────── 4. A+H 折价与税后股息率对照 ─────────────────────────────
  const DIVIDEND_TAX_DEFAULTS = deepFreeze({
    basis: "内地个人投资者口径；港股经港股通持有。以下税率是可覆盖的默认假设，税法调整后请通过 taxRates 传入现行税率。",
    hShareConnectPct: 20, // 港股通持有 H 股：股息红利税 20%
    redChipConnectPct: 28, // 港股通持有红筹股：综合税负 28%
    aShareOver1YearPct: 0, // A 股持股超过 1 年：0%
    aShare1MonthTo1YearPct: 10, // A 股持股 1 个月至 1 年：10%
    aShareUnder1MonthPct: 20 // A 股持股不足 1 个月：20%
  });

  const AH_ALERT_DEFAULTS = deepFreeze({
    aPremiumAlertPct: 30, // A 股比 H 股贵 ≥ 30% 视为“明显更贵”
    aNotCheapPercentile: 50, // A 股自身估值历史分位 ≥ 50 视为“已不便宜”
    hsAhPremiumHighIndex: 130 // 恒生 AH 股溢价指数（100 = 平价）≥ 130 视为市场整体溢价偏高
  });

  const A_HOLDING_PERIOD_KEYS = { GT_1Y: "aShareOver1YearPct", M1_TO_1Y: "aShare1MonthTo1YearPct", LT_1M: "aShareUnder1MonthPct" };
  const A_HOLDING_PERIOD_LABELS = { GT_1Y: "持股超过 1 年", M1_TO_1Y: "持股 1 个月至 1 年", LT_1M: "持股不足 1 个月" };
  const H_SHARE_CLASS_KEYS = { H_SHARE: "hShareConnectPct", RED_CHIP: "redChipConnectPct" };
  const H_SHARE_CLASS_LABELS = { H_SHARE: "港股通持有 H 股", RED_CHIP: "港股通持有红筹股" };

  /** 取税率：调用方 taxRates 里有就用调用方的，否则用默认；范围必须在 0~100。 */
  function resolveTaxRate(c, taxRates, key, allowDefault) {
    const label = "taxRates." + key;
    if (!isAbsent(taxRates[key])) {
      const n = toNum(taxRates[key]);
      if (n === null || n < 0 || n > 100) {
        pushUnique(c.invalid, label);
        return null;
      }
      return n;
    }
    if (allowDefault) return DIVIDEND_TAX_DEFAULTS[key];
    pushUnique(c.missing, label);
    return null;
  }

  /**
   * ahComparison({aPriceCny, hPriceHkd, hkdCnyRate, dpsCny, holderType?, hShareClass?, aHoldingPeriod?, taxRates?,
   *               aValuationPercentile?, hsAhPremiumIndex?, alertThresholds?, asOf?, source?, stale?})
   * - H 股折价率 = 1 − H股人民币价 / A股价；A 股溢价率 = A股价 / H股人民币价 − 1。
   * - dpsCny 为每股现金分红（人民币，税前）。同股同权，两边取同一金额；以港币宣派的请先折成人民币。
   * - holderType: "MAINLAND_INDIVIDUAL"（默认，按 DIVIDEND_TAX_DEFAULTS）| "CUSTOM"（必须自带 taxRates.aDividendTaxPct / hDividendTaxPct）。
   * - hShareClass: "H_SHARE"（默认）| "RED_CHIP"；aHoldingPeriod: "GT_1Y"（默认，价值舱为长期持有）| "M1_TO_1Y" | "LT_1M"。
   * - taxRates 可逐项覆盖默认税率，或用 aDividendTaxPct / hDividendTaxPct 直接指定两边税率。
   * - 性价比提醒：A 股溢价 ≥ aPremiumAlertPct 且 A 股自身估值分位 aValuationPercentile ≥ aNotCheapPercentile 时触发；
   *   估值分位缺失时 alert.triggered 为 null（不猜）。hsAhPremiumIndex 只作市场背景说明，不参与触发。
   */
  function ahComparison(input) {
    const inp = asObject(input);
    const c = collector();
    const aPrice = need(c, inp, "aPriceCny", "positive");
    const hPriceHkd = need(c, inp, "hPriceHkd", "positive");
    const fx = need(c, inp, "hkdCnyRate", "positive");
    const dps = need(c, inp, "dpsCny", "nonNegative");
    const taxRates = asObject(inp.taxRates);
    const holderType = isAbsent(inp.holderType) ? "MAINLAND_INDIVIDUAL" : inp.holderType;
    const hShareClass = isAbsent(inp.hShareClass) ? "H_SHARE" : inp.hShareClass;
    const aHoldingPeriod = isAbsent(inp.aHoldingPeriod) ? "GT_1Y" : inp.aHoldingPeriod;
    const assumptions = [];

    // 税率
    let aTax = null;
    let hTax = null;
    if (holderType === "CUSTOM") {
      aTax = resolveTaxRate(c, taxRates, "aDividendTaxPct", false);
      hTax = resolveTaxRate(c, taxRates, "hDividendTaxPct", false);
      assumptions.push("持有人口径：自定义。股息红利税由调用方提供：A 股 " + (aTax === null ? "未提供" : fmtPct(aTax)) + "，H 股 " + (hTax === null ? "未提供" : fmtPct(hTax)) + "。");
    } else if (holderType === "MAINLAND_INDIVIDUAL") {
      assumptions.push("持有人口径：内地个人投资者，港股经港股通持有。");
      if (!isAbsent(taxRates.aDividendTaxPct)) {
        aTax = resolveTaxRate(c, taxRates, "aDividendTaxPct", false);
        if (aTax !== null) assumptions.push("A 股股息红利税按调用方指定的 " + fmtPct(aTax) + " 计。");
      } else if (Object.prototype.hasOwnProperty.call(A_HOLDING_PERIOD_KEYS, aHoldingPeriod)) {
        aTax = resolveTaxRate(c, taxRates, A_HOLDING_PERIOD_KEYS[aHoldingPeriod], true);
        assumptions.push("A 股股息红利税按“" + A_HOLDING_PERIOD_LABELS[aHoldingPeriod] + "”计 " + fmtPct(aTax) +
          "（默认档位：超过 1 年 " + fmtPct(DIVIDEND_TAX_DEFAULTS.aShareOver1YearPct) + "、1 个月至 1 年 " + fmtPct(DIVIDEND_TAX_DEFAULTS.aShare1MonthTo1YearPct) +
          "、不足 1 个月 " + fmtPct(DIVIDEND_TAX_DEFAULTS.aShareUnder1MonthPct) + "）。");
      } else {
        pushUnique(c.invalid, "aHoldingPeriod");
      }
      if (!isAbsent(taxRates.hDividendTaxPct)) {
        hTax = resolveTaxRate(c, taxRates, "hDividendTaxPct", false);
        if (hTax !== null) assumptions.push("H 股股息红利税按调用方指定的 " + fmtPct(hTax) + " 计。");
      } else if (Object.prototype.hasOwnProperty.call(H_SHARE_CLASS_KEYS, hShareClass)) {
        hTax = resolveTaxRate(c, taxRates, H_SHARE_CLASS_KEYS[hShareClass], true);
        assumptions.push(H_SHARE_CLASS_LABELS[hShareClass] + "，股息红利税按 " + fmtPct(hTax) +
          " 计（默认档位：H 股 " + fmtPct(DIVIDEND_TAX_DEFAULTS.hShareConnectPct) + "、红筹股 " + fmtPct(DIVIDEND_TAX_DEFAULTS.redChipConnectPct) + "）。");
      } else {
        pushUnique(c.invalid, "hShareClass");
      }
    } else {
      pushUnique(c.invalid, "holderType");
    }
    assumptions.push("每股分红按同股同权取同一人民币金额；未计港股通换汇差价、交易费用与派息到账时间差。");
    assumptions.push("税率是可覆盖的假设值，不代表现行税法；税法调整后请通过 taxRates 更新。");

    // 价差
    const hPriceCny = hPriceHkd !== null && fx !== null ? round(hPriceHkd * fx, 4) : null;
    const hRaw = hPriceHkd !== null && fx !== null ? hPriceHkd * fx : null;
    const aPremiumPct = aPrice !== null && hRaw !== null ? round((aPrice / hRaw - 1) * 100, 4) : null;
    const hDiscountPct = aPrice !== null && hRaw !== null ? round((1 - hRaw / aPrice) * 100, 4) : null;

    // 股息率
    const aYield = dps !== null && aPrice !== null ? dps / aPrice * 100 : null;
    const hYield = dps !== null && hRaw !== null ? dps / hRaw * 100 : null;
    const aAfter = aYield !== null && aTax !== null ? round(aYield * (1 - aTax / 100), 4) : null;
    const hAfter = hYield !== null && hTax !== null ? round(hYield * (1 - hTax / 100), 4) : null;

    // 市场背景：恒生 AH 股溢价指数（调用方提供）
    const A = mergeNumeric(AH_ALERT_DEFAULTS, inp.alertThresholds);
    let indexValue = null;
    if (!isAbsent(inp.hsAhPremiumIndex)) {
      indexValue = toNum(inp.hsAhPremiumIndex);
      if (indexValue !== null && !(indexValue > 0)) {
        pushUnique(c.invalid, "hsAhPremiumIndex");
        indexValue = null;
      }
    }
    const marketContext = {
      hsAhPremiumIndex: indexValue,
      highIndex: A.hsAhPremiumHighIndex,
      elevated: indexValue === null ? null : indexValue >= A.hsAhPremiumHighIndex
    };

    // 性价比提醒
    let valuationPct = null;
    const alertMissing = [];
    if (isAbsent(inp.aValuationPercentile) || toNum(inp.aValuationPercentile) === null) {
      alertMissing.push("aValuationPercentile");
    } else {
      valuationPct = toNum(inp.aValuationPercentile);
      if (valuationPct < 0 || valuationPct > 100) {
        pushUnique(c.invalid, "aValuationPercentile");
        valuationPct = null;
      }
    }
    const alert = { triggered: null, text: "", missing: [], thresholds: A };
    if (aPremiumPct === null) {
      alert.text = "缺少 A 股价、H 股价或汇率，无法比较两地价格。";
      alert.missing = c.missing.filter(function (k) { return k === "aPriceCny" || k === "hPriceHkd" || k === "hkdCnyRate"; });
    } else if (aPremiumPct < A.aPremiumAlertPct) {
      alert.triggered = false;
      alert.text = "A 股相对 H 股溢价 " + fmtPct(aPremiumPct) + "，未到 " + fmtPct(A.aPremiumAlertPct) + " 的提醒线。";
    } else if (valuationPct === null) {
      alert.missing = alertMissing;
      alert.text = "A 股比 H 股贵 " + fmtPct(aPremiumPct) + "，已过 " + fmtPct(A.aPremiumAlertPct) + " 提醒线；缺少 A 股自身估值的历史分位，无法判断是否已不便宜，暂不下结论。";
    } else if (valuationPct < A.aNotCheapPercentile) {
      alert.triggered = false;
      alert.text = "A 股比 H 股贵 " + fmtPct(aPremiumPct) + "，但 A 股自身估值处于历史 " + fmtNum(valuationPct, 1) + " 分位（低于 " + fmtNum(A.aNotCheapPercentile, 1) + "），仍属便宜，暂不提醒。";
    } else {
      alert.triggered = true;
      alert.text = "性价比提醒：A 股比 H 股贵 " + fmtPct(aPremiumPct) + "（H 股折价 " + fmtPct(hDiscountPct) + "），且 A 股自身估值处于历史 " + fmtNum(valuationPct, 1) +
        " 分位，已不便宜。" +
        (aAfter !== null && hAfter !== null ? "同一份资产的税后股息率：H 股 " + fmtPct(hAfter) + "，A 股 " + fmtPct(aAfter) + "。" : "") +
        (marketContext.elevated === true ? "恒生 AH 股溢价指数 " + fmtNum(indexValue) + "，高于 " + fmtNum(A.hsAhPremiumHighIndex) + " 的偏高线。" : "") +
        (marketContext.elevated === false ? "恒生 AH 股溢价指数 " + fmtNum(indexValue) + "，未到 " + fmtNum(A.hsAhPremiumHighIndex) + " 的偏高线，属个股层面的价差。" : "");
    }

    return Object.assign({
      hPriceCny: hPriceCny,
      aPremiumPct: aPremiumPct,
      hDiscountPct: hDiscountPct,
      aDividendYieldPct: round(aYield, 4),
      hDividendYieldPct: round(hYield, 4),
      aTaxRatePct: aTax,
      hTaxRatePct: hTax,
      aAfterTaxYieldPct: aAfter,
      hAfterTaxYieldPct: hAfter,
      afterTaxYieldGapPct: aAfter !== null && hAfter !== null ? round(hAfter - aAfter, 4) : null,
      holderType: holderType,
      hShareClass: hShareClass,
      aHoldingPeriod: aHoldingPeriod,
      assumptions: assumptions,
      alert: alert,
      marketContext: marketContext,
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  // ───────────────────────────── 5. 皇冠白名单 ─────────────────────────────
  const MOAT_TYPES = deepFreeze({
    LICENSE: { label: "牌照/特许经营" },
    COST: { label: "成本/规模" },
    BRAND: { label: "品牌" },
    RESOURCE: { label: "资源禀赋" },
    NETWORK: { label: "网络效应" },
    SWITCHING: { label: "转换成本" },
    TECH: { label: "技术/专利" }
  });

  const WHITELIST_CRITERIA = deepFreeze({
    years: 5, // 连续考察年数
    minRoePct: 15, // 每年 ROE ≥ 15%
    minFcf: 0, // 每年自由现金流 > 0（严格大于）
    maxInterestBearingDebtRatioPct: 30, // 有息负债 / 总资产 ≤ 30%
    minPayoutRatioPct: 30, // (现金分红 + 注销式回购) / 归母净利润 的近年平均 ≥ 30%
    minSize: 10, // 白名单下限
    maxSize: 15 // 白名单上限
  });

  function seedEntry(code, name, hCode, moatType, moatNote) {
    return {
      code: code,
      name: name,
      hCode: hCode,
      moatType: moatType,
      moatNote: moatNote,
      status: "待数据核验",
      seedSource: "交接文档第五节示例名单",
      roePctByYear: null,
      fcfByYear: null,
      interestBearingDebtRatioPct: null,
      payoutRatioPct: null,
      fcfYieldPct: null,
      dividendYieldPct: null,
      shareholderYieldPct: null,
      netCashRatioPct: null,
      pe: null,
      price: null,
      asOf: null,
      source: null
    };
  }

  /** 种子名单：只有身份信息与定性护城河标注；所有财务字段为 null，须由数据管道或用户核验后填入。 */
  const WHITELIST_SEED = deepFreeze([
    seedEntry("600900", "长江电力", null, "LICENSE", "大型水电站经营权与流域资源（定性标注，待核验）"),
    seedEntry("600519", "贵州茅台", null, "BRAND", "高端白酒品牌与产地（定性标注，待核验）"),
    seedEntry("601088", "中国神华", "01088", "COST", "煤炭、电力、铁路、港口一体化经营（定性标注，待核验）"),
    seedEntry("000333", "美的集团", "00300", "COST", "家电制造规模与供应链效率（定性标注，待核验）"),
    seedEntry("300760", "迈瑞医疗", null, "TECH", "医疗器械研发、产品线与渠道（定性标注，待核验）")
  ]);

  /** 逐年序列（旧→新）取最近 years 年核对；已知不达标的年份直接判否，缺年份判未知。 */
  function screenYearSeries(arr, years, key, passes) {
    if (!Array.isArray(arr)) return { pass: null, missing: [key], values: [], failing: [], have: 0 };
    const start = Math.max(0, arr.length - years);
    const values = [];
    const failing = [];
    const missing = [];
    for (let i = start; i < arr.length; i++) {
      const n = toNum(arr[i]);
      values.push(n);
      if (n === null) missing.push(key + "[" + i + "]");
      else if (!passes(n)) failing.push(n);
    }
    if (failing.length > 0) return { pass: false, missing: [], values: values, failing: failing, have: arr.length };
    if (arr.length < years) return { pass: null, missing: [key], values: values, failing: [], have: arr.length };
    if (missing.length > 0) return { pass: null, missing: missing, values: values, failing: [], have: arr.length };
    return { pass: true, missing: [], values: values, failing: [], have: arr.length };
  }

  function listPct(values) {
    return values.map(function (v) { return fmtPct(v); }).join("、");
  }

  /**
   * screenValueWhitelist(candidate, criteria?)
   * candidate = {code, name, roePctByYear:[旧→新], fcfByYear:[旧→新], interestBearingDebtRatioPct, payoutRatioPct, moatType, moatNote?, asOf?, source?}
   * 五项逐条给出 pass（true / false / null=缺数据）。eligible 只有五项全部为 true 才是 true：缺数据不算通过。
   */
  function screenValueWhitelist(candidate, criteria) {
    const cand = asObject(candidate);
    const C = mergeNumeric(WHITELIST_CRITERIA, criteria);
    const years = Math.max(1, Math.round(C.years));
    const out = [];

    const roe = screenYearSeries(cand.roePctByYear, years, "roePctByYear", function (v) { return v >= C.minRoePct; });
    out.push({
      id: "roe_5y",
      label: "连续 " + years + " 年 ROE ≥ " + fmtPct(C.minRoePct),
      pass: roe.pass,
      missing: roe.missing,
      detail: roe.pass === true ? "近 " + years + " 年 ROE：" + listPct(roe.values) + "，每年均达标。"
        : (roe.pass === false ? "近 " + years + " 年里有 " + roe.failing.length + " 年 ROE 低于 " + fmtPct(C.minRoePct) + "：" + listPct(roe.failing) + "。"
          : (roe.have === 0 ? "缺少近 " + years + " 年逐年 ROE。" : (roe.have < years ? "需要连续 " + years + " 年 ROE，目前只有 " + roe.have + " 年。" : "近 " + years + " 年 ROE 有年份缺数据，无法确认每年达标。")))
    });

    const fcf = screenYearSeries(cand.fcfByYear, years, "fcfByYear", function (v) { return v > C.minFcf; });
    out.push({
      id: "fcf_5y",
      label: "连续 " + years + " 年自由现金流为正",
      pass: fcf.pass,
      missing: fcf.missing,
      detail: fcf.pass === true ? "近 " + years + " 年自由现金流每年为正。"
        : (fcf.pass === false ? "近 " + years + " 年里有 " + fcf.failing.length + " 年自由现金流不为正：" + fcf.failing.map(function (v) { return fmtNum(v); }).join("、") + "。"
          : (fcf.have === 0 ? "缺少近 " + years + " 年逐年自由现金流。" : (fcf.have < years ? "需要连续 " + years + " 年自由现金流，目前只有 " + fcf.have + " 年。" : "近 " + years + " 年自由现金流有年份缺数据，无法确认每年为正。")))
    });

    const invalid = [];
    const debtRaw = toNum(cand.interestBearingDebtRatioPct);
    if (debtRaw !== null && debtRaw < 0) invalid.push("interestBearingDebtRatioPct");
    const debt = debtRaw !== null && debtRaw >= 0 ? debtRaw : null;
    const debtPass = debt === null ? null : debt <= C.maxInterestBearingDebtRatioPct;
    out.push({
      id: "low_debt",
      label: "有息负债率 ≤ " + fmtPct(C.maxInterestBearingDebtRatioPct),
      pass: debtPass,
      missing: debtRaw === null ? ["interestBearingDebtRatioPct"] : [],
      detail: debt === null
        ? (debtRaw === null ? "缺少有息负债率（有息负债 / 总资产）。" : "有息负债率为负数，数据有误，不做判定。")
        : "有息负债率 " + fmtPct(debt) + "，" + (debtPass ? "不高于" : "高于") + "上限 " + fmtPct(C.maxInterestBearingDebtRatioPct) + "。"
    });

    const payout = toNum(cand.payoutRatioPct);
    const payoutPass = payout === null ? null : payout >= C.minPayoutRatioPct;
    out.push({
      id: "real_payout",
      label: "真实派息/注销回购率 ≥ " + fmtPct(C.minPayoutRatioPct),
      pass: payoutPass,
      missing: payout === null ? ["payoutRatioPct"] : [],
      detail: payout === null ? "缺少（现金分红 + 注销式回购）÷ 归母净利润。" : "（现金分红 + 注销式回购）÷ 归母净利润 = " + fmtPct(payout) + "，" + (payoutPass ? "不低于" : "低于") + "下限 " + fmtPct(C.minPayoutRatioPct) + "。"
    });

    const moatDeclared = !isAbsent(cand.moatType);
    const moatKnown = moatDeclared && typeof cand.moatType === "string" && Object.prototype.hasOwnProperty.call(MOAT_TYPES, cand.moatType);
    out.push({
      id: "moat_declared",
      label: "已声明护城河类型",
      pass: moatDeclared ? moatKnown : null,
      missing: moatDeclared ? [] : ["moatType"],
      detail: !moatDeclared ? "尚未声明护城河类型。" : (moatKnown ? "已声明护城河类型：" + MOAT_TYPES[cand.moatType].label + "。" : "护城河类型“" + String(cand.moatType) + "”不在可选范围内。")
    });

    const failed = out.filter(function (x) { return x.pass === false; }).map(function (x) { return x.id; });
    const missing = [];
    out.forEach(function (x) { x.missing.forEach(function (k) { pushUnique(missing, k); }); });
    const eligible = out.every(function (x) { return x.pass === true; });
    return Object.assign({
      code: isAbsent(cand.code) ? null : cand.code,
      name: isAbsent(cand.name) ? null : cand.name,
      eligible: eligible,
      status: eligible ? "通过" : (failed.length > 0 ? "未通过" : "待数据核验"),
      criteria: out,
      failed: failed,
      missing: missing,
      invalid: invalid,
      criteriaUsed: C
    }, meta(cand));
  }

  /**
   * validateWhitelist(list, criteria?) — 核对名单规模（默认 10~15 只）、重复代码与代码格式（6 位数字）。
   * 不会自动截断名单：超过上限的条目列在 overflow 里，由界面拒绝新增或让用户剔除。
   */
  function validateWhitelist(list, criteria) {
    const C = mergeNumeric(WHITELIST_CRITERIA, criteria);
    const arr = Array.isArray(list) ? list : [];
    const seen = {};
    const duplicates = [];
    const invalidCodes = [];
    arr.forEach(function (row) {
      const code = asObject(row).code;
      if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
        invalidCodes.push(isAbsent(code) ? "(空)" : String(code));
        return;
      }
      if (seen[code]) pushUnique(duplicates, code);
      seen[code] = true;
    });
    const count = arr.length;
    const withinCap = count <= C.maxSize;
    const meetsMinimum = count >= C.minSize;
    let text;
    if (!withinCap) text = "白名单 " + count + " 只，超过 " + C.maxSize + " 只上限，需剔除 " + (count - C.maxSize) + " 只。";
    else if (!meetsMinimum) text = "白名单现有 " + count + " 只，低于 " + C.minSize + "~" + C.maxSize + " 只的范围，还可加入 " + (C.maxSize - count) + " 只；宁缺毋滥，不必凑数。";
    else text = "白名单 " + count + " 只，在 " + C.minSize + "~" + C.maxSize + " 只范围内。";
    return {
      count: count,
      minSize: C.minSize,
      maxSize: C.maxSize,
      withinCap: withinCap,
      meetsMinimum: meetsMinimum,
      sizeOk: withinCap && meetsMinimum,
      remainingSlots: Math.max(0, C.maxSize - count),
      overflow: arr.slice(C.maxSize),
      duplicates: duplicates,
      invalidCodes: invalidCodes,
      ok: withinCap && meetsMinimum && duplicates.length === 0 && invalidCodes.length === 0,
      text: text
    };
  }

  // ───────────────────────────── 6. 价值舱“够不够便宜”闸门 ─────────────────────────────
  const VALUE_POD_GATE_DEFAULTS = deepFreeze({
    cheapestTopPct: 10 // 利差须处于自身历史最便宜的 10%
  });

  /**
   * valuePodEntryGate({fcfYieldPct?, dividendYieldPct?, bond10yPct, spreadPercentile, spreadBasis?, percentileConvention?, asOf?, source?, stale?}, {cheapestTopPct?})
   * 利差 = 收益率 − 10 年期国债收益率。spreadBasis: "FCF" | "DIVIDEND"，说明 spreadPercentile 对应哪一个利差；
   *   不传时有 FCF 收益率就用 FCF，否则用股息率。
   * percentileConvention: "HIGH_IS_CHEAP"（默认：分位越高利差越大越便宜，门槛 ≥ 90）| "LOW_IS_CHEAP"（门槛 ≤ 10）。
   * 分位未知、输入缺失或利差不为正 → allowed:false 并给出原因。
   * 本闸门只回答“够不够便宜”。黑天鹅恐慌是否触发由危机分流模块判定，两者同时满足才可左侧建仓。
   */
  function valuePodEntryGate(input, options) {
    const inp = asObject(input);
    const G = mergeNumeric(VALUE_POD_GATE_DEFAULTS, options);
    const c = collector();
    const reasons = [];
    const fcfY = toNum(inp.fcfYieldPct);
    const divY = toNum(inp.dividendYieldPct);
    const bond = need(c, inp, "bond10yPct", "any");

    let basis = isAbsent(inp.spreadBasis) ? null : inp.spreadBasis;
    if (basis === null) {
      if (fcfY !== null) basis = "FCF";
      else if (divY !== null) basis = "DIVIDEND";
      else {
        pushUnique(c.missing, "fcfYieldPct");
        pushUnique(c.missing, "dividendYieldPct");
      }
    } else if (basis !== "FCF" && basis !== "DIVIDEND") {
      pushUnique(c.invalid, "spreadBasis");
      basis = null;
    } else if (basis === "FCF" && fcfY === null) {
      pushUnique(c.missing, "fcfYieldPct");
    } else if (basis === "DIVIDEND" && divY === null) {
      pushUnique(c.missing, "dividendYieldPct");
    }

    const convention = isAbsent(inp.percentileConvention) ? "HIGH_IS_CHEAP" : inp.percentileConvention;
    const conventionOk = convention === "HIGH_IS_CHEAP" || convention === "LOW_IS_CHEAP";
    if (!conventionOk) pushUnique(c.invalid, "percentileConvention");
    const threshold = convention === "LOW_IS_CHEAP" ? G.cheapestTopPct : 100 - G.cheapestTopPct;

    const percentile = need(c, inp, "spreadPercentile", "pct");
    const fcfSpreadPct = fcfY !== null && bond !== null ? round(fcfY - bond, 4) : null;
    const dividendSpreadPct = divY !== null && bond !== null ? round(divY - bond, 4) : null;
    const basisYield = basis === "FCF" ? fcfY : (basis === "DIVIDEND" ? divY : null);
    const basisName = basis === "FCF" ? "FCF 收益率" : "股息率";
    const spreadPct = basis === "FCF" ? fcfSpreadPct : (basis === "DIVIDEND" ? dividendSpreadPct : null);
    const topText = "最便宜的 " + fmtNum(G.cheapestTopPct, 0) + "% 区间";
    const thresholdText = convention === "LOW_IS_CHEAP" ? "分位 ≤ " + fmtNum(threshold, 0) : "分位 ≥ " + fmtNum(threshold, 0);

    let allowed = false;
    let status = "UNKNOWN";
    if (has(c.missing, "spreadPercentile")) {
      reasons.push("利差的历史分位未知，无法确认是否进入" + topText + "，按不允许处理。");
    } else if (has(c.invalid, "spreadPercentile")) {
      reasons.push("利差的历史分位应在 0~100 之间，传入值无效，按不允许处理。");
    }
    if (bond === null) reasons.push("缺少 10 年期国债收益率，无法计算利差。");
    if (basis === null || basisYield === null) reasons.push("缺少 FCF 收益率或股息率，无法计算利差。");
    if (has(c.invalid, "spreadBasis")) reasons.push("spreadBasis 只能是 FCF 或 DIVIDEND。");
    if (!conventionOk) reasons.push("percentileConvention 只能是 HIGH_IS_CHEAP 或 LOW_IS_CHEAP。");

    if (reasons.length === 0) {
      const spreadText = basisName + " " + fmtPct(basisYield) + " − 10 年期国债 " + fmtPct(bond) + " = 利差 " + fmtNum(spreadPct) + " 个百分点";
      const inCheapZone = convention === "LOW_IS_CHEAP" ? percentile <= threshold : percentile >= threshold;
      if (!(spreadPct > 0)) {
        status = "NOT_CHEAP";
        reasons.push(spreadText + "：收益率没有超过国债，相对国债没有补偿，不算便宜。");
      } else if (!inCheapZone) {
        status = "NOT_CHEAP";
        reasons.push(spreadText + "，处于自身历史 " + fmtNum(percentile, 1) + " 分位，未进入" + topText + "（门槛：" + thresholdText + "），不允许左侧建仓。");
      } else {
        status = "CHEAP";
        allowed = true;
        reasons.push(spreadText + "，处于自身历史 " + fmtNum(percentile, 1) + " 分位，已进入" + topText + "（门槛：" + thresholdText + "）。");
        reasons.push("本闸门只判断够不够便宜；黑天鹅恐慌是否触发由危机分流模块判定，两项同时满足才可左侧建仓。");
      }
    }
    return Object.assign({
      allowed: allowed,
      status: status,
      reasons: reasons,
      spreadBasis: basis,
      spreadPct: spreadPct,
      fcfSpreadPct: fcfSpreadPct,
      dividendSpreadPct: dividendSpreadPct,
      bond10yPct: bond,
      spreadPercentile: percentile,
      percentileConvention: convention,
      percentileThreshold: threshold,
      cheapestTopPct: G.cheapestTopPct,
      requiresCrisisTrigger: true,
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  // ───────────────────────────── 7. 塔勒布杠铃配平器 ─────────────────────────────
  const BARBELL_DEFAULTS = deepFreeze({
    targetRiskyRange: [15, 20], // 进攻端目标占比（%），来自交接文档
    dayCount: 365, // 安全端计息天数基准
    bandPct: 5, // 再平衡容忍带：进攻端占比偏离目标超过 ±5 个百分点
    floorNearPct: 1, // 缓冲不足底线的 1% 时提示“接近底线”
    doubledMultiple: 2 // 进攻端市值达到上次配平基数的 2 倍时提示收割
  });

  const LOSS_EPS = 1e-7;

  /** 最坏情形亏损（分，向上取整）：安全端按 safePct 回撤，进攻端按 lossPct 亏损。 */
  function barbellWorstLossCents(P, R, lossPct, safePct) {
    return Math.ceil(((P - R) * safePct + R * lossPct) / 100 - LOSS_EPS);
  }

  /** 解出使最坏情形总资产 ≥ 底线的最大进攻端金额（分，向下取整并复核）。accrual 为安全端计息比例（小数）。 */
  function solveMaxRiskyCents(P, F, lossPct, safePct, accrual) {
    const l = lossPct / 100;
    const s = safePct / 100;
    const worstAssets = function (R) {
      return P - ((P - R) * safePct + R * lossPct) / 100 + (P - R) * accrual;
    };
    const numerator = P * (1 + accrual - s) - F;
    if (!(numerator > 0)) return 0;
    let R = Math.floor(numerator / (l + accrual - s) + LOSS_EPS);
    if (R > P) R = P;
    if (R < 0) R = 0;
    while (R > 0 && worstAssets(R) < F - LOSS_EPS) R -= 1; // 复核：浮点取整若多给了 1 分，这里收回
    return R;
  }

  function sleeve(cents, P) {
    return { cents: cents, yuan: centsToYuan(cents), pct: round(cents / P * 100, 4) };
  }

  function yuanText(cents) {
    return fmtNum(cents / 100, 2);
  }

  /**
   * computeBarbell({principalCents, floorCents, riskyStopPct, gapRiskPct, safeYieldPct?, horizonDays?,
   *                 targetRiskyRange?=[15,20], safeDrawdownPct?=0, asOf?, source?, stale?})
   * 约束：最坏情形下（进攻端亏 止损% + 跳空/跌停滑点%；安全端回撤 safeDrawdownPct、利息按 0 计）总资产不低于底线。
   *   进攻端上限 R = (本金 − 底线 − 本金×安全端回撤) ÷ (最坏亏损率 − 安全端回撤)。
   * - 起决定作用的上限不计利息：止损可能发生在计息之前，没到账的利息不能当缓冲。
   * - accrual 另外给出“计入 horizonDays 天利息后”的期末口径上限，仅供参考；缺 safeYieldPct / horizonDays 时为 null。
   * - 建议配比 = min(上限, 目标区间上沿)；targetFeasibility: "FULL"（整个区间可行）| "PARTIAL" | "INFEASIBLE"。
   * - riskyStopPct、gapRiskPct 必须显式传入（跳空滑点不想计也要传 0，并会收到警示）。
   * - safeDrawdownPct 默认 0，只在安全端全部为现金/货币 ETF/短债时成立；安全端放入高息股时必须填其回撤假设。
   */
  function computeBarbell(input) {
    const inp = asObject(input);
    const c = collector();
    let P = need(c, inp, "principalCents", "positive");
    let F = need(c, inp, "floorCents", "nonNegative");
    const stop = need(c, inp, "riskyStopPct", "nonNegative");
    const gap = need(c, inp, "gapRiskPct", "nonNegative");
    if (P !== null) P = Math.round(P);
    if (F !== null) F = Math.round(F);

    let safePct = 0;
    if (!isAbsent(inp.safeDrawdownPct)) {
      const n = toNum(inp.safeDrawdownPct);
      if (n === null || n < 0 || n >= 100) {
        pushUnique(c.invalid, "safeDrawdownPct");
        safePct = null;
      } else {
        safePct = n;
      }
    }

    let range = BARBELL_DEFAULTS.targetRiskyRange.slice();
    if (inp.targetRiskyRange !== undefined && inp.targetRiskyRange !== null) {
      const tr = inp.targetRiskyRange;
      const lo = Array.isArray(tr) && tr.length === 2 ? toNum(tr[0]) : null;
      const hi = Array.isArray(tr) && tr.length === 2 ? toNum(tr[1]) : null;
      if (lo === null || hi === null || lo < 0 || hi > 100 || lo > hi) {
        pushUnique(c.invalid, "targetRiskyRange");
        range = null;
      } else {
        range = [lo, hi];
      }
    }

    const lossPct = stop !== null && gap !== null ? round(stop + gap, 6) : null;
    if (lossPct !== null && (!(lossPct > 0) || lossPct > 100)) {
      pushUnique(c.invalid, "riskyStopPct");
      pushUnique(c.invalid, "gapRiskPct");
    } else if (lossPct !== null && safePct !== null && safePct >= lossPct) {
      pushUnique(c.invalid, "safeDrawdownPct");
    }
    const primaryOk = P !== null && F !== null && lossPct !== null && safePct !== null && range !== null &&
      !has(c.invalid, "riskyStopPct") && !has(c.invalid, "safeDrawdownPct");

    // 利息相关输入（可选，只影响 accrual）
    const ac = collector();
    const safeYieldPct = need(ac, inp, "safeYieldPct", "nonNegative");
    const horizonDays = need(ac, inp, "horizonDays", "nonNegative");
    ac.missing.forEach(function (k) { pushUnique(c.missing, k); });
    ac.invalid.forEach(function (k) { pushUnique(c.invalid, k); });

    if (!primaryOk) {
      return Object.assign({
        ok: false,
        principalCents: P,
        floorCents: F,
        bufferCents: P !== null && F !== null ? P - F : null,
        bufferPct: null,
        riskyStopPct: stop,
        gapRiskPct: gap,
        worstLossRatePct: null,
        safeDrawdownPct: safePct,
        maxRiskyCents: null,
        maxRiskyPct: null,
        targetRiskyRange: range,
        targetFeasibility: null,
        floorBinds: null,
        floorAlreadyBreached: null,
        floorBrokenBySafeSleeve: null,
        risky: null,
        safe: null,
        worstCase: null,
        accrual: null,
        targetAnalysis: [],
        derivation: ["输入不完整或不合法，不给出配比。缺失：" + (c.missing.join("、") || "无") + "；不合法：" + (c.invalid.join("、") || "无") + "。"],
        warnings: [],
        missing: c.missing,
        invalid: c.invalid
      }, meta(inp));
    }

    const l = lossPct / 100;
    const s = safePct / 100;
    const buffer = P - F;
    const safeOnlyLoss = barbellWorstLossCents(P, 0, lossPct, safePct);
    const floorAlreadyBreached = buffer < 0;
    const floorBrokenBySafeSleeve = !floorAlreadyBreached && safeOnlyLoss > buffer;
    const maxRisky = solveMaxRiskyCents(P, F, lossPct, safePct, 0);
    const lowCents = Math.round(P * range[0] / 100);
    const highCents = Math.round(P * range[1] / 100);
    const feasibility = maxRisky >= highCents ? "FULL" : (maxRisky >= lowCents ? "PARTIAL" : "INFEASIBLE");
    const riskyCents = Math.min(maxRisky, highCents);
    const safeCents = P - riskyCents;
    const lossAtSplit = barbellWorstLossCents(P, riskyCents, lossPct, safePct);
    const worstCase = { lossCents: lossAtSplit, assetsCents: P - lossAtSplit, marginToFloorCents: P - lossAtSplit - F };

    const targetAnalysis = [range[0], range[1]].map(function (t) {
      const r = Math.round(P * t / 100);
      const loss = barbellWorstLossCents(P, r, lossPct, safePct);
      const assets = P - loss;
      const rateRaw = r > 0 ? (buffer - (P - r) * s) / r * 100 : null;
      const denom = 1 - s - t / 100 * (l - s);
      return {
        targetPct: t,
        riskyCents: r,
        worstLossCents: loss,
        worstAssetsCents: assets,
        shortfallCents: Math.max(0, F - assets),
        feasible: assets >= F,
        maxLossRatePct: rateRaw !== null && rateRaw > 0 ? Math.floor(rateRaw * 100 + 1e-9) / 100 : null,
        requiredFloorCents: assets,
        requiredPrincipalCents: denom > 0 ? Math.ceil(F / denom - LOSS_EPS) : null
      };
    });

    let accrual = null;
    if (safeYieldPct !== null && horizonDays !== null) {
      const a = safeYieldPct / 100 * horizonDays / BARBELL_DEFAULTS.dayCount;
      const maxWithAccrual = solveMaxRiskyCents(P, F, lossPct, safePct, a);
      accrual = {
        safeYieldPct: safeYieldPct,
        horizonDays: horizonDays,
        dayCount: BARBELL_DEFAULTS.dayCount,
        accrualCents: Math.floor(safeCents * a + LOSS_EPS),
        maxRiskyCents: maxWithAccrual,
        maxRiskyPct: round(maxWithAccrual / P * 100, 4)
      };
    }

    // 推导过程（逐行可直接展示）
    const rangeText = fmtNum(range[0], 0) + "%~" + fmtNum(range[1], 0) + "%";
    const d = [];
    const warnings = [];
    d.push("本金 " + fmtCentsAsYuan(P) + "，保级底线 " + fmtCentsAsYuan(F) + "，可承受亏损缓冲 = " + fmtCentsAsYuan(buffer) + "（占本金 " + fmtPct(buffer / P * 100) + "）。");
    d.push("进攻端最坏亏损率 = 止损 " + fmtPct(stop) + " + 隔夜跳空/跌停滑点 " + fmtPct(gap) + " = " + fmtPct(lossPct) + "（按进攻端全部持仓同时触发计）。");
    d.push(safePct === 0
      ? "安全端按现金/货币 ETF/短债计：最坏回撤取 0.00%，利息按 0 计（最坏情形可能发生在计息之前）。安全端若放入高息股，须另填其回撤假设。"
      : "安全端最坏回撤按传入的假设取 " + fmtPct(safePct) + "，利息按 0 计（最坏情形可能发生在计息之前）。");
    if (floorAlreadyBreached) {
      d.push("本金已低于底线 " + fmtCentsAsYuan(-buffer) + "，没有缓冲：进攻端上限为 0.00 元。");
    } else if (floorBrokenBySafeSleeve) {
      d.push("安全端按 " + fmtPct(safePct) + " 回撤就会亏 " + fmtCentsAsYuan(safeOnlyLoss) + "，已超过缓冲 " + fmtCentsAsYuan(buffer) + "：进攻端上限为 0.00 元。");
    } else if (safePct > 0) {
      d.push("进攻端上限 =（缓冲 − 本金 × 安全端回撤）÷（最坏亏损率 − 安全端回撤）=（" + yuanText(buffer) + " − " + yuanText(P * s) + "）÷（" + fmtPct(lossPct) + " − " + fmtPct(safePct) + "）= " +
        fmtCentsAsYuan(maxRisky) + "，占本金 " + fmtPct(maxRisky / P * 100) + "。");
    } else if (maxRisky >= P) {
      d.push("进攻端上限 = 缓冲 ÷ 最坏亏损率 = " + yuanText(buffer) + " ÷ " + fmtPct(lossPct) + "，已超过本金，按本金 " + fmtCentsAsYuan(P) + "封顶。");
    } else {
      d.push("进攻端上限 = 缓冲 ÷ 最坏亏损率 = " + yuanText(buffer) + " ÷ " + fmtPct(lossPct) + " = " + fmtCentsAsYuan(maxRisky) + "，占本金 " + fmtPct(maxRisky / P * 100) + "。");
    }
    const targetHead = "目标区间 " + rangeText + " 对应 " + yuanText(lowCents) + "~" + yuanText(highCents) + " 元：";
    if (feasibility === "FULL") {
      d.push(targetHead + "未超过上限 " + fmtCentsAsYuan(maxRisky) + "，整个区间可行。");
    } else if (feasibility === "PARTIAL") {
      d.push(targetHead + "下沿可行、上沿不可行；进攻端最多配到 " + fmtCentsAsYuan(maxRisky) + "（" + fmtPct(maxRisky / P * 100) + "）。");
    } else {
      d.push(targetHead + "下沿已超过上限 " + fmtCentsAsYuan(maxRisky) + "，在当前底线和亏损假设下不可行。");
    }
    targetAnalysis.forEach(function (t) {
      const head = "若按 " + fmtNum(t.targetPct, 0) + "% 配 " + fmtCentsAsYuan(t.riskyCents) + "：最坏亏 " + fmtCentsAsYuan(t.worstLossCents) + "，总资产 " + fmtCentsAsYuan(t.worstAssetsCents) + "，";
      if (t.feasible) {
        d.push(head + "高于底线 " + fmtCentsAsYuan(t.worstAssetsCents - F) + "。");
      } else {
        const ways = [];
        if (t.maxLossRatePct !== null) ways.push("最坏亏损率 ≤ " + fmtPct(t.maxLossRatePct));
        ways.push("底线 ≤ " + fmtCentsAsYuan(t.requiredFloorCents));
        if (t.requiredPrincipalCents !== null) ways.push("本金 ≥ " + fmtCentsAsYuan(t.requiredPrincipalCents));
        d.push(head + "低于底线 " + fmtCentsAsYuan(t.shortfallCents) + "。要让 " + fmtNum(t.targetPct, 0) + "% 成立，需满足其一：" + ways.join("；") + "。");
      }
    });
    if (accrual !== null) {
      d.push("计入安全端 " + fmtNum(horizonDays, 0) + " 天利息（年化 " + fmtPct(safeYieldPct) + "，按 " + BARBELL_DEFAULTS.dayCount + " 天计息，约 " + fmtCentsAsYuan(accrual.accrualCents) +
        "）后，期末口径的上限为 " + fmtCentsAsYuan(accrual.maxRiskyCents) + "（" + fmtPct(accrual.maxRiskyPct) + "）。利息到账前不能当缓冲用，实际配置以不计利息的上限为准。");
    }
    d.push("建议配比：安全端 " + fmtCentsAsYuan(safeCents) + "（" + fmtPct(safeCents / P * 100) + "），进攻端 " + fmtCentsAsYuan(riskyCents) + "（" + fmtPct(riskyCents / P * 100) + "）。最坏情形亏 " +
      fmtCentsAsYuan(worstCase.lossCents) + "，总资产 " + fmtCentsAsYuan(worstCase.assetsCents) + "，距底线 " + fmtCentsAsYuan(worstCase.marginToFloorCents) + "。");

    if (floorAlreadyBreached) warnings.push("本金已低于保级底线 " + fmtCentsAsYuan(-buffer) + "，进攻端只能为 0。");
    else if (buffer === 0) warnings.push("本金等于保级底线，没有亏损缓冲，进攻端只能为 0。");
    if (floorBrokenBySafeSleeve) warnings.push("安全端自身的回撤假设已超过缓冲：底线守不住，安全端需换成回撤更小的品种。");
    if (gap === 0) warnings.push("未计入隔夜跳空/跌停滑点（gapRiskPct = 0）：跌停封死或跳空低开时，实际亏损会超过止损线，这个上限偏乐观。");
    if (feasibility === "PARTIAL") warnings.push("底线比目标更紧：进攻端最多 " + fmtPct(maxRisky / P * 100) + "，达不到目标区间 " + rangeText + " 的上沿。");
    if (feasibility === "INFEASIBLE") warnings.push("底线比目标更紧：进攻端最多 " + fmtPct(maxRisky / P * 100) + "，连目标区间 " + rangeText + " 的下沿也达不到。");
    if (riskyCents > 0 && riskyCents === maxRisky && maxRisky < P) warnings.push("按上限配置时，最坏情形发生一次缓冲就用完；之后进攻端须降为 0，等安全端利息重新攒出缓冲再恢复。");

    return Object.assign({
      ok: true,
      principalCents: P,
      floorCents: F,
      bufferCents: buffer,
      bufferPct: round(buffer / P * 100, 4),
      riskyStopPct: stop,
      gapRiskPct: gap,
      worstLossRatePct: lossPct,
      safeDrawdownPct: safePct,
      maxRiskyCents: maxRisky,
      maxRiskyPct: round(maxRisky / P * 100, 4),
      targetRiskyRange: range,
      targetFeasibility: feasibility,
      floorBinds: maxRisky < highCents,
      floorAlreadyBreached: floorAlreadyBreached,
      floorBrokenBySafeSleeve: floorBrokenBySafeSleeve,
      risky: sleeve(riskyCents, P),
      safe: sleeve(safeCents, P),
      worstCase: worstCase,
      accrual: accrual,
      targetAnalysis: targetAnalysis,
      derivation: d,
      warnings: warnings,
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  /**
   * barbellRebalance({safeCents, riskyCents, target, bandPct?, floorCents?, riskyStopPct?, gapRiskPct?, riskyBaseCents?,
   *                   floorNearPct?, doubledMultiple?, asOf?, source?, stale?})
   * target：进攻端目标占比（%），可传数字或 {riskyPct}。bandPct：容忍带（百分点），默认 5。
   * 触发器（按优先级）：
   *   floor_breached  总资产已不高于底线 → 进攻端清零（其余触发器不再评估）
   *   floor_at_risk   进攻端超过底线允许的上限（需 floorCents + riskyStopPct + gapRiskPct）
   *   risky_doubled   进攻端市值 ≥ 上次配平基数 riskyBaseCents 的 2 倍 → 收回到目标
   *   drift_high / drift_low  占比偏离目标超过容忍带（恰好等于容忍带不算）；补仓金额受底线上限约束
   *   floor_near      缓冲不足底线的 1%（仅提示）
   * 没给到所需输入的触发器列在 notEvaluated 里，不当作“未触发”。
   */
  function barbellRebalance(input) {
    const inp = asObject(input);
    const c = collector();
    const safe = need(c, inp, "safeCents", "nonNegative");
    const risky = need(c, inp, "riskyCents", "nonNegative");
    const targetRaw = inp.target !== null && typeof inp.target === "object" ? inp.target.riskyPct : inp.target;
    const targetPct = need(c, { target: targetRaw }, "target", "pct");
    let bandPct = BARBELL_DEFAULTS.bandPct;
    if (!isAbsent(inp.bandPct)) {
      const b = toNum(inp.bandPct);
      if (b === null || b < 0) {
        pushUnique(c.invalid, "bandPct");
        bandPct = null;
      } else {
        bandPct = b;
      }
    }
    const total = safe !== null && risky !== null ? Math.round(safe + risky) : null;
    if (total !== null && !(total > 0)) pushUnique(c.invalid, "safeCents+riskyCents");

    if (safe === null || risky === null || targetPct === null || bandPct === null || !(total > 0)) {
      return Object.assign({
        needsRebalance: null,
        totalCents: total !== null && total > 0 ? total : null,
        riskyPct: null,
        safePct: null,
        targetRiskyPct: targetPct,
        bandPct: bandPct,
        driftPct: null,
        bufferCents: null,
        maxRiskyByFloorCents: null,
        triggers: [],
        notEvaluated: [],
        suggested: null,
        missing: c.missing,
        invalid: c.invalid
      }, meta(inp));
    }

    // 可选输入
    function optional(key, rule) {
      if (isAbsent(inp[key])) return null;
      const oc = collector();
      const n = need(oc, inp, key, rule);
      if (n === null) pushUnique(c.invalid, key);
      return n;
    }
    const floor = optional("floorCents", "nonNegative");
    const stop = optional("riskyStopPct", "nonNegative");
    const gap = optional("gapRiskPct", "nonNegative");
    const base = optional("riskyBaseCents", "positive");
    const floorNearPct = isAbsent(inp.floorNearPct) || toNum(inp.floorNearPct) === null ? BARBELL_DEFAULTS.floorNearPct : toNum(inp.floorNearPct);
    const multiple = isAbsent(inp.doubledMultiple) || !(toNum(inp.doubledMultiple) > 1) ? BARBELL_DEFAULTS.doubledMultiple : toNum(inp.doubledMultiple);
    const lossPct = stop !== null && gap !== null && stop + gap > 0 && stop + gap <= 100 ? round(stop + gap, 6) : null;

    const riskyPct = round(risky / total * 100, 4);
    const driftPct = round(riskyPct - targetPct, 4);
    const buffer = floor === null ? null : total - floor;
    const maxByFloor = floor !== null && lossPct !== null ? solveMaxRiskyCents(total, floor, lossPct, 0, 0) : null;
    let desired = Math.round(total * targetPct / 100);
    if (maxByFloor !== null && desired > maxByFloor) desired = maxByFloor;

    const triggers = [];
    const notEvaluated = [];
    let suggestedRisky = risky;
    const breached = floor !== null && total <= floor;
    const nearFloor = !breached && buffer !== null && floor > 0 && buffer <= floor * floorNearPct / 100;

    if (floor === null) {
      notEvaluated.push({ id: "floor_breached", missing: ["floorCents"] });
      notEvaluated.push({ id: "floor_near", missing: ["floorCents"] });
    }
    if (maxByFloor === null) {
      const miss = [];
      if (floor === null) miss.push("floorCents");
      if (stop === null) miss.push("riskyStopPct");
      if (gap === null) miss.push("gapRiskPct");
      notEvaluated.push({ id: "floor_at_risk", missing: miss });
    }
    if (base === null) notEvaluated.push({ id: "risky_doubled", missing: ["riskyBaseCents"] });

    if (breached) {
      suggestedRisky = 0;
      triggers.push({
        id: "floor_breached",
        level: "critical",
        label: "已触及保级底线",
        detail: "总资产 " + fmtCentsAsYuan(total) + "，不高于底线 " + fmtCentsAsYuan(floor) + "，缓冲为 " + fmtCentsAsYuan(buffer) + "。",
        action: "进攻端 " + fmtCentsAsYuan(risky) + "全部转回安全端，暂停进攻端新开仓。",
        amountCents: risky
      });
    } else {
      let reduceTo = null;
      if (maxByFloor !== null && risky > maxByFloor) {
        reduceTo = maxByFloor;
        triggers.push({
          id: "floor_at_risk",
          level: "critical",
          label: "进攻端超出底线允许的上限",
          detail: "缓冲 " + fmtCentsAsYuan(buffer) + " ÷ 最坏亏损率 " + fmtPct(lossPct) + " = 上限 " + fmtCentsAsYuan(maxByFloor) + "，当前进攻端 " + fmtCentsAsYuan(risky) + "。",
          action: "把进攻端减 " + fmtCentsAsYuan(risky - maxByFloor) + "，转入安全端。",
          amountCents: risky - maxByFloor
        });
      }
      if (base !== null && risky >= multiple * base) {
        const harvest = Math.max(0, risky - desired);
        if (harvest > 0) reduceTo = desired; // desired 已不超过底线上限
        triggers.push({
          id: "risky_doubled",
          level: harvest > 0 ? "action" : "info",
          label: "进攻端已达上次配平基数的 " + fmtNum(multiple, 0) + " 倍",
          detail: "进攻端 " + fmtCentsAsYuan(risky) + "，是上次配平基数 " + fmtCentsAsYuan(base) + "的 " + fmtNum(risky / base, 2) + " 倍。",
          action: harvest > 0
            ? "把进攻端减回目标金额 " + fmtCentsAsYuan(desired) + "，转出 " + fmtCentsAsYuan(harvest) + "到安全端，把盈利变成缓冲。"
            : "进攻端仍未超过目标金额 " + fmtCentsAsYuan(desired) + "，无需转出。",
          amountCents: harvest
        });
      }
      if (driftPct > bandPct) {
        const trim = Math.max(0, risky - desired);
        reduceTo = desired;
        triggers.push({
          id: "drift_high",
          level: "action",
          label: "进攻端占比高出容忍带",
          detail: "进攻端占比 " + fmtPct(riskyPct) + "，目标 " + fmtPct(targetPct) + "，偏离 " + withSign(driftPct, fmtNum(driftPct)) + " 个百分点，超过容忍带 ±" + fmtNum(bandPct) + " 个百分点。",
          action: "把进攻端减 " + fmtCentsAsYuan(trim) + "，转入安全端。",
          amountCents: trim
        });
      } else if (driftPct < -bandPct) {
        const topUp = nearFloor ? 0 : Math.max(0, desired - risky);
        const capped = maxByFloor !== null && desired === maxByFloor && Math.round(total * targetPct / 100) > maxByFloor;
        triggers.push({
          id: "drift_low",
          level: topUp > 0 ? "action" : "info",
          label: "进攻端占比低于容忍带",
          detail: "进攻端占比 " + fmtPct(riskyPct) + "，目标 " + fmtPct(targetPct) + "，偏离 " + withSign(driftPct, fmtNum(driftPct)) + " 个百分点，超过容忍带 ±" + fmtNum(bandPct) + " 个百分点。",
          action: topUp > 0
            ? (capped ? "底线只允许进攻端到 " + fmtCentsAsYuan(maxByFloor) + "，可从安全端转入 " + fmtCentsAsYuan(topUp) + "。" : "可从安全端转入 " + fmtCentsAsYuan(topUp) + "，补回目标占比。")
            : (nearFloor ? "缓冲已不足底线的 " + fmtPct(floorNearPct) + "，暂不补进攻端。" : "底线不允许再加进攻端，维持现状。"),
          amountCents: topUp
        });
        if (topUp > 0 && reduceTo === null) suggestedRisky = desired;
      }
      if (reduceTo !== null) suggestedRisky = Math.min(risky, reduceTo);
      if (nearFloor) {
        triggers.push({
          id: "floor_near",
          level: "info",
          label: "接近保级底线",
          detail: "缓冲只剩 " + fmtCentsAsYuan(buffer) + "，占底线 " + fmtPct(buffer / floor * 100) + "（提醒线 " + fmtPct(floorNearPct) + "）。",
          action: "不新增进攻端仓位，先让安全端利息把缓冲攒回来。",
          amountCents: 0
        });
      }
    }

    const move = suggestedRisky - risky;
    return Object.assign({
      needsRebalance: triggers.some(function (t) { return t.level !== "info"; }),
      totalCents: total,
      riskyPct: riskyPct,
      safePct: round(100 - riskyPct, 4),
      targetRiskyPct: targetPct,
      bandPct: bandPct,
      driftPct: driftPct,
      bufferCents: buffer,
      maxRiskyByFloorCents: maxByFloor,
      triggers: triggers,
      notEvaluated: notEvaluated,
      suggested: {
        riskyCents: suggestedRisky,
        safeCents: total - suggestedRisky,
        moveCents: move,
        direction: move < 0 ? "RISKY_TO_SAFE" : (move > 0 ? "SAFE_TO_RISKY" : "NONE")
      },
      missing: c.missing,
      invalid: c.invalid
    }, meta(inp));
  }

  return {
    VERSION: VERSION,
    HANDOFF_BASELINE: HANDOFF_BASELINE,
    ERP_SIGMA_BANDS: ERP_SIGMA_BANDS,
    ERP_ZONES: ERP_ZONES,
    ERP_HISTORY_DEFAULTS: ERP_HISTORY_DEFAULTS,
    DIVIDEND_TAX_DEFAULTS: DIVIDEND_TAX_DEFAULTS,
    AH_ALERT_DEFAULTS: AH_ALERT_DEFAULTS,
    VALUE_TRAP_THRESHOLDS: VALUE_TRAP_THRESHOLDS,
    NET_CASH_THRESHOLDS: NET_CASH_THRESHOLDS,
    MOAT_TYPES: MOAT_TYPES,
    WHITELIST_CRITERIA: WHITELIST_CRITERIA,
    WHITELIST_SEED: WHITELIST_SEED,
    VALUE_POD_GATE_DEFAULTS: VALUE_POD_GATE_DEFAULTS,
    BARBELL_DEFAULTS: BARBELL_DEFAULTS,
    computeErp: computeErp,
    erpHistoryStats: erpHistoryStats,
    classifyErpZone: classifyErpZone,
    erpThermometer: erpThermometer,
    handoffBaselineErp: handoffBaselineErp,
    shareholderYield: shareholderYield,
    detectValueTrap: detectValueTrap,
    netCashRatio: netCashRatio,
    ahComparison: ahComparison,
    screenValueWhitelist: screenValueWhitelist,
    validateWhitelist: validateWhitelist,
    valuePodEntryGate: valuePodEntryGate,
    computeBarbell: computeBarbell,
    barbellRebalance: barbellRebalance,
    fmtPct: fmtPct,
    fmtSignedPct: fmtSignedPct,
    fmtSigma: fmtSigma,
    fmtYuan: fmtYuan,
    fmtCentsAsYuan: fmtCentsAsYuan,
    fmtNum: fmtNum
  };
});
