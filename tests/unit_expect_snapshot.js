#!/usr/bin/env node
"use strict";
/* U14 · 期望快照：把内核在固定输入下的输出逐字打印出来，和 tests/snapshots/v10_1_expect.txt 逐字节比对。
 * 覆盖：竞价各阶段、撤单陷阱、尾盘竞价、午后冲高回落的盘面温度、龙虎榜 × 奔跑仓竞价剧本、微信长辈叮嘱、口令锁状态、板块主线 / 陷阱、量化灯。
 * 输入全部是合成数字或 2026-12-10 的公开行情抓取；持仓是测试假设，不是任何人的真实账本。
 *   node tests/unit_expect_snapshot.js            比对（不一致即失败，并打印第一处差异）
 *   node tests/unit_expect_snapshot.js --update   内核输出有意变更后，重写快照（提交前人工看 diff） */
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const feed = require("./helpers/load_feed.js")();
const { synthBars } = require("./helpers/synth_bars.js");
const gen = require(path.join(__dirname, "../scripts/gen_statechart.js"));
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/live_20261210.json"), "utf8"));
const core = K.core;
const SNAP = path.join(__dirname, "snapshots/v10_1_expect.txt");
const DAY = "2026-12-11";
const bj = (s) => Date.parse(s + "+08:00");
const at = (hms) => bj(DAY + "T" + hms);
const out = [];
const h = (t) => out.push("", "== " + t + " ==");
const p = (label, v) => out.push(label + ": " + (typeof v === "string" ? v : JSON.stringify(v)));

