"use strict";
function lot(id, ts, type, shares, priceCents, feeCents) {
  const gross = shares * priceCents;
  return { id, ts, type, shares, priceCents, feeCents, totalCents: type === "BUY" ? gross + feeCents : gross - feeCents, note: "演示样本" };
}
function holding(code, name, pod, lots, extra) {
  let shares = 0;
  let pool = 0;
  lots.forEach((l) => {
    if (l.type === "BUY") {
      shares += l.shares;
      pool += l.totalCents;
    } else {
      pool -= Math.round((pool * l.shares) / shares);
      shares -= l.shares;
    }
  });
  const cost = +(pool / 100 / shares).toFixed(4);
  return Object.assign(
    {
      code,
      name,
      pod,
      shares,
      totalShares: shares,
      availableShares: shares,
      lockedBuyShares: 0,
      cost,
      bareAvgYuan: cost,
      mwaCostPoolCents: pool,
      buyCostPoolCents: pool,
      cycleBuyCostCents: pool,
      cycleSellNetCents: 0,
      cycleDivNetCents: 0,
      realizedPnlCents: 0,
      symbolUpdatedAt: "2026-12-09T07:00:00.000Z",
      note: "演示样本",
      lots,
    },
    extra || {},
  );
}
function anchorHolding() {
  return {
    code: "000002",
    name: "万科A",
    shares: 2000,
    availableShares: 2000,
    lockedBuyShares: 0,
    cost: 4.48,
    bareAvgYuan: 4.48,
    mwaCostPoolCents: 896000,
    cycleBuyCostCents: 896000,
    cycleSellNetCents: 0,
    cycleDivNetCents: 0,
    realizedPnlCents: 0,
    symbolUpdatedAt: "2026-12-08T17:15:02.701Z",
    note: "演示样本：一笔期初底仓",
    lots: [{ id: "lot-a-1", ts: "2026-12-05 14:50", type: "ANCHOR", shares: 2000, priceCents: 448, feeCents: 500, totalCents: 896000, note: "演示样本" }],
  };
}
function threeLotHolding() {
  return {
    code: "000333",
    name: "美的集团",
    shares: 300,
    availableShares: 300,
    lockedBuyShares: 0,
    cost: 26.29,
    bareAvgYuan: 26.24,
    mwaCostPoolCents: 788700,
    cycleBuyCostCents: 788700,
    cycleSellNetCents: 0,
    cycleDivNetCents: 0,
    realizedPnlCents: 0,
    symbolUpdatedAt: "2026-12-08T17:15:02.701Z",
    note: "演示样本：三笔百股碎单各付五元保底佣金",
    lots: [
      { id: "lot-b-1", ts: "2026-12-08 09:42", type: "BUY", shares: 100, priceCents: 2620, feeCents: 500, totalCents: 262500, note: "演示样本" },
      { id: "lot-b-2", ts: "2026-12-08 10:38", type: "BUY", shares: 100, priceCents: 2630, feeCents: 500, totalCents: 263500, note: "演示样本" },
      { id: "lot-b-3", ts: "2026-12-08 14:22", type: "BUY", shares: 100, priceCents: 2622, feeCents: 500, totalCents: 262700, note: "演示样本" },
    ],
  };
}
function legacyPair() {
  return [anchorHolding(), threeLotHolding()].map((h) => Object.assign({}, h, { pod: "SWING" }));
}
function masterHoldings() {
  return [
    holding("600036", "招商银行", "SWING", [lot("d-1", "2026-12-01 10:02", "BUY", 300, 3810, 500), lot("d-2", "2026-12-03 13:40", "BUY", 300, 3790, 500)]),
    holding("600900", "长江电力", "SWING", [lot("d-3", "2026-12-02 09:45", "BUY", 400, 2750, 500)]),
    holding("300750", "宁德时代", "SWING", [lot("d-4", "2026-12-04 14:10", "BUY", 100, 25500, 638)]),
  ];
}
function elderHoldings() {
  return [holding("688981", "中芯国际", "SWING", [lot("e-1", "2026-11-20 09:50", "BUY", 8000, 9000, 18000), lot("e-2", "2026-12-09 10:30", "SELL", 5000, 10800, 40500)])];
}
function masterRecord() {
  return {
    schemaVersion: "4.1.0",
    account: "lanshu-master",
    rev: 7,
    updatedAt: "2026-12-09T07:00:00.000Z",
    costBasis: "diluted",
    feeConfig: { commRate: 0.00025, waiveMin5: false },
    holdings: masterHoldings(),
    stars: ["601088", "600519"],
    elderMode: false,
    label: "演示主账本",
    accountProfile: { schemaVersion: 1, accountId: "lanshu-master", principalCents: 30000000, floorCents: 28000000, drawdownBudgetCents: 900000, permissions: { MAIN: true, GEM: true, STAR: false, BSE: false, HK: false } },
    valueContracts: [],
    floorHoldings: [],
  };
}
function elderRecord() {
  return {
    schemaVersion: "4.1.0",
    account: "family-elder",
    label: "演示长辈账本",
    rev: 3,
    updatedAt: "2026-12-09T07:10:00.000Z",
    costBasis: "diluted",
    feeConfig: { commRate: 0.00025, waiveMin5: false },
    holdings: elderHoldings(),
    stars: ["688981"],
    elderMode: true,
  };
}
module.exports = { lot, holding, anchorHolding, threeLotHolding, legacyPair, masterHoldings, elderHoldings, masterRecord, elderRecord };
