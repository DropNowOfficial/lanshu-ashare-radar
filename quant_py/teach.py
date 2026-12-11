"""五节课，每节都用仓库里的真实日线现算一遍。  python3 -m quant_py teach [1-5]
左边是平时说的话，右边是机构和研报里的叫法——是同一件事。"""
from __future__ import annotations

import math
import random
from statistics import mean

from . import engine as E

GLOSSARY = [
    ("赢面 / 十次赚几次", "胜率 win rate"), ("平均一笔到底赚不赚", "期望值 expectancy"), ("赚的时候赚多少 ÷ 亏的时候亏多少", "盈亏比 payoff ratio"),
    ("买了以后最多套多深", "最大不利偏移 MAE"), ("买了以后最多浮盈多少", "最大有利偏移 MFE"), ("止损被扫、割在地板上", "洗盘 / 假破位 whipsaw"),
    ("手续费、印花税、滑点", "交易成本 / 摩擦 friction"), ("拿没见过的行情再验一遍", "样本外 out-of-sample, OOS"), ("定规则用的那段行情", "样本内 in-sample, IS"),
    ("两段之间空几天不用", "隔离期 embargo"), ("按指标从低到高分五组", "五分位分层 quintiles"), ("指标排名和后面涨跌排名对不对得上", "秩相关 Rank IC"),
    ("IC 稳不稳", "ICIR = IC 均值 ÷ IC 标准差"), ("试了很多种才挑出最好的", "多重检验 / 数据挖掘 data snooping"), ("后来才知道的事被提前用了", "未来函数 look-ahead bias"),
]


def p(*a):
    print(*a)


def lesson1(snap):
    p("第 1 课　胜率不等于赚钱：要看期望值")
    p("  期望值 = 胜率 × 平均赚 − 败率 × 平均亏。胜率 70% 但赚小亏大，照样亏；胜率 40% 但赚大亏小，可以赚。")
    for rule in ("blind", "fixed"):
        s = E.summarize(E.run_all(snap, rule))
        ev = s["win_pct"] / 100 * s["avg_win"] + (1 - s["win_pct"] / 100) * s["avg_loss"]
        p("  %s：%d 笔，胜率 %.1f%%，平均赚 %+.2f%%，平均亏 %+.2f%% → %.3f × %.2f − %.3f × %.2f = 每笔 %+.2f%%" % (
            "修之前的买点" if rule == "blind" else "修之后的买点", s["n"], s["win_pct"], s["avg_win"], s["avg_loss"], s["win_pct"] / 100, s["avg_win"], 1 - s["win_pct"] / 100, -s["avg_loss"], ev))
    none = E.summarize(E.run_all(snap, "fixed", "none"))
    p("  对照：同样的买点完全不止损，胜率升到 %.1f%%，但平均亏从上面那个数变成 %+.2f%%——胜率是可以用「死扛」刷出来的。" % (none["win_pct"], none["avg_loss"]))
    p("  记住：别人报胜率的时候，先问平均赚多少、平均亏多少、一共多少笔。")


def lesson2(snap):
    p("第 2 课　止损放在哪：先量一量赚钱的单子途中被套多深（MAE）")
    exc = E.excursions(snap, "blind")
    win = [e["mae"] for e in exc if e["ret"] > 0]
    lose = [e["mae"] for e in exc if e["ret"] <= 0]
    p("  %d 个不重叠的买入区信号，不设止损拿 20 天：" % len(exc))
    p("  最后赚钱的 %d 笔，途中收盘最深回撤：一半不超过 %.1f%%，九成不超过 %.1f%%。" % (len(win), E.pct(win, 0.5), E.pct(win, 0.1)))
    p("  最后亏钱的 %d 笔，途中收盘最深回撤：一半超过 %.1f%%。" % (len(lose), E.pct(lose, 0.5)))
    p("  止损越紧，碰到的次数越多、其中被洗出去的比例越高；越宽，被洗得少，但每次真破位亏得更深：")
    for r in E.washout_table(exc):
        p("    买入价 −%2d%%：%5.1f%% 的单子会碰到；碰到的里面 %5.1f%% 后来回到买入价上方，%5.1f%% 到期仍在止损位下方。" % (r["width"], r["hit_pct"], r["washed_pct"], r["real_pct"]))
    p("  记住：止损不是越紧越安全，也不是越宽越聪明。它是「被洗的次数」和「真破位时多亏的钱」之间的交换。")


