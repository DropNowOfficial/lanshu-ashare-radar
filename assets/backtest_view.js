/* 观潮 V10.2 · 回测页
 *
 * 两件事：
 *   1. 净值曲线的坐标不再写死。数据是 100 基准还是 1 基准自己认，纵轴按真实的最高最低留边，
 *      0% 那条线永远在图里。修之前的坐标写死在 0.68~1.09，而数据是 100 基准，整条线画在画布外五万像素处。
 *   2. 顶部一个开关：看「当前这只票」按内核规则逐日回放，还是看「全池组合」的总回测。
 *      单股回放的买卖规则不在这里——全部来自 GuanChaoKernel.replayFor（T+1、来回 0.30%、只用当天及以前的日线）。
 *
 * 本文件只管画图和排版，不算任何价位。
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.GuanChaoBacktest = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  /* ---------- 纯函数：坐标 ---------- */
  function finite(v) {
    return typeof v === "number" && isFinite(v);
  }
  /* 把净值序列换成「相对起点的涨跌百分比」。起点在 100 附近就是 100 基准，在 1 附近就是 1 基准。 */
  function normalizeCurves(curves) {
    var empty = { base: null, series: {}, min: null, max: null };
    if (!curves || typeof curves !== "object") return empty;
    var keys = Object.keys(curves).filter(function (k) {
      return Array.isArray(curves[k]) && curves[k].some(finite);
    });
    if (!keys.length) return empty;
    var firsts = keys
      .map(function (k) {
        for (var i = 0; i < curves[k].length; i++) if (finite(curves[k][i])) return curves[k][i];
        return NaN;
      })
      .filter(function (v) {
        return v > 0;
      })
      .sort(function (a, b) {
        return a - b;
      });
    if (!firsts.length) return empty;
    var base = firsts[Math.floor(firsts.length / 2)] > 10 ? 100 : 1;
    var series = {};
    var min = Infinity;
    var max = -Infinity;
    keys.forEach(function (k) {
      series[k] = curves[k].map(function (v) {
        if (!finite(v)) return null;
        var p = ((v - base) / base) * 100;
        if (p < min) min = p;
        if (p > max) max = p;
        return p;
      });
    });
    return { base: base, series: series, min: min, max: max };
  }
  /* 纵轴：真实范围上下各留 8%，并且一定把 0% 包进来 */
  function scale(min, max, top, bottom) {
    var lo = Math.min(finite(min) ? min : 0, 0);
    var hi = Math.max(finite(max) ? max : 0, 0);
    var pad = (hi - lo) * 0.08;
    if (!(pad > 0)) pad = 1;
    lo -= pad;
    hi += pad;
    var span = hi - lo;
    return {
      lo: lo,
      hi: hi,
      y: function (v) {
        return top + ((hi - v) / span) * (bottom - top);
      },
    };
  }
  /* 几条整数刻度，0 一定在里面 */
  function ticks(lo, hi) {
    var span = hi - lo;
    if (!(span > 0)) return [0];
    var pow = Math.pow(10, Math.floor(Math.log(span / 5) / Math.LN10));
    var cands = [1, 2, 2.5, 5, 10, 20, 25, 50];
    var best = null;
    for (var i = 0; i < cands.length; i++) {
      var step = cands[i] * pow;
      var out = [];
      for (var k = Math.ceil(lo / step - 1e-9); k * step <= hi + 1e-9; k++) out.push(Math.round(k * step * 1e6) / 1e6 + 0);
      if (out.length >= 3 && out.length <= 8) {
        if (!best || Math.abs(out.length - 5) < Math.abs(best.length - 5)) best = out;
      }
    }
    return best || [0];
  }
  /* 横轴日期：均匀取几个，首尾必有 */
  function dateTicks(dates, count) {
    var n = Array.isArray(dates) ? dates.length : 0;
    if (!n) return [];
    var m = Math.max(2, Math.min(count || 5, n));
    var out = [];
    var seen = {};
    for (var k = 0; k < m; k++) {
      var i = n === 1 ? 0 : Math.round((k * (n - 1)) / (m - 1));
      if (seen[i]) continue;
      seen[i] = true;
      out.push({ i: i, label: String(dates[i]).slice(5) });
    }
    return out;
  }
  function pct(v, dp) {
    if (!finite(v)) return "--";
    return (v > 0 ? "+" : "") + v.toFixed(dp === undefined ? 2 : dp) + "%";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // 冻结组合的名称、范围和日期跟随档案本身，不能读实时观察池。
  function frozenScope(ds) {
    var bt = ds && ds.backtest_34;
    var dates = bt && bt.equity_dates;
    if (!dates || !dates.length) return { title: "冻结组合 · 范围未核验", label: "历史组合未核验" };
    return { title: "冻结组合 · 34 股", label: "历史组合 · 34 股 / 19 行业 · " + dates[0] + " 至 " + dates[dates.length-1] };
  }
  var core = { frozenScope: frozenScope, normalizeCurves: normalizeCurves, scale: scale, ticks: ticks, dateTicks: dateTicks, pct: pct };
  var api = { core: core };
  if (!root || !root.document) return api;

  /* ---------- 页面 ---------- */
  var doc = root.document;
  var MODE_KEY = "guanchao_bt_mode";
  var state = { mode: "stock", hover: null, model: null, geo: null, memoKey: "", memo: null, retry: 0, timer: null, bound: false };
  try {
    var saved = root.localStorage.getItem(MODE_KEY);
    if (saved === "pool" || saved === "stock") state.mode = saved;
  } catch (_e) {}
  function $(id) {
    return doc.getElementById(id);
  }
  function app() {
    return root.LanShuApp || null;
  }
  function pageState() {
    var a = app();
    return a && a.getState ? a.getState() : null;
  }
  function cssVar(name, fallback) {
    var v = root.getComputedStyle(doc.documentElement).getPropertyValue(name);
    return (v && v.trim()) || fallback;
  }
  function activeStock() {
    var st = pageState();
    if (!st) return null;
    var code = st.selectedStock || st.activeCode || "";
    if (!/^\d{6}$/.test(code)) return null;
    var list = (st.data && st.data.watchlist) || [];
    var hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].code === code) hit = list[i];
    var q = st.liveQuotes && st.liveQuotes[code];
    return { code: code, name: (hit && hit.name) || (q && q.name) || code };
  }
  function poolModel() {
    var st = pageState();
    var bt = st && st.data && st.data.backtest_34;
    if (!bt) return null;
    var N = normalizeCurves(bt.equity_curves);
    if (N.base === null) return null;
    var dates = bt.equity_dates || [];
    var oos = String(bt.window_oos || "").slice(0, 10);
    var from = oos
      ? dates.findIndex(function (d) {
          return d >= oos;
        })
      : -1;
    var defs = [
      { key: "rule_a", label: "箱体低吸（内核在用的规则）", color: cssVar("--celadon", "#2e7d6b"), width: 2.2 },
      { key: "rule_b", label: "旧版 B · 下跌硬接（反面纪律对照）", color: cssVar("--ochre", "#b7791f"), width: 1.3 },
      { key: "rule_c", label: "反面纪律对照：追高", color: cssVar("--cinnabar", "#c0392b"), width: 1.3 },
      { key: "sse", label: "上证综指（什么都不做）", color: cssVar("--ink", "#222"), width: 1.3, dash: [4, 3] },
    ];
    var series = defs
      .filter(function (d) {
        return N.series[d.key];
      })
      .map(function (d) {
        return Object.assign({}, d, { values: N.series[d.key] });
      });
    return { kind: "pool", dates: dates, series: series, min: N.min, max: N.max, bands: from >= 0 ? [{ from: from, to: dates.length - 1, label: "冻结样本外" }] : [], markers: [], oosStart: from >= 0 ? dates[from] : "" };
  }
  function replayOf(stock) {
    var K = root.GuanChaoKernel;
    var st = pageState();
    if (!K || !K.replayFor || !stock) return null;
    var bars = (st && st.data && st.data.stock_bars && st.data.stock_bars[stock.code]) || [];
    var last = bars.length ? bars[bars.length - 1] : null;
    var key = stock.code + "|" + JSON.stringify([bars, st && st.data && st.data.sse_bars]) + "|" + new Date().toDateString();
    if (state.memoKey !== key) {
      state.memoKey = key;
      state.memo = K.replayFor(stock);
    }
    return state.memo;
  }
  function stockModel(rep) {
    if (!rep || rep.status !== "OK" || !rep.curve.length) return null;
    var dates = rep.curve.map(function (p) {
      return p.d;
    });
    var strat = rep.curve.map(function (p) {
      return p.strat;
    });
    var hold = rep.curve.map(function (p) {
      return p.hold;
    });
    var all = strat.concat(hold);
    var bands = [];
    var open = -1;
    rep.curve.forEach(function (p, i) {
      if (p.inPos && open < 0) open = i;
      if (!p.inPos && open >= 0) {
        bands.push({ from: open, to: i, label: "" });
        open = -1;
      }
    });
    if (open >= 0) bands.push({ from: open, to: rep.curve.length - 1, label: "" });
    var idx = {};
    dates.forEach(function (d, i) {
      idx[d] = i;
    });
    var markers = [];
    rep.trades.forEach(function (t) {
      if (idx[t.entryDate] !== undefined) markers.push({ i: idx[t.entryDate], buy: true });
      t.exits.forEach(function (x) {
        if (idx[x.date] !== undefined) markers.push({ i: idx[x.date], buy: false });
      });
    });
    return {
      kind: "stock",
      dates: dates,
      series: [
        { key: "strat", label: "照内核规则买卖（扣费后）", color: cssVar("--celadon", "#2e7d6b"), width: 2.2, values: strat },
        { key: "hold", label: "一直拿着不动", color: cssVar("--ink", "#222"), width: 1.3, dash: [4, 3], values: hold },
      ],
      min: Math.min.apply(null, all),
      max: Math.max.apply(null, all),
      bands: bands,
      markers: markers,
    };
  }

  function draw() {
    var cv = $("equityCanvas");
    var m = state.model;
    if (!cv) return;
    var box = cv.parentElement.getBoundingClientRect();
    var dpr = root.devicePixelRatio || 1;
    var W = Math.max(260, box.width);
    var H = Math.max(200, box.height);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    var g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    var ink3 = cssVar("--ink-3", "#777");
    var rule = cssVar("--rule", "#ddd");
    g.font = '12px "JetBrains Mono", Consolas, monospace';
    if (!m || !m.dates.length) {
      state.geo = null;
      g.fillStyle = ink3;
      g.textAlign = "center";
      g.fillText("没有可画的曲线（未核验）", W / 2, H / 2);
      g.textAlign = "left";
      return;
    }
    var L = 10,
      R = 54,
      T = 14,
      B = 26;
    var pw = W - L - R;
    var n = m.dates.length;
    var x = function (i) {
      return L + (n > 1 ? i / (n - 1) : 0.5) * pw;
    };
    var sc = scale(m.min, m.max, T, H - B);
    state.geo = { L: L, pw: pw, n: n, W: W };
    // 阴影：冻结样本外 / 持仓中的日子
    g.fillStyle = cssVar("--recess", "#f1efe8");
    m.bands.forEach(function (b) {
      var x0 = x(b.from);
      var x1 = Math.max(x(b.to), x0 + 2);
      g.fillRect(x0, T, x1 - x0, H - B - T);
    });
    m.bands.forEach(function (b) {
      if (!b.label) return;
      g.fillStyle = ink3;
      g.fillText(b.label, Math.min(x(b.from) + 6, W - R - 78), T + 13);
    });
    // 横向刻度线与右侧百分比
    ticks(sc.lo, sc.hi).forEach(function (t) {
      var y = Math.round(sc.y(t)) + 0.5;
      g.strokeStyle = t === 0 ? ink3 : rule;
      g.lineWidth = 1;
      g.setLineDash(t === 0 ? [] : [2, 3]);
      g.beginPath();
      g.moveTo(L, y);
      g.lineTo(W - R, y);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = ink3;
      g.fillText((t > 0 ? "+" : "") + t + "%", W - R + 6, y + 4);
    });
    // 日期
    dateTicks(m.dates, W < 520 ? 3 : 5).forEach(function (d, k, arr) {
      g.fillStyle = ink3;
      g.textAlign = k === 0 ? "left" : k === arr.length - 1 ? "right" : "center";
      g.fillText(d.label, x(d.i), H - 8);
    });
    g.textAlign = "left";
    // 曲线：主线最后画，压在最上面
    m.series
      .slice()
      .sort(function (a, b) {
        return a.width - b.width;
      })
      .forEach(function (s) {
        g.save();
        g.strokeStyle = s.color;
        g.lineWidth = s.width;
        g.lineJoin = "round";
        if (s.dash) g.setLineDash(s.dash);
        g.beginPath();
        var pen = false;
        s.values.forEach(function (v, i) {
          if (!finite(v)) {
            pen = false;
            return;
          }
          if (pen) g.lineTo(x(i), sc.y(v));
          else g.moveTo(x(i), sc.y(v));
          pen = true;
        });
        g.stroke();
        g.restore();
      });
    // 买卖点（单股回放）
    var main = m.series[0];
    m.markers.forEach(function (k) {
      var v = main.values[k.i];
      if (!finite(v)) return;
      var px = x(k.i);
      var py = sc.y(v);
      g.fillStyle = k.buy ? cssVar("--up", "#c0392b") : cssVar("--down", "#2e7d6b");
      g.beginPath();
      if (k.buy) {
        g.moveTo(px, py - 9);
        g.lineTo(px - 5, py - 1);
        g.lineTo(px + 5, py - 1);
      } else {
        g.moveTo(px, py + 9);
        g.lineTo(px - 5, py + 1);
        g.lineTo(px + 5, py + 1);
      }
      g.closePath();
      g.fill();
    });
    // 十字线
    if (state.hover !== null && state.hover >= 0 && state.hover < n) {
      var hx = Math.round(x(state.hover)) + 0.5;
      g.strokeStyle = ink3;
      g.lineWidth = 1;
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(hx, T);
      g.lineTo(hx, H - B);
      g.stroke();
      g.setLineDash([]);
      m.series.forEach(function (s) {
        var v = s.values[state.hover];
        if (!finite(v)) return;
        g.fillStyle = s.color;
        g.beginPath();
        g.arc(x(state.hover), sc.y(v), 3.5, 0, Math.PI * 2);
        g.fill();
      });
    }
  }
  function readout() {
    var el = $("btReadout");
    var m = state.model;
    if (!el) return;
    if (!m || !m.dates.length) {
      el.textContent = "";
      return;
    }
    var i = state.hover === null ? m.dates.length - 1 : state.hover;
    var head = state.hover === null ? "最新 " + m.dates[i] + "（把鼠标移到图上、手机上按住滑动，看任意一天）" : m.dates[i];
    el.innerHTML =
      '<b class="num">' +
      esc(head) +
      "</b>" +
      m.series
        .map(function (s) {
          var v = s.values[i];
          return '<span><i style="background:' + esc(s.color) + '"></i>' + esc(s.label.replace(/（.*?）/, "")) + ' <b class="num ' + (v > 0 ? "up" : v < 0 ? "down" : "") + '">' + pct(v) + "</b></span>";
        })
        .join("");
  }
  function legend() {
    var el = $("btLegend");
    var m = state.model;
    if (!el) return;
    el.innerHTML = !m
      ? ""
      : m.series
          .map(function (s) {
            return '<span><i class="' + (s.dash ? "dash" : "") + '" style="' + (s.dash ? "border-top-color:" : "background:") + esc(s.color) + '"></i>' + esc(s.label) + "</span>";
          })
          .join("") + (m.kind === "stock" ? '<span><i class="tri up"></i>买入</span><span><i class="tri down"></i>卖出</span><span><i class="band"></i>持仓中</span>' : '<span><i class="band"></i>冻结样本外</span>');
  }
  function setText(id, t) {
    var el = $(id);
    if (el && el.textContent !== t) el.textContent = t;
  }
  function show(id, on) {
    var el = $(id);
    if (el) el.hidden = !on;
  }
  function stockTables(rep, stock) {
    var body = $("btStockStats");
    var rows = $("btStockTrades");
    if (!body || !rows) return;
    if (!rep || rep.status !== "OK") {
      body.innerHTML = '<tr><td colspan="2" class="muted">' + esc(rep ? rep.headline : "未核验：内核还没就绪。") + "</td></tr>";
      rows.innerHTML = '<tr><td colspan="7" class="muted">没有可回放的交易。</td></tr>';
      return;
    }
    var s = rep.stats;
    var cls = function (v) {
      return v > 0 ? "up" : v < 0 ? "down" : "";
    };
    var few = s.n > 0 && s.n < 15;
    body.innerHTML = [
      ["回放区间", rep.from + " ~ " + rep.to + "（" + rep.curve.length + " 个交易日）", ""],
      ["开仓 / 已平仓 / 未平仓", s.entries + " / " + s.n + " / " + s.open + " 笔", ""],
      ["已平仓盈亏比", s.payoff === null ? "—" : s.payoff.toFixed(2), ""],
      ["已平仓赚 / 亏", s.n ? s.wins + " 笔 / " + s.losses + " 笔" + (s.winRate !== null ? "，胜率 " + s.winRate.toFixed(1) + "%" : "") : "暂无平仓，胜率未定义", ""],
      ["净值收益（含持仓估值）", pct(s.totalRetPct), cls(s.totalRetPct)],
      ["同期一直拿着不动", pct(s.buyHoldPct), cls(s.buyHoldPct)],
      ["中途最深的坑（最大回撤）", pct(s.maxDdPct), cls(s.maxDdPct)],
      ["成交规则", "收盘出信号，第二天开盘成交（T+1）；每笔来回扣 " + (rep.friction * 100).toFixed(2) + "%", ""],
    ]
      .map(function (r) {
        return "<tr><td>" + esc(r[0]) + '</td><td class="r num ' + r[2] + '"><strong>' + esc(r[1]) + "</strong></td></tr>";
      })
      .join("");
    setText("btStockNote", (few ? "已平仓仅 " + s.n + " 笔。" : "") + (s.open ? "期末持仓按收盘价估值，无虚拟卖出，不计入胜率和盈亏比。" : ""));
    rows.innerHTML = rep.trades.length
      ? rep.trades
          .slice()
          .reverse()
          .map(function (t) {
            var outs = t.exits
              .map(function (x) {
                return '<div><span class="num">' + esc(x.date) + "</span> " + "卖" + Math.round(x.frac * 100) + '% @ <span class="num">' + Number(x.px).toFixed(2) + "</span></div>";
              })
              .join("");
            var why = t.exits
              .map(function (x) {
                return esc(x.reason);
              })
              .join("；");
            return (
              '<tr><td class="num">' +
              esc(t.sigDate) +
              '</td><td class="num">' +
              esc(t.entryDate) +
              '</td><td class="r num">' +
              Number(t.entryPx).toFixed(2) +
              '</td><td class="r num muted">' +
              Number(t.stop).toFixed(2) +
              "</td><td>" +
              (outs || "尚无卖出") +
              '<div class="muted">MAE ' + pct(t.mae) + ' · MFE ' + pct(t.mfe) + '</div>' +
              '</td><td class="r num"><strong class="' +
              cls(t.open ? t.valuation.retPct : t.netRetPct) +
              '">' +
              (t.open ? "估值 " + pct(t.valuation.retPct) : pct(t.netRetPct)) +
              "</strong>" +
              (t.open ? '<div class="muted">未走完</div>' : "") +
              '</td><td class="bt-why">' +
              (t.open ? why + " 余 " + Math.round(t.remaining * 100) + "% 按 " + t.valuation.px.toFixed(2) + " 估值" : why) +
              "</td></tr>"
            );
          })
          .join("")
      : '<tr><td colspan="7" class="muted">这段时间没有触发过买入信号，没有交易可列。</td></tr>';
    setText("btStockTradesTitle", stock.name + " " + stock.code + " · 逐笔回放（最近的在上）");
  }
  function scheduleRetry() {
    if (state.timer || state.retry >= 8) return;
    state.retry++;
    state.timer = root.setTimeout(function () {
      state.timer = null;
      render();
    }, 1200);
  }
  function syncModeButtons() {
    var wrap = $("btMode");
    if (!wrap) return;
    var st = pageState();
    var scope = frozenScope(st && st.data);
    Array.prototype.forEach.call(wrap.querySelectorAll("[data-bt-mode]"), function (b) {
      var on = b.getAttribute("data-bt-mode") === state.mode;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      if (b.getAttribute("data-bt-mode") === "pool") {
        var t = scope.title;
        if (b.textContent !== t) b.textContent = t;
      }
    });
  }
  function render() {
    var st = pageState();
    if (!st || st.activeView !== "viewBacktest" || st.elderMode) return;
    bind();
    syncModeButtons();
    var stock = activeStock();
    var isStock = state.mode === "stock";
    show("btPoolSide", !isStock);
    show("btPoolTrades", !isStock);
    show("btStockSide", isStock);
    show("btStockTradesCard", isStock);
    var prev = state.model;
    if (isStock) {
      var rep = stock ? replayOf(stock) : null;
      state.model = stockModel(rep);
      var label = stock ? stock.name + " " + stock.code : "还没选股票";
      setText("btCurveTitle", label + " · 单股逐日回放" + (rep && rep.to ? " · 截至 " + rep.to : ""));
      setText("btCurveTag", rep && rep.status === "OK" ? "规则 " + pct(rep.stats.totalRetPct) + " vs 拿着不动 " + pct(rep.stats.buyHoldPct) : "未核验");
      var tag = $("btCurveTag");
      if (tag) tag.className = "num " + (rep && rep.status === "OK" ? (rep.stats.totalRetPct >= rep.stats.buyHoldPct ? "celadon" : "ochre") : "muted");
      setText("btHeadline", !stock ? "先在左侧点一只股票（或在顶部搜索任意 A 股），这里就回放它最近 120 个交易日照规则做会怎样。" : rep ? rep.headline : "未核验：内核还没就绪。");
      setText(
        "btCallout",
        rep && rep.status === "OK"
          ? "灰色阴影是「手里有货」的日子，▲ 是买入、▼ 是卖出。这是把今天这套固定规则原样套回过去的回放，没有针对这只票调过任何参数；它告诉你规则在这只票上的脾气，不保证以后照样。"
          : "日线不够或没取到时不回放，也不拿别的数据凑。",
      );
      stockTables(rep, stock || { code: "", name: "" });
      if (stock && (!rep || rep.status !== "OK")) scheduleRetry();
      else state.retry = 0;
    } else {
      state.model = poolModel();
      var m = state.model;
      var a = m && m.series[0] ? m.series[0].values[m.series[0].values.length - 1] : null;
      var sse = m
        ? m.series.filter(function (s) {
            return s.key === "sse";
          })[0]
        : null;
      var b = sse ? sse.values[sse.values.length - 1] : null;
      setText("btCurveTitle", frozenScope((pageState() || {}).data).label);
      setText("btCurveTag", m ? "箱体低吸 " + pct(a) + " vs 上证 " + pct(b) : "未核验");
      var tg = $("btCurveTag");
      if (tg) tg.className = "num " + (m ? "celadon" : "muted");
      setText("btHeadline", m ? "冻结组合的箱体低吸收益 " + pct(a) + "，同期上证 " + pct(b) + "。旧版 B 用于对照下跌硬接，与全市场突破研究 B 分开统计。" : "未核验：回测数据没有加载。");
      setText("btCallout", m && m.oosStart ? "灰色阴影是「冻结样本外」：规则在 " + m.oosStart.slice(5) + " 之前就定死了，之后一个参数都没再改——这一段相当于没见过答案的真考试，比前面那段更值得信。" : "");
    }
    if (!prev || !state.model || prev.dates.length !== state.model.dates.length || prev.kind !== state.model.kind) state.hover = null;
    legend();
    draw();
    readout();
  }
  function setMode(mode) {
    if (mode !== "stock" && mode !== "pool") return;
    state.mode = mode;
    state.hover = null;
    state.retry = 0;
    try {
      root.localStorage.setItem(MODE_KEY, mode);
    } catch (_e) {}
    render();
  }
  function hoverAt(clientX) {
    var cv = $("equityCanvas");
    if (!cv || !state.geo) return;
    var r = cv.getBoundingClientRect();
    var rel = (clientX - r.left - state.geo.L) / state.geo.pw;
    var i = Math.round(rel * (state.geo.n - 1));
    i = Math.max(0, Math.min(state.geo.n - 1, i));
    if (i !== state.hover) {
      state.hover = i;
      draw();
      readout();
    }
  }
  function bind() {
    if (state.bound) return;
    var wrap = $("btMode");
    var cv = $("equityCanvas");
    if (!wrap || !cv) return;
    state.bound = true;
    wrap.addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("[data-bt-mode]") : null;
      if (b) setMode(b.getAttribute("data-bt-mode"));
    });
    cv.addEventListener("mousemove", function (e) {
      hoverAt(e.clientX);
    });
    cv.addEventListener("mouseleave", function () {
      state.hover = null;
      draw();
      readout();
    });
    var touch = function (e) {
      if (e.touches && e.touches[0]) hoverAt(e.touches[0].clientX);
    };
    cv.addEventListener("touchstart", touch, { passive: true });
    cv.addEventListener("touchmove", touch, { passive: true });
    root.addEventListener("resize", function () {
      var st = pageState();
      if (st && st.activeView === "viewBacktest") draw();
    });
    var a = app();
    if (a && a.onStockSelect)
      a.onStockSelect(function () {
        state.retry = 0;
        state.hover = null;
        root.requestAnimationFrame(render);
      });
  }
  api.render = render;
  api.setMode = setMode;
  api.mode = function () {
    return state.mode;
  };
  /* 回测页开着、又在看单股回放时，左侧点股票不跳走 */
  api.sticky = function () {
    var st = pageState();
    return !!st && st.activeView === "viewBacktest" && state.mode === "stock";
  };
  return api;
});
