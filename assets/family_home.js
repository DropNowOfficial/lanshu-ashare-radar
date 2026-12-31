/* 观潮 · 免盯盘家庭默认首屏渲染器
 * 只展示边缘内核 /api/family-brief 算好的唯一结论，前端绝不重算任何价位或止损线；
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
      return (root.sessionStorage && root.sessionStorage.getItem(PIN_KEY)) || getStore("guanchao_vault_pin_v1") || "";
    } catch (_e) {
      return "";
    }
  }
  function setPin(p) {
    var clean = String(p || "").trim();
    try {
      if (root.sessionStorage) root.sessionStorage.setItem(PIN_KEY, clean);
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

    renderCardList(
      $("fhHoldingsList"),
      b.holdings,
      data && data.vaultLocked ? "输入上方金库口令后即可显示家庭持仓退场线。" : "当前账本空仓休息中，没有需要操心的持仓。",
      true
    );
    renderCardList($("fhSteadyList"), b.steadyCandidates, "当前暂无符合低估值慢攒或绿灯买点的备选股票。", false);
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

  function loadBrief() {
    var sel = $("fhAcctSelect");
    var acct = (sel && sel.value) || getStore(ACCT_KEY) || "lanshu-master";
    var headers = { Accept: "application/json" };
    var pin = getPin();
    if (pin) headers["X-GuanChao-Pin"] = pin;
    fetch("/api/family-brief?account=" + encodeURIComponent(acct), { headers: headers })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.ok) throw new Error("brief_failed");
        if (Array.isArray(j.users) && sel && !sel.__populated) {
          sel.__populated = true;
          var cur = acct;
          sel.innerHTML = j.users
            .filter(function (u) { return u && !u.archived; })
            .map(function (u) {
              return '<option value="' + esc(u.key) + '">' + esc(stripLatin(u.label || "") || "家庭账本") + "</option>";
            })
            .join("");
          if (j.users.some(function (u) { return u.key === cur; })) sel.value = cur;
        }
        renderBriefPayload(j);
      })
      .catch(function () {
        renderOfflineFallback();
      });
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

    var pinBtn = $("fhPinSubmit");
    if (pinBtn) {
      pinBtn.addEventListener("click", function () {
        var inp = $("fhPinInput");
        if (inp && inp.value.trim()) {
          setPin(inp.value.trim());
          loadBrief();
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

    // 研究员附录：仅在用户点击展开时才首次按需懒加载重型终端，首屏零开销
    var appDetails = $("gcResearchAppendix");
    if (appDetails) {
      appDetails.addEventListener("toggle", function () {
        if (!appDetails.open) return;
        var mount = $("gcAppendixMount");
        if (!mount || mount.__loaded) return;
        mount.__loaded = true;
        var frame = doc.createElement("iframe");
        frame.className = "fh-appendix-frame";
        frame.id = "gcAppendixFrame";
        frame.title = "观潮研究员底层数据与回测附录";
        frame.src = "/index.html?appendix=1";
        mount.appendChild(frame);
      });
    }
  }

  bindEvents();
  loadBrief();
})(typeof window !== "undefined" ? window : globalThis);
