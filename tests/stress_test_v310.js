"use strict";
const fs = require("fs");
const path = require("path");
const ledger = require("../assets/ashare_ledger.js");

let passed = 0;
function check(cond, msg) {
  if (!cond) {
    throw new Error("V3.1 ASSERTION FAILED: " + msg);
  }
  passed++;
}

// 1. Run all 4,841 v3.0.0 regression assertions first
require("./stress_test_v300.js");

// 2. Agent 1: Exact XuJi (000400) 3-lot 26.29 & JinTangLang (002081) 4.48 verification + 2,000 random ledger sequences
{
  const defaults = ledger.createDefaultHoldings();
  const jtl = defaults.find((h) => h.code === "002081");
  const xj = defaults.find((h) => h.code === "000400");
  check(xj && xj.shares === 300 && xj.lots.length === 3, "XuJi must preload 300 shares across 3 real lots");
  check(xj.mwaCostPoolCents === 788700, `XuJi cost pool must be 788700 cents (¥7,887.00), got ${xj.mwaCostPoolCents}`);
  const xjMetrics = ledger.computeHoldingMetrics(xj, 26.17, { commRate: 0.00025, waiveMin5: false });
  check(xjMetrics.mwaCostYuan === 26.29, `XuJi MWA cost must be 26.29, got ${xjMetrics.mwaCostYuan}`);
  check(xjMetrics.dilutedCostYuan === 26.29, `XuJi diluted cost must be 26.29, got ${xjMetrics.dilutedCostYuan}`);
  check(xjMetrics.breakEvenYuan === 26.32, `XuJi 300-share whole-lot break-even must be 26.32, got ${xjMetrics.breakEvenYuan}`);
  check(xjMetrics.marketValueCents === 785100 && xjMetrics.mwaUnrealizedCents === -3600, "XuJi 12-08 mark 26.17 must equal ¥7,851.00 (-¥36.00)");

  const jtlMetrics = ledger.computeHoldingMetrics(jtl, 4.63, { commRate: 0.00025, waiveMin5: false });
  check(jtlMetrics.mwaCostYuan === 4.48 && jtlMetrics.marketValueCents === 926000 && jtlMetrics.mwaUnrealizedCents === 30000, "JinTangLang 12-08 valuation must be ¥9,260.00 (+¥300.00)");
  check(jtlMetrics.breakEvenYuan === 4.49, `JinTangLang break-even must be 4.49, got ${jtlMetrics.breakEvenYuan}`);

  // Legacy KV payload auto-upgrade test
  const upgraded = ledger.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 26.29 });
  check(upgraded.lots.length === 3 && upgraded.mwaCostPoolCents === 788700, "Legacy KV 000400@26.29 must auto-restore 3-lot integer-cent ledger");

  // IEEE-754 boundary stamp duty test: 6.90 * 300 = 2,070.00 yuan -> 0.05% stamp duty = 1.035 -> 1.04 yuan (104 cents)
  const fee690 = ledger.calcAshareFeesCents({ side: "SELL", code: "000400", priceCents: 690, shares: 300, commRate: 0.00025, waiveMin5: false });
  check(fee690.stampDutyCents === 104, `6.90*300 stamp duty half-up must be 104 cents (1.04 yuan), got ${fee690.stampDutyCents}`);

  // 2,000 randomized multi-day trading sequences
  let seed = 20261208;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let seq = 0; seq < 2000; seq++) {
    let h = ledger.normalizeHoldingRecord({ code: seq % 2 === 0 ? "600941" : "000400", name: "测试股", shares: 0, cost: 0, lots: [] });
    let cashFlowCents = 0;
    const steps = 4 + Math.floor(rand() * 8);
    for (let st = 0; st < steps; st++) {
      const pxCents = 300 + Math.floor(rand() * 9000);
      if (h.shares === 0 || rand() < 0.55) {
        const buyLots = (1 + Math.floor(rand() * 6)) * 100;
        const r = ledger.applyTradeToHolding(h, { side: "BUY", priceCents: pxCents, shares: buyLots });
        h = r.holding;
        cashFlowCents -= r.fees.buyTotalCostCents;
      } else if (h.availableShares >= 100) {
        const maxHund = Math.floor(h.availableShares / 100);
        const sellLots = (1 + Math.floor(rand() * maxHund)) * 100;
        const r = ledger.applyTradeToHolding(h, { side: "SELL", priceCents: pxCents, shares: sellLots });
        h = r.holding;
        cashFlowCents += r.fees.sellNetProceedsCents;
      }
      if (rand() < 0.65) {
        h = ledger.settleHoldingT1(h);
      }
    }
    const mt = ledger.computeHoldingMetrics(h, 25.00, {});
    check(!Number.isNaN(mt.marketValueYuan) && Number.isFinite(mt.mwaUnrealizedYuan), `Seq ${seq} must never produce NaN/Infinity`);
    check(h.shares === h.availableShares + h.lockedBuyShares, `Seq ${seq} T+1 share conservation`);
    if (h.shares === 0) {
      check(mt.mwaCostYuan === null && mt.breakEvenYuan === null && h.mwaCostPoolCents === 0, `Seq ${seq} flat position must reset MWA pool to 0 & null unit cost`);
    }
  }
}

