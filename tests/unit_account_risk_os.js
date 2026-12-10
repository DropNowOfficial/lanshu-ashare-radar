#!/usr/bin/env node
"use strict";
/*
 * Unit suite for assets/account_risk_os.js (GuanChaoAccountOS) — handoff items
 * GC-11 ~ GC-15 and the GC-24 pre-order calm checklist.
 *
 * Plain Node script, no framework. Every price used below is either one of the
 * two real ledger positions (000002 万科A 2,000 股 @ 4.48, 000333 美的集团
 * 300 股 @ 26.29) or a scenario input derived from them / a clearly synthetic
 * "测试标的". Nothing here is market data.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const SRC_PATH = path.join(ROOT, "assets", "account_risk_os.js");

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("ACCOUNT RISK OS ASSERTION FAILED: " + msg);
  passed++;
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(a === e, msg + " | expected " + e + " but got " + a);
}
function has(text, needle, msg) {
  ok(typeof text === "string" && text.indexOf(needle) !== -1, msg + " | expected text to contain 「" + needle + "」 but got: " + text);
}
function linesHave(lines, needle, msg) {
  ok(Array.isArray(lines) && lines.some((l) => String(l).indexOf(needle) !== -1), msg + " | no line contains 「" + needle + "」 in " + JSON.stringify(lines));
}
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.keys(o).forEach((k) => deepFreeze(o[k]));
  }
  return o;
}
function clone(o) {
  return JSON.parse(JSON.stringify(o));
}
/** n consecutive Mon-Fri dates starting at startIso (weekday stand-in for a trading calendar). */
function weekdays(startIso, n) {
  const out = [];
  let t = Date.parse(startIso + "T00:00:00Z");
  while (out.length < n) {
    const d = new Date(t);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
    t += 86400000;
  }
  return out;
}
function snaps(dates, cents) {
  return dates.map((d, i) => ({ date: d, totalAssetsCents: Array.isArray(cents) ? cents[i] : cents }));
}
/** Deterministic LCG so the property checks never depend on Math.random. */
function makeRng(seed) {
  let s = seed >>> 0;
  return function next(maxExclusive) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % maxExclusive;
  };
}

const Ledger = require("../assets/ashare_ledger.js");
const OS = require("../assets/account_risk_os.js");
const SRC = fs.readFileSync(SRC_PATH, "utf8");

const DEMO = require("./fixtures/demo_ledger.js");
const JTL = DEMO.anchorHolding(); // 演示样本：2,000 股 @ 4.48，一笔期初底仓
const XJ = DEMO.threeLotHolding(); // 演示样本：300 股 @ 26.29，三笔百股碎单
const REAL = [JTL, XJ];
// 出厂默认不带任何账户的资金数字；下面两份是测试自带的演示画像（数字是演示假设）
const DEMO_BASE = {
  principalCents: 51000000,
  floorCents: 50000000,
  drawdownBudgetCents: 1600000,
  trialSizeMinCents: 6000000,
  trialSizeMaxCents: 8000000
};
// 演示主账本画像：没写的资金数字取 DEMO_BASE，没写的权限默认开创业板（出厂默认两样都不带）
function demoNP(raw) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  if (r.accountId !== undefined && r.accountId !== "lanshu-master") return OS.normalizeProfile(raw);
  const perms = Object.assign({ MAIN: true, GEM: true, STAR: false, BSE: false, HK: false }, r.permissions && typeof r.permissions === "object" ? r.permissions : {});
  return OS.normalizeProfile(Object.assign({}, DEMO_BASE, r, { permissions: r.permissions === undefined || (r.permissions && typeof r.permissions === "object") ? perms : r.permissions }));
}
function demoProfile() {
  return OS.normalizeProfile({
    accountId: "lanshu-master",
    principalCents: 51000000,
    floorCents: 50000000,
    drawdownBudgetCents: 1600000,
    trialSizeMinCents: 6000000,
    trialSizeMaxCents: 8000000,
    permissions: { MAIN: true, GEM: true, STAR: false, BSE: false, HK: false }
  });
}
function demoFamily() {
  return OS.normalizeProfile({
    accountId: "family-elder",
    mode: "full_access",
    permissions: { MAIN: true, GEM: false, STAR: true, BSE: false, HK: false },
    watch: [{ code: "688981", name: "中芯国际", shares: null, costCents: null }]
  });
}

