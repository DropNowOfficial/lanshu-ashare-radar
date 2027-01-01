# 观潮 · 改代码前先看这一页

规则只有一个出处：`assets/decision_kernel.js` 调 `assets/swing_quant_engine.js`。页面、Worker、回放、条件单都读它，别处不许重算价位。

## 模块与行号
- `assets/swing_quant_engine.js`：`computeUnifiedSwingPlan` 357；波段止损 `riskR` 428；回踩确认 `dipCheck` 497；`STOP_BREACH` 562；`DIP_WATCH` 586；`calcAtr14At` 93。
- `assets/decision_kernel.js`：`closedBars` 69；`riskAudit` 219；`applyBuyLock` 620；`presentation` 866；`playbook` 903；`decide` 2267；`signature` 2426；`replaySwing` 2521；页面适配 `marketBarsOfPage` 2810 起。
- `assets/conditional_order_planner.js`：`dipStateReason` 858；`STATE_TO_SIGNAL` 1370。
- `assets/ashare_ledger.js`：费用 `calcAshareFeesCents` 135。
- `index.html`：收起的「高级风控工具箱」`#v10Toolbox` 564。
- `worker.js` 与 `_worker.js`：由 `scripts/sync_worker.js` 生成，必须逐字节相同，不手改。
- `quant_py/`：Python 研究目录，只读 `quant_py/data/snapshot.json`；说明在 `quant_py/GUIDE.md`。

## 公开版（生产 Pages 项目）
Cloudflare Pages 构建时 `sync_worker.js` 把 `PUBLIC_BUILD` 打开：只读 `worker.js` 里的虚构示例账本，拿不到真实账本 KV 和口令，写入不落库，`docs/`、`tests/`、`quant_py/` 等不上传。别删这个开关；账户截图和真实持仓一律不进仓库。

## 买点三个条件（V10.4）
已收盘日线满 50 根；当天是缩量阳线（量不高于前 20 日均量、收盘高于开盘且不低于昨收）；大盘指数不在自己的 20 日均线下方。
落在买入区但没凑齐 → `DIP_WATCH`，只观察不买。指数缺失或末日不同步也只观察。止损只看收盘价。
页面只读 `presentation`，开仓区和数量仅在 `entryAllowed` 时存在。回放分成交、平仓、持仓估值三本账。

## 本地检查
```
node scripts/sync_worker.js            # 改了被内联的模块后重新生成 Worker
node scripts/sync_worker.js --check
node scripts/export_quant_snapshot.js  # 改了内核后重新导出研究快照
node tests/run_all.js                  # 全部单元套件 + 断言下限
node tests/run_all.js --write-floor    # 断言数变了才用，并在决策日志里写明原因
python3 -m unittest discover -s quant_py/tests
python3 -m quant_py                    # 研究报告
```
变异探针、全矩阵样式审计、Playwright 端到端交给分支上的 CI 跑，本地不必跑。

## 不许做的事
- 不建 README（任何目录）；说明文档叫 GUIDE.md。
- 不提交 package.json、node_modules、个人持仓、部署网址。
- 不为了让数字好看去调止损和买点参数；改规则的条件写在 `quant_py/GUIDE.md`。
