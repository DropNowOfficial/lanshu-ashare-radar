#!/usr/bin/env node
"use strict";
/* V11.2 · 双视图唯一风控真源（SSOT）、缺数熔断与零隐私泄露硬门禁套件：
 * 1. 全池 60 只标的 × 双视图（/pro core.decide vs /family core.familyDecide）× 持仓/破位/高PE持仓/未持仓缺口注入：
 *    买卖方向 0 矛盾、止损/止盈/买入区间 0.01 元（ETF 0.001 元）字节级一致、0 四舍五入截断；
 * 2. 大盘闸门双版同源（classifyIndexRegime 与 familyMarketRegime 红黄绿灯 100% 对齐）；
 * 3. 缺数熔断与细节契约：涨停/炸板未核验（PARTIAL）严禁输出“84 · 过热”总分徽标；T1 止盈区间图表与简报一致；/api/flashes 0 undefined 来源；
 * 4. 隐私红线：开启 ADMIN_PIN 后，未鉴权访问 /api/portfolio、/api/users、/api/family-brief 0 字节私人持仓/资金/家人账本泄露；解锁后自动隐藏 e2e-ci-probe 且 KV 零改动。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

global.window = global;
["data/radar_meta_a.js", "data/radar_meta_b.js", "data/radar_bars_1.js", "data/radar_bars_2.js", "data/radar_bars_3.js", "data/radar_bars_4.js", "data/radar_v340_a.js", "data/radar_v340_b.js", "data/radar_v340_c.js"].forEach((rel) => {
  const p = path.join(ROOT, rel);
  if (fs.existsSync(p)) require(p);
});
require(path.join(ROOT, "assets/symbol_resolver.js"));
require(path.join(ROOT, "assets/swing_quant_engine.js"));
const K = require(path.join(ROOT, "assets/decision_kernel.js"));
require(path.join(ROOT, "assets/family_kernel_ext.js"));
require(path.join(ROOT, "assets/chart_pipeline.js"));
require(path.join(ROOT, "assets/v340_controller.js"));
const { synthBars } = require("./helpers/synth_bars.js");

const core = K.core;
const GCC = global.GuanChaoChart || global.LanShuChart;
const V340 = global.GuanChaoV400;

let n = 0;
function ok(cond, msg) {
  if (!cond) {
    console.error("[FAIL] unit_v11_ssot_and_privacy: " + msg);
    process.exit(1);
  }
  n++;
}

(async () => {
  const dataset = global.RAW_DATASET || { watchlist: [], stock_bars: {}, sse_bars: [] };
  const pool = Array.isArray(dataset.watchlist) && dataset.watchlist.length >= 50
    ? dataset.watchlist.slice(0, 60)
    : Array.from({ length: 60 }, (_, idx) => ({ code: String(600000 + idx), name: "样本" + idx, pe: 22 }));
  // Pad to 60 instruments if seed watchlist is 57 + 2 ETFs + 1
  while (pool.length < 60) {
    const extraCode = ["512480", "588200", "002081", "600977", "000066"][pool.length % 5];
    pool.push({ code: extraCode, name: "扩展样本" + pool.length, pe: 25 });
  }
  const mktBars = Array.isArray(dataset.sse_bars) && dataset.sse_bars.length >= 55
    ? dataset.sse_bars
    : synthBars("2026-12-31", 80, 3400, 7, { vol: 0.008, drift: 0.001 });
  const NOW = Date.parse("2026-12-31T16:30:00+08:00");

  // ---------------- 1. 60 标的 × 双视图 × 4 种实盘/缺口场景 = 零矛盾、零截断 ----------------
  for (let i = 0; i < pool.length; i++) {
    const item = pool[i];
    const code = String(item.code);
    const name = String(item.name || code);
    if (code === "688121") continue; // delisted control fixture
    const rawBars = (dataset.stock_bars && dataset.stock_bars[code] && dataset.stock_bars[code].length >= 55)
      ? dataset.stock_bars[code]
      : synthBars("2026-12-31", 75, 15 + (i % 20), i + 3, { vol: 0.016, drift: 0.0004 });
    const lastC = Number(rawBars[rawBars.length - 1].c);
    const dp = /^(51|56|58|159)/.test(code) ? 3 : 2;

    // 场景 A：常规持仓（含精确到分的自定义止损线，如 4.08 / lastC*0.943）
    const exactStop = Number((lastC * 0.943).toFixed(dp));
    const holdingNormal = { code, name, shares: 600, availableShares: 600, cost: Number((lastC * 1.02).toFixed(dp)), hardStop: exactStop };
    const proA = core.decide({ code, name, bars: rawBars, marketBars: mktBars, holding: holdingNormal, pe: 24, quote: { px: lastC, pct: 0.3, live: true, pe: 24 }, nowMs: NOW });
    const famA = core.familyDecide({ code, name, bars: rawBars, marketBars: mktBars, holding: holdingNormal, pe: 24, px: lastC, nowMs: NOW });
    if (proA.status === "OK") {
      ok(famA.hardStop === proA.levels.stop, code + " normal holding stop exact match (" + famA.hardStop + " vs " + proA.levels.stop + ")");
      ok(famA.hardStopText === exactStop.toFixed(dp), code + " hardStopText preserves exact decimal places: " + famA.hardStopText);
      ok(famA.t1TrimLow === proA.levels.trim1Low && famA.t1TrimHigh === proA.levels.trim1High, code + " trim band exact match");
      const proExitA = proA.plan.state === "STOP_BREACH" || proA.plan.state === "VETO_TRAP";
      const famExitA = famA.light === "RED";
      ok(proExitA === famExitA, code + " normal holding exit decision parity (" + proA.plan.state + " vs " + famA.state + ")");
    }

    // 场景 B：仅破位 0.01 元（金螳螂 4.07 < 4.08 原型）—— 两版必须同时判破位卖出，绝不允许四舍五入放生
    const tick = dp === 3 ? 0.001 : 0.01;
    const breachStop = Number((lastC + tick).toFixed(dp));
    const holdingBreach = { code, name, shares: 1000, availableShares: 1000, cost: Number((lastC * 1.1).toFixed(dp)), hardStop: breachStop };
    const proB = core.decide({ code, name, bars: rawBars, marketBars: mktBars, holding: holdingBreach, pe: 22, quote: { px: lastC, pct: -1.2, live: true, pe: 22 }, nowMs: NOW });
    const famB = core.familyDecide({ code, name, bars: rawBars, marketBars: mktBars, holding: holdingBreach, pe: 22, px: lastC, nowMs: NOW });
    if (proB.status === "OK") {
      ok(proB.plan.state === "STOP_BREACH" && famB.state === "STOP_BREACH" && famB.light === "RED", code + " 1-tick breach triggers STOP_BREACH in BOTH Pro & Family (" + lastC + " < " + breachStop + ")");
    }

    // 场景 C：中国电影 / 中国长城原型（PE=240 虚高，但属于已持仓且未跌破止损线）—— 两版均须判持有（不误杀老仓），且同时禁止加仓/新开仓
    if (dp === 2) {
      const safeStop = Number((lastC * 0.89).toFixed(2));
      const holdingHighPe = { code, name, shares: 200, availableShares: 200, cost: Number((lastC * 1.01).toFixed(2)), hardStop: safeStop };
      const proC = core.decide({ code, name, bars: rawBars, marketBars: mktBars, holding: holdingHighPe, pe: 240, quote: { px: lastC, pct: 0.1, live: true, pe: 240 }, nowMs: NOW });
      const famC = core.familyDecide({ code, name, bars: rawBars, marketBars: mktBars, holding: holdingHighPe, pe: 240, px: lastC, nowMs: NOW });
      if (proC.status === "OK") {
        ok(proC.plan.state !== "STOP_BREACH" && proC.plan.state !== "VETO_TRAP" && famC.light !== "RED", code + " high-PE unbreached holding stays HELD in both views (" + proC.plan.state + " / " + famC.light + ")");
        ok((core.entryAllowed(proC) === false && proC.plan.entryAllowed === false) && famC.entryAllowed === false, code + " high-PE holding blocks add-on buys in both views");
      }

      // 未持仓 + PE=240 —— 两版同时一票否决禁买
      const proUnheldPe = core.decide({ code, name, bars: rawBars, marketBars: mktBars, holding: null, pe: 240, quote: { px: lastC, pct: 0.5, live: true, pe: 240 }, nowMs: NOW });
      const famUnheldPe = core.familyDecide({ code, name, bars: rawBars, marketBars: mktBars, holding: null, pe: 240, px: lastC, nowMs: NOW });
      if (proUnheldPe.status === "OK") {
        ok((core.entryAllowed(proUnheldPe) === false && proUnheldPe.plan.entryAllowed === false) && famUnheldPe.entryAllowed === false && famUnheldPe.light === "RED", code + " unheld PE>180 blocked in both Pro & Family");
      }
    }

    // 场景 D：日线断流/不足注入（仅 8 根日线）—— 两版同时熔断为 UNVERIFIED 且禁买
    const shortBars = rawBars.slice(-8);
    const proShort = core.decide({ code, name, bars: shortBars, marketBars: mktBars, holding: null, quote: null, nowMs: NOW });
    const famShort = core.familyDecide({ code, name, bars: shortBars, marketBars: mktBars, holding: null, nowMs: NOW });
    ok(proShort.status === "UNVERIFIED" && famShort.status === "UNVERIFIED" && !core.entryAllowed(proShort) && !famShort.entryAllowed, code + " short bars circuit-break to UNVERIFIED in both views");
  }

  // ---------------- 2. 大盘红黄绿灯双版同源核验 ----------------
  if (GCC && GCC.classifyIndexRegime && GCC.computeIndexStructure) {
    const checkMarketParity = (bars, label) => {
      const last = bars[bars.length - 1];
      const smaOf = (k) => bars.slice(-k).reduce((s, b) => s + Number(b.c), 0) / k;
      const st = GCC.computeIndexStructure(bars, { excludeLast: true });
      const proReg = GCC.classifyIndexRegime({ close: last.c, ma5: smaOf(5), ma10: smaOf(10), ma20: smaOf(20), structure: st });
      const famReg = core.familyMarketRegime(bars, NOW);
      ok(proReg.tone.toUpperCase() === famReg.light, label + " market light parity: Pro=" + proReg.tone + " vs Family=" + famReg.light);
    };
    checkMarketParity(mktBars, "dataset sse_bars");
    const bullMkt = synthBars("2026-12-31", 60, 3300, 5, { vol: 0.005, drift: 0.003 });
    checkMarketParity(bullMkt, "bull trend");
    const bearMkt = bullMkt.map((b, idx) => (idx >= 50 ? Object.assign({}, b, { o: 3100, h: 3120, l: 3080, c: 3090 }) : b));
    checkMarketParity(bearMkt, "bear breakdown");
  }

  // ---------------- 3. 缺数熔断（盘面温度）、T1 止盈画线一致性、快讯 0 undefined ----------------
  {
    const deskSrc = fs.readFileSync(path.join(ROOT, "assets/market_desk.js"), "utf8");
    ok(/t\.status === "OK" && t\.score !== null/.test(deskSrc), "market_desk.js requires status === 'OK' before showing numeric temperature badge");
    // 模拟 PARTIAL 状态（6 指数齐全，但涨停炸板未核验）
    const idx6 = ["sh000001", "sz399001", "sz399006", "sh000688", "bj899050", "sh000300"].map((sym) => ({
      sym, name: sym, price: 3500, high: 3510, low: 3450, pct: 1.5, prevClose: 3448, asOf: "2026-12-31 15:00:00"
    }));
    const partialTemp = core.marketTemperature({ indices: idx6, pulse: null, margin: null, nowMs: NOW });
    ok(partialTemp.status === "PARTIAL", "missing zt/zb produces PARTIAL status");
    const okTemp = partialTemp.status === "OK" && partialTemp.score !== null;
    ok(okTemp === false, "UI circuit breaker suppresses numeric '84 · 过热' badge when status is PARTIAL");

    // 三一重工 T1 止盈带：图表画线 bandHigh 必须等于 plan.t1TrimHigh（而非 T2 trimHigh）
    if (V340 && V340.buildTacticalLines) {
      const mockPlan = { state: "CHANNEL_HOLD", hasHolding: true, totalShares: 500, trimLots: 200, addLots: 0, entryAllowed: false, costYuan: 18.88, hardStop: 17.56, t1TrimLow: 20.39, t1TrimHigh: 20.89, trimLow: 21.9, trimHigh: 22.4, atr14: 0.45, cadence: { mode: "SWING" } };
      const lines = V340.buildTacticalLines(mockPlan);
      const t1Line = lines.find((l) => l.key === "t1_trim");
      ok(t1Line && t1Line.bandLow === 20.39 && t1Line.bandHigh === 20.89, "Chart T1 trim band matches Tonight's Brief 20.39~20.89 (got " + (t1Line && t1Line.bandLow) + "~" + (t1Line && t1Line.bandHigh) + ")");
    }
  }

  // ---------------- 4. 边缘 Worker 未鉴权 0 字节隐私泄露 & e2e-ci-probe 隐藏 & 快讯 source 非空 ----------------
  {
    const workerSrc = fs.readFileSync(path.join(ROOT, "_worker.js"));
    const handler = (await import("data:text/javascript;base64," + workerSrc.toString("base64"))).default;
    const kv = new Map();
    const secretMaster = {
      schemaVersion: "4.1.0",
      account: "lanshu-master",
      label: "主理人实战账本",
      rev: 7,
      accountProfile: { principalCents: 51588400, permissions: { STAR: false } },
      holdings: [
        { code: "002081", name: "金螳螂", shares: 2000, availableShares: 2000, cost: 4.48, hardStop: 4.08 },
        { code: "600977", name: "中国电影", shares: 200, availableShares: 200, cost: 15.438, hardStop: 13.5 }
      ],
      stars: ["000066"]
    };
    const secretRegistry = {
      v: 1,
      rev: 3,
      updatedAt: "2026-12-31T00:00:00Z",
      users: [
        { key: "lanshu-master", label: "主理人实战账本", capitalYuan: 515884, star688: false, elderMode: false, archived: false },
        { key: "u-mxlf7bf43b", label: "外婆", capitalYuan: null, star688: true, elderMode: true, archived: false },
        { key: "e2e-ci-probe", label: "e2e-ci-probe", capitalYuan: null, star688: false, elderMode: false, archived: false }
      ]
    };
    const rawMasterBefore = JSON.stringify(secretMaster);
    const rawRegBefore = JSON.stringify(secretRegistry);
    kv.set("acct:lanshu-master", rawMasterBefore);
    kv.set("acct:__registry", rawRegBefore);
    kv.set("eod:sh000001", JSON.stringify({ asOf: "2026-12-31T08:00:00Z", adj: "none", bars: mktBars }));

    const env = {
      ADMIN_PIN: "gc-pin-test-99",
      PORTFOLIO_KV: {
        get: async (k) => (kv.has(k) ? kv.get(k) : null),
        put: async (k, v) => { kv.set(k, String(v)); },
        list: async () => ({ keys: Array.from(kv.keys()).map((name) => ({ name })), list_complete: true })
      },
      ASSETS: { fetch: async () => new Response("OK", { status: 200 }) }
    };

    const prevFetch = global.fetch;
    global.fetch = async (u) => {
      const s = String(u);
      if (/fqkline\/get\?param=sh000001/.test(s)) {
        return new Response("Not Implemented", { status: 501 });
      }
      if (/kline\/kline\?param=sh000001/.test(s)) {
        const rows = mktBars.slice(-60).map((b) => [b.d, String(b.o), String(b.c), String(b.h), String(b.l), String(b.v)]);
        return new Response(JSON.stringify({ code: 0, data: { sh000001: { day: rows } } }), { status: 200 });
      }
      if (/zhibo\.sina\.com\.cn/.test(s)) {
        return new Response(JSON.stringify({
          result: { data: { feed: { list: [{ id: 99, rich_text: "【央行开展逆回购操作】央行今日开展1000亿元逆回购操作，维护A股跨年流动性平稳。", create_time: "2026-12-31 15:10:00", docurl: "https://finance.sina.com.cn/7x24/" }] } } }
        }), { status: 200 });
      }
      return new Response("{}", { status: 502 });
    };

    try {
      // 未鉴权请求：0 字节私人持仓、资金额、家人账本名泄露
      const rPort = await handler.fetch(new Request("https://edge.test/api/portfolio?account=lanshu-master"), env);
      const tPort = await rPort.text();
      ok(rPort.status === 401 && !/515884|002081|金螳螂|外婆/.test(tPort), "unauthenticated /api/portfolio returns 401 and leaks 0 private bytes");

      const rUsers = await handler.fetch(new Request("https://edge.test/api/users"), env);
      const tUsers = await rUsers.text();
      ok(rUsers.status === 401 && !/515884|外婆|lanshu-master|e2e-ci-probe/.test(tUsers), "unauthenticated /api/users returns 401 and leaks 0 private bytes");

      const rBriefLocked = await handler.fetch(new Request("https://edge.test/api/family-brief?account=lanshu-master"), env);
      const tBriefLocked = await rBriefLocked.text();
      const jBriefLocked = JSON.parse(tBriefLocked);
      ok(rBriefLocked.status === 200 && jBriefLocked.vaultLocked === true && jBriefLocked.demoMode === true && jBriefLocked.account === "demo", "unauthenticated /api/family-brief enters demoMode");
      ok(jBriefLocked.users.length === 0 && jBriefLocked.brief.holdings.length === 0, "unauthenticated /api/family-brief exposes 0 holdings and 0 user records");
      ok(!/515884|002081|金螳螂|600977|中国电影|外婆|lanshu-master|e2e-ci-probe/.test(tBriefLocked), "unauthenticated /api/family-brief leaks 0 private strings");

      // 正确口令请求：正常返回实盘账本，同时隐藏 e2e-ci-probe，且 KV 数据零改动
      const authHdr = { headers: { "X-GuanChao-Pin": "gc-pin-test-99" } };
      const rUsersOk = await handler.fetch(new Request("https://edge.test/api/users", authHdr), env);
      const jUsersOk = await rUsersOk.json();
      ok(rUsersOk.status === 200 && jUsersOk.users.length === 2 && !jUsersOk.users.some((u) => u.key === "e2e-ci-probe"), "authenticated /api/users hides e2e-ci-probe residue");

      const rBriefOk = await handler.fetch(new Request("https://edge.test/api/family-brief?account=lanshu-master", authHdr), env);
      const jBriefOk = await rBriefOk.json();
      ok(rBriefOk.status === 200 && jBriefOk.vaultLocked === false && jBriefOk.brief.holdings.length === 2 && !jBriefOk.users.some((u) => u.key === "e2e-ci-probe"), "authenticated /api/family-brief loads real holdings and hides e2e-ci-probe");

      // 快讯接口（新浪回退分支）每条必须带非空 source，绝不为 undefined
      const rFl = await handler.fetch(new Request("https://edge.test/api/flashes"), env);
      const jFl = await rFl.json();
      ok(rFl.status === 200 && jFl.items.length === 1 && typeof jFl.items[0].source === "string" && jFl.items[0].source.length > 0 && jFl.items[0].source !== "undefined", "/api/flashes Sina item carries valid source: " + (jFl.items[0] && jFl.items[0].source));

      ok(kv.get("acct:lanshu-master") === rawMasterBefore && kv.get("acct:__registry") === rawRegBefore, "PORTFOLIO_KV records remain byte-for-byte untouched");

      // 公开演示模式（PUBLIC_DEMO=1，无预置 eod:sh000001）：遇腾讯 fqkline 501 自动回退 kline/kline，大盘红绿灯与专业版一致（不误退未核验黄灯）
      const demoRes = await handler.fetch(new Request("https://edge.test/api/family-brief?account=lanshu-master"), { PUBLIC_DEMO: "1", ASSETS: env.ASSETS });
      const demoJson = await demoRes.json();
      const expectedDemoLight = core.familyMarketRegime(mktBars, Date.now()).light;
      ok(demoRes.status === 200 && demoJson.brief && demoJson.brief.asOfDate === mktBars[mktBars.length - 1].d && demoJson.brief.marketLight === expectedDemoLight, "PUBLIC_DEMO /api/family-brief resolves live sh000001 bars on fqkline 501 (" + (demoJson.brief && demoJson.brief.marketLight) + ")");
    } finally {
      global.fetch = prevFetch;
    }
  }

  console.log("[PASS] unit_v11_ssot_and_privacy: " + n + " assertions");
})();