// ───────────────────────── 0. Module shape, purity, conventions ─────────────────────────
function testModuleShape() {
  ok(OS && typeof OS === "object", "module exports an object");
  ok(globalThis.GuanChaoAccountOS === OS, "registered as globalThis.GuanChaoAccountOS");
  eq(OS.VERSION, "4.1.0", "VERSION is 4.1.0");
  ok(SRC.startsWith('"use strict";'), "source starts with use strict");
  ok(SRC.indexOf("root.GuanChaoAccountOS = api;") !== -1, "UMD assigns root.GuanChaoAccountOS");
  ok(/if \(typeof module === "object" && module\.exports\) \{\s*module\.exports = api;/.test(SRC), "UMD exports via module.exports like ashare_ledger.js");

  const impure = [
    [/Date\.now\s*\(/, "Date.now()"],
    [/new Date\(\s*\)/, "argument-less new Date()"],
    [/Math\.random/, "Math.random"],
    [/\bfetch\s*\(/, "fetch"],
    [/XMLHttpRequest/, "XMLHttpRequest"],
    [/\bdocument\./, "document"],
    [/\bwindow\./, "window"],
    [/localStorage|sessionStorage/, "web storage"],
    [/setTimeout|setInterval/, "timers"],
    [/console\./, "console output"]
  ];
  impure.forEach((pair) => ok(!pair[0].test(SRC), "engine source is pure: no " + pair[1]));

  ok(!/\?\?/.test(SRC), "ES2019: no nullish coalescing");
  ok(!/\?\.[A-Za-z_$[(]/.test(SRC), "ES2019: no optional chaining");
  ok(!/\b\d+n\b/.test(SRC), "ES2019: no BigInt literals");
  ok(!/BigInt\s*\(/.test(SRC), "ES2019: no BigInt()");
  ok(!/必涨|稳赚|躺赢|包赚|暴富|稳赢|无风险/.test(SRC), "source carries no profit-promise wording");
  ok(SRC.split("\n").every((l) => l.length < 260), "source is readable, non-minified (no very long lines)");

  const fns = [
    "listAccounts", "getAccountMeta", "createDefaultProfile", "normalizeProfile",
    "switchToFullAccess", "switchToFloorGuard", "setPermission",
    "classifyBoard", "getBoardInfo", "roundDownToLot", "isPermitted", "listBoardPermissions", "annotateSignals",
    "computeRiskBudget", "evaluateOrder",
    "registerFloorHolding", "removeFloorHolding", "computeFloorPlan", "computeStarQualification",
    "planTakeProfit", "evaluateAddLock", "evaluateCoolOff",
    "listFeePresets", "getFeePreset", "applyFeePreset", "resolveFeeConfig", "calcCommission",
    "minCommBreakEvenCents", "compareFeePresets", "calcRoundTripCost",
    "buildPreOrderChecklist", "buildElderReminders",
    "toCents", "fmtYuan", "fmtWan", "fmtPct"
  ];
  fns.forEach((name) => ok(typeof OS[name] === "function", "API function exists: " + name));
  eq(OS.MODES, { FLOOR_GUARD: "floor_guard", FULL_ACCESS: "full_access" }, "MODES constant");
  eq(OS.BOARD_KEYS, ["MAIN", "GEM", "STAR", "BSE", "HK"], "BOARD_KEYS constant");
  eq(OS.NOTE_NOT_PERMITTED, "权限未开 · 仅观察", "NOTE_NOT_PERMITTED text");
}

// ───────────────────────── 1. Number helpers ─────────────────────────
function testNumberHelpers() {
  eq(OS.toCents(4.48), 448, "toCents 4.48");
  eq(OS.toCents(26.29), 2629, "toCents 26.29");
  eq(OS.toCents("510000"), 51000000, "toCents numeric string");
  eq(OS.toCents("1,234.565"), 123457, "toCents strips thousands separators and rounds half-up");
  eq(OS.toCents(1.005), 101, "toCents 1.005 rounds half-up (no float drift)");
  eq(OS.toCents(0.1 + 0.2), 30, "toCents 0.30000000000000004 -> 30");
  eq(OS.toCents(0), 0, "toCents 0");
  eq(OS.toCents(-3.2), -320, "toCents negative");
  [NaN, Infinity, -Infinity, "abc", "", null, undefined, {}, [], true, "1e5", 1e20].forEach((v) => {
    eq(OS.toCents(v), null, "toCents rejects " + String(v));
  });

  eq(OS.fmtYuan(1600000), "16,000.00", "fmtYuan 16,000.00");
  eq(OS.fmtYuan(51000000), "510,000.00", "fmtYuan 510,000.00");
  eq(OS.fmtYuan(-111300), "-1,113.00", "fmtYuan negative");
  eq(OS.fmtYuan(5), "0.05", "fmtYuan 5 cents");
  eq(OS.fmtYuan(0), "0.00", "fmtYuan zero");
  eq(OS.fmtYuan(100000000000), "1,000,000,000.00", "fmtYuan large");
  [null, undefined, NaN, Infinity, "x"].forEach((v) => eq(OS.fmtYuan(v), "--", "fmtYuan unknown renders -- for " + String(v)));

  eq(OS.fmtPct(650), "6.5%", "fmtPct 650 bps");
  eq(OS.fmtPct(1600), "16%", "fmtPct 1600 bps");
  eq(OS.fmtPct(314), "3.14%", "fmtPct 314 bps");
  eq(OS.fmtPct(0), "0%", "fmtPct 0");
  eq(OS.fmtPct(-650), "-6.5%", "fmtPct negative");
  eq(OS.fmtPct(null), "--", "fmtPct unknown");
  eq(OS.fmtPct(NaN), "--", "fmtPct NaN");

  eq(OS.fmtWan(10000000), "10 万", "fmtWan 10 万");
  eq(OS.fmtWan(1600000), "1.6 万", "fmtWan 1.6 万");
  eq(OS.fmtWan(4166667), "4.17 万", "fmtWan 4.17 万 (spec line 156)");
  eq(OS.fmtWan(6000000), "6 万", "fmtWan 6 万");
  eq(OS.fmtWan(null), "--", "fmtWan unknown");
}

// ───────────────────────── 2. Accounts & profile ─────────────────────────
function testAccountsAndProfile() {
  const accounts = OS.listAccounts();
  eq(accounts.map((a) => a.id), ["lanshu-master", "family-elder"], "built-in account ids (lanshu-master is the production KV key)");
  eq(accounts[0].label, "主理人实战账本", "master label");
  eq(accounts[1].label, "外婆/家人关爱账本", "family label");
  eq(accounts[0].elderSync, false, "master is not elder-synced");
  eq(accounts[1].elderSync, true, "family account is elder-synced");
  accounts[0].label = "tampered";
  eq(OS.listAccounts()[0].label, "主理人实战账本", "listAccounts returns copies");
  eq(OS.getAccountMeta("family-elder").elderSync, true, "getAccountMeta family");
  eq(OS.getAccountMeta("nope"), null, "getAccountMeta unknown -> null");

  const D = OS.createDefaultProfile("lanshu-master");
  eq(D.accountId, "lanshu-master", "default profile account id");
  eq(D.label, "主理人实战账本", "default profile label");
  eq(D.mode, "floor_guard", "default mode is floor_guard (保级期)");
  eq([D.principalCents, D.floorCents, D.drawdownBudgetCents, D.trialSizeMinCents, D.trialSizeMaxCents], [null, null, null, null, null], "shipped default carries no money figures: they live only in the cloud ledger");
  eq(D.permissions, { MAIN: true, GEM: false, STAR: false, BSE: false, HK: false }, "shipped default opens the main board only");
  eq(D.watch, [], "shipped default has no watch list");
  eq(OS.createDefaultProfile(), D, "createDefaultProfile() defaults to lanshu-master");
  eq(OS.createDefaultProfile("lanshu-master"), D, "createDefaultProfile is deterministic");
  ok(OS.createDefaultProfile() !== OS.createDefaultProfile(), "createDefaultProfile returns fresh objects");
  const DF = OS.createDefaultProfile("family-elder");
  eq([DF.principalCents, DF.floorCents, DF.permissions.STAR, DF.watch.length, DF.mode], [null, null, false, 0, "floor_guard"], "shipped family default: no money, no STAR, no watch list, floor_guard");
  eq(DF.elderSync, true, "family default keeps elderSync");
  ok(!/"\d{6}"/.test(JSON.stringify([D, DF])), "no shipped default profile names a stock code");

  const P = demoProfile();
  eq(P.accountId, "lanshu-master", "demo profile account id");
  eq(P.label, "主理人实战账本", "demo profile label");
  eq(P.mode, "floor_guard", "demo mode is floor_guard (保级期)");
  eq(P.principalCents, 51000000, "principal 510,000 元");
  eq(P.floorCents, 50000000, "floor 500,000 元");
  eq(P.drawdownBudgetCents, 1600000, "drawdown budget 16,000 元");
  eq(P.perTradeStopBps, 650, "per-trade hard stop 6.5%");
  eq(P.trialSizeMinCents, 6000000, "trial size min 60,000 元");
  eq(P.trialSizeMaxCents, 8000000, "trial size max 80,000 元");
  eq(P.permissions, { MAIN: true, GEM: true, STAR: false, BSE: false, HK: false }, "demo permissions");
  eq(P.feePresetId, "std_2p5", "default fee preset");
  eq(P.elderSync, false, "master elderSync false");
  eq(P.floorHoldings, [], "no floor holding is pre-registered");
  eq(OS.fmtPct(Math.round(P.drawdownBudgetCents * 10000 / P.principalCents)), "3.14%", "16,000 / 510,000 = 3.14%");

  const F = demoFamily();
  eq(F.label, "外婆/家人关爱账本", "family profile label");
  eq(F.elderSync, true, "family profile elderSync");
  eq(F.permissions.STAR, true, "demo family account has STAR open");
  eq([F.principalCents, F.floorCents, F.drawdownBudgetCents], [null, null, null], "family money figures are unknown -> null, never invented");
  eq([F.trialSizeMinCents, F.trialSizeMaxCents], [null, null], "family trial size unknown -> null");
  const w = F.watch.filter((x) => x.code === "688981")[0];
  ok(w, "demo family profile watches 688981");
  eq(w.name, "中芯国际", "688981 name");
  eq([w.shares, w.costCents], [null, null], "688981 shares/cost unknown -> null");
  eq(P.watch, [], "master profile has no default watch list");

  const C = OS.createDefaultProfile("my-ira_2");
  eq(C.accountId, "my-ira_2", "custom account id kept");
  eq(C.principalCents, null, "custom account principal unknown");
  eq(C.perTradeStopBps, 650, "custom account still gets rule defaults");
  eq(C.elderSync, false, "custom account not elder-synced");
  eq(OS.createDefaultProfile("  bad id!! ").accountId, "badid", "account id sanitised like the worker KV key");
  eq(OS.createDefaultProfile("!!!").accountId, "lanshu-master", "empty-after-sanitise id falls back");
  eq(OS.createDefaultProfile("x".repeat(80)).accountId.length, 48, "account id capped at 48 chars");

  // normalizeProfile: defaults
  [undefined, null, "junk", 42, [], {}].forEach((v) => eq(demoNP(v), P, "normalizeProfile(" + JSON.stringify(v) + ") -> master defaults"));
  eq(OS.normalizeProfile({ accountId: "family-elder" }), DF, "normalizeProfile fills the shipped family defaults");
  [undefined, null, "junk", 42, [], {}].forEach((v) => eq(OS.normalizeProfile(v), D, "OS.normalizeProfile(" + JSON.stringify(v) + ") -> shipped (empty) master defaults"));

  // lossless: unknown fields preserved, deep-cloned, input untouched
  const raw = deepFreeze({
    accountId: "lanshu-master",
    principalCents: 60000000,
    customTag: "abc",
    nested: { a: [1, 2, { b: 3 }] },
    permissions: { STAR: true, FUTURES: true },
    takeProfit: { stage1TriggerBps: 1000, myKnob: 7 },
    floorHoldings: [{ code: "511990", lockedCents: 44000000, brokerNote: "x" }],
    watch: [{ code: "688981", name: "中芯国际", shares: null, costCents: null, memo: "代盯" }]
  });
  const N = demoNP(raw);
  eq(N.principalCents, 60000000, "edited principal kept");
  eq(N.customTag, "abc", "unknown scalar field preserved");
  eq(N.nested, { a: [1, 2, { b: 3 }] }, "unknown nested field preserved");
  ok(N.nested !== raw.nested && N.nested.a !== raw.nested.a, "unknown nested field deep-cloned");
  eq(N.permissions.STAR, true, "edited permission kept");
  eq(N.permissions.FUTURES, true, "unknown permission key preserved");
  eq([N.permissions.MAIN, N.permissions.GEM, N.permissions.BSE, N.permissions.HK], [true, true, false, false], "missing permission keys defaulted");
  eq(N.takeProfit.stage1TriggerBps, 1000, "edited nested rule kept");
  eq(N.takeProfit.myKnob, 7, "unknown nested rule key preserved");
  eq(N.floorCents, 50000000, "missing floor defaulted");
  eq(N.floorHoldings[0].brokerNote, "x", "unknown floor-holding field preserved");
  eq(N.floorHoldings[0].name, "华宝添益", "floor holding name filled from catalog");
  eq(N.watch[0].memo, "代盯", "unknown watch field preserved");
  eq(demoNP(N), N, "normalizeProfile is idempotent");
  eq(demoNP(JSON.parse(JSON.stringify(N))), N, "profile survives a JSON round trip losslessly");
  eq(demoNP(JSON.parse(JSON.stringify(P))), P, "default profile survives a JSON round trip");
  eq(demoNP(JSON.parse(JSON.stringify(F))), F, "family profile (with nulls) survives a JSON round trip");

  // invalid known fields fall back to defaults
  const bad = OS.normalizeProfile({
    principalCents: NaN, floorCents: -5, drawdownBudgetCents: "abc", perTradeStopBps: 0, mode: "yolo",
    permissions: "all", feePresetId: "nope", trialSizeMinCents: 9000000, trialSizeMaxCents: 7000000,
    elderSync: "yes", floorHoldings: "none", watch: 3
  });
  eq(bad.principalCents, null, "NaN principal -> unknown, never an invented figure");
  eq(bad.floorCents, null, "negative floor -> unknown");
  eq(bad.drawdownBudgetCents, null, "non-numeric budget -> unknown");
  eq(bad.perTradeStopBps, 650, "zero stop -> default");
  eq(bad.mode, "floor_guard", "unknown mode -> default");
  eq(bad.permissions, OS.createDefaultProfile().permissions, "non-object permissions -> shipped default (main board only)");
  eq(bad.feePresetId, "std_2p5", "unknown fee preset -> default");
  eq([bad.trialSizeMinCents, bad.trialSizeMaxCents], [7000000, 9000000], "inverted trial range is reordered, numbers kept");
  eq(bad.elderSync, false, "non-boolean elderSync -> default");
  eq(bad.floorHoldings, [], "non-array floorHoldings -> default");
  eq(bad.watch, [], "non-array watch -> default");
  eq(demoNP({ principalCents: 51000000.4 }).principalCents, 51000000, "fractional cents rounded");
  eq(demoNP({ principalCents: null }).principalCents, null, "explicit null stays unknown (not silently re-defaulted)");
  eq(demoNP({ perTradeStopBps: 700 }).perTradeStopBps, 700, "per-trade stop is editable");
  eq(demoNP({ perTradeStopBps: 10000 }).perTradeStopBps, 650, "100% stop is invalid -> default");
  eq(demoNP({ permissions: { MAIN: "yes", STAR: 1 } }).permissions, P.permissions, "non-boolean permission values -> default per key");
  eq(demoNP({ drawdownBudgetCents: 0 }).drawdownBudgetCents, 0, "zero budget is a legal (always fused) setting");

  // mode switch
  const FA = OS.switchToFullAccess(P);
  eq(FA.mode, "full_access", "switchToFullAccess sets mode");
  eq(FA.permissions.STAR, true, "switchToFullAccess opens STAR");
  eq([P.mode, P.permissions.STAR], ["floor_guard", false], "switchToFullAccess does not mutate its input");
  eq([FA.floorCents, FA.drawdownBudgetCents, FA.principalCents], [50000000, 1600000, 51000000], "full-access profile keeps the configured numbers");
  eq(FA.permissions.GEM, true, "other permissions untouched");
  const back = OS.switchToFloorGuard(FA);
  eq(back.mode, "floor_guard", "switchToFloorGuard sets mode");
  eq(back.permissions.STAR, true, "switchToFloorGuard leaves permissions alone");
  eq(OS.switchToFullAccess(raw).customTag, "abc", "mode switch keeps unknown fields");

  eq(OS.setPermission(P, "BSE", true).permissions.BSE, true, "setPermission on");
  eq(OS.setPermission(FA, "STAR", false).permissions.STAR, false, "setPermission off");
  eq(OS.setPermission(P, "MARS", true), P, "setPermission ignores unknown board");
  eq(P.permissions.BSE, false, "setPermission does not mutate its input");
}

// ───────────────────────── 3. Boards & permissions ─────────────────────────
function testBoardsAndPermissions() {
  const P = demoProfile();
  const F = demoFamily();
  const FA = OS.switchToFullAccess(P);

  const cases = [
    ["600000", "MAIN"], ["601318", "MAIN"], ["603288", "MAIN"], ["605117", "MAIN"],
    ["000333", "MAIN"], ["001979", "MAIN"], ["000002", "MAIN"], ["003816", "MAIN"],
    ["300750", "GEM"], ["301236", "GEM"], ["302132", "GEM"],
    ["688981", "STAR"], ["689009", "STAR"],
    ["920002", "BSE"], ["835185", "BSE"], ["873223", "BSE"], ["430047", "BSE"],
    ["00700", "HK"], ["HK00700", "HK"], ["00700.HK", "HK"], ["hk09988", "HK"], ["0700.HK", "HK"],
    ["511990", "MAIN"], ["511880", "MAIN"], ["159915", "MAIN"], ["588000", "MAIN"],
    ["sh600000", "MAIN"], ["SZ300750", "GEM"], ["688981.SH", "STAR"], ["bj920002", "BSE"], [" 000002 ", "MAIN"],
    [2081, "MAIN"], [688981, "STAR"],
    ["", "UNKNOWN"], [null, "UNKNOWN"], [undefined, "UNKNOWN"], ["abc", "UNKNOWN"], ["12345678", "UNKNOWN"],
    ["900901", "UNKNOWN"], ["200002", "UNKNOWN"], [{}, "UNKNOWN"], [NaN, "UNKNOWN"]
  ];
  cases.forEach((c) => eq(OS.classifyBoard(c[0]), c[1], "classifyBoard(" + JSON.stringify(c[0]) + ")"));

  const star = OS.getBoardInfo("688981");
  eq([star.board, star.minBuyQty, star.buyStep, star.minSellQty, star.isEtf, star.lotKnown], ["STAR", 200, 1, 200, false, true], "STAR lot rule: 200 minimum then 1-share steps");
  const main = OS.getBoardInfo("000002");
  eq([main.board, main.minBuyQty, main.buyStep, main.isEtf], ["MAIN", 100, 100, false], "MAIN lot rule");
  const gem = OS.getBoardInfo("300750");
  eq([gem.board, gem.minBuyQty, gem.buyStep], ["GEM", 100, 100], "GEM lot rule");
  const bse = OS.getBoardInfo("920002");
  eq([bse.board, bse.minBuyQty, bse.buyStep], ["BSE", 100, 1], "BSE lot rule");
  const etf = OS.getBoardInfo("511990");
  eq([etf.board, etf.isEtf], ["MAIN", true], "money ETF needs no extra permission and is flagged isEtf");
  const hk = OS.getBoardInfo("00700");
  eq([hk.board, hk.lotKnown, hk.minBuyQty], ["HK", false, null], "HK lot size differs per stock -> unknown");
  eq(OS.getBoardInfo("zzz").board, "UNKNOWN", "getBoardInfo unknown code");
  eq(OS.getBoardInfo("sh688981").code, "688981", "getBoardInfo normalises the code");

  // lot rounding
  [[2599, 2500], [100, 100], [99, 0], [0, 0], [-5, 0], [NaN, 0], [1234.9, 1200], [null, 0]].forEach((c) => {
    eq(OS.roundDownToLot("000002", c[0]), c[1], "roundDownToLot MAIN " + c[0]);
  });
  eq(OS.roundDownToLot("300750", 199), 100, "roundDownToLot GEM 199 -> 100");
  [[199, 0], [200, 200], [201, 201], [555, 555], [0, 0]].forEach((c) => {
    eq(OS.roundDownToLot("688981", c[0]), c[1], "roundDownToLot STAR " + c[0]);
  });
  [[99, 0], [100, 100], [137, 137]].forEach((c) => eq(OS.roundDownToLot("920002", c[0]), c[1], "roundDownToLot BSE " + c[0]));
  eq(OS.roundDownToLot("00700", 137.8), 137, "roundDownToLot HK keeps whole shares (lot unknown)");
  for (let n = 0; n <= 1200; n += 7) {
    const r = OS.roundDownToLot("000333", n);
    ok(r <= n && r % 100 === 0 && n - r < 100, "roundDownToLot MAIN invariant at " + n);
    const s = OS.roundDownToLot("688001", n);
    ok(s === (n >= 200 ? n : 0), "roundDownToLot STAR invariant at " + n);
  }

  // permissions
  eq(OS.isPermitted(P, "000002"), true, "master may trade main board");
  eq(OS.isPermitted(P, "300750"), true, "master may trade GEM");
  eq(OS.isPermitted(P, "688981"), false, "master may not trade STAR yet");
  eq(OS.isPermitted(P, "920002"), false, "master may not trade BSE");
  eq(OS.isPermitted(P, "00700"), false, "master may not trade HK connect");
  eq(OS.isPermitted(P, "511990"), true, "master may trade money ETF");
  eq(OS.isPermitted(P, "garbage"), false, "unknown code is never permitted");
  eq(OS.isPermitted(F, "688981"), true, "family account may trade STAR");
  eq(OS.isPermitted(FA, "688981"), true, "full-access profile may trade STAR");
  eq(OS.isPermitted(null, "000002"), true, "isPermitted with no profile uses master defaults");

  const rows = OS.listBoardPermissions(P);
  eq(rows.map((r) => r.board), ["MAIN", "GEM", "STAR", "BSE", "HK"], "permission rows in fixed order");
  eq(rows.map((r) => r.permitted), [true, true, false, false, false], "permission rows reflect profile");
  ["沪深主板", "创业板", "科创板", "北交所", "港股通"].forEach((name, i) => has(rows[i].label, name, "permission row label " + name));
  has(rows[2].label, "50万门槛", "STAR row mentions the 50 万 threshold");

  const signals = deepFreeze([
    { code: "000002", name: "万科A", score: 71 },
    { code: "688981", name: "中芯国际", score: 88, note: "原有备注" },
    { code: "300750", name: "测试标的创" },
    { code: "920002" },
    { code: "00700" },
    null,
    { code: "??" }
  ]);
  const ann = OS.annotateSignals(P, signals);
  eq(ann.length, signals.length, "annotateSignals never drops a signal");
  eq(ann.map((s) => (s ? s.code : null)), signals.map((s) => (s ? s.code : null)), "annotateSignals keeps order");
  eq([ann[0].permitted, ann[0].permissionNote, ann[0].observeOnly, ann[0].score], [true, "", false, 71], "permitted signal untouched");
  eq([ann[1].permitted, ann[1].permissionNote, ann[1].observeOnly, ann[1].board], [false, "权限未开 · 仅观察", true, "STAR"], "688 signal greyed for master");
  eq([ann[1].note, ann[1].score, ann[1].name], ["原有备注", 88, "中芯国际"], "greyed signal keeps its own fields");
  eq(ann[2].permitted, true, "GEM signal permitted");
  eq([ann[3].permitted, ann[3].permissionNote], [false, "权限未开 · 仅观察"], "BSE signal greyed");
  eq([ann[4].permitted, ann[4].permissionNote], [false, "权限未开 · 仅观察"], "HK signal greyed");
  eq(ann[5], null, "non-object entry kept in place");
  eq(ann[6].permitted, false, "unrecognised code not permitted");
  has(ann[6].permissionNote, "仅观察", "unrecognised code is observe-only");
  ok(ann[0] !== signals[0], "annotateSignals returns copies");
  eq(OS.annotateSignals(P, null), [], "annotateSignals(null) -> []");
  eq(OS.annotateSignals(P, "x"), [], "annotateSignals(non-array) -> []");
  eq(OS.annotateSignals(FA, signals)[1].permitted, true, "688 signal permitted after switching to full access");
  eq(OS.annotateSignals(F, signals)[1].permitted, true, "688 signal permitted for the family account");
}

// ───────────────────────── 4. Risk budget (GC-11) ─────────────────────────
function testRiskBudget() {
  const P = demoProfile();

  const B = OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: 0 });
  eq(B.configured, true, "budget configured");
  eq(B.budgetCents, 1600000, "budget 16,000 元");
  const bj = B.positions.filter((p) => p.code === "000002")[0];
  const bx = B.positions.filter((p) => p.code === "000333")[0];
  eq([bj.shares, bj.costCents, bj.stopCents, bj.exposureCents], [2000, 448, 418, 60000], "万科A 2,000 × (4.48 − 4.18) = 600 元");
  eq([bx.shares, bx.costCents, bx.stopCents, bx.exposureCents], [300, 2629, 2458, 51300], "美的集团 300 × (26.29 − 24.58) = 513 元");
  eq([bj.stopSource, bj.stopBps, bj.pod], ["profile_default", 650, "SWING"], "stop defaults to profile −6.5%, legacy record defaults to SWING pod");
  eq(B.inflightExposureCents, 111300, "in-flight exposure 1,113 元");
  eq(B.realizedNetLossCents, 0, "no realized loss");
  eq(B.usedCents, 111300, "used = realized loss + exposure");
  eq(B.usedBps, 696, "used 6.96% of budget");
  eq(B.remainingCents, 1488700, "remaining = 16,000 − 0 − 1,113 = 14,887 元 (spec line 146)");
  eq([B.state, B.sizingScaleBps, B.canOpenNew], ["normal", 10000, true], "normal state, full size");
  eq([B.suggestedTrialMinCents, B.suggestedTrialMaxCents], [6000000, 8000000], "suggested trial 6~8 万 at full scale");
  eq(B.floor.enforced, true, "floor enforced in floor_guard mode");
  eq(B.floor.assetsBasis, "book", "floor check falls back to book value when total assets not reported");
  eq([B.floor.assetsBaseCents, B.floor.worstCaseAssetsCents, B.floor.cushionCents, B.floor.pierced], [51000000, 50888700, 888700, false], "floor cushion on book value");
  eq(B.allowedNewLossCents, 888700, "new risk allowed = min(remaining budget, floor cushion)");
  eq(B.exposureComplete, true, "all positions known");
  eq(B.realizedSource, "input", "realized P&L taken from input");
  ["16,000.00", "3.14%", "600.00", "513.00", "1,113.00", "14,887.00", "4.18", "24.58", "500,000.00", "508,887.00"].forEach((n) => {
    linesHave(B.lines, n, "budget derivation shows " + n);
  });
  ok(B.lines.every((l) => typeof l === "string" && l.length > 0), "derivation lines are non-empty strings");

  // explicit stops and alternative field spellings
  const ex = (pos) => OS.computeRiskBudget(P, { positions: [pos] });
  eq(ex({ code: "000002", name: "万科A", shares: 2000, cost: 4.48, hardStop: 4.30 }).positions[0].exposureCents, 36000, "explicit hard stop 4.30");
  eq(ex({ code: "000002", shares: 2000, cost: 4.48, hardStop: 4.30 }).positions[0].stopSource, "price", "explicit stop source");
  eq(ex({ code: "000002", shares: 2000, costCents: 448, hardStopCents: 430 }).inflightExposureCents, 36000, "cents spellings");
  eq(ex({ code: "000002", shares: 2000, cost: 4.48, hardStop: 4.60 }).inflightExposureCents, 0, "stop above cost -> max(0, …) = 0");
  eq(ex({ code: "000002", shares: 2000, cost: 4.48, hardStop: 4.48 }).inflightExposureCents, 0, "stop at cost -> 0");
  eq(ex({ code: "000002", shares: 2000, cost: 4.48, stopPct: 7 }).positions[0].stopCents, 416, "stopPct 7% -> 4.16");
  eq(ex({ code: "000002", shares: 2000, cost: 4.48, stopPct: 7 }).inflightExposureCents, 64000, "stopPct 7% exposure");
  eq(ex({ code: "000002", shares: 2000, cost: 4.48, stopBps: 700 }).positions[0].stopSource, "pct", "stopBps source");
  eq(ex({ code: "000002", shares: 2000, mwaCostPoolCents: 896000 }).positions[0].costCents, 448, "cost derived from ledger cost pool when unit cost absent");

  // realized P&L handling
  const R1 = OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: -500000 });
  eq([R1.realizedNetLossCents, R1.remainingCents], [500000, 988700], "realized loss 5,000 reduces remaining");
  eq([R1.floor.assetsBaseCents, R1.floor.cushionCents], [50500000, 388700], "book assets include realized loss");
  const R2 = OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: 300000 });
  eq([R2.realizedNetLossCents, R2.remainingCents, R2.realizedProfitCreditCents], [0, 1488700, 0], "realized profit does not enlarge the budget by default");
  eq(R2.floor.assetsBaseCents, 51300000, "but realized profit is real money for the floor check");
  const R3 = OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: 300000, creditRealizedProfit: true });
  eq([R3.remainingCents, R3.realizedProfitCreditCents], [1788700, 300000], "caller may opt in to credit realized profit");
  const R4 = OS.computeRiskBudget(demoNP({ creditRealizedProfit: true }), { positions: REAL, realizedPnlCents: 300000 });
  eq(R4.remainingCents, 1788700, "profile-level opt-in works too");
  eq(OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: -500000, creditRealizedProfit: true }).remainingCents, 988700, "opt-in never hides a realized loss");
  eq(OS.computeRiskBudget(P, { positions: REAL }).realizedSource, "positions", "realized falls back to the per-position ledger figure");
  const lossy = [Object.assign({}, JTL, { realizedPnlCents: -20000 }), Object.assign({}, XJ, { realizedPnlCents: -30000 })];
  eq(OS.computeRiskBudget(P, { positions: lossy }).realizedNetLossCents, 50000, "per-position realized losses are summed");
  eq(OS.computeRiskBudget(P, { positions: lossy, realizedPnlCents: 0 }).realizedNetLossCents, 0, "explicit input wins over per-position figures");
  const none = OS.computeRiskBudget(P, {});
  eq([none.realizedSource, none.inflightExposureCents, none.remainingCents], ["none", 0, 1600000], "no input -> full budget, flagged as no realized data");
  eq(OS.computeRiskBudget(P).remainingCents, 1600000, "computeRiskBudget(profile) with no input");
  eq(OS.computeRiskBudget(P, { positions: "junk", realizedPnlCents: NaN }).remainingCents, 1600000, "junk input tolerated");
  eq(OS.computeRiskBudget(null, { positions: REAL, realizedPnlCents: 0 }).remainingCents, null, "null profile -> shipped defaults -> budget unknown, never a number");
  eq(OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: 0 }).remainingCents, 1488700, "demo profile with both demo positions");

  // state machine thresholds (floor lowered so that only the budget binds)
  const PB = demoNP({ floorCents: 40000000 });
  const st = (lossCents) => OS.computeRiskBudget(PB, { positions: [], realizedPnlCents: -lossCents });
  eq([st(0).state, st(0).sizingScaleBps], ["normal", 10000], "0% used -> normal");
  eq(st(799999).state, "normal", "49.99% used -> normal");
  eq([st(800000).state, st(800000).sizingScaleBps], ["caution", 5000], "exactly 50% used -> caution, half size");
  eq([st(800000).suggestedTrialMinCents, st(800000).suggestedTrialMaxCents], [3000000, 4000000], "caution shrinks trial size to 3~4 万");
  eq(st(1279999).state, "caution", "79.99% used -> caution");
  eq([st(1280000).state, st(1280000).sizingScaleBps], ["tight", 2500], "exactly 80% used -> tight, quarter size");
  eq([st(1280000).suggestedTrialMinCents, st(1280000).suggestedTrialMaxCents], [1500000, 2000000], "tight shrinks trial size to 1.5~2 万");
  eq([st(1599999).state, st(1599999).remainingCents, st(1599999).canOpenNew], ["tight", 1, true], "1 cent left -> still tight");
  eq([st(1600000).state, st(1600000).remainingCents, st(1600000).sizingScaleBps, st(1600000).canOpenNew], ["fused", 0, 0, false], "remaining 0 -> fused (熔断锁仓)");
  eq([st(1600000).suggestedTrialMinCents, st(1600000).suggestedTrialMaxCents, st(1600000).allowedNewLossCents], [0, 0, 0], "fused allows no new position");
  eq(st(1600000).fuseReason, "BUDGET", "fuse reason is the budget");
  eq([st(2000000).state, st(2000000).remainingCents], ["fused", -400000], "over-spent budget stays fused and shows the overshoot");
  has(st(1600000).stateLabel, "熔断", "fused label");
  linesHave(st(1600000).lines, "熔断", "fused derivation says so");
  eq(st(0).fuseReason, null, "no fuse reason when not fused");

  // in-flight exposure alone can move the state
  const heavy = [{ code: "000002", name: "万科A", shares: 30000, cost: 4.48 }]; // 30,000 × 0.30 = 9,000 元
  eq([OS.computeRiskBudget(PB, { positions: heavy }).state, OS.computeRiskBudget(PB, { positions: heavy }).usedCents], ["caution", 900000], "exposure counts towards the state machine");

  // editable thresholds
  const PT = demoNP({ floorCents: 40000000, sizing: { cautionUsedBps: 3000, tightUsedBps: 6000, cautionScaleBps: 7000, tightScaleBps: 2000 } });
  const st2 = (lossCents) => OS.computeRiskBudget(PT, { realizedPnlCents: -lossCents });
  eq([st2(479999).state, st2(480000).state, st2(960000).state], ["normal", "caution", "tight"], "state thresholds are editable");
  eq([st2(480000).sizingScaleBps, st2(960000).sizingScaleBps], [7000, 2000], "sizing scales are editable");

  // the floor can fuse before the budget does
  const FL = OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: -1200000 });
  eq(FL.remainingCents, 288700, "budget formula itself still leaves 2,887 元");
  eq([FL.floor.worstCaseAssetsCents, FL.floor.cushionCents, FL.floor.pierced], [49688700, -311300, true], "but book assets are already under the floor");
  eq([FL.state, FL.fuseReason, FL.canOpenNew, FL.allowedNewLossCents], ["fused", "FLOOR", false, 0], "floor breach fuses the account");
  linesHave(FL.lines, "保级线", "floor fuse explained");
  const atFloor = OS.computeRiskBudget(P, { positions: [], realizedPnlCents: -1000000 });
  eq([atFloor.floor.cushionCents, atFloor.floor.pierced, atFloor.state, atFloor.fuseReason], [0, false, "fused", "FLOOR"], "exactly at the floor: not pierced, but no room left -> fused");

  // reported total assets
  const RA = OS.computeRiskBudget(P, { positions: REAL, realizedPnlCents: 0, totalAssetsCents: 53000000 });
  eq([RA.floor.assetsBasis, RA.floor.assetsBaseCents, RA.floor.worstCaseAssetsCents, RA.floor.cushionCents], ["reported", 53000000, 52888700, 2888700], "reported total assets drive the floor check");
  eq(RA.allowedNewLossCents, 1488700, "budget binds when the floor cushion is wider");
  eq(OS.computeRiskBudget(P, { positions: REAL, totalAssetsCents: -1 }).floor.assetsBasis, "book", "invalid reported assets ignored");

  // full access: no floor check
  const FA = OS.switchToFullAccess(P);
  const BF = OS.computeRiskBudget(FA, { positions: REAL, realizedPnlCents: -1200000 });
  eq([BF.floor.enforced, BF.state, BF.allowedNewLossCents, BF.fuseReason], [false, "tight", 288700, null], "full_access mode drops the floor check, keeps the budget");

  // unconfigured (family) profile fails closed
  const UB = OS.computeRiskBudget(demoFamily(), { positions: [] });
  eq([UB.configured, UB.state, UB.remainingCents, UB.canOpenNew, UB.budgetCents], [false, "unconfigured", null, false, null], "unknown budget -> unconfigured, nothing invented");
  linesHave(UB.lines, "--", "unconfigured budget renders --");

  // pods and unknown data
  const valuePos = { code: "601999", name: "测试价值仓", pod: "VALUE_CRISIS", shares: 1000, cost: 20 };
  const BV = OS.computeRiskBudget(P, { positions: [JTL, valuePos], realizedPnlCents: 0 });
  eq([BV.positions.length, BV.skipped.length, BV.inflightExposureCents], [1, 1, 60000], "VALUE_CRISIS position without a stop is not counted as swing stop exposure");
  eq(BV.skipped[0].pod, "VALUE_CRISIS", "skipped entry carries its pod");
  has(BV.skipped[0].reason, "价值", "skipped entry explains why");
  linesHave(BV.lines, "测试价值仓", "skipped position is still disclosed in the derivation");
  const BV2 = OS.computeRiskBudget(P, { positions: [Object.assign({}, valuePos, { hardStop: 18 })], realizedPnlCents: 0 });
  eq([BV2.positions.length, BV2.inflightExposureCents], [1, 200000], "VALUE_CRISIS position with an explicit stop is counted");
  const BU = OS.computeRiskBudget(P, { positions: [JTL, { code: "688981", name: "中芯国际", shares: null, costCents: null }], realizedPnlCents: 0 });
  eq([BU.unknown.length, BU.exposureComplete, BU.inflightExposureCents], [1, false, 60000], "unknown shares/cost: flagged, not guessed");
  linesHave(BU.lines, "--", "unknown position renders --");
  const edge = OS.computeRiskBudget(P, {
    positions: [
      { code: "000002", shares: 0, cost: 4.48 },
      { code: "000333", shares: -100, cost: 26.29 },
      { code: "000001", shares: 100, cost: NaN },
      { code: "000002", shares: 100.5, cost: 10 },
      null,
      "x"
    ],
    realizedPnlCents: 0
  });
  eq([edge.positions.length, edge.inflightExposureCents], [0, 0], "zero-share / invalid positions add no exposure");
  eq(edge.unknown.length, 3, "negative shares, NaN cost and fractional shares are reported as unknown");
  eq(OS.computeRiskBudget(demoNP({ drawdownBudgetCents: 0 }), {}).state, "fused", "zero budget is fused from the start");
}

