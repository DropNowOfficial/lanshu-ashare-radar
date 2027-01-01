#!/usr/bin/env node
"use strict";
/* V11 · 免盯盘家庭化 10 倍减法重构契约套件：
 * 1. 默认首屏 family.html + 同步脚本总载荷 <= 45KB，不加载 terminal_ui.js / decision_kernel.js，研究员附录默认折叠懒加载；
 * 2. 默认视图与日常简报 0 个英文量化缩写（零拉丁字母）、0 个分厘位退场价、<= 8 行大白话、1 句话结论 + <= 3 个核心数字；
 * 3. 双层收盘风控（周五十周线黄灯观察 + -12%~-15% 整数/半元红灯真退场线 + 单票 <=15% 仓位与 <=2% 总本金伤损联动）+ 10 交易日退场冷静期 + 弱市低估值高股息慢攒分轨 + holding.hardStop 跨模块对齐；
 * 4. 六维排雷与黑五类一票否决（九阳、格尔、拓维等雷股及无 688 权限硬拦截 100% 生效）；
 * 5. 15:30 收盘批处理与事件驱动静默推送（砍掉 09:25 / 11:30）、边缘接口净化（crowding 无参 200、boards 降级标记与缺字段隐藏、flashes 非 A 股杂讯过滤）、predictions.tsv 分账去重与帕累托实证门槛。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

require(path.join(ROOT, "assets/symbol_resolver.js"));
require(path.join(ROOT, "assets/swing_quant_engine.js"));
const K = require(path.join(ROOT, "assets/decision_kernel.js"));
require(path.join(ROOT, "assets/family_kernel_ext.js"));
require(path.join(ROOT, "assets/plan_cadence.js"));
const V10 = require(path.join(ROOT, "assets/v10_controller.js"));
const { synthBars } = require("./helpers/synth_bars.js");

const SQ = globalThis.SwingQuantEngine;
const core = K.core;
const Cadence = globalThis.GuanChaoCadence;

let n = 0;
function ok(cond, msg) {
  if (!cond) {
    console.error("[FAIL] unit_v11_family_refactor: " + msg);
    process.exit(1);
  }
  n++;
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function stripHtmlVisibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

(async () => {
  // ---------------- 1. 首屏 <= 45KB、懒加载附录与零英文缩写静态扫描 ----------------
  {
    const famHtml = read("family.html");
    const syncScripts = Array.from(famHtml.matchAll(/<script\b(?![^>]*\btype=["']text\/gc-)[^>]*\bsrc=["']([^"']+)["']/gi)).map((m) => m[1]);
    ok(syncScripts.length === 1 && syncScripts[0] === "assets/family_home.js", "family.html loads only assets/family_home.js synchronously: " + syncScripts.join(","));
    ok(!/terminal_ui\.js|decision_kernel\.js|swing_quant_engine\.js/.test(famHtml), "family.html does not load heavy terminal/kernel bundles on first paint");
    const htmlBytes = Buffer.byteLength(famHtml, "utf8");
    const jsBytes = syncScripts.reduce((acc, rel) => acc + Buffer.byteLength(read(rel), "utf8"), 0);
    const cssBytes = Buffer.byteLength(read("assets/family_home.css"), "utf8");
    const totalHtmlJs = htmlBytes + jsBytes;
    const totalAll = totalHtmlJs + cssBytes;
    ok(totalHtmlJs <= 45 * 1024, "first-screen synchronous HTML+JS <= 45KB (got " + totalHtmlJs + " bytes)");
    ok(totalAll <= 45 * 1024, "first-screen HTML+JS+CSS combined <= 45KB (got " + totalAll + " bytes)");
    ok(/<details\b[^>]*id="gcResearchAppendix"(?![^>]*\bopen\b)/.test(famHtml), "Researcher Appendix <details> is collapsed by default");
    for (const stepId of ["fhMindNav", "fhStep1", "fhStep2", "fhStep3", "fhBallastBar", "fhCheckInput", "fhCheckBtn", "fhSteadyList", "fhTrendList", "fhBlacklist", "fhStationGrid"]) {
      ok(new RegExp('id="' + stepId + '"').test(famHtml), "4-step mind-map DOM contains #" + stepId);
    }
    const stationCount = (famHtml.match(/data-app-view="view[A-Za-z0-9]+"/g) || []).length;
    ok(stationCount === 6, "Researcher Appendix categorizes legacy modules into 6 sorted research stations (got " + stationCount + ")");

    const vis = stripHtmlVisibleText(famHtml);
    ok(!/\b(MA\d+|ATR\d*|SOX|VWAP|PE|PB|RSI\d*|MACD|KDJ|CYQ|dipCheck|Rule\s*[AB]|ETF)\b/i.test(vis), "family.html visible text carries 0 English quant abbreviations: " + vis);
    ok(!/[A-Za-z]/.test(vis), "family.html visible text carries 0 Latin letters: " + (vis.match(/[A-Za-z]+/g) || []).join(","));
  }

  // ---------------- 2. 风控内核：整数/半元退场线、周五黄灯观察、10日冷静期、holding.hardStop 对齐 ----------------
  const mktBull = synthBars("2026-12-18", 80, 3650, 11, { vol: 0.008, drift: 0.0015 });
  const mktBear = mktBull.map((b, i) => (i >= 65 ? Object.assign({}, b, { o: 3480, h: 3500, l: 3450, c: 3470 }) : b));
  const stockSteady = synthBars("2026-12-18", 80, 26.4, 21, { vol: 0.015, drift: 0.0005 }); // 2026-12-18 is Friday
  const NOW_CLOSE = Date.parse("2026-12-18T16:00:00+08:00");

  {
    // 2a. holding.hardStop 跨模块精确到分对齐（金螳螂 4.08 绝不截成 4 元）
    const hCustom = { code: "002081", name: "金螳螂样本", shares: 2000, availableShares: 2000, cost: 4.48, hardStop: 4.08 };
    const bars407 = stockSteady.map((b, idx) => Object.assign({}, b, idx === stockSteady.length - 1 ? { o: 4.12, h: 4.15, l: 4.05, c: 4.07 } : { o: 4.35, h: 4.42, l: 4.28, c: 4.34 }));
    const swPlan = SQ.computeUnifiedSwingPlan({ code: "002081", name: "金螳螂样本", px: 4.07 }, bars407, hCustom, null, { mode: "SWING", closedBarsOnly: true });
    const famPlan = SQ.computeFamilyPlan({ code: "002081", name: "金螳螂样本", px: 4.07 }, bars407, hCustom, null, { marketBars: mktBear });
    ok(swPlan.hardStop === 4.08 && swPlan.state === "STOP_BREACH", "SWING mode honors exact 4.08 hardStop and triggers STOP_BREACH at 4.07");
    ok(famPlan.hardStop === 4.08 && famPlan.hardStopText === "4.08" && famPlan.light === "RED" && famPlan.state === "STOP_BREACH", "FAMILY mode matches SWING 4.08 to the cent (0.01) and triggers RED STOP_BREACH at 4.07");

    // 2b. 精确到 0.01 元双版同源（保留 roundHalfYuan 工具兼容，同时验证 familyDecide 与 decide 止损 0 误差）
    for (const raw of [25.599, 42.25, 17.83, 137.49, 8.91]) {
      const r = SQ.roundHalfYuan(raw, false);
      ok(Math.abs(r * 2 - Math.round(r * 2)) < 1e-9, "roundHalfYuan utility kept for backward compat (" + r + ")");
    }
    const holdSample = { shares: 1000, availableShares: 1000, cost: 27.33 };
    const autoPlan = core.familyDecide({ code: "600019", name: "宝钢样本", bars: stockSteady, marketBars: mktBear, holding: holdSample, nowMs: NOW_CLOSE });
    const proPlan = core.decide({ code: "600019", name: "宝钢样本", bars: stockSteady, marketBars: mktBear, holding: holdSample, quote: { px: stockSteady[stockSteady.length - 1].c, pct: 0, live: true }, nowMs: NOW_CLOSE });
    ok(autoPlan.hardStop === proPlan.levels.stop, "familyDecide hardStop equals Pro decide levels.stop to the cent (" + autoPlan.hardStop + " === " + proPlan.levels.stop + ")");
    ok(/^\d+\.\d{2}$/.test(autoPlan.hardStopText), "hardStopText prints exact 2-decimal cent precision: " + autoPlan.hardStopText);
    ok(autoPlan.light !== "RED" && proPlan.plan.state !== "STOP_BREACH", "both views agree normal oscillation above stop stays held (" + autoPlan.light + ", stop=" + autoPlan.hardStop + ")");

    // 2c. 盘中刺破不算，只看已收盘日线；周五破十周线只亮黄灯不砍仓
    const softFri = stockSteady.slice(0, -1).concat([Object.assign({}, stockSteady[stockSteady.length - 1], { d: "2026-12-18", l: 21.0, c: 25.6 })]);
    const friDec = core.familyDecide({ code: "002050", name: "三花样本", bars: softFri, marketBars: mktBear, holding: { shares: 600, availableShares: 600, cost: 27.0 }, isWeekClose: true, nowMs: NOW_CLOSE });
    ok(friDec.light === "YELLOW" && friDec.state === "WEEKLY_OBSERVE", "Friday close below 10-week line with deep intraday wick triggers YELLOW observe, not RED panic cut: " + friDec.state);

    const realBreak = stockSteady.slice(0, -1).concat([Object.assign({}, stockSteady[stockSteady.length - 1], { d: "2026-12-18", o: 24.0, h: 24.1, l: 22.8, c: 23.0 })]);
    const breakDec = core.familyDecide({ code: "002050", name: "三花样本", bars: realBreak, marketBars: mktBear, holding: { shares: 600, availableShares: 600, cost: 27.0 }, nowMs: NOW_CLOSE });
    ok(breakDec.light === "RED" && breakDec.state === "STOP_BREACH", "Settled daily close below -12% half-yuan hardStop triggers RED exit next day: " + breakDec.state);

    // 2d. 降级卖出后 10 个交易日冷静期（防锦江酒店 12-29 降级、12-30 翻口升级）
    const soldYesterday = { shares: 0, lots: [{ type: "SELL", ts: "2026-12-17 10:05", shares: 600, priceCents: 2350 }] };
    const cool1 = core.familyDecide({ code: "600754", name: "锦江样本", bars: stockSteady, marketBars: mktBull, holding: soldYesterday, pe: 14, divYield: 3.0, nowMs: NOW_CLOSE });
    ok(cool1.state === "COOLDOWN_LOCK" && cool1.entryAllowed === false && cool1.cooldownLeft === 9, "1 trading day after exit is locked in 10-day cooldown (left=" + cool1.cooldownLeft + ")");
    const coolDone = core.familyDecide({ code: "600754", name: "锦江样本", bars: stockSteady, marketBars: mktBull, barsSinceStopExit: 10, pe: 14, divYield: 3.0, nowMs: NOW_CLOSE });
    ok(coolDone.state !== "COOLDOWN_LOCK", "after 10 full trading days cooldown unlocks: " + coolDone.state);

    // 2e. 仓位与总本金风险联动（单票 <= 15% 总资金，单次真止损伤总本金 <= 2%）
    const caps = Cadence.familyCapsFromCapital(200000);
    const v10Caps = V10.core.familySizingFromCapital(200000, "RED");
    ok(caps.maxPositionYuan === 30000 && caps.riskPerTradeYuan === 4000, "Cadence family caps: 15% max pos (30k) & 2% max risk (4k) on 200k capital");
    ok(v10Caps.maxPositionYuan === 30000 && v10Caps.riskPerTradeYuan === 4000 && v10Caps.targetTotalCheng === 3, "V10 controller family caps match 15% / 2% / 3成 red-market ceiling");
  }

  // ---------------- 3. 六维排雷一票否决（100% 拦截雷股）与弱市高股息慢攒分轨 ----------------
  {
    // 九阳原型：PE 393 倍 + 60 日翻倍后退潮
    const bubbleBars = stockSteady.map((b, i) => {
      if (i < 30) return Object.assign({}, b, { o: 10, h: 10.5, l: 9.8, c: 10.2 });
      if (i < 60) return Object.assign({}, b, { o: 38, h: 42.0, l: 36.0, c: 40.0 });
      return Object.assign({}, b, { o: 33, h: 33.8, l: 32.5, c: 33.0 });
    });
    const jiuyang = core.familyDecide({ code: "002242", name: "小家电样本", bars: bubbleBars, marketBars: mktBull, pe: 393.0, nowMs: NOW_CLOSE });
    ok(jiuyang.mineVeto === true && jiuyang.light === "RED" && jiuyang.entryAllowed === false, "PE 393 + 60d bubble-fade stock 100% vetoed even in bull market");

    // 格尔原型：亏损股（PE < 0）反抽
    const geer = core.familyDecide({ code: "603232", name: "安全软件样本", bars: stockSteady, marketBars: mktBull, pe: -45.2, nowMs: NOW_CLOSE });
    ok(geer.mineVeto === true && geer.light === "RED" && geer.entryAllowed === false, "Loss-making stock (PE < 0) 100% vetoed");

    // 拓维原型：60 日翻倍爆炒（>=2x）
    const surgeBars = stockSteady.map((b, i) => (i < 40 ? Object.assign({}, b, { o: 12, h: 12.5, l: 11.5, c: 12 }) : Object.assign({}, b, { o: 26, h: 27.5, l: 25, c: 26.8 })));
    const tuowei = core.familyDecide({ code: "002261", name: "算力题材样本", bars: surgeBars, marketBars: mktBull, pe: 195, nowMs: NOW_CLOSE });
    ok(tuowei.mineVeto === true && tuowei.light === "RED" && tuowei.entryAllowed === false, "60d 2x surge + PE>180 stock 100% vetoed");

    // 大额解禁 + 上游商品暴跌 + 无 688 权限硬拦截
    const unlockHit = core.familyDecide({ code: "601888", name: "解禁样本", bars: stockSteady, marketBars: mktBull, flags: { unlockFreeze: true }, pe: 22, nowMs: NOW_CLOSE });
    ok(unlockHit.mineVeto === true && unlockHit.light === "RED", "Large unlock window 100% vetoed");
    const noticeUnlock3Q = core.familyThreeQuestions({
      code: "002439",
      name: "网安解禁样本",
      bars: stockSteady,
      marketBars: mktBull,
      pe: 32,
      notices: [{ time: "2026-12-15 18:00:00", title: "关于部分限售股份上市流通的提示性公告" }],
      nowMs: NOW_CLOSE
    });
    ok(noticeUnlock3Q.mineVeto === true && noticeUnlock3Q.light === "RED" && noticeUnlock3Q.questions.length === 3 && noticeUnlock3Q.questions[2].pass === false, "familyThreeQuestions catches 股份上市流通 announcement as Question 3 RED veto");
    ok(!/[A-Za-z]/.test(JSON.stringify(noticeUnlock3Q.questions.map((q) => q.title + q.verdict + q.detail))), "familyThreeQuestions output carries 0 English abbreviations");
    const commHit = core.familyDecide({ code: "002714", name: "养殖周期样本", bars: stockSteady, marketBars: mktBull, commodityCrash: true, pe: 15, nowMs: NOW_CLOSE });
    ok(commHit.mineVeto === true && commHit.light === "RED", "Upstream commodity crash 100% vetoed");
    const starHit = core.familyDecide({ code: "688018", name: "科创芯片样本", bars: stockSteady, marketBars: mktBull, starPermitted: false, pe: 35, nowMs: NOW_CLOSE });
    ok(starHit.entryVeto === true && starHit.entryAllowed === false, "Account without 688 permission hard-blocks STAR board entry");

    // 弱市（大盘在 MA20 下方）资产分轨：低估值高分红稳健股开放慢攒，趋势股继续休息等绿灯
    const bankBars = synthBars("2026-12-18", 80, 44.0, 33, { vol: 0.008, drift: 0.0 });
    const bankWeak = core.familyDecide({ code: "600036", name: "招行稳健样本", bars: bankBars, marketBars: mktBear, pe: 7.47, divYield: 4.6, capitalYuan: 200000, nowMs: NOW_CLOSE });
    const growthWeak = core.familyDecide({ code: "300760", name: "成长器械样本", bars: bankBars, marketBars: mktBear, pe: 28.9, divYield: 1.5, capitalYuan: 200000, nowMs: NOW_CLOSE });
    ok(bankWeak.rail === "VALUE_DIVIDEND" && bankWeak.state === "SLOW_ACCUMULATE" && bankWeak.entryAllowed === true && bankWeak.addLots > 0, "Clean PE 7.47 high-dividend stock opens SLOW_ACCUMULATE in weak market (" + bankWeak.state + ", lots=" + bankWeak.addLots + ")");
    ok(growthWeak.rail === "TREND_ELASTIC" && growthWeak.state === "WAIT_GREEN_MARKET" && growthWeak.entryAllowed === false, "Elastic growth stock waits for green market in weak market (" + growthWeak.state + ")");
  }

  // ---------------- 4. 简报契约（<=8行、0缩写、<=3关键数字）与静默推送门禁 ----------------
  {
    const brief = core.familyBrief({
      nowMs: NOW_CLOSE,
      marketBars: mktBear,
      capitalYuan: 200000,
      starPermitted: false,
      holdings: [
        { code: "002050", name: "三花样本", bars: stockSteady, pe: 25, holding: { shares: 600, availableShares: 600, cost: 27.0 } },
      ],
      candidates: [
        { code: "002242", name: "*ST九阳ETF样本", bars: stockSteady, pe: 393 },
        { code: "600036", name: "招行样本", bars: synthBars("2026-12-18", 80, 44.0, 33, { vol: 0.008, drift: 0 }), pe: 7.5, divYield: 4.5 },
      ]
    });
    ok(brief.lines.length >= 5 && brief.lines.length <= 8, "familyBrief strictly <= 8 lines (got " + brief.lines.length + ")");
    ok(brief.coreNumbers.length === 3, "familyBrief emits exactly 3 core numbers");
    ok(!/[A-Za-z]/.test(brief.text) && !/[A-Za-z]/.test(brief.headline), "familyBrief carries 0 English abbreviations or Latin letters:\n" + brief.text);
    const rawPrebuilt = core.familyBrief({
      nowMs: NOW_CLOSE,
      marketBars: mktBear,
      holdings: [{ mode: "FAMILY", code: "510880", name: "红利ETF", light: "RED", plainReason: "收盘破MA20与ATR底线" }],
      candidates: [
        { mode: "FAMILY", code: "002242", name: "*ST样本", mineVeto: true, light: "RED", plainReason: "PE过高" },
        { mode: "FAMILY", code: "600036", name: "招行SOX样本", mineVeto: false, light: "YELLOW", state: "SLOW_ACCUMULATE", plainReason: "VWAP企稳" }
      ]
    });
    ok(rawPrebuilt.lines.length <= 8 && !/[A-Za-z]/.test(rawPrebuilt.text), "familyBrief final gate sanitizes prebuilt cards and caps <= 8 lines");

    // 推送静默制：早 09:25 与午 11:30 永不推送；周二无红灯静默；周五收盘或红灯警报推送
    const pMorning = core.familyPushGate({ nowMs: Date.parse("2026-12-18T09:25:00+08:00"), holdings: [], marketLight: "RED", prevMarketLight: "RED" });
    const pNoon = core.familyPushGate({ nowMs: Date.parse("2026-12-18T11:30:00+08:00"), holdings: [], marketLight: "RED", prevMarketLight: "RED" });
    const pTueQuiet = core.familyPushGate({ nowMs: Date.parse("2026-12-15T15:40:00+08:00"), holdings: [{ light: "GREEN" }], marketLight: "RED", prevMarketLight: "RED" });
    const pFriWeekly = core.familyPushGate({ nowMs: Date.parse("2026-12-18T15:40:00+08:00"), holdings: [{ light: "GREEN" }], marketLight: "RED", prevMarketLight: "RED" });
    const pTueAlert = core.familyPushGate({ nowMs: Date.parse("2026-12-15T15:40:00+08:00"), holdings: [{ light: "RED" }], marketLight: "RED", prevMarketLight: "RED" });
    ok(pMorning.shouldPush === false && pMorning.morningPush925 === false, "09:25 morning push disabled");
    ok(pNoon.shouldPush === false && pNoon.noonPush1130 === false, "11:30 noon push disabled");
    ok(pTueQuiet.shouldPush === false && pTueQuiet.kind === "WEEKDAY_SILENT", "quiet weekday after close stays silent");
    ok(pFriWeekly.shouldPush === true && pFriWeekly.kind === "FRIDAY_WEEKLY", "Friday post-close triggers weekly brief");
    ok(pTueAlert.shouldPush === true && pTueAlert.kind === "RED_ALERT", "Red-light holding breach on weekday triggers immediate post-close alert");
  }

  // ---------------- 5. 边缘节点净化（_worker.js）、台账分账与帕累托实证硬门槛 ----------------
  {
    const workerSrc = fs.readFileSync(path.join(ROOT, "_worker.js"));
    const handler = (await import("data:text/javascript;base64," + workerSrc.toString("base64"))).default;
    const kvMap = new Map();
    const mockEnv = {
      PORTFOLIO_KV: {
        get: async (k) => (kvMap.has(k) ? kvMap.get(k) : null),
        put: async (k, v) => { kvMap.set(k, String(v)); },
        list: async () => ({ keys: [], list_complete: true })
      },
      ASSETS: {
        fetch: async (r) => {
          const u = new URL(r.url);
          if (u.pathname === "/entry.html") return new Response(read("entry.html"), { status: 200 });
          if (u.pathname === "/family.html") return new Response(read("family.html"), { status: 200 });
          if (u.pathname === "/index.html") return new Response("INDEX_APPENDIX", { status: 200 });
          return new Response("NOT_FOUND", { status: 404 });
        }
      }
    };
    const prevFetch = global.fetch;
    global.fetch = async (u) => {
      const s = String(u);
      if (/push2.*eastmoney\.com\/api\/qt\/clist/.test(s)) return new Response("bad gateway", { status: 502 });
      if (/MoneyFlow\.ssl_bkzj_bk/.test(s)) {
        return new Response('[{category:"hangye_ZA01",name:"银行",avg_changeratio:"0.0115",turnover:"-",netamount:"820000000"}]', { status: 200 });
      }
      if (/cls\.cn\/nodeapi\/telegraphList/.test(s)) {
        return new Response(JSON.stringify({
          data: {
            roll_data: [
              { id: 1, ctime: 1767140000, title: "古巴外交部就双边关系发表最新声明", brief: "古巴外交部举行例行记者会。" },
              { id: 2, ctime: 1767140100, title: "日本量子计算研究团队展示新型低温实验装置", brief: "日本某高校实验室发布论文。" },
              { id: 3, ctime: 1767140200, title: "央行今日开展1000亿元7天期逆回购操作", brief: "央行公开市场开展1000亿元7天期逆回购操作，维护流动性平稳。" },
              { id: 4, ctime: 1767140300, title: "两市成交额突破1.3万亿元，半导体芯片板块净流入居前", brief: "A股两市成交放大，存储芯片概念走强。" }
            ]
          }
        }), { status: 200 });
      }
      return new Response("{}", { status: 502 });
    };

    try {
      // 5a. 默认 / 返回双版本门户 entry.html，/family 返回免盯盘 family.html，/?appendix=1 返回研究员工作台 index.html
      const rHome = await handler.fetch(new Request("https://edge.test/"), mockEnv);
      ok(rHome.status === 200 && (await rHome.text()).includes('id="gcEntryPortal"'), "GET / serves dual-version entry portal entry.html");
      const rFam = await handler.fetch(new Request("https://edge.test/family"), mockEnv);
      ok(rFam.status === 200 && (await rFam.text()).includes('id="gcFamilyHome"'), "GET /family serves lightweight family.html");
      const rApp = await handler.fetch(new Request("https://edge.test/?appendix=1"), mockEnv);
      ok(rApp.status === 200 && (await rApp.text()) === "INDEX_APPENDIX", "GET /?appendix=1 serves full researcher index.html");

      // 5b. /api/boards/crowding 无参返回 200 结构化名录空态，非法个股代码仍返回 400
      const rCrowdEmpty = await handler.fetch(new Request("https://edge.test/api/boards/crowding"), mockEnv);
      const jCrowdEmpty = await rCrowdEmpty.json();
      ok(rCrowdEmpty.status === 200 && jCrowdEmpty.ok === true && jCrowdEmpty.mode === "summary" && jCrowdEmpty.proxyCount >= 20, "/api/boards/crowding without params returns 200 structured summary");
      const rCrowdBad = await handler.fetch(new Request("https://edge.test/api/boards/crowding?code=600176"), mockEnv);
      ok(rCrowdBad.status === 400, "/api/boards/crowding with non-board stock code still rejects with 400");

      // 5c. /api/boards 东财 502 降级新浪时显式标记 degraded: true 与 missingFields
      const rBoards = await handler.fetch(new Request("https://edge.test/api/boards"), mockEnv);
      const jBoards = await rBoards.json();
      ok(rBoards.status === 200 && jBoards.source === "sina_moneyflow" && jBoards.degraded === true && Array.isArray(jBoards.missingFields) && jBoards.missingFields.includes("amount"), "/api/boards Sina fallback explicitly flags degraded=true and missingFields");

      // 5d. /api/flashes 100% 过滤古巴外交与日本量子计算杂讯，保留央行逆回购与 A 股成交额
      const rFlashes = await handler.fetch(new Request("https://edge.test/api/flashes"), mockEnv);
      const jFlashes = await rFlashes.json();
      ok(rFlashes.status === 200 && jFlashes.ok === true && jFlashes.items.length === 2 && jFlashes.filteredOut === 2, "/api/flashes filtered out 2 unrelated foreign flashes and kept 2 A-share/PBOC flashes");
      ok(jFlashes.items.every((x) => !/古巴|日本量子/.test(x.title + x.content)), "zero foreign noise leaked in /api/flashes");

      // 5e. /api/family-brief 边缘直出零术语 <=8 行简报
      await kvMap.set("eod:sh000001", JSON.stringify({ asOf: "2026-12-18T08:00:00Z", adj: "none", bars: mktBear }));
      const rBrief = await handler.fetch(new Request("https://edge.test/api/family-brief?account=family-elder"), mockEnv);
      const jBrief = await rBrief.json();
      ok(rBrief.status === 200 && jBrief.ok === true && jBrief.brief && jBrief.brief.lines.length <= 8 && !/[A-Za-z]/.test(jBrief.brief.text), "/api/family-brief answers 200 with <=8 zero-jargon lines");
      await kvMap.set("eod:sh600036", JSON.stringify({ asOf: "2026-12-18T08:00:00Z", adj: "qfq", bars: stockSteady }));
      const rChk = await handler.fetch(new Request("https://edge.test/api/family-check?q=600036&account=family-elder"), mockEnv);
      const jChk = await rChk.json();
      ok(rChk.status === 200 && jChk.ok === true && jChk.check && jChk.check.questions.length === 3, "/api/family-check answers 200 with 3 plain-Chinese questions");
    } finally {
      global.fetch = prevFetch;
    }

    // 5f. predictions.tsv 分账去重校验
    const tsvRows = read("docs/journal/predictions.tsv").trim().split("\n").map((l) => l.split("\t"));
    const hdr = tsvRows[0];
    ok(hdr.length === 12 && hdr[10] === "ledger_book" && hdr[11] === "dedup_status", "predictions.tsv carries ledger_book and dedup_status columns");
    const dataRows = tsvRows.slice(1);
    const repeatHits = dataRows.filter((r) => r[8] === "HIT" && r[10] === "REGIME_CONTINUATION" && r[11] === "REGIME_STREAK_REPEAT");
    const stockRows = dataRows.filter((r) => r[10] === "STOCK_SIGNAL");
    ok(repeatHits.length >= 8 && stockRows.length >= 20, "predictions.tsv separates repeated regime-lock HITs (" + repeatHits.length + ") from independent stock signals (" + stockRows.length + ")");

    // 5g. 帕累托前沿实证校验（误杀率降 >= 50%、中位净收益 >= +0.70%、最大回撤优于 -8.95%）
    const pareto = JSON.parse(read("docs/v10/evidence/v11_family_pareto.json"));
    const sel = pareto.paretoFrontier.find((x) => x.bandPct === pareto.selectedProductionBandPct);
    ok(!!sel && pareto.paretoFrontier.length === 10, "Pareto evidence covers all 10 bands from -8% to -18%");
    ok(sel.washoutDropVsBaselinePct >= 50.0, "10-day >=+3% rebound washout rate dropped by >=50% (got " + sel.washoutDropVsBaselinePct + "%)");
    ok(sel.medianClosedNetPct >= 0.70 && sel.medianAllMtmNetPct >= 0.70, "single-trade median net return >= +0.70% on both closed (" + sel.medianClosedNetPct + "%) and MTM (" + sel.medianAllMtmNetPct + "%) books");
    ok(sel.portfolio100kMaxDdPct >= -8.95 && sel.portfolio100kMaxDdPct >= pareto.v104KernelBaseline.portfolio100kMaxDdPct, "portfolio max drawdown (" + sel.portfolio100kMaxDdPct + "%) does not deteriorate beyond -8.95% or V10.4 baseline");
  }

  console.log("[PASS] unit_v11_family_refactor: " + n + " assertions");
})();
