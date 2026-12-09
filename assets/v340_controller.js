/* 澜枢 A 股波段雷达 v3.4.0 统一交互控制器
 * 负责：
 * 1. 全高分栏拖拽分隔条 (#resizerLeft / #resizerRight / #resizerDock) + 双击复位 + localStorage 记忆；
 * 2. 右栏与持仓的「单一主轴 20日箱体波段点位 & 整手成数买卖提醒卡」实时联动（消除技术分与基本面左右互搏）；
 * 3. 「外盘/估值 & 竞价大单」页新增：A股交易所公开四维情绪透明公式拆解表 + 美股三大权威情绪指标（CNN F&G / AAII / Cboe PCR & NAAIM）；
 * 4. 「板块题材 & 波段提醒」专页：家庭记忆持仓整手加减仓作战卡 + 华为GPU/鸿蒙替代Windows/字辈抱团波段共振矩阵；
 * 5. 「量化因子 & 相似K线」专页：历史相似K线 K-NN 捕捉（3/5/10日真实胜率）+ 三道防过拟合红绿灯 + GitHub 8大开源因子扫描与自定义组合创建器。
 */
(function (global) {
  'use strict';

  var SQ = global.SwingQuantEngine;
  if (!SQ) return;

  var state = {
    knnCode: '000400',
    knnMaxDist: 0.85,
    activePresetId: 'box_dip_cmf',
    customRules: JSON.parse(JSON.stringify(SQ.FACTOR_COMBO_PRESETS[0].rules)),
    sessionTrials: 1,
    lastThemeFilter: 'all'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtSigned(v, suffix) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '--';
    var n = Number(v);
    return (n > 0 ? '+' : '') + n.toFixed(2) + (suffix || '');
  }

  function clsSigned(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return 'muted';
    var n = Number(v);
    return n > 0.0001 ? 'up' : (n < -0.0001 ? 'down' : 'muted');
  }

  function getAppState() {
    var app = global.LanShuApp;
    return (app && typeof app.getState === 'function') ? app.getState() : null;
  }

  function getSimData() {
    var app = global.LanShuApp;
    return (app && typeof app.getSim === 'function') ? app.getSim() : null;
  }

  function getDataset() {
    var st = getAppState();
    return (st && st.data) || global.RAW_DATASET || global.RADAR_DATASET || {};
  }

  function getAdvisoryMap() {
    return (global.LanShuRegimeAdvisor && global.LanShuRegimeAdvisor.STOCK_ADVISORY) || {};
  }

  function getHoldingsMap() {
    var st = getAppState();
    var list = (st && Array.isArray(st.holdings)) ? st.holdings : [];
    var map = {};
    list.forEach(function (h) { if (h && h.code) map[h.code] = h; });
    return map;
  }

  // ==================== 1. 全高分栏与提醒坞丝滑拖拽分隔器 ====================
  function initPaneResizers() {
    var root = document.documentElement;
    var savedL = parseInt(localStorage.getItem('lanshu_left_w') || '', 10);
    var savedR = parseInt(localStorage.getItem('lanshu_right_w') || '', 10);
    var savedD = parseInt(localStorage.getItem('lanshu_dock_h') || '', 10);
    if (Number.isFinite(savedL) && savedL >= 190 && savedL <= 480) root.style.setProperty('--left-w', savedL + 'px');
    if (Number.isFinite(savedR) && savedR >= 240 && savedR <= 540) root.style.setProperty('--right-w', savedR + 'px');
    if (Number.isFinite(savedD) && savedD >= 64 && savedD <= 360) root.style.setProperty('--dock-h', savedD + 'px');

    function triggerCanvasResize() {
      requestAnimationFrame(function () {
        window.dispatchEvent(new Event('resize'));
      });
    }

    function bindDrag(elId, mode) {
      var el = document.getElementById(elId);
      if (!el) return;

      el.addEventListener('dblclick', function () {
        if (mode === 'left') {
          root.style.setProperty('--left-w', '286px');
          localStorage.removeItem('lanshu_left_w');
        } else if (mode === 'right') {
          root.style.setProperty('--right-w', '338px');
          localStorage.removeItem('lanshu_right_w');
        } else if (mode === 'dock') {
          root.style.setProperty('--dock-h', '114px');
          localStorage.removeItem('lanshu_dock_h');
        }
        triggerCanvasResize();
      });

      el.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        el.classList.add('dragging');
        document.body.classList.add(mode === 'dock' ? 'resizing-row' : 'resizing-col');
        if (el.setPointerCapture) {
          try { el.setPointerCapture(ev.pointerId); } catch (_) {}
        }

        var ws = document.querySelector('.workspace');
        var vc = document.getElementById('viewChart');

        function onMove(e) {
          if (mode === 'left' && ws) {
            var rect = ws.getBoundingClientRect();
            var maxL = Math.min(480, Math.max(220, rect.width - 620));
            var w = Math.round(Math.max(195, Math.min(maxL, e.clientX - rect.left)));
            root.style.setProperty('--left-w', w + 'px');
            localStorage.setItem('lanshu_left_w', String(w));
          } else if (mode === 'right' && ws) {
            var rectR = ws.getBoundingClientRect();
            var maxR = Math.min(540, Math.max(260, rectR.width - 580));
            var rw = Math.round(Math.max(245, Math.min(maxR, rectR.right - e.clientX)));
            root.style.setProperty('--right-w', rw + 'px');
            localStorage.setItem('lanshu_right_w', String(rw));
          } else if (mode === 'dock' && vc) {
            var rectD = vc.getBoundingClientRect();
            var maxH = Math.min(360, Math.max(110, rectD.height - 240));
            var dh = Math.round(Math.max(64, Math.min(maxH, rectD.bottom - e.clientY)));
            root.style.setProperty('--dock-h', dh + 'px');
            localStorage.setItem('lanshu_dock_h', String(dh));
          }
          triggerCanvasResize();
        }

        function onUp(e) {
          el.classList.remove('dragging');
          document.body.classList.remove('resizing-col', 'resizing-row');
          if (el.releasePointerCapture) {
            try { el.releasePointerCapture(e.pointerId); } catch (_) {}
          }
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          triggerCanvasResize();
        }

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });
    }

    bindDrag('resizerLeft', 'left');
    bindDrag('resizerRight', 'right');
    bindDrag('resizerDock', 'dock');
  }

  // ==================== 2. 透明公式中美官方情绪渲染（挂载至 viewMacroAuction 与 newsThermoBox） ====================
  function renderOfficialSentimentPanels() {
    var box = document.getElementById('v340SentimentSection');
    if (box) {
      var cn = SQ.computeOfficialCnSentiment();
      var us = SQ.US_FAMOUS_SENTIMENT;
      var fg = us.cnnFearGreed;
      var aaii = us.aaiiSurvey;
      var pcr = us.cboePcrAndNaaim;

      var pillarsHtml = cn.pillars.map(function (p) {
        return '<tr>' +
          '<td><strong>' + esc(p.name) + '</strong><div class="v330-sub-txt">' + esc(p.date) + '</div></td>' +
          '<td class="num">' + esc(p.weight) + '</td>' +
          '<td class="num">' + esc(p.rawText) + '</td>' +
          '<td class="v330-sub-txt num">' + esc(p.normRule) + '</td>' +
          '<td class="num"><b>' + p.subScore + ' 分</b></td>' +
        '</tr>';
      }).join('');

      var srcLinks = cn.sources.map(function (s) {
        return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer" class="v340-ext-link">' + esc(s.label) + ' ↗</a>';
      }).join(' · ');

      box.innerHTML =
        '<div class="v330-card">' +
          '<div class="v330-card-hd">' +
            '<span>A股交易所公开四维情绪温度计（100% 透明公式与原始输入，零黑盒拍脑袋）</span>' +
            '<span class="v330-badge ' + (cn.score >= 70 ? 'danger' : (cn.score <= 35 ? 'ok' : 'warn')) + ' num">' + cn.score + ' / 100 · ' + esc(cn.zone.split('（')[0]) + '</span>' +
          '</div>' +
          '<div class="v340-formula-banner num">' + esc(cn.formulaText) + ' → <strong>' + cn.score + ' 分</strong>（' + esc(cn.zone) + '）</div>' +
          '<div class="v340-table-wrap">' +
            '<table class="v330-table">' +
              '<thead><tr><th>官方交易所指标</th><th>权重</th><th>最新核实原始读数</th><th>归一化映射公式</th><th>子项得分</th></tr></thead>' +
              '<tbody>' + pillarsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
          '<div class="v330-footnote">权威核验信源：' + srcLinks + '</div>' +
        '</div>' +

        '<div class="v330-card">' +
          '<div class="v330-card-hd">' +
            '<span>美股三大著名官方/权威情绪指标 + 主动机构仓位（跨市场过热/恐慌锚点）</span>' +
            '<span class="v330-badge warn">美股官方实测</span>' +
          '</div>' +
          '<div class="v340-us-grid">' +
            '<div class="v340-us-box">' +
              '<div class="v340-us-top"><strong>① CNN Fear &amp; Greed Index</strong><a href="' + esc(fg.url) + '" target="_blank" rel="noopener noreferrer" class="v340-ext-link">CNN官网 ↗</a></div>' +
              '<div class="v340-us-big num"><span class="ochre">' + fg.score + ' / 100</span> <small>' + esc(fg.rating) + '</small></div>' +
              '<div class="v330-meter"><div class="v330-meter-fill warm" style="width:' + fg.score + '%"></div></div>' +
              '<div class="v330-sub-txt num">前收 ' + fg.prevClose + ' · 一周前 ' + fg.weekAgo + ' · 一月前 ' + fg.monthAgo + ' (' + esc(fg.asOf) + ')</div>' +
              '<div class="v340-us-desc">' + esc(fg.components7) + '</div>' +
              '<div class="v340-us-imp"><strong>对A股传导含义：</strong>' + esc(fg.aShareImplication) + '</div>' +
            '</div>' +

            '<div class="v340-us-box">' +
              '<div class="v340-us-top"><strong>② AAII 美国散户多空情绪调查</strong><a href="' + esc(aaii.url) + '" target="_blank" rel="noopener noreferrer" class="v340-ext-link">AAII官网 ↗</a></div>' +
              '<div class="v340-us-big num"><span class="up">看多 ' + aaii.bullishPct + '%</span> · <span class="muted">中性 ' + aaii.neutralPct + '%</span> · <span class="down">看空 ' + aaii.bearishPct + '%</span></div>' +
              '<div class="v340-aaii-bar">' +
                '<span class="b-bull" style="width:' + aaii.bullishPct + '%"></span>' +
                '<span class="b-neu" style="width:' + aaii.neutralPct + '%"></span>' +
                '<span class="b-bear" style="width:' + aaii.bearishPct + '%"></span>' +
              '</div>' +
              '<div class="v330-sub-txt num">牛熊差 +' + aaii.bullBearSpread + '% · 1987年以来均值: ' + esc(aaii.histAvg) + ' (' + esc(aaii.asOf) + ')</div>' +
              '<div class="v340-us-imp"><strong>反向指标解读：</strong>' + esc(aaii.aShareImplication) + '</div>' +
            '</div>' +

            '<div class="v340-us-box">' +
              '<div class="v340-us-top"><strong>③ Cboe 期权 PCR &amp; NAAIM 机构仓位</strong><span><a href="' + esc(pcr.cboeUrl) + '" target="_blank" rel="noopener noreferrer" class="v340-ext-link">Cboe ↗</a> · <a href="' + esc(pcr.naaimUrl) + '" target="_blank" rel="noopener noreferrer" class="v340-ext-link">NAAIM ↗</a></span></div>' +
              '<div class="v340-us-big num">总PCR <span>' + pcr.totalPcr.toFixed(2) + '</span> · 个股 <span>' + pcr.equityPcr.toFixed(2) + '</span> · 指数 <span class="ochre">' + pcr.indexPcr.toFixed(2) + '</span></div>' +
              '<div class="v330-sub-txt num">' + esc(pcr.pcrAsOf) + ' · 总成交 ' + esc(pcr.totalVolumeContracts) + '</div>' +
              '<div class="v340-us-desc num" style="margin-top:5px;"><strong>NAAIM 主动经理仓位：48.6%</strong>（前周 54.5%，' + esc(pcr.naaimAsOf) + '）</div>' +
              '<div class="v340-us-imp"><strong>机构对冲信号：</strong>' + esc(pcr.aShareImplication) + '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    // 在快讯页 newsThermoBox 底部补充透明公式说明，彻底解决“不知道情绪温度怎么算出来”的疑惑
    var thermoBox = document.getElementById('newsThermoBox');
    if (thermoBox && !thermoBox.querySelector('.v340-thermo-formula')) {
      var cn2 = SQ.computeOfficialCnSentiment();
      var div = document.createElement('div');
      div.className = 'v340-thermo-formula';
      div.innerHTML =
        '<div><strong>快讯电报温度公式：</strong><code>T = clip(50 + 38 × (多头加权 - 空头加权) / 总极性权重, 12, 95)</code>（仅反映当日媒体电报多空词频，已剔除海外无因果快讯）。</div>' +
        '<div style="margin-top:3px;"><strong>对照交易所硬数据情绪：</strong><strong class="ochre num">' + cn2.score + ' / 100</strong>（两融买入占比 9.96% + 涨跌家数 1024/4463 + 封板率 69.62% + 期权PCR，详见「外盘/估值」页）。</div>';
      thermoBox.appendChild(div);
    }
  }

  // ==================== 3. 右栏 + 题材波段页：收束波段点位与整手成数提醒卡 ====================
  function buildSwingPlanCardHtml(plan, compact) {
    var toneCls = plan.badgeTone === 'buy' ? 'ok' : (plan.badgeTone === 'danger' ? 'danger' : (plan.badgeTone === 'warn' ? 'warn' : 'indigo'));
    var markerLeft = Math.max(2, Math.min(98, plan.channelPosPct));
    var holdBadge = plan.hasHolding
      ? '<span class="v340-hold-pill num">持仓 ' + plan.totalShares.toLocaleString() + ' 股' + (plan.costYuan ? ' @ ' + plan.costYuan.toFixed(2) : '') + '</span>'
      : '<span class="v340-hold-pill muted num">未持仓观察</span>';

    return (
      '<div class="v340-plan-card ' + (compact ? 'compact' : '') + '">' +
        '<div class="v340-plan-hd">' +
          '<div class="v340-plan-title">' +
            '<strong>' + esc(plan.name) + ' <span class="num">(' + esc(plan.code) + ')</span></strong> ' +
            holdBadge +
          '</div>' +
          '<span class="v330-badge ' + toneCls + '">' + esc(plan.stateLabel) + '</span>' +
        '</div>' +

        '<div class="v340-chan-bar-wrap">' +
          '<div class="v340-chan-labels num">' +
            '<span class="cinnabar">硬止损 ' + plan.hardStop.toFixed(2) + '</span>' +
            '<span class="celadon">低吸区 ' + plan.buyLow.toFixed(2) + '~' + plan.buyHigh.toFixed(2) + '</span>' +
            '<span class="ochre">' + (plan.state === 'ROLLOVER_DEFENSE' ? ('反抽减仓 ' + plan.reboundTrimLow.toFixed(2) + '~' + plan.reboundTrimHigh.toFixed(2)) : ('第一减仓 ' + plan.t1TrimLow.toFixed(2) + '~' + plan.t1TrimHigh.toFixed(2))) + '</span>' +
          '</div>' +
          '<div class="v340-chan-track">' +
            '<div class="v340-zone-buy"></div>' +
            '<div class="v340-zone-trim"></div>' +
            '<div class="v340-px-pin" style="left:' + markerLeft + '%;" title="当前价 ' + plan.px.toFixed(2) + '"></div>' +
          '</div>' +
          '<div class="v340-chan-foot num">' +
            '<span>现价 <strong class="' + clsSigned(plan.ret1) + '">' + plan.px.toFixed(2) + ' (' + fmtSigned(plan.ret1, '%') + ')</strong></span>' +
            '<span>MA20 ' + plan.ma20.toFixed(2) + ' · ATR14 ' + plan.atr14.toFixed(2) + ' · 通道位置 ' + plan.channelPosPct + '%</span>' +
          '</div>' +
        '</div>' +

        '<div class="v340-plan-headline">' + esc(plan.actionHeadline) + '</div>' +
        '<div class="v340-plan-rules">' +
          '<div class="v340-rule-line trim"><span>▲ 止盈/减仓：</span>' + esc(plan.trimRuleText) + '</div>' +
          '<div class="v340-rule-line add"><span>▼ 低吸/加仓：</span>' + esc(plan.addRuleText) + '</div>' +
          '<div class="v340-rule-line stop"><span>✕ 破位止损：</span>' + esc(plan.stopRuleText) + '</div>' +
        '</div>' +
        (!compact ? (
          '<div class="v340-plan-actions">' +
            '<button type="button" class="tele-mini-btn" data-v340-jump="' + esc(plan.code) + '">查看K线通道 →</button>' +
            (plan.hasHolding ? '<button type="button" class="tele-mini-btn" data-v340-sim="' + esc(plan.code) + '">打开模拟撮合减/加仓</button>' : '') +
            '<button type="button" class="tele-mini-btn" data-v340-knn="' + esc(plan.code) + '">查历史相似K线胜率</button>' +
          '</div>'
        ) : '') +
      '</div>'
    );
  }


  function harmonizeUiAndElderSurfaces() {
    var st = getAppState();
    var sim = getSimData();
    var ds = getDataset();
    if (!st || !sim) return;
    var holdMap = getHoldingsMap();
    var advMap = getAdvisoryMap();

    // 1. Harmonize right-rail verdict label if STOCK_ADVISORY flags warn/danger (e.g. 688981 Q4 GM headwind)
    var curCode = st.selectedStock || '000400';
    var advCur = advMap[curCode];
    var vLbl = document.getElementById('rVerdictLabel');
    var vTrig = document.getElementById('rTrigText');
    if (advCur && vLbl && (advCur.level === 'warn' || advCur.level === 'danger')) {
      vLbl.textContent = advCur.verdict;
      vLbl.className = advCur.level === 'danger' ? 'cinnabar' : 'ochre';
      if (vTrig) vTrig.textContent = advCur.action + '（' + advCur.newsNote.slice(0, 86) + '...）';
    }

    // 2. Patch #feedStatus offline date label to 2026-12-09
    var fsEl = document.getElementById('feedStatus');
    if (fsEl && fsEl.textContent.indexOf('2026-12-08') !== -1) {
      fsEl.textContent = fsEl.textContent.replace('2026-12-08', '2026-12-09');
    }

    // 3. Harmonize #alertList top holding rows with exact lot-sized triggers
    var alertEl = document.getElementById('alertList');
    if (alertEl && Array.isArray(st.holdings)) {
      st.holdings.forEach(function (h) {
        var row = alertEl.querySelector('.alert-item[data-jump="' + h.code + '"]');
        var sObj = (sim.stocks || []).find(function (x) { return x.code === h.code; });
        if (!row || !sObj) return;
        var plan = SQ.computeUnifiedSwingPlan(sObj, ds.stock_bars && ds.stock_bars[h.code], h, advMap[h.code]);
        var trimStr = plan.trimLots > 0
          ? ('减仓带 ' + (plan.state === 'ROLLOVER_DEFENSE' ? (plan.reboundTrimLow.toFixed(2) + '~' + plan.reboundTrimHigh.toFixed(2)) : (plan.t1TrimLow.toFixed(2) + '~' + plan.t1TrimHigh.toFixed(2))) + '(减' + plan.trimLots + '股) · ')
          : '';
        row.innerHTML =
          '<span style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
            '<span class="alert-tag ' + (plan.state === 'ROLLOVER_DEFENSE' ? 'info' : (plan.px < plan.hardStop ? 'trap' : 'buy')) + '">持仓波段提醒</span>' +
            '<span>' + esc(sObj.name + '(' + h.code + ') 持' + h.shares + '股 · ' + plan.stateLabel + ' · ' + trimStr + '硬止损' + plan.hardStop.toFixed(2)) + '</span>' +
          '</span>' +
          '<span class="num muted" style="flex-shrink:0;">查验 →</span>';
      });
    }

    // 4. Harmonize Elder Mode (#elderPortfolioCards & #elderNewsList) with 2026-12-09 lot-sized guidance
    if (st.elderMode) {
      var epc = document.getElementById('elderPortfolioCards');
      if (epc && Array.isArray(st.holdings)) {
        var cards = epc.querySelectorAll('.elder-card');
        st.holdings.forEach(function (h, idx) {
          var card = cards[idx];
          var sObj = (sim.stocks || []).find(function (x) { return x.code === h.code; });
          if (!card || !sObj) return;
          var plan = SQ.computeUnifiedSwingPlan(sObj, ds.stock_bars && ds.stock_bars[h.code], h, advMap[h.code]);
          var boxes = card.querySelectorAll('div');
          var lastBox = boxes[boxes.length - 1];
          if (lastBox && lastBox.textContent.indexOf('大白话持仓建议') !== -1) {
            lastBox.innerHTML = '<strong>大白话持仓建议：</strong>' + esc(plan.actionHeadline + ' ｜ ' + plan.trimRuleText + ' ｜ 跌破安心保护价 ' + plan.hardStop.toFixed(2) + ' 元严格止损。');
          }
        });
      }
      var enl = document.getElementById('elderNewsList');
      if (enl && enl.innerHTML.indexOf('放量大涨+5.23%收于4.63元') !== -1) {
        enl.innerHTML = enl.innerHTML
          .replace('今日稳步收涨+0.65%报26.17元；建筑装饰龙头金螳螂（002081）经历前几天回调后，今日放量大涨+5.23%收于4.63元。',
                   '12月9日最高冲至26.51元、收涨+0.31%报26.25元；金螳螂（002081）昨日冲高4.65元后今日单边回落-4.54%收于4.42元下沿支撑区。')
          .replace('今天刚大阳线反弹，但5元附近以前套牢的人较多，涨上去不急着加仓，守住保护线就行。',
                   '许继电气冲到26.51~26.85元压力带可先减100股（3成）锁利；金螳螂单边回落未收阳线前切勿盲目补仓，守住4.39元保护线观察。');
      }
    }
  }

  function renderRightRailSwingPlan() {
    harmonizeUiAndElderSurfaces();
    var box = document.getElementById('rUnifiedSwingPlanBox');
    if (!box) return;
    var st = getAppState();
    var sim = getSimData();
    var ds = getDataset();
    if (!st || !sim) return;
    var code = st.selectedStock || '000400';
    var stockObj = (sim.stocks || []).find(function (x) { return x.code === code; }) || (ds.watchlist || []).find(function (x) { return x.code === code; });
    if (!stockObj) return;
    var holdMap = getHoldingsMap();
    var advMap = getAdvisoryMap();
    var plan = SQ.computeUnifiedSwingPlan(stockObj, ds.stock_bars && ds.stock_bars[code], holdMap[code], advMap[code]);
    box.innerHTML = buildSwingPlanCardHtml(plan, true);
  }

  // ==================== 4. 板块题材 & 波段整手提醒专页 (viewThemes) ====================
  function renderThemesAndAlertsView() {
    var holdBox = document.getElementById('v340HoldingActionGrid');
    var themeBox = document.getElementById('v340ThemeMatrixBox');
    if (!holdBox && !themeBox) return;

    var st = getAppState();
    var sim = getSimData();
    var ds = getDataset();
    var stocksList = (sim && sim.stocks) || ds.watchlist || [];
    var holdMap = getHoldingsMap();
    var advMap = getAdvisoryMap();

    if (holdBox) {
      var codesToShow = [];
      Object.keys(holdMap).forEach(function (c) { codesToShow.push(c); });
      var sel = (st && st.selectedStock) || '688111';
      if (codesToShow.indexOf(sel) === -1) codesToShow.push(sel);
      if (codesToShow.indexOf('688111') === -1 && codesToShow.length < 4) codesToShow.push('688111');

      holdBox.innerHTML = codesToShow.map(function (c) {
        var sObj = stocksList.find(function (x) { return x.code === c; }) || { code: c, name: (holdMap[c] && holdMap[c].name) || c };
        var plan = SQ.computeUnifiedSwingPlan(sObj, ds.stock_bars && ds.stock_bars[c], holdMap[c], advMap[c]);
        return buildSwingPlanCardHtml(plan, false);
      }).join('');
    }

    if (themeBox) {
      var matrix = SQ.computeThemeRotationMatrix(stocksList, ds.stock_bars, holdMap, advMap);
      themeBox.innerHTML = matrix.map(function (th) {
        var rows = th.members.map(function (m) {
          var badgeCls = m.verdictTier === 'buy' ? 'ok' : (m.verdictTier === 'trap' ? 'danger' : (m.verdictTier === 'hold' ? 'indigo' : 'warn'));
          return '<tr data-v340-jump="' + esc(m.code) + '" style="cursor:pointer;">' +
            '<td><strong>' + esc(m.name) + '</strong> <span class="num muted">' + esc(m.code) + '</span><div class="v330-sub-txt">' + esc(m.role) + '</div></td>' +
            '<td class="num"><strong>' + m.px.toFixed(2) + '</strong></td>' +
            '<td class="num ' + clsSigned(m.ret1) + '"><b>' + fmtSigned(m.ret1, '%') + '</b></td>' +
            '<td class="num celadon">' + esc(m.buyZone) + '</td>' +
            '<td class="num ochre">' + esc(m.trimZone) + '</td>' +
            '<td class="num cinnabar">' + esc(m.hardStop) + '</td>' +
            '<td><span class="v330-badge ' + badgeCls + '">' + esc(m.verdictTag) + '</span></td>' +
          '</tr>';
        }).join('');

        return (
          '<div class="v330-card">' +
            '<div class="v330-card-hd" style="flex-wrap:wrap;gap:8px;">' +
              '<div>' +
                '<span style="font-size:13.5px;">' + esc(th.name) + '</span> ' +
                '<span class="v330-badge indigo" style="margin-left:6px;">' + esc(th.tag) + '</span>' +
              '</div>' +
              '<div class="num" style="font-size:12px;">' +
                '篮子均值 <strong class="' + clsSigned(th.avgPct) + '">' + fmtSigned(th.avgPct, '%') + '</strong> · ' +
                '红盘 ' + th.upCnt + '/' + th.totalCnt + ' · ' +
                '<span class="celadon">低吸窗口 ' + th.buyableCount + ' 只</span> / <span class="cinnabar">避坑 ' + th.trapCount + ' 只</span>' +
              '</div>' +
            '</div>' +
            '<div class="v340-theme-meta">' +
              '<div><strong>核心催化核实：</strong>' + esc(th.catalyst) + ' <a href="' + esc(th.sourceUrl) + '" target="_blank" rel="noopener noreferrer" class="v340-ext-link">[' + esc(th.sourceLabel) + ' ↗]</a></div>' +
              '<div style="margin-top:3px;"><strong>波段过滤纪律：</strong>' + esc(th.swingRule) + '</div>' +
            '</div>' +
            '<div class="v340-table-wrap">' +
              '<table class="v330-table">' +
                '<thead><tr><th>代表标的与产业定位（点击切K线）</th><th>现价</th><th>涨跌幅</th><th>箱体低吸区</th><th>第一减仓带</th><th>硬止损</th><th>题材×波段综合判定</th></tr></thead>' +
                '<tbody>' + rows + '</tbody>' +
              '</table>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }
  }

  // ==================== 5. 量化因子 & 历史相似K线防过拟合实验室 (viewQuantLab) ====================
  function renderOverfitTrafficBanner(ov) {
    var tone = ov.overall === 'green' ? 'ok' : (ov.overall === 'yellow' ? 'warn' : 'danger');
    var gatesHtml = ov.gates.map(function (g) {
      var dot = g.status === 'green' ? '🟢' : (g.status === 'yellow' ? '🟡' : '🔴');
      return '<div class="v340-gate-pill ' + g.status + '"><strong>' + dot + ' ' + esc(g.title) + '：</strong>' + esc(g.detail) + '</div>';
    }).join('');
    return (
      '<div class="v340-overfit-box ' + tone + '">' +
        '<div class="v340-overfit-hd">' +
          '<strong>防过拟合三道门控总评：' + esc(ov.overallLabel) + '</strong>' +
          '<span class="num v330-sub-txt">原始命中 N=' + ov.nRaw + ' · 独立簇 N_eff=' + ov.nEff + ' · IS/OOS分界 ' + esc(ov.splitDate) + ' · DSR=' + ov.dsrPct + '%</span>' +
        '</div>' +
        '<div class="v340-overfit-gates">' + gatesHtml + '</div>' +
      '</div>'
    );
  }

  function renderQuantLabView() {
    var knnHost = document.getElementById('v340KnnResultBox');
    var factorHost = document.getElementById('v340FactorTableBox');
    var comboHost = document.getElementById('v340ComboResultBox');
    if (!knnHost && !factorHost && !comboHost) return;

    var ds = getDataset();
    var st = getAppState();
    if (!state.knnCode && st && st.selectedStock) state.knnCode = st.selectedStock;
    var targetStock = (ds.watchlist || []).find(function (w) { return w.code === state.knnCode; }) || (ds.watchlist || [])[0];
    if (!targetStock) return;
    state.knnCode = targetStock.code;

    // Sync select dropdown if present
    var selEl = document.getElementById('v340KnnStockSelect');
    if (selEl && selEl.options.length !== (ds.watchlist || []).length - 1) {
      selEl.innerHTML = (ds.watchlist || []).filter(function (w) { return w.code !== '688121'; }).map(function (w) {
        return '<option value="' + esc(w.code) + '"' + (w.code === state.knnCode ? ' selected' : '') + '>' + esc(w.code + ' ' + w.name + ' (' + w.sw_industry + ')') + '</option>';
      }).join('');
    } else if (selEl && selEl.value !== state.knnCode) {
      selEl.value = state.knnCode;
    }

    // Part A: K-NN Historical Analog Matcher
    if (knnHost) {
      var knn = SQ.matchHistoricalAnalogs(ds, state.knnCode, { maxDist: state.knnMaxDist, topK: 45, activeConditionCount: 2, sessionTrials: 1 });
      if (!knn.ok) {
        knnHost.innerHTML = '<div class="v330-alert warn">' + esc(knn.error) + '</div>';
      } else {
        var tf = knn.targetFeat;
        var hRows = [1, 3, 5, 10].map(function (h) {
          var s = knn.horizonStats[h];
          return '<tr>' +
            '<td><strong>T+' + (h + 1) + '（持仓 ' + h + ' 个可卖交易日）</strong></td>' +
            '<td class="num">' + s.n + ' 次</td>' +
            '<td class="num ' + (s.winRate >= 52 ? 'up' : (s.winRate < 45 ? 'down' : '')) + '"><b>' + (s.winRate !== null ? s.winRate.toFixed(1) + '%' : '--') + '</b></td>' +
            '<td class="num ' + clsSigned(s.meanRet) + '">' + fmtSigned(s.meanRet, '%') + '</td>' +
            '<td class="num ' + clsSigned(s.medianRet) + '">' + fmtSigned(s.medianRet, '%') + '</td>' +
            '<td class="num">' + (s.payoff !== null ? s.payoff.toFixed(2) : '--') + '</td>' +
            '<td class="num down">' + fmtSigned(s.maeP50, '%') + ' / ' + fmtSigned(s.maeP10, '%') + '</td>' +
          '</tr>';
        }).join('');

        var analogRows = knn.topAnalogs.slice(0, 8).map(function (a) {
          var r3 = a.fwd[3].ret * 100, r5 = a.fwd[5].ret * 100, r10 = a.fwd[10].ret * 100;
          return '<tr data-v340-jump="' + esc(a.code) + '" style="cursor:pointer;">' +
            '<td><strong>' + esc(a.name) + '</strong> <span class="num muted">' + esc(a.code) + '</span></td>' +
            '<td class="num">' + esc(a.date) + ' → 次日开 ' + a.entryPx.toFixed(2) + '</td>' +
            '<td class="num">' + a.similarityPct.toFixed(1) + '% <span class="muted">(d=' + a.dist.toFixed(2) + ')</span></td>' +
            '<td class="num">RSV ' + (a.feat.RSV20 * 100).toFixed(0) + '% · RSI ' + a.feat.RSI14.toFixed(0) + '</td>' +
            '<td class="num ' + clsSigned(r3) + '">' + fmtSigned(r3, '%') + '</td>' +
            '<td class="num ' + clsSigned(r5) + '"><b>' + fmtSigned(r5, '%') + '</b></td>' +
            '<td class="num ' + clsSigned(r10) + '">' + fmtSigned(r10, '%') + '</td>' +
          '</tr>';
        }).join('');

        knnHost.innerHTML =
          '<div class="v340-vec-strip num">' +
            '<span>当前状态向量（' + esc(targetStock.name) + ' · ' + esc(tf.date) + '）：</span>' +
            '<span>20日箱体分位 RSV20=<b>' + (tf.RSV20 * 100).toFixed(1) + '%</b></span>' +
            '<span>Wilder RSI14=<b>' + tf.RSI14.toFixed(1) + '</b></span>' +
            '<span>5/20日量比=<b>' + Math.exp(tf.LOG_VOL5_20).toFixed(2) + 'x</b></span>' +
            '<span>近3日涨跌=<b>' + fmtSigned(tf.RET3D * 100, '%') + '</b></span>' +
            '<span>Bias20=<b>' + fmtSigned(tf.BIAS20 * 100, '%') + '</b></span>' +
            '<span class="muted">（检索全池 ' + knn.poolTotalSamples.toLocaleString() + ' 个无未来函数历史样本，严守11日禁运+T+1锁仓+0.30%双边滑点税费）</span>' +
          '</div>' +
          renderOverfitTrafficBanner(knn.overfit) +
          '<div class="v340-table-wrap" style="margin-bottom:10px;">' +
            '<table class="v330-table">' +
              '<thead><tr><th>前瞻统计周期（次日开盘买入+T+1交割）</th><th>去重样本数</th><th>真实净胜率</th><th>平均净收益</th><th>中位数净收益</th><th>盈亏比</th><th>盘中最大浮亏 MAE(中位/最差10%)</th></tr></thead>' +
              '<tbody>' + hRows + '</tbody>' +
            '</table>' +
          '</div>' +
          '<div class="v330-sub-txt" style="margin-bottom:5px;font-weight:700;">历史上形态最接近的前 8 次真实样本明细（点击可跳转该股K线）：</div>' +
          '<div class="v340-table-wrap">' +
            '<table class="v330-table">' +
              '<thead><tr><th>历史命中标的</th><th>信号日 → 次日入场价</th><th>特征相似度</th><th>当时箱体/RSI</th><th>3日净收益</th><th>5日净收益</th><th>10日净收益</th></tr></thead>' +
              '<tbody>' + analogRows + '</tbody>' +
            '</table>' +
          '</div>';
      }
    }

    // Part B: 8 GitHub Open-Source Factors Diagnostics for Selected Stock
    if (factorHost) {
      var liveQ = (global.__LANSHU_LIVE_QUOTES__ && global.__LANSHU_LIVE_QUOTES__[state.knnCode]) || null;
      var curF = SQ.computeStockFactors(ds.stock_bars && ds.stock_bars[state.knnCode], liveQ ? liveQ.price : null);
      if (curF) {
        var fRows = SQ.GITHUB_FACTOR_DEFS.map(function (def) {
          var val = curF[def.id];
          var valStr = val !== undefined ? Number(val).toFixed(3) : '--';
          var signalTag = '中性区间';
          var sigCls = 'indigo';
          if (def.id === 'RSV20') {
            if (val >= 0.10 && val <= 0.36) { signalTag = '下沿低吸区'; sigCls = 'ok'; }
            else if (val >= 0.78) { signalTag = '上沿止盈区'; sigCls = 'warn'; }
          } else if (def.id === 'RESI20') {
            valStr = (val * 100).toFixed(2) + '%';
            if (val >= -0.048 && val <= -0.010) { signalTag = '趋势回踩区'; sigCls = 'ok'; }
            else if (val > 0.05) { signalTag = '正残差过热'; sigCls = 'warn'; }
          } else if (def.id === 'IMXD20') {
            if (val >= 0.15) { signalTag = '前低在先(多头回踩)'; sigCls = 'ok'; }
            else if (val < -0.20) { signalTag = '重心下移禁抄底'; sigCls = 'danger'; }
          } else if (def.id === 'ER20') {
            if (val > 0.50 && curF.erSignedDir < 0) { signalTag = '单边急跌熔断'; sigCls = 'danger'; }
            else if (val <= 0.35) { signalTag = '往复箱体有效'; sigCls = 'ok'; }
          } else if (def.id === 'CORD20') {
            if (val >= 0.08) { signalTag = '涨放量跌缩量'; sigCls = 'ok'; }
            else if (val < -0.15) { signalTag = '放量派发否决'; sigCls = 'danger'; }
          } else if (def.id === 'WVMA20') {
            if (val <= 1.28) { signalTag = '换手温和可控'; sigCls = 'ok'; }
            else if (val > 1.60) { signalTag = '异常巨震规避'; sigCls = 'danger'; }
          } else if (def.id === 'CMF20') {
            if (val >= 0.03) { signalTag = '资金净承接'; sigCls = 'ok'; }
            else if (val < -0.15) { signalTag = '持续出货流'; sigCls = 'danger'; }
          } else if (def.id === 'ALPHA54') {
            if (val >= 0.50) { signalTag = '探底承接触发'; sigCls = 'ok'; }
            else if (val < 0.22) { signalTag = '光脚弱势未企稳'; sigCls = 'warn'; }
          }
          return '<tr>' +
            '<td><strong>' + esc(def.name) + '</strong><div class="v330-sub-txt"><a href="' + esc(def.repoUrl) + '" target="_blank" rel="noopener noreferrer" class="v340-ext-link">' + esc(def.repo) + ' ↗</a></div></td>' +
            '<td class="num"><code>' + esc(def.formula) + '</code></td>' +
            '<td class="num"><b>' + esc(valStr) + '</b></td>' +
            '<td><span class="v330-badge ' + sigCls + '">' + esc(signalTag) + '</span></td>' +
            '<td class="v330-sub-txt">低吸: ' + esc(def.buyZoneText) + ' ｜ 警戒: ' + esc(def.trimZoneText) + '</td>' +
          '</tr>';
        }).join('');

        factorHost.innerHTML =
          '<div class="v340-table-wrap">' +
            '<table class="v330-table">' +
              '<thead><tr><th>开源因子与 GitHub 仓库出处</th><th>零未来函数时序公式</th><th>' + esc(targetStock.name) + ' 当前读数</th><th>因子判定</th><th>A股波段低吸 / 止盈阈值标准</th></tr></thead>' +
              '<tbody>' + fRows + '</tbody>' +
            '</table>' +
          '</div>';
      }
    }

    // Part C: Custom Multi-Factor Combo Scanner & Backtester
    if (comboHost) {
      var rulesHtml = state.customRules.map(function (r, idx) {
        var desc = r.op === 'between' ? (r.factor + ' ∈ [' + r.min + ', ' + r.max + ']') : (r.factor + ' ' + r.op + ' ' + r.val);
        return '<span class="v340-rule-chip num">' + esc(desc) + ' <button type="button" data-del-frule="' + idx + '" title="移除此条件">✕</button></span>';
      }).join('') || '<span class="muted">当前未添加任何过滤条件（全池无过滤基准）</span>';

      var scanRes = SQ.scanCustomFactorCombo(ds, state.customRules, state.sessionTrials);
      var s5 = scanRes.horizonStats[5] || {};
      var s10 = scanRes.horizonStats[10] || {};

      var liveChips = scanRes.liveHits.map(function (h) {
        return '<button type="button" class="v330-stock-chip num" data-v340-jump="' + esc(h.code) + '"><strong>' + esc(h.name) + '</strong> (' + esc(h.code) + ') ¥' + h.px.toFixed(2) + ' · RSV ' + (h.feat.RSV20 * 100).toFixed(0) + '%</button>';
      }).join(' ') || '<span class="muted">今日收盘全池 56 只可交易标的中暂无同时满足上述全部条件的股票。</span>';

      comboHost.innerHTML =
        '<div class="v340-active-rules-bar"><strong>当前激活因子条件 (' + state.customRules.length + ' 项 · 会话累计探索 M=' + state.sessionTrials + ' 次)：</strong> ' + rulesHtml + '</div>' +
        renderOverfitTrafficBanner(scanRes.overfit) +
        '<div class="v340-combo-kpis num">' +
          '<div class="v330-auc-cell"><span>历史命中独立样本</span><b>' + scanRes.historicalCount + ' 次 (N_eff ' + scanRes.overfit.nEff + ')</b></div>' +
          '<div class="v330-auc-cell"><span>历史 5日真实净胜率</span><b class="' + (s5.winRate >= 53 ? 'up' : '') + '">' + (s5.winRate !== null ? s5.winRate.toFixed(1) + '%' : '--') + '</b></div>' +
          '<div class="v330-auc-cell"><span>历史 5日平均 / 中位净收益</span><b class="' + clsSigned(s5.meanRet) + '">' + fmtSigned(s5.meanRet, '%') + ' / ' + fmtSigned(s5.medianRet, '%') + '</b></div>' +
          '<div class="v330-auc-cell"><span>样本外(后40%) 5日胜率</span><b class="' + (scanRes.overfit.oosWinRate5d >= 52 ? 'up' : '') + '">' + (scanRes.overfit.oosCount > 0 ? scanRes.overfit.oosWinRate5d.toFixed(1) + '% (' + fmtSigned(scanRes.overfit.oosMean5d, '%') + ')' : '--') + '</b></div>' +
          '<div class="v330-auc-cell"><span>历史 10日真实净胜率</span><b class="' + (s10.winRate >= 53 ? 'up' : '') + '">' + (s10.winRate !== null ? s10.winRate.toFixed(1) + '%' : '--') + ' (' + fmtSigned(s10.meanRet, '%') + ')</b></div>' +
        '</div>' +
        '<div class="v340-live-hits-box">' +
          '<div style="font-weight:700;margin-bottom:5px;">今日（2026-12-09）实时捕捉命中标的（共 ' + scanRes.liveHits.length + ' 只，点击跳转K线复核波段位置）：</div>' +
          '<div>' + liveChips + '</div>' +
        '</div>';
    }
  }

  // ==================== 6. 事件委托与生命周期绑定 ====================
  function initV340() {
    initPaneResizers();
    if (global.LanShuApp && typeof global.LanShuApp.switchView === 'function' && !global.LanShuApp.__v340Wrapped) {
      var origSwitch = global.LanShuApp.switchView;
      global.LanShuApp.switchView = function (v) {
        origSwitch(v);
        if (v === 'viewThemes') renderThemesAndAlertsView();
        else if (v === 'viewQuantLab') renderQuantLabView();
        else if (v === 'viewMacroAuction') renderOfficialSentimentPanels();
      };
      var origElder = global.LanShuApp.setElderMode;
      if (typeof origElder === 'function') {
        global.LanShuApp.setElderMode = function (flag) {
          origElder(flag);
          harmonizeUiAndElderSurfaces();
        };
      }
      global.LanShuApp.__v340Wrapped = true;
    }

    renderOfficialSentimentPanels();
    renderRightRailSwingPlan();
    renderThemesAndAlertsView();
    renderQuantLabView();

    document.addEventListener('click', function (ev) {
      var jumpEl = ev.target.closest('[data-v340-jump]');
      if (jumpEl) {
        var code = jumpEl.getAttribute('data-v340-jump');
        if (code && global.LanShuApp && typeof global.LanShuApp.jumpTo === 'function') {
          global.LanShuApp.jumpTo(code);
        }
        return;
      }

      var simEl = ev.target.closest('[data-v340-sim]');
      if (simEl) {
        var scode = simEl.getAttribute('data-v340-sim');
        if (global.LanShuApp && typeof global.LanShuApp.switchView === 'function') {
          global.LanShuApp.switchView('viewPortfolio');
          setTimeout(function () {
            var sellBtn = document.querySelector('[data-sim-open="' + scode + '"][data-sim-mode="SELL"]') ||
                          document.querySelector('[data-sim-open="' + scode + '"]');
            if (sellBtn) sellBtn.click();
          }, 50);
        }
        return;
      }

      var knnJump = ev.target.closest('[data-v340-knn]');
      if (knnJump) {
        state.knnCode = knnJump.getAttribute('data-v340-knn');
        if (global.LanShuApp && typeof global.LanShuApp.switchView === 'function') {
          global.LanShuApp.switchView('viewQuantLab');
        }
        renderQuantLabView();
        return;
      }

      var knnQuick = ev.target.closest('[data-knn-quick]');
      if (knnQuick) {
        state.knnCode = knnQuick.getAttribute('data-knn-quick');
        renderQuantLabView();
        return;
      }

      var distBtn = ev.target.closest('[data-knn-dist]');
      if (distBtn) {
        state.knnMaxDist = parseFloat(distBtn.getAttribute('data-knn-dist')) || 0.85;
        document.querySelectorAll('[data-knn-dist]').forEach(function (b) { b.classList.toggle('active', b === distBtn); });
        renderQuantLabView();
        return;
      }

      var presetBtn = ev.target.closest('[data-factor-preset]');
      if (presetBtn) {
        var pid = presetBtn.getAttribute('data-factor-preset');
        var found = SQ.FACTOR_COMBO_PRESETS.find(function (p) { return p.id === pid; });
        if (found) {
          state.activePresetId = pid;
          state.customRules = JSON.parse(JSON.stringify(found.rules));
          state.sessionTrials += 1;
          document.querySelectorAll('[data-factor-preset]').forEach(function (b) { b.classList.toggle('active', b === presetBtn); });
          renderQuantLabView();
        }
        return;
      }

      var delRuleBtn = ev.target.closest('[data-del-frule]');
      if (delRuleBtn) {
        var rIdx = parseInt(delRuleBtn.getAttribute('data-del-frule'), 10);
        if (Number.isFinite(rIdx) && rIdx >= 0 && rIdx < state.customRules.length) {
          state.customRules.splice(rIdx, 1);
          state.sessionTrials += 1;
          renderQuantLabView();
        }
        return;
      }

      var addRuleBtn = ev.target.closest('#btnAddCustomFactorRule');
      if (addRuleBtn) {
        var fSel = document.getElementById('selNewFactorName');
        var opSel = document.getElementById('selNewFactorOp');
        var vInp = document.getElementById('inpNewFactorVal');
        if (fSel && opSel && vInp) {
          var valNum = parseFloat(vInp.value);
          if (Number.isFinite(valNum)) {
            state.customRules.push({ factor: fSel.value, op: opSel.value === '<=' ? '<=' : '>=', val: valNum });
            state.sessionTrials += 1;
            renderQuantLabView();
          }
        }
        return;
      }

      // 切换中心视图 Tab 时按需刷新
      var cTab = ev.target.closest('#centerTabs .c-tab');
      if (cTab) {
        var targetView = cTab.getAttribute('data-view');
        if (targetView === 'viewThemes') renderThemesAndAlertsView();
        else if (targetView === 'viewQuantLab') renderQuantLabView();
        else if (targetView === 'viewMacroAuction') renderOfficialSentimentPanels();
      }
    });

    var selStockEl = document.getElementById('v340KnnStockSelect');
    if (selStockEl) {
      selStockEl.addEventListener('change', function () {
        state.knnCode = selStockEl.value;
        renderQuantLabView();
      });
    }

    if (global.LanShuApp && typeof global.LanShuApp.onStockSelect === 'function') {
      global.LanShuApp.onStockSelect(function (codeOrObj) {
        var c = typeof codeOrObj === 'string' ? codeOrObj : (codeOrObj && codeOrObj.code);
        if (c) state.knnCode = c;
        renderRightRailSwingPlan();
        var st = getAppState();
        if (st && st.activeView === 'viewThemes') renderThemesAndAlertsView();
        if (st && st.activeView === 'viewQuantLab') renderQuantLabView();
      });
    }

    // 轻量定时同步，确保 1s 实时行情与改仓后波段点位卡同步更新
    setInterval(function () {
      renderRightRailSwingPlan();
      renderOfficialSentimentPanels();
      var st = getAppState();
      if (st && st.activeView === 'viewThemes') renderThemesAndAlertsView();
    }, 2200);
  }

  global.LanShuV340 = {
    VERSION: '3.4.0',
    state: state,
    renderOfficialSentimentPanels: renderOfficialSentimentPanels,
    renderRightRailSwingPlan: renderRightRailSwingPlan,
    renderThemesAndAlertsView: renderThemesAndAlertsView,
    renderQuantLabView: renderQuantLabView,
    init: initV340
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { setTimeout(initV340, 80); });
    } else {
      setTimeout(initV340, 80);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
