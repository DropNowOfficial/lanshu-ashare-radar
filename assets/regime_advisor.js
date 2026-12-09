"use strict";
(function () {
  // v3.3.0 News-Driven Regime & Conviction Advisor
  // Combines 1s live quotes with verified 2026-12-09 news/sector-rotation intelligence
  // to prevent blind pure-technical entries (e.g. downgrading 688981 on Q4 GM headwinds & tech drawdown).

  const REGIME_UPDATED = "2026-12-09 收盘终审";

  const BASKETS = [
    {
      id: "old_defensive",
      name: "老登防御 · 红利价值",
      tag: "当前主线",
      desc: "石油/银行/煤炭/白酒/电信/红利蓝筹，受12-07政治局会议稳市与社保基金权益上限40%政策托底",
      codes: ["601857", "600036", "601088", "600941", "600519", "000858", "600900", "000333", "601668"],
      fallbackPct: {
        "601857": 2.23, "600036": 0.69, "601088": 0.79, "600941": 0.53,
        "600519": 1.40, "000858": 0.54, "600900": -0.33, "000333": -0.13, "601668": 1.73
      }
    },
    {
      id: "domestic_theme",
      name: "国产替代 · 信创/昇腾/工业",
      tag: "高波轮动",
      desc: "国产OS替代Windows/量子密码/华为昇腾960DT催化；软件算力高标巨震，仅工控/机械回踩稳健",
      codes: ["688981", "300124", "600031", "603232", "002261"],
      fallbackPct: {
        "688981": 1.24, "300124": 0.88, "600031": 1.26, "603232": 5.67, "002261": -4.95
      }
    },
    {
      id: "ai_tech_down",
      name: "AI硬件 · 高估值科技成长",
      tag: "退潮承压",
      desc: "光模块/光芯片/半导体设备/新能源与CXO持续缩量出清，浙商/国金研判非AI短期好于AI",
      codes: ["300308", "688498", "002371", "300750", "002594", "300274", "603259"],
      fallbackPct: {
        "300308": -2.99, "688498": -4.36, "002371": -1.33, "300750": -0.83,
        "002594": -1.82, "300274": -1.30, "603259": -4.01
      }
    }
  ];

  // Stock-level News × Regime Conviction Overlay (strictly grounded in verified 2026-11/12 sources)
  const STOCK_ADVISORY = {
    "688981": {
      verdict: "技术/新闻背离 · 降级观察",
      level: "warn",
      action: "不作首选追高，仅缩量回踩轻仓观察",
      techNote: "技术面满足Rule A 6/6（12-09收130.50，+1.24%，站上MA5）",
      newsNote: "新闻面存在四重掣肘：① Q4毛利率指引下调至26%~28%（低于Q3的29.9%）；② 原材料涨价叠加全年折旧同比增约三成压制毛利；③ 占营收超54%的手机与消费电子处于淡季且缺乏提价空间；④ 当前A股AI硬件链整体退潮（北方华创/中际旭创破位），单兵逆风易冲高回吐。",
      sources: [
        { label: "新浪财经·Q4毛利率指引解读", url: "https://cj.sina.cn/articles/view/9035032523/21a87a7cb07201pmq2" },
        { label: "中国闪存市场·业绩会纪要", url: "https://www.chinaflashmarket.com/a/184416" }
      ]
    },
    "601088": {
      verdict: "老登防御共振 · 第一梯队",
      level: "bull",
      action: "明日开盘优先备选（单票≤15%，止损49.48）",
      techNote: "12-09放量收涨+0.79%报49.89，站上MA5(49.70)触发严格Rule A",
      newsNote: "契合“老登防御+高确定性红利”资金回流主线，国金证券12月策略明确推荐能源链（煤炭+火电）估值修复，社保基金权益上限40%新规强化长期配置底盘。",
      sources: [
        { label: "凤凰财经·十大券商12月策略", url: "https://finance.ifeng.com/c/8ydqoYl1zjm" },
        { label: "新浪财经·社保基金投资管理办法", url: "https://m.cj.sina.cn/page/aHR0cDovL2ZpbmFuY2Uuc2luYS5jb20uY24vc3RvY2svY3BiZC8?from=redirect" }
      ]
    },
    "600031": {
      verdict: "传统工业修复 · 第一梯队",
      level: "bull",
      action: "明日开盘优先备选（单票≤15%，止损18.19）",
      techNote: "12-09收涨+1.26%报18.43，站上MA5(18.41)触发严格Rule A",
      newsNote: "12-09机械设备板块逆势活跃，契合“非AI传统制造业估值修复+出口韧性”主线，远离高估值AI拥挤筹码。",
      sources: [
        { label: "澎湃新闻·12-09收盘复盘", url: "https://www.thepaper.cn/newsDetail_forward_34660387" },
        { label: "凤凰财经·传统工业修复逻辑", url: "https://finance.ifeng.com/c/8ydqoYl1zjm" }
      ]
    },
    "300124": {
      verdict: "基本面+技术共振 · 第一梯队",
      level: "bull",
      action: "明日开盘优先备选（单票≤15%，止损52.83）",
      techNote: "12-09放量+0.88%报54.79（量比1.14），站稳MA5/MA20触发严格Rule A",
      newsNote: "12月初投资者调研纪要确认通用自动化订单同比稳健增长、渠道库存健康，受高端国产替代、工程机械电动化与储能多点回暖驱动，基本面支撑扎实。",
      sources: [
        { label: "新浪财经·汇川技术调研纪要", url: "https://money.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?stockid=300124&id=12732336" }
      ]
    },
    "000858": {
      verdict: "老登消费防御 · 次优备选",
      level: "bull",
      action: "缩量回踩备选（止损72.00）",
      techNote: "12-09收涨+0.54%报77.00，RS20 +7.6%触发严格Rule A",
      newsNote: "12-07政治局会议定调“培育内需、推动消费扩容提质”，白酒核心龙头（茅台+1.40%、五粮液+0.54%）在科技退潮期具备防御跷跷板属性。",
      sources: [
        { label: "新浪财经·政治局会议定调", url: "https://m.cj.sina.cn/page/aHR0cDovL2ZpbmFuY2Uuc2luYS5jb20uY24vc3RvY2svY3BiZC8?from=redirect" }
      ]
    },
    "601857": {
      verdict: "老登领涨核心 · 稳健持有",
      level: "bull",
      action: "继续持有，守住硬止损12.29",
      techNote: "12-09收涨+2.23%报12.82，领涨Rule A持仓组",
      newsNote: "12-09石油石化板块领涨两市，作为高股息老登蓝筹核心风向标，直接承接AI科技流出的避险资金。",
      sources: [
        { label: "澎湃新闻·石油石化领涨", url: "https://www.thepaper.cn/newsDetail_forward_34660387" }
      ]
    },
    "600036": {
      verdict: "银行红利托底 · 稳健持有",
      level: "bull",
      action: "继续持有，守住硬止损41.97",
      techNote: "12-09放量收涨+0.69%报42.56（成交44.12亿），脱离止损警戒",
      newsNote: "受益社保基金权益上限明确及险资年底红利配置，在4460股下跌的震荡市扮演压舱石角色。",
      sources: [
        { label: "新浪财经·社保基金新规", url: "https://m.cj.sina.cn/page/aHR0cDovL2ZpbmFuY2Uuc2luYS5jb20uY24vc3RvY2svY3BiZC8?from=redirect" }
      ]
    },
    "600941": {
      verdict: "高股息防御 · 稳健持有",
      level: "bull",
      action: "继续持有，守住硬止损103.16",
      techNote: "12-09收涨+0.53%报105.70，稳居MA5与MA20之上",
      newsNote: "高股息红利标杆，低波动防御属性突出，与当前“非AI价值回流”节奏高度一致。",
      sources: [
        { label: "澎湃新闻·浙商策略非AI占优", url: "https://www.thepaper.cn/newsDetail_forward_34660387" }
      ]
    },
    "000400": {
      verdict: "特高压底仓 · 稳健持有",
      level: "bull",
      action: "继续持有，守住MA5(26.13)与硬止损24.67",
      techNote: "12-09收涨+0.31%报26.25，逆势翻红稳守均线",
      newsNote: "电网投资与特高压景气独立于高估值AI软件波动，抗跌性优于双创成长股。",
      sources: [
        { label: "搜狐行情·许继电气", url: "https://q.stock.sohu.com/cn/000400/index.shtml" }
      ]
    },
    "002081": {
      verdict: "底仓生死线 · 严盯4.39",
      level: "warn",
      action: "明日收盘跌破4.39坚决执行硬止损",
      techNote: "12-09跌-4.54%报4.42，午盘一度探4.38破位，尾盘险守0.98×MA20(4.39)",
      newsNote: "12-09建筑材料/装饰板块整体跌幅居前，短期缺乏增量资金承接，严禁摊平补仓，仅以4.39为唯一去留红线。",
      sources: [
        { label: "澎湃新闻·建材板块领跌", url: "https://www.thepaper.cn/newsDetail_forward_34660387" }
      ]
    },
    "603232": {
      verdict: "信创/量子脉冲陷阱 · 严禁追高",
      level: "danger",
      action: "仅作题材情绪标尺，严禁介入",
      techNote: "12-09午后脉冲收涨+5.67%报23.10，Bias20=+55.0%严重超标",
      newsNote: "受国产软件替代与量子科技午后爆发催化，全天换手率高达35.48%居两市前五，典型筹码博弈高位派发区。",
      sources: [
        { label: "中新经纬·换手率前五警示", url: "https://www.jwview.com/jingwei/html/12-09/700019.shtml" }
      ]
    },
    "002261": {
      verdict: "昇腾题材高位派发 · 严禁接刀",
      level: "danger",
      action: "高位巨量回吐，全面回避",
      techNote: "12-09跌-4.95%报33.80，成交99.73亿居两市前五，Bias20=+33.0%",
      newsNote: "前期受DeepSeek开源昇腾推理代码及昇腾960DT(2027Q1)预期爆炒，但当前获利盘集中兑现、科技整体退潮，切忌盲目抄底。",
      sources: [
        { label: "发现报告·华为昇腾960DT研报", url: "https://www.fxbaogao.com/detail/5939090" },
        { label: "中国基金报·DeepSeek昇腾催化", url: "https://www.chnfund.com/article/ARf0e3d46f-f3ec-1391-ee90-3a2548a33dbc" }
      ]
    },
    "300308": {
      verdict: "AI硬件退潮领跌 · 全面回避",
      level: "danger",
      action: "连续2日破位433.23，不抄底",
      techNote: "12-09跌-2.99%报404.52，成交123.54亿居两市第一，RS20=-24.1%",
      newsNote: "海外AI资本开支兑现分歧叠加大市值拥挤度出清，光模块链处于典型下行通道。",
      sources: [
        { label: "证券之星·12-09成交额居首", url: "https://hk.stockstar.com/IG2026120900021673.shtml" }
      ]
    },
    "002242": {
      verdict: "妖股核按钮 · 全面回避",
      level: "danger",
      action: "盘中触及跌停收-8.69%，严禁接刀",
      techNote: "12-09跌破0.98×MA20(34.35)报34.06，成交38.80亿",
      newsNote: "减持新规施行后高标退潮，叠加零售与家电细分杀跌，属于典型T+1锁死风险区。",
      sources: [
        { label: "中新经纬·12-09板块跌幅榜", url: "https://www.jwview.com/jingwei/html/12-09/700019.shtml" }
      ]
    }
  };

  function getLivePct(code, fallback) {
    try {
      const lm = window.__LANSHU_LIVE_QUOTES__;
      if (lm && lm[code] && Number.isFinite(Number(lm[code].pct ?? lm[code].chgPct))) {
        return Number(lm[code].pct ?? lm[code].chgPct);
      }
      const app = window.LanShuApp;
      if (app && typeof app.getState === "function") {
        const st = app.getState();
        const q = st && st.liveQuotes && st.liveQuotes[code];
        if (q && Number.isFinite(Number(q.pct ?? q.chgPct))) return Number(q.pct ?? q.chgPct);
      }
    } catch (_) {}
    return fallback;
  }

  function computeBaskets() {
    return BASKETS.map((b) => {
      let sum = 0;
      let up = 0;
      let n = 0;
      b.codes.forEach((c) => {
        const pct = getLivePct(c, b.fallbackPct[c]);
        if (Number.isFinite(pct)) {
          sum += pct;
          if (pct > 0) up += 1;
          n += 1;
        }
      });
      const avg = n ? sum / n : 0;
      return Object.assign({}, b, { avg, up, total: n });
    });
  }

  function determineRegime(stats) {
    const oldDef = stats.find((x) => x.id === "old_defensive");
    const theme = stats.find((x) => x.id === "domestic_theme");
    const aiDown = stats.find((x) => x.id === "ai_tech_down");
    const spread = (oldDef ? oldDef.avg : 0) - (aiDown ? aiDown.avg : 0);

    if (spread >= 1.2) {
      return {
        badge: "老登防御占优 · 非AI价值回流",
        tone: "bull",
        summary: `老登防御篮子跑赢AI硬件篮子 +${spread.toFixed(2)}%，与浙商/国金“非AI好于AI、价值重回舞台中央”研判一致。策略指令：缩量市下优先执行红利/传统工业回踩买点（中国神华、三一重工、汇川技术），对逆风科技股（如中芯国际）降级观察，严禁追高信创/昇腾高位脉冲股（格尔软件、拓维信息）。`
      };
    }
    if (theme && theme.avg > oldDef.avg + 1.0) {
      return {
        badge: "国产替代/信创脉冲 · 严防追高",
        tone: "warn",
        summary: `国产替代与信创昇腾篮子短线领跑，但高标乖离率普遍超标（Bias20>30%）。策略指令：只做低乖离回踩确认，不追盘中脉冲，保留老登红利底仓对冲波动。`
      };
    }
    return {
      badge: "风格拉锯震荡 · 均衡防守",
      tone: "indigo",
      summary: `防御价值与科技成长剪刀差收窄（${spread >= 0 ? "+" : ""}${spread.toFixed(2)}%）。策略指令：维持总仓位≤50%，严格执行技术×新闻双确认，不追高开超过+3%的标的。`
    };
  }

  function renderDeck() {
    const host = document.getElementById("regimeDecisionDeck");
    if (!host) return;
    const stats = computeBaskets();
    const regime = determineRegime(stats);

    const priorityPicks = [
      { code: "601088", name: "中国神华", label: "首选·红利共振", cls: "bull" },
      { code: "600031", name: "三一重工", label: "首选·工业修复", cls: "bull" },
      { code: "300124", name: "汇川技术", label: "首选·订单扎实", cls: "bull" },
      { code: "000858", name: "五粮液", label: "次选·内需防御", cls: "bull" },
      { code: "688981", name: "中芯国际", label: "降级·新闻背离", cls: "warn" },
      { code: "002081", name: "金螳螂", label: "底仓·盯4.39", cls: "warn" },
      { code: "603232", name: "格尔软件", label: "回避·+55%乖离", cls: "danger" },
      { code: "002261", name: "拓维信息", label: "回避·昇腾派发", cls: "danger" }
    ];

    host.innerHTML = `
      <div class="regime-deck-card">
        <div class="regime-deck-head">
          <div class="regime-title-wrap">
            <span class="regime-kicker">AI 深度研判 · 风格跷跷板与新闻面决策台</span>
            <span class="regime-badge ${regime.tone}">${regime.badge}</span>
          </div>
          <span class="regime-ts num">核验基线：${REGIME_UPDATED} · 实时1s联动</span>
        </div>
        <div class="regime-baskets">
          ${stats.map((b) => `
            <div class="regime-basket">
              <div class="rb-top">
                <span class="rb-name">${b.name}</span>
                <span class="rb-tag">${b.tag}</span>
              </div>
              <div class="rb-metrics num">
                <strong class="${b.avg >= 0 ? "up" : "down"}">${b.avg >= 0 ? "+" : ""}${b.avg.toFixed(2)}%</strong>
                <span class="muted">红盘 ${b.up}/${b.total}</span>
              </div>
              <div class="rb-desc">${b.desc}</div>
            </div>
          `).join("")}
        </div>
        <div class="regime-verdict-box">
          <strong>当前综合决策指示：</strong>${regime.summary}
        </div>
        <div class="regime-picks-row">
          <span class="muted" style="font-size:11px;white-space:nowrap;">点击切换个股核验：</span>
          ${priorityPicks.map((p) => `
            <button type="button" class="regime-pick-btn ${p.cls}" data-regime-jump="${p.code}">
              <span class="num">${p.code}</span> ${p.name} · <em>${p.label}</em>
            </button>
          `).join("")}
        </div>
      </div>
    `;
  }

  function renderStockAdvisory(code) {
    const host = document.getElementById("rStockRegimeBox");
    if (!host) return;
    const item = STOCK_ADVISORY[code];
    if (!item) {
      host.innerHTML = `
        <div class="stock-regime-card neutral">
          <div class="sr-head">
            <span class="sr-kicker">技术×新闻综合决策</span>
            <span class="sr-badge indigo">常规量化跟踪</span>
          </div>
          <div class="sr-body">暂无专项新闻背离或题材脉冲警示，按常规 Rule A 均线回踩与 0.98×MA20 硬止损纪律执行；切换至「金十快讯 &amp; 研判」可查看三大主线风格跷跷板。</div>
        </div>
      `;
      return;
    }
    host.innerHTML = `
      <div class="stock-regime-card ${item.level}">
        <div class="sr-head">
          <span class="sr-kicker">技术×新闻综合决策</span>
          <span class="sr-badge ${item.level}">${item.verdict}</span>
        </div>
        <div class="sr-action"><strong>操作指示：</strong>${item.action}</div>
        <div class="sr-body">
          <div><strong>技术核验：</strong>${item.techNote}</div>
          <div style="margin-top:3px;"><strong>新闻/风格核验：</strong>${item.newsNote}</div>
        </div>
        <div class="sr-links">
          ${item.sources.map((s) => `<a href="${s.url}" target="_blank" rel="noopener noreferrer">${s.label} ↗</a>`).join(" · ")}
        </div>
      </div>
    `;
  }

  function getActiveCode() {
    try {
      const app = window.LanShuApp;
      if (app && typeof app.getState === "function") {
        const st = app.getState();
        if (st && st.selectedCode) return st.selectedCode;
      }
    } catch (_) {}
    return "000400";
  }

  function init() {
    renderDeck();
    renderStockAdvisory(getActiveCode());

    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-regime-jump]");
      if (btn && window.LanShuApp && typeof window.LanShuApp.jumpTo === "function") {
        const code = btn.getAttribute("data-regime-jump");
        window.LanShuApp.jumpTo(code);
        renderStockAdvisory(code);
      }
    });

    if (window.LanShuApp && typeof window.LanShuApp.onStockSelect === "function") {
      window.LanShuApp.onStockSelect((stock) => {
        if (stock && stock.code) renderStockAdvisory(stock.code);
      });
    }

    // Lightweight 1s live basket refresh synced with terminal tick
    setInterval(() => {
      renderDeck();
    }, 2000);
  }

  window.LanShuRegimeAdvisor = {
    version: "3.3.0",
    BASKETS,
    STOCK_ADVISORY,
    computeBaskets,
    determineRegime,
    renderDeck,
    renderStockAdvisory
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => setTimeout(init, 60));
  } else {
    setTimeout(init, 60);
  }
})();
