#!/usr/bin/env node
"use strict";
/* GC-02 / GC-03 / GC-04 / GC-08：分层渲染管线的纯布局逻辑。
 * 画布本身由真机截图验收；这里钉住决定"画在哪、画不画"的全部计算。 */
const path = require("path");
const C = require(path.join(__dirname, "../assets/chart_pipeline.js"));

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("CHART PIPELINE ASSERTION FAILED: " + msg);
  passed++;
}
function eq(a, b, msg) {
  ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}
function near(a, b, tol, msg) {
  ok(Math.abs(a - b) <= tol, `${msg} (got ${a}, want ${b} ±${tol})`);
}

// ───────── 1. 图层注册表：顺序固定，单次同步遍历，不再劫持 clearRect ─────────
// U7：画布文字最小 12px 之后，价位胶囊必须装得下两行 12px 字（原来按 9–10px 排的 92px / 20px 会叠字、截断）
eq(C.RAIL_WIDTH, 104, "tactical rail is 104px (fits a 12px title and a 12px price line)");
ok(C.RAIL_FULL_PITCH >= 2 * 12 + 8 && C.RAIL_COMPACT_PITCH >= 12 + 4 && C.RAIL_COLLAPSE_GAP >= C.RAIL_FULL_PITCH, "pill pitch leaves room for 12px text: full " + C.RAIL_FULL_PITCH + ", compact " + C.RAIL_COMPACT_PITCH);
ok(C.RAIL_FULL_H >= 2 * 12 + 6 && C.RAIL_FULL_H < C.RAIL_FULL_PITCH + 0.01 && C.RAIL_COMPACT_H >= 12 + 3 && C.RAIL_COMPACT_H < C.RAIL_COMPACT_PITCH + 0.01, "pill heights hold their text and never exceed the pitch");
eq(C.LAYER_ORDER.join(">"), "base>tactical>rail>crosshair", "canonical layer order");
C.resetLayers();
const trace = [];
C.registerLayer("rail", (f) => trace.push("rail:" + f.tag));
C.registerLayer("tactical", (f) => trace.push("tactical:" + f.tag));
C.registerLayer("base", (f) => trace.push("base:" + f.tag));
C.registerLayer("crosshair", (f) => trace.push("crosshair:" + f.tag));
C.runLayers({ tag: "A" });
eq(trace.join(","), "base:A,tactical:A,rail:A,crosshair:A", "layers run in canonical order regardless of registration order");
trace.length = 0;
C.runLayers({ tag: "B" }, ["tactical", "rail"]);
eq(trace.join(","), "tactical:B,rail:B", "a subset can be run (terminal_ui draws base & crosshair itself)");
let threw = false;
try { C.registerLayer("bogus", () => {}); } catch (_e) { threw = true; }
ok(threw, "unknown layer names are rejected");
trace.length = 0;
C.registerLayer("tactical", () => { throw new Error("boom"); });
const realWarn = console.warn;
const warned = [];
console.warn = (...a) => warned.push(a.join(" "));
const res = C.runLayers({ tag: "C" });
console.warn = realWarn;
ok(warned.length === 1 && /tactical/.test(warned[0]), "a failing layer is logged once for the developer console");
eq(trace.join(","), "base:C,rail:C,crosshair:C", "one failing layer does not blank the rest of the frame");
ok(res.errors.length === 1 && res.errors[0].layer === "tactical", "the failure is reported, not swallowed");
C.resetLayers();

