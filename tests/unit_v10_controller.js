/* 「账户与双舱」工作台控制器的纯逻辑：时效徽标、风险敞口取数、拥挤度分位、危机输入拼装、本地状态存取 */
const path = require("path");
const C = require(path.join(__dirname, "../assets/v10_controller.js")).core;
const OS = require(path.join(__dirname, "../assets/account_risk_os.js"));
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + " got " + JSON.stringify(a));

// ---- GC-10 时效徽标 ----
const now = Date.parse("2026-12-09T03:00:00Z");
let f = C.classifyFreshness(now - 1200, now);
ok(f.key === "live" && f.label === "实时 <5s" && f.tone === "ok", "under 5s → 实时 <5s");
f = C.classifyFreshness(now - 5000, now);
ok(f.key === "delayed" && /延迟 5 秒/.test(f.label), "5s exactly is no longer live");
f = C.classifyFreshness(now - 90 * 1000, now);
ok(f.key === "delayed" && f.label === "延迟 2 分钟" && f.tone === "muted", "delayed minutes");
f = C.classifyFreshness(now - 3 * 3600 * 1000, now, { closed: true });
ok(f.key === "close" && f.label === "今日收盘" && f.tone === "muted", "after close within 24h → 今日收盘");
f = C.classifyFreshness(now - 3 * 3600 * 1000, now);
ok(f.key === "delayed" && f.label === "延迟 3 小时", "not closed → plain delay");
f = C.classifyFreshness(now - 24 * 3600 * 1000 - 1, now, { closed: true });
ok(f.key === "stale" && f.label === "超24h陈旧" && f.tone === "warn", "over 24h → stale yellow card");
for (const bad of [null, undefined, NaN, "x", 0, -5]) {
  f = C.classifyFreshness(bad, now);
  ok(f.key === "none" && f.label === "--" && f.tone === "muted", "no timestamp → -- (" + String(bad) + ")");
}
ok(C.classifyFreshness(now + 60000, now).key === "live", "small clock skew into the future is treated as live");
ok(C.classifyFreshness("2026-12-09T02:59:59Z", now).key === "live", "ISO strings accepted");

// ---- 风险敞口取数：止损价优先级 ----
const holdings = [
  { code: "000002", name: "万科A", shares: 2000, cost: 4.48, pod: "SWING", realizedPnlCents: 0 },
  { code: "000333", name: "美的集团", shares: 300, cost: 26.29, pod: "SWING", hardStop: 25.5 },
  { code: "600176", name: "中国巨石", shares: 500, cost: 12, pod: "VALUE_CRISIS" },
  { code: "688981", name: "中芯国际", shares: 0, cost: 0, pod: "SWING" },
];
const plans = { "000002": { hardStop: 4.39 }, "000333": { hardStop: 25.37 }, "600176": { hardStop: 11.5 } };
const pos = C.buildPositions(holdings, plans);
eq(pos.map((p) => p.code), ["000002", "000333", "600176"], "zero-share rows are dropped");
ok(pos[0].hardStop === 4.39 && pos[0].stopSource === "plan", "plan stop used when the holding has none");
ok(pos[1].hardStop === 25.5 && pos[1].stopSource === "holding", "a stop recorded on the holding wins over the plan");
ok(pos[2].hardStop === undefined && pos[2].pod === "VALUE_CRISIS", "value pod carries no price stop");
ok(C.buildPositions(holdings, {})[0].hardStop === undefined && C.buildPositions(holdings, {})[0].stopSource === "none", "no plan → no stop invented");
ok(C.buildPositions(null, null).length === 0, "null inputs tolerated");
// 与风控引擎对接后得到文档公式的结果：16,000 − 0 − (2000×0.09 + 300×0.79)
const unknownBudget = OS.computeRiskBudget(OS.createDefaultProfile(), { positions: pos });
ok(unknownBudget.remainingCents === null, "shipped default profile has no budget figure → remaining stays unknown, never a number");
const budget = OS.computeRiskBudget(OS.normalizeProfile({ principalCents: 51000000, floorCents: 50000000, drawdownBudgetCents: 1600000 }), { positions: pos });
ok(budget.inflightExposureCents === 18000 + 23700 && budget.remainingCents === 1600000 - 41700, "risk budget wired: " + budget.remainingCents);
ok(budget.skipped.length === 1 && budget.skipped[0].code === "600176", "value pod position excluded from stop exposure");

// ---- GC-20 拥挤度分位 ----
const series = [];
for (let i = 1; i <= 60; i++) series.push(i);
ok(C.crowdingPercentile(series, 60).pct === 100 && C.crowdingPercentile(series, 60).warn === true, "top of 60 days → 100, warn");
ok(C.crowdingPercentile(series, 54).pct === 90 && C.crowdingPercentile(series, 54).warn === false, "exactly 90 is not above the 90 line");
ok(C.crowdingPercentile(series, 55).warn === true, "above 90 warns");
ok(C.crowdingPercentile(series, 0.5).pct === 0, "below all → 0");
const short = C.crowdingPercentile([1, 2, 3], 2);
ok(short.pct === null && short.warn === null && short.sample === 3 && /样本不足/.test(short.text), "fewer than 20 days → no percentile");
ok(C.crowdingPercentile(series, null).pct === null && C.crowdingPercentile(null, 3).pct === null, "missing inputs → null");
ok(C.crowdingPercentile(series.concat([NaN, null, "x"]), 30).sample === 60, "non-numeric history ignored");

