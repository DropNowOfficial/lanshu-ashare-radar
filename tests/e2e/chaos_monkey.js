#!/usr/bin/env node
"use strict";
/* U14 · 混沌猴子：150 步带种子的随机操作，三种视口（桌面浅色 / 桌面深色 / 手机深色）各 50 步。
 * 只打本测试自己起的本机开发服务器（内存 KV、口令锁、两本合成账本），行情全是合成样本，绝不出本机。
 *
 * 每一步之后都要成立的不变量：
 *   1. 没有页面报错
 *   2. 屏幕上的持仓 ⊆ 当前用户种子账本的持仓；上锁时屏幕上一只都没有、本地存储里没有口令也没有持仓
 *   3. 每一次写入：地址里的用户 = 正文里的用户；持仓逐字段等于该用户的种子；自选里没有另一个用户才会加的代码
 *   4. 可见文字没有小于 12px 的
 * 结束后：两本账本在 KV 里的持仓 / 成本 / 分笔逐字段等于种子，自选没有串户。
 * 最后是「金丝雀」：故意造一次串户写入、一个 11px 的字、一个页面报错，证明上面的检查真的会响。
 *
 * 用法：node tests/e2e/chaos_monkey.js [--seed 20261211] [--steps 150] [--report docs/v10/evidence/chaos_monkey.txt] */
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { chromium, devices } = require("playwright");
const demo = require("../fixtures/demo_ledger.js");
const M = require("../fixtures/demo_market.js");
const { gbk, FIX } = require("./mock_market.js");
const ROOT = path.join(__dirname, "../..");
const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = 8793;
const BASE = "http://127.0.0.1:" + PORT;
const PIN = "2468";
const SEED = Number(arg("--seed", "20261211"));
const STEPS = Number(arg("--steps", "150"));
const REPORT = arg("--report", "");
const DAY = "2026-12-11";
const PREV = "2026-12-10";

let n = 0;
const fails = [];
const ok = (c, m) => {
  n++;
  if (!c) {
    fails.push(m);
    console.log("[FAIL] " + m);
  }
  return !!c;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = prng(SEED);
const lagRnd = prng(SEED ^ 0x9e3779b9); // 网络延迟单独一路随机数：请求来得早晚不改动作序列
const pickOf = (arr) => arr[Math.floor(rnd() * arr.length)];

const hdr = (pin) => Object.assign({ "Content-Type": "application/json" }, pin ? { "X-GuanChao-Pin": pin } : {});
const cloud = async (acct) => (await fetch(BASE + "/api/portfolio?account=" + acct, { headers: hdr(PIN) })).json();
const shape = (rec) => JSON.stringify(((rec && rec.holdings) || []).map((h) => [h.code, h.shares, Math.round(h.cost * 100), h.lots || []]));
const SEEDS = { "lanshu-master": demo.masterRecord(), "family-elder": demo.elderRecord() };
const ACCTS = Object.keys(SEEDS);
const other = (a) => ACCTS.find((x) => x !== a);
const CODES = {};
const SHAPES = {};
const SEED_STARS = {};
ACCTS.forEach((a) => {
  CODES[a] = SEEDS[a].holdings.map((h) => h.code);
  SHAPES[a] = shape(SEEDS[a]);
  SEED_STARS[a] = (SEEDS[a].stars || []).slice();
});
/* 每个用户只会往竞价盯盘里加自己这一组代码：在另一个用户的账本里见到，就是串户 */
const CANDS = {
  "lanshu-master": [{ code: "688008", name: "澜起科技", market: "sh" }, { code: "603288", name: "海天味业", market: "sh" }],
  "family-elder": [{ code: "600584", name: "长电科技", market: "sh" }, { code: "603986", name: "兆易创新", market: "sh" }],
};
const candCodes = (a) => CANDS[a].map((c) => c.code);
const allowedStars = (a) => SEED_STARS[a].concat(candCodes(a));

/* 一次写入有没有串户：返回问题描述，没问题返回 "" */
function writeProblem(put) {
  const a = put.account;
  if (!put.body) return "write to " + a + " has no readable body";
  if (put.body.account !== a) return "write to " + a + " names " + put.body.account + " in its body";
  if (!SEEDS[a]) return "";
  if (shape(put.body) !== SHAPES[a]) return "write to " + a + " carries holdings that are not that user's seed: " + (put.body.holdings || []).map((h) => h.code).join(",");
  const bad = (put.body.stars || []).filter((c) => allowedStars(a).indexOf(c) < 0);
  if (bad.length) return "write to " + a + " carries watch codes only the other user adds: " + bad.join(",");
  return "";
}

function fontProbe(min) {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let x = el; x && x.nodeType === 1; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    }
    return true;
  };
  const small = [];
  for (const el of document.querySelectorAll("body *")) {
    if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(el.tagName)) continue;
    let own = "";
    for (const c of el.childNodes) if (c.nodeType === 3) own += c.textContent;
    own = own.trim();
    if (!own || !vis(el)) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < min - 0.01) small.push(size + "px " + el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + "." + String(el.className || "").split(/\s+/)[0] + " “" + own.slice(0, 14) + "”");
  }
  return small;
}