// ───────── 2. 分时量程："不压扁曲线"铁律 ─────────
function flatDay(prev, amplPct) {
  const pts = [];
  for (let i = 0; i < 241; i++) {
    const px = prev * (1 + (amplPct / 100) * Math.sin(i / 38) * 0.5);
    pts.push({ px: +px.toFixed(2), vwap: prev });
  }
  return pts;
}
// 中国石油式窄幅：昨收 12.52，当日振幅约 0.8%，战术线 12.29 / 12.35~12.67 / 12.76
const prev = 12.52;
const pts = flatDay(prev, 0.8);
const lines = [
  { key: "hard_stop", price: 12.29 },
  { key: "dip_buy", price: 12.67, bandLow: 12.35, bandHigh: 12.67 },
  { key: "t1_trim", price: 12.76, bandLow: 12.76, bandHigh: 12.9 },
  { key: "far_trim", price: 13.4 }
];
const r1 = C.computeMinuteRange({ points: pts, prevClose: prev, lines });
ok(r1.halfRangePct <= 2.2, "narrow day: Y half-range stays near the real move, not stretched to ±6.8% (got " + r1.halfRangePct + ")");
ok(r1.curveSharePct >= C.MIN_CURVE_SHARE_PCT, "the real intraday curve keeps at least the guaranteed share of the pane height");
ok(r1.offView.some((l) => l.key === "far_trim" && l.side === "up"), "a far trim line is folded to an edge chip pointing up");
ok(r1.inView.concat(r1.offView).length === lines.length, "every line is accounted for: drawn or folded, never dropped");
r1.inView.forEach((l) => ok(l.price <= r1.hi && l.price >= r1.lo, `in-view line ${l.key} really is inside the range`));
ok(r1.inView.some((l) => l.key === "dip_buy"), "the nearest band is still drawn in view");
// 远端线一律不拉大量程
const r2 = C.computeMinuteRange({ points: pts, prevClose: prev, lines: [{ key: "x", price: prev * 1.068 }, { key: "y", price: prev * 0.932 }] });
eq(r2.inView.length, 0, "lines at ±6.8% are not in view on a 0.8% day");
eq(r2.offView.map((l) => l.side).join(","), "up,down", "off-view lines carry their direction");
near(r2.halfRangePct, r1.baseHalfRangePct, 0.001, "off-view lines leave the range exactly at its base value");
// 没有战术线：量程与 4.0 基础算法一致（最大偏离 × 1.12，下限 0.6%）
const r3 = C.computeMinuteRange({ points: pts, prevClose: prev, lines: [] });
near(r3.halfRangePct, Math.max(0.6, 0.4 * 1.12), 0.05, "base range = max deviation × 1.12 with a 0.6% floor");
eq(r3.lo < prev && r3.hi > prev, true, "range is symmetric around the previous close");
near((r3.hi + r3.lo) / 2, prev, 1e-9, "symmetry around prev close is exact");
// 大振幅日：近场线（1.35 × 振幅以内）应入图
const wild = flatDay(100, 6);
const r4 = C.computeMinuteRange({ points: wild, prevClose: 100, lines: [{ key: "near", price: 104.5 }, { key: "far", price: 112 }] });
ok(r4.inView.some((l) => l.key === "near"), "on a 6% day a line 4.5% away is within 1.35× the amplitude and is drawn");
ok(r4.offView.some((l) => l.key === "far"), "…while 12% away is folded");
// 每条线带距离现价的百分比，供边缘方向条显示
const last = pts[pts.length - 1].px;
const far = r1.offView.find((l) => l.key === "far_trim");
near(far.distPct, (13.4 / last - 1) * 100, 0.01, "distance is measured from the latest price");
// 退化输入
const r5 = C.computeMinuteRange({ points: [], prevClose: 0, lines });
ok(r5.halfRangePct > 0 && r5.inView.length === 0 && r5.offView.length === 0, "no points / no prev close → safe default range and nothing drawn");
const r6 = C.computeMinuteRange({ points: pts, prevClose: prev, lines: [{ key: "bad", price: NaN }, { key: "neg", price: -1 }] });
eq(r6.inView.length + r6.offView.length, 0, "non-finite or non-positive line prices are ignored");

