#!/usr/bin/env node
"use strict";
/* 简洁外壳的纯逻辑：全局搜索怎么排、周期快捷栏怎么映射到原有的两组按钮、最近看过怎么记。
 * DOM 部分靠真机截图验收，这里只管不依赖浏览器的规则。 */
const path = require("path");
require(path.join(__dirname, "../assets/simple_shell.js"));
const core = globalThis.GuanChaoShell && globalThis.GuanChaoShell.core;
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + " — got " + JSON.stringify(a));
ok(core && typeof core.rankSearch === "function", "GuanChaoShell.core.rankSearch 存在");

const POOL = [
  { code: "600941", name: "中国移动", sector: "通信" },
  { code: "300760", name: "迈瑞医疗", sector: "医药生物" },
  { code: "600276", name: "恒瑞医药", sector: "医药生物" },
  { code: "600036", name: "招商银行", sector: "银行" },
  { code: "601398", name: "工商银行", sector: "银行" },
  { code: "000400", name: "许继电气", sector: "电力设备" },
  { code: "002081", name: "金螳螂", sector: "建筑装饰" },
  { code: "600519", name: "贵州茅台", sector: "食品饮料" },
  { code: "510880", name: "红利ETF", sector: "ETF" },
  { code: "603760", name: "测试甲", sector: "医药生物" },
];
const CTX = { holdings: ["002081", "000400"], stars: ["600941", "600519"], recent: ["300760", "002081"] };
const codes = (r) => r.filter((x) => x.type === "stock").map((x) => x.code);

// 1) 空查询：持仓 → 最近看过 → 自选，不重复
let r = core.rankSearch("", POOL, CTX);
eq(codes(r), ["002081", "000400", "300760", "600941", "600519"], "空查询顺序：持仓、最近、自选");
eq(r.map((x) => x.group), ["持仓", "持仓", "最近看过", "自选", "自选"], "空查询分组标签");
ok(r.every((x) => x.type === "stock"), "空查询不出现接入动作");
r = core.rankSearch("   ", POOL, CTX);
ok(r.length === 5, "只有空格等同空查询");
r = core.rankSearch("", POOL, { holdings: [], stars: [], recent: ["999999"] });
eq(codes(r), [], "最近看过里已不在池内的代码不显示");

// 2) 代码：完全相等 > 前缀 > 包含
r = core.rankSearch("600519", POOL, CTX);
eq(codes(r), ["600519"], "完整代码唯一命中");
ok(!r.some((x) => x.type === "add"), "池内已有的代码不提示接入");
r = core.rankSearch("6000", POOL, CTX);
eq(codes(r), ["600036"], "代码前缀命中");
r = core.rankSearch("760", POOL, CTX);
eq(codes(r), ["300760", "603760"], "代码包含命中，最近看过的排前");
r = core.rankSearch("60", POOL, CTX);
ok(codes(r)[0] === "600941" && codes(r)[1] === "600519", "同为前缀命中时自选排前：" + codes(r).join(","));

// 3) 名称：包含即命中，持仓 > 最近 > 自选 > 其余；名称命中排在板块命中之前
r = core.rankSearch("医", POOL, CTX);
eq(codes(r), ["300760", "600276", "603760"], "名称命中优先于板块命中，最近看过的排前");
eq(r.map((x) => x.match), ["name", "name", "sector"], "命中类型");
r = core.rankSearch("银行", POOL, CTX);
eq(codes(r), ["600036", "601398"], "名称包含");
r = core.rankSearch("许继", POOL, CTX);
ok(r[0].code === "000400" && r[0].group === "持仓", "持仓命中带分组");
r = core.rankSearch("etf", POOL, CTX);
eq(codes(r), ["510880"], "字母不分大小写");
r = core.rankSearch(" 茅台 ", POOL, CTX);
eq(codes(r), ["600519"], "首尾空格忽略");

// 4) 池里没有：6 位代码或 2 字以上名称给出「接入」动作；其余给空
r = core.rankSearch("601012", POOL, CTX);
eq(r, [{ type: "add", query: "601012" }], "池外 6 位代码 → 接入");
r = core.rankSearch("隆基", POOL, CTX);
eq(r, [{ type: "add", query: "隆基" }], "池外名称 → 接入");
r = core.rankSearch("隆", POOL, CTX);
eq(r, [], "单字无命中不给接入");
r = core.rankSearch("6010", POOL, CTX);
eq(r, [], "不足 6 位的池外代码不给接入");
r = core.rankSearch("6005", POOL, CTX);
ok(codes(r).length === 1 && !r.some((x) => x.type === "add"), "有命中时不追加接入");

// 5) 上限
const big = [];
for (let i = 0; i < 60; i++) big.push({ code: "6" + String(10000 + i), name: "甲" + i, sector: "x" });
ok(core.rankSearch("6", big, {}).length === 12, "最多 12 条");
ok(core.rankSearch("6", big, {}, 5).length === 5, "上限可传");

