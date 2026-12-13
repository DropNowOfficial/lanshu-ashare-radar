"use strict";
const assert=require("node:assert/strict");
const {shape,resonance}=require("../scripts/resonance");
const {synthBars,confirmDip}=require("./helpers/synth_bars");
const bars=confirmDip(synthBars("2026-12-09",80,25.04,1,{vol:.03,drift:0}));
bars.at(-1).h=25.10;
const day=bars.at(-1).d, nextDay="2026-12-10", at=nextDay+"T09:25:00+08:00";
const decision={code:"000034",name:"测试",nowMs:Date.parse(at),bars,marketBars:bars.map(b=>({...b,c:100})),quote:{px:25.59}};
const base={ok:true,asOf:day+"T15:05:00+08:00"};
const boards={...base,items:[{name:"测试行业",netInflow:3e8}]};
const pulse={...base,session:null,prev:{date:day,zt:[{code:"000001"}]}};
const bar={...bars.at(-1),pc:bars.at(-2).c,amount:5e8,ma20:24,ma5:24,priorRet:-.01};
const auction={day:nextDay,price:bar.c,reference:bar.c,final:true};
const input={day,nextDay,at,decision,boards,bar,pulse,peers:["000001","000001"],boardName:"测试行业",auction,price1457:bar.c};
const run=x=>resonance({...input,...x});
let n=0;
function check(c,msg){assert.ok(c,msg);n++;}
const good=run({});
check(good.status==="RESEARCH_MATCH" && good.ladder.length===1,JSON.stringify(good));
check(!/buyLow|addLots/.test(JSON.stringify(good)),"read-only");
check(run({auction:null}).status==="PENDING_AUCTION","no Monday data on Friday");
check(run({auction:{...auction,final:false}}).auctionPass===null,"cancelable indications");
check(run({auction:{...auction,price:bar.c*1.04}}).status==="BLOCKED","overshoot");
check(run({at:nextDay+"T09:24:59+08:00"}).auctionPass===null,"09:25 unavailable");
for (const bad of [null,{}, {...boards,stale:true},{...boards,asOf:at},{...boards,asOf:"2026-12-01T15:00:00+08:00"}])
  check(run({boards:bad}).status==="UNKNOWN","cannot infer money flow");
check(run({boards:{...boards,items:[{...boards.items[0],mainNetInflow:-2}]}}).status==="BLOCKED","primary flow precedence");
check(run({pulse:{...pulse,prev:{...pulse.prev,date:"2026-12-08"}}}).status==="UNKNOWN","wrong session");
check(run({peers:["000034"],pulse:{...pulse,prev:{date:day,zt:[{code:"000034"}]}}}).ladder.length===0,"no self-count");
check(run({decision:{...decision,marketBars:[]}}).status==="BLOCKED","kernel veto");
check(run({price1457:bar.pc}).veto.includes("仅收盘竞价翻红"),"closing cross");
check(run({price1457:null}).status==="UNKNOWN","missing close data");
check(run({crowding:{...base,lastDate:day,shareHistory:Array(60).fill(.005),shareToday:.007}}).status==="BLOCKED","crowding");
check(!shape({...bar,amount:499999999}).liquid,"5 亿");
check(!shape({...bar,h:bar.h*1.4}).wickOK,"long upper wick");
check(!shape({...bar,l:bar.h}),"one price");
check(resonance({}).status==="UNKNOWN","missing data");
// 六维排雷与炒作退潮黑五类硬拦截（实测 002242 九阳股份真实日线 + 393倍市盈率 + 异常波动公告）
check(run({pe:393.47}).status==="BLOCKED" && run({pe:393.47}).veto.some(v=>v.startsWith("排雷否决:估值极高")),"400x PE bubble blocked");
check(run({pe:-29.32}).status==="BLOCKED" && run({pe:-29.32}).veto.some(v=>v.startsWith("排雷否决:亏损")),"loss-making stock blocked");
check(run({notices:[{title:"股票交易异常波动暨风险提示公告",time:day+" 19:00"}]}).status==="BLOCKED" && run({notices:[{title:"股票交易异常波动暨风险提示公告",time:day+" 19:00"}]}).veto.some(v=>v.startsWith("排雷否决:")),"abnormal volatility warning blocked");
{
  const ds = require("./helpers/load_dataset")();
  const {bubbleFade} = require("../scripts/resonance");
  const jb = ds.stock_bars["002242"];
  check(bubbleFade(jb, 37.67) === true, "002242 60d 5.53x surge + pullback from 46.37 is flagged as meme fade");
  check(bubbleFade(ds.stock_bars["000400"], ds.stock_bars["000400"].at(-1).c) === false, "normal industrial trend leader is not flagged");
  // 平滑构造一段单日涨跌不超过 5% 的 60 日翻倍退潮序列（从 14 渐涨至 32 再回落至 25）
  const fadeBars = bars.map((b, i) => {
    const k = bars.length - 1 - i;
    if (k <= 2) return b;
    let mult = 1.0;
    if (k <= 12) mult = 1.0 + (k - 2) * 0.032;       // k=12 -> 1.32x (~33)
    else if (k <= 47) mult = 1.32 - (k - 12) * 0.022; // k=47 -> 0.55x (~13.8), ratio ~2.4x
    else mult = 0.55;
    return {...b, o: +(b.o * mult).toFixed(2), h: +(b.h * mult).toFixed(2), l: +(b.l * mult).toFixed(2), c: +(b.c * mult).toFixed(2)};
  });
  const resFade = run({decision:{...decision, bars:fadeBars}});
  check(resFade.status==="BLOCKED" && resFade.veto.includes("妖股退潮反抽"), "bubbleFade blocks resonance match: " + JSON.stringify(resFade));
}
console.log(n+" assertions: research resonance");
