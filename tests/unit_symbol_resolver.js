#!/usr/bin/env node
"use strict";
/* GC-01 回归：全栈统一带交易所前缀的证券解析器 + K 线写入量级门卫。
 * 复现的线上事故：裸码 000001 被后端当成深市平安银行（约 12 元），
 * 与上证实时点位 3,635.07 拼接后出现 +29,720.10% 的假阳线。 */
const path = require("path");
const S = require(path.join(__dirname, "../assets/symbol_resolver.js"));

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("SYMBOL RESOLVER ASSERTION FAILED: " + msg);
  passed++;
}
function eq(a, b, msg) {
  ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}

// 1. 四大宽基：显式前缀是唯一身份
const sse = S.resolveCanonicalSymbol("sh000001");
ok(sse.ok, "sh000001 resolves");
eq(sse.symbol, "sh000001", "SSE symbol");
eq(sse.kind, "index", "SSE kind");
eq(sse.stateKey, "sh000001", "index state key keeps the exchange prefix");
eq(sse.emSecid, "1.000001", "SSE eastmoney secid");
eq(sse.name, "上证指数", "SSE display name");
eq(S.resolveCanonicalSymbol("sh000300").kind, "index", "CSI300 is an index");
eq(S.resolveCanonicalSymbol("sz399001").stateKey, "sz399001", "SZSE component state key");
eq(S.resolveCanonicalSymbol("sz399006").emSecid, "0.399006", "ChiNext secid");
eq(S.INDEX_KEYS.join(","), "sh000001,sz399001,sz399006,sh000688,bj899050,sh000300", "the six broad indices, in display order");
eq(S.resolveCanonicalSymbol("sh000688").kind, "index", "STAR 50 is an index");
eq(S.resolveCanonicalSymbol("sh000688").name, "科创50", "STAR 50 display name");
eq(S.resolveCanonicalSymbol("bj899050").kind, "index", "BSE 50 is an index");
eq(S.resolveCanonicalSymbol("899050").symbol, "bj899050", "bare 899050 resolves to BSE 50 index");
ok(S.isIndexKey("sh000001") && !S.isIndexKey("000001") && !S.isIndexKey("sz000001"), "isIndexKey only accepts canonical index keys");

// 2. 同码不同市场：sz000001 是平安银行个股，绝不能和指数混
const pab = S.resolveCanonicalSymbol("sz000001");
eq(pab.kind, "stock", "sz000001 is a stock");
eq(pab.symbol, "sz000001", "Ping An symbol");
eq(pab.stateKey, "000001", "stock state key stays the bare 6-digit code");
eq(pab.emSecid, "0.000001", "Ping An secid");
eq(S.resolveCanonicalSymbol("sz000300").kind, "stock", "sz000300 is a Shenzhen stock, not CSI300");
ok(pab.stateKey !== sse.stateKey, "index and same-numbered stock never share a state/cache key");

// 3. 裸码歧义：默认按个股（搜索框语境），带 kind/ambiguousDefault 时按指数；都要标 ambiguous
const bare = S.resolveCanonicalSymbol("000001");
eq(bare.symbol, "sz000001", "bare 000001 defaults to the stock");
eq(bare.ambiguous, true, "bare 000001 is flagged ambiguous");
eq(S.resolveCanonicalSymbol("000001", { kind: "index" }).symbol, "sh000001", "bare 000001 + kind:index → SSE");
eq(S.resolveCanonicalSymbol("000300", { ambiguousDefault: "index" }).symbol, "sh000300", "legacy API default can prefer the index");
eq(S.resolveCanonicalSymbol("000300", { ambiguousDefault: "index" }).ambiguous, true, "…and still reports the ambiguity");
eq(S.resolveCanonicalSymbol("000001", { kind: "stock", ambiguousDefault: "index" }).symbol, "sz000001", "explicit kind beats the default");
eq(S.resolveCanonicalSymbol("600519").ambiguous, false, "ordinary codes are not ambiguous");
eq(S.resolveCanonicalSymbol("399006").symbol, "sz399006", "bare 399xxx can only be a Shenzhen index");
eq(S.resolveCanonicalSymbol("399006").kind, "index", "bare 399006 kind");

