/* 红线 1：前端账本在归一化、交易、T+1 结转、手工校准、导入导出各环节都不得丢 pod 与 V10 扩展字段 */
const path = require("path");
const L = require(path.join(__dirname, "../assets/ashare_ledger.js"));
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const ext = { pod: "VALUE_CRISIS", hardStop: 11.2, pyramid: { tiers: [30, 35, 35], filled: 1 }, contractId: "c-600176-1" };
const base = { code: "600176", name: "中国巨石", shares: 1000, cost: 12 };
function keeps(h, label) {
  ok(h && h.pod === "VALUE_CRISIS", label + " keeps pod");
  ok(h.hardStop === 11.2 && h.contractId === "c-600176-1" && h.pyramid && h.pyramid.filled === 1, label + " keeps hardStop / contractId / pyramid");
}
let h = L.normalizeHoldingRecord(Object.assign({}, base, ext));
keeps(h, "normalize");
ok(h.shares === 1000 && h.cost === 12, "normalize leaves shares and cost alone");
ok(L.normalizeHoldingRecord(base).pod === "SWING", "missing pod defaults to SWING");
ok(L.normalizeHoldingRecord(Object.assign({}, base, { pod: "junk" })).pod === "SWING", "invalid pod falls back to SWING");
ok(L.normalizeHoldingRecord(base).hardStop === undefined && L.normalizeHoldingRecord(base).pyramid === undefined, "no extension fields are invented");
ok(L.normalizeHoldingRecord(Object.assign({}, base, { hardStop: -1 })).hardStop === undefined, "non-positive hardStop dropped");
// 两只默认实盘持仓：升级路径（无 lots 的旧记录）也带 pod，且明细不变
const xj = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 26.29 });
ok(xj.pod === "SWING" && xj.lots.length === 3 && xj.lots.every((l) => l.feeCents === 500) && xj.cost === 26.29, "000400 legacy upgrade: SWING + three ¥5 lots");
const jtl = L.normalizeHoldingRecord({ code: "002081", name: "金螳螂", shares: 2000, cost: 4.48 });
ok(jtl.pod === "SWING" && jtl.shares === 2000 && jtl.cost === 4.48, "002081 legacy upgrade: SWING, 2000 @ 4.48");
ok(L.createDefaultHoldings().every((x) => x.pod === "SWING"), "default holdings are SWING");
// 无分笔明细的两只实盘持仓：不再被内置默认整条替换，自带字段一律保留
const xj2 = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 25.85, availableShares: 200, realizedPnlCents: 12345, cycleSellNetCents: 500, note: "券商口径" });
ok(xj2.cost === 25.85 && xj2.realizedPnlCents === 12345 && xj2.cycleSellNetCents === 500 && xj2.availableShares === 200 && xj2.note === "券商口径", "000400 @25.85 without lots keeps its own cost, P&L, availability and note");
const xj3 = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 26.29, realizedPnlCents: -800, note: "手记" });
ok(xj3.lots.length === 3 && xj3.realizedPnlCents === -800 && xj3.note === "手记", "exact 300 @ 26.29 only gains the three verified lots; other fields stay");
const jtl2 = L.normalizeHoldingRecord({ code: "002081", name: "金螳螂", shares: 2000, cost: 4.47, realizedPnlCents: 999, lockedBuyShares: 500 });
ok(jtl2.cost === 4.47 && jtl2.realizedPnlCents === 999 && jtl2.availableShares === 1500, "002081 near-default record is not replaced by the built-in default");
const xjV = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 26.29, pod: "VALUE_CRISIS" });
ok(xjV.pod === "VALUE_CRISIS" && xjV.lots.length === 3, "legacy upgrade respects an explicit pod");

// 交易
const fee = { commRate: 0.00025, minCommCents: 500 };
let r = L.applyTradeToHolding(h, { side: "BUY", priceCents: 1190, shares: 100, ts: "2026-12-09 10:00" }, fee);
const afterBuy = r && (r.holding || r.next || r);
keeps(afterBuy, "applyTradeToHolding(BUY)");
ok(afterBuy.shares === 1100, "buy applied");
keeps(L.settleHoldingT1(afterBuy), "settleHoldingT1");
const cal = L.calibrateHoldingManual(afterBuy, { shares: 1200, cost: 11.9 });
keeps(cal && (cal.holding || cal), "calibrateHoldingManual");
// 导出 / 导入
const snap = L.exportPortfolioSnapshot({ holdings: [h], feeConfig: { commRate: 0.00025 }, costBasis: "diluted", stars: [] });
const text = typeof snap === "string" ? snap : JSON.stringify(snap);
ok(text.includes('"pod":"VALUE_CRISIS"') || text.includes('"pod": "VALUE_CRISIS"'), "export carries pod");
const imp = L.parsePortfolioImport(text);
const impHoldings = imp && (imp.holdings || (imp.data && imp.data.holdings) || (imp.portfolio && imp.portfolio.holdings));
ok(Array.isArray(impHoldings) && impHoldings.length === 1, "import parses the exported snapshot");
keeps(impHoldings[0], "import");
console.log("=== LEDGER POD SUITE PASSED: " + n + " assertions ===");
