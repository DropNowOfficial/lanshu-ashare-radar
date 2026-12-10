!(function (t) {
  "use strict";
  var e = t.SwingQuantEngine;
  if (e) {
    var a = {
        knnCode: "",
        knnMaxDist: 0.85,
        activePresetId: "box_dip_cmf",
        customRules: [
          { factor: "RSV20", op: "<=", val: 0.35 },
          { factor: "CMF20", op: ">=", val: 0 },
          { factor: "WVMA20", op: "<=", val: 1.55 },
        ],
        sessionTrials: 1,
        boardCategory: "all",
        boardSelectedId: "all",
        boardQuery: "",
        riskFilter: "all",
        riskFocusCode: "",
      },
      n = {
        VERSION: "4.1.0",
        state: a,
        buildTacticalLines: g,
        renderOfficialSentimentPanels: S,
        renderRightRailSwingPlan: L,
        renderPortfolioWorkspaceCards: x,
        renderRiskCenterView: y,
        renderThemesAndAlertsView: w,
        renderQuantLabView: A,
        jumpToChartWithMode: F,
        init: E,
      };
    ((t.GuanChaoV400 = n),
      (t.LanShuV340 = n),
      "undefined" != typeof document &&
        ("loading" === document.readyState
          ? document.addEventListener("DOMContentLoaded", function () {
              setTimeout(E, 60);
            })
          : setTimeout(E, 60)));
  }
  function o(t) {
    return String(null == t ? "" : t).replace(/[&<>"']/g, function (t) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[t];
    });
  }
  function r(t, e) {
    if (null == t || !Number.isFinite(Number(t))) return "--";
    var a = Number(t);
    return (a > 0 ? "+" : "") + a.toFixed(2) + (e || "");
  }
  function i(t) {
    return null != t && Number.isFinite(Number(t)) ? (Number(t) > 0 ? "up" : Number(t) < 0 ? "down" : "muted") : "muted";
  }
  function s() {
    return t.LanShuApp && t.LanShuApp.getState ? t.LanShuApp.getState() : null;
  }
  function l() {
    return t.LanShuApp && t.LanShuApp.getSim ? t.LanShuApp.getSim() : null;
  }
  function d() {
    var e = s();
    return (e && e.data) || t.RAW_DATASET || { watchlist: [], stock_bars: {} };
  }
  function c() {
    return (t.LanShuRegimeAdvisor && t.LanShuRegimeAdvisor.STOCK_ADVISORY) || {};
  }
  function u() {
    var t = s(),
      e = t && Array.isArray(t.holdings) ? t.holdings : [],
      a = {};
    return (
      e.forEach(function (t) {
        t && t.code && (a[t.code] = t);
      }),
      a
    );
  }
  function p(t) {
    var a = s(),
      n = l(),
      o = d(),
      r = t || (a && (a.activeCode || a.selectedStock)) || "";
    if (!r) return null;
    if ((window.GuanChaoSymbols && window.GuanChaoSymbols.isIndexKey(r)) || "688121" === r) return null;
    var i =
      (n &&
        n.stocks &&
        n.stocks.find(function (t) {
          return t.code === r;
        })) ||
      (o.watchlist || []).find(function (t) {
        return t.code === r;
      });
    if (!i) return null;
    var p = (o.stock_bars && o.stock_bars[r]) || [],
      v = u(),
      g = c();
    return { stock: i, bars: p, holding: v[r] || null, advisory: g[r] || null, plan: window.GuanChaoKernel.planFor(i, v[r] || null, g[r] || null) };
  }
  function v(t, e, a, n) {
    if (!t.length) return t;
    var o = t.slice().sort(function (t, e) {
      return t.y - e.y;
    });
    o.forEach(function (t) {
      t.labelY = Math.max(e + 9, Math.min(a - 9, t.y));
    });
    for (var r = 0; r < 4; r++) {
      for (var i = 1; i < o.length; i++) {
        var s = o[i - 1].labelY + n - o[i].labelY;
        s > 0 && ((o[i - 1].labelY -= 0.5 * s), (o[i].labelY += 0.5 * s));
      }
      for (var l = 0; l < o.length; l++) o[l].labelY = Math.max(e + 9, Math.min(a - 9, o[l].labelY));
    }
    return o;
  }
  function g(t, e) {
    var a = [],
      n = "ROLLOVER_DEFENSE" === t.state,
      o = t.hasHolding ? (t.trimLots > 0 ? "减" + t.trimLots + "股" : "一手不拆") : t.cadence && "SWING" === t.cadence.mode ? "减一半" : "减3~4成",
      r = t.addLots > 0 ? "补" + t.addLots + "股" : "低吸区";
    (n
      ? a.push({
          key: "rebound_trim",
          price: t.reboundTrimLow,
          bandLow: t.reboundTrimLow,
          bandHigh: t.reboundTrimHigh,
          label: "▼ 反抽" + o + " " + t.reboundTrimLow.toFixed(2),
          title: "反抽" + o,
          shortLabel: "反抽减仓",
          color: "#C27D1A",
          bg: "rgba(194, 125, 26, 0.13)",
          pillBg: "#B57214",
          dash: [5, 3],
        })
      : (a.push({
          key: "t1_trim",
          price: t.t1TrimLow,
          bandLow: t.t1TrimLow,
          bandHigh: t.trimHigh,
          label: "▼ 获利" + o + " " + t.t1TrimLow.toFixed(2),
          title: "获利" + o,
          shortLabel: "T1获利减仓",
          color: "#C27D1A",
          bg: "rgba(194, 125, 26, 0.12)",
          pillBg: "#B57214",
          dash: [5, 3],
        }),
        t.trimLow > t.t1TrimLow + 0.18 * t.atr14 &&
          a.push({ key: "t2_trim", price: t.trimLow, label: "▼ 上沿止盈 " + t.trimLow.toFixed(2), title: "上沿止盈", shortLabel: "T2上沿止盈", color: "#9A5B13", pillBg: "#8B5110", dash: [3, 3] })),
      t.hasHolding &&
        Number.isFinite(t.costYuan) &&
        t.costYuan > 0 &&
        a.push({ key: "cost", price: t.costYuan, label: "● 持仓成本 " + t.costYuan.toFixed(2), title: "持仓成本", shortLabel: "持仓成本", color: "#2B5B84", pillBg: "#2B5B84", dash: [2, 2] }),
      "VETO_TRAP" !== t.state &&
        (n
          ? a.push({
              key: "ma5_confirm",
              price: t.ma5,
              label: "▲ 站回MA5企稳才补 " + t.ma5.toFixed(2),
              title: "站回MA5才补",
              shortLabel: "企稳回补线",
              color: "#23765A",
              pillBg: "#23765A",
              dash: [4, 3],
            })
          : a.push({
              key: "dip_buy",
              price: t.buyHigh,
              bandLow: t.buyLow,
              bandHigh: t.buyHigh,
              label: "▲ 低吸/" + r + " " + t.buyLow.toFixed(2) + "~" + t.buyHigh.toFixed(2),
              title: t.addLots > 0 ? "低吸" + r : "低吸区",
              shortLabel: "低吸补仓带",
              color: "#23765A",
              bg: "rgba(35, 118, 90, 0.11)",
              pillBg: "#1F6B52",
              dash: [5, 3],
            })),
      a.push({
        key: "hard_stop",
        price: t.hardStop,
        label: "✕ 破位割肉/止损 " + t.hardStop.toFixed(2),
        title: "破位止损",
        shortLabel: "破位割肉线",
        color: "#B83A2A",
        pillBg: "#B83A2A",
        dash: [6, 2, 2, 2],
      }));
    var i = Number(e) > 0 ? Number(e) : t.px;
    return (
      a.forEach(function (t) {
        t.distPct = i > 0 ? 100 * (t.price / i - 1) : 0;
      }),
      a
    );
  }
  function h(t, e, a, n, o) {
    (t.save(), (t.font = '600 12px "JetBrains Mono", "PingFang SC", sans-serif'));
    var r = Math.ceil(t.measureText(e).width) + 12,
      i = a - r,
      s = Math.round(n - 8);
    return (
      (t.fillStyle = o),
      (t.globalAlpha = 0.93),
      t.beginPath(),
      t.roundRect ? t.roundRect(i, s, r, 16, 3.5) : t.rect(i, s, r, 16),
      t.fill(),
      (t.globalAlpha = 1),
      (t.fillStyle = "#FAF8F3"),
      (t.textAlign = "left"),
      (t.textBaseline = "middle"),
      t.fillText(e, i + 6, s + 8 + 0.3),
      t.restore(),
      { left: i, right: a, y: n }
    );
  }
  function m(t) {
    var unv = t && t.plan && t.plan.unverified ? t.plan : null;
    unv && (t = null);
    var e = document.getElementById("gcChartActionBanner");
    if (e) {
      var a = s();
      if (t) {
        var n = t.plan,
          r = a && "minute" === a.chartMode,
          i =
            "ROLLOVER_DEFENSE" === n.state
              ? "反抽减仓 <strong>¥" + n.reboundTrimLow.toFixed(2) + "~" + n.reboundTrimHigh.toFixed(2) + "</strong>" + (n.hasHolding && n.trimLots > 0 ? " (减" + n.trimLots + "股)" : "")
              : "获利减仓 <strong>¥" + n.t1TrimLow.toFixed(2) + "~" + n.t1TrimHigh.toFixed(2) + "</strong>" + (n.hasHolding && n.trimLots > 0 ? " (减" + n.trimLots + "股)" : ""),
          l =
            "VETO_TRAP" === n.state
              ? "低吸位 <strong>风控禁入</strong>"
              : "ROLLOVER_DEFENSE" === n.state
                ? "回补条件 <strong>站回MA5(¥" + n.ma5.toFixed(2) + ")前禁盲补</strong>"
                : "低吸/补仓 <strong>¥" + n.buyLow.toFixed(2) + "~" + n.buyHigh.toFixed(2) + "</strong>" + (n.addLots > 0 ? " (整手" + n.addLots + "股)" : ""),
          d = n.hasHolding && n.costYuan ? '<span class="gc-tac-kv">持仓 <strong>' + n.totalShares + "股 @ ¥" + n.costYuan.toFixed(2) + "</strong></span>" : "",
          cad = n.cadence || {},
          sw = "SWING" === cad.mode,
          pctTxt = function (v) {
            return null === v || void 0 === v ? "--" : (v > 0 ? "+" : "") + Number(v).toFixed(1) + "%";
          };
        sw &&
          ((i = "减仓 <strong>¥" + n.t1TrimLow.toFixed(2) + "</strong> <em>" + pctTxt(cad.t1Pct) + "</em>" + (n.hasHolding ? (n.trimLots > 0 ? " (卖" + n.trimLots + "股)" : " (一手不拆)") : "")),
          "VETO_TRAP" !== n.state && (l = "买入区 <strong>¥" + n.buyLow.toFixed(2) + "~" + n.buyHigh.toFixed(2) + "</strong>" + (n.addLots > 0 ? " (最多" + n.addLots + "股)" : "")));
        var stopKv = (sw ? "止损 <strong>¥" : "破位割肉 <strong>¥") + n.hardStop.toFixed(2) + "</strong>" + (sw ? " <em>" + pctTxt(cad.stopPct) + " · 只看收盘</em>" : "");
        e.innerHTML =
          '<div class="gc-tactical-strip"><span class="gc-tac-tag ' +
          o(n.badgeTone) +
          '">' +
          o(n.stateLabel) +
          "</span>" +
          d +
          '<span class="gc-tac-kv celadon">' +
          l +
          '</span><span class="gc-tac-kv ochre">' +
          i +
          '</span><span class="gc-tac-kv cinnabar">' +
          stopKv +
          "</span></div>";
      } else
        e.innerHTML = unv
          ? '<div class="gc-tactical-strip"><span class="gc-tac-tag neutral">' + o(unv.stateLabel) + "</span><span>" + o(unv.actionHeadline) + "</span></div>"
          : '<div class="gc-tactical-strip"><span class="gc-tac-tag neutral">宽基指数 / 对照模式</span><span>当前查看宽基指数或退市对照样本；点击左侧任意个股即可在<strong>日K线</strong>与<strong>实时分时</strong>上同步投射低吸补仓、获利减仓与割肉止损线。</span></div>';
    }
  }
  function f() {
    var e = t.GuanChaoChart;
    if (e && !f.__wired) {
      f.__wired = !0;
      e.setTacticalProvider(function (t) {
        var e = s();
        if (!e || e.elderMode) return null;
        var a = p(t && t.code);
        return a && !a.plan.unverified ? { plan: a.plan, lines: g(a.plan, (t && t.px) || a.plan.px) } : null;
      });
      var a = "";
      e.onRendered(function () {
        var t = s();
        if (t && !t.elderMode && "viewChart" === t.activeView) {
          var e = p(),
            n = (e ? e.plan.code + "|" + e.plan.state + "|" + e.plan.px + "|" + (e.plan.cadence ? e.plan.cadence.mode + e.plan.addLots : "") : "idx") + "|" + t.chartMode + "|" + t.activeCode;
          n !== a && ((a = n), m(e));
        }
      });
      t.dispatchEvent(new Event("resize"));
    }
  }
  function b(t, e) {
    if (t.unverified)
      return (
        '<div class="v340-plan-card" style="padding:' +
        (e ? "9px 10px" : "12px 14px") +
        ';"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">' +
        (e ? "" : '<strong style="font-size:13.5px;cursor:pointer;" data-v340-jump="' + o(t.code) + '">' + o(t.name) + ' <span class="num muted">' + o(t.code) + "</span></strong>") +
        (t.hasHolding ? '<span class="v330-badge indigo num">持仓 ' + t.totalShares + "股</span>" : "") +
        '<span class="v330-badge neutral">' +
        o(t.stateLabel) +
        '</span></div><div class="muted" style="font-size:12px;line-height:1.6;">' +
        o(t.actionHeadline) +
        "</div></div>"
      );
    var a = {
        buy: { cls: "ok", bg: "var(--celadon-bg)", col: "var(--celadon)" },
        ok: { cls: "indigo", bg: "var(--indigo-bg)", col: "var(--indigo)" },
        warn: { cls: "warn", bg: "var(--ochre-bg)", col: "var(--ochre)" },
        danger: { cls: "danger", bg: "var(--cinnabar-bg)", col: "var(--cinnabar)" },
      },
      n = a[t.badgeTone] || a.ok,
      s = t.hasHolding
        ? '<span class="v330-badge indigo num">持仓 ' + t.totalShares + "股" + (t.costYuan ? " @" + t.costYuan.toFixed(2) : "") + "</span>"
        : '<span class="v330-badge neutral">观察标的</span>',
      l = "";
    if (t.hasHolding && t.costYuan > 0) {
      if (t.px > 0) {
        var d = (t.px - t.costYuan) * t.totalShares,
          c = 100 * (t.px / t.costYuan - 1);
        l = '<span class="num ' + i(d) + '" style="font-size:12px;font-weight:700;">浮盈 ' + (d >= 0 ? "+" : "") + d.toFixed(0) + "元 (" + r(c, "%") + ")</span>";
      } else {
        l = '<span class="num muted" style="font-size:12px;">实时报价同步中…</span>';
      }
    }
    var u = "ROLLOVER_DEFENSE" === t.state ? "弱反抽减仓带" : "T1 获利减仓带",
      p = "ROLLOVER_DEFENSE" === t.state ? t.reboundTrimLow.toFixed(2) + "~" + t.reboundTrimHigh.toFixed(2) : t.t1TrimLow.toFixed(2) + "~" + t.t1TrimHigh.toFixed(2),
      v = e
        ? ""
        : '<div style="display:flex;gap:6px;margin-top:8px;"><button type="button" class="v330-qbtn" data-jump-chart-mode="kline" data-jump-code="' +
          o(t.code) +
          '">📈 日K点位线</button><button type="button" class="v330-qbtn" data-jump-chart-mode="minute" data-jump-code="' +
          o(t.code) +
          '">⚡ 实时分时盯盘</button><button type="button" class="v330-qbtn" data-jump-risk-code="' +
          o(t.code) +
          '">🛡 六维排雷</button></div>';
    return (
      '<div class="v340-plan-card" style="padding:' +
      (e ? "9px 10px" : "12px 14px") +
      ';"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
      (e ? "" : '<strong style="font-size:13.5px;cursor:pointer;" data-v340-jump="' + o(t.code) + '">' + o(t.name) + ' <span class="num muted">' + o(t.code) + "</span></strong>") +
      s +
      l +
      '</div><span class="v330-badge ' +
      n.cls +
      '">' +
      o(t.stateLabel) +
      '</span></div><div style="font-size:12px;font-weight:700;line-height:1.5;margin-bottom:8px;padding:6px 8px;border-radius:4px;background:' +
      n.bg +
      ";color:" +
      n.col +
      ';">' +
      o(t.actionHeadline) +
      '</div><div class="v340-zone-strip num"><div class="v340-zone-cell stop"><span>破位割肉线</span><strong>' +
      t.hardStop.toFixed(2) +
      '</strong></div><div class="v340-zone-cell buy"><span>低吸/补仓区</span><strong>' +
      t.buyLow.toFixed(2) +
      "~" +
      t.buyHigh.toFixed(2) +
      '</strong></div><div class="v340-zone-cell cur"><span>现价(位置' +
      t.channelPosPct +
      '%)</span><strong class="' +
      i(t.ret1) +
      '">' +
      t.px.toFixed(2) +
      " (" +
      r(t.ret1, "%") +
      ')</strong></div><div class="v340-zone-cell trim"><span>' +
      u +
      "</span><strong>" +
      p +
      '</strong></div></div><div class="v340-rules-list"><div><strong class="celadon">• 买/补纪律：</strong>' +
      o(t.addRuleText) +
      '</div><div><strong class="ochre">• 减仓止盈：</strong>' +
      o(t.trimRuleText) +
      '</div><div><strong class="cinnabar">• 破位止损：</strong>' +
      o(t.stopRuleText) +
      "</div></div>" +
      v +
      "</div>"
    );
  }
  function x() {
    var t = document.getElementById("gcPortfolioActionCards");
    if (t) {
      var a = s(),
        n = l(),
        o = d(),
        r = c(),
        i = a && Array.isArray(a.holdings) ? a.holdings : [];
      if (i.length) {
        var u = n && n.stocks && n.stocks.length ? n.stocks : o.watchlist || [];
        var liveMap = (a && a.liveQuotes) || {};
        t.innerHTML = i
          .map(function (t) {
            var lq = liveMap[t.code];
            var a = u.find(function (e) {
              return e.code === t.code;
            }) || {
              code: t.code,
              name: (lq && lq.name) || t.name || t.code,
              px: lq && lq.price > 0 ? lq.price : Number(t.cost) > 0 ? Number(t.cost) : 0,
              ret1: lq && Number.isFinite(lq.pct) ? lq.pct : 0,
            };
            return b(window.GuanChaoKernel.planFor(a, t, r[t.code] || null), !1);
          })
          .join("");
      } else t.innerHTML = '<div class="muted" style="padding:12px;font-size:12px;">当前暂无持仓记录，可在下方输入代码记入持仓，系统将自动计算整手补仓、减仓与割肉点位并投射到日K与分时图。</div>';
    }
  }
  function y() {
    var t = document.getElementById("gcRiskStockCard"),
      n = document.getElementById("gcRiskScannerBox");
    if (t || n) {
      var u = s(),
        p = l(),
        v = d(),
        g = c(),
        h = p && p.stocks && p.stocks.length ? p.stocks : v.watchlist || [];
      if (h.length) {
        var m = a.riskFocusCode || (u && u.selectedStock) || "",
          f =
            h.find(function (t) {
              return t.code === m;
            }) || h[0],
          b = window.GuanChaoKernel.riskFor(f, g[f.code] || null, { fetch: !0 }),
          toneOf = function (lv) {
            return "SAFE" === lv ? "ok" : "CAUTION" === lv ? "warn" : "UNVERIFIED" === lv ? "neutral" : "danger";
          },
          num2 = function (v, suffix) {
            return null === v || void 0 === v || !isFinite(v) ? "--" : Number(v).toFixed(2) + (suffix || "");
          };
        if (t && b) {
          var x = toneOf(b.level),
            y = "SAFE" === b.level ? "var(--celadon)" : "CAUTION" === b.level ? "var(--ochre)" : "UNVERIFIED" === b.level ? "var(--muted)" : "var(--cinnabar)",
            w = b.checks
              .map(function (t) {
                var e = "ok" === t.status ? "ok" : "warn" === t.status ? "warn" : "unverified" === t.status ? "neutral" : "danger",
                  evHtml = (t.evidence || [])
                    .map(function (v) {
                      return '<div class="gc-risk-ev"><span>' + o(v.source) + "</span>" + o(v.text) + (v.asOf ? ' <em class="num">' + o(v.asOf) + "</em>" : "") + "</div>";
                    })
                    .join("");
                return (
                  '<div class="gc-risk-dim-card ' +
                  e +
                  '"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;"><strong>' +
                  o(t.dim) +
                  '</strong><span class="v330-badge ' +
                  e +
                  '">' +
                  o(t.badge) +
                  '</span></div><div class="v330-sub-txt">' +
                  o(t.detail) +
                  "</div>" +
                  evHtml +
                  "</div>"
                );
              })
              .join("") +
            (b.skipped || [])
              .map(function (t) {
                return '<div class="gc-risk-dim-card neutral"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;"><strong>' + o(t.dim) + '</strong><span class="v330-badge neutral">不适用</span></div><div class="v330-sub-txt">' + o(t.why) + "</div></div>";
              })
              .join("");
          t.innerHTML =
            '<div class="gc-risk-hero"><div class="gc-risk-score-ring" style="border-color:' +
            y +
            ";color:" +
            y +
            ';"><strong class="num">' +
            (null === b.safetyScore ? "--" : b.safetyScore) +
            "</strong><span>" +
            (null === b.safetyScore ? "未核验" : "已核验 " + b.verified + "/" + b.checks.length) +
            '</span></div><div style="flex:1;min-width:220px;"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;"><strong style="font-size:15px;">' +
            o(b.name) +
            " (" +
            o(b.code) +
            ')</strong><span class="v330-badge neutral">' +
            o(b.sw_industry) +
            '</span><span class="v330-badge ' +
            x +
            '">' +
            o(b.levelLabel) +
            '</span></div><div class="v330-sub-txt num">现价 ' +
            num2(b.px) +
            ("ETF" === b.kind ? "" : " · PE " + (null !== b.pe ? b.pe.toFixed(1) + "x" : "--") + (b.divYield > 0 ? " · 股息率 " + num2(b.divYield, "%") : "")) +
            " · 相对MA20 " +
            (null === b.bias20 ? "--" : r(b.bias20, "%")) +
            " · 止损线 " +
            (null === b.hardStop ? "未核验" : window.GuanChaoKernel.core.fmtPx(b.hardStop, b.code, b.name)) +
            '</div></div><div style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="v330-qbtn" data-jump-chart-mode="kline" data-jump-code="' +
            o(b.code) +
            '">切到日K图 →</button><button type="button" class="v330-qbtn" data-jump-chart-mode="minute" data-jump-code="' +
            o(b.code) +
            '">切到分时图 →</button></div></div><div class="gc-risk-dim-grid">' +
            w +
            "</div>";
        }
        if (n && e.scanAllStocksRisk) {
          var S = e.scanAllStocksRisk(h, v.stock_bars || {}, g),
            k = S.filter(function (t) {
              return "DANGER" === t.level;
            }).length,
            L = S.filter(function (t) {
              return "CAUTION" === t.level;
            }).length,
            T = S.filter(function (t) {
              return "SAFE" === t.level;
            }).length,
            U = S.filter(function (t) {
              return "UNVERIFIED" === t.level;
            }).length,
            A = (
              "all" === a.riskFilter
                ? S
                : S.filter(function (t) {
                    return t.level === a.riskFilter;
                  })
            )
              .map(function (t) {
                var e = toneOf(t.level),
                  a =
                    t.checks.find(function (t) {
                      return "danger" === t.status;
                    }) ||
                    t.checks.find(function (t) {
                      return "warn" === t.status;
                    }) ||
                    t.checks.find(function (t) {
                      return "unverified" === t.status;
                    }) ||
                    t.checks[0];
                return (
                  '<tr data-risk-inspect="' +
                  o(t.code) +
                  '" style="cursor:pointer;"><td><strong>' +
                  o(t.name) +
                  '</strong> <span class="num muted">' +
                  o(t.code) +
                  "</span></td><td>" +
                  o(t.sw_industry) +
                  '</td><td class="r num">' +
                  num2(t.px) +
                  '</td><td class="r num">' +
                  (null !== t.pe ? t.pe.toFixed(1) + "x" : "--") +
                  '</td><td class="r num ' +
                  i(t.bias20) +
                  '">' +
                  (null === t.bias20 ? "--" : r(t.bias20, "%")) +
                  '</td><td class="r num"><strong>' +
                  (null === t.safetyScore ? "--" : t.safetyScore) +
                  '</strong></td><td><span class="v330-badge ' +
                  e +
                  '">' +
                  o(t.levelLabel) +
                  '</span></td><td class="v330-sub-txt">' +
                  o(a ? a.badge + "：" + a.detail : "") +
                  "</td></tr>"
                );
              })
              .join("");
          n.innerHTML =
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;"><div class="filter-pills"><button type="button" class="f-pill ' +
            ("all" === a.riskFilter ? "active" : "") +
            '" data-risk-filter="all">全部标的 (' +
            S.length +
            ')</button><button type="button" class="f-pill ' +
            ("DANGER" === a.riskFilter ? "active" : "") +
            '" data-risk-filter="DANGER">红灯禁入 (' +
            k +
            ')</button><button type="button" class="f-pill ' +
            ("CAUTION" === a.riskFilter ? "active" : "") +
            '" data-risk-filter="CAUTION">黄灯警示 (' +
            L +
            ')</button><button type="button" class="f-pill ' +
            ("SAFE" === a.riskFilter ? "active" : "") +
            '" data-risk-filter="SAFE">绿灯 · 全部有据 (' +
            T +
            ')</button><button type="button" class="f-pill ' +
            ("UNVERIFIED" === a.riskFilter ? "active" : "") +
            '" data-risk-filter="UNVERIFIED">未核验 (' +
            U +
            ')</button></div><span class="v330-sub-txt">点击任意一行可在上方查看该股完整六维排雷报告</span></div><div style="overflow-x:auto;"><table class="v330-table"><thead><tr><th>标的</th><th>申万行业</th><th class="r">现价</th><th class="r">滚动PE</th><th class="r">Bias20</th><th class="r">安全分</th><th>排雷评级</th><th>首要风险/核验结论</th></tr></thead><tbody>' +
            A +
            "</tbody></table></div>";
        }
      }
    }
  }
  function w() {
    var t = l(),
      n = d(),
      s = u(),
      p = c(),
      v = t && t.stocks && t.stocks.length ? t.stocks : n.watchlist || [],
      g = document.getElementById("v340HoldingActionGrid");
    if (g) {
      var h = [];
      (Object.keys(s).forEach(function (t) {
        h.push(t);
      }),
        ["688041", "688111"].forEach(function (t) {
          -1 === h.indexOf(t) && h.length < 4 && h.push(t);
        }),
        (g.innerHTML = h
          .map(function (t) {
            var a = v.find(function (e) {
              return e.code === t;
            }) || { code: t, name: (s[t] && s[t].name) || t };
            return b(window.GuanChaoKernel.planFor(a, s[t] || null, p[t] || null), !1);
          })
          .join("")));
    }
    var m = e.computeThemeRotationMatrix(v, n.stock_bars || {}, s, p),
      f = m.length,
      x = m.filter(function (t) {
        return "industry" === t.category;
      }).length,
      y = m.filter(function (t) {
        return "concept" === t.category;
      }).length,
      w = m.filter(function (t) {
        return "style" === t.category;
      }).length,
      S = String(a.boardQuery || "")
        .trim()
        .toLowerCase(),
      k = m.filter(function (t) {
        return (
          ("all" === a.boardCategory || t.category === a.boardCategory) &&
          (!S ||
            t.name.toLowerCase().indexOf(S) >= 0 ||
            t.tag.toLowerCase().indexOf(S) >= 0 ||
            t.members.some(function (t) {
              return t.code.indexOf(S) >= 0 || t.name.toLowerCase().indexOf(S) >= 0;
            }))
        );
      }),
      L = document.getElementById("gcSectorHeatmapBox");
    if (L) {
      var T = k
        .slice()
        .sort(function (t, e) {
          return e.avgPct - t.avgPct;
        })
        .map(function (t) {
          var e = t.avgPct >= 0.8 ? "hot-up" : t.avgPct > 0 ? "mild-up" : t.avgPct <= -1 ? "hot-down" : "mild-down",
            n = a.boardSelectedId === t.id ? " selected" : "",
            s = t.leader ? t.leader.name + " " + r(t.leader.ret1, "%") : "--";
          return (
            '<button type="button" class="gc-heat-tile ' +
            e +
            n +
            '" data-board-pick="' +
            o(t.id) +
            '"><div class="gc-ht-top"><span class="gc-ht-cat">' +
            o(t.catLabel) +
            '</span><strong class="num ' +
            i(t.avgPct) +
            '">' +
            r(t.avgPct, "%") +
            '</strong></div><div class="gc-ht-name">' +
            o(t.name.split("（")[0]) +
            '</div><div class="gc-ht-foot num"><span>' +
            t.upCnt +
            "/" +
            t.totalCnt +
            "红 · 低吸" +
            t.buyableCount +
            "</span><span>" +
            o(s) +
            "</span></div></button>"
          );
        })
        .join("");
      L.innerHTML =
        '<div class="gc-board-toolbar"><div class="filter-pills"><button type="button" class="f-pill ' +
        ("all" === a.boardCategory ? "active" : "") +
        '" data-board-cat="all">全部板块 (' +
        f +
        ')</button><button type="button" class="f-pill ' +
        ("industry" === a.boardCategory ? "active" : "") +
        '" data-board-cat="industry">申万/东财细分行业 (' +
        x +
        ')</button><button type="button" class="f-pill ' +
        ("concept" === a.boardCategory ? "active" : "") +
        '" data-board-cat="concept">同花顺热门概念 (' +
        y +
        ')</button><button type="button" class="f-pill ' +
        ("style" === a.boardCategory ? "active" : "") +
        '" data-board-cat="style">市场风格池 (' +
        w +
        ")</button>" +
        ("all" !== a.boardSelectedId ? '<button type="button" class="f-pill active" data-board-pick="all">✕ 取消单板块锁定</button>' : "") +
        '</div><input type="text" class="input-box" id="inpBoardSearch" value="' +
        o(a.boardQuery) +
        '" placeholder="搜索细分板块 / 概念 / 股票名称..." style="max-width:220px;height:27px;"></div><div class="gc-heatmap-grid">' +
        T +
        "</div>";
    }
    var A = document.getElementById("v340ThemeMatrixBox");
    if (A) {
      var F =
        "all" !== a.boardSelectedId
          ? k.filter(function (t) {
              return t.id === a.boardSelectedId;
            })
          : k;
      (F.length || (F = k),
        (A.innerHTML = F.map(function (t) {
          var e = t.members
              .map(function (t) {
                var e =
                  "buy" === t.verdictTier
                    ? "ok"
                    : "hold" === t.verdictTier
                      ? "indigo"
                      : "trim" === t.verdictTier || "warn" === t.verdictTier
                        ? "warn"
                        : "trap" === t.verdictTier
                          ? "danger"
                          : "neutral";
                return (
                  '<tr><td data-v340-jump="' +
                  o(t.code) +
                  '" style="cursor:pointer;"><strong>' +
                  o(t.name) +
                  '</strong> <span class="num muted">' +
                  o(t.code) +
                  '</span></td><td class="v330-sub-txt">' +
                  o(t.role) +
                  '</td><td class="r num">' +
                  t.px.toFixed(2) +
                  '</td><td class="r num ' +
                  i(t.ret1) +
                  '">' +
                  r(t.ret1, "%") +
                  '</td><td class="r num celadon">' +
                  o(t.buyZone) +
                  '</td><td class="r num ochre">' +
                  o(t.trimZone) +
                  '</td><td class="r num cinnabar">' +
                  o(t.hardStop) +
                  '</td><td><span class="v330-badge ' +
                  e +
                  '">' +
                  o(t.verdictTag) +
                  '</span></td><td class="r"><button type="button" class="tele-mini-btn" data-jump-chart-mode="kline" data-jump-code="' +
                  o(t.code) +
                  '">日K</button> <button type="button" class="tele-mini-btn" data-jump-chart-mode="minute" data-jump-code="' +
                  o(t.code) +
                  '">分时</button></td></tr>'
                );
              })
              .join(""),
            a = "buy" === t.stageTone ? "ok" : "hold" === t.stageTone ? "indigo" : "trap" === t.stageTone ? "danger" : "warn";
          return (
            '<div class="v330-card"><div class="v330-card-hd" style="flex-wrap:wrap;gap:8px;"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><span class="v330-badge indigo">' +
            o(t.catLabel) +
            "</span><strong>" +
            o(t.name) +
            '</strong><span class="v330-badge ' +
            a +
            '">' +
            o(t.boardStage) +
            '</span></div><div class="num" style="font-size:12px;display:flex;gap:10px;align-items:center;"><span>均值 <strong class="' +
            i(t.avgPct) +
            '">' +
            r(t.avgPct, "%") +
            "</strong></span><span>红盘 <strong>" +
            t.upCnt +
            "/" +
            t.totalCnt +
            '</strong></span><span class="celadon">低吸机会 <strong>' +
            t.buyableCount +
            '</strong></span><a href="' +
            o(t.sourceUrl) +
            '" target="_blank" rel="noopener" style="color:var(--indigo);text-decoration:none;font-size:12px;">' +
            o(t.sourceLabel) +
            ' ↗</a></div></div><div class="v330-sub-txt" style="margin-bottom:4px;"><strong>驱动逻辑：</strong>' +
            o(t.catalyst) +
            '</div><div class="v330-sub-txt" style="margin-bottom:8px;"><strong>波段策略：</strong>' +
            o(t.swingRule) +
            '</div><div style="overflow-x:auto;"><table class="v330-table"><thead><tr><th>成分股</th><th>细分定位</th><th class="r">现价</th><th class="r">涨跌幅</th><th class="r">低吸/补仓区</th><th class="r">获利减仓区</th><th class="r">割肉止损</th><th>波段状态</th><th class="r">看图</th></tr></thead><tbody>' +
            e +
            "</tbody></table></div></div>"
          );
        }).join("")));
    }
  }
  function S() {
    var t = document.getElementById("v340SentimentSection");
    if (t) {
      var a = e.computeOfficialCnSentiment(),
        n = e.US_FAMOUS_SENTIMENT,
        r = a.pillars
          .map(function (t) {
            var e = t.subScore >= 65 ? "var(--cinnabar)" : t.subScore <= 35 ? "var(--celadon)" : "var(--indigo)";
            return (
              '<div class="v340-pillar-row"><div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;"><strong>' +
              o(t.name) +
              ' <span class="muted num">(' +
              o(t.weight) +
              '权重)</span></strong><span class="num"><strong>' +
              o(t.rawText) +
              "</strong> → 子分 <strong>" +
              t.subScore +
              '</strong>/100</span></div><div class="v340-mini-bar"><span style="width:' +
              t.subScore +
              "%;background:" +
              e +
              ';"></span></div><div class="v330-sub-txt" style="font-size:12px;">口径：' +
              o(t.normRule) +
              "（" +
              o(t.date) +
              "）</div></div>"
            );
          })
          .join(""),
        i = a.sources
          .map(function (t) {
            return '<a href="' + o(t.url) + '" target="_blank" rel="noopener" class="v340-src-link">' + o(t.label) + " ↗</a>";
          })
          .join(" · "),
        s = n.cnnFearGreed,
        l = n.aaiiSurvey,
        d = n.cboePcrAndNaaim;
      t.innerHTML =
        '<div class="v340-sent-grid"><div class="v330-card"><div class="v330-card-hd"><span>A股四维交易所官方透明情绪合成指数（公开公式 · 零黑箱）</span><span class="v330-badge indigo num">' +
        a.score +
        " / 100 · " +
        o(a.zone.split("（")[0]) +
        '</span></div><div class="v330-sub-txt" style="margin-bottom:8px;"><strong>合成公式：</strong><code>' +
        o(a.formulaText) +
        '</code></div><div style="display:flex;flex-direction:column;gap:8px;">' +
        r +
        '</div><div class="v330-sub-txt" style="margin-top:8px;"><strong>波段含义：</strong>' +
        o(a.zone) +
        '</div><div class="v330-sub-txt" style="margin-top:4px;"><strong>官方数据源：</strong>' +
        i +
        '</div></div><div class="v330-card"><div class="v330-card-hd"><span>美股三大经典情绪指标（CNN Fear &amp; Greed · AAII · Cboe PCR &amp; NAAIM）</span><span class="v330-badge warn">海外风险偏好风向标</span></div><div class="v340-us-trio"><div class="v340-us-box"><div style="display:flex;justify-content:space-between;align-items:center;"><strong>① CNN 恐惧与贪婪</strong><a href="' +
        o(s.url) +
        '" target="_blank" rel="noopener" class="v340-src-link">CNN ↗</a></div><div class="v330-big-num num cinnabar" style="font-size:20px;margin:3px 0;">' +
        s.score +
        ' <small style="font-size:12px;">/ 100 (' +
        o(s.rating) +
        ')</small></div><div class="v330-sub-txt">' +
        o(s.aShareImplication) +
        "（" +
        o(s.asOf) +
        '）</div></div><div class="v340-us-box"><div style="display:flex;justify-content:space-between;align-items:center;"><strong>② AAII 散户多空调查</strong><a href="' +
        o(l.url) +
        '" target="_blank" rel="noopener" class="v340-src-link">AAII ↗</a></div><div class="num" style="font-size:13px;font-weight:700;margin:4px 0;"><span class="up">看多 ' +
        l.bullishPct +
        '%</span> · <span class="muted">中性 ' +
        l.neutralPct +
        '%</span> · <span class="down">看空 ' +
        l.bearishPct +
        '%</span></div><div class="v330-sub-txt">牛熊差 <strong>+' +
        l.bullBearSpread +
        "%</strong>。" +
        o(l.aShareImplication) +
        "（" +
        o(l.asOf) +
        '）</div></div><div class="v340-us-box"><div style="display:flex;justify-content:space-between;align-items:center;"><strong>③ Cboe 期权 PCR &amp; NAAIM</strong><span><a href="' +
        o(d.cboeUrl) +
        '" target="_blank" rel="noopener" class="v340-src-link">Cboe ↗</a> · <a href="' +
        o(d.naaimUrl) +
        '" target="_blank" rel="noopener" class="v340-src-link">NAAIM ↗</a></span></div><div class="num" style="font-size:12.5px;font-weight:700;margin:4px 0;">总PCR <strong>' +
        d.totalPcr.toFixed(2) +
        "</strong> (个股 " +
        d.equityPcr.toFixed(2) +
        " / 指数 " +
        d.indexPcr.toFixed(2) +
        ") · NAAIM仓位 <strong>" +
        d.naaimLatest +
        '%</strong></div><div class="v330-sub-txt">' +
        o(d.aShareImplication) +
        "</div></div></div></div></div>";
    }
  }
  function k() {
    var t = s(),
      a = l(),
      n = d();
    if (t && a) {
      var i = c(),
        p = u(),
        v = t.selectedStock || "",
        g =
          (a.stocks || []).find(function (t) {
            return t.code === v;
          }) ||
          (n.watchlist || []).find(function (t) {
            return t.code === v;
          });
      if (g && "688121" !== g.code) {
        var h = window.GuanChaoKernel.planFor(g, p[g.code] || null, i[g.code] || null),
          m = document.getElementById("rVerdictLabel"),
          f = document.getElementById("rTrigText");
        (m && (m.textContent = h.stateLabel), f && (f.textContent = h.actionHeadline));
        var w = document.getElementById("chMeta");
        var pn = t.periodNotice,
          keepNotice = (pn && pn.code === g.code && Date.now() - pn.at < 15e3) || (t.klineRejected && t.klineRejected[g.code]);
        w && !keepNotice && t.activeCode === g.code && (w.textContent = h.unverified ? h.stateLabel : h.stateLabel + " · 买入区 " + h.buyLow.toFixed(2) + "~" + h.buyHigh.toFixed(2) + " · 止损 " + h.hardStop.toFixed(2));
      }
      var S = document.getElementById("alertList");
      if (
        (S &&
          Array.isArray(t.holdings) &&
          t.holdings.forEach(function (t) {
            if (t && t.code) {
              var o = (a.stocks || []).find(function (e) {
                return e.code === t.code;
              });
              if (o) {
                var s = window.GuanChaoKernel.planFor(o, t, i[t.code] || null),
                  l = S.querySelector('.alert-item[data-jump="' + t.code + '"]');
                if (l) {
                  var d = l.querySelector(".alert-tag");
                  d &&
                    ((d.textContent = "ROLLOVER_DEFENSE" === s.state ? "持仓警戒" : "UPPER_TRIM" === s.state ? "减仓提醒" : "我的持仓"),
                    (d.className = "alert-tag " + ("danger" === s.badgeTone ? "trap" : "buy" === s.badgeTone ? "buy" : "news")));
                  var c = l.querySelectorAll("span"),
                    u = c[c.length - 1];
                  u &&
                    !u.classList.contains("alert-tag") &&
                    (u.textContent = s.name + "(" + s.code + ") 持" + s.totalShares + "股 · 现价" + (s.px > 0 ? s.px.toFixed(2) : "--") + "(" + r(s.ret1, "%") + ") · " + s.actionHeadline);
                }
              }
            }
          }),
        t.elderMode)
      ) {
        var k = document.getElementById("elderPortfolioCards");
        if (k && Array.isArray(t.holdings)) {
          var L = k.querySelectorAll(".elder-card");
          t.holdings.forEach(function (t, r) {
            var s = L[r],
              l = (a.stocks || []).find(function (e) {
                return e.code === t.code;
              });
            if (s && l) {
              var d = window.GuanChaoKernel.planFor(l, t, i[t.code] || null),
                c = s.querySelector(".v340-elder-plan-note");
              (c ||
                (((c = document.createElement("div")).className = "v340-elder-plan-note"),
                (c.style.cssText =
                  "margin-top:10px;padding:10px 12px;border-radius:8px;background:var(--panel-alt);color:var(--ink);border-left:4px solid var(--indigo);font-size:0.92em;line-height:1.6;"),
                s.appendChild(c)),
                (c.innerHTML = d.unverified ? "<strong>" + o(d.stateLabel) + "：</strong><br>" + o(d.actionHeadline) : "<strong>观潮波段整手提醒（" + o(d.stateLabel) + "）：</strong><br>• " + o(d.actionHeadline) + "<br>• " + o(d.trimRuleText) + "<br>• " + o(d.stopRuleText)));
            }
          });
        }
      }
    }
  }
  function L() {
    k();
    var t = document.getElementById("rUnifiedSwingPlanBox");
    if (t) {
      var e = p();
      if (!e) return ((t.innerHTML = '<div class="muted" style="font-size:12px;">当前为宽基指数或退市对照样本，不适用个股整手波段加减仓计算。</div>'), void m(null));
      ((t.innerHTML = b(e.plan, !0)), m(e));
    }
  }
  function T(t) {
    var e = String(t.overall || "").toLowerCase(),
      a = "green" === e ? "ok" : "yellow" === e ? "warn" : "danger",
      n = (t.gates || [])
        .map(function (t) {
          var e = String(t.status || "").toLowerCase();
          return (
            '<div class="v340-ov-gate"><div style="display:flex;align-items:center;gap:5px;font-weight:700;font-size:12px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' +
            ("green" === e ? "var(--celadon)" : "yellow" === e ? "var(--ochre)" : "var(--cinnabar)") +
            ';"></span><span>' +
            o(t.title) +
            '</span></div><div class="v330-sub-txt" style="font-size:12px;">' +
            o(t.detail) +
            "</div></div>"
          );
        })
        .join("");
    return (
      '<div class="v340-overfit-box ' +
      a +
      '"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;"><strong>防过拟合三道统计检验（Kish 独立样本 · 60/40 样本内外 · Bailey 降偏夏普率 DSR=' +
      t.dsrPct +
      '%）</strong><span class="v330-badge ' +
      a +
      '">' +
      o(t.overallLabel) +
      '</span></div><div class="v340-ov-grid">' +
      n +
      "</div></div>"
    );
  }
  function A() {
    var t = d(),
      n = s();
    (a.knnCode && t.stock_bars && t.stock_bars[a.knnCode]) || (a.knnCode = (n && n.selectedStock) || ((t.watchlist || [])[0] || { code: "" }).code);
    var l =
      (t.watchlist || []).find(function (t) {
        return t.code === a.knnCode;
      }) || (t.watchlist || [])[0];
    if (l) {
      var c = document.getElementById("v340KnnStockSelect");
      (c &&
        c.options.length !== (t.watchlist || []).length - 1 &&
        (c.innerHTML = (t.watchlist || [])
          .filter(function (t) {
            return "688121" !== t.code;
          })
          .map(function (t) {
            return '<option value="' + o(t.code) + '"' + (t.code === a.knnCode ? " selected" : "") + ">" + o(t.code + " " + t.name + " (" + t.sw_industry + ")") + "</option>";
          })
          .join("")),
        c && (c.value = a.knnCode));
      var quick = document.getElementById("v340KnnQuick");
      if (quick) {
        var mine = ((n && n.holdings) || [])
          .filter(function (h) {
            return h && Number(h.shares) > 0;
          })
          .map(function (h) {
            return h.code;
          })
          .concat(n && n.stars ? Array.from(n.stars) : [])
          .filter(function (code, idx, all) {
            return all.indexOf(code) === idx && t.stock_bars && t.stock_bars[code];
          })
          .slice(0, 5);
        quick.innerHTML = mine
          .map(function (code) {
            var w = (t.watchlist || []).find(function (x) {
              return x.code === code;
            });
            return '<button type="button" class="v330-qbtn" data-knn-quick="' + o(code) + '">' + o(code + " " + (w ? w.name : "")) + "</button>";
          })
          .join("");
      }
      var u = e.matchHistoricalAnalogs(t, a.knnCode, { topK: 35, maxDist: a.knnMaxDist, sessionTrials: a.sessionTrials }),
        p = document.getElementById("v340KnnResultBox");
      if (p && u.ok) {
        var v = [1, 3, 5, 10]
            .map(function (t) {
              var e = u.horizonStats[t] || { n: 0 };
              return (
                "<tr><td><strong>未来 " +
                t +
                " 个交易日</strong>" +
                (1 === t ? ' <span class="muted">(T+1首次可卖收盘)</span>' : "") +
                '</td><td class="r num">' +
                e.n +
                '</td><td class="r num"><strong>' +
                (null !== e.winRate ? e.winRate.toFixed(1) + "%" : "--") +
                '</strong></td><td class="r num ' +
                i(e.meanRet) +
                '">' +
                r(e.meanRet, "%") +
                '</td><td class="r num ' +
                i(e.medianRet) +
                '">' +
                r(e.medianRet, "%") +
                '</td><td class="r num">' +
                (null !== e.payoff ? e.payoff.toFixed(2) : "--") +
                '</td><td class="r num">' +
                (null !== e.maeP50 ? e.maeP50.toFixed(2) + "% / " + e.maeP10.toFixed(2) + "%" : "--") +
                "</td></tr>"
              );
            })
            .join(""),
          g = u.topAnalogs
            .slice(0, 8)
            .map(function (t) {
              var e = t.fwd && t.fwd[3] ? 100 * t.fwd[3].ret : null,
                a = t.fwd && t.fwd[5] ? 100 * t.fwd[5].ret : null,
                n = t.fwd && t.fwd[10] ? 100 * t.fwd[10].ret : null;
              return (
                '<tr data-v340-jump="' +
                o(t.code) +
                '" style="cursor:pointer;"><td><strong>' +
                o(t.name) +
                '</strong> <span class="num muted">' +
                o(t.code) +
                '</span></td><td class="num">' +
                o(t.date) +
                " → " +
                o(t.entryDate) +
                " @" +
                t.entryPx.toFixed(2) +
                '</td><td class="r num">' +
                t.dist.toFixed(3) +
                " (" +
                t.similarityPct.toFixed(0) +
                '%)</td><td class="r num">' +
                (100 * t.feat.RSV20).toFixed(0) +
                '%</td><td class="r num">' +
                t.feat.RSI14.toFixed(1) +
                '</td><td class="r num ' +
                i(e) +
                '">' +
                r(e, "%") +
                '</td><td class="r num ' +
                i(a) +
                '">' +
                r(a, "%") +
                '</td><td class="r num ' +
                i(n) +
                '">' +
                r(n, "%") +
                "</td></tr>"
              );
            })
            .join("");
        p.innerHTML =
          '<div class="v330-sub-txt" style="margin-bottom:8px;">已检索全池 <strong>' +
          u.poolTotalSamples +
          "</strong> 个无未来函数历史样本日（强制扣除最近11个交易日禁运期 + 次日开盘买入 + T+1锁仓 + 双边0.30%税费滑点），筛出特征欧氏距离 ≤" +
          a.knnMaxDist.toFixed(2) +
          " 且同股间隔 ≥5日的独立相似样本 <strong>" +
          u.matchedCount +
          "</strong> 例：</div>" +
          T(u.overfit) +
          '<div style="overflow-x:auto;margin-top:8px;"><table class="v330-table"><thead><tr><th>统计持有窗口（扣0.30%成本）</th><th class="r">样本数</th><th class="r">真实净胜率</th><th class="r">均值净收益</th><th class="r">中位数净收益</th><th class="r">盈亏比</th><th class="r">盘中最大回撤(中位/P10)</th></tr></thead><tbody>' +
          v +
          '</tbody></table></div><div class="v330-sub-txt" style="margin:10px 0 4px;font-weight:700;">历史上与当前 ' +
          o(l.name) +
          "(" +
          o(l.code) +
          ') 形态最接近的 Top 8 历史片段：</div><div style="overflow-x:auto;"><table class="v330-table"><thead><tr><th>历史相似标的</th><th>信号日 → 次日入场价</th><th class="r">距离(相似度)</th><th class="r">箱体分位</th><th class="r">RSI14</th><th class="r">3日净收益</th><th class="r">5日净收益</th><th class="r">10日净收益</th></tr></thead><tbody>' +
          g +
          "</tbody></table></div>";
      }
      var h = document.getElementById("v340FactorTableBox");
      if (h && u.ok) {
        var m = u.targetFeat,
          f = e.GITHUB_FACTOR_DEFS.map(function (t) {
            var e = m[t.id];
            return (
              "<tr><td><strong>" +
              o(t.name) +
              '</strong><div class="v330-sub-txt" style="font-size:12px;"><code>' +
              o(t.formula) +
              '</code></div></td><td><a href="' +
              o(t.repoUrl) +
              '" target="_blank" rel="noopener" class="v340-src-link">' +
              o(t.repo) +
              ' ↗</a></td><td class="r num"><strong>' +
              (Number.isFinite(e) ? e.toFixed(4) : "--") +
              '</strong></td><td class="celadon num">' +
              o(t.buyZoneText) +
              '</td><td class="ochre num">' +
              o(t.trimZoneText) +
              '</td><td class="v330-sub-txt">' +
              o(t.direction) +
              "</td></tr>"
            );
          }).join("");
        h.innerHTML =
          '<div style="overflow-x:auto;"><table class="v330-table"><thead><tr><th>开源因子与精确公式</th><th>GitHub 开源出处</th><th class="r">当前因子值</th><th>波段低吸参考区</th><th>止盈/风险警戒区</th><th>因子方向解释</th></tr></thead><tbody>' +
          f +
          "</tbody></table></div>";
      }
      var b = document.getElementById("v340ComboResultBox");
      if (b) {
        var x = e.scanCustomFactorCombo(t, a.customRules, a.sessionTrials),
          y = a.customRules
            .map(function (t, e) {
              return (
                '<span class="v340-rule-chip num"><strong>' +
                o("between" === t.op ? t.factor + " ∈ [" + Number(t.min).toFixed(2) + ", " + Number(t.max).toFixed(2) + "]" : t.factor + " " + t.op + " " + Number(t.val).toFixed(2)) +
                '</strong><button type="button" data-del-rule="' +
                e +
                '" title="移除此条件">✕</button></span>'
              );
            })
            .join(""),
          w = x.horizonStats[5] || { n: 0, winRate: null, meanRet: null, medianRet: null, payoff: null },
          S = x.liveHits
            .map(function (t) {
              return (
                '<button type="button" class="v330-qbtn num" data-v340-jump="' +
                o(t.code) +
                '">' +
                o(t.code + " " + t.name) +
                " (¥" +
                t.px.toFixed(2) +
                " · 分位" +
                Math.round(100 * t.feat.RSV20) +
                "%)</button>"
              );
            })
            .join(" ");
        b.innerHTML =
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;"><span class="v330-sub-txt"><strong>当前激活条件 (' +
          a.customRules.length +
          "项 · 本次会话已尝试 M=" +
          a.sessionTrials +
          " 组)：</strong></span>" +
          (y || '<span class="muted">暂无过滤条件</span>') +
          "</div>" +
          T(x.overfit) +
          '<div class="v340-combo-kpis num" style="margin-top:8px;"><div><span>历史触发总次数</span><strong>' +
          x.historicalCount +
          " 次</strong></div><div><span>5日持有净胜率(扣0.30%)</span><strong>" +
          (null !== w.winRate ? w.winRate.toFixed(1) + "%" : "--") +
          '</strong></div><div><span>5日均值净收益</span><strong class="' +
          i(w.meanRet) +
          '">' +
          r(w.meanRet, "%") +
          '</strong></div><div><span>5日中位数净收益</span><strong class="' +
          i(w.medianRet) +
          '">' +
          r(w.medianRet, "%") +
          '</strong></div><div><span>今日(12-09)全池命中</span><strong class="celadon">' +
          x.liveHits.length +
          ' 只</strong></div></div><div style="margin-top:8px;"><div class="v330-sub-txt" style="margin-bottom:5px;"><strong>今日实时满足该因子组合的标的（点击切到 K 线图查看买点与止损线）：</strong></div><div style="display:flex;flex-wrap:wrap;gap:6px;">' +
          (S || '<span class="muted" style="font-size:12px;">当前严苛条件下今日无标的命中（可适当放宽阈值减少过拟合）。</span>') +
          "</div></div>";
      }
    }
  }
  function F(e, a) {
    if (t.LanShuApp) {
      var n = s();
      if (n && a) {
        ((n.chartMode = a), (n.showAnchor = !0));
        var o = document.getElementById("togAnchor");
        (o && o.classList.add("on"),
          document.querySelectorAll("#chartModeGroup .seg-btn").forEach(function (t) {
            t.classList.toggle("active", t.getAttribute("data-cmode") === a);
          }));
      }
      (t.LanShuApp.jumpTo(e),
        "minute" === a &&
          t.LanShuFeed &&
          t.LanShuFeed.fetchIntradayMinute &&
          t.LanShuFeed.fetchIntradayMinute(e)
            .then(function (a) {
              a && a.points && a.points.length && n && ((n.minuteCache[e] = a), t.dispatchEvent(new Event("resize")));
            })
            .catch(function () {}),
        setTimeout(function () {
          t.dispatchEvent(new Event("resize"));
        }, 30));
    }
  }
  function E() {
    if (
      (t.hydrateGuanChaoArt && t.hydrateGuanChaoArt(),
      (function () {
        var e = document.documentElement,
          a = Number(localStorage.getItem("lanshu_left_w")),
          n = Number(localStorage.getItem("lanshu_right_w")),
          o = Number(localStorage.getItem("lanshu_dock_h"));
        function r() {
          requestAnimationFrame(function () {
            t.dispatchEvent(new Event("resize"));
          });
        }
        function i(a, n) {
          var o = document.getElementById(a);
          o &&
            (o.addEventListener("dblclick", function () {
              ("left" === n
                ? (e.style.setProperty("--left-w", "256px"), localStorage.removeItem("lanshu_left_w"))
                : "right" === n
                  ? (e.style.setProperty("--right-w", "318px"), localStorage.removeItem("lanshu_right_w"))
                  : "dock" === n && (e.style.setProperty("--dock-h", "112px"), localStorage.removeItem("lanshu_dock_h")),
                r());
            }),
            o.addEventListener("pointerdown", function (a) {
              if (0 === a.button) {
                if ((a.preventDefault(), o.classList.add("dragging"), o.setPointerCapture))
                  try {
                    o.setPointerCapture(a.pointerId);
                  } catch (t) {}
                var i = a.clientX,
                  s = a.clientY,
                  l = document.getElementById("paneLeft"),
                  d = document.getElementById("paneRight"),
                  c = document.querySelector(".alert-dock"),
                  u = l ? l.getBoundingClientRect().width : 256,
                  p = d ? d.getBoundingClientRect().width : 318,
                  v = c ? c.getBoundingClientRect().height : 112;
                ((document.body.style.userSelect = "none"),
                  (document.body.style.cursor = "dock" === n ? "row-resize" : "col-resize"),
                  t.addEventListener("pointermove", g),
                  t.addEventListener("pointerup", function e(a) {
                    if ((o.classList.remove("dragging"), (document.body.style.userSelect = ""), (document.body.style.cursor = ""), o.releasePointerCapture))
                      try {
                        o.releasePointerCapture(a.pointerId);
                      } catch (t) {}
                    (t.removeEventListener("pointermove", g), t.removeEventListener("pointerup", e), r());
                  }));
              }
              function g(t) {
                if ("left" === n) {
                  var a = Math.round(Math.max(190, Math.min(480, u + (t.clientX - i))));
                  e.style.setProperty("--left-w", a + "px");
                  try {
                    localStorage.setItem("lanshu_left_w", String(a));
                  } catch (t) {}
                } else if ("right" === n) {
                  var o = Math.round(Math.max(240, Math.min(540, p - (t.clientX - i))));
                  e.style.setProperty("--right-w", o + "px");
                  try {
                    localStorage.setItem("lanshu_right_w", String(o));
                  } catch (t) {}
                } else if ("dock" === n) {
                  var l = Math.round(Math.max(64, Math.min(360, v - (t.clientY - s))));
                  e.style.setProperty("--dock-h", l + "px");
                  try {
                    localStorage.setItem("lanshu_dock_h", String(l));
                  } catch (t) {}
                }
                r();
              }
            }));
        }
        (Number.isFinite(a) && a >= 190 && a <= 480 && e.style.setProperty("--left-w", a + "px"),
          Number.isFinite(n) && n >= 240 && n <= 540 && e.style.setProperty("--right-w", n + "px"),
          Number.isFinite(o) && o >= 64 && o <= 360 && e.style.setProperty("--dock-h", o + "px"),
          i("resizerLeft", "left"),
          i("resizerRight", "right"),
          i("resizerDock", "dock"));
      })(),
      f(),
      (function () {
        var a = document.getElementById("btnCopyBrief");
        a &&
          a.addEventListener(
            "click",
            function (t) {
              var a = l(),
                n = s(),
                o = d(),
                i = c();
              if (a && n) {
                (t.stopImmediatePropagation(), t.preventDefault());
                var u =
                    (n.holdings || [])
                      .map(function (t) {
                        var n =
                            (a.stocks || []).find(function (e) {
                              return e.code === t.code;
                            }) || t,
                          r = window.GuanChaoKernel.planFor(n, t, i[t.code] || null);
                        return r.name + "(" + r.code + ") 持" + r.totalShares + "股 现价" + (r.px > 0 ? r.px.toFixed(2) : "--") + " [" + r.stateLabel + " | 止损" + (r.unverified ? "未核验" : r.hardStop.toFixed(2)) + "]";
                      })
                      .join("；") || "空仓观察",
                  p =
                    (a.stocks || [])
                      .filter(function (t) {
                        return "DIP_BUY" === window.GuanChaoKernel.planFor(t, null, i[t.code] || null).state;
                      })
                      .slice(0, 5)
                      .map(function (t) {
                        return t.name + "(" + t.code + ")";
                      })
                      .join("、") || "暂无",
                  v =
                    "【观潮 v4.0 波段简报】上证 " +
                    a.simSseClose.toFixed(2) +
                    " (" +
                    r(a.simSseRet1, "%") +
                    ")，" +
                    a.regimeShort +
                    "；箱体低吸窗口：" +
                    p +
                    "；我的持仓：" +
                    u +
                    "。数据源：" +
                    n.feedProvider +
                    "。",
                  g = document.getElementById("toastEl"),
                  h = function (t) {
                    g &&
                      ((g.textContent = t),
                      g.classList.add("show"),
                      setTimeout(function () {
                        g.classList.remove("show");
                      }, 2600));
                  };
                navigator.clipboard && navigator.clipboard.writeText
                  ? navigator.clipboard
                      .writeText(v)
                      .then(function () {
                        h("观潮 v4.0 波段盯盘简报已复制");
                      })
                      .catch(function () {
                        h("复制失败");
                      })
                  : h("观潮 v4.0 简报已准备就绪");
              }
            },
            !0,
          );
        var n = document.getElementById("btnElderSpeakAll");
        n &&
          n.addEventListener(
            "click",
            function (a) {
              if ("speechSynthesis" in t) {
                var o = s(),
                  r = l(),
                  i = d(),
                  u = c();
                if (o && r) {
                  if ((a.stopImmediatePropagation(), a.preventDefault(), o.elderSpeaking)) return (t.speechSynthesis.cancel(), (o.elderSpeaking = !1), void (n.textContent = "🔊 朗读今日大事"));
                  var p =
                      (o.holdings || [])
                        .map(function (t) {
                          var a =
                              (r.stocks || []).find(function (e) {
                                return e.code === t.code;
                              }) || t,
                            n = window.GuanChaoKernel.planFor(a, t, u[t.code] || null);
                          return n.name + "持有" + n.totalShares + "股，" + (n.px > 0 ? "现价" + n.px.toFixed(2) + "元，" : "") + n.actionHeadline;
                        })
                        .join("；") || "当前暂无持仓",
                    v =
                      "观潮长辈看盘简报。上证指数 " +
                      r.simSseClose.toFixed(2) +
                      " 点，" +
                      (isFinite(r.simMa20) && r.simMa20 > 0 ? (r.simSseClose >= r.simMa20 ? "在二十日均线上方，" : "在二十日均线下方，") : "") +
                      (r.gateOpen ? "大盘没有破位。" : "大盘偏弱，今天不加仓。") +
                      (function () {
                        var L = null;
                        try {
                          L = window.GuanChaoKernel.leadFor();
                        } catch (e) {
                          L = null;
                        }
                        return L && "OK" === L.status ? "隔夜外盘：" + L.label + "。" : "隔夜外盘今晚未核验，不给方向。";
                      })() +
                      "家庭持仓提醒：" +
                      p +
                      "。风险排雷提醒：远离直播间推荐的小盘庄股、ST股及立案调查未结案股票。";
                  t.speechSynthesis.cancel();
                  var g = new SpeechSynthesisUtterance(v);
                  ((g.lang = "zh-CN"),
                    (g.rate = 0.96),
                    (o.elderSpeaking = !0),
                    (n.textContent = "⏹ 停止朗读"),
                    (g.onend = g.onerror =
                      function () {
                        ((o.elderSpeaking = !1), (n.textContent = "🔊 朗读今日大事"));
                      }),
                    t.speechSynthesis.speak(g));
                }
              }
            },
            !0,
          );
      })(),
      t.LanShuApp && t.LanShuApp.switchView && !t.LanShuApp.__v400Patched)
    ) {
      var n = t.LanShuApp.switchView;
      if (
        ((t.LanShuApp.switchView = function (e) {
          (n(e),
            "viewThemes" === e ? w() : "viewQuantLab" === e ? A() : "viewMacroAuction" === e ? S() : "viewPortfolio" === e ? x() : "viewRisk" === e && y(),
            t.GuanChaoCoach && t.GuanChaoCoach.refreshPageContext && t.GuanChaoCoach.refreshPageContext());
        }),
        t.LanShuApp.setElderMode)
      ) {
        var o = t.LanShuApp.setElderMode;
        t.LanShuApp.setElderMode = function (t) {
          (o(t), k());
        };
      }
      ((t.LanShuApp.__v400Patched = !0), (t.GuanChaoApp = t.LanShuApp));
    }
    // 启动时只画当前打开的分区；其余分区在切过去时由上面的 switchView 画
    var bootView = (s() || {}).activeView;
    ("viewMacroAuction" === bootView && S(),
      L(),
      "viewPortfolio" === bootView && x(),
      "viewRisk" === bootView && y(),
      "viewThemes" === bootView && w(),
      "viewQuantLab" === bootView && A(),
      setTimeout(function () {
        t.dispatchEvent(new Event("resize"));
      }, 60),
      document.addEventListener("input", function (t) {
        t.target && "inpBoardSearch" === t.target.id && ((a.boardQuery = t.target.value || ""), w());
      }),
      document.addEventListener("click", function (n) {
        {
          var s = n.target.closest("[data-jump-chart-mode]");
          if (s) {
            var l = s.getAttribute("data-jump-code"),
              d = s.getAttribute("data-jump-chart-mode");
            l && F(l, d);
          } else {
            var c = n.target.closest("[data-jump-risk-code]");
            if (c) return ((a.riskFocusCode = c.getAttribute("data-jump-risk-code")), t.LanShuApp && t.LanShuApp.switchView && t.LanShuApp.switchView("viewRisk"), void y());
            var u = n.target.closest("[data-risk-filter]");
            if (u) return ((a.riskFilter = u.getAttribute("data-risk-filter") || "all"), void y());
            var p = n.target.closest("[data-risk-inspect]");
            if (p) return ((a.riskFocusCode = p.getAttribute("data-risk-inspect")), void y());
            var v = n.target.closest("[data-board-cat]");
            if (v) return ((a.boardCategory = v.getAttribute("data-board-cat") || "all"), (a.boardSelectedId = "all"), void w());
            var g = n.target.closest("[data-board-pick]");
            if (g) {
              var h = g.getAttribute("data-board-pick") || "all";
              return ((a.boardSelectedId = a.boardSelectedId === h ? "all" : h), void w());
            }
            var m = n.target.closest("[data-open-view]");
            if (m && t.LanShuApp && t.LanShuApp.switchView) t.LanShuApp.switchView(m.getAttribute("data-open-view"));
            else {
              var f = n.target.closest("[data-v340-jump]");
              if (f && t.LanShuApp && t.LanShuApp.jumpTo) {
                var b = f.getAttribute("data-v340-jump");
                b && F(b, "kline");
              } else {
                var k = n.target.closest("[data-knn-quick]");
                if (k) return ((a.knnCode = k.getAttribute("data-knn-quick")), void A());
                var L = n.target.closest("[data-knn-dist]");
                if (L) {
                  var T = Number(L.getAttribute("data-knn-dist"));
                  Number.isFinite(T) &&
                    T > 0 &&
                    ((a.knnMaxDist = T),
                    a.sessionTrials++,
                    document.querySelectorAll("[data-knn-dist]").forEach(function (t) {
                      t.classList.toggle("active", t === L);
                    }),
                    A());
                } else {
                  var E = n.target.closest("[data-factor-preset]");
                  if (E) {
                    var C = E.getAttribute("data-factor-preset"),
                      M = e.FACTOR_COMBO_PRESETS.find(function (t) {
                        return t.id === C;
                      });
                    M &&
                      ((a.activePresetId = C),
                      (a.customRules = M.rules.map(function (t) {
                        return Object.assign({}, t);
                      })),
                      a.sessionTrials++,
                      document.querySelectorAll("[data-factor-preset]").forEach(function (t) {
                        t.classList.toggle("active", t === E);
                      }),
                      A());
                  } else {
                    var P = n.target.closest("[data-del-rule]");
                    if (P) {
                      var R = Number(P.getAttribute("data-del-rule"));
                      Number.isFinite(R) && R >= 0 && R < a.customRules.length && (a.customRules.splice(R, 1), a.sessionTrials++, A());
                    } else if ("btnAddCustomFactorRule" !== n.target.id) {
                      var B = n.target.closest("#centerTabs .c-tab");
                      if (B) {
                        var I = B.getAttribute("data-view");
                        "viewThemes" === I ? w() : "viewQuantLab" === I ? A() : "viewMacroAuction" === I ? S() : "viewPortfolio" === I ? x() : "viewRisk" === I && y();
                      }
                    } else {
                      var _ = document.getElementById("selNewFactorName"),
                        N = document.getElementById("selNewFactorOp"),
                        j = document.getElementById("inpNewFactorVal");
                      if (_ && N && j) {
                        var H = Number(j.value);
                        Number.isFinite(H) && (a.customRules.push({ factor: _.value, op: N.value, val: H }), a.sessionTrials++, A());
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }));
    var i = document.getElementById("v340KnnStockSelect");
    (i &&
      i.addEventListener("change", function () {
        ((a.knnCode = i.value), A());
      }),
      t.LanShuApp &&
        t.LanShuApp.onStockSelect &&
        t.LanShuApp.onStockSelect(function (t) {
          var e = "string" == typeof t ? t : t && t.code;
          (e && "688121" !== e && ((a.knnCode = e), (a.riskFocusCode = e)), L());
          var n = s();
          (n && "viewThemes" === n.activeView && w(), n && "viewQuantLab" === n.activeView && A(), n && "viewPortfolio" === n.activeView && x(), n && "viewRisk" === n.activeView && y());
        }),
      setInterval(function () {
        L();
        var t = s();
        (t && "viewMacroAuction" === t.activeView && S(), t && "viewThemes" === t.activeView && w(), t && "viewPortfolio" === t.activeView && x(), t && "viewRisk" === t.activeView && y());
      }, 3e3));
  }
})("undefined" != typeof window ? window : globalThis);
