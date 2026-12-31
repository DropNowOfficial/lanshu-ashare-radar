#!/usr/bin/env node
"use strict";
/* V10.3 · 一条聚焦的端到端：只走这次改到的地方。
 *   A. 手机 390px 的今晚简报（隔夜美韩芯片重挫 + VIX 飙升的夜晚）：
 *      A1 首屏就有「隔夜科技重挫」高危横幅，点名持仓；每张科技关联的持仓卡带一条警示
 *      A2 价位核不出来的持仓按 7% 保守预留，风险预算那一行写明「含 N 只未核验持仓按 7% 保守预留」
 *      A3 悬浮讲堂球默认贴右缘成书签，不压住「风险预算」的数字；点一下才展开
 *   B. 桌面的量化因子：
 *      B1 四级闯关路线；十项体检「中文名 + 灰色代号 + 一句比方」
 *      B2 中文积木：三个下拉框拼出合法公式 + 逐段大白话，试算出灯
 *      B3 云端静默模拟盘：一键报名 → 边缘节点建档、起跑、锁委托；重复结算不变；导出策略契约；移除
 *      B4 模拟盘只写 paper:<账户>：边缘上的账本记录前后逐字节相同
 * 行情是 2026-12-10 的真实抓取样本；外盘那一组数是这次事故当晚的读数（见 SEVERE_GLOBAL）。
 * 只连本机 dev server：node scripts/dev_server.js --port 8788 --mock-upstream
 * 用法：node tests/e2e/v103_flow.js [--base http://127.0.0.1:8788] */
const { chromium, devices } = require("playwright");
const { installBriefScenario, SCENARIO_OWNER, KL } = require("./brief_scenario.js");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("--base", process.env.GC_BASE || "http://127.0.0.1:8788");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) { console.error("refusing non-local base: " + BASE); process.exit(2); }
let n = 0;
const fails = [];
const ok = (c, m) => { if (c) n++; else { fails.push(m); console.error("[FAIL] " + m); } };
const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
const ACCOUNT = "lanshu-master";

/* 事故当晚（北京 12-10 夜）的外盘：费城半导体 −4.69%、纳指 100 −3.25%、海力士 −7.49%、三星 −3.10%、KOSPI −2.20%、VIX 26.23（+26.53%） */
const US = "2026-12-09T21:00:00.000Z";
const KR = "2026-12-10T06:30:00.000Z";
const g = (key, name, chgPct, asOf, price) => ({ key, name, market: "隔夜外盘", price: price === undefined ? null : price, chgPct, chgBasis: "prev_daily_close", asOf });
const SEVERE_GLOBAL = { ok: true, source: "incident_night_fixture", items: [g("SOX", "费城半导体 SOX", -4.69, US), g("NDX", "纳斯达克 100", -3.25, US), g("VIX", "VIX 恐慌指数", 26.53, US, 26.23), g("SKHYNIX", "SK海力士", -7.49, KR), g("SAMSUNG", "三星电子", -3.1, KR), g("KOSPI", "韩国 KOSPI", -2.2, KR)] };
/* 演示主账本再加两只：688008（池内，价位核得出，看科技关联警示）；000977 浪潮信息（池外，日线只给未复权的备用线 degraded，
 * 也没有实时行情 → 内核不出止损，走「按成本 × 7% 保守预留」；这正是 000034 那次事故的形状） */
const lot = (ts, type, shares, priceCents) => ({ ts, type, shares, priceCents, totalCents: shares * priceCents });
const LEDGER = Object.assign({}, SCENARIO_OWNER, {
  holdings: SCENARIO_OWNER.holdings.concat([{ code: "688008", name: "澜起科技", pod: "SWING", shares: 200, totalShares: 200, availableShares: 200, lockedBuyShares: 0, cost: 150, bareAvgYuan: 150, lots: [lot("2026-12-04 10:15", "ANCHOR", 200, 15000)] }, { code: "000977", name: "浪潮信息", pod: "SWING", shares: 200, totalShares: 200, availableShares: 200, lockedBuyShares: 0, cost: 60, bareAvgYuan: 60, lots: [lot("2026-12-04 10:20", "ANCHOR", 200, 6000)] }]),
  accountProfile: Object.assign({}, SCENARIO_OWNER.accountProfile, { permissions: Object.assign({}, SCENARIO_OWNER.accountProfile.permissions, { STAR: true }) }),
});

