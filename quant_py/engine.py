"""观潮 · 研究引擎（纯标准库，Python 3.10+）。

入场信号和价位只认决策内核：`data/snapshot.json` 由 `scripts/export_quant_snapshot.js` 从内核导出。
这里不重写买点，只做四件内核不做的事：
  1. MAE / MFE：买入后最深跌到哪、最高涨到哪——用来回答「止损放多宽才不被洗出去」。
  2. 出场实验：同一批入场，换不同的止损宽度，看结果怎么变。
  3. 小账户真实记账：整手、T+1、一字板买不进卖不出、5 元底佣、印花税。
  4. 分层与 Rank IC、样本内 → 隔离 → 样本外。
所有函数只读收盘后的数据；信号日 t 的决定只用 t 及以前的日线，成交在 t+1 开盘。
"""
from __future__ import annotations

import json
import math
import os
from statistics import mean, median, pstdev

HERE = os.path.dirname(os.path.abspath(__file__))
D, O, H, L, C, V = range(6)
SIDE_COST = 0.0015  # 页面回放用的口径：单边 0.15%，来回 0.30%


# ---------------------------------------------------------------- 数据
def load(path: str | None = None) -> dict:
    """读快照。返回 {"sse": [...], "stocks": {code: {name, star, bars, signals{date: sig}, idx{date: i}}}}。"""
    with open(path or os.path.join(HERE, "data", "snapshot.json"), encoding="utf-8") as f:
        snap = json.load(f)
    for code, s in snap["stocks"].items():
        s["code"] = code
        s["bars"] = [tuple(b) for b in s["bars"]]
        s["idx"] = {b[D]: i for i, b in enumerate(s["bars"])}
        s["signals"] = {g["d"]: g for g in s["signals"]}
    snap["sse"] = [tuple(b) for b in snap["sse"]]
    return snap


def r2(x: float) -> float:
    """和页面一致的两位小数：JavaScript 的 Math.round(x * 100) / 100（恰好一半时向上，不是银行家舍入）。"""
    y = x * 100
    f = math.floor(y)
    return (f + 1 if y - f >= 0.5 else f) / 100


def fsum_js(xs) -> float:
    """从左到右逐个相加，和 JavaScript 一样。Python 3.12 起内置 sum 会做补偿求和，末位可能和内核差一个最小单位，
    恰好落在 0.005 的分界上时四舍五入就会差一分钱。"""
    s = 0.0
    for x in xs:
        s += x
    return s


def sma(bars, t: int, k: int):
    if t + 1 < k:
        return None
    return fsum_js(b[C] for b in bars[t - k + 1 : t + 1]) / k


def atr14(bars, t: int) -> float:
    """和 swing_quant_engine.js 的 calcAtr14At 同一个算法：最近 14 根真实波幅的简单平均。"""
    if t < 1:
        return 0.0
    rows = range(max(1, t - 13), t + 1)
    return fsum_js(max(bars[i][H] - bars[i][L], abs(bars[i][H] - bars[i - 1][C]), abs(bars[i][L] - bars[i - 1][C])) for i in rows) / len(rows)


def kernel_stop(bars, t: int, mult: float = 2.2, lo: float = 0.055, hi: float = 0.09):
    """内核的波段止损：MA20 − clip(mult × ATR14, lo × MA20, hi × MA20)。mult/lo/hi 可换，用来做宽度实验。"""
    ma20 = sma(bars, t, 20)
    if ma20 is None:
        return None
    risk = min(max(mult * atr14(bars, t), lo * ma20), hi * ma20)
    return r2(ma20 - risk)


def limit_pct(code: str, name: str = "") -> float:
    if code.startswith(("300", "301", "302", "688", "689")):
        return 0.2
    return 0.3 if code.startswith(("8", "4", "92")) else 0.05 if "ST" in name.upper() else 0.1


