"use strict";
// 十条跨模块契约。内核保留研究价位，页面、语音、剧本、图片标记只能拿最终裁决。
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const path = require("node:path");
require("../assets/swing_quant_engine");
const K = require("../assets/decision_kernel").core;
const BT = require("../assets/backtest_view").core;
const data = require("./helpers/load_dataset")();
const {synthBars, confirmDip} = require("./helpers/synth_bars");
const feed = require("./helpers/load_feed")();
const fix = require("./fixtures/live_20261210.json");
const bars = confirmDip(synthBars("2026-12-09",80,25.04,1,{vol:.03,drift:0}));
const screen = {code:"000034",name:"神州数码",bars,marketBars:bars.map(b=>({...b,c:100})),
  nowMs:Date.parse("2026-12-10T14:24:30+08:00"),quote:{px:25.59,pct:2.2,live:true}};
const view = input => K.presentation(K.decide({...screen,...input}));
const locked = {tape:feed.parseTencentQuote("sz000034",fix.quotes.sz000034)};
let n=0;
function check(condition,label){assert.ok(condition,label);n++;}
function noEntry(d) {
  const pb = K.playbook(d), sig = K.signature({decision:d,nowMs:screen.nowMs});
  check(!d.plan.entryAllowed && !pb.lines.some(l=>l.kind==="buy"),d.zone+" denies the play");
  check(!/buyHigh|buyLow|addLots|买入区|低吸区|分两笔|最多\s*\d+\s*股/.test(JSON.stringify([d.plan,d.levels,pb,sig])),d.zone+" no hidden entry");
}
// 1. 止损和趋势分开，锁与否决覆盖入场。
const falling = bars.map((b,i)=>({...b,o:30-i*.1,c:30-i*.1,h:30-i*.1+.2,l:30-i*.1-.2}));
for(const [state,x] of [["STOP_BREACH",{quote:{px:22}}],["VETO_TRAP",{flags:{st:true}}],
  ["MID_DOWNTREND",{bars:falling,quote:{px:22.5}}],["BUY_LOCKED",locked],["DIP_WATCH",{marketBars:null}]]) {
  const d=view(x);check(d.zone===state,state+" got "+d.zone);noEntry(d);
}
// 2. 相同价位缓存跨过开锁、锁定、再解除，不能泄漏权限或污染旧对象。
const yes=view({}), no=view(locked), again=view({});
const engine=globalThis.SwingQuantEngine, profile=engine.getPlanProfile();
try {
  engine.setPlanProfile({riskPerTradeYuan:0});
  const capped=view({});
  check(capped.zone==="BUY_LOCKED" && capped.buyLock.kind==="NO_CAPACITY","no capacity");
  noEntry(capped);
} finally {engine.setPlanProfile(profile);}
check(yes.plan.entryAllowed && yes.plan.addLots>0 && yes.levels.buyLow===again.plan.buyLow && yes.levels===again.levels,"positive control");
check(no.levels!==yes.levels && no.levels.stop===yes.levels.stop && Object.isFrozen(no.plan),"cache isolation");
// 3. 缺失、过期、重复日期、仅未来的指数均不可开仓。
for (const marketBars of [[],undefined,screen.marketBars.slice(0,-1),Array(20).fill(screen.marketBars.at(-1)),[{...bars[0],d:"2026-12-11"}]]) {
  const d=view({marketBars});check(d.zone==="DIP_WATCH" && d.plan.dipCheck.market==="UNKNOWN" && /大盘未核验/.test(d.zoneLabel),"index must match");
}
// 4. 三个非画布出口都不能自造买点。实际桌面、手机与画布由端到端测试覆盖。
const held=view({...locked,holding:{code:"000034",shares:600,availableShares:600,cost:24.8}});
noEntry(held);
check(held.plan.stopRuleText.includes(String(held.levels.stop)) && !/买入区/.test(K.playbook(held).basis.join("")),"defense preserved");
// 5. 冻结组合独立于观察名单。
const base=BT.frozenScope(data);
check(/34 股/.test(base.title) && /2026-12-07/.test(base.label),"frozen batch");
for(const size of [0,59,60,5577]) check(BT.frozenScope({...data,watchlist:Array(size)}).label===base.label,"stable title");
check(/未核验/.test(BT.frozenScope({watchlist:Array(59)}).title),"missing archive");
const nowMs=Date.parse("2026-12-12T01:00:00Z");
const replay=(code,rows)=>K.replaySwing({code,bars:rows||data.stock_bars[code],marketBars:data.sse_bars,nowMs});
const reps=Object.fromEntries(Object.keys(data.stock_bars).map(c=>[c,replay(c)]));
const results=Object.values(reps);
const done=results.flatMap(r=>r.closedTrades);
const open=results.flatMap(r=>r.openPositions);
// 6. 三本账与胜率分母。零平仓时不可显示 0% 或 100%。
check(done.length===35 && open.length===23 && done.filter(t=>t.netRetPct>0).length===17,"17 / 35, separately 23 active");
check(open.every(t=>t.netRetPct===null && t.valuation && t.exits.every(x=>!("mark" in x))),"valuation is never a fill");
check(results.some(r=>r.stats.open && !r.stats.n && r.stats.winRate===null && r.stats.payoff===null && r.curve.at(-1).inPos),"open-only denominator");
// 7–8. 改坏开盘清仓之后的高低，不得影响此前交易。退出价若为新低，必须计入。
for(const code of ["603366","002372","002081"]){
  const src=reps[code].closedTrades[0], date=src.exits.at(-1).date;
  const change=patch=>replay(code,data.stock_bars[code].map(b=>b.d===date?{...b,...patch}:b)).closedTrades[0];
  check(change({l:.01}).mae===src.mae,code+" after exit low");
  check(change({h:9999}).mfe===src.mfe,code+" after exit high");
  check(change({o:1,l:.9}).mae===Math.round((1/src.entryPx-1)*1e4)/100,code+" exit open counts");
}
check(reps["603366"].closedTrades.some(x=>x.mae===-8.04),"known corrected low");
// 9. 减半那一天剩下的仓位继续暴露，卖出与估值分别计算。
const trimmed=reps["300760"].closedTrades[0];
const trimDay=trimmed.exits[0].date;
const changed=replay("300760",data.stock_bars["300760"].map(b=>b.d===trimDay?{...b,l:1,h:999}:b)).closedTrades[0];
check(trimmed.exits.length===2 && changed.mae<trimmed.mae && changed.mfe>trimmed.mfe,"partial trim remains exposed");
check(open.some(t=>t.exits.length>0 && t.remaining<1),"real partial open fixture");
// 10. 独立引擎逐日对齐，连同每一笔成交、剩余仓位、极值与每日净值。
const py=JSON.parse(execFileSync("python3",["-B",path.join(__dirname,"helpers/replay_books.py")],{encoding:"utf8",maxBuffer:4e6}));
check(Object.keys(py).length===60,"entire frozen daily universe");
for (const [code,r] of Object.entries(reps)) {
  const s=r.stats;
  const actual=[r.fills.map(x=>[x.date,x.side,x.px,x.frac]),r.curve.map(x=>[x.d,x.strat,x.inPos]),s.n,s.open,s.winRate,s.payoff,
    r.trades.map(t=>[t.entryDate,t.netRetPct,t.mae,t.mfe,t.remaining,t.valuation?t.valuation.retPct:null])];
  assert.deepEqual(JSON.parse(JSON.stringify(actual)),py[code],code);n++;
}
console.log(n+" assertions: decision and three books");
