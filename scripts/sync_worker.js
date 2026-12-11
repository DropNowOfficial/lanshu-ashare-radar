#!/usr/bin/env node
"use strict";
/* 把前后端共用的纯逻辑模块内联进 worker.js，再把 worker.js 原样复制成 _worker.js。
 *
 * 为什么不用 import：_worker.js 走 Cloudflare Pages 高级模式，仓库没有构建步骤，
 * 两个入口都必须是不依赖打包器的单文件。于是"唯一实现"放在 assets/ 下，
 * 这里负责把标记区段生成进去，并由测试用 --check 保证没人手改生成区。
 *
 * 用法：node scripts/sync_worker.js          写入
 *       node scripts/sync_worker.js --check  只校验，有漂移则以非零码退出 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

// name → { 源文件, worker 内的常量名 }
// whole: true → 整个文件原样内联（这些模块本身就是同构的 UMD / IIFE，执行后把自己挂到 globalThis 上）；
// 边缘模拟盘要用和页面完全相同的决策内核、因子引擎、公式解释器，所以不摘片段、不另写一份。顺序即依赖顺序。
const INLINED_MODULES = [
  { name: "symbol_resolver", file: "assets/symbol_resolver.js", constName: "GuanChaoSymbols" },
  { name: "swing_quant_engine", file: "assets/swing_quant_engine.js", whole: true },
  { name: "decision_kernel", file: "assets/decision_kernel.js", whole: true },
  { name: "factor_forge", file: "assets/factor_forge.js", whole: true },
  { name: "paper_sim", file: "assets/paper_sim.js", whole: true }
];

function extractCore(source, file) {
  const begin = source.indexOf("/* @core:begin */");
  const end = source.indexOf("/* @core:end */");
  if (begin < 0 || end < 0 || end <= begin) throw new Error(file + " 缺少 @core:begin / @core:end 标记");
  return source.slice(begin + "/* @core:begin */".length, end).replace(/^\n+/, "").replace(/\s+$/, "");
}

function renderBlock(mod) {
  const source = fs.readFileSync(path.join(ROOT, mod.file), "utf8");
  if (mod.whole) {
    return (
      "/* @generated:" + mod.name + ":begin — 由 scripts/sync_worker.js 从 " + mod.file + " 整份生成，勿在此处手改 */\n" +
      ";" + source.replace(/^"use strict";\n/, "").replace(/\s+$/, "") + "\n" +
      "/* @generated:" + mod.name + ":end */"
    );
  }
  const core = extractCore(source, mod.file);
  return (
    "/* @generated:" + mod.name + ":begin — 由 scripts/sync_worker.js 从 " + mod.file + " 生成，勿在此处手改 */\n" +
    "const " + mod.constName + " = (function () {\n" + core + "\n})();\n" +
    "/* @generated:" + mod.name + ":end */"
  );
}

function syncWorkerSource(workerSource) {
  let out = workerSource;
  INLINED_MODULES.forEach((mod) => {
    const re = new RegExp("/\\* @generated:" + mod.name + ":begin[\\s\\S]*?/\\* @generated:" + mod.name + ":end \\*/");
    if (!re.test(out)) throw new Error("worker.js 缺少 @generated:" + mod.name + " 占位区段");
    out = out.replace(re, () => renderBlock(mod));
  });
  return out;
}

function main() {
  const check = process.argv.includes("--check");
  const workerPath = path.join(ROOT, "worker.js");
  const pagesPath = path.join(ROOT, "_worker.js");
  const current = fs.readFileSync(workerPath, "utf8");
  const next = syncWorkerSource(current);
  const pagesCurrent = fs.existsSync(pagesPath) ? fs.readFileSync(pagesPath, "utf8") : null;
  const drift = [];
  if (next !== current) drift.push("worker.js 的生成区段与源模块不一致");
  if (pagesCurrent !== next) drift.push("_worker.js 与 worker.js 不一致");
  if (check) {
    if (drift.length) {
      console.error("sync_worker --check 失败：" + drift.join("；"));
      process.exit(1);
    }
    console.log("sync_worker --check 通过");
    return;
  }
  if (next !== current) fs.writeFileSync(workerPath, next, "utf8");
  if (pagesCurrent !== next) fs.writeFileSync(pagesPath, next, "utf8");
  console.log(drift.length ? "已同步：" + drift.join("；") : "无需同步");
}

if (require.main === module) main();
module.exports = { syncWorkerSource, extractCore, INLINED_MODULES };