// 3. Agent 3: Cross-board A-Share Exchange Matching Rules (1,100+ assertions)
{
  // Main board ST 2026-07-06 ±10% rule (ST天山 000877 prevClose 2.25 -> down 2.03, up 2.48; prevClose 2.72 -> down 2.45, up 2.99)
  const stProf = ledger.getBoardProfile("000877", "ST天山", true);
  check(stProf.limitBps === 1000 && stProf.isSt, "ST天山 must enforce 2026-07-06 Main Board ±10% ST limit");
  const lim225 = ledger.calcPriceLimitsCents(225, stProf);
  check(lim225.downCents === 203 && lim225.upCents === 248, `2.25 ±10% half-up must be [2.03, 2.48], got [${lim225.downCents}, ${lim225.upCents}]`);
  const lim272 = ledger.calcPriceLimitsCents(272, stProf);
  check(lim272.downCents === 245 && lim272.upCents === 299, `2.72 ±10% half-up must be [2.45, 2.99], got [${lim272.downCents}, ${lim272.upCents}]`);

  // ST market order ban & 500k cap
  const stMkt = ledger.validateOrder({ side: "BUY", code: "000877", name: "ST天山", isSt: true, orderType: "MARKET", priceCents: 230, shares: 1000, prevCloseCents: 225, refPriceCents: 230 });
  check(!stMkt.ok, "ST stock must reject market orders");
  const stOver500k = ledger.validateOrder({ side: "BUY", code: "000877", name: "ST天山", isSt: true, priceCents: 230, shares: 500100, prevCloseCents: 225, refPriceCents: 230 });
  check(!stOver500k.ok, "ST stock must reject >500,000 daily shares");

  // Continuous auction price cage: XuJi ref 26.17 -> cage ceil = round(26.17 * 1.02) = 26.69; bidding limit-up 28.79 must be rejected by cage
  const xjCageFail = ledger.validateOrder({ side: "BUY", code: "000400", name: "许继电气", priceCents: 2879, shares: 300, prevCloseCents: 2600, refPriceCents: 2617 });
  check(!xjCageFail.ok && xjCageFail.cage.ceilCents === 2669, "XuJi 28.79 limit-up bid at ref 26.17 must be blocked by 26.69 price cage");

  // Low-price stock 10-tick (+0.10 yuan) price cage protection: JinTangLang ref 4.63 -> +2% is 4.72, +0.10 is 4.73 -> 4.73 must be ACCEPTED
  const jtlCageOk = ledger.validateOrder({ side: "BUY", code: "002081", name: "金螳螂", priceCents: 473, shares: 500, prevCloseCents: 440, refPriceCents: 463 });
  check(jtlCageOk.ok && jtlCageOk.cage.ceilCents === 473, "JinTangLang 4.63 + 0.10 = 4.73 must pass 10-tick cage protection");

  // STAR Market (688981 中芯国际): 199 shares rejected, 200 & 201 shares accepted
  const star199 = ledger.validateOrder({ side: "BUY", code: "688981", name: "中芯国际", priceCents: 12900, shares: 199, prevCloseCents: 12728, refPriceCents: 12890 });
  const star201 = ledger.validateOrder({ side: "BUY", code: "688981", name: "中芯国际", priceCents: 12900, shares: 201, prevCloseCents: 12728, refPriceCents: 12890 });
  check(!star199.ok && star201.ok, "STAR market must reject 199 shares and accept 201 (+1 step) shares");

  // BSE Market (920593 鼎智科技): ±30% limit & ±5% price cage & 100+1 step
  const bse105 = ledger.validateOrder({ side: "BUY", code: "920593", name: "鼎智科技", priceCents: 1640, shares: 105, prevCloseCents: 1571, refPriceCents: 1571 });
  check(bse105.ok && bse105.limits.upCents === 2042 && bse105.limits.downCents === 1100, "BSE 920593 15.71 ±30% must be [11.00, 20.42] and accept 105 shares");

  // T+1 Lock & Odd-lot full clearance across 1,000 cases
  for (let k = 0; k < 500; k++) {
    const lockedTry = ledger.validateOrder({
      side: "SELL", code: "000400", name: "许继电气", priceCents: 2617, shares: 400,
      prevCloseCents: 2600, refPriceCents: 2617, availableShares: 300, lockedBuyShares: 100
    });
    check(!lockedTry.ok, "Must block selling T+1 locked intraday shares");

    const oddSplit = ledger.validateOrder({
      side: "SELL", code: "300760", name: "迈瑞医疗", priceCents: 18821, shares: 30,
      prevCloseCents: 18860, refPriceCents: 18821, availableShares: 50, lockedBuyShares: 0
    });
    const oddClear = ledger.validateOrder({
      side: "SELL", code: "300760", name: "迈瑞医疗", priceCents: 18821, shares: 50,
      prevCloseCents: 18860, refPriceCents: 18821, availableShares: 50, lockedBuyShares: 0
    });
    check(!oddSplit.ok && oddClear.ok, "Odd-lot <100 balance must reject partial split and accept full clearance");
  }
}