// ───────────────────────── 5. Order guard ─────────────────────────
function testOrderGuard() {
  const P = demoProfile();
  const ctx = { positions: REAL, realizedPnlCents: 0 };
  const codes = (r, level) => r.issues.filter((i) => !level || i.level === level).map((i) => i.code);

  // spec line 147: 10 万仓位 × −16% = 1.6 万
  const O1 = OS.evaluateOrder(P, { code: "000001", name: "测试标的甲", price: 10, shares: 10000, stopPct: 16 }, ctx);
  eq(O1.verdict, "block", "10 万 × −16% is blocked");
  eq([O1.positionCents, O1.stopPriceCents, O1.stopBps, O1.lossPerShareCents, O1.lossAtStopCents], [10000000, 840, 1600, 160, 1600000], "order math: 100,000 × 16% = 16,000");
  ok(codes(O1, "block").indexOf("OVER_BUDGET") !== -1, "blocked for exceeding the remaining budget");
  ok(codes(O1, "block").indexOf("FLOOR_PIERCE") !== -1, "blocked for piercing the floor");
  ok(codes(O1).indexOf("STOP_TOO_WIDE") !== -1, "wide stop is called out");
  ["100,000.00", "16,000.00", "16%", "14,887.00", "500,000.00", "6.5%", "6~8 万", "10 万", "1.6 万"].forEach((n) => has(O1.explanation, n, "block explanation shows " + n));
  eq([O1.remainingBeforeCents, O1.remainingAfterCents], [1488700, -111300], "remaining before/after");
  eq([O1.worstCaseAssetsAfterCents, O1.piercesFloor], [49288700, true], "worst case after the stop");
  eq([O1.maxSharesByBudget, O1.maxSharesByFloor, O1.maxSharesAllowed], [9300, 5500, 5500], "max shares at −16%: budget 9,300 / floor 5,500");
  eq(O1.stopSource, "pct", "stop source pct");
  eq(OS.evaluateOrder(P, { code: "000001", price: 10, shares: 10000, stopPct: -16 }, ctx).lossAtStopCents, 1600000, "a negative stopPct (−16) is read as 16%");

  // compliant trial sizes
  const O2 = OS.evaluateOrder(P, { code: "000001", name: "测试标的甲", price: 10, shares: 6000 }, ctx);
  eq([O2.verdict, O2.stopSource, O2.stopBps, O2.stopPriceCents, O2.lossAtStopCents], ["pass", "profile_default", 650, 935, 390000], "6 万 at the default −6.5% stop passes");
  eq([O2.remainingAfterCents, O2.worstCaseAssetsAfterCents, O2.piercesFloor], [1098700, 50498700, false], "6 万 leaves budget and floor intact");
  eq(codes(O2, "block"), [], "no blocking issue");
  eq(codes(O2, "warn"), [], "no warning");
  const O3 = OS.evaluateOrder(P, { code: "000001", price: 10, shares: 8000 }, ctx);
  eq([O3.verdict, O3.lossAtStopCents], ["pass", 520000], "8 万 at −6.5% passes");
  eq([O3.maxSharesByBudget, O3.maxSharesByFloor, O3.maxSharesAllowed, O3.suggestedMaxShares], [22900, 13600, 13600, 8000], "max shares at −6.5%, suggested size capped by the 8 万 trial limit");

  // size warnings and the exact max-share boundary
  const O4 = OS.evaluateOrder(P, { code: "000001", price: 10, shares: 10000 }, ctx);
  eq(O4.verdict, "warn", "10 万 at −6.5% is within budget but over trial size");
  ok(codes(O4, "warn").indexOf("SIZE_OVER_TRIAL") !== -1, "oversize warning");
  eq(OS.evaluateOrder(P, { code: "000001", price: 10, shares: 13600 }, ctx).verdict, "warn", "exactly max shares is not blocked");
  const O5 = OS.evaluateOrder(P, { code: "000001", price: 10, shares: 13700 }, ctx);
  eq([O5.verdict, codes(O5, "block")], ["block", ["FLOOR_PIERCE"]], "one lot above max shares pierces the floor");

  // stop wider than the profile stop -> warn
  const O6 = OS.evaluateOrder(P, { code: "000001", price: 10, shares: 1000, stopPct: 10 }, ctx);
  eq([O6.verdict, codes(O6, "warn")], ["warn", ["STOP_TOO_WIDE"]], "−10% stop on a small order warns");
  has(O6.issues[0].text, "6.5%", "wide-stop warning cites the profile stop");
  eq(OS.evaluateOrder(P, { code: "000001", price: 10, shares: 1000, stopPct: 6.5 }, ctx).verdict, "pass", "stop exactly at the profile stop passes");
  eq(OS.evaluateOrder(P, { code: "000001", price: 10, shares: 1000, stopPct: 5 }, ctx).verdict, "pass", "tighter stop passes");

  // stop given as a price
  const O7 = OS.evaluateOrder(P, { code: "000001", price: 10, shares: 1000, stopPrice: 9.35 }, ctx);
  eq([O7.stopSource, O7.stopPriceCents, O7.stopBps, O7.lossAtStopCents, O7.verdict], ["price", 935, 650, 65000, "pass"], "stop price 9.35");
  eq(OS.evaluateOrder(P, { code: "000001", priceCents: 1000, shares: 1000, stopPriceCents: 935 }, ctx).lossAtStopCents, 65000, "cents spellings");
  eq(OS.evaluateOrder(P, { code: "000001", price: 10, shares: 1000, stopBps: 650 }, ctx).stopPriceCents, 935, "stopBps spelling");
  const lowPx = OS.evaluateOrder(P, { code: "000002", name: "万科A", price: 4.48, shares: 2000 }, ctx);
  eq([lowPx.stopPriceCents, lowPx.lossPerShareCents, lowPx.lossAtStopCents], [418, 30, 60000], "stop price floors to a tradable tick (4.48 × 0.935 = 4.1888 -> 4.18)");

  // invalid input
  const invalids = [
    { code: "000001", price: 0, shares: 100 },
    { code: "000001", price: -1, shares: 100 },
    { code: "000001", price: NaN, shares: 100 },
    { code: "000001", price: 10, shares: 0 },
    { code: "000001", price: 10, shares: -100 },
    { code: "000001", price: 10, shares: NaN },
    { code: "000001", price: 10, shares: 150.5 },
    { code: "000001", price: 10, shares: 100, stopPrice: 10 },
    { code: "000001", price: 10, shares: 100, stopPrice: 11 },
    { code: "000001", price: 10, shares: 100, stopPct: 0 },
    { code: "000001", price: 10, shares: 100, stopPct: 100 },
    { code: "000001", price: 10, shares: 100, stopPct: NaN },
    { code: "000001", price: 0.01, shares: 100 },
    null,
    undefined,
    "junk"
  ];
  invalids.forEach((o, i) => {
    const r = OS.evaluateOrder(P, o, ctx);
    eq([r.verdict, codes(r, "block")], ["block", ["INVALID_INPUT"]], "invalid order #" + i + " is rejected, not computed");
    eq(r.lossAtStopCents, null, "invalid order #" + i + " carries no invented numbers");
  });

  // permissions
  const O8 = OS.evaluateOrder(P, { code: "688001", name: "测试标的科", price: 50, shares: 200 }, ctx);
  eq([O8.verdict, O8.permitted, O8.board], ["block", false, "STAR"], "STAR order blocked while permission is closed");
  ok(codes(O8, "block").indexOf("PERMISSION") !== -1, "permission block code");
  has(O8.explanation, "权限未开", "permission block explained");
  const PS = OS.setPermission(P, "STAR", true);
  eq(OS.evaluateOrder(PS, { code: "688001", price: 50, shares: 200 }, ctx).verdict, "pass", "STAR order passes once permitted");
  eq(OS.evaluateOrder(PS, { code: "688001", price: 50, shares: 200 }, ctx).maxSharesAllowed, 2734, "STAR max shares keep 1-share granularity (888,700 / 325 = 2,734)");
  const tiny = OS.evaluateOrder(PS, { code: "688001", price: 50, shares: 200 }, { positions: REAL, realizedPnlCents: -950000 });
  eq([tiny.maxSharesByFloor, tiny.maxSharesAllowed, tiny.verdict], [0, 0, "block"], "STAR: room for only 119 shares is below the 200 minimum -> 0");
  const lotWarn = OS.evaluateOrder(P, { code: "000001", price: 10, shares: 150 }, ctx);
  ok(codes(lotWarn, "warn").indexOf("LOT_RULE") !== -1, "odd-lot buy is flagged");

  // exactly-at-budget boundary (floor disabled via full access, no positions)
  const FA = OS.switchToFullAccess(P);
  const E1 = OS.evaluateOrder(FA, { code: "000001", price: 10, shares: 10000, stopPct: 16 }, { positions: [], realizedPnlCents: 0 });
  eq([E1.lossAtStopCents, E1.remainingBeforeCents, E1.remainingAfterCents], [1600000, 1600000, 0], "loss equals the whole budget");
  eq(codes(E1, "block"), [], "loss == remaining does not exceed the budget");
  ok(codes(E1, "warn").indexOf("BUDGET_DRAINED") !== -1, "but it is flagged as draining the budget");
  eq([E1.maxSharesByBudget, E1.maxSharesByFloor, E1.maxSharesAllowed], [10000, null, 10000], "max shares exactly 10,000; no floor limit in full access");
  has(E1.explanation, "10 万", "wide stop illustration: 10 万 position wipes the budget");
  const E2 = OS.evaluateOrder(FA, { code: "000001", price: 10, shares: 10100, stopPct: 16 }, { positions: [], realizedPnlCents: 0 });
  eq(codes(E2, "block"), ["OVER_BUDGET"], "one lot more exceeds the budget");
  ok(E2.explanation.indexOf("保级期") === -1, "full-access explanation does not talk about 保级期");
  ok(O1.explanation.indexOf("保级期") !== -1, "floor-guard explanation does");

  // fused
  const FU = OS.evaluateOrder(FA, { code: "000001", price: 10, shares: 100 }, { positions: [], realizedPnlCents: -1600000 });
  eq([FU.verdict, FU.maxSharesAllowed], ["block", 0], "fused account blocks every new buy");
  ok(codes(FU, "block").indexOf("FUSED") !== -1, "fused block code");
  has(FU.explanation, "熔断", "fused block explained");

  // sizing scale in caution state
  const PB = demoNP({ floorCents: 40000000 });
  const CA = OS.evaluateOrder(PB, { code: "000001", price: 10, shares: 6000 }, { positions: [], realizedPnlCents: -800000 });
  eq([CA.budget.state, CA.suggestedMaxShares, CA.verdict], ["caution", 4000, "warn"], "caution state halves the suggested size (4 万 -> 4,000 股)");
  ok(codes(CA, "warn").indexOf("SIZE_OVER_TRIAL") !== -1, "6 万 is oversize once the scale is 50%");

  // averaging-down lock and cool-off hooks
  const LK = OS.evaluateOrder(P, { code: "000002", name: "万科A", price: 4.1, shares: 1000 }, { positions: REAL, realizedPnlCents: 0, lockedCodes: ["000002"] });
  eq(LK.verdict, "block", "buy on an add-locked code is blocked");
  ok(codes(LK, "block").indexOf("ADD_LOCKED") !== -1, "add-lock block code");
  eq(OS.evaluateOrder(P, { code: "000333", price: 26, shares: 100 }, { positions: REAL, realizedPnlCents: 0, lockedCodes: ["000002"] }).verdict, "pass", "lock is per code");
  const coolCtx = { positions: REAL, realizedPnlCents: 0, coolingOffUntil: "2026-12-09T06:30:00.000Z", now: "2026-12-08T10:00:00Z" };
  const CO = OS.evaluateOrder(P, { code: "000001", price: 10, shares: 1000 }, coolCtx);
  eq([CO.verdict, codes(CO, "warn")], ["warn", ["COOL_OFF"]], "cool-off is a confirm-level prompt by default (spec: 冷静提示)");
  const PH = demoNP({ coolOff: { hardBlock: true } });
  eq(OS.evaluateOrder(PH, { code: "000001", price: 10, shares: 1000 }, coolCtx).verdict, "block", "cool-off can be made a hard block");
  eq(OS.evaluateOrder(P, { code: "000001", price: 10, shares: 1000 }, Object.assign({}, coolCtx, { now: "2026-12-09T06:30:00.000Z" })).verdict, "pass", "cool-off over at the exact end time");

  // unconfigured profile fails closed
  const UN = OS.evaluateOrder(demoFamily(), { code: "688981", name: "中芯国际", price: 50, shares: 200 }, {});
  eq(UN.verdict, "block", "order on an unconfigured profile is blocked");
  ok(codes(UN, "block").indexOf("PROFILE_INCOMPLETE") !== -1, "unconfigured block code");
  eq(UN.maxSharesAllowed, null, "no max shares invented for an unconfigured profile");

  // sells and value-pod orders are out of scope for this guard
  const SL = OS.evaluateOrder(P, { code: "000002", side: "SELL", price: 4.5, shares: 1000 }, ctx);
  eq([SL.verdict, SL.applicable], ["pass", false], "sell orders do not consume risk budget");
  const VO = OS.evaluateOrder(P, { code: "601999", name: "测试价值仓", pod: "VALUE_CRISIS", price: 20, shares: 1000 }, ctx);
  eq([VO.governed, VO.lossAtStopCents], [false, null], "VALUE_CRISIS buy is not sized by a price stop here");
  has(VO.explanation, "价值", "value-pod order explanation");
  eq(OS.evaluateOrder(P, { code: "688001", pod: "VALUE_CRISIS", price: 50, shares: 200 }, ctx).verdict, "block", "permission still applies to value-pod orders");

  // property check: verdict and max shares never disagree
  const rng = makeRng(20261209);
  for (let i = 0; i < 120; i++) {
    const priceCents = 200 + rng(30000);
    const stopBps = 100 + rng(1900);
    const realized = -rng(900000);
    const c2 = { positions: REAL, realizedPnlCents: realized };
    const probe = OS.evaluateOrder(P, { code: "000001", priceCents: priceCents, shares: 100, stopBps: stopBps }, c2);
    const maxS = probe.maxSharesAllowed;
    ok(Number.isInteger(maxS) && maxS >= 0 && maxS % 100 === 0, "max shares is a whole board lot (case " + i + ")");
    ok(probe.lossPerShareCents >= 1 && probe.stopPriceCents < priceCents, "stop below price (case " + i + ")");
    if (maxS > 0) {
      const at = OS.evaluateOrder(P, { code: "000001", priceCents: priceCents, shares: maxS, stopBps: stopBps }, c2);
      ok(codes(at, "block").length === 0, "buying exactly max shares is never blocked (case " + i + ")");
      ok(at.remainingAfterCents >= 0 && !at.piercesFloor, "max shares keep budget and floor intact (case " + i + ")");
    }
    const over = OS.evaluateOrder(P, { code: "000001", priceCents: priceCents, shares: maxS + 100, stopBps: stopBps }, c2);
    ok(over.verdict === "block", "one lot above max shares is always blocked (case " + i + ")");
  }
}