async function open(browser, ctxOpts, extra) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  require("./page_errors.js").watchErrors(page, errors);
  await installBriefScenario(page, { account: ACCOUNT });
  if (extra) await extra(page);
  await page.goto(BASE + "/?appendix=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.LanShuApp && window.GuanChaoBrief && document.querySelector("#viewBrief .gb-brief"));
  return { ctx, page, errors };
}
const api = async (path, init) => {
  const r = await fetch(BASE + path, init);
  return { status: r.status, text: await r.text() };
};
const rectsOverlap = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

(async () => {
  const browser = await chromium.launch();

  /* ================= A. 手机 390px：今晚简报 ================= */
  {
    const { ctx, page, errors } = await open(browser, Object.assign({}, devices["iPhone 13"], { viewport: { width: 390, height: 844 } }), async (page) => {
      await page.route(/\/api\/global/, (route) => json(route, SEVERE_GLOBAL));
      await page.route(/\/api\/portfolio\?/, (route) => (route.request().method() === "GET" ? json(route, Object.assign({ ok: true }, LEDGER, { account: ACCOUNT })) : json(route, { ok: true, rev: LEDGER.rev, account: ACCOUNT, scenario: "write swallowed" })));
      await page.route(/\/api\/kline\?[^#]*code=sz000977/, (route) => json(route, { ok: true, symbol: "sz000977", period: "day", adj: "none", degraded: true, source: "sina_kline_fallback", bars: KL.sz000034.slice(-120) }));
    });
    await page.waitForFunction(() => document.querySelectorAll("#viewBrief .gb-art").length >= 3 && document.getElementById("gbTechAlert"), null, { timeout: 20000 });
    // A1 高危横幅：在首屏里、点名驱动和持仓
    const banner = await page.evaluate(() => {
      const el = document.getElementById("gbTechAlert");
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { tier: el.getAttribute("data-tier"), top: r.top, bottom: r.bottom, h: r.height, vh: innerHeight, text: el.innerText, bg: cs.backgroundColor, role: el.getAttribute("role"), scrollY: scrollY };
    });
    ok(banner.tier === "SEVERE_TECH_HEADWIND" && banner.role === "alert", "A1 the severe-tech banner is rendered with its tier: " + banner.tier);
    ok(banner.scrollY === 0 && banner.top >= 0 && banner.top < banner.vh * 0.6 && banner.h > 60, "A1 the banner starts inside the first screen at 390px (top " + Math.round(banner.top) + " of " + banner.vh + ")");
    ok(/隔夜科技重挫/.test(banner.text) && /高危/.test(banner.text) && /费城半导体/.test(banner.text) && /4\.69%/.test(banner.text) && /纳指|纳斯达克/.test(banner.text) && /3\.25%/.test(banner.text) && /VIX/.test(banner.text), "A1 the banner names the exact overnight drivers: " + banner.text.slice(0, 160).replace(/\n/g, " / "));
    ok(/神州数码/.test(banner.text) && /严禁低开盲补|不.*盲目.*补/.test(banner.text) && /止损/.test(banner.text), "A1 the banner names the exposed holding and the discipline");
    const cardWarn = await page.evaluate(() => Array.from(document.querySelectorAll("#viewBrief [data-tech-alert]")).map((el) => ({ code: el.getAttribute("data-tech-alert"), text: el.innerText, inCard: !!el.closest(".gb-art") })));
    const w34 = cardWarn.find((x) => x.code === "000034");
    ok(w34 && w34.inCard && /隔夜科技重挫/.test(w34.text) && /费城半导体/.test(w34.text) && /(追|反弹)/.test(w34.text) && /(补|加仓)/.test(w34.text), "A1 the 000034 holding card carries the warning badge with drivers and discipline: " + (w34 ? w34.text.slice(0, 140) : "missing"));
    ok(cardWarn.some((x) => x.code === "688008") && cardWarn.some((x) => x.code === "000977"), "A1 the 688008 and 000977 holding cards are flagged as tech-exposed too: " + cardWarn.map((x) => x.code).join(","));
    const legs = await page.evaluate(() => Array.from(document.querySelectorAll("#gbLead .gb-legs li")).map((li) => li.innerText.replace(/\s+/g, " ")));
    ok(legs.length === 6 && legs.some((t) => /纳斯达克 100/.test(t) && /3\.3%|3\.2%|3\.25%/.test(t)) && legs.some((t) => /VIX/.test(t) && /26\.2/.test(t)), "A1 the lead section lists NDX and VIX next to the four chip legs: " + legs.join(" | "));

    // A2 7% 保守预留
    const reserve = await page.evaluate(() => {
      const el = document.getElementById("gbReserveNote");
      const s = window.GuanChaoV10 && window.GuanChaoV10.summary ? window.GuanChaoV10.summary() : null;
      return { text: el ? el.innerText : "", reservedCount: s && s.reservedCount, reservedYuan: s && s.reservedYuan, usedYuan: s && s.usedYuan };
    });
    ok(/含 1 只未核验持仓按 7% 保守预留/.test(reserve.text) && reserve.reservedCount === 1, "A2 the risk-budget line says one unverified holding is reserved at 7%: " + reserve.text);
    ok(Math.abs(reserve.reservedYuan - 200 * 60 * 0.07) < 0.01 && reserve.usedYuan >= reserve.reservedYuan + 1000, "A2 the reserve is 7% of cost × shares (200 × 60 × 7% = 840 元) on top of the verified holdings' stop risk: " + reserve.reservedYuan + " of used " + reserve.usedYuan);

    // A3 悬浮球贴边、不压数字、点一下才展开
    const dock = await page.evaluate(() => {
      const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height } : null; };
      const orb = document.getElementById("coachOrbWrap");
      const tab = document.getElementById("coachDockTab");
      return { state: window.GuanChaoCoach.dockState(), orbShown: !!rect(orb) && getComputedStyle(orb).display !== "none", tab: rect(tab), tabOn: tab && tab.classList.contains("on"), vw: innerWidth, tabText: tab ? tab.innerText : "" };
    });
    ok(dock.state === "docked" && !dock.orbShown && dock.tabOn && dock.tab, "A3 on a 390px screen the coach orb starts docked as an edge tab (state " + dock.state + ", orb shown " + dock.orbShown + ")");
    ok(dock.tab && dock.tab.w <= 17 && dock.tab.left >= dock.vw - 17 && dock.tab.right <= dock.vw + 0.5, "A3 the dock tab lives inside the 16px page gutter: " + JSON.stringify(dock.tab));
    await page.evaluate(() => document.querySelector("#viewBrief .gb-floorbox, #viewBrief .gb-floor").scrollIntoView({ block: "center" }));
    const clash = await page.evaluate(() => {
      const tab = document.getElementById("coachDockTab").getBoundingClientRect();
      const hit = [];
      document.querySelectorAll("#viewBrief .num, #viewBrief .gb-fl-h b, #viewBrief .gb-fl-h span").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.left < tab.right && tab.left < r.right && r.top < tab.bottom && tab.top < r.bottom) hit.push(el.textContent.trim().slice(0, 20));
      });
      const budget = Array.from(document.querySelectorAll("#viewBrief .gb-fl-h")).map((p) => p.innerText.replace(/\s+/g, " "));
      return { hit, budget };
    });
    ok(clash.budget.some((t) => /风险预算 16,000/.test(t)), "A3 the 风险预算 16,000 line is on screen: " + clash.budget.join(" | "));
    ok(clash.hit.length === 0, "A3 with the budget block centred, the dock tab overlaps no figure: " + clash.hit.join(","));
    await page.tap("#coachDockTab");
    await page.waitForFunction(() => window.GuanChaoCoach.dockState() === "expanded");
    ok(await page.evaluate(() => document.getElementById("coachCard").classList.contains("open")), "A3 tapping the tab expands the coach card");
    await page.evaluate(() => window.GuanChaoCoach.collapseToOrb());
    ok((await page.evaluate(() => window.GuanChaoCoach.dockState())) === "docked", "A3 collapsing on mobile returns to the edge tab, not to a floating orb");
    const style = await page.evaluate(() => {
      let min = 99, who = "";
      document.querySelectorAll("#viewBrief *, #coachDockTab *").forEach((el) => {
        if (!el.getClientRects().length) return;
        if (!Array.from(el.childNodes).some((x) => x.nodeType === 3 && x.textContent.trim())) return;
        const f = parseFloat(getComputedStyle(el).fontSize);
        if (f < min) { min = f; who = el.tagName + "." + el.className; }
      });
      return { min, who, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    ok(style.overflow <= 0 && style.min >= 12, "A mobile brief: no horizontal overflow (" + style.overflow + "), smallest font " + style.min + "px at " + style.who);
    ok(errors.length === 0, "A no page errors: " + errors.slice(0, 3).join(" | "));
    await ctx.close();
  }

  /* ================= B. 桌面：量化因子 ================= */
  {
    // B4 的基线：边缘上这个账户的账本记录（dev server 的内存 KV；页面里的账本读写由场景接管，到不了这里）
    const ledgerBefore = await api("/api/portfolio?account=" + ACCOUNT);
    // 上一次跑留下的模拟盘先清掉（同一个 dev server 连跑两遍也要过）
    const prev = JSON.parse((await api("/api/paper?account=" + ACCOUNT)).text);
    for (const s of prev.slots || []) await api("/api/paper?account=" + ACCOUNT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", slotId: s.id }) });

    const { ctx, page, errors } = await open(browser, { viewport: { width: 1440, height: 900 } });
    await page.evaluate(() => { try { localStorage.removeItem("guanchao_lab_road_v1"); } catch (e) {} window.LanShuApp.switchView("viewQuantLab"); });
    await page.waitForFunction(() => document.querySelector("#viewQuantLab.active #gcForgeBoard .gc-forge-row") && document.querySelector("#gcPaper #gcPaperPick"), null, { timeout: 30000 });

    // B1 四级闯关 + 中文名在前、代号是灰色小字
    const road = await page.$$eval("#gcLabRoad [data-lab-road]", (els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
    ok(road.length === 4 && /Lv\.1.*看懂单股十项白话体检/.test(road[0]) && /Lv\.2.*点中文积木零代码拼因子/.test(road[1]) && /Lv\.3.*过期末真题卷筛掉红灯/.test(road[2]) && /Lv\.4.*丢进云端模拟盘静默跟跑/.test(road[3]), "B1 the four-level roadmap sits on top: " + road.join(" → "));
    ok((await page.$eval("#gcLabRoad [aria-current=step]", (e) => e.getAttribute("data-lab-road"))) === "1", "B1 a fresh visitor is pointed at Lv.1");
    await page.click('#gcLabRoad [data-lab-road="1"]');
    await page.waitForFunction(() => document.querySelectorAll("#gcLabFactorBox [data-lab-factor]").length === 10);
    const facts = await page.$$eval("#gcLabFactorBox [data-lab-factor]", (els) => els.map((li) => ({ id: li.getAttribute("data-lab-factor"), name: li.querySelector("b").childNodes[0].textContent.trim(), code: (li.querySelector("b sub.gc-fcode") || {}).textContent, codeColor: getComputedStyle(li.querySelector("b sub.gc-fcode")).color, nameColor: getComputedStyle(li.querySelector("b")).color, codeSize: parseFloat(getComputedStyle(li.querySelector("b sub.gc-fcode")).fontSize), gist: li.querySelector("small").textContent })));
    const byId = Object.fromEntries(facts.map((f) => [f.id, f]));
    ok(byId.RSV20.name === "20日箱体水位" && byId.CORD20.name === "量价配合度" && byId.ER20.name === "走势顺畅度" && byId.CMF20.name === "收盘资金站队" && byId.ALPHA54.name === "尾盘抢筹力度", "B1 the five named factors lead with plain Chinese: " + facts.map((f) => f.name).join("、"));
    ok(facts.every((f) => f.code === f.id && f.codeColor !== f.nameColor && f.codeSize >= 12 && /[一-龥]{6,}/.test(f.gist) && /^[0-9一-龥]/.test(f.name) && /[一-龥]{3,}/.test(f.name) && !/[A-Za-z]/.test(f.name)), "B1 every factor: Chinese name first, English code as a grey ≥12px subscript, one-sentence intuition");
    ok(await page.$eval('#gcLabRoad [data-lab-road="1"]', (e) => e.classList.contains("done")), "B1 opening the ten-item check-up ticks Lv.1");
    const teach = await page.$eval("#gcLabTeach", (e) => e.textContent);
    ok(/平时练习册/.test(teach) && /空 11 天/.test(teach) && /期末没见过的真题卷/.test(teach) && /撞大运的水分/.test(teach), "B1 the teaching copy uses the workbook → 11-day gap → final exam analogy");
    const naked = await page.evaluate(() => {
      // 裸缩写：页面上出现 RSV20 / CORD20 / ALPHA54 / Rank IC / DSR 的可见文字节点，同一块文字里必须带着中文
      const bad = [];
      const walker = document.createTreeWalker(document.getElementById("viewQuantLab"), NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (!/(RSV20|CORD20|ALPHA54|Rank IC|DSR)/.test(t.textContent)) continue;
        const host = t.parentElement.closest("li, tr, p, option, header, summary, label") || t.parentElement;
        if (!host.getClientRects().length && host.tagName !== "OPTION") continue;
        if (!/[一-龥]{2,}/.test(host.textContent)) bad.push(host.textContent.trim().slice(0, 40));
      }
      return bad;
    });
    ok(naked.length === 0, "B1 no bare English abbreviation without Chinese beside it: " + naked.slice(0, 3).join(" | "));

    // B2 中文积木
    const lego0 = await page.evaluate(() => ({ what: Array.from(document.querySelectorAll("#gcLegoWhat option")).map((o) => o.textContent), win: Array.from(document.querySelectorAll("#gcLegoWin option")).map((o) => o.value), ref: Array.from(document.querySelectorAll("#gcLegoRef option")).map((o) => o.textContent), aboveEditor: document.getElementById("gcLego").getBoundingClientRect().top < document.getElementById("gcForgeExpr").getBoundingClientRect().top, words: document.querySelectorAll("#gcLegoOut .gc-lego-words li").length }));
    ok(lego0.what.join("|") === "缩量回踩地板|放量突破前高|大盘跌它抗跌|波动越缩越紧|连续尾盘吸筹" && lego0.win.join("|") === "3|5|10|20" && lego0.ref.join("|") === "自身 20 日常态|沪深300 大盘" && lego0.aboveEditor && lego0.words >= 2, "B2 the Lego composer offers 5 phenomena × 4 windows × 2 references above the formula box");
    await page.selectOption("#gcLegoWhat", "resilient");
    await page.selectOption("#gcLegoWin", "10");
    await page.selectOption("#gcLegoRef", "hs300");
    const lego = await page.evaluate(() => ({ expr: document.getElementById("gcForgeExpr").value, name: document.getElementById("gcForgeName").value, plain: document.querySelector("#gcLegoOut .gc-lego-plain").textContent, words: Array.from(document.querySelectorAll("#gcLegoOut .gc-lego-words li")).map((li) => li.querySelector("code").textContent + " ⇒ " + li.querySelector("span").textContent), parsed: window.GuanChaoForge.core.parse(document.getElementById("gcForgeExpr").value).ok, msgTone: document.getElementById("gcForgeMsg").getAttribute("data-tone") }));
    ok(lego.expr === "(close / delay(close, 10) - 1) - (hs300 / delay(hs300, 10) - 1)" && lego.parsed && lego.msgTone === "ok", "B2 three clicks assemble a valid formula into the editor: " + lego.expr);
    ok(/大盘跌它抗跌/.test(lego.plain) && /最近 10 天/.test(lego.plain) && /沪深300/.test(lego.plain) && lego.words.length === 3 && lego.words.every((w) => /[一-龥]{4,}/.test(w)) && /10 天/.test(lego.words[0]), "B2 the breakdown reads piece by piece in plain Chinese: " + lego.words[0]);
    await page.click("[data-lego-use]");
    await page.waitForFunction(() => document.querySelector("#gcForgeTry .gc-forge-row"), null, { timeout: 30000 });
    // 沪深300 的日线是点了「跟沪深300 比」才去取的；取到之后榜会重算，灯从未核验变成红 / 黄 / 绿
    await page.waitForFunction(() => window.GuanChaoForge.core.hs300Of(window.LanShuApp.getState().data), null, { timeout: 15000 });
    await page.click("[data-forge-try]");
    await page.waitForFunction(() => { const r = document.querySelector("#gcForgeTry .gc-forge-row"); return r && /^(GREEN|YELLOW|RED)$/.test(r.getAttribute("data-light")); }, null, { timeout: 30000 });
    const tryCard = await page.$eval("#gcForgeTry .gc-forge-row", (e) => ({ light: e.getAttribute("data-light"), text: e.innerText }));
    ok(/^(GREEN|YELLOW|RED)$/.test(tryCard.light) && /大盘跌它抗跌·10天·比沪深300/.test(tryCard.text), "B2 the composed block is examined on the frozen out-of-sample exam and gets a lamp: " + tryCard.light);
    const roadNow = await page.$$eval("#gcLabRoad [data-lab-road]", (els) => els.map((e) => e.classList.contains("done")));
    ok(roadNow[1] && roadNow[2], "B2 composing ticks Lv.2 and the exam ticks Lv.3: " + roadNow.join(","));
    const split = await page.innerText("#gcForgeSplit");
    ok(/平时练习册/.test(split) && /空出 11 个交易日/.test(split) && /期末没见过的真题卷/.test(split), "B2 the exam split is told with the same analogy: " + split.slice(0, 80));

    // B3 云端静默模拟盘：一键报名
    const paper0 = await page.evaluate(() => ({ head: document.querySelector("#gcPaper h3").textContent, groups: Array.from(document.querySelectorAll("#gcPaperPick optgroup")).map((g) => g.label + ":" + g.children.length), cap: document.getElementById("gcPaperCap").value, caps: Array.from(document.querySelectorAll("#gcPaperCap option")).map((o) => o.value).join("|"), lead: document.getElementById("gcPaperLead").textContent }));
    ok(paper0.head === "我的云端静默模拟盘" && paper0.cap === "100000" && paper0.caps === "50000|100000|200000" && paper0.groups.some((x) => /内置战法.*:4/.test(x)) && paper0.groups.some((x) => /内置十项因子.*:10/.test(x)) && paper0.groups.some((x) => /积木模板:6/.test(x)), "B3 the panel lists presets, the ten built-ins and the templates; capital defaults to 10 万: " + paper0.groups.join(" / "));
    ok(/还没有模拟盘/.test(paper0.lead), "B3 an empty account says so: " + paper0.lead);
    await page.selectOption("#gcPaperPick", "preset:box_dip_cmf");
    await page.click("[data-paper-enroll]");
    await page.waitForFunction(() => { const s = window.GuanChaoQuantLabPaper.state; return !s.busy && s.data && s.data.slots.length === 1 && s.data.slots[0].startDate; }, null, { timeout: 60000 });
    const slot = await page.evaluate(() => {
      const s = window.GuanChaoQuantLabPaper.state.data.slots[0];
      const el = document.querySelector("#gcPaperSlots .gc-paper-slot");
      return { s, text: el.innerText, note: document.getElementById("gcPaperNote").textContent, rev: window.GuanChaoQuantLabPaper.state.data.rev, lots: s.pendingOrders.every((o) => o.shares % 100 === 0 && o.shares >= 100), locked: el.querySelectorAll(".gc-paper-list.locked li").length };
    });
    ok(slot.s.name === "跌到箱底、有资金接" && slot.s.capital === 100000 && slot.s.cash === 100000 && slot.s.positions.length === 0 && slot.s.trades.length === 0 && slot.s.equity.length === 1 && slot.s.equity[0].eq === 100000, "B3 enrolment starts at capital with no back-filled trade: " + JSON.stringify(slot.s.summary));
    ok(/^\d{4}-\d{2}-\d{2}$/.test(slot.s.startDate) && slot.s.lastSettled === slot.s.startDate && slot.s.universe.length >= 20 && slot.s.universe.length <= 24, "B3 the baseline is the latest settled session (" + slot.s.startDate + "), universe " + slot.s.universe.length);
    ok(slot.lots && slot.locked === slot.s.pendingOrders.length && slot.s.pendingOrders.every((o) => o.side === "BUY" && o.signalDate === slot.s.startDate && o.lockedAtMs > 0 && o.stop > 0 && o.stop < o.refClose && (o.refClose - o.stop) / o.refClose <= 0.07 + 1e-9 && /止损/.test(o.reason)), "B3 next-session orders are locked, in 100-share lots, each with a stop no farther than 7% (" + slot.s.pendingOrders.length + " orders)");
    ok(/从 \d{4}-\d{2}-\d{2} 收盘起跑/.test(slot.text) && /100,000\.00/.test(slot.text) && /沪深300/.test(slot.text) && /明日已锁定委托/.test(slot.text) && /虚拟持仓/.test(slot.text), "B3 the slot card shows equity vs CSI 300, holdings and locked orders");
    ok(/已报名/.test(slot.note), "B3 the note confirms in plain words: " + slot.note.slice(0, 80));
    ok(await page.$eval('#gcLabRoad [data-lab-road="4"]', (e) => e.classList.contains("done")), "B3 enrolling ticks Lv.4");
    // 重复结算：没有新的交易日，一个字都不变
    await page.click("[data-paper-settle]");
    await page.waitForFunction(() => !window.GuanChaoQuantLabPaper.state.busy && /已经结算到最新|已结算到/.test(document.getElementById("gcPaperNote").textContent), null, { timeout: 30000 });
    const again = await page.evaluate(() => ({ rev: window.GuanChaoQuantLabPaper.state.data.rev, slot: JSON.stringify(Object.assign({}, window.GuanChaoQuantLabPaper.state.data.slots[0], { summary: null })) }));
    ok(again.rev === slot.rev && again.slot === JSON.stringify(Object.assign({}, slot.s, { summary: null })), "B3 settling again on the same session changes nothing (rev stays " + slot.rev + ")");
    // 导出 QMT / PTrade 策略契约
    await page.click("[data-paper-export]");
    const contract = JSON.parse(await page.$eval("#gcPaperSlots [data-paper-json] textarea", (e) => e.value));
    ok(contract.schema === "guanchao.paper.contract/v1" && contract.sizing.boardLot === 100 && contract.sizing.maxStopDistancePct === 7 && contract.costs.roundTripPct === 0.3 && contract.timing.tPlus1 === true && contract.exit.length === 3 && contract.strategy.rules.length === 3 && contract.universe.length === slot.s.universe.length && contract.pendingOrders.length === slot.s.pendingOrders.length, "B3 the QMT / PTrade contract carries rules, board-lot sizing, stops, costs and the locked orders");
    // 从体检榜一键丢进模拟盘（内置因子）：带语法树的自建因子契约
    await page.click('#gcForgeBoard [data-paper-add="template:' + (await page.evaluate(() => window.GuanChaoForge.core.TEMPLATES[0].id)) + '"]');
    await page.waitForFunction(() => { const s = window.GuanChaoQuantLabPaper.state; return !s.busy && s.data && s.data.slots.length === 2 && s.data.slots[1].startDate; }, null, { timeout: 60000 });
    const two = await page.evaluate(() => { const P = window.GuanChaoPaper, s = window.GuanChaoQuantLabPaper.state.data.slots[1]; return { kind: s.strategy.kind, expr: s.strategy.expr, ast: !!P.exportContract(s, { forge: window.GuanChaoForge.core }).strategy.ast, cards: document.querySelectorAll("#gcPaperSlots .gc-paper-slot").length }; });
    ok(two.kind === "template" && two.expr && two.ast && two.cards === 2, "B3 one click on a leaderboard row enrols a template factor; its contract includes the formula AST");

    // B4 账本隔离：模拟盘只写 paper:<账户>
    const ledgerAfter = await api("/api/portfolio?account=" + ACCOUNT);
    // 存过账本：两次读必须逐字节相同；没存过（rev 0）时边缘返回一份空白默认账本，只有 updatedAt 是当次请求的时刻
    const stable = (t) => (/"rev":0[,}]/.test(t) ? t.replace(/"updatedAt":"[^"]*"/, '"updatedAt":"-"') : t);
    ok(ledgerBefore.status === 200 && ledgerAfter.status === 200 && stable(ledgerAfter.text) === stable(ledgerBefore.text), "B4 the edge ledger record for this account reads the same before and after paper trading");
    const cloud = JSON.parse((await api("/api/paper?account=" + ACCOUNT)).text);
    ok(cloud.ok && cloud.slots.length === 2 && cloud.account === ACCOUNT, "B4 the paper record lives under its own key and is served by /api/paper");
    const forged = await api("/api/paper?account=" + ACCOUNT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "settle", baseRev: cloud.rev, slots: [{ id: cloud.slots[0].id, cash: 9999999, pendingOrders: [] }], pendingOrders: [], equity: [{ d: "2026-01-01", eq: 9999999 }] }) });
    const afterForge = JSON.parse((await api("/api/paper?account=" + ACCOUNT)).text);
    ok(forged.status === 200 && afterForge.rev === cloud.rev && JSON.stringify(afterForge.slots) === JSON.stringify(cloud.slots), "B4 a request that tries to upload cash / orders / equity changes nothing");
    const stale = await api("/api/paper?account=" + ACCOUNT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", slotId: cloud.slots[0].id, baseRev: cloud.rev - 1 }) });
    ok(stale.status === 412, "B4 a stale baseRev is refused with 412: " + stale.status);
    // 移除要点两次
    await page.click('[data-paper-remove="' + cloud.slots[1].id + '"]');
    ok((await page.evaluate(() => window.GuanChaoQuantLabPaper.state.data.slots.length)) === 2 && /再点一次确认移除/.test(await page.innerText('[data-paper-remove="' + cloud.slots[1].id + '"]')), "B3 removing asks for a second click");
    await page.click('[data-paper-remove="' + cloud.slots[1].id + '"]');
    await page.waitForFunction(() => !window.GuanChaoQuantLabPaper.state.busy && window.GuanChaoQuantLabPaper.state.data.slots.length === 1, null, { timeout: 30000 });
    ok(true, "B3 the second click removes the slot");
    const desk = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth }));
    ok(desk.overflow <= 0, "B desktop quant lab: no horizontal overflow");
    ok(errors.length === 0, "B no page errors: " + errors.slice(0, 3).join(" | "));
    await ctx.close();
  }

  /* ================= C. 手机 390px：量化因子（有一个模拟盘在跑） ================= */
  {
    const { ctx, page, errors } = await open(browser, Object.assign({}, devices["iPhone 13"], { viewport: { width: 390, height: 844 } }));
    await page.evaluate(() => window.LanShuApp.switchView("viewQuantLab"));
    await page.waitForFunction(() => document.querySelector("#viewQuantLab.active #gcForgeBoard .gc-forge-row") && document.querySelector("#gcPaperSlots .gc-paper-slot"), null, { timeout: 30000 });
    await page.evaluate(() => { document.getElementById("gcLabFactors").open = true; document.getElementById("gcPaper").scrollIntoView(); });
    await page.waitForFunction(() => document.querySelectorAll("#gcLabFactorBox [data-lab-factor]").length === 10);
    const m = await page.evaluate(() => {
      let min = 99, who = "";
      document.querySelectorAll("#viewQuantLab *").forEach((el) => {
        if (!el.getClientRects().length) return;
        if (!Array.from(el.childNodes).some((x) => x.nodeType === 3 && x.textContent.trim())) return;
        const f = parseFloat(getComputedStyle(el).fontSize);
        if (f < min) { min = f; who = el.tagName + "." + el.className + " «" + el.textContent.trim().slice(0, 12) + "»"; }
      });
      return { min, who, overflow: document.documentElement.scrollWidth - innerWidth, dock: window.GuanChaoCoach.dockState(), roadCols: getComputedStyle(document.querySelector("#gcLabRoad ol")).gridTemplateColumns.split(" ").length };
    });
    ok(m.overflow <= 0 && m.min >= 12, "C mobile quant lab: no horizontal overflow (" + m.overflow + "), smallest font " + m.min + "px at " + m.who);
    ok(m.dock === "docked" && m.roadCols === 2, "C on mobile the roadmap folds to two columns and the coach stays docked");
    ok(errors.length === 0, "C no page errors: " + errors.slice(0, 3).join(" | "));
    await ctx.close();
    // 收尾：把这次建的模拟盘清掉，dev server 的内存 KV 回到原样
    const left = JSON.parse((await api("/api/paper?account=" + ACCOUNT)).text);
    for (const s of left.slots || []) await api("/api/paper?account=" + ACCOUNT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", slotId: s.id }) });
  }

  await browser.close();
  if (fails.length) { console.error("[FAIL] v103_flow: " + fails.length + " failed, " + n + " passed"); process.exit(1); }
  console.log("[PASS] v103_flow: " + n + " assertions");
})().catch((e) => { console.error("[FAIL] v103_flow threw: " + (e && e.stack ? e.stack : e)); process.exit(1); });
