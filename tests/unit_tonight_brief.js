#!/usr/bin/env node
"use strict";
/* U7 · 今晚简报：视图模型（tonight_brief.js）和版式（brief_view.js）。
 * 行情：tests/fixtures/live_20261210.json 的真实腾讯报文；日线：tests/fixtures/kline_20261210.json 的真实前复权日线。
 * 持仓是测试假设（与 tests/e2e/brief_scenario.js 同一组）：688203 原 8,000 股卖出 5,000 股剩 3,000 股；000034 600 股。
 * 账户口径（summary）在这里是手写的桩，只验证简报怎么摆；真实口径由 e2e 对着 GuanChaoV10 核对。 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const feed = require("./helpers/load_feed.js")();
const ROOT = path.join(__dirname, "..");
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/live_20261210.json"), "utf8"));
const KL = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/kline_20261210.json"), "utf8")).bars;
const GLOBAL_OLD = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/global_20261210.json"), "utf8")).payload; // 线上 v4.1.0 的真实应答：有涨跌数字，没有行情时间
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const NOW = Date.parse("2026-12-10T21:30:00+08:00");
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考|择机|适当/;
const Q = (sym) => feed.parseTencentQuote(sym, FIX.quotes[sym]);
const lot = (ts, type, shares, priceCents) => ({ ts, type, shares, priceCents, totalCents: shares * priceCents });
const holding = (code, name, shares, cost, lots, extra) => Object.assign({ code, name, pod: "SWING", shares, totalShares: shares, availableShares: shares, lockedBuyShares: 0, cost, bareAvgYuan: cost, lots: lots || [] }, extra || {});
const RUNNER = holding("688203", "海正生材", 3000, 17.28, [lot("2026-11-18 10:02", "ANCHOR", 8000, 1728), lot("2026-12-10 10:40", "SELL", 5000, 2074)]);
const BROKEN = holding("000034", "神州数码", 600, 25.2, [lot("2026-12-03 10:15", "ANCHOR", 600, 2520)]);
const SUMMARY = {
  accountId: "lanshu-master", label: "主理人", configured: true, mode: "STAR_FLOOR", principalYuan: 510000, floorYuan: 500000, worstCaseYuan: 508828, cushionYuan: 8828, pierced: false,
  budgetYuan: 16000, usedYuan: 1172, remainingYuan: 14828, stateLabel: "正常 · 开仓规模 100%", canOpenNew: true, starPermitted: false, star: { daysRecorded: 0, windowDays: 20, qualified: false, avgYuan: null },
  moneyEtfYuan: 0, moneyEtfLines: [], clock: { bj: "21:30", et: "08:30", etAbbr: "EST", etDst: false }, orders: { total: 8, ready: 3 }, crisis: { status: "UNKNOWN", title: "", headline: "" }, contracts: {},
};
const freshGlobal = () => {
  const iso = (h) => new Date(NOW - h * 3600000).toISOString();
  return { ok: true, source: "eastmoney", items: [
    { key: "SOX", name: "费城半导体", chgPct: -2.4, asOf: iso(16), chgBasis: "prev_daily_close" },
    { key: "SKHYNIX", name: "SK海力士", chgPct: -3.1, asOf: iso(7), chgBasis: "prev_daily_close" },
    { key: "SAMSUNG", name: "三星电子", chgPct: -1.8, asOf: iso(7), chgBasis: "prev_daily_close" },
    { key: "KOSPI", name: "韩国KOSPI", chgPct: -1.5, asOf: iso(7), chgBasis: "prev_daily_close" },
  ] };
};
function mkPage(opts) {
  const o = opts || {};
  const calls = [];
  const state = {
    data: { stock_bars: Object.assign({ "688203": KL.sh688203, "000034": KL.sz000034, "688008": KL.sh688008 }, o.bars || {}), as_of_date: "2026-12-10" },
    holdings: o.holdings || [],
    liveQuotes: Object.assign({ "688203": Q("sh688203"), "000034": Q("sz000034"), "688008": Q("sh688008") }, o.quotes || {}),
    stars: new Set(o.stars || []),
    activeView: "viewBrief",
  };
  const panel = { innerHTML: "", scrollTop: 0, classList: { contains: () => true }, querySelectorAll: () => [], addEventListener() {} };
  const sandbox = {
    console,
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } },
    setInterval() { return 0; },
    document: { readyState: "complete", addEventListener() {}, getElementById: (id) => (id === "viewBrief" ? panel : null) },
    location: { origin: "https://edge.test", protocol: "https:", hostname: "edge.test" },
    fetch: async (u) => {
      const url = String(u);
      const m = url.match(/\/api\/kline\?code=([a-z]{2}\d{6})/);
      if (m && KL[m[1]] && !o.radarDown) return { ok: true, status: 200, json: async () => ({ ok: true, bars: KL[m[1]] }) };
      if (/\/api\/global/.test(url) && o.global) return { ok: true, status: 200, json: async () => o.global };
      return { ok: false, status: 502, json: async () => ({ ok: false }) };
    },
    LanShuApp: {
      getState: () => state,
      getSim: () => ({ stocks: o.pool || [] }),
      switchView: (v) => calls.push("view:" + v),
      resolveAndOpen: (c) => calls.push("open:" + c),
      rerender() {},
    },
    GuanChaoV10: { summary: () => (o.summary === undefined ? SUMMARY : o.summary), getState: () => ({ profile: { id: "p" } }) },
    GuanChaoAccountOS: { isPermitted: (_p, code) => (o.permit ? o.permit(code) : true) },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  ["assets/swing_quant_engine.js", "assets/decision_kernel.js", "assets/tonight_brief.js", "assets/brief_view.js"].forEach((rel) => vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), sandbox, { filename: rel }));
  const B = sandbox.GuanChaoBrief;
  return { B, G: sandbox.GuanChaoKernel, state, calls, panel, html: () => (B.refresh(true), panel.innerHTML) };
}
const settle = () => new Promise((r) => setTimeout(r, 30));
const section = (html, id) => {
  const i = html.indexOf('id="' + id + '"');
  if (i < 0) return "";
  const j = html.indexOf("</section>", i);
  return html.slice(i, j);
};
const articleOf = (html, code) => {
  const i = html.indexOf('id="gbCard-' + code + '"');
  if (i < 0) return "";
  return html.slice(i, html.indexOf("</article>", i));
};
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/g, " ");

(async () => {
  // ---- 1. 视图模型：每只持仓一张剧本卡，价位全部来自内核的同一次决策 ----
  const pg = mkPage({ holdings: [RUNNER, BROKEN], stars: ["688203", "000034", "688008"], global: freshGlobal() });
  pg.B.refresh(true);
  await settle(); // 雷达日线和外盘是异步取的
  const m = pg.B.build();
  ok(m && m.holdings.length === 2 && m.holdings[0].code === "688203" && m.holdings[1].code === "000034", "one card per holding, in ledger order");
  const run = m.holdings[0];
  const d = pg.G.decisionFor({ code: "688203", name: "海正生材", px: Q("sh688203").price, ret1: Q("sh688203").pct }, RUNNER);
  const pb = pg.G.core.playbook(d);
  ok(run.tag === "RUNNER" && run.status === "OK" && run.title === pb.title && JSON.stringify(run.lines) === JSON.stringify(pb.lines) && run.invalidation === pb.invalidation, "the card carries the kernel playbook verbatim (no second computation)");
  ok(run.stop === d.levels.stop && run.stopText === pg.G.core.fmtPx(d.levels.stop, "688203", "海正生材"), "stop on the card is the kernel stop");
  ok(run.lines.length >= 2 && run.lines.every((l) => /\d/.test(l.when) && l.then && /^(OPEN30|INTRADAY|CLOSE)$/.test(l.slot)), "every If-Then line names a number and a time slot");
  ok(run.held && run.shares === 3000 && run.costText === "17.28" && Math.abs(run.pnlPct - ((run.px - 17.28) / 17.28) * 100) < 1e-9 && run.life && Math.round(run.life.soldFractionPct) === 63, "position facts: 3,000 股, cost 17.28, 63% of the round already sold");
  ok(Array.isArray(run.spark) && run.spark.length === 30 && run.spark[29] === 20.74, "sparkline is the last 30 real closes");
  const brk = m.holdings[1];
  ok(brk.tag === "BROKEN" && brk.event && brk.event.state === "BROKEN" && /25\.98/.test(brk.lines[0].when), "000034: broken board, first line is the reclaim-VWAP test at 25.98");
  // 今晚要做的事 = 每只波段持仓剧本里第一条要动手的线
  ok(m.todo.length === 2 && m.todo.every((t, i) => {
    const c = m.holdings[i];
    const first = c.lines.filter((l) => l.kind === "sell" || l.kind === "exit")[0];
    return t.code === c.code && t.text === first.when + " → " + first.then && t.slot === first.slot && t.kind === first.kind;
  }), "todo = the first sell/exit line of each swing holding, with its slot");
  // 观察名单：自选里没持有的
  ok(m.watch.length === 1 && m.watch[0].code === "688008" && m.watch[0].held === false && m.watch[0].shares === 0, "watch = starred but not held");
  // 钟点：冬令时北京 09:30 = 美东前一晚 20:30
  ok(m.slots.OPEN30.et === "20:30–21:00" && m.slots.CLOSE.et === "01:50–02:00" && m.slots.INTRADAY.et === "20:30–02:00" && m.at.bj === "21:30" && m.at.etAbbr === "EST", "session slots are shown in US Eastern (EST: −13h)");
  ok(pg.B.etRange("09:30–10:00", true) === "21:30–22:00" && pg.B.etRange("14:50–15:00", true) === "02:50–03:00", "EDT: −12h");
  // 外盘与雷达
  ok(m.lead.status === "OK" && m.lead.bias === "HEADWIND" && m.lead.script.length > 0 && m.radar.length === 2 && m.radar[0].code === "588200" && m.radar[1].code === "512480" && m.radar.every((r) => r.squeeze.state !== "UNVERIFIED"), "lead and squeeze radar come from the kernel adapter");
  ok(m.divergences.length >= 1 && m.divergences.every((x) => x.event && x.news), "news-vs-tape rows only for codes that touched a limit today");

  // ---- 2. 版式：三块先行信号 + 保级线 + 剧本，全部可点 ----
  const html = pg.html();
  ["gbLead", "gbRadar", "gbNewsTape", "gbFloor"].forEach((id) => ok(html.indexOf('id="' + id + '"') > 0, "section #" + id + " is rendered"));
  ok(/今晚要盯 2 条线/.test(html) && html.indexOf("gb-todo") < html.indexOf("持仓剧本"), "headline counts the lines to act on; todo comes before the cards");
  const art = articleOf(html, "688203");
  ok(art && run.lines.every((l) => art.indexOf(pg.B.ui.esc(l.when)) > 0 && art.indexOf(pg.B.ui.esc(l.then)) > 0) && art.indexOf(pg.B.ui.esc(run.invalidation)) > 0 && /认错线/.test(art), "the article prints every line and the invalidation level verbatim");
  ok(/美东 20:30–21:00/.test(art) && /美东 01:50–02:00/.test(art), "each line is tagged with its US Eastern time");
  ok(/data-gb-jump="688203"/.test(html) && /data-gb-jump="000034"/.test(html) && /data-gb-jump="688008"/.test(html) && /data-gb-jump="588200"/.test(html) && /data-gb-jump="512480"/.test(html), "every ticker / ETF on the page is a 1-click jump to its chart");
  const index = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const v10src = fs.readFileSync(path.join(ROOT, "assets/v10_controller.js"), "utf8");
  const views = Array.from(html.matchAll(/data-gb-view="([^"]+)"/g)).map((x) => x[1]);
  const anchors = Array.from(html.matchAll(/data-gb-anchor="([^"]+)"/g)).map((x) => x[1]);
  ok(views.length >= 6 && views.every((v) => index.indexOf('id="' + v + '"') > 0), "every drawer link targets a panel that exists: " + Array.from(new Set(views)).join(","));
  ok(["viewV10", "viewStress", "viewMacroAuction", "viewThemes", "viewNews"].every((v) => views.includes(v)), "account & pods, stress replay, cross-market, themes, news are all one click away");
  ok(anchors.length >= 2 && anchors.every((a) => index.indexOf('id="' + a + '"') > 0 || v10src.indexOf('id="' + a + '"') > 0 || v10src.indexOf(a) > 0), "anchors (order sheet, pods) exist in the V10 workbench");
  const floor = section(html, "gbFloor");
  ok(/500,000/.test(floor) && /8,828/.test(floor) && /16,000/.test(floor) && /1,172/.test(floor) && (floor.match(/gb-meter-fill/g) || []).length === 2, "STAR floor bar and risk-budget bar show the account numbers");
  ok(/科创板权限未开/.test(floor) && /588200/.test(floor) && /3 行就绪/.test(floor), "no STAR access → steer to the ETFs; order sheet link shows ready rows");
  ok(/style="width:88\.3%"/.test(floor), "floor bar = cushion ÷ (principal − floor) = 8,828 ÷ 10,000");
  ok(!BANNED.test(text(html)), "no fence-sitting clichés anywhere on the page");
  ok(!/font-size:\s*(\d|1[01])(\.\d+)?px/.test(html), "no inline font under 12px");

  // ---- 3. 一次点击直达图表 ----
  pg.B.jump("588200");
  ok(pg.calls.join("|") === "view:viewChart|open:588200", "jump = switch to the chart, then open the code (got " + pg.calls.join("|") + ")");

  // ---- 4. 外盘核不了：不报数、不给方向 ----
  const old = mkPage({ holdings: [RUNNER], global: GLOBAL_OLD });
  old.B.refresh(true);
  await settle();
  const leadOld = section(old.html(), "gbLead");
  ok(old.B.build().lead.legs.filter((l) => l.chgPct !== null && !l.used).length >= 2, "precondition: the legacy payload does carry numbers, they are just unusable");
  ok(old.B.build().lead.status === "UNVERIFIED" && /未核验/.test(leadOld) && !/[+−-]\d+\.\d%/.test(text(leadOld)) && (leadOld.match(/>--</g) || []).length === 6 && !/width:[1-9]/.test(leadOld), "legacy payload without quote times → four chip legs + NDX / VIX all show --, empty bars, no direction");
  const down = mkPage({ holdings: [RUNNER], radarDown: true });
  down.B.refresh(true);
  await settle();
  const radarDown = section(down.html(), "gbRadar");
  ok(down.B.build().radar.every((r) => r.squeeze.state === "UNVERIFIED") && (radarDown.match(/未核验/g) || []).length >= 2 && !/拥挤度 <b/.test(radarDown), "radar bars unavailable → 未核验, no gauge invented");

  // ---- 5. 日线不够：不给价位 ----
  const thin = mkPage({ holdings: [holding("301999", "新股样本", 500, 30)], bars: { "301999": KL.sz000034.slice(-10) }, quotes: { "301999": Object.assign({}, Q("sz000034"), { code: "301999" }) }, summary: null });
  const tm = thin.B.build();
  const thinHtml = thin.html();
  ok(tm.holdings[0].status !== "OK" && tm.holdings[0].stop === null && tm.holdings[0].stopText === "未核验" && tm.todo.length === 1 && tm.todo[0].kind === "unverified", "under 21 closed bars → the card is UNVERIFIED and says so in the todo");
  ok(/价位未核验/.test(articleOf(thinHtml, "301999")) && !/认错线/.test(articleOf(thinHtml, "301999")) && /1 只价位未核验/.test(thinHtml), "no levels are printed for an unverified card");
  ok(/没有设置本金与保级线/.test(section(thinHtml, "gbFloor")) && !/gb-meter-fill/.test(section(thinHtml, "gbFloor")), "ledger without a principal → no floor bar is drawn");

  // ---- 6. 价值舱：不走波段剧本，不进「今晚要动手」 ----
  const val = mkPage({ holdings: [RUNNER, holding("000034", "神州数码", 600, 25.2, [], { pod: "VALUE_CRISIS" })], summary: Object.assign({}, SUMMARY, { contracts: { "000034": { thesis: "t", falsifiers: ["连续两季经营现金流为负"] } } }) });
  const vmod = val.B.build();
  const vart = articleOf(val.html(), "000034");
  ok(vmod.holdings[1].pod === "VALUE_CRISIS" && vmod.holdings[1].value && vmod.holdings[1].value.locked === true && vmod.todo.length === 1 && vmod.todo[0].code === "688203", "value-pod holding carries its contract and stays out of the swing todo");
  ok(/价值舱 · 不设价格止损/.test(vart) && /连续两季经营现金流为负/.test(vart) && !/认错线/.test(vart) && /data-gb-view="viewV10"/.test(vart), "value card shows falsifiers, not a price stop, and links to the contract");
  const unlocked = mkPage({ holdings: [holding("000034", "神州数码", 600, 25.2, [], { pod: "VALUE_CRISIS" })] });
  ok(/还没有锁定契约卡/.test(articleOf(unlocked.html(), "000034")), "value pod without a locked contract says so instead of implying a thesis");

  // ---- 7. 权限：科创板没开，只看不下单，指到同方向 ETF ----
  const np = mkPage({ holdings: [RUNNER], permit: (c) => !/^68[89]/.test(c) });
  const npc = np.B.build().holdings[0];
  ok(npc.permitted === false && /只看不下单/.test(npc.permitNote) && /588200/.test(npc.permitNote) && /512480/.test(npc.permitNote) && /只看不下单/.test(articleOf(np.html(), "688203")), "no STAR permission → the card says watch-only and names 588200 / 512480");

  // ---- 8. 观察名单最多 6 只；没有持仓时不编标题 ----
  const many = mkPage({ holdings: [], stars: ["688203", "000034", "688008", "600001", "600002", "600003", "600004", "600005"] });
  ok(many.B.build().watch.length === 6 && /今晚没有持仓要盯/.test(many.html()) && /账本里没有持仓/.test(many.html()), "watch list is capped at 6; an empty ledger gets an honest headline");

  // ---- 8b. 压力测试的假想价不进简报；没有实时价时不把存档价当成现价 ----
  const realPx = Q("sh688203").price;
  const shockRow = { code: "688203", name: "海正生材", px: +(realPx * 0.94).toFixed(2), ret1: -6.0 };
  const shk = mkPage({ holdings: [RUNNER], stars: ["688203"], pool: [shockRow] });
  shk.state.shockPct = -5;
  const shc = shk.B.build().holdings[0];
  ok(shc.px === realPx && shc.pxLive === true && Math.abs(shc.pnlPct - ((realPx - 17.28) / 17.28) * 100) < 1e-9, "stress shock active + live quote → the card uses the real quote (" + realPx + "), not the shocked sim price (" + shockRow.px + ")");
  const shkOff = mkPage({ holdings: [RUNNER], stars: ["688203"], pool: [shockRow], quotes: { "688203": null } });
  shkOff.state.shockPct = -5;
  const sho = shkOff.B.build().holdings[0];
  ok(sho.px === null && sho.pxText === "--" && sho.pxLive === false && sho.pnlPct === null && sho.pnlYuan === null, "stress shock active + no live quote → price and P&L are '--', never the shocked number");
  ok(sho.stop === shc.stop && sho.stopText === shc.stopText && sho.stop > 0, "the stop does not move either way (levels come from closed bars only)");
  const arcRow = { code: "688203", name: "海正生材", px: 20.5, ret1: 1.2 };
  const arc = mkPage({ holdings: [RUNNER], stars: ["688203"], pool: [arcRow], quotes: { "688203": null } });
  const arcc = arc.B.build().holdings[0];
  const arcArt = articleOf(arc.html(), "688203");
  ok(arcc.pxLive === false && arcc.px === 20.5 && arcc.pct === null && /存档价/.test(arcc.pxNote), "feed offline → card says the price is an archive price and drops the day change");
  ok(/存档价/.test(text(arcArt)) && !/\+1\.20%/.test(arcArt) && /按存档价浮动/.test(text(arcArt)), "the article labels the archive price and the P&L computed from it");
  const liveArt = articleOf(pg.html(), "688203");
  ok(run.pxNote === "" && !/存档价/.test(text(liveArt)) && / 浮动 /.test(text(liveArt)), "a live quote carries no archive label");

  // ---- 8c. 账本里名字就是代码的持仓（早先按代码接入的池外票）：卡片用行情带回来的简称，不改账本 ----
  const nm = mkPage({ holdings: [holding("000034", "000034", 600, 25.2, [lot("2026-12-03 10:15", "ANCHOR", 600, 2520)])], pool: [{ code: "000034", name: "000034", px: Q("sz000034").price, ret1: Q("sz000034").pct }] });
  const nmc = nm.B.build().holdings[0];
  ok(Q("sz000034").name === "神州数码" && nmc.name === "神州数码" && nm.state.holdings[0].name === "000034", "a holding stored under its code shows the quote's name on the card (got " + nmc.name + "); the ledger record is untouched");
  ok(/神州数码/.test(articleOf(nm.html(), "000034")), "…and the article prints that name");
  const nmOff = mkPage({ holdings: [holding("000034", "000034", 600, 25.2, [lot("2026-12-03 10:15", "ANCHOR", 600, 2520)])], quotes: { "000034": null } });
  ok(nmOff.B.build().holdings[0].name === "000034", "no quote → the card keeps the code rather than guessing a name");

  // ---- 8d. 隔夜传导的标题带正负号，颜色跟行情走（涨红跌绿），不能和旁边每条腿的涨跌色反着来 ----
  const flip = (g) => Object.assign({}, g, { items: g.items.map((it) => Object.assign({}, it, { chgPct: -it.chgPct })) });
  const up = mkPage({ holdings: [RUNNER], global: flip(freshGlobal()) });
  up.B.refresh(true);
  await settle();
  const upHtml = up.html();
  ok(up.B.build().lead.bias === "TAILWIND" && /class="gb-deck up"/.test(upHtml) && /class="gb-title up"/.test(upHtml), "tailwind (+) headline uses the up colour, same as the + legs beside it");
  ok(m.lead.bias === "HEADWIND" && /class="gb-deck down"/.test(html) && /class="gb-title down"/.test(html), "headwind (−) headline uses the down colour");
  const noLead = mkPage({ holdings: [RUNNER] }).html();
  ok(/class="gb-deck t-muted"/.test(noLead) && /class="gb-title t-muted"/.test(noLead), "unverified lead stays muted");

  // ---- 9. 样式表：没有 12px 以下的字 ----
  const css = fs.readFileSync(path.join(ROOT, "assets/brief.css"), "utf8");
  const sizes = Array.from(css.matchAll(/font-size:\s*([\d.]+)px/g)).map((x) => Number(x[1]));
  ok(sizes.length > 20 && sizes.every((s) => s >= 12), "brief.css: every font-size ≥ 12px (min " + Math.min.apply(null, sizes) + ")");
  ok(!/position:\s*sticky/.test(css), "side column is not sticky (a sticky column taller than the screen hides its own bottom)");
  console.log("[PASS] unit_tonight_brief: " + n + " assertions");
})().catch((e) => {
  console.error("[FAIL] unit_tonight_brief threw: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
