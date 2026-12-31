#!/usr/bin/env node
"use strict";
/* 页面级账本无损回放：把账本记录放进本测试自己起的本机开发服务器（内存 KV），
 * 用真实页面打开、切到该用户、经页面自己的保存通道写两次（加一只自选、再拿掉），然后把 KV 里的记录和原件逐字段比。
 * 默认用合成账本；GUANCHAO_PRIVATE_LEDGER=<文件1>,<文件2> 时回放真实账本的本机副本。
 * 只连本机；输出只有条数与是否一致，差异只报字段路径（六位数字打码）。 */
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const demo = require("../fixtures/demo_ledger.js");
const { mask, diff } = require("../helpers/ledger_diff.js");
const { watchErrors } = require("./page_errors.js");
const ROOT = path.join(__dirname, "../..");
const BASE = "http://127.0.0.1:8795";
let n = 0;
const fails = [];
const ok = (c, m) => {
  n++;
  if (!c) {
    fails.push(m);
    console.log("[FAIL] " + m);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FOUNDING = { "lanshu-master": "主理人实战账本", "family-elder": "外婆/家人关爱账本" };
/* 线上记录都是页面自己写的：成本价只留到分（成本池按分存，才是真数），两个创始用户键的 label 是 Worker 盖的固定名字。
 * 合成账本照这个样子整理一遍再回放。 */
const cents = (x) => +Number(x).toFixed(2);
const asLive = (r) => Object.assign({}, r, { label: FOUNDING[r.account], holdings: r.holdings.map((h) => Object.assign({}, h, { cost: cents(h.cost), bareAvgYuan: cents(h.bareAvgYuan) })) });
const priv = (process.env.GUANCHAO_PRIVATE_LEDGER || "").split(",").map((s) => s.trim()).filter(Boolean);
const records = priv.length
  ? priv.map((f) => JSON.parse(fs.readFileSync(f, "utf8")))
  : [demo.masterRecord(), demo.elderRecord()].map(asLive);
const kind = priv.length ? "private ledger" : "synthetic ledger";
const cloud = async (acct) => (await fetch(BASE + "/api/portfolio?account=" + acct)).json();
const PROBE = "000001"; // 临时加进自选再拿掉的代码

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, "scripts/dev_server.js"), "--port", "8795", "--mock-upstream"], { stdio: "ignore" });
  let browser = null;
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(BASE + "/api/health")).ok) break;
      } catch (e) {}
      await sleep(150);
    }
    const originals = {};
    for (const rec of records) {
      const body = Object.assign({}, rec, { baseRev: 0 });
      delete body.rev;
      delete body.ok;
      const r = await fetch(BASE + "/api/portfolio?account=" + rec.account, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error("seed failed " + r.status);
      originals[rec.account] = rec;
      const d0 = diff(rec, await cloud(rec.account), "", [], true);
      ok(d0.length === 0, kind + " " + (Object.keys(originals).length) + ": stored through the Worker with every field unchanged" + (d0.length ? " — differs at " + mask(d0.slice(0, 6).join("; ")) : ""));
    }
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    const puts = [];
    page.on("response", (r) => {
      if (r.request().method() !== "GET" && /\/api\/portfolio\?/.test(r.url())) puts.push({ account: new URL(r.url()).searchParams.get("account"), status: r.status() });
    });
    await page.route("**/*", (route) => (route.request().url().startsWith(BASE) || /^(data|blob|about):/.test(route.request().url()) ? route.continue() : route.abort()));
    await page.goto(BASE + "/?appendix=1", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.LanShuApp && window.GuanChaoVault && window.LanShuApp.getState().cloudReadyFor, null, { timeout: 10000 });
    let idx = 0;
    for (const acct of Object.keys(originals)) {
      idx++;
      const rec = originals[acct];
      const tag = kind + " " + idx + " (" + rec.holdings.length + " holdings, " + rec.holdings.reduce((a, h) => a + (h.lots || []).length, 0) + " lots)";
      await page.evaluate((k) => window.LanShuApp.switchAccount(k), acct);
      await page.waitForFunction((k) => {
        const s = window.LanShuApp.getState();
        return s.ledgerOwner === k && s.cloudReadyFor === k;
      }, acct, { timeout: 10000 });
      const onPage = await page.evaluate(() => window.LanShuApp.getState().holdings.map((h) => ({ code: h.code, shares: h.shares, cost: h.cost, lots: (h.lots || []).length })));
      const want = rec.holdings.map((h) => ({ code: h.code, shares: h.shares, cost: h.cost, lots: (h.lots || []).length }));
      const dPage = diff(want, onPage, "page", [], false);
      ok(dPage.length === 0, tag + ": the page shows the same codes, share counts, costs and lot counts as the record" + (dPage.length ? " — differs at " + mask(dPage.slice(0, 6).join("; ")) : ""));
      const hadProbe = (rec.stars || []).indexOf(PROBE) >= 0;
      puts.length = 0;
      for (const step of ["add", "remove"]) {
        const before = puts.length;
        await page.evaluate(([code, add]) => {
          const s = window.LanShuApp.getState();
          if (add) s.stars.add(code);
          else s.stars.delete(code);
          window.LanShuApp.saveAndSync();
        }, [PROBE, step === "add" ? !hadProbe : hadProbe]);
        for (let i = 0; i < 60 && puts.length === before; i++) await sleep(100);
        await sleep(300);
      }
      ok(puts.length >= 2 && puts.every((p) => p.status === 200 && p.account === acct), tag + ": the page saved twice through its own channel and the Worker accepted both (" + puts.map((p) => p.status).join(",") + ")");
      const after = await cloud(acct);
      const dAfter = diff(Object.assign({}, rec, { stars: undefined }), Object.assign({}, after, { stars: undefined }), "", [], true);
      ok(dAfter.length === 0, tag + ": after two page saves the record in KV still carries every original field unchanged" + (dAfter.length ? " — differs at " + mask(dAfter.slice(0, 8).join("; ")) : ""));
      const sA = (rec.stars || []).slice().sort().join(","), sB = (after.stars || []).slice().sort().join(",");
      ok(sA === sB, tag + ": the watch list is back to exactly what it was");
      ok(Number(after.rev) >= 3, tag + ": rev moved forward by the two saves (now " + after.rev + ")");
    }
    ok(errors.length === 0, "no page errors during the replay: " + errors.slice(0, 2).map(mask).join(" | "));
    await ctx.close();
  } catch (e) {
    ok(false, "ledger replay crashed: " + mask(String((e && e.message) || e).slice(0, 300)));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log((fails.length ? "[FAIL] ledger_replay: " + fails.length + " failure(s) of " + n : "[PASS] ledger_replay: " + n + " assertions") + (priv.length ? " (" + priv.length + " private ledger file(s), local only)" : ""));
  process.exit(fails.length ? 1 : 0);
})();
