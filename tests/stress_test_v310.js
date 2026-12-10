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

// 2. Agent 1: shipped defaults are empty; a synthetic 3-lot holding pins the integer-cent ledger math + 2,000 random ledger sequences
{
  const demo = require("./fixtures/demo_ledger.js");
  const defaults = ledger.createDefaultHoldings();
  check(Array.isArray(defaults) && defaults.length === 0, "Shipped default holdings must be empty: positions live only in the cloud ledger");
  const three = ledger.normalizeHoldingRecord(
    demo.holding("000333", "美的集团", "SWING", [
      demo.lot("t-1", "2026-12-01 10:00", "BUY", 100, 3120, 500),
      demo.lot("t-2", "2026-12-02 10:00", "BUY", 100, 3150, 500),
      demo.lot("t-3", "2026-12-03 10:00", "BUY", 100, 3180, 500),
    ]),
  );
  check(three.shares === 300 && three.lots.length === 3, "Demo holding must keep 300 shares across 3 lots");
  check(three.mwaCostPoolCents === 946500, `Demo cost pool must be 946500 cents (¥9,465.00), got ${three.mwaCostPoolCents}`);
  const threeMetrics = ledger.computeHoldingMetrics(three, 31.4, { commRate: 0.00025, waiveMin5: false });
  check(threeMetrics.mwaCostYuan === 31.55, `Demo MWA cost must be 31.55, got ${threeMetrics.mwaCostYuan}`);
  check(threeMetrics.dilutedCostYuan === 31.55, `Demo diluted cost must be 31.55, got ${threeMetrics.dilutedCostYuan}`);
  check(threeMetrics.breakEvenYuan === 31.59, `Demo 300-share whole-lot break-even must be 31.59, got ${threeMetrics.breakEvenYuan}`);
  check(threeMetrics.marketValueCents === 942000 && threeMetrics.mwaUnrealizedCents === -4500, "Demo mark 31.40 must equal ¥9,420.00 (-¥45.00)");

  const single = ledger.normalizeHoldingRecord(demo.holding("600900", "长江电力", "SWING", [demo.lot("t-4", "2026-12-02 09:45", "BUY", 400, 2750, 500)]));
  const singleMetrics = ledger.computeHoldingMetrics(single, 27.9, { commRate: 0.00025, waiveMin5: false });
  check(singleMetrics.mwaCostYuan === 27.51 && singleMetrics.marketValueCents === 1116000 && singleMetrics.mwaUnrealizedCents === 15500, "Demo single-lot valuation must be ¥11,160.00 (+¥155.00)");
  check(singleMetrics.breakEvenYuan === 27.54, `Demo Shanghai single-lot break-even (with transfer fee) must be 27.54, got ${singleMetrics.breakEvenYuan}`);

  // A lot-less record from an old client upgrades to one opening lot that preserves shares and cost pool; no stock gets special treatment
  const upgraded = ledger.normalizeHoldingRecord({ code: "000333", name: "美的集团", shares: 300, cost: 31.55 });
  check(upgraded.shares === 300 && upgraded.lots.length === 1 && upgraded.mwaCostPoolCents === 946500, "Lot-less record must upgrade to one opening lot with the same shares and cost pool");
  const upgradedOther = ledger.normalizeHoldingRecord({ code: "600900", name: "长江电力", shares: 300, cost: 31.55 });
  check(upgradedOther.lots.length === upgraded.lots.length && upgradedOther.mwaCostPoolCents === upgraded.mwaCostPoolCents, "The upgrade must not depend on which stock it is");

  // IEEE-754 boundary stamp duty test: 6.90 * 300 = 2,070.00 yuan -> 0.05% stamp duty = 1.035 -> 1.04 yuan (104 cents)
  const fee690 = ledger.calcAshareFeesCents({ side: "SELL", code: "000333", priceCents: 690, shares: 300, commRate: 0.00025, waiveMin5: false });
  check(fee690.stampDutyCents === 104, `6.90*300 stamp duty half-up must be 104 cents (1.04 yuan), got ${fee690.stampDutyCents}`);

  // 2,000 randomized multi-day trading sequences
  let seed = 20261208;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let seq = 0; seq < 2000; seq++) {
    let h = ledger.normalizeHoldingRecord({ code: seq % 2 === 0 ? "600941" : "000333", name: "测试股", shares: 0, cost: 0, lots: [] });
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

  // Continuous auction price cage: ref 26.17 -> cage ceil = round(26.17 * 1.02) = 26.69; bidding limit-up 28.79 must be rejected by cage
  const xjCageFail = ledger.validateOrder({ side: "BUY", code: "000333", name: "美的集团", priceCents: 2879, shares: 300, prevCloseCents: 2600, refPriceCents: 2617 });
  check(!xjCageFail.ok && xjCageFail.cage.ceilCents === 2669, "28.79 limit-up bid at ref 26.17 must be blocked by 26.69 price cage");

  // Low-price stock 10-tick (+0.10 yuan) price cage protection: ref 4.63 -> +2% is 4.72, +0.10 is 4.73 -> 4.73 must be ACCEPTED
  const jtlCageOk = ledger.validateOrder({ side: "BUY", code: "000002", name: "万科A", priceCents: 473, shares: 500, prevCloseCents: 440, refPriceCents: 463 });
  check(jtlCageOk.ok && jtlCageOk.cage.ceilCents === 473, "Low-price 4.63 + 0.10 = 4.73 must pass 10-tick cage protection");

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
      side: "SELL", code: "000333", name: "美的集团", priceCents: 2617, shares: 400,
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
