#!/usr/bin/env node
"use strict";
/* U6 · 行业 ETF 缩量收敛雷达 + 隔夜跨市场传导。
 * 日线全部是真实抓取（tests/fixtures/kline_20261210.json：线上 Worker /api/kline，2026-12-10 收盘后，240 根）：
 *   512480 半导体ETF、588200 科创芯片ETF、沪深300、上证指数、深证成指。
 * 真实历史里的事实（测试把它们钉住，不替雷达说好话）：
 *   - 512480 在 2026-11-23 四项条件同时成立；之后 11-25 先跌 6.7%，11-27 / 11-30 才连续涨停。
 *   - 512480 在 2026-08-31 也四项成立，之后 10 个交易日没有涨过信号日收盘价，最低 −11.6%。
 *   - 2026-11-04 的 +10% / +13.5% 大阳线之前不是收敛形态（在 MA20 下方 15% 左右），雷达不认领。
 * 所以雷达只说「要变盘」，方向交给两条带价位的触发线。 */
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const KL = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/kline_20261210.json"), "utf8")).bars;
const GLOBAL = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/global_20261210.json"), "utf8")).payload;
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const core = K.core;
const upTo = (sym, d) => KL[sym].filter((b) => b.d <= d);
const input = (sym, name, d, over) => Object.assign({ code: sym.slice(2), name, bars: upTo(sym, d), benchBars: upTo("sh000300", d), marketBars: [upTo("sh000001", d), upTo("sz399001", d)] }, over || {});
const chk = (r, key) => r.checks.find((c) => c.key === key);
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/;

ok(typeof core.squeeze === "function" && typeof core.squeezeTrack === "function" && typeof core.overnightLead === "function", "kernel exposes squeeze, squeezeTrack, overnightLead");
ok(KL.sh512480.length === 241 && KL.sh512480[240].d === "2026-12-10" && KL.sh000300.length === 241, "fixture: 241 real daily bars through 2026-12-10");