// ---- 危机输入：只用真实行情，种子与缺失一律 null ----
let ci = C.buildCrisisInput({ sh000300: { px: 3900, pct: -3.1 }, sh000001: { px: 3500, pct: -2.9 } }, { vixPct: "30", limitDownCount: "150" }, { code: "000002", pct: -7.2 });
ok(ci.indexRetPct === -3.1 && ci.vixChgPct === 30 && ci.limitDownCount === 150 && ci.watchStocks.length === 1 && ci.watchStocks[0].code === "000002" && ci.watchStocks[0].retPct === -7.2, "live quotes and manual inputs mapped");
ci = C.buildCrisisInput({ sh000300: { px: 3900, pct: -3.1, isSeed: true } }, {}, null);
ok(ci.indexRetPct === null && ci.vixChgPct === null && ci.limitDownCount === null && ci.watchStocks === null, "seed quotes and blanks become null");
ci = C.buildCrisisInput({ sh000001: { px: 3500, pct: -1.2 } }, { vixPct: "abc", limitDownCount: "" }, { code: "x", pct: 1, isSeed: true });
ok(ci.indexRetPct === -1.2 && ci.vixChgPct === null && ci.watchStocks === null, "falls back to SSE when CSI300 is missing; junk manual input → null");
ok(ci.indexSource === "sh000001", "index source reported");

// ---- 本地状态 ----
function mem() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => (m[k] = String(v)), _m: m };
}
const st = mem();
let s0 = C.loadState(st);
ok(s0.profile && s0.profile.accountId === "lanshu-master" && Array.isArray(s0.valueContracts) && s0.valueContracts.length === 0, "fresh state has the default owner profile");
s0.manual.vixPct = "12";
s0.valueContracts.push({ id: "c1" });
C.saveState(st, s0);
const s1 = C.loadState(st);
ok(s1.manual.vixPct === "12" && s1.valueContracts.length === 1, "state round-trips");
st.setItem(C.STATE_KEY, "{oops");
ok(C.loadState(st).profile.accountId === "lanshu-master", "corrupt state → defaults");
ok(C.loadState(null).profile.accountId === "lanshu-master" && C.loadState(null).profile.principalCents === null, "no storage tolerated: default profile, capital unknown (never invented)");
// 云端字段合并：云端有值才覆盖，本地未同步的不被空值抹掉
const merged = C.mergeCloud(s1, { accountProfile: { accountId: "lanshu-master", principalCents: 51000000, floorCents: 50000000, permissions: { STAR: true } }, valueContracts: [] });
ok(merged.profile.permissions.STAR === true, "cloud profile adopted");
ok(merged.valueContracts.length === 1, "an empty cloud list does not wipe local contracts");
const merged2 = C.mergeCloud(s1, { valueContracts: [{ id: "c9" }, { id: "c8" }] });
eq(merged2.valueContracts.map((c) => c.id), ["c9", "c8"], "non-empty cloud contracts adopted");
// 交易计划的仓位口径：单笔风险额度 = 剩余风险预算的 1/4，单票上限 = 账户页的试仓上限
eq(C.sizingFromBudget({ remainingCents: 1554400, suggestedTrialMaxCents: 8000000 }), { riskPerTradeYuan: 3886, maxPositionYuan: 80000 }, "sizing from budget");
eq(C.sizingFromBudget({ remainingCents: -500, suggestedTrialMaxCents: null }), { riskPerTradeYuan: 0, maxPositionYuan: null }, "exhausted budget → zero risk; unknown cap stays unknown");
eq(C.sizingFromBudget(null), { riskPerTradeYuan: null, maxPositionYuan: null }, "no budget → unknown (null), which is not the same as zero");
eq(C.sizingFromBudget({ remainingCents: 0, suggestedTrialMaxCents: 0 }), { riskPerTradeYuan: 0, maxPositionYuan: 0 }, "a known zero stays zero");
// 换账本：另一个账本的云端记录原样采用，空列表也采用，契约不跨账本串户
const sA = Object.assign({}, s1, { cloudAccount: "lanshu-master" });
const sw = C.mergeCloud(sA, { account: "family-elder", valueContracts: [], floorHoldings: [] });
ok(sw.valueContracts.length === 0 && sw.cloudAccount === "family-elder", "switching ledgers adopts the other ledger's empty lists");
const same = C.mergeCloud(sA, { account: "lanshu-master", valueContracts: [] });
ok(same.valueContracts.length === 1 && same.cloudAccount === "lanshu-master", "same ledger keeps unsynced local contracts");
eq(Object.keys(C.cloudExtras(s1)).sort(), ["accountProfile", "floorHoldings", "valueContracts"], "cloudExtras keys");
// 切换账本：家人账本用家人档案
const fam = C.profileFor("family-elder", s1);
ok(fam.accountId === "family-elder" && fam.elderSync === true, "family ledger gets the family profile");
ok(C.profileFor("lanshu-master", s1).accountId === "lanshu-master", "owner ledger keeps the owner profile");

