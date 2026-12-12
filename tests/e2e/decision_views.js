"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {synthBars, confirmDip} = require("../helpers/synth_bars");
const fix = require("../fixtures/live_20261210.json");
const feed = require("../helpers/load_feed")();
async function capture(p, name) {
  if (!process.env.GC_SHOTS) return;
  fs.mkdirSync(process.env.GC_SHOTS, {recursive:true});
  const file = name + "-" + p.viewportSize().width;
  await p.screenshot({path:path.join(process.env.GC_SHOTS,file+".png")});
}
async function checkVerdicts(p, ok, view) {
  await view(p,"viewScreener");
  await p.waitForSelector("#screenerBody tr");
  const scope=await p.innerText("#screenerTitle");
  ok(/观察池扫描.*\d+ 股.*底稿 20\d\d-\d\d-\d\d.*仅当前名单/.test(scope),"watchlist count and date "+scope);
  await capture(p,"screener");
  await p.evaluate(()=>window.LanShuApp.jumpTo("000034"));
  await view(p,"viewChart");
  await p.waitForSelector("#rUnifiedSwingPlanBox .v340-plan-card",{state:"attached"});
  await capture(p,"chart-fixture");
  // 同一实例由允许切到五种拒绝，再解锁。仅替换输入，内核、签名、右栏、横幅、图层均走实际实现。
  const bars=confirmDip(synthBars("2026-12-09",80,25.04,1,{vol:.03,drift:0}));
  const input={code:"000034",name:"合成测试",bars,marketBars:bars.map(b=>({...b,c:100})),
    nowMs:Date.parse("2026-12-10T14:24:30+08:00"),quote:{px:25.59,pct:2.2,live:true}};
  const falling=bars.map((b,i)=>({...b,o:30-i*.1,c:30-i*.1,h:30-i*.1+.2,l:30-i*.1-.2}));
  for (const [zone,change] of [["DIP_BUY",{}],["STOP_BREACH",{quote:{px:22}}],
      ["VETO_TRAP",{flags:{st:true}}],["MID_DOWNTREND",{bars:falling,quote:{px:22.5}}],
      ["BUY_LOCKED",{tape:feed.parseTencentQuote("sz000034",fix.quotes.sz000034)}],
      ["DIP_WATCH",{marketBars:null}],["DIP_BUY",{}]]) {
    const r=await p.evaluate(params=>{
      const old=window.GuanChaoKernel, K=old.core, V=window.GuanChaoV400;
      const d=K.presentation(K.decide(params));
      window.GuanChaoKernel={...old,planFor:()=>d.plan,signatureFor:()=>K.signature({decision:d,nowMs:params.nowMs})};
      try {
        V.renderRightRailSwingPlan();
        const rail=document.getElementById("rUnifiedSwingPlanBox"), banner=document.getElementById("gcChartActionBanner");
        const labels=V.buildTacticalLines(d.plan,d.px).map(l=>l.key);
        return {zone:d.zone,card:!!rail.querySelector(".v340-zone-cell.buy"),strip:banner.textContent.includes("买入区"),
          lines:labels.includes("dip_buy"),description:rail.textContent+" "+banner.textContent,tag:d.zoneLabel};
      } finally {window.GuanChaoKernel=old;}
    },{...input,...change});
    const yes=zone==="DIP_BUY";
    ok(zone===r.zone && r.description.includes(r.tag) && r.lines===yes && r.card===yes && r.strip===yes,"rendered "+zone+" "+JSON.stringify(r));
    ok(yes || !/买入区|低吸区|补仓区|分两笔|最多\s*\d+\s*股/.test(r.description),"no conflicting instruction "+zone);
    if(zone==="DIP_WATCH") ok(r.description.includes("大盘未核验"),"index unavailable");
    if(process.env.GC_SHOTS) {
      const el=p.locator("#gcChartActionBanner");
      if(await el.isVisible()) await el.screenshot({path:path.join(process.env.GC_SHOTS,"synthetic-"+zone+"-"+p.viewportSize().width+".png")});
      console.log(JSON.stringify({width:p.viewportSize().width,...r}));
    }
  }
  await p.evaluate(()=>window.GuanChaoV400.renderRightRailSwingPlan());
}
module.exports={capture,checkVerdicts};
