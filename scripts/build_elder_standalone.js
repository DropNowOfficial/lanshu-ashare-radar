#!/usr/bin/env node
"use strict";
/* 观潮 · 长辈看盘台 —— 单文件、零海外依赖的离线直连版（GC-07）。
 *
 * 为什么需要它：*.workers.dev / *.pages.dev 在国内部分网络打不开，妈妈和外婆需要一个
 * 微信或邮件收到就能点开的 .html：CSS 与脚本全部内联，唯一会访问的主机是腾讯财经
 * 国内节点 qt.gtimg.cn。
 *
 * 几条设计约定：
 *   - 行情用 <script charset="gbk"> 标签直连：qt.gtimg.cn 不带 CORS 头且以 GBK 应答，不能用 XHR 类接口。
 *   - 持仓卡片在构建时渲染成静态 HTML，页面脚本只往已有节点写 textContent，
 *     所以持仓名字、腾讯回包都没有机会变成标记；脚本被禁用时持仓照样能看。
 *   - 没取到行情只显示 "--"。内置日线的收盘价不会被嵌进页面当价格用。
 *   - 交易所前缀、防雷芯片、提醒价全部在构建时从主站引擎算出（与 tests/stress_test_v400.js
 *     相同的 vm 加载方式），这里不手抄任何一份数据，主站改了重新构建即可。
 *   - 页面脚本保持 ES5，照顾老安卓 WebView 与微信内置浏览器。
 *
 * 用法：node scripts/build_elder_standalone.js [--portfolio file.json] [--out dir] [--build-time <iso>]
 *       --portfolio   与 /api/portfolio 同形的 JSON（{holdings:[{code,name,shares,cost,…}]}）；缺省做一张“还没登记股票”的空页
 *       --out         输出目录，缺省 dist/
 *       --build-time  固定制作时间（也可用环境变量 SOURCE_DATE_EPOCH），用于可复现构建 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const OUTPUT_NAMES = ["观潮-长辈看盘台.html", "guanchao-elder.html"];
const STORAGE_SCHEMA = 1; // 改动页面里 localStorage 的数据形状时加一
const MAX_HOLDINGS = 30;  // 一次请求带得下，长辈版也不该更多
const MAX_SHARES = 10000000;
const MAX_COST = 10000;   // 与页面内校验一致；保证盈亏的整数运算不超出 2^53

// 与 index.html 相同的加载顺序：数据分片 → 解析器/行情/账本 → 研判 → 波段引擎 → 排雷引擎
const ENGINE_FILES = [
  "data/radar_meta_a.js",
  "data/radar_meta_b.js",
  "data/radar_bars_1.js",
  "data/radar_bars_2.js",
  "data/radar_bars_3.js",
  "data/radar_bars_4.js",
  "data/radar_v340_a.js",
  "data/radar_v340_b.js",
  "data/radar_v340_c.js",
  "assets/symbol_resolver.js",
  "assets/feed_engine.js",
  "assets/ashare_ledger.js",
  "assets/regime_advisor.js",
  "assets/swing_quant_engine.js",
  "assets/decision_kernel.js",
  "assets/guanchao_boards_risk.js"
];

// 排雷引擎的监管维度徽标 → 长辈能看懂的说法。引擎出了这里没有的新徽标时，原样用引擎的文字。
const ELDER_RISK_WORDING = {
  "ST 风险警示": { badge: "风险警示", plain: "这只股票被挂了风险警示，或者有退市的可能，风险很高，要告诉家里人。" },
  "监管红线公告": { badge: "监管公告", plain: "这家公司最近有立案、处罚或风险警示类的公告，要告诉家里人。" },
  "交易所关注": { badge: "交易所关注", plain: "交易所最近关注过这只股票的异常波动，要多留心，告诉家里人一声。" },
  "立案未结案": { badge: "立案调查中", plain: "证监会正在调查这家公司，还没有结论，要告诉家里人。" },
  "交易所监管函": { badge: "收到监管函", plain: "交易所给这家公司发了监管函，要多留心，告诉家里人一声。" }
};

function loadEngines(root) {
  const quiet = { log() {}, info() {}, warn() {}, error() {}, debug() {} };
  const sandbox = {
    window: {},
    document: { readyState: "loading", addEventListener() {}, getElementById() { return null; }, querySelectorAll() { return []; } },
    setTimeout() {},
    setInterval() {},
    console: quiet
  };
  sandbox.globalThis = sandbox.window;
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  ENGINE_FILES.forEach((rel) => {
    vm.runInContext(fs.readFileSync(path.join(root, rel), "utf8"), sandbox, { filename: rel });
  });
  const w = sandbox.window;
  const engines = {
    dataset: w.RAW_DATASET,
    feed: w.LanShuFeed,
    ledger: w.LanShuLedger,
    symbols: w.GuanChaoSymbols,
    advisor: w.LanShuRegimeAdvisor,
    swing: w.SwingQuantEngine,
    kernel: w.GuanChaoKernel
  };
  Object.keys(engines).forEach((k) => {
    if (!engines[k]) throw new Error("engine module missing after load: " + k);
  });
  return engines;
}

function resolveBuildTime(explicit, env) {
  let d;
  if (explicit instanceof Date) {
    d = new Date(explicit.getTime());
  } else if (explicit !== undefined && explicit !== null && explicit !== "") {
    d = new Date(explicit);
  } else if (env && env.SOURCE_DATE_EPOCH !== undefined && env.SOURCE_DATE_EPOCH !== "") {
    d = /^\d+$/.test(String(env.SOURCE_DATE_EPOCH).trim()) ? new Date(Number(env.SOURCE_DATE_EPOCH) * 1000) : new Date(NaN);
  } else {
    d = new Date();
  }
  if (Number.isNaN(d.getTime())) {
    throw new Error("invalid build time: " + JSON.stringify(explicit !== undefined && explicit !== null && explicit !== "" ? String(explicit) : env && env.SOURCE_DATE_EPOCH));
  }
  d.setUTCMilliseconds(0);
  return d;
}

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

function beijingMinuteStamp(d) {
  const b = new Date(d.getTime() + 8 * 3600 * 1000);
  return b.getUTCFullYear() + "-" + pad2(b.getUTCMonth() + 1) + "-" + pad2(b.getUTCDate()) + " " + pad2(b.getUTCHours()) + ":" + pad2(b.getUTCMinutes());
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// 嵌进 <script> 的数据：把能提前结束脚本块或断行的字符全部转成 \uXXXX
function jsonForScript(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => "\\u" + ("000" + c.charCodeAt(0).toString(16)).slice(-4));
}

function group(text) {
  const p = String(text).split(".");
  p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return p.join(".");
}

function costText(cost) {
  return group(cost.toFixed(4).replace(/0{1,2}$/, ""));
}

function readHoldingsInput(portfolio, engines) {
  if (portfolio === undefined || portfolio === null) return [];
  if (Array.isArray(portfolio)) return portfolio;
  if (typeof portfolio === "object" && Array.isArray(portfolio.holdings)) return portfolio.holdings;
  throw new Error("portfolio must look like /api/portfolio: an object with a holdings[] array");
}

function normalizeHoldings(rawList, engines, allowEmpty) {
  const out = [];
  const seen = {};
  rawList.forEach((raw, idx) => {
    if (!raw || typeof raw !== "object") throw new Error("holdings[" + idx + "] is not an object");
    const m = String(raw.code === undefined || raw.code === null ? "" : raw.code).trim().match(/\d{6}/);
    if (!m) throw new Error("holdings[" + idx + "] has no 6-digit code: " + JSON.stringify(raw.code));
    let code = m[0];
    // 北交所旧码等：与主站行情层同一张改写表
    const redirect = engines.feed.LEGACY_CODE_REDIRECTS && engines.feed.LEGACY_CODE_REDIRECTS[code];
    if (redirect && redirect.targetCode) code = String(redirect.targetCode);

    const rawShares = raw.shares !== undefined ? raw.shares : raw.totalShares;
    const shares = Math.max(0, Math.round(Number(rawShares) || 0));
    if (shares === 0) return; // 已清仓的记录不是持仓
    if (shares > MAX_SHARES) throw new Error("holdings[" + idx + "] (" + code + ") shares out of range: " + shares);

    let cost = Number(raw.cost);
    if (!Number.isFinite(cost) && Number.isFinite(Number(raw.mwaCostPoolCents))) cost = Number(raw.mwaCostPoolCents) / shares / 100;
    if (!Number.isFinite(cost) || cost < 0) cost = 0;
    cost = +cost.toFixed(4);
    if (cost > MAX_COST) throw new Error("holdings[" + idx + "] (" + code + ") cost out of range: " + cost);

    const resolved = engines.symbols.resolveCanonicalSymbol(code, { kind: "stock" });
    if (!resolved.ok) throw new Error("holdings[" + idx + "] (" + code + ") is an index or not a stock code (" + resolved.reason + ")");
    if (seen[code]) throw new Error("duplicate holding code: " + code);
    seen[code] = true;

    const name = String(raw.name === undefined || raw.name === null || raw.name === "" ? code : raw.name).replace(/\s+/g, " ").trim() || code;
    out.push({ code: code, name: name, sym: resolved.symbol, shares: shares, cost: cost });
  });
  if (out.length === 0 && !allowEmpty) throw new Error("no holding with shares > 0 to embed");
  if (out.length > MAX_HOLDINGS) throw new Error("too many holdings for the elder page: " + out.length + " (max " + MAX_HOLDINGS + ")");
  return out;
}

/* 提醒价：只给"内置日线跟到数据集最新一天"的代码算。
 * 止损位取引擎的 hardStop；上方提醒位与主图画的减仓线保持一致——
 * 冲高回落防守态画的是反抽减仓线（reboundTrimLow），其余状态画 T1 减仓线（t1TrimLow）。 */