const snap = (page, codes) =>
  page.evaluate((all) => {
    const s = window.LanShuApp.getState();
    const dump = Object.keys(localStorage).map((k) => k + "=" + localStorage.getItem(k)).join("\n");
    return {
      codes: (s.holdings || []).filter((h) => Number(h.shares) > 0).map((h) => h.code),
      stars: Array.from(s.stars || []),
      owner: s.ledgerOwner,
      acct: window.GuanChaoVault.account(),
      status: window.GuanChaoVault.status(),
      view: (document.querySelector(".view-panel.active") || {}).id || "",
      elder: document.body.classList.contains("elder-active"),
      tape: Array.from(document.querySelectorAll("#gcAuctionTape [data-flow-code]")).map((e) => e.getAttribute("data-flow-code")),
      tapeVisible: !!(document.getElementById("gcAuctionTape") && document.getElementById("gcAuctionTape").getBoundingClientRect().height > 1),
      active: s.activeCode,
      pinInStore: dump.indexOf("2468") >= 0,
      cached: Object.keys(localStorage).filter((k) => all.some((c) => (localStorage.getItem(k) || "").indexOf('"' + c + '"') >= 0)),
    };
  }, codes);

async function openProfile(browser, profile) {
  const ctx = await browser.newContext(Object.assign({ permissions: ["clipboard-read", "clipboard-write"] }, profile.ctx));
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  const puts = [];
  const world = { hms: profile.hms, lagMax: 260 };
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
  const iso = () => DAY + "T" + world.hms + "+08:00";
  const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
  await page.clock.setFixedTime(new Date(iso()));
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("guanchao_theme_v1", t);
      localStorage.setItem("lanshu_theme", t === "dark" ? "ink" : "paper");
    } catch (e) {}
  }, profile.theme);
  await page.route("**/*", (route) => (route.request().url().startsWith(BASE) || /^(data|blob|about):/.test(route.request().url()) ? route.continue() : route.abort()));
  await page.route(/^https:\/\/qt\.gtimg\.cn\/q=/, (route) => {
    const syms = route.request().url().split("q=")[1].split("?")[0].split(",");
    const lines = Object.assign({}, FIX.quotes, M.indexLines(DAY, world.hms, "flat"));
    const body = Buffer.concat(syms.map((s) => gbk((lines[s] ? "v_" + s + '="' + lines[s] + '";' : 'v_pv_none_match="1";') + "\n")));
    return route.fulfill({ status: 200, contentType: "application/javascript; charset=GBK", body });
  });
  await page.route(/\/api\/market-pulse/, (route) => json(route, M.pulse(DAY, PREV, new Date(iso()).toISOString())));
  await page.route(/\/api\/boards(\?|$)/, (route) => json(route, M.boards(new Date(iso()).toISOString())));
  await page.route(/\/api\/catalyst\?/, (route) => json(route, M.catalyst(new URL(route.request().url()).searchParams.get("code"), new Date(iso()).toISOString())));
  await page.route(/\/api\/deals\?/, (route) => json(route, { ok: true, ticks: [] }));
  await page.route(/\/api\/search\?/, (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") || "";
    const pool = DIRECTORY.concat(CANDS["lanshu-master"], CANDS["family-elder"]);
    return json(route, { ok: true, items: pool.filter((it) => q && (it.code.indexOf(q) === 0 || it.name.indexOf(q) >= 0)) });
  });
  /* 账本和用户目录的读写都随机拖慢：在途请求和下一次切换重叠，才考得到代次围栏 */
  const lag = async (route) => {
    await sleep(Math.floor(lagRnd() * world.lagMax));
    try {
      await route.continue();
    } catch (e) {}
  };
  await page.route(/\/api\/portfolio\?/, lag);
  await page.route(/\/api\/users/, lag);
  return { ctx, page, errors, puts, world, profile };
}

