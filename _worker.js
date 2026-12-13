const VERSION = "4.1.0";
const CORS_HEADERS = {
"Access-Control-Allow-Origin": "*",
"Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
"Access-Control-Allow-Headers": "Content-Type, Accept, If-Match, X-GuanChao-Pin",
"Access-Control-Max-Age": "86400"
};
function jsonResponse(payload, status = 200, extraHeaders = {}) {
return new Response(JSON.stringify(payload), {
status,
headers: Object.assign({
"Content-Type": "application/json; charset=utf-8",
"Cache-Control": "no-store"
}, CORS_HEADERS, extraHeaders)
});
}
/* @generated:symbol_resolver:begin — 由 scripts/sync_worker.js 从 assets/symbol_resolver.js 生成，勿在此处手改 */
const GuanChaoSymbols = (function () {
  const INDEX_REGISTRY = {
    sh000001: { symbol: "sh000001", exchange: "sh", code: "000001", name: "上证指数", longName: "上证综合指数" },
    sz399001: { symbol: "sz399001", exchange: "sz", code: "399001", name: "深证成指", longName: "深证成份指数" },
    sz399006: { symbol: "sz399006", exchange: "sz", code: "399006", name: "创业板指", longName: "创业板指数" },
    sh000688: { symbol: "sh000688", exchange: "sh", code: "000688", name: "科创50", longName: "上证科创板50成份指数" },
    bj899050: { symbol: "bj899050", exchange: "bj", code: "899050", name: "北证50", longName: "北证50成份指数" },
    sh000300: { symbol: "sh000300", exchange: "sh", code: "000300", name: "沪深300", longName: "沪深300指数" }
  };
  const INDEX_KEYS = ["sh000001", "sz399001", "sz399006", "sh000688", "bj899050", "sh000300"];

  // 单日跳变上限（%）：超过即视为脏数据。指数取 12%，个股取 35%（北交所 ±30% 之上留余量）。
  const JUMP_LIMIT_PCT = { index: 12, stock: 35 };

  const EM_MARKET = { sh: "1", sz: "0", bj: "0" };
  const VENDOR_SUFFIX = { sh: "SH", sz: "SZ", bj: "BJ" };
  const SUFFIX_TO_EXCHANGE = { SH: "sh", SS: "sh", SZ: "sz", BJ: "bj" };

  function fail(reason) {
    return { ok: false, reason: reason, symbol: null, exchange: null, code: null, kind: null, stateKey: null, emSecid: null, name: null, ambiguous: false };
  }

  // 沪市 000xxx、深市 399xxx 与北交所 899xxx 号段只发行指数。
  function isIndexSegment(exchange, code) {
    return (exchange === "sh" && /^000\d{3}$/.test(code)) || (exchange === "sz" && /^399\d{3}$/.test(code)) || (exchange === "bj" && /^899\d{3}$/.test(code));
  }

  function exchangeOfStockCode(code) {
    if (/^92/.test(code) || /^[84]/.test(code)) return "bj";
    if (/^[659]/.test(code)) return "sh";
    return "sz";
  }

  function build(exchange, code, ambiguous) {
    const symbol = exchange + code;
    const isIndex = isIndexSegment(exchange, code);
    const reg = INDEX_REGISTRY[symbol];
    return {
      ok: true,
      reason: null,
      symbol: symbol,
      exchange: exchange,
      code: code,
      kind: isIndex ? "index" : "stock",
      stateKey: isIndex ? symbol : code,
      emSecid: EM_MARKET[exchange] + "." + code,
      name: reg ? reg.name : null,
      ambiguous: Boolean(ambiguous)
    };
  }

  /**
   * @param {string|number} raw  "sh000001" | "000001.SZ" | "600519" | 600519 …
   * @param {{kind?: "index"|"stock", ambiguousDefault?: "index"|"stock"}} [opts]
   *   kind: 调用方明确知道自己要指数还是个股时传入；
   *   ambiguousDefault: 裸码 000001/000300 且未给 kind 时的取向，默认 "stock"。
   */
  function resolveCanonicalSymbol(raw, opts) {
    const o = opts || {};
    let text;
    if (typeof raw === "number") {
      if (!Number.isInteger(raw)) return fail("not_a_code");
      text = String(raw);
    } else if (typeof raw === "string") {
      text = raw.trim();
    } else {
      return fail("not_a_code");
    }
    if (!text) return fail("empty");

    let exchange = null;
    let code = null;
    const prefixed = text.match(/^(sh|sz|bj)(\d{6})$/i);
    const suffixed = text.match(/^(\d{6})\.([A-Za-z]{2})$/);
    if (prefixed) {
      exchange = prefixed[1].toLowerCase();
      code = prefixed[2];
    } else if (suffixed) {
      exchange = SUFFIX_TO_EXCHANGE[suffixed[2].toUpperCase()] || null;
      code = suffixed[1];
      if (!exchange) return fail("unknown_suffix");
    } else if (/^\d{6}$/.test(text)) {
      code = text;
    } else {
      return fail("not_a_code");
    }

    if (exchange) {
      const res = build(exchange, code, false);
      if (o.kind && o.kind !== res.kind) return fail("kind_mismatch");
      return res;
    }

    // 裸码：399xxx 只可能是深市指数，899xxx 只可能是北证指数；000xxx 中与沪市指数重号的才有歧义。
    if (/^399\d{3}$/.test(code)) {
      if (o.kind === "stock") return fail("kind_mismatch");
      return build("sz", code, false);
    }
    if (/^899\d{3}$/.test(code)) {
      if (o.kind === "stock") return fail("kind_mismatch");
      return build("bj", code, false);
    }
    const collidesWithIndex = Boolean(INDEX_REGISTRY["sh" + code]);
    if (o.kind === "index") {
      if (!/^000\d{3}$/.test(code)) return fail("kind_mismatch");
      return build("sh", code, collidesWithIndex);
    }
    if (collidesWithIndex && o.kind !== "stock" && o.ambiguousDefault === "index") {
      return build("sh", code, true);
    }
    return build(exchangeOfStockCode(code), code, collidesWithIndex);
  }

  function isIndexKey(key) {
    return typeof key === "string" && Object.prototype.hasOwnProperty.call(INDEX_REGISTRY, key);
  }

  function stateKeyOf(raw) {
    const r = resolveCanonicalSymbol(raw);
    return r.ok ? r.stateKey : null;
  }

  function toTencentSymbol(raw) {
    const r = resolveCanonicalSymbol(raw);
    return r.ok ? r.symbol : null;
  }

  function toVendorCode(raw) {
    const r = resolveCanonicalSymbol(raw);
    return r.ok ? r.code + "." + VENDOR_SUFFIX[r.exchange] : null;
  }

  // 指数没有除权除息，一律走不复权节点；个股默认前复权。
  function klineAdjFor(raw, requested) {
    const r = resolveCanonicalSymbol(raw);
    if (r.ok && r.kind === "index") return "none";
    return requested === "hfq" || requested === "none" ? requested : "qfq";
  }

  function isValidBar(b) {
    if (!b) return false;
    const vals = [b.o, b.h, b.l, b.c];
    for (let i = 0; i < vals.length; i++) {
      if (typeof vals[i] !== "number" || !Number.isFinite(vals[i]) || vals[i] <= 0) return false;
    }
    return b.h >= b.l;
  }

  /**
   * 写入任何 K 线缓存之前的防呆门卫。
   * @param {Array<{d:string,o:number,h:number,l:number,c:number}>} bars 升序
   * @param {{kind?:string, refClose?:number, period?:string, allowJump?:boolean}} opts
   *   refClose: 已知可信的基准收盘（实时行情昨收，或内置日线末根）；
   *   allowJump: 新股首日 / 恢复上市等确实不设涨跌幅的情形由调用方显式放行。
   */
  function sanityGateBars(bars, opts) {
    const o = opts || {};
    const kind = o.kind === "index" ? "index" : "stock";
    const limit = JUMP_LIMIT_PCT[kind];
    const result = { ok: true, reason: null, detail: "", kind: kind, limitPct: limit, deviationPct: null, refChecked: false };
    function reject(reason, detail) {
      result.ok = false;
      result.reason = reason;
      result.detail = detail;
      return result;
    }
    if (!Array.isArray(bars) || bars.length === 0) return reject("empty", "K线序列为空");
    for (let i = 0; i < bars.length; i++) {
      if (!isValidBar(bars[i])) return reject("bad_bar", "第 " + (i + 1) + " 根K线含非法价格（" + (bars[i] && bars[i].d) + "）");
    }
    const last = bars[bars.length - 1];
    const ref = Number(o.refClose);
    if (Number.isFinite(ref) && ref > 0) {
      result.refChecked = true;
      result.deviationPct = +((last.c / ref - 1) * 100).toFixed(2);
      if (!o.allowJump && Math.abs(result.deviationPct) > limit) {
        return reject(
          "ref_close_mismatch",
          "末根收盘 " + last.c + " 相对基准收盘 " + ref + " 偏离 " + result.deviationPct + "%，超过" + (kind === "index" ? "指数" : "个股") + " ±" + limit + "% 门限，疑似串码或脏数据"
        );
      }
    }
    // 周/月/分钟线的相邻收盘可以合理地超过单日门限，只对日线查序列内跳变。
    const period = o.period || "day";
    if (period === "day" && !o.allowJump) {
      for (let i = 1; i < bars.length; i++) {
        const movePct = (bars[i].c / bars[i - 1].c - 1) * 100;
        if (Math.abs(movePct) > limit) {
          return reject("inner_jump", bars[i].d + " 单日收盘跳变 " + movePct.toFixed(2) + "%（" + bars[i - 1].c + " → " + bars[i].c + "），超过 ±" + limit + "% 门限");
        }
      }
    }
    return result;
  }

  // 4.1 起边缘接口在响应里回写解析后的身份；若与请求不符，直接判脏。
  function assertSameInstrument(requested, response) {
    const want = resolveCanonicalSymbol(requested);
    if (!want.ok) return { ok: false, reason: "bad_request_symbol" };
    const got = response && response.symbol;
    if (!got) return { ok: true, reason: "identity_absent" };
    if (String(got).toLowerCase() !== want.symbol) return { ok: false, reason: "identity_mismatch", want: want.symbol, got: String(got) };
    if (response.kind && response.kind !== want.kind) return { ok: false, reason: "kind_mismatch", want: want.kind, got: response.kind };
    return { ok: true, reason: null };
  }

  return {
    VERSION: "4.1.0",
    INDEX_REGISTRY: INDEX_REGISTRY,
    INDEX_KEYS: INDEX_KEYS,
    JUMP_LIMIT_PCT: JUMP_LIMIT_PCT,
    resolveCanonicalSymbol: resolveCanonicalSymbol,
    isIndexKey: isIndexKey,
    stateKeyOf: stateKeyOf,
    toTencentSymbol: toTencentSymbol,
    toVendorCode: toVendorCode,
    klineAdjFor: klineAdjFor,
    sanityGateBars: sanityGateBars,
    assertSameInstrument: assertSameInstrument
  };
})();
/* @generated:symbol_resolver:end */
/* @generated:swing_quant_engine:begin — 由 scripts/sync_worker.js 从 assets/swing_quant_engine.js 整份生成，勿在此处手改 */
;/* 澜枢 A 股波段雷达 v3.4.0 — 收束波段通道引擎、整手仓位点位提醒、板块题材共振、中美官方透明情绪与开源量化因子/历史相似匹配实验室
 * 零幻觉与防过拟合原则：
 * 1. 波段体系唯一主轴：20日趋势箱体 (Donchian20/MA20) + ATR14 波动包络，消除追突破与买回踩左右互搏；
 * 2. 情绪指标100%公开原始数值、权重、归一化公式与官方出处 URL（含美股 CNN F&G / AAII / Cboe PCR & NAAIM）；
 * 3. 开源量化因子严格基于单标真实前复权日线 OHLCV 时序计算，历史相似匹配严守 11 日禁运期、T+1 锁仓、0.30% 双边摩擦与三道防过拟合门控。
 */
(function (global) {
  'use strict';

  function round2(v) { return Math.round(Number(v) * 100) / 100; }
  function round4(v) { return Math.round(Number(v) * 10000) / 10000; }
  function clip(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function median(arr) {
    if (!arr || !arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
  }

  function quantile(arr, q) {
    if (!arr || !arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var pos = (s.length - 1) * clip(q, 0, 1);
    var lo = Math.floor(pos), hi = Math.min(s.length - 1, lo + 1);
    var frac = pos - lo;
    return s[lo] + (s[hi] - s[lo]) * frac;
  }

  // 标准正态分布 CDF 与逆函数 (Abramowitz & Stegun / Beasley-Springer-Moro) — 供缩减夏普比率 DSR 使用
  function normCdf(x) {
    if (!Number.isFinite(x)) return 0.5;
    if (x > 8) return 1;
    if (x < -8) return 0;
    var sign = x < 0 ? -1 : 1;
    var z = Math.abs(x) / Math.SQRT2;
    var t = 1 / (1 + 0.3275911 * z);
    var erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
    return 0.5 * (1 + sign * erf);
  }

  function normInv(p) {
    var q = clip(p, 1e-9, 1 - 1e-9);
    var a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    var b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    var c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    var d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    var pLow = 0.02425, pHigh = 1 - pLow, r, x;
    if (q < pLow) {
      r = Math.sqrt(-2 * Math.log(q));
      x = (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
    } else if (q <= pHigh) {
      r = q - 0.5;
      var r2 = r * r;
      x = (((((a[0] * r2 + a[1]) * r2 + a[2]) * r2 + a[3]) * r2 + a[4]) * r2 + a[5]) * r / (((((b[0] * r2 + b[1]) * r2 + b[2]) * r2 + b[3]) * r2 + b[4]) * r2 + 1);
    } else {
      r = Math.sqrt(-2 * Math.log(1 - q));
      x = -(((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
    }
    return x;
  }

  // 停牌前置清洗：剔除 V <= 0 的空心K线
  function cleanTradableBars(bars) {
    if (!Array.isArray(bars)) return [];
    return bars.filter(function (b) {
      return b && Number(b.c) > 0 && Number(b.h) > 0 && Number(b.l) > 0 && Number(b.v) > 0;
    });
  }

  // Wilder RSI14 (标准指数平滑)
  function calcWilderRsiSeries(bars, period) {
    var n = period || 14;
    var len = bars.length;
    var out = new Array(len).fill(null);
    if (len <= n) return out;
    var up = 0, dn = 0;
    for (var i = 1; i <= n; i++) {
      var diff = bars[i].c - bars[i - 1].c;
      if (diff > 0) up += diff; else dn -= diff;
    }
    up /= n; dn /= n;
    out[n] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    for (var k = n + 1; k < len; k++) {
      var d = bars[k].c - bars[k - 1].c;
      up = (up * (n - 1) + (d > 0 ? d : 0)) / n;
      dn = (dn * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[k] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    }
    return out;
  }

  function calcAtr14At(bars, idx) {
    if (!bars || idx < 1) return 0;
    var start = Math.max(1, idx - 13);
    var sum = 0, cnt = 0;
    for (var i = start; i <= idx; i++) {
      var h = bars[i].h, l = bars[i].l, pc = bars[i - 1].c;
      sum += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      cnt++;
    }
    return cnt > 0 ? sum / cnt : (bars[idx].h - bars[idx].l);
  }



  // ==================== 二、GitHub 开源低共线性 8 因子引擎 ====================
  var GITHUB_FACTOR_DEFS = [
    {
      id: 'RSV20',
      name: 'RSV20 · 20日箱体价格分位',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: '(C_t - min(L,20)) / (max(H,20) - min(L,20))',
      direction: '负向均值回归（低位吸筹 / 高位止盈）',
      buyZoneText: '0.10 ~ 0.35（箱体下沿支撑区）',
      trimZoneText: '0.78 ~ 1.00（箱体上沿压力区）'
    },
    {
      id: 'RESI20',
      name: 'RESI20 · 20日OLS去斜率归一化残差',
      repo: 'microsoft/qlib (rolling.pyx)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/data/_libs/rolling.pyx',
      formula: '(C_t - (mean(C,20) + 9.5 * slope_OLS20)) / C_t',
      direction: '负向均值回归（剥离趋势斜率后的真实回踩深度）',
      buyZoneText: '-4.8% ~ -1.0%（趋势线下方健康洗盘）',
      trimZoneText: '> +5.0%（短期脱离趋势线过热）'
    },
    {
      id: 'IMXD20',
      name: 'IMXD20 · 20日高低极值时序差',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: '(argmax(H,20) - argmin(L,20)) / 20',
      direction: '正向右侧结构（区分上升回踩与下跌中继）',
      buyZoneText: '+0.15 ~ +0.85（前低在先、前高在后回踩）',
      trimZoneText: '< -0.20（高点在先、重心下移禁抄底）'
    },
    {
      id: 'ER20',
      name: 'ER20 · 考夫曼路径效率系数',
      repo: 'bukosabino/ta (KAMAIndicator)',
      repoUrl: 'https://github.com/bukosabino/ta',
      formula: '|C_t - C_{t-20}| / sum(|C_i - C_{i-1}|, 20)',
      direction: '政体信噪比门控（拦截泥沙俱下单边急跌）',
      buyZoneText: '0.05 ~ 0.48（箱体往复或稳健趋势）',
      trimZoneText: '> 0.50 且净跌（单边杀跌强制熔断抄底）'
    },
    {
      id: 'CORD20',
      name: 'CORD20 · 20日量价变动对数相关度',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: 'corr(C_t/C_{t-1}, ln(V_t/V_{t-1} + 1), 20)',
      direction: '正向筹码锁定（涨放量、跌缩量）',
      buyZoneText: '>= +0.08（回踩缩量洗盘健康）',
      trimZoneText: '< -0.15（下跌放量派发一票否决）'
    },
    {
      id: 'WVMA20',
      name: 'WVMA20 · 20日量价冲击变异系数',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: 'std(|ret_1d| * V, 20) / mean(|ret_1d| * V, 20)',
      direction: '负向低波企稳（过滤游资天量对倒巨震）',
      buyZoneText: '0.40 ~ 1.30（换手温和可控）',
      trimZoneText: '> 1.60（异常天量巨震规避）'
    },
    {
      id: 'CMF20',
      name: 'CMF20 · 20日佳庆日内资金承接流',
      repo: 'bukosabino/ta (ChaikinMoneyFlow)',
      repoUrl: 'https://github.com/bukosabino/ta',
      formula: 'sum(((2C - H - L)/(H - L)) * V, 20) / sum(V, 20)',
      direction: '正向暗盘承接（下影线与阳线资金净沉淀）',
      buyZoneText: '>= +0.03（底部有实质买盘承接）',
      trimZoneText: '< -0.15（连续冲高回落派发）'
    },
    {
      id: 'ALPHA54',
      name: 'Alpha#54 · 探底承接防追高反转因子',
      repo: 'WorldQuant Alpha101 (yli188)',
      repoUrl: 'https://github.com/yli188/WorldQuant_alpha101_code',
      formula: '((C - L) / (H - L + 1e-4)) * (O / C)^5',
      direction: '正向短期止跌触发（奖探底回升、惩罚日内暴涨追高）',
      buyZoneText: '>= 0.50（探底收高且非日内暴拉大阳）',
      trimZoneText: '< 0.22（光脚阴线杀跌未企稳）'
    }
  ];

  // 在任意下标 idx (>=20) 计算 8 大开源因子 + 5 维 K-NN 状态特征
  function computeFactorsAt(rawBars, idx, precomputedRsi14) {
    var bars = rawBars;
    if (!bars || idx < 20 || idx >= bars.length) return null;
    var cur = bars[idx];
    if (!cur || cur.c <= 0) return null;

    var hh = -Infinity, ll = Infinity;
    var kMax = 1, kMin = 1;
    var sumC = 0, sumV = 0, sumV5 = 0;
    var cmfNum = 0;
    var pathSum = 0;

    for (var k = 1; k <= 20; k++) {
      var b = bars[idx - 20 + k];
      var bPrev = bars[idx - 20 + k - 1];
      if (b.h > hh) { hh = b.h; kMax = k; }
      if (b.l < ll) { ll = b.l; kMin = k; }
      sumC += b.c;
      var v = Math.max(1, Number(b.v || 0));
      sumV += v;
      if (k > 15) sumV5 += v;
      pathSum += Math.abs(b.c - bPrev.c);
      var mult = b.h > b.l ? ((2 * b.c - b.h - b.l) / (b.h - b.l)) : 0;
      cmfNum += mult * v;
    }

    var meanC = sumC / 20;
    var vma20 = sumV / 20;
    var vma5 = sumV5 / 5;
    var rsv20 = hh > ll ? (cur.c - ll) / (hh - ll) : 0.5;

    // RESI20: OLS x_k = 1..20, Sxx = 665
    var sxy = 0;
    for (var j = 1; j <= 20; j++) {
      sxy += (j - 10.5) * (bars[idx - 20 + j].c - meanC);
    }
    var beta20 = sxy / 665;
    var cHat = meanC + 9.5 * beta20;
    var resi20 = (cur.c - cHat) / cur.c;

    var imxd20 = (kMax - kMin) / 20;
    var netMove20 = cur.c - bars[idx - 20].c;
    var er20 = Math.abs(netMove20) / (pathSum + 1e-12);

    // CORD20 & WVMA20
    var uArr = new Array(20), vArr = new Array(20), xArr = new Array(20);
    var sumU = 0, sumLv = 0, sumX = 0;
    for (var m = 0; m < 20; m++) {
      var bi = bars[idx - 19 + m];
      var bp = bars[idx - 20 + m];
      var u = bp.c > 0 ? bi.c / bp.c : 1;
      var lv = Math.log(Math.max(1, bi.v) / Math.max(1, bp.v) + 1);
      var xImp = Math.abs(u - 1) * Math.max(1, bi.v);
      uArr[m] = u; vArr[m] = lv; xArr[m] = xImp;
      sumU += u; sumLv += lv; sumX += xImp;
    }
    var muU = sumU / 20, muLv = sumLv / 20, muX = sumX / 20;
    var covUV = 0, varU = 0, varLv = 0, varX = 0;
    for (var q = 0; q < 20; q++) {
      var du = uArr[q] - muU, dv = vArr[q] - muLv, dx = xArr[q] - muX;
      covUV += du * dv;
      varU += du * du;
      varLv += dv * dv;
      varX += dx * dx;
    }
    var cord20 = (varU > 0 && varLv > 0) ? covUV / (Math.sqrt(varU * varLv) + 1e-12) : 0;
    var wvma20 = muX > 0 ? Math.sqrt(varX / 19) / (muX + 1e-12) : 0;
    var cmf20 = sumV > 0 ? cmfNum / sumV : 0;

    var alpha54 = cur.h > cur.l
      ? ((cur.c - cur.l) / (cur.h - cur.l + 1e-4)) * Math.pow(cur.o / cur.c, 5)
      : 0;

    var rsi14 = precomputedRsi14 ? precomputedRsi14[idx] : null;
    if (rsi14 === null || rsi14 === undefined) {
      var rsArr = calcWilderRsiSeries(bars.slice(0, idx + 1), 14);
      rsi14 = rsArr[rsArr.length - 1];
    }
    var ret3d = idx >= 3 && bars[idx - 3].c > 0 ? (cur.c / bars[idx - 3].c - 1) : 0;
    var bias20 = meanC > 0 ? (cur.c - meanC) / meanC : 0;
    var logVolRatio = Math.log((vma5 + 1e-9) / (vma20 + 1e-9));
    var volRatioDay = vma20 > 0 ? Math.max(1, cur.v) / vma20 : 1;

    return {
      date: cur.d,
      close: cur.c,
      hh20: hh,
      ll20: ll,
      ma20: round2(meanC),
      slope20: round4(beta20),
      RSV20: round4(clip(rsv20, 0, 1)),
      RESI20: round4(resi20),
      IMXD20: round4(imxd20),
      ER20: round4(er20),
      erSignedDir: netMove20 >= 0 ? 1 : -1,
      CORD20: round4(clip(cord20, -1, 1)),
      WVMA20: round4(wvma20),
      CMF20: round4(clip(cmf20, -1, 1)),
      ALPHA54: round4(clip(alpha54, 0, 2.5)),
      RSI14: rsi14 !== null ? round2(rsi14) : 50,
      RET3D: round4(ret3d),
      BIAS20: round4(bias20),
      LOG_VOL5_20: round4(logVolRatio),
      VOL_RATIO_DAY: round2(volRatioDay)
    };
  }

  function computeStockFactors(rawBars, livePrice) {
    var bars = cleanTradableBars(rawBars);
    if (bars.length < 21) return null;
    if (Number.isFinite(livePrice) && livePrice > 0) {
      bars = bars.slice();
      var last = Object.assign({}, bars[bars.length - 1]);
      last.c = +livePrice;
      if (livePrice > last.h) last.h = +livePrice;
      if (livePrice < last.l) last.l = +livePrice;
      bars[bars.length - 1] = last;
    }
    var rsiSeries = calcWilderRsiSeries(bars, 14);
    return computeFactorsAt(bars, bars.length - 1, rsiSeries);
  }

  // ==================== 三、收束波段通道决策引擎 & 100股整手加减仓点位计算器 ====================
  function roundLot(shares, boardMin) {
    var minLot = boardMin || 100;
    var n = Math.floor(Math.max(0, shares) / 100) * 100;
    if (n > 0 && n < minLot) return minLot;
    return n;
  }

  // 交易计划的「节奏档」。
  // TACTICAL = v4.0 的短线箱体口径（0.98×MA20 止损、20 日箱体上沿减仓），区间窄、动作多，只适合试仓。
  // SWING    = 波段口径：止损距离取 2.2 倍 ATR（夹在 MA20 的 5.5%~9% 之间），第一减仓位取 max(+8%, 1.5R)，
  //            止损与减仓位之间是「持有等待区」，区间内的日内波动不产生任何操作。
  // 区间宽度由波动率决定，仓位大小由止损距离反推（riskPerTradeYuan ÷ 每股止损距离），而不是反过来。
  // riskPerTradeYuan / maxPositionYuan：null = 不知道（没有账户档案，退回整手提示）；0 = 知道且为零（不开新仓）
  var PLAN_PROFILE = { mode: 'TACTICAL', riskPerTradeYuan: null, maxPositionYuan: null };
  function setPlanProfile(p) {
    if (!p || typeof p !== 'object') return getPlanProfile();
    if (p.mode === 'SWING' || p.mode === 'TACTICAL') PLAN_PROFILE.mode = p.mode;
    ['riskPerTradeYuan', 'maxPositionYuan'].forEach(function (k) {
      if (p[k] === null) PLAN_PROFILE[k] = null;
      else if (p[k] !== undefined && Number.isFinite(Number(p[k])) && Number(p[k]) >= 0) PLAN_PROFILE[k] = Number(p[k]);
    });
    return getPlanProfile();
  }
  /* 卡片上单独展示的「保护价」：有计划就用计划的止损（同一张卡只出现一条线）；
   * K 线不够算计划时退回旧规则：现价下方 6.5% 与 MA20 下方 2% 取高者。 */
  function getPlanProfile() {
    return { mode: PLAN_PROFILE.mode, riskPerTradeYuan: PLAN_PROFILE.riskPerTradeYuan, maxPositionYuan: PLAN_PROFILE.maxPositionYuan };
  }

  /* 这一轮持仓里已经做过几次获利减仓：从最近一笔买入（或成本校准）往后数，成交价高于成本的卖出。
   * 亏着卖的不算；再买入就算新一轮，从 0 重新数。没有成交明细的持仓按 0 处理。 */
  function countProfitTrims(holding, costYuan) {
    var lots = holding && Array.isArray(holding.lots) ? holding.lots : [];
    if (!(costYuan > 0)) return 0;
    var n = 0;
    for (var i = lots.length - 1; i >= 0; i--) {
      var t = String((lots[i] && lots[i].type) || '').toUpperCase();
      if (t === 'BUY' || t === 'ANCHOR') break;
      if (t === 'SELL' && Number(lots[i].priceCents) / 100 > costYuan) n++;
    }
    return n;
  }
  function computeUnifiedSwingPlan(stock, rawBars, holding, advisoryItem, opts) {
    // 价位的最小单位：场内基金 0.001，其余 0.01（由内核按品种传入）
    var round2 = opts && opts.priceDecimals === 3 ? function (v) { return Math.round(Number(v) * 1000) / 1000; } : function (v) { return Math.round(Number(v) * 100) / 100; };
    var planMode = opts && (opts.mode === 'SWING' || opts.mode === 'TACTICAL') ? opts.mode : PLAN_PROFILE.mode;
    var isSwing = planMode === 'SWING';
    var bars = cleanTradableBars(rawBars);
    var px = Number(stock && (stock.px || stock.close || stock.close_1207)) || (bars.length ? bars[bars.length - 1].c : 0);
    var ret1 = Number(stock && (stock.ret1 !== undefined ? stock.ret1 : stock.ret1_1207_pct)) || 0;
    var code = String((stock && stock.code) || '');
    var name = String((stock && stock.name) || code);
    var isStarBoard = /^688/.test(code);
    var minBuyLot = isStarBoard ? 200 : 100;

    // closedBarsOnly：价位只由传入的（已收盘）日线决定——不把现价揉进最后一根 K 线，也不采用行情对象上带的均线字段。
    // 决策内核固定用这个口径，所以盘中现价怎么跳，止损和买卖区都不会动；现价只用来判断「现在处在哪个区」。
    var frozen = !!(opts && opts.closedBarsOnly);
    if (frozen && !(px > 0)) px = bars.length ? bars[bars.length - 1].c : 0;
    var smaClose = function (k) {
      if (bars.length < k) return 0;
      var s = 0;
      for (var i = bars.length - k; i < bars.length; i++) s += Number(bars[i].c);
      return s / k;
    };
    if (!frozen && bars.length >= 2) {
      bars = bars.slice();
      var tail = Object.assign({}, bars[bars.length - 1]);
      if (px > 0) {
        tail.c = px;
        if (px > tail.h) tail.h = px;
        if (px < tail.l) tail.l = px;
      }
      bars[bars.length - 1] = tail;
    }

    var win20 = bars.length >= 20 ? bars.slice(-20) : bars;
    var ma5 = frozen ? (smaClose(5) || px) : stock && stock.simMa5 ? Number(stock.simMa5) : (bars.length ? bars[bars.length - 1].ma5 || px : px);
    var ma20 = frozen ? (smaClose(20) || px) : stock && stock.simMa20 ? Number(stock.simMa20) : (bars.length ? bars[bars.length - 1].ma20 || px : px);
    var ma50 = frozen ? (smaClose(50) || ma20) : stock && stock.ma50 ? Number(stock.ma50) : (bars.length ? bars[bars.length - 1].ma50 || ma20 : ma20);
    var ma50Slope5 = frozen ? (function () { if (bars.length < 55) return 0; var a = 0, b = 0; for (var i = bars.length - 50; i < bars.length; i++) a += Number(bars[i].c); for (var j = bars.length - 55; j < bars.length - 5; j++) b += Number(bars[j].c); return (a - b) / 50; })() : Number(stock && stock.ma50_slope5 || 0);
    var atr = bars.length >= 15 ? calcAtr14At(bars, bars.length - 1) : Math.max(0.02 * px, 0.05);

    var highs20 = win20.map(function (b) { return b.h; });
    var lows20 = win20.map(function (b) { return b.l; });
    var rawH20 = highs20.length ? Math.max.apply(null, highs20) : px * 1.05;
    var rawL20 = lows20.length ? Math.min.apply(null, lows20) : px * 0.95;

    // 采用 85% 分位有效箱体上沿 + ATR 包络，防止 15 天前单根脉冲长针把止盈位顶到够不着的虚高位置
    var q85High = highs20.length >= 5 ? quantile(highs20, 0.85) : rawH20;
    var recent10High = win20.length >= 10 ? Math.max.apply(null, win20.slice(-10).map(function (b) { return b.h; })) : rawH20;
    var effBoxHigh = round2(Math.max(ma20 + 0.95 * atr, Math.min(rawH20, Math.max(q85High, Math.min(recent10High, ma20 + 1.85 * atr)))));
    var hardStop = round2(0.98 * ma20);
    var effBoxLow = round2(Math.max(rawL20, Math.min(hardStop, ma20 - 0.85 * atr)));

    // 低吸击球区与上沿减仓区
    var buyLow = round2(Math.max(hardStop, ma20 - 0.45 * atr));
    var buyHigh = round2(Math.max(buyLow + 0.02, ma20 + 0.30 * atr));
    var bodyHigh20 = win20.length ? Math.max.apply(null, win20.map(function (b) { return Math.max(b.o, b.c); })) : effBoxHigh;
    var q72High = highs20.length >= 5 ? quantile(highs20, 0.72) : bodyHigh20;
    var t1TrimLow = round2(Math.max(buyHigh + 0.15 * atr, Math.min(q72High, bodyHigh20 - 0.25 * atr)));
    var t1TrimHigh = round2(Math.max(t1TrimLow + 0.05, bodyHigh20));
    var trimLow = round2(Math.max(t1TrimLow, effBoxHigh - 0.38 * atr));
    var trimHigh = round2(Math.max(trimLow + 0.03, effBoxHigh + 0.12 * atr));

    // 持仓信息提前取：波段档的减仓位以成本为锚
    var holdShares0 = holding ? Math.max(0, Math.round(Number(holding.shares || holding.totalShares || 0))) : 0;
    var holdCost0 = holding && Number(holding.cost) > 0 ? Number(holding.cost) : 0;
    var riskR = 0;
    var stopBasis = 'box';
    var entryRef = ma20;
    var trimStage = 0;
    if (isSwing) {
      riskR = clip(2.2 * atr, 0.055 * ma20, 0.09 * ma20);
      stopBasis = 2.2 * atr < 0.055 * ma20 ? 'floor' : 2.2 * atr > 0.09 * ma20 ? 'cap' : 'atr';
      hardStop = round2(ma20 - riskR);
      // 持仓：止损不低于成本下方 7%（账户硬止损上限），两者取高
      if (holdShares0 > 0 && holdCost0 > 0 && round2(holdCost0 * 0.93) > hardStop) {
        hardStop = round2(holdCost0 * 0.93);
        stopBasis = 'cost';
      }
      effBoxLow = round2(Math.min(rawL20, hardStop));
      buyLow = round2(Math.max(hardStop + 0.25 * riskR, ma20 - 0.8 * atr));
      buyHigh = round2(Math.max(buyLow + 0.02, ma20 + 0.5 * atr));
      entryRef = holdShares0 > 0 && holdCost0 > 0 ? holdCost0 : ma20;
      // 减仓阶梯：每档 = max(8%, 1.5R)。已经获利减过 k 次，下一档就是第 k+1 档，不会停在原地反复提示
      trimStage = holdShares0 > 0 ? countProfitTrims(holding, holdCost0) : 0;
      var trimStep = Math.max(0.08 * entryRef, 1.5 * riskR);
      // 减过仓以后，剩下的部分止损抬到成本价
      if (trimStage >= 1 && round2(holdCost0) > hardStop) {
        hardStop = round2(holdCost0);
        stopBasis = 'breakeven';
        effBoxLow = round2(Math.min(rawL20, hardStop));
      }
      t1TrimLow = round2(entryRef + (trimStage + 1) * trimStep);
      t1TrimHigh = round2(t1TrimLow + 0.5 * riskR);
      trimLow = round2(Math.max(t1TrimHigh + 0.01, entryRef + (trimStage + 2) * trimStep));
      trimHigh = round2(trimLow + 0.5 * riskR);
      effBoxHigh = round2(Math.max(effBoxHigh, t1TrimLow));
    }

    var chanSpan = Math.max(0.01, trimHigh - hardStop);
    var chanPos = clip((px - hardStop) / chanSpan, -0.25, 1.35);

    var curBar = bars.length ? bars[bars.length - 1] : { o: px, h: px, l: px, c: px };
    var prevBar = bars.length >= 2 ? bars[bars.length - 2] : curBar;
    var prev2Bar = bars.length >= 3 ? bars[bars.length - 3] : prevBar;
    var prevRet = prev2Bar.c > 0 ? ((prevBar.c / prev2Bar.c) - 1) * 100 : 0;
    var barClosePos = curBar.h > curBar.l ? (curBar.c - curBar.l) / (curBar.h - curBar.l) : 0.5;
    var bias20Pct = ma20 > 0 ? ((px / ma20) - 1) * 100 : 0;

    // 监管 / 高危陷阱否决
    var isSt = Boolean(stock && (stock.isStStock || /ST/i.test(name)));
    var isInv = Boolean(stock && stock.isActiveInvestigation);
    var isFreeze = Boolean(stock && stock.unlock_freeze);
    var advDanger = Boolean(advisoryItem && advisoryItem.level === 'danger');
    var advWarn = Boolean(advisoryItem && advisoryItem.level === 'warn');
    var highBiasTrap = bias20Pct >= 20;
    // 波段档：已经持有的票涨得离 MA20 很远，是「该不该减」的问题，不按「禁入」处理
    if (isSwing && holdShares0 > 0) highBiasTrap = false;

    // 检测“昨日冲高、今日全天单边回落退守区间下沿”
    // 波段档不把「昨天冲高、今天回落」这种单日形态当成操作信号：它落在持有等待区里
    var isPostSpikeRollover = !isSwing && !isSt && !isInv && !isFreeze &&
      (prevRet >= 2.8 || prevBar.h >= ma20 * 1.03) &&
      ret1 <= -2.5 &&
      barClosePos <= 0.38 &&
      px >= hardStop;

    // 反抽减仓位（针对冲高单边回落态：取昨日高点与今日收盘的 50%~80% 压力带）
    var reboundTrimLow = round2(px + 0.48 * Math.max(0.08, prevBar.h - px));
    var reboundTrimHigh = round2(Math.max(reboundTrimLow + 0.04, prevBar.h - 0.03));

    // —— 买入区的确认项（波段档）——
    // 页面写的是「缩量企稳收阳」「大盘站稳 MA20 才开仓」，这里把每个词落成一条可复算的条件；
    // 少一条就是「回踩观察」，不亮买入。全部只看已收盘的日线：
    //   趋势：要有满 50 根日线才算得出 MA50；不够就是「趋势未核验」，不拿 MA20 顶替。
    //   缩量：最近一根收盘日线的成交量不高于它之前 20 根的平均量。
    //   收阳：收盘高于开盘，且不低于前一日收盘。
    //   企稳：现价没有跌破这根确认日线的最低价。
    //   大盘：传入了指数日线时，指数收盘不在它自己的 MA20 下方；缺失、日期错位或不足 20 根只观察。
    var trendKnown = !frozen || bars.length >= 50;
    var dipCheck = null;
    if (isSwing) {
      var nB = bars.length;
      var cfm = nB ? bars[nB - 1] : null;
      var cfmPrev = nB >= 2 ? bars[nB - 2] : null;
      var volAvg20 = null;
      if (nB >= 21) {
        var vs = 0;
        for (var vi = nB - 21; vi < nB - 1; vi++) vs += Number(bars[vi].v) || 0;
        volAvg20 = vs / 20;
      }
      var volShrink = volAvg20 !== null && volAvg20 > 0 ? Number(cfm.v) <= volAvg20 : null;
      var bullish = cfm && cfmPrev ? Number(cfm.c) > Number(cfm.o) && Number(cfm.c) >= Number(cfmPrev.c) : null;
      var holdLow = cfm ? px >= Number(cfm.l) : null;
      var market = 'UNKNOWN', marketDate = '', marketClose = null, marketMa20 = null;
      var mAll = opts && Array.isArray(opts.marketBars) ? opts.marketBars : null;
      if (mAll && cfm && cfm.d) {
        var mUse = [];
        for (var mi = 0; mi < mAll.length; mi++) {
          var mb = mAll[mi];
          if (mb && mb.d && mb.d <= cfm.d && Number(mb.c) > 0) mUse.push(mb);
        }
        if (mUse.length >= 20 && mUse[mUse.length - 1].d === cfm.d &&
            mUse.slice(-20).every(function (b, i, a) { return isFinite(Number(b.c)) && (!i || a[i-1].d < b.d); })) {
          var ms = 0;
          for (var mj = mUse.length - 20; mj < mUse.length; mj++) ms += Number(mUse[mj].c);
          marketMa20 = ms / 20;
          marketClose = Number(mUse[mUse.length - 1].c);
          marketDate = mUse[mUse.length - 1].d;
          market = marketClose >= marketMa20 ? 'OK' : 'HEADWIND';
        }
      }
      var missing = [];
      if (!trendKnown) missing.push('趋势未核验（日线不足 50 根）');
      if (market === 'HEADWIND') missing.push('大盘逆风');
      if (market === 'UNKNOWN') missing.push('大盘未核验');
      if (volShrink !== true) missing.push(volShrink === null ? '量能未核验' : '没有缩量');
      if (bullish !== true) missing.push(bullish === null ? 'K 线未核验' : '没有收阳');
      else if (holdLow === false) missing.push('跌破确认阳线低点');
      dipCheck = {
        confirmDate: cfm && cfm.d ? cfm.d : '',
        trendKnown: trendKnown,
        volShrink: volShrink,
        bullish: bullish,
        holdLow: holdLow,
        market: market,
        marketDate: marketDate,
        marketClose: marketClose === null ? null : Math.round(marketClose * 100) / 100,
        marketMa20: marketMa20 === null ? null : Math.round(marketMa20 * 100) / 100,
        inZone: false,
        confirmed: missing.length === 0,
        missing: missing,
        missingText: missing.join('、')
      };
    }

    var swingLot = String(code).indexOf('688') === 0 ? 200 : 100;
    var oneLotTrail = false;
    var state = 'CHANNEL_HOLD';
    var stateLabel = '通道中轨持仓 · 待上沿减仓';
    var badgeTone = 'ok';

    if (isSt || isInv || isFreeze || advDanger || highBiasTrap) {
      state = 'VETO_TRAP';
      stateLabel = isSt ? '已戴帽ST · 禁入' : isInv ? '立案调查中 · 禁入' : isFreeze ? '解禁/退市冻结' : highBiasTrap ? '高乖离/监管风险 · 严禁追高' : '退潮派发区 · 回避';
      badgeTone = 'danger';
    } else if (px < hardStop) {
      state = 'STOP_BREACH';
      stateLabel = '跌破箱体防守线 · 硬止损区';
      badgeTone = 'danger';
    } else if (ma20 < 0.975 * ma50 && px < ma20) {
      state = 'MID_DOWNTREND';
      stateLabel = '中期空头通道 · 观望不抄底';
      badgeTone = 'danger';
    } else if (isPostSpikeRollover) {
      state = 'ROLLOVER_DEFENSE';
      stateLabel = '冲高单边回落 · 退守下沿警戒';
      badgeTone = 'warn';
    } else if (isSwing && holdShares0 > 0 && holdShares0 < 2 * swingLot && px >= t1TrimLow) {
      // 只有一手：拆不了，不给卖出信号
      state = 'CHANNEL_HOLD';
      stateLabel = '只有一手 · 不拆，沿 MA10 跟踪';
      badgeTone = 'ok';
      oneLotTrail = true;
    } else if (isSwing ? (px >= t1TrimLow || (trimStage === 0 && bias20Pct >= 15)) : (px >= trimLow || bias20Pct >= 8.5)) {
      state = 'UPPER_TRIM';
      stateLabel = isSwing ? (holdShares0 > 0 ? '到达第 ' + (trimStage + 1) + ' 档减仓位 · 减一半' : '高出 MA20 较多 · 不追') : '触及波段上沿压力 · 分批减仓锁利';
      badgeTone = 'warn';
    } else if (px >= (isSwing ? buyLow : hardStop) && px <= buyHigh && (trendKnown ? (ma20 >= 0.985 * ma50 || (ma20 >= 0.975 * ma50 && ma50Slope5 >= 0)) : isSwing)) {
      if (dipCheck) dipCheck.inZone = true;
      if (advWarn) {
        state = 'CHANNEL_HOLD_WARN';
        stateLabel = '回踩支撑但基本面承压 · 降级观察';
        badgeTone = 'warn';
      } else if (dipCheck && !dipCheck.confirmed) {
        state = 'DIP_WATCH';
        stateLabel = '回踩观察 · ' + dipCheck.missingText;
        badgeTone = 'warn';
      } else {
        state = 'DIP_BUY';
        stateLabel = isSwing ? '回踩 MA20 买入区 · 可分两笔建仓' : '箱体下沿支撑区 · 低吸/补仓窗口';
        badgeTone = 'buy';
      }
    }
    if (isSwing && state === 'CHANNEL_HOLD' && !oneLotTrail) {
      stateLabel = px < buyLow ? '回撤观察区 · 持有等待，收盘破位才动' : '区间内持有 · 等待，不操作';
    }

    // 计算 100 股整手仓位动作建议
    var totalShares = holding ? Math.max(0, Math.round(Number(holding.shares || holding.totalShares || 0))) : 0;
    var availShares = holding ? Math.max(0, Math.round(Number(holding.availableShares !== undefined ? holding.availableShares : totalShares))) : 0;
    var costYuan = holding && Number(holding.cost) > 0 ? Number(holding.cost) : null;

    var actionHeadline = '';
    var addRuleText = '';
    var trimRuleText = '';
    var stopRuleText = '';
    var trimLots = 0, trimRatioPct = 0, addLots = 0;

    if (totalShares > 0) {
      // 持仓专属整手精算
      if (state === 'ROLLOVER_DEFENSE') {
        trimLots = availShares >= 300 ? roundLot(availShares * 0.35, 100) : availShares;
        trimRatioPct = totalShares > 0 ? Math.round((trimLots / totalShares) * 100) : 0;
        var halfStopLots = availShares >= 200 ? roundLot(availShares * 0.5, 100) : availShares;
        actionHeadline = '昨日冲高(' + prevBar.h.toFixed(2) + ')后今日单边回落(' + ret1.toFixed(2) + '%)至下沿支撑 ' + px.toFixed(2) + ' 元：当前先稳守观察，切勿盲目摊平补仓！';
        trimRuleText = '弱反抽减仓点：次日若反抽至 ' + reboundTrimLow.toFixed(2) + '~' + reboundTrimHigh.toFixed(2) + ' 元滞涨无量，建议先减仓 ' + trimLots + ' 股（约 ' + Math.round(trimRatioPct / 10) + ' 成）降险。';
        addRuleText = '企稳回补条件：仅在守住 ' + hardStop.toFixed(2) + ' 元且缩量收阳重新站回 5日线(' + ma5.toFixed(2) + ' 元)后，才可接回波段筹码；未收阳前严禁补仓。';
        stopRuleText = '破位硬止损线：盘中有效跌破今日低点 ' + curBar.l.toFixed(2) + ' 元或收盘破 ' + hardStop.toFixed(2) + ' 元(0.98×MA20)，先砍半仓 ' + halfStopLots + ' 股；跌破 ' + round2(hardStop * 0.982).toFixed(2) + ' 元全清剩余股数。';
      } else {
        // 标准上升/箱体持仓
        trimLots = availShares >= 300 ? roundLot(availShares * 0.34, 100) : availShares;
        trimRatioPct = totalShares > 0 ? Math.round((trimLots / totalShares) * 100) : 0;
        addLots = Math.max(minBuyLot, (px * 100 < 5000 ? 300 : minBuyLot)); // 单价较低时提示300股防5元底佣
        var min5Warn = (px * trimLots < 20000) ? '（注：单笔不足2万元若不免五将收¥5底佣，但波段锁利纪律优先）' : '';

        if (state === 'UPPER_TRIM') {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元已进入波段上沿压力区 [' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ']：立即分批止盈 ' + trimLots + ' 股（约 ' + Math.max(1, Math.round(trimRatioPct / 10)) + ' 成）！';
        } else if (state === 'DIP_BUY') {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元回踩箱体下沿低吸带 [' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ']：老仓拿稳，轻仓者可尾盘确认收阳加仓 ' + addLots + ' 股。';
        } else if (state === 'STOP_BREACH') {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元已跌破波段防守线 ' + hardStop.toFixed(2) + ' 元：无条件卖出可卖老仓 ' + availShares + ' 股避险！';
        } else {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元运行于波段中轨安全区' + (costYuan ? '（含费成本 ' + costYuan.toFixed(2) + ' 元）' : '') + '：安心持股待涨，盯紧第一减仓带 ' + t1TrimLow.toFixed(2) + '~' + t1TrimHigh.toFixed(2) + ' 元。';
        }
        var secondTierNote = (trimLow > t1TrimHigh + 0.15 && totalShares - trimLots >= 200)
          ? '；若继续放量上攻至大箱体上沿 ' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ' 元再减 ' + trimLots + ' 股，留底仓沿 MA5(' + ma5.toFixed(2) + ') 跟踪'
          : '，剩余 ' + Math.max(0, totalShares - trimLots) + ' 股沿 MA5(' + ma5.toFixed(2) + ') 移动止盈';
        trimRuleText = '分批止盈减仓点：第一压力带 ' + t1TrimLow.toFixed(2) + '~' + t1TrimHigh.toFixed(2) + ' 元冲高滞涨时，先减仓 ' + trimLots + ' 股（约 ' + Math.max(1, Math.round(trimRatioPct / 10)) + ' 成）锁利降本' + secondTierNote + min5Warn + '。';
        addRuleText = '回踩低吸/加仓点：回调至 ' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元（MA20 支撑区）缩量企稳收阳时，可加仓 ' + addLots + ' 股（整手）。';
        stopRuleText = '破位硬止损线：收盘有效跌破 ' + hardStop.toFixed(2) + ' 元（0.98×MA20），清空全部 ' + availShares + ' 股可卖仓位。';
      }
    } else {
      // 未持仓观察标的
      var stdOpenLots = Math.max(minBuyLot, px < 30 ? 300 : minBuyLot);
      if (state === 'VETO_TRAP') {
        actionHeadline = stateLabel + '：不符合箱体低吸波段原则，保持 0 仓位旁观。';
        addRuleText = '低吸观察线：当前不设买点（需先解除监管风险或等高乖离回落至 MA20 附近企稳）。';
      } else if (state === 'DIP_BUY') {
        actionHeadline = '落入 20 日箱体下沿低吸带 [' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ']：可分批试仓 ' + stdOpenLots + ' 股（单票仓位 ≤15%）。';
        addRuleText = '建仓/加仓区间：' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元缩量企稳介入 ' + stdOpenLots + ' 股；不追高于 ' + round2(buyHigh * 1.015).toFixed(2) + ' 元的盘中急拉。';
      } else if (state === 'UPPER_TRIM') {
        actionHeadline = '已处波段箱体上沿 [' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ']：盈亏比不佳，严禁追高开新仓，等回踩再买。';
        addRuleText = '耐心等回踩买点：回落至 ' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元再考虑低吸 ' + stdOpenLots + ' 股。';
      } else {
        actionHeadline = '处于波段通道中途或观察区：不追半山腰，耐心等待回踩 ' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元支撑带。';
        addRuleText = '计划低吸区间：' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元（约 MA20 ' + ma20.toFixed(2) + ' 元附近）企稳建仓 ' + stdOpenLots + ' 股。';
      }
      trimRuleText = '波段目标止盈区：建仓后涨至箱体上沿 ' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ' 元分批减仓 3~5 成锁利。';
      stopRuleText = '波段硬止损线：入场后跌破 ' + hardStop.toFixed(2) + ' 元（0.98×MA20）无条件止损离场。';
    }

    var sizingBasis = 'lot';
    if (isSwing) {
      var f2 = function (v) { return Number(v).toFixed(2); };
      var entryMid = (buyLow + buyHigh) / 2;
      var perShareRisk = Math.max(0.01, entryMid - hardStop);
      // 仓位：风险额度 ÷ 每股止损距离，再受单票上限约束；没有账户档案时退回整手提示
      var zeroWhy = '当前风险额度不够买一手，先不动';
      if (PLAN_PROFILE.riskPerTradeYuan !== null) {
        var byRisk = PLAN_PROFILE.riskPerTradeYuan / perShareRisk;
        var room = PLAN_PROFILE.maxPositionYuan !== null ? Math.max(0, PLAN_PROFILE.maxPositionYuan - totalShares * px) / entryMid : byRisk;
        addLots = Math.max(0, Math.floor(Math.min(byRisk, room) / minBuyLot) * minBuyLot);
        sizingBasis = 'risk';
        if (!(PLAN_PROFILE.riskPerTradeYuan > 0)) zeroWhy = '账户风险预算已用完，不开新仓';
        else if (room < minBuyLot && byRisk >= minBuyLot) zeroWhy = '这只已到单票上限，不再加';
      } else {
        addLots = Math.max(minBuyLot, (px * 100 < 5000 ? 300 : minBuyLot));
      }
      var belowMa = (Math.abs(hardStop / ma20 - 1) * 100).toFixed(1) + '%';
      var stopWhy = stopBasis === 'breakeven' ? '已减过仓，剩下的止损抬到成本价'
        : stopBasis === 'cost' ? '成本下方 7%，账户硬止损上限'
        : stopBasis === 'floor' ? 'MA20 下方 5.5%，波动很小时的最小止损距离'
        : stopBasis === 'cap' ? 'MA20 下方 9%，止损距离上限'
        : 'MA20 下方 ' + belowMa + '，约 2.2 倍日均波幅';
      var sizeTxt = addLots > 0 ? addLots + ' 股' + (sizingBasis === 'risk' ? '（按单笔风险额度 ÷ 每股止损距离 ' + f2(perShareRisk) + ' 元算出）' : '') : '0 股（' + zeroWhy + '）';
      var isVeto = state === 'VETO_TRAP';
      if (isVeto) { addLots = 0; sizeTxt = '0 股'; }
      if (totalShares > 0) {
        var canSplit = totalShares >= 2 * swingLot;
        trimLots = !canSplit ? 0 : (availShares >= 2 * swingLot ? roundLot(availShares * 0.5, swingLot) : availShares);
        trimRatioPct = totalShares > 0 ? Math.round((trimLots / totalShares) * 100) : 0;
        var ma10v = bars.length >= 10 ? bars.slice(-10).reduce(function (a, b) { return a + Number(b.c); }, 0) / 10 : 0;
        var ma10Txt = ma10v > 0 ? ' MA10（现 ' + f2(ma10v) + ' 元）' : ' MA10 ';
        var doneTxt = trimStage > 0 ? '已减过 ' + trimStage + ' 次。' : '';
        if (isVeto) {
          actionHeadline = stateLabel + '：不加仓。持有的 ' + totalShares + ' 股收盘跌破 ' + f2(hardStop) + ' 元卖出。';
        } else if (oneLotTrail) {
          actionHeadline = '现价 ' + f2(px) + ' 元已过减仓位 ' + f2(t1TrimLow) + ' 元，但只有一手，拆不了：继续持有，收盘跌破' + ma10Txt + '或止损线 ' + f2(hardStop) + ' 元再卖。';
        } else if (state === 'MID_DOWNTREND') {
          actionHeadline = '现价 ' + f2(px) + ' 元，MA20 已落到 MA50 下方（中期下行通道）：不加仓，持有的部分收盘跌破 ' + f2(hardStop) + ' 元就卖出。';
        } else if (state === 'STOP_BREACH') {
          actionHeadline = '现价 ' + f2(px) + ' 元在波段止损线 ' + f2(hardStop) + ' 元下方：收盘仍在线下就卖出可卖的 ' + availShares + ' 股；盘中刺破后收回不算。';
        } else if (state === 'UPPER_TRIM') {
          actionHeadline = trimLots > 0
            ? '现价 ' + f2(px) + ' 元' + (px >= t1TrimLow ? '到了第 ' + (trimStage + 1) + ' 档减仓位 ' + f2(t1TrimLow) + '~' + f2(t1TrimHigh) + ' 元' : '比 MA20 高出 ' + bias20Pct.toFixed(0) + '%，涨得偏急') + '：卖出 ' + trimLots + ' 股（约一半），剩下的把止损抬到成本价，沿' + ma10Txt + '跟踪。'
            : '现价 ' + f2(px) + ' 元到了减仓位 ' + f2(t1TrimLow) + ' 元，但今天买的还在 T+1 锁定、没有可卖的：明天再看，仍在这个价位以上再减一半。';
        } else if (state === 'DIP_WATCH') {
          actionHeadline = '现价 ' + f2(px) + ' 元，回踩还没确认（' + dipCheck.missingText + '）：老仓持有，先不加仓。';
        } else if (state === 'DIP_BUY') {
          actionHeadline = '现价 ' + f2(px) + ' 元在 MA20 买入区 ' + f2(buyLow) + '~' + f2(buyHigh) + ' 元，' + dipCheck.confirmDate.slice(5) + ' 已收出缩量阳线：老仓持有；要加仓一次最多 ' + sizeTxt + '。';
        } else {
          actionHeadline = '现价 ' + f2(px) + ' 元在持有等待区（' + f2(hardStop) + ' ~ ' + f2(t1TrimLow) + ' 元）' + (costYuan ? '，成本 ' + f2(costYuan) + ' 元' : '') + '：持有不动。区间内的涨跌是正常波动，不构成加仓、减仓或止损的理由。';
        }
        trimRuleText = !canSplit
          ? '减仓：只有一手，不拆。涨过 ' + f2(t1TrimLow) + ' 元后继续持有，收盘跌破' + ma10Txt + '再卖。'
          : '减仓：' + doneTxt + '涨到 ' + f2(t1TrimLow) + '~' + f2(t1TrimHigh) + ' 元（成本 +' + ((t1TrimLow / entryRef - 1) * 100).toFixed(0) + '%）卖 ' + (trimLots > 0 ? trimLots + ' 股，约一半' : '一半（今天没有可卖的，T+1 解锁后执行）') + '；再往上到 ' + f2(trimLow) + ' 元再减剩下的一半。' + (trimStage > 0 ? '剩下的收盘跌破' + ma10Txt + '就全部卖出。' : '减过仓以后，剩下的收盘跌破' + ma10Txt + '就全部卖出。');
        addRuleText = state !== 'DIP_BUY'
          ? '加仓：当前不加仓（' + stateLabel + '）。'
          : '加仓：只在 ' + f2(buyLow) + '~' + f2(buyHigh) + ' 元（MA20 一带）且收盘是缩量阳线、大盘不在 20 日均线下方时加，一次最多 ' + sizeTxt + '；价格在买入区下方时不补仓。';
        stopRuleText = '止损：收盘价跌破 ' + f2(hardStop) + ' 元（' + stopWhy + '）卖出全部 ' + availShares + ' 股可卖仓位；只看收盘，盘中刺破不动。';
      } else {
        if (isVeto) {
          actionHeadline = stateLabel + '：不建仓。';
        } else if (state === 'DIP_WATCH') {
          actionHeadline = '现价 ' + f2(px) + ' 元，回踩还没确认（' + dipCheck.missingText + '）：先不买，等收盘出现缩量阳线' + (dipCheck.market === 'HEADWIND' ? '、大盘站回 20 日均线' : '') + '再看。';
        } else if (state === 'DIP_BUY') {
          actionHeadline = '现价 ' + f2(px) + ' 元在 MA20 买入区 ' + f2(buyLow) + '~' + f2(buyHigh) + ' 元，' + dipCheck.confirmDate.slice(5) + ' 已收出缩量阳线：可分两笔建仓，合计不超过 ' + sizeTxt + '。';
        } else if (state === 'MID_DOWNTREND') {
          actionHeadline = '中期趋势向下，暂停建仓。';
        } else if (state === 'UPPER_TRIM') {
          actionHeadline = '现价 ' + f2(px) + ' 元已高出 MA20 较多，不追。';
        } else if (state === 'STOP_BREACH') {
          actionHeadline = '现价 ' + f2(px) + ' 元在波段止损线 ' + f2(hardStop) + ' 元下方，不建仓。';
        } else {
          actionHeadline = stateLabel + '，当前不建仓。';
        }
        addRuleText = state !== 'DIP_BUY'
          ? '买入：当前不设买点（' + stateLabel + '）。'
          : '买入：' + f2(buyLow) + '~' + f2(buyHigh) + ' 元（MA20 一带）收盘是缩量阳线、大盘不在 20 日均线下方时分两笔，合计不超过 ' + sizeTxt + '。';
        trimRuleText = '减仓：买入后涨到 ' + f2(t1TrimLow) + '~' + f2(t1TrimHigh) + ' 元卖一半，再往上到 ' + f2(trimLow) + ' 元再减剩下的一半；减过仓的部分收盘跌破 MA10 全部卖出。';
        stopRuleText = '止损：收盘价跌破 ' + f2(hardStop) + ' 元（' + stopWhy + '）离场；只看收盘，盘中刺破不动。';
      }
    }
    if (isSwing && !isVeto && addLots === 0) addRuleText = zeroWhy;
    var cadence = {
      mode: planMode,
      label: isSwing ? '波段' : '短线箱体',
      stopPct: px > 0 ? round2((hardStop / px - 1) * 100) : null,
      t1Pct: px > 0 ? round2((t1TrimLow / px - 1) * 100) : null,
      atrPct: px > 0 ? round2((atr / px) * 100) : null,
      riskPerShare: isSwing ? round2(riskR) : round2(Math.max(0, ma20 - hardStop)),
      waitLow: hardStop,
      waitHigh: t1TrimLow,
      stopBasis: stopBasis,
      sizing: sizingBasis
    };

    return {
      cadence: cadence,
      code: code,
      name: name,
      px: round2(px),
      ret1: round2(ret1),
      ma5: round2(ma5),
      ma20: round2(ma20),
      ma50: round2(ma50),
      atr14: round2(atr),
      hardStop: hardStop,
      effBoxLow: effBoxLow,
      effBoxHigh: effBoxHigh,
      buyLow: buyLow,
      buyHigh: buyHigh,
      t1TrimLow: t1TrimLow,
      t1TrimHigh: t1TrimHigh,
      trimLow: trimLow,
      trimHigh: trimHigh,
      reboundTrimLow: reboundTrimLow,
      reboundTrimHigh: reboundTrimHigh,
      channelPosPct: Math.round(clip(chanPos, 0, 1) * 100),
      state: state,
      stateLabel: stateLabel,
      badgeTone: badgeTone,
      trendKnown: trendKnown,
      dipCheck: dipCheck,
      hasHolding: totalShares > 0,
      totalShares: totalShares,
      availShares: availShares,
      costYuan: costYuan,
      trimLots: trimLots,
      trimStage: trimStage,
      trimRatioPct: trimRatioPct,
      addLots: addLots,
      actionHeadline: actionHeadline,
      addRuleText: addRuleText,
      trimRuleText: trimRuleText,
      stopRuleText: stopRuleText
    };
  }


  // ==================== 五、历史相似 K 线匹配引擎 (Causal Z-Score K-NN) + 三道防过拟合红绿灯 ====================
  function getLimitPct(code, name) {
    if (/ST/i.test(name || '')) return 0.05;
    if (/^(92|8|4)/.test(code)) return 0.30;
    if (/^(688|300|301)/.test(code)) return 0.20;
    return 0.10;
  }

  function calcLimitPrice(prevClose, pct, isUp) {
    var mult = isUp ? (1 + pct) : (1 - pct);
    return Math.round(prevClose * mult * 100) / 100;
  }

  // 构建全池因果历史样本库（严守 t <= len - 12 禁运期，消除未来函数）
  function buildHistoricalSamplePool(dataset) {
    var ds = dataset || {};
    var watchlist = ds.watchlist || [];
    var barsMap = ds.stock_bars || {};
    var samples = [];

    for (var sIdx = 0; sIdx < watchlist.length; sIdx++) {
      var w = watchlist[sIdx];
      if (!w || w.code === '688121') continue;
      var bars = cleanTradableBars(barsMap[w.code]);
      if (bars.length < 35) continue;
      var limPct = getLimitPct(w.code, w.name);
      var rsiArr = calcWilderRsiSeries(bars, 14);

      // 严格 11 个交易日禁运：t + 1 入场，t + 1 + 10 最远退出 <= bars.length - 1
      var maxTau = bars.length - 12;
      for (var t = 20; t <= maxTau; t++) {
        var nextBar = bars[t + 1];
        if (!nextBar || nextBar.v <= 0) continue;
        var limUpNext = calcLimitPrice(bars[t].c, limPct, true);
        // 次日开盘一字涨停买不进，剔除；次日跌停开盘绝不剔除（防幸存者偏差）
        if (nextBar.o >= limUpNext - 1e-4 && nextBar.l >= limUpNext - 1e-4) continue;

        var feat = computeFactorsAt(bars, t, rsiArr);
        if (!feat) continue;

        // 含买入 10bps 滑点与万2.5佣金过户费成交价
        var pIn = Math.min(nextBar.h, nextBar.o * 1.001);
        var costIn = pIn * 1.00025;

        // 计算 T+1 锁仓后 h in [1, 3, 5, 10] 可交割持有期净收益与 MAE
        var horizons = [1, 3, 5, 10];
        var fwd = {};
        for (var hIdx = 0; hIdx < horizons.length; hIdx++) {
          var h = horizons[hIdx];
          var uExit = t + 1 + h;
          // 若卖出日全天一字跌停锁死无法卖出，顺延至首个开板日收盘成交
          while (uExit < bars.length - 1) {
            var bEx = bars[uExit];
            var limDn = calcLimitPrice(bars[uExit - 1].c, limPct, false);
            if (bEx.h === bEx.l && bEx.c <= limDn + 1e-4) uExit++;
            else break;
          }
          var exitBar = bars[Math.min(bars.length - 1, uExit)];
          var pOut = Math.max(exitBar.l, exitBar.c * (1 - 0.001));
          var netOut = pOut * (1 - 0.00075); // 0.05%印花税 + 0.025%佣金过户
          var netRet = (netOut / costIn) - 1;

          var minLow = Infinity;
          for (var u = t + 1; u <= Math.min(bars.length - 1, uExit); u++) {
            if (bars[u].l < minLow) minLow = bars[u].l;
          }
          var mae = (minLow / costIn) - 1;
          fwd[h] = { ret: netRet, mae: Math.min(0, mae) };
        }

        // 自然周桶 (YYYY-WW 近似：按时间戳每7天分桶用于 Kish 有效独立样本去抱团)
        var weekBucket = Math.floor(Date.parse(bars[t].d + 'T00:00:00Z') / (3 * 86400000));

        samples.push({
          code: w.code,
          name: w.name,
          tauIdx: t,
          date: bars[t].d,
          entryDate: nextBar.d,
          entryPx: round2(pIn),
          weekBucket: weekBucket,
          feat: feat,
          vec: [feat.RSV20, feat.RSI14, feat.LOG_VOL5_20, feat.RET3D, feat.BIAS20],
          fwd: fwd
        });
      }
    }
    return samples;
  }

  function summarizeMatches(matches) {
    var N = matches.length;
    var horizons = [1, 3, 5, 10];
    var stats = {};
    horizons.forEach(function (h) {
      if (!N) {
        stats[h] = { n: 0, winRate: null, meanRet: null, medianRet: null, payoff: null, maeP50: null, maeP10: null };
        return;
      }
      var rets = matches.map(function (m) { return m.fwd[h].ret; });
      var maes = matches.map(function (m) { return m.fwd[h].mae; });
      var wins = rets.filter(function (r) { return r > 0; });
      var losses = rets.filter(function (r) { return r <= 0; });
      var meanR = rets.reduce(function (a, b) { return a + b; }, 0) / N;
      var avgWin = wins.length ? wins.reduce(function (a, b) { return a + b; }, 0) / wins.length : 0;
      var avgLoss = losses.length ? Math.abs(losses.reduce(function (a, b) { return a + b; }, 0) / losses.length) : 0;
      var payoff = avgLoss > 1e-6 ? +(avgWin / avgLoss).toFixed(2) : (wins.length ? 9.99 : 0);

      stats[h] = {
        n: N,
        winRate: round2((wins.length / N) * 100),
        meanRet: round2(meanR * 100),
        medianRet: round2(median(rets) * 100),
        payoff: payoff,
        maeP50: round2(quantile(maes, 0.50) * 100),
        maeP10: round2(quantile(maes, 0.10) * 100)
      };
    });
    return stats;
  }

  // 三道硬核防过拟合红绿灯门控 (Kish N_eff + 前60%/后40% OOS 衰减 + Bailey & López de Prado 缩减夏普 DSR)
  function evaluateOverfittingGates(matches, allDatesSorted, activeConditionCount, sessionTrials) {
    var N = matches.length;
    var k = Math.max(1, activeConditionCount || 1);
    var mTrials = Math.max(sessionTrials || 1, Math.pow(3, Math.max(0, k - 1)));

    // 门控 ①：Kish 去同周抱团有效独立样本量
    var weekCounts = {};
    matches.forEach(function (m) { weekCounts[m.weekBucket] = (weekCounts[m.weekBucket] || 0) + 1; });
    var sumSq = 0;
    Object.keys(weekCounts).forEach(function (wk) { sumSq += weekCounts[wk] * weekCounts[wk]; });
    var nEff = sumSq > 0 ? +(N * N / sumSq).toFixed(1) : 0;

    var g1Status = 'green', g1Label = '样本充足';
    if (N < 15 || nEff < 8) {
      g1Status = 'red';
      g1Label = '小样本/同日抱团过拟合警告 (N=' + N + ', 独立行情簇 N_eff=' + nEff + ')';
    } else if (N < 28 || nEff < 14) {
      g1Status = 'yellow';
      g1Label = '样本量中等 (N=' + N + ', 独立行情簇 N_eff=' + nEff + ')';
    } else {
      g1Label = '样本量与独立行情簇充足 (N=' + N + ', 独立行情簇 N_eff=' + nEff + ')';
    }

    // 门控 ②：时序前 60% (IS) vs 后 40% (OOS) 衰减检验 (以 5 日持有期为主标尺)
    var splitDate = allDatesSorted && allDatesSorted.length
      ? allDatesSorted[Math.floor(allDatesSorted.length * 0.60)]
      : '2026-09-25';
    var isSet = matches.filter(function (m) { return m.date <= splitDate; });
    var oosSet = matches.filter(function (m) { return m.date > splitDate; });

    var isRets = isSet.map(function (m) { return m.fwd[5].ret; });
    var oosRets = oosSet.map(function (m) { return m.fwd[5].ret; });
    var isMean = isRets.length ? isRets.reduce(function (a, b) { return a + b; }, 0) / isRets.length : 0;
    var oosMean = oosRets.length ? oosRets.reduce(function (a, b) { return a + b; }, 0) / oosRets.length : 0;
    var isWr = isRets.length ? isRets.filter(function (r) { return r > 0; }).length / isRets.length : 0;
    var oosWr = oosRets.length ? oosRets.filter(function (r) { return r > 0; }).length / oosRets.length : 0;
    var wrDecay = isWr - oosWr;
    var retRetention = isMean > 1e-5 ? oosMean / isMean : (oosMean > 0 ? 1 : 0);

    var g2Status = 'green', g2Label = '';
    if (oosSet.length < 5 || (isMean > 0 && oosMean <= -0.001) || wrDecay > 0.18) {
      g2Status = 'red';
      g2Label = '样本外显著衰减 (IS 5日胜率 ' + (isWr * 100).toFixed(1) + '%/均值' + (isMean * 100).toFixed(2) + '% → OOS 胜率 ' + (oosWr * 100).toFixed(1) + '%/均值' + (oosMean * 100).toFixed(2) + '%)';
    } else if (oosSet.length < 10 || oosMean <= 0 || retRetention < 0.50 || wrDecay > 0.10) {
      g2Status = 'yellow';
      g2Label = '样本外轻中度衰减 (IS 胜率 ' + (isWr * 100).toFixed(1) + '% → OOS 胜率 ' + (oosWr * 100).toFixed(1) + '%，OOS均值 ' + (oosMean * 100).toFixed(2) + '%)';
    } else {
      g2Label = '跨周期样本外稳健 (IS 胜率 ' + (isWr * 100).toFixed(1) + '% → OOS 胜率 ' + (oosWr * 100).toFixed(1) + '%，OOS均值 +' + (oosMean * 100).toFixed(2) + '%)';
    }

    // 门控 ③：参数自由度与 Bailey-López de Prado 缩减夏普显著性 DSR
    var rets5 = matches.map(function (m) { return m.fwd[5].ret; });
    var dsr = 0, srHat = 0, sr0 = 0;
    if (N >= 5) {
      var mu = rets5.reduce(function (a, b) { return a + b; }, 0) / N;
      var varR = rets5.reduce(function (acc, v) { return acc + (v - mu) * (v - mu); }, 0) / Math.max(1, N - 1);
      var sd = Math.sqrt(Math.max(1e-12, varR));
      srHat = mu / sd;
      var m3 = 0, m4 = 0;
      for (var i = 0; i < N; i++) {
        var z = (rets5[i] - mu) / sd;
        m3 += z * z * z;
        m4 += z * z * z * z;
      }
      var skew = m3 / N;
      var kurt = m4 / N;
      var effDf = Math.max(2, nEff);
      if (mTrials > 1) {
        var gamma = 0.5772156649;
        sr0 = (1 / Math.sqrt(effDf - 1)) * ((1 - gamma) * normInv(1 - 1 / mTrials) + gamma * normInv(1 - 1 / (mTrials * Math.E)));
      }
      var denom = Math.sqrt(Math.max(1e-6, 1 - skew * srHat + ((kurt - 1) / 4) * srHat * srHat));
      dsr = normCdf(((srHat - sr0) * Math.sqrt(effDf - 1)) / denom);
    }

    var dofRatio = nEff / k;
    var g3Status = 'green', g3Label = '';
    if ((k >= 5 && dofRatio < 7) || (N >= 5 && srHat <= 0 && k >= 4)) {
      g3Status = 'red';
      g3Label = '条件堆砌过拟合风险 (勾选 ' + k + ' 项条件 · 单自由度独立样本仅 ' + dofRatio.toFixed(1) + ' · DSR=' + (dsr * 100).toFixed(0) + '%)';
    } else if (k >= 4 || dofRatio < 12 || dsr < 0.70) {
      g3Status = 'yellow';
      g3Label = '自由度与显著性中等 (' + k + ' 项条件 · 隐式假设空间≈' + mTrials + '次 · DSR=' + (dsr * 100).toFixed(0) + '%)';
    } else {
      g3Label = '条件简约且统计显著 (' + k + ' 项条件 · 单自由度样本 ' + dofRatio.toFixed(1) + ' · DSR=' + (dsr * 100).toFixed(0) + '%)';
    }

    var overall = (g1Status === 'red' || g2Status === 'red' || g3Status === 'red')
      ? 'red'
      : ((g1Status === 'yellow' || g2Status === 'yellow' || g3Status === 'yellow') ? 'yellow' : 'green');
    var overallLabel = overall === 'green' ? '三道防过拟合检验通过' : (overall === 'yellow' ? '中等置信度（注意仓位控制）' : '过拟合/样本外衰减警告（勿据此重仓）');

    return {
      overall: overall,
      overallLabel: overallLabel,
      nRaw: N,
      nEff: nEff,
      splitDate: splitDate,
      isCount: isSet.length,
      oosCount: oosSet.length,
      isWinRate5d: round2(isWr * 100),
      oosWinRate5d: round2(oosWr * 100),
      isMean5d: round2(isMean * 100),
      oosMean5d: round2(oosMean * 100),
      dsrPct: round2(dsr * 100),
      gates: [
        { id: 'G_NEFF', title: '① 有效独立样本门控 (Kish N_eff)', status: g1Status, detail: g1Label },
        { id: 'G_OOS',  title: '② 前60%样本内 vs 后40%样本外衰减', status: g2Status, detail: g2Label },
        { id: 'G_DOF',  title: '③ 参数自由度与缩减夏普 (DSR)', status: g3Status, detail: g3Label }
      ]
    };
  }

  var _cachedPool = null;
  var _cachedPoolRef = null;
  var _cachedPoolSig = '';
  function poolSignature(dataset) {
    var ds = dataset || {};
    var wl = ds.watchlist || [];
    var bm = ds.stock_bars || {};
    var parts = [];
    for (var i = 0; i < wl.length; i++) {
      var b = wl[i] && bm[wl[i].code];
      var n = Array.isArray(b) ? b.length : 0;
      parts.push((wl[i] && wl[i].code) + ':' + n + ':' + (n ? b[n - 1].d + '/' + b[n - 1].c : ''));
    }
    return parts.join('|');
  }
  function getOrBuildPool(dataset) {
    // 同一个数据集对象里的日线会被页面原地换新（开页后现取的收盘日线、刚搜进来的池外股）：
    // 所以缓存除了认对象，还认「有哪些票、每只多少根、最后一根是哪天」。
    var sig = poolSignature(dataset);
    if (_cachedPool && _cachedPoolRef === dataset && _cachedPoolSig === sig && _cachedPool.samples.length > 100) return _cachedPool;
    var samples = buildHistoricalSamplePool(dataset);
    // 因果稳健中位数与 MAD 统计量
    var meds = new Array(5), sigmas = new Array(5);
    for (var j = 0; j < 5; j++) {
      var col = samples.map(function (s) { return s.vec[j]; });
      var med = median(col);
      var mad = median(col.map(function (v) { return Math.abs(v - med); }));
      var meanV = col.length ? col.reduce(function (a, b) { return a + b; }, 0) / col.length : 0;
      var stdV = col.length > 1 ? Math.sqrt(col.reduce(function (a, b) { return a + (b - meanV) * (b - meanV); }, 0) / (col.length - 1)) : 1;
      meds[j] = med;
      sigmas[j] = Math.max(1.4826 * mad, stdV, 1e-6);
    }
    samples.forEach(function (s) {
      s.zVec = s.vec.map(function (v, idx) {
        return clip((v - meds[idx]) / sigmas[idx], -3.5, 3.5);
      });
    });
    var datesSorted = Array.from(new Set(samples.map(function (s) { return s.date; }))).sort();
    _cachedPool = { samples: samples, meds: meds, sigmas: sigmas, datesSorted: datesSorted };
    _cachedPoolRef = dataset;
    _cachedPoolSig = sig;
    return _cachedPool;
  }

  // K-NN 历史最相似形态检索（符合历史上差不多条件 -> 统计未来 1/3/5/10 日真实走势）
  function matchHistoricalAnalogs(dataset, targetCode, opts) {
    var options = opts || {};
    var pool = getOrBuildPool(dataset);
    var maxDist = Number(options.maxDist) || 0.85;
    var topK = Math.min(80, Math.max(10, Number(options.topK) || 40));

    var bars = cleanTradableBars(dataset && dataset.stock_bars && dataset.stock_bars[targetCode]);
    var liveQ = (global.__LANSHU_LIVE_QUOTES__ && global.__LANSHU_LIVE_QUOTES__[targetCode]) || null;
    var targetFeat = options.customQueryFeat || computeStockFactors(bars, liveQ ? liveQ.price : null);
    if (!targetFeat) {
      return { ok: false, error: '当前标的有效日线不足 21 根，无法提取波段状态向量。' };
    }

    var qVec = [targetFeat.RSV20, targetFeat.RSI14, targetFeat.LOG_VOL5_20, targetFeat.RET3D, targetFeat.BIAS20];
    var qZ = qVec.map(function (v, j) { return clip((v - pool.meds[j]) / pool.sigmas[j], -3.5, 3.5); });

    var scored = [];
    for (var i = 0; i < pool.samples.length; i++) {
      var cand = pool.samples[i];
      var sq = 0;
      for (var d = 0; d < 5; d++) {
        var diff = qZ[d] - cand.zVec[d];
        sq += diff * diff;
      }
      var dist = Math.sqrt(sq / 5);
      if (dist <= maxDist) {
        scored.push({ sample: cand, dist: dist });
      }
    }
    scored.sort(function (a, b) { return a.dist - b.dist; });

    // 同标的 ±4 个交易日非重叠去簇（防止同一段横盘被重复计算 5 次虚增样本量）
    var kept = [];
    var usedByCode = {};
    for (var m = 0; m < scored.length && kept.length < topK; m++) {
      var s = scored[m].sample;
      var taken = usedByCode[s.code] || [];
      var overlap = false;
      for (var u = 0; u < taken.length; u++) {
        if (Math.abs(s.tauIdx - taken[u]) <= 4) { overlap = true; break; }
      }
      if (overlap) continue;
      taken.push(s.tauIdx);
      usedByCode[s.code] = taken;
      kept.push(Object.assign({ dist: round4(scored[m].dist), similarityPct: round2(Math.max(0, (1 - scored[m].dist / 2.2) * 100)) }, s));
    }

    var horizonStats = summarizeMatches(kept);
    var overfit = evaluateOverfittingGates(kept, pool.datesSorted, options.activeConditionCount || 2, options.sessionTrials || 1);

    return {
      ok: true,
      targetCode: targetCode,
      targetFeat: targetFeat,
      poolTotalSamples: pool.samples.length,
      matchedCount: kept.length,
      horizonStats: horizonStats,
      overfit: overfit,
      topAnalogs: kept.slice(0, 12)
    };
  }

  // ==================== 六、GitHub 开源因子自定义组合捕捉与历史回测器 ====================
  var FACTOR_COMBO_PRESETS = [
    {
      id: 'box_dip_cmf',
      rules: [
        { factor: 'RSV20', op: 'between', min: 0.10, max: 0.42 },
        { factor: 'CMF20', op: '>=', val: 0.04 },
        { factor: 'BIAS20', op: '>=', val: -0.02 }
      ]
    },
    {
      id: 'alpha54_pinbar',
      rules: [
        { factor: 'ALPHA54', op: '>=', val: 0.55 },
        { factor: 'RSV20', op: '<=', val: 0.45 },
        { factor: 'WVMA20', op: '<=', val: 1.25 }
      ]
    },
    {
      id: 'oversold_er_revert',
      rules: [
        { factor: 'RSI14', op: '<=', val: 36 },
        { factor: 'RSV20', op: '<=', val: 0.18 },
        { factor: 'ER20', op: '<=', val: 0.48 }
      ]
    },
    {
      id: 'overfit_demo_warn',
      rules: [
        { factor: 'RSV20', op: 'between', min: 0.12, max: 0.22 },
        { factor: 'RESI20', op: 'between', min: -0.035, max: -0.015 },
        { factor: 'IMXD20', op: '>=', val: 0.35 },
        { factor: 'CORD20', op: '>=', val: 0.25 },
        { factor: 'CMF20', op: '>=', val: 0.12 },
        { factor: 'ALPHA54', op: '>=', val: 0.68 }
      ]
    }
  ];

  function evalFactorRule(feat, rule) {
    if (!feat || !rule) return true;
    var v = Number(feat[rule.factor]);
    if (!Number.isFinite(v)) return false;
    if (rule.op === '>=') return v >= Number(rule.val);
    if (rule.op === '<=') return v <= Number(rule.val);
    if (rule.op === 'between') return v >= Number(rule.min) && v <= Number(rule.max);
    return true;
  }

  function scanCustomFactorCombo(dataset, rules, sessionTrials) {
    var activeRules = Array.isArray(rules) ? rules.filter(Boolean) : [];
    var pool = getOrBuildPool(dataset);
    var ds = dataset || {};
    var watchlist = ds.watchlist || [];
    var barsMap = ds.stock_bars || {};
    var liveMap = global.__LANSHU_LIVE_QUOTES__ || {};

    // 1. 今日全市场池实时命中捕捉
    var liveHits = [];
    for (var i = 0; i < watchlist.length; i++) {
      var w = watchlist[i];
      if (!w || w.code === '688121' || /ST/i.test(w.name)) continue;
      var lq = liveMap[w.code];
      var feat = computeStockFactors(barsMap[w.code], lq ? lq.price : null);
      if (!feat) continue;
      var pass = activeRules.every(function (r) { return evalFactorRule(feat, r); });
      if (pass) {
        liveHits.push({
          code: w.code,
          name: w.name,
          sw_industry: w.sw_industry,
          px: feat.close,
          feat: feat
        });
      }
    }

    // 2. 全池历史样本无未来函数回测验证 + 去簇
    var rawHist = pool.samples.filter(function (s) {
      return activeRules.every(function (r) { return evalFactorRule(s.feat, r); });
    });
    var histKept = [];
    var lastTauByCode = {};
    for (var k = 0; k < rawHist.length; k++) {
      var sm = rawHist[k];
      if (lastTauByCode[sm.code] !== undefined && Math.abs(sm.tauIdx - lastTauByCode[sm.code]) <= 4) continue;
      lastTauByCode[sm.code] = sm.tauIdx;
      histKept.push(sm);
    }

    var horizonStats = summarizeMatches(histKept);
    var overfit = evaluateOverfittingGates(histKept, pool.datesSorted, activeRules.length, sessionTrials || 1);

    return {
      rulesCount: activeRules.length,
      liveHits: liveHits,
      historicalCount: histKept.length,
      horizonStats: horizonStats,
      overfit: overfit
    };
  }

  global.SwingQuantEngine = {
    VERSION: '4.1.0',
    GITHUB_FACTOR_DEFS: GITHUB_FACTOR_DEFS,
    FACTOR_COMBO_PRESETS: FACTOR_COMBO_PRESETS,
    computeStockFactors: computeStockFactors,
    computeFactorsAt: computeFactorsAt,
    computeUnifiedSwingPlan: computeUnifiedSwingPlan,
    setPlanProfile: setPlanProfile,
    getPlanProfile: getPlanProfile,
    matchHistoricalAnalogs: matchHistoricalAnalogs,
    scanCustomFactorCombo: scanCustomFactorCombo,
    evalFactorRule: evalFactorRule,
    evaluateOverfittingGates: evaluateOverfittingGates,
    cleanTradableBars: cleanTradableBars,
    samplePool: getOrBuildPool,
    summarizeMatches: summarizeMatches
  };
})(typeof window !== 'undefined' ? window : globalThis);
/* @generated:swing_quant_engine:end */
/* @generated:decision_kernel:begin — 由 scripts/sync_worker.js 从 assets/decision_kernel.js 整份生成，勿在此处手改 */
;/* 观潮 · 决策内核（decision kernel）
 *
 * 全站唯一的「价位拥有者」。任何地方要显示止损、买入区、减仓位、状态或下一步动作，都从这里取同一份 Decision，
 * 不允许在视图里再写一遍公式。
 *
 * 三条不变量：
 *   1. 价位只由「已收盘的日线 + 持仓 + 账户口径」决定。盘中现价只决定「现在处在哪个区」，不能挪动任何一条线。
 *   2. 日线只升不降：晚到的旧响应、更短的片段都不会替换已有的更新数据。
 *   3. 拿不到足够的真实数据就是 UNVERIFIED，价位为 null；不拿现价硬凑一个数。
 *
 * 同构：core 部分不碰任何浏览器 API，Node、Worker、长辈单文件里都能直接执行。
 * 依赖：SwingQuantEngine（同样是纯计算），通过全局或 dep.engine 注入。
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GuanChaoKernel = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  var VERSION = "10.0.0";
  var MIN_CLOSED_BARS = 21;
  var CLOSE_MINUTES = 15 * 60 + 5; // 北京时间 15:05 之后，当天那根日线才算收盘

  function num(v) {
    var x = Number(v);
    return v === null || v === undefined || v === "" || !isFinite(x) ? null : x;
  }
  function round2(v) {
    return Math.round(Number(v) * 100) / 100;
  }
  function deepFreeze(o) {
    if (o && typeof o === "object" && !Object.isFrozen(o)) {
      Object.freeze(o);
      Object.keys(o).forEach(function (k) {
        deepFreeze(o[k]);
      });
    }
    return o;
  }
  function beijing(ms) {
    var d = new Date(Number(ms) + 8 * 3600 * 1000);
    return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  /* 某个交易日的收盘确认时刻（毫秒）：当天北京时间 15:05 */
  function settleMs(dateStr) {
    return Date.parse(dateStr + "T15:05:00+08:00");
  }
  function isDate(s) {
    return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }
  /* 整理日线：去掉坏行，按日期排序去重（同一天取后到的） */
  function tidyBars(bars) {
    if (!Array.isArray(bars)) return [];
    var byDate = {};
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      if (!b || !isDate(b.d) || !(Number(b.c) > 0) || !(Number(b.h) > 0) || !(Number(b.l) > 0)) continue;
      // 存自己的一份：页面之后原地改写这根 K 线（比如把现价补进最后一根），不会改到这里
      byDate[b.d] = Object.freeze({ d: b.d, o: Number(b.o) > 0 ? Number(b.o) : Number(b.c), h: Number(b.h), l: Number(b.l), c: Number(b.c), v: Number(b.v) || 0 });
    }
    return Object.keys(byDate)
      .sort()
      .map(function (d) {
        return byDate[d];
      });
  }
  /* 已收盘的日线。nowMs：现在；capturedMs（可选）：这批数据是什么时候取到的——
   * 盘中取到的当天那根，即使现在已经收盘，也不是最终收盘价，同样不算。 */
  function closedBars(bars, nowMs, capturedMs) {
    var out = tidyBars(bars);
    var now = Number(nowMs);
    while (out.length) {
      var s = settleMs(out[out.length - 1].d);
      if (now < s || (capturedMs !== undefined && capturedMs !== null && Number(capturedMs) < s)) out = out.slice(0, -1);
      else break;
    }
    return out;
  }
  function barsVersion(closed) {
    if (!closed.length) return "none|0";
    var t = closed[closed.length - 1];
    return t.d + "|" + closed.length + "|" + Math.round(Number(t.c) * 10000) / 10000;
  }
  function sma(closed, k) {
    if (closed.length < k) return null;
    var s = 0;
    for (var i = closed.length - k; i < closed.length; i++) s += Number(closed[i].c);
    return s / k;
  }
  /* 价位用到的最近 60 根里，相邻两天收盘价跳变超过 31%（北交所 30% 涨跌停之外）→ 返回那天的日期。
   * 这种数据多半是未复权（降级来源）或上游错行，跨着缺口算均线和波幅没有意义。 */
  function suspiciousJump(closed) {
    var from = Math.max(1, closed.length - 60);
    for (var i = from; i < closed.length; i++) {
      var prev = Number(closed[i - 1].c);
      if (prev > 0 && Math.abs(Number(closed[i].c) / prev - 1) > 0.31) return closed[i].d;
    }
    return null;
  }
  function instrumentKind(code, name) {
    var c = String(code || "").toLowerCase();
    if (/^(sh000|sz399|bj899)\d{3}$/.test(c)) return "INDEX";
    var six = c.replace(/^(sh|sz|bj)/, "");
    if (/^(5[0-9]|15|16|18)\d{4}$/.test(six) || /ETF|LOF/i.test(String(name || ""))) return "ETF";
    return "STOCK";
  }
  function holdingKey(h) {
    if (!h) return "flat";
    var lots = Array.isArray(h.lots) ? h.lots : [];
    var tail = lots.length ? lots[lots.length - 1] : null;
    return [Math.round(Number(h.shares || h.totalShares || 0)), Math.round(Number(h.availableShares === undefined ? h.shares || 0 : h.availableShares)), Math.round((Number(h.cost) || 0) * 10000) / 10000, lots.length, tail ? String(tail.type || "") + ":" + Number(tail.priceCents || 0) + ":" + Number(tail.shares || 0) : ""].join("/");
  }
  function unverifiedPlan(input, px, reason) {
    var h = input.holding || null;
    var shares = h ? Math.max(0, Math.round(Number(h.shares || h.totalShares || 0))) : 0;
    return {
      unverified: true,
      code: String(input.code || ""),
      name: String(input.name || input.code || ""),
      px: px,
      ret1: num(input.quote && input.quote.pct),
      state: "UNVERIFIED",
      stateLabel: "日线未就绪 · 价位未核验",
      badgeTone: "muted",
      hasHolding: shares > 0,
      totalShares: shares,
      availShares: h ? Math.max(0, Math.round(Number(h.availableShares === undefined ? shares : h.availableShares))) : 0,
      costYuan: h && Number(h.cost) > 0 ? Number(h.cost) : null,
      entryAllowed: false, hardStop: null, t1TrimLow: null, t1TrimHigh: null, trimLow: null, trimHigh: null,
      ma5: null, ma20: null, ma50: null, atr14: null,
      trimLots: 0, trimStage: 0, trimRatioPct: 0,
      actionHeadline: reason,
      addRuleText: "", trimRuleText: "", stopRuleText: "",
      cadence: { mode: "SWING", label: "波段", stopPct: null, t1Pct: null, atrPct: null, riskPerShare: null, waitLow: null, waitHigh: null, stopBasis: null },
    };
  }
  /* 价位未核验的持仓，风险不能按 0 元记：按成本下方 7% 保守预留；成本没登记就按现价下方 7%。
   * 两样都没有才是「算不了」——那时照实说未计入，不编一个数。7% 和持仓硬止损的上限是同一个数。 */
  var RESERVE = { PCT: 7 };
  function unverifiedReserve(input) {
    input = input || {};
    var shares = Math.max(0, Math.round(Number(input.shares) || 0));
    var cost = num(input.cost);
    var px = num(input.px);
    var basis = cost !== null && cost > 0 ? "cost" : px !== null && px > 0 ? "px" : null;
    if (!shares || !basis) return { ok: false, basis: null, pct: RESERVE.PCT, refYuan: null, yuan: null, note: "持仓数量、成本和现价都没有，预留算不了" };
    var ref = basis === "cost" ? cost : px;
    return { ok: true, basis: basis, pct: RESERVE.PCT, refYuan: ref, yuan: Math.round(ref * (RESERVE.PCT / 100) * shares * 100) / 100, note: "价位未核验，按" + (basis === "cost" ? "成本" : "现价") + "下方 " + RESERVE.PCT + "% 保守预留" };
  }
  function reserveNote(count) {
    var n = Math.max(0, Math.round(Number(count) || 0));
    return n ? "含 " + n + " 只未核验持仓按 " + RESERVE.PCT + "% 保守预留" : "";
  }
  /* 最小报价单位：场内基金（ETF / LOF）三位小数，其余两位 */
  function priceDecimals(code, name) {
    return instrumentKind(code, name) === "ETF" ? 3 : 2;
  }
  function fmtPx(v, code, name) {
    var x = num(v);
    return x === null ? "--" : x.toFixed(priceDecimals(code, name));
  }
  /* ---------------- 有据排雷 ----------------
   * 每一项只有三种结论：PASS / FAIL / UNVERIFIED。PASS 和 FAIL 必须带证据（来源、原文或数字、时间）。
   * 没有证据就是 UNVERIFIED；只要还有未核验项，整体就不是绿灯。
   * input：{code,name,nowMs, quote(行情对象), decision(内核决策), notices(正式公告|null), catalysts(快讯|null),
   *         flags{st,investigation,unlockFreeze}, advisory{level,reason,asOf}, regulatory{regLevel,regBadge,summary,asOf}, flagsSource} */
  var DIM_NAMES = { regulatory: "监管与退市红线", valuation: "盈利与估值安全垫", guidance: "经营指引与景气度", unlock: "解禁与减持冲击", bias: "波段乖离与派发度", liquidity: "流动性" };
  var NOTICE_WINDOW_DAYS = 120;
  var RX = {
    regDanger: /立案|行政处罚|退市风险警示|其他风险警示|终止上市|暂停上市|涉嫌.*违法|财务造假/,
    regWarn: /监管函|警示函|问询函|关注函|监管工作函|异常波动|风险提示/,
    reduce: /减持|解禁|限售股.*上市流通|询价转让/,
    reduceDone: /不减持|终止减持|提前终止|减持.{0,8}(实施完毕|完毕|完成|结果|届满)|解除限售.*完成/,
    guideDanger: /预亏|由盈转亏|亏损扩大|首亏|续亏/,
    guideWarn: /减值|下修|向下修正|预减|业绩.{0,6}(下滑|下降|承压)|净利润.{0,6}(下降|减少)|商誉/,
  };
  function bjStamp(raw) {
    var s = String(raw || "").replace(/\D/g, "");
    if (s.length < 12) return "";
    return s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8) + " " + s.slice(8, 10) + ":" + s.slice(10, 12) + (s.length >= 14 ? ":" + s.slice(12, 14) : "");
  }
  function noticeMs(t) {
    var m = String(t || "").match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/);
    if (!m) return null;
    var ms = Date.parse(m[1] + "T" + (m[2] || "00:00:00") + "+08:00");
    return isFinite(ms) ? ms : null;
  }
  function recentItems(list, nowMs) {
    if (!Array.isArray(list)) return null;
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || typeof it.title !== "string" || !it.title) continue;
      var ms = noticeMs(it.time);
      if (ms !== null && nowMs - ms > NOTICE_WINDOW_DAYS * 86400000) continue; // 太久以前的不算
      out.push({ title: it.title, time: String(it.time || ""), ms: ms });
    }
    return out;
  }
  function hits(items, rx, notRx) {
    return (items || []).filter(function (it) {
      return rx.test(it.title) && !(notRx && notRx.test(it.title));
    });
  }
  function ev(source, text, asOf) {
    return { source: source, text: text, asOf: asOf || "" };
  }
  function noticeEvidence(list, source) {
    return list.slice(0, 3).map(function (it) {
      return ev(source, "《" + it.title + "》", it.time);
    });
  }
  function checkedEvidence(items, source, what) {
    var newest = items.reduce(function (a, b) {
      return !a || (b.time && b.time > a) ? b.time : a;
    }, "");
    return [ev(source, "查了最近 " + items.length + " 条，标题里没有" + what + "字样", newest)];
  }
  function riskAudit(input) {
    input = input || {};
    var code = String(input.code || "");
    var name = String(input.name || code);
    var kind = instrumentKind(code, name);
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var q = input.quote || null;
    var qLive = !!(q && !q.isSeed && Number(q.price) > 0);
    var qAsOf = q ? bjStamp(q.timeRaw || q.exchangeTs) : "";
    var qSrc = "腾讯行情 L1";
    var notices = recentItems(input.notices, nowMs);
    var flashes = recentItems(input.catalysts, nowMs);
    var flags = input.flags || {};
    var flagSrc = input.flagsSource || "观潮核验档案";
    var dims = [];
    var skipped = [];
    function push(key, state, severity, badge, detail, evidence) {
      dims.push({ key: key, dim: DIM_NAMES[key], state: state, severity: state === "FAIL" ? severity || "warn" : null, badge: badge, detail: detail, evidence: evidence || [] });
    }
    function skip(key, why) {
      skipped.push({ key: key, dim: DIM_NAMES[key], why: why });
    }
    var noNotices = notices === null ? "正式公告未取到，无法核验。" : notices.length === 0 ? "公告接口返回 0 条，不能据此判断。" : "";

    // 1. 监管与退市红线
    if (kind === "ETF") skip("regulatory", "ETF 是一篮子证券，不存在 ST、立案这类个股红线。");
    else {
      var liveName = String((q && q.name) || name);
      var stHit = /ST/i.test(liveName) || /ST/i.test(name) || !!flags.st;
      var regD = hits(notices, RX.regDanger);
      var regW = hits(notices, RX.regWarn);
      var reg = input.regulatory || (input.advisory && input.advisory.regulatory) || null;
      if (stHit) push("regulatory", "FAIL", "danger", "ST 风险警示", "证券简称带 ST 或档案标记为风险警示，不买。", [ev(/ST/i.test(liveName) ? qSrc : flagSrc, "证券简称：" + liveName, qAsOf)].concat(noticeEvidence(regD, "正式公告")));
      else if (flags.investigation) push("regulatory", "FAIL", "danger", "立案未结案", "档案记录为立案调查未结案。", [ev(flagSrc, "立案调查未结案", input.flagsAsOf || "")].concat(noticeEvidence(regD, "正式公告")));
      else if (regD.length) push("regulatory", "FAIL", "danger", "监管红线公告", "近 " + NOTICE_WINDOW_DAYS + " 天内有立案 / 处罚 / 风险警示类公告。", noticeEvidence(regD, "正式公告"));
      else if (reg && (reg.regLevel === "danger" || reg.regLevel === "warn")) push("regulatory", "FAIL", reg.regLevel, String(reg.regBadge || "监管记录"), String(reg.summary || "核验档案里有监管记录。"), [ev(flagSrc, String(reg.summary || reg.regBadge || "监管记录"), String(reg.asOf || (input.advisory && input.advisory.asOf) || input.flagsAsOf || ""))]);
      else if (regW.length) push("regulatory", "FAIL", "warn", "交易所关注", "近 " + NOTICE_WINDOW_DAYS + " 天内有异常波动 / 监管函 / 风险提示类公告。", noticeEvidence(regW, "正式公告"));
      else if (notices && notices.length) push("regulatory", "PASS", null, "公告未见红线", "最近的正式公告里没有立案、处罚、风险警示、监管函。", checkedEvidence(notices, "正式公告", "立案 / 处罚 / 风险警示 / 监管函"));
      else push("regulatory", "UNVERIFIED", null, "未核验", noNotices, []);
    }
    // 2. 盈利与估值
    if (kind === "ETF") skip("valuation", "ETF 没有公司市盈率，行情里的 PE 字段为空是正常的。");
    else {
      var pe = qLive ? num(q.pe) : null;
      var dy = num(input.divYield);
      if (pe === null) push("valuation", "UNVERIFIED", null, "未核验", qLive ? "行情里没有市盈率字段。" : "实时行情未取到，市盈率无法核验。", []);
      else {
        var peEv = [ev(qSrc, "市盈率(TTM) " + pe.toFixed(2), qAsOf)];
        if (pe < 0) push("valuation", "FAIL", dy !== null && dy >= 2 ? "warn" : "danger", "亏损(PE " + pe.toFixed(1) + ")", "滚动市盈率为负，没有盈利垫底" + (dy !== null && dy >= 2 ? "；仍在分红（股息率 " + dy.toFixed(2) + "%），按观察处理。" : "。"), peEv);
        else if (pe >= 180) push("valuation", "FAIL", "danger", "估值极高(" + pe.toFixed(0) + "x)", "市盈率 " + pe.toFixed(1) + " 倍，业绩一旦不及预期回撤会很深。", peEv);
        else if (pe >= 85) push("valuation", "FAIL", "warn", "估值偏高(" + pe.toFixed(0) + "x)", "市盈率 " + pe.toFixed(1) + " 倍，只在买入区内分批，不追高。", peEv);
        else push("valuation", "PASS", null, "PE " + pe.toFixed(1) + "x", "盈利为正，市盈率 " + pe.toFixed(1) + " 倍。", peEv);
      }
    }
    // 3. 经营指引
    if (kind === "ETF") skip("guidance", "ETF 没有单家公司的业绩指引。");
    else {
      var adv = input.advisory || null;
      var all = (notices || []).concat(flashes || []);
      var gD = hits(all, RX.guideDanger);
      var gW = hits(all, RX.guideWarn);
      var srcOf = function (it) {
        return notices && notices.indexOf(it) >= 0 ? "正式公告" : "个股快讯";
      };
      var gEv = function (list) {
        return list.slice(0, 3).map(function (it) {
          return ev(srcOf(it), "《" + it.title + "》", it.time);
        });
      };
      if (gD.length) push("guidance", "FAIL", "danger", "业绩亏损信号", "近期公告 / 快讯出现预亏或亏损扩大。", gEv(gD));
      else if (adv && adv.level === "danger") push("guidance", "FAIL", "danger", "基本面利空", String(adv.reason || adv.verdict || "核验档案标记为基本面利空。"), [ev(flagSrc, String(adv.verdict || adv.reason || "基本面利空"), String(adv.asOf || ""))]);
      else if (gW.length) push("guidance", "FAIL", "warn", "业绩承压信号", "近期公告 / 快讯出现减值、下修或业绩下滑。", gEv(gW));
      else if (adv && adv.level === "warn") push("guidance", "FAIL", "warn", "指引承压", String(adv.reason || adv.verdict || "核验档案标记为观察。"), [ev(flagSrc, String(adv.verdict || adv.reason || "观察"), String(adv.asOf || ""))]);
      else if (all.length && (notices || flashes)) push("guidance", "PASS", null, "未见业绩利空", "最近的公告与快讯里没有预亏、减值、下修。", checkedEvidence(all, notices && notices.length ? "正式公告 + 个股快讯" : "个股快讯", "预亏 / 减值 / 下修"));
      else push("guidance", "UNVERIFIED", null, "未核验", notices === null && flashes === null ? "公告与快讯都未取到，无法核验。" : "公告与快讯接口返回 0 条，不能据此判断。", []);
    }
    // 4. 解禁与减持
    if (kind === "ETF") skip("unlock", "ETF 没有限售股解禁与股东减持。");
    else {
      var red = hits(notices, RX.reduce, RX.reduceDone);
      if (red.length) push("unlock", "FAIL", "warn", "减持 / 解禁在途", "近 " + NOTICE_WINDOW_DAYS + " 天内有减持计划或限售股解禁公告，筹码有额外抛压。", noticeEvidence(red, "正式公告"));
      else if (input.advisory && input.advisory.unlock) push("unlock", "FAIL", input.advisory.unlock.level === "danger" ? "danger" : "warn", String(input.advisory.unlock.badge || "减持 / 解禁"), String(input.advisory.unlock.summary || "核验档案记录有减持或解禁。"), [ev(flagSrc, String(input.advisory.unlock.summary || input.advisory.unlock.badge), String(input.advisory.asOf || input.flagsAsOf || ""))]);
      else if (flags.unlockFreeze) push("unlock", "FAIL", "warn", "解禁窗口", "档案记录为大额解禁前后窗口，暂停新开仓。", [ev(flagSrc, "解禁冻结窗口", String(input.flagsAsOf || ""))]);
      else if (notices && notices.length) push("unlock", "PASS", null, "未见减持解禁", "最近的正式公告里没有减持计划或限售股解禁。", checkedEvidence(notices, "正式公告", "减持 / 解禁"));
      else push("unlock", "UNVERIFIED", null, "未核验", noNotices, []);
    }
    // 5. 波段乖离
    var dec = input.decision || null;
    var px = qLive ? Number(q.price) : dec && dec.px !== null ? dec.px : null;
    var hardStop = dec && dec.levels ? dec.levels.stop : null;
    var bias = null;
    if (!dec || dec.status !== "OK" || !dec.levels) push("bias", "UNVERIFIED", null, "未核验", dec && dec.reason ? dec.reason : "日线未就绪，20 日均线与止损线算不出来。", []);
    else if (px === null) push("bias", "UNVERIFIED", null, "未核验", "没有现价，无法判断相对 20 日均线的位置。", []);
    else {
      var L = dec.levels;
      bias = Math.round((px / L.ma20 - 1) * 1000) / 10;
      var bEv = [ev("日线（已收盘）", "MA20 " + fmtPx(L.ma20, code, name) + "，止损线 " + fmtPx(L.stop, code, name), L.lastClosedDate), ev(qLive ? qSrc : "页面现价", "现价 " + fmtPx(px, code, name) + "，相对 MA20 " + (bias >= 0 ? "+" : "") + bias.toFixed(1) + "%", qAsOf)];
      if (px < L.stop) push("bias", "FAIL", "danger", "已在止损线下方", "现价 " + fmtPx(px, code, name) + " 低于止损线 " + fmtPx(L.stop, code, name) + "，按收盘价执行止损，不补仓。", bEv);
      else if (bias >= 18) push("bias", "FAIL", "danger", "高位乖离 +" + bias.toFixed(1) + "%", "现价比 20 日均线高出 " + bias.toFixed(1) + "%，追进去的回撤空间大于上涨空间。", bEv);
      else push("bias", "PASS", null, "乖离 " + (bias >= 0 ? "+" : "") + bias.toFixed(1) + "%", "现价在止损线上方，离 20 日均线不远。", bEv);
    }
    // 6. 流动性：只对「已经成立」的数字下结论
    var amtWan = qLive ? num(q.amountWan) : null;
    if (amtWan === null || !(amtWan > 0)) push("liquidity", "UNVERIFIED", null, "未核验", qLive ? "行情里没有成交额。" : "实时行情未取到，成交额无法核验。", []);
    else {
      var yi = amtWan / 10000;
      var hhmm = Number(String(q.timeRaw || q.exchangeTs || "").replace(/\D/g, "").slice(8, 12)) || 0;
      var closed = hhmm >= 1500;
      var aEv = [ev(qSrc, (closed ? "全天成交额 " : "截至 " + (qAsOf ? qAsOf.slice(11, 16) : "当前") + " 成交额 ") + yi.toFixed(2) + " 亿", qAsOf)];
      if (yi >= 1.2) push("liquidity", "PASS", null, "成交 " + yi.toFixed(1) + " 亿", "成交额足够，买卖不至于自己砸出价差。", aEv);
      else if (!closed) push("liquidity", "UNVERIFIED", null, "未核验", "盘中累计成交 " + yi.toFixed(2) + " 亿，还没到 1.2 亿；等收盘后的全天数字再判断。", []);
      else if (yi < 0.5) push("liquidity", "FAIL", "danger", "成交过小(" + yi.toFixed(2) + "亿)", "全天成交不足 0.5 亿，少量资金就能左右价格，不参与。", aEv);
      else push("liquidity", "FAIL", "warn", "成交偏小(" + yi.toFixed(2) + "亿)", "全天成交不足 1.2 亿，下单要小、要挂限价。", aEv);
    }
    // 汇总：只对已核验的项计分；有未核验项就不给绿灯
    var PEN = { regulatory: { danger: 60, warn: 20 }, valuation: { danger: 30, warn: 12 }, guidance: { danger: 30, warn: 16 }, unlock: { danger: 28, warn: 20 }, bias: { danger: 30, warn: 15 }, liquidity: { danger: 25, warn: 12 } };
    var failCount = 0, unverifiedCount = 0, penalty = 0, regDanger = false;
    dims.forEach(function (d) {
      if (d.state === "FAIL") {
        failCount++;
        penalty += PEN[d.key][d.severity];
        if (d.key === "regulatory" && d.severity === "danger") regDanger = true;
      } else if (d.state === "UNVERIFIED") unverifiedCount++;
    });
    var verified = dims.length - unverifiedCount;
    var score = verified > 0 ? Math.max(0, 100 - penalty) : null;
    var level, label;
    if (regDanger || (failCount > 0 && score < 52)) {
      level = "DANGER";
      label = "红灯 · " + failCount + " 项不通过，不碰";
    } else if (failCount > 0) {
      level = "CAUTION";
      label = "黄灯 · " + failCount + " 项不通过" + (unverifiedCount ? "，另有 " + unverifiedCount + " 项未核验" : "") + "，降级观察";
    } else if (unverifiedCount > 0) {
      level = "UNVERIFIED";
      label = "未核验 · " + unverifiedCount + " 项没有证据，不给绿灯";
    } else {
      level = "SAFE";
      label = "绿灯 · " + dims.length + " 项都有证据，未见风险";
    }
    var statusOf = function (d) {
      return d.state === "PASS" ? "ok" : d.state === "UNVERIFIED" ? "unverified" : d.severity;
    };
    return deepFreeze({
      code: code,
      name: name,
      kind: kind,
      dims: dims,
      skipped: skipped,
      verified: verified,
      failCount: failCount,
      unverifiedCount: unverifiedCount,
      score: level === "UNVERIFIED" ? null : score,
      level: level,
      levelLabel: label,
      // 旧视图读的字段
      checks: dims.map(function (d) {
        return { dim: d.dim, status: statusOf(d), badge: d.badge, detail: d.detail, evidence: d.evidence };
      }),
      safetyScore: level === "UNVERIFIED" ? null : score,
      px: px,
      pe: qLive ? num(q.pe) : null,
      divYield: num(input.divYield),
      bias20: bias,
      hardStop: hardStop,
      planState: dec ? dec.zone : "UNVERIFIED",
      planStateLabel: dec ? dec.zoneLabel : "日线未就绪 · 价位未核验",
      sw_industry: input.industry || "--",
    });
  }
  var levelMemo = {};
  /* 算一份决策。input：{code, name, quote:{px,pct}, bars, nowMs, barsCapturedMs?, holding, advisory}
   * 返回冻结的 Decision；同一 (code, 日线版本, 持仓) 下 levels 是同一个对象。 */
  /* ---------------- 涨跌停事件 ----------------
   * 只用行情快照（现价 / 最高 / 涨跌停价 / 买一卖一）和当日快讯判断。没有逐笔成交，所以开板次数一律未核验；
   * 封单按抓取那一刻的买一挂单量计。
   *   SEALED       现价 = 涨停价，卖一为空，买一挂在涨停价
   *   AT_LIMIT     现价 = 涨停价，但卖一还有挂单，或盘口没取到
   *   BROKEN       最高 = 涨停价，现价在板下（炸板）
   *   DOWN_SEALED  现价 = 跌停价，买一为空（卖不出）
   *   AT_LIMIT_DOWN / NONE / UNVERIFIED */
  var RX_LIMIT_FLASH = /涨停|封板|触板/;
  var RX_SELL_FLASH = /净卖出|炸板|开板|打开涨停|跳水|冲高回落|出货/;
  var RX_CATALYST = /订单|中标|业绩|大增|预增|扭亏|回购|增持|获批|签约|合作|突破|上调|中选|落地/;
  var RX_BAD_NEWS = /净卖出|减持|下修|亏损|预亏|问询|处罚|立案|监管函|警示函|炸板|跳水/;
  var SEAL_THICK_PCT = 30;
  var SEAL_FAIR_PCT = 10;
  function thousands(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function fmtYuan(yuan) {
    var v = num(yuan);
    if (v === null) return "--";
    return Math.abs(v) >= 1e8 ? (v / 1e8).toFixed(2) + " 亿" : thousands(v / 1e4) + " 万";
  }
  function signedPct(v, digits) {
    return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(digits === undefined ? 1 : digits) + "%";
  }
  /* 某一天的快讯，按时间从早到晚；catalysts 不是数组 = 没取到 → null */
  function dayFlashes(catalysts, day) {
    if (!Array.isArray(catalysts)) return null;
    return catalysts
      .filter(function (it) {
        return it && typeof it.title === "string" && it.title && typeof it.time === "string" && day && it.time.slice(0, 10) === day;
      })
      .map(function (it) {
        return { title: it.title, time: it.time, ms: noticeMs(it.time) };
      })
      .sort(function (a, b) {
        return a.time < b.time ? -1 : a.time > b.time ? 1 : 0;
      });
  }
  function limitEvent(input) {
    input = input || {};
    var code = String(input.code || "");
    var name = String(input.name || code);
    var q = input.quote || null;
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var dp = priceDecimals(code, name);
    var tick = dp === 3 ? 0.001 : 0.01;
    var fp = function (v) {
      return Number(v).toFixed(dp);
    };
    var res = { state: "NONE", label: "", detail: "", tone: "muted", code: code, name: name, tradeDate: "", isToday: false, asOf: "", px: null, high: null, limitUp: null, limitDown: null, limitSource: null, offBoardPct: null, sealLots: null, sealAmountYuan: null, sealToTurnoverPct: null, sealGrade: null, breakCount: null, flashAt: null, sellFlashAt: null, sellFlashGapSec: null, evidence: [] };
    var out = function (o) {
      return deepFreeze(Object.assign(res, o));
    };
    if (instrumentKind(code, name) === "INDEX") return out({ detail: "指数没有涨跌停。" });
    var px = q ? num(q.price) : null;
    var hi = q ? num(q.high) : null;
    var up = q ? num(q.limitUp) : null;
    var dn = q ? num(q.limitDown) : null;
    if (!q || q.isSeed || !(px > 0) || !(hi > 0)) return out({ state: "UNVERIFIED", detail: "涨跌停状态未核验：没有取到实时行情。" });
    if (!(up > 0)) return out({ state: "UNVERIFIED", detail: "涨跌停状态未核验：行情里没有涨停价。" });
    var stamp = bjStamp(q.timeRaw || q.exchangeTs);
    var tradeDate = stamp ? stamp.slice(0, 10) : "";
    var isToday = !!tradeDate && tradeDate === beijing(nowMs).date;
    var dayTxt = isToday ? "今日" : tradeDate ? tradeDate.slice(5) + " " : "";
    var eq = function (a, b) {
      return a !== null && b !== null && Math.abs(a - b) < tick / 2;
    };
    var limitSource = q.limitsFromFeed === false ? "computed" : "feed";
    var srcNote = limitSource === "computed" ? "（涨停价按昨收推算，未经交易所行情核对）" : "";
    var L1 = "腾讯行情 L1";
    var bid1 = Array.isArray(q.bids) && q.bids.length ? q.bids[0] : null;
    var ask1 = Array.isArray(q.asks) && q.asks.length ? q.asks[0] : null;
    var hasBook = q.hasLiveL1 !== false && !!bid1 && !!ask1;
    var flashes = dayFlashes(input.catalysts, tradeDate);
    var limitFlash = null;
    var sellFlash = null;
    if (flashes) {
      for (var i = 0; i < flashes.length; i++) {
        if (!limitFlash && RX_LIMIT_FLASH.test(flashes[i].title) && !RX_SELL_FLASH.test(flashes[i].title)) limitFlash = flashes[i];
        else if (limitFlash && !sellFlash && RX_SELL_FLASH.test(flashes[i].title)) sellFlash = flashes[i];
      }
    }
    var flashAt = limitFlash ? limitFlash.time.slice(11) : null;
    var flashTxt = flashes === null ? "时间未取到（当日快讯未取到）。" : limitFlash ? "快讯 " + flashAt + " 报涨停。" : "当日快讯里没有涨停时间。";
    var common = { tradeDate: tradeDate, isToday: isToday, asOf: stamp, px: px, high: hi, limitUp: up, limitDown: dn > 0 ? dn : null, limitSource: limitSource, flashAt: flashAt };
    var evidence = [];
    var flashEvidence = function (f) {
      if (f) evidence.push(ev("快讯", "《" + f.title + "》", f.time));
    };
    if (eq(px, up)) {
      var askLots = hasBook ? num(ask1.vol) : null;
      var bidLots = hasBook ? num(bid1.vol) : null;
      if (hasBook && !(askLots > 0) && bidLots > 0 && eq(num(bid1.px), up)) {
        var lots = Math.round(bidLots);
        var amount = lots * 100 * up;
        var turnover = num(q.amountWan) > 0 ? Number(q.amountWan) * 1e4 : null;
        var ratio = turnover ? Math.round((amount / turnover) * 1000) / 10 : null;
        var grade = ratio === null ? null : ratio >= SEAL_THICK_PCT ? "THICK" : ratio >= SEAL_FAIR_PCT ? "FAIR" : "THIN";
        var gradeTxt = grade === "THICK" ? "封单厚" : grade === "FAIR" ? "封单中等" : grade === "THIN" ? "封单偏薄：一笔同等金额的卖单就能打开" : "成交额未取到，封单厚薄未核验";
        evidence.push(ev(L1, "现价 " + fp(px) + " = 涨停价；卖一为空；买一 " + fp(up) + " × " + thousands(lots) + " 手", stamp));
        flashEvidence(limitFlash);
        return out(
          Object.assign(common, {
            state: "SEALED",
            tone: "seal",
            label: dayTxt + "封板 · 封单 " + fmtYuan(amount),
            detail: "现价 " + fp(px) + " = 涨停价" + srcNote + "，卖一为空，买一 " + thousands(lots) + " 手（约 " + fmtYuan(amount) + (ratio !== null ? "，占当日成交额 " + ratio.toFixed(1) + "%" : "") + "，" + gradeTxt + "）。" + flashTxt + "开板次数未核验（没有逐笔成交）。",
            sealLots: lots,
            sealAmountYuan: amount,
            sealToTurnoverPct: ratio,
            sealGrade: grade,
            evidence: evidence,
          })
        );
      }
      evidence.push(ev(L1, "现价 " + fp(px) + " = 涨停价" + (hasBook ? "；卖一 " + fp(num(ask1.px)) + " × " + thousands(askLots || 0) + " 手" : "；盘口未取到"), stamp));
      flashEvidence(limitFlash);
      return out(
        Object.assign(common, {
          state: "AT_LIMIT",
          tone: "warn",
          label: dayTxt + (hasBook ? "触及涨停 · 未封死" : "涨停价 · 封单未核验"),
          detail: "现价 " + fp(px) + " = 涨停价" + srcNote + (hasBook ? "，但卖一还有 " + thousands(askLots || 0) + " 手挂单，没有封死。" : "；盘口未取到，是否封住、封单多少都未核验。") + flashTxt,
          evidence: evidence,
        })
      );
    }
    if (eq(hi, up)) {
      var off = Math.round((px / up - 1) * 10000) / 100;
      var gap = limitFlash && sellFlash && limitFlash.ms !== null && sellFlash.ms !== null ? Math.round((sellFlash.ms - limitFlash.ms) / 1000) : null;
      evidence.push(ev(L1, "盘中最高 " + fp(hi) + " = 涨停价；现价 " + fp(px) + "（距涨停 " + signedPct(off) + "），炸板", stamp));
      flashEvidence(limitFlash);
      flashEvidence(sellFlash);
      var gapTxt = gap === null ? "" : (gap < 120 ? gap + " 秒后" : Math.round(gap / 60) + " 分钟后") + "（" + sellFlash.time.slice(11) + "）快讯：「" + sellFlash.title + "」。";
      return out(
        Object.assign(common, {
          state: "BROKEN",
          tone: "broken",
          label: dayTxt + "炸板 · 距涨停 " + signedPct(off),
          detail: "盘中最高 " + fp(hi) + " 触及涨停价" + srcNote + "，现价 " + fp(px) + "，距涨停 " + signedPct(off) + "。" + flashTxt + gapTxt + "开板次数未核验（没有逐笔成交）。",
          offBoardPct: off,
          sellFlashAt: sellFlash ? sellFlash.time.slice(11) : null,
          sellFlashGapSec: gap,
          evidence: evidence,
        })
      );
    }
    if (dn > 0 && eq(px, dn)) {
      var bidEmpty = hasBook && !(num(bid1.vol) > 0);
      evidence.push(ev(L1, "现价 " + fp(px) + " = 跌停价" + (hasBook ? (bidEmpty ? "；买一为空" : "；买一 " + thousands(num(bid1.vol) || 0) + " 手") : "；盘口未取到"), stamp));
      return out(
        Object.assign(common, {
          state: bidEmpty ? "DOWN_SEALED" : "AT_LIMIT_DOWN",
          tone: "broken",
          label: dayTxt + (bidEmpty ? "跌停封死" : "触及跌停"),
          detail: bidEmpty ? "现价 " + fp(px) + " = 跌停价，买一为空：卖单只能排队，挂出去的条件卖单大概率卖不出。" : "现价 " + fp(px) + " = 跌停价" + (hasBook ? "，买一还有承接。" : "；盘口未取到，能否卖出未核验。"),
          flashAt: null,
          evidence: evidence,
        })
      );
    }
    return out(Object.assign(common, { flashAt: null }));
  }
  /* 消息 vs 盘面：TRAP（消息好、盘面在卖）/ CONFIRMED（消息好、盘面认）/ NEUTRAL / NO_NEWS / UNVERIFIED */
  function newsTape(input) {
    input = input || {};
    var q = input.quote || null;
    var e = input.event || limitEvent(input);
    var res = { kind: "UNVERIFIED", label: "", detail: "", tone: "muted", evidence: [] };
    var out = function (o) {
      return deepFreeze(Object.assign(res, o));
    };
    if (e.state === "UNVERIFIED") return out({ detail: "行情未核验，消息与盘面的关系无从判断。" });
    var flashes = dayFlashes(input.catalysts, e.tradeDate);
    if (flashes === null) return out({ detail: "当日快讯未取到，消息与盘面的关系未核验。" });
    if (!flashes.length) return out({ kind: "NO_NEWS", detail: "当日没有快讯：盘面的变化没有消息对应。" });
    var good = flashes.filter(function (f) {
      return RX_CATALYST.test(f.title) && !RX_BAD_NEWS.test(f.title);
    });
    var newsEv = good.slice(-2).map(function (f) {
      return ev("快讯", "《" + f.title + "》", f.time);
    });
    var pct = q ? num(q.pct) : null;
    var px = q ? num(q.price) : null;
    var hi = q ? num(q.high) : null;
    var open = q ? num(q.open) : null;
    var fromHigh = px > 0 && hi > 0 ? (px / hi - 1) * 100 : null;
    var dp = priceDecimals(e.code, e.name);
    if (!good.length) return out({ kind: "NEUTRAL", detail: "当日 " + flashes.length + " 条快讯里没有业绩、订单这类催化。" });
    var weak = (pct !== null && pct <= -3) || (fromHigh !== null && fromHigh <= -5 && open > 0 && px < open);
    if (e.state === "BROKEN" || weak) {
      var tapeTxt = e.state === "BROKEN" ? "盘中触及涨停 " + Number(e.limitUp).toFixed(dp) + " 后炸板，现价 " + Number(px).toFixed(dp) + "（距涨停 " + signedPct(e.offBoardPct) + "）" : "现价 " + Number(px).toFixed(dp) + "，较日内高点 " + signedPct(fromHigh) + (pct !== null ? "，当日 " + signedPct(pct) : "");
      return out({
        kind: "TRAP",
        tone: "broken",
        label: "利好出货 · 消息好，盘面在卖",
        detail: "消息面是利好，但" + tapeTxt + "：有人借利好卖出。利好当天收不回高点的，不接。",
        evidence: newsEv.concat([ev("腾讯行情 L1", tapeTxt, e.asOf)]),
      });
    }
    var strong = pct !== null && pct >= 5 && fromHigh !== null && fromHigh >= -1.5;
    if (e.state === "SEALED" || strong) {
      var thin = e.state === "SEALED" && e.sealGrade === "THIN";
      var okTxt = e.state === "SEALED" ? "封在涨停 " + Number(e.limitUp).toFixed(dp) + "，封单约 " + fmtYuan(e.sealAmountYuan) : "当日 " + signedPct(pct) + "，收在日内高点附近（" + signedPct(fromHigh) + "）";
      return out({
        kind: "CONFIRMED",
        tone: "seal",
        label: "消息与盘面一致 · " + (e.state === "SEALED" ? "催化 + 封板" : "催化 + 强势"),
        detail: "有催化，盘面也认：" + okTxt + "。" + (thin ? "但封单偏薄（占成交额 " + Number(e.sealToTurnoverPct).toFixed(1) + "%），明天开盘先看能不能守住今天的涨停价。" : ""),
        evidence: newsEv.concat([ev("腾讯行情 L1", okTxt, e.asOf)]),
      });
    }
    return out({ kind: "NEUTRAL", detail: "有催化，盘面既没有放量出货也没有强势确认。", evidence: newsEv });
  }
  /* 当日禁买锁：炸板、封板、贴着涨停价 —— 都不买。只改「做什么」，不改任何价位。 */
  function buyLockFor(event) {
    if (!event) return null;
    var dp = priceDecimals(event.code, event.name);
    var day = event.isToday ? "今日" : event.tradeDate ? event.tradeDate.slice(5) + " " : "";
    if (event.state === "BROKEN")
      return { kind: "BROKEN_BOARD", date: event.tradeDate, short: day + "炸板", zoneLabel: day + "炸板 · " + (event.isToday ? "当日不买" : "下一交易日先看能否收回，不挂买单"), reason: day + "炸板：最高触及涨停 " + Number(event.limitUp).toFixed(dp) + " 后回落到 " + Number(event.px).toFixed(dp) + "（距涨停 " + signedPct(event.offBoardPct) + "）。当日不开新仓、不加仓。" };
    if (event.state === "SEALED" || event.state === "AT_LIMIT")
      return { kind: event.state === "SEALED" ? "SEALED_BOARD" : "AT_LIMIT", date: event.tradeDate, short: day + (event.state === "SEALED" ? "封板中" : "贴着涨停价"), zoneLabel: day + (event.state === "SEALED" ? "封板中 · 不追" : "涨停价 · 不追"), reason: day + (event.state === "SEALED" ? "封在涨停 " + Number(event.limitUp).toFixed(dp) + "：买单只能排队，排到的往往是开板那一刻。不追板，不挂买单。" : "现价就是涨停价 " + Number(event.limitUp).toFixed(dp) + " 且没有封死：不在涨停价上买。") };
    return null;
  }
  function applyBuyLock(plan, lock) {
    var p = Object.assign({}, plan);
    var holder = !!plan.hasHolding;
    p.buyLock = lock;
    delete p.addLots;
    p.addRuleText = (holder ? "加仓：" : "买入：") + lock.reason;
    // 回踩观察（买入区内未确认）遇上禁买锁，同样以锁为准：炸板是更硬的理由
    if (plan.state === "DIP_BUY" || plan.state === "DIP_WATCH") {
      p.state = "BUY_LOCKED";
      p.stateLabel = lock.zoneLabel;
      p.badgeTone = "danger";
      p.actionHeadline = lock.reason + (holder ? "止损与减仓规则照旧。" : "");
    }
    return p;
  }
  /* ---------------- 持仓生命周期 ----------------
   * FLAT 空仓 → ENTRY 建仓当日（全部 T+1 锁定）→ HOLD 持有 → TRIMMED 获利卖出不到一半 → RUNNER 获利卖出一半以上（奔跑仓）→ EXIT 清仓。
   * 转移表是唯一事实来源：lifecycleNext 按表走，表里没有的转移一律抛错；docs/v10/statechart.md 由 scripts/gen_statechart.js 从这张表生成。 */
  var RUNNER_FRACTION = 0.5;
  var LIFECYCLE = deepFreeze({
    states: ["FLAT", "ENTRY", "HOLD", "TRIMMED", "RUNNER", "EXIT"],
    labels: { FLAT: "空仓", ENTRY: "建仓当日 · T+1 未解锁", HOLD: "持有", TRIMMED: "已减仓", RUNNER: "奔跑仓", EXIT: "已清仓" },
    events: { BUY: "买入", SETTLE: "T+1 解锁", TRIM: "获利卖出一部分", REDUCE: "亏损卖出一部分", CLOSE: "全部卖出", RESET: "开始新一轮" },
    transitions: [
      { from: "FLAT", event: "BUY", to: "ENTRY" },
      { from: "ENTRY", event: "BUY", to: "ENTRY" },
      { from: "ENTRY", event: "SETTLE", to: "HOLD" },
      { from: "HOLD", event: "BUY", to: "HOLD" },
      { from: "HOLD", event: "TRIM", to: "TRIMMED", guard: "累计获利卖出 < 50%" },
      { from: "HOLD", event: "TRIM", to: "RUNNER", guard: "累计获利卖出 ≥ 50%" },
      { from: "HOLD", event: "REDUCE", to: "HOLD" },
      { from: "HOLD", event: "CLOSE", to: "EXIT" },
      { from: "TRIMMED", event: "TRIM", to: "TRIMMED", guard: "累计获利卖出 < 50%" },
      { from: "TRIMMED", event: "TRIM", to: "RUNNER", guard: "累计获利卖出 ≥ 50%" },
      { from: "TRIMMED", event: "REDUCE", to: "TRIMMED" },
      { from: "TRIMMED", event: "BUY", to: "HOLD" },
      { from: "TRIMMED", event: "CLOSE", to: "EXIT" },
      { from: "RUNNER", event: "TRIM", to: "RUNNER" },
      { from: "RUNNER", event: "REDUCE", to: "RUNNER" },
      { from: "RUNNER", event: "BUY", to: "HOLD" },
      { from: "RUNNER", event: "CLOSE", to: "EXIT" },
      { from: "EXIT", event: "BUY", to: "ENTRY" },
      { from: "EXIT", event: "RESET", to: "FLAT" },
    ],
  });
  function lifecycleNext(state, event, ctx) {
    if (LIFECYCLE.states.indexOf(state) < 0) throw new Error("生命周期：未知状态 " + state);
    if (!LIFECYCLE.events[event]) throw new Error("生命周期：未知事件 " + event);
    var cands = LIFECYCLE.transitions.filter(function (t) {
      return t.from === state && t.event === event;
    });
    if (!cands.length) throw new Error("生命周期：非法转移 " + state + " --" + event + "-->（" + LIFECYCLE.labels[state] + "时不能" + LIFECYCLE.events[event] + (state === "ENTRY" ? "；当日买入的股份 T+1 才能卖" : "") + "）");
    if (cands.length === 1) return cands[0].to;
    var f = num(ctx && ctx.soldFraction);
    if (f === null || !(f > 0)) throw new Error("生命周期：TRIM 需要 soldFraction（累计获利卖出占本轮峰值的比例）");
    return f >= RUNNER_FRACTION ? "RUNNER" : "TRIMMED";
  }
  /* 从账本分笔记录回放出当前状态。记录对不上持仓时不编历史：按「持有」处理并标未核验。 */
  function lifecycle(holding) {
    var h = holding || null;
    var total = h ? Math.max(0, Math.round(Number(h.shares || h.totalShares || 0))) : 0;
    var avail = h ? Math.max(0, Math.round(Number(h.availableShares === undefined ? total : h.availableShares))) : 0;
    var locked = h ? Math.max(0, Math.round(Number(h.lockedBuyShares) || 0)) : 0;
    var cost = h && Number(h.cost) > 0 ? Number(h.cost) : null;
    var lots = h && Array.isArray(h.lots) ? h.lots : [];
    var res = { state: "FLAT", label: LIFECYCLE.labels.FLAT, detail: "", verified: true, shares: total, availableShares: avail, lockedShares: locked, peakShares: 0, soldProfitShares: 0, reducedAtLossShares: 0, soldFractionPct: 0, avgSellYuan: null, lockedProfitYuan: null, costYuan: cost, path: ["FLAT"] };
    var done = function (o) {
      Object.assign(res, o);
      res.label = LIFECYCLE.labels[res.state] + (res.state === "RUNNER" || res.state === "TRIMMED" ? " · 已获利卖出 " + res.soldFractionPct + "%" : "");
      return deepFreeze(res);
    };
    if (!h || (!total && !lots.length)) return done({});
    var fallback = function (why) {
      return done({ state: total > 0 ? (avail === 0 ? "ENTRY" : "HOLD") : "FLAT", verified: false, peakShares: total, path: ["FLAT", total > 0 ? (avail === 0 ? "ENTRY" : "HOLD") : "FLAT"].filter(function (x, i, a) { return i === 0 || x !== a[i - 1]; }), detail: why });
    };
    if (!lots.length) return fallback("没有分笔记录，生命周期按「持有」处理，未核验。");
    var state = "FLAT";
    var shares = 0;
    var peak = 0;
    var soldProfit = 0;
    var soldLoss = 0;
    var sellValue = 0;
    var path = ["FLAT"];
    var go = function (to) {
      if (to !== state) path.push(to);
      state = to;
    };
    try {
      for (var i = 0; i < lots.length; i++) {
        var lot = lots[i] || {};
        var type = String(lot.type || "").toUpperCase();
        var q = Math.max(0, Math.round(Number(lot.shares) || 0));
        var price = Number(lot.priceCents) / 100;
        if (type === "ANCHOR") {
          // 手动校准：以这一笔为准重新开始
          shares = q;
          peak = q;
          soldProfit = soldLoss = sellValue = 0;
          go(q > 0 ? "HOLD" : "FLAT");
        } else if (type === "BUY") {
          if (!q) continue;
          go(lifecycleNext(state, "BUY"));
          shares += q;
          peak = shares;
          soldProfit = soldLoss = sellValue = 0;
        } else if (type === "SELL") {
          if (!q) continue;
          if (state === "ENTRY") go(lifecycleNext(state, "SETTLE")); // 能卖出，说明已经过了 T+1
          if (q >= shares) {
            go(lifecycleNext(state, "CLOSE"));
            shares = 0;
          } else {
            shares -= q;
            if (cost !== null && price > cost) {
              soldProfit += q;
              sellValue += q * price;
              go(lifecycleNext(state, "TRIM", { soldFraction: soldProfit / peak }));
            } else {
              soldLoss += q;
              go(lifecycleNext(state, "REDUCE"));
            }
          }
        }
      }
    } catch (e) {
      return fallback("分笔记录回放不通（" + e.message + "），生命周期按「持有」处理，未核验。");
    }
    if (shares !== total) return fallback("分笔记录合计 " + thousands(shares) + " 股，与持仓 " + thousands(total) + " 股对不上，生命周期按「持有」处理，未核验。");
    if (state === "ENTRY" && avail > 0) go(lifecycleNext(state, "SETTLE"));
    var pct = peak > 0 ? Math.round((soldProfit / peak) * 1000) / 10 : 0;
    var avgSell = soldProfit > 0 ? Math.round((sellValue / soldProfit) * 1000) / 1000 : null;
    var detail =
      state === "RUNNER" || state === "TRIMMED"
        ? "本轮最多 " + thousands(peak) + " 股，获利卖出 " + thousands(soldProfit) + " 股（" + pct + "%，均价 " + avgSell.toFixed(2) + "），剩 " + thousands(total) + " 股。"
        : state === "EXIT"
          ? "本轮已全部卖出。"
          : state === "ENTRY"
            ? "今天买入的 " + thousands(total) + " 股明天才能卖。"
            : "持有 " + thousands(total) + " 股" + (soldLoss > 0 ? "（本轮亏损卖出过 " + thousands(soldLoss) + " 股）" : "") + (locked > 0 ? "，其中 " + thousands(locked) + " 股今天买入、明天才能卖" : "") + "。";
    return done({ state: state, peakShares: peak, soldProfitShares: soldProfit, reducedAtLossShares: soldLoss, soldFractionPct: pct, avgSellYuan: avgSell, lockedProfitYuan: soldProfit > 0 && cost !== null ? Math.round((sellValue - soldProfit * cost) * 100) / 100 : null, path: path, detail: detail });
  }
  /* 涨跌幅限制：主板 10%，创业板 / 科创板 20%，北交所 30%，主板 ST 5%。基金不在这里猜（行情里有就用行情的）。 */
  function limitPct(code, name) {
    if (instrumentKind(code, name) !== "STOCK") return null;
    var six = String(code || "").replace(/\D/g, "").slice(-6);
    if (/^(688|689|300|301|302)/.test(six)) return 0.2;
    if (/^(8|4|92)/.test(six)) return 0.3;
    if (/ST/i.test(String(name || ""))) return 0.05;
    return 0.1;
  }
  function limitUpFrom(prevClose, pct) {
    return Math.round(prevClose * (1 + pct) * 100 + 1e-6) / 100;
  }
  function bandOf(limitUp, prevClose, code, name) {
    var r = limitUp > 0 && prevClose > 0 ? limitUp / prevClose - 1 : null;
    if (r === null) return limitPct(code, name);
    var steps = [0.05, 0.1, 0.2, 0.3];
    var best = steps[0];
    for (var i = 1; i < steps.length; i++) if (Math.abs(steps[i] - r) < Math.abs(best - r)) best = steps[i];
    return best;
  }
  /* 剧本的锚：最近一个已经走完的交易日。优先用已收盘日线；收盘后日线还没更新时用当日最终行情快照。
   * 盘中的行情不当锚（否则剧本里的价位会跟着跳），只用来标记哪一条被触发。 */
  function sessionAnchor(tradable, tape, event, nowMs, code, name) {
    var dp = priceDecimals(code, name);
    var tick = dp === 3 ? 0.001 : 0.01;
    var eq = function (a, b) {
      return Math.abs(a - b) < tick / 2;
    };
    var today = beijing(nowMs);
    var last = tradable.length ? tradable[tradable.length - 1] : null;
    var prev = tradable.length >= 2 ? tradable[tradable.length - 2] : null;
    var anchor = null;
    if (last) {
      var lp = limitPct(code, name);
      var up = lp !== null && prev ? limitUpFrom(Number(prev.c), lp) : null;
      anchor = { date: last.d, source: "bar", o: Number(last.o), h: Number(last.h), l: Number(last.l), c: Number(last.c), prevClose: prev ? Number(prev.c) : null, limitUp: up, band: lp, vwap: null, board: up === null ? "UNVERIFIED" : eq(Number(last.c), up) ? "SEALED" : eq(Number(last.h), up) ? "BROKEN" : "NONE" };
    }
    var live = null;
    if (tape && event && event.state !== "UNVERIFIED" && event.tradeDate) {
      var final = event.tradeDate < today.date || nowMs >= settleMs(event.tradeDate);
      var vw = num(tape.avgPx);
      if (anchor && event.tradeDate === anchor.date) {
        if (vw > 0) anchor.vwap = vw; // 同一天：四价用日线，均价用行情
      } else if (!anchor || event.tradeDate > anchor.date) {
        if (final) {
          var band = bandOf(num(tape.limitUp), num(tape.prevClose), code, name);
          anchor = { date: event.tradeDate, source: "tape", o: num(tape.open), h: num(tape.high), l: num(tape.low), c: num(tape.price), prevClose: num(tape.prevClose), limitUp: num(tape.limitUp), band: band, vwap: vw > 0 ? vw : null, board: event.state === "SEALED" || event.state === "AT_LIMIT" ? "SEALED" : event.state === "BROKEN" ? "BROKEN" : "NONE" };
        } else {
          var stamp = bjStamp(tape.timeRaw || tape.exchangeTs);
          live = { date: event.tradeDate, px: num(tape.price), high: num(tape.high), low: num(tape.low), vwap: vw > 0 ? vw : null, minutes: stamp ? Number(stamp.slice(11, 13)) * 60 + Number(stamp.slice(14, 16)) : null };
        }
      }
    }
    if (anchor) {
      var wd = new Date(nowMs + 8 * 3600 * 1000).getUTCDay();
      anchor.forSession = today.date > anchor.date && wd !== 0 && wd !== 6 && today.minutes < 15 * 60 ? "本交易日" : "下一交易日";
    }
    return { anchor: anchor, live: live };
  }
  /* 奔跑仓：不再给固定止盈位，只守一条跟踪线（止损线与 MA10 取高；获利减过仓以后止损线已经抬到成本）。 */
  function applyRunner(plan, life, trail, dp) {
    var p = Object.assign({}, plan);
    var fx = function (v) {
      return Number(v).toFixed(dp);
    };
    var under = plan.px < trail.line;
    p.state = "RUNNER_TRAIL";
    p.stateLabel = under ? "奔跑仓 · 现价在跟踪线 " + fx(trail.line) + " 下方" : "奔跑仓 · 收盘守住 " + fx(trail.line) + " 就继续拿";
    p.badgeTone = under ? "warn" : "ok";
    p.trimLots = 0;
    p.trimRuleText = "减仓：已获利卖出 " + life.soldFractionPct + "%（" + thousands(life.soldProfitShares) + " / " + thousands(life.peakShares) + " 股），剩余 " + thousands(life.shares) + " 股是奔跑仓——不设固定止盈位，收盘跌破 " + fx(trail.line) + " 元（" + trail.basis + "）卖出全部。";
    p.actionHeadline = "奔跑仓：剩 " + thousands(life.shares) + " 股" + (life.costYuan ? "，成本 " + fx(life.costYuan) + " 元" : "") + "，现价 " + fx(plan.px) + " 元。底线：收盘跌破 " + fx(trail.line) + " 元全部卖出；" + (under ? "现价已经在线下，收盘收不回就执行。" : "没破就拿着，不猜顶。");
    return p;
  }
  /* ---------------- 次日 If-Then 剧本 ----------------
   * 输入是一份决策（decide 的结果）。每一行都是「如果 <带价位的条件> → 就 <带股数的动作>」，另有一条作废线。
   * 价位只来自 levels（已收盘日线）和 anchor（最近一个走完的交易日）；盘中行情只决定 hit。 */
  var SPIKE_LOW = 0.16;
  var SPIKE_HIGH = 0.545;
  var HOLD_BACK = 0.3;
  function halfShares(avail, code) {
    var minSell = /^68[89]/.test(String(code || "").replace(/\D/g, "").slice(-6)) ? 200 : 100;
    var half = Math.floor(avail / 2 / 100) * 100;
    return half >= minSell && avail - half > 0 ? half : 0;
  }
  /* 一条线在交易日的哪个时段看。条件文字是本模块自己写的，这里按同一套措辞归类（测试钉住每种剧本的归类）：
   * 提到「收盘」的在收盘前看；「开盘后 30 分钟 / 早盘 / 开盘在」的在开盘半小时看；其余盘中随时。 */
  var SLOTS = deepFreeze({
    OPEN30: { label: "开盘 30 分钟", bj: "09:30–10:00" },
    INTRADAY: { label: "盘中", bj: "09:30–15:00" },
    CLOSE: { label: "收盘前", bj: "14:50–15:00" },
  });
  function slotOf(when) {
    var w = String(when || "");
    if (/收盘/.test(w)) return "CLOSE";
    if (/开盘后 30 分钟|早盘|开盘在/.test(w)) return "OPEN30";
    return "INTRADAY";
  }
  var BUY_CONFIRM = "收盘是缩量阳线";
  // 冻结的研究价位只供内核与回放。展示端只能从最终裁决取得入场权限。
  function entryAllowed(d) {
    return !!(d && d.status === "OK" && d.zone === "DIP_BUY" && !d.buyLock && d.plan &&
      d.plan.state === "DIP_BUY" && d.plan.dipCheck && d.plan.dipCheck.market === "OK" && d.plan.dipCheck.confirmed);
  }
  var publicLevels = new WeakMap();
  function presentation(d) {
    if (!d || !d.plan || entryAllowed(d)) return d;
    var L = d.levels;
    if (L && !publicLevels.has(L)) {
      var clean = Object.assign({}, L);
      delete clean.buyLow;
      delete clean.buyHigh;
      publicLevels.set(L, deepFreeze(clean));
      publicLevels.set(clean, clean);
    }
    var p = d.plan;
    if (!p.entryAllowed && !("buyLow" in p) && !("addLots" in p) && (!L || publicLevels.get(L) === L)) return d;
    return deepFreeze(Object.assign({}, d, { plan: verdictPlan(p, false), levels: L ? publicLevels.get(L) : null }));
  }
  function verdictPlan(plan, allowed) {
    // 正向列举展示字段，防止后加的下单参数从内部方案进入界面。
    var p = { entryAllowed: allowed };
    "code name px ret1 ma5 ma20 ma50 atr14 hardStop t1TrimLow t1TrimHigh trimLow trimHigh reboundTrimLow reboundTrimHigh channelPosPct state stateLabel badgeTone trendKnown dipCheck hasHolding totalShares availShares costYuan trimLots trimStage trimRatioPct trimRuleText stopRuleText buyLock unverified".split(" ").forEach(function (k) {
      if (k in plan) p[k] = plan[k];
    });
    p.cadence = Object.assign({}, plan.cadence);
    if (allowed) {
      p.buyLow = plan.buyLow;
      p.buyHigh = plan.buyHigh;
      p.addLots = plan.addLots;
      p.addRuleText = plan.addRuleText;
      p.actionHeadline = plan.actionHeadline;
    } else {
      delete p.cadence.sizing;
      delete p.cadence.waitLow;
      delete p.cadence.waitHigh;
      p.addRuleText = plan.buyLock ? plan.buyLock.reason : (p.hasHolding ? "不加仓。" : "不开新仓。");
      p.actionHeadline = p.state === "DIP_BUY" ? "现价未核验，暂停入场。" : plan.actionHeadline;
      if (!p.hasHolding) p.trimRuleText = "";
    }
    return p;
  }
  function playbook(decision) {
    var d = presentation(decision) || {};
    var code = String(d.code || "");
    var dp = priceDecimals(code, d.name);
    var fx = function (v) {
      return Number(v).toFixed(dp);
    };
    if (d.status !== "OK" || !d.levels) return deepFreeze({ status: "UNVERIFIED", tag: "UNVERIFIED", title: "日线未就绪 · 剧本未核验", forSession: "", lines: [], invalidation: "", basis: [d.reason || "没有足够的已收盘日线。"], anchor: null });
    var L = d.levels;
    var life = d.lifecycle || lifecycle(null);
    var A = d.anchor || null;
    var live = d.live || null;
    var plan = d.plan || {};
    var holder = life.shares > 0;
    var avail = life.availableShares;
    var half = halfShares(avail, code);
    var sh = function (n) {
      return thousands(n) + " 股";
    };
    var lines = [];
    var basis = [];
    var add = function (kind, when, then, hit) {
      lines.push({ kind: kind, when: when, then: then, hit: hit === undefined ? null : hit, slot: slotOf(when) });
    };
    var day = A ? A.date.slice(5) : "";
    var tag;
    var title;
    var invalidation;
    var sellAllTxt = avail > 0 ? "卖出全部可卖的 " + sh(avail) : "今天买入的明天才能卖，明天开盘卖出";
    var dc = plan.dipCheck || null;
    var headwind = dc && dc.market === "HEADWIND" ? "大盘逆风（" + dc.marketDate.slice(5) + " 指数收 " + dc.marketClose + "，在 20 日均线 " + dc.marketMa20 + " 下方）" : "";
    if (dc && dc.market === "UNKNOWN") basis.push("大盘日线没取到：大盘是否逆风未核验。");
    basis.push("防守线 " + fx(L.stop) + (entryAllowed(d) ? "、买入区 " + fx(L.buyLow) + "~" + fx(L.buyHigh) : "") + (!holder || life.state === "RUNNER" ? "" : "、减仓位 " + fx(L.trim1Low)) + " 来自截至 " + L.lastClosedDate + " 的 " + L.bars + " 根已收盘日线（MA20 " + fx(L.ma20) + "，ATR14 " + fx(L.atr14) + "）。");
    if (A && A.board === "BROKEN") {
      var reclaim = A.vwap !== null ? A.vwap : Math.round(((A.h + A.l) / 2) * (dp === 3 ? 1000 : 100)) / (dp === 3 ? 1000 : 100);
      var rcName = A.vwap !== null ? "炸板日均价" : "炸板日振幅中点";
      basis.push(day + " 最高 " + fx(A.h) + " 触及涨停后收在 " + fx(A.c) + "（炸板）。分水岭取" + (A.vwap !== null ? "当日成交均价 " + fx(reclaim) + "（成交额 ÷ 成交量）" : "当日振幅中点 (" + fx(A.h) + " + " + fx(A.l) + ") ÷ 2 = " + fx(reclaim) + "（日线里没有成交均价）") + "：站不回这里，说明炸板当天追进去的人整体被套。");
      tag = "BROKEN";
      title = day + " 炸板 · 先看能不能收回 " + fx(reclaim);
      var lateEnough = live && live.minutes !== null && live.minutes >= 10 * 60;
      if (holder) {
        add("exit", "开盘后 30 分钟内站不回 " + fx(reclaim) + "（" + rcName + "）", "趁反弹" + sellAllTxt + "，不补仓。", lateEnough ? live.px < reclaim : null);
        add("hold", "收盘站回 " + fx(reclaim) + " 上方", "继续持有，止损仍是收盘跌破 " + fx(L.stop) + "。");
        add("exit", "任何一天收盘跌破 " + fx(L.stop), sellAllTxt + "。");
        invalidation = "收盘跌破 " + fx(L.stop) + "：这一轮结束，不找理由留。";
      } else {
        add("avoid", "价格站不回 " + fx(reclaim) + "（" + rcName + "）", "不买，也不挂买单。", lateEnough ? live.px < reclaim : null);
        add("avoid", "收盘站回 " + fx(reclaim) + " 上方", "只复核炸板风险，等待内核重新确认，仍不挂单。");
        invalidation = "收盘跌破炸板日最低价 " + fx(A.l) + "：本轮不再看这只票。";
      }
    } else if (A && A.board === "SEALED" && holder && A.band) {
      var P = A.c;
      var z1 = P * (1 + SPIKE_LOW * A.band);
      var z2 = P * (1 + SPIKE_HIGH * A.band);
      var ma5Ref = L.lastClosedDate === A.date ? L.ma5 : d.ma5WithAnchor;
      var holdLine = Math.max(P * (1 - HOLD_BACK * A.band), ma5Ref || 0);
      var runner = life.state === "RUNNER";
      tag = runner ? "RUNNER" : "SEALED";
      title = (runner ? "奔跑仓 · " : "持有 · ") + sh(life.shares) + " · " + day + " 涨停收盘 " + fx(P);
      basis.push(day + " 收在涨停价 " + fx(P) + "，涨跌幅限制 " + Math.round(A.band * 100) + "%。冲高区 = 收盘价上方 " + (SPIKE_LOW * A.band * 100).toFixed(1) + "% ~ " + (SPIKE_HIGH * A.band * 100).toFixed(1) + "%（涨停幅度的 16% ~ 54.5%）；守线 = 收盘价下方 " + (HOLD_BACK * A.band * 100).toFixed(0) + "%（涨停幅度的 30%）与 MA5" + (ma5Ref ? " " + fx(ma5Ref) : "") + " 取高。");
      var spiked = live && live.high !== null && live.vwap !== null ? live.high >= z1 - 1e-9 && live.px < live.vwap : null;
      add("sell", "早盘冲到 " + fx(z1) + "–" + fx(z2) + " 后跌破当日均价线", half > 0 ? "卖出" + (runner || life.state === "TRIMMED" ? "剩余的" : "") + "一半：" + sh(half) + "。" : "只有一手，不拆；按下面的守线处理。", spiked);
      add("hold", "收盘守住 " + fx(holdLine), "继续持有，不设止盈位。");
      var floor = d.trail ? d.trail.line : L.stop;
      add("sell", "收盘跌破 " + fx(holdLine), half > 0 ? "卖出" + (runner || life.state === "TRIMMED" ? "剩余的" : "") + "一半：" + sh(half) + "（当天冲高时已经卖过就不再卖）；其余守 " + fx(floor) + "。" : sellAllTxt + "。");
      invalidation = runner ? "收盘跌破 " + fx(floor) + "（" + (d.trail ? d.trail.basis : "止损线") + "；成本 " + fx(life.costYuan) + "）：清仓，这一轮结束。" : "收盘跌破 " + fx(L.stop) + "：" + sellAllTxt + "，这一轮结束。";
    } else if (holder && life.state === "RUNNER" && d.trail) {
      tag = "RUNNER";
      title = "奔跑仓 · " + sh(life.shares) + " · 跟踪线 " + fx(d.trail.line);
      basis.push("跟踪线 = 止损线 " + fx(L.stop) + " 与 MA10 " + (L.ma10 !== null ? fx(L.ma10) : "--") + " 取高（" + d.trail.basis + "）。");
      var ext = L.lastClose + 2 * L.atr14;
      add("hold", "收盘守住 " + fx(d.trail.line), "继续持有，不设止盈位。");
      add("sell", "盘中冲过 " + fx(ext) + "（昨收 + 2 倍 ATR）后跌破当日均价线", half > 0 ? "卖出剩余的一半：" + sh(half) + "。" : "只有一手，不拆。", live && live.high !== null && live.vwap !== null ? live.high >= ext && live.px < live.vwap : null);
      add("exit", "收盘跌破 " + fx(d.trail.line), "卖出剩余全部 " + sh(avail) + "。");
      invalidation = "收盘跌破 " + fx(d.trail.line) + "：清仓，这一轮结束。";
    } else if (holder) {
      tag = life.state;
      title = LIFECYCLE.labels[life.state].split(" · ")[0] + " " + sh(life.shares) + (life.costYuan ? " · 成本 " + fx(life.costYuan) : "");
      if (plan.state === "STOP_BREACH" && d.px !== null && d.px < L.stop && live) {
        /* 盘中：现价在线下，还要等今天的收盘来确认 */
        add("exit", "今天收盘仍在 " + fx(L.stop) + " 下方", sellAllTxt + "，不等反弹。", null);
        add("hold", "今天收盘收回 " + fx(L.stop) + " 上方", "继续持有，止损不变。");
      } else if (plan.state === "STOP_BREACH" && d.px !== null && d.px < L.stop && A && A.c < L.stop) {
        /* 不在盘中，而且最近一个收盘已经在线下：跌破已确认，说的是下一次开盘怎么做 */
        add("exit", "开盘后 30 分钟内（" + day + " 已收在 " + fx(A.c) + "，低于止损线 " + fx(L.stop) + "）", sellAllTxt + "，不等反弹。", true);
      } else {
        add("exit", "收盘跌破 " + fx(L.stop), sellAllTxt + "（只看收盘，盘中刺破不动）。");
        if (half > 0) add("sell", "涨到 " + fx(L.trim1Low) + "~" + fx(L.trim1High), "卖出一半：" + sh(half) + "；剩下的止损抬到成本" + (life.costYuan ? " " + fx(life.costYuan) : "") + "。", live && live.high !== null ? live.high >= L.trim1Low : null);
        else add("hold", "涨过 " + fx(L.trim1Low), "只有一手，不拆；之后收盘跌破 MA10" + (L.ma10 !== null ? " " + fx(L.ma10) : "") + " 再卖。");
        if (entryAllowed(d) && plan.addLots > 0)
          add("buy", "回落到 " + fx(L.buyLow) + "~" + fx(L.buyHigh) + " 且" + BUY_CONFIRM, "可以加仓，最多 " + sh(plan.addLots) + "。");
        else if (d.buyLock) add("avoid", d.buyLock.short, "当日不加仓。");
      }
      invalidation = "收盘跌破 " + fx(L.stop) + "：这一轮结束。";
    } else {
      tag = "WATCH";
      if (!entryAllowed(d)) {
        title = "观察 · " + (d.zoneLabel || plan.stateLabel);
        if (A && A.board === "SEALED") add("avoid", "开盘在 " + fx(A.c) + " 上方", "不追高，不挂买单。");
        add("avoid", "当前裁决", (d.buyLock ? d.buyLock.reason : headwind || d.zoneLabel || plan.stateLabel) + "，不开新仓。");
        invalidation = "收盘跌破 " + fx(L.stop) + "，本轮观察结束。";
      } else {
        title = "买入区 " + fx(L.buyLow) + "–" + fx(L.buyHigh);
        add("buy", "价格在 " + fx(L.buyLow) + "~" + fx(L.buyHigh) + " 且" + BUY_CONFIRM, (plan.addLots > 0 ? "分两笔买入，合计不超过 " + sh(plan.addLots) : "额度不足，暂不下单") + "，收盘跌破 " + fx(L.stop) + " 卖出。", live && live.px !== null ? live.px >= L.buyLow && live.px <= L.buyHigh : null);
        add("avoid", "价格高于 " + fx(L.buyHigh), "不追。");
        invalidation = "收盘跌破 " + fx(L.stop) + "，本轮不再考虑。";
      }
    }
    return deepFreeze({ status: "OK", tag: tag, title: title, forSession: A ? A.forSession : "下一交易日", lines: lines, invalidation: invalidation, basis: basis, anchor: A ? { date: A.date, source: A.source, board: A.board, close: A.c, high: A.h, low: A.l, vwap: A.vwap, limitUp: A.limitUp, band: A.band } : null });
  }
  /* ---------------- 发微信的长辈叮嘱 ----------------
   * 四行：还剩多少股（今天能不能卖）/ 涨了怎么办 / 跌了怎么办 / 消息。
   * 价位只从剧本和决策里取，这里不算任何价位；缩写一律换成中文说法。 */
  var PLAIN_ZH = [
    [/MA\s?5(?!\d)/g, "五日均线"],
    [/MA\s?10(?!\d)/g, "十日均线"],
    [/MA\s?20(?!\d)/g, "二十日均线"],
    [/MA\s?50(?!\d)/g, "五十日均线"],
    [/MA\s?60(?!\d)/g, "六十日均线"],
    [/ATR/g, "日均波幅"],
    [/VWAP/g, "当日均价"],
    [/T\+1/g, "当天买的第二天才能卖"],
    [/ETF/g, "指数基金"],
    [/K\s?线/g, "走势图"],
    [/费城半导体\s?SOX|费城半导体/g, "美国芯片指数"],
    [/SK\s?海力士/g, "韩国海力士"],
    [/韩国\s?KOSPI/g, "韩国股市"],
    [/\s?NDX/g, ""],
    [/VIX(\s?恐慌指数)?/g, "美股恐慌指数"],
  ];
  var NOTE_FLASH_WINDOW_MS = 96 * 3600 * 1000;
  function plainZh(text) {
    var out = String(text === null || text === undefined ? "" : text);
    PLAIN_ZH.forEach(function (pair) {
      out = out.replace(pair[0], pair[1]);
    });
    return out;
  }
  function hasLatin(text) {
    return /[A-Za-z]/.test(text);
  }
  function noteFlashLine(catalysts, nowMs) {
    var tail = "拿不准就先别动，给我打个电话。";
    if (!Array.isArray(catalysts)) return "消息：今天的消息没有取到（未核验），不要因为听到的传闻去买卖。" + tail;
    var recent = catalysts
      .filter(function (it) {
        if (!it || typeof it.title !== "string" || !it.title || typeof it.time !== "string") return false;
        var ms = noticeMs(it.time);
        return ms !== null && ms <= nowMs && nowMs - ms <= NOTE_FLASH_WINDOW_MS;
      })
      .sort(function (a, b) {
        return a.time < b.time ? 1 : a.time > b.time ? -1 : 0;
      });
    if (!recent.length) return "消息：这几天没有查到和它有关的新消息。" + tail;
    var pick = null;
    for (var i = 0; i < recent.length && !pick; i++) {
      var t = plainZh(recent[i].title);
      if (!hasLatin(t)) pick = { title: t, time: recent[i].time };
    }
    if (!pick) return "消息：这几天有 " + recent.length + " 条和它有关的消息，都是行业点评，没有需要您操作的。" + tail;
    var when = Number(pick.time.slice(5, 7)) + "月" + Number(pick.time.slice(8, 10)) + "日 " + pick.time.slice(11, 16);
    return "消息：" + when + "《" + pick.title + "》" + (recent.length > 1 ? "（这几天共 " + recent.length + " 条）" : "") + "。" + tail;
  }
  function elderNote(input) {
    input = input || {};
    var d = input.decision || {};
    var pb = input.playbook || playbook(d);
    var life = d.lifecycle || lifecycle(input.holding || null);
    var name = String(d.name || input.name || d.code || "");
    var nowMs = Number(input.nowMs) || Date.now();
    var done = function (status, lines) {
      return deepFreeze({ status: status, code: String(d.code || ""), name: name, lines: lines, text: lines.join("\n") });
    };
    if (!(life.shares > 0)) return done("EMPTY", []);
    var sh = function (n) {
      return thousands(n) + " 股";
    };
    var avail = life.availableShares;
    var locked = life.shares - avail;
    var l1 =
      "【" + name + "】现在还有 " + sh(life.shares) + "，" +
      (avail >= life.shares
        ? "今天全部都可以卖。"
        : avail <= 0
          ? "都是今天刚买的，今天不能卖，明天才能卖。"
          : "其中 " + sh(locked) + " 是今天刚买的，明天才能卖；今天能卖的是 " + sh(avail) + "。");
    var l4 = noteFlashLine(input.catalysts, nowMs);
    if (pb.status !== "OK" || d.status !== "OK" || !d.levels) {
      return done("UNVERIFIED", [l1, "明天先看：今晚的价位没有算出来（日线未核验），先不要挂单。", "底线：同样先不动，等我核对好价位再告诉您。", l4]);
    }
    var dp = priceDecimals(d.code, d.name);
    var floor = d.trail && life.state === "RUNNER" ? d.trail.line : d.levels.stop;
    var floorTxt = Number(floor).toFixed(dp);
    var up =
      pb.lines.filter(function (x) {
        return x.kind === "sell";
      })[0] ||
      pb.lines.filter(function (x) {
        return x.when.indexOf(floorTxt) < 0;
      })[0] ||
      null;
    var strip = function (t) {
      return plainZh(t).replace(/[。；\s]+$/, "");
    };
    var l2 = up ? "明天先看：如果" + strip(up.when) + "，就" + strip(up.then) + "。" : "明天先看：不用操作，继续拿着。";
    var l3 = "底线：如果哪天收盘价跌破 " + floorTxt + " 元，就" + (avail > 0 ? "把能卖的 " + sh(avail) + "全部卖掉" : "在第二天开盘全部卖掉") + "，不等反弹；盘中碰一下不算，只看收盘。";
    return done("OK", [l1, l2, l3, l4]);
  }
  /* ---------------- 行业 ETF 缩量收敛雷达 ----------------
   * 四项条件（全部来自已收盘日线）：
   *   crowd     成交占比（ETF 成交量 ÷ 沪深两市成交量）在此前 60 个交易日里的分位 < 45%
   *   compress  布林带宽（4σ ÷ MA20）在此前 120 个交易日里的分位 ≤ 25%
   *   nearMa20  收盘价距 MA20 不超过 ±3.5%
   *   rs5       相对沪深300 的 5 日强弱比前一天回升 ≥ 2 个点，且前一天为负
   * 四项齐 = SQUEEZE，三项 = SETUP。收敛只说明要变盘，不说明方向：方向交给信号日的布林上下轨两条触发线。 */
  var SQ = { MIN_BARS: 140, CROWD_MAX: 45, CROWD_WIN: 60, COMPRESS_MAX: 25, COMPRESS_WIN: 120, NEAR_MA20: 3.5, RS_TURN: 2, FWD: 10, CLUSTER_GAP: 5 };
  function squeezeSeries(bars, benchBars, marketBars) {
    var rows = tidyBars(bars).filter(function (b) {
      return Number(b.v) > 0;
    });
    var bench = null;
    if (Array.isArray(benchBars) && benchBars.length) {
      bench = {};
      benchBars.forEach(function (b) {
        if (b && isDate(b.d) && Number(b.c) > 0) bench[b.d] = Number(b.c);
      });
    }
    var mkt = null;
    if (Array.isArray(marketBars) && marketBars.length && marketBars.every(function (m) { return Array.isArray(m) && m.length; })) {
      var maps = marketBars.map(function (m) {
        var o = {};
        m.forEach(function (b) {
          if (b && isDate(b.d) && Number(b.v) > 0) o[b.d] = Number(b.v);
        });
        return o;
      });
      mkt = {};
      Object.keys(maps[0]).forEach(function (d) {
        var sum = 0;
        for (var i = 0; i < maps.length; i++) {
          if (!(maps[i][d] > 0)) return;
          sum += maps[i][d];
        }
        mkt[d] = sum;
      });
    }
    var pctRank = function (xs, v) {
      var k = 0;
      for (var i = 0; i < xs.length; i++) if (xs[i] <= v) k++;
      return (k / xs.length) * 100;
    };
    var out = rows.map(function (b) {
      return { d: b.d, c: Number(b.c), h: Number(b.h), l: Number(b.l), share: mkt && mkt[b.d] > 0 ? Number(b.v) / mkt[b.d] : null, ma20: null, sd: null, bw: null, bwPct: null, crowd: null, rs5: null, turn: null };
    });
    for (var i = 0; i < out.length; i++) {
      var r = out[i];
      if (i >= 19) {
        var sum = 0;
        for (var j = i - 19; j <= i; j++) sum += out[j].c;
        r.ma20 = sum / 20;
        var q = 0;
        for (var j2 = i - 19; j2 <= i; j2++) q += (out[j2].c - r.ma20) * (out[j2].c - r.ma20);
        r.sd = Math.sqrt(q / 20);
        r.bw = (4 * r.sd) / r.ma20;
      }
      if (i >= SQ.CROWD_WIN && r.share !== null) {
        var xs = [];
        for (var a = i - SQ.CROWD_WIN; a < i; a++) if (out[a].share !== null) xs.push(out[a].share);
        if (xs.length >= 40) r.crowd = pctRank(xs, r.share);
      }
      if (i >= 5 && bench && bench[r.d] > 0 && bench[out[i - 5].d] > 0) r.rs5 = (r.c / out[i - 5].c - 1) * 100 - (bench[r.d] / bench[out[i - 5].d] - 1) * 100;
      if (i >= 1 && r.rs5 !== null && out[i - 1].rs5 !== null) r.turn = r.rs5 - out[i - 1].rs5;
      if (r.bw !== null && i >= SQ.COMPRESS_WIN + 19) {
        var ys = [];
        for (var b2 = i - SQ.COMPRESS_WIN; b2 < i; b2++) if (out[b2].bw !== null) ys.push(out[b2].bw);
        if (ys.length >= 100) r.bwPct = pctRank(ys, r.bw);
      }
    }
    return out;
  }
  function squeezeFlags(r, prev) {
    var dMa = r.ma20 ? (r.c / r.ma20 - 1) * 100 : null;
    return {
      crowd: r.crowd === null ? null : r.crowd < SQ.CROWD_MAX,
      compress: r.bwPct === null ? null : r.bwPct <= SQ.COMPRESS_MAX,
      nearMa20: dMa === null ? null : Math.abs(dMa) <= SQ.NEAR_MA20,
      rs5: r.turn === null || !prev || prev.rs5 === null ? null : r.turn >= SQ.RS_TURN && prev.rs5 < 0,
      dMa: dMa,
    };
  }
  function squeeze(input) {
    input = input || {};
    var code = String(input.code || "");
    var name = String(input.name || code);
    var dp = priceDecimals(code, name);
    var fx = function (v) {
      return Number(v).toFixed(dp);
    };
    var rows = squeezeSeries(input.bars, input.benchBars, input.marketBars);
    var res = { state: "UNVERIFIED", label: "", detail: "", tone: "muted", code: code, name: name, asOf: rows.length ? rows[rows.length - 1].d : "", met: 0, checks: [], boxTop: null, boxBottom: null, ma20: null, close: null, script: null, evidence: [] };
    var out = function (o) {
      return deepFreeze(Object.assign(res, o));
    };
    if (rows.length < SQ.MIN_BARS) return out({ detail: "收敛雷达未核验：已收盘日线只有 " + rows.length + " 根，不足 " + SQ.MIN_BARS + " 根（要算 120 日带宽分位）。" });
    var r = rows[rows.length - 1];
    var f = squeezeFlags(r, rows[rows.length - 2]);
    var src = "已收盘日线";
    var sg = function (v, d) {
      return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d === undefined ? 1 : d);
    };
    var checks = [
      { key: "crowd", name: "拥挤度", ok: f.crowd, value: r.crowd === null ? null : Math.round(r.crowd * 10) / 10, text: r.crowd === null ? "成交占比分位未核验（没有取到沪深两市成交量）" : "成交占比在此前 60 个交易日里的分位 " + Math.round(r.crowd) + "%（要求 < 45%）" },
      { key: "compress", name: "波动收敛", ok: f.compress, value: r.bwPct === null ? null : Math.round(r.bwPct * 10) / 10, text: r.bwPct === null ? "带宽分位未核验" : "布林带宽 " + (r.bw * 100).toFixed(1) + "%，在此前 120 个交易日里的分位 " + Math.round(r.bwPct) + "%（要求 ≤ 25%）" },
      { key: "nearMa20", name: "贴近 MA20", ok: f.nearMa20, value: f.dMa === null ? null : Math.round(f.dMa * 10) / 10, text: "收盘 " + fx(r.c) + " 距 MA20 " + fx(r.ma20) + " " + sg(f.dMa) + "%（要求 ±3.5% 以内）" },
      { key: "rs5", name: "相对强弱拐头", ok: f.rs5, value: r.rs5 === null ? null : Math.round(r.rs5 * 10) / 10, prev: rows[rows.length - 2].rs5 === null ? null : Math.round(rows[rows.length - 2].rs5 * 10) / 10, text: f.rs5 === null ? "相对沪深300 的强弱未核验（没有取到沪深300 日线）" : "相对沪深300 的 5 日强弱 " + sg(rows[rows.length - 2].rs5) + " → " + sg(r.rs5) + "（要求比前一天回升 ≥ 2 个点且前一天为负）" },
    ];
    var nulls = checks.filter(function (c) { return c.ok === null; }).length;
    var met = checks.filter(function (c) { return c.ok === true; }).length;
    var evidence = checks.filter(function (c) { return c.ok !== null; }).map(function (c) { return ev(src, c.text, r.d); });
    if (nulls >= 2) return out({ checks: checks, met: met, evidence: evidence, ma20: r.ma20, close: r.c, detail: "收敛雷达未核验：四项里有 " + nulls + " 项取不到数据。" });
    var m = dp === 3 ? 1000 : 100;
    var top = Math.round((r.ma20 + 2 * r.sd) * m) / m;
    var bottom = Math.round((r.ma20 - 2 * r.sd) * m) / m;
    var mid = Math.round(r.ma20 * m) / m;
    var state = met === 4 ? "SQUEEZE" : met === 3 ? "SETUP" : "NONE";
    var missing = checks.filter(function (c) { return c.ok !== true; });
    var script = state === "NONE" ? null : {
      lines: [
        { kind: "buy", when: "收盘站上 " + fx(top) + "（信号日布林上轨）", then: "向上变盘成立：下一交易日买第一笔，买入后收盘跌破 MA20 " + fx(mid) + " 卖出。" },
        { kind: "avoid", when: "收盘跌破 " + fx(bottom) + "（信号日布林下轨）", then: "向下变盘：不买；之后只有收盘重新站上 " + fx(top) + " 才再看。" },
        { kind: "hold", when: "收盘还在 " + fx(bottom) + "–" + fx(top) + " 之间", then: "不动，不提前猜方向。" },
      ],
      invalidation: "收盘跌破 " + fx(bottom) + "：这次收敛按向下变盘处理。",
    };
    return out({
      state: state,
      tone: state === "SQUEEZE" ? "seal" : state === "SETUP" ? "warn" : "muted",
      label: state === "SQUEEZE" ? "缩量收敛 · 四项齐" : state === "SETUP" ? "接近收敛 · 差「" + missing[0].name + "」" : "",
      detail: state === "SQUEEZE" ? "拥挤度低、波动收敛、贴着 MA20、相对强弱拐头，四项同时成立。收敛只说明要变盘，不说明方向：看 " + fx(bottom) + " 和 " + fx(top) + " 哪一条先被收盘价突破。" : state === "SETUP" ? "四项成立三项，还差「" + missing[0].name + "」：" + missing[0].text + "。方向同样要等 " + fx(bottom) + " / " + fx(top) + " 被收盘价突破。" : "四项里成立 " + met + " 项，不是收敛形态。",
      checks: checks,
      met: met,
      boxTop: top,
      boxBottom: bottom,
      ma20: mid,
      close: r.c,
      script: script,
      evidence: evidence,
    });
  }
  /* 历史上每一次四项齐之后发生了什么：先破哪条线、之后 10 个交易日的最大涨跌。成败都记。 */
  function squeezeTrack(input) {
    input = input || {};
    var dp = priceDecimals(String(input.code || ""), String(input.name || ""));
    var m = dp === 3 ? 1000 : 100;
    var rows = squeezeSeries(input.bars, input.benchBars, input.marketBars);
    var events = [];
    var lastIdx = -99;
    for (var i = SQ.MIN_BARS - 1; i < rows.length; i++) {
      var f = squeezeFlags(rows[i], rows[i - 1]);
      if (!(f.crowd === true && f.compress === true && f.nearMa20 === true && f.rs5 === true)) continue;
      if (i - lastIdx <= SQ.CLUSTER_GAP) {
        lastIdx = i;
        continue;
      }
      lastIdx = i;
      var r = rows[i];
      var top = Math.round((r.ma20 + 2 * r.sd) * m) / m;
      var bottom = Math.round((r.ma20 - 2 * r.sd) * m) / m;
      var first = "NONE";
      var firstDate = null;
      var later = null;
      var hi = null;
      var lo = null;
      var seen = 0;
      for (var j = i + 1; j < rows.length && j <= i + SQ.FWD; j++) {
        seen++;
        hi = hi === null ? rows[j].h : Math.max(hi, rows[j].h);
        lo = lo === null ? rows[j].l : Math.min(lo, rows[j].l);
        var dir = rows[j].c > top ? "UP" : rows[j].c < bottom ? "DOWN" : null;
        if (dir && first === "NONE") {
          first = dir;
          firstDate = rows[j].d;
        } else if (dir && dir !== first && !later) later = dir;
      }
      events.push({ date: r.d, close: r.c, top: top, bottom: bottom, first: first, firstDate: firstDate, later: later, sessionsSeen: seen, fwdMaxPct: hi === null ? null : Math.round((hi / r.c - 1) * 1000) / 10, fwdMinPct: lo === null ? null : Math.round((lo / r.c - 1) * 1000) / 10 });
    }
    var up = events.filter(function (e) { return e.first === "UP"; }).length;
    var down = events.filter(function (e) { return e.first === "DOWN"; }).length;
    var flipped = events.filter(function (e) { return e.first === "DOWN" && e.later === "UP"; }).length;
    var span = rows.length;
    var summary = !events.length
      ? "近 " + span + " 个交易日里四项齐的情况是 0 次，没有历史可比。"
      : "近 " + span + " 个交易日四项齐共 " + events.length + " 次：先向上突破 " + up + " 次，先向下跌破 " + down + " 次" + (flipped ? "（其中 " + flipped + " 次随后在 10 个交易日内翻上上轨）" : "") + "。样本只有 " + events.length + " 次，不能当胜率用。";
    return deepFreeze({ sample: events.length, events: events, summary: summary, span: span });
  }
  /* ---------------- 隔夜跨市场传导（美股半导体 + 韩国芯片 → A 股芯片 / 存储竞价） ----------------
   * 每条腿都必须带行情时间；没有时间或超过 4 天的一律不用。 */
  var LEAD = { MAX_AGE_H: 96, TH: 1.0, GAP_DOWN: 0.015, GAP_UP: 0.02 };
  var LEAD_LEGS = [
    { key: "SOX", name: "费城半导体 SOX", side: "US", w: 0.4 },
    { key: "SKHYNIX", name: "SK 海力士", side: "KR", w: 0.25 },
    { key: "SAMSUNG", name: "三星电子", side: "KR", w: 0.15 },
    { key: "KOSPI", name: "韩国 KOSPI", side: "KR", w: 0.2 },
  ];
  /* 不进加权分的两条辅助线：纳指 100（科技 / 算力情绪）和 VIX（恐慌斜率）。它们只用来判「科技重挫」这一档。 */
  var LEAD_AUX = [
    { key: "NDX", name: "纳斯达克 100", side: "US" },
    { key: "VIX", name: "VIX 恐慌指数", side: "VOL" },
  ];
  /* 隔夜科技重挫（高危共振）：四个条件任何一个成立就触发。每个条件只认带行情时间、没过期的那条线。 */
  var SEVERE = { SOX: -2.5, NDX: -2.0, SCORE: -3.0, VIX_LEVEL: 24, VIX_JUMP: 15 };
  var SEVERE_TIER = "SEVERE_TECH_HEADWIND";
  function bjShort(ms) {
    var d = new Date(ms + 8 * 3600 * 1000).toISOString();
    return d.slice(5, 10) + " " + d.slice(11, 16);
  }
  /* ---------- 科技 / 半导体 / 算力 / 信创 / 消费电子关联识别 ----------
   * 三层证据，命中哪一层照实写：① 名单（名字里看不出来、但主营确实是这条链的）；② 名字或行业标签里的关键词；
   * ③ 科创板（688 / 689）。创业板不按板块一刀切：里面有电池、医药、券商，只认前两层。认不出来就是「未识别」，不硬凑。 */
  var TECH_RX = /半导体|芯片|集成电路|存储|算力|信创|软件|数码|电子|光模块|光通信|服务器|计算机|通信设备|人工智能|云计算|数据中心|封测|晶圆|光刻|元器件|元件|印制电路|互联网|科创|AI/;
  var TECH_MAP = {
    "000034": "IT 分销与算力 / 信创", "688008": "内存接口芯片", "688981": "晶圆代工", "688041": "国产 CPU", "688256": "AI 芯片", "688012": "半导体设备", "688111": "信创办公软件",
    "002371": "半导体设备", "603986": "存储芯片", "002049": "芯片设计", "600584": "芯片封测", "603501": "图像传感器芯片", "300782": "射频芯片", "600745": "半导体与消费电子", "300474": "国产 GPU",
    "000977": "AI 服务器", "603019": "服务器与算力", "601138": "AI 服务器代工", "000938": "算力与网络设备", "000063": "通信设备", "300308": "光模块", "300502": "光模块",
    "002230": "人工智能", "002415": "安防与智能硬件", "002475": "消费电子", "002241": "消费电子",
  };
  function techExposure(stock) {
    stock = stock || {};
    var code = String(stock.code || "").replace(/^(sh|sz|bj)/i, "");
    var name = String(stock.name || "");
    var none = { exposed: false, level: null, why: "" };
    if (!/^\d{6}$/.test(code)) return none;
    if (instrumentKind(String(stock.code || ""), name) === "INDEX") return none;
    if (TECH_MAP[code]) return { exposed: true, level: "map", why: TECH_MAP[code] };
    var text = [name, stock.sector, stock.industry, stock.sw_industry].filter(function (x) { return typeof x === "string" && x; }).join(" ");
    var m = TECH_RX.exec(text);
    if (m) return { exposed: true, level: "keyword", why: (m[0] === "科创" ? "科创板方向" : m[0]) + "关联" };
    if (/^68[89]/.test(code)) return { exposed: true, level: "board", why: "科创板高弹性成长股" };
    return none;
  }
  function overnightLead(input) {
    input = input || {};
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var items = Array.isArray(input.items) ? input.items : null;
    var byKey = {};
    (items || []).forEach(function (it) {
      if (it && it.key) byKey[it.key] = it;
    });
    var pc = function (v) {
      return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "%";
    };
    var readLeg = function (L) {
      var it = byKey[L.key];
      var leg = { key: L.key, name: L.name, side: L.side, weight: L.w || 0, chgPct: null, price: null, asOf: null, ageHours: null, used: false, note: "" };
      if (!it) return Object.assign(leg, { note: "未取到" });
      var chg = num(it.chgPct);
      var ms = typeof it.asOf === "string" ? Date.parse(it.asOf) : NaN;
      if (chg === null) return Object.assign(leg, { note: "没有涨跌幅，未核验" });
      leg.chgPct = chg;
      leg.price = num(it.price);
      if (!isFinite(ms)) return Object.assign(leg, { note: "没有行情时间，未核验" });
      leg.asOf = bjShort(ms);
      leg.ageHours = Math.round(((nowMs - ms) / 3600000) * 10) / 10;
      if (leg.ageHours > LEAD.MAX_AGE_H || leg.ageHours < -1) return Object.assign(leg, { note: "已过期（" + Math.round(leg.ageHours) + " 小时前）" });
      leg.used = true;
      return leg;
    };
    var legs = LEAD_LEGS.map(readLeg);
    var aux = LEAD_AUX.map(readLeg);
    var used = legs.filter(function (l) { return l.used; });
    var sox = used.filter(function (l) { return l.side === "US"; });
    var kr = used.filter(function (l) { return l.side === "KR"; });
    var ndx = aux[0].used ? aux[0] : null;
    var vix = aux[1].used ? aux[1] : null;
    var res = { status: "UNVERIFIED", bias: null, score: null, label: "隔夜传导未核验", detail: "", tone: "muted", legs: legs, aux: aux, script: [], targets: ["588200", "512480"], tier: null, severe: null, exposure: [] };
    var out = function (o) {
      return deepFreeze(Object.assign(res, o));
    };
    var wsum = function (ls) {
      var w = 0;
      var s = 0;
      ls.forEach(function (l) {
        w += l.weight;
        s += l.weight * l.chgPct;
      });
      return w ? s / w : null;
    };
    var enough = !!sox.length || kr.length >= 2;
    var score = enough ? Math.round(wsum(used) * 100) / 100 : null;
    /* —— 科技重挫这一档：四个条件各看各的线；点名驱动时写到两位小数（−4.69% 和 −4.7% 读起来不是一回事） —— */
    var trig = [];
    var soxLeg = sox[0] || null;
    if (soxLeg && soxLeg.chgPct <= SEVERE.SOX) trig.push({ key: "SOX", text: "费城半导体 " + pc2(soxLeg.chgPct) });
    if (ndx && ndx.chgPct <= SEVERE.NDX) trig.push({ key: "NDX", text: "纳指 100 " + pc2(ndx.chgPct) });
    if (score !== null && score <= SEVERE.SCORE) trig.push({ key: "SCORE", text: "芯片链加权 " + pc2(score) });
    if (vix && vix.price !== null && vix.price >= SEVERE.VIX_LEVEL && vix.chgPct >= SEVERE.VIX_JUMP) trig.push({ key: "VIX", text: "VIX " + vix.price.toFixed(1) + "（单日 " + pc2(vix.chgPct) + "）" });
    var severe = null;
    if (trig.length) {
      var has = function (k) {
        return trig.some(function (t) { return t.key === k; });
      };
      /* 点名的驱动：触发的线 + 同方向的韩国芯片线（跌超 2% 的才点名），VIX 只在自己触发时写 */
      var drv = [];
      if (soxLeg && soxLeg.chgPct < 0) drv.push("费城半导体 " + pc2(soxLeg.chgPct));
      if (ndx && ndx.chgPct < 0) drv.push("纳指 100 " + pc2(ndx.chgPct));
      kr.forEach(function (l) {
        if (l.chgPct <= -2) drv.push(l.name + " " + pc2(l.chgPct));
      });
      if (has("VIX")) drv.push("VIX " + vix.price.toFixed(1) + "（单日 " + pc2(vix.chgPct) + "）");
      if (!drv.length) drv = trig.map(function (t) { return t.text; });
      var chipHit = has("SOX") || has("SCORE");
      var krHit = kr.some(function (l) { return l.chgPct <= -2; });
      var cause = (chipHit ? (krHit ? "美韩芯片" : "美股芯片") : "") + (has("NDX") ? (chipHit ? "与纳指" : "纳指") : "") + (chipHit || has("NDX") ? "重挫" : "") + (has("VIX") ? (chipHit || has("NDX") ? " + " : "") + "VIX 飙升" : "");
      /* 持仓与观察名单里的科技 / 算力关联标的 */
      var seen = {};
      var exposure = [];
      (Array.isArray(input.positions) ? input.positions : []).forEach(function (p) {
        if (!p || !p.code || seen[p.code]) return;
        var x = techExposure(p);
        if (!x.exposed) return;
        seen[p.code] = true;
        exposure.push({ code: String(p.code), name: String(p.name || p.code), held: !!p.held, level: x.level, why: x.why });
      });
      var heldNames = exposure.filter(function (e) { return e.held; }).map(function (e) { return "【" + e.name + "】"; });
      var watchNames = exposure.filter(function (e) { return !e.held; }).map(function (e) { return "【" + e.name + "】"; });
      var discipline = ["早盘低开严禁盲目补仓：先等 30 分钟，看它自己能不能收回昨收。", "科技 / 算力股的反弹不追：隔夜利空没消化完之前，冲高是给减仓的，不是给买的。", "冲高滞涨（拉不动、放量回落）优先防守，先减弱的那只。", "收盘跌破各自的底线，按认错线执行，不找理由。"];
      var who = heldNames.length
        ? "持仓" + heldNames.join("") + "早盘严禁低开盲补，冲高滞涨优先防守，收盘破底线严守止损。"
        : watchNames.length
          ? "持仓里没有识别出科技 / 算力关联标的；观察名单里的" + watchNames.join("") + "今天不追、不抄底。"
          : Array.isArray(input.positions)
            ? "持仓和观察名单里没有识别出科技 / 算力关联标的；今天不新开这个方向的仓。"
            : "今天不新开科技 / 算力方向的仓；已有的按各自底线执行。";
      severe = {
        tier: SEVERE_TIER,
        title: "隔夜科技重挫 · 高危共振预警",
        triggers: trig,
        drivers: drv,
        driversText: drv.join("、"),
        cause: cause,
        summary: "隔夜" + cause + " → 今日 A 股科技 / 算力板块高危承压。" + who,
        discipline: discipline,
        heldCount: heldNames.length,
        watchCount: watchNames.length,
      };
      res.exposure = exposure;
    }
    if (!enough && !severe) {
      return out({ detail: items === null ? "隔夜外盘未取到，不给方向。" : "外盘数据不够用（" + legs.map(function (l) { return l.name + "：" + (l.used ? "可用" : l.note); }).join("；") + "），不给方向，未核验。" });
    }
    var us = wsum(sox);
    var korea = wsum(kr);
    var status = sox.length && kr.length >= 2 ? "OK" : "PARTIAL";
    var auxUsed = aux.filter(function (l) { return l.used; });
    var legTxt = used.concat(auxUsed).map(function (l) { return l.name + " " + (l.key === "VIX" && l.price !== null ? l.price.toFixed(1) + "，单日 " : "") + pc(l.chgPct) + "（" + l.asOf + "）"; }).join("、");
    var missTxt = "";
    if (status === "PARTIAL") missTxt = (!sox.length ? "美股半导体未取到；" : "") + (kr.length < 2 ? "韩国芯片" + legs.filter(function (l) { return l.side === "KR" && !l.used; }).map(function (l) { return l.name; }).join("、") + "未取到；" : "");
    var bias;
    var label;
    var tail;
    var tone = "muted";
    if (severe) {
      bias = "HEADWIND";
      tone = "broken";
      label = severe.title;
      tail = severe.summary;
    } else if (us !== null && korea !== null && us * korea < 0 && Math.abs(us) >= LEAD.TH && Math.abs(korea) >= LEAD.TH) {
      bias = "MIXED";
      label = "隔夜方向相反 · 美股 " + pc(us) + " / 韩国 " + pc(korea);
      tail = "美股半导体 " + pc(us) + "，韩国芯片 " + pc(korea) + "，两边方向相反：不因外盘改任何单子，开盘 30 分钟后看 A 股自己的方向。";
    } else if (score >= LEAD.TH) {
      bias = "TAILWIND";
      tone = "seal";
      label = "隔夜偏强 · 加权 " + pc(score);
      tail = "加权 " + pc(score) + "：A 股芯片 / 存储竞价偏强。高开不追，等回踩。";
    } else if (score <= -LEAD.TH) {
      bias = "HEADWIND";
      tone = "broken";
      label = "隔夜偏弱 · 加权 " + pc(score);
      tail = "加权 " + pc(score) + "：A 股芯片 / 存储竞价偏弱。低开收不回就不买。";
    } else {
      bias = "FLAT";
      label = "隔夜没有方向 · 加权 " + pc(score);
      tail = "加权 " + pc(score) + "，在 ±1% 以内：不因外盘改任何单子。";
    }
    var script = [];
    var quotes = input.etfQuotes || {};
    var names = { "588200": "科创芯片ETF", "512480": "半导体ETF" };
    if (bias === "HEADWIND" || bias === "TAILWIND") {
      res.targets.forEach(function (code) {
        var p = num(quotes[code] && quotes[code].prevClose);
        var nm = code + " " + (names[code] || "");
        if (bias === "HEADWIND") {
          if (p > 0) {
            script.push({ kind: "avoid", code: code, when: nm + " 竞价低开到 " + (p * (1 - LEAD.GAP_DOWN)).toFixed(3) + " 以下（昨收 " + p.toFixed(3) + " 的 −1.5%），且 09:45 前收不回 " + p.toFixed(3), then: "今天不买它；已经持有的按各自止损，不提前卖。" });
            script.push({ kind: "hold", code: code, when: nm + " 低开后 09:45 前收回 " + p.toFixed(3), then: "外盘利空被消化，按原剧本。" });
          } else script.push({ kind: "avoid", code: code, when: nm + " 竞价低开超过 1.5%，且 09:45 前收不回昨收（昨收未取到）", then: "今天不买它。" });
        } else if (p > 0) {
          script.push({ kind: "avoid", code: code, when: nm + " 竞价高开到 " + (p * (1 + LEAD.GAP_UP)).toFixed(3) + " 以上（昨收 " + p.toFixed(3) + " 的 +2%）", then: "不在竞价追；等回踩不破 " + p.toFixed(3) + " 再按买入区规则。" });
        } else script.push({ kind: "avoid", code: code, when: nm + " 竞价高开超过 2%（昨收未取到）", then: "不在竞价追，等回踩。" });
      });
    }
    return out({ status: status, bias: bias, score: score, label: label, tone: tone, detail: legTxt + "。" + missTxt + tail, script: script, tier: severe ? SEVERE_TIER : null, severe: severe });
  }
  /* 一只票在「隔夜科技重挫」下的点名警示：只在那一档触发、且这只票被识别为关联标的时才有；否则是 null。
   * stopText：这只票已核验的底线（没核验就不写价）。 */
  function techAlertFor(lead, stock, stopText) {
    if (!lead || lead.tier !== SEVERE_TIER || !lead.severe || !stock) return null;
    var code = String(stock.code || "");
    var hit = null;
    (lead.exposure || []).forEach(function (e) {
      if (e.code === code) hit = e;
    });
    if (!hit) return null;
    var nm = "【" + hit.name + "】";
    return deepFreeze({
      tier: SEVERE_TIER,
      code: code,
      why: hit.why,
      badge: "隔夜科技重挫 · 高危",
      text: "隔夜" + lead.severe.driversText + "。" + nm + "（" + hit.why + "）" + (hit.held ? "早盘严禁低开盲补，不追反弹；冲高滞涨优先防守；收盘破底线" + (stopText ? " " + stopText + " " : "") + "严守止损。" : "今天不追、不抄底；等它自己收回昨收、走稳了再看买入区。"),
    });
  }
  /* ---------------- 集合竞价时钟 ----------------
   * 只按北京时间的周一到周五判断；法定节假日这里不知道，照实说。 */
  var AUCTION_PHASES = [
    { key: "PRE", from: 0, label: "盘前 · 09:15 开始竞价", auction: false, cancelable: null, note: "09:15 开始接受申报。" },
    { key: "OPEN_CANCEL", from: 9 * 3600 + 15 * 60, label: "开盘集合竞价 · 可撤单", auction: true, cancelable: true, note: "09:20 之后不能撤单；在这之前挂出来的高开、低开都可以撤掉，不算数。" },
    { key: "OPEN_LOCKED", from: 9 * 3600 + 20 * 60, label: "开盘集合竞价 · 不可撤单", auction: true, cancelable: false, note: "现在的挂单撤不掉，09:25 撮合出开盘价。" },
    { key: "OPEN_MATCH", from: 9 * 3600 + 25 * 60, label: "开盘价已撮合 · 09:30 开盘", auction: false, cancelable: null, note: "09:25 的撮合价就是开盘价；09:25–09:30 的申报留到开盘后成交。" },
    { key: "AM", from: 9 * 3600 + 30 * 60, label: "上午连续竞价", auction: false, cancelable: null, note: "" },
    { key: "LUNCH", from: 11 * 3600 + 30 * 60, label: "午间休市", auction: false, cancelable: null, note: "" },
    { key: "PM", from: 13 * 3600, label: "下午连续竞价", auction: false, cancelable: null, note: "14:57 进入收盘集合竞价。" },
    { key: "CLOSE_CALL", from: 14 * 3600 + 57 * 60, label: "收盘集合竞价 · 不可撤单", auction: true, cancelable: false, note: "14:57–15:00 的申报不能撤，15:00 一次撮合出收盘价。" },
    { key: "CLOSED_GAP", from: 15 * 3600, label: "已收盘", auction: false, cancelable: null, note: "15:05 起科创板、创业板有盘后固定价格交易。" },
    { key: "AFTER_FIXED", from: 15 * 3600 + 5 * 60, label: "盘后固定价格交易（科创板 / 创业板）", auction: false, cancelable: null, note: "15:05–15:30 按当日收盘价成交。" },
    { key: "CLOSED", from: 15 * 3600 + 30 * 60, label: "已收盘", auction: false, cancelable: null, note: "" },
  ];
  function pad2(v) {
    return (v < 10 ? "0" : "") + v;
  }
  function easternHm(ms) {
    try {
      var parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
      var h = "";
      var m = "";
      parts.forEach(function (p) {
        if (p.type === "hour") h = p.value;
        if (p.type === "minute") m = p.value;
      });
      return h && m ? h + ":" + m : null;
    } catch (_e) {
      return null;
    }
  }
  function auctionClock(nowMs) {
    var ms = num(nowMs);
    if (ms === null) ms = Date.now();
    var d = new Date(ms + 8 * 3600 * 1000);
    var sod = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
    var date = d.toISOString().slice(0, 10);
    var dow = d.getUTCDay();
    var et = easternHm(ms);
    var base = { date: date, hms: pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + ":" + pad2(d.getUTCSeconds()), et: et, etLabel: et ? "美东 " + et : "", calendarNote: "法定节假日休市以交易所公告为准，这里只按周一到周五判断。" };
    if (dow === 0 || dow === 6) return deepFreeze(Object.assign(base, { phase: "CLOSED", label: "周末休市", isAuction: false, cancelable: null, note: "", nextPhase: null, secondsToNext: null }));
    var idx = 0;
    for (var i = 0; i < AUCTION_PHASES.length; i++) if (sod >= AUCTION_PHASES[i].from) idx = i;
    var p = AUCTION_PHASES[idx];
    var nx = AUCTION_PHASES[idx + 1] || null;
    return deepFreeze(Object.assign(base, { phase: p.key, label: p.label, isAuction: p.auction, cancelable: p.cancelable, note: p.note, nextPhase: nx ? nx.key : null, secondsToNext: nx ? nx.from - sod : null }));
  }
  /* ---------------- 竞价读数 ----------------
   * 腾讯 L1 在集合竞价时：买一价 = 卖一价 = 虚拟匹配价，买一量 = 匹配量，买二量 / 卖二量 = 未匹配量。
   * trail 由页面传进来（本函数不存任何状态）：[{ ms, px, matched, ub, us }]，连续竞价时段的样本带 continuous: true。 */
  var AUCTION = { TRAP_GAP_SHARE: 0.15, TRAP_DROP: 0.5, CLOSE_DEV_SHARE: 0.1 };
  function quoteMs(q) {
    var raw = q && q.timeRaw ? String(q.timeRaw) : "";
    if (!/^\d{14}$/.test(raw)) return null;
    var ms = Date.parse(raw.slice(0, 4) + "-" + raw.slice(4, 6) + "-" + raw.slice(6, 8) + "T" + raw.slice(8, 10) + ":" + raw.slice(10, 12) + ":" + raw.slice(12, 14) + "+08:00");
    return isFinite(ms) ? ms : null;
  }
  function r2(v) {
    return Math.round(v * 100) / 100;
  }
  function pc1(v) {
    return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "%";
  }
  function pc2(v) {
    return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + "%";
  }
  function auctionRead(input) {
    input = input || {};
    var q = input.quote || null;
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var clock = auctionClock(nowMs);
    var res = { status: "UNVERIFIED", phase: clock.phase, label: "竞价数据未核验", virtualPx: null, gapPct: null, openGapPct: null, matchedLots: null, unmatchedBuyLots: null, unmatchedSellLots: null, committeeDiff: null, committeeRatio: null, cancelable: clock.cancelable, cancelTrap: null, trapChecked: false, closing: null, fixedPrice: null, lines: [], asOf: null, source: "腾讯行情 L1" };
    var out = function (o) {
      return deepFreeze(Object.assign(res, o));
    };
    if (!q) return out({ lines: ["行情没有取到。"] });
    var qms = quoteMs(q);
    if (qms === null) return out({ lines: ["行情没有带时间，不当成竞价数据。"] });
    var qc = auctionClock(qms);
    var stamp = qc.date + " " + qc.hms;
    res.asOf = stamp;
    var prev = num(q.prevClose);
    var code = String(q.code || "");
    var dp = priceDecimals(code, q.name);
    var band = limitPct(code, q.name) || 0.1;
    var sameDay = qc.date === clock.date;
    if (!clock.isAuction) {
      var open = num(q.open);
      res.status = "OFF_WINDOW";
      res.label = "非竞价时段 · 最近快照截至 " + (sameDay ? qc.hms : stamp);
      if (sameDay && open !== null && open > 0 && prev !== null && prev > 0) res.openGapPct = r2((open / prev - 1) * 100);
      if (clock.phase === "AFTER_FIXED") {
        var eligible = /^(688|689|300|301|302)/.test(code.replace(/\D/g, "").slice(-6));
        var close = num(q.price);
        res.fixedPrice = eligible
          ? { eligible: true, px: close, rule: "盘后固定价格交易 15:05–15:30：按今天收盘价" + (close !== null && close > 0 ? " " + close.toFixed(dp) : "") + " 成交，时间优先，可以撤单；只有科创板和创业板有。" }
          : { eligible: false, px: null, rule: "主板没有盘后固定价格交易，15:00 之后今天不能再成交。" };
        res.lines.push(res.fixedPrice.rule);
      }
      return out({});
    }
    var openSession = clock.phase !== "CLOSE_CALL";
    var inSession = sameDay && (openSession ? qc.phase === "OPEN_CANCEL" || qc.phase === "OPEN_LOCKED" : qc.phase === "CLOSE_CALL");
    if (!inSession) return out({ label: "行情停在 " + stamp + "，不是这一场竞价的数据", lines: ["行情时间 " + stamp + " 不在这一场竞价里，虚拟价不出数。"] });
    var b = Array.isArray(q.bids) ? q.bids : [];
    var a = Array.isArray(q.asks) ? q.asks : [];
    var b1 = b[0] ? num(b[0].px) : null;
    var a1 = a[0] ? num(a[0].px) : null;
    if (b1 === null || a1 === null || b1 <= 0 || Math.abs(b1 - a1) > 1e-9 || prev === null || prev <= 0) return out({ label: "盘口不是竞价形态（买一价 ≠ 卖一价），虚拟价未核验", lines: ["买一价和卖一价不相等，这不是集合竞价的盘口，不出虚拟价。"] });
    var ub = b[1] ? Math.max(0, Math.round(num(b[1].vol) || 0)) : 0;
    var us = a[1] ? Math.max(0, Math.round(num(a[1].vol) || 0)) : 0;
    var gap = r2((b1 / prev - 1) * 100);
    Object.assign(res, { status: "OK", phase: qc.phase, cancelable: qc.cancelable, label: qc.label, virtualPx: b1, gapPct: gap, matchedLots: Math.max(0, Math.round(num(b[0].vol) || 0)), unmatchedBuyLots: ub, unmatchedSellLots: us, committeeDiff: ub - us, committeeRatio: ub + us > 0 ? r2(((ub - us) / (ub + us)) * 100) : null });
    var dayStart = Date.parse(qc.date + "T00:00:00+08:00");
    var trail = (Array.isArray(input.trail) ? input.trail : []).filter(function (s) {
      return s && num(s.ms) !== null && num(s.px) !== null && s.ms >= dayStart && s.ms < qms;
    });
    if (qc.phase === "OPEN_CANCEL") {
      res.lines.push("09:20 前的挂单可以撤：现在的虚拟" + (gap >= 0 ? "高开 " : "低开 ") + pc2(gap) + " 不算数，09:20 之后再看。");
      return out({});
    }
    if (qc.phase === "OPEN_LOCKED") {
      var lockAt = dayStart + (9 * 3600 + 20 * 60) * 1000;
      var pre = trail.filter(function (s) {
        return s.ms >= dayStart + (9 * 3600 + 15 * 60) * 1000 && s.ms < lockAt;
      });
      if (!pre.length) {
        res.lines.push("没有 09:20 前的样本，无法判断有没有撤单；只看现在：虚拟价 " + b1.toFixed(dp) + "（" + pc2(gap) + "）。");
        return out({});
      }
      res.trapChecked = true;
      var gaps = pre.map(function (s) {
        return r2((s.px / prev - 1) * 100);
      });
      var maxGap = Math.max.apply(null, gaps);
      var minGap = Math.min.apply(null, gaps);
      var peakUb = Math.max.apply(null, pre.map(function (s) { return num(s.ub) || 0; }));
      var peakUs = Math.max.apply(null, pre.map(function (s) { return num(s.us) || 0; }));
      var th = r2(AUCTION.TRAP_GAP_SHARE * band * 100);
      if (maxGap - gap >= th && peakUb > 0 && ub <= peakUb * (1 - AUCTION.TRAP_DROP)) {
        res.cancelTrap = { kind: "PULLED_BIDS", peakGapPct: maxGap, nowGapPct: gap, peakUnmatchedBuyLots: peakUb, nowUnmatchedBuyLots: ub, text: "09:20 前虚拟价最高挂到 " + pc1(maxGap) + "、买方未匹配 " + thousands(peakUb) + " 手；不能撤单之后只剩 " + pc1(gap) + "、" + thousands(ub) + " 手：高开是挂出来又撤掉的，今天不追这个高开。" };
        res.lines.push(res.cancelTrap.text);
      } else if (gap - minGap >= th && peakUs > 0 && us <= peakUs * (1 - AUCTION.TRAP_DROP)) {
        res.cancelTrap = { kind: "PULLED_OFFERS", peakGapPct: minGap, nowGapPct: gap, peakUnmatchedSellLots: peakUs, nowUnmatchedSellLots: us, text: "09:20 前虚拟价最低压到 " + pc1(minGap) + "、卖方未匹配 " + thousands(peakUs) + " 手；不能撤单之后回到 " + pc1(gap) + "、" + thousands(us) + " 手：低开是挂出来又撤掉的，不因为它卖出。" };
        res.lines.push(res.cancelTrap.text);
      } else res.lines.push("09:20 之后买卖挂单没有撤：虚拟价 " + b1.toFixed(dp) + "（" + pc2(gap) + "）是撤不掉的真实挂单撮出来的。");
      return out({});
    }
    var callAt = dayStart + (14 * 3600 + 57 * 60) * 1000;
    var ref = trail.filter(function (s) {
      return s.ms < callAt && s.ms >= dayStart + 13 * 3600 * 1000 && s.px > 0;
    });
    if (!ref.length) {
      res.lines.push("没有 14:57 前的成交价，尾盘偏离不计算；虚拟收盘价 " + b1.toFixed(dp) + "。");
      return out({});
    }
    var refPx = ref[ref.length - 1].px;
    var dev = r2((b1 / refPx - 1) * 100);
    var cth = r2(AUCTION.CLOSE_DEV_SHARE * band * 100);
    if (dev <= -cth && us > ub) res.closing = { kind: "DUMP", devPct: dev, thresholdPct: cth, refPx: refPx, text: "尾盘砸盘：虚拟收盘价 " + b1.toFixed(dp) + " 比 14:57 前的 " + Number(refPx).toFixed(dp) + " 低 " + pc2(dev) + "，卖方未匹配 " + thousands(us) + " 手多于买方 " + thousands(ub) + " 手。收盘价会被砸低，止损只看 15:00 的收盘价。" };
    else if (dev >= cth && ub > us) res.closing = { kind: "GRAB", devPct: dev, thresholdPct: cth, refPx: refPx, text: "尾盘抢筹：虚拟收盘价 " + b1.toFixed(dp) + " 比 14:57 前的 " + Number(refPx).toFixed(dp) + " 高 " + pc2(dev) + "，买方未匹配 " + thousands(ub) + " 手多于卖方 " + thousands(us) + " 手。现在追进去今天卖不掉，明天开盘才见分晓。" };
    res.lines.push(res.closing ? res.closing.text : "收盘集合竞价：虚拟收盘价 " + b1.toFixed(dp) + "，相对 14:57 前 " + pc2(dev) + "，在 ±" + cth.toFixed(1) + "% 以内。");
    return out({});
  }
  /* ---------------- 快讯标签：龙虎榜 / 席位 / 资金 / 风险提示 ----------------
   * 只看标题里逐字出现的词，不推断席位是谁。 */
  var FLASH_TAGS = [
    ["DRAGON_TIGER", /龙虎榜/],
    ["SEAT_QUANT", /量化/],
    ["SEAT_HOT_MONEY", /游资|营业部/],
    ["SEAT_INSTITUTION", /机构(专用|席位|净买|净卖)/],
    ["NORTHBOUND", /[沪深]股通|北向/],
    ["NET_INFLOW", /净买入|净流入/],
    ["NET_OUTFLOW", /净卖出|净流出/],
    ["REDUCE", /减持/],
    ["ABNORMAL", /异常波动|异动公告/],
    ["INQUIRY", /问询函|关注函|监管函|立案/],
    ["LIFT_BAN", /解禁/],
  ];
  var FLASH_TAG_TEXT = { DRAGON_TIGER: "龙虎榜", SEAT_QUANT: "量化席位", SEAT_HOT_MONEY: "游资营业部", SEAT_INSTITUTION: "机构席位", NORTHBOUND: "北向资金", NET_INFLOW: "净买入", NET_OUTFLOW: "净卖出", REDUCE: "减持", ABNORMAL: "异常波动", INQUIRY: "监管问询", LIFT_BAN: "解禁" };
  function catalystTags(list) {
    var has = {};
    var latest = {};
    FLASH_TAGS.forEach(function (t) {
      has[t[0]] = false;
    });
    if (!Array.isArray(list)) return deepFreeze({ status: "UNVERIFIED", items: [], has: has, latest: latest });
    var items = list
      .filter(function (it) {
        return it && typeof it.title === "string" && it.title && typeof it.time === "string" && it.time;
      })
      .map(function (it) {
        var tags = FLASH_TAGS.filter(function (t) {
          return t[1].test(it.title);
        }).map(function (t) {
          return t[0];
        });
        return { title: it.title, time: it.time, tags: tags };
      })
      .sort(function (x, y) {
        return x.time < y.time ? 1 : x.time > y.time ? -1 : 0;
      });
    items.forEach(function (it) {
      it.tags.forEach(function (t) {
        has[t] = true;
        if (!latest[t]) latest[t] = it;
      });
    });
    return deepFreeze({ status: items.length ? "OK" : "EMPTY", items: items, has: has, latest: latest });
  }
  /* 次日竞价分歧剧本：只在有席位 / 资金 / 风险提示快讯时才出，每一行都带那条快讯的原标题和时间。 */
  var AUCTION_PB = { WINDOW_MS: 80 * 3600 * 1000, GAP_SHARE: 0.3 };
  function auctionPlaybook(input) {
    input = input || {};
    var tags = input.tags || catalystTags(null);
    var res = { status: "NONE", code: String(input.code || ""), name: String(input.name || ""), lines: [] };
    if (tags.status === "UNVERIFIED") return deepFreeze(Object.assign(res, { status: "UNVERIFIED" }));
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var fresh = tags.items.filter(function (it) {
      var ms = noticeMs(it.time);
      return ms !== null && ms <= nowMs && nowMs - ms <= AUCTION_PB.WINDOW_MS;
    });
    var prev = num(input.prevClose);
    var code = res.code;
    var dp = priceDecimals(code, res.name);
    var band = limitPct(code, res.name) || 0.1;
    var shares = Math.max(0, Math.round(num(input.shares) || 0));
    var avail = Math.max(0, Math.round(num(input.availableShares) || 0));
    var half = halfShares(avail, code);
    var holder = shares > 0;
    var gapPct = r2(AUCTION_PB.GAP_SHARE * band * 100);
    var gapPx = prev !== null && prev > 0 ? (prev * (1 + AUCTION_PB.GAP_SHARE * band)).toFixed(dp) : null;
    var evOf = function (it) {
      return { title: it.title, time: it.time };
    };
    var add = function (tag, when, then, it) {
      res.lines.push({ tag: tag, when: when, then: then, evidence: evOf(it) });
    };
    var seat = fresh.filter(function (it) {
      return it.tags.indexOf("DRAGON_TIGER") >= 0 && (it.tags.indexOf("SEAT_QUANT") >= 0 || it.tags.indexOf("SEAT_HOT_MONEY") >= 0);
    })[0];
    var sellTxt = avail <= 0 ? "今天买入的卖不了，不加仓" : half > 0 ? "卖出一半：" + thousands(half) + " 股" : "卖出全部可卖的 " + thousands(avail) + " 股";
    if (seat && gapPx) {
      var seatName = seat.tags.indexOf("SEAT_QUANT") >= 0 ? "量化席位" : "游资营业部";
      var runner = input.lifeState === "RUNNER" ? "奔跑仓也一样：" : "";
      if (holder) {
        add("SEAT", "09:25 开盘价在 " + gapPx + "（" + pc1(gapPct) + "）上方，开盘后 5 分钟内跌破开盘价", runner + sellTxt + "。龙虎榜上买入的是" + seatName + "，这类席位隔日就卖，冲高不封板就是它在走。", seat);
        add("SEAT", "09:25 开盘价在昨收 " + prev.toFixed(dp) + " 下方", "不补仓，按原剧本的底线执行：" + seatName + "已经在集合竞价卖出。", seat);
      } else {
        add("SEAT", "09:25 开盘价在 " + gapPx + "（" + pc1(gapPct) + "）上方", "不追：龙虎榜上买入的是" + seatName + "，这类席位隔日就卖。", seat);
        add("SEAT", "开盘后 30 分钟内跌破开盘价", "当天不买。", seat);
      }
    }
    var flowOut = fresh.filter(function (it) {
      return it !== seat && it.tags.indexOf("NET_OUTFLOW") >= 0;
    })[0];
    if (flowOut) add("FLOW", "明早竞价高开", (holder ? "高开是卖点不是买点：不加仓" + (half > 0 ? "，冲高回落到开盘价下方" + sellTxt : "") : "不买") + "。", flowOut);
    var flowIn = fresh.filter(function (it) {
      return it !== seat && it.tags.indexOf("NET_INFLOW") >= 0 && (it.tags.indexOf("SEAT_INSTITUTION") >= 0 || it.tags.indexOf("NORTHBOUND") >= 0);
    })[0];
    if (flowIn && prev !== null && prev > 0) add("FLOW", "明早竞价低开但开盘价不低于 " + (prev * (1 - AUCTION_PB.GAP_SHARE * band)).toFixed(dp) + "（" + pc1(-gapPct) + "）", (holder ? "不因为低开卖出，底线仍按原剧本。" : "不抢开盘，等收盘站稳买入区再说。"), flowIn);
    fresh
      .filter(function (it) {
        return it.tags.some(function (t) {
          return t === "REDUCE" || t === "ABNORMAL" || t === "INQUIRY" || t === "LIFT_BAN";
        });
      })
      .slice(0, 2)
      .forEach(function (it) {
        var what = it.tags
          .filter(function (t) {
            return t === "REDUCE" || t === "ABNORMAL" || t === "INQUIRY" || t === "LIFT_BAN";
          })
          .map(function (t) {
            return FLASH_TAG_TEXT[t];
          })
          .join("、");
        add("RISK", "明早竞价，不论高开低开", (holder ? "不加仓；持仓按原剧本的底线执行" : "不买入") + "（" + what + "）。", it);
      });
    return deepFreeze(Object.assign(res, { status: res.lines.length ? "OK" : "NONE" }));
  }
  /* ---------------- 昨涨停溢价率 / 昨炸板闷杀率 ----------------
   * 溢价率 = 上一交易日涨停的票今天涨跌幅的平均；闷杀率 = 上一交易日炸板的票今天跌 5% 以上的占比。
   * 行情覆盖不到一半、或不足 3 只：不出数。 */
  var PREMIUM = { MIN_COVERED: 3, MIN_SHARE: 0.5, KILL_PCT: -5 };
  function cohortRead(cohort, quotes, cohortDate) {
    var list = Array.isArray(cohort) ? cohort : [];
    var pcts = [];
    var promoted = 0;
    var sameDay = 0;
    var ymd = cohortDate ? cohortDate.replace(/-/g, "") : "";
    list.forEach(function (m) {
      var q = m && quotes ? quotes[String(m.code)] : null;
      var p = q ? num(q.pct) : null;
      if (p === null) return;
      if (ymd && typeof q.time === "string" && /^\d{8}/.test(q.time) && q.time.slice(0, 8) <= ymd) {
        sameDay += 1;
        return;
      }
      pcts.push(p);
      var lim = num(q.limitPct);
      if (lim === null) lim = (limitPct(m.code, m.name) || 0.1) * 100;
      if (p >= lim - 0.15) promoted += 1;
    });
    var enough = pcts.length >= PREMIUM.MIN_COVERED && pcts.length / list.length >= PREMIUM.MIN_SHARE;
    var note = enough ? "" : !list.length ? "上一交易日的名单没有取到。" : sameDay > 0 && !pcts.length ? "行情时间还停在 " + cohortDate + "，下一个交易日还没有开盘，不出数。" : "只取到 " + pcts.length + "/" + list.length + " 只的行情，不出数。";
    return { count: list.length, covered: pcts.length, pcts: pcts, promoted: promoted, enough: enough, note: note };
  }
  function premiumMeter(input) {
    input = input || {};
    var cd = isDate(input.cohortDate) ? input.cohortDate : "";
    var zt = cohortRead(input.ztCohort, input.quotes, cd);
    var zb = cohortRead(input.zbCohort, input.quotes, cd);
    var mean = function (arr) {
      return arr.reduce(function (s, v) { return s + v; }, 0) / arr.length;
    };
    var share = function (arr, fn) {
      return Math.round((arr.filter(fn).length / arr.length) * 100);
    };
    var date = isDate(input.cohortDate) ? input.cohortDate : null;
    return deepFreeze({
      status: date && (zt.enough || zb.enough) ? "OK" : "UNVERIFIED",
      cohortDate: date,
      label: date ? "上一交易日（" + date + "）涨停 / 炸板的票，今天的表现" : "上一交易日名单未核验",
      zt: { count: zt.count, covered: zt.covered, premiumPct: zt.enough ? r2(mean(zt.pcts)) : null, upSharePct: zt.enough ? share(zt.pcts, function (v) { return v > 0; }) : null, promoted: zt.enough ? zt.promoted : null, note: zt.note },
      zb: { count: zb.count, covered: zb.covered, killRatePct: zb.enough ? share(zb.pcts, function (v) { return v <= PREMIUM.KILL_PCT; }) : null, avgPct: zb.enough ? r2(mean(zb.pcts)) : null, note: zb.note },
      asOf: input.asOf || null,
      source: input.source || null,
    });
  }
  /* ---------------- 唯一的盘中情绪温度 ----------------
   * 指数分（60%）：6 个宽基里每个 = 50 × 日内位置 + 0.5 × 涨跌分（涨跌幅 ±2.5% 对应 100 / 0）。
   * 封板分（40%）：封板家数 ÷ (封板 + 炸板)。两融是 T-1 数据，只带日期展示，不进分数。 */
  var TEMP = { MIN_INDICES: 3, MIN_BOARDS: 10, W_INDEX: 0.6, W_BOARD: 0.4, SHAPE_MOVE: 0.005, SHAPE_EDGE: 0.25, PM_FROM: 13 * 60, PM_TO: 15 * 60 + 5 };
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function signedYi(v) {
    return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + " 亿";
  }
  function marketTemperature(input) {
    input = input || {};
    var idx = (Array.isArray(input.indices) ? input.indices : [])
      .map(function (x) {
        var px = num(x && x.price);
        var hi = num(x && x.high);
        var lo = num(x && x.low);
        var pct = num(x && x.pct);
        if (px === null || hi === null || lo === null || pct === null || px <= 0 || !(hi > lo) || lo <= 0) return null;
        var pos = clamp((px - lo) / (hi - lo), 0, 1);
        var prev = num(x.prevClose);
        return { sym: x.sym, name: x.name, pos: pos, pct: pct, score: 50 * pos + 0.5 * clamp(50 + pct * 20, 0, 100), upMove: prev > 0 ? hi / prev - 1 : null, downMove: prev > 0 ? lo / prev - 1 : null, asOf: x.asOf || null };
      })
      .filter(Boolean);
    var pulse = input.pulse || null;
    var zt = pulse ? num(pulse.ztCount) : null;
    var zb = pulse ? num(pulse.zbCount) : null;
    var boardOk = zt !== null && zb !== null && zt + zb >= TEMP.MIN_BOARDS;
    var m = input.margin || null;
    var marginOk = !!(m && isDate(m.date) && num(m.balanceYi) !== null);
    var idxOk = idx.length >= TEMP.MIN_INDICES;
    var idxScore = idxOk ? Math.round((idx.reduce(function (s, x) { return s + x.score; }, 0) / idx.length) * 10) / 10 : null;
    var boardScore = boardOk ? Math.round((zt / (zt + zb)) * 1000) / 10 : null;
    var asOf = idx.map(function (x) { return x.asOf; }).filter(Boolean).sort().pop() || null;
    var components = [
      { key: "index", label: "宽基指数 · 日内位置与涨跌", value: idxOk ? idx.length + " 个指数，平均涨跌 " + pc2(idx.reduce(function (s, x) { return s + x.pct; }, 0) / idx.length) : "未核验（只取到 " + idx.length + " 个指数）", score: idxScore, weight: boardOk ? TEMP.W_INDEX : 1, used: idx.length, verified: idxOk, asOf: asOf, source: "腾讯行情 L1" },
      { key: "board", label: "封板 / 炸板", value: boardOk ? "封板 " + zt + " / 炸板 " + zb : zt !== null && zb !== null ? "未核验（封板 " + zt + " / 炸板 " + zb + "，家数太少）" : "未核验（涨停炸板家数没有取到）", score: boardScore, weight: boardOk ? TEMP.W_BOARD : 0, verified: boardOk, asOf: pulse ? pulse.asOf || null : null, source: pulse ? pulse.source || null : null },
      { key: "margin", label: "T-1 两融余额", value: marginOk ? m.date + " 余额 " + Number(m.balanceYi).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " 亿" + (num(m.chgYi) !== null ? "（较前一日 " + signedYi(num(m.chgYi)) + "）" : "") : "未核验（没有取到交易所两融数据）", score: null, weight: 0, verified: marginOk, asOf: marginOk ? m.date : null, source: marginOk ? m.source || "交易所两融" : null },
    ];
    var res = { status: "UNVERIFIED", score: null, label: "未核验", tone: "muted", note: "", components: components, shape: null, shapeText: "", asOf: asOf };
    if (!idxOk) return deepFreeze(Object.assign(res, { note: "宽基指数只取到 " + idx.length + " 个，不出温度。" }));
    var score = boardOk ? Math.round(idxScore * TEMP.W_INDEX + boardScore * TEMP.W_BOARD) : Math.round(idxScore);
    var label = score >= 75 ? "过热" : score >= 60 ? "偏暖" : score >= 40 ? "中性" : score >= 25 ? "偏冷" : "冰点";
    var tone = score >= 75 ? "hot" : score >= 60 ? "warm" : score >= 40 ? "muted" : "cold";
    var nowMs = num(input.nowMs);
    var mins = nowMs === null ? null : beijing(nowMs).minutes;
    if (mins !== null && mins >= TEMP.PM_FROM && mins <= TEMP.PM_TO) {
      var inv = idx.filter(function (x) { return x.upMove !== null && x.upMove >= TEMP.SHAPE_MOVE && x.pos <= TEMP.SHAPE_EDGE; }).length;
      var vr = idx.filter(function (x) { return x.downMove !== null && x.downMove <= -TEMP.SHAPE_MOVE && x.pos >= 1 - TEMP.SHAPE_EDGE; }).length;
      if (inv >= TEMP.MIN_INDICES) {
        res.shape = "INVERTED_V";
        res.shapeText = "午后冲高回落：" + idx.length + " 个指数里 " + inv + " 个盘中涨过 +0.5%，现在落在当日振幅最低的四分之一。今天不开新仓，不追下午的拉升。";
      } else if (vr >= TEMP.MIN_INDICES) {
        res.shape = "V_REVERSAL";
        res.shapeText = "午后探底回升：" + idx.length + " 个指数里 " + vr + " 个盘中跌过 −0.5%，现在回到当日振幅最高的四分之一。已有的止损单不撤，新仓等收盘确认。";
      }
    }
    return deepFreeze(Object.assign(res, { status: boardOk ? "OK" : "PARTIAL", score: score, label: label, tone: tone, note: boardOk ? "" : "涨停炸板家数未核验，只按指数算。" }));
  }
  /* ---------------- 四条外盘传导链（双向） ----------------
   * 外盘只给方向，国内板块的实时涨跌决定是「确认」还是「背离」。 */
  var CHAINS = [
    { key: "CHIP", title: "费城半导体 + 韩国芯片 → A 股芯片 / 存储", legs: LEAD_LEGS, th: LEAD.TH, home: /半导体|芯片|存储/, homeName: "芯片 / 存储板块" },
    { key: "AI", title: "纳斯达克 100 → A 股算力 / 光模块", legs: [{ key: "NDX", name: "纳斯达克 100", side: "US", w: 1 }], th: LEAD.TH, home: /算力|光模块|CPO|光通信|人工智能|AI/, homeName: "算力 / 光模块板块" },
    { key: "FX", title: "离岸人民币 → 沪深 300 核心资产", legs: [{ key: "USDCNH", name: "美元兑离岸人民币", side: "FX", w: 1 }], th: 0.3, invert: true, homeName: "沪深 300" },
    { key: "VIX", title: "VIX 恐慌指数 → 单票仓位上限", legs: [{ key: "VIX", name: "VIX", side: "US", w: 1 }], th: 0 },
  ];
  var INSULATED_RX = /银行|电力|煤炭|公用事业|水务|高速公路|食品饮料|白酒|中药/;
  var HOME_TH = 0.5;
  function transmission(input) {
    input = input || {};
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var byKey = {};
    (Array.isArray(input.items) ? input.items : []).forEach(function (it) {
      if (it && it.key) byKey[it.key] = it;
    });
    var boards = Array.isArray(input.boards)
      ? input.boards.filter(function (b) {
          return b && typeof b.name === "string" && num(b.pct) !== null;
        })
      : null;
    var insulated = boards
      ? boards
          .filter(function (b) {
            return INSULATED_RX.test(b.name);
          })
          .slice(0, 4)
          .map(function (b) {
            return { name: b.name, pct: num(b.pct) };
          })
      : [];
    var legOf = function (L) {
      var it = byKey[L.key];
      var leg = { key: L.key, name: L.name, weight: L.w, side: L.side, chgPct: null, price: null, asOf: null, used: false, note: "" };
      if (!it) return Object.assign(leg, { note: "未取到" });
      var chg = num(it.chgPct);
      var ms = typeof it.asOf === "string" ? Date.parse(it.asOf) : NaN;
      if (chg === null) return Object.assign(leg, { note: "没有涨跌幅" });
      leg.chgPct = chg;
      leg.price = num(it.price);
      if (!isFinite(ms)) return Object.assign(leg, { note: "没有行情时间" });
      leg.asOf = bjShort(ms);
      var age = (nowMs - ms) / 3600000;
      if (age > LEAD.MAX_AGE_H || age < -1) return Object.assign(leg, { note: "已过期（" + Math.round(age) + " 小时前）" });
      leg.used = true;
      return leg;
    };
    var chains = CHAINS.map(function (C) {
      var legs = C.legs.map(legOf);
      var used = legs.filter(function (l) { return l.used; });
      var res = { key: C.key, title: C.title, status: "UNVERIFIED", lead: { bias: null, score: null, legs: legs }, home: { pct: null, names: [] }, relation: null, text: "", script: [], insulated: [], capFactor: null };
      var missing = legs.filter(function (l) { return !l.used; }).map(function (l) { return l.name + "：" + l.note; }).join("；");
      if (C.key === "VIX") {
        var v = used[0];
        if (!v || v.price === null || v.price <= 0) return Object.assign(res, { text: "VIX 未核验（" + (missing || "没有点位") + "），仓位上限不因它改变。" });
        var cap = v.price >= 30 ? 0 : v.price >= 22 ? 0.5 : 1;
        var lvl = String(+v.price.toFixed(2));
        return Object.assign(res, { status: "OK", capFactor: cap, lead: { bias: cap < 1 ? "HEADWIND" : "FLAT", score: v.chgPct, legs: legs }, relation: cap === 0 ? "NO_NEW" : cap === 0.5 ? "HALF" : "NORMAL", text: "VIX " + lvl + "（" + pc1(v.chgPct) + "，" + v.asOf + "）：" + (cap === 0 ? "≥ 30，今天不开新仓，已有仓位按剧本底线执行。" : cap === 0.5 ? "在 22–30 之间，单只股票的仓位上限减半。" : "低于 22，单票仓位上限按正常值；回落到 22 以下才恢复，升破 22 立刻减半。") });
      }
      var okLead = C.key === "CHIP" ? used.some(function (l) { return l.side === "US"; }) || used.filter(function (l) { return l.side === "KR"; }).length >= 2 : used.length === C.legs.length;
      if (!okLead) return Object.assign(res, { text: C.title.split(" → ")[0] + "未核验（" + missing + "），这条链不给方向。" });
      var w = 0;
      var s = 0;
      used.forEach(function (l) {
        w += l.weight;
        s += l.weight * l.chgPct;
      });
      var raw = Math.round((s / w) * 100) / 100;
      var eff = C.invert ? -raw : raw;
      var bias = eff >= C.th ? "TAILWIND" : eff <= -C.th ? "HEADWIND" : "FLAT";
      var homePct = null;
      var names = [];
      if (C.key === "FX") {
        homePct = num(input.csi300Pct);
        names = ["沪深300"];
      } else if (boards) {
        var hit = boards.filter(function (b) { return C.home.test(b.name); });
        if (hit.length) {
          homePct = r2(hit.reduce(function (acc, b) { return acc + num(b.pct); }, 0) / hit.length);
          names = hit.slice(0, 5).map(function (b) { return b.name; });
        }
      }
      var legTxt = used.map(function (l) { return l.name + " " + pc1(l.chgPct) + (C.key === "FX" && l.price !== null ? "（" + String(+l.price.toFixed(4)) + "）" : "") + "（" + l.asOf + "）"; }).join("、");
      var leadTxt = (bias === "HEADWIND" ? "外盘偏弱" : bias === "TAILWIND" ? "外盘偏强" : "外盘没有方向") + "：" + legTxt + (C.key === "FX" ? (raw > 0 ? "，人民币走弱" : raw < 0 ? "，人民币走强" : "") : "") + (missing ? "（" + missing + "）" : "");
      var relation;
      var tail;
      var script = [];
      if (bias === "FLAT") {
        relation = "NO_LEAD";
        tail = "在 ±" + C.th + "% 以内，不因为它改任何单子。";
      } else if (homePct === null) {
        relation = "PENDING";
        tail = C.homeName + "的实时涨跌还没有，开盘后再对。";
        script = bias === "HEADWIND"
          ? [
              { when: "09:25 " + C.homeName + "竞价低开，09:45 前收不回昨收", then: "当天不买这条线上的票；持仓按各自剧本的底线执行。" },
              { when: "09:25 低开后 30 分钟内翻红", then: "外盘利空没有传进来：按原剧本做，不因为外盘卖出。" },
            ]
          : [
              { when: "09:25 " + C.homeName + "竞价高开超过 +2%", then: "不追高开，等回踩到买入区再看。" },
              { when: "高开后 30 分钟内跌破开盘价", then: "外盘利好不接：当天不买这条线上的票。" },
            ];
      } else if (bias === "HEADWIND") {
        relation = homePct <= -HOME_TH ? "CONFIRMED_DOWN" : homePct >= HOME_TH ? "HOME_DEFIES_HEADWIND" : "NOT_YET";
        tail = C.homeName + "（" + names.join("、") + "）现在 " + pc2(homePct) + "：" + (relation === "CONFIRMED_DOWN" ? "利空已经传进来，当天不买这条线上的票。" : relation === "HOME_DEFIES_HEADWIND" ? "国内独立走强，外盘利空没有传进来；按各自剧本做，不因为外盘卖出。" : "还没有反应，等它选边再动。");
      } else {
        relation = homePct >= HOME_TH ? "CONFIRMED_UP" : homePct <= -HOME_TH ? "HOME_FADES_TAILWIND" : "NOT_YET";
        tail = C.homeName + "（" + names.join("、") + "）现在 " + pc2(homePct) + "：" + (relation === "CONFIRMED_UP" ? "利好已经兑现在价格里，高开不追，等回踩。" : relation === "HOME_FADES_TAILWIND" ? "外盘利好国内不接，有人借利好卖出；当天不买这条线上的票。" : "还没有反应，等它选边再动。");
      }
      return Object.assign(res, { status: "OK", lead: { bias: bias, score: raw, legs: legs }, home: { pct: homePct, names: names }, relation: relation, text: leadTxt + "。" + tail, script: script, insulated: bias === "HEADWIND" ? insulated : [] });
    });
    return deepFreeze({ chains: chains, insulatedNote: "绝缘板块：营收和估值都不跟这条外盘链走的行业，数字是它们现在的实时涨跌。" });
  }
  /* ---------------- 板块题材：资金主线与陷阱 ----------------
   * 主线 = 主力净流入为正且板块在涨，按净流入排前 5。
   * 陷阱 = 命中下面任意一条，按命中条数、炸板率排前 3：
   *   炸板 ≥ 2 家且炸板率 ≥ 40%；板块涨 ≥ 1% 但主力净流出；近 60 日成交占比分位 > 90%。
   * 板块、涨停名单、拥挤度各自取不到时各自是「未核验」，不拿别的数顶替。 */
  /* ---------- 量化因子三步向导：把严格统计翻成大白话和一盏灯。统计数字只来自 SwingQuantEngine ---------- */
  var LAB = { WIN_GREEN: 55, WIN_RED: 50, SMALL_N: 15, HORIZON: 5, EMBARGO: 11, FRICTION: "0.30%" };
  var LAB_PRESETS = {
    box_dip_cmf: { title: "跌到箱底、有资金接", plain: "股价回到最近 20 天区间的下半段，收盘常收在当天高位（有人接），而且没有跌破 20 日均价太多。", demo: false },
    alpha54_pinbar: { title: "探底被接住", plain: "当天盘中跌下去又被买回来，股价还在区间下半段，成交平稳、没有异常巨量。", demo: false },
    oversold_er_revert: { title: "跌过头等反弹", plain: "上涨的力气已经很弱、股价贴着区间最底部，但不是一路直线下跌。", demo: false },
    overfit_demo_warn: { title: "反面教材：条件堆太多", plain: "故意同时卡六个很窄的条件。历史上碰巧好看，其实样本太少，专门用来看红灯长什么样。", demo: true },
  };
  var FACTORS = {
    RSV20: { label: "20日箱体水位", gist: "把最近 20 天的最低价当池底、最高价当池沿，看现在的水位到哪儿。", what: "股价在最近 20 天最高和最低之间站在哪（0% 是最低，100% 是最高）。", unit: "share", read: function (v) { return "现在在 " + Math.round(v * 100) + "%，" + (v <= 0.35 ? "靠近区间下沿。" : v >= 0.78 ? "靠近区间上沿。" : "在区间中段。"); } },
    RESI20: { label: "偏离趋势线幅度", gist: "给这 20 天画一条趋势直线，看今天的价钱飘在线上还是沉在线下。", what: "把最近 20 天的走势拉成一条直线，看股价在这条线的上方还是下方。", unit: "pct", read: function (v) { return v < 0 ? "在趋势线下方 " + Math.abs(v * 100).toFixed(1) + "%。" : "在趋势线上方 " + (v * 100).toFixed(1) + "%" + (v > 0.05 ? "，短期涨得离线太远。" : "。"); } },
    IMXD20: { label: "高低点先后", gist: "先见底后见顶是在上台阶，先见顶后见底是在下台阶。", what: "最近 20 天里，最高点和最低点哪个离今天更近。", unit: "raw", read: function (v) { return v >= 0.15 ? "低点在前、高点在后：是涨上去之后的回踩。" : v < -0.2 ? "高点在前、低点在后：重心在往下走。" : "高点和低点挨得近，分不出先后。"; } },
    ER20: { label: "走势顺畅度", gist: "像开车：一路直行是 1，原地来回绕圈是 0。", what: "这 20 天是一路走过去，还是来回折腾（0 是来回折腾，1 是一路直走）。", unit: "raw", read: function (v) { return v > 0.5 ? "走得很直，是单边行情；如果方向向下，不接。" : "来回走，是箱体或者缓慢的趋势。"; } },
    CORD20: { label: "量价配合度", gist: "涨的时候跟的人越来越多才算真涨；涨了却没人跟，是虚涨。", what: "价格上涨的日子，成交量是不是也在放大。", unit: "raw", read: function (v) { return v >= 0.08 ? "涨的时候放量、跌的时候缩量。" : v < -0.15 ? "跌的时候反而放量：有人在卖。" : "量和价没有明显的同步关系。"; } },
    WVMA20: { label: "放量日颠簸度", gist: "放量的那几天是不是特别颠 —— 越颠，说明筹码换手越乱。", what: "放量那几天的波动，比平时大多少（数越大越不稳）。", unit: "raw", read: function (v) { return v > 1.6 ? "有异常巨量的日子，不稳。" : v <= 1.3 ? "成交平稳。" : "成交略有起伏。"; } },
    CMF20: { label: "收盘资金站队", gist: "每天收盘时，钱站在当天高位那一头还是低位那一头，按成交量记票。", what: "这 20 天收盘更靠近当天最高还是最低，按成交量加权。", unit: "raw", read: function (v) { return v >= 0.03 ? "收盘多收在高位：有资金在接。" : v < -0.15 ? "收盘多收在低位：有资金在出。" : "进和出差不多。"; } },
    ALPHA54: { label: "尾盘抢筹力度", gist: "盘中被砸下去之后，收盘前有没有人把它抢回来。", what: "当天盘中跌下去之后，收盘有没有被买回来。", unit: "raw", read: function (v) { return v >= 0.5 ? "探底之后收了回来。" : v < 0.22 ? "收在当天最低附近：还没止跌。" : "收在当天中间位置。"; } },
    RSI14: { label: "涨跌力气占比", gist: "把 14 天里涨的力气和跌的力气放上天平，看涨方占几成。", what: "最近 14 天里，上涨的力气占多少（0 到 100）。", unit: "int", read: function (v) { return "现在是 " + Math.round(v) + "，" + (v <= 30 ? "已经跌过头。" : v >= 70 ? "已经涨过头。" : "不冷不热。"); } },
    BIAS20: { label: "离20日均价远近", gist: "股价像被皮筋拴在 20 日均价上，拉得越远越容易被拽回来。", what: "股价离最近 20 天的平均价有多远。", unit: "pct", read: function (v) { return "在均价" + (v < 0 ? "下方 " : "上方 ") + Math.abs(v * 100).toFixed(1) + "%。"; } },
  };
  function labPreset(id) {
    var p = LAB_PRESETS[String(id || "")];
    return p ? deepFreeze({ id: String(id), title: p.title, plain: p.plain, demo: p.demo }) : null;
  }
  function factorPlain(id, value) {
    var f = FACTORS[String(id || "")];
    if (!f) return null;
    var v = typeof value === "number" && isFinite(value) ? value : null;
    return deepFreeze({ id: String(id), code: String(id), label: f.label, gist: f.gist, what: f.what, reading: v === null ? "未核验：这只股票的日线不够算这一项。" : f.read(v) });
  }
  function factorValue(id, v) {
    var f = FACTORS[id];
    var x = Number(v);
    if (!f || !isFinite(x)) return "未核验";
    if (f.unit === "share") return Math.round(x * 100) + "%";
    if (f.unit === "pct") return (x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(1) + "%";
    if (f.unit === "int") return String(Math.round(x * 10) / 10);
    return (x < 0 ? "−" : "") + Math.abs(x).toFixed(2);
  }
  function rulePlain(rule) {
    var f = rule && FACTORS[rule.factor];
    if (!f) return "";
    if (rule.op === "between") return f.label + "在 " + factorValue(rule.factor, rule.min) + " ～ " + factorValue(rule.factor, rule.max) + " 之间";
    return f.label + (rule.op === "<=" ? "不高于 " : "不低于 ") + factorValue(rule.factor, rule.val);
  }
  var LAB_GATES = { G_NEFF: "样本够不够（同一周扎堆出现的只算一次）", G_OOS: "后四成时间的效果有没有比前六成差很多", G_DOF: "条件是不是堆得太多" };
  function labRead(input) {
    input = input || {};
    var c = input.combo || null;
    var asOf = isDate(input.barsAsOf) ? input.barsAsOf : "";
    var now = num(input.nowMs);
    var res = { status: "UNVERIFIED", light: "GREY", lightLabel: "未核验", headline: "统计引擎没有给出结果，未核验。", why: "", next: "回到第 ① 步，换一个战法。", step: 1, math: [], gates: [], stats: null, worst: "", hits: 0, dataNote: asOf ? "日线数据截至 " + asOf + " 收盘" + (now !== null && beijing(now).date !== asOf ? "，不是今天的实时盘面；命中名单按这一天的收盘价算。" : "。") : "日线数据日期未核验。" };
    if (!c || !c.horizonStats || !c.overfit) return deepFreeze(res);
    var s = c.horizonStats[LAB.HORIZON] || {};
    var n = Math.round(num(s.n) || 0);
    var win = num(s.winRate),
      med = num(s.medianRet);
    var ov = String(c.overfit.overall || "").toLowerCase();
    res.hits = Array.isArray(c.liveHits) ? c.liveHits.length : 0;
    res.gates = (c.overfit.gates || []).map(function (g) {
      var st = String(g.status || "").toLowerCase();
      return { id: String(g.id), title: LAB_GATES[g.id] || "统计检验", verdict: st === "green" ? "通过" : st === "yellow" ? "勉强" : "不通过", status: st, detail: String(g.detail || "") };
    });
    res.math = [
      "最近 " + LAB.EMBARGO + " 个交易日的信号不进统计：它们的结果还没走完，算进去等于偷看未来。",
      "信号第二天开盘价买入，T+1 之后才能卖。",
      "每一笔来回扣 " + LAB.FRICTION + " 的佣金、印花税和滑点。",
      "多试几组条件总会碰对一组：用降偏夏普率（Bailey DSR）扣掉这部分水分，现在是 " + (num(c.overfit.dsrPct) === null ? "未核验" : c.overfit.dsrPct + "%") + "。",
    ];
    if (!n || win === null || med === null) {
      res.headline = "历史上没有出现过这组条件，没法统计，未核验。";
      res.next = "回到第 ① 步，换一个战法，或者删掉几个条件。";
      return deepFreeze(res);
    }
    res.status = "OK";
    res.stats = { n: n, winRate: win, meanRet: num(s.meanRet), medianRet: med, payoff: num(s.payoff) };
    res.headline = "过去" + (n < LAB.SMALL_N ? "只出现过 " : "出现 ") + n + " 次：信号第二天开盘买、拿 " + LAB.HORIZON + " 个交易日、来回扣 " + LAB.FRICTION + " 费用后，赚钱的占 " + win.toFixed(1) + "%，中位数 " + pc2(med) + "。";
    if (num(s.maeP10) !== null) res.worst = "十次里最差的那一次，持有期间最多跌到 " + pc1(s.maeP10) + (num(s.maeP50) !== null ? "（一般情况 " + pc1(s.maeP50) + "）" : "") + "。";
    var failed = res.gates.filter(function (g) { return g.status === "red"; });
    var weak = res.gates.filter(function (g) { return g.status === "yellow"; });
    var lose = win < LAB.WIN_RED || med <= 0;
    if (ov === "red" || lose) {
      res.light = "RED";
      res.lightLabel = "红灯";
      res.why = ov === "red" ? "防过拟合没通过：" + (failed.length ? failed.map(function (g) { return g.title; }).join("；") : "综合判定不通过") + "。" : "扣费后不赚钱：净胜率 " + win.toFixed(1) + "%，中位数 " + pc2(med) + "。";
      res.next = "不要用这组条件下单。回到第 ① 步换一个战法，或者删掉几个条件。";
      res.step = 1;
      return deepFreeze(res);
    }
    var green = ov === "green" && win >= LAB.WIN_GREEN;
    res.light = green ? "GREEN" : "YELLOW";
    res.lightLabel = green ? "绿灯" : "黄灯";
    res.why = green ? "三道防过拟合检验都通过，扣费后净胜率不低于 " + LAB.WIN_GREEN + "%。" : weak.length ? "有检验只是勉强通过：" + weak.map(function (g) { return g.title; }).join("；") + "。" : "扣费后净胜率 " + win.toFixed(1) + "%，不到 " + LAB.WIN_GREEN + "%。";
    if (!res.hits) {
      res.step = 2;
      res.next = (asOf ? "按 " + asOf + " 的收盘数据，" : "") + "没有股票同时满足这几条；今天不用这个战法开仓。";
    } else {
      res.step = 3;
      res.next = green ? "第 ③ 步：点下面命中的股票进图表，按图上的底线设好止损再下单。" : "只能小仓试：点命中的股票进图表，仓位用风控页上限的一半，跌破图上的底线就走。";
    }
    return deepFreeze(res);
  }
  var THEME = { MAIN: 5, TRAPS: 3, MIN_BOARDS: 5, ZB_MIN: 2, ZB_RATE: 0.4, RISE_PCT: 1, CROWD_PCT: 90 };
  function boardKey(name) {
    return String(name || "").replace(/(行业|板块|概念|开发|Ⅱ|Ⅲ)$/g, "");
  }
  function sameBoard(a, b) {
    var x = boardKey(a);
    var y = boardKey(b);
    return !!x && !!y && (x === y || x.indexOf(y) >= 0 || y.indexOf(x) >= 0);
  }
  function themeBoard(input) {
    input = input || {};
    var all = Array.isArray(input.boards) ? input.boards : [];
    var usable = all.filter(function (b) {
      return b && typeof b.name === "string" && b.name && num(b.pct) !== null && num(b.netInflow) !== null;
    });
    var res = { status: "UNVERIFIED", mainlines: [], traps: [], trapNote: "", note: "", flowLabel: input.flowLabel || "主力净流入", asOf: input.asOf || null, source: input.source || null, total: all.length };
    if (usable.length < THEME.MIN_BOARDS) {
      var withPct = all.filter(function (b) {
        return b && num(b.pct) !== null;
      }).length;
      return deepFreeze(Object.assign(res, { note: !all.length ? "板块行情没有取到。" : withPct >= THEME.MIN_BOARDS ? "板块资金数据没有取到，不按别的数排主线。" : "只取到 " + usable.length + " 个板块，不排主线。" }));
    }
    var pulse = input.pulse || null;
    var live = pulse && pulse.session && !pulse.session.empty ? pulse.session : null;
    var sess = live && !live.degraded ? live : null;
    var sectors = sess && Array.isArray(pulse.sectors) ? pulse.sectors : null;
    var crowding = input.crowding || {};
    var row = function (b) {
      var sec = sectors
        ? sectors.filter(function (s) {
            return s && sameBoard(s.name, b.name);
          })[0] || null
        : null;
      var zbList = sess && Array.isArray(sess.zb) ? sess.zb : [];
      var ztList = sess && Array.isArray(sess.zt) ? sess.zt : [];
      var mine = function (list) {
        return list.filter(function (x) {
          return x && x.industry && sameBoard(x.industry, b.name);
        });
      };
      var broken = mine(zbList)
        .sort(function (p, q) {
          return (num(q.breakCount) || 0) - (num(p.breakCount) || 0);
        })
        .slice(0, 3)
        .map(function (x) {
          return { code: String(x.code), name: String(x.name || x.code), breakCount: Math.max(1, Math.round(num(x.breakCount) || 1)) };
        });
      var sealed = (sec && Array.isArray(sec.leaders)
        ? sec.leaders
        : mine(ztList).sort(function (p, q) {
            return (num(q.streak) || 0) - (num(p.streak) || 0);
          })
      )
        .slice(0, 3)
        .map(function (x) {
          return { code: String(x.code), name: String(x.name || x.code), streak: Math.max(1, Math.round(num(x.streak) || 1)) };
        });
      var ztCount = sess ? (sec ? Math.round(num(sec.ztCount) || 0) : mine(ztList).length) : null;
      var zbCount = sess ? (sec ? Math.round(num(sec.zbCount) || 0) : mine(zbList).length) : null;
      var c = crowding[b.code] || null;
      var net = num(b.netInflow);
      var pct = num(b.pct);
      var reasons = [];
      var fired = [];
      if (zbCount !== null && zbCount >= THEME.ZB_MIN && zbCount / (ztCount + zbCount) >= THEME.ZB_RATE) fired.push("炸板率 " + Math.round((zbCount / (ztCount + zbCount)) * 100) + "%");
      if (pct >= THEME.RISE_PCT && net < 0) fired.push("涨而主力净流出");
      if (c && num(c.pct) !== null && c.pct > THEME.CROWD_PCT) fired.push("拥挤度 " + c.pct + "%");
      if (zbCount !== null && zbCount >= THEME.ZB_MIN && zbCount / (ztCount + zbCount) >= THEME.ZB_RATE) reasons.push("炸板 " + zbCount + " 家、封板 " + ztCount + " 家，炸板率 " + Math.round((zbCount / (ztCount + zbCount)) * 100) + "%：追进去的人当天就被套。");
      if (pct >= THEME.RISE_PCT && net < 0) reasons.push("板块涨 " + pc2(pct) + "，主力净流出 " + (Math.abs(net) / 1e8).toFixed(1) + " 亿：价格在涨，大单在卖。");
      if (c && num(c.pct) !== null && c.pct > THEME.CROWD_PCT) reasons.push("近 60 日成交占比分位 " + c.pct + "%，高于 " + THEME.CROWD_PCT + "%：能买的人大多已经买了。");
      return {
        code: String(b.code || b.name),
        name: b.name,
        pct: pct,
        netInflowYi: Math.round((net / 1e8) * 10) / 10,
        crowdPct: c && num(c.pct) !== null ? c.pct : null,
        crowdText: c && c.text ? String(c.text) : "拥挤度未核验",
        ztCount: ztCount,
        zbCount: zbCount,
        zbRate: zbCount !== null && ztCount + zbCount > 0 ? zbCount / (ztCount + zbCount) : null,
        sealed: sealed,
        broken: broken,
        boardNote: sess ? "" : live ? "涨停名单来自备用源，不带行业归属，封板和炸板家数不出数。" : "涨停炸板名单未核验，封板和炸板家数不出数。",
        reasons: reasons,
        fired: fired,
      };
    };
    var rows = usable.map(row);
    var traps = rows
      .filter(function (r) {
        return r.reasons.length > 0;
      })
      .sort(function (p, q) {
        return q.reasons.length - p.reasons.length || (q.zbRate || 0) - (p.zbRate || 0) || p.netInflowYi - q.netInflowYi;
      })
      .slice(0, THEME.TRAPS)
      .map(function (r) {
        return Object.assign({}, r, { verdict: "今天不在这个板块开新仓；手里已有的，按每只票自己的底线执行。" });
      });
    var mainlines = rows
      .filter(function (r) {
        return r.netInflowYi > 0 && r.pct > 0;
      })
      .sort(function (p, q) {
        return q.netInflowYi - p.netInflowYi;
      })
      .slice(0, THEME.MAIN)
      .map(function (r, i) {
        var also = r.reasons.length > 0;
        var lead = r.sealed.length
          ? "只看封住的：" +
            r.sealed
              .map(function (x) {
                return x.name;
              })
              .join("、") +
            (r.broken.length ? "；炸过板的不接" : "") +
            "。"
          : r.ztCount === 0
            ? "板块里今天没有涨停，资金在进但还没有带头的票。"
            : "";
        return Object.assign({}, r, { rank: i + 1, alsoTrap: also, verdict: also ? "资金在进，但踩中陷阱条件（" + r.fired.join("、") + "）：今天不追。" : "净流入第 " + (i + 1) + "。" + lead });
      });
    return deepFreeze(Object.assign(res, { status: "OK", mainlines: mainlines, traps: traps, trapNote: traps.length ? "" : "今天没有板块触发陷阱条件（炸板率、涨而净流出、拥挤度三条都没有命中）。", note: mainlines.length ? "" : "今天没有“净流入为正且在涨”的板块。" }));
  }
  function decide(input, dep) {
    input = input || {};
    var engine = (dep && dep.engine) || root.SwingQuantEngine;
    var code = String(input.code || "");
    var name = String(input.name || code);
    var kind = instrumentKind(code, name);
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var closed = closedBars(input.bars, nowMs, input.barsCapturedMs);
    var version = barsVersion(closed);
    var px = num(input.quote && input.quote.px);
    if (px !== null && !(px > 0)) px = null;
    var pct = num(input.quote && input.quote.pct);
    var hKey = holdingKey(input.holding);
    // 行情快照（input.tape）给了才判涨跌停事件；没给就是 null，不装作判过
    var event = input.tape !== undefined ? limitEvent({ code: code, name: name, quote: input.tape, catalysts: input.catalysts, nowMs: nowMs }) : null;
    var lock = buyLockFor(event);
    var life = lifecycle(input.holding);
    var basis = version + "#" + hKey;
    var id = code + "@" + basis;
    // 引擎只认成交量大于 0 的交易日，这里用同一口径数根数
    var tradable = closed.filter(function (b) {
      return Number(b.v) > 0;
    });
    var jumpAt = engine && tradable.length >= MIN_CLOSED_BARS ? suspiciousJump(tradable) : null;
    if (!engine || tradable.length < MIN_CLOSED_BARS || jumpAt) {
      var reason = !engine
        ? "计算引擎未加载，买卖点与止损暂不出数。"
        : jumpAt
          ? jumpAt + " 的收盘价相对前一日跳变超过任何涨跌停幅度，疑似未复权或数据有误，买卖点与止损暂不出数。"
          : input.barsNote
            ? String(input.barsNote)
            : "已收盘日线只有 " + tradable.length + " 根，不足 " + MIN_CLOSED_BARS + " 根，买卖点与止损暂不出数。";
      return deepFreeze({ kernel: VERSION, id: id, code: code, name: name, kind: kind, status: "UNVERIFIED", reason: reason, barsVersion: version, px: px, pct: pct, levels: null, event: event, buyLock: lock, lifecycle: life, trail: null, anchor: null, live: null, ma5WithAnchor: null, zone: "UNVERIFIED", zoneLabel: "日线未就绪 · 价位未核验", tone: "muted", plan: unverifiedPlan(input, px, reason) });
    }
    var lastClose = Number(tradable[tradable.length - 1].c);
    var stock = { code: code, name: name, px: px !== null ? px : lastClose, ret1: pct !== null ? pct : 0, isStStock: !!(input.flags && input.flags.st), isActiveInvestigation: !!(input.flags && input.flags.investigation), unlock_freeze: !!(input.flags && input.flags.unlockFreeze) };
    var dp = priceDecimals(code, name);
    var rp = function (v) {
      var m = dp === 3 ? 1000 : 100;
      return Math.round(Number(v) * m) / m;
    };
    // 大盘日线（给了才用）：同样只认已收盘的；引擎只取不晚于个股最后一根收盘日线的部分
    var marketClosed = Array.isArray(input.marketBars) ? closedBars(input.marketBars, nowMs) : null;
    var plan = engine.computeUnifiedSwingPlan(stock, tradable, input.holding || null, input.advisory || null, { mode: "SWING", closedBarsOnly: true, priceDecimals: dp, marketBars: marketClosed });
    var sess = sessionAnchor(tradable, input.tape || null, event, nowMs, code, name);
    // 锚来自行情快照时（收盘后日线还没更新），把当日收盘价并进去算一个 MA5
    var ma5WithAnchor = null;
    if (sess.anchor && sess.anchor.source === "tape" && tradable.length >= 4 && sess.anchor.c > 0) {
      var sum5 = sess.anchor.c;
      for (var k5 = tradable.length - 4; k5 < tradable.length; k5++) sum5 += Number(tradable[k5].c);
      ma5WithAnchor = rp(sum5 / 5);
    }
    var memoKey = code + "@" + basis;
    var levels = levelMemo[memoKey];
    if (!levels) {
      var ma10 = sma(tradable, 10);
      levels = deepFreeze({
        stop: plan.hardStop,
        stopBasis: plan.cadence ? plan.cadence.stopBasis : null,
        buyLow: plan.buyLow,
        buyHigh: plan.buyHigh,
        trim1Low: plan.t1TrimLow,
        trim1High: plan.t1TrimHigh,
        trim2Low: plan.trimLow,
        trim2High: plan.trimHigh,
        ma5: plan.ma5,
        ma10: ma10 === null ? null : rp(ma10),
        ma20: plan.ma20,
        ma50: plan.ma50,
        atr14: plan.atr14,
        riskR: plan.cadence ? plan.cadence.riskPerShare : null,
        lastClose: rp(lastClose),
        decimals: dp,
        lastClosedDate: tradable[tradable.length - 1].d,
        bars: tradable.length,
        setup: setupFacts(tradable, rp),
      });
      levelMemo[memoKey] = levels;
    }
    var trail = null;
    if (life.state === "RUNNER") {
      var line = levels.ma10 !== null && levels.ma10 > levels.stop ? levels.ma10 : levels.stop;
      trail = { line: line, basis: line === levels.stop ? (levels.stopBasis === "breakeven" ? "成本线" : "止损线") : "MA10" };
      if (plan.state !== "VETO_TRAP" && plan.state !== "STOP_BREACH" && plan.state !== "MID_DOWNTREND") plan = applyRunner(plan, life, trail, dp);
    }
    if (!lock && plan.state === "DIP_BUY" && !(plan.addLots > 0))
      lock = {kind: "NO_CAPACITY", short: "风险额度不足", zoneLabel: "风险额度不足 · 不买", reason: "可用额度不足一手，不建仓、不加仓。"};
    if (lock) plan = applyBuyLock(plan, lock);
    var hasPx = px !== null;
    if (!hasPx) plan = Object.assign({}, plan, {state: "UNVERIFIED", stateLabel: "没有现价", actionHeadline: "没有现价，暂停入场。", badgeTone: "muted"});
    var allowed = entryAllowed({status: "OK", zone: plan.state, plan: plan, buyLock: lock});
    var location = !hasPx ? "" : px < levels.buyLow ? "BELOW_ZONE" : px <= levels.buyHigh ? "IN_BUY_ZONE" : "ABOVE_ZONE";
    plan = verdictPlan(plan, allowed);
    return deepFreeze({
      location: location,
      kernel: VERSION,
      id: id,
      code: code,
      name: name,
      kind: kind,
      status: "OK",
      reason: "",
      barsVersion: version,
      px: px,
      pxLive: !!(input.quote && input.quote.live),
      pct: pct,
      levels: levels,
      event: event,
      buyLock: lock,
      lifecycle: life,
      trail: trail,
      anchor: sess.anchor,
      live: sess.live,
      ma5WithAnchor: ma5WithAnchor,
      zone: hasPx ? plan.state : "UNVERIFIED",
      zoneLabel: hasPx ? plan.stateLabel : "没有现价 · 只给价位，不判断位置",
      tone: hasPx ? plan.badgeTone : "muted",
      plan: plan,
    });
  }
  /* ---------- 两行决策签名：为什么是现在 / 什么价位让逻辑作废 ----------
   * 只读一份已经算好的 Decision（价位全部来自上面的 decide），再加上取到的快讯标题；自己不算任何价位。
   * 「单笔风险预算」沿用账户硬止损上限：买入价到底线的距离不超过 7%（引擎里持仓止损「不低于成本下方 7%」是同一个数）。
   * 快讯没取到写「未核验」，取到了没有逆风字样照实说，绝不编一条。 */
  var SIGN = { BUDGET_PCT: 7, VOL_SURGE: 1.25, HEADWIND_DAYS: 10 };
  var RX_HEADWIND = /库存|存货|占压|跌价|套期保值|套保|未实施现金分红|不进行现金分红|成本上[涨升]|原材料.{0,6}上涨|亏损|质押|诉讼|仲裁/;
  function setupFacts(tradable, rp) {
    var n = tradable.length;
    if (n < 21) return null;
    var hi = 0,
      vs = 0;
    for (var i = n - 21; i < n - 1; i++) {
      if (Number(tradable[i].h) > hi) hi = Number(tradable[i].h);
      vs += Number(tradable[i].v) || 0;
    }
    var last = tradable[n - 1];
    var avg = vs / 20;
    return { priorHigh20: rp(hi), breakout: Number(last.c) > hi, volRatio20: avg > 0 ? round2(Number(last.v) / avg) : null, lastDate: last.d };
  }
  function stopWhyOf(basis) {
    return basis === "breakeven" ? "已减过仓，止损抬到成本价" : basis === "cost" ? "成本下方 7%，账户硬止损上限" : basis === "floor" ? "MA20 下方 5.5% 的波段底线" : basis === "cap" ? "MA20 下方 9% 的波段底线" : basis === "atr" ? "MA20 下方约 2.2 倍日均波幅的波段底线" : "箱体防守底线";
  }
  function headwindOf(catalysts, nowMs) {
    var items = recentItems(catalysts, nowMs);
    if (items === null) return { headwind: null, note: "消息面未核验：这只票的快讯和公告还没取到。" };
    var win = items.filter(function (it) {
      return it.ms !== null && nowMs - it.ms <= SIGN.HEADWIND_DAYS * 86400000 && nowMs - it.ms >= -86400000;
    });
    var bad = win
      .filter(function (it) {
        var t = it.title;
        return RX.regDanger.test(t) || RX.regWarn.test(t) || RX.guideDanger.test(t) || RX.guideWarn.test(t) || (RX.reduce.test(t) && !RX.reduceDone.test(t)) || RX_HEADWIND.test(t);
      })
      .sort(function (a, b) {
        return b.ms - a.ms;
      });
    if (!bad.length) return { headwind: null, note: "消息面：最近 " + SIGN.HEADWIND_DAYS + " 天取到的 " + win.length + " 条快讯里没有逆风字样。" };
    var top = bad[0];
    return { headwind: { text: top.title, time: top.time }, note: "消息面逆风（" + top.time.slice(5, 16) + "）：《" + top.title + "》。下单前先核对这一条。" };
  }
  function signature(input) {
    input = input || {};
    var d = input.decision || null;
    var now = num(input.nowMs);
    if (now === null) now = Date.now();
    if (!d || d.status !== "OK" || !d.levels) {
      return deepFreeze({ status: "UNVERIFIED", structure: "UNVERIFIED", held: false, whyNow: "未核验：" + ((d && d.reason) || "没有可用的已收盘日线，判断不了结构。"), invalidationLine: "未核验：没有可用的已收盘日线，给不出作废价。", chase: null, headwind: null, headwindNote: "" });
    }
    var L = d.levels;
    var plan = d.plan || {};
    var fx = function (v) {
      return fmtPx(v, d.code, d.name);
    };
    var px = num(d.px);
    var held = !!plan.hasHolding;
    var zoneTxt = entryAllowed(d) ? fx(L.buyLow) + "~" + fx(L.buyHigh) : "";
    var hw = headwindOf(input.catalysts, now);
    var line = L.stop;
    var lineWhy = stopWhyOf(L.stopBasis);
    if (d.trail && num(d.trail.line) !== null) {
      line = d.trail.line;
      lineWhy = "奔跑仓的跟踪线：" + d.trail.basis;
    }
    var chase = null;
    if (px !== null && !held && px > L.stop) {
      var per = Math.round((px - L.stop) * Math.pow(10, L.decimals)) / Math.pow(10, L.decimals);
      var dist = round2(((px - L.stop) / px) * 100);
      chase = { px: px, stop: L.stop, perShare: per, distPct: dist, budgetPct: SIGN.BUDGET_PCT, overBudget: dist > SIGN.BUDGET_PCT };
    }
    var bias = px !== null && L.ma20 > 0 ? (px / L.ma20 - 1) * 100 : null;
    var biasTxt = bias === null ? "" : "偏离 MA20 " + signedPct(bias, 1).replace("−", "-");
    var riskTxt = chase ? "距底线 " + fx(L.stop) + " 需扛 " + signedPct(-chase.distPct, 1).replace("−", "-") + "（每股 " + fx(chase.perShare) + " 元）止损幅度" : "";
    var setup = L.setup || null;
    var structure, why, inv;
    var dead = px !== null && px < line;
    if (held) {
      var cost = num(plan.costYuan);
      var pnl = px !== null && cost ? signedPct((px / cost - 1) * 100, 1).replace("−", "-") : "";
      var head = "持有 " + plan.totalShares + " 股" + (cost ? "（成本 " + fx(cost) + "）" : "") + "：";
      structure = dead ? "BROKEN" : d.trail ? "RUNNER" : px !== null && px >= L.trim1Low ? "TRIM" : "HOLD";
      why =
        px === null
          ? head + "没有现价，只给价位，不判断位置。"
          : dead
            ? head + "现价 " + fx(px) + " 已在底线 " + fx(line) + " 下方，收盘仍在线下就按纪律离场。"
            : d.trail
              ? head + "已获利卖出过半，剩下的是奔跑仓。不设止盈位，只守跟踪线 " + fx(line) + "（" + d.trail.basis + "）。"
              : px >= L.trim1Low
                ? head + "现价 " + fx(px) + " 到了减仓位 " + fx(L.trim1Low) + "~" + fx(L.trim1High) + "，按剧本卖一半，剩下的止损抬到成本价。"
                : head + "现价 " + fx(px) + (pnl ? "（浮动 " + pnl + "）" : "") + " 在底线 " + fx(line) + " 与减仓位 " + fx(L.trim1Low) + " 之间。这个区间内的涨跌不是加仓、减仓或止损的理由。";
      inv = dead ? "已收在 " + fx(line) + " 元下方（" + lineWhy + "）：这笔持仓的波段逻辑已经作废，收盘确认后卖出全部可卖仓位。" : "收盘跌破 " + fx(line) + " 元（" + lineWhy + "），这笔持仓的波段逻辑作废：次日卖出全部可卖仓位。只看收盘，盘中刺破不算。";
    } else {
      inv = dead ? "已收在 " + fx(line) + " 元下方（" + lineWhy + "）：本轮波段逻辑已经作废，买单取消，重新核验后再评估。" : "收盘跌破 " + fx(line) + " 元（" + lineWhy + "），本轮波段逻辑作废：没买的撤掉买单，买了的无条件离场。只看收盘，盘中刺破不算。";
      if (plan.state === "VETO_TRAP") {
        structure = "VETO";
        why = "内核否决（" + plan.stateLabel + "）：不设买点，形态再好也不看。";
      } else if (px === null) {
        structure = "NO_PRICE";
        why = "没有现价，不判断位置。底线 " + fx(L.stop) + "（截至 " + L.lastClosedDate + " 收盘）。";
      } else if (dead) {
        structure = "BROKEN";
        why = "现价 " + fx(px) + " 已在底线 " + fx(L.stop) + " 下方：本轮波段逻辑已经作废，不接、不补。";
      } else if (d.buyLock || plan.state === "MID_DOWNTREND") {
        structure = d.buyLock ? "BUY_LOCKED" : "MID_DOWNTREND";
        why = d.buyLock ? d.buyLock.reason : "中期趋势向下，现价低于 MA20，趋势修复前不开仓。";
      } else if (d.location === "BELOW_ZONE") {
        structure = "BELOW_ZONE";
        why = "现价 " + fx(px) + " 在回踩区下方、底线 " + fx(L.stop) + " 上方，不接、不补。";
      } else if (d.location === "IN_BUY_ZONE") {
        structure = "IN_BUY_ZONE";
        why = entryAllowed(d) ? "买区 " + zoneTxt + "，" + plan.actionHeadline + " " + riskTxt + (chase.overBudget ? "，超出单笔风险预算。" : "，在预算内。")
          : "回踩还没确认（" + (plan.dipCheck && plan.dipCheck.missingText || plan.stateLabel) + "），先观察不买。";
      } else {
        var broke = !!(setup && setup.breakout);
        structure = broke ? "BREAKOUT_EXTENDED" : "ABOVE_ZONE";
        var lead = broke ? setup.lastDate.slice(5) + " 收盘" + (setup.volRatio20 !== null && setup.volRatio20 >= SIGN.VOL_SURGE ? "放量突破" : "突破") + "近 20 日高点 " + fx(setup.priorHigh20) + " 成立" + (setup.volRatio20 !== null ? "（量是 20 日均量的 " + setup.volRatio20.toFixed(2) + " 倍）" : "") + "，但" : "";
        why =
          lead + "现价 " + fx(px) + " 高于回踩区（" + biasTxt + "）；若平开 " + fx(px) + " 直接追买，" + riskTxt + "，" +
          (chase.overBudget ? "超出单笔风险预算（上限 " + SIGN.BUDGET_PCT + "%），不追高。" : "还在单笔风险预算内（上限 " + SIGN.BUDGET_PCT + "%），等待回踩确认。");
      }
    }
    return deepFreeze({ status: "OK", structure: structure, held: held, whyNow: why, invalidationLine: inv, chase: chase, headwind: hw.headwind, headwindNote: hw.note, asOf: L.lastClosedDate });
  }

  /* ---------- 单股波段回放：把内核的买入区 / 减仓位 / 止损线，一天一天套回这只股票自己的历史 ----------
   * 每一天只拿「到这一天为止」的已收盘日线去问引擎（和 decide 同一个口径），所以没有未来函数：
   *   空仓：收盘落在买入区且状态是「回踩买入」→ 下一交易日开盘价买入（开盘就在止损线下方、或一字涨停买不进，则放弃）。
   *   持仓：收盘跌破止损线 → 下一交易日开盘全部卖出；到减仓位 → 开盘卖一半；减过一半以后收盘跌破 MA10 → 开盘卖光。
   *   买入当天不可能卖（卖出总在之后某一天的开盘），就是 T+1。买卖各扣 0.15%，来回 0.30%。
   * 仓位按 4 手算（科创板 8 手），只为了「一半」能整手拆开；收益率与手数无关。 */
  var REPLAY = { WARMUP: 25, MIN_BARS: 41, SIDE_COST: 0.0015 };
  /* 回放用的记账条目：只为了让引擎数「减过几次仓」，四手的合成仓位，不对应任何真实账户 */
  function replayLot(side, qty, px) {
    return { type: side, shares: qty, priceCents: Math.round(px * 100) };
  }
  function replaySwing(input, dep) {
    input = input || {};
    var engine = (dep && dep.engine) || root.SwingQuantEngine;
    var code = String(input.code || "");
    var name = String(input.name || code);
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var closed = closedBars(input.bars, nowMs, input.barsCapturedMs).filter(function (b) {
      return Number(b.v) > 0;
    });
    var n = closed.length;
    var jump = n >= MIN_CLOSED_BARS ? suspiciousJump(closed) : null;
    if (!engine || n < REPLAY.MIN_BARS || jump) {
      var why = !engine ? "计算引擎未加载" : jump ? jump + " 的收盘价跳变超过任何涨跌停幅度，疑似未复权" : "已收盘日线只有 " + n + " 根，不足 " + REPLAY.MIN_BARS + " 根";
      return deepFreeze({ status: "UNVERIFIED", code: code, name: name, reason: why, bars: n, warmup: REPLAY.WARMUP, friction: 2 * REPLAY.SIDE_COST, from: "", to: n ? closed[n - 1].d : "", trades: [], fills: [], closedTrades: [], openPositions: [], curve: [], stats: null, headline: "未核验：" + why + "，不回放。" });
    }
    var dp = priceDecimals(code, name);
    var lot = /^68[89]/.test(code) ? 200 : 100;
    var lim = limitPct(code, name);
    var opts = { mode: "SWING", closedBarsOnly: true, priceDecimals: dp, marketBars: Array.isArray(input.marketBars) ? closedBars(input.marketBars, nowMs) : null };
    var W = REPLAY.WARMUP;
    var trades = [], fills = [], closedTrades = [], openPositions = [];
    var curve = [];
    var cash = 1;
    var units = 0;
    var pos = null; // { trade, shares, sold, lots, pending }
    var maAt = function (t, k) {
      if (t + 1 < k) return null;
      var s = 0;
      for (var i = t - k + 1; i <= t; i++) s += Number(closed[i].c);
      return s / k;
    };
    var locked = function (b, prevClose, up) {
      if (lim === null || !(prevClose > 0)) return false;
      var edge = Math.round(prevClose * (1 + (up ? lim : -lim)) * 100 + 1e-6) / 100;
      return Number(b.h) === Number(b.l) && (up ? Number(b.c) >= edge - 1e-6 : Number(b.c) <= edge + 1e-6);
    };
    var sell = function (bar, frac, reason) {
      var px = Number(bar.o);
      var part = units * (frac / pos.left);
      cash += part * px * (1 - REPLAY.SIDE_COST);
      units -= part;
      pos.left -= frac;
      pos.trade.exits.push({ date: bar.d, px: px, frac: frac, reason: reason });
      fills.push({side: "SELL", date: bar.d, px: px, frac: frac});
      pos.lots.push(replayLot("SELL", Math.round(frac * 4 * lot), px));
    };
    function record(end) {
      var t = pos.trade, bar = closed[end], open = pos.left > 1e-9;
      var net = 0, low = t.entryPx, high = t.entryPx;
      for (var i = 0; i < t.exits.length; i++) {
        var x = t.exits[i];
        net += x.frac * (x.px * (1 - REPLAY.SIDE_COST) / (t.entryPx * (1 + REPLAY.SIDE_COST)) - 1);
      }
      // 最后一次清仓在开盘成交。只有仍有敞口的日期才观察全天高低。
      for (var u = pos.entryIdx; u < end + (open ? 1 : 0); u++) {
        low = Math.min(low, closed[u].l);
        high = Math.max(high, closed[u].h);
      }
      t.holdDays = end - pos.entryIdx;
      t.remaining = pos.left;
      t.open = open;
      if (open) {
        t.valuation = {date: bar.d, px: Number(bar.c), retPct: round2(100 * (net + pos.left * (bar.c / (t.entryPx * (1 + REPLAY.SIDE_COST)) - 1)))};
        openPositions.push(t);
      } else {
        low = Math.min(low, bar.o);
        high = Math.max(high, bar.o);
        t.netRetPct = round2(net * 100);
        closedTrades.push(t);
      }
      t.mae = round2((low / t.entryPx - 1) * 100);
      t.mfe = round2((high / t.entryPx - 1) * 100);
      trades.push(t);
    }
    var base = Number(closed[W].c);
    var pendingBuy = null;
    for (var t = W; t < n; t++) {
      var bar = closed[t];
      var prev = closed[t - 1];
      // —— 开盘：执行昨天收盘后挂出的单子 ——
      if (pendingBuy) {
        var sig = pendingBuy;
        pendingBuy = null;
        if (!(Number(bar.o) <= sig.stop) && !locked(bar, Number(prev.c), true)) {
          var epx = Number(bar.o);
          fills.push({side:"BUY", date:bar.d, px:epx, frac:1});
          units = cash / (epx * (1 + REPLAY.SIDE_COST));
          cash = 0;
          pos = { left: 1, entryIdx: t, pending: null, lots: [replayLot("BUY", 4 * lot, epx)], trade: { sigDate: sig.date, entryDate: bar.d, entryPx: epx, stop: sig.stop, zone: [sig.buyLow, sig.buyHigh], exits: [], holdDays: 0, netRetPct: null, open: false } };
        }
      } else if (pos && pos.pending && !locked(bar, Number(prev.c), false)) {
        var p = pos.pending;
        pos.pending = null;
        sell(bar, p.all ? pos.left : p.frac, p.reason);
        if (pos.left <= 1e-9) {
          record(t);
          pos = null;
          units = 0;
        }
      }
      // —— 收盘：只用到今天为止的日线做决定 ——
      var c = Number(bar.c);
      var hist = closed.slice(0, t + 1);
      var ret1 = prev && Number(prev.c) > 0 ? (c / Number(prev.c) - 1) * 100 : 0;
      if (pos && !pos.pending) {
        var shares = Math.round(pos.left * 4 * lot);
        var plan = engine.computeUnifiedSwingPlan({ code: code, name: name, px: c, ret1: ret1 }, hist, { code: code, shares: shares, availableShares: shares, cost: pos.trade.entryPx, lots: pos.lots }, null, opts);
        var ma10 = maAt(t, 10);
        var fx2 = function (v) {
          return Number(v).toFixed(dp);
        };
        if (c < plan.hardStop) pos.pending = { all: true, reason: "收盘 " + fx2(c) + " 跌破止损线 " + fx2(plan.hardStop) + "（" + stopWhyOf(plan.cadence && plan.cadence.stopBasis) + "）" };
        else if (pos.left <= 0.5 + 1e-9 && ma10 !== null && c < ma10) pos.pending = { all: true, reason: "减过仓的部分收盘 " + fx2(c) + " 跌破 MA10（" + fx2(ma10) + "）" };
        else if (plan.state === "UPPER_TRIM" && plan.trimLots > 0 && pos.left > 0.25 + 1e-9) pos.pending = { frac: pos.left / 2, reason: c >= plan.t1TrimLow ? "收盘 " + fx2(c) + " 到第 " + (plan.trimStage + 1) + " 档减仓位 " + fx2(plan.t1TrimLow) + "，卖一半" : "比 MA20 高出 15% 以上，涨得偏急，卖一半" };
      } else if (!pos) {
        var flat = engine.computeUnifiedSwingPlan({ code: code, name: name, px: c, ret1: ret1 }, hist, null, null, opts);
        if (flat.state === "DIP_BUY") pendingBuy = { date: bar.d, stop: flat.hardStop, buyLow: flat.buyLow, buyHigh: flat.buyHigh };
      }
      curve.push({ d: bar.d, strat: round2((cash + units * c - 1) * 100), hold: round2((c / base - 1) * 100), inPos: !!pos });
    }
    if (pos) record(n - 1);
    var wins = 0, gain = 0, loss = 0;
    closedTrades.forEach(function (x) {
      if (x.netRetPct > 0) { wins++; gain += x.netRetPct; }
      else loss -= x.netRetPct;
    });
    var peak = 0,
      mdd = 0;
    curve.forEach(function (pt) {
      if (pt.strat > peak) peak = pt.strat;
      var dd = ((100 + pt.strat) / (100 + peak) - 1) * 100;
      if (dd < mdd) mdd = dd;
    });
    var total = curve.length ? curve[curve.length - 1].strat : 0;
    var hold = curve.length ? curve[curve.length - 1].hold : 0;
    var count = closedTrades.length, losses = count - wins, openN = openPositions.length;
    var stats = { entries: trades.length, n: count, wins: wins, losses: losses, winRate: count ? round2((wins / count) * 100) : null,
      payoff: wins && loss ? round2(gain / wins / (loss / losses)) : null, totalRetPct: total, buyHoldPct: hold, maxDdPct: round2(mdd), open: openN };
    var days = n - W;
    var headline = name + " 最近 " + days + " 个交易日" + (trades.length
      ? "开仓 " + trades.length + " 笔，已平仓 " + count + " 笔（赚 " + wins + "、亏 " + losses + "），未平仓 " + openN + " 笔。净值含持仓估值 " + signedPct(total, 2) + "，成交成本来回 0.30%。"
      : "没有通过全部确认的可成交信号，按规则一笔都不会买。") + "同期一直拿着不动 " + signedPct(hold, 2) + "。";
    return deepFreeze({ status: "OK", code: code, name: name, reason: "", bars: n, warmup: W, friction: 2 * REPLAY.SIDE_COST, from: closed[W].d, to: closed[n - 1].d,
      trades: trades, fills: fills, closedTrades: closedTrades, openPositions: openPositions, curve: curve, stats: stats, headline: headline });
  }

  /* ---------- 因子体检的三盏灯：统计数字只来自 GuanChaoForge（样本内定阈值 → 11 日禁运 → 冻结样本外），这里只负责翻成大白话 ---------- */
  var HEALTH = { MIN_TRADES: 15, MIN_DATES: 8, AIM_STRONG: 0.05, AIM_WEAK: 0.02, DSR_MIN: 70 };
  function factorHealth(stats) {
    var s = stats || null;
    var blank = function (why) {
      return deepFreeze({ light: "UNVERIFIED", lightLabel: "未核验", headline: "未核验：" + why, aim: { text: "预测准星：未核验。", tone: "muted" }, money: { text: "扣费后真钱：未核验。", tone: "muted" }, state: { text: "近期状态：未核验。", tone: "muted" } });
    };
    if (!s || s.status !== "OK" || !s.is || !s.oos) return blank((s && s.reason) || "没有统计结果。");
    var dir = s.dir === -1 ? -1 : 1;
    var o = s.oos,
      i = s.is;
    if (!(o.n >= HEALTH.MIN_TRADES) || !(o.icDates >= HEALTH.MIN_DATES)) return blank("冻结样本外只触发 " + (o.n || 0) + " 次，样本太少，不下结论。");
    var aIs = num(i.ic) * dir,
      aOos = num(o.ic) * dir;
    var aRec = s.recent && num(s.recent.ic) !== null ? s.recent.ic * dir : null;
    var p3 = function (v) {
      return (v < 0 ? "-" : "+") + Math.abs(v).toFixed(3);
    };
    var want = dir === 1 ? "数值越大、之后越涨" : "数值越小、之后越涨";
    var aim = {
      tone: aOos >= HEALTH.AIM_STRONG ? "up" : aOos >= HEALTH.AIM_WEAK ? "warn" : "down",
      text: "预测准星：" + (aOos >= HEALTH.AIM_STRONG ? "准星清楚" : aOos >= HEALTH.AIM_WEAK ? "有一点准" : aOos > -HEALTH.AIM_WEAK ? "基本没有准星" : "方向反了") + "。你押的是「" + want + "」，冻结样本外的排序相关是 " + p3(o.ic) + "（样本内 " + p3(i.ic) + "；0 是瞎猜，0.05 以上算清楚）。",
    };
    var money = {
      tone: o.winRate >= 50 && o.meanRet > 0 ? "up" : "down",
      text: "扣费后真钱：样本外触发 " + o.n + " 次，赚钱的占 " + Number(o.winRate).toFixed(1) + "%，赚的时候 ÷ 亏的时候 = " + (num(o.payoff) === null ? "未核验" : Number(o.payoff).toFixed(2)) + "，平均每笔 " + pc2(o.meanRet) + "（样本内 " + Number(i.winRate).toFixed(1) + "%）。",
    };
    var light, label, st;
    if (aIs >= HEALTH.AIM_WEAK && (aOos <= 0 || (o.winRate < 45 && o.meanRet <= 0))) {
      light = "RED";
      label = "红灯 · 过拟合";
      st = "近期状态：样本内好看，一到没见过的样本外就" + (aOos <= 0 ? "方向反了" : "不赚钱") + "。这是照着历史凑出来的，别用。";
    } else if (aIs < HEALTH.AIM_WEAK && aOos < HEALTH.AIM_WEAK) {
      light = "RED";
      label = "红灯 · 没有预测力";
      st = "近期状态：样本内、样本外都看不出它和之后的涨跌有关系。换一个思路，不要靠改数字硬调。";
    } else {
      var weak = [];
      if (aIs >= HEALTH.AIM_WEAK && aOos < 0.5 * aIs) weak.push("样本外的准星只剩样本内的 " + Math.max(0, Math.round((aOos / aIs) * 10)) + " 成");
      if (aIs < HEALTH.AIM_WEAK) weak.push("样本内没看出来、样本外才有，多半是运气");
      if (aRec !== null && aRec <= 0) weak.push("最近 " + s.recent.dates + " 个可核验交易日方向反了（用的人多了，或者风格切换）");
      if (num(s.dsrPct) !== null && s.dsrPct < HEALTH.DSR_MIN) weak.push("这次一共试了 " + s.trials + " 个因子，扣掉「多试几次总能碰对」的水分后，把握只有 " + Math.round(s.dsrPct) + "%");
      if (o.winRate < 50 || o.meanRet <= 0) weak.push("样本外扣费后不赚钱");
      if (weak.length) {
        light = "YELLOW";
        label = "黄灯 · 衰减观察";
        st = "近期状态：" + weak.join("；") + "。只观察，不据此下单。";
      } else {
        light = "GREEN";
        label = "绿灯 · 有效";
        st = "近期状态：样本内、冻结样本外、最近 " + ((s.recent && s.recent.dates) || 0) + " 天三段方向一致。可以当作选股的参考条件，买卖价位仍以图表上的买入区和底线为准。";
      }
    }
    var headline = (light === "GREEN" ? "样本外站得住：" : light === "YELLOW" ? "在衰减，先观察：" : label === "红灯 · 过拟合" ? "过拟合，别用：" : "没有预测力：") + "样本外 " + o.n + " 次，扣费后赚钱占 " + Number(o.winRate).toFixed(1) + "%，平均每笔 " + pc2(o.meanRet) + "。";
    return deepFreeze({ light: light, lightLabel: label, headline: headline, aim: aim, money: money, state: { text: st, tone: light === "GREEN" ? "up" : light === "YELLOW" ? "warn" : "down" } });
  }
  /* 日线仓库：只升不降。 */
  function createStore(dep) {
    var book = {}; // code → { bars, capturedMs, last, count }
    function entryMeta(tidy) {
      return { last: tidy.length ? tidy[tidy.length - 1].d : "", count: tidy.length };
    }
    function offerBars(code, bars, meta) {
      var tidy = tidyBars(bars);
      if (!tidy.length) return false;
      var cap = num(meta && (meta.capturedMs !== undefined ? meta.capturedMs : meta.nowMs));
      if (cap === null) cap = Date.now();
      var cur = book[code];
      var m = entryMeta(tidy);
      if (cur) {
        var curSettled = cur.capturedMs >= settleMs(cur.last);
        var newSettled = cap >= settleMs(m.last);
        var better = m.last > cur.last || (m.last === cur.last && m.count > cur.count) || (m.last === cur.last && m.count === cur.count && newSettled && !curSettled);
        if (!better) return false;
      }
      book[code] = { bars: tidy, capturedMs: cap, last: m.last, count: m.count };
      return true;
    }
    function barsOf(code) {
      return book[code] ? book[code].bars : [];
    }
    function versionOf(code, nowMs) {
      var e = book[code];
      if (!e) return "none|0";
      return barsVersion(closedBars(e.bars, nowMs === undefined ? Date.now() : nowMs, e.capturedMs));
    }
    function decideFor(input) {
      var e = book[String(input.code || "")];
      return decide(Object.assign({}, input, { bars: e ? e.bars : [], barsCapturedMs: e ? e.capturedMs : undefined }), dep);
    }
    function replayFor(input) {
      var e = book[String(input.code || "")];
      return replaySwing(Object.assign({}, input, { bars: e ? e.bars : [], barsCapturedMs: e ? e.capturedMs : undefined }), dep);
    }
    return { offerBars: offerBars, bars: barsOf, barsVersion: versionOf, decide: decideFor, replay: replayFor, has: function (c) { return !!book[c]; } };
  }

  var core = { presentation: presentation, entryAllowed: entryAllowed, SLOTS: SLOTS, VERSION: VERSION, MIN_CLOSED_BARS: MIN_CLOSED_BARS, beijing: beijing, settleMs: settleMs, tidyBars: tidyBars, closedBars: closedBars, barsVersion: barsVersion, sma: sma, instrumentKind: instrumentKind, priceDecimals: priceDecimals, fmtPx: fmtPx, holdingKey: holdingKey, decide: decide, riskAudit: riskAudit, limitEvent: limitEvent, newsTape: newsTape, fmtYuan: fmtYuan, LIFECYCLE: LIFECYCLE, lifecycleNext: lifecycleNext, lifecycle: lifecycle, limitPct: limitPct, playbook: playbook, elderNote: elderNote, plainZh: plainZh, auctionClock: auctionClock, auctionRead: auctionRead, catalystTags: catalystTags, auctionPlaybook: auctionPlaybook, premiumMeter: premiumMeter, marketTemperature: marketTemperature, transmission: transmission, themeBoard: themeBoard, signature: signature, replaySwing: replaySwing, factorHealth: factorHealth, labPreset: labPreset, factorPlain: factorPlain, factorValue: factorValue, rulePlain: rulePlain, labRead: labRead, squeeze: squeeze, squeezeTrack: squeezeTrack, overnightLead: overnightLead, techExposure: techExposure, techAlertFor: techAlertFor, SEVERE: SEVERE, SEVERE_TIER: SEVERE_TIER, RESERVE: RESERVE, unverifiedReserve: unverifiedReserve, reserveNote: reserveNote };
  var api = { VERSION: VERSION, core: core, createStore: createStore };

  /* ==== BROWSER ADAPTER ==== */
  /* 页面这一侧：视图只调 planFor / decisionFor / stopFor，不自己取日线、不自己算。
   * 日线从页面数据里「拉」：每次要决策时把页面当前手里的那份递给仓库，仓库只收更新的。
   * 这样页面上无论有几处在异步改写 stock_bars，都改不到价位。 */
  var pageStore = createStore();
  var unadjustedOnly = {}; // code → 手里只有未复权的备用日线
  var firstSeen = typeof WeakMap === "function" ? new WeakMap() : null;
  function pageApp() {
    return root.LanShuApp || null;
  }
  function pageState() {
    var a = pageApp();
    try {
      return a && a.getState ? a.getState() : null;
    } catch (e) {
      return null;
    }
  }
  function pageDataset() {
    var st = pageState();
    return (st && st.data) || root.RAW_DATASET || null;
  }
  function pullBars(code) {
    var ds = pageDataset();
    var bars = ds && ds.stock_bars && ds.stock_bars[code];
    if (!Array.isArray(bars) || !bars.length) return;
    /* 备用源的未复权日线不进仓库：除权缺口会把均线和止损整体抬高。已有的复权日线照旧用；一份都没有就是未核验。 */
    if (bars.degraded === true || (bars.adj === "none" && instrumentKind(code) !== "INDEX")) {
      unadjustedOnly[code] = !pageStore.has(code);
      return;
    }
    unadjustedOnly[code] = false;
    var now = Date.now();
    var seen = now;
    if (firstSeen) {
      // 这份数组第一次被看见的时刻，近似它被取到的时刻；只会偏早，偏早只会更保守
      if (firstSeen.has(bars)) seen = firstSeen.get(bars);
      else firstSeen.set(bars, now);
    }
    pageStore.offerBars(code, bars, { capturedMs: seen });
  }
  /* 页面手里的上证指数日线（没有就是 null → 大盘未核验） */
  function marketBarsOfPage() {
    var ds = pageDataset();
    var m = ds && ds.sse_bars;
    return Array.isArray(m) && m.length ? m : null;
  }
  function ledgerHolding(code) {
    var st = pageState();
    var list = (st && st.holdings) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].code === code && Number(list[i].shares) > 0) return list[i];
    return null;
  }
  function advisoryFor(code) {
    var adv = root.LanShuFeed && root.LanShuFeed.GUIDANCE_LEDGER;
    return (adv && adv[code]) || null;
  }
  /* stock：页面上的行情对象 {code,name,px,ret1,…}；holding 不传 = 按账本，传 null = 按空仓 */
  function decisionFor(stock, holding, advisory) {
    stock = stock || {};
    var code = String(stock.code || "");
    pullBars(code);
    var st = pageState();
    var lq = st && st.liveQuotes && st.liveQuotes[code];
    /* 现价只认真实行情。行情列表里的 px 会被压力测试滑杆整体平移（假想价），
       所以有真实报价就直接用报价；没有报价又开着压力测试时，现价按"没有"处理。 */
    var live = !!(lq && !lq.isSeed && num(lq.price) !== null && num(lq.price) > 0);
    var shocked = !!(st && Number(st.shockPct));
    var px = live ? num(lq.price) : shocked ? null : num(stock.px);
    var pct = live ? num(lq.pct) : shocked ? null : num(stock.ret1);
    return presentation(pageStore.decide({
      barsNote: unadjustedOnly[code] ? "只取到未复权的备用日线（前复权日线没取到），买卖点与止损暂不出数。" : "",
      code: code,
      name: stock.name || code,
      quote: { px: px !== null && px > 0 ? px : null, pct: pct, live: live },
      tape: lq || null,
      marketBars: marketBarsOfPage(),
      catalysts: catCache[code] ? catCache[code].catalysts : null,
      nowMs: Date.now(),
      holding: holding === undefined ? ledgerHolding(code) : holding,
      advisory: advisory === undefined ? advisoryFor(code) : advisory,
      flags: { st: !!stock.isStStock, investigation: !!stock.isActiveInvestigation, unlockFreeze: !!stock.unlock_freeze },
    }));
  }
  function planFor(stock, holding, advisory) {
    return decisionFor(stock, holding, advisory).plan;
  }
  function playbookFor(stock, holding, advisory) {
    return playbook(decisionFor(stock, holding, advisory));
  }
  function elderNoteFor(stock, holding) {
    var d = decisionFor(stock, holding);
    var code = String((stock && stock.code) || "");
    loadCatalysts(code);
    var rec = catCache[code] || null;
    return elderNote({ decision: d, playbook: playbook(d), catalysts: rec && Array.isArray(rec.catalysts) ? rec.catalysts : null, nowMs: Date.now() });
  }
  /* 涨跌停事件 / 消息与盘面：视图要显示事件时用，不必为此再算一遍方案。碰了板的票顺手去取当日快讯。 */
  function eventFor(stock) {
    stock = stock || {};
    var code = String(stock.code || "");
    var st = pageState();
    var e = limitEvent({ code: code, name: stock.name || code, quote: (st && st.liveQuotes && st.liveQuotes[code]) || null, catalysts: catCache[code] ? catCache[code].catalysts : null, nowMs: Date.now() });
    if (e.state !== "NONE" && e.state !== "UNVERIFIED") loadCatalysts(code);
    return e;
  }
  function newsTapeFor(stock) {
    stock = stock || {};
    var code = String(stock.code || "");
    var st = pageState();
    return newsTape({ code: code, name: stock.name || code, quote: (st && st.liveQuotes && st.liveQuotes[code]) || null, catalysts: catCache[code] ? catCache[code].catalysts : null, event: eventFor(stock), nowMs: Date.now() });
  }
  /* 两行签名：和卡片上的价位是同一次决策；快讯取到了才谈消息面。opts.fetch=true 时顺手去取这只票的快讯（列表页不要开）。 */
  function signatureFor(stock, holding, opts) {
    var code = String((stock && stock.code) || "");
    if (opts && opts.fetch) loadCatalysts(code);
    var rec = catCache[code] || null;
    return signature({ decision: decisionFor(stock, holding), catalysts: rec && Array.isArray(rec.catalysts) ? rec.catalysts.concat(Array.isArray(rec.notices) ? rec.notices : []) : null, nowMs: Date.now() });
  }
  /* 单股回放：用仓库里这只票的已收盘日线（和价位同一份） */
  function replayFor(stock) {
    var code = String((stock && stock.code) || "");
    pullBars(code);
    return pageStore.replay({ code: code, name: (stock && stock.name) || code, nowMs: Date.now(), marketBars: marketBarsOfPage() });
  }
  function stopFor(stock, holding) {
    var d = decisionFor(stock, holding);
    return d.levels ? d.levels.stop : null;
  }
  function fmtStop(stock, holding) {
    var v = stopFor(stock, holding);
    return v === null ? "未核验" : Number(v).toFixed(2);
  }
  /* 公告 / 快讯：经本站 /api/catalyst 取（只读）。没取到之前、取失败之后，相关排雷项都是「未核验」。 */
  var catCache = {}; // code → { at, notices, catalysts, asOf, pending }
  var catQueue = [];
  var catActive = 0;
  var CAT_TTL = 10 * 60 * 1000;
  function apiBase() {
    var loc = root.location;
    if (!loc || !loc.origin || loc.protocol === "file:" || /github\.io$/.test(String(loc.hostname || ""))) return null;
    return loc.origin;
  }
  function pumpCatalysts() {
    while (catActive < 2 && catQueue.length) {
      (function (code) {
        catActive++;
        var done = function (rec) {
          catActive--;
          catCache[code] = rec;
          try {
            var a = pageApp();
            a && a.rerender && a.rerender();
          } catch (e) {}
          pumpCatalysts();
        };
        root
          .fetch(apiBase() + "/api/catalyst?code=" + encodeURIComponent(code))
          .then(function (r) {
            return r.json();
          })
          .then(function (j) {
            done({ at: Date.now(), notices: j && Array.isArray(j.notices) ? j.notices : null, catalysts: j && Array.isArray(j.catalysts) ? j.catalysts : null, asOf: (j && j.asOf) || "" });
          })
          .catch(function () {
            done({ at: Date.now(), notices: null, catalysts: null, asOf: "", failed: true });
          });
      })(catQueue.shift());
    }
  }
  function loadCatalysts(code) {
    code = String(code || "");
    if (!/^\d{6}$/.test(code) || typeof root.fetch !== "function" || !apiBase()) return false;
    var c = catCache[code];
    if (c && (c.pending || Date.now() - c.at < CAT_TTL)) return false;
    catCache[code] = { at: Date.now(), notices: c ? c.notices : null, catalysts: c ? c.catalysts : null, asOf: c ? c.asOf : "", pending: true };
    catQueue.push(code);
    pumpCatalysts();
    return true;
  }
  function catalystsFor(code) {
    return catCache[String(code || "")] || null;
  }
  /* 页面侧的排雷入口。opts.fetch=true 时顺手去取这只票的公告（全池扫描不要开，免得一次打出几十个请求）。 */
  /* 全池排雷：有不通过项的排前面，其次是未核验的，全部通过的排最后。 */
  function riskScan(stocks, advisoryMap) {
    var rank = function (x) {
      return x.safetyScore === null ? 99.5 : x.safetyScore;
    };
    return (stocks || [])
      .map(function (s) {
        return riskFor(s, advisoryMap ? advisoryMap[s.code] || null : undefined);
      })
      .sort(function (a, b) {
        return rank(a) - rank(b);
      });
  }
  function riskFor(stock, advisory, opts) {
    stock = stock || {};
    var code = String(stock.code || "");
    var st = pageState();
    var ds = pageDataset();
    if (opts && opts.fetch) loadCatalysts(code);
    var cat = catCache[code] || null;
    var adv = advisory === undefined ? advisoryFor(code) : advisory;
    var asOf = (ds && ds.as_of_date) || "";
    var reg = root.LanShuFeed && root.LanShuFeed.REGULATORY_LEDGER && root.LanShuFeed.REGULATORY_LEDGER[code];
    return riskAudit({
      code: code,
      name: stock.name || code,
      nowMs: Date.now(),
      quote: (st && st.liveQuotes && st.liveQuotes[code]) || null,
      decision: decisionFor(stock),
      notices: cat ? cat.notices : null,
      catalysts: cat ? cat.catalysts : null,
      flags: { st: !!stock.isStStock, investigation: !!stock.isActiveInvestigation, unlockFreeze: !!stock.unlock_freeze },
      flagsAsOf: asOf,
      advisory: adv ? Object.assign({ asOf: asOf }, adv) : null,
      regulatory: reg ? Object.assign({ asOf: asOf }, reg) : null,
      divYield: stock.div_yield,
      industry: stock.sw_industry,
    });
  }
  /* 今晚简报的两份前瞻输入，页面自己经本站接口去取（只读）：
   * 收敛雷达要的五份日线（两只行业 ETF、沪深300、上证、深成）和隔夜外盘 /api/global。
   * 十分钟内不重取；某一份没取到就缺着，相应的检查项是「未核验」，不拿别的数顶替。 */
  var RADAR_ETFS = [
    { code: "588200", sym: "sh588200", name: "科创芯片ETF" },
    { code: "512480", sym: "sh512480", name: "半导体ETF" },
  ];
  var RADAR_SYMS = ["sh588200", "sh512480", "sh000300", "sh000001", "sz399001"];
  var RADAR_TTL = 10 * 60 * 1000;
  var radar = { at: 0, pending: 0, tried: false, bars: {}, barsAt: {}, unadjusted: {}, global: null };
  function loadRadar() {
    var base = typeof root.fetch === "function" ? apiBase() : null;
    if (!base) return false;
    if (radar.pending > 0 || (radar.at && Date.now() - radar.at < RADAR_TTL)) return false;
    radar.at = Date.now();
    radar.pending = RADAR_SYMS.length + 1;
    var done = function () {
      radar.pending--;
      if (radar.pending > 0) return;
      radar.tried = true;
      try {
        var a = pageApp();
        a && a.rerender && a.rerender();
      } catch (e) {}
    };
    RADAR_SYMS.forEach(function (sym) {
      root
        .fetch(base + "/api/kline?code=" + sym + "&period=day&adj=qfq&count=240")
        .then(function (r) {
          return r.json();
        })
        .then(function (j) {
          /* ETF 只拿到未复权的备用日线时不收（指数没有复权一说，照收） */
          var unadj = j && (j.degraded === true || j.adj === "none") && instrumentKind(sym) !== "INDEX";
          radar.unadjusted[sym] = !!unadj;
          if (!unadj && j && j.ok !== false && Array.isArray(j.bars) && j.bars.length) {
            radar.bars[sym] = j.bars;
            radar.barsAt[sym] = Date.now();
          }
          done();
        })
        .catch(done);
    });
    root
      .fetch(base + "/api/global")
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (j && j.ok !== false && Array.isArray(j.items)) radar.global = { items: j.items, source: j.source || "", at: Date.now() };
        done();
      })
      .catch(done);
    return true;
  }
  function radarClosed(sym) {
    var b = radar.bars[sym];
    return b ? closedBars(b, Date.now(), radar.barsAt[sym]) : null;
  }
  function radarGapReason(sym) {
    if (!apiBase()) return "这个页面没有本站行情接口（离线文件或静态镜像），日线未取到。";
    if (sym && radar.unadjusted[sym]) return "只取到未复权的备用日线（前复权日线没取到），不拿它算。";
    if (radar.pending > 0) return "日线正在取，还没有到。";
    return radar.tried ? "日线未取到（本站 /api/kline 没有返回这只 ETF 的数据）。" : "日线未取到（还没有去取）。";
  }
  /* 两只行业 ETF 的收敛判定 + 各自的历史战绩。只用已收盘的日线。 */
  function squeezeBoard() {
    var bench = radarClosed("sh000300");
    var sh = radarClosed("sh000001");
    var sz = radarClosed("sz399001");
    return RADAR_ETFS.map(function (e) {
      var bars = radarClosed(e.sym);
      if (!bars || !bars.length) {
        var blank = squeeze({ code: e.code, name: e.name, bars: [] });
        return { code: e.code, name: e.name, squeeze: deepFreeze(Object.assign({}, blank, { detail: "收敛雷达未核验：" + radarGapReason(e.sym) })), track: null };
      }
      var input = { code: e.code, name: e.name, bars: bars, benchBars: bench, marketBars: [sh, sz] };
      return { code: e.code, name: e.name, squeeze: squeeze(input), track: squeezeTrack(input) };
    });
  }
  /* 隔夜传导。两只 ETF 的「昨收」：页面上有它的行情就用行情（收盘后用收盘价，盘中用行情里的昨收），没有就用最后一根已收盘日线。 */
  /* 持仓与观察名单，带上行业标签，给「科技重挫」做关联识别用 */
  function leadPositions(st) {
    var ds = pageDataset();
    var meta = {};
    ((ds && ds.watchlist) || []).forEach(function (w) {
      if (w && w.code) meta[w.code] = w;
    });
    var lq = (st && st.liveQuotes) || {};
    var out = [];
    var seen = {};
    var push = function (code, name, held) {
      code = String(code || "");
      if (!code || seen[code]) return;
      seen[code] = true;
      var w = meta[code] || {};
      var qn = lq[code] && !lq[code].isSeed && lq[code].name ? String(lq[code].name) : "";
      out.push({ code: code, name: (name && name !== code ? name : "") || w.name || qn || code, sector: w.sector || "", sw_industry: w.sw_industry || "", held: held });
    };
    ((st && st.holdings) || []).forEach(function (h) {
      if (h && h.code && Number(h.shares) > 0) push(h.code, h.name, true);
    });
    try {
      Array.from((st && st.stars) || []).forEach(function (c) {
        push(c, "", false);
      });
    } catch (e) {}
    return out;
  }
  function leadFor() {
    var st = pageState();
    var now = Date.now();
    var quotes = {};
    RADAR_ETFS.forEach(function (e) {
      var bars = radarClosed(e.sym);
      var ref = bars && bars.length ? Number(bars[bars.length - 1].c) : null;
      var q = st && st.liveQuotes && st.liveQuotes[e.code];
      var stamp = q && !q.isSeed ? bjStamp(q.timeRaw || q.exchangeTs) : "";
      var day = stamp.slice(0, 10);
      if (isDate(day)) {
        /* 收盘后只认时间戳过了 15:00 的那一笔当收盘价；停在盘中的旧笔不算，退回已收盘日线 */
        var qMs = Date.parse(day + "T" + (stamp.slice(11) || "00:00") + "+08:00");
        var fin = null;
        if (now < settleMs(day)) fin = num(q.prevClose);
        else if (isFinite(qMs) && qMs >= Date.parse(day + "T15:00:00+08:00")) fin = num(q.price);
        if (fin !== null && fin > 0) ref = fin;
      }
      if (ref !== null && ref > 0) quotes[e.code] = { prevClose: ref };
    });
    return overnightLead({ items: radar.global ? radar.global.items : null, nowMs: now, etfQuotes: quotes, positions: st ? leadPositions(st) : null });
  }
  /* ---------------- 盘面页面状态：竞价轨迹、全市场脉搏、行业板块 ----------------
   * 纯计算都在上面的 core 里；这里只管取数、留样本，取不到就是 null（上面的函数会回「未核验」）。 */
  var INDEX6 = [
    ["sh000001", "上证指数"],
    ["sz399001", "深证成指"],
    ["sz399006", "创业板指"],
    ["sh000688", "科创50"],
    ["bj899050", "北证50"],
    ["sh000300", "沪深300"],
  ];
  var trails = {};
  function noteQuotes(map) {
    Object.keys(map || {}).forEach(function (code) {
      var q = map[code];
      if (!q || q.isSeed || !/^\d{6}$/.test(code)) return;
      var ms = quoteMs(q);
      if (ms === null) return;
      var c = auctionClock(ms);
      var t = trails[code];
      if (!t || t.date !== c.date) t = trails[code] = { date: c.date, list: [] };
      var last = t.list[t.list.length - 1];
      if (last && ms <= last.ms) return;
      var b = Array.isArray(q.bids) ? q.bids : [];
      var a = Array.isArray(q.asks) ? q.asks : [];
      if (c.phase === "OPEN_CANCEL" || c.phase === "OPEN_LOCKED" || c.phase === "CLOSE_CALL") {
        var b1 = b[0] ? num(b[0].px) : null;
        var a1 = a[0] ? num(a[0].px) : null;
        if (b1 === null || a1 === null || b1 <= 0 || Math.abs(b1 - a1) > 1e-9) return;
        t.list.push({ ms: ms, px: b1, matched: num(b[0].vol) || 0, ub: b[1] ? num(b[1].vol) || 0 : 0, us: a[1] ? num(a[1].vol) || 0 : 0 });
      } else if (c.phase === "PM") {
        var px = num(q.price);
        if (px === null || px <= 0 || (last && last.continuous && ms - last.ms < 20000)) return;
        t.list.push({ ms: ms, px: px, continuous: true });
      } else return;
      if (t.list.length > 400) t.list.splice(0, t.list.length - 400);
    });
  }
  function auctionFor(code) {
    code = String(code || "");
    var st = pageState();
    var q = st && st.liveQuotes ? st.liveQuotes[code] : null;
    return auctionRead({ quote: q && !q.isSeed ? q : null, trail: trails[code] ? trails[code].list : [], nowMs: Date.now() });
  }
  var market = { pulse: null, pulseAt: 0, pulseBusy: false, pulseErr: "", boards: null, boardsAt: 0, boardsBusy: false, boardsErr: "" };
  function marketTtl() {
    var c = auctionClock(Date.now());
    if (c.isAuction) return 15000;
    return c.phase === "PRE" || c.phase === "CLOSED" || c.phase === "LUNCH" ? 300000 : 45000;
  }
  function marketDone() {
    try {
      var a = pageApp();
      a && a.rerender && a.rerender();
    } catch (e) {}
  }
  function loadOne(path, slot) {
    var base = typeof root.fetch === "function" ? apiBase() : null;
    if (!base) {
      market[slot + "Err"] = "这个页面没有本站行情接口（离线文件或静态镜像）。";
      return false;
    }
    if (market[slot + "Busy"]) return false;
    market[slot + "Busy"] = true;
    market[slot + "At"] = Date.now();
    root
      .fetch(base + path)
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        market[slot + "Busy"] = false;
        if (j && j.ok) {
          market[slot] = j;
          market[slot + "Err"] = "";
        } else market[slot + "Err"] = "上游没有返回数据（" + String((j && j.error) || "unknown") + "）。";
        marketDone();
      })
      .catch(function () {
        market[slot + "Busy"] = false;
        market[slot + "Err"] = "本站接口没有连上。";
        marketDone();
      });
    return true;
  }
  function loadMarket(force) {
    var now = Date.now();
    var ttl = marketTtl();
    var a = (force || now - market.pulseAt >= ttl) && loadOne("/api/market-pulse", "pulse");
    var b = (force || now - market.boardsAt >= Math.max(ttl, 60000)) && loadOne("/api/boards", "boards");
    return !!(a || b);
  }
  function marketNow() {
    return { pulse: market.pulse, pulseErr: market.pulseErr, pulseBusy: market.pulseBusy, boards: market.boards, boardsErr: market.boardsErr, boardsBusy: market.boardsBusy, global: radar.global };
  }
  function temperatureNow() {
    var st = pageState();
    var lq = (st && st.liveQuotes) || {};
    var indices = INDEX6.map(function (p) {
      var q = lq[p[0]];
      if (!q || q.isSeed) return null;
      return { sym: p[0], name: p[1], price: q.price, high: q.high, low: q.low, pct: q.pct, prevClose: q.prevClose, asOf: bjStamp(q.timeRaw || q.exchangeTs) };
    }).filter(Boolean);
    var p = market.pulse;
    var sess = p && p.session;
    var pulse = sess && !sess.empty && num(sess.ztCount) !== null ? { ztCount: sess.ztCount, zbCount: sess.zbCount, asOf: p.asOf, source: sess.source, date: sess.date } : null;
    return marketTemperature({ indices: indices, pulse: pulse, margin: p ? p.margin : null, nowMs: Date.now() });
  }
  function transmissionNow() {
    var st = pageState();
    var q = st && st.liveQuotes ? st.liveQuotes.sh000300 : null;
    var b = market.boards && Array.isArray(market.boards.items) ? market.boards.items : null;
    return transmission({ items: radar.global ? radar.global.items : null, boards: b, csi300Pct: q && !q.isSeed ? q.pct : null, nowMs: Date.now() });
  }
  function premiumNow() {
    var p = market.pulse;
    var prev = p && p.prev;
    if (!prev) return premiumMeter({});
    return premiumMeter({ cohortDate: prev.date, ztCohort: prev.zt, zbCohort: prev.zb, quotes: prev.quotes, asOf: p.asOf, source: prev.source });
  }
  function auctionPlaybookFor(stock, holding) {
    var code = String((stock && stock.code) || (holding && holding.code) || "");
    var cat = catalystsFor(code);
    var list = cat && !cat.pending && !cat.failed ? (cat.catalysts || []).concat(cat.notices || []) : null;
    var d = stock ? decisionFor(stock, holding || null) : null;
    var st = pageState();
    var q = st && st.liveQuotes ? st.liveQuotes[code] : null;
    return auctionPlaybook({
      code: code,
      name: (stock && stock.name) || (q && q.name) || code,
      lifeState: d && d.lifecycle ? d.lifecycle.state : null,
      shares: holding ? holding.shares : 0,
      availableShares: holding ? holding.availableShares : 0,
      prevClose: q && !q.isSeed ? q.prevClose : null,
      tags: list ? catalystTags(list) : null,
      nowMs: Date.now(),
    });
  }
  api.loadRadar = loadRadar;
  api.squeezeBoard = squeezeBoard;
  api.leadFor = leadFor;
  api.RADAR_ETFS = RADAR_ETFS;
  api.riskFor = riskFor;
  api.riskScan = riskScan;
  api.loadCatalysts = loadCatalysts;
  api.catalystsFor = catalystsFor;
  api.apiBase = apiBase;
  api.decisionFor = decisionFor;
  api.eventFor = eventFor;
  api.playbookFor = playbookFor;
  api.elderNoteFor = elderNoteFor;
  api.newsTapeFor = newsTapeFor;
  api.signatureFor = signatureFor;
  api.replayFor = replayFor;
  api.planFor = planFor;
  api.stopFor = stopFor;
  api.fmtStop = fmtStop;
  api.pageStore = pageStore;
  api.noteQuotes = noteQuotes;
  api.auctionFor = auctionFor;
  api.loadMarket = loadMarket;
  api.marketNow = marketNow;
  api.temperatureNow = temperatureNow;
  api.transmissionNow = transmissionNow;
  api.premiumNow = premiumNow;
  api.auctionPlaybookFor = auctionPlaybookFor;
  return api;
});
/* @generated:decision_kernel:end */
/* @generated:factor_forge:begin — 由 scripts/sync_worker.js 从 assets/factor_forge.js 整份生成，勿在此处手改 */
;/* 观潮 · 自建因子工坊（纯计算，同构：Node 与浏览器都能直接执行）
 *
 * 三件事：
 *   1. 公式解释器：把「ma(vol, 3) / ma(vol, 20)」这样的一行字拆成词、建成语法树、再逐根 K 线算出来。
 *      全程是白名单：只认下面列出的名字、函数和运算符；不认识的一律拒收并说明原因。
 *      不执行任何字符串代码——没有动态求值，没有构造函数，公式永远只是数据。
 *   2. 六个积木模板 + JSON 导入导出（导入的每一条都要重新过一遍解释器）。
 *   3. 滚动样本外体检：样本内（前六成交易日）定阈值 → 空出 11 个交易日禁运 → 冻结样本外（最近一段）验收。
 *      买卖口径沿用 SwingQuantEngine 的样本池：信号次日开盘买（T+1）、拿 5 个交易日、来回 0.30% 摩擦；
 *      「多试几次总能碰对」用 Bailey 降偏夏普扣掉。每来一根新日线，整个窗口往后滚一格。
 *
 * 这里只出数字；数字翻成大白话和红黄绿灯是 GuanChaoKernel.core.factorHealth 的事。 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GuanChaoForge = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  var LIMITS = { EXPR: 240, NODES: 64, DEPTH: 12, WINDOW: 120, DELAY: 60 };
  var MAX_FACTORS = 24;
  var MAX_IMPORT = 65536;
  var EVAL = { HORIZON: 5, EMBARGO: 11, IS_SHARE: 0.6, TOP_SHARE: 0.2, MIN_CROSS: 8, RECENT: 20, CLUSTER_GAP: 4, FRICTION: 0.003 };

  function dict(o) {
    var d = Object.create(null); // 没有原型：查 constructor / __proto__ 这类名字只会得到「不认识」
    Object.keys(o).forEach(function (k) {
      d[k] = o[k];
    });
    return d;
  }
  var NAMES = dict({ close: "收盘价", open: "开盘价", high: "最高价", low: "最低价", vol: "成交量", turn: "换手率", mkt: "大盘（上证指数）收盘", hs300: "沪深300 指数收盘" });
  /* 参数形状：s = 一列数；n = 直接写出来的整数窗口；x = 整数窗口或另一列数（max / min 两用） */
  var FUNCS = dict({
    ma: { sig: "sn", what: "最近 n 天的平均" },
    ema: { sig: "sn", what: "最近 n 天的指数平均（越近的天权重越大）" },
    std: { sig: "sn", what: "最近 n 天的波动（标准差）", min: 2 },
    max: { sig: "sx", what: "最近 n 天的最大值；或两列数里较大的那个" },
    min: { sig: "sx", what: "最近 n 天的最小值；或两列数里较小的那个" },
    atr: { sig: "n", what: "最近 n 天的平均真实波幅", min: 2 },
    rsi: { sig: "n", what: "最近 n 天的涨跌力度（0 到 100）", min: 2 },
    delay: { sig: "sn", what: "n 天前的值", max: LIMITS.DELAY },
    rank_pct: { sig: "sn", what: "今天的值在最近 n 天里排第几（0 最低，1 最高）", min: 2 },
    abs: { sig: "s", what: "绝对值" },
  });
  var ALLOWED = "能用的名字：" + Object.keys(NAMES).join("、") + "；能用的函数：" + Object.keys(FUNCS).join("、") + "。";

  function freeze(o) {
    if (o && typeof o === "object" && !Object.isFrozen(o)) {
      Object.freeze(o);
      Object.keys(o).forEach(function (k) {
        freeze(o[k]);
      });
    }
    return o;
  }
  function fail(msg, pos) {
    return { ok: false, error: msg, pos: pos === undefined ? null : pos };
  }

  /* ---------------- 一、拆词 ---------------- */
  function tokenize(src) {
    var out = [];
    var i = 0;
    while (i < src.length) {
      var ch = src[i];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        i++;
        continue;
      }
      var rest = src.slice(i);
      var m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
      if (m) {
        var v = Number(m[0]);
        if (!isFinite(v)) return fail("第 " + (i + 1) + " 个字符开始的数字太大了。", i);
        out.push({ k: "num", v: v, pos: i });
        i += m[0].length;
        continue;
      }
      m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
      if (m) {
        out.push({ k: "id", v: m[0], pos: i });
        i += m[0].length;
        continue;
      }
      var two = src.slice(i, i + 2);
      if (two === ">=" || two === "<=" || two === "==" || two === "!=") {
        out.push({ k: "op", v: two, pos: i });
        i += 2;
        continue;
      }
      if ("+-*/(),<>".indexOf(ch) >= 0) {
        out.push({ k: "op", v: ch, pos: i });
        i++;
        continue;
      }
      return fail("第 " + (i + 1) + " 个字符「" + ch + "」不认识：公式里只能写数字、名字、+ - * /、比较号、逗号和括号。", i);
    }
    return { ok: true, tokens: out };
  }

  /* ---------------- 二、建语法树（递归下降） ---------------- */
  function parse(expr) {
    if (typeof expr !== "string") return fail("公式必须是一行文字。");
    var src = expr.trim();
    if (!src) return fail("公式是空的。先点一个模板，或者写一个最简单的：close / ma(close, 20)");
    if (src.length > LIMITS.EXPR) return fail("公式太长了（" + src.length + " 个字符，上限 " + LIMITS.EXPR + "）。因子越复杂越容易过拟合，拆简单一点。");
    var tk = tokenize(src);
    if (!tk.ok) return tk;
    var toks = tk.tokens;
    var p = 0;
    var nodes = 0;
    var maxDepth = 0;
    var uses = Object.create(null);
    var err = null;
    function bad(msg, pos) {
      if (!err) err = fail(msg, pos);
      return null;
    }
    function node(n, depth) {
      nodes++;
      if (depth > maxDepth) maxDepth = depth;
      if (nodes > LIMITS.NODES) return bad("公式里的零件太多了（上限 " + LIMITS.NODES + " 个）。拆简单一点。");
      if (depth > LIMITS.DEPTH) return bad("括号套得太深了（上限 " + LIMITS.DEPTH + " 层）。");
      return n;
    }
    function peek() {
      return toks[p] || null;
    }
    function isOp(v) {
      var t = toks[p];
      return !!t && t.k === "op" && t.v === v;
    }
    function windowArg(fn, spec, arg, tok) {
      var lo = spec.min || 1,
        hi = spec.max || LIMITS.WINDOW;
      if (arg.t === "neg" && arg.x && arg.x.t === "num") return bad(fn + " 的天数不能是负数：只能往回看，没有未来的数据可用。", tok.pos);
      if (arg.t !== "num") return bad(fn + " 的天数要直接写一个整数（比如 20），不能写成名字或算式。", tok.pos);
      if (Math.floor(arg.v) !== arg.v || arg.v < lo || arg.v > hi) return bad(fn + " 的天数要是 " + lo + " 到 " + hi + " 之间的整数" + (fn === "delay" && arg.v === 0 ? "（0 天前就是今天，直接写名字即可）" : "") + "。", tok.pos);
      return arg.v;
    }
    function call(nameTok, depth) {
      var fn = nameTok.v;
      var spec = FUNCS[fn];
      if (!spec) return bad("不认识的函数「" + fn + "」。" + ALLOWED, nameTok.pos);
      p++; // (
      var args = [];
      if (!isOp(")")) {
        for (;;) {
          var a = parseCmp(depth + 1);
          if (!a) return null;
          args.push(a);
          if (isOp(",")) {
            p++;
            continue;
          }
          break;
        }
      }
      if (!isOp(")")) return bad(fn + "( 后面少了右括号。", peek() ? peek().pos : src.length);
      p++;
      var sig = spec.sig;
      if (args.length !== sig.length) return bad(fn + " 要 " + sig.length + " 个参数（" + spec.what + "），这里写了 " + args.length + " 个。", nameTok.pos);
      var out = { t: "call", fn: fn, args: [] };
      for (var i = 0; i < sig.length; i++) {
        var kind = sig[i];
        if (kind === "n" || (kind === "x" && args[i].t === "num")) {
          var w = windowArg(fn, spec, args[i], nameTok);
          if (w === null) return null;
          out.n = w;
          if (kind === "x") out.roll = true;
        } else if (kind === "x" && args[i].t === "neg" && args[i].x && args[i].x.t === "num") {
          return bad(fn + " 的天数不能是负数：只能往回看，没有未来的数据可用。", nameTok.pos);
        } else out.args.push(args[i]);
      }
      return node(out, depth);
    }
    function parsePrimary(depth) {
      var t = peek();
      if (!t) return bad("公式没写完：这里应该有一个数、名字或括号。", src.length);
      if (t.k === "num") {
        p++;
        return node({ t: "num", v: t.v }, depth);
      }
      if (t.k === "id") {
        p++;
        if (isOp("(")) return call(t, depth);
        if (FUNCS[t.v]) return bad("「" + t.v + "」是函数，后面要带括号，比如 " + t.v + "(" + (FUNCS[t.v].sig[0] === "s" ? "close" + (FUNCS[t.v].sig.length > 1 ? ", 20" : "") : "14") + ")。", t.pos);
        if (!NAMES[t.v]) return bad("不认识的名字「" + t.v + "」。" + ALLOWED, t.pos);
        uses[t.v] = true;
        return node({ t: "id", name: t.v }, depth);
      }
      if (t.v === "(") {
        p++;
        var inner = parseCmp(depth + 1);
        if (!inner) return null;
        if (!isOp(")")) return bad("少了一个右括号。", peek() ? peek().pos : src.length);
        p++;
        return inner;
      }
      return bad("第 " + (t.pos + 1) + " 个字符「" + t.v + "」放错了地方：这里应该是一个数、名字或括号。", t.pos);
    }
    function parseUnary(depth) {
      if (isOp("-")) {
        p++;
        var x = parseUnary(depth + 1);
        return x ? node({ t: "neg", x: x }, depth) : null;
      }
      return parsePrimary(depth);
    }
    function parseBin(next, ops, depth) {
      var left = next(depth);
      while (left && peek() && peek().k === "op" && ops.indexOf(peek().v) >= 0) {
        var op = toks[p++].v;
        var right = next(depth);
        if (!right) return null;
        left = node({ t: "bin", op: op, a: left, b: right }, depth);
      }
      return left;
    }
    function parseMul(depth) {
      return parseBin(parseUnary, ["*", "/"], depth);
    }
    function parseAdd(depth) {
      return parseBin(parseMul, ["+", "-"], depth);
    }
    var CMP = [">", "<", ">=", "<=", "==", "!="];
    function parseCmp(depth) {
      var left = parseAdd(depth);
      if (left && peek() && peek().k === "op" && CMP.indexOf(peek().v) >= 0) {
        var op = toks[p++].v;
        var right = parseAdd(depth);
        if (!right) return null;
        left = node({ t: "bin", op: op, a: left, b: right }, depth);
        if (left && peek() && peek().k === "op" && CMP.indexOf(peek().v) >= 0) return bad("一处只能比较一次；要连着比，请给前一半加上括号。", peek().pos);
      }
      return left;
    }
    var ast = parseCmp(1);
    if (!err && ast && p < toks.length) bad("第 " + (toks[p].pos + 1) + " 个字符「" + toks[p].v + "」多出来了：两个量之间要有运算符。", toks[p].pos);
    if (err || !ast) return err || fail("公式看不懂。");
    return { ok: true, ast: freeze(ast), nodes: nodes, depth: maxDepth, uses: Object.keys(uses) };
  }

  /* ---------------- 三、逐根 K 线求值（每个值只用当天及之前的数据） ---------------- */
  function fill(n, v) {
    var a = new Array(n);
    for (var i = 0; i < n; i++) a[i] = v;
    return a;
  }
  function rolling(x, n, fn) {
    var N = x.length,
      out = fill(N, NaN);
    for (var i = n - 1; i < N; i++) {
      var ok = true;
      for (var j = i - n + 1; j <= i; j++)
        if (!isFinite(x[j])) {
          ok = false;
          break;
        }
      if (ok) out[i] = fn(x, i - n + 1, i);
    }
    return out;
  }
  var ROLL = {
    ma: function (x, a, b) {
      var s = 0;
      for (var i = a; i <= b; i++) s += x[i];
      return s / (b - a + 1);
    },
    std: function (x, a, b) {
      var n = b - a + 1,
        m = 0,
        s = 0,
        i;
      for (i = a; i <= b; i++) m += x[i];
      m /= n;
      for (i = a; i <= b; i++) s += (x[i] - m) * (x[i] - m);
      return Math.sqrt(s / (n - 1));
    },
    max: function (x, a, b) {
      var m = -Infinity;
      for (var i = a; i <= b; i++) if (x[i] > m) m = x[i];
      return m;
    },
    min: function (x, a, b) {
      var m = Infinity;
      for (var i = a; i <= b; i++) if (x[i] < m) m = x[i];
      return m;
    },
    rank_pct: function (x, a, b) {
      var k = 0;
      for (var i = a; i <= b; i++) if (x[i] <= x[b]) k++;
      return k / (b - a + 1);
    },
  };
  function ema(x, n) {
    var N = x.length,
      out = fill(N, NaN),
      alpha = 2 / (n + 1);
    for (var i = n - 1; i < N; i++) {
      if (!isFinite(x[i])) continue;
      if (isFinite(out[i - 1])) out[i] = out[i - 1] + alpha * (x[i] - out[i - 1]);
      else {
        var s = 0,
          ok = true;
        for (var j = i - n + 1; j <= i; j++) {
          if (!isFinite(x[j])) ok = false;
          s += x[j];
        }
        if (ok) out[i] = s / n;
      }
    }
    return out;
  }
  function atr(cols, n) {
    var N = cols.close.length,
      out = fill(N, NaN);
    for (var i = n; i < N; i++) {
      var s = 0;
      for (var j = i - n + 1; j <= i; j++) s += Math.max(cols.high[j] - cols.low[j], Math.abs(cols.high[j] - cols.close[j - 1]), Math.abs(cols.low[j] - cols.close[j - 1]));
      out[i] = s / n;
    }
    return out;
  }
  /* Wilder 平滑，和 SwingQuantEngine 的 RSI14 同一个算法、同样保留两位小数 */
  function rsi(c, n) {
    var N = c.length,
      out = fill(N, NaN);
    if (N <= n) return out;
    var up = 0,
      dn = 0,
      i,
      d;
    for (i = 1; i <= n; i++) {
      d = c[i] - c[i - 1];
      if (d > 0) up += d;
      else dn -= d;
    }
    up /= n;
    dn /= n;
    out[n] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    for (i = n + 1; i < N; i++) {
      d = c[i] - c[i - 1];
      up = (up * (n - 1) + (d > 0 ? d : 0)) / n;
      dn = (dn * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    }
    return out;
  }
  var BIN = dict({
    "+": function (a, b) { return a + b; },
    "-": function (a, b) { return a - b; },
    "*": function (a, b) { return a * b; },
    "/": function (a, b) { return b === 0 ? NaN : a / b; },
    ">": function (a, b) { return a > b ? 1 : 0; },
    "<": function (a, b) { return a < b ? 1 : 0; },
    ">=": function (a, b) { return a >= b ? 1 : 0; },
    "<=": function (a, b) { return a <= b ? 1 : 0; },
    "==": function (a, b) { return a === b ? 1 : 0; },
    "!=": function (a, b) { return a !== b ? 1 : 0; },
  });
  function run(nd, cols, N) {
    var i, out, a, b;
    switch (nd.t) {
      case "num":
        return fill(N, nd.v);
      case "id":
        return cols[nd.name];
      case "neg":
        a = run(nd.x, cols, N);
        out = new Array(N);
        for (i = 0; i < N; i++) out[i] = -a[i];
        return out;
      case "bin":
        a = run(nd.a, cols, N);
        b = run(nd.b, cols, N);
        out = new Array(N);
        var f = BIN[nd.op];
        for (i = 0; i < N; i++) {
          var v = isFinite(a[i]) && isFinite(b[i]) ? f(a[i], b[i]) : NaN;
          out[i] = isFinite(v) ? v : NaN;
        }
        return out;
      case "call":
        if (nd.fn === "atr") return atr(cols, nd.n);
        if (nd.fn === "rsi") return rsi(cols.close, nd.n);
        a = run(nd.args[0], cols, N);
        if (nd.fn === "abs") {
          out = new Array(N);
          for (i = 0; i < N; i++) out[i] = Math.abs(a[i]);
          return out;
        }
        if (nd.fn === "ema") return ema(a, nd.n);
        if (nd.fn === "delay") {
          out = fill(N, NaN);
          for (i = nd.n; i < N; i++) out[i] = a[i - nd.n];
          return out;
        }
        if ((nd.fn === "max" || nd.fn === "min") && !nd.roll) {
          b = run(nd.args[1], cols, N);
          out = new Array(N);
          for (i = 0; i < N; i++) out[i] = isFinite(a[i]) && isFinite(b[i]) ? (nd.fn === "max" ? Math.max(a[i], b[i]) : Math.min(a[i], b[i])) : NaN;
          return out;
        }
        return rolling(a, nd.n, ROLL[nd.fn]);
    }
    return fill(N, NaN);
  }
  function columns(bars, extra) {
    var N = bars.length;
    var cols = { close: new Array(N), open: new Array(N), high: new Array(N), low: new Array(N), vol: new Array(N), turn: new Array(N), mkt: new Array(N), hs300: new Array(N) };
    var byDate = function (list) {
      if (!Array.isArray(list)) return null;
      var m = Object.create(null);
      for (var j = 0; j < list.length; j++) if (list[j] && list[j].d) m[list[j].d] = Number(list[j].c);
      return m;
    };
    var mk = byDate(extra && extra.mkt);
    var hs = byDate(extra && extra.hs300);
    for (var i = 0; i < N; i++) {
      var b = bars[i] || {};
      cols.close[i] = Number(b.c);
      cols.open[i] = Number(b.o);
      cols.high[i] = Number(b.h);
      cols.low[i] = Number(b.l);
      cols.vol[i] = Number(b.v);
      // 换手率：日线里带了才有；不带就是 NaN，不拿成交量去猜
      cols.turn[i] = b.turn !== undefined && b.turn !== null ? Number(b.turn) : NaN;
      cols.mkt[i] = mk && mk[b.d] > 0 ? mk[b.d] : NaN;
      cols.hs300[i] = hs && hs[b.d] > 0 ? hs[b.d] : NaN;
    }
    return cols;
  }
  /* 数据集里沪深300 日线挂在哪：显式的 hs300_bars，或指数日线表里的 sh000300。没有就是没有，hs300 那一列全是 NaN。 */
  function hs300Of(ds) {
    if (!ds) return null;
    if (Array.isArray(ds.hs300_bars) && ds.hs300_bars.length) return ds.hs300_bars;
    var ib = ds.index_bars && ds.index_bars.sh000300;
    return Array.isArray(ib) && ib.length ? ib : null;
  }
  /* bars：已清洗的日线（旧 → 新）；extra.mkt：大盘日线，用来算 mkt；extra.hs300：沪深300 日线。返回每根 K 线一个值，算不出来的是 NaN。 */
  function compute(expr, bars, extra) {
    var pr = typeof expr === "string" ? parse(expr) : expr && expr.ok ? expr : fail("公式看不懂。");
    if (!pr.ok) return pr;
    if (!Array.isArray(bars) || !bars.length) return fail("没有日线，算不了。");
    var series = run(pr.ast, columns(bars, extra), bars.length);
    return { ok: true, series: series, uses: pr.uses };
  }

  /* ---------------- 四、六个积木模板 ---------------- */
  var TEMPLATES = freeze([
    {
      id: "tpl_shrink_pullback",
      name: "缩量回踩比",
      expr: "ma(vol, 3) / ma(vol, 20)",
      dir: -1,
      plain: "最近三天的成交量，是平时（二十天平均）的几成。",
      teach: "股价回落的时候，如果成交量也跟着缩下来，说明想卖的人不多，只是没人追；放着量往下掉才是真有人在跑。这个数越小，回踩越「安静」。",
      tweak: "把 3 改成 5 看得更稳，改成 1 更灵敏但更吵。每改一次都算多试一次，灯会更难绿，改之前先想清楚为什么改。",
    },
    {
      id: "tpl_breakout_thrust",
      name: "放量突破推力",
      expr: "(close / delay(max(high, 20), 1) - 1) * (vol / ma(vol, 20))",
      dir: 1,
      plain: "收盘价比此前二十天的最高价高出多少，再乘上当天成交量是平时的几倍。",
      teach: "突破前高那天，有没有真金白银跟上。价格过了前高但量没放大，多半是假突破；又过前高、量又是平时的一倍半以上，才算有推力。没过前高时这个数是负的。",
      tweak: "把 20 改成 60 只看更大级别的突破。别把乘号后面那一半删掉，没有成交量确认的突破最容易骗人。",
    },
    {
      id: "tpl_upper_shadow",
      name: "长上影抛压比",
      expr: "(high - max(open, close)) / (high - low + 0.01)",
      dir: -1,
      plain: "上影线占当天整根 K 线的几成（0 是没有上影线，接近 1 是冲高后全被砸回来）。",
      teach: "盘中冲上去又被卖回来，留下一根长长的上影线，说明上面有人等着卖。这个数越大，抛压越重；连着几天都大，更要小心。",
      tweak: "想看连续几天的抛压，把整条公式包进 ma( … , 3)。分母里的 0.01 只是防止一字板时除以零，不用动。",
    },
    {
      id: "tpl_relative_strength",
      name: "20日抗跌相对强度",
      expr: "(close / delay(close, 20)) / (mkt / delay(mkt, 20)) - 1",
      dir: 1,
      plain: "这二十天里，它比大盘多涨了多少（或者少跌了多少）。",
      teach: "大盘跌的时候它不怎么跌，大盘一企稳它先涨，这种票有人护着。正数是比大盘强，负数是比大盘弱。它比的是相对强弱，不是自己涨了多少。",
      tweak: "把两处 20 同时改成 10 看短期强弱，改成 60 看中期。两处要一起改，否则比的就不是同一段时间。",
    },
    {
      id: "tpl_vol_squeeze",
      name: "波动率压缩比",
      expr: "std(close, 5) / std(close, 20)",
      dir: -1,
      plain: "最近五天的波动，是最近二十天波动的几成。",
      teach: "股价横着走、每天的涨跌越来越小，像弹簧被压紧，之后往往会选一个方向走出来。这个数越小，压得越紧。它只说「快要动了」，不说往哪边动。",
      tweak: "它不分方向，最好和「放量突破推力」一起看。试得越多越容易碰巧好看，换参数前先看一眼体检卡上的「试了几个」。",
    },
    {
      id: "tpl_accumulation_slope",
      name: "资金持续吸筹斜率",
      expr: "(ma((close - low - (high - close)) / (high - low + 0.01) * vol, 5) - ma((close - low - (high - close)) / (high - low + 0.01) * vol, 20)) / ma(vol, 20)",
      dir: 1,
      plain: "收盘是不是越来越常收在当天高位、而且带着量：近五天比近二十天强多少。",
      teach: "一天里收在高位，说明尾盘有人愿意接；带着量收在高位，说明接的人花了真钱。近五天比近二十天更强，就是有人在持续往里买。负数则是越来越常收在低位。",
      tweak: "把 5 改成 10 更平滑。这条公式已经够长了，再往里加条件之前，先看它在冻结样本外是不是还站得住。",
    },
  ]);
  /* 内置十项的「说好的方向」：各自公式页上写的偏买区间在数轴的哪一头 */
  var BUILTINS = freeze([
    { id: "RSV20", dir: -1 }, { id: "RESI20", dir: -1 }, { id: "IMXD20", dir: 1 }, { id: "ER20", dir: -1 }, { id: "CORD20", dir: 1 },
    { id: "WVMA20", dir: -1 }, { id: "CMF20", dir: 1 }, { id: "ALPHA54", dir: 1 }, { id: "RSI14", dir: -1 }, { id: "BIAS20", dir: -1 },
  ]);

  /* ---------------- 五、校验 + JSON 导入导出 ---------------- */
  var BAD_TEXT = /[<>&"'`\\\u0000-\u001f]/;
  function hashId(text) {
    var h = 5381;
    for (var i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return "f_" + h.toString(36);
  }
  function validateFactor(def) {
    if (!def || typeof def !== "object") return fail("这一条不是一个因子。");
    var name = typeof def.name === "string" ? def.name.trim() : "";
    if (!name) return fail("因子要有个名字。");
    if (name.length > 24) return fail("名字太长了（上限 24 个字）。");
    if (BAD_TEXT.test(name)) return fail("名字里不能有尖括号、引号这类符号。");
    var pr = parse(def.expr);
    if (!pr.ok) return fail("公式不能用：" + pr.error);
    var dir = def.dir === undefined || def.dir === 1 ? 1 : def.dir === -1 ? -1 : null;
    if (dir === null) return fail("方向只能是 1（数值越大越好）或 -1（数值越小越好）。");
    var expr = String(def.expr).trim();
    var note = typeof def.note === "string" ? def.note.replace(new RegExp(BAD_TEXT.source, "g"), "").slice(0, 80) : "";
    var id = typeof def.id === "string" && /^[A-Za-z0-9_\-]{1,32}$/.test(def.id) ? def.id : hashId(name + "|" + expr);
    return { ok: true, factor: { id: id, name: name, expr: expr, dir: dir, note: note } };
  }
  function exportJson(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (f) {
      var v = validateFactor(f);
      if (v.ok) out.push(v.factor);
    });
    return JSON.stringify({ kind: "guanchao-factors", v: 1, factors: out }, null, 2);
  }
  function importJson(text) {
    if (typeof text !== "string" || !text.trim()) return fail("没有内容可导入。");
    if (text.length > MAX_IMPORT) return fail("文件太大了（上限 64KB）。");
    var j = null;
    try {
      j = JSON.parse(text);
    } catch (e) {
      return fail("这不是一份 JSON：复制时可能少了括号或引号。");
    }
    if (!j || typeof j !== "object" || j.kind !== "guanchao-factors" || !Array.isArray(j.factors)) return fail("这不是观潮导出的因子文件（缺少 kind: guanchao-factors 或 factors 列表）。");
    var kept = [],
      rejected = [],
      seen = Object.create(null);
    j.factors.forEach(function (raw, idx) {
      var label = raw && typeof raw === "object" && typeof raw.name === "string" ? raw.name.slice(0, 24) : "第 " + (idx + 1) + " 条";
      var v = validateFactor(raw);
      if (!v.ok) return void rejected.push({ name: label, why: v.error });
      if (kept.length >= MAX_FACTORS) return void rejected.push({ name: label, why: "超过 " + MAX_FACTORS + " 个的上限，没有导入。" });
      var f = v.factor;
      var id = f.id,
        k = 2;
      while (seen[id]) id = (f.id + "_" + k++).slice(-32);
      seen[id] = true;
      f.id = id;
      kept.push(f);
    });
    return { ok: true, factors: kept, rejected: rejected };
  }

  /* ---------------- 六、滚动样本外体检 ---------------- */
  function ranks(a) {
    var idx = a
      .map(function (v, i) {
        return [v, i];
      })
      .sort(function (x, y) {
        return x[0] - y[0];
      });
    var r = new Array(a.length);
    var i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      var avg = (i + j) / 2 + 1;
      for (var k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  }
  function spearman(x, y) {
    var n = x.length;
    if (n < 3) return null;
    var rx = ranks(x),
      ry = ranks(y);
    var mx = 0,
      my = 0,
      i;
    for (i = 0; i < n; i++) {
      mx += rx[i];
      my += ry[i];
    }
    mx /= n;
    my /= n;
    var sxy = 0,
      sxx = 0,
      syy = 0;
    for (i = 0; i < n; i++) {
      sxy += (rx[i] - mx) * (ry[i] - my);
      sxx += (rx[i] - mx) * (rx[i] - mx);
      syy += (ry[i] - my) * (ry[i] - my);
    }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
  }
  function r4(v) {
    return Math.round(v * 10000) / 10000;
  }
  function unverified(def, why) {
    return { status: "UNVERIFIED", id: def && def.id, dir: def && def.dir === -1 ? -1 : 1, reason: why };
  }
  /* def：{id,name,expr,dir} 或内置项 {id,dir,builtin:true}；dataset：{watchlist, stock_bars, sse_bars}；opts.trials：这次一共试了几个因子 */
  function evaluate(def, dataset, opts) {
    def = def || {};
    var engine = (opts && opts.engine) || root.SwingQuantEngine;
    if (!engine || !engine.samplePool) return unverified(def, "统计引擎没有加载。");
    var dir = def.dir === -1 ? -1 : 1;
    var pr = null;
    if (!def.builtin) {
      pr = parse(def.expr);
      if (!pr.ok) return unverified(def, "公式不能用：" + pr.error);
    }
    var ds = dataset || {};
    var pool = engine.samplePool(ds);
    var samples = (pool && pool.samples) || [];
    var dates = (pool && pool.datesSorted) || [];
    if (samples.length < 200 || dates.length < 40) return unverified(def, "股票池里的历史样本太少（" + samples.length + " 个），没法分出样本内和样本外。");
    var T = dates.length;
    var cut = Math.floor(T * EVAL.IS_SHARE);
    var oosFrom = cut + EVAL.EMBARGO;
    if (T - oosFrom < EVAL.MIN_CROSS) return unverified(def, "历史太短：留出 " + EVAL.EMBARGO + " 天禁运之后，样本外不足 " + EVAL.MIN_CROSS + " 个交易日。");
    var isEnd = dates[cut - 1],
      oosStart = dates[oosFrom];
    // 每只票算一遍整列；样本池里的 tauIdx 就是这列的下标（同一份清洗后的日线）
    var seriesOf = Object.create(null);
    var barsOf = Object.create(null);
    var valueAt = function (s) {
      if (def.builtin) return Number(s.feat && s.feat[def.id]);
      if (!seriesOf[s.code]) {
        barsOf[s.code] = engine.cleanTradableBars(ds.stock_bars && ds.stock_bars[s.code]);
        seriesOf[s.code] = run(pr.ast, columns(barsOf[s.code], { mkt: ds.sse_bars, hs300: hs300Of(ds) }), barsOf[s.code].length);
      }
      return seriesOf[s.code][s.tauIdx];
    };
    var rows = [];
    var lo = Infinity,
      hi = -Infinity;
    for (var i = 0; i < samples.length; i++) {
      var v = valueAt(samples[i]);
      if (!isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      rows.push({ v: v, s: samples[i] });
    }
    if (rows.length < 200) return unverified(def, pr && pr.uses.indexOf("turn") >= 0 ? "日线里没有换手率这一列，带 turn 的公式算不出来。" : pr && pr.uses.indexOf("mkt") >= 0 && !Array.isArray(ds.sse_bars) ? "没有大盘日线，带 mkt 的公式算不出来。" : pr && pr.uses.indexOf("hs300") >= 0 && !hs300Of(ds) ? "沪深300 的日线还没取到，带 hs300 的公式暂时算不出来（稍等几秒会自动补上）。" : "这个公式在现有日线上算不出足够多的数（只有 " + rows.length + " 个）。");
    if (!(hi - lo > 1e-12)) return unverified(def, "所有股票每一天的读数都一样，没有区分度，排不出先后。");
    // 阈值只用样本内那段日线上的读数来定（不看标签、不看之后的任何一根 K 线），定完就冻结
    var isVals = [];
    if (def.builtin) {
      rows.forEach(function (r) {
        if (r.s.date <= isEnd) isVals.push(r.v);
      });
    } else {
      Object.keys(seriesOf).forEach(function (code) {
        var bb = barsOf[code],
          ss = seriesOf[code];
        for (var k = 20; k < bb.length && bb[k].d <= isEnd; k++) if (isFinite(ss[k])) isVals.push(ss[k]);
      });
    }
    if (isVals.length < 100) return unverified(def, "样本内能算出数的只有 " + isVals.length + " 个，定不了阈值。");
    isVals.sort(function (a, b) {
      return a - b;
    });
    var q = dir === 1 ? 1 - EVAL.TOP_SHARE : EVAL.TOP_SHARE;
    var threshold = isVals[Math.min(isVals.length - 1, Math.max(0, Math.round(q * (isVals.length - 1))))];
    var block = function (from, to) {
      var byDate = Object.create(null);
      var picked = [];
      var lastTau = Object.create(null);
      rows.forEach(function (r) {
        var d = r.s.date;
        if (d < from || d > to) return;
        (byDate[d] = byDate[d] || []).push(r);
        if (dir === 1 ? r.v >= threshold : r.v <= threshold) {
          var c = r.s.code;
          if (lastTau[c] !== undefined && Math.abs(r.s.tauIdx - lastTau[c]) <= EVAL.CLUSTER_GAP) return;
          lastTau[c] = r.s.tauIdx;
          picked.push(r.s);
        }
      });
      var ics = [];
      var perDate = [];
      Object.keys(byDate)
        .sort()
        .forEach(function (d) {
          var g = byDate[d];
          if (g.length < EVAL.MIN_CROSS) return;
          var ic = spearman(
            g.map(function (r) { return r.v; }),
            g.map(function (r) { return r.s.fwd[EVAL.HORIZON].ret; })
          );
          if (ic !== null) {
            ics.push(ic);
            perDate.push({ d: d, ic: ic });
          }
        });
      var st = engine.summarizeMatches(picked)[EVAL.HORIZON];
      return { ic: ics.length ? r4(ics.reduce(function (a, b) { return a + b; }, 0) / ics.length) : null, icDates: ics.length, n: picked.length, winRate: st.winRate, payoff: st.payoff, meanRet: st.meanRet, medianRet: st.medianRet, picked: picked, perDate: perDate };
    };
    var IS = block(dates[0], isEnd);
    var OOS = block(oosStart, dates[T - 1]);
    if (IS.ic === null || OOS.ic === null) return unverified(def, "同一天能排序的股票不足 " + EVAL.MIN_CROSS + " 只，算不出排序相关。");
    var tail = OOS.perDate.slice(-EVAL.RECENT);
    var recent = { dates: tail.length, ic: tail.length >= 5 ? r4(tail.reduce(function (a, b) { return a + b.ic; }, 0) / tail.length) : null, from: tail.length ? tail[0].d : "", to: tail.length ? tail[tail.length - 1].d : "" };
    var trials = Math.max(1, Math.round(Number(opts && opts.trials) || 1));
    var gate = engine.evaluateOverfittingGates(IS.picked.concat(OOS.picked), dates, 1, trials);
    var slim = function (b) {
      return { ic: b.ic, icDates: b.icDates, n: b.n, winRate: b.winRate, payoff: b.payoff, meanRet: b.meanRet, medianRet: b.medianRet };
    };
    return {
      status: "OK",
      id: def.id,
      dir: dir,
      reason: "",
      horizon: EVAL.HORIZON,
      friction: EVAL.FRICTION,
      tPlus1: true,
      trials: trials,
      threshold: r4(threshold),
      thresholdFrom: "IS",
      topShare: EVAL.TOP_SHARE,
      split: { embargo: EVAL.EMBARGO, totalDates: T, isDates: cut, embargoDates: EVAL.EMBARGO, oosDates: T - oosFrom, isStart: dates[0], isEnd: isEnd, oosStart: oosStart, oosEnd: dates[T - 1] },
      is: slim(IS),
      oos: slim(OOS),
      recent: recent,
      dsrPct: gate.dsrPct,
      nEff: gate.nEff,
    };
  }
  /* 排行榜：内置十项 + 六个模板 + 自建。榜上有几行，就算试了几个因子（降偏夏普按这个数扣水分）。 */
  function leaderboard(dataset, mine, opts) {
    var defs = BUILTINS.map(function (b) {
      return { kind: "builtin", id: b.id, name: b.id, expr: "", dir: b.dir, builtin: true };
    })
      .concat(
        TEMPLATES.map(function (t) {
          return { kind: "template", id: t.id, name: t.name, expr: t.expr, dir: t.dir };
        })
      )
      .concat(
        (Array.isArray(mine) ? mine : []).slice(0, MAX_FACTORS).map(function (f) {
          return { kind: "mine", id: f.id, name: f.name, expr: f.expr, dir: f.dir === -1 ? -1 : 1 };
        })
      );
    var trials = Math.max(defs.length, Math.round(Number(opts && opts.trials) || 0));
    var split = null;
    var rows = defs.map(function (d) {
      var st = evaluate(d, dataset, { trials: trials, engine: opts && opts.engine });
      if (st.status === "OK" && !split) split = st.split;
      return { kind: d.kind, id: d.id, name: d.name, expr: d.expr, dir: d.dir, stats: st };
    });
    var score = function (r) {
      return r.stats.status === "OK" ? r.stats.oos.ic * r.dir : -9;
    };
    rows.sort(function (a, b) {
      return score(b) - score(a);
    });
    return { rows: rows, trials: trials, split: split };
  }
  /* 一只股票今天的读数（给「现在读数是多少」用）；算不出来是 null */
  function lastValue(expr, bars, extra) {
    var r = compute(expr, bars, extra);
    if (!r.ok) return null;
    var v = r.series[r.series.length - 1];
    return isFinite(v) ? v : null;
  }

  /* ---------------- 七、中文积木：三个下拉框拼出一条合法公式 ----------------
   * 「找什么盘面现象」×「观察几天窗口」×「跟谁比」→ 一条能过上面白名单解释器的公式 + 逐段大白话。
   * 这里只是把写公式的手换成点选：拼出来的东西和手写的一样要过样本外体检，不会因为是积木就给绿灯。
   * 「跟自身 20 日常态比」统一用 rank_pct(…, 20)：今天的读数在自己最近 20 天里排第几；
   * 「跟沪深300 大盘比」统一是「它的读数 减 沪深300 的同一个读数」（hs300 = 沪深300 指数收盘，真实日线）。 */
  var BOX = "(close - min(low, N)) / (max(high, N) - min(low, N))";
  var CLV = "(close - low) / (high - low)";
  var LEGO_WHAT = [
    {
      id: "dip_floor",
      label: "缩量回踩地板",
      hint: "跌回最近一段的箱底，而且成交在萎缩（没人抢着卖）",
      self: { expr: BOX + " + rank_pct(vol, 20)", dir: -1, words: [[BOX, "收盘价站在最近 N 天箱体的哪个高度：0 是地板，1 是天花板"], ["rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越接近 0 越缩量"], ["+", "两个数加起来：越小 = 越贴地板、越缩量"]] },
      hs300: { expr: BOX + " - (hs300 - min(hs300, N)) / (max(hs300, N) - min(hs300, N)) + rank_pct(vol, 20)", dir: -1, words: [[BOX, "收盘价站在最近 N 天箱体的哪个高度：0 是地板，1 是天花板"], ["(hs300 - min(hs300, N)) / (max(hs300, N) - min(hs300, N))", "沪深300 自己站在它 N 天箱体的哪个高度"], ["-", "相减：它比大盘更贴近地板多少"], ["rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越接近 0 越缩量"]] },
    },
    {
      id: "break_high",
      label: "放量突破前高",
      hint: "收盘站上最近一段的最高价，而且成交明显放大（有人真金白银在买）",
      self: { expr: "(close / delay(max(high, N), 1) - 1) * (1 + rank_pct(vol, 20))", dir: 1, words: [["delay(max(high, N), 1)", "到昨天为止，最近 N 天的最高价（今天不算，防止自己跟自己比）"], ["close / … - 1", "今天收盘比这个前高高出百分之几：正数 = 突破了"], ["1 + rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越放量，乘数越接近 2"]] },
      hs300: { expr: "(close / delay(max(high, N), 1) - hs300 / delay(max(hs300, N), 1)) * (1 + rank_pct(vol, 20))", dir: 1, words: [["close / delay(max(high, N), 1)", "今天收盘 ÷ 到昨天为止最近 N 天的最高价：大于 1 = 突破了"], ["hs300 / delay(max(hs300, N), 1)", "沪深300 的同一个比值"], ["-", "相减：它比大盘离突破更近（或突破得更多）多少"], ["1 + rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越放量，乘数越接近 2"]] },
    },
    {
      id: "resilient",
      label: "大盘跌它抗跌",
      hint: "这几天大盘在跌，它跌得少、甚至在涨",
      self: { expr: "rank_pct(close / delay(close, N) - 1, 20)", dir: 1, words: [["close / delay(close, N) - 1", "最近 N 天它一共涨跌了百分之几"], ["rank_pct(…, 20)", "这个涨跌幅在它自己最近 20 天里排第几：越接近 1 = 比自己平时强"]] },
      hs300: { expr: "(close / delay(close, N) - 1) - (hs300 / delay(hs300, N) - 1)", dir: 1, words: [["close / delay(close, N) - 1", "最近 N 天它一共涨跌了百分之几"], ["hs300 / delay(hs300, N) - 1", "同样这 N 天，沪深300 涨跌了百分之几"], ["-", "相减：它比大盘多涨（或少跌）了多少。大盘跌 3%、它只跌 1%，读数就是 +2%"]] },
    },
    {
      id: "squeeze",
      label: "波动越缩越紧",
      hint: "每天的涨跌幅越来越小，像弹簧被压紧，常出现在变盘之前",
      self: { expr: "rank_pct(std(close, N) / ma(close, N), 20)", dir: -1, words: [["std(close, N) / ma(close, N)", "最近 N 天收盘价的波动，占股价的百分之几"], ["rank_pct(…, 20)", "这个波动在它自己最近 20 天里排第几：越接近 0 = 压得越紧"]] },
      hs300: { expr: "std(close / delay(close, 1) - 1, N) - std(hs300 / delay(hs300, 1) - 1, N)", dir: -1, words: [["std(close / delay(close, 1) - 1, N)", "最近 N 天，它每天涨跌幅的波动有多大"], ["std(hs300 / delay(hs300, 1) - 1, N)", "同样这 N 天，沪深300 每天涨跌幅的波动"], ["-", "相减：它比大盘更安静多少（负数 = 比大盘还稳）"]] },
    },
    {
      id: "close_bid",
      label: "连续尾盘吸筹",
      hint: "连着几天收盘都收在当天的高位，说明收盘前总有人在买",
      self: { expr: "rank_pct(ma(" + CLV + ", N), 20)", dir: 1, words: [[CLV, "收盘价站在当天最低到最高之间的哪个位置：1 = 收在最高，0 = 收在最低"], ["ma(…, N)", "最近 N 天的平均收盘位置"], ["rank_pct(…, 20)", "这个平均值在它自己最近 20 天里排第几：越接近 1 = 尾盘越强"]] },
      hs300: { expr: "ma(" + CLV + ", N) - (hs300 / delay(hs300, N) - 1)", dir: 1, words: [[CLV, "收盘价站在当天最低到最高之间的哪个位置：1 = 收在最高，0 = 收在最低"], ["ma(…, N)", "最近 N 天的平均收盘位置"], ["hs300 / delay(hs300, N) - 1", "同样这 N 天，沪深300 涨跌了百分之几"], ["-", "相减：大盘越弱、它还天天收在高位，读数越大（逆势有人接）"]] },
    },
  ];
  var LEGO_WIN = [3, 5, 10, 20];
  var LEGO_REF = [
    { id: "self", label: "自身 20 日常态", hint: "跟它自己最近 20 天的平常水平比" },
    { id: "hs300", label: "沪深300 大盘", hint: "跟沪深300 指数同一段时间的表现比" },
  ];
  function legoCompose(pick) {
    pick = pick || {};
    var what = null,
      ref = null;
    LEGO_WHAT.forEach(function (w) {
      if (w.id === pick.what) what = w;
    });
    LEGO_REF.forEach(function (r) {
      if (r.id === pick.ref) ref = r;
    });
    var win = Number(pick.win);
    if (!what) return fail("先选一个要找的盘面现象。");
    if (LEGO_WIN.indexOf(win) < 0) return fail("观察窗口只能选 3、5、10、20 天。");
    if (!ref) return fail("选一下跟谁比。");
    var tpl = what[ref.id];
    var sub = function (t) {
      return t.replace(/\bN\b/g, String(win));
    };
    var expr = sub(tpl.expr);
    var pr = parse(expr);
    if (!pr.ok) return fail("这块积木拼不出合法公式：" + pr.error);
    return {
      ok: true,
      what: what.id,
      win: win,
      ref: ref.id,
      name: what.label + "·" + win + "天·" + (ref.id === "self" ? "比自己" : "比沪深300"),
      expr: expr,
      dir: tpl.dir,
      nodes: pr.nodes,
      uses: pr.uses,
      plain: "在找「" + what.label + "」：" + what.hint + "。看最近 " + win + " 天，跟" + ref.label + "比。读数越" + (tpl.dir === -1 ? "小" : "大") + "，越符合这个现象。",
      words: tpl.words.map(function (w) {
        return { code: sub(w[0]), zh: sub(w[1]).replace(/\bN\b/g, String(win)) };
      }),
    };
  }
  var LEGO = freeze({
    WHAT: LEGO_WHAT.map(function (w) {
      return { id: w.id, label: w.label, hint: w.hint };
    }),
    WIN: LEGO_WIN,
    REF: LEGO_REF,
  });

  var core = { LIMITS: LIMITS, MAX_FACTORS: MAX_FACTORS, EVAL: EVAL, NAMES: NAMES, FUNCS: FUNCS, TEMPLATES: TEMPLATES, BUILTINS: BUILTINS, parse: parse, compute: compute, lastValue: lastValue, validateFactor: validateFactor, exportJson: exportJson, importJson: importJson, evaluate: evaluate, leaderboard: leaderboard, spearman: spearman, LEGO: LEGO, legoCompose: legoCompose, hs300Of: hs300Of, columns: columns, run: run };
  return { core: core };
});
/* @generated:factor_forge:end */
/* @generated:paper_sim:begin — 由 scripts/sync_worker.js 从 assets/paper_sim.js 整份生成，勿在此处手改 */
;/* 观潮 · 云端静默模拟盘（纯计算、确定性、同构：边缘 Worker 与浏览器执行同一份代码）
 *
 * 它回答一个问题：「这个战法 / 因子，如果从今天起老老实实照着做，会怎么样？」
 * 不回测过去，只往后跟跑；每个交易日收盘后结算一次，全程不需要人盯。
 *
 * 五条铁律（每一条都有对应的单元测试）：
 *   1. 零未来函数：T 日收盘出信号 → 生成委托并「锁单」→ T+1 日用真实开盘价成交。
 *      委托的锁单时间必须早于成交日 09:15；晚于它的委托一律作废，不允许事后补一笔「昨天本该买」的成交。
 *   2. 幂等：同一个交易日只结算一次；重复触发不产生任何变化。已锁定的委托只会被成交、顺延或作废，永远不会被改写。
 *   3. A 股规矩：100 股整手（科创板一手起步 200 股）、T+1（今天买的明天才能卖）、一字涨停买不进、一字跌停卖不出、
 *      停牌日不成交、科创板 688 需要账户权限。
 *   4. 摩擦成本：买卖各 0.15%（来回 0.30%），买入价上浮、卖出价下浮，直接从现金里扣。
 *   5. 价位只认决策内核：买入区上沿、硬止损、第一减仓位都取自 GuanChaoKernel.core.decide 在信号日的读数，
 *      并在下单时锁定；每笔委托的止损距离不得超过 7%，单笔风险不超过本金的 1%。
 *
 * 数据只来自已结算的前复权日线（边缘 KV 的 eod:* 归档）。数据没到齐就等，不拿旧数据硬算。
 * 依赖通过 deps 注入：{ kernel: GuanChaoKernel.core, engine: SwingQuantEngine, forge: GuanChaoForge.core }。 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GuanChaoPaper = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  var VERSION = "1.0.0";
  var LIMITS = {
    SLOTS: 3,
    UNIVERSE: 24,
    CAPITALS: [50000, 100000, 200000],
    DEFAULT_CAPITAL: 100000,
    SIDE_COST: 0.0015, // 单边 0.15%，来回 0.30%
    LOT: 100,
    STAR_MIN_LOT: 200,
    HORIZON: 5, // 最多拿 5 个交易日
    RISK_PCT: 1, // 单笔风险 ≤ 本金 1%
    STOP_MAX_PCT: 7, // 止损距离 ≤ 7%
    POS_CAP_PCT: 30, // 单只 ≤ 本金 30%
    MAX_POS: 4,
    TOP_SHARE: 0.2, // 因子类策略：只看横截面排前两成的
    MIN_CROSS: 5,
    MIN_BARS: 60,
    READY_SHARE: 0.8, // 股票池至少八成有新鲜归档才起跑
    EQUITY_KEEP: 260,
    TRADES_KEEP: 200,
    BENCH: "sh000300",
    MKT: "sh000001",
  };
  var KINDS = { preset: "内置战法", rules: "自定条件", builtin: "内置因子", template: "积木模板", custom: "自建因子" };
  var FACTOR_IDS = ["RSV20", "RESI20", "IMXD20", "ER20", "CORD20", "WVMA20", "CMF20", "ALPHA54", "RSI14", "BIAS20"];
  var BAD_TEXT = /[<>&"'`\\\u0000-\u001f]/g;

  function num(v) {
    var x = Number(v);
    return v === null || v === undefined || v === "" || !isFinite(x) ? null : x;
  }
  function r2(v) {
    return Math.round(Number(v) * 100) / 100;
  }
  function r4(v) {
    return Math.round(Number(v) * 10000) / 10000;
  }
  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }
  function isDate(d) {
    return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  }
  /* 北京时间某天某时刻的毫秒数（A 股日历只用北京时间） */
  function bjMs(d, h, m) {
    var p = d.split("-");
    return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), h - 8, m);
  }
  function closeMs(d) {
    return bjMs(d, 15, 30);
  }
  function openMs(d) {
    return bjMs(d, 9, 15);
  }
  function bjStamp(ms) {
    var t = new Date(ms + 8 * 3600000);
    var z = function (n) {
      return (n < 10 ? "0" : "") + n;
    };
    return t.getUTCFullYear() + "-" + z(t.getUTCMonth() + 1) + "-" + z(t.getUTCDate()) + " " + z(t.getUTCHours()) + ":" + z(t.getUTCMinutes());
  }
  function isStar(code) {
    return /^(688|689)/.test(String(code));
  }
  function minLot(code) {
    return isStar(code) ? LIMITS.STAR_MIN_LOT : LIMITS.LOT;
  }
  function lots(shares, code) {
    var s = Math.floor(Number(shares) / LIMITS.LOT) * LIMITS.LOT;
    return s >= minLot(code) ? s : 0;
  }
  function fmt(v, dp) {
    return Number(v).toFixed(dp === undefined ? 2 : dp);
  }
  function cleanName(s, max) {
    return String(s === undefined || s === null ? "" : s)
      .replace(BAD_TEXT, "")
      .trim()
      .slice(0, max || 24);
  }

  /* ---------------- 一、策略登记 ---------------- */
  function sanitizeRules(rules) {
    if (!Array.isArray(rules) || !rules.length || rules.length > 8) return null;
    var out = [];
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i] || {};
      if (FACTOR_IDS.indexOf(r.factor) < 0) return null;
      if (r.op === "between") {
        var lo = num(r.min),
          hi = num(r.max);
        if (lo === null || hi === null || lo > hi) return null;
        out.push({ factor: r.factor, op: "between", min: lo, max: hi });
      } else if (r.op === "<=" || r.op === ">=") {
        var v = num(r.val);
        if (v === null) return null;
        out.push({ factor: r.factor, op: r.op, val: v });
      } else return null;
    }
    return out;
  }
  /* 客户端只说「我要跟跑哪一个」；内置战法 / 内置因子 / 模板的条件和公式一律以服务端这份代码里的为准，不收客户端传来的副本 */
  function sanitizeStrategy(input, deps) {
    input = input || {};
    deps = deps || {};
    var kind = String(input.kind || "");
    var id = String(input.id || "");
    var bad = function (why) {
      return { ok: false, error: why };
    };
    if (kind === "preset") {
      var p = ((deps.engine && deps.engine.FACTOR_COMBO_PRESETS) || []).filter(function (x) {
        return x.id === id;
      })[0];
      if (!p) return bad("没有这个内置战法。");
      var t = deps.kernel && deps.kernel.labPreset ? deps.kernel.labPreset(id) : null;
      return { ok: true, strategy: { kind: kind, id: id, name: (t && t.title) || id, expr: "", dir: 1, rules: clone(p.rules), demo: !!(t && t.demo) } };
    }
    if (kind === "rules") {
      var rs = sanitizeRules(input.rules);
      if (!rs) return bad("条件组合不合法：最多 8 条，只能用十项内置指标和「不高于 / 不低于 / 介于」。");
      return { ok: true, strategy: { kind: kind, id: "rules", name: cleanName(input.name, 24) || "自定条件组合", expr: "", dir: 1, rules: rs, demo: false } };
    }
    if (kind === "builtin") {
      var b = ((deps.forge && deps.forge.BUILTINS) || []).filter(function (x) {
        return x.id === id;
      })[0];
      if (!b) return bad("没有这个内置因子。");
      var fp = deps.kernel && deps.kernel.factorPlain ? deps.kernel.factorPlain(id, null) : null;
      return { ok: true, strategy: { kind: kind, id: id, name: ((fp && fp.label) || id) + " " + id, expr: "", dir: b.dir, rules: null, demo: false } };
    }
    if (kind === "template") {
      var tp = ((deps.forge && deps.forge.TEMPLATES) || []).filter(function (x) {
        return x.id === id;
      })[0];
      if (!tp) return bad("没有这个积木模板。");
      return { ok: true, strategy: { kind: kind, id: id, name: tp.name, expr: tp.expr, dir: tp.dir === -1 ? -1 : 1, rules: null, demo: false } };
    }
    if (kind === "custom") {
      if (!deps.forge || !deps.forge.validateFactor) return bad("公式引擎没有加载。");
      var v = deps.forge.validateFactor({ id: input.id, name: input.name, expr: input.expr, dir: input.dir === -1 ? -1 : 1 });
      if (!v.ok) return bad(v.error);
      return { ok: true, strategy: { kind: kind, id: v.factor.id, name: v.factor.name, expr: v.factor.expr, dir: v.factor.dir, rules: null, demo: false } };
    }
    return bad("不认识的策略类型。");
  }
  function sanitizeUniverse(list) {
    var out = [],
      seen = {};
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var code = String((x && x.code) || x || "");
      if (!/^\d{6}$/.test(code) || seen[code] || out.length >= LIMITS.UNIVERSE) return;
      if (!/^(00|30|60|68)/.test(code)) return; // 只收沪深 A 股：指数、基金、北交所不进模拟盘
      var name = cleanName(x && x.name, 12);
      if (/ST/i.test(name)) return;
      seen[code] = true;
      out.push({ code: code, name: name || code });
    });
    return out;
  }
  function emptyRecord(account) {
    return { v: 1, account: String(account || ""), rev: 0, updatedAt: null, slots: [] };
  }
  function slotId(strategy, nowMs, taken) {
    var base = "s" + Math.floor(nowMs / 1000).toString(36);
    var id = base,
      i = 1;
    while (taken[id]) id = base + "_" + i++;
    return id;
  }
  /* 报名：只登记，不成交。第一次结算时才以当时最新的已收盘交易日为起点，之前的行情一概不补算。 */
  function enroll(record, req, deps) {
    record = record && Array.isArray(record.slots) ? record : emptyRecord(record && record.account);
    req = req || {};
    if (record.slots.length >= LIMITS.SLOTS) return { ok: false, error: "slots_full", hint: "每个账户最多同时跟跑 " + LIMITS.SLOTS + " 个模拟盘，先移除一个。" };
    var st = sanitizeStrategy(req.strategy, deps);
    if (!st.ok) return { ok: false, error: "invalid_strategy", hint: st.error };
    var capital = Number(req.capital);
    if (LIMITS.CAPITALS.indexOf(capital) < 0) capital = LIMITS.DEFAULT_CAPITAL;
    var universe = sanitizeUniverse(req.universe);
    if (universe.length < LIMITS.MIN_CROSS) return { ok: false, error: "universe_too_small", hint: "股票池至少要有 " + LIMITS.MIN_CROSS + " 只沪深 A 股，模拟盘才有得挑。" };
    var nowMs = num(req.nowMs);
    if (nowMs === null) return { ok: false, error: "no_clock" };
    var taken = {};
    record.slots.forEach(function (s) {
      taken[s.id] = true;
    });
    var slot = {
      id: slotId(st.strategy, nowMs, taken),
      name: st.strategy.name,
      strategy: st.strategy,
      capital: capital,
      // 叠加大盘 MA20 与缩量阳线确认：默认开。只有明确传 false 才关；没有这个字段的旧槽位按关处理（保留原来的因子直买口径）
      confirmRightSide: req.confirmRightSide !== false,
      createdAt: new Date(nowMs).toISOString(),
      startDate: null,
      lastSettled: null,
      cash: capital,
      positions: [],
      pendingOrders: [],
      equity: [],
      trades: [],
      benchBase: null,
      universe: universe,
      waiting: null,
      seq: 0,
    };
    var next = clone(record);
    next.slots.push(slot);
    return { ok: true, record: next, slot: slot };
  }
  function remove(record, id) {
    if (!record || !Array.isArray(record.slots)) return { ok: false, error: "not_found" };
    var left = record.slots.filter(function (s) {
      return s.id !== id;
    });
    if (left.length === record.slots.length) return { ok: false, error: "not_found" };
    var next = clone(record);
    next.slots = clone(left);
    return { ok: true, record: next };
  }

  /* ---------------- 二、日线小工具 ---------------- */
  function barsUpTo(bars, d) {
    var out = [];
    for (var i = 0; i < bars.length; i++) if (bars[i] && bars[i].d <= d) out.push(bars[i]);
    return out;
  }
  function barAt(bars, d) {
    for (var i = bars.length - 1; i >= 0; i--) {
      if (bars[i].d === d) return bars[i];
      if (bars[i].d < d) return null;
    }
    return null;
  }
  function prevBar(bars, d) {
    for (var i = bars.length - 1; i >= 0; i--) if (bars[i].d < d) return bars[i];
    return null;
  }
  /* 这份归档对 D 日来说够不够新：里面已经有 D 日或更晚的 K 线，或者它是在 D 日收盘之后才抓的 */
  function freshFor(entry, d) {
    if (!entry || !Array.isArray(entry.bars) || !entry.bars.length) return false;
    if (entry.bars[entry.bars.length - 1].d >= d) return true;
    return num(entry.asOfMs) !== null && entry.asOfMs >= closeMs(d);
  }
  function onePrice(bar) {
    return bar && bar.o === bar.h && bar.h === bar.l && bar.l === bar.c;
  }
  function limitOf(code, name, deps) {
    var k = deps && deps.kernel;
    var p = k && k.limitPct ? k.limitPct(code, name) : null;
    return p === null || p === undefined ? (/^(688|689|30)/.test(code) ? 0.2 : 0.1) : p;
  }

  /* ---------------- 三、信号：策略说「想买谁」，内核说「这个价能不能买、错了在哪认」 ---------------- */
  function strategyPicks(slot, D, ctx, deps, notes) {
    var st = slot.strategy;
    var engine = deps.engine,
      forge = deps.forge;
    var rows = [];
    slot.universe.forEach(function (u) {
      var e = ctx.bars[u.code];
      if (!freshFor(e, D)) return void notes.stale++;
      var hist = barsUpTo(e.bars, D);
      if (!hist.length || hist[hist.length - 1].d !== D) return void notes.suspended++;
      var clean = engine.cleanTradableBars ? engine.cleanTradableBars(hist) : hist;
      if (clean.length < LIMITS.MIN_BARS) return void notes.short++;
      if (clean[clean.length - 1].d !== D) return void notes.suspended++;
      rows.push({ code: u.code, name: u.name, bars: clean });
    });
    if (st.kind === "preset" || st.kind === "rules") {
      return rows.filter(function (r) {
        var feat = engine.computeStockFactors(r.bars);
        if (!feat) return false;
        r.why = "满足「" + st.name + "」的全部 " + st.rules.length + " 条条件";
        return st.rules.every(function (rule) {
          return engine.evalFactorRule(feat, rule);
        });
      });
    }
    var vals = [];
    var extra = { mkt: ctx.mkt && ctx.mkt.bars ? barsUpTo(ctx.mkt.bars, D) : null, hs300: ctx.bench && ctx.bench.bars ? barsUpTo(ctx.bench.bars, D) : null };
    rows.forEach(function (r) {
      var v = null;
      if (st.kind === "builtin") {
        var feat = engine.computeStockFactors(r.bars);
        v = feat ? num(feat[st.id]) : null;
      } else v = forge.lastValue(st.expr, r.bars, extra);
      if (v !== null && isFinite(v)) vals.push({ row: r, v: v });
    });
    notes.cross = vals.length;
    if (vals.length < LIMITS.MIN_CROSS) return [];
    vals.sort(function (a, b) {
      return (b.v - a.v) * st.dir || (a.row.code < b.row.code ? -1 : 1);
    });
    var take = Math.max(1, Math.floor(vals.length * LIMITS.TOP_SHARE));
    return vals.slice(0, take).map(function (x, i) {
      x.row.why = "「" + st.name + "」读数在 " + vals.length + " 只里排第 " + (i + 1) + "（只取前两成）";
      return x.row;
    });
  }
  function buildBuyOrders(slot, D, ctx, deps, room, nowMs) {
    var notes = { stale: 0, suspended: 0, short: 0, cross: 0, noZone: 0, unconfirmed: 0, tooFar: 0, noLot: 0, star: 0, picked: 0 };
    var strict = slot.confirmRightSide === true;
    var mktBars = strict && ctx.mkt && Array.isArray(ctx.mkt.bars) ? barsUpTo(ctx.mkt.bars, D) : null;
    var held = {};
    slot.positions.forEach(function (p) {
      held[p.code] = true;
    });
    slot.pendingOrders.forEach(function (o) {
      held[o.code] = true;
    });
    var picks = strategyPicks(slot, D, ctx, deps, notes).filter(function (r) {
      return !held[r.code];
    });
    notes.picked = picks.length;
    var cands = [];
    picks.forEach(function (r) {
      if (isStar(r.code) && !ctx.star688) return void notes.star++;
      var close = Number(r.bars[r.bars.length - 1].c);
      var dec = deps.kernel.decide({ code: r.code, name: r.name, bars: r.bars, marketBars: mktBars, nowMs: closeMs(D) + 60000, quote: { px: close } }, { engine: deps.engine });
      var L = dec && dec.status === "OK" ? dec.levels : null;
      if (!L || !(L.stop > 0) || !(L.buyHigh > 0) || dec.zone === "STOP_BREACH" || dec.zone === "MID_DOWNTREND" || dec.zone === "BUY_LOCKED" || dec.zone === "VETO_TRAP" || !(close > L.stop) || close > L.buyHigh) return void notes.noZone++;
      // 开关打开：图表上写「回踩观察 · 不买」的日子，模拟盘也不买——只有内核亮了 DIP_BUY 才生成买单
      if (strict && dec.zone !== "DIP_BUY") return void notes.unconfirmed++;
      var distPct = ((close - L.stop) / close) * 100;
      if (distPct > LIMITS.STOP_MAX_PCT) return void notes.tooFar++;
      var riskYuan = (slot.capital * LIMITS.RISK_PCT) / 100;
      var byRisk = riskYuan / r4(close - L.stop); // 价差先归到 4 位小数：10 − 9.6 在浮点里是 0.4000000000000004，会平白少算一手
      var byCap = (slot.capital * LIMITS.POS_CAP_PCT) / 100 / (close * (1 + LIMITS.SIDE_COST));
      var shares = lots(Math.min(byRisk, byCap), r.code);
      if (!shares) return void notes.noLot++;
      var trim = L.trim1Low > close ? L.trim1Low : L.trim2Low > close ? L.trim2Low : null;
      cands.push({ row: r, close: close, stop: L.stop, buyHigh: L.buyHigh, trim: trim, shares: shares, distPct: distPct, decimals: L.decimals || 2 });
    });
    // 策略给的先后顺序就是优先级；名额不够时靠前的先上
    var orders = cands.slice(0, Math.max(0, room)).map(function (c) {
      slot.seq = (slot.seq || 0) + 1;
      return {
        id: "o" + slot.seq,
        side: "BUY",
        code: c.row.code,
        name: c.row.name,
        shares: c.shares,
        signalDate: D,
        lockedAtMs: nowMs,
        refClose: c.close,
        stop: c.stop,
        buyHigh: c.buyHigh,
        trim: c.trim,
        reason: c.row.why + (strict ? "；内核已确认（缩量阳线、大盘不逆风）" : "") + "；" + D.slice(5) + " 收盘 " + fmt(c.close, c.decimals) + " 在买入区上沿 " + fmt(c.buyHigh, c.decimals) + " 以内，止损 " + fmt(c.stop, c.decimals) + "（距离 " + fmt(c.distPct, 1) + "%，不超过 7%）；按单笔风险 1% 算出 " + c.shares + " 股。",
      };
    });
    return { orders: orders, notes: notes };
  }

  /* ---------------- 四、除权：前复权价整体挪动时，持仓的成本 / 止损跟着挪，差额按现金等价补回 ---------------- */
  function rescale(slot, ctx, D, log) {
    slot.positions.forEach(function (p) {
      var e = ctx.bars[p.code];
      var b = e && p.ref ? barAt(e.bars, p.ref.d) : null;
      if (!b || !(p.ref.c > 0)) return;
      var f = Number(b.c) / p.ref.c;
      if (Math.abs(f - 1) < 0.0005) return;
      var cashBack = r2(p.shares * p.lastClose * (1 - f));
      slot.cash = r2(slot.cash + cashBack);
      ["cost", "entryPx", "stop", "trim", "lastClose"].forEach(function (k) {
        if (p[k] !== null && p[k] !== undefined) p[k] = r4(p[k] * f);
      });
      p.ref = { d: p.ref.d, c: Number(b.c) };
      log.push({ d: D, side: "ADJ", code: p.code, name: p.name, shares: p.shares, px: null, amount: cashBack, pnl: null, reason: "除权除息：前复权价整体" + (f < 1 ? "下调 " : "上调 ") + fmt(Math.abs(1 - f) * 100, 2) + "%，按现金等价" + (cashBack >= 0 ? "补回 " : "扣回 ") + fmt(Math.abs(cashBack)) + " 元，成本和止损同比例调整。" });
    });
    slot.pendingOrders.forEach(function (o) {
      if (o.side !== "BUY" || !(o.refClose > 0)) return;
      var e = ctx.bars[o.code];
      var b = e ? barAt(e.bars, o.signalDate) : null;
      if (!b) return;
      var f = Number(b.c) / o.refClose;
      if (Math.abs(f - 1) < 0.0005) return;
      ["stop", "buyHigh", "trim"].forEach(function (k) {
        if (o[k] !== null && o[k] !== undefined) o[k] = r4(o[k] * f);
      });
      o.refClose = Number(b.c);
    });
  }

  /* ---------------- 五、结算一个交易日 ---------------- */
  function settleDay(slot, D, ctx, deps, nowMs) {
    var trades = [];
    rescale(slot, ctx, D, trades);
    var carry = [];
    var S = LIMITS.SIDE_COST;
    var voided = function (o, why) {
      trades.push({ d: D, side: "VOID", code: o.code, name: o.name, shares: o.shares, px: null, amount: 0, pnl: null, reason: (o.side === "BUY" ? "买入" : "卖出") + "委托作废：" + why });
    };
    // 先卖后买：卖出回笼的现金当天可以用来买
    var ordered = slot.pendingOrders.slice().sort(function (a, b) {
      return (a.side === "SELL" ? 0 : 1) - (b.side === "SELL" ? 0 : 1);
    });
    ordered.forEach(function (o) {
      var e = ctx.bars[o.code];
      var bar = e ? barAt(e.bars, D) : null;
      var late = !(num(o.lockedAtMs) !== null && o.lockedAtMs < openMs(D));
      if (late) return void voided(o, "锁单时间 " + (num(o.lockedAtMs) !== null ? bjStamp(o.lockedAtMs) : "未知") + " 晚于 " + D.slice(5) + " 09:15 开盘，按「不补做事后成交」的规矩作废。");
      var pb = e ? prevBar(e.bars, D) : null;
      var lim = limitOf(o.code, o.name, deps);
      if (o.side === "SELL") {
        var pos = slot.positions.filter(function (p) {
          return p.code === o.code;
        })[0];
        if (!pos) return;
        if (!bar) return void carry.push(o); // 停牌：顺延到复牌
        if (!(pos.buyDate < D)) return void carry.push(o); // T+1：当天买的不能卖
        if (onePrice(bar) && pb && bar.c <= pb.c * (1 - lim + 0.005)) return void carry.push(o); // 一字跌停：卖不出，顺延
        var px = Number(bar.o);
        var proceeds = r2(pos.shares * px * (1 - S));
        var pnl = r2(proceeds - pos.shares * pos.cost);
        slot.cash = r2(slot.cash + proceeds);
        slot.positions = slot.positions.filter(function (p) {
          return p.code !== o.code;
        });
        trades.push({ d: D, side: "SELL", code: o.code, name: o.name, shares: pos.shares, px: px, amount: proceeds, pnl: pnl, reason: o.reason + " → " + D.slice(5) + " 开盘价 " + fmt(px) + " 卖出，扣 0.15% 费用后到账 " + fmt(proceeds) + " 元，这一笔" + (pnl >= 0 ? "赚 " : "亏 ") + fmt(Math.abs(pnl)) + " 元。" });
        return;
      }
      if (!bar) return void voided(o, D.slice(5) + " 停牌，没有开盘价。");
      if (isStar(o.code) && !ctx.star688) return void voided(o, "账户没有科创板（688）权限。");
      var open = Number(bar.o);
      if (onePrice(bar) && pb && bar.c >= pb.c * (1 + lim - 0.005)) return void voided(o, "一字涨停，开盘买不进。");
      if (!(open > o.stop)) return void voided(o, "开盘价 " + fmt(open) + " 已经在止损线 " + fmt(o.stop) + " 下方，不接。");
      if (open > o.buyHigh) return void voided(o, "开盘价 " + fmt(open) + " 高于买入区上沿 " + fmt(o.buyHigh) + "，不追高。");
      var afford = lots(slot.cash / (open * (1 + S)), o.code);
      var shares = Math.min(o.shares, afford);
      if (!shares) return void voided(o, "现金 " + fmt(slot.cash) + " 元不够买一手（" + minLot(o.code) + " 股）。");
      var cost = r2(shares * open * (1 + S));
      slot.cash = r2(slot.cash - cost);
      slot.positions.push({ code: o.code, name: o.name, shares: shares, cost: r4(open * (1 + S)), entryPx: open, buyDate: D, days: 0, stop: o.stop, trim: o.trim, lastClose: open, ref: { d: o.signalDate, c: o.refClose }, reason: o.reason });
      trades.push({ d: D, side: "BUY", code: o.code, name: o.name, shares: shares, px: open, amount: cost, pnl: null, reason: o.reason + " → " + D.slice(5) + " 开盘价 " + fmt(open) + " 买入 " + shares + " 股，含 0.15% 费用共 " + fmt(cost) + " 元。" });
    });
    // 收盘盯市
    var mv = 0;
    slot.positions.forEach(function (p) {
      var e = ctx.bars[p.code];
      var bar = e ? barAt(e.bars, D) : null;
      if (bar) {
        p.lastClose = Number(bar.c);
        p.days = (p.days || 0) + 1;
      }
      mv += p.shares * p.lastClose;
    });
    var benchBar = barAt(ctx.bench.bars, D);
    slot.equity.push({ d: D, eq: r2(slot.cash + mv), bench: Number(benchBar.c) });
    if (slot.equity.length > LIMITS.EQUITY_KEEP) slot.equity = slot.equity.slice(-LIMITS.EQUITY_KEEP);
    // 收盘后出信号：先看手里的要不要走，再看有没有新的可以进。今天生成的委托从现在起锁定，明天开盘才成交。
    var next = carry.slice();
    var selling = {};
    carry.forEach(function (o) {
      selling[o.code] = true;
    });
    slot.positions.forEach(function (p) {
      if (selling[p.code]) return;
      var e = ctx.bars[p.code];
      if (!e || !barAt(e.bars, D)) return; // 今天停牌：没有收盘价，不出信号
      var why = null;
      if (p.lastClose < p.stop) why = D.slice(5) + " 收盘 " + fmt(p.lastClose) + " 跌破硬止损 " + fmt(p.stop) + "，认错离场";
      else if (p.trim !== null && p.trim !== undefined && p.lastClose >= p.trim) why = D.slice(5) + " 收盘 " + fmt(p.lastClose) + " 到达第一减仓位 " + fmt(p.trim) + "，落袋";
      else if (p.days >= LIMITS.HORIZON) why = "已经拿满 " + LIMITS.HORIZON + " 个交易日，到期离场";
      if (!why) return;
      slot.seq = (slot.seq || 0) + 1;
      next.push({ id: "o" + slot.seq, side: "SELL", code: p.code, name: p.name, shares: p.shares, signalDate: D, lockedAtMs: nowMs, refClose: p.lastClose, stop: p.stop, buyHigh: null, trim: p.trim, reason: why });
    });
    slot.pendingOrders = next;
    var exiting = next.filter(function (o) {
      return o.side === "SELL";
    }).length;
    var room = LIMITS.MAX_POS - (slot.positions.length - exiting);
    var built = buildBuyOrders(slot, D, ctx, deps, room, nowMs);
    slot.pendingOrders = next.concat(built.orders);
    slot.lastSettled = D;
    slot.lastNotes = built.notes;
    slot.trades = slot.trades.concat(trades).slice(-LIMITS.TRADES_KEEP);
    return trades.length;
  }

  /* ctx：{ nowMs, star688, bench:{bars,asOfMs}, mkt:{bars}, bars:{ code → {bars, asOfMs} } }。
   * 返回 { record, changed, report }；record 永远是新对象，传进来的那份不动。 */
  function settle(record, ctx, deps) {
    var next = clone(record && Array.isArray(record.slots) ? record : emptyRecord(record && record.account));
    ctx = ctx || {};
    var nowMs = num(ctx.nowMs);
    var report = [];
    var before = JSON.stringify(next.slots);
    if (nowMs === null || !deps || !deps.kernel || !deps.engine || !deps.forge) return { record: next, changed: false, report: [{ error: "engine_missing" }] };
    var bench = ctx.bench && Array.isArray(ctx.bench.bars) ? ctx.bench.bars : [];
    var dates = bench
      .filter(function (b) {
        return b && isDate(b.d) && Number(b.c) > 0 && closeMs(b.d) <= nowMs;
      })
      .map(function (b) {
        return b.d;
      });
    next.slots.forEach(function (slot) {
      var rep = { id: slot.id, settled: [], waiting: null };
      report.push(rep);
      if (!dates.length) {
        slot.waiting = { date: null, why: "沪深300 的已收盘日线还没到，等下一次结算。", codes: [LIMITS.BENCH] };
        rep.waiting = slot.waiting;
        return;
      }
      if (!slot.startDate) {
        // 起点：报名后第一次结算时最新的那个已收盘交易日。只记一个净值起点、锁第一批委托，不补做任何成交。
        var D0 = dates[dates.length - 1];
        // 股票池的归档没到八成就先不起跑：只拿到三五只票就开张，等于偷偷把股票池换小了
        var lack = slot.universe.filter(function (u) {
          return !freshFor(ctx.bars[u.code], D0);
        });
        if (slot.universe.length - lack.length < Math.ceil(slot.universe.length * LIMITS.READY_SHARE)) {
          slot.waiting = { date: D0, why: "股票池的前复权日线归档还在建（已到 " + (slot.universe.length - lack.length) + " / " + slot.universe.length + " 只），到齐八成以上才起跑。", codes: lack.map(function (u) { return u.code; }) };
          rep.waiting = slot.waiting;
          return;
        }
        slot.startDate = D0;
        slot.lastSettled = D0;
        slot.benchBase = Number(barAt(bench, D0).c);
        slot.equity = [{ d: D0, eq: slot.capital, bench: slot.benchBase }];
        var built = buildBuyOrders(slot, D0, ctx, deps, LIMITS.MAX_POS, nowMs);
        slot.pendingOrders = built.orders;
        slot.lastNotes = built.notes;
        slot.waiting = null;
        rep.settled.push(D0);
        return;
      }
      var todo = dates.filter(function (d) {
        return d > slot.lastSettled;
      });
      slot.waiting = null;
      for (var i = 0; i < todo.length; i++) {
        var D = todo[i];
        var need = {};
        slot.positions.forEach(function (p) {
          need[p.code] = true;
        });
        slot.pendingOrders.forEach(function (o) {
          need[o.code] = true;
        });
        var stale = Object.keys(need).filter(function (c) {
          return !freshFor(ctx.bars[c], D);
        });
        if (stale.length) {
          slot.waiting = { date: D, why: D.slice(5) + " 的收盘数据还没到齐（" + stale.join("、") + "），等数据到了再结算，不拿旧价硬算。", codes: stale };
          rep.waiting = slot.waiting;
          break;
        }
        settleDay(slot, D, ctx, deps, nowMs);
        rep.settled.push(D);
      }
    });
    var changed = JSON.stringify(next.slots) !== before;
    return { record: next, changed: changed, report: report };
  }

  /* ---------------- 六、给页面看的摘要 + 导出给实盘量化软件的策略契约 ---------------- */
  function summary(slot) {
    var eq = slot.equity || [];
    var last = eq.length ? eq[eq.length - 1] : null;
    var ret = last ? (last.eq / slot.capital - 1) * 100 : null;
    var bench = last && slot.benchBase > 0 ? (last.bench / slot.benchBase - 1) * 100 : null;
    var peak = -Infinity,
      dd = 0;
    eq.forEach(function (p) {
      if (p.eq > peak) peak = p.eq;
      if (peak > 0) dd = Math.max(dd, (1 - p.eq / peak) * 100);
    });
    var sells = (slot.trades || []).filter(function (t) {
      return t.side === "SELL";
    });
    var wins = sells.filter(function (t) {
      return t.pnl > 0;
    }).length;
    return {
      started: !!slot.startDate,
      startDate: slot.startDate,
      lastSettled: slot.lastSettled,
      days: Math.max(0, eq.length - 1),
      equity: last ? last.eq : slot.capital,
      retPct: ret === null ? null : r2(ret),
      benchPct: bench === null ? null : r2(bench),
      excessPct: ret === null || bench === null ? null : r2(ret - bench),
      maxDrawdownPct: r2(dd),
      closed: sells.length,
      wins: wins,
      cash: slot.cash,
      holding: (slot.positions || []).length,
      pending: (slot.pendingOrders || []).length,
    };
  }
  function exportContract(slot, deps) {
    var st = slot.strategy || {};
    var parsed = st.expr && deps && deps.forge ? deps.forge.parse(st.expr) : null;
    return {
      schema: "guanchao.paper.contract/v1",
      for: "QMT / PTrade 等本地量化终端：把下面的规则原样翻成策略代码即可复现这个模拟盘",
      name: slot.name,
      strategy: { kind: st.kind, kindLabel: KINDS[st.kind] || st.kind, id: st.id, name: st.name, expr: st.expr || null, dir: st.dir, dirMeaning: st.dir === -1 ? "读数越小越优先" : "读数越大越优先", ast: parsed && parsed.ok ? parsed.ast : null, rules: st.rules || null },
      universe: (slot.universe || []).map(function (u) {
        return u.code;
      }),
      capital: slot.capital,
      confirmRightSide: slot.confirmRightSide === true,
      timing: { signal: "T 日 15:00 收盘后，用已收盘的前复权日线算信号", order: "委托在 T+1 日 09:15 之前锁定，锁定后不改", fill: "T+1 日开盘价成交；开盘价高于买入区上沿或不高于止损线则不买", tPlus1: true },
      sizing: { boardLot: LIMITS.LOT, starBoardMinLot: LIMITS.STAR_MIN_LOT, riskPerTradePctOfCapital: LIMITS.RISK_PCT, maxStopDistancePct: LIMITS.STOP_MAX_PCT, positionCapPctOfCapital: LIMITS.POS_CAP_PCT, maxPositions: LIMITS.MAX_POS, formula: "股数 = 向下取整到 100 股( min( 本金 × 1% ÷ (信号日收盘 − 止损), 本金 × 30% ÷ 信号日收盘 ) )" },
      entry: {
        select: st.rules ? "全部条件同时满足" : "股票池横截面按读数排序，只取前 " + LIMITS.TOP_SHARE * 100 + "%（至少 " + LIMITS.MIN_CROSS + " 只有效读数才出信号）",
        filter: (slot.confirmRightSide === true ? ["信号日内核状态为 DIP_BUY：已收盘日线满 50 根、当天是缩量阳线（量不高于前 20 日均量、收盘高于开盘且不低于昨收）、上证指数收盘不在自己的 20 日均线下方"] : []).concat(["信号日收盘价高于内核硬止损、且不高于内核买入区上沿", "止损距离不超过 " + LIMITS.STOP_MAX_PCT + "%", "科创板 688 需要账户权限", "ST、停牌、已收盘日线不足 " + LIMITS.MIN_BARS + " 根的不买"]),
      },
      exit: [
        { rule: "hard_stop", text: "收盘价跌破买入时锁定的内核硬止损 → 次日开盘卖出" },
        { rule: "first_trim", text: "收盘价到达买入时锁定的内核第一减仓位 → 次日开盘卖出" },
        { rule: "horizon", sessions: LIMITS.HORIZON, text: "持有满 " + LIMITS.HORIZON + " 个交易日 → 次日开盘卖出" },
      ],
      costs: { perSidePct: LIMITS.SIDE_COST * 100, roundTripPct: LIMITS.SIDE_COST * 200 },
      blocked: ["一字涨停不买", "一字跌停卖不出则顺延", "停牌日不成交"],
      benchmark: { symbol: LIMITS.BENCH, name: "沪深300" },
      positions: (slot.positions || []).map(function (p) {
        return { code: p.code, shares: p.shares, cost: p.cost, buyDate: p.buyDate, stop: p.stop, trim: p.trim };
      }),
      pendingOrders: (slot.pendingOrders || []).map(function (o) {
        return { side: o.side, code: o.code, shares: o.shares, signalDate: o.signalDate, lockedAt: num(o.lockedAtMs) !== null ? bjStamp(o.lockedAtMs) + " 北京时间" : null, stop: o.stop, buyHigh: o.buyHigh, reason: o.reason };
      }),
      disclaimer: "模拟盘只用于检验规则，不构成投资建议；实盘有滑点、排队和资金占用，结果会比模拟差。",
    };
  }
  /* 这次结算需要哪些标的的日线（给边缘节点决定读哪些归档） */
  function symbolsOf(record) {
    var need = {},
      all = {};
    ((record && record.slots) || []).forEach(function (s) {
      (s.positions || []).forEach(function (p) {
        need[p.code] = all[p.code] = true;
      });
      (s.pendingOrders || []).forEach(function (o) {
        need[o.code] = all[o.code] = true;
      });
      (s.universe || []).forEach(function (u) {
        all[u.code] = true;
      });
    });
    return { held: Object.keys(need), all: Object.keys(all) };
  }

  return { VERSION: VERSION, LIMITS: LIMITS, KINDS: KINDS, emptyRecord: emptyRecord, sanitizeStrategy: sanitizeStrategy, sanitizeUniverse: sanitizeUniverse, enroll: enroll, remove: remove, settle: settle, summary: summary, exportContract: exportContract, symbolsOf: symbolsOf, closeMs: closeMs, openMs: openMs, bjStamp: bjStamp, lots: lots };
});
/* @generated:paper_sim:end */
// 行情、逐笔等接口：裸码一律按个股解析（指数必须显式带 sh/sz 前缀）。
function toMarketCode(code) {
const r = GuanChaoSymbols.resolveCanonicalSymbol(code);
return r.ok ? r.symbol : null;
}
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function isIsoDate(text) {
if (!ISO_DATE_RE.test(text)) return false;
const t = Date.parse(text + "T00:00:00Z");
return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === text;
}
const POD_SWING = "SWING";
const POD_VALUE = "VALUE_CRISIS";
function normalizePod(v) {
return v === POD_VALUE ? POD_VALUE : POD_SWING;
}
const LEDGER_LABELS = { "lanshu-master": "主理人实战账本", "family-elder": "外婆/家人关爱账本" };
function defaultPortfolioPayload(account) {
return {
schemaVersion: VERSION,
account,
label: LEDGER_LABELS[account] || "",
rev: 0,
updatedAt: new Date(Date.now()).toISOString(),
costBasis: "diluted",
feeConfig: { commRate: 0.00025, waiveMin5: false },
holdings: [],
stars: [],
elderMode: false
};
}
const REGISTRY_ACCOUNT = "__registry";
const REGISTRY_KEY = "acct:" + REGISTRY_ACCOUNT;
const LEGACY_ACCOUNTS = Object.keys(LEDGER_LABELS);
function sanitizeAccountKey(raw) {
const cleaned = String(raw || "lanshu-master").trim().replace(/[^a-zA-Z0-9_\-]/g, "").slice(0, 48);
return cleaned || "lanshu-master";
}
function yuanOrNull(v) {
return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e12 ? Math.round(v) : null;
}
function userFromRecord(key, rec) {
const prof = rec && rec.accountProfile && typeof rec.accountProfile === "object" ? rec.accountProfile : null;
const holdings = rec && Array.isArray(rec.holdings) ? rec.holdings : [];
const cents = prof && typeof prof.principalCents === "number" ? prof.principalCents : null;
const starPerm = prof && prof.permissions && typeof prof.permissions.STAR === "boolean" ? prof.permissions.STAR : null;
return {
key,
label: String((rec && rec.label) || LEDGER_LABELS[key] || key).slice(0, 24),
capitalYuan: cents === null ? null : yuanOrNull(cents / 100),
star688: starPerm !== null ? starPerm : holdings.some((h) => h && /^688/.test(String(h.code || "")) && Number(h.shares) > 0),
elderMode: Boolean(rec && rec.elderMode),
archived: false,
createdAt: String((rec && rec.updatedAt) || new Date(Date.now()).toISOString())
};
}
async function discoverAccounts(kv) {
if (typeof kv.list !== "function") return LEGACY_ACCOUNTS.slice();
const found = [];
let cursor;
for (let page = 0; page < 5; page++) {
const res = await kv.list(cursor ? { prefix: "acct:", cursor } : { prefix: "acct:" });
((res && res.keys) || []).forEach((k) => found.push(String(k.name).slice(5)));
if (!res || res.list_complete || !res.cursor) break;
cursor = res.cursor;
}
return found.filter((k) => k && k !== REGISTRY_ACCOUNT && sanitizeAccountKey(k) === k);
}
async function loadRegistry(kv) {
const raw = await kv.get(REGISTRY_KEY);
if (raw) {
try {
const reg = JSON.parse(raw);
if (reg && Array.isArray(reg.users)) return reg;
} catch (_e) {}
const bad = new Error("registry_corrupt");
bad.status = 500;
throw bad;
}
const users = [];
for (const key of await discoverAccounts(kv)) {
const rec = await eodReadJson(kv, "acct:" + key, null);
if (rec && typeof rec === "object") users.push(userFromRecord(key, rec));
}
const rank = (k) => (LEGACY_ACCOUNTS.includes(k) ? LEGACY_ACCOUNTS.indexOf(k) : LEGACY_ACCOUNTS.length);
users.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
const reg = { v: 1, rev: 1, updatedAt: new Date(Date.now()).toISOString(), users };
await kv.put(REGISTRY_KEY, JSON.stringify(reg));
return reg;
}
function registryView(reg, env, extra) {
return Object.assign({ ok: true, rev: reg.rev, updatedAt: reg.updatedAt, vaultLock: vaultLockOn(env), users: reg.users }, extra || {});
}
function newUserKey(users) {
for (let i = 0; i < 8; i++) {
const key = "u-" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0");
if (!users.some((u) => u.key === key)) return key;
}
return "u-" + Date.now().toString(36) + "zz" + users.length;
}
function applyUserFields(user, body, creating) {
if (body.label !== undefined || creating) {
const label = String(body.label === undefined || body.label === null ? "" : body.label).trim().slice(0, 24);
if (!label) return "invalid_label";
user.label = label;
}
if (body.capitalYuan !== undefined) {
if (body.capitalYuan === null) user.capitalYuan = null;
else if (yuanOrNull(body.capitalYuan) === null) return "invalid_capital";
else user.capitalYuan = yuanOrNull(body.capitalYuan);
}
if (body.star688 !== undefined) user.star688 = Boolean(body.star688);
if (body.elderMode !== undefined) user.elderMode = Boolean(body.elderMode);
if (body.archived !== undefined && !creating) user.archived = Boolean(body.archived);
return null;
}
async function handleUsersApi(request, env) {
const denied = checkPin(request, env);
if (denied) return denied;
const kv = env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
if (!kv) return jsonResponse({ ok: false, error: "kv_not_bound" }, 503);
let reg;
try {
reg = await loadRegistry(kv);
} catch (e) {
return jsonResponse({ ok: false, error: String(e.message || e) }, e.status || 500);
}
if (request.method === "GET") return jsonResponse(registryView(reg, env));
if (request.method !== "POST" && request.method !== "PUT") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
let body = null;
try {
body = await request.json();
} catch (_e) {}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
if (Number.isFinite(body.baseRev) && body.baseRev < reg.rev) return jsonResponse({ ok: false, error: "rev_conflict", currentRev: reg.rev, baseRev: body.baseRev }, 412);
const users = reg.users.map((u) => Object.assign({}, u));
let created = null;
if (body.op === "create") {
if (users.length >= 24) return jsonResponse({ ok: false, error: "too_many_users" }, 409);
const user = { key: newUserKey(users), label: "", capitalYuan: null, star688: false, elderMode: false, archived: false, createdAt: new Date(Date.now()).toISOString() };
const bad = applyUserFields(user, body, true);
if (bad) return jsonResponse({ ok: false, error: bad }, 400);
users.push(user);
created = user.key;
} else if (body.op === "update") {
const user = users.find((u) => u.key === body.key);
if (!user) return jsonResponse({ ok: false, error: "unknown_user" }, 404);
const bad = applyUserFields(user, body, false);
if (bad) return jsonResponse({ ok: false, error: bad }, 400);
} else return jsonResponse({ ok: false, error: "invalid_op" }, 400);
const next = { v: 1, rev: reg.rev + 1, updatedAt: new Date(Date.now()).toISOString(), users };
await kv.put(REGISTRY_KEY, JSON.stringify(next));
return jsonResponse(registryView(next, env, created ? { created } : {}));
}
function isSmallJson(v, maxLen) {
if (!v || typeof v !== "object") return false;
try {
return JSON.stringify(v).length <= maxLen;
} catch (_e) {
return false;
}
}
// 读取时的无损迁移：只补 pod 与账本标签，不改任何股数、成本与分笔明细，也不回写 KV。
function migratePortfolioRecord(account, parsed) {
const out = Object.assign({ schemaVersion: VERSION, account }, parsed);
if (!out.label && LEDGER_LABELS[account]) out.label = LEDGER_LABELS[account];
if (Array.isArray(out.holdings)) {
out.holdings = out.holdings.map((h) => (h && typeof h === "object" ? Object.assign({}, h, { pod: normalizePod(h.pod) }) : h));
}
return out;
}
function sanitizePortfolioRecord(account, body, prevRev = 0) {
const rawHoldings = Array.isArray(body && body.holdings) ? body.holdings : [];
const holdings = rawHoldings.slice(0, 120).map((h) => {
if (!h || typeof h !== "object" || !h.code) return null;
const codeMatch = String(h.code).trim().match(/\d{6}/);
if (!codeMatch) return null;
const code = codeMatch[0];
const shares = Math.max(0, Math.round(Number(h.shares !== undefined ? h.shares : h.totalShares) || 0));
const cost = Number.isFinite(Number(h.cost)) && Number(h.cost) >= 0 ? +Number(h.cost).toFixed(4) : 0;
const pool = Number.isFinite(Number(h.mwaCostPoolCents))
? Math.round(Number(h.mwaCostPoolCents))
: (Number.isFinite(Number(h.buyCostPoolCents)) ? Math.round(Number(h.buyCostPoolCents)) : Math.round(shares * cost * 100));
const locked = Math.max(0, Math.min(shares, Math.round(Number(h.lockedBuyShares || 0))));
const avail = Number.isFinite(Number(h.availableShares))
? Math.max(0, Math.min(shares - locked, Math.round(Number(h.availableShares))))
: (shares - locked);
const lots = Array.isArray(h.lots) ? h.lots.slice(-50) : [];
const extra = {};
if (Number.isFinite(Number(h.hardStop)) && Number(h.hardStop) > 0) extra.hardStop = +Number(h.hardStop).toFixed(4);
if (isSmallJson(h.pyramid, 4000)) extra.pyramid = h.pyramid;
if (typeof h.contractId === "string" && h.contractId) extra.contractId = h.contractId.slice(0, 64);
return Object.assign({
code,
name: String(h.name || code).slice(0, 24),
pod: normalizePod(h.pod),
shares,
totalShares: shares,
availableShares: avail,
lockedBuyShares: shares - avail,
cost,
bareAvgYuan: Number.isFinite(Number(h.bareAvgYuan)) ? +Number(h.bareAvgYuan).toFixed(4) : cost,
mwaCostPoolCents: pool,
buyCostPoolCents: pool,
cycleBuyCostCents: Number.isFinite(Number(h.cycleBuyCostCents)) ? Math.round(Number(h.cycleBuyCostCents)) : pool,
cycleSellNetCents: Number.isFinite(Number(h.cycleSellNetCents)) ? Math.round(Number(h.cycleSellNetCents)) : 0,
cycleDivNetCents: Number.isFinite(Number(h.cycleDivNetCents)) ? Math.round(Number(h.cycleDivNetCents)) : 0,
realizedPnlCents: Number.isFinite(Number(h.realizedPnlCents)) ? Math.round(Number(h.realizedPnlCents)) : 0,
symbolUpdatedAt: String(h.symbolUpdatedAt || new Date().toISOString()),
note: String(h.note || "记忆持仓").slice(0, 160),
lots
}, extra);
}).filter(Boolean);
const feeCfg = body && body.feeConfig && typeof body.feeConfig === "object"
? {
commRate: Number.isFinite(Number(body.feeConfig.commRate)) ? Number(body.feeConfig.commRate) : 0.00025,
waiveMin5: Boolean(body.feeConfig.waiveMin5)
}
: { commRate: 0.00025, waiveMin5: false };
return {
schemaVersion: VERSION,
account,
rev: Math.max(1, (Number(prevRev) || 0) + 1),
updatedAt: new Date().toISOString(),
costBasis: body && body.costBasis === "mwa" ? "mwa" : "diluted",
feeConfig: feeCfg,
holdings,
stars: Array.isArray(body && body.stars) ? body.stars.map((s) => String(s).trim()).filter((s) => /^\d{6}$/.test(s)).slice(0, 120) : [],
elderMode: Boolean(body && body.elderMode),
label: LEDGER_LABELS[account] || String((body && body.label) || "").slice(0, 32),
accountProfile: isSmallJson(body && body.accountProfile, 8000) ? body.accountProfile : null,
valueContracts: Array.isArray(body && body.valueContracts) && isSmallJson(body.valueContracts, 60000) ? body.valueContracts : [],
floorHoldings: Array.isArray(body && body.floorHoldings) && isSmallJson(body.floorHoldings, 8000) ? body.floorHoldings : []
};
}
async function handleQuotesProxy(url) {
const rawList = String(url.searchParams.get("list") || url.searchParams.get("codes") || "").trim();
if (!rawList) return jsonResponse({ ok: false, error: "missing_list" }, 400);
const syms = Array.from(new Set(rawList.split(",").map((s) => toMarketCode(s)).filter(Boolean))).slice(0, 80);
if (!syms.length) return jsonResponse({ ok: false, error: "invalid_symbols" }, 400);
const chunks = [];
for (let i = 0; i < syms.length; i += 40) chunks.push(syms.slice(i, i + 40));
try {
const texts = await Promise.all(chunks.map(async (part) => {
const upstream = `https://qt.gtimg.cn/q=${part.join(",")}`;
const resp = await fetch(upstream, {
headers: {
"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
"Referer": "https://gu.qq.com/"
},
cf: { cacheTtl: 1, cacheEverything: false }
});
if (!resp.ok) throw new Error("upstream_http_" + resp.status);
const buf = await resp.arrayBuffer();
return new TextDecoder("gbk").decode(buf);
}));
const lines = {};
const combined = texts.join("\n");
const re = /v_([a-z]{2}\d{6})="([^"]*)";/g;
let m;
while ((m = re.exec(combined)) !== null) {
if (m[2] && m[2].length > 15) lines[m[1]] = m[2];
}
return jsonResponse(
{ ok: true, version: VERSION, ts: new Date().toISOString(), count: Object.keys(lines).length, lines },
200,
{ "Cache-Control": "public, max-age=1" }
);
} catch (err) {
return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) }, 502);
}
}
function vaultLockOn(env) {
return Boolean(env && typeof env.ADMIN_PIN === "string" && env.ADMIN_PIN.length > 0);
}
function safeEqual(a, b) {
a = String(a);
b = String(b);
let diff = a.length ^ b.length;
const n = Math.max(a.length, b.length);
for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
return diff === 0;
}
function pinGiven(request, env) {
return vaultLockOn(env) && safeEqual(request.headers.get("X-GuanChao-Pin") || "", env.ADMIN_PIN);
}
function checkPin(request, env) {
if (!vaultLockOn(env)) return null;
const got = request.headers.get("X-GuanChao-Pin");
if (!got) return jsonResponse({ ok: false, error: "pin_required", vaultLock: true }, 401);
if (!safeEqual(got, env.ADMIN_PIN)) return jsonResponse({ ok: false, error: "pin_invalid", vaultLock: true }, 401);
return null;
}
async function handlePortfolioApi(request, url, env, ctx) {
const acct = sanitizeAccountKey(url.searchParams.get("account"));
const primaryKey = "acct:" + acct;
const legacyAltKey = "portfolio:" + acct;
const kv = env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
const denied = checkPin(request, env);
if (denied) return denied;
if (acct === REGISTRY_ACCOUNT) return jsonResponse({ ok: false, error: "reserved_account" }, 400);
if (request.method === "GET") {
if (!kv) return jsonResponse(defaultPortfolioPayload(acct));
let raw = await kv.get(primaryKey);
if (!raw) raw = await kv.get(legacyAltKey);
if (!raw) return jsonResponse(defaultPortfolioPayload(acct));
try {
const parsed = JSON.parse(raw);
return jsonResponse(migratePortfolioRecord(acct, parsed));
} catch (_e) {
// 损坏的记录原样留在 KV 里等待人工恢复；绝不拿默认账本顶替，以免下一次保存把它覆盖掉。
return jsonResponse({ ok: false, error: "stored_record_corrupt", account: acct }, 500);
}
}
if (request.method === "POST" || request.method === "PUT") {
let body = null;
try {
body = await request.json();
} catch (_e) {
return jsonResponse({ ok: false, error: "invalid_json" }, 400);
}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
if (body.holdings !== undefined && !Array.isArray(body.holdings)) return jsonResponse({ ok: false, error: "invalid_holdings" }, 400);
if (body.account !== undefined && body.account !== null && sanitizeAccountKey(body.account) !== acct) return jsonResponse({ ok: false, error: "account_mismatch", account: acct }, 400);
let prevRev = 0;
let existingRaw = null;
let existing = null;
if (kv) {
existingRaw = await kv.get(primaryKey);
// GET 会回落到旧键，写入时也要认它，否则旧记录会被新键永久遮住
if (!existingRaw) existingRaw = await kv.get(legacyAltKey);
if (existingRaw) {
try {
existing = JSON.parse(existingRaw);
prevRev = Number(existing.rev) || 0;
} catch (_e) {
return jsonResponse({ ok: false, error: "stored_record_corrupt", account: acct }, 500);
}
}
}
// 多设备并发：带 baseRev 的写入若落后于云端版本就拒收，防止旧标签页覆盖别处的新成交。
// 不带 baseRev 的旧版前端照常放行（兼容）。
// baseRev 为准；expectedRev 是同一含义的兼容别名（只在没带 baseRev 时生效）。
const baseRev = Number.isFinite(body.baseRev) ? body.baseRev : Number.isFinite(body.expectedRev) ? body.expectedRev : null;
if (existing && baseRev !== null && baseRev < prevRev) {
return jsonResponse({ ok: false, error: "rev_conflict", currentRev: prevRev, baseRev: baseRev, hint: "云端账本已被其他设备更新，请先重新载入再保存" }, 412);
}
const existingHoldings = existing && Array.isArray(existing.holdings) ? existing.holdings : [];
// 请求体里没带的字段沿用已存值：旧版前端不认识 V10 字段，不能因此把它们抹掉。
const merged = Object.assign({}, body);
if (existing) {
for (const k of ["holdings", "stars", "feeConfig", "costBasis", "elderMode", "accountProfile", "valueContracts", "floorHoldings"]) {
if (merged[k] === undefined && existing[k] !== undefined) merged[k] = existing[k];
}
if (merged.accountProfile === null && existing.accountProfile) merged.accountProfile = existing.accountProfile;
if (!LEDGER_LABELS[acct] && merged.label === undefined && existing.label) merged.label = existing.label;
}
// 扩展字段超限就整单拒收；静默清成空值等于替用户删数据
if ((merged.accountProfile != null && !isSmallJson(merged.accountProfile, 8000)) ||
(Array.isArray(merged.valueContracts) && !isSmallJson(merged.valueContracts, 60000)) ||
(Array.isArray(merged.floorHoldings) && !isSmallJson(merged.floorHoldings, 8000))) {
return jsonResponse({ ok: false, error: "extras_too_large", hint: "accountProfile/floorHoldings 上限 8KB，valueContracts 上限 60KB" }, 413);
}
const clean = sanitizePortfolioRecord(acct, merged, prevRev);
// 以清洗后的结果为准：全是无效代码的列表清洗完也是空的
if (clean.holdings.length === 0 && existingHoldings.length > 0 && body.confirmEmpty !== true) {
return jsonResponse({ ok: false, error: "refuse_empty_overwrite", existingHoldings: existingHoldings.length, hint: "清空已有持仓需要显式传 confirmEmpty: true" }, 409);
}
if (kv) {
if (existingRaw) await kv.put("acct-prev:" + acct, existingRaw);
await kv.put(primaryKey, JSON.stringify(clean));
// 新添的持仓 / 自选如果还没有前复权归档，保存成功后在后台补一份；不等它，保存的应答不因此变慢。
if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(warmEodArchives(env, clean).catch(() => null));
}
return jsonResponse(Object.assign({ ok: true }, clean));
}
return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
}
/* 自建因子：每个用户一份，单独存在 factors:<用户> 这个键里——不进账本记录，账本的任何一个字节都不会因为它改变。
 * 这里只存不算：公式是一段文本，边缘从不执行它；页面上由白名单解释器（assets/factor_forge.js）解析，也不经过 eval。
 * 口令锁与账本同一把；baseRev 落后于已存版本一律 412。 */
const FACTOR_MAX = 24;
const FACTOR_EXPR_RE = /^[A-Za-z0-9_+\-*/().,<>=! \t]{1,240}$/;
const FACTOR_NAME_RE = /^[^<>&"'`\\\u0000-\u001f]{1,24}$/;
function sanitizeFactorList(list) {
if (!Array.isArray(list) || list.length > FACTOR_MAX) return null;
const out = [];
for (const f of list) {
if (!f || typeof f !== "object") return null;
const name = typeof f.name === "string" ? f.name.trim() : "";
const expr = typeof f.expr === "string" ? f.expr.trim() : "";
const dir = f.dir === -1 ? -1 : f.dir === 1 || f.dir === undefined ? 1 : null;
if (!FACTOR_NAME_RE.test(name) || !FACTOR_EXPR_RE.test(expr) || dir === null) return null;
const id = typeof f.id === "string" && /^[A-Za-z0-9_\-]{1,32}$/.test(f.id) ? f.id : "f" + (out.length + 1);
const note = typeof f.note === "string" ? f.note.replace(/[<>&"'`\\\u0000-\u001f]/g, "").slice(0, 80) : "";
out.push({ id, name, expr, dir, note });
}
return out;
}
async function handleFactorsApi(request, url, env) {
const denied = checkPin(request, env);
if (denied) return denied;
const acct = sanitizeAccountKey(url.searchParams.get("account"));
if (acct === REGISTRY_ACCOUNT) return jsonResponse({ ok: false, error: "reserved_account" }, 400);
const kv = env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
const key = "factors:" + acct;
let stored = null;
if (kv) {
const raw = await kv.get(key);
if (raw) {
try {
stored = JSON.parse(raw);
} catch (_e) {
return jsonResponse({ ok: false, error: "stored_record_corrupt", account: acct }, 500);
}
}
}
const prevRev = stored ? Number(stored.rev) || 0 : 0;
if (request.method === "GET") return jsonResponse({ ok: true, account: acct, rev: prevRev, updatedAt: (stored && stored.updatedAt) || null, factors: stored && Array.isArray(stored.factors) ? stored.factors : [] });
if (request.method !== "PUT" && request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
let body = null;
try {
body = await request.json();
} catch (_e) {}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
const factors = sanitizeFactorList(body.factors);
if (!factors) return jsonResponse({ ok: false, error: "invalid_factors", hint: "最多 24 个；名字 1~24 字、不带尖括号和引号；公式 1~240 字、只含字母数字与 + - * / ( ) , . < > = !" }, 400);
if (Number.isFinite(body.baseRev) && body.baseRev < prevRev) return jsonResponse({ ok: false, error: "rev_conflict", currentRev: prevRev, baseRev: body.baseRev }, 412);
if (!kv) return jsonResponse({ ok: false, error: "kv_not_bound" }, 503);
const next = { v: 1, account: acct, rev: prevRev + 1, updatedAt: new Date(Date.now()).toISOString(), factors };
await kv.put(key, JSON.stringify(next));
return jsonResponse({ ok: true, account: acct, rev: next.rev, updatedAt: next.updatedAt, factors });
}
// ===================== 云端静默模拟盘（V10.3） =====================
// 键 paper:<账户>，和账本（acct:<账户>）、自建因子（factors:<账户>）分开存。
// 这一段只写 paper:* 与 eod:*；账本键和用户目录在这里一律只读。
// 计算全部在 GuanChaoPaper（assets/paper_sim.js）里：这里只负责读归档、带上时钟、过口令和版本号。
const PAPER_WARM_MAX = 10;
function paperDeps() {
return { kernel: globalThis.GuanChaoKernel.core, engine: globalThis.SwingQuantEngine, forge: globalThis.GuanChaoForge.core };
}
async function paperAccounts(kv) {
const found = [];
if (typeof kv.list === "function") {
let cursor;
for (let page = 0; page < 5; page++) {
const res = await kv.list(cursor ? { prefix: "paper:", cursor } : { prefix: "paper:" });
((res && res.keys) || []).forEach((k) => found.push(String(k.name).slice(6)));
if (!res || res.list_complete || !res.cursor) break;
cursor = res.cursor;
}
} else {
const reg = await eodReadJson(kv, REGISTRY_KEY, null);
(reg && Array.isArray(reg.users) ? reg.users.map((u) => u.key) : LEGACY_ACCOUNTS).forEach((k) => found.push(k));
}
return found.filter((k, i) => k && k !== REGISTRY_ACCOUNT && sanitizeAccountKey(k) === k && found.indexOf(k) === i);
}
// 科创板权限：先看用户目录，目录里没有这个账户再看账本档案；两处都只读
async function paperStar688(kv, acct) {
const reg = await eodReadJson(kv, REGISTRY_KEY, null);
const user = reg && Array.isArray(reg.users) ? reg.users.find((u) => u && u.key === acct) : null;
if (user) return Boolean(user.star688);
const rec = await eodReadJson(kv, "acct:" + acct, null);
return rec && typeof rec === "object" ? Boolean(userFromRecord(acct, rec).star688) : false;
}
async function paperLoadBars(kv, record, cache) {
const P = globalThis.GuanChaoPaper;
const read = async (symbol) => {
if (!cache.has(symbol)) cache.set(symbol, await eodReadJson(kv, "eod:" + symbol, null));
return cache.get(symbol);
};
// 个股只收前复权归档；未复权的备用日线宁可当作「数据没到」，也不拿来算成交和止损
const entry = (rec, needQfq) => (rec && Array.isArray(rec.bars) && rec.bars.length && (!needQfq || rec.adj === "qfq") ? { bars: eodSettledBars(rec.bars, rec.asOf), asOfMs: Date.parse(rec.asOf) } : null);
const out = { bars: {}, bench: entry(await read(P.LIMITS.BENCH), false), mkt: entry(await read(P.LIMITS.MKT), false), missing: [] };
for (const code of P.symbolsOf(record).all) {
const inst = eodResolve(code);
if (!inst) continue;
const e = entry(await read(inst.symbol), true);
if (e) out.bars[code] = e;
else out.missing.push(inst.symbol);
}
return out;
}
// 最近一个 15:30（北京时间）收盘结算点：归档比它旧，就说明还没装进最新一天的收盘
function paperBoundaryMs(nowMs) {
const bj = new Date(nowMs + 8 * 3600e3);
const today = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate(), 7, 30);
return nowMs >= today ? today : today - 86400e3;
}
// 用户点「报名 / 结算」时顺手补档：基准、持仓和已锁委托优先，其次是股票池；一次最多 10 只。定时任务不走这里（它不发外部请求）。
async function paperWarm(env, record, nowMs, max) {
const kv = eodKv(env);
const P = globalThis.GuanChaoPaper;
const out = { warmed: 0, failed: 0, fresh: 0 };
if (!kv) return out;
const syms = P.symbolsOf(record);
const order = [P.LIMITS.BENCH, P.LIMITS.MKT].concat(syms.held, syms.all);
const boundary = paperBoundaryMs(nowMs);
const seen = new Set();
for (const c of order) {
const inst = eodResolve(c);
if (!inst || seen.has(inst.symbol)) continue;
seen.add(inst.symbol);
const want = GuanChaoSymbols.klineAdjFor(inst.symbol, "qfq");
const prev = await eodReadJson(kv, "eod:" + inst.symbol, null);
if (prev && prev.adj === want && Array.isArray(prev.bars) && prev.bars.length >= 21 && Date.parse(prev.asOf) >= boundary) {
out.fresh++;
continue;
}
if (out.warmed + out.failed >= max) break;
try {
const fetched = await eodFetchDaily(inst.symbol, 120);
if (fetched.adj !== want) throw new Error("unadjusted_only");
if (!(await eodStore(kv, inst, fetched, new Date(nowMs).toISOString()))) throw new Error("no_settled_bars");
out.warmed++;
} catch (_e) {
out.failed++;
}
}
return out;
}
function paperView(acct, rec, extra) {
const P = globalThis.GuanChaoPaper;
return jsonResponse(Object.assign({ ok: true, account: acct, rev: Number(rec.rev) || 0, updatedAt: rec.updatedAt || null, serverNow: new Date(Date.now()).toISOString(), limits: { slots: P.LIMITS.SLOTS, capitals: P.LIMITS.CAPITALS, defaultCapital: P.LIMITS.DEFAULT_CAPITAL, universe: P.LIMITS.UNIVERSE }, slots: rec.slots.map((s) => Object.assign({}, s, { summary: P.summary(s) })) }, extra || {}));
}
async function handlePaperApi(request, url, env) {
const denied = checkPin(request, env);
if (denied) return denied;
const acct = sanitizeAccountKey(url.searchParams.get("account"));
if (acct === REGISTRY_ACCOUNT) return jsonResponse({ ok: false, error: "reserved_account" }, 400);
const P = globalThis.GuanChaoPaper;
const kv = eodKv(env);
const key = "paper:" + acct;
let stored = null;
if (kv) {
const raw = await kv.get(key);
if (raw) {
try {
stored = JSON.parse(raw);
} catch (_e) {
return jsonResponse({ ok: false, error: "stored_record_corrupt", account: acct }, 500);
}
}
}
if (!stored || !Array.isArray(stored.slots)) stored = P.emptyRecord(acct);
const prevRev = Number(stored.rev) || 0;
if (request.method === "GET") return paperView(acct, stored);
if (request.method !== "PUT" && request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
let body = null;
try {
body = await request.json();
} catch (_e) {}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
if (Number.isFinite(body.baseRev) && body.baseRev < prevRev) return jsonResponse({ ok: false, error: "rev_conflict", currentRev: prevRev, baseRev: body.baseRev }, 412);
if (!kv) return jsonResponse({ ok: false, error: "kv_not_bound" }, 503);
const nowMs = Date.now();
const action = String(body.action || "");
let next = stored;
const extra = {};
// 请求体里只认「跟跑哪个策略、多少本金、哪些股票」；持仓、委托、成交、净值一个字都不收，全部由服务端结算产生
if (action === "enroll") {
const res = P.enroll(stored, { strategy: body.strategy, capital: body.capital, universe: body.universe, confirmRightSide: body.confirmRightSide, nowMs }, paperDeps());
if (!res.ok) return jsonResponse({ ok: false, error: res.error, hint: res.hint || "" }, res.error === "slots_full" ? 409 : 400);
next = res.record;
extra.enrolled = res.slot.id;
} else if (action === "remove") {
const res = P.remove(stored, String(body.slotId || ""));
if (!res.ok) return jsonResponse({ ok: false, error: "slot_not_found" }, 404);
next = res.record;
} else if (action !== "settle") return jsonResponse({ ok: false, error: "unknown_action", hint: "action 只能是 enroll / remove / settle" }, 400);
if (action !== "remove" && next.slots.length) {
extra.warm = await paperWarm(env, next, nowMs, PAPER_WARM_MAX);
const loaded = await paperLoadBars(kv, next, new Map());
const out = P.settle(next, { nowMs, star688: await paperStar688(kv, acct), bench: loaded.bench, mkt: loaded.mkt, bars: loaded.bars }, paperDeps());
next = out.record;
extra.report = out.report;
extra.archivesMissing = loaded.missing.length;
}
// 幂等：结算后一点没变，就不写、不涨版本号
if (JSON.stringify(next.slots) === JSON.stringify(stored.slots)) return paperView(acct, stored, extra);
next = Object.assign({}, next, { v: 1, account: acct, rev: prevRev + 1, updatedAt: new Date(nowMs).toISOString() });
await kv.put(key, JSON.stringify(next));
return paperView(acct, next, extra);
}
// 定时结算：紧跟在日线归档之后跑。只读刚落库的 eod:* 归档，不发任何外部请求；同一个交易日重复跑不会有任何变化。
async function runPaperSimPipeline(env, scheduledTime) {
const kv = eodKv(env);
if (!kv) return { ok: false, error: "kv_not_bound" };
const P = globalThis.GuanChaoPaper;
const nowMs = Number.isFinite(scheduledTime) ? scheduledTime : Date.now();
const cache = new Map();
const out = { ok: true, asOf: new Date(nowMs).toISOString(), accounts: 0, slots: 0, settledDays: 0, waiting: 0, written: 0, skipped: 0, errors: 0 };
for (const acct of await paperAccounts(kv)) {
try {
const key = "paper:" + acct;
const stored = await eodReadJson(kv, key, null);
if (!stored || !Array.isArray(stored.slots) || !stored.slots.length) continue;
out.accounts++;
out.slots += stored.slots.length;
const loaded = await paperLoadBars(kv, stored, cache);
const res = P.settle(stored, { nowMs, star688: await paperStar688(kv, acct), bench: loaded.bench, mkt: loaded.mkt, bars: loaded.bars }, paperDeps());
res.report.forEach((r) => {
out.settledDays += (r.settled || []).length;
if (r.waiting) out.waiting++;
});
if (!res.changed) continue;
// 写之前再核一次版本号：结算途中用户刚好报名或移除了模拟盘，就放弃这次写入（结算幂等，下一轮再来）
const latest = await eodReadJson(kv, key, null);
if (!latest || (Number(latest.rev) || 0) !== (Number(stored.rev) || 0)) {
out.skipped++;
continue;
}
await kv.put(key, JSON.stringify(Object.assign({}, res.record, { v: 1, account: acct, rev: (Number(stored.rev) || 0) + 1, updatedAt: new Date(nowMs).toISOString() })));
out.written++;
} catch (_e) {
out.errors++;
}
}
await kv.put("eod:paper", JSON.stringify(out));
return out;
}
// 模拟盘要用到的标的：held = 持仓和已锁委托（明天结算离不开），all = 加上各自的股票池
async function paperSymbolSets(kv) {
const out = { held: [], all: [] };
try {
for (const acct of await paperAccounts(kv)) {
const rec = await eodReadJson(kv, "paper:" + acct, null);
if (!rec || !Array.isArray(rec.slots)) continue;
const syms = globalThis.GuanChaoPaper.symbolsOf(rec);
const push = (list, codes) => codes.forEach((c) => {
const inst = eodResolve(c);
if (inst && !list.includes(inst.symbol)) list.push(inst.symbol);
});
push(out.held, syms.held);
push(out.all, syms.all);
}
} catch (_e) {}
return out;
}
async function handleGlobal() {
const keyMap = {
"KS11": { key: "KOSPI", yahoo: "%5EKS11", name: "韩国 KOSPI", market: "亚太盘前(08:00开盘)", impactSector: "半导体/存储/AI算力" },
"SKHYNIX": { key: "SKHYNIX", yahoo: "000660.KS", name: "SK海力士(HBM龙头)", market: "韩国芯片风向标", impactSector: "DDR5/HBM存储芯片链" },
"SAMSUNG": { key: "SAMSUNG", yahoo: "005930.KS", name: "三星电子(参考)", market: "韩国芯片风向标", impactSector: "存储与晶圆代工链" },
"N225": { key: "N225", yahoo: "%5EN225", name: "日经225", market: "亚太盘前(08:00开盘)", impactSector: "亚太风险偏好/出口制造" },
"SOX": { key: "SOX", yahoo: "%5ESOX", name: "费城半导体 SOX", market: "隔夜美股", impactSector: "A股半导体全链条" },
"NDX": { key: "NDX", yahoo: "%5ENDX", name: "纳斯达克100", market: "隔夜美股", impactSector: "AI科技/成长股情绪" },
"VIX": { key: "VIX", yahoo: "%5EVIX", name: "Cboe VIX 恐慌指数", market: "隔夜波动率", impactSector: "全球权益风险偏好" },
"CN00Y": { key: "A50", yahoo: "FXI", name: "中国大盘ETF/A50风向", market: "海外中国资产", impactSector: "A股大盘权重开盘风向" },
"USDCNH": { key: "USDCNH", yahoo: "CNH=X", name: "离岸人民币 USDCNH", market: "外汇实时", impactSector: "北向资金与核心资产" }
};
const yahooHeaders = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36" };
const fromYahoo = async (k) => {
const meta = keyMap[k];
try {
const yr = await fetchWithTimeout(`https://query1.finance.yahoo.com/v8/finance/chart/${meta.yahoo}?interval=1d&range=5d`, { headers: yahooHeaders, cf: { cacheTtl: 15, cacheEverything: false } }, 5000);
if (!yr.ok) return null;
const snap = yahooDailySnapshot(await yr.json());
if (!snap) return null;
return Object.assign({ key: meta.key, name: meta.name, market: meta.market, impactSector: meta.impactSector }, snap);
} catch (_e) {
return null;
}
};
// 100.NDX 在东财是纳斯达克综指，不是纳斯达克 100：不向东财要这一项，纳指 100 一律取 Yahoo %5ENDX。
const secids = "100.KS11,100.N225,100.SOX,100.VIX,104.CN00Y,133.USDCNH";
// 必须齐的八项。东财要 N 个只回 M 个时不报错（2026-12-10 线上核到：SOX、VIX 被整行漏掉），所以逐项核对，缺的、不全的都去 Yahoo 补。
const CANON = ["KS11", "SKHYNIX", "SAMSUNG", "N225", "SOX", "NDX", "VIX", "USDCNH"];
const filled = (it) => (it ? [it.price, it.chgPct].filter((v) => typeof v === "number" && Number.isFinite(v)).length + (it.asOf ? 1 : 0) : 0);
// f124 = 该行情的更新时间（秒）。拿不到就是 asOf:null，由前端判为「未核验」，不拿抓取时间冒充行情时间。
const emUrl = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${secids}&fields=f2,f3,f4,f12,f14,f18,f124`;
try {
const r = await fetchWithTimeout(emUrl, { headers: { "Referer": "https://quote.eastmoney.com/", "User-Agent": "Mozilla/5.0" } }, 5000);
if (!r.ok) throw new Error("em_http_" + r.status);
const j = await r.json();
const diff = (j && j.data && Array.isArray(j.data.diff)) ? j.data.diff : [];
if (!diff.length) throw new Error("em_empty");
const byKey = new Map();
diff.forEach((row) => {
// 东财的 NDX 行即使回来也不用（综指冒充纳指 100）
if (row.f12 === "NDX") return;
const meta = keyMap[row.f12] || { key: row.f12, name: row.f14, market: "全球市场", impactSector: "跨市场情绪" };
const price = typeof row.f2 === "number" ? row.f2 : null;
const chgPct = typeof row.f3 === "number" ? row.f3 : null;
const asOf = typeof row.f124 === "number" && row.f124 > 1e9 ? new Date(row.f124 * 1000).toISOString() : null;
if (!byKey.has(meta.key)) byKey.set(meta.key, { key: meta.key, name: meta.name, market: meta.market, impactSector: meta.impactSector, price, chgPct, prevClose: typeof row.f18 === "number" ? row.f18 : null, chgBasis: chgPct === null ? null : "prev_daily_close", asOf });
});
const need = CANON.filter((k) => filled(byKey.get(keyMap[k].key)) < 3);
const got = await Promise.all(need.map(fromYahoo));
const backfilled = [];
got.forEach((y) => {
// Yahoo 也不全时，谁有效字段多用谁；一样多就留东财那行
if (y && filled(y) > filled(byKey.get(y.key))) {
byKey.set(y.key, y);
backfilled.push(y.key);
}
});
const order = CANON.map((k) => keyMap[k].key);
const items = order.map((k) => byKey.get(k)).filter(Boolean).concat(Array.from(byKey.values()).filter((it) => order.indexOf(it.key) < 0));
return jsonResponse({ ok: true, version: VERSION, source: "eastmoney", backfilled, updatedAt: new Date().toISOString(), items });
} catch (_emErr) {
try {
const items = (await Promise.all(CANON.map(fromYahoo))).filter(Boolean);
if (!items.length) throw new Error("yahoo_fallback_empty");
return jsonResponse({ ok: true, version: VERSION, source: "yahoo_edge_fallback", updatedAt: new Date().toISOString(), items });
} catch (e2) {
return jsonResponse({ ok: false, error: String(e2) }, 502);
}
}
}
/* Yahoo chart（interval=1d&range=5d）→ 最新价、上一交易日收盘、行情时间。
 * 有两根以上日线时不能用 meta.chartPreviousClose：range=5d 时它是 5 个交易日前的收盘价，拿它算出来的是 5 日涨跌幅。
 * 做法：上一个交易日的那根有效收盘才是昨收；整段只回一根当日线时才采用 chartPreviousClose；两样都没有，涨跌幅给 null。 */
function yahooDailySnapshot(yj) {
const res = yj && yj.chart && yj.chart.result && yj.chart.result[0];
const ym = res && res.meta;
if (!ym || typeof ym.regularMarketPrice !== "number") return null;
const price = +ym.regularMarketPrice;
const ts = Array.isArray(res.timestamp) ? res.timestamp : [];
const cl = (res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close) || [];
const bars = [];
for (let i = 0; i < cl.length; i++) if (typeof cl[i] === "number" && Number.isFinite(cl[i])) bars.push({ t: typeof ts[i] === "number" ? ts[i] : null, c: cl[i] });
const rmt = typeof ym.regularMarketTime === "number" && ym.regularMarketTime > 1e9 ? ym.regularMarketTime : null;
let prev = null;
if (bars.length) {
const last = bars[bars.length - 1];
if (rmt !== null && last.t !== null) {
// 有行情时间：昨收 = 时间戳比行情时间早满 24 小时的最后一根有效日线。
// 24 小时外汇（CNH=X）当天会有两根——00:00 的日线和时间戳等于（或略晚于）行情时间的「活」线——它们是同一个交易日，
// 「倒数第二根」因此可能还是今天；只按「是不是最后一根」判会把今天当昨收，算出 0%。
for (let i = bars.length - 1; i >= 0; i--) {
if (bars[i].t !== null && rmt - bars[i].t >= 86400) {
prev = bars[i].c;
break;
}
}
} else {
// 没有行情时间：看最后一根的收盘价是否等于最新价来判断它是不是当天这根
const lastIsCurrent = Math.abs(last.c - price) <= Math.abs(price) * 1e-6;
if (!lastIsCurrent) prev = last.c;
else if (bars.length >= 2) prev = bars[bars.length - 2].c;
}
}
// 上游整段只回了一根日线，而且它就是当天这根（24 小时外汇 CNH=X 在 5d / 10d / 1mo 下都是这样）：
// 这时 meta.chartPreviousClose 是「这一根之前的收盘」，也就是昨收，可以用。
// 多于一个时间戳时它是区间起点之前的收盘（5 日前），照旧不用——所以判的是时间戳个数，不是有效收盘个数。
if (prev === null && ts.length === 1 && bars.length === 1 && typeof ym.chartPreviousClose === "number" && Number.isFinite(ym.chartPreviousClose) && ym.chartPreviousClose > 0) prev = +ym.chartPreviousClose;
const chgPct = prev !== null && prev > 0 ? +(((price - prev) / prev) * 100).toFixed(2) : null;
return { price, chgPct, prevClose: prev, chgBasis: chgPct === null ? null : "prev_daily_close", asOf: rmt !== null ? new Date(rmt * 1000).toISOString() : null };
}
function parseTencentKlineRows(rows) {
return (Array.isArray(rows) ? rows : [])
.map((a) => ({ d: String(a[0]), o: +a[1], c: +a[2], h: +a[3], l: +a[4], v: +a[5] }))
.filter((b) => Number.isFinite(b.o) && Number.isFinite(b.c) && Number.isFinite(b.h) && Number.isFinite(b.l));
}
async function handleKline(url, env) {
const code = url.searchParams.get("code") || "";
const period = url.searchParams.get("period") || "day";
// 4.1 之前的前端对指数发裸码 000001 / 000300；K 线接口对这两个歧义码按指数解析并在响应里标注，
// 新前端一律发带前缀的规范符号，不依赖这条兼容分支。
const inst = GuanChaoSymbols.resolveCanonicalSymbol(code, { ambiguousDefault: "index" });
if (!inst.ok) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const sym = inst.symbol;
const identity = { code, symbol: sym, kind: inst.kind, ambiguous: inst.ambiguous };
const start = url.searchParams.get("start");
const end = url.searchParams.get("end");
const ranged = Boolean(start || end);
if (ranged && (!start || !end || !isIsoDate(start) || !isIsoDate(end) || start > end)) {
return jsonResponse({ ok: false, error: "invalid_range" }, 400);
}
const count = ranged
? 800
: Math.min(240, Math.max(20, parseInt(url.searchParams.get("count") || "120", 10) || 120));
const asOf = new Date().toISOString();
// 五日分时 / 分钟线：只有腾讯一个来源。失败时回结构化 502，写明原因，前端据此显示「未取到」。
if (period === "5d" || /^(15m|30m|60m)$/.test(period)) {
try {
if (period === "5d") {
const j = await tencentKlineJson(`https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${sym}`);
const stockData = j && j.data && j.data[sym];
const days = (stockData && Array.isArray(stockData.data)) ? stockData.data : [];
return jsonResponse(Object.assign({ ok: true }, identity, { period: "5d", days, asOf, source: "tencent_day_query" }));
}
const mMap = { "15m": "m15", "30m": "m30", "60m": "m60" };
const j = await tencentKlineJson(`https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${sym},${mMap[period]},,${count}`);
const rows = (j && j.data && j.data[sym] && j.data[sym][mMap[period]]) || [];
return jsonResponse(Object.assign({ ok: true }, identity, { period, adj: "none", bars: parseTencentKlineRows(rows), asOf, source: "tencent_mkline" }));
} catch (e) {
return jsonResponse(Object.assign({ ok: false }, identity, { period, error: upstreamErrName(e), asOf }), 502);
}
}
// 日 / 周 / 月线，三级来源，前两级都是前复权：
//   ① 腾讯主域名 → ② 腾讯备用域名（只在要前复权时重试）→ ③ KV 里定时任务存好的前复权日线归档 eod:<symbol>
//   → ④ 以上全空才换新浪日线。新浪是未复权数据，降级结果如实标注 adj:"none"、degraded:true。
// 池外持仓股（不在随包数据里的票）只有这一条路拿日线：主域名抖一下就掉到未复权，价位会整场未核验，所以 ③ 必须排在 ④ 前面。
const pKey = period === "week" ? "week" : (period === "month" ? "month" : "day");
const adjMode = GuanChaoSymbols.klineAdjFor(sym, url.searchParams.get("adj") || "qfq");
const adjParam = adjMode === "none" ? "" : adjMode;
const fqQuery = `/appstock/app/fqkline/get?param=${sym},${pKey},${ranged ? start : ""},${ranged ? end : ""},${count},${adjParam}`;
const attempts = [];
let bars = [];
let source = "tencent_fqkline";
let adjOut = adjMode;
let primaryOk = false;
let archive = null;
const hosts = adjMode === "qfq" ? TENCENT_FQ_HOSTS : TENCENT_FQ_HOSTS.slice(0, 1);
for (let hi = 0; hi < hosts.length && bars.length === 0; hi++) {
const tag = hi === 0 ? "tencent_fqkline" : "tencent_fqkline_alt";
try {
const j = await tencentKlineJson("https://" + hosts[hi] + fqQuery);
if (j && typeof j.code === "number" && j.code !== 0) throw new Error("upstream_error_code_" + j.code);
const node = j && j.data && j.data[sym];
const fieldName = adjParam ? (adjParam + pKey) : pKey;
bars = parseTencentKlineRows((node && (node[fieldName] || node[pKey])) || []);
primaryOk = true;
if (bars.length) source = tag;
attempts.push({ source: tag, ok: true, bars: bars.length });
} catch (e) {
attempts.push({ source: tag, ok: false, error: upstreamErrName(e) });
}
}
const thinBj = bars.length < 5 && /^bj899/.test(sym) && pKey === "day";
if (adjMode === "qfq" && bars.length === 0) {
// ③ 腾讯两个域名都没给出前复权日线：先用 KV 归档里已收盘的前复权日线（周 / 月线由它聚合）
const kv = eodKv(env);
if (kv) {
try {
const rec = await eodReadJson(kv, "eod:" + sym, null);
let kb = rec && rec.adj === "qfq" && Array.isArray(rec.bars) ? eodSettledBars(rec.bars, rec.asOf).filter((b) => b && isIsoDate(b.d) && Number(b.c) > 0) : [];
if (ranged) kb = kb.filter((b) => b.d >= start && b.d <= end);
if (pKey !== "day") kb = aggregateDailyBars(kb, pKey);
if (!ranged) kb = kb.slice(-count);
attempts.push(kb.length ? { source: "kv_eod_qfq", ok: true, bars: kb.length } : { source: "kv_eod_qfq", ok: false, error: "no_qfq_archive" });
if (kb.length) {
bars = kb;
source = "kv_eod_qfq";
adjOut = "qfq";
archive = { asOf: rec.asOf || null, lastBarDate: kb[kb.length - 1].d };
}
} catch (e) {
attempts.push({ source: "kv_eod_qfq", ok: false, error: upstreamErrName(e) });
}
}
}
if (bars.length === 0 || thinBj) {
try {
const want = ranged ? 1023 : (pKey === "day" ? count : Math.min(1023, count * (pKey === "week" ? 5 : 22)));
let alt = await fetchSinaDailyBars(sym, want, 1023);
if (ranged) alt = alt.filter((b) => b.d >= start && b.d <= end);
if (pKey !== "day") alt = aggregateDailyBars(alt, pKey);
if (!ranged) alt = alt.slice(-count);
attempts.push({ source: "sina_kline", ok: true, bars: alt.length });
if (alt.length > bars.length) {
bars = alt;
source = "sina_kline_fallback";
adjOut = "none";
}
} catch (e) {
attempts.push({ source: "sina_kline", ok: false, error: upstreamErrName(e) });
}
}
if (!primaryOk && source !== "sina_kline_fallback" && source !== "kv_eod_qfq") {
return jsonResponse(Object.assign({ ok: false }, identity, { period: pKey, error: "all_upstreams_failed", attempts, asOf }), 502);
}
const payload = Object.assign({ ok: true }, identity, { period: pKey, adj: adjOut, bars, asOf, source });
if (source === "sina_kline_fallback") {
payload.degraded = true;
payload.attempts = attempts;
}
if (source === "kv_eod_qfq") {
// 归档是前复权的已收盘日线：可以拿去算价位，不算降级；写明它截至哪一天、什么时候存的
payload.degraded = false;
payload.archive = archive;
payload.attempts = attempts;
}
if (ranged) payload.range = { start, end };
return jsonResponse(payload);
}
// 腾讯前复权日线的两个域名：主域名在海外边缘偶发抖动时换备用域名再要一次。
const TENCENT_FQ_HOSTS = ["web.ifzq.gtimg.cn", "ifzq.gtimg.cn"];
const TENCENT_KLINE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
function upstreamErrName(e) {
if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return "upstream_timeout";
const m = String((e && e.message) || e || "unknown");
return /^[a-z0-9_]+$/i.test(m) ? m.slice(0, 80) : "upstream_unreachable";
}
// 腾讯行情接口：带浏览器 UA 与 gu.qq.com 来源，否则边缘节点上常被回一页 HTML。超时 6 秒。
async function tencentKlineJson(u) {
const r = await fetchWithTimeout(u, { headers: { "User-Agent": TENCENT_KLINE_UA, Referer: "https://gu.qq.com/", Accept: "application/json,text/plain,*/*" } }, 6000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
const text = await r.text();
try {
return JSON.parse(text);
} catch (_e) {
throw new Error("upstream_not_json");
}
}
// 日线聚合成周线 / 月线：开=首日开，高=最高，低=最低，收=末日收，量=求和；日期取该周（月）最后一个交易日。
function aggregateDailyBars(bars, unit) {
const out = [];
let key = null;
for (const b of bars) {
let k;
if (unit === "month") k = b.d.slice(0, 7);
else {
const t = Date.parse(b.d + "T00:00:00Z");
const dow = (new Date(t).getUTCDay() + 6) % 7;
k = new Date(t - dow * 86400000).toISOString().slice(0, 10);
}
if (k !== key) {
out.push({ d: b.d, o: b.o, c: b.c, h: b.h, l: b.l, v: b.v });
key = k;
} else {
const w = out[out.length - 1];
w.d = b.d;
w.c = b.c;
if (b.h > w.h) w.h = b.h;
if (b.l < w.l) w.l = b.l;
w.v += b.v;
}
}
return out;
}
// ===================== 盘后 EOD 管线（GC-09） =====================
// 两个时点（UTC cron）：北京 15:35 收盘落库；北京 05:15 兜底补抓并覆盖前一日修正值。
const EOD_CRONS = [
{ cron: "35 7 * * 1-5", beijing: "15:35", purpose: "A 股收盘后落库" },
{ cron: "15 21 * * *", beijing: "05:15", purpose: "次日凌晨补抓与校正" }
];
const EOD_CORE = ["sh000001", "sz399001", "sz399006", "sh000300", "sh600176", "sh511990", "sh511880"];
const EOD_MAX_PER_RUN = 40;
const EOD_KEEP_BARS = 400;
function eodKv(env) {
return env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
}
function eodResolve(code) {
// 这里裸码一律是个股；指数必须带交易所前缀。
const inst = GuanChaoSymbols.resolveCanonicalSymbol(code, { ambiguousDefault: "stock" });
return inst && inst.ok ? inst : null;
}
function decodeSmartboxUnicode(str) {
return String(str || "").replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
async function handleSearchProxy(url) {
const q = String(url.searchParams.get("q") || "").trim();
if (!q) return jsonResponse({ ok: true, items: [] });
const builtin = [
{ mkt: "sh", code: "000001", symbol: "sh000001", stateKey: "sh000001", name: "上证指数", py: "szzs", kind: "index", tag: "指数" },
{ mkt: "sz", code: "399001", symbol: "sz399001", stateKey: "sz399001", name: "深证成指", py: "szcz", kind: "index", tag: "指数" },
{ mkt: "sz", code: "399006", symbol: "sz399006", stateKey: "sz399006", name: "创业板指", py: "cybz", kind: "index", tag: "指数" },
{ mkt: "sh", code: "000688", symbol: "sh000688", stateKey: "sh000688", name: "科创50", py: "kc50", kind: "index", tag: "指数" },
{ mkt: "bj", code: "899050", symbol: "bj899050", stateKey: "bj899050", name: "北证50", py: "bz50", kind: "index", tag: "指数" },
{ mkt: "sh", code: "000300", symbol: "sh000300", stateKey: "sh000300", name: "沪深300", py: "hs300", kind: "index", tag: "指数" }
];
const ql = q.toLowerCase();
const localHits = builtin.filter((b) => b.code.includes(ql) || b.name.toLowerCase().includes(ql) || b.py.includes(ql));
try {
const sbUrl = "https://smartbox.gtimg.cn/s3/?v=2&t=all&c=1&q=" + encodeURIComponent(q);
const r = await fetchWithTimeout(sbUrl, { headers: { "User-Agent": BOARD_UA, "Referer": "https://gu.qq.com/" } }, 4500);
if (!r.ok) throw new Error("smartbox_http_" + r.status);
const txt = await r.text();
const m = txt.match(/v_hint="([^"]*)"/);
const seen = new Set(localHits.map((x) => x.symbol));
const out = localHits.slice();
if (m && m[1] && m[1] !== "N") {
m[1].split("^").forEach((row) => {
const p = row.split("~");
if (p.length < 5) return;
const mkt = String(p[0] || "").toLowerCase();
const code = String(p[1] || "").trim();
const rawType = String(p[4] || "").toUpperCase();
if (!["sh", "sz", "bj"].includes(mkt) || !/^\d{6}$/.test(code)) return;
if (!/^(GP|ETF|LOF|ZS)/.test(rawType)) return;
const sym = mkt + code;
if (seen.has(sym)) return;
const isIdx = rawType === "ZS" || GuanChaoSymbols.isIndexKey(sym);
if (isIdx && !GuanChaoSymbols.isIndexKey(sym)) return;
seen.add(sym);
const name = decodeSmartboxUnicode(p[2]).trim();
const py = String(p[3] || "").toLowerCase();
const tag = isIdx ? "指数" : /^ETF/.test(rawType) ? "ETF" : /^LOF/.test(rawType) ? "LOF" : code.startsWith("688") ? "科创" : code.startsWith("300") ? "创业" : /^(92|8|4)/.test(code) ? "北交" : "A股";
out.push({ mkt, code, symbol: sym, stateKey: isIdx ? sym : code, name, py, kind: isIdx ? "index" : "stock", tag });
});
}
return jsonResponse({ ok: true, items: out.slice(0, 16) }, 200, { "Cache-Control": "public, max-age=60" });
} catch (err) {
return jsonResponse({ ok: localHits.length > 0, items: localHits, error: String(err && err.message ? err.message : err) }, localHits.length ? 200 : 502);
}
}
async function fetchSinaDailyBars(sym, count, maxLen) {
const n = Math.min(Number(maxLen) > 0 ? Number(maxLen) : 240, Math.max(20, Number(count) || 120));
const u = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${encodeURIComponent(sym)}&scale=240&ma=no&datalen=${n}`;
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, "Referer": "https://finance.sina.com.cn/" } }, 5000);
if (!r.ok) throw new Error("sina_kline_http_" + r.status);
const text = await r.text();
let rows;
try {
rows = JSON.parse(text);
} catch (_e) {
throw new Error("sina_kline_not_json");
}
if (!Array.isArray(rows)) return [];
return rows.map((x) => ({
d: String(x.day || "").slice(0, 10),
o: +Number(x.open).toFixed(2),
c: +Number(x.close).toFixed(2),
h: +Number(x.high).toFixed(2),
l: +Number(x.low).toFixed(2),
v: Math.round(Number(x.volume) || 0)
})).filter((b) => isIsoDate(b.d) && Number.isFinite(b.c) && b.c > 0);
}
async function eodFetchDaily(sym, count) {
let adj = GuanChaoSymbols.klineAdjFor(sym, "qfq");
const adjParam = adj === "none" ? "" : adj;
const hosts = adj === "qfq" ? TENCENT_FQ_HOSTS : TENCENT_FQ_HOSTS.slice(0, 1);
let bars = [];
let lastErr = null;
let answered = false;
for (let hi = 0; hi < hosts.length && bars.length === 0; hi++) {
try {
const j = await tencentKlineJson(`https://${hosts[hi]}/appstock/app/fqkline/get?param=${sym},day,,,${count},${adjParam}`);
const node = j && j.data && j.data[sym];
const rows = (node && (node[adjParam ? adjParam + "day" : "day"] || node.day)) || [];
bars = parseTencentKlineRows(rows).filter((b) => b && isIsoDate(b.d) && b.c > 0);
answered = true;
} catch (e) {
lastErr = e;
}
}
if (!answered) throw lastErr || new Error("empty_bars");
if (bars.length === 0 || (bars.length < 5 && /^bj899/.test(sym))) {
try {
const sb = await fetchSinaDailyBars(sym, count);
if (sb.length > bars.length) {
bars = sb;
// 新浪日线是未复权的：照实标 none，绝不顶着 qfq 的名字进归档
adj = "none";
}
} catch (_e) {}
}
if (!bars.length) throw new Error("empty_bars");
return { adj, bars };
}
function eodMergeBars(oldBars, newBars) {
const byDate = new Map();
(Array.isArray(oldBars) ? oldBars : []).forEach((b) => b && b.d && byDate.set(b.d, b));
newBars.forEach((b) => byDate.set(b.d, b));
return Array.from(byDate.values()).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).slice(-EOD_KEEP_BARS);
}
async function eodReadJson(kv, key, fallback) {
try {
const raw = await kv.get(key);
return raw ? JSON.parse(raw) : fallback;
} catch (_e) {
return fallback;
}
}
// 北京时间 15:30 之前取到的「当天那根」还没收盘，不能当日线写进归档。
const EOD_SETTLE_MIN = 15 * 60 + 30;
function eodSettledBars(bars, asOf) {
const t = Date.parse(asOf);
if (!Array.isArray(bars) || !Number.isFinite(t)) return Array.isArray(bars) ? bars : [];
const bj = new Date(t + 8 * 3600e3);
const day = bj.toISOString().slice(0, 10);
const mins = bj.getUTCHours() * 60 + bj.getUTCMinutes();
if (mins >= EOD_SETTLE_MIN) return bars;
return bars.filter((b) => !(b && b.d === day));
}
async function eodStore(kv, inst, fetched, asOf) {
const key = "eod:" + inst.symbol;
const prev = await eodReadJson(kv, key, null);
// 已有前复权归档、这次却只拿到未复权的备用日线：保留原归档，不拿未复权的覆盖它
if (prev && prev.adj === "qfq" && fetched.adj === "none" && Array.isArray(prev.bars) && prev.bars.length) return prev;
// 复权口径变了就不与旧序列混拼
const base = prev && prev.adj === fetched.adj ? eodSettledBars(prev.bars, prev.asOf) : [];
const settled = eodSettledBars(fetched.bars, asOf);
if (!settled.length && !base.length) return null;
const bars = eodMergeBars(base, settled);
const rec = { symbol: inst.symbol, kind: inst.kind, adj: fetched.adj, asOf, lastBarDate: bars[bars.length - 1].d, bars };
await kv.put(key, JSON.stringify(rec));
return rec;
}
// 保存账本时的后台预热：只补「还没有前复权归档」的标的，一次最多 8 只（子请求预算）；只写 eod:<symbol>，不碰任何账本键。
const EOD_WARM_MAX = 8;
async function warmEodArchives(env, record) {
const kv = eodKv(env);
const out = { warmed: [], failed: [], had: 0 };
if (!kv || !record) return out;
const codes = [].concat((Array.isArray(record.holdings) ? record.holdings : []).map((h) => h && h.code), Array.isArray(record.stars) ? record.stars : []);
const seen = new Set();
for (const c of codes) {
const inst = eodResolve(c);
if (!inst || seen.has(inst.symbol)) continue;
seen.add(inst.symbol);
const want = GuanChaoSymbols.klineAdjFor(inst.symbol, "qfq");
const prev = await eodReadJson(kv, "eod:" + inst.symbol, null);
if (prev && prev.adj === want && Array.isArray(prev.bars) && prev.bars.length >= 21) {
out.had++;
continue;
}
if (out.warmed.length + out.failed.length >= EOD_WARM_MAX) break;
try {
const fetched = await eodFetchDaily(inst.symbol, 120);
if (fetched.adj !== want) throw new Error("unadjusted_only");
const rec = await eodStore(kv, inst, fetched, new Date(Date.now()).toISOString());
if (!rec) throw new Error("no_settled_bars");
out.warmed.push(inst.symbol);
} catch (e) {
out.failed.push({ symbol: inst.symbol, error: String(e && e.message ? e.message : e) });
}
}
return out;
}
async function eodCollectSymbols(kv) {
const set = new Set(EOD_CORE);
// 模拟盘的持仓和已锁委托每次必抓（排在核心标的后面，不参与轮转），否则第二天没法按真实开盘价结算
const paper = await paperSymbolSets(kv);
paper.held.slice(0, 12).forEach((s) => set.add(s));
const priority = set.size;
const reg = await eodReadJson(kv, REGISTRY_KEY, null);
const accounts = reg && Array.isArray(reg.users) ? reg.users.map((u) => u.key) : LEGACY_ACCOUNTS;
for (const acct of accounts) {
const rec = await eodReadJson(kv, "acct:" + acct, null) || defaultPortfolioPayload(acct);
const codes = [].concat((rec.holdings || []).map((h) => h && h.code), rec.stars || []);
codes.forEach((c) => {
const inst = eodResolve(c);
if (inst) set.add(inst.symbol);
});
}
paper.all.forEach((s) => set.add(s));
(await eodReadJson(kv, "eod:watch", [])).forEach((s) => typeof s === "string" && /^[a-z]{2}\d{6}$/.test(s) && set.add(s));
const all = Array.from(set);
all.priority = priority;
return all;
}
async function runEodPipeline(env, cron, scheduledTime) {
const kv = eodKv(env);
if (!kv) return { ok: false, error: "kv_not_bound" };
const asOf = new Date(Number.isFinite(scheduledTime) ? scheduledTime : Date.now()).toISOString();
const all = await eodCollectSymbols(kv);
// 超出单次子请求预算时轮转：核心标的每次都抓，其余按游标分批
const core = all.slice(0, Math.min(all.length, EOD_MAX_PER_RUN));
let batch = core;
if (all.length > EOD_MAX_PER_RUN) {
const pri = Math.min(all.priority || EOD_CORE.length, EOD_MAX_PER_RUN - 8);
const head = all.slice(0, pri);
const rest = all.slice(pri);
const room = EOD_MAX_PER_RUN - pri;
const cursor = Number((await eodReadJson(kv, "eod:cursor", { i: 0 })).i) || 0;
const start = cursor % rest.length;
const pick = [];
for (let i = 0; i < Math.min(room, rest.length); i++) pick.push(rest[(start + i) % rest.length]);
batch = head.concat(pick);
await kv.put("eod:cursor", JSON.stringify({ i: (start + room) % rest.length }));
}
let okCount = 0;
const failed = [];
for (const sym of batch) {
const inst = GuanChaoSymbols.resolveCanonicalSymbol(sym, { ambiguousDefault: "stock" });
try {
const fetched = await eodFetchDaily(sym, 120);
await eodStore(kv, inst, fetched, asOf);
okCount++;
} catch (e) {
failed.push({ symbol: sym, error: String(e && e.message ? e.message : e) });
}
}
const meta = { asOf, cron: cron || "manual", total: all.length, attempted: batch.length, ok: okCount, failed };
await kv.put("eod:meta", JSON.stringify(meta));
return Object.assign({ ok: true }, meta);
}
async function handleEod(request, url, env) {
const kv = eodKv(env);
if (url.pathname === "/api/eod/status") {
let meta = kv ? await eodReadJson(kv, "eod:meta", null) : null;
if (meta && Array.isArray(meta.failed) && vaultLockOn(env) && !pinGiven(request, env)) {
meta = Object.assign({}, meta, { failedCount: meta.failed.length });
delete meta.failed;
} else if (meta && Array.isArray(meta.failed)) meta = Object.assign({ failedCount: meta.failed.length }, meta);
return jsonResponse({ ok: true, kvBound: Boolean(kv), meta, paper: kv ? await eodReadJson(kv, "eod:paper", null) : null, crons: EOD_CRONS });
}
const inst = eodResolve(url.searchParams.get("code") || "");
if (!inst) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const identity = { symbol: inst.symbol, kind: inst.kind };
if (kv) {
const rec = await eodReadJson(kv, "eod:" + inst.symbol, null);
const bars = rec && Array.isArray(rec.bars) ? eodSettledBars(rec.bars, rec.asOf) : [];
if (bars.length) {
return jsonResponse(Object.assign({ ok: true }, identity, { adj: rec.adj, bars, asOf: rec.asOf, lastBarDate: bars[bars.length - 1].d, source: "kv_eod" }));
}
}
try {
const fetched = await eodFetchDaily(inst.symbol, 120);
const asOf = new Date(Date.now()).toISOString();
const settled = eodSettledBars(fetched.bars, asOf);
const pendingToday = settled.length < fetched.bars.length;
if (!settled.length) throw new Error("no_settled_bars");
let rec = { adj: fetched.adj, bars: settled, asOf, lastBarDate: settled[settled.length - 1].d };
if (kv) {
rec = (await eodStore(kv, inst, fetched, asOf)) || rec;
const watch = await eodReadJson(kv, "eod:watch", []);
if (Array.isArray(watch) && !watch.includes(inst.symbol)) {
watch.push(inst.symbol);
await kv.put("eod:watch", JSON.stringify(watch.slice(-200)));
}
}
return jsonResponse(Object.assign({ ok: true }, identity, { adj: rec.adj, bars: rec.bars, asOf: rec.asOf, lastBarDate: rec.lastBarDate, pendingToday, source: "on_demand" }));
} catch (e) {
return jsonResponse(Object.assign({ ok: false }, identity, { bars: [], error: String(e && e.message ? e.message : e) }), 502);
}
}
// ===================== 板块资金流（GC-20） =====================
function numOrNull(v) {
return typeof v === "number" && Number.isFinite(v) ? v : null;
}
// 东方财富 push2 对 Cloudflare 边缘出口时常直接拒绝（线上实测 502），依次换主机、换新浪资金流；
// 全部失败时回放 KV 里上一次真实取到的快照并标 stale，绝不拿静态数字顶替。
const EM_PUSH2_HOSTS = ["push2.eastmoney.com", "push2delay.eastmoney.com", "17.push2.eastmoney.com"];
const BOARD_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
async function fetchWithTimeout(u, init, ms) {
const opts = Object.assign({}, init || {});
if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") opts.signal = AbortSignal.timeout(ms || 6000);
return fetch(u, opts);
}
async function boardsFromEastmoney(kind) {
const q = "/api/qt/clist/get?pn=1&pz=120&po=1&np=1&fltt=2&invt=2&fid=f62&fs=m:90+t:" + kind + "&fields=f12,f14,f3,f62,f6,f8";
const tried = [];
for (const host of EM_PUSH2_HOSTS) {
try {
const r = await fetchWithTimeout("https://" + host + q, { headers: { "User-Agent": BOARD_UA, Referer: "https://data.eastmoney.com/bkzj/hy.html", Accept: "application/json,text/plain,*/*" } }, 6000);
if (!r.ok) throw new Error("http_" + r.status);
const j = await r.json();
const diff = j && j.data && Array.isArray(j.data.diff) ? j.data.diff : null;
if (!diff) throw new Error("empty_payload");
const items = diff.filter((x) => x && x.f12 && x.f14).map((x) => ({
code: String(x.f12), name: String(x.f14), pct: numOrNull(x.f3), mainNetInflow: numOrNull(x.f62), netInflow: numOrNull(x.f62), amount: numOrNull(x.f6), turnover: numOrNull(x.f8)
}));
if (!items.length) throw new Error("empty_payload");
return { items, source: "eastmoney_clist", flowLabel: "主力净流入", tried };
} catch (e) {
tried.push(host + ":" + String(e && e.message ? e.message : e));
}
}
const err = new Error("eastmoney_unreachable");
err.tried = tried;
throw err;
}
function sinaNum(v) {
if (v === null || v === undefined || v === "" || v === "-") return null;
const n = Number(v);
return Number.isFinite(n) ? n : null;
}
async function boardsFromSina(kind) {
// fenlei：0 = 新浪行业，1 = 概念
const u = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_bk?page=1&num=120&sort=netamount&asc=0&fenlei=" + (kind === "3" ? "1" : "0");
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://vip.stock.finance.sina.com.cn/moneyflow/" } }, 6000);
if (!r.ok) throw new Error("sina_http_" + r.status);
const text = (await r.text()).trim();
let rows;
try {
rows = JSON.parse(text);
} catch (_e) {
// 新浪这组接口的键名常不带引号
rows = JSON.parse(text.replace(/([{,])\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":'));
}
if (!Array.isArray(rows) || !rows.length) throw new Error("sina_empty_payload");
const items = rows.filter((x) => x && x.name).map((x) => {
const ratio = sinaNum(x.avg_changeratio);
// avg_changeratio 是小数比例（0.0123 = 1.23%）；换算后超过 ±25% 说明口径不符，宁可留空
const pct = ratio === null || Math.abs(ratio * 100) > 25 ? null : Math.round(ratio * 1e6) / 1e4;
// turnover 线上实测数量级像换手率而不是成交额（金融行业 26、陶瓷行业 240），单位无从证实，不展示
return { code: String(x.category || x.name), name: String(x.name), pct, mainNetInflow: null, netInflow: sinaNum(x.netamount), amount: null, turnover: null };
});
return { items, source: "sina_moneyflow", flowLabel: "资金净流入（新浪口径）" };
}
async function handleBoards(url, env) {
const kindParam = url.searchParams.get("kind") === "concept" ? "concept" : "industry";
const kind = kindParam === "concept" ? "3" : "2";
const kv = eodKv(env);
const cacheKey = "boards:last:" + kindParam;
const tried = [];
let got = null;
try {
got = await boardsFromEastmoney(kind);
} catch (e) {
(e.tried || [String(e.message || e)]).forEach((t) => tried.push("eastmoney " + t));
}
if (!got) {
try {
got = await boardsFromSina(kind);
} catch (e) {
tried.push("sina " + String(e && e.message ? e.message : e));
}
}
if (got) {
const payload = { ok: true, kind: kindParam, source: got.source, flowLabel: got.flowLabel, asOf: new Date(Date.now()).toISOString(), stale: false, tried, items: got.items };
if (kv) {
try {
await kv.put(cacheKey, JSON.stringify(payload));
} catch (_e) {}
}
return jsonResponse(payload, 200, { "Cache-Control": "public, max-age=20" });
}
const last = kv ? await eodReadJson(kv, cacheKey, null) : null;
if (last && Array.isArray(last.items) && last.items.length) {
return jsonResponse(Object.assign({}, last, { stale: true, tried, note: "实时上游均不可用，回放上一次真实取到的快照（时间见 asOf）" }), 200, { "Cache-Control": "public, max-age=10" });
}
return jsonResponse({ ok: false, kind: kindParam, items: [], tried, error: "upstream_unavailable" }, 502);
}
// ---- /api/market-pulse：当日涨停池 / 炸板池、上一交易日名单 + 批量行情、两融 ----
// 只给原始行，带来源和时间；溢价率、闷杀率、温度都在前端内核算。取不到的字段给 null，不补数。
const PULSE_UT = "7eea3edcaed734bea9cbfc24409ed989";
const PULSE_WALK_BACK = 10;
function bjParts(ms) {
const d = new Date(ms + 8 * 3600 * 1000);
return { date: d.toISOString().slice(0, 10), dow: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
function prevWeekday(dateStr) {
let t = Date.parse(dateStr + "T00:00:00Z") - 86400000;
for (;;) {
const dow = new Date(t).getUTCDay();
if (dow !== 0 && dow !== 6) return new Date(t).toISOString().slice(0, 10);
t -= 86400000;
}
}
function poolHms(v) {
const num = Number(v);
if (!Number.isFinite(num) || num <= 0) return null;
const s = String(Math.round(num)).padStart(6, "0");
return /^\d{6}$/.test(s) ? s.slice(0, 2) + ":" + s.slice(2, 4) + ":" + s.slice(4, 6) : null;
}
async function emLimitPool(kind, dateStr) {
const u = "https://push2ex.eastmoney.com/getTopic" + kind + "Pool?ut=" + PULSE_UT + "&dpt=wz.ztzt&Pageindex=0&Pagesize=200&sort=fbt:asc&date=" + dateStr.replace(/-/g, "");
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://quote.eastmoney.com/ztb/detail", Accept: "application/json,text/plain,*/*" } }, 6000);
if (!r.ok) throw new Error("http_" + r.status);
const j = await r.json();
const pool = j && j.data && Array.isArray(j.data.pool) ? j.data.pool : null;
if (!pool) return null;
const answeredFor = String(j.data.qdate || "");
if (/^\d{8}$/.test(answeredFor) && answeredFor !== dateStr.replace(/-/g, "")) return [];
return pool.filter((x) => x && x.c && x.n).map((x) => ({
code: String(x.c), name: String(x.n),
pct: numOrNull(x.zdp) === null ? null : Math.round(x.zdp * 100) / 100,
price: numOrNull(x.p) === null ? null : x.p / 1000,
firstSealTime: poolHms(x.fbt), lastSealTime: poolHms(x.lbt),
breakCount: numOrNull(x.zbc), streak: numOrNull(x.lbc),
industry: x.hybk ? String(x.hybk) : null, sealAmount: numOrNull(x.fund)
}));
}
const poolPrint = (rows) => rows.map((x) => [x.code, x.price, x.firstSealTime, x.lastSealTime].join("|")).sort().join(",");
function boardBand(code, name) {
const six = String(code || "").replace(/\D/g, "").slice(-6);
if (/^(688|689|300|301|302)/.test(six)) return 0.2;
if (/^(8|4|92)/.test(six)) return 0.3;
if (/ST/i.test(String(name || ""))) return 0.05;
return 0.1;
}
async function sinaLimitScan() {
const zt = [];
const zb = [];
let truncated = false;
for (let page = 1; page <= 2; page++) {
const u = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page=" + page + "&num=80&sort=changepercent&asc=0&node=hs_a";
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://vip.stock.finance.sina.com.cn/mkt/" } }, 6000);
if (!r.ok) throw new Error("sina_http_" + r.status);
const text = (await r.text()).trim();
let rows;
try {
rows = JSON.parse(text);
} catch (_e) {
rows = JSON.parse(text.replace(/([{,])\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":'));
}
if (!Array.isArray(rows)) throw new Error("sina_bad_payload");
if (!rows.length) break;
let lastAtLimit = false;
for (const x of rows) {
const code = String((x && x.code) || "");
const prev = sinaNum(x && x.settlement);
const px = sinaNum(x && x.trade);
const high = sinaNum(x && x.high);
if (!/^\d{6}$/.test(code) || prev === null || px === null || prev <= 0 || px <= 0) continue;
const limitPx = Math.round(prev * (1 + boardBand(code, x.name)) * 100) / 100;
const row = { code, name: String(x.name || code), pct: sinaNum(x.changepercent) === null ? null : Math.round(sinaNum(x.changepercent) * 100) / 100, price: px, firstSealTime: null, lastSealTime: null, breakCount: null, streak: null, industry: null, sealAmount: null };
lastAtLimit = px >= limitPx - 1e-9;
if (lastAtLimit) zt.push(row);
else if (high !== null && high >= limitPx - 1e-9) zb.push(row);
}
if (page === 2 && lastAtLimit) truncated = true;
if (rows.length < 80) break;
}
return { zt, zb, truncated };
}
async function tencentCohortQuotes(codes) {
const syms = Array.from(new Set(codes.map((c) => toMarketCode(c)).filter(Boolean)));
const out = {};
for (let i = 0; i < syms.length; i += 80) {
const r = await fetchWithTimeout("https://qt.gtimg.cn/q=" + syms.slice(i, i + 80).join(","), { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/" } }, 6000);
if (!r.ok) throw new Error("tencent_http_" + r.status);
const text = new TextDecoder("gbk").decode(await r.arrayBuffer());
const re = /v_([a-z]{2})(\d{6})="([^"]*)";/g;
let m;
while ((m = re.exec(text)) !== null) {
const f = m[3].split("~");
const price = Number(f[3]);
const prev = Number(f[4]);
const pct = Number(f[32]);
if (!Number.isFinite(prev) || prev <= 0 || !Number.isFinite(pct) || !/^\d{14}$/.test(f[30] || "")) continue;
out[m[2]] = { price: Number.isFinite(price) && price > 0 ? price : null, prevClose: prev, pct, time: f[30] };
}
}
return out;
}
async function marginBalance() {
const u = "https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_RZRQ_LSHJ&columns=ALL&source=WEB&sortColumns=DIM_DATE&sortTypes=-1&pageNumber=1&pageSize=2";
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://data.eastmoney.com/rzrq/total.html" } }, 6000);
if (!r.ok) throw new Error("http_" + r.status);
const j = await r.json();
const rows = j && j.result && Array.isArray(j.result.data) ? j.result.data : [];
const read = (x) => {
const date = x && typeof x.DIM_DATE === "string" ? x.DIM_DATE.slice(0, 10) : "";
const bal = numOrNull(x && x.RZRQYE);
return isIsoDate(date) && bal !== null && bal >= 3e11 && bal <= 1e13 ? { date, bal } : null;
};
const a = read(rows[0]);
if (!a) return null;
const b = read(rows[1]);
return { date: a.date, balanceYi: Math.round(a.bal / 1e7) / 10, chgYi: b ? Math.round((a.bal - b.bal) / 1e7) / 10 : null, source: "东方财富数据中心 · 交易所两融余额" };
}
function pulseSectors(zt, zb) {
const by = new Map();
const slot = (name) => by.get(name) || (by.set(name, { name, ztCount: 0, zbCount: 0, members: [] }), by.get(name));
zt.forEach((x) => { if (x.industry) { const s = slot(x.industry); s.ztCount += 1; s.members.push(x); } });
zb.forEach((x) => { if (x.industry && by.has(x.industry)) by.get(x.industry).zbCount += 1; });
return Array.from(by.values())
.sort((a, b) => b.ztCount - a.ztCount || (a.name < b.name ? -1 : 1))
.map((s) => ({
name: s.name, ztCount: s.ztCount, zbCount: s.zbCount,
leaders: s.members.slice().sort((a, b) => (b.streak || 0) - (a.streak || 0) || String(a.firstSealTime || "99") .localeCompare(String(b.firstSealTime || "99"))).slice(0, 3).map((x) => ({ code: x.code, name: x.name, streak: x.streak, firstSealTime: x.firstSealTime }))
}));
}
async function handleMarketPulse(env) {
const now = Date.now();
const bj = bjParts(now);
const kv = eodKv(env);
const tried = [];
const weekend = bj.dow === 0 || bj.dow === 6;
let emUp = true;
let session = null;
let sessionNote = "";
if (weekend) sessionNote = "周末休市，没有当日涨停池。";
else {
try {
const [zt, zb] = await Promise.all([emLimitPool("ZT", bj.date), emLimitPool("ZB", bj.date)]);
const empty = !zt || !zt.length;
session = { date: bj.date, source: "eastmoney_zt_pool", degraded: false, note: "", empty, zt: zt || [], zb: zb || [], ztCount: empty ? null : zt.length, zbCount: empty ? null : (zb || []).length };
if (empty) sessionNote = "今天的涨停池还没有数据（未开盘、刚开盘或休市）。";
} catch (e) {
emUp = false;
tried.push("eastmoney pool " + String(e && e.message ? e.message : e));
try {
const s = await sinaLimitScan();
session = { date: bj.date, source: "sina_hs_a", degraded: true, note: "东财涨停池不可用，改用新浪涨幅榜按各板涨跌幅限制推算；没有连板数、行业和封单金额。" + (s.truncated ? "涨停家数超过榜单长度，实际更多。" : ""), empty: false, truncated: s.truncated, zt: s.zt, zb: s.zb, ztCount: s.zt.length, zbCount: s.zb.length };
} catch (e2) {
tried.push("sina hs_a " + String(e2 && e2.message ? e2.message : e2));
sessionNote = "东财涨停池和新浪涨幅榜都取不到。";
}
}
}
let prev = null;
let prevNote = "";
let d = prevWeekday(bj.date);
for (let i = 0; i < PULSE_WALK_BACK && !prev; i++, d = prevWeekday(d)) {
if (emUp) {
try {
const zt = await emLimitPool("ZT", d);
if (zt && zt.length) {
const zb = (await emLimitPool("ZB", d)) || [];
if (session && !session.degraded && !session.empty && poolPrint(session.zt) === poolPrint(zt)) {
session = { date: bj.date, source: "eastmoney_zt_pool", degraded: false, note: "", empty: true, zt: [], zb: [], ztCount: null, zbCount: null };
sessionNote = "今天的涨停池还没出来：东财返回的仍是 " + d + " 的名单（未开盘或休市），没有当作今天的数据。";
}
prev = { date: d, source: "eastmoney_zt_pool", zt: zt.map((x) => ({ code: x.code, name: x.name })), zb: zb.map((x) => ({ code: x.code, name: x.name })) };
}
continue;
} catch (e) {
emUp = false;
tried.push("eastmoney pool " + d + " " + String(e && e.message ? e.message : e));
}
}
const saved = kv ? await eodReadJson(kv, "pulse:cohort:" + d, null) : null;
if (saved && saved.date === d && Array.isArray(saved.zt) && saved.zt.length) prev = { date: d, source: "kv_cohort", zt: saved.zt, zb: Array.isArray(saved.zb) ? saved.zb : [] };
}
if (!prev) prevNote = "上一交易日的涨停 / 炸板名单没有取到" + (emUp ? "。" : "：东财不可用，本站也没有存过。");
else {
prev.quotes = {};
prev.quoteSource = "tencent_l1";
prev.quoteNote = "";
try {
prev.quotes = await tencentCohortQuotes(prev.zt.slice(0, 120).concat(prev.zb.slice(0, 60)).map((x) => x.code));
} catch (e) {
tried.push("tencent quotes " + String(e && e.message ? e.message : e));
prev.quoteNote = "腾讯批量行情没有取到，名单在，今天的涨跌未核验。";
}
}
let margin = null;
try {
margin = await marginBalance();
} catch (e) {
tried.push("margin " + String(e && e.message ? e.message : e));
}
if (kv && session && !session.degraded && !session.empty && bj.minutes >= 15 * 60 + 5) {
const key = "pulse:cohort:" + session.date;
try {
if (!(await kv.get(key))) await kv.put(key, JSON.stringify({ date: session.date, zt: session.zt.map((x) => ({ code: x.code, name: x.name })), zb: session.zb.map((x) => ({ code: x.code, name: x.name })) }));
} catch (_e) {}
}
const failed = !session && !prev && !weekend;
return jsonResponse(
{ ok: !failed, version: VERSION, asOf: new Date(now).toISOString(), today: bj.date, session, sessionNote, prev, prevNote, sectors: session && !session.degraded ? pulseSectors(session.zt, session.zb) : [], margin, tried, ...(failed ? { error: "upstream_unavailable" } : {}) },
failed ? 502 : 200,
{ "Cache-Control": failed ? "no-store" : "public, max-age=15" }
);
}
// 拥挤度原料：板块成交额 / 两市成交额（上证 + 深成）的逐日比例。分位在前端算，接口只给真实序列。
async function emDailyAmounts(secid, lmt) {
const q = "/api/qt/stock/kline/get?secid=" + secid + "&klt=101&fqt=0&lmt=" + lmt + "&end=20500101&fields1=f1,f2,f3&fields2=f51,f57";
let j = null;
let lastErr = null;
for (const host of ["push2his.eastmoney.com", "63.push2his.eastmoney.com"]) {
try {
const r = await fetchWithTimeout("https://" + host + q, { headers: { "User-Agent": BOARD_UA, Referer: "https://quote.eastmoney.com/" } }, 6000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
j = await r.json();
break;
} catch (e) {
lastErr = e;
}
}
if (!j) throw lastErr || new Error("upstream_unavailable");
const kl = j && j.data && Array.isArray(j.data.klines) ? j.data.klines : null;
if (!kl) throw new Error("empty_payload");
const out = new Map();
kl.forEach((line) => {
const parts = String(line).split(",");
const amt = Number(parts[1]);
if (isIsoDate(parts[0]) && Number.isFinite(amt) && amt > 0) out.set(parts[0], amt);
});
return out;
}
// 东方财富在边缘常被拒；这时用「行业 ETF 成交量 / 沪深两市成交量」做代理口径。
// ETF 代码凭记忆写死是不可靠的：每次都核对行情返回的简称里含有期望的关键词，对不上就拒绝出数。
// 表里每只 ETF 都在腾讯日线（fqkline）上核过：行情简称 qt[1] 含有 expect 这个词（2026-12-10）。没核过的不进表。
// 按顺序取第一条命中的：一个板块名同时含两类关键词时（新能源汽车、建筑材料、电力设备、半导体及元件），更具体的那条排在前面。
const CROWD_PROXIES = [
{ keys: ["半导体", "芯片", "集成电路", "电子器件"], sym: "sh512480", expect: "半导体" },
{ keys: ["消费电子", "电子信息", "光学光电子", "元件"], sym: "sz159732", expect: "消费电子" },
{ keys: ["互联网", "传媒", "文化传媒"], sym: "sz159605", expect: "互联" },
{ keys: ["软件", "IT服务"], sym: "sz159852", expect: "软件" },
{ keys: ["计算机", "人工智能"], sym: "sh512720", expect: "计算机" },
{ keys: ["通信", "光模块", "电信"], sym: "sh515880", expect: "通信" },
{ keys: ["机械", "工程机械", "专用设备", "通用设备"], sym: "sz159886", expect: "机械" },
{ keys: ["塑料", "化工", "化学制品", "化纤", "橡胶"], sym: "sz159870", expect: "化工" },
// 「新能源汽车」含「新能源」也含「汽车」：汽车这条排在新能源前面
{ keys: ["汽车", "新能源车", "汽配"], sym: "sh515030", expect: "新能源车" },
{ keys: ["光伏"], sym: "sh515790", expect: "光伏" },
// 申万「电力设备」是电池、光伏、风电、电网设备，不是发电企业：归新能源 ETF，并排在「电力」前面
{ keys: ["电力设备", "新能源", "电池", "风电"], sym: "sh516160", expect: "新能源" },
{ keys: ["电力", "电网", "公用事业"], sym: "sz159611", expect: "电力" },
{ keys: ["有色", "贵金属", "小金属"], sym: "sh512400", expect: "有色" },
{ keys: ["钢铁"], sym: "sh515210", expect: "钢铁" },
// 「建筑材料」含「建筑」：建材这条排在建筑前面
{ keys: ["建材", "建筑材料", "水泥", "装修建材"], sym: "sz159745", expect: "建材" },
{ keys: ["建筑", "基建", "工程建设"], sym: "sh516970", expect: "基建" },
{ keys: ["房地产", "地产"], sym: "sh512200", expect: "房地产" },
{ keys: ["农林牧渔", "养殖", "农业"], sym: "sh516670", expect: "养殖" },
{ keys: ["旅游", "酒店", "航空机场", "商业百货"], sym: "sz159766", expect: "旅游" },
{ keys: ["证券", "券商"], sym: "sh512880", expect: "证券" },
{ keys: ["医药", "制药", "生物制品", "中药"], sym: "sh512010", expect: "医药" },
{ keys: ["白酒", "酿酒", "酒类"], sym: "sh512690", expect: "酒" },
{ keys: ["银行"], sym: "sh512800", expect: "银行" },
{ keys: ["红利"], sym: "sh510880", expect: "红利" },
{ keys: ["军工", "国防", "航天", "航空装备"], sym: "sh512660", expect: "军工" },
{ keys: ["煤炭"], sym: "sh515220", expect: "煤炭" }
];
function crowdProxyFor(name) {
const n = String(name || "");
if (!n) return null;
return CROWD_PROXIES.find((p) => p.keys.some((k) => n.indexOf(k) >= 0)) || null;
}
async function fetchTencentDailyVolumes(sym, lmt) {
// 不带浏览器 UA 和 gu.qq.com 的 Referer，腾讯这条线会间歇性拒绝；cf.cacheTtl 让同一机房里别的 isolate 也吃到边缘缓存
const r = await fetchWithTimeout("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=" + sym + ",day,,," + lmt + ",", { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/", Accept: "application/json,text/plain,*/*" }, cf: { cacheTtl: 180, cacheEverything: true } }, 6000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
const j = await r.json();
const node = j && j.data && j.data[sym];
const rows = (node && (node.day || node.qfqday)) || [];
const vols = new Map();
parseTencentKlineRows(rows).forEach((b) => {
if (isIsoDate(b.d) && Number.isFinite(b.v) && b.v > 0) vols.set(b.d, b.v);
});
if (!vols.size) throw new Error("empty_payload");
const qt = node && node.qt && node.qt[sym];
return { vols, name: Array.isArray(qt) && typeof qt[1] === "string" && qt[1] ? qt[1] : null };
}
/* 腾讯日线的短缓存（isolate 内，3 分钟）。五张拥挤度卡片同时挂载 = 五个并发请求，每个都要沪、深两条指数日线：
 * 不缓存就是同一份数据同时取五遍。
 * 缓存里只放取到的数据，不放 Promise：Workers 里一个请求去 await 另一个请求发起的 I/O 是不可靠的（对方结束或被取消，这边就悬着）。
 * 所以并发时的做法是：先到的请求留一个「正在取」的记号，后到的用自己的定时器等数据落地，最多等 1.5 秒，等不到就自己去取。
 * 失败不进缓存。 */
const TENCENT_VOL_TTL_MS = 180000;
const tencentVolMemo = new Map();
async function tencentDailyVolumes(sym, lmt) {
const key = sym + ":" + lmt;
for (let i = 0; i < 30; i++) {
const m = tencentVolMemo.get(key);
if (m && m.value && Date.now() - m.at < TENCENT_VOL_TTL_MS) return m.value;
if (!m || !m.pendingSince || Date.now() - m.pendingSince > 7000) break;
await new Promise((res) => setTimeout(res, 50));
}
const mine = { pendingSince: Date.now() };
tencentVolMemo.set(key, mine);
try {
const value = await fetchTencentDailyVolumes(sym, lmt);
tencentVolMemo.set(key, { at: Date.now(), value });
return value;
} catch (e) {
if (tencentVolMemo.get(key) === mine) tencentVolMemo.delete(key);
throw e;
}
}
async function crowdingViaEtf(boardName, proxy) {
const [etf, sh, sz] = await Promise.all([tencentDailyVolumes(proxy.sym, 61), tencentDailyVolumes("sh000001", 61), tencentDailyVolumes("sz399001", 61)]);
// 代码是写死的：行情没带简称就无法确认这只 ETF 还是不是想要的那只，一律不出数
if (!etf.name) throw new Error("proxy_name_unverified");
if (etf.name.indexOf(proxy.expect) < 0) throw new Error("proxy_name_mismatch");
const dates = Array.from(etf.vols.keys()).filter((d) => sh.vols.has(d) && sz.vols.has(d)).sort();
if (!dates.length) throw new Error("no_overlapping_dates");
const shares = dates.map((d) => ({ d, share: etf.vols.get(d) / (sh.vols.get(d) + sz.vols.get(d)) }));
const last = shares[shares.length - 1];
return {
ok: true, mode: "etf_proxy", name: boardName, asOf: new Date().toISOString(), lastDate: last.d,
shareToday: last.share, shareHistory: shares.slice(0, -1).slice(-60).map((x) => x.share),
basis: "volume", source: "tencent_fqkline",
proxy: { symbol: proxy.sym, name: etf.name, nameVerified: true },
note: "代理口径：用行业 ETF 的成交量占沪深两市成交量的比例近似板块热度，不是板块全部成份股的成交额占比。"
};
}
/* 个股催化与公告的只读快照：腾讯 news/info/search，type=2 为实时快讯/研报，type=0 为正式公告。
 * 约定：某一类取不到就是 null（未核验），取到了但没有内容才是 []。两类都取不到返回 502，不编任何内容。 */
function extractNewsItems(j) {
// 上游见过两种包法：{data:{data:[...]}} 与 {data:[...]}；这里只认「元素带 title 的数组」，最多往下找三层
const isList = (v) => Array.isArray(v) && v.every((x) => x && typeof x === "object" && typeof x.title === "string");
const walk = (v, depth) => {
if (isList(v)) return v;
if (!v || typeof v !== "object" || depth >= 3 || Array.isArray(v)) return null;
for (const k of ["data", "list", "items", "result"]) {
if (v[k] !== undefined) {
const hit = walk(v[k], depth + 1);
if (hit) return hit;
}
}
return null;
};
const list = walk(j, 0);
if (!list) return null;
return list.slice(0, 20).map((x) => {
let t = x.time !== undefined ? x.time : x.datetime !== undefined ? x.datetime : x.publish_time !== undefined ? x.publish_time : x.pubtime;
if (typeof t === "number" && Number.isFinite(t)) {
const ms = t > 1e12 ? t : t * 1000;
t = new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
}
const title = String(x.title).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
const item = { time: typeof t === "string" ? t.slice(0, 19) : null, title };
if (typeof x.url === "string" && /^https:\/\//.test(x.url)) item.url = x.url.slice(0, 300);
return item;
}).filter((x) => x.title);
}
async function tencentNewsList(sym, type) {
const u = "https://web.ifzq.gtimg.cn/appstock/news/info/search?symbol=" + sym + "&page=1&n=8&type=" + type;
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/", Accept: "application/json,text/plain,*/*" } }, 5000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
let j;
try {
j = JSON.parse(await r.text());
} catch (_e) {
throw new Error("upstream_not_json");
}
const items = extractNewsItems(j);
if (items === null) {
// 正常的「没有内容」：有 code:0 且 data 为空
if (j && (j.code === 0 || j.code === "0")) return [];
throw new Error("unexpected_shape");
}
return items;
}
async function handleCatalyst(request, url) {
if (request.method !== "GET") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
const sym = GuanChaoSymbols.toTencentSymbol(String(url.searchParams.get("code") || "").trim().toLowerCase());
if (!sym || !/^(sh|sz|bj)\d{6}$/.test(sym)) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const [c, n] = await Promise.allSettled([tencentNewsList(sym, 2), tencentNewsList(sym, 0)]);
const okC = c.status === "fulfilled", okN = n.status === "fulfilled";
const body = {
ok: okC || okN, symbol: sym, asOf: new Date().toISOString(), source: "tencent_news_search",
catalysts: okC ? c.value : null,
notices: okN ? n.value : null,
status: { catalysts: okC ? "ok" : "failed", notices: okN ? "ok" : "failed" }
};
if (!body.ok) body.error = String((c.reason && c.reason.message) || c.reason || "upstream_failed");
const resp = jsonResponse(body, body.ok ? 200 : 502);
if (body.ok) resp.headers.set("Cache-Control", "public, max-age=60");
return resp;
}
async function handleBoardCrowding(url) {
const code = String(url.searchParams.get("code") || "").toUpperCase();
const name = String(url.searchParams.get("name") || "").slice(0, 24);
const isBk = /^BK\d{4}$/.test(code);
if (!isBk && !name) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const errText = (err) => String(err && err.message ? err.message : err);
const fail = (err, status, extra) => jsonResponse(Object.assign({ ok: false, code: code || null, name: name || null, shareToday: null, shareHistory: [], error: errText(err) }, extra || {}), status);
let emErr = null;
if (isBk) {
try {
const [board, sh, sz] = await Promise.all([emDailyAmounts("90." + code, 61), emDailyAmounts("1.000001", 61), emDailyAmounts("0.399001", 61)]);
const dates = Array.from(board.keys()).filter((d) => sh.has(d) && sz.has(d)).sort();
if (!dates.length) throw new Error("no_overlapping_dates");
const shares = dates.map((d) => ({ d, share: board.get(d) / (sh.get(d) + sz.get(d)) }));
const last = shares[shares.length - 1];
return jsonResponse({ ok: true, code, mode: "board_amount", basis: "amount", asOf: new Date().toISOString(), lastDate: last.d, shareToday: last.share, shareHistory: shares.slice(0, -1).slice(-60).map((x) => x.share), source: "eastmoney_kline" }, 200, { "Cache-Control": "public, max-age=300" });
} catch (e) {
emErr = e;
}
}
const proxy = crowdProxyFor(name);
// 没有代理就说没有代理。东财 push2his 在边缘恒 520，若把它的错误顶在前面，每个没有代理的板块都会被报成「取数失败」。
// 东财那次失败另放 upstream 一栏，不丢。
if (!proxy) return fail("no_proxy_for_board", 404, emErr ? { upstream: errText(emErr) } : null);
try {
const payload = await crowdingViaEtf(name, proxy);
if (code) payload.code = code;
return jsonResponse(payload, 200, { "Cache-Control": "public, max-age=600" });
} catch (e) {
return fail(e, 502);
}
}
async function handleDeals(url) {
const code = url.searchParams.get("code") || "";
const sym = toMarketCode(code);
if (!sym) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
try {
const dUrl = `https://stock.gtimg.cn/data/index.php?appn=detail&action=data&c=${sym}&p=0`;
const r = await fetch(dUrl, { headers: { "Referer": "https://gu.qq.com/" } });
const buf = await r.arrayBuffer();
const text = new TextDecoder("gbk").decode(buf);
const match = text.match(/,\s*"([^"]+)"\s*\]/);
const raw = match ? match[1] : "";
const ticks = raw ? raw.split("|").map((item) => {
const f = item.split("/");
return f.length >= 6 ? { time: f[1], price: parseFloat(f[2]), hands: parseInt(f[3], 10), side: f[5] } : null;
}).filter((x) => x && !isNaN(x.price) && x.hands > 0) : [];
return jsonResponse({ ok: true, code, count: ticks.length, ticks });
} catch (e) {
return jsonResponse({ ok: false, ticks: [], error: String(e) }, 502);
}
}
async function handleFlashes() {
try {
const fUrl = "https://www.cls.cn/nodeapi/telegraphList?app=CailianpressWeb&os=web&sv=7.7.5&rn=15";
const r = await fetch(fUrl, { headers: { "Referer": "https://www.cls.cn/", "User-Agent": "Mozilla/5.0" } });
if (!r.ok) throw new Error("cls_http_" + r.status);
const j = await r.json();
const list = (j && j.data && Array.isArray(j.data.roll_data)) ? j.data.roll_data : [];
if (!list.length) throw new Error("cls_empty");
const items = list.slice(0, 15).map((x) => {
const dt = x.ctime ? new Date(x.ctime * 1000) : new Date();
const bjt = new Date(dt.getTime() + 8 * 3600000);
return {
id: "cls_" + (x.id || Math.random().toString(36).slice(2)),
date: bjt.toISOString().slice(0, 10),
time: bjt.toISOString().slice(11, 19),
title: x.title || (x.brief ? x.brief.slice(0, 48) : ""),
content: x.brief || x.content || x.title || "",
brief: x.brief || x.content || "",
level: x.level || "C",
url: x.id ? `https://www.cls.cn/detail/${x.id}` : "https://www.cls.cn/telegraph"
};
});
return jsonResponse({ ok: true, source: "财联社电报", items });
} catch (_clsErr) {
try {
const sUrl = "https://zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size=15&zhibo_id=152";
const sr = await fetch(sUrl, {
headers: { "Referer": "https://finance.sina.com.cn/7x24/", "User-Agent": "Mozilla/5.0" },
cf: { cacheTtl: 15, cacheEverything: false }
});
if (!sr.ok) throw new Error("sina_http_" + sr.status);
const sj = await sr.json();
const slist = (sj && sj.result && sj.result.data && sj.result.data.feed && Array.isArray(sj.result.data.feed.list))
? sj.result.data.feed.list
: [];
const items = slist.slice(0, 15).map((x) => {
const rawTxt = String(x.rich_text || "").replace(/<[^>]+>/g, "").trim();
const mTitle = rawTxt.match(/^【([^】]+)】/);
const ct = String(x.create_time || "");
return {
id: "sina_" + (x.id || Math.random().toString(36).slice(2)),
date: ct.slice(0, 10) || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
time: ct.slice(11, 19) || new Date(Date.now() + 8 * 3600000).toISOString().slice(11, 19),
title: mTitle ? mTitle[1] : rawTxt.slice(0, 48),
content: rawTxt,
brief: rawTxt,
level: (x.Important || Number(x.top_value) > 0) ? "A" : "B",
url: x.docurl || "https://finance.sina.com.cn/7x24/"
};
});
return jsonResponse({ ok: true, source: "新浪财经7x24电报", items });
} catch (e2) {
return jsonResponse({ ok: false, items: [], error: String(e2) }, 502);
}
}
}
export default {
async scheduled(event, env, ctx) {
// 先归档当天日线，再结算模拟盘（它只读刚落库的归档）。模拟盘出错不影响日线归档的结果。
const job = runEodPipeline(env, event && event.cron, event && event.scheduledTime).then(async (eod) => {
let paper = null;
try {
paper = await runPaperSimPipeline(env, event && event.scheduledTime);
} catch (e) {
paper = { ok: false, error: String(e && e.message ? e.message : e) };
}
return Object.assign({}, eod, { paper });
});
if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job);
return job;
},
async fetch(request, env, ctx) {
if (request.method === "OPTIONS") {
return new Response(null, { status: 204, headers: CORS_HEADERS });
}
const url = new URL(request.url);
const path = url.pathname;
if (path === "/api/health") {
return jsonResponse({
ok: true,
service: "lanshu-ashare-radar",
app: "guanchao-ashare-radar",
brand: "观潮 · A股波段雷达",
version: VERSION,
refreshDefaultMs: 1000,
defaultPollMs: 1000,
kvBound: Boolean(env && (env.PORTFOLIO_KV || env.LEDGER_KV)),
writeLock: vaultLockOn(env),
vaultLock: vaultLockOn(env),
assetsBound: Boolean(env && env.ASSETS),
symbolResolver: GuanChaoSymbols.VERSION,
podSchema: POD_SWING + "|" + POD_VALUE,
endpoints: ["/api/health", "/api/quotes", "/api/search", "/api/portfolio", "/api/users", "/api/factors", "/api/paper", "/api/market-pulse", "/api/global", "/api/kline", "/api/eod", "/api/eod/status", "/api/boards", "/api/boards/crowding", "/api/catalyst", "/api/deals", "/api/flashes"],
ts: new Date().toISOString()
});
}
if (path === "/api/quotes") return handleQuotesProxy(url);
if (path === "/api/search") return handleSearchProxy(url);
if (path === "/api/portfolio") return handlePortfolioApi(request, url, env, ctx);
if (path === "/api/global") return handleGlobal();
if (path === "/api/kline") return handleKline(url, env);
if (path === "/api/users") return handleUsersApi(request, env);
if (path === "/api/factors") return handleFactorsApi(request, url, env);
if (path === "/api/paper") return handlePaperApi(request, url, env);
if (path === "/api/eod" || path === "/api/eod/status") return handleEod(request, url, env);
if (path === "/api/boards/crowding") return handleBoardCrowding(url);
if (path === "/api/catalyst") return handleCatalyst(request, url);
if (path === "/api/boards") return handleBoards(url, env);
if (path === "/api/market-pulse") return handleMarketPulse(env);
if (path === "/api/deals") return handleDeals(url);
if (path === "/api/flashes") return handleFlashes();
if (path === "/elder" || path === "/elder/") {
return Response.redirect(`${url.origin}/#/elder`, 302);
}
if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
const assetResp = await env.ASSETS.fetch(request);
if (assetResp.status !== 404) return assetResp;
return env.ASSETS.fetch(new Request(new URL("/index.html", url.origin), request));
}
return new Response("LanShu Radar Edge Assets Not Bound", { status: 503 });
}
};
