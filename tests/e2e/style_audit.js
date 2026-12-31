#!/usr/bin/env node
"use strict";
/* 真机样式审计（需要 Playwright 与本地 dev server）：
 *   node tests/e2e/style_audit.js [baseUrl] [--min 12] [--json out.json] [--shots dir] [--all] [--gate] [--verbose]
 * 对每个视口 × 每个页面状态，统计：DOM 节点总数、首屏内节点数、可见文字里计算字号小于阈值的元素数、字号种类数。
 * 只连 baseUrl（默认 http://127.0.0.1:8788），绝不访问线上。 */
const { chromium, devices } = require("playwright");
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
const base = args.find((a) => /^http/.test(a)) || "http://127.0.0.1:8788";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) {
  console.error("style_audit only runs against a local dev server");
  process.exit(2);
}
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const MIN = Number(opt("--min", "12"));
const shots = opt("--shots", "");
const VIEWPORTS = [
  { name: "desktop", ctx: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
  { name: "mobile", ctx: Object.assign({}, devices["iPhone 13"], { viewport: { width: 390, height: 844 } }) },
];
// 页面状态：名称 + 进入方式（在页面里执行）。新界面的入口加在这里即可。
// --all：tests/e2e/style_states.json 里登记的全部状态（三个去处的每个分区、搜索、菜单、教程、讲堂、长辈版）
const STATES = JSON.parse(opt("--states", "null")) || (args.includes("--all") ? JSON.parse(fs.readFileSync(path.join(__dirname, "style_states.json"), "utf8")) : [{ name: "home", js: "" }]);
/* 状态专用的接口样本。时间按运行时刻现算：外盘读数过期就不出结论，写死日期的样本过几天就失效。
 * severe_global：隔夜美韩芯片与纳指重挫 + VIX 飙升的夜晚（2026-12-10 那一晚的读数），今晚简报首屏出高危横幅。 */
const FIXTURES = {
  severe_global: () => {
    const us = new Date(Date.now() - 9 * 3600e3).toISOString();
    const kr = new Date(Date.now() - 3 * 3600e3).toISOString();
    const g = (key, name, chgPct, asOf, price) => ({ key, name, market: "隔夜外盘", price: price === undefined ? null : price, chgPct, chgBasis: "prev_daily_close", asOf });
    return { match: /\/api\/global/, body: { ok: true, source: "style_audit_fixture", items: [g("SOX", "费城半导体 SOX", -4.69, us), g("NDX", "纳斯达克 100", -3.25, us), g("VIX", "VIX 恐慌指数", 26.53, us, 26.23), g("SKHYNIX", "SK海力士", -7.49, kr), g("SAMSUNG", "三星电子", -3.1, kr), g("KOSPI", "韩国 KOSPI", -2.2, kr)] } };
  },
};
function probe(min) {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    }
    return true;
  };
  const all = document.querySelectorAll("body *");
  const sizes = new Map();
  const small = [];
  let inView = 0, textEls = 0;
  for (const el of all) {
    if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0 && r.height > 0) inView++;
    let own = "";
    for (const c of el.childNodes) if (c.nodeType === 3) own += c.textContent;
    own = own.trim();
    if (!own || !vis(el)) continue;
    textEls++;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    const k = String(Math.round(fs * 10) / 10);
    sizes.set(k, (sizes.get(k) || 0) + 1);
    if (fs < min - 0.01) small.push({ fs, text: own.slice(0, 18), sel: el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "") });
  }
  return { nodes: all.length, inView, textEls, overflowX: Math.max(0, document.documentElement.scrollWidth - innerWidth), layoutW: innerWidth, small: small.length, smallSample: small.slice(0, 12), distinctSizes: sizes.size, sizes: Object.fromEntries(Array.from(sizes.entries()).sort((a, b) => Number(a[0]) - Number(b[0]))) };
}
(async () => {
  const br = await chromium.launch();
  const out = [];
  for (const vp of VIEWPORTS) {
    for (const theme of ["light", "dark"]) {
      if (vp.name === "mobile" && theme === "dark" && !args.includes("--mobile-dark")) continue;
      const ctx = await br.newContext(vp.ctx);
      const pg = await ctx.newPage();
      const errs = [];
      const foreign = [];
      require("./page_errors.js").watchErrors(pg, errs);
      pg.on("request", (r) => { if (/workers\.dev|pages\.dev|github\.io/.test(r.url())) foreign.push(r.url()); });
      await pg.addInitScript((t) => { try { localStorage.setItem("guanchao_theme_v1", t); localStorage.setItem("lanshu_theme", t === "dark" ? "ink" : "paper"); } catch (e) {} }, theme);
      await require("./mock_market.js").installMarket(pg, { live: !process.argv.includes("--offline") });
      await pg.goto(base + "/?appendix=1", { waitUntil: "domcontentloaded" });
      await pg.waitForTimeout(2600);
      if (theme === "dark") {
        await pg.evaluate(() => { if (!/ink|dark/.test(document.documentElement.getAttribute("data-theme") || "")) { const b = document.getElementById("btnTheme"); if (b) b.click(); } });
        await pg.waitForTimeout(300);
      }
      for (const st of STATES) {
        if (st.fixture) {
          /* 这个状态要一份特定的接口应答（现成的数据走不到）：先挂路由，再整页重载，然后才执行 js */
          const fx = FIXTURES[st.fixture]();
          await pg.route(fx.match, (route) => route.fulfill({ status: 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(fx.body) }));
          await pg.reload({ waitUntil: "domcontentloaded" });
          await pg.waitForTimeout(2600);
        }
        if (st.js) { await pg.evaluate(st.js); await pg.waitForTimeout(st.wait || 700); }
        const m = await pg.evaluate(probe, MIN);
        const row = Object.assign({ viewport: vp.name, theme, state: st.name, pageErrors: errs.length, foreignRequests: foreign.length }, m);
        out.push(row);
        if (shots) { fs.mkdirSync(shots, { recursive: true }); await pg.screenshot({ path: path.join(shots, [vp.name, theme, st.name].join("-") + ".png") }); }
        console.log([row.viewport, row.theme, row.state].join("/") + " nodes=" + row.nodes + " inView=" + row.inView + " textEls=" + row.textEls + " <" + MIN + "px=" + row.small + " sizes=" + row.distinctSizes + " overflowX=" + row.overflowX + " errors=" + row.pageErrors + " foreign=" + row.foreignRequests);
        if (args.includes("--verbose") && row.small) console.log("   " + row.smallSample.map((s) => s.fs + "px " + s.sel + " “" + s.text + "”").join("\n   "));
      }
      await ctx.close();
    }
  }
  await br.close();
  const j = opt("--json", "");
  if (j) fs.writeFileSync(j, JSON.stringify(out, null, 1));
  /* 页面比视口宽（手机上会整体缩小显示），或布局宽度被撑得比设备宽，都算不过关 */
  const bad = out.filter((r) => r.small > 0 || r.pageErrors > 0 || r.foreignRequests > 0 || r.overflowX > 1 || (r.viewport === "mobile" && r.layoutW !== 390));
  if (args.includes("--gate") && bad.length) { console.error("STYLE AUDIT GATE FAILED on " + bad.length + " state(s)"); process.exit(1); }
})();