def locked(bars, t: int, stock, up: bool) -> bool:
    """一字板：全天只有一个价，且就是涨停价（买不进）或跌停价（卖不出）。"""
    b, pc, lim = bars[t], bars[t - 1][C], limit_pct(stock["code"], stock.get("name", ""))
    edge = math.floor(pc * (1 + (lim if up else -lim)) * 100 + 0.500001) / 100
    return b[H] == b[L] and (b[C] >= edge - 1e-6 if up else b[C] <= edge + 1e-6)


# ---------------------------------------------------------------- 止损模型
def stop_kernel(bars, u, entry):
    """现行规则：MA20 下方约 2.2 倍波幅，且不低于成本下方 7%。"""
    s = kernel_stop(bars, u)
    return None if s is None else max(s, r2(entry * 0.93))


def stop_no_cost_floor(bars, u, entry):
    """去掉「不低于成本下方 7%」这一条，只看 MA20 下方约 2.2 倍波幅。"""
    return kernel_stop(bars, u)


def stop_wide(bars, u, entry):
    """更宽的一档：MA20 下方 3.5 倍波幅，夹在 8% ~ 14% 之间，没有成本下限。"""
    return kernel_stop(bars, u, 3.5, 0.08, 0.14)


def stop_pct(w: float):
    def f(bars, u, entry):
        return r2(entry * (1 - w))

    f.__doc__ = "买入价下方固定 %g%%。" % (w * 100)
    return f


def stop_none(bars, u, entry):
    """不设止损（只用来对照，不是建议）。"""
    return -1.0


STOPS = {"kernel": stop_kernel, "no_cost_floor": stop_no_cost_floor, "wide": stop_wide, "pct5": stop_pct(0.05), "pct7": stop_pct(0.07), "pct10": stop_pct(0.10), "pct15": stop_pct(0.15), "none": stop_none}


# ---------------------------------------------------------------- 三种入场
def entries_blind(stock, market_ok=None):
    """修之前的买点：收盘落在买入区就买（不看量、不看阳线、不看大盘，日线不足 50 根也买）。"""
    return sorted(stock["signals"])


def entries_fixed(stock, market_ok=None):
    """修之后的买点：内核亮了买入的那些天（缩量阳线、满 50 根日线、大盘不在 20 日线下方）。"""
    return sorted(d for d, g in stock["signals"].items() if g["confirmed"])


def entries_pullback(stock, market_ok=None):
    """放量突破后的缩量回踩（日线版「首板 / 突破回踩」，研究用，页面上没有这条规则）：
    2~6 天前有一根涨幅 ≥ 5.5%、量 ≥ 1.5 倍 20 日均量、收盘创 15 日新高的大阳线；
    今天量 ≤ 那根的 68%，收盘站在它的开盘价和 MA10 上方，期间没破它的最低价，今天收阳；大盘不在 20 日线下方。"""
    bars, out = stock["bars"], []
    for t in range(50, len(bars)):
        if market_ok is not None and market_ok.get(bars[t][D]) is not True:
            continue
        ma10 = sma(bars, t, 10)
        for i in range(t - 2, t - 7, -1):
            b, pc = bars[i], bars[i - 1][C]
            avg_v = sum(x[V] for x in bars[i - 20 : i]) / 20
            if not (b[C] / pc - 1 >= 0.055 and b[V] >= 1.5 * avg_v and b[C] >= max(x[H] for x in bars[i - 15 : i])):
                continue
            ok = bars[t][V] <= 0.68 * b[V] and bars[t][C] >= max(b[O], ma10) and min(x[L] for x in bars[i + 1 : t + 1]) >= b[L] and bars[t][C] > bars[t][O]
            if ok:
                out.append(bars[t][D])
            break
    return out


RULES = {"blind": entries_blind, "fixed": entries_fixed, "pullback": entries_pullback}


def market_ok_map(sse) -> dict:
    """指数每个交易日是否收在自己的 20 日均线上方（不足 20 根的日子不在表里）。"""
    return {sse[t][D]: sse[t][C] >= sma(sse, t, 20) for t in range(19, len(sse))}


