#!/usr/bin/env node
"use strict";
/* U9 · 多用户金库浏览器级验收。只打本测试自己起的两个本机开发服务器（内存 KV，合成账本）：
 *   - 开放服务器：用户目录自动识别、乐观切换 <50ms、慢请求不串户、慢写入不串户、新建用户、微信长辈叮嘱
 *   - 口令服务器：没口令不显示任何持仓、错口令、对口令、刷新后记住、一键锁定这台设备
 * 用法：node tests/e2e/vault_flow.js */
const { spawn } = require("child_process");
const path = require("path");
const { chromium } = require("playwright");
const demo = require("../fixtures/demo_ledger.js");
const ROOT = path.join(__dirname, "../..");
const OPEN = "http://127.0.0.1:8791";
const LOCKED = "http://127.0.0.1:8792";
const PIN = "2468";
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
const servers = [];
function start(port, extra) {
  const p = spawn(process.execPath, [path.join(ROOT, "scripts/dev_server.js"), "--port", String(port), "--mock-upstream"].concat(extra || []), { stdio: "ignore" });
  servers.push(p);
  return p;
}
async function waitUp(base) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(base + "/api/health");
      if (r.ok) return r.json();
    } catch (e) {}
    await sleep(150);
  }
  throw new Error("dev server did not start: " + base);
}
const hdr = (pin) => Object.assign({ "Content-Type": "application/json" }, pin ? { "X-GuanChao-Pin": pin } : {});
async function seed(base, rec, pin) {
  const body = Object.assign({}, rec, { baseRev: 0 });
  delete body.rev;
  const r = await fetch(base + "/api/portfolio?account=" + rec.account, { method: "PUT", headers: hdr(pin), body: JSON.stringify(body) });
  if (!r.ok) throw new Error("seed failed " + rec.account + " " + r.status + " " + (await r.text()).slice(0, 200));
}
const cloud = async (base, acct, pin) => (await fetch(base + "/api/portfolio?account=" + acct, { headers: hdr(pin) })).json();
/* 成本按“分”比（账本本来就只存到分），分笔逐字段比 */
const shape = (rec) => JSON.stringify((rec.holdings || []).map((h) => [h.code, h.shares, Math.round(h.cost * 100), h.lots || []]));
const MASTER_CODES = demo.masterHoldings().map((h) => h.code);
const ELDER_CODES = demo.elderHoldings().map((h) => h.code);
async function newPage(browser, base, ctxOpts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] }, ctxOpts || {}));
  const page = await ctx.newPage();
  const errors = [];
  const puts = [];
  require("./page_errors.js").watchErrors(page, errors);
  page.on("request", (r) => {
    if (r.method() !== "GET" && /\/api\/portfolio\?/.test(r.url())) {
      let body = null;
      try {
        body = JSON.parse(r.postData() || "null");
      } catch (e) {}
      puts.push({ account: new URL(r.url()).searchParams.get("account"), body });
    }
  });
  await page.route("**/*", (route) => (route.request().url().startsWith(base) || /^(data|blob):/.test(route.request().url()) ? route.continue() : route.abort()));
  return { ctx, page, errors, puts };
}
const state = (page) =>
  page.evaluate(() => {
    const s = window.LanShuApp.getState();
    return { codes: (s.holdings || []).map((h) => h.code), owner: s.ledgerOwner, acct: window.GuanChaoVault.account(), status: window.GuanChaoVault.status(), users: window.GuanChaoVault.users().map((u) => u.key + ":" + u.label), sw: document.querySelector("#gcUserSwitch .gc-user-name").textContent, elder: document.body.classList.contains("elder-active") };
  });
const same = (a, b) => JSON.stringify(a.slice().sort()) === JSON.stringify(b.slice().sort());
const settled = (page, acct, codes) => page.waitForFunction(([a, c]) => {
  const s = window.LanShuApp.getState();
  return s.ledgerOwner === a && s.cloudReadyFor === a && JSON.stringify((s.holdings || []).map((h) => h.code).sort()) === JSON.stringify(c.slice().sort());
}, [acct, codes], { timeout: 8000 });
/* 长辈大字版里顶栏不显示，切换器在大字页自己的页头上 */
const mountOf = async (page) => ((await page.evaluate(() => document.body.classList.contains("elder-active"))) ? "#gcUserSwitchElder" : "#gcUserSwitch");
const pick = async (page, key) => {
  const m = await mountOf(page);
  await page.click(m + " [data-vault=menu]");
  await page.click(m + ' [data-vault-user="' + key + '"]');
};

