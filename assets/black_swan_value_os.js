"use strict";
(function (root, factory) {
  const api = factory();
  root.GuanChaoValueOS = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // 观潮 v4.1 · 黑天鹅与价值投资操作系统（GC-16 / GC-17 / GC-19，GC-24 与 5.4 的方向一、方向三）
  //
  // 这个文件只放规则和算术：
  //   1. 双舱隔离：持仓 pod 字段、旧记录迁移、严禁串舱锁、《价值建仓契约卡》
  //   2. 黑天鹅三级定性：四项异常阈值 → Type A / B / C 分流、五问压力测试
  //   3. 金字塔建仓协议：三档预算、触发价、整手股数、同日只执行一档
  //   4. 价值舱退出规则：只认基本面证伪和估值泡沫
  //   5. 极端行情指标熔断降级 + 流动性恢复监测仪
  //   6. 股东本位视图 + 下单前 15 秒契约复核
  //
  // 约定：
  //   - 纯函数。不读页面、不发请求、不取系统时间（需要时间的地方由调用方传入 now）。
  //   - 金额、价格一律是整数“分”；百分比是普通数字（8 表示 8%）。
  //   - 缺数据就是“未知”（null / "--" / UNKNOWN），不当成“否”，也不估算。
  //   - 本文件不内置任何行情、财务、利率数据，阈值全部来自规格书或在常量处写明来源。
  //   - ERP 温度计、自由现金流收益率、杠铃配平、历史压力回放在别的模块里，这里只接收它们的结果。

  const VERSION = "4.1.0";
  const EPS = 1e-9;
  const DASH = "--";

  // ---------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------
  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // 只接受有限数字或数字字符串；空串、布尔、NaN、"--" 一律视为没有数据。
  function toNum(v) {
    if (v === null || v === undefined || typeof v === "boolean") return null;
    if (typeof v === "string" && v.trim() === "") return null;
    if (typeof v !== "number" && typeof v !== "string") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function toPosInt(v) {
    const n = toNum(v);
    if (n === null) return null;
    const r = Math.round(n);
    return r > 0 && Number.isSafeInteger(r) ? r : null;
  }

  function toBool(v) {
    if (v === true) return true;
    if (v === false) return false;
    return null;
  }

  function firstNum() {
    for (let i = 0; i < arguments.length; i++) {
      const n = toNum(arguments[i]);
      if (n !== null) return n;
    }
    return null;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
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

  // 结构化深拷贝：数组和普通对象逐层复制，其他值原样带过去，什么都不丢。
  function cloneData(v, seen) {
    if (v === null || typeof v !== "object") return v;
    const proto = Object.getPrototypeOf(v);
    const plain = Array.isArray(v) || proto === Object.prototype || proto === null;
    if (!plain) return v;
    const memo = seen || new Map();
    if (memo.has(v)) return memo.get(v);
    if (Array.isArray(v)) {
      const arr = [];
      memo.set(v, arr);
      for (let i = 0; i < v.length; i++) arr.push(cloneData(v[i], memo));
      return arr;
    }
    const out = {};
    memo.set(v, out);
    Object.keys(v).forEach(function (k) {
      out[k] = cloneData(v[k], memo);
    });
    return out;
  }

  function fmtNum(n, digits) {
    if (n === null || n === undefined || !Number.isFinite(n)) return DASH;
    return Number(n).toFixed(digits === undefined ? 2 : digits);
  }

  function fmtPct(n, digits) {
    if (n === null || n === undefined || !Number.isFinite(n)) return DASH;
    return fmtNum(n, digits) + "%";
  }

  function fmtSignedPct(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return DASH;
    return (n > 0 ? "+" : "") + n.toFixed(2) + "%";
  }

  // 规则里的阈值按原样显示（2.8、25、6.5），不补零。
  function fmtRule(n) {
    return String(n);
  }

  function centsToYuanText(cents) {
    if (cents === null || cents === undefined || !Number.isFinite(cents)) return DASH;
    const abs = Math.abs(Math.round(cents));
    const rem = abs % 100;
    return (cents < 0 ? "-" : "") + (abs - rem) / 100 + "." + (rem < 10 ? "0" + rem : String(rem));
  }

  // floor(a × b ÷ d)，a、b、d 为非负整数且 b ≤ d。拆成商和余数，避免乘法超出安全整数。
  function mulDivFloor(a, b, d) {
    const r = a % d;
    const q = (a - r) / d;
    return q * b + Math.floor((r * b) / d);
  }

  function normalizeCode(v) {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return /^\d{6}$/.test(s) ? s : null;
  }

  // 去掉空白、标点、符号后剩下的“有内容的字”。
  function meaningfulChars(text) {
    return String(text === null || text === undefined ? "" : text).replace(/[\s\p{P}\p{S}]/gu, "");
  }

  function distinctCharCount(text) {
    return new Set(Array.from(text)).size;
  }

  // 时间只接受：毫秒时间戳、Date 对象、带时区的 ISO 字符串。不带时区的字符串在不同机器上含义不同，拒收。
  const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
  function parseTimeMs(v) {
    let ms = null;
    if (v instanceof Date) ms = v.getTime();
    else if (typeof v === "number") ms = v;
    else if (typeof v === "string" && ISO_WITH_ZONE.test(v.trim())) ms = Date.parse(v.trim());
    if (ms === null || !Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null;
    return ms;
  }

  // ---------------------------------------------------------------------
  // 纯 JS SHA-256（契约内容哈希用，不依赖任何加密库）
  // ---------------------------------------------------------------------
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

  function utf8Bytes(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff) {
        const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
        if (next >= 0xdc00 && next <= 0xdfff) {
          c = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
          i++;
        } else {
          c = 0xfffd;
        }
      } else if (c >= 0xdc00 && c <= 0xdfff) {
        c = 0xfffd;
      }
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c < 0x10000) {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      } else {
        out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function sha256Hex(input) {
    const bytes = utf8Bytes(String(input));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

    const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Array(64);
    for (let off = 0; off < bytes.length; off += 64) {
      for (let t = 0; t < 16; t++) {
        const p = off + t * 4;
        w[t] = (bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3];
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let a = h[0];
      let b = h[1];
      let c = h[2];
      let d = h[3];
      let e = h[4];
      let f = h[5];
      let g = h[6];
      let hh = h[7];
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (hh + S1 + ch + SHA256_K[t] + w[t]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        hh = g;
        g = f;
        f = e;
        e = (d + temp1) | 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) | 0;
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
    return h.map(function (x) {
      return (x >>> 0).toString(16).padStart(8, "0");
    }).join("");
  }

  // =====================================================================
  // 一、双舱（GC-16）
  // =====================================================================
  const POD = deepFreeze({ SWING: "SWING", VALUE_CRISIS: "VALUE_CRISIS" });

  const POD_LABELS = deepFreeze({
    SWING: "战术波段舱",
    VALUE_CRISIS: "战略价值与黑天鹅舱"
  });

  // 波段舱价格止损线：浮亏达到 6.5%，或跌破 0.98×MA20（规格 5.1 对比表）。
  const SWING_STOP_PCT = 6.5;
  const SWING_MA20_STOP_FACTOR = 0.98;

  // 规格 5.1 的双舱对比表，按“维度 → 两个舱的规则”存成数据，界面直接渲染。
  const POD_RULES = deepFreeze({
    dimensions: [
      { key: "profitSource", label: "盈利来源" },
      { key: "idleState", label: "平时资金状态" },
      { key: "universe", label: "准入股票池" },
      { key: "entryTrigger", label: "买入触发机制" },
      { key: "exitRule", label: "止损与退出机制" },
      { key: "firewall", label: "纪律防火墙" }
    ],
    SWING: {
      pod: "SWING",
      label: "战术波段舱",
      mode: "常规默认运行",
      profitSource: "赚 20 日趋势箱体内的供需波动和板块轮动差价。",
      idleState: "只在大盘绿灯或黄灯时动用机动风险预算，做回踩后的右侧低吸。",
      universe: "57 只以上、流动性达标并通过六维排雷的趋势或题材核心股。",
      entryTrigger: "右侧确认：回踩箱体下沿缩量企稳，收阳站回均线。",
      exitRule: "价格止损：浮亏达到 6.5%，或跌破 0.98×MA20，无条件离场。",
      firewall: "严禁串舱：以波段舱名义买入的股票，浮亏触及止损线后禁止改标为价值舱。",
      params: { stopLossPct: SWING_STOP_PCT, ma20StopFactor: SWING_MA20_STOP_FACTOR, trendBoxDays: 20 }
    },
    VALUE_CRISIS: {
      pod: "VALUE_CRISIS",
      label: "战略价值与黑天鹅舱",
      mode: "危机时唤醒",
      profitSource: "赚恐慌期价格低于企业内在价值之后的修复，以及长期高分红的复利。",
      idleState: "平时股票仓位可以是 0%，预备金放在场内货币 ETF 或短债里。",
      universe: "白名单 10~15 只：连续 5 年高 ROE、自由现金流充沛、有息负债低、有牌照或成本壁垒、真实高派息或注销式回购。",
      entryTrigger: "左侧分档：异常暴跌阈值触发，并且自由现金流收益率或股息率相对国债的利差进入历史最便宜的 10% 区间。",
      exitRule: "不设均线和价格止损。股价继续下跌只对应金字塔下一档加仓；自由现金流恶化、市占率流失超过 5%、管理层违背分红承诺或乱投资，任一发生即清仓，不论盈亏。",
      firewall: "买入前必须填写并锁定《价值建仓契约卡》：写明看好的现金流锚点，以及哪三条基本面变坏就认错清仓。",
      params: { whitelistMin: 10, whitelistMax: 15, roeYears: 5, cheapPercentile: 10, marketShareLossPct: 5, minFalsifiers: 3 }
    }
  });

  function canonicalPod(p) {
    if (typeof p !== "string") return null;
    const s = p.trim().toUpperCase();
    return s === POD.SWING || s === POD.VALUE_CRISIS ? s : null;
  }

  function isValidPod(p) {
    return p === POD.SWING || p === POD.VALUE_CRISIS;
  }

  // 旧持仓无损迁移：没有合法 pod 的记录归入 SWING。返回新对象，其余字段原样保留。
  // 归入 SWING 是保守方向：价格止损继续生效。
  function normalizePod(holding) {
    if (!isPlainObject(holding)) return holding;
    const out = cloneData(holding);
    out.pod = canonicalPod(holding.pod) || POD.SWING;
    return out;
  }

  // 批量迁移。条数不变、顺序不变；report 记下每条原来的 pod 值，方便写迁移日志。
  function migrateHoldingsToPods(holdings) {
    const result = { holdings: [], migratedCount: 0, report: [] };
    if (!Array.isArray(holdings)) return result;
    holdings.forEach(function (h, index) {
      if (!isPlainObject(h)) {
        result.holdings.push(h);
        result.report.push({ index: index, code: null, from: null, to: null, changed: false });
        return;
      }
      const out = normalizePod(h);
      const changed = h.pod !== out.pod;
      if (changed) result.migratedCount++;
      result.holdings.push(out);
      result.report.push({
        index: index,
        code: h.code === undefined || h.code === null ? null : String(h.code),
        from: h.pod === undefined ? null : h.pod,
        to: out.pod,
        changed: changed
      });
    });
    return result;
  }

  // =====================================================================
  // 二、《价值建仓契约卡》
  // =====================================================================
  const CONTRACT_SCHEMA = "GC_VALUE_CONTRACT/1";

  const CONTRACT_RULES = deepFreeze({
    minThesisChars: 12,
    minThesisDistinctChars: 6,
    minFalsifiers: 3,
    minFalsifierChars: 6,
    minFalsifierDistinctChars: 4,
    minAmendReasonChars: 6
  });

  // 看起来像价格条件的证伪条目。价值舱不设价格止损，所以给提醒，不直接拒绝
  //（“产品价格被迫下调”这类基本面条件也会带“价格”二字，不能一刀切）。
  const PRICE_STYLE_FALSIFIER = /(股价|收盘价|现价|均线|MA\s?\d+|K\s?线|技术形态|止损价)/i;

  function falsifierLabel(item) {
    if (typeof item === "string") return item.trim();
    if (isPlainObject(item) && typeof item.label === "string") return item.label.trim();
    return "";
  }

  // 校验并整理契约字段。meta 里是版本链信息（版本号、被替代的旧哈希、修订原因），不由用户直接填写。
  function buildContractDraft(input, meta) {
    const inp = isPlainObject(input) ? input : {};
    const errors = [];
    const warnings = [];

    const code = normalizeCode(inp.code);
    if (!code) errors.push("股票代码须为 6 位数字。");

    const name = typeof inp.name === "string" ? inp.name.trim() : "";
    if (!name) errors.push("须填写股票名称。");

    const thesis = typeof inp.anchorThesis === "string" ? inp.anchorThesis.trim() : "";
    const thesisChars = meaningfulChars(thesis);
    if (Array.from(thesisChars).length < CONTRACT_RULES.minThesisChars || distinctCharCount(thesisChars) < CONTRACT_RULES.minThesisDistinctChars) {
      errors.push("现金流锚点须写清楚看好的理由：至少 " + CONTRACT_RULES.minThesisChars + " 个字（不计标点和空格），不能用占位或重复的字凑数。");
    }

    const rawFalsifiers = Array.isArray(inp.falsifiers) ? inp.falsifiers : [];
    const falsifiers = [];
    const seen = [];
    if (rawFalsifiers.length < CONTRACT_RULES.minFalsifiers) {
      errors.push("证伪条件至少 3 条（哪三条基本面变坏就认错清仓），现在只有 " + rawFalsifiers.length + " 条。");
    }
    rawFalsifiers.forEach(function (item, i) {
      const label = falsifierLabel(item);
      const chars = meaningfulChars(label);
      const no = i + 1;
      if (Array.from(chars).length < CONTRACT_RULES.minFalsifierChars || distinctCharCount(chars) < CONTRACT_RULES.minFalsifierDistinctChars) {
        errors.push("证伪条件第 " + no + " 条太笼统：至少 " + CONTRACT_RULES.minFalsifierChars + " 个字，写明具体的基本面事实和数字。");
      } else {
        const key = chars.toLowerCase();
        const dup = seen.indexOf(key);
        if (dup >= 0) errors.push("证伪条件第 " + no + " 条与第 " + (dup + 1) + " 条重复。");
        if (PRICE_STYLE_FALSIFIER.test(label)) {
          warnings.push("证伪条件第 " + no + " 条看起来是价格条件。价值舱不设价格止损，证伪条件应是基本面事实。");
        }
        seen.push(key);
      }
      if (seen.length < no) seen.push("#" + no);
      falsifiers.push({ id: "F" + no, label: label });
    });

    const budgetNum = toNum(inp.budgetCents);
    const budgetCents = budgetNum !== null && Number.isSafeInteger(budgetNum) && budgetNum > 0 ? budgetNum : null;
    if (budgetCents === null) errors.push("计划预算须为正整数，单位是分。");

    let planRef = typeof inp.pyramidPlanRef === "string" ? inp.pyramidPlanRef.trim() : "";
    const planObj = inp.pyramidPlan;
    if (planObj !== undefined && planObj !== null) {
      if (!isPlainObject(planObj) || planObj.ok !== true || typeof planObj.planId !== "string" || !planObj.planId) {
        errors.push("引用的金字塔计划无效，请先用 buildPyramidPlan 生成可用的计划。");
      } else {
        if (code && planObj.code !== code) errors.push("金字塔计划的标的是 " + planObj.code + "，与契约标的 " + code + " 不一致。");
        if (budgetCents !== null && planObj.budgetCents !== budgetCents) {
          errors.push("金字塔计划的预算 " + centsToYuanText(planObj.budgetCents) + " 元与契约预算 " + centsToYuanText(budgetCents) + " 元不一致。");
        }
        if (planRef && planRef !== planObj.planId) errors.push("金字塔计划编号与传入的计划对象不一致。");
        planRef = planObj.planId;
      }
    } else if (!planRef) {
      errors.push("须引用一份金字塔建仓计划（pyramidPlanRef 或 pyramidPlan）。");
    }

    const m = isPlainObject(meta) ? meta : {};
    const version = Number.isSafeInteger(m.version) && m.version >= 1 ? m.version : null;
    if (version === null) errors.push("契约版本号无效。");
    const supersedesHash = m.supersedesHash === null || m.supersedesHash === undefined ? null : m.supersedesHash;
    const amendReason = m.amendReason === null || m.amendReason === undefined ? null : m.amendReason;
    if (version !== null && version === 1 && (supersedesHash !== null || amendReason !== null)) {
      errors.push("第 1 版契约不应带有修订信息。");
    }
    if (version !== null && version > 1) {
      if (typeof supersedesHash !== "string" || !/^[0-9a-f]{64}$/.test(supersedesHash)) errors.push("修订版契约必须引用上一版的哈希。");
      if (typeof amendReason !== "string" || Array.from(meaningfulChars(amendReason)).length < CONTRACT_RULES.minAmendReasonChars) {
        errors.push("须写明修订原因（至少 " + CONTRACT_RULES.minAmendReasonChars + " 个字）。");
      }
    }

    if (errors.length > 0) return { ok: false, errors: errors, warnings: warnings, contract: null };
    const contract = {
      schema: CONTRACT_SCHEMA,
      pod: POD.VALUE_CRISIS,
      code: code,
      name: name,
      anchorThesis: thesis,
      falsifiers: falsifiers,
      budgetCents: budgetCents,
      pyramidPlanRef: planRef,
      version: version,
      supersedesHash: supersedesHash,
      amendReason: typeof amendReason === "string" ? amendReason.trim() : null,
      status: "DRAFT",
      lockedAt: null,
      hash: null
    };
    return { ok: true, errors: [], warnings: warnings, contract: deepFreeze(contract) };
  }

  // 新建契约草稿。必填：代码、名称、现金流锚点、至少 3 条证伪条件、预算（分）、金字塔计划引用。
  function createContract(input) {
    return buildContractDraft(input, { version: 1, supersedesHash: null, amendReason: null });
  }

  function isLockedLike(contract) {
    return isPlainObject(contract) && (contract.status === "LOCKED" || Boolean(contract.lockedAt) || Boolean(contract.hash));
  }

  function contractCanonicalString(c, lockedAt) {
    const falsifiers = Array.isArray(c.falsifiers) ? c.falsifiers : [];
    return JSON.stringify([
      CONTRACT_SCHEMA,
      c.code,
      c.name,
      c.anchorThesis,
      falsifiers.map(function (f) {
        return isPlainObject(f) ? [f.id, f.label] : [null, null];
      }),
      c.budgetCents,
      c.pyramidPlanRef,
      c.version,
      c.supersedesHash === undefined ? null : c.supersedesHash,
      c.amendReason === undefined ? null : c.amendReason,
      lockedAt
    ]);
  }

  // 草稿可以改，改完得到一份新草稿；已锁定的契约一律拒绝。
  function editContract(contract, patch) {
    if (!isPlainObject(contract) || contract.schema !== CONTRACT_SCHEMA) {
      return { ok: false, errors: ["不是有效的契约草稿。"], warnings: [], contract: null };
    }
    if (isLockedLike(contract)) {
      return { ok: false, errors: ["契约已锁定，修改被拒绝。需要调整请走修订流程（amendContract），生成引用旧版哈希的新版本。"], warnings: [], contract: contract };
    }
    const p = isPlainObject(patch) ? patch : {};
    const merged = {
      code: contract.code,
      name: contract.name,
      anchorThesis: contract.anchorThesis,
      falsifiers: contract.falsifiers,
      budgetCents: contract.budgetCents,
      pyramidPlanRef: contract.pyramidPlanRef
    };
    ["code", "name", "anchorThesis", "falsifiers", "budgetCents"].forEach(function (k) {
      if (p[k] !== undefined) merged[k] = p[k];
    });
    if (p.pyramidPlan !== undefined && p.pyramidPlan !== null) {
      merged.pyramidPlan = p.pyramidPlan;
      merged.pyramidPlanRef = "";
    } else if (p.pyramidPlanRef !== undefined) {
      merged.pyramidPlanRef = p.pyramidPlanRef;
    }
    return buildContractDraft(merged, { version: contract.version, supersedesHash: contract.supersedesHash, amendReason: contract.amendReason });
  }

  // 锁定：写入 lockedAt 和内容哈希，返回冻结的新对象。now 由调用方传入。
  function lockContract(contract, now) {
    if (!isPlainObject(contract) || contract.schema !== CONTRACT_SCHEMA) {
      return { ok: false, errors: ["不是有效的契约草稿，请先用 createContract 生成。"], contract: null };
    }
    if (isLockedLike(contract)) {
      return { ok: false, errors: ["契约已锁定，不能再次锁定或修改。需要调整请走修订流程，生成新版本。"], contract: contract };
    }
    const ms = parseTimeMs(now);
    if (ms === null) {
      return { ok: false, errors: ["锁定时必须传入时间 now：毫秒时间戳、Date 对象，或带时区的 ISO 时间字符串。"], contract: null };
    }
    const checked = buildContractDraft(contract, { version: contract.version, supersedesHash: contract.supersedesHash, amendReason: contract.amendReason });
    if (!checked.ok) return { ok: false, errors: checked.errors, contract: null };
    const lockedAt = new Date(ms).toISOString();
    const locked = cloneData(checked.contract);
    locked.status = "LOCKED";
    locked.lockedAt = lockedAt;
    locked.hash = sha256Hex(contractCanonicalString(locked, lockedAt));
    return { ok: true, errors: [], contract: deepFreeze(locked) };
  }

  // 校验一份契约是否“已锁定且内容未被改动”。从存储里读回来的副本也能通过，改过任何一个字都通不过。
  function verifyContract(contract) {
    if (!isPlainObject(contract) || contract.schema !== CONTRACT_SCHEMA) {
      return { ok: false, locked: false, errors: ["缺少有效的《价值建仓契约卡》。"] };
    }
    if (contract.status !== "LOCKED" || typeof contract.lockedAt !== "string" || typeof contract.hash !== "string") {
      return { ok: false, locked: false, errors: ["契约尚未锁定。"] };
    }
    const errors = [];
    const checked = buildContractDraft(contract, { version: contract.version, supersedesHash: contract.supersedesHash, amendReason: contract.amendReason });
    if (!checked.ok) {
      errors.push("契约内容不完整或不合规：" + checked.errors.join(" "));
    }
    const ms = parseTimeMs(contract.lockedAt);
    if (ms === null || new Date(ms).toISOString() !== contract.lockedAt) errors.push("契约的锁定时间无效。");
    if (!/^[0-9a-f]{64}$/.test(contract.hash) || sha256Hex(contractCanonicalString(contract, contract.lockedAt)) !== contract.hash) {
      errors.push("契约内容与锁定时的哈希不一致，视为被改动，不予承认。");
    }
    return { ok: errors.length === 0, locked: errors.length === 0, errors: errors };
  }

  function isContractLocked(contract) {
    return verifyContract(contract).ok;
  }

  // 修订：在已锁定契约的基础上生成“版本 +1、引用旧哈希”的新草稿，新草稿仍须 lockContract 后才生效。
  // 已有证伪条件触发时不允许修订——不能靠改契约来回避清仓。
  function amendContract(contract, changes, options) {
    const v = verifyContract(contract);
    if (!v.ok) return { ok: false, errors: ["只能修订已锁定且校验通过的契约。"].concat(v.errors), warnings: [], contract: null };
    const ch = isPlainObject(changes) ? changes : {};
    const opts = isPlainObject(options) ? options : {};
    const errors = [];
    if (ch.code !== undefined && normalizeCode(ch.code) !== contract.code) {
      errors.push("修订不能更换标的；换标的请新建契约。");
    }
    const reason = typeof ch.amendReason === "string" ? ch.amendReason.trim() : "";
    if (Array.from(meaningfulChars(reason)).length < CONTRACT_RULES.minAmendReasonChars) {
      errors.push("须写明修订原因（至少 " + CONTRACT_RULES.minAmendReasonChars + " 个字）。");
    }
    const triggered = Array.isArray(opts.triggeredFalsifierIds) ? opts.triggeredFalsifierIds.filter(Boolean) : [];
    if (triggered.length > 0) {
      errors.push("已有证伪条件触发（" + triggered.join("、") + "），不能通过修订契约回避清仓。");
    }
    if (errors.length > 0) return { ok: false, errors: errors, warnings: [], contract: null };
    const merged = {
      code: contract.code,
      name: ch.name !== undefined ? ch.name : contract.name,
      anchorThesis: ch.anchorThesis !== undefined ? ch.anchorThesis : contract.anchorThesis,
      falsifiers: ch.falsifiers !== undefined ? ch.falsifiers : contract.falsifiers,
      budgetCents: ch.budgetCents !== undefined ? ch.budgetCents : contract.budgetCents,
      pyramidPlanRef: ch.pyramidPlanRef !== undefined ? ch.pyramidPlanRef : contract.pyramidPlanRef
    };
    if (ch.pyramidPlan !== undefined && ch.pyramidPlan !== null) {
      merged.pyramidPlan = ch.pyramidPlan;
      merged.pyramidPlanRef = "";
    }
    return buildContractDraft(merged, { version: contract.version + 1, supersedesHash: contract.hash, amendReason: reason });
  }

  // whitelist 可以是代码数组，也可以是 {code} 对象数组。没传名单返回 null（未知）。
  function whitelistHas(whitelist, code) {
    if (!Array.isArray(whitelist)) return null;
    return whitelist.some(function (item) {
      const c = isPlainObject(item) ? item.code : item;
      return normalizeCode(c) === code;
    });
  }

  function codeListHas(list, code) {
    return Array.isArray(list) && list.some(function (c) {
      return normalizeCode(c) === code;
    });
  }

  // 检查契约是否锁定且对应这只股票；返回 null 表示通过，否则返回原因。
  function contractProblemFor(contract, code) {
    if (contract === undefined || contract === null) return "价值舱买入或转入前，必须先填写并锁定该股的《价值建仓契约卡》。";
    const v = verifyContract(contract);
    if (!v.ok) return "《价值建仓契约卡》未通过校验：" + v.errors.join(" ");
    if (contract.code !== code) return "契约卡写的是 " + contract.code + "，与本次操作的 " + code + " 不一致。";
    return null;
  }

  // 价值舱买入许可。必须：已锁定的契约、在白名单内、未被 Type C 否决；给了金额就核对预算。
  // fiveQuestion 传入 scoreFiveQuestions 的结果时，未过 4 问不放行（Type B 场景）。
  function canBuyValuePod(input) {
    const inp = isPlainObject(input) ? input : {};
    const reasons = [];
    const warnings = [];
    const checks = [];
    function check(id, pass, text) {
      checks.push({ id: id, pass: pass, text: text });
      if (pass !== true) reasons.push(text);
    }
    const code = normalizeCode(inp.code);
    if (!code) {
      check("CODE", false, "缺少 6 位股票代码，无法判断。");
      return { allowed: false, reasons: reasons, warnings: warnings, checks: checks };
    }
    const contractProblem = contractProblemFor(inp.contract, code);
    check("CONTRACT_LOCKED", contractProblem === null, contractProblem === null ? "该股的《价值建仓契约卡》已锁定且校验通过。" : contractProblem);

    const onList = whitelistHas(inp.whitelist, code);
    if (onList === null) check("ON_WHITELIST", null, "未提供价值白名单，无法确认 " + code + " 是否在名单内。");
    else check("ON_WHITELIST", onList, onList ? code + " 在价值白名单内。" : code + " 不在价值白名单内，价值舱不买。");

    if (codeListHas(inp.vetoCodes, code)) check("NOT_VETOED", false, code + " 已被 Type C 一票否决，任何舱位都不得买入。");

    if (inp.fiveQuestion !== undefined && inp.fiveQuestion !== null) {
      const fq = inp.fiveQuestion;
      const allowed = isPlainObject(fq) && fq.leftHeavyAllowed === true;
      check("FIVE_QUESTIONS", allowed, allowed ? "五问压力测试已通过至少 4 问。" : "五问压力测试通过不足 4 问，禁止左侧重仓。");
    }

    const order = toNum(inp.orderCents);
    const filled = toNum(inp.filledCents);
    if (order !== null && contractProblem === null) {
      const budget = inp.contract.budgetCents;
      if (filled === null || filled < 0 || order <= 0) {
        check("WITHIN_BUDGET", null, "给了本次委托金额但缺少已投入金额，无法核对契约预算 " + centsToYuanText(budget) + " 元。");
      } else if (filled + order > budget) {
        check("WITHIN_BUDGET", false, "已投入 " + centsToYuanText(filled) + " 元加本次 " + centsToYuanText(order) + " 元，超出契约预算 " + centsToYuanText(budget) + " 元。");
      } else {
        check("WITHIN_BUDGET", true, "本次成交后累计 " + centsToYuanText(filled + order) + " 元，在契约预算 " + centsToYuanText(budget) + " 元之内。");
      }
    } else if (order === null) {
      warnings.push("未提供委托金额，本次没有核对契约预算。");
    }

    const allowed = reasons.length === 0;
    return {
      allowed: allowed,
      reasons: allowed ? checks.map(function (c) { return c.text; }) : reasons,
      warnings: warnings,
      checks: checks
    };
  }

  // =====================================================================
  // 三、严禁串舱锁
  // =====================================================================
  function resolveCostCents(inp, holding) {
    let c = toPosInt(inp.costCents);
    if (c !== null) return c;
    c = toPosInt(holding.costCents);
    if (c !== null) return c;
    const pool = toNum(holding.mwaCostPoolCents);
    const shares = toNum(holding.shares);
    if (pool !== null && pool > 0 && shares !== null && shares > 0) return Math.round(pool / shares);
    const yuan = toNum(holding.cost);
    if (yuan !== null && yuan > 0) return Math.round(yuan * 100);
    return null;
  }

  // 调用方可以把止损线收紧，但不能放宽到 6.5% 以外。
  function resolveSwingStopBps(v) {
    const n = toNum(v);
    const maxBps = Math.round(SWING_STOP_PCT * 100);
    if (n === null || n <= 0) return maxBps;
    return Math.min(maxBps, Math.round(n * 100));
  }

  function lossReached(costCents, priceCents, stopBps) {
    return (costCents - priceCents) * 10000 >= costCents * stopBps;
  }

  // 现价、成本、硬止损价 → 是否触及波段止损线。数据不够时返回 null（未知）。
  function evaluateSwingStop(inp, holding) {
    const price = toPosInt(inp.priceCents);
    const hardStop = toPosInt(inp.hardStopCents);
    const cost = resolveCostCents(inp, holding);
    const low = toPosInt(inp.lowSinceEntryCents);
    const stopBps = resolveSwingStopBps(inp.swingStopPct);
    const stopPct = stopBps / 100;
    const details = [];
    if (inp.stopTouchedBefore === true || holding.stopTouched === true) {
      details.push("该持仓此前已记录为触及止损线");
    }
    if (price !== null && cost !== null && lossReached(cost, price, stopBps)) {
      details.push("现价 " + centsToYuanText(price) + " 元，较成本 " + centsToYuanText(cost) + " 元浮亏 " + fmtPct((cost - price) / cost * 100) + "，已达到 " + fmtRule(stopPct) + "% 止损线");
    }
    if (price !== null && hardStop !== null && price <= hardStop) {
      details.push("现价 " + centsToYuanText(price) + " 元不高于硬止损价 " + centsToYuanText(hardStop) + " 元（0.98×MA20）");
    }
    // 买入后的最低价只和固定的成本止损线比；当天的 MA20 止损价不能套到过去的价格上。
    if (low !== null && cost !== null && lossReached(cost, low, stopBps)) {
      details.push("买入后最低价 " + centsToYuanText(low) + " 元，较成本浮亏曾达到 " + fmtRule(stopPct) + "% 止损线");
    }
    let touched;
    if (details.length > 0) touched = true;
    else if (price === null || cost === null || hardStop === null) touched = null;
    else touched = false;
    let lossPct = null;
    if (price !== null && cost !== null) lossPct = price < cost ? round2((cost - price) / cost * 100) : 0;
    return { price: price, hardStop: hardStop, cost: cost, stopPct: stopPct, touched: touched, details: details, lossPct: lossPct };
  }

  const RELABEL_LOCK_PRIORITY = ["STOP_TOUCHED", "UNDER_WATER", "UNKNOWN_DATA", "TYPE_C_VETO", "CONTRACT_NOT_LOCKED", "NOT_ON_WHITELIST", "WHITELIST_UNKNOWN", "ACK_REQUIRED"];

  function relabelResult(base, blockers, reasons, warnings, stop) {
    const groups = blockers.map(function (b) {
      return b === "PRICE_UNKNOWN" || b === "COST_UNKNOWN" || b === "HARD_STOP_UNKNOWN" ? "UNKNOWN_DATA" : b;
    });
    let lock = null;
    for (let i = 0; i < RELABEL_LOCK_PRIORITY.length && lock === null; i++) {
      if (groups.indexOf(RELABEL_LOCK_PRIORITY[i]) >= 0) lock = RELABEL_LOCK_PRIORITY[i];
    }
    if (lock === null && blockers.length > 0) lock = blockers[0];
    return {
      allowed: blockers.length === 0,
      noop: base.noop === true,
      fromPod: base.fromPod,
      toPod: base.toPod,
      lock: lock,
      blockers: blockers,
      lossPct: stop ? stop.lossPct : null,
      stopTouched: stop ? stop.touched : null,
      reasons: reasons,
      warnings: warnings
    };
  }

  // 改标许可。
  //   波段舱 → 价值舱：只要处于浮亏就不放行（触及止损线是硬锁，未到止损线的浮亏同样不放行），
  //     缺现价 / 成本 / 硬止损价按未知处理也不放行；另外必须有该股已锁定的契约卡并在白名单内。
  //     这样一笔亏损的波段单永远不能靠改标逃避止损；确属白名单标的，只能先按波段规则了结，再按契约重新建仓。
  //   价值舱 → 波段舱：必须明确确认（acknowledgePriceStops === true）改标后立即适用价格止损。
  function canRelabelPod(input) {
    const inp = isPlainObject(input) ? input : {};
    const holding = inp.holding;
    if (!isPlainObject(holding) || !normalizeCode(holding.code)) {
      return relabelResult({ fromPod: null, toPod: canonicalPod(inp.toPod) }, ["INVALID_HOLDING"], ["缺少有效的持仓记录，无法判断能否改标。"], [], null);
    }
    const code = normalizeCode(holding.code);
    const fromPod = canonicalPod(holding.pod) || POD.SWING;
    const toPod = canonicalPod(inp.toPod);
    if (!toPod) {
      return relabelResult({ fromPod: fromPod, toPod: null }, ["INVALID_TARGET_POD"], ["目标舱位无效，只能是 SWING（波段舱）或 VALUE_CRISIS（价值舱）。"], [], null);
    }
    if (fromPod === toPod) {
      return relabelResult({ fromPod: fromPod, toPod: toPod, noop: true }, ["SAME_POD"], ["该持仓已在" + POD_LABELS[fromPod] + "，无需改标。"], [], null);
    }
    const base = { fromPod: fromPod, toPod: toPod };
    const stop = evaluateSwingStop(inp, holding);
    const blockers = [];
    const reasons = [];
    const warnings = [];

    if (fromPod === POD.VALUE_CRISIS) {
      const stopLine = "浮亏达到 " + fmtRule(SWING_STOP_PCT) + "% 或跌破 0.98×MA20 即离场";
      if (inp.acknowledgePriceStops !== true) {
        blockers.push("ACK_REQUIRED");
        reasons.push("价值舱改标为波段舱后立即适用价格止损：" + stopLine + "。需要先明确确认接受这条规则。");
        return relabelResult(base, blockers, reasons, warnings, stop);
      }
      reasons.push("已确认：改标后适用波段舱价格止损（" + stopLine + "）。");
      reasons.push("原《价值建仓契约卡》不再适用于这笔持仓。");
      if (stop.touched === true) {
        warnings.push("按波段规则，这笔持仓现在就已触及止损线（" + stop.details.join("；") + "），改标后须立即执行止损。");
      } else if (stop.touched === null) {
        warnings.push("未提供现价、成本或硬止损价，改标后请立即核对止损线。");
      }
      return relabelResult(base, blockers, reasons, warnings, stop);
    }

    // 波段舱 → 价值舱
    if (stop.touched === true) {
      blockers.push("STOP_TOUCHED");
      reasons.push("波段舱持仓已触及止损线（" + stop.details.join("；") + "）。禁止改标为价值舱，请按波段规则止损。");
    }
    if (stop.price === null) {
      blockers.push("PRICE_UNKNOWN");
      reasons.push("缺少现价，无法确认浮亏是否触及止损线，暂不允许改标。");
    }
    if (stop.cost === null) {
      blockers.push("COST_UNKNOWN");
      reasons.push("缺少持仓成本，无法计算浮亏，暂不允许改标。");
    }
    if (stop.hardStop === null) {
      blockers.push("HARD_STOP_UNKNOWN");
      reasons.push("缺少波段硬止损价（0.98×MA20），无法确认是否已破位，暂不允许改标。");
    }
    if (stop.touched !== true && stop.price !== null && stop.cost !== null && stop.price < stop.cost) {
      blockers.push("UNDER_WATER");
      reasons.push("现价 " + centsToYuanText(stop.price) + " 元低于成本 " + centsToYuanText(stop.cost) + " 元，浮亏 " + fmtPct(stop.lossPct) + "。亏损中的波段单不能改标为价值舱；确属白名单标的，请先按波段规则了结，再按价值舱契约重新建仓。");
    }
    if (codeListHas(inp.vetoCodes, code)) {
      blockers.push("TYPE_C_VETO");
      reasons.push(code + " 已被 Type C 一票否决，任何舱位都不得买入或转入。");
    }
    const contractProblem = contractProblemFor(inp.contract, code);
    if (contractProblem !== null) {
      blockers.push("CONTRACT_NOT_LOCKED");
      reasons.push(contractProblem);
    }
    const onList = whitelistHas(inp.whitelist, code);
    if (onList === null) {
      blockers.push("WHITELIST_UNKNOWN");
      reasons.push("未提供价值白名单，无法确认 " + code + " 是否在名单内，暂不允许改标。");
    } else if (!onList) {
      blockers.push("NOT_ON_WHITELIST");
      reasons.push(code + " 不在价值白名单内，不能进入价值舱。");
    }
    if (blockers.length === 0) {
      reasons.push("现价不低于成本，且未触及波段止损线。");
      reasons.push("该股已有锁定的《价值建仓契约卡》，并在价值白名单内。");
      reasons.push("改标后不再适用价格止损，只按契约里的基本面证伪条件退出。");
    }
    return relabelResult(base, blockers, reasons, warnings, stop);
  }

  // =====================================================================
  // 四、异常暴跌四项阈值（规格 5.2 开头）
  // =====================================================================
  const CRISIS_THRESHOLDS = deepFreeze({
    indexDropPct: 2.8,
    vixJumpPct: 25,
    limitDownCount: 120,
    watchStockDropPct: 7
  });

  function stockTag(s) {
    return s.name && s.name !== s.code ? s.name + "(" + s.code + ")" : s.code;
  }

  // 四项里任何一项达到阈值就触发定性研判。缺哪项数据，哪项就是 UNKNOWN，并在 unknown 里列出。
  // triggered：true = 至少一项触发；false = 四项都查了且都没触发；null = 没有触发但有查不了的项。
  function detectCrisisTriggers(input) {
    const inp = isPlainObject(input) ? input : {};
    const T = CRISIS_THRESHOLDS;
    const checks = [];
    function add(id, label, status, value, threshold, text) {
      checks.push({ id: id, label: label, status: status, value: value, threshold: threshold, text: text });
    }

    const indexRet = toNum(inp.indexRetPct);
    if (indexRet === null) {
      add("INDEX_DROP", "指数单日跌幅", "UNKNOWN", null, T.indexDropPct, "缺少指数单日涨跌幅，这一项无法判断。");
    } else if (indexRet <= -T.indexDropPct + EPS) {
      add("INDEX_DROP", "指数单日跌幅", "FIRED", indexRet, T.indexDropPct, "指数单日跌 " + fmtPct(-indexRet) + "，达到 " + fmtRule(T.indexDropPct) + "% 阈值。");
    } else {
      add("INDEX_DROP", "指数单日跌幅", "CLEAR", indexRet, T.indexDropPct, "指数单日涨跌幅 " + fmtSignedPct(indexRet) + "，未达到跌 " + fmtRule(T.indexDropPct) + "% 的阈值。");
    }

    const vixChg = toNum(inp.vixChgPct);
    if (vixChg === null) {
      add("VIX_JUMP", "VIX 单日涨幅", "UNKNOWN", null, T.vixJumpPct, "缺少 VIX 单日涨跌幅，这一项无法判断。");
    } else if (vixChg >= T.vixJumpPct - EPS) {
      add("VIX_JUMP", "VIX 单日涨幅", "FIRED", vixChg, T.vixJumpPct, "VIX 单日涨 " + fmtPct(vixChg) + "，达到 " + fmtRule(T.vixJumpPct) + "% 阈值。");
    } else {
      add("VIX_JUMP", "VIX 单日涨幅", "CLEAR", vixChg, T.vixJumpPct, "VIX 单日变动 " + fmtSignedPct(vixChg) + "，未达到涨 " + fmtRule(T.vixJumpPct) + "% 的阈值。");
    }

    const rawLimitDown = toNum(inp.limitDownCount);
    const limitDown = rawLimitDown !== null && rawLimitDown >= 0 ? rawLimitDown : null;
    if (limitDown === null) {
      add("LIMIT_DOWN_COUNT", "全市场跌停家数", "UNKNOWN", null, T.limitDownCount, "缺少全市场跌停家数，这一项无法判断。");
    } else if (limitDown > T.limitDownCount) {
      add("LIMIT_DOWN_COUNT", "全市场跌停家数", "FIRED", limitDown, T.limitDownCount, "全市场跌停 " + limitDown + " 家，超过 " + T.limitDownCount + " 家。");
    } else {
      add("LIMIT_DOWN_COUNT", "全市场跌停家数", "CLEAR", limitDown, T.limitDownCount, "全市场跌停 " + limitDown + " 家，未超过 " + T.limitDownCount + " 家。");
    }

    const watchHits = [];
    const watchUnknown = [];
    const watchLabel = "关注股单日跌幅";
    if (!Array.isArray(inp.watchStocks)) {
      add("WATCH_STOCK_DROP", watchLabel, "UNKNOWN", null, T.watchStockDropPct, "未提供关注股列表，这一项无法判断。");
    } else {
      inp.watchStocks.forEach(function (s) {
        const code = isPlainObject(s) && s.code !== undefined && s.code !== null ? String(s.code) : DASH;
        const name = isPlainObject(s) && typeof s.name === "string" && s.name ? s.name : code;
        const ret = isPlainObject(s) ? toNum(s.retPct) : null;
        if (ret === null) watchUnknown.push(code);
        else if (ret <= -T.watchStockDropPct + EPS) watchHits.push({ code: code, name: name, retPct: ret });
      });
      if (watchHits.length > 0) {
        const parts = watchHits.map(function (h) {
          return stockTag(h) + " 跌 " + fmtPct(-h.retPct);
        });
        add("WATCH_STOCK_DROP", watchLabel, "FIRED", watchHits.length, T.watchStockDropPct, "关注股单日跌幅达到 " + fmtRule(T.watchStockDropPct) + "% 阈值：" + parts.join("；") + "。");
      } else if (watchUnknown.length > 0) {
        add("WATCH_STOCK_DROP", watchLabel, "UNKNOWN", null, T.watchStockDropPct, "关注股 " + watchUnknown.join("、") + " 缺少当日涨跌幅，这一项无法判断。");
      } else if (inp.watchStocks.length === 0) {
        add("WATCH_STOCK_DROP", watchLabel, "CLEAR", 0, T.watchStockDropPct, "关注列表为空，没有需要检查的股票。");
      } else {
        add("WATCH_STOCK_DROP", watchLabel, "CLEAR", 0, T.watchStockDropPct, "关注股 " + inp.watchStocks.length + " 只，单日跌幅均未达到 " + fmtRule(T.watchStockDropPct) + "%。");
      }
    }

    const fired = checks.filter(function (c) { return c.status === "FIRED"; });
    const unknown = checks.filter(function (c) { return c.status === "UNKNOWN"; }).map(function (c) { return c.id; });
    const firedIds = fired.map(function (c) { return c.id; });
    let status;
    if (fired.length > 0) status = "TRIGGERED";
    else if (unknown.length === checks.length) status = "UNKNOWN";
    else if (unknown.length > 0) status = "INCOMPLETE";
    else status = "CLEAR";

    let summary;
    if (status === "TRIGGERED") summary = "触发 " + fired.length + " 项异常阈值，进入定性研判。" + (unknown.length > 0 ? "另有 " + unknown.length + " 项缺数据未检查。" : "");
    else if (status === "CLEAR") summary = "四项异常阈值均未触发。";
    else if (status === "UNKNOWN") summary = "四项数据都没有提供，无法判断是否触发。";
    else summary = "已检查的项目未触发，但有 " + unknown.length + " 项缺数据，不能认定为未触发。";

    return {
      triggered: fired.length > 0 ? true : (unknown.length > 0 ? null : false),
      status: status,
      marketWide: firedIds.some(function (id) { return id !== "WATCH_STOCK_DROP"; }),
      firedIds: firedIds,
      fired: fired,
      unknown: unknown,
      checks: checks,
      watchHits: watchHits,
      watchUnknown: watchUnknown,
      summary: summary,
      // 这几项读数原样带给三级定性使用；vix 和 breadthDownPct 不是触发条件。
      context: {
        indexRetPct: indexRet,
        vix: toNum(inp.vix),
        vixChgPct: vixChg,
        limitDownCount: limitDown,
        breadthDownPct: toNum(inp.breadthDownPct)
      }
    };
  }

  // =====================================================================
  // 五、五问压力测试（Type B）
  // =====================================================================
  const FIVE_QUESTION_RULES = deepFreeze({
    passThreshold: 4,
    total: 5,
    profitCutPct: 25,
    peCeilingMin: 12,
    peCeilingMax: 15,
    // 规格写“低于 12~15 倍”。默认取下沿 12 倍（保守口径），调用方可在 12~15 之间调整。
    defaultPeCeiling: 12,
    dividendBondMultiple: 2.5,
    runwayMonths: 24,
    horizonYears: "3~5"
  });

  // 每一问都改写成“回答是 = 通过”，避免规格原文第 2 问“是否受损”与其他几问方向相反。
  const FIVE_QUESTIONS = deepFreeze([
    { id: "Q1", kind: "JUDGMENT", text: "3~5 年后，客户是否仍然离不开这个产品？", passMeans: "通过 = 仍然离不开。" },
    { id: "Q2", kind: "JUDGMENT", text: "提价权和成本优势是否没有受损？", passMeans: "通过 = 没有受损。" },
    { id: "Q3", kind: "JUDGMENT", text: "账上净现金能否在零融资的情况下撑过 24 个月？", passMeans: "通过 = 能撑过 24 个月。" },
    { id: "Q4", kind: "NUMERIC", text: "把利润保守砍掉 25% 后，市盈率是否仍低于 12~15 倍，且股息率仍高于 10 年期国债收益率的 2.5 倍？", passMeans: "通过 = 两项同时成立。由输入的市盈率、股息率、国债收益率算出，不接受手填结论。" },
    { id: "Q5", kind: "JUDGMENT", text: "管理层是否在用真金白银回购并注销股份？", passMeans: "通过 = 有实际的回购注销。" }
  ]);

  // 第 4 问的算术。利润砍 25% → 市盈率 ÷ 0.75；分红按同比例下调 → 股息率 × 0.75。
  function evaluateQuestionFour(src, options) {
    const R = FIVE_QUESTION_RULES;
    const s = isPlainObject(src) ? src : {};
    const opts = isPlainObject(options) ? options : {};
    let peCeiling = toNum(opts.peCeiling);
    if (peCeiling === null) peCeiling = R.defaultPeCeiling;
    peCeiling = Math.min(R.peCeilingMax, Math.max(R.peCeilingMin, peCeiling));
    const keep = 100 - R.profitCutPct;

    const pe = toNum(s.pe);
    const rawYield = toNum(s.dividendYieldPct);
    const dividendYield = rawYield !== null && rawYield >= 0 ? rawYield : null;
    const rawBond = toNum(s.bond10yPct);
    const bond = rawBond !== null && rawBond > 0 ? rawBond : null;
    const missing = [];
    if (pe === null) missing.push("pe");
    if (dividendYield === null) missing.push("dividendYieldPct");
    if (bond === null) missing.push("bond10yPct");

    let peStatus = "UNKNOWN";
    let stressedPe = null;
    let peBand = null;
    if (pe !== null) {
      if (pe <= 0) {
        peStatus = "FAIL";
      } else {
        const exact = pe * 100 / keep;
        stressedPe = round2(exact);
        if (exact < R.peCeilingMin - EPS) peBand = "BELOW_12";
        else if (exact < R.peCeilingMax - EPS) peBand = "GREY_12_15";
        else peBand = "AT_OR_ABOVE_15";
        peStatus = exact < peCeiling - EPS ? "PASS" : "FAIL";
      }
    }

    let dividendStatus = "UNKNOWN";
    let stressedYield = null;
    let requiredYield = null;
    if (dividendYield !== null) stressedYield = round2(dividendYield * keep / 100);
    if (bond !== null) requiredYield = round2(bond * R.dividendBondMultiple);
    if (dividendYield !== null && bond !== null) {
      dividendStatus = dividendYield * keep / 100 - bond * R.dividendBondMultiple > EPS ? "PASS" : "FAIL";
    }

    let status;
    if (peStatus === "FAIL" || dividendStatus === "FAIL") status = "FAIL";
    else if (peStatus === "PASS" && dividendStatus === "PASS") status = "PASS";
    else status = "UNKNOWN";

    const peText = pe === null
      ? "市盈率缺数据"
      : (pe <= 0 ? "市盈率为负或为零（亏损），不通过" : "利润砍 " + R.profitCutPct + "% 后市盈率 " + fmtNum(stressedPe) + " 倍（须低于 " + fmtRule(peCeiling) + " 倍）");
    const dividendText = dividendYield === null || bond === null
      ? "股息率或国债收益率缺数据"
      : "同口径股息率 " + fmtPct(stressedYield) + "（须高于 " + fmtPct(requiredYield) + "，即国债 " + fmtPct(bond) + " 的 " + fmtRule(R.dividendBondMultiple) + " 倍）";

    return {
      status: status,
      profitCutPct: R.profitCutPct,
      pe: pe,
      stressedPe: stressedPe,
      peCeiling: peCeiling,
      peBand: peBand,
      peStatus: peStatus,
      dividendYieldPct: dividendYield,
      stressedDividendYieldPct: stressedYield,
      bond10yPct: bond,
      requiredDividendYieldPct: requiredYield,
      dividendStatus: dividendStatus,
      missing: missing,
      text: peText + "；" + dividendText + "。"
    };
  }

  // answers：{ Q1, Q2, Q3, Q5 } 只认布尔值（true = 通过，false = 不通过，其余 = 未知）；
  //          Q4 传 { pe, dividendYieldPct, bond10yPct }，这三个数也可以直接放在 answers 顶层。
  // 通过不足 4 问（未知不算通过）→ 禁止左侧重仓。
  function scoreFiveQuestions(answers, options) {
    const ans = isPlainObject(answers) ? answers : {};
    const R = FIVE_QUESTION_RULES;
    const q4Src = isPlainObject(ans.Q4) ? ans.Q4 : { pe: ans.pe, dividendYieldPct: ans.dividendYieldPct, bond10yPct: ans.bond10yPct };
    const q4 = evaluateQuestionFour(q4Src, options);
    let passed = 0;
    let failed = 0;
    let unknown = 0;
    const items = FIVE_QUESTIONS.map(function (q) {
      let status;
      let detail;
      if (q.id === "Q4") {
        status = q4.status;
        detail = q4.text;
      } else {
        const b = toBool(ans[q.id]);
        status = b === true ? "PASS" : (b === false ? "FAIL" : "UNKNOWN");
        detail = b === null ? "未作答。" : (b ? "已确认通过。" : "已确认不通过。");
      }
      if (status === "PASS") passed++;
      else if (status === "FAIL") failed++;
      else unknown++;
      return { id: q.id, kind: q.kind, text: q.text, status: status, detail: detail };
    });
    let verdict;
    if (passed >= R.passThreshold) verdict = "PASS";
    else if (failed > R.total - R.passThreshold) verdict = "FAIL";
    else verdict = "INCOMPLETE";
    const allowed = passed >= R.passThreshold;
    const text = "五问通过 " + passed + "/" + R.total +
      (unknown > 0 ? "，" + unknown + " 问未知" : "") +
      (allowed ? "，达到 " + R.passThreshold + " 问。" : "，不足 " + R.passThreshold + " 问：禁止左侧重仓。");
    return {
      passThreshold: R.passThreshold,
      total: R.total,
      passed: passed,
      failed: failed,
      unknown: unknown,
      verdict: verdict,
      leftHeavyAllowed: allowed,
      items: items,
      q4: q4,
      text: text
    };
  }

  // =====================================================================
  // 六、黑天鹅三级定性（GC-17）
  // =====================================================================
  const TYPE_A_THRESHOLDS = deepFreeze({
    // 规格只写“宽基指数 1~5 日急跌”，没有给多日幅度。这里沿用单日触发阈值 2.8% 作为 1~5 日累计跌幅的下限。
    indexDropPct: 2.8,
    maxWindowDays: 5,
    breadthDownPct: 80,
    vix: 32
  });

  const TYPE_B_SCENARIOS = deepFreeze([
    { id: "TARIFF", label: "突发外部关税清单" },
    { id: "POLICY", label: "行业短期政策调整" },
    { id: "INPUT_COST", label: "原材料价格异常跳升" },
    { id: "PUBLIC_OPINION", label: "单季舆论风波" },
    { id: "OTHER", label: "其他行业或单一事件" }
  ]);

  const TYPE_C_FLAGS = deepFreeze([
    { id: "csrcInvestigation", label: "证监会立案调查" },
    { id: "nonStandardAudit", label: "会计师事务所出具非标审计意见" },
    { id: "highCashHighDebt", label: "存贷双高（账上有大额现金却借高息负债且不分红）" },
    { id: "pledgeLiquidation", label: "大股东高比例质押被平仓" },
    { id: "fundMisappropriation", label: "大股东或关联方违规占用资金" }
  ]);

  // 规格 5.2 要求向用户明示的原话。
  const TYPE_C_WARNING = "基本面腐烂引发的暴跌不是黑天鹅黄金坑，而是归零无底洞。";

  const TRIAGE_TITLES = deepFreeze({
    A: "Type A · 全局流动性挤兑 / 外部宏观冲击",
    B: "Type B · 行业或单一事件冲击",
    C: "Type C · 个体信用崩塌",
    NONE: "未定性"
  });

  function evaluateTypeA(facts, ctx) {
    const T = TYPE_A_THRESHOLDS;
    const checks = [];
    function add(id, label, status, value, text) {
      checks.push({ id: id, label: label, status: status, value: value, text: text });
    }

    // A1 宽基指数 1~5 日急跌：单日跌幅或 1~5 日累计跌幅，任一达到 2.8% 即成立。
    const oneDay = firstNum(facts.indexRetPct, ctx.indexRetPct);
    const winRet = toNum(facts.indexWindowRetPct);
    const winDays = toNum(facts.indexWindowDays);
    const winGiven = winRet !== null && winDays !== null;
    const winDaysOk = winGiven && Number.isInteger(winDays) && winDays >= 1 && winDays <= T.maxWindowDays;
    const oneDayPass = oneDay !== null && oneDay <= -T.indexDropPct + EPS;
    const winPass = winDaysOk && winRet <= -T.indexDropPct + EPS;
    if (oneDayPass) {
      add("A_INDEX_DROP", "宽基指数 1~5 日急跌", "PASS", oneDay, "宽基指数单日跌 " + fmtPct(-oneDay) + "，达到 " + fmtRule(T.indexDropPct) + "%。");
    } else if (winPass) {
      add("A_INDEX_DROP", "宽基指数 1~5 日急跌", "PASS", winRet, "宽基指数 " + winDays + " 个交易日累计跌 " + fmtPct(-winRet) + "，达到 " + fmtRule(T.indexDropPct) + "%。");
    } else if (oneDay === null && !winGiven) {
      add("A_INDEX_DROP", "宽基指数 1~5 日急跌", "UNKNOWN", null, "缺少宽基指数的单日或 1~5 日涨跌幅。");
    } else if (winGiven && !winDaysOk) {
      add("A_INDEX_DROP", "宽基指数 1~5 日急跌", "FAIL", winRet, "给出的区间是 " + winDays + " 个交易日，不在 1~5 个交易日之内，不算急跌。");
    } else {
      add("A_INDEX_DROP", "宽基指数 1~5 日急跌", "FAIL", oneDay !== null ? oneDay : winRet, "宽基指数跌幅未达到 " + fmtRule(T.indexDropPct) + "%。");
    }

    // A2 全市场超过 80% 个股下跌
    const breadth = firstNum(facts.breadthDownPct, ctx.breadthDownPct);
    if (breadth === null) add("A_BREADTH", "超过 80% 个股下跌", "UNKNOWN", null, "缺少全市场下跌家数占比。");
    else if (breadth - T.breadthDownPct > EPS) add("A_BREADTH", "超过 80% 个股下跌", "PASS", breadth, "全市场 " + fmtPct(breadth) + " 的个股下跌，超过 " + T.breadthDownPct + "%。");
    else add("A_BREADTH", "超过 80% 个股下跌", "FAIL", breadth, "全市场 " + fmtPct(breadth) + " 的个股下跌，未超过 " + T.breadthDownPct + "%，不是无差别普跌。");

    // A3 VIX > 32，或科创期权隐含波动率飙升
    const vix = firstNum(facts.vix, ctx.vix);
    const ivSpike = toBool(facts.starIvSpike);
    if (vix !== null && vix - T.vix > EPS) add("A_FEAR_GAUGE", "VIX 高于 32 或科创期权隐波飙升", "PASS", vix, "VIX " + fmtNum(vix) + "，高于 " + T.vix + "。");
    else if (ivSpike === true) add("A_FEAR_GAUGE", "VIX 高于 32 或科创期权隐波飙升", "PASS", vix, "科创期权隐含波动率飙升。");
    else if (vix === null) add("A_FEAR_GAUGE", "VIX 高于 32 或科创期权隐波飙升", "UNKNOWN", null, "缺少 VIX 读数，也没有确认科创期权隐波飙升。");
    else add("A_FEAR_GAUGE", "VIX 高于 32 或科创期权隐波飙升", "FAIL", vix, "VIX " + fmtNum(vix) + "，未高于 " + T.vix + "，也没有确认科创期权隐波飙升。");

    // A4 雪球 / 两融强平盘
    const forced = toBool(facts.forcedLiquidation);
    if (forced === null) add("A_FORCED_LIQUIDATION", "出现雪球或两融强平盘", "UNKNOWN", null, "尚未确认是否出现雪球敲入或两融强平盘。");
    else if (forced) add("A_FORCED_LIQUIDATION", "出现雪球或两融强平盘", "PASS", true, "已确认出现雪球敲入或两融强平盘。");
    else add("A_FORCED_LIQUIDATION", "出现雪球或两融强平盘", "FAIL", false, "没有出现雪球敲入或两融强平盘。");

    // A5 白名单企业的需求、特许经营权、自由现金流没有被这次事件永久损害
    const impaired = toBool(facts.whitelistPermanentlyImpaired);
    if (impaired === null) add("A_WHITELIST_INTACT", "白名单企业未受永久损害", "UNKNOWN", null, "尚未判断这次事件是否永久损害白名单企业的需求、特许经营权或自由现金流。");
    else if (!impaired) add("A_WHITELIST_INTACT", "白名单企业未受永久损害", "PASS", true, "已确认白名单企业的需求、特许经营权和自由现金流没有受到永久损害。");
    else add("A_WHITELIST_INTACT", "白名单企业未受永久损害", "FAIL", false, "这次事件会永久损害白名单企业的业务，不属于流动性错杀。");

    const failed = checks.filter(function (c) { return c.status === "FAIL"; }).map(function (c) { return c.id; });
    const unknown = checks.filter(function (c) { return c.status === "UNKNOWN"; }).map(function (c) { return c.id; });
    return {
      verdict: failed.length > 0 ? "FAIL" : (unknown.length > 0 ? "UNKNOWN" : "PASS"),
      checks: checks,
      failed: failed,
      unknown: unknown
    };
  }

  function evaluateTypeC(facts) {
    const nested = isPlainObject(facts.typeC) ? facts.typeC : {};
    const flagged = [];
    const cleared = [];
    const unknown = [];
    TYPE_C_FLAGS.forEach(function (f) {
      const a = toBool(nested[f.id]);
      const b = toBool(facts[f.id]);
      if (a === true || b === true) flagged.push({ id: f.id, label: f.label });
      else if (a === false || b === false) cleared.push(f.id);
      else unknown.push(f.id);
    });
    return { hit: flagged.length > 0, flagged: flagged, cleared: cleared, unknown: unknown, complete: unknown.length === 0 };
  }

  function typeCLabelsOf(ids) {
    return TYPE_C_FLAGS.filter(function (f) { return ids.indexOf(f.id) >= 0; }).map(function (f) { return f.label; });
  }

  // 三级定性。facts 里的每一项都可以不给，不给就是未知。
  //   Type C 最优先：五项个体信用问题任一为真，不管其他条件如何，结果都是 C，全舱永久否决。
  //   Type A：五项特征全部成立才算（任何一项未知都不算，只标记为“待确认”，并预防性冻结波段追涨）。
  //   Type B：标注为行业 / 单一事件，或只有个股触发而大盘没有触发 → 走五问。
  //   四项阈值都查过且都没触发时，不会判为 Type A。
  function triageCrisis(input) {
    const inp = isPlainObject(input) ? input : {};
    const facts = isPlainObject(inp.facts) ? inp.facts : {};
    let trig = null;
    if (isPlainObject(inp.triggers)) {
      trig = Array.isArray(inp.triggers.checks) ? inp.triggers : detectCrisisTriggers(inp.triggers);
    }
    const ctx = trig && isPlainObject(trig.context) ? trig.context : {};
    let triggerState = "UNKNOWN";
    if (trig && trig.status === "TRIGGERED") triggerState = "TRIGGERED";
    else if (trig && trig.status === "CLEAR") triggerState = "CLEAR";
    const firedIds = trig && Array.isArray(trig.firedIds) ? trig.firedIds : [];
    const marketWideFired = firedIds.some(function (id) { return id !== "WATCH_STOCK_DROP"; });
    const watchOnly = firedIds.indexOf("WATCH_STOCK_DROP") >= 0 && !marketWideFired;

    const typeA = evaluateTypeA(facts, ctx);
    const typeC = evaluateTypeC(facts);

    let subject = null;
    const factCode = normalizeCode(facts.code);
    if (factCode) {
      subject = { code: factCode, name: typeof facts.name === "string" && facts.name.trim() ? facts.name.trim() : factCode };
    } else if (trig && Array.isArray(trig.watchHits) && trig.watchHits.length === 1 && normalizeCode(trig.watchHits[0].code)) {
      subject = { code: normalizeCode(trig.watchHits[0].code), name: trig.watchHits[0].name || trig.watchHits[0].code };
    }

    const scope = typeof facts.eventScope === "string" ? facts.eventScope.trim().toUpperCase() : "";
    const kind = typeof facts.eventKind === "string" ? facts.eventKind.trim().toUpperCase() : "";
    const scenario = TYPE_B_SCENARIOS.filter(function (s) { return s.id === kind; })[0] || null;
    const explicitB = scope === "SECTOR" || scope === "SINGLE" || scenario !== null;
    const five = scoreFiveQuestions(facts.fiveAnswers, facts.fiveOptions);

    let type = "NONE";
    let pending = null;
    if (typeC.hit) type = "C";
    else if (triggerState !== "CLEAR" && typeA.verdict === "PASS") type = "A";
    else if (explicitB || watchOnly) type = "B";
    else if (marketWideFired && typeA.verdict === "UNKNOWN") pending = { candidate: "A", missing: typeA.unknown.slice() };

    // 大盘级阈值已触发、Type A 又没法排除时，先按预防性冻结处理。
    const precautionFreeze = marketWideFired && typeA.verdict === "UNKNOWN";
    const flags = {
      freezeSwingNewEntries: false,
      showPyramidPanel: false,
      requireFiveQuestions: false,
      forbidLeftHeavy: false,
      vetoAllPods: false,
      permanentVeto: false
    };
    const actions = [];
    const warnings = [];
    let headline;
    const subjectTag = subject ? stockTag(subject) : "该股";
    const unknownCLabels = typeCLabelsOf(typeC.unknown);

    if (type === "C") {
      flags.vetoAllPods = true;
      flags.permanentVeto = true;
      flags.forbidLeftHeavy = true;
      flags.freezeSwingNewEntries = triggerState !== "CLEAR" && (typeA.verdict === "PASS" || precautionFreeze);
      headline = "触发个体信用否决项：" + typeC.flagged.map(function (f) { return f.label; }).join("、") + "。" + subjectTag + "在波段舱和价值舱均永久禁止买入。";
      actions.push("两个舱位对" + subjectTag + "永久一票否决：不买入、不加仓、不改标。");
      actions.push("已持有的：价值舱视同基本面证伪，按契约清仓；波段舱照常执行价格止损，不得加仓摊低成本。");
      warnings.push(TYPE_C_WARNING);
      warnings.push("这类下跌来自公司自身的信用或财务问题，不属于流动性错杀，金字塔加仓计划不适用。");
    } else if (type === "A") {
      flags.freezeSwingNewEntries = true;
      flags.showPyramidPanel = true;
      headline = "五项特征全部成立：宽基指数急跌、超过 80% 个股下跌、恐慌指标超限、出现强平盘、白名单企业的业务未受永久损害。";
      actions.push("冻结波段舱的新开仓和追涨信号：流动性风暴的第一天不接短线。");
      actions.push("点亮金字塔面板，计算白名单标的的三档接货价位。");
      actions.push("价值舱买入仍须同时满足：在白名单内、契约卡已锁定、按金字塔分档且同一交易日只执行一档。");
      if (subject && !typeC.complete) {
        warnings.push(subjectTag + "的个体信用 5 项还有 " + typeC.unknown.length + " 项未核查（" + unknownCLabels.join("、") + "），核查完之前不要把它列入金字塔。");
      }
    } else if (type === "B") {
      flags.requireFiveQuestions = true;
      flags.forbidLeftHeavy = !(five.leftHeavyAllowed && typeC.complete);
      flags.showPyramidPanel = !flags.forbidLeftHeavy;
      flags.freezeSwingNewEntries = precautionFreeze;
      headline = "属于行业或单一事件冲击" + (scenario ? "（" + scenario.label + "）" : "") + "，先做五问压力测试，区分错杀和价值陷阱。";
      actions.push("弹出五问压力校验表逐项作答；第 4 问由市盈率、股息率、国债收益率算出。");
      actions.push(five.text);
      actions.push("同时核查个体信用 5 项，任一为是即转为 Type C 一票否决。");
      if (!typeC.complete) {
        warnings.push("个体信用 5 项还有 " + typeC.unknown.length + " 项未核查（" + unknownCLabels.join("、") + "），核查完之前禁止左侧重仓。");
      }
    } else if (pending) {
      flags.freezeSwingNewEntries = true;
      const missingLabels = typeA.checks.filter(function (c) { return c.status === "UNKNOWN"; }).map(function (c) { return c.label; });
      headline = "已触发大盘级异常阈值，但 Type A 的特征还有 " + missingLabels.length + " 项未确认：" + missingLabels.join("、") + "。补齐之前不点亮金字塔面板。";
      actions.push("预防性冻结波段舱的新开仓和追涨信号，直到定性完成。");
      actions.push("补充上述 " + missingLabels.length + " 项判断后重新定性。");
    } else if (triggerState === "CLEAR") {
      headline = "四项异常阈值均未触发，不启动定性研判。";
    } else if (triggerState === "TRIGGERED") {
      const failedLabels = typeA.checks.filter(function (c) { return c.status === "FAIL"; }).map(function (c) { return c.label; });
      headline = "已触发异常阈值，但不满足 Type A 的全部特征" + (failedLabels.length > 0 ? "（未成立：" + failedLabels.join("、") + "）" : "") + "，也没有标注为行业或单一事件。不点亮金字塔面板。";
      actions.push("如属行业或单一事件，请补充事件范围后做五问压力测试。");
      actions.push("波段舱继续按自身的价格止损规则执行。");
    } else {
      headline = "行情数据不全，无法判断是否触发异常阈值，暂不定性。";
    }

    return {
      type: type,
      title: TRIAGE_TITLES[type],
      headline: headline,
      triggerState: triggerState,
      pending: pending,
      subject: subject,
      flags: flags,
      actions: actions,
      warnings: warnings,
      vetoCodes: type === "C" && subject ? [subject.code] : [],
      typeA: typeA,
      typeB: {
        applicable: type === "B",
        scope: scope || null,
        scenario: scenario ? { id: scenario.id, label: scenario.label } : null,
        fiveQuestion: five
      },
      typeC: typeC
    };
  }

  // =====================================================================
  // 七、金字塔建仓协议（GC-19）
  // =====================================================================
  const PYRAMID_SCHEMA = "GC_PYRAMID_PLAN/1";

  const PYRAMID_DEFAULTS = deepFreeze({
    tierWeights: [30, 35, 35],
    gapPctRange: [8, 12],
    minGapTradingDays: 5,
    // 间隔跌幅下限 8% 是硬约束（再小就不成其为分档）；规格区间上限是 12%，
    // 高于 12% 属于更保守的做法，允许但给提醒；50% 以上按输入错误处理。
    minGapPctFloor: 8,
    specGapPctCeiling: 12,
    maxGapPct: 50
  });

  // 整手规则：优先用账本模块 LanShuLedger.getBoardProfile；账本没加载时用下面这份等价的内置规则。
  function resolveLedger() {
    const g = typeof globalThis !== "undefined" ? globalThis : null;
    if (g && g.LanShuLedger && typeof g.LanShuLedger.getBoardProfile === "function") return g.LanShuLedger;
    if (typeof require === "function") {
      try {
        const m = require("./ashare_ledger.js");
        if (m && typeof m.getBoardProfile === "function") return m;
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  function builtinLotRule(code) {
    const c = String(code || "").trim();
    if (/^(688|689)/.test(c)) return { board: "STAR", minBuyQty: 200, buyStep: 1 };
    if (/^(300|301|302)/.test(c)) return { board: "CHINEXT", minBuyQty: 100, buyStep: 100 };
    if (/^(920|83|87|43)/.test(c)) return { board: "BSE", minBuyQty: 100, buyStep: 1 };
    return { board: "MAIN", minBuyQty: 100, buyStep: 100 };
  }

  // 返回 { board, minBuyQty, buyStep, source }。主板 / 创业板 100 股一手；科创板 200 股起、1 股递增；北交所 100 股起、1 股递增。
  function getLotRule(code, name) {
    const ledger = resolveLedger();
    if (ledger) {
      const p = ledger.getBoardProfile(code, name);
      if (p && toPosInt(p.minBuyQty) !== null && toPosInt(p.buyStep) !== null) {
        return { board: p.board, minBuyQty: p.minBuyQty, buyStep: p.buyStep, source: "LEDGER" };
      }
    }
    const b = builtinLotRule(code);
    return { board: b.board, minBuyQty: b.minBuyQty, buyStep: b.buyStep, source: "BUILTIN" };
  }

  // 预算内最多能买多少股（向下取整到交易单位；不够最小申报数量就是 0）。未含佣金和过户费。
  function maxSharesForBudget(budgetCents, priceCents, lotRule) {
    const budget = toPosInt(budgetCents);
    const price = toPosInt(priceCents);
    const minQty = lotRule ? toPosInt(lotRule.minBuyQty) : null;
    const step = lotRule ? toPosInt(lotRule.buyStep) : null;
    if (budget === null || price === null || minQty === null || step === null) return 0;
    let raw = Math.floor(budget / price);
    while (raw > 0 && raw * price > budget) raw--;
    while ((raw + 1) * price <= budget) raw++;
    if (raw < minQty) return 0;
    return minQty + Math.floor((raw - minQty) / step) * step;
  }

  function parseWeightsBps(weights) {
    if (!Array.isArray(weights) || weights.length !== 3) return null;
    const bps = [];
    for (let i = 0; i < 3; i++) {
      const w = toNum(weights[i]);
      if (w === null || w <= 0) return null;
      const scaled = Math.round(w * 100);
      if (Math.abs(w * 100 - scaled) > 1e-6) return null;
      bps.push(scaled);
    }
    return bps;
  }

  function pyramidFailure(errors) {
    return deepFreeze({ ok: false, errors: errors, warnings: [], schema: PYRAMID_SCHEMA, planId: null, tiers: [] });
  }

  // 三档金字塔计划。
  //   第 1 档 30%：现价不高于 firstEntryPriceCents（进入低估击球区的价格，由调用方的估值逻辑给出）。
  //   第 2 档 35%：较上一档成交价再跌 8%~10%，或恐慌极值放量换手日。
  //   第 3 档 35%：较上一档成交价再跌 10%，或右侧首次周线止跌企稳。
  // gapPctRange=[下限, 上限]：第 2 档的跌幅区间取 [下限, 中点]，第 3 档取中点；默认 [8,12] 正好是 8%~10% 和 10%。
  // 这里算的是“按计划价成交”的静态表；实际每一档的触发价以上一档的真实成交价为基准，见 nextPyramidAction。
  function buildPyramidPlan(input) {
    const inp = isPlainObject(input) ? input : {};
    const D = PYRAMID_DEFAULTS;
    const errors = [];
    const warnings = [];

    const code = normalizeCode(inp.code);
    if (!code) errors.push("股票代码须为 6 位数字。");
    const name = typeof inp.name === "string" && inp.name.trim() ? inp.name.trim() : code;

    const budget = toPosInt(inp.budgetCents);
    if (budget === null) errors.push("战略仓预算须为正数，单位是分。");
    const p1 = toPosInt(inp.firstEntryPriceCents);
    if (p1 === null) errors.push("第 1 档击球价须为正数，单位是分。");

    const weightsBps = parseWeightsBps(inp.tierWeights === undefined ? D.tierWeights : inp.tierWeights);
    if (!weightsBps) {
      errors.push("三档预算比例须是 3 个大于 0 的数字（最多两位小数）。");
    } else {
      if (weightsBps[0] + weightsBps[1] + weightsBps[2] !== 10000) errors.push("三档预算比例之和须等于 100%。");
      if (weightsBps[0] > weightsBps[1] || weightsBps[0] > weightsBps[2]) errors.push("第 1 档比例不得大于后两档：金字塔先小后大，不允许首档重仓。");
    }

    const gapIn = inp.gapPctRange === undefined ? D.gapPctRange : inp.gapPctRange;
    let loBps = null;
    let hiBps = null;
    if (!Array.isArray(gapIn) || gapIn.length !== 2 || toNum(gapIn[0]) === null || toNum(gapIn[1]) === null) {
      errors.push("间隔跌幅区间须是 [下限, 上限] 两个数字。");
    } else {
      loBps = Math.round(toNum(gapIn[0]) * 100);
      hiBps = Math.round(toNum(gapIn[1]) * 100);
      if (loBps < D.minGapPctFloor * 100) errors.push("间隔跌幅下限不得小于 " + D.minGapPctFloor + "%。");
      if (hiBps < loBps) errors.push("间隔跌幅上限不得小于下限。");
      if (hiBps > D.maxGapPct * 100) errors.push("间隔跌幅上限不得大于 " + D.maxGapPct + "%。");
    }

    const minGapDaysNum = inp.minGapTradingDays === undefined ? D.minGapTradingDays : toNum(inp.minGapTradingDays);
    const minGapDays = minGapDaysNum !== null && Number.isInteger(minGapDaysNum) && minGapDaysNum >= D.minGapTradingDays ? minGapDaysNum : null;
    if (minGapDays === null) errors.push("替代条件的最小间隔须为不少于 " + D.minGapTradingDays + " 的整数个交易日。");

    if (errors.length > 0) return pyramidFailure(errors);

    const midBps = Math.round((loBps + hiBps) / 2);
    const p2High = mulDivFloor(p1, 10000 - loBps, 10000);
    const p2Low = mulDivFloor(p1, 10000 - midBps, 10000);
    const p3 = mulDivFloor(p2High, 10000 - midBps, 10000);
    const p3Low = mulDivFloor(p2Low, 10000 - midBps, 10000);
    if (p2High < 1 || p3 < 1 || p2High >= p1 || p3 >= p2High) {
      return pyramidFailure(["价格过低，按分计价无法算出三档互不相同的触发价。"]);
    }
    if (hiBps > D.specGapPctCeiling * 100) {
      warnings.push("间隔跌幅上限 " + fmtRule(hiBps / 100) + "% 超出规格区间 " + D.minGapPctFloor + "%~" + D.specGapPctCeiling + "%：比规格更保守，按输入执行。");
    }

    const lotRule = getLotRule(code, name);
    const b1 = mulDivFloor(budget, weightsBps[0], 10000);
    const b2 = mulDivFloor(budget, weightsBps[1], 10000);
    const budgets = [b1, b2, budget - b1 - b2];
    const prices = [p1, p2High, p3];
    const bandLows = [null, p2Low, p3Low];
    const tier2GapPct = [loBps / 100, midBps / 100];
    const tier3GapPct = midBps / 100;
    const gapText = [null, fmtRule(tier2GapPct[0]) + "%~" + fmtRule(tier2GapPct[1]) + "%", fmtRule(tier3GapPct) + "%"];
    const labels = ["第 1 档 · 试仓", "第 2 档 · 加仓", "第 3 档 · 加仓"];
    const alts = [
      null,
      { id: "PANIC_VOLUME_DAY", label: "恐慌极值放量换手日" },
      { id: "WEEKLY_STABILIZED", label: "右侧首次周线止跌企稳" }
    ];

    let spend = 0;
    let totalShares = 0;
    const tiers = budgets.map(function (tierBudget, i) {
      const no = i + 1;
      const price = prices[i];
      const shares = maxSharesForBudget(tierBudget, price, lotRule);
      const amount = shares * price;
      spend += amount;
      totalShares += shares;
      let altTrigger = null;
      let triggerText;
      if (i === 0) {
        triggerText = "现价不高于 " + centsToYuanText(price) + " 元（进入低估击球区）时买入，占预算 " + fmtRule(weightsBps[i] / 100) + "%。";
      } else {
        altTrigger = {
          id: alts[i].id,
          label: alts[i].label,
          requiresTradingDays: minGapDays,
          text: "距上次成交满 " + minGapDays + " 个交易日，且出现" + alts[i].label + "；现价不得高于第 1 档击球价 " + centsToYuanText(p1) + " 元。"
        };
        triggerText = "较第 " + i + " 档成交价再跌 " + gapText[i] + "（按计划价约 " + centsToYuanText(price) +
          (bandLows[i] !== price ? "~" + centsToYuanText(bandLows[i]) : "") + " 元）时买入；或距上次成交满 " + minGapDays + " 个交易日且出现" + alts[i].label + "。";
      }
      let note;
      if (shares > 0) {
        note = "按触发价 " + centsToYuanText(price) + " 元计 " + shares + " 股，约 " + centsToYuanText(amount) + " 元；成交价更低时股数按成交价重算。";
      } else {
        note = "本档预算 " + centsToYuanText(tierBudget) + " 元不足以买入最小交易单位（" + lotRule.minBuyQty + " 股约需 " + centsToYuanText(lotRule.minBuyQty * price) + " 元），不会成交。";
        warnings.push("第 " + no + " 档预算 " + centsToYuanText(tierBudget) + " 元不足以买入最小交易单位（" + lotRule.minBuyQty + " 股约需 " + centsToYuanText(lotRule.minBuyQty * price) + " 元），该档不会成交。");
      }
      return {
        tier: no,
        label: labels[i],
        weightPct: weightsBps[i] / 100,
        budgetCents: tierBudget,
        triggerPriceCents: price,
        triggerBandLowCents: bandLows[i],
        gapPct: i === 0 ? null : (i === 1 ? tier2GapPct.slice() : tier3GapPct),
        cumulativeDropPct: round2((p1 - price) / p1 * 100),
        altTrigger: altTrigger,
        shares: shares,
        amountCents: amount,
        residualCents: tierBudget - amount,
        feasible: shares > 0,
        triggerText: triggerText,
        note: note
      };
    });

    const idSeed = JSON.stringify([PYRAMID_SCHEMA, code, budget, p1, weightsBps, loBps, hiBps, minGapDays, lotRule.minBuyQty, lotRule.buyStep]);
    return deepFreeze({
      ok: true,
      errors: [],
      warnings: warnings,
      schema: PYRAMID_SCHEMA,
      planId: "PYR-" + sha256Hex(idSeed).slice(0, 16),
      code: code,
      name: name,
      budgetCents: budget,
      firstEntryPriceCents: p1,
      tierWeights: weightsBps.map(function (b) { return b / 100; }),
      gapPctRange: [loBps / 100, hiBps / 100],
      tier2GapPct: tier2GapPct,
      tier3GapPct: tier3GapPct,
      minGapTradingDays: minGapDays,
      lotRule: lotRule,
      tiers: tiers,
      plannedShares: totalShares,
      plannedSpendCents: spend,
      leftoverCents: budget - spend,
      plannedAvgCostCents: totalShares > 0 ? Math.round(spend / totalShares) : null,
      feasible: tiers.every(function (t) { return t.feasible; }),
      rules: [
        "同一交易日最多执行一档，首日不得把三档一次买完。",
        "下一档的价格条件以上一档的实际成交价为基准重新计算。",
        "价格条件没到时，须距上次成交满 " + minGapDays + " 个交易日并出现该档的替代条件才可执行；单纯时间经过不构成加仓理由。",
        "替代条件成立时，现价也不得高于第 1 档击球价，不追高。",
        "股数按 档位预算 ÷ 成交价 向下取整到交易单位，未含佣金和过户费。",
        "价值舱买入前须有已锁定的《价值建仓契约卡》，且标的在白名单内。"
      ]
    });
  }

  function isUsablePlan(plan) {
    return isPlainObject(plan) && plan.ok === true && Array.isArray(plan.tiers) && plan.tiers.length === 3 && toPosInt(plan.firstEntryPriceCents) !== null;
  }

  // 成交记录 → 计划进度。fills: [{ tier, priceCents, shares?, tradingDay? }]，必须按 1→2→3 的顺序出现。
  // 一档只要有成交就算“已执行”，没买满的部分不会顺延到下一档。
  function pyramidProgress(plan, fills) {
    const list = Array.isArray(fills) ? fills : [];
    const perTier = [[], [], []];
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const tier = isPlainObject(f) ? toNum(f.tier) : null;
      const price = isPlainObject(f) ? toPosInt(f.priceCents) : null;
      if (tier !== 1 && tier !== 2 && tier !== 3) return { valid: false, error: "成交记录第 " + (i + 1) + " 条的档位无效。" };
      if (price === null) return { valid: false, error: "成交记录第 " + (i + 1) + " 条缺少成交价。" };
      perTier[tier - 1].push({ tier: tier, priceCents: price, shares: toPosInt(f.shares), tradingDay: typeof f.tradingDay === "string" && f.tradingDay ? f.tradingDay : null });
    }
    if ((perTier[1].length > 0 && perTier[0].length === 0) || (perTier[2].length > 0 && perTier[1].length === 0)) {
      return { valid: false, error: "成交记录不连续：后一档有成交而前一档没有。" };
    }
    const filledTiers = [];
    let lastFill = null;
    perTier.forEach(function (arr, i) {
      if (arr.length > 0) {
        filledTiers.push(i + 1);
        lastFill = arr[arr.length - 1];
      }
    });
    const nextTier = filledTiers.length < 3 ? filledTiers.length + 1 : null;
    let trigger = null;
    if (nextTier === 1) {
      trigger = plan.firstEntryPriceCents;
    } else if (nextTier !== null) {
      const gapPct = nextTier === 2 ? plan.tier2GapPct[0] : plan.tier3GapPct;
      trigger = mulDivFloor(lastFill.priceCents, 10000 - Math.round(gapPct * 100), 10000);
    }
    const days = [];
    perTier.forEach(function (arr) {
      arr.forEach(function (f) {
        if (f.tradingDay) days.push(f.tradingDay);
      });
    });
    return { valid: true, filledTiers: filledTiers, nextTier: nextTier, lastFill: lastFill, priceTriggerCents: trigger, fillDays: days };
  }

  function pyramidActionResult(state, pendingTier, reasons, extra) {
    const e = extra || {};
    return {
      canFire: state === "FIRE",
      state: state,
      tier: state === "FIRE" ? pendingTier : null,
      pendingTier: pendingTier,
      via: e.via || null,
      sameDayBlocked: state === "BLOCKED_SAME_DAY",
      priceTriggerCents: e.priceTriggerCents === undefined ? null : e.priceTriggerCents,
      distanceToPriceTriggerPct: e.distancePct === undefined ? null : e.distancePct,
      filledTiers: e.filledTiers || [],
      order: e.order || null,
      reasons: reasons
    };
  }

  // 现在能不能执行下一档。每次最多返回一档；上一档成交当日一律不执行第二档。
  //   ctx: { priceCents, tradingDaysSinceLastFill, fills, panicVolumeDay, weeklyStabilized, tradingDay? }
  //   价格条件：现价 ≤ 上一档成交价 ×（1 − 间隔跌幅）→ 可执行（非成交当日即可）。
  //   替代条件：第 2 档看 panicVolumeDay，第 3 档看 weeklyStabilized；要求距上次成交 ≥ 最小间隔交易日，且现价不高于第 1 档击球价。
  //   单纯时间经过不触发任何一档。
  function nextPyramidAction(plan, context) {
    if (!isUsablePlan(plan)) {
      return pyramidActionResult("INVALID", null, ["金字塔计划无效，请先用 buildPyramidPlan 生成可用的计划。"]);
    }
    const ctx = isPlainObject(context) ? context : {};
    const progress = pyramidProgress(plan, ctx.fills);
    if (!progress.valid) return pyramidActionResult("INVALID", null, [progress.error]);
    const next = progress.nextTier;
    const meta = { filledTiers: progress.filledTiers, priceTriggerCents: progress.priceTriggerCents };
    if (next === null) return pyramidActionResult("COMPLETE", null, ["三档已全部执行，本计划不再加仓。"], meta);

    const price = toPosInt(ctx.priceCents);
    const p1 = plan.firstEntryPriceCents;
    const tierDef = plan.tiers[next - 1];
    const trigger = progress.priceTriggerCents;
    if (price !== null) meta.distancePct = round2((price - trigger) / price * 100);

    function fire(via, reasonText) {
      const shares = maxSharesForBudget(tierDef.budgetCents, price, plan.lotRule);
      if (shares <= 0) {
        return pyramidActionResult("INSUFFICIENT_BUDGET", next, [
          "第 " + next + " 档预算 " + centsToYuanText(tierDef.budgetCents) + " 元在现价 " + centsToYuanText(price) + " 元下不足最小交易单位 " + plan.lotRule.minBuyQty + " 股，无法执行。"
        ], meta);
      }
      const order = { tier: next, limitPriceCents: price, budgetCents: tierDef.budgetCents, shares: shares, amountCents: shares * price };
      return pyramidActionResult("FIRE", next, [
        reasonText,
        "可执行第 " + next + " 档：" + shares + " 股，约 " + centsToYuanText(order.amountCents) + " 元（未含交易费用）。今天不再执行其他档位。"
      ], Object.assign({ via: via, order: order }, meta));
    }

    if (next === 1) {
      if (price === null) return pyramidActionResult("UNKNOWN", next, ["缺少现价，无法判断是否进入第 1 档击球区。"], meta);
      if (price <= p1) return fire("ENTRY_ZONE", "现价 " + centsToYuanText(price) + " 元不高于第 1 档击球价 " + centsToYuanText(p1) + " 元。");
      return pyramidActionResult("WAIT", next, ["现价 " + centsToYuanText(price) + " 元高于第 1 档击球价 " + centsToYuanText(p1) + " 元，未进入击球区。"], meta);
    }

    // 第 2、3 档：先确认今天不是上一档的成交日。
    const last = progress.lastFill;
    const today = typeof ctx.tradingDay === "string" && ctx.tradingDay ? ctx.tradingDay : null;
    const rawDays = toNum(ctx.tradingDaysSinceLastFill);
    const days = rawDays !== null && rawDays >= 0 ? Math.floor(rawDays) : null;
    const sameDayByStamp = today !== null && progress.fillDays.indexOf(today) >= 0;
    const otherDayByStamp = today !== null && last.tradingDay !== null && last.tradingDay !== today && !sameDayByStamp;
    if (sameDayByStamp || days === 0) {
      return pyramidActionResult("BLOCKED_SAME_DAY", next, [
        "今天已成交第 " + last.tier + " 档。同一交易日不执行第二档，第 " + next + " 档最早下一个交易日再判断。"
      ], meta);
    }
    if (days === null && !otherDayByStamp) {
      return pyramidActionResult("UNKNOWN", next, ["未提供距上次成交的交易日数，无法确认今天不是成交当日，暂不执行第 " + next + " 档。"], meta);
    }
    if (price === null) return pyramidActionResult("UNKNOWN", next, ["缺少现价，无法判断第 " + next + " 档是否触发。"], meta);

    const gapPct = next === 2 ? plan.tier2GapPct[0] : plan.tier3GapPct;
    if (price <= trigger) {
      return fire("PRICE_GAP", "现价 " + centsToYuanText(price) + " 元，较上一档成交价 " + centsToYuanText(last.priceCents) + " 元已跌 " +
        fmtPct((last.priceCents - price) / last.priceCents * 100) + "，达到第 " + next + " 档的价格条件（再跌 " + fmtRule(gapPct) + "%，触发价 " + centsToYuanText(trigger) + " 元）。");
    }

    const alt = tierDef.altTrigger;
    const flag = toBool(next === 2 ? ctx.panicVolumeDay : ctx.weeklyStabilized);
    const minDays = plan.minGapTradingDays;
    if (flag === true && days !== null && days >= minDays && price <= p1) {
      return fire("CONDITION", "价格条件未到，但已出现" + alt.label + "，且距上次成交已满 " + minDays + " 个交易日（" + days + " 个），现价 " + centsToYuanText(price) + " 元不高于第 1 档击球价 " + centsToYuanText(p1) + " 元。");
    }
    const reasons = ["价格条件未到：现价 " + centsToYuanText(price) + " 元，距第 " + next + " 档触发价 " + centsToYuanText(trigger) + " 元还差 " + fmtPct(meta.distancePct) + "。"];
    if (flag !== true) {
      reasons.push("替代条件未满足：" + alt.label + (flag === false ? "未出现。" : "是否出现未知。"));
    } else if (days === null) {
      reasons.push("替代条件：" + alt.label + "已出现，但距上次成交的交易日数未知，无法确认已满 " + minDays + " 个交易日。");
    } else if (days < minDays) {
      reasons.push("替代条件：" + alt.label + "已出现，但距上次成交只有 " + days + " 个交易日，不足 " + minDays + " 个交易日。");
    } else {
      reasons.push("替代条件：" + alt.label + "已出现且已满 " + minDays + " 个交易日，但现价 " + centsToYuanText(price) + " 元高于第 1 档击球价 " + centsToYuanText(p1) + " 元，不追高。");
    }
    return pyramidActionResult("WAIT", next, reasons, meta);
  }

  // =====================================================================
  // 八、价值舱退出规则
  // =====================================================================
  const VALUE_EXIT_RULES = deepFreeze({
    marketShareLossPct: 5,
    // 规格只写“估值泡沫化止盈”，没有给数值。这里与买入侧“历史最便宜 10%”对称，取市盈率历史分位 ≥ 90%；调用方可改。
    bubblePePercentile: 90
  });

  function normalizeFcfTrend(v) {
    if (typeof v !== "string") return null;
    const s = v.trim().toUpperCase();
    if (s === "DETERIORATING" || s === "恶化") return "DETERIORATING";
    if (s === "STABLE" || s === "稳定") return "STABLE";
    if (s === "IMPROVING" || s === "改善") return "IMPROVING";
    return null;
  }

  // 价值舱只有两种退出：基本面证伪（清仓，不论盈亏）、估值泡沫化（止盈）。
  // 股价继续下跌本身不是退出理由，它对应的是金字塔下一档加仓条件。
  //   input: { falsifiers:[{id,label,triggered}], fcfTrend, marketShareLossPct, dividendPolicyBroken, valuation:{pe, pePercentile}, priceDropPct? }
  function evaluateValueExit(input, options) {
    const inp = isPlainObject(input) ? input : {};
    const opts = isPlainObject(options) ? options : {};
    let bubbleLine = toNum(opts.bubblePePercentile);
    if (bubbleLine === null || bubbleLine <= 0 || bubbleLine > 100) bubbleLine = VALUE_EXIT_RULES.bubblePePercentile;
    const fundamental = [];
    const unknown = [];

    if (!Array.isArray(inp.falsifiers) || inp.falsifiers.length === 0) {
      unknown.push("CONTRACT_FALSIFIERS");
    } else {
      inp.falsifiers.forEach(function (f, i) {
        const id = isPlainObject(f) && typeof f.id === "string" && f.id ? f.id : "F" + (i + 1);
        const label = isPlainObject(f) && typeof f.label === "string" ? f.label : "";
        const state = isPlainObject(f) ? toBool(f.triggered) : null;
        if (state === true) {
          fundamental.push({ id: "CONTRACT_FALSIFIER:" + id, label: "契约证伪条件 " + id, text: "契约证伪条件 " + id + "「" + label + "」已发生。" });
        } else if (state === null) {
          unknown.push("CONTRACT_FALSIFIER:" + id);
        }
      });
    }

    const trend = normalizeFcfTrend(inp.fcfTrend);
    if (trend === null) unknown.push("FCF_TREND");
    else if (trend === "DETERIORATING") fundamental.push({ id: "FCF_DETERIORATION", label: "自由现金流恶化", text: "自由现金流恶化。" });

    const shareLoss = toNum(inp.marketShareLossPct);
    if (shareLoss === null) {
      unknown.push("MARKET_SHARE_LOSS");
    } else if (shareLoss - VALUE_EXIT_RULES.marketShareLossPct > EPS) {
      fundamental.push({ id: "MARKET_SHARE_LOSS", label: "市占率流失", text: "市占率流失 " + fmtPct(shareLoss) + "，超过 " + VALUE_EXIT_RULES.marketShareLossPct + "%。" });
    }

    const dividendBroken = toBool(inp.dividendPolicyBroken);
    if (dividendBroken === null) unknown.push("DIVIDEND_POLICY");
    else if (dividendBroken) fundamental.push({ id: "DIVIDEND_POLICY_BROKEN", label: "违背分红承诺或乱投资", text: "管理层违背分红承诺，或把资金投向与主业无关的项目。" });

    const valuation = isPlainObject(inp.valuation) ? inp.valuation : {};
    const rawPct = toNum(valuation.pePercentile);
    const pePct = rawPct !== null && rawPct >= 0 && rawPct <= 100 ? rawPct : null;
    const pe = toNum(valuation.pe);
    let bubble = null;
    if (pePct === null) {
      unknown.push("VALUATION");
    } else if (pePct >= bubbleLine - EPS) {
      bubble = {
        id: "VALUATION_BUBBLE",
        label: "估值泡沫化",
        text: "市盈率处于历史 " + fmtPct(pePct) + " 分位" + (pe !== null ? "（市盈率 " + fmtNum(pe) + " 倍）" : "") + "，达到 " + fmtRule(bubbleLine) + "% 的止盈线。"
      };
    }

    const triggers = fundamental.slice();
    if (bubble) triggers.push(bubble);
    let action = "HOLD";
    let exitKind = null;
    if (fundamental.length > 0) {
      action = "EXIT_FALSIFIED";
      exitKind = "FUNDAMENTAL";
    } else if (bubble) {
      action = "TAKE_PROFIT_BUBBLE";
      exitKind = "VALUATION";
    }

    const rawDrop = toNum(inp.priceDropPct);
    const dropPct = rawDrop !== null && rawDrop >= 0 ? rawDrop : null;
    const priceDrop = {
      pct: dropPct,
      isExitReason: false,
      mapsTo: "NEXT_PYRAMID_TIER",
      text: (dropPct !== null ? "股价下跌 " + fmtPct(dropPct) : "股价下跌本身") + "不是价值舱的退出理由；按金字塔计划，继续下跌对应的是下一档加仓条件。"
    };

    const reasons = triggers.map(function (t) { return t.text; });
    if (action === "EXIT_FALSIFIED") reasons.push("基本面证伪成立：不论盈亏，按契约清仓。");
    else if (action === "TAKE_PROFIT_BUBBLE") reasons.push("没有基本面证伪，估值进入泡沫区间：按规则止盈。");
    else reasons.push("没有基本面证伪，估值也未到泡沫线：继续持有。");
    if (unknown.length > 0) reasons.push("有 " + unknown.length + " 项尚未复核，结论不完整。");
    reasons.push(priceDrop.text);

    return {
      action: action,
      exit: action !== "HOLD",
      exitKind: exitKind,
      triggers: triggers,
      unknown: unknown,
      reviewNeeded: unknown.length > 0,
      priceDrop: priceDrop,
      reasons: reasons
    };
  }

  // =====================================================================
  // 九、极端行情指标熔断降级 + 流动性恢复监测仪（5.4 方向一）
  // =====================================================================
  const BREAKER_THRESHOLDS = deepFreeze({
    indexGapOrDropPct: 3.5,
    limitDownCount: 1000,
    // 规格只写“一字涨跌停锁死”，没有给全市场占比。取 20%，约等于“千股跌停”换算成占比；调用方按个股判断时用 stockLimitLocked。
    limitLockedRatio: 0.2
  });

  const SHORT_CYCLE_OSCILLATORS = deepFreeze([
    { id: "RSI", label: "RSI 相对强弱指标" },
    { id: "KDJ", label: "KDJ 随机指标" },
    { id: "WR", label: "W%R 威廉指标" },
    { id: "CCI", label: "CCI 顺势指标" },
    { id: "BIAS", label: "BIAS 乖离率" }
  ]);

  // 规格没有给恢复信号的数值，下面三个是本模块的默认口径，没有做过历史校准，调用方可通过 options.thresholds 覆盖。
  const RECOVERY_THRESHOLDS = deepFreeze({
    limitDownOpenRatePct: 50,
    etfVolumeRatio: 2,
    buybackMultiple: 2
  });

  function buildRecoveryMonitor(src, thresholds) {
    const TH = thresholds;

    // 表盘 1：跌停打开率 = 盘中打开的跌停家数 ÷ 触及跌停的家数
    let openRate = toNum(src.limitDownOpenRatePct);
    if (openRate === null) {
      const touched = toNum(src.limitDownTouchedCount);
      const opened = toNum(src.limitDownOpenedCount);
      if (touched !== null && opened !== null && touched > 0 && opened >= 0 && opened <= touched) openRate = round2(opened / touched * 100);
    }
    if (openRate !== null && (openRate < 0 || openRate > 100)) openRate = null;

    // 表盘 2：宽基 ETF 成交放量脉冲 = 当日成交额 ÷ 近期日均成交额
    let etfRatio = toNum(src.etfVolumeRatio);
    if (etfRatio === null) {
      const turnover = toNum(src.etfTurnoverCents);
      const avg = toNum(src.etfAvgTurnoverCents);
      if (turnover !== null && avg !== null && avg > 0 && turnover >= 0) etfRatio = round2(turnover / avg);
    }
    if (etfRatio !== null && etfRatio < 0) etfRatio = null;

    // 表盘 3：回购增持公告计数；给了常态基准才能判断是否“密集”
    const rawCount = toNum(src.buybackAnnouncementCount);
    const count = rawCount !== null && rawCount >= 0 ? Math.round(rawCount) : null;
    const rawBase = toNum(src.buybackBaselineCount);
    const baseline = rawBase !== null && rawBase > 0 ? rawBase : null;
    const multiple = count !== null && baseline !== null ? round2(count / baseline) : null;

    const gauges = [
      {
        id: "LIMIT_DOWN_OPEN_RATE",
        label: "跌停打开率",
        value: openRate,
        unit: "%",
        display: openRate === null ? DASH : fmtPct(openRate),
        signal: openRate === null ? null : openRate >= TH.limitDownOpenRatePct - EPS,
        threshold: TH.limitDownOpenRatePct,
        note: "盘中打开的跌停家数占触及跌停家数的比例，达到 " + fmtRule(TH.limitDownOpenRatePct) + "% 记为恢复信号。"
      },
      {
        id: "ETF_VOLUME_PULSE",
        label: "宽基 ETF 成交放量脉冲",
        value: etfRatio,
        unit: "倍",
        display: etfRatio === null ? DASH : fmtNum(etfRatio) + " 倍",
        signal: etfRatio === null ? null : etfRatio >= TH.etfVolumeRatio - EPS,
        threshold: TH.etfVolumeRatio,
        note: "宽基 ETF 当日成交额相对近期日均的倍数，达到 " + fmtRule(TH.etfVolumeRatio) + " 倍记为恢复信号。"
      },
      {
        id: "BUYBACK_ANNOUNCEMENTS",
        label: "回购增持公告计数",
        value: count,
        unit: "条",
        display: count === null ? DASH : count + " 条",
        signal: multiple === null ? null : multiple >= TH.buybackMultiple - EPS,
        threshold: TH.buybackMultiple,
        baseline: baseline,
        multiple: multiple,
        note: baseline === null
          ? "未提供常态基准，只显示条数，不判断是否密集。"
          : "公告条数相对常态基准的倍数，达到 " + fmtRule(TH.buybackMultiple) + " 倍记为恢复信号。"
      }
    ];

    const known = gauges.filter(function (g) { return g.signal !== null; }).length;
    const on = gauges.filter(function (g) { return g.signal === true; }).length;
    const STAGES = [
      { id: "FROZEN", label: "流动性仍冻结" },
      { id: "THAWING", label: "初步松动" },
      { id: "REPAIRING", label: "修复中" },
      { id: "SIGNALS_ALIGNED", label: "三项恢复信号齐备" }
    ];
    let stage;
    if (known === 0) {
      stage = { id: "UNKNOWN", label: DASH, signalsOn: 0, known: 0, complete: false, text: "三项数据均未提供，无法判断恢复阶段。" };
    } else {
      stage = {
        id: STAGES[on].id,
        label: STAGES[on].label,
        signalsOn: on,
        known: known,
        complete: known === 3,
        text: "三项恢复信号中 " + on + " 项达标" + (known < 3 ? "，" + (3 - known) + " 项缺数据" : "") + "。这是对流动性状态的描述，不构成交易指令。"
      };
    }
    return { title: "流动性恢复监测仪", gauges: gauges, stage: stage };
  }

  // 指数跳空或单日跌幅超过 3.5%、跌停家数达到 1000 家、或大面积封死涨跌停时，挂起 RSI / KDJ 等短周期震荡指标，
  // 界面改看流动性恢复监测仪。
  //   input: { indexGapPct, indexRetPct, limitDownCount, limitLockedRatio(0~1), stockLimitLocked?, recovery?: {...} }
  //   recovery（也可以直接放在顶层）: limitDownOpenRatePct 或 limitDownTouchedCount + limitDownOpenedCount；
  //     etfVolumeRatio 或 etfTurnoverCents + etfAvgTurnoverCents；buybackAnnouncementCount、buybackBaselineCount。
  //   suspended: true = 挂起；false = 三项都查过且都没触发；null = 没触发但有查不了的项。
  function indicatorCircuitBreaker(input, options) {
    const inp = isPlainObject(input) ? input : {};
    const opts = isPlainObject(options) ? options : {};
    const T = BREAKER_THRESHOLDS;
    const checks = [];
    function add(id, label, status, value, text) {
      checks.push({ id: id, label: label, status: status, value: value, text: text });
    }

    const gap = toNum(inp.indexGapPct);
    const ret = toNum(inp.indexRetPct);
    const gapFired = gap !== null && -gap - T.indexGapOrDropPct > EPS;
    const retFired = ret !== null && -ret - T.indexGapOrDropPct > EPS;
    if (gapFired || retFired) {
      const parts = [];
      if (gapFired) parts.push("指数跳空低开 " + fmtPct(-gap));
      if (retFired) parts.push("指数单日跌 " + fmtPct(-ret));
      add("INDEX_GAP_OR_DROP", "指数跳空或单日暴跌", "FIRED", gapFired ? gap : ret, parts.join("，") + "，超过 " + fmtRule(T.indexGapOrDropPct) + "%。");
    } else if (gap === null || ret === null) {
      add("INDEX_GAP_OR_DROP", "指数跳空或单日暴跌", "UNKNOWN", null, "缺少指数跳空幅度或单日涨跌幅，这一项无法判断。");
    } else {
      add("INDEX_GAP_OR_DROP", "指数跳空或单日暴跌", "CLEAR", ret, "指数跳空 " + fmtSignedPct(gap) + "、单日涨跌 " + fmtSignedPct(ret) + "，均未超过跌 " + fmtRule(T.indexGapOrDropPct) + "%。");
    }

    const rawLd = toNum(inp.limitDownCount);
    const limitDown = rawLd !== null && rawLd >= 0 ? rawLd : null;
    if (limitDown === null) add("THOUSAND_LIMIT_DOWN", "千股跌停", "UNKNOWN", null, "缺少全市场跌停家数，这一项无法判断。");
    else if (limitDown >= T.limitDownCount) add("THOUSAND_LIMIT_DOWN", "千股跌停", "FIRED", limitDown, "全市场跌停 " + limitDown + " 家，达到 " + T.limitDownCount + " 家。");
    else add("THOUSAND_LIMIT_DOWN", "千股跌停", "CLEAR", limitDown, "全市场跌停 " + limitDown + " 家，未达到 " + T.limitDownCount + " 家。");

    const rawRatio = toNum(inp.limitLockedRatio);
    const ratio = rawRatio !== null && rawRatio >= 0 && rawRatio <= 1 ? rawRatio : null;
    if (ratio === null) add("LIMIT_LOCKED", "大面积封死涨跌停", "UNKNOWN", null, "缺少封死涨跌停的股票占比，这一项无法判断。");
    else if (ratio >= T.limitLockedRatio - EPS) add("LIMIT_LOCKED", "大面积封死涨跌停", "FIRED", ratio, "全市场 " + fmtPct(ratio * 100) + " 的股票封死在涨跌停价，达到 " + fmtRule(T.limitLockedRatio * 100) + "%。");
    else add("LIMIT_LOCKED", "大面积封死涨跌停", "CLEAR", ratio, "全市场 " + fmtPct(ratio * 100) + " 的股票封死在涨跌停价，未达到 " + fmtRule(T.limitLockedRatio * 100) + "%。");

    const marketCheckCount = checks.length;
    const stockLocked = toBool(inp.stockLimitLocked);
    if (stockLocked === true) add("STOCK_LIMIT_LOCKED", "个股封死涨跌停", "FIRED", true, "当前个股封死在涨跌停价，盘口无法正常成交。");
    else if (stockLocked === false) add("STOCK_LIMIT_LOCKED", "个股封死涨跌停", "CLEAR", false, "当前个股没有封死在涨跌停价。");

    const fired = checks.filter(function (c) { return c.status === "FIRED"; });
    const unknown = checks.filter(function (c) { return c.status === "UNKNOWN"; }).map(function (c) { return c.id; });
    const marketFired = fired.some(function (c) { return c.id !== "STOCK_LIMIT_LOCKED"; });
    let status;
    if (fired.length > 0) status = "SUSPENDED";
    else if (unknown.length === marketCheckCount) status = "UNKNOWN";
    else if (unknown.length > 0) status = "INCOMPLETE";
    else status = "NORMAL";
    const suspended = status === "SUSPENDED" ? true : (status === "NORMAL" ? false : null);

    let reason;
    if (suspended === true) reason = "极端行情下 RSI、KDJ 等短周期震荡指标会钝化，超卖读数不能当作见底信号，已暂时挂起，改看流动性恢复监测仪。";
    else if (suspended === false) reason = "未达到熔断条件，短周期震荡指标正常显示。";
    else if (status === "UNKNOWN") reason = "行情数据都没有提供，无法判断是否达到熔断条件。";
    else reason = "数据不全，无法确认是否达到熔断条件；已检查的项目均未触发。";

    const thresholds = Object.assign({}, RECOVERY_THRESHOLDS);
    if (isPlainObject(opts.thresholds)) {
      Object.keys(RECOVERY_THRESHOLDS).forEach(function (k) {
        const n = toNum(opts.thresholds[k]);
        if (n !== null && n > 0) thresholds[k] = n;
      });
    }
    const recoverySrc = Object.assign({}, inp, isPlainObject(inp.recovery) ? inp.recovery : {});

    return {
      suspended: suspended,
      status: status,
      scope: suspended === true ? (marketFired ? "MARKET" : "STOCK") : null,
      view: suspended === true ? "LIQUIDITY_RECOVERY_MONITOR" : "NORMAL_INDICATORS",
      fired: fired,
      unknown: unknown,
      checks: checks,
      suspendedIndicators: suspended === true ? SHORT_CYCLE_OSCILLATORS.map(function (o) { return { id: o.id, label: o.label }; }) : [],
      reason: reason,
      recoveryMonitor: buildRecoveryMonitor(recoverySrc, thresholds)
    };
  }

  // =====================================================================
  // 十、股东本位视图 + 下单前 15 秒契约复核（5.4 方向三，GC-24）
  // =====================================================================
  const PRE_ORDER_COOLDOWN_SECONDS = 15;

  const CONTRACT_RECHECK_ITEMS = deepFreeze([
    { id: "POD", question: "这笔单属于价值舱吗？价值舱不设价格止损，波段舱才有。" },
    { id: "ANCHOR", question: "契约卡上写的现金流锚点，现在是否仍然成立？" },
    { id: "FALSIFIERS", question: "契约卡上的证伪条件，有没有任何一条已经发生？" },
    { id: "TIER", question: "这一档是否在金字塔计划内，今天是否还没有成交过其他档位？" },
    { id: "BUDGET", question: "成交后，累计投入是否仍在契约预算之内？" }
  ]);

  function findPlanEntry(pyramidPlans, code) {
    let list = [];
    if (Array.isArray(pyramidPlans)) list = pyramidPlans;
    else if (isPlainObject(pyramidPlans)) list = Object.keys(pyramidPlans).map(function (k) { return pyramidPlans[k]; });
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!isPlainObject(item)) continue;
      const plan = isPlainObject(item.plan) ? item.plan : item;
      if (isUsablePlan(plan) && plan.code === code) return { plan: plan, fills: Array.isArray(item.fills) ? item.fills : [] };
    }
    return null;
  }

  // 股东本位视图：把“红绿浮亏”换成“我拥有多少自由现金流、一年预计收多少分红、是国债利息的几倍、离下一档加仓还差多少”。
  //   positions: [{ code, name, shares, costCents, priceCents, fcfPerShareCents, expectedDpsCents, pod? }]
  //   每股数值可以带小数（如 12.34 分），先乘股数再四舍五入到分。任何一项缺数据，对应结果就是 null / "--"，不估算。
  //   明确标为 SWING 的持仓不进入本视图（它们仍要盯价格止损），单独列在 excludedSwing 里。
  function buildShareholderView(input) {
    const inp = isPlainObject(input) ? input : {};
    const rawBond = toNum(inp.bond10yPct);
    const bond = rawBond !== null && rawBond > 0 ? rawBond : null;
    const rows = [];
    const excludedSwing = [];
    let skipped = 0;

    (Array.isArray(inp.positions) ? inp.positions : []).forEach(function (pos) {
      const code = isPlainObject(pos) ? normalizeCode(pos.code) : null;
      if (!code) {
        skipped++;
        return;
      }
      const name = typeof pos.name === "string" && pos.name.trim() ? pos.name.trim() : code;
      if (canonicalPod(pos.pod) === POD.SWING) {
        excludedSwing.push({ code: code, name: name });
        return;
      }
      const shares = toPosInt(pos.shares);
      const cost = toPosInt(pos.costCents);
      const price = toPosInt(pos.priceCents);
      const fcfPerShare = toNum(pos.fcfPerShareCents);
      const rawDps = toNum(pos.expectedDpsCents);
      const dps = rawDps !== null && rawDps >= 0 ? rawDps : null;

      const ownedFcf = shares !== null && fcfPerShare !== null ? Math.round(shares * fcfPerShare) : null;
      const dividend = shares !== null && dps !== null ? Math.round(shares * dps) : null;
      const capital = shares !== null && cost !== null ? shares * cost : null;
      const bondInterest = capital !== null && bond !== null ? Math.round(capital * bond / 100) : null;
      const multiple = dividend !== null && bondInterest !== null && bondInterest > 0 ? round2(dividend / bondInterest) : null;

      let nextAddTier = null;
      let distance = null;
      let pyramidComplete = false;
      const entry = findPlanEntry(inp.pyramidPlans, code);
      if (entry) {
        const progress = pyramidProgress(entry.plan, entry.fills);
        if (progress.valid && progress.nextTier === null) pyramidComplete = true;
        else if (progress.valid) {
          nextAddTier = { tier: progress.nextTier, triggerPriceCents: progress.priceTriggerCents };
          if (price !== null) distance = round2((price - progress.priceTriggerCents) / price * 100);
        }
      }

      const marketPnl = shares !== null && cost !== null && price !== null
        ? { cents: (price - cost) * shares, pct: round2((price - cost) / cost * 100), deEmphasized: true }
        : null;

      const missing = [];
      if (shares === null) missing.push("shares");
      if (cost === null) missing.push("costCents");
      if (price === null) missing.push("priceCents");
      if (fcfPerShare === null) missing.push("fcfPerShareCents");
      if (dps === null) missing.push("expectedDpsCents");
      if (bond === null) missing.push("bond10yPct");
      if (!entry) missing.push("pyramidPlan");

      let distanceText = DASH;
      if (pyramidComplete) distanceText = "三档已全部执行";
      else if (distance !== null) distanceText = distance > 0 ? fmtPct(distance) : "已到价（低于触发价 " + fmtPct(-distance) + "）";

      rows.push({
        code: code,
        name: name,
        shares: shares,
        ownedFcfCents: ownedFcf,
        expectedDividendCents: dividend,
        capitalCents: capital,
        bondInterestCents: bondInterest,
        dividendVsBondMultiple: multiple,
        nextAddTier: nextAddTier,
        distanceToNextTierPct: distance,
        atOrBelowNextTier: distance !== null && distance <= 0,
        pyramidComplete: pyramidComplete,
        marketPnl: marketPnl,
        missing: missing,
        display: {
          ownedFcf: ownedFcf === null ? DASH : centsToYuanText(ownedFcf) + " 元/年",
          expectedDividend: dividend === null ? DASH : centsToYuanText(dividend) + " 元/年",
          bondInterest: bondInterest === null ? DASH : centsToYuanText(bondInterest) + " 元/年",
          dividendVsBond: multiple === null ? DASH : fmtNum(multiple) + " 倍",
          nextAddTier: nextAddTier === null ? DASH : "第 " + nextAddTier.tier + " 档 " + centsToYuanText(nextAddTier.triggerPriceCents) + " 元",
          distanceToNextTier: distanceText,
          marketPnl: marketPnl === null ? DASH : centsToYuanText(marketPnl.cents) + " 元（" + fmtSignedPct(marketPnl.pct) + "）"
        }
      });
    });

    function sumKnown(key) {
      const known = rows.filter(function (r) { return r[key] !== null; });
      return known.length === 0 ? null : known.reduce(function (acc, r) { return acc + r[key]; }, 0);
    }
    const both = rows.filter(function (r) { return r.expectedDividendCents !== null && r.bondInterestCents !== null; });
    const bothDividend = both.reduce(function (acc, r) { return acc + r.expectedDividendCents; }, 0);
    const bothInterest = both.reduce(function (acc, r) { return acc + r.bondInterestCents; }, 0);
    const missingCodes = rows.filter(function (r) {
      return r.ownedFcfCents === null || r.expectedDividendCents === null || r.bondInterestCents === null;
    }).map(function (r) { return r.code; });

    return {
      mode: "SHAREHOLDER",
      deEmphasizeMarketPnl: true,
      preOrderCooldownSeconds: PRE_ORDER_COOLDOWN_SECONDS,
      contractRecheckItems: CONTRACT_RECHECK_ITEMS,
      bond10yPct: bond,
      rows: rows,
      excludedSwing: excludedSwing,
      skipped: skipped,
      totals: {
        ownedFcfCents: sumKnown("ownedFcfCents"),
        expectedDividendCents: sumKnown("expectedDividendCents"),
        bondInterestCents: sumKnown("bondInterestCents"),
        dividendVsBondMultiple: both.length > 0 && bothInterest > 0 ? round2(bothDividend / bothInterest) : null,
        complete: rows.length > 0 && missingCodes.length === 0,
        missingCodes: missingCodes
      },
      footnotes: [
        "自由现金流份额 = 持股数 × 每股自由现金流；预计分红 = 持股数 × 预计每股现金分红。均为年度、税前口径。",
        "国债利息 = 持仓成本 × 10 年期国债收益率，即同一笔本金放在国债里一年的利息。",
        "缺少的数据显示为 --，不做估算；合计只统计有数据的持仓。",
        "市值盈亏仍然保留，只是在本视图中弱化显示。波段舱持仓不进入本视图，继续按价格止损管理。"
      ]
    };
  }

  // 下单确认按钮的冷静期：复核弹窗打开满 15 秒才可确认。两个时间都由调用方传入。
  function preOrderCooldown(input) {
    const inp = isPlainObject(input) ? input : {};
    const opened = parseTimeMs(inp.openedAt);
    const now = parseTimeMs(inp.now);
    const total = PRE_ORDER_COOLDOWN_SECONDS;
    if (opened === null || now === null || now < opened) return { ready: false, remainingSeconds: total, cooldownSeconds: total };
    const remainingMs = total * 1000 - (now - opened);
    if (remainingMs <= 0) return { ready: true, remainingSeconds: 0, cooldownSeconds: total };
    return { ready: false, remainingSeconds: Math.ceil(remainingMs / 1000), cooldownSeconds: total };
  }

  // 下单前复核弹窗的内容：把契约卡上的原话和这笔委托摆在一起，让用户逐条看一遍。
  //   input: { contract, tier, priceCents, shares, filledCents? }
  function buildPreOrderRecheck(input) {
    const inp = isPlainObject(input) ? input : {};
    const contract = inp.contract;
    const contractOk = isContractLocked(contract);
    const reasons = contractOk ? [] : ["价值舱下单前须有已锁定并校验通过的《价值建仓契约卡》。"];
    const tier = toNum(inp.tier);
    const price = toPosInt(inp.priceCents);
    const shares = toPosInt(inp.shares);
    const amount = price !== null && shares !== null ? price * shares : null;
    const filled = toNum(inp.filledCents);
    const details = {
      POD: contractOk ? contract.name + "（" + contract.code + "），舱位：" + POD_LABELS.VALUE_CRISIS + "。" : DASH,
      ANCHOR: contractOk ? contract.anchorThesis : DASH,
      FALSIFIERS: contractOk ? contract.falsifiers.map(function (f) { return f.id + " " + f.label; }).join("；") : DASH,
      TIER: (tier === 1 || tier === 2 || tier === 3 ? "第 " + tier + " 档" : "档位 " + DASH) +
        "，委托价 " + centsToYuanText(price) + " 元，" + (shares === null ? DASH : String(shares)) + " 股，约 " + centsToYuanText(amount) + " 元。",
      BUDGET: contractOk
        ? "契约预算 " + centsToYuanText(contract.budgetCents) + " 元。" +
          (filled !== null && filled >= 0 && amount !== null ? "已投入 " + centsToYuanText(filled) + " 元，本单成交后合计 " + centsToYuanText(filled + amount) + " 元。" : "")
        : DASH
    };
    return {
      cooldownSeconds: PRE_ORDER_COOLDOWN_SECONDS,
      contractOk: contractOk,
      blocked: !contractOk,
      reasons: reasons,
      items: CONTRACT_RECHECK_ITEMS.map(function (it) {
        return { id: it.id, question: it.question, detail: details[it.id] };
      })
    };
  }

  // =====================================================================
  // 十一、I 类 / II 类信号错误归因卡（GC-24，纯数据）
  // =====================================================================
  const SIGNAL_ERROR_TYPES = deepFreeze([
    {
      id: "TYPE_I",
      name: "I 类错误 · 假阳性",
      alias: "假突破",
      definition: "信号说可以买，实际没有走出行情。",
      example: "放量突破箱体上沿，次日又跌回箱内。",
      reminder: "量化高分只表示历史上相似形态上涨的次数更多，不代表这一次一定上涨。",
      handling: {
        SWING: "用价格止损认错：浮亏达到 6.5% 或跌破 0.98×MA20 即离场，单笔亏损有上限。",
        VALUE_CRISIS: "价值舱不按技术信号买入，假突破与它无关。它对应的错误是把价值陷阱当成错杀，由白名单、契约卡的证伪条件和 Type C 一票否决来拦。"
      }
    },
    {
      id: "TYPE_II",
      name: "II 类错误 · 漏判",
      alias: "黑天鹅错杀",
      definition: "信号说卖出或空仓，实际错过了好价格。",
      example: "流动性挤兑时均线全部转空，现金流稳定的公司被一并抛售，趋势系统只会提示破位清仓。",
      reminder: "均线破位只说明价格在跌，不说明企业变差；两件事要分开判断。",
      handling: {
        SWING: "波段舱接受这种漏判：破位就走，不在暴跌中接回；错过反弹是这套规则的已知成本。",
        VALUE_CRISIS: "价值舱专门处理这种情形：先做三级定性，确认是 Type A 或通过五问的 Type B 后，按三档金字塔分批买入，不看均线。"
      }
    }
  ]);

  return {
    VERSION: VERSION,

    // 双舱
    POD: POD,
    POD_LABELS: POD_LABELS,
    POD_RULES: POD_RULES,
    SWING_STOP_PCT: SWING_STOP_PCT,
    isValidPod: isValidPod,
    normalizePod: normalizePod,
    migrateHoldingsToPods: migrateHoldingsToPods,
    canRelabelPod: canRelabelPod,

    // 价值建仓契约卡
    CONTRACT_RULES: CONTRACT_RULES,
    createContract: createContract,
    editContract: editContract,
    lockContract: lockContract,
    amendContract: amendContract,
    verifyContract: verifyContract,
    isContractLocked: isContractLocked,
    canBuyValuePod: canBuyValuePod,

    // 异常阈值与三级定性
    CRISIS_THRESHOLDS: CRISIS_THRESHOLDS,
    detectCrisisTriggers: detectCrisisTriggers,
    TYPE_A_THRESHOLDS: TYPE_A_THRESHOLDS,
    TYPE_B_SCENARIOS: TYPE_B_SCENARIOS,
    TYPE_C_FLAGS: TYPE_C_FLAGS,
    TYPE_C_WARNING: TYPE_C_WARNING,
    FIVE_QUESTIONS: FIVE_QUESTIONS,
    FIVE_QUESTION_RULES: FIVE_QUESTION_RULES,
    scoreFiveQuestions: scoreFiveQuestions,
    triageCrisis: triageCrisis,

    // 金字塔
    PYRAMID_DEFAULTS: PYRAMID_DEFAULTS,
    getLotRule: getLotRule,
    maxSharesForBudget: maxSharesForBudget,
    buildPyramidPlan: buildPyramidPlan,
    nextPyramidAction: nextPyramidAction,

    // 价值舱退出
    VALUE_EXIT_RULES: VALUE_EXIT_RULES,
    evaluateValueExit: evaluateValueExit,

    // 指标熔断与恢复监测
    BREAKER_THRESHOLDS: BREAKER_THRESHOLDS,
    SHORT_CYCLE_OSCILLATORS: SHORT_CYCLE_OSCILLATORS,
    RECOVERY_THRESHOLDS: RECOVERY_THRESHOLDS,
    indicatorCircuitBreaker: indicatorCircuitBreaker,

    // 股东本位视图与下单复核
    PRE_ORDER_COOLDOWN_SECONDS: PRE_ORDER_COOLDOWN_SECONDS,
    CONTRACT_RECHECK_ITEMS: CONTRACT_RECHECK_ITEMS,
    buildShareholderView: buildShareholderView,
    preOrderCooldown: preOrderCooldown,
    buildPreOrderRecheck: buildPreOrderRecheck,

    // 信号错误归因卡
    SIGNAL_ERROR_TYPES: SIGNAL_ERROR_TYPES,

    // 工具
    sha256Hex: sha256Hex
  };
});
