#!/usr/bin/env node
"use strict";
/* 浏览器级：「? 教程」的每一步都要指向一个还在、且看得见的控件。
 * 界面收成三个去处之后，教程不能再指着被收起或删掉的东西讲。只打本地开发服务器。
 * 用法：node tests/e2e/tutorial_targets.js [--base http://127.0.0.1:8788] */
const { chromium } = require("playwright");
const { installBriefScenario } = require("./brief_scenario.js");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("--base", "http://127.0.0.1:8788");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) { console.error("refusing non-local base: " + BASE); process.exit(2); }
let n = 0;
const fails = [];
const ok = (c, m) => { if (c) n++; else { fails.push(m); console.error("[FAIL] " + m); } };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  await installBriefScenario(page, { lead: "demo" });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.LanShuApp && window.GuanChaoTutorial && document.querySelector("#viewBrief .gb-brief"));
  await page.waitForTimeout(1500);
  const meta = await page.evaluate(() => ({ steps: window.GuanChaoTutorial.STEPS.map((s) => ({ id: s.id, view: s.view, target: s.target, stage: s.stage })), stages: window.GuanChaoTutorial.STAGES.length }));
  ok(meta.steps.length >= 28, "tutorial has steps for the new shell (" + meta.steps.length + ")");
  const ids = meta.steps.map((s) => s.id);
  ok(ids[0] === "s1_brief" && meta.steps[0].view === "viewBrief", "the tutorial opens on Tonight's Brief (first step: " + ids[0] + ")");
  for (const id of ["s1_brief", "s1_dest", "s1_lead", "s1_radar", "s1_floor", "s5_orders"]) ok(ids.includes(id), "step " + id + " exists");
  const views = new Set(meta.steps.map((s) => s.view));
  for (const v of ["viewBrief", "viewChart", "viewPortfolio", "viewRisk", "viewThemes", "viewMacroAuction", "viewNews", "viewQuantLab", "viewV10"]) ok(views.has(v), "tutorial still visits " + v);

  await page.evaluate(() => window.GuanChaoTutorial.start({ restart: true }));
  for (let i = 0; i < meta.steps.length; i++) {
    const step = meta.steps[i];
    await page.waitForTimeout(520); // 教程自己切视图、滚动、再量一次
    const r = await page.evaluate((sel) => {
      const T = window.GuanChaoTutorial, sh = window.GuanChaoShell;
      const idx = T.getProgress().idx;
      const el = sh && sh.resolveTarget ? sh.resolveTarget(sel) : document.querySelector(sel);
      const active = document.querySelector(".view-panel.active");
      if (!el) return { idx, found: false, view: active ? active.id : null };
      const rect = el.getBoundingClientRect();
      let shown = rect.width > 4 && rect.height > 4;
      for (let p = el; p && p.nodeType === 1; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.display === "none" || cs.visibility === "hidden") shown = false; }
      const onScreen = rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
      const hole = document.querySelector(".gc-tut-hole");
      const hr = hole ? hole.getBoundingClientRect() : null;
      return { idx, found: true, shown, onScreen, view: active ? active.id : null, dest: document.documentElement.getAttribute("data-gc-dest"), hole: hr ? Math.round(hr.width) + "x" + Math.round(hr.height) : "none", text: (el.textContent || "").trim().length };
    }, step.target);
    ok(r.idx === i, "step " + (i + 1) + " " + step.id + ": tutorial is on this step (idx " + r.idx + ")");
    ok(r.found && r.shown && r.onScreen && r.view === step.view, "step " + (i + 1) + " " + step.id + " → " + step.target + " is visible in " + step.view + " (got " + JSON.stringify(r) + ")");
    const btn = await page.$('.gc-tut-card [data-tut="next"], .gc-tut-card [data-tut="skip"], .gc-tut-card [data-tut="done"], [data-tut="next"], [data-tut="skip"], [data-tut="done"]');
    ok(!!btn, "step " + (i + 1) + " has a way forward");
    if (btn) await btn.click();
  }
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => !window.GuanChaoTutorial.isActive() && window.GuanChaoTutorial.getProgress().finished === true), "the tutorial finishes after the last step");
  ok(errors.length === 0, "no page errors: " + errors.slice(0, 3).join(" | "));
  await browser.close();
  if (fails.length) { console.error("[FAIL] tutorial_targets: " + fails.length + " failed, " + n + " passed"); process.exit(1); }
  console.log("[PASS] tutorial_targets: " + n + " assertions");
})().catch((e) => { console.error("[FAIL] tutorial_targets threw: " + (e && e.stack ? e.stack : e)); process.exit(1); });
