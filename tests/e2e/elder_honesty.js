"use strict";
/* 适老页（#/elder）的诚实性：页面上每一条“今天”的话都要有当天的数据撑着。
 *   - 新闻只来自真实快讯（带时间），没取到就写未核验；写死的旧新闻不许再冒充今天
 *   - 横幅、外盘条、朗读稿里不出现写死的数字
 *   - 持仓卡的“明天怎么做”和今晚简报出自同一份内核剧本
 * 只连本机 dev server（node scripts/dev_server.js --port 8788 --mock-upstream）。 */
const { chromium } = require("playwright");
const { installBriefScenario, FIX } = require("./brief_scenario.js");
const BASE = process.env.GC_BASE || "http://127.0.0.1:8788";
let n = 0;
const fails = [];
const ok = (c, m) => {
  n++;
  if (!c) {
    fails.push(m);
    console.log("[FAIL] " + m);
  }
};
const FROZEN = ["重磅政策研报", "海关总署", "量子概念", "1.56万亿", "1.55万亿", "社保基金买股票类资产", "+5.23%", "中国银河证券策略团队"];
(async () => {
  const b = await chromium.launch();
  const open = async (opts) => {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e.message).slice(0, 160)));
    await p.addInitScript(() => {
      window.__spoken = [];
      window.SpeechSynthesisUtterance = function (t) {
        this.text = t;
      };
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { cancel() {}, speak(u) { window.__spoken.push(u.text); } } });
    });
    await installBriefScenario(p, { account: "family-elder", lead: opts.lead || "real" });
    if (opts.catDown) await p.route(/\/api\/catalyst/, (r) => r.fulfill({ status: 502, contentType: "application/json", body: '{"ok":false,"error":"down"}' }));
    await p.goto(BASE + "/#/elder", { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(5000);
    const text = (sel) => p.evaluate((s) => (document.querySelector(s) ? document.querySelector(s).innerText : null), sel);
    return { p, ctx, errs, text };
  };

  // A) 真实样本：快讯取得到，外盘是线上 v4.1.0 的真实应答（没有行情时间 → 未核验）
  const A = await open({});
  ok((await A.p.evaluate(() => document.body.classList.contains("elder-active"))) === true, "#/elder opens the elder page");
  const banner = await A.text("#elderMarketBanner");
  ok(banner && !/万亿/.test(banner), "banner carries no hard-coded turnover figure");
  ok(banner && !/安心拿着即可/.test(banner), "banner has no unconditional reassurance");
  ok(banner && /20 ?日均线/.test(banner) && /(上方|下方|未核验)/.test(banner), "banner states where the index sits against its 20-day line (or says unverified)");
  const news = await A.text("#elderNewsList");
  ok(news && FROZEN.every((s) => !news.includes(s)), "none of the frozen 'today' stories is on the page: " + FROZEN.filter((s) => news && news.includes(s)).join(","));
  const t688 = FIX.catalysts.sh688203.type2.map((x) => x.title);
  const t034 = FIX.catalysts.sz000034.type2.map((x) => x.title);
  ok(news && t688.some((t) => news.includes(t)), "688203's real flashes are listed verbatim");
  ok(news && t034.some((t) => news.includes(t)), "000034's real flashes are listed verbatim");
  const stamped = await A.p.evaluate(() => Array.from(document.querySelectorAll('#elderNewsList [data-elder-src="flash"]')).map((el) => el.innerText));
  ok(stamped.length >= 2 && stamped.every((s) => /\d{2}-\d{2} \d{2}:\d{2}/.test(s)), "every flash line carries its own timestamp (" + stamped.length + ")");
  const leadCard = await A.text('#elderNewsList [data-elder-src="lead"]');
  ok(leadCard && /未核验/.test(leadCard) && !/[+−-]\d+(\.\d+)?%/.test(leadCard), "overseas lead: the real v4.1.0 payload has no quote times → the card says unverified and prints no percentage");
  const strip = await A.text("#elderAntiTrapPanel");
  ok(strip && /KOSPI\s*--/.test(strip.replace(/\n/g, " ")) && /海力士\s*--/.test(strip.replace(/\n/g, " ")), "overseas strip: unverified legs print -- instead of an archived number");
  ok(strip && /VIX\s*[\d.]+\s*（[^）]*(存档|未核验)/.test(strip.replace(/\n/g, " ")), "overseas strip: a VIX figure without a quote time is marked unverified (or dated as an archive value)");
  ok(strip && /两融[^。]*存档|存档[^。]*两融/.test(strip.replace(/\n/g, " ")), "retail-heat card dates its archived inputs");
  // 持仓卡 = 内核剧本
  const cmp = await A.p.evaluate(() => {
    const st = LanShuApp.getState();
    const sim = LanShuApp.getSim();
    const out = [];
    st.holdings.forEach((h) => {
      const row = sim.stocks.find((s) => s.code === h.code) || { code: h.code, name: h.name };
      const pb = GuanChaoKernel.playbookFor(row, h);
      const card = document.querySelector('#elderPortfolioCards [data-elder-code="' + h.code + '"]');
      out.push({ code: h.code, status: pb.status, first: pb.lines && pb.lines[0] ? pb.lines[0].when : null, inv: pb.invalidation, text: card ? card.innerText : null });
    });
    return out;
  });
  ok(cmp.length === 2 && cmp.every((c) => c.text), "each holding has an elder card");
  ok(cmp.every((c) => c.status !== "OK" || (c.first && c.text && c.text.includes(c.first))), "the card's next-session script is the kernel playbook line verbatim (same as Tonight's Brief)");
  ok(cmp.every((c) => c.text && !/耐心持有观察|安心持有；|不用急着频繁买卖/.test(c.text)), "no 'hold and watch' filler on holding cards");
  // 朗读稿
  await A.p.click("#btnElderSpeakAll");
  await A.p.waitForTimeout(300);
  const spoken = await A.p.evaluate(() => window.__spoken.join(" | "));
  ok(spoken.length > 40, "the read-aloud button produces a script");
  ok(!/71\.38|21\.83|1\.31|巴菲特|嘉和美康|鼎智科技|五成以内|注意防守/.test(spoken), "read-aloud script has no hard-coded figures, frozen names or filler");
  ok(/未核验/.test(spoken), "read-aloud script says the overseas lead is unverified tonight");
  ok(A.errs.length === 0, "no page errors (A): " + A.errs.join(" | "));
  await A.ctx.close();

  // B) 快讯接口挂了 → 写未核验，不拿旧新闻充数
  const B = await open({ catDown: true });
  const newsB = await B.text("#elderNewsList");
  ok(newsB && FROZEN.every((s) => !newsB.includes(s)) && t688.every((t) => !newsB.includes(t)), "catalyst API down: no stories are shown, frozen or otherwise");
  ok(newsB && (newsB.match(/未核验/g) || []).length >= 2, "catalyst API down: each holding's news says unverified");
  ok(B.errs.length === 0, "no page errors (B): " + B.errs.join(" | "));
  await B.ctx.close();

  // C) 外盘带行情时间（版式演示数据）→ 外盘卡与今晚简报同一个结论
  const C = await open({ lead: "demo" });
  const leadC = await C.p.evaluate(() => {
    const L = GuanChaoKernel.leadFor();
    const el = document.querySelector('#elderNewsList [data-elder-src="lead"]');
    return { status: L.status, label: L.label, text: el ? el.innerText : "" };
  });
  ok(leadC.status === "OK" && leadC.text.includes(leadC.label), "with timestamped overseas data the lead card prints the kernel's verdict (" + leadC.label + ")");
  const stripC = ((await C.text("#elderAntiTrapPanel")) || "").replace(/\n/g, " ");
  ok(/KOSPI\s*[−-]1\.50?%/.test(stripC), "overseas strip shows the verified KOSPI move");
  ok(/VIX\s*[\d.]+\s*（[^）]*存档，不是今天/.test(stripC), "no VIX in the feed → the archive value is shown with its date and 'not today'");
  ok(C.errs.length === 0, "no page errors (C): " + C.errs.join(" | "));
  await C.ctx.close();

  await b.close();
  if (fails.length) {
    console.log("[FAIL] elder_honesty: " + fails.length + " of " + n + " assertions failed");
    process.exit(1);
  }
  console.log("[PASS] elder_honesty: " + n + " assertions");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
