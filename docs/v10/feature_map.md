# 观潮 V10.1 功能地图

> 这张表回答三个问题：**这个能力在哪里点得到、谁是它的唯一出处、哪条测试守着它**。
> 每一行的「守门测试」都能被 `node scripts/mutation_probe.js` 或对应套件里的反例弄红，
> 没有一行是「在空数组上恒为真」的检查（见 `tests/assertion_floor.json` 与 `docs/v10/evidence/mutation_probe.txt`）。
> 状态机见 [`statechart.md`](statechart.md)，逐条决定见 [`decision_log.tsv`](decision_log.tsv)。

## 0. 从打开页面到第一件有用的事

| 你想做的事 | 怎么到 | 点几下 |
| --- | --- | --- |
| 看今晚该做什么 | 打开即是「今晚简报」 | 0 |
| 看任意一只股票的图 | 任何页面按 `/`，输代码、名字或拼音，回车 | 1 |
| 换看外婆的账本 | 顶栏用户名 → 选人 | 2 |
| 把今晚的叮嘱发给外婆 | 切到外婆 → 简报或长辈大字版里每张持仓卡上的「复制发微信长辈叮嘱」 | 3 |
| 离开电脑前锁住 | 顶栏用户名 →「锁定这台设备」 | 2 |
| 把不用的用户从列表里拿掉 | 顶栏用户名 →「整理用户列表」→「收起」（账本保留，可放回） | 3 |
| 竞价时盯几只票 | 「外盘与情绪」→ 竞价实战台 → 输代码加入 | 2 |

## 1. 十一个页面

