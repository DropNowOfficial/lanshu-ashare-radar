/* 观潮 · 免盯盘家庭四步决策与三问排雷扩展内核（挂载于 GuanChaoKernel.core） */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    var K = root.GuanChaoKernel || require("./decision_kernel.js");
    module.exports = factory(root, K);
  } else {
    factory(root, root.GuanChaoKernel);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root, K) {
  "use strict";
  if (!K || !K.core) return K;
  var core = K.core;
  var num = function (v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    var x = Number(v);
    return Number.isFinite(x) ? x : null;
  };
  var clip = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  var deepFreeze = function (o) {
    if (o && typeof o === "object" && !Object.isFrozen(o)) {
      Object.keys(o).forEach(function (k) { deepFreeze(o[k]); });
      Object.freeze(o);
    }
    return o;
  };
  var closedBars = core.closedBars;
  var sma = core.sma;
  var beijing = core.beijing;
  var priceDecimals = core.priceDecimals;
  var plainZh = core.plainZh;
  var MIN_CLOSED_BARS = core.MIN_CLOSED_BARS;

  // 修补「股份上市流通」（如限售股份上市流通提示性公告）漏检
  var origRiskAudit = core.riskAudit;
  var RX_SHARE_CIRC = /(?:限售股|股份).*上市流通/;
  var RX_SHARE_DONE = /不减持|终止减持|提前终止|减持.{0,8}(实施完毕|完毕|完成|结果|届满)|解除限售.*完成/;
  function normalizeNoticesForUnlock(notices) {
    if (!Array.isArray(notices)) return notices;
    return notices.map(function (n) {
      if (!n || typeof n.title !== "string") return n;
      if (RX_SHARE_CIRC.test(n.title) && !RX_SHARE_DONE.test(n.title) && !/解禁|限售股.*上市流通/.test(n.title)) {
        return Object.assign({}, n, { title: n.title + "（限售股解禁上市流通）" });
      }
      return n;
    });
  }
  function riskAudit(input) {
    if (input && Array.isArray(input.notices)) {
      var patched = Object.assign({}, input, { notices: normalizeNoticesForUnlock(input.notices) });
      return origRiskAudit(patched);
    }
    return origRiskAudit(input);
  }
  core.riskAudit = riskAudit;

  var origCatalystTags = core.catalystTags;
  if (typeof origCatalystTags === "function") {
    core.catalystTags = function (items) {
      return origCatalystTags(normalizeNoticesForUnlock(items));
    };
  }

  // 双版本共享新开仓排雷锁（PE<0 / PE>180 / 60日翻倍爆炒退潮）：仅拦截新开仓与加仓，绝不误杀已持仓且未破止损位的老仓
  var origCoreDecide = core.decide;
  if (typeof origCoreDecide === "function") {
    core.decide = function (input, dep) {
      var d = origCoreDecide(input, dep);
      if (!d || d.status !== "OK" || d.buyLock || d.kind === "ETF" || !d.plan) return d;
      var inp = input || {};
      var decPe = inp.pe !== undefined && num(inp.pe) !== null ? num(inp.pe)
        : (inp.tape && num(inp.tape.pe) !== null ? num(inp.tape.pe)
        : (inp.quote && num(inp.quote.pe) !== null ? num(inp.quote.pe) : null));
      var closedB = closedBars(inp.bars, num(inp.nowMs) !== null ? num(inp.nowMs) : Date.now(), inp.barsCapturedMs);
      var tradB = closedB.filter(function (b) { return Number(b.v) > 0; });
      var lastC = tradB.length ? Number(tradB[tradB.length - 1].c) : (d.px || 0);
      var win60 = tradB.length >= 60 ? tradB.slice(-60) : tradB;
      var hi60 = win60.length ? Math.max.apply(null, win60.map(function (b) { return Number(b.h); })) : lastC;
      var lo60 = win60.length ? Math.min.apply(null, win60.map(function (b) { return Number(b.l); })) : lastC;
      var ratio60 = lo60 > 0 ? hi60 / lo60 : 1;
      var bubble60 = !d.plan.hasHolding && win60.length >= 20 && ((ratio60 >= 1.85 && lastC <= hi60 * 0.85) || ratio60 >= 2.0);
      if (!((decPe !== null && (decPe < 0 || decPe > 180)) || bubble60)) return d;
      var bWhy = decPe !== null && decPe < 0
        ? "滚动市盈率为负（主业亏损无盈利垫底），禁开新仓。"
        : decPe !== null && decPe > 180
          ? "滚动市盈率超 180 倍估值虚高，禁开新仓与加仓。"
          : "近 60 日翻倍爆炒后正在退潮，哪怕涨停也不追买。";
      var lock = deepFreeze({
        kind: "BUBBLE_FADE",
        short: decPe !== null && decPe < 0 ? "亏损排雷" : "泡沫退潮",
        zoneLabel: (decPe !== null && decPe < 0 ? "亏损排雷" : "估值虚高/爆炒退潮") + " · 不买",
        reason: bWhy
      });
      var holder = !!d.plan.hasHolding;
      var nextPlan = Object.assign({}, d.plan, {
        buyLock: lock,
        entryAllowed: false,
        addRuleText: (holder ? "加仓：" : "买入：") + lock.reason
      });
      delete nextPlan.addLots;
      delete nextPlan.buyLow;
      delete nextPlan.buyHigh;
      var nextZone = d.zone;
      var nextZoneLabel = d.zoneLabel;
      var nextTone = d.tone;
      if (d.plan.state === "DIP_BUY" || d.plan.state === "DIP_WATCH") {
        nextPlan.state = "BUY_LOCKED";
        nextPlan.stateLabel = lock.zoneLabel;
        nextPlan.badgeTone = "danger";
        nextPlan.actionHeadline = lock.reason + (holder ? "止损与减仓规则照旧。" : "");
        nextZone = "BUY_LOCKED";
        nextZoneLabel = lock.zoneLabel;
        nextTone = "danger";
      }
      var nextLevels = d.levels;
      if (nextLevels && (nextLevels.buyLow !== undefined || nextLevels.buyHigh !== undefined)) {
        nextLevels = Object.assign({}, nextLevels);
        delete nextLevels.buyLow;
        delete nextLevels.buyHigh;
        deepFreeze(nextLevels);
      }
      return deepFreeze(Object.assign({}, d, {
        buyLock: lock,
        zone: nextZone,
        zoneLabel: nextZoneLabel,
        tone: nextTone,
        levels: nextLevels,
        plan: deepFreeze(nextPlan)
      }));
    };
  }

  var origDecisionFor = K.decisionFor;
  if (typeof origDecisionFor === "function") {
    K.decisionFor = function (stock, holding, advisory) {
      var d = origDecisionFor(stock, holding, advisory);
      if (!d || d.status !== "OK" || d.buyLock || d.kind === "ETF" || !stock) return d;
      var stPe = num(stock.pe);
      if (stPe === null || !(stPe < 0 || stPe > 180)) return d;
      var lock = deepFreeze({
        kind: "BUBBLE_FADE",
        short: stPe < 0 ? "亏损排雷" : "泡沫退潮",
        zoneLabel: (stPe < 0 ? "亏损排雷" : "估值虚高(>180x)") + " · 不买",
        reason: stPe < 0 ? "滚动市盈率为负（主业亏损无盈利垫底），禁开新仓。" : "滚动市盈率超 180 倍估值虚高，禁开新仓与加仓。"
      });
      var holder = !!(d.plan && d.plan.hasHolding);
      var nextPlan = Object.assign({}, d.plan, {
        buyLock: lock,
        entryAllowed: false,
        addRuleText: (holder ? "加仓：" : "买入：") + lock.reason
      });
      delete nextPlan.addLots;
      delete nextPlan.buyLow;
      delete nextPlan.buyHigh;
      var nextZone = d.zone, nextZoneLabel = d.zoneLabel, nextTone = d.tone;
      if (d.plan && (d.plan.state === "DIP_BUY" || d.plan.state === "DIP_WATCH")) {
        nextPlan.state = "BUY_LOCKED";
        nextPlan.stateLabel = lock.zoneLabel;
        nextPlan.badgeTone = "danger";
        nextPlan.actionHeadline = lock.reason + (holder ? "止损与减仓规则照旧。" : "");
        nextZone = "BUY_LOCKED";
        nextZoneLabel = lock.zoneLabel;
        nextTone = "danger";
      }
      var nextLevels = d.levels;
      if (nextLevels && (nextLevels.buyLow !== undefined || nextLevels.buyHigh !== undefined)) {
        nextLevels = Object.assign({}, nextLevels);
        delete nextLevels.buyLow;
        delete nextLevels.buyHigh;
        deepFreeze(nextLevels);
      }
      return deepFreeze(Object.assign({}, d, {
        buyLock: lock,
        zone: nextZone,
        zoneLabel: nextZoneLabel,
        tone: nextTone,
        levels: nextLevels,
        plan: deepFreeze(nextPlan)
      }));
    };
  }

  var FAMILY_EXTRA_ZH = [
    [/\*ST|ST/gi, "风险警示"],
    [/dipCheck/gi, "回踩检查"],
    [/Rule\s*[AB]/gi, "历史规则"],
    [/RSI\s*14|RSI/gi, "强弱指标"],
    [/MACD/gi, "趋势指标"],
    [/KDJ/gi, "摆动指标"],
    [/CYQ/gi, "筹码峰"],
    [/USDCNH/gi, "离岸人民币"],
    [/LPR/gi, "贷款基准利率"],
    [/SOX/gi, "美国芯片指数"],
    [/KOSPI/gi, "韩国股市"],
    [/TTM/gi, "滚动"],
    [/\bPE\b/gi, "市盈率"],
    [/\bPB\b/gi, "市净率"],
    [/[A-Za-z]+/g, ""]
  ];
  function familySanitizeZh(text) {
    var out = plainZh(text);
    FAMILY_EXTRA_ZH.forEach(function (pair) {
      out = out.replace(pair[0], pair[1]);
    });
    return out.replace(/\(\s*\)|（\s*）/g, "").replace(/\s{2,}/g, " ").trim();
  }
  function familyRiskReasonsFromAudit(audit) {
    if (!audit || !Array.isArray(audit.dims)) return [];
    var out = [];
    audit.dims.forEach(function (d) {
      if (!d || d.state !== "FAIL") return;
      if (d.key === "regulatory" && d.severity === "danger") out.push("这家公司被挂了风险警示或正在立案调查，坚决不碰");
      else if (d.key === "valuation" && d.severity === "danger") {
        out.push(/亏损/.test(d.badge || "") ? "这家公司主业还在亏钱，没有盈利垫底，不碰" : "市盈率虚高泡沫太大，业绩稍微不及预期就会大跌，不碰");
      } else if (d.key === "guidance" && d.severity === "danger") out.push("最新业绩预告或财报出现亏损恶化信号，避开");
      else if (d.key === "unlock") out.push("近期有大额限售解禁或股东减持抛压，先避开");
    });
    return out;
  }
  function familyDecide(input, dep) {
    input = input || {};
    var engine = (dep && dep.engine) || root.SwingQuantEngine;
    var code = String(input.code || "");
    var name = familySanitizeZh(input.name || code) || code;
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var closed = closedBars(input.bars, nowMs, input.barsCapturedMs);
    var tradable = closed.filter(function (b) { return Number(b.v) > 0; });
    var marketClosed = Array.isArray(input.marketBars) ? closedBars(input.marketBars, nowMs) : null;
    var dp = priceDecimals(code, input.name);
    var audit = riskAudit({
      code: code,
      name: input.name || code,
      quote: input.tape || (input.quote && input.quote.pe !== undefined ? { price: input.quote.px, pe: input.quote.pe, name: input.name, isSeed: !input.quote.live } : null),
      notices: input.notices || null,
      catalysts: input.catalysts || null,
      flags: input.flags || null,
      advisory: input.advisory || null,
      regulatory: input.regulatory || null,
      divYield: input.divYield,
      nowMs: nowMs
    });
    var failReasons = familyRiskReasonsFromAudit(audit);
    var holdingDangerReasons = [];
    if (audit && Array.isArray(audit.dims)) {
      audit.dims.forEach(function (d) {
        if (d && d.state === "FAIL" && d.key === "regulatory" && d.severity === "danger") {
          holdingDangerReasons.push("这家公司被挂了风险警示或正在立案调查，坚决不留");
        }
      });
    }
    var runnerTrailLine = null;
    if (input.holding && typeof core.lifecycle === "function") {
      var life = core.lifecycle(input.holding);
      if (life && life.state === "RUNNER" && tradable.length >= 10) {
        var ma10Val = sma(tradable, 10);
        if (ma10Val !== null) runnerTrailLine = ma10Val;
      }
    }
    var livePxIn = num(input.px) !== null ? num(input.px) : num(input.quote && input.quote.px);
    var lastClose = livePxIn !== null && livePxIn > 0 ? livePxIn : (tradable.length ? Number(tradable[tradable.length - 1].c) : 0);
    var stock = {
      code: code,
      name: name,
      px: lastClose,
      close: lastClose,
      pe: input.pe !== undefined ? input.pe : (input.tape && input.tape.pe !== undefined ? input.tape.pe : (input.quote && input.quote.pe !== undefined ? input.quote.pe : null)),
      divYield: input.divYield,
      isStStock: !!(input.flags && input.flags.st) || /ST/i.test(String(input.name || "")),
      isActiveInvestigation: !!(input.flags && input.flags.investigation),
      unlock_freeze: !!(input.flags && input.flags.unlockFreeze)
    };
    if (!engine || !engine.computeFamilyPlan) {
      return deepFreeze({ status: "UNVERIFIED", code: code, name: name, light: "YELLOW", actionWord: "先不动", plainReason: "计算引擎未就绪，暂不出数" });
    }
    var plan = engine.computeFamilyPlan(stock, tradable, input.holding || null, input.advisory || null, {
      priceDecimals: dp,
      marketBars: marketClosed,
      stopBandPct: input.stopBandPct,
      capitalYuan: input.capitalYuan,
      starPermitted: input.starPermitted,
      commodityCrash: input.commodityCrash,
      isValueDividend: input.isValueDividend,
      isWeekClose: input.isWeekClose,
      barsSinceStopExit: input.barsSinceStopExit,
      riskFailReasons: failReasons,
      holdingDangerReasons: holdingDangerReasons,
      runnerTrailLine: runnerTrailLine
    });
    return deepFreeze(Object.assign({}, plan, {
      status: plan.state === "UNVERIFIED" ? "UNVERIFIED" : "OK",
      name: name,
      actionWord: familySanitizeZh(plan.actionWord),
      plainReason: familySanitizeZh(plan.plainReason),
      railLabel: familySanitizeZh(plan.railLabel),
      mineReasons: (plan.mineReasons || []).map(familySanitizeZh),
      lastClosedDate: tradable.length ? tradable[tradable.length - 1].d : ""
    }));
  }
  function familyMarketRegime(marketBars, nowMs) {
    var closed = Array.isArray(marketBars) ? closedBars(marketBars, nowMs === undefined ? Date.now() : nowMs) : [];
    if (closed.length < 20) {
      return { status: "UNVERIFIED", light: "YELLOW", lightText: "黄灯", targetCheng: 3, lastDate: "", plainState: "大盘收盘数据未核验，按防守姿态处理" };
    }
    var last = closed[closed.length - 1];
    var c = Number(last.c);
    var ma5 = sma(closed, 5);
    var ma10 = sma(closed, 10);
    var ma20 = sma(closed, 20);
    var prev20 = closed.length >= 21 ? closed.slice(-21, -1) : closed.slice(0, -1);
    var low20 = prev20.length ? Math.min.apply(null, prev20.map(function (b) { return Number(b.l); })) : 0;
    var high20 = prev20.length ? Math.max.apply(null, prev20.map(function (b) { return Number(b.h); })) : Infinity;
    if ((low20 > 0 && c < low20) || (c < ma20 && !(ma10 !== null && c >= ma10 && (ma5 === null || ma5 >= ma10)))) {
      return { status: "OK", light: "RED", lightText: "红灯", targetCheng: 3, lastDate: last.d, plainState: "大盘跌破均线防守位，处在休息防守期" };
    }
    if (c < ma20) {
      return { status: "OK", light: "YELLOW", lightText: "黄灯", targetCheng: 3, lastDate: last.d, plainState: "大盘还在二十日均线下方修复，只宜轻仓观察" };
    }
    if (prev20.length >= 20 && c >= high20) {
      return { status: "OK", light: "GREEN", lightText: "绿灯", targetCheng: 7, lastDate: last.d, plainState: "大盘突破近二十日高点走强，可按计划分批布局" };
    }
    return { status: "OK", light: "GREEN", lightText: "绿灯", targetCheng: 5, lastDate: last.d, plainState: "大盘站稳二十日均线上方，总仓位不超过五成按计划做" };
  }
  function familyPushGate(input) {
    input = input || {};
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var bj = beijing(nowMs);
    var dow = new Date(Number(nowMs) + 8 * 3600 * 1000).getUTCDay();
    var afterClose = bj.minutes >= 15 * 60 + 30;
    var isWeekday = dow >= 1 && dow <= 5;
    var isFriday = dow === 5;
    var redAlerts = Array.isArray(input.holdings) ? input.holdings.filter(function (h) { return h && h.light === "RED"; }).length : Number(input.redAlertCount || 0);
    var prevLight = input.prevMarketLight || null;
    var curLight = input.marketLight || "RED";
    var regimeChanged = Boolean(prevLight && prevLight !== curLight);
    var shouldPush = Boolean(isWeekday && afterClose && (redAlerts > 0 || regimeChanged || isFriday));
    var kind = !isWeekday ? "WEEKEND_SILENT" : !afterClose ? "INTRADAY_SILENT" : redAlerts > 0 ? "RED_ALERT" : regimeChanged ? "REGIME_SWITCH" : isFriday ? "FRIDAY_WEEKLY" : "WEEKDAY_SILENT";
    var reason = kind === "RED_ALERT"
      ? "持仓股收盘触发红灯底线或排雷警报，立即推送操作提醒"
      : kind === "REGIME_SWITCH"
        ? "市场总灯色发生切换，推送状态提醒"
        : kind === "FRIDAY_WEEKLY"
          ? "周五收盘后发送每周一次家庭周报"
          : !afterClose && isWeekday
            ? "盘中静默（已取消早盘与午盘推送，下午三点半收盘后统一验算）"
            : "今日无持仓红灯且状态未变，静默不打扰";
    return deepFreeze({
      shouldPush: shouldPush,
      kind: kind,
      reason: familySanitizeZh(reason),
      morningPush925: false,
      noonPush1130: false,
      batchTimeBj: "15:30",
      redAlertCount: redAlerts,
      regimeChanged: regimeChanged,
      isFridayClose: Boolean(isFriday && afterClose)
    });
  }
  function familyBrief(input, dep) {
    input = input || {};
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var mkt = familyMarketRegime(input.marketBars, nowMs);
    var stopBandPct = Math.round(Math.min(15, Math.max(12, Number(input.stopBandPct) > 0 ? Number(input.stopBandPct) * (Number(input.stopBandPct) < 1 ? 100 : 1) : 12)));
    var holdHorizon = "3 到 6 个月";
    var heldCards = (Array.isArray(input.holdings) ? input.holdings : []).map(function (h) {
      return h && h.mode === "FAMILY" ? h : familyDecide(Object.assign({}, h, {
        marketBars: input.marketBars,
        stopBandPct: stopBandPct / 100,
        capitalYuan: input.capitalYuan,
        starPermitted: input.starPermitted,
        nowMs: nowMs
      }), dep);
    });
    var candidateCards = (Array.isArray(input.candidates) ? input.candidates : []).map(function (c) {
      return c && c.mode === "FAMILY" ? c : familyDecide(Object.assign({}, c, {
        marketBars: input.marketBars,
        stopBandPct: stopBandPct / 100,
        capitalYuan: input.capitalYuan,
        starPermitted: input.starPermitted,
        nowMs: nowMs
      }), dep);
    });
    var lightOrder = { RED: 0, YELLOW: 1, GREEN: 2 };
    heldCards = heldCards.slice().sort(function (a, b) {
      var oa = lightOrder[a && a.light] !== undefined ? lightOrder[a.light] : 1;
      var ob = lightOrder[b && b.light] !== undefined ? lightOrder[b.light] : 1;
      return oa - ob;
    });
    var blacklist = candidateCards.filter(function (c) { return c.mineVeto || c.light === "RED"; });
    var steadyList = candidateCards.filter(function (c) { return !c.mineVeto && c.light !== "RED"; });
    var slowAccumulateList = steadyList.filter(function (c) { return c.rail === "VALUE_DIVIDEND"; });
    var trendSwingList = steadyList.filter(function (c) { return c.rail !== "VALUE_DIVIDEND"; });
    var redHeld = heldCards.filter(function (c) { return c.light === "RED"; });
    var push = familyPushGate({
      nowMs: nowMs,
      holdings: heldCards,
      marketLight: mkt.light,
      prevMarketLight: input.prevMarketLight || null
    });

    var headline;
    if (redHeld.length > 0) {
      var redNames = redHeld.slice(0, 2).map(function (c) { return c.name; }).join("、");
      headline = "今天大盘亮" + mkt.lightText + "，" + redNames + "收盘已破保护底线，明天开盘后从容卖出避险，今天不买新票。";
    } else if (mkt.light === "RED") {
      headline = "今天大盘亮红灯，您关掉炒股软件安心歇着，今天既不买新票也不卖老票。";
    } else if (mkt.light === "YELLOW") {
      var slowAcc = steadyList.filter(function (c) { return c.state === "SLOW_ACCUMULATE" && c.entryAllowed; });
      headline = slowAcc.length
        ? "今天大盘亮黄灯，老仓安心拿着，闲钱仅可对稳健分红股小步慢攒、其余不追。"
        : "今天大盘亮黄灯，手里持仓安心拿着观察，暂时不急着重仓买新票。";
    } else {
      headline = "今天大盘亮绿灯，手里好票继续慢拿，闲钱可按计划对过审好公司分批买进。";
    }
    headline = familySanitizeZh(headline);

    var lines = [];
    lines.push("【观潮收盘简报】" + headline);
    lines.push("· 闲钱怎么管：家里股票总仓位最多留 " + mkt.targetCheng + " 成，剩下的闲钱放稳健理财或国债逆回购吃利息。");
    if (heldCards.length > 0) {
      var hNames = heldCards.slice(0, 3).map(function (c) { return c.name; }).join("、");
      if (redHeld.length > 0) {
        var r0 = redHeld[0];
        lines.push("· 手里持仓（" + hNames + "）：其中" + r0.name + "收盘跌破退场底线（" + r0.plainReason + "），明天按纪律退出。");
      } else {
        var anySoft = heldCards.some(function (c) { return c.light === "YELLOW"; });
        lines.push("· 手里持仓（" + hNames + "）：" + (anySoft ? "只是跟着大盘走软，公司本身没坏，安心拿着、别急着补仓。" : "走势平稳健康，安心拿着不用折腾。"));
      }
    } else {
      lines.push("· 手里持仓：当前账户空仓防守中，没有需要操心割肉的持仓。");
    }
    lines.push("· 跌到哪真要跑：每只持仓与专业版共用同一条精确到分的收盘止损线，盘中晃动不用管，只有收盘跌破止损线才在次日卖出。");
    lines.push("· 打算拿多久：咱做的是慢波段，买进后按 " + holdHorizon + " 的账期拿，不天天折腾交手续费。");
    if (blacklist.length > 0) {
      var bNames = blacklist.slice(0, 3).map(function (c) { return c.name; }).join("、");
      lines.push("· 避雷黑名单：" + bNames + "这几家要么主业亏钱要么前期炒太疯或有解禁，哪怕涨停也千万别碰。");
    }
    if (steadyList.length > 0) {
      var sNames = steadyList.slice(0, 3).map(function (c) { return c.name; }).join("、");
      var hasSlow = steadyList.some(function (c) { return c.state === "SLOW_ACCUMULATE"; });
      lines.push("· 稳健备选（" + sNames + "）：赚钱稳、价格不贵，" + (mkt.light === "GREEN" ? "现在亮绿灯可分批慢买。" : hasSlow ? "弱市里可分两三周小步慢攒底仓，也可等绿灯再买。" : "先记在本子上，等转绿灯我再通知您分批买。"));
    }
    lines.push("· 下次提醒：平时没事绝不打扰您，只有周五收盘周报、手里票触底线或大盘变灯时我才发消息。");

    // 严格硬锁 <= 8 行且 0 英文缩写
    lines = lines.slice(0, 8).map(familySanitizeZh);

    var coreNumbers = [
      { value: mkt.targetCheng + " 成", label: "建议股票总仓位上限" },
      { value: "精确到分", label: "双版同源收盘止损" },
      { value: holdHorizon, label: "单笔计划持有周期" }
    ];

    return deepFreeze({
      status: "OK",
      asOfDate: mkt.lastDate,
      marketLight: mkt.light,
      marketLightText: mkt.lightText,
      marketPlainState: familySanitizeZh(mkt.plainState),
      headline: headline,
      coreNumbers: coreNumbers,
      lines: lines,
      text: lines.join("\n"),
      holdings: heldCards,
      steadyCandidates: steadyList,
      slowAccumulateCandidates: slowAccumulateList,
      trendSwingCandidates: trendSwingList,
      blacklist: blacklist,
      ballast: {
        targetCheng: mkt.targetCheng,
        safeCashCheng: Math.max(0, 10 - mkt.targetCheng),
        singleCapText: "一成半",
        maxDamageText: "百分之二",
        cooldownText: "十个交易日"
      },
      pushGate: push
    });
  }
  function familyThreeQuestions(input, dep) {
    input = input || {};
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var code = String(input.code || "");
    var cleanName = familySanitizeZh(input.name || code) || "待查标的";
    var audit = riskAudit({
      code: code,
      name: input.name || code,
      quote: input.tape || (input.pe !== undefined ? { price: input.px || 0, pe: input.pe, name: input.name, isSeed: false } : null),
      notices: input.notices || null,
      catalysts: input.catalysts || null,
      flags: input.flags || null,
      advisory: input.advisory || null,
      regulatory: input.regulatory || null,
      divYield: input.divYield,
      nowMs: nowMs
    });
    var dec = familyDecide(input, dep);
    var dimMap = {};
    (audit.dims || []).forEach(function (d) { dimMap[d.key] = d; });
    var regBad = (dimMap.regulatory && dimMap.regulatory.state === "FAIL" && dimMap.regulatory.severity === "danger") ||
      (dimMap.guidance && dimMap.guidance.state === "FAIL" && dimMap.guidance.severity === "danger") ||
      (input.pe !== null && input.pe !== undefined && isFinite(Number(input.pe)) && Number(input.pe) < 0) ||
      /ST/i.test(String(input.name || ""));
    var bubbleBad = (input.pe !== null && input.pe !== undefined && isFinite(Number(input.pe)) && Number(input.pe) > 180) ||
      (dec.mineReasons || []).some(function (r) { return /炒得太疯|虚高/.test(r); });
    var unlockBad = (dimMap.unlock && dimMap.unlock.state === "FAIL") ||
      Boolean(input.commodityCrash) ||
      Boolean(dec.entryVeto && /^68[89]/.test(code) && input.starPermitted === false) ||
      (dec.mineReasons || []).some(function (r) { return /解禁|减持|原材料|科创板/.test(r); });
    var qList = [
      {
        title: "第一问 · 账目与监管干不干净",
        pass: !regBad,
        verdict: regBad ? "红灯否决" : "绿灯通过",
        detail: regBad ? "存在主业亏损、业绩恶化或监管立案警示，直接一票否决" : "未见立案戴帽与主业亏损红线"
      },
      {
        title: "第二问 · 估值与涨幅有没有吹泡沫",
        pass: !bubbleBad,
        verdict: bubbleBad ? "红灯否决" : "绿灯通过",
        detail: bubbleBad ? "市盈率虚高或短期爆炒翻倍后正在退潮，哪怕涨停也不追" : "估值与近期波段位置未见极端泡沫"
      },
      {
        title: "第三问 · 近期有没有大额解禁或权限拦截",
        pass: !unlockBad,
        verdict: unlockBad ? "红灯否决" : "绿灯通过",
        detail: unlockBad ? (dec.mineReasons.filter(function (r) { return /解禁|减持|原材料|科创板/.test(r); })[0] || "近期存在限售股份上市流通、股东减持或账户权限限制，先避开") : "近期未见限售股份上市流通、大额减持或权限拦截"
      }
    ];
    return deepFreeze({
      code: code,
      name: cleanName,
      light: dec.light,
      actionWord: familySanitizeZh(dec.actionWord),
      railLabel: familySanitizeZh(dec.railLabel),
      hardStopText: familySanitizeZh(dec.hardStopText || "--"),
      plainReason: familySanitizeZh(dec.plainReason),
      mineVeto: Boolean(dec.mineVeto),
      entryVeto: Boolean(dec.entryVeto),
      questions: qList
    });
  }
  function replayFamilySwing(input, dep) {
    input = input || {};
    var engine = (dep && dep.engine) || root.SwingQuantEngine;
    var code = String(input.code || "");
    var name = String(input.name || code);
    var nowMs = num(input.nowMs);
    if (nowMs === null) nowMs = Date.now();
    var closed = closedBars(input.bars, nowMs, input.barsCapturedMs).filter(function (b) { return Number(b.v) > 0; });
    var marketClosed = Array.isArray(input.marketBars) ? closedBars(input.marketBars, nowMs) : null;
    if (!engine || closed.length < MIN_CLOSED_BARS) return deepFreeze({ status: "UNVERIFIED", code: code, trades: [] });
    var sideCost = 0.0015;
    var bandPct = clip(Number(input.stopBandPct) > 0 ? Number(input.stopBandPct) : 0.12, 0.12, 0.18);
    var cooldownBars = 10;
    var trades = [];
    var pos = null;
    var pendingSell = null;
    var pendingBuy = null;
    var coolUntil = -1;
    var isEtf = /^(51|56|58|159)/.test(code);
    for (var t = 50; t < closed.length; t++) {
      var bar = closed[t];
      var hist = closed.slice(0, t + 1);
      if (pendingBuy && !pos) {
        var sigIdx = pendingBuy.sigIdx;
        pendingBuy = null;
        var entryPx = Number(bar.o);
        var sigPlan = engine.computeFamilyPlan({ code: code, name: name, px: entryPx, pe: input.pe, divYield: input.divYield }, closed.slice(0, sigIdx + 1), { shares: 100, cost: entryPx }, null, { marketBars: marketClosed, stopBandPct: bandPct });
        if (!sigPlan.mineVeto && entryPx > sigPlan.hardStop) {
          pos = { sigDate: closed[sigIdx].d, entryDate: bar.d, entryIdx: t, entry: entryPx, hardStop: sigPlan.hardStop, left: 1, stage: 0, exits: [] };
        }
      } else if (pos && pendingSell && t > pos.entryIdx) {
        var frac = pendingSell.how === "all" ? pos.left : pos.left / 2;
        pos.exits.push({ date: bar.d, px: Number(bar.o), frac: frac, why: pendingSell.why });
        pos.left -= frac;
        if (pendingSell.how === "half") pos.stage += 1;
        var wasStop = pendingSell.why === "stop";
        pendingSell = null;
        if (pos.left <= 1e-9) {
          var net = 0;
          pos.exits.forEach(function (ex) {
            net += ex.frac * ((ex.px * (1 - sideCost)) / (pos.entry * (1 + sideCost)) - 1) * 100;
          });
          trades.push({ code: code, sigDate: pos.sigDate, entryDate: pos.entryDate, exitDate: bar.d, entry: pos.entry, hardStop: pos.hardStop, exits: pos.exits, open: false, netRetPct: Math.round(net * 100) / 100, why: pos.exits[pos.exits.length - 1].why });
          if (wasStop) coolUntil = t + cooldownBars;
          pos = null;
        }
      }
      if (pos && !pendingSell) {
        var c = Number(bar.c);
        var ma10 = sma(hist, 10);
        if (c < pos.hardStop) pendingSell = { how: "all", why: "stop" };
        else if (pos.left <= 0.5 + 1e-9 && ma10 !== null && c < ma10) pendingSell = { how: "all", why: "trail" };
        else if (pos.left > 0.25 + 1e-9 && c >= pos.entry * (1 + (pos.stage + 1) * 0.15)) pendingSell = { how: "half", why: "trim" };
      } else if (!pos && !pendingBuy && t > coolUntil) {
        var fp = engine.computeFamilyPlan({ code: code, name: name, px: Number(bar.c), pe: input.pe, divYield: input.divYield }, hist, null, null, {
          marketBars: marketClosed,
          stopBandPct: bandPct,
          isValueDividend: input.isValueDividend,
          barsSinceStopExit: coolUntil >= 0 ? (t - (coolUntil - cooldownBars)) : null
        });
        if ((fp.state === "FAMILY_BUY_ZONE" || fp.state === "SLOW_ACCUMULATE") && !fp.mineVeto) {
          pendingBuy = { sigIdx: t };
        }
      }
    }
    if (pos) {
      var lastC = Number(closed[closed.length - 1].c);
      var mtm = 0;
      pos.exits.forEach(function (ex) {
        mtm += ex.frac * ((ex.px * (1 - sideCost)) / (pos.entry * (1 + sideCost)) - 1) * 100;
      });
      mtm += pos.left * ((lastC * (1 - sideCost)) / (pos.entry * (1 + sideCost)) - 1) * 100;
      trades.push({ code: code, sigDate: pos.sigDate, entryDate: pos.entryDate, exitDate: null, entry: pos.entry, hardStop: pos.hardStop, exits: pos.exits, open: true, netRetPct: Math.round(mtm * 100) / 100, why: "open" });
    }
    return deepFreeze({ status: "OK", code: code, stopBandPct: Math.round(bandPct * 100), cooldownBars: cooldownBars, isEtf: isEtf, trades: trades });
  }


  core.familySanitizeZh = familySanitizeZh;
  core.familyDecide = familyDecide;
  core.familyMarketRegime = familyMarketRegime;
  core.familyPushGate = familyPushGate;
  core.familyBrief = familyBrief;
  core.familyThreeQuestions = familyThreeQuestions;
  core.replayFamilySwing = replayFamilySwing;
  return K;
});
