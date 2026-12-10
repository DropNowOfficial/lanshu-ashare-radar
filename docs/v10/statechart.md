# 观潮 V10 · 持仓与事件状态图

> 本文件由 `node scripts/gen_statechart.js --write` 从 `assets/decision_kernel.js` 的 `core.LIFECYCLE` 转移表生成，不要手改。
> 改转移表或相关代码 → 重新生成 → `tests/unit_lifecycle_playbook.js` 与 `tests/unit_statechart.js` 核对逐字一致。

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

## 3. 集合竞价时钟（全站一台，按北京时间）

把一个交易日按秒喂给 `core.auctionClock`，记下阶段每一次变化的时刻生成；边上的时间就是切换的那一秒。时钟只认钟点，不认节假日：休市日由行情日期对不上来识别（页面写“非竞价时段 · 最近快照截至 …”）。

```mermaid
stateDiagram-v2
    direction LR
    [*] --> PRE: 00:00:00
    state "PRE · 盘前 · 09:15 开始竞价" as PRE
    state "OPEN_CANCEL · 开盘集合竞价 · 可撤单" as OPEN_CANCEL
    state "OPEN_LOCKED · 开盘集合竞价 · 不可撤单" as OPEN_LOCKED
    state "OPEN_MATCH · 开盘价已撮合 · 09:30 开盘" as OPEN_MATCH
    state "AM · 上午连续竞价" as AM
    state "LUNCH · 午间休市" as LUNCH
    state "PM · 下午连续竞价" as PM
    state "CLOSE_CALL · 收盘集合竞价 · 不可撤单" as CLOSE_CALL
    state "CLOSED_GAP · 已收盘" as CLOSED_GAP
    state "AFTER_FIXED · 盘后固定价格交易（科创板 / 创业板）" as AFTER_FIXED
    state "CLOSED · 已收盘" as CLOSED
    PRE --> OPEN_CANCEL: 09:15:00
    OPEN_CANCEL --> OPEN_LOCKED: 09:20:00
    OPEN_LOCKED --> OPEN_MATCH: 09:25:00
    OPEN_MATCH --> AM: 09:30:00
    AM --> LUNCH: 11:30:00
    LUNCH --> PM: 13:00:00
    PM --> CLOSE_CALL: 14:57:00
    CLOSE_CALL --> CLOSED_GAP: 15:00:00
    CLOSED_GAP --> AFTER_FIXED: 15:05:00
    AFTER_FIXED --> CLOSED: 15:30:00
    note right of OPEN_CANCEL: 挂单可撤 · 虚拟价不算数
    note right of OPEN_LOCKED: 挂单不可撤 · 虚拟价是真的
    note right of CLOSE_CALL: 挂单不可撤 · 虚拟价是真的
```

| 阶段 | 页面上叫什么 | 这时候挂单 |
| --- | --- | --- |
| PRE | 盘前 · 09:15 开始竞价 | — |
| OPEN_CANCEL | 开盘集合竞价 · 可撤单 | 可以撤，虚拟价不算数 |
| OPEN_LOCKED | 开盘集合竞价 · 不可撤单 | 撤不掉，虚拟价是真的 |
| OPEN_MATCH | 开盘价已撮合 · 09:30 开盘 | — |
| AM | 上午连续竞价 | — |
| LUNCH | 午间休市 | — |
| PM | 下午连续竞价 | — |
| CLOSE_CALL | 收盘集合竞价 · 不可撤单 | 撤不掉，虚拟价是真的 |
| CLOSED_GAP | 已收盘 | — |
| AFTER_FIXED | 盘后固定价格交易（科创板 / 创业板） | — |
| CLOSED | 已收盘 | — |

## 4. 多用户金库口令锁（每台设备一台）

用假的服务器和假的本地存储驱动真的 `assets/vault_client.js`，记下 `status` 实际发生的每一次变化生成。图里没有的转移，代码没有走出来过。

```mermaid
stateDiagram-v2
    direction LR
    [*] --> OPEN
    state "OPEN · 站点没设口令：谁都能读写" as OPEN
    state "LOCKED · 已上锁：不读不写，本机缓存已清" as LOCKED
    state "UNLOCKING · 正在向服务器核对口令" as UNLOCKING
    state "UNLOCKED · 口令有效：可读可写" as UNLOCKED
    OPEN --> UNLOCKING: 输入口令
    UNLOCKING --> OPEN: 服务器没设口令
    OPEN --> LOCKED: 读账本被拒（401）
    LOCKED --> UNLOCKING: 输入口令
    UNLOCKING --> LOCKED: 口令不对，或服务器没连上
    UNLOCKING --> UNLOCKED: 口令正确
    UNLOCKED --> LOCKED: 点“锁定这台设备”
    UNLOCKED --> LOCKED: 读账本被拒（401）
    note right of LOCKED: 401 → 清本机账本缓存和口令 · 切换用户时代次 +1，在途请求作废
```

- **LOCKED**：收到 401 的那一刻，本机的账本缓存和存着的口令一起清掉；不读、不写。
- **切换用户**不改变锁的状态，但请求代次（epoch）加一：切换前发出去、切换后才回来的请求一律作废，不会把甲的持仓写进乙的键。
- 没有 LOCKED → UNLOCKED 的直达边：口令必须先经服务器核对（UNLOCKING）。