// 4. 个股交易所归属
const cases = [
  ["600519", "sh600519", "1.600519"], ["601857", "sh601857", "1.601857"], ["688008", "sh688008", "1.688008"],
  ["510300", "sh510300", "1.510300"], ["511990", "sh511990", "1.511990"], ["900901", "sh900901", "1.900901"],
  ["000400", "sz000400", "0.000400"], ["002081", "sz002081", "0.002081"], ["300750", "sz300750", "0.300750"],
  ["159915", "sz159915", "0.159915"], ["920593", "bj920593", "0.920593"], ["830799", "bj830799", "0.830799"],
  ["430047", "bj430047", "0.430047"]
];
cases.forEach(([code, sym, secid]) => {
  const r = S.resolveCanonicalSymbol(code);
  eq(r.symbol, sym, `exchange of ${code}`);
  eq(r.emSecid, secid, `secid of ${code}`);
  eq(r.kind, "stock", `${code} kind`);
  eq(r.stateKey, code, `${code} state key`);
});

// 5. 输入形态：大小写、空白、券商后缀
eq(S.resolveCanonicalSymbol("  SH000001 ").symbol, "sh000001", "trims and lowercases the prefix");
eq(S.resolveCanonicalSymbol("600519.SH").symbol, "sh600519", ".SH suffix");
eq(S.resolveCanonicalSymbol("600519.SS").symbol, "sh600519", ".SS suffix (Ptrade)");
eq(S.resolveCanonicalSymbol("000001.SZ").symbol, "sz000001", ".SZ suffix names the stock explicitly");
eq(S.resolveCanonicalSymbol("000001.SZ").ambiguous, false, "a suffix removes the ambiguity");
eq(S.resolveCanonicalSymbol("000001.SH").kind, "index", "000001.SH is the SSE index");
eq(S.resolveCanonicalSymbol("920593.BJ").symbol, "bj920593", ".BJ suffix");
["", null, undefined, "abc", "12345", "1234567", "sh12345", "xx000001", "000001.XX", {}, 600519.5].forEach((bad) => {
  const r = S.resolveCanonicalSymbol(bad);
  ok(r && r.ok === false && r.symbol === null, `rejects ${JSON.stringify(bad)}`);
});
eq(S.resolveCanonicalSymbol(600519).symbol, "sh600519", "numeric 6-digit input is accepted");
eq(S.resolveCanonicalSymbol("sh600519", { kind: "index" }).ok, false, "an explicit stock symbol cannot be forced into an index");

// 6. 辅助映射
eq(S.stateKeyOf("sh000001"), "sh000001", "stateKeyOf index");
eq(S.stateKeyOf("sz000001"), "000001", "stateKeyOf stock symbol");
eq(S.stateKeyOf("002081"), "002081", "stateKeyOf bare stock code");
eq(S.toTencentSymbol("sh000001"), "sh000001", "tencent symbol of an index key");
eq(S.toTencentSymbol("002081"), "sz002081", "tencent symbol of a stock key");
eq(S.toTencentSymbol("nope"), null, "tencent symbol of garbage is null");
eq(S.toVendorCode("sh000001"), "000001.SH", "vendor code of the index");
eq(S.toVendorCode("000001"), "000001.SZ", "vendor code of the bare stock code");
eq(S.toVendorCode("920593"), "920593.BJ", "vendor code BJ");
eq(S.klineAdjFor("sh000001", "qfq"), "none", "indices are never price-adjusted");
eq(S.klineAdjFor("sz399006", "hfq"), "none", "indices ignore hfq too");
eq(S.klineAdjFor("sz000001", "qfq"), "qfq", "stocks keep the requested adjustment");
eq(S.klineAdjFor("600519", "hfq"), "hfq", "stock hfq");
eq(S.klineAdjFor("600519", "bogus"), "qfq", "unknown adjustment falls back to qfq");
eq(S.klineAdjFor("600519", "none"), "none", "stock none");

