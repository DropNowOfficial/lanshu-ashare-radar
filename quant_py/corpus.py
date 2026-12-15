"""本地全市场多年日线拉取（含已退市股）与跨牛熊三道门禁检验（纯标准库，baostock 按需加载）。

铁律：Python 端绝不重写买点。拉取或导入的原始前复权日线一律通过 Node 调用仓库的
assets/swing_quant_engine.js 与 assets/decision_kernel.js 打标导出同形快照，再交给 engine.py 检验。
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import os
import random
import subprocess
from pathlib import Path
from statistics import mean

from . import engine as E

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = Path(__file__).resolve().parent / "data" / "local_corpus.json"
A_SHARE_PREFIXES = ("sh.60", "sh.68", "sz.00", "sz.30", "bj.43", "bj.83", "bj.87", "bj.92")

NODE_TAGGER = r"""
const fs = require("fs");
const path = require("path");
const root = process.argv[1];
const inFile = process.argv[2];
const outFile = process.argv[3];
require(path.join(root, "assets/swing_quant_engine.js"));
const SQ = globalThis.SwingQuantEngine;
const K = require(path.join(root, "assets/decision_kernel.js")).core;
const raw = JSON.parse(fs.readFileSync(inFile, "utf8"));
const toObj = (r) => ({ d: r[0], o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5]) });
const sseObjs = raw.sse.map(toObj);
const stocks = {};
for (const code of Object.keys(raw.stocks).sort()) {
  const item = raw.stocks[code];
  const bars = item.bars.map(toObj).filter((b) => b.v > 0 && b.c > 0);
  if (bars.length < 25) continue;
  const signals = [];
  for (let t = 20; t < bars.length; t++) {
    const hist = bars.slice(0, t + 1);
    const p = SQ.computeUnifiedSwingPlan(
      { code, name: item.name || code, px: hist[t].c, ret1: 0 },
      hist, null, null,
      { mode: "SWING", closedBarsOnly: true, priceDecimals: 2, marketBars: sseObjs }
    );
    if (p.state !== "DIP_BUY" && p.state !== "DIP_WATCH") continue;
    signals.push({ d: bars[t].d, confirmed: p.state === "DIP_BUY", missing: p.dipCheck.missing, stop: p.hardStop, buyLow: p.buyLow, buyHigh: p.buyHigh, ma20: p.ma20, atr14: p.atr14, t1: p.t1TrimLow });
  }
  const nowMs = Date.parse(bars[bars.length - 1].d + "T00:00:00Z") + 3 * 86400000;
  const rep = K.replaySwing({ code, name: item.name || code, bars, marketBars: sseObjs, nowMs });
  const replay = rep.status === "OK" ? rep.trades.map((x) => [x.sigDate, x.entryDate, x.netRetPct, x.open ? 1 : 0, x.mae, x.mfe, x.remaining, x.valuation ? x.valuation.retPct : null]) : null;
  stocks[code] = { name: item.name || code, star: /^68[89]/.test(code), delisted: !!item.delisted, bars: bars.map((b) => [b.d, b.o, b.h, b.l, b.c, b.v]), signals, replay };
}
const lines = ['{"note":"local full-market corpus tagged by decision_kernel","sse":' + JSON.stringify(raw.sse) + ',"stocks":{'];
const codes = Object.keys(stocks);
codes.forEach((c, i) => lines.push(JSON.stringify(c) + ":" + JSON.stringify(stocks[c]) + (i < codes.length - 1 ? "," : "")));
lines.push("}}");
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, lines.join("\n") + "\n");
"""


def attach_kernel_signals(sse_rows: list, raw_stocks: dict, out_path: Path | str) -> Path:
    """把原始日线喂给 Node 决策内核打标并写成标准快照文件。"""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp_in = out.with_suffix(".raw.tmp.json")
    try:
        tmp_in.write_text(json.dumps({"sse": sse_rows, "stocks": raw_stocks}, ensure_ascii=False), encoding="utf-8")
        proc = subprocess.run(["node", "-e", NODE_TAGGER, str(ROOT), str(tmp_in), str(out)], capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            raise RuntimeError("Node 内核打标失败：" + (proc.stderr or proc.stdout).strip())
    finally:
        if tmp_in.exists():
            tmp_in.unlink()
    return out


def _read_csv_bars(csv_file: Path) -> list:
    rows = []
    with csv_file.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for r in reader:
            if str(r.get("tradestatus", "1")).strip() not in ("1", "", "True", "true"):
                continue
            v = float(r.get("volume") or r.get("v") or 0)
            c = float(r.get("close") or r.get("c") or 0)
            if v <= 0 or c <= 0:
                continue
            d = str(r.get("date") or r.get("d") or "").strip()
            o = float(r.get("open") or r.get("o") or c)
            h = float(r.get("high") or r.get("h") or c)
            lo = float(r.get("low") or r.get("l") or c)
            rows.append([d, round(o, 4), round(h, 4), round(lo, 4), round(c, 4), round(v, 2)])
    rows.sort(key=lambda x: x[0])
    return rows


def import_csv_dir(csv_dir: Path | str, out_path: Path | str = DEFAULT_OUT) -> Path:
    """从本地 CSV 目录构建快照：需含 sh000001.csv（或 sse.csv）及若干 <6位代码>.csv。"""
    folder = Path(csv_dir)
    sse_file = folder / "sh000001.csv" if (folder / "sh000001.csv").exists() else folder / "sse.csv"
    if not sse_file.exists():
        raise FileNotFoundError("CSV 目录缺少 sh000001.csv（上证指数日线）")
    sse = _read_csv_bars(sse_file)
    last_mkt_day = sse[-1][0] if sse else ""
    stocks = {}
    for fp in sorted(folder.glob("*.csv")):
        if fp.name in ("sh000001.csv", "sse.csv"):
            continue
        stem = fp.stem.split("_", 1)
        code = "".join(ch for ch in stem[0] if ch.isdigit())[-6:]
        if len(code) != 6:
            continue
        bars = _read_csv_bars(fp)
        if len(bars) >= 25:
            stocks[code] = {"name": stem[1] if len(stem) > 1 else code, "delisted": bool(last_mkt_day and bars[-1][0] < last_mkt_day), "bars": bars}
    return attach_kernel_signals(sse, stocks, out_path)


def _probe_universe_day(bs, day: dt.date) -> dict[str, str]:
    for step in range(15):
        cand = (day - dt.timedelta(days=step)).isoformat()
        rs = bs.query_all_stock(day=cand)
        found = {}
        while rs.error_code == "0" and rs.next():
            code, status, name = rs.get_row_data()[:3]
            if code.startswith(A_SHARE_PREFIXES):
                found[code] = name or code[-6:]
        if found:
            return found
    return {}


def fetch_baostock(start: str = "2018-01-01", end: str | None = None, out_path: Path | str = DEFAULT_OUT, limit: int | None = None) -> Path:
    """用免费 Baostock 拉取跨年度全市场前复权日线（按历年截面并集取票，保留中途退市股防幸存者偏差）。"""
    try:
        import baostock as bs  # type: ignore
    except ImportError as exc:
        raise RuntimeError("本机未安装 baostock：请在本机运行 pip install baostock 后重试") from exc
    end_day = dt.date.fromisoformat(end) if end else dt.date.today()
    start_year = int(start[:4])
    lg = bs.login()
    if lg.error_code != "0":
        raise RuntimeError("baostock 登录失败：" + lg.error_msg)
    try:
        rs_idx = bs.query_history_k_data_plus("sh.000001", "date,open,high,low,close,volume", start_date=start, end_date=end_day.isoformat(), frequency="d", adjustflag="3")
        sse = []
        while rs_idx.error_code == "0" and rs_idx.next():
            d, o, h, lo, c, v = rs_idx.get_row_data()
            if o and c and float(v or 0) > 0:
                sse.append([d, float(o), float(h), float(lo), float(c), float(v)])
        universe: dict[str, str] = {}
        anchors = [dt.date(y, m, 28) for y in range(start_year, end_day.year + 1) for m in (6, 12) if dt.date(y, m, 1) <= end_day] + [end_day]
        for anc in anchors:
            universe.update(_probe_universe_day(bs, min(anc, end_day)))
        codes = sorted(universe)
        if limit:
            codes = codes[: int(limit)]
        last_mkt = sse[-1][0] if sse else ""
        stocks = {}
        for idx, bcode in enumerate(codes, 1):
            rs = bs.query_history_k_data_plus(bcode, "date,open,high,low,close,volume,tradestatus", start_date=start, end_date=end_day.isoformat(), frequency="d", adjustflag="2")
            bars = []
            while rs.error_code == "0" and rs.next():
                d, o, h, lo, c, v, st = rs.get_row_data()
                if st == "1" and o and c and float(v or 0) > 0:
                    bars.append([d, round(float(o), 4), round(float(h), 4), round(float(lo), 4), round(float(c), 4), round(float(v), 2)])
            if len(bars) >= 25:
                c6 = bcode[-6:]
                stocks[c6] = {"name": universe[bcode], "delisted": bool(last_mkt and bars[-1][0] < last_mkt), "bars": bars}
            if idx % 250 == 0:
                print(f"  已拉取 {idx}/{len(codes)} 只（有效 {len(stocks)} 只）…", flush=True)
    finally:
        bs.logout()
    return attach_kernel_signals(sse, stocks, out_path)


def audit(snap: dict, rule: str = "fixed", stop: str = "kernel", min_trades: int = 150, min_days: int = 365, draws: int = 1000) -> dict:
    """按 quant_py/GUIDE.md 预登记的三道硬门槛做跨牛熊检验：不达标一律 HOLD，禁止改网页内核参数。"""
    sse = snap["sse"]
    d0, d1 = dt.date.fromisoformat(sse[0][0]), dt.date.fromisoformat(sse[-1][0])
    span_days = (d1 - d0).days
    peak, max_index_dd = sse[0][4], 0.0
    regime_of: dict[str, str] = {}
    for i, b in enumerate(sse):
        peak = max(peak, b[4])
        max_index_dd = min(max_index_dd, b[4] / peak - 1)
        r60 = (b[4] / sse[i - 60][4] - 1) if i >= 60 else 0.0
        regime_of[b[0]] = "bull" if r60 >= 0.08 else "bear" if r60 <= -0.08 else "sideways"
    all_trades = E.run_all(snap, rule, stop)
    closed = [t for t in all_trades if not t["open"] and t["ret"] is not None]
    by_stock: dict[str, list[float]] = {}
    regimes: dict[str, list[dict]] = {"bull": [], "sideways": [], "bear": []}
    for t in closed:
        by_stock.setdefault(t["code"], []).append(t["ret"])
        regimes[regime_of.get(t["sig"], "sideways")].append(t)
    rng = random.Random(20261215)
    stock_keys = sorted(by_stock)
    boot_means = []
    if stock_keys:
        for _ in range(draws):
            picked = [r for _ in stock_keys for r in by_stock[rng.choice(stock_keys)]]
            if picked:
                boot_means.append(mean(picked))
    boot_means.sort()
    ci90 = (round(boot_means[int(0.05 * len(boot_means))], 2), round(boot_means[int(0.95 * len(boot_means))], 2)) if boot_means else (0.0, 0.0)
    top_code = max(stock_keys, key=lambda c: sum(by_stock[c])) if stock_keys else ""
    without_top = [r for c in stock_keys if c != top_code for r in by_stock[c]]
    mean_no_top = round(mean(without_top), 2) if without_top else 0.0
    delisted_n = sum(1 for s in snap["stocks"].values() if s.get("delisted") or (sse and s["bars"] and s["bars"][-1][0] < sse[-1][0]))
    g1 = len(closed) >= min_trades and span_days >= min_days and max_index_dd <= -0.10
    g2 = bool(boot_means) and ci90[0] > 0.0
    g3 = bool(without_top) and mean_no_top > 0.0
    return {
        "verdict": "PASS" if (g1 and g2 and g3) else "HOLD",
        "stocks": len(snap["stocks"]),
        "delisted_or_halted_early": delisted_n,
        "span_days": span_days,
        "from": sse[0][0],
        "to": sse[-1][0],
        "max_index_dd_pct": round(100 * max_index_dd, 2),
        "summary": E.summarize(all_trades),
        "ci90": ci90,
        "top_stock": top_code,
        "mean_without_top": mean_no_top,
        "gates": {"sample_and_bear_span": g1, "cluster_ci90_above_zero": g2, "outlier_free_positive": g3},
        "regimes": {k: E.summarize(v) for k, v in regimes.items()},
    }