const mountOf = (s) => (s.elder ? "#gcUserSwitchElder" : "#gcUserSwitch");
async function unlock(page, pin) {
  if ((await page.locator("#gcPinInput").count()) === 0) {
    const b = page.locator(".gc-vault-banner:not([hidden]) [data-vault=unlock]");
    let hit = -1;
    for (let i = 0, k = await b.count(); i < k && hit < 0; i++) if (await b.nth(i).isVisible()) hit = i;
    if (hit < 0) return false;
    await b.nth(hit).click();
    await page.waitForSelector("#gcPinInput", { timeout: 4000 });
  }
  await page.fill("#gcPinInput", pin);
  await page.click('[data-vault-form="pin"] button[type=submit]');
  return true;
}
/* 搜索直达用的代码：不在任何一本种子账本的持仓、自选或候选里，免得和串户检查混在一起 */
const JUMP = ["000034", "688203", "002594", "601318"];
const DIRECTORY = [{ code: "000034", name: "神州数码", market: "sz" }, { code: "688203", name: "海正生材", market: "sh" }, { code: "002594", name: "比亚迪", market: "sz" }, { code: "601318", name: "中国平安", market: "sh" }];
const VIEWS = ["viewBrief", "viewMacroAuction", "viewThemes", "viewQuantLab", "viewPortfolio", "viewScreener", "viewBacktest", "viewStress", "viewChart"];

