/* 观潮 · 外壳
 * 三个去处：今晚简报 · 个股图表 · 双舱持仓与风控。原来的十一个标签各归一处，作为去处里的分区。
 *   - 全局搜索：任何页面按 / 或点顶栏搜索框，持仓、最近看过、自选排在最前，池外的代码也能直接接入；选中后一步到图表。
 *   - 周期快捷栏：分时 / 五日 / 日K / 周K / 月K / 分钟 一排，驱动原有的「模式」「周期」两组按钮。
 *   - 其余开关（均线、筹码、副图、复权、缩放、浮窗）收进「图表设置」；顶栏工具收进菜单。
 * 不改动任何行情与计划的计算，只是把原有控件重新摆放。 */
(function (root) {
  "use strict";

  var QUICK_PRIMARY = [
    { key: "minute", label: "分时" },
    { key: "5d", label: "五日" },
    { key: "day", label: "日K" },
    { key: "week", label: "周K" },
    { key: "month", label: "月K" },
  ];
  var QUICK_MINUTES = [
    { key: "15m", label: "15分" },
    { key: "30m", label: "30分" },
    { key: "60m", label: "60分" },
  ];
  var PERIOD_KEYS = ["5d", "day", "week", "month", "15m", "30m", "60m"];

  function quickKey(cmode, period) {
    // 五日 = 五日分时：主程序会强制切到分时模式，这里按周期认
    if (period === "5d") return "5d";
    if (cmode === "minute") return "minute";
    return PERIOD_KEYS.indexOf(period) >= 0 ? period : "day";
  }
  function quickActions(key, period) {
    if (key === "minute") {
      var acts = [{ group: "cmode", value: "minute" }];
      if (period === "5d") acts.unshift({ group: "period", value: "day" });
      return acts;
    }
    if (key === "5d") return [{ group: "period", value: "5d" }];
    if (PERIOD_KEYS.indexOf(key) < 0) return [];
    return [
      { group: "cmode", value: "kline" },
      { group: "period", value: key },
    ];
  }
  function quickLabel(key) {
    var all = QUICK_PRIMARY.concat(QUICK_MINUTES);
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i].label;
    return "";
  }
  function pushRecent(list, code, max) {
    var out = Array.isArray(list) ? list.slice() : [];
    if (!code) return out;
    out = out.filter(function (c) {
      return c !== code;
    });
    out.unshift(code);
    return out.slice(0, max || 8);
  }

  /* 搜索排序：命中方式优先（代码全等 > 代码前缀 > 名称开头 > 名称包含 > 代码包含 > 板块），
   * 同一档内 持仓 > 最近看过 > 自选 > 其余，再按池内原顺序。 */
  function rankSearch(query, pool, ctx, limit) {
    var q = String(query == null ? "" : query)
      .trim()
      .toLowerCase();
    var max = limit || 12;
    ctx = ctx || {};
    var holdings = ctx.holdings || [],
      stars = ctx.stars || [],
      recent = ctx.recent || [];
    pool = pool || [];
    function groupOf(code) {
      if (holdings.indexOf(code) >= 0) return "持仓";
      if (recent.indexOf(code) >= 0) return "最近看过";
      if (stars.indexOf(code) >= 0) return "自选";
      return "";
    }
    function tier(code) {
      var g = groupOf(code);
      return g === "持仓" ? 0 : g === "最近看过" ? 1 : g === "自选" ? 2 : 3;
    }
    function row(it, match) {
      return { type: "stock", code: it.code, name: it.name, sector: it.sector || "", group: groupOf(it.code), match: match };
    }
    if (!q) {
      var byCode = {};
      pool.forEach(function (it) {
        byCode[it.code] = it;
      });
      var seen = {},
        out = [];
      holdings
        .concat(recent, stars)
        .forEach(function (code) {
          if (seen[code] || !byCode[code]) return;
          seen[code] = 1;
          out.push(row(byCode[code], "recent"));
        });
      return out.slice(0, max);
    }
    var hits = [];
    pool.forEach(function (it, idx) {
      var code = String(it.code || "").toLowerCase(),
        name = String(it.name || "").toLowerCase(),
        sector = String(it.sector || "").toLowerCase();
      var rank = -1,
        match = "";
      if (code === q) (rank = 0), (match = "code");
      else if (code.indexOf(q) === 0) (rank = 1), (match = "code");
      else if (name.indexOf(q) === 0) (rank = 2), (match = "name");
      else if (name.indexOf(q) > 0) (rank = 3), (match = "name");
      else if (code.indexOf(q) > 0) (rank = 4), (match = "code");
      else if (sector && sector.indexOf(q) >= 0) (rank = 5), (match = "sector");
      if (rank < 0) return;
      // 名称开头与名称包含算同一档，避免「医」把「医药X」硬排到常看的票前面
      hits.push({ it: it, rank: rank === 3 ? 2 : rank, tier: tier(it.code), idx: idx, match: match });
    });
    if (!hits.length) {
      if (/^\d{6}$/.test(q)) return [{ type: "add", query: q }];
      if (!/^\d+$/.test(q) && q.length >= 2) return [{ type: "add", query: String(query).trim() }];
      return [];
    }
    hits.sort(function (a, b) {
      return a.rank - b.rank || a.tier - b.tier || a.idx - b.idx;
    });
    return hits.slice(0, max).map(function (h) {
      return row(h.it, h.match);
    });
  }

  /* 三个去处。原来的十一个标签一个不删，各归一处；每个去处第一项是它的首页。 */
  var DESTINATIONS = [
    {
      key: "brief",
      label: "今晚简报",
      home: "viewBrief",
      views: [
        { id: "viewBrief", label: "简报" },
        { id: "viewMacroAuction", label: "外盘与情绪" },
        { id: "viewThemes", label: "板块题材" },
        { id: "viewNews", label: "快讯研判" },
      ],
    },
    {
      key: "chart",
      label: "个股图表",
      home: "viewChart",
      views: [
        { id: "viewChart", label: "图表" },
        /* 排雷页的本体在「双舱持仓与风控」；这里是它在个股图表里的直达入口（alias），看的是图上这只票，不用绕去持仓页 */
        { id: "viewRisk", label: "六维排雷", alias: true },
        { id: "viewQuantLab", label: "量化因子" },
        { id: "viewBacktest", label: "回测" },
        { id: "viewScreener", label: "全池扫描" },
      ],
    },
    {
      key: "risk",
      label: "双舱持仓与风控",
      home: "viewPortfolio",
      views: [
        { id: "viewPortfolio", label: "持仓" },
        { id: "viewV10", label: "账户与双舱" },
        { id: "viewRisk", label: "风险排雷" },
        { id: "viewStress", label: "压力推演" },
      ],
    },
  ];
  /* 一个视图归哪个去处。排雷页在两个去处都有入口：从哪边进来就留在哪边（from），没有上下文时归它的本体。 */
  function destOf(viewId, from) {
    var home = null,
      here = null;
    for (var i = 0; i < DESTINATIONS.length; i++) {
      var vs = DESTINATIONS[i].views;
      for (var j = 0; j < vs.length; j++) {
        if (vs[j].id !== viewId) continue;
        if (DESTINATIONS[i].key === from) here = from;
        if (!vs[j].alias && home === null) home = DESTINATIONS[i].key;
      }
    }
    return here || home;
  }

  var core = {
    DESTINATIONS: DESTINATIONS,
    destOf: destOf,
    QUICK_PRIMARY: QUICK_PRIMARY,
    QUICK_MINUTES: QUICK_MINUTES,
    quickKey: quickKey,
    quickActions: quickActions,
    quickLabel: quickLabel,
    pushRecent: pushRecent,
    rankSearch: rankSearch,
  };
  var api = { core: core };
  /* 收起的工具箱：谁要把视线带到里面的元素（简报的直达入口、教程的聚光灯），先把它外面的抽屉打开 */
  api.openDrawerFor = function (node) {
    for (var p = node; p; p = p.parentNode) if (p.tagName === "DETAILS" && !p.open) p.open = true;
    return node;
  };
  root.GuanChaoShell = api;
  var doc = root.document;
  if (!doc || !doc.documentElement) return;

  /* ------------------------------ 浏览器部分 ------------------------------ */
  var html = doc.documentElement;
  var KEY_RECENT = "guanchao_recent_v1";
  var ls = {
    get: function (k) {
      try {
        return root.localStorage.getItem(k);
      } catch (e) {
        return null;
      }
    },
    set: function (k, v) {
      try {
        root.localStorage.setItem(k, v);
      } catch (e) {}
    },
  };
  function $(id) {
    return doc.getElementById(id);
  }
  function el(tag, attrs, text) {
    var n = doc.createElement(tag);
    if (attrs)
      Object.keys(attrs).forEach(function (k) {
        n.setAttribute(k, attrs[k]);
      });
    if (text != null) n.textContent = text;
    return n;
  }
  function setClass(node, name, on) {
    if (node && node.classList.contains(name) !== !!on) node.classList.toggle(name, !!on);
  }
  var revealAt = 0;
  function closePopovers(except) {
    ["gc-topctl-open", "gc-minmenu-open"].forEach(function (c) {
      if (c !== except) setClass(html, c, false);
    });
  }

  // 只有这一种布局：三个去处。旧版把全部标签摊开的开关已经拿掉。
  setClass(html, "gc-simple", true);

  /* ---- 数据来源：只读主程序现有状态 ---- */
  function appState() {
    try {
      return root.LanShuApp && root.LanShuApp.getState ? root.LanShuApp.getState() : null;
    } catch (e) {
      return null;
    }
  }
  function readRecent() {
    try {
      var v = JSON.parse(ls.get(KEY_RECENT) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }
  function searchInputs() {
    var s = appState() || {};
    var wl = (s.data && s.data.watchlist) || [];
    try {
      // 带现价与涨跌幅的派生行（与左栏同源）；拿不到就退回原始池，只是不显示报价
      var sim = root.LanShuApp.getSim();
      if (sim && Array.isArray(sim.stocks) && sim.stocks.length) wl = sim.stocks;
    } catch (e) {}
    var pool = wl.map(function (w) {
      return { code: w.code, name: w.name, sector: w.sw_industry || w.sector || "", px: w.px, pct: w.ret1 };
    });
    var holdings = (s.holdings || [])
      .filter(function (h) {
        return h && Number(h.shares) > 0;
      })
      .map(function (h) {
        return h.code;
      });
    var stars = s.stars ? Array.from(s.stars) : [];
    return { pool: pool, ctx: { holdings: holdings, stars: stars, recent: readRecent() } };
  }

  /* ---- 全局搜索 ---- */
  var search = { open: false, rows: [], idx: 0, quotes: {}, remoteTimer: null, remoteSeq: 0, remoteFor: "", remoteHits: [] };
  function buildSearch() {
    var ov = el("div", { id: "gcSearchOverlay", role: "dialog", "aria-label": "搜索股票", hidden: "" });
    var box = el("div", { class: "gc-search-box" });
    var head = el("div", { class: "gc-search-head" });
    var inp = el("input", {
      id: "gcSearchInput",
      type: "text",
      class: "gc-search-input",
      placeholder: "输入代码或名称，回车直达",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
      maxlength: "28",
    });
    var close = el("button", { type: "button", class: "gc-search-close", id: "gcSearchClose" }, "取消");
    head.appendChild(inp);
    head.appendChild(close);
    var list = el("div", { class: "gc-search-list", id: "gcSearchList" });
    var foot = el("div", { class: "gc-search-foot" }, "↑↓ 选择 · 回车打开 · Esc 关闭 · 任何页面按 / 唤出");
    box.appendChild(head);
    box.appendChild(list);
    box.appendChild(foot);
    ov.appendChild(box);
    doc.body.appendChild(ov);
    inp.addEventListener("input", renderSearch);
    inp.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!search.rows.length) return;
        search.idx = (search.idx + (e.key === "ArrowDown" ? 1 : -1) + search.rows.length) % search.rows.length;
        paintActive();
      } else if (e.key === "Enter") {
        // 输入法还在选字时的回车是「上屏」，不是「打开」
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        pick(search.rows[search.idx]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeSearch();
      }
    });
    close.addEventListener("click", closeSearch);
    ov.addEventListener("mousedown", function (e) {
      if (e.target === ov) closeSearch();
    });
    list.addEventListener("click", function (e) {
      var r = e.target.closest("[data-gc-row]");
      if (r) pick(search.rows[Number(r.getAttribute("data-gc-row"))]);
    });
  }
  function fmtPct(v) {
    return typeof v === "number" && isFinite(v) ? (v >= 0 ? "+" : "") + v.toFixed(2) + "%" : "--";
  }
  function triggerRemoteSearch(qRaw) {
    var q = String(qRaw || "").trim();
    if (search.remoteTimer) root.clearTimeout(search.remoteTimer);
    if (q.length < 2 || !root.LanShuFeed || !root.LanShuFeed.searchMarketSecurities) return;
    if (search.remoteFor === q) return;
    var seq = ++search.remoteSeq;
    search.remoteTimer = root.setTimeout(function () {
      root.LanShuFeed.searchMarketSecurities(q).then(function (items) {
        if (seq !== search.remoteSeq || !search.open) return;
        search.remoteFor = q;
        search.remoteHits = Array.isArray(items) ? items : [];
        renderSearch(true);
      }).catch(function () {});
    }, 140);
  }
  function renderSearch(fromRemote) {
    var list = $("gcSearchList"),
      inp = $("gcSearchInput");
    if (!list || !inp) return;
    var qTrim = inp.value.trim();
    if (!fromRemote && search.remoteFor !== qTrim) {
      search.remoteHits = [];
      triggerRemoteSearch(qTrim);
    }
    var src = searchInputs();
    var byCode = {};
    src.pool.forEach(function (p) {
      byCode[p.code] = p;
    });
    var baseRows = rankSearch(inp.value, src.pool, src.ctx);
    var localOnly = baseRows.filter(function (r) { return r.type === "stock"; });
    var seenKeys = {};
    localOnly.forEach(function (r) { seenKeys[r.code] = 1; });
    var remoteRows = [];
    (search.remoteHits || []).forEach(function (it) {
      var key = it.kind === "index" ? it.symbol : it.code;
      if (!key || seenKeys[key]) return;
      seenKeys[key] = 1;
      remoteRows.push({
        type: "remote",
        code: it.code,
        symbol: it.symbol,
        stateKey: key,
        kind: it.kind || "stock",
        name: it.name,
        tag: it.tag || "全市场",
      });
    });
    var combined = localOnly.concat(remoteRows).slice(0, 12);
    if (!combined.length) combined = baseRows;
    search.rows = combined;
    search.idx = 0;
    list.textContent = "";
    if (!search.rows.length) {
      list.appendChild(
        el("div", { class: "gc-search-empty" }, inp.value.trim() ? "池内没有匹配。输入完整 6 位代码可以直接接入。" : "还没有持仓、自选或最近看过的股票。输入代码或名称开始。"),
      );
      return;
    }
    var lastGroup = null,
      showGroups = !inp.value.trim();
    search.rows.forEach(function (r, i) {
      if (r.type === "remote") {
        var rm = el("button", { type: "button", class: "gc-search-row", "data-gc-row": String(i) });
        var rmLeft = el("span", { class: "gc-sr-main" });
        rmLeft.appendChild(el("span", { class: "gc-sr-name" }, r.name));
        rmLeft.appendChild(el("span", { class: "gc-sr-code num" }, (r.kind === "index" ? r.symbol.toUpperCase() : r.code) + " · 全市场直连"));
        rm.appendChild(rmLeft);
        rm.appendChild(el("span", { class: "gc-sr-tag" }, r.tag));
        list.appendChild(rm);
        return;
      }
      if (r.type === "add") {
        var a = el("button", { type: "button", class: "gc-search-row gc-search-add", "data-gc-row": String(i) });
        a.appendChild(el("span", { class: "gc-sr-name" }, "全市场检索并接入「" + r.query + "」"));
        a.appendChild(el("span", { class: "gc-sr-sub" }, "支持股票简称、拼音缩写、6位代码或ETF，回车直达"));
        list.appendChild(a);
        return;
      }
      if (showGroups && r.group !== lastGroup) {
        lastGroup = r.group;
        list.appendChild(el("div", { class: "gc-search-group" }, r.group));
      }
      var p = byCode[r.code] || {};
      var b = el("button", { type: "button", class: "gc-search-row", "data-gc-row": String(i) });
      var left = el("span", { class: "gc-sr-main" });
      left.appendChild(el("span", { class: "gc-sr-name" }, r.name));
      left.appendChild(el("span", { class: "gc-sr-code num" }, r.code + (r.sector ? " · " + r.sector : "")));
      b.appendChild(left);
      if (!showGroups && r.group) b.appendChild(el("span", { class: "gc-sr-tag" }, r.group));
      var right = el("span", { class: "gc-sr-quote num" });
      right.appendChild(el("span", { class: "gc-sr-px" }, typeof p.px === "number" ? p.px.toFixed(2) : "--"));
      var pct = el("span", { class: "gc-sr-pct " + (p.pct > 0 ? "up" : p.pct < 0 ? "down" : "") }, fmtPct(p.pct));
      right.appendChild(pct);
      b.appendChild(right);
      list.appendChild(b);
    });
    paintActive();
  }
  function paintActive() {
    var rows = doc.querySelectorAll("#gcSearchList [data-gc-row]");
    for (var i = 0; i < rows.length; i++) {
      var on = Number(rows[i].getAttribute("data-gc-row")) === search.idx;
      setClass(rows[i], "active", on);
      if (on && rows[i].scrollIntoView) rows[i].scrollIntoView({ block: "nearest" });
    }
  }
  function openSearch(prefill) {
    var ov = $("gcSearchOverlay"),
      inp = $("gcSearchInput");
    if (!ov || !inp) return;
    closePopovers();
    ov.hidden = false;
    search.open = true;
    inp.value = prefill || "";
    renderSearch();
    inp.focus();
  }
  function closeSearch() {
    var ov = $("gcSearchOverlay");
    if (ov) ov.hidden = true;
    search.open = false;
  }
  /* 搜索选中之后一步到图表：不管当时在哪个去处、哪个分区 */
  function showChart() {
    if (activeView() !== "viewChart") goView("viewChart");
    showCenterPane();
  }
  function showCenterPane() {
    var b = doc.querySelector('#mobileNav [data-mob="paneCenter"]');
    if (b && !b.classList.contains("active")) b.click();
    try {
      root.scrollTo(0, 0);
    } catch (e) {}
  }
  function pick(row) {
    if (!row) return;
    closeSearch();
    if (row.type === "remote") {
      if (row.kind === "index" && root.LanShuApp && root.LanShuApp.jumpTo) {
        root.LanShuApp.jumpTo(row.symbol);
      } else if (root.LanShuApp && root.LanShuApp.resolveAndOpen) {
        root.LanShuApp.resolveAndOpen(row.code);
      } else {
        var rInp = $("inpAddCode"), rBtn = $("btnAddStock");
        if (rInp && rBtn) { rInp.value = row.code; rBtn.click(); }
      }
      showChart();
      return;
    }
    if (row.type === "add") {
      if (root.LanShuApp && root.LanShuApp.resolveAndOpen) {
        root.LanShuApp.resolveAndOpen(row.query);
      } else {
        var inp = $("inpAddCode"),
          btn = $("btnAddStock");
        if (inp && btn) {
          inp.value = row.query;
          btn.click();
        }
      }
      showChart();
      return;
    }
    if (root.LanShuApp && root.LanShuApp.jumpTo) root.LanShuApp.jumpTo(row.code);
    showChart();
  }
  api.openSearch = openSearch;
  api.closeSearch = closeSearch;

  /* ---- 周期快捷栏 ---- */
  function currentQuickKey() {
    var m = doc.querySelector("#chartModeGroup .active[data-cmode]"),
      p = doc.querySelector("#periodGroup .active[data-period]");
    return quickKey(m ? m.getAttribute("data-cmode") : "kline", p ? p.getAttribute("data-period") : "day");
  }
  function runQuick(key) {
    var cur = doc.querySelector("#periodGroup .active[data-period]");
    quickActions(key, cur ? cur.getAttribute("data-period") : "").forEach(function (a) {
      var sel = a.group === "cmode" ? '#chartModeGroup [data-cmode="' + a.value + '"]' : '#periodGroup [data-period="' + a.value + '"]';
      var b = doc.querySelector(sel);
      if (b && !b.classList.contains("active")) b.click();
    });
    syncQuick();
  }
  function syncQuick() {
    var bar = $("gcQuickBar");
    if (!bar) return;
    var key = currentQuickKey();
    var btns = bar.querySelectorAll("[data-gc-quick]");
    for (var i = 0; i < btns.length; i++) setClass(btns[i], "active", btns[i].getAttribute("data-gc-quick") === key);
    var mm = $("gcMinBtn");
    if (mm) {
      var isMin = QUICK_MINUTES.some(function (x) {
        return x.key === key;
      });
      setClass(mm, "active", isMin);
      var want = (isMin ? quickLabel(key) : "分钟") + " ▾";
      if (mm.textContent !== want) mm.textContent = want;
    }
  }
  function buildQuickBar() {
    var header = doc.querySelector("#viewChart .chart-header"),
      tools = header && header.querySelector(".ch-tools");
    if (!header || !tools) return;
    var bar = el("div", { id: "gcQuickBar", class: "gc-quick-bar" });
    var seg = el("div", { class: "gc-quick-seg", role: "group", "aria-label": "周期" });
    QUICK_PRIMARY.forEach(function (q) {
      seg.appendChild(el("button", { type: "button", class: "gc-quick-btn", "data-gc-quick": q.key }, q.label));
    });
    var minWrap = el("span", { class: "gc-min-wrap" });
    minWrap.appendChild(el("button", { type: "button", class: "gc-quick-btn", id: "gcMinBtn", "aria-haspopup": "true" }, "分钟 ▾"));
    var minMenu = el("div", { class: "gc-min-menu", id: "gcMinMenu" });
    QUICK_MINUTES.forEach(function (q) {
      minMenu.appendChild(el("button", { type: "button", class: "gc-quick-btn", "data-gc-quick": q.key }, q.label));
    });
    minWrap.appendChild(minMenu);
    seg.appendChild(minWrap);
    bar.appendChild(seg);
    bar.appendChild(el("button", { type: "button", class: "gc-tools-btn", id: "gcToolsBtn", "aria-expanded": "false" }, "图表设置"));
    header.insertBefore(bar, tools);
    bar.addEventListener("click", function (e) {
      var q = e.target.closest("[data-gc-quick]");
      if (q) {
        runQuick(q.getAttribute("data-gc-quick"));
        setClass(html, "gc-minmenu-open", false);
        return;
      }
      if (e.target.closest("#gcMinBtn")) {
        var open = !html.classList.contains("gc-minmenu-open");
        closePopovers();
        setClass(html, "gc-minmenu-open", open);
        return;
      }
      if (e.target.closest("#gcToolsBtn")) {
        var on = !html.classList.contains("gc-tools-open");
        setClass(html, "gc-tools-open", on);
        $("gcToolsBtn").setAttribute("aria-expanded", on ? "true" : "false");
        try {
          root.dispatchEvent(new root.Event("resize"));
        } catch (err) {}
      }
    });
    if (root.MutationObserver) {
      var mo = new root.MutationObserver(syncQuick);
      ["chartModeGroup", "periodGroup"].forEach(function (id) {
        var g = $(id);
        if (g) mo.observe(g, { attributes: true, subtree: true, attributeFilter: ["class"] });
      });
    }
    syncQuick();
  }

  /* ---- 页签「更多」 ---- */
  /* ---- 三个去处 + 每个去处自己的分区条 ----
   * 原有的 .c-tab 按钮原样留在 #centerTabs 里（主程序按它们切视图、切高亮），这里只做三件事：
   * 给每个按钮标上它属于哪个去处（样式据此只显示当前去处的那几个）、换成短名字、在顶栏放三个去处按钮。 */
  function activeView() {
    var t = doc.querySelector("#centerTabs .c-tab.active[data-view]");
    return t ? t.getAttribute("data-view") : null;
  }
  function goView(id) {
    if (root.LanShuApp && root.LanShuApp.switchView) root.LanShuApp.switchView(id);
    else {
      var t = doc.querySelector('#centerTabs .c-tab[data-view="' + id + '"]');
      if (t) t.click();
    }
  }
  function goDest(key) {
    // 去处按钮永远落在这个去处的首页：「今晚简报」点下去就是简报本身，不是上次停留的分区
    for (var i = 0; i < DESTINATIONS.length; i++) if (DESTINATIONS[i].key === key) goView(DESTINATIONS[i].home);
    showCenterPane();
  }
  api.goDest = goDest;
  api.goView = goView;
  function syncDest() {
    var v = activeView();
    var key = destOf(v, html.getAttribute("data-gc-dest")) || "chart";
    var al = doc.querySelectorAll("#centerTabs .c-tab[data-view-alias]");
    for (var k = 0; k < al.length; k++) setClass(al[k], "active", al[k].getAttribute("data-view-alias") === v && al[k].getAttribute("data-dest") === key);
    if (html.getAttribute("data-gc-dest") !== key) {
      html.setAttribute("data-gc-dest", key);
      try {
        root.dispatchEvent(new root.Event("resize"));
      } catch (e) {}
    }
    var bs = doc.querySelectorAll(".gc-dest-btn");
    for (var i = 0; i < bs.length; i++) {
      var on = bs[i].getAttribute("data-dest") === key;
      setClass(bs[i], "active", on);
      bs[i].setAttribute("aria-current", on ? "page" : "false");
    }
  }
  function buildDest() {
    var tabs = $("centerTabs"),
      bar = doc.querySelector("header.topbar");
    var nav = $("gcDest"); // index.html 里有占位；没有（旧缓存的页面）就现建
    if (!tabs || !bar || (nav && nav.firstChild)) return;
    DESTINATIONS.forEach(function (d) {
      d.views.forEach(function (v) {
        if (v.alias) {
          // 直达入口：不带 data-view（主程序只认本体那颗），点击由 v340_controller 的 data-risk-here 接管
          tabs.appendChild(el("button", { type: "button", class: "c-tab", "data-dest": d.key, "data-view-alias": v.id, "data-risk-here": "" }, v.label));
          return;
        }
        var t = tabs.querySelector('.c-tab[data-view="' + v.id + '"]');
        if (!t) return;
        t.setAttribute("data-dest", d.key);
        // 只换文字节点，保住里面的计数小圆点
        var done = false;
        for (var i = 0; i < t.childNodes.length; i++) {
          var n = t.childNodes[i];
          if (n.nodeType === 3 && n.textContent.trim()) {
            n.textContent = done ? "" : v.label + " ";
            done = true;
          }
        }
        tabs.appendChild(t);
      });
    });
    if (!$("gcLabToggle")) {
      var labBtn = el("button", { type: "button", id: "gcLabToggle", class: "ctrl-btn gc-lab-toggle", "data-dest": "chart", "aria-expanded": "false", title: "展开或收起小样本实验室（量化因子 · 回测 · 全池扫描，未过跨牛熊门禁，不作实盘依据）" }, "实验室 ▾");
      labBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        var on = !html.classList.contains("gc-lab-open");
        setClass(html, "gc-lab-open", on);
        labBtn.setAttribute("aria-expanded", on ? "true" : "false");
        labBtn.textContent = on ? "收起实验室 ▴" : "实验室 ▾";
      });
      tabs.appendChild(labBtn);
    }
    if (!nav) nav = el("nav", { id: "gcDest", class: "gc-dest", "aria-label": "三个去处" });
    DESTINATIONS.forEach(function (d) {
      var b = el("button", { type: "button", class: "gc-dest-btn", "data-dest": d.key }, d.label);
      b.addEventListener("click", function () {
        goDest(d.key);
      });
      nav.appendChild(b);
    });
    // 三个去处紧跟在品牌后面、搜索框前面（占位元素也挪到这里）
    var brand = bar.querySelector(".brand-cluster");
    if (brand && brand.nextSibling !== nav) bar.insertBefore(nav, brand ? brand.nextSibling : bar.firstChild);
    if (root.MutationObserver) new root.MutationObserver(syncDest).observe(tabs, { attributes: true, subtree: true, attributeFilter: ["class"] });
    syncDest();
    // 首页是今晚简报；若附录传入 ?view=view... 则直达对应归类研究工作站
    var qView = "";
    try { qView = new URLSearchParams(String((root.location && root.location.search) || "")).get("view") || ""; } catch (_e) {}
    if (qView && /^view[A-Za-z0-9]+$/.test(qView)) {
      if (qView === "viewQuantLab" || qView === "viewBacktest" || qView === "viewScreener") setClass(html, "gc-lab-open", true);
      goView(qView);
    } else if (activeView() === "viewChart" && !/#\/(elder|chart)/.test(String(root.location && root.location.hash))) goView("viewBrief");
  }

  /* ---- 顶栏：搜索入口 + 工具菜单 ---- */
  function buildTopbar() {
    var bar = doc.querySelector("header.topbar"),
      brand = bar && bar.querySelector(".brand-cluster"),
      ctl = bar && bar.querySelector(".top-controls");
    if (!bar || !ctl) return;
    var sb = el("button", { type: "button", id: "gcSearchBtn", class: "gc-search-btn", title: "搜索股票（快捷键 /）" });
    sb.appendChild(el("span", { class: "gc-search-ico", "aria-hidden": "true" }, "⌕"));
    sb.appendChild(el("span", { class: "gc-search-ph" }, "搜索股票 · 代码 / 名称"));
    sb.appendChild(el("kbd", { class: "gc-search-kbd" }, "/"));
    if (brand && brand.nextSibling) bar.insertBefore(sb, brand.nextSibling);
    else bar.insertBefore(sb, bar.firstChild);
    sb.addEventListener("click", function () {
      openSearch("");
    });
    var mb = el("button", { type: "button", id: "gcMenuBtn", class: "ctrl-btn gc-menu-btn", "aria-haspopup": "true", title: "教程、主题、刷新频率等" }, "菜单");
    bar.appendChild(mb);
    mb.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = !html.classList.contains("gc-topctl-open");
      closePopovers();
      setClass(html, "gc-topctl-open", open);
    });
    var backFam = $("btnBackFamilyHome"), chooseVer = $("btnChooseVersion"), elder = $("btnElderMode");
    if (backFam) bar.insertBefore(backFam, mb);
    if (chooseVer) bar.insertBefore(chooseVer, mb);
    if (elder) bar.insertBefore(elder, mb);
  }

  /* ---- 手机上把「数据状态」「大盘闸门」并进指数条，顶栏只占两行；桌面放回原位 ---- */
  var homes = {};
  function placeStatus() {
    var tape = $("indexTape"),
      pill = $("btnManualSync"),
      gate = $("topGateBadge");
    if (!tape || !pill || !gate) return;
    if (!homes.pill) {
      homes.pill = { parent: pill.parentNode, next: pill.nextSibling };
      homes.gate = { parent: gate.parentNode, next: gate.nextSibling };
    }
    var phone = root.matchMedia && root.matchMedia("(max-width: 860px)").matches;
    if (phone) {
      if (pill.parentNode !== tape) tape.insertBefore(pill, tape.firstChild);
      if (gate.parentNode !== tape) tape.appendChild(gate);
    } else {
      if (pill.parentNode !== homes.pill.parent) homes.pill.parent.insertBefore(pill, homes.pill.next);
      if (gate.parentNode !== homes.gate.parent) homes.gate.parent.insertBefore(gate, homes.gate.next);
    }
  }

  /* ---- 标题可点：点股票名直接换股 ---- */
  function watchTitle() {
    var name = $("chName");
    if (!name) return;
    name.setAttribute("role", "button");
    name.setAttribute("tabindex", "0");
    name.setAttribute("title", "点击换一只股票（快捷键 /）");
    name.addEventListener("click", function () {
      openSearch("");
    });
    var last = "";
    function record() {
      var s = appState();
      var code = s && s.activeCode;
      if (!code || code === last || !/^\d{6}$/.test(code)) return;
      last = code;
      ls.set(KEY_RECENT, JSON.stringify(pushRecent(readRecent(), code, 8)));
    }
    if (root.MutationObserver) new root.MutationObserver(record).observe(name, { childList: true, characterData: true, subtree: true });
    record();
    // 标题旁那行「状态 · 低吸 · 止损」与下方计划条重复，简洁布局里不显示；周期不可用之类的提示照常显示
    var meta = $("chMeta");
    function classifyMeta() {
      setClass(meta, "gc-meta-plan", /·\s*低吸\s.*·\s*止损\s|·\s*RSI14\s/.test(meta.textContent || ""));
    }
    if (meta) {
      if (root.MutationObserver) new root.MutationObserver(classifyMeta).observe(meta, { childList: true, characterData: true, subtree: true });
      classifyMeta();
    }
  }

  /* ---- 教程 / 讲堂要高亮的控件若被收起，先展开；快捷栏可代替原模式组 ---- */
  api.resolveTarget = function (selector) {
    var t = null;
    try {
      t = doc.querySelector(selector);
    } catch (e) {
      return null;
    }
    if (!t || !t.closest) return t;
    if (selector === "#chartModeGroup" && !html.classList.contains("gc-tools-open")) return $("gcQuickBar") || t;
    /* 目标收在折叠抽屉里（比如右栏「九因子评分」）：先把抽屉打开，否则高亮的是一块看不见的地方，也滚不到它 */
    for (var det = t.closest("details"); det; det = det.parentElement && det.parentElement.closest ? det.parentElement.closest("details") : null) if (!det.open && det !== t) det.open = true;
    if (t.closest(".ch-tools")) setClass(html, "gc-tools-open", true);
    else if (t.closest(".top-controls")) {
      setClass(html, "gc-topctl-open", true);
      revealAt = Date.now();
    }
    return t;
  };

  function isTyping(t) {
    if (!t) return false;
    var tag = (t.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || t.isContentEditable;
  }
  function init() {
    if ($("gcSearchOverlay")) return;
    buildTopbar();
    buildQuickBar();
    buildDest();
    buildSearch();
    watchTitle();
    placeStatus();
    (function watchScreenerTitle() {
      var stEl = $("screenerTitle");
      if (!stEl || !root.MutationObserver) return;
      var fixing = false;
      function normalizeScreener() {
        if (fixing) return;
        var txt = stEl.textContent || "";
        if (!/\d+\s*行业\s*·\s*底稿/.test(txt)) return;
        var st = appState();
        var sse = st && st.data && Array.isArray(st.data.sse_bars) && st.data.sse_bars.length ? st.data.sse_bars[st.data.sse_bars.length - 1].d : "";
        var next = txt.replace(/(\d+)\s*行业\s*·\s*底稿\s*([0-9-]+)/, function (_m, cnt, oldDate) {
          return "30申万行业(含ETF共" + cnt + "类) · 底稿 " + (sse && sse > oldDate ? sse : oldDate);
        });
        if (next !== txt) {
          fixing = true;
          stEl.textContent = next;
          fixing = false;
        }
      }
      new root.MutationObserver(normalizeScreener).observe(stEl, { childList: true, characterData: true, subtree: true });
      normalizeScreener();
    })();
    if (root.matchMedia) {
      var mq = root.matchMedia("(max-width: 860px)");
      if (mq.addEventListener) mq.addEventListener("change", placeStatus);
      else if (mq.addListener) mq.addListener(placeStatus);
    }
    doc.addEventListener("click", function (e) {
      if (Date.now() - revealAt < 120) return;
      var t = e.target;
      if (t.closest && (t.closest(".top-controls") || t.closest("#gcMenuBtn") || t.closest("#gcMinBtn"))) {
        // 菜单里的普通按钮点完即收；下拉框留着让人选
        if (t.closest(".top-controls") && !t.closest("select")) setClass(html, "gc-topctl-open", false);
        return;
      }
      closePopovers();
    });
    doc.addEventListener("keydown", function (e) {
      if (search.open) return;
      var k = e.key;
      if ((k === "/" && !isTyping(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && (k === "k" || k === "K"))) {
        e.preventDefault();
        openSearch("");
      } else if (k === "Escape") closePopovers();
    });
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
  else init();
})(typeof globalThis !== "undefined" ? globalThis : this);
