"use strict";
/* 长辈看盘台两套测试共用的夹具：纯 Node 套件（tests/unit_elder_standalone.js）与真浏览器验收
 * （tests/e2e/elder_standalone_smoke.js）读同一份报文与演示持仓，两边不会各抄一份而漂移。 */
const CN_NAME = "观潮-长辈看盘台.html";
const ASCII_NAME = "guanchao-elder.html";
const PINNED = "2026-12-09T10:30:00Z"; // 北京时间 2026-12-09 18:30

// 报文按 feed_engine.parseTencentQuote 读取的槽位填（与 stress_test_v320 的夹具写法一致）。
function txLine(o) {
  const f = new Array(55).fill("0");
  f[0] = o.market || "51";
  f[1] = o.name;
  f[2] = o.code;
  f[3] = o.price;
  f[4] = o.prev;
  f[5] = o.open;
  f[6] = o.vol;
  f[29] = "";
  f[30] = o.time;
  f[31] = o.chg;
  f[32] = o.pct;
  f[33] = o.high;
  f[34] = o.low;
  if (o.up) f[47] = o.up;
  if (o.down) f[48] = o.down;
  return f.join("~");
}
// 2026-12-09 收盘：与仓库内置日线末根一致（金螳螂 4.63 → 4.42，许继电气 26.17 → 26.25）。
const LINE_JTL = txLine({ name: "金螳螂", code: "002081", price: "4.42", prev: "4.63", open: "4.58", vol: "1825714", time: "20261209150003", chg: "-0.21", pct: "-4.54", high: "4.63", low: "4.36", up: "5.09", down: "4.17" });
const LINE_XJ = txLine({ name: "许继电气", code: "000400", price: "26.25", prev: "26.17", open: "26.20", vol: "169099", time: "20261209150003", chg: "0.08", pct: "0.31", high: "26.51", low: "25.95", up: "28.79", down: "23.55" });
const LINE_SSE = txLine({ market: "1", name: "上证指数", code: "000001", price: "3635.07", prev: "3639.44", open: "3638.00", vol: "455226318", time: "20261209150003", chg: "-4.37", pct: "-0.12", high: "3645.12", low: "3621.50" });
// 演示持仓：股数与成本是演示假设
const DEMO_PORTFOLIO = { holdings: [{ code: "002081", name: "金螳螂", shares: 3000, cost: 4.58 }, { code: "000400", name: "许继电气", shares: 600, cost: 26.41 }] };

module.exports = { CN_NAME, ASCII_NAME, PINNED, txLine, LINE_JTL, LINE_XJ, LINE_SSE, DEMO_PORTFOLIO };
