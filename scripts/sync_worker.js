#!/usr/bin/env node
"use strict";
/* 同源同步器：
 * 1. 默认模式（仓库提交与 CI `node scripts/sync_worker.js --check`）：在生成区写入零重复的 Node 同构加载桩，
 *    使 worker.js 与 _worker.js 字节完全一致且体积保持在 ~112KB；
 * 2. 边缘打包模式（Cloudflare Pages 构建命令 `node scripts/sync_worker.js --bundle-edge`）：
 *    在无打包器的边缘构建容器内把全部共用模块整份内联进 worker.js 与 _worker.js，并剥离 CommonJS 分支以适配纯 ESM 边缘直出。 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

const INLINED_MODULES = [
  { name: "symbol_resolver", file: "assets/symbol_resolver.js", constName: "GuanChaoSymbols" },
  { name: "swing_quant_engine", file: "assets/swing_quant_engine.js", whole: true },
  { name: "decision_kernel", file: "assets/decision_kernel.js", whole: true },
  { name: "family_kernel_ext", file: "assets/family_kernel_ext.js", whole: true },
  { name: "factor_forge", file: "assets/factor_forge.js", whole: true },
  { name: "paper_sim", file: "assets/paper_sim.js", whole: true }
];

function extractCore(source, file) {
  const begin = source.indexOf("/* @core:begin */");
  const end = source.indexOf("/* @core:end */");
  if (begin < 0 || end < 0 || end <= begin) throw new Error(file + " 缺少 @core:begin / @core:end 标记");
  return source.slice(begin + "/* @core:begin */".length, end).replace(/^\n+/, "").replace(/\s+$/, "");
}

function stripCjsForEsmEdge(code) {
  return code
    .replace(/require\(["']\.\/decision_kernel\.js["']\)/g, "root.GuanChaoKernel")
    .replace(/typeof\s+module\s*===\s*["']object["']\s*&&\s*module\.exports/g, "false");
}

function renderEdgeBlock(mod) {
  const source = stripCjsForEsmEdge(fs.readFileSync(path.join(ROOT, mod.file), "utf8"));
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

function renderCompactNodeBlock(mod) {
  const srcHash = require("crypto").createHash("sha256").update(fs.readFileSync(path.join(ROOT, mod.file))).digest("hex").slice(0, 16);
  if (!mod.whole) {
    return (
      "/* @generated:" + mod.name + ":begin — sha256:" + srcHash + " */\n" +
      "const " + mod.constName + " = (() => {\n" +
      "  if (typeof globalThis." + mod.constName + " === \"object\" && globalThis." + mod.constName + ") return globalThis." + mod.constName + ";\n" +
      "  const r0 = typeof require === \"function\" ? require : process.mainModule.require;\n" +
      "  const mMod = r0(\"module\"), pMod = r0(\"path\");\n" +
      "  return mMod.createRequire(pMod.resolve(process.cwd(), \"worker.js\"))(\"./" + mod.file + "\");\n" +
      "})();\n" +
      "/* @generated:" + mod.name + ":end */"
    );
  }
  return (
    "/* @generated:" + mod.name + ":begin — sha256:" + srcHash + " */\n" +
    "if (typeof process !== \"undefined\" && process.versions && process.versions.node) {\n" +
    "  const r0 = typeof require === \"function\" ? require : process.mainModule.require;\n" +
    "  const mMod = r0(\"module\"), pMod = r0(\"path\");\n" +
    "  mMod.createRequire(pMod.resolve(process.cwd(), \"worker.js\"))(\"./" + mod.file + "\");\n" +
    "}\n" +
    "/* @generated:" + mod.name + ":end */"
  );
}

function ensureMarkers(workerSource) {
  let out = workerSource;
  if (!/\/\* @generated:family_kernel_ext:begin/.test(out)) {
    out = out.replace(
      "/* @generated:decision_kernel:end */",
      "/* @generated:decision_kernel:end */\n/* @generated:family_kernel_ext:begin */\n/* @generated:family_kernel_ext:end */"
    );
  }
  return out;
}

function syncWorkerSource(workerSource, bundleEdge) {
  let out = ensureMarkers(workerSource);
  INLINED_MODULES.forEach((mod) => {
    const re = new RegExp("/\\* @generated:" + mod.name + ":begin[\\s\\S]*?/\\* @generated:" + mod.name + ":end \\*/");
    if (!re.test(out)) throw new Error("worker.js 缺少 @generated:" + mod.name + " 占位区段");
    out = out.replace(re, () => (bundleEdge ? renderEdgeBlock(mod) : renderCompactNodeBlock(mod)));
  });
  return out;
}

function main() {
  const check = process.argv.includes("--check");
  const bundleEdge = process.argv.includes("--bundle-edge");
  const workerPath = path.join(ROOT, "worker.js");
  const pagesPath = path.join(ROOT, "_worker.js");
  const current = fs.readFileSync(workerPath, "utf8");
  let next = syncWorkerSource(current, bundleEdge);
  // Cloudflare Pages 的构建容器（CF_PAGES=1）出的是公开版：打开开关，并把不该挂到网上的目录从本次上传里删掉
  const pagesBuild = bundleEdge && process.env.CF_PAGES === "1";
  if (pagesBuild) {
    const flag = "const PUBLIC_BUILD = false;";
    if (!next.includes(flag)) throw new Error("找不到 PUBLIC_BUILD 开关，拒绝构建（否则公开站会读到真实账本）");
    next = next.replace(flag, "const PUBLIC_BUILD = true;");
    for (const p of ["docs", "tests", "quant_py", "dist", ".github", "CHANGELOG.md", "CLAUDE.md"]) {
      fs.rmSync(path.join(ROOT, p), { recursive: true, force: true });
    }
  }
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