// ───────────────────────── 6. Money-ETF floor & STAR qualification (GC-12) ─────────────────────────
function testFloorAndStarQualification() {
  const P = demoProfile();
  eq(OS.FLOOR_ETF_CATALOG.map((e) => e.code), ["511990", "511880"], "floor ETF catalog codes");
  eq(OS.FLOOR_ETF_CATALOG.map((e) => e.name), ["华宝添益", "银华日利"], "floor ETF catalog names");

  const P1 = OS.registerFloorHolding(P, { code: "511990", lockedCents: 44000000 });
  eq(P1.floorHoldings, [{ code: "511990", name: "华宝添益", lockedCents: 44000000 }], "register 440,000 元 of 511990");
  eq(P.floorHoldings, [], "registerFloorHolding does not mutate its input");
  const plan = OS.computeFloorPlan(P1);
  eq([plan.lockedCents, plan.swingCapitalCents, plan.swingMinValueCents, plan.swingMaxLossCents], [44000000, 7000000, 6000000, 1000000], "44 万锁底盘 + 7 万做波段; swing side may lose at most 1 万 before the floor");
  eq(plan.lockedComplete, true, "all locked amounts known");
  ["440,000.00", "70,000.00", "60,000.00", "10,000.00", "511990"].forEach((n) => linesHave(plan.lines, n, "floor plan shows " + n));

  const P2 = OS.registerFloorHolding(P1, { code: "511880", lockedCents: 5000000 });
  eq(P2.floorHoldings.map((h) => h.code), ["511990", "511880"], "second floor holding appended");
  eq(P2.floorHoldings[1].name, "银华日利", "catalog name for 511880");
  eq(OS.computeFloorPlan(P2).lockedCents, 49000000, "locked amounts are summed");
  const P3 = OS.registerFloorHolding(P2, { code: "511990", lockedCents: 40000000 });
  eq(P3.floorHoldings.map((h) => [h.code, h.lockedCents]), [["511990", 40000000], ["511880", 5000000]], "re-registering a code updates it in place");
  eq(OS.removeFloorHolding(P3, "511990").floorHoldings.map((h) => h.code), ["511880"], "removeFloorHolding");
  eq(OS.removeFloorHolding(P3, "000000"), P3, "removing an unknown code changes nothing");
  eq(OS.registerFloorHolding(P, { code: "", lockedCents: 1 }), P, "invalid code is not registered");
  eq(OS.registerFloorHolding(P, null), P, "null holding is not registered");
  const PU = OS.registerFloorHolding(P, { code: "511990", lockedCents: NaN });
  eq(PU.floorHoldings[0].lockedCents, null, "unknown locked amount stays null");
  eq([OS.computeFloorPlan(PU).lockedComplete, OS.computeFloorPlan(PU).swingCapitalCents], [false, null], "plan with an unknown amount does not guess the swing capital");
  linesHave(OS.computeFloorPlan(PU).lines, "--", "unknown locked amount renders --");
  eq(OS.registerFloorHolding(P, { code: "511990", locked: 440000 }).floorHoldings[0].lockedCents, 44000000, "locked amount may be given in yuan");
  const empty = OS.computeFloorPlan(P);
  eq([empty.lockedCents, empty.swingCapitalCents], [0, 51000000], "no floor holding -> everything is swing capital");
  eq(OS.computeFloorPlan(demoFamily()).swingCapitalCents, null, "unknown principal -> unknown swing capital");
  const over = OS.computeFloorPlan(OS.registerFloorHolding(P, { code: "511990", lockedCents: 52000000 }));
  eq([over.swingCapitalCents, over.swingMinValueCents], [-1000000, 0], "locking more than the principal is shown as a negative swing balance, not hidden");

  // STAR qualification: rolling 20-trading-day average >= 500,000
  const D = weekdays("2026-11-02", 30);
  eq(D[0], "2026-11-02", "weekday helper starts on Monday 2026-11-02");

  const A = OS.computeStarQualification(P, snaps(D.slice(0, 20), 51000000));
  eq([A.windowDays, A.thresholdCents], [20, 50000000], "window 20 days, threshold 500,000");
  eq([A.daysRecorded, A.totalRecorded, A.currentAvgCents, A.sumCents], [20, 20, 51000000, 1020000000], "20 days at 510,000");
  eq([A.qualified, A.remainingDays, A.shortfallCents, A.earliestQualifyDays], [true, 0, 0, 0], "20 full days above the line -> qualified");
  eq([A.windowStart, A.windowEnd], [D[0], D[19]], "window dates");
  eq(A.progressBps, 10000, "progress 100%");
  linesHave(A.lines, "510,000.00", "qualified line shows the average");
  linesHave(A.lines, "已达标", "qualified line says so");

  const B5 = OS.computeStarQualification(P, snaps(D.slice(0, 5), 51000000));
  eq([B5.daysRecorded, B5.currentAvgCents, B5.qualified, B5.remainingDays], [5, 51000000, false, 15], "5 days recorded, 15 to go");
  eq([B5.shortfallCents, B5.requiredAvgRemainingCents], [745000000, 49666667], "remaining 15 days must average >= 496,666.67");
  eq([B5.earliestQualifyDays, B5.assumeDailyCents, B5.assumeBasis], [15, 51000000, "latest_snapshot"], "earliest qualifying day: 15 more trading days if assets hold");
  eq(B5.progressBps, 2500, "progress 25%");
  ["496,666.67", "15", "510,000.00"].forEach((n) => linesHave(B5.lines, n, "progress lines show " + n));
  eq(B5.calendarChecked, false, "no trading calendar supplied");

  const C20 = OS.computeStarQualification(P, snaps(D.slice(0, 20), 50000000));
  eq([C20.qualified, C20.shortfallCents], [true, 0], "exactly 500,000 average qualifies (>=)");

  const lastLow = new Array(19).fill(50000000).concat([49999999]);
  const DL = OS.computeStarQualification(P, snaps(D.slice(0, 20), lastLow));
  eq([DL.qualified, DL.shortfallCents, DL.currentAvgCents], [false, 1, 49999999], "one cent short fails; displayed average is floored, never rounded up to the line");
  eq(DL.nextDayRequiredCents, 50000001, "next trading day must show 500,000.01 for the window to qualify");
  eq(DL.earliestQualifyDays, null, "holding at 499,999.99 never qualifies");
  eq(OS.computeStarQualification(P, snaps(D.slice(0, 20), lastLow), { assumeDailyCents: 50000001 }).earliestQualifyDays, 1, "with 500,000.01 tomorrow it qualifies in 1 day");
  eq(OS.computeStarQualification(P, snaps(D.slice(0, 20), lastLow), { assumeDailyCents: 50000001 }).assumeBasis, "input", "assumption basis is disclosed");
  const firstLow = [49999999].concat(new Array(19).fill(50000000));
  eq(OS.computeStarQualification(P, snaps(D.slice(0, 20), firstLow)).earliestQualifyDays, 1, "low day rolls out of the window after 1 more day");

  const roll = new Array(5).fill(10000000).concat(new Array(20).fill(51000000));
  const E25 = OS.computeStarQualification(P, snaps(D.slice(0, 25), roll));
  eq([E25.totalRecorded, E25.daysRecorded, E25.qualified, E25.windowStart], [25, 20, true, D[5]], "rolling window uses the latest 20 days only");

  const F20 = OS.computeStarQualification(P, snaps(D.slice(0, 20), 49500000));
  eq([F20.qualified, F20.earliestQualifyDays, F20.shortfallCents], [false, null, 10000000], "20 days at 495,000: short by 100,000 in total, no path at the current level");
  eq(OS.computeStarQualification(P, snaps(D.slice(0, 20), 49500000), { assumeDailyCents: 52000000 }).earliestQualifyDays, 4, "at 520,000 a day it takes 4 more trading days");
  linesHave(F20.lines, "495,000.00", "failing window shows its average");

  // calendar-aware gap handling: a missing day is missing, never interpolated
  const cal = D.slice(0, 20);
  const gappy = snaps(cal.filter((d, i) => i !== 7), 60000000);
  const G = OS.computeStarQualification(P, gappy, { tradingDays: cal });
  eq([G.calendarChecked, G.daysRecorded, G.missingDates], [true, 19, [cal[7]]], "missing trading day detected from the calendar");
  eq([G.sumCents, G.qualified], [1140000000, false], "the gap is not filled in and blocks qualification even though the 19 known days are high");
  eq(G.earliestQualifyDays, 8, "qualifies once the gap has rolled out of the window (8 more days)");
  linesHave(G.lines, cal[7], "missing date is named");
  const G2 = OS.computeStarQualification(P, gappy);
  eq([G2.calendarChecked, G2.daysRecorded, G2.missingDates, G2.remainingDays], [false, 19, [], 1], "without a calendar the 19 records are simply 19 recorded days");
  const offCal = OS.computeStarQualification(P, snaps(D.slice(0, 20), 51000000).concat([{ date: "2026-12-25", totalAssetsCents: 1 }]), { tradingDays: cal });
  eq([offCal.daysRecorded, offCal.qualified], [20, true], "snapshot outside the supplied calendar is ignored");
  ok(offCal.ignored.some((x) => x.date === "2026-12-25"), "…and reported as ignored");

  // messy input: unsorted, duplicates, weekend, invalid rows
  const messy = [
    { date: D[2], totalAssetsCents: 51000000 },
    { date: D[0], totalAssetsCents: 51000000 },
    { date: D[1], totalAssetsCents: 40000000 },
    { date: D[1], totalAssetsCents: 51000000 }, // later duplicate wins
    { date: "2026-11-07", totalAssetsCents: 99000000 }, // Saturday
    { date: "2026-11-08", totalAssetsCents: 99000000 }, // Sunday
    { date: "bad-date", totalAssetsCents: 51000000 },
    { date: D[3], totalAssetsCents: NaN },
    { date: D[4], totalAssetsCents: -1 },
    { date: "2026-02-30", totalAssetsCents: 51000000 },
    null,
    { totalAssetsCents: 51000000 }
  ];
  const H = OS.computeStarQualification(P, messy);
  eq([H.daysRecorded, H.sumCents, H.currentAvgCents], [3, 153000000, 51000000], "only the three valid trading-day rows count; duplicate resolved to the later row");
  eq([H.windowStart, H.windowEnd], [D[0], D[2]], "rows are sorted by date");
  eq(H.duplicates, [D[1]], "duplicate date reported");
  eq(H.ignored.length, 8, "weekend and invalid rows are reported, not silently used");
  ok(H.ignored.some((x) => x.date === "2026-11-07"), "Saturday snapshot ignored");

  [undefined, null, [], "x"].forEach((v) => {
    const Z = OS.computeStarQualification(P, v);
    eq([Z.daysRecorded, Z.currentAvgCents, Z.qualified, Z.earliestQualifyDays, Z.remainingDays], [0, null, false, null, 20], "no snapshots -> nothing invented (" + JSON.stringify(v) + ")");
    linesHave(Z.lines, "--", "empty tracker renders --");
  });

  const PW = demoNP({ starQualification: { windowDays: 5, thresholdCents: 10000 } });
  const W = OS.computeStarQualification(PW, snaps(D.slice(0, 5), [10000, 10000, 10000, 10000, 10000]));
  eq([W.windowDays, W.qualified], [5, true], "window and threshold are editable");
  eq(OS.computeStarQualification(PW, snaps(D.slice(0, 4), 10000)).remainingDays, 1, "custom window countdown");

  // property check: a recorded average is never above the true mean and never fabricated
  const rng = makeRng(7);
  for (let i = 0; i < 40; i++) {
    const n = 1 + rng(30);
    const vals = [];
    for (let k = 0; k < n; k++) vals.push(45000000 + rng(10000000));
    const r = OS.computeStarQualification(P, snaps(D.slice(0, n), vals));
    const win = vals.slice(-20);
    const sum = win.reduce((a, b) => a + b, 0);
    ok(r.sumCents === sum && r.daysRecorded === win.length, "window sum equals the recorded rows exactly (case " + i + ")");
    ok(r.currentAvgCents === Math.floor(sum / win.length), "average is the floored mean (case " + i + ")");
    ok(r.qualified === (win.length === 20 && sum >= 20 * 50000000), "qualified flag matches the definition (case " + i + ")");
  }
}