// 拥挤度的 ETF 代理口径：单元格里必须写明用的是哪只 ETF、是代理不是板块本身
{
  const hist = []; for (let i = 1; i <= 60; i++) hist.push(i);
  const a = C.crowdingLabel({ ok: true, mode: "etf_proxy", shareToday: 58, shareHistory: hist, proxy: { symbol: "sh512480", name: "半导体ETF", nameVerified: true } });
  ok(a.pct === 97 && a.warn === true && /ETF 口径/.test(a.text) && /半导体ETF/.test(a.text) && /512480/.test(a.text), "ETF proxy label names the ETF: " + a.text);
  const b = C.crowdingLabel({ ok: true, mode: "etf_proxy", shareToday: 30, shareHistory: hist, proxy: { symbol: "sh512880", name: null, nameVerified: false } });
  ok(/名称未核对/.test(b.text) && /512880/.test(b.text), "unverified ETF name is said out loud: " + b.text);
  const c = C.crowdingLabel({ ok: true, mode: "board_amount", shareToday: 30, shareHistory: hist });
  ok(c.pct === 50 && !/ETF/.test(c.text), "board's own turnover share carries no ETF note");
  const d = C.crowdingLabel({ ok: true, mode: "etf_proxy", shareToday: 3, shareHistory: [1, 2, 3], proxy: { symbol: "sh512480", name: "半导体ETF", nameVerified: true } });
  ok(d.pct === null && /样本不足/.test(d.text) && /ETF 口径/.test(d.text), "short sample still explains the basis");
  ok(/没有对应/.test(C.crowdingError("no_proxy_for_board").text) && C.crowdingError("no_proxy_for_board").pct === null, "unmapped board → says there is no ETF to proxy with");
  ok(/名称对不上/.test(C.crowdingError("proxy_name_mismatch").text), "name mismatch → says so");
  ok(/无法核对/.test(C.crowdingError("proxy_name_unverified").text), "name missing → says it could not be checked");
  // 盘中取到的「今日」只是半天的量：要写明，收盘后才算数
  const live = { ok: true, mode: "etf_proxy", lastDate: "2026-12-10", shareToday: 58, shareHistory: hist, proxy: { symbol: "sh512480", name: "半导体ETF", nameVerified: true } };
  const mid = C.crowdingLabel(live, Date.parse("2026-12-10T03:01:00Z")); // 北京时间 11:01
  ok(mid.intraday === true && /盘中/.test(mid.text), "same Beijing day before the close → marked intraday");
  const eod = C.crowdingLabel(live, Date.parse("2026-12-10T07:30:00Z")); // 北京时间 15:30
  ok(eod.intraday === false && !/盘中/.test(eod.text), "after the close → not marked");
  ok(C.crowdingLabel(live, Date.parse("2026-12-11T02:00:00Z")).intraday === false, "last bar is from an earlier day → not marked");
  ok(C.crowdingLabel(live).intraday === false, "no clock passed → not marked");
  ok(/取数失败/.test(C.crowdingError("upstream_http_502").text), "other errors → generic failure, still --");
}
// 冲突草稿恢复：档案、契约、底盘登记换成草稿里的；本地手填项不动
{
  const st0 = C.defaultState();
  st0.cloudAccount = "acc-a";
  st0.valueContracts = [{ code: "600000" }];
  st0.floorHoldings = [{ code: "511990", amountCents: 100 }];
  st0.manual = Object.assign({}, st0.manual, { vix: "19.5" });
  const draft = { profile: Object.assign({}, st0.profile, { totalCapitalCents: 77700 }), valueContracts: [{ code: "600176" }, { code: "601088" }], floorHoldings: [], manual: { vix: "99" } };
  const st1 = C.restoreDraft(st0, draft);
  ok(st1.valueContracts.length === 2 && st1.valueContracts[0].code === "600176", "contracts come from the draft");
  ok(Array.isArray(st1.floorHoldings) && st1.floorHoldings.length === 0, "an empty list in the draft is taken as-is (it is what the user had)");
  ok(st1.profile.totalCapitalCents === 77700, "profile comes from the draft");
  ok(st1.manual.vix === "19.5" && st1.cloudAccount === "acc-a", "local-only inputs and the hydrated account stay");
  ok(st0.valueContracts.length === 1, "input state is not mutated");
  const st2 = C.restoreDraft(st0, null);
  ok(st2.valueContracts.length === 1 && st2.floorHoldings.length === 1, "no draft → unchanged");
  const st3 = C.restoreDraft(st0, { valueContracts: "oops" });
  ok(st3.valueContracts.length === 1, "malformed draft fields are ignored");
}
console.log("=== V10 CONTROLLER SUITE PASSED: " + n + " assertions ===");
