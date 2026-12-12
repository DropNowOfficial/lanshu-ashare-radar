/* 观潮 · 云端静默模拟盘（纯计算、确定性、同构：边缘 Worker 与浏览器执行同一份代码）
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
