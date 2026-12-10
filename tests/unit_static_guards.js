/* 静态守卫：批次一/二的硬伤不得回潮（GC-01/04/05/08 与红线 4） */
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
const read = (f) => fs.readFileSync(path.join(root, f), "utf-8");
const html = read("index.html");
const shipped = ["index.html", "worker.js", ...fs.readdirSync(path.join(root, "assets")).filter((f) => /\.(js|css)$/.test(f) && f !== "guanchao_art.js").map((f) => "assets/" + f)];

// GC-04：口号与写死点位
for (const f of shipped) {
  const s = read(f);
  for (const w of ["W底", "W 底", "双脚坐标", "左脚 3455", "颈线 3674"]) ok(!s.includes(w), f + " must not contain '" + w + "'");
}
for (const f of ["assets/terminal_ui.js", "assets/v340_controller.js", "assets/chart_pipeline.js", "index.html"]) {
  const s = read(f);
  for (const lit of ["3674.49", "3455.04", "3440", "3695"]) ok(!s.includes(lit), f + " must not hardcode index level " + lit);
}
// GC-08：不得再劫持 Canvas 原型
for (const f of shipped.filter((x) => x.endsWith(".js"))) {
  const s = read(f);
  ok(!/\.clearRect\s*=[^=]/.test(s), f + " must not monkeypatch clearRect");
  ok(!s.includes("__gcHooked"), f + " must not carry the old hook flag");
}
// GC-01：指数标识一律带交易所前缀
ok(!/data-idx="\d{6}"/.test(html), "index chips use prefixed keys");
ok(!/id="idxPx_\d{6}"/.test(html), "index price ids use prefixed keys");
for (const k of ["sh000001", "sz399001", "sz399006", "sh000300"]) ok(html.includes('data-idx="' + k + '"'), "index chip " + k);
// GC-02：默认零遮挡读数条 + 浮窗三档
ok(html.includes('id="ohlcStrip"') && html.includes('id="tipModeGroup"'), "HUD strip and tip mode group present");
// GC-05 / GC-06：常驻教程入口与脚本顺序
ok(html.includes('id="btnTutorial"') && html.includes("? 教程"), "permanent tutorial button");
const order = ["assets/symbol_resolver.js", "assets/feed_engine.js", "assets/chart_pipeline.js", "assets/terminal_ui.js", "assets/coach_daxiao.js", "assets/spotlight_tutorial.js"].map((s) => html.indexOf('src="' + s + '"'));
ok(order.every((i) => i > 0) && order.every((v, i) => i === 0 || v > order[i - 1]), "script load order");
const coach = read("assets/coach_daxiao.js");
ok(coach.includes("讲堂已停靠至屏幕右缘 · ") && coach.includes("撤销") && coach.includes("DOCK_TOAST_MS = 3e3"), "dock toast copy and 3s timer");
const css = read("assets/guanchao_v400.css");
ok(/\.gc-dock-tab\{[^}]*width:6px;height:48px/.test(css), "dock tab is 6px × 48px");
ok(css.includes("rgba(10,14,20,.74)") && /\.gc-tut-hole\{[^}]*border-radius:8px/.test(css), "spotlight mask colour and 8px radius");
// 红线 4：全站文案无确定性承诺
for (const f of shipped) {
  const s = read(f);
  for (const w of ["稳赚", "必涨", "包赚", "躺赢", "保证盈利"]) ok(!s.includes(w), f + " must not promise outcomes: " + w);
}
// 评审修补：口令进请求头前必须规范化；冲突草稿按钮在没有草稿时真的隐藏；长辈卡先判破位再夸趋势
{
  const tu = read("assets/terminal_ui.js");
  ok(tu.includes("LG.normalizePin(") && !/setItem\(PIN_KEY,\s*pin\.trim\(\)\)/.test(tu), "PIN is normalised before it is stored");
  ok(tu.includes("草稿也没能存下"), "a failed draft save is reported, not claimed as saved");
  ok(tu.indexOf("现价已经低于安心保护价") > 0 && tu.indexOf("现价已经低于安心保护价") < tu.indexOf("趋势健康向上（已站稳5日与20日均线）"), "elder card checks the guard price before praising the trend");
  ok(/#btnRestoreConflict\[hidden\]\{display:none/.test(read("assets/simple_shell.css")), "restore button honours [hidden]");
  // 底部信号列表里的止损和计划里的止损必须是同一个数
  ok(!/持\$\{n\.shares\}股[^`]*止损\$\{l\(a\)\}/.test(tu) && tu.includes("止损${l(planStop(s, n))}"), "signal list quotes the plan's stop, not a second rule");
  const v3 = read("assets/v340_controller.js");
  ok(!/n\.hasHolding \? " \((卖|减)" \+ n\.trimLots/.test(v3), "plan banner never prints '卖 0 股'");
}
console.log("=== STATIC GUARD SUITE PASSED: " + n + " assertions ===");
