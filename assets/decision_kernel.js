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
      hardStop: null, buyLow: null, buyHigh: null, t1TrimLow: null, t1TrimHigh: null, trimLow: null, trimHigh: null,
      ma5: null, ma20: null, ma50: null, atr14: null,
      trimLots: 0, addLots: 0, trimStage: 0, trimRatioPct: 0,
      actionHeadline: reason,
      addRuleText: "", trimRuleText: "", stopRuleText: "",
      cadence: { mode: "SWING", label: "波段", stopPct: null, t1Pct: null, atrPct: null, riskPerShare: null, waitLow: null, waitHigh: null, stopBasis: null, sizing: null },
    };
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
    p.addLots = 0;
    p.addRuleText = (holder ? "加仓：" : "买入：") + lock.reason;
    if (plan.state === "DIP_BUY") {
      p.state = "BUY_LOCKED";
      p.stateLabel = lock.zoneLabel;
      p.badgeTone = "danger";
      p.actionHeadline = "现价 " + Number(plan.px).toFixed(2) + " 元落在 MA20 买入区 " + Number(plan.buyLow).toFixed(2) + "~" + Number(plan.buyHigh).toFixed(2) + " 元内，但" + lock.reason + (holder ? "止损与减仓规则照旧。" : "");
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
  function playbook(decision) {
    var d = decision || {};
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
    basis.push("止损 " + fx(L.stop) + "、买入区 " + fx(L.buyLow) + "~" + fx(L.buyHigh) + (life.state === "RUNNER" ? "" : "、减仓位 " + fx(L.trim1Low)) + " 来自截至 " + L.lastClosedDate + " 的 " + L.bars + " 根已收盘日线（MA20 " + fx(L.ma20) + "，ATR14 " + fx(L.atr14) + "）。");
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
        add("buy", "收盘站回 " + fx(reclaim) + " 上方", "解除禁买；之后价格回到买入区 " + fx(L.buyLow) + "~" + fx(L.buyHigh) + " 且收盘站稳才买，买入后收盘跌破 " + fx(L.stop) + " 卖出。");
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
        if (d.buyLock) add("avoid", "价格回到 " + fx(L.buyLow) + "~" + fx(L.buyHigh), d.buyLock.short + "，当日不加仓。");
        else if (plan.addLots > 0 && plan.state !== "VETO_TRAP") add("buy", "回落到 " + fx(L.buyLow) + "~" + fx(L.buyHigh) + " 且收盘站稳", "可以加仓，最多 " + sh(plan.addLots) + "；价格在买入区下方时不补。");
      }
      invalidation = "收盘跌破 " + fx(L.stop) + "：这一轮结束。";
    } else {
      tag = "WATCH";
      if (plan.state === "VETO_TRAP") {
        title = "观察 · 不建仓（" + plan.stateLabel + "）";
        add("avoid", "价格在任何位置（买入区 " + fx(L.buyLow) + "~" + fx(L.buyHigh) + " 也一样）", "不建仓：" + plan.stateLabel + "。");
        invalidation = "风险项解除之前不看买点。";
      } else {
        title = "观察 · 买入区 " + fx(L.buyLow) + "–" + fx(L.buyHigh);
        var sealedNoPos = A && A.board === "SEALED" && A.band;
        if (sealedNoPos) {
          basis.push(day + " 收在涨停价 " + fx(A.c) + "：没有仓位就不追。");
          add("avoid", "开盘在 " + fx(A.c) + " 上方", "不追高，不挂买单。");
        }
        if (d.buyLock) add("avoid", "价格在 " + fx(L.buyLow) + "~" + fx(L.buyHigh), d.buyLock.short + "，不买。");
        else add("buy", "价格在 " + fx(L.buyLow) + "~" + fx(L.buyHigh) + " 且收盘站稳", (plan.addLots > 0 ? "分两笔买入，合计不超过 " + sh(plan.addLots) : "可以买入第一笔") + "；买入后收盘跌破 " + fx(L.stop) + " 卖出。", live && live.px !== null ? live.px >= L.buyLow && live.px <= L.buyHigh : null);
        add("avoid", "价格高于 " + fx(L.buyHigh), "不追，等回到买入区。", live && live.px !== null ? live.px > L.buyHigh : null);
        invalidation = "收盘跌破 " + fx(L.stop) + "：买入区作废，本轮不再考虑。";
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
  function bjShort(ms) {
    var d = new Date(ms + 8 * 3600 * 1000).toISOString();
    return d.slice(5, 10) + " " + d.slice(11, 16);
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
    var legs = LEAD_LEGS.map(function (L) {
      var it = byKey[L.key];
      var leg = { key: L.key, name: L.name, side: L.side, weight: L.w, chgPct: null, asOf: null, ageHours: null, used: false, note: "" };
      if (!it) return Object.assign(leg, { note: "未取到" });
      var chg = num(it.chgPct);
      var ms = typeof it.asOf === "string" ? Date.parse(it.asOf) : NaN;
      if (chg === null) return Object.assign(leg, { note: "没有涨跌幅，未核验" });
      leg.chgPct = chg;
      if (!isFinite(ms)) return Object.assign(leg, { note: "没有行情时间，未核验" });
      leg.asOf = bjShort(ms);
      leg.ageHours = Math.round(((nowMs - ms) / 3600000) * 10) / 10;
      if (leg.ageHours > LEAD.MAX_AGE_H || leg.ageHours < -1) return Object.assign(leg, { note: "已过期（" + Math.round(leg.ageHours) + " 小时前）" });
      leg.used = true;
      return leg;
    });
    var used = legs.filter(function (l) { return l.used; });
    var sox = used.filter(function (l) { return l.side === "US"; });
    var kr = used.filter(function (l) { return l.side === "KR"; });
    var res = { status: "UNVERIFIED", bias: null, score: null, label: "隔夜传导未核验", detail: "", tone: "muted", legs: legs, script: [], targets: ["588200", "512480"] };
    var out = function (o) {
      return deepFreeze(Object.assign(res, o));
    };
    if (!sox.length && kr.length < 2) {
      return out({ detail: items === null ? "隔夜外盘未取到，不给方向。" : "外盘数据不够用（" + legs.map(function (l) { return l.name + "：" + (l.used ? "可用" : l.note); }).join("；") + "），不给方向，未核验。" });
    }
    var wsum = function (ls) {
      var w = 0;
      var s = 0;
      ls.forEach(function (l) {
        w += l.weight;
        s += l.weight * l.chgPct;
      });
      return w ? s / w : null;
    };
    var score = Math.round(wsum(used) * 100) / 100;
    var us = wsum(sox);
    var korea = wsum(kr);
    var status = sox.length && kr.length >= 2 ? "OK" : "PARTIAL";
    var legTxt = used.map(function (l) { return l.name + " " + pc(l.chgPct) + "（" + l.asOf + "）"; }).join("、");
    var missTxt = "";
    if (status === "PARTIAL") missTxt = (!sox.length ? "美股半导体未取到；" : "") + (kr.length < 2 ? "韩国芯片" + legs.filter(function (l) { return l.side === "KR" && !l.used; }).map(function (l) { return l.name; }).join("、") + "未取到；" : "");
    var bias;
    var label;
    var tail;
    var tone = "muted";
    if (us !== null && korea !== null && us * korea < 0 && Math.abs(us) >= LEAD.TH && Math.abs(korea) >= LEAD.TH) {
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
    return out({ status: status, bias: bias, score: score, label: label, tone: tone, detail: legTxt + "。" + missTxt + tail, script: script });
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
    var plan = engine.computeUnifiedSwingPlan(stock, tradable, input.holding || null, input.advisory || null, { mode: "SWING", closedBarsOnly: true, priceDecimals: dp });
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
      });
      levelMemo[memoKey] = levels;
    }
    var trail = null;
    if (life.state === "RUNNER") {
      var line = levels.ma10 !== null && levels.ma10 > levels.stop ? levels.ma10 : levels.stop;
      trail = { line: line, basis: line === levels.stop ? (levels.stopBasis === "breakeven" ? "成本线" : "止损线") : "MA10" };
      if (plan.state !== "VETO_TRAP" && plan.state !== "STOP_BREACH") plan = applyRunner(plan, life, trail, dp);
    }
    if (lock) plan = applyBuyLock(plan, lock);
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

  var core = { SLOTS: SLOTS, VERSION: VERSION, MIN_CLOSED_BARS: MIN_CLOSED_BARS, beijing: beijing, settleMs: settleMs, tidyBars: tidyBars, closedBars: closedBars, barsVersion: barsVersion, sma: sma, instrumentKind: instrumentKind, priceDecimals: priceDecimals, fmtPx: fmtPx, holdingKey: holdingKey, decide: decide, riskAudit: riskAudit, limitEvent: limitEvent, newsTape: newsTape, fmtYuan: fmtYuan, LIFECYCLE: LIFECYCLE, lifecycleNext: lifecycleNext, lifecycle: lifecycle, limitPct: limitPct, playbook: playbook, elderNote: elderNote, plainZh: plainZh, squeeze: squeeze, squeezeTrack: squeezeTrack, overnightLead: overnightLead };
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
    /* 现价只认真实行情。行情列表里的 px 会被压力测试滑杆整体平移（假想价），
       所以有真实报价就直接用报价；没有报价又开着压力测试时，现价按"没有"处理。 */
    var live = !!(lq && !lq.isSeed && num(lq.price) !== null && num(lq.price) > 0);
    var shocked = !!(st && Number(st.shockPct));
    var px = live ? num(lq.price) : shocked ? null : num(stock.px);
    var pct = live ? num(lq.pct) : shocked ? null : num(stock.ret1);
    return pageStore.decide({
      barsNote: unadjustedOnly[code] ? "只取到未复权的备用日线（前复权日线没取到），买卖点与止损暂不出数。" : "",
      code: code,
      name: stock.name || code,
      quote: { px: px !== null && px > 0 ? px : null, pct: pct, live: live },
      tape: lq || null,
      catalysts: catCache[code] ? catCache[code].catalysts : null,
      nowMs: Date.now(),
      holding: holding === undefined ? ledgerHolding(code) : holding,
      advisory: advisory === undefined ? advisoryFor(code) : advisory,
      flags: { st: !!stock.isStStock, investigation: !!stock.isActiveInvestigation, unlockFreeze: !!stock.unlock_freeze },
    });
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
    return overnightLead({ items: radar.global ? radar.global.items : null, nowMs: now, etfQuotes: quotes });
  }
  api.loadRadar = loadRadar;
  api.squeezeBoard = squeezeBoard;
  api.leadFor = leadFor;
  api.RADAR_ETFS = RADAR_ETFS;
  api.riskFor = riskFor;
  api.loadCatalysts = loadCatalysts;
  api.catalystsFor = catalystsFor;
  api.apiBase = apiBase;
  api.decisionFor = decisionFor;
  api.eventFor = eventFor;
  api.playbookFor = playbookFor;
  api.elderNoteFor = elderNoteFor;
  api.newsTapeFor = newsTapeFor;
  api.planFor = planFor;
  api.stopFor = stopFor;
  api.fmtStop = fmtStop;
  api.pageStore = pageStore;
  return api;
});
