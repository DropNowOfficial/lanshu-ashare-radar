"use strict";
const RAW_DATASET = window.RAW_DATASET;
const BASELINE = JSON.parse(JSON.stringify(RAW_DATASET));
let state = {
data: JSON.parse(JSON.stringify(RAW_DATASET)),
shockPct: 0.0,
activeChartCode: "000001",
selectedStockCode: "600941",
timeframe: 80,
chartStyle: "candle",
showMA: true,
showW: true,
showVol: true,
ledgerFilter: "all",
sectorFilter: "ALL",
sortBy: "priority",
searchQuery: "",
btLayer: "ext34",
tradeFilter: "all",
auditFilter: "all",
stars: new Set(["600941", "300760", "000333", "688981"]),
hoverKlineIdx: null,
hoverEquityIdx: null,
pollingTimer: null
};
try {
const savedStars = localStorage.getItem("lanshu_fable_stars_v2");
if (savedStars) {
const arr = JSON.parse(savedStars);
if (Array.isArray(arr)) state.stars = new Set(arr);
}
const savedTheme = localStorage.getItem("lanshu_fable_theme_v2");
if (savedTheme === "ink" || savedTheme === "paper") {
document.documentElement.setAttribute("data-theme", savedTheme);
}
const savedPol = localStorage.getItem("lanshu_fable_pol_v2");
if (savedPol === "cn" || savedPol === "intl") {
document.documentElement.setAttribute("data-polarity", savedPol);
}
} catch (e) {}
function savePrefs() {
try {
localStorage.setItem("lanshu_fable_stars_v2", JSON.stringify(Array.from(state.stars)));
localStorage.setItem("lanshu_fable_theme_v2", document.documentElement.getAttribute("data-theme"));
localStorage.setItem("lanshu_fable_pol_v2", document.documentElement.getAttribute("data-polarity"));
} catch (e) {}
}
let toastTimer = null;
function showToast(msg) {
const box = document.getElementById("toastBox");
const span = document.getElementById("toastMsg");
if (!box || !span) return;
span.textContent = msg;
box.classList.add("show");
if (toastTimer) clearTimeout(toastTimer);
toastTimer = setTimeout(() => box.classList.remove("show"), 3600);
}
function fmtNum(n, d = 2) {
if (n === null || n === undefined || Number.isNaN(Number(n))) return "--";
return Number(n).toFixed(d);
}
function fmtComma(n, d = 2) {
if (n === null || n === undefined || Number.isNaN(Number(n))) return "--";
return Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtPct(n, d = 2) {
if (n === null || n === undefined || Number.isNaN(Number(n))) return "--";
const v = Number(n);
return (v > 0 ? "+" : "") + v.toFixed(d) + "%";
}
function clsDelta(v) {
if (v > 0.0001) return "up-ink";
if (v < -0.0001) return "down-ink";
return "muted-ink";
}
const BT_LAYERS = {
ext34: [
{ period: "全周期 (34股 06-03~12-07)", name: "Rule A 真波段", n: "22", wr: "50.00%", worst: "-6.56%", port: "+3.74%", mdd: "-8.95%", hi: true },
{ period: "全周期 (34股 06-03~12-07)", name: "Rule B 下跌中继", n: "91", wr: "34.07%", worst: "-36.04%", port: "-23.22%", mdd: "-34.42%", hi: false },
{ period: "全周期 (34股 06-03~12-07)", name: "Rule C 脉冲追高", n: "87", wr: "40.23%", worst: "-36.04%", port: "-25.61%", mdd: "-29.91%", hi: false },
{ period: "全周期基准", name: "上证综指 (000001)", n: "基准", wr: "--", worst: "--", port: "-11.84%", mdd: "-16.49%", hi: false },
{ period: "样本内 IS (06-03~09-04)", name: "Rule A 真波段", n: "15", wr: "53.33%", worst: "-5.99%", port: "+5.09%", mdd: "-8.95%", hi: true },
{ period: "样本外 OOS (09-07~12-07 冻结)", name: "Rule A 真波段", n: "7", wr: "42.86%", worst: "-6.56%", port: "-2.13%", mdd: "-4.67%", hi: true },
{ period: "样本外 OOS (09-07~12-07 冻结)", name: "Rule B / C 陷阱均值", n: "37 / 45", wr: "24.3% / 33.3%", worst: "-36.04%", port: "-19.59% / -12.44%", mdd: "-29.22%", hi: false },
{ period: "样本外基准 (09-07~12-07)", name: "上证综指 (000001)", n: "基准", wr: "--", worst: "--", port: "-8.44%", mdd: "-12.04%", hi: false }
],
base18: [
{ period: "首期全周期 (18股 06-03~12-02)", name: "Rule A 真波段", n: "10", wr: "50.00%", worst: "-5.99%", port: "+6.24%", mdd: "-6.96%", hi: true },
{ period: "首期全周期 (18股 06-03~12-02)", name: "Rule B 下跌中继", n: "61", wr: "31.15%", worst: "-36.04%", port: "-28.23%", mdd: "-32.79%", hi: false },
{ period: "首期全周期 (18股 06-03~12-02)", name: "Rule C 脉冲追高", n: "65", wr: "41.54%", worst: "-36.04%", port: "-19.86%", mdd: "-28.17%", hi: false },
{ period: "首期同期基准", name: "上证综指 (000001)", n: "基准", wr: "--", worst: "--", port: "-10.19%", mdd: "-16.49%", hi: false },
{ period: "样本内 IS (06-03~09-04)", name: "Rule A 真波段", n: "9", wr: "44.44%", worst: "-5.99%", port: "+5.25%", mdd: "-2.97%", hi: true },
{ period: "样本外 OOS (09-07~12-02 冻结)", name: "Rule A 真波段", n: "1", wr: "100.00%", worst: "+3.98%", port: "+0.99%", mdd: "0.00%", hi: true }
],
micro: [
{ period: "交易所OHLCV+缩量 (08-04~12-01)", name: "Rule A + 3日量比≤0.85", n: "3", wr: "100.00%", worst: "+0.28%", port: "+2.84%", mdd: "0.00%", hi: true },
{ period: "交易所OHLCV+缩量 (08-04~12-01)", name: "Rule B + 缩量弱反抽", n: "14", wr: "35.71%", worst: "-36.04%", port: "-10.13%", mdd: "-14.96%", hi: false },
{ period: "交易所OHLCV (08-04~12-01)", name: "Rule C 脉冲追高 (11股)", n: "32", wr: "34.38%", worst: "-36.04%", port: "-26.28%", mdd: "-31.89%", hi: false },
{ period: "微观缩量过滤实证", name: "成功拦截8-10茅台/美的未缩量假企稳", n: "拦截2笔", wr: "规避-5.99%/-3.18%", worst: "--", port: "+2.84%", mdd: "盘中-5.39%", hi: true }
]
};
const TRUTH_AUDIT = [
{ status: "valid", title: "大盘受制 MA60 强阻与两融脉冲后缩量回落预警", detail: "12-02 拒绝在 3,667.76 点追高，指出连续两日缩量且上方 MA60 压制；随后 3 日上证跌去 67 点至 3,600.62，创业板暴跌 -7.38%。" },
{ status: "valid", title: "头号候选股 美的集团 (000333) 精准踩线触发并逆势浮盈", detail: "12-02 设定回踩不破 90.10 元后收阳上 MA5 介入；12-03 最低 90.29 元企稳、12-04 收涨 +3.73% 触发，12-07 开盘 93.09 入场收盘 94.21 元逆势获利。" },
{ status: "valid", title: "源杰科技 (688498) 沪深300调样生效前抢跑盘兑现重挫", detail: "12-02 (809.61元, Bias20=+21.65%) 预警 12-11 被动调仓前主动资金借利好出货；12-07 单日暴跌 -7.70% 收于 731.00 元破 MA5。" },
{ status: "valid", title: "中际旭创 (300308) 空头反抽终结与算力硬件出逃", detail: "12-02 (494.61元) 判定受制陡峭下行 MA50 属空头弱反弹；随后 3 日连续重挫 -17.19% 至 409.60 元，12-07 居主力净流出前列。" },
{ status: "valid", title: "九阳股份 (002242) 一字跌停后禁止抄底反抽纪律", detail: "12-01 开盘 41.73 元一字跌停后提示严禁博反抽；至 12-07 再跌 -11.68% 报 36.30 元 (PE 435.8x)，规避二次深套。" },
{ status: "valid", title: "中芯国际消化高乖离 & 北方稀土破 34 元假突破证伪", detail: "中芯国际 Bias20 由 +11.36% 降温至 +4.83% 进入待阳线击球区；北方稀土跌 -6.80% 至 33.29 元触发 34 元假突破剔除线。" },
{ status: "invalid", title: "大盘“站稳 MA20 上方震荡”前提已于 12-07 收盘跌破", detail: "12-07 收盘 3,600.62 已跌破 MA20 (3,602.34)，门控降级为仅靠 MA10 (3,598.70) 支撑 +1.92 点的临界黄灯防守态。" },
{ status: "invalid", title: "贵州茅台原定 1,425–1,445 元深回踩区间踏空失效", detail: "避险资金直接抱团白酒红利叠加川酒消费券，茅台未回调 3.5% 即直破 1,500 元收于 1,532.88 (+3.45%)，观察带需上移至 1,465–1,498 元。" },
{ status: "invalid", title: "招商银行短线偏弱逆转为 0.98×MA20 容差边缘触发", detail: "受逾 300bps 股息国债利差驱动连阳升至 42.44 元触发公式容差，但仍处 MA20 (42.87) 下方，需修正为收复 42.87 元再确认。" },
{ status: "invalid", title: "摩尔线程 506 亿解禁日走出巨量换手收涨而非封死跌停", detail: "解禁前两日先跌 15.61%、12-07 早盘低开探 249.23 元后借万卡集群交付公告拉升 +4.58% 报 285.05 元(成交 98.96 亿)，前 10 日规避仍避开了前期 22.8% 回撤。" },
{ status: "invalid", title: "拓维信息触发 Rule C 高乖离后仍凭妖股惯性冲高", detail: "12-02 (30.70元) 亮红灯后续涨至 33.00 元 (Bias20=+36.77%, PE 715x)；说明高乖离过滤旨在放弃鱼尾博傻防跌停锁死，而非猜顶做空。" }
];
const RISK_CALENDAR = [
{ date: "2026-11-30", tag: "两融/回购新政", title: "融资保证金降至 80% · 回购再贷款降至 1.00%", desc: "首日融资买入飙至 2,753.45 亿元，两市放量至 2.35 万亿创 W 底颈线 3,674.49，次日即缩量回调，验证政策脉冲首日不追高。", url: "http://jjckb.xinhuanet.com/20261130/5fdfe08d61b44678ad3f80eb443bbcd2/c.html", src: "经济参考报" },
{ date: "2026-12-07", tag: "解禁 / 稳市新规", title: "政治局稳市定调 · 社保 117 号令 · 摩尔线程 506 亿解禁", desc: "制度底双政齐发；同日格尔软件 6 天 5 板后发前三季净亏 8,055.72 万及实控人减持期风险提示，冰火分化极致。", url: "https://vip.stock.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?CompanyCode=80038010&gather=1&id=12740523", src: "新浪财经公告" },
{ date: "2026-12-08~09", tag: "分红除权 / 议息", title: "汇川技术中期分红除权 (10派2.6元) · 海外议息周", desc: "汇川技术 12-08 股权登记、12-09 除权派现 7.04 亿元；美联储议息窗口前成长赛道维持高波动，严控追涨。", url: "https://money.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?stockid=300124&id=12734727", src: "汇川分红公告" },
{ date: "2026-12-11", tag: "1.72万亿被动调仓", title: "沪深300 / 科创50 / 中证A500 收盘后正式调样", desc: "涉及 1.72 万亿元被动公募再配置，沪深 300 换 30 只(电子占 50%)；警惕前期抢跑高乖离股借被动买盘派发。", url: "https://m.21jingji.com/article/20261203/herald/3c928eea9901213a2e0dd289591f2f0e.html", src: "21世纪经济报道" },
{ date: "2026-12-17", tag: "1,188.69亿解禁", title: "交通银行 131.78 亿股定增限售解禁", desc: "虽属财政部定增认购减持意愿低，仍按规则在解禁前后 10 个交易日硬性冻结交行新开仓权限。", url: "https://www.cfn.cn/index/tushuo/eyesCfnNewsDetail/id/67116.shtml", src: "中国金融新闻网" },
{ date: "2026-12-28", tag: "年末解禁收官", title: "国际复材 23.66 亿股 (约441.6亿) 解禁及小票排雷", desc: "12 月江天科技(81.95%)、精创电气(77.33%)等 12 只小盘股解禁占总股本超 70%，月末流动性紧平衡期全数拉黑。", url: "https://www.thepaper.cn/newsDetail_forward_34598880", src: "澎湃新闻" }
];
function computeSimulatedUniverse() {
const shock = state.shockPct / 100;
const sseBase = state.data.sse_latest;
const simSseClose = +(sseBase.close * (1 + shock)).toFixed(2);
const simSseRet1 = +(((1 + sseBase.ret1_pct / 100) * (1 + shock) - 1) * 100).toFixed(2);
const deltaPts = simSseClose - sseBase.close;
const simMa5 = +(sseBase.ma5 + deltaPts / 5).toFixed(2);
const simMa10 = +(sseBase.ma10 + deltaPts / 10).toFixed(2);
const simMa20 = +(sseBase.ma20 + deltaPts / 20).toFixed(2);
const passMa20 = simSseClose >= simMa20;
const passMa10 = simSseClose >= simMa10 && simMa5 >= simMa10;
const gateOpen = passMa20 || passMa10;
const brokenLeftFoot = simSseClose < 3455.04;
let regimeState = "yellow"; // green | yellow | red
let regimeText = "大盘门控：临界黄灯防守";
let posCap = "≤ 25% – 35%";
let bufferText = `距 MA10(${fmtNum(simMa10)}) 缓冲 ${(simSseClose - simMa10 >= 0 ? "+" : "")}${fmtNum(simSseClose - simMa10)} 点`;
if (passMa20 && simSseClose >= 3674.49) {
regimeState = "green";
regimeText = "大盘门控：突破颈线绿灯进攻";
posCap = "≤ 60% – 75%";
bufferText = `站上颈线 3,674.49 (+${fmtNum(simSseClose - 3674.49)} 点)`;
} else if (passMa20) {
regimeState = "green";
regimeText = "大盘门控：重返 MA20 右侧绿灯";
posCap = "≤ 50%";
bufferText = `高于 MA20(${fmtNum(simMa20)}) +${fmtNum(simSseClose - simMa20)} 点`;
} else if (!gateOpen) {
regimeState = "red";
regimeText = brokenLeftFoot ? "大盘门控：破左脚证伪 · 清仓红灯" : "大盘门控：跌破 MA10 断路器触发";
posCap = "0% (强制空仓)";
bufferText = brokenLeftFoot
? `跌破左脚 3,455.04 (${fmtNum(simSseClose - 3455.04)} 点)`
: `跌破 MA10(${fmtNum(simMa10)}) ${fmtNum(simSseClose - simMa10)} 点`;
}
const stocks = state.data.watchlist.map((s) => {
if (s.code === "688121") {
return Object.assign({}, s, {
sim_close: s.close_1207,
sim_ret1: s.ret1_1207_pct,
sim_ma5: s.ma5,
sim_ma20: s.ma20,
sim_bias20: s.bias20_pct,
sim_dd20: s.dd20_pct,
sim_min_dd3: s.min_dd20_3d_pct,
sim_rule_a: false,
sim_rule_b: false,
sim_rule_c: false,
sim_cat: "freeze",
sim_label: "退市对照 · 反幸存者",
gates: buildGates(s, s.close_1207, s.ret1_1207_pct, s.ma5, s.ma20, s.bias20_pct, s.min_dd20_3d_pct, gateOpen)
});
}
const beta = (s.board.includes("20%") || s.pe > 80 || s.pe < 0) ? 1.18 : (s.div_yield >= 3.5 ? 0.72 : 0.95);
const sShock = shock * beta;
const simClose = +(s.close_1207 * (1 + sShock)).toFixed(2);
const simRet1 = +(((1 + s.ret1_1207_pct / 100) * (1 + sShock) - 1) * 100).toFixed(2);
const dPx = simClose - s.close_1207;
const simMa5 = +(s.ma5 + dPx / 5).toFixed(2);
const simMa20 = +(s.ma20 + dPx / 20).toFixed(2);
const simBias20 = +(((simClose / simMa20) - 1) * 100).toFixed(2);
const impliedHigh20 = s.close_1207 / (1 + s.dd20_pct / 100);
const newHigh20 = Math.max(impliedHigh20, simClose);
const simDd20 = +(((simClose / newHigh20) - 1) * 100).toFixed(2);
const simMinDd3 = Math.min(s.min_dd20_3d_pct, simDd20);
const gates = buildGates(s, simClose, simRet1, simMa5, simMa20, simBias20, simMinDd3, gateOpen);
const allSixPass = gates.every((g) => g.pass);
const holdingFrom1204 = (state.shockPct === 0 && s.rule_a_1204) || (s.rule_a_1204 && gateOpen && simClose >= 0.98 * simMa20 && simBias20 <= 8.5);
const simRuleA = gateOpen && !s.unlock_freeze && (allSixPass || (state.shockPct === 0 ? s.rule_a_1207 : holdingFrom1204 && simClose >= simMa5));
const simRuleC = (!s.unlock_freeze) && (
simBias20 >= 22.0 ||
(simClose < s.ma50 && simRet1 >= 4.0) ||
(state.shockPct === 0 && s.rule_c_1207)
);
const simRuleB = (!simRuleC && !simRuleA && simMa20 < s.ma50 && s.ma50_slope5 < 0 && simClose < simMa20 && simClose >= simMa5);
let simCat = s.cat;
let simLabel = s.cat_label;
if (s.unlock_freeze) {
simCat = "freeze";
simLabel = s.cat_label;
} else if (simRuleA) {
simCat = "trig";
if (state.shockPct === 0) {
simLabel = s.cat_label;
} else {
simLabel = s.rule_a_1207 ? "Rule A 维持达标" : "Rule A 推演新触发";
}
} else if (simRuleC) {
simCat = "trap";
simLabel = simBias20 >= 22 ? `Rule C 高乖离(+${fmtNum(simBias20,1)}%)` : "Rule C 空头急拉陷阱";
} else if (simRuleB) {
simCat = "trap";
simLabel = "Rule B 下跌中继反抽";
} else if (gates[1].pass && gates[2].pass && gates[3].pass) {
simCat = "watch";
simLabel = !gateOpen ? "右侧结构 · 大盘断路冻结" : (gates[4].pass ? "右侧观察 · 待收阳上MA5" : "右侧观察 · 待缩量回踩");
} else if (gates[1].pass && (simClose >= simMa20 || simMa20 >= s.ma50 * 0.985)) {
simCat = "repair";
simLabel = "均线结构修复中";
} else {
simCat = "trap";
simLabel = state.shockPct === 0 ? s.cat_label : "左侧空头/破位回避";
}
return Object.assign({}, s, {
sim_close: simClose,
sim_ret1: simRet1,
sim_ma5: simMa5,
sim_ma20: simMa20,
sim_bias20: simBias20,
sim_dd20: simDd20,
sim_min_dd3: simMinDd3,
sim_rule_a: simRuleA,
sim_rule_b: simRuleB,
sim_rule_c: simRuleC,
sim_cat: simCat,
sim_label: simLabel,
gates: gates
});
});
return {
simSseClose,
simSseRet1,
simMa5,
simMa10,
simMa20,
gateOpen,
brokenLeftFoot,
regimeState,
regimeText,
posCap,
bufferText,
stocks
};
}
function buildGates(s, px, ret1, ma5, ma20, bias20, minDd3, sseGateOpen) {
const g1 = sseGateOpen;
const g2 = !s.name.includes("ST") && s.pe > 0 && !s.unlock_freeze;
const g3 = ma20 > s.ma50 && s.ma50_slope5 >= -0.05 && px >= 0.98 * ma20;
const g4 = s.rs20_pct > 0;
const g5 = minDd3 <= -3.5 && minDd3 >= -15.5;
const g6 = px > ma5 && ret1 >= 0.5 && bias20 <= 8.0;
return [
{ id: "G1", name: "G1 大盘环境门控", pass: g1, val: g1 ? "通过 (守MA10/MA20)" : "断路器拦截 (强制空仓)" },
{ id: "G2", name: "G2 基本面与解禁排雷", pass: g2, val: s.unlock_freeze ? "拦截 (解禁/退市冻结)" : (s.pe > 0 ? `PE ${fmtNum(s.pe, 1)}x > 0 · 非ST` : `亏损拦截 (PE ${fmtNum(s.pe, 1)}x)`) },
{ id: "G3", name: "G3 中期均线多头结构", pass: g3, val: `MA20(${fmtNum(ma20)}) ${ma20 > s.ma50 ? ">" : "<"} MA50(${fmtNum(s.ma50)})` },
{ id: "G4", name: "G4 20日相对上证超额", pass: g4, val: `RS20 ${fmtPct(s.rs20_pct)}` },
{ id: "G5", name: "G5 近3日安全回踩深度", pass: g5, val: `3日最深 ${fmtPct(minDd3)} (要求 -15%~-3.5%)` },
{ id: "G6", name: "G6 右侧收阳上MA5且低乖离", pass: g6, val: `收${fmtPct(ret1)} · MA5(${fmtNum(ma5)}) · Bias ${fmtPct(bias20)}` }
];
}
function buildSparklineSvg(code, simClose, isUp) {
const bars = state.data.stock_bars[code];
if (!bars || bars.length < 4) return "";
const pts = bars.map((b, idx) => (idx === bars.length - 1 ? simClose : b.c));
const minV = Math.min(...pts);
const maxV = Math.max(...pts);
const span = maxV - minV || 1;
const W = 98, H = 26, pad = 3;
const coords = pts.map((v, i) => {
const x = (i / (pts.length - 1)) * (W - 6) + 2;
const y = H - pad - ((v - minV) / span) * (H - pad * 2);
return `${x.toFixed(1)},${y.toFixed(1)}`;
});
const lastBar = bars[bars.length - 1];
const ma20Y = H - pad - (((lastBar.ma20 || pts[pts.length - 1]) - minV) / span) * (H - pad * 2);
const clampedMaY = Math.max(2, Math.min(H - 2, ma20Y)).toFixed(1);
const lastXY = coords[coords.length - 1].split(",");
const strokeCol = isUp ? "var(--up-color)" : "var(--down-color)";
return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true" style="display:block;overflow:visible;">
<line x1="2" y1="${clampedMaY}" x2="${W - 4}" y2="${clampedMaY}" stroke="var(--rule-strong)" stroke-width="0.8" stroke-dasharray="2 2"/>
<polyline fill="none" stroke="${strokeCol}" stroke-width="1.35" points="${coords.join(" ")}"/>
<circle cx="${lastXY[0]}" cy="${lastXY[1]}" r="2.2" fill="${strokeCol}"/>
</svg>`;
}
function renderHeroAndVerdict(sim) {
document.getElementById("ribGateText").textContent = sim.regimeText;
document.getElementById("ribGateBuffer").textContent = sim.bufferText;
document.getElementById("ribPosCap").textContent = sim.posCap;
document.getElementById("navSsePx").textContent = fmtComma(sim.simSseClose);
const navPctEl = document.getElementById("navSsePct");
navPctEl.textContent = fmtPct(sim.simSseRet1);
navPctEl.className = "num " + clsDelta(sim.simSseRet1);
document.getElementById("ribSsePx").textContent = fmtComma(sim.simSseClose);
const ssePctEl = document.getElementById("ribSsePct");
ssePctEl.textContent = fmtPct(sim.simSseRet1);
ssePctEl.className = clsDelta(sim.simSseRet1);
const sh = state.shockPct / 100;
const idx = state.data.indices_1207;
const szPx = idx.szse.close_1207 * (1 + sh * 1.08);
const szRet = ((1 + idx.szse.ret1_pct / 100) * (1 + sh * 1.08) - 1) * 100;
const cyPx = idx.chinext.close_1207 * (1 + sh * 1.22);
const cyRet = ((1 + idx.chinext.ret1_pct / 100) * (1 + sh * 1.22) - 1) * 100;
const hsPx = idx.csi300.close_1207 * (1 + sh * 0.96);
const hsRet = ((1 + idx.csi300.ret1_pct / 100) * (1 + sh * 0.96) - 1) * 100;
document.getElementById("ribSzsePx").textContent = fmtComma(szPx);
const szEl = document.getElementById("ribSzsePct");
szEl.textContent = fmtPct(szRet);
szEl.className = clsDelta(szRet);
document.getElementById("ribCybPx").textContent = fmtComma(cyPx);
const cyEl = document.getElementById("ribCybPct");
cyEl.textContent = fmtPct(cyRet);
cyEl.className = clsDelta(cyRet);
document.getElementById("ribCsiPx").textContent = fmtComma(hsPx);
const hsEl = document.getElementById("ribCsiPct");
hsEl.textContent = fmtPct(hsRet);
hsEl.className = clsDelta(hsRet);
document.getElementById("simReadout").textContent =
`推演偏离 ${state.shockPct > 0 ? "+" : ""}${state.shockPct.toFixed(1)}% · 模拟上证 ${fmtComma(sim.simSseClose)}`;
const trigStocks = sim.stocks.filter((s) => s.sim_cat === "trig");
const trapCStocks = sim.stocks.filter((s) => s.sim_rule_c);
document.getElementById("navTrigCnt").textContent = String(trigStocks.length);
const advEl = document.getElementById("simActionAdvice");
if (sim.brokenLeftFoot) {
advEl.innerHTML = `<strong class="up-ink" style="color:var(--cinnabar);">证伪警报（${fmtComma(sim.simSseClose)} &lt; 左脚 3,455.04）：</strong>W 底结构彻底失效，全表触发最高级别断路器（达标买点归 0），建议无条件清仓退守现金，切勿在破位下行期抄底。`;
} else if (!sim.gateOpen) {
advEl.innerHTML = `<strong class="ochre-ink">断路器触发（${fmtComma(sim.simSseClose)} &lt; MA10 ${fmtNum(sim.simMa10)}）：</strong>指数失守 10 日线最后缓冲，全市场暂停一切新开仓（Rule A 达标锁定为 0）；若指数进一步回落至 3,505–3,565 黄金右脚带并出现缩量止跌阳线，再准备右侧接回。`;
} else if (sim.simSseClose >= 3674.49) {
advEl.innerHTML = `<strong style="color:var(--celadon);">右侧颈线突破确立（${fmtComma(sim.simSseClose)} ≥ 3,674.49）：</strong>若伴随两市成交额重返 1.90 万亿元以上，W 底正式确认成立！当前共 <strong>${trigStocks.length} 只</strong>多头标的满足 Rule A，可将总仓位上限提升至 60%–75%。`;
} else if (sim.simSseClose >= sim.simMa20) {
advEl.innerHTML = `<strong style="color:var(--celadon);">重返 MA20 绿灯区（${fmtComma(sim.simSseClose)} ≥ ${fmtNum(sim.simMa20)}）：</strong>短期回调警报解除，当前共 <strong>${trigStocks.length} 只</strong>跨行业龙头触发 Rule A 右侧买点，可在总仓位 ≤50% 框架下分批执行次日开盘介入。`;
} else {
advEl.innerHTML = `<strong>临界黄灯基线（${fmtComma(sim.simSseClose)} 点）：</strong>指数微破 MA20（${fmtNum(sim.simMa20)}）但守住 MA10（${fmtNum(sim.simMa10)}，缓冲 +${fmtNum(simSseClose - sim.simMa10)} 点）。总仓位严控 25%–35% 以内，仅配置中国移动、中国石油、迈瑞医疗、美的集团等低乖离达标股，跌破 ${fmtNum(sim.simMa10)} 立即停手。`;
}
const stamp = document.getElementById("folioRegimeStamp");
if (sim.regimeState === "green") {
stamp.className = "folio-stamp stamp-celadon";
stamp.textContent = `右侧绿灯 · 仓位 ${sim.posCap}`;
} else if (sim.regimeState === "red") {
stamp.className = "folio-stamp stamp-cinnabar";
stamp.textContent = "断路红灯 · 强制 0% 空仓";
} else {
stamp.className = "folio-stamp stamp-ochre";
stamp.textContent = "黄灯防守 · 仓位 ≤35%";
}
const clampedSse = Math.max(3430, Math.min(3700, sim.simSseClose));
const targetNeedleX = 10 + ((clampedSse - 3430) / 270) * 360;
animateVernierNeedle(targetNeedleX);
const bead = document.getElementById("fableLiveBead");
const beadLbl = document.getElementById("fableLiveLabel");
const projPath = document.getElementById("fableProjPath");
if (bead && beadLbl) {
const clampedY = Math.max(26, Math.min(88, 43 + ((3674.49 - sim.simSseClose) / 219.45) * 40));
bead.setAttribute("cy", clampedY.toFixed(1));
beadLbl.setAttribute("y", Math.max(15, clampedY - 9).toFixed(1));
beadLbl.textContent = `${state.shockPct === 0 ? "12-07" : "推演"} · ${fmtComma(sim.simSseClose)}`;
if (projPath) {
projPath.setAttribute("d", `M 548 ${clampedY.toFixed(1)} Q 576 ${Math.min(82, clampedY + 8).toFixed(1)}, 602 50 T 656 28`);
}
}
const bounceSpan = 3674.49 - 3455.04; // 219.45
const closeRetrace = Math.max(0, ((3674.49 - sim.simSseClose) / bounceSpan) * 100);
document.getElementById("wRetracePct").textContent = state.shockPct === 0 ? "盘中回吐 44.0%" : `收盘回吐 ${fmtNum(closeRetrace, 1)}%`;
document.getElementById("folioRuleACount").textContent = `${trigStocks.length} / ${sim.stocks.length} 只 · 点击查验`;
const listA = document.getElementById("folioRuleAList");
if (trigStocks.length === 0) {
listA.innerHTML = `<li class="verdict-item" style="cursor:default;color:var(--ink-muted);">大盘门控关闭或无达标标的，严格空仓等待右侧阳线。</li>`;
} else {
listA.innerHTML = trigStocks.slice(0, 6).map((s) => `
<li class="verdict-item" data-jump="${s.code}">
<span class="v-left">
<span class="v-dot" style="background:var(--celadon);"></span>
<span class="v-code">${s.code}</span>
<span class="v-name">${s.name}</span>
</span>
<span class="v-right">
<strong>${fmtNum(s.sim_close)}</strong>
<span class="${clsDelta(s.sim_ret1)}" style="margin-left:6px;">${fmtPct(s.sim_ret1)}</span>
</span>
</li>
`).join("");
}
document.getElementById("folioRuleCCount").textContent = `${trapCStocks.length} 只 · 严禁追高抄底`;
const listC = document.getElementById("folioRuleCList");
listC.innerHTML = trapCStocks.slice(0, 4).map((s) => `
<li class="verdict-item" data-jump="${s.code}">
<span class="v-left">
<span class="v-dot" style="background:var(--cinnabar);"></span>
<span class="v-code">${s.code}</span>
<span class="v-name">${s.name}</span>
</span>
<span class="v-right">
<span>Bias ${fmtPct(s.sim_bias20, 1)}</span>
<span class="${clsDelta(s.sim_ret1)}" style="margin-left:6px;">${fmtPct(s.sim_ret1)}</span>
</span>
</li>
`).join("");
}
function renderLedger(sim) {
const all = sim.stocks;
const cntTrig = all.filter((s) => s.sim_cat === "trig").length;
const cntWatch = all.filter((s) => s.sim_cat === "watch").length;
const cntRepair = all.filter((s) => s.sim_cat === "repair").length;
const cntTrap = all.filter((s) => s.sim_cat === "trap").length;
const cntFreeze = all.filter((s) => s.sim_cat === "freeze").length;
document.getElementById("cntAll").textContent = String(all.length);
document.getElementById("cntTrig").textContent = String(cntTrig);
document.getElementById("cntWatch").textContent = String(cntWatch);
document.getElementById("cntRepair").textContent = String(cntRepair);
document.getElementById("cntTrap").textContent = String(cntTrap);
document.getElementById("cntFreeze").textContent = String(cntFreeze);
document.getElementById("cntStar").textContent = String(state.stars.size);
let rows = all.filter((s) => {
if (state.ledgerFilter === "star" && !state.stars.has(s.code)) return false;
if (state.ledgerFilter !== "all" && state.ledgerFilter !== "star" && s.sim_cat !== state.ledgerFilter) return false;
if (state.sectorFilter !== "ALL" && s.sw_industry !== state.sectorFilter) return false;
if (state.searchQuery) {
const q = state.searchQuery.toLowerCase();
const hay = `${s.code} ${s.name} ${s.sector} ${s.sim_label}`.toLowerCase();
if (!hay.includes(q)) return false;
}
return true;
});
rows.sort((a, b) => {
if (state.sortBy === "ret1_desc") return b.sim_ret1 - a.sim_ret1;
if (state.sortBy === "chg3_desc") return b.chg_3d_pct - a.chg_3d_pct;
if (state.sortBy === "bias_asc") return Math.abs(a.sim_bias20) - Math.abs(b.sim_bias20);
if (state.sortBy === "rs_desc") return b.rs20_pct - a.rs20_pct;
if (state.sortBy === "div_desc") return b.div_yield - a.div_yield;
const catRank = { trig: 1, watch: 2, repair: 3, trap: 4, freeze: 5 };
if (catRank[a.sim_cat] !== catRank[b.sim_cat]) return catRank[a.sim_cat] - catRank[b.sim_cat];
return a.priority - b.priority;
});
const tbody = document.getElementById("watchlistBody");
if (rows.length === 0) {
tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:28px;color:var(--ink-muted);">当前筛选条件下无匹配样本，请切换上方分类标签或清空搜索词。</td></tr>`;
return;
}
tbody.innerHTML = rows.map((s) => {
const starred = state.stars.has(s.code);
const selected = s.code === state.selectedStockCode;
const dotColor = s.sim_cat === "trig"
? "var(--celadon)"
: (s.sim_cat === "watch" ? "var(--ochre)" : (s.sim_cat === "repair" ? "var(--ink-muted)" : (s.sim_cat === "trap" ? "var(--cinnabar)" : "var(--ink-faint)")));
const spark = buildSparklineSvg(s.code, s.sim_close, s.chg_3d_pct >= 0);
return `<tr data-code="${s.code}" class="${selected ? "selected" : ""}">
<td>
<button type="button" class="star-btn ${starred ? "starred" : ""}" data-star="${s.code}" aria-label="收藏 ${s.name}">${starred ? "★" : "☆"}</button>
</td>
<td>
<div class="stock-cell-name">
<span>${s.name}</span>
${s.is_new_scan ? '<span class="new-tag">二期扩展</span>' : ""}
</div>
<div class="stock-cell-sub">${s.code} · ${s.sector}</div>
</td>
<td class="hide-sm">${spark}</td>
<td class="num-col num">
<strong>${fmtNum(s.sim_close)}</strong>
<div class="${clsDelta(s.sim_ret1)}" style="font-size:0.74rem;">${fmtPct(s.sim_ret1)}</div>
</td>
<td class="num-col num hide-sm ${clsDelta(s.chg_3d_pct)}">${fmtPct(s.chg_3d_pct)}</td>
<td class="num-col num">
<span>${fmtPct(s.sim_bias20)}</span>
<div class="muted-ink" style="font-size:0.72rem;">回撤 ${fmtPct(s.sim_min_dd3, 1)}</div>
</td>
<td class="num-col num hide-sm">
<span class="${clsDelta(s.rs20_pct)}">${fmtPct(s.rs20_pct, 1)}</span>
<div class="muted-ink" style="font-size:0.72rem;">息 ${fmtNum(s.div_yield, 2)}%</div>
</td>
<td>
<span class="status-label">
<span class="v-dot" style="background:${dotColor};"></span>
<span>${s.sim_label}</span>
</span>
</td>
</tr>`;
}).join("");
}
function renderDossier(sim) {
const s = sim.stocks.find((x) => x.code === state.selectedStockCode) || sim.stocks[0];
if (!s) return;
document.getElementById("inspName").textContent = `${s.name} (${s.code})`;
document.getElementById("inspBoard").textContent = `${s.sector} · ${s.board}`;
const peStr = s.pe > 0 ? `PE ${fmtNum(s.pe, 1)}x` : `亏损 (PE ${fmtNum(s.pe, 1)}x)`;
document.getElementById("inspPe").textContent = `${peStr} · 股息 ${fmtNum(s.div_yield, 2)}%`;
const pxEl = document.getElementById("inspPx");
pxEl.textContent = fmtNum(s.sim_close);
pxEl.className = "dossier-px " + clsDelta(s.sim_ret1);
document.getElementById("inspBias").innerHTML =
`<span class="${clsDelta(s.sim_ret1)}">${fmtPct(s.sim_ret1)}</span> · Bias20 ${fmtPct(s.sim_bias20)}`;
document.getElementById("inspMas").textContent =
`MA5 ${fmtNum(s.sim_ma5)} · MA20 ${fmtNum(s.sim_ma20)} · MA50 ${fmtNum(s.ma50)}`;
const passCount = s.gates.filter((g) => g.pass).length;
document.getElementById("inspGateScore").textContent = `${passCount} / 6 门控通过 · ${s.risk}`;
const evoDates = ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"];
const evoEl = document.getElementById("inspEvoStrip");
if (s.sig_history) {
evoEl.innerHTML = evoDates.map((dt) => {
const h = s.sig_history[dt];
if (!h) return `<div class="evo-day"><div>${dt.slice(5)}</div><div>--</div></div>`;
const isLast = dt === "2026-12-07" && state.shockPct !== 0;
const cVal = isLast ? s.sim_close : h.close;
const bVal = isLast ? s.sim_bias20 : h.bias20_pct;
const isA = isLast ? s.sim_rule_a : h.rule_a;
const isC = isLast ? s.sim_rule_c : h.rule_c;
const tag = isA ? "Rule A ✓" : (isC ? "Rule C 警报" : (h.pullback_ok && h.trend_ok ? "回踩就绪" : "观察/回避"));
return `<div class="evo-day ${isA ? "trig" : (isC ? "trap" : "")}">
<div style="color:var(--ink-muted);">${dt.slice(5)}</div>
<div style="font-weight:600;margin:2px 0;">${fmtNum(cVal)}</div>
<div style="font-size:0.64rem;">B:${fmtPct(bVal, 1)}</div>
<div style="font-size:0.64rem;margin-top:2px;font-weight:600;">${tag}</div>
</div>`;
}).join("");
} else {
evoEl.innerHTML = `<div class="evo-day" style="grid-column:1/-1;">自定义诊断标的（无历史4日快照）</div>`;
}
s.gates.forEach((g) => {
const row = document.getElementById(g.id);
if (!row) return;
const icon = g.pass ? "✓" : "✕";
const col = g.pass ? "var(--celadon)" : "var(--cinnabar)";
row.innerHTML = `
<span class="gate-lbl"><span class="gate-icon" style="color:${col};">${icon}</span><span>${g.name}</span></span>
<span class="gate-val" style="color:${g.pass ? "var(--ink-primary)" : col};">${g.val}</span>
`;
});
const floorMa20 = +(0.98 * s.sim_ma20).toFixed(2);
const hardStop = +Math.max(s.sim_close * 0.935, floorMa20).toFixed(2);
let trigRule = "";
let stopRule = "";
if (s.code === "688121") {
trigRule = "永久剔除（科创板市值退市红线排雷拦截，仅作反幸存者偏差回测对照）。";
stopRule = "已于 2026-10-28 停牌清算";
} else if (s.unlock_freeze) {
trigRule = `事件冻结期禁止新开仓；须待 12 月 17 日限售解禁落地后守住 MA20(${fmtNum(s.sim_ma20)}元) 再重新评估。`;
stopRule = `连续 2 日收盘跌破 0.98×MA20 (${fmtNum(floorMa20)}元)`;
} else if (s.sim_cat === "trig") {
if (s.code === "600036" && s.sim_close < s.sim_ma20) {
trigRule = `当前属 0.98×MA20(${fmtNum(floorMa20)}元) 容差边缘触发，稳健实盘应待收盘正式收复 MA20(${fmtNum(s.sim_ma20)}元) 后次日开盘不涨停分仓介入（单笔 ≤15%）。`;
} else if (s.rule_a_1204) {
trigRule = `已于 12-04 收盘触发并于 12-07 开盘介入持仓中；未入场者待盘中回踩 MA5(${fmtNum(s.sim_ma5)}元) 附近低吸，不追高乖离。`;
} else {
trigRule = `六维门控全部达标！若次日 9:25 集合竞价未一字涨停且上证守住 MA10(3,598.70)，可于开盘分仓 ≤15% 介入。`;
}
stopRule = `入场价 -6.5% 硬止损 或 连续 2 日收盘跌破 0.98×MA20`;
} else if (s.sim_cat === "watch") {
if (s.gates[4].pass) {
trigRule = `多头回踩深度已达标（${fmtPct(s.sim_min_dd3)}）！明日若放量收阳（涨幅 ≥+0.5%）且收盘站上 MA5(${fmtNum(s.sim_ma5)}元)、Bias20 ≤+8%，次日开盘触发买入。`;
} else {
trigRule = `中期趋势多头但近 3 日回撤仅 ${fmtPct(s.sim_min_dd3)}（不足 -3.5% 洗盘阈值），拒绝高位直追；耐心等待缩量回踩至 ${fmtNum(s.sim_ma20 * 0.995)}–${fmtNum(s.sim_ma20 * 1.02)} 元区间企稳收阳。`;
}
stopRule = `连续 2 日跌破 0.98×MA20 (${fmtNum(floorMa20)}元) 取消观察`;
} else if (s.sim_cat === "repair") {
trigRule = `暂不买入；须待股价带动 MA20(${fmtNum(s.sim_ma20)}) 正式上穿 MA50(${fmtNum(s.ma50)}) 且 RS20 转正后，首次缩量回踩 MA20 收阳再介入。`;
stopRule = `跌破 ${fmtNum(floorMa20)} 元则结构修复失败`;
} else {
trigRule = s.sim_rule_c
? `Rule C 高危陷阱亮灯拦截！严禁追涨连板或抄底空头急拉，防范次日低开闷杀与 T+1 跌停锁仓。`
: `中期均线空头或破位下行（MA20 ${fmtNum(s.sim_ma20)} / MA50 ${fmtNum(s.ma50)}），严禁左侧抄底，须待站回 MA20 并完成均线金叉。`;
stopRule = `空头趋势未扭转前保持 0 仓位规避`;
}
document.getElementById("inspTrigRule").textContent = trigRule;
document.getElementById("inspStopRule").textContent = stopRule;
document.getElementById("inspStopPx").textContent = s.code === "688121" ? "已停牌" : `${fmtNum(hardStop)} 元`;
document.getElementById("inspAuditNote").innerHTML =
`<strong>实证与基本面溯源：</strong>${s.note} <a href="${s.src_url}" target="_blank" rel="noopener">[${s.src_label} ↗]</a>`;
}
function getActiveSeries(sim) {
const code = state.activeChartCode;
if (code === "000001") {
const bars = state.data.sse_bars.map((b, idx, arr) => {
if (idx === arr.length - 1 && state.shockPct !== 0) {
return Object.assign({}, b, {
c: sim.simSseClose,
h: Math.max(b.o, sim.simSseClose, b.h * (1 + state.shockPct / 200)),
l: Math.min(b.o, sim.simSseClose, b.l * (1 + state.shockPct / 200)),
ma5: sim.simMa5,
ma10: sim.simMa10,
ma20: sim.simMa20
});
}
return b;
});
return {
isIndex: true,
title: "上证综合指数 (000001.SH)",
close: sim.simSseClose,
ret1: sim.simSseRet1,
regimeTag: sim.brokenLeftFoot ? "破左脚3455证伪" : (sim.gateOpen ? "W底右腿缩量回踩 · 守MA10" : "跌破MA10断路器"),
slowLabel: "MA60",
bars: bars.slice(-state.timeframe),
trades: []
};
}
const stock = sim.stocks.find((x) => x.code === code) || sim.stocks[0];
const rawBars = state.data.stock_bars[stock.code] || [];
const bars = rawBars.map((b, idx, arr) => {
if (idx === arr.length - 1 && state.shockPct !== 0) {
return Object.assign({}, b, {
c: stock.sim_close,
h: Math.max(b.o, stock.sim_close),
l: Math.min(b.o, stock.sim_close),
ma5: stock.sim_ma5,
ma20: stock.sim_ma20
});
}
return b;
});
const trades = state.data.backtest_34.trades_rule_a.filter((t) => t.code === stock.code);
return {
isIndex: false,
stock: stock,
title: `${stock.name} (${stock.code} · ${stock.sector})`,
close: stock.sim_close,
ret1: stock.sim_ret1,
regimeTag: `${stock.sim_label} · ${stock.risk}`,
slowLabel: "MA50",
bars: bars.slice(-Math.min(state.timeframe, bars.length)),
trades: trades
};
}
function renderKlineCanvas(sim) {
const canvas = document.getElementById("klineCanvas");
if (!canvas) return;
const series = getActiveSeries(sim);
const bars = series.bars;
if (!bars || bars.length === 0) return;
document.getElementById("chartTitle").textContent = series.title;
const bigPx = document.getElementById("chartPriceBig");
bigPx.textContent = series.isIndex ? fmtComma(series.close) : fmtNum(series.close);
const bigPct = document.getElementById("chartPctBig");
bigPct.textContent = fmtPct(series.ret1);
bigPct.className = "hud-big-pct " + clsDelta(series.ret1);
const tagEl = document.getElementById("chartRegimeTag");
tagEl.textContent = series.regimeTag;
tagEl.className = "folio-stamp " + (
series.isIndex
? (sim.regimeState === "green" ? "stamp-celadon" : (sim.regimeState === "red" ? "stamp-cinnabar" : "stamp-ochre"))
: (series.stock.sim_cat === "trig" ? "stamp-celadon" : (series.stock.sim_cat === "trap" ? "stamp-cinnabar" : "stamp-ochre"))
);
document.getElementById("hudSlowLabel").textContent = series.slowLabel;
const inspectIdx = (state.hoverKlineIdx !== null && state.hoverKlineIdx < bars.length)
? state.hoverKlineIdx
: bars.length - 1;
const hb = bars[inspectIdx];
document.getElementById("hudDate").textContent = hb.d;
document.getElementById("hudOpen").textContent = fmtNum(hb.o);
document.getElementById("hudHigh").textContent = fmtNum(hb.h);
document.getElementById("hudLow").textContent = fmtNum(hb.l);
document.getElementById("hudClose").textContent = fmtNum(hb.c);
document.getElementById("hudMa5").textContent = fmtNum(hb.ma5);
document.getElementById("hudMa20").textContent = fmtNum(hb.ma20);
document.getElementById("hudMaSlow").textContent = fmtNum(series.isIndex ? hb.ma60 : hb.ma50);
document.getElementById("chartFootnote").textContent = series.isIndex
? "几何标注：左脚 L1 (2026-11-26, 3455.04) → 颈线 N (11-30, 3674.49, 2.35万亿) → 右腿回踩 (12-07最低3578.00/收3600.62，黄金右脚带 3505–3565)。"
: `${series.stock.name}：青色底纹带为右侧回踩买点锚区 [0.98×MA20, 1.03×MA20]，朱砂虚线为参考硬止损位，▲/▼ 标注历史零未来函数 Rule A 实盘撮合买卖点。`;
const rect = canvas.parentElement.getBoundingClientRect();
const dpr = window.devicePixelRatio || 1;
const W = Math.max(300, rect.width);
const H = Math.max(260, rect.height);
canvas.width = Math.round(W * dpr);
canvas.height = Math.round(H * dpr);
const ctx = canvas.getContext("2d");
ctx.scale(dpr, dpr);
const cs = getComputedStyle(document.documentElement);
const colInk = cs.getPropertyValue("--ink-primary").trim();
const colMuted = cs.getPropertyValue("--ink-muted").trim();
const colRule = cs.getPropertyValue("--rule-hair").trim();
const colRuleStrong = cs.getPropertyValue("--rule-strong").trim();
const colUp = cs.getPropertyValue("--up-color").trim();
const colDown = cs.getPropertyValue("--down-color").trim();
const colCinnabar = cs.getPropertyValue("--cinnabar").trim();
const colCeladon = cs.getPropertyValue("--celadon").trim();
const colOchre = cs.getPropertyValue("--ochre").trim();
const colVellum = cs.getPropertyValue("--bg-vellum").trim();
ctx.clearRect(0, 0, W, H);
const padL = 16, padR = 68, padT = 22, padB = 28;
const hasVol = state.showVol;
const mainH = hasVol ? (H - padT - padB) * 0.76 : (H - padT - padB);
const volTop = padT + mainH + 14;
const volH = hasVol ? (H - padB - volTop) : 0;
const plotW = W - padL - padR;
let minP = Infinity, maxP = -Infinity, maxV = 1;
bars.forEach((b) => {
minP = Math.min(minP, b.l, b.c);
maxP = Math.max(maxP, b.h, b.c);
if (state.showMA) {
[b.ma5, b.ma20, series.isIndex ? b.ma60 : b.ma50].forEach((m) => {
if (m) { minP = Math.min(minP, m); maxP = Math.max(maxP, m); }
});
}
if (b.v && b.v > maxV) maxV = b.v;
});
if (series.isIndex && state.showW) {
minP = Math.min(minP, 3435);
maxP = Math.max(maxP, 3710);
}
const pPad = (maxP - minP || 1) * 0.08;
minP -= pPad;
maxP += pPad;
const xOf = (i) => padL + ((i + 0.5) / bars.length) * plotW;
const yOf = (p) => padT + (1 - (p - minP) / (maxP - minP)) * mainH;
ctx.font = '11px "JetBrains Mono", monospace';
ctx.textAlign = "left";
ctx.textBaseline = "middle";
const gridSteps = 5;
for (let g = 0; g <= gridSteps; g++) {
const pVal = minP + (g / gridSteps) * (maxP - minP);
const y = yOf(pVal);
ctx.save();
ctx.strokeStyle = colRule;
ctx.setLineDash([2, 3]);
ctx.beginPath();
ctx.moveTo(padL, y);
ctx.lineTo(W - padR, y);
ctx.stroke();
ctx.restore();
ctx.fillStyle = colMuted;
ctx.fillText(pVal >= 1000 ? pVal.toFixed(0) : pVal.toFixed(2), W - padR + 8, y);
}
if (state.showW) {
if (series.isIndex) {
const yTop = yOf(3565);
const yBot = yOf(3505);
ctx.save();
ctx.fillStyle = cs.getPropertyValue("--celadon-soft").trim();
ctx.fillRect(padL, yTop, plotW, Math.max(2, yBot - yTop));
ctx.strokeStyle = colCeladon;
ctx.lineWidth = 0.8;
ctx.setLineDash([4, 4]);
ctx.beginPath();
ctx.moveTo(padL, yTop); ctx.lineTo(W - padR, yTop);
ctx.moveTo(padL, yBot); ctx.lineTo(W - padR, yBot);
ctx.stroke();
ctx.fillStyle = colCeladon;
ctx.font = '11px "Inter", sans-serif';
ctx.fillText("黄金右脚支撑带 3,505–3,565 (50%~76.4%回撤)", padL + 8, yTop + 12);
const yNeck = yOf(3674.49);
ctx.strokeStyle = colMuted;
ctx.lineWidth = 1;
ctx.setLineDash([6, 4]);
ctx.beginPath();
ctx.moveTo(padL, yNeck); ctx.lineTo(W - padR, yNeck);
ctx.stroke();
ctx.fillStyle = colMuted;
ctx.fillText("W底颈线 N · 3,674.49 (11-30 · 2.35万亿)", padL + 8, yNeck - 8);
const yMa10 = yOf(sim.simMa10);
ctx.strokeStyle = colOchre;
ctx.lineWidth = 1;
ctx.setLineDash([3, 3]);
ctx.beginPath();
ctx.moveTo(padL, yMa10); ctx.lineTo(W - padR, yMa10);
ctx.stroke();
const yFalse = yOf(3455.04);
ctx.strokeStyle = colCinnabar;
ctx.lineWidth = 1.15;
ctx.setLineDash([5, 3]);
ctx.beginPath();
ctx.moveTo(padL, yFalse); ctx.lineTo(W - padR, yFalse);
ctx.stroke();
ctx.fillStyle = colCinnabar;
ctx.fillText("左脚证伪红线 3,455.04 (收盘跌破则W底失效)", padL + 8, yFalse - 8);
ctx.restore();
const idxL1 = bars.findIndex((b) => b.d === "2026-11-26");
const idxN = bars.findIndex((b) => b.d === "2026-11-30");
const idxNow = bars.length - 1;
if (idxL1 >= 0 && idxN >= 0) {
const x1 = xOf(idxL1), y1 = yOf(3455.04);
const x2 = xOf(idxN), y2 = yOf(3674.49);
const x3 = xOf(idxNow), y3 = yOf(bars[idxNow].c);
ctx.save();
ctx.strokeStyle = colCinnabar;
ctx.lineWidth = 1.6;
ctx.setLineDash([4, 3]);
ctx.beginPath();
ctx.moveTo(x1, y1);
ctx.lineTo(x2, y2);
ctx.lineTo(x3, y3);
ctx.stroke();
ctx.setLineDash([]);
[[x1, y1, "L1 左脚 3455"], [x2, y2, "N 颈线 3674"], [x3, y3, "右腿 12-07"]].forEach(([px, py, lbl], k) => {
ctx.fillStyle = colVellum;
ctx.strokeStyle = colCinnabar;
ctx.lineWidth = 1.6;
ctx.beginPath();
ctx.arc(px, py, 3.6, 0, Math.PI * 2);
ctx.fill();
ctx.stroke();
ctx.fillStyle = colInk;
ctx.font = '600 10.5px "JetBrains Mono", monospace';
ctx.textAlign = k === 2 ? "right" : "center";
ctx.fillText(lbl, k === 2 ? px - 6 : px, k === 1 ? py - 11 : py + 14);
});
ctx.restore();
}
} else {
const s = series.stock;
if (s.code !== "688121") {
const bandTop = yOf(s.sim_ma20 * 1.03);
const bandBot = yOf(s.sim_ma20 * 0.98);
ctx.save();
ctx.fillStyle = cs.getPropertyValue("--celadon-soft").trim();
ctx.fillRect(padL, bandTop, plotW, Math.max(2, bandBot - bandTop));
ctx.fillStyle = colCeladon;
ctx.font = '10.5px "JetBrains Mono", monospace';
ctx.fillText(`右侧回踩买点锚带 [${fmtNum(s.sim_ma20 * 0.98)} ~ ${fmtNum(s.sim_ma20 * 1.03)}]`, padL + 8, bandTop + 12);
const hardStop = Math.max(s.sim_close * 0.935, 0.98 * s.sim_ma20);
if (hardStop >= minP && hardStop <= maxP) {
const yStop = yOf(hardStop);
ctx.strokeStyle = colCinnabar;
ctx.lineWidth = 1;
ctx.setLineDash([4, 3]);
ctx.beginPath();
ctx.moveTo(padL, yStop);
ctx.lineTo(W - padR, yStop);
ctx.stroke();
ctx.fillStyle = colCinnabar;
ctx.fillText(`参考止损保护线 ${fmtNum(hardStop)}`, padL + 8, yStop - 6);
}
ctx.restore();
}
}
}
const stepW = plotW / bars.length;
const bodyW = Math.max(2.5, Math.min(11, stepW * 0.62));
if (state.chartStyle === "area") {
ctx.save();
const grad = ctx.createLinearGradient(0, padT, 0, padT + mainH);
grad.addColorStop(0, cs.getPropertyValue("--cinnabar-soft").trim());
grad.addColorStop(1, "rgba(0,0,0,0)");
ctx.beginPath();
bars.forEach((b, i) => {
const x = xOf(i), y = yOf(b.c);
if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
});
ctx.lineTo(xOf(bars.length - 1), padT + mainH);
ctx.lineTo(xOf(0), padT + mainH);
ctx.closePath();
ctx.fillStyle = grad;
ctx.fill();
ctx.beginPath();
bars.forEach((b, i) => {
const x = xOf(i), y = yOf(b.c);
if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
});
ctx.strokeStyle = colInk;
ctx.lineWidth = 1.75;
ctx.stroke();
ctx.restore();
} else {
bars.forEach((b, i) => {
const x = xOf(i);
const prevC = i > 0 ? bars[i - 1].c : b.o;
const isUp = b.c >= b.o && (b.c !== b.o || b.c >= prevC);
const col = isUp ? colUp : colDown;
const yH = yOf(b.h), yL = yOf(b.l);
const yO = yOf(b.o), yC = yOf(b.c);
const top = Math.min(yO, yC);
const bh = Math.max(1.4, Math.abs(yC - yO));
ctx.strokeStyle = col;
ctx.lineWidth = 1.1;
ctx.beginPath();
ctx.moveTo(x, yH);
ctx.lineTo(x, top);
ctx.moveTo(x, top + bh);
ctx.lineTo(x, yL);
ctx.stroke();
if (isUp) {
ctx.fillStyle = colVellum;
ctx.fillRect(x - bodyW / 2, top, bodyW, bh);
ctx.strokeRect(x - bodyW / 2, top, bodyW, bh);
} else {
ctx.fillStyle = col;
ctx.fillRect(x - bodyW / 2, top, bodyW, bh);
}
});
}
if (state.showMA) {
const drawMA = (key, color, width, dash) => {
ctx.save();
ctx.strokeStyle = color;
ctx.lineWidth = width;
if (dash) ctx.setLineDash(dash);
ctx.beginPath();
let started = false;
bars.forEach((b, i) => {
const v = b[key];
if (!v) return;
const x = xOf(i), y = yOf(v);
if (!started) { ctx.moveTo(x, y); started = true; }
else ctx.lineTo(x, y);
});
ctx.stroke();
ctx.restore();
};
drawMA("ma5", colInk, 1.1, [2, 2]);
drawMA("ma20", colCinnabar, 1.65, null);
drawMA(series.isIndex ? "ma60" : "ma50", colCeladon, 1.4, null);
}
if (!series.isIndex && series.trades.length > 0) {
series.trades.forEach((tr) => {
const eIdx = bars.findIndex((b) => b.d === tr.entry_date);
const xIdx = bars.findIndex((b) => b.d === tr.exit_date);
if (eIdx >= 0) {
const x = xOf(eIdx), y = yOf(bars[eIdx].l) + 13;
ctx.fillStyle = colCeladon;
ctx.font = '700 10.5px "JetBrains Mono", monospace';
ctx.textAlign = "center";
ctx.fillText("▲买", x, y);
}
if (xIdx >= 0 && tr.reason !== "区间期末持仓盯市") {
const x = xOf(xIdx), y = yOf(bars[xIdx].h) - 10;
ctx.fillStyle = colCinnabar;
ctx.font = '700 10.5px "JetBrains Mono", monospace';
ctx.textAlign = "center";
ctx.fillText("▼卖", x, y);
}
});
}
if (hasVol) {
ctx.save();
ctx.strokeStyle = colRuleStrong;
ctx.beginPath();
ctx.moveTo(padL, volTop - 6);
ctx.lineTo(W - padR, volTop - 6);
ctx.stroke();
bars.forEach((b, i) => {
const v = b.v || 0;
const x = xOf(i);
const prevC = i > 0 ? bars[i - 1].c : b.o;
const isUp = b.c >= prevC;
const vh = v > 0 ? Math.max(2, (v / maxV) * volH) : 2;
ctx.fillStyle = isUp ? colUp : colDown;
ctx.globalAlpha = v > 0 ? 0.55 : 0.16;
ctx.fillRect(x - bodyW / 2, volTop + volH - vh, bodyW, vh);
});
ctx.globalAlpha = 1;
ctx.fillStyle = colMuted;
ctx.font = '10px "JetBrains Mono", monospace';
ctx.textAlign = "left";
ctx.fillText(series.isIndex ? "VOL (手)" : "VOL", W - padR + 8, volTop + 8);
ctx.restore();
}
ctx.fillStyle = colMuted;
ctx.font = '10.5px "JetBrains Mono", monospace';
ctx.textAlign = "center";
const tickCount = Math.min(6, bars.length);
for (let t = 0; t < tickCount; t++) {
const idx = Math.round((t / Math.max(1, tickCount - 1)) * (bars.length - 1));
const x = xOf(idx);
ctx.fillText(bars[idx].d.slice(5), x, H - 10);
}
const tip = document.getElementById("klineTooltip");
if (state.hoverKlineIdx !== null && state.hoverKlineIdx >= 0 && state.hoverKlineIdx < bars.length) {
const i = state.hoverKlineIdx;
const b = bars[i];
const cx = xOf(i), cy = yOf(b.c);
ctx.save();
ctx.strokeStyle = colRuleStrong;
ctx.lineWidth = 1;
ctx.setLineDash([3, 3]);
ctx.beginPath();
ctx.moveTo(cx, padT);
ctx.lineTo(cx, H - padB);
ctx.moveTo(padL, cy);
ctx.lineTo(W - padR, cy);
ctx.stroke();
ctx.fillStyle = colCinnabar;
ctx.beginPath();
ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
ctx.fill();
ctx.restore();
const prev = i > 0 ? bars[i - 1].c : b.o;
const chg = prev ? ((b.c / prev - 1) * 100) : 0;
const bias = b.ma20 ? ((b.c / b.ma20 - 1) * 100) : 0;
tip.innerHTML = `
<div style="font-weight:700;border-bottom:1px solid var(--rule-hair);margin-bottom:4px;padding-bottom:3px;">${b.d}</div>
<div>收盘 <strong>${fmtNum(b.c)}</strong> (<span class="${clsDelta(chg)}">${fmtPct(chg)}</span>)</div>
<div>开/高/低 ${fmtNum(b.o)} / ${fmtNum(b.h)} / ${fmtNum(b.l)}</div>
<div>MA5 ${fmtNum(b.ma5)} · MA20 ${fmtNum(b.ma20)}</div>
<div>Bias20 <strong>${fmtPct(bias)}</strong></div>
`;
tip.classList.add("visible");
const tipLeft = cx > W * 0.56 ? Math.max(14, cx - 220) : Math.min(W - 230, cx + 16);
tip.style.left = `${tipLeft}px`;
} else if (tip) {
tip.classList.remove("visible");
}
}