def lesson3(snap):
    p("第 3 课　一两手的小单，费用是固定成本")
    p("  佣金万 2.5，但每笔最低 5 元；卖出另收 0.05% 印花税；沪市股票还有 0.001% 过户费。")
    for px, sh in ((5, 100), (10, 100), (30, 100), (30, 700)):
        f1, f2 = E.fee(px, sh, "BUY"), E.fee(px, sh, "SELL")
        p("  %d 元 × %d 股 = %d 元：买 %.2f + 卖 %.2f = %.2f 元，占 %.3f%%（免五账户 %.3f%%）" % (px, sh, px * sh, f1, f2, f1 + f2, E.round_trip_pct(px, sh), E.round_trip_pct(px, sh, waive_min5=True)))
    p("  页面回放用的口径是来回 0.30%。成交额低于 2 万的单子，普通账户的真实费用比这个高。")
    p("  记住：一笔 500 元的单子来回要 10 元出头，先亏 2%。单子太小就别做短线。")


def lesson4(snap):
    p("第 4 课　一个指标有没有用：分五层看，再看 Rank IC")
    p("  每天把股票按指标从低到高分五组，看之后 5 天哪组涨得多。有用的指标，五组收益应该一级一级排下来（单调）。")
    p("  Rank IC = 当天指标排名和之后收益排名的相关系数，−1 到 +1。实盘里长期 0.03~0.05 就算不错；一两个月的 IC 说明不了什么。")
    for name, zh in (("bias20", "乖离（收盘 ÷ MA20 − 1）"), ("mom20", "20 日涨幅"), ("volratio", "量比（今天的量 ÷ 20 日均量）")):
        w = E.walk_forward(snap, E.FACTORS[name])
        p("  %s：样本内 IC %+.3f、五层 %s；样本外 IC %+.3f、五层 %s" % (zh, w["is"]["ic"], w["is"]["quintiles_pct"], w["oos"]["ic"], w["oos"]["quintiles_pct"]))
    p("  记住：样本内好看、样本外方向反了的指标，就是噪音。这里只有 60 只股票，每层 12 只，结论只能当作练习。")


def lesson5(snap):
    p("第 5 课　小样本、多重检验、样本外：为什么「回测 70% 胜率」不能信")
    lo, hi = E.wilson(7, 10)
    p("  10 笔赢 7 笔，真实胜率的 95%% 区间是 %.0f%% ~ %.0f%%：连「比抛硬币强」都证明不了。" % (lo * 100, hi * 100))
    p("  真实胜率只有 50%% 的规则，10 笔里赢 7 笔以上的概率是 %.1f%%。" % (100 * sum(math.comb(10, k) for k in range(7, 11)) / 2**10))
    rng = random.Random(1)
    best = []
    for _ in range(2000):
        best.append(max(sum(rng.random() < 0.5 for _ in range(50)) for _ in range(20)) / 50)
    p("  多重检验：20 条完全没用的规则各做 50 笔，其中最好的那条平均能刷出 %.0f%% 的胜率。调参数调到好看为止，就是在做这件事。" % (100 * mean(best)))
    s = E.summarize(E.run_all(snap, "fixed"))
    p("  本仓库修之后的买点：%d 笔，胜率 %.1f%%，95%% 区间 %.1f%% ~ %.1f%%——区间下沿还在 50%% 以下。" % (s["n"], s["win_pct"], *s["win_ci95"]))
    p("  记住：要信一条规则，得满足三件事——笔数够多（至少上百笔）、在没用来定规则的行情上验过、规则是先写下来再去测的。")


LESSONS = [lesson1, lesson2, lesson3, lesson4, lesson5]


def run(snap, which=None) -> int:
    if which is None:
        p("术语对照（平时说的话 ↔ 机构叫法）：")
        for a, b in GLOSSARY:
            p("  %s ↔ %s" % (a, b))
    for i, f in enumerate(LESSONS, 1):
        if which in (None, str(i)):
            p()
            f(snap)
    return 0
