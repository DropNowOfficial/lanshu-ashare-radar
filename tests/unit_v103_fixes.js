#!/usr/bin/env node
"use strict";
/* V10.3 · 三个线上手机问题的修复 + 零门槛量化阶梯的内核部分。全程不联网。
 *
 *   A1 池外持仓拿到未复权日线后整场「价位未核验」（000034 那次）：
 *      边缘日线：腾讯主域名 → 备用域名 → KV 里的前复权归档 eod:<symbol> → 最后才是新浪（未复权、标 degraded）；
 *      保存账本后在后台补建归档（ctx.waitUntil，不拖慢保存，不改账本）；未复权日线不许覆盖已有的前复权归档；
 *      前端拿到 degraded 日线后隔 20 秒、90 秒各再要一次前复权，最多两次。
 *      风险预算：价位未核验的波段持仓不再按 0 元记，按成本（没登记成本按现价）下方 7% 保守预留，并写明
 *      「含 N 只未核验持仓按 7% 保守预留」。
 *   A2 隔夜科技重挫：纳指 100 / VIX 进外盘读数；四个条件任一成立就是 SEVERE_TECH_HEADWIND；
 *      000034 / 688008 / 688981 被识别为关联标的；每只关联持仓有一条点名驱动与纪律的警示。
 *   A3 手机上讲堂球默认贴右缘：这里钉住源码与样式里的关键开关（行为在 tests/e2e/v103_flow.js 里实测）。
 *   B  十项体检的中文主名 + 一句比方；中文积木 5 × 4 × 2 = 40 种组合全部拼得出合法公式；
 *      沪深300 是一列真实数据（hs300），不是把上证改个名字；讲堂第 23、24 讲与页面文案用「练习册 / 隔离 / 真题卷」的比方。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("V10.3 ASSERTION FAILED: " + msg);
  passed++;
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps === undefined ? 0.011 : eps);

/* ============================================================ A1 · 边缘日线三级来源 ============================================================ */
function days(n, end) {
  const out = [];
  let t = Date.parse(end + "T00:00:00Z");
  while (out.length < n) {
    const d = new Date(t);
    if (d.getUTCDay() % 6 !== 0) out.unshift(d.toISOString().slice(0, 10));
    t -= 86400000;
  }
  return out;
}
const DAYS = days(60, "2026-12-09");
const px = (i) => +(20 + i * 0.1).toFixed(2);
const tencentRows = () => DAYS.map((d, i) => [d, String(px(i)), String(px(i) + 0.03), String(px(i) + 0.2), String(px(i) - 0.2), String(1000 + i)]);
const sinaBody = () => JSON.stringify(DAYS.map((d, i) => ({ day: d, open: String(px(i) * 2), high: String(px(i) * 2 + 1), low: String(px(i) * 2 - 1), close: String(px(i) * 2 + 0.3), volume: String(100000 + i) })));
// 归档里的前复权日线：价格和腾讯那份不同（好认），最后一根是 12-09
const archiveBars = (n) => DAYS.slice(-n).map((d, i) => ({ d, o: 30 + i, h: 31 + i, l: 29 + i, c: 30.5 + i, v: 5000 + i }));

