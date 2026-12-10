#!/usr/bin/env node
"use strict";
/* 边缘 Worker v4.1+ 契约测试（GC-01 及后续批次的接口约定）。
 * 上游一律用录制格式的 mock：腾讯 fqkline 的 [日期, 开, 收, 高, 低, 量] 行格式取自 v3.3 套件里的真实样例。 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("WORKER V4.1 ASSERTION FAILED: " + msg);
  passed++;
}
function eq(a, b, msg) {
  ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}

async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}

function makeEnv() {
  const kv = new Map();
  return {
    kv,
    env: {
      PORTFOLIO_KV: {
        get: async (k) => (kv.has(k) ? kv.get(k) : null),
        put: async (k, v) => { kv.set(k, String(v)); },
        delete: async (k) => { kv.delete(k); }
      },
      ASSETS: { fetch: async (req) => new Response("ASSET:" + new URL(req.url).pathname, { status: 200 }) }
    }
  };
}

async function run() {
  // 0. 同源：worker.js 与 _worker.js 字节一致，且内联的解析器与 assets/symbol_resolver.js 没有漂移
  const w1 = fs.readFileSync(path.join(ROOT, "worker.js"), "utf8");
  const w2 = fs.readFileSync(path.join(ROOT, "_worker.js"), "utf8");
  ok(w1 === w2, "worker.js === _worker.js byte-for-byte");
  let syncClean = true;
  try {
    execFileSync(process.execPath, [path.join(ROOT, "scripts/sync_worker.js"), "--check"], { stdio: "pipe" });
  } catch (_e) {
    syncClean = false;
  }
  ok(syncClean, "scripts/sync_worker.js --check reports the inlined resolver is in sync");
  ok(!/function toMarketCode\(code\) \{\s*const raw = String/.test(w1), "the old prefix-guessing toMarketCode body is gone");

  const handler = await loadWorker();
  const { env } = makeEnv();
  const calls = [];
  const origFetch = global.fetch;
  const indexRows = [["2026-12-08", "3600.10", "3639.59", "3644.41", "3583.17", "463646977"], ["2026-12-09", "3630.07", "3635.07", "3644.24", "3613.72", "434697901"]];
  const stockRows = [["2026-12-08", "11.90", "12.16", "12.20", "11.85", "900000"], ["2026-12-09", "12.16", "11.93", "12.18", "11.90", "800000"]];
  global.fetch = async (urlStr) => {
    const u = String(urlStr);
    calls.push(u);
    if (u.includes("fqkline/get")) {
      const param = decodeURIComponent(u.split("param=")[1]);
      const [sym, per, , , , adj] = param.split(",");
      const isIndex = sym === "sh000001" || sym === "sh000300" || sym.startsWith("sz399");
      const rows = isIndex ? indexRows : stockRows;
      const node = {};
      // 腾讯对指数只回不复权节点；对个股按请求回 qfqday / hfqday / day
      node[isIndex || !adj ? per : adj + per] = rows;
      return new Response(JSON.stringify({ data: { [sym]: node } }), { status: 200 });
    }
    if (u.includes("mkline")) {
      const sym = decodeURIComponent(u.split("param=")[1]).split(",")[0];
      return new Response(JSON.stringify({ data: { [sym]: { m15: [["202612091445", "3630.0", "3632.0", "3633.0", "3629.0", "1000"]] } } }), { status: 200 });
    }
    if (u.includes("day/query")) {
      const sym = u.split("code=")[1];
      return new Response(JSON.stringify({ data: { [sym]: { data: [{ date: "20261209", prec: "3639.59", data: ["0930 3630.07 100"] }] } } }), { status: 200 });
    }
    if (u.includes("smartbox.gtimg.cn")) {
      return new Response('v_hint="sz~000034~\\u795e\\u5dde\\u6570\\u7801~szsm~GP-A^sh~512480~\\u534a\\u5bfc\\u4f53ETF\\u56fd\\u8054\\u5b89~bdtetfgla~ETF"', { status: 200 });
    }
    if (u.includes("CN_MarketData.getKLineData") && u.includes("bj899050")) {
      return new Response(JSON.stringify([
        { day: "2026-12-08", open: "796.10", high: "831.98", low: "795.17", close: "825.70", volume: "616616067" },
        { day: "2026-12-09", open: "821.35", high: "831.67", low: "810.11", close: "815.79", volume: "552652714" }
      ]), { status: 200 });
    }
    if (u.includes("qt.gtimg.cn")) {
      const list = u.split("q=")[1].split(",");
      const body = list.map((s) => `v_${s}="1~${s === "sh000001" ? "上证指数" : "平安银行"}~000001~${s === "sh000001" ? "3635.07" : "11.93"}~3639.59~3630.07~434697901~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~20261209150003~-4.52~-0.12~3644.24~3613.72~x";`).join("\n");
      return new Response(new TextEncoder().encode(body), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };

  async function get(pathAndQuery) {
    calls.length = 0;
    const resp = await handler.fetch(new Request("https://guanchao.test" + pathAndQuery), env);
    return { status: resp.status, json: await resp.json(), upstream: calls.slice() };
  }

  try {
    // 1. 事故原路径：指数必须带 sh 前缀打到上游，且不带复权参数
    const k1 = await get("/api/kline?code=sh000001&period=day&adj=qfq&count=120");
    eq(k1.status, 200, "index kline status");
    ok(k1.upstream.length === 1 && k1.upstream[0].includes("param=sh000001,day,,,120,") && !/qfq|hfq/.test(k1.upstream[0]), "index kline asks Tencent for sh000001 on the unadjusted node: " + k1.upstream[0]);
    eq(k1.json.symbol, "sh000001", "response echoes the canonical symbol");
    eq(k1.json.kind, "index", "response echoes the instrument kind");
    eq(k1.json.adj, "none", "index adjustment is none");
    eq(k1.json.bars.length, 2, "index bars parsed");
    eq(k1.json.bars[1].c, 3635.07, "index close is a 3,600-level number, not a 12-yuan stock price");
    ok(typeof k1.json.asOf === "string" && k1.json.source === "tencent_fqkline", "kline carries asOf + source for the freshness badge");

    // 2. 旧客户端仍发裸码 000001 / 000300：K 线接口按指数解析并标注 ambiguous
    const k2 = await get("/api/kline?code=000001&period=day&adj=qfq&count=120");
    ok(k2.upstream[0].includes("param=sh000001,day"), "bare 000001 on /api/kline resolves to the SSE index (pre-4.1 client compatibility)");
    eq(k2.json.symbol, "sh000001", "bare 000001 symbol echo");
    eq(k2.json.ambiguous, true, "bare 000001 is reported as ambiguous");
    const k3 = await get("/api/kline?code=000300&period=week");
    ok(k3.upstream[0].includes("param=sh000300,week,,,120,"), "bare 000300 resolves to CSI300 weekly");

    // 3. 平安银行仍可达：显式 sz000001 走个股前复权
    const k4 = await get("/api/kline?code=sz000001&period=day&adj=qfq&count=60");
    ok(k4.upstream[0].includes("param=sz000001,day,,,60,qfq"), "sz000001 requests the qfq stock node");
    eq(k4.json.kind, "stock", "sz000001 kind");
    eq(k4.json.symbol, "sz000001", "sz000001 symbol echo");
    eq(k4.json.ambiguous, false, "explicit symbol is not ambiguous");
    eq(k4.json.bars[1].c, 11.93, "Ping An close parsed from qfqday");
    const k5 = await get("/api/kline?code=600519&adj=hfq");
    ok(k5.upstream[0].includes("param=sh600519,day,,,120,hfq"), "ordinary stock hfq passthrough");

    // 4. 分钟与五日同样带前缀
    const k6 = await get("/api/kline?code=sh000001&period=15m&count=40");
    ok(k6.upstream[0].includes("param=sh000001,m15,,40"), "index minute kline uses sh000001");
    eq(k6.json.symbol, "sh000001", "minute kline symbol echo");
    const k7 = await get("/api/kline?code=sh000300&period=5d");
    ok(k7.upstream[0].endsWith("code=sh000300"), "5-day minute query uses sh000300");

    // 5. 历史区间（压力回放用）：日期校验 + 上限
    const k8 = await get("/api/kline?code=sh000300&period=day&start=2015-06-01&end=2016-02-29");
    ok(k8.upstream[0].includes("param=sh000300,day,2015-06-01,2016-02-29,800,"), "ranged request passes start/end and lifts the count cap: " + k8.upstream[0]);
    eq(k8.json.range.start, "2015-06-01", "range echoed");
    const k9 = await get("/api/kline?code=sh000300&start=2015-6-1&end=2016-02-29");
    eq(k9.status, 400, "malformed start date is rejected");
    const k10 = await get("/api/kline?code=sh000300&start=2016-03-01&end=2016-02-29");
    eq(k10.status, 400, "start after end is rejected");
    const k11 = await get("/api/kline?code=notacode");
    eq(k11.status, 400, "garbage code is rejected");
    eq(k11.json.error, "invalid_code", "garbage code error");

    // 6. 行情：指数与同号个股在同一批请求里互不覆盖
    const q1 = await get("/api/quotes?list=sh000001,sz000001");
    ok(q1.upstream[0].includes("q=sh000001,sz000001"), "quotes keep both prefixed symbols");
    ok(q1.json.lines.sh000001.includes("3635.07") && q1.json.lines.sz000001.includes("11.93"), "quote lines stay keyed by prefixed symbol");

    // 7. 健康检查
    const sr = await get("/api/search?q=%E7%A5%9E%E5%B7%9E%E6%95%B0%E7%A0%81");
    eq(sr.status, 200, "search endpoint status");
    ok(sr.json.ok && sr.json.items.some((x) => x.code === "000034" && x.name === "神州数码"), "Chinese stock name resolves to 000034 神州数码");
    const h = await get("/api/health");
    ok(h.json.ok && Array.isArray(h.json.endpoints) && h.json.endpoints.includes("/api/kline") && h.json.endpoints.includes("/api/search"), "health lists /api/kline and /api/search");
    eq(h.json.symbolResolver, "4.1.0", "health reports the inlined resolver version");
  } finally {
    global.fetch = origFetch;
  }

  console.log("=== WORKER V4.1 SUITE PASSED:", passed, "assertions ===");
}

run().catch((e) => { console.error(e); process.exit(1); });