// ───────────────────────── 7. Two-stage take-profit (GC-14a) ─────────────────────────
function testTakeProfit() {
  const P = demoProfile();

  // 万科A 2,000 @ 4.48 — +8% is 4.8384, first tradable tick 4.84
  const W = OS.planTakeProfit(P, JTL, { priceCents: 483 });
  eq([W.phase, W.triggerPriceCents, W.triggeredBy, W.sellShares], ["WATCH", 484, null, 0], "4.83 is below the +8% trigger 4.84");
  eq(W.governed, true, "swing position is governed");
  linesHave(W.lines, "4.84", "watch card shows the trigger price");

  const S1 = OS.planTakeProfit(P, JTL, { priceCents: 484 });
  eq([S1.phase, S1.triggeredBy, S1.sellShares, S1.keepShares], ["STAGE1_SELL_HALF", "PROFIT", 1000, 1000], "at 4.84: sell 1,000, keep 1,000");
  eq([S1.breakEvenStopCents, S1.breakEvenSource], [449, "ledger"], "remaining stop moves to the fee-inclusive break-even 4.49");
  eq(S1.breakEvenStopCents, Ledger.calcBreakEvenCentsForPool(448000, 1000, "000002", "万科A", { commRate: 0.00025, waiveMin5: false }), "break-even agrees with the ledger");
  eq([S1.lockedProfitCents, S1.floatingPnlBps], [36000, 804], "locks 1,000 × 0.36 = 360 元; floating +8.04%");
  ["1,000", "4.49", "360.00", "MA10", "4.84"].forEach((n) => linesHave(S1.lines, n, "stage-1 card shows " + n));
  eq(OS.planTakeProfit(P, JTL, { price: 4.84 }).phase, "STAGE1_SELL_HALF", "price may be given in yuan");

  // exactly-at-threshold on a round cost
  const round = { code: "000001", name: "测试标的甲", shares: 1000, cost: 10 };
  eq(OS.planTakeProfit(P, round, { priceCents: 1080 }).phase, "STAGE1_SELL_HALF", "exactly +8.00% triggers");
  eq(OS.planTakeProfit(P, round, { priceCents: 1079 }).phase, "WATCH", "+7.90% does not");
  eq(OS.planTakeProfit(P, round, { priceCents: 1080 }).triggerPriceCents, 1080, "trigger price on a round cost");

  // T1 pressure trigger
  const T1 = OS.planTakeProfit(P, JTL, { priceCents: 470, t1PriceCents: 470 });
  eq([T1.phase, T1.triggeredBy, T1.sellShares], ["STAGE1_SELL_HALF", "T1", 1000], "touching the caller's T1 pressure price triggers stage 1");
  eq(OS.planTakeProfit(P, JTL, { priceCents: 469, t1PriceCents: 470 }).phase, "WATCH", "below T1 and below +8% -> watch");
  eq(OS.planTakeProfit(P, JTL, { priceCents: 440, t1PriceCents: 430 }).phase, "WATCH", "a T1 under cost is not a take-profit trigger");
  eq(OS.planTakeProfit(P, JTL, { price: 4.7, t1Price: 4.7 }).triggeredBy, "T1", "T1 may be given in yuan");

  // lot handling: 300 and 100 shares on the main board
  const X1 = OS.planTakeProfit(P, XJ, { priceCents: 2840 });
  eq([X1.triggerPriceCents, X1.phase, X1.sellShares, X1.keepShares], [2840, "STAGE1_SELL_HALF", 100, 200], "美的集团 300 股: half (150) rounds down to 100, keep 200");
  eq(X1.breakEvenStopCents, Ledger.calcBreakEvenCentsForPool(525800, 200, "000333", "美的集团", { commRate: 0.00025, waiveMin5: false }), "break-even for the 200 kept shares (¥5 minimum included)");
  ok(X1.breakEvenStopCents > 2629, "break-even with fees sits above bare cost");
  linesHave(X1.lines, "向下取整", "300-share card explains the rounding");
  const one = OS.planTakeProfit(P, { code: "000001", name: "测试标的甲", shares: 100, cost: 10 }, { priceCents: 1080 });
  eq([one.phase, one.sellShares, one.keepShares], ["STAGE1_STOP_ONLY", 0, 100], "a single lot cannot be halved: no sale, stop moves to break-even");
  linesHave(one.lines, "无法拆分", "single-lot card explains why nothing is sold");
  ok(one.breakEvenStopCents >= 1000, "single-lot stop is at or above cost");
  const up = demoNP({ takeProfit: { halfRounding: "up" } });
  eq([OS.planTakeProfit(up, XJ, { priceCents: 2840 }).sellShares, OS.planTakeProfit(up, XJ, { priceCents: 2840 }).keepShares], [200, 100], "halfRounding 'up' sells the larger half");
  eq(OS.planTakeProfit(up, { code: "000001", shares: 100, cost: 10 }, { priceCents: 1080 }).sellShares, 0, "…but never the whole position");
  eq(OS.planTakeProfit(up, JTL, { priceCents: 484 }).sellShares, 1000, "even positions are unaffected by the rounding mode");
  const odd = OS.planTakeProfit(P, { code: "000001", shares: 250, cost: 10 }, { priceCents: 1080 });
  eq([odd.sellShares, odd.keepShares], [100, 150], "odd-lot remainder stays with the kept part");

  // STAR: 200-share minimum sell, 1-share steps
  const star = (n) => OS.planTakeProfit(P, { code: "688001", name: "测试标的科", shares: n, cost: 50 }, { priceCents: 5400 });
  eq([star(500).sellShares, star(500).keepShares, star(500).phase], [250, 250, "STAGE1_SELL_HALF"], "STAR 500 -> 250 / 250");
  eq([star(401).sellShares, star(401).keepShares], [200, 201], "STAR 401 -> 200 / 201 (1-share steps)");
  eq([star(400).sellShares, star(400).keepShares], [200, 200], "STAR 400 -> 200 / 200");
  eq([star(399).sellShares, star(399).phase], [0, "STAGE1_STOP_ONLY"], "STAR 399: half is under the 200-share minimum -> cannot split");
  eq([star(300).sellShares, star(200).sellShares], [0, 0], "STAR 300 / 200 cannot be split");
  linesHave(star(300).lines, "200", "STAR card cites the 200-share rule");
  const starUp = (n) => OS.planTakeProfit(up, { code: "688001", shares: n, cost: 50 }, { priceCents: 5400 });
  eq([starUp(401).sellShares, starUp(401).keepShares], [201, 200], "STAR 401 with rounding up -> 201 / 200");

  // T+1: shares bought today cannot be sold today
  const locked = OS.planTakeProfit(P, Object.assign({}, JTL, { availableShares: 500 }), { priceCents: 484 });
  eq([locked.sellShares, locked.sellableNowShares, locked.t1Limited], [1000, 500, true], "T+1 limit is surfaced");
  eq(S1.t1Limited, false, "fully available position is not T+1 limited");

  // editable trigger
  const P10 = demoNP({ takeProfit: { stage1TriggerBps: 1000 } });
  eq(OS.planTakeProfit(P10, round, { priceCents: 1080 }).phase, "WATCH", "trigger is editable (+10%)");
  eq(OS.planTakeProfit(P10, round, { priceCents: 1100 }).phase, "STAGE1_SELL_HALF", "+10% trigger fires at 11.00");

  // stage 2: hold until a daily close below MA10, stop at break-even
  const rest = Object.assign({}, JTL, { shares: 1000, availableShares: 1000, mwaCostPoolCents: 448000, tpStage1Done: true });
  const H = OS.planTakeProfit(P, rest, { priceCents: 495, closeCents: 495, ma10: 4.80 });
  eq([H.phase, H.breakEvenStopCents, H.sellShares], ["STAGE2_HOLD", 449, 0], "stage 2: above MA10 and above the break-even stop -> hold");
  linesHave(H.lines, "MA10", "stage-2 card names the MA10 rule");
  const X = OS.planTakeProfit(P, rest, { priceCents: 478, closeCents: 478, ma10: 4.80 });
  eq([X.phase, X.sellShares], ["STAGE2_EXIT_MA10", 1000], "daily close below MA10 -> sell the rest");
  eq(OS.planTakeProfit(P, rest, { priceCents: 480, closeCents: 480, ma10: 4.80 }).phase, "STAGE2_HOLD", "close exactly on MA10 is not below it");
  eq(OS.planTakeProfit(P, rest, { priceCents: 480, closeCents: 480, ma10: 4.8001 }).phase, "STAGE2_EXIT_MA10", "MA10 keeps 4-decimal precision");
  const BE = OS.planTakeProfit(P, rest, { priceCents: 449, closeCents: 460, ma10: 4.40 });
  eq([BE.phase, BE.sellShares], ["STAGE2_EXIT_BREAKEVEN", 1000], "price back at the break-even stop -> sell the rest");
  eq(OS.planTakeProfit(P, rest, { priceCents: 450, closeCents: 460, ma10: 4.40 }).phase, "STAGE2_HOLD", "one tick above the break-even stop holds");
  const noMa = OS.planTakeProfit(P, rest, { priceCents: 495 });
  eq(noMa.phase, "STAGE2_HOLD", "missing MA10 does not fabricate an exit");
  ok(noMa.dataGaps.indexOf("ma10") !== -1 && noMa.dataGaps.indexOf("close") !== -1, "missing MA10 / close are reported as data gaps");
  linesHave(noMa.lines, "--", "missing MA10 renders --");
  eq(OS.planTakeProfit(P, Object.assign({}, rest, { tpStopCents: 455 }), { priceCents: 455, closeCents: 470, ma10: 4.40 }).phase, "STAGE2_EXIT_BREAKEVEN", "a stored stage-2 stop overrides the recomputed one");

  // unknown data and other pods
  const U = OS.planTakeProfit(P, { code: "688981", name: "中芯国际", shares: null, costCents: null }, { priceCents: 5000 });
  eq([U.phase, U.triggerPriceCents, U.sellShares, U.breakEvenStopCents], ["UNKNOWN", null, null, null], "unknown shares/cost -> nothing computed");
  linesHave(U.lines, "--", "unknown position renders --");
  const NP = OS.planTakeProfit(P, JTL, {});
  eq([NP.phase, NP.triggerPriceCents], ["UNKNOWN", 484], "no price: phase unknown, but the trigger price is still a fact");
  eq(OS.planTakeProfit(P, JTL).phase, "UNKNOWN", "market argument may be omitted");
  eq(OS.planTakeProfit(P, JTL, { priceCents: NaN }).phase, "UNKNOWN", "NaN price is unknown");
  eq(OS.planTakeProfit(P, JTL, { priceCents: -5 }).phase, "UNKNOWN", "negative price is unknown");
  eq(OS.planTakeProfit(P, Object.assign({}, JTL, { shares: 0 }), { priceCents: 484 }).phase, "UNKNOWN", "empty position has no plan");
  eq(OS.planTakeProfit(P, null, { priceCents: 484 }).phase, "UNKNOWN", "null position tolerated");
  const V = OS.planTakeProfit(P, Object.assign({}, JTL, { pod: "VALUE_CRISIS" }), { priceCents: 600 });
  eq([V.governed, V.phase, V.sellShares], [false, "NOT_GOVERNED", null], "value-pod positions are not driven by the swing take-profit");
  linesHave(V.lines, "价值", "value-pod skip is explained");

  // property check: the split is always legal
  for (let n = 100; n <= 3000; n += 100) {
    const r = OS.planTakeProfit(P, { code: "000001", shares: n, cost: 10 }, { priceCents: 1080 });
    ok(r.sellShares + r.keepShares === n && r.sellShares % 100 === 0 && r.sellShares * 2 <= n && r.keepShares >= 100, "main-board split legal at " + n);
    ok((r.sellShares === 0) === (n < 200), "main-board split only impossible for a single lot at " + n);
  }
  for (let n = 200; n <= 1200; n += 37) {
    const r = star(n);
    ok(r.sellShares + r.keepShares === n && (r.sellShares === 0 || r.sellShares >= 200) && r.sellShares * 2 <= n, "STAR split legal at " + n);
  }
}