// ---- 1. 512480 @ 2026-11-23：四项成立 ----
{
  const r = core.squeeze(input("sh512480", "半导体ETF", "2026-11-23"));
  ok(Object.isFrozen(r) && r.state === "SQUEEZE" && r.met === 4 && r.asOf === "2026-11-23", "512480 on 2026-11-23: all four conditions → SQUEEZE");
  ok(chk(r, "crowd").ok === true && near(chk(r, "crowd").value, 43.3, 0.5) && /45%/.test(chk(r, "crowd").text), "crowding: turnover-share percentile 43% (< 45%)");
  ok(chk(r, "compress").ok === true && chk(r, "compress").value <= 15 && /120/.test(chk(r, "compress").text), "compression: Bollinger width in the lowest quarter of the last 120 sessions");
  ok(chk(r, "nearMa20").ok === true && near(chk(r, "nearMa20").value, -2.5, 0.2) && /0\.748/.test(chk(r, "nearMa20").text) && /0\.768/.test(chk(r, "nearMa20").text), "near MA20: close 0.748 vs MA20 0.768 (−2.5%)");
  ok(chk(r, "rs5").ok === true && near(chk(r, "rs5").value, 0.4, 0.15) && near(chk(r, "rs5").prev, -4.5, 0.15) && /沪深300/.test(chk(r, "rs5").text), "RS5 vs CSI 300 turned from −4.5 to +0.4");
  ok(r.boxTop === 0.824 && r.boxBottom === 0.711 && r.ma20 === 0.768, "trigger lines = the signal day's Bollinger bands: 0.711 / 0.824 around MA20 0.768");
  const txt = r.script.lines.map((l) => l.when + "→" + l.then).join("\n");
  ok(r.script.lines.length === 3 && /0\.824/.test(txt) && /0\.711/.test(txt) && r.script.lines.some((l) => l.kind === "buy") && r.script.lines.some((l) => l.kind === "avoid"), "script: close above 0.824 → buy; close below 0.711 → stand aside; inside → wait");
  ok(/方向/.test(r.detail) && !BANNED.test(txt + r.detail + r.label), "detail says the squeeze does not give a direction; no clichés");
  ok(r.evidence.length >= 4 && r.evidence.every((e) => e.source && e.text && e.asOf === "2026-11-23"), "every check is backed by a sourced, dated line");
}
// ---- 2. 差一项 → SETUP，写明差哪一项 ----
{
  const a = core.squeeze(input("sh512480", "半导体ETF", "2026-11-20"));
  ok(a.state === "SETUP" && a.met === 3 && chk(a, "rs5").ok === false && /强弱/.test(a.detail), "512480 on 11-20: RS5 still falling → SETUP (3/4), names the missing condition");
  const b = core.squeeze(input("sh588200", "科创芯片ETF嘉实", "2026-11-23"));
  ok(b.state === "SETUP" && chk(b, "crowd").ok === false && chk(b, "crowd").value > 75 && chk(b, "compress").ok && chk(b, "nearMa20").ok && chk(b, "rs5").ok, "588200 on 11-23: compressed, near MA20, RS5 turned — but crowding 82% → SETUP, not SQUEEZE");
  ok(a.script.lines.length === 3 && b.script.lines.length === 3, "a SETUP still carries the two trigger lines");
}
// ---- 3. 不是收敛形态就不认领 ----
{
  const r = core.squeeze(input("sh588200", "科创芯片ETF嘉实", "2026-11-03"));
  ok(r.state === "NONE" && r.label === "" && chk(r, "nearMa20").ok === false && chk(r, "nearMa20").value < -15, "day before the 11-04 +13.5% reversal: 17% under MA20, not compressed → NONE");
  const today = core.squeeze(input("sh512480", "半导体ETF", "2026-12-10"));
  ok(today.state === "NONE" && today.asOf === "2026-12-10" && today.checks.length === 4 && today.checks.every((c) => typeof c.text === "string" && c.text), "as of 2026-12-10 the radar is quiet, and still shows all four readings");
}
// ---- 4. 缺数据 ----
{
  const noMkt = core.squeeze(input("sh512480", "半导体ETF", "2026-11-23", { marketBars: null }));
  ok(noMkt.state === "SETUP" && chk(noMkt, "crowd").ok === null && /未核验/.test(chk(noMkt, "crowd").text), "no market volume → crowding 未核验, so never a full SQUEEZE");
  const noBench = core.squeeze(input("sh512480", "半导体ETF", "2026-11-23", { benchBars: null, marketBars: null }));
  ok(noBench.state === "UNVERIFIED" && noBench.script === null, "two of four inputs missing → UNVERIFIED, no script");
  const short = core.squeeze(input("sh512480", "半导体ETF", "2026-11-23", { bars: upTo("sh512480", "2026-11-23").slice(-100) }));
  ok(short.state === "UNVERIFIED" && /140/.test(short.detail), "fewer than 140 daily bars → UNVERIFIED");
  ok(core.squeeze({ code: "512480" }).state === "UNVERIFIED", "no bars → UNVERIFIED");
}
// ---- 5. 历史触发记录：把成败都摆出来 ----
{
  const t = core.squeezeTrack(input("sh512480", "半导体ETF", "2026-12-10"));
  ok(Object.isFrozen(t) && t.sample === 2 && t.events.map((e) => e.date).join(",") === "2026-08-31,2026-11-23", "512480: two SQUEEZE clusters in 241 sessions (08-31 and 11-23)");
  const aug = t.events[0];
  const nov = t.events[1];
  ok(aug.first === "DOWN" && aug.fwdMaxPct <= 0.5 && aug.fwdMinPct < -11, "08-31: broke the box downward first; never traded above the signal close in the next 10 sessions (low −11.6%)");
  ok(nov.first === "DOWN" && nov.firstDate === "2026-11-25" && nov.fwdMaxPct > 15 && nov.fwdMinPct < -7.5, "11-23: shaken out below the box on 11-25 before the +16% run — recorded as it happened");
  ok(/2 次/.test(t.summary) && /样本/.test(t.summary) && !BANNED.test(t.summary), "summary states the sample size plainly");
  const t2 = core.squeezeTrack(input("sh588200", "科创芯片ETF嘉实", "2026-12-10"));
  ok(t2.sample === 0 && /0 次|没有触发/.test(t2.summary), "588200: never a full SQUEEZE in this window (its turnover share keeps climbing)");
}
// ---- 6. 隔夜传导 ----
{
  const NOW = Date.parse("2026-12-11T09:16:00+08:00");
  const leg = (key, chgPct, asOf, price) => ({ key, chgPct, asOf, price });
  const down = core.overnightLead({ nowMs: NOW, items: [leg("SOX", -2.4, "2026-12-10T21:00:00Z", 9000), leg("KOSPI", -1.1, "2026-12-11T01:10:00Z", 5300), leg("SKHYNIX", -3.2, "2026-12-11T01:10:00Z", 1230000), leg("SAMSUNG", -1.8, "2026-12-11T01:10:00Z", 184000)], etfQuotes: { "588200": { prevClose: 0.957 }, "512480": { prevClose: 0.84 } } });
  ok(Object.isFrozen(down) && down.status === "OK" && down.bias === "HEADWIND" && near(down.score, -2.25, 0.02), "SOX −2.4, Hynix −3.2, Samsung −1.8, KOSPI −1.1 → weighted −2.25% → HEADWIND");
  ok(down.legs.length === 4 && down.legs.every((l) => l.used && l.asOf && l.ageHours >= 0) && /SOX/.test(down.detail) && /海力士/.test(down.detail), "each leg shows its own number and time");
  const dtxt = down.script.map((l) => l.when + "→" + l.then).join("\n");
  ok(/0\.943/.test(dtxt) && /0\.957/.test(dtxt) && /0\.827/.test(dtxt) && /09:45/.test(dtxt) && !BANNED.test(dtxt), "HEADWIND script: 588200 opening below 0.943 (−1.5%) and not back above 0.957 by 09:45 → no buy today; same for 512480 at 0.827");
  const up = core.overnightLead({ nowMs: NOW, items: [leg("SOX", 3.1, "2026-12-10T21:00:00Z"), leg("KOSPI", 1.2, "2026-12-11T01:10:00Z"), leg("SKHYNIX", 4.0, "2026-12-11T01:10:00Z"), leg("SAMSUNG", 2.2, "2026-12-11T01:10:00Z")], etfQuotes: { "588200": { prevClose: 0.957 } } });
  ok(up.bias === "TAILWIND" && /0\.976/.test(up.script.map((l) => l.when).join("|")) && /不.*追/.test(up.script.map((l) => l.then).join("|")), "TAILWIND script: gap above 0.976 (+2%) is not chased");
  const flat = core.overnightLead({ nowMs: NOW, items: [leg("SOX", 0.3, "2026-12-10T21:00:00Z"), leg("KOSPI", -0.2, "2026-12-11T01:10:00Z"), leg("SKHYNIX", 0.4, "2026-12-11T01:10:00Z"), leg("SAMSUNG", -0.5, "2026-12-11T01:10:00Z")] });
  ok(flat.bias === "FLAT" && /不因外盘改/.test(flat.detail), "inside ±1% → FLAT: says outright that nothing changes");
  const mixed = core.overnightLead({ nowMs: NOW, items: [leg("SOX", 2.6, "2026-12-10T21:00:00Z"), leg("KOSPI", -1.6, "2026-12-11T01:10:00Z"), leg("SKHYNIX", -2.9, "2026-12-11T01:10:00Z"), leg("SAMSUNG", -2.0, "2026-12-11T01:10:00Z")] });
  ok(mixed.bias === "MIXED" && /美股/.test(mixed.detail) && /韩国/.test(mixed.detail), "US up, Korea down → MIXED, and says which side says what");
  const partial = core.overnightLead({ nowMs: NOW, items: [leg("SOX", -2.4, "2026-12-10T21:00:00Z")] });
  ok(partial.status === "PARTIAL" && partial.bias === "HEADWIND" && /韩国.*未取到/.test(partial.detail), "SOX only → PARTIAL, bias stands but the missing Korean legs are named");
  const stale = core.overnightLead({ nowMs: NOW, items: [leg("SOX", -2.4, "2026-12-04T21:00:00Z"), leg("KOSPI", -1.1, "2026-12-04T06:30:00Z")] });
  ok(stale.status === "UNVERIFIED" && stale.bias === null && stale.legs.every((l) => !l.used) && stale.legs.filter((l) => l.asOf).length === 2 && stale.legs.filter((l) => l.asOf).every((l) => /过期/.test(l.note)), "legs older than 4 days are stale → UNVERIFIED");
  // 真实抓取的 v4.1.0 应答：没有行情时间 → 一条腿都不能用
  const legacy = core.overnightLead({ nowMs: Date.parse("2026-12-10T15:40:00+08:00"), items: GLOBAL.items });
  ok(legacy.status === "UNVERIFIED" && legacy.bias === null && legacy.script.length === 0 && /未核验/.test(legacy.label + legacy.detail) && legacy.legs.every((l) => !l.used), "the real v4.1.0 payload (no quote time) is refused: no timestamp, no verdict");
  ok(core.overnightLead({ nowMs: NOW, items: null }).status === "UNVERIFIED", "nothing fetched → UNVERIFIED");
}
// ---- 页面适配层：雷达要的日线和外盘自己去取（只读），取不到就是未核验 ----
(async () => {
  const vm = require("vm");
  const NOWP = Date.parse("2026-12-10T21:20:00+08:00"); // 收盘后，12-10 这根已收
  const mkPage = (opts) => {
    const seen = [];
    const state = { data: { stock_bars: {} }, holdings: [], liveQuotes: {} };
    const sandbox = {
      console,
      Date: class extends Date { constructor(...a) { super(...(a.length ? a : [sandbox.__now])); } static now() { return sandbox.__now; } },
      LanShuApp: { getState: () => state, rerender() { sandbox.__renders++; } },
      location: opts.location || { origin: "https://edge.test", protocol: "https:", hostname: "edge.test" },
      fetch: async (u) => {
        const url = String(u);
        seen.push(url);
        if (opts.down) return { ok: false, status: 502, json: async () => ({ ok: false, error: "x" }) };
        const m = url.match(/\/api\/kline\?code=([a-z]{2}\d{6})/);
        if (m) {
          if (opts.missing && opts.missing.includes(m[1])) return { ok: false, status: 502, json: async () => ({ ok: false, bars: [] }) };
          if (opts.degraded && opts.degraded.includes(m[1])) return { ok: true, status: 200, json: async () => ({ ok: true, bars: KL[m[1]], adj: "none", degraded: true, source: "sina_kline_fallback" }) };
          return { ok: true, status: 200, json: async () => ({ ok: true, bars: KL[m[1]] }) };
        }
        if (/\/api\/global/.test(url)) return { ok: true, status: 200, json: async () => opts.global };
        return { ok: false, status: 404, json: async () => ({}) };
      },
    };
    sandbox.__now = NOWP;
    sandbox.__renders = 0;
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    ["assets/swing_quant_engine.js", "assets/decision_kernel.js"].forEach((rel) => vm.runInContext(fs.readFileSync(path.join(__dirname, "..", rel), "utf8"), sandbox, { filename: rel }));
    return { G: sandbox.GuanChaoKernel, seen, sandbox, state };
  };
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const iso = (h) => new Date(NOWP - h * 3600000).toISOString();
  const fresh = { ok: true, source: "eastmoney", items: [
    { key: "SOX", chgPct: -4.14, asOf: iso(15), chgBasis: "prev_daily_close" },
    { key: "SKHYNIX", chgPct: -5.16, asOf: iso(6), chgBasis: "prev_daily_close" },
    { key: "SAMSUNG", chgPct: -7.01, asOf: iso(6), chgBasis: "prev_daily_close" },
    { key: "KOSPI", chgPct: -3.03, asOf: iso(6), chgBasis: "prev_daily_close" },
  ] };

  // a) 取之前：两只 ETF 都是未核验，隔夜传导也是未核验
  const pg = mkPage({ global: fresh });
  ok(typeof pg.G.loadRadar === "function" && typeof pg.G.squeezeBoard === "function" && typeof pg.G.leadFor === "function", "adapter exposes loadRadar / squeezeBoard / leadFor");
  const before = pg.G.squeezeBoard();
  ok(before.length === 2 && before[0].code === "588200" && before[1].code === "512480" && before.every((x) => x.squeeze.state === "UNVERIFIED" && x.track === null), "before any fetch: both ETFs UNVERIFIED, no track record claimed");
  ok(pg.G.leadFor().status === "UNVERIFIED", "before any fetch: overnight lead UNVERIFIED");
  ok(pg.seen.length === 0, "reading the board does not fetch by itself");

  // b) 取：五份日线 + 一份外盘，全是本站只读 GET
  ok(pg.G.loadRadar() === true, "loadRadar starts the fetch");
  ok(pg.G.loadRadar() === false, "a second call while pending does not fetch again");
  await settle();
  const want = ["sh588200", "sh512480", "sh000300", "sh000001", "sz399001"];
  ok(want.every((sym) => pg.seen.filter((u) => u.includes("/api/kline?code=" + sym + "&period=day")).length === 1) && pg.seen.filter((u) => /\/api\/global/.test(u)).length === 1 && pg.seen.length === 6, "exactly six read-only requests: five daily series and /api/global");
  ok(pg.seen.every((u) => u.startsWith("https://edge.test/api/")), "all requests go to this site's own API");
  ok(pg.sandbox.__renders >= 1, "the page is asked to re-render when the data lands");
  const board = pg.G.squeezeBoard();
  const b512 = board.find((x) => x.code === "512480");
  const b588 = board.find((x) => x.code === "588200");
  const direct = core.squeeze(input("sh512480", "半导体ETF", "2026-12-10"));
  ok(b512.squeeze.state === direct.state && b512.squeeze.asOf === "2026-12-10" && b512.squeeze.met === direct.met, "board entry equals the kernel verdict on the same closed bars (2026-12-10)");
  ok(b512.track && b512.track.events.length === 2 && b588.track && b588.track.events.length === 0, "track record rides along: 512480 two past signals, 588200 none");
  const lead = pg.G.leadFor();
  ok(lead.status === "OK" && lead.bias === "HEADWIND" && lead.script.length >= 2, "fresh timestamps → the overnight lead gives a verdict and a script");
  const last588 = KL.sh588200[KL.sh588200.length - 1].c;
  ok(lead.script.some((l) => l.code === "588200" && l.when.includes(last588.toFixed(3))), "the gap lines are anchored on the last closed bar's close when no ETF quote is on the page");
  ok(pg.G.loadRadar() === false && pg.seen.length === 6, "within ten minutes nothing is fetched again");
  pg.sandbox.__now = NOWP + 11 * 60000;
  ok(pg.G.loadRadar() === true, "after ten minutes it refreshes");
  await settle();

  // c) 盘中：当天那根没收盘，不进雷达；有 ETF 行情时昨收取行情里的
  const pg2 = mkPage({ global: fresh });
  pg2.sandbox.__now = Date.parse("2026-12-10T10:30:00+08:00");
  pg2.state.liveQuotes["588200"] = { price: 1.871, prevClose: 1.853, timeRaw: "20261210103000", hasLiveL1: true };
  pg2.G.loadRadar();
  await settle();
  ok(pg2.G.squeezeBoard()[0].squeeze.asOf === "2026-12-09", "intraday: today's unfinished bar is left out — the verdict is as of the last closed session");
  // c2) 收盘后，页面上那条 ETF 行情还停在盘中某一笔（轮询断了/标的没在刷）：不能把它当“昨收”
  const pgS = mkPage({ global: fresh });
  pgS.state.liveQuotes["588200"] = { price: 0.957, prevClose: 0.941, timeRaw: "20261210142430", hasLiveL1: true };
  pgS.G.loadRadar();
  await settle();
  const leadS = pgS.G.leadFor();
  ok(last588 !== 0.957 && leadS.script.some((l) => l.code === "588200" && l.when.includes(last588.toFixed(3))) && !leadS.script.some((l) => l.code === "588200" && l.when.includes("0.957")), "after the close a quote last stamped mid-session (14:24:30) is not the close — the gap lines stay on the closed bar " + last588.toFixed(3) + ", not 0.957");
  // c3) 行情时间戳过了 15:00（真收盘价）→ 用行情里的收盘价
  const pgT = mkPage({ global: fresh });
  pgT.state.liveQuotes["588200"] = { price: 0.951, prevClose: 0.941, timeRaw: "20261210150003", hasLiveL1: true };
  pgT.G.loadRadar();
  await settle();
  ok(pgT.G.leadFor().script.some((l) => l.code === "588200" && l.when.includes("0.951")), "a quote stamped at/after 15:00 is the session close and is used");
  // c4) 第二天开盘前，行情还是昨天盘中的旧笔 → 同样不用
  const pgU = mkPage({ global: { ok: true, source: "eastmoney", items: fresh.items.map((it) => Object.assign({}, it, { asOf: new Date(Date.parse("2026-12-11T08:30:00+08:00") - 3 * 3600000).toISOString() })) } });
  pgU.sandbox.__now = Date.parse("2026-12-11T08:30:00+08:00");
  pgU.state.liveQuotes["588200"] = { price: 0.957, prevClose: 0.941, timeRaw: "20261210142430", hasLiveL1: true };
  pgU.G.loadRadar();
  await settle();
  const leadU = pgU.G.leadFor();
  ok(!leadU.script.some((l) => l.code === "588200" && l.when.includes("0.957")), "next morning, yesterday's mid-session print is still not used as the close");
  // d) 外盘没有行情时间（线上 v4.1.0 的真实应答）→ 未核验，不给方向
  const pg3 = mkPage({ global: GLOBAL });
  pg3.G.loadRadar();
  await settle();
  ok(pg3.G.leadFor().status === "UNVERIFIED" && pg3.G.leadFor().script.length === 0, "the real v4.1.0 /api/global payload (no quote times) → no verdict on the page either");
  // e) 缺一份大盘日线 → 那只 ETF 的拥挤度项是未核验，不会被当成通过
  const pg4 = mkPage({ global: fresh, missing: ["sz399001"] });
  pg4.G.loadRadar();
  await settle();
  const c4 = pg4.G.squeezeBoard()[1].squeeze.checks.find((c) => c.key === "crowd");
  ok(c4 && c4.ok === null, "one market series missing → the crowding check is unverified, never a pass");
  // e2) ETF 日线只拿到未复权的备用源 → 这只 ETF 未核验（指数没有复权一说，照收）
  const pg4b = mkPage({ global: fresh, degraded: ["sh588200", "sh000300"] });
  pg4b.G.loadRadar();
  await settle();
  const b4 = pg4b.G.squeezeBoard();
  ok(b4[0].code === "588200" && b4[0].squeeze.state === "UNVERIFIED" && /未复权/.test(b4[0].squeeze.detail), "an ETF series that is only available unadjusted → that ETF is UNVERIFIED and says why: " + b4[0].squeeze.detail);
  ok(b4[1].code === "512480" && b4[1].squeeze.state !== "UNVERIFIED", "the other ETF (and the unadjusted-by-nature index series) are unaffected");
  // f) 全挂 / 没有本站接口（file:// 或 github.io）→ 不发请求，全部未核验
  const pg5 = mkPage({ global: fresh, down: true });
  pg5.G.loadRadar();
  await settle();
  ok(pg5.G.squeezeBoard().every((x) => x.squeeze.state === "UNVERIFIED") && pg5.G.leadFor().status === "UNVERIFIED", "upstream down → everything UNVERIFIED");
  const mirror = ["test", "github", "io"].join(".");
  const pg6 = mkPage({ global: fresh, location: { origin: "https://" + mirror, protocol: "https:", hostname: mirror } });
  ok(pg6.G.loadRadar() === false && pg6.seen.length === 0 && pg6.G.squeezeBoard().every((x) => x.squeeze.state === "UNVERIFIED" && /未取到|没有/.test(x.squeeze.detail)), "static host without the API → no request, UNVERIFIED with the reason");
  console.log("[PASS] unit_squeeze_lead: " + n + " assertions");
})().catch((e) => {
  console.error("[FAIL] " + (e && e.stack ? e.stack : e));
  process.exit(1);
});

