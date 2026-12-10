(function (global) {
  'use strict';

  // 同花顺/东方财富级四档大单与手数统计引擎
  // 口径：特大单 >= 100万元，大单 20-100万元，中单 4-20万元，小单 < 4万元
  // 零幻觉：若 ticks 为空或非数组，一律返回 available: false，前端显示 "--"
  function classifyOrderFlow(ticks) {
    if (!Array.isArray(ticks) || ticks.length === 0) {
      return {
        available: false,
        note: '逐笔成交没有取到，不出统计。',
        totalHands: null,
        totalAmountWan: null,
        buyHands: null,
        sellHands: null,
        netInflowWan: null,
        largeNetInflowWan: null,
        largeNetRatioPct: null,
        tiers: null
      };
    }

    var tiers = {
      superLarge: { label: '特大单 (≥100万)', minWan: 100, buyWan: 0, sellWan: 0, buyHands: 0, sellHands: 0, count: 0 },
      large:      { label: '大单 (20-100万)', minWan: 20,  buyWan: 0, sellWan: 0, buyHands: 0, sellHands: 0, count: 0 },
      medium:     { label: '中单 (4-20万)',   minWan: 4,   buyWan: 0, sellWan: 0, buyHands: 0, sellHands: 0, count: 0 },
      small:      { label: '小单 (<4万)',     minWan: 0,   buyWan: 0, sellWan: 0, buyHands: 0, sellHands: 0, count: 0 }
    };

    var totalHands = 0, totalAmountWan = 0, buyHands = 0, sellHands = 0, buyWan = 0, sellWan = 0;

    for (var i = 0; i < ticks.length; i++) {
      var tk = ticks[i];
      var price = Number(tk.price || 0);
      var hands = Number(tk.hands || 0);
      if (price <= 0 || hands <= 0) continue;
      var amtWan = (price * hands * 100) / 10000; // 1手=100股，换算万元
      var side = tk.side === 'B' ? 'B' : (tk.side === 'S' ? 'S' : 'N');

      totalHands += hands;
      totalAmountWan += amtWan;

      var bucket = amtWan >= 100 ? tiers.superLarge : (amtWan >= 20 ? tiers.large : (amtWan >= 4 ? tiers.medium : tiers.small));
      bucket.count += 1;
      if (side === 'B') {
        buyHands += hands;
        buyWan += amtWan;
        bucket.buyHands += hands;
        bucket.buyWan += amtWan;
      } else if (side === 'S') {
        sellHands += hands;
        sellWan += amtWan;
        bucket.sellHands += hands;
        bucket.sellWan += amtWan;
      }
    }

    if (totalHands <= 0) {
      return { available: false, note: '逐笔样本的有效手数是 0，不出统计。', tiers: null };
    }

    var largeBuyWan = tiers.superLarge.buyWan + tiers.large.buyWan;
    var largeSellWan = tiers.superLarge.sellWan + tiers.large.sellWan;
    var largeNetInflowWan = largeBuyWan - largeSellWan;
    var largeNetRatioPct = totalAmountWan > 0 ? (largeNetInflowWan / totalAmountWan) * 100 : 0;

    return {
      available: true,
      sampleCount: ticks.length,
      totalHands: Math.round(totalHands),
      totalAmountWan: +totalAmountWan.toFixed(2),
      buyHands: Math.round(buyHands),
      sellHands: Math.round(sellHands),
      buyWan: +buyWan.toFixed(2),
      sellWan: +sellWan.toFixed(2),
      netInflowWan: +(buyWan - sellWan).toFixed(2),
      largeNetInflowWan: +largeNetInflowWan.toFixed(2),
      largeNetRatioPct: +largeNetRatioPct.toFixed(2),
      tiers: tiers
    };
  }

  // 解析腾讯逐笔明细字符串 (格式: seq/HH:MM:SS/price/hands/amount/B|S|M)
  function parseTencentDeals(rawStr) {
    if (!rawStr || typeof rawStr !== 'string') return [];
    var parts = rawStr.split('|');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var f = parts[i].split('/');
      if (f.length < 6) continue;
      var price = parseFloat(f[2]);
      var hands = parseInt(f[3], 10);
      var side = f[5];
      if (!isNaN(price) && !isNaN(hands) && hands > 0) {
        out.push({ time: f[1], price: price, hands: hands, side: side });
      }
    }
    return out;
  }

  // ==================== 5项新增专业副图技术指标 ====================
  // 1. W%R(14) 威廉指标
  function calcWR(bars, period) {
    var n = period || 14;
    var res = new Array(bars.length).fill(null);
    for (var i = n - 1; i < bars.length; i++) {
      var hh = -Infinity, ll = Infinity;
      for (var j = i - n + 1; j <= i; j++) {
        if (bars[j].h > hh) hh = bars[j].h;
        if (bars[j].l < ll) ll = bars[j].l;
      }
      res[i] = hh === ll ? -50 : -100 * (hh - bars[i].c) / (hh - ll);
    }
    return res;
  }

  // 2. DMI(14, 6) 趋向指标 (+DI, -DI, ADX)
  function calcDMI(bars, n, m) {
    n = n || 14; m = m || 6;
    var len = bars.length;
    var pdi = new Array(len).fill(null);
    var mdi = new Array(len).fill(null);
    var adx = new Array(len).fill(null);
    if (len < n + 1) return { pdi: pdi, mdi: mdi, adx: adx };

    var trArr = [0], pdmArr = [0], mdmArr = [0];
    for (var i = 1; i < len; i++) {
      var h = bars[i].h, l = bars[i].l, pc = bars[i - 1].c;
      var tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      var hd = h - bars[i - 1].h;
      var ld = bars[i - 1].l - l;
      trArr.push(tr);
      pdmArr.push((hd > 0 && hd > ld) ? hd : 0);
      mdmArr.push((ld > 0 && ld > hd) ? ld : 0);
    }

    var dxArr = new Array(len).fill(null);
    for (var k = n; k < len; k++) {
      var trSum = 0, pdmSum = 0, mdmSum = 0;
      for (var j = k - n + 1; j <= k; j++) {
        trSum += trArr[j]; pdmSum += pdmArr[j]; mdmSum += mdmArr[j];
      }
      if (trSum > 0) {
        pdi[k] = (pdmSum / trSum) * 100;
        mdi[k] = (mdmSum / trSum) * 100;
        var denom = pdi[k] + mdi[k];
        dxArr[k] = denom > 0 ? (Math.abs(pdi[k] - mdi[k]) / denom) * 100 : 0;
      }
    }
    for (var a = n + m - 1; a < len; a++) {
      var sumDx = 0, cnt = 0;
      for (var b = a - m + 1; b <= a; b++) {
        if (dxArr[b] !== null) { sumDx += dxArr[b]; cnt++; }
      }
      if (cnt > 0) adx[a] = sumDx / cnt;
    }
    return { pdi: pdi, mdi: mdi, adx: adx };
  }

  // 3. OBV + MAOBV(30) 能量潮
  function calcOBV(bars, maPeriod) {
    var m = maPeriod || 30;
    var len = bars.length;
    var obv = new Array(len).fill(0);
    var maobv = new Array(len).fill(null);
    for (var i = 0; i < len; i++) {
      var v = Number(bars[i].v || 0);
      if (i === 0) obv[0] = v;
      else if (bars[i].c > bars[i - 1].c) obv[i] = obv[i - 1] + v;
      else if (bars[i].c < bars[i - 1].c) obv[i] = obv[i - 1] - v;
      else obv[i] = obv[i - 1];
      if (i >= m - 1) {
        var s = 0;
        for (var j = i - m + 1; j <= i; j++) s += obv[j];
        maobv[i] = s / m;
      }
    }
    return { obv: obv, maobv: maobv };
  }

  // 4. CCI(14) 顺势指标
  function calcCCI(bars, period) {
    var n = period || 14;
    var len = bars.length;
    var cci = new Array(len).fill(null);
    var tp = bars.map(function (b) { return (b.h + b.l + b.c) / 3; });
    for (var i = n - 1; i < len; i++) {
      var sum = 0;
      for (var j = i - n + 1; j <= i; j++) sum += tp[j];
      var ma = sum / n;
      var mdSum = 0;
      for (var k = i - n + 1; k <= i; k++) mdSum += Math.abs(tp[k] - ma);
      var md = mdSum / n;
      cci[i] = md === 0 ? 0 : (tp[i] - ma) / (0.015 * md);
    }
    return cci;
  }

  // 5. ROC(12, 6) 变动率指标
  function calcROC(bars, n, m) {
    n = n || 12; m = m || 6;
    var len = bars.length;
    var roc = new Array(len).fill(null);
    var maroc = new Array(len).fill(null);
    for (var i = n; i < len; i++) {
      var prev = bars[i - n].c;
      roc[i] = prev > 0 ? ((bars[i].c - prev) / prev) * 100 : 0;
    }
    for (var k = n + m - 1; k < len; k++) {
      var sum = 0, cnt = 0;
      for (var j = k - m + 1; j <= k; j++) {
        if (roc[j] !== null) { sum += roc[j]; cnt++; }
      }
      if (cnt > 0) maroc[k] = sum / cnt;
    }
    return { roc: roc, maroc: maroc };
  }

  // 日K聚合为周K / 月K（离线及回退兜底）
  function aggregateBars(dailyBars, period) {
    if (!Array.isArray(dailyBars) || !dailyBars.length) return [];
    if (period === 'day') return dailyBars.slice();
    var groups = {};
    var order = [];
    for (var i = 0; i < dailyBars.length; i++) {
      var b = dailyBars[i];
      var key = b.d.slice(0, 7); // month
      if (period === 'week') {
        var dt = new Date(b.d + 'T00:00:00');
        var day = dt.getDay() || 7;
        dt.setDate(dt.getDate() - day + 1);
        key = dt.toISOString().slice(0, 10);
      }
      if (!groups[key]) {
        groups[key] = { d: b.d, o: b.o, h: b.h, l: b.l, c: b.c, v: Number(b.v || 0) };
        order.push(key);
      } else {
        var g = groups[key];
        g.d = b.d;
        if (b.h > g.h) g.h = b.h;
        if (b.l < g.l) g.l = b.l;
        g.c = b.c;
        g.v += Number(b.v || 0);
      }
    }
    return order.map(function (k) { return groups[k]; });
  }

  // 实时拉取逐笔明细（供四档大单分析）
  function fetchRealDeals(code, callback) {
    var isHttp = typeof location !== 'undefined' && /^https?:/.test(location.protocol);
    if (!isHttp || typeof fetch !== 'function') {
      callback(classifyOrderFlow([]));
      return;
    }
    fetch('/api/deals?code=' + encodeURIComponent(code) + '&_t=' + Date.now())
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (data) {
        if (data && Array.isArray(data.ticks) && data.ticks.length) {
          callback(classifyOrderFlow(data.ticks));
        } else {
          callback(classifyOrderFlow([]));
        }
      })
      .catch(function () { callback(classifyOrderFlow([])); });
  }

  global.MacroAuctionEngine = {
    VERSION: '4.1.0',
    classifyOrderFlow: classifyOrderFlow,
    parseTencentDeals: parseTencentDeals,
    calcWR: calcWR,
    calcDMI: calcDMI,
    calcOBV: calcOBV,
    calcCCI: calcCCI,
    calcROC: calcROC,
    aggregateBars: aggregateBars,
    fetchRealDeals: fetchRealDeals
  };
})(typeof window !== 'undefined' ? window : globalThis);