// ───────────────────────── 8. Hard-stop averaging-down lock + cool-off (GC-14b) ─────────────────────────
function testAddLockAndCoolOff() {
  const P = demoProfile();

  const L1 = OS.evaluateAddLock(P, JTL, { priceCents: 418 });
  eq([L1.governed, L1.evaluable, L1.addLocked, L1.breaches, L1.stopPriceCents, L1.stopBps, L1.pod], [true, true, true, ["PRICE_STOP"], 418, 650, "SWING"], "price at the −6.5% stop (4.18) locks adding");
  has(L1.reason, "4.18", "lock reason cites the stop price");
  has(L1.reason, "补仓", "lock reason says averaging down is locked");
  const L2 = OS.evaluateAddLock(P, JTL, { priceCents: 419 });
  eq([L2.addLocked, L2.breaches], [false, []], "one tick above the stop is not locked");
  eq(OS.evaluateAddLock(P, JTL, { price: 4.0 }).addLocked, true, "far below the stop is locked");
  eq(L2.drawdownBps, -647, "current drawdown reported (4.19 vs 4.48 = −6.47%)");

  const P7 = demoNP({ perTradeStopBps: 700 });
  eq([OS.evaluateAddLock(P7, JTL, { priceCents: 417 }).addLocked, OS.evaluateAddLock(P7, JTL, { priceCents: 416 }).addLocked], [false, true], "−7% profile: stop 4.16");
  eq(OS.evaluateAddLock(P7, JTL, { priceCents: 416 }).stopPriceCents, 416, "−7% stop price");
  const own = Object.assign({}, JTL, { hardStop: 4.30 });
  eq([OS.evaluateAddLock(P, own, { priceCents: 430 }).addLocked, OS.evaluateAddLock(P, own, { priceCents: 431 }).addLocked], [true, false], "a position-level hard stop wins");
  eq(OS.evaluateAddLock(P, own, { priceCents: 430 }).stopSource, "price", "position-level stop source");

  // two consecutive daily closes below 0.98 × MA20
  const two = [{ date: "2026-12-07", close: 4.30, ma20: 4.40 }, { date: "2026-12-08", close: 4.28, ma20: 4.39 }];
  const M1 = OS.evaluateAddLock(P, JTL, { priceCents: 428, days: two });
  eq([M1.addLocked, M1.breaches, M1.ma20Rule.triggered], [true, ["MA20_2D"], true], "two closes under 0.98 × MA20 lock adding even above the price stop");
  has(M1.reason, "MA20", "MA20 lock reason");
  const oneDay = [{ date: "2026-12-07", close: 4.35, ma20: 4.40 }, { date: "2026-12-08", close: 4.28, ma20: 4.39 }];
  eq(OS.evaluateAddLock(P, JTL, { priceCents: 428, days: oneDay }).addLocked, false, "only one close under 0.98 × MA20 does not lock");
  const older = [{ close: 4.20, ma20: 4.40 }, { close: 4.20, ma20: 4.40 }, { close: 4.35, ma20: 4.40 }];
  eq(OS.evaluateAddLock(P, JTL, { priceCents: 435, days: older }).addLocked, false, "only the latest two days count");
  const T = { code: "000001", name: "测试标的甲", shares: 1000, cost: 5 };
  const exact = [{ close: 4.90, ma20: 5.00 }, { close: 4.90, ma20: 5.00 }];
  eq(OS.evaluateAddLock(P, T, { priceCents: 490, days: exact }).addLocked, false, "close exactly at 0.98 × MA20 is not below it");
  const below = [{ close: 4.89, ma20: 5.00 }, { close: 4.89, ma20: 5.00 }];
  eq(OS.evaluateAddLock(P, T, { priceCents: 489, days: below }).addLocked, true, "4.89 < 4.90 twice -> locked");
  const fine = [{ close: 4.90, ma20: 5.0001 }, { close: 4.90, ma20: 5.0001 }];
  eq(OS.evaluateAddLock(P, T, { priceCents: 490, days: fine }).addLocked, true, "MA20 keeps 4-decimal precision");
  const single = OS.evaluateAddLock(P, JTL, { priceCents: 428, days: [{ close: 4.28, ma20: 4.39 }] });
  eq([single.addLocked, single.ma20Rule.evaluable], [false, false], "one day of data cannot prove a two-day break");
  ok(single.dataGaps.indexOf("ma20_2d") !== -1, "insufficient MA20 history is reported");
  const junkDays = OS.evaluateAddLock(P, JTL, { priceCents: 428, days: [{ close: NaN, ma20: 4.4 }, { close: 4.2, ma20: null }] });
  eq([junkDays.addLocked, junkDays.ma20Rule.evaluable], [false, false], "invalid day rows are not usable");
  const both = OS.evaluateAddLock(P, JTL, { priceCents: 410, days: two });
  eq(both.breaches, ["PRICE_STOP", "MA20_2D"], "both breaches reported together");
  const P97 = demoNP({ addLock: { ma20BreakRatioBps: 9700 } });
  eq(OS.evaluateAddLock(P97, T, { priceCents: 489, days: below }).addLocked, false, "MA20 ratio is editable (0.97)");

  // value pod, unknown data, latch
  const V = OS.evaluateAddLock(P, Object.assign({}, JTL, { pod: "VALUE_CRISIS" }), { priceCents: 300 });
  eq([V.governed, V.addLocked, V.breaches], [false, false, []], "VALUE_CRISIS position is not governed by this price stop");
  has(V.reason, "价值", "value-pod skip explained");
  const N = OS.evaluateAddLock(P, JTL, {});
  eq([N.evaluable, N.addLocked], [false, false], "no market data: not evaluable, no lock invented");
  has(N.reason, "--", "no market data renders --");
  eq(OS.evaluateAddLock(P, JTL).evaluable, false, "market argument may be omitted");
  const U = OS.evaluateAddLock(P, { code: "688981", name: "中芯国际", shares: null, costCents: null }, { priceCents: 5000 });
  eq([U.evaluable, U.addLocked, U.stopPriceCents], [false, false, null], "unknown cost: no stop price invented");
  const latched = OS.evaluateAddLock(P, Object.assign({}, JTL, { addLocked: true }), { priceCents: 460 });
  eq([latched.addLocked, latched.latched, latched.breaches], [true, true, []], "a lock already recorded on the position stays until it is cleared");
  eq(L1.latched, false, "fresh breach is not a latch");
  eq(OS.evaluateAddLock(P, null, { priceCents: 100 }).addLocked, false, "null position tolerated");

  // the lock result feeds the order guard
  const guard = OS.evaluateOrder(P, { code: "000002", name: "万科A", price: 4.18, shares: 1000 }, { positions: REAL, realizedPnlCents: 0, lockedCodes: L1.addLocked ? [L1.code] : [] });
  eq(guard.verdict, "block", "locked position cannot be averaged down through the order guard");

  // cool-off after two consecutive losing closes
  const loss = (iso, pnl, extra) => Object.assign({ code: "000001", name: "测试标的甲", closedAt: iso, pnlCents: pnl }, extra || {});
  const two2 = [loss("2026-12-07T06:00:00Z", -52000), loss("2026-12-08T06:30:00Z", -31000)];
  const C1 = OS.evaluateCoolOff(P, two2, "2026-12-08T10:00:00Z");
  eq([C1.active, C1.consecutiveLosses, C1.threshold, C1.hours], [true, 2, 2, 24], "two losing closes in a row -> 24h cool-off");
  eq([C1.coolingOffUntil, C1.remainingMs], ["2026-12-09T06:30:00.000Z", 73800000], "cool-off ends 24h after the second loss");
  has(C1.coolingOffUntilText, "2026-12-09 14:30", "end time shown in Beijing time");
  has(C1.reason, "冷静期", "cool-off reason");
  eq(OS.evaluateCoolOff(P, two2, "2026-12-09T06:30:00.000Z").active, false, "cool-off is over exactly at the end time");
  eq(OS.evaluateCoolOff(P, two2, "2026-12-09T06:29:59.999Z").active, true, "1 ms before the end it is still active");
  eq(OS.evaluateCoolOff(P, two2, "2026-12-10T00:00:00Z").remainingMs, 0, "remaining never goes negative");
  eq(OS.evaluateCoolOff(P, two2, Date.parse("2026-12-08T10:00:00Z")).active, true, "now may be epoch ms");
  eq(OS.evaluateCoolOff(P, two2, new Date("2026-12-08T10:00:00Z")).active, true, "now may be a Date");
  const noNow = OS.evaluateCoolOff(P, two2);
  eq([noNow.active, noNow.coolingOffUntil], [null, "2026-12-09T06:30:00.000Z"], "without a clock the engine reports the end time but does not guess whether it is active");

  const broken = [loss("2026-12-04T06:00:00Z", -52000), loss("2026-12-07T06:00:00Z", 8000), loss("2026-12-08T06:30:00Z", -31000)];
  const C2 = OS.evaluateCoolOff(P, broken, "2026-12-08T10:00:00Z");
  eq([C2.active, C2.consecutiveLosses, C2.coolingOffUntil], [false, 1, null], "a winning close in between resets the streak");
  const flat = [loss("2026-12-07T06:00:00Z", -52000), loss("2026-12-08T05:00:00Z", 0), loss("2026-12-08T06:30:00Z", -31000)];
  eq(OS.evaluateCoolOff(P, flat, "2026-12-08T10:00:00Z").consecutiveLosses, 1, "a break-even close also resets the streak");
  const three = two2.concat([loss("2026-12-08T07:00:00Z", -1000)]);
  eq([OS.evaluateCoolOff(P, three, "2026-12-08T10:00:00Z").consecutiveLosses, OS.evaluateCoolOff(P, three, "2026-12-08T10:00:00Z").coolingOffUntil], [3, "2026-12-09T07:00:00.000Z"], "third loss restarts the 24h from the latest loss");
  eq(OS.evaluateCoolOff(P, two2.slice().reverse(), "2026-12-08T10:00:00Z").coolingOffUntil, "2026-12-09T06:30:00.000Z", "trades are ordered by close time, not by array order");
  const withValue = [loss("2026-12-07T06:00:00Z", -52000), loss("2026-12-08T02:00:00Z", 90000, { pod: "VALUE_CRISIS" }), loss("2026-12-08T06:30:00Z", -31000)];
  eq(OS.evaluateCoolOff(P, withValue, "2026-12-08T10:00:00Z").consecutiveLosses, 2, "value-pod closes neither count nor reset the swing streak");
  const naive = [loss("2026-12-07 14:00", -52000), loss("2026-12-08 14:30", -31000)];
  eq(OS.evaluateCoolOff(P, naive, "2026-12-08T10:00:00Z").coolingOffUntil, "2026-12-09T06:30:00.000Z", "timestamps without a zone are read as Beijing time");
  const dateOnly = [loss("2026-12-07", -52000), loss("2026-12-08", -31000)];
  eq(OS.evaluateCoolOff(P, dateOnly, "2026-12-08T10:00:00Z").coolingOffUntil, "2026-12-09T07:00:00.000Z", "date-only close is taken as the 15:00 Beijing close");
  const junk = [loss("not-a-date", -52000), loss(undefined, -31000), null, loss("2026-12-08T06:30:00Z", NaN), loss("2026-12-08T06:30:00Z", -31000)];
  const CJ = OS.evaluateCoolOff(P, junk, "2026-12-08T10:00:00Z");
  eq([CJ.consecutiveLosses, CJ.active, CJ.ignored], [1, false, 4], "rows without a usable time or P&L are ignored and counted");
  [undefined, null, [], "x"].forEach((v) => {
    const r = OS.evaluateCoolOff(P, v, "2026-12-08T10:00:00Z");
    eq([r.active, r.consecutiveLosses, r.coolingOffUntil], [false, 0, null], "no trades -> no cool-off (" + JSON.stringify(v) + ")");
  });
  const PC = demoNP({ coolOff: { consecutiveLosses: 3, hours: 48 } });
  eq(OS.evaluateCoolOff(PC, two2, "2026-12-08T10:00:00Z").active, false, "editable: 3 losses needed");
  eq(OS.evaluateCoolOff(PC, three, "2026-12-08T10:00:00Z").coolingOffUntil, "2026-12-10T07:00:00.000Z", "editable: 48h");
}

