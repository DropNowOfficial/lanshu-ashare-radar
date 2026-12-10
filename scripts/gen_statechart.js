#!/usr/bin/env node
"use strict";
/* 从决策内核的生命周期转移表生成 Mermaid 状态图；竞价时钟和多用户金库口令锁的图是把真代码跑一遍、记下它实际走过的转移生成的。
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
/* 竞价时钟：把一个交易日按秒走一遍 core.auctionClock，记下每一次阶段变化的时刻 */
function clockWalk() {
  const base = Date.parse("2026-12-11T00:00:00+08:00");
  const phases = [];
  const edges = [];
  let prev = null;
  for (let sec = 0; sec < 86400; sec++) {
    const c = K.core.auctionClock(base + sec * 1000);
    if (prev && c.phase === prev.phase) continue;
    if (prev) edges.push({ from: prev.phase, to: c.phase, at: c.hms });
    if (!phases.some((x) => x.key === c.phase)) phases.push({ key: c.phase, label: c.label, auction: c.isAuction, cancelable: c.cancelable, note: c.note });
    prev = c;
  }
  return { phases, edges, first: phases[0].key };
}
function clockMermaid() {
  const w = clockWalk();
  const out = ["stateDiagram-v2", "    direction LR", "    [*] --> " + w.first + ": 00:00:00"];
  w.phases.forEach((x) => out.push('    state "' + x.key + " · " + x.label + '" as ' + x.key));
  w.edges.forEach((e) => out.push("    " + e.from + " --> " + e.to + ": " + e.at));
  w.phases.filter((x) => x.auction).forEach((x) => out.push("    note right of " + x.key + ": " + (x.cancelable ? "挂单可撤 · 虚拟价不算数" : "挂单不可撤 · 虚拟价是真的")));
  return out.join("\n");
}
/* 金库口令锁：用假的服务器和假的本地存储驱动真的 vault_client，记下 status 实际发生的每一次变化 */
async function vaultWalk() {
  const LG = require(path.join(__dirname, "../assets/ashare_ledger.js"));
  const V = require(path.join(__dirname, "../assets/vault_client.js"));
  const edges = [];
  const seen = {};
  const scenario = async (name, serverPin, startPin, steps) => {
    const m = new Map(startPin ? [[V.PIN_KEY, startPin]] : []);
    const storage = { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => void m.set(k, String(v)), remove: (k) => void m.delete(k), keys: () => Array.from(m.keys()) };
    const srv = { pin: serverPin, down: false };
    const fetchImpl = async (url, init) => {
      if (srv.down) throw new Error("network");
      const pin = (init && init.headers && init.headers["X-GuanChao-Pin"]) || "";
      const res = (status, body) => ({ ok: status < 300, status, json: async () => body });
      if (srv.pin && pin !== srv.pin) return res(401, { ok: false, error: pin ? "pin_invalid" : "pin_required", vaultLock: true });
      return res(200, { ok: true, rev: 1, vaultLock: !!srv.pin, users: [], account: "demo", holdings: [], stars: [] });
    };
    const v = V.create({ fetch: fetchImpl, storage, ledger: LG, location: { protocol: "http:", host: "127.0.0.1:8788", origin: "http://127.0.0.1:8788" } });
    let last = v.status();
    let event = "";
    v.onChange((snap) => {
      if (snap.status === last) return;
      const k = last + ">" + event + ">" + snap.status;
      if (!seen[k]) (seen[k] = 1), edges.push({ from: last, event, to: snap.status, scenario: name });
      last = snap.status;
    });
    for (const [label, fn] of steps) {
      event = label;
      await fn(v, srv);
    }
  };
  const read = (v) => v.listUsers({ interactive: false });
  await scenario("没设口令的站点", "", "", [["读账本成功（服务器没设口令）", read], ["输入口令（服务器没设口令）", (v) => v.unlock("246810")]]);
  await scenario("设了口令、这台设备没存口令", "246810", "", [["读账本被拒（401）", read], ["输入口令", (v) => v.unlock("135790")], ["输入口令", (v) => v.unlock("246810")], ["点“锁定这台设备”", (v) => v.lockDevice()], ["输入口令", (v) => v.unlock("246810")], ["读账本被拒（401）", (v, srv) => ((srv.pin = "999999"), read(v))]]);
  await scenario("设了口令、这台设备存着口令", "246810", "246810", [["读账本成功（口令有效）", read], ["读账本被拒（401）", (v, srv) => ((srv.pin = "999999"), read(v))], ["输入口令", (v, srv) => ((srv.down = true), v.unlock("999999"))]]);
  const label = (e) => (e.to === "UNLOCKING" ? "输入口令" : e.from === "UNLOCKING" ? (e.to === "LOCKED" ? "口令不对，或服务器没连上" : e.to === "UNLOCKED" ? "口令正确" : "服务器没设口令") : e.event);
  const uniq = {};
  return edges.map((e) => ({ from: e.from, to: e.to, event: label(e) })).filter((e) => !uniq[e.from + e.event + e.to] && (uniq[e.from + e.event + e.to] = 1));
}
const VAULT_LABELS = { OPEN: "站点没设口令：谁都能读写", LOCKED: "已上锁：不读不写，本机缓存已清", UNLOCKING: "正在向服务器核对口令", UNLOCKED: "口令有效：可读可写" };
async function vaultMermaid() {
  const edges = await vaultWalk();
  const out = ["stateDiagram-v2", "    direction LR", "    [*] --> OPEN"];
  Object.keys(VAULT_LABELS).forEach((k) => out.push('    state "' + k + " · " + VAULT_LABELS[k] + '" as ' + k));
  edges.forEach((e) => out.push("    " + e.from + " --> " + e.to + ": " + e.event));
  out.push("    note right of LOCKED: 401 → 清本机账本缓存和口令 · 切换用户时代次 +1，在途请求作废");
  return out.join("\n");
}
function doc(vaultChart) {
  const rows = T.transitions.map((t) => "| " + t.from + " | " + t.event + "（" + T.events[t.event] + "） | " + (t.guard || "—") + " | " + t.to + " |").join("\n");
  const legal = {};
  T.transitions.forEach((t) => (legal[t.from + ">" + t.event] = 1));
  const illegal = [];
  T.states.forEach((s) => Object.keys(T.events).forEach((e) => !legal[s + ">" + e] && illegal.push(s + " --" + e + "-->")));
  return [
    "# 观潮 V10 · 持仓与事件状态图",
    "",
    "> 本文件由 `node scripts/gen_statechart.js --write` 从 `assets/decision_kernel.js` 的 `core.LIFECYCLE` 转移表生成，不要手改。",
    "> 改转移表或相关代码 → 重新生成 → `tests/unit_lifecycle_playbook.js` 与 `tests/unit_statechart.js` 核对逐字一致。",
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
    "## 3. 集合竞价时钟（全站一台，按北京时间）",
    "",
    "把一个交易日按秒喂给 `core.auctionClock`，记下阶段每一次变化的时刻生成；边上的时间就是切换的那一秒。时钟只认钟点，不认节假日：休市日由行情日期对不上来识别（页面写“非竞价时段 · 最近快照截至 …”）。",
    "",
    "```mermaid",
    clockMermaid(),
    "```",
    "",
    "| 阶段 | 页面上叫什么 | 这时候挂单 |",
    "| --- | --- | --- |",
    clockWalk().phases.map((x) => "| " + x.key + " | " + x.label + " | " + (x.auction ? (x.cancelable ? "可以撤，虚拟价不算数" : "撤不掉，虚拟价是真的") : "—") + " |").join("\n"),
    "",
    "## 4. 多用户金库口令锁（每台设备一台）",
    "",
    "用假的服务器和假的本地存储驱动真的 `assets/vault_client.js`，记下 `status` 实际发生的每一次变化生成。图里没有的转移，代码没有走出来过。",
    "",
    "```mermaid",
    vaultChart,
    "```",
    "",
    "- **LOCKED**：收到 401 的那一刻，本机的账本缓存和存着的口令一起清掉；不读、不写。",
    "- **切换用户**不改变锁的状态，但请求代次（epoch）加一：切换前发出去、切换后才回来的请求一律作废，不会把甲的持仓写进乙的键。",
    "- 没有 LOCKED → UNLOCKED 的直达边：口令必须先经服务器核对（UNLOCKING）。",
    "",
  ].join("\n");
}
module.exports = { mermaid, sessionMermaid, clockWalk, clockMermaid, vaultWalk, vaultMermaid, doc };
if (require.main === module) {
  vaultMermaid().then((chart) => {
    if (process.argv.includes("--write")) {
      fs.writeFileSync(path.join(__dirname, "../docs/v10/statechart.md"), doc(chart));
      console.log("docs/v10/statechart.md 已生成");
    } else console.log(doc(chart));
  });
}