# ---------------------------------------------------------------- 一笔交易怎么走完
class Position:
    """出场规则照抄页面回放（decision_kernel.js 的 replaySwing），每天收盘后按这个顺序判断：
    1. 收盘破止损 → 次日开盘全卖。减过仓以后止损不低于成本价（原因记作 breakeven）。
    2. 已经减到一半以下、收盘破 MA10 → 次日开盘全卖。
    3. 收盘到下一档减仓位（成本 + 档数 × max(8%, 1.5R)，R 按当天的 MA20 / ATR 算），或第一次减仓前
       收盘比 MA20 高出 15% → 次日开盘卖掉手里的一半。最多减两次（剩四分之一）。
    只有一手拆不了（can_split=False）：过了第一档以后沿 MA10 跟踪。"""

    def __init__(self, stock, t_entry: int, stop_fn):
        self.s, self.bars, self.t0, self.stop_fn = stock, stock["bars"], t_entry, stop_fn
        self.entry = self.bars[t_entry][O]
        self.left, self.stage, self.passed = 1.0, 0, False
        self.exits: list[tuple[str, float, float, str]] = []

    def on_close(self, u: int, can_split: bool = True):
        """返回 None / ("all", 原因) / ("half", 原因)。"""
        bars, c = self.bars, self.bars[u][C]
        ma10, ma20 = sma(bars, u, 10), sma(bars, u, 20)
        stop = self.stop_fn(bars, u, self.entry)
        if stop is not None and c < stop:
            return ("all", "stop")
        if self.stage >= 1 and c < r2(self.entry):
            return ("all", "breakeven")
        if (self.left <= 0.5 + 1e-9 or self.passed) and ma10 is not None and c < ma10:
            return ("all", "trail")
        risk = min(max(2.2 * atr14(bars, u), 0.055 * ma20), 0.09 * ma20)
        trim_at = r2(self.entry + (self.stage + 1) * max(0.08 * self.entry, 1.5 * risk))
        if self.left > 0.25 + 1e-9 and not self.passed and (c >= trim_at or (self.stage == 0 and (c / ma20 - 1) * 100 >= 15)):
            if can_split:
                return ("half", "trim")
            self.passed = True
        return None

    def sell(self, u: int, how: str, why: str):
        frac = self.left if how == "all" else self.left / 2
        self.exits.append((self.bars[u][D], self.bars[u][O], frac, why))
        self.left -= frac
        if how == "half":
            self.stage += 1

    def net_ret(self, cost: float = SIDE_COST) -> float:
        return fsum_js(f * (px * (1 - cost) / (self.entry * (1 + cost)) - 1) for _, px, f, _ in self.exits) * 100


def run_rule(stock, days, stop_fn=stop_kernel, cost: float = SIDE_COST, warmup: int = 25, *, books=None) -> list[dict]:
    """一只股票上顺序回放：手里有仓时不再开新仓；信号日收盘后挂单，次日开盘成交。
    次日开盘已经在信号日止损线下方、或者一字涨停买不进 → 这次不买（所有止损模型用同一条，入场才可比）。"""
    bars, idx = stock["bars"], stock["idx"]
    want = {idx[d] for d in days if d in idx}
    trades, pos, pending, buy = [], None, None, None
    cash, units, curve, fills = 1.0, 0.0, [], []
    for t in range(warmup, len(bars)):
        if buy is not None:
            sig, buy = buy, None
            if not bars[t][O] <= kernel_stop(bars, sig) and not locked(bars, t, stock, True):
                pos = Position(stock, t, stop_fn)
                pos.sig = bars[sig][D]
                units, cash = cash / (pos.entry * (1 + cost)), 0.
                fills.append([bars[t][D], "BUY", pos.entry, 1])
        elif pos is not None and pending is not None and not locked(bars, t, stock, False):
            pos.sell(t, *pending)
            day, px, frac, _ = pos.exits[-1]
            part = units * (frac / (pos.left + frac))
            units, cash = units - part, cash + part * px * (1 - cost)
            fills.append([day, "SELL", px, frac])
            pending = None
            if pos.left <= 1e-9:
                trades.append(_close(pos, t, cost, False))
                pos = None
        if pos is not None and pending is None:
            pending = pos.on_close(t)
        elif pos is None and t in want:
            buy = t
        if books is not None:
            curve.append([bars[t][D], r2((cash + units * bars[t][C] - 1) * 100), bool(pos)])
    if pos is not None:
        trades.append(_close(pos, len(bars) - 1, cost, True))
    if books is not None:
        books.update(fills=fills, curve=curve, closed=[x for x in trades if not x["open"]], positions=[x for x in trades if x["open"]])
    return trades


