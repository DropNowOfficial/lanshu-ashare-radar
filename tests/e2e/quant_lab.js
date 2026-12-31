#!/usr/bin/env node
"use strict";
/* 浏览器级：量化因子三步向导。只打本地开发服务器；统计用仓库内置日线（公开行情），账本是合成演示账本。
 *   1. 顶上三步条；四个战法用大白话，不带英文代号、不带写死的胜率
 *   2. 灯和那句带数字的话与引擎输出逐项一致；严格数学（11 日禁运、T+1、0.30%、Bailey DSR）写在“怎么算的”里
 *   3. 反面教材 → 红灯 + 不下单；条件越试越多，页面会记数
 *   4. 命中名单写明数据日期，点一下进图表；底线和图表页是同一个数
 *   5. 十项体检一项一句话；公式和 GitHub 出处只在抽屉里
 * 用法：node tests/e2e/quant_lab.js [--base http://127.0.0.1:8788] */
const { chromium, devices } = require("playwright");
const { installBriefScenario } = require("./brief_scenario.js");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("--base", "http://127.0.0.1:8788");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) { console.error("refusing non-local base: " + BASE); process.exit(2); }
let n = 0;
const fails = [];
const ok = (c, m) => { if (c) n++; else { fails.push(m); console.error("[FAIL] " + m); } };
const BANNED = /震荡观望|关注量能|注意控制风险|等待方向|谨慎操作|仅供参考/;
const NOW = "2026-12-11T10:15:00+08:00";

async function open(browser, ctxOpts) {
  const ctx = await browser.newContext(ctxOpts || {});
  const page = await ctx.newPage();
  const errors = [];
  let writes = 0;
  require("./page_errors.js").watchErrors(page, errors);
  await installBriefScenario(page, { now: NOW, market: { quotes: {} } });
  page.on("request", (req) => { if (/\/api\/portfolio/.test(req.url()) && req.method() !== "GET") writes++; });
  await page.goto(BASE + "/?appendix=1", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.LanShuApp && window.GuanChaoQuantLab && window.LanShuApp.getState().cloudReadyFor);
  await page.evaluate(() => window.LanShuApp.switchView("viewQuantLab"));
  await page.waitForSelector("#gcLabLight .gc-lab-lamp");
  return { ctx, page, errors, writes: () => writes };
}
/* 页面外独立重算一遍：同一个引擎、同一组规则，页面上的数必须和它一致 */
const engineRead = (page, presetId, trials) =>
  page.evaluate(([id, m]) => {
    const q = window.SwingQuantEngine, k = window.GuanChaoKernel, ds = window.LanShuApp.getState().data;
    const rules = q.FACTOR_COMBO_PRESETS.find((p) => p.id === id).rules;
    const combo = q.scanCustomFactorCombo(ds, rules, m);
    const r = k.core.labRead({ presetId: id, combo, barsAsOf: ds.as_of_date, nowMs: Date.now() });
    return { light: r.light, label: r.lightLabel, headline: r.headline, next: r.next, step: r.step, n: combo.historicalCount, hits: combo.liveHits.map((h) => h.code), asOf: ds.as_of_date, dsr: combo.overfit.dsrPct, stat: combo.horizonStats[5] };
  }, [presetId, trials]);

