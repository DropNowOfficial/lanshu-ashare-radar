/* 观潮 · 今晚简报的版式
 * 擂台结果（docs/v10/arena/ARENA.md）：以 A「Ledger」为底——一栏排版、没有卡片边框、先说今晚要做的事；
 * 嫁接 B「Cockpit」的侧栏（先行信号首屏可见）、保级线进度条、走势小图、涨跌条；
 * 嫁接 C「Tape」的钟点：每条线标上美东几点看，今晚要做的事按钟点排。
 * 这里只把 GuanChaoBrief.build() 给的同一份结论排出来，不取数、不计算。 */
(function (root) {
  "use strict";
  var B = root.GuanChaoBrief;
  if (!B || !B.setRenderer) return;
  var TONE = { RUNNER: "run", SEALED: "seal", BROKEN: "broken", HOLD: "hold", TRIMMED: "trim", ENTRY: "trim", WATCH: "watch", UNVERIFIED: "unv" };
  var SLOT_ORDER = { OPEN30: 0, INTRADAY: 1, CLOSE: 2 };
  /* 隔夜传导的标题带正负号：颜色跟行情走（涨红跌绿），和旁边每条腿的涨跌色一致；没有方向时用灰。 */
  function leadCls(L) {
    return L && L.status === "OK" && L.bias === "TAILWIND" ? "up" : L && L.status === "OK" && L.bias === "HEADWIND" ? "down" : "t-muted";
  }
  function render(vm, ui) {
    var e = ui.esc;
    var chip = function (code, name) {
      return '<button type="button" class="gb-chip" data-gb-jump="' + e(code) + '" title="打开 ' + e(name) + ' 的图表"><b>' + e(name) + '</b><span class="num">' + e(code) + "</span></button>";
    };
    var slotTag = function (slot) {
      var s = vm.slots[slot];
      return s ? '<span class="gb-slot" title="北京 ' + e(s.bj) + '"><span class="num">美东 ' + e(s.et) + "</span>" + e(s.label) + "</span>" : "";
    };
    var ifRow = function (l) {
      return '<li class="gb-if k-' + e(l.kind) + (l.hit === true ? " hit" : "") + '"><span class="gb-k">' + e(ui.KIND_TEXT[l.kind] || "") + '</span><div class="gb-ifb"><p class="gb-when">' + e(l.when) + (l.hit === true ? '<em class="gb-hit">已触发</em>' : "") + '</p><p class="gb-then">' + e(l.then) + "</p></div>" + (l.slot ? slotTag(l.slot) : "") + "</li>";
    };
    var evidence = function (c) {
      var out = (c.basis || []).map(function (b) {
        return "<li>" + e(b) + "</li>";
      });
      if (c.event) {
        out.push("<li>" + e(c.event.detail) + "</li>");
        (c.event.evidence || []).forEach(function (x) {
          out.push("<li>" + e(x.source || "市场快讯") + "：" + e(x.text) + '<span class="gb-asof num">' + e(x.asOf || "") + "</span></li>");
        });
      }
      if (c.news) {
        out.push("<li>消息与盘面：" + e(c.news.label ? c.news.label + "。" : "") + e(c.news.detail) + "</li>");
        (c.news.evidence || []).forEach(function (x) {
          out.push("<li>" + e(x.source || "市场快讯") + "：" + e(x.text) + '<span class="gb-asof num">' + e(x.asOf || "") + "</span></li>");
        });
      }
      return out.join("");
    };
    var article = function (c) {
      var head =
        '<header class="gb-ah">' + chip(c.code, c.name) + '<span class="gb-tag t-' + TONE[c.tag] + '">' + e(ui.TAG_TEXT[c.tag] || c.tag) + "</span>" +
        '<span class="gb-quote">' + ui.sparkSvg(c.spark, 72, 24, ui.sideOf(c.pct)) + '<span class="gb-px num ' + ui.sideOf(c.pct) + '">' + e(c.pxText) + "<i>" + e(c.pxNote ? "存档价" : ui.pct(c.pct)) + "</i></span></span></header>";
      var sub = c.held
        ? '<p class="gb-pos num">' + ui.yuan(c.shares) + " 股 · 成本 " + e(c.costText) + (c.pnlPct === null ? "" : " · " + (c.pxNote ? "按存档价浮动" : "浮动") + ' <b class="' + ui.sideOf(c.pnlPct) + '">' + e(ui.pct(c.pnlPct, 1)) + "</b>") + (c.life && c.life.soldFractionPct > 0 ? " · 这一轮已卖出 " + c.life.soldFractionPct.toFixed(0) + "%" : "") + "</p>"
        : "";
      var body;
      if (c.value) body = '<p class="gb-title">价值舱 · 不设价格止损</p><p class="gb-note">' + (c.value.locked ? "卖出只看契约卡上的证伪条件：" + e((c.value.falsifiers || []).join("；")) : "这只票还没有锁定契约卡。先补上契约卡，再谈持有理由。") + ' <button type="button" class="gb-link" data-gb-view="viewV10" data-gb-anchor="v10PodBox">危机定性与契约卡 →</button></p>';
      else if (c.status !== "OK") body = '<p class="gb-title">价位未核验</p><p class="gb-note">' + e(c.reason || "已收盘日线不足，不给价位。") + "</p>";
      else body = '<p class="gb-title">' + e(c.title) + '</p><ol class="gb-ifs">' + c.lines.map(ifRow).join("") + '</ol><p class="gb-inv"><span>认错线</span>' + e(c.invalidation) + "</p>";
      var sig = c.sig && !c.value
        ? '<div class="gc-sig" data-sig-structure="' + e(c.sig.structure) + '"><p class="gc-sig-why"><b>为什么是现在</b>' + e(c.sig.whyNow) + "</p>" + (c.sig.invalidationLine ? '<p class="gc-sig-kill"><b>哪个价作废</b>' + e(c.sig.invalidationLine) + "</p>" : "") + (c.sig.headwind ? '<p class="gc-sig-news warn">' + e(c.sig.headwindNote) + "</p>" : "") + "</div>"
        : "";
      var ev = c.event ? '<p class="gb-ev e-' + e(c.event.tone) + '">' + e(c.event.label) + (c.news && c.news.label ? " · " + e(c.news.label) : "") + "</p>" : "";
      var alert = c.techAlert ? '<p class="gb-techwarn" data-tech-alert="' + e(c.code) + '" role="alert"><b>' + e(c.techAlert.badge) + "</b>" + e(c.techAlert.text) + "</p>" : "";
      var permit = c.permitNote ? '<p class="gb-note warn">' + e(c.permitNote) + "</p>" : "";
      var det = evidence(c);
      return '<article class="gb-art t-' + TONE[c.tag] + '" id="gbCard-' + e(c.code) + '">' + head + alert + sub + sig + ev + body + permit + (c.held && !c.value ? '<div class="gc-wx"><button type="button" class="gc-wx-btn" data-elder-note="' + e(c.code) + '">复制发微信长辈叮嘱</button></div>' : "") + (det ? '<details data-gb-key="ev-' + e(c.code) + '"><summary>依据与出处</summary><ul class="gb-evl">' + det + "</ul></details>" : "") + "</article>";
    };

    /* —— 隔夜传导 —— */
    var L = vm.lead;
    var legs = L.legs
      .map(function (g) {
        /* 没被采用的线（没有行情时间、过期、缺数）不画涨跌条也不报数：口径核不了的数字不上屏 */
        var v = g.used ? g.chgPct : null;
        var w = v === null ? 0 : Math.min(100, Math.abs(v) * 20);
        return '<li class="' + (g.used ? "" : "off") + '"><span class="gb-legn">' + e(g.name) + '</span><span class="gb-bar ' + ui.sideOf(v) + '"><i style="width:' + w.toFixed(0) + '%"></i></span><b class="num ' + ui.sideOf(v) + '">' + (v === null ? "--" : e(ui.pct(v, 1))) + '</b><span class="gb-asof num">' + e(g.used ? g.asOf : g.note || "未核验") + "</span></li>";
      })
      .join("");
    /* 纳指 100 与 VIX：不进加权分，只用来判「科技重挫」；VIX 同时报点位和单日涨幅（它涨是坏事，颜色按涨跌照实给） */
    var aux = (L.aux || [])
      .map(function (g) {
        var v = g.used ? g.chgPct : null;
        var w = v === null ? 0 : Math.min(100, Math.abs(v) * (g.key === "VIX" ? 4 : 20));
        return '<li class="aux ' + (g.used ? "" : "off") + '"><span class="gb-legn">' + e(g.name) + (g.used && g.key === "VIX" && g.price !== null ? ' <i class="num">' + e(g.price.toFixed(1)) + "</i>" : "") + '</span><span class="gb-bar ' + ui.sideOf(v) + '"><i style="width:' + w.toFixed(0) + '%"></i></span><b class="num ' + ui.sideOf(v) + '">' + (v === null ? "--" : e(ui.pct(v, 1))) + '</b><span class="gb-asof num">' + e(g.used ? g.asOf : g.note || "未核验") + "</span></li>";
      })
      .join("");
    var SV = L.severe || null;
    /* 首屏的高危横幅：只在「隔夜科技重挫」这一档出现。手机上外盘明细在页面底部，所以结论和点名必须先放在这里。 */
    var banner = SV
      ? '<section class="gb-alert" id="gbTechAlert" data-tier="' + e(L.tier) + '" role="alert" aria-label="隔夜科技重挫高危预警"><p class="gb-alert-h"><span class="gb-alert-tag">高危</span>' + e(SV.title) + '</p><p class="gb-alert-d num">' + e(SV.driversText) + '</p><p class="gb-alert-s">' + e(SV.summary) + '</p><details data-gb-key="tech-alert"><summary>今天的四条纪律</summary><ol class="gb-alert-l">' + SV.discipline.map(function (t) { return "<li>" + e(t) + "</li>"; }).join("") + '</ol></details><p class="gb-alert-m"><button type="button" class="gb-link" data-gb-view="viewBrief" data-gb-anchor="gbLead">外盘逐项明细与行情时间 ↓</button></p></section>'
      : "";
    var lead =
      '<section class="gb-sec" id="gbLead"><h2 class="gb-h2">隔夜传导</h2><p class="gb-title ' + leadCls(L) + '">' + e(L.label) + '</p><ul class="gb-legs">' + legs + aux + "</ul>" +
      (L.script.length ? '<ol class="gb-ifs">' + L.script.map(ifRow).join("") + "</ol>" : '<p class="gb-note">' + (L.status === "UNVERIFIED" ? "能核验的外盘线不够，今晚不给方向。每条线缺什么写在它下面。" : e(L.detail)) + "</p>") +
      '<p class="gb-more"><button type="button" class="gb-link" data-gb-view="viewMacroAuction">集合竞价实战台 · 外盘与情绪 →</button></p></section>';

    /* —— 行业 ETF 收敛雷达 —— */
    var SQ_TEXT = { SQUEEZE: "收敛 · 四项齐", SETUP: "差一项", NONE: "不是收敛形态", UNVERIFIED: "未核验" };
    var SQ_TONE = { SQUEEZE: "seal", SETUP: "trim", NONE: "watch", UNVERIFIED: "unv" };
    var radar = vm.radar
      .map(function (r) {
        var q = r.squeeze;
        var dots = q.checks
          .map(function (c) {
            return '<span class="gb-dot ' + (c.ok === true ? "ok" : c.ok === false ? "no" : "unv") + '" title="' + e(c.name + "：" + c.text) + '"></span>';
          })
          .join("");
        var crowd = q.checks.filter(function (c) {
          return c.key === "crowd";
        })[0];
        var track = r.track && r.track.sample ? "<li>历史战绩：" + e(r.track.summary) + "</li>" : r.track ? "<li>历史战绩：这段日线里四项齐一次也没有出现过。</li>" : "";
        return (
          '<div class="gb-etf"><div class="gb-etfh">' + chip(r.code, r.name) + '<span class="gb-tag t-' + SQ_TONE[q.state] + '">' + e(SQ_TEXT[q.state] || q.state) + "</span>" + (q.checks.length ? '<span class="gb-dots">' + dots + '<i class="num">' + q.met + "/4</i></span>" : "") + "</div>" +
          (crowd && crowd.value !== null && crowd.value !== undefined ? '<p class="gb-gauge"><span>拥挤度 <b class="num">' + Math.round(crowd.value) + "%</b></span>" + ui.meter(crowd.value, 0, 100, { mark: 45, cls: crowd.ok ? "ok" : "", label: "拥挤度分位，45% 以下才算冷" }) + "<span>冷线 45%</span></p>" : "") +
          '<p class="gb-note">' + e(q.detail) + "</p>" +
          (q.script ? '<ol class="gb-ifs">' + q.script.lines.map(ifRow).join("") + "</ol>" : "") +
          (q.checks.length || track ? '<details data-gb-key="sq-' + e(r.code) + '"><summary>四项检查与历史战绩</summary><ul class="gb-evl">' + q.checks.map(function (c) { return "<li>" + e(c.name) + "：" + e(c.text) + "</li>"; }).join("") + track + (q.asOf ? '<li>截至 <span class="num">' + e(q.asOf) + "</span> 的已收盘日线</li>" : "") + "</ul></details>" : "") +
          "</div>"
        );
      })
      .join("");

    /* —— 消息与盘面 —— */
    var NT_TONE = { TRAP: "broken", CONFIRMED: "run", NEUTRAL: "watch", NO_NEWS: "watch", UNVERIFIED: "unv" };
    var NT_TEXT = { TRAP: "利好出货", CONFIRMED: "消息与盘面一致", NEUTRAL: "没有背离", NO_NEWS: "没有消息", UNVERIFIED: "未核验" };
    var div = vm.divergences.length
      ? vm.divergences
          .map(function (d) {
            return '<div class="gb-div"><div class="gb-etfh">' + chip(d.code, d.name) + '<span class="gb-tag t-' + NT_TONE[d.news.kind] + '">' + e(NT_TEXT[d.news.kind] || d.news.kind) + '</span></div><p class="gb-note">' + e(d.event.label) + "。" + e(d.news.detail) + "</p></div>";
          })
          .join("")
      : '<p class="gb-note">持仓和观察名单里今天没有碰涨跌停的票，没有要对照的。</p>';

    /* —— 保级线与风险预算 —— */
    var A = vm.account;
    var acct = "";
    if (A && A.configured) {
      acct += '<div class="gb-fl2">';
      if (A.floorYuan !== null)
        acct += '<div class="gb-floor"><p class="gb-fl-h"><span>保级线</span><b class="num">' + ui.yuan(A.floorYuan) + "</b></p>" + ui.meter(A.cushionYuan, 0, A.principalYuan - A.floorYuan, { cls: A.pierced ? "bad" : "ok", label: "保级垫" }) + '<p class="gb-fl-n">' + (A.pierced ? "持仓全部打到止损会跌穿保级线" : '持仓全部打到止损，还剩 <b class="num">' + ui.yuan(A.cushionYuan) + "</b> 元垫子") + "</p></div>";
      acct += '<div class="gb-floor"><p class="gb-fl-h"><span>风险预算</span><b class="num">' + ui.yuan(A.budgetYuan) + "</b></p>" + ui.meter(A.usedYuan, 0, A.budgetYuan, { label: "已用风险预算" }) + '<p class="gb-fl-n">已用 <b class="num">' + ui.yuan(A.usedYuan) + "</b> 元 · " + e(A.stateLabel) + "</p>" + (A.reserveNote ? '<p class="gb-fl-n warn" id="gbReserveNote">' + e(A.reserveNote) + "（共 " + ui.yuan(A.reservedYuan) + " 元）</p>" : "") + (A.uncountedCount ? '<p class="gb-fl-n warn">另有 ' + A.uncountedCount + " 只连成本和现价都没有，没法预留，未计入。</p>" : "") + "</div>";
      acct += "</div>";
      acct += '<ul class="gb-facts">' + (A.starPermitted ? "" : "<li>科创板权限未开：688 只看不下单，同方向用 588200 / 512480。</li>") + "<li>货币 ETF 底盘：" + (A.moneyEtfYuan > 0 ? '<span class="num">' + ui.yuan(A.moneyEtfYuan) + "</span> 元" : "还没有登记（511990 / 511880 计入日均资产）") + "</li></ul>";
    } else acct = '<p class="gb-note">这个账本没有设置本金与保级线，不计算风险预算。</p>';
    var links =
      '<p class="gb-more">' +
      '<button type="button" class="gb-link" data-gb-view="viewV10" data-gb-anchor="v10OrderBox">睡前条件单' + (A && A.orders ? " · " + A.orders.ready + " 行就绪" : "") + " →</button>" +
      '<button type="button" class="gb-link" data-gb-view="viewV10">账户与双舱 →</button>' +
      '<button type="button" class="gb-link" data-gb-view="viewV10" data-gb-anchor="v10PodBox">危机定性 →</button>' +
      '<button type="button" class="gb-link" data-gb-view="viewStress">压力推演 →</button></p>';
    var floor = '<section class="gb-sec gb-floorbox" id="gbFloor" aria-label="保级线与风险预算">' + acct + links + "</section>";

    /* —— 今晚要做的事：按钟点排 —— */
    var todo = vm.todo.slice().sort(function (a, b) {
      return (SLOT_ORDER[a.slot] === undefined ? 9 : SLOT_ORDER[a.slot]) - (SLOT_ORDER[b.slot] === undefined ? 9 : SLOT_ORDER[b.slot]);
    });
    var nSell = todo.filter(function (t) {
      return t.kind === "sell" || t.kind === "exit";
    }).length;
    var nUnv = todo.filter(function (t) {
      return t.kind === "unverified";
    }).length;
    var h1 = !vm.holdings.length ? "今晚没有持仓要盯" : nSell ? "今晚要盯 " + nSell + " 条线" : "今晚没有要动手的线";
    if (nUnv) h1 += "，" + nUnv + " 只价位未核验";
    var todoHtml = todo.length
      ? '<ol class="gb-todo">' +
        todo
          .map(function (t) {
            var s = t.slot ? vm.slots[t.slot] : null;
            return '<li class="k-' + e(t.kind) + '"><button type="button" class="gb-todo-b" data-gb-jump="' + e(t.code) + '"><span class="gb-todo-t num">' + (s ? e(s.et.split("–")[0]) : "--:--") + '</span><span class="gb-todo-x"><b>' + e(t.name) + "</b>" + e(t.text) + "</span></button></li>";
          })
          .join("") +
        "</ol>"
      : "";
    return (
      '<div class="gb-brief"><div class="gb-wrap">' +
      '<header class="gb-hero"><p class="gb-kicker"><span class="num">北京 ' + e(vm.at.bj) + " · 美东 " + e(vm.at.et) + " " + e(vm.at.etAbbr) + "</span> · 为" + e(vm.at.forSession) + '准备</p><h1 class="gb-h1">' + e(h1) + "</h1>" + (banner || '<p class="gb-deck ' + leadCls(L) + '">' + e(L.label) + "</p>") + todoHtml + floor + "</header>" +
      '<main class="gb-main"><h2 class="gb-h2">持仓剧本</h2>' + (vm.holdings.map(article).join("") || '<p class="gb-note">账本里没有持仓。</p>') +
      (vm.watch.length ? '<details class="gb-watch" data-gb-key="watch"><summary>观察名单 · ' + vm.watch.length + " 只的买入剧本</summary>" + vm.watch.map(article).join("") + "</details>" : "") +
      "</main>" +
      '<aside class="gb-side">' + lead +
      '<section class="gb-sec" id="gbRadar"><h2 class="gb-h2">行业 ETF 收敛雷达</h2>' + radar + '<p class="gb-more"><button type="button" class="gb-link" data-gb-view="viewThemes">板块题材与拥挤度 →</button></p></section>' +
      '<section class="gb-sec" id="gbNewsTape"><h2 class="gb-h2">消息与盘面</h2>' + div + '<p class="gb-more"><button type="button" class="gb-link" data-gb-view="viewNews">全部快讯 →</button></p></section>' +
      "</aside></div></div>"
    );
  }
  B.setRenderer(render);
})(typeof window !== "undefined" ? window : this);