def _close(pos: Position, t_end: int, cost: float, still_open: bool) -> dict:
    path = pos.bars[pos.t0 : t_end + int(still_open)]
    end = pos.bars[t_end]
    last = end[C] if still_open else end[O]
    net = pos.net_ret(cost)
    value = r2(net + pos.left * (last / (pos.entry * (1 + cost)) - 1) * 100)
    def excursion(col, extreme):
        return r2((extreme([last] + [b[col] for b in path]) / pos.entry - 1) * 100)
    return {
        "code": pos.s["code"], "sig": pos.sig, "entry_date": pos.bars[pos.t0][D], "entry": pos.entry, "exits": pos.exits, "open": still_open,
        "hold": t_end - pos.t0, "ret": None if still_open else r2(net), "why": "open" if still_open else pos.exits[-1][3],
        "remaining": pos.left, "valuation": {"date": end[D], "px": last, "retPct": value} if still_open else None,
        "mae": excursion(L, min), "mae_close": excursion(C, min), "mfe": excursion(H, max),
    }


def run_all(snap, rule: str = "fixed", stop: str = "kernel", cost: float = SIDE_COST) -> list[dict]:
    mk = market_ok_map(snap["sse"])
    out = []
    for code in sorted(snap["stocks"]):
        s = snap["stocks"][code]
        out += run_rule(s, RULES[rule](s, mk), STOPS[stop], cost)
    return out


def summarize(trades) -> dict:
    """胜率只是其中一个数：期望值 = 胜率 × 平均赚 − 败率 × 平均亏。"""
    entries = len(trades)
    trades = [t for t in trades if not t["open"]]
    if not trades:
        return {"n": 0, "entries": entries, "open": entries, "win_pct": None, "payoff": None, "stops": 0}
    rets = [t["ret"] for t in trades]
    wins, losses = [r for r in rets if r > 0], [r for r in rets if r <= 0]
    lo, hi = wilson(len(wins), len(rets))
    return {
        "n": len(rets), "win_pct": r2(len(wins) / len(rets) * 100), "win_ci95": (round(100 * lo, 1), round(100 * hi, 1)),
        "mean": round(mean(rets), 2), "median": round(median(rets), 2),
        "avg_win": round(mean(wins), 2) if wins else 0.0, "avg_loss": round(mean(losses), 2) if losses else 0.0,
        "payoff": r2(fsum_js(wins) / len(wins) / abs(fsum_js(losses) / len(losses))) if wins and losses and mean(losses) else None,
        "stops": sum(1 for t in trades if t["why"] == "stop"), "open": entries - len(trades), "entries": entries,
    }


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """胜率的 95% 置信区间：10 笔赢 7 笔，真实胜率可能在 40% 到 89% 之间的任何地方。"""
    if n == 0:
        return (0.0, 1.0)
    p, d = k / n, 1 + z * z / n
    mid, half = (p + z * z / (2 * n)) / d, z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (max(0.0, mid - half), min(1.0, mid + half))


