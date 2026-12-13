"use strict";
/* 逐日读取已按日期、代码升序的研究面板。每行一个有效交易日，金额为元，成交量为股。
 * node scripts/replay_resonance.js panel.csv > events.json
 * 只比较日线可观测的条件，绝不把周末的实时数据带回历史。 */
const fs = require("node:fs");
const readline = require("node:readline");
const {shape,bubbleFade} = require("./resonance");
const mean = a=>a.reduce((s,v)=>s+v,0)/a.length;
function median(a) {
  a.sort((x,y)=>x-y);
  const m=a.length>>1;
  return a.length%2?a[m]:(a[m-1]+a[m])/2;
}
const round=x=>Math.round(x*1e6)/1e6;
const groups=["B","isolatedB","coldB","turn","liquid","main","wick","mid","large","nonMainLiquid"];
const result=Object.fromEntries(groups.map(k=>[k,[]]));
const state=new Map(), last=new Map(), pending=[], breadth=[], dates=[];
let skipped=0, delayed=0;
function execute(today,t) {
  for(let j=pending.length-1;j>=0;j--) {
    const q=pending[j], b=today.get(q.code);
    if(!q.entry) {
      // 计划在次日开盘前提交。涨停开盘不假设能排到，停牌取消。
      if(!b || b.upOpen || b.st!==0) { pending.splice(j,1); skipped++; continue; }
      q.entry=b.ao; q.entryDate=b.d; q.gap=round(b.o/b.pc-1);
      q.first=round(b.c/b.o-1); q.overnight=null; q.mae=0;
    }
    const age=t-q.t-1;
    if (!b) continue;
    if(age===1) q.overnight=round(b.ao/q.entry-1);
    for (const n of [5,10]) {
      if(age<n || q["r"+n]!=null) continue;
      if(b.downOpen){delayed++;continue;}
      q["r"+n]=round(b.ao*.9985/(q.entry*1.0015)-1);
      q["exit"+n]=b.d;
      q["mae"+n]=round(Math.min(q.mae,b.ao/q.entry-1));
    }
    if(q.r10!=null && q.r5!=null) {
      result[q.group].push(q);
      pending.splice(j,1);
    } else q.mae=Math.min(q.mae,b.al/q.entry-1);
  }
}
function scan(rows) {
  if(!rows.length) return;
  const d=rows[0].d,t=dates.length;
  if(dates.length && d<=dates.at(-1)) throw Error("panel out of order");
  dates.push(d);
  const sectors=new Map(), today=new Map();
  let up=0,total=0;
  for (const b of rows) {
    if(today.has(b.code)) throw Error("duplicate "+d+b.code);
    const s=state.get(b.code)||[], prior=s.at(-1);
    const scale=prior?prior.ac/b.pc:1;
    b.ao=scale*b.o; b.ac=scale*b.c; b.al=scale*b.l; b.ah=scale*b.h; b.t=t;
    const band=/^(sz30|sh68)/.test(b.code)?.2:b.code.startsWith("bj")?.3:b.st===1?.05:.1;
    const hi=Math.round(b.pc*(1+band)*100+1e-6)/100, lo=Math.round(b.pc*(1-band)*100+1e-6)/100;
    b.upOpen=b.o>=hi; b.downOpen=b.o<=lo; b.seal=b.c>=hi && b.st===0;
    b.r=b.c/b.pc-1;
    s.push(b); if(s.length>65) s.shift();
    state.set(b.code,s); today.set(b.code,b);
    if(s.length<20 || s.at(-20).t!==t-19) continue;
    b.ma20=mean(s.slice(-20).map(x=>x.ac));
    total++; if(b.ac>b.ma20)up++;
    if(s.length>=60 && s.at(-60).t===t-59) b.ma60=mean(s.slice(-60).map(x=>x.ac));
    if(b.st!==0 || !b.sector) continue;
    if(!sectors.has(b.sector))sectors.set(b.sector,{key:b.sector,ret:[],up:0,zt:0});
    const g=sectors.get(b.sector);
    g.ret.push(b.ac/s.at(-4).ac-1); g.up+=+(b.r>0); g.zt+=+b.seal;
  }
  execute(today,t);
  breadth.push(total?up/total:0);
  if(d<"2026-01-01" || !(breadth[t]>=.5 && breadth[t]>breadth[t-5]))return;
  const ranked=[...sectors.values()].filter(g=>g.ret.length>=10);
  for(const g of ranked)g.median=median(g.ret);
  ranked.sort((a,b)=>b.median-a.median);
  const leaders=new Set(ranked.slice(0,Math.ceil(ranked.length/4)).map(g=>g.key));
  for (const b of rows) {
    const s=state.get(b.code);
    if(b.st!==0 || !b.sector || !b.ma60 || !s.at(-6).ma60) continue;
    const g=sectors.get(b.sector);
    const main=leaders.has(b.sector) && g.median>0 && g.up/g.ret.length>=.55 && g.zt>+b.seal;
    const tag=shape({o:b.ao,c:b.ac,h:b.ah,l:b.al,pc:s.at(-2).ac,priorRet:s.at(-2).r,
      ma5:mean(s.slice(-5).map(x=>x.ac)),ma20:b.ma20,amount:b.amt||b.l*b.v});
    if(!tag) continue;
    const rising=b.ac>b.ma20 && b.ma20>b.ma60 && b.ma20>s.at(-6).ma20 && b.ma60>s.at(-6).ma60;
    if(!rising || b.r>.05+1e-9 || b.ac/s.at(-6).ac>1.12+1e-9)continue;
    const v20=s.slice(-21,-1);
    if(median(v20.map(x=>x.l*x.v))<5e7)continue;
    const l5=Math.min(...s.slice(-6,-1).map(x=>x.al)),h3=Math.max(...s.slice(-4,-1).map(x=>x.ah));
    const vr=b.v/median(v20.map(x=>x.v));
    const B=l5>=.97*b.ma20 && l5<=1.025*b.ma20 && b.ac>h3+1e-8 && vr>=1.2 && vr<=2.5 &&
      (b.ac-l5)/b.ac<=.05+1e-9 && median(s.slice(-6,-1).map(x=>x.v))<=median(s.slice(-26,-6).map(x=>x.v));
    const turn=tag.turn && !b.seal && !bubbleFade(s,b.ac) && (b.ac-l5)/b.ac<=.05+1e-9;
    const arms={B,isolatedB:B&&!main,coldB:B&&!main&&!tag.liquid,turn,liquid:turn&&tag.liquid,
      main:turn&&tag.liquid&&main,wick:turn&&tag.liquid&&main&&tag.wickOK,
      mid:turn&&tag.liquid&&main&&tag.wickOK&&b.amt>0&&b.amt<=5e9,
      large:turn&&main&&tag.wickOK&&b.amt>5e9,nonMainLiquid:turn&&tag.liquid&&!main&&tag.wickOK};
    for(const group of groups) if(arms[group]) {
      const key=group+b.code;
      if((last.get(key)??-100)+10>=t)continue;
      last.set(key,t);
      pending.push({t,d,code:b.code,sector:b.sector,group,main,turnover:b.amt||b.l*b.v,lowerBound:!b.amt,upper:round(tag.upper)});
    }
  }
}
async function run(file) {
  let rows=[], current="";
  for await (const line of readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity})) {
    if(line.startsWith("code,d,"))continue;
    const [code,d,o,c,h,l,v,amt,pc,st,sector]=line.split(",");
    if(!/^(sh|sz|bj)\d{6}$/.test(code)||!(+pc>0 && +v>0 && +l>0 && +o>0 && +c>0 && +h>0))throw Error("invalid row "+line);
    if(code.startsWith("bj"))continue; // 北交所缺历史行业，只进入当日全市场广度。
    if(d!==current){scan(rows);rows=[];current=d;}
    rows.push({code,d,o:+o,c:+c,h:+h,l:+l,v:+v,amt:+amt,pc:+pc,st:+st,sector});
  }
  scan(rows);
  console.log(JSON.stringify({dates,skipped,delayed,pending:pending.length,result}));
}
run(process.argv[2]).catch(err=>{console.error(err);process.exitCode=1;});