function planFor(h, engines) {
  const ds = engines.dataset;
  const stock = (ds.watchlist || []).find((w) => w.code === h.code);
  const rawBars = ds.stock_bars && ds.stock_bars[h.code];
  if (!stock || !Array.isArray(rawBars)) return null;
  const bars = rawBars.filter((b) => b && Number(b.c) > 0 && Number(b.h) > 0 && Number(b.l) > 0 && Number(b.v) > 0);
  const last = bars[bars.length - 1];
  if (bars.length < 20 || !last || !(Number(last.ma20) > 0)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(last.d)) || last.d !== ds.as_of_date) return null;
  const refPx = Number(stock.px || stock.close || stock.close_1207);
  if (!(Math.abs(refPx - last.c) < 0.005)) return null; // 清单收盘价与末根日线对不上：宁可不提醒
  // 价位只从决策内核取（与主站同一份代码）。时间定在数据集最后一个交易日收盘后：结果只取决于内置日线，重复构建逐字节一致。
  const decision = engines.kernel.core.decide(
    {
      code: h.code,
      name: h.name,
      bars: rawBars,
      nowMs: Date.parse(last.d + "T16:00:00+08:00"),
      quote: { px: refPx, pct: Number(stock.ret1_1207_pct) || 0 },
      holding: { code: h.code, shares: h.shares, availableShares: h.shares, cost: h.cost },
      advisory: (engines.advisor.STOCK_ADVISORY && engines.advisor.STOCK_ADVISORY[h.code]) || null,
      flags: { unlockFreeze: Boolean(stock.unlock_freeze) }
    },
    { engine: engines.swing }
  );
  if (decision.status !== "OK" || !(Number(decision.levels.stop) > 0)) return null;
  const plan = decision.plan;
  const upper = plan.state === "ROLLOVER_DEFENSE" ? plan.reboundTrimLow : plan.t1TrimLow;
  return {
    stop: plan.hardStop,
    up: Number(upper) > plan.hardStop ? upper : null,
    t1TrimLow: plan.t1TrimLow,
    state: plan.state,
    asOf: last.d
  };
}

/* 防雷芯片，按可信度依次取：
 *   1. feed_engine.REGULATORY_LEDGER（逐条核过公告，自带长辈版说法）
 *   2. 六维排雷引擎的"监管与退市红线"维度（自选池内的代码）
 *   3. 账本板块画像的 ST 判定（名字带 ST） */
function chipsFor(h, engines) {
  const reg = engines.feed.REGULATORY_LEDGER && engines.feed.REGULATORY_LEDGER[h.code];
  if (reg) {
    return [{ level: reg.regLevel === "warn" ? "warn" : "danger", badge: String(reg.regBadge), plain: String(reg.elderPlain), source: "REGULATORY_LEDGER" }];
  }
  const ds = engines.dataset;
  const stock = (ds.watchlist || []).find((w) => w.code === h.code);
  if (stock && typeof engines.swing.computeStockRiskAudit === "function") {
    const audit = engines.swing.computeStockRiskAudit(stock, (ds.stock_bars && ds.stock_bars[h.code]) || [], (engines.advisor.STOCK_ADVISORY && engines.advisor.STOCK_ADVISORY[h.code]) || null);
    const check = audit && Array.isArray(audit.checks) ? audit.checks.find((c) => c && /监管/.test(String(c.dim))) : null;
    if (check && (check.status === "danger" || check.status === "warn")) {
      const wording = ELDER_RISK_WORDING[check.badge] || { badge: String(check.badge), plain: String(check.detail) };
      return [{ level: check.status, badge: wording.badge, plain: wording.plain, source: String(check.badge) }];
    }
  }
  if (engines.ledger.getBoardProfile(h.code, h.name).isSt) {
    return [{ level: "danger", badge: "风险警示（ST）", plain: "名字带 ST 的股票，交易所提示有风险，要告诉家里人。", source: "BOARD_PROFILE_ST" }];
  }
  return [];
}

function buildSnapshot(opts, engines, version) {
  const holdings = normalizeHoldings(readHoldingsInput(opts.portfolio, engines), engines, opts.portfolio === undefined || opts.portfolio === null);
  holdings.forEach((h) => {
    h.plan = planFor(h, engines);
    h.chips = chipsFor(h, engines);
  });
  const sse = engines.symbols.INDEX_REGISTRY.sh000001;
  if (!sse || sse.symbol !== "sh000001") throw new Error("symbol resolver no longer registers sh000001");
  const id = crypto.createHash("sha256").update(JSON.stringify(holdings.map((h) => [h.code, h.shares, h.cost]))).digest("hex").slice(0, 12);
  // 经 JSON 走一遍：脱离 vm 沙箱的对象原型，也保证嵌入页面的就是这份纯数据
  return JSON.parse(JSON.stringify({
    v: STORAGE_SCHEMA,
    id: id,
    ver: version,
    idx: { sym: sse.symbol, name: sse.name },
    holdings: holdings
  }));
}

