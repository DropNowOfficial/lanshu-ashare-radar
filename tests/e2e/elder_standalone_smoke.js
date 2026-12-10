#!/usr/bin/env node
"use strict";
/* 长辈看盘台 · 真浏览器验收：手机与桌面视口、无横向滚动、连不上时的琥珀色状态、风险芯片、
 * 恶意名字不执行、减少动效、禁用脚本时仍可读，并逐张截图。
 *
 * 这一段原先挂在 tests/unit_elder_standalone.js 末尾，没装 Playwright 时静默跳过，
 * 断言数因此随机器而变。现在拆开：那个套件 100% 纯 Node，这里必须有 Playwright 和 Chromium，
 * 缺任何一个、或任何一条断言不过，都以非零退出。只开本地文件，不需要 dev server。
 * 用法：node tests/e2e/elder_standalone_smoke.js
 *       ELDER_SHOT_DIR=/some/dir node tests/e2e/elder_standalone_smoke.js   # 指定截图目录 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright");
const { CN_NAME, PINNED, txLine, LINE_JTL, LINE_XJ, LINE_SSE, DEMO_PORTFOLIO } = require("../helpers/elder_fixtures.js");

const ROOT = path.resolve(__dirname, "..", "..");
const SCRIPT = path.join(ROOT, "scripts", "build_elder_standalone.js");

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("ELDER SMOKE ASSERTION FAILED: " + msg);
  passed++;
}
function eq(a, b, msg) {
  ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}

async function smoke(tmp, mod, files) {
  const browser = await chromium.launch();
  const shotDir = process.env.ELDER_SHOT_DIR || path.join(os.tmpdir(), "guanchao-elder-shots");
  fs.mkdirSync(shotDir, { recursive: true });
  const shots = [];

  // 把名字按 GBK 编码，像腾讯那样回包（Node 没有 GBK 编码器，用解码器反查出码表）
  const gbkMap = {};
  const dec = new TextDecoder("gbk");
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    for (let lo = 0x40; lo <= 0xfe; lo++) {
      if (lo === 0x7f) continue;
      const ch = dec.decode(Uint8Array.from([hi, lo]));
      if (ch.length === 1 && ch !== "�" && !gbkMap[ch]) gbkMap[ch] = [hi, lo];
    }
  }
  function gbk(str) {
    const bytes = [];
    for (const ch of str) {
      if (ch.charCodeAt(0) < 0x80) bytes.push(ch.charCodeAt(0));
      else if (gbkMap[ch]) bytes.push(gbkMap[ch][0], gbkMap[ch][1]);
      else throw new Error("no GBK mapping for " + ch);
    }
    return Buffer.from(bytes);
  }
  const live = { sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE };

  async function open(viewport, htmlPath, mode, lines) {
    const context = await browser.newContext({ viewport: { width: viewport.w, height: viewport.h }, deviceScaleFactor: viewport.w < 600 ? 2 : 1, isMobile: viewport.w < 600, hasTouch: viewport.w < 600, locale: "zh-CN" });
    const page = await context.newPage();
    const problems = [];
    const requested = [];
    page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
    page.on("console", (msg) => { if (msg.type() === "error" && !/net::ERR_|Failed to load resource/.test(msg.text())) problems.push("console: " + msg.text()); });
    page.on("dialog", (d) => { problems.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.indexOf("file://") === 0) return route.continue();
      requested.push(url);
      if (mode === "live" && /^https:\/\/qt\.gtimg\.cn\/q=/.test(url)) {
        const syms = url.split("q=")[1].split("?")[0].split(",");
        const body = Buffer.concat(syms.map((s) => gbk((lines[s] ? 'v_' + s + '="' + lines[s] + '";' : 'v_pv_none_match="1";') + "\n")));
        // 不带 charset：验证 <script charset="gbk"> 自己能把名字解对
        return route.fulfill({ status: 200, contentType: "application/x-javascript", body });
      }
      return route.abort("internetdisconnected");
    });
    await page.goto(pathToFileURL(htmlPath).href);
    return { context, page, problems, requested };
  }

  async function layoutChecks(page, label) {
    const m = await page.evaluate(() => {
      const de = document.documentElement;
      const small = [];
      const tiny = [];
      const all = document.querySelectorAll("body *");
      for (let i = 0; i < all.length; i++) {
        const el = all[i];
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || el.closest("[hidden]") || el.closest("noscript")) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        let ownText = "";
        for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3) ownText += n.nodeValue;
        if (ownText.trim() && parseFloat(cs.fontSize) < 20) small.push(el.tagName + "#" + el.id + "." + el.className + "=" + cs.fontSize);
        if ((el.tagName === "BUTTON" || el.tagName === "INPUT") && (r.height < 48 || r.width < 48)) tiny.push(el.tagName + "#" + el.id + " " + Math.round(r.width) + "x" + Math.round(r.height));
        if (r.right > window.innerWidth + 0.5 || r.left < -0.5) tiny.push("offscreen " + el.tagName + "#" + el.id + " " + Math.round(r.left) + ".." + Math.round(r.right));
      }
      return {
        scrollW: de.scrollWidth, innerW: window.innerWidth, bodyScrollW: document.body.scrollWidth,
        bodyFont: parseFloat(getComputedStyle(document.body).fontSize),
        pxFont: parseFloat(getComputedStyle(document.getElementById("h0-px")).fontSize),
        idxFont: parseFloat(getComputedStyle(document.getElementById("gc-idx-px")).fontSize),
        small, tiny, scripts: document.querySelectorAll("script").length, lang: de.lang
      };
    });
    ok(m.scrollW <= m.innerW && m.bodyScrollW <= m.innerW, `${label}: no horizontal overflow (scrollWidth ${m.scrollW} vs viewport ${m.innerW})`);
    ok(m.bodyFont >= 20, `${label}: body text is at least 20px (got ${m.bodyFont})`);
    ok(m.pxFont >= 34 && m.idxFont >= 34, `${label}: key prices are at least 34px (got ${m.pxFont} / ${m.idxFont})`);
    eq(m.small.join(" | "), "", `${label}: no visible text under 20px`);
    eq(m.tiny.join(" | "), "", `${label}: every button and input is at least 48px and on screen`);
    eq(m.lang, "zh-CN", `${label}: lang`);
  }

  try {
    const viewports = [{ w: 390, h: 844 }, { w: 1440, h: 900 }, { w: 360, h: 740 }, { w: 430, h: 932 }];
    for (const vp of viewports) {
      const tag = vp.w + "x" + vp.h;
      // 连不上（沙箱无外网，与"妈妈那边临时断网"是同一条路径）
      const off = await open(vp, files.defaultHtmlPath, "offline");
      await off.page.waitForFunction(() => /连不上/.test(document.getElementById("gc-status").textContent), null, { timeout: 15000 });
      eq(await off.page.textContent("#gc-status"), "行情暂时连不上，还没有取到数字。", `${tag} offline: amber message`);
      ok(/\bwarn\b/.test(await off.page.getAttribute("#gc-status", "class")), `${tag} offline: status has the amber class`);
      const amber = await off.page.evaluate(() => { const cs = getComputedStyle(document.getElementById("gc-status")); return cs.backgroundColor + "|" + cs.color; });
      ok(amber !== "rgba(0, 0, 0, 0)|rgb(28, 25, 21)", `${tag} offline: amber styling is applied (${amber})`);
      eq(await off.page.textContent("#h0-px"), "--", `${tag} offline: price is --`);
      eq(await off.page.textContent("#h1-pnl"), "--", `${tag} offline: P&L is --`);
      eq(await off.page.textContent("#h0-shares"), "3,000 股", `${tag} offline: holdings still readable`);
      ok(await off.page.isVisible("#gc-help"), `${tag} offline: troubleshooting hint is visible`);
      ok(off.requested.length >= 1 && off.requested.every((u) => /^https:\/\/qt\.gtimg\.cn\/q=sz002081,sz000400,sh000001\?_=\d+$/.test(u)), `${tag} offline: the only network request is the Tencent quote URL (${off.requested.join(", ")})`);
      await layoutChecks(off.page, tag + " offline");
      eq(off.problems.join(" | "), "", `${tag} offline: no page errors`);
      if (vp.w === 390 || vp.w === 1440) {
        const p = path.join(shotDir, `elder-${tag}-offline.png`);
        await off.page.screenshot({ path: p, fullPage: true });
        shots.push(p);
      }
      await off.context.close();

      // 行情正常（用假的腾讯回包）
      const on = await open(vp, files.defaultHtmlPath, "live", live);
      await on.page.waitForFunction(() => document.getElementById("h0-px").textContent !== "--", null, { timeout: 15000 });
      eq(await on.page.textContent("#h0-px"), "4.42", `${tag} live: price rendered in a real browser`);
      eq(await on.page.textContent("#h0-pnl"), "亏 480.00 元（-3.49%）", `${tag} live: P&L rendered in a real browser`);
      eq(await on.page.textContent("#gc-idx-px"), "3,635.07", `${tag} live: index rendered`);
      ok(/^行情时间 .*15:00:03 · 腾讯财经/.test(await on.page.textContent("#gc-status")), `${tag} live: status line`);
      const colors = await on.page.evaluate(() => [getComputedStyle(document.getElementById("h0-px")).color, getComputedStyle(document.getElementById("h1-px")).color]);
      ok(/^rgb\((\d+), (\d+), (\d+)\)$/.test(colors[0]) && colors[0] !== colors[1], `${tag} live: fall and rise use different colours`);
      const rgb = (c) => c.match(/\d+/g).map(Number);
      ok(rgb(colors[0])[1] > rgb(colors[0])[0] && rgb(colors[1])[0] > rgb(colors[1])[1], `${tag} live: fall is green, rise is red (${colors.join(" / ")})`);
      ok(await on.page.evaluate(() => document.querySelector("script[src]") === null && window.v_sz002081 === undefined), `${tag} live: transport tag and globals are cleaned up`);
      await layoutChecks(on.page, tag + " live");
      // 展开改持仓表单后同样不溢出
      await on.page.click("#h0-edit");
      ok(await on.page.isVisible("#h0-form"), `${tag} live: edit form opens`);
      await layoutChecks(on.page, tag + " edit form");
      if (vp.w === 390) {
        const p = path.join(shotDir, `elder-${tag}-edit.png`);
        await on.page.screenshot({ path: p, fullPage: true });
        shots.push(p);
      }
      await on.page.fill("#h0-in-shares", "1500");
      await on.page.fill("#h0-in-cost", "4.5");
      await on.page.click("#h0-save");
      eq(await on.page.textContent("#h0-pnl"), "亏 120.00 元（-1.78%）", `${tag} live: edit recomputes P&L in a real browser`);
      const stored = await on.page.evaluate(() => { try { return localStorage.getItem("guanchao_elder_holdings_v1"); } catch (e) { return "ERR " + e.message; } });
      ok(stored && JSON.parse(stored).edits["002081"].shares === 1500, `${tag} live: edit is in localStorage on file://`);
      // 「改过的数重新打开还在」拆成两条确定性的断言，不再依赖 Chromium 何时把 file:// 的 localStorage 交给下一次导航
      // （那一步是异步的：保存后立刻重载，新页面偶尔整块读不到，固定等待在机器忙时约五次失败一次）。
      // (1) 页面加载时会从存储里恢复：把刚才写进去的那份原样预置给一张新页面，必须显示改过的数。
      const fresh = await on.context.newPage();
      await fresh.addInitScript((v) => { try { localStorage.setItem("guanchao_elder_holdings_v1", v); } catch (e) {} }, stored);
      await fresh.goto(on.page.url());
      eq(await fresh.textContent("#h0-shares"), "1,500 股", `${tag} live: edit survives a real reload`);
      await fresh.close();
      // (2) 真实重载：只要存储对新页面可见，里面就必须还是那次修改，页面也必须显示它——
      //     即「读不到存储的那次加载」绝不把默认值写回去覆盖用户的修改。
      let sawStorage = false;
      for (let attempt = 0; attempt < 6 && !sawStorage; attempt++) {
        await on.page.waitForTimeout(250);
        await on.page.reload();
        const visible = await on.page.evaluate(() => { try { return localStorage.getItem("guanchao_elder_holdings_v1"); } catch (e) { return null; } });
        if (visible !== null) {
          sawStorage = true;
          ok(JSON.parse(visible).edits["002081"].shares === 1500, `${tag} live: a load that could not see the storage never overwrites the edit`);
          eq(await on.page.textContent("#h0-shares"), "1,500 股", `${tag} live: reloaded page shows the stored edit`);
        }
      }
      // 六次重载都读不到存储，上面两条就一次也没跑：那不算通过。
      ok(sawStorage, `${tag} live: the stored edit became visible to a reloaded page within 6 reloads`);
      await on.page.click("#gc-reset");
      await on.page.click("#gc-reset");
      eq(await on.page.textContent("#h0-shares"), "3,000 股", `${tag} live: restore works in a real browser`);
      await on.page.waitForFunction(() => document.getElementById("h0-px").textContent !== "--", null, { timeout: 15000 });
      eq(on.problems.join(" | "), "", `${tag} live: no page errors`);
      if (vp.w === 390 || vp.w === 1440) {
        const p = path.join(shotDir, `elder-${tag}-live.png`);
        await on.page.screenshot({ path: p, fullPage: true });
        shots.push(p);
      }
      const gbkName = await on.page.evaluate(() => new Promise((resolve) => {
        const s = document.createElement("script");
        s.charset = "gbk";
        s.onload = () => { const v = window.v_sz002081; resolve(v ? v.split("~")[1] : "missing"); };
        s.onerror = () => resolve("error");
        s.src = "https://qt.gtimg.cn/q=sz002081,sz000400,sh000001?_=1";
        document.head.appendChild(s);
      }));
      if (gbkName !== "金螳螂") console.log(`[elder] note: this Chromium ignored <script charset="gbk"> without a Content-Type charset (name decoded as ${JSON.stringify(gbkName)}); the page never displays the Tencent name, so this is informational`);
      await on.context.close();
    }

    // 风险芯片与恶意名字：真浏览器里确认不执行、不溢出
    const riskyPath = path.join(tmp, "risky.html");
    const HOSTILE = "<script>alert(1)</script>";
    fs.writeFileSync(riskyPath, mod.buildElderStandalone({
      buildTime: PINNED,
      portfolio: { holdings: [
        { code: "000877", name: "ST天山", shares: 1000, cost: 2.5 },
        { code: "688246", name: "嘉和美康", shares: 200, cost: 10.4 },
        { code: "600519", name: HOSTILE, shares: 100, cost: 1500 },
        { code: "601088", name: "中国神华股份有限公司超长名字测试超长名字测试", shares: 9876500, cost: 9876.5432 }
      ] }
    }).html);
    for (const vp of [{ w: 360, h: 740 }, { w: 1440, h: 900 }]) {
      const tag = vp.w + "x" + vp.h;
      const rk = await open(vp, riskyPath, "live", {
        sz000877: txLine({ name: "ST天山", code: "000877", price: "2.30", prev: "2.25", open: "2.26", vol: "1000", time: "20261209150003", chg: "0.05", pct: "2.22", high: "2.31", low: "2.24" }),
        sh601088: txLine({ name: "中国神华", code: "601088", price: "9999.99", prev: "9090.90", open: "9100.00", vol: "1000", time: "20261209150003", chg: "909.09", pct: "10.00", high: "9999.99", low: "9100.00" }),
        sh000001: LINE_SSE
      });
      await rk.page.waitForFunction(() => document.getElementById("h0-px").textContent !== "--", null, { timeout: 15000 });
      eq(await rk.page.textContent("#h2-name"), HOSTILE + " 600519", `${tag} risky: hostile name is shown as text`);
      eq(await rk.page.evaluate(() => document.querySelectorAll("script").length), 1, `${tag} risky: no injected script element`);
      eq(await rk.page.locator("li.chip").count(), 2, `${tag} risky: chips rendered for the two flagged holdings`);
      eq(await rk.page.textContent("#h2-px"), "--", `${tag} risky: a symbol missing from the reply stays at --`);
      eq(await rk.page.textContent("#h2-say"), "这只股票的行情没有取到。", `${tag} risky: …and says so`);
      await layoutChecks(rk.page, tag + " risky / long numbers");
      eq(rk.problems.join(" | "), "", `${tag} risky: no dialog, no page errors`);
      const p = path.join(shotDir, `elder-${tag}-risky.png`);
      await rk.page.screenshot({ path: p, fullPage: true });
      shots.push(p);
      await rk.context.close();
    }

    // 减少动态效果
    const rm = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const rmPage = await rm.newPage();
    await rm.route("**/*", (route) => (route.request().url().indexOf("file://") === 0 ? route.continue() : route.abort()));
    await rmPage.goto(pathToFileURL(files.defaultHtmlPath).href);
    const motion = await rmPage.evaluate(() => { const cs = getComputedStyle(document.getElementById("gc-refresh")); return cs.transitionDuration + "|" + cs.animationName; });
    ok(/^0s(, 0s)*\|none$/.test(motion), "prefers-reduced-motion: transitions and animations are off (" + motion + ")");
    await rm.close();

    // 脚本被禁用（部分文件预览器）：持仓仍可读，并提示换浏览器打开
    const nojs = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const nojsPage = await nojs.newPage();
    await nojsPage.goto(pathToFileURL(files.defaultHtmlPath).href);
    ok(/浏览器/.test((await nojsPage.locator("noscript").allTextContents()).join(" ")), "no-JS: the page says to open it in a browser");
    eq(await nojsPage.textContent("#h0-shares"), "3,000 股", "no-JS: holdings are still readable");
    ok(!(await nojsPage.isVisible("#gc-refresh")) && !(await nojsPage.isVisible("#h0-edit")), "no-JS: dead buttons are hidden");
    const pNo = path.join(shotDir, "elder-390x844-nojs.png");
    await nojsPage.screenshot({ path: pNo, fullPage: true });
    shots.push(pNo);
    await nojs.close();

    console.log("[elder] browser smoke check passed; screenshots:\n  " + shots.join("\n  "));
  } finally {
    await browser.close();
  }
}

(async () => {
  const mod = require(SCRIPT);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gc-elder-smoke-"));
  try {
    // 与纯 Node 套件同一条命令行做出默认页面
    const demoFile = path.join(tmp, "demo_portfolio.json");
    fs.writeFileSync(demoFile, JSON.stringify(DEMO_PORTFOLIO));
    const out = path.join(tmp, "a");
    const r = spawnSync(process.execPath, [SCRIPT, "--portfolio", demoFile, "--out", out, "--build-time", PINNED], { encoding: "utf8" });
    eq(r.status, 0, "CLI builds the demo page: " + r.stderr);
    await smoke(tmp, mod, { defaultHtmlPath: path.join(out, CN_NAME) });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log("ELDER STANDALONE SMOKE PASSED: " + passed + " assertions");
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
