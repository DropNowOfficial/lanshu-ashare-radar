/* 兰枢 A 股波段雷达 v3.3.0 前端控制器
 * 负责：
 * 1. 「外盘/估值 & 竞价大单」全功能看板（巴菲特指标、VIX/科创50隐波、散户/抖音防坑指数、韩国KOSPI/SK海力士因果雷达、集合竞价与盘后追踪、同花顺/东财级四档大单）
 * 2. 图表升级：多周期K线(日/周/月/15m/30m/60m)、五日分时、复权切换(前/后/不复权)、滚轮缩放、池外任意代码真实历史K线拉取
 * 3. 老年版（老股民外婆专属）精简重构：去废话、去无聊新闻、紧凑顶栏不挡屏、先看持仓止损再看外盘防坑与硬核催化
 */
(function (global) {
  'use strict';

  var E = global.MacroAuctionEngine;
  if (!E) return;

  var state = {
    globalItems: E.MACRO_BASELINE.crossMarketBaseline,
    globalLive: false,
    globalNote: '展示 2026-12-09 09:19 BJT 实测基准',
    focusCode: '',
    dealsData: E.classifyOrderFlow([]),
    period: 'day',
    adj: 'qfq',
    klineCache: {},
    lastGlobalFetch: 0,
    lastDealsFetch: 0
  };

  function fmtSigned(v, suffix) {
    if (v === null || v === undefined || isNaN(v)) return '--';
    var n = Number(v);
    return (n > 0 ? '+' : '') + n.toFixed(2) + (suffix || '');
  }
  function clsSigned(v) {
    if (v === null || v === undefined || isNaN(v)) return 'flat';
    return Number(v) > 0 ? 'up' : (Number(v) < 0 ? 'down' : 'flat');
  }
  // 外盘一行的行情时间：接口给了 asOf 就按北京时间显示；实测基准自带 time；都没有就明说未核验
  function quoteTimeText(it) {
    if (it && it.asOf) {
      var ms = Date.parse(it.asOf);
      if (isFinite(ms)) {
        var d = new Date(ms + 8 * 3600000);
        var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
        return p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ' 北京时间';
      }
    }
    return (it && it.time) || '行情时间未核验';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function getActiveQuote(code) {
    var ds = (global.RAW_DATASET||global.RADAR_DATASET) || {};
    var liveMap = (global.__LANSHU_LIVE_QUOTES__ && global.__LANSHU_LIVE_QUOTES__) || {};
    if (liveMap[code]) return liveMap[code];
    if (ds.live_seed_1208 && ds.live_seed_1208[code]) return ds.live_seed_1208[code];
    var w = (ds.watchlist || []).find(function (x) { return x.code === code; });
    if (w) return { code: w.code, name: w.name, price: w.close || w.close_1207, prevClose: w.close || w.close_1207, vol: 0, bids: [], asks: [] };
    return null;
  }

  function tapeCodes() {
    var st = global.LanShuApp && global.LanShuApp.getState ? global.LanShuApp.getState() : null;
    var held = ((st && st.holdings) || []).filter(function (h) { return h && Number(h.shares) > 0; }).map(function (h) { return h.code; });
    var stars = st && st.stars ? Array.from(st.stars) : [];
    return held.concat(stars.filter(function (c) { return held.indexOf(c) < 0; })).slice(0, 8);
  }

  function renderMacroAuction(forceFetch) {
    var panel = document.getElementById('viewMacroAuction');
    if (!panel) return;
    var tape = tapeCodes();
    if (tape.indexOf(state.focusCode) < 0) state.focusCode = tape[0] || '';
    var base = E.MACRO_BASELINE;
    var heat = E.computeRetailOverheatScore(base.retailAntiTrap.metrics);
    var alerts = E.evaluateCausalAlerts(state.globalItems);
    var quote = getActiveQuote(state.focusCode);
    var auc = E.analyzeAuctionSnapshot(state.focusCode, quote);

    // 1. 宏观三联指标卡
    var elMacro = document.getElementById('v330MacroCards');
    if (elMacro) {
      elMacro.innerHTML =
        '<div class="v330-card">' +
          '<div class="v330-card-hd"><span>巴菲特指标（总市值/GDP）</span><span class="v330-badge ok">' + esc(base.buffettCN.date) + '</span></div>' +
          '<div class="v330-kpi-row">' +
            '<div><div class="v330-kpi-lbl">A股（沪深口径）</div><div class="v330-kpi-val num">' + base.buffettCN.value.toFixed(2) + '%</div><div class="v330-kpi-sub">' + esc(base.buffettCN.zone) + '</div></div>' +
            '<div><div class="v330-kpi-lbl">美股（剔除ETF）</div><div class="v330-kpi-val num up">' + base.buffettUS.valueExEtf.toFixed(0) + '%</div><div class="v330-kpi-sub">历史' + esc(base.buffettUS.percentileHist) + '分位（全口径' + base.buffettUS.valueAllIn.toFixed(0) + '%）</div></div>' +
          '</div>' +
          '<div class="v330-footnote">口径：沪深总市值 100.07万亿 ÷ 2025 GDP 140.19万亿（北交所12-02口径7545亿另计）。来源：' + esc(base.buffettCN.source) + '</div>' +
        '</div>' +

        '<div class="v330-card">' +
          '<div class="v330-card-hd"><span>恐慌指数（VIX / 科创50隐波）</span><span class="v330-badge warn">防幻觉口径</span></div>' +
          '<div class="v330-kpi-row">' +
            '<div><div class="v330-kpi-lbl">Cboe VIX（' + esc(base.fearIndex.vixDate) + '）</div><div class="v330-kpi-val num">' + base.fearIndex.vix.toFixed(2) + ' <small class="' + clsSigned(base.fearIndex.vixChgPct) + '">' + fmtSigned(base.fearIndex.vixChgPct, '%') + '</small></div><div class="v330-kpi-sub">52周区间 ' + esc(base.fearIndex.vixRange52w) + ' · >20控仓警戒</div></div>' +
            '<div><div class="v330-kpi-lbl">科创50ETF加权隐波（代理）</div><div class="v330-kpi-val num">' + base.fearIndex.star50IvProxy.toFixed(2) + '%</div><div class="v330-kpi-sub">' + esc(base.fearIndex.star50IvDate) + ' · 50ETF官方iVIX已停更</div></div>' +
          '</div>' +
          '<div class="v330-footnote">' + esc(base.fearIndex.cnIvixNote) + '。来源：Cboe官网 / 先锋期货期权日报。</div>' +
        '</div>' +

        '<div class="v330-card">' +
          '<div class="v330-card-hd"><span>散户过热 &amp; 抖音荐股避坑指数</span><span class="v330-badge ' + (heat.score >= 75 ? 'danger' : (heat.score >= 55 ? 'warn' : 'ok')) + '">' + heat.score + ' / 100</span></div>' +
          '<div class="v330-meter"><div class="v330-meter-fill ' + heat.level + '" style="width:' + heat.score + '%"></div></div>' +
          '<div class="v330-heat-label">' + esc(heat.label) + '</div>' +
          '<div class="v330-mini-grid num">' +
            '<span>两融余额 <b>' + base.retailAntiTrap.metrics.marginYi.toFixed(0) + '亿</b> (+' + base.retailAntiTrap.metrics.marginChgYi + '亿)</span>' +
            '<span>涨停/跌停 <b>' + base.retailAntiTrap.metrics.limitUpCount + '/' + base.retailAntiTrap.metrics.limitDownCount + '</b></span>' +
            '<span>炸板率 <b>' + base.retailAntiTrap.metrics.brokenRatePct.toFixed(1) + '%</b> (' + base.retailAntiTrap.metrics.brokenCount + '家)</span>' +
            '<span>连板晋级率 <b>' + base.retailAntiTrap.metrics.promotionRatePct.toFixed(0) + '%</b> (最高' + base.retailAntiTrap.metrics.maxHeight + '板)</span>' +
          '</div>' +
          '<div class="v330-footnote">' + esc(base.retailAntiTrap.disclosure) + '</div>' +
        '</div>';
    }

    // 2. 抖音短视频荐股 4 条硬避坑红线
    var elRules = document.getElementById('v330DouyinRules');
    if (elRules) {
      elRules.innerHTML = base.retailAntiTrap.douyinRules.map(function (r) {
        return '<div class="v330-rule-item"><span class="v330-rule-id">' + esc(r.id) + '</span><div><strong>' + esc(r.title) + '</strong><p>' + esc(r.detail) + '</p></div></div>';
      }).join('');
    }

    // 3. 开盘前1小时跨市场传导雷达 + 严格因果预警
    var elCross = document.getElementById('v330CrossMarketBody');
    if (elCross) {
      elCross.innerHTML = state.globalItems.map(function (it) {
        var pxStr = it.price !== null && it.price !== undefined ? Number(it.price).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '--';
        var chgStr = fmtSigned(it.chgPct, '%');
        var chgCls = clsSigned(it.chgPct);
        return '<tr>' +
          '<td><strong>' + esc(it.name) + '</strong><div class="v330-sub-txt">' + esc(it.market) + '</div></td>' +
          '<td class="num">' + pxStr + '</td>' +
          '<td class="num ' + chgCls + '"><b>' + chgStr + '</b></td>' +
          '<td>' + esc(it.impactSector) + '</td>' +
          '<td>' + (it.impactStocks || []).map(function (st) {
            var m = st.match(/^(\d{6})/);
            if (m) return '<button type="button" class="v330-stock-chip" data-jump-code="' + m[1] + '">' + esc(st) + '</button>';
            return '<span class="v330-sub-txt">' + esc(st) + '</span>';
          }).join(' ') + '</td>' +
          '<td class="v330-sub-txt">' + esc(quoteTimeText(it)) + '</td>' +
        '</tr>';
      }).join('');
    }
    var elStatus = document.getElementById('v330GlobalStatus');
    if (elStatus) elStatus.textContent = state.globalNote;

    var elAlerts = document.getElementById('v330CausalAlerts');
    if (elAlerts) {
      if (!alerts.length) {
        elAlerts.innerHTML = '<div class="v330-alert ok">当前亚太/隔夜外盘未触发极端风险传导阈值，按正常波段纪律盯盘即可。</div>';
      } else {
        elAlerts.innerHTML = alerts.map(function (a) {
          return '<div class="v330-alert ' + (a.severity === 'HIGH' ? 'danger' : 'warn') + '">' +
            '<div class="v330-alert-title">⚠️ ' + esc(a.title) + '</div>' +
            '<div class="v330-alert-body"><b>精准受影响标的：</b>' + esc(a.affectedNames.join('、')) + ' ｜ <b>不误伤说明：</b>' + esc(a.unaffectedNote) + '</div>' +
            '<div class="v330-alert-action"><b>盘前/竞价操作指引：</b>' + esc(a.action) + '</div>' +
          '</div>';
        }).join('');
      }
    }

    // 4. 集合竞价 & 盘后固定价格交易追踪台
    var elAuc = document.getElementById('v330AuctionBox');
    if (elAuc) {
      var stockTitle = (quote && quote.name ? quote.name + ' (' + state.focusCode + ')' : state.focusCode);
      elAuc.innerHTML =
        '<div class="v330-auc-phase">' +
          '<div><strong>北京时间 ' + esc(auc.phaseInfo.clock.timeStr) + '</strong> · <span class="v330-phase-tag">' + esc(auc.phaseInfo.label) + '</span></div>' +
          '<div class="v330-quick-codes">' +
            tapeCodes().map(function (c) { return '<button type="button" class="v330-qbtn ' + (state.focusCode === c ? 'active' : '') + '" data-focus-code="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') +
          '</div>' +
        '</div>' +
        (auc.fakePumpAlert ? '<div class="v330-alert danger" style="margin:8px 0;">🚨 ' + esc(auc.fakePumpMsg) + '</div>' : '') +
        '<div class="v330-auc-grid num">' +
          '<div class="v330-auc-cell"><span>当前跟踪标的</span><b>' + esc(stockTitle) + '</b></div>' +
          '<div class="v330-auc-cell"><span>最新/竞价参考价</span><b class="' + clsSigned(auc.gapPct) + '">' + (auc.price ? auc.price.toFixed(2) : '--') + '</b></div>' +
          '<div class="v330-auc-cell"><span>跳空幅度</span><b class="' + clsSigned(auc.gapPct) + '">' + fmtSigned(auc.gapPct, '%') + '</b></div>' +
          '<div class="v330-auc-cell"><span>累计成交手数</span><b>' + (auc.matchVolHands != null ? auc.matchVolHands.toLocaleString() + ' 手' : '--') + '</b></div>' +
          '<div class="v330-auc-cell"><span>盘口委比</span><b class="' + clsSigned(auc.orderRatioPct) + '">' + fmtSigned(auc.orderRatioPct, '%') + '</b></div>' +
          '<div class="v330-auc-cell"><span>盘口委差</span><b class="' + clsSigned(auc.orderDiffHands) + '">' + (auc.orderDiffHands != null ? (auc.orderDiffHands > 0 ? '+' : '') + auc.orderDiffHands + ' 手' : '--') + '</b></div>' +
        '</div>' +
        '<div class="v330-footnote">规则说明：09:15-09:20 可撤单（重点盯防 09:19:50 撤单诱多）；09:20-09:25 不可撤单真实撮合；14:57-15:00 尾盘不可撤单集合竞价。' + esc(auc.afterHoursNote) + '</div>';
    }

    // 5. 四档大单与手数专业统计表（同花顺/东方财富口径）
    var elFlow = document.getElementById('v330OrderFlowBox');
    if (elFlow) {
      var fl = state.dealsData;
      if (!fl || !fl.available) {
        elFlow.innerHTML =
          '<div class="v330-empty-flow">' +
            '<div class="v330-flow-summary num"><span>总成交手数: <b>--</b></span><span>主动买手: <b>--</b></span><span>主动卖手: <b>--</b></span><span>主力大单净额: <b>--</b></span><span>大单净占比: <b>--</b></span></div>' +
            '<div class="v330-footnote">' + esc(fl && fl.note ? fl.note : '等待实时逐笔明细接入（严格置空显示 --，绝不虚构）。') + '</div>' +
          '</div>';
      } else {
        var rowsHtml = ['superLarge', 'large', 'medium', 'small'].map(function (k) {
          var t = fl.tiers[k];
          var net = t.buyWan - t.sellWan;
          return '<tr>' +
            '<td><strong>' + esc(t.label) + '</strong></td>' +
            '<td class="num">' + t.count + '</td>' +
            '<td class="num up">' + Math.round(t.buyHands).toLocaleString() + ' 手 (' + t.buyWan.toFixed(1) + '万)</td>' +
            '<td class="num down">' + Math.round(t.sellHands).toLocaleString() + ' 手 (' + t.sellWan.toFixed(1) + '万)</td>' +
            '<td class="num ' + clsSigned(net) + '"><b>' + fmtSigned(net, '万') + '</b></td>' +
          '</tr>';
        }).join('');
        elFlow.innerHTML =
          '<div class="v330-flow-summary num">' +
            '<span>样本笔数: <b>' + fl.sampleCount + ' 笔</b></span>' +
            '<span>总手数: <b>' + fl.totalHands.toLocaleString() + ' 手</b></span>' +
            '<span>主动买/卖: <b class="up">' + fl.buyHands.toLocaleString() + '</b> / <b class="down">' + fl.sellHands.toLocaleString() + '</b></span>' +
            '<span>主力(特大+大单)净流入: <b class="' + clsSigned(fl.largeNetInflowWan) + '">' + fmtSigned(fl.largeNetInflowWan, '万') + '</b></span>' +
            '<span>大单净占比: <b class="' + clsSigned(fl.largeNetRatioPct) + '">' + fmtSigned(fl.largeNetRatioPct, '%') + '</b></span>' +
          '</div>' +
          '<table class="v330-table"><thead><tr><th>资金档位</th><th>笔数</th><th>主动买入(手/万元)</th><th>主动卖出(手/万元)</th><th>净流入(万元)</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>';
      }
    }

    // 异步刷新实时外盘和逐笔明细（防抖 15 秒）
    var now = Date.now();
    if (forceFetch || now - state.lastGlobalFetch > 15000) {
      state.lastGlobalFetch = now;
      E.fetchGlobalSnapshot(function (res) {
        state.globalItems = res.items;
        state.globalLive = res.live;
        state.globalNote = res.note;
        renderMacroAuction(false);
        renderElderAntiTrapStrip();
      });
    }
    if (forceFetch || now - state.lastDealsFetch > 12000) {
      state.lastDealsFetch = now;
      E.fetchRealDeals(state.focusCode, function (flow) {
        state.dealsData = flow;
        renderMacroAuction(false);
      });
    }
  }

  // 老年版（老股民外婆专属）外盘与防坑简报条（无废话、无讨好、直给核心结论）
  function renderElderAntiTrapStrip() {
    var box = document.getElementById('elderAntiTrapPanel');
    if (!box) return;
    var base = E.MACRO_BASELINE;
    var heat = E.computeRetailOverheatScore(base.retailAntiTrap.metrics);
    /* 外盘两条腿只认内核核验过时间的那份（和今晚简报同源）；没核验到就是 --，不拿存档数字顶上 */
    var lead = null;
    try { lead = global.GuanChaoKernel && global.GuanChaoKernel.leadFor ? global.GuanChaoKernel.leadFor() : null; } catch (e) { lead = null; }
    var legOf = function (key) {
      var g = lead && lead.legs ? lead.legs.filter(function (x) { return x.key === key; })[0] : null;
      return g && g.used && typeof g.chgPct === 'number' ? { ok: true, chgPct: g.chgPct } : { ok: false, note: (g && g.note) || '未取到' };
    };
    var legHtml = function (leg) {
      return leg.ok ? '<b class="' + clsSigned(leg.chgPct) + '">' + fmtSigned(leg.chgPct, '%') + '</b>' : '<b>--</b><small>（' + esc(leg.note) + '）</small>';
    };
    var kospi = legOf('KOSPI');
    var hynix = legOf('SKHYNIX');
    /* VIX：接口给了行情时间且在四天内才算今天的数；给了数没给时间 → 标未核验；都没有 → 存档值带日期 */
    var vixLive = state.globalLive ? state.globalItems.filter(function (x) { return x.key === 'VIX' && typeof x.price === 'number' && x.price > 0; })[0] : null;
    var vixMs = vixLive && vixLive.asOf ? Date.parse(vixLive.asOf) : NaN;
    var vixFresh = isFinite(vixMs) && Date.now() - vixMs < 96 * 3600000 && Date.now() - vixMs > -3600000;
    var vixHtml = vixLive
      ? '<b>' + vixLive.price.toFixed(2) + '</b><small>（' + (vixFresh ? esc(new Date(vixMs + 8 * 3600000).toISOString().slice(5, 16).replace('T', ' ')) + ' 北京时间' : '没有行情时间，未核验') + '）</small>'
      : '<b>' + base.fearIndex.vix.toFixed(2) + '</b><small>（' + esc(base.fearIndex.vixDate) + ' 存档，不是今天）</small>';

    box.innerHTML =
      '<div class="elder-antitrap-grid">' +
        '<div class="elder-at-card">' +
          '<div class="elder-at-title">1. 市场贵不贵（巴菲特指标 · ' + esc(base.buffettCN.date) + '）</div>' +
          '<div class="elder-at-val">A股 <b>' + base.buffettCN.value.toFixed(2) + '%</b>（合理偏低，不用怕大泡沫）｜ 美股 <b class="up">' + base.buffettUS.valueExEtf.toFixed(0) + '%</b>（历史高位，防海外带跌）</div>' +
        '</div>' +
        '<div class="elder-at-card">' +
          '<div class="elder-at-title">2. 外盘与恐慌（韩国8点开盘先看芯片）</div>' +
          '<div class="elder-at-val">韩国KOSPI ' + legHtml(kospi) + ' · SK海力士 ' + legHtml(hynix) + ' · 恐慌VIX ' + vixHtml + '</div>' +
          '<div class="elder-at-note">硬规律：韩国芯片大跌时，A股半导体开盘容易低开承压，别急着开盘抢反弹；银行、电网、建筑不受直接影响。</div>' +
        '</div>' +
        '<div class="elder-at-card">' +
          '<div class="elder-at-title">3. 散户过热与短视频避坑（' + heat.score + '/100分 · ' + esc(base.retailAntiTrap.date) + ' 存档）</div>' +
          '<div class="elder-at-val">' + esc(heat.label) + '（' + esc(base.retailAntiTrap.date) + ' 存档：两融 ' + base.retailAntiTrap.metrics.marginYi.toFixed(0) + '亿 · 炸板率 ' + base.retailAntiTrap.metrics.brokenRatePct.toFixed(1) + '%）</div>' +
          '<div class="elder-at-note">防坑红线：无官方“抖音韭菜指数”，用两融与炸板率核验。抖音/直播间吹的日成交额&lt;10亿小盘连板股一律不碰，只看真业绩与公告。</div>' +
        '</div>' +
      '</div>';
  }

  // 绑定事件与图表滚轮缩放 / 多周期 / 复权切换
  function initV330Bindings() {
    // 委托点击：快捷跳转个股 / 切换竞价标的
    document.addEventListener('click', function (ev) {
      var jumpBtn = ev.target.closest('[data-jump-code]');
      if (jumpBtn) {
        var code = jumpBtn.getAttribute('data-jump-code');
        state.focusCode = code;
        if (global.__LANSHU_SELECT_STOCK__) global.__LANSHU_SELECT_STOCK__(code);
        return;
      }
      var focusBtn = ev.target.closest('[data-focus-code]');
      if (focusBtn) {
        state.focusCode = focusBtn.getAttribute('data-focus-code');
        state.lastDealsFetch = 0;
        renderMacroAuction(true);
        return;
      }
      var perBtn = ev.target.closest('[data-period]');
      if (perBtn) {
        var p = perBtn.getAttribute('data-period');
        state.period = p;
        document.querySelectorAll('[data-period]').forEach(function (b) { b.classList.toggle('active', b === perBtn); });
        if (global.__LANSHU_ON_PERIOD_CHANGE__) global.__LANSHU_ON_PERIOD_CHANGE__(state.period, state.adj);
        return;
      }
      var adjBtn = ev.target.closest('[data-adj]');
      if (adjBtn) {
        var a = adjBtn.getAttribute('data-adj');
        state.adj = a;
        document.querySelectorAll('[data-adj]').forEach(function (b) { b.classList.toggle('active', b === adjBtn); });
        if (global.__LANSHU_ON_PERIOD_CHANGE__) global.__LANSHU_ON_PERIOD_CHANGE__(state.period, state.adj);
        return;
      }
      var zoomBtn = ev.target.closest('[data-zoom]');
      if (zoomBtn && global.__LANSHU_ZOOM_CHART__) {
        global.__LANSHU_ZOOM_CHART__(zoomBtn.getAttribute('data-zoom'));
      }
    });

    // 鼠标滚轮缩放主K线图（防页面误滚动）
    var canvas = document.getElementById('mainCanvas');
    if (canvas) {
      canvas.addEventListener('wheel', function (ev) {
        if (!global.__LANSHU_ZOOM_CHART__) return;
        ev.preventDefault();
        global.__LANSHU_ZOOM_CHART__(ev.deltaY < 0 ? 'in' : 'out', ev.clientX);
      }, { passive: false });
    }

    // 初始化渲染一次
    renderElderAntiTrapStrip();
    renderMacroAuction(false);
  }

  global.LanShuV330 = {
    state: state,
    renderMacroAuction: renderMacroAuction,
    renderElderAntiTrapStrip: renderElderAntiTrapStrip,
    init: initV330Bindings
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initV330Bindings);
  } else {
    initV330Bindings();
  }
})(typeof window !== 'undefined' ? window : globalThis);
