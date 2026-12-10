/* 擂台候选 B ·「Cockpit」：仪表盘式的格子。顶上一排四块读数，下面左边是持仓卡片、右边是先行信号和保级线。 */
(function (root) {
  "use strict";
  var TONE = { RUNNER: "run", SEALED: "seal", BROKEN: "broken", HOLD: "hold", TRIMMED: "trim", ENTRY: "trim", WATCH: "watch", UNVERIFIED: "unv" };
  function render(vm, ui) {
    var e = ui.esc;
    var slot = function (s) {
      var x = vm.slots[s];
      return x ? '<span class="gb-slot num" title="北京 ' + e(x.bj) + " · " + e(x.label) + '">' + e(x.et.split("–")[0]) + "</span>" : "";
    };
    var row = function (l) {
      return '<li class="gb-if k-' + e(l.kind) + (l.hit === true ? " hit" : "") + '"><span class="gb-k">' + e(ui.KIND_TEXT[l.kind] || "") + '</span><p><b>' + e(l.when) + "</b> → " + e(l.then) + "</p>" + (l.slot ? slot(l.slot) : "") + "</li>";
    };
    var card = function (c) {
      var body;
      if (c.value) body = '<p class="gb-note">价值舱 · 不设价格止损。' + (c.value.locked ? "证伪条件：" + e((c.value.falsifiers || []).join("；")) : "还没有锁定契约卡。") + "</p>";
      else if (c.status !== "OK") body = '<p class="gb-note">价位未核验：' + e(c.reason || "已收盘日线不足") + "</p>";
      else body = '<ol class="gb-ifs">' + c.lines.map(row).join("") + '</ol><p class="gb-inv">' + e(c.invalidation) + "</p>";
      return '<section class="gb-card t-' + TONE[c.tag] + '" data-gb-jump="' + e(c.code) + '" role="button" tabindex="0"><header><div><b class="gb-name">' + e(c.name) + '</b><span class="num gb-code">' + e(c.code) + '</span></div><span class="gb-tag">' + e(ui.TAG_TEXT[c.tag] || c.tag) + "</span></header>" +
        '<div class="gb-quote"><span class="gb-px num ' + ui.sideOf(c.pct) + '">' + e(c.pxText) + '</span><span class="num ' + ui.sideOf(c.pct) + '">' + e(ui.pct(c.pct)) + "</span>" + ui.sparkSvg(c.spark, 96, 30, ui.sideOf(c.pct)) + "</div>" +
        (c.held ? '<p class="gb-pos num">' + ui.yuan(c.shares) + " 股 · 成本 " + e(c.costText) + (c.pnlPct === null ? "" : " · " + e(ui.pct(c.pnlPct, 1))) + "</p>" : "") +
        (c.event ? '<p class="gb-ev e-' + e(c.event.tone) + '">' + e(c.event.label) + "</p>" : "") + body + "</section>";
    };
    var L = vm.lead, A = vm.account;
    var nSell = vm.todo.filter(function (t) { return t.kind === "sell" || t.kind === "exit"; }).length;
    var nSq = vm.radar.filter(function (r) { return r.squeeze.state === "SQUEEZE"; }).length;
    var tiles = '<div class="gb-tiles">' +
      '<div class="gb-tile"><span>今晚要盯</span><b class="num">' + nSell + '</b><i>条卖出线</i></div>' +
      '<div class="gb-tile t-' + e(L.tone) + '"><span>隔夜传导</span><b class="num">' + (L.score === null ? "--" : e(ui.pct(L.score, 1))) + "</b><i>" + e(L.status === "OK" || L.status === "PARTIAL" ? (L.bias === "HEADWIND" ? "偏弱" : L.bias === "TAILWIND" ? "偏强" : L.bias === "MIXED" ? "美韩相反" : "没有方向") : "未核验") + "</i></div>" +
      '<div class="gb-tile"><span>收敛雷达</span><b class="num">' + nSq + "/" + vm.radar.length + "</b><i>只四项齐</i></div>" +
      '<div class="gb-tile' + (A && A.pierced ? " t-broken" : "") + '"><span>保级垫</span><b class="num">' + (A && A.cushionYuan !== null ? ui.yuan(A.cushionYuan) : "--") + "</b><i>元 · 保级线 " + (A && A.floorYuan !== null ? ui.yuan(A.floorYuan / 10000) + " 万" : "--") + "</i>" + (A && A.floorYuan !== null ? ui.meter(A.cushionYuan, 0, A.principalYuan - A.floorYuan, { label: "保级垫" }) : "") + "</div></div>";
    var legs = L.legs.map(function (g) {
      var w = g.chgPct === null ? 0 : Math.min(100, Math.abs(g.chgPct) * 20);
      return '<li class="' + (g.used ? "" : "off") + '"><span>' + e(g.name) + '</span><span class="gb-bar ' + ui.sideOf(g.chgPct) + '"><i style="width:' + w + '%"></i></span><b class="num ' + ui.sideOf(g.chgPct) + '">' + (g.chgPct === null ? "--" : e(ui.pct(g.chgPct, 1))) + "</b></li>";
    }).join("");
    var radar = vm.radar.map(function (r) {
      var q = r.squeeze;
      var crowd = q.checks.filter(function (c) { return c.key === "crowd"; })[0];
      return '<div class="gb-etf" data-gb-jump="' + e(r.code) + '" role="button" tabindex="0"><div><b>' + e(r.name) + '</b><span class="num gb-code">' + e(r.code) + '</span></div><span class="gb-dots">' + q.checks.map(function (c) { return '<span class="gb-dot ' + (c.ok === true ? "ok" : c.ok === false ? "no" : "unv") + '" title="' + e(c.name) + '"></span>'; }).join("") + "</span>" +
        (crowd && crowd.value != null ? '<div class="gb-gauge"><span>拥挤度 ' + Math.round(crowd.value) + "%</span>" + ui.meter(crowd.value, 0, 100, { mark: 45, label: "拥挤度" }) + "</div>" : '<div class="gb-gauge"><span>' + e(q.state === "UNVERIFIED" ? "未核验" : "") + "</span></div>") + "</div>";
    }).join("");
    return '<div class="gb-B">' +
      '<header class="gb-top"><h1>今晚简报</h1><span class="num">北京 ' + e(vm.at.bj) + " · 美东 " + e(vm.at.et) + " " + e(vm.at.etAbbr) + " · " + e(vm.at.forSession) + "</span></header>" + tiles +
      '<div class="gb-grid"><div class="gb-main"><h2>持仓剧本</h2><div class="gb-cards">' + (vm.holdings.map(card).join("") || '<p class="gb-note">账本里没有持仓。</p>') + "</div>" +
      (vm.watch.length ? "<h2>观察名单</h2><div class=\"gb-cards\">" + vm.watch.map(card).join("") + "</div>" : "") + "</div>" +
      '<aside class="gb-side"><section class="gb-panel t-' + e(L.tone) + '"><h2>隔夜传导</h2><p class="gb-big">' + e(L.label) + '</p><ul class="gb-legs">' + legs + "</ul>" + (L.script.length ? '<ol class="gb-ifs">' + L.script.map(row).join("") + "</ol>" : '<p class="gb-note">' + e(L.detail) + "</p>") + '<button type="button" class="gb-link" data-gb-view="viewMacroAuction">全部外盘 →</button></section>' +
      '<section class="gb-panel"><h2>行业 ETF 收敛雷达</h2>' + radar + "</section>" +
      '<section class="gb-panel"><h2>风险预算</h2>' + (A && A.configured ? '<p class="gb-big num">' + ui.yuan(A.usedYuan) + " / " + ui.yuan(A.budgetYuan) + "</p>" + ui.meter(A.usedYuan, 0, A.budgetYuan, { label: "已用风险预算" }) + '<p class="gb-note">' + e(A.stateLabel) + " · 条件单 " + A.orders.ready + ' 行就绪</p><button type="button" class="gb-link" data-gb-view="viewV10">账户与双舱 →</button>' : '<p class="gb-note">未设置本金与保级线。</p>') + "</section></aside></div></div>";
  }
  root.__arena = { key: "B", name: "Cockpit", render: render };
})(window);