// 7. 量级门卫：事故原样复现——120 根 12 元级日线冒充上证
const pingAnAsIndex = [];
for (let i = 0; i < 120; i++) pingAnAsIndex.push({ d: "2026-06-" + String((i % 28) + 1).padStart(2, "0"), o: 11.5, h: 12.2, l: 11.1, c: 11.13 + (i % 10) * 0.1, v: 1e6 });
const g1 = S.sanityGateBars(pingAnAsIndex, { kind: "index", refClose: 3639.59, period: "day" });
eq(g1.ok, false, "12-yuan bars are rejected for an index whose reference close is 3,639.59");
eq(g1.reason, "ref_close_mismatch", "rejection reason names the reference mismatch");
ok(/3639\.59/.test(g1.detail) && g1.deviationPct < -90, "diagnostic detail carries the numbers");

function series(closes) { return closes.map((c, i) => ({ d: "2026-11-" + String(i + 1).padStart(2, "0"), o: c, h: c * 1.005, l: c * 0.995, c, v: 1000 })); }
eq(S.sanityGateBars(series([3600, 3610, 3625, 3635.07]), { kind: "index", refClose: 3639.59, period: "day" }).ok, true, "a genuine index series passes");
// 阈值边界：指数 12%，个股 35%
eq(S.sanityGateBars(series([100, 111.9]), { kind: "index", refClose: 100, period: "day" }).ok, true, "index last close +11.9% vs reference passes");
eq(S.sanityGateBars(series([100, 112.1]), { kind: "index", refClose: 100, period: "day" }).ok, false, "index last close +12.1% vs reference is rejected");
eq(S.sanityGateBars(series([10, 13.4]), { kind: "stock", refClose: 10, period: "day" }).ok, true, "stock +34% passes");
eq(S.sanityGateBars(series([10, 13.6]), { kind: "stock", refClose: 10, period: "day" }).ok, false, "stock +36% is rejected");
eq(S.sanityGateBars(series([10, 13.6]), { kind: "stock", refClose: 10, period: "day", allowJump: true }).ok, true, "new-listing / relisting override lets it through");
eq(S.sanityGateBars(series([10, 6.4]), { kind: "stock", refClose: 10, period: "day" }).ok, false, "stock −36% is rejected");
// 序列内部跳变（日线）
const innerJump = S.sanityGateBars(series([3600, 3610, 12.16, 3635]), { kind: "index", refClose: 3639, period: "day" });
eq(innerJump.ok, false, "an in-series daily jump beyond the limit is rejected");
eq(innerJump.reason, "inner_jump", "inner jump reason");
eq(S.sanityGateBars(series([3000, 3500, 3635]), { kind: "index", refClose: 3639, period: "month" }).ok, true, "monthly bars may legitimately move more than a daily limit");
// 无基准时不放水：只做结构与内部跳变检查，并明确标注
const noRef = S.sanityGateBars(series([3600, 3610]), { kind: "index", period: "day" });
eq(noRef.ok, true, "no reference: structurally sound data passes");
eq(noRef.refChecked, false, "…but is flagged as not reference-checked");
// 结构非法
eq(S.sanityGateBars([], { kind: "stock" }).reason, "empty", "empty series");
eq(S.sanityGateBars(null, { kind: "stock" }).reason, "empty", "null series");
eq(S.sanityGateBars(series([10, NaN]), { kind: "stock" }).reason, "bad_bar", "NaN close");
eq(S.sanityGateBars(series([10, -1]), { kind: "stock" }).reason, "bad_bar", "negative close");
eq(S.sanityGateBars([{ d: "2026-12-01", o: 10, h: 9, l: 11, c: 10, v: 1 }], { kind: "stock" }).reason, "bad_bar", "high below low");
eq(S.sanityGateBars(series([10, 10.1]), { kind: "nonsense" }).ok, true, "unknown kind is treated as stock");
// 请求与响应身份必须一致
eq(S.assertSameInstrument("sh000001", { symbol: "sh000001", kind: "index" }).ok, true, "response identity matches request");
eq(S.assertSameInstrument("sh000001", { symbol: "sz000001", kind: "stock" }).ok, false, "a stock answer to an index request is rejected");
eq(S.assertSameInstrument("sh000001", {}).ok, true, "pre-4.1 responses without identity fall through to the magnitude gate");

console.log("=== SYMBOL RESOLVER SUITE PASSED:", passed, "assertions ===");