(async () => {
  start(8791);
  start(8792, ["--admin-pin", PIN]);
  const h1 = await waitUp(OPEN);
  const h2 = await waitUp(LOCKED);
  ok(h1.vaultLock === false && h2.vaultLock === true, "health reports vaultLock: open=false, pin=true");
  for (const [base, pin] of [[OPEN, null], [LOCKED, PIN]]) {
    await seed(base, demo.masterRecord(), pin);
    await seed(base, demo.elderRecord(), pin);
  }
  const before = { m: shape(await cloud(OPEN, "lanshu-master")), e: shape(await cloud(OPEN, "family-elder")) };
  ok(same(JSON.parse(before.m).map((x) => x[0]), MASTER_CODES) && same(JSON.parse(before.e).map((x) => x[0]), ELDER_CODES), "seeded two synthetic ledgers into the local in-memory KV");
  const browser = await chromium.launch();

  // ================= A. 开放服务器 =================
  {
    const { ctx, page, errors, puts } = await newPage(browser, OPEN);
    await page.goto(OPEN + "/?appendix=1", { waitUntil: "domcontentloaded" });
    await settled(page, "lanshu-master", MASTER_CODES);
    await page.waitForFunction(() => window.GuanChaoVault.users().length >= 2);
    let st = await state(page);
    ok(st.users.length === 2 && st.users.some((u) => /^lanshu-master:/.test(u)) && st.users.some((u) => /^family-elder:/.test(u)), "registry auto-recognises both existing ledgers: " + st.users.join(" | "));
    const labelOf = (key) => (st.users.find((u) => u.indexOf(key + ":") === 0) || "").slice(key.length + 1);
    const L_MASTER = labelOf("lanshu-master");
    const L_ELDER = labelOf("family-elder");
    ok(L_MASTER && L_MASTER !== "lanshu-master" && st.sw === L_MASTER, "top-bar switcher shows the active user's label, not the raw key (" + st.sw + ")");
    ok(await page.locator("#gcUserSwitch .gc-user-btn").isVisible(), "the switcher sits on the top bar itself (one click away, not inside a collapsed menu)");
    ok((await page.locator("#gcUserSwitchPort .gc-user-name").count()) === 1, "the portfolio page carries the same switcher");

    // A1 乐观切换：点下去同一帧就换名字、换账本
    await pick(page, "family-elder");
    const instant = await state(page);
    const ms = await page.evaluate(() => window.GuanChaoVaultView.lastSwitchMs());
    ok(instant.acct === "family-elder" && instant.sw === L_ELDER && !instant.codes.some((c) => MASTER_CODES.includes(c)), "right after the click: switcher renamed, none of the previous user's holdings left on screen");
    ok(typeof ms === "number" && ms < 50, "perceived switch latency " + (ms === null ? "null" : ms.toFixed(1)) + " ms < 50 ms");
    await settled(page, "family-elder", ELDER_CODES);
    ok((await state(page)).elder === true && (await page.locator("#gcUserSwitchElder .gc-user-btn").isVisible()), "the elder user's large-type switch came on with the switch, and the large-type page carries its own switcher");
    await pick(page, "lanshu-master");
    const cached = await state(page);
    ok(cached.elder === false, "switching back to a user without large type returns to the standard view");
    ok(same(cached.codes, MASTER_CODES), "switching back paints the cached ledger immediately (before the network answers)");
    await settled(page, "lanshu-master", MASTER_CODES);

    // A2 慢读不串户：主账本的读取被拖慢，期间来回切换，最后停在长辈账本
    await page.route(/\/api\/portfolio\?account=lanshu-master/, async (route) => {
      if (route.request().method() === "GET") await sleep(900);
      route.continue();
    });
    for (const k of ["family-elder", "lanshu-master", "family-elder", "lanshu-master", "family-elder"]) await page.evaluate((key) => window.LanShuApp.switchAccount(key), k);
    await sleep(2600);
    st = await state(page);
    ok(st.acct === "family-elder" && st.owner === "family-elder" && same(st.codes, ELDER_CODES), "after 5 rapid switches with a slow owner read, the screen holds only the elder ledger: " + st.codes.join(","));

    // A3 慢写不串户：在长辈账本改一处并保存（写入被拖慢），立刻切到主账本
    await page.unroute(/\/api\/portfolio\?account=lanshu-master/);
    await page.route(/\/api\/portfolio\?account=family-elder/, async (route) => {
      if (route.request().method() !== "GET") await sleep(700);
      route.continue();
    });
    puts.length = 0;
    await page.evaluate(() => {
      const s = window.LanShuApp.getState();
      s.stars.add("601398");
      window.LanShuApp.saveAndSync();
    });
    await page.evaluate(() => window.LanShuApp.switchAccount("lanshu-master"));
    await sleep(2500);
    st = await state(page);
    ok(st.acct === "lanshu-master" && same(st.codes, MASTER_CODES), "after switching away mid-write the screen holds only the owner ledger");
    ok(puts.length >= 1, "the edit was actually written (" + puts.length + " write request(s))");
    ok(puts.every((p) => p.body && p.body.account === p.account), "every write names the same account in its body and in its address");
    const wrong = puts.filter((p) => (p.account === "lanshu-master" && (p.body.holdings || []).some((h) => ELDER_CODES.includes(h.code))) || (p.account === "family-elder" && (p.body.holdings || []).some((h) => MASTER_CODES.includes(h.code))));
    ok(wrong.length === 0, "no write carried one user's holdings to the other user's key");
    const after = { m: await cloud(OPEN, "lanshu-master"), e: await cloud(OPEN, "family-elder") };
    ok(shape(after.m) === before.m && shape(after.e) === before.e, "both ledgers' holdings, costs and lot counts in KV are exactly what was seeded" + (shape(after.m) === before.m ? "" : " | owner " + before.m + " → " + shape(after.m)) + (shape(after.e) === before.e ? "" : " | elder " + before.e + " → " + shape(after.e)));
    ok((after.e.stars || []).includes("601398") && !(after.m.stars || []).includes("601398"), "the edit landed in the ledger it was made in, and only there");

    // A4 新建用户：空账本，不带任何持仓
    await page.click((await mountOf(page)) + " [data-vault=menu]");
    await page.click((await mountOf(page)) + " [data-vault=new]");
    await page.fill("#gcUserLabel", "演示新用户");
    await page.fill("#gcUserCapital", "200000");
    await page.click('[data-vault-form="user"] button[type=submit]');
    await page.waitForFunction(() => window.GuanChaoVault.users().length === 3, null, { timeout: 5000 });
    await sleep(800);
    st = await state(page);
    ok(st.sw === "演示新用户" && st.codes.length === 0 && !/^(lanshu-master|family-elder)$/.test(st.acct), "new user becomes active with an empty ledger (" + st.acct + ")");
    const fresh = await cloud(OPEN, st.acct);
    ok(Array.isArray(fresh.holdings) && fresh.holdings.length === 0, "the new user's cloud ledger starts with holdings: []");

    // A5 微信长辈叮嘱：今晚简报的持仓卡上一键复制
    await pick(page, "family-elder");
    await settled(page, "family-elder", ELDER_CODES);
    await page.waitForSelector("#elderPortfolioCards [data-elder-note]", { timeout: 8000 });
    await page.click("#elderPortfolioCards [data-elder-note]");
    await page.waitForSelector("#elderPortfolioCards .gc-wx-preview");
    const note = await page.evaluate(() => document.querySelector("#elderPortfolioCards .gc-wx-preview").textContent);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    const elderName = demo.elderHoldings()[0].name;
    ok(note.split("\n").length === 4 && clip === note, "the copied note is four lines and the clipboard holds exactly what is shown");
    ok(!/[A-Za-z]/.test(note.split(elderName).join("")) && note.indexOf(elderName) >= 0 && /股/.test(note.split("\n")[0]), "note names the holding, states shares, and has no English abbreviations: " + note.split("\n")[0]);
    ok(errors.length === 0, "no page errors (open server): " + errors.slice(0, 3).join(" | "));
    await ctx.close();
  }

  // ================= B. 口令服务器 =================
  {
    const { ctx, page, errors } = await newPage(browser, LOCKED);
    const noPin = await fetch(LOCKED + "/api/portfolio?account=lanshu-master");
    const noPinUsers = await fetch(LOCKED + "/api/users");
    ok(noPin.status === 401 && noPinUsers.status === 401, "without the PIN the server refuses to read the ledger and the user list (401)");
    await page.goto(LOCKED + "/?appendix=1", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#gcVaultBanner:not([hidden]) [data-vault=unlock]", { timeout: 8000 });
    let st = await state(page);
    ok(st.codes.length === 0 && st.status === "LOCKED", "locked: no holdings on screen, a calm banner instead of a pop-up (" + st.status + ")");
    ok((await page.locator("#gcPinInput").count()) === 0, "the page does not throw a prompt at the visitor on load");
    await page.evaluate(() => { location.hash = "#/elder"; });
    await page.waitForFunction(() => document.body.classList.contains("elder-active"), null, { timeout: 4000 });
    const elderBanner = page.locator("#gcVaultBannerElder:not([hidden]) [data-vault=unlock]");
    ok((await elderBanner.count()) === 1 && (await elderBanner.isVisible()), "locked on the large-type page: the same banner and unlock button are visible there (not hidden with the standard shell)");
    ok((await page.evaluate(() => { const b = document.getElementById("gcVaultBannerElder"); return b ? parseFloat(getComputedStyle(b).fontSize) : 0; })) >= 18, "the large-type banner is set in large type");
    await page.click("#btnExitElder");
    await page.waitForFunction(() => !document.body.classList.contains("elder-active"), null, { timeout: 4000 });
    await page.click("#gcVaultBanner [data-vault=unlock]");
    await page.waitForSelector("#gcPinInput", { timeout: 4000 });
    await page.fill("#gcPinInput", "0000");
    await page.click('[data-vault-form="pin"] button[type=submit]');
    await page.waitForFunction(() => (document.getElementById("gcPinErr") || {}).textContent, null, { timeout: 5000 });
    st = await state(page);
    ok(st.codes.length === 0 && (await page.locator("#gcPinInput").count()) === 1, "wrong PIN: still nothing shown, the prompt stays with a message");
    await page.fill("#gcPinInput", PIN);
    await page.click('[data-vault-form="pin"] button[type=submit]');
    await settled(page, "lanshu-master", MASTER_CODES);
    st = await state(page);
    ok(st.status === "UNLOCKED" && (await page.locator("#gcPinInput").count()) === 0, "right PIN: ledger appears and the prompt closes");
    await page.reload({ waitUntil: "domcontentloaded" });
    await settled(page, "lanshu-master", MASTER_CODES);
    ok((await page.locator("#gcPinInput").count()) === 0, "after a reload the device remembers the PIN (no prompt)");
    await page.click("#gcUserSwitch [data-vault=menu]");
    await page.click("#gcUserSwitch [data-vault=lock]");
    await sleep(600);
    st = await state(page);
    const left = await page.evaluate((codes) => {
      const dump = Object.keys(localStorage).map((k) => k + "=" + localStorage.getItem(k)).join("\n");
      return { pin: dump.indexOf("2468") >= 0, codes: codes.filter((c) => dump.indexOf('"' + c + '"') >= 0), keys: Object.keys(localStorage).filter((k) => codes.some((c) => (localStorage.getItem(k) || "").indexOf('"' + c + '"') >= 0)) };
    }, MASTER_CODES.concat(ELDER_CODES));
    ok(st.codes.length === 0 && st.status === "LOCKED", "lock this device: holdings leave the screen at once");
    ok(!left.pin && left.codes.length === 0, "lock this device: no PIN and no cached holdings left in local storage (" + left.codes.join(",") + " in " + left.keys.join(",") + ")");
    const shown = await page.evaluate(() => window.LanShuApp.getState().activeCode);
    ok(MASTER_CODES.concat(ELDER_CODES).indexOf(shown) < 0, "lock this device: the chart no longer sits on one of the ledger's holdings (now " + shown + ")");
    await page.evaluate(() => window.LanShuApp.switchView("viewChart"));
    await page.evaluate(() => window.LanShuApp.rerender());
    await sleep(400);
    const trace = await page.evaluate((codes) => Object.keys(localStorage).filter((k) => codes.some((c) => (localStorage.getItem(k) || "").indexOf(c) >= 0)), MASTER_CODES.concat(ELDER_CODES));
    ok(trace.length === 0, "lock this device: nothing writes a holding's code back into local storage afterwards (" + trace.join(",") + ")");
    ok(errors.length === 0, "no page errors (PIN server): " + errors.slice(0, 3).join(" | "));
    await ctx.close();
  }
  /* 整理用户列表：云端多出一本以前留下的测试账本时，能从列表里收起、再放回，账本原样留着 */
  {
    const TIDY = "http://127.0.0.1:8794";
    start(8794);
    await waitUp(TIDY);
    await seed(TIDY, demo.masterRecord(), null);
    await seed(TIDY, demo.elderRecord(), null);
    await seed(TIDY, Object.assign({}, demo.elderRecord(), { account: "e2e-leftover", label: "" }), null);
    const leftoverBefore = JSON.stringify((await cloud(TIDY, "e2e-leftover", null)).holdings);
    const { ctx, page, errors } = await newPage(browser, TIDY);
    await page.goto(TIDY + "/index.html");
    await settled(page, "lanshu-master", MASTER_CODES);
    await page.click("#gcUserSwitch [data-vault=menu]");
    await page.waitForSelector('#gcUserSwitch [data-vault-user="e2e-leftover"]', { timeout: 6000 });
    ok((await page.locator("#gcUserSwitch [data-vault=tidy]").count()) === 1, "tidy: with a third ledger in the cloud, the menu offers to tidy the list");
    await page.click("#gcUserSwitch [data-vault=tidy]");
    await page.waitForSelector("#gcVaultModal [data-vault-tidy]", { timeout: 4000 });
    const rows = await page.evaluate(() => Array.from(document.querySelectorAll("#gcVaultModal [data-vault-tidy]")).map((r) => ({ key: r.getAttribute("data-vault-tidy"), hide: !!r.querySelector("[data-vault=hide-user]"), show: !!r.querySelector("[data-vault=show-user]") })));
    ok(rows.length === 3 && rows.find((r) => r.key === "lanshu-master").hide === false && rows.find((r) => r.key === "e2e-leftover").hide === true, "tidy: every ledger is listed; the one in use cannot be put away");
    ok(/账本.*(留|保留)/.test(await page.locator("#gcVaultModal").innerText()), "tidy: the dialog says the ledger itself is kept");
    await page.click('#gcVaultModal [data-vault-tidy="e2e-leftover"] [data-vault=hide-user]');
    await page.waitForSelector('#gcVaultModal [data-vault-tidy="e2e-leftover"] [data-vault=show-user]', { timeout: 6000 });
    await page.click("#gcVaultModal [data-vault=modal-cancel]");
    await page.click("#gcUserSwitch [data-vault=menu]");
    await page.waitForSelector('#gcUserSwitch [data-vault-user="family-elder"]', { timeout: 4000 });
    ok((await page.locator('#gcUserSwitch [data-vault-user="e2e-leftover"]').count()) === 0, "tidy: a ledger that was put away is no longer in the switcher");
    ok(JSON.stringify((await cloud(TIDY, "e2e-leftover", null)).holdings) === leftoverBefore, "tidy: its ledger in the cloud is untouched");
    await page.reload();
    await settled(page, "lanshu-master", MASTER_CODES);
    await page.click("#gcUserSwitch [data-vault=menu]");
    await page.waitForSelector('#gcUserSwitch [data-vault-user="family-elder"]', { timeout: 6000 });
    ok((await page.locator('#gcUserSwitch [data-vault-user="e2e-leftover"]').count()) === 0 && (await page.locator("#gcUserSwitch [data-vault=tidy]").count()) === 1, "tidy: it stays put away after a reload, and the way back is still offered");
    await page.click("#gcUserSwitch [data-vault=tidy]");
    await page.click('#gcVaultModal [data-vault-tidy="e2e-leftover"] [data-vault=show-user]');
    await page.waitForSelector('#gcVaultModal [data-vault-tidy="e2e-leftover"] [data-vault=hide-user]', { timeout: 6000 });
    await page.click("#gcVaultModal [data-vault=modal-cancel]");
    await page.click("#gcUserSwitch [data-vault=menu]");
    ok((await page.locator('#gcUserSwitch [data-vault-user="e2e-leftover"]').count()) === 1, "tidy: putting it back returns it to the switcher");
    const small = await page.evaluate(() => Array.from(document.querySelectorAll("#gcUserSwitch .gc-user-menu *")).filter((el) => el.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(el).fontSize) < 12).length);
    ok(small === 0 && errors.length === 0, "tidy: no text under 12px and no page errors: " + errors.slice(0, 2).join(" | "));
    await ctx.close();
  }
  await browser.close();
})()
  .catch((e) => {
    fails.push("threw: " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : e));
    console.log("[FAIL] vault_flow threw: " + (e && e.stack ? e.stack.split("\n").slice(0, 6).join("\n") : e));
  })
  .finally(() => {
    servers.forEach((p) => {
      try {
        p.kill();
      } catch (e) {}
    });
    console.log(fails.length ? "[FAIL] vault_flow: " + fails.length + " failure(s) of " + n : "[PASS] vault_flow: " + n + " assertions");
    process.exit(fails.length ? 1 : 0);
  });