// ---------------------------------------------------------------------------
// 页面样式：典藏纸本配色（取自 assets/terminal.css 的色板），正文 ≥ 20px，价格 ≥ 34px，按钮 ≥ 56px
// ---------------------------------------------------------------------------
const PAGE_CSS = `
:root{--desk:#F3EFE6;--panel:#FCFBF7;--panel-alt:#F7F3EA;--recess:#EAE4D7;--ink:#1C1915;--ink-2:#4A443C;--rule:rgba(28,25,21,.10);--rule-strong:rgba(28,25,21,.19);--cinnabar:#BD4B2A;--cinnabar-bg:rgba(189,75,42,.09);--ochre:#9A630E;--ochre-bg:rgba(154,99,14,.10);--celadon:#1E634B;--indigo:#285E9E;--up:#C8362B;--down:#18794E;--font-serif:"Songti SC","STSong","Noto Serif SC","SimSun",Georgia,serif;--font-sans:"PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%;background:var(--desk)}
body{margin:0;background:var(--desk);color:var(--ink);font-family:var(--font-sans);font-size:20px;line-height:1.6;-webkit-font-smoothing:antialiased;word-wrap:break-word;overflow-wrap:break-word;word-break:break-word}
h1,h2,h3,p,dl,dd,ul{margin:0;padding:0}
.wrap{max-width:1080px;margin:0 auto;padding:16px 14px 40px}
.mast{display:flex;align-items:center;margin-bottom:16px}
.seal{flex:none;width:54px;height:54px;margin-right:14px;border-radius:9px;background:var(--cinnabar);color:#FFFDF8;font-family:var(--font-serif);font-size:34px;font-weight:700;line-height:54px;text-align:center}
h1{font-family:var(--font-serif);font-size:28px;line-height:1.25;font-weight:700;letter-spacing:.02em}
.sub{color:var(--ink-2)}
.status{margin-bottom:14px;padding:12px 16px;border-radius:10px;border:1.5px solid var(--rule-strong);border-left:8px solid var(--ink-2);background:var(--panel);font-weight:700}
.status.ok{border-left-color:var(--celadon)}
.status.warn{border-color:#C99A3C;border-left-color:var(--ochre);background:#FBF1DC;color:#6B4206}
.help,.note{margin-bottom:14px;padding:12px 16px;border-radius:10px;background:var(--panel-alt);border:1.5px dashed var(--rule-strong)}
.actions{display:flex;flex-wrap:wrap;margin:0 -6px 6px}
.actions .btn{flex:1 1 150px;margin:0 6px 10px}
.btn{display:inline-block;min-width:56px;min-height:56px;padding:10px 18px;border-radius:10px;border:2px solid var(--ink);background:var(--panel);color:var(--ink);font-family:inherit;font-size:21px;font-weight:700;line-height:1.3;text-align:center;cursor:pointer;-webkit-appearance:none;appearance:none;touch-action:manipulation;transition:background-color .15s ease,opacity .15s ease}
.btn.primary{background:var(--ink);color:#FFFDF8}
.btn:active{opacity:.82}
.btn[disabled]{opacity:.6;cursor:default}
.btn:focus,.editor input:focus{outline:3px solid var(--indigo);outline-offset:2px}
h2{font-family:var(--font-serif);font-size:24px;line-height:1.3;font-weight:700}
.idx{margin-bottom:22px;padding:14px 18px 16px;border-radius:14px;background:var(--panel);border:1.5px solid var(--rule-strong)}
.idx-line{display:flex;flex-wrap:wrap;align-items:baseline}
.idx-px{margin-right:16px;line-height:1.25}
.idx-px .num{font-size:38px;font-weight:700}
.sec{margin-bottom:12px;padding-left:12px;border-left:6px solid var(--cinnabar)}
.num{font-variant-numeric:tabular-nums}
.unit{margin-left:6px;font-size:22px;font-weight:700}
.up{color:var(--up)}
.down{color:var(--down)}
.cards{display:grid;grid-template-columns:minmax(0,1fr);grid-column-gap:20px;column-gap:20px}
.card{min-width:0;margin-bottom:20px;padding:18px 18px 20px;border-radius:14px;background:var(--panel);border:1.5px solid var(--rule-strong);box-shadow:0 2px 8px rgba(28,25,21,.05)}
.name{margin-bottom:6px;font-family:var(--font-serif);font-size:28px;line-height:1.3;font-weight:700}
.code{margin-left:6px;font-family:var(--font-sans);font-size:20px;font-weight:400;color:var(--ink-2);letter-spacing:.04em}
.chips{margin-bottom:6px;list-style:none}
.chip{margin-bottom:8px;padding:10px 12px;border-radius:10px;border:1.5px solid var(--cinnabar);background:var(--cinnabar-bg)}
.chip b{display:inline-block;margin:0 8px 4px 0;padding:0 10px;border-radius:6px;background:var(--cinnabar);color:#FFFDF8}
.chip.warn{border-color:var(--ochre);background:var(--ochre-bg)}
.chip.warn b{background:#8A570A}
.lbl{margin-top:6px;color:var(--ink-2)}
.px{line-height:1.15}
.px .num{font-size:50px;font-weight:700;letter-spacing:-.01em}
.chg{font-size:22px;font-weight:700}
.hl,.qt{color:var(--ink-2)}
.kv{margin-top:14px;border-top:1.5px solid var(--rule-strong);border-bottom:1.5px solid var(--rule-strong)}
.kv div{display:flex;justify-content:space-between;align-items:baseline;padding:8px 0}
.kv div+div{border-top:1px dashed var(--rule-strong)}
.kv dt{flex:none;margin-right:14px;color:var(--ink-2)}
.kv dd{min-width:0;font-weight:700;text-align:right}
.edited{margin-top:10px;color:var(--ink-2)}
.say{margin-top:14px;padding:12px 14px;border-radius:10px;background:var(--recess);font-weight:700}
.say.warn{background:#FBF1DC;color:#6B4206}
.say.danger{background:rgba(189,75,42,.13);color:#7C2A12}
.plan{margin-top:10px}
.asof,.plan.stale{color:var(--ink-2)}
.card>.btn{width:100%;margin-top:16px}
.editor{margin-top:14px;padding:14px;border-radius:10px;background:var(--panel-alt);border:1.5px solid var(--rule-strong)}
.editor label{display:block;margin-bottom:6px;font-weight:700}
.editor input{display:block;width:100%;min-height:56px;padding:8px 12px;border:2px solid var(--ink-2);border-radius:10px;background:#FFFFFF;color:var(--ink);font-family:inherit;font-size:24px;font-weight:700;-webkit-appearance:none;appearance:none}
.row{display:flex;flex-wrap:wrap;margin:10px -6px 6px}
.row .btn{flex:1 1 110px;margin:0 6px 8px}
.err{margin-top:10px;color:#7C2A12;font-weight:700}
.foot{margin-top:10px;padding-top:18px;border-top:1.5px solid var(--rule-strong);color:var(--ink-2)}
.foot p{margin-bottom:8px}
.foot .btn{margin-bottom:14px}
.foot .strong{color:var(--ink);font-weight:700}
@media (min-width:700px){.wrap{padding:28px 28px 56px}h1{font-size:34px}.idx-px .num{font-size:44px}.px .num{font-size:58px}}
@media (min-width:900px){body{font-size:22px}.cards{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.cards.solo{grid-template-columns:minmax(0,1fr)}.btn{font-size:22px}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`.trim();

