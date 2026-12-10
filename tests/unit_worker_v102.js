#!/usr/bin/env node
"use strict";
/* V10.2 · 边缘：① 离岸人民币只回一根当日日线时，用 meta.chartPreviousClose 当昨收（线上抓包的真实形态）；
 * ② /api/factors：每个用户的自建因子单独一个键，和账本键互不相干；口令锁、版本锁照旧。上游全部 mock，不联网。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("WORKER V10.2 ASSERTION FAILED: " + msg);
  passed++;
}
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
function makeEnv(extra) {
  const kv = new Map();
  return { kv, env: Object.assign({ PORTFOLIO_KV: { get: async (k) => (kv.has(k) ? kv.get(k) : null), put: async (k, v) => void kv.set(k, String(v)), delete: async (k) => void kv.delete(k), list: async () => ({ keys: Array.from(kv.keys()).filter((k) => k.startsWith("acct:")).map((name) => ({ name })), list_complete: true }) }, ASSETS: { fetch: async () => new Response("ASSET", { status: 200 }) } }, extra || {}) };
}
const req = (p, init) => new Request("https://edge.test" + p, init);
const put = (p, body, headers) => req(p, { method: "PUT", headers: Object.assign({ "content-type": "application/json" }, headers || {}), body: JSON.stringify(body) });

async function run() {
  const handler = await loadWorker();
  const origFetch = global.fetch;
  const T0 = 1796936400; // 行情时间
  const DAY0 = Math.floor(T0 / 86400) * 86400;
  // ================= 1. USDCNH：只有一根当日日线 =================
  {
    let fx = null;
    global.fetch = async (u) => {
      const s = String(u);
      if (/eastmoney\.com/.test(s)) return new Response("x", { status: 500 });
      if (/CNH=X/.test(s)) return new Response(JSON.stringify(fx), { status: 200 });
      // 其余指数：五根日线，chartPreviousClose 是 5 天前的 95（不许用它）
      return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 104.5, regularMarketTime: T0, chartPreviousClose: 95 }, timestamp: [0, 1, 2, 3, 4].map((i) => DAY0 - (4 - i) * 86400), indicators: { quote: [{ close: [100, 101, 102, 103, 104.5] }] } }] } }), { status: 200 });
    };
    const { env } = makeEnv();
    const get = async () => (await handler.fetch(req("/api/global"), env)).json();
    const item = (j, k) => j.items.find((x) => x.key === k);
    // 线上抓到的原样：timestamp 1 个、close 1 个、chartPreviousClose 6.674、previousClose null
    fx = { chart: { result: [{ meta: { regularMarketPrice: 6.68385, regularMarketTime: T0, chartPreviousClose: 6.674, previousClose: null }, timestamp: [DAY0], indicators: { quote: [{ close: [6.68385] }] } }] } };
    let j = await get();
    let cnh = item(j, "USDCNH");
    ok(cnh && cnh.price === 6.68385 && cnh.prevClose === 6.674 && Math.abs(cnh.chgPct - 0.15) < 0.005 && cnh.chgBasis === "prev_daily_close", "single daily bar + chartPreviousClose 6.674 → +0.15% (got " + JSON.stringify(cnh) + ")");
    ok(cnh.asOf === new Date(T0 * 1000).toISOString(), "the quote time is carried, so the FX → CSI 300 chain can use the leg");
    const sox = item(j, "SOX");
    ok(sox.prevClose === 103 && Math.abs(sox.chgPct - 1.46) < 0.005, "≥2 bars: still the previous daily close 103, never the 5-day-old chartPreviousClose 95 (got " + sox.prevClose + ")");
    // 一根日线、没有 chartPreviousClose / 是 0 / 不是数字 → 仍然是 null
    for (const cpc of [undefined, 0, -1, null, "6.674", NaN]) {
      fx = { chart: { result: [{ meta: { regularMarketPrice: 6.68385, regularMarketTime: T0, chartPreviousClose: cpc }, timestamp: [DAY0], indicators: { quote: [{ close: [6.68385] }] } }] } };
      cnh = item(await get(), "USDCNH");
      ok(cnh.chgPct === null && cnh.prevClose === null && cnh.chgBasis === null, "chartPreviousClose " + String(cpc) + " → change stays null");
    }
    // 五个时间戳里只有一个有效收盘：chartPreviousClose 是 5 天前的，不能用
    fx = { chart: { result: [{ meta: { regularMarketPrice: 6.68385, regularMarketTime: T0, chartPreviousClose: 6.5 }, timestamp: [0, 1, 2, 3, 4].map((i) => DAY0 - (4 - i) * 86400), indicators: { quote: [{ close: [null, null, null, null, 6.68385] }] } }] } };
    cnh = item(await get(), "USDCNH");
    ok(cnh.chgPct === null, "a 5-day range with one valid close is NOT the single-bar case: chartPreviousClose is 5 days old → null");
    // 唯一那根日线其实是昨天的（行情时间比它晚一整天）→ 它自己就是昨收
    fx = { chart: { result: [{ meta: { regularMarketPrice: 6.69, regularMarketTime: T0, chartPreviousClose: 6.5 }, timestamp: [DAY0 - 86400], indicators: { quote: [{ close: [6.68] }] } }] } };
    cnh = item(await get(), "USDCNH");
    ok(cnh.prevClose === 6.68 && Math.abs(cnh.chgPct - 0.15) < 0.005, "single bar from the previous session → that bar is the previous close (6.68), chartPreviousClose not needed");
    global.fetch = origFetch;
  }
  // ================= 2. /api/factors：独立键、版本锁、口令锁、账本字节不动 =================
  {
    const { env, kv } = makeEnv();
    const LEDGER5 = JSON.stringify({ schemaVersion: "4.1.0", account: "lanshu-master", rev: 5, updatedAt: "2026-12-10T03:00:00.000Z", holdings: [{ code: "000034", name: "神州数码", shares: 600, cost: 25.2 }], stars: ["000034"] });
    const LEDGER1 = JSON.stringify({ schemaVersion: "4.1.0", account: "family-elder", rev: 1, updatedAt: "2026-12-09T03:00:00.000Z", holdings: [], stars: [] });
    kv.set("acct:lanshu-master", LEDGER5);
    kv.set("acct:family-elder", LEDGER1);
    const before = JSON.stringify(Array.from(kv.entries()).filter(([k]) => k.startsWith("acct")));
    let r = await handler.fetch(req("/api/factors?account=lanshu-master"), env);
    let j = await r.json();
    ok(r.status === 200 && j.ok && j.rev === 0 && Array.isArray(j.factors) && j.factors.length === 0 && j.account === "lanshu-master", "nothing saved yet → an empty list at rev 0");
    const mine = [{ id: "f1", name: "我的缩量", expr: "ma(vol, 3) / ma(vol, 20)", dir: -1, note: "" }];
    r = await handler.fetch(put("/api/factors?account=lanshu-master", { baseRev: 0, factors: mine }), env);
    j = await r.json();
    ok(r.status === 200 && j.ok && j.rev === 1 && j.factors.length === 1 && j.factors[0].expr === mine[0].expr && j.factors[0].dir === -1, "saved at rev 1");
    ok(kv.has("factors:lanshu-master") && !kv.has("factors:family-elder"), "stored under its own per-user key");
    j = await (await handler.fetch(req("/api/factors?account=lanshu-master"), env)).json();
    ok(j.rev === 1 && j.factors[0].name === "我的缩量", "read back");
    j = await (await handler.fetch(req("/api/factors?account=family-elder"), env)).json();
    ok(j.rev === 0 && j.factors.length === 0, "another user does not see it");
    r = await handler.fetch(put("/api/factors?account=lanshu-master", { baseRev: 0, factors: [] }), env);
    j = await r.json();
    ok(r.status === 412 && j.error === "rev_conflict" && j.currentRev === 1, "a stale tab cannot overwrite: 412");
    for (const bad of [{ factors: "x" }, { factors: [{ name: "x", expr: "close;alert(1)", dir: 1 }] }, { factors: [{ name: "x", expr: "close", dir: 3 }] }, { factors: [{ name: "<b>", expr: "close", dir: 1 }] }, { factors: [{ name: "x", expr: "a".repeat(300), dir: 1 }] }, { factors: new Array(25).fill({ name: "x", expr: "close", dir: 1 }) }, { factors: [{ name: "x", expr: "close['constructor']", dir: 1 }] }]) {
      r = await handler.fetch(put("/api/factors?account=lanshu-master", Object.assign({ baseRev: 1 }, bad)), env);
      ok(r.status === 400, "refused whole: " + JSON.stringify(bad).slice(0, 70) + " → " + r.status);
    }
    ok(JSON.parse(kv.get("factors:lanshu-master")).rev === 1, "refused writes change nothing");
    ok((await handler.fetch(req("/api/factors?account=__registry"), env)).status === 400, "the registry account is reserved");
    ok((await handler.fetch(req("/api/factors?account=lanshu-master", { method: "DELETE" }), env)).status === 405, "no delete verb");
    ok(JSON.stringify(Array.from(kv.entries()).filter(([k]) => k.startsWith("acct"))) === before && kv.get("acct:lanshu-master") === LEDGER5 && kv.get("acct:family-elder") === LEDGER1, "ledger records (rev 5 and rev 1) are byte-identical after every factor read and write");
    const users = await (await handler.fetch(req("/api/users"), env)).json();
    ok(users.users.map((u) => u.key).sort().join(",") === "family-elder,lanshu-master", "the user directory is not polluted by factor keys");
    const health = await (await handler.fetch(req("/api/health"), env)).json();
    ok(health.endpoints.indexOf("/api/factors") >= 0 && health.version === "4.1.0", "health lists the endpoint; version unchanged");
    // 口令锁
    const locked = makeEnv({ ADMIN_PIN: "246810" });
    ok((await handler.fetch(req("/api/factors?account=lanshu-master"), locked.env)).status === 401, "with ADMIN_PIN set, reading needs the PIN");
    ok((await handler.fetch(put("/api/factors?account=lanshu-master", { baseRev: 0, factors: mine }), locked.env)).status === 401 && !locked.kv.has("factors:lanshu-master"), "…and so does writing");
    ok((await handler.fetch(put("/api/factors?account=lanshu-master", { baseRev: 0, factors: mine }, { "X-GuanChao-Pin": "246810" }), locked.env)).status === 200, "the right PIN writes");
    // 没绑 KV：读给空表，写明说没存上
    const noKv = { ASSETS: { fetch: async () => new Response("A") } };
    ok((await (await handler.fetch(req("/api/factors?account=a"), noKv)).json()).factors.length === 0 && (await handler.fetch(put("/api/factors?account=a", { baseRev: 0, factors: mine }), noKv)).status === 503, "no KV bound → read is empty, write says 503 instead of pretending");
  }
  console.log("Worker V10.2: " + passed + " assertions passed");
}
run().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
