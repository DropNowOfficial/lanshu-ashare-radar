#!/usr/bin/env node
"use strict";
// 回归套件只要求"不低于本套件对应版本"，避免每次发版都要回头改白名单。
function verAtLeast(v, min) {
  const a = String(v || "").split(".").map(Number), b = String(min).split(".").map(Number);
  if (a.length !== 3 || a.some((n) => !Number.isInteger(n))) return false;
  for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; }
  return true;
}
/* 澜枢 A 股波段雷达 v3.4.0 全量自动化端到端压测套件
 * 覆盖：
 * 1. worker.js === _worker.js 字节级一致性与 VERSION = 3.4.0 契约；
 * 2. 2026-12-09 全池 57 股真实前复权日线（零 v:0 空心K线，30申万一级行业全覆盖，新增海光/寒武纪/中科曙光/金山办公/中国软件/日出东方）；
 * 3. 收束统一波段状态机（消除技术6/6与新闻面左右互搏，如 688981 统一降级观察）；
 * 4. 记忆持仓 100 股整手精确买卖与加减仓成数提醒（演示仓位：冲高单边回落守 0.98×MA20 不盲补 + 反抽减仓；到第一压力带按整手减约三成）；
 * 5. 中美官方透明情绪公式（A股四维交易所公式权重和=100% + 美股三大情绪 CNN F&G 31 / AAII 42.7% / Cboe PCR 0.92 & NAAIM 48.6）；
 * 6. GitHub 8大开源因子时序引擎 + K-NN 历史相似形态无未来函数匹配（11日禁运 + T+1锁仓 + 0.30%摩擦）+ 三道防过拟合红绿灯；
 * 7. UI/CSS 双主题（典藏纸本/夜读墨本）零未定义变量、零白底浅字硬编码、100%缩放全高滚动容器与三处全高/全宽拖拽分隔条。
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;

function ok(cond, msg) {
  if (!cond) {
    throw new Error("V3.4.0 ASSERTION FAILED: " + msg);
  }
  passed++;
}

async function run() {
  // Round 1: Tri-Target Source & Worker Byte Identity
  const ver = fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim();
  ok(verAtLeast(ver, "3.4.0"), `VERSION must be >= 3.4.0, got ${ver}`);

  const workerA = fs.readFileSync(path.join(ROOT, "worker.js"), "utf8");
  const workerB = fs.readFileSync(path.join(ROOT, "_worker.js"), "utf8");
  ok(workerA === workerB, "worker.js and _worker.js MUST be 100% byte-identical so workers.dev and pages.dev never diverge");
  ok(workerA.includes(`const VERSION = "${ver}";`), "worker.js VERSION constant matches VERSION file");

  // Round 2: Full 57-Stock 2026-12-09 Real OHLCV Dataset Integrity
  const ctx = {
    window: {},
    document: { readyState: "loading", addEventListener: () => {}, getElementById: () => null },
    setTimeout: () => {},
    setInterval: () => {}
  };
  ctx.globalThis = ctx.window;
  ctx.window.document = ctx.document;
  vm.createContext(ctx);

  [
    "data/radar_meta_a.js",
    "data/radar_meta_b.js",
    "data/radar_bars_1.js",
    "data/radar_bars_2.js",
    "data/radar_bars_3.js",
    "data/radar_bars_4.js",
    "data/radar_v340_a.js",
    "data/radar_v340_b.js",
    "data/radar_v340_c.js",
    "assets/macro_auction_engine.js",
    "assets/regime_advisor.js",
    "assets/swing_quant_engine.js"
  ].forEach((rel) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), ctx);
  });

  const ds = ctx.window.RAW_DATASET;
  const SQ = ctx.window.SwingQuantEngine;
  const RA = ctx.window.LanShuRegimeAdvisor;
  const MAE = ctx.window.MacroAuctionEngine;

  ok(SQ && verAtLeast(SQ.VERSION, "3.4.0"), "SwingQuantEngine v3.4.0 loaded");
  ok(RA && verAtLeast(RA.version, "3.4.0"), "LanShuRegimeAdvisor v3.4.0 loaded");
  ok(MAE && verAtLeast(MAE.VERSION, "3.4.0"), "MacroAuctionEngine v3.4.0 loaded");
  ok(ds.watchlist.length === 57, `Expanded watchlist has 57 stocks (51 + 6 theme leaders), got ${ds.watchlist.length}`);
  ok(ds.sse_latest.date === "2026-12-09" && ds.sse_latest.close === 3635.07, "SSE baseline updated to 2026-12-09 3635.07");

  const swSet = new Set(ds.watchlist.map((w) => w.sw_industry));
  ok(swSet.size === 30, `All 30 Shenwan industries preserved, got ${swSet.size}`);

  ["688041", "688256", "603019", "688111", "600536", "603366"].forEach((code) => {
    const w = ds.watchlist.find((x) => x.code === code);
    const bars = ds.stock_bars[code];
    ok(w && Array.isArray(bars) && bars.length >= 100, `New theme stock ${code} has >=100 real daily bars`);
    ok(bars[bars.length - 1].d === "2026-12-09", `Stock ${code} bars end at 2026-12-09`);
  });

  // Assert zero v:0 stub bars across all 56 tradable stocks
  ds.watchlist.forEach((w) => {
    if (w.code === "688121") return;
    const bars = ds.stock_bars[w.code];
    ok(Array.isArray(bars) && bars.length >= 100, `${w.code} has >=100 daily bars`);
    bars.forEach((b) => {
      ok(b.v > 0 && Number.isFinite(b.o) && Number.isFinite(b.h) && Number.isFinite(b.l) && Number.isFinite(b.c), `${w.code} bar ${b.d} has positive real volume & finite OHLC`);
      ok(b.h >= Math.max(b.o, b.c) - 1e-4 && b.l <= Math.min(b.o, b.c) + 1e-4, `${w.code} bar ${b.d} OHLC envelope valid`);
    });
  });

  // Round 3: Unified Swing State Machine & Exact Lot-Sized Position Alerts (Zero Contradiction)
  const holdJtl = { code: "002081", shares: 1000, availableShares: 1000, cost: 4.5 };
  const holdXj = { code: "000400", shares: 600, availableShares: 600, cost: 26 };

  const planJtl = SQ.computeUnifiedSwingPlan(ds.watchlist.find((w) => w.code === "002081"), ds.stock_bars["002081"], holdJtl, RA.STOCK_ADVISORY["002081"]);
  ok(planJtl.px === 4.42 && planJtl.ret1 === -4.54, `demo A 12-09 close 4.42 (-4.54%), got ${planJtl.px}`);
  ok(planJtl.state === "ROLLOVER_DEFENSE", `demo A must detect post-spike single-sided rollover defense, got ${planJtl.state}`);
  ok(planJtl.hardStop === 4.39, `demo A hard stop = 4.39 (0.98*MA20), got ${planJtl.hardStop}`);
  ok(planJtl.trimLots >= 300 && planJtl.trimLots <= 400 && planJtl.trimLots % 100 === 0 && planJtl.trimRatioPct >= 30 && planJtl.trimRatioPct <= 40, `rollover rebound trim on 1,000 shares must be 300~400 shares (3~4成) in whole lots, got ${planJtl.trimLots} (${planJtl.trimRatioPct}%)`);
  ok(planJtl.actionHeadline.includes("切勿盲目摊平补仓"), "demo A warns against blind averaging down on rollover day");

  const planXj = SQ.computeUnifiedSwingPlan(ds.watchlist.find((w) => w.code === "000400"), ds.stock_bars["000400"], holdXj, RA.STOCK_ADVISORY["000400"]);
  ok(planXj.px === 26.25 && planXj.ret1 === 0.31, `demo B 12-09 close 26.25 (+0.31%), got ${planXj.px}`);
  ok(planXj.t1TrimLow >= 26.45 && planXj.t1TrimLow <= 26.65 && planXj.t1TrimHigh >= 26.75 && planXj.t1TrimHigh <= 26.95, `demo B T1 upper trim band must cover ~26.5-26.85, got ${planXj.t1TrimLow}~${planXj.t1TrimHigh}`);
  ok(planXj.trimLots === 200 && planXj.trimRatioPct >= 30 && planXj.trimRatioPct <= 35, `600 shares at the first resistance band must trim 200 shares (~3成), got ${planXj.trimLots}`);

  // Non-contradiction check across all 56 tradable stocks
  ds.watchlist.forEach((w) => {
    if (w.code === "688121") return;
    const adv = RA.STOCK_ADVISORY[w.code];
    const plan = SQ.computeUnifiedSwingPlan(w, ds.stock_bars[w.code], null, adv);
    ok(plan.hardStop > 0 && plan.buyLow <= plan.buyHigh && plan.t1TrimLow <= plan.t1TrimHigh, `${w.code} channel price zones monotonic`);
    if (adv && adv.level === "danger") {
      ok(plan.state === "VETO_TRAP" || plan.state === "STOP_BREACH", `Danger stock ${w.code} must never emit buy state`);
    }
    if (adv && adv.level === "warn") {
      ok(plan.state !== "DIP_BUY", `Warn/divergent stock ${w.code} (e.g. 688981) must be downgraded from DIP_BUY`);
    }
  });

  // Round 4: Theme Rotation Matrix (Huawei GPU / HarmonyOS Windows Replacement / Clan Name Filter)
  const matrix = SQ.computeThemeRotationMatrix(ds.watchlist, ds.stock_bars, { "002081": holdJtl, "000400": holdXj }, RA.STOCK_ADVISORY);
  ok(matrix.length === 4, "4 major theme rotation baskets computed");
  const hw = matrix.find((m) => m.id === "huawei_gpu");
  const hm = matrix.find((m) => m.id === "harmony_xinchuang");
  const cl = matrix.find((m) => m.id === "clan_name_theme");
  ok(hw && hw.members.some((x) => x.code === "688041") && hw.members.some((x) => x.code === "688256"), "Huawei/GPU replacement theme tracks 688041 & 688256");
  ok(hm && hm.members.find((x) => x.code === "688111").verdictTier === "buy" && hm.members.find((x) => x.code === "603232").verdictTier === "trap", "Harmony/Windows replacement distinguishes 688111 dip-buy from 603232 +55% bias trap");
  ok(cl && cl.members.find((x) => x.code === "603366").verdictTier === "trap" && cl.members.find((x) => x.code === "002078").verdictTier !== "trap", "Clan theme distinguishes regulatory-warned 603366 from fundamental 002078");

  // Round 5: Transparent Official CN Sentiment + US Famous Big-3 Sentiment
  const cnSent = SQ.computeOfficialCnSentiment();
  ok(cnSent.score >= 0 && cnSent.score <= 100 && cnSent.pillars.length === 4, "Official CN 4-pillar sentiment valid");
  const weightSum = cnSent.pillars.reduce((acc, p) => acc + parseInt(p.weight, 10), 0);
  ok(weightSum === 100, `CN sentiment pillar weights sum to 100%, got ${weightSum}%`);
  const us = SQ.US_FAMOUS_SENTIMENT;
  ok(us.cnnFearGreed.score === 31 && us.cnnFearGreed.url.startsWith("https://www.cnn.com/"), "CNN Fear & Greed verified 31/100");
  ok(Math.abs(us.aaiiSurvey.bullishPct + us.aaiiSurvey.neutralPct + us.aaiiSurvey.bearishPct - 100) < 0.15, "AAII Bull+Neutral+Bear sums to 100%");
  ok(us.cboePcrAndNaaim.totalPcr === 0.92 && us.cboePcrAndNaaim.equityPcr === 0.61 && us.cboePcrAndNaaim.naaimLatest === 48.6, "Cboe PCR & NAAIM verified");

  // Round 6: GitHub 8 Open-Source Factors + K-NN Historical Matcher + Anti-Overfitting Gates
  ok(SQ.GITHUB_FACTOR_DEFS.length === 8, "8 orthogonal GitHub open-source factors registered");
  ds.watchlist.forEach((w) => {
    if (w.code === "688121") return;
    const f = SQ.computeStockFactors(ds.stock_bars[w.code]);
    ok(f !== null, `Factors computed for ${w.code}`);
    SQ.GITHUB_FACTOR_DEFS.forEach((def) => {
      ok(Number.isFinite(f[def.id]), `Factor ${def.id} finite on ${w.code}: ${f[def.id]}`);
    });
  });

  // Verify strict 11-day horizon embargo (zero future leak)
  const knn400 = SQ.matchHistoricalAnalogs(ds, "000400", { maxDist: 0.85, topK: 40 });
  ok(knn400.ok && knn400.poolTotalSamples > 4500 && knn400.matchedCount >= 15, "K-NN searches >4500 embargoed historical episodes");
  knn400.topAnalogs.forEach((a) => {
    ok(a.date < "2026-11-25", `11-trading-day embargo strictly enforced on analog date ${a.date}`);
  });

  // Verify Preset 1 vs Preset 4 (anti-overfitting gate must flag 6-condition overfit demo RED)
  const scanGood = SQ.scanCustomFactorCombo(ds, SQ.FACTOR_COMBO_PRESETS[0].rules, 1);
  ok(scanGood.historicalCount >= 50 && scanGood.horizonStats[5].winRate > 55, `Preset 1 empirical 5d win rate >55% (${scanGood.horizonStats[5].winRate}%)`);
  const scanOverfit = SQ.scanCustomFactorCombo(ds, SQ.FACTOR_COMBO_PRESETS[3].rules, 8);
  ok(scanOverfit.overfit.overall === "red", "6-condition stacked overfit preset MUST trigger RED anti-overfitting gate");

  // Round 7: CSS Dual-Theme, Scroll & Resizer Structural Audit
  const css = fs.readFileSync(path.join(ROOT, "assets/terminal.css"), "utf8");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  ok(!css.includes("var(--surface") && !css.includes("var(--border") && !css.includes("var(--muted"), "Zero undefined --surface/--border/--muted CSS variables remain");
  ok(css.includes(".v330-wrap, .v340-scroll-pane") && css.includes("overflow-y: auto") && css.includes("min-height: 0"), "Center view panels have flex:1; min-height:0; overflow-y:auto for 100% zoom scrolling");
  ["resizerLeft", "resizerRight", "resizerDock", "viewThemes", "viewQuantLab", "v340SentimentSection", "rUnifiedSwingPlanBox"].forEach((id) => {
    ok(html.includes(`id="${id}"`), `index.html contains required v3.4 DOM mount #${id}`);
  });

  console.log("=== LANSHU v3.4.0 UNIFIED SWING, THEME, SENTIMENT & QUANT LAB SUITE ===");
  console.log(`Additional v3.4.0 Assertions Passed: ${passed} / ${passed} (100.00%)`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
