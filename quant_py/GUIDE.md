# quant_py 使用说明

这个目录是研究用的，不是页面的一部分：页面和 Worker 不读它，它也不改任何买卖规则。
它只回答一类问题——「这条规则在真实日线上到底表现怎样」——并且每个数字都能用一条命令重新算出来。

## 怎么跑

默认检验需要 Python 3.10 以上，不用装任何库。在仓库根目录：

| 命令 | 回答什么 |
| --- | --- |
| `python3 -m quant_py` | 全部报告（含下方跨牛熊三道门禁裁决） |
| `python3 -m quant_py audit` | 检查当前快照是否跨过「允许改网页内核参数」的三道硬门禁 |
| `python3 -m quant_py stops` | 止损放多宽：同一批买点只换止损，结果怎么变；止损后是反弹还是继续跌 |
| `python3 -m quant_py bakeoff` | 三种买点同台：修之前、修之后、放量突破后的缩量回踩 |
| `python3 -m quant_py fees` | 一两手的小单 5 元底佣有多重；5 万 / 10 万账户按整手回放 |
| `python3 -m quant_py factors` | 三个常见指标的五层收益和 Rank IC（样本内 → 隔离 → 样本外） |
| `python3 -m quant_py teach` | 五节课和术语对照；`teach 2` 只看第 2 课 |
| `python3 -m quant_py fetch --start 2018-01-01` | 在本机用免费 `baostock` 拉取全市场多年含退市股前复权日线并由 Node 内核打标 |
| `python3 -m quant_py fetch --csv-dir <目录>` | 从本地 CSV 目录（含 `sh000001.csv` 与各股日线）生成内核打标快照 |
| `python3 -m quant_py audit --snap quant_py/data/local_corpus.json` | 对本地全市场多年快照执行三道跨牛熊门禁检验（其余子命令同样支持 `--snap`） |
| `python3 -m unittest discover -s quant_py/tests` | 自检（纯标准库，CI 必跑） |

## 数据从哪来

1. **仓库内置小快照（`data/snapshot.json`）**：由 `node scripts/export_quant_snapshot.js` 生成，含 60 个内置日线序列与内核逐日信号。内核一改，重新导出一次；忘了导出，`tests/unit_quant_snapshot.js` 会报错。
2. **本机全市场跨牛熊快照（`data/local_corpus.json`，已被 `.gitignore` 忽略不进仓库）**：在本机执行 `pip install baostock` 后跑 `python3 -m quant_py fetch --start 2018-01-01`，脚本会按历年年中与年末交易日取全市场股票并集（保留中途已退市股票，防幸存者偏差），拉取前复权日线后**自动调用 Node 里的 `swing_quant_engine.js` 与 `decision_kernel.js` 打标**。买点依然只有内核这一个出处，Python 不重写买点。

## 文件

- `engine.py`：读快照、止损模型、逐笔回放、MAE / MFE、费用、小账户整手记账、分层与 Rank IC。
- `corpus.py`：本机全市场多年含退市股拉取、本地 CSV 导入、Node 决策内核唯一出处打标、跨牛熊三道门禁裁决。
- `teach.py`：五节课，数字都是现算的。
- `__main__.py`：命令行入口与报表打印。
- `tests/test_quant_py.py`：和内核对价位、对交易；不偷看未来；费用精确到分；本地语料打标与门禁裁决自检。

## 读结果时要记住的三件事

1. 内置快照只有 60 个序列、半年日线。这段时间指数跌了 8%，这批自选池等权拿着却涨了 4%——池子本身是挑过的，在它上面跑 `audit` 一定会给出 `HOLD` 裁决。
2. 每一行都带着已平仓笔数和 95% 区间。区间跨过 50% 的胜率，不能当成「比抛硬币强」。
3. 在同一份数据上试的规则越多，最好的那条越可能只是运气（第 5 课）。

## 改网页内核参数的三道死规矩（`quant_py audit` 自动判）

现行止损（MA20 下方 2.2 倍 ATR，持仓不低于成本 −7%）和确认买点维持不动。以后任何想写回网页内核的买卖规则改动，必须在 `local_corpus.json` 上同时通过下面三道门禁（`python3 -m quant_py audit --snap quant_py/data/local_corpus.json` 输出 `PASS`）：

- **门禁 ①（样本与牛熊跨度）**：确认过的已平仓交易累计满 150 笔，时间跨度至少 12 个月（365 天），且区间内包含至少一段指数回撤 ≥ 10% 的逆风行情；
- **门禁 ②（整块重抽显著为正）**：按股票整块重抽 1,000 次的 90% 置信区间下沿仍大于 0；
- **门禁 ③（不靠单只妖股拉均值）**：拿掉贡献最大的那一只股票后，平均每笔净收益仍为正。

没拿到 `PASS` 之前，网页上的「量化因子 / 回测 / 全池扫描」一律折叠在个股图表的「实验室」开关内，日常实盘只用简报、图表、六维排雷和账本风控。