| 页面 | 里面有什么 | 数据从哪来 | 拿不到时显示什么 | 守门测试 |
| --- | --- | --- | --- | --- |
| 今晚简报 `viewBrief` | 美东时间的下一步、每只持仓的「如果…就…」剧本、三个去处 | 决策内核 + 账本 + 已收盘日线 | 少于 21 根已收盘日线 →「未核验」 | `tests/e2e/brief_flow.js`、`tests/unit_tonight_brief.js` |
| 行情图表 `viewChart` | K 线、止损 / 买入区 / 减仓位三条线、6 大宽基指数 | `/api/kline`（腾讯失败改走新浪）、`/api/quotes` | 「实时行情没接上」+ 内置日线截止日 | `tests/e2e/stop_replay.js`（200 次轮询止损不变）、`tests/unit_worker_u2.js` |
| 我的持仓 `viewPortfolio` | 分笔成本、佣金、浮盈、生命周期（含奔跑仓）、条件单、设置抽屉 | Cloudflare KV `acct:<用户>` | 没连上云 → 只读提示，不写入 | `tests/unit_kv_replay.js`、`tests/e2e/ledger_replay.js`、`tests/e2e/vault_flow.js` |
| 风险排雷 `viewRisk` | 六项排雷三态（通过 / 不通过 / 未核验）、双舱风控、危机分诊 | 决策内核 `riskFor`、监管台账、指引台账（每条带来源与日期） | 没有出处的一律「未核验」 | `tests/unit_risk_evidence.js`、`tests/stress_test_v400.js` |
| 板块题材 `viewThemes` | 实时板块涨幅 / 资金、拥挤度（点开才算）、行业 ETF 收敛雷达 | `/api/boards`、`/api/boards/crowding` | 「板块接口没接上 · 未核验」，不放旧榜单 | `tests/e2e/themes_live.js`、`tests/unit_theme_board.js` |
| 外盘与情绪 `viewMacroAuction` | 唯一一个情绪温度、四条传导链、竞价实战台、昨涨停溢价计、龙虎榜 | `/api/market-pulse`、`/api/global`、`/api/deals` | 「非竞价时段 · 最近快照截至 HH:MM:SS」 | `tests/e2e/auction_desk.js`、`tests/unit_auction_desk.js`、`tests/unit_market_page.js`、`tests/unit_worker_pulse.js` |
| 量化因子 `viewQuantLab` | 三步向导：选一只票 → 看五盏灯 → 得到一句大白话结论 | 已收盘日线（页面内计算） | 日线不够 →「数据不够，先不下结论」 | `tests/e2e/quant_lab.js`、`tests/unit_quant_lab.js` |
| 自建因子工坊（量化因子页内 `#gcForge`） | 写公式（白名单语法树，零 eval）→ 试算 → 保存；6 个带讲解的模板；JSON 导入导出；内置 + 模板 + 自建的样本外体检榜（预测准星 / 扣费后真钱 / 近期状态三句话 + 红黄绿灯） | 已收盘日线；自建清单存 `factors:<账户>`（云端）与本机 | 公式过不了白名单 → 写明原因不计算；样本不够或缺列 →「未核验」；云端不通 → 存本机 | `tests/unit_factor_forge.js`、`tests/unit_worker_v102.js`、`tests/e2e/v102_flow.js` |
| 两行决策签名（简报卡片 / 图表右栏 / 全池扫描 / 因子命中行） | 「为什么是现在」（结构 + 追买风险预算）与「哪个价作废」 | `assets/decision_kernel.js` 的同一次决策；取到 `/api/catalyst` 时带消息面逆风 | 价位未核验 → 不写任何价格；快讯没取到 →「消息面未核验」 | `tests/unit_signature.js`、`tests/e2e/v102_flow.js` |
| 快讯研判 `viewNews` | 实时电报 + 对持仓的影响判断 | `/api/flashes` | 「快讯没接上（未核验）。这里不放旧存档」 | `tests/e2e/brief_flow.js`、`tests/stress_test_v300.js` |
| 全池扫描 `viewScreener` | 全池打分、可按生命周期和排雷结果筛 | 内置日线 + 实时行情 | 标注内置日线截止日 | `tests/stress_test_v340.js` |
| 回测 `viewBacktest` | 顶部开关：当前个股历史波段回放（内核规则逐日重放，T+1、来回 0.30%）/ 全池组合总回测（样本内 / 样本外分段）；自适应坐标净值曲线、图例、十字线读数、一分钟看懂 | 已收盘日线（单股）；内置日线（组合） | 少于 41 根已收盘日线 →「未核验」不回放；样本外起点由数据集自己给出 | `tests/unit_signature.js`、`tests/e2e/v102_flow.js`、`tests/stress_test_v340.js` |
| 压力推演 `viewStress` | 历史极端行情回放、价值锚、金字塔协议 | 压力回放引擎 | — | `tests/stress_test_v400.js`、`tests/unit_conditional_order_planner.js` |
| 回踩确认（V10.4） | 个股图表的波段方案、今晚简报、条件单规划、策略回放 | `swing_quant_engine.js` 的 `dipCheck`（缩量阳线、满 50 根日线、大盘不逆风） | `DIP_WATCH` / `DIP_BUY` | `tests/unit_v104_kernel.js`、变异探针 4 条 |
| 高级风控工具箱（V10.4） | 风控页底部默认折叠的抽屉 `#v10Toolbox`：条件单规划表、黑天鹅定性、压力推演入口 | 页面结构，不含计算 | — | `tests/e2e/brief_flow.js`、`tests/e2e/tutorial_targets.js` |
| Python 研究目录（V10.4） | 不在页面上：`python3 -m quant_py` | 内核导出的 `quant_py/data/snapshot.json` | — | `tests/unit_quant_snapshot.js`、`quant_py/tests/test_quant_py.py` |

## 2. 跨页面的能力