# ---------------------------------------------------------------- MAE / MFE：止损放多宽
def excursions(snap, rule: str = "fixed", horizon: int = 20, gap: int = 5) -> list[dict]:
    """每个信号买入后 horizon 个交易日里（不设任何止损）：收盘最深跌到哪（mae）、最高到哪（mfe）、到期是赚是亏（ret）。
    同一只股票相隔不到 gap 天的信号只算第一个，避免把同一段行情数好几遍。"""
    mk, out = market_ok_map(snap["sse"]), []
    for code in sorted(snap["stocks"]):
        s = snap["stocks"][code]
        bars, last = s["bars"], -10**9
        for d in RULES[rule](s, mk):
            t = s["idx"][d]
            if t - last < gap or t + 1 + horizon >= len(bars) or locked(bars, t + 1, s, True):
                continue
            last, entry = t, bars[t + 1][O]
            path = bars[t + 1 : t + 2 + horizon]
            closes = [b[C] / entry - 1 for b in path]
            out.append({"code": code, "sig": d, "entry": entry, "mae": min(0.0, min(closes)) * 100, "mfe": max(0.0, max(b[H] / entry - 1 for b in path)) * 100, "ret": closes[-1] * 100})
    return out


def washout_table(exc, widths=(3, 5, 7, 9, 12, 15)) -> list[dict]:
    """对每个止损宽度 w（买入价下方 w%，只看收盘）：有多少笔会被碰到；被碰到的里面，到期时
    又回到买入价上方的算「被洗出去」，到期时仍在止损位下方的算「真破位」，其余算「不上不下」。"""
    rows = []
    for w in widths:
        hit = [e for e in exc if e["mae"] <= -w]
        wash = [e for e in hit if e["ret"] > 0]
        real = [e for e in hit if e["ret"] <= -w]
        # 设了这条止损的平均结果：碰到的按 −w 记（不算次日跳空），没碰到的按到期收益记
        with_stop = [(-w if e["mae"] <= -w else e["ret"]) for e in exc]
        rows.append({
            "width": w, "n": len(exc), "hit": len(hit), "hit_pct": round(100 * len(hit) / len(exc), 1) if exc else 0.0,
            "washed": len(wash), "washed_pct": round(100 * len(wash) / len(hit), 1) if hit else 0.0,
            "real": len(real), "real_pct": round(100 * len(real) / len(hit), 1) if hit else 0.0,
            "mean_with_stop": round(mean(with_stop), 2) if with_stop else 0.0, "mean_no_stop": round(mean(e["ret"] for e in exc), 2) if exc else 0.0,
        })
    return rows


def after_stops(snap, trades, days: int = 15) -> dict:
    """止损卖出之后的 days 个交易日：多少笔收盘回到过买入价上方（卖早了），多少笔比卖出价又跌了 5% 以上（卖对了）。"""
    n = back = fell = 0
    for t in trades:
        if t["why"] != "stop" or t["open"]:
            continue
        s = snap["stocks"][t["code"]]
        i, px = s["idx"][t["exits"][-1][0]], t["exits"][-1][1]
        fut = [b[C] for b in s["bars"][i : i + days + 1]]
        if len(fut) <= days:
            continue
        n, back, fell = n + 1, back + (max(fut) >= t["entry"]), fell + (min(fut) <= px * 0.95)
    return {"n": n, "back_above_entry": back, "fell_5pct_more": fell}


def wick_pierces(snap, trades, stop_fn=stop_kernel) -> dict:
    """持仓期间「盘中跌破止损线、收盘又站回去」的交易有多少笔，这些交易最后怎么样。"""
    hit = []
    trades = [t for t in trades if not t["open"]]
    for t in trades:
        s = snap["stocks"][t["code"]]
        b, i0 = s["bars"], s["idx"][t["entry_date"]]
        if any(b[u][L] < stop_fn(b, u, t["entry"]) <= b[u][C] for u in range(i0, i0 + t["hold"])):
            hit.append(t)
    return {"trades": len(trades), "pierced": len(hit), "later_stopped": sum(t["why"] == "stop" for t in hit), "ended_winning": sum(t["ret"] > 0 for t in hit)}


