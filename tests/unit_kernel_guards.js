#!/usr/bin/env node
"use strict";
/* 架构守卫：价位只有一个出处。
 * 这些断言不看行为，只看源码里有没有第二条算价位的路——有就挂，免得以后又悄悄长出一份公式。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
const assets = fs.readdirSync(path.join(ROOT, "assets")).filter((f) => f.endsWith(".js") && f !== "guanchao_art.js");
const OWNERS = ["swing_quant_engine.js", "decision_kernel.js"];
// 0. 每个脚本都必须能通过语法解析（页面脚本不被单元测试加载，语法错只会在浏览器里炸）
{
  const vm = require("vm");
  const files = fs.readdirSync(path.join(ROOT, "assets")).filter((f) => f.endsWith(".js")).map((f) => "assets/" + f).concat(fs.readdirSync(path.join(ROOT, "scripts")).filter((f) => f.endsWith(".js")).map((f) => "scripts/" + f));
  files.forEach((rel) => {
    let err = null;
    try {
      new vm.Script(read(rel).replace(/^#!.*\n/, "\n"), { filename: rel });
    } catch (e) {
      err = e;
    }
    ok(!err, rel + " has a syntax error: " + (err && err.message));
  });
}
// 1. 计划引擎只能由内核调用
assets.filter((f) => OWNERS.indexOf(f) < 0).forEach((f) => {
  const src = stripComments(read("assets/" + f));
  ok(!/computeUnifiedSwingPlan\s*\(/.test(src), f + " must not call computeUnifiedSwingPlan directly (ask GuanChaoKernel)");
  ok(!/guardPriceFor\s*\(/.test(src), f + " must not call guardPriceFor (ask GuanChaoKernel.stopFor)");
});
["scripts/build_elder_standalone.js"].forEach((f) => {
  ok(!/computeUnifiedSwingPlan\s*\(/.test(stripComments(read(f))), f + " must take its levels from the kernel");
});
// 2. 「现价打折当止损」的公式在全站不存在（含引擎）
assets.forEach((f) => {
  const src = stripComments(read("assets/" + f));
  ok(!/0?\.935\s*\*/.test(src), f + " still derives a stop from 6.5% below the live price");
  ok(!/0?\.98\s*\*\s*[\w.]*simMa20/.test(src), f + " still derives a stop from 2% below simMa20");
});
ok(!/guardPriceFor/.test(stripComments(read("assets/swing_quant_engine.js"))), "engine no longer exposes a price-derived guard fallback");
// 3. 个股特判不写死在引擎里
{
  const eng = stripComments(read("assets/swing_quant_engine.js"));
  const from = eng.indexOf("function computeUnifiedSwingPlan");
  const fn = eng.slice(from, eng.indexOf("\n  }\n", from + 10));
  ok(from > 0 && fn.length > 5000, "plan function located");
  ok(!/["']603366["']/.test(fn) && !/["']688121["']/.test(fn), "plan engine has no hard-coded stock codes");
}
// 4. 加载顺序：引擎 → 内核 → 任何视图
{
  const html = read("index.html");
  const at = (name) => html.indexOf("assets/" + name);
  ok(at("decision_kernel.js") > at("swing_quant_engine.js") && at("swing_quant_engine.js") > 0, "kernel loads after the engine");
  ["plan_cadence.js", "guanchao_boards_risk.js", "terminal_ui.js", "v10_controller.js", "coach_daxiao.js", "v340_controller.js", "simple_shell.js"].forEach((f) => {
    ok(at(f) < 0 || at(f) > at("decision_kernel.js"), f + " loads after the kernel");
  });
  ok(/assets\/decision_kernel\.js/.test(read("scripts/build_elder_standalone.js")), "elder standalone build loads the kernel");
}
// 5. 波段 / 短线切换不再暴露给用户（一个账户一个节奏）
{
  const all = assets.map((f) => stripComments(read("assets/" + f))).join("\n") + read("index.html");
  ok(!/data-cadence=/.test(all) && !/gc-cad-seg/.test(all.replace(/\.gc-cad-seg[^{]*\{[^}]*\}/g, "")), "the swing/tactical toggle is gone from the page");
  ok(!/setMode\s*:/.test(stripComments(read("assets/plan_cadence.js"))) && /mode:\s*"SWING"/.test(read("assets/plan_cadence.js")), "cadence is fixed to SWING");
  ok(!/data-switch-cmode/.test(all), "the duplicate chart-mode switch in the plan strip is gone");
}
// 6. 当日禁买锁：任何给出「买点」的地方都要先问内核有没有锁
{
  const ui = stripComments(read("assets/terminal_ui.js"));
  const row = ui.slice(ui.indexOf("n.forEach((e) =>", ui.indexOf("e.allSix")), ui.indexOf("a.forEach((e) =>", ui.indexOf("e.allSix")));
  ok(/6\/6买点/.test(row) && /kLock\(e\)/.test(row), "the legacy buy-signal list asks the kernel for a buy lock before calling something a 买点");
  ok(/buyLock/.test(read("assets/conditional_order_planner.js")), "the conditional-order planner honours the kernel buy lock");
}
console.log("=== KERNEL GUARD SUITE PASSED: " + n + " assertions ===");