// 6) 周期快捷栏：一排按钮 ←→ 原有「模式」「周期」两组
eq(core.QUICK_PRIMARY.map((x) => x.key), ["minute", "5d", "day", "week", "month"], "主按钮顺序");
eq(core.QUICK_MINUTES.map((x) => x.key), ["15m", "30m", "60m"], "分钟档");
ok(core.quickKey("minute", "day") === "minute", "分时模式 → minute");
ok(core.quickKey("minute", "week") === "minute", "分时模式下不看周期");
ok(core.quickKey("kline", "week") === "week", "K线模式 → 当前周期");
ok(core.quickKey("kline", "30m") === "30m", "分钟周期");
ok(core.quickKey("kline", "") === "day" && core.quickKey("kline", "weird") === "day", "未知周期回落日K");
eq(core.quickActions("minute"), [{ group: "cmode", value: "minute" }], "分时只切模式");
// 五日是「五日分时」：主程序会把图强制切到分时模式，快捷栏仍应点亮「五日」而不是「分时」
ok(core.quickKey("minute", "5d") === "5d" && core.quickKey("kline", "5d") === "5d", "周期为五日时，不论模式都算五日");
eq(core.quickActions("5d"), [{ group: "period", value: "5d" }], "五日只点周期（不先切回K线，避免来回闪）");
eq(core.quickActions("minute", "5d"), [{ group: "period", value: "day" }, { group: "cmode", value: "minute" }], "从五日切到当日分时：先离开五日，再切分时");
eq(core.quickActions("minute", "week"), [{ group: "cmode", value: "minute" }], "不在五日时分时仍只切模式");
eq(core.quickActions("week"), [{ group: "cmode", value: "kline" }, { group: "period", value: "week" }], "周K = 切回K线 + 周期");
eq(core.quickActions("15m"), [{ group: "cmode", value: "kline" }, { group: "period", value: "15m" }], "15 分钟");
eq(core.quickActions("nope"), [], "未知键不动作");
ok(core.quickLabel("30m") === "30分" && core.quickLabel("day") === "日K" && core.quickLabel("minute") === "分时", "按钮文案");

// 7) 最近看过
eq(core.pushRecent(["a", "b"], "b", 8), ["b", "a"], "重复的提到最前");
eq(core.pushRecent(["a", "b", "c"], "d", 3), ["d", "a", "b"], "超出上限丢最旧");
eq(core.pushRecent(null, "x", 8), ["x"], "空列表");
eq(core.pushRecent(["a"], "", 8), ["a"], "空代码不记");

// ---- 三个去处：十二个视图各归一处，一个都不丢 ----
{
  const fs = require("fs");
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const D = core.DESTINATIONS;
  ok(Array.isArray(D) && D.length === 3, "正好三个去处");
  eq(D.map((d) => d.label), ["今晚简报", "个股图表", "双舱持仓与风控"], "去处的名字和顺序");
  eq(D.map((d) => d.home), ["viewBrief", "viewChart", "viewPortfolio"], "每个去处的首页");
  const panels = Array.from(html.matchAll(/class="view-panel[^"]*" id="(view\w+)"/g)).map((m) => m[1]);
  const tabs = Array.from(html.matchAll(/class="c-tab[^"]*" data-view="(view\w+)"/g)).map((m) => m[1]);
  ok(panels.length === 12 && panels.indexOf("viewBrief") >= 0, "页面上有 12 个视图面板，含今晚简报：" + panels.length);
  eq(tabs.slice().sort(), panels.slice().sort(), "每个面板都有自己的标签按钮（主程序靠它切视图）");
  const all = D.reduce((acc, d) => acc.concat(d.views.filter((v) => !v.alias).map((v) => v.id)), []);
  eq(all.slice().sort(), panels.slice().sort(), "每个面板恰好有一个本体去处：没有孤儿，也没有重复");
  // V10.2：直达入口（alias）只能指向别的去处里已有的面板，而且全站只有排雷页这一个
  const aliases = D.reduce((acc, d) => acc.concat(d.views.filter((v) => v.alias).map((v) => d.key + ":" + v.id)), []);
  eq(aliases, ["chart:viewRisk"], "唯一的直达入口：个股图表里的六维排雷");
  ok(D.every((d) => d.views[0].id === d.home && d.views.every((v) => v.label && v.label.length <= 6)), "首页排第一；每个分区有短名字");
  ok(core.destOf("viewStress") === "risk" && core.destOf("viewV10") === "risk" && core.destOf("viewRisk") === "risk", "压力推演 / 账户与双舱 / 风险排雷 → 双舱持仓与风控");
  ok(core.destOf("viewQuantLab") === "chart" && core.destOf("viewBacktest") === "chart" && core.destOf("viewScreener") === "chart", "量化因子 / 回测 / 全池扫描 → 个股图表");
  ok(core.destOf("viewMacroAuction") === "brief" && core.destOf("viewThemes") === "brief" && core.destOf("viewNews") === "brief", "外盘 / 板块 / 快讯 → 今晚简报");
  ok(core.destOf("nope") === null, "不认识的视图不归类");
  // 旧版「专业布局」把十一个标签全部摊开，和三个去处冲突：入口与存储键都不该再有
  const src = fs.readFileSync(path.join(__dirname, "../assets/simple_shell.js"), "utf8");
  ok(!/gcShellToggle|专业布局|guanchao_ui_mode_v1|gcTabMoreBtn/.test(src), "没有「专业布局」开关，也没有「更多」菜单");
  ok(/<script src="assets\/tonight_brief\.js"><\/script>/.test(html) && /<script src="assets\/brief_view\.js"><\/script>/.test(html) && /assets\/brief\.css/.test(html), "简报的模块、版式、样式都已挂上");
}
console.log("[simple shell] ALL PASSED — " + n + " assertions");
