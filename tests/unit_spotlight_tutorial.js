/* GC-06 黑屏聚光灯教程：课程表、进度存取、挖洞与讲解卡定位的纯逻辑测试 */
const path = require("path");
const fs = require("fs");
const T = require(path.join(__dirname, "../assets/spotlight_tutorial.js"));

let n = 0;
function ok(c, msg) {
  if (!c) {
    console.error("[FAIL] " + msg);
    process.exit(1);
  }
  n++;
}

// ---- 课程表：5 阶 31 步（U7：加上今晚简报、三个去处、睡前条件单） ----
ok(T.STAGES.length === 5, "five stages");
ok(T.STEPS.length === 31, "thirty-one steps");
ok(T.STEPS[0].id === "s1_brief" && T.STEPS[0].view === "viewBrief" && T.STEPS[1].id === "s1_dest" && T.STEPS[1].target === "#gcDest", "the course opens on Tonight's Brief and the three destinations");
const perStage = T.STAGES.map((s) => T.STEPS.filter((x) => x.stage === s.id).length);
ok(perStage.join(",") === "10,6,5,5,5", "stage sizes 10/6/5/5/5, got " + perStage.join(","));
const ids = new Set();
const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf-8");
const views = new Set((html.match(/data-view="([A-Za-z0-9]+)"/g) || []).map((s) => s.slice(11, -1)));
T.STEPS.forEach((s, i) => {
  ok(s.id && !ids.has(s.id), "unique id at " + i);
  ids.add(s.id);
  ok(typeof s.title === "string" && s.title.length >= 4, "title " + s.id);
  ok(typeof s.body === "string" && s.body.length >= 20, "body " + s.id);
  ok(views.has(s.view), "step view exists in index.html: " + s.id + " → " + s.view);
  ok(typeof s.target === "string" && s.target.charAt(0) === "#", "target is an id selector " + s.id);
  const id = s.target.split(/[ .\[]/)[0].slice(1);
  ok(html.includes('id="' + id + '"'), "target id present in index.html: " + s.id + " → " + id);
  if (s.task) {
    const tid = s.task.selector.split(/[ .\[]/)[0].slice(1);
    ok(html.includes('id="' + tid + '"'), "task element present: " + s.id);
    ok(typeof s.task.hint === "string" && s.task.hint.length > 6, "task hint " + s.id);
  }
  if (s.stock) ok(s.stock === "@first" || s.stock === "@second", "demo stock is a placeholder resolved from the user's own ledger " + s.id);
});
// 文档点名的示范标的与实操步
ok(T.STEPS.filter((s) => s.stock).length >= 6, "the chart lessons still open a demo stock");
const demoState = { holdings: [{ code: "600900", shares: 400 }, { code: "600036", shares: 0 }], data: { watchlist: [{ code: "600036" }, { code: "600900" }, { code: "300750" }] } };
ok(T.demoStock("@first", demoState) === "600900", "case A opens the first holding that still has shares");
ok(T.demoStock("@second", demoState) === "600036", "case B opens the next stock, falling back to the pool");
ok(T.demoStock("@first", { holdings: [], data: { watchlist: [{ code: "300750" }] } }) === "300750", "with an empty ledger the pool's first stock is used");
ok(T.demoStock("@second", { holdings: [], data: { watchlist: [] } }) === "", "with nothing to show no stock is opened");
ok(!/\d{6}/.test(JSON.stringify(T.STEPS.map((s) => [s.stock, s.title]))), "no lesson names a specific stock code");
const taskStep = T.STEPS.find((s) => s.task && s.task.selector.includes('data-cmode="minute"'));
ok(taskStep && taskStep.stage === 2, "hands-on: click 实时分时 in stage 2");
ok(T.STEPS.filter((s) => s.task).length >= 3, "at least three hands-on checkpoints");
// 红线 4：无口号、无确定性承诺
const banned = ["W底", "稳赚", "必涨", "躺赢", "包赚", "翻倍", "无脑", "闭眼", "一定涨", "保证盈利"];
T.STEPS.forEach((s) => banned.forEach((w) => ok(!(s.title + s.body).includes(w), "no '" + w + "' in " + s.id)));

// ---- 进度标签 ----
ok(T.stepLabel(8) === "第 9 / 31 步", "stepLabel");
ok(T.stageOf(0).id === 1 && T.stageOf(9).id === 1 && T.stageOf(10).id === 2 && T.stageOf(30).id === 5, "stageOf");

// ---- 进度存取 ----
function mem() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => (m[k] = String(v)), removeItem: (k) => delete m[k], _m: m };
}
const st = mem();
let p = T.loadProgress(st);
ok(p.idx === 0 && p.started === false && p.finished === false && p.tasksDone.length === 0, "fresh progress");
p = T.advance(p, 1);
ok(p.idx === 1 && p.started === true, "advance marks started");
p = T.markTask(p, "s2_minute");
p = T.markTask(p, "s2_minute");
ok(p.tasksDone.length === 1, "markTask is idempotent");
T.saveProgress(st, p);
ok(st._m[T.STORAGE_KEY], "progress persisted under STORAGE_KEY");
const p2 = T.loadProgress(st);
ok(p2.idx === 1 && p2.tasksDone[0] === "s2_minute" && p2.started, "progress round-trips");
ok(T.advance(p2, -5).idx === 0, "advance clamps at first step");
let pe = p2;
for (let i = 0; i < 40; i++) pe = T.advance(pe, 1);
ok(pe.idx === 30 && pe.finished === true, "advancing past the last step finishes at 30");
ok(T.canResume(p2) === true && T.canResume(T.loadProgress(mem())) === false && T.canResume(pe) === false, "canResume");
ok(T.resetProgress().idx === 0 && T.resetProgress().started === false, "resetProgress");
st.setItem(T.STORAGE_KEY, "{bad json");
ok(T.loadProgress(st).idx === 0, "corrupt storage falls back to fresh");
st.setItem(T.STORAGE_KEY, JSON.stringify({ idx: 999, tasksDone: "x" }));
const pc = T.loadProgress(st);
ok(pc.idx === 30 && Array.isArray(pc.tasksDone), "out-of-range progress sanitised");
ok(T.loadProgress(null).idx === 0, "no storage tolerated");

