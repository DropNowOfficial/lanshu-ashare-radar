#!/usr/bin/env node
"use strict";
/* 防空真探针：一次只改坏源码里的一条规则，跑对应的套件，套件必须变红。
 * 套件还是绿的 = 那条规则没有被任何断言守住（空真）。跑完逐个还原；中途崩溃也还原。
 *   node scripts/mutation_probe.js            跑全部变异
 *   node scripts/mutation_probe.js --report   同时把结果写进 docs/v10/evidence/mutation_probe.txt
 * 被改的文件必须没有未提交的改动（避免把你的工作区和变异搅在一起）。 */
const fs = require("fs");
const path = require("path");
const { spawnSync, execSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
const K = "assets/decision_kernel.js";
const M = [
  // 竞价
  [K, "from: 9 * 3600 + 20 * 60, label", "from: 9 * 3600 + 21 * 60, label", "unit_auction_desk.js", "09:20 之后不可撤单"],
  [K, "TRAP_DROP: 0.5", "TRAP_DROP: 0.05", "unit_auction_desk.js", "撤单陷阱：未匹配买量要掉一半以上"],
  [K, "CLOSE_DEV_SHARE: 0.1", "CLOSE_DEV_SHARE: 0.9", "unit_auction_desk.js", "尾盘砸盘 / 抢筹的偏离阈值"],
  [K, "KILL_PCT: -5", "KILL_PCT: -50", "unit_auction_desk.js", "昨炸板闷杀率：−5% 以下算闷杀"],
  // 盘面温度
  [K, "W_INDEX: 0.6, W_BOARD: 0.4", "W_INDEX: 0.4, W_BOARD: 0.6", "unit_auction_desk.js", "温度 = 指数 60% + 封板率 40%"],
  [K, "PM_FROM: 13 * 60", "PM_FROM: 9 * 60", "unit_expect_snapshot.js", "冲高回落只在 13:00 之后判"],
  [K, "MIN_INDICES: 3", "MIN_INDICES: 0", "unit_auction_desk.js", "指数不足 3 个不出温度"],
  // 板块
  [K, "ZB_RATE: 0.4", "ZB_RATE: 0.95", "unit_theme_board.js", "炸板率 ≥ 40% 算陷阱"],
  [K, "CROWD_PCT: 90", "CROWD_PCT: 99", "unit_theme_board.js", "拥挤度 > 90 算陷阱"],
  [K, "var sess = live && !live.degraded ? live : null;", "var sess = live;", "unit_theme_board.js", "备用源不带行业时家数不能读成 0"],
  [K, "MAIN: 5, TRAPS: 3", "MAIN: 9, TRAPS: 3", "unit_theme_board.js", "主线只出前 5"],
  // 云端账本：无损、412、409（回放套件守）
  ["worker.js", "if (existing && baseRev !== null && baseRev < prevRev) {", "if (false) {", "unit_kv_replay.js", "baseRev / expectedRev 落后必须 412"],
  ["worker.js", "clean.holdings.length === 0 && existingHoldings.length > 0 && body.confirmEmpty !== true", "clean.holdings.length === 0 && existingHoldings.length > 99 && body.confirmEmpty !== true", "unit_kv_replay.js", "空持仓覆盖非空账本必须 409"],
  ["worker.js", "const lots = Array.isArray(h.lots) ? h.lots.slice(-50) : [];", "const lots = Array.isArray(h.lots) ? h.lots.slice(-1) : [];", "unit_kv_replay.js", "分笔一条都不能丢"],
  ["worker.js", "realizedPnlCents: Number.isFinite(Number(h.realizedPnlCents)) ? Math.round(Number(h.realizedPnlCents)) : 0,", "realizedPnlCents: 0,", "unit_kv_replay.js", "已实现盈亏不能被写回时抹零"],
  ["worker.js", "valueContracts: Array.isArray(body && body.valueContracts) && isSmallJson(body.valueContracts, 60000) ? body.valueContracts : [],", "valueContracts: [],", "unit_kv_replay.js", "价值合约字段不能被写回时清空"],
  ["worker.js", "if (isSmallJson(h.pyramid, 4000)) extra.pyramid = h.pyramid;", "", "unit_kv_replay.js", "金字塔协议字段不能被写回时丢掉"],
  // 量化灯
  [K, "WIN_GREEN: 55", "WIN_GREEN: 50", "unit_quant_lab.js", "绿灯要求净胜率 ≥ 55%"],
  [K, "var lose = win < LAB.WIN_RED || med <= 0;", "var lose = false;", "unit_quant_lab.js", "扣费后亏钱必须红灯"],
  [K, "EMBARGO: 11", "EMBARGO: 5", "unit_quant_lab.js", "11 日禁运写进说明"],
  [K, 'FRICTION: "0.30%"', 'FRICTION: "0.10%"', "unit_quant_lab.js", "0.30% 摩擦写进说明"],
  [K, 'if (ov === "red" || lose) {', "if (lose) {", "unit_quant_lab.js", "防过拟合不过必须红灯"],
  // 文案（期望快照守）
  ["assets/decision_kernel.js", "今天不追这个高开。", "可以追这个高开。", "unit_expect_snapshot.js", "撤单陷阱的结论文字"],
  // 金库
  ["assets/vault_client.js", "return Boolean(t) && t.account === account && t.epoch === epoch;", "return Boolean(t);", "unit_vault_client.js", "代次围栏：切换用户后在途请求作废"],
  ["assets/vault_client.js", "        lockKnown = true;\n        clearCaches();", "        lockKnown = true;", "unit_vault_client.js", "401 必须清本机账本缓存"],
  ["assets/vault_client.js", "      epoch += 1;\n      storage.set(ACCOUNT_KEY, next);", "      storage.set(ACCOUNT_KEY, next);", "unit_vault_client.js", "切换用户代次 +1"],
  ["assets/vault_client.js", "if (res.ok && (storage.get(PIN_KEY) || \"\") === pin) setStatus(", "if (res.ok) setStatus(", "unit_vault_client.js", "锁定后才回来的旧请求不能把状态改回已解锁"],
  // Worker（测试读 _worker.js）
  ["_worker.js", "if (existing && baseRev !== null && baseRev < prevRev) {", "if (false) {", "unit_worker_v410.js", "baseRev 落后 → 412"],
  ["_worker.js", "if (clean.holdings.length === 0 && existingHoldings.length > 0 && body.confirmEmpty !== true) {", "if (false) {", "unit_worker_v410.js", "防空覆盖 → 409"],
  ["_worker.js", 'if (!safeEqual(got, env.ADMIN_PIN)) return jsonResponse({ ok: false, error: "pin_invalid", vaultLock: true }, 401);', "", "unit_worker_vault.js", "口令不对 → 401"],
  ["_worker.js", "const baseRev = Number.isFinite(body.baseRev) ? body.baseRev : Number.isFinite(body.expectedRev) ? body.expectedRev : null;", "const baseRev = Number.isFinite(body.baseRev) ? body.baseRev : null;", "unit_worker_v410.js", "expectedRev 兼容别名"],
  ["_worker.js", 'if (/^\\d{8}$/.test(answeredFor) && answeredFor !== dateStr.replace(/-/g, "")) return [];', "", "unit_worker_pulse.js", "东财答的是别的日期 → 不归到所问的日期"],
  ["_worker.js", "if (session && !session.degraded && !session.empty && poolPrint(session.zt) === poolPrint(zt)) {", "if (false) {", "unit_worker_pulse.js", "开盘前回声名单 → 不当作今天的涨停池"],
  ["_worker.js", "if (body.archived !== undefined && !creating) user.archived = Boolean(body.archived);", "", "unit_worker_vault.js", "收起用户 → 目录里的标记要落盘"],
  // V10.2：两行签名、自建因子工坊、净值坐标、离岸人民币昨收
  [K, "var SIGN = { BUDGET_PCT: 7,", "var SIGN = { BUDGET_PCT: 70,", "unit_signature.js", "追高预算：买入价到底线超过 7% 必须报超预算"],
  ["assets/factor_forge.js", "EMBARGO: 11, IS_SHARE", "EMBARGO: 5, IS_SHARE", "unit_factor_forge.js", "自建因子体检：样本内外之间空出 11 个交易日禁运"],
  ["assets/factor_forge.js", 'if (!NAMES[t.v]) return bad("不认识的名字「"', 'if (false) return bad("不认识的名字「"', "unit_factor_forge.js", "公式白名单：不在名单里的名字必须拒收"],
  ["assets/backtest_view.js", "var base = firsts[Math.floor(firsts.length / 2)] > 10 ? 100 : 1;", "var base = 1;", "unit_signature.js", "净值曲线：100 基准要按 100 归一"],
  ["_worker.js", "if (prev === null && ts.length === 1 && bars.length === 1 && typeof ym.chartPreviousClose", "if (prev === null && typeof ym.chartPreviousClose", "unit_worker_v102.js", "只回一根日线时才采用 chartPreviousClose 当昨收（USDCNH）"],
  // 防空真门禁自己
  ["tests/assertion_floor.json", '"unit_statechart.js": 11', '"unit_statechart.js": 12', "run_all.js --only unit_statechart.js", "断言数低于登记下限必须失败"],
  // V10.3 · 云端静默模拟盘：零未来函数、T+1、摩擦成本
  ["assets/paper_sim.js", "var late = !(num(o.lockedAtMs) !== null && o.lockedAtMs < openMs(D));", "var late = false;", "unit_paper_sim.js", "锁单晚于成交日 09:15 的委托必须作废（不补做事后成交）"],
  ["assets/paper_sim.js", "if (!(pos.buyDate < D)) return void carry.push(o);", "", "unit_paper_sim.js", "T+1：当天买的当天不能卖"],
  ["assets/paper_sim.js", "SIDE_COST: 0.0015,", "SIDE_COST: 0.0005,", "unit_paper_sim.js", "买卖各扣 0.15%（来回 0.30%）"],
  ["assets/paper_sim.js", 'if (strict && dec.zone !== "DIP_BUY") return void notes.unconfirmed++;', "", "unit_paper_sim.js", "开关打开时图表没亮买入，模拟盘不许买"],
  ["assets/paper_sim.js", "confirmRightSide: req.confirmRightSide !== false,", "confirmRightSide: req.confirmRightSide === true,", "unit_paper_sim.js", "右侧确认开关默认开启"],
  ["assets/paper_sim.js", "var strict = slot.confirmRightSide === true;", "var strict = slot.confirmRightSide !== false;", "unit_paper_sim.js", "没有开关字段的旧槽位保留原口径"],
  // V10.3 · 隔夜科技重挫、7% 保守预留、池外持仓的前复权兜底
  [K, "var SEVERE = { SOX: -2.5,", "var SEVERE = { SOX: -9.5,", "unit_v103_fixes.js", "费城半导体 ≤ −2.5% 单独就触发高危档"],
  [K, "var RESERVE = { PCT: 7 };", "var RESERVE = { PCT: 0 };", "unit_v103_fixes.js", "价位未核验的持仓按 7% 保守预留"],
  ["_worker.js", 'if (adjMode === "qfq" && bars.length === 0) {', "if (false) {", "unit_v103_fixes.js", "腾讯两个域名都没给前复权时，先用 KV 前复权归档，新浪排在它后面"],
  // V10.4 · 买入区三处缺陷：假趋势、文案与代码不一致、大盘闸门
  ["assets/swing_quant_engine.js", "var trendKnown = !frozen || bars.length >= 50;", "var trendKnown = true;", "unit_v104_kernel.js", "日线不足 50 根算不出 MA50，不许亮买入"],
  ["assets/swing_quant_engine.js", "? Number(cfm.v) <= volAvg20 : null;", "? true : null;", "unit_v104_kernel.js", "买入日必须缩量（不高于前 20 日均量）"],
  ["assets/swing_quant_engine.js", "? Number(cfm.c) > Number(cfm.o) && Number(cfm.c) >= Number(cfmPrev.c) : null;", "? true : null;", "unit_v104_kernel.js", "买入日必须收阳且不低于前收"],
  ["assets/swing_quant_engine.js", "market = marketClose >= marketMa20 ? 'OK' : 'HEADWIND';", "market = 'OK';", "unit_v104_kernel.js", "指数收在 20 日均线下方不许亮买入"],
  ["assets/swing_quant_engine.js", "if (market === 'UNKNOWN') missing.push('大盘未核验');", "", "unit_v104_kernel.js", "缺指数不能开仓"],
  [K, "u < end + (open ? 1 : 0)", "u <= end", "unit_decision_books.js", "清仓后不观察当日高低"],
  [K, "var count = closedTrades.length,", "var count = trades.length,", "unit_decision_books.js", "未平仓不进胜率"],
  [K, "delete clean.buyLow;", "", "unit_decision_books.js", "展示层不能泄露被否决的买入带"],
  ["scripts/resonance.js", "amount>=5e8", "amount>=5e7", "unit_resonance.js", "板块研究的成交门槛"],
  ["scripts/resonance.js", "hi60 / lo60 >= 1.85", "false", "unit_resonance.js", "60日爆炒退潮反抽妖股必须阻断"],
  ["scripts/resonance.js", "d.state === \"FAIL\"", "false", "unit_resonance.js", "六维排雷红线失败必须否决盘面共振"],
  // 个人持仓守卫
  ["_worker.js", "holdings: [],\nstars: [],\nelderMode: false", 'holdings: [{ code: "600000", shares: 100, cost: 10 }],\nstars: [],\nelderMode: false', "unit_no_personal_data.js", "默认账本模板必须是空持仓"],
  // V11 · 免盯盘家庭双层风控、<=8行简报硬上限与无参拥挤度空态
  ["assets/swing_quant_engine.js", "var COOLDOWN_BARS = 10;", "var COOLDOWN_BARS = 0;", "unit_v11_family_refactor.js", "退场后 10 个交易日冷静期防隔天反手打脸"],
  ["assets/family_kernel_ext.js", "lines = lines.slice(0, 8).map(familySanitizeZh);", "lines = lines.slice(0, 20);", "unit_v11_family_refactor.js", "家庭简报必须硬锁 <= 8 行且清洗全部英文缩写"],
  ["_worker.js", 'mode: "summary",', 'mode: "broken",', "unit_v11_family_refactor.js", "/api/boards/crowding 无参返回 200 结构化名录空态"],
];
const report = [];
let survived = 0;
const dirty = execSync("git status --porcelain -- " + Array.from(new Set(M.map((m) => m[0]))).join(" "), { cwd: ROOT, encoding: "utf8" }).trim();
if (dirty && !process.argv.includes("--force")) {
  console.error("这些文件有未提交的改动，先提交或贮藏再跑探针：\n" + dirty);
  process.exit(2);
}
for (const [file, find, replace, test, why] of M) {
  const abs = path.join(ROOT, file);
  const orig = fs.readFileSync(abs, "utf8");
  const hits = orig.split(find).length - 1;
  let verdict;
  if (hits !== 1) verdict = "SKIPPED（源码里找到 " + hits + " 处，探针需要恰好 1 处）";
  else {
    try {
      fs.writeFileSync(abs, orig.replace(find, replace));
      const [script, ...args] = test.split(" ");
      const r = spawnSync(process.execPath, [path.join(ROOT, "tests", script), ...args], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      verdict = r.status !== 0 ? "KILLED" : "SURVIVED";
    } finally {
      fs.writeFileSync(abs, orig);
    }
  }
  if (verdict !== "KILLED") survived++;
  const line = verdict.padEnd(9) + " " + test.padEnd(40) + " " + why;
  report.push(line);
  console.log(line);
}
const summary = "\n" + (M.length - survived) + " / " + M.length + " 个变异被对应套件拦下" + (survived ? "；" + survived + " 个没有被拦下（空真或探针失配）" : "，0 个漏网");
console.log(summary);
if (process.argv.includes("--report")) {
  const dir = path.join(ROOT, "docs/v10/evidence");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "mutation_probe.txt"), "防空真探针（node scripts/mutation_probe.js --report）\n每行：结果 · 负责拦截的套件 · 被改坏的规则\n\n" + report.join("\n") + "\n" + summary + "\n");
}
process.exit(survived ? 1 : 0);
