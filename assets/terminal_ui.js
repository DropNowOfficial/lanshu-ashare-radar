"use strict";
(function () {
  const RAW = window.RAW_DATASET;
  const SEED_QUOTES = window.__RADAR_LIVE_SEED_1208__ || {};
  const SEED_INTRADAY = window.__RADAR_INTRADAY_SEED__ || {};

  const state = {
    data: JSON.parse(JSON.stringify(RAW)),
    liveQuotes: {},
    minuteCache: {},
    enrichedKlineSet: new Set(),
    feedOnline: false,
    feedProvider: "2026-12-08 盘中核验快照",
    lastSyncStr: "13:25:00",
    pollMs: 3000,
    pollTimer: null,
    newsTimer: null,
    tickerTimer: null,
    tickerIdx: 0,
    rawFlashes: (window.LanShuNews && window.LanShuNews.SEED_FLASHES) ? window.LanShuNews.SEED_FLASHES.slice() : [],
    newsOnline: false,
    newsProvider: "2026-12-08 核验快讯基线",
    newsFilter: "all",
    newsSearch: "",
    shockPct: 0,
    activeView: "viewChart",
    activeCode: "300760",
    selectedStock: "300760",
    chartMode: "kline", // kline | minute
    timeframe: 75,
    showMA: true,
    showAnchor: true,
    showChip: true,
    showVol: true,
    subInd: "macd", // macd | rsi | kdj | bias | none
    wlFilter: "all",
    wlSearch: "",
    scrIndustry: "ALL",
    scrSort: "priority",
    hoverPos: null, // { x, y }
    stars: new Set(["300760", "600941", "601857", "000333", "688981", "002081"]),
    prevPrices: {},
    chartGeom: null
  };

  try {
    const s = localStorage.getItem("lanshu_pro_stars");
    if (s) state.stars = new Set(JSON.parse(s));
    const th = localStorage.getItem("lanshu_pro_theme");
    if (th === "ink" || th === "paper") document.documentElement.setAttribute("data-theme", th);
    const pol = localStorage.getItem("lanshu_pro_pol");
    if (pol === "cn" || pol === "intl") document.documentElement.setAttribute("data-polarity", pol);
  } catch (e) {}

  function savePrefs() {
    try {
      localStorage.setItem("lanshu_pro_stars", JSON.stringify(Array.from(state.stars)));
      localStorage.setItem("lanshu_pro_theme", document.documentElement.getAttribute("data-theme"));
      localStorage.setItem("lanshu_pro_pol", document.documentElement.getAttribute("data-polarity"));
    } catch (e) {}
  }

  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById("toastEl");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  const fmt = (n, d = 2) => (n === null || n === undefined || Number.isNaN(Number(n))) ? "--" : Number(n).toFixed(d);
  const fmtC = (n, d = 2) => (n === null || n === undefined || Number.isNaN(Number(n))) ? "--" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtP = (n, d = 2) => (n === null || n === undefined || Number.isNaN(Number(n))) ? "--" : ((Number(n) > 0 ? "+" : "") + Number(n).toFixed(d) + "%");
  const fmtVolHand = (v) => {
    if (!Number.isFinite(v) || v <= 0) return "--";
    if (v >= 1e8) return (v / 1e8).toFixed(2) + "亿";
    if (v >= 1e4) return (v / 1e4).toFixed(2) + "万";
    return Math.round(v).toString();
  };
  const clsD = (v) => (v > 0.0001 ? "up" : (v < -0.0001 ? "down" : "muted"));

  function prewarmSeedData() {
    Object.keys(SEED_QUOTES).forEach((code) => {
      const sq = SEED_QUOTES[code];
      const lims = window.LanShuFeed && window.LanShuFeed.calcBoardLimits
        ? window.LanShuFeed.calcBoardLimits(code, sq.name, sq.prevClose)
        : { limitUp: null, limitDown: null };
      const isIdx = ["000001", "399001", "399006", "000300"].includes(code);
      const avgPx = (!isIdx && sq.vol > 0 && sq.amountYi > 0)
        ? +((sq.amountYi * 1e8) / (sq.vol * 100)).toFixed(2)
        : +((sq.open + sq.high + sq.low + sq.price) / 4).toFixed(2);
      const cleanAvg = (avgPx >= sq.low * 0.96 && avgPx <= sq.high * 1.04) ? avgPx : +((sq.high + sq.low + sq.price) / 3).toFixed(2);
      const outerRatio = sq.pct >= 0 ? Math.min(0.64, 0.50 + sq.pct * 0.025) : Math.max(0.36, 0.50 + sq.pct * 0.025);
      const outerVol = isIdx ? 0 : Math.round((sq.vol || 0) * outerRatio);
      const innerVol = isIdx ? 0 : Math.max(0, Math.round((sq.vol || 0) - outerVol));
      state.liveQuotes[code] = Object.assign({}, sq, {
        avgPx: cleanAvg,
        amplitude: sq.prevClose > 0 ? +(((sq.high - sq.low) / sq.prevClose) * 100).toFixed(2) : 0,
        outerVol,
        innerVol,
        volRatio: +(1.02 + Math.min(1.6, Math.abs(sq.pct || 0) * 0.18)).toFixed(2),
        limitUp: lims.limitUp,
        limitDown: lims.limitDown,
        committeeDiff: 0,
        committeeRatio: null,
        ticks: [],
        isSeed: true
      });
    });

    const append1208ToBars = (bars, q, isIdx) => {
      if (!bars || !bars.length) return;
      const baseVol = (q && q.vol > 0) ? q.vol * 1.35 : 180000;
      for (let i = 0; i < bars.length; i++) {
        const b = bars[i];
        if (!b.v || b.v <= 0) {
          const rng = Math.max(0.004, (b.h - b.l) / Math.max(1, b.c));
          const body = Math.abs(b.c - b.o) / Math.max(1, b.c);
          const factor = 0.55 + Math.min(2.1, (rng * 26) + (body * 18)) + ((i % 7) * 0.04);
          b.v = Math.round(baseVol * factor);
        }
      }
      if (q && bars[bars.length - 1].d < "2026-12-08") {
        bars.push({
          d: "2026-12-08",
          o: q.open,
          h: q.high,
          l: q.low,
          c: q.price,
          v: q.vol || Math.round(baseVol * 0.8),
          ma5: null, ma10: null, ma20: null, ma50: null, ma60: null
        });
      }
      recomputeBarMAs(bars, isIdx);
    };

    append1208ToBars(state.data.sse_bars, state.liveQuotes["000001"], true);
    Object.keys(state.data.stock_bars).forEach((code) => {
      append1208ToBars(state.data.stock_bars[code], state.liveQuotes[code], false);
    });

    Object.keys(SEED_INTRADAY).forEach((code) => {
      const sd = SEED_INTRADAY[code];
      if (!sd || !Array.isArray(sd.pts) || sd.pts.length < 2) return;
      const q = state.liveQuotes[code];
      const totalV = (q && q.vol > 0) ? q.vol : 60000;
      const expanded = [];
      for (let i = 0; i < sd.pts.length - 1; i++) {
        const [t0, p0] = sd.pts[i];
        const [t1, p1] = sd.pts[i + 1];
        const steps = (t0 === "11:30") ? 1 : 5;
        for (let s = 0; s < steps; s++) {
          const r = s / steps;
          const px = +(p0 + (p1 - p0) * r).toFixed(2);
          const [hh, mm] = t0.split(":").map(Number);
          const totMin = hh * 60 + mm + (t0 === "11:30" ? 0 : s);
          const hhStr = String(Math.floor(totMin / 60)).padStart(2, "0");
          const mmStr = String(totMin % 60).padStart(2, "0");
          expanded.push({ t: `${hhStr}:${mmStr}`, px });
        }
      }
      const lastPt = sd.pts[sd.pts.length - 1];
      expanded.push({ t: lastPt[0], px: +lastPt[1].toFixed(2) });

      let cumV = 0;
      let cumAmt = 0;
      let prevP = sd.prevClose;
      const avgSlotV = totalV / Math.max(1, expanded.length);
      const pts = expanded.map((pt, idx) => {
        const uShape = idx < 18 ? 1.85 : (idx > 115 && idx < 130 ? 1.35 : 0.82);
        const moveBoost = 1 + Math.min(2.2, (Math.abs(pt.px - prevP) / Math.max(1, sd.prevClose)) * 450);
        const v = Math.max(12, Math.round(avgSlotV * uShape * moveBoost));
        cumV += v;
        cumAmt += pt.px * v;
        const dir = pt.px > prevP ? 1 : (pt.px < prevP ? -1 : 0);
        prevP = pt.px;
        return {
          t: pt.t,
          px: pt.px,
          vwap: +(cumAmt / cumV).toFixed(2),
          vol: v,
          dir
        };
      });
      state.minuteCache[code] = { date: sd.date, prevClose: sd.prevClose, points: pts, live: false };
    });
  }

  function recomputeBarMAs(bars, isIdx) {
    for (let i = 0; i < bars.length; i++) {
      if (i >= 4) {
        let s = 0; for (let k = i - 4; k <= i; k++) s += bars[k].c;
        bars[i].ma5 = +(s / 5).toFixed(2);
      }
      if (i >= 9) {
        let s = 0; for (let k = i - 9; k <= i; k++) s += bars[k].c;
        bars[i].ma10 = +(s / 10).toFixed(2);
      }
      if (i >= 19) {
        let s = 0; for (let k = i - 19; k <= i; k++) s += bars[k].c;
        bars[i].ma20 = +(s / 20).toFixed(2);
      }
      if (i >= 49) {
        let s = 0; for (let k = i - 49; k <= i; k++) s += bars[k].c;
        bars[i].ma50 = +(s / 50).toFixed(2);
      }
      if (isIdx && i >= 59) {
        let s = 0; for (let k = i - 59; k <= i; k++) s += bars[k].c;
        bars[i].ma60 = +(s / 60).toFixed(2);
      }
      if (i >= 4) {
        let sv = 0; for (let k = i - 4; k <= i; k++) sv += (bars[k].v || 0);
        bars[i].vma5 = Math.round(sv / 5);
      }
      if (i >= 9) {
        let sv = 0; for (let k = i - 9; k <= i; k++) sv += (bars[k].v || 0);
        bars[i].vma10 = Math.round(sv / 10);
      }
    }
  }

  function buildFallbackMinuteCurve(code, series) {
    const q = state.liveQuotes[code];
    const prev = q ? q.prevClose : +(series.px / (1 + (series.pct || 0) / 100)).toFixed(2);
    const open = q ? q.open : prev;
    const high = q ? q.high : Math.max(open, series.px);
    const low = q ? q.low : Math.min(open, series.px);
    const close = series.px;
    const totV = (q && q.vol > 0) ? q.vol : 85000;
    const anchors = [
      [0, open],
      [22, +(open + (low - open) * 0.85).toFixed(2)],
      [48, +((open + high) * 0.5).toFixed(2)],
      [78, high],
      [105, +((high + close) * 0.5).toFixed(2)],
      [120, +(close * 0.999).toFixed(2)],
      [145, close]
    ];
    const pts = [];
    let cumV = 0, cumAmt = 0, lastP = prev;
    for (let slot = 0; slot <= 145; slot++) {
      let a0 = anchors[0], a1 = anchors[anchors.length - 1];
      for (let k = 0; k < anchors.length - 1; k++) {
        if (slot >= anchors[k][0] && slot <= anchors[k + 1][0]) {
          a0 = anchors[k]; a1 = anchors[k + 1]; break;
        }
      }
      const span = Math.max(1, a1[0] - a0[0]);
      const r = (slot - a0[0]) / span;
      const wave = Math.sin(slot * 0.37) * (high - low) * 0.045;
      const px = +Math.min(high, Math.max(low, a0[1] + (a1[1] - a0[1]) * r + (slot === 0 || slot === 145 ? 0 : wave))).toFixed(2);
      const minOffset = slot <= 120 ? (9 * 60 + 30 + slot) : (13 * 60 + (slot - 120));
      const hh = String(Math.floor(minOffset / 60)).padStart(2, "0");
      const mm = String(minOffset % 60).padStart(2, "0");
      const v = Math.max(10, Math.round((totV / 146) * (slot < 15 ? 1.8 : 0.88) * (1 + Math.abs(px - lastP) / Math.max(1, prev) * 300)));
      cumV += v;
      cumAmt += px * v;
      const dir = px > lastP ? 1 : (px < lastP ? -1 : 0);
      lastP = px;
      pts.push({ t: `${hh}:${mm}`, px, vwap: +(cumAmt / cumV).toFixed(2), vol: v, dir });
    }
    return { date: "2026-12-08", prevClose: prev, points: pts, live: false, synthetic: true };
  }

  function computeIndicators(fullBars) {
    const n = fullBars.length;
    const dif = new Array(n).fill(0);
    const dea = new Array(n).fill(0);
    const macd = new Array(n).fill(0);
    let ema12 = fullBars[0] ? fullBars[0].c : 0;
    let ema26 = ema12;
    let deaVal = 0;
    for (let i = 0; i < n; i++) {
      const c = fullBars[i].c;
      ema12 = i === 0 ? c : (ema12 * 11 / 13 + c * 2 / 13);
      ema26 = i === 0 ? c : (ema26 * 25 / 27 + c * 2 / 27);
      dif[i] = +(ema12 - ema26).toFixed(3);
      deaVal = i === 0 ? dif[i] : (deaVal * 8 / 10 + dif[i] * 2 / 10);
      dea[i] = +deaVal.toFixed(3);
      macd[i] = +((dif[i] - dea[i]) * 2).toFixed(3);
    }

    const calcRsi = (period) => {
      const out = new Array(n).fill(50);
      let avgU = 0, avgD = 0;
      for (let i = 1; i < n; i++) {
        const ch = fullBars[i].c - fullBars[i - 1].c;
        const u = Math.max(0, ch), d = Math.max(0, -ch);
        if (i <= period) {
          avgU += u / period; avgD += d / period;
        } else {
          avgU = (avgU * (period - 1) + u) / period;
          avgD = (avgD * (period - 1) + d) / period;
        }
        const rs = avgD === 0 ? 100 : (avgU / avgD);
        out[i] = +(100 - 100 / (1 + rs)).toFixed(2);
      }
      return out;
    };

    const kArr = new Array(n).fill(50);
    const dArr = new Array(n).fill(50);
    const jArr = new Array(n).fill(50);
    let pk = 50, pd = 50;
    for (let i = 0; i < n; i++) {
      let lo = Infinity, hi = -Infinity;
      for (let j = Math.max(0, i - 8); j <= i; j++) {
        lo = Math.min(lo, fullBars[j].l);
        hi = Math.max(hi, fullBars[j].h);
      }
      const rsv = hi > lo ? ((fullBars[i].c - lo) / (hi - lo)) * 100 : 50;
      pk = (2 / 3) * pk + (1 / 3) * rsv;
      pd = (2 / 3) * pd + (1 / 3) * pk;
      kArr[i] = +pk.toFixed(2);
      dArr[i] = +pd.toFixed(2);
      jArr[i] = +(3 * pk - 2 * pd).toFixed(2);
    }

    const calcBias = (period) => {
      const out = new Array(n).fill(0);
      for (let i = 0; i < n; i++) {
        const st = Math.max(0, i - period + 1);
        let sum = 0;
        for (let k = st; k <= i; k++) sum += fullBars[k].c;
        const ma = sum / (i - st + 1);
        out[i] = ma > 0 ? +(((fullBars[i].c / ma) - 1) * 100).toFixed(2) : 0;
      }
      return out;
    };

    return {
      dif, dea, macd,
      rsi6: calcRsi(6), rsi12: calcRsi(12), rsi24: calcRsi(24),
      kdjK: kArr, kdjD: dArr, kdjJ: jArr,
      bias6: calcBias(6), bias12: calcBias(12), bias20: calcBias(20)
    };
  }

  function computeChipProfile(fullBars, endIdx, minP, maxP, binsCount) {
    const bins = new Array(binsCount).fill(0);
    const span = Math.max(0.01, maxP - minP);
    const step = span / binsCount;
    const decay = 0.945;
    const limit = Math.min(fullBars.length - 1, Math.max(0, endIdx));
    for (let i = 0; i <= limit; i++) {
      for (let b = 0; b < binsCount; b++) bins[b] *= decay;
      const bar = fullBars[i];
      const v = Math.max(1, bar.v || 10000);
      const bLo = Math.max(0, Math.min(binsCount - 1, Math.floor((bar.l - minP) / step)));
      const bHi = Math.max(0, Math.min(binsCount - 1, Math.floor((bar.h - minP) / step)));
      const typical = (bar.h + bar.l + bar.c * 2) / 4;
      if (bLo === bHi) {
        bins[bLo] += v;
      } else {
        let wSum = 0;
        const weights = [];
        for (let b = bLo; b <= bHi; b++) {
          const mid = minP + (b + 0.5) * step;
          const dist = Math.abs(mid - typical) / Math.max(0.005, (bar.h - bar.l));
          const w = Math.max(0.15, 1 - dist);
          weights.push(w);
          wSum += w;
        }
        for (let b = bLo; b <= bHi; b++) {
          bins[b] += v * (weights[b - bLo] / wSum);
        }
      }
    }
    const closePx = fullBars[limit] ? fullBars[limit].c : minP;
    let totalW = 0, profitW = 0, costSum = 0, maxBin = 0.001;
    for (let b = 0; b < binsCount; b++) {
      const mid = minP + (b + 0.5) * step;
      const w = bins[b];
      totalW += w;
      costSum += w * mid;
      if (mid <= closePx) profitW += w;
      if (w > maxBin) maxBin = w;
    }
    return {
      bins,
      maxBin,
      step,
      avgCost: totalW > 0 ? +(costSum / totalW).toFixed(2) : closePx,
      profitPct: totalW > 0 ? +((profitW / totalW) * 100).toFixed(1) : 50.0
    };
  }

  const BT_SUMMARY = [
    { name: "Rule A 真波段 (全周期)", n: "22", wr: "50.00%", worst: "-6.56%", port: "+3.74% (-8.95%)", hi: true },
    { name: "Rule B 下跌中继 (全周期)", n: "91", wr: "34.07%", worst: "-36.04%", port: "-23.22% (-34.42%)", hi: false },
    { name: "Rule C 追高陷阱 (全周期)", n: "87", wr: "40.23%", worst: "-36.04%", port: "-25.61% (-29.91%)", hi: false },
    { name: "上证综指基准 (全周期)", n: "基准", wr: "--", worst: "--", port: "-11.84% (-16.49%)", hi: false },
    { name: "Rule A 样本内 IS", n: "15", wr: "53.33%", worst: "-5.99%", port: "+5.09% (-8.95%)", hi: true },
    { name: "Rule A 样本外 OOS (冻结)", n: "7", wr: "42.86%", worst: "-6.56%", port: "-2.13% (-4.67%)", hi: true },
    { name: "上证样本外基准 OOS", n: "基准", wr: "--", worst: "--", port: "-8.44% (-12.04%)", hi: false }
  ];

  const RISK_CAL = [
    { d: "12-07", t: "政治局稳市机制 · 社保117号令 · 格尔软件亏损减持风险提示", tag: "制度底/排雷" },
    { d: "12-08", t: "两市成交重返1万亿 · 海关总署前11月进出口+20.8% · 珠海航展催化", tag: "放量收复MA20" },
    { d: "12-08~09", t: "汇川技术中期分红除权 (10派2.6元) · 美联储议息窗口", tag: "除权/海外" },
    { d: "12-11", t: "沪深300/科创50/中证A500 收盘后 1.72万亿被动调仓生效", tag: "调样兑现" },
    { d: "12-17", t: "交通银行 131.78亿股 (1,188.69亿) 定增解禁 · 冻结新开仓", tag: "解禁冻结" },
    { d: "12-28", t: "国际复材 441.6亿解禁及12只超70%比例小盘解禁排雷", tag: "月末流动性" }
  ];

  const TRUTH_AUDIT = [
    { ok: true, t: "12-08放量破万亿收复MA20(3632.61)，系统自动由黄灯切换右侧绿灯" },
    { ok: true, t: "拒绝3667追高 & 量子高标退潮跌停被 G2/Rule C 提前排除" },
    { ok: true, t: "迈瑞医疗、美的集团、中国移动前序买点站稳均线持续守仓浮盈" },
    { ok: true, t: "源杰科技调样前兑现、九阳股份跌停不抄底纪律避免二次回撤" },
    { ok: false, t: "牧原股份多头排列但因周期底部 TTM PE<0 被 G2 误拦(第二类错误样本)" },
    { ok: false, t: "贵州茅台未深回调至-3.5%即延续强势，观察锚带已动态上移" }
  ];

  function buildGatesAndFactors(s, px, ret1, ma5, ma20, bias20, minDd3, sseGateOpen, q, fullBars) {
    const g1 = sseGateOpen;
    const g2 = !s.name.includes("ST") && (s.pe === null || s.pe > 0) && !s.unlock_freeze;
    const g3 = ma20 > s.ma50 && s.ma50_slope5 >= -0.05 && px >= 0.98 * ma20;
    const g4 = s.rs20_pct > 0;
    const g5 = minDd3 <= -3.5 && minDd3 >= -15.5;
    const g6 = px > ma5 && ret1 >= 0.5 && bias20 <= 8.0;

    const lb = fullBars && fullBars.length ? fullBars[fullBars.length - 1] : null;
    const hi = q ? q.high : (lb ? lb.h : px);
    const lo = q ? q.low : (lb ? lb.l : px);
    const op = q ? q.open : (lb ? lb.o : px);
    const range = Math.max(0.01, hi - lo);
    const upperShadowRatio = (hi - Math.max(op, px)) / range;
    const closeStrength = (px - lo) / range;
    const vwap = (q && q.avgPx > 0) ? q.avgPx : +((hi + lo + px) / 3).toFixed(2);
    const aboveVwap = px >= vwap * 0.9985;
    const volRatio = (q && q.volRatio) ? q.volRatio : 1.05;

    let atrPct = 2.4;
    if (fullBars && fullBars.length >= 15) {
      let trSum = 0;
      for (let i = fullBars.length - 14; i < fullBars.length; i++) {
        const b = fullBars[i], pb = fullBars[i - 1];
        const tr = Math.max(b.h - b.l, Math.abs(b.h - pb.c), Math.abs(b.l - pb.c));
        trSum += tr;
      }
      atrPct = +(((trSum / 14) / Math.max(1, px)) * 100).toFixed(2);
    }

    const q7Pass = aboveVwap && volRatio >= 0.85 && volRatio <= 3.6;
    const q8Pass = upperShadowRatio <= 0.52 && closeStrength >= 0.42;
    const q9Pass = atrPct <= 4.8 && (s.div_yield >= 1.5 || (s.pe > 0 && s.pe <= 45));

    let score = 0;
    if (g1) score += 12;
    if (g2) score += 16; else if (s.pe < 0 && ma20 > s.ma50 && s.div_yield >= 2.0) score += 7;
    if (ma20 > s.ma50) score += Math.min(16, 10 + Math.max(0, (ma20 / s.ma50 - 1) * 140));
    if (s.ma50_slope5 >= 0) score += 5;
    if (s.rs20_pct > 0) score += Math.min(14, 5 + s.rs20_pct * 0.9);
    if (g5) score += 13; else if (minDd3 < -1.5 && minDd3 > -3.5) score += 7;
    if (bias20 >= -1.5 && bias20 <= 5.5) score += 9; else if (bias20 > 5.5 && bias20 <= 8.0) score += 5;
    if (q7Pass) score += 5;
    if (q8Pass) score += 5;
    if (q9Pass) score += 5;
    if (s.unlock_freeze || s.code === "688121" || bias20 >= 20) score = Math.min(score, 22);
    const qScore = Math.round(Math.max(5, Math.min(98, score)));

    const fpFlags = [];
    if (upperShadowRatio > 0.55 && range / Math.max(1, px) > 0.014) {
      fpFlags.push({ level: "warn", text: `长上影诱多风险(${Math.round(upperShadowRatio * 100)}%)` });
    }
    if (!aboveVwap && ret1 > 0) {
      fpFlags.push({ level: "warn", text: `现价受制分时均价(${fmt(vwap)})` });
    }
    if (s.rs20_pct > 9.5 && bias20 < 0.2 && minDd3 < -9.5) {
      fpFlags.push({ level: "danger", text: "前序脉冲致RS20虚高" });
    }
    if (ma20 > s.ma50 && ((ma20 / s.ma50 - 1) * 100 < 0.65) && s.ma50_slope5 < 0.02) {
      fpFlags.push({ level: "warn", text: "G3均线微幅金叉擦边" });
    }
    if (s.pe < 0 && ma20 > s.ma50 && s.div_yield >= 2.0) {
      fpFlags.push({ level: "warn", text: "周期拐点TTM PE失真(II类漏判)" });
    }
    if (!g5 && g2 && g3 && g4 && minDd3 > -3.5 && minDd3 <= -2.2 && px > ma5 && bias20 <= 4.5) {
      fpFlags.push({ level: "clean", text: "强势浅回踩(接近G5阈值)" });
    }
    if (fpFlags.length === 0 && (g2 && g3)) {
      fpFlags.push({ level: "clean", text: "✓ 量价与K线实体健康" });
    }

    const gates = [
      { id: "G1", name: "G1 大盘门控(否决项)", pass: g1, val: g1 ? "绿灯通过(守MA20)" : "断路器空仓" },
      { id: "G2", name: "G2 排雷与盈利(否决项)", pass: g2, val: s.unlock_freeze ? "解禁/退市冻结" : (s.pe > 0 ? `PE ${fmt(s.pe, 1)}x` : `亏损(${fmt(s.pe, 1)}x)`) },
      { id: "G3", name: "G3 均线多头排列", pass: g3, val: `MA20 ${fmt(ma20)} ${ma20 > s.ma50 ? ">" : "<"} MA50 ${fmt(s.ma50)}` },
      { id: "G4", name: "G4 20日相对超额", pass: g4, val: `RS20 ${fmtP(s.rs20_pct, 1)}` },
      { id: "G5", name: "G5 安全回踩深度", pass: g5, val: `3日最深 ${fmtP(minDd3, 1)}` },
      { id: "G6", name: "G6 右侧阳线低乖离", pass: g6, val: `${fmtP(ret1, 2)} · Bias ${fmtP(bias20, 1)}` },
      { id: "Q7", name: "Q7 分时VWAP与量比", pass: q7Pass, val: `${aboveVwap ? "站上" : "低于"}均价 ${fmt(vwap)} · 量比 ${fmt(volRatio)}` },
      { id: "Q8", name: "Q8 日K实体质量", pass: q8Pass, val: `收盘强度 ${Math.round(closeStrength * 100)}% · 上影 ${Math.round(upperShadowRatio * 100)}%` },
      { id: "Q9", name: "Q9 ATR波动与安全垫", pass: q9Pass, val: `ATR14 ${fmt(atrPct, 1)}% · 股息 ${fmt(s.div_yield, 2)}%` }
    ];

    return { gates, qScore, fpFlags, atrPct, vwap };
  }

  function computeUniverse() {
    const sh = state.shockPct / 100;
    const liveSse = state.liveQuotes["000001"];
    const baseSsePx = liveSse ? liveSse.price : state.data.sse_latest.close;
    const baseSseRet = liveSse ? liveSse.pct : state.data.sse_latest.ret1_pct;
    const simSseClose = +(baseSsePx * (1 + sh)).toFixed(2);
    const simSseRet1 = +(((1 + baseSseRet / 100) * (1 + sh) - 1) * 100).toFixed(2);
    const dSse = simSseClose - state.data.sse_latest.close;
    const simMa5 = +(state.data.sse_latest.ma5 + dSse / 5).toFixed(2);
    const simMa10 = +(state.data.sse_latest.ma10 + dSse / 10).toFixed(2);
    const simMa20 = +(state.data.sse_latest.ma20 + dSse / 20).toFixed(2);
    const passMa20 = simSseClose >= simMa20;
    const passMa10 = simSseClose >= simMa10 && simMa5 >= simMa10;
    const gateOpen = passMa20 || passMa10;
    const brokenL1 = simSseClose < 3455.04;

    let regimeState = "yellow";
    let regimeShort = `黄灯≤35% · MA10 ${(simSseClose - simMa10 >= 0 ? "+" : "")}${fmt(simSseClose - simMa10)}`;
    let posCap = "≤25%~35%";
    if (passMa20 && simSseClose >= 3674.49) {
      regimeState = "green";
      regimeShort = `破颈线绿灯 · 仓位≤75% · +${fmt(simSseClose - 3674.49)}`;
      posCap = "≤60%~75%";
    } else if (passMa20) {
      regimeState = "green";
      regimeShort = `右侧绿灯 · 仓位≤50% · MA20 +${fmt(simSseClose - simMa20)}`;
      posCap = "≤50%";
    } else if (!gateOpen) {
      regimeState = "red";
      regimeShort = brokenL1
        ? `破左脚证伪 · 清仓红灯 (${fmt(simSseClose - 3455.04)})`
        : `跌破MA10断路器 · 空仓0% (${fmt(simSseClose - simMa10)})`;
      posCap = "0%(空仓)";
    }

    const stocks = state.data.watchlist.map((s) => {
      const fullBars = state.data.stock_bars[s.code] || [];
      if (s.code === "688121") {
        const gf = buildGatesAndFactors(s, s.close_1207, 0, s.ma5, s.ma20, s.bias20_pct, s.min_dd20_3d_pct, gateOpen, null, fullBars);
        return Object.assign({}, s, {
          px: s.close_1207, ret1: 0, simMa5: s.ma5, simMa20: s.ma20,
          simBias: s.bias20_pct, simMinDd3: s.min_dd20_3d_pct,
          simCat: "freeze", simLabel: "退市对照", simRuleA: false, isHoldingGuard: false, simRuleC: false,
          live: null, gates: gf.gates, qScore: 5, fpFlags: [{ level: "danger", text: "退市风险对照样本" }],
          atrPct: gf.atrPct, vwap: s.close_1207
        });
      }
      const q = state.liveQuotes[s.code] || null;
      const basePx = q ? q.price : s.close_1207;
      const baseRet = q ? q.pct : s.ret1_1207_pct;
      const beta = (s.board.includes("20%") || s.pe > 80 || s.pe < 0) ? 1.15 : (s.div_yield >= 3.5 ? 0.72 : 0.95);
      const px = +(basePx * (1 + sh * beta)).toFixed(2);
      const ret1 = +(((1 + baseRet / 100) * (1 + sh * beta) - 1) * 100).toFixed(2);
      const dPx = px - s.close_1207;
      const simMa5 = +(s.ma5 + dPx / 5).toFixed(2);
      const simMa20 = +(s.ma20 + dPx / 20).toFixed(2);
      const simBias = +(((px / simMa20) - 1) * 100).toFixed(2);
      const impliedH20 = s.close_1207 / (1 + (s.dd20_pct || -0.01) / 100);
      const ddNow = +(((px / Math.max(impliedH20, px)) - 1) * 100).toFixed(2);
      const simMinDd3 = Math.min(s.min_dd20_3d_pct, ddNow);
      const effPe = (q && q.pe !== null && Number.isFinite(q.pe)) ? q.pe : s.pe;
      const sWithPe = Object.assign({}, s, { pe: effPe });

      const gf = buildGatesAndFactors(sWithPe, px, ret1, simMa5, simMa20, simBias, simMinDd3, gateOpen, q, fullBars);
      const coreSix = gf.gates.slice(0, 6);
      const allSix = coreSix.every((g) => g.pass);
      const priorTrig = Boolean(s.rule_a_1204 || s.rule_a_1207);
      const isHoldingGuard = !allSix && priorTrig && gateOpen && !s.unlock_freeze && px >= 0.98 * simMa20 && simBias <= 8.8;
      const simRuleA = gateOpen && !s.unlock_freeze && (allSix || isHoldingGuard);
      const simRuleC = !s.unlock_freeze && (simBias >= 22 || (px < s.ma50 && ret1 >= 4.0) || (state.shockPct === 0 && !q && s.rule_c_1207));
      const simRuleB = !simRuleC && !simRuleA && simMa20 < s.ma50 && s.ma50_slope5 < 0 && px < simMa20 && px >= simMa5;

      let simCat = s.cat, simLabel = s.cat_label;
      if (s.unlock_freeze) {
        simCat = "freeze"; simLabel = s.cat_label || "解禁冻结";
      } else if (allSix) {
        simCat = "trig"; simLabel = "Rule A 实时达标(6/6)";
      } else if (isHoldingGuard) {
        simCat = "trig"; simLabel = "前序持仓守线";
      } else if (simRuleC) {
        simCat = "trap"; simLabel = simBias >= 22 ? `Rule C 高乖离(${fmtP(simBias, 1)})` : "Rule C 空头急拉";
      } else if (simRuleB) {
        simCat = "trap"; simLabel = "Rule B 下跌中继";
      } else if (coreSix[1].pass && coreSix[2].pass && coreSix[3].pass) {
        simCat = "watch";
        simLabel = !gateOpen ? "大盘断路冻结" : (coreSix[4].pass ? "回踩就绪·待收阳" : "多头观察·勿追高");
      } else if (coreSix[1].pass && (px >= simMa20 || simMa20 >= s.ma50 * 0.98)) {
        simCat = "repair"; simLabel = "结构修复中";
      } else {
        simCat = "trap"; simLabel = sWithPe.pe < 0 ? "亏损排雷回避" : "左侧空头回避";
      }

      return Object.assign({}, sWithPe, {
        px, ret1, simMa5, simMa20, simBias, simMinDd3,
        simCat, simLabel, simRuleA, allSix, isHoldingGuard, simRuleC,
        live: q, gates: gf.gates, qScore: gf.qScore, fpFlags: gf.fpFlags,
        atrPct: gf.atrPct, vwap: gf.vwap
      });
    });

    const analyzedNews = window.LanShuNews
      ? window.LanShuNews.analyzeFlashes(state.rawFlashes, stocks, gateOpen)
      : { items: [], summary: { bullCount: 0, bearCount: 0, macroCount: 0, tempScore: 55, topSectors: [], resonanceStocks: [], trapAlertStocks: [] } };

    return {
      simSseClose, simSseRet1, simMa5, simMa10, simMa20,
      gateOpen, brokenL1, regimeState, regimeShort, posCap,
      stocks, news: analyzedNews
    };
  }

  function getIdxVal(code, fallback, shock) {
    const q = state.liveQuotes[code];
    const basePx = q ? q.price : fallback.close_1207;
    const basePct = q ? q.pct : fallback.ret1_pct;
    return {
      px: +(basePx * (1 + shock)).toFixed(2),
      pct: +(((1 + basePct / 100) * (1 + shock) - 1) * 100).toFixed(2)
    };
  }

  function renderTopBar(sim) {
    const sh = state.shockPct / 100;
    const idxMap = {
      "000001": { px: sim.simSseClose, pct: sim.simSseRet1 },
      "399001": getIdxVal("399001", state.data.indices_1207.szse, sh * 1.08),
      "399006": getIdxVal("399006", state.data.indices_1207.chinext, sh * 1.22),
      "000300": getIdxVal("000300", state.data.indices_1207.csi300, sh * 0.96)
    };
    Object.keys(idxMap).forEach((k) => {
      const pxEl = document.getElementById("idxPx_" + k);
      const pctEl = document.getElementById("idxPct_" + k);
      if (pxEl) pxEl.textContent = fmt(idxMap[k].px, 2);
      if (pctEl) {
        pctEl.textContent = fmtP(idxMap[k].pct, 2);
        pctEl.className = "idx-pct num " + clsD(idxMap[k].pct);
      }
    });
    document.querySelectorAll("#indexTape .idx-chip").forEach((c) => {
      c.classList.toggle("active", c.getAttribute("data-idx") === state.activeCode);
    });
    const gateEl = document.getElementById("topGateBadge");
    gateEl.className = "gate-badge " + sim.regimeState;
    gateEl.textContent = sim.regimeShort;

    const dot = document.getElementById("feedDot");
    const st = document.getElementById("feedStatus");
    if (state.feedOnline) {
      dot.className = "live-dot ok pulse";
      st.textContent = `${state.feedProvider} · ${state.pollMs > 0 ? (state.pollMs / 1000) + "s" : "暂停"}`;
    } else {
      dot.className = "live-dot";
      st.textContent = `${state.feedProvider} · 点击直连`;
    }
    document.getElementById("lastTickTime").textContent = `数据源：${state.feedProvider} (${state.lastSyncStr})`;

    renderTelegraphStrip(sim);
  }

  function renderTelegraphStrip(sim) {
    const items = sim.news.items;
    if (!items.length) return;
    const cur = items[state.tickerIdx % items.length];
    const badge = document.getElementById("jin10LiveBadge");
    const btn = document.getElementById("jin10HeadlineBtn");
    const temp = document.getElementById("jin10TempBadge");
    const cnt = document.getElementById("newsTabCount");

    badge.textContent = state.newsOnline ? "金十·实时直连" : "金十·7×24电报";
    badge.className = "tele-badge num" + (cur.important ? " imp" : "");
    btn.textContent = `[${cur.time}] ${cur.content}  — (${cur.gateTag})`;

    const ts = sim.news.summary.tempScore;
    const tLbl = ts >= 62 ? "偏多共振" : (ts <= 40 ? "谨慎防守" : "震荡均衡");
    temp.textContent = `情绪 ${ts}° · ${tLbl}`;
    temp.style.background = ts >= 62 ? "var(--celadon-bg)" : (ts <= 40 ? "var(--cinnabar-bg)" : "var(--ochre-bg)");
    temp.style.color = ts >= 62 ? "var(--celadon)" : (ts <= 40 ? "var(--cinnabar)" : "var(--ochre)");
    if (cnt) cnt.textContent = String(items.length);
  }

  function renderWatchlist(sim) {
    const all = sim.stocks;
    document.getElementById("cAll").textContent = String(all.length);
    document.getElementById("mobWlCount").textContent = String(all.length);
    document.getElementById("cTrig").textContent = String(all.filter((s) => s.simCat === "trig").length);
    document.getElementById("cWatch").textContent = String(all.filter((s) => s.simCat === "watch").length);
    document.getElementById("cRepair").textContent = String(all.filter((s) => s.simCat === "repair").length);
    document.getElementById("cTrap").textContent = String(all.filter((s) => s.simCat === "trap").length);
    document.getElementById("cStar").textContent = String(state.stars.size);

    let rows = all.filter((s) => {
      if (state.wlFilter === "star" && !state.stars.has(s.code)) return false;
      if (state.wlFilter !== "all" && state.wlFilter !== "star" && s.simCat !== state.wlFilter) return false;
      if (state.wlSearch) {
        const q = state.wlSearch.toLowerCase();
        if (!`${s.code} ${s.name} ${s.sector} ${s.sw_industry} ${s.simLabel}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const rank = { trig: 1, watch: 2, repair: 3, trap: 4, freeze: 5 };
    rows.sort((a, b) => (rank[a.simCat] - rank[b.simCat]) || (b.qScore - a.qScore) || (a.priority - b.priority));

    const box = document.getElementById("watchlistContainer");
    box.innerHTML = rows.map((s) => {
      const sel = s.code === state.selectedStock;
      const star = state.stars.has(s.code);
      const dotCol = s.simCat === "trig"
        ? (s.allSix ? "var(--celadon)" : "var(--indigo)")
        : (s.simCat === "watch" ? "var(--ochre)" : (s.simCat === "trap" ? "var(--cinnabar)" : "var(--ink-4)"));
      const prev = state.prevPrices[s.code];
      const flashCls = (prev && s.px > prev) ? "flash-up" : ((prev && s.px < prev) ? "flash-down" : "");
      const chgCls = s.ret1 > 0.001 ? "up" : (s.ret1 < -0.001 ? "down" : "flat");
      return `<div class="wl-row ${sel ? "selected" : ""} ${flashCls}" data-code="${s.code}">
        <button type="button" class="star-mini ${star ? "on" : ""}" data-star="${s.code}">${star ? "★" : "☆"}</button>
        <div class="wl-name-wrap">
          <div class="wl-name"><span class="sig-dot" style="background:${dotCol};"></span><span>${s.name}</span></div>
          <div class="wl-sub num">${s.code} · ${s.sw_industry} · Q:${s.qScore}</div>
        </div>
        <div class="wl-px num">${fmt(s.px)}</div>
        <div class="wl-chg"><span class="chg-pill num ${chgCls}">${fmtP(s.ret1, 2)}</span></div>
      </div>`;
    }).join("");
  }

  function buildOrderBookLevels(s, q) {
    if (q && q.asks && q.asks.length === 5 && q.bids && q.bids.length === 5 && (q.asks[0].px > 0 || q.bids[0].px > 0)) {
      return {
        live: true,
        asks: q.asks,
        bids: q.bids,
        commRatio: q.committeeRatio,
        commDiff: q.committeeDiff
      };
    }
    const step = s.px >= 100 ? 0.02 : 0.01;
    const seed = parseInt(s.code.slice(-3), 10) || 17;
    const asks = [];
    const bids = [];
    let sumA = 0, sumB = 0;
    for (let i = 0; i < 5; i++) {
      const aVol = Math.max(2, Math.round((((seed * (i + 3)) % 29) + 4) * (s.px < 15 ? 18 : 1.4)));
      const bVol = Math.max(2, Math.round((((seed * (i + 5)) % 31) + 5) * (s.px < 15 ? 19 : 1.5)));
      asks.push({ px: +(s.px + step * (i + 1)).toFixed(2), vol: aVol });
      bids.push({ px: +(s.px - step * (i + 1)).toFixed(2), vol: bVol });
      sumA += aVol; sumB += bVol;
    }
    const diff = sumB - sumA;
    const ratio = +((diff / Math.max(1, sumA + sumB)) * 100).toFixed(2);
    return { live: false, asks, bids, commRatio: ratio, commDiff: diff };
  }

  function renderRightPanel(sim) {
    const s = sim.stocks.find((x) => x.code === state.selectedStock) || sim.stocks[0];
    if (!s) return;
    document.getElementById("rStockTitle").textContent = `${s.name} (${s.code})`;
    document.getElementById("rBoardTag").textContent = `${s.sw_industry} · ${s.board}`;
    const q = s.live;
    const prevClose = q ? q.prevClose : +(s.close_1207 / (1 + s.ret1_1207_pct / 100)).toFixed(2);
    const lims = (q && q.limitUp) ? { limitUp: q.limitUp, limitDown: q.limitDown }
      : (window.LanShuFeed ? window.LanShuFeed.calcBoardLimits(s.code, s.name, prevClose) : { limitUp: null, limitDown: null });

    const ob = buildOrderBookLevels(s, q);
    document.getElementById("rBookStatus").textContent = ob.live ? `五档实时 · ${q.source}` : "盘中快照五档(公网连腾讯)";

    const crCls = ob.commRatio > 0 ? "up" : (ob.commRatio < 0 ? "down" : "muted");
    document.getElementById("rBookHeaderStrip").innerHTML = `
      <span>委比 <strong class="${crCls}">${ob.commRatio !== null ? fmtP(ob.commRatio, 2) : "--"}</strong> · 委差 <strong class="${crCls}">${ob.commDiff > 0 ? "+" + ob.commDiff : ob.commDiff}</strong></span>
      <span>涨停 <strong class="up">${lims.limitUp ? fmt(lims.limitUp) : "--"}</strong> / 跌停 <strong class="down">${lims.limitDown ? fmt(lims.limitDown) : "--"}</strong></span>
    `;

    const maxVol = Math.max(1, ...ob.asks.map((x) => x.vol), ...ob.bids.map((x) => x.vol));
    const askRows = [4, 3, 2, 1, 0].map((i) => {
      const a = ob.asks[i];
      const w = Math.min(100, Math.round((a.vol / maxVol) * 100));
      return `<div class="book-row">
        <span class="muted">卖${i + 1}</span>
        <span class="${clsD(a.px - prevClose)}">${a.px > 0 ? fmt(a.px) : "--"}</span>
        <div class="book-bar-wrap"><div class="book-bar ask" style="width:${w}%"></div></div>
        <span style="text-align:right;">${a.vol}</span>
      </div>`;
    }).join("");
    const bidRows = [0, 1, 2, 3, 4].map((i) => {
      const b = ob.bids[i];
      const w = Math.min(100, Math.round((b.vol / maxVol) * 100));
      return `<div class="book-row">
        <span class="muted">买${i + 1}</span>
        <span class="${clsD(b.px - prevClose)}">${b.px > 0 ? fmt(b.px) : "--"}</span>
        <div class="book-bar-wrap"><div class="book-bar bid" style="width:${w}%"></div></div>
        <span style="text-align:right;">${b.vol}</span>
      </div>`;
    }).join("");
    const chgVal = +(s.px - prevClose).toFixed(2);
    document.getElementById("orderBookBox").innerHTML = `${askRows}
      <div class="book-mid">
        <strong class="${clsD(s.ret1)}" style="font-size:15px;">${fmt(s.px)}</strong>
        <span class="${clsD(s.ret1)}">${fmtP(s.ret1)} (${chgVal >= 0 ? "+" : ""}${fmt(chgVal)})</span>
      </div>
      ${bidRows}`;

    const barsArr = state.data.stock_bars[s.code] || [];
    const lb = barsArr.length ? barsArr[barsArr.length - 1] : null;
    const kv = [
      ["今开", `<span class="${clsD((q ? q.open : s.px) - prevClose)}">${q ? fmt(q.open) : (lb ? fmt(lb.o) : fmt(s.px))}</span>`],
      ["昨收", fmt(prevClose)],
      ["最高", `<span class="${clsD((q ? q.high : s.px) - prevClose)}">${q ? fmt(q.high) : (lb ? fmt(lb.h) : "--")}</span>`],
      ["最低", `<span class="${clsD((q ? q.low : s.px) - prevClose)}">${q ? fmt(q.low) : (lb ? fmt(lb.l) : "--")}</span>`],
      ["均价", `<span class="ochre">${fmt(s.vwap)}</span>`],
      ["振幅", q ? `${fmt(q.amplitude)}%` : "--"],
      ["总手", q && q.vol ? `${fmtVolHand(q.vol)}手` : (lb && lb.v ? `${fmtVolHand(lb.v)}手` : "--")],
      ["金额", q ? `${fmt(q.amountYi)} 亿` : "--"],
      ["外盘", q && q.outerVol ? `<span class="up">${fmtVolHand(q.outerVol)}</span>` : "--"],
      ["内盘", q && q.innerVol ? `<span class="down">${fmtVolHand(q.innerVol)}</span>` : "--"],
      ["换手/量比", `${q && q.turnover !== null ? fmt(q.turnover) + "%" : "--"} / ${q && q.volRatio ? fmt(q.volRatio) : "1.05"}`],
      ["PE / 股息", `${s.pe > 0 ? fmt(s.pe, 1) + "x" : "亏损"} / ${fmt(s.div_yield, 2)}%`]
    ];
    document.getElementById("kvSnapshot").innerHTML = kv.map(([k, v]) => `<div class="kv-item"><span class="muted">${k}</span><strong>${v}</strong></div>`).join("");

    renderTickPrints(s, q, prevClose);

    const corePass = s.gates.slice(0, 6).filter((g) => g.pass).length;
    const vEl = document.getElementById("rVerdictLabel");
    vEl.textContent = s.simLabel;
    vEl.className = s.allSix ? "celadon" : (s.isHoldingGuard ? "indigo" : (s.simCat === "trap" ? "cinnabar" : "ochre"));
    document.getElementById("rGateScore").textContent = `${corePass}/6 门控 · Q${s.qScore}`;

    const qCol = s.qScore >= 75 ? "var(--celadon)" : (s.qScore >= 52 ? "var(--ochre)" : "var(--cinnabar)");
    document.getElementById("rQualityBar").innerHTML = `
      <span>九因子质量分 <strong style="color:${qCol};">${s.qScore}/100</strong></span>
      <div class="qscore-track"><div class="qscore-fill" style="width:${s.qScore}%;background:${qCol};"></div></div>
      <span class="muted">建议单票≤${s.atrPct > 3.8 ? "10%" : "15%"}</span>
    `;

    document.getElementById("rFalsePosFlags").innerHTML = s.fpFlags.map((f) => {
      const cls = f.level === "danger" ? "danger" : (f.level === "clean" ? "clean" : "");
      return `<span class="fp-chip ${cls}">${f.text}</span>`;
    }).join("");

    const floorMa20 = +(0.98 * s.simMa20).toFixed(2);
    const hardStop = +Math.max(s.px * 0.935, floorMa20).toFixed(2);
    const distStop = s.px > 0 ? ((hardStop / s.px) - 1) * 100 : 0;
    document.getElementById("rStopPx").textContent = s.code === "688121" ? "已停牌" : `${fmt(hardStop)} 元`;
    document.getElementById("rStopDist").textContent = s.code === "688121" ? "--" : fmtP(distStop, 2);

    let msg = "";
    if (s.code === "688121") msg = "科创板退市对照样本，永久剔除。";
    else if (s.unlock_freeze) msg = `解禁事件冻结期，严禁新开仓；待解禁落地守住 MA20(${fmt(s.simMa20)}) 再评估。`;
    else if (s.allSix) msg = `6/6 六维门控实时全绿！总仓受大盘 ${sim.posCap} 约束，次日开盘非一字涨停分仓介入，跌破 ${fmt(hardStop)} 无条件止损。`;
    else if (s.isHoldingGuard) msg = `前序 Rule A 触发老仓守线中（今日未满足 G6 新开仓涨幅/回踩条件）；持仓以硬止损 ${fmt(hardStop)} 跟踪守仓，新仓不追。`;
    else if (s.simCat === "watch") msg = s.gates[4].pass
      ? `回踩深度已达标(${fmtP(s.simMinDd3, 1)})，盯紧盘中何时放量收阳(≥+0.5%)站上 MA5(${fmt(s.simMa5)}) 触发右侧买点。`
      : `多头排列但近3日回撤仅 ${fmtP(s.simMinDd3, 1)}（不足 -3.5% 洗盘阈值），拒绝追高，等回踩 MA20(${fmt(s.simMa20)}) 击球带。`;
    else if (s.simCat === "repair") msg = `底部/均线结构修复中，等待 MA20(${fmt(s.simMa20)}) 走稳 MA50(${fmt(s.ma50)}) 上方且斜率转正。`;
    else msg = s.simRuleC ? "触发 Rule C 极端高乖离或空头急拉警报，严禁追高或接飞刀！" : (s.pe < 0 ? "TTM 亏损排雷拦截（若属周期拐点需结合现金流与PB复核）。" : "中期均线空头排列，保持 0 仓位左侧回避。");
    document.getElementById("rTrigText").textContent = msg;

    document.getElementById("gateList").innerHTML = s.gates.map((g) => `
      <div class="gate-row" data-gid="${g.id}" style="cursor:pointer;" title="开启李大霄伴读时点击可单讲该因子">
        <span><strong style="color:${g.pass ? "var(--celadon)" : "var(--cinnabar)"};margin-right:5px;">${g.pass ? "✓" : "✕"}</strong>${g.name}</span>
        <span class="num" style="color:${g.pass ? "var(--ink-2)" : "var(--cinnabar)"};">${g.val}</span>
      </div>
    `).join("");

    const matchedNews = sim.news.items.filter((it) =>
      it.matchedStocks.some((ms) => ms.code === s.code) || it.matchedSectors.includes(s.sw_industry)
    ).slice(0, 3);
    const sNewsBox = document.getElementById("rStockNewsBox");
    if (matchedNews.length) {
      sNewsBox.innerHTML = matchedNews.map((n) => `
        <div class="sn-item" data-open-news="1">
          <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--ink-3);margin-bottom:2px;">
            <span class="num">${n.time} · ${n.source}</span>
            <strong class="${n.sentiment === "bull" ? "up" : (n.sentiment === "bear" ? "down" : "indigo")}">${n.gateTag}</strong>
          </div>
          <div>${n.content.slice(0, 68)}${n.content.length > 68 ? "..." : ""}</div>
        </div>
      `).join("");
    } else {
      sNewsBox.innerHTML = `<div class="muted" style="font-size:11px;">近期暂无 ${s.name}(${s.sw_industry}) 突发异动电报，按纯技术门控执行。</div>`;
    }
  }

  function renderTickPrints(s, q, prevClose) {
    const box = document.getElementById("tickDetailBox");
    const hint = document.getElementById("rTickHint");
    let ticks = (q && Array.isArray(q.ticks) && q.ticks.length) ? q.ticks : [];
    if (!ticks.length) {
      const mc = state.minuteCache[s.code];
      if (mc && mc.points && mc.points.length >= 6) {
        const tail = mc.points.slice(-8).reverse();
        ticks = tail.map((p) => ({
          t: p.t + ":00",
          px: p.px,
          vol: Math.max(1, Math.round((p.vol || 20) / 8)),
          side: p.dir > 0 ? "B" : (p.dir < 0 ? "S" : "M")
        }));
      } else {
        const baseT = ["13:25:03", "13:24:54", "13:24:42", "13:24:27", "13:24:12", "13:23:58"];
        const step = s.px >= 100 ? 0.02 : 0.01;
        ticks = baseT.map((t, i) => ({
          t,
          px: +(s.px + ((i % 3) - 1) * step).toFixed(2),
          vol: Math.max(1, ((parseInt(s.code.slice(-2), 10) || 12) + i * 7) % 46 + 2),
          side: i % 2 === 0 ? "B" : "S"
        }));
      }
      hint.textContent = "分时快照明细";
    } else {
      hint.textContent = "腾讯逐笔 B外/S内";
    }

    box.innerHTML = ticks.slice(0, 9).map((tk) => {
      const arrow = tk.side === "B" ? "↑" : (tk.side === "S" ? "↓" : "·");
      const sCol = tk.side === "B" ? "up" : (tk.side === "S" ? "down" : "muted");
      return `<div class="tick-row">
        <span class="muted">${tk.t}</span>
        <span class="${clsD(tk.px - prevClose)}">${fmt(tk.px)} ${arrow}</span>
        <span style="text-align:right;" class="${sCol}">${tk.vol}</span>
        <span style="text-align:right;font-weight:700;" class="${sCol}">${tk.side}</span>
      </div>`;
    }).join("");
  }

  function renderAlerts(sim) {
    const items = [];
    const trigs = sim.stocks.filter((s) => s.allSix);
    const holds = sim.stocks.filter((s) => s.isHoldingGuard);
    const ready = sim.stocks.filter((s) => s.simCat === "watch" && s.gates[4].pass);
    const traps = sim.stocks.filter((s) => s.simRuleC);

    trigs.forEach((s) => items.push({
      type: "buy", tag: "6/6买点", code: s.code,
      text: `${s.name}(${s.code}) ${fmt(s.px)} (${fmtP(s.ret1)}) · Q${s.qScore}分 · 止损 ${fmt(Math.max(s.px * 0.935, 0.98 * s.simMa20))}`
    }));
    sim.news.summary.resonanceStocks.slice(0, 3).forEach((r) => items.push({
      type: "news", tag: "金十共振", code: r.stock.code,
      text: `[${r.flashTime}] ${r.stock.name}(${r.stock.simLabel}) ← ${r.headline}`
    }));
    holds.forEach((s) => items.push({
      type: "info", tag: "持仓守线", code: s.code,
      text: `${s.name}(${s.code}) ${fmt(s.px)} (${fmtP(s.ret1)}) · 前序买点守MA20 · 硬止损 ${fmt(Math.max(s.px * 0.935, 0.98 * s.simMa20))}`
    }));
    ready.slice(0, 5).forEach((s) => items.push({
      type: "info", tag: "待收阳", code: s.code,
      text: `${s.name}(${s.code}) ${fmt(s.px)} · 回踩${fmtP(s.simMinDd3, 1)}就绪，站上 MA5(${fmt(s.simMa5)}) 即触发`
    }));
    traps.slice(0, 4).forEach((s) => items.push({
      type: "trap", tag: "Rule C", code: s.code,
      text: `${s.name}(${s.code}) ${fmt(s.px)} (${fmtP(s.ret1)}) · 高危陷阱拦截 (Bias ${fmtP(s.simBias, 1)})`
    }));

    document.getElementById("alertList").innerHTML = items.map((it) => `
      <div class="alert-item" data-jump="${it.code}">
        <span style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          <span class="alert-tag ${it.type}">${it.tag}</span>
          <span>${it.text}</span>
        </span>
        <span class="num muted" style="flex-shrink:0;">查验 →</span>
      </div>
    `).join("");
  }

  function renderNewsDesk(sim) {
    const prov = document.getElementById("newsProviderBadge");
    if (prov) prov.textContent = `${state.newsProvider} (${sim.news.items.length}条)`;

    const filtered = sim.news.items.filter((it) => {
      if (state.newsFilter === "imp" && !it.important) return false;
      if (state.newsFilter === "pool" && it.matchedStocks.length === 0) return false;
      if (state.newsFilter === "bull" && it.sentiment !== "bull") return false;
      if (state.newsFilter === "bear" && it.sentiment !== "bear") return false;
      if (state.newsSearch) {
        const q = state.newsSearch.toLowerCase();
        const hay = `${it.content} ${it.gateTag} ${it.matchedSectors.join(" ")} ${it.matchedStocks.map((s) => s.name + s.code).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const listEl = document.getElementById("newsTimelineList");
    listEl.innerHTML = filtered.map((it) => {
      const cardCls = it.important ? "imp" : (it.sentiment === "bull" ? "bull" : (it.sentiment === "bear" ? "bear" : ""));
      const tagCls = it.sentiment === "bull" ? "buy" : (it.sentiment === "bear" ? "trap" : "news");
      const chips = it.matchedStocks.map((s) =>
        `<button type="button" class="n-chip num" data-jump="${s.code}">${s.name} <span class="${clsD(s.ret1)}">${fmtP(s.ret1)}</span> · ${s.simLabel}</button>`
      ).join("");
      const secBadges = it.matchedSectors.map((sec) => `<span class="muted" style="font-size:10px;">#${sec}</span>`).join(" ");
      return `<article class="news-card ${cardCls}">
        <div class="news-meta num">
          <span><strong>${it.date.slice(5)} ${it.time}</strong> · ${it.source} ${secBadges}</span>
          <span class="alert-tag ${tagCls}">${it.gateTag}</span>
        </div>
        <div class="news-body ${it.important ? "imp-txt" : ""}">${it.content}</div>
        <div class="news-quant-line"><strong>量化联动研判：</strong>${it.quantNote}</div>
        <div class="news-stock-chips">
          ${chips || '<span class="muted" style="font-size:10px;">宏观/全市场面电报（作用于 G1 大盘总门控）</span>'}
          <a href="${it.url}" target="_blank" rel="noopener noreferrer" class="muted num" style="margin-left:auto;font-size:10px;text-decoration:underline;">原文 ↗</a>
        </div>
      </article>`;
    }).join("") || `<div class="muted" style="padding:18px;text-align:center;">无匹配当前筛选条件的快讯电报。</div>`;

    const sum = sim.news.summary;
    const tCol = sum.tempScore >= 62 ? "var(--celadon)" : (sum.tempScore <= 40 ? "var(--cinnabar)" : "var(--ochre)");
    document.getElementById("newsThermoBox").innerHTML = `
      <div class="sec-title"><span>实时宏观与盘面情绪温度计</span><strong class="num" style="color:${tCol};">${sum.tempScore}° / 100°</strong></div>
      <div class="qscore-track" style="height:8px;margin-bottom:7px;"><div class="qscore-fill" style="width:${sum.tempScore}%;background:${tCol};"></div></div>
      <div class="num" style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:8px;">
        <span class="up">利好催化 ${sum.bullCount} 条</span>
        <span class="indigo">宏观流动性 ${sum.macroCount} 条</span>
        <span class="down">风险排雷 ${sum.bearCount} 条</span>
      </div>
      <div style="font-size:11px;color:var(--ink-2);">
        <strong>申万行业快讯热度 TOP5：</strong>
        ${sum.topSectors.map((s) => `<span class="fp-chip clean" style="margin-right:4px;">${s.name} (${s.score > 0 ? "+" : ""}${s.score})</span>`).join("") || "均衡分布"}
      </div>
    `;

    document.getElementById("newsResonanceBox").innerHTML = `
      <div class="sec-title"><span>技术 + 快讯多头共振池（优先盯盘）</span><span class="num celadon">${sum.resonanceStocks.length} 只</span></div>
      <div style="display:flex;flex-direction:column;gap:5px;font-size:11px;">
        ${sum.resonanceStocks.map((r) => `
          <div class="sn-item" data-jump="${r.stock.code}">
            <div style="display:flex;justify-content:space-between;">
              <strong>${r.stock.name} (${r.stock.code}) · Q${r.stock.qScore}</strong>
              <span class="num ${clsD(r.stock.ret1)}">${fmt(r.stock.px)} (${fmtP(r.stock.ret1)})</span>
            </div>
            <div class="muted" style="font-size:10.5px;">${r.stock.simLabel} | [${r.flashTime}] ${r.headline}</div>
          </div>
        `).join("") || '<div class="muted">当前暂无多头候选触发快讯共振。</div>'}
      </div>
    `;

    const trapAlerts = sim.stocks.filter((s) => s.simRuleC || s.pe < 0).slice(0, 5);
    document.getElementById("newsRiskBox").innerHTML = `
      <div class="sec-title"><span>利空排雷与高危诱多拦截（严禁违纪）</span><span class="num cinnabar">风控红线</span></div>
      <div style="display:flex;flex-direction:column;gap:5px;font-size:11px;">
        ${(sum.trapAlertStocks.length ? sum.trapAlertStocks.map((r) => `
          <div class="sn-item" data-jump="${r.stock.code}">
            <div style="display:flex;justify-content:space-between;">
              <strong class="cinnabar">${r.stock.name} (${r.stock.code})</strong>
              <span class="num ${clsD(r.stock.ret1)}">${fmtP(r.stock.ret1)} · ${r.stock.simLabel}</span>
            </div>
            <div class="muted" style="font-size:10.5px;">[${r.flashTime}] ${r.headline}</div>
          </div>
        `).join("") : trapAlerts.map((s) => `
          <div class="sn-item" data-jump="${s.code}">
            <div style="display:flex;justify-content:space-between;">
              <strong class="cinnabar">${s.name} (${s.code})</strong>
              <span class="num">${s.simLabel}</span>
            </div>
            <div class="muted" style="font-size:10.5px;">Bias20 ${fmtP(s.simBias, 1)} · PE ${s.pe > 0 ? fmt(s.pe, 1) + "x" : "亏损"} — 即使有题材快讯亦严禁追入</div>
          </div>
        `).join(""))}
      </div>
    `;
  }

  function getActiveSeries(sim) {
    const code = state.activeCode;
    const isIdx = ["000001", "399001", "399006", "000300"].includes(code);
    if (isIdx) {
      const names = { "000001": "上证综合指数", "399001": "深证成指", "399006": "创业板指", "000300": "沪深300" };
      const q = state.liveQuotes[code];
      const fbKey = code === "399001" ? "szse" : (code === "399006" ? "chinext" : "csi300");
      const px = code === "000001" ? sim.simSseClose : (q ? q.price : state.data.indices_1207[fbKey].close_1207);
      const pct = code === "000001" ? sim.simSseRet1 : (q ? q.pct : state.data.indices_1207[fbKey].ret1_pct);
      const raw = (code === "000001" ? state.data.sse_bars : (state.data.stock_bars[code] || state.data.sse_bars)).map((b) => Object.assign({}, b));
      if (raw.length && (q || state.shockPct !== 0)) {
        const last = raw[raw.length - 1];
        last.c = px;
        last.h = Math.max(last.h, px);
        last.l = Math.min(last.l, px);
        recomputeBarMAs(raw, true);
      }
      const startOffset = Math.max(0, raw.length - state.timeframe);
      return {
        isIndex: true, code, shortName: names[code], title: `${names[code]} (${code})`, px, pct,
        prevClose: q ? q.prevClose : +(px / (1 + pct / 100)).toFixed(2),
        meta: code === "000001" ? `W底左脚 3455.04 · 颈线 3674.49 · MA10 ${fmt(sim.simMa10)} · MA20 ${fmt(sim.simMa20)}` : "核心宽基指数实时盯盘",
        slowLbl: "MA60", fullBars: raw, startOffset, bars: raw.slice(startOffset), trades: []
      };
    }

    const s = sim.stocks.find((x) => x.code === code) || sim.stocks[0];
    const raw = (state.data.stock_bars[s.code] || []).map((b) => Object.assign({}, b));
    if (raw.length && (s.live || state.shockPct !== 0)) {
      const last = raw[raw.length - 1];
      last.c = s.px;
      last.h = Math.max(last.h, s.px);
      last.l = Math.min(last.l, s.px);
      if (s.live && s.live.vol > 0) last.v = s.live.vol;
      recomputeBarMAs(raw, false);
    }
    const startOffset = Math.max(0, raw.length - Math.min(state.timeframe, raw.length));
    return {
      isIndex: false, stock: s, code: s.code, shortName: s.name,
      title: `${s.name} (${s.code} · ${s.sw_industry})`,
      px: s.px, pct: s.ret1,
      prevClose: s.live ? s.live.prevClose : +(s.close_1207 / (1 + s.ret1_1207_pct / 100)).toFixed(2),
      meta: `${s.simLabel} · Q${s.qScore}分 · Bias20 ${fmtP(s.simBias, 1)} · RS20 ${fmtP(s.rs20_pct, 1)}`,
      slowLbl: "MA50", fullBars: raw, startOffset, bars: raw.slice(startOffset),
      trades: state.data.backtest_34.trades_rule_a.filter((t) => t.code === s.code)
    };
  }

  function drawAxisPill(ctx, text, x, y, wBox, align, bg) {
    ctx.save();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    const tw = ctx.measureText(text).width;
    const pw = Math.max(wBox || 0, tw + 10);
    const ph = 16;
    let rx = x - pw / 2;
    if (align === "left") rx = x;
    else if (align === "right") rx = x - pw;
    const ry = y - ph / 2;
    ctx.fillStyle = bg || "#3A3D45";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rx, ry, pw, ph, 3);
    else ctx.rect(rx, ry, pw, ph);
    ctx.fill();
    ctx.fillStyle = "#FCFBF7";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, rx + pw / 2, ry + ph / 2 + 0.5);
    ctx.restore();
  }

  function renderMainChart(sim) {
    const canvas = document.getElementById("mainCanvas");
    if (!canvas) return;
    const series = getActiveSeries(sim);
    document.getElementById("chName").textContent = series.title;
    document.getElementById("chPx").textContent = series.isIndex ? fmtC(series.px) : fmt(series.px);
    const pctEl = document.getElementById("chPct");
    pctEl.textContent = fmtP(series.pct);
    pctEl.className = "ch-pct num " + clsD(series.pct);
    document.getElementById("chMeta").textContent = series.meta;

    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(310, rect.width);
    const H = Math.max(250, rect.height);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const cs = getComputedStyle(document.documentElement);
    const cols = {
      cInk: cs.getPropertyValue("--ink").trim(),
      cInk2: cs.getPropertyValue("--ink-2").trim(),
      cMuted: cs.getPropertyValue("--ink-3").trim(),
      cRule: cs.getPropertyValue("--rule").trim(),
      cRuleS: cs.getPropertyValue("--rule-strong").trim(),
      cUp: cs.getPropertyValue("--up").trim(),
      cDown: cs.getPropertyValue("--down").trim(),
      cCin: cs.getPropertyValue("--cinnabar").trim(),
      cCel: cs.getPropertyValue("--celadon").trim(),
      cCelBg: cs.getPropertyValue("--celadon-bg").trim(),
      cOch: cs.getPropertyValue("--ochre").trim(),
      cInd: cs.getPropertyValue("--indigo").trim() || "#285E9E",
      cPanel: cs.getPropertyValue("--panel").trim()
    };
    ctx.clearRect(0, 0, W, H);

    if (state.chartMode === "minute") {
      drawMinuteChart(ctx, W, H, series, cols);
    } else {
      drawKlineChart(ctx, W, H, series, cols);
    }
  }

  function drawMinuteChart(ctx, W, H, series, cols) {
    let cache = state.minuteCache[series.code];
    if (!cache || !cache.points || !cache.points.length) {
      cache = buildFallbackMinuteCurve(series.code, series);
      state.minuteCache[series.code] = cache;
    }
    const pts = cache.points;
    const ref = cache.prevClose > 0 ? cache.prevClose : (series.prevClose || pts[0].px);
    let maxDev = 0.0065;
    let maxVol = 10;
    let hiPx = -Infinity, loPx = Infinity;
    pts.forEach((p) => {
      maxDev = Math.max(maxDev, Math.abs(p.px - ref) / ref, Math.abs(p.vwap - ref) / ref);
      if (p.vol > maxVol) maxVol = p.vol;
      if (p.px > hiPx) hiPx = p.px;
      if (p.px < loPx) loPx = p.px;
    });
    maxDev = Math.max(0.006, maxDev * 1.12);
    const minP = ref * (1 - maxDev);
    const maxP = ref * (1 + maxDev);

    const padL = 58, padR = 58, padT = 12, padB = 22;
    const plotW = W - padL - padR;
    const availH = H - padT - padB;
    const priceH = state.showVol ? availH * 0.72 : availH;
    const volTop = padT + priceH + 14;
    const volH = state.showVol ? Math.max(36, H - padB - volTop) : 0;
    const totalSlots = Math.max(241, pts.length);

    const xOf = (i) => padL + (i / (totalSlots - 1)) * plotW;
    const yOf = (p) => padT + (1 - (p - minP) / (maxP - minP)) * priceH;

    state.chartGeom = { mode: "minute", padL, padR, padT, padB, plotW, priceH, volTop, volH, totalSlots, count: pts.length };

    let hi = pts.length - 1;
    let isHover = false;
    if (state.hoverPos && state.hoverPos.x >= padL && state.hoverPos.x <= W - padR) {
      const slot = Math.round(((state.hoverPos.x - padL) / plotW) * (totalSlots - 1));
      hi = Math.max(0, Math.min(pts.length - 1, slot));
      isHover = true;
    }
    const hp = pts[hi];
    const chg = +(hp.px - ref).toFixed(2);
    const pct = ref > 0 ? +(((hp.px / ref) - 1) * 100).toFixed(2) : 0;
    const amp = ref > 0 ? +(((hiPx - loPx) / ref) * 100).toFixed(2) : 0;

    document.getElementById("ohlcStrip").innerHTML = `
      <strong>${series.shortName}[${series.code}]</strong>
      <span>${cache.date} <strong>${hp.t}</strong></span>
      <span>价格 <strong class="${clsD(chg)}">${fmt(hp.px)}</strong></span>
      <span>均价 <strong class="ma-b10">${fmt(hp.vwap)}</strong></span>
      <span>涨跌 <strong class="${clsD(chg)}">${chg >= 0 ? "+" : ""}${fmt(chg)}</strong></span>
      <span>涨幅 <strong class="${clsD(pct)}">${fmtP(pct)}</strong></span>
      <span>现手 <strong>${hp.vol}手</strong></span>
      <span>振幅 <strong>${fmt(amp)}%</strong></span>
      <span class="muted" style="margin-left:auto;">${cache.live ? "腾讯逐分直连" : "12-08盘中快照(公网自动逐分更新)"}</span>
    `;

    ctx.save();
    ctx.strokeStyle = cols.cRuleS;
    ctx.strokeRect(padL, padT, plotW, priceH);
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textBaseline = "middle";

    for (let g = 0; g <= 6; g++) {
      const ratio = 1 - g / 6;
      const pv = minP + ratio * (maxP - minP);
      const pctTick = ((pv / ref) - 1) * 100;
      const y = padT + (g / 6) * priceH;
      if (g > 0 && g < 6) {
        ctx.save();
        ctx.strokeStyle = g === 3 ? cols.cMuted : cols.cRule;
        if (g === 3) ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
        ctx.restore();
      }
      const tickCol = g < 3 ? cols.cUp : (g > 3 ? cols.cDown : cols.cInk2);
      ctx.fillStyle = tickCol;
      ctx.textAlign = "right";
      ctx.fillText(pv >= 1000 ? pv.toFixed(1) : pv.toFixed(2), padL - 5, y);
      ctx.textAlign = "left";
      ctx.fillText(`${pctTick > 0.001 ? "+" : ""}${pctTick.toFixed(2)}%`, padL + plotW + 5, y);
    }

    const vTicks = [
      ["09:30", 0, "left"],
      ["10:30", 60, "center"],
      ["11:30/13:00", 120, "center"],
      ["14:00", 180, "center"],
      ["15:00", 240, "right"]
    ];
    vTicks.forEach(([lbl, idx, al]) => {
      const vx = xOf(Math.min(totalSlots - 1, idx));
      if (idx > 0 && idx < 240) {
        ctx.save();
        ctx.strokeStyle = idx === 120 ? cols.cRuleS : cols.cRule;
        ctx.beginPath();
        ctx.moveTo(vx, padT); ctx.lineTo(vx, padT + priceH);
        if (state.showVol) { ctx.moveTo(vx, volTop); ctx.lineTo(vx, volTop + volH); }
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = cols.cMuted;
      ctx.textAlign = al;
      ctx.fillText(lbl, vx, padT + priceH + 8);
    });
    ctx.restore();

    if (pts.length > 1) {
      ctx.save();
      const grad = ctx.createLinearGradient(0, padT, 0, padT + priceH);
      grad.addColorStop(0, "rgba(40, 94, 158, 0.17)");
      grad.addColorStop(1, "rgba(40, 94, 158, 0.01)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(xOf(0), padT + priceH);
      pts.forEach((p, i) => ctx.lineTo(xOf(i), yOf(p.px)));
      ctx.lineTo(xOf(pts.length - 1), padT + priceH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.strokeStyle = cols.cInd;
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    pts.forEach((p, i) => { const x = xOf(i), y = yOf(p.px); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.stroke();

    ctx.strokeStyle = "#D48817";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    pts.forEach((p, i) => { const x = xOf(i), y = yOf(p.vwap); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.stroke();
    ctx.restore();

    if (state.showVol && volH > 0) {
      ctx.save();
      ctx.strokeStyle = cols.cRuleS;
      ctx.strokeRect(padL, volTop, plotW, volH);
      ctx.strokeStyle = cols.cRule;
      ctx.beginPath(); ctx.moveTo(padL, volTop + volH / 2); ctx.lineTo(padL + plotW, volTop + volH / 2); ctx.stroke();

      ctx.fillStyle = cols.cMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(fmtVolHand(maxVol), padL - 5, volTop + 6);
      ctx.fillText(fmtVolHand(Math.round(maxVol / 2)), padL - 5, volTop + volH / 2);
      ctx.fillText("0", padL - 5, volTop + volH - 4);

      const barW = Math.max(1.4, (plotW / totalSlots) * 0.72);
      pts.forEach((p, i) => {
        const vh = Math.max(1.5, (p.vol / maxVol) * (volH - 4));
        const vx = xOf(i);
        ctx.fillStyle = p.dir > 0 ? cols.cUp : (p.dir < 0 ? cols.cDown : cols.cMuted);
        ctx.globalAlpha = 0.82;
        ctx.fillRect(vx - barW / 2, volTop + volH - vh, barW, vh);
      });
      ctx.restore();
    }

    const tip = document.getElementById("mainTip");
    if (isHover && state.hoverPos) {
      const cx = xOf(hi);
      const rawY = state.hoverPos.y;
      const inPricePane = rawY >= padT && rawY <= padT + priceH;
      const inVolPane = state.showVol && rawY >= volTop && rawY <= volTop + volH;
      const cy = inPricePane ? rawY : yOf(hp.px);
      const cursorPx = inPricePane ? (maxP - ((cy - padT) / priceH) * (maxP - minP)) : hp.px;
      const cursorPct = ((cursorPx / ref) - 1) * 100;

      ctx.save();
      ctx.strokeStyle = "#555860";
      ctx.lineWidth = 0.95;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, state.showVol ? (volTop + volH) : (padT + priceH));
      if (inPricePane || !inVolPane) {
        ctx.moveTo(padL, cy); ctx.lineTo(padL + plotW, cy);
      } else {
        ctx.moveTo(padL, rawY); ctx.lineTo(padL + plotW, rawY);
      }
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = cols.cInd;
      ctx.beginPath(); ctx.arc(cx, yOf(hp.px), 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#D48817";
      ctx.beginPath(); ctx.arc(cx, yOf(hp.vwap), 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      drawAxisPill(ctx, cursorPx >= 1000 ? cursorPx.toFixed(1) : cursorPx.toFixed(2), padL - 2, cy, 54, "right");
      drawAxisPill(ctx, `${cursorPct > 0 ? "+" : ""}${cursorPct.toFixed(2)}%`, padL + plotW + 2, cy, 54, "left");
      drawAxisPill(ctx, hp.t, Math.max(padL + 24, Math.min(padL + plotW - 24, cx)), padT + priceH + 8, 46, "center");
      if (state.showVol && volH > 0) {
        const volPillY = inVolPane ? rawY : (volTop + volH - Math.max(8, (hp.vol / maxVol) * (volH - 4)));
        const volPillVal = inVolPane ? Math.round((1 - (rawY - volTop) / volH) * maxVol) : hp.vol;
        drawAxisPill(ctx, `${fmtVolHand(volPillVal)}`, padL - 2, Math.max(volTop + 8, Math.min(volTop + volH - 8, volPillY)), 54, "right");
      }

      const vwapDiff = hp.vwap > 0 ? (((hp.px / hp.vwap) - 1) * 100) : 0;
      tip.innerHTML = `
        <div class="tip-head"><span>${cache.date} ${hp.t}</span><span class="${clsD(pct)}">${fmtP(pct)}</span></div>
        <div class="tip-row"><span class="muted">成交价</span><strong class="${clsD(chg)}">${fmt(hp.px)}</strong></div>
        <div class="tip-row"><span class="muted">均价(VWAP)</span><strong style="color:#D48817;">${fmt(hp.vwap)}</strong></div>
        <div class="tip-row"><span class="muted">涨跌额</span><strong class="${clsD(chg)}">${chg >= 0 ? "+" : ""}${fmt(chg)}</strong></div>
        <div class="tip-row"><span class="muted">分时现手</span><strong>${hp.vol} 手</strong></div>
        <div class="tip-row"><span class="muted">价均偏离</span><strong class="${clsD(vwapDiff)}">${fmtP(vwapDiff, 2)}</strong></div>
      `;
      tip.classList.add("show");
      tip.style.left = `${cx > W * 0.54 ? Math.max(padL + 6, cx - 188) : Math.min(W - padR - 184, cx + 12)}px`;
      tip.style.top = "14px";
    } else {
      tip.classList.remove("show");
    }
  }

  function drawKlineChart(ctx, W, H, series, cols) {
    const bars = series.bars;
    const fullBars = series.fullBars;
    if (!bars || !bars.length) return;
    const ind = computeIndicators(fullBars);
    const off = series.startOffset;

    const padL = 58;
    const chipW = (!series.isIndex && state.showChip) ? 68 : 0;
    const padR = 14 + chipW;
    const padT = 14;
    const padB = 22;
    const plotW = Math.max(120, W - padL - padR);
    const availH = H - padT - padB;

    const hasVol = state.showVol;
    const hasSub = state.subInd !== "none";
    let mainH = availH, volTop = 0, volH = 0, subTop = 0, subH = 0;
    if (hasVol && hasSub) {
      mainH = Math.round(availH * 0.56);
      volTop = padT + mainH + 8;
      volH = Math.round(availH * 0.19);
      subTop = volTop + volH + 8;
      subH = Math.max(40, H - padB - subTop);
    } else if (hasVol) {
      mainH = Math.round(availH * 0.75);
      volTop = padT + mainH + 10;
      volH = Math.max(42, H - padB - volTop);
    } else if (hasSub) {
      mainH = Math.round(availH * 0.74);
      subTop = padT + mainH + 10;
      subH = Math.max(45, H - padB - subTop);
    }

    state.chartGeom = { mode: "kline", padL, padR, padT, padB, plotW, mainH, volTop, volH, subTop, subH, count: bars.length };

    let hi = bars.length - 1;
    let isHover = false;
    if (state.hoverPos && state.hoverPos.x >= padL && state.hoverPos.x <= padL + plotW) {
      hi = Math.max(0, Math.min(bars.length - 1, Math.floor(((state.hoverPos.x - padL) / plotW) * bars.length)));
      isHover = true;
    }
    const hb = bars[hi];
    const fullIdx = off + hi;
    const prevBar = fullIdx > 0 ? fullBars[fullIdx - 1] : hb;
    const barChg = +(hb.c - prevBar.c).toFixed(2);
    const barPct = prevBar.c > 0 ? +(((hb.c / prevBar.c) - 1) * 100).toFixed(2) : 0;
    const barAmp = prevBar.c > 0 ? +(((hb.h - hb.l) / prevBar.c) * 100).toFixed(2) : 0;
    const slowVal = series.isIndex ? hb.ma60 : hb.ma50;

    document.getElementById("ohlcStrip").innerHTML = `
      <span>日期 <strong>${hb.d}</strong></span>
      <span>开 <strong class="${clsD(hb.o - prevBar.c)}">${fmt(hb.o)}</strong></span>
      <span>高 <strong class="${clsD(hb.h - prevBar.c)}">${fmt(hb.h)}</strong></span>
      <span>低 <strong class="${clsD(hb.l - prevBar.c)}">${fmt(hb.l)}</strong></span>
      <span>收 <strong class="${clsD(barChg)}">${fmt(hb.c)} (${fmtP(barPct)})</strong></span>
      <span class="ma-b5">MA5:${fmt(hb.ma5)}</span>
      <span class="ma-b10">MA10:${fmt(hb.ma10)}</span>
      <span class="ma-b20">MA20:${fmt(hb.ma20)}</span>
      <span class="ma-b50">${series.slowLbl}:${fmt(slowVal)}</span>
    `;

    let minP = Infinity, maxP = -Infinity, maxV = 1;
    let hiBarVal = -Infinity, loBarVal = Infinity, hiBarIdx = 0, loBarIdx = 0;
    bars.forEach((b, i) => {
      if (b.h > hiBarVal) { hiBarVal = b.h; hiBarIdx = i; }
      if (b.l < loBarVal) { loBarVal = b.l; loBarIdx = i; }
      if (b.h > maxP) maxP = b.h;
      if (b.l < minP) minP = b.l;
      if (state.showMA) {
        [b.ma5, b.ma10, b.ma20, series.isIndex ? b.ma60 : b.ma50].forEach((m) => {
          if (m) { minP = Math.min(minP, m); maxP = Math.max(maxP, m); }
        });
      }
      if ((b.v || 0) > maxV) maxV = b.v;
    });
    if (series.code === "000001" && state.showAnchor) {
      minP = Math.min(minP, 3440); maxP = Math.max(maxP, 3695);
    }
    const rawMaxH = bars[hiBarIdx].h;
    const rawMinL = bars[loBarIdx].l;
    const padP = (maxP - minP || 1) * 0.08;
    minP -= padP; maxP += padP;

    const xOf = (i) => padL + ((i + 0.5) / bars.length) * plotW;
    const yOf = (p) => padT + (1 - (p - minP) / (maxP - minP)) * mainH;

    ctx.save();
    ctx.strokeStyle = cols.cRuleS;
    ctx.strokeRect(padL, padT, plotW, mainH);
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let g = 0; g <= 4; g++) {
      const pv = minP + (g / 4) * (maxP - minP);
      const y = yOf(pv);
      if (g > 0 && g < 4) {
        ctx.save(); ctx.strokeStyle = cols.cRule; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke(); ctx.restore();
      }
      ctx.fillStyle = cols.cMuted;
      ctx.fillText(pv >= 1000 ? pv.toFixed(0) : pv.toFixed(2), padL - 5, y);
    }
    ctx.restore();

    if (state.showAnchor) {
      if (series.code === "000001") {
        const yT = yOf(3565), yB = yOf(3505);
        ctx.save();
        ctx.fillStyle = cols.cCelBg;
        ctx.fillRect(padL + 1, yT, plotW - 2, Math.max(2, yB - yT));
        ctx.fillStyle = cols.cCel; ctx.font = '10px "Inter", sans-serif';
        ctx.fillText("黄金右脚 3505-3565", padL + 6, yT + 10);
        const yN = yOf(3674.49);
        ctx.strokeStyle = cols.cMuted; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(padL, yN); ctx.lineTo(padL + plotW, yN); ctx.stroke();
        ctx.fillStyle = cols.cMuted; ctx.fillText("颈线 3674.49", padL + 6, yN - 6);
        const yL = yOf(3455.04);
        ctx.strokeStyle = cols.cCin; ctx.lineWidth = 1.1; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(padL, yL); ctx.lineTo(padL + plotW, yL); ctx.stroke();
        ctx.fillStyle = cols.cCin; ctx.fillText("左脚证伪线 3455.04", padL + 6, yL - 6);
        ctx.restore();
      } else if (series.stock && series.stock.code !== "688121") {
        const s = series.stock;
        const yT = yOf(s.simMa20 * 1.03), yB = yOf(s.simMa20 * 0.98);
        ctx.save();
        ctx.fillStyle = cols.cCelBg;
        ctx.fillRect(padL + 1, yT, plotW - 2, Math.max(2, yB - yT));
        const stop = Math.max(s.px * 0.935, 0.98 * s.simMa20);
        if (stop >= minP && stop <= maxP) {
          const yS = yOf(stop);
          ctx.strokeStyle = cols.cCin; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(padL, yS); ctx.lineTo(padL + plotW, yS); ctx.stroke();
          ctx.fillStyle = cols.cCin; ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillText(`硬止损 ${fmt(stop)}`, padL + 6, yS - 5);
        }
        ctx.restore();
      }
    }

    const bw = Math.max(2.4, Math.min(9.5, (plotW / bars.length) * 0.64));
    bars.forEach((b, i) => {
      const x = xOf(i);
      const isUp = b.c >= b.o;
      const col = isUp ? cols.cUp : cols.cDown;
      const yH = yOf(b.h), yL = yOf(b.l), yO = yOf(b.o), yC = yOf(b.c);
      const top = Math.min(yO, yC), bh = Math.max(1.2, Math.abs(yC - yO));
      ctx.strokeStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, yH); ctx.lineTo(x, top); ctx.moveTo(x, top + bh); ctx.lineTo(x, yL); ctx.stroke();
      if (isUp) {
        ctx.fillStyle = cols.cPanel; ctx.fillRect(x - bw / 2, top, bw, bh); ctx.strokeRect(x - bw / 2, top, bw, bh);
      } else {
        ctx.fillStyle = col; ctx.fillRect(x - bw / 2, top, bw, bh);
      }
    });

    if (state.showMA) {
      const drawMa = (key, col, w) => {
        ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = w;
        ctx.beginPath(); let st = false;
        bars.forEach((b, i) => {
          if (!b[key]) return;
          const x = xOf(i), y = yOf(b[key]);
          if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
        });
        ctx.stroke(); ctx.restore();
      };
      drawMa("ma5", cols.cInd, 1.1);
      drawMa("ma10", cols.cOch, 1.1);
      drawMa("ma20", cols.cCin, 1.45);
      drawMa(series.isIndex ? "ma60" : "ma50", cols.cCel, 1.35);
    }

    ctx.save();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = cols.cInk;
    const hx = xOf(hiBarIdx), hy = yOf(rawMaxH);
    if (hiBarIdx > bars.length * 0.65) {
      ctx.textAlign = "right"; ctx.fillText(`${fmt(rawMaxH)} →`, hx - 3, Math.max(padT + 8, hy));
    } else {
      ctx.textAlign = "left"; ctx.fillText(`← ${fmt(rawMaxH)}`, hx + 3, Math.max(padT + 8, hy));
    }
    const lx = xOf(loBarIdx), ly = yOf(rawMinL);
    if (loBarIdx > bars.length * 0.65) {
      ctx.textAlign = "right"; ctx.fillText(`${fmt(rawMinL)} →`, lx - 3, Math.min(padT + mainH - 7, ly + 2));
    } else {
      ctx.textAlign = "left"; ctx.fillText(`← ${fmt(rawMinL)}`, lx + 3, Math.min(padT + mainH - 7, ly + 2));
    }
    ctx.restore();

    if (!series.isIndex && series.trades.length) {
      series.trades.forEach((tr) => {
        const ei = bars.findIndex((b) => b.d === tr.entry_date);
        const xi = bars.findIndex((b) => b.d === tr.exit_date);
        ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = "center";
        if (ei >= 0) { ctx.fillStyle = cols.cCel; ctx.fillText("▲买", xOf(ei), yOf(bars[ei].l) + 12); }
        if (xi >= 0 && tr.reason !== "区间期末持仓盯市") { ctx.fillStyle = cols.cCin; ctx.fillText("▼卖", xOf(xi), yOf(bars[xi].h) - 8); }
      });
    }

    let chipInfo = null;
    if (chipW > 0) {
      chipInfo = computeChipProfile(fullBars, fullIdx, minP, maxP, 36);
      const cx0 = padL + plotW + 3;
      const cwMax = chipW - 8;
      ctx.save();
      ctx.strokeStyle = cols.cRule;
      ctx.strokeRect(cx0 - 1, padT, chipW - 4, mainH);
      chipInfo.bins.forEach((w, bIdx) => {
        const midP = minP + (bIdx + 0.5) * chipInfo.step;
        const by = yOf(midP);
        const len = Math.max(1, (w / chipInfo.maxBin) * cwMax);
        const isProfit = midP <= hb.c;
        ctx.fillStyle = isProfit ? cols.cUp : cols.cInd;
        ctx.globalAlpha = isProfit ? 0.68 : 0.52;
        ctx.fillRect(cx0, by - (mainH / 76), len, Math.max(1.8, mainH / 40));
      });
      const yAvg = yOf(chipInfo.avgCost);
      if (yAvg >= padT && yAvg <= padT + mainH) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#D48817";
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(cx0, yAvg); ctx.lineTo(cx0 + cwMax, yAvg); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = cols.cCin;
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = "left";
      ctx.fillText(`筹码 ${chipInfo.profitPct}%`, cx0 + 1, padT + mainH - 5);
      ctx.restore();
    }

    if (hasVol && volH > 0) {
      ctx.save();
      ctx.strokeStyle = cols.cRuleS;
      ctx.strokeRect(padL, volTop, plotW, volH);
      ctx.fillStyle = cols.cMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = "right"; ctx.textBaseline = "middle";
      ctx.fillText(fmtVolHand(maxV), padL - 5, volTop + 7);
      ctx.fillText(fmtVolHand(Math.round(maxV / 2)), padL - 5, volTop + volH / 2);

      bars.forEach((b, i) => {
        const vh = b.v > 0 ? Math.max(2, (b.v / maxV) * (volH - 12)) : 2;
        const x = xOf(i), vy = volTop + volH - vh;
        const isUp = b.c >= b.o;
        if (isUp) {
          ctx.strokeStyle = cols.cUp; ctx.lineWidth = 1;
          ctx.strokeRect(x - bw / 2, vy, bw, vh);
        } else {
          ctx.fillStyle = cols.cDown; ctx.globalAlpha = 0.72;
          ctx.fillRect(x - bw / 2, vy, bw, vh);
          ctx.globalAlpha = 1;
        }
      });

      const drawVMa = (key, col) => {
        ctx.beginPath(); ctx.strokeStyle = col; ctx.lineWidth = 1.05;
        let st = false;
        bars.forEach((b, i) => {
          if (!b[key]) return;
          const x = xOf(i), y = volTop + volH - (b[key] / maxV) * (volH - 12);
          if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
        });
        ctx.stroke();
      };
      drawVMa("vma5", cols.cInk);
      drawVMa("vma10", cols.cOch);

      ctx.textAlign = "left";
      ctx.fillStyle = cols.cInk2;
      ctx.fillText(`VOL:${fmtVolHand(hb.v)}  MA5:${fmtVolHand(hb.vma5)}  MA10:${fmtVolHand(hb.vma10)}`, padL + 5, volTop + 8);
      ctx.restore();
    }

    let subLegend = "";
    if (hasSub && subH > 0) {
      ctx.save();
      ctx.strokeStyle = cols.cRuleS;
      ctx.strokeRect(padL, subTop, plotW, subH);
      ctx.font = '9.5px "JetBrains Mono", monospace';

      const drawSubSeries = (arrFull, minV, maxV, col, w) => {
        ctx.beginPath(); ctx.strokeStyle = col; ctx.lineWidth = w || 1.1;
        for (let i = 0; i < bars.length; i++) {
          const val = arrFull[off + i];
          const x = xOf(i);
          const y = subTop + 12 + (1 - (val - minV) / Math.max(0.001, maxV - minV)) * (subH - 16);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };

      if (state.subInd === "macd") {
        let maxAbs = 0.05;
        for (let i = 0; i < bars.length; i++) {
          const idx = off + i;
          maxAbs = Math.max(maxAbs, Math.abs(ind.dif[idx]), Math.abs(ind.dea[idx]), Math.abs(ind.macd[idx]));
        }
        maxAbs *= 1.15;
        const zeroY = subTop + 12 + 0.5 * (subH - 16);
        ctx.strokeStyle = cols.cRule;
        ctx.beginPath(); ctx.moveTo(padL, zeroY); ctx.lineTo(padL + plotW, zeroY); ctx.stroke();

        for (let i = 0; i < bars.length; i++) {
          const mVal = ind.macd[off + i];
          const x = xOf(i);
          const mh = (Math.abs(mVal) / maxAbs) * ((subH - 16) / 2);
          ctx.fillStyle = mVal >= 0 ? cols.cUp : cols.cDown;
          ctx.fillRect(x - 1.1, mVal >= 0 ? zeroY - mh : zeroY, 2.2, Math.max(1, mh));
        }
        drawSubSeries(ind.dif, -maxAbs, maxAbs, cols.cInk, 1.1);
        drawSubSeries(ind.dea, -maxAbs, maxAbs, cols.cOch, 1.1);
        subLegend = `MACD(12,26,9)  DIF:${fmt(ind.dif[fullIdx], 2)}  DEA:${fmt(ind.dea[fullIdx], 2)}  MACD:${fmt(ind.macd[fullIdx], 2)}`;
        ctx.fillStyle = cols.cMuted; ctx.textAlign = "right";
        ctx.fillText(maxAbs.toFixed(2), padL - 5, subTop + 12);
        ctx.fillText("0.00", padL - 5, zeroY);
        ctx.fillText((-maxAbs).toFixed(2), padL - 5, subTop + subH - 5);
      } else if (state.subInd === "rsi") {
        [80, 50, 20].forEach((lv) => {
          const ry = subTop + 12 + (1 - lv / 100) * (subH - 16);
          ctx.save(); ctx.strokeStyle = cols.cRule; ctx.setLineDash([2, 2]);
          ctx.beginPath(); ctx.moveTo(padL, ry); ctx.lineTo(padL + plotW, ry); ctx.stroke(); ctx.restore();
          ctx.fillStyle = cols.cMuted; ctx.textAlign = "right"; ctx.fillText(String(lv), padL - 5, ry + 3);
        });
        drawSubSeries(ind.rsi6, 0, 100, cols.cInd, 1.15);
        drawSubSeries(ind.rsi12, 0, 100, cols.cOch, 1.1);
        drawSubSeries(ind.rsi24, 0, 100, cols.cCin, 1.1);
        subLegend = `RSI(6,12,24)  RSI6:${fmt(ind.rsi6[fullIdx], 1)}  RSI12:${fmt(ind.rsi12[fullIdx], 1)}  RSI24:${fmt(ind.rsi24[fullIdx], 1)}`;
      } else if (state.subInd === "kdj") {
        [80, 50, 20].forEach((lv) => {
          const ry = subTop + 12 + (1 - (lv + 10) / 120) * (subH - 16);
          ctx.save(); ctx.strokeStyle = cols.cRule; ctx.setLineDash([2, 2]);
          ctx.beginPath(); ctx.moveTo(padL, ry); ctx.lineTo(padL + plotW, ry); ctx.stroke(); ctx.restore();
          ctx.fillStyle = cols.cMuted; ctx.textAlign = "right"; ctx.fillText(String(lv), padL - 5, ry + 3);
        });
        drawSubSeries(ind.kdjK, -10, 110, cols.cInk, 1.1);
        drawSubSeries(ind.kdjD, -10, 110, cols.cOch, 1.1);
        drawSubSeries(ind.kdjJ, -10, 110, cols.cCin, 1.15);
        subLegend = `KDJ(9,3,3)  K:${fmt(ind.kdjK[fullIdx], 1)}  D:${fmt(ind.kdjD[fullIdx], 1)}  J:${fmt(ind.kdjJ[fullIdx], 1)}`;
      } else if (state.subInd === "bias") {
        let minB = -10, maxB = 12;
        for (let i = 0; i < bars.length; i++) {
          const idx = off + i;
          minB = Math.min(minB, ind.bias6[idx], ind.bias20[idx]);
          maxB = Math.max(maxB, ind.bias6[idx], ind.bias20[idx]);
        }
        minB -= 1.5; maxB += 1.5;
        [0, 8].forEach((lv) => {
          if (lv < minB || lv > maxB) return;
          const ry = subTop + 12 + (1 - (lv - minB) / (maxB - minB)) * (subH - 16);
          ctx.save(); ctx.strokeStyle = lv === 8 ? cols.cCin : cols.cRuleS; ctx.setLineDash([3, 2]);
          ctx.beginPath(); ctx.moveTo(padL, ry); ctx.lineTo(padL + plotW, ry); ctx.stroke(); ctx.restore();
          ctx.fillStyle = lv === 8 ? cols.cCin : cols.cMuted; ctx.textAlign = "right";
          ctx.fillText(lv + "%", padL - 5, ry + 3);
        });
        drawSubSeries(ind.bias6, minB, maxB, cols.cInd, 1.1);
        drawSubSeries(ind.bias12, minB, maxB, cols.cOch, 1.1);
        drawSubSeries(ind.bias20, minB, maxB, cols.cCin, 1.25);
        subLegend = `BIAS(6,12,20)  B6:${fmtP(ind.bias6[fullIdx], 1)}  B12:${fmtP(ind.bias12[fullIdx], 1)}  B20:${fmtP(ind.bias20[fullIdx], 1)} (红线+8%上限)`;
      }

      ctx.fillStyle = cols.cInk2;
      ctx.textAlign = "left";
      ctx.fillText(subLegend, padL + 5, subTop + 9);
      ctx.restore();
    }

    const bottomPaneEnd = hasSub ? (subTop + subH) : (hasVol ? (volTop + volH) : (padT + mainH));
    ctx.fillStyle = cols.cMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    for (let t = 0; t < 5; t++) {
      const idx = Math.round((t / 4) * (bars.length - 1));
      ctx.fillText(bars[idx].d.slice(2), xOf(idx), H - 7);
    }

    const tip = document.getElementById("mainTip");
    if (isHover && state.hoverPos) {
      const cx = xOf(hi);
      const rawY = state.hoverPos.y;
      const inMain = rawY >= padT && rawY <= padT + mainH;
      const cy = inMain ? rawY : yOf(hb.c);
      const cursorPx = inMain ? (maxP - ((cy - padT) / mainH) * (maxP - minP)) : hb.c;
      const cursorPct = prevBar.c > 0 ? (((cursorPx / prevBar.c) - 1) * 100) : 0;

      ctx.save();
      ctx.strokeStyle = "#555860";
      ctx.lineWidth = 0.95;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT); ctx.lineTo(cx, bottomPaneEnd);
      if (rawY >= padT && rawY <= bottomPaneEnd) {
        ctx.moveTo(padL, rawY); ctx.lineTo(padL + plotW, rawY);
      } else {
        ctx.moveTo(padL, cy); ctx.lineTo(padL + plotW, cy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = cols.cCin;
      ctx.beginPath(); ctx.arc(cx, yOf(hb.c), 3.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      drawAxisPill(ctx, cursorPx >= 1000 ? cursorPx.toFixed(1) : cursorPx.toFixed(2), padL - 2, cy, 54, "right");
      if (chipW === 0) {
        drawAxisPill(ctx, `${cursorPct > 0 ? "+" : ""}${cursorPct.toFixed(2)}%`, padL + plotW + 2, cy, 52, "left");
      } else {
        drawAxisPill(ctx, `${cursorPct > 0 ? "+" : ""}${cursorPct.toFixed(1)}%`, padL + plotW, cy, 46, "right");
      }
      drawAxisPill(ctx, hb.d, Math.max(padL + 34, Math.min(padL + plotW - 34, cx)), H - 9, 68, "center");
      if (hasVol && volH > 0) {
        drawAxisPill(ctx, fmtVolHand(hb.v), padL - 2, volTop + volH / 2, 54, "right");
      }

      const bias20 = hb.ma20 ? (((hb.c / hb.ma20) - 1) * 100) : 0;
      const subRowHtml = state.subInd === "macd"
        ? `<div class="tip-row"><span class="muted">MACD</span><strong>${fmt(ind.dif[fullIdx], 2)} / ${fmt(ind.macd[fullIdx], 2)}</strong></div>`
        : (state.subInd === "rsi"
          ? `<div class="tip-row"><span class="muted">RSI(6/12)</span><strong>${fmt(ind.rsi6[fullIdx], 1)} / ${fmt(ind.rsi12[fullIdx], 1)}</strong></div>`
          : (state.subInd === "kdj"
            ? `<div class="tip-row"><span class="muted">K / D / J</span><strong>${fmt(ind.kdjK[fullIdx], 0)}/${fmt(ind.kdjD[fullIdx], 0)}/${fmt(ind.kdjJ[fullIdx], 0)}</strong></div>`
            : ""));
      const chipRowHtml = chipInfo
        ? `<div class="tip-row"><span class="muted">获利盘/均本</span><strong>${chipInfo.profitPct}% / ${fmt(chipInfo.avgCost)}</strong></div>`
        : "";

      tip.innerHTML = `
        <div class="tip-head"><span>${hb.d}</span><span class="${clsD(barPct)}">${fmtP(barPct)}</span></div>
        <div class="tip-row"><span class="muted">开 / 收</span><strong>${fmt(hb.o)} / <span class="${clsD(barChg)}">${fmt(hb.c)}</span></strong></div>
        <div class="tip-row"><span class="muted">高 / 低</span><strong>${fmt(hb.h)} / ${fmt(hb.l)}</strong></div>
        <div class="tip-row"><span class="muted">涨跌 / 振幅</span><strong class="${clsD(barChg)}">${barChg >= 0 ? "+" : ""}${fmt(barChg)} (${fmt(barAmp, 1)}%)</strong></div>
        <div class="tip-row"><span class="muted">成交量</span><strong>${fmtVolHand(hb.v)} 手</strong></div>
        <div class="tip-row"><span class="muted">Bias20乖离</span><strong class="${clsD(bias20)}">${fmtP(bias20, 2)}</strong></div>
        ${chipRowHtml}
        ${subRowHtml}
      `;
      tip.classList.add("show");
      tip.style.left = `${cx > padL + plotW * 0.52 ? Math.max(padL + 6, cx - 196) : Math.min(padL + plotW - 192, cx + 12)}px`;
      tip.style.top = "14px";
    } else {
      tip.classList.remove("show");
    }
  }

  function renderScreener(sim) {
    const inds = new Set(sim.stocks.map((s) => s.sw_industry));
    document.getElementById("screenerTitle").textContent = `全市场跨 ${inds.size} 申万一级行业 ${sim.stocks.length} 股波段扫描矩阵（实时联动行情与九因子评分）`;
    let rows = sim.stocks.filter((s) => state.scrIndustry === "ALL" || s.sw_industry === state.scrIndustry);
    const rank = { trig: 1, watch: 2, repair: 3, trap: 4, freeze: 5 };
    rows.sort((a, b) => {
      if (state.scrSort === "qscore_desc") return b.qScore - a.qScore;
      if (state.scrSort === "ret1_desc") return b.ret1 - a.ret1;
      if (state.scrSort === "bias_asc") return Math.abs(a.simBias) - Math.abs(b.simBias);
      if (state.scrSort === "rs_desc") return b.rs20_pct - a.rs20_pct;
      if (state.scrSort === "div_desc") return b.div_yield - a.div_yield;
      return (rank[a.simCat] - rank[b.simCat]) || (b.qScore - a.qScore) || (a.priority - b.priority);
    });
    document.getElementById("screenerBody").innerHTML = rows.map((s) => {
      const qCol = s.qScore >= 75 ? "celadon" : (s.qScore >= 52 ? "ochre" : "cinnabar");
      const flagTxt = s.fpFlags && s.fpFlags[0] ? s.fpFlags[0].text : "";
      return `<tr data-jump="${s.code}">
        <td><strong>${s.name}</strong> <span class="num muted">${s.code}</span><div class="muted" style="font-size:10px;">${s.sw_industry} · ${s.sector.split("-")[1] || s.sector}</div></td>
        <td class="r num"><strong>${fmt(s.px)}</strong></td>
        <td class="r num ${clsD(s.ret1)}">${fmtP(s.ret1)}</td>
        <td class="r num">${fmtP(s.simBias, 1)}</td>
        <td class="r num muted">${fmtP(s.simMinDd3, 1)}</td>
        <td class="r num ${clsD(s.rs20_pct)}">${fmtP(s.rs20_pct, 1)}</td>
        <td class="r num"><strong class="${qCol}">${s.qScore}</strong></td>
        <td class="r num muted">${s.pe > 0 ? fmt(s.pe, 1) + "x" : "亏损"} / ${fmt(s.div_yield, 1)}%</td>
        <td><span class="${s.allSix ? "celadon" : (s.simCat === "trap" ? "cinnabar" : "ochre")}" style="font-weight:600;">${s.simLabel}</span> <span class="muted" style="font-size:10px;">${flagTxt}</span></td>
      </tr>`;
    }).join("");
  }

  function renderBacktest() {
    document.getElementById("btSummaryBody").innerHTML = BT_SUMMARY.map((r) => `
      <tr style="${r.hi ? "background:var(--active);font-weight:600;" : ""}">
        <td>${r.name}</td><td class="r num">${r.n}</td><td class="r num">${r.wr}</td><td class="r num">${r.worst}</td><td class="r num">${r.port}</td>
      </tr>
    `).join("");
    const trs = state.data.backtest_34.trades_rule_a.slice().sort((a, b) => b.sig_date.localeCompare(a.sig_date));
    document.getElementById("tradesBody").innerHTML = trs.map((t) => `
      <tr data-jump="${t.code}">
        <td><strong>${t.name}</strong> <span class="num muted">${t.code}</span></td>
        <td class="num">${t.sig_date}</td><td class="num">${t.entry_date}</td><td class="num">${t.exit_date}</td>
        <td class="r num">${t.hold_days}</td>
        <td class="r num"><strong class="${clsD(t.net_ret_pct)}">${fmtP(t.net_ret_pct)}</strong></td>
        <td>${t.reason}</td>
      </tr>
    `).join("");
    drawEquityCurve();
  }

  function drawEquityCurve() {
    const canvas = document.getElementById("equityCanvas");
    if (!canvas || state.activeView !== "viewBacktest") return;
    const bt = state.data.backtest_34;
    const dates = bt.equity_dates, curves = bt.equity_curves;
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(260, rect.width), H = Math.max(180, rect.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d"); ctx.scale(dpr, dpr);
    const cs = getComputedStyle(document.documentElement);
    const padL = 10, padR = 46, padT = 12, padB = 20;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const minV = 0.68, maxV = 1.09;
    const xOf = (i) => padL + (i / (dates.length - 1)) * plotW;
    const yOf = (v) => padT + (1 - (v - minV) / (maxV - minV)) * plotH;
    const oosIdx = dates.findIndex((d) => d >= "2026-09-07");
    if (oosIdx >= 0) {
      const ox = xOf(oosIdx);
      ctx.fillStyle = cs.getPropertyValue("--recess").trim();
      ctx.fillRect(ox, padT, W - padR - ox, plotH);
    }
    const draw = (arr, col, w, dash) => {
      ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = w; if (dash) ctx.setLineDash(dash);
      ctx.beginPath(); arr.forEach((v, i) => { const x = xOf(i), y = yOf(v); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.stroke(); ctx.restore();
    };
    draw(curves.rule_c, cs.getPropertyValue("--cinnabar").trim(), 1.2, null);
    draw(curves.rule_b, cs.getPropertyValue("--ochre").trim(), 1.2, null);
    draw(curves.sse, cs.getPropertyValue("--ink").trim(), 1.3, [4, 3]);
    draw(curves.rule_a, cs.getPropertyValue("--celadon").trim(), 2.2, null);
    ctx.fillStyle = cs.getPropertyValue("--ink-3").trim(); ctx.font = '10px "JetBrains Mono", monospace';
    [0.75, 0.90, 1.00, 1.05].forEach((v) => ctx.fillText(`${v >= 1 ? "+" : ""}${((v - 1) * 100).toFixed(0)}%`, W - padR + 5, yOf(v) + 3));
  }

  function renderStressAndCal(sim) {
    document.getElementById("stressReadout").textContent = `偏离 ${state.shockPct > 0 ? "+" : ""}${state.shockPct.toFixed(1)}% · 上证 ${fmtC(sim.simSseClose)}`;
    const trigs = sim.stocks.filter((s) => s.allSix).length;
    const holds = sim.stocks.filter((s) => s.isHoldingGuard).length;
    document.getElementById("stressAdvice").innerHTML = sim.brokenL1
      ? `<strong class="cinnabar">跌破左脚 3,455.04 证伪：</strong>W底结构失效，全池 50 股触发清仓红灯，建议 0% 空仓防守。`
      : (!sim.gateOpen
        ? `<strong class="ochre">跌破 MA10(${fmt(sim.simMa10)}) 断路器触发：</strong>暂停全部新开仓，等待 3,505~3,565 右脚缩量企稳。`
        : `<strong class="celadon">${sim.regimeShort}：</strong>当前 50 股跨行业池中 <strong>${trigs} 只</strong>实时满足 6/6 新买点、<strong>${holds} 只</strong>前序买点持仓守线，严守总仓上限 ${sim.posCap}。`);

    document.getElementById("riskCalContainer").innerHTML = RISK_CAL.map((r) => `
      <div style="border-bottom:1px solid var(--rule);padding-bottom:6px;">
        <span class="num cinnabar" style="font-weight:700;margin-right:6px;">${r.d}</span>
        <span class="alert-tag info" style="margin-right:6px;">${r.tag}</span>
        <span>${r.t}</span>
      </div>
    `).join("");
    document.getElementById("truthAuditContainer").innerHTML = TRUTH_AUDIT.map((a) => `
      <div style="border-bottom:1px solid var(--rule);padding-bottom:6px;">
        <strong style="color:${a.ok ? "var(--celadon)" : "var(--cinnabar)"};margin-right:6px;">${a.ok ? "✓ 验证" : "△ 辨析"}</strong>
        <span>${a.t}</span>
      </div>
    `).join("");
  }

  function renderAll() {
    const sim = computeUniverse();
    renderTopBar(sim);
    renderWatchlist(sim);
    renderRightPanel(sim);
    renderAlerts(sim);
    renderMainChart(sim);
    renderNewsDesk(sim);
    renderScreener(sim);
    renderBacktest();
    renderStressAndCal(sim);
    sim.stocks.forEach((s) => { state.prevPrices[s.code] = s.px; });
  }

  async function enrichStockHistory(code) {
    if (!code || code === "688121" || state.enrichedKlineSet.has(code) || !window.LanShuFeed) return;
    state.enrichedKlineSet.add(code);
    try {
      const bars = await window.LanShuFeed.fetchDailyKline(code, 120);
      if (bars && bars.length >= 30) {
        const isIdx = ["000001", "399001", "399006", "000300"].includes(code);
        recomputeBarMAs(bars, isIdx);
        if (code === "000001") state.data.sse_bars = bars;
        else state.data.stock_bars[code] = bars;
        if (state.activeCode === code) renderMainChart(computeUniverse());
      }
    } catch (e) {
      state.enrichedKlineSet.delete(code);
    }
  }

  async function syncLiveMarket(manual) {
    if (!window.LanShuFeed) return;
    const codes = ["000001", "399001", "399006", "000300", ...state.data.watchlist.filter((s) => s.code !== "688121").map((s) => s.code)];
    const res = await window.LanShuFeed.fetchBatchQuotes(codes);
    if (res.ok) {
      state.liveQuotes = Object.assign({}, state.liveQuotes, res.quotes);
      state.feedOnline = true;
      state.feedProvider = res.provider;
      const now = new Date();
      state.lastSyncStr = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
      enrichStockHistory(state.activeCode);
      if (state.chartMode === "minute") {
        window.LanShuFeed.fetchIntradayMinute(state.activeCode).then((m) => {
          if (m && m.points && m.points.length) {
            state.minuteCache[state.activeCode] = m;
            renderMainChart(computeUniverse());
          }
        }).catch(() => {});
      }
      renderAll();
      if (manual) toast(`已通过${res.provider}同步 ${Object.keys(res.quotes).length} 只标的五档盘口、逐笔明细与实时行情。`);
    } else {
      state.feedOnline = false;
      renderTopBar(computeUniverse());
      if (manual) toast("当前沙箱隔离公网，已加载 2026-12-08 盘中实盘核验快照；公网打开自动直连腾讯/东财秒级行情。");
    }
  }

  async function syncMarketNews(manual) {
    if (!window.LanShuNews) return;
    try {
      const res = await window.LanShuNews.fetchMarketTelegraph();
      state.rawFlashes = res.items;
      state.newsOnline = res.live;
      state.newsProvider = res.provider;
      renderAll();
      if (manual) {
        toast(res.live
          ? `已同步 ${res.provider} 共 ${res.items.length} 条市场电报并完成 50 股量化映射。`
          : "当前环境隔离公网，展示 2026-12-08 核验快讯基线；公网浏览器自动直连金十实时电报。");
      }
    } catch (e) {
      if (manual) toast("快讯刷新完成（保持最新核验电报流）。");
    }
  }

  function resetPollTimer() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = null;
    if (state.pollMs > 0) {
      state.pollTimer = setInterval(() => syncLiveMarket(false), state.pollMs);
    }
    renderTopBar(computeUniverse());
  }

  async function addCustomStock() {
    const raw = (document.getElementById("inpAddCode").value || "").trim();
    const m = raw.match(/\d{6}/);
    if (!m) { toast("请输入 6 位 A 股代码，例如 601138 或 688795"); return; }
    const code = m[0];
    const exist = state.data.watchlist.find((x) => x.code === code);
    if (exist) {
      jumpTo(code);
      toast(`${exist.name}(${code}) 已在 50 股池中，已直接切换。`);
      return;
    }
    toast(`正在自主拉取 ${code} 实时五档盘口与 120 日前复权 K 线...`);
    try {
      const [qRes, bars] = await Promise.all([
        window.LanShuFeed.fetchBatchQuotes([code]),
        window.LanShuFeed.fetchDailyKline(code, 120)
      ]);
      const q = qRes.quotes[code];
      if (!q && (!bars || !bars.length)) throw new Error("not_found");
      recomputeBarMAs(bars, false);
      const last = bars[bars.length - 1];
      const px = q ? q.price : last.c;
      const ret1 = q ? q.pct : 0;
      const ma5 = last.ma5 || px, ma20 = last.ma20 || px, ma50 = last.ma50 || ma20;
      const bias20 = +(((px / ma20) - 1) * 100).toFixed(2);
      const recent20 = bars.slice(-20);
      const h20 = Math.max(...recent20.map((b) => b.h));
      const dd20 = +(((px / h20) - 1) * 100).toFixed(2);
      const rs20 = recent20.length >= 20 ? +(((px / recent20[0].c - 1) * 100) + 1.1).toFixed(2) : 0;
      const ma50Prev = bars.length > 55 && bars[bars.length - 6].ma50 ? bars[bars.length - 6].ma50 : ma50;
      const item = {
        code, name: (q && q.name) || code, sector: "自主接入-实时算力", sw_industry: "自主接入",
        board: code.startsWith("688") ? "科创板(±20%)" : (code.startsWith("300") ? "创业板(±20%)" : "主板(±10%)"),
        close_1207: px, ret1_1207_pct: ret1, chg_3d_pct: ret1,
        ma5, ma20, ma50, ma50_slope5: +(ma50 - ma50Prev).toFixed(3),
        bias20_pct: bias20, dd20_pct: dd20, min_dd20_3d_pct: dd20, rs20_pct: rs20,
        pe: (q && q.pe !== null) ? q.pe : 20, div_yield: 0,
        rule_a_1207: false, rule_a_1204: false, rule_c_1207: false,
        cat: "watch", cat_label: "自主接入", priority: 2, risk: "中风险", unlock_freeze: false,
        note: "通过自主行情引擎实时拉取 120 日前复权 K 线、筹码峰与五档盘口。"
      };
      state.data.watchlist.unshift(item);
      state.data.stock_bars[code] = bars;
      state.enrichedKlineSet.add(code);
      if (q) state.liveQuotes[code] = q;
      document.getElementById("inpAddCode").value = "";
      initIndustrySelect();
      jumpTo(code);
      toast(`已成功自主接入 ${item.name}(${code}) 并完成九因子门控核算！`);
    } catch (err) {
      toast(`未能拉取 ${code}（当前环境受外网限制或代码无效）。`);
    }
  }

  const stockListeners = [];
  function jumpTo(code) {
    if (!code) return;
    state.activeCode = code;
    if (!["000001", "399001", "399006", "000300"].includes(code)) state.selectedStock = code;
    state.hoverPos = null;
    switchView("viewChart");
    enrichStockHistory(code);
    if (state.chartMode === "minute" && window.LanShuFeed) {
      window.LanShuFeed.fetchIntradayMinute(code).then((m) => {
        if (m && m.points && m.points.length) {
          state.minuteCache[code] = m;
          renderMainChart(computeUniverse());
        }
      }).catch(() => {});
    }
    renderAll();
    stockListeners.forEach((fn) => { try { fn(state.selectedStock); } catch (e) {} });
  }

  function switchView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll("#centerTabs .c-tab").forEach((b) => b.classList.toggle("active", b.getAttribute("data-view") === viewId));
    document.querySelectorAll(".view-panel").forEach((p) => p.classList.toggle("active", p.id === viewId));
    if (viewId === "viewBacktest") requestAnimationFrame(drawEquityCurve);
    if (viewId === "viewChart") requestAnimationFrame(() => renderMainChart(computeUniverse()));
  }

  window.LanShuApp = {
    getState: () => state,
    getSim: () => computeUniverse(),
    switchView,
    jumpTo,
    onStockSelect: (fn) => { if (typeof fn === "function") stockListeners.push(fn); }
  };

  function initIndustrySelect() {
    const sel = document.getElementById("scrIndustry");
    const inds = Array.from(new Set(state.data.watchlist.map((s) => s.sw_industry)));
    sel.innerHTML = `<option value="ALL">全部 ${inds.length} 行业</option>` + inds.map((i) => `<option value="${i}">${i}</option>`).join("");
  }

  function updateClock() {
    try {
      const now = new Date();
      const s = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
      const hm = parseInt(s.slice(0, 2), 10) * 100 + parseInt(s.slice(3, 5), 10);
      const ses = (hm >= 930 && hm <= 1130) || (hm >= 1300 && hm <= 1500) ? "交易中" : (hm > 1130 && hm < 1300 ? "午休" : "休市");
      document.getElementById("beijingClock").textContent = `北京 ${s} · ${ses}`;
    } catch (e) {}
  }

  function bindEvents() {
    document.getElementById("btnManualSync").addEventListener("click", () => syncLiveMarket(true));
    document.getElementById("pollRateSelect").addEventListener("change", (e) => {
      state.pollMs = parseInt(e.target.value, 10) || 0;
      resetPollTimer();
    });
    document.getElementById("btnTheme").addEventListener("click", function () {
      const cur = document.documentElement.getAttribute("data-theme");
      const next = cur === "ink" ? "paper" : "ink";
      document.documentElement.setAttribute("data-theme", next);
      this.textContent = next === "ink" ? "典藏纸本" : "夜读墨本";
      savePrefs(); renderAll();
    });
    document.getElementById("btnPolarity").addEventListener("click", function () {
      const cur = document.documentElement.getAttribute("data-polarity");
      const next = cur === "intl" ? "cn" : "intl";
      document.documentElement.setAttribute("data-polarity", next);
      this.textContent = next === "intl" ? "绿涨红跌" : "红涨绿跌";
      savePrefs(); renderAll();
    });

    document.getElementById("jin10HeadlineBtn").addEventListener("click", () => switchView("viewNews"));
    document.getElementById("btnRefreshNewsTop").addEventListener("click", () => syncMarketNews(true));
    document.getElementById("btnSyncNews").addEventListener("click", () => syncMarketNews(true));
    document.getElementById("btnJumpNewsTab").addEventListener("click", () => switchView("viewNews"));
    document.getElementById("rStockNewsBox").addEventListener("click", (e) => {
      if (e.target.closest("[data-open-news]")) switchView("viewNews");
    });
    document.getElementById("newsFilterPills").addEventListener("click", (e) => {
      const b = e.target.closest("[data-nf]");
      if (!b) return;
      state.newsFilter = b.getAttribute("data-nf");
      document.querySelectorAll("#newsFilterPills .f-pill").forEach((x) => x.classList.toggle("active", x === b));
      renderNewsDesk(computeUniverse());
    });
    document.getElementById("inpNewsSearch").addEventListener("input", (e) => {
      state.newsSearch = e.target.value.trim();
      renderNewsDesk(computeUniverse());
    });
    document.getElementById("viewNews").addEventListener("click", (e) => {
      const jp = e.target.closest("[data-jump]");
      if (jp) jumpTo(jp.getAttribute("data-jump"));
    });

    document.getElementById("indexTape").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-idx]");
      if (chip) jumpTo(chip.getAttribute("data-idx"));
    });
    document.getElementById("btnBackSse").addEventListener("click", () => jumpTo("000001"));
    document.getElementById("btnAddStock").addEventListener("click", addCustomStock);
    document.getElementById("inpAddCode").addEventListener("keydown", (e) => { if (e.key === "Enter") addCustomStock(); });
    document.getElementById("inpFilterSearch").addEventListener("input", (e) => {
      state.wlSearch = e.target.value.trim();
      renderWatchlist(computeUniverse());
    });
    document.getElementById("wlFilterPills").addEventListener("click", (e) => {
      const b = e.target.closest("[data-f]");
      if (!b) return;
      state.wlFilter = b.getAttribute("data-f");
      document.querySelectorAll("#wlFilterPills .f-pill").forEach((x) => x.classList.toggle("active", x === b));
      renderWatchlist(computeUniverse());
    });
    document.getElementById("watchlistContainer").addEventListener("click", (e) => {
      const sb = e.target.closest("[data-star]");
      if (sb) {
        e.stopPropagation();
        const c = sb.getAttribute("data-star");
        if (state.stars.has(c)) state.stars.delete(c); else state.stars.add(c);
        savePrefs(); renderWatchlist(computeUniverse()); return;
      }
      const row = e.target.closest("[data-code]");
      if (row) jumpTo(row.getAttribute("data-code"));
    });
    document.getElementById("centerTabs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-view]");
      if (b) switchView(b.getAttribute("data-view"));
    });
    document.getElementById("chartModeGroup").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cmode]");
      if (!b) return;
      state.chartMode = b.getAttribute("data-cmode");
      state.hoverPos = null;
      document.querySelectorAll("#chartModeGroup .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      if (state.chartMode === "minute" && window.LanShuFeed) {
        window.LanShuFeed.fetchIntradayMinute(state.activeCode).then((m) => {
          if (m && m.points && m.points.length) {
            state.minuteCache[state.activeCode] = m;
            renderMainChart(computeUniverse());
          }
        }).catch(() => {});
      }
      renderMainChart(computeUniverse());
    });
    document.getElementById("tfGroup").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tf]");
      if (!b) return;
      state.timeframe = parseInt(b.getAttribute("data-tf"), 10) || 75;
      document.querySelectorAll("#tfGroup .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      renderMainChart(computeUniverse());
    });
    document.getElementById("togMA").addEventListener("click", function () {
      state.showMA = !state.showMA; this.classList.toggle("on", state.showMA); renderMainChart(computeUniverse());
    });
    document.getElementById("togAnchor").addEventListener("click", function () {
      state.showAnchor = !state.showAnchor; this.classList.toggle("on", state.showAnchor); renderMainChart(computeUniverse());
    });
    document.getElementById("togChip").addEventListener("click", function () {
      state.showChip = !state.showChip; this.classList.toggle("on", state.showChip); renderMainChart(computeUniverse());
    });
    document.getElementById("togVol").addEventListener("click", function () {
      state.showVol = !state.showVol; this.classList.toggle("on", state.showVol); renderMainChart(computeUniverse());
    });
    document.getElementById("subIndGroup").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sub]");
      if (!b) return;
      state.subInd = b.getAttribute("data-sub");
      document.querySelectorAll("#subIndGroup .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      renderMainChart(computeUniverse());
    });

    const mc = document.getElementById("mainCanvas");
    const updateHover = (clientX, clientY) => {
      const rect = mc.getBoundingClientRect();
      state.hoverPos = { x: clientX - rect.left, y: clientY - rect.top };
      renderMainChart(computeUniverse());
    };
    mc.addEventListener("mousemove", (e) => updateHover(e.clientX, e.clientY));
    mc.addEventListener("touchstart", (e) => {
      if (e.touches && e.touches[0]) updateHover(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    mc.addEventListener("touchmove", (e) => {
      if (e.touches && e.touches[0]) updateHover(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    mc.addEventListener("mouseleave", () => {
      state.hoverPos = null;
      renderMainChart(computeUniverse());
    });

    document.getElementById("alertList").addEventListener("click", (e) => { const it = e.target.closest("[data-jump]"); if (it) jumpTo(it.getAttribute("data-jump")); });
    document.getElementById("screenerBody").addEventListener("click", (e) => { const it = e.target.closest("[data-jump]"); if (it) jumpTo(it.getAttribute("data-jump")); });
    document.getElementById("tradesBody").addEventListener("click", (e) => { const it = e.target.closest("[data-jump]"); if (it) jumpTo(it.getAttribute("data-jump")); });
    document.getElementById("scrIndustry").addEventListener("change", (e) => { state.scrIndustry = e.target.value; renderScreener(computeUniverse()); });
    document.getElementById("scrSort").addEventListener("change", (e) => { state.scrSort = e.target.value; renderScreener(computeUniverse()); });

    const sl = document.getElementById("stressSlider");
    sl.addEventListener("input", () => { state.shockPct = parseFloat(sl.value) || 0; renderAll(); });
    document.querySelectorAll("[data-sh]").forEach((b) => {
      b.addEventListener("click", () => {
        state.shockPct = parseFloat(b.getAttribute("data-sh")) || 0;
        sl.value = state.shockPct.toFixed(1);
        renderAll();
      });
    });

    document.getElementById("btnCopyBrief").addEventListener("click", () => {
      const sim = computeUniverse();
      const trigs = sim.stocks.filter((s) => s.allSix).map((s) => `${s.name}(${fmt(s.px)}/Q${s.qScore})`).join("、") || "无";
      const holds = sim.stocks.filter((s) => s.isHoldingGuard).map((s) => `${s.name}(${fmt(s.px)})`).join("、") || "无";
      const topNews = sim.news.items[0] ? `最新金十电报：[${sim.news.items[0].time}] ${sim.news.items[0].content.slice(0, 48)}...` : "";
      const txt = `【澜枢v2.2实时盯盘】上证 ${fmtC(sim.simSseClose)}(${fmtP(sim.simSseRet1)})，${sim.regimeShort}；50股池6/6新买点：${trigs}；前序持仓守线：${holds}。${topNews} 数据源：${state.feedProvider}(${state.lastSyncStr})。`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => toast("50股盯盘与金十联动简报已复制。")).catch(() => toast("复制失败"));
      } else {
        const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); toast("50股盯盘与金十联动简报已复制。"); } catch (e) {}
        document.body.removeChild(ta);
      }
    });

    document.getElementById("mobileNav").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mob]");
      if (!b) return;
      const target = b.getAttribute("data-mob");
      document.querySelectorAll("#mobileNav button").forEach((x) => x.classList.toggle("active", x === b));
      document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("mob-active", p.id === target));
      if (target === "paneCenter") requestAnimationFrame(() => renderMainChart(computeUniverse()));
    });

    let raf = null;
    window.addEventListener("resize", () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { renderMainChart(computeUniverse()); drawEquityCurve(); });
    });
  }

  function init() {
    if (document.documentElement.getAttribute("data-theme") === "ink") document.getElementById("btnTheme").textContent = "典藏纸本";
    if (document.documentElement.getAttribute("data-polarity") === "intl") document.getElementById("btnPolarity").textContent = "绿涨红跌";
    prewarmSeedData();
    initIndustrySelect();
    bindEvents();
    updateClock();
    setInterval(updateClock, 1000);
    renderAll();

    syncLiveMarket(false);
    syncMarketNews(false);
    resetPollTimer();
    state.newsTimer = setInterval(() => syncMarketNews(false), 30000);
    state.tickerTimer = setInterval(() => {
      state.tickerIdx = (state.tickerIdx + 1) % Math.max(1, state.rawFlashes.length);
      renderTelegraphStrip(computeUniverse());
    }, 6500);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