// ---------------------------------------------------------------------------
// 页面脚本。整个函数会被 toString() 原样内联进产物，所以：只写 ES5，不引用本文件里的任何变量。
// ---------------------------------------------------------------------------
function elderClient(SNAP) {
  "use strict";
  var win = window;
  var doc = document;
  var QUOTE_URL = "https://qt.gtimg.cn/q=";
  var STORE_KEY = "guanchao_elder_holdings_v" + SNAP.v;
  var FAST_MS = 5000;   // 交易时段
  var SLOW_MS = 60000;  // 其它时间
  var TIMEOUT_MS = 8000;
  var CONFIRM_MS = 6000;
  var BJ_OFFSET_MS = 8 * 3600 * 1000;
  var PLAN_FRESH_DAYS = 10; // 提醒价的数据日超过这么多天，就不再用它说"没到需要处理的价格"
  var INDEX_FLOOR = 1000;   // 上证指数不可能是两位数：挡住"指数串成同号个股"的脏数据
  var MAX_SHARES = 10000000;
  var MAX_COST = 10000;

  var holdings = SNAP.holdings;
  var quotes = {};  // sym -> 解析后的真实报文；没取到就没有这一项
  var edits = {};   // code -> {shares, cost}，只存与快照不同的
  var net = { everOk: false, lastOk: false, failed: false, busy: false };
  var inflight = null;
  var pollTimer = null;
  var confirmTimer = null;
  var speakSeq = 0;
  var utterances = [];

  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function el(id) { return doc.getElementById(id); }
  function setText(id, text) { var e = el(id); if (e.textContent !== text) e.textContent = text; }
  function setClass(id, cls) { var e = el(id); if (e.className !== cls) e.className = cls; }
  function show(id, on) { var e = el(id); if (e.hidden !== !on) e.hidden = !on; }

  // ---- 本地存储：file:// 的 WebView、无痕模式里可能没有或一碰就抛错，退化为只在内存里记 ----
  var mem = null;
  var ls = (function () {
    try {
      var s = win.localStorage;
      if (!s) return null;
      s.setItem(STORE_KEY + "_probe", "1");
      s.removeItem(STORE_KEY + "_probe");
      return s;
    } catch (e) {
      return null;
    }
  })();
  function storeRead() {
    if (ls) { try { return ls.getItem(STORE_KEY); } catch (e) { return mem; } }
    return mem;
  }
  function storeWrite(text) {
    mem = text;
    if (!ls) return;
    try {
      if (text === null) ls.removeItem(STORE_KEY); else ls.setItem(STORE_KEY, text);
    } catch (e) { /* 写不进去就只留在内存里 */ }
  }
  function validShares(n) { return typeof n === "number" && isFinite(n) && n >= 0 && n <= MAX_SHARES && Math.floor(n) === n; }
  function validCost(n) { return typeof n === "number" && isFinite(n) && n >= 0 && n <= MAX_COST; }
  function loadEdits() {
    var out = {};
    var raw = storeRead();
    if (!raw) return out;
    try {
      var o = JSON.parse(raw);
      // 改动只对"当时那份快照"有效：家里人发来新文件后，以新文件为准
      if (!o || o.v !== SNAP.v || o.id !== SNAP.id || !o.edits || typeof o.edits !== "object") return out;
      for (var i = 0; i < holdings.length; i++) {
        var code = holdings[i].code;
        if (!hasOwn(o.edits, code)) continue;
        var e = o.edits[code];
        if (e && validShares(e.shares) && validCost(e.cost)) out[code] = { shares: e.shares, cost: e.cost };
      }
    } catch (err) { /* 存坏了就当没改过 */ }
    return out;
  }
  function saveEdits() {
    var any = false;
    for (var k in edits) { if (hasOwn(edits, k)) any = true; }
    storeWrite(any ? JSON.stringify({ v: SNAP.v, id: SNAP.id, edits: edits }) : null);
  }
  function effective(h) {
    var e = hasOwn(edits, h.code) ? edits[h.code] : null;
    return e ? { shares: e.shares, cost: e.cost, edited: true } : { shares: h.shares, cost: h.cost, edited: false };
  }

  // ---- 数字的写法 ----
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function group(text) {
    var p = String(text).split(".");
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return p.join(".");
  }
  function px(n) { return group(n.toFixed(2)); }
  function money(cents) {
    var a = Math.abs(cents);
    var whole = Math.floor(a / 100);
    return group(String(whole)) + "." + pad2(Math.round(a - whole * 100));
  }
  function plainCost(c) { return c.toFixed(4).replace(/0{1,2}$/, ""); }
  function costText(c) { return group(plainCost(c)); }
  function signedPct(p) {
    if (p === null || Math.abs(p) < 0.005) return "0.00%";
    return (p > 0 ? "+" : "-") + Math.abs(p).toFixed(2) + "%";
  }
  function spokenNum(n, digits) { return String(+n.toFixed(digits === undefined ? 2 : digits)); }

  /* 盈亏：全部换成"万分之一元"的整数再乘股数，结果是精确到分的整数，
   * 不会出现浮点尾差。成本上限 1 万元、股数上限 1 千万股，乘积远小于 2^53。 */
  function calcPnl(shares, cost, price) {
    var p4 = Math.round(price * 10000);
    var c4 = Math.round(cost * 10000);
    var diff4 = (p4 - c4) * shares;
    var base4 = c4 * shares;
    var cents = Math.round(Math.abs(diff4) / 100) * (diff4 < 0 ? -1 : 1);
    return { cents: cents, pct: base4 > 0 ? diff4 / base4 * 100 : null, mvCents: Math.round(p4 * shares / 100) };
  }

  // ---- 时间：一律由 UTC 推北京时间，手机设成哪个时区都一样 ----
  function bjParts(ms) {
    var d = new Date(ms + BJ_OFFSET_MS);
    return {
      key: "" + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()),
      wd: d.getUTCDay(),
      mins: d.getUTCHours() * 60 + d.getUTCMinutes()
    };
  }
  // 周一到周五 09:15–11:30、13:00–15:00（含 11:30 与 15:00 这一分钟，收盘价落在这里）。不含节假日历。
  function isTradingTime(ms) {
    var t = bjParts(ms);
    if (t.wd === 0 || t.wd === 6) return false;
    return (t.mins >= 555 && t.mins <= 690) || (t.mins >= 780 && t.mins <= 900);
  }
  function pollIntervalMs(ms) { return isTradingTime(ms) ? FAST_MS : SLOW_MS; }
  function monthDay(key) { return (+key.slice(4, 6)) + "月" + (+key.slice(6, 8)) + "日"; }
  function quoteTimeText(q, todayKey) {
    if (!q || !q.t) return "--";
    var clock = q.t.slice(8, 10) + ":" + q.t.slice(10, 12) + ":" + q.t.slice(12, 14);
    return q.t.slice(0, 8) === todayKey ? clock : monthDay(q.t) + " " + clock;
  }
  function dayWord(q, todayKey) { return q.t && q.t.slice(0, 8) !== todayKey ? "上个交易日" : "今天"; }
  function daysSince(isoDate, dayKey) {
    var a = Date.UTC(+isoDate.slice(0, 4), +isoDate.slice(5, 7) - 1, +isoDate.slice(8, 10));
    var b = Date.UTC(+dayKey.slice(0, 4), +dayKey.slice(4, 6) - 1, +dayKey.slice(6, 8));
    return Math.round((b - a) / 86400000);
  }

  /* 腾讯报文解析：字段位置与取舍和 assets/feed_engine.js 的 parseTencentQuote 一致
   * （1 名称 2 代码 3 现价 4 昨收 5 今开 6 成交量 30 时间 31 涨跌 32 涨跌幅 33 最高 34 最低 47 涨停 48 跌停），
   * tests/unit_elder_standalone.js 拿两边逐字段对拍。 */
  function r2(n) { return +n.toFixed(2); }
  function parseTencentQuote(sym, raw) {
    if (typeof raw !== "string" || raw.length < 20) return null;
    var f = raw.split("~");
    if (f.length < 35) return null;
    var price = parseFloat(f[3]);
    var prev = parseFloat(f[4]);
    var open = parseFloat(f[5]);
    var vol = parseFloat(f[6]) || 0;
    var okPrice = isFinite(price) && price > 0;
    if (!okPrice && !(isFinite(prev) && prev > 0)) return null;
    // 集合竞价前或停牌：没有成交量也没有开盘价，这时不说涨跌
    var preOpen = vol <= 0 && !(isFinite(open) && open > 0);
    var eff = okPrice ? price : prev;
    var chg = parseFloat(f[31]);
    var pct = parseFloat(f[32]);
    var high = parseFloat(f[33]);
    var low = parseFloat(f[34]);
    var up = parseFloat(f[47]);
    var down = parseFloat(f[48]);
    var stamp = String(f[30] || "").replace(/\D/g, "");
    return {
      sym: sym,
      code: String(f[2] || sym.slice(2)).replace(/^\s+|\s+$/g, ""),
      name: String(f[1] || "").replace(/^\s+|\s+$/g, ""),
      price: r2(eff),
      prevClose: r2(isFinite(prev) ? prev : eff),
      open: !preOpen && isFinite(open) && open > 0 ? r2(open) : null,
      high: !preOpen && isFinite(high) && high > 0 ? r2(high) : null,
      low: !preOpen && isFinite(low) && low > 0 ? r2(low) : null,
      chg: preOpen ? 0 : (isFinite(chg) ? r2(chg) : r2(eff - prev)),
      pct: preOpen ? 0 : r2(isFinite(pct) ? pct : (prev > 0 ? (eff / prev - 1) * 100 : 0)),
      limitUp: isFinite(up) && up > 0 ? r2(up) : null,
      limitDown: isFinite(down) && down > 0 ? r2(down) : null,
      isPreOpen: preOpen,
      t: stamp.length >= 14 ? stamp.slice(0, 14) : ""
    };
  }

  // ---- 大白话 ----
  function moveWord(pct) {
    var a = Math.abs(pct);
    if (a < 0.005) return "没涨没跌";
    if (a < 1) return pct > 0 ? "小涨" : "小跌";
    if (a < 3) return pct > 0 ? "涨了一些" : "跌了一些";
    return pct > 0 ? "涨得比较多" : "跌得比较多";
  }
  function changeText(q, unit, todayKey) {
    var day = dayWord(q, todayKey);
    var dir = q.chg !== 0 ? q.chg : q.pct;
    if (dir > 0) return day + "涨 " + px(Math.abs(q.chg)) + " " + unit + "（" + signedPct(q.pct) + "）";
    if (dir < 0) return day + "跌 " + px(Math.abs(q.chg)) + " " + unit + "（" + signedPct(q.pct) + "）";
    return day + "没涨没跌（0.00%）";
  }
  function spokenMove(q, unit, todayKey) {
    var day = dayWord(q, todayKey);
    var dir = q.chg !== 0 ? q.chg : q.pct;
    if (dir > 0) return day + "涨了 " + spokenNum(Math.abs(q.chg)) + " " + unit + "，涨幅百分之 " + spokenNum(Math.abs(q.pct));
    if (dir < 0) return day + "跌了 " + spokenNum(Math.abs(q.chg)) + " " + unit + "，跌幅百分之 " + spokenNum(Math.abs(q.pct));
    return day + "没涨没跌";
  }
  /* 每张卡片的一句话。提醒价过了保鲜期只用来报警（跌破 / 涨到），不再用来说"不用管"。 */
  function sayFor(h, q, todayKey) {
    if (!q) {
      if (net.everOk) return { move: "", advice: "", tone: "", text: "这只股票的行情没有取到。" };
      return { move: "", advice: "", tone: "", text: net.failed ? "还没有取到行情。" : "正在取行情…" };
    }
    if (q.isPreOpen) return { move: "", advice: "", tone: "", text: "今天还没有成交，上面是上一个交易日的收盘价。" };
    var day = dayWord(q, todayKey);
    var move = day + moveWord(q.pct);
    if (q.limitUp !== null && q.price >= q.limitUp) move = day + "涨停了";
    else if (q.limitDown !== null && q.price <= q.limitDown) move = day + "跌停了";
    var p = h.plan;
    var advice = "";
    var tone = "";
    if (p && q.price < p.stop) {
      advice = "已经跌到 " + px(p.stop) + " 元以下了，请告诉家里人";
      tone = "danger";
    } else if (p && p.up !== null && q.price >= p.up) {
      advice = "已经涨到 " + px(p.up) + " 元以上了，可以告诉家里人";
      tone = "warn";
    } else if (p && daysSince(p.asOf, todayKey) <= PLAN_FRESH_DAYS) {
      advice = "没有到需要处理的价格";
      tone = "calm";
    }
    return { move: move, advice: advice, tone: tone, text: move + (advice ? "，" + advice : "") + "。" };
  }

  // ---- 往页面上写（只写 textContent / className / hidden） ----
  function dirClass(n) { return n > 0 ? " up" : (n < 0 ? " down" : ""); }
  function renderIndex(todayKey) {
    var q = quotes[SNAP.idx.sym] || null;
    if (!q) {
      setText("gc-idx-px", "--"); setClass("gc-idx-px", "num");
      setText("gc-idx-chg", "--"); setClass("gc-idx-chg", "chg");
      setText("gc-idx-time", "行情时间 --");
      return;
    }
    var dir = dirClass(q.chg !== 0 ? q.chg : q.pct);
    setText("gc-idx-px", px(q.price)); setClass("gc-idx-px", "num" + dir);
    setText("gc-idx-chg", changeText(q, "点", todayKey)); setClass("gc-idx-chg", "chg" + dir);
    setText("gc-idx-time", "行情时间 " + quoteTimeText(q, todayKey));
  }
  function renderHolding(i, todayKey) {
    var h = holdings[i];
    var p = "h" + i + "-";
    var q = quotes[h.sym] || null;
    var e = effective(h);
    setText(p + "shares", group(String(e.shares)) + " 股");
    setText(p + "cost", e.cost > 0 ? costText(e.cost) + " 元" : "没有填");
    if (e.edited) {
      setText(p + "edited", "这是您改过的数字。家里人发来的是 " + group(String(h.shares)) + " 股、成本 " + costText(h.cost) + " 元。" + (ls ? "" : "这个浏览器记不住改动，关掉页面后会变回去。"));
    }
    show(p + "edited", e.edited);
    var s = sayFor(h, q, todayKey);
    setText(p + "say", s.text);
    setClass(p + "say", "say" + (s.tone ? " " + s.tone : ""));
    if (h.plan) {
      var old = daysSince(h.plan.asOf, todayKey) > PLAN_FRESH_DAYS;
      if (old) setText(p + "stale", "这个提醒是 " + monthDay(h.plan.asOf.replace(/-/g, "")) + " 算的，已经过了好些天，请家里人发一份新的。");
      show(p + "stale", old);
    }
    // 快照里名字没带 ST、腾讯现在返回的名字却带了：说明是做完这份文件之后才戴的帽
    show(p + "st", !!q && /ST/i.test(q.name) && !/ST/i.test(h.name));
    if (!q) {
      setText(p + "pxlbl", "现在价格");
      setText(p + "px", "--"); setClass(p + "px", "num");
      setText(p + "chg", "--"); setClass(p + "chg", "chg");
      show(p + "hl", false);
      setText(p + "time", "行情时间 --");
      setText(p + "mv", "--");
      setText(p + "pnl", "--"); setClass(p + "pnl", "");
      return;
    }
    var shown = q.isPreOpen ? q.prevClose : q.price;
    var dir = q.isPreOpen ? "" : dirClass(q.chg !== 0 ? q.chg : q.pct);
    setText(p + "pxlbl", q.isPreOpen ? "上一个交易日收盘价" : "现在价格");
    setText(p + "px", px(shown)); setClass(p + "px", "num" + dir);
    setText(p + "chg", q.isPreOpen ? "今天还没有成交" : changeText(q, "元", todayKey)); setClass(p + "chg", "chg" + dir);
    var hasRange = !q.isPreOpen && q.high !== null && q.low !== null;
    if (hasRange) setText(p + "hl", "最高 " + px(q.high) + " 元，最低 " + px(q.low) + " 元");
    show(p + "hl", hasRange);
    setText(p + "time", "行情时间 " + quoteTimeText(q, todayKey));
    if (e.shares > 0) {
      var r = calcPnl(e.shares, e.cost, shown);
      setText(p + "mv", money(r.mvCents) + " 元");
      if (e.cost > 0) {
        setText(p + "pnl", r.cents > 0 ? "赚 " + money(r.cents) + " 元（" + signedPct(r.pct) + "）" : (r.cents < 0 ? "亏 " + money(r.cents) + " 元（" + signedPct(r.pct) + "）" : "不赚不亏（0.00%）"));
        setClass(p + "pnl", r.cents > 0 ? "up" : (r.cents < 0 ? "down" : ""));
      } else {
        setText(p + "pnl", "--"); setClass(p + "pnl", "");
      }
    } else {
      setText(p + "mv", "--");
      setText(p + "pnl", "--"); setClass(p + "pnl", "");
    }
  }
  function latestQuote() {
    var best = null;
    for (var k in quotes) { if (hasOwn(quotes, k) && (!best || quotes[k].t > best.t)) best = quotes[k]; }
    return best;
  }
  function renderStatus(now, todayKey) {
    var when = quoteTimeText(latestQuote(), todayKey);
    var text = "正在取行情，请稍等…";
    var cls = "status js";
    if (net.lastOk) {
      text = "行情时间 " + when + " · 腾讯财经" + (isTradingTime(now) ? "" : " · 现在不是交易时间");
      cls += " ok";
    } else if (net.everOk) {
      text = "行情暂时连不上，显示的是上次的数字（" + when + "）";
      cls += " warn";
    } else if (net.failed) {
      text = "行情暂时连不上，还没有取到数字。";
      cls += " warn";
    }
    setText("gc-status", text);
    setClass("gc-status", cls);
    show("gc-help", net.failed && !net.everOk);
    setText("gc-refresh", net.busy ? "正在刷新…" : "刷新一下");
    el("gc-refresh").disabled = net.busy;
  }
  function render() {
    var now = Date.now();
    var todayKey = bjParts(now).key;
    renderStatus(now, todayKey);
    renderIndex(todayKey);
    for (var i = 0; i < holdings.length; i++) renderHolding(i, todayKey);
  }

  // ---- 行情：脚本标签直连腾讯财经。回包是一段 v_sz000001="…"; 形式的脚本，加载完读全局变量 ----
  function allSyms() {
    var syms = [];
    for (var i = 0; i < holdings.length; i++) syms.push(holdings[i].sym);
    syms.push(SNAP.idx.sym); // 指数固定带 sh 前缀，放在最后
    return syms;
  }
  function dropGlobal(key) {
    try { delete win[key]; } catch (e) { win[key] = undefined; }
    if (win[key] !== undefined) win[key] = undefined;
  }
  function consume(syms) {
    var got = 0;
    for (var i = 0; i < syms.length; i++) {
      var sym = syms[i];
      var raw = win["v_" + sym];
      dropGlobal("v_" + sym); // 读完即删：之后某次加载失败时不会把旧报文再读一遍
      var q = parseTencentQuote(sym, raw);
      if (!q || q.code !== sym.slice(2)) continue;             // 回包代码与所问不符：不要
      if (sym === SNAP.idx.sym && !(q.price >= INDEX_FLOOR)) continue;
      got++;
      var old = quotes[sym];
      if (old && old.t && q.t && q.t < old.t) continue;         // 比手里的还旧：不倒退
      quotes[sym] = q;
    }
    return got;
  }
  function isHidden() { return doc.hidden === true || doc.visibilityState === "hidden"; }
  function schedule() {
    if (pollTimer !== null) { win.clearTimeout(pollTimer); pollTimer = null; }
    if (isHidden()) return; // 页面不在前台就不轮询，回到前台时立即刷新
    pollTimer = win.setTimeout(function () { pollTimer = null; requestQuotes(); }, pollIntervalMs(Date.now()));
  }
  function requestQuotes() {
    if (inflight) return; // 同一时间只发一个请求
    var syms = allSyms();
    var s = doc.createElement("script");
    var done = false;
    var timer = null;
    function finish(loaded) {
      if (done) return;
      done = true;
      win.clearTimeout(timer);
      s.onload = null;
      s.onerror = null;
      if (s.parentNode) s.parentNode.removeChild(s);
      inflight = null;
      net.busy = false;
      var ok = loaded && consume(syms) > 0;
      net.lastOk = ok;
      net.failed = !ok;
      if (ok) net.everOk = true;
      render();
      schedule();
    }
    for (var i = 0; i < syms.length; i++) dropGlobal("v_" + syms[i]);
    s.charset = "gbk";
    s.async = true;
    s.onload = function () { finish(true); };
    s.onerror = function () { finish(false); };
    timer = win.setTimeout(function () { finish(false); }, TIMEOUT_MS);
    s.src = QUOTE_URL + syms.join(",") + "?_=" + Date.now();
    inflight = s;
    net.busy = true;
    (doc.head || doc.documentElement).appendChild(s);
    render();
  }
  function refreshNow() {
    if (pollTimer !== null) { win.clearTimeout(pollTimer); pollTimer = null; }
    requestQuotes();
  }

  // ---- 语音播报：只在点按钮时读，绝不自动出声 ----
  var synth = win.speechSynthesis;
  var Utter = win.SpeechSynthesisUtterance;
  var canSpeak = !!synth && typeof Utter === "function" && typeof synth.speak === "function";
  function speechLines() {
    var todayKey = bjParts(Date.now()).key;
    var out = [];
    var iq = quotes[SNAP.idx.sym] || null;
    var any = !!iq;
    var i;
    for (i = 0; i < holdings.length; i++) { if (quotes[holdings[i].sym]) any = true; }
    if (!any) return ["现在还没有取到行情，请过一会儿再点。"];
    if (!net.lastOk) out.push("行情暂时连不上，下面读的是上次的数字。");
    if (iq) out.push(SNAP.idx.name + "，" + spokenNum(iq.price) + " 点，" + spokenMove(iq, "点", todayKey) + "。");
    for (i = 0; i < holdings.length; i++) {
      var h = holdings[i];
      var q = quotes[h.sym] || null;
      var e = effective(h);
      var line = h.name + "，";
      if (!q) {
        line += "行情没有取到。";
      } else {
        var shown = q.isPreOpen ? q.prevClose : q.price;
        if (q.isPreOpen) line += "今天还没有成交，上一个交易日收在 " + spokenNum(shown) + " 元。";
        else line += "现在 " + spokenNum(shown) + " 元，" + spokenMove(q, "元", todayKey) + "。";
        if (e.shares > 0) {
          line += "您有 " + e.shares + " 股";
          if (e.cost > 0) {
            var r = calcPnl(e.shares, e.cost, shown);
            line += "，成本 " + spokenNum(e.cost, 4) + " 元，" + (r.cents > 0 ? "现在赚 " + spokenNum(r.cents / 100) + " 元" : (r.cents < 0 ? "现在亏 " + spokenNum(-r.cents / 100) + " 元" : "现在不赚不亏"));
          }
          line += "。";
        }
        var s = sayFor(h, q, todayKey);
        if (s.advice) line += s.advice + "。";
      }
      for (var c = 0; c < h.chips.length; c++) line += "注意：" + h.chips[c].plain;
      out.push(line);
    }
    return out;
  }
  function setSpeaking(on) {
    show("gc-speak", !on);
    show("gc-stop", on);
  }
  function speak() {
    if (!canSpeak) return;
    var lines = speechLines();
    var token = ++speakSeq;
    try { synth.cancel(); } catch (e) { /* 有的内核没在读时 cancel 会抛错 */ }
    show("gc-voice-msg", false);
    utterances = []; // 留着引用：有的浏览器会在读完前把没人引用的语句回收掉，导致收不到结束事件
    function onError(ev) {
      if (token !== speakSeq) return;
      var code = ev && ev.error;
      if (code === "canceled" || code === "interrupted") return;
      speakSeq++;
      setSpeaking(false);
      setText("gc-voice-msg", "这个浏览器读不出声音，可以换一个浏览器打开再试。");
      show("gc-voice-msg", true);
    }
    function onLastEnd() { if (token === speakSeq) setSpeaking(false); }
    for (var i = 0; i < lines.length; i++) {
      var u = new Utter(lines[i]);
      u.lang = "zh-CN";
      u.rate = 0.85;
      u.onerror = onError;
      if (i === lines.length - 1) u.onend = onLastEnd;
      utterances.push(u);
      synth.speak(u);
    }
    setSpeaking(true);
  }
  function stopSpeaking() {
    speakSeq++;
    try { synth.cancel(); } catch (e) { /* 同上 */ }
    setSpeaking(false);
  }

  // ---- 改股数和成本 ----
  function toAsciiNumber(text) {
    // 中文输入法常打出全角数字、全角逗号和句号
    return String(text)
      .replace(/[\uFF10-\uFF19]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[\uFF0E\u3002]/g, ".")
      .replace(/[\s,\uFF0C\u3000]/g, "");
  }
  function parseShares(text) {
    var s = toAsciiNumber(text);
    if (!/^\d{1,9}$/.test(s)) return null;
    var n = parseInt(s, 10);
    return validShares(n) ? n : null;
  }
  function parseCost(text) {
    var s = toAsciiNumber(text);
    if (!/^\d{1,6}(\.\d{1,4})?$/.test(s)) return null;
    var n = parseFloat(s);
    return validCost(n) ? n : null;
  }
  function closeForm(i) {
    show("h" + i + "-form", false);
    show("h" + i + "-err", false);
    show("h" + i + "-edit", true);
  }
  function openForm(i) {
    var p = "h" + i + "-";
    var e = effective(holdings[i]);
    el(p + "in-shares").value = String(e.shares);
    el(p + "in-cost").value = plainCost(e.cost);
    show(p + "err", false);
    show(p + "form", true);
    show(p + "edit", false);
    el(p + "in-shares").focus();
  }
  function stepShares(i, delta) {
    var input = el("h" + i + "-in-shares");
    var n = parseShares(input.value);
    if (n === null) n = effective(holdings[i]).shares;
    input.value = String(Math.max(0, Math.min(MAX_SHARES, n + delta)));
  }
  function submitForm(i) {
    var p = "h" + i + "-";
    var h = holdings[i];
    var shares = parseShares(el(p + "in-shares").value);
    var cost = parseCost(el(p + "in-cost").value);
    var problem = shares === null ? "股数要填整数，比如 2000。" : (cost === null ? "成本价要填数字，比如 4.48。" : "");
    if (problem) {
      setText(p + "err", problem);
      show(p + "err", true);
      return;
    }
    if (shares === h.shares && cost === h.cost) delete edits[h.code];
    else edits[h.code] = { shares: shares, cost: cost };
    saveEdits();
    closeForm(i);
    show("gc-reset-msg", false);
    render();
  }
  function wireHolding(i) {
    var p = "h" + i + "-";
    el(p + "edit").addEventListener("click", function () { openForm(i); });
    el(p + "cancel").addEventListener("click", function () { closeForm(i); });
    el(p + "minus").addEventListener("click", function () { stepShares(i, -100); });
    el(p + "plus").addEventListener("click", function () { stepShares(i, 100); });
    el(p + "form").addEventListener("submit", function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      submitForm(i);
    });
  }
  function onResetClick() {
    if (confirmTimer === null) {
      // 第一下只是询问，再点一次才真的恢复；几秒不点就当没点过
      setText("gc-reset", "再点一次，恢复成家里人发来的持仓");
      confirmTimer = win.setTimeout(function () { confirmTimer = null; setText("gc-reset", "恢复出厂持仓"); }, CONFIRM_MS);
      return;
    }
    win.clearTimeout(confirmTimer);
    confirmTimer = null;
    edits = {};
    saveEdits();
    for (var i = 0; i < holdings.length; i++) closeForm(i);
    setText("gc-reset", "恢复出厂持仓");
    setText("gc-reset-msg", "已经恢复成家里人发来的持仓。");
    show("gc-reset-msg", true);
    render();
  }

  // ---- 启动 ----
  edits = loadEdits();
  for (var n = 0; n < holdings.length; n++) wireHolding(n);
  el("gc-refresh").addEventListener("click", refreshNow);
  el("gc-reset").addEventListener("click", onResetClick);
  if (canSpeak) {
    el("gc-speak").addEventListener("click", speak);
    el("gc-stop").addEventListener("click", stopSpeaking);
    setSpeaking(false);
    win.addEventListener("pagehide", function () { try { synth.cancel(); } catch (e) { /* 离开页面时顺手停掉 */ } });
  }
  doc.addEventListener("visibilitychange", function () {
    if (isHidden()) {
      if (pollTimer !== null) { win.clearTimeout(pollTimer); pollTimer = null; }
    } else {
      refreshNow();
    }
  });
  win.addEventListener("pageshow", function (ev) { if (ev && ev.persisted && !isHidden()) refreshNow(); });
  win.addEventListener("online", function () { if (!isHidden()) refreshNow(); });

  win.GuanChaoElder = {
    version: SNAP.ver,
    parseTencentQuote: parseTencentQuote,
    isTradingTime: isTradingTime,
    pollIntervalMs: pollIntervalMs,
    calcPnl: calcPnl,
    refresh: refreshNow
  };

  render();
  if (!isHidden()) requestQuotes();
}

