#!/usr/bin/env node
"use strict";
/*
 * 观潮 v4.1 · assets/black_swan_value_os.js 单元测试（GC-16 / GC-17 / GC-19 / GC-24）
 *
 * 纯 Node 脚本，不依赖测试框架：node tests/unit_black_swan_value_os.js
 * 文件里出现的全部价格、市盈率、股息率、国债收益率、跌停家数都是为了验证算术而编的样本，
 * 不是任何一天的真实行情或财务数据；样本公司名也是虚构的。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const assert = require("assert");

const ROOT = path.resolve(__dirname, "..");
const SRC_PATH = path.join(ROOT, "assets", "black_swan_value_os.js");
const LEDGER_PATH = path.join(ROOT, "assets", "ashare_ledger.js");

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("BLACK SWAN VALUE OS ASSERTION FAILED: " + msg);
  passed++;
}
function eq(actual, expected, msg) {
  let same = true;
  try {
    assert.deepStrictEqual(actual, expected);
  } catch (e) {
    same = false;
  }
  ok(same, msg + " | expected " + JSON.stringify(expected) + " but got " + JSON.stringify(actual));
}
function throws(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch (e) {
    threw = true;
  }
  ok(threw, msg);
}
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.keys(o).forEach((k) => deepFreeze(o[k]));
  }
  return o;
}
function hasText(list, sub) {
  return Array.isArray(list) && list.some((s) => typeof s === "string" && s.includes(sub));
}
function isChinese(s) {
  return typeof s === "string" && /[一-鿿]/.test(s);
}
function allChinese(list) {
  return Array.isArray(list) && list.length > 0 && list.every(isChinese);
}
function checkById(list, id) {
  return (list || []).find((c) => c.id === id) || null;
}

// 纯函数守卫：逻辑里一旦读系统时钟或用随机数，测试直接失败。
const realDateNow = Date.now;
const realRandom = Math.random;
function installPurityGuards() {
  Date.now = function () {
    throw new Error("pure logic must not read the system clock");
  };
  Math.random = function () {
    throw new Error("pure logic must not use randomness");
  };
}
function removePurityGuards() {
  Date.now = realDateNow;
  Math.random = realRandom;
}

function run() {
  const src = fs.readFileSync(SRC_PATH, "utf8");
  const Ledger = require(LEDGER_PATH);
  const V = require(SRC_PATH);
  installPurityGuards();

  const T_LOCK = "2026-12-09T02:30:00.000Z";
  const T_LOCK_2 = "2026-12-10T02:30:00.000Z";

  // =====================================================================
  // 0. 模块外形与工程约定
  // =====================================================================
  ok(src.startsWith('"use strict";\n(function (root, factory) {\n  const api = factory();\n  root.GuanChaoValueOS = api;'), "UMD header mirrors ashare_ledger.js");
  ok(/if \(typeof module === "object" && module\.exports\) \{\s*module\.exports = api;\s*\}/.test(src), "CommonJS export branch present");
  ok(V && V.VERSION === "4.1.0", "VERSION is 4.1.0");
  ok(globalThis.GuanChaoValueOS === V, "global GuanChaoValueOS is the exported api");
  ok(!/Date\.now\s*\(/.test(src), "source never calls the system clock");
  ok(!/new Date\(\s*\)/.test(src), "source never builds an argument-less Date");
  ok(!/Math\.random/.test(src), "source never uses randomness");
  ok(!/\bfetch\s*\(/.test(src) && !/XMLHttpRequest/.test(src), "source never does network IO");
  ok(!/\bdocument\./.test(src) && !/localStorage/.test(src), "source never touches DOM or storage");
  ok(!/setTimeout|setInterval/.test(src), "source has no timers");
  ok(!/require\(\s*["']crypto["']\s*\)/.test(src), "source has no crypto dependency");
  ok(!/\?\.[A-Za-z_$(\[]/.test(src) && !/\?\?/.test(src), "source stays ES2019 (no optional chaining / nullish coalescing)");
  ok(!/\b\d+n\b/.test(src), "source stays ES2019 (no BigInt literals)");
  ["必涨", "稳赚", "包赚", "保证盈利", "保本", "翻倍", "暴富", "躺赚", "躺赢", "稳赢"].forEach((w) => {
    ok(!src.includes(w), "no profit-promise wording in source: " + w);
  });
  [
    "POD", "POD_LABELS", "POD_RULES", "isValidPod", "normalizePod", "migrateHoldingsToPods",
    "SWING_STOP_PCT", "canRelabelPod",
    "CONTRACT_RULES", "createContract", "editContract", "lockContract", "amendContract", "verifyContract", "isContractLocked", "canBuyValuePod",
    "CRISIS_THRESHOLDS", "detectCrisisTriggers",
    "TYPE_A_THRESHOLDS", "TYPE_B_SCENARIOS", "TYPE_C_FLAGS", "TYPE_C_WARNING", "FIVE_QUESTIONS", "FIVE_QUESTION_RULES", "scoreFiveQuestions", "triageCrisis",
    "PYRAMID_DEFAULTS", "getLotRule", "maxSharesForBudget", "buildPyramidPlan", "nextPyramidAction",
    "VALUE_EXIT_RULES", "evaluateValueExit",
    "BREAKER_THRESHOLDS", "SHORT_CYCLE_OSCILLATORS", "RECOVERY_THRESHOLDS", "indicatorCircuitBreaker",
    "PRE_ORDER_COOLDOWN_SECONDS", "CONTRACT_RECHECK_ITEMS", "buildShareholderView", "preOrderCooldown", "buildPreOrderRecheck",
    "SIGNAL_ERROR_TYPES", "sha256Hex"
  ].forEach((k) => ok(V[k] !== undefined, "api exposes " + k));

  // 浏览器形态：没有 require / module，账本模块也没加载时仍可用（走内置整手规则）。
  function loadInBrowserLikeContext(withLedger) {
    const ctx = { window: {} };
    ctx.globalThis = ctx.window;
    vm.createContext(ctx);
    if (withLedger) vm.runInContext(fs.readFileSync(LEDGER_PATH, "utf8"), ctx, { filename: "ashare_ledger.js" });
    vm.runInContext(src, ctx, { filename: "black_swan_value_os.js" });
    return ctx.window.GuanChaoValueOS;
  }
  const VStandalone = loadInBrowserLikeContext(false);
  const VWithLedger = loadInBrowserLikeContext(true);
  ok(VStandalone && VStandalone.VERSION === "4.1.0", "loads in a browser-like context without require/module");
  ok(VWithLedger && VWithLedger.VERSION === "4.1.0", "loads next to LanShuLedger in a browser-like context");
  const bare = vm.createContext({});
  vm.runInContext(src, bare);
  ok(bare.GuanChaoValueOS && bare.GuanChaoValueOS.VERSION === "4.1.0", "loads in a bare global context");

  // =====================================================================
  // 1. 纯 JS SHA-256（契约哈希的基础）
  // =====================================================================
  ok(V.sha256Hex("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "sha256 of empty string");
  ok(V.sha256Hex("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256 of abc");
  [
    "观潮 · 价值建仓契约卡",
    "a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(65), "a".repeat(119), "a".repeat(120),
    "契约".repeat(500),
    "四字节字符 😀 𠮷 结束",
    "\ud83dabc",
    "abc\udc00",
    JSON.stringify({ k: [1, 2, 3], s: "混合 mixed ±%" })
  ].forEach((s, i) => {
    ok(V.sha256Hex(s) === crypto.createHash("sha256").update(s, "utf8").digest("hex"), "sha256 matches node crypto for vector #" + i);
  });

  // =====================================================================
  // 2. 双舱字段与旧持仓无损迁移（GC-16，红线 6.2-1）
  // =====================================================================
  eq(V.POD, { SWING: "SWING", VALUE_CRISIS: "VALUE_CRISIS" }, "POD enum");
  ok(Object.isFrozen(V.POD) && Object.isFrozen(V.POD_RULES), "POD constants are frozen");
  ok(V.isValidPod("SWING") && V.isValidPod("VALUE_CRISIS") && !V.isValidPod("VALUE") && !V.isValidPod(null), "isValidPod");
  ok(isChinese(V.POD_LABELS.SWING) && isChinese(V.POD_LABELS.VALUE_CRISIS), "pod labels are Chinese");

  // 账本默认持仓自 v4.1 起自带 pod；这里去掉它，模拟 v4.0 线上存量记录
  ok(Ledger.createDefaultHoldings().length === 0, "shipped ledger default is empty; the legacy sample comes from the synthetic fixture");
  const legacyHoldings = require("./fixtures/demo_ledger.js").masterHoldings().map((h) => {
    const c = Object.assign({}, h);
    delete c.pod;
    return c;
  });
  ok(legacyHoldings.length === 3 && legacyHoldings.every((h) => h.pod === undefined), "ledger default holdings are legacy records without pod");
  legacyHoldings.forEach((h) => {
    const before = JSON.stringify(h);
    const frozen = deepFreeze(JSON.parse(before));
    const out = V.normalizePod(frozen);
    ok(out !== frozen, h.code + " migration returns a new object");
    ok(out.pod === "SWING", h.code + " legacy record lands in SWING");
    const rest = Object.assign({}, out);
    delete rest.pod;
    eq(rest, JSON.parse(before), h.code + " every other field survives unchanged");
    eq(Object.keys(out).slice(0, -1), Object.keys(frozen), h.code + " key order preserved, pod appended last");
    ok(Object.keys(out).length === Object.keys(frozen).length + 1, h.code + " exactly one field added");
    ok(out.lots !== frozen.lots && out.lots[0] !== frozen.lots[0], h.code + " nested lots are copied, not shared");
    eq(out.lots, JSON.parse(before).lots, h.code + " lot details identical");
    ok(JSON.stringify(frozen) === before, h.code + " input record not mutated");
    eq(V.normalizePod(out), out, h.code + " migration is idempotent");
  });
  const jtl = V.normalizePod(legacyHoldings[0]);
  const xj = V.normalizePod(legacyHoldings[1]);
  ok(jtl.code === "600036" && jtl.shares === 600 && jtl.cost === 38.0167 && jtl.lots.length === 2 && jtl.mwaCostPoolCents === 2281000, "demo 600036 600 股 with 2 lots intact after migration");
  ok(xj.code === "600900" && xj.shares === 400 && xj.cost === 27.5125 && xj.lots.length === 1 && xj.mwaCostPoolCents === 1100500, "demo 600900 400 股 @ 27.5125 intact after migration");
  eq(jtl.lots.map((l) => l.feeCents), [500, 500], "demo split-commission lots intact");

  ok(V.normalizePod({ code: "600001", pod: "VALUE_CRISIS" }).pod === "VALUE_CRISIS", "valid VALUE_CRISIS pod kept");
  ok(V.normalizePod({ code: "600001", pod: "SWING" }).pod === "SWING", "valid SWING pod kept");
  ok(V.normalizePod({ code: "600001", pod: " value_crisis " }).pod === "VALUE_CRISIS", "case/whitespace variants canonicalised");
  ["VALUE", "", null, undefined, 1, {}, [], true, "swing-ish"].forEach((bad, i) => {
    const out = V.normalizePod({ code: "600001", name: "样本公司甲", shares: 100, pod: bad });
    ok(out.pod === "SWING" && out.code === "600001" && out.shares === 100, "invalid pod #" + i + " falls back to SWING without touching other fields");
  });
  ok(V.normalizePod(null) === null && V.normalizePod(undefined) === undefined && V.normalizePod("x") === "x", "non-object input is returned as is, never fabricated");

  const mixed = [legacyHoldings[0], { code: "600001", pod: "VALUE_CRISIS", shares: 100 }, { code: "000099", pod: "weird", shares: 200 }, null];
  const mig = V.migrateHoldingsToPods(mixed);
  ok(mig.holdings.length === 4, "migration never drops a record");
  eq(mig.holdings.map((h) => (h ? h.pod : null)), ["SWING", "VALUE_CRISIS", "SWING", null], "pods after batch migration");
  ok(mig.migratedCount === 2, "two records needed a pod");
  ok(mig.report.length === 4 && mig.report[2].from === "weird" && mig.report[2].to === "SWING" && mig.report[2].changed === true, "report keeps the original invalid value");
  ok(mig.report[1].changed === false && mig.report[0].changed === true && mig.report[0].code === "600036", "report flags which records changed");
  ok(mixed[0].pod === undefined && mixed[2].pod === "weird", "batch migration does not mutate inputs");
  eq(V.migrateHoldingsToPods(null), { holdings: [], migratedCount: 0, report: [] }, "non-array batch input yields empty result");
  eq(V.migrateHoldingsToPods(mig.holdings).migratedCount, 0, "second migration pass changes nothing");

  eq(V.POD_RULES.dimensions.map((d) => d.key), ["profitSource", "idleState", "universe", "entryTrigger", "exitRule", "firewall"], "POD_RULES has the six comparison dimensions in table order");
  V.POD_RULES.dimensions.forEach((d) => {
    ok(isChinese(d.label), "dimension label Chinese: " + d.key);
    ok(isChinese(V.POD_RULES.SWING[d.key]) && isChinese(V.POD_RULES.VALUE_CRISIS[d.key]), "both pods describe " + d.key);
  });
  ok(V.POD_RULES.SWING.exitRule.includes("6.5%") && V.POD_RULES.SWING.exitRule.includes("0.98"), "swing exit rule carries -6.5% and 0.98×MA20");
  ok(V.POD_RULES.VALUE_CRISIS.exitRule.includes("5%") && V.POD_RULES.VALUE_CRISIS.exitRule.includes("不设"), "value exit rule: no price stop, share loss > 5%");
  ok(V.POD_RULES.VALUE_CRISIS.universe.includes("10~15"), "value universe is a 10~15 name whitelist");
  ok(V.POD_RULES.SWING.params.stopLossPct === 6.5 && V.POD_RULES.SWING.params.ma20StopFactor === 0.98, "swing params numeric");
  ok(V.POD_RULES.VALUE_CRISIS.params.minFalsifiers === 3 && V.POD_RULES.VALUE_CRISIS.params.marketShareLossPct === 5, "value params numeric");
  ok(V.SWING_STOP_PCT === 6.5, "SWING_STOP_PCT default 6.5");

  // =====================================================================
  // 3. 金字塔计划（先建，后面契约和视图要引用）
  // =====================================================================
  const plan = V.buildPyramidPlan({ budgetCents: 10000000, firstEntryPriceCents: 1000, code: "600001", name: "样本公司甲" });
  ok(plan.ok === true && plan.errors.length === 0, "default pyramid plan builds");
  eq(plan.tierWeights, [30, 35, 35], "default weights 30/35/35");
  eq(plan.gapPctRange, [8, 12], "default gap range 8~12");
  eq(plan.tier2GapPct, [8, 10], "tier 2 band is a further 8%~10%");
  ok(plan.tier3GapPct === 10 && plan.minGapTradingDays === 5, "tier 3 further 10%, min gap 5 trading days");
  ok(plan.tiers.length === 3, "three tiers");
  eq(plan.tiers.map((t) => t.budgetCents), [3000000, 3500000, 3500000], "tier budgets");
  eq(plan.tiers.map((t) => t.triggerPriceCents), [1000, 920, 828], "tier trigger prices: 1000 → -8% → further -10%");
  eq(plan.tiers.map((t) => t.triggerBandLowCents), [null, 900, 810], "band low prices");
  eq(plan.tiers.map((t) => t.shares), [3000, 3800, 4200], "lot-rounded shares (100-share lots)");
  eq(plan.tiers.map((t) => t.amountCents), [3000000, 3496000, 3477600], "tier amounts");
  eq(plan.tiers.map((t) => t.residualCents), [0, 4000, 22400], "tier residual cash");
  eq(plan.tiers.map((t) => t.cumulativeDropPct), [0, 8, 17.2], "cumulative drop from first entry");
  ok(plan.plannedSpendCents === 9973600 && plan.leftoverCents === 26400, "planned spend and leftover cash");
  ok(plan.plannedShares === 11000 && plan.plannedAvgCostCents === 907, "planned shares and average cost");
  ok(plan.feasible === true, "plan feasible");
  ok(plan.tiers[0].altTrigger === null, "tier 1 has no alternative trigger");
  ok(plan.tiers[1].altTrigger.id === "PANIC_VOLUME_DAY" && plan.tiers[1].altTrigger.label.includes("恐慌极值放量换手日") && plan.tiers[1].altTrigger.requiresTradingDays === 5, "tier 2 alternative: panic volume day after >= 5 trading days");
  ok(plan.tiers[2].altTrigger.id === "WEEKLY_STABILIZED" && plan.tiers[2].altTrigger.label.includes("周线止跌企稳") && plan.tiers[2].altTrigger.requiresTradingDays === 5, "tier 3 alternative: first weekly stabilisation");
  ok(plan.lotRule.minBuyQty === 100 && plan.lotRule.buyStep === 100 && plan.lotRule.board === "MAIN", "main board lot rule");
  ok(/^PYR-[0-9a-f]{16}$/.test(plan.planId), "planId is a deterministic hash id");
  ok(plan.code === "600001" && plan.name === "样本公司甲" && plan.budgetCents === 10000000 && plan.firstEntryPriceCents === 1000, "plan echoes inputs");
  ok(Object.isFrozen(plan) && Object.isFrozen(plan.tiers) && Object.isFrozen(plan.tiers[0]), "plan is frozen");
  ok(allChinese(plan.rules) && hasText(plan.rules, "同一交易日"), "plan rules mention the one-tier-per-day rule");
  plan.tiers.forEach((t) => ok(isChinese(t.label) && isChinese(t.triggerText), "tier " + t.tier + " has Chinese label and trigger text"));
  eq(V.buildPyramidPlan({ budgetCents: 10000000, firstEntryPriceCents: 1000, code: "600001", name: "样本公司甲" }), plan, "plan is deterministic");
  ok(V.buildPyramidPlan({ budgetCents: 10000001, firstEntryPriceCents: 1000, code: "600001", name: "样本公司甲" }).planId !== plan.planId, "planId changes with budget");
  ok(V.buildPyramidPlan({ budgetCents: 10000000, firstEntryPriceCents: 1001, code: "600001", name: "样本公司甲" }).planId !== plan.planId, "planId changes with entry price");

  // 预算不能整除时，三档预算之和仍等于总预算
  const oddPlan = V.buildPyramidPlan({ budgetCents: 1000001, firstEntryPriceCents: 1000, code: "600001", name: "样本公司甲" });
  eq(oddPlan.tiers.map((t) => t.budgetCents), [300000, 350000, 350001], "odd budget split, remainder goes to tier 3");
  ok(oddPlan.tiers.reduce((a, t) => a + t.budgetCents, 0) === 1000001, "tier budgets sum to the total");
  ok(oddPlan.plannedSpendCents + oddPlan.leftoverCents === 1000001, "spend + leftover = budget");

  // 科创板 688：200 股起，之后 1 股递增
  const star = V.buildPyramidPlan({ budgetCents: 4290000, firstEntryPriceCents: 5000, code: "688001", name: "样本科创甲" });
  ok(star.ok && star.lotRule.board === "STAR" && star.lotRule.minBuyQty === 200 && star.lotRule.buyStep === 1, "STAR lot rule: min 200, step 1");
  eq(star.tiers.map((t) => t.triggerPriceCents), [5000, 4600, 4140], "STAR trigger prices");
  eq(star.tiers.map((t) => t.shares), [257, 326, 362], "STAR shares keep 1-share steps above 200");
  eq(star.tiers.map((t) => t.amountCents), [1285000, 1499600, 1498680], "STAR amounts");
  const starSmall = V.buildPyramidPlan({ budgetCents: 3300000, firstEntryPriceCents: 5000, code: "688001", name: "样本科创甲" });
  eq(starSmall.tiers.map((t) => t.shares), [0, 251, 278], "STAR tier below 200 shares buys nothing");
  ok(starSmall.tiers[0].feasible === false && starSmall.feasible === false && starSmall.warnings.length > 0, "STAR infeasible tier is flagged");
  ok(starSmall.tiers[0].amountCents === 0 && starSmall.tiers[0].residualCents === 990000, "infeasible tier keeps its cash");
  const mainSame = V.buildPyramidPlan({ budgetCents: 3300000, firstEntryPriceCents: 5000, code: "600001", name: "样本公司甲" });
  eq(mainSame.tiers.map((t) => t.shares), [100, 200, 200], "same budget on main board rounds down to 100-share lots");
  const star689 = V.buildPyramidPlan({ budgetCents: 4290000, firstEntryPriceCents: 5000, code: "689001", name: "样本科创乙" });
  ok(star689.lotRule.board === "STAR" && star689.tiers[0].shares === 257, "689 prefix uses the STAR rule too");

  // 低价股
  const penny = V.buildPyramidPlan({ budgetCents: 1000000, firstEntryPriceCents: 87, code: "002001", name: "样本低价股" });
  eq(penny.tiers.map((t) => t.triggerPriceCents), [87, 80, 72], "low-priced triggers floor to the cent");
  eq(penny.tiers.map((t) => t.triggerBandLowCents), [null, 78, 70], "low-priced band lows");
  eq(penny.tiers.map((t) => t.shares), [3400, 4300, 4800], "low-priced shares in 100-share lots");
  eq(penny.tiers.map((t) => t.amountCents), [295800, 344000, 345600], "low-priced amounts");
  ok(penny.leftoverCents === 14600, "low-priced leftover cash");
  penny.tiers.forEach((t) => ok(t.amountCents <= t.budgetCents && t.shares % 100 === 0, "low-priced tier " + t.tier + " never exceeds its budget"));
  const threeCent = V.buildPyramidPlan({ budgetCents: 1000000, firstEntryPriceCents: 3, code: "002001", name: "样本低价股" });
  eq(threeCent.tiers.map((t) => t.triggerPriceCents), [3, 2, 1], "3-cent price still yields strictly lower triggers");
  ok(V.buildPyramidPlan({ budgetCents: 1000000, firstEntryPriceCents: 2, code: "002001", name: "样本低价股" }).ok === false, "2-cent price cannot produce three distinct tiers");
  ok(V.buildPyramidPlan({ budgetCents: 1000000, firstEntryPriceCents: 1, code: "002001", name: "样本低价股" }).ok === false, "1-cent price rejected");

  // 高价股：预算不足一手
  const pricey = V.buildPyramidPlan({ budgetCents: 10000000, firstEntryPriceCents: 150000, code: "600002", name: "样本高价股" });
  eq(pricey.tiers.map((t) => t.shares), [0, 0, 0], "budget below one lot buys nothing");
  ok(pricey.ok === true && pricey.feasible === false && pricey.leftoverCents === 10000000 && pricey.plannedAvgCostCents === null, "infeasible plan keeps all cash and has no average cost");
  ok(hasText(pricey.warnings, "不足"), "infeasible plan warns in Chinese");

  // 北交所：100 股起，1 股递增
  const bse = V.buildPyramidPlan({ budgetCents: 1000000, firstEntryPriceCents: 1234, code: "920001", name: "样本北交甲" });
  ok(bse.lotRule.board === "BSE" && bse.lotRule.minBuyQty === 100 && bse.lotRule.buyStep === 1, "BSE lot rule");
  ok(bse.tiers[0].shares === 243, "BSE shares: floor(300000/1234) = 243, 1-share steps");

  // 参数校验
  const bad = (extra) => V.buildPyramidPlan(Object.assign({ budgetCents: 10000000, firstEntryPriceCents: 1000, code: "600001", name: "样本公司甲" }, extra));
  [
    [{ budgetCents: 0 }, "zero budget"],
    [{ budgetCents: -5 }, "negative budget"],
    [{ budgetCents: undefined }, "missing budget"],
    [{ budgetCents: "abc" }, "non-numeric budget"],
    [{ firstEntryPriceCents: 0 }, "zero price"],
    [{ firstEntryPriceCents: null }, "missing price"],
    [{ code: "60001" }, "5-digit code"],
    [{ code: "" }, "empty code"],
    [{ tierWeights: [30, 35] }, "two weights"],
    [{ tierWeights: [30, 35, 36] }, "weights not summing to 100"],
    [{ tierWeights: [100, 0, 0] }, "all-in first tier"],
    [{ tierWeights: [50, 25, 25] }, "first tier larger than later tiers"],
    [{ tierWeights: [30, 35, "x"] }, "non-numeric weight"],
    [{ gapPctRange: [5, 10] }, "gap below 8%"],
    [{ gapPctRange: [12, 8] }, "gap range reversed"],
    [{ gapPctRange: [8, 60] }, "gap absurdly large"],
    [{ gapPctRange: [8] }, "gap range malformed"],
    [{ minGapTradingDays: 4 }, "min gap below 5 trading days"],
    [{ minGapTradingDays: 5.5 }, "fractional trading days"]
  ].forEach((row) => {
    const r = bad(row[0]);
    ok(r.ok === false && r.errors.length > 0 && allChinese(r.errors) && r.tiers.length === 0, "pyramid rejects " + row[1]);
  });
  ok(V.buildPyramidPlan().ok === false && V.buildPyramidPlan(null).ok === false, "pyramid rejects missing input");
  const wide = bad({ gapPctRange: [10, 20] });
  ok(wide.ok === true && wide.warnings.length > 0 && wide.tier3GapPct === 15, "gap above 12% is allowed with a warning (more conservative)");
  eq(wide.tiers.map((t) => t.triggerPriceCents), [1000, 900, 765], "wide gap triggers");
  ok(bad({ minGapTradingDays: 8 }).minGapTradingDays === 8, "longer min gap accepted");
  ok(bad({ tierWeights: [20, 30, 50] }).ok === true, "pyramid-shaped custom weights accepted");
  const noName = V.buildPyramidPlan({ budgetCents: 10000000, firstEntryPriceCents: 1000, code: "600001" });
  ok(noName.ok === true && noName.name === "600001", "missing name falls back to the code");

  // 整手规则：有账本时用账本，没有时内置规则与账本一致
  ["600001", "000099", "002001", "300001", "301001", "688001", "689001", "920001", "830001", "870001", "430001", "510300", "159915"].forEach((code) => {
    const profile = Ledger.getBoardProfile(code, "样本");
    const withLedger = V.getLotRule(code, "样本");
    const standalone = VStandalone.getLotRule(code, "样本");
    ok(withLedger.minBuyQty === profile.minBuyQty && withLedger.buyStep === profile.buyStep && withLedger.source === "LEDGER", code + " lot rule comes from LanShuLedger");
    ok(standalone.minBuyQty === profile.minBuyQty && standalone.buyStep === profile.buyStep && standalone.board === profile.board && standalone.source === "BUILTIN", code + " built-in lot rule matches the ledger");
  });
  ok(VWithLedger.getLotRule("688001", "样本").source === "LEDGER", "browser context picks up window.LanShuLedger");
  const standalonePlan = VStandalone.buildPyramidPlan({ budgetCents: 4290000, firstEntryPriceCents: 5000, code: "688001", name: "样本科创甲" });
  ok(JSON.stringify(standalonePlan.tiers.map((t) => t.shares)) === "[257,326,362]", "standalone build gives the same STAR shares");
  ok(V.maxSharesForBudget(3500000, 920, { minBuyQty: 100, buyStep: 100 }) === 3800, "maxSharesForBudget main board");
  ok(V.maxSharesForBudget(995000, 5000, { minBuyQty: 200, buyStep: 1 }) === 0 && V.maxSharesForBudget(1000000, 5000, { minBuyQty: 200, buyStep: 1 }) === 200, "maxSharesForBudget STAR boundary at 200 shares");
  ok(V.maxSharesForBudget(99999, 1000, { minBuyQty: 100, buyStep: 100 }) === 0 && V.maxSharesForBudget(100000, 1000, { minBuyQty: 100, buyStep: 100 }) === 100, "maxSharesForBudget main boundary at one lot");
  ok(V.maxSharesForBudget(null, 1000, { minBuyQty: 100, buyStep: 100 }) === 0 && V.maxSharesForBudget(100000, 0, { minBuyQty: 100, buyStep: 100 }) === 0, "maxSharesForBudget handles missing inputs");

  // =====================================================================
  // 4. 金字塔执行判断：每天最多一档
  // =====================================================================
  const F1 = { tier: 1, priceCents: 1000, shares: 3000 };
  const F2 = { tier: 2, priceCents: 920, shares: 3800 };
  const F3 = { tier: 3, priceCents: 828, shares: 4200 };
  let a = V.nextPyramidAction(plan, { priceCents: 1001, fills: [] });
  ok(a.canFire === false && a.state === "WAIT" && a.tier === null && a.pendingTier === 1 && allChinese(a.reasons), "tier 1 waits above the entry price");
  a = V.nextPyramidAction(plan, { priceCents: 1000 });
  ok(a.canFire === true && a.state === "FIRE" && a.tier === 1 && a.via === "ENTRY_ZONE", "tier 1 fires exactly at the entry price");
  eq(a.order, { tier: 1, limitPriceCents: 1000, budgetCents: 3000000, shares: 3000, amountCents: 3000000 }, "tier 1 order");
  a = V.nextPyramidAction(plan, { priceCents: 950, fills: [] });
  ok(a.canFire && a.order.shares === 3100 && a.order.amountCents === 2945000, "tier 1 shares are recomputed at the actual lower price");
  a = V.nextPyramidAction(plan, { fills: [] });
  ok(a.canFire === false && a.state === "UNKNOWN" && allChinese(a.reasons), "missing price → unknown, never fires");

  // 同日第二档：一律不许
  a = V.nextPyramidAction(plan, { priceCents: 800, tradingDaysSinceLastFill: 0, fills: [F1] });
  ok(a.canFire === false && a.state === "BLOCKED_SAME_DAY" && a.sameDayBlocked === true && a.pendingTier === 2 && a.tier === null, "tier 2 blocked on the day tier 1 filled, even 20% lower");
  ok(hasText(a.reasons, "同一交易日"), "same-day block explains itself");
  a = V.nextPyramidAction(plan, { priceCents: 800, tradingDaysSinceLastFill: 0, fills: [F1], panicVolumeDay: true, weeklyStabilized: true });
  ok(a.canFire === false && a.state === "BLOCKED_SAME_DAY", "same-day block holds even with condition flags set");
  a = V.nextPyramidAction(plan, { priceCents: 800, fills: [F1] });
  ok(a.canFire === false && a.state === "UNKNOWN", "unknown days-since-fill cannot prove it is a different day → no fire");
  a = V.nextPyramidAction(plan, { priceCents: 800, tradingDaysSinceLastFill: 3, tradingDay: "2026-12-09", fills: [Object.assign({ tradingDay: "2026-12-09" }, F1)] });
  ok(a.canFire === false && a.state === "BLOCKED_SAME_DAY", "matching trading-day stamps block even if the day counter disagrees");
  a = V.nextPyramidAction(plan, { priceCents: 900, tradingDay: "2026-12-09", fills: [Object.assign({ tradingDay: "2026-12-08" }, F1)] });
  ok(a.canFire === true && a.tier === 2 && a.via === "PRICE_GAP", "different trading-day stamps prove it is not the same day");

  // 第 2 档价格条件：较上一档成交价再跌 8%
  a = V.nextPyramidAction(plan, { priceCents: 920, tradingDaysSinceLastFill: 1, fills: [F1] });
  ok(a.canFire === true && a.tier === 2 && a.via === "PRICE_GAP" && a.priceTriggerCents === 920, "tier 2 fires exactly at -8%");
  eq(a.order, { tier: 2, limitPriceCents: 920, budgetCents: 3500000, shares: 3800, amountCents: 3496000 }, "tier 2 order");
  a = V.nextPyramidAction(plan, { priceCents: 921, tradingDaysSinceLastFill: 1, fills: [F1] });
  ok(a.canFire === false && a.state === "WAIT" && a.pendingTier === 2 && a.distanceToPriceTriggerPct === 0.11, "tier 2 waits one cent above the trigger");
  a = V.nextPyramidAction(plan, { priceCents: 880, tradingDaysSinceLastFill: 2, fills: [{ tier: 1, priceCents: 950, shares: 3100 }] });
  ok(a.canFire === false && a.priceTriggerCents === 874, "tier 2 trigger follows the actual fill price (950 → 874)");
  a = V.nextPyramidAction(plan, { priceCents: 874, tradingDaysSinceLastFill: 2, fills: [{ tier: 1, priceCents: 950, shares: 3100 }] });
  ok(a.canFire === true && a.tier === 2, "tier 2 fires at the dynamic trigger");

  // 第 2 档替代条件：恐慌极值放量换手日，且距上次成交 >= 5 个交易日
  a = V.nextPyramidAction(plan, { priceCents: 960, tradingDaysSinceLastFill: 4, fills: [F1], panicVolumeDay: true });
  ok(a.canFire === false && a.state === "WAIT" && hasText(a.reasons, "5"), "panic volume day after only 4 trading days waits");
  a = V.nextPyramidAction(plan, { priceCents: 960, tradingDaysSinceLastFill: 5, fills: [F1], panicVolumeDay: true });
  ok(a.canFire === true && a.tier === 2 && a.via === "CONDITION" && a.order.shares === 3600, "panic volume day after 5 trading days fires tier 2");
  a = V.nextPyramidAction(plan, { priceCents: 1010, tradingDaysSinceLastFill: 6, fills: [F1], panicVolumeDay: true });
  ok(a.canFire === false && a.state === "WAIT", "condition trigger never chases above the entry price");
  a = V.nextPyramidAction(plan, { priceCents: 960, tradingDaysSinceLastFill: 30, fills: [F1] });
  ok(a.canFire === false && a.state === "WAIT", "time alone never fires a tier");
  a = V.nextPyramidAction(plan, { priceCents: 960, tradingDaysSinceLastFill: 30, fills: [F1], panicVolumeDay: false, weeklyStabilized: true });
  ok(a.canFire === false, "tier 2 ignores the tier-3 condition flag");
  a = V.nextPyramidAction(plan, { priceCents: 960, tradingDay: "2026-12-20", fills: [Object.assign({ tradingDay: "2026-12-08" }, F1)], panicVolumeDay: true });
  ok(a.canFire === false && a.state === "WAIT", "condition path needs a known day count, date stamps alone are not enough");

  // 第 3 档：较第 2 档成交价再跌 10%，或周线止跌企稳
  a = V.nextPyramidAction(plan, { priceCents: 828, tradingDaysSinceLastFill: 1, fills: [F1, F2] });
  ok(a.canFire === true && a.tier === 3 && a.via === "PRICE_GAP" && a.priceTriggerCents === 828 && a.order.shares === 4200, "tier 3 fires exactly at a further -10%");
  a = V.nextPyramidAction(plan, { priceCents: 829, tradingDaysSinceLastFill: 1, fills: [F1, F2] });
  ok(a.canFire === false && a.pendingTier === 3, "tier 3 waits one cent above its trigger");
  a = V.nextPyramidAction(plan, { priceCents: 900, tradingDaysSinceLastFill: 5, fills: [F1, F2], weeklyStabilized: true });
  ok(a.canFire === true && a.tier === 3 && a.via === "CONDITION", "weekly stabilisation after 5 trading days fires tier 3");
  a = V.nextPyramidAction(plan, { priceCents: 900, tradingDaysSinceLastFill: 4, fills: [F1, F2], weeklyStabilized: true });
  ok(a.canFire === false, "weekly stabilisation after 4 trading days waits");
  a = V.nextPyramidAction(plan, { priceCents: 900, tradingDaysSinceLastFill: 9, fills: [F1, F2], panicVolumeDay: true });
  ok(a.canFire === false, "tier 3 ignores the tier-2 condition flag");
  a = V.nextPyramidAction(plan, { priceCents: 760, tradingDaysSinceLastFill: 2, fills: [F1, { tier: 2, priceCents: 850, shares: 4100 }] });
  ok(a.canFire === true && a.priceTriggerCents === 765, "tier 3 trigger follows the actual tier-2 fill (850 → 765)");

  // 跳空直接跌穿两档：当天也只给一档
  a = V.nextPyramidAction(plan, { priceCents: 700, tradingDaysSinceLastFill: 1, fills: [F1] });
  ok(a.canFire === true && a.tier === 2 && a.order.tier === 2, "gap through two triggers still yields only tier 2");
  a = V.nextPyramidAction(plan, { priceCents: 600, tradingDaysSinceLastFill: 0, fills: [F1, { tier: 2, priceCents: 700, shares: 5000 }] });
  ok(a.canFire === false && a.state === "BLOCKED_SAME_DAY" && a.pendingTier === 3, "tier 3 blocked on the day tier 2 filled");

  a = V.nextPyramidAction(plan, { priceCents: 500, tradingDaysSinceLastFill: 9, fills: [F1, F2, F3] });
  ok(a.canFire === false && a.state === "COMPLETE" && a.pendingTier === null, "all three tiers filled → plan complete");
  a = V.nextPyramidAction(plan, { priceCents: 900, tradingDaysSinceLastFill: 2, fills: [F2] });
  ok(a.canFire === false && a.state === "INVALID", "tier 2 fill without tier 1 is invalid");
  a = V.nextPyramidAction(plan, { priceCents: 900, tradingDaysSinceLastFill: 2, fills: [{ tier: 4, priceCents: 900 }] });
  ok(a.canFire === false && a.state === "INVALID", "unknown tier number is invalid");
  a = V.nextPyramidAction(plan, { priceCents: 900, tradingDaysSinceLastFill: 2, fills: [{ tier: 1 }] });
  ok(a.canFire === false && a.state === "INVALID", "fill without a price is invalid");
  a = V.nextPyramidAction(null, { priceCents: 900 });
  ok(a.canFire === false && a.state === "INVALID", "missing plan is invalid");
  a = V.nextPyramidAction(bad({ budgetCents: 0 }), { priceCents: 900 });
  ok(a.canFire === false && a.state === "INVALID", "failed plan is invalid");
  a = V.nextPyramidAction(pricey, { priceCents: 150000, fills: [] });
  ok(a.canFire === false && a.state === "INSUFFICIENT_BUDGET" && a.order === null, "tier whose budget cannot buy one lot does not fire");
  a = V.nextPyramidAction(plan, { priceCents: 920, tradingDaysSinceLastFill: 1, fills: [F1, { tier: 1, priceCents: 990, shares: 100 }] });
  ok(a.pendingTier === 2 && a.priceTriggerCents === 910, "several fills inside one tier: trigger uses the latest fill (990 → 910)");
  const frozenCtx = deepFreeze({ priceCents: 920, tradingDaysSinceLastFill: 1, fills: [{ tier: 1, priceCents: 1000, shares: 3000 }] });
  eq(V.nextPyramidAction(plan, frozenCtx), V.nextPyramidAction(plan, frozenCtx), "nextPyramidAction is deterministic and does not mutate input");

  // =====================================================================
  // 5. 价值建仓契约卡：填写校验、锁定、防改
  // =====================================================================
  const contractInput = {
    code: "600001",
    name: "样本公司甲",
    anchorThesis: "特许经营水电站，来水长期稳定，折旧到期后自由现金流逐年上升，分红比例写入公司章程。",
    falsifiers: [
      "连续两年自由现金流低于净利润的 70%",
      "分红比例下调到章程承诺的 70% 以下",
      "有息负债率升到 60% 以上且资金用于非主业并购"
    ],
    budgetCents: 10000000,
    pyramidPlan: plan
  };
  const created = V.createContract(deepFreeze(JSON.parse(JSON.stringify(Object.assign({}, contractInput, { pyramidPlan: undefined, pyramidPlanRef: plan.planId })))));
  ok(created.ok === true && created.errors.length === 0, "valid contract draft created from a plan reference");
  const created2 = V.createContract(contractInput);
  ok(created2.ok === true, "valid contract draft created from a plan object");
  const draft = created2.contract;
  eq(created.contract, draft, "plan object and plan reference give the same draft");
  ok(draft.status === "DRAFT" && draft.lockedAt === null && draft.hash === null && draft.version === 1 && draft.supersedesHash === null, "draft state");
  ok(draft.pod === "VALUE_CRISIS" && draft.code === "600001" && draft.budgetCents === 10000000 && draft.pyramidPlanRef === plan.planId, "draft fields");
  eq(draft.falsifiers.map((f) => f.id), ["F1", "F2", "F3"], "falsifiers get stable ids");
  ok(draft.falsifiers[0].label === contractInput.falsifiers[0], "falsifier text kept verbatim");
  ok(V.isContractLocked(draft) === false && V.verifyContract(draft).ok === false, "a draft is not a locked contract");

  const invalid = (patch) => V.createContract(Object.assign({}, contractInput, patch));
  [
    [{ code: "60001" }, "代码", "bad code"],
    [{ code: undefined }, "代码", "missing code"],
    [{ name: "  " }, "名称", "blank name"],
    [{ anchorThesis: "" }, "锚点", "empty thesis"],
    [{ anchorThesis: "看好" }, "锚点", "two-character thesis"],
    [{ anchorThesis: "好好好好好好好好好好好好好好好好" }, "锚点", "repeated-character thesis"],
    [{ anchorThesis: "。。。，，，！！！      ……" }, "锚点", "punctuation-only thesis"],
    [{ falsifiers: [] }, "3 条", "no falsifiers"],
    [{ falsifiers: contractInput.falsifiers.slice(0, 2) }, "3 条", "only two falsifiers"],
    [{ falsifiers: "连续两年自由现金流低于净利润的 70%" }, "3 条", "falsifiers not a list"],
    [{ falsifiers: [contractInput.falsifiers[0], contractInput.falsifiers[1], "变差"] }, "第 3 条", "vague third falsifier"],
    [{ falsifiers: [contractInput.falsifiers[0], contractInput.falsifiers[1], " 连续两年自由现金流低于净利润的70% "] }, "重复", "duplicate falsifier"],
    [{ falsifiers: [contractInput.falsifiers[0], contractInput.falsifiers[1], null] }, "第 3 条", "null falsifier"],
    [{ budgetCents: 0 }, "预算", "zero budget"],
    [{ budgetCents: -1 }, "预算", "negative budget"],
    [{ budgetCents: 100.5 }, "预算", "fractional-cent budget"],
    [{ budgetCents: undefined }, "预算", "missing budget"],
    [{ pyramidPlan: undefined }, "金字塔", "missing plan reference"],
    [{ pyramidPlan: undefined, pyramidPlanRef: "  " }, "金字塔", "blank plan reference"],
    [{ pyramidPlan: star }, "金字塔", "plan for another stock"],
    [{ budgetCents: 9000000 }, "金字塔", "plan budget differs from contract budget"],
    [{ pyramidPlan: bad({ budgetCents: 0 }) }, "金字塔", "failed plan"]
  ].forEach((row) => {
    const r = invalid(row[0]);
    ok(r.ok === false && r.contract === null && allChinese(r.errors) && hasText(r.errors, row[1]), "contract rejects " + row[2]);
  });
  ok(V.createContract().ok === false && V.createContract(null).ok === false && V.createContract("x").ok === false, "contract rejects missing input");
  const fourFals = invalid({ falsifiers: contractInput.falsifiers.concat(["主要水电站特许经营权到期后未能续期"]) });
  ok(fourFals.ok === true && fourFals.contract.falsifiers.length === 4 && fourFals.contract.falsifiers[3].id === "F4", "more than three falsifiers accepted");
  const priceLike = invalid({ falsifiers: [contractInput.falsifiers[0], contractInput.falsifiers[1], "股价跌破 20 日均线并且三天收不回"] });
  ok(priceLike.ok === true && priceLike.warnings.length === 1 && hasText(priceLike.warnings, "第 3 条") && hasText(priceLike.warnings, "价格"), "price-style falsifier is accepted with a warning");
  ok(created2.warnings.length === 0, "fundamental falsifiers raise no warning");
  const objFals = invalid({ falsifiers: contractInput.falsifiers.map((label) => ({ label: label })) });
  eq(objFals.contract, draft, "falsifiers may be given as {label} objects");

  // 锁定
  ok(V.lockContract(draft).ok === false && hasText(V.lockContract(draft).errors, "now"), "lock without now is refused (no system clock)");
  ok(V.lockContract(draft, "2026-12-09 10:30").ok === false, "lock refuses a time string without time zone");
  ok(V.lockContract(draft, NaN).ok === false && V.lockContract(draft, "昨天").ok === false, "lock refuses invalid time");
  ok(V.lockContract(null, T_LOCK).ok === false && V.lockContract({ code: "600001" }, T_LOCK).ok === false, "lock refuses non-contracts");
  const lockRes = V.lockContract(draft, T_LOCK);
  ok(lockRes.ok === true && lockRes.errors.length === 0, "lock succeeds");
  const locked = lockRes.contract;
  ok(locked !== draft && draft.status === "DRAFT", "lock returns a new object, the draft is untouched");
  ok(locked.status === "LOCKED" && locked.lockedAt === T_LOCK && /^[0-9a-f]{64}$/.test(locked.hash), "locked contract has lockedAt and a 64-hex hash");
  ok(V.isContractLocked(locked) === true && V.verifyContract(locked).ok === true && V.verifyContract(locked).errors.length === 0, "locked contract verifies");
  ok(V.lockContract(draft, T_LOCK).contract.hash === locked.hash, "same content + same time → same hash");
  ok(V.lockContract(draft, Date.parse(T_LOCK)).contract.hash === locked.hash, "millisecond timestamp gives the same lock");
  ok(V.lockContract(draft, new Date(Date.parse(T_LOCK))).contract.hash === locked.hash, "Date object gives the same lock");
  ok(V.lockContract(draft, "2026-12-09T10:30:00+08:00").contract.lockedAt === T_LOCK, "offset time is normalised to UTC ISO");
  ok(V.lockContract(draft, T_LOCK_2).contract.hash !== locked.hash, "different lock time → different hash");
  ok(V.lockContract(fourFals.contract, T_LOCK).contract.hash !== locked.hash, "different content → different hash");
  ok(V.lockContract(invalid({ anchorThesis: contractInput.anchorThesis + "补充一句。" }).contract, T_LOCK).contract.hash !== locked.hash, "thesis change → different hash");

  // 锁定后不可改
  ok(Object.isFrozen(locked) && Object.isFrozen(locked.falsifiers) && Object.isFrozen(locked.falsifiers[0]), "locked contract is deeply frozen");
  throws(() => { locked.anchorThesis = "改掉"; }, "assigning to a locked contract throws");
  throws(() => { locked.falsifiers.push({ id: "F4", label: "加一条" }); }, "pushing a falsifier into a locked contract throws");
  throws(() => { locked.falsifiers[0].label = "改掉"; }, "editing a locked falsifier throws");
  throws(() => { locked.budgetCents = 1; }, "editing a locked budget throws");
  const relock = V.lockContract(locked, T_LOCK_2);
  ok(relock.ok === false && hasText(relock.errors, "已锁定"), "re-locking is refused");
  const editLocked = V.editContract(locked, { anchorThesis: "换一个更宽松的说法，这样就不用认错了，继续拿着。" });
  ok(editLocked.ok === false && hasText(editLocked.errors, "已锁定") && editLocked.contract === locked, "editContract refuses a locked contract and returns it unchanged");
  ok(locked.anchorThesis === contractInput.anchorThesis, "locked text unchanged after refused edit");
  const roundTrip = JSON.parse(JSON.stringify(locked));
  ok(V.isContractLocked(roundTrip) === true, "locked contract survives JSON storage round-trip");
  [
    (c) => { c.anchorThesis = c.anchorThesis + "另外再补一句。"; },
    (c) => { c.budgetCents = 20000000; },
    (c) => { c.falsifiers[2].label = "有息负债率升到 90% 以上且资金用于非主业并购"; },
    (c) => { c.falsifiers.pop(); },
    (c) => { c.lockedAt = T_LOCK_2; },
    (c) => { c.pyramidPlanRef = "PYR-0000000000000000"; },
    (c) => { c.name = "样本公司丁"; },
    (c) => { c.code = "600002"; },
    (c) => { c.version = 2; },
    (c) => { c.hash = "0".repeat(64); },
    (c) => { c.status = "DRAFT"; },
    (c) => { delete c.hash; }
  ].forEach((mutate, i) => {
    const copy = JSON.parse(JSON.stringify(locked));
    mutate(copy);
    const v = V.verifyContract(copy);
    ok(v.ok === false && V.isContractLocked(copy) === false && allChinese(v.errors), "tampered copy #" + i + " fails verification");
  });
  ok(V.verifyContract(null).ok === false && V.verifyContract("x").ok === false && V.verifyContract({}).ok === false, "verify rejects junk");

  // 草稿可以改，改完是新草稿
  const edited = V.editContract(draft, { budgetCents: 10000000, anchorThesis: contractInput.anchorThesis + "水电上网电价由长期协议锁定。" });
  ok(edited.ok === true && edited.contract !== draft && edited.contract.status === "DRAFT" && edited.contract.anchorThesis.endsWith("长期协议锁定。"), "draft edit returns a new draft");
  ok(draft.anchorThesis === contractInput.anchorThesis, "original draft untouched by edit");
  ok(V.editContract(draft, { falsifiers: ["只有一条足够长的证伪条件写在这里"] }).ok === false, "draft edit is re-validated");

  // 修订：新版本，引用旧哈希
  const amendNoReason = V.amendContract(locked, { budgetCents: 10000000 });
  ok(amendNoReason.ok === false && hasText(amendNoReason.errors, "原因"), "amendment needs a written reason");
  const amendDraftOnly = V.amendContract(draft, { amendReason: "年报披露新的分红承诺，更新证伪口径" });
  ok(amendDraftOnly.ok === false, "only a locked contract can be amended");
  const amendTampered = V.amendContract(Object.assign(JSON.parse(JSON.stringify(locked)), { budgetCents: 1 }), { amendReason: "年报披露新的分红承诺，更新证伪口径" });
  ok(amendTampered.ok === false, "a tampered contract cannot be amended");
  const amendOtherCode = V.amendContract(locked, { code: "600002", amendReason: "年报披露新的分红承诺，更新证伪口径" });
  ok(amendOtherCode.ok === false && hasText(amendOtherCode.errors, "标的"), "amendment cannot switch to another stock");
  const amendDodging = V.amendContract(locked, { amendReason: "年报披露新的分红承诺，更新证伪口径" }, { triggeredFalsifierIds: ["F2"] });
  ok(amendDodging.ok === false && hasText(amendDodging.errors, "F2"), "amendment refused while a falsifier is triggered");
  const amend = V.amendContract(locked, {
    amendReason: "年报披露新的分红承诺，更新证伪口径",
    falsifiers: contractInput.falsifiers.concat(["主要水电站特许经营权到期后未能续期"])
  });
  ok(amend.ok === true && amend.contract.status === "DRAFT" && amend.contract.version === 2 && amend.contract.supersedesHash === locked.hash, "amendment is a new draft v2 referencing the old hash");
  ok(amend.contract.falsifiers.length === 4 && amend.contract.anchorThesis === locked.anchorThesis && amend.contract.amendReason.includes("分红承诺"), "amendment carries unchanged fields forward");
  ok(V.isContractLocked(amend.contract) === false, "amendment is not in force until locked");
  const lockedV2 = V.lockContract(amend.contract, T_LOCK_2).contract;
  ok(V.isContractLocked(lockedV2) && lockedV2.hash !== locked.hash && lockedV2.supersedesHash === locked.hash && lockedV2.version === 2, "locked amendment keeps the lineage");
  ok(V.isContractLocked(locked) === true && locked.version === 1, "the old contract object is untouched by the amendment");
  const forgedLineage = JSON.parse(JSON.stringify(lockedV2));
  forgedLineage.supersedesHash = "f".repeat(64);
  ok(V.isContractLocked(forgedLineage) === false, "changing the referenced old hash breaks verification");

  // 价值舱买入许可：必须有已锁定契约
  const WL = ["600001", "600002", "688001"];
  let buy = V.canBuyValuePod({ code: "600001", contract: locked, whitelist: WL });
  ok(buy.allowed === true && allChinese(buy.reasons), "value-pod buy allowed with locked contract + whitelist");
  buy = V.canBuyValuePod({ code: "600001", whitelist: WL });
  ok(buy.allowed === false && hasText(buy.reasons, "契约"), "value-pod buy refused without a contract");
  buy = V.canBuyValuePod({ code: "600001", contract: draft, whitelist: WL });
  ok(buy.allowed === false && hasText(buy.reasons, "契约"), "value-pod buy refused with a draft contract");
  buy = V.canBuyValuePod({ code: "600001", contract: amend.contract, whitelist: WL });
  ok(buy.allowed === false, "value-pod buy refused with an unlocked amendment");
  buy = V.canBuyValuePod({ code: "600001", contract: Object.assign(JSON.parse(JSON.stringify(locked)), { budgetCents: 99999999 }), whitelist: WL });
  ok(buy.allowed === false, "value-pod buy refused with a tampered contract");
  buy = V.canBuyValuePod({ code: "600002", contract: locked, whitelist: WL });
  ok(buy.allowed === false && hasText(buy.reasons, "600001"), "value-pod buy refused when the contract is for another stock");
  buy = V.canBuyValuePod({ code: "600001", contract: locked, whitelist: ["600002"] });
  ok(buy.allowed === false && hasText(buy.reasons, "白名单"), "value-pod buy refused off the whitelist");
  buy = V.canBuyValuePod({ code: "600001", contract: locked });
  ok(buy.allowed === false && hasText(buy.reasons, "白名单"), "value-pod buy refused when no whitelist is supplied");
  buy = V.canBuyValuePod({ code: "600001", contract: locked, whitelist: [{ code: "600001", name: "样本公司甲" }] });
  ok(buy.allowed === true, "whitelist may be a list of {code} objects");
  buy = V.canBuyValuePod({ code: "600001", contract: locked, whitelist: WL, vetoCodes: ["600001"] });
  ok(buy.allowed === false && hasText(buy.reasons, "否决"), "value-pod buy refused for a Type C vetoed stock");
  buy = V.canBuyValuePod({ code: "600001", contract: locked, whitelist: WL, orderCents: 3000000, filledCents: 7000000 });
  ok(buy.allowed === true, "order that exactly exhausts the budget is allowed");
  buy = V.canBuyValuePod({ code: "600001", contract: locked, whitelist: WL, orderCents: 3000001, filledCents: 7000000 });
  ok(buy.allowed === false && hasText(buy.reasons, "预算"), "order one cent over the contract budget is refused");
  buy = V.canBuyValuePod({ code: "600001", contract: locked, whitelist: WL, orderCents: 3000000 });
  ok(buy.allowed === false && hasText(buy.reasons, "预算"), "order amount without the filled amount cannot be checked → refused");
  buy = V.canBuyValuePod({});
  ok(buy.allowed === false && V.canBuyValuePod().allowed === false, "value-pod buy refused on empty input");

  // =====================================================================
  // 6. 严禁串舱锁
  // =====================================================================
  const mkHolding = (extra) => Object.assign({ code: "600001", name: "样本公司甲", shares: 1000, cost: 100, mwaCostPoolCents: 10000000 }, extra || {});
  const relabel = (extra) => V.canRelabelPod(Object.assign({ holding: mkHolding(), toPod: "VALUE_CRISIS", priceCents: 10500, hardStopCents: 9800, contract: locked, whitelist: WL }, extra || {}));

  let r = relabel();
  ok(r.allowed === true && r.fromPod === "SWING" && r.toPod === "VALUE_CRISIS" && r.blockers.length === 0 && allChinese(r.reasons), "profitable swing position with locked contract + whitelist may be relabelled");
  ok(r.stopTouched === false && r.lossPct === 0, "no loss, stop untouched");

  r = relabel({ priceCents: 9350 });
  ok(r.allowed === false && r.stopTouched === true && r.lock === "STOP_TOUCHED" && r.blockers.includes("STOP_TOUCHED") && r.lossPct === 6.5, "loss exactly 6.5% touches the stop → hard lock");
  ok(hasText(r.reasons, "6.5") && hasText(r.reasons, "止损"), "stop lock reason names the 6.5% line");
  r = relabel({ priceCents: 9351, hardStopCents: 9000 });
  ok(r.allowed === false && r.stopTouched === false && r.lock === "UNDER_WATER" && r.blockers.includes("UNDER_WATER") && !r.blockers.includes("STOP_TOUCHED"), "loss just under 6.5% is still blocked: under water");
  r = relabel({ priceCents: 9999 });
  ok(r.allowed === false && r.lock === "UNDER_WATER" && r.lossPct === 0.01, "one cent under cost is blocked");
  r = relabel({ priceCents: 10000 });
  ok(r.allowed === true && r.lossPct === 0, "break-even is not a loss");
  r = relabel({ priceCents: 5000 });
  ok(r.allowed === false && r.lock === "STOP_TOUCHED" && r.lossPct === 50, "deep loss is a hard lock");

  r = relabel({ priceCents: 10500, hardStopCents: 10500 });
  ok(r.allowed === false && r.stopTouched === true && r.lock === "STOP_TOUCHED", "price at the hard stop is locked even while in profit");
  r = relabel({ priceCents: 10500, hardStopCents: 10499 });
  ok(r.allowed === true, "one cent above the hard stop passes");
  r = relabel({ priceCents: 10400, hardStopCents: 10500 });
  ok(r.allowed === false && r.lock === "STOP_TOUCHED", "price below the hard stop is locked");

  r = relabel({ lowSinceEntryCents: 9350 });
  ok(r.allowed === false && r.lock === "STOP_TOUCHED" && r.stopTouched === true, "stop touched earlier (low since entry) stays locked after a recovery");
  r = relabel({ lowSinceEntryCents: 9351 });
  ok(r.allowed === true, "low since entry just above the stop does not lock");
  r = relabel({ lowSinceEntryCents: 9800 });
  ok(r.allowed === true, "a past low is only compared with the fixed -6.5% line; today's MA20 stop is not applied to past prices");
  r = relabel({ stopTouchedBefore: true });
  ok(r.allowed === false && r.lock === "STOP_TOUCHED", "explicit stop-touched flag locks");
  r = relabel({ holding: mkHolding({ stopTouched: true }) });
  ok(r.allowed === false && r.lock === "STOP_TOUCHED", "stop-touched flag on the holding locks");

  r = relabel({ priceCents: undefined });
  ok(r.allowed === false && r.blockers.includes("PRICE_UNKNOWN") && r.lossPct === null && r.stopTouched === null, "unknown price → blocked, loss unknown rather than zero");
  r = relabel({ hardStopCents: undefined });
  ok(r.allowed === false && r.blockers.includes("HARD_STOP_UNKNOWN"), "unknown hard stop → blocked");
  r = relabel({ holding: { code: "600001", name: "样本公司甲", shares: 1000 } });
  ok(r.allowed === false && r.blockers.includes("COST_UNKNOWN"), "unknown cost → blocked");
  r = relabel({ priceCents: undefined, hardStopCents: undefined, holding: { code: "600001" } });
  ok(r.allowed === false && r.lock === "UNKNOWN_DATA", "all market data unknown → UNKNOWN_DATA lock");

  r = relabel({ contract: undefined });
  ok(r.allowed === false && r.blockers.includes("CONTRACT_NOT_LOCKED") && hasText(r.reasons, "契约"), "no contract → blocked");
  r = relabel({ contract: draft });
  ok(r.allowed === false && r.blockers.includes("CONTRACT_NOT_LOCKED"), "draft contract → blocked");
  r = relabel({ contract: Object.assign(JSON.parse(JSON.stringify(locked)), { anchorThesis: "被悄悄改过的锚点说明文字，长度足够通过校验。" }) });
  ok(r.allowed === false && r.blockers.includes("CONTRACT_NOT_LOCKED"), "tampered contract → blocked");
  r = relabel({ holding: mkHolding({ code: "600002" }) });
  ok(r.allowed === false && r.blockers.includes("CONTRACT_NOT_LOCKED"), "contract for another stock → blocked");
  r = relabel({ whitelist: undefined });
  ok(r.allowed === false && r.blockers.includes("WHITELIST_UNKNOWN"), "no whitelist supplied → blocked");
  r = relabel({ whitelist: ["600002"] });
  ok(r.allowed === false && r.blockers.includes("NOT_ON_WHITELIST"), "not on the value whitelist → blocked");
  r = relabel({ whitelist: [] });
  ok(r.allowed === false && r.blockers.includes("NOT_ON_WHITELIST"), "empty whitelist → blocked");
  r = relabel({ vetoCodes: ["600001"] });
  ok(r.allowed === false && r.blockers.includes("TYPE_C_VETO"), "Type C vetoed stock → blocked");
  r = relabel({ priceCents: 9000, contract: undefined, whitelist: undefined });
  ok(r.lock === "STOP_TOUCHED" && r.blockers.includes("CONTRACT_NOT_LOCKED") && r.blockers.includes("WHITELIST_UNKNOWN") && r.reasons.length >= 3, "all failing conditions are reported, stop lock has priority");

  r = relabel({ priceCents: 9600, swingStopPct: 50, hardStopCents: 9000 });
  ok(r.allowed === false && r.lock === "UNDER_WATER", "a looser custom stop cannot unlock a losing position");
  r = relabel({ lowSinceEntryCents: 9350, swingStopPct: 50 });
  ok(r.allowed === false && r.lock === "STOP_TOUCHED", "custom stop pct can never be looser than 6.5%");
  r = relabel({ lowSinceEntryCents: 9500, swingStopPct: 5 });
  ok(r.allowed === false && r.lock === "STOP_TOUCHED", "tighter custom stop (5%) is honoured");
  r = relabel({ lowSinceEntryCents: 9501, swingStopPct: 5 });
  ok(r.allowed === true, "just above the tighter stop passes");

  r = relabel({ holding: { code: "600001", name: "样本公司甲", shares: 1000, cost: 100 } });
  ok(r.allowed === true, "cost resolved from yuan cost when no pool is present");
  r = relabel({ holding: { code: "600001", name: "样本公司甲", shares: 1000 }, costCents: 10000 });
  ok(r.allowed === true, "explicit costCents accepted");
  r = relabel({ holding: mkHolding({ pod: "swing" }) });
  ok(r.fromPod === "SWING" && r.allowed === true, "legacy/lowercase pod treated as SWING");

  r = V.canRelabelPod({ holding: mkHolding({ pod: "VALUE_CRISIS" }), toPod: "VALUE_CRISIS" });
  ok(r.allowed === false && r.noop === true && r.blockers.includes("SAME_POD"), "relabel to the same pod is a no-op");
  r = V.canRelabelPod({ holding: mkHolding(), toPod: "SWING" });
  ok(r.allowed === false && r.noop === true, "legacy holding to SWING is a no-op");
  r = V.canRelabelPod({ holding: mkHolding(), toPod: "LONG_TERM" });
  ok(r.allowed === false && r.blockers.includes("INVALID_TARGET_POD"), "unknown target pod refused");
  r = V.canRelabelPod({ toPod: "VALUE_CRISIS" });
  ok(r.allowed === false && r.blockers.includes("INVALID_HOLDING"), "missing holding refused");
  ok(V.canRelabelPod().allowed === false && V.canRelabelPod(null).allowed === false, "empty input refused");

  // 价值舱 → 波段舱：必须明确确认接受价格止损
  const valueHolding = mkHolding({ pod: "VALUE_CRISIS" });
  r = V.canRelabelPod({ holding: valueHolding, toPod: "SWING", priceCents: 10500, hardStopCents: 9800 });
  ok(r.allowed === false && r.blockers.includes("ACK_REQUIRED") && hasText(r.reasons, "止损"), "value → swing refused without acknowledgment");
  r = V.canRelabelPod({ holding: valueHolding, toPod: "SWING", priceCents: 10500, hardStopCents: 9800, acknowledgePriceStops: "yes" });
  ok(r.allowed === false, "acknowledgment must be the boolean true");
  r = V.canRelabelPod({ holding: valueHolding, toPod: "SWING", priceCents: 10500, hardStopCents: 9800, acknowledgePriceStops: true });
  ok(r.allowed === true && r.fromPod === "VALUE_CRISIS" && r.toPod === "SWING" && r.warnings.length === 0 && hasText(r.reasons, "6.5"), "value → swing allowed with acknowledgment");
  r = V.canRelabelPod({ holding: valueHolding, toPod: "SWING", priceCents: 9000, hardStopCents: 9800, acknowledgePriceStops: true });
  ok(r.allowed === true && r.stopTouched === true && hasText(r.warnings, "止损"), "value → swing below the stop is allowed but warns that the stop applies at once");
  r = V.canRelabelPod({ holding: valueHolding, toPod: "SWING", acknowledgePriceStops: true });
  ok(r.allowed === true && r.stopTouched === null && r.warnings.length > 0, "value → swing with unknown prices warns to check the stop line");
  eq(relabel(deepFreeze({ priceCents: 9351 })), relabel({ priceCents: 9351 }), "canRelabelPod is deterministic");

  // =====================================================================
  // 7. 异常暴跌四项阈值
  // =====================================================================
  eq(V.CRISIS_THRESHOLDS, { indexDropPct: 2.8, vixJumpPct: 25, limitDownCount: 120, watchStockDropPct: 7 }, "crisis thresholds from the spec");
  const calmInput = { indexRetPct: -0.5, vix: 18, vixChgPct: 2, limitDownCount: 10, breadthDownPct: 55, watchStocks: [{ code: "600001", name: "样本公司甲", retPct: -1.2 }] };
  const trigClear = V.detectCrisisTriggers(calmInput);
  ok(trigClear.triggered === false && trigClear.status === "CLEAR" && trigClear.firedIds.length === 0 && trigClear.unknown.length === 0, "all four checks ran and none fired → CLEAR");
  eq(trigClear.checks.map((c) => c.id), ["INDEX_DROP", "VIX_JUMP", "LIMIT_DOWN_COUNT", "WATCH_STOCK_DROP"], "four checks in fixed order");
  trigClear.checks.forEach((c) => ok(c.status === "CLEAR" && isChinese(c.text) && isChinese(c.label), "clear check " + c.id + " explains itself"));
  eq(trigClear.context, { indexRetPct: -0.5, vix: 18, vixChgPct: 2, limitDownCount: 10, breadthDownPct: 55 }, "context readings passed through");

  const withCalm = (patch) => V.detectCrisisTriggers(Object.assign({}, calmInput, patch));
  let t = withCalm({ indexRetPct: -2.8 });
  ok(t.triggered === true && t.status === "TRIGGERED" && t.marketWide === true, "index -2.8% fires");
  eq(t.firedIds, ["INDEX_DROP"], "only the index check fired");
  ok(checkById(t.checks, "INDEX_DROP").value === -2.8 && checkById(t.checks, "INDEX_DROP").threshold === 2.8 && checkById(t.checks, "INDEX_DROP").text.includes("2.80%"), "index check reports value and threshold");
  t = withCalm({ indexRetPct: -2.79 });
  ok(t.triggered === false && checkById(t.checks, "INDEX_DROP").status === "CLEAR", "index -2.79% does not fire");
  t = withCalm({ indexRetPct: -2.8000000000000003 });
  ok(t.triggered === true, "index just past -2.8% fires");
  t = withCalm({ indexRetPct: (97.2 - 100) / 100 * 100 });
  ok(t.triggered === true, "a computed -2.8% with float noise still fires");
  t = withCalm({ indexRetPct: 2.9 });
  ok(t.triggered === false, "a +2.9% day is not a drop");
  t = withCalm({ indexRetPct: "-3.1" });
  ok(t.triggered === true && checkById(t.checks, "INDEX_DROP").value === -3.1, "numeric strings are accepted");

  t = withCalm({ vixChgPct: 25 });
  ok(t.triggered === true && t.marketWide === true, "VIX +25% fires");
  eq(t.firedIds, ["VIX_JUMP"], "only the VIX check fired");
  t = withCalm({ vixChgPct: 24.99 });
  ok(t.triggered === false, "VIX +24.99% does not fire");
  t = withCalm({ vixChgPct: -30 });
  ok(t.triggered === false, "a VIX collapse is not a jump");

  t = withCalm({ limitDownCount: 120 });
  ok(t.triggered === false, "exactly 120 limit-down stocks does not fire (must exceed 120)");
  t = withCalm({ limitDownCount: 121 });
  ok(t.triggered === true && t.marketWide === true, "121 limit-down stocks fires");
  eq(t.firedIds, ["LIMIT_DOWN_COUNT"], "only the limit-down check fired");
  ok(checkById(t.checks, "LIMIT_DOWN_COUNT").text.includes("121"), "limit-down text carries the count");

  t = withCalm({ watchStocks: [{ code: "600001", name: "样本公司甲", retPct: -7 }] });
  ok(t.triggered === true && t.marketWide === false, "watched stock -7% fires, not market-wide");
  eq(t.firedIds, ["WATCH_STOCK_DROP"], "only the watch-stock check fired");
  eq(t.watchHits, [{ code: "600001", name: "样本公司甲", retPct: -7 }], "watch hit listed");
  t = withCalm({ watchStocks: [{ code: "600001", name: "样本公司甲", retPct: -6.99 }] });
  ok(t.triggered === false && t.watchHits.length === 0, "watched stock -6.99% does not fire");
  t = withCalm({ watchStocks: [{ code: "600001", name: "样本公司甲", retPct: -1 }, { code: "600002", name: "样本公司丙", retPct: -9.5 }, { code: "688001", name: "样本科创甲", retPct: -12 }] });
  eq(t.watchHits.map((h) => h.code), ["600002", "688001"], "multiple watch hits listed in input order");
  ok(checkById(t.checks, "WATCH_STOCK_DROP").text.includes("600002") && checkById(t.checks, "WATCH_STOCK_DROP").text.includes("688001"), "watch text names each stock");
  t = withCalm({ watchStocks: [] });
  ok(t.triggered === false && checkById(t.checks, "WATCH_STOCK_DROP").status === "CLEAR", "empty watch list: the check ran over zero stocks");
  t = withCalm({ watchStocks: [{ code: "600001", name: "样本公司甲" }] });
  ok(t.triggered === null && t.status === "INCOMPLETE" && checkById(t.checks, "WATCH_STOCK_DROP").status === "UNKNOWN", "watched stock without a return is unknown, not clear");
  eq(t.watchUnknown, ["600001"], "unknown watch stock listed");
  t = withCalm({ watchStocks: [{ code: "600001", name: "样本公司甲" }, { code: "600002", name: "样本公司丙", retPct: -8 }] });
  ok(t.triggered === true && checkById(t.checks, "WATCH_STOCK_DROP").status === "FIRED", "one known hit fires even if another stock is unknown");
  eq(t.watchUnknown, ["600001"], "still reports the stock that could not be checked");

  // 缺数据是“未知”，不是“未触发”
  t = V.detectCrisisTriggers({});
  ok(t.triggered === null && t.status === "UNKNOWN" && t.firedIds.length === 0, "no inputs → unknown, not clear");
  eq(t.unknown, ["INDEX_DROP", "VIX_JUMP", "LIMIT_DOWN_COUNT", "WATCH_STOCK_DROP"], "all four checks reported as not run");
  t.checks.forEach((c) => ok(c.status === "UNKNOWN" && c.value === null && isChinese(c.text), "unknown check " + c.id + " says what is missing"));
  ok(V.detectCrisisTriggers().status === "UNKNOWN" && V.detectCrisisTriggers(null).status === "UNKNOWN", "missing input object → unknown");
  t = V.detectCrisisTriggers({ indexRetPct: -1, limitDownCount: 5 });
  ok(t.triggered === null && t.status === "INCOMPLETE", "partial inputs, none fired → incomplete (cannot claim clear)");
  eq(t.unknown, ["VIX_JUMP", "WATCH_STOCK_DROP"], "lists exactly the checks that could not run");
  t = V.detectCrisisTriggers({ indexRetPct: -4 });
  ok(t.triggered === true && t.status === "TRIGGERED" && t.unknown.length === 3, "a fired check wins, unknown checks still reported");
  ["", null, undefined, NaN, Infinity, "abc", true, "--"].forEach((junk, i) => {
    const tj = withCalm({ indexRetPct: junk });
    ok(checkById(tj.checks, "INDEX_DROP").status === "UNKNOWN" && tj.triggered === null, "junk index value #" + i + " is unknown");
  });
  t = withCalm({ limitDownCount: -3 });
  ok(checkById(t.checks, "LIMIT_DOWN_COUNT").status === "UNKNOWN", "negative limit-down count is unknown");
  t = withCalm({ indexRetPct: -3, vixChgPct: 40, limitDownCount: 500, watchStocks: [{ code: "600001", name: "样本公司甲", retPct: -10 }] });
  eq(t.firedIds, ["INDEX_DROP", "VIX_JUMP", "LIMIT_DOWN_COUNT", "WATCH_STOCK_DROP"], "all four can fire together");
  ok(t.fired.length === 4 && allChinese(t.fired.map((f) => f.text)), "fired list carries Chinese texts");
  eq(V.detectCrisisTriggers(deepFreeze(JSON.parse(JSON.stringify(calmInput)))), trigClear, "detectCrisisTriggers is deterministic and does not mutate input");

  // =====================================================================
  // 8. 五问压力测试
  // =====================================================================
  ok(V.FIVE_QUESTIONS.length === 5, "five questions");
  eq(V.FIVE_QUESTIONS.map((q) => q.id), ["Q1", "Q2", "Q3", "Q4", "Q5"], "question ids");
  V.FIVE_QUESTIONS.forEach((q) => ok(isChinese(q.text) && isChinese(q.passMeans), q.id + " has question text and pass meaning"));
  ok(V.FIVE_QUESTIONS[3].kind === "NUMERIC" && V.FIVE_QUESTIONS.filter((q) => q.kind === "JUDGMENT").length === 4, "question 4 is numeric, the rest are judgments");
  ok(V.FIVE_QUESTIONS[2].text.includes("24") && V.FIVE_QUESTIONS[3].text.includes("25%") && V.FIVE_QUESTIONS[3].text.includes("2.5"), "questions carry the spec numbers");
  eq(V.FIVE_QUESTION_RULES, { passThreshold: 4, total: 5, profitCutPct: 25, peCeilingMin: 12, peCeilingMax: 15, defaultPeCeiling: 12, dividendBondMultiple: 2.5, runwayMonths: 24, horizonYears: "3~5" }, "five-question rule numbers");

  const q4Good = { pe: 8, dividendYieldPct: 6, bond10yPct: 1.5 };
  const allPass = { Q1: true, Q2: true, Q3: true, Q4: q4Good, Q5: true };
  let s = V.scoreFiveQuestions(allPass);
  ok(s.passed === 5 && s.failed === 0 && s.unknown === 0 && s.verdict === "PASS" && s.leftHeavyAllowed === true, "5/5 passes");
  ok(s.q4.status === "PASS" && s.q4.stressedPe === 10.67 && s.q4.stressedDividendYieldPct === 4.5 && s.q4.requiredDividendYieldPct === 3.75, "question 4 arithmetic: PE 8 → 10.67, yield 6% → 4.5% vs 3.75% needed");
  ok(s.items.length === 5 && s.items.every((it) => it.status === "PASS") && isChinese(s.text) && s.text.includes("5/5"), "score items and summary");
  s = V.scoreFiveQuestions(Object.assign({}, allPass, { Q5: false }));
  ok(s.passed === 4 && s.failed === 1 && s.verdict === "PASS" && s.leftHeavyAllowed === true, "4/5 passes the bar");
  s = V.scoreFiveQuestions(Object.assign({}, allPass, { Q5: false, Q1: false }));
  ok(s.passed === 3 && s.failed === 2 && s.verdict === "FAIL" && s.leftHeavyAllowed === false && s.text.includes("3/5"), "3/5 fails: left-side heavy position forbidden");
  s = V.scoreFiveQuestions({ Q1: true, Q2: true, Q3: true });
  ok(s.passed === 3 && s.unknown === 2 && s.failed === 0 && s.verdict === "INCOMPLETE" && s.leftHeavyAllowed === false, "3 passed + 2 unknown: unknown is not a pass");
  s = V.scoreFiveQuestions({ Q1: true, Q2: true, Q3: true, Q5: true });
  ok(s.passed === 4 && s.unknown === 1 && s.verdict === "PASS" && s.leftHeavyAllowed === true, "4 passed + 1 unknown already clears the bar");
  s = V.scoreFiveQuestions({ Q1: false, Q2: false });
  ok(s.failed === 2 && s.unknown === 3 && s.verdict === "FAIL" && s.leftHeavyAllowed === false, "2 failed can no longer reach 4 → FAIL");
  s = V.scoreFiveQuestions({ Q1: false });
  ok(s.failed === 1 && s.unknown === 4 && s.verdict === "INCOMPLETE" && s.leftHeavyAllowed === false, "1 failed + 4 unknown is incomplete");
  s = V.scoreFiveQuestions();
  ok(s.passed === 0 && s.unknown === 5 && s.verdict === "INCOMPLETE" && s.leftHeavyAllowed === false && s.q4.status === "UNKNOWN", "no answers → all unknown");
  s = V.scoreFiveQuestions({ Q1: "yes", Q2: 1, Q3: "true", Q5: null });
  ok(s.passed === 0 && s.unknown === 5, "only boolean true/false count as answers");

  const q4 = (patch, opts) => V.scoreFiveQuestions({ Q4: Object.assign({}, q4Good, patch) }, opts).q4;
  ok(q4({ pe: 8.99 }).status === "PASS" && q4({ pe: 8.99 }).stressedPe === 11.99 && q4({ pe: 8.99 }).peBand === "BELOW_12", "PE 8.99 → 11.99 after the 25% cut passes under 12");
  ok(q4({ pe: 9 }).status === "FAIL" && q4({ pe: 9 }).stressedPe === 12 && q4({ pe: 9 }).peBand === "GREY_12_15", "PE 9 → exactly 12 is not below 12");
  ok(q4({ pe: 9 }, { peCeiling: 15 }).status === "PASS", "PE 9 passes when the caller sets the ceiling to 15");
  ok(q4({ pe: 11.24 }, { peCeiling: 15 }).status === "PASS" && q4({ pe: 11.25 }, { peCeiling: 15 }).status === "FAIL", "ceiling 15 boundary: 11.24 passes, 11.25 → 15.00 fails");
  ok(q4({ pe: 11.25 }).peBand === "AT_OR_ABOVE_15" && q4({ pe: 30 }).status === "FAIL", "PE band labels");
  ok(q4({ pe: 9 }, { peCeiling: 40 }).peCeiling === 15 && q4({ pe: 9 }, { peCeiling: 3 }).peCeiling === 12, "ceiling is clamped into the 12~15 band");
  ok(q4({ pe: -5 }).status === "FAIL" && q4({ pe: 0 }).status === "FAIL", "non-positive PE (loss-making) fails");
  ok(q4({ dividendYieldPct: 4, bond10yPct: 1.2 }).status === "FAIL", "stressed yield exactly 2.5× the bond yield is not above it");
  ok(q4({ dividendYieldPct: 4.01, bond10yPct: 1.2 }).status === "PASS", "stressed yield just above 2.5× passes");
  ok(q4({ dividendYieldPct: 0 }).status === "FAIL", "zero dividend fails");
  let q = q4({ pe: undefined });
  ok(q.status === "UNKNOWN" && q.stressedPe === null && q.missing.includes("pe"), "missing PE → unknown");
  q = q4({ bond10yPct: undefined });
  ok(q.status === "UNKNOWN" && q.requiredDividendYieldPct === null && q.missing.includes("bond10yPct"), "missing bond yield → unknown");
  q = q4({ dividendYieldPct: undefined });
  ok(q.status === "UNKNOWN" && q.missing.includes("dividendYieldPct"), "missing dividend yield → unknown");
  q = q4({ pe: 20, dividendYieldPct: undefined });
  ok(q.status === "FAIL", "a known failing PE decides the question even if the dividend is unknown");
  q = q4({ bond10yPct: 0 });
  ok(q.status === "UNKNOWN", "non-positive bond yield cannot be used");
  ok(V.scoreFiveQuestions({ Q4: true }).q4.status === "UNKNOWN", "question 4 cannot be answered by hand, only by numbers");
  s = V.scoreFiveQuestions({ Q1: true, Q2: true, Q3: true, Q5: true, pe: 8, dividendYieldPct: 6, bond10yPct: 1.5 });
  ok(s.passed === 5 && s.q4.status === "PASS", "question 4 inputs may sit at the top level");
  eq(V.scoreFiveQuestions(deepFreeze(JSON.parse(JSON.stringify(allPass)))), V.scoreFiveQuestions(allPass), "scoreFiveQuestions is deterministic");

  // =====================================================================
  // 9. 三级定性分流
  // =====================================================================
  eq(V.TYPE_A_THRESHOLDS, { indexDropPct: 2.8, maxWindowDays: 5, breadthDownPct: 80, vix: 32 }, "Type A thresholds");
  eq(V.TYPE_C_FLAGS.map((f) => f.id), ["csrcInvestigation", "nonStandardAudit", "highCashHighDebt", "pledgeLiquidation", "fundMisappropriation"], "five Type C flags");
  V.TYPE_C_FLAGS.forEach((f) => ok(isChinese(f.label), "Type C flag label: " + f.id));
  ok(V.TYPE_C_WARNING === "基本面腐烂引发的暴跌不是黑天鹅黄金坑，而是归零无底洞。", "Type C warning is the spec sentence");
  ok(V.TYPE_B_SCENARIOS.length >= 4 && V.TYPE_B_SCENARIOS.every((x) => typeof x.id === "string" && isChinese(x.label)), "Type B scenarios listed");

  const trigA = V.detectCrisisTriggers({ indexRetPct: -3.2, vix: 35, vixChgPct: 30, limitDownCount: 300, breadthDownPct: 88, watchStocks: [] });
  const factsA = { forcedLiquidation: true, whitelistPermanentlyImpaired: false };
  let tri = V.triageCrisis({ triggers: trigA, facts: factsA });
  ok(tri.type === "A" && tri.typeA.verdict === "PASS" && tri.pending === null, "all five Type A features → Type A");
  eq(tri.typeA.checks.map((c) => c.id), ["A_INDEX_DROP", "A_BREADTH", "A_FEAR_GAUGE", "A_FORCED_LIQUIDATION", "A_WHITELIST_INTACT"], "five explicit Type A checks");
  ok(tri.typeA.checks.every((c) => c.status === "PASS" && isChinese(c.text)), "each Type A check passes with a Chinese explanation");
  eq(tri.flags, { freezeSwingNewEntries: true, showPyramidPanel: true, requireFiveQuestions: false, forbidLeftHeavy: false, vetoAllPods: false, permanentVeto: false }, "Type A actions: freeze swing chase entries, light the pyramid panel");
  ok(allChinese(tri.actions) && hasText(tri.actions, "冻结") && hasText(tri.actions, "金字塔") && isChinese(tri.headline) && isChinese(tri.title), "Type A action texts");
  ok(tri.triggerState === "TRIGGERED" && tri.vetoCodes.length === 0, "Type A meta");

  const triA = (factPatch, trig) => V.triageCrisis({ triggers: trig || trigA, facts: Object.assign({}, factsA, factPatch) });
  tri = triA({ breadthDownPct: 80 });
  ok(tri.type !== "A" && tri.typeA.verdict === "FAIL" && tri.typeA.failed.includes("A_BREADTH"), "exactly 80% of stocks down is not 'more than 80%'");
  ok(tri.type === "NONE" && tri.flags.showPyramidPanel === false && tri.flags.freezeSwingNewEntries === false, "trigger fired + Type A ruled out + no sector info → NONE, no panel");
  tri = triA({ breadthDownPct: 80.01 });
  ok(tri.type === "A", "80.01% down passes the breadth check");
  tri = triA({ vix: 32 });
  ok(tri.type !== "A" && tri.typeA.failed.includes("A_FEAR_GAUGE"), "VIX exactly 32 is not above 32");
  tri = triA({ vix: 32.01 });
  ok(tri.type === "A", "VIX 32.01 passes");
  tri = triA({ vix: 20, starIvSpike: true });
  ok(tri.type === "A" && checkById(tri.typeA.checks, "A_FEAR_GAUGE").status === "PASS", "STAR option IV spike can stand in for VIX > 32");
  tri = triA({ vix: 20, starIvSpike: false });
  ok(tri.type !== "A" && tri.typeA.failed.includes("A_FEAR_GAUGE"), "low VIX without an IV spike fails");
  tri = triA({ forcedLiquidation: false });
  ok(tri.type !== "A" && tri.typeA.failed.includes("A_FORCED_LIQUIDATION"), "no forced-liquidation evidence fails Type A");
  tri = triA({ whitelistPermanentlyImpaired: true });
  ok(tri.type !== "A" && tri.typeA.failed.includes("A_WHITELIST_INTACT"), "permanently impaired whitelist business fails Type A");

  // Type A 证据不全：不点亮面板，但预防性冻结波段追涨
  tri = V.triageCrisis({ triggers: trigA, facts: {} });
  ok(tri.type === "NONE" && tri.typeA.verdict === "UNKNOWN" && tri.pending && tri.pending.candidate === "A", "missing manual judgments → pending Type A, not Type A");
  eq(tri.pending.missing, ["A_FORCED_LIQUIDATION", "A_WHITELIST_INTACT"], "pending lists exactly the missing checks");
  ok(tri.flags.showPyramidPanel === false && tri.flags.freezeSwingNewEntries === true, "pending Type A: panel stays dark, swing chase entries frozen as a precaution");
  ok(allChinese(tri.actions) && isChinese(tri.headline), "pending Type A explains itself");
  tri = V.triageCrisis({ triggers: V.detectCrisisTriggers({ indexRetPct: -3.2 }), facts: factsA });
  ok(tri.type === "NONE" && tri.pending.candidate === "A" && tri.pending.missing.includes("A_BREADTH") && tri.pending.missing.includes("A_FEAR_GAUGE"), "missing breadth and VIX → pending");
  tri = V.triageCrisis({ triggers: trigA });
  ok(tri.type === "NONE" && tri.pending.candidate === "A", "missing facts object handled");

  // 1~5 日窗口
  const trigVixOnly = V.detectCrisisTriggers({ indexRetPct: -1, vix: 34, vixChgPct: 30, limitDownCount: 80, breadthDownPct: 85, watchStocks: [] });
  tri = triA({}, trigVixOnly);
  ok(tri.type !== "A" && tri.typeA.failed.includes("A_INDEX_DROP"), "a -1% day alone does not satisfy the index-drop feature");
  tri = triA({ indexWindowRetPct: -6, indexWindowDays: 3 }, trigVixOnly);
  ok(tri.type === "A", "a 3-day cumulative drop satisfies the 1~5 day feature");
  tri = triA({ indexWindowRetPct: -6, indexWindowDays: 5 }, trigVixOnly);
  ok(tri.type === "A", "a 5-day window is still inside 1~5 days");
  tri = triA({ indexWindowRetPct: -6, indexWindowDays: 6 }, trigVixOnly);
  ok(tri.type !== "A" && tri.typeA.failed.includes("A_INDEX_DROP"), "a 6-day window is outside 1~5 days");
  tri = triA({ indexWindowRetPct: -2.79, indexWindowDays: 3 }, trigVixOnly);
  ok(tri.type !== "A", "a 3-day drop of 2.79% is below the 2.8% floor");

  // 未触发阈值
  tri = V.triageCrisis({ triggers: trigClear, facts: Object.assign({ breadthDownPct: 90, vix: 40, indexWindowRetPct: -6, indexWindowDays: 3 }, factsA) });
  ok(tri.type === "NONE" && tri.triggerState === "CLEAR" && tri.pending === null, "no threshold fired → triage desk stays closed");
  eq(tri.flags, { freezeSwingNewEntries: false, showPyramidPanel: false, requireFiveQuestions: false, forbidLeftHeavy: false, vetoAllPods: false, permanentVeto: false }, "NONE has no actions");
  tri = V.triageCrisis();
  ok(tri.type === "NONE" && tri.triggerState === "UNKNOWN" && isChinese(tri.headline), "no input at all → NONE, trigger state unknown");
  tri = V.triageCrisis({ facts: Object.assign({ indexRetPct: -3.5, breadthDownPct: 90, vix: 40 }, factsA) });
  ok(tri.type === "A" && tri.triggerState === "UNKNOWN", "without a trigger report the facts alone can still establish Type A");
  tri = V.triageCrisis({ triggers: { indexRetPct: -3.2, vix: 35, vixChgPct: 30, limitDownCount: 300, breadthDownPct: 88, watchStocks: [] }, facts: factsA });
  ok(tri.type === "A", "raw trigger inputs are accepted in place of a trigger report");

  // Type C 一票否决，压过一切
  const cleanC = { csrcInvestigation: false, nonStandardAudit: false, highCashHighDebt: false, pledgeLiquidation: false, fundMisappropriation: false };
  V.TYPE_C_FLAGS.forEach((f) => {
    const typeC = Object.assign({}, cleanC);
    typeC[f.id] = true;
    const facts = Object.assign({}, factsA, { code: "600001", name: "样本公司甲", typeC: typeC, fiveAnswers: allPass, eventScope: "SECTOR" });
    const tc = V.triageCrisis({ triggers: trigA, facts: facts });
    ok(tc.type === "C", f.id + " → Type C even though Type A features and five questions all pass");
    ok(tc.typeA.verdict === "PASS", f.id + ": Type A would have passed, Type C still dominates");
    ok(tc.flags.vetoAllPods === true && tc.flags.permanentVeto === true && tc.flags.showPyramidPanel === false && tc.flags.forbidLeftHeavy === true, f.id + ": permanent veto for all pods");
    eq(tc.vetoCodes, ["600001"], f.id + ": vetoed code reported");
    eq(tc.typeC.flagged, [{ id: f.id, label: f.label }], f.id + ": flagged item listed");
    ok(tc.warnings.includes(V.TYPE_C_WARNING) && hasText(tc.actions, "永久"), f.id + ": explicit warning shown");
    ok(tc.headline.includes(f.label), f.id + ": headline names the flag");
    const tcClear = V.triageCrisis({ triggers: trigClear, facts: { typeC: typeC } });
    ok(tcClear.type === "C" && tcClear.flags.vetoAllPods === true, f.id + " → Type C even when no market threshold fired");
    const flat = {};
    flat[f.id] = true;
    ok(V.triageCrisis({ facts: flat }).type === "C", f.id + " → Type C from a flat fact key with no triggers at all");
    const only = {};
    only[f.id] = true;
    const tcPartial = V.triageCrisis({ triggers: trigA, facts: { typeC: only } });
    ok(tcPartial.type === "C" && tcPartial.typeC.unknown.length === 4, f.id + " → Type C even when the other four flags are unknown");
    ok(V.canBuyValuePod({ code: "600001", contract: locked, whitelist: WL, vetoCodes: tc.vetoCodes }).allowed === false, f.id + ": triage veto list blocks the value-pod buy");
    ok(relabel({ vetoCodes: tc.vetoCodes }).allowed === false, f.id + ": triage veto list blocks relabelling");
  });
  tri = V.triageCrisis({ triggers: trigA, facts: Object.assign({}, factsA, { typeC: { csrcInvestigation: true, nonStandardAudit: true } }) });
  ok(tri.type === "C" && tri.typeC.flagged.length === 2 && tri.vetoCodes.length === 0, "several Type C flags listed together; no code given → empty veto list");
  tri = V.triageCrisis({ triggers: trigA, facts: Object.assign({}, factsA, { typeC: { csrcInvestigation: "true" } }) });
  ok(tri.type === "A" && tri.typeC.unknown.includes("csrcInvestigation"), "a non-boolean flag is unknown, not a hit");
  tri = V.triageCrisis({ triggers: trigA, facts: Object.assign({}, factsA, { code: "600001", typeC: { csrcInvestigation: false } }) });
  ok(tri.type === "A" && tri.typeC.complete === false && hasText(tri.warnings, "未核查"), "Type A with unchecked credit items for the stock in view warns");
  tri = V.triageCrisis({ triggers: trigA, facts: Object.assign({}, factsA, { code: "600001", typeC: cleanC }) });
  ok(tri.type === "A" && tri.typeC.complete === true && tri.typeC.hit === false && tri.warnings.length === 0, "Type A with all five credit items cleared has no warning");

  // Type B：行业 / 单一事件 → 五问
  const trigStock = V.detectCrisisTriggers({ indexRetPct: -0.4, vix: 17, vixChgPct: 3, limitDownCount: 12, breadthDownPct: 52, watchStocks: [{ code: "600001", name: "样本公司甲", retPct: -8.1 }] });
  tri = V.triageCrisis({ triggers: trigStock, facts: {} });
  ok(tri.type === "B" && tri.typeB.applicable === true, "a single watched stock plunging in a calm market → Type B");
  eq(tri.flags, { freezeSwingNewEntries: false, showPyramidPanel: false, requireFiveQuestions: true, forbidLeftHeavy: true, vetoAllPods: false, permanentVeto: false }, "Type B without answers: five questions required, left-side heavy forbidden");
  eq(tri.subject, { code: "600001", name: "样本公司甲" }, "Type B subject taken from the watch hit");
  ok(tri.typeB.fiveQuestion.passed === 0 && tri.typeB.fiveQuestion.unknown === 5 && hasText(tri.actions, "五问"), "Type B embeds the five-question score");
  tri = V.triageCrisis({ triggers: trigStock, facts: { fiveAnswers: allPass, typeC: cleanC } });
  ok(tri.type === "B" && tri.flags.forbidLeftHeavy === false && tri.flags.showPyramidPanel === true && tri.typeB.fiveQuestion.passed === 5, "Type B with 5/5 and clean credit items lifts the ban");
  tri = V.triageCrisis({ triggers: trigStock, facts: { fiveAnswers: Object.assign({}, allPass, { Q5: false }), typeC: cleanC } });
  ok(tri.flags.forbidLeftHeavy === false, "Type B with 4/5 lifts the ban");
  tri = V.triageCrisis({ triggers: trigStock, facts: { fiveAnswers: Object.assign({}, allPass, { Q5: false, Q2: false }), typeC: cleanC } });
  ok(tri.type === "B" && tri.flags.forbidLeftHeavy === true && tri.flags.showPyramidPanel === false, "Type B with 3/5 keeps the ban");
  tri = V.triageCrisis({ triggers: trigStock, facts: { fiveAnswers: allPass } });
  ok(tri.type === "B" && tri.flags.forbidLeftHeavy === true && hasText(tri.warnings, "未核查"), "Type B with 5/5 but unchecked credit items keeps the ban");
  tri = V.triageCrisis({ triggers: trigStock, facts: { fiveAnswers: allPass, typeC: Object.assign({}, cleanC, { pledgeLiquidation: true }) } });
  ok(tri.type === "C" && tri.vetoCodes.length === 1 && tri.vetoCodes[0] === "600001", "Type B candidate with a credit flag becomes Type C; subject from the watch hit is vetoed");
  tri = triA({ breadthDownPct: 60, eventScope: "SECTOR", code: "600002", name: "样本公司丙" });
  ok(tri.type === "B" && tri.subject.code === "600002" && tri.typeB.scope === "SECTOR", "market trigger + Type A ruled out + sector scope → Type B");
  tri = triA({ breadthDownPct: 60, eventKind: "TARIFF" });
  ok(tri.type === "B" && tri.typeB.scenario.id === "TARIFF", "event kind marks a Type B scenario");
  tri = triA({ eventScope: "SECTOR" });
  ok(tri.type === "A", "when all Type A features pass, Type A outranks a sector label");
  tri = V.triageCrisis({ triggers: trigStock, facts: { fiveAnswers: { Q1: true, Q2: true, Q3: true, Q5: true, Q4: { pe: 9, dividendYieldPct: 6, bond10yPct: 1.5 } }, fiveOptions: { peCeiling: 15 }, typeC: cleanC } });
  ok(tri.typeB.fiveQuestion.passed === 5, "five-question options are forwarded");
  eq(V.triageCrisis({ triggers: trigA, facts: deepFreeze(Object.assign({}, factsA)) }), V.triageCrisis({ triggers: trigA, facts: factsA }), "triageCrisis is deterministic and does not mutate input");

  // =====================================================================
  // 10. 价值舱退出：只认基本面证伪和估值泡沫
  // =====================================================================
  eq(V.VALUE_EXIT_RULES, { marketShareLossPct: 5, bubblePePercentile: 90 }, "value exit rule numbers");
  const healthy = {
    falsifiers: locked.falsifiers.map((f) => ({ id: f.id, label: f.label, triggered: false })),
    fcfTrend: "STABLE",
    marketShareLossPct: 1,
    dividendPolicyBroken: false,
    valuation: { pe: 11, pePercentile: 35 }
  };
  let ex = V.evaluateValueExit(healthy);
  ok(ex.exit === false && ex.action === "HOLD" && ex.exitKind === null && ex.triggers.length === 0 && ex.unknown.length === 0 && ex.reviewNeeded === false, "healthy fundamentals → hold");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { priceDropPct: 22 }));
  ok(ex.exit === false && ex.action === "HOLD", "a 22% price drop alone is not an exit");
  ok(ex.priceDrop.isExitReason === false && ex.priceDrop.mapsTo === "NEXT_PYRAMID_TIER" && ex.priceDrop.pct === 22 && isChinese(ex.priceDrop.text) && ex.priceDrop.text.includes("加仓"), "price drop maps to the next pyramid tier");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { priceDropPct: 60 }));
  ok(ex.exit === false, "even a 60% price drop is not an exit without fundamental falsification");
  ex = V.evaluateValueExit(healthy);
  ok(ex.priceDrop.isExitReason === false && ex.priceDrop.pct === null, "price-drop rule is stated even when no drop is given");

  const fals2 = healthy.falsifiers.map((f, i) => Object.assign({}, f, { triggered: i === 1 }));
  ex = V.evaluateValueExit(Object.assign({}, healthy, { falsifiers: fals2 }));
  ok(ex.exit === true && ex.action === "EXIT_FALSIFIED" && ex.exitKind === "FUNDAMENTAL", "a triggered contract falsifier → exit");
  ok(ex.triggers.length === 1 && ex.triggers[0].id === "CONTRACT_FALSIFIER:F2" && ex.triggers[0].text.includes(locked.falsifiers[1].label), "exit names the falsifier");
  ok(hasText(ex.reasons, "不论盈亏"), "exit applies regardless of P&L");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { fcfTrend: "DETERIORATING" }));
  ok(ex.exit === true && ex.triggers[0].id === "FCF_DETERIORATION", "FCF deterioration → exit");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { fcfTrend: "IMPROVING" }));
  ok(ex.exit === false, "improving FCF holds");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { marketShareLossPct: 5 }));
  ok(ex.exit === false, "share loss of exactly 5% does not exceed 5%");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { marketShareLossPct: 5.01 }));
  ok(ex.exit === true && ex.triggers[0].id === "MARKET_SHARE_LOSS" && ex.triggers[0].text.includes("5.01"), "share loss of 5.01% → exit");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { dividendPolicyBroken: true }));
  ok(ex.exit === true && ex.triggers[0].id === "DIVIDEND_POLICY_BROKEN", "broken dividend promise → exit");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { valuation: { pe: 40, pePercentile: 90 } }));
  ok(ex.exit === true && ex.action === "TAKE_PROFIT_BUBBLE" && ex.exitKind === "VALUATION" && ex.triggers[0].id === "VALUATION_BUBBLE", "PE percentile 90 → bubble take-profit");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { valuation: { pe: 40, pePercentile: 89.99 } }));
  ok(ex.exit === false && ex.action === "HOLD", "PE percentile 89.99 holds");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { valuation: { pe: 40, pePercentile: 80 } }), { bubblePePercentile: 75 });
  ok(ex.action === "TAKE_PROFIT_BUBBLE", "bubble percentile is configurable");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { fcfTrend: "DETERIORATING", valuation: { pe: 40, pePercentile: 95 } }));
  ok(ex.action === "EXIT_FALSIFIED" && ex.exitKind === "FUNDAMENTAL" && ex.triggers.length === 2, "fundamental falsification outranks bubble take-profit");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { fcfTrend: "DETERIORATING", marketShareLossPct: 9, dividendPolicyBroken: true, falsifiers: fals2 }));
  eq(ex.triggers.map((x) => x.id), ["CONTRACT_FALSIFIER:F2", "FCF_DETERIORATION", "MARKET_SHARE_LOSS", "DIVIDEND_POLICY_BROKEN"], "all fundamental triggers listed in fixed order");

  ex = V.evaluateValueExit({});
  ok(ex.exit === false && ex.action === "HOLD" && ex.reviewNeeded === true, "no data → no exit signal, but review needed");
  eq(ex.unknown, ["CONTRACT_FALSIFIERS", "FCF_TREND", "MARKET_SHARE_LOSS", "DIVIDEND_POLICY", "VALUATION"], "all unknown items listed");
  ok(V.evaluateValueExit().reviewNeeded === true && V.evaluateValueExit(null).exit === false, "missing input object handled");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { falsifiers: healthy.falsifiers.map((f, i) => (i === 0 ? { id: f.id, label: f.label } : f)) }));
  ok(ex.exit === false && ex.reviewNeeded === true && ex.unknown.includes("CONTRACT_FALSIFIER:F1"), "an unreviewed falsifier is unknown, not clear");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { fcfTrend: "sideways-ish" }));
  ok(ex.unknown.includes("FCF_TREND") && ex.exit === false, "unrecognised FCF trend is unknown");
  ex = V.evaluateValueExit(Object.assign({}, healthy, { fcfTrend: undefined, marketShareLossPct: 9 }));
  ok(ex.exit === true && ex.unknown.includes("FCF_TREND"), "a known falsification exits even with other items unknown");
  eq(V.evaluateValueExit(deepFreeze(JSON.parse(JSON.stringify(healthy)))), V.evaluateValueExit(healthy), "evaluateValueExit is deterministic");

  // =====================================================================
  // 11. 极端行情指标熔断降级 + 流动性恢复监测仪
  // =====================================================================
  eq(V.BREAKER_THRESHOLDS, { indexGapOrDropPct: 3.5, limitDownCount: 1000, limitLockedRatio: 0.2 }, "breaker thresholds");
  ok(V.SHORT_CYCLE_OSCILLATORS.some((o) => o.id === "RSI") && V.SHORT_CYCLE_OSCILLATORS.some((o) => o.id === "KDJ") && V.SHORT_CYCLE_OSCILLATORS.every((o) => isChinese(o.label)), "oscillator list includes RSI and KDJ");
  const calmBreaker = { indexGapPct: -0.3, indexRetPct: -0.8, limitDownCount: 20, limitLockedRatio: 0.01 };
  let br = V.indicatorCircuitBreaker(calmBreaker);
  ok(br.suspended === false && br.status === "NORMAL" && br.view === "NORMAL_INDICATORS" && br.suspendedIndicators.length === 0 && br.fired.length === 0, "calm market keeps the normal indicators");
  eq(br.checks.map((c) => c.id), ["INDEX_GAP_OR_DROP", "THOUSAND_LIMIT_DOWN", "LIMIT_LOCKED"], "three breaker checks");
  const brk = (patch) => V.indicatorCircuitBreaker(Object.assign({}, calmBreaker, patch));
  br = brk({ indexGapPct: -3.5 });
  ok(br.suspended === false, "a gap of exactly -3.5% does not trip (must exceed 3.5%)");
  br = brk({ indexGapPct: -3.51 });
  ok(br.suspended === true && br.status === "SUSPENDED" && br.view === "LIQUIDITY_RECOVERY_MONITOR", "a gap of -3.51% trips the breaker");
  eq(br.suspendedIndicators.map((o) => o.id), V.SHORT_CYCLE_OSCILLATORS.map((o) => o.id), "all short-cycle oscillators suspended");
  ok(br.fired.length === 1 && br.fired[0].id === "INDEX_GAP_OR_DROP" && isChinese(br.fired[0].text) && isChinese(br.reason), "breaker says why");
  br = brk({ indexRetPct: -3.5 });
  ok(br.suspended === false, "a drop of exactly -3.5% does not trip");
  br = brk({ indexRetPct: -3.6 });
  ok(br.suspended === true, "a drop of -3.6% trips");
  br = brk({ indexGapPct: 4.2, indexRetPct: 5 });
  ok(br.suspended === false, "an upside gap is not a crash");
  br = brk({ limitDownCount: 999 });
  ok(br.suspended === false, "999 limit-down stocks does not trip");
  br = brk({ limitDownCount: 1000 });
  ok(br.suspended === true && br.fired[0].id === "THOUSAND_LIMIT_DOWN", "1000 limit-down stocks trips");
  br = brk({ limitLockedRatio: 0.199 });
  ok(br.suspended === false, "19.9% locked at limit does not trip");
  br = brk({ limitLockedRatio: 0.2 });
  ok(br.suspended === true && br.fired[0].id === "LIMIT_LOCKED", "20% locked at limit trips");
  br = brk({ stockLimitLocked: true });
  ok(br.suspended === true && br.fired[0].id === "STOCK_LIMIT_LOCKED" && br.scope === "STOCK", "a stock locked at its own limit suspends its oscillators");
  br = brk({ stockLimitLocked: false });
  ok(br.suspended === false && br.scope === null, "stock not locked: nothing suspended");
  br = brk({ indexGapPct: -4, limitDownCount: 1500, stockLimitLocked: true });
  ok(br.suspended === true && br.scope === "MARKET" && br.fired.length === 3, "market-wide scope wins when both fire");

  br = V.indicatorCircuitBreaker({});
  ok(br.suspended === null && br.status === "UNKNOWN" && br.view === "NORMAL_INDICATORS", "no inputs → unknown, not 'normal'");
  eq(br.unknown, ["INDEX_GAP_OR_DROP", "THOUSAND_LIMIT_DOWN", "LIMIT_LOCKED"], "all breaker checks reported as not run");
  ok(V.indicatorCircuitBreaker().status === "UNKNOWN" && V.indicatorCircuitBreaker(null).suspended === null, "missing input object handled");
  br = V.indicatorCircuitBreaker({ indexRetPct: -1 });
  ok(br.suspended === null && br.status !== "CLEAR" && br.status !== "NORMAL" && br.unknown.includes("INDEX_GAP_OR_DROP"), "index return without the gap cannot clear the index check");
  br = V.indicatorCircuitBreaker({ indexRetPct: -4 });
  ok(br.suspended === true && br.unknown.length === 2, "a fired check trips even when others are unknown");
  br = V.indicatorCircuitBreaker({ indexGapPct: -1, indexRetPct: -1, limitDownCount: 30 });
  ok(br.suspended === null && br.status === "INCOMPLETE", "partial inputs, none fired → incomplete");
  eq(br.unknown, ["LIMIT_LOCKED"], "lists the check that could not run");

  // 监测仪三个表盘：没给数据就是 --
  br = brk({ indexGapPct: -4 });
  const mon = br.recoveryMonitor;
  ok(mon.title === "流动性恢复监测仪" && mon.gauges.length === 3, "recovery monitor has three gauges");
  eq(mon.gauges.map((g) => g.id), ["LIMIT_DOWN_OPEN_RATE", "ETF_VOLUME_PULSE", "BUYBACK_ANNOUNCEMENTS"], "gauge ids");
  ok(mon.gauges[0].label.includes("跌停打开率") && mon.gauges[1].label.includes("ETF") && mon.gauges[2].label.includes("回购增持"), "gauge labels");
  mon.gauges.forEach((g) => ok(g.value === null && g.display === "--" && g.signal === null, g.id + " shows -- when not supplied"));
  ok(mon.stage.id === "UNKNOWN" && mon.stage.signalsOn === 0 && mon.stage.known === 0 && mon.stage.complete === false && mon.stage.label === "--", "stage unknown without data");
  eq(V.RECOVERY_THRESHOLDS, { limitDownOpenRatePct: 50, etfVolumeRatio: 2, buybackMultiple: 2 }, "recovery thresholds (design defaults)");

  const monitor = (recovery) => brk({ indexGapPct: -4, recovery: recovery }).recoveryMonitor;
  let m = monitor({ limitDownOpenRatePct: 49.9, etfVolumeRatio: 1.99, buybackAnnouncementCount: 39, buybackBaselineCount: 20 });
  ok(m.gauges.every((g) => g.signal === false) && m.stage.id === "FROZEN" && m.stage.signalsOn === 0 && m.stage.known === 3 && m.stage.complete === true, "all three below threshold → frozen");
  ok(m.gauges[0].display === "49.90%" && m.gauges[1].display === "1.99 倍" && m.gauges[2].display === "39 条", "gauge displays");
  m = monitor({ limitDownOpenRatePct: 50, etfVolumeRatio: 1.99, buybackAnnouncementCount: 39, buybackBaselineCount: 20 });
  ok(m.gauges[0].signal === true && m.stage.id === "THAWING" && m.stage.signalsOn === 1, "open rate 50% turns the first signal on → thawing");
  m = monitor({ limitDownOpenRatePct: 50, etfVolumeRatio: 2, buybackAnnouncementCount: 39, buybackBaselineCount: 20 });
  ok(m.gauges[1].signal === true && m.stage.id === "REPAIRING" && m.stage.signalsOn === 2, "ETF volume 2× turns the second signal on → repairing");
  m = monitor({ limitDownOpenRatePct: 50, etfVolumeRatio: 2, buybackAnnouncementCount: 40, buybackBaselineCount: 20 });
  ok(m.gauges[2].signal === true && m.gauges[2].multiple === 2 && m.stage.id === "SIGNALS_ALIGNED" && m.stage.signalsOn === 3, "buyback count 2× baseline turns the third signal on");
  ok(isChinese(m.stage.label) && isChinese(m.stage.text) && !m.stage.text.includes("买入"), "stage text describes, it does not tell the user to buy");
  m = monitor({ limitDownTouchedCount: 400, limitDownOpenedCount: 220 });
  ok(m.gauges[0].value === 55 && m.gauges[0].signal === true, "open rate computed from touched/opened counts");
  ok(m.stage.id === "THAWING" && m.stage.known === 1 && m.stage.complete === false, "stage from known gauges only, flagged incomplete");
  m = monitor({ limitDownTouchedCount: 0, limitDownOpenedCount: 0 });
  ok(m.gauges[0].value === null && m.gauges[0].display === "--", "open rate undefined when nothing touched limit-down");
  m = monitor({ etfTurnoverCents: 900000000000, etfAvgTurnoverCents: 300000000000 });
  ok(m.gauges[1].value === 3 && m.gauges[1].signal === true, "ETF pulse computed from turnover and its average");
  m = monitor({ buybackAnnouncementCount: 80 });
  ok(m.gauges[2].value === 80 && m.gauges[2].display === "80 条" && m.gauges[2].signal === null && m.gauges[2].multiple === null, "buyback count without a baseline shows the count but no signal");
  m = monitor({ limitDownOpenRatePct: 130 });
  ok(m.gauges[0].value === null, "an impossible open rate is treated as unknown");
  br = V.indicatorCircuitBreaker(Object.assign({}, calmBreaker, { limitDownOpenRatePct: 60 }));
  ok(br.recoveryMonitor.gauges[0].value === 60, "recovery inputs may sit at the top level");
  eq(V.indicatorCircuitBreaker(deepFreeze(Object.assign({}, calmBreaker))), V.indicatorCircuitBreaker(calmBreaker), "indicatorCircuitBreaker is deterministic");

  // =====================================================================
  // 12. 股东本位视图 + 下单前 15 秒复核
  // =====================================================================
  ok(V.PRE_ORDER_COOLDOWN_SECONDS === 15, "pre-order cooldown is 15 seconds");
  ok(V.CONTRACT_RECHECK_ITEMS.length >= 4 && V.CONTRACT_RECHECK_ITEMS.every((it) => typeof it.id === "string" && isChinese(it.question)), "contract re-check items");
  const positions = [
    { code: "600001", name: "样本公司甲", shares: 3000, costCents: 1000, priceCents: 950, fcfPerShareCents: 120, expectedDpsCents: 50 },
    { code: "600002", name: "样本公司丙", shares: 500, costCents: 2000, priceCents: 1800 },
    { code: "000099", name: "样本公司乙", shares: 100, costCents: 500, priceCents: 400, fcfPerShareCents: 10, expectedDpsCents: 5, pod: "SWING" }
  ];
  const view = V.buildShareholderView({ positions: positions, bond10yPct: 1.5, pyramidPlans: [{ plan: plan, fills: [F1] }] });
  ok(view.mode === "SHAREHOLDER" && view.deEmphasizeMarketPnl === true && view.preOrderCooldownSeconds === 15, "view flags: shareholder mode, market P&L de-emphasised, 15s cooldown");
  eq(view.contractRecheckItems, V.CONTRACT_RECHECK_ITEMS, "view carries the re-check items");
  ok(view.rows.length === 2 && view.bond10yPct === 1.5, "swing-pod position is kept out of the shareholder view");
  eq(view.excludedSwing, [{ code: "000099", name: "样本公司乙" }], "excluded swing position is listed, not silently dropped");
  const row0 = view.rows[0];
  ok(row0.code === "600001" && row0.shares === 3000, "row identity");
  ok(row0.ownedFcfCents === 360000, "owned free cash flow = 3000 × 1.20 元");
  ok(row0.expectedDividendCents === 150000, "expected annual dividend = 3000 × 0.50 元");
  ok(row0.capitalCents === 3000000 && row0.bondInterestCents === 45000, "same capital in 10Y bonds earns 450 元 a year at 1.5%");
  ok(row0.dividendVsBondMultiple === 3.33, "dividend is 3.33× the bond interest");
  eq(row0.nextAddTier, { tier: 2, triggerPriceCents: 920 }, "next planned add tier");
  ok(row0.distanceToNextTierPct === 3.16, "price must fall 3.16% to reach the next tier");
  eq(row0.marketPnl, { cents: -150000, pct: -5, deEmphasized: true }, "market P&L kept but flagged as de-emphasised");
  ok(row0.display.ownedFcf === "3600.00 元/年" && row0.display.expectedDividend === "1500.00 元/年" && row0.display.dividendVsBond === "3.33 倍" && row0.display.distanceToNextTier === "3.16%", "row display strings");
  eq(row0.missing, [], "nothing missing for the complete row");
  const row1 = view.rows[1];
  ok(row1.ownedFcfCents === null && row1.expectedDividendCents === null && row1.dividendVsBondMultiple === null, "missing fundamentals stay null");
  ok(row1.bondInterestCents === 15000 && row1.capitalCents === 1000000, "bond interest still known from the capital");
  ok(row1.nextAddTier === null && row1.distanceToNextTierPct === null, "no plan → no next tier");
  ok(row1.display.ownedFcf === "--" && row1.display.expectedDividend === "--" && row1.display.dividendVsBond === "--" && row1.display.distanceToNextTier === "--", "missing values display as --");
  eq(row1.missing, ["fcfPerShareCents", "expectedDpsCents", "pyramidPlan"], "row lists what is missing");
  ok(view.totals.expectedDividendCents === 150000 && view.totals.ownedFcfCents === 360000 && view.totals.complete === false, "totals are partial sums flagged incomplete");
  eq(view.totals.missingCodes, ["600002"], "totals name the positions without data");
  ok(view.totals.dividendVsBondMultiple === 3.33, "total multiple uses only positions with both numbers");
  ok(allChinese(view.footnotes) && hasText(view.footnotes, "税前"), "footnotes state the basis");

  let v2 = V.buildShareholderView({ positions: positions, pyramidPlans: [{ plan: plan, fills: [F1] }] });
  ok(v2.bond10yPct === null && v2.rows[0].bondInterestCents === null && v2.rows[0].dividendVsBondMultiple === null && v2.rows[0].display.dividendVsBond === "--", "no bond yield → no multiple, never a default rate");
  ok(v2.rows[0].expectedDividendCents === 150000, "dividend amount still shown without the bond yield");
  v2 = V.buildShareholderView({ positions: [positions[0]], bond10yPct: 1.5 });
  ok(v2.rows[0].nextAddTier === null && v2.rows[0].display.distanceToNextTier === "--", "no pyramid plans supplied → distance unknown");
  v2 = V.buildShareholderView({ positions: [positions[0]], bond10yPct: 1.5, pyramidPlans: [plan] });
  eq(v2.rows[0].nextAddTier, { tier: 1, triggerPriceCents: 1000 }, "a bare plan with no fills points at tier 1");
  ok(v2.rows[0].distanceToNextTierPct === -5.26 && v2.rows[0].atOrBelowNextTier === true, "price already below the tier-1 trigger → negative distance");
  v2 = V.buildShareholderView({ positions: [positions[0]], bond10yPct: 1.5, pyramidPlans: [{ plan: plan, fills: [F1, F2, F3] }] });
  ok(v2.rows[0].nextAddTier === null && v2.rows[0].pyramidComplete === true, "all tiers filled → no next tier");
  v2 = V.buildShareholderView({ positions: [Object.assign({}, positions[0], { priceCents: undefined })], bond10yPct: 1.5, pyramidPlans: [{ plan: plan, fills: [F1] }] });
  ok(v2.rows[0].distanceToNextTierPct === null && v2.rows[0].marketPnl === null && v2.rows[0].nextAddTier.tier === 2, "no price → no distance and no P&L, tier still known");
  v2 = V.buildShareholderView({ positions: [Object.assign({}, positions[0], { fcfPerShareCents: -30, expectedDpsCents: 0 })], bond10yPct: 1.5 });
  ok(v2.rows[0].ownedFcfCents === -90000 && v2.rows[0].expectedDividendCents === 0 && v2.rows[0].dividendVsBondMultiple === 0, "negative FCF and zero dividend are shown as they are");
  v2 = V.buildShareholderView({ positions: [Object.assign({}, positions[0], { expectedDpsCents: 12.34 })], bond10yPct: 1.5 });
  ok(v2.rows[0].expectedDividendCents === 37020, "fractional per-share cents are multiplied before rounding");
  v2 = V.buildShareholderView({ positions: [Object.assign({}, positions[0], { pod: "VALUE_CRISIS" })], bond10yPct: 1.5 });
  ok(v2.rows.length === 1 && v2.excludedSwing.length === 0, "explicit value-pod position is included");
  v2 = V.buildShareholderView({});
  ok(v2.rows.length === 0 && v2.totals.expectedDividendCents === null && v2.totals.complete === false && v2.deEmphasizeMarketPnl === true, "empty view has null totals");
  ok(V.buildShareholderView().rows.length === 0 && V.buildShareholderView(null).rows.length === 0, "missing input object handled");
  v2 = V.buildShareholderView({ positions: [null, "x", { name: "没有代码" }, positions[0]], bond10yPct: 1.5 });
  ok(v2.rows.length === 1 && v2.skipped === 3, "junk position entries are counted as skipped");
  eq(V.buildShareholderView(deepFreeze({ positions: JSON.parse(JSON.stringify(positions)), bond10yPct: 1.5, pyramidPlans: [{ plan: plan, fills: [F1] }] })), view, "buildShareholderView is deterministic and does not mutate input");

  let cd = V.preOrderCooldown({ openedAt: 1000000, now: 1000000 });
  ok(cd.ready === false && cd.remainingSeconds === 15 && cd.cooldownSeconds === 15, "cooldown starts at 15 seconds");
  cd = V.preOrderCooldown({ openedAt: 1000000, now: 1014999 });
  ok(cd.ready === false && cd.remainingSeconds === 1, "14.999 seconds is not enough");
  cd = V.preOrderCooldown({ openedAt: 1000000, now: 1015000 });
  ok(cd.ready === true && cd.remainingSeconds === 0, "15 seconds unlocks the confirm button");
  cd = V.preOrderCooldown({ openedAt: "2026-12-09T02:30:00.000Z", now: "2026-12-09T02:30:20.000Z" });
  ok(cd.ready === true, "ISO timestamps accepted");
  cd = V.preOrderCooldown({ openedAt: 1000000, now: 999000 });
  ok(cd.ready === false && cd.remainingSeconds === 15, "a clock that went backwards never unlocks");
  ok(V.preOrderCooldown({ openedAt: 1000000 }).ready === false && V.preOrderCooldown({}).ready === false && V.preOrderCooldown().ready === false, "missing times never unlock");

  let rc = V.buildPreOrderRecheck({ contract: locked, tier: 2, priceCents: 920, shares: 3800 });
  ok(rc.cooldownSeconds === 15 && rc.contractOk === true && rc.blocked === false && rc.items.length === V.CONTRACT_RECHECK_ITEMS.length, "re-check built for a locked contract");
  ok(rc.items.some((it) => it.detail.includes(locked.anchorThesis)) && locked.falsifiers.every((f) => rc.items.some((it) => it.detail.includes(f.label))), "re-check shows the anchor thesis and every falsifier");
  ok(rc.items.some((it) => it.detail.includes("第 2 档") && it.detail.includes("9.20") && it.detail.includes("3800")), "re-check shows the order: tier, price, shares");
  ok(rc.items.every((it) => isChinese(it.question) && typeof it.detail === "string"), "re-check items are Chinese");
  rc = V.buildPreOrderRecheck({ contract: draft, tier: 1, priceCents: 1000, shares: 3000 });
  ok(rc.contractOk === false && rc.blocked === true && allChinese(rc.reasons), "re-check blocks when the contract is not locked");
  rc = V.buildPreOrderRecheck({});
  ok(rc.blocked === true && V.buildPreOrderRecheck().blocked === true, "re-check blocks on empty input");

  // =====================================================================
  // 13. I 类 / II 类信号错误归因卡（GC-24，纯数据）
  // =====================================================================
  eq(V.SIGNAL_ERROR_TYPES.map((e) => e.id), ["TYPE_I", "TYPE_II"], "two signal error types");
  V.SIGNAL_ERROR_TYPES.forEach((e) => {
    ok(isChinese(e.name) && isChinese(e.alias) && isChinese(e.definition) && isChinese(e.example) && isChinese(e.reminder), e.id + " card texts");
    ok(isChinese(e.handling.SWING) && isChinese(e.handling.VALUE_CRISIS), e.id + " says how each pod handles it");
  });
  ok(V.SIGNAL_ERROR_TYPES[0].name.includes("假阳性") && V.SIGNAL_ERROR_TYPES[0].alias.includes("假突破"), "Type I is the false positive / false breakout");
  ok(V.SIGNAL_ERROR_TYPES[1].name.includes("漏判") && V.SIGNAL_ERROR_TYPES[1].alias.includes("错杀"), "Type II is the miss / black-swan mis-kill");
  ok(V.SIGNAL_ERROR_TYPES[0].handling.SWING.includes("6.5%"), "Type I swing handling names the stop");
  ok(Object.isFrozen(V.SIGNAL_ERROR_TYPES) && Object.isFrozen(V.SIGNAL_ERROR_TYPES[0].handling), "error-type card is frozen data");

  // 常量全部冻结，界面层改不动规则
  [
    "POD", "POD_LABELS", "POD_RULES", "CONTRACT_RULES", "CRISIS_THRESHOLDS", "TYPE_A_THRESHOLDS", "TYPE_B_SCENARIOS", "TYPE_C_FLAGS",
    "FIVE_QUESTIONS", "FIVE_QUESTION_RULES", "PYRAMID_DEFAULTS", "VALUE_EXIT_RULES", "BREAKER_THRESHOLDS", "SHORT_CYCLE_OSCILLATORS",
    "RECOVERY_THRESHOLDS", "CONTRACT_RECHECK_ITEMS", "SIGNAL_ERROR_TYPES"
  ].forEach((k) => ok(Object.isFrozen(V[k]), k + " is frozen"));
  throws(() => { V.CRISIS_THRESHOLDS.indexDropPct = 99; }, "thresholds cannot be reassigned");
  throws(() => { V.POD_RULES.SWING.params.stopLossPct = 99; }, "nested rule params cannot be reassigned");
  eq(V.PYRAMID_DEFAULTS, { tierWeights: [30, 35, 35], gapPctRange: [8, 12], minGapTradingDays: 5, minGapPctFloor: 8, specGapPctCeiling: 12, maxGapPct: 50 }, "pyramid defaults");

  removePurityGuards();
  console.log("=== BLACK SWAN VALUE OS SUITE PASSED: " + passed + " assertions ===");
}

try {
  run();
} catch (e) {
  removePurityGuards();
  console.error(e);
  process.exit(1);
}
