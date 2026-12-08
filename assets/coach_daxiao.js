"use strict";
(function () {
  const TOUR_STEPS = [
    {
      target: "#topGateBadge",
      view: "viewChart",
      badge: "第 1/8 课 · 大盘总阀门",
      mood: "calm",
      title: "大盘门控与 W 底双脚坐标",
      body: "波段交易先看天时。上证守住 MA20 亮绿灯（仓位≤50%），微破 MA20 但守住 MA10（3,598.70）亮黄灯防守（仓位≤35%）；一旦收盘跌破 MA10 触发断路器强制空仓。虽然社保 117 号令夯实了制度底，但技术上仍要等 3,505~3,565 右脚企稳放量，若跌破 11 月 26 日左脚 3,455.04 点则 W 底证伪。"
    },
    {
      target: "#btnManualSync",
      view: "viewChart",
      badge: "第 2/8 课 · 自主实时行情",
      mood: "smile",
      title: "腾讯 + 东财双通道秒级直连",
      body: "专业盯盘绝不靠手动导表格。终端在浏览器内默认每 5 秒自动向腾讯财经主通道与东方财富备通道拉取沪深指数、34 只观察池最新价与五档挂单（顶部可切 3s / 5s / 10s 或点击胶囊立即刷新），盘中实时重算全部均线、乖离率与买卖信号。"
    },
    {
      target: "#paneLeft",
      view: "viewChart",
      badge: "第 3/8 课 · 全市场任意接入",
      mood: "smile",
      title: "输入 6 位代码接入任意 A 股",
      body: "左栏顶部输入任意 6 位 A 股代码（如 601138、688795）回车，引擎会自动拉取该股最近 120 个交易日前复权日 K 线与实时五档盘口并算好六维门控。下方「买点 / 观察 / 陷阱 / ★」标签可一键过滤出当天真正达标的右侧好股。"
    },
    {
      target: "#chartStage",
      view: "viewChart",
      badge: "第 4/8 课 · 图表与锚带判读",
      mood: "calm",
      title: "日 K 击球锚带与实时分时均价线",
      body: "日 K 图上，青瓷色底纹带 [0.98×MA20, 1.03×MA20] 是多头回踩的安全击球区，朱砂虚线是硬止损红线，▲买/▼卖标注历史零未来函数成交点。盘中切到「实时分时」，重点看黑线（现价）是否稳站在黄线（VWAP 全天成交均价线）上方。"
    },
    {
      target: "#orderBookBox",
      view: "viewChart",
      badge: "第 5/8 课 · 盘口与好股三尺",
      mood: "smile",
      title: "五档委买委卖与“远离黑五类”",
      body: "右栏上方实时展示卖一至卖五、买一至买五挂单厚度；下方盘口快照重点核对市盈率（PE）与股息率。做好人、买好股、得好报：亏损股（PE<0）与绩差高估题材股属于高危区，高股息与正现金流蓝筹在底部震荡期才有安全垫。"
    },
    {
      target: "#execBoxCard",
      view: "viewChart",
      badge: "第 6/8 课 · 止损与 T+1 纪律",
      mood: "warn",
      title: "波段执行指令与硬止损红线",
      body: "A 股实行 T+1 制度，当天买入无法当天止损，因此严禁盘中追高连板股。本系统坚持「t 日尾盘/收盘确认信号，t+1 日开盘非一字涨停分仓 ≤15%」，硬止损取 入场价×93.5% 与 0.98×MA20 的较高值，破线无条件截断亏损。"
    },
    {
      target: "#gateList",
      view: "viewChart",
      badge: "第 7/8 课 · 六维门控拆解",
      mood: "calm",
      title: "G1~G6 六维量化门控（点击任意行可单讲）",
      body: "只有 G1 大盘开门、G2 非 ST 且盈利无大额解禁、G3 MA20>MA50 多头、G4 20日跑赢上证（RS20>0）、G5 近 3 日回踩深度落在 -15%~-3.5%、G6 当日收阳站上 MA5 且 Bias20≤+8% 六盏灯全绿，才判定为真波段买点（Rule A）。"
    },
    {
      target: "#viewBacktest",
      view: "viewBacktest",
      badge: "第 8/8 课 · 样本外实证检验",
      mood: "smile",
      title: "零未来函数回测与样本外冻结验证",
      body: "切到「回测与样本外」可见：计入双边 0.30% 成本后，Rule A 全周期组合 +3.74%（跑赢上证 +15.58 个百分点），最差单笔仅 -6.56%；而抄底空头反抽（Rule B -23.22%）与追高脉冲（Rule C -25.61%）回撤均超 29%。好规则经得起样本外检验。"
    }
  ];

  const GLOSSARY = {
    bias20: {
      badge: "指标精讲 · Bias20 乖离率",
      mood: "calm",
      title: "20 日乖离率 Bias20 = (现价 / MA20 - 1) × 100%",
      body: "衡量股价偏离 20 日均线成本的橡皮筋张力。Rule A 要求 Bias20 ≤ +8.0%，确保在均线附近低成本上车；一旦 Bias20 ≥ +22%（如连板妖股），橡皮筋随时崩断，系统立即亮起 Rule C 红灯严禁追高。"
    },
    rs20: {
      badge: "指标精讲 · RS20 相对超额",
      mood: "smile",
      title: "20 日相对上证超额收益 RS20 = 个股20日涨幅 - 上证20日涨幅",
      body: "真波段买点只做“强于大盘的领涨股缩量回踩”，不做弱势跟跌股。RS20 > 0 说明近一个月有主力资金持续护盘建仓，指数一旦企稳，这类标的往往率先修复创波段新高。"
    },
    rules: {
      badge: "核心法则 · Rule A / B / C 区分",
      mood: "warn",
      title: "一眼分清：真买点 vs 下跌中继 vs 脉冲陷阱",
      body: "• Rule A（真波段）：多头趋势（MA20>MA50）回踩 -3.5%~-15% 后放量收阳上 MA5，低乖离介入。\n• Rule B（下跌中继）：空头排列（MA20<MA50）下的弱反抽受阻 MA20，抄底极易二次破位。\n• Rule C（脉冲陷阱）：Bias20≥22% 极端超买，或空头趋势单日暴拉≥4%，次日极易闷杀锁死。"
    },
    orderbook: {
      badge: "盘口教学 · 五档委买委卖",
      mood: "calm",
      title: "如何用实时五档盘口辅助波段进出？",
      body: "卖1~卖5是上方等待卖出的挂单压盘，买1~买5是下方承接托单。尾盘或次日开盘介入 Rule A 达标股时，若买盘挂单厚实且主动买盘稳步吃掉卖一，说明承接健康；若封死一字涨停（卖盘全空）则放弃追入。"
    },
    vwap: {
      badge: "分时教学 · VWAP 均价线",
      mood: "calm",
      title: "实时分时图中的黄线（VWAP 成交量加权均价）",
      body: "VWAP 代表当天所有买入资金的平均持仓成本。盘中股价稳站在黄线上方、回踩黄线不破，属日内多头控盘；若全天被黄线压制且尾盘放量跳水，哪怕日线形态尚可也应推迟次日买点。"
    },
    wbottom: {
      badge: "战略视角 · W 底与制度底",
      mood: "smile",
      title: "社保入场制度底 ≠ 闭眼满仓，等 W 底右脚确认",
      body: "政治局稳市定调与社保基金 117 号令（权益上限 40%）构筑了中期底部区域；但大底往往走 W 型双脚结构（左脚 3,455.04 → 颈线 3,674.49 → 右脚回踩）。右侧交易者在右脚放量收阳前严控 ≤35% 仓位，守住本金才能吃到主升浪。"
    },
    stoploss: {
      badge: "风控铁律 · 双轨硬止损",
      mood: "warn",
      title: "参考硬止损 = max(现价×93.5%, 0.98×MA20)",
      body: "任何量化规则胜率都不是 100%（本系统样本内胜率 53.3%，靠截断亏损实现正收益）。双轨止损保证单笔最大损失不超过 -6.5%，且一旦连续 2 日收盘跌破 0.98×MA20 趋势生命线立即离场，绝不把波段做成股东。"
    },
    G1: {
      badge: "门控 G1 · 大盘环境",
      mood: "calm",
      title: "G1 大盘环境门控：覆巢之下少开新仓",
      body: "要求上证收盘 ≥ MA20，或收盘 ≥ MA10 且 MA5 ≥ MA10。当前上证 3,600.62 距 MA10（3,598.70）仅 +1.92 点缓冲，属临界黄灯，一旦跌破 MA10 则 G1 关闭，全市场暂停新开买点。"
    },
    G2: {
      badge: "门控 G2 · 排雷与盈利",
      mood: "warn",
      title: "G2 基本面与解禁排雷：坚决回避亏损与高比例解禁",
      body: "硬性剔除 ST/*ST 退市风险股（如 *ST卓然）、动态市盈率 PE ≤ 0 的亏损股（如格尔软件、万科A），以及前后 10 个交易日内有巨额限售股解禁的标的（如 12-17 交通银行），从源头杜绝黑天鹅踩雷。"
    },
    G3: {
      badge: "门控 G3 · 中期均线多头",
      mood: "calm",
      title: "G3 均线多头结构：MA20 > MA50 且 MA50 走平向上",
      body: "20 日线代表月线波段趋势，50 日线代表季线中期方向。只有 MA20 在 MA50 上方且股价守在 0.98×MA20 之上，回踩才是上升途中的洗盘，而非下跌趋势里的飞刀。"
    },
    G4: {
      badge: "门控 G4 · 相对强度",
      mood: "smile",
      title: "G4 相对超额门控：RS20 > 0%",
      body: "要求个股过去 20 个交易日累计表现跑赢上证综指。大盘调整时抗跌、大盘企稳时领涨的品种，才是机构与长期资金真正沉淀的方向。"
    },
    G5: {
      badge: "门控 G5 · 安全回踩深度",
      mood: "calm",
      title: "G5 近 3 日回踩深度：落在 [-15.0%, -3.5%] 区间",
      body: "回撤不足 -3.5%（如近期连涨的茅台、五粮液、伊利）属于高位未洗盘，直接追买盈亏比差；回撤深于 -15.5% 则说明主力出货破位。等缩量回踩 -3.5%~-15% 才是波段黄金击球带。"
    },
    G6: {
      badge: "门控 G6 · 右侧阳线确认",
      mood: "smile",
      title: "G6 右侧转强确认：收阳 ≥+0.5% 站上 MA5 且 Bias20 ≤ +8%",
      body: "左侧回踩到位后绝不猜底挂单，必须等当天走出涨幅 ≥+0.5% 的企稳阳线并重新站上 5 日均线，证明买盘正式反攻、洗盘结束，次日开盘再从容介入。"
    }
  };

  function buildAvatarSvg(mood) {
    const ringCol = mood === "warn" ? "var(--cinnabar)" : (mood === "smile" ? "var(--celadon)" : "var(--ochre)");
    const mouthPath = mood === "warn"
      ? "M 27 41 Q 32 38.5 37 41"
      : (mood === "smile" ? "M 26.5 39.2 Q 32 43.8 37.5 39.2" : "M 27.5 40.2 Q 32 41.5 36.5 40.2");
    const browL = mood === "warn" ? "M 21 25.5 L 27.5 27.2" : "M 21 26.5 Q 24.5 25.2 27.5 26.3";
    const browR = mood === "warn" ? "M 43 25.5 L 36.5 27.2" : "M 36.5 26.3 Q 39.5 25.2 43 26.5";
    return `<svg viewBox="0 0 64 64" width="52" height="52" aria-label="李大霄导师头像" style="display:block;flex-shrink:0;">
      <circle cx="32" cy="32" r="30" fill="var(--panel-alt)" stroke="${ringCol}" stroke-width="2"/>
      <!-- Suit shoulders -->
      <path d="M 12 58 C 14 47, 23 45, 32 45 C 41 45, 50 47, 52 58" fill="#23262E"/>
      <!-- White shirt collar & signature red tie -->
      <polygon points="27,45 32,54 37,45" fill="#FCFBF7"/>
      <polygon points="30.5,47 33.5,47 34.5,58 29.5,58" fill="#BD4B2A"/>
      <!-- Head & ears -->
      <circle cx="18.5" cy="32" r="2.6" fill="#F2D2B6" stroke="#8C6B52" stroke-width="0.8"/>
      <circle cx="45.5" cy="32" r="2.6" fill="#F2D2B6" stroke="#8C6B52" stroke-width="0.8"/>
      <rect x="20" y="16" width="24" height="29" rx="11.5" fill="#F5D7BC" stroke="#8C6B52" stroke-width="0.9"/>
      <!-- Hair (neat parted senior strategist hair) -->
      <path d="M 19.5 26 C 19 16, 26 13, 33 13.5 C 40 13.5, 45 17, 44.5 26 C 43 20.5, 38 18.5, 30 19 C 24 19.5, 21 22, 19.5 26 Z" fill="#2C2A28"/>
      <!-- Brows -->
      <path d="${browL}" fill="none" stroke="#2C2A28" stroke-width="1.3" stroke-linecap="round"/>
      <path d="${browR}" fill="none" stroke="#2C2A28" stroke-width="1.3" stroke-linecap="round"/>
      <!-- Signature Glasses -->
      <rect x="21.5" y="27.8" width="8.5" height="6.2" rx="1.8" fill="rgba(255,255,255,0.45)" stroke="#1C1915" stroke-width="1.3"/>
      <rect x="34" y="27.8" width="8.5" height="6.2" rx="1.8" fill="rgba(255,255,255,0.45)" stroke="#1C1915" stroke-width="1.3"/>
      <line x1="30" y1="30.8" x2="34" y2="30.8" stroke="#1C1915" stroke-width="1.2"/>
      <circle cx="25.8" cy="30.9" r="1.25" fill="#1C1915"/>
      <circle cx="38.2" cy="30.9" r="1.25" fill="#1C1915"/>
      <!-- Nose & Smile -->
      <path d="M 32 31.5 L 31.2 36.2 L 33 36.5" fill="none" stroke="#9C785E" stroke-width="1" stroke-linecap="round"/>
      <path d="${mouthPath}" fill="none" stroke="#8F3A24" stroke-width="1.55" stroke-linecap="round"/>
    </svg>`;
  }

  function diagnoseStock(s, sim) {
    if (!s) return GLOSSARY.wbottom;
    const isGoodPe = s.pe > 0 && s.pe <= 35;
    const isHighDiv = s.div_yield >= 3.0;
    const floorMa20 = +(0.98 * s.simMa20).toFixed(2);
    const stopPx = +Math.max(s.px * 0.935, floorMa20).toFixed(2);

    if (s.code === "688121") {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "warn",
        title: "退市风险警示样本：远离绩差退市红线！",
        body: "这正是我们常说的“远离黑五类”典型教材。触及市值与财务退市红线的标的绝对不能碰，保留在池内仅用于回测反幸存者偏差对照。"
      };
    }
    if (s.simRuleC || s.pe < 0) {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "warn",
        title: `${s.pe < 0 ? "亏损股排雷拦截" : "极端高乖离警报"} · 严禁追高或盲目抄底`,
        body: `${s.name} 当前现价 ${s.px.toFixed(2)} 元，Bias20 乖离率 ${s.simBias >= 0 ? "+" : ""}${s.simBias.toFixed(1)}%${s.pe < 0 ? `，且处于亏损状态（PE ${s.pe.toFixed(1)}x）` : `（PE ${s.pe.toFixed(1)}x）`}。缺乏盈利安全垫的题材爆炒或空头急拉属于典型财富绞肉机，波段系统已亮红灯硬性拦截。`
      };
    }
    if (s.simCat === "trig") {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "smile",
        title: `好股右侧买点达标（6/6 门控全绿）`,
        body: `${s.name} 动态 PE ${s.pe.toFixed(1)}x${isHighDiv ? `、股息率 ${s.div_yield.toFixed(2)}% 具备扎实红利垫` : ""}，中期 MA20(${s.simMa20.toFixed(2)}) > MA50(${s.ma50.toFixed(2)}) 多头排列，完成洗盘后放量站回 MA5，乖离率仅 ${s.simBias.toFixed(1)}%。在当前大盘 ${sim.posCap} 仓位上限内可分批配置，硬止损锁在 ${stopPx.toFixed(2)} 元。`
      };
    }
    if (s.simCat === "watch") {
      const ready = s.gates[4] && s.gates[4].pass;
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "calm",
        title: ready ? "好股回踩已就位 · 只等右侧企稳阳线" : "多头好股莫追高 · 耐心等缩量回踩",
        body: ready
          ? `${s.name} 基本面扎实（PE ${s.pe.toFixed(1)}x，股息 ${s.div_yield.toFixed(2)}%），近 3 日回撤 ${s.simMinDd3.toFixed(1)}% 已洗去浮筹。现在差最后一股东风：盯紧盘中何时放量收阳（≥+0.5%）站上 MA5(${s.simMa5.toFixed(2)} 元) 再动手。`
          : `${s.name} 属于优质多头趋势（${isGoodPe ? `PE ${s.pe.toFixed(1)}x，` : ""}股息 ${s.div_yield.toFixed(2)}%），但近 3 日回撤仅 ${s.simMinDd3.toFixed(1)}%（不足 -3.5% 洗盘标准）。好股票也要买在好位置，不追突破阳线，等回踩 MA20(${s.simMa20.toFixed(2)} 元) 附近再接。`
      };
    }
    return {
      badge: `大霄诊股 · ${s.name}(${s.code})`,
      mood: "calm",
      title: s.unlock_freeze ? "限售解禁冻结窗口 · 暂缓开仓" : "均线结构尚未走好 · 多看少动",
      body: s.unlock_freeze
        ? `${s.name} 虽属低估值蓝筹，但临近大额限售解禁窗口，按量化风控纪律前后 10 个交易日硬性冻结新开仓，待解禁落地守稳 MA20 再议。`
        : `${s.name} 当前 MA20(${s.simMa20.toFixed(2)}) 尚未有效站稳 MA50(${s.ma50.toFixed(2)}) 上方，左侧磨底阶段最忌急躁重仓，等均线金叉走顺后再做右侧波段。`
    };
  }

  const coachState = {
    enabled: false,
    mode: "tour", // tour | dict | stock
    stepIdx: 0,
    dictKey: "wbottom",
    voiceOn: false,
    speaking: false
  };

  try {
    if (localStorage.getItem("lanshu_coach_open") === "1") coachState.enabled = true;
  } catch (e) {}

  function clearSpotlights() {
    document.querySelectorAll(".coach-spotlight").forEach((el) => el.classList.remove("coach-spotlight"));
  }

  function applySpotlight(selector) {
    clearSpotlights();
    if (!coachState.enabled || !selector) return;
    const el = document.querySelector(selector);
    if (el) el.classList.add("coach-spotlight");
  }

  function speakText(title, body) {
    if (!coachState.voiceOn || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(`${title}。${body.replace(/\n/g, " ")}`);
      u.lang = "zh-CN";
      u.rate = 1.05;
      u.onstart = () => { coachState.speaking = true; updateWaveAnim(); };
      u.onend = () => { coachState.speaking = false; updateWaveAnim(); };
      u.onerror = () => { coachState.speaking = false; updateWaveAnim(); };
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function stopSpeech() {
    coachState.speaking = false;
    try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch (e) {}
    updateWaveAnim();
  }

  function updateWaveAnim() {
    const wave = document.getElementById("coachWave");
    if (wave) wave.classList.toggle("on", coachState.speaking);
  }

  function getCurrentLesson() {
    const app = window.LanShuApp;
    if (coachState.mode === "tour") {
      return TOUR_STEPS[coachState.stepIdx] || TOUR_STEPS[0];
    }
    if (coachState.mode === "dict") {
      return GLOSSARY[coachState.dictKey] || GLOSSARY.wbottom;
    }
    if (app) {
      const sim = app.getSim();
      const st = app.getState();
      const stock = sim.stocks.find((x) => x.code === st.selectedStock) || sim.stocks[0];
      return diagnoseStock(stock, sim);
    }
    return GLOSSARY.wbottom;
  }

  function renderCoach(shouldSpeak) {
    const topBtn = document.getElementById("btnCoachToggle");
    const fab = document.getElementById("coachFab");
    const card = document.getElementById("coachCard");
    if (!topBtn || !card || !fab) return;

    topBtn.classList.toggle("coach-on", coachState.enabled);
    topBtn.innerHTML = `<span class="coach-dot ${coachState.enabled ? "on" : ""}"></span>${coachState.enabled ? "李大霄讲解: 开" : "李大霄讲解"}`;
    fab.style.display = coachState.enabled ? "none" : "inline-flex";
    card.classList.toggle("open", coachState.enabled);

    if (!coachState.enabled) {
      clearSpotlights();
      stopSpeech();
      return;
    }

    const lesson = getCurrentLesson();
    document.getElementById("coachAvatarSlot").innerHTML = buildAvatarSvg(lesson.mood);
    document.getElementById("coachBadge").textContent = lesson.badge;
    document.getElementById("coachTitle").textContent = lesson.title;
    document.getElementById("coachBody").textContent = lesson.body;

    document.querySelectorAll("#coachModeTabs button").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-cm") === coachState.mode);
    });

    const tourNav = document.getElementById("coachTourNav");
    const dictBar = document.getElementById("coachDictChips");
    tourNav.style.display = coachState.mode === "tour" ? "flex" : "none";
    dictBar.style.display = coachState.mode === "dict" ? "flex" : "none";

    if (coachState.mode === "tour") {
      document.getElementById("coachStepIndicator").textContent = `${coachState.stepIdx + 1} / ${TOUR_STEPS.length}`;
      if (lesson.view && window.LanShuApp && window.LanShuApp.getState().activeView !== lesson.view) {
        window.LanShuApp.switchView(lesson.view);
      }
      applySpotlight(lesson.target);
    } else if (coachState.mode === "dict") {
      document.querySelectorAll("#coachDictChips button").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-dk") === coachState.dictKey);
      });
      clearSpotlights();
    } else {
      applySpotlight("#paneRight");
    }

    const vBtn = document.getElementById("btnCoachVoice");
    if (vBtn) {
      vBtn.classList.toggle("on", coachState.voiceOn);
      vBtn.textContent = coachState.voiceOn ? "🔊 朗读中" : "🔈 语音";
    }

    if (shouldSpeak && coachState.voiceOn) {
      speakText(lesson.title, lesson.body);
    }
  }

  function toggleCoach(forceState) {
    coachState.enabled = typeof forceState === "boolean" ? forceState : !coachState.enabled;
    try { localStorage.setItem("lanshu_coach_open", coachState.enabled ? "1" : "0"); } catch (e) {}
    renderCoach(true);
  }

  function explainTopic(dictKey, targetSelector) {
    if (!coachState.enabled) return;
    coachState.mode = "dict";
    coachState.dictKey = dictKey;
    renderCoach(true);
    if (targetSelector) applySpotlight(targetSelector);
  }

  function bindCoachEvents() {
    document.getElementById("btnCoachToggle").addEventListener("click", () => toggleCoach());
    document.getElementById("coachFab").addEventListener("click", () => toggleCoach(true));
    document.getElementById("btnCoachClose").addEventListener("click", () => toggleCoach(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && coachState.enabled) toggleCoach(false);
    });

    document.getElementById("btnCoachVoice").addEventListener("click", () => {
      coachState.voiceOn = !coachState.voiceOn;
      if (coachState.voiceOn) {
        const l = getCurrentLesson();
        speakText(l.title, l.body);
      } else {
        stopSpeech();
      }
      renderCoach(false);
    });

    document.getElementById("coachModeTabs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cm]");
      if (!b) return;
      coachState.mode = b.getAttribute("data-cm");
      renderCoach(true);
    });

    document.getElementById("btnCoachPrev").addEventListener("click", () => {
      coachState.stepIdx = (coachState.stepIdx - 1 + TOUR_STEPS.length) % TOUR_STEPS.length;
      renderCoach(true);
    });
    document.getElementById("btnCoachNext").addEventListener("click", () => {
      coachState.stepIdx = (coachState.stepIdx + 1) % TOUR_STEPS.length;
      renderCoach(true);
    });

    document.getElementById("coachDictChips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-dk]");
      if (!b) return;
      coachState.dictKey = b.getAttribute("data-dk");
      renderCoach(true);
    });

    // Contextual Point-and-Explain when Teaching Mode is ON
    document.getElementById("topGateBadge").addEventListener("click", () => explainTopic("wbottom", "#topGateBadge"));
    document.getElementById("orderBookBox").addEventListener("click", () => explainTopic("orderbook", "#orderBookBox"));
    document.getElementById("execBoxCard").addEventListener("click", () => explainTopic("stoploss", "#execBoxCard"));
    document.getElementById("gateList").addEventListener("click", (e) => {
      if (!coachState.enabled) return;
      const row = e.target.closest("[data-gid]");
      if (row) explainTopic(row.getAttribute("data-gid"), "#gateList");
    });

    if (window.LanShuApp && window.LanShuApp.onStockSelect) {
      window.LanShuApp.onStockSelect(() => {
        if (coachState.enabled && coachState.mode === "stock") {
          renderCoach(true);
        }
      });
    }
  }

  function initCoach() {
    bindCoachEvents();
    renderCoach(false);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initCoach);
  else initCoach();
})();