async function workerKline() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  const handler = (await import("data:text/javascript;base64," + src.toString("base64"))).default;
  const mkEnv = () => {
    const kv = new Map();
    const puts = [];
    return { kv, puts, env: { PORTFOLIO_KV: { get: async (k) => (kv.has(k) ? kv.get(k) : null), put: async (k, v) => { puts.push(k); kv.set(k, String(v)); }, delete: async (k) => void kv.delete(k), list: async (o) => ({ keys: Array.from(kv.keys()).filter((k) => k.startsWith((o && o.prefix) || "")).map((name) => ({ name })), list_complete: true }) }, ASSETS: { fetch: async () => new Response("ASSET") } } };
  };
  const origFetch = global.fetch;
  const origNow = Date.now;
  let main = "ok", alt = "ok", sina = "ok";
  let calls = [];
  let gate = null; // 设了它，腾讯的应答就卡住，直到 gate.open()
  global.fetch = async (u) => {
    const s = String(u);
    calls.push(s);
    const isMain = /\/\/web\.ifzq\.gtimg\.cn\//.test(s);
    const isAlt = /\/\/ifzq\.gtimg\.cn\//.test(s);
    if (isMain || isAlt) {
      if (gate) await gate.wait;
      const mode = isMain ? main : alt;
      if (mode === "http500") return new Response("oops", { status: 500 });
      if (mode === "throw") throw new TypeError("network connection lost");
      if (mode === "empty") return new Response(JSON.stringify({ code: 0, data: {} }), { status: 200 });
      const m = s.match(/param=([a-z]{2}\d{6}),(day|week|month),[^,]*,[^,]*,\d+,(\w*)/);
      return new Response(JSON.stringify({ code: 0, data: { [m[1]]: { [(m[3] || "") + m[2]]: tencentRows() } } }), { status: 200 });
    }
    if (/sina\.com\.cn/.test(s)) return sina === "down" ? new Response("x", { status: 503 }) : new Response(sinaBody(), { status: 200 });
    return new Response("{}", { status: 404 });
  };
  const kline = async (env, q) => {
    calls = [];
    const r = await handler.fetch(new Request("https://edge.test/api/kline?" + q), env, { waitUntil() {} });
    return { status: r.status, j: await r.json() };
  };
  const hosts = () => calls.map((u) => (/\/\/web\.ifzq/.test(u) ? "main" : /\/\/ifzq/.test(u) ? "alt" : /sina/.test(u) ? "sina" : "?")).join(">");
  try {
    // ---------- ② 主域名抖了：换备用域名再要一次前复权 ----------
    for (const mode of ["http500", "throw", "empty"]) {
      const { env } = mkEnv();
      main = mode; alt = "ok"; sina = "ok";
      const r = await kline(env, "code=sz000034&count=60");
      ok(r.status === 200 && r.j.source === "tencent_fqkline_alt" && r.j.adj === "qfq" && !r.j.degraded && r.j.bars.length === 60 && r.j.bars[59].c === +(px(59) + 0.03).toFixed(2), "main host " + mode + " → the alt host answers with qfq bars, not degraded");
      ok(hosts() === "main>alt", "main host " + mode + " → asked main, then alt, and never Sina: " + hosts());
    }
    {
      const { env } = mkEnv();
      main = "ok";
      const r = await kline(env, "code=sz000034&count=60");
      ok(r.j.source === "tencent_fqkline" && hosts() === "main", "healthy main host: one request, no retry");
      main = "http500"; alt = "http500"; sina = "ok";
      const idx = await kline(env, "code=sh000300&count=60");
      ok(hosts() === "main>sina" && idx.j.adj === "none", "an index (no adjustment wanted) is not retried on the alt host: " + hosts());
    }
    // ---------- ③ 两个腾讯域名都不行：先用 KV 里的前复权归档，新浪排在它后面 ----------
    for (const mode of ["http500", "throw", "empty"]) {
      const { env, kv } = mkEnv();
      main = mode; alt = mode; sina = "ok";
      kv.set("eod:sz000034", JSON.stringify({ symbol: "sz000034", kind: "stock", adj: "qfq", asOf: "2026-12-09T07:35:00.000Z", lastBarDate: "2026-12-09", bars: archiveBars(40) }));
      const r = await kline(env, "code=sz000034&count=30");
      ok(r.status === 200 && r.j.ok && r.j.source === "kv_eod_qfq" && r.j.adj === "qfq" && r.j.degraded === false, "both Tencent hosts " + mode + " + a qfq archive → served from the archive as qfq, not degraded");
      ok(r.j.bars.length === 30 && r.j.bars[29].d === "2026-12-09" && r.j.bars[29].c === 30.5 + 39 && r.j.archive.lastBarDate === "2026-12-09" && r.j.archive.asOf === "2026-12-09T07:35:00.000Z", "the archive's own bars come back, with its date and timestamp");
      ok(hosts() === "main>alt" && r.j.attempts.map((a) => a.source).join(">") === "tencent_fqkline>tencent_fqkline_alt>kv_eod_qfq", "Sina is never asked when the archive can answer: " + hosts());
    }
    {
      // 归档是 15:30 之前存的：当天那根还没收盘，不能给
      const { env, kv } = mkEnv();
      main = alt = "http500";
      kv.set("eod:sz000034", JSON.stringify({ symbol: "sz000034", adj: "qfq", asOf: "2026-12-09T05:00:00.000Z", bars: archiveBars(40) }));
      const r = await kline(env, "code=sz000034&count=30");
      ok(r.j.source === "kv_eod_qfq" && r.j.bars[r.j.bars.length - 1].d === "2026-12-08", "an archive saved before 15:30 does not hand out today's unfinished bar");
      const wk = await kline(env, "code=sz000034&period=week&count=30");
      ok(wk.j.source === "kv_eod_qfq" && wk.j.period === "week" && wk.j.bars.length >= 6 && wk.j.bars.length <= 9, "weekly bars are aggregated from the same archive (" + wk.j.bars.length + ")");
      const rg = await kline(env, "code=sz000034&start=2026-12-01&end=2026-12-05");
      ok(rg.j.source === "kv_eod_qfq" && rg.j.bars.every((b) => b.d >= "2026-12-01" && b.d <= "2026-12-05") && rg.j.bars.length === 4, "a ranged request is cut from the archive");
    }
    // ---------- ④ 归档没有 / 归档是未复权的：这才换新浪，如实标未复权 + degraded ----------
    {
      const { env, kv } = mkEnv();
      main = alt = "http500"; sina = "ok";
      const none = await kline(env, "code=sz000034&count=60");
      ok(none.j.source === "sina_kline_fallback" && none.j.adj === "none" && none.j.degraded === true && hosts() === "main>alt>sina" && none.j.attempts.some((a) => a.source === "kv_eod_qfq" && a.ok === false && a.error === "no_qfq_archive"), "no archive → Sina, labelled unadjusted + degraded, and the attempts list says the archive was empty");
      kv.set("eod:sz000034", JSON.stringify({ symbol: "sz000034", adj: "none", asOf: "2026-12-09T07:35:00.000Z", bars: archiveBars(40) }));
      const raw = await kline(env, "code=sz000034&count=60");
      ok(raw.j.source === "sina_kline_fallback" && raw.j.degraded === true, "an unadjusted archive is never passed off as qfq");
      sina = "down";
      const dead = await kline(env, "code=sz000034&count=60");
      ok(dead.status === 502 && dead.j.error === "all_upstreams_failed" && !("bars" in dead.j), "everything down and no qfq archive → structured 502, no invented bars");
    }

    // ---------- 保存账本后在后台补建前复权归档 ----------
    {
      const { env, kv, puts } = mkEnv();
      main = "ok"; alt = "ok"; sina = "ok";
      Date.now = () => Date.parse("2026-12-10T12:00:00.000Z"); // 北京 20:00：当天日线已收盘
      kv.set("eod:sh688008", JSON.stringify({ symbol: "sh688008", adj: "qfq", asOf: "2026-12-09T07:35:00.000Z", bars: archiveBars(40) }));
      let release;
      gate = { wait: new Promise((res) => (release = res)) };
      const waits = [];
      const body = { baseRev: 0, holdings: [{ code: "000034", name: "神州数码", shares: 600, cost: 25.2 }, { code: "688008", name: "澜起科技", shares: 200, cost: 150 }], stars: ["000977"] };
      calls = [];
      const res = await handler.fetch(new Request("https://edge.test/api/portfolio?account=lanshu-master", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env, { waitUntil: (p) => waits.push(p) });
      const saved = await res.json();
      ok(res.status === 200 && saved.ok && saved.rev === 1 && saved.holdings.length === 2, "the save answers 200 while the upstream is still hanging (the warm-up does not block it)");
      ok(waits.length === 1 && typeof waits[0].then === "function" && !kv.has("eod:sz000034"), "the warm-up was handed to ctx.waitUntil and has not finished yet");
      const ledgerBytes = kv.get("acct:lanshu-master");
      release();
      gate = null;
      await Promise.all(waits);
      const a34 = JSON.parse(kv.get("eod:sz000034"));
      ok(a34.adj === "qfq" && a34.bars.length === 60 && a34.lastBarDate === "2026-12-09" && JSON.parse(kv.get("eod:sz000977")).adj === "qfq", "after the background task: qfq archives exist for the new off-pool holding and the new star");
      ok(JSON.parse(kv.get("eod:sh688008")).bars.length === 40 && !calls.some((u) => /sh688008/.test(u)), "a holding that already has a qfq archive is not fetched again");
      ok(kv.get("acct:lanshu-master") === ledgerBytes && puts.filter((k) => k.startsWith("acct")).join() === "acct:lanshu-master", "the warm-up writes eod:* only — the ledger record is exactly what the save wrote");
      // 之后腾讯全挂：这只池外持仓仍然拿得到前复权日线
      main = alt = "http500";
      const later = await kline(env, "code=000034&count=60");
      ok(later.j.source === "kv_eod_qfq" && later.j.adj === "qfq" && later.j.degraded === false && later.j.bars.length === 60, "next time Tencent is down, the off-pool holding still gets qfq bars from its archive");
      // 补档失败不影响保存
      main = alt = "throw"; sina = "down";
      const w2 = [];
      const res2 = await handler.fetch(new Request("https://edge.test/api/portfolio?account=lanshu-master", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({}, body, { baseRev: 1, stars: ["000977", "002230"] })) }), env, { waitUntil: (p) => w2.push(p) });
      ok(res2.status === 200 && (await res2.json()).rev === 2, "a save still succeeds when every upstream is down");
      await Promise.all(w2);
      ok(!kv.has("eod:sz002230"), "…and no archive is invented for the symbol that could not be fetched");
      // 没有 ctx（老调用方式）也不报错
      const res3 = await handler.fetch(new Request("https://edge.test/api/portfolio?account=lanshu-master", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({}, body, { baseRev: 2 })) }), env);
      ok(res3.status === 200, "a save without an execution context still works");
    }
    // ---------- 未复权日线不许覆盖已有的前复权归档 ----------
    {
      const { env, kv } = mkEnv();
      const good = JSON.stringify({ symbol: "sh600176", kind: "stock", adj: "qfq", asOf: "2026-12-08T07:35:00.000Z", lastBarDate: "2026-12-08", bars: archiveBars(40).slice(0, 39) });
      kv.set("eod:sh600176", good);
      main = alt = "empty"; sina = "ok"; // 腾讯答了但是空的 → 归档流水线只拿得到新浪的未复权日线
      const out = await handler.scheduled({ cron: "35 7 * * 1-5", scheduledTime: Date.parse("2026-12-09T07:35:00.000Z") }, env, { waitUntil() {} });
      ok(out.attempted >= 7 && kv.get("eod:sh600176") === good, "the EOD pipeline keeps a qfq archive when all it could fetch is unadjusted Sina data");
      ok(JSON.parse(kv.get("eod:sh000300")).adj === "none" && JSON.parse(kv.get("eod:sh000300")).bars.length === 60, "…while an index (which has no adjustment) is archived normally");
      ok(out.paper && out.paper.ok === true && out.paper.accounts === 0, "the cron result carries the simulator summary (nothing enrolled here)");
    }
    const health = await (await handler.fetch(new Request("https://edge.test/api/health"), mkEnv().env)).json();
    ok(JSON.stringify(health).indexOf("/api/paper") > 0, "/api/health lists the new endpoint");
  } finally {
    global.fetch = origFetch;
    Date.now = origNow;
  }
}

