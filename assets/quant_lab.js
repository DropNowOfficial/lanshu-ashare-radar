/* 量化因子 · 三步向导：① 选战法（大白话）→ ② 看防过拟合扣费净胜率灯 → ③ 点今日命中股进图表定止损。
 * 统计只来自 SwingQuantEngine（11 日禁运、T+1、0.30% 摩擦、Bailey 降偏夏普）；翻译和灯只来自 GuanChaoKernel.core。
 * 这个文件只负责把两者的输出画出来，自己不算任何数。 */
(function (root) {
  "use strict";
  var doc = root.document;
  if (!doc) return;
  var lab = { built: false, presetId: "box_dip_cmf", rules: null, trials: 1, code: "", dist: 0.85 };
  function $(id) {
    return doc.getElementById(id);
  }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isNum(v) {
    return typeof v === "number" && isFinite(v);
  }
  function sign(v, d) {
    return isNum(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d === undefined ? 2 : d) + "%" : "未核验";
  }
  function tone(v) {
    return isNum(v) ? (v > 0 ? "up" : v < 0 ? "down" : "") : "";
  }
  function K() {
    return root.GuanChaoKernel || null;
  }
  function Q() {
    return root.SwingQuantEngine || null;
  }
  function state() {
    try {
      return root.LanShuApp && root.LanShuApp.getState ? root.LanShuApp.getState() : null;
    } catch (e) {
      return null;
    }
  }
  /* 和内核用同一份数据：应用状态里的数据集（含按账本补取的股票），没有才退到仓库内置的 */
  function dataset() {
    var st = state();
    return (st && st.data) || root.RAW_DATASET || null;
  }
  function lastBarDate(code) {
    var ds = dataset();
    var bars = ds && ds.stock_bars && ds.stock_bars[code];
    var b = Array.isArray(bars) && bars.length ? bars[bars.length - 1] : null;
    var d = b && (b.date || b.d || b[0]);
    return typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "";
  }
  function presets() {
    var q = Q();
    return (q && q.FACTOR_COMBO_PRESETS) || [];
  }
  function rulesOf(id) {
    var p = presets().filter(function (x) {
      return x.id === id;
    })[0];
    return p
      ? p.rules.map(function (r) {
          return Object.assign({}, r);
        })
      : [];
  }
  function stockOf(code) {
    var ds = dataset();
    return (
      ((ds && ds.watchlist) || []).filter(function (w) {
        return w.code === code;
      })[0] || null
    );
  }
  function jump(code, name) {
    return '<button type="button" class="gc-md-tk" data-jump-code="' + esc(code) + '" title="打开 ' + esc(name || code) + ' 的图表">' + esc(name || code) + '<small class="num">' + esc(code) + "</small></button>";
  }

  function renderPick(k) {
    var el = $("gcLabPick");
    if (!el) return;
    var cards = presets()
      .map(function (p) {
        var t = k.core.labPreset(p.id);
        if (!t) return "";
        return (
          '<button type="button" class="gc-lab-preset' + (p.id === lab.presetId ? " on" : "") + (t.demo ? " demo" : "") + '" data-lab-preset="' + esc(p.id) + '" aria-pressed="' + (p.id === lab.presetId) + '"><b>' + esc(t.title) + "</b><span>" + esc(t.plain) + "</span></button>"
        );
      })
      .join("");
    var chips = lab.rules
      .map(function (r, i) {
        return '<span class="gc-lab-rule">' + esc(k.core.rulePlain(r)) + '<button type="button" data-lab-del="' + i + '" aria-label="删掉这一条">✕</button></span>';
      })
      .join("");
    var opts = ["RSV20", "RESI20", "IMXD20", "ER20", "CORD20", "WVMA20", "CMF20", "ALPHA54", "RSI14", "BIAS20"]
      .map(function (id) {
        var f = k.core.factorPlain(id, null);
        return '<option value="' + id + '">' + esc(f.label) + "</option>";
      })
      .join("");
    el.innerHTML =
      '<div class="gc-md-hd"><h3>① 选战法</h3><span class="gc-md-sub">点一个，下面的灯和命中名单跟着变</span></div>' +
      '<div class="gc-lab-presets">' + cards + "</div>" +
      '<p class="gc-md-note">现在用的条件（' + lab.rules.length + " 条）：" + (chips || "还没有条件，等于什么都选。") + "</p>" +
      '<details class="gc-lab-custom" id="gcLabCustom"' + (lab.customOpen ? " open" : "") + "><summary>自己加减条件</summary>" +
      '<div class="gc-md-add"><select id="gcLabFactor" aria-label="选一项指标">' + opts + '</select><select id="gcLabOp" aria-label="高于还是低于"><option value="&lt;=">不高于</option><option value="&gt;=">不低于</option></select><input type="number" id="gcLabVal" step="0.01" value="0.35" aria-label="数值（按公式里的原始刻度填）"><button type="button" class="gc-md-mini" data-lab-add>加入</button></div>' +
      '<p class="gc-md-note">数值按“公式与开源出处”里的原始刻度填（比如股价位置 35% 填 0.35）。这次打开页面已经试了 ' + lab.trials + " 组条件；试得越多，灯越难绿，这是故意的。</p></details>";
  }
  function renderLight(k, read, combo) {
    var el = $("gcLabLight");
    if (!el) return;
    var s = read.stats;
    var rows = [1, 3, 5, 10]
      .map(function (h) {
        var x = (combo && combo.horizonStats && combo.horizonStats[h]) || {};
        return (
          "<tr><th scope=\"row\">拿 " + h + " 个交易日</th><td class=\"num\">" + (x.n || 0) + '</td><td class="num">' + (isNum(x.winRate) ? x.winRate.toFixed(1) + "%" : "未核验") + '</td><td class="num ' + tone(x.medianRet) + '">' + sign(x.medianRet) + '</td><td class="num ' + tone(x.meanRet) + '">' + sign(x.meanRet) + '</td><td class="num">' + (isNum(x.payoff) ? x.payoff.toFixed(2) : "未核验") + "</td></tr>"
        );
      })
      .join("");
    el.setAttribute("data-light", read.light);
    el.innerHTML =
      '<div class="gc-md-hd"><h3>② 看灯</h3><span class="gc-md-sub">扣完费用、防过拟合之后，这个战法还靠不靠得住</span></div>' +
      '<div class="gc-lab-light"><span class="gc-lab-lamp" data-light="' + read.light + '">' + esc(read.lightLabel) + "</span><div><p class=\"gc-lab-head\">" + esc(read.headline) + "</p>" +
      (read.why ? "<p>" + esc(read.why) + "</p>" : "") +
      (read.worst ? '<p class="gc-md-note">' + esc(read.worst) + "</p>" : "") +
      '<p class="gc-lab-next">' + esc(read.next) + "</p></div></div>" +
      (s ? '<div class="gc-lab-kpis num"><span>出现次数<b>' + s.n + "</b></span><span>扣费后赚钱占比<b>" + s.winRate.toFixed(1) + '%</b></span><span>中位数<b class="' + tone(s.medianRet) + '">' + sign(s.medianRet) + "</b></span><span>赚的时候 ÷ 亏的时候<b>" + (isNum(s.payoff) ? s.payoff.toFixed(2) : "未核验") + "</b></span></div>" : "") +
      '<details class="gc-lab-how"><summary>这盏灯是怎么算的</summary><ul class="gc-th-why">' +
      read.math.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") +
      "</ul>" +
      (read.gates.length
        ? '<table class="gc-md-table"><thead><tr><th>三道检验</th><th>结果</th><th>统计原文</th></tr></thead><tbody>' +
          read.gates.map(function (g) { return '<tr><th scope="row">' + esc(g.title) + '</th><td data-gate="' + esc(g.status) + '">' + esc(g.verdict) + "</td><td>" + esc(g.detail) + "</td></tr>"; }).join("") +
          "</tbody></table>"
        : "") +
      (combo ? '<div class="gc-md-scroll"><table class="gc-md-table"><thead><tr><th>持有多久</th><th>次数</th><th>赚钱占比</th><th>中位数</th><th>平均</th><th>赚 ÷ 亏</th></tr></thead><tbody>' + rows + "</tbody></table></div>" : "") +
      "</details>";
  }
  function renderHits(k, read, combo) {
    var el = $("gcLabHits");
    if (!el) return;
    var st = state();
    var ds = dataset();
    var hits = (combo && combo.liveHits) || [];
    var usable = read.light === "GREEN" || read.light === "YELLOW";
    var list = hits
      .map(function (h) {
        var w = stockOf(h.code) || { code: h.code, name: h.name };
        var lq = st && st.liveQuotes && st.liveQuotes[h.code];
        var live = !!(lq && !lq.isSeed && isNum(Number(lq.price)) && Number(lq.price) > 0);
        var d = k.decisionFor(w);
        var stop = d && d.levels && isNum(d.levels.stop) ? d.levels.stop.toFixed(2) : "未核验";
        return (
          '<li class="gc-lab-hit" data-lab-hit="' + esc(h.code) + '">' + jump(h.code, h.name) + '<span class="num">' + (isNum(h.px) ? h.px.toFixed(2) : "未核验") + " 元</span>" +
          '<span class="gc-md-chip">' + (live ? "实时价" : esc((lastBarDate(h.code) || "日期未核验") + " 收盘价")) + "</span>" +
          '<span class="num">底线 ' + esc(stop) + "</span><span>" + esc((d && d.zoneLabel) || "价位未核验") + "</span></li>"
        );
      })
      .join("");
    el.innerHTML =
      '<div class="gc-md-hd"><h3>③ 进图表定止损</h3><span class="gc-md-sub">' + esc(read.dataNote) + "</span></div>" +
      (hits.length
        ? (usable ? "" : '<p class="gc-md-alert danger">灯是' + esc(read.lightLabel) + "：下面只是“现在满足这几条”的名单，不是买入名单。</p>") + '<ul class="gc-lab-hits">' + list + '</ul><p class="gc-md-note">点股票名进图表。底线和买入区由图表页同一套价位给出；这里不另算。</p>'
        : '<p class="gc-md-empty">' + esc(read.status === "OK" ? read.next : "没有命中名单。") + "</p>");
  }
  function renderFactors(k) {
    var box = $("gcLabFactorBox"),
      fold = $("gcLabFactors"),
      q = Q(),
      ds = dataset();
    if (!box || !fold || !fold.open || !q || !ds) return;
    var st = state();
    var mine = ((st && st.holdings) || [])
      .filter(function (h) { return h && Number(h.shares) > 0; })
      .map(function (h) { return h.code; })
      .concat(st && st.stars ? Array.from(st.stars) : [])
      .filter(function (c, i, all) { return all.indexOf(c) === i && ds.stock_bars && ds.stock_bars[c]; });
    if (!lab.code || !ds.stock_bars[lab.code]) lab.code = (st && st.activeCode && ds.stock_bars[st.activeCode] ? st.activeCode : mine[0]) || ((ds.watchlist || [])[0] || {}).code || "";
    var w = stockOf(lab.code);
    var lq = st && st.liveQuotes && st.liveQuotes[lab.code];
    var feat = w ? q.computeStockFactors(ds.stock_bars[lab.code], lq && !lq.isSeed ? lq.price : null) : null;
    var pick =
      '<div class="gc-md-add"><label for="gcLabStock">看哪只</label><select id="gcLabStock">' +
      (ds.watchlist || [])
        .filter(function (x) { return ds.stock_bars[x.code] && !/ST/i.test(x.name || ""); })
        .sort(function (a, b) { return (mine.indexOf(b.code) >= 0) - (mine.indexOf(a.code) >= 0); })
        .map(function (x) { return '<option value="' + esc(x.code) + '"' + (x.code === lab.code ? " selected" : "") + ">" + esc((mine.indexOf(x.code) >= 0 ? "★ " : "") + x.name + " " + x.code) + "</option>"; })
        .join("") +
      "</select>" + (w ? jump(w.code, w.name) : "") + "</div>";
    var ids = ["RSV20", "RESI20", "IMXD20", "ER20", "CORD20", "WVMA20", "CMF20", "ALPHA54", "RSI14", "BIAS20"];
    box.innerHTML =
      pick +
      (feat
        ? '<ul class="gc-lab-factors">' +
          ids
            .map(function (id) {
              var f = k.core.factorPlain(id, feat[id]);
              return '<li data-lab-factor="' + id + '"><b>' + esc(f.label) + '</b><span class="num">' + esc(k.core.factorValue(id, feat[id])) + "</span><p>" + esc(f.reading) + '</p><small>' + esc(f.what) + "</small></li>";
            })
            .join("") +
          "</ul>"
        : '<p class="gc-md-empty">未核验：这只股票的日线不够算体检。</p>');
  }
  function renderAnalogs() {
    var box = $("gcLabAnalogBox"),
      fold = $("gcLabAnalogs"),
      q = Q(),
      ds = dataset(),
      k = K();
    if (!box || !fold || !fold.open || !q || !ds || !k) return;
    if (!lab.code) lab.code = ((state() || {}).activeCode && ds.stock_bars[(state() || {}).activeCode] ? state().activeCode : ((ds.watchlist || [])[0] || {}).code) || "";
    var w = stockOf(lab.code);
    var u = w ? q.matchHistoricalAnalogs(ds, lab.code, { topK: 35, maxDist: lab.dist, sessionTrials: lab.trials }) : null;
    if (!u || !u.ok) return void (box.innerHTML = '<p class="gc-md-empty">未核验：这只股票的日线不够做相似比对。</p>');
    var read = k.core.labRead({ presetId: "", combo: { historicalCount: u.matchedCount, horizonStats: u.horizonStats, overfit: u.overfit, liveHits: [] }, barsAsOf: ds.as_of_date, nowMs: Date.now() });
    var top = u.topAnalogs
      .slice(0, 8)
      .map(function (t) {
        var r5 = t.fwd && t.fwd[5] ? 100 * t.fwd[5].ret : null,
          r10 = t.fwd && t.fwd[10] ? 100 * t.fwd[10].ret : null;
        return "<tr><th scope=\"row\">" + jump(t.code, t.name) + '</th><td class="num">' + esc(t.date) + '</td><td class="num">' + t.similarityPct.toFixed(0) + '%</td><td class="num ' + tone(r5) + '">' + sign(r5) + '</td><td class="num ' + tone(r10) + '">' + sign(r10) + "</td></tr>";
      })
      .join("");
    box.innerHTML =
      '<div class="gc-md-add"><span>' + esc(w.name + " " + w.code) + ' 现在的样子，和历史上比：</span><span class="gc-md-seg">' +
      [[0.65, "只要很像的"], [0.85, "比较像的"], [1.1, "大致像的"]].map(function (d) { return '<button type="button" class="gc-md-mini' + (lab.dist === d[0] ? " on" : "") + '" data-lab-dist="' + d[0] + '">' + d[1] + "</button>"; }).join("") +
      "</span></div>" +
      '<p class="gc-lab-head"><span class="gc-lab-lamp sm" data-light="' + read.light + '">' + esc(read.lightLabel) + "</span> " + esc(read.headline) + "</p>" +
      (read.why ? '<p class="gc-md-note">' + esc(read.why) + "</p>" : "") +
      '<div class="gc-md-scroll"><table class="gc-md-table"><thead><tr><th>最像的 8 次</th><th>哪一天</th><th>像几成</th><th>之后 5 天</th><th>之后 10 天</th></tr></thead><tbody>' + top + "</tbody></table></div>" +
      '<p class="gc-md-note">一共比对了 ' + u.poolTotalSamples + " 个历史交易日样本；之后的涨跌已扣 0.30% 费用，最近 11 个交易日不参与。</p>";
  }
  function renderFormula() {
    var box = $("gcLabFormulaBox"),
      fold = $("gcLabFormula"),
      q = Q(),
      k = K();
    if (!box || !fold || !fold.open || !q || !k) return;
    box.innerHTML =
      '<div class="gc-md-scroll"><table class="gc-md-table"><thead><tr><th>大白话</th><th>代号与公式</th><th>开源出处</th><th>偏买的区间</th><th>偏卖 / 回避的区间</th></tr></thead><tbody>' +
      q.GITHUB_FACTOR_DEFS.map(function (d) {
        var f = k.core.factorPlain(d.id, null);
        return '<tr><th scope="row">' + esc(f ? f.label : d.id) + "</th><td><b>" + esc(d.id) + "</b><br><code>" + esc(d.formula) + '</code></td><td><a href="' + esc(d.repoUrl) + '" target="_blank" rel="noopener">' + esc(d.repo) + " ↗</a></td><td>" + esc(d.buyZoneText) + "</td><td>" + esc(d.trimZoneText) + "</td></tr>";
      }).join("") +
      "</tbody></table></div>";
  }
  function render() {
    var host = $("gcLab"),
      k = K(),
      q = Q(),
      ds = dataset();
    if (!host || !k || !q) return;
    if (!lab.rules) lab.rules = rulesOf(lab.presetId);
    if (!lab.built) {
      lab.built = true;
      host.addEventListener("click", function (ev) {
        var p = ev.target.closest("[data-lab-preset]");
        if (p) {
          lab.presetId = p.getAttribute("data-lab-preset");
          lab.rules = rulesOf(lab.presetId);
          lab.trials++;
          return render();
        }
        var del = ev.target.closest("[data-lab-del]");
        if (del) {
          lab.rules.splice(Number(del.getAttribute("data-lab-del")), 1);
          lab.presetId = "";
          lab.trials++;
          lab.customOpen = true;
          return render();
        }
        if (ev.target.closest("[data-lab-add]")) {
          var v = Number(($("gcLabVal") || {}).value);
          if (!isFinite(v)) return;
          lab.rules.push({ factor: $("gcLabFactor").value, op: $("gcLabOp").value, val: v });
          lab.presetId = "";
          lab.trials++;
          lab.customOpen = true;
          return render();
        }
        var dist = ev.target.closest("[data-lab-dist]");
        if (dist) {
          lab.dist = Number(dist.getAttribute("data-lab-dist"));
          lab.trials++;
          return renderAnalogs();
        }
        var step = ev.target.closest("[data-lab-step]");
        if (step) {
          var to = $({ 1: "gcLabPick", 2: "gcLabLight", 3: "gcLabHits" }[step.getAttribute("data-lab-step")]);
          to && to.scrollIntoView({ block: "start", behavior: "smooth" });
        }
      });
      host.addEventListener("change", function (ev) {
        if (ev.target && ev.target.id === "gcLabStock") {
          lab.code = ev.target.value;
          renderFactors(K());
          renderAnalogs();
        }
      });
      ["gcLabFactors", "gcLabAnalogs", "gcLabFormula"].forEach(function (id) {
        var f = $(id);
        f &&
          f.addEventListener("toggle", function () {
            renderFactors(K());
            renderAnalogs();
            renderFormula();
          });
      });
      host.addEventListener(
        "toggle",
        function (ev) {
          if (ev.target && ev.target.id === "gcLabCustom") lab.customOpen = ev.target.open;
        },
        true
      );
    }
    lab.drawn = true;
    var combo = ds ? q.scanCustomFactorCombo(ds, lab.rules, lab.trials) : null;
    var read = k.core.labRead({ presetId: lab.presetId, combo: combo, barsAsOf: ds && ds.as_of_date, nowMs: Date.now() });
    host.querySelectorAll("[data-lab-step]").forEach(function (li) {
      var on = Number(li.getAttribute("data-lab-step")) === read.step;
      li.classList.toggle("on", on);
      on ? li.setAttribute("aria-current", "step") : li.removeAttribute("aria-current");
    });
    renderPick(k);
    renderLight(k, read, combo);
    renderHits(k, read, combo);
    renderFactors(k);
    renderAnalogs();
    renderFormula();
  }
  /* 行情每跳一次页面都会重画；这里只在第一次进来时画，之后只有用户动了条件才重算（统计一次要扫全池历史样本） */
  function ensure() {
    if (!lab.drawn) render();
  }
  root.GuanChaoQuantLab = { render: render, ensure: ensure };
})(typeof window !== "undefined" ? window : globalThis);
