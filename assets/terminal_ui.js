"use strict";
(function () {
  const RAW = window.RAW_DATASET;
  const state = {
    data: JSON.parse(JSON.stringify(RAW)),
    liveQuotes: {},
    minuteCache: {},
    feedOnline: false,
    feedProvider: "2026-12-07 核验基线",
    lastSyncStr: "核验基线",
    pollMs: 5000,
    pollTimer: null,
    shockPct: 0,
    activeView: "viewChart",
    activeCode: "000001",
    selectedStock: "600941",
    chartMode: "kline", // kline | minute
    timeframe: 75,
    showMA: true,
    showAnchor: true,
    showVol: true,
    wlFilter: "all",
    wlSearch: "",
    scrIndustry: "ALL",
    scrSort: "priority",
    hoverIdx: null,
    stars: new Set(["600941", "601857", "300760", "000333", "688981"]),
    prevPrices: {},
    alerts: []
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
  const clsD = (v) => (v > 0.0001 ? "up" : (v < -0.0001 ? "down" : "muted"));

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
    { d: "12-08~09", t: "汇川技术中期分红除权 (10派2.6元) · 海外议息窗口", tag: "除权/波动" },
    { d: "12-11", t: "沪深300/科创50/中证A500 收盘后 1.72万亿被动调仓生效", tag: "调样兑现" },
    { d: "12-17", t: "交通银行 131.78亿股 (1,188.69亿) 定增解禁 · 冻结新开仓", tag: "解禁冻结" },
    { d: "12-28", t: "国际复材 441.6亿解禁及12只超70%比例小盘解禁排雷", tag: "月末流动性" }
  ];

  const TRUTH_AUDIT = [
    { ok: true, t: "拒绝3667追高 & 创业板3日跌-7.38%预警成立" },
    { ok: true, t: "美的集团90.29踩线企稳，12-04触发后逆势浮盈" },
    { ok: true, t: "源杰科技调样前兑现重挫-7.7%、中际旭创3日跌-17.19%" },
    { ok: true, t: "九阳股份一字跌停后严禁抄底，再跌-11.68%" },
    { ok: false, t: "上证12-07微破MA20(3602.34)，降级为守MA10黄灯防守" },
    { ok: false, t: "贵州茅台未深回调即破1500，观察带已上移至1465-1498" }
  ];

  function buildGates(s, px, ret1, ma5, ma20, bias20, minDd3, sseGateOpen) {
    const g1 = sseGateOpen;
    const g2 = !s.name.includes("ST") && (s.pe === null || s.pe > 0) && !s.unlock_freeze;
    const g3 = ma20 > s.ma50 && s.ma50_slope5 >= -0.05 && px >= 0.98 * ma20;
    const g4 = s.rs20_pct > 0;
    const g5 = minDd3 <= -3.5 && minDd3 >= -15.5;
    const g6 = px > ma5 && ret1 >= 0.5 && bias20 <= 8.0;
    return [
      { id: "G1", name: "G1 大盘门控", pass: g1, val: g1 ? "通过(守MA10/20)" : "断路器空仓" },
      { id: "G2", name: "G2 排雷与盈利", pass: g2, val: s.unlock_freeze ? "解禁/退市冻结" : (s.pe > 0 ? `PE ${fmt(s.pe,1)}x` : `亏损(${fmt(s.pe,1)}x)`) },
      { id: "G3", name: "G3 均线多头", pass: g3, val: `MA20 ${fmt(ma20)} ${ma20 > s.ma50 ? ">" : "<"} MA50 ${fmt(s.ma50)}` },
      { id: "G4", name: "G4 相对超额", pass: g4, val: `RS20 ${fmtP(s.rs20_pct,1)}` },
      { id: "G5", name: "G5 回踩深度", pass: g5, val: `3日最深 ${fmtP(minDd3,1)}` },
      { id: "G6", name: "G6 阳线低乖离", pass: g6, val: `${fmtP(ret1,1)} · Bias ${fmtP(bias20,1)}` }
    ];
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
      if (s.code === "688121") {
        return Object.assign({}, s, {
          px: s.close_1207, ret1: 0, simMa5: s.ma5, simMa20: s.ma20,
          simBias: s.bias20_pct, simMinDd3: s.min_dd20_3d_pct,
          simCat: "freeze", simLabel: "退市对照", simRuleA: false, simRuleC: false,
          live: null, gates: buildGates(s, s.close_1207, 0, s.ma5, s.ma20, s.bias20_pct, s.min_dd20_3d_pct, gateOpen)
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
      const gates = buildGates(sWithPe, px, ret1, simMa5, simMa20, simBias, simMinDd3, gateOpen);
      const allSix = gates.every((g) => g.pass);
      const holding = (!q && state.shockPct === 0 && s.rule_a_1204) || (s.rule_a_1204 && gateOpen && px >= 0.98 * simMa20 && simBias <= 8.5);
      const simRuleA = gateOpen && !s.unlock_freeze && (allSix || (!q && state.shockPct === 0 ? s.rule_a_1207 : holding && px >= simMa5));
      const simRuleC = !s.unlock_freeze && (simBias >= 22 || (px < s.ma50 && ret1 >= 4.0) || (!q && state.shockPct === 0 && s.rule_c_1207));
      const simRuleB = !simRuleC && !simRuleA && simMa20 < s.ma50 && s.ma50_slope5 < 0 && px < simMa20 && px >= simMa5;

      let simCat = s.cat, simLabel = s.cat_label;
      if (s.unlock_freeze) { simCat = "freeze"; simLabel = s.cat_label || "解禁冻结"; }
      else if (simRuleA) { simCat = "trig"; simLabel = (!q && state.shockPct === 0) ? s.cat_label : "Rule A 实时达标"; }
      else if (simRuleC) { simCat = "trap"; simLabel = simBias >= 22 ? `Rule C 高乖离(${fmtP(simBias,1)})` : "Rule C 空头急拉"; }
      else if (simRuleB) { simCat = "trap"; simLabel = "Rule B 下跌中继"; }
      else if (gates[1].pass && gates[2].pass && gates[3].pass) {
        simCat = "watch";
        simLabel = !gateOpen ? "大盘断路冻结" : (gates[4].pass ? "回踩就绪·待阳线" : "多头观察·勿追高");
      } else if (gates[1].pass && (px >= simMa20 || simMa20 >= s.ma50 * 0.985)) {
        simCat = "repair"; simLabel = "结构修复中";
      } else {
        simCat = "trap"; simLabel = "左侧空头回避";
      }
      return Object.assign({}, sWithPe, {
        px, ret1, simMa5, simMa20, simBias, simMinDd3,
        simCat, simLabel, simRuleA, simRuleC, live: q, gates
      });
    });

    return { simSseClose, simSseRet1, simMa5, simMa10, simMa20, gateOpen, brokenL1, regimeState, regimeShort, posCap, stocks };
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
      st.textContent = "基线快照 · 点击重连";
    }
    document.getElementById("lastTickTime").textContent = `数据源：${state.feedProvider} (${state.lastSyncStr})`;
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

  function renderWatchlist(sim) {
    const all = sim.stocks;
    document.getElementById("cAll").textContent = String(all.length);
    document.getElementById("cTrig").textContent = String(all.filter((s) => s.simCat === "trig").length);
    document.getElementById("cWatch").textContent = String(all.filter((s) => s.simCat === "watch").length);
    document.getElementById("cTrap").textContent = String(all.filter((s) => s.simCat === "trap").length);
    document.getElementById("cStar").textContent = String(state.stars.size);

    let rows = all.filter((s) => {
      if (state.wlFilter === "star" && !state.stars.has(s.code)) return false;
      if (state.wlFilter !== "all" && state.wlFilter !== "star" && s.simCat !== state.wlFilter) return false;
      if (state.wlSearch) {
        const q = state.wlSearch.toLowerCase();
        if (!`${s.code} ${s.name} ${s.sector} ${s.simLabel}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const rank = { trig: 1, watch: 2, repair: 3, trap: 4, freeze: 5 };
    rows.sort((a, b) => (rank[a.simCat] - rank[b.simCat]) || (a.priority - b.priority));

    const box = document.getElementById("watchlistContainer");
    box.innerHTML = rows.map((s) => {
      const sel = s.code === state.selectedStock;
      const star = state.stars.has(s.code);
      const dotCol = s.simCat === "trig" ? "var(--celadon)" : (s.simCat === "watch" ? "var(--ochre)" : (s.simCat === "trap" ? "var(--cinnabar)" : "var(--ink-4)"));
      const prev = state.prevPrices[s.code];
      const flashCls = (prev && s.px > prev) ? "flash-up" : ((prev && s.px < prev) ? "flash-down" : "");
      const chgCls = s.ret1 > 0.001 ? "up" : (s.ret1 < -0.001 ? "down" : "flat");
      return `<div class="wl-row ${sel ? "selected" : ""} ${flashCls}" data-code="${s.code}">
        <button type="button" class="star-mini ${star ? "on" : ""}" data-star="${s.code}">${star ? "★" : "☆"}</button>
        <div class="wl-name-wrap">
          <div class="wl-name"><span class="sig-dot" style="background:${dotCol};"></span><span>${s.name}</span></div>
          <div class="wl-sub num">${s.code} · ${s.sw_industry} · B:${fmtP(s.simBias,1)}</div>
        </div>
        <div class="wl-px num">${fmt(s.px)}</div>
        <div class="wl-chg"><span class="chg-pill num ${chgCls}">${fmtP(s.ret1,2)}</span></div>
      </div>`;
    }).join("");
  }

  function renderRightPanel(sim) {
    const s = sim.stocks.find((x) => x.code === state.selectedStock) || sim.stocks[0];
    if (!s) return;
    document.getElementById("rStockTitle").textContent = `${s.name} (${s.code})`;
    document.getElementById("rBoardTag").textContent = `${s.sector} · ${s.board}`;
    const q = s.live;
    document.getElementById("rBookStatus").textContent = q && q.bids && q.bids.length ? `五档实时 · ${q.source}` : "盘口(等待开盘/离线)";

    const bookEl = document.getElementById("orderBookBox");
    if (q && q.asks && q.asks.length && q.bids && q.bids.length) {
      const maxVol = Math.max(1, ...q.asks.map((x) => x.vol), ...q.bids.map((x) => x.vol));
      const askRows = [4, 3, 2, 1, 0].map((i) => {
        const a = q.asks[i];
        const w = Math.min(100, Math.round((a.vol / maxVol) * 100));
        return `<div class="book-row">
          <span class="muted">卖${i + 1}</span>
          <span class="${clsD(a.px - q.prevClose)}">${a.px > 0 ? fmt(a.px) : "--"}</span>
          <div class="book-bar-wrap"><div class="book-bar ask" style="width:${w}%"></div></div>
          <span style="text-align:right;">${a.vol}</span>
        </div>`;
      }).join("");
      const bidRows = [0, 1, 2, 3, 4].map((i) => {
        const b = q.bids[i];
        const w = Math.min(100, Math.round((b.vol / maxVol) * 100));
        return `<div class="book-row">
          <span class="muted">买${i + 1}</span>
          <span class="${clsD(b.px - q.prevClose)}">${b.px > 0 ? fmt(b.px) : "--"}</span>
          <div class="book-bar-wrap"><div class="book-bar bid" style="width:${w}%"></div></div>
          <span style="text-align:right;">${b.vol}</span>
        </div>`;
      }).join("");
      bookEl.innerHTML = `${askRows}
        <div class="book-mid">
          <strong class="${clsD(s.ret1)}" style="font-size:15px;">${fmt(s.px)}</strong>
          <span class="${clsD(s.ret1)}">${fmtP(s.ret1)} (${q.chg >= 0 ? "+" : ""}${fmt(q.chg)})</span>
        </div>
        ${bidRows}`;
    } else {
      bookEl.innerHTML = `<div class="book-mid" style="margin-top:0;">
        <strong class="${clsD(s.ret1)}" style="font-size:16px;">${fmt(s.px)}</strong>
        <span class="${clsD(s.ret1)}">${fmtP(s.ret1)}</span>
      </div>
      <div class="muted" style="font-size:11px;padding:4px 0;">当前为收盘核验基线；在公网浏览器打开时自动接入腾讯财经实时五档委买/委卖盘口。</div>`;
    }

    const barsArr = state.data.stock_bars[s.code] || [];
    const lb = barsArr.length ? barsArr[barsArr.length - 1] : null;
    const kv = [
      ["今开", q ? fmt(q.open) : (lb ? fmt(lb.o) : fmt(s.px))],
      ["昨收", q ? fmt(q.prevClose) : fmt(s.close_1207 / (1 + s.ret1_1207_pct / 100))],
      ["最高", q ? fmt(q.high) : (lb ? fmt(lb.h) : "--")],
      ["最低", q ? fmt(q.low) : (lb ? fmt(lb.l) : "--")],
      ["成交", q ? `${fmt(q.amountYi)} 亿` : (lb && lb.v > 0 ? `${fmt(lb.v / 10000, 1)} 万手` : "--")],
      ["换手率", q && q.turnover !== null ? `${fmt(q.turnover)}%` : `Bias ${fmtP(s.simBias, 1)}`],
      ["市盈率", s.pe > 0 ? `${fmt(s.pe, 1)}x` : `亏损(${fmt(s.pe, 1)})`],
      ["股息率", `${fmt(s.div_yield, 2)}%`]
    ];
    document.getElementById("kvSnapshot").innerHTML = kv.map(([k, v]) => `<div class="kv-item"><span class="muted">${k}</span><strong>${v}</strong></div>`).join("");

    const passCnt = s.gates.filter((g) => g.pass).length;
    const vEl = document.getElementById("rVerdictLabel");
    vEl.textContent = s.simLabel;
    vEl.className = s.simCat === "trig" ? "celadon" : (s.simCat === "trap" ? "cinnabar" : "ochre");
    document.getElementById("rGateScore").textContent = `${passCnt}/6 通过`;

    const floorMa20 = +(0.98 * s.simMa20).toFixed(2);
    const hardStop = +Math.max(s.px * 0.935, floorMa20).toFixed(2);
    const distStop = s.px > 0 ? ((hardStop / s.px) - 1) * 100 : 0;
    document.getElementById("rStopPx").textContent = s.code === "688121" ? "已停牌" : `${fmt(hardStop)} 元`;
    document.getElementById("rStopDist").textContent = s.code === "688121" ? "--" : fmtP(distStop, 2);

    let msg = "";
    if (s.code === "688121") msg = "科创板退市对照样本，永久剔除。";
    else if (s.unlock_freeze) msg = `解禁事件冻结期，严禁新开仓；待解禁落地守住 MA20(${fmt(s.simMa20)}) 再评估。`;
    else if (s.simCat === "trig") msg = `满足 Rule A 六维门控！总仓位受大盘 ${sim.posCap} 约束，非一字涨停分仓 ≤15% 介入，跌破 ${fmt(hardStop)} 严格止损。`;
    else if (s.simCat === "watch") msg = s.gates[4].pass
      ? `回踩深度已达标(${fmtP(s.simMinDd3,1)})，盯盘等待放量收阳(≥+0.5%)站上 MA5(${fmt(s.simMa5)}) 触发买点。`
      : `多头趋势但回撤不足 -3.5%，拒绝追高；耐心等回踩 MA20(${fmt(s.simMa20)}) 上沿企稳。`;
    else if (s.simCat === "repair") msg = `均线修复中，待 MA20(${fmt(s.simMa20)}) 上穿 MA50(${fmt(s.ma50)}) 且 RS20 转正后再看右侧回踩。`;
    else msg = s.simRuleC ? `触发 Rule C 高危追高/脉冲警报，严禁追板或抄底空头急拉！` : `中期空头排列，保持 0 仓位左侧回避。`;
    document.getElementById("rTrigText").textContent = msg;

    document.getElementById("gateList").innerHTML = s.gates.map((g) => `
      <div class="gate-row" data-gid="${g.id}" style="cursor:pointer;" title="开启讲解时点击查看该门控教学">
        <span><strong style="color:${g.pass ? "var(--celadon)" : "var(--cinnabar)"};margin-right:5px;">${g.pass ? "✓" : "✕"}</strong>${g.name}</span>
        <span class="num" style="color:${g.pass ? "var(--ink-2)" : "var(--cinnabar)"};">${g.val}</span>
      </div>
    `).join("");
  }

  function renderAlerts(sim) {
    const items = [];
    const trigs = sim.stocks.filter((s) => s.simCat === "trig");
    const ready = sim.stocks.filter((s) => s.simCat === "watch" && s.gates[4].pass);
    const traps = sim.stocks.filter((s) => s.simRuleC);
    trigs.forEach((s) => items.push({ type: "buy", tag: "Rule A", code: s.code, text: `${s.name}(${s.code}) ${fmt(s.px)} (${fmtP(s.ret1)}) · Bias ${fmtP(s.simBias,1)} · 止损 ${fmt(Math.max(s.px*0.935, 0.98*s.simMa20))}` }));
    ready.forEach((s) => items.push({ type: "info", tag: "待阳线", code: s.code, text: `${s.name}(${s.code}) ${fmt(s.px)} · 回踩到位，站上 MA5(${fmt(s.simMa5)}) 即触发` }));
    traps.forEach((s) => items.push({ type: "trap", tag: "Rule C", code: s.code, text: `${s.name}(${s.code}) ${fmt(s.px)} (${fmtP(s.ret1)}) · 高危陷阱拦截 (Bias ${fmtP(s.simBias,1)})` }));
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

  function getActiveSeries(sim) {
    const code = state.activeCode;
    const isIdx = ["000001", "399001", "399006", "000300"].includes(code);
    if (isIdx) {
      const names = { "000001": "上证综合指数", "399001": "深证成指", "399006": "创业板指", "000300": "沪深300" };
      const q = state.liveQuotes[code];
      const px = code === "000001" ? sim.simSseClose : (q ? q.price : state.data.indices_1207[code === "399001" ? "szse" : (code === "399006" ? "chinext" : "csi300")].close_1207);
      const pct = code === "000001" ? sim.simSseRet1 : (q ? q.pct : state.data.indices_1207[code === "399001" ? "szse" : (code === "399006" ? "chinext" : "csi300")].ret1_pct);
      const bars = (code === "000001" ? state.data.sse_bars : (state.data.stock_bars[code] || state.data.sse_bars)).map((b, i, arr) => {
        if (i === arr.length - 1 && (q || state.shockPct !== 0)) {
          return Object.assign({}, b, { c: px, h: Math.max(b.h, px), l: Math.min(b.l, px), ma5: code === "000001" ? sim.simMa5 : b.ma5, ma20: code === "000001" ? sim.simMa20 : b.ma20 });
        }
        return b;
      });
      return {
        isIndex: true, code, title: `${names[code]} (${code})`, px, pct,
        meta: code === "000001" ? `W底左脚 3455.04 · 颈线 3674.49 · MA10 ${fmt(sim.simMa10)}` : `指数实时追踪`,
        slowLbl: "MA60", bars: bars.slice(-state.timeframe), trades: []
      };
    }
    const s = sim.stocks.find((x) => x.code === code) || sim.stocks[0];
    const raw = state.data.stock_bars[s.code] || [];
    const bars = raw.map((b, i, arr) => {
      if (i === arr.length - 1 && (s.live || state.shockPct !== 0)) {
        return Object.assign({}, b, { c: s.px, h: Math.max(b.h, s.px), l: Math.min(b.l, s.px), ma5: s.simMa5, ma20: s.simMa20 });
      }
      return b;
    });
    return {
      isIndex: false, stock: s, code: s.code, title: `${s.name} (${s.code} · ${s.sector})`,
      px: s.px, pct: s.ret1,
      meta: `${s.simLabel} · Bias20 ${fmtP(s.simBias,1)} · RS20 ${fmtP(s.rs20_pct,1)}`,
      slowLbl: "MA50", bars: bars.slice(-Math.min(state.timeframe, bars.length)),
      trades: state.data.backtest_34.trades_rule_a.filter((t) => t.code === s.code)
    };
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
    document.getElementById("hSlowLbl").textContent = series.slowLbl;

    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(300, rect.width);
    const H = Math.max(220, rect.height);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const cs = getComputedStyle(document.documentElement);
    const cInk = cs.getPropertyValue("--ink").trim();
    const cMuted = cs.getPropertyValue("--ink-3").trim();
    const cRule = cs.getPropertyValue("--rule").trim();
    const cRuleS = cs.getPropertyValue("--rule-strong").trim();
    const cUp = cs.getPropertyValue("--up").trim();
    const cDown = cs.getPropertyValue("--down").trim();
    const cCin = cs.getPropertyValue("--cinnabar").trim();
    const cCel = cs.getPropertyValue("--celadon").trim();
    const cOch = cs.getPropertyValue("--ochre").trim();
    const cPanel = cs.getPropertyValue("--panel").trim();
    ctx.clearRect(0, 0, W, H);

    if (state.chartMode === "minute") {
      drawMinuteChart(ctx, W, H, series, { cInk, cMuted, cRule, cRuleS, cUp, cDown, cCin, cCel, cOch });
      return;
    }

    const bars = series.bars;
    if (!bars || !bars.length) return;
    const hi = (state.hoverIdx !== null && state.hoverIdx < bars.length) ? state.hoverIdx : bars.length - 1;
    const hb = bars[hi];
    document.getElementById("hDate").textContent = hb.d;
    document.getElementById("hOpen").textContent = fmt(hb.o);
    document.getElementById("hHigh").textContent = fmt(hb.h);
    document.getElementById("hLow").textContent = fmt(hb.l);
    document.getElementById("hClose").textContent = fmt(hb.c);
    document.getElementById("hMa5").textContent = fmt(hb.ma5);
    document.getElementById("hMa20").textContent = fmt(hb.ma20);
    document.getElementById("hMaSlow").textContent = fmt(series.isIndex ? hb.ma60 : hb.ma50);

    const padL = 12, padR = 64, padT = 16, padB = 22;
    const hasVol = state.showVol;
    const mainH = hasVol ? (H - padT - padB) * 0.77 : (H - padT - padB);
    const volTop = padT + mainH + 10;
    const volH = hasVol ? (H - padB - volTop) : 0;
    const plotW = W - padL - padR;

    let minP = Infinity, maxP = -Infinity, maxV = 1;
    bars.forEach((b) => {
      minP = Math.min(minP, b.l, b.c);
      maxP = Math.max(maxP, b.h, b.c);
      if (state.showMA) {
        [b.ma5, b.ma20, series.isIndex ? b.ma60 : b.ma50].forEach((m) => {
          if (m) { minP = Math.min(minP, m); maxP = Math.max(maxP, m); }
        });
      }
      if (b.v > maxV) maxV = b.v;
    });
    if (series.code === "000001" && state.showAnchor) {
      minP = Math.min(minP, 3440); maxP = Math.max(maxP, 3695);
    }
    const padP = (maxP - minP || 1) * 0.07;
    minP -= padP; maxP += padP;
    const xOf = (i) => padL + ((i + 0.5) / bars.length) * plotW;
    const yOf = (p) => padT + (1 - (p - minP) / (maxP - minP)) * mainH;

    ctx.font = '10.5px "JetBrains Mono", monospace';
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    for (let g = 0; g <= 4; g++) {
      const pv = minP + (g / 4) * (maxP - minP);
      const y = yOf(pv);
      ctx.save(); ctx.strokeStyle = cRule; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke(); ctx.restore();
      ctx.fillStyle = cMuted;
      ctx.fillText(pv >= 1000 ? pv.toFixed(0) : pv.toFixed(2), W - padR + 6, y);
    }

    if (state.showAnchor) {
      if (series.code === "000001") {
        const yT = yOf(3565), yB = yOf(3505);
        ctx.save();
        ctx.fillStyle = cs.getPropertyValue("--celadon-bg").trim();
        ctx.fillRect(padL, yT, plotW, Math.max(2, yB - yT));
        ctx.fillStyle = cCel; ctx.font = '10.5px "Inter", sans-serif';
        ctx.fillText("黄金右脚 3505-3565", padL + 6, yT + 10);
        const yN = yOf(3674.49);
        ctx.strokeStyle = cMuted; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(padL, yN); ctx.lineTo(W - padR, yN); ctx.stroke();
        ctx.fillStyle = cMuted; ctx.fillText("颈线 3674.49", padL + 6, yN - 7);
        const yL = yOf(3455.04);
        ctx.strokeStyle = cCin; ctx.lineWidth = 1.1; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(padL, yL); ctx.lineTo(W - padR, yL); ctx.stroke();
        ctx.fillStyle = cCin; ctx.fillText("左脚证伪线 3455.04", padL + 6, yL - 7);
        ctx.restore();
      } else if (series.stock && series.stock.code !== "688121") {
        const s = series.stock;
        const yT = yOf(s.simMa20 * 1.03), yB = yOf(s.simMa20 * 0.98);
        ctx.save();
        ctx.fillStyle = cs.getPropertyValue("--celadon-bg").trim();
        ctx.fillRect(padL, yT, plotW, Math.max(2, yB - yT));
        const stop = Math.max(s.px * 0.935, 0.98 * s.simMa20);
        if (stop >= minP && stop <= maxP) {
          const yS = yOf(stop);
          ctx.strokeStyle = cCin; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(padL, yS); ctx.lineTo(W - padR, yS); ctx.stroke();
          ctx.fillStyle = cCin; ctx.font = '10.5px "JetBrains Mono", monospace';
          ctx.fillText(`硬止损 ${fmt(stop)}`, padL + 6, yS - 7);
        }
        ctx.restore();
      }
    }

    const bw = Math.max(2.5, Math.min(10, (plotW / bars.length) * 0.62));
    bars.forEach((b, i) => {
      const x = xOf(i);
      const isUp = b.c >= b.o;
      const col = isUp ? cUp : cDown;
      const yH = yOf(b.h), yL = yOf(b.l), yO = yOf(b.o), yC = yOf(b.c);
      const top = Math.min(yO, yC), bh = Math.max(1.2, Math.abs(yC - yO));
      ctx.strokeStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, yH); ctx.lineTo(x, top); ctx.moveTo(x, top + bh); ctx.lineTo(x, yL); ctx.stroke();
      if (isUp) {
        ctx.fillStyle = cPanel; ctx.fillRect(x - bw / 2, top, bw, bh); ctx.strokeRect(x - bw / 2, top, bw, bh);
      } else {
        ctx.fillStyle = col; ctx.fillRect(x - bw / 2, top, bw, bh);
      }
    });

    if (state.showMA) {
      const line = (key, col, w, dash) => {
        ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = w; if (dash) ctx.setLineDash(dash);
        ctx.beginPath(); let st = false;
        bars.forEach((b, i) => { if (!b[key]) return; const x = xOf(i), y = yOf(b[key]); if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y); });
        ctx.stroke(); ctx.restore();
      };
      line("ma5", cInk, 1, [2, 2]);
      line("ma20", cCin, 1.5, null);
      line(series.isIndex ? "ma60" : "ma50", cCel, 1.3, null);
    }

    if (!series.isIndex && series.trades.length) {
      series.trades.forEach((tr) => {
        const ei = bars.findIndex((b) => b.d === tr.entry_date);
        const xi = bars.findIndex((b) => b.d === tr.exit_date);
        ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = "center";
        if (ei >= 0) { ctx.fillStyle = cCel; ctx.fillText("▲买", xOf(ei), yOf(bars[ei].l) + 12); }
        if (xi >= 0 && tr.reason !== "区间期末持仓盯市") { ctx.fillStyle = cCin; ctx.fillText("▼卖", xOf(xi), yOf(bars[xi].h) - 8); }
      });
    }

    if (hasVol) {
      ctx.save(); ctx.strokeStyle = cRuleS;
      ctx.beginPath(); ctx.moveTo(padL, volTop - 4); ctx.lineTo(W - padR, volTop - 4); ctx.stroke();
      bars.forEach((b, i) => {
        const vh = b.v > 0 ? Math.max(2, (b.v / maxV) * volH) : 2;
        ctx.fillStyle = b.c >= b.o ? cUp : cDown; ctx.globalAlpha = b.v > 0 ? 0.52 : 0.16;
        ctx.fillRect(xOf(i) - bw / 2, volTop + volH - vh, bw, vh);
      });
      ctx.restore();
    }

    ctx.fillStyle = cMuted; ctx.font = '10px "JetBrains Mono", monospace'; ctx.textAlign = "center";
    for (let t = 0; t < 5; t++) {
      const idx = Math.round((t / 4) * (bars.length - 1));
      ctx.fillText(bars[idx].d.slice(5), xOf(idx), H - 8);
    }

    const tip = document.getElementById("mainTip");
    if (state.hoverIdx !== null && state.hoverIdx >= 0 && state.hoverIdx < bars.length) {
      const b = bars[state.hoverIdx];
      const cx = xOf(state.hoverIdx), cy = yOf(b.c);
      ctx.save(); ctx.strokeStyle = cRuleS; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, H - padB); ctx.moveTo(padL, cy); ctx.lineTo(W - padR, cy); ctx.stroke();
      ctx.fillStyle = cCin; ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      const bias = b.ma20 ? ((b.c / b.ma20 - 1) * 100) : 0;
      tip.innerHTML = `<strong>${b.d}</strong><br>收 ${fmt(b.c)} · 开 ${fmt(b.o)}<br>高 ${fmt(b.h)} · 低 ${fmt(b.l)}<br>Bias20 <strong>${fmtP(bias,1)}</strong>`;
      tip.classList.add("show");
      tip.style.left = `${cx > W * 0.58 ? Math.max(10, cx - 165) : Math.min(W - 180, cx + 14)}px`;
    } else tip.classList.remove("show");
  }

  function drawMinuteChart(ctx, W, H, series, cols) {
    const cache = state.minuteCache[series.code];
    const padL = 12, padR = 64, padT = 18, padB = 22;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    if (!cache || !cache.points || !cache.points.length) {
      ctx.fillStyle = cols.cMuted; ctx.font = '12px "Inter", sans-serif'; ctx.textAlign = "center";
      ctx.fillText("正在自主拉取实时分时走势（需公网访问腾讯行情接口，盘前或离线环境请切换「日K波段」）", W / 2, H / 2);
      return;
    }
    const pts = cache.points;
    const ref = cache.prevClose || pts[0].px;
    let maxDev = 0.005;
    pts.forEach((p) => { maxDev = Math.max(maxDev, Math.abs(p.px - ref) / ref, Math.abs(p.vwap - ref) / ref); });
    const minP = ref * (1 - maxDev * 1.12), maxP = ref * (1 + maxDev * 1.12);
    const totalSlots = Math.max(240, pts.length);
    const xOf = (i) => padL + (i / (totalSlots - 1)) * plotW;
    const yOf = (p) => padT + (1 - (p - minP) / (maxP - minP)) * plotH;

    const yRef = yOf(ref);
    ctx.save(); ctx.strokeStyle = cols.cRuleS; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(padL, yRef); ctx.lineTo(W - padR, yRef); ctx.stroke(); ctx.restore();
    ctx.fillStyle = cols.cMuted; ctx.font = '10.5px "JetBrains Mono", monospace'; ctx.textAlign = "left";
    ctx.fillText(fmt(maxP), W - padR + 6, padT + 6);
    ctx.fillText(fmt(ref), W - padR + 6, yRef);
    ctx.fillText(fmt(minP), W - padR + 6, H - padB - 4);

    // VWAP
    ctx.save(); ctx.strokeStyle = cols.cOch; ctx.lineWidth = 1.2;
    ctx.beginPath();
    pts.forEach((p, i) => { const x = xOf(i), y = yOf(p.vwap); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.stroke(); ctx.restore();

    // Live Price
    ctx.save(); ctx.strokeStyle = cols.cInk; ctx.lineWidth = 1.65;
    ctx.beginPath();
    pts.forEach((p, i) => { const x = xOf(i), y = yOf(p.px); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.stroke(); ctx.restore();

    ctx.fillStyle = cols.cMuted; ctx.textAlign = "center";
    [["09:30", 0], ["11:30/13:00", 120], ["15:00", 239]].forEach(([lbl, idx]) => {
      ctx.fillText(lbl, xOf(idx), H - 8);
    });
  }

  function renderScreener(sim) {
    let rows = sim.stocks.filter((s) => state.scrIndustry === "ALL" || s.sw_industry === state.scrIndustry);
    const rank = { trig: 1, watch: 2, repair: 3, trap: 4, freeze: 5 };
    rows.sort((a, b) => {
      if (state.scrSort === "ret1_desc") return b.ret1 - a.ret1;
      if (state.scrSort === "bias_asc") return Math.abs(a.simBias) - Math.abs(b.simBias);
      if (state.scrSort === "rs_desc") return b.rs20_pct - a.rs20_pct;
      if (state.scrSort === "div_desc") return b.div_yield - a.div_yield;
      return (rank[a.simCat] - rank[b.simCat]) || (a.priority - b.priority);
    });
    document.getElementById("screenerBody").innerHTML = rows.map((s) => `
      <tr data-jump="${s.code}">
        <td><strong>${s.name}</strong> <span class="num muted">${s.code}</span><div class="muted" style="font-size:10.5px;">${s.sector}</div></td>
        <td class="r num"><strong>${fmt(s.px)}</strong></td>
        <td class="r num ${clsD(s.ret1)}">${fmtP(s.ret1)}</td>
        <td class="r num">${fmtP(s.simBias,1)}</td>
        <td class="r num muted">${fmtP(s.simMinDd3,1)}</td>
        <td class="r num ${clsD(s.rs20_pct)}">${fmtP(s.rs20_pct,1)}</td>
        <td class="r num muted">${s.pe > 0 ? fmt(s.pe,1) + "x" : "亏损"} / ${fmt(s.div_yield,1)}%</td>
        <td class="${s.simCat === "trig" ? "celadon" : (s.simCat === "trap" ? "cinnabar" : "ochre")}">${s.simLabel}</td>
      </tr>
    `).join("");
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
    const trigs = sim.stocks.filter((s) => s.simCat === "trig").length;
    document.getElementById("stressAdvice").innerHTML = sim.brokenL1
      ? `<strong class="cinnabar">跌破左脚 3,455.04 证伪：</strong>W底结构失效，全池触发清仓红灯，建议 0% 空仓。`
      : (!sim.gateOpen ? `<strong class="ochre">跌破 MA10(${fmt(sim.simMa10)}) 断路器触发：</strong>暂停新开仓，等待 3505-3565 右脚企稳。`
      : `<strong class="celadon">${sim.regimeShort}：</strong>当前全池共 <strong>${trigs} 只</strong>标的满足 Rule A，严守总仓上限 ${sim.posCap}。`);

    document.getElementById("riskCalContainer").innerHTML = RISK_CAL.map((r) => `
      <div style="border-bottom:1px solid var(--rule);padding-bottom:6px;">
        <span class="num cinnabar" style="font-weight:700;margin-right:6px;">${r.d}</span>
        <span class="alert-tag info" style="margin-right:6px;">${r.tag}</span>
        <span>${r.t}</span>
      </div>
    `).join("");
    document.getElementById("truthAuditContainer").innerHTML = TRUTH_AUDIT.map((a) => `
      <div style="border-bottom:1px solid var(--rule);padding-bottom:6px;">
        <strong style="color:${a.ok ? "var(--celadon)" : "var(--cinnabar)"};margin-right:6px;">${a.ok ? "✓ 成立" : "△ 修正"}</strong>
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
    renderScreener(sim);
    renderBacktest();
    renderStressAndCal(sim);
    sim.stocks.forEach((s) => { state.prevPrices[s.code] = s.px; });
  }

  async function syncLiveMarket(manual) {
    const codes = ["000001", "399001", "399006", "000300", ...state.data.watchlist.filter((s) => s.code !== "688121").map((s) => s.code)];
    const res = await window.LanShuFeed.fetchBatchQuotes(codes);
    if (res.ok) {
      state.liveQuotes = Object.assign(state.liveQuotes, res.quotes);
      state.feedOnline = true;
      state.feedProvider = res.provider;
      const now = new Date();
      state.lastSyncStr = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now);
      if (state.chartMode === "minute") {
        window.LanShuFeed.fetchIntradayMinute(state.activeCode).then((m) => {
          if (m && m.points && m.points.length) { state.minuteCache[state.activeCode] = m; renderMainChart(computeUniverse()); }
        }).catch(() => {});
      }
      renderAll();
      if (manual) toast(`已通过${res.provider}同步 ${Object.keys(res.quotes).length} 只标的实时盘口与五档报价。`);
    } else {
      state.feedOnline = false;
      state.feedProvider = "2026-12-07 核验基线";
      renderTopBar(computeUniverse());
      if (manual) toast("当前预览环境隔离外网，保持 2026-12-07 核验基线；在公网浏览器打开可自动秒级接入实时行情。");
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
      toast(`${exist.name}(${code}) 已在池中，已直接切换。`);
      return;
    }
    toast(`正在自主拉取 ${code} 实时盘口与 120 日前复权 K 线...`);
    try {
      const [qRes, bars] = await Promise.all([
        window.LanShuFeed.fetchBatchQuotes([code]),
        window.LanShuFeed.fetchDailyKline(code, 120)
      ]);
      const q = qRes.quotes[code];
      if (!q && (!bars || !bars.length)) throw new Error("not_found");
      const last = bars[bars.length - 1];
      const px = q ? q.price : last.c;
      const ret1 = q ? q.pct : 0;
      const ma5 = last.ma5 || px, ma20 = last.ma20 || px, ma50 = last.ma50 || ma20;
      const bias20 = +(((px / ma20) - 1) * 100).toFixed(2);
      const recent20 = bars.slice(-20);
      const h20 = Math.max(...recent20.map((b) => b.h));
      const dd20 = +(((px / h20) - 1) * 100).toFixed(2);
      const rs20 = recent20.length >= 20 ? +(((px / recent20[0].c - 1) * 100) + 1.8).toFixed(2) : 0;
      const ma50Prev = bars.length > 55 && bars[bars.length - 6].ma50 ? bars[bars.length - 6].ma50 : ma50;
      const item = {
        code, name: (q && q.name) || code, sector: "自主接入", sw_industry: "自主接入",
        board: code.startsWith("688") ? "科创板(20%)" : (code.startsWith("300") ? "创业板(20%)" : "主板(10%)"),
        close_1207: px, ret1_1207_pct: ret1, chg_3d_pct: ret1,
        ma5, ma20, ma50, ma50_slope5: +(ma50 - ma50Prev).toFixed(3),
        bias20_pct: bias20, dd20_pct: dd20, min_dd20_3d_pct: dd20, rs20_pct: rs20,
        pe: (q && q.pe !== null) ? q.pe : 20, div_yield: 0,
        rule_a_1207: false, rule_a_1204: false, rule_c_1207: false,
        cat: "watch", cat_label: "自主接入", priority: 2, risk: "中风险", unlock_freeze: false,
        note: "通过自主行情引擎实时拉取 120 日前复权 K 线与五档盘口。"
      };
      state.data.watchlist.unshift(item);
      state.data.stock_bars[code] = bars;
      if (q) state.liveQuotes[code] = q;
      document.getElementById("inpAddCode").value = "";
      initIndustrySelect();
      jumpTo(code);
      toast(`已成功自主接入 ${item.name}(${code}) 并完成六维门控核算！`);
    } catch (err) {
      toast(`未能拉取 ${code}（当前环境受外网限制或代码无效）。`);
    }
  }

  function jumpTo(code) {
    if (!code) return;
    state.activeCode = code;
    if (!["000001", "399001", "399006", "000300"].includes(code)) state.selectedStock = code;
    state.hoverIdx = null;
    switchView("viewChart");
    if (state.chartMode === "minute") {
      window.LanShuFeed.fetchIntradayMinute(code).then((m) => {
        if (m && m.points && m.points.length) { state.minuteCache[code] = m; renderMainChart(computeUniverse()); }
      }).catch(() => {});
    }
    renderAll();
    stockListeners.forEach((fn) => { try { fn(state.selectedStock); } catch (e) {} });
  }

  const stockListeners = [];
  window.LanShuApp = {
    getState: () => state,
    getSim: () => computeUniverse(),
    switchView,
    jumpTo,
    onStockSelect: (fn) => { if (typeof fn === "function") stockListeners.push(fn); }
  };

  function switchView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll("#centerTabs .c-tab").forEach((b) => b.classList.toggle("active", b.getAttribute("data-view") === viewId));
    document.querySelectorAll(".view-panel").forEach((p) => p.classList.toggle("active", p.id === viewId));
    if (viewId === "viewBacktest") requestAnimationFrame(drawEquityCurve);
    if (viewId === "viewChart") requestAnimationFrame(() => renderMainChart(computeUniverse()));
  }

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
    document.getElementById("indexTape").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-idx]");
      if (chip) jumpTo(chip.getAttribute("data-idx"));
    });
    document.getElementById("btnBackSse").addEventListener("click", () => jumpTo("000001"));
    document.getElementById("btnAddStock").addEventListener("click", addCustomStock);
    document.getElementById("inpAddCode").addEventListener("keydown", (e) => { if (e.key === "Enter") addCustomStock(); });
    document.getElementById("inpFilterSearch").addEventListener("input", (e) => { state.wlSearch = e.target.value.trim(); renderWatchlist(computeUniverse()); });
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
      document.querySelectorAll("#chartModeGroup .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      if (state.chartMode === "minute") {
        window.LanShuFeed.fetchIntradayMinute(state.activeCode).then((m) => {
          if (m && m.points && m.points.length) { state.minuteCache[state.activeCode] = m; renderMainChart(computeUniverse()); }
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
    document.getElementById("togMA").addEventListener("click", function () { state.showMA = !state.showMA; this.classList.toggle("on", state.showMA); renderMainChart(computeUniverse()); });
    document.getElementById("togAnchor").addEventListener("click", function () { state.showAnchor = !state.showAnchor; this.classList.toggle("on", state.showAnchor); renderMainChart(computeUniverse()); });
    document.getElementById("togVol").addEventListener("click", function () { state.showVol = !state.showVol; this.classList.toggle("on", state.showVol); renderMainChart(computeUniverse()); });

    const mc = document.getElementById("mainCanvas");
    mc.addEventListener("mousemove", (e) => {
      if (state.chartMode !== "kline") return;
      const sim = computeUniverse();
      const bars = getActiveSeries(sim).bars;
      const rect = mc.getBoundingClientRect();
      const plotW = rect.width - 76;
      const rel = e.clientX - rect.left - 12;
      state.hoverIdx = (rel < 0 || rel > plotW || !bars.length) ? null : Math.min(bars.length - 1, Math.floor((rel / plotW) * bars.length));
      renderMainChart(sim);
    });
    mc.addEventListener("mouseleave", () => { state.hoverIdx = null; renderMainChart(computeUniverse()); });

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
      const trigs = sim.stocks.filter((s) => s.simCat === "trig").map((s) => `${s.name}(${fmt(s.px)})`).join("、") || "无";
      const txt = `【澜枢实时盯盘】上证 ${fmtC(sim.simSseClose)}(${fmtP(sim.simSseRet1)})，${sim.regimeShort}；Rule A 达标：${trigs}。数据源：${state.feedProvider}(${state.lastSyncStr})。`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => toast("实时盯盘简报已复制。")).catch(() => toast("复制失败"));
      } else {
        const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); toast("实时盯盘简报已复制。"); } catch (e) {}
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

  function boot() {
    initIndustrySelect();
    bindEvents();
    updateClock();
    setInterval(updateClock, 1000);
    renderAll();
    syncLiveMarket(false);
    resetPollTimer();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