/* 每个动作返回 true = 真的做了；false = 当前状态做不了（换一个动作，不计步数） */
const ACTIONS = {
  async switchUser(S, s) {
    if (s.status === "LOCKED") return false;
    const to = other(s.acct) || ACCTS[0];
    const m = mountOf(s);
    if ((await S.page.locator(m + " [data-vault=menu]").count()) === 0 || !(await S.page.locator(m + " [data-vault=menu]").first().isVisible())) {
      await S.page.evaluate((k) => window.LanShuApp.switchAccount(k), to);
      return true;
    }
    await S.page.click(m + " [data-vault=menu]");
    await S.page.click(m + ' [data-vault-user="' + to + '"]');
    return true;
  },
  async rapidSwitch(S, s) {
    if (s.status === "LOCKED") return false;
    const seq = [];
    for (let i = 0, k = 2 + Math.floor(rnd() * 4); i < k; i++) seq.push(pickOf(ACCTS));
    await S.page.evaluate((keys) => keys.forEach((k) => window.LanShuApp.switchAccount(k)), seq);
    return true;
  },
  async lock(S, s) {
    if (s.status !== "UNLOCKED") return false;
    const m = mountOf(s);
    if ((await S.page.locator(m + " [data-vault=menu]").count()) === 0 || !(await S.page.locator(m + " [data-vault=menu]").first().isVisible())) return false;
    await S.page.click(m + " [data-vault=menu]");
    await S.page.click(m + " [data-vault=lock]");
    await S.page.waitForFunction(() => window.GuanChaoVault.status() === "LOCKED", null, { timeout: 4000 });
    S.mustBeLocked = true;
    return true;
  },
  async unlockWrong(S, s) {
    if (s.status !== "LOCKED") return false;
    if (!(await unlock(S.page, pickOf(["0000", "1357", "24680"])))) return false;
    await S.page.waitForFunction(() => (document.getElementById("gcPinErr") || {}).textContent, null, { timeout: 5000 });
    S.mustBeLocked = true;
    return true;
  },
  async unlockRight(S, s) {
    if (s.status !== "LOCKED") return false;
    if (!(await unlock(S.page, PIN))) return false;
    await S.page.waitForFunction(() => window.GuanChaoVault.status() === "UNLOCKED", null, { timeout: 6000 });
    return true;
  },
  async searchJump(S, s) {
    if (s.elder) return false;
    const code = pickOf(JUMP);
    await S.page.keyboard.press("Escape");
    await S.page.evaluate(() => document.activeElement && document.activeElement.blur());
    await S.page.keyboard.press("/");
    await S.page.waitForSelector(".gc-search-input", { timeout: 3000 });
    await S.page.fill(".gc-search-input", code);
    await S.page.waitForFunction((c) => Array.from(document.querySelectorAll(".gc-search-row")).some((r) => r.textContent.indexOf(c) >= 0), code, { timeout: 4000 });
    await S.page.keyboard.press("Enter");
    S.expectChart = code;
    return true;
  },
  async tapeAdd(S, s) {
    if (s.status !== "UNLOCKED" || s.elder || s.owner !== s.acct) return false;
    const c = pickOf(CANDS[s.acct]);
    if (s.stars.indexOf(c.code) >= 0) return false;
    await S.page.evaluate(() => window.LanShuApp.switchView("viewMacroAuction"));
    await S.page.waitForSelector("#gcTapeSearch", { timeout: 4000 });
    await S.page.fill("#gcTapeSearch", c.name.slice(0, 2));
    const btn = S.page.locator('#gcTapeResults [data-tape-add="' + c.code + '"]');
    await btn.waitFor({ timeout: 4000 });
    await btn.click();
    return true;
  },
  async tapeRemove(S, s) {
    if (s.status !== "UNLOCKED" || s.elder) return false;
    await S.page.evaluate(() => window.LanShuApp.switchView("viewMacroAuction"));
    await sleep(150);
    const rm = S.page.locator("#gcAuctionTape [data-tape-remove]");
    const k = await rm.count();
    if (!k) return false;
    await rm.nth(Math.floor(rnd() * k)).click();
    return true;
  },
  async switchView(S, s) {
    if (s.elder) return false;
    const v = pickOf(VIEWS);
    await S.page.evaluate((id) => window.LanShuApp.switchView(id), v);
    return true;
  },
  async toggleDrawer(S, s) {
    const list = await S.page.evaluate(() => {
      const out = [];
      document.querySelectorAll("details > summary").forEach((el, i) => {
        const r = el.getBoundingClientRect();
        if (r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden") {
          el.setAttribute("data-chaos-sum", String(i));
          out.push(i);
        }
      });
      return out;
    });
    if (!list.length) return false;
    const i = pickOf(list);
    await S.page.evaluate((k) => {
      const el = document.querySelector('[data-chaos-sum="' + k + '"]');
      if (el) el.click();
    }, i);
    return true;
  },
  async labPlay(S, s) {
    if (s.elder) return false;
    await S.page.evaluate(() => window.LanShuApp.switchView("viewQuantLab"));
    await S.page.waitForSelector("#gcLabPick [data-lab-preset]", { timeout: 6000 });
    const k = await S.page.locator("#gcLabPick [data-lab-preset]").count();
    await S.page.locator("#gcLabPick [data-lab-preset]").nth(Math.floor(rnd() * k)).click();
    if (rnd() < 0.4) {
      const hit = S.page.locator("#gcLabHits [data-lab-hit] button");
      if (await hit.count()) await hit.first().click();
    }
    return true;
  },
  async themePlay(S, s) {
    if (s.elder) return false;
    await S.page.evaluate(() => window.LanShuApp.switchView("viewThemes"));
    await S.page.waitForSelector("#gcThemeAll", { timeout: 4000 });
    await S.page.evaluate(() => {
      document.getElementById("gcThemeAll").open = true;
    });
    await S.page.fill("#gcThemeSearch", pickOf(["半导体", "银行", "电", ""]));
    return true;
  },
  async elderRoute(S, s) {
    if (s.elder) await S.page.click("#btnExitElder");
    else
      await S.page.evaluate(() => {
        location.hash = "#/elder";
      });
    await S.page.waitForFunction((was) => document.body.classList.contains("elder-active") !== was, s.elder, { timeout: 4000 });
    return true;
  },
  async copyNote(S, s) {
    if (s.status !== "UNLOCKED") return false;
    const b = S.page.locator("[data-elder-note]");
    const k = await b.count();
    for (let i = 0; i < k; i++) {
      if (await b.nth(i).isVisible()) {
        await b.nth(i).click();
        return true;
      }
    }
    return false;
  },
  async reload(S) {
    await S.page.reload({ waitUntil: "domcontentloaded" });
    await S.page.waitForFunction(() => window.LanShuApp && window.GuanChaoVault && window.GuanChaoVault.status(), null, { timeout: 8000 });
    return true;
  },
  async clockJump(S) {
    S.world.hms = pickOf(["09:16:30", "09:22:10", "09:25:05", "10:15:00", "14:20:00", "15:30:00", "21:30:00"]);
    await S.page.clock.setFixedTime(new Date(DAY + "T" + S.world.hms + "+08:00"));
    return true;
  },
};
const WEIGHTS = { switchUser: 14, rapidSwitch: 10, lock: 7, unlockWrong: 5, unlockRight: 12, searchJump: 9, tapeAdd: 10, tapeRemove: 6, switchView: 10, toggleDrawer: 9, labPlay: 5, themePlay: 4, elderRoute: 4, copyNote: 4, reload: 4, clockJump: 4 };
const BAG = [];
Object.keys(WEIGHTS).forEach((k) => {
  for (let i = 0; i < WEIGHTS[k]; i++) BAG.push(k);
});

