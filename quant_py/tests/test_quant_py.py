"""python3 -m unittest discover -s quant_py/tests    （纯标准库；CI 的第一个任务里跑）"""
import copy
from pathlib import Path
import glob
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from quant_py import engine as E  # noqa: E402
from quant_py import corpus as C  # noqa: E402
from quant_py import teach  # noqa: E402

SNAP = E.load()
KEY = lambda t: (t["code"], t["entry_date"])


class KernelParity(unittest.TestCase):
    def test_levels_match_the_kernel_on_every_signal_day(self):
        n = 0
        for s in SNAP["stocks"].values():
            for d, g in s["signals"].items():
                t = s["idx"][d]
                self.assertEqual(E.kernel_stop(s["bars"], t), g["stop"], msg=(s["code"], d))  # 一分钱都不能差
                self.assertAlmostEqual(E.sma(s["bars"], t, 20), g["ma20"], delta=0.0051)  # 快照里是两位小数
                self.assertAlmostEqual(E.atr14(s["bars"], t), g["atr14"], delta=0.0051)
                n += 1
        self.assertGreater(n, 1000)

    def test_replay_matches_the_kernel_trade_by_trade(self):
        mine = {KEY(t): t for t in E.run_all(SNAP, "fixed", "kernel")}
        theirs = {(c, r[1]): r for c, s in SNAP["stocks"].items() for r in (s["replay"] or [])}
        self.assertEqual(sorted(mine), sorted(theirs))
        self.assertGreaterEqual(len(theirs), 40)
        for k, (sig, _, ret, still_open, mae, mfe, left, mark) in theirs.items():
            self.assertEqual(mine[k]["sig"], sig)
            t = mine[k]
            self.assertEqual((t["ret"], t["mae"], t["mfe"], t["remaining"]), (ret, mae, mfe, left), k)
            self.assertEqual(t["valuation"] and t["valuation"]["retPct"], mark, k)
            self.assertEqual(int(mine[k]["open"]), still_open)

    def test_buy_days_are_exactly_the_kernel_confirmed_days(self):
        for s in SNAP["stocks"].values():
            self.assertEqual(E.entries_fixed(s), sorted(d for d, g in s["signals"].items() if g["confirmed"]))
            self.assertTrue(set(E.entries_fixed(s)) <= set(E.entries_blind(s)))


class NoLookAhead(unittest.TestCase):
    def test_wrecking_the_future_leaves_finished_trades_alone(self):
        mk = E.market_ok_map(SNAP["sse"])
        checked = 0
        for code in sorted(SNAP["stocks"])[:25]:
            s = SNAP["stocks"][code]
            cut = len(s["bars"]) - 30
            w = copy.deepcopy(s)
            w["bars"] = s["bars"][:cut] + [(b[0], b[1] * 3, b[2] * 3, b[3] * 0.2, b[4] * 0.5, b[5] * 9) for b in s["bars"][cut:]]
            for rule in ("fixed", "blind", "pullback"):
                days = [d for d in E.RULES[rule](s, mk) if s["idx"][d] < cut - 1]
                if rule == "pullback":
                    self.assertEqual(days, [d for d in E.entries_pullback(w, mk) if w["idx"][d] < cut - 1])
                done = lambda st: [(KEY(t), t["ret"]) for t in E.run_rule(st, days) if not t["open"] and st["idx"][t["exits"][-1][0]] < cut]
                self.assertEqual(done(s), done(w))
                checked += len(done(s))
        self.assertGreater(checked, 20)

    def test_fills_are_next_open_and_never_same_day_round_trips(self):
        for rule in E.RULES:
            for t in E.run_all(SNAP, rule):
                s = SNAP["stocks"][t["code"]]
                self.assertEqual(s["idx"][t["entry_date"]], s["idx"][t["sig"]] + 1)
                self.assertEqual(t["entry"], s["bars"][s["idx"][t["entry_date"]]][E.O])
                self.assertTrue(all(x[0] > t["entry_date"] and x[3] != "open" for x in t["exits"]), t)  # 最后一天的估值不是成交
                self.assertAlmostEqual(sum(x[2] for x in t["exits"]) + t["remaining"], 1.0, places=9)

    def test_walk_forward_keeps_the_embargo(self):
        pan = E.panel(SNAP, E.f_mom20)
        dates = sorted(pan)
        w = E.walk_forward(SNAP, E.f_mom20)
        self.assertEqual(dates.index(w["split"]["oos_start"]) - dates.index(w["split"]["is_end"]), 12)
        self.assertGreater(w["oos"]["dates"], 10)


class Fees(unittest.TestCase):
    def test_five_yuan_floor_stamp_and_transfer(self):
        self.assertEqual(E.fee(10, 100, "BUY"), 5.01)  # 佣金 0.25 → 5；过户 0.01
        self.assertEqual(E.fee(10, 100, "SELL"), 5.51)  # 再加印花税 0.50
        self.assertEqual(E.fee(10, 100, "BUY", sh=False), 5.0)  # 深市没有过户费
        self.assertEqual(E.fee(10, 100, "SELL", waive_min5=True), 0.76)  # 0.25 + 0.50 + 0.01
        self.assertEqual(E.fee(10, 100, "SELL", waive_min5=True, etf=True), 0.25)  # 场内基金免印花税和过户费
        self.assertEqual(E.fee(50, 2000, "BUY"), 26.0)  # 10 万元：佣金 25，过了 5 元线；过户 1.00
        self.assertEqual(E.fee(50, 2000, "SELL"), 76.0)
        self.assertEqual(E.round_trip_pct(5, 100), 2.054)
        self.assertLess(E.round_trip_pct(5, 100, waive_min5=True), 0.11)

    def test_small_account_ledger_is_consistent(self):
        a, b = E.portfolio(SNAP, capital=50000), E.portfolio(SNAP, capital=50000, waive_min5=True)
        self.assertLess(b["fees"], a["fees"])
        self.assertGreater(a["summary"]["n"], 3)
        self.assertEqual(len(a["curve"]), len({x[0] for s in SNAP["stocks"].values() for x in s["bars"]}))
        self.assertLessEqual(a["max_dd_pct"], 0)
        self.assertEqual(E.portfolio(SNAP, capital=300)["summary"], {"n": 0, "entries": 0, "open": 0, "win_pct": None, "payoff": None, "stops": 0})  # 一手都买不起就一笔不做


