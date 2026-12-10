"use strict";
/* 观潮 · 全栈唯一的证券身份解析器（GC-01）。
 *
 * 为什么需要它：A 股裸 6 位代码跨市场重名——sh000001 是上证指数（约 3,600 点），
 * sz000001 是平安银行（约 12 元）；sh000300 是沪深 300，sz000300 是深市个股。
 * v4.0.0 前端发裸码、后端按默认分支补 sz，把平安银行日线当成上证画了出来。
 *
 * 约定：
 *   - 指数的身份（状态键、缓存键、请求参数）永远带交易所前缀：sh000001 / sz399001 / sz399006 / sh000300。
 *   - 个股的状态键沿用裸 6 位代码（持仓、KV、自选全是这个口径，个股代码跨市场不重复）。
 *   - 所以"裸 000001"在本系统里只可能指平安银行；指数不存在裸码写法。
 *
 * 本文件 @core 区段会被 scripts/sync_worker.js 原样内联进 worker.js / _worker.js，
 * 保证前后端只有这一份实现。改这里之后必须重新运行该脚本。 */
(function (root, factory) {
  const api = factory();
  root.GuanChaoSymbols = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  /* @core:begin */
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
  /* @core:end */
});
