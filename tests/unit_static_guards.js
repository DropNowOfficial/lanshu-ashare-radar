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
  const vc = read("assets/vault_client.js");
  ok(/const pin = LG\.normalizePin\(rawPin\);[\s\S]{0,400}storage\.set\(PIN_KEY, pin\)/.test(vc) && (vc.match(/storage\.set\(PIN_KEY/g) || []).length === 1, "PIN is normalised before it is stored, and stored in exactly one place");
  ok(!/PIN_KEY|guanchao_admin_pin/.test(tu) && !/PIN_KEY|guanchao_admin_pin/.test(read("assets/vault_view.js")), "only the vault client touches the stored PIN");
  ok(tu.includes("草稿也没能存下"), "a failed draft save is reported, not claimed as saved");
  // 原断言：破位判断排在“趋势健康向上”那句夸奖之前。夸奖整句已删，换成更严的：破位判断仍在最前，其后只能是内核剧本，夸奖句不许再出现。
  const iBreach = tu.indexOf("现价已经低于安心保护价");
  // V10.1.1：行情对象先取成 row（抬头的保护价和下面的剧本共用同一份），所以这里找的是 elderScript(row,
  const iScript = tu.indexOf(": elderScript(row,");
  ok(iBreach > 0 && iScript > iBreach, "elder card checks the guard price first, then hands over to the kernel playbook");
  ok(!tu.includes("趋势健康向上") && !tu.includes("安心持有；"), "elder card no longer praises the trend at all");
  ok(/guard = elderGuardPrice\(pb, i\)/.test(tu) && /安心防守保护价：[^\n]{0,80}\$\{l\(guard\)\}/.test(tu) && (tu.match(/G\.playbookFor\(/g) || []).length === 1, "elder card header prints the guard taken from the same playbook the script below it prints (one playbook call, one number)");
  ok(!tu.includes("单飞引擎") && !tu.includes("金十·实时直连"), "no sync-engine jargon in toasts; the telegraph badge is not hard-wired to one provider");
  ok(/#btnRestoreConflict\[hidden\]\{display:none/.test(read("assets/simple_shell.css")), "restore button honours [hidden]");
  // 底部信号列表里的止损和计划里的止损必须是同一个数
  ok(tu.includes("const a = kStop(s, n),") && tu.includes("· 止损${l(a)}`"), "signal list quotes the kernel's stop, not a second rule");
  const v3 = read("assets/v340_controller.js");
  ok(!/n\.hasHolding \? " \((卖|减)" \+ n\.trimLots/.test(v3), "plan banner never prints '卖 0 股'");
}
// ---- U7：档案代码的占位行不带编出来的数 ----
{
  const tu = read("assets/terminal_ui.js");
  const i0 = tu.indexOf("function D(e) {");
  const seed = tu.slice(i0, tu.indexOf("const hydratingCodes", i0));
  ok(i0 > 0 && seed.length > 500, "seed-row builder located");
  ok(!/\bv:\s*(5e4|62e3|50000|62000)\b/.test(seed), "placeholder daily bars carry no invented volume");
  ok(/v:\s*null/.test(seed) && /seed:\s*!0/.test(seed), "placeholder bars say volume is unknown (null) and mark themselves as seed");
  for (const k of ["ma50", "ma50_slope5", "dd20_pct", "min_dd20_3d_pct", "rs20_pct"]) ok(new RegExp("\\b" + k + ":\\s*null").test(seed), "seed row does not invent " + k);
  ok(!/1\.06|0\.99|-8\.5|-0\.08/.test(seed), "no made-up multipliers or scores left in the seed row");
}
// ---- U7：全站没有 12px 以下的字（样式表、内联样式、画布文字） ----
{
  const files = shipped.filter((f) => f !== "worker.js");
  ok(files.length > 20, "font audit sees the asset files (" + files.length + ")");
  for (const f of files) {
    const src = read(f);
    const px = src.match(/font-size:\s*(?:[0-9]|1[01])(?:\.[0-9]+)?px/g) || [];
    ok(px.length === 0, f + " has no font-size under 12px (found " + px.slice(0, 3).join(", ") + ")");
    const sh = src.match(/\bfont:\s*[^;"'`}]*?\b(?:[0-9]|1[01])(?:\.[0-9]+)?px/g) || [];
    ok(sh.length === 0, f + " has no font shorthand under 12px (found " + sh.slice(0, 2).join(", ") + ")");
    const cv = src.match(/\.font\s*=\s*[`"'][^`"']*?\b(?:[0-9]|1[01])(?:\.[0-9]+)?px/g) || [];
    ok(cv.length === 0, f + " draws no canvas text under 12px (found " + cv.slice(0, 2).join(", ") + ")");
  }
}
// ---- 启动恢复：依赖先声明后使用，失败不许被吞掉 ----
{
  const ui = read("assets/terminal_ui.js");
  const decl = ui.search(/\bVAULT\s*=[^,;]*window\.GuanChaoVault\b/);
  const firstUse = ui.search(/\bVAULT\.[a-zA-Z]/);
  ok(decl >= 0 && firstUse > decl, "terminal_ui declares VAULT before the boot block first uses it (decl " + decl + ", first use " + firstUse + ")");
  const boot = ui.slice(ui.indexOf('localStorage.getItem("lanshu_pro_stars")'), ui.indexOf('localStorage.getItem("lanshu_pro_stars")') + 4000);
  const m = boot.match(/&& \(s\.elderMode = !0\)\);\s*\} catch \((\w+)\) \{([^}]*)\}/);
  ok(m && /throw/.test(m[2]), "the boot-restore catch re-raises instead of swallowing (so every E2E's zero-page-error check sees it)");
}
// ---- 适老页不许把写死的旧稿当“今天” ----
{
  const frozen = ["两市成交超1.55万亿", "今天沪深两市成交额达到", "重磅政策研报", "今日稳步收涨+0.65%", "今日放量大涨+5.23%", "百分之71.38", "恐慌指数21.83", "下跌百分之1.31", "总仓位控制在五成以内", "安心拿着即可", "耐心持有观察"];
  for (const f of ["assets/terminal_ui.js", "assets/market_desk.js", "assets/v340_controller.js", "index.html"]) {
    const src = read(f);
    const hit = frozen.filter((t) => src.includes(t));
    ok(hit.length === 0, f + " carries no frozen 'today' copy on the elder page (found " + hit.join(" / ") + ")");
  }
  ok(!fs.existsSync(path.join(root, "assets/v330_controller.js")), "the v330 controller (hardcoded ticker bar, archived macro baseline) is gone");
  for (const f of ["assets/market_desk.js", "assets/macro_auction_engine.js"]) {
    const src = read(f);
    ok(!/20\d\d-\d\d-\d\d/.test(src), f + " carries no hardcoded calendar date");
    ok(!/MACRO_BASELINE|CAUSAL_RULES|crossMarketBaseline|688008/.test(src), f + " carries no archived baseline or single-ticker causal text");
    ok(!/data-focus-code="\d{6}"|data-jump-code="\d{6}"/.test(src), f + " hardcodes no ticker buttons");
  }
  const desk = read("assets/market_desk.js");
  ok(/temperatureNow\(\)/.test(desk) && !/tempScore/.test(desk), "the top-bar badge and the desk read the one Kernel temperature");
  ok(!/tempScore/.test(read("assets/terminal_ui.js").slice(read("assets/terminal_ui.js").indexOf("function S(e)"), read("assets/terminal_ui.js").indexOf("function b(e)"))), "the top-bar badge no longer shows the news-count score as a temperature");
}
// U11 · 板块题材：写死的 24 板块矩阵和重复的排雷扫描器已删除，页面只画内核 themeBoard 的输出
{
  ok(!fs.existsSync(path.join(root, "assets/guanchao_boards_risk.js")), "guanchao_boards_risk.js (static 24-board matrix) is gone");
  const html = read("index.html");
  ok(!/guanchao_boards_risk/.test(html), "index.html no longer loads the static board file");
  const view = html.slice(html.indexOf('id="viewThemes"'), html.indexOf('id="viewMacroAuction"'));
  ok(view.length > 200 && /id="gcThemeMain"/.test(view) && /id="gcThemeTraps"/.test(view) && /id="gcThemeAll"/.test(view), "the themes view is the live skeleton (mainlines, traps, drawer)");
  ok(!/\b[0368]\d{5}\b/.test(view) && !/20\d\d-\d\d-\d\d/.test(view), "the themes skeleton carries no stock code and no date");
  const v340 = read("assets/v340_controller.js");
  ok(!/data-board-cat|data-board-pick|boardCategory|renderThemesAndAlertsView/.test(v340), "the v340 static board renderer is gone");
  const sq = read("assets/swing_quant_engine.js");
  ok(!/THEME_DEFINITIONS|computeThemeRotationMatrix|scanAllStocksRisk/.test(sq), "the quant engine carries no static theme table or duplicate risk scanner");
  const desk = read("assets/market_desk.js");
  const themes = desk.slice(desk.indexOf("var th = "));
  ok(themes.length > 2000 && /core\.themeBoard\(/.test(themes) && !/\b[0368]\d{5}\b/.test(themes) && !/BK\d{4}/.test(themes), "the themes renderer draws Kernel output only: no stock code, no board code literal");
}
// U13 · 量化因子三步向导：旧的 v340 实验台、写死的“今日(12-09)”和预设名里的胜率都已删除
{
  const html = read("index.html");
  const view = html.slice(html.indexOf('id="viewQuantLab"'), html.indexOf('id="viewNews"'));
  ok(view.length > 400 && ["gcLabSteps", "gcLabPick", "gcLabLight", "gcLabHits", "gcLabFactors", "gcLabAnalogs", "gcLabFormula"].every((id) => view.indexOf('id="' + id + '"') > 0), "the lab skeleton has the step bar, three steps and three drawers");
  ok((view.match(/data-lab-step=/g) || []).length === 3 && /① 选战法/.test(view) && /② 看灯/.test(view) && /③ 进图表定止损/.test(view), "the three-step human bar is in the static markup");
  ok(!/v340Knn|selNewFactorName|data-factor-preset|RSV20|Alpha|Qlib|github/i.test(view), "no jargon, code names or GitHub links in the lab's static markup");
  const v340 = read("assets/v340_controller.js");
  ok(!/v340Knn|data-factor-preset|data-knn-|sessionTrials|renderQuantLabView|scanCustomFactorCombo|matchHistoricalAnalogs/.test(v340), "the v340 controller no longer renders the lab");
  ok(!/今日\(12-09\)|12-09/.test(v340), "no frozen 'today (12-09)' label");
  const sq = read("assets/swing_quant_engine.js");
  const presets = sq.slice(sq.indexOf("var FACTOR_COMBO_PRESETS"), sq.indexOf("function evalFactorRule"));
  ok(presets.length > 300 && !/实测|胜率|name:/.test(presets), "engine presets are ids and rules only: no baked-in win-rate claim");
  const labJs = read("assets/quant_lab.js");
  ok(/core\.labRead\(/.test(labJs) && /scanCustomFactorCombo\(/.test(labJs) && !/20\d\d-\d\d-\d\d/.test(labJs) && !/["'][0368]\d{5}["']/.test(labJs), "the lab renderer draws engine + Kernel output only: no date and no stock code literal");
  ok(!/winRate\s*[<>]=?\s*\d/.test(labJs) && !/GREEN"\s*:\s*"YELLOW/.test(labJs.replace(/read\.light === "GREEN" \|\| read\.light === "YELLOW"/, "")), "the light is decided in the Kernel, not in the renderer");
}
// U14 · 冻结的「12-09 收盘终审」研判板、个股技术点评和写死的优先股票按钮都已删除；
//       只留两条有出处、有日期的基本面记录，和监管档案放在一起，由内核当作带日期的证据读
{
  const fsx = require("fs");
  const pathx = require("path");
  ok(!fsx.existsSync(pathx.join(__dirname, "../assets/regime_advisor.js")), "assets/regime_advisor.js is deleted");
  const html = read("index.html");
  ok(!/regime_advisor|regimeDecisionDeck|rStockRegimeBox/.test(html), "index.html carries no regime deck, no per-stock regime box, no script tag for them");
  const assets = fsx.readdirSync(pathx.join(__dirname, "../assets")).filter((f) => /\.(js|css)$/.test(f));
  const still = assets.filter((f) => /LanShuRegimeAdvisor|STOCK_ADVISORY|regime-deck|stock-regime-card|regimeDecisionDeck|rStockRegimeBox/.test(read("assets/" + f)));
  ok(still.length === 0, "no asset still refers to the regime advisor or its markup: " + still.join(","));
  ok(!/regime_advisor/.test(read("scripts/build_elder_standalone.js")), "the standalone build no longer bundles it");
  const vm = require("vm");
  const win = {};
  const ctx = vm.createContext({ window: win, console, setTimeout, clearTimeout, Date, Math, JSON });
  win.window = win;
  vm.runInContext(read("assets/symbol_resolver.js"), ctx);
  vm.runInContext(read("assets/feed_engine.js"), ctx);
  const G = win.LanShuFeed && win.LanShuFeed.GUIDANCE_LEDGER;
  const codes = Object.keys(G || {});
  ok(codes.length >= 1 && codes.length <= 4, "the guidance ledger is a short list of sourced records (" + codes.length + ")");
  codes.forEach((c) => {
    const e = G[c];
    ok(/^(danger|warn)$/.test(e.level) && typeof e.reason === "string" && e.reason.length > 8, c + ": a level and a factual reason");
    ok(/^20\d\d-\d\d-\d\d$/.test(e.asOf) && Array.isArray(e.sources) && e.sources.length >= 1 && e.sources.every((x) => /^https:\/\//.test(x.url) && x.label), c + ": its own date and at least one linked source");
    const text = JSON.stringify(e);
    ok(!/techNote|action|12-0\d|报\d|MA20|箱体|上沿|下沿|追高|抄底|拉黑/.test(text), c + ": no frozen price level, no day-of technical comment, no trading order");
  });
}
// U14 · 页面代码里不再有写死的行情日期：离线时显示的是「内置日线截至 <数据自己的日期>」，
//       快讯没接上就是空的并标未核验，不再拿 12-08 / 12-09 的旧快讯顶上
{
  const news = read("assets/news_engine.js");
  ok(!/SEED_FLASHES/.test(news) && !/20\d\d-\d\d-\d\d/.test(news) && !/12-0\d/.test(news), "news_engine carries no archived flashes and no date literal");
  ok(/items:\s*\[\]/.test(news) && /未核验/.test(news), "when every news channel fails the engine returns an empty list marked unverified");
  const ui = read("assets/terminal_ui.js");
  const lit = ui.match(/20\d\d-\d\d-\d\d|\b12-0\d\b|\d\d\.\d\d元/g) || [];
  ok(lit.length === 0, "terminal_ui carries no date literal and no frozen price (" + lit.slice(0, 6).join(",") + ")");
  ok(/as_of_date/.test(ui), "offline labels read the built-in data's own date");
  const feed = read("assets/feed_engine.js");
  ok(!/20\d\d-\d\d-\d\d 收盘核验快照/.test(feed), "feed_engine's offline provider label carries no date literal");
  const coach = read("assets/coach_daxiao.js");
  ok(!/\d,\d{3}\.\d\d 点/.test(coach) && !/12-0\d/.test(coach), "coach lectures quote no frozen index level and no frozen day");
  const html = read("index.html");
  ok(!/2026-12-0\d|12-0[89]/.test(html), "index.html carries no frozen day");
}
console.log("=== STATIC GUARD SUITE PASSED: " + n + " assertions ===");
