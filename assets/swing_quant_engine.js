/* 澜枢 A 股波段雷达 v3.4.0 — 收束波段通道引擎、整手仓位点位提醒、板块题材共振、中美官方透明情绪与开源量化因子/历史相似匹配实验室
 * 零幻觉与防过拟合原则：
 * 1. 波段体系唯一主轴：20日趋势箱体 (Donchian20/MA20) + ATR14 波动包络，消除追突破与买回踩左右互搏；
 * 2. 情绪指标100%公开原始数值、权重、归一化公式与官方出处 URL（含美股 CNN F&G / AAII / Cboe PCR & NAAIM）；
 * 3. 开源量化因子严格基于单标真实前复权日线 OHLCV 时序计算，历史相似匹配严守 11 日禁运期、T+1 锁仓、0.30% 双边摩擦与三道防过拟合门控。
 */
(function (global) {
  'use strict';

  function round2(v) { return Math.round(Number(v) * 100) / 100; }
  function round4(v) { return Math.round(Number(v) * 10000) / 10000; }
  function clip(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function median(arr) {
    if (!arr || !arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
  }

  function quantile(arr, q) {
    if (!arr || !arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var pos = (s.length - 1) * clip(q, 0, 1);
    var lo = Math.floor(pos), hi = Math.min(s.length - 1, lo + 1);
    var frac = pos - lo;
    return s[lo] + (s[hi] - s[lo]) * frac;
  }

  // 标准正态分布 CDF 与逆函数 (Abramowitz & Stegun / Beasley-Springer-Moro) — 供缩减夏普比率 DSR 使用
  function normCdf(x) {
    if (!Number.isFinite(x)) return 0.5;
    if (x > 8) return 1;
    if (x < -8) return 0;
    var sign = x < 0 ? -1 : 1;
    var z = Math.abs(x) / Math.SQRT2;
    var t = 1 / (1 + 0.3275911 * z);
    var erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
    return 0.5 * (1 + sign * erf);
  }

  function normInv(p) {
    var q = clip(p, 1e-9, 1 - 1e-9);
    var a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    var b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    var c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    var d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    var pLow = 0.02425, pHigh = 1 - pLow, r, x;
    if (q < pLow) {
      r = Math.sqrt(-2 * Math.log(q));
      x = (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
    } else if (q <= pHigh) {
      r = q - 0.5;
      var r2 = r * r;
      x = (((((a[0] * r2 + a[1]) * r2 + a[2]) * r2 + a[3]) * r2 + a[4]) * r2 + a[5]) * r / (((((b[0] * r2 + b[1]) * r2 + b[2]) * r2 + b[3]) * r2 + b[4]) * r2 + 1);
    } else {
      r = Math.sqrt(-2 * Math.log(1 - q));
      x = -(((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
    }
    return x;
  }

  // 停牌前置清洗：剔除 V <= 0 的空心K线
  function cleanTradableBars(bars) {
    if (!Array.isArray(bars)) return [];
    return bars.filter(function (b) {
      return b && Number(b.c) > 0 && Number(b.h) > 0 && Number(b.l) > 0 && Number(b.v) > 0;
    });
  }

  // Wilder RSI14 (标准指数平滑)
  function calcWilderRsiSeries(bars, period) {
    var n = period || 14;
    var len = bars.length;
    var out = new Array(len).fill(null);
    if (len <= n) return out;
    var up = 0, dn = 0;
    for (var i = 1; i <= n; i++) {
      var diff = bars[i].c - bars[i - 1].c;
      if (diff > 0) up += diff; else dn -= diff;
    }
    up /= n; dn /= n;
    out[n] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    for (var k = n + 1; k < len; k++) {
      var d = bars[k].c - bars[k - 1].c;
      up = (up * (n - 1) + (d > 0 ? d : 0)) / n;
      dn = (dn * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[k] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    }
    return out;
  }

  function calcAtr14At(bars, idx) {
    if (!bars || idx < 1) return 0;
    var start = Math.max(1, idx - 13);
    var sum = 0, cnt = 0;
    for (var i = start; i <= idx; i++) {
      var h = bars[i].h, l = bars[i].l, pc = bars[i - 1].c;
      sum += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      cnt++;
    }
    return cnt > 0 ? sum / cnt : (bars[idx].h - bars[idx].l);
  }



  // ==================== 二、GitHub 开源低共线性 8 因子引擎 ====================
  var GITHUB_FACTOR_DEFS = [
    {
      id: 'RSV20',
      name: 'RSV20 · 20日箱体价格分位',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: '(C_t - min(L,20)) / (max(H,20) - min(L,20))',
      direction: '负向均值回归（低位吸筹 / 高位止盈）',
      buyZoneText: '0.10 ~ 0.35（箱体下沿支撑区）',
      trimZoneText: '0.78 ~ 1.00（箱体上沿压力区）'
    },
    {
      id: 'RESI20',
      name: 'RESI20 · 20日OLS去斜率归一化残差',
      repo: 'microsoft/qlib (rolling.pyx)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/data/_libs/rolling.pyx',
      formula: '(C_t - (mean(C,20) + 9.5 * slope_OLS20)) / C_t',
      direction: '负向均值回归（剥离趋势斜率后的真实回踩深度）',
      buyZoneText: '-4.8% ~ -1.0%（趋势线下方健康洗盘）',
      trimZoneText: '> +5.0%（短期脱离趋势线过热）'
    },
    {
      id: 'IMXD20',
      name: 'IMXD20 · 20日高低极值时序差',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: '(argmax(H,20) - argmin(L,20)) / 20',
      direction: '正向右侧结构（区分上升回踩与下跌中继）',
      buyZoneText: '+0.15 ~ +0.85（前低在先、前高在后回踩）',
      trimZoneText: '< -0.20（高点在先、重心下移禁抄底）'
    },
    {
      id: 'ER20',
      name: 'ER20 · 考夫曼路径效率系数',
      repo: 'bukosabino/ta (KAMAIndicator)',
      repoUrl: 'https://github.com/bukosabino/ta',
      formula: '|C_t - C_{t-20}| / sum(|C_i - C_{i-1}|, 20)',
      direction: '政体信噪比门控（拦截泥沙俱下单边急跌）',
      buyZoneText: '0.05 ~ 0.48（箱体往复或稳健趋势）',
      trimZoneText: '> 0.50 且净跌（单边杀跌强制熔断抄底）'
    },
    {
      id: 'CORD20',
      name: 'CORD20 · 20日量价变动对数相关度',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: 'corr(C_t/C_{t-1}, ln(V_t/V_{t-1} + 1), 20)',
      direction: '正向筹码锁定（涨放量、跌缩量）',
      buyZoneText: '>= +0.08（回踩缩量洗盘健康）',
      trimZoneText: '< -0.15（下跌放量派发一票否决）'
    },
    {
      id: 'WVMA20',
      name: 'WVMA20 · 20日量价冲击变异系数',
      repo: 'microsoft/qlib (Alpha158)',
      repoUrl: 'https://github.com/microsoft/qlib/blob/main/qlib/contrib/data/loader.py',
      formula: 'std(|ret_1d| * V, 20) / mean(|ret_1d| * V, 20)',
      direction: '负向低波企稳（过滤游资天量对倒巨震）',
      buyZoneText: '0.40 ~ 1.30（换手温和可控）',
      trimZoneText: '> 1.60（异常天量巨震规避）'
    },
    {
      id: 'CMF20',
      name: 'CMF20 · 20日佳庆日内资金承接流',
      repo: 'bukosabino/ta (ChaikinMoneyFlow)',
      repoUrl: 'https://github.com/bukosabino/ta',
      formula: 'sum(((2C - H - L)/(H - L)) * V, 20) / sum(V, 20)',
      direction: '正向暗盘承接（下影线与阳线资金净沉淀）',
      buyZoneText: '>= +0.03（底部有实质买盘承接）',
      trimZoneText: '< -0.15（连续冲高回落派发）'
    },
    {
      id: 'ALPHA54',
      name: 'Alpha#54 · 探底承接防追高反转因子',
      repo: 'WorldQuant Alpha101 (yli188)',
      repoUrl: 'https://github.com/yli188/WorldQuant_alpha101_code',
      formula: '((C - L) / (H - L + 1e-4)) * (O / C)^5',
      direction: '正向短期止跌触发（奖探底回升、惩罚日内暴涨追高）',
      buyZoneText: '>= 0.50（探底收高且非日内暴拉大阳）',
      trimZoneText: '< 0.22（光脚阴线杀跌未企稳）'
    }
  ];

  // 在任意下标 idx (>=20) 计算 8 大开源因子 + 5 维 K-NN 状态特征
  function computeFactorsAt(rawBars, idx, precomputedRsi14) {
    var bars = rawBars;
    if (!bars || idx < 20 || idx >= bars.length) return null;
    var cur = bars[idx];
    if (!cur || cur.c <= 0) return null;

    var hh = -Infinity, ll = Infinity;
    var kMax = 1, kMin = 1;
    var sumC = 0, sumV = 0, sumV5 = 0;
    var cmfNum = 0;
    var pathSum = 0;

    for (var k = 1; k <= 20; k++) {
      var b = bars[idx - 20 + k];
      var bPrev = bars[idx - 20 + k - 1];
      if (b.h > hh) { hh = b.h; kMax = k; }
      if (b.l < ll) { ll = b.l; kMin = k; }
      sumC += b.c;
      var v = Math.max(1, Number(b.v || 0));
      sumV += v;
      if (k > 15) sumV5 += v;
      pathSum += Math.abs(b.c - bPrev.c);
      var mult = b.h > b.l ? ((2 * b.c - b.h - b.l) / (b.h - b.l)) : 0;
      cmfNum += mult * v;
    }

    var meanC = sumC / 20;
    var vma20 = sumV / 20;
    var vma5 = sumV5 / 5;
    var rsv20 = hh > ll ? (cur.c - ll) / (hh - ll) : 0.5;

    // RESI20: OLS x_k = 1..20, Sxx = 665
    var sxy = 0;
    for (var j = 1; j <= 20; j++) {
      sxy += (j - 10.5) * (bars[idx - 20 + j].c - meanC);
    }
    var beta20 = sxy / 665;
    var cHat = meanC + 9.5 * beta20;
    var resi20 = (cur.c - cHat) / cur.c;

    var imxd20 = (kMax - kMin) / 20;
    var netMove20 = cur.c - bars[idx - 20].c;
    var er20 = Math.abs(netMove20) / (pathSum + 1e-12);

    // CORD20 & WVMA20
    var uArr = new Array(20), vArr = new Array(20), xArr = new Array(20);
    var sumU = 0, sumLv = 0, sumX = 0;
    for (var m = 0; m < 20; m++) {
      var bi = bars[idx - 19 + m];
      var bp = bars[idx - 20 + m];
      var u = bp.c > 0 ? bi.c / bp.c : 1;
      var lv = Math.log(Math.max(1, bi.v) / Math.max(1, bp.v) + 1);
      var xImp = Math.abs(u - 1) * Math.max(1, bi.v);
      uArr[m] = u; vArr[m] = lv; xArr[m] = xImp;
      sumU += u; sumLv += lv; sumX += xImp;
    }
    var muU = sumU / 20, muLv = sumLv / 20, muX = sumX / 20;
    var covUV = 0, varU = 0, varLv = 0, varX = 0;
    for (var q = 0; q < 20; q++) {
      var du = uArr[q] - muU, dv = vArr[q] - muLv, dx = xArr[q] - muX;
      covUV += du * dv;
      varU += du * du;
      varLv += dv * dv;
      varX += dx * dx;
    }
    var cord20 = (varU > 0 && varLv > 0) ? covUV / (Math.sqrt(varU * varLv) + 1e-12) : 0;
    var wvma20 = muX > 0 ? Math.sqrt(varX / 19) / (muX + 1e-12) : 0;
    var cmf20 = sumV > 0 ? cmfNum / sumV : 0;

    var alpha54 = cur.h > cur.l
      ? ((cur.c - cur.l) / (cur.h - cur.l + 1e-4)) * Math.pow(cur.o / cur.c, 5)
      : 0;

    var rsi14 = precomputedRsi14 ? precomputedRsi14[idx] : null;
    if (rsi14 === null || rsi14 === undefined) {
      var rsArr = calcWilderRsiSeries(bars.slice(0, idx + 1), 14);
      rsi14 = rsArr[rsArr.length - 1];
    }
    var ret3d = idx >= 3 && bars[idx - 3].c > 0 ? (cur.c / bars[idx - 3].c - 1) : 0;
    var bias20 = meanC > 0 ? (cur.c - meanC) / meanC : 0;
    var logVolRatio = Math.log((vma5 + 1e-9) / (vma20 + 1e-9));
    var volRatioDay = vma20 > 0 ? Math.max(1, cur.v) / vma20 : 1;

    return {
      date: cur.d,
      close: cur.c,
      hh20: hh,
      ll20: ll,
      ma20: round2(meanC),
      slope20: round4(beta20),
      RSV20: round4(clip(rsv20, 0, 1)),
      RESI20: round4(resi20),
      IMXD20: round4(imxd20),
      ER20: round4(er20),
      erSignedDir: netMove20 >= 0 ? 1 : -1,
      CORD20: round4(clip(cord20, -1, 1)),
      WVMA20: round4(wvma20),
      CMF20: round4(clip(cmf20, -1, 1)),
      ALPHA54: round4(clip(alpha54, 0, 2.5)),
      RSI14: rsi14 !== null ? round2(rsi14) : 50,
      RET3D: round4(ret3d),
      BIAS20: round4(bias20),
      LOG_VOL5_20: round4(logVolRatio),
      VOL_RATIO_DAY: round2(volRatioDay)
    };
  }

  function computeStockFactors(rawBars, livePrice) {
    var bars = cleanTradableBars(rawBars);
    if (bars.length < 21) return null;
    if (Number.isFinite(livePrice) && livePrice > 0) {
      bars = bars.slice();
      var last = Object.assign({}, bars[bars.length - 1]);
      last.c = +livePrice;
      if (livePrice > last.h) last.h = +livePrice;
      if (livePrice < last.l) last.l = +livePrice;
      bars[bars.length - 1] = last;
    }
    var rsiSeries = calcWilderRsiSeries(bars, 14);
    return computeFactorsAt(bars, bars.length - 1, rsiSeries);
  }

  // ==================== 三、收束波段通道决策引擎 & 100股整手加减仓点位计算器 ====================
  function roundLot(shares, boardMin) {
    var minLot = boardMin || 100;
    var n = Math.floor(Math.max(0, shares) / 100) * 100;
    if (n > 0 && n < minLot) return minLot;
    return n;
  }

  // 交易计划的「节奏档」。
  // TACTICAL = v4.0 的短线箱体口径（0.98×MA20 止损、20 日箱体上沿减仓），区间窄、动作多，只适合试仓。
  // SWING    = 波段口径：止损距离取 2.2 倍 ATR（夹在 MA20 的 5.5%~9% 之间），第一减仓位取 max(+8%, 1.5R)，
  //            止损与减仓位之间是「持有等待区」，区间内的日内波动不产生任何操作。
  // 区间宽度由波动率决定，仓位大小由止损距离反推（riskPerTradeYuan ÷ 每股止损距离），而不是反过来。
  // riskPerTradeYuan / maxPositionYuan：null = 不知道（没有账户档案，退回整手提示）；0 = 知道且为零（不开新仓）
  var PLAN_PROFILE = { mode: 'TACTICAL', riskPerTradeYuan: null, maxPositionYuan: null };
  function setPlanProfile(p) {
    if (!p || typeof p !== 'object') return getPlanProfile();
    if (p.mode === 'SWING' || p.mode === 'TACTICAL' || p.mode === 'FAMILY') PLAN_PROFILE.mode = p.mode;
    ['riskPerTradeYuan', 'maxPositionYuan'].forEach(function (k) {
      if (p[k] === null) PLAN_PROFILE[k] = null;
      else if (p[k] !== undefined && Number.isFinite(Number(p[k])) && Number(p[k]) >= 0) PLAN_PROFILE[k] = Number(p[k]);
    });
    return getPlanProfile();
  }
  /* 卡片上单独展示的「保护价」：有计划就用计划的止损（同一张卡只出现一条线）；
   * K 线不够算计划时退回旧规则：现价下方 6.5% 与 MA20 下方 2% 取高者。 */
  function getPlanProfile() {
    return { mode: PLAN_PROFILE.mode, riskPerTradeYuan: PLAN_PROFILE.riskPerTradeYuan, maxPositionYuan: PLAN_PROFILE.maxPositionYuan };
  }

  /* 这一轮持仓里已经做过几次获利减仓：从最近一笔买入（或成本校准）往后数，成交价高于成本的卖出。
   * 亏着卖的不算；再买入就算新一轮，从 0 重新数。没有成交明细的持仓按 0 处理。 */
  function countProfitTrims(holding, costYuan) {
    var lots = holding && Array.isArray(holding.lots) ? holding.lots : [];
    if (!(costYuan > 0)) return 0;
    var n = 0;
    for (var i = lots.length - 1; i >= 0; i--) {
      var t = String((lots[i] && lots[i].type) || '').toUpperCase();
      if (t === 'BUY' || t === 'ANCHOR') break;
      if (t === 'SELL' && Number(lots[i].priceCents) / 100 > costYuan) n++;
    }
    return n;
  }
  function computeUnifiedSwingPlan(stock, rawBars, holding, advisoryItem, opts) {
    // 价位的最小单位：场内基金 0.001，其余 0.01（由内核按品种传入）
    var round2 = opts && opts.priceDecimals === 3 ? function (v) { return Math.round(Number(v) * 1000) / 1000; } : function (v) { return Math.round(Number(v) * 100) / 100; };
    var planMode = opts && (opts.mode === 'SWING' || opts.mode === 'TACTICAL' || opts.mode === 'FAMILY') ? opts.mode : PLAN_PROFILE.mode;
    if (planMode === 'FAMILY') return computeFamilyPlan(stock, rawBars, holding, advisoryItem, opts);
    var isSwing = planMode === 'SWING';
    var bars = cleanTradableBars(rawBars);
    var px = Number(stock && (stock.px || stock.close || stock.close_1207)) || (bars.length ? bars[bars.length - 1].c : 0);
    var ret1 = Number(stock && (stock.ret1 !== undefined ? stock.ret1 : stock.ret1_1207_pct)) || 0;
    var code = String((stock && stock.code) || '');
    var name = String((stock && stock.name) || code);
    var isStarBoard = /^688/.test(code);
    var minBuyLot = isStarBoard ? 200 : 100;

    // closedBarsOnly：价位只由传入的（已收盘）日线决定——不把现价揉进最后一根 K 线，也不采用行情对象上带的均线字段。
    // 决策内核固定用这个口径，所以盘中现价怎么跳，止损和买卖区都不会动；现价只用来判断「现在处在哪个区」。
    var frozen = !!(opts && opts.closedBarsOnly);
    if (frozen && !(px > 0)) px = bars.length ? bars[bars.length - 1].c : 0;
    var smaClose = function (k) {
      if (bars.length < k) return 0;
      var s = 0;
      for (var i = bars.length - k; i < bars.length; i++) s += Number(bars[i].c);
      return s / k;
    };
    if (!frozen && bars.length >= 2) {
      bars = bars.slice();
      var tail = Object.assign({}, bars[bars.length - 1]);
      if (px > 0) {
        tail.c = px;
        if (px > tail.h) tail.h = px;
        if (px < tail.l) tail.l = px;
      }
      bars[bars.length - 1] = tail;
    }

    var win20 = bars.length >= 20 ? bars.slice(-20) : bars;
    var ma5 = frozen ? (smaClose(5) || px) : stock && stock.simMa5 ? Number(stock.simMa5) : (bars.length ? bars[bars.length - 1].ma5 || px : px);
    var ma20 = frozen ? (smaClose(20) || px) : stock && stock.simMa20 ? Number(stock.simMa20) : (bars.length ? bars[bars.length - 1].ma20 || px : px);
    var ma50 = frozen ? (smaClose(50) || ma20) : stock && stock.ma50 ? Number(stock.ma50) : (bars.length ? bars[bars.length - 1].ma50 || ma20 : ma20);
    var ma50Slope5 = frozen ? (function () { if (bars.length < 55) return 0; var a = 0, b = 0; for (var i = bars.length - 50; i < bars.length; i++) a += Number(bars[i].c); for (var j = bars.length - 55; j < bars.length - 5; j++) b += Number(bars[j].c); return (a - b) / 50; })() : Number(stock && stock.ma50_slope5 || 0);
    var atr = bars.length >= 15 ? calcAtr14At(bars, bars.length - 1) : Math.max(0.02 * px, 0.05);

    var highs20 = win20.map(function (b) { return b.h; });
    var lows20 = win20.map(function (b) { return b.l; });
    var rawH20 = highs20.length ? Math.max.apply(null, highs20) : px * 1.05;
    var rawL20 = lows20.length ? Math.min.apply(null, lows20) : px * 0.95;

    // 采用 85% 分位有效箱体上沿 + ATR 包络，防止 15 天前单根脉冲长针把止盈位顶到够不着的虚高位置
    var q85High = highs20.length >= 5 ? quantile(highs20, 0.85) : rawH20;
    var recent10High = win20.length >= 10 ? Math.max.apply(null, win20.slice(-10).map(function (b) { return b.h; })) : rawH20;
    var effBoxHigh = round2(Math.max(ma20 + 0.95 * atr, Math.min(rawH20, Math.max(q85High, Math.min(recent10High, ma20 + 1.85 * atr)))));
    var hardStop = round2(0.98 * ma20);
    var effBoxLow = round2(Math.max(rawL20, Math.min(hardStop, ma20 - 0.85 * atr)));

    // 低吸击球区与上沿减仓区
    var buyLow = round2(Math.max(hardStop, ma20 - 0.45 * atr));
    var buyHigh = round2(Math.max(buyLow + 0.02, ma20 + 0.30 * atr));
    var bodyHigh20 = win20.length ? Math.max.apply(null, win20.map(function (b) { return Math.max(b.o, b.c); })) : effBoxHigh;
    var q72High = highs20.length >= 5 ? quantile(highs20, 0.72) : bodyHigh20;
    var t1TrimLow = round2(Math.max(buyHigh + 0.15 * atr, Math.min(q72High, bodyHigh20 - 0.25 * atr)));
    var t1TrimHigh = round2(Math.max(t1TrimLow + 0.05, bodyHigh20));
    var trimLow = round2(Math.max(t1TrimLow, effBoxHigh - 0.38 * atr));
    var trimHigh = round2(Math.max(trimLow + 0.03, effBoxHigh + 0.12 * atr));

    // 持仓信息提前取：波段档的减仓位以成本为锚
    var holdShares0 = holding ? Math.max(0, Math.round(Number(holding.shares || holding.totalShares || 0))) : 0;
    var holdCost0 = holding && Number(holding.cost) > 0 ? Number(holding.cost) : 0;
    var riskR = 0;
    var stopBasis = 'box';
    var entryRef = ma20;
    var trimStage = 0;
    if (isSwing) {
      riskR = clip(2.2 * atr, 0.055 * ma20, 0.09 * ma20);
      stopBasis = 2.2 * atr < 0.055 * ma20 ? 'floor' : 2.2 * atr > 0.09 * ma20 ? 'cap' : 'atr';
      hardStop = round2(ma20 - riskR);
      // 持仓：止损不低于成本下方 7%（账户硬止损上限），两者取高
      if (holdShares0 > 0 && holdCost0 > 0 && round2(holdCost0 * 0.93) > hardStop) {
        hardStop = round2(holdCost0 * 0.93);
        stopBasis = 'cost';
      }
      effBoxLow = round2(Math.min(rawL20, hardStop));
      buyLow = round2(Math.max(hardStop + 0.25 * riskR, ma20 - 0.8 * atr));
      buyHigh = round2(Math.max(buyLow + 0.02, ma20 + 0.5 * atr));
      entryRef = holdShares0 > 0 && holdCost0 > 0 ? holdCost0 : ma20;
      // 减仓阶梯：每档 = max(8%, 1.5R)。已经获利减过 k 次，下一档就是第 k+1 档，不会停在原地反复提示
      trimStage = holdShares0 > 0 ? countProfitTrims(holding, holdCost0) : 0;
      var trimStep = Math.max(0.08 * entryRef, 1.5 * riskR);
      // 减过仓以后，剩下的部分止损抬到成本价
      if (trimStage >= 1 && round2(holdCost0) > hardStop) {
        hardStop = round2(holdCost0);
        stopBasis = 'breakeven';
        effBoxLow = round2(Math.min(rawL20, hardStop));
      }
      t1TrimLow = round2(entryRef + (trimStage + 1) * trimStep);
      t1TrimHigh = round2(t1TrimLow + 0.5 * riskR);
      trimLow = round2(Math.max(t1TrimHigh + 0.01, entryRef + (trimStage + 2) * trimStep));
      trimHigh = round2(trimLow + 0.5 * riskR);
      effBoxHigh = round2(Math.max(effBoxHigh, t1TrimLow));
    }
    if (holdShares0 > 0 && holding && Number(holding.hardStop) > 0 && isFinite(Number(holding.hardStop))) {
      hardStop = round2(Number(holding.hardStop));
      stopBasis = 'holding';
      effBoxLow = round2(Math.min(rawL20, hardStop));
    }

    var chanSpan = Math.max(0.01, trimHigh - hardStop);
    var chanPos = clip((px - hardStop) / chanSpan, -0.25, 1.35);

    var curBar = bars.length ? bars[bars.length - 1] : { o: px, h: px, l: px, c: px };
    var prevBar = bars.length >= 2 ? bars[bars.length - 2] : curBar;
    var prev2Bar = bars.length >= 3 ? bars[bars.length - 3] : prevBar;
    var prevRet = prev2Bar.c > 0 ? ((prevBar.c / prev2Bar.c) - 1) * 100 : 0;
    var barClosePos = curBar.h > curBar.l ? (curBar.c - curBar.l) / (curBar.h - curBar.l) : 0.5;
    var bias20Pct = ma20 > 0 ? ((px / ma20) - 1) * 100 : 0;

    // 监管 / 高危陷阱否决
    var isSt = Boolean(stock && (stock.isStStock || /ST/i.test(name)));
    var isInv = Boolean(stock && stock.isActiveInvestigation);
    var isFreeze = Boolean(stock && stock.unlock_freeze);
    var advDanger = Boolean(advisoryItem && advisoryItem.level === 'danger');
    var advWarn = Boolean(advisoryItem && advisoryItem.level === 'warn');
    var highBiasTrap = bias20Pct >= 20;
    // 波段档：已经持有的票涨得离 MA20 很远，是「该不该减」的问题，不按「禁入」处理
    if (isSwing && holdShares0 > 0) highBiasTrap = false;

    // 检测“昨日冲高、今日全天单边回落退守区间下沿”
    // 波段档不把「昨天冲高、今天回落」这种单日形态当成操作信号：它落在持有等待区里
    var isPostSpikeRollover = !isSwing && !isSt && !isInv && !isFreeze &&
      (prevRet >= 2.8 || prevBar.h >= ma20 * 1.03) &&
      ret1 <= -2.5 &&
      barClosePos <= 0.38 &&
      px >= hardStop;

    // 反抽减仓位（针对冲高单边回落态：取昨日高点与今日收盘的 50%~80% 压力带）
    var reboundTrimLow = round2(px + 0.48 * Math.max(0.08, prevBar.h - px));
    var reboundTrimHigh = round2(Math.max(reboundTrimLow + 0.04, prevBar.h - 0.03));

    // —— 买入区的确认项（波段档）——
    // 页面写的是「缩量企稳收阳」「大盘站稳 MA20 才开仓」，这里把每个词落成一条可复算的条件；
    // 少一条就是「回踩观察」，不亮买入。全部只看已收盘的日线：
    //   趋势：要有满 50 根日线才算得出 MA50；不够就是「趋势未核验」，不拿 MA20 顶替。
    //   缩量：最近一根收盘日线的成交量不高于它之前 20 根的平均量。
    //   收阳：收盘高于开盘，且不低于前一日收盘。
    //   企稳：现价没有跌破这根确认日线的最低价。
    //   大盘：传入了指数日线时，指数收盘不在它自己的 MA20 下方；缺失、日期错位或不足 20 根只观察。
    var trendKnown = !frozen || bars.length >= 50;
    var dipCheck = null;
    if (isSwing) {
      var nB = bars.length;
      var cfm = nB ? bars[nB - 1] : null;
      var cfmPrev = nB >= 2 ? bars[nB - 2] : null;
      var volAvg20 = null;
      if (nB >= 21) {
        var vs = 0;
        for (var vi = nB - 21; vi < nB - 1; vi++) vs += Number(bars[vi].v) || 0;
        volAvg20 = vs / 20;
      }
      var volShrink = volAvg20 !== null && volAvg20 > 0 ? Number(cfm.v) <= volAvg20 : null;
      var bullish = cfm && cfmPrev ? Number(cfm.c) > Number(cfm.o) && Number(cfm.c) >= Number(cfmPrev.c) : null;
      var holdLow = cfm ? px >= Number(cfm.l) : null;
      var market = 'UNKNOWN', marketDate = '', marketClose = null, marketMa20 = null;
      var mAll = opts && Array.isArray(opts.marketBars) ? opts.marketBars : null;
      if (mAll && cfm && cfm.d) {
        var mUse = [];
        for (var mi = 0; mi < mAll.length; mi++) {
          var mb = mAll[mi];
          if (mb && mb.d && mb.d <= cfm.d && Number(mb.c) > 0) mUse.push(mb);
        }
        if (mUse.length >= 20 && mUse[mUse.length - 1].d === cfm.d &&
            mUse.slice(-20).every(function (b, i, a) { return isFinite(Number(b.c)) && (!i || a[i-1].d < b.d); })) {
          var ms = 0;
          for (var mj = mUse.length - 20; mj < mUse.length; mj++) ms += Number(mUse[mj].c);
          marketMa20 = ms / 20;
          marketClose = Number(mUse[mUse.length - 1].c);
          marketDate = mUse[mUse.length - 1].d;
          market = marketClose >= marketMa20 ? 'OK' : 'HEADWIND';
        }
      }
      var missing = [];
      if (!trendKnown) missing.push('趋势未核验（日线不足 50 根）');
      if (market === 'HEADWIND') missing.push('大盘逆风');
      if (market === 'UNKNOWN') missing.push('大盘未核验');
      if (volShrink !== true) missing.push(volShrink === null ? '量能未核验' : '没有缩量');
      if (bullish !== true) missing.push(bullish === null ? 'K 线未核验' : '没有收阳');
      else if (holdLow === false) missing.push('跌破确认阳线低点');
      dipCheck = {
        confirmDate: cfm && cfm.d ? cfm.d : '',
        trendKnown: trendKnown,
        volShrink: volShrink,
        bullish: bullish,
        holdLow: holdLow,
        market: market,
        marketDate: marketDate,
        marketClose: marketClose === null ? null : Math.round(marketClose * 100) / 100,
        marketMa20: marketMa20 === null ? null : Math.round(marketMa20 * 100) / 100,
        inZone: false,
        confirmed: missing.length === 0,
        missing: missing,
        missingText: missing.join('、')
      };
    }

    var swingLot = String(code).indexOf('688') === 0 ? 200 : 100;
    var oneLotTrail = false;
    var state = 'CHANNEL_HOLD';
    var stateLabel = '通道中轨持仓 · 待上沿减仓';
    var badgeTone = 'ok';

    if (isSt || isInv || isFreeze || advDanger || highBiasTrap) {
      state = 'VETO_TRAP';
      stateLabel = isSt ? '已戴帽ST · 禁入' : isInv ? '立案调查中 · 禁入' : isFreeze ? '解禁/退市冻结' : highBiasTrap ? '高乖离/监管风险 · 严禁追高' : '退潮派发区 · 回避';
      badgeTone = 'danger';
    } else if (px < hardStop) {
      state = 'STOP_BREACH';
      stateLabel = '跌破箱体防守线 · 硬止损区';
      badgeTone = 'danger';
    } else if (ma20 < 0.975 * ma50 && px < ma20) {
      state = 'MID_DOWNTREND';
      stateLabel = '中期空头通道 · 观望不抄底';
      badgeTone = 'danger';
    } else if (isPostSpikeRollover) {
      state = 'ROLLOVER_DEFENSE';
      stateLabel = '冲高单边回落 · 退守下沿警戒';
      badgeTone = 'warn';
    } else if (isSwing && holdShares0 > 0 && holdShares0 < 2 * swingLot && px >= t1TrimLow) {
      // 只有一手：拆不了，不给卖出信号
      state = 'CHANNEL_HOLD';
      stateLabel = '只有一手 · 不拆，沿 MA10 跟踪';
      badgeTone = 'ok';
      oneLotTrail = true;
    } else if (isSwing ? (px >= t1TrimLow || (trimStage === 0 && bias20Pct >= 15)) : (px >= trimLow || bias20Pct >= 8.5)) {
      state = 'UPPER_TRIM';
      stateLabel = isSwing ? (holdShares0 > 0 ? '到达第 ' + (trimStage + 1) + ' 档减仓位 · 减一半' : '高出 MA20 较多 · 不追') : '触及波段上沿压力 · 分批减仓锁利';
      badgeTone = 'warn';
    } else if (px >= (isSwing ? buyLow : hardStop) && px <= buyHigh && (trendKnown ? (ma20 >= 0.985 * ma50 || (ma20 >= 0.975 * ma50 && ma50Slope5 >= 0)) : isSwing)) {
      if (dipCheck) dipCheck.inZone = true;
      if (advWarn) {
        state = 'CHANNEL_HOLD_WARN';
        stateLabel = '回踩支撑但基本面承压 · 降级观察';
        badgeTone = 'warn';
      } else if (dipCheck && !dipCheck.confirmed) {
        state = 'DIP_WATCH';
        stateLabel = '回踩观察 · ' + dipCheck.missingText;
        badgeTone = 'warn';
      } else {
        state = 'DIP_BUY';
        stateLabel = isSwing ? '回踩 MA20 买入区 · 可分两笔建仓' : '箱体下沿支撑区 · 低吸/补仓窗口';
        badgeTone = 'buy';
      }
    }
    if (isSwing && state === 'CHANNEL_HOLD' && !oneLotTrail) {
      stateLabel = px < buyLow ? '回撤观察区 · 持有等待，收盘破位才动' : '区间内持有 · 等待，不操作';
    }

    // 计算 100 股整手仓位动作建议
    var totalShares = holding ? Math.max(0, Math.round(Number(holding.shares || holding.totalShares || 0))) : 0;
    var availShares = holding ? Math.max(0, Math.round(Number(holding.availableShares !== undefined ? holding.availableShares : totalShares))) : 0;
    var costYuan = holding && Number(holding.cost) > 0 ? Number(holding.cost) : null;

    var actionHeadline = '';
    var addRuleText = '';
    var trimRuleText = '';
    var stopRuleText = '';
    var trimLots = 0, trimRatioPct = 0, addLots = 0;

    if (totalShares > 0) {
      // 持仓专属整手精算
      if (state === 'ROLLOVER_DEFENSE') {
        trimLots = availShares >= 300 ? roundLot(availShares * 0.35, 100) : availShares;
        trimRatioPct = totalShares > 0 ? Math.round((trimLots / totalShares) * 100) : 0;
        var halfStopLots = availShares >= 200 ? roundLot(availShares * 0.5, 100) : availShares;
        actionHeadline = '昨日冲高(' + prevBar.h.toFixed(2) + ')后今日单边回落(' + ret1.toFixed(2) + '%)至下沿支撑 ' + px.toFixed(2) + ' 元：当前先稳守观察，切勿盲目摊平补仓！';
        trimRuleText = '弱反抽减仓点：次日若反抽至 ' + reboundTrimLow.toFixed(2) + '~' + reboundTrimHigh.toFixed(2) + ' 元滞涨无量，建议先减仓 ' + trimLots + ' 股（约 ' + Math.round(trimRatioPct / 10) + ' 成）降险。';
        addRuleText = '企稳回补条件：仅在守住 ' + hardStop.toFixed(2) + ' 元且缩量收阳重新站回 5日线(' + ma5.toFixed(2) + ' 元)后，才可接回波段筹码；未收阳前严禁补仓。';
        stopRuleText = '破位硬止损线：盘中有效跌破今日低点 ' + curBar.l.toFixed(2) + ' 元或收盘破 ' + hardStop.toFixed(2) + ' 元(0.98×MA20)，先砍半仓 ' + halfStopLots + ' 股；跌破 ' + round2(hardStop * 0.982).toFixed(2) + ' 元全清剩余股数。';
      } else {
        // 标准上升/箱体持仓
        trimLots = availShares >= 300 ? roundLot(availShares * 0.34, 100) : availShares;
        trimRatioPct = totalShares > 0 ? Math.round((trimLots / totalShares) * 100) : 0;
        addLots = Math.max(minBuyLot, (px * 100 < 5000 ? 300 : minBuyLot)); // 单价较低时提示300股防5元底佣
        var min5Warn = (px * trimLots < 20000) ? '（注：单笔不足2万元若不免五将收¥5底佣，但波段锁利纪律优先）' : '';

        if (state === 'UPPER_TRIM') {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元已进入波段上沿压力区 [' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ']：立即分批止盈 ' + trimLots + ' 股（约 ' + Math.max(1, Math.round(trimRatioPct / 10)) + ' 成）！';
        } else if (state === 'DIP_BUY') {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元回踩箱体下沿低吸带 [' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ']：老仓拿稳，轻仓者可尾盘确认收阳加仓 ' + addLots + ' 股。';
        } else if (state === 'STOP_BREACH') {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元已跌破波段防守线 ' + hardStop.toFixed(2) + ' 元：无条件卖出可卖老仓 ' + availShares + ' 股避险！';
        } else {
          actionHeadline = '现价 ' + px.toFixed(2) + ' 元运行于波段中轨安全区' + (costYuan ? '（含费成本 ' + costYuan.toFixed(2) + ' 元）' : '') + '：安心持股待涨，盯紧第一减仓带 ' + t1TrimLow.toFixed(2) + '~' + t1TrimHigh.toFixed(2) + ' 元。';
        }
        var secondTierNote = (trimLow > t1TrimHigh + 0.15 && totalShares - trimLots >= 200)
          ? '；若继续放量上攻至大箱体上沿 ' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ' 元再减 ' + trimLots + ' 股，留底仓沿 MA5(' + ma5.toFixed(2) + ') 跟踪'
          : '，剩余 ' + Math.max(0, totalShares - trimLots) + ' 股沿 MA5(' + ma5.toFixed(2) + ') 移动止盈';
        trimRuleText = '分批止盈减仓点：第一压力带 ' + t1TrimLow.toFixed(2) + '~' + t1TrimHigh.toFixed(2) + ' 元冲高滞涨时，先减仓 ' + trimLots + ' 股（约 ' + Math.max(1, Math.round(trimRatioPct / 10)) + ' 成）锁利降本' + secondTierNote + min5Warn + '。';
        addRuleText = '回踩低吸/加仓点：回调至 ' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元（MA20 支撑区）缩量企稳收阳时，可加仓 ' + addLots + ' 股（整手）。';
        stopRuleText = '破位硬止损线：收盘有效跌破 ' + hardStop.toFixed(2) + ' 元（0.98×MA20），清空全部 ' + availShares + ' 股可卖仓位。';
      }
    } else {
      // 未持仓观察标的
      var stdOpenLots = Math.max(minBuyLot, px < 30 ? 300 : minBuyLot);
      if (state === 'VETO_TRAP') {
        actionHeadline = stateLabel + '：不符合箱体低吸波段原则，保持 0 仓位旁观。';
        addRuleText = '低吸观察线：当前不设买点（需先解除监管风险或等高乖离回落至 MA20 附近企稳）。';
      } else if (state === 'DIP_BUY') {
        actionHeadline = '落入 20 日箱体下沿低吸带 [' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ']：可分批试仓 ' + stdOpenLots + ' 股（单票仓位 ≤15%）。';
        addRuleText = '建仓/加仓区间：' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元缩量企稳介入 ' + stdOpenLots + ' 股；不追高于 ' + round2(buyHigh * 1.015).toFixed(2) + ' 元的盘中急拉。';
      } else if (state === 'UPPER_TRIM') {
        actionHeadline = '已处波段箱体上沿 [' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ']：盈亏比不佳，严禁追高开新仓，等回踩再买。';
        addRuleText = '耐心等回踩买点：回落至 ' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元再考虑低吸 ' + stdOpenLots + ' 股。';
      } else {
        actionHeadline = '处于波段通道中途或观察区：不追半山腰，耐心等待回踩 ' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元支撑带。';
        addRuleText = '计划低吸区间：' + buyLow.toFixed(2) + '~' + buyHigh.toFixed(2) + ' 元（约 MA20 ' + ma20.toFixed(2) + ' 元附近）企稳建仓 ' + stdOpenLots + ' 股。';
      }
      trimRuleText = '波段目标止盈区：建仓后涨至箱体上沿 ' + trimLow.toFixed(2) + '~' + trimHigh.toFixed(2) + ' 元分批减仓 3~5 成锁利。';
      stopRuleText = '波段硬止损线：入场后跌破 ' + hardStop.toFixed(2) + ' 元（0.98×MA20）无条件止损离场。';
    }

    var sizingBasis = 'lot';
    if (isSwing) {
      var f2 = function (v) { return Number(v).toFixed(2); };
      var entryMid = (buyLow + buyHigh) / 2;
      var perShareRisk = Math.max(0.01, entryMid - hardStop);
      // 仓位：风险额度 ÷ 每股止损距离，再受单票上限约束；没有账户档案时退回整手提示
      var zeroWhy = '当前风险额度不够买一手，先不动';
      if (PLAN_PROFILE.riskPerTradeYuan !== null) {
        var byRisk = PLAN_PROFILE.riskPerTradeYuan / perShareRisk;
        var room = PLAN_PROFILE.maxPositionYuan !== null ? Math.max(0, PLAN_PROFILE.maxPositionYuan - totalShares * px) / entryMid : byRisk;
        addLots = Math.max(0, Math.floor(Math.min(byRisk, room) / minBuyLot) * minBuyLot);
        sizingBasis = 'risk';
        if (!(PLAN_PROFILE.riskPerTradeYuan > 0)) zeroWhy = '账户风险预算已用完，不开新仓';
        else if (room < minBuyLot && byRisk >= minBuyLot) zeroWhy = '这只已到单票上限，不再加';
      } else {
        addLots = Math.max(minBuyLot, (px * 100 < 5000 ? 300 : minBuyLot));
      }
      var belowMa = (Math.abs(hardStop / ma20 - 1) * 100).toFixed(1) + '%';
      var stopWhy = stopBasis === 'breakeven' ? '已减过仓，剩下的止损抬到成本价'
        : stopBasis === 'cost' ? '成本下方 7%，账户硬止损上限'
        : stopBasis === 'floor' ? 'MA20 下方 5.5%，波动很小时的最小止损距离'
        : stopBasis === 'cap' ? 'MA20 下方 9%，止损距离上限'
        : 'MA20 下方 ' + belowMa + '，约 2.2 倍日均波幅';
      var sizeTxt = addLots > 0 ? addLots + ' 股' + (sizingBasis === 'risk' ? '（按单笔风险额度 ÷ 每股止损距离 ' + f2(perShareRisk) + ' 元算出）' : '') : '0 股（' + zeroWhy + '）';
      var isVeto = state === 'VETO_TRAP';
      if (isVeto) { addLots = 0; sizeTxt = '0 股'; }
      if (totalShares > 0) {
        var canSplit = totalShares >= 2 * swingLot;
        trimLots = !canSplit ? 0 : (availShares >= 2 * swingLot ? roundLot(availShares * 0.5, swingLot) : availShares);
        trimRatioPct = totalShares > 0 ? Math.round((trimLots / totalShares) * 100) : 0;
        var ma10v = bars.length >= 10 ? bars.slice(-10).reduce(function (a, b) { return a + Number(b.c); }, 0) / 10 : 0;
        var ma10Txt = ma10v > 0 ? ' MA10（现 ' + f2(ma10v) + ' 元）' : ' MA10 ';
        var doneTxt = trimStage > 0 ? '已减过 ' + trimStage + ' 次。' : '';
        if (isVeto) {
          actionHeadline = stateLabel + '：不加仓。持有的 ' + totalShares + ' 股收盘跌破 ' + f2(hardStop) + ' 元卖出。';
        } else if (oneLotTrail) {
          actionHeadline = '现价 ' + f2(px) + ' 元已过减仓位 ' + f2(t1TrimLow) + ' 元，但只有一手，拆不了：继续持有，收盘跌破' + ma10Txt + '或止损线 ' + f2(hardStop) + ' 元再卖。';
        } else if (state === 'MID_DOWNTREND') {
          actionHeadline = '现价 ' + f2(px) + ' 元，MA20 已落到 MA50 下方（中期下行通道）：不加仓，持有的部分收盘跌破 ' + f2(hardStop) + ' 元就卖出。';
        } else if (state === 'STOP_BREACH') {
          actionHeadline = '现价 ' + f2(px) + ' 元在波段止损线 ' + f2(hardStop) + ' 元下方：收盘仍在线下就卖出可卖的 ' + availShares + ' 股；盘中刺破后收回不算。';
        } else if (state === 'UPPER_TRIM') {
          actionHeadline = trimLots > 0
            ? '现价 ' + f2(px) + ' 元' + (px >= t1TrimLow ? '到了第 ' + (trimStage + 1) + ' 档减仓位 ' + f2(t1TrimLow) + '~' + f2(t1TrimHigh) + ' 元' : '比 MA20 高出 ' + bias20Pct.toFixed(0) + '%，涨得偏急') + '：卖出 ' + trimLots + ' 股（约一半），剩下的把止损抬到成本价，沿' + ma10Txt + '跟踪。'
            : '现价 ' + f2(px) + ' 元到了减仓位 ' + f2(t1TrimLow) + ' 元，但今天买的还在 T+1 锁定、没有可卖的：明天再看，仍在这个价位以上再减一半。';
        } else if (state === 'DIP_WATCH') {
          actionHeadline = '现价 ' + f2(px) + ' 元，回踩还没确认（' + dipCheck.missingText + '）：老仓持有，先不加仓。';
        } else if (state === 'DIP_BUY') {
          actionHeadline = '现价 ' + f2(px) + ' 元在 MA20 买入区 ' + f2(buyLow) + '~' + f2(buyHigh) + ' 元，' + dipCheck.confirmDate.slice(5) + ' 已收出缩量阳线：老仓持有；要加仓一次最多 ' + sizeTxt + '。';
        } else {
          actionHeadline = '现价 ' + f2(px) + ' 元在持有等待区（' + f2(hardStop) + ' ~ ' + f2(t1TrimLow) + ' 元）' + (costYuan ? '，成本 ' + f2(costYuan) + ' 元' : '') + '：持有不动。区间内的涨跌是正常波动，不构成加仓、减仓或止损的理由。';
        }
        trimRuleText = !canSplit
          ? '减仓：只有一手，不拆。涨过 ' + f2(t1TrimLow) + ' 元后继续持有，收盘跌破' + ma10Txt + '再卖。'
          : '减仓：' + doneTxt + '涨到 ' + f2(t1TrimLow) + '~' + f2(t1TrimHigh) + ' 元（成本 +' + ((t1TrimLow / entryRef - 1) * 100).toFixed(0) + '%）卖 ' + (trimLots > 0 ? trimLots + ' 股，约一半' : '一半（今天没有可卖的，T+1 解锁后执行）') + '；再往上到 ' + f2(trimLow) + ' 元再减剩下的一半。' + (trimStage > 0 ? '剩下的收盘跌破' + ma10Txt + '就全部卖出。' : '减过仓以后，剩下的收盘跌破' + ma10Txt + '就全部卖出。');
        addRuleText = state !== 'DIP_BUY'
          ? '加仓：当前不加仓（' + stateLabel + '）。'
          : '加仓：只在 ' + f2(buyLow) + '~' + f2(buyHigh) + ' 元（MA20 一带）且收盘是缩量阳线、大盘不在 20 日均线下方时加，一次最多 ' + sizeTxt + '；价格在买入区下方时不补仓。';
        stopRuleText = '止损：收盘价跌破 ' + f2(hardStop) + ' 元（' + stopWhy + '）卖出全部 ' + availShares + ' 股可卖仓位；只看收盘，盘中刺破不动。';
      } else {
        if (isVeto) {
          actionHeadline = stateLabel + '：不建仓。';
        } else if (state === 'DIP_WATCH') {
          actionHeadline = '现价 ' + f2(px) + ' 元，回踩还没确认（' + dipCheck.missingText + '）：先不买，等收盘出现缩量阳线' + (dipCheck.market === 'HEADWIND' ? '、大盘站回 20 日均线' : '') + '再看。';
        } else if (state === 'DIP_BUY') {
          actionHeadline = '现价 ' + f2(px) + ' 元在 MA20 买入区 ' + f2(buyLow) + '~' + f2(buyHigh) + ' 元，' + dipCheck.confirmDate.slice(5) + ' 已收出缩量阳线：可分两笔建仓，合计不超过 ' + sizeTxt + '。';
        } else if (state === 'MID_DOWNTREND') {
          actionHeadline = '中期趋势向下，暂停建仓。';
        } else if (state === 'UPPER_TRIM') {
          actionHeadline = '现价 ' + f2(px) + ' 元已高出 MA20 较多，不追。';
        } else if (state === 'STOP_BREACH') {
          actionHeadline = '现价 ' + f2(px) + ' 元在波段止损线 ' + f2(hardStop) + ' 元下方，不建仓。';
        } else {
          actionHeadline = stateLabel + '，当前不建仓。';
        }
        addRuleText = state !== 'DIP_BUY'
          ? '买入：当前不设买点（' + stateLabel + '）。'
          : '买入：' + f2(buyLow) + '~' + f2(buyHigh) + ' 元（MA20 一带）收盘是缩量阳线、大盘不在 20 日均线下方时分两笔，合计不超过 ' + sizeTxt + '。';
        trimRuleText = '减仓：买入后涨到 ' + f2(t1TrimLow) + '~' + f2(t1TrimHigh) + ' 元卖一半，再往上到 ' + f2(trimLow) + ' 元再减剩下的一半；减过仓的部分收盘跌破 MA10 全部卖出。';
        stopRuleText = '止损：收盘价跌破 ' + f2(hardStop) + ' 元（' + stopWhy + '）离场；只看收盘，盘中刺破不动。';
      }
    }
    if (isSwing && !isVeto && addLots === 0) addRuleText = zeroWhy;
    var cadence = {
      mode: planMode,
      label: isSwing ? '波段' : '短线箱体',
      stopPct: px > 0 ? round2((hardStop / px - 1) * 100) : null,
      t1Pct: px > 0 ? round2((t1TrimLow / px - 1) * 100) : null,
      atrPct: px > 0 ? round2((atr / px) * 100) : null,
      riskPerShare: isSwing ? round2(riskR) : round2(Math.max(0, ma20 - hardStop)),
      waitLow: hardStop,
      waitHigh: t1TrimLow,
      stopBasis: stopBasis,
      sizing: sizingBasis
    };

    return {
      cadence: cadence,
      code: code,
      name: name,
      px: round2(px),
      ret1: round2(ret1),
      ma5: round2(ma5),
      ma20: round2(ma20),
      ma50: round2(ma50),
      atr14: round2(atr),
      hardStop: hardStop,
      effBoxLow: effBoxLow,
      effBoxHigh: effBoxHigh,
      buyLow: buyLow,
      buyHigh: buyHigh,
      t1TrimLow: t1TrimLow,
      t1TrimHigh: t1TrimHigh,
      trimLow: trimLow,
      trimHigh: trimHigh,
      reboundTrimLow: reboundTrimLow,
      reboundTrimHigh: reboundTrimHigh,
      channelPosPct: Math.round(clip(chanPos, 0, 1) * 100),
      state: state,
      stateLabel: stateLabel,
      badgeTone: badgeTone,
      trendKnown: trendKnown,
      dipCheck: dipCheck,
      hasHolding: totalShares > 0,
      totalShares: totalShares,
      availShares: availShares,
      costYuan: costYuan,
      trimLots: trimLots,
      trimStage: trimStage,
      trimRatioPct: trimRatioPct,
      addLots: addLots,
      actionHeadline: actionHeadline,
      addRuleText: addRuleText,
      trimRuleText: trimRuleText,
      stopRuleText: stopRuleText
    };
  }


  // ==================== 五、历史相似 K 线匹配引擎 (Causal Z-Score K-NN) + 三道防过拟合红绿灯 ====================
  function getLimitPct(code, name) {
    if (/ST/i.test(name || '')) return 0.05;
    if (/^(92|8|4)/.test(code)) return 0.30;
    if (/^(688|300|301)/.test(code)) return 0.20;
    return 0.10;
  }

  function calcLimitPrice(prevClose, pct, isUp) {
    var mult = isUp ? (1 + pct) : (1 - pct);
    return Math.round(prevClose * mult * 100) / 100;
  }

  // 构建全池因果历史样本库（严守 t <= len - 12 禁运期，消除未来函数）
  function buildHistoricalSamplePool(dataset) {
    var ds = dataset || {};
    var watchlist = ds.watchlist || [];
    var barsMap = ds.stock_bars || {};
    var samples = [];

    for (var sIdx = 0; sIdx < watchlist.length; sIdx++) {
      var w = watchlist[sIdx];
      if (!w || w.code === '688121') continue;
      var bars = cleanTradableBars(barsMap[w.code]);
      if (bars.length < 35) continue;
      var limPct = getLimitPct(w.code, w.name);
      var rsiArr = calcWilderRsiSeries(bars, 14);

      // 严格 11 个交易日禁运：t + 1 入场，t + 1 + 10 最远退出 <= bars.length - 1
      var maxTau = bars.length - 12;
      for (var t = 20; t <= maxTau; t++) {
        var nextBar = bars[t + 1];
        if (!nextBar || nextBar.v <= 0) continue;
        var limUpNext = calcLimitPrice(bars[t].c, limPct, true);
        // 次日开盘一字涨停买不进，剔除；次日跌停开盘绝不剔除（防幸存者偏差）
        if (nextBar.o >= limUpNext - 1e-4 && nextBar.l >= limUpNext - 1e-4) continue;

        var feat = computeFactorsAt(bars, t, rsiArr);
        if (!feat) continue;

        // 含买入 10bps 滑点与万2.5佣金过户费成交价
        var pIn = Math.min(nextBar.h, nextBar.o * 1.001);
        var costIn = pIn * 1.00025;

        // 计算 T+1 锁仓后 h in [1, 3, 5, 10] 可交割持有期净收益与 MAE
        var horizons = [1, 3, 5, 10];
        var fwd = {};
        for (var hIdx = 0; hIdx < horizons.length; hIdx++) {
          var h = horizons[hIdx];
          var uExit = t + 1 + h;
          // 若卖出日全天一字跌停锁死无法卖出，顺延至首个开板日收盘成交
          while (uExit < bars.length - 1) {
            var bEx = bars[uExit];
            var limDn = calcLimitPrice(bars[uExit - 1].c, limPct, false);
            if (bEx.h === bEx.l && bEx.c <= limDn + 1e-4) uExit++;
            else break;
          }
          var exitBar = bars[Math.min(bars.length - 1, uExit)];
          var pOut = Math.max(exitBar.l, exitBar.c * (1 - 0.001));
          var netOut = pOut * (1 - 0.00075); // 0.05%印花税 + 0.025%佣金过户
          var netRet = (netOut / costIn) - 1;

          var minLow = Infinity;
          for (var u = t + 1; u <= Math.min(bars.length - 1, uExit); u++) {
            if (bars[u].l < minLow) minLow = bars[u].l;
          }
          var mae = (minLow / costIn) - 1;
          fwd[h] = { ret: netRet, mae: Math.min(0, mae) };
        }

        // 自然周桶 (YYYY-WW 近似：按时间戳每7天分桶用于 Kish 有效独立样本去抱团)
        var weekBucket = Math.floor(Date.parse(bars[t].d + 'T00:00:00Z') / (3 * 86400000));

        samples.push({
          code: w.code,
          name: w.name,
          tauIdx: t,
          date: bars[t].d,
          entryDate: nextBar.d,
          entryPx: round2(pIn),
          weekBucket: weekBucket,
          feat: feat,
          vec: [feat.RSV20, feat.RSI14, feat.LOG_VOL5_20, feat.RET3D, feat.BIAS20],
          fwd: fwd
        });
      }
    }
    return samples;
  }

  function summarizeMatches(matches) {
    var N = matches.length;
    var horizons = [1, 3, 5, 10];
    var stats = {};
    horizons.forEach(function (h) {
      if (!N) {
        stats[h] = { n: 0, winRate: null, meanRet: null, medianRet: null, payoff: null, maeP50: null, maeP10: null };
        return;
      }
      var rets = matches.map(function (m) { return m.fwd[h].ret; });
      var maes = matches.map(function (m) { return m.fwd[h].mae; });
      var wins = rets.filter(function (r) { return r > 0; });
      var losses = rets.filter(function (r) { return r <= 0; });
      var meanR = rets.reduce(function (a, b) { return a + b; }, 0) / N;
      var avgWin = wins.length ? wins.reduce(function (a, b) { return a + b; }, 0) / wins.length : 0;
      var avgLoss = losses.length ? Math.abs(losses.reduce(function (a, b) { return a + b; }, 0) / losses.length) : 0;
      var payoff = avgLoss > 1e-6 ? +(avgWin / avgLoss).toFixed(2) : (wins.length ? 9.99 : 0);

      stats[h] = {
        n: N,
        winRate: round2((wins.length / N) * 100),
        meanRet: round2(meanR * 100),
        medianRet: round2(median(rets) * 100),
        payoff: payoff,
        maeP50: round2(quantile(maes, 0.50) * 100),
        maeP10: round2(quantile(maes, 0.10) * 100)
      };
    });
    return stats;
  }

  // 三道硬核防过拟合红绿灯门控 (Kish N_eff + 前60%/后40% OOS 衰减 + Bailey & López de Prado 缩减夏普 DSR)
  function evaluateOverfittingGates(matches, allDatesSorted, activeConditionCount, sessionTrials) {
    var N = matches.length;
    var k = Math.max(1, activeConditionCount || 1);
    var mTrials = Math.max(sessionTrials || 1, Math.pow(3, Math.max(0, k - 1)));

    // 门控 ①：Kish 去同周抱团有效独立样本量
    var weekCounts = {};
    matches.forEach(function (m) { weekCounts[m.weekBucket] = (weekCounts[m.weekBucket] || 0) + 1; });
    var sumSq = 0;
    Object.keys(weekCounts).forEach(function (wk) { sumSq += weekCounts[wk] * weekCounts[wk]; });
    var nEff = sumSq > 0 ? +(N * N / sumSq).toFixed(1) : 0;

    var g1Status = 'green', g1Label = '样本充足';
    if (N < 15 || nEff < 8) {
      g1Status = 'red';
      g1Label = '小样本/同日抱团过拟合警告 (N=' + N + ', 独立行情簇 N_eff=' + nEff + ')';
    } else if (N < 28 || nEff < 14) {
      g1Status = 'yellow';
      g1Label = '样本量中等 (N=' + N + ', 独立行情簇 N_eff=' + nEff + ')';
    } else {
      g1Label = '样本量与独立行情簇充足 (N=' + N + ', 独立行情簇 N_eff=' + nEff + ')';
    }

    // 门控 ②：时序前 60% (IS) vs 后 40% (OOS) 衰减检验 (以 5 日持有期为主标尺)
    var splitDate = allDatesSorted && allDatesSorted.length
      ? allDatesSorted[Math.floor(allDatesSorted.length * 0.60)]
      : '2026-09-25';
    var isSet = matches.filter(function (m) { return m.date <= splitDate; });
    var oosSet = matches.filter(function (m) { return m.date > splitDate; });

    var isRets = isSet.map(function (m) { return m.fwd[5].ret; });
    var oosRets = oosSet.map(function (m) { return m.fwd[5].ret; });
    var isMean = isRets.length ? isRets.reduce(function (a, b) { return a + b; }, 0) / isRets.length : 0;
    var oosMean = oosRets.length ? oosRets.reduce(function (a, b) { return a + b; }, 0) / oosRets.length : 0;
    var isWr = isRets.length ? isRets.filter(function (r) { return r > 0; }).length / isRets.length : 0;
    var oosWr = oosRets.length ? oosRets.filter(function (r) { return r > 0; }).length / oosRets.length : 0;
    var wrDecay = isWr - oosWr;
    var retRetention = isMean > 1e-5 ? oosMean / isMean : (oosMean > 0 ? 1 : 0);

    var g2Status = 'green', g2Label = '';
    if (oosSet.length < 5 || (isMean > 0 && oosMean <= -0.001) || wrDecay > 0.18) {
      g2Status = 'red';
      g2Label = '样本外显著衰减 (IS 5日胜率 ' + (isWr * 100).toFixed(1) + '%/均值' + (isMean * 100).toFixed(2) + '% → OOS 胜率 ' + (oosWr * 100).toFixed(1) + '%/均值' + (oosMean * 100).toFixed(2) + '%)';
    } else if (oosSet.length < 10 || oosMean <= 0 || retRetention < 0.50 || wrDecay > 0.10) {
      g2Status = 'yellow';
      g2Label = '样本外轻中度衰减 (IS 胜率 ' + (isWr * 100).toFixed(1) + '% → OOS 胜率 ' + (oosWr * 100).toFixed(1) + '%，OOS均值 ' + (oosMean * 100).toFixed(2) + '%)';
    } else {
      g2Label = '跨周期样本外稳健 (IS 胜率 ' + (isWr * 100).toFixed(1) + '% → OOS 胜率 ' + (oosWr * 100).toFixed(1) + '%，OOS均值 +' + (oosMean * 100).toFixed(2) + '%)';
    }

    // 门控 ③：参数自由度与 Bailey-López de Prado 缩减夏普显著性 DSR
    var rets5 = matches.map(function (m) { return m.fwd[5].ret; });
    var dsr = 0, srHat = 0, sr0 = 0;
    if (N >= 5) {
      var mu = rets5.reduce(function (a, b) { return a + b; }, 0) / N;
      var varR = rets5.reduce(function (acc, v) { return acc + (v - mu) * (v - mu); }, 0) / Math.max(1, N - 1);
      var sd = Math.sqrt(Math.max(1e-12, varR));
      srHat = mu / sd;
      var m3 = 0, m4 = 0;
      for (var i = 0; i < N; i++) {
        var z = (rets5[i] - mu) / sd;
        m3 += z * z * z;
        m4 += z * z * z * z;
      }
      var skew = m3 / N;
      var kurt = m4 / N;
      var effDf = Math.max(2, nEff);
      if (mTrials > 1) {
        var gamma = 0.5772156649;
        sr0 = (1 / Math.sqrt(effDf - 1)) * ((1 - gamma) * normInv(1 - 1 / mTrials) + gamma * normInv(1 - 1 / (mTrials * Math.E)));
      }
      var denom = Math.sqrt(Math.max(1e-6, 1 - skew * srHat + ((kurt - 1) / 4) * srHat * srHat));
      dsr = normCdf(((srHat - sr0) * Math.sqrt(effDf - 1)) / denom);
    }

    var dofRatio = nEff / k;
    var g3Status = 'green', g3Label = '';
    if ((k >= 5 && dofRatio < 7) || (N >= 5 && srHat <= 0 && k >= 4)) {
      g3Status = 'red';
      g3Label = '条件堆砌过拟合风险 (勾选 ' + k + ' 项条件 · 单自由度独立样本仅 ' + dofRatio.toFixed(1) + ' · DSR=' + (dsr * 100).toFixed(0) + '%)';
    } else if (k >= 4 || dofRatio < 12 || dsr < 0.70) {
      g3Status = 'yellow';
      g3Label = '自由度与显著性中等 (' + k + ' 项条件 · 隐式假设空间≈' + mTrials + '次 · DSR=' + (dsr * 100).toFixed(0) + '%)';
    } else {
      g3Label = '条件简约且统计显著 (' + k + ' 项条件 · 单自由度样本 ' + dofRatio.toFixed(1) + ' · DSR=' + (dsr * 100).toFixed(0) + '%)';
    }

    var overall = (g1Status === 'red' || g2Status === 'red' || g3Status === 'red')
      ? 'red'
      : ((g1Status === 'yellow' || g2Status === 'yellow' || g3Status === 'yellow') ? 'yellow' : 'green');
    var overallLabel = overall === 'green' ? '三道防过拟合检验通过' : (overall === 'yellow' ? '中等置信度（注意仓位控制）' : '过拟合/样本外衰减警告（勿据此重仓）');

    return {
      overall: overall,
      overallLabel: overallLabel,
      nRaw: N,
      nEff: nEff,
      splitDate: splitDate,
      isCount: isSet.length,
      oosCount: oosSet.length,
      isWinRate5d: round2(isWr * 100),
      oosWinRate5d: round2(oosWr * 100),
      isMean5d: round2(isMean * 100),
      oosMean5d: round2(oosMean * 100),
      dsrPct: round2(dsr * 100),
      gates: [
        { id: 'G_NEFF', title: '① 有效独立样本门控 (Kish N_eff)', status: g1Status, detail: g1Label },
        { id: 'G_OOS',  title: '② 前60%样本内 vs 后40%样本外衰减', status: g2Status, detail: g2Label },
        { id: 'G_DOF',  title: '③ 参数自由度与缩减夏普 (DSR)', status: g3Status, detail: g3Label }
      ]
    };
  }

  var _cachedPool = null;
  var _cachedPoolRef = null;
  var _cachedPoolSig = '';
  function poolSignature(dataset) {
    var ds = dataset || {};
    var wl = ds.watchlist || [];
    var bm = ds.stock_bars || {};
    var parts = [];
    for (var i = 0; i < wl.length; i++) {
      var b = wl[i] && bm[wl[i].code];
      var n = Array.isArray(b) ? b.length : 0;
      parts.push((wl[i] && wl[i].code) + ':' + n + ':' + (n ? b[n - 1].d + '/' + b[n - 1].c : ''));
    }
    return parts.join('|');
  }
  function getOrBuildPool(dataset) {
    // 同一个数据集对象里的日线会被页面原地换新（开页后现取的收盘日线、刚搜进来的池外股）：
    // 所以缓存除了认对象，还认「有哪些票、每只多少根、最后一根是哪天」。
    var sig = poolSignature(dataset);
    if (_cachedPool && _cachedPoolRef === dataset && _cachedPoolSig === sig && _cachedPool.samples.length > 100) return _cachedPool;
    var samples = buildHistoricalSamplePool(dataset);
    // 因果稳健中位数与 MAD 统计量
    var meds = new Array(5), sigmas = new Array(5);
    for (var j = 0; j < 5; j++) {
      var col = samples.map(function (s) { return s.vec[j]; });
      var med = median(col);
      var mad = median(col.map(function (v) { return Math.abs(v - med); }));
      var meanV = col.length ? col.reduce(function (a, b) { return a + b; }, 0) / col.length : 0;
      var stdV = col.length > 1 ? Math.sqrt(col.reduce(function (a, b) { return a + (b - meanV) * (b - meanV); }, 0) / (col.length - 1)) : 1;
      meds[j] = med;
      sigmas[j] = Math.max(1.4826 * mad, stdV, 1e-6);
    }
    samples.forEach(function (s) {
      s.zVec = s.vec.map(function (v, idx) {
        return clip((v - meds[idx]) / sigmas[idx], -3.5, 3.5);
      });
    });
    var datesSorted = Array.from(new Set(samples.map(function (s) { return s.date; }))).sort();
    _cachedPool = { samples: samples, meds: meds, sigmas: sigmas, datesSorted: datesSorted };
    _cachedPoolRef = dataset;
    _cachedPoolSig = sig;
    return _cachedPool;
  }

  // K-NN 历史最相似形态检索（符合历史上差不多条件 -> 统计未来 1/3/5/10 日真实走势）
  function matchHistoricalAnalogs(dataset, targetCode, opts) {
    var options = opts || {};
    var pool = getOrBuildPool(dataset);
    var maxDist = Number(options.maxDist) || 0.85;
    var topK = Math.min(80, Math.max(10, Number(options.topK) || 40));

    var bars = cleanTradableBars(dataset && dataset.stock_bars && dataset.stock_bars[targetCode]);
    var liveQ = (global.__LANSHU_LIVE_QUOTES__ && global.__LANSHU_LIVE_QUOTES__[targetCode]) || null;
    var targetFeat = options.customQueryFeat || computeStockFactors(bars, liveQ ? liveQ.price : null);
    if (!targetFeat) {
      return { ok: false, error: '当前标的有效日线不足 21 根，无法提取波段状态向量。' };
    }

    var qVec = [targetFeat.RSV20, targetFeat.RSI14, targetFeat.LOG_VOL5_20, targetFeat.RET3D, targetFeat.BIAS20];
    var qZ = qVec.map(function (v, j) { return clip((v - pool.meds[j]) / pool.sigmas[j], -3.5, 3.5); });

    var scored = [];
    for (var i = 0; i < pool.samples.length; i++) {
      var cand = pool.samples[i];
      var sq = 0;
      for (var d = 0; d < 5; d++) {
        var diff = qZ[d] - cand.zVec[d];
        sq += diff * diff;
      }
      var dist = Math.sqrt(sq / 5);
      if (dist <= maxDist) {
        scored.push({ sample: cand, dist: dist });
      }
    }
    scored.sort(function (a, b) { return a.dist - b.dist; });

    // 同标的 ±4 个交易日非重叠去簇（防止同一段横盘被重复计算 5 次虚增样本量）
    var kept = [];
    var usedByCode = {};
    for (var m = 0; m < scored.length && kept.length < topK; m++) {
      var s = scored[m].sample;
      var taken = usedByCode[s.code] || [];
      var overlap = false;
      for (var u = 0; u < taken.length; u++) {
        if (Math.abs(s.tauIdx - taken[u]) <= 4) { overlap = true; break; }
      }
      if (overlap) continue;
      taken.push(s.tauIdx);
      usedByCode[s.code] = taken;
      kept.push(Object.assign({ dist: round4(scored[m].dist), similarityPct: round2(Math.max(0, (1 - scored[m].dist / 2.2) * 100)) }, s));
    }

    var horizonStats = summarizeMatches(kept);
    var overfit = evaluateOverfittingGates(kept, pool.datesSorted, options.activeConditionCount || 2, options.sessionTrials || 1);

    return {
      ok: true,
      targetCode: targetCode,
      targetFeat: targetFeat,
      poolTotalSamples: pool.samples.length,
      matchedCount: kept.length,
      horizonStats: horizonStats,
      overfit: overfit,
      topAnalogs: kept.slice(0, 12)
    };
  }

  // ==================== 六、GitHub 开源因子自定义组合捕捉与历史回测器 ====================
  var FACTOR_COMBO_PRESETS = [
    {
      id: 'box_dip_cmf',
      rules: [
        { factor: 'RSV20', op: 'between', min: 0.10, max: 0.42 },
        { factor: 'CMF20', op: '>=', val: 0.04 },
        { factor: 'BIAS20', op: '>=', val: -0.02 }
      ]
    },
    {
      id: 'alpha54_pinbar',
      rules: [
        { factor: 'ALPHA54', op: '>=', val: 0.55 },
        { factor: 'RSV20', op: '<=', val: 0.45 },
        { factor: 'WVMA20', op: '<=', val: 1.25 }
      ]
    },
    {
      id: 'oversold_er_revert',
      rules: [
        { factor: 'RSI14', op: '<=', val: 36 },
        { factor: 'RSV20', op: '<=', val: 0.18 },
        { factor: 'ER20', op: '<=', val: 0.48 }
      ]
    },
    {
      id: 'overfit_demo_warn',
      rules: [
        { factor: 'RSV20', op: 'between', min: 0.12, max: 0.22 },
        { factor: 'RESI20', op: 'between', min: -0.035, max: -0.015 },
        { factor: 'IMXD20', op: '>=', val: 0.35 },
        { factor: 'CORD20', op: '>=', val: 0.25 },
        { factor: 'CMF20', op: '>=', val: 0.12 },
        { factor: 'ALPHA54', op: '>=', val: 0.68 }
      ]
    }
  ];

  function evalFactorRule(feat, rule) {
    if (!feat || !rule) return true;
    var v = Number(feat[rule.factor]);
    if (!Number.isFinite(v)) return false;
    if (rule.op === '>=') return v >= Number(rule.val);
    if (rule.op === '<=') return v <= Number(rule.val);
    if (rule.op === 'between') return v >= Number(rule.min) && v <= Number(rule.max);
    return true;
  }

  function scanCustomFactorCombo(dataset, rules, sessionTrials) {
    var activeRules = Array.isArray(rules) ? rules.filter(Boolean) : [];
    var pool = getOrBuildPool(dataset);
    var ds = dataset || {};
    var watchlist = ds.watchlist || [];
    var barsMap = ds.stock_bars || {};
    var liveMap = global.__LANSHU_LIVE_QUOTES__ || {};

    // 1. 今日全市场池实时命中捕捉
    var liveHits = [];
    for (var i = 0; i < watchlist.length; i++) {
      var w = watchlist[i];
      if (!w || w.code === '688121' || /ST/i.test(w.name)) continue;
      var lq = liveMap[w.code];
      var feat = computeStockFactors(barsMap[w.code], lq ? lq.price : null);
      if (!feat) continue;
      var pass = activeRules.every(function (r) { return evalFactorRule(feat, r); });
      if (pass) {
        liveHits.push({
          code: w.code,
          name: w.name,
          sw_industry: w.sw_industry,
          px: feat.close,
          feat: feat
        });
      }
    }

    // 2. 全池历史样本无未来函数回测验证 + 去簇
    var rawHist = pool.samples.filter(function (s) {
      return activeRules.every(function (r) { return evalFactorRule(s.feat, r); });
    });
    var histKept = [];
    var lastTauByCode = {};
    for (var k = 0; k < rawHist.length; k++) {
      var sm = rawHist[k];
      if (lastTauByCode[sm.code] !== undefined && Math.abs(sm.tauIdx - lastTauByCode[sm.code]) <= 4) continue;
      lastTauByCode[sm.code] = sm.tauIdx;
      histKept.push(sm);
    }

    var horizonStats = summarizeMatches(histKept);
    var overfit = evaluateOverfittingGates(histKept, pool.datesSorted, activeRules.length, sessionTrials || 1);

    return {
      rulesCount: activeRules.length,
      liveHits: liveHits,
      historicalCount: histKept.length,
      horizonStats: horizonStats,
      overfit: overfit
    };
  }


  /* ================ V11 免盯盘家庭双层收盘风控与资产分轨引擎 ================ */
  function roundHalfYuan(v, isEtf) {
    var x = Number(v);
    if (!isFinite(x) || !(x > 0)) return 0;
    if (isEtf) return Math.round(x * 100) / 100;
    if (x >= 2) return Math.floor(x * 2 + 1e-9) / 2;
    return Math.floor(x * 10 + 1e-9) / 10;
  }
  function fmtHalfYuan(v, isEtf) {
    var x = Number(v);
    if (!isFinite(x) || !(x > 0)) return '--';
    if (isEtf) return x.toFixed(2);
    return Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(1);
  }
  function isWeekCloseBar(bars, idx) {
    if (!Array.isArray(bars) || idx < 0 || idx >= bars.length) return false;
    var d = bars[idx] && bars[idx].d;
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    var t = Date.parse(d + 'T00:00:00Z');
    if (!isFinite(t)) return false;
    var dow = new Date(t).getUTCDay();
    if (dow === 5) return true;
    if (idx + 1 < bars.length && bars[idx + 1] && bars[idx + 1].d) {
      var tNext = Date.parse(bars[idx + 1].d + 'T00:00:00Z');
      if (isFinite(tNext) && (tNext - t >= 3 * 86400000 || new Date(tNext).getUTCDay() < dow)) return true;
    }
    return false;
  }
  function detectCooldownBarsAgo(bars, holding, opts) {
    if (opts && typeof opts.barsSinceStopExit === 'number' && isFinite(opts.barsSinceStopExit) && opts.barsSinceStopExit >= 0) {
      return Math.floor(opts.barsSinceStopExit);
    }
    var lots = holding && Array.isArray(holding.lots) ? holding.lots : [];
    var shares = holding ? Math.max(0, Math.round(Number(holding.shares || holding.totalShares || 0))) : 0;
    if (shares > 0 || !lots.length || !Array.isArray(bars) || !bars.length) return null;
    var lastSellDate = '';
    for (var i = lots.length - 1; i >= 0; i--) {
      var lt = lots[i];
      var tp = String((lt && lt.type) || '').toUpperCase();
      if (tp === 'SELL' || tp === 'STOP' || tp === 'CLOSE') {
        var ds = String((lt && (lt.date || lt.ts)) || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(ds)) { lastSellDate = ds; break; }
      }
    }
    if (!lastSellDate) return null;
    var hitIdx = -1;
    for (var j = bars.length - 1; j >= 0; j--) {
      if (bars[j].d <= lastSellDate) { hitIdx = j; break; }
    }
    return hitIdx >= 0 ? (bars.length - 1 - hitIdx) : null;
  }
  function computeFamilyPlan(stock, rawBars, holding, advisoryItem, opts) {
    opts = opts || {};
    var code = String((stock && stock.code) || '');
    var name = String((stock && stock.name) || code);
    var isEtf = opts.priceDecimals === 3 || /^(51|56|58|159)/.test(code);
    var bars = cleanTradableBars(rawBars);
    var hasBars = bars.length >= 20;
    var lastBar = bars.length ? bars[bars.length - 1] : null;
    var lastClose = lastBar ? Number(lastBar.c) : Number((stock && (stock.px || stock.close)) || 0);
    var livePx = Number(stock && (stock.px || stock.close)) || lastClose;
    var smaAt = function (k) {
      if (bars.length < k) return 0;
      var s = 0;
      for (var i = bars.length - k; i < bars.length; i++) s += Number(bars[i].c);
      return s / k;
    };
    var ma10 = bars.length >= 10 ? smaAt(10) : lastClose;
    var ma20 = hasBars ? smaAt(20) : lastClose;
    var ma50 = bars.length >= 50 ? smaAt(50) : ma20;
    var atr = bars.length >= 15 ? calcAtr14At(bars, bars.length - 1) : Math.max(0.02 * lastClose, 0.05);

    var holdShares = holding ? Math.max(0, Math.round(Number(holding.shares || holding.totalShares || 0))) : 0;
    var availShares = holding ? Math.max(0, Math.round(Number(holding.availableShares !== undefined ? holding.availableShares : holdShares))) : 0;
    var holdCost = holding && Number(holding.cost) > 0 ? Number(holding.cost) : 0;
    var hasHolding = holdShares > 0;

    // 60 日爆炒翻倍后回撤 >= 15% 的退潮妖股识别
    var win60 = bars.length >= 60 ? bars.slice(-60) : bars;
    var hi60 = win60.length ? Math.max.apply(null, win60.map(function (b) { return Number(b.h); })) : lastClose;
    var lo60 = win60.length ? Math.min.apply(null, win60.map(function (b) { return Number(b.l); })) : lastClose;
    var bubbleRatio60 = lo60 > 0 ? hi60 / lo60 : 1;
    var bubbleFade60 = win60.length >= 20 && bubbleRatio60 >= 1.85 && lastClose <= hi60 * 0.85;
    var surgeTooFast = !hasHolding && win60.length >= 20 && bubbleRatio60 >= 2.0;
    var bias20Pct = ma20 > 0 ? ((lastClose / ma20) - 1) * 100 : 0;

    // 第一关：三句大白话六维排雷（一票否决高于任何图形与买点）
    var pe = opts.pe !== undefined && opts.pe !== null && isFinite(Number(opts.pe)) ? Number(opts.pe) : (stock && stock.pe !== undefined && stock.pe !== null && isFinite(Number(stock.pe)) ? Number(stock.pe) : null);
    var divYield = opts.divYield !== undefined && opts.divYield !== null && isFinite(Number(opts.divYield)) ? Number(opts.divYield) : (stock && stock.divYield !== undefined && isFinite(Number(stock.divYield)) ? Number(stock.divYield) : null);
    var isSt = Boolean((stock && stock.isStStock) || /ST/i.test(name));
    var isInv = Boolean(stock && stock.isActiveInvestigation);
    var isFreeze = Boolean(stock && stock.unlock_freeze);
    var advDanger = Boolean(advisoryItem && advisoryItem.level === 'danger');
    var commodityCrash = Boolean(opts.commodityCrash);
    var starBlocked = /^68[89]/.test(code) && opts.starPermitted === false;
    var riskFailReasons = Array.isArray(opts.riskFailReasons) ? opts.riskFailReasons : [];
    var holdingDangerReasons = Array.isArray(opts.holdingDangerReasons) ? opts.holdingDangerReasons : [];

    // 区分「持仓硬否决（ST/立案/解禁冻结/商品崩盘，与专业版 VETO_TRAP 完全一致）」与「新开仓排雷（PE<0/PE>180/60日爆炒退潮/高乖离，仅拦新买，不误杀未破位持仓）」
    var hardHoldingReasons = [];
    if (isSt || isInv || advDanger) {
      hardHoldingReasons.push('这家公司存在风险警示或立案利空，不留');
    }
    if (isFreeze || commodityCrash) {
      hardHoldingReasons.push(commodityCrash ? '上游原材料价格正在大跌，避开不抄底' : '近期有大额解禁或股东减持抛压，先避开');
    }
    holdingDangerReasons.forEach(function (r) {
      if (r && hardHoldingReasons.indexOf(r) < 0) hardHoldingReasons.push(r);
    });

    var entryOnlyReasons = [];
    if (pe !== null && pe < 0) {
      entryOnlyReasons.push('这家公司主业亏钱或存在立案警示风险，不碰');
    }
    if ((pe !== null && pe > 180) || bubbleFade60 || surgeTooFast || bias20Pct >= 20) {
      entryOnlyReasons.push('前期炒得太疯或估值虚高正在退潮，哪怕涨停也不追');
    }
    riskFailReasons.forEach(function (r) {
      if (r && hardHoldingReasons.indexOf(r) < 0 && entryOnlyReasons.indexOf(r) < 0) entryOnlyReasons.push(r);
    });

    var mineReasons = hasHolding ? hardHoldingReasons.slice() : hardHoldingReasons.concat(entryOnlyReasons);
    var hardMineVeto = mineReasons.length > 0;
    if (!hasHolding && starBlocked) {
      mineReasons.push('当前账户未开通科创板权限，这只只看不下单');
    }
    var entryVeto = hardMineVeto || entryOnlyReasons.length > 0 || (!hasHolding && starBlocked);

    // 大盘周/月趋势门控（只看已收盘指数日线）
    var market = 'UNKNOWN', marketClose = null, marketMa20 = null, marketMa50 = null, marketDate = '';
    var mAll = Array.isArray(opts.marketBars) ? opts.marketBars : null;
    if (mAll && lastBar && lastBar.d) {
      var mUse = [];
      for (var mi = 0; mi < mAll.length; mi++) {
        var mb = mAll[mi];
        if (mb && mb.d && mb.d <= lastBar.d && Number(mb.c) > 0) mUse.push(mb);
      }
      if (mUse.length >= 20) {
        var ms20 = 0;
        for (var mj = mUse.length - 20; mj < mUse.length; mj++) ms20 += Number(mUse[mj].c);
        marketMa20 = ms20 / 20;
        if (mUse.length >= 50) {
          var ms50 = 0;
          for (var mk = mUse.length - 50; mk < mUse.length; mk++) ms50 += Number(mUse[mk].c);
          marketMa50 = ms50 / 50;
        }
        marketClose = Number(mUse[mUse.length - 1].c);
        marketDate = mUse[mUse.length - 1].d;
        market = marketClose < marketMa20 ? 'HEADWIND' : 'OK';
      }
    }

    // 第二关：与专业版 computeUnifiedSwingPlan 100% 同源对齐的精确止损/止盈/买入区间（保留 0.01 元精度，禁止半元四舍五入截断）
    var dp = isEtf ? 3 : 2;
    var roundExact = function (v) {
      var x = Number(v);
      if (!isFinite(x) || !(x > 0)) return 0;
      var m = dp === 3 ? 1000 : 100;
      return Math.round(x * m) / m;
    };
    var fmtExact = function (v) {
      var x = Number(v);
      return isFinite(x) && x > 0 ? x.toFixed(dp) : '--';
    };
    var bandPct = clip(Number(opts.stopBandPct) > 0 ? Number(opts.stopBandPct) : 0.12, 0.07, 0.15);
    var anchorRef = hasHolding && holdCost > 0 ? holdCost : (lastClose > 0 ? lastClose : ma20);
    var sw = hasBars ? computeUnifiedSwingPlan(stock, bars, holding, advisoryItem, {
      mode: 'SWING',
      closedBarsOnly: true,
      priceDecimals: dp,
      marketBars: opts.marketBars
    }) : null;
    var hardStop = sw ? sw.hardStop : (hasHolding && holding && Number(holding.hardStop) > 0 ? roundExact(holding.hardStop) : roundExact(anchorRef * (1 - bandPct)));
    var stopBasis = (sw && sw.cadence && sw.cadence.stopBasis) || (hasHolding && holding && Number(holding.hardStop) > 0 ? 'holding' : 'swing_ssot');
    if (hasHolding && Number(opts.runnerTrailLine) > hardStop) {
      hardStop = roundExact(opts.runnerTrailLine);
      stopBasis = 'runner_trail';
    }
    if (!(hardStop > 0) && anchorRef > 0) hardStop = roundExact(anchorRef * 0.93);

    var weeklyObserveLine = roundExact(ma50 > 0 ? ma50 : ma20);
    var isWeekClose = opts.isWeekClose === true || isWeekCloseBar(bars, bars.length - 1);
    var weekObserveTriggered = isWeekClose && lastClose < weeklyObserveLine && lastClose >= hardStop;

    // 10 个交易日退场冷静期（防隔天翻口打脸）
    var COOLDOWN_BARS = 10;
    var barsSinceExit = detectCooldownBarsAgo(bars, holding, opts);
    var cooldownLeft = (!hasHolding && barsSinceExit !== null && barsSinceExit < COOLDOWN_BARS) ? (COOLDOWN_BARS - barsSinceExit) : 0;

    // 第三关：资产双轨制（低估值高股息稳健轨 vs 趋势弹性轨）
    var isValueDividend = !entryVeto && !isEtf && (
      opts.isValueDividend === true ||
      (pe !== null && pe > 0 && pe <= 18 && (divYield === null || divYield >= 2.0) && (ma20 > 0 ? atr / ma20 <= 0.032 : true))
    );
    var rail = isValueDividend ? 'VALUE_DIVIDEND' : 'TREND_ELASTIC';
    var railLabel = isValueDividend ? '低估值高分红稳健股' : '趋势波段股';

    var buyLow = sw ? sw.buyLow : roundExact(Math.max(hardStop + 0.02, ma20 - 0.8 * atr));
    var buyHigh = sw ? sw.buyHigh : roundExact(Math.max(buyLow + 0.02, ma20 + 0.5 * atr));
    var t1TrimLow = sw ? sw.t1TrimLow : roundExact(anchorRef * 1.08);
    var t1TrimHigh = sw ? sw.t1TrimHigh : roundExact(t1TrimLow + 0.5 * atr);

    // 仓位上限联动：单票 <= 15% 总资金，单次真止损伤总本金 <= 2%
    var minBuyLot = /^68[89]/.test(code) ? 200 : 100;
    var capYuan = Number(opts.capitalYuan) > 0 ? Number(opts.capitalYuan) : null;
    var maxPosYuan = capYuan !== null ? capYuan * 0.15 : (PLAN_PROFILE.maxPositionYuan !== null ? PLAN_PROFILE.maxPositionYuan : null);
    var maxRiskYuan = capYuan !== null ? capYuan * 0.02 : (PLAN_PROFILE.riskPerTradeYuan !== null ? PLAN_PROFILE.riskPerTradeYuan : null);
    var entryEst = lastClose > 0 ? lastClose : buyHigh;
    var perShareRisk = Math.max(0.05, entryEst - hardStop);
    var addLots = minBuyLot;
    var sizingBasis = 'lot_floor';
    if (maxPosYuan !== null || maxRiskYuan !== null) {
      var byCap = maxPosYuan !== null && entryEst > 0 ? maxPosYuan / entryEst : Infinity;
      var byRisk = maxRiskYuan !== null ? maxRiskYuan / perShareRisk : Infinity;
      addLots = Math.max(0, Math.floor(Math.min(byCap, byRisk) / minBuyLot) * minBuyLot);
      sizingBasis = byRisk <= byCap ? 'capital_risk_2pct' : 'single_pos_15pct';
    }

    var light = 'YELLOW';
    var state = 'FAMILY_HOLD';
    var actionWord = '拿着不动';
    var plainReason = '';
    var entryAllowed = false;

    if (!hasBars) {
      light = 'YELLOW';
      state = 'UNVERIFIED';
      actionWord = '先不动';
      plainReason = '历史收盘数据不足，暂不计算退场线与买点';
    } else if (hardMineVeto) {
      light = 'RED';
      state = 'MINE_VETO';
      actionWord = hasHolding ? '次日退出' : '拉黑不碰';
      plainReason = mineReasons[0];
    } else if (lastClose < hardStop || (sw && sw.state === 'STOP_BREACH')) {
      light = 'RED';
      state = 'STOP_BREACH';
      actionWord = hasHolding ? '收盘破底线，次日卖出' : '破位不买';
      plainReason = hasHolding
        ? '今日收盘价 ' + fmtExact(lastClose) + ' 元已跌破 ' + fmtExact(hardStop) + ' 元红灯止损线，明天从容卖出避险'
        : '股价还在防守底线下方，先不接飞刀';
    } else if (hasHolding) {
      var hitTrim = sw ? (sw.state === 'UPPER_TRIM' || lastClose >= t1TrimLow) : (lastClose >= t1TrimLow);
      if (hitTrim) {
        light = 'GREEN';
        state = 'PROFIT_HARVEST';
        actionWord = holdShares >= 2 * minBuyLot ? '可落袋一半' : '继续拿着';
        plainReason = holdShares >= 2 * minBuyLot
          ? '股价已到减仓位 ' + fmtExact(t1TrimLow) + ' 元上方，可卖出一半落袋为安，剩下把保护线抬到成本继续拿'
          : '已过减仓位 ' + fmtExact(t1TrimLow) + ' 元但只有一手不用拆，收盘不破 ' + fmtExact(hardStop) + ' 元就继续拿着';
      } else if (weekObserveTriggered || lastClose < ma20 * 0.98 || (sw && sw.state === 'MID_DOWNTREND')) {
        light = 'YELLOW';
        state = 'WEEKLY_OBSERVE';
        actionWord = '拿着观察，别补仓';
        plainReason = weekObserveTriggered
          ? '周五收盘落在 ' + fmtExact(weeklyObserveLine) + ' 元观察线下方，只停买不割肉，未破 ' + fmtExact(hardStop) + ' 元底线不用跑'
          : '这两天走得偏软但未破止损，只要收盘不跌破 ' + fmtExact(hardStop) + ' 元就持有观察、不补仓';
      } else {
        light = 'GREEN';
        state = 'STEADY_HOLD';
        actionWord = '安心拿着';
        plainReason = '在持有等待区内，盘中上下晃动不用管，收盘跌破 ' + fmtExact(hardStop) + ' 元再退场';
      }
    } else {
      // 未持仓
      if (entryVeto) {
        light = 'RED';
        state = 'ENTRY_VETO';
        actionWord = '不买';
        plainReason = mineReasons[0] || entryOnlyReasons[0] || '未过买前排雷，不开新仓';
      } else if (cooldownLeft > 0) {
        light = 'YELLOW';
        state = 'COOLDOWN_LOCK';
        actionWord = '冷静期不买';
        plainReason = '刚卖出未满十个交易日冷静期（还差 ' + cooldownLeft + ' 天），不反手追回';
      } else if (isValueDividend && lastClose > hardStop && lastClose <= buyHigh) {
        light = market === 'OK' ? 'GREEN' : 'YELLOW';
        state = 'SLOW_ACCUMULATE';
        entryAllowed = addLots >= minBuyLot;
        actionWord = entryAllowed ? '可分批慢攒' : '观察等待';
        plainReason = market === 'HEADWIND'
          ? '赚钱稳、分红实且价格不贵，大盘偏弱时可分两到三周小步慢攒底仓（单只不超总资金一成半）'
          : '业绩扎实且价格合理，可按计划分批买进并拿三到六个月';
      } else if (market !== 'OK') {
        light = 'YELLOW';
        state = 'WAIT_GREEN_MARKET';
        actionWord = '暂不买，等绿灯';
        plainReason = '公司底子干净，但大盘还没走稳转暖，先记在本子上等绿灯再买';
      } else if (sw ? (sw.state === 'DIP_BUY' && market === 'OK') : (bars.length >= 50 && ma20 >= 0.98 * ma50 && lastClose >= buyLow && lastClose <= buyHigh)) {
        light = 'GREEN';
        state = 'FAMILY_BUY_ZONE';
        entryAllowed = addLots >= minBuyLot;
        actionWord = entryAllowed ? '可分批买进' : '额度不足暂不买';
        plainReason = '大盘亮绿灯且缩量企稳进入买入区 ' + fmtExact(buyLow) + ' 到 ' + fmtExact(buyHigh) + ' 元，可分批买进';
      } else {
        light = 'YELLOW';
        state = 'WATCH_ONLY';
        actionWord = '先看着不追';
        plainReason = lastClose > buyHigh ? '最近涨得偏高，等回落站稳再考虑，不追高' : '趋势还在休整，先观察不急着动手';
      }
    }

    return {
      mode: 'FAMILY',
      code: code,
      name: name,
      isEtf: isEtf,
      px: lastClose,
      livePx: livePx,
      light: light,
      state: state,
      rail: rail,
      railLabel: railLabel,
      actionWord: actionWord,
      plainReason: plainReason,
      mineVeto: hardMineVeto,
      entryVeto: entryVeto,
      mineReasons: mineReasons,
      entryAllowed: entryAllowed,
      hardStop: hardStop,
      hardStopText: fmtExact(hardStop),
      weeklyObserveLine: weeklyObserveLine,
      weeklyObserveText: fmtExact(weeklyObserveLine),
      t1TrimHigh: t1TrimHigh,
      weekObserveTriggered: weekObserveTriggered,
      stopBandPct: Math.round(bandPct * 100),
      stopBasis: stopBasis,
      cooldownLeft: cooldownLeft,
      market: market,
      marketDate: marketDate,
      buyLow: buyLow,
      buyHigh: buyHigh,
      t1TrimLow: t1TrimLow,
      addLots: entryAllowed ? addLots : 0,
      sizingBasis: sizingBasis,
      maxPosCapPct: 15,
      maxCapitalLossPct: 2,
      holdHorizonText: '3 到 6 个月',
      hasHolding: hasHolding,
      totalShares: holdShares,
      availShares: availShares,
      costYuan: holdCost > 0 ? holdCost : null
    };
  }

  global.SwingQuantEngine = {
    roundHalfYuan: roundHalfYuan,
    fmtHalfYuan: fmtHalfYuan,
    computeFamilyPlan: computeFamilyPlan,
    VERSION: '4.1.0',
    GITHUB_FACTOR_DEFS: GITHUB_FACTOR_DEFS,
    FACTOR_COMBO_PRESETS: FACTOR_COMBO_PRESETS,
    computeStockFactors: computeStockFactors,
    computeFactorsAt: computeFactorsAt,
    computeUnifiedSwingPlan: computeUnifiedSwingPlan,
    setPlanProfile: setPlanProfile,
    getPlanProfile: getPlanProfile,
    matchHistoricalAnalogs: matchHistoricalAnalogs,
    scanCustomFactorCombo: scanCustomFactorCombo,
    evalFactorRule: evalFactorRule,
    evaluateOverfittingGates: evaluateOverfittingGates,
    cleanTradableBars: cleanTradableBars,
    samplePool: getOrBuildPool,
    summarizeMatches: summarizeMatches
  };
})(typeof window !== 'undefined' ? window : globalThis);
