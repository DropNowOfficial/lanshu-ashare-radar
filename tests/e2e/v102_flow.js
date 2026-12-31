"use strict";
/* V10.2 · 一条聚焦的端到端：只走这次改到的视图。
 *   A. 回测页：净值曲线真的画在画布里（数像素）；个股回放 ↔ 全池组合切换；左侧 / 搜索选股联动；十字线读数
 *   B. 个股图表：子栏有「六维排雷」；右栏计划卡下的两行签名（000895 真实样本）；一键排雷不换去处
 *   C. 量化因子：池外股进得来；命中行带两行签名；自建因子工坊（模板、白名单拒收、试算、保存、导入导出、删除）
 *   D. 今晚简报观察名单 / 全池扫描：每一行都有两行签名
 *   E. 手机宽度：没有横向溢出，字号不小于 12px
 * 行情全部来自 2026-12-10 的真实抓取样本；只连本机 dev server（node scripts/dev_server.js --port 8788 --mock-upstream）。 */
const { chromium } = require("playwright");
const { installBriefScenario } = require("./brief_scenario.js");
const FIX895 = require("../fixtures/kline_000895_20261210.json");
const path = require("path");
const {capture, checkVerdicts} = require("./decision_views");
require(path.join(__dirname, "../../assets/swing_quant_engine.js"));
const KERNEL = require(path.join(__dirname, "../../assets/decision_kernel.js"));
const BASE = process.env.GC_BASE || "http://127.0.0.1:8788";
/* 页面取的是最近 120 根日线；用同一个内核在 Node 里对同样 120 根回放一遍，页面必须一字不差 */
const DATASET = require("../helpers/load_dataset.js")();
/* V10.4：页面回放把上证指数日线一起交给内核（大盘逆风不买），这里也一样。000895 唯一那次回踩正好在指数 20 日线下方，按新规则一笔不买。 */
const WANT895 = KERNEL.core.replaySwing({ code: "000895", name: "双汇发展", bars: FIX895.bars.slice(-120), marketBars: DATASET.sse_bars, nowMs: Date.parse("2026-12-10T21:30:00+08:00") });
/* 池内有交易的一只（中国石油：一笔走完、一笔还没走完），逐字核对成交明细 */
const WANT857 = KERNEL.core.replaySwing({ code: "601857", name: "中国石油", bars: DATASET.stock_bars["601857"], marketBars: DATASET.sse_bars, nowMs: Date.now() });
let n = 0;
const fails = [];
const ok = (c, m) => {
  n++;
  if (!c) {
    fails.push(m);
    console.log("[FAIL] " + m);
  }
};
const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
// 腾讯行情串：沿用样本里深市主板那一行的字段位置，换成 000895 当天的真实收盘数
const Q895 =
  "51~双汇发展~000895~27.59~27.04~26.99~215021~110000~105021~27.59~7~27.58~179~27.57~60~27.56~29~27.55~306~27.60~103~27.61~174~27.62~126~27.63~194~27.64~110~~20261210150003~0.55~2.03~27.70~26.90~27.59/215021/589000000~215021~58900~0.62~19.50~~27.70~26.90~2.96~955.90~955.90~4.60~29.74~24.34~1.42";
const ACCOUNT = "family-elder";