// ---- 挖洞 ----
const vp = { width: 1440, height: 900 };
let c = T.computeCutout({ left: 100, top: 200, width: 300, height: 40 }, vp);
ok(c.left === 94 && c.top === 194 && c.width === 312 && c.height === 52 && c.radius === 8, "cutout pads 6px, radius 8");
c = T.computeCutout({ left: -20, top: -10, width: 100, height: 50 }, vp);
ok(c.left === 0 && c.top === 0 && c.width === 86 && c.height === 46, "cutout clamps to viewport top-left");
c = T.computeCutout({ left: 1400, top: 880, width: 200, height: 200 }, vp);
ok(c.left + c.width <= 1440 && c.top + c.height <= 900, "cutout clamps to viewport bottom-right");
ok(T.computeCutout({ left: 0, top: 0, width: 0, height: 0 }, vp) === null, "zero-size target → no cutout");
ok(T.computeCutout(null, vp) === null, "missing target → no cutout");
ok(T.computeCutout({ left: 100, top: 2000, width: 50, height: 50 }, vp) === null, "off-screen target → no cutout");

// ---- 讲解卡定位：不压住高亮窗 ----
function overlap(a, b) {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}
const card = { width: 360, height: 220 };
[
  { left: 94, top: 194, width: 312, height: 52 },
  { left: 0, top: 0, width: 1440, height: 60 },
  { left: 1100, top: 100, width: 338, height: 700 },
  { left: 0, top: 100, width: 250, height: 780 },
  { left: 300, top: 640, width: 800, height: 250 },
  { left: 260, top: 250, width: 820, height: 440 },
].forEach((cut, i) => {
  const pos = T.placeCard(cut, vp, card);
  const r = { left: pos.left, top: pos.top, width: card.width, height: card.height };
  ok(!overlap(r, cut), "card does not cover cutout #" + i + " (" + pos.side + ")");
  ok(r.left >= 8 && r.top >= 8 && r.left + r.width <= vp.width - 8 && r.top + r.height <= vp.height - 8, "card inside viewport #" + i);
});
const centre = T.placeCard(null, vp, card);
ok(centre.side === "center" && centre.left === 540 && centre.top === 340, "no cutout → centred card");
// 小屏：放不下时贴底，允许压住但必须留在视口内
const mvp = { width: 390, height: 844 };
const mpos = T.placeCard({ left: 10, top: 300, width: 370, height: 300 }, mvp, { width: 374, height: 230 });
ok(mpos.left >= 8 && mpos.top >= 8 && mpos.top + 230 <= 844 - 8, "mobile card stays in viewport");

// ---- 输入框豁免（? 快捷键） ----
ok(T.isTypingTarget({ tagName: "INPUT" }) && T.isTypingTarget({ tagName: "TEXTAREA" }) && T.isTypingTarget({ tagName: "SELECT" }), "typing targets");
ok(T.isTypingTarget({ tagName: "DIV", isContentEditable: true }), "contenteditable is typing target");
ok(!T.isTypingTarget({ tagName: "BUTTON" }) && !T.isTypingTarget(null), "buttons are not typing targets");
ok(T.MASK_COLOR === "rgba(10, 14, 20, 0.74)", "mask colour per spec");

// 简洁布局会把部分控件收起：找高亮目标时先问外壳（它负责展开或给出替身），没有外壳就直接查 DOM
{
  const fakeDoc = { querySelector: (sel) => ({ via: "doc", sel }) };
  ok(T.findTarget(fakeDoc, {}, "#a").via === "doc", "no shell → plain querySelector");
  ok(T.findTarget(fakeDoc, { GuanChaoShell: { resolveTarget: (sel) => ({ via: "shell", sel }) } }, "#a").via === "shell", "shell resolver is asked first");
  ok(T.findTarget(fakeDoc, { GuanChaoShell: { resolveTarget: () => null } }, "#a") === null, "shell may answer: nothing to show");
  ok(T.findTarget(fakeDoc, { GuanChaoShell: { resolveTarget: () => { throw new Error("x"); } } }, "#a").via === "doc", "a throwing resolver falls back to the DOM");
  ok(T.findTarget(null, {}, "#a") === null, "no document → null");
}

console.log("=== SPOTLIGHT TUTORIAL SUITE PASSED: " + n + " assertions ===");
