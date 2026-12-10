#!/usr/bin/env node
"use strict";
/* U9 · 「复制发微信长辈叮嘱」：4 行、零英文缩写、价位全部来自内核剧本。
 * 样本：2026-12-10 真实行情抓取 + 合成日线；持仓是测试假设（8,000 股卖出 5,000 剩 3,000，成本 16.50）。 */
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const feed = require("./helpers/load_feed.js")();
const { synthBars } = require("./helpers/synth_bars.js");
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
const Q = (sym) => feed.parseTencentQuote(sym, FIX.quotes[sym]);
const T_AFTER = Date.parse("2026-12-10T15:30:00+08:00");
const T_NEXT = Date.parse("2026-12-11T09:20:00+08:00");
const GRANDMA = { code: "688203", name: "海正生材", shares: 3000, availableShares: 3000, lockedBuyShares: 0, cost: 16.5, lots: [{ ts: "2026-11-18 10:02", type: "ANCHOR", shares: 8000, priceCents: 1650, totalCents: 13200000 }, { ts: "2026-12-10 10:40", type: "SELL", shares: 5000, priceCents: 2074, totalCents: 10360000 }] };
const BARS_203 = synthBars("2026-12-09", 80, 17.28, 7, { vol: 0.03, drift: 0 });
const DAY_203 = { d: "2026-12-10", o: 17.2, h: 20.74, l: 17.2, c: 20.74, v: 22123509 };
const CAT_203 = FIX.catalysts.sh688203.type2;
const noLatin = (text, name) => !/[A-Za-z]/.test(String(text).split(name).join(""));
const runner = (holding) => core.decide({ code: "688203", name: "海正生材", bars: BARS_203.concat([DAY_203]), barsCapturedMs: T_AFTER, nowMs: T_NEXT, quote: { px: 20.74, pct: 20.02 }, holding: holding, tape: Q("sh688203"), catalysts: CAT_203 });