(async () => {
  const browser = await chromium.launch();
  try {
    {
      const s = await open(browser, { viewport: { width: 1440, height: 900 } });
      const { page } = s;
      // ---------- 1. 三步条 + 大白话战法 ----------
      const steps = await page.$$eval("#gcLabSteps [data-lab-step] b", (els) => els.map((e) => e.textContent.trim()));
      ok(steps.join("|") === "① 选战法|② 看灯|③ 进图表定止损", "three-step human bar: " + steps.join("|"));
      const presets = await page.$$eval("#gcLabPick [data-lab-preset]", (els) => els.map((e) => ({ id: e.getAttribute("data-lab-preset"), text: e.innerText.replace(/\s+/g, " "), on: e.classList.contains("on") })));
      ok(presets.length === 4 && presets[0].on && presets.filter((p) => p.on).length === 1, "four presets, the first one active");
      ok(presets.every((p) => !/[A-Za-z]{2,}/.test(p.text) && !/\d+\s*%/.test(p.text)), "preset cards carry no Latin jargon and no hardcoded win rate: " + presets.map((p) => p.text.slice(0, 12)).join(" / "));
      const pickText = await page.innerText("#gcLabPick");
      ok(/20日箱体水位在 10% ～ 42% 之间/.test(pickText) && /收盘资金站队不低于 0\.04/.test(pickText) && /离20日均价远近不低于 −2\.0%/.test(pickText), "the active rules are spelled out in plain Chinese");
      // ---------- 2. 灯与引擎一致 ----------
      const want = await engineRead(page, "box_dip_cmf", 1);
      const lamp = await page.$eval("#gcLabLight .gc-lab-lamp", (e) => ({ light: e.getAttribute("data-light"), text: e.textContent.trim() }));
      ok(lamp.light === want.light && lamp.text === want.label && ["GREEN", "YELLOW", "RED"].indexOf(lamp.light) >= 0, "lamp = Kernel verdict on the engine's own output: " + JSON.stringify(lamp));
      const lightText = (await page.innerText("#gcLabLight")).replace(/\s+/g, " ");
      ok(want.n > 30 && lightText.indexOf(want.headline) >= 0 && new RegExp("出现 " + want.n + " 次").test(want.headline) && /来回扣 0\.30% 费用/.test(want.headline), "headline on the page is the falsifiable sentence, with the engine's sample count (" + want.n + ")");
      ok(lightText.indexOf(want.next) >= 0, "the next action is on the page: " + want.next);
      ok((await page.$eval("#gcLabSteps [aria-current=step]", (e) => e.getAttribute("data-lab-step"))) === String(want.step), "the step bar highlights the step the verdict points at (" + want.step + ")");
      ok((await page.$eval("#gcLabLight .gc-lab-how", (e) => e.open)) === false, "the maths is folded by default");
      await page.click("#gcLabLight .gc-lab-how > summary");
      const how = (await page.innerText("#gcLabLight .gc-lab-how")).replace(/\s+/g, " ");
      ok(/最近 11 个交易日的信号不进统计/.test(how) && /T\+1/.test(how) && /扣 0\.30%/.test(how) && new RegExp("Bailey DSR）扣掉这部分水分，现在是 " + String(want.dsr).replace(".", "\\.") + "%").test(how), "strict maths is stated in the drawer: embargo 11, T+1, 0.30% friction, Bailey DSR " + want.dsr + "%");
      ok((await page.$$eval("#gcLabLight .gc-lab-how [data-gate]", (els) => els.map((e) => e.textContent.trim()))).every((t) => /^(通过|勉强|不通过)$/.test(t)) && (await page.$$eval("#gcLabLight .gc-lab-how [data-gate]", (e) => e.length)) === 3, "three gates, each with a plain verdict");
      ok(new RegExp(want.stat.winRate.toFixed(1) + "%").test(lightText), "the 5-day net win rate shown is the engine's (" + want.stat.winRate.toFixed(1) + "%)");
      // ---------- 4. 命中名单 ----------
      const hitsText = (await page.innerText("#gcLabHits")).replace(/\s+/g, " ");
      ok(new RegExp("日线数据截至 " + want.asOf + " 收盘").test(hitsText) && /不是今天的实时盘面/.test(hitsText), "hit list names the bar date and says it is not today's live tape: " + hitsText.slice(0, 80));
      ok(!/今日\(12-09\)|今日（12-09）/.test(await page.innerText("#gcLab")), "the frozen 'today (12-09)' label is gone");
      const hitCodes = await page.$$eval("#gcLabHits [data-lab-hit]", (els) => els.map((e) => e.getAttribute("data-lab-hit")));
      ok(hitCodes.join(",") === want.hits.join(","), "hit list = engine live hits (" + want.hits.length + ")");
      if (want.hits.length) {
        const code = want.hits[0];
        const row = await page.$eval('#gcLabHits [data-lab-hit="' + code + '"]', (e) => e.innerText.replace(/\s+/g, " "));
        const stop = await page.evaluate((c) => { const k = window.GuanChaoKernel; const w = window.LanShuApp.getState().data.watchlist.find((x) => x.code === c); return k.fmtStop(w); }, code);
        ok(row.indexOf("底线 " + stop) >= 0 && new RegExp(want.asOf + " 收盘价").test(row), "a hit shows the Kernel stop (" + stop + ") and which price it used: " + row);
        await page.click('#gcLabHits [data-lab-hit="' + code + '"] [data-jump-code]');
        const st = await page.evaluate(() => ({ view: document.querySelector(".view-panel.active").id, code: window.LanShuApp.getState().activeCode }));
        ok(st.view === "viewChart" && st.code === code, "one click on a hit opens its chart: " + JSON.stringify(st));
        await page.evaluate(() => window.LanShuApp.switchView("viewQuantLab"));
      } else ok(/没有股票同时满足这几条/.test(hitsText), "no hit → the page says so");
      // ---------- 3. 反面教材 → 红灯；试的次数会记 ----------
      await page.click('#gcLabPick [data-lab-preset="overfit_demo_warn"]');
      const red = await engineRead(page, "overfit_demo_warn", 2);
      const lamp2 = await page.$eval("#gcLabLight .gc-lab-lamp", (e) => e.getAttribute("data-light"));
      ok(lamp2 === red.light && (red.light === "RED" || red.light === "GREY"), "the counter-example preset is not usable: " + lamp2);
      const t2 = (await page.innerText("#gcLabLight")).replace(/\s+/g, " ");
      ok(red.light === "RED" ? /不要用这组条件下单/.test(t2) : /未核验/.test(t2), "…and the page says not to trade it");
      ok((await page.$eval("#gcLabSteps [aria-current=step]", (e) => e.getAttribute("data-lab-step"))) === "1", "the guide sends you back to step 1");
      await page.click("#gcLabCustom > summary");
      ok(/已经试了 2 组条件/.test(await page.innerText("#gcLabCustom")), "the page counts how many combinations were tried this session");
      const rulesBefore = await page.$$eval("#gcLabPick .gc-lab-rule", (e) => e.length);
      await page.click("#gcLabPick [data-lab-del='0']");
      ok((await page.$$eval("#gcLabPick .gc-lab-rule", (e) => e.length)) === rulesBefore - 1 && /已经试了 3 组条件/.test(await page.innerText("#gcLabCustom")), "removing a condition recomputes and counts as another try");
      await page.selectOption("#gcLabFactor", "RSI14");
      await page.selectOption("#gcLabOp", "<=");
      await page.fill("#gcLabVal", "40");
      await page.click("#gcLabPick [data-lab-add]");
      ok(/涨跌力气占比不高于 40/.test(await page.innerText("#gcLabPick")) && (await page.$eval("#gcLabCustom", (e) => e.open)), "adding a condition shows it in plain Chinese and keeps the builder open");
      // ---------- 5. 体检 / 相似 / 公式抽屉 ----------
      ok((await page.innerText("#gcLabFactorBox")).trim() === "" && (await page.innerText("#gcLabFormulaBox")).trim() === "", "drawers render nothing until opened");
      const visible = (await page.evaluate(() => Array.from(document.querySelectorAll("#gcLab a[href*='github.com']")).filter((a) => a.getClientRects().length).length));
      ok(visible === 0, "no GitHub link is visible outside the formula drawer");
      await page.click("#gcLabFactors > summary");
      await page.waitForSelector("#gcLabFactorBox [data-lab-factor]");
      // V10.3：每项先写中文名和大白话；英文代号只允许出现在名字后面那个灰色小角标（sub.gc-fcode）里，正文里一个都没有
      const facts = await page.$$eval("#gcLabFactorBox [data-lab-factor]", (els) => els.map((e) => {
        const subs = Array.from(e.querySelectorAll("sub.gc-fcode"));
        const code = subs.length === 1 ? subs[0].textContent : "";
        const text = Array.from(e.querySelectorAll("*")).filter((n) => !n.closest("sub.gc-fcode")).reduce((acc, n) => acc + Array.from(n.childNodes).filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" "), Array.from(e.childNodes).filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" "));
        return { id: e.getAttribute("data-lab-factor"), code, text: text.replace(/\s+/g, " ").trim() };
      }));
      ok(facts.length === 10 && facts.every((f) => f.code === f.id && f.text.length > 20 && !/[A-Za-z]{3,}/.test(f.text)), "ten factor one-liners: plain Chinese, the Latin code only as the grey subscript: " + facts[0].text);
      const startOn = await page.$eval("#gcLabStock", (e) => e.value);
      ok(startOn === (want.hits.length ? want.hits[0] : "000034"), "the health check starts on the stock you just opened, else on the ledger's first holding: " + startOn);
      ok(/^★ /.test(await page.$eval("#gcLabStock option", (e) => e.textContent)), "ledger stocks are listed first and starred in the picker");
      await page.click("#gcLabAnalogs > summary");
      await page.waitForSelector("#gcLabAnalogBox table");
      const an = (await page.innerText("#gcLabAnalogBox")).replace(/\s+/g, " ");
      ok(/最像的 8 次/.test(an) && /已扣 0\.30% 费用，最近 11 个交易日不参与/.test(an) && /(绿灯|黄灯|红灯|未核验)/.test(an), "similar-history drawer states the same friction and embargo and carries its own light");
      await page.click("#gcLabFormula > summary");
      await page.waitForSelector("#gcLabFormulaBox table");
      const links = await page.$$eval("#gcLabFormulaBox a", (els) => els.map((a) => a.href));
      ok(links.length === 8 && links.every((h) => /^https:\/\/github\.com\//.test(h)), "formula drawer keeps the 8 GitHub sources");
      ok(/RSV20/.test(await page.innerText("#gcLabFormulaBox")) && /20日箱体水位/.test(await page.innerText("#gcLabFormulaBox")), "formula drawer maps each plain name to its code and formula");
      const all = await page.innerText("#gcLab");
      ok(!BANNED.test(all), "no fence-sitting phrases in the lab");
      ok(!/2026-12-0[89]/.test(all.replace(new RegExp(want.asOf, "g"), "")), "no frozen archive date other than the bundled bars' own date");
      ok(s.writes() === 0, "the lab writes nothing to the ledger");
      ok(s.errors.length === 0, "no page errors (desktop): " + s.errors.join(" | "));
      await s.ctx.close();
    }
    // ---------- 手机夜间 ----------
    {
      const s = await open(browser, Object.assign({}, devices["iPhone 13"], { colorScheme: "dark" }));
      const { page } = s;
      for (const id of ["gcLabFactors", "gcLabAnalogs", "gcLabFormula"]) await page.click("#" + id + " > summary");
      await page.click("#gcLabCustom > summary");
      await page.click("#gcLabLight .gc-lab-how > summary");
      await page.waitForSelector("#gcLabFormulaBox table");
      const small = await page.evaluate(() => Array.from(document.querySelectorAll("#gcLab *")).filter((e) => Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim()) && e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => (e.className || e.tagName) + ":" + getComputedStyle(e).fontSize).slice(0, 5));
      ok(small.length === 0, "no text under 12px in the lab (mobile, every drawer open): " + small.join(" "));
      const tiny = await page.evaluate(() => Array.from(document.querySelectorAll("#gcLab button, #gcLab summary, #gcLab select, #gcLab input")).filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 40).map((e) => (e.className || e.tagName) + ":" + Math.round(e.getBoundingClientRect().height)).slice(0, 5));
      ok(tiny.length === 0, "tap targets are at least 40px tall on a phone: " + tiny.join(" "));
      ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, "no horizontal page scroll on a phone");
      ok(s.errors.length === 0, "no page errors (mobile dark): " + s.errors.join(" | "));
      await s.ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (fails.length) { console.error("quant_lab: " + fails.length + " FAILED, " + n + " passed"); process.exit(1); }
  console.log("[PASS] quant_lab: " + n + " assertions");
})().catch((e) => { console.error(e); process.exit(1); });
