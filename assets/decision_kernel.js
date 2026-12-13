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
