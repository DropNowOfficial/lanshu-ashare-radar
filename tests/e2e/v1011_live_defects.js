"use strict";
/* V10.1.1 · 线上核到的三处界面缺陷，一处一段，全部用 2026-12-10 的真实抓取样本（brief_scenario）。
 *   ③ 池外持仓（日线没取到、没能接入股票池）在右栏被说成「宽基指数或退市对照样本」
 *   ④ 适老页持仓卡抬头的保护价（17.28）和它自己下面的步骤（收盘守住 19.50）对不上
 *   ⑤ 手机上手动刷新行情弹出调试口吻的提示盖住底部；顶栏电报条没接 /api/flashes，断线时也不说「未核验」
 * 只连本机 dev server（node scripts/dev_server.js --port 8788 --mock-upstream）。 */
const { chromium } = require("playwright");
const { installBriefScenario } = require("./brief_scenario.js");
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
const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
// 页面时钟固定在北京 2026-12-10 21:30。一条当晚的、一条前一天上午的（早就过期了）
const FLASHES = {
  ok: true,
  source: "财联社电报",
  items: [
    { id: "cls_1", date: "2026-12-10", time: "21:20:05", title: "当晚快讯", content: "当晚快讯：存储芯片合约价继续上调。", brief: "", level: "B", url: "https://www.cls.cn/detail/1" },
    { id: "cls_2", date: "2026-12-10", time: "20:55:40", title: "当晚快讯二", content: "当晚快讯二：两市成交额较上一日放大。", brief: "", level: "C", url: "https://www.cls.cn/detail/2" },
    { id: "cls_0", date: "2026-12-09", time: "09:15:00", title: "旧闻", content: "旧闻：这是前一天上午的电报，不该再滚动出来。", brief: "", level: "C", url: "https://www.cls.cn/detail/0" },
  ],
};
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const open = async (opts) => {
    const ctx = await b.newContext({ viewport: opts.viewport });
    const p = await ctx.newPage();
    require("./page_errors.js").watchErrors(p, errs);
    await installBriefScenario(p, { account: "family-elder" });
    const hits = { flashes: 0 };
    await p.route(/\/api\/flashes/, (route) => {
      hits.flashes++;
      return opts.flashes === "down" ? json(route, { ok: false, items: [], error: "down" }, 502) : json(route, FLASHES);
    });
    // 000034 的日线取不到：它就接不进股票池，一直是「池外持仓」（线上就是这样出现的）
    if (opts.offPool) await p.route(/\/api\/kline\?[^#]*code=sz000034/, (route) => json(route, { ok: false, error: "upstream_http_502" }, 502));
    await p.goto(BASE + (opts.hash ? "/?appendix=1" + opts.hash.replace(/^\//, "") : "/?appendix=1"), { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(5000);
    return { p, ctx, hits };
  };

  // ④ 适老页：抬头的保护价就是步骤里正在用的那条守线
  {
    const { p, ctx } = await open({ viewport: { width: 1440, height: 900 }, hash: "/#/elder" });
    const card = await p.evaluate(() => {
      const c = document.querySelector('[data-elder-code="688203"]');
      return c ? c.innerText : "";
    });
    const head = /安心防守保护价：\s*([0-9.]+)\s*元/.exec(card);
    const hold = /收盘守住\s*([0-9.]+)/.exec(card);
    ok(hold && hold[1] === "19.50", "688203 (sealed limit-up, runner): the script's active guard line is 19.50 (got " + (hold && hold[1]) + ")");
    ok(head && hold && head[1] === hold[1], "688203: the header protection price equals the guard line in its own script (header " + (head && head[1]) + " vs script " + (hold && hold[1]) + ")");
    ok(/17\.28/.test(card) && /最后底线|认错线/.test(card), "688203: the final floor 17.28 is still stated, as the last line, not as the header price");
    const card34 = await p.evaluate(() => {
      const c = document.querySelector('[data-elder-code="000034"]');
      return c ? c.innerText : "";
    });
    const head34 = /安心防守保护价：\s*([0-9.]+)\s*元/.exec(card34);
    ok(head34 && head34[1] === "23.44" && /收盘跌破 23\.44/.test(card34), "000034 (no higher guard in its script): header stays at the stop 23.44");
    await ctx.close();
  }

  // ③ + ⑤ 手机宽度的专业页
  {
    const { p, ctx, hits } = await open({ viewport: { width: 390, height: 844 }, offPool: true });
    await p.evaluate(() => window.LanShuApp.jumpTo("000034"));
    await p.waitForTimeout(3500);
    const st = await p.evaluate(() => {
      const s = window.LanShuApp.getState();
      return { active: s.activeCode, inPool: (window.LanShuApp.getSim().stocks || []).some((x) => x.code === "000034"), live: !!(s.liveQuotes["000034"] && s.liveQuotes["000034"].price > 0), box: document.getElementById("rUnifiedSwingPlanBox").innerText };
    });
    ok(st.active === "000034" && st.inPool === false && st.live === true, "precondition: 000034 is the open stock, has a live quote, and is NOT in the pool (active " + st.active + ", inPool " + st.inPool + ", live " + st.live + ")");
    ok(!/宽基指数|退市对照/.test(st.box), "off-pool holding is not called an index or a delisted sample: " + st.box.slice(0, 60));
    ok(/未核验/.test(st.box) && /持仓 600股/.test(st.box), "off-pool holding with no daily bars gets the kernel's unverified card, with its position: " + st.box.slice(0, 80));
    await p.evaluate(() => window.LanShuApp.jumpTo("sh000300"));
    await p.waitForTimeout(1500);
    const idxBox = await p.evaluate(() => document.getElementById("rUnifiedSwingPlanBox").innerText);
    ok(/宽基指数/.test(idxBox), "a real index still gets the index notice");

    // ⑤-a 顶栏电报条：取的是 /api/flashes，过期的不滚动
    ok(hits.flashes >= 1, "the page asks /api/flashes (" + hits.flashes + ")");
    const seen = [];
    for (let k = 0; k < 4; k++) {
      seen.push(await p.evaluate((idx) => {
        window.LanShuApp.getState().tickerIdx = idx;
        window.LanShuApp.rerender();
        return document.getElementById("jin10HeadlineBtn").innerText;
      }, k));
    }
    ok(seen.some((t) => t.includes("存储芯片合约价继续上调")) && seen.some((t) => t.includes("两市成交额较上一日放大")), "ticker rotates through tonight's flashes from /api/flashes: " + seen[0].slice(0, 40));
    ok(seen.every((t) => !t.includes("旧闻") && !/12-09/.test(t)), "a flash from the previous morning never appears in the ticker");
    ok(seen.every((t) => /^\[\d{2}:\d{2}\]/.test(t)), "each ticker line starts with its own time");
    const badge = await p.evaluate(() => document.getElementById("jin10LiveBadge").innerText);
    ok(/财联社/.test(badge) && !/金十/.test(badge), "the badge names the source that actually answered (got " + badge + ")");

    // ⑤-b 手机上手动刷新行情：不弹成功提示（状态栏已经写着来源和延迟），更没有「单飞引擎」这种调试口吻
    await p.evaluate(() => document.getElementById("btnManualSync").click());
    let toasts = [];
    for (let k = 0; k < 12; k++) {
      await p.waitForTimeout(150);
      toasts.push(await p.evaluate(() => {
        const t = document.getElementById("toastEl");
        return t.classList.contains("show") ? t.innerText : "";
      }));
    }
    ok(toasts.every((t) => !/单飞|已通过.*同步/.test(t)), "phone: manual refresh shows no sync debug toast (saw: " + toasts.filter(Boolean)[0] + ")");
    ok(await p.evaluate(() => /ms|极速|待直连/.test(document.getElementById("feedStatus").innerText)), "phone: the feed status line still shows the source and latency");
    await ctx.close();
  }

  // ⑤-b 桌面：手动刷新有一句人话的确认，不带调试词
  {
    const { p, ctx } = await open({ viewport: { width: 1440, height: 900 } });
    await p.evaluate(() => document.getElementById("btnManualSync").click());
    let got = "";
    for (let k = 0; k < 20 && !got; k++) {
      await p.waitForTimeout(150);
      got = await p.evaluate(() => {
        const t = document.getElementById("toastEl");
        return t.classList.contains("show") ? t.innerText : "";
      });
    }
    ok(/行情已刷新/.test(got) && !/单飞|引擎/.test(got), "desktop: manual refresh confirms in plain words (got: " + got + ")");
    await ctx.close();
  }

  // ⑤-a 断线：快讯接口不通 → 「快讯未核验」，不留旧字
  {
    const { p, ctx } = await open({ viewport: { width: 390, height: 844 }, flashes: "down" });
    const t = await p.evaluate(() => [document.getElementById("jin10HeadlineBtn").innerText.trim(), document.getElementById("jin10LiveBadge").innerText]);
    ok(t[0] === "快讯未核验", "flashes unreachable → the ticker says 快讯未核验 (got " + t[0] + ")");
    ok(!/12-09|实时直连/.test(t.join(" ")), "…with no stale date and no 'live' badge (" + t[1] + ")");
    await ctx.close();
  }

  ok(errs.length === 0, "no page errors: " + errs.slice(0, 3).join(" | "));
  await b.close();
  console.log(fails.length ? "\n" + fails.length + " FAILED of " + n : "\n=== V10.1.1 LIVE DEFECTS E2E PASSED: " + n + " / " + n + " ===");
  if (!fails.length) {
    const { spawnSync } = require("child_process");
    const r = spawnSync(process.execPath, [require("path").join(__dirname, "v11_family_home.js")], { stdio: "inherit", env: process.env });
    if (r.status !== 0) process.exit(r.status || 1);
  }
  process.exit(fails.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