// ───────── 3. 右侧标尺轨道：防重叠 + <22px 近距折叠 ─────────
const railBox = { top: 14, bottom: 414 };
const spaced = C.layoutRail({ labels: [{ key: "a", y: 60 }, { key: "b", y: 160 }, { key: "c", y: 300 }], top: railBox.top, bottom: railBox.bottom });
ok(spaced.every((l) => !l.compact), "well-spaced labels stay in full form");
ok(spaced.every((l) => Math.abs(l.labelY - l.y) < 0.01), "well-spaced labels sit exactly on their price");
// 中国石油式拥挤：四条线挤在 30px 以内
const crowded = C.layoutRail({ labels: [{ key: "trim", y: 100 }, { key: "buy", y: 108 }, { key: "cost", y: 117 }, { key: "stop", y: 129 }], top: railBox.top, bottom: railBox.bottom });
ok(crowded.every((l) => l.compact), "labels closer than 22px collapse to compact short codes");
for (let i = 1; i < crowded.length; i++) {
  ok(crowded[i].labelY - crowded[i - 1].labelY >= C.RAIL_COMPACT_PITCH - 0.01, "compact labels never overlap (pitch ≥ " + C.RAIL_COMPACT_PITCH + "px)");
}
eq(crowded.map((l) => l.key).join(","), "trim,buy,cost,stop", "vertical order follows price order");
ok(crowded.every((l) => l.labelY >= railBox.top + 8 && l.labelY <= railBox.bottom - 8), "labels stay inside the rail");
// 混合：一对近距 + 一个远距
const mixed = C.layoutRail({ labels: [{ key: "p", y: 50 }, { key: "q", y: 62 }, { key: "r", y: 300 }], top: railBox.top, bottom: railBox.bottom });
eq(mixed.find((l) => l.key === "p").compact && mixed.find((l) => l.key === "q").compact, true, "the close pair collapses");
eq(mixed.find((l) => l.key === "r").compact, false, "the distant label keeps its full form");
// 悬停轨道时展开：全部给完整标签并按完整高度排开
const expanded = C.layoutRail({ labels: [{ key: "trim", y: 100 }, { key: "buy", y: 108 }, { key: "cost", y: 117 }, { key: "stop", y: 129 }], top: railBox.top, bottom: railBox.bottom, expanded: true });
ok(expanded.every((l) => !l.compact), "hovering the rail expands every label");
for (let i = 1; i < expanded.length; i++) ok(expanded[i].labelY - expanded[i - 1].labelY >= C.RAIL_FULL_PITCH - 0.01, "expanded labels are spread to full pitch");
// 贴边
const edge = C.layoutRail({ labels: [{ key: "top", y: 2 }, { key: "bot", y: 999 }], top: railBox.top, bottom: railBox.bottom });
ok(edge[0].labelY >= railBox.top + 8 && edge[1].labelY <= railBox.bottom - 8, "labels are clamped inside the rail box");
eq(C.layoutRail({ labels: [], top: 0, bottom: 100 }).length, 0, "empty rail");
// 轨道放不下时（很多线、很矮的轨道）仍不重叠：超出的从远端丢进 overflow
const many = [];
for (let i = 0; i < 12; i++) many.push({ key: "k" + i, y: 50 + i });
const tight = C.layoutRail({ labels: many, top: 0, bottom: 80 });
for (let i = 1; i < tight.length; i++) ok(tight[i].labelY - tight[i - 1].labelY >= C.RAIL_COMPACT_PITCH - 0.01, "even an overfull rail never overlaps");
ok(tight.length < many.length && tight.overflow === many.length - tight.length, "labels that cannot fit are counted in overflow instead of being stacked");

// ───────── 4. 战术线 → 标尺文案 ─────────
const lbl = C.describeLine({ key: "t1_trim", price: 12.76, distPct: 1.15, label: "▼ 获利减3~4成 12.76" });
eq(lbl.short, "▼12.76", "compact code for a trim line");
eq(C.describeLine({ key: "dip_buy", price: 12.67 }).short, "▲12.67", "compact code for the dip-buy band");
eq(C.describeLine({ key: "hard_stop", price: 12.29 }).short, "✕12.29", "compact code for the hard stop");
eq(C.describeLine({ key: "cost", price: 4.48 }).short, "●4.48", "compact code for cost");
eq(C.describeLine({ key: "ma5_confirm", price: 4.5 }).short, "▲4.50", "confirm line shares the buy glyph");
ok(lbl.full.includes("12.76") && lbl.full.includes("+1.15%"), "full label carries price and signed distance");
eq(C.describeLine({ key: "whatever", price: 3640.5 }).short, "·3640.5", "unknown keys get a neutral glyph; ≥1000 prints one decimal");
const chip = C.describeEdgeChip({ key: "t1_trim", price: 26.51, distPct: 1.04, side: "up", shortLabel: "T1获利减仓" });
eq(chip, "↑ 上方减仓 26.51 (+1.0%)", "edge chip wording for a far trim line");
eq(C.describeEdgeChip({ key: "hard_stop", price: 25.37, distPct: -3.31, side: "down" }), "↓ 下方割肉 25.37 (-3.3%)", "edge chip wording for a far stop");
eq(C.describeEdgeChip({ key: "dip_buy", price: 12.1, distPct: -3.0, side: "down" }), "↓ 下方低吸 12.10 (-3.0%)", "edge chip wording for a far buy band");
// 只高亮离现价最近的那条区间带
eq(C.nearestBandKey([{ key: "dip_buy", bandLow: 12.35, bandHigh: 12.67 }, { key: "t1_trim", bandLow: 12.76, bandHigh: 12.9 }], 12.7), "dip_buy", "nearest band by edge distance");
eq(C.nearestBandKey([{ key: "dip_buy", bandLow: 12.35, bandHigh: 12.67 }, { key: "t1_trim", bandLow: 12.76, bandHigh: 12.9 }], 12.74), "t1_trim", "nearest band flips as price moves");
eq(C.nearestBandKey([{ key: "dip_buy", bandLow: 12.35, bandHigh: 12.67 }], 12.5), "dip_buy", "price inside a band selects it");
eq(C.nearestBandKey([{ key: "hard_stop", price: 12.29 }], 12.5), null, "lines without a band are never highlighted");

