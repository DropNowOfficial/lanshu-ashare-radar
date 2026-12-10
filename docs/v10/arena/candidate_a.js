/* 擂台候选 A ·「Ledger」：一栏到底的排版式简报。没有卡片和边框，只靠字号、留白和细线分层。 */
(function (root) {
  "use strict";
  var TONE = { RUNNER: "run", SEALED: "seal", BROKEN: "broken", HOLD: "hold", TRIMMED: "trim", ENTRY: "trim", WATCH: "watch", UNVERIFIED: "unv" };
  function render(vm, ui) {
    var e = ui.esc;
    var chip = function (code, name) {
      return '<button type="button" class="gb-chip" data-gb-jump="' + e(code) + '" title="打开 ' + e(name) + ' 的图表"><b>' + e(name) + '</b><span class="num">' + e(code) + "</span></button>";
    };
    var slotTag = function (slot) {
      var s = vm.slots[slot];
      return s ? '<span class="gb-slot" title="北京 ' + e(s.bj) + '"><span class="num">' + e(s.et) + "</span> " + e(s.label) + "</span>" : "";
    };
    var row = function (l) {
      return '<li class="gb-if k-' + e(l.kind) + (l.hit === true ? " hit" : "") + '"><span class="gb-k">' + e(ui.KIND_TEXT[l.kind] || "") + '</span><div class="gb-ifb"><p class="gb-when">' + e(l.when) + (l.hit === true ? '<em class="gb-hit">已触发</em>' : "") + '</p><p class="gb-then">' + e(l.then) + "</p></div>" + slotTag(l.slot) + "</li>";
    };
    var evidence = function (c) {
      var out = (c.basis || []).map(function (b) { return "<li>" + e(b) + "</li>"; });
      if (c.event) (c.event.evidence || []).forEach(function (x) { out.push("<li>" + e(x.source) + "：" + e(x.text) + '<span class="gb-asof num">' + e(x.asOf || "") + "</span></li>"); });
      if (c.news) out.push("<li>消息与盘面：" + e(c.news.label ? c.news.label + "。" : "") + e(c.news.detail) + "</li>");
      return out.join("");
    };
    var article = function (c) {
      var head = '<header class="gb-ah">' + chip(c.code, c.name) + '<span class="gb-tag t-' + TONE[c.tag] + '">' + e(ui.TAG_TEXT[c.tag] || c.tag) + '</span><span class="gb-px num ' + ui.sideOf(c.pct) + '">' + e(c.pxText) + " <i>" + e(ui.pct(c.pct)) + "</i></span></header>";
      var sub = c.held ? '<p class="gb-pos num">' + ui.yuan(c.shares) + " 股 · 成本 " + e(c.costText) + (c.pnlPct === null ? "" : ' · 浮盈 <b class="' + ui.sideOf(c.pnlPct) + '">' + e(ui.pct(c.pnlPct, 1)) + "</b>") + (c.life && c.life.soldFractionPct > 0 ? " · 已卖出 " + c.life.soldFractionPct.toFixed(0) + "%" : "") + "</p>" : "";
      var body;
      if (c.value) body = '<p class="gb-title">价值舱 · 不设价格止损</p><p class="gb-note">' + (c.value.locked ? "卖出只看契约卡上的证伪条件：" + e((c.value.falsifiers || []).join("；")) : "这只票还没有锁定契约卡：先去「双舱持仓与风控」补上，再谈持有理由。") + "</p>";
      else if (c.status !== "OK") body = '<p class="gb-title">价位未核验</p><p class="gb-note">' + e(c.reason || "已收盘日线不足，不给价位。") + "</p>";
      else body = '<p class="gb-title">' + e(c.title) + '</p><ol class="gb-ifs">' + c.lines.map(row).join("") + '</ol><p class="gb-inv"><span>认错线</span>' + e(c.invalidation) + "</p>";
      var ev = c.event ? '<p class="gb-ev e-' + e(c.event.tone) + '">' + e(c.event.label) + (c.news && c.news.label ? " · " + e(c.news.label) : "") + "</p>" : "";
      var permit = c.permitNote ? '<p class="gb-note warn">' + e(c.permitNote) + "</p>" : "";
      var det = evidence(c);
      return '<article class="gb-art">' + head + sub + ev + body + permit + (det ? '<details data-gb-key="ev-' + e(c.code) + '"><summary>依据与出处</summary><ul class="gb-evl">' + det + "</ul></details>" : "") + "</article>";
    };
    var L = vm.lead;
    var legs = L.legs.map(function (g) {
      return '<li class="' + (g.used ? "" : "off") + '"><span>' + e(g.name) + '</span><b class="num ' + ui.sideOf(g.chgPct) + '">' + (g.chgPct === null ? "--" : e(ui.pct(g.chgPct, 1))) + '</b><span class="gb-asof num">' + e(g.used ? g.asOf : g.note || "未核验") + "</span></li>";
    }).join("");
    var leadScript = L.script.map(function (l) { return '<li class="gb-if k-' + e(l.kind) + '"><span class="gb-k">' + e(ui.KIND_TEXT[l.kind]) + '</span><div class="gb-ifb"><p class="gb-when">' + e(l.when) + '</p><p class="gb-then">' + e(l.then) + "</p></div></li>"; }).join("");
    var radar = vm.radar.map(function (r) {
      var q = r.squeeze;
      var dots = q.checks.map(function (c) { return '<span class="gb-dot ' + (c.ok === true ? "ok" : c.ok === false ? "no" : "unv") + '" title="' + e(c.text) + '"></span>'; }).join("");
      var crowd = q.checks.filter(function (c) { return c.key === "crowd"; })[0];
      var track = r.track && r.track.sample ? "<li>历史战绩：" + e(r.track.summary) + "</li>" : "";
      return '<div class="gb-etf"><div class="gb-etfh">' + chip(r.code, r.name) + '<span class="gb-tag t-' + (q.state === "SQUEEZE" ? "seal" : q.state === "SETUP" ? "trim" : q.state === "UNVERIFIED" ? "unv" : "watch") + '">' + e(q.state === "SQUEEZE" ? "收敛 · 四项齐" : q.state === "SETUP" ? "差一项" : q.state === "UNVERIFIED" ? "未核验" : "不是收敛形态") + '</span><span class="gb-dots">' + dots + '<i class="num">' + q.met + "/4</i></span></div>" +
        (crowd && crowd.value !== null && crowd.value !== undefined ? '<p class="gb-gauge"><span>拥挤度 <b class="num">' + Math.round(crowd.value) + "%</b></span>" + ui.meter(crowd.value, 0, 100, { mark: 45, label: "拥挤度分位" }) + "<span>45% 以下才算冷</span></p>" : "") +
        '<p class="gb-note">' + e(q.detail) + "</p>" +
        (q.script ? '<ol class="gb-ifs">' + q.script.lines.map(function (l) { return '<li class="gb-if k-' + e(l.kind) + '"><span class="gb-k">' + e(ui.KIND_TEXT[l.kind]) + '</span><div class="gb-ifb"><p class="gb-when">' + e(l.when) + '</p><p class="gb-then">' + e(l.then) + "</p></div></li>"; }).join("") + "</ol>" : "") +
        '<details data-gb-key="sq-' + e(r.code) + '"><summary>四项检查与历史战绩</summary><ul class="gb-evl">' + q.checks.map(function (c) { return "<li>" + e(c.name) + "：" + e(c.text) + "</li>"; }).join("") + track + "</ul></details></div>";
    }).join("");
    var A = vm.account;
    var acct = A && A.configured && A.floorYuan !== null
      ? '<p class="gb-floor"><span>保级线 <b class="num">' + ui.yuan(A.floorYuan) + "</b></span>" + ui.meter(A.cushionYuan, 0, A.principalYuan - A.floorYuan, { cls: A.pierced ? "bad" : "", label: "保级垫" }) + '<span>最坏情况下还剩 <b class="num">' + ui.yuan(A.cushionYuan) + "</b> 元垫子</span></p>" +
        '<p class="gb-floor"><span>风险预算 <b class="num">' + ui.yuan(A.budgetYuan) + "</b></span>" + ui.meter(A.usedYuan, 0, A.budgetYuan, { label: "已用风险预算" }) + '<span>已用 <b class="num">' + ui.yuan(A.usedYuan) + "</b> · " + e(A.stateLabel) + "</span></p>"
      : '<p class="gb-note">这个账本没有设置本金与保级线，不计算风险预算。</p>';
    var nSell = vm.todo.filter(function (t) { return t.kind === "sell" || t.kind === "exit"; }).length;
    var head = vm.holdings.length ? "今晚要盯 " + nSell + " 条线" : "今晚没有持仓要盯";
    return '<div class="gb-A"><div class="gb-col">' +
      '<p class="gb-kicker"><span class="num">北京 ' + e(vm.at.bj) + " · 美东 " + e(vm.at.et) + " " + e(vm.at.etAbbr) + "</span> · 为" + e(vm.at.forSession) + "准备</p>" +
      '<h1 class="gb-h1">' + e(head) + '</h1><p class="gb-deck t-' + e(L.tone) + '">' + e(L.label) + (A && A.orders ? ' · <button type="button" class="gb-link" data-gb-view="viewV10" data-gb-anchor="v10OrderBox">睡前条件单 ' + A.orders.ready + " 行就绪 →</button>" : "") + "</p>" +
      (vm.todo.length ? '<ol class="gb-todo">' + vm.todo.map(function (t) { return '<li><button type="button" class="gb-todo-b" data-gb-jump="' + e(t.code) + '"><b>' + e(t.name) + "</b>" + e(t.text) + "</button></li>"; }).join("") + "</ol>" : "") +
      '<h2 class="gb-h2">持仓剧本</h2>' + (vm.holdings.map(article).join("") || '<p class="gb-note">账本里没有持仓。</p>') +
      '<h2 class="gb-h2">隔夜传导</h2><p class="gb-title t-' + e(L.tone) + '">' + e(L.label) + '</p><ul class="gb-legs">' + legs + "</ul>" + (leadScript ? '<ol class="gb-ifs">' + leadScript + "</ol>" : '<p class="gb-note">' + e(L.detail) + "</p>") +
      '<p><button type="button" class="gb-link" data-gb-view="viewMacroAuction">全部外盘与情绪 →</button></p>' +
      '<h2 class="gb-h2">行业 ETF 收敛雷达</h2>' + radar +
      '<h2 class="gb-h2">保级线与风险预算</h2>' + acct + '<p><button type="button" class="gb-link" data-gb-view="viewV10">账户与双舱 →</button></p>' +
      (vm.watch.length ? '<details class="gb-watch" data-gb-key="watch"><summary>观察名单 · ' + vm.watch.length + " 只</summary>" + vm.watch.map(article).join("") + "</details>" : "") +
      "</div></div>";
  }
  root.__arena = { key: "A", name: "Ledger", render: render };
})(window);
