#!/usr/bin/env node
"use strict";
/* U2 · /api/kline 的降级路径（故障注入）。
 * 要求：腾讯日线出任何问题（返回的不是 JSON、HTTP 错误、连接断开、超时、空数据），都自动换新浪；
 * 只有所有来源都失败才回 502，而且 502 也必须是结构化 JSON，写明每个来源怎么失败的。
 * 降级来的数据如实标注：来源、未复权（adj:"none"）、degraded:true。绝不编造 K 线。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("WORKER U2 ASSERTION FAILED: " + msg);
  passed++;
}
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
const env = { ASSETS: { fetch: async () => new Response("ASSET") } };
const req = (p) => new Request("https://edge.test" + p);
// 30 个连续交易日（跳过周末）
function days(n, end) {
  const out = [];
  let t = Date.parse(end + "T00:00:00Z");
  while (out.length < n) { const d = new Date(t); if (d.getUTCDay() % 6 !== 0) out.unshift(d.toISOString().slice(0, 10)); t -= 86400000; }
  return out;
}
const DAYS = days(60, "2026-12-09");
const px = (i) => +(100 + i * 0.5).toFixed(2);
const tencentBody = (sym, key) => JSON.stringify({ code: 0, data: { [sym]: { [key]: DAYS.map((d, i) => [d, String(px(i)), String(px(i) + 0.3), String(px(i) + 1), String(px(i) - 1), String(1000 + i)]) } } });
const sinaBody = () => JSON.stringify(DAYS.map((d, i) => ({ day: d, open: String(px(i)), high: String(px(i) + 1), low: String(px(i) - 1), close: String(px(i) + 0.3), volume: String(100000 + i) })));

(async () => {
  const handler = await loadWorker();
  let tencent = "ok", sina = "ok";
  const calls = [];
  global.fetch = async (u, init) => {
    const s = String(u);
    calls.push({ u: s, h: (init && init.headers) || {} });
    if (/gtimg\.cn/.test(s)) {
      if (tencent === "html") return new Response("<html><body>403 Forbidden</body></html>", { status: 200, headers: { "content-type": "text/html" } });
      if (tencent === "http500") return new Response("oops", { status: 500 });
      if (tencent === "throw") throw new TypeError("network connection lost");
      if (tencent === "timeout") { const e = new Error("The operation was aborted due to timeout"); e.name = "TimeoutError"; throw e; }
      if (tencent === "empty") return new Response(JSON.stringify({ code: 0, data: {} }), { status: 200 });
      if (tencent === "badshape") return new Response(JSON.stringify({ code: -1, msg: "param error" }), { status: 200 });
      const m = s.match(/param=([a-z]{2}\d{6}),(day|week|month),/);
      return new Response(tencentBody(m[1], "qfq" + m[2]), { status: 200 });
    }
    if (/sina\.com\.cn/.test(s)) {
      if (sina === "down") return new Response("x", { status: 503 });
      if (sina === "html") return new Response("<html>", { status: 200 });
      return new Response(sinaBody(), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
  const get = async (q) => { const r = await handler.fetch(req("/api/kline?" + q), env); let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, j, ct: r.headers.get("content-type") || "" }; };

  // 1) 正常：腾讯，带浏览器 UA 与 Referer
  {
    calls.length = 0;
    const r = await get("code=sh688008&count=60");
    ok(r.status === 200 && r.j.ok && r.j.source === "tencent_fqkline" && r.j.bars.length === 60 && r.j.adj === "qfq" && !r.j.degraded, "healthy Tencent → qfq bars, not degraded");
    const c = calls.find((x) => /fqkline/.test(x.u));
    ok(c && /Mozilla/.test(c.h["User-Agent"] || "") && c.h.Referer === "https://gu.qq.com/", "Tencent K-line request carries a browser UA and gu.qq.com referer");
    ok(!calls.some((x) => /sina/.test(x.u)), "no fallback call when the primary is healthy");
  }
  // 2) 腾讯各种坏法 → 新浪接手，200，如实标注
  for (const mode of ["html", "http500", "throw", "timeout", "empty", "badshape"]) {
    tencent = mode;
    const r = await get("code=sh688008&count=60");
    ok(r.status === 200 && r.j && r.j.ok === true, "Tencent " + mode + " → still 200");
    ok(r.j.source === "sina_kline_fallback" && r.j.bars.length === 60 && r.j.bars[59].d === "2026-12-09" && r.j.bars[59].c === +(px(59) + 0.3).toFixed(2), "Tencent " + mode + " → real Sina bars");
    ok(r.j.adj === "none" && r.j.degraded === true, "Tencent " + mode + " → labelled unadjusted + degraded");
    const at = Array.isArray(r.j.attempts) ? r.j.attempts : [];
    const sinaAt = at[at.length - 1] || {};
    ok(at.length >= 3 && at[0].source === "tencent_fqkline" && at[0].ok === (mode === "empty") && at[1].source === "tencent_fqkline_alt" && at[1].ok === (mode === "empty") && sinaAt.source === "sina_kline" && sinaAt.ok === true, "Tencent " + mode + " → attempts list says what happened (main host, alt host, then Sina last)");
  }
  // 3) 全部来源失败 → 502，结构化 JSON，不是裸异常
  for (const mode of ["html", "http500", "throw", "timeout"]) {
    tencent = mode; sina = "down";
    const r = await get("code=sh688008&count=60");
    ok(r.status === 502 && /json/.test(r.ct) && r.j && r.j.ok === false && r.j.error === "all_upstreams_failed", "both down (" + mode + ") → structured 502");
    ok(r.j.attempts.length >= 3 && r.j.attempts[1].source === "tencent_fqkline_alt" && r.j.attempts.every((a) => a.ok === false && typeof a.error === "string" && a.error.length > 0 && a.error.length < 120) && !("bars" in r.j), "both down (" + mode + ") → reasons listed, no bars invented");
  }
  // 腾讯确认为空 + 新浪也挂：不是故障，是「确实没有」→ 200 空数组（与旧行为一致）
  tencent = "empty"; sina = "down";
  {
    const r = await get("code=sh688008&count=60");
    ok(r.status === 200 && r.j.ok && r.j.bars.length === 0 && r.j.source === "tencent_fqkline", "verified-empty primary + dead fallback → 200 with empty bars");
  }
  // 4) 周线：腾讯挂了就用新浪日线聚合（开=周一开、高=最高、低=最低、收=周五收、量=求和）
  tencent = "html"; sina = "ok";
  {
    const r = await get("code=sh688008&period=week&count=20");
    ok(r.status === 200 && r.j.source === "sina_kline_fallback" && r.j.period === "week" && r.j.adj === "none" && r.j.degraded === true, "weekly falls back to aggregated Sina daily");
    const last = r.j.bars[r.j.bars.length - 1];
    // 2026-12-07(周一)…12-09(周三) 是最后一周已有的三天
    const idx = [DAYS.indexOf("2026-12-07"), DAYS.indexOf("2026-12-08"), DAYS.indexOf("2026-12-09")];
    ok(last.d === "2026-12-09" && last.o === px(idx[0]) && last.c === +(px(idx[2]) + 0.3).toFixed(2) && last.h === px(idx[2]) + 1 && last.l === px(idx[0]) - 1 && last.v === idx.reduce((s, i) => s + 100000 + i, 0), "weekly aggregation is exact");
    const prev = r.j.bars[r.j.bars.length - 2];
    ok(prev.d === "2026-12-04" && r.j.bars.every((b, i) => !i || b.d > r.j.bars[i - 1].d), "weeks are keyed by their last trading day, ascending");
    const m = await get("code=sh688008&period=month&count=20");
    ok(m.status === 200 && m.j.period === "month" && m.j.bars[m.j.bars.length - 1].d === "2026-12-09" && m.j.bars.length >= 3, "monthly falls back the same way");
  }
  // 5) 指定日期区间时，降级数据同样按区间裁剪
  {
    const r = await get("code=sh688008&start=2026-12-01&end=2026-12-05");
    ok(r.status === 200 && r.j.bars.length > 0 && r.j.bars.every((b) => b.d >= "2026-12-01" && b.d <= "2026-12-05") && r.j.range.start === "2026-12-01", "ranged request: fallback bars are clipped to the range");
  }
  // 6) 200 次随机故障：只要新浪还活着，就没有一次 502
  {
    const modes = ["ok", "html", "http500", "throw", "timeout", "empty", "badshape"];
    let seed = 20261210, bad = 0, degraded = 0;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 200; i++) {
      tencent = modes[Math.floor(rnd() * modes.length)];
      const r = await get("code=sz000651&count=60");
      if (r.status !== 200 || !r.j || !r.j.ok || r.j.bars.length !== 60) bad++;
      if (r.j && r.j.degraded) degraded++;
    }
    ok(bad === 0, "200 randomised primary failures → zero non-200 responses (got " + bad + ")");
    ok(degraded > 100 && degraded < 200, "and the degraded ones are flagged (" + degraded + ")");
  }
  // 7) 分钟线 / 五日：没有第二来源，失败时也必须是结构化 JSON
  tencent = "html";
  for (const q of ["code=sh688008&period=5d", "code=sh688008&period=15m"]) {
    const r = await get(q);
    ok(r.status === 502 && r.j && r.j.ok === false && r.j.error === "upstream_not_json" && r.j.symbol === "sh688008", q + " → structured 502 with a named reason");
  }
  // 8) 参数错误仍然是 400，不去打上游
  {
    calls.length = 0;
    const r = await get("code=zzz");
    ok(r.status === 400 && calls.length === 0, "bad code → 400 without touching upstream");
  }
  console.log("=== WORKER U2 SUITE PASSED: " + passed + " assertions ===");
})().catch((e) => { console.error(e.message || e); process.exit(1); });
