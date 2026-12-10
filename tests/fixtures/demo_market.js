"use strict";
/* 合成的盘面样本：竞价盘口、6 个宽基指数、全市场涨停 / 炸板脉搏、板块资金、龙虎榜快讯。
 * 数字全部是为测试编的，不是任何一天的真实行情；股票代码用公开上市的代码只是为了让页面的校验通过。 */
function quoteLine(o) {
  const f = new Array(60).fill("");
  f[0] = "1";
  f[1] = o.name;
  f[2] = o.code;
  f[3] = String(o.price);
  f[4] = String(o.prevClose);
  f[5] = String(o.open === undefined ? o.price : o.open);
  f[6] = String(o.vol || 120000);
  (o.bids || []).forEach((b, i) => {
    f[9 + i * 2] = String(b[0]);
    f[10 + i * 2] = String(b[1]);
  });
  (o.asks || []).forEach((a, i) => {
    f[19 + i * 2] = String(a[0]);
    f[20 + i * 2] = String(a[1]);
  });
  f[30] = o.time;
  f[31] = (o.price - o.prevClose).toFixed(2);
  f[32] = (((o.price - o.prevClose) / o.prevClose) * 100).toFixed(2);
  f[33] = String(o.high === undefined ? o.price : o.high);
  f[34] = String(o.low === undefined ? o.price : o.low);
  f[47] = (o.prevClose * (1 + (o.band || 0.1))).toFixed(2);
  f[48] = (o.prevClose * (1 - (o.band || 0.1))).toFixed(2);
  return f.join("~");
}
const stamp = (day, hms) => day.replace(/-/g, "") + hms.replace(/:/g, "");
/* 集合竞价形态：买一价 = 卖一价 = 虚拟价；买一量 = 已匹配；买二 / 卖二量 = 未匹配 */
function auctionLine(o) {
  return quoteLine(Object.assign({}, o, { price: o.virtual, open: 0, high: 0, low: 0, bids: [[o.virtual, o.matched], [0, o.unmatchedBuy]], asks: [[o.virtual, o.matched], [0, o.unmatchedSell]], time: stamp(o.day, o.hms) }));
}
const INDEX6 = [
  ["sh000001", "上证指数", 3400],
  ["sz399001", "深证成指", 10800],
  ["sz399006", "创业板指", 2250],
  ["sh000688", "科创50", 1010],
  ["bj899050", "北证50", 1380],
  ["sh000300", "沪深300", 4000],
];
/* shape: "flat" 现价在振幅中间；"invertedV" 盘中涨过 +1% 现在贴着最低 */
function indexLines(day, hms, shape) {
  const out = {};
  INDEX6.forEach(([sym, name, base], i) => {
    const prev = base;
    const o = shape === "invertedV" ? { price: +(prev * 0.994).toFixed(2), high: +(prev * 1.011).toFixed(2), low: +(prev * 0.993).toFixed(2) } : { price: +(prev * (i % 2 ? 1.004 : 0.998)).toFixed(2), high: +(prev * 1.008).toFixed(2), low: +(prev * 0.994).toFixed(2) };
    out[sym] = quoteLine(Object.assign({ name, code: sym.slice(2), prevClose: prev, open: prev, time: stamp(day, hms) }, o));
  });
  return out;
}
const row = (code, name, o) => Object.assign({ code, name, pct: 10, price: 10, firstSealTime: "09:31:15", lastSealTime: "09:31:15", breakCount: 0, streak: 1, industry: "半导体", sealAmount: 2.1e8 }, o || {});
function pulse(day, prevDay, isoNow) {
  const zt = [row("688203", "海正生材", { pct: 20, streak: 3, industry: "塑料制品" }), row("688008", "澜起科技", { pct: 20, streak: 2 }), row("600584", "长电科技", { streak: 1 }), row("002156", "通富微电", { streak: 1 })];
  const zb = [row("603986", "兆易创新", { pct: 6.2, breakCount: 4 }), row("600460", "士兰微", { pct: 3.1, breakCount: 2 })];
  const t = prevDay.replace(/-/g, "") === "" ? "" : day.replace(/-/g, "") + "101457";
  return {
    ok: true,
    version: "4.1.0",
    asOf: isoNow,
    today: day,
    session: { date: day, source: "eastmoney_zt_pool", degraded: false, note: "", empty: false, zt, zb, ztCount: 42, zbCount: 18 },
    sessionNote: "",
    prev: {
      date: prevDay,
      source: "eastmoney_zt_pool",
      zt: [{ code: "600001", name: "合成甲" }, { code: "600002", name: "合成乙" }, { code: "600003", name: "合成丙" }, { code: "600004", name: "合成丁" }],
      zb: [{ code: "600005", name: "合成戊" }, { code: "600006", name: "合成己" }, { code: "600007", name: "合成庚" }],
      quotes: { "600001": { pct: 10, time: t }, "600002": { pct: 2, time: t }, "600003": { pct: -3, time: t }, "600004": { pct: 1, time: t }, "600005": { pct: -6, time: t }, "600006": { pct: -4, time: t }, "600007": { pct: 1, time: t } },
      quoteSource: "tencent_l1",
      quoteNote: "",
    },
    prevNote: "",
    sectors: [
      { name: "半导体", ztCount: 3, zbCount: 2, leaders: [{ code: "688008", name: "澜起科技", streak: 2, firstSealTime: "09:31:15" }, { code: "600584", name: "长电科技", streak: 1, firstSealTime: "09:42:03" }] },
      { name: "塑料制品", ztCount: 1, zbCount: 0, leaders: [{ code: "688203", name: "海正生材", streak: 3, firstSealTime: "09:30:00" }] },
    ],
    margin: { date: prevDay, balanceYi: 18650.5, chgYi: -32.1, source: "eastmoney_datacenter" },
    tried: [],
  };
}
function boards(isoNow) {
  const b = (code, name, pct, net) => ({ code, name, pct, mainNetInflow: net, netInflow: net, amount: Math.abs(net) * 12, turnover: 2.1 });
  return {
    ok: true,
    kind: "2",
    source: "eastmoney_clist",
    flowLabel: "主力净流入",
    asOf: isoNow,
    stale: false,
    items: [b("BK1036", "半导体", 2.8, 4.2e9), b("BK0447", "互联网服务", 1.9, 2.6e9), b("BK1037", "消费电子", 1.2, 1.8e9), b("BK0475", "银行", 0.4, 9e8), b("BK0428", "电力行业", 0.2, 3e8), b("BK0454", "塑料制品", 3.6, 6e8), b("BK0437", "煤炭行业", -0.6, -7e8), b("BK0451", "房地产开发", -1.8, -2.4e9)],
  };
}
/* 标题是合成的，写法照抄盘后龙虎榜快讯的常见句式 */
const SEAT_TITLE = "龙虎榜：神州数码今日涨停 量化席位合计净买入1.2亿元（合成样本）";
function catalyst(code, isoNow) {
  if (code === "000034") return { ok: true, code, asOf: isoNow, notices: [], catalysts: [{ title: SEAT_TITLE, time: "2026-12-10 17:02:00", source: "fixture" }] };
  if (code === "688008") return { ok: true, code, asOf: isoNow, notices: [], catalysts: [{ title: "澜起科技：股东拟减持不超过1%股份（合成样本）", time: "2026-12-10 18:30:00", source: "fixture" }] };
  return { ok: true, code, asOf: isoNow, notices: [], catalysts: [] };
}
module.exports = { quoteLine, auctionLine, indexLines, pulse, boards, catalyst, stamp, SEAT_TITLE, INDEX6 };
