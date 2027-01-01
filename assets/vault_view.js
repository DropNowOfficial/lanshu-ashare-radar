(function () {
  "use strict";
  const V = window.GuanChaoVault;
  if (!V || typeof document === "undefined") return;
  const MOUNTS = ["gcUserSwitch", "gcUserSwitchPort", "gcUserSwitchElder"];
  const esc = (v) => String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const app = () => window.LanShuApp || null;
  const $ = (id) => document.getElementById(id);
  let openMount = "";
  let pinResolve = null;
  let editing = null;
  let lastSwitchMs = null;

  const FALLBACK_LABELS = { "lanshu-master": "我的账本", "family-elder": "家人账本" };
  const fallbackLabel = (key) => FALLBACK_LABELS[key] || key;
  function visibleUsers() {
    const list = V.users().filter((u) => !u.archived);
    return list.some((u) => u.key === V.account()) ? list : [{ key: V.account(), label: fallbackLabel(V.account()), capitalYuan: null, star688: false, elderMode: false }].concat(list);
  }
  function badges(u) {
    const out = [];
    if (u.elderMode) out.push("长辈大字");
    out.push(u.star688 ? "科创板已开" : "科创板未开");
    if (typeof u.capitalYuan === "number") out.push("基准 " + (u.capitalYuan >= 10000 ? +(u.capitalYuan / 10000).toFixed(1) + " 万" : u.capitalYuan + " 元"));
    return out.join(" · ");
  }
  const isDemo = () => document.documentElement.dataset.publicDemo === "1";
  function lockLine() {
    const st = V.status();
    if (isDemo()) return '<p class="gc-user-hint">公开演示：以上都是虚构示例账本，改动刷新后复原。</p>';
    if (!V.vaultLock()) return '<p class="gc-user-hint">这个部署没有开口令锁，知道网址的人都能读到账本。</p>';
    if (st === "LOCKED" || !V.hasPin()) return '<button type="button" class="gc-user-act" data-vault="unlock">输入口令解锁</button>';
    return '<button type="button" class="gc-user-act" data-vault="lock">锁定这台设备（清掉本机口令和缓存）</button>';
  }
  function menuHtml() {
    const cur = V.account();
    return (
      '<div class="gc-user-menu" role="menu">' +
      visibleUsers()
        .map(
          (u) =>
            '<button type="button" role="menuitemradio" aria-checked="' +
            (u.key === cur) +
            '" class="gc-user-item' +
            (u.key === cur ? " on" : "") +
            '" data-vault-user="' +
            esc(u.key) +
            '"><b>' +
            esc(u.label) +
            "</b><span>" +
            esc(badges(u)) +
            "</span></button>",
        )
        .join("") +
      '<div class="gc-user-sep"></div>' +
      (isDemo()
        ? ""
        : '<button type="button" class="gc-user-act" data-vault="new">＋ 新建用户</button>' +
          '<button type="button" class="gc-user-act" data-vault="edit">修改当前用户</button>' +
          (V.users().length > 2 || V.users().some((u) => u.archived) ? '<button type="button" class="gc-user-act" data-vault="tidy">整理用户列表</button>' : "")) +
      lockLine() +
      "</div>"
    );
  }
  function render() {
    const u = V.userOf() || { label: fallbackLabel(V.account()) };
    const locked = V.status() === "LOCKED";
    MOUNTS.forEach((id) => {
      const el = $(id);
      if (!el) return;
      const open = openMount === id;
      el.innerHTML =
        '<button type="button" class="gc-user-btn" data-vault="menu" aria-haspopup="menu" aria-expanded="' +
        open +
        '" title="切换用户"><span class="gc-user-dot' +
        (locked ? " locked" : "") +
        '"></span><span class="gc-user-name">' +
        esc(u.label) +
        '</span><span class="gc-user-caret">▾</span></button>' +
        (open ? menuHtml() : "");
    });
    ["gcVaultBanner", "gcVaultBannerElder"].forEach((id) => {
      const banner = $(id);
      if (!banner) return;
      banner.hidden = !locked;
      banner.innerHTML = locked ? '<span>账本已上锁：没有口令，这台设备上不显示任何持仓。</span><button type="button" class="gc-user-act" data-vault="unlock">输入口令</button>' : "";
    });
  }

  function modal(html) {
    const m = $("gcVaultModal");
    if (!m) return null;
    m.innerHTML = '<div class="gc-modal-card" role="dialog" aria-modal="true">' + html + "</div>";
    m.hidden = false;
    const first = m.querySelector("input");
    first && first.focus();
    return m;
  }
  function closeModal() {
    const m = $("gcVaultModal");
    m && ((m.hidden = true), (m.innerHTML = ""));
    editing = null;
  }
  function askPin() {
    if (pinResolve) return new Promise((r) => void pinWaiters.push(r));
    return new Promise((resolve) => {
      pinResolve = resolve;
      modal(
        '<h3 class="gc-modal-h">输入口令</h3>' +
          '<p class="gc-modal-p">这个账本开了口令锁。口令只存在这台设备上，点用户菜单里的「锁定这台设备」随时清掉。</p>' +
          '<form data-vault-form="pin"><input type="password" class="gc-modal-in" id="gcPinInput" autocomplete="off" placeholder="口令" aria-label="口令">' +
          '<p class="gc-modal-err" id="gcPinErr" role="alert"></p>' +
          '<div class="gc-modal-row"><button type="button" class="gc-user-act" data-vault="pin-cancel">先不解锁</button><button type="submit" class="gc-modal-go">解锁</button></div></form>',
      );
    });
  }
  const pinWaiters = [];
  function settlePin(okFlag) {
    const r = pinResolve;
    pinResolve = null;
    closeModal();
    r && r(okFlag);
    pinWaiters.splice(0).forEach((w) => w(okFlag));
    render();
  }
  async function submitPin() {
    const input = $("gcPinInput");
    const err = $("gcPinErr");
    const res = await V.unlock(input ? input.value : "");
    if (res.ok) return void settlePin(true);
    err && (err.textContent = res.error === "pin_format" ? "口令只能用英文字母、数字和常见符号，不能有空格。" : res.error === "pin_invalid" ? "口令不对，再试一次。" : "没连上服务器，稍后再试。");
    input && input.select();
  }
  async function unlockFromMenu() {
    if (await askPin()) {
      await V.listUsers({ interactive: false });
      app() && app().reloadLedger && app().reloadLedger();
    }
  }
  function lockNow() {
    V.lockDevice();
    app() && app().onVaultLocked && app().onVaultLocked();
    render();
  }

  function openEditor(mode) {
    const u = mode === "edit" ? V.userOf() || { key: V.account(), label: V.account(), capitalYuan: null, star688: false, elderMode: false } : { key: "", label: "", capitalYuan: null, star688: false, elderMode: false };
    editing = { mode, key: u.key };
    modal(
      '<h3 class="gc-modal-h">' +
        (mode === "edit" ? "修改当前用户" : "新建用户") +
        "</h3>" +
        '<form data-vault-form="user">' +
        '<label class="gc-modal-l">名称<input type="text" class="gc-modal-in" id="gcUserLabel" maxlength="24" value="' +
        esc(u.label) +
        '" placeholder="比如：外婆"></label>' +
        '<label class="gc-modal-l">资金基准（元，可不填）<input type="number" class="gc-modal-in num" id="gcUserCapital" min="0" step="1000" value="' +
        (typeof u.capitalYuan === "number" ? u.capitalYuan : "") +
        '"></label>' +
        '<label class="gc-modal-c"><input type="checkbox" id="gcUserStar"' +
        (u.star688 ? " checked" : "") +
        "> 已开通科创板（688）交易权限</label>" +
        '<label class="gc-modal-c"><input type="checkbox" id="gcUserElder"' +
        (u.elderMode ? " checked" : "") +
        "> 切到这个用户时自动用长辈大字版</label>" +
        '<p class="gc-modal-err" id="gcUserErr" role="alert"></p>' +
        '<div class="gc-modal-row"><button type="button" class="gc-user-act" data-vault="modal-cancel">取消</button><button type="submit" class="gc-modal-go">保存</button></div></form>',
    );
  }
  let tidyNote = "";
  function openTidy() {
    const cur = V.account();
    editing = { mode: "tidy", key: cur };
    modal(
      '<h3 class="gc-modal-h">整理用户列表</h3>' +
        '<p class="gc-modal-p">收起只是不在切换列表里显示。账本和持仓原样留在云端，随时可以放回来。</p>' +
        '<div class="gc-tidy">' +
        V.users()
          .map(
            (u) =>
              '<div class="gc-tidy-row" data-vault-tidy="' +
              esc(u.key) +
              '"><span class="gc-tidy-name"><b>' +
              esc(u.label) +
              "</b><small>" +
              esc(u.key) +
              "</small></span>" +
              (u.key === cur
                ? '<span class="gc-tidy-tag">正在使用</span>'
                : u.archived
                  ? '<button type="button" class="gc-user-act" data-vault="show-user">放回列表</button>'
                  : '<button type="button" class="gc-user-act" data-vault="hide-user">收起</button>') +
              "</div>",
          )
          .join("") +
        "</div>" +
        '<p class="gc-modal-err" id="gcTidyErr" role="alert">' +
        esc(tidyNote) +
        "</p>" +
        '<div class="gc-modal-row"><button type="button" class="gc-modal-go" data-vault="modal-cancel">好了</button></div>',
    );
  }
  async function setArchived(key, archived) {
    const res = await V.updateUser(key, { archived });
    if (!res.ok && res.error === "rev_conflict") await V.listUsers({ interactive: false });
    tidyNote = res.ok ? "" : res.locked ? "账本已上锁，先解锁再整理。" : res.error === "rev_conflict" ? "用户目录刚在别处改过，已刷新，请再点一次。" : "没连上服务器，稍后再试。";
    if (editing && editing.mode === "tidy") openTidy();
    render();
  }
  async function submitUser() {
    if (!editing) return;
    const label = ($("gcUserLabel").value || "").trim();
    const capRaw = $("gcUserCapital").value;
    const err = $("gcUserErr");
    if (!label) return void (err.textContent = "先起个名字。");
    const fields = { label, capitalYuan: capRaw === "" ? null : Math.round(Number(capRaw)), star688: $("gcUserStar").checked, elderMode: $("gcUserElder").checked };
    if (fields.capitalYuan !== null && !(fields.capitalYuan >= 0)) return void (err.textContent = "资金基准要填一个不小于 0 的数。");
    const mode = editing.mode;
    const res = mode === "edit" ? await V.updateUser(editing.key, fields) : await V.createUser(fields);
    if (!res.ok) {
      if (res.error === "rev_conflict") await V.listUsers({ interactive: false });
      return void (err.textContent = res.locked ? "账本已上锁，先解锁再改。" : res.error === "rev_conflict" ? "用户目录刚在别处改过，已刷新，请再点一次保存。" : res.error === "unknown_user" ? "这个用户还没登记进目录，先新建。" : "没保存上，稍后再试。");
    }
    closeModal();
    if (mode === "new" && res.created) switchTo(res.created);
    else app() && app().onUserProfileChanged && app().onUserProfileChanged(fields);
    render();
  }
  function switchTo(key) {
    const t0 = performance.now();
    openMount = "";
    const changed = app() && app().switchAccount ? app().switchAccount(key) : false;
    render();
    if (changed) lastSwitchMs = performance.now() - t0;
  }

  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-vault],[data-vault-user]") : null;
    if (!t) {
      if (openMount && !(e.target.closest && e.target.closest(".gc-user-menu"))) ((openMount = ""), render());
      return;
    }
    const userKey = t.getAttribute("data-vault-user");
    if (userKey) return void switchTo(userKey);
    const act = t.getAttribute("data-vault");
    if (act === "menu") {
      const mount = t.parentElement && t.parentElement.id;
      openMount = openMount === mount ? "" : mount;
      render();
      if (openMount && !V.users().length) V.listUsers({ interactive: false });
    } else if (act === "new" || act === "edit") ((openMount = ""), render(), openEditor(act));
    else if (act === "tidy") ((openMount = ""), (tidyNote = ""), render(), openTidy());
    else if (act === "hide-user" || act === "show-user") {
      const row = t.closest("[data-vault-tidy]");
      row && setArchived(row.getAttribute("data-vault-tidy"), act === "hide-user");
    }
    else if (act === "lock") ((openMount = ""), lockNow());
    else if (act === "unlock") ((openMount = ""), render(), unlockFromMenu());
    else if (act === "pin-cancel") settlePin(false);
    else if (act === "modal-cancel") closeModal();
  });
  document.addEventListener("submit", (e) => {
    const f = e.target && e.target.getAttribute ? e.target.getAttribute("data-vault-form") : null;
    if (!f) return;
    e.preventDefault();
    f === "pin" ? submitPin() : submitUser();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (pinResolve) settlePin(false);
    else if (editing) closeModal();
    else if (openMount) ((openMount = ""), render());
  });

  V.onNeedUnlock(askPin);
  V.onChange(render);
  window.GuanChaoVaultView = { render, askPin, lastSwitchMs: () => lastSwitchMs };
  const boot = () => {
    render();
    V.listUsers({ interactive: false });
  };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", boot) : boot();
})();
