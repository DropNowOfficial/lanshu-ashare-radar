#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("V4.0.0 GUANCHAO ASSERTION FAILED: " + msg);
  passed++;
}

async function run() {
  // 1. Version & Worker parity
  const ver = fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim();
  ok(ver === "4.1.0", "VERSION is 4.1.0");
  const w1 = fs.readFileSync(path.join(ROOT, "worker.js"), "utf8");
  const w2 = fs.readFileSync(path.join(ROOT, "_worker.js"), "utf8");
  ok(w1 === w2, "worker.js === _worker.js byte-for-byte");
  ok(w1.includes('const VERSION = "4.1.0";') && w1.includes('brand: "观潮 · A股波段雷达"'), "Worker exposes 4.1.0 & 观潮 brand");

  // 2. HTML rebrand & Portfolio vs Risk separation
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  ok(html.includes("观潮 · A股波段雷达 v4.1") && !html.includes("澜枢"), "index.html completely rebranded to 观潮 with zero 澜枢 residue");
  const portStart = html.indexOf('id="viewPortfolio"');
  const riskStart = html.indexOf('id="viewRisk"');
  const themeStart = html.indexOf('id="viewThemes"');
  ok(portStart > 0 && riskStart > portStart && themeStart > riskStart, "viewPortfolio and viewRisk are separate top-level panels");
  const portSlice = html.slice(portStart, riskStart);
  const riskSlice = html.slice(riskStart, themeStart);
  ok(portSlice.includes('id="gcPortfolioActionCards"') && portSlice.includes('id="portfolioTableBody"'), "viewPortfolio holds pure portfolio cards & table");
  ok(!portSlice.includes('id="inpRegCheck"') && !portSlice.includes('id="regLedgerGrid"'), "viewPortfolio has zero regulatory/minefield clutter mixed in");
  ok(riskSlice.includes('id="gcRiskStockCard"') && riskSlice.includes('id="gcRiskScannerBox"') && riskSlice.includes('id="inpRegCheck"'), "viewRisk holds 6D risk card, 57-stock scanner & regulatory checker");
  ok(html.includes('id="btnDismissOrb"') && html.includes('id="btnCoachHideOrb"'), "Closable mentor orb controls exist in DOM");

  // 3. VM runtime verification of Art, 24 Boards, 6D Risk, Tactical Chart Lines & 42+ Academy Nodes
  const store = {};
  const ctx = {
    window: {},
    localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    document: {
      readyState: "loading",
      addEventListener: () => {},
      getElementById: () => null,
      querySelectorAll: () => []
    },
    setTimeout: () => {},
    setInterval: () => {}
  };
  ctx.globalThis = ctx.window;
  ctx.window.document = ctx.document;
  ctx.window.localStorage = ctx.localStorage;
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
    "assets/guanchao_art.js",
    "assets/macro_auction_engine.js",
    "assets/regime_advisor.js",
    "assets/swing_quant_engine.js",
    "assets/decision_kernel.js",
    "assets/guanchao_boards_risk.js",
    "assets/coach_daxiao.js",
    "assets/v340_controller.js"
  ].forEach((rel) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), ctx);
  });

  // Check 6 Nano Banana WebP artworks
  const art = ctx.window.GUANCHAO_ART;
  ["crest", "banner", "mentor", "shield", "compass", "ledger"].forEach((k) => {
    ok(art && typeof art[k] === "string" && art[k].startsWith("data:image/webp;base64,") && art[k].length > 2500, `Nano Banana art '${k}' embedded validly`);
  });

  // Check 24 Eastmoney / Tonghuashun boards across 3 categories
  const SQ = ctx.window.SwingQuantEngine;
  const ds = ctx.window.RAW_DATASET;
  const RA = ctx.window.LanShuRegimeAdvisor;
  ok(SQ.VERSION === "4.1.0", "SwingQuantEngine VERSION is 4.1.0");
  const matrix = SQ.computeThemeRotationMatrix(ds.watchlist, ds.stock_bars, {
    "002081": { code: "002081", shares: 2000, availableShares: 2000, cost: 4.48 },
    "000400": { code: "000400", shares: 300, availableShares: 300, cost: 26.29 }
  }, RA.STOCK_ADVISORY);
  ok(matrix.length === 24, `Expected 24 sector/concept/style boards, got ${matrix.length}`);
  ok(matrix.filter((b) => b.category === "industry").length === 10, "10 Shenwan/Eastmoney subdivided industry boards");
  ok(matrix.filter((b) => b.category === "concept").length === 10, "10 Tonghuashun/Eastmoney hot concept boards");
  ok(matrix.filter((b) => b.category === "style").length === 4, "4 market style boards");
  matrix.forEach((b) => {
    ok(b.members.length >= 3 && typeof b.boardStage === "string", `Board ${b.id} has valid members & stage`);
  });

  // Check 6-Dimension Risk Vetting across all 57 stocks
  const allRisks = SQ.scanAllStocksRisk(ds.watchlist, ds.stock_bars, RA.STOCK_ADVISORY);
  ok(allRisks.length === 57, "All 57 stocks vetted by 6-dimension risk engine");
  allRisks.forEach((r) => {
    ok(r.checks.length === 6 && (r.safetyScore === null || (r.safetyScore >= 0 && r.safetyScore <= 100)), `${r.code} has 6 risk dimensions & a score that is either valid or absent`);
    // V10：通过 / 不通过必须带证据；没有证据只能是「未核验」
    ok(r.checks.every((c) => c.status === "unverified" || (Array.isArray(c.evidence) && c.evidence.length > 0 && c.evidence.every((e) => e.source && e.text))), `${r.code}: every verdict carries evidence`);
    ok(r.level !== "SAFE" || r.checks.every((c) => c.status === "ok"), `${r.code}: SAFE only when all six pass with evidence`);
  });
  const rSt = allRisks.find((r) => r.code === "688121");
  const rReg = allRisks.find((r) => r.code === "603366");
  const rSafe = allRisks.find((r) => r.code === "601088");
  ok(rSt.level === "DANGER" && rReg.level === "DANGER", "ST / regulatory-letter names are DANGER — from the name and the curated record, not from code literals");
  ok(rReg.checks.find((c) => c.dim === "监管与退市红线").evidence.some((e) => /监管工作函/.test(e.text)), "603366's regulatory verdict quotes the supervisory letter");
  // 旧断言要求 601088 在没有任何实时行情与公告的情况下是 SAFE——那正是「空真绿灯」。V10 起：没有证据 = 未核验。
  ok(rSafe.level === "UNVERIFIED" && rSafe.safetyScore === null && /未核验/.test(rSafe.levelLabel), "a blue chip with no live evidence is UNVERIFIED, never a default green light");

  // Check Tactical Chart Lines for 002081 & 000400
  const GC = ctx.window.GuanChaoV400;
  const pJtl = SQ.computeUnifiedSwingPlan(ds.watchlist.find((w) => w.code === "002081"), ds.stock_bars["002081"], { code: "002081", shares: 2000, availableShares: 2000, cost: 4.48 }, RA.STOCK_ADVISORY["002081"]);
  const linesJtl = GC.buildTacticalLines(pJtl, pJtl.px);
  ok(linesJtl.some((l) => l.key === "rebound_trim") && linesJtl.some((l) => l.key === "cost" && l.price === 4.48) && linesJtl.some((l) => l.key === "hard_stop" && l.price === 4.39), "002081 tactical chart lines include rebound-trim, cost 4.48, hard-stop 4.39");

  const pXj = SQ.computeUnifiedSwingPlan(ds.watchlist.find((w) => w.code === "000400"), ds.stock_bars["000400"], { code: "000400", shares: 300, availableShares: 300, cost: 26.29 }, RA.STOCK_ADVISORY["000400"]);
  const linesXj = GC.buildTacticalLines(pXj, pXj.px);
  ok(linesXj.some((l) => l.key === "t1_trim") && linesXj.some((l) => l.key === "cost" && l.price === 26.29) && linesXj.some((l) => l.key === "dip_buy") && linesXj.some((l) => l.key === "hard_stop" && l.price === 25.37), "000400 tactical chart lines include T1 profit-trim, cost 26.29, dip-buy, hard-stop 25.37");

  // Check GuanChaoCoach 24 tour lessons + 18 glossary + orb permanent dismiss
  const coach = ctx.window.GuanChaoCoach;
  ok(coach && coach.TOUR_STEPS.length === 24, "GuanChaoCoach has 24 tour lessons across 6 chapters");
  ok(Object.keys(coach.GLOSSARY).length === 18, "GuanChaoCoach has 18 glossary topics");
  ok(Object.keys(coach.PAGE_GUIDES).length >= 10, "GuanChaoCoach has contextual page guides for all views");
  coach.dismissOrbCompletely();
  ok(coach.getState().orbHidden === true && coach.getState().open === false && store.guanchao_orb_hidden === "1", "dismissOrbCompletely permanently hides orb in state & localStorage");

  console.log("=== GUANCHAO v4.0.0 SUITE PASSED:", passed, "assertions ===");
}
run().catch((e) => { console.error(e); process.exit(1); });
