#!/usr/bin/env node
"use strict";
/* U3 · 有据排雷：每一项只有三种结论——通过(PASS) / 不通过(FAIL) / 未核验(UNVERIFIED)。
 * 通过和不通过都必须带证据（来源 + 原文/数字 + 时间）；没有证据就是未核验，绝不默认给绿灯。
 * 样本全部来自 2026-12-10 14:24 的真实抓取（tests/fixtures/live_20261210.json）：
 *   688203 海正生材（PE 129.71，10-26 有计提资产减值公告）、000034 神州数码（12-03 股票交易异常波动公告）、
 *   688008 澜起科技（没抓公告）、588200 科创芯片ETF（行情里 PE 字段为空）。 */
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const feed = require("./helpers/load_feed.js")();
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/live_20261210.json"), "utf8"));
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const core = K.core;
const NOW = Date.parse("2026-12-10T14:24:30+08:00");
const Q = (sym) => feed.parseTencentQuote(sym, FIX.quotes[sym]);
const dim = (a, key) => a.dims.find((d) => d.key === key);
const everyVerdictHasEvidence = (a) => a.dims.every((d) => d.state === "UNVERIFIED" || (d.evidence.length > 0 && d.evidence.every((e) => e.source && e.text)));

// ---- 0. ETF 的价格是三位小数：行情解析不能抹成两位 ----
{
  const q = Q("sh588200");
  ok(q.price === 0.957 && q.prevClose === 0.941 && q.high === 1.021 && q.limitUp === 1.129 && q.limitDown === 0.753, "ETF quote keeps 3 decimals (0.957, not 0.96)");
  ok(Q("sh688008").price === 147.54 && Q("sz000034").limitUp === 27.54, "stocks stay at 2 decimals");
  ok(core.priceDecimals("588200", "科创芯片ETF嘉实") === 3 && core.priceDecimals("688008", "澜起科技") === 2 && core.priceDecimals("511990") === 3, "kernel knows the tick precision per instrument kind");
  ok(core.fmtPx(0.957, "588200") === "0.957" && core.fmtPx(147.5, "688008") === "147.50" && core.fmtPx(null, "688008") === "--", "fmtPx formats by instrument kind; null → --");
  // ETF 的价位也按三位小数给，否则 1 元左右的基金止损只能以 1% 为一格
  const rnd = (() => { let s = 588200; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); })();
  const bars = []; let c = 0.9; let t = Date.parse("2026-12-09T00:00:00Z"); const days = [];
  while (days.length < 80) { const d = new Date(t); if (d.getUTCDay() % 6 !== 0) days.unshift(d.toISOString().slice(0, 10)); t -= 86400000; }
  days.forEach((d) => { const pc = c; c = +(c * (1 + (rnd() - 0.5) * 0.03)).toFixed(3); bars.push({ d, o: pc, h: +(Math.max(c, pc) * 1.008).toFixed(3), l: +(Math.min(c, pc) * 0.992).toFixed(3), c, v: 5e6 }); });
  const d = core.decide({ code: "588200", name: "科创芯片ETF嘉实", bars, nowMs: NOW, quote: { px: 0.957 }, holding: null });
  const L = d.levels;
  ok(d.status === "OK" && d.kind === "ETF", "ETF gets a decision");
  const is3 = (v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6;
  ok([L.stop, L.buyLow, L.buyHigh, L.trim1Low, L.ma20].every(is3) && [L.stop, L.buyLow, L.buyHigh, L.trim1Low].some((v) => Math.abs(v * 100 - Math.round(v * 100)) > 1e-6), "ETF levels are resolved to 0.001");
}
// ---- 1. 什么都没有 → 全部未核验，绝不是绿灯 ----
{
  const a = core.riskAudit({ code: "600000", name: "浦发银行", nowMs: NOW });
  ok(a.dims.length === 6 && a.dims.every((d) => d.state === "UNVERIFIED" && d.evidence.length === 0), "no inputs → six dimensions, all UNVERIFIED");
  ok(a.level === "UNVERIFIED" && a.score === null && a.safetyScore === null && /未核验|没有证据/.test(a.levelLabel), "no inputs → level UNVERIFIED, no score, label says so");
  ok(a.checks.length === 6 && a.checks.every((c) => c.status === "unverified" && /未核验/.test(c.badge)), "legacy view: status 'unverified', never 'ok'");
}
// ---- 2. 688203：真实行情 + 真实公告 ----
{
  const a = core.riskAudit({ code: "688203", name: "海正生材", nowMs: NOW, quote: Q("sh688203"), notices: FIX.catalysts.sh688203.type0, catalysts: FIX.catalysts.sh688203.type2 });
  const v = dim(a, "valuation");
  ok(v.state === "FAIL" && v.severity === "warn" && /129\.7/.test(v.badge + v.detail) && v.evidence[0].source.indexOf("腾讯") >= 0 && /129\.71/.test(v.evidence[0].text) && /2026-12-10 14:23/.test(v.evidence[0].asOf), "valuation: PE 129.71 quoted from the L1 feed with its timestamp → FAIL(warn)");
  const g = dim(a, "guidance");
  ok(g.state === "FAIL" && g.evidence.some((e) => e.text.indexOf("计提资产减值准备") >= 0 && /2026-10-26/.test(e.asOf)), "guidance: the 10-26 impairment announcement is quoted as the reason");
  const r = dim(a, "regulatory");
  ok(r.state === "PASS" && /2 条/.test(r.evidence[0].text) && r.evidence[0].source.indexOf("公告") >= 0, "regulatory: PASS is backed by 'checked 2 formal announcements'");
  ok(dim(a, "unlock").state === "PASS" && dim(a, "unlock").evidence.length > 0, "unlock/reduction: PASS with evidence");
  const lq = dim(a, "liquidity");
  ok(lq.state === "PASS" && /4\.35/.test(lq.evidence[0].text), "liquidity: 4.35 亿 traded by 14:23 → PASS");
  ok(dim(a, "bias").state === "UNVERIFIED" && /日线/.test(dim(a, "bias").detail), "bias: no closed bars → UNVERIFIED, says why");
  ok(a.level === "CAUTION" && typeof a.score === "number" && a.score < 100 && a.failCount === 2 && a.unverifiedCount === 1, "two FAILs → CAUTION with a score over the verified dimensions");
  ok(everyVerdictHasEvidence(a), "every PASS / FAIL carries evidence");
}
// ---- 3. 000034：异常波动公告 → 监管项不通过，原文可见 ----
{
  const a = core.riskAudit({ code: "000034", name: "神州数码", nowMs: NOW, quote: Q("sz000034"), notices: FIX.catalysts.sz000034.type0, catalysts: FIX.catalysts.sz000034.type2 });
  const r = dim(a, "regulatory");
  ok(r.state === "FAIL" && r.severity === "warn" && r.evidence.some((e) => e.text.indexOf("股票交易异常波动公告") >= 0 && /2026-12-03/.test(e.asOf)), "regulatory: FAIL quotes the 12-03 abnormal-volatility announcement");
  ok(dim(a, "valuation").state === "PASS" && /41\.11/.test(dim(a, "valuation").evidence[0].text), "valuation: PE 41.11 → PASS with the number");
  ok(a.level !== "SAFE" && everyVerdictHasEvidence(a), "not green; evidence everywhere");
}
// ---- 4. 688008：没取到公告 → 三项未核验，不能是绿灯 ----
{
  const a = core.riskAudit({ code: "688008", name: "澜起科技", nowMs: NOW, quote: Q("sh688008"), notices: null, catalysts: null });
  ok(["regulatory", "guidance", "unlock"].every((k) => dim(a, k).state === "UNVERIFIED" && /未取到|没取到/.test(dim(a, k).detail)), "announcements not fetched → those dimensions are UNVERIFIED");
  ok(dim(a, "valuation").state === "PASS" && dim(a, "liquidity").state === "PASS", "what the quote proves still passes");
  ok(a.level === "UNVERIFIED" && a.safetyScore === null && a.failCount === 0 && a.unverifiedCount === 4, "no FAIL but unverified items → UNVERIFIED, never SAFE");
  // 公告接口返回 0 条：不能当成「查过了没问题」
  const b = core.riskAudit({ code: "688008", name: "澜起科技", nowMs: NOW, quote: Q("sh688008"), notices: [], catalysts: [] });
  ok(dim(b, "regulatory").state === "UNVERIFIED" && /0 条/.test(dim(b, "regulatory").detail), "an empty announcement list is not proof of a clean record");
}
// ---- 5. 全部有证据且无风险 → 才是绿灯 ----
{
  const hist = []; let c = 140; let t = Date.parse("2026-12-09T00:00:00Z"); const days = [];
  while (days.length < 80) { const d = new Date(t); if (d.getUTCDay() % 6 !== 0) days.unshift(d.toISOString().slice(0, 10)); t -= 86400000; }
  days.forEach((d, i) => { const pc = c; c = +(145.9 - (79 - i) * 0.05).toFixed(2); hist.push({ d, o: pc, h: +(c * 1.01).toFixed(2), l: +(c * 0.99).toFixed(2), c, v: 2e5 }); });
  const q = Q("sh688008");
  const decision = core.decide({ code: "688008", name: "澜起科技", bars: hist, nowMs: NOW, quote: { px: q.price }, holding: null });
  const clean = [{ time: "2026-12-01 18:00:00", title: "澜起科技：关于召开2026年第三次临时股东大会的通知" }, { time: "2026-11-20 17:30:00", title: "澜起科技：2026年第三季度权益分派实施公告" }];
  const a = core.riskAudit({ code: "688008", name: "澜起科技", nowMs: NOW, quote: q, decision, notices: clean, catalysts: [{ time: "2026-12-09 10:00:00", title: "澜起科技：DDR5 渗透率提升" }] });
  ok(a.dims.every((d) => d.state === "PASS") && a.level === "SAFE" && a.score === 100 && a.safetyScore === 100, "six PASSes with evidence → SAFE");
  ok(everyVerdictHasEvidence(a) && dim(a, "bias").evidence.some((e) => /MA20/.test(e.text) && /2026-12-09/.test(e.asOf)), "bias evidence names MA20 and the bar date it comes from");
  // 现价跌到止损线下方 → 乖离项不通过，数字与内核止损一致
  const below = core.riskAudit({ code: "688008", name: "澜起科技", nowMs: NOW, quote: Object.assign({}, q, { price: decision.levels.stop - 0.5 }), decision: core.decide({ code: "688008", name: "澜起科技", bars: hist, nowMs: NOW, quote: { px: decision.levels.stop - 0.5 }, holding: null }), notices: clean, catalysts: [] });
  ok(dim(below, "bias").state === "FAIL" && dim(below, "bias").detail.indexOf(decision.levels.stop.toFixed(2)) >= 0 && below.hardStop === decision.levels.stop, "below the stop → FAIL, quoting the kernel's stop");
}
// ---- 6. ETF：不查公司市盈率 / 业绩指引 / 解禁 / ST；只看乖离与流动性 ----
{
  const a = core.riskAudit({ code: "588200", name: "科创芯片ETF嘉实", nowMs: NOW, quote: Q("sh588200"), notices: null, catalysts: null });
  ok(a.kind === "ETF" && a.dims.map((d) => d.key).join() === "bias,liquidity", "ETF: only bias + liquidity apply");
  ok(a.skipped.length === 4 && a.skipped.some((s) => s.key === "valuation" && /ETF/.test(s.why)) && !a.dims.some((d) => /PE|市盈率/.test(d.badge)), "ETF: empty PE field is 'not applicable', not a valuation risk");
  ok(dim(a, "liquidity").state === "PASS" && /52\.36/.test(dim(a, "liquidity").evidence[0].text), "ETF liquidity from the real amount (52.36 亿)");
}
// ---- 7. 负面证据：名字带 ST、档案里的立案、减持公告 ----
{
  const st = core.riskAudit({ code: "000877", name: "ST天山", nowMs: NOW, quote: Object.assign({}, Q("sz000034"), { name: "ST天山" }), notices: [{ time: "2026-12-01 18:00:00", title: "ST天山：关于公司股票被实施其他风险警示的公告" }], catalysts: [] });
  ok(dim(st, "regulatory").state === "FAIL" && dim(st, "regulatory").severity === "danger" && st.level === "DANGER", "ST in the name → regulatory FAIL(danger) → DANGER");
  const red = core.riskAudit({ code: "600001", name: "某公司", nowMs: NOW, quote: Q("sz000034"), notices: [{ time: "2026-12-05 19:00:00", title: "某公司：关于控股股东减持股份计划的预披露公告" }, { time: "2026-11-01 19:00:00", title: "某公司：关于收到中国证监会立案告知书的公告" }], catalysts: [] });
  ok(dim(red, "unlock").state === "FAIL" && dim(red, "unlock").evidence[0].text.indexOf("减持股份计划") >= 0, "a reduction plan announcement → unlock FAIL with the title");
  const shareCirc = core.riskAudit({ code: "002439", name: "网安样本", nowMs: NOW, quote: Q("sz000034"), notices: [{ time: "2026-12-28 19:00:00", title: "关于部分限售股份上市流通的提示性公告" }], catalysts: [] });
  ok(dim(shareCirc, "unlock").state === "FAIL" && dim(shareCirc, "unlock").evidence[0].text.indexOf("股份上市流通") >= 0, "股份上市流通 announcement → unlock FAIL");
  ok(dim(red, "regulatory").state === "FAIL" && dim(red, "regulatory").severity === "danger" && dim(red, "regulatory").evidence[0].text.indexOf("立案告知书") >= 0, "an investigation notice → regulatory FAIL(danger)");
  const done = core.riskAudit({ code: "600001", name: "某公司", nowMs: NOW, quote: Q("sz000034"), notices: [{ time: "2026-12-05 19:00:00", title: "某公司：关于股东减持计划实施完毕的公告" }], catalysts: [] });
  ok(dim(done, "unlock").state === "PASS", "'reduction completed' is not an overhang");
  const stale = core.riskAudit({ code: "600001", name: "某公司", nowMs: NOW, quote: Q("sz000034"), notices: [{ time: "2026-01-05 19:00:00", title: "某公司：关于控股股东减持股份计划的预披露公告" }, { time: "2026-12-01 19:00:00", title: "某公司：董事会决议公告" }], catalysts: [] });
  ok(dim(stale, "unlock").state === "PASS", "an announcement older than 120 days no longer counts");
  // 盘中成交额还小：不能下结论
  const thin = core.riskAudit({ code: "600001", name: "某公司", nowMs: Date.parse("2026-12-10T09:40:00+08:00"), quote: Object.assign({}, Q("sz000034"), { amountWan: 3000, timeRaw: "20261210094000", exchangeTs: 20261210094000 }), notices: null, catalysts: null });
  ok(dim(thin, "liquidity").state === "UNVERIFIED" && /收盘/.test(dim(thin, "liquidity").detail), "small amount mid-session → UNVERIFIED until the close");
  const dead = core.riskAudit({ code: "600001", name: "某公司", nowMs: Date.parse("2026-12-10T15:30:00+08:00"), quote: Object.assign({}, Q("sz000034"), { amountWan: 3000, timeRaw: "20261210150003", exchangeTs: 20261210150003 }), notices: null, catalysts: null });
  ok(dim(dead, "liquidity").state === "FAIL" && dim(dead, "liquidity").severity === "danger", "0.3 亿 for the whole day → liquidity FAIL");
}
console.log("=== RISK EVIDENCE SUITE PASSED: " + n + " assertions ===");