const ALL_CODES = CODES["lanshu-master"].concat(CODES["family-elder"]);
const counts = {};
const log = [];
const totals = { steps: 0, writes: 0, fontChecks: 0, lockedChecks: 0, leakChecks: 0, tapeChecks: 0 };

/* 每一步之后的不变量。label 用来定位是哪一步 */
async function invariants(S, label, settledWait) {
  const s = await snap(S.page, ALL_CODES);
  totals.leakChecks++;
  const foreign = s.codes.filter((c) => (CODES[s.acct] || []).indexOf(c) < 0);
  if (foreign.length) ok(false, label + ": holdings of another user on screen for " + s.acct + ": " + foreign.join(","));
  if (s.status === "LOCKED" || S.mustBeLocked) {
    totals.lockedChecks++;
    if (!(s.status === "LOCKED" && s.codes.length === 0 && !s.pinInStore && s.cached.length === 0)) ok(false, label + ": locked but status=" + s.status + " holdings=" + s.codes.join(",") + " pinInStore=" + s.pinInStore + " cached=" + s.cached.join(","));
  }
  S.mustBeLocked = false;
  if (S.errors.length) ok(false, label + ": page error: " + S.errors.splice(0).join(" | "));
  S.puts.splice(0).forEach((p) => {
    totals.writes++;
    const prob = writeProblem(p);
    if (prob) ok(false, label + ": " + prob);
  });
  if (settledWait && s.status !== "LOCKED" && s.owner === s.acct) {
    totals.tapeChecks++;
    const okSet = (CODES[s.acct] || []).concat(allowedStars(s.acct));
    const badTape = s.tapeVisible ? s.tape.filter((c) => okSet.indexOf(c) < 0) : [];
    if (badTape.length) ok(false, label + ": auction tape shows codes that belong to the other user: " + badTape.join(","));
  }
  return s;
}
async function fontCheck(S, label) {
  totals.fontChecks++;
  const small = await S.page.evaluate(fontProbe, 12);
  if (small.length) ok(false, label + ": text under 12px: " + small.slice(0, 4).join(" ; "));
  /* 页面比屏幕宽，手机就会整体缩小显示：字再大也白搭 */
  const w = await S.page.evaluate(() => ({ inner: innerWidth, scroll: document.documentElement.scrollWidth }));
  const want = S.profile.ctx.viewport.width;
  if (w.inner !== want || w.scroll > want + 1) ok(false, label + ": page is wider than the screen (" + w.scroll + " / layout " + w.inner + " on a " + want + "px viewport)");
}

