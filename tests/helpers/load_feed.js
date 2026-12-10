"use strict";
/* 测试辅助：在 vm 沙箱里加载主站的行情解析层（symbol_resolver + feed_engine），返回 LanShuFeed。
 * 用它把 fixtures 里的真实腾讯 L1 报文解析成页面上流通的同一种行情对象，不另写一份解析。 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
module.exports = function loadFeed() {
  const quiet = { log() {}, info() {}, warn() {}, error() {}, debug() {} };
  const sandbox = { window: { location: { origin: "http://127.0.0.1", protocol: "http:", hostname: "127.0.0.1" } }, document: { readyState: "loading", addEventListener() {}, getElementById() { return null; }, querySelectorAll() { return []; }, createElement() { return {}; } }, setTimeout() {}, setInterval() {}, console: quiet };
  sandbox.globalThis = sandbox.window;
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  ["assets/symbol_resolver.js", "assets/feed_engine.js"].forEach((rel) => vm.runInContext(fs.readFileSync(path.join(__dirname, "../..", rel), "utf8"), sandbox, { filename: rel }));
  return sandbox.window.LanShuFeed;
};