// ---------------------------------------------------------------------------
// 静态 HTML
// ---------------------------------------------------------------------------
function renderCard(h, i) {
  const p = "h" + i + "-";
  const lines = [];
  lines.push('<article class="card" aria-labelledby="' + p + 'name">');
  lines.push('<h3 class="name" id="' + p + 'name">' + esc(h.name) + ' <span class="code">' + esc(h.code) + "</span></h3>");
  if (h.chips.length) {
    lines.push('<ul class="chips">');
    h.chips.forEach((c) => {
      lines.push('<li class="chip ' + (c.level === "warn" ? "warn" : "danger") + '"><b>' + esc(c.badge) + "</b>" + esc(c.plain) + "</li>");
    });
    lines.push("</ul>");
  }
  lines.push('<p class="chip danger" id="' + p + 'st" hidden><b>风险警示（ST）</b>这只股票现在名字带 ST，交易所提示有风险，请告诉家里人。</p>');
  lines.push('<p class="lbl" id="' + p + 'pxlbl">现在价格</p>');
  lines.push('<p class="px"><span class="num" id="' + p + 'px">--</span><span class="unit">元</span></p>');
  lines.push('<p class="chg" id="' + p + 'chg">--</p>');
  lines.push('<p class="hl" id="' + p + 'hl" hidden></p>');
  lines.push('<p class="qt" id="' + p + 'time">行情时间 --</p>');
  lines.push('<dl class="kv">');
  lines.push('<div><dt>持有</dt><dd id="' + p + 'shares">' + esc(group(String(h.shares))) + " 股</dd></div>");
  lines.push('<div><dt>成本</dt><dd id="' + p + 'cost">' + (h.cost > 0 ? esc(costText(h.cost)) + " 元" : "没有填") + "</dd></div>");
  lines.push('<div><dt>市值</dt><dd id="' + p + 'mv">--</dd></div>');
  lines.push('<div><dt>盈亏</dt><dd id="' + p + 'pnl">--</dd></div>');
  lines.push("</dl>");
  lines.push('<p class="edited" id="' + p + 'edited" hidden></p>');
  lines.push('<p class="say js" id="' + p + 'say">正在取行情…</p>');
  if (h.plan) {
    const upper = h.plan.up !== null ? "涨到 " + h.plan.up.toFixed(2) + " 元以上，也告诉家里人一声。" : "";
    lines.push('<p class="plan">提醒：跌到 ' + h.plan.stop.toFixed(2) + " 元以下，要告诉家里人。" + upper + '<span class="asof">（按 ' + esc(h.plan.asOf) + " 收盘数据计算）</span></p>");
    lines.push('<p class="plan stale" id="' + p + 'stale" hidden></p>');
  }
  lines.push('<button type="button" class="btn js" id="' + p + 'edit">改股数和成本</button>');
  lines.push('<form class="editor" id="' + p + 'form" hidden novalidate autocomplete="off">');
  lines.push('<label for="' + p + 'in-shares">持有多少股</label>');
  lines.push('<input id="' + p + 'in-shares" type="text" inputmode="numeric" autocomplete="off">');
  lines.push('<div class="row"><button type="button" class="btn" id="' + p + 'minus">减 100 股</button><button type="button" class="btn" id="' + p + 'plus">加 100 股</button></div>');
  lines.push('<label for="' + p + 'in-cost">成本价（元）</label>');
  lines.push('<input id="' + p + 'in-cost" type="text" inputmode="decimal" autocomplete="off">');
  lines.push('<p class="err" id="' + p + 'err" role="alert" hidden></p>');
  lines.push('<div class="row"><button type="submit" class="btn primary" id="' + p + 'save">保存</button><button type="button" class="btn" id="' + p + 'cancel">不改了</button></div>');
  lines.push("</form>");
  lines.push("</article>");
  return lines.join("\n");
}