| 能力 | 唯一出处 | 不变量 | 守门测试 |
| --- | --- | --- | --- |
| 止损 / 买入区 / 减仓位 / 排雷三态 / 生命周期 | `assets/decision_kernel.js` | 全站只此一处算价位；其他文件只读 | `tests/unit_decision_kernel.js`、`tests/unit_static_guards.js`（禁止别处再算） |
| 多用户金库 | `assets/vault_client.js`（状态机）+ `assets/vault_view.js`（界面）+ `worker.js` `/api/users` | 每个在途请求带代次令牌；切人或锁定后旧请求的结果一律丢弃 | `tests/unit_vault_client.js`、`tests/unit_worker_vault.js`、`tests/e2e/chaos_monkey.js` |
| 口令锁 | 同上 | 锁定后屏幕、本地存储、图表都不留任何持仓代码；错口令清缓存 | `tests/e2e/vault_flow.js`、混沌测试每步检查 |
| 账本并发保护 | `worker.js` `/api/portfolio` | 旧 `baseRev`（或 `expectedRev`）→ 412；空覆盖 → 409，除非 `confirmEmpty` | `tests/unit_worker_v410.js`、`tests/unit_kv_replay.js` |
| 全局搜索 | `/api/search` + `assets/symbol_resolver.js` | 按 `/` 一步到图表；易混代码导入时拦截 | `tests/e2e/brief_flow.js`、`tests/unit_symbol_resolver.js` |
| 长辈版 `#/elder` | `assets/simple_shell.js` | 零英文术语；锁定时也有解锁入口（横幅字号 ≥18px） | `tests/e2e/elder_honesty.js`、`tests/e2e/vault_flow.js` |
| 微信叮嘱卡 | 内核 `elderNote`（文字）+ `assets/brief_view.js`、`assets/terminal_ui.js`（按钮） | 一键复制；价位只取内核的剧本，不出现英文术语 | `tests/unit_elder_note.js`、`tests/e2e/elder_honesty.js` |
| 单文件离线版 | `scripts/build_elder_standalone.js` → `dist/` | 仓库里的成品是空账本；真实持仓只在构建时从本地文件读入 | `tests/unit_elder_standalone.js` |
| 教程 | `assets/spotlight_tutorial.js` | 31 步每一步的目标元素都真实存在且可见 | `tests/e2e/tutorial_targets.js` |
| Worker 双份一致 | `scripts/sync_worker.js` | `worker.js` 与 `_worker.js` 字节一致 | `node scripts/sync_worker.js --check` |
| 公开仓库零个人持仓 | — | 新账本模板一律 `holdings: []`；截图与快照只用合成样本 | `tests/unit_no_personal_data.js`（按形状查；本地可用私有账本做严格比对） |
| 字号与横向溢出 | `assets/*.css` | 22 个状态 × 4 种视口，计算后字号全部 ≥12px，手机不横向滚动 | `tests/e2e/style_audit.js --all --mobile-dark --gate` |

## 3. Worker 接口

| 接口 | 用途 | 来源标注 |
| --- | --- | --- |
| `/api/portfolio` | 读写账本（KV） | `rev`、`updatedAt` |
| `/api/users` | 用户目录、建人改名、口令校验 | — |
| `/api/quotes`、`/api/kline` | 实时行情、日线 | `provider`、`asOf` |
| `/api/search` | 代码 / 名字 / 拼音搜索 | `provider` |
| `/api/boards`、`/api/boards/crowding` | 板块涨幅、资金、拥挤度 | `source`、`asOf` |
| `/api/market-pulse` | 涨跌停家数、炸板、竞价快照 | `source`、`asOf`、时段 |
| `/api/deals` | 龙虎榜 | `source`、`asOf` |
| `/api/global` | 外盘（费城半导体、韩国早盘等） | `source`、`asOf` |
| `/api/flashes` | 快讯 | `provider`、每条时间 |
| `/api/catalyst`、`/api/eod`、`/api/eod/status` | 催化快照、收盘归档 | `asOf` |
| `/api/health` | 健康检查 | — |

## 4. V10.1 删掉了什么

| 删掉的东西 | 行数 | 现在由谁负责 |
| --- | --- | --- |
| `assets/v330_controller.js` | 348 → 0 | 板块题材页直接接实时接口 |
| `assets/guanchao_boards_risk.js` | 559 → 0 | 决策内核 `riskFor` |
| `assets/regime_advisor.js` | 431 → 0 | 只留两条有来源、有日期的事实进指引台账 |
| `assets/v340_controller.js` | 1571 → 964 | 余下部分只做渲染 |
| `assets/macro_auction_engine.js` | 588 → 280 | 情绪温度只剩一个，由实时接口喂 |
| 13 条 12-08 存档快讯 | 移出页面代码 | 只作测试夹具 `tests/fixtures/` |
| 写死的个人持仓种子 | 全部 | Cloudflare KV |

三个点名的旧文件（v330 / v340 / boards_risk）合计 2478 行 → 964 行，删掉 61%；
再算上情绪引擎和大势顾问是 3497 行 → 1244 行，删掉 64%。基线是 `main@f23aee7`。

## 5. 怎么自己验一遍

```bash
node tests/run_all.js
```

```bash
node scripts/sync_worker.js --check
```

```bash
node scripts/mutation_probe.js
```

```bash
node tests/e2e/chaos_monkey.js --seed 20261211
```

```bash
node tests/e2e/style_audit.js --all --mobile-dark --gate
```
