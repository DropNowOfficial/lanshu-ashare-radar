#!/usr/bin/env node
"use strict";
/* U0 · 边缘端三件事：
 *   1) /api/catalyst：腾讯个股快讯(type=2) 与正式公告(type=0) 的只读快照；取不到就是 null（未核验），不是空列表。
 *   2) 账本写入的版本号：baseRev 为准，expectedRev 作为兼容别名。
 *   3) family-elder 与 lanshu-master 同一套 KV 口径：缺省返回空账本且不写 KV，已有记录原样返回。
 * 上游全部 mock，不联网。真实抓取的标题来自 tests/fixtures/live_20261210.json。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/live_20261210.json"), "utf8"));
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("WORKER U0 ASSERTION FAILED: " + msg);
  passed++;
}
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
function makeEnv() {
  const kv = new Map();
  return { kv, env: { PORTFOLIO_KV: { get: async (k) => (kv.has(k) ? kv.get(k) : null), put: async (k, v) => { kv.set(k, String(v)); }, delete: async (k) => { kv.delete(k); } }, ASSETS: { fetch: async () => new Response("ASSET", { status: 200 }) } } };
}
const J = (r) => r.json();
const req = (p, init) => new Request("https://edge.test" + p, init);
const post = (p, body) => req(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

(async () => {
  const handler = await loadWorker();
  // ---------- 1) /api/catalyst ----------
  {
    const env = makeEnv().env;
    const seen = [];
    let mode = "ok";
    global.fetch = async (u, init) => {
      const s = String(u);
      seen.push({ u: s, h: (init && init.headers) || {} });
      const m = s.match(/news\/info\/search\?symbol=([a-z]{2}\d{6})&page=1&n=(\d+)&type=(0|2)/);
      if (!/web\.ifzq\.gtimg\.cn/.test(s) || !m) return new Response("{}", { status: 404 });
      const list = (FIX.catalysts[m[1]] || {})["type" + m[3]] || [];
      if (mode === "html") return new Response("<html>blocked</html>", { status: 200 });
      if (mode === "notice_down" && m[3] === "0") return new Response("x", { status: 520 });
      if (mode === "down") return new Response("x", { status: 520 });
      // 两种见过的包法都要认：{data:{data:[...]}} 与 {data:[...]}
      const items = list.map((x, i) => ({ id: "n" + i, title: m[3] === "2" && i === 0 ? "<em>" + x.title + "</em>" : x.title, time: x.time, url: "https://example.invalid/" + i }));
      const body = m[3] === "2" ? { code: 0, data: { total_num: items.length, data: items } } : { code: 0, data: items };
      return new Response(JSON.stringify(body), { status: 200 });
    };
    let r = await handler.fetch(req("/api/catalyst?code=sz000034"), env);
    let j = await J(r);
    ok(r.status === 200 && j.ok === true && j.symbol === "sz000034" && j.source === "tencent_news_search", "catalyst answers with symbol and source");
    ok(Array.isArray(j.catalysts) && j.catalysts.length === 2 && j.catalysts[0].time === "2026-12-10 11:00:57" && j.catalysts[0].title === "神州数码遭大额净卖出，估值消化压力显著", "type=2 flashes kept verbatim, markup stripped (got " + JSON.stringify(j.catalysts && j.catalysts[0]) + ")");
    ok(Array.isArray(j.notices) && j.notices.length === 1 && j.notices[0].title === "神州数码：股票交易异常波动公告", "type=0 notices from the bare-array shape");
    ok(j.status.catalysts === "ok" && j.status.notices === "ok" && typeof j.asOf === "string", "per-list status and asOf");
    const calls = seen.filter((x) => /news\/info\/search/.test(x.u));
    ok(calls.length === 2 && calls.every((x) => /gu\.qq\.com/.test(String(x.h.Referer || "")) && /Mozilla/.test(String(x.h["User-Agent"] || ""))), "both lists fetched with browser UA and gu.qq.com referer");
    r = await handler.fetch(req("/api/catalyst?code=688203"), env);
    j = await J(r);
    ok(r.status === 200 && j.symbol === "sh688203" && j.catalysts.length === 3 && j.notices.length === 2, "bare 6-digit code is resolved to its exchange prefix");
    r = await handler.fetch(req("/api/catalyst?code=sh600000"), env);
    j = await J(r);
    ok(r.status === 200 && j.catalysts.length === 0 && j.status.catalysts === "ok", "verified empty list is [] with status ok");
    mode = "notice_down";
    r = await handler.fetch(req("/api/catalyst?code=sz000034"), env);
    j = await J(r);
    ok(r.status === 200 && j.catalysts.length === 2 && j.notices === null && j.status.notices === "failed", "one list down → that list is null (unverified), the other still served");
    mode = "html";
    r = await handler.fetch(req("/api/catalyst?code=sz000034"), env);
    j = await J(r);
    ok(r.status === 502 && j.ok === false && j.catalysts === null && j.notices === null, "non-JSON from upstream → 502 with nulls, nothing invented");
    mode = "down";
    r = await handler.fetch(req("/api/catalyst?code=sz000034"), env);
    ok(r.status === 502, "both lists down → 502");
    r = await handler.fetch(req("/api/catalyst?code=abc"), env);
    ok(r.status === 400, "bad code → 400");
    r = await handler.fetch(req("/api/catalyst?code=sz000034", { method: "POST" }), env);
    ok(r.status === 405, "read-only: POST refused");
    const h = await J(await handler.fetch(req("/api/health"), env));
    ok(h.endpoints.indexOf("/api/catalyst") >= 0, "health lists the endpoint");
  }
  // ---------- 2) expectedRev 作为 baseRev 的兼容别名 ----------
  {
    const { env } = makeEnv();
    const cur = await J(await handler.fetch(req("/api/portfolio?account=lanshu-master"), env));
    let r = await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: cur.holdings, stars: cur.stars, expectedRev: cur.rev }), env);
    let j = await J(r);
    ok(r.status === 200 && j.rev === cur.rev + 1, "expectedRev equal to the cloud rev is accepted");
    r = await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: cur.holdings, stars: cur.stars, expectedRev: cur.rev }), env);
    ok(r.status === 412, "stale expectedRev is refused exactly like a stale baseRev (got " + r.status + ")");
    r = await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: cur.holdings, stars: cur.stars, baseRev: cur.rev + 1, expectedRev: 0 }), env);
    ok(r.status === 200, "when both are sent, baseRev wins");
  }
  // ---------- 3) family-elder：缺省返回空账本且不写 KV，已有记录原样返回 ----------
  {
    const { env, kv } = makeEnv();
    const seed = await J(await handler.fetch(req("/api/portfolio?account=family-elder"), env));
    ok(seed.account === "family-elder" && seed.rev === 0 && Array.isArray(seed.holdings) && seed.holdings.length === 0, "missing record → an empty ledger at rev 0");
    ok(!kv.has("acct:family-elder") && kv.size === 0, "reading a missing record writes nothing to KV");
    const mine = Object.assign({}, seed, { rev: 9, updatedAt: "2026-12-10T06:00:00.000Z", holdings: [{ code: "688203", name: "海正生材", pod: "SWING", shares: 3000, totalShares: 3000, availableShares: 3000, lockedBuyShares: 0, cost: 17.1, bareAvgYuan: 17.1, mwaCostPoolCents: 5130000, buyCostPoolCents: 13680000, cycleBuyCostCents: 13680000, cycleSellNetCents: 10300000, cycleDivNetCents: 0, realizedPnlCents: 1750000, lots: [{ id: "a", ts: "2026-12-01 10:00", type: "BUY", shares: 8000, priceCents: 1710, feeCents: 3420, totalCents: 13683420 }, { id: "b", ts: "2026-12-10 10:40", type: "SELL", shares: 5000, priceCents: 2074, feeCents: 7700, totalCents: 10362300 }] }], stars: ["688203"] });
    kv.set("acct:family-elder", JSON.stringify(mine));
    const back = await J(await handler.fetch(req("/api/portfolio?account=family-elder"), env));
    ok(back.rev === 9 && back.holdings.length === 1 && back.holdings[0].code === "688203" && back.holdings[0].shares === 3000 && back.holdings[0].lots.length === 2, "an existing family record is returned as stored, never replaced by the seed");
    const saved = await handler.fetch(post("/api/portfolio?account=family-elder", { holdings: back.holdings, stars: back.stars, baseRev: 9 }), env);
    const sj = await J(saved);
    ok(saved.status === 200 && sj.rev === 10 && JSON.parse(kv.get("acct:family-elder")).holdings[0].lots.length === 2, "family writes persist to KV with lots intact");
    const master = await J(await handler.fetch(req("/api/portfolio?account=lanshu-master"), env));
    ok(master.holdings.every((x) => x.code !== "688203"), "the two ledgers stay separate");
  }
  console.log("=== WORKER U0 SUITE PASSED: " + passed + " assertions ===");
})().catch((e) => {
  console.error(String((e && e.stack) || e));
  process.exit(1);
});