/* ============================================================ A1 · 前端自愈：最多两次 ============================================================ */
async function feedHeal() {
  const origFetch = global.fetch;
  global.window = { location: { origin: "http://edge.test", protocol: "http:" } };
  let responder = null;
  const urls = [];
  global.fetch = async (u) => {
    urls.push(String(u));
    return { ok: true, status: 200, json: async () => responder(String(u)) };
  };
  const feed = require(path.join(ROOT, "assets/feed_engine.js"));
  try {
    ok(feed.QFQ_HEAL_DELAYS_MS.join() === "20000,90000", "the two re-fetches are spaced 20 s and 90 s");
    const timers = [];
    const setTimer = (fn, ms) => timers.push({ fn, ms });
    const tick = async () => { const t = timers.shift(); await t.fn(); };
    const good = () => { const b = [{ d: "2026-12-09", o: 1, h: 1, l: 1, c: 1 }]; b.adj = "qfq"; return { bars: b, degraded: false, source: "tencent_fqkline_alt" }; };
    const bad = () => { const b = [{ d: "2026-12-09", o: 1, h: 1, l: 1, c: 1 }]; b.adj = "none"; b.degraded = true; return { bars: b, degraded: true, source: "sina_kline_fallback" }; };
    // 第一次还是未复权，第二次要到了
    {
      const pulls = [];
      const seq = [bad, good];
      let got = null, gaveUp = false;
      const started = feed.scheduleQfqRefetch("000034", (bars, info) => (got = { bars, info }), { setTimer, fetchBars: async (s) => { pulls.push(s); return seq.shift()(); }, onGiveUp: () => (gaveUp = true) });
      ok(started === true && timers.length === 1 && timers[0].ms === 20000 && pulls.length === 0, "a heal round starts with one timer at 20 s; nothing is fetched immediately");
      ok(feed.scheduleQfqRefetch("sz000034", () => {}, { setTimer, fetchBars: async () => good() }) === false && timers.length === 1, "the same stock is not queued twice while a round is running");
      await tick();
      ok(pulls.join() === "sz000034" && got === null && timers.length === 1 && timers[0].ms === 90000, "first re-fetch still unadjusted → one more timer at 90 s");
      await tick();
      ok(pulls.length === 2 && got && got.bars.adj === "qfq" && got.info.attempt === 2 && got.info.source === "tencent_fqkline_alt" && !gaveUp && timers.length === 0, "second re-fetch brings qfq bars → handed to the caller, round over");
    }
    // 两次都不行：到此为止，绝不来第三次
    {
      let pulls = 0, got = null, gave = null;
      feed.scheduleQfqRefetch("000034", () => (got = true), { setTimer, delaysMs: [1, 2, 3, 4, 5], fetchBars: async () => { pulls++; if (pulls === 1) throw new Error("edge_http_502"); return bad(); }, onGiveUp: (x) => (gave = x) });
      ok(timers[0].ms === 1, "custom delays are honoured");
      await tick();
      await tick();
      ok(pulls === 2 && got === null && gave && gave.attempts === 2 && timers.length === 0, "a failed and a still-degraded attempt → gives up after exactly two re-fetches, even when five delays were offered");
      ok(feed.scheduleQfqRefetch("000034", () => {}, { setTimer, fetchBars: async () => good() }) === true, "after a round ends the stock can be queued again");
      await tick();
    }
    ok(feed.scheduleQfqRefetch("", () => {}, { setTimer }) === false && feed.scheduleQfqRefetch("000034", null, { setTimer }) === false && timers.length === 0, "no code or no callback → nothing is scheduled");
    // 默认取数路径：真的向边缘要前复权日线，并且认得出 degraded
    {
      const rows = DAYS.map((d, i) => ({ d, o: px(i), h: px(i) + 0.2, l: px(i) - 0.2, c: px(i) + 0.03, v: 1000 }));
      const answers = [{ ok: true, symbol: "sz000977", kind: "stock", adj: "none", degraded: true, source: "sina_kline_fallback", bars: rows }, { ok: true, symbol: "sz000977", kind: "stock", adj: "qfq", degraded: false, source: "kv_eod_qfq", bars: rows }];
      responder = () => answers.shift();
      let got = null;
      urls.length = 0;
      feed.scheduleQfqRefetch("000977", (bars, info) => (got = { bars, info }), { setTimer });
      await tick();
      ok(got === null && /\/api\/kline\?code=sz000977&period=day&adj=qfq&count=120/.test(urls[0]), "the default path asks the edge for qfq day bars: " + urls[0]);
      await tick();
      ok(got && got.bars.length === 60 && got.bars.adj === "qfq" && !got.bars.degraded && got.info.source === "kv_eod_qfq" && urls.length === 2, "the archive-backed answer is accepted as verified qfq bars");
    }
    const ui = read("assets/terminal_ui.js");
    ok(/t\.degraded && \(s\.enrichedKlineSet\.delete\(e\), \(s\.klineRetryAt\[e\] = Date\.now\(\) \+ 3e5\), healDegradedBars\(e\)\)/.test(ui) && /F\.scheduleQfqRefetch\(/.test(ui), "the page starts a heal round whenever a degraded daily series arrives");
  } finally {
    global.fetch = origFetch;
    delete global.window;
  }
}

/* ============================================================ A1 · 7% 保守预留 ============================================================ */
function reserve() {
  const K = require(path.join(ROOT, "assets/decision_kernel.js")).core;
  const OS = require(path.join(ROOT, "assets/account_risk_os.js"));
  const C = require(path.join(ROOT, "assets/v10_controller.js")).core;
  ok(K.RESERVE.PCT === 7, "the conservative reserve is 7%");
  const r = K.unverifiedReserve({ shares: 600, cost: 25.2, px: 24.1 });
  ok(r.ok && r.basis === "cost" && r.pct === 7 && r.refYuan === 25.2 && near(r.yuan, 600 * 25.2 * 0.07) && r.yuan === 1058.4 && /按成本下方 7% 保守预留/.test(r.note), "600 股 × 成本 25.20 × 7% = 1,058.40 元, measured from cost when cost is known");
  const rp = K.unverifiedReserve({ shares: 200, cost: null, px: 60 });
  ok(rp.ok && rp.basis === "px" && rp.yuan === 840 && /按现价下方 7%/.test(rp.note), "no cost on file → measured from the live price");
  ok(K.unverifiedReserve({ shares: 200, cost: 0, px: null }).ok === false && K.unverifiedReserve({ shares: 0, cost: 10 }).ok === false && K.unverifiedReserve(null).ok === false && K.unverifiedReserve({ shares: 200 }).yuan === null, "nothing to measure from → no number is invented");
  ok(K.reserveNote(0) === "" && K.reserveNote(1) === "含 1 只未核验持仓按 7% 保守预留" && K.reserveNote(3) === "含 3 只未核验持仓按 7% 保守预留", "the note wording is fixed in the kernel");

  // 控制器取数：登记的止损 > 方案止损 > 7% 预留
  const holdings = [
    { code: "000034", name: "神州数码", shares: 600, cost: 25.2, pod: "SWING" }, // 价位未核验 → 预留
    { code: "688008", name: "澜起科技", shares: 200, cost: 150, pod: "SWING" }, // 方案里有止损
    { code: "000333", name: "美的集团", shares: 300, cost: 26.29, pod: "SWING", hardStop: 25.5 }, // 自己登记了止损
    { code: "000977", name: "浪潮信息", shares: 200, cost: 0, pod: "SWING" }, // 成本没登记 → 按现价
    { code: "002230", name: "科大讯飞", shares: 100, cost: 0, pod: "SWING" }, // 成本、现价都没有
    { code: "600176", name: "中国巨石", shares: 500, cost: 12, pod: "VALUE_CRISIS" }, // 价值舱不带价格止损
  ];
  const plans = { 688008: { hardStop: 141 } };
  const pos = C.buildPositions(holdings, plans, (code) => (code === "000977" ? 60 : code === "000034" ? 24.1 : null));
  const by = Object.fromEntries(pos.map((p) => [p.code, p]));
  ok(by["000034"].stopSource === "reserve" && by["000034"].reserve === "cost" && by["000034"].stopBps === 700 && by["000034"].hardStop === undefined, "unverified holding with a cost → 7% reserve from cost, and no stop price is made up");
  ok(by["688008"].stopSource === "plan" && by["688008"].hardStop === 141 && !by["688008"].reserve && by["000333"].stopSource === "holding" && by["000333"].hardStop === 25.5 && !by["000333"].reserve, "a verified plan stop or a registered stop always wins over the reserve");
  ok(by["000977"].stopSource === "reserve" && by["000977"].reserve === "px" && by["000977"].cost === 60, "no cost on file → reserve from the live price");
  ok(by["002230"].stopSource === "none" && !by["002230"].reserve && !by["600176"].reserve, "no cost and no price → still unknown; the value pod is untouched");
  ok(C.buildPositions(holdings, plans)[0].reserve === "cost" && C.buildPositions(holdings, plans)[3].stopSource === "none", "without a price source only cost-based reserves are possible");

  const P = OS.normalizeProfile({ accountId: "lanshu-master", principalCents: 51000000, floorCents: 50000000, drawdownBudgetCents: 1600000, trialSizeMinCents: 6000000, trialSizeMaxCents: 8000000, permissions: { MAIN: true, GEM: true, STAR: true, BSE: false, HK: false } });
  const B = OS.computeRiskBudget(P, { positions: pos, realizedPnlCents: 0 });
  const line34 = B.positions.find((p) => p.code === "000034");
  ok(B.reservedCount === 2 && B.reserveNote === "含 2 只未核验持仓按 7.00% 保守预留".replace("7.00%", B.reserveNote.match(/按 (\S+) 保守/)[1]) && /^含 2 只未核验持仓按 7(\.0+)?% 保守预留$/.test(B.reserveNote), "the budget counts two reserved holdings: " + B.reserveNote);
  // 预留线向下取到最小报价单位：25.20 × 0.93 = 23.436 → 23.43，所以记 600 ×(25.20 − 23.43) = 1,062.00 元，只会比 7% 多、不会少
  ok(line34.exposureCents === 106200 && line34.exposureCents >= 600 * 2520 * 0.07 && line34.reserve === "cost" && /预留线 23\.43/.test(line34.line) && /价位未核验，按成本下方 7(\.0+)?% 保守预留/.test(line34.line) && /预留线/.test(line34.line) && !/硬止损/.test(line34.line), "000034 is charged 1,062.00 元 (7% floored to a tick) and its line says it is a reserve, not a verified stop: " + line34.line);
  const line977 = B.positions.find((p) => p.code === "000977");
  ok(line977.exposureCents === 84000 && line977.reserve === "px" && /按现价下方/.test(line977.line), "000977 is charged 840.00 元 from the live price: " + line977.line);
  // 688008：200 ×(150 − 141) = 1800；000333：300 ×(26.29 − 25.5) = 237
  ok(B.reservedCents === 106200 + 84000 && B.inflightExposureCents === 106200 + 84000 + 180000 + 23700 && B.usedCents === B.inflightExposureCents, "used risk = verified stop risk + the two reserves (" + B.inflightExposureCents / 100 + " 元)");
  ok(B.lines.some((l) => /在途止损敞口合计/.test(l) && /（含 2 只未核验持仓按 7(\.0+)?% 保守预留）/.test(l)), "the total line carries the note");
  ok(B.unknown.length === 1 && B.unknown[0].code === "002230", "the holding with neither cost nor price is listed as not counted, not silently dropped");
  // 以前：未核验的那只按 0 元记 → 预算被高估
  const before = OS.computeRiskBudget(P, { positions: C.buildPositions(holdings.slice(1, 3), plans), realizedPnlCents: 0 });
  ok(before.reservedCount === 0 && before.reserveNote === "" && B.remainingCents === before.remainingCents - 106200 - 84000 && !before.lines.some((l) => /保守预留/.test(l)), "with no unverified holding there is no note, and the reserve lowers the remaining budget by exactly its amount");
  const brief = read("assets/brief_view.js");
  ok(/id="gbReserveNote"/.test(brief) && /reserveNote/.test(brief), "tonight's brief prints the note next to the risk budget");
}

/* ============================================================ A2 · 隔夜科技重挫 ============================================================ */
function severe() {
  const K = require(path.join(ROOT, "assets/decision_kernel.js")).core;
  const now = Date.parse("2026-12-10T13:30:00.000Z"); // 北京 21:30
  const US = "2026-12-09T21:00:00.000Z";
  const KR = "2026-12-10T06:30:00.000Z";
  const it = (key, chgPct, asOf, price) => ({ key, name: key, chgPct, asOf, price: price === undefined ? null : price });
  const calm = { SOX: -0.4, NDX: -0.3, VIX: [2, 15], SKHYNIX: -0.5, SAMSUNG: -0.2, KOSPI: -0.1 };
  const lead = (over, extra) => {
    const v = Object.assign({}, calm, over || {});
    const items = [it("SOX", v.SOX, US), it("NDX", v.NDX, US), it("VIX", v.VIX[0], US, v.VIX[1]), it("SKHYNIX", v.SKHYNIX, KR), it("SAMSUNG", v.SAMSUNG, KR), it("KOSPI", v.KOSPI, KR)].filter((x) => x.chgPct !== null);
    return K.overnightLead(Object.assign({ nowMs: now, items }, extra || {}));
  };
  ok(K.SEVERE.SOX === -2.5 && K.SEVERE.NDX === -2.0 && K.SEVERE.SCORE === -3.0 && K.SEVERE.VIX_LEVEL === 24 && K.SEVERE.VIX_JUMP === 15 && K.SEVERE_TIER === "SEVERE_TECH_HEADWIND", "thresholds: SOX ≤ −2.5%, NDX ≤ −2.0%, weighted ≤ −3.0%, VIX ≥ 24 with a ≥ 15% jump");
  const quiet = lead();
  ok(quiet.tier === null && quiet.severe === null && quiet.exposure.length === 0 && quiet.aux.length === 2 && quiet.aux[0].key === "NDX" && quiet.aux[0].used && quiet.aux[1].key === "VIX" && quiet.aux[1].price === 15, "a quiet night: no tier; NDX and VIX are read as auxiliary legs");
  ok(quiet.legs.length === 4 && quiet.legs.every((l) => l.key !== "NDX" && l.key !== "VIX") && quiet.score === lead({ NDX: 5, VIX: [40, 12] }).score, "NDX and VIX never enter the chip-weighted score");
  // 四个条件，各自单独成立
  const one = (over) => lead(over);
  const a = one({ SOX: -2.5 });
  ok(a.tier === K.SEVERE_TIER && a.severe.triggers.map((t) => t.key).join() === "SOX" && /费城半导体 −2\.50%/.test(a.severe.driversText), "SOX −2.5% alone triggers (boundary included): " + a.severe.driversText);
  ok(one({ SOX: -2.49 }).tier === null, "SOX −2.49% alone does not");
  const b = one({ NDX: -2.0 });
  ok(b.tier === K.SEVERE_TIER && b.severe.triggers.map((t) => t.key).join() === "NDX" && /纳指 100 −2\.00%/.test(b.severe.driversText) && one({ NDX: -1.99 }).tier === null, "NDX −2.0% alone triggers; −1.99% does not");
  const c = one({ SOX: -2.4, SKHYNIX: -6, SAMSUNG: -4, KOSPI: -3 });
  ok(c.score <= -3 && c.tier === K.SEVERE_TIER && c.severe.triggers.map((t) => t.key).join() === "SCORE" && /SK海力士|海力士/.test(c.severe.driversText), "the weighted chip score ≤ −3.0% alone triggers (SOX above its own line): score " + c.score);
  const d = one({ VIX: [15, 24] });
  ok(d.tier === K.SEVERE_TIER && d.severe.triggers.map((t) => t.key).join() === "VIX" && /VIX 24\.0（单日 \+15\.00%）/.test(d.severe.driversText) && /VIX 飙升/.test(d.severe.cause), "VIX at 24 with a +15% day alone triggers: " + d.severe.driversText);
  ok(one({ VIX: [30, 23.9] }).tier === null && one({ VIX: [14.9, 30] }).tier === null && one({ VIX: [40, null] }).tier === null, "VIX needs both the level and the jump; a jump with no level reading does not count");
  // 过期 / 没有时间的读数不算数
  const stale = K.overnightLead({ nowMs: now, items: [it("SOX", -6, "2026-12-01T21:00:00.000Z"), it("NDX", -5, null), it("VIX", 40, "2026-12-01T21:00:00.000Z", 40), it("SKHYNIX", -0.5, KR), it("SAMSUNG", -0.2, KR), it("KOSPI", -0.1, KR)] });
  ok(stale.tier === null && stale.severe === null, "stale or untimed readings can never raise the alarm");
  ok(K.overnightLead({ nowMs: now, items: null }).tier === null && K.overnightLead({ nowMs: now, items: [] }).status === "UNVERIFIED", "no data → unverified, no tier");

  // 事故当晚
  const night = { SOX: -4.69, NDX: -3.25, VIX: [26.53, 26.23], SKHYNIX: -7.49, SAMSUNG: -3.1, KOSPI: -2.2 };
  const positions = [
    { code: "000034", name: "神州数码", held: true },
    { code: "688008", name: "澜起科技", held: true },
    { code: "688981", name: "中芯国际", held: false },
    { code: "600519", name: "贵州茅台", held: true },
    { code: "601398", name: "工商银行", held: false },
    { code: "000034", name: "神州数码", held: false }, // 重复的只算一次
  ];
  const L = lead(night, { positions });
  ok(L.tier === K.SEVERE_TIER && L.bias === "HEADWIND" && L.severe.triggers.map((t) => t.key).join() === "SOX,NDX,SCORE,VIX" && L.severe.title === "隔夜科技重挫 · 高危共振预警", "the incident night trips all four conditions");
  ok(/费城半导体 −4\.69%/.test(L.severe.driversText) && /纳指 100 −3\.25%/.test(L.severe.driversText) && /−7\.49%/.test(L.severe.driversText) && /VIX 26\.2（单日 \+26\.53%）/.test(L.severe.driversText), "drivers are named with two decimals: " + L.severe.driversText);
  ok(L.exposure.map((e) => e.code + (e.held ? "*" : "")).join() === "000034*,688008*,688981" && L.severe.heldCount === 2 && L.severe.watchCount === 1, "exposure: 000034 and 688008 (held), 688981 (watch); Moutai and ICBC are not flagged: " + JSON.stringify(L.exposure.map((e) => e.code)));
  ok(/美韩芯片与纳指重挫 \+ VIX 飙升/.test(L.severe.summary) && /持仓【神州数码】【澜起科技】早盘严禁低开盲补/.test(L.severe.summary) && /冲高滞涨优先防守/.test(L.severe.summary) && /严守止损/.test(L.severe.summary), "the summary names the held stocks and the discipline: " + L.severe.summary);
  ok(L.severe.discipline.length === 4 && /严禁盲目补仓/.test(L.severe.discipline[0]) && /反弹不追/.test(L.severe.discipline[1]), "four lines of discipline");
  ok(Object.isFrozen(L) && Object.isFrozen(L.severe) && Object.isFrozen(L.exposure), "the reading is frozen (single source of truth)");
  // 关联识别：名单 / 关键词 / 科创板；创业板不按板块一刀切
  const X = K.techExposure;
  ok(X({ code: "000034", name: "神州数码" }).exposed && X({ code: "000034", name: "神州数码" }).level === "map" && /算力|信创/.test(X({ code: "000034" }).why), "000034 is recognised from the list (the name alone does not say chips): " + X({ code: "000034" }).why);
  ok(X({ code: "688008" }).exposed && X({ code: "688981", name: "中芯国际" }).exposed && X({ code: "sh688008" }).exposed, "688008 and 688981 are recognised (with or without a market prefix)");
  ok(X({ code: "688999", name: "某某生物" }).level === "board" && X({ code: "300999", name: "某某半导体" }).level === "keyword" && !X({ code: "300750", name: "宁德时代" }).exposed && !X({ code: "600519", name: "贵州茅台" }).exposed && !X({ code: "601398", name: "工商银行" }).exposed, "an unknown 688 counts by board, a keyword counts by name, a ChiNext battery maker or a bank does not count");
  ok(!X({ code: "sh000688", name: "科创50" }).exposed && !X({ code: "" }).exposed && !X(null).exposed && X({ code: "600000", name: "浦发银行", industry: "半导体设备" }).exposed, "indices and empty input are not holdings; an industry tag counts");
  const none = lead(night, { positions: [{ code: "600519", name: "贵州茅台", held: true }] });
  ok(none.tier === K.SEVERE_TIER && none.exposure.length === 0 && /没有识别出科技 \/ 算力关联标的/.test(none.severe.summary), "no exposed holding → the alarm still shows and says so");
  // 每只票的警示
  const w = K.techAlertFor(L, { code: "000034" }, "23.44");
  ok(w && w.tier === K.SEVERE_TIER && w.badge === "隔夜科技重挫 · 高危" && /^隔夜费城半导体 −4\.69%/.test(w.text) && /【神州数码】/.test(w.text) && /严禁低开盲补，不追反弹/.test(w.text) && /收盘破底线 23\.44 严守止损/.test(w.text), "the 000034 badge names drivers, the stock and its verified stop: " + w.text);
  ok(/收盘破底线严守止损/.test(K.techAlertFor(L, { code: "000034" }, "").text), "no verified stop → the sentence carries no price");
  const ww = K.techAlertFor(L, { code: "688981" });
  ok(ww && /今天不追、不抄底/.test(ww.text) && !/补/.test(ww.text.split("】")[1]), "a watch-list stock gets the watch wording: " + ww.text);
  ok(K.techAlertFor(L, { code: "600519" }) === null && K.techAlertFor(quiet, { code: "000034" }) === null && K.techAlertFor(null, { code: "000034" }) === null && K.techAlertFor(L, null) === null, "no badge for an unexposed stock, or on a night below the severe tier");
  const view = read("assets/brief_view.js");
  ok(/id="gbTechAlert"/.test(view) && /data-tech-alert=/.test(view) && /role="alert"/.test(view), "the brief renders the banner and the per-card badge");
  const worker = read("worker.js");
  ok(/key: "NDX"/.test(worker) && /key: "VIX"/.test(worker) && /key: "USDCNH"/.test(worker), "the edge serves NDX and VIX next to the existing global set");
}

/* ============================================================ A3 · 手机上讲堂球贴边 ============================================================ */
function coachDock() {
  const coach = read("assets/coach_daxiao.js");
  const css = read("assets/guanchao_v400.css");
  const brief = read("assets/brief.css");
  ok(/const NARROW_MQ = "\(max-width:860px\)"/.test(coach) && /function docked\(\) \{\s*return a\.orbHidden \|\| \(!a\.open && narrow\(\)\);\s*\}/.test(coach), "≤ 860px: whenever the card is closed the coach is docked");
  ok(/window\.matchMedia\(NARROW_MQ\)/.test(coach) && /dockState/.test(coach), "it follows viewport changes and exposes its state");
  const m = css.match(/@media \(max-width:860px\)\{([\s\S]*?)\n\}/);
  ok(m && /\.gc-dock-tab\{width:16px;height:60px;bottom:calc\(132px \+ env\(safe-area-inset-bottom,0px\)\)/.test(m[1]) && /\.gc-dock-tab::before\{[^}]*left:-14px/.test(m[1]), "the mobile dock tab is 16px wide (inside the page gutter) with a wider invisible hit area");
  ok(/calc\(72px \+ env\(safe-area-inset-bottom,\s*0px\)\)/.test(brief), "the brief keeps a safe bottom padding on mobile");
}

/* ============================================================ B · 零门槛量化阶梯 ============================================================ */
function ladder() {
  const K = require(path.join(ROOT, "assets/decision_kernel.js")).core;
  const F = require(path.join(ROOT, "assets/factor_forge.js")).core;
  const E = globalThis.SwingQuantEngine;
  // 十项体检：中文主名 + 一句比方；代号只是附注
  const want = { RSV20: "20日箱体水位", CORD20: "量价配合度", ER20: "走势顺畅度", CMF20: "收盘资金站队", ALPHA54: "尾盘抢筹力度" };
  const ids = ["RSV20", "RESI20", "IMXD20", "ER20", "CORD20", "WVMA20", "CMF20", "ALPHA54", "RSI14", "BIAS20"];
  const seen = {};
  ids.forEach((id) => {
    const p = K.factorPlain(id, null);
    ok(p && p.code === id && /[一-龥]{3,}/.test(p.label) && !/[A-Za-z]/.test(p.label) && typeof p.gist === "string" && p.gist.length >= 10 && p.gist.length <= 60 && /[一-龥]/.test(p.gist) && !/[A-Z]{3,}\d/.test(p.gist), id + " has a Chinese primary name and a one-sentence intuition: " + (p && p.label + " — " + p.gist));
    ok(!want[id] || p.label === want[id], id + " is called " + want[id]);
    ok(!seen[p.label], "names are distinct");
    seen[p.label] = true;
  });
  const lab = read("assets/quant_lab.js");
  ok(/gc-fcode/.test(lab) && /\.gc-fcode\{[^}]*color:var\(--muted\)/.test(read("assets/desk.css").replace(/\s+/g, "")) || /\.gc-fcode\s*\{[^}]*color:\s*var\(--(muted|ink-3)[^}]*\}/.test(read("assets/desk.css")), "the English code is rendered as a muted subscript");
  // 中文积木：5 × 4 × 2
  ok(F.LEGO.WHAT.map((w) => w.label).join("|") === "缩量回踩地板|放量突破前高|大盘跌它抗跌|波动越缩越紧|连续尾盘吸筹" && F.LEGO.WIN.join() === "3,5,10,20" && F.LEGO.REF.map((r) => r.id).join() === "self,hs300", "Lego: five phenomena × four windows × two references");
  let combos = 0;
  const exprs = new Set();
  const bars = Array.from({ length: 90 }, (_, i) => ({ d: "d" + i, o: 10 + Math.sin(i / 5), h: 10.6 + Math.sin(i / 5), l: 9.5 + Math.sin(i / 5), c: 10.2 + Math.sin(i / 4), v: 1e6 * (1 + (i % 7) / 10) }));
  const idx = bars.map((b, i) => ({ d: b.d, o: 4000 + i, h: 4010 + i, l: 3990 + i, c: 4000 + i * 0.7, v: 1e9 }));
  F.LEGO.WHAT.forEach((w) => F.LEGO.WIN.forEach((n) => F.LEGO.REF.forEach((r) => {
    const c = F.legoCompose({ what: w.id, win: n, ref: r.id });
    combos++;
    ok(c && c.ok !== false && typeof c.expr === "string" && F.parse(c.expr).ok, w.id + "/" + n + "/" + r.id + " composes a formula that parses: " + (c && c.expr));
    ok(F.validateFactor({ name: c.name, expr: c.expr, dir: c.dir }).ok && (c.dir === 1 || c.dir === -1), "…and passes the same whitelist as a hand-typed factor");
    ok(c.name.indexOf(w.label) === 0 && /天/.test(c.name) && /[一-龥]{6,}/.test(c.plain) && Array.isArray(c.words) && c.words.length >= 2 && c.words.every((x) => x.code && /[一-龥]{2,}/.test(x.zh)), "…with a Chinese name, a plain sentence and a piece-by-piece breakdown: " + c.plain);
    ok(new RegExp("(^|[^0-9])" + n + "([^0-9]|$)").test(c.expr) && (r.id === "hs300") === /hs300/.test(c.expr), "…the window and the reference really are in the formula");
    const v = F.lastValue(c.expr, bars, { mkt: idx, hs300: idx });
    ok(v === null || Number.isFinite(v), "…and it evaluates to a number or to 'not enough data', never NaN");
    exprs.add(c.expr);
  })));
  ok(combos === 40 && exprs.size === 40, "40 combinations, 40 different formulas");
  ok(F.legoCompose({ what: "nope", win: 5, ref: "self" }).ok === false && F.legoCompose({ what: "resilient", win: 7, ref: "self" }).ok === false && F.legoCompose({ what: "resilient", win: 5, ref: "sp500" }).ok === false && F.legoCompose(null).ok === false, "anything outside the three selectors is refused");
  ok(F.legoCompose({ what: "resilient", win: 10, ref: "hs300" }).expr === "(close / delay(close, 10) - 1) - (hs300 / delay(hs300, 10) - 1)", "the worked example: ten-day return minus CSI 300's ten-day return");
  // hs300 是真实的一列：没有沪深300 日线就算不出来，不拿上证顶替
  const sse = { sse_bars: idx, stock_bars: {} };
  ok(F.hs300Of(sse) === null && F.hs300Of({ hs300_bars: idx }) === idx && F.hs300Of({ index_bars: { sh000300: idx } }) === idx, "hs300 reads CSI 300 bars only — the Shanghai index is not relabelled");
  ok(F.lastValue("hs300 / delay(hs300, 5) - 1", bars, { mkt: idx }) === null && Number.isFinite(F.lastValue("hs300 / delay(hs300, 5) - 1", bars, { mkt: idx, hs300: idx })), "a formula that needs hs300 has no value until the CSI 300 series is loaded");
  ok(typeof E.evalFactorRule === "function" && E.evalFactorRule({ RSV20: 10 }, { factor: "RSV20", op: "<=", val: 20 }) === true && E.evalFactorRule({ RSV20: 30 }, { factor: "RSV20", op: "<=", val: 20 }) === false && E.evalFactorRule({ RSV20: 30 }, { factor: "RSV20", op: "between", min: 20, max: 40 }) === true, "the engine exposes its rule evaluator (the simulator and the lab share it)");

  // 页面与讲堂文案
  const html = read("index.html");
  ["Lv.1", "看懂单股十项白话体检", "Lv.2", "点中文积木零代码拼因子", "Lv.3", "过期末真题卷筛掉红灯", "Lv.4", "丢进云端模拟盘静默跟跑"].forEach((t) => ok(html.includes(t), "the roadmap bar says 「" + t + "」"));
  ok((html.match(/data-lab-road="/g) || []).length === 4 && html.indexOf('id="gcLabRoad"') < html.indexOf('id="gcLabSteps"') && html.indexOf('id="gcForge"') < html.indexOf('id="gcPaper"'), "four roadmap steps above the lab; the simulator panel follows the factor workshop");
  ok(html.indexOf("assets/decision_kernel.js") < html.indexOf("assets/paper_sim.js") && html.indexOf("assets/paper_sim.js") < html.indexOf("assets/quant_lab.js"), "paper_sim.js loads after the kernel and before the lab");
  ok(["找什么盘面现象", "观察几天窗口", "跟谁比"].every((t) => lab.includes(t)) && /我的云端静默模拟盘/.test(html) && /导出 QMT \/ PTrade 策略契约 JSON/.test(lab), "the three selector labels, the panel title and the export button use the agreed wording");
  const teach = html + lab;
  ok(/平时练习册/.test(teach) && /空 11 天/.test(teach) && /期末没见过的真题卷/.test(teach) && /撞大运的水分/.test(teach), "teaching copy: workbook → 11-day gap → unseen final exam; more tries, more luck to discount");
  const coach = read("assets/coach_daxiao.js");
  const i23 = coach.indexOf("第 23/24 讲 · 量化四级闯关");
  const lessons = i23 >= 0 ? coach.slice(i23, i23 + 3200) : "";
  ok(/平时练习册/.test(lessons) && /期末没见过的真题卷/.test(lessons) && /中间空 11 天/.test(lessons) && /隔离防偷看答案/.test(lessons) && /冻结大考/.test(lessons) && /试得越多，越要扣掉撞大运的水分/.test(lessons) && /Lv\.4 丢进云端模拟盘静默跟跑/.test(lessons), "coach lessons 23–24 teach the same analogy");
  // 裸缩写：出现 Rank IC / DSR 的句子里必须有中文直译
  [["DSR", /DSR[^。<]{0,40}(撞大运|水分|运气)|(撞大运|水分|运气)[^。<]{0,60}DSR/], ["Rank IC", /Rank IC[^。<]{0,40}(排名|相关|准不准|预测)|(排名|相关|准不准|预测)[^。<]{0,60}Rank IC/]].forEach(([abbr, rx]) => {
    [["index.html", html], ["quant_lab.js", lab], ["coach_daxiao.js", coach]].forEach(([nm, text]) => {
      if (text.indexOf(abbr) < 0) return;
      ok(rx.test(text), nm + ": " + abbr + " is explained in Chinese where it appears");
    });
  });
}

(async () => {
  await workerKline();
  reserve();
  severe();
  coachDock();
  ladder();
  await feedHeal(); // 放最后：它要造一个假的 window，别的模块不该看见
  console.log("[PASS] unit_v103_fixes: " + passed + " assertions");
})().catch((e) => {
  console.error("[FAIL] unit_v103_fixes: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
