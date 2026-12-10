"use strict";
/* 端到端测试共用的「页面有没有报错」耳朵。
 * 页面时钟被 Playwright 固定以后，定时器回调里抛的错不再触发 pageerror，只会变成一条 console error；
 * 只听 pageerror 的话，渲染循环（setInterval）里的报错一条都听不到。所以两路都听。
 * 浏览器自己打的「资源加载失败」不是脚本报错（测试里掐掉的外部请求都会打一条），不算。 */
function watchErrors(page, into, max) {
  const errors = into || [];
  const cut = (t) => String(t).slice(0, max || 200);
  page.on("pageerror", (e) => errors.push(cut(e.message || e)));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/^Failed to load resource/.test(t)) return;
    errors.push(cut("console: " + t));
  });
  return errors;
}
module.exports = { watchErrors };
