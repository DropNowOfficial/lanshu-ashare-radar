/* 观潮 · 决策内核（decision kernel）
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
    return t.d + "|" + closed.length + "|" + round2(t.c);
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
    return [Math.round(Number(h.shares || h.totalShares || 0)), Math.round(Number(h.availableShares === undefined ? h.shares || 0 : h.availableShares)), round2(Number(h.cost) || 0), lots.length, tail ? String(tail.type || "") + ":" + Number(tail.priceCents || 0) + ":" + Number(tail.shares || 0) : ""].join("/");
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
      hardStop: null, buyLow: null, buyHigh: null, t1TrimLow: null, t1TrimHigh: null, trimLow: null, trimHigh: null,
      ma5: null, ma20: null, ma50: null, atr14: null,
      trimLots: 0, addLots: 0, trimStage: 0, trimRatioPct: 0,
      actionHeadline: reason,
      addRuleText: "", trimRuleText: "", stopRuleText: "",
      cadence: { mode: "SWING", label: "波段", stopPct: null, t1Pct: null, atrPct: null, riskPerShare: null, waitLow: null, waitHigh: null, stopBasis: null, sizing: null },
    };
  }
  var levelMemo = {};
  /* 算一份决策。input：{code, name, quote:{px,pct}, bars, nowMs, barsCapturedMs?, holding, advisory}
   * 返回冻结的 Decision；同一 (code, 日线版本, 持仓) 下 levels 是同一个对象。 */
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
          : "已收盘日线只有 " + tradable.length + " 根，不足 " + MIN_CLOSED_BARS + " 根，买卖点与止损暂不出数。";
      return deepFreeze({ kernel: VERSION, id: id, code: code, name: name, kind: kind, status: "UNVERIFIED", reason: reason, barsVersion: version, px: px, pct: pct, levels: null, zone: "UNVERIFIED", zoneLabel: "日线未就绪 · 价位未核验", tone: "muted", plan: unverifiedPlan(input, px, reason) });
    }
    var lastClose = Number(tradable[tradable.length - 1].c);
    var stock = { code: code, name: name, px: px !== null ? px : lastClose, ret1: pct !== null ? pct : 0, isStStock: !!(input.flags && input.flags.st), isActiveInvestigation: !!(input.flags && input.flags.investigation), unlock_freeze: !!(input.flags && input.flags.unlockFreeze) };
    var plan = engine.computeUnifiedSwingPlan(stock, tradable, input.holding || null, input.advisory || null, { mode: "SWING", closedBarsOnly: true });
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
        ma10: ma10 === null ? null : round2(ma10),
        ma20: plan.ma20,
        ma50: plan.ma50,
        atr14: plan.atr14,
        riskR: plan.cadence ? plan.cadence.riskPerShare : null,
        lastClose: round2(lastClose),
        lastClosedDate: tradable[tradable.length - 1].d,
        bars: tradable.length,
      });
      levelMemo[memoKey] = levels;
    }
    var hasPx = px !== null;
    return deepFreeze({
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
      zone: hasPx ? plan.state : "UNVERIFIED",
      zoneLabel: hasPx ? plan.stateLabel : "没有现价 · 只给价位，不判断位置",
      tone: hasPx ? plan.badgeTone : "muted",
      plan: plan,
    });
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
    return { offerBars: offerBars, bars: barsOf, barsVersion: versionOf, decide: decideFor, has: function (c) { return !!book[c]; } };
  }

  var core = { VERSION: VERSION, MIN_CLOSED_BARS: MIN_CLOSED_BARS, beijing: beijing, settleMs: settleMs, tidyBars: tidyBars, closedBars: closedBars, barsVersion: barsVersion, sma: sma, instrumentKind: instrumentKind, holdingKey: holdingKey, decide: decide };
  var api = { VERSION: VERSION, core: core, createStore: createStore };

  /* ==== BROWSER ADAPTER ==== */
  /* 页面这一侧：视图只调 planFor / decisionFor / stopFor，不自己取日线、不自己算。
   * 日线从页面数据里「拉」：每次要决策时把页面当前手里的那份递给仓库，仓库只收更新的。
   * 这样页面上无论有几处在异步改写 stock_bars，都改不到价位。 */
  var pageStore = createStore();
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
    var now = Date.now();
    var seen = now;
    if (firstSeen) {
      // 这份数组第一次被看见的时刻，近似它被取到的时刻；只会偏早，偏早只会更保守
      if (firstSeen.has(bars)) seen = firstSeen.get(bars);
      else firstSeen.set(bars, now);
    }
    pageStore.offerBars(code, bars, { capturedMs: seen });
  }
  function ledgerHolding(code) {
    var st = pageState();
    var list = (st && st.holdings) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].code === code && Number(list[i].shares) > 0) return list[i];
    return null;
  }
  function advisoryFor(code) {
    var adv = root.LanShuRegimeAdvisor && root.LanShuRegimeAdvisor.STOCK_ADVISORY;
    return (adv && adv[code]) || null;
  }
  /* stock：页面上的行情对象 {code,name,px,ret1,…}；holding 不传 = 按账本，传 null = 按空仓 */
  function decisionFor(stock, holding, advisory) {
    stock = stock || {};
    var code = String(stock.code || "");
    pullBars(code);
    var st = pageState();
    var lq = st && st.liveQuotes && st.liveQuotes[code];
    var px = num(stock.px);
    return pageStore.decide({
      code: code,
      name: stock.name || code,
      quote: { px: px !== null && px > 0 ? px : null, pct: num(stock.ret1), live: !!(lq && !lq.isSeed) },
      nowMs: Date.now(),
      holding: holding === undefined ? ledgerHolding(code) : holding,
      advisory: advisory === undefined ? advisoryFor(code) : advisory,
      flags: { st: !!stock.isStStock, investigation: !!stock.isActiveInvestigation, unlockFreeze: !!stock.unlock_freeze },
    });
  }
  function planFor(stock, holding, advisory) {
    return decisionFor(stock, holding, advisory).plan;
  }
  function stopFor(stock, holding) {
    var d = decisionFor(stock, holding);
    return d.levels ? d.levels.stop : null;
  }
  function fmtStop(stock, holding) {
    var v = stopFor(stock, holding);
    return v === null ? "未核验" : Number(v).toFixed(2);
  }
  api.decisionFor = decisionFor;
  api.planFor = planFor;
  api.stopFor = stopFor;
  api.fmtStop = fmtStop;
  api.pageStore = pageStore;
  return api;
});
