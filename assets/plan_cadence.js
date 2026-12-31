/* 观潮 · 交易计划的账户口径。
 * 全站只有一个节奏：波段（止损约 2.2 倍日均波幅、只看收盘）。价位由 GuanChaoKernel 统一给出；
 * 这里只负责把账户页（GuanChaoV10）按风险预算算出的「单笔风险额度 / 单票上限」交给引擎，用来算整手股数。 */
(function (root) {
  "use strict";
  var SQ = root.SwingQuantEngine;
  if (!SQ || !SQ.setPlanProfile) return;
  function rerender() {
    try {
      root.LanShuApp && root.LanShuApp.rerender && root.LanShuApp.rerender();
      root.dispatchEvent(new Event("resize"));
    } catch (e) {}
  }
  SQ.setPlanProfile({ mode: "SWING" });
  root.GuanChaoCadence = {
    // 账户页算出风险预算后调用：单笔风险额度与单票上限（元）
    setSizing: function (riskPerTradeYuan, maxPositionYuan) {
      var before = SQ.getPlanProfile();
      SQ.setPlanProfile({ riskPerTradeYuan: riskPerTradeYuan, maxPositionYuan: maxPositionYuan });
      var after = SQ.getPlanProfile();
      if (before.riskPerTradeYuan !== after.riskPerTradeYuan || before.maxPositionYuan !== after.maxPositionYuan) rerender();
    },
    // 免盯盘家庭口径：单票买进上限 <= 15% 总资金，单次真止损伤总本金 <= 2%
    familyCapsFromCapital: function (capitalYuan) {
      var cap = Number(capitalYuan);
      if (!isFinite(cap) || !(cap > 0)) return { riskPerTradeYuan: null, maxPositionYuan: null, maxPosPct: 15, maxLossPct: 2 };
      return { riskPerTradeYuan: Math.floor(cap * 0.02), maxPositionYuan: Math.floor(cap * 0.15), maxPosPct: 15, maxLossPct: 2 };
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
