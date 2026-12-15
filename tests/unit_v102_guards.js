#!/usr/bin/env node
"use strict";
/* V10.2 静态门禁：公开仓库不带部署网址、任何目录都不带 README（V10.4 起连同 CLAUDE.md 与 quant_py/ 一起查）；自建因子解释器不许出现 eval / Function；
 * 「六维排雷」在「个股图表」里有直达入口；新模块在页面里按依赖顺序加载。 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

// ---------- 1. README 不许回来；docs/ 与 CHANGELOG 里不许有部署网址 ----------
{
  const top = fs.readdirSync(root);
  ok(!top.some((f) => /^readme(\.|$)/i.test(f)), "README must stay deleted from the public repo (found: " + top.filter((f) => /^readme/i.test(f)).join(",") + ")");
  const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir + "/" + e.name) : [dir + "/" + e.name]));
  const files = walk("docs").filter((f) => /\.(md|tsv|txt|json|html|svg)$/i.test(f)).concat(["CHANGELOG.md"]);
  ok(files.length >= 5, "the guard really walks docs/ (" + files.length + " files)");
  ok(!files.some((f) => /^docs\/.*readme/i.test(f)), "no README under docs/ either");
  const RX = /[a-z0-9-]*\.(pages\.dev|workers\.dev|github\.io)/i;
  for (const f of files) {
    const hit = RX.exec(read(f));
    ok(!hit, f + " must not contain a deployment URL (found '" + (hit && hit[0]) + "'): write 生产主站 / 边缘节点 / 静态镜像");
  }
  // 旧的 Pages 项目代号：整个仓库（文档、测试、脚本、工作流、资源）一处都不许有，文件名也不许带。
  // 这个词在本文件里拆开写，守卫才不会搜到自己。
  const SLUG = new RegExp("wave" + "watch", "i");
  const git = require("child_process").spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const SKIP = new Set([".git", "node_modules"]);
  const walkAll = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (SKIP.has(e.name) ? [] : e.isDirectory() ? walkAll(path.posix.join(dir, e.name)) : [path.posix.join(dir, e.name)]));
  const tracked = git.status === 0 && git.stdout ? git.stdout.split("\0").filter(Boolean) : walkAll(".");
  const present = tracked.filter((f) => fs.existsSync(path.join(root, f)));
  ok(present.length >= 100, "the slug guard really walks the whole repository (" + present.length + " files)");
  for (const dir of ["docs/", "tests/", "scripts/", "assets/", ".github/workflows/"]) ok(present.some((f) => f.startsWith(dir)), "the slug guard covers " + dir);
  const leaks = present.filter((f) => {
    const body = fs.readFileSync(path.join(root, f), "latin1");
    return SLUG.test(f) || SLUG.test(body) || RX.test(f) || RX.test(body);
  });
  ok(leaks.length === 0, "no tracked file may contain a deployment hostname or the old Pages project slug (found in: " + leaks.join(", ") + "): write 生产 Pages 项目 / 边缘 Worker 服务");
  // README 在任何目录都不许出现（说明文档叫 GUIDE.md）；零依赖仓库不带 package.json / node_modules
  const SKIP_ALL = new Set([".git", "node_modules", "__pycache__"]);
  const onDisk = (function walkDisk(dir) {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (SKIP_ALL.has(e.name) ? [] : e.isDirectory() ? walkDisk(path.posix.join(dir, e.name)) : [path.posix.join(dir, e.name)]));
  })(".");
  const everywhere = Array.from(new Set(present.concat(onDisk)));
  const readmes = everywhere.filter((f) => /(^|\/)readme(\.|$)/i.test(f));
  ok(readmes.length === 0, "no README anywhere in the repository, subdirectories included (found: " + readmes.join(", ") + "): name it GUIDE.md");
  const deps = everywhere.filter((f) => /(^|\/)(package(-lock)?\.json|node_modules)(\/|$)/.test(f));
  ok(deps.length === 0, "the repository stays zero-dependency: no package.json / node_modules (found: " + deps.join(", ") + ")");
  // CLAUDE.md 与 quant_py/ 同样不许带部署网址；CLAUDE.md 必须短
  ok(fs.existsSync(path.join(root, "CLAUDE.md")), "CLAUDE.md exists at the repository root");
  const claude = read("CLAUDE.md");
  ok(claude.split("\n").length <= 40, "CLAUDE.md stays under 40 lines (" + claude.split("\n").length + ")");
  ok(/node tests\/run_all\.js/.test(claude) && /sync_worker\.js --check/.test(claude) && /unittest discover -s quant_py\/tests/.test(claude), "CLAUDE.md lists the local test commands");
  ok(!/https?:\/\//i.test(claude), "CLAUDE.md carries no URL at all");
  const extra = ["CLAUDE.md"].concat(everywhere.filter((f) => /^quant_py\//.test(f) && /\.(md|py|json|txt)$/i.test(f)));
  ok(extra.length >= 5 && extra.includes("quant_py/GUIDE.md"), "the URL guard covers CLAUDE.md and quant_py/ (" + extra.length + " files)");
  for (const f of extra) {
    const hit = RX.exec(read(f));
    ok(!hit, f + " must not contain a deployment URL (found '" + (hit && hit[0]) + "')");
    ok(!SLUG.test(read(f)), f + " must not contain the old project slug");
  }
  // 运行时路由不受影响：账本接口照旧知道去哪
  ok(/PROD_API_ORIGIN/.test(read("assets/ashare_ledger.js")), "functional runtime routing in ashare_ledger.js is left intact");
}
// ---------- 2. 公式解释器：零 eval、零 Function ----------
{
  const src = read("assets/factor_forge.js");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  ok(!/\beval\s*\(/.test(code) && !/\bFunction\s*\(/.test(code) && !/new\s+Function/.test(code), "factor_forge.js never calls eval / Function");
  ok(!/setTimeout\s*\(\s*["'`]|setInterval\s*\(\s*["'`]|import\s*\(/.test(code), "no string timers or dynamic import either");
  for (const f of ["assets/quant_lab.js", "assets/backtest_view.js"]) {
    const c = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    ok(!/\beval\s*\(/.test(c) && !/new\s+Function/.test(c), f + " never calls eval / Function");
  }
}
// ---------- 3. 六维排雷在「个股图表」里直达，持仓卡上的三颗按钮还在 ----------
{
  const S = require(path.join(root, "assets/simple_shell.js"));
  const core = (S && S.core) || globalThis.GuanChaoShell.core;
  const chart = core.DESTINATIONS.find((d) => d.key === "chart");
  const risk = core.DESTINATIONS.find((d) => d.key === "risk");
  const labels = chart.views.map((v) => v.label).join(" · ");
  ok(labels === "图表 · 六维排雷 · 量化因子 · 回测 · 全池扫描", "chart sub-bar reads 图表 · 六维排雷 · 量化因子 · 回测 · 全池扫描 (got " + labels + ")");
  ok(chart.views.some((v) => v.id === "viewRisk") && risk.views.some((v) => v.id === "viewRisk"), "viewRisk is reachable from both destinations");
  ok(core.destOf("viewRisk") === "risk", "with no context the risk page still belongs to 双舱持仓与风控");
  ok(core.destOf("viewRisk", "chart") === "chart" && core.destOf("viewRisk", "risk") === "risk", "opened from 个股图表 it stays in 个股图表 (no detour)");
  ok(core.destOf("viewRisk", "brief") === "risk" && core.destOf("viewChart", "risk") === "chart" && core.destOf("viewBrief", "chart") === "brief", "a view that lives in one destination ignores the context");
  const v340 = read("assets/v340_controller.js");
  ok(/📈 日K点位线/.test(v340) && /⚡ 实时分时盯盘/.test(v340) && /🛡 六维排雷/.test(v340), "the three buttons on the holding card are kept");
  ok(/data-risk-here/.test(v340) && /rUnifiedSwingPlanBox/.test(v340), "the right-rail plan card carries a one-click 六维排雷 button");
}
// ---------- 4. 新模块按依赖顺序加载；两份 Worker 一致 ----------
{
  const html = read("index.html");
  const at = (s) => html.indexOf('src="' + s + '"');
  ok(at("assets/factor_forge.js") > at("assets/swing_quant_engine.js") && at("assets/factor_forge.js") < at("assets/quant_lab.js"), "factor_forge.js loads after the engine and before the lab");
  ok(at("assets/backtest_view.js") > at("assets/decision_kernel.js") && at("assets/backtest_view.js") < at("assets/terminal_ui.js"), "backtest_view.js loads after the kernel and before the terminal");
  ok(read("worker.js") === read("_worker.js"), "worker.js and _worker.js are byte-identical");
  ok(/id="equityCanvas"/.test(html) && /id="btMode"/.test(html) && /id="btTeach"/.test(html), "the backtest page carries the canvas, the mode toggle and the teaching fold");
  ok(/id="gcForge"/.test(html), "the quant-lab page carries the factor workshop");
  for (const v of ["viewQuantLab", "viewBacktest", "viewScreener"]) {
    ok(new RegExp('data-view="' + v + '"[^>]*data-gc-tucked="lab"').test(html), v + " is tucked under the lab fold by default");
  }
  ok(/id:\s*"gcLabToggle"/.test(read("assets/simple_shell.js")) && /gc-lab-open/.test(read("assets/simple_shell.css")), "simple_shell mounts #gcLabToggle to expand/collapse tucked lab tabs");
}
console.log("V10.2 guards: " + n + " assertions passed");