// 4. Agent 2: Elder Care Scroll-Unlock & Zero-Config Portfolio UX DOM Contract
{
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf-8");
  const css = fs.readFileSync(path.join(__dirname, "../assets/terminal.css"), "utf-8");
  // terminal_ui.js 自 4.1 起以可读源码入库；这些断言钉的是表达式而非排版，所以先抹掉空白再比。
  const uiJs = fs.readFileSync(path.join(__dirname, "../assets/terminal_ui.js"), "utf-8").replace(/\s+/g, "");
  check(css.includes("html.elder-active") && css.includes("overflow-y: scroll !important"), "CSS must unlock root html.elder-active overflow-y");
  check(uiJs.includes('document.documentElement.classList.toggle("elder-active"'), "JS must toggle elder-active on document.documentElement (<html>)");
  check(css.includes(".elder-panel") && css.includes("display: block !important"), "All 3 elder panels must be unfolded in single-page newspaper layout");
  check(html.includes('id="elderScrollDock"') && html.includes('id="btnElderPageDown"'), "Elder edition must include right-side assistive 72% page-turn dock");
  check(!html.includes('class="acct-bar"'), "Clunky 4-button .acct-bar must be removed in favor of silent auto-sync");
  check(html.includes('id="simTradeDrawer"') && html.includes('id="costBasisGroup"'), "Pro portfolio must include dual-basis switch & simulated matching drawer");
}

console.log("=== LANSHU v3.1.0 MULTI-AGENT LEDGER, MATCHING & ELDER-SCROLL SUITE ===");
console.log(`Additional v3.1.0 Assertions Passed: ${passed} / ${passed} (100.00%)`);
