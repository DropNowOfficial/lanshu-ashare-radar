"use strict";
/* 测试 / 本地开发专用：确定性的合成日线。
 * 沙箱里取不到真实历史 K 线，这里按「真实昨收」往回推一段随机游走，只用来验证逻辑（不变性、状态机、界面排版）。
 * 它不代表任何真实走势，绝不进入线上数据；用到它的地方都要写明「合成」。 */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
function tradingDays(endDate, count) {
  const out = [];
  let t = Date.parse(endDate + "T00:00:00Z");
  while (out.length < count) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.unshift(d.toISOString().slice(0, 10));
    t -= 86400000;
  }
  return out;
}
/* opts: { decimals=2, drift=0.02 (越大越偏上涨), vol=0.05 (单日波动幅度), baseVolume=100000 } */
function synthBars(endDate, count, lastClose, seed, opts) {
  const o = opts || {};
  const dp = o.decimals === 3 ? 3 : 2;
  const r = (v) => +Number(v).toFixed(dp);
  const rnd = rng(seed);
  const days = tradingDays(endDate, count);
  const vol = o.vol === undefined ? 0.05 : o.vol;
  const bias = 0.5 - (o.drift === undefined ? 0.02 : o.drift);
  const cl = [lastClose];
  for (let i = 1; i < count; i++) cl.unshift(r(cl[0] / (1 + (rnd() - bias) * vol)));
  return days.map((d, i) => {
    const c = cl[i];
    const pc = i ? cl[i - 1] : c;
    const h = r(Math.max(c, pc) * (1 + rnd() * vol * 0.4));
    const l = r(Math.min(c, pc) * (1 - rnd() * vol * 0.4));
    return { d, o: pc, h, l, c, v: (o.baseVolume || 100000) + Math.floor(rnd() * 50000) };
  });
}
/* 把最后一根改成「缩量阳线」（收盘价不变）：前一根收盘压到它下方、今天开在前收、量缩到很小。
 * 只给需要「买入区已确认」这个前提的测试用；返回新数组，不改原数组。 */
function confirmDip(bars) {
  const out = bars.map((b) => Object.assign({}, b));
  const n = out.length;
  const last = out[n - 1];
  const prev = out[n - 2];
  const pc = +(last.c * 0.99).toFixed(2);
  prev.c = pc;
  prev.h = Math.max(prev.h, pc);
  prev.l = Math.min(prev.l, pc);
  last.o = pc;
  last.h = Math.max(last.h, last.c);
  last.l = Math.min(last.l, pc);
  last.v = 1000;
  return out;
}
module.exports = { rng, tradingDays, synthBars, confirmDip };