def paired_vs(snap, rule: str, alt: str, base: str = "kernel", draws: int = 2000, seed: int = 7) -> dict:
    """同一批入场，把止损从 base 换成 alt：平均每笔差多少（百分点）。
    稳不稳用两把尺子量：按股票整只重抽 draws 次看差值的 90% 区间；再把贡献最大的一只股票拿掉看还剩多少。"""
    import random

    a, b = ([t for t in run_all(snap, rule, model) if not t["open"]] for model in (base, alt))
    ka = {(t["code"], t["entry_date"]): t["ret"] for t in a}
    kb = {(t["code"], t["entry_date"]): t["ret"] for t in b}
    common = ka.keys() & kb.keys()
    a, b = ([t for t in group if (t["code"], t["entry_date"]) in common] for group in (a, b))
    both = [k for k in common if abs(ka[k] - kb[k]) > 0.5]
    codes = sorted(snap["stocks"])
    by = lambda tr: {c: [t["ret"] for t in tr if t["code"] == c] for c in codes}
    A, B = by(a), by(b)
    diff = lambda cs: mean([r for c in cs for r in B[c]] or [0.0]) - mean([r for c in cs for r in A[c]] or [0.0])
    rng = random.Random(seed)
    ds = sorted(diff([rng.choice(codes) for _ in codes]) for _ in range(draws))
    top = max(codes, key=lambda c: sum(B[c]) - sum(A[c]))
    return {
        "alt": alt, "n_base": len(a), "n_alt": len(b), "mean_base": round(mean(ka[k] for k in common), 2), "mean_alt": round(mean(kb[k] for k in common), 2), "diff": round(diff(codes), 2),
        "ci90": (round(ds[int(0.05 * draws)], 2), round(ds[int(0.95 * draws)], 2)), "p_better": round(sum(d > 0 for d in ds) / draws, 3),
        "changed": len(both), "better": sum(kb[k] > ka[k] for k in both), "worse": sum(kb[k] < ka[k] for k in both),
        "top_stock": top, "diff_without_top": round(diff([c for c in codes if c != top]), 2),
    }


def pct(xs, q: float) -> float:
    xs = sorted(xs)
    return xs[min(len(xs) - 1, max(0, int(round(q * (len(xs) - 1)))))] if xs else float("nan")


# ---------------------------------------------------------------- 真实费用
def fee(price: float, shares: int, side: str, waive_min5: bool = False, etf: bool = False, sh: bool = True, rate: float = 0.00025) -> float:
    """一笔成交的费用（元），口径同 assets/ashare_ledger.js：佣金万 2.5 最低 5 元（免五则没有下限）、
    卖出印花税 0.05%（场内基金免）、沪市过户费 0.001%（场内基金免）。逐项四舍五入到分。"""
    gross = price * shares
    comm = r2(gross * rate)
    if not waive_min5:
        comm = max(5.0, comm)
    stamp = r2(gross * 0.0005) if side == "SELL" and not etf else 0.0
    transfer = r2(gross * 0.00001) if sh and not etf else 0.0
    return r2(comm + stamp + transfer)


def round_trip_pct(price: float, shares: int, **kw) -> float:
    """买卖一个来回的费用占成交额的百分比（按同一个价格算，只看费用本身）。"""
    return round(100 * (fee(price, shares, "BUY", **kw) + fee(price, shares, "SELL", **kw)) / (price * shares), 3)


