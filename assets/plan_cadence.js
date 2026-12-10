/* 观潮 · 交易计划节奏档的浏览器端开关。
 * 引擎（SwingQuantEngine）默认是 v4.0 的「短线箱体」口径；页面加载时在这里切到「波段」档（除非用户自己选回短线），
 * 并把选择记在本机。仓位上限与单笔风险额度由账户页（GuanChaoV10）按风险预算推过来。 */
(function (root) {
  "use strict";
  var KEY = "guanchao_plan_mode_v1";
  var SQ = root.SwingQuantEngine;
  if (!SQ || !SQ.setPlanProfile) return;
  var LABELS = { SWING: "波段", TACTICAL: "短线" };
  function read() {
    try {
      return root.localStorage.getItem(KEY) === "TACTICAL" ? "TACTICAL" : "SWING";
    } catch (e) {
      return "SWING";
    }
  }
  function rerender() {
    try {
      root.LanShuApp && root.LanShuApp.rerender && root.LanShuApp.rerender();
      root.dispatchEvent(new Event("resize"));
    } catch (e) {}
  }
  SQ.setPlanProfile({ mode: read() });
  root.GuanChaoCadence = {
    KEY: KEY,
    LABELS: LABELS,
    getMode: function () {
      return SQ.getPlanProfile().mode;
    },
    setMode: function (mode) {
      if (mode !== "SWING" && mode !== "TACTICAL") return SQ.getPlanProfile().mode;
      SQ.setPlanProfile({ mode: mode });
      try {
        root.localStorage.setItem(KEY, mode);
      } catch (e) {}
      rerender();
      return mode;
    },
    // 账户页算出风险预算后调用：单笔风险额度与单票上限（元）
    setSizing: function (riskPerTradeYuan, maxPositionYuan) {
      var before = SQ.getPlanProfile();
      SQ.setPlanProfile({ riskPerTradeYuan: riskPerTradeYuan, maxPositionYuan: maxPositionYuan });
      var after = SQ.getPlanProfile();
      if (before.riskPerTradeYuan !== after.riskPerTradeYuan || before.maxPositionYuan !== after.maxPositionYuan) rerender();
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
