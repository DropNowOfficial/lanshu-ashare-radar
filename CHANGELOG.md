# CHANGELOG

## v3.2.0 (2026-12-08)
- **1s 极速单飞实时行情引擎**：`#pollRateSelect` 默认升级为 `1s 极速 (1000ms)`；新增 `createSingleFlightQuoteScheduler` 单飞互斥调度器、`shouldAcceptQuote` 时间戳/成交量单调防倒退守卫、`Promise.all` 双分片并行拉取、同源 `/api/quotes` 边缘 GBK->UTF-8 极速通道（静态站 404 自动 60s 熔断）、后台标签页 `10s` 节流与连续超时 `1s->3s->5s->10s` 阶梯退避。
- **1Hz 输入焦点保护与 `350ms` 跳价微闪**：重构 `A(liveTickOnly)` 局部热更新路径，编辑持仓股数、成本、模拟撮合抽屉或对账框时绝不重建表格 `innerHTML`。
- **29 轮历史对话遗产任务全量补齐**：
  - 右栏 `#kvSnapshot` 补齐东财标准 12 项快照（`今开/昨收/最高/最低/总手/金额/外盘/内盘/换手/量比/均价/振幅`）+ 量化摘要条；盘前或无实时 L1 严禁以现价伪造均价，真实外内盘为 `0` 如实显示 `0`。
  - 新增 `fetchRecentTicksTencent` + `synthesizeIncrementalTick`（1s 增量逐笔合成，`≥20万` 大单高亮），离线严格留白。
  - 图表补齐 `Wilder RSI(6, 12, 14, 24)` 四线、`VOL MA5/MA10` 均量折线及副图左轴第 4 枚十字光标胶囊。
  - 长辈关怀版补齐 5 枚免打字防雷芯片、核验结果语音朗读按钮及动态持仓语音简报；持仓设置抽屉新增 JSON/CSV 对账导出与校准导入。
- **全渠道零 GitHub 回源边缘部署**：新增统一 `_worker.js` / `worker.js` 同时驱动 Cloudflare Pages 与 Cloudflare Workers Static Assets，双向兼容 `acct:<account>` KV 3 笔碎单账本；累计通过 `13,933 / 13,933` 项自动化断言。

## v3.1.0 (2026-12-08)
- 新增 `assets/ashare_ledger.js` `BigInt` 整数分双口径（摊薄/移动加权）分笔成本账本、A 股全板块撮合规则校验与长辈版整页顺滑滚动解锁（`10,036` 项断言通过）。

## v3.0.0 (2026-12-08)
- 升级因果快讯隔离引擎、法定监管状态三分法注册表、代码×简称防撞强校验与 Wilder RMA RSI 精确预热（`4,841` 项断言通过）。