class Stats(unittest.TestCase):
    def test_excursion_bounds_and_washout_table(self):
        exc = E.excursions(SNAP, "blind")
        self.assertGreater(len(exc), 200)
        for e in exc:
            self.assertLessEqual(e["mae"], 0)
            self.assertGreaterEqual(e["mfe"], 0)
            self.assertLessEqual(e["mae"], e["ret"] + 1e-9)
        rows = E.washout_table(exc)
        self.assertEqual([r["hit"] for r in rows], sorted((r["hit"] for r in rows), reverse=True))
        for r in rows:
            self.assertLessEqual(r["washed"] + r["real"], r["hit"])
        for t in E.run_all(SNAP, "fixed"):
            self.assertLessEqual(t["mae"], t["mfe"])
            self.assertLessEqual(t["mae"], t["mae_close"] + 1e-9)

    def test_stop_models_and_summary(self):
        self.assertEqual(E.summarize(E.run_all(SNAP, "fixed", "none"))["stops"], 0)
        k, wide = E.summarize(E.run_all(SNAP, "blind", "kernel")), E.summarize(E.run_all(SNAP, "blind", "pct15"))
        self.assertGreater(k["stops"], wide["stops"])
        self.assertLess(wide["avg_loss"], k["avg_loss"])  # 止损越宽，亏的那些单子平均亏得越深
        p = E.paired_vs(SNAP, "fixed", "pct10", draws=200)
        self.assertEqual(p["better"] + p["worse"], p["changed"])
        self.assertLessEqual(p["ci90"][0], p["ci90"][1])

    def test_wilson_spearman_and_ranks(self):
        lo, hi = E.wilson(7, 10)
        self.assertAlmostEqual(lo, 0.397, places=3)
        self.assertAlmostEqual(hi, 0.892, places=3)
        self.assertEqual(E.ranks([3, 1, 3, 2]), [3.5, 1.0, 3.5, 2.0])
        self.assertAlmostEqual(E.spearman([1, 2, 3, 4], [10, 20, 30, 99]), 1.0)
        self.assertAlmostEqual(E.spearman([1, 2, 3, 4], [9, 7, 5, 1]), -1.0)


class House(unittest.TestCase):
    def test_lessons_run_and_the_folder_stays_small(self):
        self.assertEqual(len(teach.LESSONS), 5)
        self.assertGreaterEqual(len(teach.GLOSSARY), 12)
        files = glob.glob(os.path.join(ROOT, "quant_py", "**", "*.py"), recursive=True)
        self.assertLess(sum(len(Path(f).read_text(encoding="utf-8").splitlines()) for f in files), 1250)
        names = [n.lower() for _, _, fs in os.walk(os.path.join(ROOT, "quant_py")) for n in fs]
        self.assertFalse([n for n in names if n.startswith("readme")])
        self.assertIn("guide.md", names)


class CorpusAndAudit(unittest.TestCase):
    def test_builtin_snapshot_is_held_by_three_gates(self):
        a = C.audit(SNAP)
        self.assertEqual(a["verdict"], "HOLD")
        self.assertFalse(a["gates"]["sample_and_bear_span"])
        self.assertEqual(a["summary"]["n"], E.summarize(E.run_all(SNAP, "fixed", "kernel"))["n"])

    def test_csv_import_tags_via_js_kernel_and_keeps_delisted(self):
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td) / "csv"
            folder.mkdir()
            def write_csv(fp, rows):
                lines = ["date,open,high,low,close,volume"] + [f"{r[0]},{r[1]},{r[2]},{r[3]},{r[4]},{r[5]}" for r in rows]
                fp.write_text("\n".join(lines) + "\n", encoding="utf-8")
            write_csv(folder / "sh000001.csv", SNAP["sse"])
            sample_codes = sorted(SNAP["stocks"])[:3]
            for c in sample_codes:
                write_csv(folder / f"{c}_{SNAP['stocks'][c]['name']}.csv", SNAP["stocks"][c]["bars"])
            delist_bars = SNAP["stocks"][sample_codes[0]]["bars"][:-20]
            write_csv(folder / "609999_退市样本.csv", delist_bars)
            out = Path(td) / "out.json"
            C.import_csv_dir(folder, out)
            reloaded = E.load(str(out))
            for c in sample_codes:
                self.assertEqual(reloaded["stocks"][c]["signals"], SNAP["stocks"][c]["signals"])
                self.assertEqual(reloaded["stocks"][c]["replay"], SNAP["stocks"][c]["replay"])
            self.assertTrue(reloaded["stocks"]["609999"]["delisted"])


if __name__ == "__main__":
    unittest.main()