// ---- 1. 奔跑仓：四行，零英文，价位与剧本逐字一致 ----
{
  const d = runner(GRANDMA);
  const pb = core.playbook(d);
  const note = core.elderNote({ decision: d, playbook: pb, catalysts: CAT_203, nowMs: T_NEXT });
  ok(note.status === "OK" && note.lines.length === 4 && note.text === note.lines.join("\n"), "four lines, text is exactly the four lines joined");
  ok(Object.isFrozen(note) && Object.isFrozen(note.lines), "note is frozen");
  ok(noLatin(note.text, "海正生材"), "no ASCII letters anywhere outside the stock name: " + note.text);
  ok(/海正生材/.test(note.lines[0]) && /3,000 股/.test(note.lines[0]) && /全部.*可以卖|都可以卖/.test(note.lines[0]), "line 1: shares left and that all of them can be sold today");
  const sell = pb.lines.find((l) => l.kind === "sell");
  const nums = (s) => (String(s).match(/\d+\.\d{2}/g) || []).join(",");
  ok(sell && nums(sell.when).length > 0 && note.lines[1].indexOf(nums(sell.when).split(",")[0]) >= 0 && /1,500 股/.test(note.lines[1]), "line 2: the playbook's own trim trigger price and the exact share count (1,500)");
  ok(/如果/.test(note.lines[1]) && /就/.test(note.lines[1]), "line 2 is an if-then sentence");
  const floor = d.trail.line.toFixed(2);
  ok(note.lines[2].indexOf(floor + " 元") >= 0 && /收盘/.test(note.lines[2]) && /3,000 股/.test(note.lines[2]), "line 3: stop = the kernel trailing line " + floor + ", close-only, with the sellable share count");
  ok(note.lines[3].indexOf("海正生材涨停，现价20.74元") >= 0 && /10:33/.test(note.lines[3]), "line 4 quotes the latest letter-free flash verbatim with its time");
  ok(note.lines[3].indexOf("3D") < 0, "a flash whose title carries an English abbreviation is not pasted into the note");
  ok(!/震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/.test(note.text), "no fence-sitting filler");
  // 价位换了，叮嘱必须跟着换（不是写死的）
  const d2 = core.decide({ code: "688203", name: "海正生材", bars: BARS_203.concat([Object.assign({}, DAY_203, { c: 19.0, h: 19.0 })]), barsCapturedMs: T_AFTER, nowMs: T_NEXT, quote: { px: 19.0, pct: 10 }, holding: GRANDMA });
  const note2 = core.elderNote({ decision: d2, playbook: core.playbook(d2), catalysts: CAT_203, nowMs: T_NEXT });
  ok(note2.lines[1] !== note.lines[1], "a different close produces a different line 2");
}
// ---- 2. 今天刚买的：明天才能卖 ----
{
  const fresh = Object.assign({}, GRANDMA, { shares: 1000, availableShares: 0, lockedBuyShares: 1000, lots: [{ ts: "2026-12-10 10:02", type: "BUY", shares: 1000, priceCents: 1900, totalCents: 1900000 }] });
  const d = runner(fresh);
  const note = core.elderNote({ decision: d, playbook: core.playbook(d), catalysts: CAT_203, nowMs: T_NEXT });
  ok(/今天不能卖/.test(note.lines[0]) && /明天/.test(note.lines[0]) && noLatin(note.text, "海正生材"), "bought today → line 1 says it cannot be sold until tomorrow, in plain words: " + note.lines[0]);
  const part = Object.assign({}, GRANDMA, { shares: 4000, availableShares: 3000, lockedBuyShares: 1000, lots: GRANDMA.lots.concat([{ ts: "2026-12-10 13:02", type: "BUY", shares: 1000, priceCents: 2000, totalCents: 2000000 }]) });
  const dp = runner(part);
  const np = core.elderNote({ decision: dp, playbook: core.playbook(dp), catalysts: CAT_203, nowMs: T_NEXT });
  ok(/4,000 股/.test(np.lines[0]) && /1,000 股/.test(np.lines[0]) && /3,000 股/.test(np.lines[0]) && /明天才能卖/.test(np.lines[0]), "partly locked → total, locked and sellable counts are all stated: " + np.lines[0]);
}
// ---- 3. 炸板持有人：分水岭价位来自剧本 ----
{
  const hold034 = { code: "000034", name: "神州数码", shares: 600, availableShares: 600, lockedBuyShares: 0, cost: 24.8, lots: [{ ts: "2026-11-20 10:00", type: "BUY", shares: 600, priceCents: 2480 }] };
  const bars034 = synthBars("2026-12-09", 80, 25.04, 1, { vol: 0.03, drift: 0 });
  const d = core.decide({ code: "000034", name: "神州数码", bars: bars034, nowMs: T_AFTER, quote: { px: 25.59, pct: 2.2, live: true }, holding: hold034, tape: Q("sz000034"), catalysts: FIX.catalysts.sz000034.type2 });
  const pb = core.playbook(d);
  const note = core.elderNote({ decision: d, playbook: pb, catalysts: FIX.catalysts.sz000034.type2, nowMs: T_AFTER });
  ok(pb.tag === "BROKEN" && /25\.98/.test(note.lines[1]) && /600 股/.test(note.lines[1]), "broken board: line 2 carries the reclaim price 25.98 and the share count");
  ok(note.lines[2].indexOf(d.levels.stop.toFixed(2) + " 元") >= 0, "line 3 carries the kernel stop " + d.levels.stop.toFixed(2));
  ok(noLatin(note.text, "神州数码"), "no ASCII letters: " + note.text);
}
// ---- 4. 消息取不到 / 没有消息：照实说，不编 ----
{
  const d = runner(GRANDMA);
  const pb = core.playbook(d);
  const unv = core.elderNote({ decision: d, playbook: pb, catalysts: null, nowMs: T_NEXT });
  ok(/未核验/.test(unv.lines[3]) && !/《/.test(unv.lines[3]), "catalysts not fetched → line 4 says unverified and quotes nothing");
  const none = core.elderNote({ decision: d, playbook: pb, catalysts: [], nowMs: T_NEXT });
  ok(/没有查到/.test(none.lines[3]) && !/未核验/.test(none.lines[3]), "fetched but empty → line 4 says nothing was found");
  const latinOnly = core.elderNote({ decision: d, playbook: pb, catalysts: [{ time: "2026-12-10 12:54:02", title: "【财通化工&基础化工-行业点评】3D打印耗材乳酸/聚乳酸行业点评" }], nowMs: T_NEXT });
  ok(/1 条/.test(latinOnly.lines[3]) && !/3D/.test(latinOnly.lines[3]) && noLatin(latinOnly.text, "海正生材"), "only abbreviation-carrying flashes → count is stated, title is not pasted");
  const old = core.elderNote({ decision: d, playbook: pb, catalysts: [{ time: "2026-11-01 09:00:00", title: "海正生材旧消息" }], nowMs: T_NEXT });
  ok(old.lines[3].indexOf("海正生材旧消息") < 0, "a flash from weeks ago is not presented as the catalyst");
}
// ---- 5. 没有持仓 / 剧本未核验 ----
{
  const flat = runner(null);
  const e = core.elderNote({ decision: flat, playbook: core.playbook(flat), catalysts: CAT_203, nowMs: T_NEXT });
  ok(e.status === "EMPTY" && e.lines.length === 0 && e.text === "", "no shares held → nothing to send");
  const bad = core.decide({ code: "688203", name: "海正生材", bars: [], nowMs: T_NEXT, quote: { px: 20.74, pct: 20.02 }, holding: GRANDMA });
  const u = core.elderNote({ decision: bad, playbook: core.playbook(bad), catalysts: CAT_203, nowMs: T_NEXT });
  ok(u.status === "UNVERIFIED" && u.lines.length === 4 && /3,000 股/.test(u.lines[0]) && /未核验/.test(u.text) && !/\d+\.\d{2} 元/.test(u.lines[1] + u.lines[2]), "no closed bars → shares are stated, prices are not invented, the note says unverified");
  ok(noLatin(u.text, "海正生材"), "unverified note has no ASCII letters either");
}
// ---- 6. 缩写翻译表 ----
{
  ok(core.plainZh("收盘跌破 MA10 20.50（昨收 + 2 倍 ATR）") === "收盘跌破 十日均线 20.50（昨收 + 2 倍 日均波幅）", "MA10 / ATR are spelled out");
  ok(core.plainZh("MA5 MA20 MA60") === "五日均线 二十日均线 六十日均线", "MA5 / MA20 / MA60 are spelled out");
  ok(core.plainZh("费城半导体 SOX −2.4%、SK 海力士 −3.1%、韩国 KOSPI −1.5%、纳斯达克 100 NDX、VIX 24.5") === "美国芯片指数 −2.4%、韩国海力士 −3.1%、韩国股市 −1.5%、纳斯达克 100、美股恐慌指数 24.5", "overseas tickers are spelled out for the elder page");
  ok(!/[A-Za-z]/.test(core.plainZh("费城半导体 SOX + 韩国芯片未核验（费城半导体 SOX：没有行情时间；SK 海力士：没有行情时间；韩国 KOSPI：没有行情时间）")), "an unverified overseas chain reads with zero Latin letters");
}
console.log("[PASS] unit_elder_note: " + n + " assertions");
if (process.argv.includes("--print")) {
  const d = runner(GRANDMA);
  console.log(core.elderNote({ decision: d, playbook: core.playbook(d), catalysts: CAT_203, nowMs: T_NEXT }).text);
}
