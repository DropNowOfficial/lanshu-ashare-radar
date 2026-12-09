#!/usr/bin/env node
"use strict";
/* 观潮 v4.1 — assets/value_anchor_engine.js 单元测试（纯 Node 脚本，无框架）
 * 说明：本文件里出现的所有 PE、收益率、现金、市值、股价均为“一眼可辨”的整数样例（FIXTURE），
 * 不代表任何真实公司或真实行情。唯一的真实口径数字是交接文档给出的 HANDOFF_BASELINE，
 * 以及产品负责人给定的 51 万本金 / 50 万底线。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "assets", "value_anchor_engine.js");

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("VALUE ANCHOR ENGINE ASSERTION FAILED: " + msg);
  passed++;
}
function near(a, b, eps) {
  return typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= (eps === undefined ? 1e-4 : eps);
}
function sameList(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.slice().sort().join("|") === b.slice().sort().join("|");
}
function has(list, item) {
  return Array.isArray(list) && list.indexOf(item) >= 0;
}

const VA = require(MODULE_PATH);
const FIXTURE_META = { asOf: "2099-01-01", source: "FIXTURE（测试样例，非真实数据）" };

function run() {
  // ───────────────────────────── 1. 模块形态与约定 ─────────────────────────────
  const src = fs.readFileSync(MODULE_PATH, "utf8");
  ok(src.startsWith('"use strict";\n(function (root, factory) {'), "module opens with the same UMD wrapper shape as ashare_ledger.js");
  ok(src.includes("root.GuanChaoValueAnchor = api;") && src.includes('if (typeof module === "object" && module.exports)'), "UMD exposes GuanChaoValueAnchor global and CommonJS export");
  ok(VA && typeof VA === "object" && VA.VERSION === "4.1.0", "VERSION is 4.1.0");
  ok(globalThis.GuanChaoValueAnchor === VA, "require() also registers the global");
  ["Date.now", "new Date()", "Math.random", "fetch(", "XMLHttpRequest", "document.", "localStorage", "require("].forEach(function (banned) {
    ok(!src.includes(banned), "module source is pure: no " + banned);
  });
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: "value_anchor_engine.js" });
  ok(sandbox.GuanChaoValueAnchor && sandbox.GuanChaoValueAnchor.VERSION === "4.1.0", "module loads as a plain browser script (no module/require) and sets the global");
  ok(typeof sandbox.GuanChaoValueAnchor.computeErp === "function", "browser-style global exposes the API");

  [
    "computeErp", "erpHistoryStats", "classifyErpZone", "erpThermometer", "handoffBaselineErp",
    "shareholderYield", "detectValueTrap", "netCashRatio", "ahComparison",
    "screenValueWhitelist", "validateWhitelist", "valuePodEntryGate",
    "computeBarbell", "barbellRebalance",
    "fmtPct", "fmtSignedPct", "fmtSigma", "fmtYuan", "fmtCentsAsYuan", "fmtNum"
  ].forEach(function (fn) {
    ok(typeof VA[fn] === "function", "API exports function " + fn);
  });
  [
    "HANDOFF_BASELINE", "ERP_SIGMA_BANDS", "ERP_ZONES", "ERP_HISTORY_DEFAULTS", "DIVIDEND_TAX_DEFAULTS", "AH_ALERT_DEFAULTS",
    "VALUE_TRAP_THRESHOLDS", "NET_CASH_THRESHOLDS", "MOAT_TYPES", "WHITELIST_CRITERIA", "WHITELIST_SEED",
    "VALUE_POD_GATE_DEFAULTS", "BARBELL_DEFAULTS"
  ].forEach(function (k) {
    ok(VA[k] && typeof VA[k] === "object" && Object.isFrozen(VA[k]), "API exports frozen constant " + k);
  });

  // ───────────────────────────── 2. 交接文档基准（唯一允许内嵌的市场常数） ─────────────────────────────
  const HB = VA.HANDOFF_BASELINE;
  ok(HB.asOf === "2026-12-09", "HANDOFF_BASELINE.asOf is 2026-12-09");
  ok(HB.stale === true && HB.live === false, "HANDOFF_BASELINE is flagged stale / not live");
  ok(HB.bond10yPctLow === 1.55 && HB.bond10yPctHigh === 1.57, "baseline 10Y bond range is 1.55%~1.57%");
  ok(near(HB.bond10yPctMid, 1.56), "baseline 10Y midpoint is 1.56% (~1.56% in handoff GC-18 row)");
  ok(HB.csi300EarningsYieldPct === 7.48, "baseline CSI300 earnings yield is 7.48%");
  ok(typeof HB.source === "string" && HB.source.includes("交接文档"), "baseline names the handoff document as its source");
  ok(typeof HB.label === "string" && HB.label.includes("非实时") && HB.label.includes("2026-12"), "baseline label says 2026-12 口径 / 非实时");
  const hb = VA.handoffBaselineErp();
  ok(near(hb.erpPct, 5.92), "baseline ERP = 7.48 - 1.56 = 5.92pp");
  ok(Array.isArray(hb.erpPctRange) && near(hb.erpPctRange[0], 5.91) && near(hb.erpPctRange[1], 5.93), "baseline ERP range uses both ends of the bond range");
  ok(hb.stale === true && hb.asOf === "2026-12-09" && hb.source === HB.source, "baseline ERP carries stale/asOf/source");
  ok(hb.zone === "unknown" && hb.z === null, "baseline ERP has no history => zone unknown (no invented sigma)");

  // ───────────────────────────── 3. computeErp ─────────────────────────────
  let r = VA.computeErp(Object.assign({ pe300: 12.5, bond10yPct: 2 }, FIXTURE_META));
  ok(near(r.earningsYieldPct, 8) && near(r.erpPct, 6), "ERP: PE 12.5 => E/P 8%, minus 2% bond = 6pp");
  ok(r.basis === "PE_TTM" && r.ok === true, "ERP basis is PE_TTM");
  ok(r.missing.length === 0 && r.invalid.length === 0, "ERP: nothing missing or invalid");
  ok(r.asOf === "2099-01-01" && r.source === FIXTURE_META.source && r.stale === null, "ERP carries asOf/source; stale unknown => null");
  r = VA.computeErp({ earningsYieldPct: 8, bond10yPct: 2, stale: true });
  ok(near(r.erpPct, 6) && r.basis === "EARNINGS_YIELD" && r.pe300 === null, "ERP accepts earningsYieldPct directly");
  ok(r.stale === true && r.asOf === null && r.source === null, "ERP passes stale flag through; absent asOf/source => null");
  r = VA.computeErp({ pe300: 10, earningsYieldPct: 8, bond10yPct: 2 });
  ok(near(r.erpPct, 8) && r.basis === "PE_TTM", "when both are given the PE definition wins");
  r = VA.computeErp({ pe300: "12.5", bond10yPct: "2" });
  ok(near(r.erpPct, 6), "numeric strings are accepted");
  r = VA.computeErp({ pe300: 12.5, bond10yPct: 0 });
  ok(near(r.erpPct, 8) && r.ok === true, "zero bond yield is a valid input");
  r = VA.computeErp({ pe300: 12.5, bond10yPct: -0.5 });
  ok(near(r.erpPct, 8.5), "negative bond yield is a valid input");
  r = VA.computeErp({ pe300: 12.5 });
  ok(r.erpPct === null && r.ok === false && sameList(r.missing, ["bond10yPct"]) && near(r.earningsYieldPct, 8), "missing bond => ERP null + missing list, E/P still reported");
  r = VA.computeErp({ bond10yPct: 2 });
  ok(r.erpPct === null && sameList(r.missing, ["pe300"]) && r.earningsYieldPct === null, "missing PE and E/P => null + missing pe300");
  r = VA.computeErp({});
  ok(r.erpPct === null && sameList(r.missing, ["pe300", "bond10yPct"]), "empty input => both missing");
  [null, undefined, 42, "x"].forEach(function (bad) {
    const rr = VA.computeErp(bad);
    ok(rr.erpPct === null && rr.ok === false && rr.missing.length === 2, "computeErp tolerates non-object input " + String(bad));
  });
  r = VA.computeErp({ pe300: 0, bond10yPct: 2 });
  ok(r.erpPct === null && sameList(r.invalid, ["pe300"]) && r.missing.length === 0, "PE = 0 is invalid, not estimated");
  r = VA.computeErp({ pe300: -8, bond10yPct: 2 });
  ok(r.erpPct === null && sameList(r.invalid, ["pe300"]), "negative PE is invalid");
  r = VA.computeErp({ pe300: -8, earningsYieldPct: 8, bond10yPct: 2 });
  ok(r.erpPct === null && sameList(r.invalid, ["pe300"]), "an invalid PE is not silently replaced by the E/P fallback");
  r = VA.computeErp({ pe300: NaN, bond10yPct: 2 });
  ok(r.erpPct === null && sameList(r.missing, ["pe300"]), "NaN PE counts as missing");
  r = VA.computeErp({ pe300: NaN, earningsYieldPct: 8, bond10yPct: 2 });
  ok(near(r.erpPct, 6) && r.basis === "EARNINGS_YIELD", "NaN PE falls back to a supplied E/P");
  r = VA.computeErp({ pe300: Infinity, bond10yPct: 2 });
  ok(r.erpPct === null && sameList(r.missing, ["pe300"]), "Infinity PE counts as missing");
  r = VA.computeErp({ pe300: 12.5, bond10yPct: NaN });
  ok(r.erpPct === null && sameList(r.missing, ["bond10yPct"]), "NaN bond counts as missing");
  r = VA.computeErp({ pe300: 12.5, bond10yPct: "" });
  ok(r.erpPct === null && sameList(r.missing, ["bond10yPct"]), "empty-string bond counts as missing");
  r = VA.computeErp({ pe300: true, bond10yPct: false });
  ok(r.erpPct === null && r.missing.length === 2, "booleans are not numbers");
  const erpIn = { pe300: 12.5, bond10yPct: 2 };
  const erpInJson = JSON.stringify(erpIn);
  VA.computeErp(erpIn);
  ok(JSON.stringify(erpIn) === erpInJson, "computeErp does not mutate its input");
  ok(JSON.stringify(VA.computeErp(erpIn)) === JSON.stringify(VA.computeErp(erpIn)), "computeErp is deterministic");

  // ───────────────────────────── 4. classifyErpZone：每一条边界 ─────────────────────────────
  const Z = function (erp) { return VA.classifyErpZone({ erpPct: erp, meanPct: 5, sdPct: 1 }); };
  r = Z(3.99);
  ok(r.zone === "bubble" && near(r.z, -1.01) && r.label.includes("泡沫兑现区"), "z=-1.01 => 泡沫兑现区");
  r = Z(4);
  ok(r.zone === "neutral" && near(r.z, -1) && r.label.includes("中性"), "z=-1 exactly => 中性 (bubble is strictly below -1σ)");
  ok(Z(5).zone === "neutral" && near(Z(5).z, 0), "z=0 => 中性");
  ok(Z(5.99).zone === "neutral", "z=0.99 => 中性");
  r = Z(6);
  ok(r.zone === "undervalued" && near(r.z, 1) && r.label.includes("偏低估配置区"), "z=+1 exactly => 偏低估配置区");
  ok(Z(6.49).zone === "undervalued", "z=+1.49 => 偏低估配置区");
  r = Z(6.5);
  ok(r.zone === "black_swan_bottom" && near(r.z, 1.5) && r.label.includes("历史级黑天鹅底部重仓区") && r.beyondTwoSigma === false, "z=+1.5 exactly => 历史级黑天鹅底部重仓区");
  ok(Z(6.99).zone === "black_swan_bottom" && Z(6.99).beyondTwoSigma === false, "z=+1.99 => black swan zone, not beyond 2σ");
  r = Z(7);
  ok(r.zone === "black_swan_bottom" && r.beyondTwoSigma === true, "z=+2 exactly => black swan zone, beyondTwoSigma");
  ok(Z(9).zone === "black_swan_bottom" && Z(9).beyondTwoSigma === true, "z=+4 => still black swan zone (and above)");
  ok(Z(-3).zone === "bubble", "deeply negative ERP => 泡沫兑现区");
  r = Z(6);
  ok(r.bands && near(r.bands.minus1Pct, 4) && near(r.bands.plus1Pct, 6) && near(r.bands.plus1_5Pct, 6.5) && near(r.bands.plus2Pct, 7) && near(r.bands.meanPct, 5), "bands expose mean, -1σ, +1σ, +1.5σ, +2σ levels");
  ok(typeof r.text === "string" && r.text.length > 0 && r.missing.length === 0, "zone result has explanatory text");
  // 浮点边界：5.3 - 0.7 在二进制下略小于 -1σ，不能因此误判为泡沫区
  r = VA.classifyErpZone({ erpPct: 5.3 - 0.7, meanPct: 5.3, sdPct: 0.7 });
  ok(r.zone === "neutral" && r.z === -1, "float noise at exactly -1σ still classifies as 中性");
  r = VA.classifyErpZone({ erpPct: 5.3 + 0.7 * 1.5, meanPct: 5.3, sdPct: 0.7 });
  ok(r.zone === "black_swan_bottom" && r.z === 1.5, "float noise at exactly +1.5σ still classifies as black swan zone");
  // 无历史 → unknown，但原始 ERP 仍然带回
  r = VA.classifyErpZone({ erpPct: 6 });
  ok(r.zone === "unknown" && r.z === null && r.erpPct === 6 && sameList(r.missing, ["meanPct", "sdPct"]) && r.bands === null, "no history => zone unknown, raw ERP preserved");
  ok(r.label.includes("未知") && r.beyondTwoSigma === null, "unknown zone is labelled as unknown");
  r = VA.classifyErpZone({ erpPct: 6, meanPct: 5 });
  ok(r.zone === "unknown" && sameList(r.missing, ["sdPct"]), "missing sd => unknown");
  r = VA.classifyErpZone({ erpPct: 6, meanPct: 5, sdPct: 0 });
  ok(r.zone === "unknown" && sameList(r.invalid, ["sdPct"]) && r.z === null, "sd = 0 => unknown (cannot z-score)");
  r = VA.classifyErpZone({ erpPct: 6, meanPct: 5, sdPct: -1 });
  ok(r.zone === "unknown" && sameList(r.invalid, ["sdPct"]), "negative sd => unknown");
  r = VA.classifyErpZone({ meanPct: 5, sdPct: 1 });
  ok(r.zone === "unknown" && r.erpPct === null && sameList(r.missing, ["erpPct"]), "missing ERP => unknown");
  r = VA.classifyErpZone({ erpPct: NaN, meanPct: NaN, sdPct: NaN });
  ok(r.zone === "unknown" && r.missing.length === 3, "all NaN => unknown with three missing fields");
  ok(VA.classifyErpZone(null).zone === "unknown", "classifyErpZone tolerates null input");
  r = VA.classifyErpZone(Object.assign({ erpPct: 6, meanPct: 5, sdPct: 1 }, FIXTURE_META));
  ok(r.asOf === "2099-01-01" && r.source === FIXTURE_META.source, "zone result carries asOf/source");
  ok(VA.ERP_SIGMA_BANDS.bubbleBelow === -1 && VA.ERP_SIGMA_BANDS.undervaluedFrom === 1 && VA.ERP_SIGMA_BANDS.blackSwanFrom === 1.5 && VA.ERP_SIGMA_BANDS.blackSwanUpper === 2, "sigma band constants match the handoff document");
  ["bubble", "neutral", "undervalued", "black_swan_bottom", "unknown"].forEach(function (id) {
    ok(VA.ERP_ZONES[id] && typeof VA.ERP_ZONES[id].label === "string", "ERP_ZONES defines " + id);
  });

  // ───────────────────────────── 5. erpHistoryStats ─────────────────────────────
  function monthlySeries(startYear, months, valueAt) {
    const out = [];
    for (let i = 0; i < months; i++) {
      const y = startYear + Math.floor(i / 12);
      const m = (i % 12) + 1;
      out.push({ date: y + "-" + String(m).padStart(2, "0") + "-15", erpPct: valueAt(i) });
    }
    return out;
  }
  const alt = function (i) { return i % 2 === 0 ? 4 : 6; };
  const s120 = monthlySeries(2090, 120, alt); // 2090-01-15 .. 2099-12-15，样例序列
  let st = VA.erpHistoryStats(s120);
  ok(st.sufficient === true && st.n === 120, "120 monthly points spanning ~9.9y are sufficient");
  ok(near(st.meanPct, 5) && near(st.sdPct, Math.sqrt(120 / 119)), "mean 5 and sample sd sqrt(120/119)");
  ok(st.minPct === 4 && st.maxPct === 6, "min / max reported");
  ok(st.firstDate === "2090-01-15" && st.lastDate === "2099-12-15" && st.latestDate === "2099-12-15", "first/last dates reported");
  ok(st.spanYears > 9.9 && st.spanYears < 9.93, "span in years computed from the dates");
  ok(st.latestErpPct === 6 && near(st.percentile, 75), "latest point percentile uses mid-rank (60 below + half of 60 equal)");
  ok(st.bands && near(st.bands.plus1Pct, 5 + Math.sqrt(120 / 119)) && near(st.bands.minus1Pct, 5 - Math.sqrt(120 / 119)), "history stats expose sigma bands");
  ok(st.asOf === "2099-12-15" && st.reason === null && st.dropped === 0, "stats asOf = last date in series");
  ok(near(VA.erpHistoryStats(s120, { currentErpPct: 7 }).percentile, 100), "current above all history => 100th percentile");
  ok(near(VA.erpHistoryStats(s120, { currentErpPct: 3 }).percentile, 0), "current below all history => 0th percentile");
  ok(near(VA.erpHistoryStats(s120, { currentErpPct: 5 }).percentile, 50), "current in the middle => 50th percentile");
  ok(VA.erpHistoryStats(s120, { source: "FIXTURE" }).source === "FIXTURE", "stats carry a supplied source");
  ok(VA.erpHistoryStats(s120, { stale: true }).stale === true && VA.erpHistoryStats(s120).stale === null && VA.erpHistoryStats([], { stale: true }).stale === true, "stats carry the stale flag");
  ok(VA.erpHistoryStats(s120, { asOf: "2099-12-31" }).asOf === "2099-12-31", "an explicit asOf overrides the last series date");
  // 样本不足
  st = VA.erpHistoryStats(s120.slice(1));
  ok(st.sufficient === false && st.n === 119 && st.meanPct === null && st.sdPct === null && st.percentile === null && st.bands === null, "119 points < 120 minimum => unknown, no stats");
  ok(typeof st.reason === "string" && st.reason.includes("119") && st.reason.includes("120"), "insufficient reason quotes the counts");
  // 样本数够但时间跨度不够：120 个连续日数据不能冒充近 10 年
  const daily = [];
  for (let i = 0; i < 120; i++) {
    const day = (i % 28) + 1;
    const month = Math.floor(i / 28) + 1;
    daily.push({ date: "2099-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0"), erpPct: alt(i) });
  }
  st = VA.erpHistoryStats(daily);
  ok(st.sufficient === false && st.n === 120 && st.meanPct === null, "120 daily points over <1y do not qualify as a 10-year history");
  ok(typeof st.reason === "string" && st.reason.includes("跨度"), "short-span reason mentions 跨度");
  st = VA.erpHistoryStats(daily, { minSpanYears: 0, minSamples: 100 });
  ok(st.sufficient === true && near(st.meanPct, 5), "explicit override of minSpanYears/minSamples is honoured");
  // 只取最近 windowYears 年
  const s180 = monthlySeries(2085, 180, function (i) { return i < 59 ? 50 : alt(i); }); // 2085-01 .. 2099-12
  st = VA.erpHistoryStats(s180);
  ok(st.sufficient === true && st.n === 121 && st.maxPct === 6 && st.firstDate === "2089-12-15", "only the trailing 10-year window is used");
  ok(VA.erpHistoryStats(s180, { windowYears: 15, minSpanYears: 14 }).maxPct === 50, "windowYears override widens the window");
  // 脏数据
  const dirty = s120.concat([{ date: "2095-06-20", erpPct: NaN }, { date: "not-a-date", erpPct: 5 }, null, { date: "2095-06-21" }]);
  st = VA.erpHistoryStats(dirty);
  ok(st.sufficient === true && st.n === 120 && st.dropped === 4 && near(st.meanPct, 5), "NaN values, bad dates and null rows are dropped and counted");
  const reversed = s120.slice().reverse();
  const reversedFirst = reversed[0];
  st = VA.erpHistoryStats(reversed);
  ok(st.lastDate === "2099-12-15" && st.latestErpPct === 6 && reversed[0] === reversedFirst && reversed.length === 120, "unsorted input is sorted internally without mutating the caller's array");
  [null, undefined, "x", {}, []].forEach(function (bad) {
    const rr = VA.erpHistoryStats(bad);
    ok(rr.sufficient === false && rr.n === 0 && rr.meanPct === null && typeof rr.reason === "string", "erpHistoryStats handles empty / non-array input");
  });
  st = VA.erpHistoryStats(monthlySeries(2090, 120, function () { return 5; }));
  ok(st.sufficient === true && st.sdPct === 0, "constant series has sd 0");
  ok(VA.classifyErpZone({ erpPct: 6, meanPct: st.meanPct, sdPct: st.sdPct }).zone === "unknown", "sd 0 history cannot produce a zone");
  ok(VA.ERP_HISTORY_DEFAULTS.windowYears === 10 && VA.ERP_HISTORY_DEFAULTS.minSamples === 120 && VA.ERP_HISTORY_DEFAULTS.minSpanYears === 9.5, "history defaults: 10y window, >=120 samples, >=9.5y span");

  // ───────────────────────────── 6. erpThermometer（组合） ─────────────────────────────
  let th = VA.erpThermometer(Object.assign({ pe300: 12.5, bond10yPct: 1, history: s120 }, FIXTURE_META));
  ok(near(th.erpPct, 7) && th.zone === "black_swan_bottom" && near(th.z, 2 / Math.sqrt(120 / 119), 1e-3), "thermometer: ERP 7 vs mean 5 / sd ~1.004 => black swan zone");
  ok(near(th.percentile, 100) && th.historyStats && th.historyStats.n === 120, "thermometer reports percentile of the current ERP within supplied history");
  ok(th.asOf === "2099-01-01" && th.source === FIXTURE_META.source && Array.isArray(th.missing), "thermometer carries meta");
  th = VA.erpThermometer({ pe300: 12.5, bond10yPct: 2, meanPct: 5, sdPct: 1 });
  ok(th.zone === "undervalued" && near(th.z, 1) && th.historyStats === null && th.percentile === null, "thermometer accepts pipeline-supplied mean / sd");
  th = VA.erpThermometer({ pe300: 12.5, bond10yPct: 2 });
  ok(th.zone === "unknown" && near(th.erpPct, 6) && th.z === null, "thermometer without history => unknown zone but raw ERP");
  th = VA.erpThermometer({ pe300: 12.5, bond10yPct: 2, history: s120.slice(0, 30) });
  ok(th.zone === "unknown" && near(th.erpPct, 6) && th.historyStats.sufficient === false && typeof th.text === "string" && th.text.includes("30"), "thermometer with too little history => unknown, reason surfaced");
  th = VA.erpThermometer({ bond10yPct: 2, history: s120 });
  ok(th.zone === "unknown" && th.erpPct === null && has(th.missing, "pe300"), "thermometer with missing PE => unknown + missing");
  ok(VA.erpThermometer(null).zone === "unknown", "thermometer tolerates null input");

  // ───────────────────────────── 7. shareholderYield ─────────────────────────────
  const syBase = { fcf: 80, ev: 1000, dividends: 30, buybackCancelled: 20, marketCap: 1000 };
  r = VA.shareholderYield(Object.assign({}, syBase, FIXTURE_META));
  ok(near(r.fcfYieldPct, 8), "FCF yield = 80 / 1000 = 8%");
  ok(near(r.dividendYieldPct, 3) && near(r.cancelledBuybackYieldPct, 2) && near(r.shareholderYieldPct, 5), "shareholder yield = (30 + 20) / 1000 = 5%");
  ok(r.missing.length === 0 && r.invalid.length === 0 && r.asOf === "2099-01-01" && r.source === FIXTURE_META.source, "shareholder yield carries meta");
  r = VA.shareholderYield(Object.assign({}, syBase, { buybackNonCancelled: 40 }));
  ok(near(r.shareholderYieldPct, 5) && r.excludedBuyback === 40, "non-cancelled buybacks are reported but never counted");
  ok(r.notes.some(function (n) { return n.includes("不计入"); }), "note explains that non-cancelled buybacks are excluded");
  r = VA.shareholderYield({ fcf: 80, ev: 1000, dividends: 30, marketCap: 1000 });
  ok(r.shareholderYieldPct === null && sameList(r.missing, ["buybackCancelled"]) && near(r.dividendYieldPct, 3) && near(r.fcfYieldPct, 8) && r.cancelledBuybackYieldPct === null, "missing cancelled-buyback amount is not assumed to be 0");
  r = VA.shareholderYield(Object.assign({}, syBase, { buybackCancelled: 0 }));
  ok(near(r.shareholderYieldPct, 3) && r.cancelledBuybackYieldPct === 0, "explicit zero buyback is valid");
  r = VA.shareholderYield(Object.assign({}, syBase, { ev: 0 }));
  ok(r.fcfYieldPct === null && sameList(r.invalid, ["ev"]) && near(r.shareholderYieldPct, 5), "EV = 0 => FCF yield null; other side still computed");
  r = VA.shareholderYield(Object.assign({}, syBase, { ev: -100 }));
  ok(r.fcfYieldPct === null && sameList(r.invalid, ["ev"]), "negative EV => FCF yield null");
  r = VA.shareholderYield(Object.assign({}, syBase, { marketCap: 0 }));
  ok(r.shareholderYieldPct === null && r.dividendYieldPct === null && sameList(r.invalid, ["marketCap"]) && near(r.fcfYieldPct, 8), "market cap = 0 => shareholder yield null");
  r = VA.shareholderYield(Object.assign({}, syBase, { fcf: -80 }));
  ok(near(r.fcfYieldPct, -8), "negative FCF gives a negative yield (valid, informative)");
  r = VA.shareholderYield(Object.assign({}, syBase, { dividends: -1 }));
  ok(r.shareholderYieldPct === null && sameList(r.invalid, ["dividends"]), "negative dividends are invalid");
  r = VA.shareholderYield(Object.assign({}, syBase, { buybackCancelled: -1 }));
  ok(r.shareholderYieldPct === null && sameList(r.invalid, ["buybackCancelled"]), "negative buyback is invalid");
  r = VA.shareholderYield(Object.assign({}, syBase, { fcf: NaN }));
  ok(r.fcfYieldPct === null && sameList(r.missing, ["fcf"]), "NaN FCF is missing");
  r = VA.shareholderYield({});
  ok(r.fcfYieldPct === null && r.shareholderYieldPct === null && sameList(r.missing, ["fcf", "ev", "dividends", "buybackCancelled", "marketCap"]), "empty input => five missing fields");
  ok(VA.shareholderYield(null).missing.length === 5, "shareholderYield tolerates null input");

  // ───────────────────────────── 8. detectValueTrap ─────────────────────────────
  const clean = { cashToMarketCapPct: 10, payoutRatioPct: 50, yearsWithoutDividend: 0, relatedPartyAcquisitions: 0, fcfYieldPct: 6, shareholderYieldPct: 4 };
  let vt = VA.detectValueTrap(Object.assign({}, clean, FIXTURE_META));
  ok(vt.isTrap === false && vt.triggeredIds.length === 0 && vt.watchIds.length === 0 && vt.missing.length === 0, "clean fixture => no trap flags");
  ok(vt.flags.length === 3 && vt.flags.every(function (f) { return f.triggered === false; }), "three rules evaluated, none triggered");
  ok(vt.asOf === "2099-01-01" && vt.source === FIXTURE_META.source, "value-trap result carries meta");
  vt = VA.detectValueTrap(Object.assign({}, clean, { cashToMarketCapPct: 40, payoutRatioPct: 0, yearsWithoutDividend: 5, shareholderYieldPct: 0 }));
  ok(vt.isTrap === true && has(vt.triggeredIds, "cash_hoarding_no_payout") && vt.label === "伪低估价值陷阱", "big cash + 5 years without dividend => 伪低估价值陷阱");
  ok(vt.flags.filter(function (f) { return f.id === "cash_hoarding_no_payout"; })[0].detail.includes("40"), "flag detail quotes the numbers");
  vt = VA.detectValueTrap(Object.assign({}, clean, { cashToMarketCapPct: 40, payoutRatioPct: 5 }));
  ok(vt.isTrap === true && has(vt.triggeredIds, "cash_hoarding_no_payout"), "big cash + token payout ratio => trap even if a dividend is paid every year");
  vt = VA.detectValueTrap(Object.assign({}, clean, { cashToMarketCapPct: 40 }));
  ok(vt.isTrap === false, "big cash with a real payout is not a trap");
  vt = VA.detectValueTrap(Object.assign({}, clean, { cashToMarketCapPct: 30, yearsWithoutDividend: 3 }));
  ok(vt.isTrap === true, "boundaries are inclusive: cash = 30% and 3 years without dividend triggers");
  vt = VA.detectValueTrap(Object.assign({}, clean, { cashToMarketCapPct: 29.99, yearsWithoutDividend: 9 }));
  ok(vt.isTrap === false, "cash just under the threshold does not trigger the hoarding rule");
  vt = VA.detectValueTrap(Object.assign({}, clean, { relatedPartyAcquisitions: 3 }));
  ok(vt.isTrap === true && sameList(vt.triggeredIds, ["related_party_asset_purchases"]), "frequent related-party asset purchases => trap");
  ok(VA.detectValueTrap(Object.assign({}, clean, { relatedPartyAcquisitions: 2 })).isTrap === true, "2 related-party purchases is already 'frequent'");
  ok(VA.detectValueTrap(Object.assign({}, clean, { relatedPartyAcquisitions: 1 })).isTrap === false, "a single related-party purchase does not trigger");
  ok(VA.detectValueTrap(Object.assign({}, clean, { relatedPartyAcquisitions: 1 }), { relatedPartyAcquisitionsMin: 1 }).isTrap === true, "thresholds are overridable");
  vt = VA.detectValueTrap(Object.assign({}, clean, { fcfYieldPct: 10, shareholderYieldPct: 0.5 }));
  ok(vt.isTrap === false && sameList(vt.watchIds, ["fcf_not_returned"]), "cheap-looking FCF yield with near-zero shareholder yield => watch flag only");
  ok(vt.flags.filter(function (f) { return f.id === "fcf_not_returned"; })[0].severity === "watch", "fcf_not_returned is watch-severity");
  vt = VA.detectValueTrap({});
  ok(vt.isTrap === null && vt.label.includes("数据不足") && has(vt.missing, "cashToMarketCapPct") && has(vt.missing, "relatedPartyAcquisitions"), "no data => isTrap null (unknown is not 'clean')");
  vt = VA.detectValueTrap({ relatedPartyAcquisitions: 0 });
  ok(vt.isTrap === null, "one rule clean + one rule unknown => still unknown");
  vt = VA.detectValueTrap({ relatedPartyAcquisitions: 3 });
  ok(vt.isTrap === true, "a triggered rule decides even when other inputs are missing");
  vt = VA.detectValueTrap({ cashToMarketCapPct: 10, relatedPartyAcquisitions: 0 });
  ok(vt.isTrap === false, "small cash pile settles the hoarding rule without payout data");
  ok(has(vt.missing, "fcfYieldPct") && has(vt.missing, "shareholderYieldPct"), "watch-rule gaps are still listed as missing");
  vt = VA.detectValueTrap({ cashToMarketCapPct: 40, yearsWithoutDividend: 0, relatedPartyAcquisitions: 0 });
  ok(vt.isTrap === null && has(vt.missing, "payoutRatioPct"), "big cash + pays yearly + unknown payout ratio => unknown, not a pass");
  vt = VA.detectValueTrap({ cashToMarketCapPct: 40, yearsWithoutDividend: -1, payoutRatioPct: 50, relatedPartyAcquisitions: 0 });
  ok(vt.isTrap === null && has(vt.invalid, "yearsWithoutDividend"), "negative yearsWithoutDividend is invalid => unknown");
  vt = VA.detectValueTrap({ cashToMarketCapPct: NaN, relatedPartyAcquisitions: NaN });
  ok(vt.isTrap === null, "NaN inputs => unknown");
  ok(VA.detectValueTrap(null).isTrap === null, "detectValueTrap tolerates null input");
  ok(VA.VALUE_TRAP_THRESHOLDS.cashHeavyPct === 30 && VA.VALUE_TRAP_THRESHOLDS.noDividendYears === 3 && VA.VALUE_TRAP_THRESHOLDS.relatedPartyAcquisitionsMin === 2, "value-trap thresholds exported");

  // ───────────────────────────── 9. netCashRatio ─────────────────────────────
  const ncBase = { cash: 300, tradingFinancialAssets: 100, interestBearingDebt: 150, offBalanceGuarantees: 50, marketCap: 1000 };
  r = VA.netCashRatio(Object.assign({}, ncBase, FIXTURE_META));
  ok(r.netCash === 200 && near(r.netCashRatioPct, 20) && r.tier === "net_cash", "net cash = 300 + 100 - 150 - 50 = 200 => 20% of market cap");
  ok(r.asOf === "2099-01-01" && r.missing.length === 0 && typeof r.text === "string", "net cash result carries meta + text");
  r = VA.netCashRatio(Object.assign({}, ncBase, { cash: 500 }));
  ok(near(r.netCashRatioPct, 40) && r.tier === "heavy_cushion", "40% => heavy cushion");
  r = VA.netCashRatio(Object.assign({}, ncBase, { cash: 400 }));
  ok(near(r.netCashRatioPct, 30) && r.tier === "heavy_cushion", "exactly 30% => heavy cushion (inclusive)");
  r = VA.netCashRatio(Object.assign({}, ncBase, { interestBearingDebt: 600 }));
  ok(r.netCash === -250 && near(r.netCashRatioPct, -25) && r.tier === "net_debt", "debt above cash => net debt tier");
  r = VA.netCashRatio(Object.assign({}, ncBase, { interestBearingDebt: 350 }));
  ok(r.netCash === 0 && r.netCashRatioPct === 0 && r.tier === "net_cash", "zero net cash sits in the non-negative tier");
  r = VA.netCashRatio({ cash: 300, tradingFinancialAssets: 100, interestBearingDebt: 150, marketCap: 1000 });
  ok(r.netCashRatioPct === null && r.netCash === null && r.tier === "unknown" && sameList(r.missing, ["offBalanceGuarantees"]), "missing off-balance guarantees are NOT assumed to be zero");
  r = VA.netCashRatio(Object.assign({}, ncBase, { offBalanceGuarantees: 0 }));
  ok(near(r.netCashRatioPct, 25), "explicit zero guarantees is valid");
  r = VA.netCashRatio(Object.assign({}, ncBase, { marketCap: 0 }));
  ok(r.netCashRatioPct === null && sameList(r.invalid, ["marketCap"]), "market cap 0 => null");
  r = VA.netCashRatio(Object.assign({}, ncBase, { cash: -5 }));
  ok(r.netCashRatioPct === null && sameList(r.invalid, ["cash"]), "negative cash => invalid");
  r = VA.netCashRatio(Object.assign({}, ncBase, { interestBearingDebt: NaN }));
  ok(r.netCashRatioPct === null && sameList(r.missing, ["interestBearingDebt"]), "NaN debt => missing");
  ok(VA.netCashRatio({}).missing.length === 5 && VA.netCashRatio(null).missing.length === 5, "empty / null input => five missing fields");
  ok(VA.netCashRatio(ncBase, { heavyPct: 15 }).tier === "heavy_cushion", "heavy-cushion threshold is overridable");
  ok(VA.NET_CASH_THRESHOLDS.heavyPct === 30, "net-cash threshold exported");

  // ───────────────────────────── 10. ahComparison ─────────────────────────────
  const ahBase = { aPriceCny: 12, hPriceHkd: 10, hkdCnyRate: 0.9, dpsCny: 0.6 };
  let ah = VA.ahComparison(Object.assign({}, ahBase, FIXTURE_META));
  ok(near(ah.hPriceCny, 9), "H price in CNY = 10 * 0.9 = 9");
  ok(near(ah.aPremiumPct, 33.3333) && near(ah.hDiscountPct, 25), "A premium 33.33%, H discount 25%");
  ok(near(ah.aDividendYieldPct, 5) && near(ah.hDividendYieldPct, 6.6667), "pre-tax yields: A 5%, H 6.67%");
  ok(ah.holderType === "MAINLAND_INDIVIDUAL" && ah.hShareClass === "H_SHARE" && ah.aHoldingPeriod === "GT_1Y", "defaults: mainland individual, H-share, A held > 1 year");
  ok(ah.aTaxRatePct === 0 && ah.hTaxRatePct === 20, "default tax path: A 0% (>1y), H-share via 港股通 20%");
  ok(near(ah.aAfterTaxYieldPct, 5) && near(ah.hAfterTaxYieldPct, 5.3333) && near(ah.afterTaxYieldGapPct, 0.3333), "after-tax yields: A 5%, H 5.33%, gap +0.33pp");
  ok(Array.isArray(ah.assumptions) && ah.assumptions.length >= 2 && ah.assumptions.join("").includes("20") && ah.assumptions.join("").includes("港股通"), "tax assumptions are spelled out in text");
  ok(ah.asOf === "2099-01-01" && ah.source === FIXTURE_META.source && ah.missing.length === 0 && ah.invalid.length === 0, "AH result carries meta");
  ah = VA.ahComparison(Object.assign({}, ahBase, { hShareClass: "RED_CHIP" }));
  ok(ah.hTaxRatePct === 28 && near(ah.hAfterTaxYieldPct, 4.8), "red-chip path: 28% => H after-tax 4.8%");
  ok(near(ah.afterTaxYieldGapPct, -0.2), "red-chip after-tax yield falls below A in this fixture");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aHoldingPeriod: "M1_TO_1Y" }));
  ok(ah.aTaxRatePct === 10 && near(ah.aAfterTaxYieldPct, 4.5), "A held 1 month–1 year: 10%");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aHoldingPeriod: "LT_1M" }));
  ok(ah.aTaxRatePct === 20 && near(ah.aAfterTaxYieldPct, 4), "A held < 1 month: 20%");
  ah = VA.ahComparison(Object.assign({}, ahBase, { taxRates: { hShareConnectPct: 10 } }));
  ok(ah.hTaxRatePct === 10 && near(ah.hAfterTaxYieldPct, 6) && ah.aTaxRatePct === 0, "named tax defaults are overridable one by one");
  ah = VA.ahComparison(Object.assign({}, ahBase, { taxRates: { aDividendTaxPct: 5, hDividendTaxPct: 15 } }));
  ok(ah.aTaxRatePct === 5 && ah.hTaxRatePct === 15 && near(ah.aAfterTaxYieldPct, 4.75) && near(ah.hAfterTaxYieldPct, 5.6667), "direct per-side tax overrides win");
  ah = VA.ahComparison(Object.assign({}, ahBase, { holderType: "CUSTOM", taxRates: { aDividendTaxPct: 5, hDividendTaxPct: 15 } }));
  ok(ah.holderType === "CUSTOM" && near(ah.aAfterTaxYieldPct, 4.75) && near(ah.hAfterTaxYieldPct, 5.6667), "CUSTOM holder path uses caller-supplied rates");
  ah = VA.ahComparison(Object.assign({}, ahBase, { holderType: "CUSTOM" }));
  ok(ah.aAfterTaxYieldPct === null && ah.hAfterTaxYieldPct === null && has(ah.missing, "taxRates.aDividendTaxPct") && has(ah.missing, "taxRates.hDividendTaxPct"), "CUSTOM holder without rates => after-tax null, no default smuggled in");
  ok(near(ah.aPremiumPct, 33.3333) && near(ah.aDividendYieldPct, 5), "CUSTOM without rates still reports price gap and pre-tax yields");
  ah = VA.ahComparison(Object.assign({}, ahBase, { holderType: "ALIEN" }));
  ok(ah.aAfterTaxYieldPct === null && has(ah.invalid, "holderType") && near(ah.hDiscountPct, 25), "unknown holderType => invalid, after-tax null");
  ah = VA.ahComparison(Object.assign({}, ahBase, { hShareClass: "B_SHARE" }));
  ok(ah.hAfterTaxYieldPct === null && has(ah.invalid, "hShareClass") && near(ah.aAfterTaxYieldPct, 5), "unknown share class => H after-tax null");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aHoldingPeriod: "FOREVER" }));
  ok(ah.aAfterTaxYieldPct === null && has(ah.invalid, "aHoldingPeriod") && near(ah.hAfterTaxYieldPct, 5.3333), "unknown holding period => A after-tax null");
  ah = VA.ahComparison(Object.assign({}, ahBase, { taxRates: { hShareConnectPct: 120 } }));
  ok(ah.hAfterTaxYieldPct === null && has(ah.invalid, "taxRates.hShareConnectPct"), "tax rate above 100% is invalid");
  ah = VA.ahComparison({ aPriceCny: 12, hPriceHkd: 10, hkdCnyRate: 0.9 });
  ok(ah.aDividendYieldPct === null && ah.hAfterTaxYieldPct === null && sameList(ah.missing, ["dpsCny"]) && near(ah.aPremiumPct, 33.3333), "missing DPS => yields null, premium still computed");
  ah = VA.ahComparison(Object.assign({}, ahBase, { dpsCny: 0 }));
  ok(ah.aDividendYieldPct === 0 && ah.hAfterTaxYieldPct === 0, "zero DPS is valid");
  ah = VA.ahComparison({ aPriceCny: 12, hPriceHkd: 10, dpsCny: 0.6 });
  ok(ah.hPriceCny === null && ah.aPremiumPct === null && ah.hDiscountPct === null && ah.hDividendYieldPct === null && sameList(ah.missing, ["hkdCnyRate"]), "missing FX rate => no cross-market numbers");
  ok(near(ah.aDividendYieldPct, 5), "A-side yield does not need the FX rate");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aPriceCny: 0 }));
  ok(ah.aPremiumPct === null && has(ah.invalid, "aPriceCny"), "A price 0 => invalid");
  ah = VA.ahComparison(Object.assign({}, ahBase, { hPriceHkd: -1 }));
  ok(ah.aPremiumPct === null && has(ah.invalid, "hPriceHkd"), "negative H price => invalid");
  ah = VA.ahComparison(Object.assign({}, ahBase, { hkdCnyRate: NaN }));
  ok(ah.aPremiumPct === null && has(ah.missing, "hkdCnyRate"), "NaN FX rate => missing");
  ah = VA.ahComparison(Object.assign({}, ahBase, { dpsCny: -0.1 }));
  ok(ah.aDividendYieldPct === null && has(ah.invalid, "dpsCny"), "negative DPS => invalid");
  ok(VA.ahComparison({}).missing.length === 4 && VA.ahComparison(null).missing.length === 4, "empty / null input => four missing fields");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aPriceCny: 8 }));
  ok(near(ah.aPremiumPct, -11.1111) && near(ah.hDiscountPct, -12.5) && ah.alert.triggered === false, "A cheaper than H => negative premium, no alert");
  // 性价比提醒
  ah = VA.ahComparison(Object.assign({}, ahBase, { aValuationPercentile: 70 }));
  ok(ah.alert.triggered === true && ah.alert.text.includes("性价比") && ah.alert.text.includes("33.33") && ah.alert.text.includes("70"), "A premium 33% >= 30% and A valuation percentile 70 >= 50 => 性价比提醒 with numbers");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aValuationPercentile: 20 }));
  ok(ah.alert.triggered === false, "A still cheap on its own history => no alert");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aValuationPercentile: 50 }));
  ok(ah.alert.triggered === true, "valuation threshold is inclusive");
  ah = VA.ahComparison(ahBase);
  ok(ah.alert.triggered === null && has(ah.alert.missing, "aValuationPercentile") && typeof ah.alert.text === "string", "premium high but A valuation unknown => alert undecided (null), not fabricated");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aPriceCny: 10 }));
  ok(near(ah.aPremiumPct, 11.1111) && ah.alert.triggered === false, "premium below threshold => no alert even without valuation data");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aValuationPercentile: 70, alertThresholds: { aPremiumAlertPct: 50 } }));
  ok(ah.alert.triggered === false, "alert thresholds are overridable");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aValuationPercentile: 170 }));
  ok(ah.alert.triggered === null && has(ah.invalid, "aValuationPercentile"), "out-of-range valuation percentile => invalid, alert undecided");
  ah = VA.ahComparison(Object.assign({}, ahBase, { hsAhPremiumIndex: 140 }));
  ok(ah.marketContext.hsAhPremiumIndex === 140 && ah.marketContext.elevated === true, "market AH premium index 140 >= 130 => elevated");
  ok(VA.ahComparison(Object.assign({}, ahBase, { hsAhPremiumIndex: 110 })).marketContext.elevated === false, "index 110 => not elevated");
  ok(VA.ahComparison(ahBase).marketContext.elevated === null, "no index supplied => market context unknown");
  ah = VA.ahComparison(Object.assign({}, ahBase, { aValuationPercentile: 70, hsAhPremiumIndex: 140 }));
  ok(ah.alert.triggered === true && ah.alert.text.includes("140"), "alert text mentions the market-wide index when supplied");
  const TD = VA.DIVIDEND_TAX_DEFAULTS;
  ok(TD.hShareConnectPct === 20 && TD.redChipConnectPct === 28 && TD.aShareOver1YearPct === 0 && TD.aShare1MonthTo1YearPct === 10 && TD.aShareUnder1MonthPct === 20, "dividend tax defaults are named parameters");
  ok(typeof TD.basis === "string" && TD.basis.includes("内地个人") && TD.basis.includes("港股通"), "tax defaults document their holder basis");
  ok(VA.AH_ALERT_DEFAULTS.aPremiumAlertPct === 30 && VA.AH_ALERT_DEFAULTS.aNotCheapPercentile === 50 && VA.AH_ALERT_DEFAULTS.hsAhPremiumHighIndex === 130, "AH alert thresholds exported");

  // ───────────────────────────── 11. 皇冠白名单 ─────────────────────────────
  const WC = VA.WHITELIST_CRITERIA;
  ok(WC.years === 5 && WC.minRoePct === 15 && WC.maxInterestBearingDebtRatioPct === 30 && WC.minPayoutRatioPct === 30 && WC.minSize === 10 && WC.maxSize === 15, "whitelist criteria exported with 5-year window and 10~15 size cap");
  const good = {
    code: "999001", name: "样例公司甲（FIXTURE）",
    roePctByYear: [20, 20, 20, 20, 20], fcfByYear: [10, 10, 10, 10, 10],
    interestBearingDebtRatioPct: 10, payoutRatioPct: 50, moatType: "LICENSE", moatNote: "测试样例",
    asOf: "2099-01-01", source: FIXTURE_META.source
  };
  const withC = function (patch) { return Object.assign({}, good, patch); };
  const crit = function (res, id) { return res.criteria.filter(function (c) { return c.id === id; })[0]; };
  let ws = VA.screenValueWhitelist(good);
  ok(ws.eligible === true && ws.status === "通过" && ws.criteria.length === 5 && ws.missing.length === 0 && ws.failed.length === 0, "all five criteria pass => eligible");
  ok(sameList(ws.criteria.map(function (c) { return c.id; }), ["roe_5y", "fcf_5y", "low_debt", "real_payout", "moat_declared"]), "five criterion ids");
  ok(ws.criteria.every(function (c) { return c.pass === true && typeof c.label === "string" && typeof c.detail === "string"; }), "each criterion reports pass + label + detail");
  ok(ws.code === "999001" && ws.asOf === "2099-01-01" && ws.source === FIXTURE_META.source, "screen result carries identity + meta");
  ws = VA.screenValueWhitelist(withC({ roePctByYear: [20, 20, 14, 20, 20] }));
  ok(ws.eligible === false && ws.status === "未通过" && crit(ws, "roe_5y").pass === false && sameList(ws.failed, ["roe_5y"]), "one ROE year below 15% => fails");
  ok(crit(ws, "roe_5y").detail.includes("14"), "ROE failure detail quotes the failing value");
  ok(crit(ws, "fcf_5y").pass === true && crit(ws, "low_debt").pass === true, "other criteria still reported as pass");
  ok(VA.screenValueWhitelist(withC({ roePctByYear: [15, 15, 15, 15, 15] })).eligible === true, "ROE exactly at threshold passes");
  ws = VA.screenValueWhitelist(withC({ fcfByYear: [10, 10, 0, 10, 10] }));
  ok(ws.eligible === false && crit(ws, "fcf_5y").pass === false, "FCF of 0 in one year is not 'positive' => fails");
  ok(VA.screenValueWhitelist(withC({ fcfByYear: [10, -1, 10, 10, 10] })).eligible === false, "negative FCF year fails");
  ws = VA.screenValueWhitelist(withC({ interestBearingDebtRatioPct: 40 }));
  ok(ws.eligible === false && crit(ws, "low_debt").pass === false, "interest-bearing debt ratio 40% > 30% fails");
  ok(VA.screenValueWhitelist(withC({ interestBearingDebtRatioPct: 30 })).eligible === true, "debt ratio exactly at threshold passes");
  ok(VA.screenValueWhitelist(withC({ interestBearingDebtRatioPct: 0 })).eligible === true, "zero interest-bearing debt passes");
  ws = VA.screenValueWhitelist(withC({ interestBearingDebtRatioPct: -3 }));
  ok(ws.eligible === false && crit(ws, "low_debt").pass === null && has(ws.invalid, "interestBearingDebtRatioPct") && ws.status === "待数据核验", "negative debt ratio is bad data, not a pass");
  ws = VA.screenValueWhitelist(withC({ payoutRatioPct: 20 }));
  ok(ws.eligible === false && crit(ws, "real_payout").pass === false, "payout ratio 20% < 30% fails");
  ok(VA.screenValueWhitelist(withC({ payoutRatioPct: 30 })).eligible === true, "payout exactly at threshold passes");
  ws = VA.screenValueWhitelist(withC({ moatType: "MAGIC" }));
  ok(ws.eligible === false && crit(ws, "moat_declared").pass === false, "unrecognised moat type fails");
  ws = VA.screenValueWhitelist(withC({ moatType: undefined }));
  ok(ws.eligible === false && crit(ws, "moat_declared").pass === null && has(ws.missing, "moatType") && ws.status === "待数据核验", "undeclared moat => missing, not eligible");
  ws = VA.screenValueWhitelist(withC({ payoutRatioPct: undefined }));
  ok(ws.eligible === false && ws.status === "待数据核验" && crit(ws, "real_payout").pass === null && sameList(ws.missing, ["payoutRatioPct"]) && ws.failed.length === 0, "one missing input => not eligible (unknown is not a pass)");
  ws = VA.screenValueWhitelist(withC({ roePctByYear: [20, 20, 20, 20] }));
  ok(ws.eligible === false && crit(ws, "roe_5y").pass === null && has(ws.missing, "roePctByYear"), "only 4 ROE years => missing");
  ws = VA.screenValueWhitelist(withC({ roePctByYear: [20, null, 20, 20, 20] }));
  ok(crit(ws, "roe_5y").pass === null && has(ws.missing, "roePctByYear[1]") && ws.status === "待数据核验", "a null year inside the window => missing with its index");
  ws = VA.screenValueWhitelist(withC({ roePctByYear: [20, null, 10, 20, 20] }));
  ok(crit(ws, "roe_5y").pass === false && ws.status === "未通过", "a known failing year decides even if another year is missing");
  ws = VA.screenValueWhitelist(withC({ roePctByYear: [5, 20, 20, 20, 20, 20] }));
  ok(ws.eligible === true, "only the most recent 5 years are screened (array is oldest → newest)");
  ws = VA.screenValueWhitelist(withC({ roePctByYear: [20, 20, 20, 20, 20, 5] }));
  ok(ws.eligible === false, "a weak most-recent year fails");
  ws = VA.screenValueWhitelist(withC({ roePctByYear: "20,20,20,20,20" }));
  ok(crit(ws, "roe_5y").pass === null, "non-array ROE history => missing");
  ws = VA.screenValueWhitelist(good, { minRoePct: 25 });
  ok(ws.eligible === false && crit(ws, "roe_5y").pass === false && ws.criteriaUsed.minRoePct === 25, "criteria are overridable per call");
  ok(VA.WHITELIST_CRITERIA.minRoePct === 15, "override does not leak into the exported defaults");
  [null, undefined, {}].forEach(function (bad) {
    const rr = VA.screenValueWhitelist(bad);
    ok(rr.eligible === false && rr.status === "待数据核验" && rr.criteria.length === 5 && rr.criteria.every(function (c) { return c.pass === null; }), "empty candidate => nothing passes");
  });
  ["LICENSE", "COST", "BRAND", "RESOURCE", "NETWORK", "SWITCHING", "TECH"].forEach(function (m) {
    ok(VA.MOAT_TYPES[m] && typeof VA.MOAT_TYPES[m].label === "string" && VA.screenValueWhitelist(withC({ moatType: m })).eligible === true, "moat type " + m + " is recognised");
  });
  // 种子名单：只有身份信息，财务字段一律为空
  const SEED = VA.WHITELIST_SEED;
  ok(Array.isArray(SEED) && SEED.length === 5, "WHITELIST_SEED has the five names cited in the handoff");
  const seedBy = {};
  SEED.forEach(function (s) { seedBy[s.code] = s; });
  [["600900", "长江电力", null], ["600519", "贵州茅台", null], ["601088", "中国神华", "01088"], ["000333", "美的集团", "00300"], ["300760", "迈瑞医疗", null]].forEach(function (row) {
    const s = seedBy[row[0]];
    ok(s && s.name === row[1] && s.hCode === row[2], "seed " + row[0] + " " + row[1] + " identity");
    ok(s.status === "待数据核验" && typeof s.moatNote === "string" && s.moatNote.length > 0, "seed " + row[0] + " is 待数据核验 with a moat note");
    ["roePctByYear", "fcfByYear", "interestBearingDebtRatioPct", "payoutRatioPct", "fcfYieldPct", "dividendYieldPct", "shareholderYieldPct", "netCashRatioPct", "pe", "price", "asOf"].forEach(function (f) {
      ok(s[f] === null, "seed " + row[0] + " financial field " + f + " is null");
    });
    ok(!/\d+(\.\d+)?\s*(%|元|亿|倍)/.test(s.moatNote), "seed " + row[0] + " moat note contains no financial figures");
    ok(Object.isFrozen(s), "seed " + row[0] + " is frozen");
    const scr = VA.screenValueWhitelist(s);
    ok(scr.eligible === false && scr.status === "待数据核验" && scr.failed.length === 0, "seed " + row[0] + " is not eligible until data is verified");
    ok(scr.criteria[0].detail === "缺少近 5 年逐年 ROE。" && sameList(scr.missing, ["roePctByYear", "fcfByYear", "interestBearingDebtRatioPct", "payoutRatioPct"]), "seed " + row[0] + " screening lists exactly the four missing financial inputs");
  });
  let wl = VA.validateWhitelist(SEED);
  ok(wl.count === 5 && wl.withinCap === true && wl.meetsMinimum === false && wl.sizeOk === false && wl.remainingSlots === 10, "5 seeds: within cap, below the 10-name minimum, 10 slots left");
  ok(wl.duplicates.length === 0 && wl.invalidCodes.length === 0 && wl.overflow.length === 0 && typeof wl.text === "string" && wl.text.includes("5"), "seed list has no duplicates / invalid codes");
  const mk = function (n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push({ code: String(999001 + i), name: "样例" + i });
    return out;
  };
  wl = VA.validateWhitelist(mk(12));
  ok(wl.count === 12 && wl.sizeOk === true && wl.remainingSlots === 3, "12 names => size ok");
  ok(VA.validateWhitelist(mk(10)).sizeOk === true && VA.validateWhitelist(mk(15)).sizeOk === true && VA.validateWhitelist(mk(15)).remainingSlots === 0, "10 and 15 are both inside the range");
  wl = VA.validateWhitelist(mk(16));
  ok(wl.withinCap === false && wl.sizeOk === false && wl.overflow.length === 1 && wl.overflow[0].code === "999016" && wl.remainingSlots === 0, "16th name overflows the 15-name cap");
  wl = VA.validateWhitelist(mk(3).concat([{ code: "999001", name: "重复" }, { code: "12345", name: "坏代码" }, null]));
  ok(sameList(wl.duplicates, ["999001"]) && wl.invalidCodes.length === 2, "duplicates and malformed codes are reported");
  ok(VA.validateWhitelist(null).count === 0 && VA.validateWhitelist([]).meetsMinimum === false, "validateWhitelist tolerates empty input");
  ok(VA.validateWhitelist(mk(8), { minSize: 5 }).sizeOk === true, "size range is overridable");

  // ───────────────────────────── 12. valuePodEntryGate ─────────────────────────────
  const gBase = { fcfYieldPct: 8, dividendYieldPct: 5, bond10yPct: 2, spreadPercentile: 95 };
  let g = VA.valuePodEntryGate(Object.assign({}, gBase, FIXTURE_META));
  ok(g.allowed === true && g.status === "CHEAP" && g.spreadBasis === "FCF", "spread at the 95th percentile of its own history => cheap enough");
  ok(near(g.fcfSpreadPct, 6) && near(g.dividendSpreadPct, 3) && near(g.spreadPct, 6), "spreads over the bond: FCF 6pp, dividend 3pp");
  ok(g.requiresCrisisTrigger === true && g.reasons.length >= 1 && g.reasons.join("").includes("95"), "gate states that the black-swan trigger is judged elsewhere");
  ok(g.asOf === "2099-01-01" && g.source === FIXTURE_META.source && g.percentileThreshold === 90, "gate carries meta + threshold");
  ok(VA.valuePodEntryGate(Object.assign({}, gBase, { spreadPercentile: 90 })).allowed === true, "exactly the 90th percentile is inside the cheapest 10%");
  g = VA.valuePodEntryGate(Object.assign({}, gBase, { spreadPercentile: 89.9 }));
  ok(g.allowed === false && g.status === "NOT_CHEAP", "89.9th percentile is not cheap enough");
  g = VA.valuePodEntryGate({ fcfYieldPct: 8, dividendYieldPct: 5, bond10yPct: 2 });
  ok(g.allowed === false && g.status === "UNKNOWN" && sameList(g.missing, ["spreadPercentile"]) && g.reasons[0].includes("分位") && g.reasons[0].includes("未知"), "unknown percentile => not allowed, with reason");
  ok(near(g.fcfSpreadPct, 6), "spread is still reported when the percentile is unknown");
  g = VA.valuePodEntryGate(Object.assign({}, gBase, { spreadPercentile: NaN }));
  ok(g.allowed === false && g.status === "UNKNOWN" && has(g.missing, "spreadPercentile"), "NaN percentile => unknown");
  g = VA.valuePodEntryGate(Object.assign({}, gBase, { spreadPercentile: 150 }));
  ok(g.allowed === false && g.status === "UNKNOWN" && has(g.invalid, "spreadPercentile"), "percentile above 100 => invalid");
  ok(VA.valuePodEntryGate(Object.assign({}, gBase, { spreadPercentile: -5 })).allowed === false, "negative percentile => invalid, not allowed");
  g = VA.valuePodEntryGate({ fcfYieldPct: 8, spreadPercentile: 95 });
  ok(g.allowed === false && g.status === "UNKNOWN" && has(g.missing, "bond10yPct") && g.fcfSpreadPct === null, "missing bond yield => not allowed");
  g = VA.valuePodEntryGate({ dividendYieldPct: 5, bond10yPct: 2, spreadPercentile: 95 });
  ok(g.allowed === true && g.spreadBasis === "DIVIDEND" && near(g.spreadPct, 3) && g.fcfSpreadPct === null, "only dividend yield supplied => dividend basis");
  g = VA.valuePodEntryGate(Object.assign({}, gBase, { spreadBasis: "DIVIDEND", dividendYieldPct: undefined }));
  ok(g.allowed === false && has(g.missing, "dividendYieldPct"), "explicit dividend basis without dividend yield => not allowed");
  g = VA.valuePodEntryGate(Object.assign({}, gBase, { spreadBasis: "EPS" }));
  ok(g.allowed === false && has(g.invalid, "spreadBasis"), "unknown spread basis => invalid");
  g = VA.valuePodEntryGate({ bond10yPct: 2, spreadPercentile: 95 });
  ok(g.allowed === false && has(g.missing, "fcfYieldPct") && has(g.missing, "dividendYieldPct"), "no yield at all => not allowed");
  g = VA.valuePodEntryGate({ fcfYieldPct: 1, bond10yPct: 2, spreadPercentile: 95 });
  ok(g.allowed === false && g.status === "NOT_CHEAP" && near(g.spreadPct, -1) && g.reasons.join("").includes("国债"), "a yield below the bond is never 'cheap', whatever the percentile says");
  g = VA.valuePodEntryGate(Object.assign({}, gBase, { spreadPercentile: 5, percentileConvention: "LOW_IS_CHEAP" }));
  ok(g.allowed === true && g.percentileThreshold === 10, "LOW_IS_CHEAP convention: 5th percentile is allowed");
  ok(VA.valuePodEntryGate(Object.assign({}, gBase, { percentileConvention: "LOW_IS_CHEAP" })).allowed === false, "LOW_IS_CHEAP convention: 95th percentile is not allowed");
  ok(VA.valuePodEntryGate(Object.assign({}, gBase, { percentileConvention: "SIDEWAYS" })).allowed === false, "unknown convention => not allowed");
  ok(VA.valuePodEntryGate(Object.assign({}, gBase, { spreadPercentile: 85 }), { cheapestTopPct: 20 }).allowed === true, "cheapest-N% threshold is overridable");
  ok(VA.valuePodEntryGate(null).allowed === false && VA.valuePodEntryGate({}).status === "UNKNOWN", "gate tolerates empty input and stays closed");
  ok(VA.VALUE_POD_GATE_DEFAULTS.cheapestTopPct === 10, "gate default is the cheapest 10%");

  // ───────────────────────────── 13. computeBarbell ─────────────────────────────
  // 真实约束：本金 51 万、保级底线 50 万（产品负责人给定）。止损 6.5% 取自交接文档波段舱铁律；跳空 10% 为样例假设。
  const REAL = { principalCents: 51000000, floorCents: 50000000, safeYieldPct: 1.5, horizonDays: 365, riskyStopPct: 6.5, gapRiskPct: 10 };
  let b = VA.computeBarbell(Object.assign({}, REAL, FIXTURE_META));
  ok(b.ok === true && b.bufferCents === 1000000 && near(b.bufferPct, 1.9608), "51万/50万: buffer is 10,000 yuan = 1.96% of principal");
  ok(near(b.worstLossRatePct, 16.5), "worst-case loss rate = 6.5% stop + 10% gap = 16.5%");
  ok(b.maxRiskyCents === 6060606 && near(b.maxRiskyPct, 11.8835), "max risky sleeve = 10,000 / 16.5% = 60,606.06 yuan = 11.88%");
  ok(b.targetFeasibility === "INFEASIBLE" && b.floorBinds === true, "15%~20% target is infeasible under the 50万 floor at these loss assumptions");
  ok(b.risky.cents === 6060606 && b.safe.cents === 44939394 && b.risky.cents + b.safe.cents === 51000000, "split sums to principal");
  ok(b.risky.yuan === 60606.06 && b.safe.yuan === 449393.94, "split reported in yuan");
  ok(near(b.risky.pct, 11.8835) && near(b.safe.pct, 88.1165) && near(b.risky.pct + b.safe.pct, 100), "split reported in %");
  ok(b.worstCase.lossCents === 1000000 && b.worstCase.assetsCents === 50000000 && b.worstCase.marginToFloorCents === 0, "worst case lands exactly on the floor");
  ok(sameList(b.targetRiskyRange, [15, 20]), "default target range is 15%~20%");
  let t15 = b.targetAnalysis[0];
  let t20 = b.targetAnalysis[1];
  ok(t15.targetPct === 15 && t15.riskyCents === 7650000 && t15.worstLossCents === 1262250 && t15.worstAssetsCents === 49737750 && t15.shortfallCents === 262250 && t15.feasible === false, "at 15% the worst case breaks the floor by 2,622.50 yuan");
  ok(t20.targetPct === 20 && t20.riskyCents === 10200000 && t20.worstLossCents === 1683000 && t20.worstAssetsCents === 49317000 && t20.shortfallCents === 683000 && t20.feasible === false, "at 20% the worst case breaks the floor by 6,830.00 yuan");
  ok(t15.maxLossRatePct === 13.07 && t20.maxLossRatePct === 9.8, "target only fits if worst loss rate <= 13.07% (15%) / 9.80% (20%)");
  ok(t15.requiredFloorCents === 49737750 && t20.requiredFloorCents === 49317000, "floor that would make each target feasible");
  ok(t15.requiredPrincipalCents === 51268906 && t15.requiredPrincipalCents * (1 - 0.15 * 0.165) >= 50000000, "principal that would make 15% feasible under the same floor");
  ok(b.accrual && b.accrual.accrualCents === 674090 && b.accrual.maxRiskyCents === 9805555 && near(b.accrual.maxRiskyPct, 19.2266), "with a full year of 1.5% accrual the cap rises to 98,055.55 yuan, reported separately");
  ok(b.maxRiskyCents < b.accrual.maxRiskyCents, "the binding cap ignores accrual that has not been earned yet");
  const dtext = b.derivation.join("\n");
  ok(Array.isArray(b.derivation) && b.derivation.length >= 6 && b.derivation.every(function (l) { return typeof l === "string" && l.length > 0; }), "derivation is a list of text lines");
  ["510,000.00", "500,000.00", "10,000.00", "16.50%", "60,606.06", "11.88%", "不可行", "2,622.50", "13.07%"].forEach(function (frag) {
    ok(dtext.includes(frag), "derivation shows the maths: " + frag);
  });
  ok(!/稳赚|必涨|保证盈利|躺赢|翻倍/.test(dtext), "derivation text makes no profit promises");
  ok(b.asOf === "2099-01-01" && b.source === FIXTURE_META.source && b.invalid.length === 0, "barbell result carries meta");
  // 不同滑点假设下的可行性
  b = VA.computeBarbell(Object.assign({}, REAL, { gapRiskPct: 0 }));
  ok(b.maxRiskyCents === 15384615 && b.targetFeasibility === "FULL" && b.risky.cents === 10200000 && b.safe.cents === 40800000, "no gap allowance: cap 153,846.15 yuan; recommended risky is capped at the 20% target");
  ok(b.warnings.some(function (w) { return w.includes("跳空"); }), "zero gap allowance produces an explicit warning");
  b = VA.computeBarbell(Object.assign({}, REAL, { gapRiskPct: 3 }));
  ok(b.maxRiskyCents === 10526315 && b.targetFeasibility === "FULL" && b.floorBinds === false, "3% gap: cap 20.64% => whole target range feasible");
  b = VA.computeBarbell(Object.assign({}, REAL, { gapRiskPct: 5 }));
  ok(b.maxRiskyCents === 8695652 && b.targetFeasibility === "PARTIAL" && b.risky.cents === 8695652 && b.floorBinds === true, "5% gap: cap 17.05% => only part of the target range is feasible");
  ok(b.targetAnalysis[0].feasible === true && b.targetAnalysis[1].feasible === false, "PARTIAL: 15% fits, 20% does not");
  // 更宽松的底线
  b = VA.computeBarbell(Object.assign({}, REAL, { floorCents: 45000000 }));
  ok(b.bufferCents === 6000000 && b.maxRiskyCents === 36363636 && b.targetFeasibility === "FULL", "looser 45万 floor: cap 363,636.36 yuan");
  ok(b.risky.cents === 10200000 && b.safe.cents === 40800000 && near(b.risky.pct, 20) && near(b.safe.pct, 80), "looser floor: recommended split is 80/20");
  ok(b.worstCase.lossCents === 1683000 && b.worstCase.assetsCents === 49317000 && b.worstCase.marginToFloorCents === 4317000, "looser floor: worst case stays 43,170 yuan above the floor");
  ok(b.derivation.join("\n").includes("可行") && !b.derivation.join("\n").includes("不可行"), "looser floor derivation says the target is feasible");
  b = VA.computeBarbell(Object.assign({}, REAL, { targetRiskyRange: [5, 10] }));
  ok(b.targetFeasibility === "FULL" && b.risky.cents === 5100000 && sameList(b.targetRiskyRange, [5, 10]), "custom target range 5%~10% fits under the real floor");
  // 底线贴着或高于本金
  b = VA.computeBarbell(Object.assign({}, REAL, { floorCents: 51000000 }));
  ok(b.ok === true && b.maxRiskyCents === 0 && b.risky.cents === 0 && b.safe.cents === 51000000 && b.targetFeasibility === "INFEASIBLE" && b.floorAlreadyBreached === false, "floor = principal: no room for a risky sleeve");
  b = VA.computeBarbell(Object.assign({}, REAL, { floorCents: 52000000 }));
  ok(b.maxRiskyCents === 0 && b.floorAlreadyBreached === true && b.bufferCents === -1000000 && b.warnings.length >= 1, "floor above principal: already breached, risky sleeve 0");
  b = VA.computeBarbell(Object.assign({}, REAL, { floorCents: 0 }));
  ok(b.maxRiskyCents === 51000000 && b.targetFeasibility === "FULL" && b.risky.cents === 10200000, "floor 0: cap is the whole principal, recommendation still capped at 20%");
  // 安全端并非无风险时
  b = VA.computeBarbell(Object.assign({}, REAL, { safeDrawdownPct: 1 }));
  ok(b.maxRiskyCents === 3161290 && near(b.safeDrawdownPct, 1), "1% safe-sleeve drawdown shrinks the cap to 31,612.90 yuan");
  ok(b.worstCase.assetsCents >= 50000000, "cap with safe drawdown still respects the floor");
  b = VA.computeBarbell(Object.assign({}, REAL, { safeDrawdownPct: 3 }));
  ok(b.maxRiskyCents === 0 && b.floorBrokenBySafeSleeve === true, "3% safe-sleeve drawdown alone already breaks the 50万 floor");
  ok(VA.computeBarbell(REAL).floorBrokenBySafeSleeve === false && VA.computeBarbell(REAL).safeDrawdownPct === 0, "default assumes a cash-like safe sleeve (0% drawdown) and says so");
  ok(VA.computeBarbell(REAL).derivation.join("").includes("安全端"), "derivation states the safe-sleeve assumption");
  b = VA.computeBarbell(Object.assign({}, REAL, { safeDrawdownPct: 20 }));
  ok(b.ok === false && has(b.invalid, "safeDrawdownPct"), "safe drawdown >= risky loss rate is rejected");
  // 缺失 / 非法输入
  b = VA.computeBarbell({ principalCents: 51000000, floorCents: 50000000, safeYieldPct: 1.5, horizonDays: 365, gapRiskPct: 10 });
  ok(b.ok === false && b.maxRiskyCents === null && b.risky === null && b.safe === null && sameList(b.missing, ["riskyStopPct"]) && b.targetFeasibility === null, "missing stop => null result + missing list");
  b = VA.computeBarbell({ principalCents: 51000000, floorCents: 50000000, riskyStopPct: 6.5 });
  ok(b.ok === false && has(b.missing, "gapRiskPct"), "missing gap allowance is not assumed to be zero");
  b = VA.computeBarbell({ principalCents: 51000000, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(b.ok === true && b.maxRiskyCents === 6060606 && b.accrual === null && sameList(b.missing, ["safeYieldPct", "horizonDays"]), "without yield/horizon the floor maths still works; accrual is null + listed as missing");
  b = VA.computeBarbell({ riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(b.ok === false && has(b.missing, "principalCents") && has(b.missing, "floorCents"), "missing principal / floor => null");
  [0, -100, NaN].forEach(function (p) {
    const rr = VA.computeBarbell(Object.assign({}, REAL, { principalCents: p }));
    ok(rr.ok === false && rr.maxRiskyCents === null && (has(rr.invalid, "principalCents") || has(rr.missing, "principalCents")), "principal " + String(p) + " is rejected");
  });
  ok(VA.computeBarbell(Object.assign({}, REAL, { floorCents: -1 })).ok === false, "negative floor is rejected");
  b = VA.computeBarbell(Object.assign({}, REAL, { riskyStopPct: 0, gapRiskPct: 0 }));
  ok(b.ok === false && has(b.invalid, "riskyStopPct"), "a zero worst-case loss rate is rejected (would imply an unlimited sleeve)");
  ok(VA.computeBarbell(Object.assign({}, REAL, { riskyStopPct: -5 })).ok === false, "negative stop is rejected");
  ok(VA.computeBarbell(Object.assign({}, REAL, { gapRiskPct: -1 })).ok === false, "negative gap allowance is rejected");
  ok(VA.computeBarbell(Object.assign({}, REAL, { riskyStopPct: 60, gapRiskPct: 50 })).ok === false, "loss rate above 100% is rejected");
  ok(VA.computeBarbell(Object.assign({}, REAL, { targetRiskyRange: [20, 15] })).ok === false, "inverted target range is rejected");
  ok(VA.computeBarbell(Object.assign({}, REAL, { targetRiskyRange: [15] })).ok === false, "malformed target range is rejected");
  ok(VA.computeBarbell(Object.assign({}, REAL, { targetRiskyRange: [15, 120] })).ok === false, "target above 100% is rejected");
  b = VA.computeBarbell(Object.assign({}, REAL, { safeYieldPct: -1 }));
  ok(b.ok === true && b.accrual === null && has(b.invalid, "safeYieldPct"), "negative safe yield => accrual null, floor maths unaffected");
  b = VA.computeBarbell(Object.assign({}, REAL, { horizonDays: 0 }));
  ok(b.ok === true && b.accrual && b.accrual.accrualCents === 0 && b.accrual.maxRiskyCents === b.maxRiskyCents, "zero horizon => zero accrual");
  ok(VA.computeBarbell(null).ok === false && VA.computeBarbell(undefined).missing.length >= 4, "computeBarbell tolerates null input");
  const realJson = JSON.stringify(REAL);
  VA.computeBarbell(REAL);
  ok(JSON.stringify(REAL) === realJson, "computeBarbell does not mutate its input");
  // 性质校验：上限处最坏情形不破底线，上限 + 1 元就会破
  let grid = 0;
  [51000000, 30000000, 123456789].forEach(function (P) {
    [0.9, 0.95, 0.98, 0.995].forEach(function (floorShare) {
      [3, 6.5, 8, 12.5].forEach(function (stop) {
        [0, 3.5, 10, 20].forEach(function (gap) {
          const F = Math.round(P * floorShare);
          const rr = VA.computeBarbell({ principalCents: P, floorCents: F, riskyStopPct: stop, gapRiskPct: gap });
          const l = (stop + gap) / 100;
          const lossAtCap = rr.maxRiskyCents * l;
          ok(P - lossAtCap >= F - 1e-6, "floor holds at the cap (P=" + P + ", F=" + F + ", l=" + l + ")");
          ok(rr.maxRiskyCents === P || P - (rr.maxRiskyCents + 100) * l < F, "cap is tight: one more yuan of risk would break the floor");
          ok(rr.worstCase.assetsCents >= F && rr.risky.cents <= rr.maxRiskyCents && rr.risky.cents + rr.safe.cents === P, "recommended split respects floor and sums to principal");
          grid++;
        });
      });
    });
  });
  ok(grid === 192, "barbell property grid covered 192 combinations");
  ok(sameList(VA.BARBELL_DEFAULTS.targetRiskyRange, [15, 20]) && VA.BARBELL_DEFAULTS.dayCount === 365 && VA.BARBELL_DEFAULTS.bandPct === 5, "barbell defaults exported");

  // ───────────────────────────── 14. barbellRebalance ─────────────────────────────
  const trig = function (res, id) { return res.triggers.filter(function (t) { return t.id === id; })[0]; };
  let rb = VA.barbellRebalance({ safeCents: 45000000, riskyCents: 6000000, target: 12, bandPct: 5 });
  ok(rb.needsRebalance === false && rb.triggers.length === 0 && rb.totalCents === 51000000 && near(rb.riskyPct, 11.7647) && near(rb.driftPct, -0.2353), "inside the band => no rebalance");
  ok(rb.suggested.direction === "NONE" && rb.suggested.moveCents === 0 && rb.targetRiskyPct === 12 && rb.bandPct === 5, "no-op suggestion when balanced");
  ok(rb.notEvaluated.length >= 2 && rb.notEvaluated.some(function (n) { return n.id === "risky_doubled"; }) && rb.notEvaluated.some(function (n) { return n.id === "floor_at_risk"; }), "floor / doubled checks without inputs are listed as not evaluated, not silently passed");
  rb = VA.barbellRebalance({ safeCents: 40000000, riskyCents: 11000000, target: 12, bandPct: 5 });
  ok(rb.needsRebalance === true && trig(rb, "drift_high") && trig(rb, "drift_high").amountCents === 4880000, "risky sleeve 21.6% vs 12% target => trim 48,800 yuan");
  ok(rb.suggested.direction === "RISKY_TO_SAFE" && rb.suggested.riskyCents === 6120000 && rb.suggested.safeCents === 44880000 && rb.suggested.moveCents === -4880000, "drift-high suggestion moves money to the safe sleeve");
  ok(typeof trig(rb, "drift_high").action === "string" && trig(rb, "drift_high").action.includes("48,800.00"), "trigger action text quotes the amount");
  rb = VA.barbellRebalance({ safeCents: 49000000, riskyCents: 2000000, target: 12, bandPct: 5 });
  ok(rb.needsRebalance === true && trig(rb, "drift_low") && trig(rb, "drift_low").amountCents === 4120000 && rb.suggested.direction === "SAFE_TO_RISKY", "risky sleeve 3.9% vs 12% => top-up allowed when no floor is supplied");
  rb = VA.barbellRebalance({ safeCents: 49000000, riskyCents: 2000000, target: 12, bandPct: 5, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(rb.maxRiskyByFloorCents === 6060606 && trig(rb, "drift_low").amountCents === 4060606 && rb.suggested.riskyCents === 6060606, "top-up is capped by what the floor allows");
  rb = VA.barbellRebalance({ safeCents: 43000000, riskyCents: 8000000, target: 12, bandPct: 5, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(rb.needsRebalance === true && trig(rb, "floor_at_risk") && trig(rb, "floor_at_risk").level === "critical" && trig(rb, "floor_at_risk").amountCents === 1939394, "risky sleeve larger than the floor allows => floor_at_risk, cut 19,393.94 yuan");
  ok(!trig(rb, "drift_high") && rb.suggested.riskyCents === 6060606 && rb.suggested.direction === "RISKY_TO_SAFE", "floor trigger fires even though drift is inside the band");
  rb = VA.barbellRebalance({ safeCents: 47500000, riskyCents: 2000000, target: 12, bandPct: 5, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(trig(rb, "floor_breached") && trig(rb, "floor_breached").level === "critical" && trig(rb, "floor_breached").amountCents === 2000000 && rb.suggested.riskyCents === 0 && rb.suggested.safeCents === 49500000, "total below the floor => floor_breached, risky sleeve to zero");
  ok(rb.driftPct < -5 && rb.triggers.length === 1 && rb.triggers[0].id === "floor_breached" && !trig(rb, "drift_low") && rb.needsRebalance === true, "floor breach outranks drift triggers and suppresses top-ups");
  rb = VA.barbellRebalance({ safeCents: 50000000, riskyCents: 0, target: 12, bandPct: 5, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(trig(rb, "floor_breached") && rb.suggested.moveCents === 0 && rb.suggested.direction === "NONE", "total exactly at the floor counts as touching it; nothing left to move");
  rb = VA.barbellRebalance({ safeCents: 48000000, riskyCents: 2400000, target: 12, bandPct: 5, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(trig(rb, "floor_near") && trig(rb, "floor_near").level === "info" && !trig(rb, "floor_at_risk") && rb.bufferCents === 400000, "buffer within 1% of the floor => floor_near notice");
  ok(trig(rb, "drift_low") && trig(rb, "drift_low").level === "info" && trig(rb, "drift_low").amountCents === 0 && rb.needsRebalance === false && rb.suggested.direction === "NONE", "near the floor, a low risky sleeve is not topped up");
  rb = VA.barbellRebalance({ safeCents: 43000000, riskyCents: 8000000, target: 11, bandPct: 5, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(trig(rb, "floor_at_risk") && !trig(rb, "drift_high") && rb.suggested.riskyCents === 6060606 && rb.suggested.moveCents === -1939394, "floor trigger alone cuts only down to the floor cap, matching its stated amount");
  rb = VA.barbellRebalance({ safeCents: 39000000, riskyCents: 12000000, target: 11, bandPct: 5, floorCents: 50000000, riskyStopPct: 6.5, gapRiskPct: 10 });
  ok(trig(rb, "floor_at_risk") && trig(rb, "drift_high") && rb.suggested.riskyCents === 5610000, "floor trigger plus drift breach cuts back to the target amount");
  rb = VA.barbellRebalance({ safeCents: 45000000, riskyCents: 6000000, target: 12, bandPct: 5, floorCents: -5 });
  ok(has(rb.invalid, "floorCents") && rb.notEvaluated.some(function (n) { return n.id === "floor_breached"; }) && rb.needsRebalance === false, "an invalid optional floor is reported and its triggers are not evaluated");
  rb = VA.barbellRebalance({ safeCents: 45000000, riskyCents: 6000000, target: 12, bandPct: 5, floorCents: 50000000 });
  ok(!trig(rb, "floor_near") && rb.bufferCents === 1000000 && rb.notEvaluated.some(function (n) { return n.id === "floor_at_risk"; }), "floor known but no loss assumptions => floor_at_risk not evaluated");
  rb = VA.barbellRebalance({ safeCents: 45000000, riskyCents: 12000000, target: 12, bandPct: 5, riskyBaseCents: 6000000 });
  ok(trig(rb, "risky_doubled") && trig(rb, "risky_doubled").amountCents === 12000000 - 6840000 && rb.needsRebalance === true, "risky sleeve doubled since last rebalance => harvest back to target");
  rb = VA.barbellRebalance({ safeCents: 45000000, riskyCents: 11999999, target: 12, bandPct: 50, riskyBaseCents: 6000000 });
  ok(!trig(rb, "risky_doubled") && rb.needsRebalance === false, "just under double does not trigger");
  rb = VA.barbellRebalance({ safeCents: 8300000, riskyCents: 1700000, target: 12, bandPct: 5 });
  ok(near(rb.driftPct, 5) && rb.needsRebalance === false, "drift exactly on the band edge is not a breach");
  rb = VA.barbellRebalance({ safeCents: 8299900, riskyCents: 1700100, target: 12, bandPct: 5 });
  ok(rb.needsRebalance === true && trig(rb, "drift_high"), "one yuan past the band edge is a breach");
  ok(JSON.stringify(VA.barbellRebalance({ safeCents: 40000000, riskyCents: 11000000, target: { riskyPct: 12 }, bandPct: 5 })) === JSON.stringify(VA.barbellRebalance({ safeCents: 40000000, riskyCents: 11000000, target: 12, bandPct: 5 })), "target accepts a number or {riskyPct}");
  rb = VA.barbellRebalance({ safeCents: 40000000, riskyCents: 11000000, target: 12 });
  ok(rb.bandPct === 5 && trig(rb, "drift_high"), "band defaults to BARBELL_DEFAULTS.bandPct");
  rb = VA.barbellRebalance({ safeCents: 40000000, riskyCents: 11000000, bandPct: 5 });
  ok(rb.needsRebalance === null && sameList(rb.missing, ["target"]) && rb.triggers.length === 0 && rb.suggested === null, "missing target => undecided + missing");
  rb = VA.barbellRebalance({ riskyCents: 11000000, target: 12 });
  ok(rb.needsRebalance === null && has(rb.missing, "safeCents") && rb.totalCents === null, "missing safe sleeve => undecided");
  rb = VA.barbellRebalance({ safeCents: 0, riskyCents: 0, target: 12 });
  ok(rb.needsRebalance === null && rb.invalid.length >= 1, "zero total assets => invalid");
  ok(VA.barbellRebalance({ safeCents: -1, riskyCents: 100, target: 12 }).needsRebalance === null, "negative sleeve => invalid");
  ok(VA.barbellRebalance({ safeCents: 100, riskyCents: 100, target: 120 }).needsRebalance === null, "target above 100% => invalid");
  ok(VA.barbellRebalance({ safeCents: NaN, riskyCents: NaN, target: NaN }).needsRebalance === null && VA.barbellRebalance(null).needsRebalance === null, "NaN / null input => undecided");
  rb = VA.barbellRebalance(Object.assign({ safeCents: 40000000, riskyCents: 11000000, target: 12 }, FIXTURE_META));
  ok(rb.asOf === "2099-01-01" && rb.source === FIXTURE_META.source, "rebalance result carries meta");
  rb.triggers.forEach(function (t) {
    ok(typeof t.label === "string" && typeof t.detail === "string" && typeof t.action === "string" && !/稳赚|必涨|保证盈利/.test(t.detail + t.action), "trigger " + t.id + " has plain label/detail/action text");
  });

  // ───────────────────────────── 15. 格式化 ─────────────────────────────
  ok(VA.fmtPct(5.9234) === "5.92%" && VA.fmtPct(5, 0) === "5%" && VA.fmtPct(0) === "0.00%" && VA.fmtPct(-1.5) === "-1.50%" && VA.fmtPct("7.48") === "7.48%", "fmtPct renders percentages");
  [null, undefined, NaN, Infinity, "", "abc", {}, true].forEach(function (bad) {
    ok(VA.fmtPct(bad) === "--" && VA.fmtSignedPct(bad) === "--" && VA.fmtSigma(bad) === "--" && VA.fmtYuan(bad) === "--" && VA.fmtCentsAsYuan(bad) === "--" && VA.fmtNum(bad) === "--", "formatters return -- for " + String(bad));
  });
  ok(VA.fmtPct(-0.001) === "0.00%" && VA.fmtSignedPct(-0.001) === "0.00%", "no negative zero in output");
  ok(VA.fmtSignedPct(1.5) === "+1.50%" && VA.fmtSignedPct(-1.5) === "-1.50%" && VA.fmtSignedPct(0) === "0.00%", "fmtSignedPct adds a plus sign");
  ok(VA.fmtSigma(1.234) === "+1.23σ" && VA.fmtSigma(-1) === "-1.00σ" && VA.fmtSigma(0) === "0.00σ", "fmtSigma renders z-scores");
  ok(VA.fmtYuan(510000) === "510,000.00 元" && VA.fmtYuan(-1234.5) === "-1,234.50 元" && VA.fmtYuan(1234.567, 0) === "1,235 元" && VA.fmtYuan(0) === "0.00 元", "fmtYuan renders yuan with thousands separators");
  ok(VA.fmtCentsAsYuan(51000000) === "510,000.00 元" && VA.fmtCentsAsYuan(6060606) === "60,606.06 元" && VA.fmtCentsAsYuan(-250) === "-2.50 元", "fmtCentsAsYuan renders cents as yuan");
  ok(VA.fmtNum(1234.5, 1) === "1,234.5" && VA.fmtNum(1234567.891) === "1,234,567.89" && VA.fmtNum(999.999, 2) === "1,000.00", "fmtNum renders plain numbers");

  // ───────────────────────────── 16. 零伪造：源码里不得出现种子公司的财务数字 ─────────────────────────────
  const seedStart = src.indexOf("function seedEntry(");
  const seedEnd = src.indexOf("]);", src.indexOf("const WHITELIST_SEED"));
  ok(seedStart > 0 && seedEnd > seedStart, "module defines WHITELIST_SEED via seedEntry()");
  const seedBlock = src.slice(seedStart, seedEnd);
  ok(!/(roe|pe|yield|ratio|price|fcf|cap|cash|debt)[A-Za-z]*\s*:\s*-?\d/i.test(seedBlock), "no numeric financial literals inside the seed block");
  ok((seedBlock.match(/seedEntry\("/g) || []).length === 5 && !/\d\s*(%|元|亿|倍)/.test(seedBlock), "seed block is five identity rows with no figures in the notes");
  ok((src.match(/7\.48/g) || []).length >= 1 && src.includes("1.55") && src.includes("1.57"), "the only embedded market constants are the handoff baseline values");

  console.log("=== VALUE ANCHOR ENGINE SUITE PASSED: " + passed + " assertions ===");
}

try {
  run();
} catch (e) {
  console.error(e);
  process.exit(1);
}
