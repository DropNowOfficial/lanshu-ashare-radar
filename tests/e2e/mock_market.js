"use strict";
/* 端到端测试共用：把浏览器直连的行情请求换成 2026-12-10 的真实抓取样本，其余一切非本机请求掐掉。
 * 这样页面在沙箱里也能跑出「有实时行情」的状态，而且测试绝不出本机。 */
const fs = require("fs");
const path = require("path");
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/live_20261210.json"), "utf8"));
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;
const gbkMap = {};
{
  const dec = new TextDecoder("gbk");
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    for (let lo = 0x40; lo <= 0xfe; lo++) {
      if (lo === 0x7f) continue;
      const ch = dec.decode(Uint8Array.from([hi, lo]));
      if (ch.length === 1 && ch !== "�" && !gbkMap[ch]) gbkMap[ch] = [hi, lo];
    }
  }
}
function gbk(str) {
  const bytes = [];
  for (const ch of str) {
    if (ch.charCodeAt(0) < 0x80) bytes.push(ch.charCodeAt(0));
    else if (gbkMap[ch]) bytes.push(gbkMap[ch][0], gbkMap[ch][1]);
    else bytes.push(0x3f);
  }
  return Buffer.from(bytes);
}
/* opts.quotes: 额外或覆盖的行情串 { sym: rawLine }；opts.live=false 时行情也不给（模拟断网） */
async function installMarket(page, opts) {
  const o = opts || {};
  const lines = Object.assign({}, FIX.quotes, o.quotes || {});
  const stats = { foreign: [], quoteHits: 0 };
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (LOCAL.test(url) || /^(data|blob|about):/.test(url)) return route.continue();
    if (o.live !== false && /^https:\/\/qt\.gtimg\.cn\/q=/.test(url)) {
      const syms = url.split("q=")[1].split("?")[0].split(",");
      stats.quoteHits++;
      const body = Buffer.concat(syms.map((s) => gbk((lines[s] ? "v_" + s + '="' + lines[s] + '";' : "v_pv_none_match=\"1\";") + "\n")));
      return route.fulfill({ status: 200, contentType: "application/javascript; charset=GBK", body });
    }
    stats.foreign.push(url);
    return route.abort();
  });
  return stats;
}
module.exports = { FIX, LOCAL, gbk, installMarket };