async function build() {
  // ---------- 1. 竞价时钟 ----------
  h("1. 竞价时钟（北京时间 → 阶段 / 是否竞价 / 能否撤单 / 距下一段秒数 / 美东时间）");
  ["09:14:59", "09:15:00", "09:19:50", "09:20:00", "09:25:00", "09:30:00", "11:30:00", "13:00:00", "14:57:00", "15:00:00", "15:05:00", "15:30:00"].forEach((t) => {
    const c = core.auctionClock(at(t));
    out.push([t, c.phase, c.label, "竞价=" + c.isAuction, "可撤=" + c.cancelable, "下一段=" + c.nextPhase + "/" + c.secondsToNext + "s", "美东 " + c.et].join(" | "));
  });
  p("周六 09:20", core.auctionClock(bj("2026-12-12T09:20:00")).label);
  p("夏令时 07-10 09:16 的美东时间", core.auctionClock(bj("2026-07-10T09:16:00")).et);

  // ---------- 2. 竞价读数 ----------
  h("2. 竞价读数（合成盘口：昨收 100，20cm）");
  const book = (px, matched, ub, us) => ({ bids: [{ px, vol: matched }, { px: 0, vol: ub }], asks: [{ px, vol: matched }, { px: 0, vol: us }] });
  const Q = (o) => Object.assign({ code: "688981", name: "中芯国际", prevClose: 100, price: 0, open: 0, timeRaw: "", limitUp: 120, limitDown: 80 }, o);
  const show = (label, r) => {
    p(label, { status: r.status, phase: r.phase, virtualPx: r.virtualPx, gapPct: r.gapPct, matchedLots: r.matchedLots, unmatchedBuyLots: r.unmatchedBuyLots, unmatchedSellLots: r.unmatchedSellLots, cancelTrap: r.cancelTrap, closing: r.closing, asOf: r.asOf });
    (r.lines || []).forEach((l) => out.push("    · " + (typeof l === "string" ? l : JSON.stringify(l))));
  };
  show("09:16 可撤单", core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211091600" }, book(106, 5000, 9000, 1000))), nowMs: at("09:16:02"), trail: [] }));
  const trail = [{ ms: at("09:17:00"), px: 106, matched: 5000, ub: 9000, us: 1000 }, { ms: at("09:19:30"), px: 108, matched: 6000, ub: 14000, us: 600 }];
  show("09:20:32 撤单过半", core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211092030" }, book(101.2, 6500, 800, 5200))), nowMs: at("09:20:32"), trail }));
  show("09:20:32 没撤", core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211092030" }, book(107.6, 9000, 11000, 800))), nowMs: at("09:20:32"), trail }));
  const pmTrail = [{ ms: at("14:50:00"), px: 103.2, continuous: true }, { ms: at("14:56:30"), px: 103, continuous: true }];
  show("14:58:30 尾盘砸", core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211145830", price: 103 }, book(100.5, 3000, 400, 6000))), nowMs: at("14:58:32"), trail: pmTrail }));
  show("14:58:30 尾盘抢", core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261211145830", price: 103 }, book(105.4, 3000, 7000, 300))), nowMs: at("14:58:32"), trail: pmTrail }));
  show("10:30 非竞价时段", core.auctionRead({ quote: Q({ timeRaw: "20261211103015", price: 103, open: 104, bids: [{ px: 102.99, vol: 5 }], asks: [{ px: 103, vol: 7 }] }), nowMs: at("10:30:20"), trail: [] }));
  show("09:16 行情还是昨天的", core.auctionRead({ quote: Q(Object.assign({ timeRaw: "20261210150003", price: 100 }, book(106, 5000, 9000, 1000))), nowMs: at("09:16:02"), trail: [] }));
  show("没有行情", core.auctionRead({ quote: null, nowMs: at("09:17:02") }));
  const fx = core.auctionRead({ quote: Q({ timeRaw: "20261211151000", price: 104.2 }), nowMs: at("15:10:00"), trail: [] });
  p("15:10 盘后固定价格（科创板）", fx.fixedPrice);

  // ---------- 3. 盘面温度 ----------
  h("3. 盘面温度（六大宽基 60% + 封板率 40%）");
  const IDX = (sym, name, px, hi, lo, pct, prev) => ({ sym, name, price: px, high: hi, low: lo, pct, prevClose: prev, asOf: "2026-12-11 14:10:00" });
  const base = [["sh000001", "上证指数", 3640], ["sz399001", "深证成指", 11712], ["sz399006", "创业板指", 2451], ["sh000688", "科创50", 1172], ["bj899050", "北证50", 1482], ["sh000300", "沪深300", 4240]];
  const strong = base.map(([s, n, prev]) => IDX(s, n, +(prev * 1.012).toFixed(2), +(prev * 1.013).toFixed(2), +(prev * 0.999).toFixed(2), 1.2, prev));
  const plunge = base.map(([s, n, prev]) => IDX(s, n, +(prev * 0.994).toFixed(2), +(prev * 1.011).toFixed(2), +(prev * 0.993).toFixed(2), -0.6, prev));
  const temp = (label, input) => {
    const t = core.marketTemperature(input);
    p(label, { status: t.status, score: t.score, label: t.label, shape: t.shape || null, note: t.note || "" });
    (t.components || []).forEach((c) => out.push("    · " + c.key + " 权重 " + c.weight + " 分数 " + c.score + " " + c.value + (c.verified ? "" : "（未核验）")));
    if (t.text) out.push("    " + t.text);
    if (t.shapeText) out.push("    " + t.shapeText);
  };
  temp("14:10 全线靠近高点，封 80 / 炸 20", { indices: strong, pulse: { ztCount: 80, zbCount: 20, asOf: "2026-12-11 14:10:05", source: "东方财富涨停池" }, margin: { date: "2026-12-10", balanceYi: 18650.5, chgYi: -32.1 }, nowMs: at("14:10:10") });
  temp("14:10 午后冲高回落（早盘 +1.1%，现在 −0.6%），封 30 / 炸 28", { indices: plunge, pulse: { ztCount: 30, zbCount: 28, asOf: "2026-12-11 14:10:05", source: "东方财富涨停池" }, margin: null, nowMs: at("14:10:10") });
  temp("10:15 同样的冲高回落（上午不判形态）", { indices: plunge.map((x) => Object.assign({}, x, { asOf: "2026-12-11 10:15:00" })), pulse: { ztCount: 30, zbCount: 28, asOf: "2026-12-11 10:15:05" }, margin: null, nowMs: at("10:15:10") });
  temp("只有指数", { indices: strong, pulse: null, margin: null, nowMs: at("14:10:10") });
  temp("什么都没取到", { indices: [], pulse: null, margin: null, nowMs: at("14:10:10") });

  // ---------- 4. 龙虎榜 × 奔跑仓 ----------
  h("4. 龙虎榜快讯 → 竞价剧本（标题为合成样本）");
  const FLASH = [
    { time: "2026-12-10 17:02:11", title: "龙虎榜丨海正生材今日涨停，量化席位买入3200万元，机构专用席位净卖出1800万元" },
    { time: "2026-12-09 18:20:00", title: "某某股份：控股股东拟减持不超过2%股份" },
    { time: "2026-12-10 10:33:15", title: "海正生材涨停，现价20.74元" },
  ];
  const book4 = (label, input) => {
    const r = core.auctionPlaybook(input);
    p(label, { status: r.status, lines: r.lines.length });
    r.lines.forEach((l) => out.push("    [" + l.tag + "] 如果 " + l.when + " → " + l.then + "  〔" + l.evidence.time + "《" + l.evidence.title + "》〕"));
  };
  book4("奔跑仓 3,000 股（20cm，昨收 20.74）", { code: "688203", name: "海正生材", lifeState: "RUNNER", shares: 3000, availableShares: 3000, prevClose: 20.74, tags: core.catalystTags([FLASH[0]]), nowMs: at("08:30:00") });
  book4("普通持仓 600 股（10cm，昨收 40）+ 减持公告", { code: "600036", name: "招商银行", lifeState: "HOLD", shares: 600, availableShares: 600, prevClose: 40, tags: core.catalystTags([FLASH[1]]), nowMs: at("08:30:00") });
  book4("没有持仓，只有龙虎榜", { code: "688203", name: "海正生材", lifeState: "FLAT", shares: 0, availableShares: 0, prevClose: 20.74, tags: core.catalystTags([FLASH[0]]), nowMs: at("08:30:00") });
  book4("只有一条普通涨停快讯", { code: "688203", name: "海正生材", lifeState: "HOLD", shares: 600, availableShares: 600, prevClose: 20.74, tags: core.catalystTags([FLASH[2]]), nowMs: at("08:30:00") });
  book4("快讯没取到", { code: "688203", name: "海正生材", lifeState: "HOLD", shares: 600, availableShares: 600, prevClose: 20.74, tags: core.catalystTags(null), nowMs: at("08:30:00") });
  book4("一周前的龙虎榜", { code: "688203", name: "海正生材", lifeState: "RUNNER", shares: 3000, availableShares: 3000, prevClose: 20.74, tags: core.catalystTags([FLASH[0]]), nowMs: bj("2026-12-18T08:30:00") });

  // ---------- 5. 微信长辈叮嘱 ----------
  h("5. 微信长辈叮嘱（复制即发；持仓为测试假设：8,000 股卖出 5,000 剩 3,000，成本 16.50）");
  const T_AFTER = bj("2026-12-10T15:30:00");
  const T_NEXT = bj("2026-12-11T09:20:00");
  const HOLD = { code: "688203", name: "海正生材", shares: 3000, availableShares: 3000, lockedBuyShares: 0, cost: 16.5, lots: [{ ts: "2026-11-18 10:02", type: "ANCHOR", shares: 8000, priceCents: 1650, totalCents: 13200000 }, { ts: "2026-12-10 10:40", type: "SELL", shares: 5000, priceCents: 2074, totalCents: 10360000 }] };
  const BARS = synthBars("2026-12-09", 80, 17.28, 7, { vol: 0.03, drift: 0 }).concat([{ d: "2026-12-10", o: 17.2, h: 20.74, l: 17.2, c: 20.74, v: 22123509 }]);
  const CAT = FIX.catalysts.sh688203.type2;
  const decide = (holding) => core.decide({ code: "688203", name: "海正生材", bars: BARS, barsCapturedMs: T_AFTER, nowMs: T_NEXT, quote: { px: 20.74, pct: 20.02 }, holding, tape: feed.parseTencentQuote("sh688203", FIX.quotes.sh688203), catalysts: CAT });
  const d = decide(HOLD);
  const note = core.elderNote({ decision: d, playbook: core.playbook(d), catalysts: CAT, nowMs: T_NEXT });
  p("生命周期", d.lifecycle.state);
  p("状态", note.status);
  out.push(note.text);
  p("除股票名外不含英文字母", !/[A-Za-z]/.test(note.text.split("海正生材").join("")));
  const d0 = decide(null);
  const note0 = core.elderNote({ decision: d0, playbook: core.playbook(d0), catalysts: CAT, nowMs: T_NEXT });
  p("没有持仓时的状态", note0.status);
  out.push(note0.text || "（不出叮嘱）");

  // ---------- 6. 口令锁 ----------
  h("6. 多用户金库口令锁（驱动真的 vault_client 走出来的转移）");
  (await gen.vaultWalk()).forEach((e) => out.push(e.from + " --" + e.event + "--> " + e.to));
  const LG = require(path.join(__dirname, "../assets/ashare_ledger.js"));
  ["246810", " 2468 10 ", "12345", "abcdef", ""].forEach((raw) => p("口令格式 " + JSON.stringify(raw), LG.normalizePin(raw) || "不合格"));

  // ---------- 7. 板块主线 / 陷阱 ----------
  h("7. 板块题材（合成榜单）");
  const b = (code, name, pct, yi) => ({ code, name, pct, netInflow: yi * 1e8, amount: 5e10 });
  const boards = [b("B1", "半导体", 2.8, 42), b("B2", "互联网服务", 1.9, 26), b("B3", "消费电子", 1.2, 18), b("B4", "银行", 0.4, 9), b("B5", "塑料制品", 3.6, 6), b("B6", "电力行业", 0.2, 3), b("B7", "游戏", 2.2, -11), b("B8", "房地产开发", -1.8, -24)];
  const pulse = { session: { empty: false, zt: [{ code: "688008", name: "澜起科技", industry: "半导体", streak: 2 }, { code: "688203", name: "海正生材", industry: "塑料制品", streak: 3 }], zb: [{ code: "603986", name: "兆易创新", industry: "半导体", breakCount: 4 }, { code: "600460", name: "士兰微", industry: "半导体", breakCount: 2 }] }, sectors: [{ name: "半导体", ztCount: 3, zbCount: 2, leaders: [{ code: "688008", name: "澜起科技", streak: 2 }] }, { name: "塑料制品", ztCount: 1, zbCount: 0, leaders: [{ code: "688203", name: "海正生材", streak: 3 }] }] };
  const th = core.themeBoard({ boards, flowLabel: "主力净流入", pulse, crowding: { B2: { pct: 97, text: "近 60 日成交占比分位 97%" } }, asOf: "2026-12-11T02:15:00.000Z", source: "eastmoney_clist" });
  p("状态", th.status);
  th.mainlines.forEach((r) => out.push("主线 " + r.rank + " " + r.name + " " + r.pct + "% 净流入 " + r.netInflowYi + " 亿 封 " + r.ztCount + " 炸 " + r.zbCount + " " + r.crowdText + " → " + r.verdict));
  th.traps.forEach((r) => out.push("陷阱 " + r.name + "：" + r.reasons.join(" ") + " → " + r.verdict));
  p("榜单没取到", core.themeBoard({ boards: null }).note);

  // ---------- 8. 量化灯 ----------
  h("8. 量化因子的灯（合成统计）");
  const gates = (a, b2, c) => [{ id: "G_NEFF", status: a, detail: "" }, { id: "G_OOS", status: b2, detail: "" }, { id: "G_DOF", status: c, detail: "" }];
  const combo = (o) => Object.assign({ historicalCount: 182, horizonStats: { 5: { n: 182, winRate: 61.2, meanRet: 1.48, medianRet: 1.35, payoff: 1.62, maeP50: -1.9, maeP10: -5.2 } }, overfit: { overall: "green", dsrPct: 93.4, gates: gates("green", "green", "green") }, liveHits: [{ code: "600900" }] }, o || {});
  const lamp = (label, c) => {
    const r = core.labRead({ presetId: "box_dip_cmf", combo: c, barsAsOf: "2026-12-09", nowMs: bj("2026-12-11T10:00:00") });
    p(label, r.lightLabel + " / 第 " + r.step + " 步");
    out.push("    " + r.headline, "    " + (r.why || "—"), "    " + r.next);
  };
  lamp("三道检验全过，净胜率 61.2%", combo());
  lamp("样本外衰减（黄）", combo({ overfit: { overall: "yellow", dsrPct: 64, gates: gates("green", "yellow", "green") } }));
  lamp("9 次样本、胜率 77.8%（红）", combo({ historicalCount: 9, horizonStats: { 5: { n: 9, winRate: 77.8, meanRet: 3.1, medianRet: 2.5, payoff: 2.9 } }, overfit: { overall: "red", dsrPct: 21, gates: gates("red", "yellow", "red") } }));
  lamp("扣费后亏钱（红）", combo({ horizonStats: { 5: { n: 182, winRate: 44, meanRet: -0.6, medianRet: -0.4, payoff: 0.8 } } }));
  lamp("历史上没出现过", combo({ historicalCount: 0, horizonStats: { 5: { n: 0, winRate: null, meanRet: null, medianRet: null, payoff: null } } }));
  ["RSV20", "RSI14", "BIAS20", "CMF20"].forEach((id, i) => {
    const f = core.factorPlain(id, [0.2, 25, -0.03, 0.06][i]);
    out.push(id + " → " + f.label + "：" + f.reading);
  });
  return "观潮 V10.1 期望快照（由 tests/unit_expect_snapshot.js 生成，不要手改）\n" + out.join("\n") + "\n";
}

build()
  .then((text) => {
    if (process.argv.includes("--update")) {
      fs.writeFileSync(SNAP, text);
      console.log("[UPDATED] " + path.relative(process.cwd(), SNAP) + " (" + text.split("\n").length + " lines)");
      return;
    }
    const want = fs.existsSync(SNAP) ? fs.readFileSync(SNAP, "utf8") : "";
    if (want !== text) {
      const a = want.split("\n"), b = text.split("\n");
      let i = 0;
      while (i < a.length && i < b.length && a[i] === b[i]) i++;
      console.error("[FAIL] expect snapshot differs at line " + (i + 1) + "\n  snapshot: " + (a[i] === undefined ? "<missing>" : a[i]) + "\n  kernel:   " + (b[i] === undefined ? "<missing>" : b[i]) + "\n  如果这是有意的变更：node tests/unit_expect_snapshot.js --update，然后人工看 git diff。");
      process.exit(1);
    }
    const lines = text.split("\n").length;
    if (lines < 120 || /震荡观望|关注量能|注意控制风险|等待方向/.test(text)) {
      console.error("[FAIL] snapshot is too short or carries a banned phrase");
      process.exit(1);
    }
    console.log("[PASS] unit_expect_snapshot: " + lines + " lines identical, 0 banned phrases");
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