function renderHtml(snap, buildTime) {
  const clientSource = elderClient.toString();
  if (/<\/script|<!--|\]\]>/i.test(clientSource)) throw new Error("client script contains a sequence that would break the inline <script> block");
  const csp = "default-src 'none'; script-src 'unsafe-inline' https://qt.gtimg.cn; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  const iso = buildTime.toISOString().replace(".000Z", "Z");
  const out = [];
  out.push("<!DOCTYPE html>");
  out.push('<html lang="zh-CN">');
  out.push("<head>");
  out.push('<meta charset="utf-8">');
  out.push('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">');
  out.push('<meta http-equiv="Content-Security-Policy" content="' + esc(csp).replace(/&#39;/g, "'") + '">');
  out.push('<meta name="referrer" content="no-referrer">');
  out.push('<meta name="format-detection" content="telephone=no">');
  out.push('<meta name="color-scheme" content="light">');
  out.push('<meta name="robots" content="noindex, nofollow">');
  out.push("<title>观潮 · 长辈看盘台</title>");
  out.push("<style>");
  out.push(PAGE_CSS);
  out.push("</style>");
  out.push("<noscript><style>.js{display:none!important}</style></noscript>");
  out.push("</head>");
  out.push("<body>");
  out.push('<div class="wrap">');
  out.push('<header class="mast">');
  out.push('<span class="seal" aria-hidden="true">潮</span>');
  out.push("<div>");
  out.push("<h1>观潮 · 长辈看盘台</h1>");
  out.push('<p class="sub">家里的股票，打开就能看。</p>');
  out.push("</div>");
  out.push("</header>");
  out.push('<noscript><p class="status warn">这样打开看不到实时行情。请用手机浏览器打开这个文件再看。</p></noscript>');
  out.push('<p class="status js" id="gc-status" role="status">正在取行情，请稍等…</p>');
  out.push('<p class="help js" id="gc-help" hidden>请先看看手机有没有连上网，再点“刷新一下”。如果是在微信里打开的，可以点右上角“…”，选“在浏览器打开”。</p>');
  out.push('<div class="actions js">');
  out.push('<button type="button" class="btn primary" id="gc-speak" hidden>读给我听</button>');
  out.push('<button type="button" class="btn primary" id="gc-stop" hidden>停止朗读</button>');
  out.push('<button type="button" class="btn" id="gc-refresh">刷新一下</button>');
  out.push("</div>");
  out.push('<p class="note js" id="gc-voice-msg" hidden></p>');
  out.push('<main id="gc-live" aria-live="polite">');
  out.push('<section class="idx" aria-labelledby="gc-idx-h">');
  out.push('<h2 id="gc-idx-h">' + esc(snap.idx.name) + "</h2>");
  out.push('<p class="idx-line"><span class="idx-px"><span class="num" id="gc-idx-px">--</span><span class="unit">点</span></span><span class="chg" id="gc-idx-chg">--</span></p>');
  out.push('<p class="qt" id="gc-idx-time">行情时间 --</p>');
  out.push("</section>");
  out.push('<section aria-labelledby="gc-hold-h">');
  out.push('<h2 class="sec" id="gc-hold-h">家里的股票</h2>');
  if (snap.holdings.length === 0) {
    out.push('<p class="note" id="gc-empty">这份文件里还没有登记股票。请让家人用最新的持仓重新制作一份发给您。</p>');
  } else {
    out.push('<div class="cards' + (snap.holdings.length === 1 ? " solo" : "") + '">');
    snap.holdings.forEach((h, i) => out.push(renderCard(h, i)));
    out.push("</div>");
  }
  out.push("</section>");
  out.push("</main>");
  out.push('<footer class="foot">');
  out.push('<button type="button" class="btn js" id="gc-reset">恢复出厂持仓</button>');
  out.push('<p class="js" id="gc-reset-msg" role="status" hidden></p>');
  out.push('<p class="strong">本页只读行情，不能下单。</p>');
  out.push("<p>行情来自腾讯财经，可能慢几秒，只给家里人参考。盈亏没有算卖出时的手续费。</p>");
  out.push("<!-- BUILD-TIME：整个文件只有下面这一行随制作时间变化 -->");
  out.push("<p>观潮 v" + esc(snap.ver) + ' · 制作时间 <time id="gc-build-time" datetime="' + esc(iso) + '">' + esc(beijingMinuteStamp(buildTime)) + "</time>（北京时间）</p>");
  out.push("</footer>");
  out.push("</div>");
  out.push("<script>");
  out.push("(" + clientSource + ")(" + jsonForScript(snap) + ");");
  out.push("</script>");
  out.push("</body>");
  out.push("</html>");
  return out.join("\n") + "\n";
}

/**
 * @param {{portfolio?: object|Array, buildTime?: string|number|Date, root?: string, env?: object}} [opts]
 * @returns {{html: string, meta: object}}  纯函数式：不写文件、不退出进程
 */
function buildElderStandalone(opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const buildTime = resolveBuildTime(o.buildTime, o.env || process.env);
  const version = fs.readFileSync(path.join(root, "VERSION"), "utf8").trim();
  if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error("VERSION file does not hold a semver: " + JSON.stringify(version));
  const engines = loadEngines(root);
  const snapshot = buildSnapshot(o, engines, version);
  const html = renderHtml(snapshot, buildTime);
  const buf = Buffer.from(html, "utf8");
  return {
    html: html,
    meta: {
      version: version,
      buildTime: buildTime.toISOString(),
      bytes: buf.length,
      sha256: crypto.createHash("sha256").update(buf).digest("hex"),
      outputNames: OUTPUT_NAMES.slice(),
      dataAsOf: engines.dataset.as_of_date || null,
      snapshot: snapshot
    }
  };
}

function writeOutputs(result, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const buf = Buffer.from(result.html, "utf8");
  return OUTPUT_NAMES.map((name) => {
    const file = path.resolve(outDir, name);
    fs.writeFileSync(file, buf);
    return file;
  });
}

function parseArgs(argv) {
  const args = { portfolio: null, out: null, buildTime: undefined, help: false };
  const flags = { "--portfolio": "portfolio", "--out": "out", "--build-time": "buildTime" };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let inline;
    const eqAt = a.indexOf("=");
    if (a.indexOf("--") === 0 && eqAt > 0) {
      inline = a.slice(eqAt + 1);
      a = a.slice(0, eqAt);
    }
    if (a === "-h" || a === "--help") {
      args.help = true;
    } else if (flags[a]) {
      const value = inline !== undefined ? inline : argv[++i];
      if (value === undefined || value === "") throw new Error(a + " needs a value");
      args[flags[a]] = value;
    } else {
      throw new Error("unknown argument: " + argv[i]);
    }
  }
  return args;
}

