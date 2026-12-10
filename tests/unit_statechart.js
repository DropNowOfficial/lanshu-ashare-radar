#!/usr/bin/env node
"use strict";
/* U14 · 状态图不手写：竞价时钟和金库口令锁的图由真代码走出来；docs/v10/statechart.md 必须和生成结果逐字一致。 */
const fs = require("fs");
const path = require("path");
const gen = require(path.join(__dirname, "../scripts/gen_statechart.js"));
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
(async () => {
  const doc = fs.readFileSync(path.join(__dirname, "../docs/v10/statechart.md"), "utf8");
  // 竞价时钟
  const w = gen.clockWalk();
  ok(w.phases.map((p) => p.key).join(">") === "PRE>OPEN_CANCEL>OPEN_LOCKED>OPEN_MATCH>AM>LUNCH>PM>CLOSE_CALL>CLOSED_GAP>AFTER_FIXED>CLOSED", "the clock walks the eleven phases in order: " + w.phases.map((p) => p.key).join(">"));
  ok(w.edges.map((e) => e.at).join(",") === "09:15:00,09:20:00,09:25:00,09:30:00,11:30:00,13:00:00,14:57:00,15:00:00,15:05:00,15:30:00", "phase boundaries are the exchange's clock times: " + w.edges.map((e) => e.at).join(","));
  ok(w.phases.filter((p) => p.auction).map((p) => p.key + ":" + p.cancelable).join(",") === "OPEN_CANCEL:true,OPEN_LOCKED:false,CLOSE_CALL:false", "only 09:15–09:20 is cancellable");
  ok(w.edges.every((e, i) => i === 0 || w.edges[i - 1].to === e.from), "edges chain without gaps");
  ok(doc.indexOf(gen.clockMermaid()) >= 0, "statechart.md carries the generated auction-clock chart (run: node scripts/gen_statechart.js --write)");
  // 金库口令锁
  const edges = await gen.vaultWalk();
  const has = (f, t) => edges.some((e) => e.from === f && e.to === t);
  ok(has("OPEN", "LOCKED") && has("LOCKED", "UNLOCKING") && has("UNLOCKING", "UNLOCKED") && has("UNLOCKING", "LOCKED") && has("UNLOCKED", "LOCKED") && has("UNLOCKING", "OPEN"), "the lock walks every expected transition (" + edges.length + " edges)");
  ok(!has("LOCKED", "UNLOCKED") && !has("OPEN", "UNLOCKED") && !has("LOCKED", "OPEN"), "no path skips the server check: LOCKED/OPEN never jump straight to UNLOCKED, LOCKED never falls back to OPEN");
  ok(edges.every((e) => ["OPEN", "LOCKED", "UNLOCKING", "UNLOCKED"].indexOf(e.from) >= 0 && ["OPEN", "LOCKED", "UNLOCKING", "UNLOCKED"].indexOf(e.to) >= 0 && e.event), "only the four known states appear, every edge is labelled");
  ok(doc.indexOf(await gen.vaultMermaid()) >= 0, "statechart.md carries the generated vault-lock chart");
  ok(doc.indexOf(gen.mermaid()) >= 0 && doc.indexOf(gen.sessionMermaid()) >= 0, "the lifecycle and limit-event charts are still there");
  ok(gen.doc(await gen.vaultMermaid()) === doc, "the whole document is byte-identical to the generator's output");
  console.log("[PASS] unit_statechart: " + n + " assertions");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
