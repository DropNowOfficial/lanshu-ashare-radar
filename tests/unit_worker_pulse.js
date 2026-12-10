#!/usr/bin/env node
"use strict";
/* U10 · /api/market-pulse：当日涨停池 / 炸板池、上一交易日名单 + 腾讯批量行情、板块归类、两融。
 * 接口只给原始行（带来源和时间），所有比率由内核算。上游应答是按公开结构手工构造的合成数据，不是真实行情。
 * 故障注入：东财不可用 → 新浪涨幅榜按各板涨跌幅限制推算；全部不可用 → 502，不编任何家数。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
let n = 0;
function ok(c, m) {
  if (!c) throw new Error("WORKER PULSE ASSERTION FAILED: " + m);
  n++;
}
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
function memKv() {
  const m = new Map();
  const puts = [];
  return { m, puts, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { puts.push(k); m.set(k, String(v)); }, delete: async (k) => void m.delete(k), list: async () => ({ keys: Array.from(m.keys()).map((name) => ({ name })), list_complete: true }) };
}
const bj = (s) => Date.parse(s + "+08:00");
const realNow = Date.now;
const setNow = (s) => { const t = bj(s); Date.now = () => t; };
const ztRow = (c, nm, zdp, hybk, lbc, zbc) => ({ c, n: nm, p: 11000, zdp, fbt: 93000, lbt: 100500, zbc: zbc || 0, lbc: lbc || 1, hybk, fund: 50000000, amount: 300000000 });
const zbRow = (c, nm, zdp, hybk) => ({ c, n: nm, p: 10500, zdp, fbt: 94500, zbc: 2, hybk, ztp: 11000 });
const POOLS = {
  zt: {
    20261211: [ztRow("600001", "样本一", 10.0, "半导体", 2), ztRow("600002", "样本二", 10.01, "半导体", 1), ztRow("688001", "样本三", 20.0, "半导体", 1), ztRow("300001", "样本四", 19.99, "算力", 3), ztRow("000001", "样本五", 9.98, "银行", 1)],
    20261210: [ztRow("600011", "昨一", 10.0, "半导体", 1), ztRow("600012", "昨二", 10.0, "煤炭", 1), ztRow("300011", "昨三", 20.0, "算力", 2), ztRow("000011", "昨四", 10.0, "银行", 1)],
    20261209: [ztRow("600021", "前一", 10.0, "电力", 1)],
  },
  zb: {
    20261211: [zbRow("600003", "炸一", 4.2, "半导体"), zbRow("300002", "炸二", -1.5, "算力")],
    20261210: [zbRow("600013", "昨炸一", 3.0, "半导体"), zbRow("000012", "昨炸二", -2.0, "银行")],
    20261209: [],
  },
};
const tencentLine = (sym, name, price, prev, pct, time) => { const f = new Array(50).fill(""); f[0] = "1"; f[1] = name; f[2] = sym.slice(2); f[3] = String(price); f[4] = String(prev); f[30] = time; f[32] = String(pct); return 'v_' + sym + '="' + f.join("~") + '";'; };
const SINA_ROWS = [
  { symbol: "sh600101", code: "600101", name: "新一", trade: "11.00", settlement: "10.00", changepercent: "10.000", high: "11.00" }, // 主板涨停
  { symbol: "sz300101", code: "300101", name: "新二", trade: "24.00", settlement: "20.00", changepercent: "20.000", high: "24.00" }, // 创业板涨停
  { symbol: "sh600102", code: "600102", name: "*ST新三", trade: "5.25", settlement: "5.00", changepercent: "5.000", high: "5.25" }, // ST 涨停
  { symbol: "bj920101", code: "920101", name: "新四", trade: "13.00", settlement: "10.00", changepercent: "30.000", high: "13.00" }, // 北交所涨停
  { symbol: "sh600103", code: "600103", name: "新五", trade: "10.95", settlement: "10.00", changepercent: "9.500", high: "11.00" }, // 摸过涨停，没封住
  { symbol: "sz300102", code: "300102", name: "新六", trade: "22.40", settlement: "20.00", changepercent: "12.000", high: "22.80" }, // 创业板 +12%，不是涨停
  { symbol: "sh688101", code: "688101", name: "新七", trade: "55.00", settlement: "50.00", changepercent: "10.000", high: "56.00" }, // 科创板 +10%，不是涨停
];

(async () => {
  const handler = await loadWorker();
  let em = "ok";
  let sina = "ok";
  let tencent = "ok";
  let margin = "ok";
  let holiday = null; // 这一天东财没有数据（节假日）
  let echo = null; // 线上实测（2026-12-11 02:26 北京）：开盘前按今天的日期去要，东财把上一交易日的名单原样返回
  const seen = [];
  global.fetch = async (u) => {
    const s = String(u);
    seen.push(s);
    const pool = /getTopic(ZT|ZB)Pool/.exec(s);
    if (pool) {
      if (em === "down") return new Response("x", { status: 502 });
      const date = Number((/[?&]date=(\d{8})/.exec(s) || [])[1]);
      if (echo && date === echo.ask) {
        const stale = POOLS[pool[1].toLowerCase()][echo.gives];
        return new Response(JSON.stringify({ rc: 0, data: { tc: stale.length, qdate: echo.qdate, pool: stale } }), { status: 200 });
      }
      const rows = date === holiday ? null : (POOLS[pool[1].toLowerCase()][date] || null);
      return new Response(JSON.stringify({ rc: 0, data: rows ? { tc: rows.length, qdate: date, pool: rows } : null }), { status: 200 });
    }
    if (/datacenter-web\.eastmoney\.com/.test(s)) {
      if (margin === "down") return new Response("x", { status: 500 });
      if (margin === "junk") return new Response(JSON.stringify({ result: { data: [{ DIM_DATE: "2026-12-10 00:00:00", RZRQYE: 12 }] } }), { status: 200 });
      return new Response(JSON.stringify({ result: { data: [{ DIM_DATE: "2026-12-10 00:00:00", RZRQYE: 1865230000000 }, { DIM_DATE: "2026-12-09 00:00:00", RZRQYE: 1869350000000 }] } }), { status: 200 });
    }
    if (/Market_Center\.getHQNodeData/.test(s)) {
      if (sina === "down") return new Response("x", { status: 500 });
      return new Response(/page=1&/.test(s) ? JSON.stringify(SINA_ROWS) : "[]", { status: 200 });
    }
    if (/qt\.gtimg\.cn/.test(s)) {
      if (tencent === "down") return new Response("x", { status: 500 });
      const syms = s.split("q=")[1].split(",");
      const body = syms.map((sym, i) => tencentLine(sym, "名" + i, 10 + i, 10, [6.5, -5.5, 2.0, 10.0, -7.0, 0.5][i % 6], "20261211100000")).join("\n");
      return new Response(new TextEncoder().encode(body), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
  const call = async (kv) => {
    const env = { ASSETS: { fetch: async () => new Response("ASSET") }, PORTFOLIO_KV: kv };
    const r = await handler.fetch(new Request("https://edge.test/api/market-pulse"), env);
    return { status: r.status, j: await r.json(), cache: r.headers.get("Cache-Control") };
  };

  // 1) 周五 10:00，东财可用
  {
    setNow("2026-12-11T10:00:00");
    const kv = memKv();
    seen.length = 0;
    const { status, j, cache } = await call(kv);
    ok(status === 200 && j.ok === true && j.today === "2026-12-11" && /max-age=\d+/.test(cache), "200 with today's Beijing date and a short cache");
    ok(j.session && j.session.date === "2026-12-11" && j.session.source === "eastmoney_zt_pool" && j.session.degraded === false, "session comes from the Eastmoney pools");
    ok(j.session.ztCount === 5 && j.session.zbCount === 2 && j.session.zt.length === 5 && j.session.zb.length === 2, "counts equal the pool lengths (5 sealed, 2 broken)");
    const r0 = j.session.zt.find((x) => x.code === "600001");
    ok(r0 && r0.name === "样本一" && r0.pct === 10 && r0.streak === 2 && r0.industry === "半导体" && r0.firstSealTime === "09:30:00" && r0.lastSealTime === "10:05:00" && r0.breakCount === 0 && r0.sealAmount === 50000000, "a row keeps code, name, pct, streak, industry, first/last seal time and seal amount");
    ok(j.session.zb[0].code === "600003" && j.session.zb[0].breakCount === 2 && j.session.zb[0].pct === 4.2, "broken-board rows keep their break count and current change");
    ok(j.prev && j.prev.date === "2026-12-10" && j.prev.zt.length === 4 && j.prev.zb.length === 2 && j.prev.source === "eastmoney_zt_pool", "previous session cohort = 2026-12-10 pools");
    ok(Object.keys(j.prev.quotes).length === 6 && j.prev.quotes["600011"].pct === 6.5 && j.prev.quotes["600011"].time === "20261211100000" && j.prev.quoteSource === "tencent_l1", "cohort members are quoted by Tencent in one batch, each with its own time");
    const semi = j.sectors.find((x) => x.name === "半导体");
    ok(semi && semi.ztCount === 3 && semi.zbCount === 1 && semi.leaders[0].code === "600001" && j.sectors[0].name === "半导体", "sectors: grouped by the pool's own industry field, most sealed first, highest streak leads");
    ok(j.margin && j.margin.date === "2026-12-10" && j.margin.balanceYi === 18652.3 && j.margin.chgYi === -41.2 && /两融/.test(j.margin.source), "T-1 margin balance with its real date and day-over-day change");
    ok(seen.some((s) => /getTopicZTPool.*date=20261211/.test(s)) && seen.some((s) => /getTopicZBPool.*date=20261210/.test(s)), "pools are requested by explicit date");
    ok(seen.filter((s) => /qt\.gtimg\.cn/.test(s)).length === 1, "one Tencent batch for six codes");
    ok(kv.puts.length === 0, "before 15:05 nothing is written to KV");
    ok(typeof j.asOf === "string" && !Number.isNaN(Date.parse(j.asOf)) && Array.isArray(j.tried), "payload carries asOf and the list of failed attempts");
  }
  // 2) 周一 09:20：今天的池子还没有 → session 为空；上一交易日跳过周末
  {
    setNow("2026-12-14T09:20:00");
    const { j } = await call(memKv());
    ok(j.today === "2026-12-14" && j.session && j.session.date === "2026-12-14" && j.session.ztCount === null && j.session.empty === true, "no pool yet today → counts are null (not 0)");
    ok(j.prev.date === "2026-12-11" && j.prev.zt.length === 5, "previous session skips the weekend (Friday)");
  }
  // 3) 节假日：上一个工作日没有数据 → 继续往前找
  {
    setNow("2026-12-11T10:00:00");
    holiday = 20261210;
    const { j } = await call(memKv());
    ok(j.prev.date === "2026-12-09" && j.prev.zt.length === 1 && j.prev.zb.length === 0, "a weekday with no pool is walked past (2026-12-09)");
    holiday = null;
  }
  // 4) 周六：没有当日 session
  {
    setNow("2026-12-12T11:00:00");
    const { j } = await call(memKv());
    ok(j.session === null && j.sessionNote && /周末/.test(j.sessionNote) && j.prev.date === "2026-12-11", "Saturday: no session, previous = Friday");
  }
  // 5) 15:05 之后：把当天名单写进 KV，一天只写一次
  {
    setNow("2026-12-11T15:10:00");
    const kv = memKv();
    await call(kv);
    await call(kv);
    ok(kv.puts.filter((k) => k === "pulse:cohort:2026-12-11").length === 1, "after 15:05 the day's cohort is stored exactly once");
    const saved = JSON.parse(kv.m.get("pulse:cohort:2026-12-11"));
    ok(saved.date === "2026-12-11" && saved.zt.length === 5 && saved.zb.length === 2 && saved.zt[0].code && saved.zt[0].name && Object.keys(saved.zt[0]).length === 2, "the stored cohort holds only codes and names");
  }
  // 6) 东财不可用 → 新浪涨幅榜：按各板涨跌幅限制推算，标 degraded；上一交易日名单从 KV 取
  {
    setNow("2026-12-11T10:00:00");
    em = "down";
    const kv = memKv();
    kv.m.set("pulse:cohort:2026-12-10", JSON.stringify({ date: "2026-12-10", zt: [{ code: "600011", name: "昨一" }, { code: "600012", name: "昨二" }, { code: "300011", name: "昨三" }], zb: [{ code: "600013", name: "昨炸一" }] }));
    const { status, j } = await call(kv);
    ok(status === 200 && j.session.source === "sina_hs_a" && j.session.degraded === true && /新浪/.test(j.session.note), "falls back to the Sina gainers list, flagged degraded");
    ok(j.session.zt.map((x) => x.code).join(",") === "600101,300101,600102,920101", "sealed = at the board's own limit: 10% main, 20% ChiNext, 5% ST, 30% BSE");
    ok(j.session.zb.map((x) => x.code).join(",") === "600103" && j.session.ztCount === 4 && j.session.zbCount === 1, "touched the limit but trades below it → broken; +12% ChiNext and +10% STAR are neither");
    ok(j.session.zt[0].industry === null && j.session.zt[0].streak === null && j.sectors.length === 0, "the fallback has no industry or streak, and none is invented");
    ok(j.prev.date === "2026-12-10" && j.prev.source === "kv_cohort" && j.prev.zt.length === 3 && Object.keys(j.prev.quotes).length === 4, "previous cohort replayed from KV and quoted live");
    ok(j.tried.some((t) => /eastmoney/.test(t)), "the failed Eastmoney attempt is listed");
    // 没有 KV 名单
    const bare = await call(memKv());
    ok(bare.j.prev === null && /上一交易日/.test(bare.j.prevNote), "no stored cohort → prev is null with a reason");
  }
  // 7) 全部不可用 → 502，不编数字
  {
    sina = "down";
    const { status, j } = await call(memKv());
    ok(status === 502 && j.ok === false && j.session === null && j.prev === null && j.tried.length >= 2, "everything down → 502 with the attempts listed and no numbers");
    sina = "ok";
    em = "ok";
  }
  // 8) 腾讯不可用 → 名单还在，行情为空并说明
  {
    tencent = "down";
    const { j } = await call(memKv());
    ok(j.prev.zt.length === 4 && Object.keys(j.prev.quotes).length === 0 && /腾讯/.test(j.prev.quoteNote), "Tencent down → cohort stays, quotes empty with a note");
    tencent = "ok";
  }
  // 9) 两融：取不到或数量级不对 → null
  {
    margin = "down";
    ok((await call(memKv())).j.margin === null, "margin endpoint down → null");
    margin = "junk";
    ok((await call(memKv())).j.margin === null, "an implausible balance is refused, not shown");
    margin = "ok";
  }
  // 10) 没有 KV 绑定也能工作
  {
    const env = { ASSETS: { fetch: async () => new Response("ASSET") } };
    const r = await handler.fetch(new Request("https://edge.test/api/market-pulse"), env);
    const j = await r.json();
    ok(r.status === 200 && j.session.ztCount === 5, "works without a KV binding");
  }
  // 开盘前：东财按今天的日期返回的是上一交易日的名单。不许把它标成今天的涨停池。
  for (const mode of [
    { name: "upstream says which day it answered for", qdate: 20261210 },
    { name: "upstream echoes the requested day, the rows are still yesterday's", qdate: 20261211 },
    { name: "upstream gives no day at all", qdate: undefined },
  ]) {
    setNow("2026-12-11T02:26:00");
    echo = { ask: 20261211, gives: 20261210, qdate: mode.qdate };
    const kv = memKv();
    const { status, j } = await call(kv);
    ok(status === 200 && j.today === "2026-12-11", "pre-open (" + mode.name + "): still answers");
    ok(j.session && j.session.empty === true && j.session.ztCount === null && j.session.zbCount === null && j.session.zt.length === 0 && j.session.zb.length === 0, "pre-open (" + mode.name + "): yesterday's list is not served as today's session");
    ok(/还没/.test(j.sessionNote) && j.sectors.length === 0, "pre-open (" + mode.name + "): the note says today's pool is not out yet, and no sector tally is built from it");
    ok(j.prev && j.prev.date === "2026-12-10" && j.prev.zt.length === 4 && j.prev.zb.length === 2, "pre-open (" + mode.name + "): the previous session keeps its own date and list");
    ok(kv.puts.length === 0, "pre-open (" + mode.name + "): nothing is archived");
    echo = null;
  }
  // 节假日的工作日 15:05 之后：回声名单不许按今天的日期存进 KV（否则下一个交易日的“昨涨停”就是错的）
  {
    setNow("2026-12-11T15:10:00");
    echo = { ask: 20261211, gives: 20261210, qdate: 20261211 };
    const kv = memKv();
    const { j } = await call(kv);
    ok(j.session.empty === true && kv.puts.filter((k) => /pulse:cohort/.test(k)).length === 0, "an echoed list is never archived under today's date");
    echo = null;
  }
  // 往回找上一交易日时碰到休市日：东财用更早一天的名单作答并写明是哪天的 → 日期必须跟着名单走
  {
    setNow("2026-12-11T10:00:00");
    echo = { ask: 20261210, gives: 20261209, qdate: 20261209 };
    const { j } = await call(memKv());
    ok(j.prev && j.prev.date === "2026-12-09" && j.prev.zt.length === 1 && j.prev.zt[0].code === "600021", "a list answered for another day is not filed under the day that was asked for");
    ok(j.session.empty === false && j.session.ztCount === 5, "today's own session is untouched by that");
    echo = null;
  }
  // 不能矫枉过正：今天和昨天恰好是同一批票、但封板时间不同，是真数据
  {
    setNow("2026-12-11T10:00:00");
    const keepZt = POOLS.zt[20261211], keepZb = POOLS.zb[20261211];
    POOLS.zt[20261211] = POOLS.zt[20261210].map((x) => Object.assign({}, x, { fbt: 93100, lbt: 93100, p: x.p + 1000 }));
    POOLS.zb[20261211] = POOLS.zb[20261210].map((x) => Object.assign({}, x, { fbt: 100000, p: x.p + 500 }));
    const { j } = await call(memKv());
    ok(j.session.empty === false && j.session.ztCount === 4 && j.session.zbCount === 2, "the same names sealing again today at different times are today's real session");
    POOLS.zt[20261211] = keepZt;
    POOLS.zb[20261211] = keepZb;
  }
  Date.now = realNow;
  console.log("[PASS] unit_worker_pulse: " + n + " assertions");
})().catch((e) => {
  Date.now = realNow;
  console.error(e.message || e);
  process.exit(1);
});