const USAGE = "用法：node scripts/build_elder_standalone.js [--portfolio file.json] [--out dir] [--build-time <iso>]";

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    console.error("[elder] " + e.message + "\n" + USAGE);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  let portfolio;
  if (args.portfolio) {
    let text;
    try {
      text = fs.readFileSync(path.resolve(args.portfolio), "utf8");
    } catch (e) {
      console.error("[elder] cannot read --portfolio file " + args.portfolio + ": " + e.message);
      return 1;
    }
    try {
      portfolio = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch (e) {
      console.error("[elder] --portfolio file is not valid JSON: " + e.message);
      return 1;
    }
  }
  let result;
  try {
    result = buildElderStandalone({ portfolio: portfolio, buildTime: args.buildTime });
  } catch (e) {
    console.error("[elder] build failed: " + e.message);
    return 1;
  }
  const files = writeOutputs(result, args.out ? path.resolve(args.out) : path.join(ROOT, "dist"));
  const m = result.meta;
  const planDates = Array.from(new Set(m.snapshot.holdings.filter((h) => h.plan).map((h) => h.plan.asOf)));
  const chipCount = m.snapshot.holdings.reduce((acc, h) => acc + h.chips.length, 0);
  console.log("观潮 · 长辈看盘台 v" + m.version + " 已生成");
  files.forEach((f) => console.log("  " + f));
  console.log("  bytes     " + m.bytes);
  console.log("  sha256    " + m.sha256);
  console.log("  持仓      " + m.snapshot.holdings.map((h) => h.name + " " + h.code + " × " + h.shares).join("，"));
  console.log("  提醒价    " + (planDates.length ? "按 " + planDates.join(" / ") + " 收盘数据" : "无（持仓不在内置日线范围内）"));
  console.log("  防雷芯片  " + chipCount + " 枚");
  console.log("  制作时间  " + m.buildTime);
  return 0;
}

module.exports = { buildElderStandalone, writeOutputs, OUTPUT_NAMES, STORAGE_SCHEMA };

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