// ───────── 5. 浮窗三档与角标吸附（GC-02） ─────────
eq(C.TIP_MODES.join(","), "off,mini,alt", "three tooltip modes");
eq(C.DEFAULT_TIP_MODE, "off", "default is zero-occlusion (off)");
eq(C.normalizeTipMode("mini"), "mini", "valid mode kept");
eq(C.normalizeTipMode("giant"), "off", "unknown mode falls back to off");
eq(C.normalizeTipMode(null), "off", "missing mode falls back to off");
eq(C.shouldShowTip({ mode: "off", hovering: true, altKey: true }), false, "off never shows");
eq(C.shouldShowTip({ mode: "mini", hovering: true, altKey: false }), true, "mini shows while hovering");
eq(C.shouldShowTip({ mode: "mini", hovering: false, altKey: false }), false, "mini hides when not hovering");
eq(C.shouldShowTip({ mode: "alt", hovering: true, altKey: false }), false, "alt mode needs the key held");
eq(C.shouldShowTip({ mode: "alt", hovering: true, altKey: true }), true, "alt mode shows while Alt is held");
ok(C.MINI_TIP.maxWidth <= 122 && C.MINI_TIP.fontPx === 9.5 && C.MINI_TIP.opacity === 0.82, "mini card: ≤122px wide, 9.5px type, 0.82 opacity");

const plot = { left: 58, top: 14, width: 700, height: 300 };
const card = { width: 122, height: 74 };
// 走势在左半屏贴顶：角标去左下
const hugTop = C.pickTipCorner({ plot, card, hoverX: 600, occupied: (x) => (x < 400 ? { top: 20, bottom: 120 } : { top: 150, bottom: 280 }) });
eq(hugTop.corner, "bottom-left", "price action hugging the top-left sends the card to the bottom-left");
// 走势在左半屏贴底：角标去左上
const hugBottom = C.pickTipCorner({ plot, card, hoverX: 600, occupied: (x) => (x < 400 ? { top: 210, bottom: 300 } : { top: 30, bottom: 100 }) });
eq(hugBottom.corner, "top-left", "price action hugging the bottom-left sends the card to the top-left");
// 十字线在左侧：角标让到右边，绝不横跨十字线
const crossLeft = C.pickTipCorner({ plot, card, hoverX: 100, occupied: () => ({ top: 150, bottom: 250 }) });
ok(/right$/.test(crossLeft.corner), "the card moves to the right side when the crosshair is on the left");
ok(crossLeft.left > 100 + 8, "the card never straddles the crosshair x");
const anyCorner = C.pickTipCorner({ plot, card, hoverX: 600, occupied: () => ({ top: 14, bottom: 314 }) });
ok(anyCorner.left >= plot.left && anyCorner.left + card.width <= plot.left + plot.width && anyCorner.top >= plot.top && anyCorner.top + card.height <= plot.top + plot.height, "even with no blank corner the card stays inside the plot");
ok(hugTop.left === plot.left + 6 && hugTop.top === plot.top + plot.height - card.height - 6, "corner coordinates are inset 6px from the plot edge");

