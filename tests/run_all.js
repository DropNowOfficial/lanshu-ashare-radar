#!/usr/bin/env node
/* 全量回归入口：逐个跑 tests/ 下的套件，任何一个非零退出即整体失败。 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const files = fs.readdirSync(__dirname).filter((f) => /^(stress_test_|unit_).*\.js$/.test(f)).sort();
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || "").trim().split("\n");
  const last = out[out.length - 1] || "";
  if (r.status !== 0) {
    failed++;
    console.log("FAIL  " + f + "\n" + ((r.stderr || "") + "\n" + out.slice(-5).join("\n")).trim().split("\n").slice(0, 12).join("\n"));
  } else console.log("ok    " + f + "  " + last.slice(0, 90));
}
console.log(failed ? "\n" + failed + " suite(s) FAILED" : "\nALL " + files.length + " SUITES PASSED");
process.exit(failed ? 1 : 0);
