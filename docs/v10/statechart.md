# 观潮 V10 · 持仓与事件状态图

> 本文件由 `node scripts/gen_statechart.js --write` 从 `assets/decision_kernel.js` 的 `core.LIFECYCLE` 转移表生成，不要手改。
> 改转移表 → 重新生成 → `tests/unit_lifecycle_playbook.js` 核对两者逐字一致。

## 1. 持仓生命周期（每只持仓一台状态机）

状态由账本分笔记录回放得出（`core.lifecycle(holding)`）。分笔记录和持仓对不上时不编历史：按 HOLD 处理并标「未核验」。

```mermaid
stateDiagram-v2
    direction LR
    [*] --> FLAT
    state "FLAT · 空仓" as FLAT
    state "ENTRY · 建仓当日 · T+1 未解锁" as ENTRY
    state "HOLD · 持有" as HOLD
    state "TRIMMED · 已减仓" as TRIMMED
    state "RUNNER · 奔跑仓" as RUNNER
    state "EXIT · 已清仓" as EXIT
    FLAT --> ENTRY: BUY 买入
    ENTRY --> ENTRY: BUY 买入
    ENTRY --> HOLD: SETTLE T+1 解锁
    HOLD --> HOLD: BUY 买入
    HOLD --> TRIMMED: TRIM 获利卖出一部分 [累计获利卖出 < 50%]
    HOLD --> RUNNER: TRIM 获利卖出一部分 [累计获利卖出 ≥ 50%]
    HOLD --> HOLD: REDUCE 亏损卖出一部分
    HOLD --> EXIT: CLOSE 全部卖出
    TRIMMED --> TRIMMED: TRIM 获利卖出一部分 [累计获利卖出 < 50%]
    TRIMMED --> RUNNER: TRIM 获利卖出一部分 [累计获利卖出 ≥ 50%]
    TRIMMED --> TRIMMED: REDUCE 亏损卖出一部分
    TRIMMED --> HOLD: BUY 买入
    TRIMMED --> EXIT: CLOSE 全部卖出
    RUNNER --> RUNNER: TRIM 获利卖出一部分
    RUNNER --> RUNNER: REDUCE 亏损卖出一部分
    RUNNER --> HOLD: BUY 买入
    RUNNER --> EXIT: CLOSE 全部卖出
    EXIT --> ENTRY: BUY 买入
    EXIT --> FLAT: RESET 开始新一轮
```

| 当前状态 | 事件 | 条件 | 下一状态 |
| --- | --- | --- | --- |
| FLAT | BUY（买入） | — | ENTRY |
| ENTRY | BUY（买入） | — | ENTRY |
| ENTRY | SETTLE（T+1 解锁） | — | HOLD |
| HOLD | BUY（买入） | — | HOLD |
| HOLD | TRIM（获利卖出一部分） | 累计获利卖出 < 50% | TRIMMED |
| HOLD | TRIM（获利卖出一部分） | 累计获利卖出 ≥ 50% | RUNNER |
| HOLD | REDUCE（亏损卖出一部分） | — | HOLD |
| HOLD | CLOSE（全部卖出） | — | EXIT |
| TRIMMED | TRIM（获利卖出一部分） | 累计获利卖出 < 50% | TRIMMED |
| TRIMMED | TRIM（获利卖出一部分） | 累计获利卖出 ≥ 50% | RUNNER |
| TRIMMED | REDUCE（亏损卖出一部分） | — | TRIMMED |
| TRIMMED | BUY（买入） | — | HOLD |
| TRIMMED | CLOSE（全部卖出） | — | EXIT |
| RUNNER | TRIM（获利卖出一部分） | — | RUNNER |
| RUNNER | REDUCE（亏损卖出一部分） | — | RUNNER |
| RUNNER | BUY（买入） | — | HOLD |
| RUNNER | CLOSE（全部卖出） | — | EXIT |
| EXIT | BUY（买入） | — | ENTRY |
| EXIT | RESET（开始新一轮） | — | FLAT |

表里没有的转移一律抛错（`core.lifecycleNext`）。共 19 种非法组合，例如：

- `FLAT --SETTLE-->`
- `FLAT --TRIM-->`
- `FLAT --REDUCE-->`
- `FLAT --CLOSE-->`
- `FLAT --RESET-->`
- `ENTRY --TRIM-->`
- `ENTRY --REDUCE-->`
- `ENTRY --CLOSE-->`

各状态下方案怎么变：

- **ENTRY**：今天买入的股份明天才能卖，卖出类条件单不生成。
- **HOLD**：止损、买入区、减仓阶梯都按已收盘日线给。
- **TRIMMED**：获利减过仓，剩余部分止损抬到成本；下一档减仓位上移一档。
- **RUNNER**：累计获利卖出 ≥ 50%。不再给固定止盈位，只守一条跟踪线（止损线与 MA10 取高），收盘跌破全部卖出。再买入就回到 HOLD，奔跑仓身份失效。
- **EXIT**：本轮结束；再买入开始新一轮。

## 2. 涨跌停事件（每只股票每个交易日一台状态机）

由行情快照判定（`core.limitEvent`）：现价、最高、涨跌停价、买一卖一。没有逐笔成交，开板次数一律未核验。

```mermaid
stateDiagram-v2
    direction LR
    state "NONE · 没碰板" as NONE
    state "AT_LIMIT · 贴着涨停价，没封死" as AT_LIMIT
    state "SEALED · 封板（卖一为空）" as SEALED
    state "BROKEN · 炸板（最高=涨停，现价在板下）" as BROKEN
    state "UNVERIFIED · 行情没取到" as UNVERIFIED
    [*] --> UNVERIFIED
    UNVERIFIED --> NONE: 取到实时行情
    NONE --> AT_LIMIT: 现价 = 涨停价
    AT_LIMIT --> SEALED: 卖一清空，买一挂在涨停价
    SEALED --> BROKEN: 现价跌回板下
    AT_LIMIT --> BROKEN: 现价跌回板下
    BROKEN --> SEALED: 重新封回（开板次数未核验）
    SEALED --> [*]: 收盘 → 次日剧本的锚（涨停收盘）
    BROKEN --> [*]: 收盘 → 次日剧本的锚（炸板）
    note right of BROKEN: 当日禁买锁 · 不开新仓不加仓
    note right of SEALED: 不追板 · 不挂买单
```

事件怎么作用到持仓状态机：事件**不改变**生命周期状态，也**不改变**任何价位；它只做两件事——

1. 盘中：BROKEN / SEALED / AT_LIMIT 触发当日禁买锁，方案里的买入动作和条件买单被压掉。
2. 收盘后：这一天成为次日 If-Then 剧本的锚（`core.playbook`）。涨停收盘 → 冲高区与守线；炸板 → 以炸板日均价为分水岭。
