"use strict";
/* 只读研究原型。输入均为调用方冻结的快照，不访问账户，不输出委托或建议数量。
 * node scripts/resonance.js < inputs.json
 * 历史试验复用 shape，板块与涨停梯队只能用当日行业横截面代理。 */
require("../assets/swing_quant_engine");
const core = require("../assets/decision_kernel").core;

function shape({o,h,l,c,pc,priorRet,ma5,ma20,amount}) {
  if (![o,h,l,c,pc,ma5,ma20,amount].every(x=>Number.isFinite(x) && x>0) ||
      !Number.isFinite(priorRet) || h<=l || l>Math.min(o,c) || h<Math.max(o,c)) return null;
  const upper = (h - Math.max(o,c))/(h-l);
  const turn = c>pc && c>o && c>=ma5 && c>ma20 && (priorRet<0 || l<=ma5);
  return {turn, liquid:amount>=5e8, upper, wickOK:upper<=0.35};
}
function resonance(input) {
  input = input || {};
  const {boards,pulse,decision={},at,day,boardName,peers,crowding,auction,price1457} = input;
  const verdict = core.presentation(core.decide(decision));
  const veto = [], missing = [];
  const asOf = Date.parse(at);
  const usable = snap => snap && snap.ok===true && !snap.stale && Date.parse(snap.asOf)<=asOf &&
    Date.parse(snap.asOf)>=Date.parse(day+"T15:00:00+08:00") &&
    Date.parse(snap.asOf)<Date.parse(input.nextDay+"T09:15:00+08:00");
  const board = usable(boards) && Array.isArray(boards.items) && boards.items.find(x=>x && x.name===boardName);
  const session = usable(pulse) && [pulse.session,pulse.prev].find(x=>x && x.date===day && !x.empty && !x.degraded);
  const quote = shape(input.bar||{});
  const sealed = session && Array.isArray(session.zt) ? session.zt.filter(Boolean).map(x=>String(x.code)) : null;
  const ladder = sealed && Array.isArray(peers) ? [...new Set(peers.map(String))].filter(x=>/^\d{6}$/.test(x) && x!==String(decision.code) && sealed.includes(x)) : null;
  if (!day || !Number.isFinite(asOf) || !input.bar || day!==input.bar.d || !verdict.levels ||
      day!==verdict.levels.lastClosedDate || !Number.isFinite(decision.nowMs) || decision.nowMs>asOf) missing.push("日期或内核未核验");
  const net = board ? (board.mainNetInflow ?? board.netInflow) : null;
  if (!Number.isFinite(net)) missing.push("资金口径缺失");
  else if (!(net>0)) veto.push("板块净流出");
  if (!ladder) missing.push("涨停池未核验");
  else if (!ladder.length) veto.push("同线无其他封板");
  const bars = Array.isArray(decision.bars) ? decision.bars.filter(b=>b.d<=day) : [];
  const last = bars.at(-1);
  if (!last || !input.bar || ["o","c","h","l"].some(k=>input.bar[k]!==last[k]) ||
      bars.length<2 || input.bar.pc!==bars.at(-2).c) missing.push("日线与快照不一致");
  if (!quote) missing.push("量价不全或一字");
  else {
    if (!Number.isFinite(price1457) || price1457<input.bar.l || price1457>input.bar.h) missing.push("尾盘未核验");
    else if (price1457<=input.bar.pc && input.bar.c>input.bar.pc) veto.push("仅收盘竞价翻红");
    if (sealed && sealed.includes(String(decision.code))) veto.push("个股已封板");
    if (!quote.liquid) veto.push("成交不足五亿");
    if (!quote.turn) veto.push("未出现回踩转强");
    if (!quote.wickOK) veto.push("上影超过振幅35%");
  }
  const crowd = usable(crowding) && crowding.lastDate===day && Number.isFinite(crowding.shareToday) &&
    Array.isArray(crowding.shareHistory) && crowding.shareHistory.length===60 && crowding.shareHistory.every(Number.isFinite)
    ? crowding.shareHistory.filter(x=>x<=crowding.shareToday).length/60 : null;
  if (crowd!==null && crowd>0.9) veto.push("代理拥挤度超过90%");
  // 仅用下一交易日 09:25 的最终撮合，展示研究标签，绝不回填前日信号。
  let auctionPass = null;
  if (auction && auction.final===true && auction.day===input.nextDay && auction.day>day &&
      asOf>=Date.parse(auction.day+"T09:25:00+08:00") && Number.isFinite(auction.price) && auction.price>0 && input.bar && auction.reference===input.bar.c) {
    const gap = auction.price/auction.reference - 1;
    auctionPass = gap>=-0.02000001 && gap<=0.03000001;
    if (!auctionPass) veto.push("开盘跳空超界");
  }
  const confirmed = core.entryAllowed(verdict);
  if (!confirmed) veto.push("内核未允许入场");
  return {day, code:decision.code, zone:verdict.zone, source:boards && boards.source, boardName,
    flowLabel:boards && boards.flowLabel, net, ladder,
    crowd, crowdBasis:crowd===null?null:crowding.basis, quote, auctionPass, missing, veto,
    status:missing.length?"UNKNOWN":veto.length?"BLOCKED":auctionPass===true?"RESEARCH_MATCH":"PENDING_AUCTION"};
}
module.exports={shape,resonance};
if (require.main===module) {
  const data=JSON.parse(require("fs").readFileSync(0,"utf8"));
  console.log(JSON.stringify(Array.isArray(data)?data.map(resonance):resonance(data),null,2));
}
