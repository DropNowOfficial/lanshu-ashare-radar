/* 观潮 · 「账户与双舱」工作台控制器（批次三 / 四的界面接线）
 * 只做取数、拼装与渲染；所有规则计算都在各引擎里（account_risk_os / black_swan_value_os /
 * conditional_order_planner / value_anchor_engine / stress_replay_engine）。
 * 没有真实数据的地方一律显示「--」，不估、不补。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.GuanChaoV10 = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : null, function (root) {
  "use strict";
  const req = (name, file) => (root && root[name]) || (typeof require === "function" ? require(file) : null);
  const OS = req("GuanChaoAccountOS", "./account_risk_os.js");
  const VOS = req("GuanChaoValueOS", "./black_swan_value_os.js");
  const OP = req("GuanChaoOrderPlanner", "./conditional_order_planner.js");
  const VA = req("GuanChaoValueAnchor", "./value_anchor_engine.js");
  const SR = req("GuanChaoStressReplay", "./stress_replay_engine.js");

  const STATE_KEY = "guanchao_v10_state_v1";
  const DASH = "--";
  const DAY_MS = 864e5;

  // ------------------------------------------------------------------ 纯逻辑
  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  /* GC-10：实时 <5s / 今日收盘 / 超24h陈旧；没有时间戳就是「--」。 */
  function classifyFreshness(asOf, nowMs, opts) {
    const t = typeof asOf === "string" ? Date.parse(asOf) : Number(asOf);
    if (!Number.isFinite(t) || t <= 0) return { key: "none", label: DASH, tone: "muted", ageMs: null };
    const age = Math.max(0, nowMs - t);
    if (age < 5000) return { key: "live", label: "实时 <5s", tone: "ok", ageMs: age };
    if (age > DAY_MS) return { key: "stale", label: "超24h陈旧", tone: "warn", ageMs: age };
    if (opts && opts.closed) return { key: "close", label: "今日收盘", tone: "muted", ageMs: age };
    const s = Math.round(age / 1000);
    const label = s < 60 ? "延迟 " + s + " 秒" : s < 3600 ? "延迟 " + Math.round(s / 60) + " 分钟" : "延迟 " + Math.round(s / 3600) + " 小时";
    return { key: "delayed", label, tone: "muted", ageMs: age };
  }
  /* 在途敞口用的持仓行。止损价优先级：持仓上登记的 > 波段方案算出的；价值舱不带价格止损。
   * 两样都没有（价位未核验）的波段仓不按 0 元记：按内核的保守预留口径——成本下方 7%，成本没登记用现价下方 7%。
   * pxOf(code) 给现价（只认真实行情）；不给就只能按成本预留。 */
  function buildPositions(holdings, plans, pxOf) {
    const K = root && root.GuanChaoKernel ? root.GuanChaoKernel.core : null;
    const out = [];
    (Array.isArray(holdings) ? holdings : []).forEach((h) => {
      if (!h || !(Number(h.shares) > 0)) return;
      const pod = h.pod === "VALUE_CRISIS" ? "VALUE_CRISIS" : "SWING";
      const row = { code: h.code, name: h.name, pod, shares: Number(h.shares), cost: Number(h.cost), stopSource: "none" };
      if (Number.isFinite(Number(h.realizedPnlCents))) row.realizedPnlCents = Number(h.realizedPnlCents);
      if (pod === "SWING") {
        const plan = plans && plans[h.code];
        if (num(h.hardStop) > 0) ((row.hardStop = Number(h.hardStop)), (row.stopSource = "holding"));
        else if (plan && num(plan.hardStop) > 0) ((row.hardStop = Number(plan.hardStop)), (row.stopSource = "plan"));
        else if (K && K.unverifiedReserve) {
          const r = K.unverifiedReserve({ shares: row.shares, cost: h.cost, px: typeof pxOf === "function" ? pxOf(h.code) : null });
          if (r.ok) {
            row.stopBps = r.pct * 100;
            row.reserve = r.basis;
            row.stopSource = "reserve";
            if (r.basis === "px") row.cost = r.refYuan; // 成本没登记：预留的基准价换成现价，明细里照实写「现价」
          }
        }
      }
      out.push(row);
    });
    return out;
  }
  /* GC-20：今天的成交占比在近 60 日里排第几（百分位）。不足 20 个样本不出数。 */
  function crowdingPercentile(history, today) {
    const xs = (Array.isArray(history) ? history : []).filter((x) => typeof x === "number" && Number.isFinite(x));
    const v = num(today);
    if (v === null || !xs.length) return { pct: null, warn: null, sample: xs.length, text: "拥挤度 " + DASH };
    if (xs.length < 20) return { pct: null, warn: null, sample: xs.length, text: "拥挤度 " + DASH + "（样本不足 20 日）" };
    const le = xs.filter((x) => x <= v).length;
    const pct = Math.round((le / xs.length) * 100);
    return { pct, warn: pct > 90, sample: xs.length, text: "近 " + xs.length + " 日成交占比分位 " + pct + "%" + (pct > 90 ? " · 高于 90%，拥挤" : "") };
  }
  /* 拥挤度单元格文案：代理口径必须写明用的是哪只 ETF */
  function crowdingLabel(resp, nowMs) {
    const r = resp || {};
    const out = crowdingPercentile(r.shareHistory, r.shareToday);
    // 最后一根是北京时间当天、且还没到 15:05：这是盘中的半天数，和历史上的全天数不完全可比
    out.intraday = false;
    if (Number.isFinite(nowMs) && typeof r.lastDate === "string") {
      const bj = new Date(nowMs + 8 * 3600 * 1000);
      out.intraday = bj.toISOString().slice(0, 10) === r.lastDate && bj.getUTCHours() * 60 + bj.getUTCMinutes() < 15 * 60 + 5;
    }
    if (r.mode === "etf_proxy") {
      const p = r.proxy || {};
      const code = String(p.symbol || "").replace(/^[a-z]{2}/, "");
      out.proxy = p;
      out.text += "（ETF 口径：" + (p.nameVerified && p.name ? p.name + " " : "") + code + (p.nameVerified ? "" : "，名称未核对") + "）";
    }
    if (out.intraday && out.pct !== null) out.text += " · 盘中数，收盘后才算数";
    return out;
  }
  function crowdingError(err) {
    const e = String(err && err.message ? err.message : err || "");
    const why = e === "no_proxy_for_board" ? "没有对应的行业 ETF 可代理" : e === "proxy_name_mismatch" ? "ETF 名称对不上，未出数" : e === "proxy_name_unverified" ? "行情没带 ETF 简称，无法核对，未出数" : "取数失败";
    return { pct: null, warn: null, text: "拥挤度 " + DASH + "（" + why + "）" };
  }
  /* 冲突草稿恢复：只换会上云的三样（档案、价值契约、底盘登记），本地手填项不动 */
  function restoreDraft(st, draft) {
    const out = Object.assign({}, st);
    const d = draft && typeof draft === "object" ? draft : null;
    if (!d) return out;
    if (d.profile && typeof d.profile === "object") out.profile = OS.normalizeProfile(Object.assign({}, st.profile, d.profile));
    if (Array.isArray(d.valueContracts)) out.valueContracts = d.valueContracts.slice();
    if (Array.isArray(d.floorHoldings)) out.floorHoldings = d.floorHoldings.slice();
    return out;
  }
  function liveQuote(q) {
    return q && !q.isSeed && num(q.px) !== null && num(q.pct) !== null ? q : null;
  }
  /* 危机阈值的输入：指数与个股只认真实行情；VIX 与跌停家数没有自动源，由使用者手填。 */
  function buildCrisisInput(quotes, manual, selected) {
    const qs = quotes || {};
    const m = manual || {};
    const idxKey = liveQuote(qs.sh000300) ? "sh000300" : liveQuote(qs.sh000001) ? "sh000001" : null;
    const sel = selected && liveQuote({ px: 1, pct: selected.pct, isSeed: selected.isSeed }) ? selected : null;
    return {
      indexRetPct: idxKey ? Number(qs[idxKey].pct) : null,
      indexSource: idxKey,
      vixChgPct: num(m.vixPct),
      limitDownCount: num(m.limitDownCount),
      watchStocks: sel ? [{ code: sel.code, name: sel.name, retPct: Number(sel.pct) }] : null,
    };
  }
  function defaultState() {
    return {
      profile: OS.createDefaultProfile("lanshu-master"),
      valueContracts: [],
      floorHoldings: [],
      manual: { vixPct: "", limitDownCount: "", pe300: "", bond10y: "", realizedPnlYuan: "" },
      five: {},
      pyramid: { code: "", budgetYuan: "", firstPrice: "" },
      contract: { thesis: "", f1: "", f2: "", f3: "" },
      replay: { scenarioId: "2015_deleverage" },
    };
  }
  function loadState(storage) {
    const d = defaultState();
    try {
      const raw = storage && storage.getItem(STATE_KEY);
      if (!raw) return d;
      const j = JSON.parse(raw);
      if (!j || typeof j !== "object") return d;
      if (j.profile && typeof j.profile === "object") d.profile = OS.normalizeProfile(j.profile);
      if (Array.isArray(j.valueContracts)) d.valueContracts = j.valueContracts;
      if (Array.isArray(j.floorHoldings)) d.floorHoldings = j.floorHoldings;
      for (const k of ["manual", "five", "pyramid", "contract", "replay"]) if (j[k] && typeof j[k] === "object") d[k] = Object.assign(d[k], j[k]);
      return d;
    } catch (e) {
      return defaultState();
    }
  }
  function saveState(storage, st) {
    try {
      storage && storage.setItem(STATE_KEY, JSON.stringify(st));
    } catch (e) {}
  }
  function mergeCloud(st, cloud) {
    const out = Object.assign({}, st);
    const c = cloud || {};
    if (c.accountProfile && typeof c.accountProfile === "object") out.profile = OS.normalizeProfile(Object.assign({}, st.profile, c.accountProfile));
    // 换了账本：云端那份原样采用（空列表也采用），契约与底盘登记不跨账本串户。
    // 同一账本：云端空列表不抹掉本地尚未同步的内容。
    const switched = Boolean(c.account && st.cloudAccount && c.account !== st.cloudAccount);
    if (Array.isArray(c.valueContracts) && (switched || c.valueContracts.length)) out.valueContracts = c.valueContracts;
    else if (switched) out.valueContracts = [];
    if (Array.isArray(c.floorHoldings) && (switched || c.floorHoldings.length)) out.floorHoldings = c.floorHoldings;
    else if (switched) out.floorHoldings = [];
    if (c.account) out.cloudAccount = c.account;
    return out;
  }
  function cloudExtras(st) {
    return { accountProfile: st.profile, valueContracts: st.valueContracts, floorHoldings: st.floorHoldings };
  }
  function profileFor(accountId, st) {
    if (st.profile && st.profile.accountId === accountId) return st.profile;
    return OS.createDefaultProfile(accountId);
  }
  // 交易计划按风险定仓位：单笔风险额度取剩余风险预算的 1/4（连续止损 4 次才会用完预算），单票上限取试仓上限。
  function sizingFromBudget(budget) {
    // null = 不知道（没有账户档案），0 = 知道且为零（预算用完 / 上限为零）。两者在计划里的处理不同。
    const rem = budget && Number.isFinite(budget.remainingCents) ? Math.max(0, budget.remainingCents) : null;
    const cap = budget && Number.isFinite(budget.suggestedTrialMaxCents) ? Math.max(0, budget.suggestedTrialMaxCents) : null;
    return { riskPerTradeYuan: rem === null ? null : Math.floor(rem / 4 / 100), maxPositionYuan: cap === null ? null : Math.floor(cap / 100) };
  }
  function familySizingFromCapital(capitalYuan, marketLight) {
    const c = num(capitalYuan);
    const cheng = marketLight === "GREEN" ? 7 : marketLight === "YELLOW" ? 5 : 3;
    if (c === null || !(c > 0)) return { riskPerTradeYuan: null, maxPositionYuan: null, maxPosPct: 15, maxLossPct: 2, targetTotalCheng: cheng };
    return { riskPerTradeYuan: Math.floor(c * 0.02), maxPositionYuan: Math.floor(c * 0.15), maxPosPct: 15, maxLossPct: 2, targetTotalCheng: cheng };
  }
  const core = { familySizingFromCapital, sizingFromBudget, STATE_KEY, classifyFreshness, buildPositions, crowdingPercentile, buildCrisisInput, defaultState, loadState, saveState, mergeCloud, cloudExtras, profileFor, crowdingLabel, crowdingError, restoreDraft };
  const api = { VERSION: "4.1.0", core };

  // ------------------------------------------------------------------ 浏览器渲染
  const doc = root && root.document;
  if (!doc || typeof doc.createElement !== "function") return api;
  const storage = (() => {
    try {
      return root.localStorage;
    } catch (e) {
      return null;
    }
  })();
  let st = loadState(storage);
  const ui = { boards: null, boardsErr: "", crowd: {}, replay: null, replayMsg: "", cooldownUntil: 0, sheet: null, pyramidPlan: null, msg: "" };
  const $ = (id) => doc.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const lines = (arr) => (arr || []).map((l) => "<li>" + esc(l) + "</li>").join("");
  const yuan = (cents) => (num(cents) === null ? DASH : OS.fmtYuan(cents));
  const app = () => root.LanShuApp;
  const appState = () => (app() && app().getState ? app().getState() : null);
  function persist(sync) {
    saveState(storage, st);
    if (sync && app() && app().saveAndSync) app().saveAndSync(true);
  }
  function accountId() {
    const s = appState();
    return (s && s.accountKey) || "lanshu-master";
  }
  function plansByCode() {
    const s = appState();
    const SQ = root.SwingQuantEngine;
    const out = {};
    if (!s || !SQ || !root.GuanChaoKernel || !app().getSim) return out;
    let sim = null;
    try {
      sim = app().getSim();
    } catch (e) {
      return out;
    }
    (s.holdings || []).forEach((h) => {
      const stock = sim && sim.stocks && sim.stocks.find((x) => x.code === h.code);
      if (!stock || !root.GuanChaoKernel) return;
      try {
        const plan = root.GuanChaoKernel.planFor(stock, h);
        if (!plan.unverified) out[h.code] = plan; // 价位未核验的不进账户页：那里只展示有数的
      } catch (e) {}
    });
    return out;
  }
  /* 现价只认真实行情（存档价、压力测试的假想价都不算） */
  function realPx(code) {
    const s = appState();
    const q = s && s.liveQuotes && s.liveQuotes[code];
    return q && !q.isSeed && num(q.price) !== null && q.price > 0 ? Number(q.price) : null;
  }
  function quoteOf(code) {
    const s = appState();
    const q = s && s.liveQuotes && (s.liveQuotes[code] || s.liveQuotes[root.GuanChaoSymbols ? root.GuanChaoSymbols.stateKeyOf(code) : code]);
    return liveQuote(q);
  }
  function freshness() {
    const s = appState();
    const closed = OP && OP.sessionClock ? /CLOSED|AFTER|收盘|休市/i.test(JSON.stringify(OP.sessionClock(Date.now()).phase || "")) : false;
    return classifyFreshness(s && s.feedOnline ? s.lastQuoteAtMs : null, Date.now(), { closed });
  }

  function pushSizing(budget) {
    if (!root.GuanChaoCadence || !root.GuanChaoCadence.setSizing) return;
    try {
      let b = budget;
      if (!b) {
        const s = appState();
        const p = profileFor(accountId(), st);
        const realized = num(st.manual.realizedPnlYuan);
        b = OS.computeRiskBudget(p, Object.assign({ positions: buildPositions(s ? s.holdings : [], plansByCode(), realPx) }, realized === null ? {} : { realizedPnlCents: Math.round(realized * 100) }));
      }
      const z = sizingFromBudget(b);
      root.GuanChaoCadence.setSizing(z.riskPerTradeYuan, z.maxPositionYuan);
    } catch (e) {}
  }
  // ---- 1. 账户主权与风险预算 ----
  function renderAccount() {
    const box = $("v10AccountBox");
    if (!box) return;
    const s = appState();
    const acct = accountId();
    st.profile = profileFor(acct, st);
    const p = st.profile;
    const plans = plansByCode();
    const positions = buildPositions(s ? s.holdings : [], plans, realPx);
    const realized = num(st.manual.realizedPnlYuan);
    const budget = OS.computeRiskBudget(p, Object.assign({ positions }, realized === null ? {} : { realizedPnlCents: Math.round(realized * 100) }));
    pushSizing(budget);
    const floor = OS.computeFloorPlan(p, {});
    const perms = OS.listBoardPermissions(p);
    const presets = OS.listFeePresets();
    const cur = OS.getFeePreset(p.feePresetId) || presets[0];
    const breakEven = OS.minCommBreakEvenCents(cur.id);
    const fr = freshness();
    const noStop = positions.filter((x) => x.pod === "SWING" && (x.stopSource === "none" || x.stopSource === "reserve"));
    box.innerHTML =
      '<div class="v10-head"><b>账户主权与风险预算</b><span class="v10-badge ' + fr.tone + '" id="v10Fresh" title="行情时效">行情 ' + esc(fr.label) + "</span></div>" +
      '<div class="v10-row">账本 ' +
      accountChips().map((a) => '<button type="button" class="v10-chip' + (a.id === acct ? " on" : "") + '" data-v10-acct="' + a.id + '" title="' + esc(a.note) + '">' + esc(a.label) + "</button>").join("") +
      "</div>" +
      (budget.configured
        ? '<ul class="v10-lines">' + lines(budget.lines) + "</ul>"
        : '<p class="v10-note">这个账本没有设置本金与保级线，不计算风险预算。</p>') +
      (noStop.length ? '<p class="v10-warn">' + esc(noStop.map((x) => x.code + " " + (x.name || "")).join("、")) + " 没有可用的止损价（日线不足或未登记）：" + (noStop.some((x) => x.stopSource === "reserve") ? "风险按成本（没登记成本的按现价）下方 7% 保守预留，" : "") + "详见上方明细。</p>" : "") +
      '<div class="v10-row"><label>已实现盈亏（元，按交割单填，亏损填负数）<input class="v10-in" id="v10Realized" inputmode="decimal" value="' + esc(st.manual.realizedPnlYuan) + '" placeholder="未填按 0 计"></label></div>' +
      '<div class="v10-sub">交易权限（未开通的板块只看不下单）</div><div class="v10-row">' +
      perms.map((b) => '<button type="button" class="v10-chip' + (b.permitted ? " on" : "") + '" data-v10-perm="' + b.board + '" title="' + esc(b.note) + '">' + esc(b.label) + (b.permitted ? "" : " · 仅观察") + "</button>").join("") +
      "</div>" +
      '<div class="v10-sub">佣金档位</div><div class="v10-row"><select class="v10-in" id="v10Fee">' +
      presets.map((f) => '<option value="' + f.id + '"' + (f.id === cur.id ? " selected" : "") + ">" + esc(f.label) + "</option>").join("") +
      "</select><span class=\"v10-note\">" + esc(cur.rateText) + " 下，单笔成交额低于 " + yuan(breakEven) + " 元时按最低 " + yuan(cur.minCommCents) + " 元收，实际费率高于标称。</span></div>" +
      '<div class="v10-sub">货币 ETF 底盘与日均资产</div><ul class="v10-lines">' + lines(floor.lines) + "</ul>";
  }

  // ---- 2. 持仓：舱位、止盈、补仓锁 ----
  function renderHoldings() {
    const box = $("v10HoldBox");
    if (!box) return;
    const s = appState();
    const p = st.profile;
    const plans = plansByCode();
    const rows = ((s && s.holdings) || []).map((h, i) => {
      const q = quoteOf(h.code);
      const plan = plans[h.code];
      const pod = h.pod === "VALUE_CRISIS" ? "VALUE_CRISIS" : "SWING";
      const position = { code: h.code, name: h.name, pod, shares: h.shares, availableShares: h.availableShares, cost: h.cost, hardStop: num(h.hardStop) || (plan && plan.hardStop) || undefined };
      const tp = OS.planTakeProfit(p, position, { price: q ? q.px : null });
      const bars = (s.data && s.data.stock_bars && s.data.stock_bars[h.code]) || [];
      const days = bars.slice(-2).filter((b) => b && num(b.c) !== null && num(b.ma20) !== null).map((b) => ({ date: b.d || b.date, close: b.c, ma20: b.ma20 }));
      const lock = OS.evaluateAddLock(p, position, { price: q ? q.px : null, days: days.length === 2 ? days : undefined });
      const board = OS.getBoardInfo ? OS.getBoardInfo(h.code) : null;
      const permitted = OS.isPermitted(p, h.code);
      return (
        '<div class="v10-card"><div class="v10-head"><b>' + esc(h.name) + ' <span class="num">' + esc(h.code) + "</span></b>" +
        '<select class="v10-in" data-v10-pod="' + i + '"><option value="SWING"' + (pod === "SWING" ? " selected" : "") + ">波段舱</option><option value=\"VALUE_CRISIS\"" + (pod === "VALUE_CRISIS" ? " selected" : "") + ">价值舱</option></select></div>" +
        '<div class="v10-note">' + esc(h.shares) + " 股 · 成本 " + esc(Number(h.cost).toFixed(2)) + " · 现价 " + (q ? esc(Number(q.px).toFixed(2)) : DASH) + (board && board.label ? " · " + esc(board.label) : "") + (permitted === false ? ' · <span class="v10-warn-inline">' + esc(OS.NOTE_NOT_PERMITTED || "权限未开 · 仅观察") + "</span>" : "") + "</div>" +
        '<ul class="v10-lines">' + lines(tp.lines) + lines(lock.lines) + "</ul></div>"
      );
    });
    const trades = [];
    const cool = OS.evaluateCoolOff(p, { trades });
    box.innerHTML =
      '<div class="v10-head"><b>持仓舱位、止盈与补仓锁</b></div>' +
      (rows.length ? '<div class="v10-grid">' + rows.join("") + "</div>" : '<p class="v10-note">当前账本没有持仓。</p>') +
      '<ul class="v10-lines">' + lines(cool.lines) + '<li class="v10-muted">连续亏损冷静期按已平仓记录判断；本页尚未接入平仓流水，以上按 0 笔显示。</li></ul>' +
      (ui.msg ? '<p class="v10-warn" id="v10Msg">' + esc(ui.msg) + "</p>" : "");
  }
  function changePod(idx, toPod, sel) {
    const s = appState();
    const h = s && s.holdings && s.holdings[idx];
    if (!h) return;
    const from = h.pod === "VALUE_CRISIS" ? "VALUE_CRISIS" : "SWING";
    if (from === toPod) return;
    const q = quoteOf(h.code);
    const plan = plansByCode()[h.code];
    const contract = st.valueContracts.find((c) => c && c.code === h.code && VOS.isContractLocked(c)) || undefined;
    const check = VOS.canRelabelPod({
      holding: h, toPod,
      priceCents: q ? Math.round(q.px * 100) : undefined,
      hardStopCents: num(h.hardStop) ? Math.round(h.hardStop * 100) : plan && plan.hardStop ? Math.round(plan.hardStop * 100) : undefined,
      contract,
      whitelist: VA && VA.WHITELIST_SEED ? VA.WHITELIST_SEED.map((w) => (w && w.code) || w) : undefined,
    });
    if (!check.allowed) {
      ui.msg = h.name + " 不能改标：" + (check.reasons || []).join(" ");
      sel.value = from;
      return renderHoldings();
    }
    h.pod = toPod;
    if (contract && toPod === "VALUE_CRISIS") h.contractId = contract.id || contract.hash || h.contractId;
    ui.msg = "";
    persist(true);
    renderAll();
  }

  // ---- 3. 美东睡前条件单 ----
  function renderOrders() {
    const box = $("v10OrderBox");
    if (!box) return;
    const s = appState();
    const clock = OP.sessionClock(Date.now());
    const plans = plansByCode();
    const quotes = {};
    Object.keys(plans).forEach((c) => {
      const q = quoteOf(c);
      if (q) quotes[c] = { last: q.px, prevClose: num(q.prevClose) !== null ? q.prevClose : undefined };
    });
    const p = st.profile;
    const sheet = OP.buildConditionalOrders({
      plans, holdings: (s && s.holdings) || [], quotes, candidates: [],
      tradingDate: (clock.phase && clock.phase.beijingDate) || clock.beijing.date,
      permissionCheck: (code) => ({ permitted: OS.isPermitted(p, code) !== false, note: OS.isPermitted(p, code) === false ? "权限未开 · 仅观察" : "" }),
    });
    ui.sheet = sheet;
    const rows = OP.toTableRows(sheet);
    const cols = OP.TABLE_COLUMNS;
    const ph = clock.phase && (clock.phase.label || clock.phase.text || clock.phase.id || clock.phase);
    box.innerHTML =
      '<div class="v10-head"><b>美东作息 · 睡前条件单参数表</b><span class="v10-badge muted num">北京 ' + esc(clock.beijing.hhmm) + " · 美东 " + esc(clock.eastern.hhmm) + " " + esc(clock.eastern.abbr || "") + "</span></div>" +
      '<p class="v10-note">A 股早盘 09:15–10:45（北京）对应美东 ' + (clock.eastern.isDst ? "21:15–22:45（夏令时）" : "20:15–21:45（冬令时）") + "。" + (ph ? "当前时段：" + esc(typeof ph === "string" ? ph : JSON.stringify(ph)) + "。" : "") + "下表按日线方案生成，需要你在券商 App 里手动录入条件单；本系统不下单。</p>" +
      (rows.length
        ? '<div class="v10-scroll"><table class="v10-table"><thead><tr>' + cols.map((c) => "<th>" + esc(c.label) + "</th>").join("") + "</tr></thead><tbody>" +
          rows.map((r) => "<tr>" + cols.map((c) => '<td class="' + (/Price|shares|estFee/.test(c.key) ? "num" : "") + '">' + esc(r[c.key] == null || r[c.key] === "" ? DASH : r[c.key]) + "</td>").join("") + "</tr>").join("") +
          "</tbody></table></div>"
        : '<p class="v10-note">没有可生成的条件单行（持仓缺少足够日线，或方案当前没有待触发的价位）。</p>') +
      '<div class="v10-row"><button type="button" class="v10-btn" data-v10-export="csv">导出参数表 CSV</button><button type="button" class="v10-btn" data-v10-export="qmt">导出 QMT 只读信号 JSON</button><button type="button" class="v10-btn" data-v10-export="ptrade">导出 Ptrade 只读信号 CSV</button></div>' +
      '<p class="v10-muted">' + esc(OP.COMPLIANCE_NOTICE || "") + "</p>";
  }
  function download(name, text, type) {
    const a = doc.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain;charset=utf-8" }));
    a.download = name;
    doc.body.appendChild(a);
    a.click();
    setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 500);
  }
  async function exportSheet(kind) {
    const sheet = ui.sheet;
    if (!sheet) return;
    const day = OP.sessionClock(Date.now()).beijing.date;
    try {
      if (kind === "csv") return download("观潮-条件单参数表-" + day + ".csv", "﻿" + OP.toCsv(sheet), "text/csv;charset=utf-8");
      const plans = plansByCode();
      const signals = Object.keys(plans).map((c) => OP.planToSignal(plans[c]));
      if (!signals.length) throw new Error("没有可导出的信号（持仓缺少足够日线）");
      const manifest = await OP.buildSignalManifest({ signals, generatedAtMs: Date.now(), account: accountId(), strategyTag: "gc-swing-v41" });
      const out = kind === "qmt" ? OP.exportSignalsForQmt(manifest, { format: "json" }) : OP.exportSignalsForPtrade(manifest, { format: "csv" });
      const text = typeof out === "string" ? out : out.text || out.content || out.csv || out.json || JSON.stringify(out, null, 2);
      download("观潮-只读信号-" + kind + "-" + day + (kind === "qmt" ? ".json" : ".csv"), text);
    } catch (e) {
      ui.msg = "导出失败：" + (e && e.message ? e.message : e);
      renderHoldings();
    }
  }

  // ---- 4. 双舱：危机定性、价值锚、金字塔、契约卡 ----
  function renderPods() {
    const box = $("v10PodBox");
    if (!box) return;
    const s = appState();
    const selCode = s && s.selectedStock;
    const selQ = selCode ? quoteOf(selCode) : null;
    const quotes = (s && s.liveQuotes) || {};
    const ci = buildCrisisInput(quotes, st.manual, selQ ? { code: selCode, name: selCode, pct: selQ.pct } : null);
    const trig = VOS.detectCrisisTriggers(ci);
    const five = VOS.scoreFiveQuestions(st.five);
    const triage = VOS.triageCrisis({ triggers: trig, facts: {} });
    const erp = VA.computeErp({ pe300: num(st.manual.pe300), bond10yPct: num(st.manual.bond10y) });
    const base = VA.HANDOFF_BASELINE;
    const tone = { FIRED: "warn", CLEAR: "ok", UNKNOWN: "muted" };
    let pyr = "";
    const py = st.pyramid;
    if (py.code || py.budgetYuan || py.firstPrice) {
      const plan = VOS.buildPyramidPlan({ code: py.code, budgetCents: Math.round((num(py.budgetYuan) || 0) * 100), firstEntryPriceCents: Math.round((num(py.firstPrice) || 0) * 100) });
      ui.pyramidPlan = plan.ok ? plan : null;
      pyr = plan.ok
        ? '<div class="v10-scroll"><table class="v10-table"><thead><tr><th>档位</th><th>预算占比</th><th>计划价</th><th>股数</th><th>金额</th><th>触发条件</th></tr></thead><tbody>' +
          plan.tiers.map((t) => "<tr><td>第 " + esc(t.tier || t.index || "") + ' 档</td><td class="num">' + esc(t.weightPct != null ? t.weightPct + "%" : DASH) + '</td><td class="num">' + yuan(t.planPriceCents != null ? t.planPriceCents : t.priceCents) + '</td><td class="num">' + esc(t.shares != null ? t.shares : DASH) + '</td><td class="num">' + yuan(t.amountCents != null ? t.amountCents : t.costCents) + "</td><td>" + esc(t.triggerText || t.condition || t.note || "") + "</td></tr>").join("") +
          "</tbody></table></div>" + (plan.warnings && plan.warnings.length ? '<ul class="v10-lines">' + lines(plan.warnings) + "</ul>" : "")
        : '<ul class="v10-lines v10-warn">' + lines(plan.errors) + "</ul>";
    }
    const locked = st.valueContracts.filter((c) => c && VOS.isContractLocked(c));
    const sv = VOS.buildShareholderView({});
    const cd = Math.max(0, Math.ceil((ui.cooldownUntil - Date.now()) / 1000));
    box.innerHTML =
      '<div class="v10-head"><b>双舱 · 危机定性与价值舱</b><span class="v10-badge ' + (trig.status === "TRIGGERED" ? "warn" : trig.status === "CLEAR" ? "ok" : "muted") + '">' + (trig.status === "TRIGGERED" ? "已触发异常阈值" : trig.status === "CLEAR" ? "未触发" : "数据不全 · 不定性") + "</span></div>" +
      '<p class="v10-note">波段舱亏到止损线就走；价值舱只买白名单内、已锁定契约卡的公司，不设价格止损，只在基本面证伪时卖出。两个舱的资金和规则不混用。</p>' +
      '<ul class="v10-lines">' + trig.checks.map((c) => '<li><span class="v10-dot ' + (tone[c.status] || "muted") + '"></span>' + esc(c.text) + "</li>").join("") + "</ul>" +
      '<div class="v10-row"><label>VIX 单日涨跌幅 %<input class="v10-in sm" data-v10-manual="vixPct" inputmode="decimal" value="' + esc(st.manual.vixPct) + '" placeholder="手填"></label><label>全市场跌停家数<input class="v10-in sm" data-v10-manual="limitDownCount" inputmode="numeric" value="' + esc(st.manual.limitDownCount) + '" placeholder="手填"></label><span class="v10-muted">这两项没有接入自动数据源，不填就按「无法判断」处理。指数取 ' + esc(ci.indexSource || DASH) + " 实时涨跌幅。</span></div>" +
      '<p class="v10-note"><b>' + esc(triage.title) + "</b>：" + esc(triage.headline) + "</p>" +
      '<div class="v10-sub">五问体检（至少 4 项通过才允许价值舱左侧分批）· 已通过 ' + five.passed + " / " + five.total + "</div>" +
      '<div class="v10-five">' + five.items.map((it) => '<div class="v10-q"><span>' + esc(it.text) + '</span><span class="v10-seg">' + [["1", "通过"], ["0", "不通过"], ["", "未答"]].map((o) => '<button type="button" class="v10-chip' + ((st.five[it.id] === true ? "1" : st.five[it.id] === false ? "0" : "") === o[0] ? " on" : "") + '" data-v10-five="' + it.id + '" data-v="' + o[0] + '">' + o[1] + "</button>").join("") + "</span></div>").join("") + "</div>" +
      '<div class="v10-sub">价值锚 · 股债性价比 ERP</div>' +
      '<div class="v10-row"><label>沪深300 PE(TTM)<input class="v10-in sm" data-v10-manual="pe300" inputmode="decimal" value="' + esc(st.manual.pe300) + '" placeholder="手填"></label><label>10 年期国债收益率 %<input class="v10-in sm" data-v10-manual="bond10y" inputmode="decimal" value="' + esc(st.manual.bond10y) + '" placeholder="手填"></label>' +
      '<span class="v10-kpi num">ERP ' + (erp.ok ? esc(VA.fmtPct(erp.erpPct)) : DASH) + "</span></div>" +
      '<p class="v10-muted">' + esc(erp.formula) + "。参考基准（" + esc(base.label) + "）：盈利收益率 " + esc(base.csi300EarningsYieldPct) + "%，10 年期国债 " + esc(base.bond10yPctLow) + "%~" + esc(base.bond10yPctHigh) + "%。历史分位需要接入 ERP 历史序列，当前未接入，显示 " + DASH + "。</p>" +
      '<div class="v10-sub">三档金字塔建仓计划（30% / 35% / 35%）</div>' +
      '<div class="v10-row"><label>代码<input class="v10-in sm" data-v10-pyr="code" inputmode="numeric" maxlength="6" value="' + esc(py.code) + '"></label><label>战略仓预算（元）<input class="v10-in sm" data-v10-pyr="budgetYuan" inputmode="decimal" value="' + esc(py.budgetYuan) + '"></label><label>第 1 档击球价（元）<input class="v10-in sm" data-v10-pyr="firstPrice" inputmode="decimal" value="' + esc(py.firstPrice) + '"></label></div>' + pyr +
      '<div class="v10-sub">价值建仓契约卡（锁定后才能把持仓标为价值舱）· 已锁定 ' + locked.length + " 张</div>" +
      (locked.length ? '<ul class="v10-lines">' + locked.map((c) => "<li>" + esc(c.code) + " " + esc(c.name || "") + "：" + esc(c.anchorThesis || "") + "</li>").join("") + "</ul>" : "") +
      '<div class="v10-col"><textarea class="v10-in" data-v10-contract="thesis" rows="2" placeholder="现金流锚点：为什么这家公司的现金流撑得住（至少 12 个字）">' + esc(st.contract.thesis) + "</textarea>" +
      ["f1", "f2", "f3"].map((k, i) => '<input class="v10-in" data-v10-contract="' + k + '" value="' + esc(st.contract[k]) + '" placeholder="证伪条件 ' + (i + 1) + "：哪条基本面变坏就认错清仓\">").join("") +
      '<div class="v10-row"><button type="button" class="v10-btn" id="v10LockContract">按上方金字塔计划生成并锁定契约卡</button><span class="v10-muted" id="v10ContractMsg"></span></div></div>' +
      '<div class="v10-sub">下单前复核（价值舱）</div><ul class="v10-lines">' + sv.contractRecheckItems.map((x) => "<li>" + esc(x.question) + "</li>").join("") + "</ul>" +
      '<div class="v10-row"><button type="button" class="v10-btn" id="v10Cooldown"' + (cd > 0 ? " disabled" : "") + ">" + (cd > 0 ? "冷静 " + cd + " 秒后可继续" : "开始 " + sv.preOrderCooldownSeconds + " 秒下单前冷静") + '</button><span class="v10-muted">倒计时结束前不提供任何下单入口；本系统始终只给参数，不代下单。</span></div>';
  }
  async function lockContract() {
    const msg = $("v10ContractMsg");
    const plan = ui.pyramidPlan;
    if (!plan) return void (msg.textContent = "请先把上方金字塔计划填完整。");
    const s = appState();
    const row = s && s.data && s.data.watchlist && s.data.watchlist.find((w) => w.code === plan.code);
    const h = s && (s.holdings || []).find((x) => x.code === plan.code);
    const draft = VOS.createContract({
      code: plan.code, name: (h && h.name) || (row && row.name) || plan.name || plan.code,
      anchorThesis: st.contract.thesis, falsifiers: [st.contract.f1, st.contract.f2, st.contract.f3].filter((x) => x && x.trim()),
      budgetCents: plan.budgetCents, pyramidPlan: plan,
    });
    if (!draft.ok) return void (msg.textContent = draft.errors.join(" "));
    const lockedRes = await VOS.lockContract(draft.contract, new Date().toISOString());
    if (!lockedRes || !lockedRes.ok) return void (msg.textContent = ((lockedRes && lockedRes.errors) || ["锁定失败"]).join(" "));
    st.valueContracts = st.valueContracts.filter((c) => c && c.code !== plan.code).concat([lockedRes.contract]);
    st.contract = { thesis: "", f1: "", f2: "", f3: "" };
    persist(true);
    renderPods();
  }

  // ---- 5. 板块资金流与拥挤度 ----
  function apiBase() {
    const h = root.location && root.location.hostname ? root.location.hostname : "";
    return /github\.io$/.test(h) || root.location.protocol === "file:" ? null : root.location.origin;
  }
  async function loadBoards() {
    const base = apiBase();
    ui.boardsErr = "";
    if (!base) return ((ui.boardsErr = "当前是纯静态托管，没有边缘接口，板块资金流显示 " + DASH + "。"), renderBoards());
    try {
      const r = await fetch(base + "/api/boards");
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "http_" + r.status);
      ui.boards = j;
    } catch (e) {
      ui.boards = null;
      ui.boardsErr = "板块资金流暂时取不到（" + (e && e.message ? e.message : e) + "），显示 " + DASH + "，不使用静态数字顶替。";
    }
    renderBoards();
  }
  async function loadCrowding(code) {
    const base = apiBase();
    if (!base) return;
    const item = ui.boards && Array.isArray(ui.boards.items) ? ui.boards.items.find((x) => String(x.code) === String(code)) : null;
    ui.crowd[code] = { text: "计算中…" };
    renderBoards();
    try {
      // 东方财富板块代码走板块自身成交额；取不到或不是 BK 代码时，接口按板块名找行业 ETF 做代理
      const r = await fetch(base + "/api/boards/crowding?code=" + encodeURIComponent(code) + "&name=" + encodeURIComponent((item && item.name) || ""));
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "http_" + r.status);
      ui.crowd[code] = crowdingLabel(j, Date.now());
    } catch (e) {
      ui.crowd[code] = crowdingError(e);
    }
    renderBoards();
  }
  function renderBoards() {
    const box = $("v10BoardBox");
    if (!box) return;
    const b = ui.boards;
    const fr = classifyFreshness(b && b.asOf, Date.now());
    const yi = (v) => (num(v) === null ? DASH : (v / 1e8).toFixed(2));
    box.innerHTML =
      '<div class="v10-head"><b>板块主力资金流与拥挤度</b><span class="v10-badge ' + fr.tone + '">' + esc(fr.label) + '</span><button type="button" class="v10-btn" id="v10LoadBoards">刷新</button></div>' +
      (ui.boardsErr ? '<p class="v10-warn">' + esc(ui.boardsErr) + "</p>" : "") +
      (b && b.items && b.items.length
        ? (function () {
            const hideAmt = Boolean(b.degraded || (Array.isArray(b.missingFields) && b.missingFields.indexOf("amount") >= 0) || !b.items.some((x) => num(x.amount) !== null));
            return '<div class="v10-scroll tall"><table class="v10-table"><thead><tr><th>板块</th><th>涨跌幅</th><th>' + esc((b && b.flowLabel) || "主力净流入") + '(亿)</th>' + (hideAmt ? "" : "<th>成交额(亿)</th>") + '<th>60 日拥挤度</th></tr></thead><tbody>' +
              b.items.slice(0, 40).map((x) => {
                const c = ui.crowd[x.code];
                return "<tr><td>" + esc(x.name) + '</td><td class="num">' + (num(x.pct) === null ? DASH : (x.pct > 0 ? "+" : "") + x.pct.toFixed(2) + "%") + '</td><td class="num">' + yi(num(x.netInflow) !== null ? x.netInflow : x.mainNetInflow) + "</td>" + (hideAmt ? "" : '<td class="num">' + yi(x.amount) + "</td>") + "<td>" + (c ? '<span class="' + (c.warn ? "v10-warn-inline" : "") + '">' + esc(c.text) + "</span>" : '<button type="button" class="v10-chip" data-v10-crowd="' + esc(x.code) + '" title="优先用板块自身成交额占比；取不到时用行业 ETF 成交量占比代理，并注明是哪只 ETF">计算</button>') + "</td></tr>";
              }).join("");
          })() + "</tbody></table></div>" + '<p class="v10-muted">来源：' + esc(b.source === "sina_moneyflow" ? "新浪财经板块资金流" : "东方财富板块行情") + '（经边缘接口转发）' + (b.stale ? '；实时上游暂不可用，这是 ' + esc(String(b.asOf || "").replace("T", " ").slice(0, 16)) + ' UTC 的最后一次真实快照' : '') + '。拥挤度 = 该板块成交额占两市成交额的比例，在近 60 个交易日里的分位；高于 90% 提示拥挤。</p>'
        : ui.boardsErr ? "" : '<p class="v10-note">点「刷新」拉取真实板块资金流。</p>');
  }

  // ---- 6. 压力回放 ----
  function renderReplay() {
    const box = $("v10ReplayBox");
    if (!box) return;
    const sc = SR.SCENARIOS;
    const cur = sc.find((x) => x.id === st.replay.scenarioId) || sc[0];
    const r = ui.replay;
    let body = "";
    if (r && r.status === "ok") {
      const dd = r.drawdown || {};
      const fl = r.floor || {};
      body = '<ul class="v10-lines">' + lines((r.summaryLines || r.lines || []).slice(0, 12)) +
        (r.summaryLines || r.lines ? "" : "<li>最大回撤 " + esc(dd.maxDrawdownPct != null ? dd.maxDrawdownPct + "%" : DASH) + "；期末净值 " + yuan(r.stats && r.stats.finalEquityCents) + " 元；保级线" + (fl.breached === true ? "被击穿" : fl.breached === false ? "未击穿" : DASH) + "；成交 " + ((r.trades || []).length) + " 笔。</li>") +
        lines(r.caveats) + "</ul>";
    } else if (r) {
      body = '<p class="v10-warn">' + esc(r.message || (r.errors || []).join(" ") || "回放没有完成（" + r.status + "）。") + "</p>";
    }
    box.innerHTML =
      '<div class="v10-head"><b>历史极端行情压力回放</b></div>' +
      '<div class="v10-row">' + sc.map((x) => '<button type="button" class="v10-chip' + (x.id === cur.id ? " on" : "") + '" data-v10-scn="' + x.id + '">' + esc(x.title) + "</button>").join("") + "</div>" +
      '<p class="v10-note">' + esc(cur.description) + "（" + esc(cur.start) + " ~ " + esc(cur.end) + "）</p>" +
      '<div class="v10-row"><button type="button" class="v10-btn" id="v10RunReplay">拉取该区间真实日线并回放当前持仓规则</button><span class="v10-muted">' + esc(ui.replayMsg) + "</span></div>" + body +
      '<p class="v10-muted">回放只用边缘接口取回的真实历史日线，逐日推进，不读取当日之后的数据；任何一只标的取不到数据就不出结果，不用合成行情补齐。</p>';
  }
  async function runReplay() {
    const base = apiBase();
    const s = appState();
    if (!base) return ((ui.replayMsg = "纯静态托管下没有历史日线接口，无法回放。"), renderReplay());
    const SY = root.GuanChaoSymbols;
    const hs = (s && s.holdings) || [];
    const swing = hs.filter((h) => h.pod !== "VALUE_CRISIS").map((h) => SY.toTencentSymbol(h.code));
    const value = hs.filter((h) => h.pod === "VALUE_CRISIS").map((h) => SY.toTencentSymbol(h.code));
    let reqs;
    try {
      reqs = SR.buildDataRequest(st.replay.scenarioId, swing.concat(value));
    } catch (e) {
      return ((ui.replayMsg = String(e.message || e)), renderReplay());
    }
    ui.replayMsg = "正在取 " + reqs.length + " 个标的的历史日线…";
    ui.replay = null;
    renderReplay();
    const bars = {};
    const failed = [];
    for (const q of reqs) {
      try {
        const r = await fetch(base + "/api/kline?code=" + q.symbol + "&period=day&adj=" + q.adj + "&start=" + (q.warmupStart || q.start) + "&end=" + q.end);
        const j = await r.json();
        if (!j.ok || !Array.isArray(j.bars) || !j.bars.length) throw new Error(j.error || "empty");
        bars[q.symbol] = j.bars.map((b) => ({ date: b.d, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }));
      } catch (e) {
        failed.push(q.symbol);
      }
    }
    if (failed.length) {
      ui.replayMsg = "";
      ui.replay = { status: "needs_data", message: "以下标的在该区间取不到真实日线（可能当时尚未上市或接口不可用）：" + failed.join("、") + "。不出回放结果。" };
      return renderReplay();
    }
    const p = st.profile;
    const cap = p.principalCents || 51000000;
    ui.replay = SR.replayDualPod({
      scenarioId: st.replay.scenarioId, bars,
      config: {
        initialCapitalCents: cap, floorCents: p.floorCents || undefined,
        swing: { symbols: swing, budgetCents: Math.round(cap * 0.15), riskPerTradeCents: Math.round((p.drawdownBudgetCents || 1600000) / 4), maxPositionCents: p.trialSizeMaxCents || 8000000 },
        value: { symbols: value, budgetCents: value.length ? Math.round(cap * 0.1) : 0 },
      },
    });
    ui.replayMsg = "";
    renderReplay();
  }

  function renderAll() {
    renderAccount();
    renderHoldings();
    renderOrders();
    renderPods();
    renderBoards();
    renderReplay();
  }
  function visible() {
    const v = $("viewV10");
    return !!v && v.classList.contains("active");
  }
  function onInput(e) {
    const t = e.target;
    if (!t || !t.getAttribute) return;
    let k;
    if (t.id === "v10Realized") st.manual.realizedPnlYuan = t.value.trim();
    else if ((k = t.getAttribute("data-v10-manual"))) st.manual[k] = t.value.trim();
    else if ((k = t.getAttribute("data-v10-pyr"))) st.pyramid[k] = t.value.trim();
    else if ((k = t.getAttribute("data-v10-contract"))) return ((st.contract[k] = t.value), void persist(false));
    else if (t.id === "v10Fee") return ((st.profile = OS.applyFeePreset(st.profile, t.value)), persist(true), void renderAccount());
    else if ((k = t.getAttribute("data-v10-pod")) !== null) return changePod(Number(k), t.value, t);
    else return;
    persist(false);
    if (t.id === "v10Realized") renderAccount();
    else renderPods();
  }
  function onClick(e) {
    const t = e.target && e.target.closest ? e.target.closest("button") : null;
    if (!t) return;
    let k;
    if ((k = t.getAttribute("data-v10-acct"))) {
      const s = appState();
      if (!s || s.accountKey === k) return;
      if (!root.LanShuApp || !root.LanShuApp.switchAccount || !root.LanShuApp.switchAccount(k)) return;
      st.profile = profileFor(k, st);
      overlayUser();
      renderAll();
    } else if ((k = t.getAttribute("data-v10-perm"))) {
      const on = !OS.listBoardPermissions(st.profile).find((b) => b.board === k).permitted;
      st.profile = OS.setPermission(st.profile, k, on);
      persist(true);
      renderAll();
    } else if ((k = t.getAttribute("data-v10-export"))) exportSheet(k);
    else if ((k = t.getAttribute("data-v10-five"))) {
      const v = t.getAttribute("data-v");
      if (v) st.five[k] = v === "1";
      else delete st.five[k];
      persist(false);
      renderPods();
    } else if (t.id === "v10LockContract") lockContract();
    else if (t.id === "v10Cooldown") {
      ui.cooldownUntil = Date.now() + (VOS.PRE_ORDER_COOLDOWN_SECONDS || 15) * 1000;
      renderPods();
    } else if (t.id === "v10LoadBoards") loadBoards();
    else if ((k = t.getAttribute("data-v10-crowd"))) loadCrowding(k);
    else if ((k = t.getAttribute("data-v10-scn"))) ((st.replay.scenarioId = k), (ui.replay = null), persist(false), renderReplay());
    else if (t.id === "v10RunReplay") runReplay();
  }
  function init() {
    const view = $("viewV10");
    if (!view) return;
    view.addEventListener("change", onInput);
    view.addEventListener("click", onClick);
    // 无论是点页签还是教程 / 代码切换视图，只要本页变为可见就渲染一次
    let wasVisible = false;
    const onVis = () => {
      const v = visible();
      if (v && !wasVisible) renderAll();
      wasVisible = v;
    };
    if (typeof MutationObserver === "function") new MutationObserver(onVis).observe(view, { attributes: true, attributeFilter: ["class"] });
    onVis();
    // 行情与持仓就绪后把仓位口径推给交易计划（不依赖账户页是否打开）
    setTimeout(() => pushSizing(), 1200);
    // 轻量刷新：只动时钟、时效徽标与倒计时，不重排表单，避免打断输入
    setInterval(() => {
      if (!visible()) return;
      const a = doc.activeElement;
      if (a && view.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
      const fr = freshness();
      const b = $("v10Fresh");
      if (b) ((b.textContent = "行情 " + fr.label), (b.className = "v10-badge " + fr.tone));
      if (ui.cooldownUntil && Date.now() < ui.cooldownUntil + 1500) renderPods();
    }, 1000);
    setInterval(() => {
      if (!visible()) return;
      const a = doc.activeElement;
      if (a && view.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
      renderAccount();
      renderHoldings();
      renderOrders();
    }, 15000);
  }
  // 还没读到这个账本的云端记录之前不带扩展字段：边缘端对缺省字段沿用已存值，
  // 这样新浏览器的空白本地状态不会把云端的档案与契约顶掉。
  api.cloudExtras = () => (st.cloudAccount && st.cloudAccount === accountId() ? cloudExtras(st) : {});
  function accountChips() {
    const users = root.GuanChaoVault && root.GuanChaoVault.users ? root.GuanChaoVault.users().filter((u) => !u.archived) : [];
    return users.length ? users.map((u) => ({ id: u.key, label: u.label, note: "" })) : OS.listAccounts();
  }
  function overlayUser() {
    const u = root.GuanChaoVault && root.GuanChaoVault.userOf ? root.GuanChaoVault.userOf(accountId()) : null;
    if (!u || !st.profile) return;
    if (typeof u.star688 === "boolean")
      st.profile = OS.normalizeProfile(
        Object.assign({}, st.profile, { permissions: Object.assign({}, st.profile.permissions, { STAR: u.star688 }) }, u.star688 && st.profile.floorCents === null ? { mode: OS.MODES.FULL_ACCESS } : {}),
      );
    if (typeof u.capitalYuan === "number" && st.profile.principalCents === null) st.profile = OS.normalizeProfile(Object.assign({}, st.profile, { principalCents: u.capitalYuan * 100 }));
    if (u.label) st.profile = Object.assign({}, st.profile, { label: u.label });
  }
  api.onUserProfile = () => {
    const u = root.GuanChaoVault && root.GuanChaoVault.userOf ? root.GuanChaoVault.userOf(accountId()) : null;
    if (u && typeof u.capitalYuan === "number") st.profile = OS.normalizeProfile(Object.assign({}, st.profile, { principalCents: u.capitalYuan * 100 }));
    overlayUser();
    persist(true);
    if (visible()) renderAll();
  };
  api.onCloudLoaded = (cloud) => {
    st = mergeCloud(st, cloud);
    st.profile = profileFor(accountId(), st);
    overlayUser();
    saveState(storage, st);
    pushSizing();
    if (visible()) renderAll();
  };
  api.restoreDraft = (draft) => {
    st = restoreDraft(st, draft);
    saveState(storage, st);
    pushSizing();
    if (visible()) renderAll();
  };
  /* 给「今晚简报」的只读摘要：全部来自上面各个引擎，这里只拼装、不另算。拿不到的字段是 null。 */
  api.summary = () => {
    const s = appState();
    const acct = accountId();
    const p = profileFor(acct, st);
    const plans = plansByCode();
    const positions = buildPositions(s ? s.holdings : [], plans, realPx);
    const realized = num(st.manual.realizedPnlYuan);
    const budget = OS.computeRiskBudget(p, Object.assign({ positions }, realized === null ? {} : { realizedPnlCents: Math.round(realized * 100) }));
    const floor = OS.computeFloorPlan(p, {});
    const star = OS.computeStarQualification(p, {});
    const clock = OP.sessionClock(Date.now());
    const quotes = {};
    Object.keys(plans).forEach((c) => {
      const q = quoteOf(c);
      if (q) quotes[c] = { last: q.px, prevClose: num(q.prevClose) !== null ? q.prevClose : undefined };
    });
    const sheet = OP.buildConditionalOrders({
      plans, holdings: (s && s.holdings) || [], quotes, candidates: [],
      tradingDate: (clock.phase && clock.phase.beijingDate) || clock.beijing.date,
      permissionCheck: (code) => ({ permitted: OS.isPermitted(p, code) !== false, note: OS.isPermitted(p, code) === false ? "权限未开 · 仅观察" : "" }),
    });
    const rows = (sheet && sheet.rows) || [];
    const liveQ = (s && s.liveQuotes) || {};
    const trig = VOS.detectCrisisTriggers(buildCrisisInput(liveQ, st.manual, null));
    const triage = VOS.triageCrisis({ triggers: trig, facts: {} });
    const contracts = {};
    (st.valueContracts || []).forEach((c) => {
      if (c && c.code && VOS.isContractLocked(c)) contracts[c.code] = { thesis: c.anchorThesis || "", falsifiers: (c.falsifiers || c.falsificationConditions || []).slice(0, 3) };
    });
    return {
      accountId: acct,
      label: (OS.getAccountMeta(acct) || {}).label || acct,
      configured: !!budget.configured,
      mode: p.mode,
      principalYuan: num(p.principalCents) !== null ? p.principalCents / 100 : null,
      floorYuan: budget.floor && budget.floor.enforced ? budget.floor.floorCents / 100 : null,
      worstCaseYuan: budget.floor && budget.floor.enforced ? budget.floor.worstCaseAssetsCents / 100 : null,
      cushionYuan: budget.floor && budget.floor.enforced ? budget.floor.cushionCents / 100 : null,
      pierced: !!(budget.floor && budget.floor.pierced),
      budgetYuan: budget.configured ? budget.budgetCents / 100 : null,
      usedYuan: budget.configured ? budget.usedCents / 100 : null,
      /* 价位未核验、按 7% 保守预留的持仓有几只、预留了多少；未核验又连成本和现价都没有的另列（那几只确实没计入） */
      reservedCount: budget.reservedCount || 0,
      reservedYuan: (budget.reservedCents || 0) / 100,
      reserveNote: budget.reserveNote || "",
      uncountedCount: (budget.unknown || []).length,
      remainingYuan: budget.configured ? budget.remainingCents / 100 : null,
      stateLabel: budget.stateLabel || "",
      canOpenNew: budget.canOpenNew !== false,
      starPermitted: OS.isPermitted(p, "688001") !== false,
      star: { daysRecorded: star.daysRecorded, windowDays: star.windowDays, qualified: !!star.qualified, avgYuan: star.currentAvgCents === null ? null : star.currentAvgCents / 100 },
      moneyEtfYuan: floor.lockedCents / 100,
      moneyEtfLines: floor.lines || [],
      clock: { bj: clock.beijing.hhmm, et: clock.eastern.hhmm, etAbbr: clock.eastern.abbr || "", etDst: !!clock.eastern.isDst },
      orders: { total: rows.length, ready: rows.filter((r) => r.status === "READY").length },
      crisis: { status: trig.status, title: triage.title || "", headline: triage.headline || "" },
      contracts,
    };
  };
  api.render = renderAll;
  api.getState = () => st;
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
  else init();
  return api;
});