async function runProfile(browser, profile, steps) {
  const S = await openProfile(browser, profile);
  await S.page.goto(BASE + "/?appendix=1", { waitUntil: "domcontentloaded" });
  await S.page.waitForSelector("#gcVaultBanner:not([hidden]) [data-vault=unlock]", { timeout: 8000 });
  let s = await invariants(S, profile.name + " boot");
  ok(s.status === "LOCKED" && s.codes.length === 0, profile.name + ": starts locked with nothing on screen");
  let done = 0,
    guard = 0;
  while (done < steps && guard++ < steps * 30) {
    s = await snap(S.page, ALL_CODES);
    const name = pickOf(BAG);
    let did = false;
    try {
      did = await ACTIONS[name](S, s);
    } catch (e) {
      ok(false, profile.name + " step " + (done + 1) + " " + name + " threw: " + String(e.message || e).split("\n")[0].slice(0, 160));
      did = true;
    }
    if (!did) continue;
    done++;
    totals.steps++;
    counts[name] = (counts[name] || 0) + 1;
    const label = profile.name + " #" + done + " " + name;
    /* 三成的步子做完立刻查（在途请求还没回来），其余等一小会儿再查 */
    const wait = rnd() < 0.3 ? 0 : 120 + Math.floor(rnd() * 420);
    if (wait) await sleep(wait);
    const after = await invariants(S, label, wait >= 300);
    if (S.expectChart) {
      const code = S.expectChart;
      S.expectChart = null;
      await S.page.waitForFunction((c) => (document.querySelector(".view-panel.active") || {}).id === "viewChart" && window.LanShuApp.getState().activeCode === c, code, { timeout: 4000 }).catch(() => ok(false, label + ": search → Enter did not land on the chart of " + code));
    }
    if (done % 5 === 0) await fontCheck(S, label);
    log.push(label + " → " + after.status + " " + after.acct + " [" + after.codes.join(",") + "] " + after.view);
  }
  ok(done === steps, profile.name + ": " + done + " / " + steps + " steps performed");
  /* 收尾：解锁，停在每个用户上各看一眼，账本必须完整到位 */
  s = await snap(S.page, ALL_CODES);
  if (s.status === "LOCKED") {
    await unlock(S.page, PIN);
    await S.page.waitForFunction(() => window.GuanChaoVault.status() === "UNLOCKED", null, { timeout: 6000 });
  }
  for (const a of ACCTS) {
    await S.page.evaluate((k) => window.LanShuApp.switchAccount(k), a);
    const landed = await S.page
      .waitForFunction(([acct, codes]) => {
        const st = window.LanShuApp.getState();
        return st.ledgerOwner === acct && st.cloudReadyFor === acct && JSON.stringify(st.holdings.map((h) => h.code).sort()) === JSON.stringify(codes.slice().sort());
      }, [a, CODES[a]], { timeout: 8000 })
      .then(() => true, () => false);
    ok(landed, profile.name + ": after the run, " + a + " still loads its complete ledger and nothing else");
    await invariants(S, profile.name + " final " + a, true);
  }
  await sleep(900);
  await invariants(S, profile.name + " quiesce", true);
  await fontCheck(S, profile.name + " final");
  return S;
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, "scripts/dev_server.js"), "--port", String(PORT), "--mock-upstream", "--admin-pin", PIN], { stdio: "ignore" });
  let browser = null;
  try {
    let health = null;
    for (let i = 0; i < 60 && !health; i++) {
      try {
        const r = await fetch(BASE + "/api/health");
        if (r.ok) health = await r.json();
      } catch (e) {}
      if (!health) await sleep(150);
    }
    ok(health && health.vaultLock === true, "own local dev server is up with the PIN lock on");
    for (const a of ACCTS) {
      const body = Object.assign({}, SEEDS[a], { baseRev: 0 });
      delete body.rev;
      const r = await fetch(BASE + "/api/portfolio?account=" + a, { method: "PUT", headers: hdr(PIN), body: JSON.stringify(body) });
      if (!r.ok) throw new Error("seed failed " + a + " " + r.status);
    }
    const before = { "lanshu-master": await cloud("lanshu-master"), "family-elder": await cloud("family-elder") };
    ok(ACCTS.every((a) => shape(before[a]) === SHAPES[a] && before[a].holdings.length > 0), "two synthetic ledgers seeded: " + ACCTS.map((a) => a + "=" + CODES[a].join("/")).join(" ; "));
    ok(CODES["lanshu-master"].every((c) => CODES["family-elder"].indexOf(c) < 0) && candCodes("lanshu-master").every((c) => candCodes("family-elder").indexOf(c) < 0), "the two users share no holding and no watch candidate, so any overlap later is a leak");

    browser = await chromium.launch();
    const PROFILES = [
      { name: "desktop-light", theme: "light", hms: "09:22:10", ctx: { viewport: { width: 1440, height: 900 } } },
      { name: "desktop-dark", theme: "dark", hms: "14:20:00", ctx: { viewport: { width: 1280, height: 800 }, colorScheme: "dark" } },
      { name: "mobile-dark", theme: "dark", hms: "21:30:00", ctx: Object.assign({}, devices["iPhone 13"], { viewport: { width: 390, height: 844 }, colorScheme: "dark" }) },
    ];
    const per = Math.floor(STEPS / PROFILES.length);
    let last = null;
    for (let i = 0; i < PROFILES.length; i++) {
      const S = await runProfile(browser, PROFILES[i], i === PROFILES.length - 1 ? STEPS - per * (PROFILES.length - 1) : per);
      if (i < PROFILES.length - 1) await S.ctx.close();
      else last = S;
    }

    // ---- 结束后的总账 ----
    ok(totals.steps === STEPS, totals.steps + " / " + STEPS + " steps in total");
    const missing = Object.keys(WEIGHTS).filter((k) => !counts[k]);
    ok(missing.length === 0, "every action type was exercised at least once (missing: " + missing.join(",") + ")");
    ok((counts.switchUser || 0) + (counts.rapidSwitch || 0) >= 20 && (counts.lock || 0) >= 3 && (counts.unlockRight || 0) >= 3 && (counts.unlockWrong || 0) >= 1 && (counts.tapeAdd || 0) >= 3 && (counts.searchJump || 0) >= 3, "the dangerous actions ran often enough to mean something: " + JSON.stringify(counts));
    ok(totals.writes >= 5 && totals.lockedChecks >= 5 && totals.fontChecks >= 30 && totals.tapeChecks >= 20, "checks actually ran: writes inspected " + totals.writes + ", locked-state checks " + totals.lockedChecks + ", font sweeps " + totals.fontChecks + ", tape checks " + totals.tapeChecks);
    await sleep(1200);
    const after = { "lanshu-master": await cloud("lanshu-master"), "family-elder": await cloud("family-elder") };
    for (const a of ACCTS) {
      ok(shape(after[a]) === SHAPES[a], "KV after the run: " + a + " holdings, costs (to the cent) and every lot equal the seed");
      const leak = (after[a].stars || []).filter((c) => allowedStars(a).indexOf(c) < 0);
      ok(leak.length === 0, "KV after the run: " + a + " watch list holds nothing the other user added (" + leak.join(",") + ")");
      ok(after[a].account === a && Number(after[a].rev) >= Number(before[a].rev), "KV after the run: " + a + " record still names itself, rev " + before[a].rev + " → " + after[a].rev);
    }
    const users = await (await fetch(BASE + "/api/users", { headers: hdr(PIN) })).json();
    ok(users.users.length === 2 && ACCTS.every((a) => users.users.some((u) => u.key === a)), "user registry still lists exactly the two users");
    ok((await fetch(BASE + "/api/portfolio?account=lanshu-master")).status === 401, "the server still refuses a read without the PIN");

    // ---- 金丝雀：证明上面的检查会响 ----
    const S = last;
    const base = fails.length;
    const quiet = { n, fails: fails.slice() };
    await S.page.evaluate(([acct, rec, pin]) => fetch("/api/portfolio?account=" + acct, { method: "PUT", headers: { "Content-Type": "application/json", "X-GuanChao-Pin": pin }, body: JSON.stringify(Object.assign({}, rec, { account: acct, baseRev: 0 })) }).catch(() => null), ["family-elder", SEEDS["lanshu-master"], PIN]);
    await sleep(300);
    const forged = S.puts.splice(0);
    const caught = forged.map(writeProblem).filter(Boolean);
    await S.page.evaluate(() => {
      const el = document.createElement("span");
      el.id = "chaosCanary";
      el.style.cssText = "font-size:11px;position:fixed;left:4px;top:4px;z-index:99999";
      el.textContent = "canary";
      document.body.appendChild(el);
      setTimeout(() => {
        throw new Error("chaos canary error");
      }, 0);
    });
    await sleep(200);
    const smallCanary = await S.page.evaluate(fontProbe, 12);
    const errCanary = S.errors.splice(0);
    if (errCanary.length !== 1) console.log("canary errors seen: " + JSON.stringify(errCanary));
    fails.length = base;
    n = quiet.n;
    ok(forged.length === 1 && caught.length === 1 && /not that user's seed/.test(caught[0]), "canary: a forged write of one user's holdings to the other user's key is flagged by the write check");
    ok(shape(await cloud("family-elder")) === SHAPES["family-elder"], "canary: the server refused that forged write (stale baseRev), the ledger is unchanged");
    ok(smallCanary.length === 1 && /chaosCanary/.test(smallCanary[0]), "canary: an 11px label is flagged by the font sweep");
    ok(errCanary.length === 1 && /chaos canary error/.test(errCanary[0]), "canary: a thrown page error is captured");
    await S.ctx.close();
  } catch (e) {
    ok(false, "chaos run crashed: " + String((e && e.stack) || e).slice(0, 400));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  const summary = [
    "chaos monkey · seed " + SEED + " · " + totals.steps + " steps · 3 viewports (desktop light, desktop dark, mobile dark)",
    "actions: " + Object.keys(WEIGHTS).map((k) => k + "×" + (counts[k] || 0)).join("  "),
    "writes inspected: " + totals.writes + " · leak checks: " + totals.leakChecks + " · locked-state checks: " + totals.lockedChecks + " · tape checks: " + totals.tapeChecks + " · font sweeps: " + totals.fontChecks,
    "page errors: 0 required · cross-user leaks: 0 required · text under 12px: 0 required",
    (fails.length ? "FAILED " + fails.length : "PASS") + " · " + (n - fails.length) + " / " + n + " assertions",
  ];
  console.log(summary.join("\n"));
  if (REPORT) fs.writeFileSync(path.join(ROOT, REPORT), summary.concat(fails.length ? ["", "failures:"].concat(fails) : [], ["", "step log:"], log).join("\n") + "\n");
  process.exit(fails.length ? 1 : 0);
})();
