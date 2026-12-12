#!/usr/bin/env node
"use strict";
/* 给 quant_py/ 导出一份研究快照：仓库内置的真实日线 + 决策内核在每个交易日给出的买入区信号与价位。
 * 入场信号和价位只有内核这一个出处；Python 那边不重写买点，只拿这份快照做出场实验和统计。
 *   node scripts/export_quant_snapshot.js          写入 quant_py/data/snapshot.json
 *   node scripts/export_quant_snapshot.js --check  只校验，快照和内核对不上就以非零码退出（tests/unit_v104_kernel.js 之外的第二道守卫，在 run_all 里由 unit_quant_snapshot.js 调用） */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "quant_py/data/snapshot.json");

function build() {
  require(path.join(ROOT, "assets/swing_quant_engine.js"));
  const SQ = globalThis.SwingQuantEngine;
  const K = require(path.join(ROOT, "assets/decision_kernel.js")).core;
  const ds = require(path.join(ROOT, "tests/helpers/load_dataset.js"))();
  const row = (b) => [b.d, b.o, b.h, b.l, b.c, b.v];
  const names = {};
  ds.watchlist.forEach((w) => (names[w.code] = w.name));
  const stocks = {};
  Object.keys(ds.stock_bars)
    .sort()
    .forEach((code) => {
      const bars = ds.stock_bars[code].filter((b) => Number(b.v) > 0);
      const signals = [];
      for (let t = 20; t < bars.length; t++) {
        const hist = bars.slice(0, t + 1);
        const p = SQ.computeUnifiedSwingPlan({ code: code, name: names[code] || code, px: hist[t].c, ret1: 0 }, hist, null, null, { mode: "SWING", closedBarsOnly: true, priceDecimals: 2, marketBars: ds.sse_bars });
        if (p.state !== "DIP_BUY" && p.state !== "DIP_WATCH") continue;
        signals.push({ d: bars[t].d, confirmed: p.state === "DIP_BUY", missing: p.dipCheck.missing, stop: p.hardStop, buyLow: p.buyLow, buyHigh: p.buyHigh, ma20: p.ma20, atr14: p.atr14, t1: p.t1TrimLow });
      }
      // 内核自己的回放结果：Python 的出场模型要和它逐笔对得上（quant_py/tests 里核对）
      const nowMs = Date.parse(bars[bars.length - 1].d + "T00:00:00Z") + 3 * 86400000;
      const rep = K.replaySwing({ code: code, name: names[code] || code, bars: ds.stock_bars[code], marketBars: ds.sse_bars, nowMs: nowMs });
      const replay = rep.status === "OK" ? rep.trades.map((x) => [x.sigDate, x.entryDate, x.netRetPct, x.open ? 1 : 0, x.mae, x.mfe, x.remaining, x.valuation ? x.valuation.retPct : null]) : null;
      stocks[code] = { name: names[code] || code, star: /^68[89]/.test(code), bars: bars.map(row), signals: signals, replay: replay };
    });
  return { note: "由 scripts/export_quant_snapshot.js 从仓库内置日线和决策内核生成，勿手改。signals = 收盘落在买入区的交易日；confirmed = 内核亮了买入（缩量阳线、趋势已知、大盘不逆风）。replay = 内核回放的每一笔 [信号日, 买入日, 扣费后收益%, 是否还没走完, MAE, MFE, 剩余比例, 期末估值收益%]。", sse: ds.sse_bars.map(row), stocks: stocks };
}
function render(snap) {
  // 一只股票一行，diff 看得清，体积也小
  const lines = ['{"note":' + JSON.stringify(snap.note) + ",", '"sse":' + JSON.stringify(snap.sse) + ",", '"stocks":{'];
  const codes = Object.keys(snap.stocks);
  codes.forEach((c, i) => lines.push(JSON.stringify(c) + ":" + JSON.stringify(snap.stocks[c]) + (i < codes.length - 1 ? "," : "")));
  lines.push("}}");
  return lines.join("\n") + "\n";
}
if (require.main === module) {
  const text = render(build());
  if (process.argv.includes("--check")) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
    if (cur !== text) {
      console.error("quant_py/data/snapshot.json 与内核不一致：node scripts/export_quant_snapshot.js");
      process.exit(1);
    }
    console.log("quant snapshot is in sync with the kernel");
  } else {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, text);
    console.log("已写入 " + path.relative(ROOT, OUT) + "（" + Math.round(text.length / 1024) + " KB）");
  }
}
module.exports = { build, render, OUT };
