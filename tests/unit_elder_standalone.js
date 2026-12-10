#!/usr/bin/env node
"use strict";
/* GC-07 回归：单文件零海外依赖的「观潮 · 长辈看盘台」。
 *
 * 要守住的几件事：
 *   1. 产物只有一个 .html，除腾讯财经 qt.gtimg.cn 外不碰任何主机（妈妈和外婆在国内，海外域名可能打不开）。
 *   2. 没取到行情时只显示 "--"，连不上时明说连不上，绝不把旧数字或编出来的数字当成实时价。
 *   3. 页面里的行情解析、交易所前缀、防雷芯片都来自主站引擎，这里逐项对拍，防止两边漂移。
 *   4. 两笔演示持仓（股数与成本是演示假设）的盈亏算术一分钱都不能错。
 *
 * 页面脚本在 vm 沙箱里配一个极小的假 document/window 跑；有 Playwright 时再用真浏览器截图验收。
 * 用法：node tests/unit_elder_standalone.js
 *       ELDER_SHOT_DIR=/some/dir node tests/unit_elder_standalone.js   # 指定截图目录 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const { pathToFileURL } = require("url");

const ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "build_elder_standalone.js");
const CN_NAME = "观潮-长辈看盘台.html";
const ASCII_NAME = "guanchao-elder.html";
const PINNED = "2026-12-09T10:30:00Z"; // 北京时间 2026-12-09 18:30

let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("ELDER STANDALONE ASSERTION FAILED: " + msg);
  passed++;
}
function eq(a, b, msg) {
  ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}
function throws(fn, re, msg) {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  ok(err && re.test(String(err.message)), `${msg} (got ${err ? JSON.stringify(err.message) : "no error"})`);
}
function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// ---------------------------------------------------------------------------
// 夹具
// ---------------------------------------------------------------------------

// 仓库里现成的真实格式腾讯报文（tests/stress_test_v330.js 的边缘代理用例），原样读出来而不是另抄一份。
const REAL_SAMPLE = (function () {
  const src = fs.readFileSync(path.join(ROOT, "tests", "stress_test_v330.js"), "utf8");
  const m = src.match(/v_sh688008="([^"]+)";/);
  if (!m) throw new Error("real-format Tencent sample not found in tests/stress_test_v330.js");
  return m[1];
})();

// 其余报文按 feed_engine.parseTencentQuote 读取的槽位填（与 stress_test_v320 的夹具写法一致），
// 并在下面与主站解析器逐字段对拍，保证没有自造字段布局。
function txLine(o) {
  const f = new Array(55).fill("0");
  f[0] = o.market || "51";
  f[1] = o.name;
  f[2] = o.code;
  f[3] = o.price;
  f[4] = o.prev;
  f[5] = o.open;
  f[6] = o.vol;
  f[29] = "";
  f[30] = o.time;
  f[31] = o.chg;
  f[32] = o.pct;
  f[33] = o.high;
  f[34] = o.low;
  if (o.up) f[47] = o.up;
  if (o.down) f[48] = o.down;
  return f.join("~");
}
// 2026-12-09 收盘：与仓库内置日线末根一致（金螳螂 4.63 → 4.42，许继电气 26.17 → 26.25）。
const LINE_JTL = txLine({ name: "金螳螂", code: "002081", price: "4.42", prev: "4.63", open: "4.58", vol: "1825714", time: "20261209150003", chg: "-0.21", pct: "-4.54", high: "4.63", low: "4.36", up: "5.09", down: "4.17" });
const LINE_XJ = txLine({ name: "许继电气", code: "000400", price: "26.25", prev: "26.17", open: "26.20", vol: "169099", time: "20261209150003", chg: "0.08", pct: "0.31", high: "26.51", low: "25.95", up: "28.79", down: "23.55" });
const LINE_SSE = txLine({ market: "1", name: "上证指数", code: "000001", price: "3635.07", prev: "3639.44", open: "3638.00", vol: "455226318", time: "20261209150003", chg: "-4.37", pct: "-0.12", high: "3645.12", low: "3621.50" });
const LINE_PINGAN = txLine({ name: "平安银行", code: "000001", price: "11.52", prev: "11.47", open: "11.48", vol: "803211", time: "20261209150003", chg: "0.05", pct: "0.44", high: "11.58", low: "11.43", up: "12.62", down: "10.32" });
const LINE_PREOPEN = txLine({ name: "许继电气", code: "000400", price: "0.00", prev: "26.17", open: "0.00", vol: "0", time: "20261210091800", chg: "0.00", pct: "0.00", high: "0.00", low: "0.00" });

const T_CLOSE = Date.UTC(2026, 11, 9, 7, 0, 30);   // 周三 15:00:30 北京时间（收盘那一分钟仍按交易时段轮询）
const T_EVENING = Date.UTC(2026, 11, 9, 10, 30, 0); // 周三 18:30 北京时间
const T_SATURDAY = Date.UTC(2026, 11, 12, 2, 0, 0); // 周六 10:00 北京时间

function extractInlineScripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) out.push({ attrs: m[1], body: m[2] });
  return out;
}

/* 极小的假浏览器：只认产物里真实存在的 id（不存在的 id 返回 null，脚本引用错 id 会当场抛错），
 * 元素只有 textContent / className / hidden / value / disabled 和事件监听；
 * <script> 注入、定时器、localStorage、speechSynthesis 都由测试手动驱动。 */
function makeEnv(html, opts) {
  const o = opts || {};
  const inline = extractInlineScripts(html);
  if (inline.length !== 1) throw new Error("expected exactly one inline script, got " + inline.length);

  const elements = {};
  const tagRe = /<([a-zA-Z0-9]+)\b([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const idm = m[2].match(/(?:^|\s)id="([^"]+)"/);
    if (!idm) continue;
    if (elements[idm[1]]) throw new Error("duplicate id in output: " + idm[1]);
    const clsm = m[2].match(/(?:^|\s)class="([^"]*)"/);
    elements[idm[1]] = {
      id: idm[1],
      tagName: m[1].toUpperCase(),
      textContent: "",
      className: clsm ? clsm[1] : "",
      hidden: /(?:^|\s)hidden(?:\s|=|$)/.test(m[2]),
      value: "",
      disabled: false,
      _l: {},
      addEventListener(type, fn) { (this._l[type] = this._l[type] || []).push(fn); },
      fire(type, ev) {
        const e = Object.assign({ type, preventDefault() { e.defaultPrevented = true; } }, ev || {});
        (this._l[type] || []).forEach((fn) => fn(e));
        return e;
      },
      focus() {},
      select() {},
      setAttribute(k, v) { this["attr:" + k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this, "attr:" + k) ? this["attr:" + k] : null; },
      removeAttribute(k) { delete this["attr:" + k]; }
    };
  }

  const scripts = [];
  const head = {
    appendChild(node) { node.parentNode = head; scripts.push(node); return node; },
    removeChild(node) { node.parentNode = null; return node; }
  };
  const docListeners = {};
  const winListeners = {};
  const timers = [];
  let timerSeq = 0;
  const document = {
    visibilityState: o.hidden ? "hidden" : "visible",
    hidden: !!o.hidden,
    head,
    documentElement: head,
    getElementById(id) { return Object.prototype.hasOwnProperty.call(elements, id) ? elements[id] : null; },
    createElement(tag) {
      if (String(tag).toLowerCase() !== "script") throw new Error("page script created an unexpected <" + tag + ">");
      return { tagName: "SCRIPT", parentNode: null, src: "", charset: "", async: false, onload: null, onerror: null };
    },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); }
  };
  const sandbox = {
    document,
    console,
    setTimeout(fn, ms) { const t = { id: ++timerSeq, fn, ms, live: true }; timers.push(t); return t.id; },
    clearTimeout(id) { timers.forEach((t) => { if (t.id === id) t.live = false; }); },
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    __now: o.now === undefined ? T_CLOSE : o.now
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;

  const lsData = o.storageData || {};
  if (o.storage === "throws") {
    Object.defineProperty(sandbox, "localStorage", { get() { throw new Error("SecurityError: localStorage is not available for file:// documents"); } });
  } else if (o.storage === "quota") {
    sandbox.localStorage = { getItem() { return null; }, setItem() { throw new Error("QuotaExceededError"); }, removeItem() {} };
  } else if (o.storage !== "absent") {
    sandbox.localStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(lsData, k) ? lsData[k] : null; },
      setItem(k, v) { lsData[k] = String(v); },
      removeItem(k) { delete lsData[k]; }
    };
  }

  const spoken = [];
  const speech = { cancelled: 0, spoken };
  if (o.speech !== false) {
    sandbox.SpeechSynthesisUtterance = function (text) { this.text = text; this.lang = ""; this.rate = 1; };
    sandbox.speechSynthesis = {
      speak(u) { spoken.push(u); },
      cancel() { speech.cancelled++; }
    };
  }

  const ctx = vm.createContext(sandbox);
  vm.runInContext("Date.now = function () { return __now; };", ctx);
  vm.runInContext(inline[0].body, ctx, { filename: "elder-inline.js" });

  const env = {
    sandbox,
    el: (id) => { const e = document.getElementById(id); if (!e) throw new Error("test looked up a missing id: " + id); return e; },
    has: (id) => Boolean(document.getElementById(id)),
    text: (id) => env.el(id).textContent,
    scripts,
    lastScript: () => scripts[scripts.length - 1],
    liveTimers: () => timers.filter((t) => t.live),
    timersOf: (ms) => timers.filter((t) => t.live && t.ms === ms),
    runTimer(t) { t.live = false; t.fn(); },
    setNow(ms) { sandbox.__now = ms; },
    fireDoc(type) { (docListeners[type] || []).forEach((fn) => fn({ type })); },
    fireWin(type, ev) { (winListeners[type] || []).forEach((fn) => fn(Object.assign({ type }, ev || {}))); },
    document,
    lsData,
    speech,
    api: sandbox.GuanChaoElder,
    // 模拟腾讯脚本加载成功：先定义 v_<sym> 全局变量，再触发 onload
    deliver(lines) {
      const s = env.lastScript();
      Object.keys(lines).forEach((sym) => { sandbox["v_" + sym] = lines[sym]; });
      s.onload();
      return s;
    },
    fail() { const s = env.lastScript(); s.onerror(); return s; }
  };
  return env;
}

