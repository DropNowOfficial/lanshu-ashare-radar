"use strict";
function renderBacktestSection() {
const rows = BT_LAYERS[state.btLayer] || BT_LAYERS.ext34;
const mBody = document.getElementById("btMetricsBody");
mBody.innerHTML = rows.map((r) => `
<tr style="${r.hi ? "background:var(--bg-active);font-weight:500;" : "cursor:default;"}">
<td>
<div style="font-weight:600;">${r.name}</div>
<div class="muted-ink num" style="font-size:0.7rem;">${r.period}</div>
</td>
<td class="num-col num">${r.n}</td>
<td class="num-col num">${r.wr}</td>
<td class="num-col num">${r.worst}</td>
<td class="num-col num">
<strong class="${r.port.startsWith("+") ? "up-ink" : (r.port.startsWith("-") ? "down-ink" : "")}">${r.port}</strong>
<div class="muted-ink" style="font-size:0.71rem;">MDD ${r.mdd}</div>
</td>
</tr>
`).join("");
const allTrades = state.data.backtest_34.trades_rule_a.slice().sort((a, b) => b.sig_date.localeCompare(a.sig_date));
const filteredTrades = allTrades.filter((t) => {
if (state.tradeFilter === "oos") return t.sig_date >= "2026-09-07";
if (state.tradeFilter === "win") return t.net_ret_pct > 0;
if (state.tradeFilter === "loss") return t.net_ret_pct <= 0;
return true;
});
const tBody = document.getElementById("tradesLedgerBody");
tBody.innerHTML = filteredTrades.map((t) => {
const isOos = t.sig_date >= "2026-09-07";
return `<tr data-jump="${t.code}">
<td>
<strong>${t.name}</strong> <span class="muted-ink num">${t.code}</span>
<div class="muted-ink" style="font-size:0.71rem;">${t.sector}</div>
</td>
<td class="num">${t.sig_date}${isOos ? ' <span class="new-tag">OOS</span>' : ""}</td>
<td class="num">${t.entry_date}</td>
<td class="num">${t.exit_date}</td>
<td class="num-col num">${t.hold_days}</td>
<td class="num-col num">${fmtNum(t.epx)} → ${fmtNum(t.xpx)}</td>
<td class="num-col num"><strong class="${clsDelta(t.net_ret_pct)}">${fmtPct(t.net_ret_pct)}</strong></td>
<td class="num-col num muted-ink">${fmtPct(t.mdd_pct)}</td>
<td>${t.reason}</td>
</tr>`;
}).join("");
drawEquityCanvas();
}
function drawEquityCanvas() {
const canvas = document.getElementById("equityCanvas");
if (!canvas) return;
const bt = state.data.backtest_34;
const dates = bt.equity_dates;
const curves = bt.equity_curves;
if (!dates || !dates.length) return;
const rect = canvas.parentElement.getBoundingClientRect();
const dpr = window.devicePixelRatio || 1;
const W = Math.max(280, rect.width);
const H = Math.max(240, rect.height);
canvas.width = Math.round(W * dpr);
canvas.height = Math.round(H * dpr);
const ctx = canvas.getContext("2d");
ctx.scale(dpr, dpr);
const cs = getComputedStyle(document.documentElement);
const colInk = cs.getPropertyValue("--ink-primary").trim();
const colMuted = cs.getPropertyValue("--ink-muted").trim();
const colRule = cs.getPropertyValue("--rule-hair").trim();
const colRuleStrong = cs.getPropertyValue("--rule-strong").trim();
const colCeladon = cs.getPropertyValue("--celadon").trim();
const colCinnabar = cs.getPropertyValue("--cinnabar").trim();
const colOchre = cs.getPropertyValue("--ochre").trim();
const colRecess = cs.getPropertyValue("--bg-recess").trim();
ctx.clearRect(0, 0, W, H);
const padL = 16, padR = 58, padT = 18, padB = 26;
const plotW = W - padL - padR;
const plotH = H - padT - padB;
const allVals = [...curves.rule_a, ...curves.sse, ...curves.rule_b, ...curves.rule_c];
const minV = Math.min(0.68, ...allVals) - 0.02;
const maxV = Math.max(1.08, ...allVals) + 0.025;
const xOf = (i) => padL + (i / (dates.length - 1)) * plotW;
const yOf = (v) => padT + (1 - (v - minV) / (maxV - minV)) * plotH;
const oosIdx = dates.findIndex((d) => d >= "2026-09-07");
if (oosIdx >= 0) {
const ox = xOf(oosIdx);
ctx.save();
ctx.fillStyle = colRecess;
ctx.globalAlpha = 0.65;
ctx.fillRect(ox, padT, W - padR - ox, plotH);
ctx.globalAlpha = 1;
ctx.strokeStyle = colRuleStrong;
ctx.setLineDash([4, 3]);
ctx.beginPath();
ctx.moveTo(ox, padT);
ctx.lineTo(ox, padT + plotH);
ctx.stroke();
ctx.fillStyle = colMuted;
ctx.font = '10.5px "JetBrains Mono", monospace';
ctx.fillText("样本外 OOS (09-07 参数冻结)", ox + 6, padT + 13);
ctx.restore();
}
ctx.font = '10.5px "JetBrains Mono", monospace';
ctx.textAlign = "left";
ctx.textBaseline = "middle";
[0.70, 0.80, 0.90, 1.00, 1.05].forEach((val) => {
if (val < minV || val > maxV) return;
const y = yOf(val);
ctx.save();
ctx.strokeStyle = val === 1.00 ? colRuleStrong : colRule;
if (val !== 1.00) ctx.setLineDash([2, 3]);
ctx.beginPath();
ctx.moveTo(padL, y);
ctx.lineTo(W - padR, y);
ctx.stroke();
ctx.restore();
ctx.fillStyle = colMuted;
ctx.fillText(((val - 1) * 100 >= 0 ? "+" : "") + ((val - 1) * 100).toFixed(0) + "%", W - padR + 6, y);
});
const plotCurve = (arr, color, width, dash, fillSoft) => {
if (fillSoft) {
ctx.save();
ctx.beginPath();
arr.forEach((v, i) => {
const x = xOf(i), y = yOf(v);
if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
});
ctx.lineTo(xOf(arr.length - 1), yOf(1.0));
ctx.lineTo(xOf(0), yOf(1.0));
ctx.closePath();
ctx.fillStyle = fillSoft;
ctx.fill();
ctx.restore();
}
ctx.save();
ctx.strokeStyle = color;
ctx.lineWidth = width;
if (dash) ctx.setLineDash(dash);
ctx.beginPath();
arr.forEach((v, i) => {
const x = xOf(i), y = yOf(v);
if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
});
ctx.stroke();
ctx.restore();
};
plotCurve(curves.rule_c, colCinnabar, 1.35, null, null);
plotCurve(curves.rule_b, colOchre, 1.35, null, null);
plotCurve(curves.sse, colInk, 1.4, [4, 3], null);
plotCurve(curves.rule_a, colCeladon, 2.25, null, cs.getPropertyValue("--celadon-soft").trim());
ctx.fillStyle = colMuted;
ctx.textAlign = "center";
for (let k = 0; k < 5; k++) {
const idx = Math.round((k / 4) * (dates.length - 1));
ctx.fillText(dates[idx].slice(5), xOf(idx), H - 9);
}
const tip = document.getElementById("equityTooltip");
if (state.hoverEquityIdx !== null && state.hoverEquityIdx >= 0 && state.hoverEquityIdx < dates.length) {
const i = state.hoverEquityIdx;
const cx = xOf(i);
ctx.save();
ctx.strokeStyle = colRuleStrong;
ctx.setLineDash([3, 3]);
ctx.beginPath();
ctx.moveTo(cx, padT);
ctx.lineTo(cx, padT + plotH);
ctx.stroke();
ctx.restore();
const pA = (curves.rule_a[i] - 1) * 100;
const pS = (curves.sse[i] - 1) * 100;
const pB = (curves.rule_b[i] - 1) * 100;
const pC = (curves.rule_c[i] - 1) * 100;
tip.innerHTML = `
<div style="font-weight:700;border-bottom:1px solid var(--rule-hair);margin-bottom:4px;padding-bottom:2px;">${dates[i]} ${dates[i] >= "2026-09-07" ? "(OOS)" : "(IS)"}</div>
<div style="color:var(--celadon);">Rule A 真波段: <strong>${fmtPct(pA)}</strong></div>
<div>上证指数基准: <strong>${fmtPct(pS)}</strong></div>
<div style="color:var(--ochre);">Rule B 下跌中继: ${fmtPct(pB)}</div>
<div style="color:var(--cinnabar);">Rule C 脉冲追高: ${fmtPct(pC)}</div>
`;
tip.classList.add("visible");
const tipLeft = cx > W * 0.56 ? Math.max(12, cx - 210) : Math.min(W - 220, cx + 14);
tip.style.left = `${tipLeft}px`;
} else if (tip) {
tip.classList.remove("visible");
}
}
function renderDialecticSection() {
const auditEl = document.getElementById("auditLedgerList");
const items = TRUTH_AUDIT.filter((a) => state.auditFilter === "all" || a.status === state.auditFilter);
auditEl.innerHTML = items.map((a) => {
const badge = a.status === "valid"
? `<span class="num" style="color:var(--celadon);font-size:0.73rem;">✓ 验证成立</span>`
: `<span class="num" style="color:var(--cinnabar);font-size:0.73rem;">△ 失效 / 修正</span>`;
return `<div class="audit-item">
<div class="audit-item-head"><span>${a.title}</span>${badge}</div>
<div style="color:var(--ink-secondary);">${a.detail}</div>
</div>`;
}).join("");
const riskEl = document.getElementById("riskCalendarList");
riskEl.innerHTML = RISK_CALENDAR.map((r) => `
<div class="audit-item">
<div class="audit-item-head">
<span><span class="num" style="color:var(--cinnabar);margin-right:8px;">${r.date}</span>${r.title}</span>
<span class="new-tag">${r.tag}</span>
</div>
<div style="color:var(--ink-secondary);">
${r.desc} <a href="${r.url}" target="_blank" rel="noopener" class="num" style="font-size:0.74rem;">[${r.src} ↗]</a>
</div>
</div>
`).join("");
}
let currentNeedleX = 237.5;
let targetNeedleXGlobal = 237.5;
let needleRaf = null;
function animateVernierNeedle(targetX) {
targetNeedleXGlobal = targetX;
if (needleRaf) return;
const step = () => {
const diff = targetNeedleXGlobal - currentNeedleX;
if (Math.abs(diff) < 0.25) {
currentNeedleX = targetNeedleXGlobal;
needleRaf = null;
} else {
currentNeedleX += diff * 0.26;
needleRaf = requestAnimationFrame(step);
}
const needleG = document.getElementById("gaugeNeedleGroup");
if (needleG) needleG.setAttribute("transform", `translate(${currentNeedleX.toFixed(2)}, 0)`);
};
needleRaf = requestAnimationFrame(step);
}
function syncSlidingBar(hostId, barId, activeSelector) {
const host = document.getElementById(hostId);
const bar = document.getElementById(barId);
if (!host || !bar) return;
const active = host.querySelector(activeSelector);
if (!active) {
bar.style.width = "0px";
return;
}
bar.style.transform = `translateX(${active.offsetLeft}px)`;
bar.style.width = `${active.offsetWidth}px`;
}
function renderAll() {
const sim = computeSimulatedUniverse();
renderHeroAndVerdict(sim);
renderLedger(sim);
renderDossier(sim);
renderKlineCanvas(sim);
renderBacktestSection();
renderDialecticSection();
requestAnimationFrame(() => {
syncSlidingBar("chapLinksHost", "chapInkBar", ".chap-btn.active");
syncSlidingBar("filterTabsHost", "ledgerInkBar", ".f-tab.active");
});
}
function initSelectors() {
const sel = document.getElementById("atelierSelect");
const opts = [`<option value="000001">000001 · 上证综合指数 (80日W底全景)</option>`];
state.data.watchlist.forEach((s) => {
opts.push(`<option value="${s.code}">${s.code} · ${s.name} (${s.sw_industry})</option>`);
});
sel.innerHTML = opts.join("");
const secSel = document.getElementById("sectorFilter");
const industries = Array.from(new Set(state.data.watchlist.map((s) => s.sw_industry)));
secSel.innerHTML = `<option value="ALL">全部 ${industries.length} 个申万一级行业</option>` +
industries.map((ind) => `<option value="${ind}">${ind}</option>`).join("");
}
function jumpToStock(code, scrollToAtelier = false) {
if (!code) return;
if (code !== "000001") {
state.selectedStockCode = code;
}
state.activeChartCode = code;
state.hoverKlineIdx = null;
const sel = document.getElementById("atelierSelect");
if (sel) sel.value = code;
document.querySelectorAll("#quickTickerBar .ticker-tab").forEach((b) => {
b.classList.toggle("active", b.getAttribute("data-code") === code);
});
renderAll();
if (scrollToAtelier) {
const el = document.getElementById("sec-atelier");
if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}
}
function runCustomDiagnostic() {
const sim = computeSimulatedUniverse();
const code = (document.getElementById("inpCode").value || "000000").trim();
const name = (document.getElementById("inpName").value || "自检标的").trim();
const sector = (document.getElementById("inpSector").value || "自定义板块").trim();
const close = parseFloat(document.getElementById("inpClose").value) || 0;
const ret1 = parseFloat(document.getElementById("inpRet1").value) || 0;
const ma5 = parseFloat(document.getElementById("inpMa5").value) || close;
const ma20 = parseFloat(document.getElementById("inpMa20").value) || close;
const ma50 = parseFloat(document.getElementById("inpMa50").value) || close;
const high20 = Math.max(close, parseFloat(document.getElementById("inpHigh20").value) || close);
const rs20 = parseFloat(document.getElementById("inpRs20").value) || 0;
const pe = parseFloat(document.getElementById("inpPe").value) || 0;
const unlock = document.getElementById("inpUnlock").value === "yes";
if (close <= 0 || ma20 <= 0) {
document.getElementById("customDiagResult").innerHTML = "请输入大于 0 的有效收盘价与均线数值。";
return null;
}
const bias20 = +(((close / ma20) - 1) * 100).toFixed(2);
const dd20 = +(((close / high20) - 1) * 100).toFixed(2);
const mockObj = { name, pe, unlock_freeze: unlock, ma50, ma50_slope5: ma20 >= ma50 ? 0.1 : -0.1, rs20_pct: rs20 };
const gates = buildGates(mockObj, close, ret1, ma5, ma20, bias20, dd20, sim.gateOpen);
const allPass = gates.every((g) => g.pass);
const isRuleC = !unlock && (bias20 >= 22.0 || (close < ma50 && ret1 >= 4.0));
const isRuleB = !unlock && !isRuleC && ma20 < ma50 && close < ma20 && close >= ma5;
const stopPx = Math.max(close * 0.935, 0.98 * ma20);
let verdict = "";
let vColor = "var(--ochre)";
if (unlock || name.includes("ST")) {
verdict = "事件/退市红线冻结（10日内大额解禁或ST，硬性排除出买点池）";
vColor = "var(--cinnabar)";
} else if (allPass) {
verdict = `触发 Rule A 真波段买点（建议次日开盘不涨停分仓介入，总仓上限受大盘 ${sim.posCap} 约束）`;
vColor = "var(--celadon)";
} else if (isRuleC) {
verdict = `触发 Rule C 高危陷阱警报（Bias20=${fmtPct(bias20)} 或空头急拉，严禁追高/抄底）`;
vColor = "var(--cinnabar)";
} else if (isRuleB) {
verdict = "触发 Rule B 下跌中继陷阱（均线空头排列下的弱反抽，极易二次破位）";
vColor = "var(--cinnabar)";
} else {
const failed = gates.filter((g) => !g.pass).map((g) => g.id).join(", ");
verdict = `未达买入条件 · 列入观察或回避（未通过门控：${failed}）`;
}
document.getElementById("customDiagResult").innerHTML = `
<div><strong style="color:${vColor};">${code} ${name} 诊断结论：${verdict}</strong></div>
<div class="num">计算指标：Bias20 = <strong>${fmtPct(bias20)}</strong> · 20日高点回撤 = <strong>${fmtPct(dd20)}</strong> · 参考硬止损 = <strong>${fmtNum(stopPx)} 元</strong></div>
<div>六重门控明细：${gates.map((g) => `${g.pass ? "✓" : "✕"}${g.id}`).join("  ")}</div>
`;
return {
code, name, sector,
sw_industry: sector.split("-")[0],
board: code.startsWith("688") ? "科创板(20%)" : (code.startsWith("300") ? "创业板(20%)" : "主板(10%)"),
is_new_scan: true,
close_1202: close,
close_1207: close,
chg_3d_pct: ret1,
ret1_1207_pct: ret1,
ma5, ma20, ma50,
ma50_slope5: ma20 >= ma50 ? 0.1 : -0.1,
bias20_pct: bias20,
dd20_pct: dd20,
min_dd20_3d_pct: dd20,
rs20_pct: rs20,
rsi14: 50,
pe,
div_yield: 0,
rule_a_1207: allPass,
rule_a_1204: false,
rule_b_1207: isRuleB,
rule_c_1207: isRuleC,
cat: unlock ? "freeze" : (allPass ? "trig" : ((isRuleC || isRuleB || ma20 < ma50) ? "trap" : "watch")),
cat_label: unlock ? "自定义 · 解禁冻结" : (allPass ? "自定义 · Rule A" : (isRuleC ? "自定义 · Rule C陷阱" : "自定义 · 观察")),
priority: 5,
risk: unlock || isRuleC || pe < 0 ? "高风险" : "中风险",
unlock_freeze: unlock,
note: "用户通过个股六维诊断器实时录入并核算之标的。",
src_label: "搜狐证券行情查询",
src_url: `https://q.stock.sohu.com/cn/${code}/lshq.shtml`
};
}
function updateClocks() {
const now = new Date();
try {
const cst = new Intl.DateTimeFormat("zh-CN", {
timeZone: "Asia/Shanghai", hour12: false,
month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
}).format(now);
const est = new Intl.DateTimeFormat("en-US", {
timeZone: "America/New_York", hour12: false,
month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
}).format(now);
document.getElementById("clockCst").textContent = `北京 ${cst}`;
document.getElementById("clockEst").textContent = `美东 ${est}`;
} catch (e) {}
}
function bindEvents() {
const syncToggleLabels = () => {
const th = document.documentElement.getAttribute("data-theme");
document.getElementById("themeLabel").textContent = th === "ink" ? "典藏纸本" : "夜读墨本";
const pol = document.documentElement.getAttribute("data-polarity");
document.getElementById("polarityLabel").textContent = pol === "intl" ? "绿涨红跌" : "红涨绿跌";
};
syncToggleLabels();
document.getElementById("btnTheme").addEventListener("click", () => {
const cur = document.documentElement.getAttribute("data-theme");
document.documentElement.setAttribute("data-theme", cur === "ink" ? "paper" : "ink");
syncToggleLabels();
savePrefs();
renderAll();
});
document.getElementById("btnPolarity").addEventListener("click", () => {
const cur = document.documentElement.getAttribute("data-polarity");
document.documentElement.setAttribute("data-polarity", cur === "intl" ? "cn" : "intl");
syncToggleLabels();
savePrefs();
renderAll();
showToast(cur === "intl" ? "已切换为 A 股传统配色：红涨绿跌" : "已切换为国际配色：绿涨红跌");
});
document.getElementById("btnLivePoll").addEventListener("click", async () => {
const dot = document.getElementById("pollDot");
const lbl = document.getElementById("pollBtnLabel");
dot.classList.add("polling");
lbl.textContent = "实时轮询: 请求中...";
try {
const ctrl = new AbortController();
const tid = setTimeout(() => ctrl.abort(), 3200);
const resp = await fetch("https://qt.gtimg.cn/q=s_sh000001", { signal: ctrl.signal });
clearTimeout(tid);
if (!resp.ok) throw new Error("HTTP " + resp.status);
lbl.textContent = "实时轮询: 已同步";
showToast("公开接口连通成功；当前盘后保持 2026-12-07 收盘核验快照。");
} catch (err) {
lbl.textContent = "实时轮询: 离线基线";
showToast("预览沙箱受跨域限制，已平稳回退至 2026-12-07 完整核验收盘序列（支持手动导入 CSV/JSON）。");
} finally {
setTimeout(() => dot.classList.remove("polling"), 900);
}
});
document.getElementById("btnExportJson").addEventListener("click", () => {
const sim = computeSimulatedUniverse();
const payload = {
exported_at: new Date().toISOString(),
as_of: state.data.as_of,
shock_pct: state.shockPct,
sse_simulated: sim.simSseClose,
regime: sim.regimeText,
rule_a_triggered: sim.stocks.filter((s) => s.sim_cat === "trig").map((s) => ({
code: s.code, name: s.name, close: s.sim_close, bias20: s.sim_bias20
})),
watchlist: sim.stocks
};
const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
const url = URL.createObjectURL(blob);
const a = document.createElement("a");
a.href = url;
a.download = `lanshu_ashare_wave_${state.data.as_of}.json`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
showToast("已导出 34 股波段快照 JSON 文件。");
});
document.getElementById("btnCopyBrief").addEventListener("click", () => {
const sim = computeSimulatedUniverse();
const trigs = sim.stocks.filter((s) => s.sim_cat === "trig").map((s) => `${s.name}(${s.code} ${fmtNum(s.sim_close)})`).join("、") || "无（空仓防御）";
const traps = sim.stocks.filter((s) => s.sim_rule_c).map((s) => `${s.name}(Bias ${fmtPct(s.sim_bias20,1)})`).join("、");
const text = `【澜枢·A股波段盯盘简报 2026-12-07】上证 ${fmtComma(sim.simSseClose)} (${fmtPct(sim.simSseRet1)})，${sim.regimeText}，${sim.bufferText}，建议总仓位 ${sim.posCap}。19行业34股扫描：Rule A右侧达标(${trigs})；Rule C实时拦截高危陷阱(${traps})。W底左脚证伪线 3,455.04，颈线 3,674.49。`;
const fallbackCopy = () => {
const ta = document.createElement("textarea");
ta.value = text;
ta.style.position = "fixed";
ta.style.opacity = "0";
document.body.appendChild(ta);
ta.select();
try { document.execCommand("copy"); } catch (e) {}
document.body.removeChild(ta);
};
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(text).then(() => showToast("盯盘简报已复制至剪贴板。")).catch(() => {
fallbackCopy();
showToast("盯盘简报已复制至剪贴板。");
});
} else {
fallbackCopy();
showToast("盯盘简报已复制至剪贴板。");
}
});
document.getElementById("btnRestoreBase").addEventListener("click", () => {
state.data = JSON.parse(JSON.stringify(BASELINE));
state.shockPct = 0.0;
document.getElementById("simSlider").value = "0.0";
document.querySelectorAll(".vernier-presets .preset-stop[data-shock]").forEach((b) => {
b.classList.toggle("active", parseFloat(b.getAttribute("data-shock")) === 0);
});
initSelectors();
renderAll();
showToast("已恢复 2026-12-07 原始 34 股核验基线数据。");
});
const slider = document.getElementById("simSlider");
slider.addEventListener("input", () => {
state.shockPct = parseFloat(slider.value) || 0;
document.querySelectorAll(".vernier-presets .preset-stop[data-shock]").forEach((b) => {
b.classList.toggle("active", Math.abs(parseFloat(b.getAttribute("data-shock")) - state.shockPct) < 0.05);
});
renderAll();
});
document.querySelectorAll(".vernier-presets .preset-stop[data-shock]").forEach((btn) => {
btn.addEventListener("click", () => {
const v = parseFloat(btn.getAttribute("data-shock")) || 0;
state.shockPct = v;
slider.value = v.toFixed(1);
document.querySelectorAll(".vernier-presets .preset-stop[data-shock]").forEach((b) => b.classList.remove("active"));
btn.classList.add("active");
renderAll();
});
});
document.getElementById("folioRuleAList").addEventListener("click", (e) => {
const li = e.target.closest("[data-jump]");
if (li) jumpToStock(li.getAttribute("data-jump"), true);
});
document.getElementById("folioRuleCList").addEventListener("click", (e) => {
const li = e.target.closest("[data-jump]");
if (li) jumpToStock(li.getAttribute("data-jump"), true);
});
document.getElementById("quickTickerBar").addEventListener("click", (e) => {
const btn = e.target.closest(".ticker-tab");
if (!btn) return;
jumpToStock(btn.getAttribute("data-code"), false);
});
document.getElementById("atelierSelect").addEventListener("change", (e) => {
jumpToStock(e.target.value, false);
});
document.querySelectorAll("[data-tf]").forEach((btn) => {
btn.addEventListener("click", () => {
state.timeframe = parseInt(btn.getAttribute("data-tf"), 10) || 80;
state.hoverKlineIdx = null;
document.querySelectorAll("[data-tf]").forEach((b) => b.classList.toggle("active", b === btn));
renderKlineCanvas(computeSimulatedUniverse());
});
});
document.querySelectorAll("[data-style]").forEach((btn) => {
btn.addEventListener("click", () => {
state.chartStyle = btn.getAttribute("data-style");
document.querySelectorAll("[data-style]").forEach((b) => b.classList.toggle("active", b === btn));
renderKlineCanvas(computeSimulatedUniverse());
});
});
document.getElementById("btnToggleMA").addEventListener("click", function() {
state.showMA = !state.showMA;
this.classList.toggle("on", state.showMA);
renderKlineCanvas(computeSimulatedUniverse());
});
document.getElementById("btnToggleW").addEventListener("click", function() {
state.showW = !state.showW;
this.classList.toggle("on", state.showW);
renderKlineCanvas(computeSimulatedUniverse());
});
document.getElementById("btnToggleVol").addEventListener("click", function() {
state.showVol = !state.showVol;
this.classList.toggle("on", state.showVol);
renderKlineCanvas(computeSimulatedUniverse());
});
const kCanvas = document.getElementById("klineCanvas");
const handleKlineMove = (clientX) => {
const sim = computeSimulatedUniverse();
const series = getActiveSeries(sim);
const rect = kCanvas.getBoundingClientRect();
const padL = 16, padR = 68;
const plotW = rect.width - padL - padR;
const relX = clientX - rect.left - padL;
if (relX < 0 || relX > plotW || !series.bars.length) {
state.hoverKlineIdx = null;
} else {
const idx = Math.min(series.bars.length - 1, Math.max(0, Math.floor((relX / plotW) * series.bars.length)));
state.hoverKlineIdx = idx;
}
renderKlineCanvas(sim);
};
kCanvas.addEventListener("mousemove", (e) => handleKlineMove(e.clientX));
kCanvas.addEventListener("touchmove", (e) => {
if (e.touches && e.touches[0]) handleKlineMove(e.touches[0].clientX);
}, { passive: true });
kCanvas.addEventListener("mouseleave", () => {
state.hoverKlineIdx = null;
renderKlineCanvas(computeSimulatedUniverse());
});
const eCanvas = document.getElementById("equityCanvas");
const handleEqMove = (clientX) => {
const dates = state.data.backtest_34.equity_dates;
const rect = eCanvas.getBoundingClientRect();
const padL = 16, padR = 58;
const plotW = rect.width - padL - padR;
const relX = clientX - rect.left - padL;
if (relX < 0 || relX > plotW || !dates.length) {
state.hoverEquityIdx = null;
} else {
state.hoverEquityIdx = Math.min(dates.length - 1, Math.max(0, Math.round((relX / plotW) * (dates.length - 1))));
}
drawEquityCanvas();
};
eCanvas.addEventListener("mousemove", (e) => handleEqMove(e.clientX));
eCanvas.addEventListener("touchmove", (e) => {
if (e.touches && e.touches[0]) handleEqMove(e.touches[0].clientX);
}, { passive: true });
eCanvas.addEventListener("mouseleave", () => {
state.hoverEquityIdx = null;
drawEquityCanvas();
});
document.querySelectorAll(".f-tab").forEach((tab) => {
tab.addEventListener("click", () => {
state.ledgerFilter = tab.getAttribute("data-filter");
document.querySelectorAll(".f-tab").forEach((t) => t.classList.toggle("active", t === tab));
renderLedger(computeSimulatedUniverse());
syncSlidingBar("filterTabsHost", "ledgerInkBar", ".f-tab.active");
});
});
document.getElementById("searchStock").addEventListener("input", (e) => {
state.searchQuery = e.target.value.trim();
renderLedger(computeSimulatedUniverse());
});
document.getElementById("sectorFilter").addEventListener("change", (e) => {
state.sectorFilter = e.target.value;
renderLedger(computeSimulatedUniverse());
});
document.getElementById("sortStock").addEventListener("change", (e) => {
state.sortBy = e.target.value;
renderLedger(computeSimulatedUniverse());
});
document.getElementById("watchlistBody").addEventListener("click", (e) => {
const starBtn = e.target.closest("[data-star]");
if (starBtn) {
e.stopPropagation();
const c = starBtn.getAttribute("data-star");
if (state.stars.has(c)) state.stars.delete(c);
else state.stars.add(c);
savePrefs();
renderLedger(computeSimulatedUniverse());
return;
}
const tr = e.target.closest("tr[data-code]");
if (tr) {
const c = tr.getAttribute("data-code");
state.selectedStockCode = c;
const sim = computeSimulatedUniverse();
renderLedger(sim);
renderDossier(sim);
}
});
document.getElementById("btnProjectStock").addEventListener("click", () => {
jumpToStock(state.selectedStockCode, true);
});
document.getElementById("btLayerTabs").addEventListener("click", (e) => {
const btn = e.target.closest("[data-btlayer]");
if (!btn) return;
state.btLayer = btn.getAttribute("data-btlayer");
document.querySelectorAll("#btLayerTabs .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
renderBacktestSection();
});
document.getElementById("tradeFilterTabs").addEventListener("click", (e) => {
const btn = e.target.closest("[data-tfilter]");
if (!btn) return;
state.tradeFilter = btn.getAttribute("data-tfilter");
document.querySelectorAll("#tradeFilterTabs .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
renderBacktestSection();
});
document.getElementById("tradesLedgerBody").addEventListener("click", (e) => {
const tr = e.target.closest("tr[data-jump]");
if (tr) jumpToStock(tr.getAttribute("data-jump"), true);
});
document.getElementById("auditFilterTabs").addEventListener("click", (e) => {
const btn = e.target.closest("[data-afilter]");
if (!btn) return;
state.auditFilter = btn.getAttribute("data-afilter");
document.querySelectorAll("#auditFilterTabs .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
renderDialecticSection();
});
const modalCustom = document.getElementById("modalCustom");
document.getElementById("btnOpenCustom").addEventListener("click", () => {
modalCustom.classList.add("open");
runCustomDiagnostic();
});
document.getElementById("btnCloseCustom").addEventListener("click", () => modalCustom.classList.remove("open"));
modalCustom.addEventListener("click", (e) => { if (e.target === modalCustom) modalCustom.classList.remove("open"); });
document.querySelectorAll("[data-cpreset]").forEach((btn) => {
btn.addEventListener("click", () => {
const key = btn.getAttribute("data-cpreset");
if (key === "688795") {
document.getElementById("inpCode").value = "688795";
document.getElementById("inpName").value = "摩尔线程";
document.getElementById("inpSector").value = "电子-GPU芯片";
document.getElementById("inpClose").value = "285.05";
document.getElementById("inpRet1").value = "4.58";
document.getElementById("inpMa5").value = "294.60";
document.getElementById("inpMa20").value = "301.20";
document.getElementById("inpMa50").value = "296.50";
document.getElementById("inpHigh20").value = "322.99";
document.getElementById("inpRs20").value = "-4.80";
document.getElementById("inpPe").value = "-48.5";
document.getElementById("inpUnlock").value = "yes";
} else {
const found = state.data.watchlist.find((x) => x.code === key);
if (found) {
const h20 = +(found.close_1207 / (1 + found.dd20_pct / 100)).toFixed(2);
document.getElementById("inpCode").value = found.code;
document.getElementById("inpName").value = found.name;
document.getElementById("inpSector").value = found.sector;
document.getElementById("inpClose").value = found.close_1207;
document.getElementById("inpRet1").value = found.ret1_1207_pct;
document.getElementById("inpMa5").value = found.ma5;
document.getElementById("inpMa20").value = found.ma20;
document.getElementById("inpMa50").value = found.ma50;
document.getElementById("inpHigh20").value = h20;
document.getElementById("inpRs20").value = found.rs20_pct;
document.getElementById("inpPe").value = found.pe;
document.getElementById("inpUnlock").value = found.unlock_freeze ? "yes" : "no";
}
}
runCustomDiagnostic();
});
});
document.getElementById("btnRunDiag").addEventListener("click", runCustomDiagnostic);
document.getElementById("btnAppendCustom").addEventListener("click", () => {
const item = runCustomDiagnostic();
if (!item) return;
const idx = state.data.watchlist.findIndex((x) => x.code === item.code);
if (idx >= 0) {
state.data.watchlist[idx] = Object.assign({}, state.data.watchlist[idx], item);
} else {
state.data.watchlist.unshift(item);
state.data.stock_bars[item.code] = Array.from({ length: 25 }, (_, k) => ({
d: `2026-11-${String((k % 28) + 1).padStart(2, "0")}`,
o: +(item.ma20 * (0.98 + k * 0.001)).toFixed(2),
h: +(Math.max(item.close_1207, item.ma20) * 1.01).toFixed(2),
l: +(Math.min(item.close_1207, item.ma20) * 0.98).toFixed(2),
c: k === 24 ? item.close_1207 : +(item.ma20 + (item.close_1207 - item.ma20) * (k / 24)).toFixed(2),
v: 100000,
ma5: item.ma5,
ma20: item.ma20,
ma50: item.ma50
}));
}
state.selectedStockCode = item.code;
initSelectors();
renderAll();
modalCustom.classList.remove("open");
showToast(`已将 ${item.code} ${item.name} 更新至波段总账并选中。`);
});
const modalImport = document.getElementById("modalImport");
document.getElementById("btnImportOpen").addEventListener("click", () => modalImport.classList.add("open"));
document.getElementById("btnCloseImport").addEventListener("click", () => modalImport.classList.remove("open"));
modalImport.addEventListener("click", (e) => { if (e.target === modalImport) modalImport.classList.remove("open"); });
document.getElementById("btnApplyImport").addEventListener("click", () => {
const rawTxt = document.getElementById("importTextarea").value.trim();
if (!rawTxt) {
showToast("请先粘贴 CSV 行或 JSON 快照内容。");
return;
}
let updatedCount = 0;
if (rawTxt.startsWith("{")) {
try {
const parsed = JSON.parse(rawTxt);
if (Array.isArray(parsed.watchlist)) {
parsed.watchlist.forEach((u) => {
const target = state.data.watchlist.find((x) => x.code === u.code);
if (target && typeof u.close_1207 === "number") {
target.close_1207 = u.close_1207;
if (typeof u.ret1_1207_pct === "number") target.ret1_1207_pct = u.ret1_1207_pct;
target.bias20_pct = +(((target.close_1207 / target.ma20) - 1) * 100).toFixed(2);
updatedCount++;
}
});
}
} catch (err) {
showToast("JSON 解析失败，请核对格式。");
return;
}
} else {
rawTxt.split(/\r?\n/).forEach((line) => {
const parts = line.split(/[,\t]/).map((s) => s.trim());
if (parts.length >= 2) {
const code = parts[0];
const px = parseFloat(parts[1]);
const ret = parts.length >= 3 ? parseFloat(parts[2]) : null;
const target = state.data.watchlist.find((x) => x.code === code);
if (target && !Number.isNaN(px) && px > 0) {
const oldPx = target.close_1207;
target.close_1207 = px;
target.ret1_1207_pct = (ret !== null && !Number.isNaN(ret)) ? ret : +(((px / oldPx) - 1) * 100).toFixed(2);
target.ma5 = +(target.ma5 + (px - oldPx) / 5).toFixed(2);
target.ma20 = +(target.ma20 + (px - oldPx) / 20).toFixed(2);
target.bias20_pct = +(((px / target.ma20) - 1) * 100).toFixed(2);
const bars = state.data.stock_bars[code];
if (bars && bars.length) {
bars[bars.length - 1].c = px;
bars[bars.length - 1].h = Math.max(bars[bars.length - 1].h, px);
bars[bars.length - 1].l = Math.min(bars[bars.length - 1].l, px);
}
updatedCount++;
}
}
});
}
modalImport.classList.remove("open");
if (updatedCount > 0) {
document.getElementById("feedBadge").textContent = `数据源：用户导入更新 (${updatedCount}只重算)`;
renderAll();
showToast(`成功更新 ${updatedCount} 只标的收盘价并重算全部六维门控！`);
} else {
showToast("未匹配到有效股票代码，请使用 6 位代码如 688981,130.60,2.61");
}
});
const chapBtns = Array.from(document.querySelectorAll(".chap-btn"));
const chapIds = ["sec-hero", "sec-atelier", "sec-ledger", "sec-backtest", "sec-dialectic"];
window.addEventListener("scroll", () => {
let current = chapIds[0];
chapIds.forEach((id) => {
const el = document.getElementById(id);
if (el && el.getBoundingClientRect().top <= 130) current = id;
});
chapBtns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-chap") === current));
syncSlidingBar("chapLinksHost", "chapInkBar", ".chap-btn.active");
}, { passive: true });
window.addEventListener("keydown", (e) => {
const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
if (e.key === "Escape") {
modalCustom.classList.remove("open");
modalImport.classList.remove("open");
return;
}
if (tag === "input" || tag === "textarea" || tag === "select") return;
if (e.key === "/") {
e.preventDefault();
const s = document.getElementById("searchStock");
if (s) { s.focus(); s.scrollIntoView({ behavior: "smooth", block: "center" }); }
} else if (e.key === "w" || e.key === "W") {
document.getElementById("btnToggleW").click();
} else if (e.key === "r" || e.key === "R") {
document.getElementById("btnResetSim").click();
} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
e.preventDefault();
const list = state.data.watchlist.map((x) => x.code);
const curIdx = list.indexOf(state.selectedStockCode);
const nextIdx = e.key === "ArrowDown"
? (curIdx + 1) % list.length
: (curIdx - 1 + list.length) % list.length;
jumpToStock(list[nextIdx], false);
}
});
let resizeRaf = null;
window.addEventListener("resize", () => {
if (resizeRaf) cancelAnimationFrame(resizeRaf);
resizeRaf = requestAnimationFrame(() => {
renderKlineCanvas(computeSimulatedUniverse());
drawEquityCanvas();
syncSlidingBar("chapLinksHost", "chapInkBar", ".chap-btn.active");
syncSlidingBar("filterTabsHost", "ledgerInkBar", ".f-tab.active");
});
});
}
function boot() {
initSelectors();
bindEvents();
updateClocks();
setInterval(updateClocks, 1000);
renderAll();
}
if (document.readyState === "loading") {
document.addEventListener("DOMContentLoaded", boot);
} else {
boot();
}