/* 画布上有多少像素接近某个颜色、多少像素不是透明的 */
const canvasStats = (page) =>
  page.evaluate(() => {
    const cv = document.getElementById("equityCanvas");
    const g = cv.getContext("2d");
    const { width: w, height: h } = cv;
    const d = g.getImageData(0, 0, w, h).data;
    const css = getComputedStyle(document.documentElement);
    const probe = document.createElement("canvas").getContext("2d");
    const rgb = (name) => {
      probe.fillStyle = css.getPropertyValue(name).trim();
      probe.fillRect(0, 0, 1, 1);
      return Array.from(probe.getImageData(0, 0, 1, 1).data.slice(0, 3));
    };
    const want = { celadon: rgb("--celadon"), ochre: rgb("--ochre"), cinnabar: rgb("--cinnabar"), recess: rgb("--recess") };
    const out = { w, h, painted: 0, celadon: 0, ochre: 0, cinnabar: 0, recess: 0, rows: {} };
    const near = (i, c) => Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < 36;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (d[i + 3] < 40) continue;
        out.painted++;
        for (const k of ["celadon", "ochre", "cinnabar", "recess"]) if (near(i, want[k])) out[k]++;
        if (near(i, want.celadon)) out.rows[y] = 1;
      }
    out.celadonRows = Object.keys(out.rows).length;
    delete out.rows;
    return out;
  });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const minFont = (page, sel) =>
  page.evaluate((s) => {
    let min = 99,
      who = "";
    document.querySelectorAll(s + " *").forEach((el) => {
      if (!el.getClientRects().length) return;
      const own = Array.from(el.childNodes).some((x) => x.nodeType === 3 && x.textContent.trim());
      if (!own) return;
      const f = parseFloat(getComputedStyle(el).fontSize);
      if (f < min) {
        min = f;
        who = el.tagName + "." + el.className + " «" + el.textContent.trim().slice(0, 16) + "»";
      }
    });
    return { min, who };
  }, sel);

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const dialogs = [];
  const open = async (viewport) => {
    const ctx = await b.newContext({ viewport });
    const p = await ctx.newPage();
    require("./page_errors.js").watchErrors(p, errs);
    p.on("dialog", (d) => {
      dialogs.push(d.message());
      d.dismiss().catch(() => {});
    });
    await installBriefScenario(p, { account: ACCOUNT, market: { quotes: { sz000895: Q895 } } });
    const hits = { catalyst: 0, factorPut: 0, klines: 0 };
    await p.route(/\/api\/kline\?[^#]*code=sz000895/, (route) => {
      const u = new URL(route.request().url());
      if (u.searchParams.get("period") !== "day") return route.continue();
      hits.klines++;
      return json(route, { ok: true, symbol: "sz000895", period: "day", adj: "qfq", bars: FIX895.bars.slice(-(Number(u.searchParams.get("count")) || 240)), asOf: "2026-12-10T13:30:00.000Z", source: "fixture_kline_000895" });
    });
    await p.route(/\/api\/catalyst\?[^#]*code=000895/, (route) => {
      hits.catalyst++;
      return json(route, { ok: true, symbol: "sz000895", catalysts: FIX895.catalysts, notices: FIX895.notices, status: { catalysts: "ok", notices: "ok" }, asOf: "2026-12-10T13:30:00.000Z" });
    });
    p.on("request", (r) => {
      if (/\/api\/factors/.test(r.url()) && r.method() === "PUT") hits.factorPut++;
    });
    await p.goto(BASE + "/?appendix=1", { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(4500);
    return { p, ctx, hits };
  };
  const view = (p, id) => p.evaluate((v) => window.LanShuApp.switchView(v), id);
  const where = (p) => p.evaluate(() => ({ view: document.querySelector(".view-panel.active").id, dest: document.documentElement.getAttribute("data-gc-dest"), code: window.LanShuApp.getState().selectedStock }));

  /* ======================= 桌面 ======================= */
  {
    const { p, ctx, hits } = await open({ width: 1440, height: 900 });
    // 清掉上一轮留在本机 dev server 内存 KV 里的因子，保证可以重复跑
    await p.evaluate((a) => fetch("/api/factors?account=" + a, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ factors: [] }) }), ACCOUNT);

    // ---------- A. 回测 ----------
    await p.evaluate(() => window.LanShuApp.jumpTo("601857"));
    await view(p, "viewBacktest");
    await p.waitForTimeout(600);
    ok((await p.getAttribute('#btMode [data-bt-mode="stock"]', "aria-selected")) === "true", "A1 the backtest page opens on the single-stock replay");
    ok(/当前个股历史波段回放（随左侧\/搜索选股实时联动）/.test(await p.innerText('#btMode [data-bt-mode="stock"]')) && /^冻结组合 · 34 股$/.test((await p.innerText('#btMode [data-bt-mode="pool"]')).trim()), "A1 both toggle labels are on the page");
    await capture(p, "single");
    let cs = await canvasStats(p);
    ok(cs.painted > 1500 && cs.celadon > 150 && cs.celadonRows > 8, "A2 single-stock replay: the strategy curve is really painted inside the canvas " + JSON.stringify(cs));
    const t1 = await p.innerText("#btCurveTitle");
    ok(/中国石油\s*601857/.test(t1) && /逐日回放/.test(t1), "A2 the replay is for the selected stock: " + t1);
    const head1 = await p.innerText("#btHeadline");
    ok(WANT857.status === "OK" && WANT857.trades.length >= 2 && head1.trim() === WANT857.headline, "A2 601857 replay is the kernel's own sentence, word for word: " + head1);
    // 按单元格取字再用空格拼：innerText 在表格还没完成布局时不带分隔符，CI 上会偶发粘在一起
    const rows857 = await p.$$eval("#btStockTrades tr", (els) => els.map((e) => Array.from(e.cells).map((c) => c.innerText.replace(/\s+/g, " ").trim()).join(" ")));
    const last857 = WANT857.trades[WANT857.trades.length - 1];
    ok(rows857.length === WANT857.trades.length && rows857[0].indexOf(last857.sigDate + " " + last857.entryDate + " " + last857.entryPx.toFixed(2) + " " + last857.stop.toFixed(2)) === 0 && rows857[0].includes(last857.exits.length ? last857.exits[0].reason : "尚无卖出") && rows857[0].includes("MAE") && rows857[0].includes("估值") && /未走完/.test(rows857[0]) === last857.open, "A2 each trade lists signal day, next-open entry, stop, exits and why: " + rows857[0]);
    ok(cs.recess > 2000, "A2 the in-position shading is painted " + JSON.stringify(cs));
    ok(/最近 \d+ 个交易日/.test(head1) && /0\.30%|一笔都不会买/.test(head1) && /一直拿着不动/.test(head1), "A2 one plain-Chinese sentence states the result: " + head1);
    ok((await p.$$("#btStockStats tr")).length === 8 && /已平仓盈亏比/.test(await p.innerText("#btStockStats")) && /T\+1/.test(await p.innerText("#btStockStats")) && /0\.30%/.test(await p.innerText("#btStockStats")), "A2 the stats card states T+1 and 0.30% friction");
    ok(await p.isVisible("#btStockSide") && !(await p.isVisible("#btPoolSide")) && !(await p.isVisible("#btPoolTrades")), "A2 pool tables are hidden in single-stock mode");
    // 左侧选股联动：停在回测页，标题换成新股票
    await p.evaluate(() => window.LanShuApp.jumpTo("000034"));
    await p.waitForTimeout(500);
    let w = await where(p);
    ok(w.view === "viewBacktest" && w.code === "000034" && /神州数码\s*000034/.test(await p.innerText("#btCurveTitle")), "A3 picking another stock keeps you on the backtest page and replays that stock: " + JSON.stringify(w));
    // 搜索一只池外股（000895 双汇发展，真实日线）：同样联动
    await p.evaluate(() => window.LanShuApp.resolveAndOpen("000895"));
    await p.waitForFunction(() => /双汇发展/.test(document.getElementById("btCurveTitle").textContent) && /双汇发展/.test(document.getElementById("btHeadline").textContent) && !/未核验/.test(document.getElementById("btHeadline").textContent), null, { timeout: 15000 }).catch(() => {});
    w = await where(p);
    const head895 = await p.innerText("#btHeadline");
    ok(w.view === "viewBacktest" && w.code === "000895" && hits.klines >= 1, "A4 searching an off-pool stock stays on the backtest page and fetches its bars: " + JSON.stringify(w));
    ok(WANT895.status === "OK" && WANT895.bars === 120 && WANT895.trades.length === 0 && /一笔都不会买/.test(WANT895.headline) && head895.trim() === WANT895.headline, "A4 000895 replay on the 120 real bars is the kernel's own sentence, word for word (index headwind: no buy): " + head895);
    const rows895 = await p.$$eval("#btStockTrades tr", (els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
    ok(rows895.length === 1 && /没有触发过买入信号/.test(rows895[0]), "A4 with no trade the table says so instead of listing anything: " + rows895[0]);
    cs = await canvasStats(p);
    ok(cs.celadon > 150 && cs.recess === 0, "A4 the 000895 hold curve is painted and nothing is shaded as in-position " + JSON.stringify(cs));
    // 十字线读数
    const box = await p.locator("#equityCanvas").boundingBox();
    const idle = await p.innerText("#btReadout");
    await p.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await p.waitForTimeout(150);
    const r1 = await p.innerText("#btReadout");
    await p.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
    await p.waitForTimeout(150);
    const r2 = await p.innerText("#btReadout");
    ok(/^最新 2026-12-10/.test(idle.trim()) && /^2026-\d\d-\d\d/.test(r1.trim()) && /^2026-\d\d-\d\d/.test(r2.trim()) && r1 !== r2 && /%/.test(r1), "A5 hovering moves a crosshair readout (date + each curve): " + r1.replace(/\s+/g, " ") + " → " + r2.replace(/\s+/g, " "));
    await p.mouse.move(5, 5);
    // 切到全池组合
    await p.click('#btMode [data-bt-mode="pool"]');
    await p.waitForTimeout(400);
    await capture(p, "pool");
    cs = await canvasStats(p);
    ok(cs.celadon > 150 && cs.ochre > 80 && cs.cinnabar > 80 && cs.recess > 5000 && cs.celadonRows > 6, "A6 pool mode: all three rule curves and the frozen-OOS shading are painted (was blank: curves are 100-based) " + JSON.stringify(cs));
    const legend = (await p.innerText("#btLegend")).replace(/\s+/g, " ");
    ok(/箱体低吸/.test(legend) && /旧版 B · 下跌硬接/.test(legend) && /追高/.test(legend) && /上证综指/.test(legend) && /冻结样本外/.test(legend), "A6 four-curve colour legend: " + legend);
    const call = await p.innerText("#btCallout");
    ok(/冻结样本外/.test(call) && /09-07/.test(call) && /一个参数都没再改/.test(call), "A6 one sentence explains the shaded frozen-OOS zone: " + call);
    ok(/箱体低吸 \+3\.74% vs 上证 -11\.84%/.test(await p.innerText("#btCurveTag")), "A6 the tag is computed from the curves: " + (await p.innerText("#btCurveTag")));
    ok((await p.isVisible("#btPoolSide")) && (await p.isVisible("#btPoolTrades")) && !(await p.isVisible("#btStockSide")) && (await p.$$("#tradesBody tr")).length === 22, "A6 pool tables are back (22 trades), stock tables hidden");
    await p.click("#btTeach > summary");
    ok((await p.$$eval("#btTeach li", (els) => els.filter((e) => e.getClientRects().length).length)) === 4, "A7 「一分钟看懂这张图」 opens with four plain points");
    ok((await overflow(p)) <= 0, "A8 no horizontal overflow on the backtest page");
    await p.click('#btMode [data-bt-mode="stock"]');

    // ---------- B. 个股图表：六维排雷 + 两行签名 ----------
    await view(p, "viewChart");
    await p.waitForTimeout(900);
    const tabsFolded = await p.$$eval("#centerTabs .c-tab", (els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
    ok(tabsFolded.join(" · ") === "图表 · 六维排雷", "B1 chart sub-bar defaults to clean folded view: " + tabsFolded.join(" · "));
    await p.click("#gcLabToggle");
    const tabsOpen = await p.$$eval("#centerTabs .c-tab", (els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
    ok(tabsOpen.join(" · ") === "图表 · 六维排雷 · 量化因子 · 回测 · 全池扫描", "B1 clicking #gcLabToggle reveals lab tabs: " + tabsOpen.join(" · "));
    await p.click("#gcLabToggle");
    await p.waitForFunction(() => /冻品库存/.test(document.getElementById("rUnifiedSwingPlanBox").textContent), null, { timeout: 12000 }).catch(() => {});
    const why = await p.innerText("#rUnifiedSwingPlanBox .gc-sig-why");
    const kill = await p.innerText("#rUnifiedSwingPlanBox .gc-sig-kill");
    ok(/放量突破近 20 日高点 27\.26 成立/.test(why) && /高于回踩区（偏离 MA20 \+6\.2%）/.test(why), "B2 whyNow (structure): " + why);
    ok(/若平开 27\.59 直接追买，距底线 24\.56 需扛 -11\.0%（每股 3\.03 元）止损幅度，超出单笔风险预算/.test(why) && !/25\.51|26\.29/.test(why) && /不追高/.test(why), "B2 whyNow (risk-budget math) matches the acceptance sentence");
    ok(/收盘跌破 24\.56 元/.test(kill) && /本轮波段逻辑作废/.test(kill), "B2 invalidationLine: " + kill);
    const news = await p.innerText("#rUnifiedSwingPlanBox .gc-sig-news").catch(() => "");
    ok(hits.catalyst >= 1 && /冻品库存/.test(news) && /12-10 09:59/.test(news), "B2 the fetched /api/catalyst headwind is surfaced with its time: " + news);
    // 一键排雷：不换去处，排的是图上这只（池外股）
    await p.click("#rUnifiedSwingPlanBox [data-risk-here]");
    await p.waitForTimeout(500);
    w = await where(p);
    const riskCard = (await p.innerText("#gcRiskStockCard")).replace(/\s+/g, " ");
    ok(w.view === "viewRisk" && w.dest === "chart", "B3 one click from the right rail opens 六维排雷 inside 个股图表 (no detour): " + JSON.stringify(w));
    ok(/双汇发展/.test(riskCard) && /000895/.test(riskCard) && !/海正生材/.test(riskCard), "B3 the audit is for the stock on the chart, not the first holding: " + riskCard.slice(0, 60));
    ok((await p.$$("#gcRiskStockCard .gc-risk-dim-card")).length === 6, "B3 six audit dimensions are shown");
    ok(await p.$eval('#centerTabs .c-tab[data-view-alias="viewRisk"]', (e) => e.classList.contains("active") && e.getClientRects().length > 0), "B3 the sub-bar highlights 六维排雷");
    ok((await overflow(p)) <= 0, "B3 no horizontal overflow with the risk page inside the chart layout");
    await view(p, "viewChart");
    await p.click('#centerTabs .c-tab[data-view-alias="viewRisk"]');
    await p.waitForTimeout(400);
    w = await where(p);
    ok(w.view === "viewRisk" && w.dest === "chart" && /000895/.test(await p.innerText("#gcRiskStockCard")), "B4 the sub-bar tab does the same in one click: " + JSON.stringify(w));
    // 持仓卡上的三颗按钮还在；从那里点排雷照旧去「双舱持仓与风控」
    await view(p, "viewPortfolio");
    await p.waitForTimeout(500);
    const btns = await p.$$eval(".v340-plan-card .v330-qbtn", (els) => els.map((e) => e.textContent.trim()));
    ok(["📈 日K点位线", "⚡ 实时分时盯盘", "🛡 六维排雷"].every((t) => btns.indexOf(t) >= 0), "B5 holding cards keep the three buttons: " + btns.slice(0, 3).join(" | "));
    await p.click(".v340-plan-card [data-jump-risk-code]");
    await p.waitForTimeout(400);
    w = await where(p);
    ok(w.view === "viewRisk" && w.dest === "risk", "B5 from a holding card the risk page stays in 双舱持仓与风控: " + JSON.stringify(w));

    // ---------- C. 量化因子 ----------
    await p.evaluate(() => window.LanShuApp.jumpTo("000895"));
    await view(p, "viewQuantLab");
    await p.waitForSelector("#gcForgeBoard .gc-forge-row", { timeout: 15000 });
    await p.click("#gcLabFactors > summary");
    await p.waitForSelector("#gcLabStock");
    const picker = await p.$$eval("#gcLabStock option", (els) => els.map((e) => e.value + "|" + e.textContent));
    ok((await p.$eval("#gcLabStock", (e) => e.value)) === "000895" && picker.some((t) => /^000895\|双汇发展 000895（池外）/.test(t)), "C1 the off-pool stock you are looking at is in the picker and selected");
    ok((await p.$$("#gcLabFactorBox [data-lab-factor]")).length === 10, "C1 its ten-factor health check is computed");
    ok(picker.every((t) => !/^(399001|399006|000300)\|/.test(t)), "C1 index series stored next to the stocks are not offered as stocks");
    const hitRows = await p.$$eval("#gcLabHits [data-lab-hit]", (els) => els.map((e) => ({ sig: !!e.querySelector(".gc-sig-why") && !!e.querySelector(".gc-sig-kill"), text: e.innerText.replace(/\s+/g, " ") })));
    ok(hitRows.every((r) => r.sig && /为什么是现在/.test(r.text) && /哪个价作废/.test(r.text)), "C2 every hit row carries the two-line signature (" + hitRows.length + " rows)");
    // 工坊：模板 + 体检榜
    ok((await p.$$("#gcForge [data-forge-tpl]")).length === 6, "C3 six one-click templates");
    const board0 = await p.$$eval("#gcForgeBoard .gc-forge-row", (els) => els.map((e) => ({ kind: e.getAttribute("data-kind"), light: e.getAttribute("data-light"), lines: e.querySelectorAll(".gc-forge-line").length, text: e.innerText })));
    ok(board0.length === 16 && board0.filter((r) => r.kind === "builtin").length === 10 && board0.filter((r) => r.kind === "template").length === 6, "C3 leaderboard = 10 built-in + 6 templates");
    ok(board0.every((r) => r.lines === 3 && /预测准星/.test(r.text) && /扣费后真钱/.test(r.text) && /近期状态/.test(r.text) && /^(GREEN|YELLOW|RED|UNVERIFIED)$/.test(r.light)), "C3 every factor is graded in three plain lines with a lamp");
    const split = await p.innerText("#gcForgeSplit");
    ok(/样本内/.test(split) && /空出 11 个交易日/.test(split) && /冻结样本外/.test(split) && /第二天开盘买/.test(split) && /0\.30%/.test(split), "C3 the exam is stated: IS → 11-day embargo → frozen OOS, T+1, 0.30%: " + split.slice(0, 70));
    ok(/榜上 16 个因子/.test(await p.innerText("#gcForgeLead")), "C3 one-sentence conclusion above the board: " + (await p.innerText("#gcForgeLead")).slice(0, 60));
    await p.click('#gcForge [data-forge-tpl="tpl_shrink_pullback"]');
    await p.waitForSelector("#gcForgeTry .gc-forge-row");
    ok((await p.inputValue("#gcForgeExpr")) === "ma(vol, 3) / ma(vol, 20)" && (await p.inputValue("#gcForgeDir")) === "-1" && /它在看什么/.test(await p.innerText("#gcForgeTplNote")) && /怎么改才不算凑/.test(await p.innerText("#gcForgeTplNote")), "C4 a template fills the formula and teaches what it sees and how to tweak it");
    ok(/双汇发展 12-10 的读数是 /.test(await p.innerText("#gcForgeMsg")), "C4 live reading on the current stock: " + (await p.innerText("#gcForgeMsg")));
    // 白名单：任何像程序的东西都进不来
    for (const bad of ["close.constructor", "eval(1)", "alert(1)", "close; vol", "ma(close, 500)", "delay(close, -1)", "this"]) {
      await p.fill("#gcForgeExpr", bad);
      await p.click("#gcForge [data-forge-try]");
      const tone = await p.getAttribute("#gcForgeMsg", "data-tone");
      ok(tone === "bad" && /还不能用/.test(await p.innerText("#gcForgeMsg")), "C5 rejected with a plain reason: " + bad + " → " + (await p.innerText("#gcForgeMsg")).slice(0, 44));
    }
    // 自己写一条 → 试算 → 保存
    await p.fill("#gcForgeName", "十日乖离");
    await p.fill("#gcForgeExpr", "close / ma(close, 10) - 1");
    await p.selectOption("#gcForgeDir", "-1");
    await p.click("#gcForge [data-forge-try]");
    await p.waitForFunction(() => /十日乖离/.test(document.getElementById("gcForgeTry").textContent));
    const tryCard = await p.$eval("#gcForgeTry .gc-forge-row", (e) => ({ light: e.getAttribute("data-light"), text: e.innerText.replace(/\s+/g, " ") }));
    ok(/^(GREEN|YELLOW|RED)$/.test(tryCard.light) && /样本外 \d+ 次/.test(tryCard.text) && /排序相关是 [-+−]?0\.\d{3}/.test(tryCard.text) && /赚的时候 ÷ 亏的时候/.test(tryCard.text), "C6 a custom formula is graded on frozen OOS: " + tryCard.text.slice(0, 90));
    const trialsBefore = await p.evaluate(() => window.GuanChaoQuantLabForge.trialCount());
    ok(trialsBefore === 17, "C6 every tried formula counts as a trial (deflation gets stricter): " + trialsBefore);
    await p.click("#gcForge [data-forge-save]");
    await p.waitForFunction(() => /已同步到云端|已存在这台设备上/.test(document.getElementById("gcForgeNote").textContent), null, { timeout: 8000 }).catch(() => {});
    const note = await p.innerText("#gcForgeNote");
    const cloud = await p.evaluate((a) => fetch("/api/factors?account=" + a).then((r) => r.json()), ACCOUNT);
    ok(/「十日乖离」已保存。/.test(note) && /已同步到云端/.test(note) && hits.factorPut >= 1, "C7 saved and synced: " + note);
    ok(cloud.ok && cloud.rev >= 1 && cloud.factors.length === 1 && cloud.factors[0].name === "十日乖离" && cloud.factors[0].expr === "close / ma(close, 10) - 1" && cloud.factors[0].dir === -1, "C7 the cloud record is exactly the factor (per account, own KV key): " + JSON.stringify(cloud.factors));
    ok((await p.$$('#gcForgeBoard .gc-forge-row[data-kind="mine"]')).length === 1 && (await p.$$("#gcForgeBoard .gc-forge-row")).length === 17, "C7 the factor joins the leaderboard (17 rows)");
    const ledgerAfter = await p.evaluate((a) => fetch("/api/portfolio?account=" + a).then((r) => r.json()), ACCOUNT);
    ok(ledgerAfter.rev === 7 && ledgerAfter.holdings.length === 2, "C7 saving factors never touches the ledger (rev still 7, 2 holdings)");
    // 导出 → 导入（一条好的 + 两条坏的）
    await p.click("#gcForge [data-forge-export]");
    const exported = await p.inputValue("#gcForgeJson");
    ok(/"kind": "guanchao-factors"/.test(exported) && /十日乖离/.test(exported), "C8 export is plain JSON");
    await p.click("#gcForge [data-forge-import]");
    await p.fill("#gcForgeJson", JSON.stringify({ kind: "guanchao-factors", v: 1, factors: [{ name: "量比", expr: "vol / ma(vol, 5)", dir: 1 }, { name: "坏的", expr: "window.location='x'", dir: 1 }, { name: "<img src=x onerror=alert(1)>", expr: "close", dir: 1 }] }));
    await p.click("#gcForge [data-forge-json-go]");
    await p.waitForFunction(() => /导入了 1 个因子/.test(document.getElementById("gcForgeNote").textContent), null, { timeout: 8000 }).catch(() => {});
    const impNote = await p.innerText("#gcForgeNote");
    ok(/导入了 1 个因子，拒收 2 个/.test(impNote), "C8 import keeps the valid factor and refuses the two unsafe ones with reasons: " + impNote.slice(0, 80));
    ok((await p.$$('#gcForgeBoard .gc-forge-row[data-kind="mine"]')).length === 2 && (await p.$$("#gcForge img")).length === 0, "C8 two own factors on the board; nothing injected into the page");
    // 刷新后还在
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForTimeout(4000);
    await view(p, "viewQuantLab");
    await p.waitForSelector("#gcForgeBoard .gc-forge-row", { timeout: 15000 });
    await p.waitForFunction(() => document.querySelectorAll('#gcForgeBoard .gc-forge-row[data-kind="mine"]').length === 2, null, { timeout: 8000 }).catch(() => {});
    ok((await p.$$('#gcForgeBoard .gc-forge-row[data-kind="mine"]')).length === 2, "C9 own factors survive a reload");
    const delId = await p.$eval('#gcForgeBoard .gc-forge-row[data-kind="mine"] [data-forge-del]', (e) => e.getAttribute("data-forge-del"));
    await p.click('#gcForgeBoard [data-forge-del="' + delId + '"]');
    await p.waitForFunction(() => document.querySelectorAll('#gcForgeBoard .gc-forge-row[data-kind="mine"]').length === 1, null, { timeout: 8000 }).catch(() => {});
    ok((await p.$$('#gcForgeBoard .gc-forge-row[data-kind="mine"]')).length === 1, "C9 delete removes one factor");
    await p.click("#gcForgeTeach > summary");
    ok((await p.$$eval("#gcForgeTeach li", (els) => els.filter((e) => e.getClientRects().length).length)) === 6 && (await p.$$("#gcLabTeach")).length === 1, "C10 「一分钟学会自己造因子」 and the page-level 「一分钟看懂这一页」 are there");
    ok((await overflow(p)) <= 0, "C11 no horizontal overflow on the factor page");
    const mf = await minFont(p, "#gcForge");
    ok(mf.min >= 12, "C11 workshop text is at least 12px (min " + mf.min + " at " + mf.who + ")");

    // ---------- D. 今晚简报观察名单 / 全池扫描 ----------
    await view(p, "viewBrief");
    await p.waitForTimeout(800);
    const brief = await p.$$eval(".gb-art", (els) => els.map((e) => ({ id: e.id, sig: !!e.querySelector(".gc-sig-why"), kill: !!e.querySelector(".gc-sig-kill"), unv: /价位未核验/.test(e.textContent), val: /价值舱/.test(e.textContent) })));
    const watchN = await p.$$eval(".gb-watch .gb-art", (els) => els.length);
    ok(brief.length >= 3 && watchN >= 1 && brief.every((c) => c.val || c.sig) && brief.every((c) => c.val || c.unv || c.kill), "D1 every brief card (holdings + " + watchN + " watch) carries the signature; a kill price whenever levels are verified");
    await view(p, "viewScreener");
    await p.waitForTimeout(600);
    const scr = await p.evaluate(() => {
      const main = Array.from(document.querySelectorAll("#screenerBody tr:not(.gc-sig-row)")).filter((r) => r.getAttribute("data-jump") !== "688121");
      const sig = document.querySelectorAll("#screenerBody tr.gc-sig-row .gc-sig-why");
      return { main: main.length, sig: sig.length, sample: sig[0] ? sig[0].textContent.slice(0, 60) : "" };
    });
    ok(scr.main > 20 && scr.sig === scr.main, "D2 every screener row has its two lines (" + scr.sig + "/" + scr.main + "): " + scr.sample);
    ok((await overflow(p)) <= 0, "D2 no horizontal overflow on the screener");
    ok(dialogs.length === 0, "no dialog was ever raised (nothing imported got executed): " + dialogs.join(" | "));
    await p.evaluate((a) => fetch("/api/factors?account=" + a, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ factors: [] }) }), ACCOUNT);
    await checkVerdicts(p, ok, view);
    await ctx.close();
  }

  /* ======================= 手机 ======================= */
  {
    const { p, ctx } = await open({ width: 390, height: 844 });
    await p.evaluate(() => window.LanShuApp.jumpTo("601857"));
    await view(p, "viewBacktest");
    await p.waitForTimeout(700);
    await capture(p, "single");
    let cs = await canvasStats(p);
    ok(cs.celadon > 80 && (await overflow(p)) <= 0, "E1 phone: replay curve painted, no horizontal overflow " + JSON.stringify({ celadon: cs.celadon, w: cs.w }));
    let mf = await minFont(p, "#viewBacktest");
    ok(mf.min >= 12, "E1 phone: backtest text ≥ 12px (min " + mf.min + " at " + mf.who + ")");
    await p.click('#btMode [data-bt-mode="pool"]');
    await p.waitForTimeout(300);
    await capture(p, "pool");
    cs = await canvasStats(p);
    ok(cs.celadon > 80 && cs.ochre > 40 && (await overflow(p)) <= 0, "E2 phone: pool curves painted, no overflow");
    await view(p, "viewQuantLab");
    await p.waitForSelector("#gcForgeBoard .gc-forge-row", { timeout: 15000 });
    mf = await minFont(p, "#gcLab");
    ok((await overflow(p)) <= 0 && mf.min >= 12, "E3 phone: factor page no overflow, text ≥ 12px (min " + mf.min + " at " + mf.who + ")");
    await view(p, "viewChart");
    await p.waitForTimeout(500);
    const tabs = await p.$$eval("#centerTabs .c-tab", (els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
    const labVisible = await p.$eval("#gcLabToggle", (e) => e.getClientRects().length > 0);
    ok(tabs.join(" · ") === "图表 · 六维排雷" && labVisible && (await overflow(p)) <= 0, "E4 phone: clean folded chart sub-bar with #gcLabToggle and zero overflow: " + tabs.join(" · "));
    await checkVerdicts(p, ok, view);
    await ctx.close();
  }

  await b.close();
  ok(errs.length === 0, "no page errors: " + errs.slice(0, 3).join(" | "));
  console.log(fails.length ? "V10.2 FLOW: " + fails.length + " FAILED of " + n : "V10.2 FLOW PASSED: " + n + " assertions");
  process.exit(fails.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
