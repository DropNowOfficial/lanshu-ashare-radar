"use strict";
/* 测试辅助：在 vm 沙箱里按 index.html 的顺序加载仓库内置的数据分片，返回 RAW_DATASET（58 股日线 + 指数日线）。 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
let cached = null;
module.exports = function loadDataset() {
  if (cached) return cached;
  const root = path.join(__dirname, "../..");
  const ctx = { window: {} };
  ctx.globalThis = ctx.window;
  vm.createContext(ctx);
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  Array.from(html.matchAll(/<script src="(data\/[^"]+\.js)"/g)).forEach((m) => vm.runInContext(fs.readFileSync(path.join(root, m[1]), "utf8"), ctx));
  cached = ctx.window.RAW_DATASET;
  return cached;
};
