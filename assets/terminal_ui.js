"use strict";
!(function () {
  const LG = typeof globalThis != "undefined" && globalThis.LanShuLedger ? globalThis.LanShuLedger : null,
    VAULT = "undefined" != typeof window ? window.GuanChaoVault : null,
    DEFAULT_HOLDINGS = [];
  function calcWilderRsi(e, t) {
    const n = Array.isArray(e) ? e.length : 0,
      s = new Array(n).fill(null);
    if (n <= t || t < 1) return s;
    let a = 0,
      o = 0;
    for (let n = 1; n <= t; n++) {
      const t = e[n].c - e[n - 1].c;
      ((a += Math.max(0, t)), (o += Math.max(0, -t)));
    }
    let i = a / t,
      l = o / t;
    const r = (e, t) => {
      if (0 === t && 0 === e) return 50;
      if (0 === t) return 100;
      return +(100 - 100 / (1 + e / t)).toFixed(2);
    };
    s[t] = r(i, l);
    for (let a = t + 1; a < n; a++) {
      const n = e[a].c - e[a - 1].c;
      ((i = (i * (t - 1) + Math.max(0, n)) / t), (l = (l * (t - 1) + Math.max(0, -n)) / t), (s[a] = r(i, l)));
    }
    return s;
  }
  function buildOrderBookLevels(e, t) {
    if (
      Boolean(
        t &&
        !t.isSeed &&
        t.hasLiveL1 &&
        Array.isArray(t.asks) &&
        5 === t.asks.length &&
        Array.isArray(t.bids) &&
        5 === t.bids.length &&
        (t.asks.some((e) => e.px > 0 && e.vol > 0) || t.bids.some((e) => e.px > 0 && e.vol > 0)),
      )
    )
      return { live: !0, asks: t.asks, bids: t.bids, commRatio: t.committeeRatio, commDiff: t.committeeDiff };
    const n = Array.from({ length: 5 }, () => ({ px: null, vol: null }));
    return { live: !1, asks: n, bids: n, commRatio: null, commDiff: null };
  }
  if ("undefined" == typeof window)
    return void ("undefined" != typeof module && module.exports && (module.exports = { calcWilderRsi: calcWilderRsi, buildOrderBookLevels: buildOrderBookLevels, DEFAULT_HOLDINGS: DEFAULT_HOLDINGS }));
  /* 内置数据自己的日期：离线标签、占位日线都从这里取，页面代码里不写死任何一天 */
  const SNAP_DAY = (window.RAW_DATASET && window.RAW_DATASET.as_of_date) || "",
    SEED_DAY = SNAP_DAY,
    SNAP_LABEL = SNAP_DAY ? "内置日线（截至 " + SNAP_DAY + "）" : "内置日线",
    NEWS_OFF = "快讯没接上 · 未核验",
    REG_DAY = (window.LanShuFeed && window.LanShuFeed.LEDGER_DAY) || "",
    REG_PREV = (window.LanShuFeed && window.LanShuFeed.LEDGER_PREV_DAY) || "";
  function bjDay() {
    return new Date(Date.now() + 288e5).toISOString().slice(0, 10);
  }
  const OOS_START = String((window.RAW_DATASET && window.RAW_DATASET.backtest_34 && window.RAW_DATASET.backtest_34.window_oos) || "").slice(0, 10);
  const e = window.RAW_DATASET,
    t = window.__RADAR_LIVE_SEED_1208__ || {},
    n = window.__RADAR_INTRADAY_SEED__ || {},
    s = {
      data: JSON.parse(JSON.stringify(e)),
      liveQuotes: {},
      minuteCache: {},
      enrichedKlineSet: new Set(),
      feedOnline: !1,
      feedProvider: SNAP_LABEL,
      lastSyncStr: "15:00:00",
      pollMs: 1e3,
      lastRttMs: 0,
      pollBackoff: !1,
      quoteScheduler: null,
      tickTape: {},
      tickFetchedSet: new Set(),
      lastMinuteFetchAt: {},
      pollTimer: null,
      newsTimer: null,
      tickerTimer: null,
      tickerIdx: 0,
      rawFlashes: [],
      savedLiveFlashes: null,
      tickerFeed: null,
      tickerTried: !1,
      newsOnline: !1,
      newsProvider: NEWS_OFF,
      newsFilter: "all",
      newsSearch: "",
      openEvidenceIds: new Set(),
      shockPct: 0,
      activeView: "viewChart",
      activeCode: "",
      selectedStock: "",
      chartMode: "kline",
      kPeriod: "day",
      kAdj: "qfq",
      periodBarsCache: {},
      viewRightOffset: 0,
      timeframe: 75,
      showMA: !0,
      showAnchor: !0,
      showChip: !0,
      showVol: !0,
      subInd: "rsi",
      wlFilter: "all",
      wlSearch: "",
      scrIndustry: "ALL",
      scrSort: "priority",
      hoverPos: null,
      stars: new Set(),
      accountKey: "",
      ledgerOwner: "",
      holdings: [],
      costBasis: "diluted",
      feeConfig: { commRate: 25e-5, waiveMin5: !1 },
      simDrawer: { open: !1, code: "", mode: "BUY" },
      syncTimer: null,
      elderMode: !1,
      elderFontXxl: !0,
      elderTab: "elderHoldings",
      elderSpeaking: !1,
      prevPrices: {},
      chartGeom: null,
      klineRetryAt: {},
      klineRejected: {},
      altDown: !1,
      railHover: !1,
      tipMode: "off",
    };
  const SYMS = window.GuanChaoSymbols,
    GCC = window.GuanChaoChart,
    SSE = "sh000001",
    IDX_KEYS = SYMS.INDEX_KEYS.slice(),
    IDX_INFO = {
      sh000001: {
        name: "上证综合指数",
        seed: "sse",
        shock: 1,
      },
      sz399001: { name: "深证成指", seed: "szse", shock: 1.08 },
      sz399006: { name: "创业板指", seed: "chinext", shock: 1.22 },
      sh000688: { name: "科创50指数", seed: "star50", shock: 1.35 },
      bj899050: { name: "北证50指数", seed: "bse50", shock: 1.38 },
      sh000300: { name: "沪深300", seed: "csi300", shock: 0.96 },
    },
    isIdxKey = (e) => SYMS.isIndexKey(e),
    idxBarsOf = (e) => (s.data.index_bars && s.data.index_bars[e]) || [];
  !(function () {
    const e = s.data;
    e.indices_1207 = Object.assign({ star50: { close_1207: 1381, ret1_pct: 1.09 }, bse50: { close_1207: 815.79, ret1_pct: -1.2 } }, e.indices_1207 || {});
    ((e.index_bars = { [SSE]: e.sse_bars || [] }),
      IDX_KEYS.forEach((t) => {
        const n = t.slice(2);
        t !== SSE && e.stock_bars && Array.isArray(e.stock_bars[n]) && ((e.index_bars[t] = e.stock_bars[n]), delete e.stock_bars[n]);
      }));
    s.tipMode = GCC.loadTipMode();
  })();
  function a() {
    try {
      (localStorage.setItem("lanshu_pro_stars", JSON.stringify(Array.from(s.stars))),
        localStorage.setItem("lanshu_pro_theme", document.documentElement.getAttribute("data-theme")),
        localStorage.setItem("lanshu_pro_pol", document.documentElement.getAttribute("data-polarity")),
        s.ledgerOwner === VAULT.account() &&
          !s.vaultLocked &&
          VAULT.writeCache(s.ledgerOwner, { account: s.ledgerOwner, rev: s.cloudRev, holdings: s.holdings, stars: Array.from(s.stars), feeConfig: s.feeConfig, costBasis: s.costBasis }),
        localStorage.setItem("lanshu_fee_cfg_v31", JSON.stringify(s.feeConfig)),
        localStorage.setItem("lanshu_cost_basis_v31", s.costBasis),
        localStorage.setItem("lanshu_poll_v32", String(s.pollMs)),
        localStorage.setItem("lanshu_elder_mode", s.elderMode ? "1" : "0"));
    } catch (e) {}
  }
  s.activeCode = s.selectedStock = neutralCode();
  !(function () {
    try {
      const e = localStorage.getItem("lanshu_pro_stars");
      e && (s.stars = new Set(JSON.parse(e)));
      const t = localStorage.getItem("lanshu_pro_theme");
      ("ink" !== t && "paper" !== t) || document.documentElement.setAttribute("data-theme", t);
      const n = localStorage.getItem("lanshu_pro_pol");
      ("cn" !== n && "intl" !== n) || document.documentElement.setAttribute("data-polarity", n);
      ((s.accountKey = VAULT.account()), (s.ledgerOwner = s.accountKey));
      const fc = localStorage.getItem("lanshu_fee_cfg_v31");
      if (fc) {
        const e = JSON.parse(fc);
        e && "object" == typeof e && (s.feeConfig = Object.assign(s.feeConfig, e));
      }
      const cb = localStorage.getItem("lanshu_cost_basis_v31");
      ("diluted" === cb || "mwa" === cb) && (s.costBasis = cb);
      const pm = localStorage.getItem("lanshu_poll_v32");
      if (null !== pm) {
        const pv = parseInt(pm, 10);
        [0, 1e3, 3e3, 5e3, 1e4].includes(pv) && (s.pollMs = pv);
      }
      const legacy = localStorage.getItem("lanshu_memory_holdings_v3");
      if (legacy && !VAULT.readCache(s.accountKey)) {
        const e = JSON.parse(legacy);
        Array.isArray(e) && e.length > 0 && VAULT.writeCache(s.accountKey, { account: s.accountKey, holdings: e, stars: Array.from(s.stars) });
      }
      legacy && localStorage.removeItem("lanshu_memory_holdings_v3");
      const cached = VAULT.readCache(s.accountKey);
      cached && ((s.holdings = LG ? cached.holdings.map(LG.normalizeHoldingRecord).filter(Boolean) : cached.holdings), Array.isArray(cached.stars) && (s.stars = new Set(cached.stars)));
      const savedActive = (localStorage.getItem("guanchao_last_active_code") || "").trim();
      const firstHold = (s.holdings || []).find((h) => h && Number(h.shares) > 0 && h.code);
      if (savedActive && (isIdxKey(savedActive) || /^\d{6}$/.test(savedActive))) {
        s.activeCode = savedActive;
        s.selectedStock = isIdxKey(savedActive) ? (firstHold && firstHold.code) || s.selectedStock : savedActive;
        s.userPickedStock = !0;
      } else if (firstHold) {
        s.activeCode = firstHold.code;
        s.selectedStock = firstHold.code;
      }
      ("1" === localStorage.getItem("lanshu_elder_mode") && (s.elderMode = !0), ("#/elder" === window.location.hash || window.location.search.includes("mode=elder")) && (s.elderMode = !0));
    } catch (e) {
      setTimeout(() => {
        throw e;
      }, 0);
    }
  })();
  let o = null;
  function i(e) {
    const t = document.getElementById("toastEl");
    t && ((t.textContent = e), t.classList.add("show"), clearTimeout(o), (o = setTimeout(() => t.classList.remove("show"), 3600)));
  }
  /* 止损只有一个出处：决策内核。拿不到就是 null，界面显示 -- */
  const kStop = (stk, hold) => (stk && window.GuanChaoKernel ? window.GuanChaoKernel.stopFor(stk, hold) : null);
  // 当日禁买锁（炸板 / 封板）：给「买点」之前先问内核
  const kLock = (stk) => {
    try {
      const d = stk && window.GuanChaoKernel ? window.GuanChaoKernel.decisionFor(stk, null) : null;
      return d ? d.buyLock : null;
    } catch (e) {
      return null;
    }
  };
  const l = (e, t = 2) => (null == e || Number.isNaN(Number(e)) ? "--" : Number(e).toFixed(t)),
    r = (e, t = 2) => (null == e || Number.isNaN(Number(e)) ? "--" : Number(e).toLocaleString("en-US", { minimumFractionDigits: t, maximumFractionDigits: t })),
    c = (e, t = 2) => (null == e || Number.isNaN(Number(e)) ? "--" : (Number(e) > 0 ? "+" : "") + Number(e).toFixed(t) + "%"),
    d = (e) => (!Number.isFinite(e) || e <= 0 ? "--" : e >= 1e8 ? (e / 1e8).toFixed(2) + "亿" : e >= 1e4 ? (e / 1e4).toFixed(2) + "万" : Math.round(e).toString()),
    m = (e) => (e > 1e-4 ? "up" : e < -1e-4 ? "down" : "muted");
  const CONFLICT_KEY = "guanchao_conflict_backup_v1";
  function conflictDraft() {
    try {
      return LG.parseConflictBackup(localStorage.getItem(CONFLICT_KEY), s.accountKey);
    } catch (_e) {
      return null;
    }
  }
  function refreshConflictBtn() {
    const b = document.getElementById("btnRestoreConflict");
    if (!b) return;
    const d = conflictDraft();
    b.hidden = !d;
    d && (b.title = LG.describeConflictBackup(d));
  }
  function snapshotAsDraft() {
    return LG.buildConflictBackup({
      account: s.accountKey,
      holdings: s.holdings,
      stars: Array.from(s.stars),
      v10: window.GuanChaoV10 && window.GuanChaoV10.getState ? window.GuanChaoV10.getState() : null,
    });
  }
  function restoreConflictDraft() {
    const d = conflictDraft();
    if (!d) return void refreshConflictBtn();
    if (
      !window.confirm(
        "上次冲突时没传上去的草稿：" + LG.describeConflictBackup(d) + "。\n\n恢复后，当前账本会换成这份草稿并上传云端；现在的内容会先另存为新的草稿，可以再点一次换回来。\n\n确定恢复吗？",
      )
    )
      return;
    const cur = snapshotAsDraft();
    ((s.holdings = d.holdings.map(LG.normalizeHoldingRecord).filter(Boolean)),
      (s.stars = new Set(d.stars)),
      d.v10 && window.GuanChaoV10 && window.GuanChaoV10.restoreDraft && window.GuanChaoV10.restoreDraft(d.v10));
    let kept = !0;
    try {
      localStorage.setItem(CONFLICT_KEY, JSON.stringify(cur));
    } catch (_e) {
      kept = !1;
    }
    (refreshConflictBtn(), A(), u(!1), i(kept ? "已恢复冲突草稿并开始上传；恢复前的内容已另存，可再点一次换回。" : "已恢复冲突草稿并开始上传。本机存储已满，恢复前的内容没能另存。"));
  }
  function setSyncText(text, busy) {
    const t = document.getElementById("cloudSyncStatus");
    t && ((t.textContent = text), t.classList.toggle("syncing", Boolean(busy)));
  }
  function applyLedger(rec) {
    const hs = Array.isArray(rec && rec.holdings) ? rec.holdings : [];
    s.holdings = LG ? hs.map(LG.normalizeHoldingRecord).filter(Boolean) : hs.slice();
    s.stars = new Set(Array.isArray(rec && rec.stars) ? rec.stars : []);
    rec && rec.feeConfig && "object" == typeof rec.feeConfig && (s.feeConfig = Object.assign({ commRate: 25e-5, waiveMin5: !1 }, rec.feeConfig));
    s.costBasis = rec && "mwa" === rec.costBasis ? "mwa" : "diluted";
    s.simDrawer.open = !1;
    const first = s.holdings.find((h) => h && Number(h.shares) > 0 && h.code);
    !s.userPickedStock && first && ((s.activeCode = first.code), (s.selectedStock = first.code));
  }
  function neutralCode() {
    return (((s.data && s.data.watchlist) || []).find((w) => w && w.code && "688121" !== w.code) || { code: "" }).code;
  }
  function lockLedger() {
    ((s.vaultLocked = !0), (s.cloudReadyFor = null), applyLedger(null), (s.userPickedStock = !1), (s.activeCode = s.selectedStock = neutralCode()));
    (setSyncText("● 账本已上锁 · 输入口令后可见", !1), A());
  }
  function ledgerBody(acct) {
    return Object.assign(
      {
        schemaVersion: "4.1.0",
        account: acct,
        updatedAt: new Date().toISOString(),
        feeConfig: s.feeConfig,
        costBasis: s.costBasis,
        holdings: s.holdings,
        stars: Array.from(s.stars),
        elderMode: s.elderMode,
        baseRev: Number(s.cloudRev) || 0,
      },
      window.GuanChaoV10 && window.GuanChaoV10.cloudExtras ? window.GuanChaoV10.cloudExtras() : {},
    );
  }
  async function uNow(e) {
    const tok = VAULT.token(),
      n = tok.account;
    if (s.ledgerOwner !== n) return;
    if (s.cloudReadyFor !== n) {
      setSyncText(s.vaultLocked ? "● 账本已上锁 · 仅保存在本机" : "● 云端未连通 · 仅保存在本机", !1);
      e || i("云端记录还没读到，这次只保存在本机；连通后再点一次同步。");
      return;
    }
    const emptyOk = 0 === s.holdings.length && !0 === s.confirmEmptyOnce;
    s.confirmEmptyOnce = !1;
    const body = Object.assign(ledgerBody(n), emptyOk ? { confirmEmpty: !0 } : {});
    setSyncText("↻ 自动同步中...", !0);
    const res = await VAULT.saveLedger(tok, body, { interactive: !e });
    if (res.stale || "stale_epoch" === res.error) return;
    if (res.ok) {
      res.record && Number.isFinite(res.record.rev) && (s.cloudRev = res.record.rev);
      setSyncText("● 云端与本地已自动同步", !1);
      return void (e || i("持仓已同步到云端。"));
    }
    if (412 === res.status) {
      let drafted = !0;
      try {
        localStorage.setItem(CONFLICT_KEY, JSON.stringify(snapshotAsDraft()));
      } catch (_e) {
        drafted = !1;
      }
      setSyncText("● 云端已被其他设备更新 · 已重新载入", !1);
      i(
        drafted
          ? "这个账本刚在另一台设备上更新过：已载入云端最新版本，本机这次的改动没有上传，已另存为冲突草稿（持仓页可恢复）。"
          : "这个账本刚在另一台设备上更新过：已载入云端最新版本。本机这次的改动没有上传，而且本机存储已满，草稿也没能存下，需要重新录入。",
      );
      return void (await p(!1), refreshConflictBtn());
    }
    if (res.locked) return void (setSyncText("● 账本已上锁 · 仅保存在本机", !1), e || i("账本已上锁，这次改动只保存在本机；解锁后再点一次同步。"));
    const refused = 409 === res.status || 413 === res.status || 400 === res.status;
    (setSyncText(refused ? "● 云端未接受这次保存 · 仅保存在本机" : "● 本地自动记忆已保存", !1),
      (!e || refused) && i(refused ? "云端没有接受这次保存（为防误清空或内容超限），改动只在本机。" : "已自动保存至本地持久记忆库。"));
  }
  function u(e) {
    a();
    if (!e) return (clearTimeout(s.syncTimer), (s.syncTimer = null), uNow(!1));
    (setSyncText("↻ 待同步...", !0),
      clearTimeout(s.syncTimer),
      (s.syncTimer = setTimeout(() => {
        ((s.syncTimer = null), uNow(!0));
      }, 400)));
  }
  async function p(e) {
    const tok = VAULT.token(),
      n = tok.account;
    const res = await VAULT.loadLedger(tok, { interactive: Boolean(e) });
    if (res.stale) return;
    if (res.locked) {
      ((s.ledgerOwner = n), lockLedger());
      return void refreshConflictBtn();
    }
    s.vaultLocked = !1;
    if (!res.ok) {
      (setSyncText("● 云端没连上 · 显示本机保存的持仓", !1), e && i("云端没连上，当前显示的是本机保存的持仓。"));
      return void refreshConflictBtn();
    }
    const l = res.record,
      localOnly = s.ledgerOwner === n && s.holdings.length > 0 && 0 === l.holdings.length && (Number(l.rev) || 0) <= 1;
    ((s.cloudReadyFor = n), (s.cloudRev = Number(l.rev) || 0), (s.ledgerOwner = n));
    window.GuanChaoV10 && window.GuanChaoV10.onCloudLoaded && window.GuanChaoV10.onCloudLoaded(l);
    if (localOnly) return void (e && (await uNow(!1)), refreshConflictBtn());
    (applyLedger(l), a(), A(), ensureHoldingsHydrated(), setSyncText("● 云端与本地已自动同步", !1), e && i(`已载入 ${s.holdings.length} 只持仓。`));
    refreshConflictBtn();
  }
  function applyUserProfile(key, onlyTurnOn) {
    const u0 = VAULT.userOf(key);
    if (!u0 || Boolean(u0.elderMode) === Boolean(s.elderMode)) return;
    if (onlyTurnOn && !u0.elderMode) return;
    z(Boolean(u0.elderMode));
  }
  function switchAccount(key) {
    const next = window.GuanChaoVaultCore.sanitizeKey(key);
    if (!next || next === VAULT.account()) return !1;
    s.syncTimer && (clearTimeout(s.syncTimer), (s.syncTimer = null), uNow(!0));
    VAULT.switchTo(next);
    ((s.accountKey = next), (s.ledgerOwner = next), (s.cloudReadyFor = null), (s.cloudRev = 0), (s.vaultLocked = !1), (s.userPickedStock = !1));
    (applyLedger(VAULT.readCache(next)), applyUserProfile(next), setSyncText("↻ 正在载入这个账本...", !0), A(), p(!1));
    return !0;
  }
  function g(e, t) {
    for (let n = 0; n < e.length; n++) {
      if (n >= 4) {
        let t = 0;
        for (let s = n - 4; s <= n; s++) t += e[s].c;
        e[n].ma5 = +(t / 5).toFixed(2);
      }
      if (n >= 9) {
        let t = 0;
        for (let s = n - 9; s <= n; s++) t += e[s].c;
        e[n].ma10 = +(t / 10).toFixed(2);
      }
      if (n >= 19) {
        let t = 0;
        for (let s = n - 19; s <= n; s++) t += e[s].c;
        e[n].ma20 = +(t / 20).toFixed(2);
      }
      if (n >= 49) {
        let t = 0;
        for (let s = n - 49; s <= n; s++) t += e[s].c;
        e[n].ma50 = +(t / 50).toFixed(2);
      }
      if (t && n >= 59) {
        let t = 0;
        for (let s = n - 59; s <= n; s++) t += e[s].c;
        e[n].ma60 = +(t / 60).toFixed(2);
      }
      if (n >= 4) {
        let t = 0;
        for (let s = n - 4; s <= n; s++) t += e[s].v || 0;
        e[n].vma5 = Math.round(t / 5);
      }
      if (n >= 9) {
        let t = 0;
        for (let s = n - 9; s <= n; s++) t += e[s].v || 0;
        e[n].vma10 = Math.round(t / 10);
      }
    }
  }
  const h = [
      { name: "Rule A 真波段 (全周期)", n: "22", wr: "50.00%", worst: "-6.56%", port: "+3.74% (-8.95%)", hi: !0 },
      { name: "Rule B 下跌中继 (全周期)", n: "91", wr: "34.07%", worst: "-36.04%", port: "-23.22% (-34.42%)", hi: !1 },
      { name: "Rule C 追高陷阱 (全周期)", n: "87", wr: "40.23%", worst: "-36.04%", port: "-25.61% (-29.91%)", hi: !1 },
      { name: "上证综指基准 (全周期)", n: "基准", wr: "--", worst: "--", port: "-11.84% (-16.49%)", hi: !1 },
      { name: "Rule A 样本内 IS", n: "15", wr: "53.33%", worst: "-5.99%", port: "+5.09% (-8.95%)", hi: !0 },
      { name: "Rule A 样本外 OOS (冻结)", n: "7", wr: "42.86%", worst: "-6.56%", port: "-2.13% (-4.67%)", hi: !0 },
      { name: "上证样本外基准 OOS", n: "基准", wr: "--", worst: "--", port: "-8.44% (-12.04%)", hi: !1 },
    ],
    v = ((window.LanShuFeed && window.LanShuFeed.EVENT_CALENDAR) || []).filter((e) => e.until >= bjDay());
  function y(e, t, n, s, a, o, i, r, d, m, u, p) {
    const g = window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER ? window.LanShuFeed.REGULATORY_LEDGER[e.code] : null,
      h = Boolean(g && ("INVESTIGATING_NON_ST" === g.regStatus || "INVESTIGATING_BSE920" === g.regStatus)),
      v = e.name.toUpperCase().includes("ST") || Boolean(g && "ST_ACTIVE" === g.regStatus),
      f = Boolean(g && "PENALTY_CLOSED" === g.regStatus),
      y = r,
      isEtf = Boolean(window.GuanChaoKernel && "ETF" === window.GuanChaoKernel.core.instrumentKind(e.code, e.name)),
      peKnown = null !== e.pe && void 0 !== e.pe && Number.isFinite(Number(e.pe)),
      x = !v && !h && !e.unlock_freeze && (isEtf || (peKnown && e.pe > 0)),
      $ = a > e.ma50 && e.ma50_slope5 >= -0.05 && t >= 0.98 * a,
      w = e.rs20_pct > 0,
      S = i <= -3.5 && i >= -15.5,
      b = t > s && n >= 0.5 && o <= 8 && (null === u || u <= 83),
      k = m && m.length ? m[m.length - 1] : null,
      E = d ? d.high : k ? k.h : t,
      M = d ? d.low : k ? k.l : t,
      I = d ? d.open : k ? k.o : t,
      L = Math.max(0.01, E - M),
      B = (E - Math.max(I, t)) / L,
      C = (t - M) / L,
      _ = d && d.avgPx > 0 ? d.avgPx : +((E + M + t) / 3).toFixed(2),
      A = t >= 0.9985 * _,
      T = d && d.volRatio ? d.volRatio : null;
    let F = 2.4;
    if (m && m.length >= 15) {
      let e = 0;
      for (let t = m.length - 14; t < m.length; t++) {
        const n = m[t],
          s = m[t - 1];
        e += Math.max(n.h - n.l, Math.abs(n.h - s.c), Math.abs(n.l - s.c));
      }
      F = +((e / 14 / Math.max(1, t)) * 100).toFixed(2);
    }
    const R = A && (null === T || (T >= 0.85 && T <= 3.6)),
      P = B <= 0.52 && C >= 0.42 && (null === p || (p >= 40 && p <= 72)),
      N = F <= 4.8 && (e.div_yield >= 1.5 || (e.pe > 0 && e.pe <= 45));
    let D = 0;
    (y && (D += 12),
      x ? (D += 16) : !v && !h && e.pe < 0 && a > e.ma50 && e.div_yield >= 2 && (D += 7),
      a > e.ma50 && (D += Math.min(16, 10 + Math.max(0, 140 * (a / e.ma50 - 1)))),
      e.ma50_slope5 >= 0 && (D += 5),
      e.rs20_pct > 0 && (D += Math.min(14, 5 + 0.9 * e.rs20_pct)),
      S ? (D += 13) : i < -1.5 && i > -3.5 && (D += 7),
      o >= -1.5 && o <= 5.5 ? (D += 9) : o > 5.5 && o <= 8 && (D += 5),
      R && (D += 5),
      P && (D += 5),
      N && (D += 5),
      (e.unlock_freeze || v || h || "688121" === e.code || o >= 20) && (D = Math.min(D, 20)));
    const j = Math.round(Math.max(5, Math.min(98, D))),
      O = [];
    (g &&
      O.push({
        level: "danger" === g.regLevel ? "danger" : "warn",
        text: g.regBadge,
      }),
      null !== u && u >= 80
        ? O.push({ level: "warn", text: `RSI6短线超买(${l(u, 1)})·忌追` })
        : null !== p && p >= 44 && p <= 64 && $ && O.push({ level: "clean", text: `RSI14黄金击球区(${l(p, 1)})` }),
      B > 0.55 && L / Math.max(1, t) > 0.014 && O.push({ level: "warn", text: `长上影诱多风险(${Math.round(100 * B)}%)` }),
      !A &&
        n > 0 &&
        O.push({
          level: "warn",
          text: `现价低于分时均价(${l(_)})`,
        }),
      e.rs20_pct > 9.5 && o < 0.2 && i < -9.5 && O.push({ level: "danger", text: "前序脉冲致RS20虚高" }),
      e.pe < 0 && a > e.ma50 && e.div_yield >= 2 && !v && !h && O.push({ level: "warn", text: "周期拐点TTM PE失真(II类漏判)" }),
      0 === O.length && x && $ && O.push({ level: "clean", text: "✓ 量价与Wilder RSI结构健康" }));
    // 场内 ETF 不是公司，没有市盈率可查；个股的 PE 行情源没给就写未核验，不当成盈利放行
    let G = isEtf ? "ETF · 不查个股盈利" : peKnown ? (e.pe > 0 ? `PE ${l(e.pe, 1)}x` : `亏损(${l(e.pe, 1)}x)`) : "PE 未核验";
    v ? (G = "已戴帽ST(否决)") : h ? (G = "证监会立案中(非ST·否决)") : e.unlock_freeze ? (G = "解禁/退市冻结") : f && (G = "旧案已结案 · " + (e.pe > 0 ? "PE " + l(e.pe, 1) + "x" : "TTM亏损"));
    return {
      gates: [
        { id: "G1", name: "G1 大盘门控(否决项)", pass: y, val: y ? "绿灯通过(守MA20)" : "断路器空仓" },
        { id: "G2", name: "G2 监管排雷与盈利(否决项)", pass: x, val: G },
        { id: "G3", name: "G3 均线多头排列", pass: $, val: `MA20 ${l(a)} ${a > e.ma50 ? ">" : "<"} MA50 ${l(e.ma50)}` },
        { id: "G4", name: "G4 20日相对超额", pass: w, val: `RS20 ${c(e.rs20_pct, 1)}` },
        { id: "G5", name: "G5 安全回踩深度", pass: S, val: `3日最深 ${c(i, 1)}` },
        { id: "G6", name: "G6 右侧阳线低乖离", pass: b, val: `${c(n, 2)} · Bias ${c(o, 1)}` },
        { id: "Q7", name: "Q7 分时VWAP与盘口", pass: R, val: `${A ? "站上" : "低于"}参考均价 ${l(_)}${T ? " · 量比 " + l(T) : ""}` },
        { id: "Q8", name: "Q8 实体强度与Wilder RSI14", pass: P, val: `RSI14 ${null !== p ? l(p, 1) : "--"} · 收盘强度 ${Math.round(100 * C)}%` },
        { id: "Q9", name: "Q9 ATR波动与股息垫", pass: N, val: `ATR14 ${l(F, 1)}% · 股息 ${l(e.div_yield, 2)}%` },
      ],
      qScore: j,
      fpFlags: O,
      atrPct: F,
      vwap: _,
      regInfo: g,
      isStStock: v,
      isActiveInvestigation: h,
    };
  }
  function x() {
    const e = s.shockPct / 100,
      t = s.liveQuotes[SSE],
      n = t ? t.price : s.data.sse_latest.close,
      a = t ? t.pct : s.data.sse_latest.ret1_pct,
      o = +(n * (1 + e)).toFixed(2),
      i = +(100 * ((1 + a / 100) * (1 + e) - 1)).toFixed(2),
      r = o - s.data.sse_latest.close,
      d = +(s.data.sse_latest.ma5 + r / 5).toFixed(2),
      m = +(s.data.sse_latest.ma10 + r / 10).toFixed(2),
      u = +(s.data.sse_latest.ma20 + r / 20).toFixed(2),
      p = o >= u,
      idxStruct = GCC.computeIndexStructure(s.data.sse_bars, {
        excludeLast: !0,
      }),
      idxRegime = GCC.classifyIndexRegime({ close: o, ma5: d, ma10: m, ma20: u, structure: idxStruct }),
      h = "below_low20" === idxRegime.key,
      g = !h && (p || (o >= m && d >= m));
    const v = "unknown" === idxRegime.tone ? "yellow" : idxRegime.tone,
      f = idxRegime.text,
      x = idxRegime.cap;
    const $ = s.data.watchlist.map((t) => {
        const n = s.data.stock_bars[t.code] || [],
          a = calcWilderRsi(n, 6),
          o = calcWilderRsi(n, 14),
          i = a.length ? a[a.length - 1] : null,
          l = o.length ? o[o.length - 1] : null;
        if ("688121" === t.code) {
          const e = y(t, t.close_1207, 0, t.ma5, t.ma20, t.bias20_pct, t.min_dd20_3d_pct, g, null, n, i, l);
          return Object.assign({}, t, {
            px: t.close_1207,
            ret1: 0,
            simMa5: t.ma5,
            simMa20: t.ma20,
            simBias: t.bias20_pct,
            simMinDd3: t.min_dd20_3d_pct,
            rsi6: i,
            rsi14: l,
            simCat: "freeze",
            simLabel: "退市对照",
            simRuleA: !1,
            isHoldingGuard: !1,
            simRuleC: !1,
            live: null,
            gates: e.gates,
            qScore: 5,
            fpFlags: [{ level: "danger", text: "退市风险对照样本" }],
            atrPct: e.atrPct,
            vwap: t.close_1207,
          });
        }
        if (t.tech_seed && n.length < 20) {
          // 公告档案占位行：行情和日线都没取到。均线、乖离、回撤、相对强弱、质量分一律不算，只保留监管事实。
          const q = s.liveQuotes[t.code] || null,
            reg = window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER ? window.LanShuFeed.REGULATORY_LEDGER[t.code] : null,
            isSt = t.name.toUpperCase().includes("ST") || Boolean(reg && "ST_ACTIVE" === reg.regStatus),
            isInv = Boolean(reg && ("INVESTIGATING_NON_ST" === reg.regStatus || "INVESTIGATING_BSE920" === reg.regStatus)),
            unv = (id, name) => ({ id: id, name: name, pass: !1, val: "未核验（日线未取到）" });
          return Object.assign({}, t, {
            px: q ? q.price : t.close_1207,
            ret1: q ? q.pct : null,
            simMa5: null,
            simMa20: null,
            simBias: null,
            simMinDd3: null,
            rsi6: null,
            rsi14: null,
            simCat: t.cat,
            simLabel: isSt ? "已戴帽ST·排雷禁入" : isInv ? "证监会立案中·禁入" : "日线未取到 · 指标未核验",
            simRuleA: !1,
            allSix: !1,
            isHoldingGuard: !1,
            simRuleC: !1,
            live: q,
            gates: [
              { id: "G1", name: "G1 大盘门控(否决项)", pass: g, val: g ? "绿灯通过(守MA20)" : "断路器空仓" },
              { id: "G2", name: "G2 监管排雷与盈利(否决项)", pass: !1, val: isSt ? "已戴帽ST(否决)" : isInv ? "证监会立案中(非ST·否决)" : t.unlock_freeze ? "解禁/退市冻结" : "未核验（日线未取到）" },
              unv("G3", "G3 均线多头排列"),
              unv("G4", "G4 20日相对超额"),
              unv("G5", "G5 安全回踩深度"),
              unv("G6", "G6 右侧阳线低乖离"),
              unv("Q7", "Q7 分时VWAP与盘口"),
              unv("Q8", "Q8 实体强度与Wilder RSI14"),
              unv("Q9", "Q9 ATR波动与股息垫"),
            ],
            qScore: 0,
            qUnverified: !0,
            fpFlags: [{ level: isSt || isInv ? "danger" : "warn", text: isSt ? "已戴帽ST" : isInv ? "证监会立案中" : "日线未取到，技术指标未核验" }],
            atrPct: null,
            vwap: null,
            regInfo: reg,
          });
        }
        const r = s.liveQuotes[t.code] || null,
          d = r ? r.price : t.close_1207,
          m = r ? r.pct : t.ret1_1207_pct,
          u = t.board.includes("20%") || t.board.includes("30%") || t.pe > 80 || t.pe < 0 ? 1.15 : t.div_yield >= 3.5 ? 0.72 : 0.95,
          p = +(d * (1 + e * u)).toFixed(2),
          h = +(100 * ((1 + m / 100) * (1 + e * u) - 1)).toFixed(2),
          v = n.length >= 20 ? n[n.length - 1] : null,
          f = p - (v ? v.c : t.close_1207),
          x = v && v.ma5 ? v.ma5 : t.ma5 + (p - t.close_1207) / 5,
          $ = v && v.ma20 ? v.ma20 : t.ma20 + (p - t.close_1207) / 20,
          w = +(x + f / 5).toFixed(2),
          S = +($ + f / 20).toFixed(2),
          b = +(100 * (p / S - 1)).toFixed(2),
          k = t.close_1207 / (1 + (t.dd20_pct || -0.01) / 100),
          E = +(100 * (p / Math.max(k, p) - 1)).toFixed(2),
          M = Math.min(t.min_dd20_3d_pct, E),
          I = r && null !== r.pe && Number.isFinite(r.pe) ? r.pe : t.pe,
          L = Object.assign({}, t, {
            pe: I,
          }),
          B = y(L, p, h, w, S, b, M, g, r, n, i, l),
          C = B.gates.slice(0, 6),
          _ = C.every((e) => e.pass),
          A = Boolean(t.rule_a_1204 || t.rule_a_1207),
          T = !_ && A && g && !t.unlock_freeze && !B.isStStock && !B.isActiveInvestigation && p >= 0.98 * S && b <= 8.8,
          F = g && !t.unlock_freeze && (_ || T),
          R = !t.unlock_freeze && (b >= 22 || (p < t.ma50 && h >= 4) || (0 === s.shockPct && !r && t.rule_c_1207)),
          P = !R && !F && S < t.ma50 && t.ma50_slope5 < 0 && p < S && p >= w;
        let N = t.cat,
          D = t.cat_label;
        return (
          B.isStStock
            ? ((N = "trap"), (D = "已戴帽ST·排雷禁入"))
            : B.isActiveInvestigation
              ? ((N = "trap"), (D = "证监会立案中·禁入"))
              : t.unlock_freeze
                ? ((N = "freeze"), (D = t.cat_label || "解禁冻结"))
                : _
                  ? ((N = "trig"), (D = "Rule A 实时达标(6/6)"))
                  : T
                    ? ((N = "trig"), (D = "前序持仓守线"))
                    : R
                      ? ((N = "trap"), (D = b >= 22 ? `Rule C 高乖离(${c(b, 1)})` : "Rule C 空头急拉"))
                      : P
                        ? ((N = "trap"), (D = "Rule B 下跌中继"))
                        : C[1].pass && C[2].pass && C[3].pass
                          ? ((N = "watch"), (D = g ? (C[4].pass ? "回踩就绪·待收阳" : "多头观察·勿追高") : "大盘断路冻结"))
                          : C[1].pass && (p >= S || S >= 0.98 * t.ma50)
                            ? ((N = "repair"), (D = "结构修复中"))
                            : ((N = "trap"), (D = L.pe < 0 ? "亏损排雷回避" : "左侧空头回避")),
          Object.assign({}, L, {
            px: p,
            ret1: h,
            simMa5: w,
            simMa20: S,
            simBias: b,
            simMinDd3: M,
            rsi6: i,
            rsi14: l,
            simCat: N,
            simLabel: D,
            simRuleA: F,
            allSix: _,
            isHoldingGuard: T,
            simRuleC: R,
            live: r,
            gates: B.gates,
            qScore: B.qScore,
            fpFlags: B.fpFlags,
            atrPct: B.atrPct,
            vwap: B.vwap,
            regInfo: B.regInfo,
          })
        );
      }),
      w = window.LanShuNews
        ? window.LanShuNews.analyzeFlashes(s.rawFlashes, $, g, { quoteSyncTime: `${bjDay()} ${s.lastSyncStr}`, quoteIsLive: s.feedOnline })
        : { items: [], summary: { bullCount: 0, bearCount: 0, macroCount: 0, isolatedCount: 0, tempScore: 50, topSectors: [], resonanceStocks: [], trapAlertStocks: [] } };
    return {
      simSseClose: o,
      simSseRet1: i,
      simMa5: d,
      simMa10: m,
      simMa20: u,
      idxStruct: idxStruct,
      idxRegime: idxRegime,
      gateOpen: g,
      brokenL1: h,
      regimeState: v,
      regimeShort: f,
      posCap: x,
      stocks: $,
      news: w,
    };
  }
  function $(e, t, n) {
    const a = s.liveQuotes[e],
      o = a ? a.price : t.close_1207,
      i = a ? a.pct : t.ret1_pct;
    return { px: +(o * (1 + n)).toFixed(2), pct: +(100 * ((1 + i / 100) * (1 + n) - 1)).toFixed(2) };
  }
  function w(e) {
    const t = s.shockPct / 100,
      n = {};
    IDX_KEYS.forEach((a) => {
      n[a] = a === SSE ? { px: e.simSseClose, pct: e.simSseRet1 } : $(a, s.data.indices_1207[IDX_INFO[a].seed], IDX_INFO[a].shock * t);
    });
    (Object.keys(n).forEach((e) => {
      const t = document.getElementById("idxPx_" + e),
        s = document.getElementById("idxPct_" + e);
      (t && (t.textContent = l(n[e].px, 2)), s && ((s.textContent = c(n[e].pct, 2)), (s.className = "idx-pct num " + m(n[e].pct))));
    }),
      document.querySelectorAll("#indexTape .idx-chip").forEach((e) => {
        e.classList.toggle("active", e.getAttribute("data-idx") === s.activeCode);
      }),
      (function () {
        const sel = document.getElementById("selQuickIndex");
        if (sel) sel.value = isIdxKey(s.activeCode) ? s.activeCode : "";
      })());
    const a = document.getElementById("topGateBadge");
    ((a.className = "gate-badge " + e.regimeState), (a.textContent = e.regimeShort));
    const o = document.getElementById("feedDot"),
      i = document.getElementById("feedStatus");
    (s.feedOnline
      ? ((o.className = "live-dot ok pulse"),
        (i.textContent = `${s.feedProvider} · ${0 === s.pollMs ? "暂停" : 1e3 === s.pollMs ? "1s极速" : s.pollMs / 1e3 + "s"}${s.lastRttMs > 0 ? " · " + s.lastRttMs + "ms" : ""}${s.pollBackoff ? " [退避]" : ""}`))
      : ((o.className = "live-dot"), (i.textContent = `${s.feedProvider} · ${0 === s.pollMs ? "暂停" : "1s待直连"}`)),
      (document.getElementById("lastTickTime").textContent = `数据源：${s.feedProvider} (${s.lastSyncStr})`));
    const r = document.getElementById("portTabCount");
    (r && (r.textContent = String(s.holdings.length)), S(e));
  }
  function S(e) {
    const t = e.news.items,
      n = document.getElementById("jin10LiveBadge"),
      a = document.getElementById("jin10HeadlineBtn"),
      i = document.getElementById("newsTabCount");
    window.GuanChaoMarketDesk && window.GuanChaoMarketDesk.badge();
    i && t.length && (i.textContent = String(t.length));
    /* 顶栏电报条：有本站接口时只滚 /api/flashes 取到的（s.tickerFeed）；静态镜像上没有接口，才用浏览器直连合并出来的那份。
       只滚 24 小时内的；一条都没有就写「快讯未核验」，不留旧字，也不受快讯页筛选条件的影响。 */
    const feed = s.tickerFeed,
      lines = tickerLines(feed ? feed.items : s.newsOnline ? s.rawFlashes : [], Date.now());
    /* 第一次取数还没回来：保留页面上的「正在连接」，不抢着说未核验 */
    if (!lines.length) return void (s.tickerTried && ((n.textContent = "7×24电报"), (n.className = "tele-badge num"), (a.textContent = "快讯未核验")));
    const l = lines[s.tickerIdx % lines.length],
      an = t.find((x) => x.id === l.id);
    ((n.textContent = (feed ? feed.source : s.newsProvider) || "7×24电报"),
      (n.className = "tele-badge num" + (l.important || (an && an.important) ? " imp" : "")),
      (a.textContent = `[${l.stamp}] ${l.content}` + (an && an.gateTag ? `  — (${an.gateTag})` : "")));
  }
  /* 电报条要滚的行：带得出日期时间、发布时间在过去 24 小时内的，新的在前。不是今天的在时间前面写上月-日。 */
  function tickerLines(items, nowMs) {
    const today = new Date(nowMs + 288e5).toISOString().slice(0, 10);
    return (Array.isArray(items) ? items : [])
      .map((x) => {
        const d = x && String(x.date || ""),
          tm = x && String(x.time || ""),
          txt = x && String(x.content || x.title || "").trim();
        if (!txt || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}/.test(tm)) return null;
        const ms = Date.parse(d + "T" + (tm.length >= 8 ? tm.slice(0, 8) : tm.slice(0, 5) + ":00") + "+08:00");
        if (!Number.isFinite(ms) || nowMs - ms > 864e5 || ms - nowMs > 6e5) return null;
        return { id: x.id, ms: ms, stamp: (d === today ? "" : d.slice(5) + " ") + tm.slice(0, 5), content: txt, important: !!x.important };
      })
      .filter(Boolean)
      .sort((p, q) => q.ms - p.ms);
  }
  /* 顶栏电报条的数据：本站 /api/flashes。取不到就是空（电报条写未核验）；没有本站接口（静态镜像、本地文件）时为 null。 */
  async function loadTickerFeed() {
    const k = window.GuanChaoKernel,
      base = k && k.apiBase ? k.apiBase() : null;
    if (!base) return void (s.tickerFeed = null);
    let feed = { items: [], source: "" };
    try {
      const r = await fetch(base + "/api/flashes?_=" + Date.now()),
        j = await r.json();
      r.ok && j && j.ok && Array.isArray(j.items) && (feed = { items: j.items, source: String(j.source || "") });
    } catch (err) {}
    ((s.tickerFeed = feed), (s.tickerTried = !0));
  }
  function b(e) {
    const t = e.stocks,
      n = {};
    (s.holdings.forEach((e) => {
      n[e.code] = e;
    }),
      (document.getElementById("cAll").textContent = String(t.length)),
      (document.getElementById("mobWlCount").textContent = String(t.length)));
    const a = document.getElementById("cHold");
    (a && (a.textContent = String(s.holdings.length)),
      (document.getElementById("cTrig").textContent = String(t.filter((e) => "trig" === e.simCat).length)),
      (document.getElementById("cWatch").textContent = String(t.filter((e) => "watch" === e.simCat).length)),
      (document.getElementById("cRepair").textContent = String(t.filter((e) => "repair" === e.simCat).length)),
      (document.getElementById("cTrap").textContent = String(t.filter((e) => "trap" === e.simCat).length)),
      (document.getElementById("cStar").textContent = String(s.stars.size)));
    let o = t.filter((e) => {
      if ("hold" === s.wlFilter && !n[e.code]) return !1;
      if ("star" === s.wlFilter && !s.stars.has(e.code)) return !1;
      if (!["all", "star", "hold"].includes(s.wlFilter) && e.simCat !== s.wlFilter) return !1;
      if (s.wlSearch) {
        const t = s.wlSearch.toLowerCase();
        if (!`${e.code} ${e.name} ${e.sector} ${e.sw_industry} ${e.simLabel}`.toLowerCase().includes(t)) return !1;
      }
      return !0;
    });
    const i = { trig: 1, watch: 2, repair: 3, trap: 4, freeze: 5 };
    o.sort((e, t) => {
      const a = n[e.code] ? 0 : 1,
        o = n[t.code] ? 0 : 1;
      return "hold" === s.wlFilter && a !== o ? a - o : i[e.simCat] - i[t.simCat] || t.qScore - e.qScore || e.priority - t.priority;
    });
    document.getElementById("watchlistContainer").innerHTML = o
      .map((e) => {
        const t = e.code === s.selectedStock,
          a = s.stars.has(e.code),
          o = n[e.code],
          i = "trig" === e.simCat ? (e.allSix ? "var(--celadon)" : "var(--indigo)") : "watch" === e.simCat ? "var(--ochre)" : "trap" === e.simCat ? "var(--cinnabar)" : "var(--ink-4)",
          r = s.prevPrices[e.code],
          d = r && e.px > r ? "flash-up" : r && e.px < r ? "flash-down" : "",
          m = e.ret1 > 0.001 ? "up" : e.ret1 < -0.001 ? "down" : "flat",
          u = o ? `<span class="hold-tag num">持${o.shares}股</span>` : "";
        return `<div class="wl-row ${t ? "selected" : ""} ${d}" data-code="${e.code}">\n        <button type="button" class="star-mini ${a ? "on" : ""}" data-star="${e.code}">${a ? "★" : "☆"}</button>\n        <div class="wl-name-wrap">\n          <div class="wl-name"><span class="sig-dot" style="background:${i};"></span><span>${e.name}</span>${u}</div>\n          <div class="wl-sub num">${e.code} · ${e.sw_industry} · RSI ${null !== e.rsi14 ? l(e.rsi14, 0) : "--"}</div>\n        </div>\n        <div class="wl-px num">${l(e.px)}</div>\n        <div class="wl-chg"><span class="chg-pill num ${m}">${c(e.ret1, 2)}</span></div>\n      </div>`;
      })
      .join("");
  }
  function k(e) {
    const t = e.stocks.find((e) => e.code === s.selectedStock) || e.stocks[0];
    if (!t) return;
    ((document.getElementById("rStockTitle").textContent = `${t.name} (${t.code})`), (document.getElementById("rBoardTag").textContent = `${t.sw_industry} · ${t.board}`));
    const n = t.live,
      a = n ? n.prevClose : +(t.close_1207 / (1 + t.ret1_1207_pct / 100)).toFixed(2),
      o = n && n.limitUp ? { limitUp: n.limitUp, limitDown: n.limitDown } : window.LanShuFeed ? window.LanShuFeed.calcBoardLimits(t.code, t.name, a) : { limitUp: null, limitDown: null },
      i = buildOrderBookLevels(0, n);
    document.getElementById("rBookStatus").textContent = i.live ? `五档实时 · ${n.source}` : "无实时L1五档 · 严格留白";
    const r = i.commRatio > 0 ? "up" : i.commRatio < 0 ? "down" : "muted",
      u = null === i.commDiff ? "--" : i.commDiff > 0 ? "+" + i.commDiff : String(i.commDiff);
    document.getElementById("rBookHeaderStrip").innerHTML =
      `\n      <span>委比 <strong class="${r}">${null !== i.commRatio ? c(i.commRatio, 2) : "--"}</strong> · 委差 <strong class="${r}">${u}</strong></span>\n      <span>涨停 <strong class="up">${o.limitUp ? l(o.limitUp) : "--"}</strong> / 跌停 <strong class="down">${o.limitDown ? l(o.limitDown) : "--"}</strong></span>\n    `;
    const p = i.live ? Math.max(1, ...i.asks.map((e) => e.vol || 0), ...i.bids.map((e) => e.vol || 0)) : 1,
      g = [4, 3, 2, 1, 0]
        .map((e) => {
          const t = i.asks[e],
            n = i.live && t.px > 0,
            s = n ? Math.min(100, Math.round(((t.vol || 0) / p) * 100)) : 0;
          return `<div class="book-row">\n        <span class="muted">卖${e + 1}</span>\n        <span class="${n ? m(t.px - a) : "muted"}">${n ? l(t.px) : "--"}</span>\n        <div class="book-bar-wrap"><div class="book-bar ask" style="width:${s}%"></div></div>\n        <span style="text-align:right;" class="${n ? "" : "muted"}">${n ? t.vol : "--"}</span>\n      </div>`;
        })
        .join(""),
      h = [0, 1, 2, 3, 4]
        .map((e) => {
          const t = i.bids[e],
            n = i.live && t.px > 0,
            s = n ? Math.min(100, Math.round(((t.vol || 0) / p) * 100)) : 0;
          return `<div class="book-row">\n        <span class="muted">买${e + 1}</span>\n        <span class="${n ? m(t.px - a) : "muted"}">${n ? l(t.px) : "--"}</span>\n        <div class="book-bar-wrap"><div class="book-bar bid" style="width:${s}%"></div></div>\n        <span style="text-align:right;" class="${n ? "" : "muted"}">${n ? t.vol : "--"}</span>\n      </div>`;
        })
        .join(""),
      v = +(t.px - a).toFixed(2),
      f = i.live ? "" : '<div class="book-blank-note">未获交易所实时L1五档挂单，严守专业规范留白（绝不合成假买一卖一）</div>';
    document.getElementById("orderBookBox").innerHTML =
      `${g}\n      <div class="book-mid">\n        <strong class="${m(t.ret1)}" style="font-size:15px;">${l(t.px)}</strong>\n        <span class="${m(t.ret1)}">${c(t.ret1)} (${v >= 0 ? "+" : ""}${l(v)})</span>\n      </div>\n      ${h}${f}`;
    const y = s.data.stock_bars[t.code] || [],
      x = y.length ? y[y.length - 1] : null,
      isLiveQ = Boolean(n && !n.isSeed),
      isPre = Boolean(n && n.isPreOpen),
      openVal = n && null !== n.open ? n.open : !n && x ? x.o : null,
      highVal = n && null !== n.high ? n.high : !n && x ? x.h : null,
      lowVal = n && null !== n.low ? n.low : !n && x ? x.l : null,
      volVal = n && Number.isFinite(n.vol) && !isPre ? n.vol : x && x.v ? x.v : null,
      amtStr = n && null !== n.amountYi && !isPre ? `${l(n.amountYi)} 亿` : "--",
      fmtSideVol = (val, cls) => (isLiveQ && !isPre && null !== val && Number.isFinite(val) ? (0 === val ? "0" : `<span class="${cls}">${d(val)}</span>`) : "--"),
      vwapVal = isLiveQ && !isPre && null !== n.avgPx && Number.isFinite(n.avgPx) && n.avgPx > 0 ? n.avgPx : n && n.isSeed && n.vol > 0 && n.amountYi > 0 && null !== n.avgPx ? n.avgPx : null,
      ampVal = n && null !== n.amplitude && Number.isFinite(n.amplitude) ? `${l(n.amplitude)}%` : "--",
      $ = [
        ["今开", null !== openVal ? `<span class="${m(openVal - a)}">${l(openVal)}</span>` : "--"],
        ["昨收", l(a)],
        ["最高", null !== highVal ? `<span class="${m(highVal - a)}">${l(highVal)}</span>` : "--"],
        ["最低", null !== lowVal ? `<span class="${m(lowVal - a)}">${l(lowVal)}</span>` : "--"],
        ["总手", null !== volVal && volVal > 0 ? `${d(volVal)}手` : 0 === volVal && isLiveQ ? "0手" : "--"],
        ["金额", amtStr],
        ["外盘", fmtSideVol(n ? n.outerVol : null, "up")],
        ["内盘", fmtSideVol(n ? n.innerVol : null, "down")],
        ["换手", n && null !== n.turnover && !isPre ? `${l(n.turnover)}%` : "--"],
        ["量比", isLiveQ && n.volRatio ? l(n.volRatio) : "--"],
        ["均价", null !== vwapVal ? `<span class="${m(vwapVal - a)}">${l(vwapVal)}</span>` : "--"],
        ["振幅", ampVal],
      ],
      quantSupp = `<div class="kv-quant-strip"><div class="kv-item"><span class="muted">Wilder RSI14</span><strong><span class="${t.rsi14 >= 75 ? "cinnabar" : t.rsi14 >= 42 && t.rsi14 <= 65 ? "celadon" : ""}">${null !== t.rsi14 ? l(t.rsi14, 1) : "--"}</span></strong></div><div class="kv-item"><span class="muted">PE / 股息</span><strong>${t.pe > 0 ? l(t.pe, 1) + "x" : "亏损"} / ${l(t.div_yield, 2)}%</strong></div></div>`;
    ((document.getElementById("kvSnapshot").innerHTML = $.map(([e, t]) => `<div class="kv-item"><span class="muted">${e}</span><strong>${t}</strong></div>`).join("") + quantSupp),
      (function (code, t, n) {
        const box = document.getElementById("tickDetailBox"),
          hint = document.getElementById("rTickHint"),
          tape = Array.isArray(s.tickTape[code]) ? s.tickTape[code] : [],
          baseTicks = t && !t.isSeed && Array.isArray(t.ticks) && t.ticks.length > 0 ? t.ticks : [],
          merged = tape.length > 0 ? tape : baseTicks;
        if (!s.feedOnline || !t || t.isSeed || !merged.length)
          return (
            (hint.textContent = "逐笔留白 · 拒绝伪造"),
            void (box.innerHTML = '<div class="book-blank-note" style="margin:4px 0;">暂无交易所实时逐笔成交明细（离线快照或无增量成交严格留白；盘中1s极速直连自动捕获真实B/S逐笔与≥20万大单）</div>')
          );
        ((hint.textContent = tape.some((x) => x.syntheticDelta) ? "1s实时逐笔增量 · B外/S内" : "腾讯实时逐笔 · B外/S内"),
          (box.innerHTML = merged
            .slice(0, 10)
            .map((e) => {
              const arrow = "B" === e.side ? "↑" : "S" === e.side ? "↓" : "·",
                cls = "B" === e.side ? "up" : "S" === e.side ? "down" : "muted",
                blk = e.isBlock || e.amountYuan >= 2e5;
              return `<div class="tick-row${blk ? " block-trade" : ""}">\n<span class="muted">${e.t}</span>\n<span class="${m(e.px - n)}">${l(e.px)} ${arrow}</span>\n<span style="text-align:right;" class="${cls}">${e.vol}${blk ? "★" : ""}</span>\n<span style="text-align:right;font-weight:700;" class="${cls}">${e.side}</span>\n</div>`;
            })
            .join("")));
      })(t.code, n, a));
    const w = t.gates.slice(0, 6).filter((e) => e.pass).length,
      S = document.getElementById("rVerdictLabel");
    ((S.textContent = t.simLabel),
      (S.className = t.allSix ? "celadon" : t.isHoldingGuard ? "indigo" : "trap" === t.simCat ? "cinnabar" : "ochre"),
      (document.getElementById("rGateScore").textContent = `${w}/6 门控 · Q${t.qScore}`));
    const b = t.qScore >= 75 ? "var(--celadon)" : t.qScore >= 52 ? "var(--ochre)" : "var(--cinnabar)";
    ((document.getElementById("rQualityBar").innerHTML =
      `\n      <span>九因子质量分 <strong style="color:${b};">${t.qScore}/100</strong></span>\n      <div class="qscore-track"><div class="qscore-fill" style="width:${t.qScore}%;background:${b};"></div></div>\n      <span class="muted">单票≤${t.atrPct > 3.8 ? "10%" : "15%"}</span>\n    `),
      (document.getElementById("rFalsePosFlags").innerHTML = t.fpFlags
        .map((e) => `<span class="fp-chip ${"danger" === e.level ? "danger" : "clean" === e.level ? "clean" : ""}">${e.text}</span>`)
        .join("")));
    const E = kStop(t),
      M = null != E && t.px > 0 ? 100 * (E / t.px - 1) : null;
    ((document.getElementById("rStopPx").textContent = "688121" === t.code ? "已停牌" : null == E ? "未核验" : `${l(E)} 元`), (document.getElementById("rStopDist").textContent = "688121" === t.code || null == M ? "--" : c(M, 2)));
    let I = "";
    ((I =
      "688121" === t.code
        ? "科创板退市对照样本，永久剔除。"
        : t.regInfo
          ? `${t.regInfo.regBadge}：${t.regInfo.summary}`
          : t.unlock_freeze
            ? `解禁事件冻结期，严禁新开仓；待解禁落地守住 MA20(${l(t.simMa20)}) 再评估。`
            : t.allSix
              ? `6/6 六维门控实时全绿（Wilder RSI14=${l(t.rsi14, 1)}）！总仓受大盘 ${e.posCap} 约束，非一字涨停分仓介入，跌破 ${l(E)} 无条件止损。`
              : t.isHoldingGuard
                ? `前序 Rule A 触发老仓守线中（今日未满足 G6 新开仓涨幅/回踩条件）；持仓以硬止损 ${l(E)} 跟踪守仓，新仓不追。`
                : "watch" === t.simCat
                  ? t.gates[4].pass
                    ? `回踩深度已达标(${c(t.simMinDd3, 1)})，盯紧盘中何时放量收阳(≥+0.5%)站上 MA5(${l(t.simMa5)}) 触发右侧买点。`
                    : `多头排列但近3日回撤仅 ${c(t.simMinDd3, 1)}（不足 -3.5% 洗盘阈值），拒绝追高，等回踩 MA20(${l(t.simMa20)}) 击球带。`
                  : "repair" === t.simCat
                    ? `底部/均线结构修复中，等待 MA20(${l(t.simMa20)}) 走稳 MA50(${l(t.ma50)}) 上方且斜率转正。`
                    : t.simRuleC
                      ? "触发 Rule C 极端高乖离或空头急拉警报，严禁追高或接飞刀！"
                      : t.pe < 0
                        ? "TTM 亏损排雷拦截（若属周期拐点需结合现金流与PB复核）。"
                        : "中期均线空头排列，保持 0 仓位左侧回避。"),
      (document.getElementById("rTrigText").textContent = I),
      (document.getElementById("gateList").innerHTML = t.gates
        .map(
          (e) =>
            `\n      <div class="gate-row" data-gid="${e.id}" style="cursor:pointer;" title="开启李大霄伴读时点击可单讲该因子">\n        <span><strong style="color:${e.pass ? "var(--celadon)" : "var(--cinnabar)"};margin-right:5px;">${e.pass ? "✓" : "✕"}</strong>${e.name}</span>\n        <span class="num" style="color:${e.pass ? "var(--ink-2)" : "var(--cinnabar)"};">${e.val}</span>\n      </div>\n    `,
        )
        .join("")));
    const L = e.news.items
        .filter((e) => "overseas_isolated" !== e.tier && (e.matchedStocks.some((e) => e.code === t.code) || ("sector_clue" === e.tier && e.matchedSectors.includes(t.sw_industry))))
        .slice(0, 3),
      B = document.getElementById("rStockNewsBox");
    L.length
      ? (B.innerHTML = L.map(
          (e) =>
            `\n        <div class="sn-item" data-open-news="1">\n          <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-3);margin-bottom:2px;">\n            <span class="num">${e.time} · ${e.epistemicBadge}</span>\n            <strong class="${"bull" === e.sentiment ? "up" : "bear" === e.sentiment ? "down" : "indigo"}">${e.gateTag}</strong>\n          </div>\n          <div>${e.content.slice(0, 68)}${e.content.length > 68 ? "..." : ""}</div>\n        </div>\n      `,
        ).join(""))
      : (B.innerHTML = `<div class="muted" style="font-size:12px;">近期暂无 ${t.name} 直接关联电报（已过滤无因果外盘/异业噪音），按纯技术门控执行。</div>`);
  }
  function E(e) {
    const t = document.getElementById("newsProviderBadge");
    t && (t.textContent = `${s.newsProvider} (${e.news.items.length}条)`);
    const n = e.news.items.filter((e) => {
      if ("imp" === s.newsFilter && !e.important) return !1;
      if ("pool" === s.newsFilter && 0 === e.matchedStocks.length) return !1;
      if ("bull" === s.newsFilter && "bull" !== e.sentiment) return !1;
      if ("bear" === s.newsFilter && "bear" !== e.sentiment) return !1;
      if ("isolated" === s.newsFilter && "overseas_isolated" !== e.tier) return !1;
      if (s.newsSearch) {
        const t = s.newsSearch.toLowerCase();
        if (!`${e.content} ${e.gateTag} ${e.epistemicBadge} ${e.matchedSectors.join(" ")} ${e.matchedStocks.map((e) => e.name + e.code).join(" ")}`.toLowerCase().includes(t)) return !1;
      }
      return !0;
    });
    document.getElementById("newsTimelineList").innerHTML =
      n
        .map((e) => {
          const t = "overseas_isolated" === e.tier ? "isolated" : e.important ? "imp" : "bull" === e.sentiment ? "bull" : "bear" === e.sentiment ? "bear" : "",
            n = "overseas_isolated" === e.tier ? "info" : "bull" === e.sentiment ? "buy" : "bear" === e.sentiment ? "trap" : "news",
            a = "direct" === e.tier ? "实锤" : "行业线索·待查",
            o = e.matchedStocks
              .map((e) => `<button type="button" class="n-chip num" data-jump="${e.code}">[${a}] ${e.name} <span class="${m(e.ret1)}">${c(e.ret1)}</span> · ${e.simLabel}</button>`)
              .join(""),
            i = e.matchedSectors.map((e) => `<span class="muted" style="font-size:12px;">#${e}</span>`).join(" "),
            l = e.evidence || {},
            r = s.openEvidenceIds.has(String(e.id)),
            d =
              "overseas_isolated" === e.tier
                ? '<span class="muted" style="font-size:12px;">已隔离外盘/异地噪音（0只A股被强行关联）</span>'
                : '<span class="muted" style="font-size:12px;">宏观/全市场电报（仅参考 G1 大盘门控，不强推个股）</span>';
          return `<article class="news-card ${t}">\n        <div class="news-meta num">\n          <span><strong>${(e.date || "").slice(5)} ${e.time}</strong> · ${e.source} · <strong class="indigo">${e.epistemicBadge}</strong> ${i}</span>\n          <span class="alert-tag ${n}">${e.gateTag}</span>\n        </div>\n        <div class="news-body ${e.important ? "imp-txt" : ""}">${e.content}</div>\n        <div class="news-quant-line"><strong>量化联动研判：</strong>${e.quantNote}</div>\n        <div class="news-stock-chips">\n          ${o || d}\n          <button type="button" class="ev-toggle-btn num" data-ev-toggle="${e.id}" style="margin-left:auto;">🔍 ${r ? "收起证据链" : "匹配证据链"}</button>\n          <a href="${e.url}" target="_blank" rel="noopener noreferrer" class="muted num" style="font-size:12px;text-decoration:underline;">原文 ↗</a>\n        </div>\n        <div class="ev-drawer ${r ? "open" : ""}" id="ev_${String(e.id).replace(/[^a-zA-Z0-9_-]/g, "_")}">\n          <div><strong>1. 证据分级：</strong>${l.epistemicBadge || "--"}（tier: <code>${l.tier || "--"}</code>）</div>\n          <div><strong>2. 公司直达词元：</strong>${l.directTokens && l.directTokens.length ? l.directTokens.join("、") : "无（未点名具体A股公司，禁止标为个股既定利好）"}</div>\n          <div><strong>3. 行业线索词元：</strong>${l.sectorTokens && l.sectorTokens.length ? l.sectorTokens.join("、") : "无"}</div>\n          <div><strong>4. 负向排斥与外盘拦截：</strong>${l.maskedExclusions && l.maskedExclusions.length ? l.maskedExclusions.join("；") : "无伪子串冲突"} ${l.overseasHits && l.overseasHits.length ? `| 命中海外主体: [${l.overseasHits.join("、")}]` : ""}</div>\n          <div><strong>5. 时间锚点防伪共振：</strong>${l.temporalTag || "--"}</div>\n        </div>\n      </article>`;
        })
        .join("") ||
        '<div class="muted" style="padding:18px;text-align:center;">' +
          (s.rawFlashes.length ? "当前筛选条件下没有快讯。" : "快讯没接上（未核验）。这里不放旧存档，点上面的「刷新电报」再试一次。") +
          "</div>";
    const a = e.news.summary,
      o = a.tempScore >= 62 ? "var(--celadon)" : a.tempScore <= 40 ? "var(--cinnabar)" : "var(--ochre)";
    ((document.getElementById("newsThermoBox").innerHTML =
      `\n      <div class="sec-title"><span>快讯多空比（只数快讯条数，不是盘面温度）</span><strong class="num" style="color:${o};">${a.tempScore} / 100</strong></div>\n      <div class="qscore-track" style="height:8px;margin-bottom:7px;"><div class="qscore-fill" style="width:${a.tempScore}%;background:${o};"></div></div>\n      <div class="num" style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:8px;flex-wrap:wrap;gap:4px;">\n        <span class="up">本土偏多 ${a.bullCount}</span>\n        <span class="indigo">宏观 ${a.macroCount}</span>\n        <span class="down">风险排雷 ${a.bearCount}</span>\n        <span class="muted">外盘已隔离 ${a.isolatedCount || 0}</span>\n      </div>\n      <div style="font-size:12px;color:var(--ink-2);">\n        <strong>本土申万行业线索热度：</strong>\n        ${a.topSectors.map((e) => `<span class="fp-chip clean" style="margin-right:4px;">${e.name} (${e.score > 0 ? "+" : ""}${e.score})</span>`).join("") || "当前无显著单行业倾斜"}\n      </div>\n    `),
      (document.getElementById("newsResonanceBox").innerHTML =
        `\n      <div class="sec-title"><span>多头达标 + 资讯核验池（严分实锤与线索）</span><span class="num celadon">${a.resonanceStocks.length} 只</span></div>\n      <div style="display:flex;flex-direction:column;gap:5px;font-size:12px;">\n        ${a.resonanceStocks.map((e) => `\n          <div class="sn-item" data-jump="${e.stock.code}">\n            <div style="display:flex;justify-content:space-between;">\n              <strong>[${e.tierBadge}] ${e.stock.name} (${e.stock.code})</strong>\n              <span class="num ${m(e.stock.ret1)}">${l(e.stock.px)} (${c(e.stock.ret1)})</span>\n            </div>\n            <div class="muted" style="font-size:12px;">${e.stock.simLabel} · RSI14 ${l(e.stock.rsi14, 1)} | [${e.flashTime}] ${e.headline}</div>\n          </div>\n        `).join("") || '<div class="muted">当前无满足“公司直达或6/6全绿”的高置信共振标的（普通行业线索不强充共振）。</div>'}\n      </div>\n    `));
    const i = e.stocks.filter((e) => e.simRuleC || e.pe < 0).slice(0, 5);
    document.getElementById("newsRiskBox").innerHTML =
      `\n      <div class="sec-title"><span>利空排雷与高危诱多拦截（严禁违纪）</span><span class="num cinnabar">风控红线</span></div>\n      <div style="display:flex;flex-direction:column;gap:5px;font-size:12px;">\n        ${a.trapAlertStocks.length ? a.trapAlertStocks.map((e) => `\n          <div class="sn-item" data-jump="${e.stock.code}">\n            <div style="display:flex;justify-content:space-between;">\n              <strong class="cinnabar">[${e.tierBadge}] ${e.stock.name} (${e.stock.code})</strong>\n              <span class="num ${m(e.stock.ret1)}">${c(e.stock.ret1)} · ${e.stock.simLabel}</span>\n            </div>\n            <div class="muted" style="font-size:12px;">[${e.flashTime}] ${e.headline}</div>\n          </div>\n        `).join("") : i.map((e) => `\n          <div class="sn-item" data-jump="${e.code}">\n            <div style="display:flex;justify-content:space-between;">\n              <strong class="cinnabar">${e.name} (${e.code})</strong>\n              <span class="num">${e.simLabel}</span>\n            </div>\n            <div class="muted" style="font-size:12px;">Bias20 ${c(e.simBias, 1)} · PE ${e.pe > 0 ? l(e.pe, 1) + "x" : "亏损"} — 严禁借题材违纪追高</div>\n          </div>\n        `).join("")}\n      </div>\n    `;
  }
  const escH = (v) => String(null == v ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  /* 一键复制长辈叮嘱：文字由内核给，这里只负责复制并把复制出去的原文摆在按钮下面。 */
  function copyElderNote(btn) {
    const code = btn.getAttribute("data-elder-note");
    const G = window.GuanChaoKernel;
    const hold = (s.holdings || []).find((h) => h && h.code === code);
    if (!G || !G.elderNoteFor || !hold) return;
    const sim = window.LanShuApp && window.LanShuApp.getSim ? window.LanShuApp.getSim() : null;
    const row = (sim && (sim.stocks || []).find((k) => k.code === code)) || { code: code, name: hold.name };
    const note = G.elderNoteFor(row, hold);
    if (!note || !note.text) return;
    const host = btn.parentNode;
    let box = host.querySelector(".gc-wx-preview");
    box || ((box = document.createElement("pre")), (box.className = "gc-wx-preview"), host.appendChild(box));
    box.textContent = note.text;
    const done = (okCopy) => {
      btn.textContent = okCopy ? "已复制，去微信粘贴即可 ✓" : "复制没成功，请长按下面的文字手动复制";
      setTimeout(() => {
        btn.textContent = "复制发微信长辈叮嘱";
      }, 4000);
    };
    navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(note.text).then(() => done(!0), () => done(!1)) : done(!1);
  }
  "undefined" != typeof document &&
    document.addEventListener("click", (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest("[data-elder-note]") : null;
      btn && copyElderNote(btn);
    });
  /* 适老页持仓卡的“明天怎么做”：和今晚简报同一份内核剧本，一条不改。内核给不出剧本时只说保护价。 */
  function elderPlaybook(stk, hold) {
    const G = window.GuanChaoKernel;
    try {
      return G && G.playbookFor ? G.playbookFor(stk, hold) : null;
    } catch (err) {
      return null;
    }
  }
  /* 卡片抬头的「安心防守保护价」：剧本里有一条正在用、比止损线更高的守线（涨停后的守线、奔跑仓的跟踪线，
     写成「收盘守住 X」）时，抬头就写这条 X——抬头和下面的步骤是同一个数。没有这样的守线就还是止损线。
     数字只从剧本那一行里取，这里不另算。 */
  function elderGuardPrice(pb, stop) {
    if (!(Number(stop) > 0) || !pb || "OK" !== pb.status || !Array.isArray(pb.lines)) return stop;
    let g = Number(stop);
    pb.lines.forEach((x) => {
      const m = x && "hold" === x.kind ? /^收盘守住\s*(\d+(?:\.\d+)?)/.exec(String(x.when || "")) : null;
      m && Number(m[1]) > g && (g = Number(m[1]));
    });
    return g;
  }
  function elderScript(stk, hold, stop, breakEven, pb) {
    if (!pb || "OK" !== pb.status || !pb.lines || !pb.lines.length)
      return `安心保护价 ${l(stop)} 元，只看收盘：收盘跌破这条线就减仓；没跌破不动。整笔卖出保本价 ${l(breakEven)} 元。`;
    return (
      `<b>${escH(pb.forSession)}怎么做：</b><ol style="margin:6px 0 6px 1.2em;padding:0;">` +
      pb.lines.map((x) => `<li style="margin-bottom:4px;">${escH(x.when)} → ${escH(x.then)}</li>`).join("") +
      `</ol><span>认错线：${escH(pb.invalidation)}　整笔卖出保本价 ${l(breakEven)} 元。</span>`
    );
  }
  /* 适老页第三栏：只放取得到、带时间的真消息。取不到就写未核验，不拿旧稿充数。 */
  function elderNewsHtml() {
    const G = window.GuanChaoKernel;
    const cards = [];
    let lead = null;
    try {
      lead = G && G.leadFor ? G.leadFor() : null;
    } catch (err) {
      lead = null;
    }
    if (lead && "OK" === lead.status)
      cards.push({ src: "lead", tag: "隔夜外盘", tagCls: "HEADWIND" === lead.bias ? "warn-tag" : "safe-tag", title: lead.label, rows: [["依据", lead.detail]].concat((lead.script || []).slice(0, 2).map((x) => ["明早", x.when + " → " + x.then])) });
    else cards.push({ src: "lead", tag: "隔夜外盘 · 未核验", tagCls: "warn-tag", title: "外盘数据今晚没核验到，不给方向", rows: [["原因", (lead && lead.detail) || "隔夜外盘未取到。"], ["怎么办", "不因为外盘去买卖，持仓只看下面每张卡片上的保护价。"]] });
    (s.holdings || []).forEach((h) => {
      if (!h || !h.code) return;
      G && G.loadCatalysts && G.loadCatalysts(h.code);
      const rec = G && G.catalystsFor ? G.catalystsFor(h.code) : null;
      const list = rec && Array.isArray(rec.catalysts) ? rec.catalysts.filter((x) => x && x.title && x.time).slice().sort((x, y) => (x.time < y.time ? 1 : -1)).slice(0, 3) : null;
      const notices = rec && Array.isArray(rec.notices) ? rec.notices.filter((x) => x && x.title && x.time).slice().sort((x, y) => (x.time < y.time ? 1 : -1)).slice(0, 2) : [];
      if (!list || (!list.length && !notices.length)) {
        const why = rec && rec.pending && !list ? "正在取这只票的快讯和公告……" : list ? "接口通了，但没有这只票的快讯和公告。" : "这只票的快讯和公告没取到（未核验）。";
        cards.push({ src: "none", tag: `持仓消息 · ${h.name || h.code}`, tagCls: "warn-tag", title: list ? "近期没有取到新消息" : "消息未核验", rows: [["情况", why], ["怎么办", "没取到不代表没有消息。买卖前在券商软件里看一眼这只票的公告。"]] });
        return;
      }
      let nt = null;
      try {
        const row = (window.LanShuApp && window.LanShuApp.getSim && (window.LanShuApp.getSim().stocks || []).find((k) => k.code === h.code)) || { code: h.code, name: h.name };
        nt = G.newsTapeFor ? G.newsTapeFor(row) : null;
      } catch (err) {
        nt = null;
      }
      cards.push({
        src: "flash",
        tag: `持仓消息 · ${h.name || h.code}`,
        tagCls: "safe-tag",
        title: `${h.name || h.code}（${h.code}）最近的快讯与公告`,
        flashes: list.map((x) => ({ time: String(x.time).slice(5, 16), title: x.title, kind: "快讯" })).concat(notices.map((x) => ({ time: String(x.time).slice(5, 16), title: x.title, kind: "公告" }))),
        rows: [["消息和盘面", nt && "UNVERIFIED" !== nt.kind ? (nt.label ? nt.label + "：" : "") + nt.detail : (nt && nt.detail) || "消息与盘面的关系未核验。"]],
      });
    });
    cards.push({ src: "rule", tag: "常识提醒 · 不是新闻", tagCls: "warn-tag", title: "连续涨停、公司还在亏钱的题材股不接", rows: [["为什么", "离均线越远、越没有业绩撑着的票，掉头时跌得越快。排行榜第一页天天涨停的股票，看看就好。"], ["怎么办", "只看有公告、有业绩的消息；直播间和短视频里推荐的小盘连板股一律不碰。"]] });
    return cards
      .map((cd) => {
        const fl = (cd.flashes || []).map((x) => `<div data-elder-src="flash" style="margin-bottom:6px;"><span class="num" style="color:#575047;margin-right:8px;">${escH(x.time)}</span><span class="elder-tag safe-tag" style="margin-right:8px;">${x.kind}</span>${escH(x.title)}</div>`).join("");
        const rows = (cd.rows || []).map((x, k) => `<div style="${k === (cd.rows || []).length - 1 ? "background:#FEF9E7;padding:8px 12px;border-radius:8px;color:#7C2D12;" : "margin-bottom:8px;"}"><strong>【${escH(x[0])}】</strong>${escH(x[1])}</div>`).join("");
        const say = `${cd.title}。${(cd.flashes || []).map((x) => x.title).join("。")}${(cd.flashes || []).length ? "。" : ""}${(cd.rows || []).map((x) => x[0] + "：" + x[1]).join("。")}`;
        return `<article class="elder-card"${"lead" === cd.src ? ' data-elder-src="lead"' : ""}>\n        <div class="elder-card-head">\n          <div><span class="elder-tag ${cd.tagCls}" style="margin-right:10px;">${escH(cd.tag)}</span><strong style="font-size:1.08em;">${escH(cd.title)}</strong></div>\n          <button type="button" class="elder-read-btn" data-elder-speak="${encodeURIComponent(say)}">🔊 读这一条</button>\n        </div>\n        ${fl}${rows}\n      </article>`;
      })
      .join("");
  }
  function M(e, liveTickOnly) {
    const t = document.getElementById("elderShell"),
      n = document.getElementById("proShell"),
      a = document.getElementById("coachFab"),
      o = document.getElementById("coachCard");
    if (!t || !n) return;
    if (
      (document.documentElement.classList.toggle("elder-active", s.elderMode),
      document.body.classList.toggle("elder-active", s.elderMode),
      (n.style.display = s.elderMode ? "none" : "flex"),
      (t.style.display = s.elderMode ? "block" : "none"),
      t.classList.toggle("font-xxl", s.elderFontXxl),
      a && (a.style.display = s.elderMode ? "none" : ""),
      s.elderMode && o && o.classList.remove("open"),
      !s.elderMode)
    )
      return;
    const i = e.simSseRet1 >= 0,
      a20 = Number.isFinite(e.simSseClose) && Number.isFinite(e.simMa20) && e.simMa20 > 0 ? e.simSseClose >= e.simMa20 : null,
      t20 = null === a20 ? "20 日均线未核验" : `上证在 20 日均线 ${r(e.simMa20)} 点${a20 ? "上方" : "下方"}`,
      dayTxt = s.feedOnline ? "今天" : `行情没连上，按 ${(s.data && s.data.as_of_date) || "上一份"} 存档：`,
      d = e.gateOpen ? `${dayTxt}大盘天气【平稳偏暖】（${t20}）` : `${dayTxt}大盘天气【偏凉需谨慎】（${t20}，今天不加仓）`,
      sumTxt = e.gateOpen
        ? "大盘没有破位，持仓不用因为大盘去动。每只票只看下面卡片上的安心保护价：收盘跌破就按卡片写的做，没跌破不动。连续涨停的热门股不追；被立案或戴 ST 帽子的一律不碰。"
        : "大盘偏弱，今天不加仓、不换股。持仓只看下面卡片上的安心保护价：收盘跌破就减仓，不要硬扛。被立案或戴 ST 帽子的一律不碰。";
    document.getElementById("elderMarketBanner").innerHTML =
      `\n      <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:12px;">\n        <div>\n          <span style="font-weight:800;font-size:1.15em;">上证指数（沪指）：</span>\n          <strong class="num" style="font-size:1.45em;color:${i ? "#B91C1C" : "#15803D"};">${r(e.simSseClose)} 点（${c(e.simSseRet1)}）</strong>\n        </div>\n        <span class="elder-tag ${e.gateOpen ? "up-tag" : "warn-tag"}">${d}</span>\n      </div>\n      <div style="margin-top:10px;color:#3A332C;">\n        <strong>给长辈的一句话盘面总结：</strong>${sumTxt}\n      </div>\n    `;
    {
      /* 外盘与快讯自己去取（十分钟一次，内核里有闸）；到了就重画这两块，不等行情跳动 */
      window.GuanChaoKernel && window.GuanChaoKernel.loadRadar && window.GuanChaoKernel.loadRadar();
      const newsHtml = elderNewsHtml();
      const box = document.getElementById("elderNewsList");
      box.__gcSig !== newsHtml && ((box.innerHTML = newsHtml), (box.__gcSig = newsHtml));
      window.GuanChaoMarketDesk && window.GuanChaoMarketDesk.renderElder();
    }
    if (!liveTickOnly || !document.getElementById("elderPortfolioCards").children.length)
      (
        (document.getElementById("elderPortfolioCards").innerHTML = s.holdings
          .map((t) => {
            const n = e.stocks.find((e) => e.code === t.code),
              px = n ? n.px : t.cost,
              a = n ? n.ret1 : 0,
              mt = LG ? LG.computeHoldingMetrics(t, px, s.feeConfig) : null,
              o = mt ? mt.marketValueYuan : px * t.shares,
              costShow = mt && null !== mt.mwaCostYuan ? mt.mwaCostYuan : t.cost,
              beShow = mt && null !== mt.breakEvenYuan ? mt.breakEvenYuan : +(t.cost * 1.002).toFixed(2),
              row = n || { code: t.code, name: t.name, px: px, ret1: a },
              i = kStop(row, t),
              below = null != i && px < i,
              pb = null == i || below ? null : elderPlaybook(row, t),
              guard = elderGuardPrice(pb, i),
              d = a >= 0,
              m =
                null == i
                  ? `这只票的日线还没取到，保护价暂时算不出来（未核验）。先不要据此买卖，稍后刷新再看。`
                  : below
                  ? `现价已经低于安心保护价 ${l(i)} 元。按计划只看收盘：收盘仍在这条线下方，就减仓保护本金，不要硬扛。`
                  : elderScript(row, t, i, beShow, pb);
            return `<div class="elder-card" data-elder-code="${t.code}">\n        <div class="elder-card-head">\n          <div>\n            <strong style="font-size:1.22em;">${t.name}（代码 ${t.code}）</strong>\n            <span class="elder-tag up-tag" style="margin-left:10px;">记住持股：${t.shares.toLocaleString()} 股</span>\n          </div>\n          <strong class="num" style="font-size:1.32em;color:${d ? "#B91C1C" : "#15803D"};">${l(px)} 元（${c(a)}）</strong>\n        </div>\n        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:10px;margin-bottom:10px;">\n          <div>当前持仓总市值：<strong class="num">¥${r(o, 2)} 元</strong></div>\n          <div>券商含佣成本：<strong class="num">${l(costShow)} 元</strong>（保本 ${l(beShow)} 元）</div>\n          <div>安心防守保护价：<strong class="num" style="color:#B91C1C;">${l(guard)} 元</strong>${null != i && guard > i ? `（最后底线 ${l(i)} 元）` : ""}</div>\n        </div>\n        <div style="background:#F5F2EA;padding:10px 14px;border-radius:8px;"><strong>大白话持仓建议：</strong>${m}</div>\n        <div class="gc-wx"><button type="button" class="gc-wx-btn" data-elder-note="${t.code}">复制发微信长辈叮嘱</button></div>\n      </div>`;
          })
          .join("")));
    document.getElementById("elderBluechipGrid").innerHTML = ["600941", "601857", "300760", "000333", "600036", "601668"]
      .map((t) => {
        const n = e.stocks.find((e) => e.code === t);
        if (!n) return "";
        const s = n.ret1 >= 0;
        return `<div class="elder-card" style="padding:14px 18px;">\n        <div style="display:flex;justify-content:space-between;align-items:baseline;">\n          <strong>${n.name}（${n.code}）</strong>\n          <strong class="num" style="color:${s ? "#B91C1C" : "#15803D"};">${l(n.px)} 元（${c(n.ret1)}）</strong>\n        </div>\n        <div style="font-size:0.86em;color:#575047;margin-top:4px;">行业：${n.sw_industry} · 股息率约 ${l(n.div_yield, 2)}% · 市盈率 ${n.pe > 0 ? l(n.pe, 1) + "倍" : "亏损"}</div>\n      </div>`;
      })
      .join("");
    if (!liveTickOnly || !document.getElementById("elderSafetyCards").children.length) {
      const m = Object.values((window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER) || {})
        .map(
          (e) =>
            `\n      <div class="elder-card">\n        <div class="elder-card-head">\n          <strong>${e.name}（代码 ${e.code}）</strong>\n          <span class="elder-tag ${"danger" === e.regLevel ? "up-tag" : "warn-tag"}">${e.regBadge}</span>\n        </div>\n        <div>${e.elderPlain}</div>\n      </div>\n    `,
        )
        .join("");
      document.getElementById("elderSafetyCards").innerHTML =
        '\n      <div class="elder-card">\n        <div class="elder-card-head">\n          <strong>在银河电脑版或同花顺敲代码时，这两组最容易看串行：</strong>\n          <span class="elder-tag warn-tag">敲完代码一定核对四个字名字</span>\n        </div>\n        <div>1. <strong>603607 是【京华激光】</strong>，而 <strong>603613 才是【国联股份】</strong>（只差最后两位，完全不是一个行业）。</div>\n        <div style="margin-top:6px;">2. <strong>600026 是【中远海能】</strong>（大油轮央企），而 <strong>000520 才是【凤凰航运】</strong>。</div>\n        <div style="margin-top:6px;">3. <strong>920593 是【鼎智科技】</strong>北交所新代码（旧代码 873593 已经停用切换，且公司正在被立案调查，别买）。</div>\n      </div>\n    ' +
        m;
    }
  }
  function I(e) {
    if (!("speechSynthesis" in window)) return void i("当前浏览器暂不支持语音朗读，请直接阅读大字卡片。");
    window.speechSynthesis.cancel();
    const resetBtn = () => {
        s.elderSpeaking = !1;
        const b = document.getElementById("btnElderSpeakAll");
        b && (b.textContent = "🔊 朗读今日大事");
      },
      t = new SpeechSynthesisUtterance(e);
    ((t.lang = "zh-CN"), (t.rate = 0.88), (t.onend = resetBtn), (t.onerror = resetBtn), (s.elderSpeaking = !0));
    const n = document.getElementById("btnElderSpeakAll");
    (n && (n.textContent = "⏹ 停止语音朗读"), window.speechSynthesis.speak(t));
  }
  function L(e, t, n, s, a, o, i) {
    (e.save(), (e.font = '600 12px "JetBrains Mono", Consolas, monospace'));
    const l = e.measureText(t).width,
      r = Math.max(a || 0, l + 10);
    let c = n - r / 2;
    "left" === o ? (c = n) : "right" === o && (c = n - r);
    const d = s - 8;
    ((e.fillStyle = i || "#3A3D45"),
      e.beginPath(),
      e.roundRect ? e.roundRect(c, d, r, 16, 3) : e.rect(c, d, r, 16),
      e.fill(),
      (e.fillStyle = "#FCFBF7"),
      (e.textAlign = "center"),
      (e.textBaseline = "middle"),
      e.fillText(t, c + r / 2, d + 8 + 0.5),
      e.restore());
  }
  function chartTactical(e) {
    if (!GCC) return null;
    if (e.isIndex) {
      const t = GCC.buildIndexLines(e.structure, e.px);
      return t.length ? { lines: t, plan: null } : null;
    }
    return GCC.getTactical({ code: e.code, px: e.px });
  }
  function hudRow2Html(e) {
    return '<div class="hud-row hud-row2">' + e.map((e) => `<span class="hud-cell">${e.label} <strong class="${e.tone || ""}">${e.text}</strong></span>`).join("") + "</div>";
  }
  function hideChartTip(e) {
    e && e.classList.remove("show");
  }
  function placeChartTip(e, t) {
    if (!e) return;
    const n = s.tipMode;
    if (!GCC.shouldShowTip({ mode: n, hovering: !0, altKey: s.altDown })) return hideChartTip(e);
    const a = "mini" === n;
    ((e.className = "chart-tip num " + (a ? "mini" : "full")), (e.innerHTML = a ? t.miniHtml : t.fullHtml), e.classList.add("show"));
    const o = { width: e.offsetWidth || (a ? GCC.MINI_TIP.maxWidth : 190), height: e.offsetHeight || (a ? 62 : 128) },
      i = GCC.pickTipCorner({ plot: t.plot, card: o, hoverX: t.hoverX, occupied: t.occupied });
    ((e.style.left = i.left + "px"), (e.style.top = i.top + "px"));
  }
  function drawChartNotice(e, t, n, a, o, i, r) {
    ((s.chartGeom = null), hideChartTip(document.getElementById("mainTip")));
    document.getElementById("ohlcStrip").innerHTML =
      `<div class="hud-row"><strong>${o.shortName}[${o.isIndex ? SYMS.toVendorCode(o.code) : o.code}]</strong><span class="muted">${i}</span></div><div class="hud-row hud-row2"><span class="muted">${r}</span></div>`;
    (e.save(),
      (e.strokeStyle = a.cRule),
      e.strokeRect(58.5, 14.5, Math.max(40, t - 72), Math.max(40, n - 36)),
      (e.fillStyle = a.cInk2),
      (e.font = '600 13px "PingFang SC", "Microsoft YaHei", sans-serif'),
      (e.textAlign = "center"),
      (e.textBaseline = "middle"),
      e.fillText(i, t / 2, n / 2 - 12),
      (e.fillStyle = a.cMuted),
      (e.font = '12px "PingFang SC", "Microsoft YaHei", sans-serif'));
    const l = Math.max(12, Math.floor((t - 120) / 11.5));
    for (let s = 0, a = 0; s < r.length && a < 3; s += l, a++) e.fillText(r.slice(s, s + l), t / 2, n / 2 + 10 + 16 * a);
    e.restore();
  }
  function klineTouchMarkers(e, t, n, a, o, i) {
    if (!t || !e.length) return [];
    let l = -1,
      r = -1;
    for (let n = Math.max(0, e.length - 18); n < e.length; n++) {
      const s = e[n];
      (s.l <= 1.003 * t.buyHigh && s.c >= t.hardStop && (l < 0 || s.l <= e[l].l) && (l = n), s.h >= 0.998 * t.t1TrimLow && (r < 0 || s.h >= e[r].h) && (r = n));
    }
    const c = [];
    return (
      l >= 0 && "VETO_TRAP" !== t.state && c.push({ glyph: "▲", color: "#1F6B52", x: n(l), y: Math.min(o + i - 6, a(e[l].l) + 9) }),
      r >= 0 && r !== l && c.push({ glyph: "▼", color: "#B57214", x: n(r), y: Math.max(o + 6, a(e[r].h) - 8) }),
      c
    );
  }
  function B(e) {
    if (s.elderMode) return;
    const t = document.getElementById("mainCanvas");
    if (!t) return;
    const n = (function (e) {
      const t = s.activeCode;
      if (isIdxKey(t)) {
        const n = IDX_INFO[t],
          a = s.liveQuotes[t],
          o = s.data.indices_1207[n.seed],
          i = t === SSE ? e.simSseClose : a ? a.price : o.close_1207,
          r = t === SSE ? e.simSseRet1 : a ? a.pct : o.ret1_pct,
          c = idxBarsOf(t).map((e) => Object.assign({}, e)),
          idxSt = GCC.computeIndexStructure(idxBarsOf(t));
        if (c.length && (a || 0 !== s.shockPct)) {
          const e = c[c.length - 1];
          ((e.c = i), (e.h = Math.max(e.h, i)), (e.l = Math.min(e.l, i)), g(c, !0));
        }
        let cUse = c;
        const cKey = `${t}_${s.kPeriod}_${s.kAdj}`;
        if (s.periodBarsCache[cKey] && s.periodBarsCache[cKey].length) {
          cUse = s.periodBarsCache[cKey].map((e) => Object.assign({}, e));
          g(cUse, !0);
        } else if (("week" === s.kPeriod || "month" === s.kPeriod) && window.MacroAuctionEngine) {
          cUse = window.MacroAuctionEngine.aggregateBars(c, s.kPeriod);
          g(cUse, !0);
        }
        const endIdxI = Math.max(10, cUse.length - Math.max(0, Math.min(cUse.length - 10, s.viewRightOffset || 0))),
          d = Math.max(0, endIdxI - Math.min(s.timeframe, endIdxI));
        return {
          isIndex: !0,
          code: t,
          shortName: n.name,
          title: `${n.name} (${SYMS.toVendorCode(t)})`,
          px: i,
          pct: r,
          prevClose: a ? a.prevClose : +(i / (1 + r / 100)).toFixed(2),
          meta: idxSt.ok ? `近20日高 ${l(idxSt.high20.price)} · 低 ${l(idxSt.low20.price)} · MA20 ${l(idxSt.ma20)}` : "核心宽基指数 · K线未就绪",
          structure: idxSt,
          slowLbl: "MA60",
          fullBars: cUse,
          startOffset: d,
          bars: cUse.slice(d, endIdxI),
          trades: [],
        };
      }
      const n = e.stocks.find((e) => e.code === t) || e.stocks[0],
        a = (s.data.stock_bars[n.code] || []).map((e) => Object.assign({}, e));
      if (a.length && (n.live || 0 !== s.shockPct)) {
        const e = a[a.length - 1];
        ((e.c = n.px), (e.h = Math.max(e.h, n.px)), (e.l = Math.min(e.l, n.px)), n.live && n.live.vol > 0 && (e.v = n.live.vol), g(a, !1));
      }
      let aUse = a;
      const sKey = `${n.code}_${s.kPeriod}_${s.kAdj}`;
      if (s.periodBarsCache[sKey] && s.periodBarsCache[sKey].length) {
        aUse = s.periodBarsCache[sKey].map((e) => Object.assign({}, e));
        g(aUse, !1);
      } else if (("week" === s.kPeriod || "month" === s.kPeriod) && window.MacroAuctionEngine) {
        aUse = window.MacroAuctionEngine.aggregateBars(a, s.kPeriod);
        g(aUse, !1);
      }
      const endIdxS = Math.max(10, aUse.length - Math.max(0, Math.min(aUse.length - 10, s.viewRightOffset || 0))),
        o = Math.max(0, endIdxS - Math.min(s.timeframe, endIdxS));
      return {
        isIndex: !1,
        stock: n,
        code: n.code,
        shortName: n.name,
        title: `${n.name} (${n.code} · ${n.sw_industry})`,
        px: n.px,
        pct: n.ret1,
        prevClose: n.live ? n.live.prevClose : +(n.close_1207 / (1 + n.ret1_1207_pct / 100)).toFixed(2),
        meta: `${n.simLabel} · RSI14 ${null !== n.rsi14 ? l(n.rsi14, 1) : "--"} · Q${n.qScore}分 · Bias20 ${c(n.simBias, 1)}`,
        slowLbl: "MA50",
        fullBars: aUse,
        startOffset: o,
        bars: aUse.slice(o, endIdxS),
        trades: s.data.backtest_34.trades_rule_a.filter((e) => e.code === n.code),
      };
    })(e);
    document.getElementById("chName").textContent = n.title;
    const chPxEl = document.getElementById("chPx");
    if (chPxEl) {
      const prevCh = s.prevPrices[n.code];
      ((chPxEl.textContent = n.isIndex ? r(n.px) : l(n.px)),
        prevCh && n.px !== prevCh && (chPxEl.classList.remove("px-flash-up", "px-flash-down"), void chPxEl.offsetWidth, chPxEl.classList.add(n.px > prevCh ? "px-flash-up" : "px-flash-down")));
    }
    const a = document.getElementById("chPct");
    ((a.textContent = c(n.pct)),
      (a.className = "ch-pct num " + m(n.pct)),
      (document.getElementById("chMeta").textContent = s.klineRejected[n.code]
        ? n.meta + " · 最新K线未通过身份/合理性校验已拒收，当前为本地快照"
        : s.periodNotice && s.periodNotice.code === n.code && Date.now() - s.periodNotice.at < 15e3
          ? s.periodNotice.text
          : (s.data.stock_bars[n.code] || {}).degraded
            ? n.meta + " · 日线为未复权备用源（前复权没取到），买卖点按已核验的日线算"
            : n.meta));
    const o = t.parentElement.getBoundingClientRect(),
      i = window.devicePixelRatio || 1,
      u = Math.max(310, o.width),
      p = Math.max(250, o.height);
    ((t.width = Math.round(u * i)), (t.height = Math.round(p * i)));
    const h = t.getContext("2d");
    h.scale(i, i);
    const v = getComputedStyle(document.documentElement),
      f = {
        cInk: v.getPropertyValue("--ink").trim(),
        cInk2: v.getPropertyValue("--ink-2").trim(),
        cMuted: v.getPropertyValue("--ink-3").trim(),
        cRule: v.getPropertyValue("--rule").trim(),
        cRuleS: v.getPropertyValue("--rule-strong").trim(),
        cUp: v.getPropertyValue("--up").trim(),
        cDown: v.getPropertyValue("--down").trim(),
        cCin: v.getPropertyValue("--cinnabar").trim(),
        cCel: v.getPropertyValue("--celadon").trim(),
        cCelBg: v.getPropertyValue("--celadon-bg").trim(),
        cOch: v.getPropertyValue("--ochre").trim(),
        cInd: v.getPropertyValue("--indigo").trim() || "#285E9E",
        cPanel: v.getPropertyValue("--panel").trim(),
      };
    (h.clearRect(0, 0, u, p),
      "minute" === s.chartMode
        ? (function (e, t, n, a, o) {
            const i = s.minuteCache[a.code];
            if (!(i && i.points && i.points.length))
              return void drawChartNotice(e, t, n, o, a, "暂无真实分时数据", "非交易时段、数据源未连接，或该证券尚未返回逐分行情。这里不绘制任何拟合曲线，日K线不受影响。");
            const r = i.points,
              u = i.prevClose > 0 ? i.prevClose : a.prevClose || r[0].px,
              hasVol = !i.noVolume;
            let p = 0.0065,
              g = 10,
              h = -1 / 0,
              v = 1 / 0;
            r.forEach((e) => {
              (e.vol > g && (g = e.vol), e.px > h && (h = e.px), e.px < v && (v = e.px));
            });
            const tac = s.showAnchor ? chartTactical(a) : null,
              mr = GCC.computeMinuteRange({ points: r, prevClose: u, lines: tac ? tac.lines : [] }),
              railW = tac ? GCC.RAIL_WIDTH : 0;
            p = mr.halfRangePct / 100;
            const f = u * (1 - p),
              y = u * (1 + p),
              x = 66,
              $ = 58 + railW,
              w = 12,
              S = 22,
              b = t - x - $,
              k = n - w - S,
              showVolPane = s.showVol && hasVol,
              E = showVolPane ? 0.72 * k : k,
              M = w + E + 14,
              I = showVolPane ? Math.max(36, n - S - M) : 0,
              B = Math.max(241, r.length),
              C = (e) => x + (e / (B - 1)) * b,
              _ = (e) => w + (1 - (e - f) / (y - f)) * E;
            s.chartGeom = { mode: "minute", padL: x, padR: $, padT: w, padB: S, plotW: b, priceH: E, volTop: M, volH: I, totalSlots: B, count: r.length, railW: railW };
            s.railHover = !!(railW && s.hoverPos && s.hoverPos.x > x + b && s.hoverPos.x <= x + b + railW && s.hoverPos.y >= w && s.hoverPos.y <= w + E);
            let A = r.length - 1,
              T = !1;
            if (s.hoverPos && s.hoverPos.x >= x && s.hoverPos.x <= t - $) {
              const e = Math.round(((s.hoverPos.x - x) / b) * (B - 1));
              ((A = Math.max(0, Math.min(r.length - 1, e))), (T = !0));
            }
            const F = r[A],
              R = +(F.px - u).toFixed(2),
              P = u > 0 ? +(100 * (F.px / u - 1)).toFixed(2) : 0,
              N = u > 0 ? +(((h - v) / u) * 100).toFixed(2) : 0;
            const srcLbl = i.live ? "腾讯逐分直连" : i.label || "历史分时回放",
              vwapDev = hasVol && F.vwap > 0 ? 100 * (F.px / F.vwap - 1) : null,
              planM = tac && tac.plan,
              trimPx = planM ? ("ROLLOVER_DEFENSE" === planM.state ? planM.reboundTrimLow : planM.t1TrimLow) : null,
              stopPx = planM ? planM.hardStop : null;
            ((document.getElementById("ohlcStrip").innerHTML =
              `<div class="hud-row"><strong>${a.shortName}[${a.isIndex ? SYMS.toVendorCode(a.code) : a.code}]</strong><span>${i.date} <strong>${F.t}</strong></span><span>价格 <strong class="${m(R)}">${l(F.px)}</strong></span><span>均价 <strong class="ma-b10">${hasVol ? l(F.vwap) : "--"}</strong></span><span>涨跌 <strong class="${m(R)}">${R >= 0 ? "+" : ""}${l(R)}</strong></span><span>涨幅 <strong class="${m(P)}">${c(P)}</strong></span><span>现手 <strong>${hasVol ? F.vol + "手" : "--"}</strong></span><span>振幅 <strong>${l(N)}%</strong></span><span class="muted hud-src">${srcLbl}</span></div>` +
              hudRow2Html(
                GCC.buildHudRow2({
                  mode: "minute",
                  vwapDevPct: vwapDev,
                  trimPrice: trimPx,
                  trimDistPct: trimPx > 0 ? 100 * (trimPx / F.px - 1) : null,
                  stopPrice: stopPx,
                  stopDistPct: stopPx > 0 ? 100 * (stopPx / F.px - 1) : null,
                }),
              )),
              e.save(),
              (e.strokeStyle = o.cRuleS),
              e.strokeRect(x, w, b, E),
              (e.font = '12px "JetBrains Mono", Consolas, monospace'),
              (e.textBaseline = "middle"));
            for (let t = 0; t <= 6; t++) {
              const n = f + (1 - t / 6) * (y - f),
                s = 100 * (n / u - 1),
                a = w + (t / 6) * E;
              t > 0 &&
                t < 6 &&
                (e.save(), (e.strokeStyle = 3 === t ? o.cMuted : o.cRule), 3 === t && e.setLineDash([4, 3]), e.beginPath(), e.moveTo(x, a), e.lineTo(x + b, a), e.stroke(), e.restore());
              const i = t < 3 ? o.cUp : t > 3 ? o.cDown : o.cInk2;
              ((e.fillStyle = i),
                (e.textAlign = "right"),
                e.fillText(n >= 1e3 ? n.toFixed(1) : n.toFixed(2), x - 5, a),
                (e.textAlign = "left"),
                e.fillText(`${s > 0.001 ? "+" : ""}${s.toFixed(2)}%`, x + b + railW + 5, a));
            }
            if (
              ([
                ["09:30", 0, "left"],
                ["10:30", 60, "center"],
                ["11:30/13:00", 120, "center"],
                ["14:00", 180, "center"],
                ["15:00", 240, "right"],
              ].forEach(([t, n, a]) => {
                const i = C(Math.min(B - 1, n));
                (n > 0 &&
                  n < 240 &&
                  (e.save(),
                  (e.strokeStyle = 120 === n ? o.cRuleS : o.cRule),
                  e.beginPath(),
                  e.moveTo(i, w),
                  e.lineTo(i, w + E),
                  showVolPane && (e.moveTo(i, M), e.lineTo(i, M + I)),
                  e.stroke(),
                  e.restore()),
                  (e.fillStyle = o.cMuted),
                  (e.textAlign = a),
                  e.fillText(t, i, w + E + 8));
              }),
              e.restore(),
              r.length > 1)
            ) {
              e.save();
              const t = e.createLinearGradient(0, w, 0, w + E);
              (t.addColorStop(0, "rgba(40, 94, 158, 0.17)"),
                t.addColorStop(1, "rgba(40, 94, 158, 0.01)"),
                (e.fillStyle = t),
                e.beginPath(),
                e.moveTo(C(0), w + E),
                r.forEach((t, n) => e.lineTo(C(n), _(t.px))),
                e.lineTo(C(r.length - 1), w + E),
                e.closePath(),
                e.fill(),
                e.restore());
            }
            if (
              (e.save(),
              (e.strokeStyle = o.cInd),
              (e.lineWidth = 1.55),
              e.beginPath(),
              r.forEach((t, n) => {
                const s = C(n),
                  a = _(t.px);
                0 === n ? e.moveTo(s, a) : e.lineTo(s, a);
              }),
              e.stroke(),
              hasVol &&
                ((e.strokeStyle = "#D48817"),
                (e.lineWidth = 1.25),
                e.beginPath(),
                r.forEach((t, n) => {
                  const s = C(n),
                    a = _(t.vwap);
                  0 === n ? e.moveTo(s, a) : e.lineTo(s, a);
                }),
                e.stroke()),
              e.restore(),
              showVolPane && I > 0)
            ) {
              (e.save(),
                (e.strokeStyle = o.cRuleS),
                e.strokeRect(x, M, b, I),
                (e.fillStyle = o.cMuted),
                (e.font = '12px "JetBrains Mono", Consolas, monospace'),
                (e.textAlign = "right"),
                (e.textBaseline = "middle"),
                e.fillText(d(g), x - 5, M + 6),
                e.fillText("0", x - 5, M + I - 4));
              const t = Math.max(1.4, (b / B) * 0.72);
              (r.forEach((n, s) => {
                const a = Math.max(1.5, (n.vol / g) * (I - 4)),
                  i = C(s);
                ((e.fillStyle = n.dir > 0 ? o.cUp : n.dir < 0 ? o.cDown : o.cMuted), (e.globalAlpha = 0.82), e.fillRect(i - t / 2, M + I - a, t, a));
              }),
                e.restore());
            }
            tac &&
              GCC.runLayers(
                {
                  ctx: e,
                  mode: "minute",
                  code: a.code,
                  px: mr.lastPrice,
                  plot: { left: x, top: w, width: b, height: E },
                  rail: { left: x + b, top: w, bottom: w + E, width: railW },
                  yOf: _,
                  lo: f,
                  hi: y,
                  inView: mr.inView,
                  offView: mr.offView,
                  expanded: s.railHover,
                  theme: { panel: o.cPanel, ink2: o.cInk2, muted: o.cMuted },
                },
                ["tactical", "rail"],
              );
            const D = document.getElementById("mainTip");
            const occMin = (e) => {
              const t = Math.round(((e - x) / b) * (B - 1));
              if (t < 0 || t >= r.length) return null;
              const n = _(r[t].px),
                s = hasVol ? _(r[t].vwap) : n;
              return { top: Math.min(n, s) - 6, bottom: Math.max(n, s) + 6 };
            };
            const fmtVolMin = d,
              maxVolMin = g;
            if (T && s.hoverPos) {
              const n = C(A),
                a = s.hoverPos.y,
                r = a >= w && a <= w + E,
                d = r ? a : _(F.px),
                p = r ? y - ((d - w) / E) * (y - f) : F.px,
                g = 100 * (p / u - 1);
              (e.save(),
                (e.strokeStyle = "#555860"),
                (e.lineWidth = 0.95),
                e.setLineDash([3, 3]),
                e.beginPath(),
                e.moveTo(n, w),
                e.lineTo(n, showVolPane ? M + I : w + E),
                e.moveTo(x, d),
                e.lineTo(x + b, d),
                e.stroke(),
                e.setLineDash([]),
                (e.fillStyle = o.cInd),
                e.beginPath(),
                e.arc(n, _(F.px), 3.4, 0, 2 * Math.PI),
                e.fill(),
                e.restore(),
                L(e, p >= 1e3 ? p.toFixed(1) : p.toFixed(2), x - 2, d, 54, "right"),
                L(e, `${g > 0 ? "+" : ""}${g.toFixed(2)}%`, x + b + railW + 2, d, 54, "left"),
                L(e, F.t, Math.max(x + 24, Math.min(x + b - 24, n)), w + E + 8, 46, "center"));
              if (showVolPane && I > 0) {
                const inVol = a >= M && a <= M + I,
                  volVal = inVol ? Math.max(0, Math.round((1 - (a - M) / I) * maxVolMin)) : F.vol,
                  volY = inVol ? a : Math.max(M + 8, M + I - Math.max(2, (F.vol / Math.max(1, maxVolMin)) * (I - 4)));
                L(e, typeof fmtVolMin === "function" ? fmtVolMin(volVal) : String(volVal), x - 2, volY, 54, "right");
              }
              const h = hasVol && F.vwap > 0 ? 100 * (F.px / F.vwap - 1) : null;
              placeChartTip(D, {
                hoverX: n,
                plot: { left: x, top: w, width: b, height: E },
                occupied: occMin,
                miniHtml: `<div class="tip-head"><span>${F.t}</span><span class="${m(P)}">${c(P)}</span></div><div class="tip-row"><span class="muted">价</span><strong class="${m(R)}">${l(F.px)}</strong></div><div class="tip-row"><span class="muted">均</span><strong>${hasVol ? l(F.vwap) : "--"}</strong></div>`,
                fullHtml: `<div class="tip-head"><span>${i.date} ${F.t}</span><span class="${m(P)}">${c(P)}</span></div><div class="tip-row"><span class="muted">成交价</span><strong class="${m(R)}">${l(F.px)}</strong></div><div class="tip-row"><span class="muted">均价(VWAP)</span><strong style="color:#D48817;">${hasVol ? l(F.vwap) : "--"}</strong></div><div class="tip-row"><span class="muted">价均偏离</span><strong class="${null === h ? "" : m(h)}">${null === h ? "--" : c(h, 2)}</strong></div>`,
              });
            } else hideChartTip(D);
          })(h, u, p, n, f)
        : (function (e, t, n, a, o) {
            const i = a.bars,
              r = a.fullBars;
            if (!i || !i.length)
              return void drawChartNotice(
                e,
                t,
                n,
                o,
                a,
                "暂无K线数据",
                s.klineRejected[a.code] ? "数据源返回的K线未通过身份/合理性校验（疑似串码或脏数据），已拒收，不会画出来。" : "等待数据源返回该证券的K线；本地快照里没有它的历史行情。",
              );
            const u = (function (e) {
                const t = e.length,
                  n = new Array(t).fill(0),
                  s = new Array(t).fill(0),
                  a = new Array(t).fill(0);
                let o = e[0] ? e[0].c : 0,
                  i = o,
                  l = 0;
                for (let r = 0; r < t; r++) {
                  const t = e[r].c;
                  ((o = 0 === r ? t : (11 * o) / 13 + (2 * t) / 13),
                    (i = 0 === r ? t : (25 * i) / 27 + (2 * t) / 27),
                    (n[r] = +(o - i).toFixed(3)),
                    (l = 0 === r ? n[r] : (8 * l) / 10 + (2 * n[r]) / 10),
                    (s[r] = +l.toFixed(3)),
                    (a[r] = +(2 * (n[r] - s[r])).toFixed(3)));
                }
                const r = new Array(t).fill(50),
                  c = new Array(t).fill(50),
                  d = new Array(t).fill(50);
                let m = 50,
                  u = 50;
                for (let n = 0; n < t; n++) {
                  let t = 1 / 0,
                    s = -1 / 0;
                  for (let a = Math.max(0, n - 8); a <= n; a++) ((t = Math.min(t, e[a].l)), (s = Math.max(s, e[a].h)));
                  ((m = (2 / 3) * m + (1 / 3) * (s > t ? ((e[n].c - t) / (s - t)) * 100 : 50)),
                    (u = (2 / 3) * u + (1 / 3) * m),
                    (r[n] = +m.toFixed(2)),
                    (c[n] = +u.toFixed(2)),
                    (d[n] = +(3 * m - 2 * u).toFixed(2)));
                }
                const p = (n) => {
                  const s = new Array(t).fill(0);
                  for (let a = 0; a < t; a++) {
                    const t = Math.max(0, a - n + 1);
                    let o = 0;
                    for (let n = t; n <= a; n++) o += e[n].c;
                    const i = o / (a - t + 1);
                    s[a] = i > 0 ? +(100 * (e[a].c / i - 1)).toFixed(2) : 0;
                  }
                  return s;
                };
                return {
                  dif: n,
                  dea: s,
                  macd: a,
                  rsi6: calcWilderRsi(e, 6),
                  rsi12: calcWilderRsi(e, 12),
                  rsi14: calcWilderRsi(e, 14),
                  rsi24: calcWilderRsi(e, 24),
                  kdjK: r,
                  kdjD: c,
                  kdjJ: d,
                  bias6: p(6),
                  bias12: p(12),
                  bias20: p(20),
                };
              })(r),
              p = a.startOffset,
              g = 66,
              tac = s.showAnchor ? chartTactical(a) : null,
              railW = tac ? GCC.RAIL_WIDTH : 0,
              h = !a.isIndex && s.showChip ? 1 : 0,
              v = 14 + railW,
              f = 14,
              y = 22,
              x = Math.max(120, t - g - v),
              $ = n - f - y,
              w = s.showVol,
              S = "none" !== s.subInd;
            let b = $,
              k = 0,
              E = 0,
              M = 0,
              I = 0;
            w && S
              ? ((b = Math.round(0.55 * $)), (k = f + b + 8), (E = Math.round(0.18 * $)), (M = k + E + 8), (I = Math.max(44, n - y - M)))
              : w
                ? ((b = Math.round(0.75 * $)), (k = f + b + 10), (E = Math.max(42, n - y - k)))
                : S && ((b = Math.round(0.73 * $)), (M = f + b + 10), (I = Math.max(48, n - y - M)));
            s.chartGeom = { mode: "kline", padL: g, padR: v, padT: f, padB: y, plotW: x, mainH: b, volTop: k, volH: E, subTop: M, subH: I, count: i.length, railW: railW };
            s.railHover = !!(railW && s.hoverPos && s.hoverPos.x > g + x && s.hoverPos.x <= g + x + railW && s.hoverPos.y >= f && s.hoverPos.y <= f + b);
            let B = i.length - 1,
              C = !1;
            s.hoverPos && s.hoverPos.x >= g && s.hoverPos.x <= g + x && ((B = Math.max(0, Math.min(i.length - 1, Math.floor(((s.hoverPos.x - g) / x) * i.length)))), (C = !0));
            const _ = i[B],
              A = p + B,
              T = A > 0 ? r[A - 1] : _,
              F = +(_.c - T.c).toFixed(2),
              R = T.c > 0 ? +(100 * (_.c / T.c - 1)).toFixed(2) : 0,
              P = T.c > 0 ? +(((_.h - _.l) / T.c) * 100).toFixed(2) : 0,
              N = a.isIndex ? _.ma60 : _.ma50;
            const hudRow1 = `\n      <span>日期 <strong>${_.d}</strong></span>\n      <span>开 <strong class="${m(_.o - T.c)}">${l(_.o)}</strong></span>\n      <span>高 <strong class="${m(_.h - T.c)}">${l(_.h)}</strong></span>\n      <span>低 <strong class="${m(_.l - T.c)}">${l(_.l)}</strong></span>\n      <span>收 <strong class="${m(F)}">${l(_.c)} (${c(R)})</strong></span>\n      <span class="ma-b5">MA5:${l(_.ma5)}</span>\n      <span class="ma-b10">MA10:${l(_.ma10)}</span>\n      <span class="ma-b20">MA20:${l(_.ma20)}</span>\n      <span class="ma-b50">${a.slowLbl}:${l(N)}</span>\n      <span>RSI14:<strong>${l(u.rsi14[A], 1)}</strong></span>\n    `;
            let D = 1 / 0,
              j = -1 / 0,
              O = 1,
              G = -1 / 0,
              H = 1 / 0,
              q = 0,
              z = 0;
            (i.forEach((e, t) => {
              (e.h > G && ((G = e.h), (q = t)),
                e.l < H && ((H = e.l), (z = t)),
                e.h > j && (j = e.h),
                e.l < D && (D = e.l),
                s.showMA &&
                  [e.ma5, e.ma10, e.ma20, a.isIndex ? e.ma60 : e.ma50].forEach((e) => {
                    e && ((D = Math.min(D, e)), (j = Math.max(j, e)));
                  }),
                (e.v || 0) > O && (O = e.v));
            }),
              0);
            const V = i[q].h,
              U = i[z].l,
              W = 0.08 * (j - D || 1);
            ((D -= W), (j += W));
            const J = (e) => g + ((e + 0.5) / i.length) * x,
              Q = (e) => f + (1 - (e - D) / (j - D)) * b;
            (e.save(), (e.strokeStyle = o.cRuleS), e.strokeRect(g, f, x, b), (e.font = '12px "JetBrains Mono", Consolas, monospace'), (e.textAlign = "right"), (e.textBaseline = "middle"));
            for (let t = 0; t <= 4; t++) {
              const n = D + (t / 4) * (j - D),
                s = Q(n);
              (t > 0 && t < 4 && (e.save(), (e.strokeStyle = o.cRule), e.setLineDash([2, 3]), e.beginPath(), e.moveTo(g, s), e.lineTo(g + x, s), e.stroke(), e.restore()),
                (e.fillStyle = o.cMuted),
                e.fillText(n >= 1e3 ? n.toFixed(0) : n.toFixed(2), g - 5, s));
            }
            e.restore();
            const K = Math.max(2.4, Math.min(11, (x / i.length) * 0.64));
            if (
              (i.forEach((t, n) => {
                const s = J(n),
                  a = t.c >= t.o,
                  i = a ? o.cUp : o.cDown,
                  l = Q(t.h),
                  r = Q(t.l),
                  c = Q(t.o),
                  d = Q(t.c),
                  m = Math.min(c, d),
                  u = Math.max(1.2, Math.abs(d - c));
                ((e.strokeStyle = i),
                  (e.lineWidth = 1),
                  e.beginPath(),
                  e.moveTo(s, l),
                  e.lineTo(s, m),
                  e.moveTo(s, m + u),
                  e.lineTo(s, r),
                  e.stroke(),
                  a ? ((e.fillStyle = o.cPanel), e.fillRect(s - K / 2, m, K, u), e.strokeRect(s - K / 2, m, K, u)) : ((e.fillStyle = i), e.fillRect(s - K / 2, m, K, u)));
              }),
              s.showMA)
            ) {
              const t = (t, n, s) => {
                (e.save(), (e.strokeStyle = n), (e.lineWidth = s), e.beginPath());
                let a = !1;
                (i.forEach((n, s) => {
                  if (!n[t]) return;
                  const o = J(s),
                    i = Q(n[t]);
                  a ? e.lineTo(o, i) : (e.moveTo(o, i), (a = !0));
                }),
                  e.stroke(),
                  e.restore());
              };
              (t("ma5", o.cInd, 1.1), t("ma10", o.cOch, 1.1), t("ma20", o.cCin, 1.45), t(a.isIndex ? "ma60" : "ma50", o.cCel, 1.35));
            }
            (e.save(), (e.font = '600 12px "JetBrains Mono", Consolas, monospace'), (e.fillStyle = o.cInk));
            const Y = J(q),
              X = Q(V);
            q > 0.65 * i.length ? ((e.textAlign = "right"), e.fillText(`${l(V)} →`, Y - 3, Math.max(f + 8, X))) : ((e.textAlign = "left"), e.fillText(`← ${l(V)}`, Y + 3, Math.max(f + 8, X)));
            const Z = J(z),
              ee = Q(U);
            z > 0.65 * i.length
              ? ((e.textAlign = "right"), e.fillText(`${l(U)} →`, Z - 3, Math.min(f + b - 7, ee + 2)))
              : ((e.textAlign = "left"), e.fillText(`← ${l(U)}`, Z + 3, Math.min(f + b - 7, ee + 2)));
            (e.restore(),
              !a.isIndex &&
                a.trades.length &&
                a.trades.forEach((t) => {
                  const n = i.findIndex((e) => e.d === t.entry_date),
                    s = i.findIndex((e) => e.d === t.exit_date);
                  ((e.font = '700 12px "JetBrains Mono", Consolas, monospace'),
                    (e.textAlign = "center"),
                    n >= 0 && ((e.fillStyle = o.cCel), e.fillText("▲买", J(n), Q(i[n].l) + 12)),
                    s >= 0 && "区间期末持仓盯市" !== t.reason && ((e.fillStyle = o.cCin), e.fillText("▼卖", J(s), Q(i[s].h) - 8)));
                }));
            let te = null;
            if (h > 0) {
              te = (function (e, t, n, s, a) {
                const o = new Array(a).fill(0),
                  i = Math.max(0.01, s - n) / a,
                  l = Math.min(e.length - 1, Math.max(0, t));
                for (let t = 0; t <= l; t++) {
                  for (let e = 0; e < a; e++) o[e] *= 0.945;
                  const s = e[t],
                    l = Math.max(1, s.v || 1e4),
                    r = Math.max(0, Math.min(a - 1, Math.floor((s.l - n) / i))),
                    c = Math.max(0, Math.min(a - 1, Math.floor((s.h - n) / i))),
                    d = (s.h + s.l + 2 * s.c) / 4;
                  if (r === c) o[r] += l;
                  else {
                    let e = 0;
                    const t = [];
                    for (let a = r; a <= c; a++) {
                      const o = n + (a + 0.5) * i,
                        l = Math.abs(o - d) / Math.max(0.005, s.h - s.l),
                        r = Math.max(0.15, 1 - l);
                      (t.push(r), (e += r));
                    }
                    for (let n = r; n <= c; n++) o[n] += l * (t[n - r] / e);
                  }
                }
                const r = e[l] ? e[l].c : n;
                let c = 0,
                  d = 0,
                  m = 0,
                  u = 0.001;
                for (let e = 0; e < a; e++) {
                  const t = n + (e + 0.5) * i,
                    s = o[e];
                  ((c += s), (m += s * t), t <= r && (d += s), s > u && (u = s));
                }
                return { bins: o, maxBin: u, step: i, avgCost: c > 0 ? +(m / c).toFixed(2) : r, profitPct: c > 0 ? +((d / c) * 100).toFixed(1) : 50 };
              })(r, A, D, j, 36);
              const rightEdge = g + x - 1,
                n = Math.min(82, Math.max(46, Math.round(0.14 * x))),
                barH = Math.max(1.8, b / 42);
              (e.save(),
                te.bins.forEach((s, a) => {
                  const i = D + (a + 0.5) * te.step,
                    l = Q(i);
                  if (l < f + 1 || l > f + b - 1) return;
                  const r = Math.max(1.5, (s / te.maxBin) * n),
                    c = i <= _.c;
                  ((e.fillStyle = c ? o.cUp : o.cInd), (e.globalAlpha = c ? 0.2 : 0.15), e.fillRect(rightEdge - r, l - barH / 2, r, barH));
                }));
              const s = Q(te.avgCost);
              (s >= f + 2 &&
                s <= f + b - 2 &&
                ((e.globalAlpha = 0.72),
                (e.strokeStyle = "#D48817"),
                (e.lineWidth = 1.15),
                e.setLineDash([3, 2]),
                e.beginPath(),
                e.moveTo(rightEdge - n, s),
                e.lineTo(rightEdge, s),
                e.stroke(),
                e.setLineDash([])),
                e.restore());
            }
            w &&
              E > 0 &&
              (e.save(),
              (e.strokeStyle = o.cRuleS),
              e.strokeRect(g, k, x, E),
              (e.fillStyle = o.cMuted),
              (e.font = '12px "JetBrains Mono", Consolas, monospace'),
              (e.textAlign = "right"),
              (e.textBaseline = "middle"),
              e.fillText(d(O), g - 5, k + 7),
              i.forEach((t, n) => {
                const s = t.v > 0 ? Math.max(2, (t.v / O) * (E - 12)) : 2,
                  a = J(n),
                  i = k + E - s;
                t.c >= t.o
                  ? ((e.strokeStyle = o.cUp), (e.lineWidth = 1), e.strokeRect(a - K / 2, i, K, s))
                  : ((e.fillStyle = o.cDown), (e.globalAlpha = 0.72), e.fillRect(a - K / 2, i, K, s), (e.globalAlpha = 1));
              }),
              ["vma5", "vma10"].forEach((field, fi) => {
                (e.save(), e.beginPath(), (e.strokeStyle = 0 === fi ? o.cOch : o.cInd), (e.lineWidth = 1.15));
                let st = !1;
                (i.forEach((bar, idx) => {
                  const val = bar[field];
                  if (!val || val <= 0) return;
                  const vx = J(idx),
                    vy = k + E - Math.min(E - 4, Math.max(1.5, (val / O) * (E - 12)));
                  st ? e.lineTo(vx, vy) : (e.moveTo(vx, vy), (st = !0));
                }),
                  st && e.stroke(),
                  e.restore());
              }),
              (e.textAlign = "left"),
              (e.fillStyle = o.cInk2),
              e.fillText(`VOL:${d(_.v)}  MA5:${d(_.vma5)}  MA10:${d(_.vma10)}`, g + 5, k + 8),
              e.restore());
            let ne = "";
            if (S && I > 0) {
              (e.save(), (e.strokeStyle = o.cRuleS), e.strokeRect(g, M, x, I), (e.font = '12px "JetBrains Mono", Consolas, monospace'));
              const t = (t, n, s, a, o) => {
                (e.beginPath(), (e.strokeStyle = a), (e.lineWidth = o || 1.1));
                let l = !1;
                for (let a = 0; a < i.length; a++) {
                  const o = t[p + a];
                  if (null == o || !Number.isFinite(o)) continue;
                  const i = J(a),
                    r = M + 13 + (1 - (o - n) / Math.max(0.001, s - n)) * (I - 17);
                  l ? e.lineTo(i, r) : (e.moveTo(i, r), (l = !0));
                }
                l && e.stroke();
              };
              if ("rsi" === s.subInd) {
                const n = M + 13 + 0.35 * (I - 17),
                  s = M + 13 + (1 - 0.42) * (I - 17);
                ((e.fillStyle = o.cCelBg),
                  e.fillRect(g + 1, n, x - 2, Math.max(2, s - n)),
                  [70, 50, 30].forEach((t) => {
                    const n = M + 13 + (1 - t / 100) * (I - 17);
                    (e.save(),
                      (e.strokeStyle = 70 === t ? o.cCin : 30 === t ? o.cCel : o.cRuleS),
                      e.setLineDash([3, 2]),
                      e.beginPath(),
                      e.moveTo(g, n),
                      e.lineTo(g + x, n),
                      e.stroke(),
                      e.restore(),
                      (e.fillStyle = o.cMuted),
                      (e.textAlign = "right"),
                      e.fillText(String(t), g - 5, n + 3));
                  }),
                  t(u.rsi6, 0, 100, o.cInd, 1.05),
                  t(u.rsi12, 0, 100, o.cOch, 1.1),
                  t(u.rsi14, 0, 100, o.cCin, 1.55),
                  t(u.rsi24, 0, 100, o.cCel, 1.15));
                const a = u.rsi14[A],
                  i = null === a ? "" : a >= 75 ? " [超买过热]" : a <= 30 ? " [超卖]" : a >= 42 && a <= 65 ? " [波段黄金区]" : "";
                ne = `Wilder RSI(6,12,14,24)  RSI6:${l(u.rsi6[A], 1)}  RSI12:${l(u.rsi12[A], 1)}  RSI14:${l(a, 1)}${i}  RSI24:${l(u.rsi24[A], 1)}`;
              } else if ("macd" === s.subInd) {
                let n = 0.05;
                for (let e = 0; e < i.length; e++) {
                  const t = p + e;
                  n = Math.max(n, Math.abs(u.dif[t]), Math.abs(u.dea[t]), Math.abs(u.macd[t]));
                }
                n *= 1.15;
                const s = M + 13 + 0.5 * (I - 17);
                ((e.strokeStyle = o.cRule), e.beginPath(), e.moveTo(g, s), e.lineTo(g + x, s), e.stroke());
                for (let t = 0; t < i.length; t++) {
                  const a = u.macd[p + t],
                    i = J(t),
                    l = (Math.abs(a) / n) * ((I - 17) / 2);
                  ((e.fillStyle = a >= 0 ? o.cUp : o.cDown), e.fillRect(i - 1.1, a >= 0 ? s - l : s, 2.2, Math.max(1, l)));
                }
                (t(u.dif, -n, n, o.cInk, 1.1), t(u.dea, -n, n, o.cOch, 1.1), (ne = `MACD(12,26,9)  DIF:${l(u.dif[A], 2)}  DEA:${l(u.dea[A], 2)}  MACD:${l(u.macd[A], 2)}`));
              } else if ("kdj" === s.subInd)
                ([80, 50, 20].forEach((t) => {
                  const n = M + 13 + (1 - (t + 10) / 120) * (I - 17);
                  (e.save(),
                    (e.strokeStyle = o.cRule),
                    e.setLineDash([2, 2]),
                    e.beginPath(),
                    e.moveTo(g, n),
                    e.lineTo(g + x, n),
                    e.stroke(),
                    e.restore(),
                    (e.fillStyle = o.cMuted),
                    (e.textAlign = "right"),
                    e.fillText(String(t), g - 5, n + 3));
                }),
                  t(u.kdjK, -10, 110, o.cInk, 1.1),
                  t(u.kdjD, -10, 110, o.cOch, 1.1),
                  t(u.kdjJ, -10, 110, o.cCin, 1.15),
                  (ne = `KDJ(9,3,3)  K:${l(u.kdjK[A], 1)}  D:${l(u.kdjD[A], 1)}  J:${l(u.kdjJ[A], 1)}`));
              else if ("bias" === s.subInd) {
                let n = -10,
                  s = 12;
                for (let e = 0; e < i.length; e++) {
                  const t = p + e;
                  ((n = Math.min(n, u.bias6[t], u.bias20[t])), (s = Math.max(s, u.bias6[t], u.bias20[t])));
                }
                ((n -= 1.5),
                  (s += 1.5),
                  [0, 8].forEach((t) => {
                    if (t < n || t > s) return;
                    const a = M + 13 + (1 - (t - n) / (s - n)) * (I - 17);
                    (e.save(),
                      (e.strokeStyle = 8 === t ? o.cCin : o.cRuleS),
                      e.setLineDash([3, 2]),
                      e.beginPath(),
                      e.moveTo(g, a),
                      e.lineTo(g + x, a),
                      e.stroke(),
                      e.restore(),
                      (e.fillStyle = 8 === t ? o.cCin : o.cMuted),
                      (e.textAlign = "right"),
                      e.fillText(t + "%", g - 5, a + 3));
                  }),
                  t(u.bias6, n, s, o.cInd, 1.1),
                  t(u.bias12, n, s, o.cOch, 1.1),
                  t(u.bias20, n, s, o.cCin, 1.25),
                  (ne = `BIAS(6,12,20)  B6:${c(u.bias6[A], 1)}  B12:${c(u.bias12[A], 1)}  B20:${c(u.bias20[A], 1)}`));
              } else if ("wr" === s.subInd && window.MacroAuctionEngine) {
                const wArr = window.MacroAuctionEngine.calcWR(r, 14);
                [-20, -50, -80].forEach((lv) => {
                  const y = M + 13 + (1 - (lv + 100) / 100) * (I - 17);
                  (e.save(),
                    (e.strokeStyle = o.cRule),
                    e.setLineDash([2, 2]),
                    e.beginPath(),
                    e.moveTo(g, y),
                    e.lineTo(g + x, y),
                    e.stroke(),
                    e.restore(),
                    (e.fillStyle = o.cMuted),
                    (e.textAlign = "right"),
                    e.fillText(String(lv), g - 5, y + 3));
                });
                t(wArr, -100, 0, o.cCin, 1.3);
                ne = `W%R(14)  WR:${wArr[A] != null ? wArr[A].toFixed(1) : "--"}`;
              } else if ("dmi" === s.subInd && window.MacroAuctionEngine) {
                const dm = window.MacroAuctionEngine.calcDMI(r, 14, 6);
                (t(dm.pdi, 0, 70, o.cUp, 1.2), t(dm.mdi, 0, 70, o.cDown, 1.2), t(dm.adx, 0, 70, o.cOch, 1.3));
                ne = `DMI(14,6)  +DI:${dm.pdi[A] != null ? dm.pdi[A].toFixed(1) : "--"}  -DI:${dm.mdi[A] != null ? dm.mdi[A].toFixed(1) : "--"}  ADX:${dm.adx[A] != null ? dm.adx[A].toFixed(1) : "--"}`;
              } else if ("obv" === s.subInd && window.MacroAuctionEngine) {
                const ob = window.MacroAuctionEngine.calcOBV(r, 30);
                let mn = Infinity,
                  mx = -Infinity;
                for (let k = 0; k < i.length; k++) {
                  const v = ob.obv[p + k];
                  if (v < mn) mn = v;
                  if (v > mx) mx = v;
                }
                if (mn === mx) {
                  mn -= 1;
                  mx += 1;
                }
                (t(ob.obv, mn, mx, o.cInk, 1.25), t(ob.maobv, mn, mx, o.cOch, 1.1));
                ne = `OBV(30)  OBV:${ob.obv[A] != null ? Math.round(ob.obv[A]).toLocaleString() : "--"}`;
              } else if ("cci" === s.subInd && window.MacroAuctionEngine) {
                const cc = window.MacroAuctionEngine.calcCCI(r, 14);
                [100, 0, -100].forEach((lv) => {
                  const y = M + 13 + (1 - (lv + 250) / 500) * (I - 17);
                  (e.save(), (e.strokeStyle = o.cRule), e.setLineDash([2, 2]), e.beginPath(), e.moveTo(g, y), e.lineTo(g + x, y), e.stroke(), e.restore());
                });
                t(cc, -250, 250, o.cInd, 1.3);
                ne = `CCI(14)  CCI:${cc[A] != null ? cc[A].toFixed(1) : "--"}`;
              } else if ("roc" === s.subInd && window.MacroAuctionEngine) {
                const rc = window.MacroAuctionEngine.calcROC(r, 12, 6);
                let mx = 5;
                for (let k = 0; k < i.length; k++) {
                  const v = rc.roc[p + k];
                  if (v != null) mx = Math.max(mx, Math.abs(v));
                }
                mx *= 1.15;
                (t(rc.roc, -mx, mx, o.cCin, 1.25), t(rc.maroc, -mx, mx, o.cOch, 1.1));
                ne = `ROC(12,6)  ROC:${rc.roc[A] != null ? rc.roc[A].toFixed(2) : "--"}%`;
              }
              ((e.fillStyle = o.cInk2), (e.textAlign = "left"), e.fillText(ne, g + 5, M + 9), e.restore());
            }
            const se = S ? M + I : w ? k + E : f + b;
            ((e.fillStyle = o.cMuted), (e.font = '12px "JetBrains Mono", Consolas, monospace'), (e.textAlign = "center"));
            GCC.axisLabelIndexes(i.length, i.length > 1 ? J(i.length - 1) - J(0) : 0, 64).forEach((s) => {
              e.fillText(i[s].d.slice(2), J(s), n - 7);
            });
            if (tac) {
              const t = GCC.splitByRange(tac.lines, D, j, a.px);
              GCC.runLayers(
                {
                  ctx: e,
                  mode: "kline",
                  code: a.code,
                  px: a.px,
                  plot: { left: g, top: f, width: x, height: b },
                  rail: { left: g + x, top: f, bottom: f + b, width: railW },
                  yOf: Q,
                  lo: D,
                  hi: j,
                  inView: t.inView,
                  offView: t.offView,
                  markers: klineTouchMarkers(i, tac.plan, J, Q, f, b),
                  expanded: s.railHover,
                  theme: { panel: o.cPanel, ink2: o.cInk2, muted: o.cMuted },
                },
                ["tactical", "rail"],
              );
            }
            document.getElementById("ohlcStrip").innerHTML =
              `<div class="hud-row">${hudRow1}</div>` +
              hudRow2Html(
                GCC.buildHudRow2({
                  mode: "kline",
                  amplitudePct: P,
                  bias20: _.ma20 ? 100 * (_.c / _.ma20 - 1) : null,
                  rsi6: u.rsi6[A],
                  rsi12: u.rsi12[A],
                  rsi24: u.rsi24[A],
                  chipProfitPct: te ? te.profitPct : null,
                }),
              );
            const oe = document.getElementById("mainTip");
            const occK = (e) => {
              const t = Math.floor(((e - g) / x) * i.length);
              if (t < 0 || t >= i.length) return null;
              const n = i[t];
              let a = n.h,
                o = n.l;
              return (
                s.showMA &&
                  [n.ma5, n.ma10, n.ma20].forEach((e) => {
                    e && ((a = Math.max(a, e)), (o = Math.min(o, e)));
                  }),
                { top: Q(a) - 4, bottom: Q(o) + 4 }
              );
            };
            const fullBarsRef = r,
              fmtVolRef = d;
            if (C && s.hoverPos) {
              const t = J(B),
                a = s.hoverPos.y,
                i = a >= f && a <= f + b,
                r = i ? a : Q(_.c),
                d = i ? j - ((r - f) / b) * (j - D) : _.c,
                p = T.c > 0 ? 100 * (d / T.c - 1) : 0;
              (e.save(),
                (e.strokeStyle = "#555860"),
                (e.lineWidth = 0.95),
                e.setLineDash([3, 3]),
                e.beginPath(),
                e.moveTo(t, f),
                e.lineTo(t, se),
                a >= f && a <= se ? (e.moveTo(g, a), e.lineTo(g + x, a)) : (e.moveTo(g, r), e.lineTo(g + x, r)),
                e.stroke(),
                e.setLineDash([]),
                (e.fillStyle = o.cCin),
                e.beginPath(),
                e.arc(t, Q(_.c), 3.3, 0, 2 * Math.PI),
                e.fill(),
                e.restore(),
                L(e, d >= 1e3 ? d.toFixed(1) : d.toFixed(2), g - 2, r, 54, "right"),
                0 === railW ? L(e, `${p > 0 ? "+" : ""}${p.toFixed(2)}%`, g + x + 2, r, 52, "left") : L(e, `${p > 0 ? "+" : ""}${p.toFixed(1)}%`, g + x, r, 46, "right"),
                L(e, _.d, Math.max(g + 34, Math.min(g + x - 34, t)), n - 9, 68, "center"));
              if (w && E > 0 && a >= k && a <= k + E) {
                const hv = Math.max(0, Math.round((1 - (a - k) / E) * O));
                L(e, typeof fmtVolRef === "function" ? fmtVolRef(hv) : String(hv), g - 2, a, 54, "right");
              } else if (S && I > 0) {
                let sVal = "",
                  sY = M + I / 2;
                if ("rsi" === s.subInd) {
                  const rv = a >= M && a <= M + I ? Math.max(0, Math.min(100, 100 * (1 - (a - M - 13) / Math.max(1, I - 17)))) : u.rsi14[A];
                  ((sVal = `RSI ${l(rv, 1)}`), (sY = a >= M && a <= M + I ? a : M + 13 + (1 - (Number(u.rsi14[A]) || 50) / 100) * (I - 17)));
                } else if ("kdj" === s.subInd) {
                  const kv = u.kdjJ[A];
                  ((sVal = `J ${l(kv, 1)}`), (sY = a >= M && a <= M + I ? a : M + 13 + (1 - (kv + 10) / 120) * (I - 17)));
                } else if ("macd" === s.subInd) {
                  ((sVal = `M ${l(u.macd[A], 2)}`), (sY = a >= M && a <= M + I ? a : M + 13 + 0.5 * (I - 17)));
                } else if ("bias" === s.subInd) {
                  ((sVal = `B20 ${c(u.bias20[A], 1)}`), (sY = a >= M && a <= M + I ? a : M + I / 2));
                } else if ("wr" === s.subInd && window.MacroAuctionEngine) {
                  const wv = window.MacroAuctionEngine.calcWR(fullBarsRef, 14)[A];
                  ((sVal = `WR ${wv != null ? wv.toFixed(1) : "--"}`), (sY = a >= M && a <= M + I ? a : M + I / 2));
                } else if ("dmi" === s.subInd && window.MacroAuctionEngine) {
                  const dv = window.MacroAuctionEngine.calcDMI(fullBarsRef, 14, 6).adx[A];
                  ((sVal = `ADX ${dv != null ? dv.toFixed(1) : "--"}`), (sY = a >= M && a <= M + I ? a : M + I / 2));
                } else if ("obv" === s.subInd && window.MacroAuctionEngine) {
                  const ov = window.MacroAuctionEngine.calcOBV(fullBarsRef, 30).obv[A];
                  ((sVal = `OBV ${ov != null ? Math.round(ov / 1e4) + "万" : "--"}`), (sY = a >= M && a <= M + I ? a : M + I / 2));
                } else if ("cci" === s.subInd && window.MacroAuctionEngine) {
                  const cv = window.MacroAuctionEngine.calcCCI(fullBarsRef, 14)[A];
                  ((sVal = `CCI ${cv != null ? cv.toFixed(0) : "--"}`), (sY = a >= M && a <= M + I ? a : M + I / 2));
                } else if ("roc" === s.subInd && window.MacroAuctionEngine) {
                  const rv2 = window.MacroAuctionEngine.calcROC(fullBarsRef, 12, 6).roc[A];
                  ((sVal = `ROC ${rv2 != null ? rv2.toFixed(1) + "%" : "--"}`), (sY = a >= M && a <= M + I ? a : M + I / 2));
                }
                sVal && L(e, sVal, g - 2, Math.max(M + 8, Math.min(M + I - 8, sY)), 54, "right");
              } else if (w && E > 0) {
                const vy = Math.max(k + 8, k + E - Math.max(2, ((_.v || 0) / O) * (E - 12)));
                L(e, typeof fmtVolRef === "function" ? fmtVolRef(_.v) : String(_.v || 0), g - 2, vy, 54, "right");
              }
              const v = _.ma20 ? 100 * (_.c / _.ma20 - 1) : 0,
                y = te ? `<div class="tip-row"><span class="muted">获利盘/均本</span><strong>${te.profitPct}% / ${l(te.avgCost)}</strong></div>` : "";
              placeChartTip(oe, {
                hoverX: t,
                plot: { left: g, top: f, width: x, height: b },
                occupied: occK,
                miniHtml: `<div class="tip-head"><span>${_.d.slice(5)}</span><span class="${m(R)}">${c(R)}</span></div><div class="tip-row"><span class="muted">收</span><strong class="${m(F)}">${l(_.c)}</strong></div><div class="tip-row"><span class="muted">高</span><strong>${l(_.h)}</strong></div><div class="tip-row"><span class="muted">低</span><strong>${l(_.l)}</strong></div>`,
                fullHtml: `<div class="tip-head"><span>${_.d}</span><span class="${m(R)}">${c(R)}</span></div><div class="tip-row"><span class="muted">开 / 收</span><strong>${l(_.o)} / <span class="${m(F)}">${l(_.c)}</span></strong></div><div class="tip-row"><span class="muted">高 / 低</span><strong>${l(_.h)} / ${l(_.l)}</strong></div><div class="tip-row"><span class="muted">涨跌 / 振幅</span><strong class="${m(F)}">${F >= 0 ? "+" : ""}${l(F)} (${l(P, 1)}%)</strong></div><div class="tip-row"><span class="muted">RSI(6/12/14/24)</span><strong>${l(u.rsi6[A], 1)}/${l(u.rsi12[A], 1)}/${l(u.rsi14[A], 1)}/${l(u.rsi24[A], 1)}</strong></div><div class="tip-row"><span class="muted">Bias20乖离</span><strong class="${m(v)}">${c(v, 2)}</strong></div>${y}`,
              });
            } else hideChartTip(oe);
          })(h, u, p, n, f),
      GCC.emitRendered({ mode: s.chartMode, code: n.code, isIndex: n.isIndex }));
  }
  /* 全池扫描每只票下面那两行：为什么是现在 / 哪个价作废。文字只来自内核，这里不拼任何价位。 */
  function screenerSigRow(stk) {
    const K = window.GuanChaoKernel;
    if (!K || !K.signatureFor || !stk || "688121" === stk.code) return "";
    const hold = (s.holdings || []).find((h) => h && h.code === stk.code && Number(h.shares) > 0) || null,
      sig = K.signatureFor(stk, hold);
    if (!sig) return "";
    const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    return `<tr class="gc-sig-row" data-jump="${stk.code}"><td colspan="10"><div class="gc-sig sm" data-sig-structure="${esc(sig.structure)}"><p class="gc-sig-why"><b>为什么是现在</b>${esc(sig.whyNow)}</p><p class="gc-sig-kill"><b>哪个价作废</b>${esc(sig.invalidationLine || "底线未核验，先不动。")}</p></div></td></tr>`;
  }
  function C(e) {
    const t = new Set(e.stocks.map((e) => e.sw_industry));
    document.getElementById("screenerTitle").textContent = `全市场跨 ${t.size} 申万一级行业 ${e.stocks.length} 股波段扫描矩阵（实时联动行情、Wilder RSI14 与九因子评分）`;
    let n = e.stocks.filter((e) => "ALL" === s.scrIndustry || e.sw_industry === s.scrIndustry);
    const a = { trig: 1, watch: 2, repair: 3, trap: 4, freeze: 5 };
    (n.sort((e, t) => {
      if ("qscore_desc" === s.scrSort) return t.qScore - e.qScore;
      if ("rsi_sweet" === s.scrSort) {
        return (null === e.rsi14 ? 999 : Math.abs(e.rsi14 - 52) + ("trap" === e.simCat ? 40 : 0)) - (null === t.rsi14 ? 999 : Math.abs(t.rsi14 - 52) + ("trap" === t.simCat ? 40 : 0));
      }
      return "rsi_desc" === s.scrSort
        ? (t.rsi14 || 0) - (e.rsi14 || 0)
        : "ret1_desc" === s.scrSort
          ? t.ret1 - e.ret1
          : "bias_asc" === s.scrSort
            ? Math.abs(e.simBias) - Math.abs(t.simBias)
            : "rs_desc" === s.scrSort
              ? t.rs20_pct - e.rs20_pct
              : "div_desc" === s.scrSort
                ? t.div_yield - e.div_yield
                : a[e.simCat] - a[t.simCat] || t.qScore - e.qScore || e.priority - t.priority;
    }),
      (document.getElementById("screenerBody").innerHTML = n
        .map((e) => {
          const t = e.qScore >= 75 ? "celadon" : e.qScore >= 52 ? "ochre" : "cinnabar",
            n = null === e.rsi14 ? "muted" : e.rsi14 >= 75 ? "cinnabar" : e.rsi14 >= 42 && e.rsi14 <= 65 ? "celadon" : "",
            s = e.fpFlags && e.fpFlags[0] ? e.fpFlags[0].text : "";
          return `<tr data-jump="${e.code}">\n        <td><strong>${e.name}</strong> <span class="num muted">${e.code}</span><div class="muted" style="font-size:12px;">${e.sw_industry} · ${e.sector.split("-")[1] || e.sector}</div></td>\n        <td class="r num"><strong>${l(e.px)}</strong></td>\n        <td class="r num ${m(e.ret1)}">${c(e.ret1)}</td>\n        <td class="r num">${c(e.simBias, 1)}</td>\n        <td class="r num ${n}"><strong>${null !== e.rsi14 ? l(e.rsi14, 1) : "--"}</strong></td>\n        <td class="r num muted">${c(e.simMinDd3, 1)}</td>\n        <td class="r num ${m(e.rs20_pct)}">${c(e.rs20_pct, 1)}</td>\n        <td class="r num"><strong class="${t}">${e.qScore}</strong></td>\n        <td class="r num muted">${e.pe > 0 ? l(e.pe, 1) + "x" : "亏损"} / ${l(e.div_yield, 1)}%</td>\n        <td><span class="${e.allSix ? "celadon" : "trap" === e.simCat ? "cinnabar" : "ochre"}" style="font-weight:600;">${e.simLabel}</span> <span class="muted" style="font-size:12px;">${s}</span></td>\n      </tr>${screenerSigRow(e)}`;
        })
        .join("")));
  }
  function _() {
    /* 净值曲线与单股回放都交给 backtest_view.js：坐标按数据自己定，不再写死 */
    if ("viewBacktest" !== s.activeView || s.elderMode) return;
    window.GuanChaoBacktest && window.GuanChaoBacktest.render && window.GuanChaoBacktest.render();
  }
  function renderSimDrawer(e) {
    const box = document.getElementById("simTradeDrawer");
    if (!box || !LG) return;
    if (!s.simDrawer.open) return void (box.style.display = "none");
    const idx = s.holdings.findIndex((h) => h.code === s.simDrawer.code);
    if (idx < 0) return ((s.simDrawer.open = !1), void (box.style.display = "none"));
    box.style.display = "block";
    const h = LG.normalizeHoldingRecord(s.holdings[idx]);
    s.holdings[idx] = h;
    const st = e.stocks.find((x) => x.code === h.code),
      lq = s.liveQuotes[h.code],
      reg = window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER ? window.LanShuFeed.REGULATORY_LEDGER[h.code] : null,
      px = st ? st.px : lq ? lq.price : reg ? reg.close1208 : h.cost || 10,
      ret1 = st ? st.ret1 : lq ? lq.pct : reg ? reg.pct1208 : 0,
      prevClose = -100 !== ret1 ? +(px / (1 + ret1 / 100)).toFixed(2) : px,
      prof = LG.getBoardProfile(h.code, h.name, Boolean(st && st.isStStock)),
      lims = LG.calcPriceLimitsCents(LG.yuanToCents(prevClose), prof),
      cage = LG.calcPriceCageCents(LG.yuanToCents(px), lims, prof);
    ((document.getElementById("simDrawerTitle").textContent =
      `${h.name} (${h.code}) · 现价 ${l(px)} · 可卖老仓 ${h.availableShares}股${h.lockedBuyShares > 0 ? ` / 今日T+1锁仓 ${h.lockedBuyShares}股` : ""}`),
      (document.getElementById("simDrawerBoardTag").textContent = prof.label),
      (document.getElementById("simDrawerLimits").textContent =
        `昨收 ${l(prevClose)} · 跌停 ${LG.centsToYuanStr(lims.downCents)} / 涨停 ${LG.centsToYuanStr(lims.upCents)} · 连续竞价笼子 [${LG.centsToYuanStr(cage.floorCents)} ~ ${LG.centsToYuanStr(cage.ceilCents)}]`),
      document.querySelectorAll("#simDrawerModeTabs .seg-btn").forEach((b) => b.classList.toggle("active", b.getAttribute("data-smode") === s.simDrawer.mode)));
    const formWrap = document.getElementById("simOrderFormWrap"),
      lotsWrap = document.getElementById("simLotsListWrap");
    if ("LOTS" === s.simDrawer.mode) {
      ((formWrap.style.display = "none"), (lotsWrap.style.display = "block"));
      const mt = LG.computeHoldingMetrics(h, px, s.feeConfig),
        lots = Array.isArray(h.lots) ? h.lots : [];
      lotsWrap.innerHTML =
        `<div class="sim-preview-box" style="margin-bottom:6px;"><strong>分笔成本与保本精算：</strong>当前共 <strong>${h.shares}</strong> 股（可卖 ${h.availableShares} 股 / T+1锁 ${h.lockedBuyShares} 股），移动加权含费均价 <strong>${null !== mt.mwaCostYuan ? l(mt.mwaCostYuan) : "--"} 元/股</strong>（底层成本池 ¥${LG.centsToYuanStr(mt.mwaCostPoolCents)}），摊薄保本成本 <strong>${mt.isNegativeDiluted ? "已回本(负成本)" : null !== mt.dilutedCostYuan ? l(mt.dilutedCostYuan) + " 元/股" : "--"}</strong>，<strong>一次性整笔卖出保本申报价：${null !== mt.breakEvenYuan ? l(mt.breakEvenYuan) + " 元/股" : "--"}</strong>（已计入0.05%卖出印花税与最低佣金）。</div>` +
        (lots.length
          ? lots
              .slice()
              .reverse()
              .map(
                (lt) =>
                  `<div class="lot-row-item num"><span><strong>[${"BUY" === lt.type ? "买入" : "SELL" === lt.type ? "卖出" : "校准"}]</strong> ${lt.ts} · <strong>${lt.shares}股</strong> @ ¥${LG.centsToYuanStr(lt.priceCents)}（税费 ¥${LG.centsToYuanStr(lt.feeCents || 0)}）</span><span class="muted">${lt.note || ""}</span></div>`,
              )
              .join("")
          : '<div class="muted" style="font-size:12px;">暂无分笔流水</div>');
      return;
    }
    ((formWrap.style.display = "block"), (lotsWrap.style.display = "none"));
    const pInp = document.getElementById("inpSimPrice"),
      qInp = document.getElementById("inpSimShares");
    (!pInp.value && document.activeElement !== pInp && (pInp.value = px.toFixed(2)),
      !qInp.value && document.activeElement !== qInp && (qInp.value = "SELL" === s.simDrawer.mode ? String(Math.max(0, h.availableShares)) : String(Math.max(300, prof.minBuyQty))));
    const valRes = LG.validateOrder({
        side: s.simDrawer.mode,
        code: h.code,
        name: h.name,
        isSt: prof.isSt,
        priceInput: pInp.value,
        shares: parseInt(qInp.value, 10) || 0,
        prevCloseCents: LG.yuanToCents(prevClose),
        refPriceCents: LG.yuanToCents(px),
        availableShares: h.availableShares,
        lockedBuyShares: h.lockedBuyShares,
        feeConfig: s.feeConfig,
      }),
      fp = valRes.feePreview;
    let postLine = "";
    if (valRes.ok) {
      try {
        const clone = JSON.parse(JSON.stringify(h)),
          simAfter = LG.applyTradeToHolding(clone, {
            side: s.simDrawer.mode,
            priceCents: valRes.priceCents,
            shares: valRes.shares,
            feeConfig: s.feeConfig,
          }),
          mtA = LG.computeHoldingMetrics(simAfter.holding, px, s.feeConfig);
        postLine = ` → 撮合后持股 <strong>${mtA.shares}股</strong>（可卖${mtA.availableShares}/T+1锁${mtA.lockedBuyShares}），买入均价 <strong>${null !== mtA.mwaCostYuan ? l(mtA.mwaCostYuan) : "--"}</strong>，摊薄成本 <strong>${mtA.isNegativeDiluted ? "负成本纯利" : null !== mtA.dilutedCostYuan ? l(mtA.dilutedCostYuan) : "--"}</strong>，整笔保本价 <strong>${null !== mtA.breakEvenYuan ? l(mtA.breakEvenYuan) : "--"} 元</strong>`;
      } catch (err) {}
    }
    document.getElementById("simTradePreview").innerHTML =
      `<div>委托金额 <strong>¥${LG.centsToYuanStr(fp.grossCents)}</strong> · 佣金 <strong>¥${LG.centsToYuanStr(fp.commissionCents)}</strong>${fp.hitMin5 ? "(触发¥5保底)" : ""} · 印花税 <strong>¥${LG.centsToYuanStr(fp.stampDutyCents)}</strong> · 过户费 <strong>¥${LG.centsToYuanStr(fp.transferFeeCents)}</strong>${postLine}</div>` +
      valRes.errors.map((er) => `<div class="sim-err-line">⛔ 交易所拒单拦截：${er}</div>`).join("") +
      valRes.warnings.map((wn) => `<div class="sim-warn-line">⚠️ 实盘损耗提示：${wn}</div>`).join("");
    const btnC = document.getElementById("btnConfirmSimTrade");
    btnC && ((btnC.disabled = !valRes.ok), (btnC.style.opacity = valRes.ok ? "1" : "0.45"));
  }
  function isFocusInside(el) {
    return Boolean(el && document.activeElement && el.contains(document.activeElement));
  }
  function A(liveTickOnly) {
    const e = x();
    (w(e),
      b(e),
      k(e),
      (function (e) {
        const t = [];
        s.holdings.forEach((n) => {
          const s = e.stocks.find((e) => e.code === n.code);
          if (!s) return;
          const a = kStop(s, n),
            o = +(s.px * n.shares).toFixed(2);
          t.push({
            type: s.allSix ? "buy" : null != a && s.px < a ? "trap" : "news",
            tag: "记忆持仓",
            code: s.code,
            text: `${s.name}(${s.code}) 持${n.shares}股(市值¥${r(o, 0)}) · 现价${l(s.px)}(${c(s.ret1)}) · ${s.simLabel} · 止损${l(a)}`,
          });
        });
        const n = e.stocks.filter((e) => e.allSix && !s.holdings.some((t) => t.code === e.code)),
          a = e.stocks.filter((e) => e.isHoldingGuard),
          o = e.stocks.filter((e) => e.simRuleC);
        (n.forEach((e) => {
          const lk = kLock(e);
          t.push(
            lk
              ? { type: "trap", tag: "禁买锁", code: e.code, text: `${e.name}(${e.code}) ${l(e.px)} (${c(e.ret1)}) · ${lk.reason}` }
              : { type: "buy", tag: "6/6买点", code: e.code, text: `${e.name}(${e.code}) ${l(e.px)} (${c(e.ret1)}) · RSI14 ${l(e.rsi14, 1)} · Q${e.qScore}分 · 止损 ${l(kStop(e, null))}` },
          );
        }),
          a.forEach((e) =>
            t.push({ type: "info", tag: "持仓守线", code: e.code, text: `${e.name}(${e.code}) ${l(e.px)} (${c(e.ret1)}) · 前序买点守MA20 · 止损 ${l(kStop(e))}` }),
          ),
          o.slice(0, 4).forEach((e) => t.push({ type: "trap", tag: "Rule C", code: e.code, text: `${e.name}(${e.code}) ${l(e.px)} (${c(e.ret1)}) · 高乖离陷阱拦截 (Bias ${c(e.simBias, 1)})` })),
          (document.getElementById("alertList").innerHTML = t
            .map(
              (e) =>
                `\n      <div class="alert-item" data-jump="${e.code}">\n        <span style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">\n          <span class="alert-tag ${e.type}">${e.tag}</span>\n          <span>${e.text}</span>\n        </span>\n        <span class="num muted" style="flex-shrink:0;">查验 →</span>\n      </div>\n    `,
            )
            .join("")));
      })(e),
      (!liveTickOnly || "viewChart" === s.activeView) && B(e),
      "viewNews" === s.activeView && E(e),
      "viewMacroAuction" === s.activeView && window.GuanChaoMarketDesk && window.GuanChaoMarketDesk.render(),
      "viewThemes" === s.activeView && window.GuanChaoMarketDesk && window.GuanChaoMarketDesk.renderThemes(),
      "viewQuantLab" === s.activeView && window.GuanChaoQuantLab && window.GuanChaoQuantLab.ensure(),
      (function (e) {
        const tbody = document.getElementById("portfolioTableBody"),
          simBox = document.getElementById("simTradeDrawer"),
          t = null;
        const selRate = document.getElementById("selCommRate");
        selRate && document.activeElement !== selRate && (selRate.value = String(s.feeConfig.commRate));
        const chkW = document.getElementById("chkWaiveMin5");
        chkW && (chkW.checked = Boolean(s.feeConfig.waiveMin5));
        document.querySelectorAll("#costBasisGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.getAttribute("data-basis") === s.costBasis));
        let n = 0,
          a = 0,
          o = 0,
          totRealized = 0;
        const rowModels = s.holdings.map((rawT) => {
            const t = LG ? LG.normalizeHoldingRecord(rawT) : rawT,
              i = e.stocks.find((e) => e.code === t.code),
              d = s.liveQuotes[t.code],
              u = window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER ? window.LanShuFeed.REGULATORY_LEDGER[t.code] : null,
              p = window.LanShuFeed && window.LanShuFeed.CODE_DISAMBIGUATION ? window.LanShuFeed.CODE_DISAMBIGUATION[t.code] : null,
              g = i ? i.px : d ? d.price : u ? u.close1208 : p ? p.close1208 : t.cost,
              h = i ? i.ret1 : d ? d.pct : u ? u.pct1208 : p ? p.pct1208 : 0,
              v = -100 !== h ? g / (1 + h / 100) : g,
              mt = LG ? LG.computeHoldingMetrics(t, g, s.feeConfig) : null,
              y = mt ? mt.shares : Math.max(0, parseInt(t.shares, 10) || 0),
              avail = mt ? mt.availableShares : y,
              locked = mt ? mt.lockedBuyShares : 0,
              useDil = "diluted" === s.costBasis,
              f = mt ? (useDil ? mt.dilutedCostYuan : mt.mwaCostYuan) : t.cost,
              bePx = mt ? mt.breakEvenYuan : +(t.cost * 1.002).toFixed(2),
              x = mt ? mt.marketValueYuan : g * y,
              costPoolY = mt ? (useDil ? Math.max(0, mt.dilutedCostPoolCents / 100) : mt.mwaCostPoolCents / 100) : t.cost * y,
              w = mt ? (useDil ? mt.dilutedCyclePnlYuan : mt.mwaUnrealizedYuan) : x - costPoolY,
              S = mt ? (useDil ? mt.dilutedPnlPct : mt.mwaPnlPct) : costPoolY > 0 ? 100 * (x / costPoolY - 1) : 0,
              rz = mt ? mt.realizedPnlYuan : 0,
              lotCnt = Array.isArray(t.lots) ? t.lots.length : 1;
            ((n += x), (a += mt ? mt.mwaCostPoolCents / 100 : costPoolY), (o += (g - v) * y), (totRealized += rz));
            const b = kStop(i || { code: t.code, name: t.name, px: g }, t),
              k = i && null !== i.rsi14 ? l(i.rsi14, 1) : "--",
              E = i ? i.simLabel : u ? u.regBadge : "记忆跟踪中",
              M = i && i.allSix ? "celadon" : i && "trap" === i.simCat ? "cinnabar" : "ochre",
              costInpVal = null !== f ? Number(f).toFixed(2) : "0.00",
              beLabel = 0 === y ? "已清仓" : mt && mt.isNegativeDiluted && useDil ? '<span class="celadon">已回本(负成本)</span>' : `保本 ${l(bePx)}`,
              prevP = s.prevPrices[t.code],
              fl = prevP && g > prevP ? "px-flash-up" : prevP && g < prevP ? "px-flash-down" : "";
            return {
              t: t,
              y: y,
              avail: avail,
              locked: locked,
              mt: mt,
              useDil: useDil,
              f: f,
              costInpVal: costInpVal,
              beLabel: beLabel,
              g: g,
              h: h,
              x: x,
              w: w,
              S: S,
              rz: rz,
              k: k,
              b: b,
              lotCnt: lotCnt,
              E: E,
              M: M,
              fl: fl,
            };
          }),
          canPatchInPlace =
            Boolean(tbody) &&
            (isFocusInside(tbody) ||
              (liveTickOnly &&
                rowModels.length > 0 &&
                tbody.querySelectorAll("tr[data-hold-row]").length === rowModels.length &&
                rowModels.every((rm) => Boolean(tbody.querySelector(`tr[data-hold-row="${rm.t.code}"]`)))));
        if (canPatchInPlace)
          rowModels.forEach((rm) => {
            const tr = tbody.querySelector(`tr[data-hold-row="${rm.t.code}"]`);
            if (!tr) return;
            const cPx = tr.querySelector("[data-cell-px]"),
              cMv = tr.querySelector("[data-cell-mv]"),
              cPnl = tr.querySelector("[data-cell-pnl]"),
              cStp = tr.querySelector("[data-cell-stop]");
            (cPx &&
              ((cPx.innerHTML = `<strong>${l(rm.g)}</strong> <span class="${m(rm.h)}">(${c(rm.h)})</span>`),
              rm.fl && (cPx.classList.remove("px-flash-up", "px-flash-down"), void cPx.offsetWidth, cPx.classList.add(rm.fl))),
              cMv && (cMv.innerHTML = `<strong>¥${r(rm.x, 2)}</strong>`),
              cPnl &&
                ((cPnl.className = `r num ${m(rm.w)}`),
                (cPnl.innerHTML = `${rm.w >= 0 ? "+" : ""}¥${r(rm.w, 2)} (${c(rm.S)})<div class="muted" style="font-size:12px;">已落袋 ${rm.rz >= 0 ? "+" : ""}¥${r(rm.rz, 2)}</div>`)),
              cStp && (cStp.innerHTML = `RSI ${rm.k} / <span class="cinnabar">止${l(rm.b)}</span>`));
          });
        else if (tbody) {
          const htmlRows = rowModels
            .map(
              (rm) =>
                `<tr data-hold-row="${rm.t.code}">\n<td data-jump="${rm.t.code}"><strong>${rm.t.name}</strong> <span class="num muted">${rm.t.code}</span></td>\n<td class="r num"><input type="number" class="mini-num-inp num" data-edit-shares="${rm.t.code}" value="${rm.y}" min="0" step="100" aria-label="${rm.t.name}持股数"> 股<div class="muted" style="font-size:12px;">可卖${rm.avail}${rm.locked > 0 ? ` · <span class="ochre">T+1锁${rm.locked}</span>` : ""}</div></td>\n<td class="r num">${rm.mt && rm.mt.isNegativeDiluted && rm.useDil ? `<strong class="celadon">${l(rm.f)}</strong>` : `<input type="number" class="mini-num-inp num" data-edit-cost="${rm.t.code}" value="${rm.costInpVal}" step="0.01" aria-label="${rm.t.name}成本价">`}<div class="muted" style="font-size:12px;">${rm.beLabel}</div></td>\n<td class="r num ${rm.fl}" data-cell-px="1" data-jump="${rm.t.code}"><strong>${l(rm.g)}</strong> <span class="${m(rm.h)}">(${c(rm.h)})</span></td>\n<td class="r num" data-cell-mv="1"><strong>¥${r(rm.x, 2)}</strong></td>\n<td class="r num ${m(rm.w)}" data-cell-pnl="1">${rm.w >= 0 ? "+" : ""}¥${r(rm.w, 2)} (${c(rm.S)})<div class="muted" style="font-size:12px;">已落袋 ${rm.rz >= 0 ? "+" : ""}¥${r(rm.rz, 2)}</div></td>\n<td class="r num" data-cell-stop="1">RSI ${rm.k} / <span class="cinnabar">止${l(rm.b)}</span></td>\n<td>\n<div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">\n<button type="button" class="tele-mini-btn" style="font-weight:700;color:var(--cinnabar);" data-sim-open="${rm.t.code}" data-sim-mode="BUY">+加仓</button>\n<button type="button" class="tele-mini-btn" style="font-weight:700;color:var(--celadon);" data-sim-open="${rm.t.code}" data-sim-mode="SELL">-减仓</button>\n<button type="button" class="tele-mini-btn" data-sim-open="${rm.t.code}" data-sim-mode="LOTS">明细(${rm.lotCnt})</button>\n<button type="button" class="tele-mini-btn" data-jump="${rm.t.code}">K线</button>\n<span class="${rm.M}" style="font-size:12px;font-weight:600;">${rm.E}</span>\n<button type="button" class="tele-mini-btn" data-del-hold="${rm.t.code}">删</button>\n</div>\n</td>\n</tr>`,
            )
            .join("");
          tbody.innerHTML = htmlRows || '<tr><td colspan="8" class="muted" style="text-align:center;padding:14px;">当前暂无记忆持仓，可展开右上角「⚙ 费率与同步」重置默认底仓或在下方添加。</td></tr>';
        }
        const d = n - a,
          uPct = a > 0 ? 100 * (n / a - 1) : 0;
        ((document.getElementById("portKpiGrid").innerHTML =
          `\n<div class="port-kpi"><span>记忆持仓总市值 (${s.holdings.length}只)</span><strong>¥${r(n, 2)}</strong></div>\n<div class="port-kpi"><span>今日盘面盈亏估算</span><strong class="${m(o)}">${o >= 0 ? "+" : ""}¥${r(o, 2)}</strong></div>\n<div class="port-kpi"><span>持仓浮盈 / 已实现落袋</span><strong class="${m(d)}">${d >= 0 ? "+" : ""}¥${r(d, 2)} (${c(uPct)}) · 落袋¥${r(totRealized, 2)}</strong></div>\n<div class="port-kpi"><span>大盘门控仓位建议</span><strong class="celadon">${e.posCap}（${e.gateOpen ? "右侧绿灯" : "防守断路"}）</strong></div>\n`),
          (!liveTickOnly || !isFocusInside(simBox)) && renderSimDrawer(e));
        const p = (window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER) || {},
          h = Object.values(p)
            .map(
              (e) =>
                `\n      <div class="reg-card ${"warn" === e.regLevel ? "warn" : ""}">\n        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap;">\n          <strong>${e.name} (${e.code}${e.legacyCodes ? " · 旧码" + e.legacyCodes[0] : ""}) · ${REG_DAY} 收 ${l(e.close1208)}(${c(e.pct1208)})</strong>\n          <span class="alert-tag ${"danger" === e.regLevel ? "trap" : "info"}">${e.regBadge}</span>\n        </div>\n        <div style="color:var(--ink-2);margin-bottom:4px;">${e.summary}</div>\n        <div class="cinnabar" style="font-size:12px;font-weight:600;margin-bottom:5px;">防误判红线：${e.pitfall}</div>\n        <div style="display:flex;justify-content:space-between;align-items:center;">\n          <button type="button" class="tele-mini-btn" data-audit-import="${e.code}">接入终端查验盘口 →</button>\n          <a href="${e.sourceUrl}" target="_blank" rel="noopener noreferrer" class="muted num" style="font-size:12px;text-decoration:underline;">法定公告信源 ↗</a>\n        </div>\n      </div>\n    `,
            )
            .join("");
        (!liveTickOnly || !document.getElementById("regLedgerGrid").children.length) && (document.getElementById("regLedgerGrid").innerHTML = h);
      })(e),
      "viewScreener" === s.activeView && C(e),
      (!liveTickOnly || "viewBacktest" === s.activeView) &&
        (function () {
          document.getElementById("btSummaryBody").innerHTML = h
            .map(
              (e) =>
                `\n      <tr style="${e.hi ? "background:var(--active);font-weight:600;" : ""}">\n        <td>${e.name}</td><td class="r num">${e.n}</td><td class="r num">${e.wr}</td><td class="r num">${e.worst}</td><td class="r num">${e.port}</td>\n      </tr>\n    `,
            )
            .join("");
          const e = s.data.backtest_34.trades_rule_a.slice().sort((e, t) => t.sig_date.localeCompare(e.sig_date));
          ((document.getElementById("tradesBody").innerHTML = e
            .map(
              (e) =>
                `\n      <tr data-jump="${e.code}">\n        <td><strong>${e.name}</strong> <span class="num muted">${e.code}</span></td>\n        <td class="num">${e.sig_date}</td><td class="num">${e.entry_date}</td><td class="num">${e.exit_date}</td>\n        <td class="r num">${e.hold_days}</td>\n        <td class="r num"><strong class="${m(e.net_ret_pct)}">${c(e.net_ret_pct)}</strong></td>\n        <td>${e.reason}</td>\n      </tr>\n    `,
            )
            .join("")),
            _());
        })(),
      (function (e) {
        document.getElementById("stressReadout").textContent = `偏离 ${s.shockPct > 0 ? "+" : ""}${s.shockPct.toFixed(1)}% · 上证 ${r(e.simSseClose)}`;
        const t = e.stocks.filter((e) => e.allSix).length,
          n = e.stocks.filter((e) => e.isHoldingGuard).length;
        ((document.getElementById("stressAdvice").innerHTML = e.brokenL1
          ? `<strong class="cinnabar">跌破近20日低点 ${e.idxStruct.ok ? l(e.idxStruct.low20.price) : "--"}：</strong>阶段支撑失守，暂停全部新开仓，持仓按各自止损线执行。`
          : e.gateOpen
            ? `<strong class="celadon">${e.regimeShort}：</strong>当前跨行业池中 <strong>${t} 只</strong>实时满足 6/6 新买点、<strong>${n} 只</strong>前序买点持仓守线，严守总仓上限 ${e.posCap}。`
            : `<strong class="ochre">跌破 MA10(${l(e.simMa10)}) 断路器触发：</strong>暂停全部新开仓，等指数重新站回 MA10 再评估。`),
          (document.getElementById("riskCalContainer").innerHTML = v
            .map(
              (e) =>
                `\n      <div style="border-bottom:1px solid var(--rule);padding-bottom:6px;">\n        <span class="num cinnabar" style="font-weight:700;margin-right:6px;">${e.d}</span>\n        <span class="alert-tag info" style="margin-right:6px;">${e.tag}</span>\n        <span>${e.t}</span>\n      </div>\n    `,
            )
            .join("")));

      })(e),
      M(e, Boolean(liveTickOnly)),
      e.stocks.forEach((e) => {
        s.prevPrices[e.code] = e.px;
      }),
      IDX_KEYS.forEach((ic) => {
        const iq = s.liveQuotes[ic];
        iq && (s.prevPrices[ic] = iq.price);
      }));
  }
  /* 简报上的票（持仓 + 观察名单前 6 只）都用开页后现取的已收盘日线算价位：
     只给当前打开的那只取的话，没点开过的池内持仓会一直停在随包存档的旧日线上。每只票一次，T() 自己去重。 */
  function briefBarCodes() {
    const held = (s.holdings || []).filter((h) => h && h.code && Number(h.shares) > 0).map((h) => h.code);
    let stars = [];
    try {
      stars = Array.from(s.stars || []);
    } catch (e) {}
    return held.concat(stars.filter((c) => held.indexOf(c) < 0).slice(0, 6));
  }
  /* 未复权备用日线的自愈：前复权要到了就换上，这只票的价位随即恢复核验；没要到时留给 T() 五分钟后的重试 */
  function healDegradedBars(code) {
    const F = window.LanShuFeed;
    if (!F || !F.scheduleQfqRefetch) return false;
    const q = s.liveQuotes[code];
    return F.scheduleQfqRefetch(
      code,
      (bars) => {
        (g(bars, isIdxKey(code)), isIdxKey(code) ? (s.data.index_bars[code] = bars) : (s.data.stock_bars[code] = bars));
        (s.enrichedKlineSet.add(code), delete s.klineRetryAt[code], delete s.klineRejected[code]);
        s.activeCode === code && A();
      },
      { refClose: q && !q.isSeed && q.price > 0 ? q.price : void 0 },
    );
  }
  async function T(e) {
    if (e && "688121" !== e && !s.enrichedKlineSet.has(e) && window.LanShuFeed && !(Date.now() < (s.klineRetryAt[e] || 0))) {
      s.enrichedKlineSet.add(e);
      try {
        const q = s.liveQuotes[e],
          t = await window.LanShuFeed.fetchDailyKline(e, 120, "day", "qfq", { refClose: q && !q.isSeed && q.price > 0 ? q.price : void 0 });
        if (t && t.length >= 30) {
          (g(t, isIdxKey(e)), isIdxKey(e) ? ((s.data.index_bars[e] = t), e === SSE && (s.data.sse_bars = t)) : (s.data.stock_bars[e] = t), delete s.klineRejected[e], s.activeCode === e && A());
          /* 拿到的是未复权备用源：图先画；后台隔 20 秒、90 秒各再要一次前复权，都没要到就五分钟后重来 */
          t.degraded && (s.enrichedKlineSet.delete(e), (s.klineRetryAt[e] = Date.now() + 3e5), healDegradedBars(e));
        }
      } catch (t) {
        (s.enrichedKlineSet.delete(e), (s.klineRetryAt[e] = Date.now() + 6e4));
        const n = String((t && t.message) || "");
        /^(instrument_mismatch|sanity_gate)/.test(n) && ((s.klineRejected[e] = n), s.activeCode === e && B(x()));
      }
    }
  }
  function ensureTickDetailLoaded(code) {
    if (!window.LanShuFeed || !window.LanShuFeed.fetchRecentTicksTencent || !code || isIdxKey(code) || "688121" === code) return;
    if (s.tickFetchedSet.has(code)) return;
    s.tickFetchedSet.add(code);
    const q = s.liveQuotes[code],
      pc = q ? q.prevClose : 0;
    window.LanShuFeed.fetchRecentTicksTencent(code, pc)
      .then((rows) => {
        if (Array.isArray(rows) && rows.length) {
          const cur = s.tickTape[code] || [];
          ((s.tickTape[code] = [...cur, ...rows].slice(0, 18)), s.selectedStock === code && k(x()));
        } else s.tickFetchedSet.delete(code);
      })
      .catch(() => {
        s.tickFetchedSet.delete(code);
      });
  }
  function applyQuoteBatchResult(n, meta) {
    const isManual = Boolean(meta && meta.isManual);
    s.pollBackoff = Boolean(meta && meta.backoffActive);
    if (n && n.ok) {
      const F_api = window.LanShuFeed,
        nextMap = Object.assign({}, s.liveQuotes);
      Object.keys(n.quotes || {}).forEach((code) => {
        const incoming = n.quotes[code],
          prev = s.liveQuotes[code];
        if (!F_api.shouldAcceptQuote || F_api.shouldAcceptQuote(prev, incoming)) {
          if (F_api.synthesizeIncrementalTick) {
            const dt = F_api.synthesizeIncrementalTick(prev, incoming);
            if (dt) {
              const arr = s.tickTape[code] ? s.tickTape[code].slice() : [];
              (arr.unshift(dt), (s.tickTape[code] = arr.slice(0, 18)));
            }
          }
          nextMap[code] = incoming;
          const mc = s.minuteCache[code];
          if (mc && Array.isArray(mc.points) && mc.points.length && !incoming.isPreOpen) {
            const lastPt = mc.points[mc.points.length - 1];
            ((lastPt.dir = incoming.price > lastPt.px ? 1 : incoming.price < lastPt.px ? -1 : lastPt.dir), (lastPt.px = incoming.price), incoming.avgPx > 0 && (lastPt.vwap = incoming.avgPx));
          }
        }
      });
      ((s.liveQuotes = nextMap), (window.__LANSHU_LIVE_QUOTES__ = nextMap), window.GuanChaoKernel && window.GuanChaoKernel.noteQuotes && window.GuanChaoKernel.noteQuotes(nextMap), (s.feedOnline = !0), (s.feedProvider = n.provider), (s.lastRttMs = n.rttMs || (meta && meta.elapsedMs) || 0));
      const nowD = new Date();
      ((s.lastQuoteAtMs = Date.now()),
        (s.lastSyncStr = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour12: !1, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(nowD)),
        T(s.activeCode),
        briefBarCodes().forEach((c) => T(c)),
        ensureTickDetailLoaded(s.selectedStock));
      if ("minute" === s.chartMode) {
        const lastM = s.lastMinuteFetchAt[s.activeCode] || 0;
        Date.now() - lastM >= 15e3 &&
          ((s.lastMinuteFetchAt[s.activeCode] = Date.now()),
          window.LanShuFeed.fetchIntradayMinute(s.activeCode)
            .then((e) => {
              e && e.points && e.points.length && ((s.minuteCache[s.activeCode] = e), B(x()));
            })
            .catch(() => {}));
      }
      (A(!isManual), /* 手动刷新成功：来源和延迟已经写在状态栏里。手机上提示条压在底部提醒上面，所以不弹；桌面上给一句人话。 */
        isManual && !(window.matchMedia && window.matchMedia("(max-width: 860px)").matches) && i(`行情已刷新：${Object.keys(n.quotes).length} 只，来源 ${n.provider}。`));
    } else ((s.feedOnline = !1), w(x()), isManual && i("实时行情没接上，现在显示的是" + SNAP_LABEL + "的数据（五档与逐笔留白）。"));
  }
  /* 今晚简报的收敛雷达和隔夜传导要用这两只行业 ETF 的报价；它们不在股票池里，所以单独带上 */
  function radarEtfCodes() {
    const k = window.GuanChaoKernel;
    return k && Array.isArray(k.RADAR_ETFS) ? k.RADAR_ETFS.map((e) => e.code) : [];
  }
  async function F(e) {
    if (!window.LanShuFeed) return;
    if (s.quoteScheduler) return s.quoteScheduler.triggerNow(Boolean(e));
    const t = Array.from(
        new Set([
          ...IDX_KEYS,
          ...s.data.watchlist.filter((e) => "688121" !== e.code).map((e) => e.code),
          ...(s.holdings || []).map((h) => h && h.code).filter(Boolean),
          ...radarEtfCodes(),
          ...(s.activeCode && !isIdxKey(s.activeCode) && "688121" !== s.activeCode ? [s.activeCode] : []),
        ]),
      ),
      n = await window.LanShuFeed.fetchBatchQuotes(t);
    applyQuoteBatchResult(n, { isManual: Boolean(e), elapsedMs: n.rttMs || 0, backoffActive: !n.ok });
  }
  async function R(e) {
    loadTickerFeed().then(() => S(x()));
    if (window.LanShuNews)
      try {
        const t = await window.LanShuNews.fetchMarketTelegraph();
        ((s.rawFlashes = t.items),
          (s.savedLiveFlashes = t.items.slice()),
          (s.newsOnline = t.live),
          (s.newsProvider = t.provider),
          A(),
          e && i(t.live ? `已同步 ${t.provider} 共 ${t.items.length} 条电报（零种子混入，外盘噪音已自动隔离）。` : "快讯没接上：不显示旧存档，列表留空并标未核验。"));
      } catch (t) {
        e && i("快讯刷新完成。");
      }
    ((s.tickerTried = !0), S(x()));
  }
  function P() {
    if ((s.pollTimer && (clearInterval(s.pollTimer), (s.pollTimer = null)), window.LanShuFeed && window.LanShuFeed.createSingleFlightQuoteScheduler)) {
      if (!s.quoteScheduler) {
        ((s.quoteScheduler = window.LanShuFeed.createSingleFlightQuoteScheduler({
          defaultPollMs: s.pollMs,
          hiddenPollMs: 1e4,
          fetchFn: () => {
            const codes = Array.from(
              new Set([
                ...IDX_KEYS,
                ...s.data.watchlist.filter((e) => "688121" !== e.code).map((e) => e.code),
                ...(s.holdings || []).map((h) => h && h.code).filter(Boolean),
                ...radarEtfCodes(),
                ...(s.activeCode && !isIdxKey(s.activeCode) && "688121" !== s.activeCode ? [s.activeCode] : []),
              ]),
            );
            return window.LanShuFeed.fetchBatchQuotes(codes);
          },
          onResult: (res, meta) => applyQuoteBatchResult(res, meta),
        })),
          document.addEventListener("visibilitychange", () => {
            s.quoteScheduler && s.quoteScheduler.onVisibilityChange();
          }));
        if (s.pollMs > 0) s.quoteScheduler.start(!0);
        else s.quoteScheduler.stop();
      } else s.quoteScheduler.setPollMs(s.pollMs);
    }
    w(x());
  }
  function N(e, t) {
    const n = document.getElementById("codeGuardBanner");
    n && (e ? ((n.textContent = e), (n.className = "code-guard-banner" + (t ? " ok" : "")), (n.style.display = "block")) : (n.style.display = "none"));
  }
  function D(e) {
    const t = window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER ? window.LanShuFeed.REGULATORY_LEDGER[e] : null,
      n = window.LanShuFeed && window.LanShuFeed.CODE_DISAMBIGUATION ? window.LanShuFeed.CODE_DISAMBIGUATION[e] : null,
      a = t || n;
    if (!a) return null;
    const o = a.close1208,
      i = a.prev1208,
      l = a.pct1208,
      r = window.LanShuFeed.calcBoardLimits(e, a.name, i);
    s.liveQuotes[e] = {
      sym: window.LanShuFeed.toTxSym(e),
      code: e,
      name: a.name,
      price: o,
      prevClose: i,
      open: i,
      high: Math.max(o, i),
      low: Math.min(o, i),
      avgPx: +((o + i) / 2).toFixed(2),
      chg: +(o - i).toFixed(2),
      pct: l,
      amplitude: +((Math.abs(o - i) / i) * 100).toFixed(2),
      vol: 0,
      outerVol: 0,
      innerVol: 0,
      volRatio: null,
      amountYi: 0,
      turnover: null,
      pe: a.pe1208,
      limitUp: r.limitUp,
      limitDown: r.limitDown,
      committeeDiff: null,
      committeeRatio: null,
      bids: [],
      asks: [],
      hasLiveL1: !1,
      ticks: [],
      isSeed: !0,
      source: REG_DAY + " 公告核验档案",
    };
    const c = [
        // 占位：只有档案里的两个真实收盘价。成交量和均线没有就是没有（null），真实日线取到后整段替换。
        { d: REG_PREV, o: i, h: i, l: i, c: i, v: null, seed: !0, ma5: null, ma10: null, ma20: null, ma50: null },
        { d: REG_DAY, o: i, h: Math.max(o, i), l: Math.min(o, i), c: o, v: null, seed: !0, ma5: null, ma10: null, ma20: null, ma50: null },
      ],
      d = {
        code: e,
        name: a.name,
        tech_seed: !0,
        sector: a.sector,
        sw_industry: a.sw_industry,
        board: a.board,
        close_1207: i,
        ret1_1207_pct: null,
        chg_3d_pct: null,
        ma5: null,
        ma20: null,
        ma50: null,
        ma50_slope5: null,
        bias20_pct: null,
        dd20_pct: null,
        min_dd20_3d_pct: null,
        rs20_pct: null,
        pe: a.pe1208,
        div_yield: a.div1208 || 0,
        rule_a_1207: !1,
        rule_a_1204: !1,
        rule_c_1207: !1,
        cat: t ? "trap" : "watch",
        cat_label: t ? t.regBadge : "代码防错核验",
        priority: 30,
        risk: t ? "高风险" : "中风险",
        unlock_freeze: Boolean(t && "danger" === t.regLevel),
        note: t ? t.summary : a.guardNote,
      };
    return (s.data.watchlist.unshift(d), (s.data.stock_bars[e] = c), U(), d);
  }
  const hydratingCodes = new Set();
  async function ensureHoldingsHydrated() {
    const list = Array.isArray(s.holdings) ? s.holdings : [];
    for (const h of list) {
      if (!h || !h.code || !(Number(h.shares) > 0)) continue;
      const inWl = s.data.watchlist.find((w) => w.code === h.code);
      if (inWl && h.name === h.code && inWl.name && inWl.name !== h.code) {
        h.name = inWl.name;
        a();
      }
      if (!inWl && !hydratingCodes.has(h.code)) {
        hydratingCodes.add(h.code);
        j(h.code, null, { silent: !0 }).finally(() => hydratingCodes.delete(h.code));
      }
    }
    Array.from(s.stars || [])
      .slice(0, 24)
      .forEach((code) => {
        /^\d{6}$/.test(String(code)) && !s.data.watchlist.some((w) => w.code === code) && !hydratingCodes.has(code) && (hydratingCodes.add(code), j(code, null, { silent: !0 }).finally(() => hydratingCodes.delete(code)));
      });
  }
  async function resolveInputWithRemoteFallback(raw) {
    const q = String(raw || "").trim();
    if (isIdxKey(q.toLowerCase())) return { ok: !0, isIndex: !0, indexKey: q.toLowerCase() };
    let n = window.LanShuFeed.validateAndResolveStockInput(q, s.data.watchlist);
    if (!n.ok && !n.blocked && window.LanShuFeed.searchMarketSecurities && q.length >= 2) {
      const hits = await window.LanShuFeed.searchMarketSecurities(q);
      if (hits && hits.length) {
        const ql = q.toLowerCase();
        const exact = hits.find((x) => x.name.toLowerCase() === ql || x.code === ql || x.symbol === ql) || hits[0];
        if ("index" === exact.kind && isIdxKey(exact.symbol)) return { ok: !0, isIndex: !0, indexKey: exact.symbol };
        n = window.LanShuFeed.validateAndResolveStockInput(exact.code, s.data.watchlist);
        if (n.ok && !n.canonicalName) n.canonicalName = exact.name;
      }
    }
    return n;
  }
  /* 20 日相对强弱 = 个股 20 个交易日涨幅 − 上证同一段涨幅。两边日线对不上日期就不算（null）。 */
  function rs20FromBars(a, idx) {
    if (!Array.isArray(a) || a.length < 21 || !Array.isArray(idx)) return null;
    const last = a[a.length - 1],
      base = a[a.length - 21],
      iLast = idx.find((b) => b.d === last.d),
      iBase = idx.find((b) => b.d === base.d);
    if (!iLast || !iBase || !(base.c > 0) || !(iBase.c > 0)) return null;
    return +(100 * (last.c / base.c - 1) - 100 * (iLast.c / iBase.c - 1)).toFixed(2);
  }
  async function j(e, t, opts) {
    const silent = Boolean(opts && opts.silent);
    if (!window.LanShuFeed || !window.LanShuFeed.validateAndResolveStockInput) return null;
    const n = await resolveInputWithRemoteFallback(e);
    if (n && n.ok && n.isIndex) return (t && (t.value = ""), silent || H(n.indexKey), null);
    if (!n.ok) return (silent || (N(n.error, !1), i(n.error)), null);
    const a = [n.redirectNotice, n.formerNameNotice, n.regulatory ? n.regulatory.regBadge : null, n.disambiguation ? n.disambiguation.guardNote : null].filter(Boolean);
    a.length ? N(a.join(" | "), !n.regulatory) : N("", !0);
    const o = n.code,
      l = s.data.watchlist.find((e) => e.code === o);
    if (l) return (t && (t.value = ""), silent || (H(o), i(a.length ? `${l.name}(${o})：${a[0]}` : `已定位至 ${l.name}(${o})。`)), l);
    silent || i(`正在核验并接入 ${n.canonicalName || o} (${o})...`);
    try {
      const [e, a] = await Promise.all([window.LanShuFeed.fetchBatchQuotes([o]), window.LanShuFeed.fetchDailyKline(o, 120)]),
        l = e.quotes[o];
      if (!(l || (a && a.length))) throw new Error("not_found");
      (l && n.canonicalName && l.name && !l.name.includes(n.canonicalName.replace(/^\*?ST/, "")) && N(`交易所最新简称核对：${o} 实时简称为【${l.name}】（登记名：${n.canonicalName}）`, !1), g(a, !1));
      const r = a[a.length - 1],
        c = l ? l.price : r.c,
        d = l ? l.pct : 0,
        m = r.ma5 || c,
        u = r.ma20 || c,
        p = r.ma50 || u,
        h = +(100 * (c / u - 1)).toFixed(2),
        v = a.slice(-20),
        f = +(100 * (c / Math.max(...v.map((e) => e.h)) - 1)).toFixed(2),
        y = rs20FromBars(a, s.data.sse_bars),
        x = a.length > 55 && a[a.length - 6].ma50 ? a[a.length - 6].ma50 : p,
        $ = /^(51|56|58|159)/.test(o)
          ? /^(588|159)/.test(o)
            ? "场内ETF(±20%)"
            : "场内ETF(±10%)"
          : /^(92|8|4)/.test(o)
            ? "北交所(±30%)"
            : o.startsWith("688")
              ? "科创板(±20%)"
              : o.startsWith("300")
                ? "创业板(±20%)"
                : "主板(±10%)",
        w = {
          code: o,
          name: (l && l.name) || n.canonicalName || o,
          sector: n.regulatory ? n.regulatory.sector : "自主接入-实时核验",
          sw_industry: (n.regulatory && n.regulatory.sw_industry) || (n.disambiguation && n.disambiguation.sw_industry) || "自主接入",
          board: $,
          close_1207: c,
          ret1_1207_pct: d,
          chg_3d_pct: d,
          ma5: m,
          ma20: u,
          ma50: p,
          ma50_slope5: +(p - x).toFixed(3),
          bias20_pct: h,
          dd20_pct: f,
          min_dd20_3d_pct: f,
          rs20_pct: y,
          pe: l && null !== l.pe ? l.pe : n.regulatory ? n.regulatory.pe1208 : null,
          div_yield: 0,
          rule_a_1207: !1,
          rule_a_1204: !1,
          rule_c_1207: !1,
          cat: "watch",
          cat_label: "自主接入",
          priority: 2,
          risk: "中风险",
          unlock_freeze: Boolean(n.regulatory && "danger" === n.regulatory.regLevel),
          note: n.regulatory ? n.regulatory.summary : "通过代码-简称双重校验后实时接入。",
        };
      const hRec = (s.holdings || []).find((h) => h && h.code === o);
      if (hRec && (!hRec.name || hRec.name === o) && w.name && w.name !== o) {
        hRec.name = w.name;
      }
      return (
        s.data.watchlist.some((x) => x.code === o) || s.data.watchlist.unshift(w),
        (s.data.stock_bars[o] = a),
        /* 池外股第一次接入就拿到未复权备用日线：不记成「已取过」，排后台重取前复权；否则这次会话再也不会去要 */
        a && a.degraded ? ((s.klineRetryAt[o] = Date.now() + 3e5), healDegradedBars(o)) : s.enrichedKlineSet.add(o),
        l && (s.liveQuotes[o] = l),
        t && (t.value = ""),
        U(),
        silent ? A() : (H(o), i(`已校验接入 ${w.name}(${o})！`)),
        w
      );
    } catch (e) {
      const n = D(o);
      return n
        ? (t && (t.value = ""), silent ? A() : (H(o), i(`已加载 ${n.name}(${o}) ${REG_DAY} 的公告核验档案（不是实时价）。`)), n)
        : (silent || i(`未能拉取 ${o}（当前环境隔离外网或代码不在离线核验库中）。`), null);
    }
  }
  async function O() {
    const e = document.getElementById("inpAddCode");
    await j(e ? e.value : "", e);
  }
  const G = [];
  function H(e) {
    if (!e) return;
    s.userPickedStock = !0;
    try {
      localStorage.setItem("guanchao_last_active_code", e);
    } catch (_e) {}
    ((s.activeCode = e),
      isIdxKey(e) || ((s.selectedStock = e), s.tickFetchedSet.delete(e), s.feedOnline && ensureTickDetailLoaded(e)),
      (s.hoverPos = null),
      (s.viewRightOffset = 0),
      q(window.GuanChaoBacktest && window.GuanChaoBacktest.sticky && window.GuanChaoBacktest.sticky() && !isIdxKey(e) ? "viewBacktest" : "viewChart"),
      T(e),
      "minute" === s.chartMode &&
        window.LanShuFeed &&
        window.LanShuFeed.fetchIntradayMinute(e)
          .then((t) => {
            t && t.points && t.points.length && ((s.lastMinuteFetchAt[e] = Date.now()), (s.minuteCache[e] = t), B(x()));
          })
          .catch(() => {}),
      A(),
      G.forEach((e) => {
        try {
          e(s.selectedStock);
        } catch (e) {}
      }));
  }
  /* 压力测试的假想价只留在压力测试页里：离开那一页（或打开长辈页）就复原，别的页面只显示真实行情。 */
  function resetShock() {
    if (0 === s.shockPct) return !1;
    s.shockPct = 0;
    const e = document.getElementById("stressSlider");
    return (e && (e.value = "0.0"), !0);
  }
  function q(e) {
    ("viewStress" !== e && resetShock() && A(),
      (s.activeView = e),
      document.querySelectorAll("#centerTabs .c-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-view") === e)),
      document.querySelectorAll(".view-panel").forEach((t) => t.classList.toggle("active", t.id === e)),
      "viewBacktest" === e && requestAnimationFrame(_),
      // 没打开的分区不预先渲染：切过去的那一刻才画
      "viewNews" === e && E(x()),
      "viewScreener" === e && C(x()),
      "viewChart" === e && requestAnimationFrame(() => B(x())),
      "viewMacroAuction" === e && window.GuanChaoMarketDesk && window.GuanChaoMarketDesk.render(),
      "viewThemes" === e && window.GuanChaoMarketDesk && window.GuanChaoMarketDesk.renderThemes(),
      "viewQuantLab" === e && window.GuanChaoQuantLab && window.GuanChaoQuantLab.render());
  }
  function z(e) {
    (e && resetShock(),
      (s.elderMode = Boolean(e)),
      document.documentElement.classList.toggle("elder-active", s.elderMode),
      document.body.classList.toggle("elder-active", s.elderMode),
      !s.elderMode && "speechSynthesis" in window && (window.speechSynthesis.cancel(), (s.elderSpeaking = !1)));
    try {
      s.elderMode ? history.replaceState(null, "", "#/elder") : "#/elder" === window.location.hash && history.replaceState(null, "", "#/");
    } catch (e) {}
    (a(), A());
  }
  function V(e, t, n) {
    const a = document.getElementById(t);
    if (!a || !window.LanShuFeed) return;
    const o = window.LanShuFeed.validateAndResolveStockInput(e, s.data.watchlist);
    if (((a.style.display = "block"), !o.ok)) {
      const spkErr = n
        ? `<div style="margin-top:8px;"><button type="button" class="elder-btn voice" data-speak-safety="${encodeURIComponent("代码与名字核验冲突提醒：" + o.error)}">🔊 朗读核验结论</button></div>`
        : "";
      return (
        (a.innerHTML = `<div class="reg-card" style="border-left-color:var(--cinnabar);font-size:${n ? "1em" : "12px"};">\n<strong class="cinnabar">⚠️ 代码与名称冲突拦截：</strong>${o.error}${spkErr}\n</div>`),
        void (n && a.scrollIntoView && a.scrollIntoView({ behavior: "smooth", block: "nearest" }))
      );
    }
    const i = o.regulatory,
      r = o.disambiguation,
      c = s.data.watchlist.find((e) => e.code === o.code),
      d = [];
    (o.redirectNotice && d.push(`<div class="cinnabar"><strong>• 号段自动纠偏：</strong>${o.redirectNotice}</div>`),
      o.formerNameNotice && d.push(`<div class="cinnabar"><strong>• 戴帽更名核验：</strong>${o.formerNameNotice}</div>`),
      i
        ? (d.push(`<div><strong>• 法定监管状态：</strong><span class="cinnabar" style="font-weight:700;">${i.regBadge}</span>（关键公告日：${i.eventDate}，日涨跌幅限制：±${i.dailyLimitPct}%）</div>`),
          d.push(`<div><strong>• 公告核心事实：</strong>${n ? i.elderPlain : i.summary}</div>`),
          n || d.push(`<div class="muted"><strong>• 误判防线：</strong>${i.pitfall}</div>`))
        : r
          ? d.push(`<div><strong>• 代码精确核对通过：</strong><strong>${r.code} = ${r.name}</strong>（${REG_DAY} 收盘 ${l(r.close1208)}元，${r.guardNote}）</div>`)
          : c
            ? d.push(`<div><strong>• 观察池正常标的：</strong><strong>${c.code} = ${c.name}</strong>（${c.sw_industry}，当前未检索到立案或ST风险警示）。</div>`)
            : d.push(`<div><strong>• 代码格式有效：</strong>${o.code}（不在近期立案/易混黑名单中，请确认证券简称后再交易）。</div>`));
    const plainSpk = d.map((x) => x.replace(/<[^>]+>/g, "")).join("。"),
      spkBtn = n ? `<div style="margin-top:10px;"><button type="button" class="elder-btn voice" data-speak-safety="${encodeURIComponent(plainSpk)}">🔊 朗读核验结论</button></div>` : "";
    ((a.innerHTML = `<div class="reg-card ${i && "danger" === i.regLevel ? "" : "pair"}" style="font-size:${n ? "0.95em" : "12px"};">${d.join("")}${spkBtn}</div>`),
      n && a.scrollIntoView && a.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }
  function U() {
    const e = document.getElementById("scrIndustry"),
      t = Array.from(new Set(s.data.watchlist.map((e) => e.sw_industry)));
    e.innerHTML = `<option value="ALL">全部 ${t.length} 行业</option>` + t.map((e) => `<option value="${e}">${e}</option>`).join("");
  }
  function W() {
    try {
      const e = new Date(),
        t = new Intl.DateTimeFormat("zh-CN", {
          timeZone: "Asia/Shanghai",
          hour12: !1,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(e),
        n = 100 * parseInt(t.slice(0, 2), 10) + parseInt(t.slice(3, 5), 10),
        s = (n >= 930 && n <= 1130) || (n >= 1300 && n <= 1500) ? "交易中" : n > 1130 && n < 1300 ? "午休" : "休市";
      document.getElementById("beijingClock").textContent = `北京 ${t} · ${s}`;
    } catch (e) {}
  }
  function J(e) {
    const t = String(e || "").trim();
    if (!t) return void i("请输入或选择一条待测试的快讯文本。");
    s.savedLiveFlashes || (s.savedLiveFlashes = s.rawFlashes.slice());
    const n = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour12: !1, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date()),
      a = "sim_" + Date.now();
    ((s.rawFlashes = [{ id: a, time: n, date: bjDay(), source: "对抗实测注入", important: !0, content: t, url: "https://www.jin10.com/" }]),
      s.openEvidenceIds.add(a),
      (s.newsProvider = "对抗压力实测模式（单样本零混入）"),
      (s.newsFilter = "all"),
      document.querySelectorAll("#newsFilterPills .f-pill").forEach((e) => e.classList.toggle("active", "all" === e.getAttribute("data-nf"))),
      q("viewNews"),
      A(),
      i("已注入对抗样本并自动展开「匹配证据链」（旧种子0混入，可核验情绪温度与排斥词）。"));
  }
  function Q() {
    ("ink" === document.documentElement.getAttribute("data-theme") && (document.getElementById("btnTheme").textContent = "典藏纸本"),
      "intl" === document.documentElement.getAttribute("data-polarity") && (document.getElementById("btnPolarity").textContent = "绿涨红跌"),
      (function () {
        Object.keys(t).forEach((seedKey) => {
          const n = t[seedKey],
            e = (n && n.sym && SYMS.stateKeyOf(n.sym)) || seedKey,
            a = window.LanShuFeed && window.LanShuFeed.calcBoardLimits ? window.LanShuFeed.calcBoardLimits(e, n.name, n.prevClose) : { limitUp: null, limitDown: null },
            o = !isIdxKey(e) && n.vol > 0 && n.amountYi > 0 ? +((1e8 * n.amountYi) / (100 * n.vol)).toFixed(2) : +((n.open + n.high + n.low + n.price) / 4).toFixed(2),
            i = o >= 0.96 * n.low && o <= 1.04 * n.high ? o : +((n.high + n.low + n.price) / 3).toFixed(2);
          s.liveQuotes[e] = Object.assign({}, n, {
            avgPx: i,
            amplitude: n.prevClose > 0 ? +(((n.high - n.low) / n.prevClose) * 100).toFixed(2) : 0,
            outerVol: 0,
            innerVol: 0,
            volRatio: null,
            limitUp: a.limitUp,
            limitDown: a.limitDown,
            committeeDiff: null,
            committeeRatio: null,
            bids: [],
            asks: [],
            hasLiveL1: !1,
            ticks: [],
            isSeed: !0,
          });
        });
        const e = (e, t, n) => {
          if (!e || !e.length) return;
          if (t && e[e.length - 1].d < SEED_DAY)
            e.push({ d: SEED_DAY, o: t.open, h: t.high, l: t.low, c: t.price, v: t.vol > 0 ? t.vol : 0, ma5: null, ma10: null, ma20: null, ma50: null, ma60: null });
          else if (t && SEED_DAY === e[e.length - 1].d) {
            const n = e[e.length - 1];
            ((n.c = t.price), (n.h = Math.max(n.h, t.high)), (n.l = Math.min(n.l, t.low)));
          }
          g(e, n);
        };
        (IDX_KEYS.forEach((t) => {
          e(idxBarsOf(t), s.liveQuotes[t], !0);
        }),
          Object.keys(s.data.stock_bars).forEach((t) => {
            e(s.data.stock_bars[t], s.liveQuotes[t], !1);
          }),
          Object.keys(n).forEach((e) => {
            const t = n[e];
            if (!t || !Array.isArray(t.pts) || t.pts.length < 2) return;
            const i = [];
            for (let e = 0; e < t.pts.length - 1; e++) {
              const [n, s] = t.pts[e],
                [a, o] = t.pts[e + 1],
                l = "11:30" === n ? 1 : 5;
              for (let e = 0; e < l; e++) {
                const t = +(s + (e / l) * (o - s)).toFixed(2),
                  [a, r] = n.split(":").map(Number),
                  c = 60 * a + r + ("11:30" === n ? 0 : e),
                  d = String(Math.floor(c / 60)).padStart(2, "0"),
                  m = String(c % 60).padStart(2, "0");
                i.push({ t: `${d}:${m}`, px: t });
              }
            }
            const l = t.pts[t.pts.length - 1];
            i.push({ t: l[0], px: +l[1].toFixed(2) });
            let d = t.prevClose;
            const u = i.map((e) => {
              const n = e.px > d ? 1 : e.px < d ? -1 : 0;
              return ((d = e.px), { t: e.t, px: e.px, vwap: null, vol: 0, dir: n });
            });
            s.minuteCache[e] = { date: t.date + " 收盘快照 · 仅价格", prevClose: t.prevClose, points: u, live: !1, noVolume: !0 };
          }));
      })(),
      U(),
      (function () {
        (!(function () {
          const ps = document.getElementById("pollRateSelect");
          ps && (ps.value = String(s.pollMs));
        })(),
          document.getElementById("btnManualSync").addEventListener("click", () => F(!0)),
          document.getElementById("pollRateSelect").addEventListener("change", (e) => {
            const v = parseInt(e.target.value, 10);
            ((s.pollMs = Number.isFinite(v) ? v : 0), a(), P());
          }),
          document.getElementById("btnTheme").addEventListener("click", function () {
            const e = "ink" === document.documentElement.getAttribute("data-theme") ? "paper" : "ink";
            (document.documentElement.setAttribute("data-theme", e), (this.textContent = "ink" === e ? "典藏纸本" : "夜读墨本"), a(), A());
          }),
          document.getElementById("btnPolarity").addEventListener("click", function () {
            const e = "intl" === document.documentElement.getAttribute("data-polarity") ? "cn" : "intl";
            (document.documentElement.setAttribute("data-polarity", e), (this.textContent = "intl" === e ? "绿涨红跌" : "红涨绿跌"), a(), A());
          }),
          document.getElementById("btnElderMode").addEventListener("click", () => z(!0)),
          document.getElementById("btnExitElder").addEventListener("click", () => z(!1)),
          document.getElementById("btnElderFontToggle").addEventListener("click", function () {
            ((s.elderFontXxl = !s.elderFontXxl), (this.textContent = s.elderFontXxl ? "字号：特大(24px)" : "字号：标准大字(20px)"), this.blur(), M(x()));
          }),
          document.getElementById("elderNavTabs").addEventListener("click", (e) => {
            const t = e.target.closest("[data-etab]");
            if (t) {
              ((s.elderTab = t.getAttribute("data-etab")), document.querySelectorAll("#elderNavTabs .elder-tab").forEach((e) => e.classList.toggle("active", e === t)));
              const sec = document.getElementById(s.elderTab);
              (sec && sec.scrollIntoView({ behavior: "smooth", block: "start" }), t.blur());
            }
          }),
          (function () {
            let ancTimer = null;
            const flashAnchor = () => {
                const el = document.getElementById("elderReadAnchor");
                el && (el.classList.add("show"), clearTimeout(ancTimer), (ancTimer = setTimeout(() => el.classList.remove("show"), 1450)));
              },
              updProg = () => {
                if (!s.elderMode) return;
                const pEl = document.getElementById("elderScrollProgress");
                if (!pEl) return;
                const step = Math.max(300, window.innerHeight - 90),
                  tot = Math.max(1, Math.ceil((document.documentElement.scrollHeight - 90) / step)),
                  cur = Math.min(tot, Math.floor(window.scrollY / step) + 1);
                pEl.textContent = `第 ${cur}/${tot} 屏`;
              };
            window.addEventListener("scroll", updProg, { passive: !0 });
            const bUp = document.getElementById("btnElderPageUp"),
              bDn = document.getElementById("btnElderPageDown"),
              bTop = document.getElementById("btnElderScrollTop");
            (bUp &&
              bUp.addEventListener("click", function () {
                const st = Math.max(240, Math.round(0.72 * (window.innerHeight - 90)));
                (window.scrollBy({ top: -st, behavior: "smooth" }), this.blur());
              }),
              bDn &&
                bDn.addEventListener("click", function () {
                  const st = Math.max(240, Math.round(0.72 * (window.innerHeight - 90)));
                  (window.scrollBy({ top: st, behavior: "smooth" }), flashAnchor(), this.blur());
                }),
              bTop &&
                bTop.addEventListener("click", function () {
                  (window.scrollTo({ top: 0, behavior: "smooth" }), this.blur());
                }));
          })(),
          document.getElementById("btnElderSpeakAll").addEventListener("click", () => {
            if (s.elderSpeaking && "speechSynthesis" in window)
              return (window.speechSynthesis.cancel(), (s.elderSpeaking = !1), void (document.getElementById("btnElderSpeakAll").textContent = "🔊 朗读今日大事"));
            const e = x(),
              holdLines =
                s.holdings
                  .map((h) => {
                    const st = e.stocks.find((k) => k.code === h.code),
                      px = st ? st.px : h.cost,
                      pct = st ? st.ret1 : 0;
                    return `${h.name}${h.shares}股，现价${l(px)}元，${pct >= 0 ? "上涨" : "下跌"}百分之${Math.abs(pct).toFixed(2)}`;
                  })
                  .join("；") || "当前暂无持仓",
              leadNow = (() => {
                try {
                  return window.GuanChaoKernel && window.GuanChaoKernel.leadFor ? window.GuanChaoKernel.leadFor() : null;
                } catch (err) {
                  return null;
                }
              })(),
              leadSay = leadNow && "OK" === leadNow.status ? `隔夜外盘：${leadNow.label}。` : "隔夜外盘今晚未核验，不给方向。";
            I(
              `观潮今日盘面简报。上证指数 ${e.simSseClose} 点，${e.simSseRet1 >= 0 ? "涨" : "跌"}百分之 ${Math.abs(e.simSseRet1).toFixed(2)}，${e.gateOpen ? "大盘没有破位" : "大盘偏弱，今天不加仓"}。${leadSay}家庭持仓：${holdLines}。避坑提醒：直播间和短视频里推荐的小盘连板股一律不碰，戴 ST 帽子或被立案调查的股票一律不碰。`,
            );
          }),
          document.getElementById("elderNewsList").addEventListener("click", (e) => {
            const t = e.target.closest("[data-elder-speak]");
            t && I(decodeURIComponent(t.getAttribute("data-elder-speak")));
          }),
          document.getElementById("btnElderSafetyCheck").addEventListener("click", () => {
            V(document.getElementById("inpElderSafetyCheck").value, "elderSafetyResult", !0);
          }),
          document.getElementById("inpElderSafetyCheck").addEventListener("keydown", (e) => {
            "Enter" === e.key && V(e.target.value, "elderSafetyResult", !0);
          }),
          (function () {
            const pr = document.getElementById("elderPresetRow"),
              sr = document.getElementById("elderSafetyResult"),
              reg = (window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER) || {};
            pr &&
              pr.insertAdjacentHTML(
                "beforeend",
                Object.keys(reg)
                  .slice(0, 4)
                  .map((k) => `<button type="button" class="elder-preset-chip" data-epreset="${escH(reg[k].code)}">查 ${escH(reg[k].name)}</button>`)
                  .join(""),
              );
            (pr &&
              pr.addEventListener("click", (e) => {
                const b = e.target.closest("[data-epreset]");
                if (!b) return;
                const val = b.getAttribute("data-epreset"),
                  inp = document.getElementById("inpElderSafetyCheck");
                (inp && (inp.value = val), V(val, "elderSafetyResult", !0), b.blur());
              }),
              sr &&
                sr.addEventListener("click", (e) => {
                  const b = e.target.closest("[data-speak-safety]");
                  b && I(decodeURIComponent(b.getAttribute("data-speak-safety")));
                }));
          })(),
          document.getElementById("jin10HeadlineBtn").addEventListener("click", () => q("viewNews")),
          document.getElementById("btnRefreshNewsTop").addEventListener("click", () => R(!0)),
          document.getElementById("btnSyncNews").addEventListener("click", () => R(!0)),
          document.getElementById("btnJumpNewsTab").addEventListener("click", () => q("viewNews")),
          document.getElementById("btnTestSimFlash").addEventListener("click", () => {
            J(document.getElementById("inpSimFlash").value);
          }),
          document.getElementById("btnPresetNvidia").addEventListener("click", () => {
            const e = "【美股科技】英伟达盘中止跌反弹涨超2%，美联储12月议息会议前夕，华尔街多家投资银行与美银证券上调AI算力目标价。";
            ((document.getElementById("inpSimFlash").value = e), J(e));
          }),
          document.getElementById("btnPresetDelhi").addEventListener("click", () => {
            const e = "【海外快讯】印度新德里空气质量指数改善，首都圈管理委员会宣布暂停当地建筑工地停工限制令，市场情绪大跌后企稳。";
            ((document.getElementById("inpSimFlash").value = e), J(e));
          }),
          document.getElementById("btnResetFlashes").addEventListener("click", () => {
            ((s.rawFlashes = s.savedLiveFlashes && s.savedLiveFlashes.length ? s.savedLiveFlashes.slice() : []),
              (s.newsProvider = s.newsOnline ? "金十数据实时" : NEWS_OFF),
              A(),
              i(s.rawFlashes.length ? "已还原完整市场电报流。" : "快讯没接上，列表为空（未核验）。"));
          }),
          document.getElementById("rStockNewsBox").addEventListener("click", (e) => {
            e.target.closest("[data-open-news]") && q("viewNews");
          }),
          document.getElementById("newsFilterPills").addEventListener("click", (e) => {
            const t = e.target.closest("[data-nf]");
            t && ((s.newsFilter = t.getAttribute("data-nf")), document.querySelectorAll("#newsFilterPills .f-pill").forEach((e) => e.classList.toggle("active", e === t)), E(x()));
          }),
          document.getElementById("inpNewsSearch").addEventListener("input", (e) => {
            ((s.newsSearch = e.target.value.trim()), E(x()));
          }),
          document.getElementById("viewNews").addEventListener("click", (e) => {
            const t = e.target.closest("[data-ev-toggle]");
            if (t) {
              const e = String(t.getAttribute("data-ev-toggle"));
              return (s.openEvidenceIds.has(e) ? s.openEvidenceIds.delete(e) : s.openEvidenceIds.add(e), void E(x()));
            }
            const n = e.target.closest("[data-jump]");
            n && H(n.getAttribute("data-jump"));
          }),
          document.getElementById("costBasisGroup").addEventListener("click", (e) => {
            const b = e.target.closest("[data-basis]");
            b && ((s.costBasis = b.getAttribute("data-basis")), u(!0), A());
          }),
          document.getElementById("btnToggleSyncDrawer").addEventListener("click", () => {
            const dr = document.getElementById("portSettingsDrawer");
            dr && (dr.style.display = "none" === dr.style.display ? "block" : "none");
          }),
          document.getElementById("selCommRate").addEventListener("change", (e) => {
            ((s.feeConfig.commRate = parseFloat(e.target.value) || 25e-5), u(!0), A());
          }),
          document.getElementById("chkWaiveMin5").addEventListener("change", (e) => {
            ((s.feeConfig.waiveMin5 = Boolean(e.target.checked)), u(!0), A(), i(s.feeConfig.waiveMin5 ? "已开启免5计价模式（按实际佣金比例计收）。" : "已切换为标准A股5元最低佣金计价模式。"));
          }),
          (() => {
            const rcb = document.getElementById("btnRestoreConflict");
            (rcb && rcb.addEventListener("click", restoreConflictDraft), refreshConflictBtn());
          })(),
          document.getElementById("btnSettleT1All").addEventListener("click", () => {
            if (!LG) return;
            ((s.holdings = s.holdings.map((h) => LG.settleHoldingT1(h))), u(!0), A(), i("已完成模拟日终清算：所有今日新买 T+1 锁仓股已解冻转为可卖老仓。"));
          }),
          document.getElementById("btnLoadCloudPort").addEventListener("click", () => p(!0)),
          document.getElementById("btnSaveCloudPort").addEventListener("click", () => u(!1)),
          (function () {
            const bExp = document.getElementById("btnExportPortJson"),
              bTog = document.getElementById("btnToggleImportPort"),
              box = document.getElementById("portImportBox"),
              inp = document.getElementById("inpPortImportText"),
              bOk = document.getElementById("btnConfirmImportPort"),
              bCan = document.getElementById("btnCancelImportPort");
            (bExp &&
              bExp.addEventListener("click", () => {
                if (!LG || !LG.exportPortfolioSnapshot) return;
                const json = LG.exportPortfolioSnapshot({ accountKey: s.accountKey, costBasis: s.costBasis, feeConfig: s.feeConfig, holdings: s.holdings, stars: Array.from(s.stars) });
                try {
                  const blob = new Blob([json], { type: "application/json;charset=utf-8" }),
                    url = URL.createObjectURL(blob),
                    link = document.createElement("a");
                  ((link.href = url),
                    (link.download = `lanshu_portfolio_${s.accountKey}_v3.2.json`),
                    document.body.appendChild(link),
                    link.click(),
                    document.body.removeChild(link),
                    setTimeout(() => URL.revokeObjectURL(url), 1e3));
                } catch (e) {}
                (box && (box.style.display = "block"), inp && (inp.value = json), i("已导出 v3.2 双口径分笔对账 JSON（同步填入下方文本框便于复制备份）。"));
              }),
              bTog &&
                bTog.addEventListener("click", () => {
                  box && (box.style.display = "none" === box.style.display ? "block" : "none");
                }),
              bCan &&
                bCan.addEventListener("click", () => {
                  box && (box.style.display = "none");
                }),
              bOk &&
                bOk.addEventListener("click", () => {
                  if (!LG || !LG.parsePortfolioImport || !inp) return;
                  try {
                    const res = LG.parsePortfolioImport(inp.value);
                    (res.holdings.forEach((nh) => {
                      if (!s.data.watchlist.some((w) => w.code === nh.code)) {
                        const added = D(nh.code);
                        added && nh.name === nh.code && (nh.name = added.name);
                      } else {
                        const w = s.data.watchlist.find((w) => w.code === nh.code);
                        w && nh.name === nh.code && (nh.name = w.name);
                      }
                    }),
                      (s.holdings = res.holdings),
                      res.costBasis && (s.costBasis = res.costBasis),
                      res.feeConfig && (s.feeConfig = Object.assign(s.feeConfig, res.feeConfig)),
                      res.stars && res.stars.length && (s.stars = new Set(res.stars)),
                      box && (box.style.display = "none"),
                      u(!0),
                      A(),
                      i(`已成功导入并校准 ${res.holdings.length} 只持仓（格式：${res.format.toUpperCase()}，已自动同步云端）。`));
                  } catch (err) {
                    i(`导入校验未通过：${err && err.message ? err.message : err}`);
                  }
                }));
          })(),
          document.getElementById("portfolioTableBody").addEventListener("change", (e) => {
            const t = e.target.getAttribute("data-edit-shares");
            if (t) {
              const idx = s.holdings.findIndex((x) => x.code === t);
              if (idx >= 0) {
                const nv = Math.max(0, parseInt(e.target.value, 10) || 0);
                ((s.holdings[idx] = LG ? LG.calibrateHoldingManual(s.holdings[idx], { newShares: nv }) : Object.assign(s.holdings[idx], { shares: nv })),
                  u(!0),
                  A(),
                  i(`已校准 ${s.holdings[idx].name} 股数为 ${nv} 股（自动保存同步）。`));
              }
              return;
            }
            const n = e.target.getAttribute("data-edit-cost");
            if (n) {
              const idx = s.holdings.findIndex((x) => x.code === n);
              if (idx >= 0) {
                const nv = parseFloat(e.target.value);
                Number.isFinite(nv) &&
                  nv >= 0 &&
                  ((s.holdings[idx] = LG ? LG.calibrateHoldingManual(s.holdings[idx], { newCostYuan: +nv.toFixed(2) }) : Object.assign(s.holdings[idx], { cost: +nv.toFixed(2) })),
                  u(!0),
                  A(),
                  i(`已对齐券商成本均价：${s.holdings[idx].name} ${l(nv)} 元（自动保存同步）。`));
              }
            }
          }),
          document.getElementById("portfolioTableBody").addEventListener("click", (e) => {
            const simBtn = e.target.closest("[data-sim-open]");
            if (simBtn) {
              const code = simBtn.getAttribute("data-sim-open"),
                md = simBtn.getAttribute("data-sim-mode") || "BUY",
                sim = x(),
                st = sim.stocks.find((k) => k.code === code),
                hd = s.holdings.find((k) => k.code === code);
              s.simDrawer = { open: !0, code: code, mode: md };
              const pI = document.getElementById("inpSimPrice"),
                qI = document.getElementById("inpSimShares");
              if (pI && st) pI.value = st.px.toFixed(2);
              if (qI && hd) {
                const pf = LG ? LG.getBoardProfile(code, hd.name, Boolean(st && st.isStStock)) : { minBuyQty: 100 };
                qI.value = "SELL" === md ? String(Math.max(0, hd.availableShares !== undefined ? hd.availableShares : hd.shares)) : String(Math.max(300, pf.minBuyQty));
              }
              return void renderSimDrawer(sim);
            }
            const t = e.target.closest("[data-del-hold]");
            if (t) {
              const e = t.getAttribute("data-del-hold");
              return (
                (s.holdings = s.holdings.filter((t) => t.code !== e)),
                0 === s.holdings.length && (s.confirmEmptyOnce = !0),
                s.simDrawer.code === e && (s.simDrawer.open = !1),
                u(!0),
                A(),
                void i(`已从记忆持仓移除 ${e}。`)
              );
            }
            const n = e.target.closest("[data-jump]");
            n && H(n.getAttribute("data-jump"));
          }),
          document.getElementById("simDrawerModeTabs").addEventListener("click", (e) => {
            const b = e.target.closest("[data-smode]");
            if (b) {
              s.simDrawer.mode = b.getAttribute("data-smode");
              const qI = document.getElementById("inpSimShares"),
                hd = s.holdings.find((k) => k.code === s.simDrawer.code);
              (qI &&
                hd &&
                ("SELL" === s.simDrawer.mode ? (qI.value = String(Math.max(0, hd.availableShares !== undefined ? hd.availableShares : hd.shares))) : "BUY" === s.simDrawer.mode && (qI.value = "300")),
                renderSimDrawer(x()));
            }
          }),
          document.getElementById("btnCloseSimDrawer").addEventListener("click", () => {
            ((s.simDrawer.open = !1), renderSimDrawer(x()));
          }),
          document.getElementById("inpSimPrice").addEventListener("input", () => renderSimDrawer(x())),
          document.getElementById("inpSimShares").addEventListener("input", () => renderSimDrawer(x())),
          document.getElementById("simQuickQtyChips").addEventListener("click", (e) => {
            const b = e.target.closest("[data-qchip]");
            if (!b) return;
            const v = b.getAttribute("data-qchip"),
              hd = s.holdings.find((k) => k.code === s.simDrawer.code),
              qI = document.getElementById("inpSimShares");
            if (!qI || !hd) return;
            const avail = hd.availableShares !== undefined ? hd.availableShares : hd.shares;
            if ("all" === v) ((s.simDrawer.mode = "SELL"), (qI.value = String(avail)));
            else if ("half" === v) {
              s.simDrawer.mode = "SELL";
              const pf = LG ? LG.getBoardProfile(hd.code, hd.name, !1) : { buyStep: 100, oddThreshold: 100 };
              qI.value = String(avail <= pf.oddThreshold ? avail : 1 === pf.buyStep ? Math.max(pf.oddThreshold, Math.floor(avail / 2)) : Math.max(100, 100 * Math.floor(avail / 200)));
            } else qI.value = v;
            renderSimDrawer(x());
          }),
          document.getElementById("btnConfirmSimTrade").addEventListener("click", () => {
            if (!LG) return;
            const idx = s.holdings.findIndex((k) => k.code === s.simDrawer.code);
            if (idx < 0) return;
            const sim = x(),
              h = LG.normalizeHoldingRecord(s.holdings[idx]),
              st = sim.stocks.find((k) => k.code === h.code),
              lq = s.liveQuotes[h.code],
              px = st ? st.px : lq ? lq.price : h.cost || 10,
              ret1 = st ? st.ret1 : lq ? lq.pct : 0,
              prevClose = -100 !== ret1 ? +(px / (1 + ret1 / 100)).toFixed(2) : px,
              prof = LG.getBoardProfile(h.code, h.name, Boolean(st && st.isStStock)),
              pI = document.getElementById("inpSimPrice"),
              qI = document.getElementById("inpSimShares"),
              vr = LG.validateOrder({
                side: s.simDrawer.mode,
                code: h.code,
                name: h.name,
                isSt: prof.isSt,
                priceInput: pI.value,
                shares: parseInt(qI.value, 10) || 0,
                prevCloseCents: LG.yuanToCents(prevClose),
                refPriceCents: LG.yuanToCents(px),
                availableShares: h.availableShares,
                lockedBuyShares: h.lockedBuyShares,
                feeConfig: s.feeConfig,
              });
            if (!vr.ok) return void i(vr.errors[0]);
            const res = LG.applyTradeToHolding(h, { side: s.simDrawer.mode, priceCents: vr.priceCents, shares: vr.shares, feeConfig: s.feeConfig });
            ((s.holdings[idx] = res.holding),
              u(!0),
              A(),
              i(
                `模拟撮合成功：${"BUY" === s.simDrawer.mode ? "买入" : "卖出"} ${h.name} ${vr.shares}股 @ ${LG.centsToYuanStr(vr.priceCents)}元（税费¥${LG.centsToYuanStr(res.fees.totalFeeCents)}，已自动同步）。`,
              ));
          }),
          document.getElementById("btnAddHolding").addEventListener("click", async () => {
            const e = document.getElementById("inpPortCode").value.trim(),
              t = parseInt(document.getElementById("inpPortShares").value, 10),
              n = parseFloat(document.getElementById("inpPortCost").value);
            if (!e || !Number.isFinite(t) || t <= 0) return void i("请填写正确的证券代码/简称与大于 0 的持股数。");
            const a = await resolveInputWithRemoteFallback(e);
            if (!a || !a.ok || a.isIndex) return void i((a && a.error) || "持仓仅支持个股或场内 ETF，请输入正确代码或简称。");
            let o = s.data.watchlist.find((e) => e.code === a.code);
            if (!o) o = await j(a.code, null, { silent: !0 });
            o || (o = D(a.code));
            const liveQ = s.liveQuotes[a.code],
              lPx = liveQ && liveQ.price > 0 ? liveQ.price : o && o.close_1207 > 0 ? o.close_1207 : 10,
              rPx = Number.isFinite(n) && n > 0 ? +n.toFixed(2) : lPx,
              cName = (o && o.name) || a.canonicalName || a.code,
              d = s.holdings.findIndex((e) => e.code === a.code),
              rec = LG
                ? LG.calibrateHoldingManual({ code: a.code, name: cName, shares: t, cost: rPx, lots: [] }, { newShares: t, newCostYuan: rPx, note: `接入记忆底仓 ${t} 股 @ ${rPx.toFixed(2)} 元` })
                : { code: a.code, name: cName, shares: t, cost: rPx, note: "用户记忆持仓" };
            (d >= 0 ? (s.holdings[d] = rec) : s.holdings.push(rec),
              (document.getElementById("inpPortCode").value = ""),
              (document.getElementById("inpPortShares").value = ""),
              (document.getElementById("inpPortCost").value = ""),
              u(!0),
              A(),
              i(`已记入记忆持仓：${cName}(${a.code}) ${t}股 @ ${rPx.toFixed(2)}元（自动同步）。`));
          }),
          document.getElementById("btnRunRegCheck").addEventListener("click", () => {
            V(document.getElementById("inpRegCheck").value, "regCheckResultBox", !1);
          }),
          document.getElementById("inpRegCheck").addEventListener("keydown", (e) => {
            "Enter" === e.key && V(e.target.value, "regCheckResultBox", !1);
          }),
          document.getElementById("regLedgerGrid").addEventListener("click", (e) => {
            const t = e.target.closest("[data-audit-import]");
            t && j(t.getAttribute("data-audit-import"), null);
          }),
          document.getElementById("indexTape").addEventListener("click", (e) => {
            const t = e.target.closest("[data-idx]");
            t && H(t.getAttribute("data-idx"));
          }),
          document.getElementById("btnBackSse").addEventListener("click", () => H(SSE)),
          (function () {
            const sel = document.getElementById("selQuickIndex");
            sel &&
              sel.addEventListener("change", () => {
                sel.value && H(sel.value);
              });
          })(),
          document.getElementById("btnAddStock").addEventListener("click", O),
          document.getElementById("inpAddCode").addEventListener("keydown", (e) => {
            "Enter" === e.key && O();
          }),
          document.getElementById("inpFilterSearch").addEventListener("input", (e) => {
            ((s.wlSearch = e.target.value.trim()), b(x()));
          }),
          document.getElementById("wlFilterPills").addEventListener("click", (e) => {
            const t = e.target.closest("[data-f]");
            t && ((s.wlFilter = t.getAttribute("data-f")), document.querySelectorAll("#wlFilterPills .f-pill").forEach((e) => e.classList.toggle("active", e === t)), b(x()));
          }),
          document.getElementById("watchlistContainer").addEventListener("click", (e) => {
            const t = e.target.closest("[data-star]");
            if (t) {
              e.stopPropagation();
              const n = t.getAttribute("data-star");
              return (s.stars.has(n) ? s.stars.delete(n) : s.stars.add(n), u(!0), void b(x()));
            }
            const n = e.target.closest("[data-code]");
            n && H(n.getAttribute("data-code"));
          }),
          document.getElementById("centerTabs").addEventListener("click", (e) => {
            const t = e.target.closest("[data-view]");
            t && q(t.getAttribute("data-view"));
          }),
          document.getElementById("chartModeGroup").addEventListener("click", (e) => {
            const t = e.target.closest("[data-cmode]");
            t &&
              ((s.chartMode = t.getAttribute("data-cmode")),
              (s.hoverPos = null),
              document.querySelectorAll("#chartModeGroup .seg-btn").forEach((e) => e.classList.toggle("active", e === t)),
              "minute" === s.chartMode &&
                window.LanShuFeed &&
                window.LanShuFeed.fetchIntradayMinute(s.activeCode)
                  .then((e) => {
                    e && e.points && e.points.length && ((s.minuteCache[s.activeCode] = e), B(x()));
                  })
                  .catch(() => {}),
              B(x()));
          }),
          document.getElementById("tfGroup").addEventListener("click", (e) => {
            const t = e.target.closest("[data-tf]");
            t &&
              ((s.timeframe = parseInt(t.getAttribute("data-tf"), 10) || 75),
              (s.viewRightOffset = 0),
              document.querySelectorAll("#tfGroup .seg-btn").forEach((e) => e.classList.toggle("active", e === t)),
              B(x()));
          }),
          document.getElementById("togMA").addEventListener("click", function () {
            ((s.showMA = !s.showMA), this.classList.toggle("on", s.showMA), B(x()));
          }),
          document.getElementById("togAnchor").addEventListener("click", function () {
            ((s.showAnchor = !s.showAnchor), this.classList.toggle("on", s.showAnchor), B(x()));
          }),
          document.getElementById("togChip").addEventListener("click", function () {
            ((s.showChip = !s.showChip), this.classList.toggle("on", s.showChip), B(x()));
          }),
          document.getElementById("togVol").addEventListener("click", function () {
            ((s.showVol = !s.showVol), this.classList.toggle("on", s.showVol), B(x()));
          }),
          document.getElementById("subIndGroup").addEventListener("click", (e) => {
            const t = e.target.closest("[data-sub]");
            t && ((s.subInd = t.getAttribute("data-sub")), document.querySelectorAll("#subIndGroup .seg-btn").forEach((e) => e.classList.toggle("active", e === t)), B(x()));
          }));
        const e = document.getElementById("mainCanvas"),
          t = (t, n) => {
            const a = e.getBoundingClientRect();
            ((s.hoverPos = { x: t - a.left, y: n - a.top }), B(x()));
          };
        (e.addEventListener("mousemove", (e) => t(e.clientX, e.clientY)),
          e.addEventListener(
            "touchstart",
            (e) => {
              e.touches && e.touches[0] && t(e.touches[0].clientX, e.touches[0].clientY);
            },
            { passive: !0 },
          ),
          e.addEventListener(
            "touchmove",
            (e) => {
              e.touches && e.touches[0] && t(e.touches[0].clientX, e.touches[0].clientY);
            },
            { passive: !0 },
          ),
          e.addEventListener("mouseleave", () => {
            ((s.hoverPos = null), B(x()));
          }),
          (function () {
            const e = document.getElementById("tipModeGroup"),
              t = () => e && e.querySelectorAll("[data-tip]").forEach((e) => e.classList.toggle("active", e.getAttribute("data-tip") === s.tipMode));
            (t(),
              e &&
                e.addEventListener("click", (e) => {
                  const n = e.target.closest("[data-tip]");
                  n && ((s.tipMode = GCC.saveTipMode(n.getAttribute("data-tip"))), t(), B(x()));
                }));
            const n = (e) => {
              s.altDown !== e && ((s.altDown = e), "alt" === s.tipMode && s.hoverPos && B(x()));
            };
            (window.addEventListener("keydown", (e) => {
              "Alt" === e.key && ("alt" === s.tipMode && e.preventDefault(), n(!0));
            }),
              window.addEventListener("keyup", (e) => {
                "Alt" === e.key && n(!1);
              }),
              window.addEventListener("blur", () => n(!1)));
          })(),
          document.getElementById("alertList").addEventListener("click", (e) => {
            const t = e.target.closest("[data-jump]");
            t && H(t.getAttribute("data-jump"));
          }),
          document.getElementById("screenerBody").addEventListener("click", (e) => {
            const t = e.target.closest("[data-jump]");
            t && H(t.getAttribute("data-jump"));
          }),
          document.getElementById("tradesBody").addEventListener("click", (e) => {
            const t = e.target.closest("[data-jump]");
            t && H(t.getAttribute("data-jump"));
          }),
          document.getElementById("scrIndustry").addEventListener("change", (e) => {
            ((s.scrIndustry = e.target.value), C(x()));
          }),
          document.getElementById("scrSort").addEventListener("change", (e) => {
            ((s.scrSort = e.target.value), C(x()));
          }));
        const n = document.getElementById("stressSlider");
        (n.addEventListener("input", () => {
          ((s.shockPct = parseFloat(n.value) || 0), A());
        }),
          document.querySelectorAll("[data-sh]").forEach((e) => {
            e.addEventListener("click", () => {
              ((s.shockPct = parseFloat(e.getAttribute("data-sh")) || 0), (n.value = s.shockPct.toFixed(1)), A());
            });
          }),
          document.getElementById("btnCopyBrief").addEventListener("click", () => {
            const e = x(),
              t =
                e.stocks
                  .filter((e) => e.allSix)
                  .map((e) => `${e.name}(${l(e.px)}/RSI14 ${l(e.rsi14, 1)})`)
                  .join("、") || "无",
              n = s.holdings
                .map((t) => {
                  const n = e.stocks.find((e) => e.code === t.code);
                  return `${t.name}(${t.shares}股/${n ? l(n.px) : "--"})`;
                })
                .join("、"),
              a = `【澜枢v3.2核验简报】上证 ${r(e.simSseClose)}(${c(e.simSseRet1)})，${e.regimeShort}；6/6新买点：${t}；记忆持仓：${n}。数据源：${s.feedProvider}(${s.lastSyncStr})。`;
            if (navigator.clipboard && navigator.clipboard.writeText)
              navigator.clipboard
                .writeText(a)
                .then(() => i("澜枢v3.2盯盘与记忆持仓简报已复制。"))
                .catch(() => i("复制失败"));
            else {
              const e = document.createElement("textarea");
              ((e.value = a), document.body.appendChild(e), e.select());
              try {
                (document.execCommand("copy"), i("澜枢v3.2盯盘与记忆持仓简报已复制。"));
              } catch (e) {}
              document.body.removeChild(e);
            }
          }),
          document.getElementById("mobileNav").addEventListener("click", (e) => {
            const t = e.target.closest("[data-mob]");
            if (!t) return;
            const n = t.getAttribute("data-mob");
            (document.querySelectorAll("#mobileNav button").forEach((e) => e.classList.toggle("active", e === t)),
              document.querySelectorAll(".pane").forEach((e) => e.classList.toggle("mob-active", e.id === n)),
              "paneCenter" === n && requestAnimationFrame(() => B(x())));
          }),
          (window.__LANSHU_ZOOM_CHART__ = function (dir, clientX) {
            const curData = x(),
              isIdx = isIdxKey(s.activeCode);
            let totalLen = (isIdx ? idxBarsOf(s.activeCode) : s.data.stock_bars[s.activeCode] || []).length;
            const cKey = `${s.activeCode}_${s.kPeriod}_${s.kAdj}`;
            if (s.periodBarsCache[cKey] && s.periodBarsCache[cKey].length) totalLen = s.periodBarsCache[cKey].length;
            else if (("week" === s.kPeriod || "month" === s.kPeriod) && window.MacroAuctionEngine) {
              const rawB = isIdx ? idxBarsOf(s.activeCode) : s.data.stock_bars[s.activeCode] || [];
              totalLen = window.MacroAuctionEngine.aggregateBars(rawB, s.kPeriod).length;
            }
            if ("reset" === dir) {
              s.timeframe = 75;
              s.viewRightOffset = 0;
              B(curData);
              return;
            }
            const oldTf = Math.min(s.timeframe, Math.max(10, totalLen)),
              newTf = "in" === dir ? Math.max(12, Math.round(oldTf * 0.8)) : Math.min(Math.max(20, totalLen), Math.round(oldTf * 1.25));
            if (typeof clientX === "number" && s.chartGeom && "kline" === s.chartGeom.mode && s.chartGeom.plotW > 0) {
              const cv = document.getElementById("mainCanvas"),
                rect = cv ? cv.getBoundingClientRect() : { left: 0 };
              const relX = (clientX - rect.left - s.chartGeom.padL) / s.chartGeom.plotW;
              if (relX >= 0 && relX <= 1) {
                const oldEnd = Math.max(10, totalLen - (s.viewRightOffset || 0)),
                  oldStart = Math.max(0, oldEnd - oldTf);
                const anchorIdx = oldStart + relX * oldTf;
                const newStart = Math.round(anchorIdx - relX * newTf),
                  newEnd = Math.min(totalLen, Math.max(newTf, newStart + newTf));
                s.viewRightOffset = Math.max(0, totalLen - newEnd);
              }
            }
            s.timeframe = newTf;
            B(curData);
          }));
        window.__LANSHU_SELECT_STOCK__ = function (code) {
          if (typeof H === "function") H(code);
        };
        const periodFetch = (c, per, adj, cnt, cb) => {
          const F = window.LanShuFeed;
          if (!F || !F.fetchPeriodBars) return cb({ ok: !1, error: "feed_unavailable" });
          F.fetchPeriodBars(c, per, adj, cnt).then(
            (r) => cb(Object.assign({ ok: !0 }, r)),
            (e) => cb({ ok: !1, error: String((e && e.message) || e) }),
          );
        };
        window.__LANSHU_ON_PERIOD_CHANGE__ = function (period, adj) {
          const code = s.activeCode || s.selectedStock;
          if (!code) return;
          s.kPeriod = period || "day";
          s.kAdj = adj || "qfq";
          s.viewRightOffset = 0;
          if ("5d" === s.kPeriod) {
            s.chartMode = "minute";
            document.querySelectorAll("#chartModeGroup .seg-btn").forEach((b) => b.classList.toggle("active", "minute" === b.getAttribute("data-cmode")));
            const build5dOffline = () => {
              delete s.minuteCache[code];
              B(x());
            };
            if (window.MacroAuctionEngine) {
              periodFetch(code, "5d", s.kAdj, 120, (res) => {
                if (res && res.ok && Array.isArray(res.days) && res.days.length) {
                  const days = res.days.slice().reverse(),
                    pts = [];
                  let prevC = 0,
                    cumV = 0,
                    cumA = 0,
                    lastP = 0;
                  days.forEach((dy, dIdx) => {
                    const dStr = String(dy.date || ""),
                      arr = Array.isArray(dy.data) ? dy.data : [];
                    if (0 === dIdx && dy.prec) prevC = parseFloat(dy.prec) || 0;
                    let dayPrevVol = 0;
                    arr.forEach((ln, idx) => {
                      const p = String(ln).trim().split(/\s+/);
                      if (p.length < 2) return;
                      const px = parseFloat(p[1]);
                      if (!Number.isFinite(px) || px <= 0) return;
                      if (!prevC) prevC = px;
                      const vTot = p.length >= 3 ? parseFloat(p[2]) || 0 : 0,
                        vDelta = 0 === idx ? vTot : Math.max(0, vTot - dayPrevVol);
                      dayPrevVol = vTot;
                      if (idx % 5 === 0 || idx === arr.length - 1) {
                        cumV += Math.max(1, vDelta);
                        cumA += px * Math.max(1, vDelta);
                        const dir = px > lastP ? 1 : px < lastP ? -1 : 0;
                        lastP = px;
                        pts.push({
                          t: `${dStr.slice(4, 6)}-${dStr.slice(6, 8)} ${p[0].slice(0, 2)}:${p[0].slice(2, 4)}`,
                          px: +px.toFixed(2),
                          vwap: +(cumA / cumV).toFixed(2),
                          vol: Math.round(vDelta),
                          dir: dir,
                        });
                      }
                    });
                  });
                  if (pts.length > 10) {
                    s.minuteCache[code] = { date: "腾讯实时五日分时", prevClose: prevC || pts[0].px, points: pts, live: !0 };
                    B(x());
                    return;
                  }
                }
                build5dOffline();
              });
            } else build5dOffline();
            return;
          }
          s.chartMode = "kline";
          document.querySelectorAll("#chartModeGroup .seg-btn").forEach((b) => b.classList.toggle("active", "kline" === b.getAttribute("data-cmode")));
          const cKey = `${code}_${s.kPeriod}_${s.kAdj}`;
          if ("day" === s.kPeriod && "qfq" === s.kAdj) {
            B(x());
            return;
          }
          if (window.MacroAuctionEngine) {
            periodFetch(code, s.kPeriod, s.kAdj, 140, (res) => {
              if (res && res.ok && Array.isArray(res.bars) && res.bars.length) {
                s.periodBarsCache[cKey] = res.bars;
                B(x());
              } else if (/^(15m|30m|60m)$/.test(s.kPeriod)) {
                const failed = s.kPeriod;
                s.kPeriod = "day";
                s.kAdj = "qfq";
                document.querySelectorAll("#periodGroup .seg-btn").forEach((b) => b.classList.toggle("active", "day" === b.getAttribute("data-period")));
                s.periodNotice = { code: code, text: failed + " 周期的真实数据暂时取不到，已切回日K", at: Date.now() };
                B(x());
              } else {
                B(x());
              }
            });
          } else B(x());
        };
        window.addEventListener("hashchange", () => {
          "#/elder" !== window.location.hash || s.elderMode || z(!0);
        });
        let o = null;
        window.addEventListener("resize", () => {
          (cancelAnimationFrame(o),
            (o = requestAnimationFrame(() => {
              (B(x()), _());
            })));
        });
      })(),
      W(),
      setInterval(W, 1e3),
      A(),
      ensureHoldingsHydrated(),
      p(!1),
      P(),
      0 === s.pollMs && F(!1),
      R(!1),
      (s.newsTimer = setInterval(() => R(!1), 3e4)),
      (s.tickerTimer = setInterval(() => {
        ((s.tickerIdx = (s.tickerIdx + 1) % 1e6), S(x()));
      }, 5500)));
  }
  function bindChartControls() {
    document.addEventListener("click", (ev) => {
      const jump = ev.target.closest("[data-jump-code]");
      if (jump && !jump.hasAttribute("data-jump-chart-mode")) return void H(jump.getAttribute("data-jump-code"));
      const open = ev.target.closest("[data-open-view]");
      if (open) return void q(open.getAttribute("data-open-view"));
      const per = ev.target.closest("[data-period]"),
        adj = ev.target.closest("[data-adj]");
      if (per || adj) {
        const hit = per || adj,
          attr = per ? "data-period" : "data-adj";
        document.querySelectorAll("[" + attr + "]").forEach((b) => b.classList.toggle("active", b === hit));
        return void window.__LANSHU_ON_PERIOD_CHANGE__(per ? per.getAttribute(attr) : s.kPeriod, adj ? adj.getAttribute(attr) : s.kAdj);
      }
      const zoom = ev.target.closest("[data-zoom]");
      zoom && window.__LANSHU_ZOOM_CHART__(zoom.getAttribute("data-zoom"));
    });
    const canvas = document.getElementById("mainCanvas");
    canvas &&
      canvas.addEventListener(
        "wheel",
        (ev) => {
          (ev.preventDefault(), window.__LANSHU_ZOOM_CHART__(ev.deltaY < 0 ? "in" : "out", ev.clientX));
        },
        { passive: !1 },
      );
  }
  function bootAll() {
    (Q(), bindChartControls(), window.GuanChaoMarketDesk && window.GuanChaoMarketDesk.renderElder());
  }
  ((window.LanShuApp = {
    calcWilderRsi: calcWilderRsi,
    buildOrderBookLevels: buildOrderBookLevels,
    getState: () => s,
    getSim: () => x(),
    switchView: q,
    jumpTo: H,
    resolveAndOpen: (qStr) => j(qStr, null, { silent: !1 }),
    addSilently: (qStr) => j(qStr, null, { silent: !0 }),
    saveAndSync: (e) => u(!1 !== e),
    rerender: () => A(),
    setElderMode: z,
    switchAccount: switchAccount,
    reloadLedger: () => p(!1),
    onVaultLocked: () => {
      lockLedger();
    },
    onUserProfileChanged: () => {
      (applyUserProfile(VAULT.account(), !0), window.GuanChaoV10 && window.GuanChaoV10.onUserProfile && window.GuanChaoV10.onUserProfile(), A());
    },
    onStockSelect: (e) => {
      "function" == typeof e && G.push(e);
    },
  }),
    "loading" === document.readyState ? document.addEventListener("DOMContentLoaded", bootAll) : bootAll());
})();
