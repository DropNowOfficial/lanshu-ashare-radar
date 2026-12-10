/* 擂台候选 C ·「Tape」：按下一交易日的钟点排。左边是睡前要知道的背景，右边是一条时间轴：
 * 开盘 30 分钟 → 盘中 → 收盘前，每个时段列出所有持仓在那一刻要看的线；最后是各自的认错线。 */
(function (root) {
  "use strict";
  var TONE = { RUNNER: "run", SEALED: "seal", BROKEN: "broken", HOLD: "hold", TRIMMED: "trim", ENTRY: "trim", WATCH: "watch", UNVERIFIED: "unv" };
  function render(vm, ui) {
    var e = ui.esc;
    var chip = function (c) {
      return '<button type="button" class="gb-chip t-' + TONE[c.tag] + '" data-gb-jump="' + e(c.code) + '"><b>' + e(c.name) + '</b><span class="num">' + e(c.pxText) + " " + e(ui.pct(c.pct, 1)) + "</span></button>";
    };
    var cards = vm.holdings.filter(function (c) { return !c.value && c.status === "OK"; });
    var stop = function (slotKey) {
      var s = vm.slots[slotKey];
      var rows = [];
      cards.forEach(function (c) {
        c.lines.forEach(function (l) {
          if (l.slot === slotKey) rows.push('<li class="gb-if k-' + e(l.kind) + (l.hit === true ? " hit" : "") + '"><button type="button" class="gb-who" data-gb-jump="' + e(c.code) + '">' + e(c.name) + '</button><span class="gb-k">' + e(ui.KIND_TEXT[l.kind]) + '</span><p><b>' + e(l.when) + "</b><br>" + e(l.then) + "</p></li>");
        });
      });
      if (slotKey === "OPEN30") vm.lead.script.forEach(function (l) { rows.push('<li class="gb-if k-' + e(l.kind) + '"><button type="button" class="gb-who" data-gb-jump="' + e(l.code) + '">' + e(l.code) + '</button><span class="gb-k">' + e(ui.KIND_TEXT[l.kind]) + '</span><p><b>' + e(l.when) + "</b><br>" + e(l.then) + "</p></li>"); });
      return '<section class="gb-stop"><header><b class="num">美东 ' + e(s.et) + "</b><span>" + e(s.label) + ' · 北京 <i class="num">' + e(s.bj) + "</i></span></header>" + (rows.length ? '<ol class="gb-ifs">' + rows.join("") + "</ol>" : '<p class="gb-note">这个时段没有要看的线。</p>') + "</section>";
    };
    var L = vm.lead, A = vm.account;
    var inv = vm.holdings.map(function (c) {
      return '<li><button type="button" class="gb-who" data-gb-jump="' + e(c.code) + '">' + e(c.name) + "</button><p>" + e(c.value ? "价值舱：不设价格止损，只看契约卡的证伪条件。" : c.status === "OK" ? c.invalidation : "价位未核验：" + (c.reason || "日线不足")) + "</p></li>";
    }).join("");
    var legs = L.legs.map(function (g) { return '<li class="' + (g.used ? "" : "off") + '"><span>' + e(g.name) + '</span><b class="num ' + ui.sideOf(g.chgPct) + '">' + (g.chgPct === null ? "--" : e(ui.pct(g.chgPct, 1))) + "</b></li>"; }).join("");
    var radar = vm.radar.map(function (r) {
      var q = r.squeeze;
      return '<li><button type="button" class="gb-who" data-gb-jump="' + e(r.code) + '">' + e(r.name) + '</button><span class="gb-dots">' + q.checks.map(function (c) { return '<span class="gb-dot ' + (c.ok === true ? "ok" : c.ok === false ? "no" : "unv") + '"></span>'; }).join("") + '</span><i class="num">' + (q.state === "UNVERIFIED" ? "未核验" : q.met + "/4") + "</i></li>";
    }).join("");
    return '<div class="gb-C"><aside class="gb-now"><p class="gb-kicker">现在 · 睡前</p><h1><span class="num">' + e(vm.at.et) + '</span> <small>' + e(vm.at.etAbbr) + " · 北京 " + e(vm.at.bj) + "</small></h1>" +
      '<div class="gb-held">' + vm.holdings.map(chip).join("") + "</div>" +
      '<section class="t-' + e(L.tone) + '"><h2>隔夜传导</h2><p class="gb-big">' + e(L.label) + '</p><ul class="gb-legs">' + legs + "</ul></section>" +
      "<section><h2>收敛雷达</h2><ul class=\"gb-radar\">" + radar + "</ul></section>" +
      "<section><h2>保级线</h2>" + (A && A.floorYuan !== null ? '<p class="gb-big num">垫子 ' + ui.yuan(A.cushionYuan) + " 元</p>" + ui.meter(A.cushionYuan, 0, A.principalYuan - A.floorYuan, { label: "保级垫" }) + '<p class="gb-note">保级线 ' + ui.yuan(A.floorYuan) + " · 已用风险预算 " + ui.yuan(A.usedYuan) + " / " + ui.yuan(A.budgetYuan) + "</p>" : '<p class="gb-note">未设置。</p>') + '<button type="button" class="gb-link" data-gb-view="viewV10" data-gb-anchor="v10OrderBox">睡前条件单 ' + (A ? A.orders.ready : 0) + " 行就绪 →</button></section></aside>" +
      '<main class="gb-line"><p class="gb-kicker">' + e(vm.at.forSession) + " · 按钟点看</p>" + stop("OPEN30") + stop("INTRADAY") + stop("CLOSE") +
      '<section class="gb-stop gb-inv"><header><b>认错线</b><span>任何一天收盘触发就执行</span></header><ul class="gb-invl">' + inv + "</ul></section></main></div>";
  }
  root.__arena = { key: "C", name: "Tape", render: render };
})(window);