// ───────────────────────── 9. Fee presets (GC-15) ─────────────────────────
function testFees() {
  const P = demoProfile();
  const presets = OS.listFeePresets();
  eq(presets.map((p) => p.id), ["std_2p5", "nego_1p2", "nego_1p0", "etf_0p5"], "preset ids");
  eq(presets.map((p) => p.commRateE8), [25000, 12000, 10000, 5000], "preset rates 万2.5 / 万1.2 / 万1.0 / 万0.5");
  eq(presets.map((p) => p.commRate), [0.00025, 0.00012, 0.0001, 0.00005], "ledger-compatible float rates");
  eq(presets.map((p) => p.minCommCents), [500, 500, 500, 500], "all presets default to the ¥5 minimum");
  eq(presets.map((p) => p.scope), ["STOCK", "STOCK", "STOCK", "ETF"], "preset scopes");
  eq(presets.map((p) => p.rateText), ["万2.5", "万1.2", "万1.0", "万0.5"], "preset rate texts");
  presets.forEach((p) => has(p.label, p.rateText, "preset label names its rate: " + p.id));
  presets[0].minCommCents = 1;
  eq(OS.listFeePresets()[0].minCommCents, 500, "listFeePresets returns copies");
  eq(OS.getFeePreset("nego_1p2").commRateE8, 12000, "getFeePreset");
  eq(OS.getFeePreset("nope"), null, "getFeePreset unknown -> null");
  eq(OS.FEE_PRESETS.length, 4, "FEE_PRESETS constant");

  // where the ¥5 minimum stops binding
  eq(OS.minCommBreakEvenCents("std_2p5"), 2000000, "万2.5: 20,000 元");
  eq(OS.minCommBreakEvenCents("nego_1p2"), 4166667, "万1.2: 41,666.67 元");
  eq(OS.fmtWan(OS.minCommBreakEvenCents("nego_1p2")), "4.17 万", "万1.2 threshold is the spec's 4.17 万元");
  eq(OS.minCommBreakEvenCents("nego_1p0"), 5000000, "万1.0: 50,000 元");
  eq(OS.minCommBreakEvenCents("etf_0p5"), 10000000, "万0.5: 100,000 元");
  eq(OS.minCommBreakEvenCents("nope"), null, "unknown preset -> null");

  // effective rate and extra friction
  const c1 = OS.calcCommission("std_2p5", 262900); // 100 股 × 26.29
  eq([c1.rawCommissionCents, c1.commissionCents, c1.hitMin, c1.extraFrictionCents], [66, 500, true, 434], "2,629 元 at 万2.5: ¥5 minimum, 4.34 元 extra");
  eq([c1.nominalWanText, c1.effectiveWanText, c1.extraFrictionPctText], ["万2.5", "万19.02", "0.165%"], "effective 万19.02 vs nominal 万2.5");
  eq([c1.thresholdCents, c1.belowThreshold], [2000000, true], "order is under the 20,000 元 line");
  ["2,629.00", "5.00", "万19.02", "20,000.00", "4.34", "0.165%"].forEach((n) => has(c1.hint, n, "small-order hint shows " + n));
  const c2 = OS.calcCommission("std_2p5", 8000000);
  eq([c2.commissionCents, c2.hitMin, c2.extraFrictionCents, c2.effectiveWanText, c2.belowThreshold], [2000, false, 0, "万2.5", false], "80,000 元 at 万2.5 = 20 元, no friction");
  eq(OS.calcCommission("nego_1p2", 8000000).commissionCents, 960, "80,000 元 at 万1.2 = 9.60 元");
  eq(OS.calcCommission("nego_1p0", 8000000).commissionCents, 800, "80,000 元 at 万1.0 = 8.00 元");
  const c3 = OS.calcCommission("etf_0p5", 8000000);
  eq([c3.rawCommissionCents, c3.commissionCents, c3.hitMin, c3.extraFrictionCents], [400, 500, true, 100], "80,000 元 ETF at 万0.5 still pays the ¥5 minimum");
  const at = OS.calcCommission("nego_1p2", 4166667);
  eq([at.commissionCents, at.hitMin, at.extraFrictionCents, at.belowThreshold], [500, false, 0, false], "at 41,666.67 元 the minimum stops binding for 万1.2");
  const under = OS.calcCommission("nego_1p2", 4000000);
  eq([under.rawCommissionCents, under.commissionCents, under.hitMin, under.extraFrictionCents], [480, 500, true, 20], "40,000 元 at 万1.2 pays 0.20 元 extra");
  eq(OS.calcCommission("std_2p5", 2000000).hitMin, false, "exactly 20,000 元 at 万2.5 does not hit the minimum");
  eq(OS.calcCommission("std_2p5", 1999999).belowThreshold, true, "one cent under the line is below it");
  [0, -1, NaN, null, undefined, "x", 1.5e15].forEach((v) => {
    const r = OS.calcCommission("std_2p5", v);
    eq([r.commissionCents, r.hitMin, r.effectiveWanText, r.extraFrictionCents], [null, false, "--", null], "invalid amount gives no number: " + String(v));
  });
  eq(OS.calcCommission("nope", 100000), null, "unknown preset -> null");
  eq(OS.calcCommission(OS.getFeePreset("std_2p5"), 262900).commissionCents, 500, "a preset object is accepted too");

  // commission agrees with the ledger to the cent
  const amounts = [1, 99, 100, 44800, 262900, 788700, 896000, 1999999, 2000000, 2000001, 4166666, 4166667, 5000000, 9999999, 10000000, 12345678, 51000000, 987654321];
  OS.listFeePresets().forEach((preset) => {
    amounts.forEach((amt) => {
      const mine = OS.calcCommission(preset.id, amt);
      const theirs = Ledger.calcAshareFeesCents({ side: "BUY", code: "000333", priceCents: amt, shares: 1, commRate: preset.commRate, minCommCents: preset.minCommCents });
      ok(mine.commissionCents === theirs.commissionCents && mine.hitMin === theirs.hitMin5, "commission matches ledger: " + preset.id + " @ " + amt);
    });
  });

  // editable minimum (e.g. 免五 ETF)
  const PE = demoNP({ feeOverrides: { etf_0p5: { minCommCents: 0 }, nego_1p0: { commRateE8: 8540 } } });
  const etf0 = OS.getFeePreset("etf_0p5", PE);
  eq([etf0.minCommCents, etf0.commRateE8], [0, 5000], "minCommCents override applied");
  eq(OS.minCommBreakEvenCents(etf0), 0, "no minimum -> no threshold");
  eq([OS.calcCommission(etf0, 100000).commissionCents, OS.calcCommission(etf0, 100000).hitMin], [5, false], "免五: 1,000 元 at 万0.5 = 0.05 元");
  eq(OS.getFeePreset("nego_1p0", PE).rateText, "万0.854", "edited rate is reflected in the text");
  eq(OS.listFeePresets(PE).map((p) => p.minCommCents), [500, 500, 500, 0], "listFeePresets(profile) applies overrides");
  eq(OS.getFeePreset("etf_0p5", demoNP({ feeOverrides: { etf_0p5: { minCommCents: -5, commRateE8: NaN } } })).minCommCents, 500, "invalid overrides ignored");
  eq(OS.getFeePreset("etf_0p5").minCommCents, 500, "overrides never leak into the built-in presets");

  // preset switching
  const PN = OS.applyFeePreset(P, "nego_1p0");
  eq([PN.feePresetId, P.feePresetId], ["nego_1p0", "std_2p5"], "applyFeePreset switches the stock preset without mutating");
  const PEtf = OS.applyFeePreset(PN, "etf_0p5");
  eq([PEtf.feePresetId, PEtf.etfFeePresetId], ["nego_1p0", "etf_0p5"], "an ETF preset is stored separately from the stock preset");
  eq(OS.applyFeePreset(P, "nope"), P, "unknown preset leaves the profile unchanged");
  eq(OS.resolveFeeConfig(P, "000333"), { presetId: "std_2p5", commRate: 0.00025, waiveMin5: false, minCommCents: 500 }, "ledger-shaped fee config for a stock");
  eq(OS.resolveFeeConfig(P, "511990").presetId, "std_2p5", "ETF follows the stock preset until an ETF preset is chosen");
  eq(OS.resolveFeeConfig(PEtf, "511990").presetId, "etf_0p5", "ETF preset used for ETF codes");
  eq(OS.resolveFeeConfig(PEtf, "000333").presetId, "nego_1p0", "stock preset used for stock codes");
  eq(OS.resolveFeeConfig(PE, "000333").minCommCents, 500, "stock fee config unaffected by the ETF override");

  // full round trip (commission + stamp duty + transfer fee) through the ledger
  const rtX = OS.calcRoundTripCost("std_2p5", { code: "000333", name: "美的集团", priceCents: 2629, shares: 300 });
  eq([rtX.buyFeeCents, rtX.sellFeeCents, rtX.totalCents, rtX.source, rtX.complete], [500, 894, 1394, "ledger", true], "美的集团 300 股 round trip 13.94 元");
  eq(rtX.costBps, 18, "round trip costs 0.18% of the position");
  const rtJ = OS.calcRoundTripCost("std_2p5", { code: "000002", name: "万科A", price: 4.48, shares: 2000 });
  eq([rtJ.buyFeeCents, rtJ.sellFeeCents, rtJ.totalCents], [500, 948, 1448], "万科A 2,000 股 round trip 14.48 元");
  const rtSh = OS.calcRoundTripCost("std_2p5", { code: "600000", priceCents: 1000, shares: 1000 });
  eq([rtSh.buyFeeCents, rtSh.sellFeeCents, rtSh.totalCents], [510, 1010, 1520], "Shanghai stock adds the transfer fee on both sides");
  eq(rtSh.breakdown.sell, { commissionCents: 500, stampDutyCents: 500, transferFeeCents: 10 }, "sell-side breakdown");
  const rtBig = OS.calcRoundTripCost("nego_1p0", { code: "000333", priceCents: 1000, shares: 8000 });
  eq([rtBig.buyFeeCents, rtBig.sellFeeCents, rtBig.totalCents], [800, 4800, 5600], "80,000 元 at 万1.0");
  eq(OS.calcRoundTripCost("std_2p5", { code: "000333", priceCents: 1000, shares: 8000, sellPriceCents: 1080 }).sellFeeCents, 2160 + 4320, "sell leg may use its own price");
  eq(OS.calcRoundTripCost("etf_0p5", { code: "511990", priceCents: 10000, shares: 1000 }).totalCents, 1000, "ETF round trip: commission only, no stamp duty");
  eq(OS.calcRoundTripCost("std_2p5", { code: "000333", priceCents: 0, shares: 100 }), null, "invalid order -> null");
  eq(OS.calcRoundTripCost("nope", { code: "000333", priceCents: 1000, shares: 100 }), null, "unknown preset -> null");

  // side-by-side comparison
  const cmpSmall = OS.compareFeePresets({ code: "000333", name: "美的集团", priceCents: 2629, shares: 300 }, P);
  eq([cmpSmall.amountCents, cmpSmall.baselineId, cmpSmall.isEtf], [788700, "std_2p5", false], "comparison header");
  eq(cmpSmall.rows.map((r) => r.presetId), ["std_2p5", "nego_1p2", "nego_1p0", "etf_0p5"], "comparison rows in preset order");
  eq(cmpSmall.rows.map((r) => r.commissionCents), [500, 500, 500, 500], "7,887 元: every preset is stuck on the ¥5 minimum");
  eq(cmpSmall.rows.map((r) => r.savingVsBaselineCents), [0, 0, 0, 0], "so a lower rate saves nothing on a small order");
  eq(cmpSmall.rows.map((r) => r.applicable), [true, true, true, false], "ETF preset is not applicable to a stock order");
  eq(cmpSmall.rows.map((r) => r.isCurrent), [true, false, false, false], "current preset marked");
  eq(cmpSmall.rows[0].roundTripCents, 1394, "comparison carries the round-trip cost");
  linesHave(cmpSmall.lines, "5.00", "small-order comparison explains the minimum");
  const cmpBig = OS.compareFeePresets({ code: "000333", priceCents: 1000, shares: 8000 }, OS.applyFeePreset(P, "nego_1p2"));
  eq(cmpBig.rows.map((r) => r.commissionCents), [2000, 960, 800, 500], "80,000 元: 20.00 / 9.60 / 8.00");
  eq(cmpBig.rows.map((r) => r.savingVsBaselineCents).slice(0, 3), [0, 1040, 1200], "saving per side vs 万2.5");
  eq(cmpBig.rows.map((r) => r.roundTripCents).slice(0, 3), [8000, 5920, 5600], "round trip 80.00 / 59.20 / 56.00");
  eq(cmpBig.rows.map((r) => r.isCurrent), [false, true, false, false], "current preset follows the profile");
  eq(cmpBig.rows.map((r) => r.belowThreshold), [false, false, false, true], "threshold flags per preset");
  const cmpEtf = OS.compareFeePresets({ code: "511990", priceCents: 10000, shares: 1000 }, P);
  eq([cmpEtf.isEtf, cmpEtf.rows[3].applicable, cmpEtf.rows[3].commissionCents, cmpEtf.rows[3].hitMin], [true, true, 500, false], "ETF order: 100,000 元 at 万0.5 = 5.00 元 exactly");
  eq(cmpEtf.rows[3].roundTripCents, 1000, "ETF round trip in the comparison");
  const cmpAmt = OS.compareFeePresets({ amountCents: 4166667 });
  eq([cmpAmt.rows.map((r) => r.hitMin), cmpAmt.rows.map((r) => r.applicable)], [[false, false, true, true], [null, null, null, null]], "amount-only comparison; applicability unknown without a code");
  eq(cmpAmt.rows[0].roundTripCents, null, "no round trip without price and shares");
  eq(OS.compareFeePresets({ amountCents: 0 }).rows.map((r) => r.commissionCents), [null, null, null, null], "invalid amount -> no numbers");
  eq(OS.compareFeePresets(null).rows.length, 4, "null order tolerated");
}