# ---------------------------------------------------------------- 小账户组合回放
def portfolio(snap, rule: str = "fixed", stop: str = "kernel", capital: float = 100000.0, slots: int = 5, waive_min5: bool = False) -> dict:
    """一个账户、最多 slots 只、每只按「总资产 ÷ slots」取整手。买不起一手就跳过并计数。"""
    mk = market_ok_map(snap["sse"])
    stocks = snap["stocks"]
    want = {code: {s["idx"][d] for d in RULES[rule](s, mk)} for code, s in stocks.items()}
    days = sorted({b[D] for s in stocks.values() for b in s["bars"]})
    cash, held, pend_buy, pend_sell = capital, {}, [], {}
    stat = {"trades": [], "fees": 0.0, "unaffordable": 0, "blocked": 0, "one_lot": 0, "delayed_sells": 0}
    curve = []
    for day in days:
        # —— 开盘：先卖后买 ——
        for code in sorted(pend_sell):
            s, p = stocks[code], held[code]
            t = s["idx"].get(day)
            if t is None:
                continue
            if locked(s["bars"], t, s, False):
                stat["delayed_sells"] += 1
                continue
            how, why = pend_sell.pop(code)
            qty = p["shares"] if how == "all" else max(p["lot"], p["shares"] // 2 // p["lot"] * p["lot"])
            px = s["bars"][t][O]
            f = fee(px, qty, "SELL", waive_min5=waive_min5, sh=code.startswith("6"))
            cash += px * qty - f
            stat["fees"] += f
            p["shares"] -= qty
            p["proceeds"] += px * qty - f
            p["pos"].sell(t, how, why)
            if p["shares"] == 0:
                stat["trades"].append({"code": code, "ret": round(100 * (p["proceeds"] / p["cost"] - 1), 2), "why": why, "open": False, "lots": p["lots"]})
                del held[code]
        # 开盘可用净值不能偷看今天收盘。停牌股沿用上次可得收盘。
        equity = cash + sum(p["shares"] * (stocks[c]["bars"][stocks[c]["idx"][day]][O] if day in stocks[c]["idx"] else _last_close(stocks[c], day)) for c, p in held.items())
        for code in sorted(pend_buy):
            s = stocks[code]
            t = s["idx"].get(day)
            if t is None or code in held or len(held) >= slots:
                continue
            lot = 200 if s.get("star") else 100
            px = s["bars"][t][O]
            if locked(s["bars"], t, s, True) or px <= kernel_stop(s["bars"], t - 1):
                stat["blocked"] += 1
                continue
            qty = int(min(cash, equity / slots) / (px * lot)) * lot
            if qty < lot:
                stat["unaffordable"] += 1
                continue
            f = fee(px, qty, "BUY", waive_min5=waive_min5, sh=code.startswith("6"))
            if px * qty + f > cash:
                qty -= lot
                if qty < lot:
                    stat["unaffordable"] += 1
                    continue
                f = fee(px, qty, "BUY", waive_min5=waive_min5, sh=code.startswith("6"))
            cash -= px * qty + f
            stat["fees"] += f
            pos = Position(s, t, STOPS[stop])
            held[code] = {"pos": pos, "shares": qty, "lot": lot, "lots": qty // lot, "cost": px * qty + f, "proceeds": 0.0}
            stat["one_lot"] += qty == lot
        pend_buy = []
        # —— 收盘：出信号 ——
        for code, p in held.items():
            t = stocks[code]["idx"].get(day)
            if t is not None and code not in pend_sell and t >= p["pos"].t0:
                act = p["pos"].on_close(t, can_split=p["shares"] >= 2 * p["lot"])
                if act:
                    pend_sell[code] = act
        for code in sorted(stocks):
            t = stocks[code]["idx"].get(day)
            if t is not None and t in want[code] and code not in held:
                pend_buy.append(code)
        curve.append((day, cash + sum(p["shares"] * _last_close(stocks[c], day) for c, p in held.items())))
    for code, p in held.items():
        mark = p["proceeds"] + p["shares"] * stocks[code]["bars"][-1][C]
        stat["trades"].append({"code": code, "ret": None, "valuation": {"retPct": round(100 * (mark / p["cost"] - 1), 2)}, "why": "open", "open": True, "lots": p["lots"]})
    peak, mdd = capital, 0.0
    for _, e in curve:
        peak = max(peak, e)
        mdd = min(mdd, e / peak - 1)
    end = curve[-1][1]
    return {"capital": capital, "final": round(end, 2), "ret_pct": round(100 * (end / capital - 1), 2), "max_dd_pct": round(100 * mdd, 2), "fees": round(stat["fees"], 2),
            "fee_pct_of_capital": round(100 * stat["fees"] / capital, 2), "summary": summarize(stat["trades"]), "unaffordable": stat["unaffordable"], "blocked": stat["blocked"],
            "one_lot": int(stat["one_lot"]), "delayed_sells": stat["delayed_sells"], "curve": curve}


def _last_close(stock, day: str) -> float:
    t = stock["idx"].get(day)
    if t is None:
        t = max((i for d, i in stock["idx"].items() if d <= day), default=0)
    return stock["bars"][t][C]


def benchmarks(snap) -> dict:
    """对照：同一段时间指数涨跌，和 60 只等权买入拿着不动。"""
    sse = snap["sse"]
    first = sse[20][D]
    holds = []
    for s in snap["stocks"].values():
        b = [x for x in s["bars"] if x[D] >= first]
        if len(b) > 1:
            holds.append(100 * (b[-1][C] / b[0][O] - 1))
    return {"from": first, "to": sse[-1][D], "index_pct": round(100 * (sse[-1][C] / sse[20][C] - 1), 2), "equal_hold_pct": round(mean(holds), 2)}


# ---------------------------------------------------------------- 分层与 Rank IC
def f_bias20(bars, t):
    ma = sma(bars, t, 20)
    return None if ma is None else bars[t][C] / ma - 1


def f_mom20(bars, t):
    return None if t < 20 else bars[t][C] / bars[t - 20][C] - 1


def f_volratio(bars, t):
    return None if t < 20 else bars[t][V] / (sum(b[V] for b in bars[t - 20 : t]) / 20)


FACTORS = {"bias20": f_bias20, "mom20": f_mom20, "volratio": f_volratio}


def panel(snap, fn, fwd: int = 5) -> dict:
    """{日期: [(因子值, 之后 fwd 天的收益)]}。收益 = 次日开盘买、持有 fwd 天后的收盘卖，信号日当天的收盘不算进去。"""
    out: dict[str, list[tuple[float, float]]] = {}
    for s in snap["stocks"].values():
        bars = s["bars"]
        for t in range(20, len(bars) - fwd - 1):
            v = fn(bars, t)
            if v is not None and math.isfinite(v):
                out.setdefault(bars[t][D], []).append((v, bars[t + 1 + fwd][C] / bars[t + 1][O] - 1))
    return out


def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    rk, i = [0.0] * len(xs), 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            rk[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return rk


def spearman(xs, ys) -> float:
    if len(xs) < 3:
        return float("nan")
    a, b = ranks(xs), ranks(ys)
    ma, mb = mean(a), mean(b)
    den = math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / den if den else float("nan")


def evaluate(pan: dict, dates=None) -> dict:
    """Rank IC（每天横截面的排序相关，再对日期取平均）、ICIR（IC 均值 ÷ IC 标准差）、
    五层收益（Q1 因子最小 … Q5 最大）和单调性（层号与层收益的排序相关：+1 = 越大越涨，−1 = 越大越跌）。"""
    dates = sorted(pan) if dates is None else [d for d in dates if d in pan]
    ics, layers = [], [[] for _ in range(5)]
    for d in dates:
        rows = pan[d]
        if len(rows) < 20:
            continue
        ic = spearman([r[0] for r in rows], [r[1] for r in rows])
        if math.isfinite(ic):
            ics.append(ic)
        rows = sorted(rows)
        for q in range(5):
            part = rows[q * len(rows) // 5 : (q + 1) * len(rows) // 5]
            layers[q].append(mean(r[1] for r in part))
    if not ics:
        return {"dates": 0}
    qm = [round(100 * mean(x), 3) for x in layers]
    sd = pstdev(ics)
    return {"dates": len(ics), "ic": round(mean(ics), 4), "icir": round(mean(ics) / sd, 3) if sd else None, "quintiles_pct": qm, "monotonic": round(spearman([1, 2, 3, 4, 5], qm), 2), "q5_minus_q1_pct": round(qm[4] - qm[0], 3)}


def walk_forward(snap, fn, fwd: int = 5, is_frac: float = 0.6, embargo: int = 11) -> dict:
    """前 60% 的日子是样本内，中间空 11 个交易日（防止样本内的收益窗口伸进样本外），剩下的是样本外。"""
    pan = panel(snap, fn, fwd)
    dates = sorted(pan)
    cut = int(len(dates) * is_frac)
    return {"is": evaluate(pan, dates[:cut]), "oos": evaluate(pan, dates[cut + embargo :]), "split": {"is_end": dates[cut - 1], "oos_start": dates[cut + embargo], "embargo": embargo}}
