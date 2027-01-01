/* 观潮 · 免盯盘家庭四步决策网渲染器
 * 只展示边缘内核 /api/family-brief 与 /api/family-check 算好的唯一结论，前端绝不重算价位或止损线；
 * 重型量化终端与回测模块只有在用户主动展开 #gcResearchAppendix 时才按需懒加载。 */
(function (root) {
  "use strict";
  var doc = root && root.document;
  if (!doc) return;

  // 兼容 #/elder 与 #/pro 历史锚点直达
  if (root.location && (root.location.hash === "#/elder" || root.location.hash === "#/pro")) {
    root.location.replace("/index.html" + (root.location.search || "") + root.location.hash);
    return;
  }

  var ACCT_KEY = "guanchao_active_account_v1";
  var PIN_KEY = "guanchao_family_pin_session";
  var THEME_KEY = "guanchao_theme_v1";
  var FONT_KEY = "guanchao_family_large_v1";
  var activeAppendixView = "";

  function $(id) {
    return doc.getElementById(id);
  }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function stripLatin(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/[A-Za-z]+/g, "")
      .replace(/\(\s*\)|（\s*）/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }
  function getStore(k) {
    try {
      return root.localStorage ? root.localStorage.getItem(k) : null;
    } catch (_e) {
      return null;
    }
  }
  function setStore(k, v) {
    try {
      if (root.localStorage) root.localStorage.setItem(k, v);
    } catch (_e) {}
  }
  function getPin() {
    try {
      return (root.sessionStorage && root.sessionStorage.getItem(PIN_KEY)) || getStore("guanchao_admin_pin_v1") || getStore("guanchao_vault_pin_v1") || "";
    } catch (_e) {
      return "";
    }
  }
  function setPin(p) {
    var clean = String(p || "").trim();
    try {
      if (root.sessionStorage) {
        if (clean) root.sessionStorage.setItem(PIN_KEY, clean);
        else root.sessionStorage.removeItem(PIN_KEY);
      }
      if (root.localStorage) {
        if (clean) root.localStorage.setItem("guanchao_admin_pin_v1", clean);
        else root.localStorage.removeItem("guanchao_admin_pin_v1");
      }
    } catch (_e) {}
  }

  function applyTheme(dark) {
    doc.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    var btn = $("fhThemeBtn");
    if (btn) btn.textContent = dark ? "日间纸本" : "夜间模式";
  }
  function applyLargeFont(on) {
    doc.documentElement.classList.toggle("fh-large", Boolean(on));
    var btn = $("fhFontBtn");
    if (btn) btn.textContent = on ? "标准大字" : "特大字号";
  }

  function pillClass(light) {
    return light === "GREEN" ? "fh-pill fh-pill--green" : light === "RED" ? "fh-pill fh-pill--red" : "fh-pill fh-pill--yellow";
  }
  function lightLabel(light, actionWord) {
    var prefix = light === "GREEN" ? "绿灯" : light === "RED" ? "红灯" : "黄灯";
    var act = stripLatin(actionWord || "");
    return act ? prefix + " · " + act : prefix;
  }

  function renderCardList(el, items, emptyText, isHeld) {
    if (!el) return;
    if (!Array.isArray(items) || !items.length) {
      el.innerHTML = '<p class="fh-empty">' + esc(stripLatin(emptyText)) + "</p>";
      return;
    }
    el.innerHTML = items
      .map(function (it) {
        var name = stripLatin(it.name || "") || "标的";
        var code = String(it.code || "").replace(/[^0-9]/g, "");
        var stopLine = it.hardStopText && it.hardStopText !== "--" ? "收盘红灯退场线：" + stripLatin(it.hardStopText) + " 元" : "";
        var obsLine = isHeld && it.weeklyObserveText && it.weeklyObserveText !== "--" ? "周五黄灯观察线：" + stripLatin(it.weeklyObserveText) + " 元" : "";
        var railTxt = !isHeld && it.railLabel ? stripLatin(it.railLabel) : "";
        var metaParts = [code ? "代码 " + code : "", railTxt, stopLine, obsLine].filter(Boolean);
        return (
          '<article class="fh-item">' +
          '<div class="fh-item-hd"><span class="fh-item-name">' + esc(name) + '</span><span class="' + pillClass(it.light) + '">' + esc(lightLabel(it.light, it.actionWord)) + "</span></div>" +
          (metaParts.length ? '<p class="fh-item-meta">' + esc(metaParts.join(" · ")) + "</p>" : "") +
          '<p class="fh-item-reason">' + esc(stripLatin(it.plainReason || "")) + "</p>" +
          "</article>"
        );
      })
      .join("");
  }

  function showToast(msg) {
    var t = $("fhToast");
    if (!t) return;
    t.textContent = stripLatin(msg);
    t.hidden = false;
    root.setTimeout(function () {
      t.hidden = true;
    }, 3500);
  }

  function renderBriefPayload(data) {
    var b = (data && data.brief) || data || {};
    var light = b.marketLight || "RED";
    var pill = $("fhMarketPill");
    if (pill) {
      pill.className = pillClass(light);
      pill.textContent = stripLatin((b.marketLightText || "红灯") + " · " + (b.marketPlainState || "防守休息期"));
    }
    var dt = $("fhAsOfDate");
    if (dt) dt.textContent = b.asOfDate ? "截至收盘日 " + String(b.asOfDate).replace(/[^0-9-]/g, "") : "下午三点半收盘口径";
    var push = $("fhPushBadge");
    if (push && b.pushGate && b.pushGate.reason) {
      push.textContent = stripLatin(b.pushGate.reason);
    }
    var hl = $("fhHeadline");
    if (hl && b.headline) hl.textContent = stripLatin(b.headline);

    var nums = Array.isArray(b.coreNumbers) ? b.coreNumbers.slice(0, 3) : [];
    for (var i = 0; i < 3; i++) {
      var nEl = $("fhNum" + i);
      if (nEl && nums[i]) {
        nEl.textContent = stripLatin(nums[i].value);
        if (nEl.nextElementSibling && nums[i].label) nEl.nextElementSibling.textContent = stripLatin(nums[i].label);
      }
    }

    var lines = Array.isArray(b.lines) ? b.lines.slice(0, 8).map(stripLatin) : [];
    var box = $("fhBriefLines");
    if (box) box.textContent = lines.length ? lines.join("\n") : "今天大盘处在观察防守期，不用盯盘，安心歇着。";

    var pinBar = $("fhPinBar");
    if (pinBar) pinBar.hidden = !Boolean(data && data.vaultLocked);

    var ballast = $("fhBallastBar");
    if (ballast) {
      var bl = b.ballast || {};
      var tc = Number.isFinite(Number(bl.targetCheng)) ? Number(bl.targetCheng) : 3;
      var sc = Number.isFinite(Number(bl.safeCashCheng)) ? Number(bl.safeCashCheng) : Math.max(0, 10 - tc);
      var heldArr = Array.isArray(b.holdings) ? b.holdings : [];
      var redCnt = heldArr.filter(function (x) { return x && x.light === "RED"; }).length;
      var heldSummary = heldArr.length ? "当前持仓 " + heldArr.length + " 只（红灯 " + redCnt + " 只） · " : "";
      ballast.textContent = stripLatin(
        heldSummary + "建议股票上限 " + tc + " 成 · 稳健理财与国债逆回购压舱石至少 " + sc + " 成 · 单只买进上限一成半 · 单次真退场伤总本金不超过 2% · 卖出后 10 个交易日冷静期"
      );
    }

    renderCardList(
      $("fhHoldingsList"),
      b.holdings,
      data && data.vaultLocked ? "输入上方金库口令后即可显示家庭持仓退场线。" : "当前账本空仓休息中，没有需要操心的持仓。",
      true
    );
    var slowList = Array.isArray(b.slowAccumulateCandidates) ? b.slowAccumulateCandidates : (Array.isArray(b.steadyCandidates) ? b.steadyCandidates : []);
    var trendList = Array.isArray(b.trendSwingCandidates) ? b.trendSwingCandidates : [];
    renderCardList($("fhSteadyList"), slowList, "当前暂无符合低估值高分红弱市慢攒条件的备选股票。", false);
    renderCardList($("fhTrendList"), trendList, "当前暂无需要出手的顺势波段候选股，安心等待大盘转绿。", false);
    renderCardList($("fhBlacklist"), b.blacklist, "当前关注名单内暂无触发一票否决红线的雷股。", false);
  }

  function renderOfflineFallback() {
    renderBriefPayload({
      marketLight: "YELLOW",
      marketLightText: "黄灯",
      marketPlainState: "当前未连上云端收盘接口，按免盯盘防守姿态休息",
      headline: "当前未连接实时收盘接口，今天不用急着买卖，需要看离线存档可展开下方研究员附录。",
      coreNumbers: [
        { value: "3 成", label: "建议股票总仓位上限" },
        { value: "12%", label: "收盘红灯真退场幅度" },
        { value: "3 到 6 个月", label: "单笔计划持有周期" }
      ],
      lines: [
        "【观潮收盘简报】当前未连接云端收盘接口，请先安心歇着，不要盲目下单。",
        "· 闲钱怎么管：家里股票总仓位最多留 3 成，其余闲钱放稳健理财或国债逆回购。",
        "· 跌到哪真要跑：手里若有持仓，只要收盘没比买进价跌满 12% 且公司没爆亏钱雷，盘中晃动不用管。",
        "· 打算拿多久：慢波段按 3 到 6 个月持有，不赚三五天的快钱。",
        "· 离线查看：点开页面底部的研究员附录即可查看完整内置日线与六维排雷档案。"
      ]
    });
  }

  function activeAccount() {
    var sel = $("fhAcctSelect");
    var v = sel && sel.value && sel.value !== "demo" ? sel.value : "";
    return v || getStore(ACCT_KEY) || "lanshu-master";
  }

  function loadBrief(fromPinAttempt) {
    var sel = $("fhAcctSelect");
    var acct = activeAccount();
    var headers = { Accept: "application/json" };
    var pin = getPin();
    if (pin) headers["X-GuanChao-Pin"] = pin;
    fetch("/api/family-brief?account=" + encodeURIComponent(acct), { headers: headers })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.ok) throw new Error("brief_failed");
        if (j.vaultLocked) {
          if (pin) {
            setPin("");
            if (fromPinAttempt) showToast("口令不正确，请重新输入");
          }
          if (sel) {
            sel.__populated = false;
            sel.innerHTML = '<option value="demo">公开演示账本（解锁后切换实盘）</option>';
          }
        } else if (Array.isArray(j.users) && j.users.length && sel && !sel.__populated) {
          sel.__populated = true;
          var cur = getStore(ACCT_KEY) || acct;
          sel.innerHTML = j.users
            .filter(function (u) { return u && !u.archived; })
            .map(function (u) {
              return '<option value="' + esc(u.key) + '">' + esc(stripLatin(u.label || "") || "家庭账本") + "</option>";
            })
            .join("");
          if (j.users.some(function (u) { return u.key === cur; })) sel.value = cur;
          if (fromPinAttempt) showToast("家庭账本已解锁");
        }
        renderBriefPayload(j);
      })
      .catch(function () {
        renderOfflineFallback();
      });
  }

  function renderCheckResult(chk, errText) {
    var box = $("fhCheckResult");
    if (!box) return;
    box.hidden = false;
    if (errText || !chk) {
      box.innerHTML = '<p class="fh-item-reason">' + esc(stripLatin(errText || "暂时未能完成核验，请稍后重试。")) + "</p>";
      return;
    }
    var name = stripLatin(chk.name || "") || "标的";
    var code = String(chk.code || "").replace(/[^0-9]/g, "");
    var stopTxt = chk.hardStopText && chk.hardStopText !== "--" ? " · 参考收盘保护线 " + stripLatin(chk.hardStopText) + " 元" : "";
    var railTxt = chk.railLabel ? " · " + stripLatin(chk.railLabel) : "";
    var qs = Array.isArray(chk.questions) ? chk.questions : [];
    var qHtml = qs
      .map(function (q) {
        var qPill = q.pass ? "fh-pill fh-pill--green" : "fh-pill fh-pill--red";
        return (
          '<div class="fh-q-item">' +
          '<div class="fh-item-hd"><strong>' + esc(stripLatin(q.title || "")) + '</strong><span class="' + qPill + '">' + esc(stripLatin(q.verdict || "")) + "</span></div>" +
          '<p class="fh-item-meta">' + esc(stripLatin(q.detail || "")) + "</p>" +
          "</div>"
        );
      })
      .join("");
    box.innerHTML =
      '<div class="fh-item-hd"><span class="fh-item-name">' + esc(name + (code ? "（代码 " + code + "）" : "")) + '</span><span class="' + pillClass(chk.light) + '">' + esc(lightLabel(chk.light, chk.actionWord)) + "</span></div>" +
      '<p class="fh-item-reason">' + esc(stripLatin((chk.plainReason || "") + railTxt + stopTxt)) + "</p>" +
      '<div class="fh-q-list">' + qHtml + "</div>";
  }

  function runThreeQuestionCheck() {
    var inp = $("fhCheckInput");
    var q = inp ? String(inp.value || "").trim() : "";
    if (!q) {
      renderCheckResult(null, "请先输入六位股票代码或股票中文简称。");
      return;
    }
    renderCheckResult(null, "正在为您核查账目监管、估值泡沫与限售解禁公告…");
    var headers = { Accept: "application/json" };
    var pin = getPin();
    if (pin) headers["X-GuanChao-Pin"] = pin;
    fetch("/api/family-check?q=" + encodeURIComponent(q) + "&account=" + encodeURIComponent(activeAccount()), { headers: headers })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.ok || !j.check) {
          renderCheckResult(null, (j && j.message) || "未查到该股票，请核对六位代码或准确简称。");
          return;
        }
        renderCheckResult(j.check, "");
      })
      .catch(function () {
        renderCheckResult(null, "网络暂时未连上云端安检接口，也可点开下方研究员附录查看离线排雷档案。");
      });
  }

  function appendixUrl(viewId) {
    return "/index.html?appendix=1" + (viewId ? "&view=" + encodeURIComponent(viewId) : "");
  }

  function ensureAppendixFrame(viewId) {
    if (viewId) activeAppendixView = viewId;
    var targetSrc = appendixUrl(activeAppendixView);
    var fullLink = $("fhFullAppendixLink");
    if (fullLink) fullLink.href = targetSrc;
    var mount = $("gcAppendixMount");
    if (!mount) return;
    var existing = $("gcAppendixFrame");
    if (existing) {
      if (viewId && existing.getAttribute("src") !== targetSrc) existing.src = targetSrc;
      return;
    }
    mount.__loaded = true;
    var frame = doc.createElement("iframe");
    frame.className = "fh-appendix-frame";
    frame.id = "gcAppendixFrame";
    frame.title = "观潮研究员底层数据与回测附录";
    frame.src = targetSrc;
    mount.appendChild(frame);
  }

  function bindEvents() {
    var darkInit = getStore(THEME_KEY) === "dark" || getStore("lanshu_theme") === "ink";
    applyTheme(darkInit);
    var largeInit = getStore(FONT_KEY) === "1";
    applyLargeFont(largeInit);

    var sel = $("fhAcctSelect");
    var savedAcct = getStore(ACCT_KEY);
    if (sel && savedAcct) sel.value = savedAcct;
    if (sel) {
      sel.addEventListener("change", function () {
        setStore(ACCT_KEY, sel.value);
        loadBrief();
      });
    }

    var fontBtn = $("fhFontBtn");
    if (fontBtn) {
      fontBtn.addEventListener("click", function () {
        var next = !doc.documentElement.classList.contains("fh-large");
        setStore(FONT_KEY, next ? "1" : "0");
        applyLargeFont(next);
      });
    }

    var themeBtn = $("fhThemeBtn");
    if (themeBtn) {
      themeBtn.addEventListener("click", function () {
        var next = doc.documentElement.getAttribute("data-theme") !== "dark";
        setStore(THEME_KEY, next ? "dark" : "light");
        applyTheme(next);
      });
    }

    var nav = $("fhMindNav");
    if (nav) {
      nav.addEventListener("click", function (e) {
        var t = e.target && e.target.closest ? e.target.closest("button") : null;
        if (!t) return;
        var sid = t.getAttribute("data-scroll-to");
        if (sid && $(sid) && $(sid).scrollIntoView) {
          $(sid).scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        if (t.getAttribute("data-open-appendix")) {
          var det = $("gcResearchAppendix");
          if (det) {
            det.open = true;
            ensureAppendixFrame("");
            if (det.scrollIntoView) det.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
      });
    }

    var pinBtn = $("fhPinSubmit");
    var pinInp = $("fhPinInput");
    function submitFamilyPin() {
      if (pinInp && pinInp.value.trim()) {
        setPin(pinInp.value.trim());
        pinInp.value = "";
        loadBrief(true);
      }
    }
    if (pinBtn) pinBtn.addEventListener("click", submitFamilyPin);
    if (pinInp) pinInp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); submitFamilyPin(); } });

    var checkBtn = $("fhCheckBtn");
    if (checkBtn) checkBtn.addEventListener("click", runThreeQuestionCheck);
    var checkInp = $("fhCheckInput");
    if (checkInp) {
      checkInp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          runThreeQuestionCheck();
        }
      });
    }

    var copyBtn = $("fhCopyBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        var box = $("fhBriefLines");
        var txt = box ? box.textContent : "";
        if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
          root.navigator.clipboard.writeText(txt).then(function () {
            showToast("已复制简报，可直接粘贴到家庭微信群");
          });
        }
      });
    }

    var speakBtn = $("fhSpeakBtn");
    if (speakBtn) {
      speakBtn.addEventListener("click", function () {
        var box = $("fhBriefLines");
        var txt = box ? box.textContent : "";
        if (!root.speechSynthesis || typeof root.SpeechSynthesisUtterance !== "function") {
          showToast("当前浏览器不支持语音播报");
          return;
        }
        root.speechSynthesis.cancel();
        var u = new root.SpeechSynthesisUtterance(txt.replace(/[·【】]/g, "，"));
        u.lang = "zh-CN";
        u.rate = 0.88;
        root.speechSynthesis.speak(u);
        showToast("正在慢速为您朗读今日简报");
      });
    }

    var appDetails = $("gcResearchAppendix");
    if (appDetails) {
      appDetails.addEventListener("toggle", function () {
        if (!appDetails.open) return;
        ensureAppendixFrame("");
      });
    }

    var stationGrid = $("fhStationGrid");
    if (stationGrid) {
      stationGrid.addEventListener("click", function (e) {
        var btn = e.target && e.target.closest ? e.target.closest("[data-app-view]") : null;
        if (!btn) return;
        var viewId = btn.getAttribute("data-app-view") || "";
        var det = $("gcResearchAppendix");
        if (det && !det.open) det.open = true;
        ensureAppendixFrame(viewId);
      });
    }
  }

  bindEvents();
  loadBrief();
})(typeof window !== "undefined" ? window : globalThis);
