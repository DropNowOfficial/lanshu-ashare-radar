"""Emit independent Python fills and daily equity for the cross-runtime contract test."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from quant_py import engine as E

out = {}
snap = E.load()
for code, stock in snap["stocks"].items():
    book = {}
    trades = E.run_rule(stock, E.entries_fixed(stock), books=book)
    s = E.summarize(trades)
    out[code] = [book["fills"], book["curve"], s["n"], s["open"], s["win_pct"], s["payoff"],
                 [[x["entry_date"], x["ret"], x["mae"], x["mfe"], x["remaining"],
                   x["valuation"] and x["valuation"]["retPct"]] for x in trades]]
print(json.dumps(out))
