#!/usr/bin/env node
"use strict";
/* quant_py/data/snapshot.json 必须就是「现在的内核」导出的那一份：内核改了没重新导出，这里就红。
 * 同时核对快照的形状，Python 那边按这个形状读。 */
const fs = require("fs");
const path = require("path");
const X = require("../scripts/export_quant_snapshot.js");
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const onDisk = fs.existsSync(X.OUT) ? fs.readFileSync(X.OUT, "utf8") : "";
ok(onDisk.length > 100000, "quant_py/data/snapshot.json exists");
const fresh = X.build();
ok(X.render(fresh) === onDisk, "snapshot is stale: the kernel changed, run `node scripts/export_quant_snapshot.js`");
const snap = JSON.parse(onDisk);
const codes = Object.keys(snap.stocks);
ok(codes.length === 60, "60 stocks (" + codes.length + ")");
ok(snap.sse.length >= 120 && snap.sse.every((b) => b.length === 6), "index bars are [d,o,h,l,c,v]");
let zone = 0,
  confirmed = 0,
  trades = 0;
for (const c of codes) {
  const s = snap.stocks[c];
  ok(/^\d{6}$/.test(c) && typeof s.name === "string" && s.star === /^68[89]/.test(c), c + " header");
  ok(s.bars.length >= 60 && s.bars.every((b, i) => b.length === 6 && b[5] > 0 && (i === 0 || b[0] > s.bars[i - 1][0])), c + " bars are dated, ascending, with real volume");
  const days = new Set(s.bars.map((b) => b[0]));
  for (const g of s.signals) {
    zone++;
    ok(days.has(g.d) && g.stop < g.buyLow && g.buyLow < g.buyHigh && g.stop < g.ma20, c + " " + g.d + " levels are ordered: stop < buyLow < buyHigh");
    ok(g.confirmed === (g.missing.length === 0), c + " " + g.d + " confirmed means nothing is missing");
    if (g.confirmed) confirmed++;
  }
  ok(Array.isArray(s.replay), c + " carries the kernel's own replay");
  for (const r of s.replay) {
    trades++;
    const sig = s.signals.find((g) => g.d === r[0]);
    ok(sig && sig.confirmed, c + " replay entry " + r[0] + " is a confirmed buy day");
    ok(days.has(r[1]) && r[1] > r[0] && r[4] <= r[5] && (r[3] === 0 ? Number.isFinite(r[2]) && r[6] === 0 && r[7] === null : r[3] === 1 && r[2] === null && r[6] > 0 && Number.isFinite(r[7])), c + " replay row shape");
  }
}
ok(zone > 1000 && confirmed > 50 && confirmed < zone / 4, "confirmed buy days are a small part of zone days (" + confirmed + " / " + zone + ")");
ok(trades >= 40, "the kernel replay has trades to compare against (" + trades + ")");
ok(!/https?:\/\//.test(onDisk), "no URL in the snapshot");
console.log("unit_quant_snapshot: PASSED (" + n + " assertions)");
