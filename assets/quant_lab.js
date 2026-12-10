/* 量化因子 · 三步向导：① 选战法（大白话）→ ② 看防过拟合扣费净胜率灯 → ③ 点今日命中股进图表定止损。
 * 统计只来自 SwingQuantEngine（11 日禁运、T+1、0.30% 摩擦、Bailey 降偏夏普）；翻译和灯只来自 GuanChaoKernel.core。
 * V10.2：股票范围不再只认内置池（持仓、自选、搜索进来的池外股，只要有日线都算）；
 *        加了「自建因子工坊」——公式由 GuanChaoForge 解析成语法树再求值，样本内外体检由它算，灯由内核判。
 * 这个文件只负责把它们的输出画出来，自己不算任何数。 */
(function (root) {
  "use strict";
  var doc = root.document;
  if (!doc) return;
  var lab = { built: false, presetId: "box_dip_cmf", rules: null, trials: 1, code: "", dist: 0.85 };
  var forge = { built: false, mine: [], mineFor: null, tried: {}, draft: null, tplId: "", board: null, boardKey: "", note: "", noteTone: "", jsonMode: "" };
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
  function F() {
    return (root.GuanChaoForge && root.GuanChaoForge.core) || null;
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
  /* 一个 6 位代码是不是指数：数据集里深证成指、创业板指、沪深300 的日线也挂在 stock_bars 下面，不能当股票算 */
  function looksIndex(code) {
    var sym = root.GuanChaoSymbols;
    if (/^(399|899)\d{3}$/.test(code)) return true;
    return !!(sym && sym.isIndexKey && sym.isIndexKey("sh" + code));
  }
  /* 股票范围：内置池 + 我的持仓 + 自选 + 任何已经取到日线的票（图表上正在看的、搜索进来的池外股都算） */
  var hydrating = {};
  function universe() {
    var ds = dataset(),
      st = state();
    if (!ds) return [];
    var seen = {},
      out = [],
      lq = (st && st.liveQuotes) || {};
    var push = function (code, name, src) {
      code = String(code || "");
      if (!/^\d{6}$/.test(code) || seen[code]) return;
      seen[code] = true;
      out.push(src || { code: code, name: name || (lq[code] && lq[code].name) || code });
    };
    (ds.watchlist || []).forEach(function (w) {
      if (w) push(w.code, w.name, w);
    });
    ((st && st.holdings) || []).forEach(function (h) {
      if (h && Number(h.shares) > 0) push(h.code, h.name);
    });
    if (st && st.stars)
      Array.from(st.stars).forEach(function (c) {
        push(c);
      });
    if (st)
      [st.selectedStock, st.activeCode].forEach(function (c) {
        if (c && !looksIndex(String(c))) push(c);
      });
    Object.keys(ds.stock_bars || {}).forEach(function (c) {
      if (!looksIndex(c)) push(c);
    });
    return out;
  }
  function hasBars(code) {
    var ds = dataset();
    var b = ds && ds.stock_bars && ds.stock_bars[code];
    return Array.isArray(b) && b.length > 0;
  }
  /* 持仓 / 自选 / 正在看的票还没有日线：请主程序去核验并取（和搜索框同一条路），取到了重画 */
  function hydrateMissing() {
    var app = root.LanShuApp;
    if (!app || !app.addSilently) return;
    var todo = universe().filter(function (w) {
      return !hasBars(w.code) && !hydrating[w.code];
    });
    todo.slice(0, 6).forEach(function (w) {
      hydrating[w.code] = true;
      Promise.resolve(app.addSilently(w.code))
        .then(function () {
          var st = state();
          if (hasBars(w.code) && st && st.activeView === "viewQuantLab") render();
        })
        .catch(function () {});
    });
  }
  /* 统计用的数据集：同一份日线，股票清单换成上面的范围。未复权的备用日线不进统计（除权缺口会被当成真涨跌）。 */
  var merged = { src: null, key: "", ds: null };
  function scanDataset() {
    var ds = dataset();
    if (!ds) return null;
    var list = universe().filter(function (w) {
      var b = ds.stock_bars && ds.stock_bars[w.code];
      return Array.isArray(b) && b.length > 0 && b.degraded !== true && b.adj !== "none";
    });
    var key = list
      .map(function (w) {
        return w.code;
      })
      .join(",");
    if (merged.src !== ds || merged.key !== key) merged = { src: ds, key: key, ds: Object.assign({}, ds, { watchlist: list }) };
    return merged.ds;
  }
  function stockOf(code) {
    return (
      universe().filter(function (w) {
        return w.code === code;
      })[0] || null
    );
  }
  function holdingOf(code) {
    var st = state();
    return (
      ((st && st.holdings) || []).filter(function (h) {
        return h && h.code === code && Number(h.shares) > 0;
      })[0] || null
    );
  }
  /* 两行决策签名：为什么是现在 / 哪个价作废。文字只来自内核。 */
  function sigHtml(k, w) {
    if (!k.signatureFor) return "";
    var sig = k.signatureFor(w, holdingOf(w.code));
    if (!sig) return "";
    return '<div class="gc-sig sm" data-sig-structure="' + esc(sig.structure) + '"><p class="gc-sig-why"><b>为什么是现在</b>' + esc(sig.whyNow) + '</p><p class="gc-sig-kill"><b>哪个价作废</b>' + esc(sig.invalidationLine || "底线未核验，先不动。") + "</p></div>";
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
        var px = live ? Number(lq.price) : h.px;
        var pct = live && isNum(Number(lq.pct)) ? Number(lq.pct) : null;
        var d = k.decisionFor(w);
        var stop = d && d.levels && isNum(d.levels.stop) ? d.levels.stop.toFixed(2) : "未核验";
        return (
          '<li class="gc-lab-hit" data-lab-hit="' + esc(h.code) + '">' + jump(h.code, h.name) + '<span class="num">' + (isNum(px) ? px.toFixed(2) : "未核验") + " 元</span>" +
          (pct !== null ? '<span class="num ' + tone(pct) + '">' + sign(pct) + "</span>" : "") +
          '<span class="gc-md-chip">' + (live ? "实时价" : esc((lastBarDate(h.code) || "日期未核验") + " 收盘价")) + "</span>" +
          '<span class="num">底线 ' + esc(stop) + "</span><span>" + esc((d && d.zoneLabel) || "价位未核验") + "</span>" + sigHtml(k, w) + "</li>"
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
      .filter(function (c, i, all) { return all.indexOf(c) === i && hasBars(c); });
    var act = st && (st.selectedStock || st.activeCode);
    if (!lab.code || !hasBars(lab.code)) lab.code = (act && hasBars(act) && !looksIndex(act) ? act : mine[0]) || ((ds.watchlist || [])[0] || {}).code || "";
    var w = stockOf(lab.code);
    var lq = st && st.liveQuotes && st.liveQuotes[lab.code];
    var feat = w ? q.computeStockFactors(ds.stock_bars[lab.code], lq && !lq.isSeed ? lq.price : null) : null;
    var inPool = {};
    (ds.watchlist || []).forEach(function (x) { if (x.cat_label !== "自主接入") inPool[x.code] = true; }); // 搜索接入的票也在清单里，但不是内置池
    var pick =
      '<div class="gc-md-add"><label for="gcLabStock">看哪只</label><select id="gcLabStock">' +
      universe()
        .filter(function (x) { return hasBars(x.code) && !/ST/i.test(x.name || ""); })
        .sort(function (a, b) { return (mine.indexOf(b.code) >= 0) - (mine.indexOf(a.code) >= 0); })
        .map(function (x) { return '<option value="' + esc(x.code) + '"' + (x.code === lab.code ? " selected" : "") + ">" + esc((mine.indexOf(x.code) >= 0 ? "★ " : "") + x.name + " " + x.code + (inPool[x.code] ? "" : "（池外）")) + "</option>"; })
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
    if (!lab.code) lab.code = ((state() || {}).activeCode && hasBars((state() || {}).activeCode) && !looksIndex((state() || {}).activeCode) ? state().activeCode : ((ds.watchlist || [])[0] || {}).code) || "";
    var w = stockOf(lab.code);
    var u = w ? q.matchHistoricalAnalogs(scanDataset() || ds, lab.code, { topK: 35, maxDist: lab.dist, sessionTrials: lab.trials }) : null;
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
        if (ev.target.closest("[data-forge-jump]")) {
          var fg = $("gcForge");
          return void (fg && fg.scrollIntoView({ block: "start", behavior: "smooth" }));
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
    hydrateMissing();
    var combo = ds ? q.scanCustomFactorCombo(scanDataset() || ds, lab.rules, lab.trials) : null;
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
    renderForge();
  }
  /* ============================ 自建因子工坊 ============================
   * 公式 → GuanChaoForge.parse（白名单语法树，零 eval）→ evaluate（样本内 60% → 隔离 11 天 → 冻结样本外）
   * → GuanChaoKernel.core.factorHealth（三句大白话 + 灯）。这里只排版、存取和计「试了几次」。 */
  var KIND_LABEL = { builtin: "内置", template: "模板", mine: "我的" };
  function vault() {
    return root.GuanChaoVault || null;
  }
  function accountKey() {
    var v = vault();
    return (v && v.account && v.account()) || "local";
  }
  function localFactors(acct) {
    var v = vault();
    var rec = v && v.readFactorCache ? v.readFactorCache(acct) : null;
    if (rec) return rec.factors;
    try {
      var j = JSON.parse(root.localStorage.getItem("guanchao_factors_v1_" + acct) || "null");
      return j && Array.isArray(j.factors) ? j.factors : [];
    } catch (e) {
      return [];
    }
  }
  function cleanList(list) {
    var f = F();
    var out = [],
      seen = {};
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var v = f ? f.validateFactor(x) : { ok: false };
      if (v.ok && !seen[v.factor.id] && out.length < (f.MAX_FACTORS || 24)) {
        seen[v.factor.id] = true;
        out.push(v.factor);
      }
    });
    return out;
  }
  function loadMine() {
    var acct = accountKey();
    if (forge.mineFor === acct) return;
    forge.mineFor = acct;
    forge.mine = cleanList(localFactors(acct));
    forge.boardKey = "";
    var v = vault();
    if (!v || !v.loadFactors || !v.token) return;
    var t = v.token();
    v.loadFactors(t)
      .then(function (res) {
        if (!res || !res.ok || forge.mineFor !== acct) return;
        var next = cleanList(res.factors);
        if (JSON.stringify(next) !== JSON.stringify(forge.mine)) {
          forge.mine = next;
          forge.boardKey = "";
          renderForge();
        }
      })
      .catch(function () {});
  }
  function persistMine(okText) {
    var acct = accountKey();
    var v = vault();
    forge.boardKey = "";
    if (!v || !v.saveFactors || !v.token) {
      try {
        root.localStorage.setItem("guanchao_factors_v1_" + acct, JSON.stringify({ rev: 0, dirty: true, factors: forge.mine }));
      } catch (e) {}
      return say(okText + " 已存在这台设备上。", "ok");
    }
    say(okText + " 正在同步云端…", "ok");
    v.saveFactors(v.token(), forge.mine)
      .then(function (res) {
        if (forge.mineFor !== acct) return;
        if (res && res.ok) {
          var next = cleanList(res.factors);
          if (JSON.stringify(next) !== JSON.stringify(forge.mine)) {
            forge.mine = next;
            forge.boardKey = "";
            renderForge();
          }
          return say(okText + " 已同步到云端（账户 " + acct + "，换设备也在）。", "ok");
        }
        say(okText + " 已存在这台设备上；" + (res && res.locked ? "云端被口令锁着，解锁后再点一次保存就会同步。" : "云端暂时没连上，下次保存时会再试。"), "warn");
      })
      .catch(function () {
        say(okText + " 已存在这台设备上；云端暂时没连上。", "warn");
      });
  }
  function say(text, toneName) {
    forge.note = text || "";
    forge.noteTone = toneName || "";
    var el = $("gcForgeNote");
    if (el) {
      el.textContent = forge.note;
      el.setAttribute("data-tone", forge.noteTone);
    }
  }
  function draftOf() {
    var name = (($("gcForgeName") || {}).value || "").trim();
    var expr = (($("gcForgeExpr") || {}).value || "").trim();
    var dir = Number(($("gcForgeDir") || {}).value) === -1 ? -1 : 1;
    return { name: name, expr: expr, dir: dir };
  }
  function normExpr(e) {
    return String(e || "").replace(/\s+/g, "");
  }
  /* 这次打开页面一共试了几个因子：榜上的行数 + 试算过但没保存的草稿。试得越多，降偏夏普扣得越狠。 */
  function trialCount() {
    var f = F();
    var onBoard = {};
    f.TEMPLATES.forEach(function (t) {
      onBoard[normExpr(t.expr)] = true;
    });
    forge.mine.forEach(function (m) {
      onBoard[normExpr(m.expr)] = true;
    });
    var extra = Object.keys(forge.tried).filter(function (e) {
      return !onBoard[e];
    }).length;
    return f.BUILTINS.length + f.TEMPLATES.length + forge.mine.length + extra;
  }
  function readingOf(expr) {
    var f = F(),
      q = Q(),
      ds = dataset(),
      st = state();
    var code = (st && (st.selectedStock || st.activeCode)) || lab.code;
    if (!f || !q || !ds || !code || !hasBars(code) || looksIndex(code)) return null;
    var w = stockOf(code);
    var bars = q.cleanTradableBars ? q.cleanTradableBars(ds.stock_bars[code]) : ds.stock_bars[code];
    var r = f.compute(expr, bars, { mkt: ds.sse_bars });
    if (!r.ok) return null;
    for (var i = r.series.length - 1; i >= 0 && i >= r.series.length - 5; i--) if (isFinite(r.series[i])) return { name: (w && w.name) || code, date: bars[i].d, value: r.series[i] };
    return { name: (w && w.name) || code, date: "", value: null };
  }
  function fmtVal(v) {
    if (!isNum(v)) return "算不出来";
    var a = Math.abs(v);
    return a >= 1000 ? v.toFixed(0) : a >= 10 ? v.toFixed(2) : v.toFixed(4);
  }
  /* 边写边查：能不能用、用到了什么、这只票今天读数多少 */
  function liveCheck() {
    var f = F(),
      el = $("gcForgeMsg");
    if (!f || !el) return false;
    var d = draftOf();
    if (!d.expr) {
      el.setAttribute("data-tone", "");
      el.textContent = "还没写公式。点上面任意一个模板，就能看到一条现成的。";
      return false;
    }
    var pr = f.parse(d.expr);
    if (!pr.ok) {
      el.setAttribute("data-tone", "bad");
      el.textContent = "这条公式还不能用：" + pr.error;
      return false;
    }
    var rd = readingOf(d.expr);
    el.setAttribute("data-tone", "ok");
    el.textContent = "公式能用（用到：" + (pr.uses.length ? pr.uses.join("、") : "只有数字") + "；共 " + pr.nodes + " 个零件）。" + (rd ? (rd.value === null ? rd.name + " 的日线不够长，暂时算不出读数。" : rd.name + " " + (rd.date ? rd.date.slice(5) + " 的" : "") + "读数是 " + fmtVal(rd.value) + "。") : "") + (pr.nodes > 24 ? " 零件偏多：公式越复杂越容易是凑出来的。" : "");
    return true;
  }
  function healthCard(k, row, extraBtns) {
    var h = k.core.factorHealth(row.stats);
    var nm = row.kind === "builtin" ? (k.core.factorPlain(row.id, null) || {}).label || row.id : row.name;
    var line = function (x) {
      return '<p class="gc-forge-line" data-tone="' + esc(x.tone) + '">' + esc(x.text) + "</p>";
    };
    return (
      '<article class="gc-forge-row" data-forge-row="' + esc(row.id) + '" data-kind="' + esc(row.kind) + '" data-light="' + esc(h.light) + '">' +
      '<header><span class="gc-lab-lamp sm" data-light="' + esc(h.light) + '">' + esc(h.lightLabel) + "</span><b>" + esc(nm) + '</b><span class="gc-md-chip">' + esc(KIND_LABEL[row.kind] || "草稿") + '</span><span class="gc-forge-dir">押：数值越' + (row.dir === -1 ? "小" : "大") + "，之后越容易涨</span>" + (extraBtns || "") + "</header>" +
      '<p class="gc-forge-head">' + esc(h.headline) + "</p>" +
      line(h.aim) + line(h.money) + line(h.state) +
      (row.expr ? '<code class="gc-forge-expr">' + esc(row.expr) + "</code>" : "") +
      "</article>"
    );
  }
  function boardOf() {
    var f = F(),
      ds = scanDataset();
    if (!f || !ds) return null;
    var pool = Q() && Q().samplePool ? Q().samplePool(ds) : null;
    var trials = trialCount();
    var key = JSON.stringify(forge.mine) + "|" + trials + "|" + merged.key.length + "|" + (pool && pool.samples ? pool.samples.length : 0) + "|" + (ds.as_of_date || "");
    if (forge.boardKey !== key || forge.boardPool !== pool) {
      forge.board = f.leaderboard(ds, forge.mine, { trials: trials });
      forge.boardKey = key;
      forge.boardPool = pool;
    }
    return forge.board;
  }
  function renderBoard() {
    var el = $("gcForgeBoard"),
      lead = $("gcForgeLead"),
      k = K();
    if (!el || !k || !k.core.factorHealth) return;
    var lb = boardOf();
    if (!lb) {
      el.innerHTML = '<p class="gc-md-empty">未核验：因子引擎没有加载。</p>';
      return;
    }
    var cnt = { GREEN: 0, YELLOW: 0, RED: 0, UNVERIFIED: 0 };
    var html = lb.rows
      .map(function (r) {
        var h = k.core.factorHealth(r.stats);
        cnt[h.light] = (cnt[h.light] || 0) + 1;
        var btn = r.kind === "builtin" ? "" : '<span class="gc-forge-acts"><button type="button" class="gc-md-mini" data-forge-load="' + esc(r.id) + '">拿来改</button>' + (r.kind === "mine" ? '<button type="button" class="gc-md-mini" data-forge-del="' + esc(r.id) + '">删除</button>' : "") + "</span>";
        return healthCard(k, r, btn);
      })
      .join("");
    var sp = lb.split;
    el.innerHTML =
      (sp
        ? '<p class="gc-md-note" id="gcForgeSplit">怎么考的：前 ' + sp.isDates + " 个交易日（" + esc(sp.isStart.slice(5)) + " ~ " + esc(sp.isEnd.slice(5)) + "）是样本内，只在这一段里定「读数排前两成」的门槛；中间空出 " + sp.embargoDates + " 个交易日不用（防止答案漏过去）；最后 " + sp.oosDates + " 个交易日（" + esc(sp.oosStart.slice(5)) + " ~ " + esc(sp.oosEnd.slice(5)) + "）是冻结样本外，门槛原样搬过去，一个数都不调。信号第二天开盘买、拿 5 个交易日、来回扣 0.30%。</p>"
        : "") + html;
    if (lead)
      lead.textContent =
        "榜上 " + lb.rows.length + " 个因子（内置 10 项 + 模板 6 个 + 我的 " + forge.mine.length + " 个），这次一共算试了 " + lb.trials + " 个：绿灯 " + cnt.GREEN + "、黄灯 " + cnt.YELLOW + "、红灯 " + cnt.RED + (cnt.UNVERIFIED ? "、未核验 " + cnt.UNVERIFIED : "") + "。" +
        (cnt.GREEN ? "绿灯的才值得配合买入区和止损线去用；黄灯只观察；红灯别用。" : "现在一盏绿灯都没有——这是实话，不是坏了：最近这段行情里，没有哪个单独的因子在扣完费用、扣完「多试几次总能碰对」的水分之后还站得住。因子只能帮你排先后，不能替代买入区和止损线。");
  }
  function renderTry(k, def) {
    var el = $("gcForgeTry"),
      f = F();
    if (!el || !f) return;
    var v = f.validateFactor({ name: def.name || "草稿", expr: def.expr, dir: def.dir });
    if (!v.ok) {
      el.innerHTML = '<p class="gc-md-alert danger">' + esc(v.error) + "</p>";
      return;
    }
    forge.tried[normExpr(def.expr)] = true;
    forge.boardKey = "";
    var stats = f.evaluate(v.factor, scanDataset(), { trials: trialCount() });
    el.innerHTML = '<h4>试算结果（还没保存）</h4>' + healthCard(k, { kind: "draft", id: "draft", name: v.factor.name, expr: v.factor.expr, dir: v.factor.dir, stats: stats }, "");
    renderBoard();
  }
  function fillEditor(def, teachHtml) {
    if ($("gcForgeName")) $("gcForgeName").value = def.name || "";
    if ($("gcForgeExpr")) $("gcForgeExpr").value = def.expr || "";
    if ($("gcForgeDir")) $("gcForgeDir").value = def.dir === -1 ? "-1" : "1";
    var t = $("gcForgeTplNote");
    if (t) t.innerHTML = teachHtml || "";
    liveCheck();
  }
  function buildForge(host, k, f) {
    var tpls = f.TEMPLATES.map(function (t) {
      return '<button type="button" class="gc-forge-tpl" data-forge-tpl="' + esc(t.id) + '"><b>' + esc(t.name) + "</b><span>" + esc(t.plain) + "</span></button>";
    }).join("");
    var pal = Object.keys(f.NAMES)
      .filter(function (n) {
        return n !== "turn"; // 日线里没有换手率这一列，放出来只会让人写出算不了的公式
      })
      .map(function (n) {
        return '<button type="button" class="gc-md-mini" data-forge-ins="' + esc(n) + '" title="' + esc(f.NAMES[n]) + '">' + esc(n) + "<small>" + esc(f.NAMES[n].replace(/（.*?）/, "")) + "</small></button>";
      })
      .concat(
        Object.keys(f.FUNCS).map(function (n) {
          return '<button type="button" class="gc-md-mini" data-forge-ins="' + esc(n) + '(" title="' + esc(f.FUNCS[n].what) + '">' + esc(n) + "( )</button>";
        })
      )
      .join("");
    host.innerHTML =
      '<div class="gc-md-hd"><h3>自建因子工坊</h3><span class="gc-md-sub">自己写一条公式，立刻看它在没见过的行情里还灵不灵</span></div>' +
      '<p class="gc-lab-head" id="gcForgeLead">正在体检……</p>' +
      '<details class="gc-teach" id="gcForgeTeach"><summary>一分钟学会自己造因子</summary><ol>' +
      "<li><b>因子是什么：</b>一条算术，把每只股票每天的日线算成一个数。这个数的大小要能说明「之后几天更容易涨还是更容易跌」，才算有用。</li>" +
      "<li><b>怎么写：</b>用现成的名字（close 收盘、open 开盘、high 最高、low 最低、vol 成交量、mkt 大盘收盘）加函数（ma 平均、std 波动、max / min 区间最高最低、delay 往回看几天、rank_pct 在自己过去里排第几）和加减乘除。比如 <code>close / ma(close, 20) - 1</code> 就是「比二十日均线高出多少」。</li>" +
      "<li><b>怎么判：</b>看三句话。<i>预测准星</i>——读数的排序和之后涨跌的排序对不对得上，0 是瞎猜；<i>扣费后真钱</i>——按样本内定好的门槛，第二天开盘买、拿 5 天、来回扣 0.30% 后赚不赚；<i>近期状态</i>——样本内好、没见过的样本外也好，才给绿灯。</li>" +
      "<li><b>怎么改才不骗自己：</b>每改一次就算多试一次，灯会更难绿，这是故意的。先想清楚「这个数为什么会有用」再动手；参数用 5、10、20 这种常见的整数，别调成 17 这种只为好看的数；红灯就放弃，不要救。</li>" +
      "<li><b>这里没有「一键优化」：</b>机器替你调参数，调出来的多半只是把过去背下来了。公式由你写，考试由样本外来判。</li>" +
      "</ol></details>" +
      '<h4>先点一个模板（6 个，都能直接改）</h4><div class="gc-forge-tpls">' + tpls + "</div>" +
      '<div class="gc-forge-tplnote" id="gcForgeTplNote"></div>' +
      '<div class="gc-forge-edit">' +
      '<label class="gc-forge-f"><span>名字</span><input id="gcForgeName" type="text" maxlength="24" placeholder="给它起个自己看得懂的名字" autocomplete="off"></label>' +
      '<label class="gc-forge-f wide"><span>公式</span><input id="gcForgeExpr" type="text" maxlength="240" placeholder="例如 close / ma(close, 20) - 1" spellcheck="false" autocomplete="off" autocapitalize="off"></label>' +
      '<label class="gc-forge-f"><span>方向</span><select id="gcForgeDir"><option value="1">数值越大，之后越容易涨</option><option value="-1">数值越小，之后越容易涨</option></select></label>' +
      "</div>" +
      '<div class="gc-forge-pal" aria-label="点一下插入到公式里">' + pal + "</div>" +
      '<p class="gc-forge-msg" id="gcForgeMsg" aria-live="polite"></p>' +
      '<div class="gc-forge-btns"><button type="button" class="gc-md-addbtn" data-forge-try>试算（看灯，不保存）</button><button type="button" class="gc-md-addbtn" data-forge-save>保存到我的因子</button><button type="button" class="gc-md-mini" data-forge-export>导出 JSON</button><button type="button" class="gc-md-mini" data-forge-import>导入 JSON</button></div>' +
      '<p class="gc-forge-note" id="gcForgeNote" aria-live="polite"></p>' +
      '<div class="gc-forge-json" id="gcForgeJsonBox" hidden><textarea id="gcForgeJson" rows="6" spellcheck="false" aria-label="因子 JSON"></textarea><div class="gc-forge-btns"><button type="button" class="gc-md-mini" data-forge-json-go></button><button type="button" class="gc-md-mini" data-forge-json-close>收起</button></div></div>' +
      '<div id="gcForgeTry"></div>' +
      '<h4>滚动样本外因子体检榜（内置 + 模板 + 我的）</h4><div class="gc-forge-board" id="gcForgeBoard"></div>';
    host.addEventListener("input", function (ev) {
      if (ev.target && (ev.target.id === "gcForgeExpr" || ev.target.id === "gcForgeName")) liveCheck();
    });
    host.addEventListener("change", function (ev) {
      if (ev.target && ev.target.id === "gcForgeDir") liveCheck();
    });
    host.addEventListener("click", function (ev) {
      var kk = K(),
        ff = F();
      var tpl = ev.target.closest("[data-forge-tpl]");
      if (tpl) {
        var t = ff.TEMPLATES.filter(function (x) {
          return x.id === tpl.getAttribute("data-forge-tpl");
        })[0];
        if (!t) return;
        forge.tplId = t.id;
        fillEditor({ name: t.name, expr: t.expr, dir: t.dir }, "<p><b>它在看什么：</b>" + esc(t.teach) + "</p><p><b>怎么改才不算凑：</b>" + esc(t.tweak) + "</p>");
        return renderTry(kk, { name: t.name, expr: t.expr, dir: t.dir });
      }
      var ins = ev.target.closest("[data-forge-ins]");
      if (ins) {
        var inp = $("gcForgeExpr");
        var tok = ins.getAttribute("data-forge-ins");
        var a = typeof inp.selectionStart === "number" ? inp.selectionStart : inp.value.length;
        var b = typeof inp.selectionEnd === "number" ? inp.selectionEnd : a;
        inp.value = inp.value.slice(0, a) + tok + inp.value.slice(b);
        inp.focus();
        try {
          inp.setSelectionRange(a + tok.length, a + tok.length);
        } catch (e) {}
        return void liveCheck();
      }
      if (ev.target.closest("[data-forge-try]")) {
        if (!liveCheck()) return say("公式还不能用，先按上面那行提示改。", "warn");
        say("", "");
        return renderTry(kk, draftOf());
      }
      if (ev.target.closest("[data-forge-save]")) {
        var d = draftOf();
        var v = ff.validateFactor(d);
        if (!v.ok) return say(v.error, "warn");
        var same = forge.mine.filter(function (m) {
          return m.name === v.factor.name;
        })[0];
        if (same) v.factor.id = same.id;
        var rest = forge.mine.filter(function (m) {
          return m.id !== v.factor.id;
        });
        if (rest.length >= ff.MAX_FACTORS) return say("我的因子最多 " + ff.MAX_FACTORS + " 个，先删掉不用的。", "warn");
        forge.mine = rest.concat([v.factor]);
        forge.tried[normExpr(v.factor.expr)] = true;
        persistMine("「" + v.factor.name + "」" + (same ? "已更新。" : "已保存。"));
        return renderBoard();
      }
      var del = ev.target.closest("[data-forge-del]");
      if (del) {
        var id = del.getAttribute("data-forge-del");
        var gone = forge.mine.filter(function (m) {
          return m.id === id;
        })[0];
        forge.mine = forge.mine.filter(function (m) {
          return m.id !== id;
        });
        persistMine("「" + (gone ? gone.name : id) + "」已删除。");
        return renderBoard();
      }
      var load = ev.target.closest("[data-forge-load]");
      if (load) {
        var lid = load.getAttribute("data-forge-load");
        var src = forge.mine.concat(ff.TEMPLATES).filter(function (m) {
          return m.id === lid;
        })[0];
        if (!src) return;
        fillEditor({ name: src.name, expr: src.expr, dir: src.dir }, src.teach ? "<p><b>它在看什么：</b>" + esc(src.teach) + "</p><p><b>怎么改才不算凑：</b>" + esc(src.tweak) + "</p>" : "");
        var ed = $("gcForgeExpr");
        return void (ed && ed.scrollIntoView({ block: "center", behavior: "smooth" }));
      }
      var box = $("gcForgeJsonBox"),
        ta = $("gcForgeJson"),
        go = host.querySelector("[data-forge-json-go]");
      if (ev.target.closest("[data-forge-export]")) {
        forge.jsonMode = "export";
        box.hidden = false;
        ta.value = ff.exportJson(forge.mine);
        go.textContent = "复制";
        return say(forge.mine.length ? "这是你的 " + forge.mine.length + " 个因子。复制下来存好，换设备或发给别人都能导入。" : "还没有自建因子，导出的是一份空清单。", "ok");
      }
      if (ev.target.closest("[data-forge-import]")) {
        forge.jsonMode = "import";
        box.hidden = false;
        ta.value = "";
        ta.focus();
        go.textContent = "确认导入";
        return say("把导出的那段 JSON 粘贴到下面，再点「确认导入」。导入的公式同样要过白名单检查，不会被当成程序执行。", "ok");
      }
      if (ev.target.closest("[data-forge-json-close]")) return void (box.hidden = true);
      if (ev.target.closest("[data-forge-json-go]")) {
        if (forge.jsonMode === "export") {
          ta.select();
          var done = false;
          try {
            if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
              root.navigator.clipboard.writeText(ta.value).catch(function () {});
              done = true;
            } else done = doc.execCommand && doc.execCommand("copy");
          } catch (e) {}
          return say(done ? "已复制到剪贴板。" : "已全选，请手动复制。", "ok");
        }
        var res = ff.importJson(ta.value);
        if (!res.ok) return say("没有导入：" + res.error, "warn");
        var byId = {};
        forge.mine.forEach(function (m) {
          byId[m.id] = m;
        });
        var added = 0,
          over = 0;
        res.factors.forEach(function (x) {
          if (!byId[x.id] && Object.keys(byId).length >= ff.MAX_FACTORS) return void over++;
          byId[x.id] = x;
          added++;
        });
        forge.mine = Object.keys(byId).map(function (i) {
          return byId[i];
        });
        var why = res.rejected
          .map(function (r) {
            return "「" + r.name + "」" + r.why;
          })
          .join("；");
        box.hidden = true;
        persistMine("导入了 " + added + " 个因子" + (res.rejected.length ? "，拒收 " + res.rejected.length + " 个（" + why + "）" : "") + (over ? "，另有 " + over + " 个因为超过上限没有导入" : "") + "。");
        return renderBoard();
      }
    });
    var v = vault();
    if (v && v.onChange)
      v.onChange(function () {
        if (forge.mineFor !== accountKey()) {
          var st = state();
          loadMine();
          if (st && st.activeView === "viewQuantLab") renderForge();
        }
      });
  }
  function renderForge() {
    var host = $("gcForge"),
      k = K(),
      f = F();
    if (!host || !k) return;
    if (!f || !k.core.factorHealth) return void (host.innerHTML = '<p class="gc-md-empty">未核验：自建因子引擎没有加载。</p>');
    loadMine();
    if (!forge.built) {
      forge.built = true;
      buildForge(host, k, f);
      liveCheck();
    }
    say(forge.note, forge.noteTone);
    renderBoard();
  }
  root.GuanChaoQuantLabForge = { state: forge, trialCount: trialCount };
  /* 行情每跳一次页面都会重画；这里只在第一次进来时画，之后只有用户动了条件才重算（统计一次要扫全池历史样本） */
  function ensure() {
    if (!lab.drawn) render();
  }
  root.GuanChaoQuantLab = { render: render, ensure: ensure };
})(typeof window !== "undefined" ? window : globalThis);
