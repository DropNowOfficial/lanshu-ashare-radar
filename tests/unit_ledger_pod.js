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
