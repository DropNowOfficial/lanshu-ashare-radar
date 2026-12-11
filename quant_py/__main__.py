"""python3 -m quant_py [stops|fees|bakeoff|factors|teach [1-5]|all]    （默认 all）"""
from __future__ import annotations

import sys

from . import engine as E
from . import teach

LABEL = {"kernel": "现行（MA20 下方约 2.2 倍波幅，不低于成本 −7%）", "no_cost_floor": "去掉成本 −7% 下限", "wide": "MA20 下方 3.5 倍波幅（8%~14%）",
         "pct5": "买入价 −5%", "pct7": "买入价 −7%", "pct10": "买入价 −10%", "pct15": "买入价 −15%", "none": "不设止损（仅对照）"}
RULE = {"blind": "修之前：进买入区就买", "fixed": "修之后：缩量阳线 + 满 50 根 + 大盘不逆风", "pullback": "放量突破后的缩量回踩（研究用）"}


def line(s: dict) -> str:
    if not s.get("n"):
        return "0 笔"
    return "%3d 笔 | 胜率 %5.1f%%（95%% 区间 %4.1f~%4.1f）| 平均每笔 %+6.2f%% | 中位 %+6.2f%% | 平均赚 %+6.2f%% / 平均亏 %+6.2f%% | 止损 %d 笔 | 未走完 %d 笔" % (
        s["n"], s["win_pct"], *s["win_ci95"], s["mean"], s["median"], s["avg_win"], s["avg_loss"], s["stops"], s["open"])


def stops(snap):
    print("\n== 止损放多宽：同一批买点，只换止损 ==")
    for rule in ("fixed", "blind"):
        print("\n[%s]" % RULE[rule])
        for k in E.STOPS:
            print("  %-36s %s" % (LABEL[k], line(E.summarize(E.run_all(snap, rule, k)))))
        for alt in ("pct10", "wide", "no_cost_floor"):
            p = E.paired_vs(snap, rule, alt)
            print("  换成「%s」：平均每笔 %+.2f 个点；按股票重抽的 90%% 区间 %+.2f ~ %+.2f；结果不同的 %d 笔里 %d 笔变好、%d 笔变差；拿掉贡献最大的 %s 后剩 %+.2f" % (
                LABEL[alt], p["diff"], *p["ci90"], p["changed"], p["better"], p["worse"], p["top_stock"], p["diff_without_top"]))
        tr = E.run_all(snap, rule, "kernel")
        a, w = E.after_stops(snap, tr), E.wick_pierces(snap, tr)
        print("  现行止损卖出后 15 个交易日（%d 笔可跟踪）：%d 笔回到过买入价上方，%d 笔又跌了 5%% 以上" % (a["n"], a["back_above_entry"], a["fell_5pct_more"]))
        print("  盘中刺破止损线、收盘又站回的交易 %d 笔：其中 %d 笔后来还是收盘破位止损，%d 笔最后赚钱" % (w["pierced"], w["later_stopped"], w["ended_winning"]))
        exc = E.excursions(snap, rule)
        win = [e["mae"] for e in exc if e["ret"] > 0]
        print("  不设止损拿 20 天（%d 个不重叠信号）：最后赚钱的那些，途中收盘最深回撤 中位 %.1f%% / 九成不超过 %.1f%% / 最深 %.1f%%" % (len(exc), E.pct(win, 0.5), E.pct(win, 0.1), min(win)))
        print("  止损宽度 | 会碰到 | 碰到后 20 天内回到买入价上方（被洗） | 到期仍在止损位下方（真破位）")
        for r in E.washout_table(exc):
            print("    %4d%%   | %3d 笔 %5.1f%% | %3d 笔 %5.1f%% | %3d 笔 %5.1f%%" % (r["width"], r["hit"], r["hit_pct"], r["washed"], r["washed_pct"], r["real"], r["real_pct"]))


def fees(snap):
    print("\n== 费用：一两手的小单，5 元底佣有多重 ==")
    print("  成交额      | 普通账户来回费用 | 免五账户来回费用 | 场内基金（免五）")
    for px, sh in ((5, 100), (10, 100), (20, 100), (50, 100), (20, 500), (50, 400)):
        print("  %6d 元   | %14.3f%% | %14.3f%% | %10.3f%%" % (px * sh, E.round_trip_pct(px, sh), E.round_trip_pct(px, sh, waive_min5=True), E.round_trip_pct(px, sh, waive_min5=True, etf=True)))
    print("\n  小账户整手回放（修之后的买点、现行止损、最多 5 只）：")
    for cap in (50000, 100000):
        for waive in (False, True):
            p = E.portfolio(snap, capital=cap, waive_min5=waive)
            print("  本金 %6d %s：期末 %+.2f%% | 最大回撤 %.2f%% | 费用 %.0f 元（本金的 %.2f%%）| %d 笔 | 只买得起一手 %d 次 | 一手都买不起 %d 次" % (
                cap, "免五" if waive else "普通", p["ret_pct"], p["max_dd_pct"], p["fees"], p["fee_pct_of_capital"], p["summary"]["n"], p["one_lot"], p["unaffordable"]))
    b = E.benchmarks(snap)
    print("  同期对照（%s ~ %s）：指数 %+.2f%%；60 只等权买入不动 %+.2f%%" % (b["from"], b["to"], b["index_pct"], b["equal_hold_pct"]))


def bakeoff(snap):
    print("\n== 三种买点同台（出场规则相同：现行止损 + 两档减仓 + MA10 跟踪，来回扣 0.30%）==")
    for rule in E.RULES:
        tr = E.run_all(snap, rule)
        print("  %-34s %s" % (RULE[rule], line(E.summarize(tr))))
        closed = [t for t in tr if not t["open"]]
        print("  %-34s   只看已走完的：%s" % ("", line(E.summarize(closed))))


def factors(snap):
    print("\n== 分层与 Rank IC：前 60% 定方向 → 空 11 天 → 后面的日子验证（之后 5 天的收益）==")
    for name, fn in E.FACTORS.items():
        w = E.walk_forward(snap, fn)
        for part in ("is", "oos"):
            r = w[part]
            print("  %-9s %s | %3d 天 | IC %+.4f | ICIR %s | 五层 %s | 单调性 %+.2f" % (name, "样本内" if part == "is" else "样本外", r["dates"], r["ic"], r["icir"], r["quintiles_pct"], r["monotonic"]))


def main(argv):
    cmd = argv[0] if argv else "all"
    snap = E.load()
    if cmd == "teach":
        return teach.run(snap, argv[1] if len(argv) > 1 else None)
    todo = {"stops": [stops], "fees": [fees], "bakeoff": [bakeoff], "factors": [factors], "all": [bakeoff, stops, fees, factors]}.get(cmd)
    if todo is None:
        print(__doc__)
        return 2
    n = sum(len(s["bars"]) for s in snap["stocks"].values())
    print("数据：%d 只股票、%d 根真实日线（%s ~ %s）。样本只有这么大，下面每个数字都要带着区间看。" % (len(snap["stocks"]), n, snap["sse"][0][0], snap["sse"][-1][0]))
    for f in todo:
        f(snap)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
