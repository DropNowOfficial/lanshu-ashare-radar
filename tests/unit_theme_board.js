#!/usr/bin/env node
"use strict";
/* U11 · 板块题材：前 5 条资金主线 + 前 3 个拥挤 / 炸板陷阱，全部由实时接口的原始行算出来。合成数字。 */
const path = require("path");
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const core = K.core;
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/;
const b = (code, name, pct, netYi) => ({ code, name, pct, netInflow: netYi === null ? null : netYi * 1e8, amount: 5e10 });
const boards = [
  b("BK1", "半导体", 2.8, 42),
  b("BK2", "互联网服务", 1.9, 26),
  b("BK3", "消费电子", 1.2, 18),
  b("BK4", "银行", 0.4, 9),
  b("BK5", "塑料制品", 3.6, 6),
  b("BK6", "电力行业", 0.2, 3),
  b("BK7", "煤炭行业", -0.6, -7),
  b("BK8", "房地产开发", -1.8, -24),
  b("BK9", "游戏", 2.2, -11), // 涨但主力净流出
  b("BK10", "光伏设备", -0.2, 30), // 净流入但板块在跌：不是主线
  b("BK11", "没有资金数的板块", 1, null),
];
const zt = (code, name, industry, streak) => ({ code, name, industry, streak, breakCount: 0 });
const zb = (code, name, industry, breakCount) => ({ code, name, industry, breakCount, streak: 0 });
const pulse = {
  session: {
    empty: false,
    zt: [zt("688008", "澜起科技", "半导体", 2), zt("600584", "长电科技", "半导体", 1), zt("688203", "海正生材", "塑料制品", 3), zt("002001", "甲", "互联网服务", 1)],
    zb: [zb("603986", "兆易创新", "半导体", 4), zb("600460", "士兰微", "半导体", 2), zb("002002", "乙", "互联网服务", 1), zb("002003", "丙", "互联网服务", 3), zb("002004", "丁", "互联网服务", 2)],
  },
  sectors: [
    { name: "半导体", ztCount: 2, zbCount: 2, leaders: [{ code: "688008", name: "澜起科技", streak: 2 }, { code: "600584", name: "长电科技", streak: 1 }] },
    { name: "互联网服务", ztCount: 1, zbCount: 3, leaders: [{ code: "002001", name: "甲", streak: 1 }] },
    { name: "塑料制品", ztCount: 1, zbCount: 0, leaders: [{ code: "688203", name: "海正生材", streak: 3 }] },
  ],
};
const crowding = { BK1: { pct: 96, text: "近 60 日成交占比分位 96% · 高于 90%，拥挤" }, BK2: { pct: 41, text: "近 60 日成交占比分位 41%" }, BK3: { pct: null, text: "拥挤度 --（样本不足 20 日）" } };