// ───────── 6. 动态支撑阻力（GC-04：替代写死的 3674.49 / 3455.04 与 3440~3695 轴锁）─────────
function bar(d, h, l, c, ma20) { return { d, o: c, h, l, c, ma20 }; }
const idxBars = [];
for (let i = 0; i < 70; i++) {
  const base = 3500 + Math.sin(i / 9) * 90 + i * 1.5;
  idxBars.push(bar("2026-09-" + String(i).padStart(2, "0"), +(base + 18).toFixed(2), +(base - 18).toFixed(2), +base.toFixed(2), +(base - 10).toFixed(2)));
}
idxBars[40].l = 3440.04; // 阶段前低应自然浮现（低于正弦谷底 3454.6）
idxBars[40].d = "2026-11-26";
const st = C.computeIndexStructure(idxBars);
eq(st.ok, true, "structure computed from ≥20 bars");
eq(st.low60.price, 3440.04, "the 60-day swing low surfaces from the data");
eq(st.low60.date, "2026-11-26", "…with its own date, no hard-coded label");
eq(st.high20.price, Math.max.apply(null, idxBars.slice(-20).map((b) => b.h)), "20-day high = resistance");
eq(st.low20.price, Math.min.apply(null, idxBars.slice(-20).map((b) => b.l)), "20-day low = defence");
eq(st.high60.price, Math.max.apply(null, idxBars.slice(-60).map((b) => b.h)), "60-day high");
eq(st.ma20, idxBars[idxBars.length - 1].ma20, "MA20 watershed comes from the latest bar");
ok(st.levels.every((l) => !/W底|左脚|右脚|颈线/.test(l.label)), "no W-bottom catchphrases in level labels");
ok(st.levels.some((l) => l.label === "近20日阶段前高") && st.levels.some((l) => l.label === "MA20 多空分水岭") && st.levels.some((l) => l.label === "近20日阶段前低"), "neutral, descriptive level names");
eq(C.computeIndexStructure(idxBars.slice(0, 10)).ok, false, "fewer than 20 bars → no structure (nothing invented)");
eq(C.computeIndexStructure(null).ok, false, "null bars");
// 走出箱体后标签自动跟随，不会过时
const breakout = idxBars.concat([bar("2026-12-20", 3900, 3850, 3890, 3700)]);
eq(C.computeIndexStructure(breakout).high20.price, 3900, "a breakout bar immediately becomes the new 20-day high");
// 大盘闸门：动态版红黄绿灯
const reg = (close, ma10, ma20, s) => C.classifyIndexRegime({ close, ma10, ma20, structure: s });
eq(reg(st.high20.price + 5, 3600, 3590, st).tone, "green", "close above the 20-day high with MA10 > MA20 → green");
eq(reg(st.low20.price - 5, 3600, 3590, st).tone, "red", "close below the 20-day low → red");
eq(reg(3600, 3620, 3590, st).tone === "yellow" || reg(3600, 3620, 3590, st).tone === "green", true, "inside the box → not red");
eq(reg(NaN, 1, 1, st).tone, "unknown", "missing price → unknown, not a guess");
ok(!/W底|左脚|颈线/.test(JSON.stringify([reg(st.high20.price + 5, 3600, 3590, st), reg(st.low20.price - 5, 3600, 3590, st)])), "regime wording carries no W-bottom catchphrases");

// ───────── 7. HUD 第二行（把浮窗里的增量字段并进顶栏）─────────
const k2 = C.buildHudRow2({ mode: "kline", amplitudePct: 2.07, bias20: 1.84, rsi6: 64.0, rsi12: 61.2, rsi24: 60.1, chipProfitPct: 88.3 });
eq(k2.map((c) => c.label).join("|"), "振幅|Bias20|RSI6|RSI12|RSI24|筹码获利盘", "kline row-2 fields");
eq(k2[0].text, "2.07%", "amplitude text");
eq(k2[1].text, "+1.84%", "bias is signed");
eq(k2[5].text, "88.3%", "chip profit text");
const k2b = C.buildHudRow2({ mode: "kline", amplitudePct: null, bias20: undefined, rsi6: null, rsi12: NaN, rsi24: null, chipProfitPct: null });
ok(k2b.every((c) => c.text === "--"), "missing values render as --, never as 0 or a guess");
const m2 = C.buildHudRow2({ mode: "minute", vwapDevPct: -0.31, trimDistPct: 1.15, stopDistPct: -3.3, trimPrice: 12.76, stopPrice: 12.29 });
eq(m2.map((c) => c.label).join("|"), "均价偏离|距减仓线|距止损线", "minute row-2 fields");
eq(m2[1].text, "12.76 (+1.15%)", "distance to trim");
eq(m2[2].text, "12.29 (-3.30%)", "distance to stop");
eq(C.buildHudRow2({ mode: "minute", vwapDevPct: 0.2 })[1].text, "--", "no plan → distances are --");

// 横轴日期：标签数随绘图区宽度收缩，窄屏不再叠字
eq(C.axisLabelIndexes(75, 570, 64).join(","), "0,19,37,56,74", "wide plot keeps 5 evenly spaced labels");
eq(C.axisLabelIndexes(75, 235, 64).join(","), "0,25,49,74", "phone-width plot drops to 4");
eq(C.axisLabelIndexes(75, 120, 64).join(","), "0,74", "very narrow keeps first and last");
eq(C.axisLabelIndexes(3, 570, 64).join(","), "0,1,2", "never more labels than bars");
eq(C.axisLabelIndexes(1, 570, 64).join(","), "0", "single bar");
eq(C.axisLabelIndexes(0, 570, 64).join(","), "", "no bars, no labels");
{
  const idx = C.axisLabelIndexes(75, 235, 64), step = 235 / 74;
  ok(idx.every((v, i) => !i || (v - idx[i - 1]) * step >= 64), "adjacent labels are at least one label-width apart");
}

console.log("=== CHART PIPELINE SUITE PASSED:", passed, "assertions ===");
