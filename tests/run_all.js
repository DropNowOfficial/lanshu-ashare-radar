#!/usr/bin/env node
/* 全量回归入口：逐个跑 tests/ 下的套件，任何一个非零退出即整体失败。
 * 防空真：每个套件报出的断言数不得低于 tests/assertion_floor.json 里登记的数。
 * 断言数变少（比如循环跑在了空数组上、某段被 if 跳过）即失败；有意删断言时用 --write-floor 重新登记，差异会出现在提交里。 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const FLOOR_FILE = path.join(__dirname, "assertion_floor.json");
const only = process.argv.indexOf("--only") > 0 ? process.argv[process.argv.indexOf("--only") + 1] : "";
const files = fs.readdirSync(__dirname).filter((f) => /^(stress_test_|unit_).*\.js$/.test(f) && (!only || f === only)).sort();
const floor = fs.existsSync(FLOOR_FILE) ? JSON.parse(fs.readFileSync(FLOOR_FILE, "utf8")) : {};
const write = process.argv.includes("--write-floor");
const countOf = (line) => {
  const m = /(\d+) \/ \1\b/.exec(line) || /(\d+) assertions/.exec(line) || /(\d+) lines identical/.exec(line);
  return m ? Number(m[1]) : null;
};
const seen = {};
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || "").trim().split("\n");
  const last = out[out.length - 1] || "";
  const count = countOf(last);
  seen[f] = count;
  if (r.status !== 0) {
    failed++;
    console.log("FAIL  " + f + "\n" + ((r.stderr || "") + "\n" + out.slice(-5).join("\n")).trim().split("\n").slice(0, 12).join("\n"));
  } else if (count === null || count < 1) {
    failed++;
    console.log("FAIL  " + f + "\n  套件没有报出断言数（最后一行：" + last.slice(0, 80) + "）：无法证明它断言过任何东西。");
  } else if (!write && !(f in floor)) {
    failed++;
    console.log("FAIL  " + f + "\n  这个套件没有登记断言下限：node tests/run_all.js --write-floor");
  } else if (!write && count < floor[f]) {
    failed++;
    console.log("FAIL  " + f + "\n  断言数 " + count + " 低于登记的下限 " + floor[f] + "：有断言没有被执行（空数组上的循环、被跳过的分支）。");
  } else console.log("ok    " + f + "  " + last.slice(0, 90));
}
if (!write && !only) {
  const gone = Object.keys(floor).filter((f) => !(f in seen));
  if (gone.length) {
    failed++;
    console.log("FAIL  登记过下限的套件不见了：" + gone.join(", "));
  }
}
if (write && !failed) {
  fs.writeFileSync(FLOOR_FILE, JSON.stringify(seen, null, 2) + "\n");
  console.log("\n已登记 " + files.length + " 个套件的断言下限 → tests/assertion_floor.json");
}
console.log(failed ? "\n" + failed + " suite(s) FAILED" : "\nALL " + files.length + " SUITES PASSED" + (write ? "" : "（断言总数 " + Object.values(seen).reduce((a, b) => a + b, 0) + "，均不低于登记下限）"));
process.exit(failed ? 1 : 0);
