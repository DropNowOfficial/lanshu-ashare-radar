#!/usr/bin/env node
"use strict";
/* 从决策内核的生命周期转移表生成 Mermaid 状态图。
 *   node scripts/gen_statechart.js           打印
 *   node scripts/gen_statechart.js --write   写入 docs/v10/statechart.md
 * 表在 assets/decision_kernel.js（core.LIFECYCLE）；文档不手写，改表后重新生成，tests/unit_lifecycle_playbook.js 会核对两者一致。 */
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../assets/swing_quant_engine.js"));
const K = require(path.join(__dirname, "../assets/decision_kernel.js"));
const T = K.core.LIFECYCLE;

function mermaid() {
  const out = ["stateDiagram-v2", "    direction LR", "    [*] --> FLAT"];
  T.states.forEach((s) => out.push('    state "' + s + " · " + T.labels[s] + '" as ' + s));
  T.transitions.forEach((t) => out.push("    " + t.from + " --> " + t.to + ": " + t.event + " " + T.events[t.event] + (t.guard ? " [" + t.guard + "]" : "")));
  return out.join("\n");
}
function sessionMermaid() {
  return [
    "stateDiagram-v2",
    "    direction LR",
    '    state "NONE · 没碰板" as NONE',
    '    state "AT_LIMIT · 贴着涨停价，没封死" as AT_LIMIT',
    '    state "SEALED · 封板（卖一为空）" as SEALED',
    '    state "BROKEN · 炸板（最高=涨停，现价在板下）" as BROKEN',
    '    state "UNVERIFIED · 行情没取到" as UNVERIFIED',
    "    [*] --> UNVERIFIED",
    "    UNVERIFIED --> NONE: 取到实时行情",
    "    NONE --> AT_LIMIT: 现价 = 涨停价",
    "    AT_LIMIT --> SEALED: 卖一清空，买一挂在涨停价",
    "    SEALED --> BROKEN: 现价跌回板下",
    "    AT_LIMIT --> BROKEN: 现价跌回板下",
    "    BROKEN --> SEALED: 重新封回（开板次数未核验）",
    "    SEALED --> [*]: 收盘 → 次日剧本的锚（涨停收盘）",
    "    BROKEN --> [*]: 收盘 → 次日剧本的锚（炸板）",
    "    note right of BROKEN: 当日禁买锁 · 不开新仓不加仓",
    "    note right of SEALED: 不追板 · 不挂买单",
  ].join("\n");
}
function doc() {
  const rows = T.transitions.map((t) => "| " + t.from + " | " + t.event + "（" + T.events[t.event] + "） | " + (t.guard || "—") + " | " + t.to + " |").join("\n");
  const legal = {};
  T.transitions.forEach((t) => (legal[t.from + ">" + t.event] = 1));
  const illegal = [];
  T.states.forEach((s) => Object.keys(T.events).forEach((e) => !legal[s + ">" + e] && illegal.push(s + " --" + e + "-->")));
  return [
    "# 观潮 V10 · 持仓与事件状态图",
    "",
    "> 本文件由 `node scripts/gen_statechart.js --write` 从 `assets/decision_kernel.js` 的 `core.LIFECYCLE` 转移表生成，不要手改。",
    "> 改转移表 → 重新生成 → `tests/unit_lifecycle_playbook.js` 核对两者逐字一致。",
    "",
    "## 1. 持仓生命周期（每只持仓一台状态机）",
    "",
    "状态由账本分笔记录回放得出（`core.lifecycle(holding)`）。分笔记录和持仓对不上时不编历史：按 HOLD 处理并标「未核验」。",
    "",
    "```mermaid",
    mermaid(),
    "```",
    "",
    "| 当前状态 | 事件 | 条件 | 下一状态 |",
    "| --- | --- | --- | --- |",
    rows,
    "",
    "表里没有的转移一律抛错（`core.lifecycleNext`）。共 " + illegal.length + " 种非法组合，例如：",
    "",
    illegal.slice(0, 8).map((x) => "- `" + x + "`").join("\n"),
    "",
    "各状态下方案怎么变：",
    "",
    "- **ENTRY**：今天买入的股份明天才能卖，卖出类条件单不生成。",
    "- **HOLD**：止损、买入区、减仓阶梯都按已收盘日线给。",
    "- **TRIMMED**：获利减过仓，剩余部分止损抬到成本；下一档减仓位上移一档。",
    "- **RUNNER**：累计获利卖出 ≥ 50%。不再给固定止盈位，只守一条跟踪线（止损线与 MA10 取高），收盘跌破全部卖出。再买入就回到 HOLD，奔跑仓身份失效。",
    "- **EXIT**：本轮结束；再买入开始新一轮。",
    "",
    "## 2. 涨跌停事件（每只股票每个交易日一台状态机）",
    "",
    "由行情快照判定（`core.limitEvent`）：现价、最高、涨跌停价、买一卖一。没有逐笔成交，开板次数一律未核验。",
    "",
    "```mermaid",
    sessionMermaid(),
    "```",
    "",
    "事件怎么作用到持仓状态机：事件**不改变**生命周期状态，也**不改变**任何价位；它只做两件事——",
    "",
    "1. 盘中：BROKEN / SEALED / AT_LIMIT 触发当日禁买锁，方案里的买入动作和条件买单被压掉。",
    "2. 收盘后：这一天成为次日 If-Then 剧本的锚（`core.playbook`）。涨停收盘 → 冲高区与守线；炸板 → 以炸板日均价为分水岭。",
    "",
  ].join("\n");
}
module.exports = { mermaid, sessionMermaid, doc };
if (require.main === module) {
  if (process.argv.includes("--write")) {
    fs.writeFileSync(path.join(__dirname, "../docs/v10/statechart.md"), doc());
    console.log("docs/v10/statechart.md 已生成");
  } else console.log(doc());
}
