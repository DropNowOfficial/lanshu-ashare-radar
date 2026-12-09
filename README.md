# 澜枢 · A股全市场波段实时盯盘终端 (LanShu A-Share Swing Radar) `v3.4.0`

面向 A 股右侧波段交易的零未来函数实时盯盘与分笔成本账本终端，覆盖 30 个申万一级行业 57 只代表标的，支持专业盯盘版与长辈关怀大字版一键切换。

## 在线访问地址
- **Cloudflare Pages 主站（大陆边缘直连 + KV 云同步）**：https://lanshu-ashare-radar.pages.dev/
- **Cloudflare Worker 边缘镜像与行情/持仓 API**：https://lanshu-ashare-radar.alainakyol468.workers.dev/
- **GitHub Pages 静态镜像**：https://dropnowofficial.github.io/lanshu-ashare-radar/

## v3.4.0 核心特性
1. **收束单一主轴波段体系 + 整手成数买卖提醒 (`assets/swing_quant_engine.js`)**：统一收束为「20日趋势箱体 + ATR14 波动包络状态机」，消除追突破与买回踩左右互搏；针对记忆持仓按 100 股整手实时计算低吸加仓、上沿分批减仓（如许继电气 `26.51~26.85元` 减 100 股/3 成）及冲高单边回落防守点位（如金螳螂守 `4.39元` 不盲补、弱反抽 `4.53~4.62元` 减 700 股/4 成）。
2. **A股板块题材共振雷达 (`viewThemes`)**：覆盖华为芯片/国产 GPU 显卡替代（海光信息、寒武纪、中科曙光、澜起科技）、鸿蒙 PC/国产软件替代 Windows（金山办公、中国软件、科大讯飞）及“字辈/高辨识度”抱团波段甄别，区分题材风口回踩买点与高乖离/监管函陷阱。
3. **透明公式中美官方情绪仪 + 开源量化因子与历史相似 K 线实验室 (`viewQuantLab`)**：100% 公开 A 股交易所四维情绪公式并接入美股三大权威情绪指标（CNN Fear & Greed、AAII 多空调查、Cboe PCR & NAAIM）；内置因果稳健 Z-Score K-NN 历史相似形态检索（11 日禁运、T+1 锁仓、0.30% 摩擦扣除）、GitHub 8 大开源因子（Microsoft Qlib `Alpha158` / WorldQuant `Alpha101 #54` / `TA`）组合捕捉器及三道防过拟合红绿灯。
4. **1s（1000ms）极速单飞实时刷新与东财级盘口/竞价/四档大单**：默认开启 `1s 极速` 单飞轮询，支持早尾盘集合竞价（含 09:19:50 诱多撤单预警）、盘后固定价格交易及四档大单统计（无真实逐笔严格置空 `--`）。
5. **双主题无缝适配、100% 缩放丝滑滚动与全高拖拽分栏**：完整适配「典藏纸本」与「夜读墨本」，支持左栏、右栏全高拖拽与底部信号栏高度拖拽（双击复位），`worker.js` 与 `_worker.js` 字节级 100% 一致。
6. **BigInt 整数分双口径账本与老股民极简适老版（`/#/elder`）**：预置 `金螳螂 (002081)` 与 `许继电气 (000400)` 3笔碎单含底佣账本；适老版按“持仓整手点位提醒 → 外盘防坑 → 硬核大事 → 5枚免打字防雷芯片”清晰排布。

## 自动化验证
```bash
node tests/stress_test_v330.js && node tests/stress_test_v340.js
# 30,833 / 30,833 combined v3.0-v3.4 assertions passed (100.00%)
```