function hostsIn(text) {
  const out = [];
  const re = /https?:\/\/([A-Za-z0-9.\-]+)/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1].toLowerCase());
  return out;
}

async function run() {
  // =========================================================================
  // 1. 模块契约：require 时不写文件、不退出
  // =========================================================================
  const distDir = path.join(ROOT, "dist");
  const distBefore = fs.existsSync(distDir) ? fs.readdirSync(distDir).map((n) => n + ":" + fs.statSync(path.join(distDir, n)).mtimeMs).join("|") : "";
  const mod = require(SCRIPT);
  ok(typeof mod.buildElderStandalone === "function", "build script exports buildElderStandalone()");
  const distAfter = fs.existsSync(distDir) ? fs.readdirSync(distDir).map((n) => n + ":" + fs.statSync(path.join(distDir, n)).mtimeMs).join("|") : "";
  eq(distAfter, distBefore, "require() of the build script writes nothing to dist/");
  ok(Array.isArray(mod.OUTPUT_NAMES) && mod.OUTPUT_NAMES[0] === CN_NAME && mod.OUTPUT_NAMES[1] === ASCII_NAME, "exports the two output file names");

  const version = fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim();
  // 出厂默认不带任何人的持仓：不传 --portfolio 就做出一张“还没登记股票”的空页，而不是内置某个人的仓位
  const emptyBuilt = mod.buildElderStandalone({ buildTime: PINNED });
  eq(emptyBuilt.meta.snapshot.holdings.length, 0, "default build embeds no holding");
  ok(/<p class="note" id="gc-empty">这份文件里还没有登记股票。请让家人用最新的持仓重新制作一份发给您。<\/p>/.test(emptyBuilt.html), "default build tells the elder plainly that no stock is registered yet");
  ok(!/id="h0-name"/.test(emptyBuilt.html) && !/class="code">\d{6}</.test(emptyBuilt.html), "default build renders no holding card and no stock code");
  ok(/id="gc-idx-px"[^>]*>--</.test(emptyBuilt.html), "default build still shows the index strip");
  let emptyPortfolioRefused = false;
  try {
    mod.buildElderStandalone({ buildTime: PINNED, portfolio: { holdings: [{ code: "600900", name: "长江电力", shares: 0, cost: 27.5 }] } });
  } catch (e) {
    emptyPortfolioRefused = /no holding with shares > 0/.test(String(e && e.message));
  }
  ok(emptyPortfolioRefused, "an explicit portfolio with nothing held is still refused: a family copy must show something");

  // 下面全套用演示持仓（股数与成本是演示假设；行情与提醒价来自仓库内置日线）
  const DEMO_PORTFOLIO = { holdings: [{ code: "002081", name: "金螳螂", shares: 3000, cost: 4.58 }, { code: "000400", name: "许继电气", shares: 600, cost: 26.41 }] };
  const B = (o) => mod.buildElderStandalone(Object.assign({ portfolio: DEMO_PORTFOLIO }, o));
  const built = mod.buildElderStandalone({ buildTime: PINNED, portfolio: DEMO_PORTFOLIO });
  const html = built.html;
  const meta = built.meta;
  ok(typeof html === "string" && html.length > 5000, "buildElderStandalone returns {html}");
  eq(meta.version, version, "meta.version comes from the VERSION file");
  eq(meta.buildTime, "2026-12-09T10:30:00.000Z", "meta.buildTime echoes the pinned build time");
  eq(meta.bytes, Buffer.byteLength(html, "utf8"), "meta.bytes is the UTF-8 byte size");
  eq(meta.sha256, sha256(Buffer.from(html, "utf8")), "meta.sha256 matches the html");
  ok(meta.bytes < 80 * 1024, `output stays under 80 KB (got ${meta.bytes} bytes)`);

  // =========================================================================
  // 2. 单文件：除 qt.gtimg.cn 外零外部主机
  // =========================================================================
  ok(/^<!DOCTYPE html>\n<html lang="zh-CN">/.test(html), 'starts with <!DOCTYPE html> and <html lang="zh-CN">');
  ok(/<meta charset="utf-8">/i.test(html), "declares utf-8");
  ok(/<meta name="viewport" content="width=device-width, ?initial-scale=1[^"]*">/.test(html), "has a mobile viewport meta");
  ok(!/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?!\d)/.test(html), "does not disable pinch zoom (elders zoom in)");
  ok(/<title>观潮 · 长辈看盘台<\/title>/.test(html), "meaningful <title>");
  const allHosts = hostsIn(html);
  ok(allHosts.length >= 1, "the Tencent quote host is present");
  allHosts.forEach((h) => eq(h, "qt.gtimg.cn", "every http(s) URL in the file points at qt.gtimg.cn"));
  ok(html.indexOf("http://") === -1, "no plain-http URL at all");
  ok(!/["'(=]\s*\/\/[A-Za-z0-9\-]+\.[A-Za-z]{2,}/.test(html), "no protocol-relative //host reference");
  ok(!/<link\b/i.test(html), "no <link> element (no external stylesheet, icon, preload or font)");
  ok(!/@import|@font-face/i.test(html), "no @import / @font-face");
  ok(!/url\(\s*['"]?(?!data:)/i.test(html), "no url() except data: URIs");
  ok(!/<(img|iframe|object|embed|video|audio|source|picture|svg)\b/i.test(html), "no embedded media / frames");
  ok(!/\bsrc\s*=\s*["']/i.test(html.replace(/<script>[\s\S]*<\/script>/, "")), "no src= attribute in the markup");
  ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/.test(html), "no fetch / XHR / WebSocket / beacon anywhere");
  ok(!/\bimport\s*\(|\bimport\s+[\w{*]/.test(html), "no ES module import");
  const inlineScripts = extractInlineScripts(html);
  eq(inlineScripts.length, 1, "exactly one <script> element");
  eq(inlineScripts[0].attrs.trim(), "", "the script is inline (no src / type attributes)");
  eq((html.match(/<script/gi) || []).length, 1, "no second <script opener hidden in markup or data");
  eq((html.match(/<style/gi) || []).length - (html.match(/<noscript><style/gi) || []).length, 1, "one inline <style> (plus the noscript helper)");
  const csp = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/) || [])[1] || "";
  ok(/default-src 'none'/.test(csp), "CSP default-src 'none' backs the single-host promise");
  ok(/script-src 'unsafe-inline' https:\/\/qt\.gtimg\.cn(;|$)/.test(csp), "CSP only lets scripts come from this file and qt.gtimg.cn");
  ok(!/connect-src|\*/.test(csp), "CSP opens no connect-src and uses no wildcard");
  // 老安卓 WebView / 微信 X5 内核：内联脚本保持 ES5
  const js = inlineScripts[0].body;
  ok(!/=>/.test(js) && !/`/.test(js) && !/(^|[^.\w$])(let|const|class|async|await)\s/.test(js.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "")), "inline script is ES5 (no arrow functions, template literals, let/const/class/async)");
  ok(!/\.padStart|\.includes\(|\.assign\(|\.startsWith\(|\.endsWith\(|\.repeat\(|\.find\(|Object\.values|Object\.entries/.test(js), "inline script avoids post-ES5 library calls");
  ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(js), "inline script never builds markup from strings");
  new vm.Script(js, { filename: "elder-inline.js" });
  passed++;

  // 结构与无障碍
  eq((html.match(/<h1\b/g) || []).length, 1, "one <h1>");
  ok(/<h1[^>]*>观潮 · 长辈看盘台<\/h1>/.test(html), "h1 is the product title");
  ok((html.match(/<h2\b/g) || []).length >= 2 && (html.match(/<h3\b/g) || []).length === 2, "semantic h2 sections and one h3 per holding");
  ok(/<[a-z]+[^>]*\bid="gc-live"[^>]*\baria-live="polite"/.test(html) || /<[a-z]+[^>]*\baria-live="polite"[^>]*\bid="gc-live"/.test(html), 'price region carries aria-live="polite"');
  ok(/prefers-reduced-motion:\s*reduce/.test(html), "respects prefers-reduced-motion");
  ok(/<noscript>/.test(html), "explains itself when scripting is off");
  ok(html.indexOf("本页只读行情，不能下单") > 0, "footer says the page is read-only");
  ok(html.indexOf("恢复出厂持仓") > 0 && html.indexOf("读给我听") > 0, "restore and read-aloud buttons exist");
  ok(html.indexOf("观潮 v" + version) > 0, "footer shows the build version");
  ok(/<time id="gc-build-time" datetime="2026-12-09T10:30:00Z">2026-12-09 18:30<\/time>/.test(html), "footer shows the build time in Beijing time with a machine-readable datetime");
  ok(!/澜枢/.test(html), "no legacy brand name");
  ["稳赚", "必涨", "保证", "暴富", "抄底", "牛股", "翻倍", "赋能", "闭环", "抓手"].forEach((w) => ok(html.indexOf(w) === -1, `no hype or jargon word 「${w}」`));

  // =========================================================================
  // 3. 默认家庭持仓快照：与账本默认持仓逐项一致
  // =========================================================================
  const ledger = require(path.join(ROOT, "assets", "ashare_ledger.js"));
  const defaults = DEMO_PORTFOLIO.holdings;
  eq(ledger.createDefaultHoldings().length, 0, "the shipped ledger default is empty");
  const snap = meta.snapshot;
  eq(snap.holdings.length, defaults.length, "snapshot embeds every holding it was given");
  defaults.forEach((d, i) => {
    eq(snap.holdings[i].code, d.code, `holding ${i} code`);
    eq(snap.holdings[i].name, d.name, `holding ${i} name`);
    eq(snap.holdings[i].shares, d.shares, `holding ${i} shares`);
    eq(snap.holdings[i].cost, d.cost, `holding ${i} cost`);
  });
  eq(JSON.stringify(snap.holdings.map((h) => [h.code, h.name, h.shares, h.cost, h.sym])), JSON.stringify([["002081", "金螳螂", 3000, 4.58, "sz002081"], ["000400", "许继电气", 600, 26.41, "sz000400"]]), "the two demo holdings with exchange-prefixed symbols");
  eq(snap.idx.sym, "sh000001", "the index is hard-wired to sh000001");
  ok(/<h3[^>]*id="h0-name"[^>]*>金螳螂 <span class="code">002081<\/span><\/h3>/.test(html), "金螳螂 card heading is server-rendered");
  ok(/<h3[^>]*id="h1-name"[^>]*>许继电气 <span class="code">000400<\/span><\/h3>/.test(html), "许继电气 card heading is server-rendered");
  ok(/id="h0-shares">3,000 股</.test(html) && /id="h0-cost">4\.58 元</.test(html), "金螳螂 shares and cost are readable even before scripts run");
  ok(/id="h1-shares">600 股</.test(html) && /id="h1-cost">26\.41 元</.test(html), "许继电气 shares and cost are readable even before scripts run");
  ok(/id="h0-px"[^>]*>--</.test(html) && /id="h1-px"[^>]*>--</.test(html) && /id="gc-idx-px"[^>]*>--</.test(html), "prices are '--' in the static markup: no baked-in quote can pose as live");
  ok(!/4\.42|26\.25|3635\.07|3,635\.07/.test(html), "the last close from the static bars is not embedded as a price");

  // 提醒价来自 computeUnifiedSwingPlan + 仓库内置日线，并带数据日期
  const engineCtx = { window: {}, document: { readyState: "loading", addEventListener() {}, getElementById() { return null; }, querySelectorAll() { return []; } }, setTimeout() {}, setInterval() {} };
  engineCtx.globalThis = engineCtx.window;
  engineCtx.window.document = engineCtx.document;
  vm.createContext(engineCtx);
  ["data/radar_meta_a.js", "data/radar_meta_b.js", "data/radar_bars_1.js", "data/radar_bars_2.js", "data/radar_bars_3.js", "data/radar_bars_4.js", "data/radar_v340_a.js", "data/radar_v340_b.js", "data/radar_v340_c.js", "assets/symbol_resolver.js", "assets/feed_engine.js", "assets/swing_quant_engine.js", "assets/decision_kernel.js"].forEach((rel) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), engineCtx);
  });
  const SQ = engineCtx.window.SwingQuantEngine;
  const ds = engineCtx.window.RAW_DATASET;
  const RA = { STOCK_ADVISORY: (engineCtx.window.LanShuFeed || {}).GUIDANCE_LEDGER };
  snap.holdings.forEach((h, i) => {
    const bars = ds.stock_bars[h.code];
    const plan = SQ.computeUnifiedSwingPlan(ds.watchlist.find((w) => w.code === h.code), bars, { code: h.code, shares: h.shares, availableShares: h.shares, cost: h.cost }, RA.STOCK_ADVISORY[h.code], { mode: "SWING" });
    const wantUp = plan.state === "ROLLOVER_DEFENSE" ? plan.reboundTrimLow : plan.t1TrimLow;
    ok(h.plan && h.plan.stop === plan.hardStop, `${h.code} embeds the engine hardStop ${plan.hardStop}`);
    eq(h.plan.t1TrimLow, plan.t1TrimLow, `${h.code} embeds the engine t1TrimLow`);
    eq(h.plan.up, wantUp, `${h.code} upper reminder follows the line the main chart draws for state ${plan.state}`);
    eq(h.plan.asOf, bars[bars.length - 1].d, `${h.code} plan carries the date of its last static bar`);
    ok(html.indexOf("跌到 " + plan.hardStop.toFixed(2) + " 元以下，要告诉家里人") > 0, `${h.code} stop reminder is worded calmly`);
    ok(html.indexOf("按 " + h.plan.asOf + " 收盘数据计算") > 0, `${h.code} reminder shows its as-of date`);
    ok(/^\d{4}-\d{2}-\d{2}$/.test(h.plan.asOf), `${h.code} as-of date is an ISO date`);
    ok(html.indexOf('id="h' + i + '-stale"') > 0, `${h.code} has a slot to say the reminder went stale`);
  });
  eq(snap.holdings[0].plan.stop, 4.26, "demo A stop follows the swing cadence: 7% below the 4.58 cost");
  eq(snap.holdings[1].plan.stop, 24.56, "demo B stop follows the swing cadence: 7% below the 26.41 cost");
  eq(snap.holdings[0].chips.length + snap.holdings[1].chips.length, 0, "neither demo position carries a regulatory chip");
  ok(!/<li class="chip /.test(html), "the demo build renders no risk chip");

  // =========================================================================
  // 4. 可复现构建
  // =========================================================================
  const again = B({ buildTime: PINNED });
  eq(again.html, html, "same inputs + pinned build time → byte-identical html");
  const asDate = B({ buildTime: new Date(PINNED) });
  eq(asDate.html, html, "buildTime accepts a Date as well as an ISO string");
  const later = B({ buildTime: "2027-01-02T03:04:05Z" });
  const linesA = html.split("\n");
  const linesB = later.html.split("\n");
  eq(linesA.length, linesB.length, "a different build time does not change the line count");
  const diff = linesA.map((l, i) => (l === linesB[i] ? -1 : i)).filter((i) => i >= 0);
  eq(diff.length, 1, "exactly one line depends on the build time");
  ok(/id="gc-build-time"/.test(linesA[diff[0]]) && /BUILD-TIME/.test(linesA[diff[0] - 1]), "…and it is the clearly marked build-time line");
  ok(/datetime="2027-01-02T03:04:05Z">2027-01-02 11:04</.test(linesB[diff[0]]), "build time is rendered in Beijing time (UTC+8)");
  eq(later.meta.snapshot.id, meta.snapshot.id, "snapshot id depends on holdings only, not on build time");
  throws(() => B({ buildTime: "not a date" }), /build time/i, "an unparseable build time is rejected");

  // =========================================================================
  // 5. CLI：两个文件名、字节一致、打印路径/大小/SHA-256
  // =========================================================================
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gc-elder-"));
  try {
    const out1 = path.join(tmp, "a");
    const demoFile = path.join(tmp, "demo_portfolio.json");
    fs.writeFileSync(demoFile, JSON.stringify(DEMO_PORTFOLIO));
    const out0 = path.join(tmp, "empty");
    const r0 = spawnSync(process.execPath, [SCRIPT, "--out", out0, "--build-time", PINNED], { encoding: "utf8" });
    eq(r0.status, 0, "CLI without --portfolio exits 0: " + r0.stderr);
    eq(fs.readFileSync(path.join(out0, CN_NAME), "utf8"), emptyBuilt.html, "CLI without --portfolio writes the empty-state page");
    const r1 = spawnSync(process.execPath, [SCRIPT, "--portfolio", demoFile, "--out", out1, "--build-time", PINNED], { encoding: "utf8" });
    eq(r1.status, 0, "CLI exits 0: " + r1.stderr);
    const cnPath = path.join(out1, CN_NAME);
    const asciiPath = path.join(out1, ASCII_NAME);
    ok(fs.existsSync(cnPath) && fs.existsSync(asciiPath), "CLI writes both output names");
    const cnBuf = fs.readFileSync(cnPath);
    const asciiBuf = fs.readFileSync(asciiPath);
    ok(cnBuf.equals(asciiBuf), "the Chinese-named and ASCII-named files are byte-identical");
    eq(cnBuf.toString("utf8"), html, "CLI output equals buildElderStandalone() output");
    eq(fs.readdirSync(out1).length, 2, "CLI writes nothing else");
    ok(r1.stdout.indexOf(cnPath) >= 0 && r1.stdout.indexOf(asciiPath) >= 0, "CLI prints both output paths");
    ok(r1.stdout.indexOf(String(cnBuf.length)) >= 0, "CLI prints the byte size");
    ok(r1.stdout.indexOf(sha256(cnBuf)) >= 0, "CLI prints the SHA-256");
    ok(cnBuf[0] !== 0xef, "no UTF-8 BOM");

    const out2 = path.join(tmp, "b");
    const env2 = Object.assign({}, process.env, { SOURCE_DATE_EPOCH: String(Date.parse(PINNED) / 1000) });
    const r2 = spawnSync(process.execPath, [SCRIPT, "--portfolio", demoFile, "--out", out2], { encoding: "utf8", env: env2 });
    eq(r2.status, 0, "CLI honours SOURCE_DATE_EPOCH: " + r2.stderr);
    ok(fs.readFileSync(path.join(out2, ASCII_NAME)).equals(cnBuf), "SOURCE_DATE_EPOCH pins the build exactly like --build-time");

    const rBad = spawnSync(process.execPath, [SCRIPT, "--out", path.join(tmp, "c"), "--portfolio", path.join(tmp, "missing.json")], { encoding: "utf8" });
    ok(rBad.status !== 0 && /portfolio/i.test(rBad.stderr), "a missing --portfolio file fails with a clear message");
    ok(!fs.existsSync(path.join(tmp, "c", ASCII_NAME)), "…and writes nothing");
    const rFlag = spawnSync(process.execPath, [SCRIPT, "--nope"], { encoding: "utf8" });
    ok(rFlag.status !== 0 && /--nope/.test(rFlag.stderr), "an unknown flag fails instead of being ignored");
    fs.writeFileSync(path.join(tmp, "broken.json"), "{not json");
    const rJson = spawnSync(process.execPath, [SCRIPT, "--out", path.join(tmp, "d"), "--portfolio", path.join(tmp, "broken.json")], { encoding: "utf8" });
    ok(rJson.status !== 0 && /JSON/i.test(rJson.stderr), "malformed portfolio JSON fails with a clear message");

    // --portfolio：与 /api/portfolio 同形
    const portfolioFile = path.join(tmp, "portfolio.json");
    fs.writeFileSync(portfolioFile, JSON.stringify({
      schemaVersion: "4.0.0", account: "family", rev: 7, costBasis: "diluted",
      holdings: [
        { code: "688008", name: "澜起科技", shares: 200, totalShares: 200, cost: 139.5, lots: [] },
        { code: "000001", name: "平安银行", shares: 1000, cost: 11.2 }
      ],
      stars: ["688008"], elderMode: true
    }));
    const out3 = path.join(tmp, "e");
    const r3 = spawnSync(process.execPath, [SCRIPT, "--portfolio", portfolioFile, "--out", out3, "--build-time", PINNED], { encoding: "utf8" });
    eq(r3.status, 0, "CLI builds from --portfolio: " + r3.stderr);
    const customHtml = fs.readFileSync(path.join(out3, CN_NAME), "utf8");
    ok(customHtml.indexOf("澜起科技") > 0 && customHtml.indexOf("平安银行") > 0, "--portfolio holdings replace the defaults");
    ok(customHtml.indexOf("金螳螂") === -1 && customHtml.indexOf("许继电气") === -1, "default holdings are gone when --portfolio is given");

    // 真浏览器验收要用到的几个页面
    await playwrightSmoke(tmp, mod, { defaultHtmlPath: cnPath });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // =========================================================================
  // 6. dist/ 里提交的产物与当前源码一致
  // =========================================================================
  const distCn = path.join(distDir, CN_NAME);
  const distAscii = path.join(distDir, ASCII_NAME);
  ok(fs.existsSync(distCn) && fs.existsSync(distAscii), "dist/ holds both committed outputs — run: node scripts/build_elder_standalone.js");
  const distBuf = fs.readFileSync(distCn);
  ok(distBuf.equals(fs.readFileSync(distAscii)), "dist/ copies are byte-identical");
  const distTime = (distBuf.toString("utf8").match(/<time id="gc-build-time" datetime="([^"]+)">/) || [])[1];
  ok(Boolean(distTime), "dist/ output carries its build time");
  const rebuilt = mod.buildElderStandalone({ buildTime: distTime });
  eq(rebuilt.meta.snapshot.holdings.length, 0, "the committed dist/ copy is the empty default build: nobody's positions ship in the repository");
  ok(Buffer.from(rebuilt.html, "utf8").equals(distBuf), "dist/ is stale relative to scripts/, assets/, data/ or VERSION — run: node scripts/build_elder_standalone.js");

  // =========================================================================
  // 7. --portfolio 覆盖：转义、前缀、防雷芯片、无日线不猜提醒价
  // =========================================================================
  const HOSTILE = "<script>alert(1)</script>";
  const hostile = mod.buildElderStandalone({
    buildTime: PINNED,
    portfolio: { holdings: [
      { code: "600519", name: HOSTILE, shares: 100, cost: 1500 },
      { code: "688246", name: "嘉和美康\"'&</title>\u2028", shares: 200, cost: 10.4 }
    ] }
  });
  ok(hostile.html.indexOf(HOSTILE) === -1, "a hostile holding name never appears unescaped");
  ok(hostile.html.indexOf("&lt;script&gt;alert(1)&lt;/script&gt;") > 0, "…it is HTML-escaped in the card");
  eq((hostile.html.match(/<script/gi) || []).length, 1, "…and cannot open a second <script>");
  eq((hostile.html.match(/<\/script/gi) || []).length, 1, "…nor close the real one early");
  ok(hostile.html.indexOf("</title>") === hostile.html.lastIndexOf("</title>"), "…nor inject a </title>");
  ok(hostile.html.indexOf("\u2028") === -1, "U+2028 is escaped inside the embedded data");
  eq(hostile.meta.snapshot.holdings[0].name, HOSTILE, "the snapshot keeps the original name as data");
  const hostileEnv = makeEnv(hostile.html, { now: T_CLOSE });
  ok(hostileEnv.lastScript().src.indexOf("https://qt.gtimg.cn/q=sh600519,sh688246,sh000001?_=") === 0, "hostile-name build still requests the right symbols");

  // 交易所前缀：沪市主板 / 科创板 / ETF / B 股、深市、创业板、北交所 92x 与 8x/4x、与指数同号的平安银行
  const prefixCases = [["600519", "sh600519"], ["688008", "sh688008"], ["510300", "sh510300"], ["900901", "sh900901"], ["000001", "sz000001"], ["002081", "sz002081"], ["300750", "sz300750"], ["159915", "sz159915"], ["920593", "bj920593"], ["830799", "bj830799"], ["430047", "bj430047"]];
  const prefixBuild = B({ buildTime: PINNED, portfolio: { holdings: prefixCases.map((c, i) => ({ code: c[0], name: "测试" + i, shares: 100, cost: 10 })) } });
  const resolver = require(path.join(ROOT, "assets", "symbol_resolver.js"));
  prefixCases.forEach((c, i) => {
    eq(prefixBuild.meta.snapshot.holdings[i].sym, c[1], `Tencent symbol of ${c[0]}`);
    eq(resolver.toTencentSymbol(c[0]), c[1], `…agrees with the shared symbol resolver for ${c[0]}`);
  });
  eq(prefixBuild.meta.snapshot.idx.sym, "sh000001", "index stays sh000001 even when sz000001 is held");
  const prefixEnv = makeEnv(prefixBuild.html, { now: T_CLOSE });
  const prefixUrl = prefixEnv.lastScript().src;
  ok(/^https:\/\/qt\.gtimg\.cn\/q=sh600519,sh688008,sh510300,sh900901,sz000001,sz002081,sz300750,sz159915,bj920593,bj830799,bj430047,sh000001\?_=\d+$/.test(prefixUrl), "request lists every holding with an explicit prefix and the index last: " + prefixUrl);
  ok(!/[=,]\d{6}(?!\d)/.test(prefixUrl), "no bare 6-digit code is ever sent");
  // 旧北交所代码按主站登记表改写为 920 新码
  const legacy = B({ buildTime: PINNED, portfolio: { holdings: [{ code: "873593", name: "鼎智科技", shares: 100, cost: 15 }] } });
  eq(legacy.meta.snapshot.holdings[0].code, "920593", "legacy BSE code 873593 is redirected to 920593 like the main app does");
  eq(legacy.meta.snapshot.holdings[0].sym, "bj920593", "…and quoted on bj");

  // 防雷芯片：数据来自 feed_engine.REGULATORY_LEDGER 与六维排雷引擎，不手抄
  const feed = require(path.join(ROOT, "assets", "feed_engine.js"));
  const risky = mod.buildElderStandalone({
    buildTime: PINNED,
    portfolio: { holdings: [
      { code: "000877", name: "ST天山", shares: 1000, cost: 2.5 },
      { code: "688246", name: "嘉和美康", shares: 200, cost: 10.4 },
      { code: "300878", name: "维康药业", shares: 100, cost: 30 },
      { code: "920593", name: "鼎智科技", shares: 100, cost: 15 },
      { code: "688121", name: "*ST卓然", shares: 200, cost: 5 },
      { code: "603366", name: "日出东方", shares: 100, cost: 9 },
      { code: "600000", name: "ST测试", shares: 100, cost: 9 },
      { code: "601088", name: "中国神华", shares: 100, cost: 40 }
    ] }
  });
  const rh = risky.meta.snapshot.holdings;
  ["000877", "688246", "300878", "920593"].forEach((code) => {
    const reg = feed.REGULATORY_LEDGER[code];
    const h = rh.find((x) => x.code === code);
    eq(h.chips.length, 1, `${code} carries one regulatory chip`);
    eq(h.chips[0].badge, reg.regBadge, `${code} chip badge is the ledger's regBadge`);
    eq(h.chips[0].level, reg.regLevel, `${code} chip level is the ledger's regLevel`);
    eq(h.chips[0].plain, reg.elderPlain, `${code} chip text is the ledger's elder wording`);
    ok(risky.html.indexOf(reg.regBadge.replace(/&/g, "&amp;")) > 0, `${code} chip is rendered in its card`);
  });
  const auditOf = (code) => engineCtx.window.GuanChaoKernel.riskFor(ds.watchlist.find((w) => w.code === code), RA.STOCK_ADVISORY[code] || null).checks.find((c) => /监管/.test(c.dim));
  ["688121", "603366"].forEach((code) => {
    const chk = auditOf(code);
    const h = rh.find((x) => x.code === code);
    eq(chk.status, "danger", `risk engine flags ${code} on the regulatory dimension`);
    eq(h.chips.length, 1, `${code} carries a chip derived from the risk engine`);
    eq(h.chips[0].level, "danger", `${code} chip is danger level`);
    eq(h.chips[0].source, chk.badge, `${code} chip records the engine badge it came from`);
  });
  eq(rh.find((x) => x.code === "600000").chips.length, 1, "a name carrying ST gets a chip even off the watchlist (ledger board profile)");
  eq(rh.find((x) => x.code === "601088").chips.length, 0, "a clean blue chip gets no chip");
  // 构建时没有公告数据：引擎对 601088 的监管项是「未核验」——没有负面证据所以不出芯片，但也不声称查过没问题
  eq(auditOf("601088").status, "unverified", "…consistent with the risk engine (no negative evidence, and no unchecked 'clean' claim)");
  ok((risky.html.match(/<li class="chip /g) || []).length === 7, "seven risk chips rendered for the seven flagged codes");
  // 无内置日线的代码：没有提醒行，也没有任何猜出来的价位
  const noBars = rh.find((x) => x.code === "600000");
  ok(!ds.stock_bars["600000"], "fixture code 600000 has no static bars");
  eq(noBars.plan, null, "a code without static bars gets no plan");
  const noBarsIdx = rh.indexOf(noBars);
  ok(risky.html.indexOf('id="h' + noBarsIdx + '-stale"') === -1, "…and no reminder line in its card");
  const cardStart = risky.html.indexOf('id="h' + noBarsIdx + '-name"');
  const cardEnd = risky.html.indexOf("</article>", cardStart);
  ok(risky.html.slice(cardStart, cardEnd).indexOf('class="plan"') === -1, "…no '告诉家里人' price is invented for it");

  // 输入校验
  throws(() => B({ buildTime: PINNED, portfolio: { holdings: [] } }), /holding/i, "an empty portfolio is rejected");
  throws(() => B({ buildTime: PINNED, portfolio: { nope: 1 } }), /holdings/i, "a portfolio without holdings[] is rejected");
  throws(() => B({ buildTime: PINNED, portfolio: { holdings: [{ code: "abc", name: "x", shares: 1, cost: 1 }] } }), /code/i, "a holding without a 6-digit code is rejected");
  throws(() => B({ buildTime: PINNED, portfolio: { holdings: [{ code: "600519", name: "a", shares: 100, cost: 1 }, { code: "600519", name: "b", shares: 100, cost: 1 }] } }), /duplicate/i, "duplicate codes are rejected");
  throws(() => B({ buildTime: PINNED, portfolio: { holdings: [{ code: "399001", name: "深证成指", shares: 100, cost: 1 }] } }), /index|stock/i, "an index cannot be embedded as a holding");
  throws(() => B({ buildTime: PINNED, portfolio: { holdings: [{ code: "600519", name: "a", shares: 100, cost: 123456 }] } }), /cost/i, "an absurd cost is rejected");
  const zeroDropped = B({ buildTime: PINNED, portfolio: { holdings: [{ code: "600519", name: "贵州茅台", shares: 0, cost: 1500 }, { code: "601088", name: "中国神华", shares: 100, cost: 40 }] } });
  eq(zeroDropped.meta.snapshot.holdings.map((h) => h.code).join(","), "601088", "a sold-out (0 share) record is not shown as a holding");
  const bareArray = B({ buildTime: PINNED, portfolio: [{ code: "601088", name: "中国神华", totalShares: 100, cost: 40 }] });
  eq(bareArray.meta.snapshot.holdings[0].shares, 100, "a bare holdings array and totalShares are accepted");

  // =========================================================================
  // 8. 页面脚本（vm 沙箱）：脚本标签直连、解析、渲染、盈亏
  // =========================================================================
  const env = makeEnv(html, { now: T_CLOSE });
  const api = env.api;
  ok(api && typeof api.parseTencentQuote === "function" && typeof api.pollIntervalMs === "function" && typeof api.calcPnl === "function", "page exposes its pure helpers on window.GuanChaoElder");
  eq(env.scripts.length, 1, "page starts exactly one quote request on load");
  const s1 = env.lastScript();
  ok(/^https:\/\/qt\.gtimg\.cn\/q=sz002081,sz000400,sh000001\?_=\d+$/.test(s1.src), "script-tag transport URL: " + s1.src);
  eq(s1.src, "https://qt.gtimg.cn/q=sz002081,sz000400,sh000001?_=" + T_CLOSE, "cache-buster is the request time");
  eq(s1.charset, "gbk", "script tag asks for GBK decoding");
  ok(s1.parentNode === env.document.head, "script tag is attached to <head>");
  eq(env.timersOf(8000).length, 1, "an 8 s timeout guards the request");
  // 首次请求未返回前：一律 "--"
  eq(env.text("h0-px"), "--", "no price before the first quote");
  eq(env.text("h0-pnl"), "--", "no P&L before the first quote");
  eq(env.text("gc-idx-px"), "--", "no index level before the first quote");
  eq(env.text("gc-status"), "正在取行情，请稍等…", "status says it is loading");
  eq(env.text("h0-shares"), "3,000 股", "shares shown from the snapshot");

  env.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  ok(s1.parentNode === null, "script tag is removed after load");
  ok(env.sandbox.v_sz002081 === undefined && env.sandbox.v_sh000001 === undefined, "v_* globals are consumed so a later failed load cannot re-read them");
  eq(env.timersOf(8000).length, 0, "timeout is cleared after load");

  eq(env.text("h0-px"), "4.42", "金螳螂 price");
  eq(env.text("h0-chg"), "今天跌 0.21 元（-4.54%）", "金螳螂 change in 元 and %");
  ok(/\bdown\b/.test(env.el("h0-px").className) && /\bdown\b/.test(env.el("h0-chg").className), "a fall is green (A-share convention)");
  eq(env.text("h0-time"), "行情时间 15:00:03", "金螳螂 card carries the quote's own timestamp");
  eq(env.text("h0-hl"), "最高 4.63 元，最低 4.36 元", "金螳螂 high / low");
  eq(env.text("h0-shares"), "3,000 股", "金螳螂 shares");
  eq(env.text("h0-cost"), "4.58 元", "金螳螂 cost");
  eq(env.text("h0-mv"), "13,260.00 元", "金螳螂 market value = 3,000 × 4.42");
  eq(env.text("h0-pnl"), "亏 480.00 元（-3.49%）", "金螳螂 P&L = 3,000 × (4.42 − 4.58) exactly");
  ok(/\bdown\b/.test(env.el("h0-pnl").className), "a loss is green");
  eq(env.text("h0-say"), "今天跌得比较多，没有到需要处理的价格。", "金螳螂 plain-language status (4.42 is above the 4.26 stop)");

  eq(env.text("h1-px"), "26.25", "许继电气 price");
  eq(env.text("h1-chg"), "今天涨 0.08 元（+0.31%）", "许继电气 change in 元 and %");
  ok(/\bup\b/.test(env.el("h1-px").className) && /\bup\b/.test(env.el("h1-chg").className), "a rise is red (A-share convention)");
  eq(env.text("h1-mv"), "15,750.00 元", "许继电气 market value = 600 × 26.25");
  eq(env.text("h1-pnl"), "亏 96.00 元（-0.61%）", "许继电气 P&L = 600 × (26.25 − 26.41) exactly");
  eq(env.text("h1-say"), "今天小涨，没有到需要处理的价格。", "许继电气 plain-language status");

  eq(env.text("gc-idx-px"), "3,635.07", "上证指数 level");
  eq(env.text("gc-idx-chg"), "今天跌 4.37 点（-0.12%）", "上证指数 change in points and %");
  eq(env.text("gc-idx-time"), "行情时间 15:00:03", "index carries its own timestamp");
  eq(env.text("gc-status"), "行情时间 15:00:03 · 腾讯财经", "live status line");
  ok(/\bok\b/.test(env.el("gc-status").className) && !/\bwarn\b/.test(env.el("gc-status").className), "live status is not amber");
  ok(env.el("gc-help").hidden === true, "no troubleshooting hint while live");

  // 轮询节奏：交易时段 5 秒，其它 60 秒
  eq(env.timersOf(5000).length, 1, "15:00:30 Beijing on a weekday → next poll in 5 s");
  eq(env.timersOf(60000).length, 0, "…and no 60 s timer");

  // 失败路径（曾经成功过）：琥珀色提示 + 保留上次数字
  env.setNow(T_CLOSE + 5000);
  env.runTimer(env.timersOf(5000)[0]);
  eq(env.scripts.length, 2, "poll timer starts the next request");
  eq(env.lastScript().src, "https://qt.gtimg.cn/q=sz002081,sz000400,sh000001?_=" + (T_CLOSE + 5000), "next request has a fresh cache-buster");
  env.fail();
  eq(env.text("gc-status"), "行情暂时连不上，显示的是上次的数字（15:00:03）", "failure after success says the numbers are the last ones");
  ok(/\bwarn\b/.test(env.el("gc-status").className), "failure status is amber");
  eq(env.text("h0-px"), "4.42", "last real price stays on screen");
  eq(env.text("h0-pnl"), "亏 480.00 元（-3.49%）", "last real P&L stays on screen");
  ok(env.lastScript().parentNode === null, "failed script tag is removed");
  eq(env.timersOf(5000).length, 1, "polling continues after a failure");
  // 恢复
  env.runTimer(env.timersOf(5000)[0]);
  env.deliver({ sz002081: LINE_JTL.replace("~4.42~", "~4.45~").replace("20261209150003", "20261209150012"), sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(env.text("h0-px"), "4.45", "recovers with the new price");
  eq(env.text("gc-status"), "行情时间 15:00:12 · 腾讯财经", "status goes back to live with the newest quote time");
  ok(!/\bwarn\b/.test(env.el("gc-status").className), "amber is cleared on recovery");
  eq(env.text("h0-pnl"), "亏 390.00 元（-2.84%）", "P&L follows the new price: 3,000 × (4.45 − 4.58)");
  // 旧时间戳的报文不能把新数字冲掉
  env.runTimer(env.timersOf(5000)[0]);
  env.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(env.text("h0-px"), "4.45", "an older-stamped packet never overwrites a newer quote");

  // 加载成功但报文是空的 / 串码：按失败处理
  env.runTimer(env.timersOf(5000)[0]);
  env.deliver({});
  ok(/\bwarn\b/.test(env.el("gc-status").className), "a load that defines no quote counts as a failure");
  env.runTimer(env.timersOf(5000)[0]);
  env.deliver({ sz002081: LINE_XJ, sz000400: LINE_JTL, sh000001: LINE_PINGAN });
  ok(/\bwarn\b/.test(env.el("gc-status").className), "quotes whose code does not match the requested symbol are refused");
  eq(env.text("h0-px"), "4.45", "…and never displayed");
  eq(env.text("gc-idx-px"), "3,635.07", "a 12-yuan line can never be shown as the index (GC-01 guard)");

  // 从未成功：琥珀色 + "--"
  const envFail = makeEnv(html, { now: T_CLOSE });
  envFail.fail();
  eq(envFail.text("gc-status"), "行情暂时连不上，还没有取到数字。", "failure with no quote ever says so plainly");
  ok(/\bwarn\b/.test(envFail.el("gc-status").className), "…in amber");
  ["h0-px", "h1-px", "gc-idx-px", "h0-pnl", "h1-pnl", "h0-mv", "h1-mv", "h0-chg", "h1-chg", "gc-idx-chg"].forEach((id) => eq(envFail.text(id), "--", `${id} shows -- when no quote ever arrived`));
  eq(envFail.text("h0-time"), "行情时间 --", "no quote time is invented");
  eq(envFail.text("h0-say"), "还没有取到行情。", "card says there is no quote yet");
  ok(envFail.el("gc-help").hidden === false, "troubleshooting hint appears when nothing ever loaded");
  eq(envFail.text("h0-shares"), "3,000 股", "holdings stay readable offline");
  eq(envFail.timersOf(5000).length, 1, "keeps retrying");
  // 超时路径
  const envTimeout = makeEnv(html, { now: T_EVENING });
  const hung = envTimeout.lastScript();
  envTimeout.runTimer(envTimeout.timersOf(8000)[0]);
  ok(hung.parentNode === null, "a hung request is removed on timeout");
  eq(envTimeout.text("gc-status"), "行情暂时连不上，还没有取到数字。", "timeout is reported like any failure");
  eq(envTimeout.text("h1-px"), "--", "timeout leaves prices at --");
  eq(envTimeout.timersOf(60000).length, 1, "18:30 Beijing → next attempt in 60 s");
  hung.onload && hung.onload();
  eq(envTimeout.text("h1-px"), "--", "a late onload after timeout is ignored");
  // 手动刷新
  envTimeout.el("gc-refresh").fire("click");
  eq(envTimeout.scripts.length, 2, "「刷新一下」 starts a request immediately");
  eq(envTimeout.timersOf(60000).length, 0, "…and replaces the pending poll timer");
  envTimeout.el("gc-refresh").fire("click");
  eq(envTimeout.scripts.length, 2, "requests are single-flight: a second tap while one is in flight does nothing");
  envTimeout.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(envTimeout.text("gc-status"), "行情时间 15:00:03 · 腾讯财经 · 现在不是交易时间", "after hours the status adds that the market is closed");
  eq(envTimeout.text("h0-chg"), "今天跌 0.21 元（-4.54%）", "same-day close still reads as today");

  // 周六打开：行情是上个交易日的，文案与时间戳都要说清楚
  const envSat = makeEnv(html, { now: T_SATURDAY });
  envSat.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(envSat.text("h0-time"), "行情时间 12月9日 15:00:03", "an older quote shows its date, not just a clock time");
  eq(envSat.text("h0-chg"), "上个交易日跌 0.21 元（-4.54%）", "an older quote is not called today");
  eq(envSat.text("h0-say"), "上个交易日跌得比较多，没有到需要处理的价格。", "status sentence follows");
  eq(envSat.text("gc-status"), "行情时间 12月9日 15:00:03 · 腾讯财经 · 现在不是交易时间", "status line shows the quote date on a weekend");
  eq(envSat.timersOf(60000).length, 1, "Saturday → 60 s polling");

  // 标签页隐藏时暂停
  const envHide = makeEnv(html, { now: T_CLOSE });
  envHide.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(envHide.timersOf(5000).length, 1, "polling is scheduled while visible");
  envHide.document.visibilityState = "hidden";
  envHide.document.hidden = true;
  envHide.fireDoc("visibilitychange");
  eq(envHide.liveTimers().length, 0, "hiding the tab cancels the poll timer");
  eq(envHide.scripts.length, 1, "no request while hidden");
  envHide.document.visibilityState = "visible";
  envHide.document.hidden = false;
  envHide.fireDoc("visibilitychange");
  eq(envHide.scripts.length, 2, "coming back refreshes immediately");
  envHide.document.visibilityState = "hidden";
  envHide.document.hidden = true;
  envHide.fireDoc("visibilitychange");
  envHide.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(envHide.liveTimers().length, 0, "a request finishing while hidden does not re-arm polling");
  // 在后台标签页里打开：等到可见才发第一个请求
  const envBg = makeEnv(html, { now: T_CLOSE, hidden: true });
  eq(envBg.scripts.length, 0, "opened in the background: no request until the page is visible");
  eq(envBg.liveTimers().length, 0, "opened in the background: no poll timer either");
  envBg.document.visibilityState = "visible";
  envBg.document.hidden = false;
  envBg.fireDoc("visibilitychange");
  eq(envBg.scripts.length, 1, "opened in the background: first request goes out when it becomes visible");

  // =========================================================================
  // 9. 轮询间隔：按 UTC 推算北京时间，与本机时区无关
  // =========================================================================
  const instants = [
    [Date.UTC(2026, 11, 9, 1, 14, 59), 60000, "周三 09:14:59 开盘集合竞价前"],
    [Date.UTC(2026, 11, 9, 1, 15, 0), 5000, "周三 09:15:00"],
    [Date.UTC(2026, 11, 9, 2, 0, 0), 5000, "周三 10:00"],
    [Date.UTC(2026, 11, 9, 3, 30, 30), 5000, "周三 11:30:30"],
    [Date.UTC(2026, 11, 9, 3, 31, 0), 60000, "周三 11:31 午休"],
    [Date.UTC(2026, 11, 9, 4, 59, 59), 60000, "周三 12:59:59"],
    [Date.UTC(2026, 11, 9, 5, 0, 0), 5000, "周三 13:00"],
    [Date.UTC(2026, 11, 9, 7, 0, 30), 5000, "周三 15:00:30 收盘那一分钟"],
    [Date.UTC(2026, 11, 9, 7, 1, 0), 60000, "周三 15:01"],
    [Date.UTC(2026, 11, 9, 16, 30, 0), 60000, "周四 00:30"],
    [Date.UTC(2026, 11, 11, 6, 0, 0), 5000, "周五 14:00"],
    [Date.UTC(2026, 11, 11, 18, 0, 0), 60000, "周六 02:00（UTC 仍是周五）"],
    [Date.UTC(2026, 11, 12, 2, 0, 0), 60000, "周六 10:00"],
    [Date.UTC(2026, 11, 13, 2, 0, 0), 60000, "周日 10:00"],
    [Date.UTC(2026, 11, 13, 17, 30, 0), 60000, "周一 01:30（UTC 仍是周日）"],
    [Date.UTC(2026, 11, 14, 1, 30, 0), 5000, "周一 09:30"],
    [Date.UTC(2026, 5, 15, 1, 30, 0), 5000, "夏令时月份的周一 09:30（北京时间没有夏令时）"]
  ];
  eq(new Date(Date.UTC(2026, 11, 9)).getUTCDay(), 3, "fixture sanity: 2026-12-09 is a Wednesday");
  const tzBefore = process.env.TZ;
  [undefined, "UTC", "Asia/Shanghai", "America/New_York", "Pacific/Kiritimati", "Pacific/Pago_Pago"].forEach((tz) => {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    instants.forEach(([ms, want, label]) => {
      eq(api.pollIntervalMs(ms), want, `poll interval at ${label} with TZ=${tz || "default"}`);
      eq(api.isTradingTime(ms), want === 5000, `isTradingTime at ${label} with TZ=${tz || "default"}`);
    });
  });
  if (tzBefore === undefined) delete process.env.TZ; else process.env.TZ = tzBefore;

  // =========================================================================
  // 10. 解析器与主站 feed_engine 对拍
  // =========================================================================
  const parityKeys = ["code", "name", "price", "prevClose", "chg", "pct", "open", "high", "low", "isPreOpen"];
  [["sh688008", REAL_SAMPLE], ["sz002081", LINE_JTL], ["sz000400", LINE_XJ], ["sh000001", LINE_SSE], ["sz000001", LINE_PINGAN], ["sz000400", LINE_PREOPEN]].forEach(([sym, line]) => {
    const mine = api.parseTencentQuote(sym, line);
    const ref = feed.parseTencentQuote(sym, line);
    ok(mine && ref, `both parsers accept the ${sym} packet`);
    parityKeys.forEach((k) => eq(mine[k], ref[k], `parser parity on ${sym}.${k}`));
    eq(Number(mine.t) || 0, ref.exchangeTs, `parser parity on ${sym} exchange timestamp`);
  });
  const real = api.parseTencentQuote("sh688008", REAL_SAMPLE);
  eq(real.price, 142.8, "real-format sample: price");
  eq(real.prevClose, 144.6, "real-format sample: previous close");
  eq(real.chg, -1.8, "real-format sample: change");
  eq(real.pct, -1.24, "real-format sample: change %");
  eq(real.t, "20261209092503", "real-format sample: timestamp");
  eq(real.name, "澜起科技", "real-format sample: name");
  eq(real.limitUp, 173.52, "real-format sample: limit-up from field 47");
  eq(real.limitDown, 115.68, "real-format sample: limit-down from field 48");
  ok(real.limitUp === feed.parseTencentQuote("sh688008", REAL_SAMPLE).limitUp && real.limitDown === feed.parseTencentQuote("sh688008", REAL_SAMPLE).limitDown, "limit prices agree with feed_engine");
  [null, undefined, "", "1~x", 'v_pv_none_match="1";', new Array(60).fill("").join("~"), 42].forEach((bad) => {
    eq(api.parseTencentQuote("sz002081", bad), null, `parser rejects ${JSON.stringify(String(bad)).slice(0, 30)}`);
    eq(feed.parseTencentQuote("sz002081", bad), null, "…and so does feed_engine");
  });

  // 科创板真实格式报文走完整页面：09:25 集合竞价结果
  const star = B({ buildTime: PINNED, portfolio: { holdings: [{ code: "688008", name: "澜起科技", shares: 200, cost: 139.5 }, { code: "000001", name: "平安银行", shares: 1000, cost: 11.2 }] } });
  const envStar = makeEnv(star.html, { now: Date.UTC(2026, 11, 9, 1, 25, 10) });
  eq(envStar.lastScript().src.split("?")[0], "https://qt.gtimg.cn/q=sh688008,sz000001,sh000001", "688 → sh, held 000001 → sz, index → sh000001");
  envStar.deliver({ sh688008: REAL_SAMPLE, sz000001: LINE_PINGAN.replace("20261209150003", "20261209092503"), sh000001: LINE_SSE.replace("20261209150003", "20261209092503") });
  eq(envStar.text("h0-px"), "142.80", "real-format packet renders its price");
  eq(envStar.text("h0-chg"), "今天跌 1.80 元（-1.24%）", "real-format packet renders its change");
  eq(envStar.text("h0-pnl"), "赚 660.00 元（+2.37%）", "P&L on the real-format packet: 200 × (142.80 − 139.50)");
  ok(/\bup\b/.test(envStar.el("h0-pnl").className), "a gain is red");
  eq(envStar.text("h1-px"), "11.52", "held sz000001 (平安银行) shows the bank's price…");
  eq(envStar.text("gc-idx-px"), "3,635.07", "…while the index line shows sh000001");
  eq(envStar.text("h1-pnl"), "赚 320.00 元（+2.86%）", "平安银行 P&L: 1,000 × (11.52 − 11.20)");
  eq(envStar.timersOf(5000).length, 1, "09:25 Beijing → 5 s polling");

  // 开盘前 / 停牌：没有成交就不说涨跌，显示上一个收盘价并标明
  const envPre = makeEnv(html, { now: Date.UTC(2026, 11, 10, 1, 18, 5) });
  envPre.deliver({ sz002081: LINE_JTL, sz000400: LINE_PREOPEN, sh000001: LINE_SSE });
  eq(envPre.text("h1-pxlbl"), "上一个交易日收盘价", "pre-open: the big number is labelled as the previous close");
  eq(envPre.text("h1-px"), "26.17", "pre-open: shows the previous close");
  eq(envPre.text("h1-chg"), "今天还没有成交", "pre-open: no change is claimed");
  ok(!/\b(up|down)\b/.test(envPre.el("h1-pxlbl").className) && !/\b(up|down)\b/.test(envPre.el("h1-px").className), "pre-open: no red/green");
  ok(envPre.el("h1-hl").hidden === true, "pre-open: no high/low");
  eq(envPre.text("h1-pnl"), "亏 144.00 元（-0.91%）", "pre-open: P&L is on the previous close, 600 × (26.17 − 26.41)");
  eq(envPre.text("h0-pxlbl"), "现在价格", "a normal quote keeps the normal label");
  eq(envPre.text("h0-chg"), "上个交易日跌 0.21 元（-4.54%）", "yesterday's quote next to a pre-open one is not called today");

  // 触发提醒价
  const envStop = makeEnv(html, { now: T_CLOSE });
  envStop.deliver({ sz002081: LINE_JTL.replace("~4.42~", "~4.15~"), sz000400: LINE_XJ.replace("~26.25~", "~29.30~"), sh000001: LINE_SSE });
  eq(envStop.text("h0-say"), "今天跌停了，已经跌到 4.26 元以下了，请告诉家里人。", "price under the stop level asks to tell the family");
  ok(/\bdanger\b/.test(envStop.el("h0-say").className), "…with the danger tone");
  eq(envStop.text("h1-say"), "今天涨停了，已经涨到 29.23 元以上了，可以告诉家里人。", "price over the upper level says so");
  ok(/\bwarn\b/.test(envStop.el("h1-say").className), "…with the amber tone");
  ok(envStop.el("h0-stale").hidden === true, "fresh reminder: no staleness note");
  // 跌停 / 涨停
  const envLimit = makeEnv(html, { now: T_CLOSE });
  envLimit.deliver({ sz002081: LINE_JTL.replace("~4.42~", "~4.17~").replace("~-4.54~", "~-9.94~"), sz000400: LINE_XJ.replace("~26.25~", "~28.79~").replace("~0.31~", "~10.01~"), sh000001: LINE_SSE });
  ok(envLimit.text("h0-say").indexOf("今天跌停了") === 0, "limit-down is named");
  ok(envLimit.text("h1-say").indexOf("今天涨停了") === 0, "limit-up is named");
  // 提醒价过期：数据日之后超过 10 天，不再说"没有到需要处理的价格"
  const T_LATER = Date.UTC(2026, 11, 28, 7, 0, 30);
  const envStale = makeEnv(html, { now: T_LATER });
  envStale.deliver({ sz002081: LINE_JTL.replace("20261209150003", "20261228150003"), sz000400: LINE_XJ.replace("20261209150003", "20261228150003"), sh000001: LINE_SSE.replace("20261209150003", "20261228150003") });
  eq(envStale.text("h0-say"), "今天跌得比较多。", "a stale plan no longer reassures");
  ok(envStale.el("h0-stale").hidden === false && /12月9日/.test(envStale.text("h0-stale")) && /请家里人发一份新的/.test(envStale.text("h0-stale")), "…and asks for a fresh file, naming the data date");
  // 运行时戴帽：腾讯返回的名字带 ST 而快照里没有
  const envSt = makeEnv(html, { now: T_CLOSE });
  ok(envSt.el("h0-st").hidden === true, "runtime ST chip is hidden by default");
  envSt.deliver({ sz002081: LINE_JTL.replace("金螳螂", "*ST金螳"), sz000400: LINE_XJ, sh000001: LINE_SSE });
  ok(envSt.el("h0-st").hidden === false, "a live name carrying ST raises the chip");
  ok(envSt.el("h1-st").hidden === true, "…only on that card");

  // 盈亏算术：与 BigInt 精确值逐笔对拍
  let seed = 20261209;
  function rnd(n) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }
  for (let i = 0; i < 2500; i++) {
    const shares = (1 + rnd(100000)) * (rnd(4) === 0 ? 1 : 100);
    const priceCents = 1 + rnd(i % 5 === 0 ? 300000 : 9999);
    const cost4 = 1 + rnd(i % 5 === 0 ? 30000000 : 999999);
    const r = api.calcPnl(shares, cost4 / 10000, priceCents / 100);
    const diff4 = (BigInt(priceCents) * 100n - BigInt(cost4)) * BigInt(shares);
    const abs = diff4 < 0n ? -diff4 : diff4;
    const cents = Number((abs + 50n) / 100n) * (diff4 < 0n ? -1 : 1);
    if (r.cents !== cents) throw new Error(`P&L mismatch: ${shares} × (${priceCents / 100} − ${cost4 / 10000}) got ${r.cents} want ${cents}`);
    if (r.mvCents !== Number(BigInt(priceCents) * BigInt(shares))) throw new Error(`market value mismatch for ${shares} × ${priceCents / 100}`);
  }
  passed++;
  eq(api.calcPnl(3000, 4.58, 4.42).cents, -48000, "calcPnl: 金螳螂 −480.00 元");
  eq(api.calcPnl(600, 26.41, 26.25).cents, -9600, "calcPnl: 许继电气 −96.00 元");
  eq(api.calcPnl(600, 26.41, 26.25).mvCents, 1575000, "calcPnl: 许继电气 market value 15,750.00 元");
  eq(api.calcPnl(100, 0.1 + 0.2, 0.3).cents, 0, "calcPnl is immune to 0.1 + 0.2 float noise");
  eq(api.calcPnl(100, 0, 5).pct, null, "calcPnl: unknown cost gives no percentage");

  // =========================================================================
  // 11. 改持仓：大按钮表单、localStorage 持久化、恢复出厂持仓
  // =========================================================================
  const KEY = "guanchao_elder_holdings_v" + snap.v;
  eq(snap.v, 1, "storage schema version");
  const store = {};
  const envEdit = makeEnv(html, { now: T_CLOSE, storageData: store });
  envEdit.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  ok(envEdit.el("h0-form").hidden === true, "edit form starts closed");
  envEdit.el("h0-edit").fire("click");
  ok(envEdit.el("h0-form").hidden === false, "「改股数和成本」 opens the form");
  eq(envEdit.el("h0-in-shares").value, "3000", "form is prefilled with current shares");
  eq(envEdit.el("h0-in-cost").value, "4.58", "form is prefilled with current cost");
  envEdit.el("h0-minus").fire("click");
  eq(envEdit.el("h0-in-shares").value, "2900", "big minus button takes 100 shares off");
  envEdit.el("h0-plus").fire("click");
  envEdit.el("h0-plus").fire("click");
  eq(envEdit.el("h0-in-shares").value, "3100", "big plus button adds 100 shares");
  envEdit.el("h0-in-shares").value = "abc";
  const evBad = envEdit.el("h0-form").fire("submit");
  ok(evBad.defaultPrevented === true, "form submit never navigates");
  ok(envEdit.el("h0-err").hidden === false && envEdit.text("h0-err").length > 0, "a non-number is refused with a plain message");
  ok(envEdit.el("h0-form").hidden === false, "form stays open on error");
  eq(Object.keys(store).filter((k) => k === KEY).length, 0, "nothing is saved on error");
  envEdit.el("h0-in-shares").value = "1500.5";
  envEdit.el("h0-form").fire("submit");
  ok(envEdit.el("h0-err").hidden === false, "fractional shares are refused");
  envEdit.el("h0-in-shares").value = "1500";
  envEdit.el("h0-in-cost").value = "-1";
  envEdit.el("h0-form").fire("submit");
  ok(envEdit.el("h0-err").hidden === false, "a negative cost is refused");
  envEdit.el("h0-in-shares").value = " １，５００ ";
  envEdit.el("h0-in-cost").value = "４．５０";
  envEdit.el("h0-form").fire("submit");
  ok(envEdit.el("h0-err").hidden === true && envEdit.el("h0-form").hidden === true, "full-width digits typed with a Chinese keyboard are accepted");
  eq(envEdit.text("h0-shares"), "1,500 股", "card shows the edited shares");
  eq(envEdit.text("h0-cost"), "4.50 元", "card shows the edited cost");
  eq(envEdit.text("h0-pnl"), "亏 120.00 元（-1.78%）", "P&L is recomputed: 1,500 × (4.42 − 4.50)");
  eq(envEdit.text("h0-mv"), "6,630.00 元", "market value is recomputed");
  ok(envEdit.el("h0-edited").hidden === false && /3,000 股/.test(envEdit.text("h0-edited")) && /4\.58/.test(envEdit.text("h0-edited")), "card says it was edited and what the family's numbers were");
  ok(Object.prototype.hasOwnProperty.call(store, KEY), "edit is persisted under the versioned key " + KEY);
  const saved = JSON.parse(store[KEY]);
  eq(saved.v, 1, "stored payload carries the schema version");
  eq(saved.id, snap.id, "stored payload is tied to the embedded snapshot");
  eq(JSON.stringify(saved.edits), JSON.stringify({ "002081": { shares: 1500, cost: 4.5 } }), "stored payload holds only the edit");
  eq(envEdit.text("h1-shares"), "600 股", "other holdings are untouched");
  // 重新打开页面：改动还在
  const envReopen = makeEnv(html, { now: T_CLOSE, storageData: store });
  eq(envReopen.text("h0-shares"), "1,500 股", "edit survives a reload");
  envReopen.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(envReopen.text("h0-pnl"), "亏 120.00 元（-1.78%）", "…and drives P&L after reload");
  // 取消
  envReopen.el("h1-edit").fire("click");
  envReopen.el("h1-in-shares").value = "900";
  envReopen.el("h1-cancel").fire("click");
  ok(envReopen.el("h1-form").hidden === true, "「不改了」 closes the form");
  eq(envReopen.text("h1-shares"), "600 股", "…without changing anything");
  // 恢复出厂持仓：两次点击确认
  envReopen.el("gc-reset").fire("click");
  eq(envReopen.text("h0-shares"), "1,500 股", "first tap on 恢复出厂持仓 only asks for confirmation");
  ok(envReopen.text("gc-reset").indexOf("再点一次") >= 0, "button asks to tap again");
  envReopen.el("gc-reset").fire("click");
  eq(envReopen.text("h0-shares"), "3,000 股", "second tap restores the embedded shares");
  eq(envReopen.text("h0-cost"), "4.58 元", "…and cost");
  eq(envReopen.text("h0-pnl"), "亏 480.00 元（-3.49%）", "…and P&L");
  ok(envReopen.el("h0-edited").hidden === true, "edited note disappears");
  ok(!Object.prototype.hasOwnProperty.call(store, KEY), "stored edits are removed");
  eq(envReopen.text("gc-reset"), "恢复出厂持仓", "button label returns");
  // 确认超时自动撤回
  envReopen.el("gc-reset").fire("click");
  const confirmTimer = envReopen.liveTimers().filter((t) => t.ms !== 5000 && t.ms !== 60000 && t.ms !== 8000)[0];
  ok(Boolean(confirmTimer), "confirmation is time-limited");
  envReopen.runTimer(confirmTimer);
  eq(envReopen.text("gc-reset"), "恢复出厂持仓", "an unconfirmed restore quietly cancels");
  // 把数字改回原样 = 没有改动
  envReopen.el("h0-edit").fire("click");
  envReopen.el("h0-in-shares").value = "3000";
  envReopen.el("h0-in-cost").value = "4.58";
  envReopen.el("h0-form").fire("submit");
  ok(!Object.prototype.hasOwnProperty.call(store, KEY) && envReopen.el("h0-edited").hidden === true, "saving the family's own numbers stores no edit");
  // 卖光：0 股
  envReopen.el("h1-edit").fire("click");
  envReopen.el("h1-in-shares").value = "0";
  envReopen.el("h1-form").fire("submit");
  eq(envReopen.text("h1-shares"), "0 股", "0 shares is allowed (sold out)");
  eq(envReopen.text("h1-pnl"), "--", "no P&L on an empty position");
  eq(envReopen.text("h1-px"), "26.25", "price is still shown");
  // 家里人发来新文件（快照变了）：以新文件为准，旧改动作废
  const newer = B({ buildTime: PINNED, portfolio: { holdings: [{ code: "002081", name: "金螳螂", shares: 1300, cost: 4.58 }, { code: "000400", name: "许继电气", shares: 600, cost: 26.41 }] } });
  ok(newer.meta.snapshot.id !== snap.id, "a changed snapshot has a different id");
  const staleStore = {};
  staleStore[KEY] = JSON.stringify({ v: 1, id: snap.id, edits: { "002081": { shares: 1500, cost: 4.5 } } });
  const envNewer = makeEnv(newer.html, { now: T_CLOSE, storageData: staleStore });
  eq(envNewer.text("h0-shares"), "1,300 股", "edits made against an older snapshot do not override a newer file");
  // 损坏 / 恶意的存储内容不会弄坏页面
  [
    "{broken", "null", "[]", JSON.stringify({ v: 2, id: snap.id, edits: { "002081": { shares: 1, cost: 1 } } }),
    JSON.stringify({ v: 1, id: snap.id, edits: { "002081": { shares: -5, cost: "x" }, "999999": { shares: 1, cost: 1 }, "__proto__": { shares: 1, cost: 1 } } }),
    JSON.stringify({ v: 1, id: snap.id, edits: "nope" })
  ].forEach((raw, i) => {
    const bad = {};
    bad[KEY] = raw;
    const e = makeEnv(html, { now: T_CLOSE, storageData: bad });
    eq(e.text("h0-shares"), "3,000 股", `corrupt stored payload #${i} falls back to the embedded snapshot`);
  });
  // localStorage 不可用（file:// WebView、无痕模式）：退化为仅本次有效
  ["throws", "absent", "quota"].forEach((mode) => {
    const e = makeEnv(html, { now: T_CLOSE, storage: mode });
    e.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
    eq(e.text("h0-px"), "4.42", `page works when localStorage is ${mode}`);
    e.el("h0-edit").fire("click");
    e.el("h0-in-shares").value = "1000";
    e.el("h0-form").fire("submit");
    eq(e.text("h0-shares"), "1,000 股", `edit applies in memory when localStorage is ${mode}`);
    eq(e.text("h0-pnl"), "亏 160.00 元（-3.49%）", `P&L follows the in-memory edit when localStorage is ${mode}`);
    ok(/记不住/.test(e.text("h0-edited")), `card warns that this browser will not remember the edit (${mode})`);
    e.el("gc-reset").fire("click");
    e.el("gc-reset").fire("click");
    eq(e.text("h0-shares"), "3,000 股", `restore works when localStorage is ${mode}`);
  });

  // =========================================================================
  // 12. 语音播报
  // =========================================================================
  const envVoice = makeEnv(html, { now: T_CLOSE });
  ok(envVoice.el("gc-speak").hidden === false, "read-aloud button is shown when speechSynthesis exists");
  ok(envVoice.el("gc-stop").hidden === true, "stop button is hidden until speaking");
  eq(envVoice.speech.spoken.length, 0, "never auto-plays on load");
  envVoice.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(envVoice.speech.spoken.length, 0, "never auto-plays when quotes arrive");
  envVoice.el("gc-speak").fire("click");
  const said = envVoice.speech.spoken;
  ok(said.length >= 3, "speaks the index and one utterance per holding");
  said.forEach((u) => {
    eq(u.lang, "zh-CN", "utterance language is zh-CN");
    ok(u.rate > 0.6 && u.rate < 1, "utterance is slightly slower than normal");
    ok(!/--|undefined|NaN|null|\[object/.test(u.text), "no placeholder leaks into speech: " + u.text);
    ok(!/[+\-]\d|%|,\d{3}/.test(u.text), "numbers are phrased for speech (no signs, % or thousands separators): " + u.text);
  });
  const all = said.map((u) => u.text).join("\n");
  ok(/上证指数，3635\.07 点，今天跌了 4\.37 点，跌幅百分之 0\.12。/.test(all), "index is read naturally: " + said[0].text);
  const jtl = said.filter((u) => u.text.indexOf("金螳螂") === 0)[0];
  ok(Boolean(jtl), "one utterance starts with 金螳螂");
  eq(jtl.text, "金螳螂，现在 4.42 元，今天跌了 0.21 元，跌幅百分之 4.54。您有 3000 股，成本 4.58 元，现在亏 480 元。没有到需要处理的价格。", "金螳螂 is read with name, price, today's change and P&L");
  const xj = said.filter((u) => u.text.indexOf("许继电气") === 0)[0];
  eq(xj.text, "许继电气，现在 26.25 元，今天涨了 0.08 元，涨幅百分之 0.31。您有 600 股，成本 26.41 元，现在亏 96 元。没有到需要处理的价格。", "许继电气 is read with name, price, today's change and P&L");
  ok(envVoice.el("gc-speak").hidden === true && envVoice.el("gc-stop").hidden === false, "while speaking the button turns into stop");
  const cancelsBefore = envVoice.speech.cancelled;
  envVoice.el("gc-stop").fire("click");
  ok(envVoice.speech.cancelled > cancelsBefore, "stop cancels speech");
  ok(envVoice.el("gc-speak").hidden === false && envVoice.el("gc-stop").hidden === true, "buttons return after stop");
  // 读完自动复位
  envVoice.el("gc-speak").fire("click");
  const lastU = envVoice.speech.spoken[envVoice.speech.spoken.length - 1];
  ok(typeof lastU.onend === "function", "last utterance has an end handler");
  lastU.onend({});
  ok(envVoice.el("gc-speak").hidden === false, "buttons return when reading finishes");
  // 读不出声音：给一句话提示
  envVoice.el("gc-speak").fire("click");
  const errU = envVoice.speech.spoken[envVoice.speech.spoken.length - 1];
  errU.onerror({ error: "synthesis-failed" });
  ok(envVoice.el("gc-voice-msg").hidden === false && envVoice.text("gc-voice-msg").length > 0, "a synthesis error is explained");
  ok(envVoice.el("gc-speak").hidden === false, "…and the button returns");
  // 还没有行情时点播报
  const envVoiceEmpty = makeEnv(html, { now: T_CLOSE });
  envVoiceEmpty.fail();
  envVoiceEmpty.el("gc-speak").fire("click");
  eq(envVoiceEmpty.speech.spoken.length, 1, "with no quote, one short utterance");
  ok(/还没有取到行情/.test(envVoiceEmpty.speech.spoken[0].text) && !/\d/.test(envVoiceEmpty.speech.spoken[0].text), "…that says so and reads no number");
  // 连不上时读的是上次的数字，要先说明
  const envVoiceStale = makeEnv(html, { now: T_CLOSE });
  envVoiceStale.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  envVoiceStale.runTimer(envVoiceStale.timersOf(5000)[0]);
  envVoiceStale.fail();
  envVoiceStale.el("gc-speak").fire("click");
  ok(/连不上/.test(envVoiceStale.speech.spoken[0].text) && /上次的数字/.test(envVoiceStale.speech.spoken[0].text), "when offline, speech first says these are the last numbers");
  // 风险股：把提醒读出来
  const envVoiceRisk = makeEnv(risky.html, { now: T_CLOSE });
  envVoiceRisk.deliver({ sz000877: txLine({ name: "ST天山", code: "000877", price: "2.30", prev: "2.25", open: "2.26", vol: "1000", time: "20261209150003", chg: "0.05", pct: "2.22", high: "2.31", low: "2.24" }) });
  envVoiceRisk.el("gc-speak").fire("click");
  const tianshan = envVoiceRisk.speech.spoken.filter((u) => u.text.indexOf("ST天山") === 0)[0];
  ok(tianshan && tianshan.text.indexOf(feed.REGULATORY_LEDGER["000877"].elderPlain) > 0, "risk chip wording is read out for a flagged holding");
  ok(envVoiceRisk.speech.spoken.some((u) => /嘉和美康，行情没有取到。/.test(u.text)), "a holding without a quote is read as such, with no number");
  // 没有语音接口：整块功能隐藏
  const envMute = makeEnv(html, { now: T_CLOSE, speech: false });
  ok(envMute.el("gc-speak").hidden === true && envMute.el("gc-stop").hidden === true, "read-aloud is hidden where speechSynthesis is missing");
  envMute.deliver({ sz002081: LINE_JTL, sz000400: LINE_XJ, sh000001: LINE_SSE });
  eq(envMute.text("h0-px"), "4.42", "…and the rest of the page works");

  console.log("=== ELDER STANDALONE SUITE PASSED: " + passed + " assertions ===");
}

// ---------------------------------------------------------------------------
// 真浏览器验收（可选）：手机与桌面视口、无横向滚动、连不上时的琥珀色状态、截图
// ---------------------------------------------------------------------------
async function playwrightSmoke(tmp, mod, files) {
  let chromium = null;
  try {
    chromium = require("playwright").chromium;
  } catch (e) {
    console.log("[elder] Playwright not installed — browser smoke check skipped");
    return;
  }
  let browser = null;
  try {
    browser = await chromium.launch();
  } catch (e) {
    console.log("[elder] Chromium could not start — browser smoke check skipped: " + String(e.message).split("\n")[0]);
    return;
  }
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

run().catch((e) => { console.error(e); process.exit(1); });