// ───────────────────────── 10. Pre-order checklist (GC-24) & elder reminders (GC-13) ─────────────────────────
function testChecklistAndElder() {
  const P = demoProfile();
  const ctx = { positions: REAL, realizedPnlCents: 0 };

  const CL = OS.buildPreOrderChecklist(P, { code: "000001", name: "测试标的甲", price: 10, shares: 6000 }, ctx);
  eq(CL.cooldownSeconds, 15, "15-second calm check");
  eq(CL.requireAllChecked, true, "all items must be ticked");
  ok(CL.items.length >= 5 && CL.items.length <= 8, "a short checklist (5~8 items)");
  ok(CL.items.every((it) => typeof it.id === "string" && it.id && typeof it.text === "string" && it.text.length > 4), "items carry id and text");
  eq(new Set(CL.items.map((it) => it.id)).size, CL.items.length, "item ids are unique");
  const all = CL.items.map((it) => it.text).join("\n");
  ["9.35", "3,900.00", "60,000.00", "6.5%"].forEach((n) => has(all, n, "checklist is specific: " + n));
  eq([CL.verdict, CL.blocked], ["pass", false], "checklist carries the guard verdict");
  const CLB = OS.buildPreOrderChecklist(P, { code: "000001", price: 10, shares: 10000, stopPct: 16 }, ctx);
  eq([CLB.verdict, CLB.blocked, CLB.cooldownSeconds], ["block", true, 15], "blocked order is flagged on the checklist");
  const CLG = OS.buildPreOrderChecklist(P);
  eq([CLG.cooldownSeconds, CLG.verdict, CLG.blocked], [15, null, false], "generic checklist without an order");
  has(CLG.items.map((it) => it.text).join("\n"), "--", "generic checklist renders unknown numbers as --");
  eq(CLG.items.map((it) => it.id), CL.items.map((it) => it.id), "same items with or without an order");
  eq(OS.buildPreOrderChecklist(demoNP({ preOrderCooldownSeconds: 30 })).cooldownSeconds, 30, "cool-down seconds are editable");
  eq(OS.buildPreOrderChecklist(demoNP({ preOrderCooldownSeconds: -1 })).cooldownSeconds, 15, "invalid cool-down -> 15");
  ok(typeof CL.title === "string" && CL.title.indexOf("15") !== -1, "title names the 15 seconds");

  // elder reminders: only for elderSync accounts
  const F = demoFamily();
  const item = { position: { code: "000001", name: "测试标的甲", shares: 1000, cost: 10 }, market: { priceCents: 1080 } };
  eq(OS.buildElderReminders(P, [item]), [], "master account does not feed the elder view");
  const def = OS.buildElderReminders(F);
  eq(def.length, 1, "family account: one reminder for the watched 688981");
  eq([def[0].code, def[0].kind], ["688981", "INFO"], "688981 reminder is informational");
  has(def[0].text, "--", "unknown shares/cost render as --");
  has(def[0].text, "中芯国际", "reminder names the stock");
  ok(!/\d+\.\d\d 元/.test(def[0].text), "no price level is invented for 688981");
  const tp = OS.buildElderReminders(F, [item]);
  eq([tp.length, tp[0].kind], [1, "TAKE_PROFIT"], "take-profit reminder for the elder view");
  ["测试标的甲", "500", "10.80"].forEach((n) => has(tp[0].text, n, "elder take-profit text shows " + n));
  const sl = OS.buildElderReminders(F, [{ position: item.position, market: { priceCents: 930 } }]);
  eq([sl.length, sl[0].kind], [1, "STOP_LOSS"], "stop reminder for the elder view");
  has(sl[0].text, "9.35", "elder stop text shows the stop price");
  has(sl[0].text, "补仓", "elder stop text says not to average down");
  eq(OS.buildElderReminders(F, [{ position: item.position, market: { priceCents: 1000 } }]), [], "nothing to say when no level is touched");
  ok(tp[0].text.length <= 80 && typeof tp[0].speak === "string" && tp[0].speak.length > 0, "elder text is short and has a spoken form");
  eq(OS.buildElderReminders(F, "junk").length, 1, "junk items fall back to the watch list");
}

// ───────────────────────── 11. Graceful degradation without LanShuLedger ─────────────────────────
function testWithoutLedger() {
  const sandbox = {};
  vm.runInNewContext(SRC, sandbox, { filename: "account_risk_os.js" });
  const Bare = sandbox.GuanChaoAccountOS;
  ok(Bare && Bare.VERSION === "4.1.0", "browser-style load registers the global without module/require");
  ok(sandbox.LanShuLedger === undefined, "sandbox really has no ledger");
  eq(Bare.createDefaultProfile(), OS.createDefaultProfile(), "same shipped default profile with or without the ledger");
  const P = Bare.normalizeProfile(demoProfile());
  eq(P, demoProfile(), "the demo profile normalises identically without the ledger");
  eq(Bare.classifyBoard("688981"), "STAR", "board classification works without the ledger");
  eq([Bare.roundDownToLot("688981", 199), Bare.roundDownToLot("000002", 2599)], [0, 2500], "lot rules work without the ledger");
  eq(Bare.getBoardInfo("511990").isEtf, true, "ETF detection works without the ledger");
  const B = Bare.computeRiskBudget(P, { positions: clone(REAL), realizedPnlCents: 0 });
  eq([B.inflightExposureCents, B.remainingCents], [111300, 1488700], "risk budget identical without the ledger");
  eq(Bare.evaluateOrder(P, { code: "000001", price: 10, shares: 10000, stopPct: 16 }, { positions: clone(REAL), realizedPnlCents: 0 }).verdict, "block", "order guard works without the ledger");
  const S1 = Bare.planTakeProfit(P, clone(JTL), { priceCents: 484 });
  eq([S1.phase, S1.sellShares, S1.breakEvenStopCents, S1.breakEvenSource], ["STAGE1_SELL_HALF", 1000, 448, "cost"], "take-profit falls back to bare cost as break-even");
  linesHave(S1.lines, "未含", "the fallback says fees are not included");
  const rt = Bare.calcRoundTripCost("std_2p5", { code: "000333", priceCents: 2629, shares: 300 });
  eq([rt.totalCents, rt.source, rt.complete], [1000, "commission_only", false], "round trip degrades to commission only and says so");
  eq(Bare.calcCommission("std_2p5", 262900).commissionCents, 500, "commission math needs no ledger");
  eq(Bare.compareFeePresets({ code: "000333", priceCents: 2629, shares: 300 }, P).rows[0].commissionCents, 500, "comparison works without the ledger");

  sandbox.LanShuLedger = Ledger;
  const S2 = Bare.planTakeProfit(P, clone(JTL), { priceCents: 484 });
  eq([S2.breakEvenStopCents, S2.breakEvenSource], [449, "ledger"], "ledger is picked up lazily once the script has loaded");
  eq(Bare.calcRoundTripCost("std_2p5", { code: "000333", priceCents: 2629, shares: 300 }).totalCents, 1394, "full round trip once the ledger is present");
}

// ───────────────────────── 12. Determinism, immutability, wording ─────────────────────────
function collectStrings(value, out) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === "object") Object.keys(value).forEach((k) => collectStrings(value[k], out));
  return out;
}

function testDeterminismAndWording() {
  const P = deepFreeze(demoProfile());
  const F = deepFreeze(demoFamily());
  const positions = deepFreeze(clone(REAL));
  const D = weekdays("2026-11-02", 20);
  const order = deepFreeze({ code: "000001", name: "测试标的甲", price: 10, shares: 10000, stopPct: 16 });
  const days = deepFreeze([{ date: "2026-12-07", close: 4.30, ma20: 4.40 }, { date: "2026-12-08", close: 4.28, ma20: 4.39 }]);
  const trades = deepFreeze([
    { code: "000001", closedAt: "2026-12-07T06:00:00Z", pnlCents: -52000 },
    { code: "000002", closedAt: "2026-12-08T06:30:00Z", pnlCents: -31000 }
  ]);
  const snapshots = deepFreeze(snaps(D.slice(0, 7), 50500000));

  // frozen inputs: any mutation would throw in strict mode
  const run = () => ({
    budget: OS.computeRiskBudget(P, { positions: positions, realizedPnlCents: -900000 }),
    budgetFamily: OS.computeRiskBudget(F, { positions: F.watch }),
    order: OS.evaluateOrder(P, order, { positions: positions, realizedPnlCents: 0 }),
    orderOk: OS.evaluateOrder(P, { code: "000001", price: 10, shares: 6000 }, { positions: positions, realizedPnlCents: 0 }),
    orderFused: OS.evaluateOrder(P, order, { positions: positions, realizedPnlCents: -1600000 }),
    floor: OS.computeFloorPlan(OS.registerFloorHolding(P, { code: "511990", lockedCents: 44000000 })),
    star: OS.computeStarQualification(P, snapshots),
    starEmpty: OS.computeStarQualification(P, []),
    tpWatch: OS.planTakeProfit(P, positions[0], { priceCents: 450 }),
    tpStage1: OS.planTakeProfit(P, positions[1], { priceCents: 2840 }),
    tpStage2: OS.planTakeProfit(P, Object.assign({}, positions[0], { tpStage1Done: true }), { priceCents: 470 }),
    tpUnknown: OS.planTakeProfit(F, F.watch[0], {}),
    lock: OS.evaluateAddLock(P, positions[0], { priceCents: 410, days: days }),
    lockNone: OS.evaluateAddLock(P, positions[0], {}),
    cool: OS.evaluateCoolOff(P, trades, "2026-12-08T10:00:00Z"),
    fees: OS.compareFeePresets({ code: "000333", priceCents: 2629, shares: 300 }, P),
    comm: OS.calcCommission("std_2p5", 262900),
    checklist: OS.buildPreOrderChecklist(P, order, { positions: positions, realizedPnlCents: 0 }),
    checklistGeneric: OS.buildPreOrderChecklist(P),
    elder: OS.buildElderReminders(F),
    perms: OS.listBoardPermissions(P),
    signals: OS.annotateSignals(P, [{ code: "688981", name: "中芯国际" }]),
    accounts: OS.listAccounts(),
    presets: OS.listFeePresets(P)
  });
  const first = run();
  const second = run();
  eq(second, first, "every engine output is deterministic for identical input");

  const strings = collectStrings(first, []);
  ok(strings.length > 150, "the engine explains itself (" + strings.length + " strings collected)");
  strings.forEach((s) => {
    ok(!/NaN|undefined|Infinity|\bnull\b|\[object/.test(s), "no leaked placeholder in: " + s);
    ok(!/必涨|稳赚|躺赢|包赚|暴富|稳赢|无风险/.test(s), "no profit promise in: " + s);
  });
  const chinese = strings.filter((s) => /[一-鿿]/.test(s));
  ok(chinese.length > 100, "user-facing strings are Chinese (" + chinese.length + ")");
  ok(chinese.every((s) => !/[!！]{2,}|🚀|💰|🔥/.test(s)), "no hype punctuation or emoji");
}

function main() {
  testModuleShape();
  testNumberHelpers();
  testAccountsAndProfile();
  testBoardsAndPermissions();
  testRiskBudget();
  testOrderGuard();
  testFloorAndStarQualification();
  testTakeProfit();
  testAddLockAndCoolOff();
  testFees();
  testChecklistAndElder();
  testWithoutLedger();
  testDeterminismAndWording();
  console.log("=== ACCOUNT RISK OS SUITE PASSED: " + passed + " assertions ===");
}

try {
  main();
} catch (e) {
  console.error(e);
  process.exit(1);
}