// ---------- 1. 主线：净流入为正且板块在涨，按净流入排 ----------
{
  const r = core.themeBoard({ boards, flowLabel: "主力净流入", pulse, crowding, asOf: "2026-12-11T02:15:00.000Z", source: "eastmoney_clist" });
  ok(r.status === "OK" && r.mainlines.length === 5 && r.traps.length === 3, "five mainlines and three traps");
  ok(r.mainlines.map((m) => m.name).join(",") === "半导体,互联网服务,消费电子,银行,塑料制品", "mainlines = positive inflow AND rising, by inflow: " + r.mainlines.map((m) => m.name).join(","));
  ok(!r.mainlines.some((m) => m.name === "光伏设备" || m.name === "游戏"), "inflow with a falling board, or a rise on outflow, is not a mainline");
  const semi = r.mainlines[0];
  ok(semi.pct === 2.8 && semi.netInflowYi === 42 && semi.ztCount === 2 && semi.zbCount === 2, "mainline row carries live change, inflow in 亿 and sealed / broken counts");
  ok(semi.sealed.map((x) => x.code).join(",") === "688008,600584" && semi.sealed[0].streak === 2, "sealed leaders come from the pulse");
  ok(semi.broken.map((x) => x.code).join(",") === "603986,600460" && semi.broken[0].breakCount === 4, "broken-board laggards are that industry's own, worst first");
  ok(semi.crowdPct === 96 && /96%/.test(semi.crowdText), "60-day crowding shown when fetched");
  ok(r.mainlines[2].crowdPct === null && /样本不足|--/.test(r.mainlines[2].crowdText), "crowding with too little history stays unverified with its reason");
  ok(r.mainlines[3].crowdPct === null && r.mainlines[3].crowdText === "拥挤度未核验", "crowding never fetched → 未核验");
  ok(r.mainlines[4].sealed[0].code === "688203" && r.mainlines[4].broken.length === 0, "a clean board lists its leader and no laggards");
  ok(r.mainlines.every((m) => m.verdict && !BANNED.test(m.verdict)), "every mainline has a plain verdict");
  ok(/不追/.test(semi.verdict) && semi.alsoTrap === true && r.mainlines[4].alsoTrap === false, "a mainline that is also a trap says so: " + semi.verdict);
  {
    const crowded = core.themeBoard({ boards, pulse: null, crowding: { BK3: { pct: 97, text: "x" } } }).mainlines.find((m) => m.code === "BK3");
    ok(crowded.alsoTrap && /拥挤度 97%/.test(crowded.verdict) && !/炸板率/.test(crowded.verdict), "the also-a-trap verdict names the rule that actually fired (crowding), not another one: " + crowded.verdict);
    ok(/炸板率 \d+%/.test(semi.verdict), "…and for a broken-board trap it names the broken-board rate: " + semi.verdict);
  }

  // ---------- 2. 陷阱：三条规则，各带数字 ----------
  const names = r.traps.map((t) => t.name);
  ok(names.join(",") === "半导体,互联网服务,游戏", "traps ranked by number of reasons, then broken rate: " + names.join(","));
  const tSemi = r.traps[0];
  ok(tSemi.reasons.length === 2 && /炸板 2 家、封板 2 家，炸板率 50%/.test(tSemi.reasons.join("")) && /96%/.test(tSemi.reasons.join("")), "semi: broken rate + crowding, with numbers: " + tSemi.reasons.join(" / "));
  ok(/炸板 3 家、封板 1 家，炸板率 75%/.test(r.traps[1].reasons[0]), "internet: broken-board rate reason");
  ok(/板块涨 \+2\.20%/.test(r.traps[2].reasons[0]) && /主力净流出 11\.0 亿/.test(r.traps[2].reasons[0]), "games: rising on outflow reason: " + r.traps[2].reasons[0]);
  ok(r.traps.every((t) => /今天不在这个板块开新仓/.test(t.verdict) && !BANNED.test(t.verdict)), "trap verdict is an order");
  ok(r.asOf === "2026-12-11T02:15:00.000Z" && r.source === "eastmoney_clist" && r.flowLabel === "主力净流入", "asOf, source and the flow label ride along");
  ok(Object.isFrozen(r) && Object.isFrozen(r.mainlines[0]), "output is frozen");
}
// ---------- 3. 少于 3 个陷阱就只列触发的；没有就明说 ----------
{
  const calm = core.themeBoard({ boards: boards.filter((x) => x.name !== "游戏"), pulse: null, crowding: {}, asOf: "x" });
  ok(calm.status === "OK" && calm.traps.length === 0 && /今天没有板块触发/.test(calm.trapNote), "no pulse, no crowding, no rise-on-outflow → zero traps, said plainly");
  ok(calm.mainlines[0].ztCount === null && calm.mainlines[0].sealed.length === 0 && /涨停炸板名单未核验/.test(calm.mainlines[0].boardNote), "without the pulse sealed / broken are unverified, not zero");
}
// ---------- 4. 取不到：未核验 ----------
{
  ok(core.themeBoard(null).status === "UNVERIFIED" && core.themeBoard({ boards: [] }).status === "UNVERIFIED", "no boards → unverified");
  const few = core.themeBoard({ boards: boards.slice(0, 3) });
  ok(few.status === "UNVERIFIED" && few.mainlines.length === 0 && /只取到 3 个板块/.test(few.note), "fewer than five usable boards → unverified with the count");
  const noFlow = core.themeBoard({ boards: boards.map((x) => Object.assign({}, x, { netInflow: null })) });
  ok(noFlow.status === "UNVERIFIED" && /资金/.test(noFlow.note), "boards without any flow figure → unverified, not ranked by something else");
  const mixed = core.themeBoard({ boards, pulse, crowding });
  ok(!mixed.mainlines.concat(mixed.traps).some((m) => m.name === "没有资金数的板块"), "a board without a flow figure is never ranked");
}
// ---------- 5. 名称对齐：东财板块名带“行业 / 概念”后缀 ----------
{
  const r = core.themeBoard({ boards: [b("A", "电力行业", 1.5, 20), b("B", "半导体", 1, 10), b("C", "银行", 0.5, 5), b("D", "煤炭行业", 0.3, 3), b("E", "游戏", 0.2, 2)], pulse: { session: { empty: false, zt: [zt("600900", "长江电力", "电力", 1)], zb: [] }, sectors: [{ name: "电力", ztCount: 1, zbCount: 0, leaders: [{ code: "600900", name: "长江电力", streak: 1 }] }] }, crowding: {} });
  ok(r.mainlines[0].name === "电力行业" && r.mainlines[0].ztCount === 1 && r.mainlines[0].sealed[0].code === "600900", "“电力行业” matches the pulse's “电力”");
  ok(r.mainlines[1].ztCount === 0 && r.mainlines[1].zbCount === 0, "with a pulse present, a board with no limit-ups reads 0, not unverified");
}
// ---------- 6. 备用源（不带行业归属）：家数不能读成 0 ----------
{
  const degraded = { session: { empty: false, degraded: true, zt: [{ code: "688008", name: "澜起科技", streak: 1 }], zb: [] }, sectors: [] };
  const r = core.themeBoard({ boards, pulse: degraded, crowding: {} });
  ok(r.status === "OK" && r.mainlines[0].ztCount === null && r.mainlines[0].zbCount === null && r.mainlines[0].sealed.length === 0, "a fallback list without industries → counts are null, never a fake 0");
  ok(/备用/.test(r.mainlines[0].boardNote) && /不出数/.test(r.mainlines[0].boardNote), "the card says why the counts are missing: " + r.mainlines[0].boardNote);
  ok(!r.traps.some((t) => /炸板率/.test(t.reasons.join(""))), "no broken-board trap can fire from a list that cannot be mapped to boards");
}
console.log("[PASS] unit_theme_board: " + n + " assertions");
