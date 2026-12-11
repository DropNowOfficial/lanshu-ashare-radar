/* 观潮 · 今晚简报
 * 美东晚上（北京开盘前）打开就能照着做的一页：每只持仓下一交易日的「如果…就…」、隔夜外盘传导、
 * 行业 ETF 收敛雷达、消息与盘面是否背离、保级线还剩多少。
 * 这里不取数、不算价位：价位和剧本全部来自 GuanChaoKernel，账户口径来自 GuanChaoV10.summary()。
 * 这一页只负责把同一份结论摆出来，所以它和图表页、条件单表不可能出现两个不同的数。 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.GuanChaoBrief = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : null, function (root) {
  "use strict";
  var doc = root && root.document;
  var WATCH_MAX = 6;
  function K() {
    return root.GuanChaoKernel || null;
  }
  function app() {
    return root.LanShuApp || null;
  }
  function num(v) {
    var x = Number(v);
    return v === null || v === undefined || v === "" || !isFinite(x) ? null : x;
  }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pct(v, d) {
    var x = num(v);
    if (x === null) return "--";
    return (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toFixed(d === undefined ? 2 : d) + "%";
  }
  function yuan(v) {
    var x = num(v);
    if (x === null) return "--";
    return Math.round(x).toLocaleString("en-US");
  }
  function sideOf(v) {
    var x = num(v);
    return x === null || x === 0 ? "flat" : x > 0 ? "up" : "down";
  }
  /* 北京时段 → 美东钟点（冬令时差 13 小时，夏令时差 12 小时）。"09:30–10:00" → "20:30–21:00" */
  function etRange(bj, isDst) {
    return String(bj || "").replace(/(\d{2}):(\d{2})/g, function (_m, h, m) {
      var hh = (Number(h) - (isDst ? 12 : 13) + 24) % 24;
      return (hh < 10 ? "0" : "") + hh + ":" + m;
    });
  }
  function stockOf(code, name, sim, st) {
    var list = (sim && sim.stocks) || [];
    var q = st && st.liveQuotes && st.liveQuotes[code];
    /* 早先按代码接入的票，名字一栏存的就是代码：显示时用行情带回来的简称，账本不动。 */
    var quoteName = q && !q.isSeed && q.name && q.name !== code ? String(q.name) : "";
    for (var i = 0; i < list.length; i++)
      if (list[i] && list[i].code === code) {
        var row = list[i];
        return (!row.name || row.name === code) && quoteName ? Object.assign({}, row, { name: quoteName }) : row;
      }
    return { code: code, name: name && name !== code ? name : quoteName || name || code, px: q && !q.isSeed ? q.price : null, ret1: q && !q.isSeed ? q.pct : null };
  }
  function sparkOf(st, code, n) {
    var bars = st && st.data && st.data.stock_bars && st.data.stock_bars[code];
    if (!Array.isArray(bars) || bars.length < 5) return null;
    return bars.slice(-(n || 30)).map(function (b) {
      return Number(b.c);
    });
  }
  /* 一只票的卡片：剧本、生命周期、涨跌停事件、消息与盘面，全部取自内核的同一次决策。 */
  function cardFor(stock, holding, ctx) {
    var G = K();
    var core = G.core;
    var code = String(stock.code);
    var name = stock.name || code;
    var pod = holding && holding.pod === "VALUE_CRISIS" ? "VALUE_CRISIS" : "SWING";
    var d = G.decisionFor(stock, holding || null);
    var pb = core.playbook(d);
    var ev = d.event || null;
    if (ev && ev.state !== "NONE" && ev.state !== "UNVERIFIED") G.loadCatalysts(code);
    var nt = ev && ev.state !== "NONE" && ev.state !== "UNVERIFIED" ? G.newsTapeFor(stock) : null;
    var px = num(d.px);
    var cost = holding ? num(holding.cost) : null;
    var shares = holding ? Number(holding.shares) || 0 : 0;
    var kind = core.instrumentKind(code, name);
    var permitted = ctx.isPermitted ? ctx.isPermitted(code) : true;
    var fx = function (v) {
      return core.fmtPx(v, code, name);
    };
    var card = {
      code: code,
      name: name,
      kind: kind,
      pod: pod,
      held: !!holding,
      shares: shares,
      avail: holding ? Number(holding.availableShares) || 0 : 0,
      cost: cost,
      costText: cost === null ? "--" : fx(cost),
      px: px,
      pxText: px === null ? "--" : fx(px),
      pxLive: !!d.pxLive,
      /* 没取到实时行情时，行情列表给的是存档价：照实标出来，当日涨跌不显示。 */
      pxNote: d.pxLive || px === null ? "" : "存档价，实时行情没取到",
      pct: d.pxLive ? num(d.pct) : null,
      pnlPct: px !== null && cost ? ((px - cost) / cost) * 100 : null,
      pnlYuan: px !== null && cost ? (px - cost) * shares : null,
      status: pb.status,
      tag: pb.tag,
      title: pb.title,
      forSession: pb.forSession,
      lines: pb.lines,
      invalidation: pb.invalidation,
      basis: pb.basis,
      zoneLabel: d.zoneLabel || "",
      tone: d.tone || "muted",
      reason: d.reason || "",
      stop: d.levels ? d.levels.stop : null,
      stopText: d.levels ? fx(d.levels.stop) : "未核验",
      levels: d.levels || null,
      life: d.lifecycle || null,
      event: ev && ev.state !== "NONE" ? ev : null,
      news: nt,
      spark: sparkOf(ctx.st, code, 30),
      permitted: permitted,
      permitNote: permitted ? "" : "这个账本没开这个板块的交易权限：只看不下单。" + (/^68[89]/.test(code) ? "同方向可以用 588200 科创芯片ETF / 512480 半导体ETF。" : ""),
      value: null,
      /* 两行决策签名（为什么是现在 / 哪个价作废）：和上面的价位是同一次决策，文字由内核给；价值舱不走波段签名 */
      sig: null,
      techAlert: null,
    };
    if (pod !== "VALUE_CRISIS" && G.signatureFor) {
      var sg = G.signatureFor(stock, holding || null);
      if (sg) card.sig = { structure: sg.structure, whyNow: sg.whyNow, invalidationLine: sg.invalidationLine || "", headwindNote: sg.headwindNote || "", headwind: !!sg.headwind };
    }
    if (pod === "VALUE_CRISIS") {
      // 价值舱不走波段剧本：不设价格止损，卖出只看契约卡上的证伪条件。亏了的波段仓不能改标成价值舱。
      var c = ctx.summary && ctx.summary.contracts ? ctx.summary.contracts[code] : null;
      card.value = { locked: !!c, thesis: c ? c.thesis : "", falsifiers: c ? c.falsifiers : [], crisis: ctx.summary ? ctx.summary.crisis : null };
    }
    return card;
  }
  /* 今晚要做的事：每只波段持仓剧本里第一条要动手（卖 / 清）的线；价位未核验的持仓单列一条。价值舱不在这里。 */
  function todoFrom(vm) {
    var out = [];
    vm.holdings.forEach(function (c) {
      if (c.pod === "VALUE_CRISIS") return;
      if (c.status !== "OK") {
        out.push({ code: c.code, name: c.name, kind: "unverified", text: "价位未核验：" + (c.reason || "日线不足"), slot: null });
        return;
      }
      var first = null;
      for (var i = 0; i < c.lines.length; i++) if (/^(sell|exit)$/.test(c.lines[i].kind)) { first = c.lines[i]; break; }
      if (first) out.push({ code: c.code, name: c.name, kind: first.kind, text: first.when + " → " + first.then, slot: first.slot, hit: first.hit });
    });
    return out;
  }
  function build() {
    var G = K();
    var a = app();
    if (!G || !a || !a.getState) return null;
    var st = a.getState();
    var sim = a.getSim ? a.getSim() : null;
    var V = root.GuanChaoV10;
    var summary = null;
    try {
      summary = V && V.summary ? V.summary() : null;
    } catch (e) {
      summary = null;
    }
    var OS = root.GuanChaoAccountOS;
    var prof = V && V.getState ? V.getState().profile : null;
    var ctx = {
      st: st,
      summary: summary,
      isPermitted: function (code) {
        try {
          return !(OS && prof && OS.isPermitted(prof, code) === false);
        } catch (e) {
          return true;
        }
      },
    };
    var held = {};
    var holdings = (st.holdings || [])
      .filter(function (h) {
        return h && h.code && Number(h.shares) > 0;
      })
      .map(function (h) {
        held[h.code] = true;
        return cardFor(stockOf(h.code, h.name, sim, st), h, ctx);
      });
    var stars = [];
    try {
      stars = Array.from(st.stars || []);
    } catch (e) {}
    var watch = stars
      .filter(function (c) {
        return !held[c];
      })
      .slice(0, WATCH_MAX)
      .map(function (c) {
        return cardFor(stockOf(c, c, sim, st), null, ctx);
      });
    var lead = G.leadFor();
    /* 隔夜科技重挫时，被识别为科技 / 算力关联的持仓卡和观察卡各带一条点名警示；文字由内核给，底线用这张卡自己已核验的那个数 */
    if (lead && lead.tier && G.core.techAlertFor)
      holdings.concat(watch).forEach(function (c) {
        c.techAlert = G.core.techAlertFor(lead, { code: c.code }, c.status === "OK" && c.stop !== null && !c.value ? c.stopText : "");
      });
    var radar = G.squeezeBoard();
    var clk = summary ? summary.clock : null;
    var slots = {};
    Object.keys(G.core.SLOTS).forEach(function (k) {
      var s = G.core.SLOTS[k];
      slots[k] = { label: s.label, bj: s.bj, et: etRange(s.bj, !!(clk && clk.etDst)) };
    });
    var vm = {
      at: { bj: clk ? clk.bj : "", et: clk ? clk.et : "", etAbbr: clk ? clk.etAbbr : "", forSession: (holdings[0] || watch[0] || { forSession: "下一交易日" }).forSession || "下一交易日" },
      slots: slots,
      account: summary,
      holdings: holdings,
      watch: watch,
      lead: lead,
      radar: radar,
      divergences: holdings
        .concat(watch)
        .filter(function (c) {
          return c.event && c.news;
        })
        .map(function (c) {
          return { code: c.code, name: c.name, event: c.event, news: c.news };
        }),
    };
    vm.todo = todoFrom(vm);
    return vm;
  }

  /* ---------------- 小部件：各版式共用的图形，不带任何布局 ---------------- */
  function sparkSvg(vals, w, h, cls) {
    if (!vals || vals.length < 2) return "";
    var lo = Math.min.apply(null, vals),
      hi = Math.max.apply(null, vals);
    var span = hi - lo || 1;
    var pts = vals
      .map(function (v, i) {
        return ((i / (vals.length - 1)) * (w - 2) + 1).toFixed(1) + "," + (h - 1 - ((v - lo) / span) * (h - 2)).toFixed(1);
      })
      .join(" ");
    return '<svg class="gb-spark ' + (cls || "") + '" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }
  /* 进度条：value 在 [min,max] 里的位置，可带一个阈值刻度 */
  function meter(value, min, max, opts) {
    opts = opts || {};
    var v = num(value);
    var p = v === null ? 0 : Math.max(0, Math.min(1, (v - min) / (max - min || 1)));
    var mark = num(opts.mark);
    var mp = mark === null ? null : Math.max(0, Math.min(1, (mark - min) / (max - min || 1)));
    return (
      '<span class="gb-meter ' + (opts.cls || "") + '" role="img" aria-label="' + esc(opts.label || "") + '"><span class="gb-meter-fill" style="width:' + (p * 100).toFixed(1) + '%"></span>' +
      (mp === null ? "" : '<span class="gb-meter-mark" style="left:' + (mp * 100).toFixed(1) + '%"></span>') +
      "</span>"
    );
  }
  var TAG_TEXT = { RUNNER: "奔跑仓", SEALED: "涨停封板", BROKEN: "炸板", HOLD: "持有", TRIMMED: "已减仓", ENTRY: "新买入", WATCH: "观察", UNVERIFIED: "未核验" };
  var KIND_TEXT = { sell: "卖", exit: "清", hold: "拿", buy: "买", avoid: "不买" };
  var ui = { esc: esc, pct: pct, yuan: yuan, sideOf: sideOf, sparkSvg: sparkSvg, meter: meter, TAG_TEXT: TAG_TEXT, KIND_TEXT: KIND_TEXT, etRange: etRange };

  /* ---------------- 挂载：视图面板、定时刷新、点击 ---------------- */
  var renderer = null; // (vm, ui) → html；由版式文件注册
  var lastSig = "";
  function setRenderer(fn) {
    renderer = fn;
    lastSig = "";
    refresh(true);
  }
  function panel() {
    return doc ? doc.getElementById("viewBrief") : null;
  }
  function visible() {
    var p = panel();
    return !!p && p.classList.contains("active");
  }
  function refresh(force) {
    var p = panel();
    if (!p || !renderer) return;
    if (!force && !visible()) return;
    var G = K();
    if (G && G.loadRadar) G.loadRadar();
    var vm = build();
    if (!vm) return;
    var html = renderer(vm, ui);
    if (html === lastSig) return;
    lastSig = html;
    // 重画时保住已展开的抽屉和滚动位置
    var open = {};
    p.querySelectorAll("details[data-gb-key]").forEach(function (d) {
      if (d.open) open[d.getAttribute("data-gb-key")] = true;
    });
    var top = p.scrollTop;
    p.innerHTML = html;
    p.querySelectorAll("details[data-gb-key]").forEach(function (d) {
      if (open[d.getAttribute("data-gb-key")]) d.open = true;
    });
    p.scrollTop = top;
  }
  /* 任何带 data-gb-jump 的东西：一次点击直达这只票的完整图表 */
  function jump(code) {
    var a = app();
    if (!a) return;
    if (a.switchView) a.switchView("viewChart");
    if (a.resolveAndOpen) a.resolveAndOpen(code);
    else if (a.jumpTo) a.jumpTo(code);
  }
  function onClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-gb-jump],[data-gb-view]") : null;
    if (!t) return;
    var code = t.getAttribute("data-gb-jump");
    if (code) {
      e.preventDefault();
      jump(code);
      return;
    }
    var view = t.getAttribute("data-gb-view");
    if (view && app() && app().switchView) {
      e.preventDefault();
      app().switchView(view);
      var anchor = t.getAttribute("data-gb-anchor");
      var el = anchor ? doc.getElementById(anchor) : null;
      if (el && root.GuanChaoShell && root.GuanChaoShell.openDrawerFor) root.GuanChaoShell.openDrawerFor(el);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: "start" });
    }
  }
  function init() {
    var p = panel();
    if (!p || p.__gbInit) return;
    p.__gbInit = true;
    p.addEventListener("click", onClick);
    root.setInterval(function () {
      refresh(false);
    }, 3000);
    // 切回简报的那一刻就重画，不等下一次定时
    if (root.MutationObserver)
      new root.MutationObserver(function () {
        if (visible()) refresh(true);
      }).observe(p, { attributes: true, attributeFilter: ["class"] });
    refresh(true);
  }
  if (doc) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
    else init();
  }
  return { build: build, refresh: refresh, setRenderer: setRenderer, jump: jump, ui: ui, etRange: etRange, init: init };
});
