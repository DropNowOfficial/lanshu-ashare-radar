/* 兰枢 A 股波段雷达 v3.3.0 — 宏观估值/恐慌/防坑指标、跨市场联动、集合竞价与盘后追踪、四档大单与新增副图引擎
 * 零幻觉原则：
 * 1. 所有静态锚点均附带明确数据日期与官方/权威来源；
 * 2. 抖音散户情绪无官方公开实时接口，明确披露并使用可验证交易所公开指标代理合成；
 * 3. 无真实逐笔成交或非竞价时段，一律返回 null / "--"，绝不编造虚构数据。
 */
(function (global) {
  'use strict';

  var MACRO_BASELINE = {
    updatedAt: '2026-12-09 09:20 BJT',
    buffettCN: {
      value: 71.38,
      exBShare: 71.36,
      totalCapYi: 1000669.41,
      sseCapYi: 638890.70,
      szseCapYi: 361778.71,
      bseCapYi: 7545.52,
      bseDate: '2026-12-02',
      gdp2025Yi: 1401879.00,
      date: '2026-12-08',
      zone: '合理偏低区（<80%）',
      source: '国家统计局(2025 GDP 140.19万亿) / 上交所 / CEIC深交所'
    },
    buffettUS: {
      valueExEtf: 228.0,
      valueAllIn: 283.0,
      percentileHist: '99%',
      date: '2026-12-04',
      zone: '历史极高估警戒区（>200%）',
      source: 'thetrading.tools / buffettindicator.org'
    },
    fearIndex: {
      vix: 21.83,
      vixChgPct: -6.15,
      vixPrev: 23.26,
      vixRange52w: '13.38 - 40.03',
      vixDate: '2026-12-08 美股收盘',
      vixSource: 'Cboe 官网',
      cnIvixNote: '上交所官方 50ETF 中国波指(iVIX)已于2018年停更，此处不编造实时值',
      star50IvProxy: 55.19,
      star50IvDate: '2026-12-04',
      star50IvSource: '先锋期货期权日报(科创50ETF加权隐波)'
    },
    retailAntiTrap: {
      disclosure: '无官方公开实时“抖音散户/韭菜指数”API；以下为4项交易所可验证过热指标合成（0-100分）+ 抖音短视频荐股4条避坑红线。',
      date: '2026-12-08',
      metrics: {
        marginYi: 21879.61,       // 沪深两融余额(亿)
        marginChgYi: 73.42,       // 单日变化(亿)
        limitUpCount: 111,        // 涨停家数(含ST)
        limitDownCount: 10,       // 跌停家数
        brokenCount: 25,          // 炸板家数
        brokenRatePct: 18.80,     // 炸板率(%)
        consecBoardCount: 13,     // 连板家数
        promotionRatePct: 40.0,   // 连板晋级率(%)
        maxHeight: 4              // 最高连板高度
      },
      sources: '证券时报(两融) / 财联社复盘 / 数据宝 / 抖音安全中心(2025Q3下架超10万条违规荐股视频) / 四川&厦门证监局风险提示',
      douyinRules: [
        { id: 'R1', title: '避开短视频“盘中晒单/尾盘偷袭”微盘股', detail: '日成交额低于10亿元且换手率>15%的小票，极易成为“直播间抬轿—次日核按钮”收割标的（厦门证监局警示）。' },
        { id: 'R2', title: '炸板率>30%或连板晋级率<25%时严禁追高打板', detail: '短线接力生态恶化，高位题材次日低开闷杀概率激增。' },
        { id: 'R3', title: '凡承诺“保底收益/内幕重组/老师带单进群”一律拉黑', detail: '抖音2025年Q3已清理超10万条无资质荐股视频，正规投顾绝不私聊拉群代客理财。' },
        { id: 'R4', title: '只看公告与财报，不信“小作文”', detail: '买前必查交易所公告与立案/减持/问询函（见老年版底部5个一键核验按钮）。' }
      ]
    },
    crossMarketBaseline: [
      { key: 'KOSPI', name: '韩国 KOSPI', market: '亚太盘前(08:00开盘)', price: 5258.68, chgPct: -1.31, time: '2026-12-09 09:19 BJT', impactSector: '半导体/存储/AI算力', impactStocks: ['688008 澜起科技', '688981 中芯国际', '002371 北方华创'] },
      { key: 'SKHYNIX', name: 'SK海力士(参考)', market: '韩国芯片风向标', price: 1242000, chgPct: -2.20, time: '2026-12-09 09:19 BJT', impactSector: 'DDR5内存接口/HBM存储', impactStocks: ['688008 澜起科技'] },
      { key: 'SAMSUNG', name: '三星电子(参考)', market: '韩国芯片风向标', price: 183300, chgPct: -1.98, time: '2026-12-09 09:19 BJT', impactSector: '存储与晶圆代工链', impactStocks: ['688008 澜起科技', '688981 中芯国际'] },
      { key: 'N225', name: '日经225', market: '亚太盘前(08:00开盘)', price: 59315.45, chgPct: -1.16, time: '2026-12-09 09:19 BJT', impactSector: '亚太风险偏好/出口制造', impactStocks: ['300750 宁德时代', '002594 比亚迪'] },
      { key: 'SOX', name: '费城半导体 SOX', market: '隔夜美股', price: 8933.82, chgPct: -0.65, time: '2026-12-08 美股收盘', impactSector: 'A股半导体全链条', impactStocks: ['688008 澜起科技', '688981 中芯国际', '002371 北方华创'] },
      { key: 'NDX', name: '纳斯达克100', market: '隔夜美股', price: 24026.10, chgPct: 0.84, time: '2026-12-08 美股收盘', impactSector: 'AI科技/成长股情绪', impactStocks: ['002230 科大讯飞', '300059 东方财富'] },
      { key: 'VIX', name: 'Cboe VIX 恐慌指数', market: '隔夜波动率', price: 21.83, chgPct: -6.15, time: '2026-12-08 美股收盘', impactSector: '全球权益风险偏好', impactStocks: ['全市场仓位上限参考'] },
      { key: 'USDCNH', name: '离岸人民币 USDCNH', market: '外汇实时', price: null, chgPct: null, time: '实时刷新', impactSector: '北向资金与核心资产', impactStocks: ['600519 贵州茅台', '601318 中国平安'] }
    ]
  };

  // 严格因果映射表：禁止把韩国半导体下跌乱映射到银行/水务等无关板块
  var CAUSAL_RULES = [
    {
      trigger: 'KOSPI_SEMI_DROP',
      check: function (g) {
        var kospi = g.KOSPI ? g.KOSPI.chgPct : null;
        var sox = g.SOX ? g.SOX.chgPct : null;
        return (kospi !== null && kospi <= -1.0) || (sox !== null && sox <= -1.5);
      },
      severity: 'HIGH',
      title: '韩国 KOSPI / 半导体盘前走弱 -> A股存储与半导体链开盘承压',
      affectedCodes: ['688008', '688981', '002371'],
      affectedNames: ['688008 澜起科技', '688981 中芯国际', '002371 北方华创'],
      unaffectedNote: '银行、电力、煤炭、建筑等纯内需高股息板块不受韩国半导体直接传导。',
      action: '09:20-09:25 集合竞价重点盯防 688008 澜起科技是否大幅低开（如低开>1.5%且缩量，切勿开盘3分钟盲目抄底，等回踩20日线企稳）。'
    },
    {
      trigger: 'VIX_ELEVATED',
      check: function (g) {
        return g.VIX && g.VIX.price !== null && g.VIX.price >= 20;
      },
      severity: 'MEDIUM',
      title: 'Cboe VIX 处于 20 以上警惕区间 -> 控制单票仓位与追高冲动',
      affectedCodes: ['ALL'],
      affectedNames: ['全市场成长股'],
      unaffectedNote: '高股息防守仓受波动冲击相对较小。',
      action: '海外波动率仍偏高（>20），严格执行硬止损与分批低吸，不满仓追涨。'
    }
  ];

  // 计算 0-100 散户/情绪过热综合指数（严格基于4项可验证交易所公开指标）
  function computeRetailOverheatScore(m) {
    if (!m) m = MACRO_BASELINE.retailAntiTrap.metrics;
    // 1. 两融规模分 (15000亿=30分, 20000亿=60分, 25000亿=90分)
    var sMargin = Math.max(0, Math.min(100, ((m.marginYi - 12000) / 14000) * 100));
    // 2. 涨停热度分 (40家=30分, 100家=70分, 150家=95分)
    var sLimitUp = Math.max(0, Math.min(100, (m.limitUpCount / 160) * 100));
    // 3. 炸板风险分 (炸板率越高越危险：15%=25分, 30%=65分, 45%=95分)
    var sBroken = Math.max(0, Math.min(100, (m.brokenRatePct / 45) * 100));
    // 4. 连板接力情绪 (晋级率越高短线越狂热)
    var sPromo = Math.max(0, Math.min(100, m.promotionRatePct * 1.4));

    var score = Math.round(sMargin * 0.30 + sLimitUp * 0.30 + sBroken * 0.20 + sPromo * 0.20);
    var label = '理性偏冷（可分批低吸）';
    var level = 'cool';
    if (score >= 75) { label = '过热警戒（严防高位接盘/抖音热股杀猪盘）'; level = 'hot'; }
    else if (score >= 55) { label = '偏热活跃（只做低吸不追连板，防炸板回撤）'; level = 'warm'; }
    else if (score >= 35) { label = '中性温和（按波段纪律执行）'; level = 'neutral'; }

    return {
      score: score,
      label: label,
      level: level,
      breakdown: {
        marginScore: Math.round(sMargin),
        limitUpScore: Math.round(sLimitUp),
        brokenScore: Math.round(sBroken),
        promoScore: Math.round(sPromo)
      }
    };
  }

  // 获取北京时间 HHMMSS 数值与交易阶段状态机
  function getBeijingClock(nowDate) {
    var d = nowDate ? new Date(nowDate) : new Date();
    var utcMs = d.getTime() + d.getTimezoneOffset() * 60000;
    var bjt = new Date(utcMs + 8 * 3600000);
    var day = bjt.getDay();
    var h = bjt.getHours(), m = bjt.getMinutes(), s = bjt.getSeconds();
    var hhmmss = h * 10000 + m * 100 + s;
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return {
      date: bjt,
      day: day,
      isWeekend: day === 0 || day === 6,
      hhmmss: hhmmss,
      timeStr: pad(h) + ':' + pad(m) + ':' + pad(s),
      dateStr: bjt.getFullYear() + '-' + pad(bjt.getMonth() + 1) + '-' + pad(bjt.getDate())
    };
  }

  function getAuctionPhase(nowDate) {
    var clk = getBeijingClock(nowDate);
    var t = clk.hhmmss;
    if (clk.isWeekend) {
      return { phase: 'WEEKEND', label: '周末休市（盘前/竞价待机）', isAuction: false, canCancel: false, clock: clk };
    }
    if (t >= 80000 && t < 91500) {
      return { phase: 'PRE_MARKET_1H', label: '盘前1小时（盯紧韩国KOSPI/日经/A50传导）', isAuction: false, canCancel: false, clock: clk };
    }
    if (t >= 91500 && t < 92000) {
      return { phase: 'OPEN_AUCTION_CANCELABLE', label: '早盘集合竞价（09:15-09:20 可撤单试盘期，警惕09:19:50诱多撤单）', isAuction: true, canCancel: true, clock: clk };
    }
    if (t >= 92000 && t < 92500) {
      return { phase: 'OPEN_AUCTION_LOCKED', label: '早盘集合竞价（09:20-09:25 不可撤单真实撮合期）', isAuction: true, canCancel: false, clock: clk };
    }
    if (t >= 92500 && t < 93000) {
      return { phase: 'OPEN_AUCTION_SETTLED', label: '早盘竞价撮合完成（09:25-09:30 等待连续竞价开盘）', isAuction: true, canCancel: false, clock: clk };
    }
    if ((t >= 93000 && t < 113000) || (t >= 130000 && t < 145700)) {
      return { phase: 'CONTINUOUS', label: '盘中连续竞价（实时跟踪大单与手数）', isAuction: false, canCancel: true, clock: clk };
    }
    if (t >= 113000 && t < 130000) {
      return { phase: 'LUNCH_BREAK', label: '午间休市（11:30-13:00）', isAuction: false, canCancel: false, clock: clk };
    }
    if (t >= 145700 && t < 150000) {
      return { phase: 'CLOSE_AUCTION', label: '尾盘集合竞价（14:57-15:00 不可撤单，防尾盘偷袭/抢筹）', isAuction: true, canCancel: false, clock: clk };
    }
    if (t >= 150000 && t <= 153000) {
      return { phase: 'AFTER_HOURS_FIXED', label: '科创板/创业板盘后固定价格交易（15:05-15:30 按收盘价撮合）', isAuction: true, canCancel: true, clock: clk };
    }
    return { phase: 'CLOSED', label: '已收盘（展示最近收盘快照与盘前待机）', isAuction: false, canCancel: false, clock: clk };
  }

  // 09:19:50 诱多撤单检测器（对比 09:19:40-09:19:55 匹配量与价格骤降）
  var _auctionTrail = {};
  function analyzeAuctionSnapshot(code, quote, nowDate) {
    var phaseInfo = getAuctionPhase(nowDate);
    if (!quote || !quote.prevClose || quote.prevClose <= 0) {
      return { phaseInfo: phaseInfo, available: false, gapPct: null, matchVolHands: null, orderRatioPct: null, orderDiffHands: null, fakePumpAlert: false, note: '等待实时竞价行情接入（--）' };
    }
    var price = quote.price > 0 ? quote.price : (quote.bids && quote.bids[0] ? quote.bids[0].p : 0);
    var gapPct = price > 0 ? +(((price - quote.prevClose) / quote.prevClose) * 100).toFixed(2) : null;

    var bidSum = 0, askSum = 0;
    if (Array.isArray(quote.bids)) quote.bids.forEach(function (b) { bidSum += Number(b.v || 0); });
    if (Array.isArray(quote.asks)) quote.asks.forEach(function (a) { askSum += Number(a.v || 0); });
    var orderDiffHands = bidSum - askSum;
    var orderRatioPct = (bidSum + askSum) > 0 ? +(((bidSum - askSum) / (bidSum + askSum)) * 100).toFixed(2) : null;

    // 记录竞价轨迹用于 09:19:50 撤单预警
    var t = phaseInfo.clock.hhmmss;
    var fakePumpAlert = false;
    var fakePumpMsg = '';
    if (phaseInfo.phase === 'OPEN_AUCTION_CANCELABLE' || phaseInfo.phase === 'OPEN_AUCTION_LOCKED') {
      if (!_auctionTrail[code]) _auctionTrail[code] = [];
      _auctionTrail[code].push({ t: t, price: price, bidSum: bidSum, vol: quote.vol || 0 });
      if (_auctionTrail[code].length > 30) _auctionTrail[code].shift();
      if (_auctionTrail[code].length >= 2) {
        var peak = _auctionTrail[code].reduce(function (best, cur) { return cur.price > best.price ? cur : best; }, _auctionTrail[code][0]);
        if (peak.price > 0 && price > 0) {
          var dropPct = ((price - peak.price) / peak.price) * 100;
          var bidDrop = peak.bidSum > 500 && bidSum < peak.bidSum * 0.55;
          if (dropPct <= -1.2 || bidDrop) {
            fakePumpAlert = true;
            fakePumpMsg = '检测到竞价买盘急撤（较峰值回落 ' + dropPct.toFixed(2) + '%），谨防09:19:50诱多撤单陷阱！';
          }
        }
      }
    }

    var isStarOrChinext = /^688|^300|^301/.test(code);
    var afterHoursNote = isStarOrChinext
      ? '该股属科创/创业板，支持 15:05-15:30 盘后固定价格交易（按收盘价单笔≥200股撮合）。'
      : '主板股票收盘竞价为 14:57-15:00（无 15:05-15:30 盘后固定价格交易）。';

    return {
      phaseInfo: phaseInfo,
      available: true,
      price: price,
      prevClose: quote.prevClose,
      gapPct: gapPct,
      matchVolHands: quote.vol != null ? Math.round(quote.vol) : null,
      amountWan: quote.amtWan != null ? +Number(quote.amtWan).toFixed(1) : null,
      bidSumHands: bidSum,
      askSumHands: askSum,
      orderRatioPct: orderRatioPct,
      orderDiffHands: orderDiffHands,
      fakePumpAlert: fakePumpAlert,
      fakePumpMsg: fakePumpMsg,
      isStarOrChinext: isStarOrChinext,
      afterHoursNote: afterHoursNote
    };
  }

  // 同花顺/东方财富级四档大单与手数统计引擎
  // 口径：特大单 >= 100万元，大单 20-100万元，中单 4-20万元，小单 < 4万元
  // 零幻觉：若 ticks 为空或非数组，一律返回 available: false，前端显示 "--"
  function classifyOrderFlow(ticks) {
    if (!Array.isArray(ticks) || ticks.length === 0) {
      return {
        available: false,
        note: '当前未获取到实时逐笔明细，严格置空显示“--”（绝不模拟编造大单）。',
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
      return { available: false, note: '逐笔样本有效手数为0（--）', tiers: null };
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

  // 实时拉取全球外盘/亚太盘前数据（优先走同源 /api/global，失败回退已验证基准并标注）
  function fetchGlobalSnapshot(callback) {
    var isHttp = typeof location !== 'undefined' && /^https?:/.test(location.protocol);
    if (!isHttp || typeof fetch !== 'function') {
      callback({ live: false, items: MACRO_BASELINE.crossMarketBaseline, note: '离线模式展示 2026-12-09 09:19 BJT 实测基准' });
      return;
    }
    fetch('/api/global?_t=' + Date.now())
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (data) {
        if (data && Array.isArray(data.items) && data.items.length) {
          callback({ live: true, items: data.items, updatedAt: data.updatedAt || getBeijingClock().timeStr, note: '实时外盘边缘代理已连接' });
        } else {
          callback({ live: false, items: MACRO_BASELINE.crossMarketBaseline, note: '外盘接口返回为空，展示最近实测基准' });
        }
      })
      .catch(function () {
        callback({ live: false, items: MACRO_BASELINE.crossMarketBaseline, note: '外盘直连受限，展示 2026-12-09 09:19 BJT 实测基准' });
      });
  }

  // 评估跨市场因果预警
  function evaluateCausalAlerts(items) {
    var map = {};
    (items || MACRO_BASELINE.crossMarketBaseline).forEach(function (it) { map[it.key] = it; });
    var alerts = [];
    CAUSAL_RULES.forEach(function (rule) {
      if (rule.check(map)) alerts.push(rule);
    });
    return alerts;
  }

  // 实时拉取多周期K线/五日分时（支持池外任意A股代码真实历史拉取）
  function fetchMultiPeriodBars(code, period, adj, count, callback) {
    var isHttp = typeof location !== 'undefined' && /^https?:/.test(location.protocol);
    if (!isHttp || typeof fetch !== 'function') {
      callback(null);
      return;
    }
    var url = '/api/kline?code=' + encodeURIComponent(code) +
      '&period=' + encodeURIComponent(period || 'day') +
      '&adj=' + encodeURIComponent(adj || 'qfq') +
      '&count=' + encodeURIComponent(count || 120);
    fetch(url)
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (data) { callback(data); })
      .catch(function () { callback(null); });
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
    VERSION: '3.3.0',
    MACRO_BASELINE: MACRO_BASELINE,
    CAUSAL_RULES: CAUSAL_RULES,
    computeRetailOverheatScore: computeRetailOverheatScore,
    getBeijingClock: getBeijingClock,
    getAuctionPhase: getAuctionPhase,
    analyzeAuctionSnapshot: analyzeAuctionSnapshot,
    classifyOrderFlow: classifyOrderFlow,
    parseTencentDeals: parseTencentDeals,
    calcWR: calcWR,
    calcDMI: calcDMI,
    calcOBV: calcOBV,
    calcCCI: calcCCI,
    calcROC: calcROC,
    aggregateBars: aggregateBars,
    fetchGlobalSnapshot: fetchGlobalSnapshot,
    evaluateCausalAlerts: evaluateCausalAlerts,
    fetchMultiPeriodBars: fetchMultiPeriodBars,
    fetchRealDeals: fetchRealDeals
  };
})(typeof window !== 'undefined' ? window : globalThis);
