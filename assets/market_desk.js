(function (root) {
  "use strict";
  var doc = root.document;
  var ui = { built: false, focus: "", flow: null, flowFor: "", flowAt: 0, results: null, searchSeq: 0, searchTimer: 0, adding: {}, notice: "", clockTimer: 0 };
  var SOURCE_ZH = { eastmoney_zt_pool: "东方财富涨停池", sina_hs_a: "新浪全市场行情（降级：没有连板数和行业）", kv_cohort: "本站昨日收盘留存名单", tencent_l1: "腾讯行情 L1" };
  var TAG_ZH = { SEAT: "席位", FLOW: "资金", RISK: "风险" };
  var TONE = { hot: "danger", warm: "warn", muted: "neutral", cold: "ok" };

  function K() {
    return root.GuanChaoKernel || null;
  }
  function app() {
    return root.LanShuApp || null;
  }
  function $(id) {
    return doc.getElementById(id);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isNum(v) {
    return typeof v === "number" && isFinite(v);
  }
  function pct(v, d) {
    return isNum(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d === undefined ? 2 : d) + "%" : "未核验";
  }
  function tone(v) {
    return !isNum(v) || v === 0 ? "flat" : v > 0 ? "up" : "down";
  }
  function lots(v) {
    return isNum(v) ? Math.round(v).toLocaleString("en-US") + " 手" : "未核验";
  }
  function bjTime(iso) {
    var ms = Date.parse(iso || "");
    return isFinite(ms) ? new Date(ms + 8 * 3600000).toISOString().slice(11, 19) : "";
  }
  function bjStamp(iso) {
    var ms = Date.parse(iso || "");
    return isFinite(ms) ? new Date(ms + 8 * 3600000).toISOString().slice(5, 16).replace("T", " ") : "";
  }
  function jump(code, name) {
    return '<button type="button" class="gc-md-tk" data-jump-code="' + esc(code) + '" title="打开 ' + esc(name || code) + ' 的图表">' + esc(name || code) + '<small class="num">' + esc(code) + "</small></button>";
  }
  function state() {
    var a = app();
    try {
      return a && a.getState ? a.getState() : null;
    } catch (e) {
      return null;
    }
  }

  function tapeRows() {
    var st = state();
    if (!st) return [];
    var sim = null;
    try {
      sim = app().getSim();
    } catch (e) {
      sim = null;
    }
    var byCode = {};
    ((sim && sim.stocks) || []).forEach(function (r) {
      byCode[r.code] = r;
    });
    var held = (st.holdings || []).filter(function (h) {
      return h && /^\d{6}$/.test(String(h.code)) && Number(h.shares) > 0;
    });
    var rows = held.map(function (h) {
      return { code: h.code, holding: h, starred: st.stars && st.stars.has(h.code) };
    });
    Array.from(st.stars || []).forEach(function (c) {
      if (/^\d{6}$/.test(String(c)) && !rows.some(function (r) { return r.code === c; })) rows.push({ code: c, holding: null, starred: true });
    });
    rows.forEach(function (r) {
      r.stock = byCode[r.code] || null;
      r.quote = (st.liveQuotes && st.liveQuotes[r.code]) || null;
      r.name = (r.stock && r.stock.name) || (r.quote && r.quote.name) || (r.holding && r.holding.name) || r.code;
    });
    return rows.slice(0, 24);
  }

  function renderClock() {
    var el = $("gcDeskClock"),
      k = K();
    if (!el || !k) return;
    var c = k.core.auctionClock(Date.now());
    var left = "";
    if (isNum(c.secondsToNext) && c.secondsToNext > 0 && c.secondsToNext < 4 * 3600) {
      var m = Math.floor(c.secondsToNext / 60),
        s = c.secondsToNext % 60;
      left = "距下一段还有 " + (m ? m + " 分 " : "") + s + " 秒";
    }
    el.innerHTML =
      '<div class="gc-md-clock-main"><b class="num">北京 ' + esc(c.hms) + '</b><span class="num">' + esc(c.etLabel || "") + "</span></div>" +
      '<div class="gc-md-phase ' + (c.isAuction ? (c.cancelable ? "warn" : "live") : "idle") + '"><b>' + esc(c.label) + "</b>" + (left ? '<span class="num">' + esc(left) + "</span>" : "") + "</div>" +
      '<p class="gc-md-clock-note">' + esc(c.note || c.calendarNote || "") + "</p>";
  }

  function renderTemp() {
    var el = $("gcTempCard"),
      k = K();
    if (!el || !k) return;
    var t = k.temperatureNow();
    var scored = t.status === "OK" && t.score !== null;
    el.innerHTML =
      '<div class="gc-md-hd"><h3>盘面温度</h3><span class="gc-md-sub">全站只有这一个温度：6 个宽基指数的日内位置 + 封板与炸板的比例</span></div>' +
      '<div class="gc-md-temp"><div class="gc-md-temp-score ' + esc(TONE[t.tone] || "neutral") + '"><b class="num">' + (scored ? t.score : "未核验") + "</b><span>" + (scored ? esc(t.label) : "不出数") + "</span></div>" +
      '<ul class="gc-md-temp-parts">' +
      t.components
        .map(function (c) {
          return "<li><span>" + esc(c.label) + "</span><b>" + esc(c.value) + "</b></li>";
        })
        .join("") +
      "</ul></div>" +
      (t.shapeText ? '<p class="gc-md-alert danger">' + esc(t.shapeText) + "</p>" : "") +
      (t.note ? '<p class="gc-md-note">' + esc(t.note) + "</p>" : "") +
      '<p class="gc-md-asof num">' + (t.asOf ? "指数行情截至 " + esc(t.asOf) + " 北京时间" : "指数行情时间未核验") + "</p>";
  }

  function tapeRow(r, k) {
    var a = k.auctionFor(r.code);
    var q = r.quote;
    var live = q && !q.isSeed;
    var cells;
    if (a.status === "OK") {
      cells =
        '<td class="num ' + tone(a.gapPct) + '"><b>' + a.virtualPx.toFixed(2) + "</b><small>虚拟" + (a.phase === "CLOSE_CALL" ? "收盘价" : "开盘价") + "</small></td>" +
        '<td class="num ' + tone(a.gapPct) + '"><b>' + pct(a.gapPct) + "</b><small>" + (a.gapPct >= 0 ? "高开" : "低开") + "</small></td>" +
        '<td class="num">' + lots(a.matchedLots) + "<small>已匹配</small></td>" +
        '<td class="num"><span class="up">' + lots(a.unmatchedBuyLots) + '</span> / <span class="down">' + lots(a.unmatchedSellLots) + "</span><small>未匹配 买 / 卖</small></td>" +
        '<td class="num ' + tone(a.committeeRatio) + '">' + pct(a.committeeRatio, 1) + "<small>委比 · 委差 " + (isNum(a.committeeDiff) ? Math.round(a.committeeDiff).toLocaleString("en-US") : "未核验") + "</small></td>";
    } else {
      cells =
        '<td class="num ' + tone(live ? q.pct : null) + '"><b>' + (live && isNum(q.price) && q.price > 0 ? q.price.toFixed(2) : "未核验") + "</b><small>最新价</small></td>" +
        '<td class="num ' + tone(live ? q.pct : null) + '"><b>' + (live ? pct(q.pct) : "未核验") + "</b><small>今日涨跌</small></td>" +
        '<td class="num ' + tone(a.openGapPct) + '">' + (isNum(a.openGapPct) ? pct(a.openGapPct) : "未核验") + "<small>开盘跳空</small></td>" +
        '<td class="num" colspan="2"><span class="gc-md-off">' + esc(a.label) + "</span></td>";
    }
    var flags =
      (a.cancelTrap ? '<p class="gc-md-alert danger">' + esc(a.cancelTrap.text) + "</p>" : "") +
      (a.closing ? '<p class="gc-md-alert ' + (a.closing.kind === "DUMP" ? "danger" : "ok") + '">' + esc(a.closing.text) + "</p>" : "") +
      (!a.cancelTrap && !a.closing && a.lines && a.lines.length ? '<p class="gc-md-line">' + esc(a.lines[0]) + "</p>" : "");
    k.loadCatalysts(r.code);
    var pb = k.auctionPlaybookFor(r.stock || { code: r.code, name: r.name }, r.holding);
    var book =
      pb.status === "OK"
        ? '<ul class="gc-md-book">' +
          pb.lines
            .map(function (l) {
              return '<li><span class="gc-md-tag ' + esc(l.tag) + '">' + esc(TAG_ZH[l.tag] || l.tag) + "</span><span>如果 " + esc(l.when) + "，就 " + esc(l.then) + '</span><cite class="num">依据：' + esc(l.evidence.time || "时间未核验") + "《" + esc(l.evidence.title) + "》</cite></li>";
            })
            .join("") +
          "</ul>"
        : '<p class="gc-md-note">' + (pb.status === "UNVERIFIED" ? "公告与快讯未核验（还没取到），不出竞价剧本。" : "近 80 小时没有龙虎榜、席位、减持或监管类快讯，竞价按原剧本执行。") + "</p>";
    return (
      '<tbody class="gc-md-row' + (ui.focus === r.code ? " on" : "") + '" data-tape-code="' + esc(r.code) + '"><tr>' +
      '<th scope="row">' + jump(r.code, r.name) + (r.holding ? '<span class="gc-md-chip hold">持仓 ' + Math.round(Number(r.holding.shares)).toLocaleString("en-US") + " 股</span>" : '<span class="gc-md-chip">自选</span>') + "</th>" +
      cells +
      '<td class="gc-md-act"><button type="button" class="gc-md-mini" data-flow-code="' + esc(r.code) + '">看大单</button>' + (r.holding ? "" : '<button type="button" class="gc-md-mini" data-tape-remove="' + esc(r.code) + '" aria-label="把 ' + esc(r.name) + ' 移出竞价盯盘">移除</button>') + "</td>" +
      '</tr><tr class="gc-md-sub-row"><td colspan="7">' + flags + book + "</td></tr></tbody>"
    );
  }

  function renderTape() {
    var el = $("gcAuctionTape"),
      k = K();
    if (!el || !k) return;
    var st = state();
    var rows = tapeRows();
    if (st && st.vaultLocked) return void (el.innerHTML = '<p class="gc-md-empty">账本上锁了。输入口令后，这里才会出现持仓和自选。</p>');
    if (!rows.length) return void (el.innerHTML = '<p class="gc-md-empty">这本账本还没有持仓，也没有自选。在上面的搜索框里输入代码或简称，点“+ 添加竞价盯盘”。</p>');
    if (!ui.focus || !rows.some(function (r) { return r.code === ui.focus; })) ui.focus = rows[0].code;
    el.innerHTML =
      '<div class="gc-md-scroll"><table class="gc-md-table"><thead><tr><th>股票</th><th>价格</th><th>幅度</th><th>成交 / 跳空</th><th colspan="2">挂单</th><th></th></tr></thead>' +
      rows
        .map(function (r) {
          return tapeRow(r, k);
        })
        .join("") +
      "</table></div>";
    var ft = $("gcFlowTitle");
    var fr = rows.filter(function (r) { return r.code === ui.focus; })[0];
    if (ft && fr) ft.textContent = "· " + fr.name + " " + fr.code;
  }

  function renderResults() {
    var el = $("gcTapeResults");
    if (!el) return;
    var st = state();
    if (!ui.results) return void (el.innerHTML = "");
    if (!ui.results.length) return void (el.innerHTML = '<p class="gc-md-note">没有搜到。换成 6 位代码再试一次。</p>');
    el.innerHTML = ui.results
      .slice(0, 6)
      .map(function (it) {
        var code = String(it.code || "");
        var on = st && ((st.stars && st.stars.has(code)) || (st.holdings || []).some(function (h) { return h.code === code && Number(h.shares) > 0; }));
        return (
          '<div class="gc-md-hit"><span><b>' + esc(it.name || code) + '</b> <small class="num">' + esc(code) + "</small></span>" +
          (on ? '<span class="gc-md-chip hold">已在盯盘</span>' : '<button type="button" class="gc-md-addbtn" data-tape-add="' + esc(code) + '" data-tape-name="' + esc(it.name || "") + '">+ 添加竞价盯盘</button>') +
          "</div>"
        );
      })
      .join("");
  }

  function search(qRaw) {
    var q = String(qRaw || "").trim();
    root.clearTimeout(ui.searchTimer);
    var seq = ++ui.searchSeq;
    if (q.length < 2) {
      ui.results = null;
      return renderResults();
    }
    ui.searchTimer = root.setTimeout(function () {
      var F = root.LanShuFeed;
      if (!F || !F.searchMarketSecurities) return;
      F.searchMarketSecurities(q)
        .then(function (items) {
          if (seq !== ui.searchSeq) return;
          ui.results = (Array.isArray(items) ? items : []).filter(function (it) {
            return it && /^\d{6}$/.test(String(it.code || "")) && !it.isIndex;
          });
          renderResults();
        })
        .catch(function () {
          if (seq !== ui.searchSeq) return;
          ui.results = [];
          renderResults();
        });
    }, 160);
  }

  function setNotice(text) {
    ui.notice = text || "";
    var n = $("gcTapeNotice");
    if (n) n.textContent = ui.notice;
  }

  /* 乐观添加：先进自选并同步云端账本，行立刻出现；行情接不上就撤回。 */
  function addToTape(code, name) {
    var a = app(),
      st = state();
    if (!a || !st || ui.adding[code]) return;
    if (st.vaultLocked) return setNotice("账本上锁了，先输入口令。");
    ui.adding[code] = true;
    var owner = st.ledgerOwner;
    st.stars.add(code);
    a.saveAndSync(true);
    setNotice("已加入：" + (name || code) + "，正在接行情。");
    renderResults();
    renderTape();
    Promise.resolve(a.addSilently ? a.addSilently(code) : null)
      .then(function (row) {
        delete ui.adding[code];
        var now = state();
        if (!now || now.ledgerOwner !== owner) return;
        if (!row) {
          now.stars.delete(code);
          a.saveAndSync(true);
          setNotice((name || code) + " 的行情没有接上，已撤回，没有加入。");
        } else setNotice("已加入竞价盯盘并同步到云端账本：" + (row.name || name || code));
        renderResults();
        renderTape();
      })
      .catch(function () {
        delete ui.adding[code];
      });
  }

  function removeFromTape(code) {
    var a = app(),
      st = state();
    if (!a || !st || !st.stars.has(code)) return;
    st.stars.delete(code);
    a.saveAndSync(true);
    setNotice("已移出竞价盯盘：" + code);
    renderResults();
    renderTape();
  }

  function headline(code, k) {
    var c = k.catalystsFor(code);
    if (!c || c.pending) return '<small class="gc-md-note">快讯正在取</small>';
    var tags = k.core.catalystTags((c.catalysts || []).concat(c.notices || []));
    if (tags.status !== "OK" || !tags.items.length) return '<small class="gc-md-note">快讯未核验</small>';
    var it = tags.items[0];
    return '<cite class="num">' + esc(it.time || "时间未核验") + "《" + esc(it.title) + "》</cite>";
  }

  function renderPulse() {
    var el = $("gcPulse"),
      k = K();
    if (!el || !k) return;
    var m = k.marketNow();
    var p = m.pulse;
    var head = '<div class="gc-md-hd"><h3>全市场竞价与连板脉搏</h3><span class="gc-md-sub">涨停、炸板、昨天涨停的票今天怎么走</span><button type="button" class="gc-md-mini" data-desk-refresh>刷新</button></div>';
    if (!p) return void (el.innerHTML = head + '<p class="gc-md-empty">' + (m.pulseBusy ? "正在取全市场涨停与炸板名单。" : "未核验：" + esc(m.pulseErr || "还没有去取。")) + "</p>");
    var s = p.session || {};
    var clock = k.core.auctionClock(Date.now());
    var stamp = "非竞价时段 · 最近快照截至 " + bjTime(p.asOf);
    var total = isNum(s.ztCount) && isNum(s.zbCount) ? s.ztCount + s.zbCount : null;
    var pm = k.premiumNow();
    var boards = m.boards && Array.isArray(m.boards.items) ? m.boards.items : [];
    var boardPct = function (name) {
      var b = boards.filter(function (x) { return x.name === name || x.name.indexOf(name) >= 0 || name.indexOf(x.name) >= 0; })[0];
      return b && isNum(b.pct) ? b.pct : null;
    };
    var sectors = (p.sectors || []).slice(0, 6);
    sectors.slice(0, 3).forEach(function (sec) {
      if (sec.leaders && sec.leaders[0]) k.loadCatalysts(sec.leaders[0].code);
    });
    var laggards = (s.zb || [])
      .slice()
      .sort(function (a, b) { return (b.breakCount || 0) - (a.breakCount || 0); })
      .slice(0, 6);
    el.innerHTML =
      head +
      '<p class="gc-md-asof num">' + esc(clock.isAuction ? "竞价进行中 · 快照 " + bjTime(p.asOf) : stamp) + " · 来源：" + esc(SOURCE_ZH[s.source] || "未核验") + (m.pulseErr ? " · 最近一次刷新失败，以上是上一次真实取到的数" : "") + "</p>" +
      (s.empty || total === null
        ? '<p class="gc-md-note">' + esc(p.sessionNote || s.note || "今天的涨停与炸板名单还没有出来。") + "</p>"
        : '<div class="gc-md-stats"><div><b class="num up">' + s.ztCount + '</b><span>封板</span></div><div><b class="num down">' + s.zbCount + '</b><span>炸板</span></div><div><b class="num">' + (total > 0 ? Math.round((s.zbCount / total) * 100) + "%" : "未核验") + "</b><span>炸板率</span></div></div>" +
          (s.degraded ? '<p class="gc-md-note">' + esc(s.note || "主接口不可用，以上按全市场行情推算。") + "</p>" : "")) +
      '<div class="gc-md-meter"><h4>' + esc(pm.label) + "</h4>" +
      '<div class="gc-md-stats"><div><b class="num ' + tone(pm.zt.premiumPct) + '">' + (pm.zt.premiumPct === null ? "未核验" : pct(pm.zt.premiumPct)) + "</b><span>昨涨停溢价率</span><small>" + esc(pm.zt.premiumPct === null ? pm.zt.note : pm.zt.covered + " 只里 " + pm.zt.upSharePct + "% 上涨，" + pm.zt.promoted + " 只再涨停") + "</small></div>" +
      '<div><b class="num ' + (pm.zb.killRatePct === null ? "flat" : pm.zb.killRatePct >= 30 ? "down" : "flat") + '">' + (pm.zb.killRatePct === null ? "未核验" : pm.zb.killRatePct + "%") + "</b><span>昨炸板闷杀率</span><small>" + esc(pm.zb.killRatePct === null ? pm.zb.note : pm.zb.covered + " 只平均 " + pct(pm.zb.avgPct) + "；跌 5% 以上算闷杀") + "</small></div></div>" +
      (p.prev && p.prev.quoteNote ? '<p class="gc-md-note">' + esc(p.prev.quoteNote) + "</p>" : "") +
      "</div>" +
      (sectors.length
        ? '<h4>涨停最集中的行业</h4><ul class="gc-md-sectors">' +
          sectors
            .map(function (sec, i) {
              var bp = boardPct(sec.name);
              return (
                "<li><div><b>" + esc(sec.name) + '</b><span class="num"> 封 ' + sec.ztCount + " · 炸 " + sec.zbCount + "</span>" + (bp !== null ? '<span class="num ' + tone(bp) + '"> 板块 ' + pct(bp) + "</span>" : "") + "</div><div>" +
                (sec.leaders || [])
                  .slice(0, 3)
                  .map(function (l) {
                    return jump(l.code, l.name) + (l.streak > 1 ? '<span class="gc-md-chip">' + l.streak + " 连板</span>" : "");
                  })
                  .join("") +
                "</div>" + (i < 3 && sec.leaders && sec.leaders[0] ? "<div>" + headline(sec.leaders[0].code, k) + "</div>" : "") + "</li>"
              );
            })
            .join("") +
          "</ul>"
        : "") +
      (laggards.length
        ? '<h4>炸板次数最多的票（追高最容易被套的地方）</h4><div class="gc-md-lag">' +
          laggards
            .map(function (z) {
              return jump(z.code, z.name) + '<span class="gc-md-chip">炸 ' + (z.breakCount || 1) + " 次</span>";
            })
            .join("") +
          "</div>"
        : "") +
      '<p class="gc-md-more"><button type="button" class="gc-md-mini" data-open-view="viewThemes">看全部板块资金与拥挤度 →</button></p>';
  }

  function renderChains() {
    var el = $("gcChains"),
      k = K();
    if (!el || !k) return;
    k.loadRadar();
    var tr = k.transmissionNow();
    var m = k.marketNow();
    var items = m.global && Array.isArray(m.global.items) ? m.global.items : [];
    el.innerHTML =
      '<div class="gc-md-hd"><h3>四条外盘传导链</h3><span class="gc-md-sub">外盘只给方向，国内板块的实时涨跌说了算</span></div>' +
      '<div class="gc-md-chains">' +
      tr.chains
        .map(function (c) {
          var bad = c.relation === "CONFIRMED_DOWN" || c.relation === "HOME_FADES_TAILWIND" || c.relation === "NO_NEW" || c.relation === "HALF";
          var good = c.relation === "CONFIRMED_UP" || c.relation === "HOME_DEFIES_HEADWIND";
          return (
            '<article class="gc-md-chain ' + (c.status !== "OK" ? "unv" : bad ? "bad" : good ? "good" : "") + '" data-chain="' + esc(c.key) + '"><h4>' + esc(c.title) + "</h4>" +
            "<p>" + esc(c.text || "未核验") + "</p>" +
            (c.script && c.script.length
              ? "<ul>" +
                c.script
                  .map(function (s) {
                    return "<li>如果 " + esc(s.when) + "，就 " + esc(s.then) + "</li>";
                  })
                  .join("") +
                "</ul>"
              : "") +
            (c.insulated && c.insulated.length
              ? '<p class="gc-md-ins">不受这条链直接影响：' +
                c.insulated
                  .map(function (b) {
                    return esc(b.name) + ' <span class="num ' + tone(b.pct) + '">' + pct(b.pct) + "</span>";
                  })
                  .join("、") +
                "</p>"
              : "") +
            "</article>"
          );
        })
        .join("") +
      "</div>" +
      '<details class="gc-md-fold"><summary>外盘原始读数与行情时间</summary>' +
      (items.length
        ? '<div class="gc-md-scroll"><table class="gc-md-table"><thead><tr><th>外盘</th><th>最新</th><th>涨跌</th><th>行情时间（北京）</th></tr></thead><tbody>' +
          items
            .map(function (it) {
              return "<tr><th scope=\"row\">" + esc(it.name || it.key) + '</th><td class="num">' + (isNum(it.price) ? it.price.toLocaleString("en-US", { maximumFractionDigits: 4 }) : "未核验") + '</td><td class="num ' + tone(it.chgPct) + '">' + pct(it.chgPct) + '</td><td class="num">' + esc(bjStamp(it.asOf) || "未核验") + "</td></tr>";
            })
            .join("") +
          "</tbody></table></div>"
        : '<p class="gc-md-note">外盘行情未核验（没有取到）。</p>') +
      "</details>";
  }

  function renderFlow() {
    var el = $("gcOrderFlow"),
      fold = $("gcFlowFold");
    if (!el || !fold || !fold.open) return;
    var E = root.MacroAuctionEngine;
    var code = ui.focus;
    if (!E || !code) return void (el.innerHTML = '<p class="gc-md-note">先在上面的盯盘里选一只票。</p>');
    if (ui.flowFor !== code || Date.now() - ui.flowAt > 12000) {
      ui.flowFor = code;
      ui.flowAt = Date.now();
      E.fetchRealDeals(code, function (flow) {
        if (ui.flowFor !== code) return;
        ui.flow = flow;
        renderFlow();
      });
    }
    var fl = ui.flowFor === code ? ui.flow : null;
    if (!fl || !fl.available) return void (el.innerHTML = '<p class="gc-md-note">' + esc(fl && fl.note ? fl.note : "逐笔成交未核验（没有取到），不出统计。") + "</p>");
    el.innerHTML =
      '<p class="gc-md-asof num">样本 ' + fl.sampleCount + " 笔 · 主动买 " + Math.round(fl.buyHands).toLocaleString("en-US") + " 手 / 主动卖 " + Math.round(fl.sellHands).toLocaleString("en-US") + ' 手 · 大单净额 <b class="' + tone(fl.largeNetInflowWan) + '">' + (fl.largeNetInflowWan > 0 ? "+" : "") + fl.largeNetInflowWan.toFixed(1) + " 万</b></p>" +
      '<div class="gc-md-scroll"><table class="gc-md-table"><thead><tr><th>档位</th><th>笔数</th><th>主动买（万）</th><th>主动卖（万）</th><th>净额（万）</th></tr></thead><tbody>' +
      ["superLarge", "large", "medium", "small"]
        .map(function (key) {
          var t = fl.tiers[key];
          var net = t.buyWan - t.sellWan;
          return '<tr><th scope="row">' + esc(t.label) + '</th><td class="num">' + t.count + '</td><td class="num up">' + t.buyWan.toFixed(1) + '</td><td class="num down">' + t.sellWan.toFixed(1) + '</td><td class="num ' + tone(net) + '">' + (net > 0 ? "+" : "") + net.toFixed(1) + "</td></tr>";
        })
        .join("") +
      "</tbody></table></div>";
  }

  function render() {
    var host = $("gcMarketDesk"),
      k = K();
    if (!host || !k) return;
    if (!ui.built) {
      ui.built = true;
      bind(host);
    }
    k.loadMarket();
    renderClock();
    renderTemp();
    renderTape();
    renderPulse();
    renderChains();
    renderFlow();
  }

  function badge() {
    var el = $("jin10TempBadge"),
      k = K();
    if (!el || !k) return;
    var t = k.temperatureNow();
    var okTemp = t.status === "OK" && t.score !== null;
    el.textContent = okTemp ? "盘面温度 " + t.score + " · " + t.label : "盘面温度 未核验";
    el.setAttribute("data-tone", okTemp ? t.tone : "unverified");
    el.title = okTemp ? "指数行情截至 " + (t.asOf || "未核验") + "。点开“外盘与情绪”看算法。" : (t.note || "涨停炸板或指数未完整核验，不出盘面温度总分。");
  }

  function renderElder() {
    var box = $("elderAntiTrapPanel"),
      k = K();
    if (!box || !k) return;
    k.loadMarket();
    var t = k.temperatureNow();
    var pm = k.premiumNow();
    var tr = k.transmissionNow();
    var chip = tr.chains[0];
    box.innerHTML =
      '<div class="elder-antitrap-grid">' +
      '<div class="elder-at-card"><div class="elder-at-title">1. 今天大盘冷还是热</div><div class="elder-at-val">' + (t.status !== "OK" || t.score === null ? "<b>未核验</b>（" + esc(t.note || "涨停炸板家数未核验") + "）" : "<b>" + t.score + " 分 · " + esc(t.label) + "</b>（满分 100，越高越热）") + '</div><div class="elder-at-note">' + esc(t.shapeText || (t.status === "OK" && t.score !== null && t.score >= 75 ? "过热的日子不买新的，只管好手里的。" : t.status === "OK" && t.score !== null && t.score < 25 ? "冰点的日子不急着卖在最低，也不抄底，按底线办。" : "按每只票自己的底线办。")) + "</div></div>" +
      '<div class="elder-at-card"><div class="elder-at-title">2. 外面的芯片行情</div><div class="elder-at-val">' + esc(k.core.plainZh(chip.text || "未核验")) + '</div><div class="elder-at-note">韩国和美国芯片大跌的早上，我们的芯片股容易低开，不要开盘就抢。</div></div>' +
      '<div class="elder-at-card"><div class="elder-at-title">3. 昨天涨停的票，今天赚不赚钱</div><div class="elder-at-val">' + (pm.zt.premiumPct === null ? "<b>未核验</b>（" + esc(pm.zt.note || "名单没有取到") + "）" : "平均 <b>" + pct(pm.zt.premiumPct) + "</b>；昨天冲高回落的票里 <b>" + (pm.zb.killRatePct === null ? "未核验" : pm.zb.killRatePct + "%") + "</b> 今天大跌") + '</div><div class="elder-at-note">手机视频里喊的小盘连板股一律不碰。</div></div>' +
      "</div>";
  }

  function bind(host) {
    host.addEventListener("input", function (ev) {
      if (ev.target && ev.target.id === "gcTapeSearch") search(ev.target.value);
    });
    host.addEventListener("click", function (ev) {
      var t = ev.target;
      var add = t.closest("[data-tape-add]");
      if (add) return addToTape(add.getAttribute("data-tape-add"), add.getAttribute("data-tape-name"));
      var rm = t.closest("[data-tape-remove]");
      if (rm) return removeFromTape(rm.getAttribute("data-tape-remove"));
      var fl = t.closest("[data-flow-code]");
      if (fl) {
        ui.focus = fl.getAttribute("data-flow-code");
        var fold = $("gcFlowFold");
        if (fold) fold.open = true;
        renderTape();
        renderFlow();
        if (fold && fold.scrollIntoView) fold.scrollIntoView({ block: "nearest" });
        return;
      }
      if (t.closest("[data-desk-refresh]")) {
        var k = K();
        k && k.loadMarket(true);
        renderPulse();
      }
    });
    var fold = $("gcFlowFold");
    fold && fold.addEventListener("toggle", renderFlow);
    ui.clockTimer = root.setInterval(function () {
      var st = state();
      if (!st || st.activeView !== "viewMacroAuction" || doc.hidden) return;
      renderClock();
      var k = K();
      k && k.loadMarket();
    }, 1000);
  }

  /* ---------------- 板块题材：主线前五、陷阱前三、全部板块抽屉 ---------------- */
  var th = { built: false, crowd: {}, kind: "industry", concept: null, conceptErr: "", conceptBusy: false, q: "" };
  function yi(v) {
    return isNum(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + " 亿" : "未核验";
  }
  function crowdLoad(code, name) {
    var k = K(),
      V = root.GuanChaoV10 && root.GuanChaoV10.core;
    var base = k && k.apiBase();
    if (!base || !V || th.crowd[code]) return;
    th.crowd[code] = { pct: null, text: "拥挤度正在算", busy: true };
    root
      .fetch(base + "/api/boards/crowding?code=" + encodeURIComponent(code) + "&name=" + encodeURIComponent(name || ""))
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || "unknown");
        th.crowd[code] = V.crowdingLabel(j, Date.now());
      })
      .catch(function (e) {
        th.crowd[code] = V.crowdingError(e);
      })
      .then(renderThemes);
  }
  function crowdMap() {
    var out = {};
    Object.keys(th.crowd).forEach(function (c) {
      out[c] = { pct: th.crowd[c].pct, text: String(th.crowd[c].text || "").replace(/--/g, "未核验") };
    });
    return out;
  }
  function tickers(list, kind) {
    return list
      .map(function (x) {
        return jump(x.code, x.name) + (kind === "sealed" ? (x.streak > 1 ? '<span class="gc-md-chip">' + x.streak + " 连板</span>" : "") : '<span class="gc-md-chip">炸 ' + x.breakCount + " 次</span>");
      })
      .join("");
  }
  function themeCard(r, k, isTrap) {
    var lead = r.sealed[0];
    if (lead && !isTrap) k.loadCatalysts(lead.code);
    return (
      '<article class="gc-th' + (isTrap ? " trap" : r.alsoTrap ? " warn" : "") + '" data-theme-code="' + esc(r.code) + '">' +
      '<header><b>' + (isTrap ? "" : r.rank + " · ") + esc(r.name) + '</b><span class="num ' + tone(r.pct) + '">' + pct(r.pct) + '</span><span class="num ' + tone(r.netInflowYi) + '">净流入 ' + yi(r.netInflowYi) + '</span><span class="gc-md-chip' + (r.crowdPct !== null && r.crowdPct > 90 ? " hot" : "") + '">' + esc(r.crowdPct !== null ? "60 日拥挤度 " + r.crowdPct + "%" : r.crowdText) + "</span>" +
      (r.ztCount !== null ? '<span class="num">封 ' + r.ztCount + " · 炸 " + r.zbCount + "</span>" : "") + "</header>" +
      (isTrap ? '<ul class="gc-th-why">' + r.reasons.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" : "") +
      "<p>" + esc(r.verdict) + "</p>" +
      (r.sealed.length ? '<div class="gc-th-row"><span>封住的</span>' + tickers(r.sealed, "sealed") + "</div>" : "") +
      (r.broken.length ? '<div class="gc-th-row"><span>炸过板的</span>' + tickers(r.broken, "broken") + "</div>" : "") +
      (r.boardNote ? '<p class="gc-md-note">' + esc(r.boardNote) + "</p>" : "") +
      (lead && !isTrap ? '<div class="gc-th-row"><span>' + esc(lead.name) + " 最新快讯</span>" + headline(lead.code, k) + "</div>" : "") +
      "</article>"
    );
  }
  function conceptLoad() {
    var k = K();
    var base = k && k.apiBase();
    if (!base || th.conceptBusy || th.concept) return;
    th.conceptBusy = true;
    root
      .fetch(base + "/api/boards?kind=concept")
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        th.conceptBusy = false;
        if (j && j.ok) th.concept = j;
        else th.conceptErr = "概念板块未核验：上游没有返回数据（" + String((j && j.error) || "unknown") + "）。";
        renderThemes();
      })
      .catch(function () {
        th.conceptBusy = false;
        th.conceptErr = "概念板块未核验：本站接口没有连上。";
        renderThemes();
      });
  }
  function renderThemeTable(m) {
    var el = $("gcThemeTable"),
      fold = $("gcThemeAll");
    if (!el || !fold || !fold.open) return;
    if (th.kind === "concept") conceptLoad();
    var src = th.kind === "concept" ? th.concept : m.boards;
    var err = th.kind === "concept" ? th.conceptErr : m.boardsErr;
    if (!src || !Array.isArray(src.items)) return void (el.innerHTML = '<p class="gc-md-empty">' + esc(err ? (th.kind === "concept" ? err : "板块行情未核验：" + err) : "正在取板块行情。") + "</p>");
    var q = th.q.trim();
    var rows = src.items.filter(function (x) {
      return x && x.name && (!q || String(x.name).indexOf(q) >= 0);
    });
    el.innerHTML =
      '<p class="gc-md-asof num">' + rows.length + " / " + src.items.length + " 个板块 · " + esc(src.flowLabel || "主力净流入") + " · 快照 " + esc(bjStamp(src.asOf) || "未核验") + (src.stale ? " · 上游不可用，这是上一次真实取到的数" : "") + "</p>" +
      (rows.length
        ? (function () {
            var hideAmt = Boolean(src.degraded || (Array.isArray(src.missingFields) && src.missingFields.indexOf("amount") >= 0) || !rows.some(function (x) { return isNum(x.amount); }));
            return '<div class="gc-md-scroll"><table class="gc-md-table"><thead><tr><th>板块</th><th>涨跌</th><th>净流入</th>' + (hideAmt ? "" : "<th>成交额</th>") + '<th>60 日拥挤度</th></tr></thead><tbody>' +
              rows
                .map(function (x) {
                  var c = th.crowd[x.code];
                  return (
                    '<tr><th scope="row">' + esc(x.name) + '</th><td class="num ' + tone(x.pct) + '">' + pct(x.pct) + '</td><td class="num ' + tone(x.netInflow) + '">' + (isNum(x.netInflow) ? yi(x.netInflow / 1e8) : "未核验") + "</td>" + (hideAmt ? "" : '<td class="num">' + (isNum(x.amount) ? (x.amount / 1e8).toFixed(0) + " 亿" : "未核验") + "</td>") + "<td>" +
                    (c ? esc(String(c.text).replace(/--/g, "未核验")) : '<button type="button" class="gc-md-mini" data-theme-crowd="' + esc(x.code) + '" data-theme-name="' + esc(x.name) + '">算一下</button>') +
                    "</td></tr>"
                  );
                })
                .join("");
          })() +
          "</tbody></table></div>"
        : '<p class="gc-md-note">没有名字里带“' + esc(q) + "”的板块。</p>");
  }
  function renderThemes() {
    var host = $("gcThemes"),
      k = K();
    if (!host || !k) return;
    if (!th.built) {
      th.built = true;
      host.addEventListener("input", function (ev) {
        if (ev.target && ev.target.id === "gcThemeSearch") {
          th.q = ev.target.value || "";
          renderThemeTable(K().marketNow());
        }
      });
      host.addEventListener("click", function (ev) {
        var kind = ev.target.closest("[data-theme-kind]");
        if (kind) {
          th.kind = kind.getAttribute("data-theme-kind");
          host.querySelectorAll("[data-theme-kind]").forEach(function (b) {
            b.classList.toggle("on", b === kind);
          });
          return renderThemeTable(K().marketNow());
        }
        var cr = ev.target.closest("[data-theme-crowd]");
        if (cr) return crowdLoad(cr.getAttribute("data-theme-crowd"), cr.getAttribute("data-theme-name"));
        if (ev.target.closest("[data-theme-refresh]")) {
          th.concept = null;
          K().loadMarket(true);
        }
      });
      var fold = $("gcThemeAll");
      fold && fold.addEventListener("toggle", function () { renderThemeTable(K().marketNow()); });
    }
    k.loadMarket();
    var m = k.marketNow();
    var b = m.boards;
    var t = k.core.themeBoard({ boards: b ? b.items : null, flowLabel: b ? b.flowLabel : "", pulse: m.pulse, crowding: crowdMap(), asOf: b ? b.asOf : null, source: b ? b.source : null });
    var stampEl = $("gcThemeStamp"),
      main = $("gcThemeMain"),
      traps = $("gcThemeTraps");
    if (stampEl)
      stampEl.innerHTML =
        (b ? "板块快照 " + esc(bjStamp(b.asOf) || "未核验") + " 北京时间 · 来源：" + esc(b.source === "sina_moneyflow" ? "新浪财经板块资金流" : "东方财富板块行情") + (b.stale ? " · 上游不可用，这是上一次真实取到的数" : "") : "板块行情未核验") +
        (m.pulse ? " · 涨停炸板名单 " + esc(bjTime(m.pulse.asOf)) : " · 涨停炸板名单未核验") +
        ' <button type="button" class="gc-md-mini" data-theme-refresh>刷新</button>';
    if (t.status !== "OK") {
      var why = m.boardsBusy && !b ? "正在取板块行情。" : "未核验：" + (t.note || m.boardsErr || "板块行情没有取到。") + (m.boardsErr && b ? "" : m.boardsErr ? " " + m.boardsErr : "");
      if (main) main.innerHTML = '<div class="gc-md-hd"><h3>资金主线 · 前 5</h3></div><p class="gc-md-empty">' + esc(why) + "</p>";
      if (traps) traps.innerHTML = '<div class="gc-md-hd"><h3>拥挤与炸板陷阱 · 前 3</h3></div><p class="gc-md-empty">' + esc(why) + "</p>";
      return renderThemeTable(m);
    }
    t.mainlines.concat(t.traps).forEach(function (r) {
      crowdLoad(r.code, r.name);
    });
    b.items
      .filter(function (x) { return isNum(x.amount); })
      .sort(function (p, q) { return q.amount - p.amount; })
      .slice(0, 4)
      .forEach(function (x) { crowdLoad(x.code, x.name); });
    if (main)
      main.innerHTML =
        '<div class="gc-md-hd"><h3>资金主线 · 前 5</h3><span class="gc-md-sub">' + esc(t.flowLabel) + "为正、板块在涨，按净流入排</span></div>" +
        (t.mainlines.length ? '<div class="gc-th-list">' + t.mainlines.map(function (r) { return themeCard(r, k, false); }).join("") + "</div>" : '<p class="gc-md-empty">' + esc(t.note) + "</p>");
    if (traps)
      traps.innerHTML =
        '<div class="gc-md-hd"><h3>拥挤与炸板陷阱 · 前 3</h3><span class="gc-md-sub">炸板率 ≥ 40%、涨而净流出、拥挤度 &gt; 90%，命中任意一条</span></div>' +
        (t.traps.length ? '<div class="gc-th-list">' + t.traps.map(function (r) { return themeCard(r, k, true); }).join("") + "</div>" : '<p class="gc-md-empty">' + esc(t.trapNote) + "</p>");
    renderThemeTable(m);
  }

  root.GuanChaoMarketDesk = { render: render, badge: badge, renderElder: renderElder, renderThemes: renderThemes, tapeRows: tapeRows };
})(typeof window !== "undefined" ? window : globalThis);
