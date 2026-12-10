"use strict";
(function () {
  // v3.4.0 Unified News-Driven Regime & Conviction Advisor
  // Harmonized with SwingQuantEngine (20D Channel + ATR14 Envelope) so technical & news verdicts never contradict.

  const REGIME_UPDATED = "2026-12-09 收盘终审 (v3.4)";

  const BASKETS = [
    {
      id: "old_defensive",
      name: "红利底盘 · 特高压/工业修复",
      tag: "震荡压舱石",
      desc: "电网/煤炭/石油/银行/工控龙头，受12-07政治局稳市与社保权益上限40%托底，适合箱体下沿低吸",
      codes: ["000400", "601857", "600036", "601088", "600941", "600519", "000858", "300124", "600031"],
      fallbackPct: {
        "000400": 0.31, "601857": 2.23, "600036": 0.69, "601088": 0.79,
        "600941": 0.53, "600519": 1.40, "000858": 0.54, "300124": 0.88, "600031": 1.26
      }
    },
    {
      id: "domestic_theme",
      name: "国产替代 · 华为芯片/GPU/鸿蒙信创",
      tag: "强风口高分化",
      desc: "海光深算四号GPU、昇腾开源大会(12-12)、鸿蒙PC破百万台催化；优选低乖离回踩(金山办公/澜起)，勿追+55%高乖离妖股",
      codes: ["688041", "688256", "603019", "688008", "688111", "600536", "688981", "603232", "002261"],
      fallbackPct: {
        "688041": 5.72, "688256": 3.03, "603019": 4.23, "688008": 0.90,
        "688111": -1.21, "600536": 0.52, "688981": 1.24, "603232": 5.67, "002261": -4.95
      }
    },
    {
      id: "ai_tech_down",
      name: "海外映射硬件 & 高位抱团退潮",
      tag: "退潮防接刀",
      desc: "光模块/光芯片及收到监管工作函的字辈高位股缩量退潮，跌破MA20护城河标的严禁左侧抄底",
      codes: ["300308", "688498", "002371", "300750", "002594", "002242", "603366"],
      fallbackPct: {
        "300308": -2.99, "688498": -4.36, "002371": -1.33, "300750": -0.83,
        "002594": -1.82, "002242": -8.69, "603366": -5.33
      }
    }
  ];

  const STOCK_ADVISORY = {
    "002081": {
      verdict: "冲高单边回落 · 守4.39不盲补",
      level: "warn",
      action: "2000股底仓严禁盲目补仓；次日弱反抽4.53~4.62先减600~700股(3~4成)，破4.39硬止损",
      techNote: "12-08冲高4.65收4.63(+5.23%)后，12-09全天单边回落收4.42(-4.54%，盘中最低4.36)，退守0.98×MA20(4.39)下沿支撑区",
      newsNote: "12-09建筑装饰板块随大盘缩量回调，虽名字带“金”但无游资连板恶炒亦无监管雷；波段纪律上“大阴单边回落未收止跌阳线前绝不加仓”，防跌破下沿扩大亏损。",
      sources: [
        { label: "搜狐行情·金螳螂日线核验", url: "https://q.stock.sohu.com/cn/002081/index.shtml" },
        { label: "澎湃新闻·12-09板块复盘", url: "https://www.thepaper.cn/newsDetail_forward_34660387" }
      ]
    },
    "000400": {
      verdict: "通道中轨稳健 · 26.5~26.8减3成",
      level: "bull",
      action: "300股底仓安心拿；冲高26.51~26.85压力带分批减100股(约3成)锁利，回踩25.50~26.15企稳可加",
      techNote: "12-09最高探26.51收26.25(+0.31%)，稳居MA5(26.13)/MA20(25.89)之上；12月多次在26.51~26.85构成箱体上沿阻力，硬止损25.37",
      newsNote: "特高压主干网设备景气独立于高估值软件波动；针对300股含佣成本26.29元，涨至26.55~26.85先减100股可把剩余200股摊薄成本压至安全垫下。",
      sources: [
        { label: "搜狐行情·许继电气", url: "https://q.stock.sohu.com/cn/000400/index.shtml" }
      ]
    },
    "688041": {
      verdict: "国产GPU领涨 · 触上沿勿追高",
      level: "bull",
      action: "持仓者沿209~216上沿分批锁利，未持仓者绝不追高，等回踩185~193箱体下沿",
      techNote: "12-09放量90.39亿逆势大涨+5.72%收216.17，Bias20达+15.08%已触及20日波段上沿压力区",
      newsNote: "12月新一代国产高端GPU“深算四号(DCU-4G)”及超节点方案发布预期催化强烈，属华为/国产显卡替代核心容量龙头，但短线乖离偏大不宜追涨。",
      sources: [
        { label: "科创板日报·深算四号催化", url: "https://finance.eastmoney.com/a/202612083949907660.html" }
      ]
    },
    "688256": {
      verdict: "AI算力芯片龙头 · 盯上沿压力",
      level: "bull",
      action: "成交107.87亿居全市场第4，持仓守MA20，新仓等回踩低吸不追急拉",
      techNote: "12-09收涨+3.03%报1033.99，站稳千元关口与20日均线之上",
      newsNote: "2026Q1营收同比增159.56%且单季经营现金流首次转正，受益国内智算中心国产算力芯片刚需采购。",
      sources: [
        { label: "财联社·寒武纪业绩与算力催化", url: "https://www.cls.cn/detail/2362027" }
      ]
    },
    "603019": {
      verdict: "国产GPU超节点 · 冲高防追涨",
      level: "bull",
      action: "短线逼近波段上沿，只持不追，回踩MA20再评估低吸",
      techNote: "12-09放量50.88亿收涨+4.23%报86.15",
      newsNote: "12月上旬披露即将发布搭载国产全新GPU的系列超节点产品，液冷与超算集群协同受益。",
      sources: [
        { label: "东方财富·中科曙光超节点快讯", url: "https://emh5wap.eastmoney.com/Info/Detail/202612093951069045" }
      ]
    },
    "688111": {
      verdict: "鸿蒙PC+信创龙头 · 回踩低吸区",
      level: "bull",
      action: "题材风口+回踩箱体下沿(219~225)共振，缩量企稳可分批低吸200股(止损218.20)",
      techNote: "12-09微调-1.21%收223.80，Bias20仅+0.52%，恰好回踩MA20(222.65)箱体支撑带且换手温和",
      newsNote: "华为鸿蒙电脑发货破100万台核心适配生产力龙头，2026Q3政企信创WPS 365收入同比大增34%，基本面扎实、无妖股高乖离泡沫。",
      sources: [
        { label: "财联社·金山办公WPS 365增34%", url: "https://www.cls.cn/detail/2544347" },
        { label: "科客网·鸿蒙电脑发货破百万台", url: "https://www.keke289.com/Mobile/news/26550.html" }
      ]
    },
    "600536": {
      verdict: "麒麟OS替代Windows · 观察盈亏线",
      level: "warn",
      action: "题材正宗但TTM微亏压制评分，仅限轻仓沿MA20波段跟踪，破29.50止损",
      techNote: "12-09收涨+0.52%报30.85，处于30元整数关口震荡整理",
      newsNote: "控股麒麟软件承接党政与行业桌面Windows替代迁移，12月21日将召开临时股东会审议麒麟软件相关议案。",
      sources: [
        { label: "新浪财经·中国软件公告", url: "https://vip.stock.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?stockid=600536&id=12742993" }
      ]
    },
    "688008": {
      verdict: "存储互连龙头 · 等下沿企稳低吸",
      level: "bull",
      action: "盘前先看韩国SK海力士/三星脸色；回踩140~144箱体支撑区缩量企稳可低吸，勿追高开",
      techNote: "12-09低开回升收涨+0.90%报145.90，站稳MA20(143.5)上方",
      newsNote: "12-08公告DDR5第五子代RCD及PCIe 6.x/CXL 3.x芯片完成第六代AMD EPYC互操作验证，预计2026Q4交付互连芯片在手订单25~27.9亿元。",
      sources: [
        { label: "澜起科技半年报与订单核验", url: "https://www.montage-tech.com/uploads/files/202608/688008_2026_H1_20260829.pdf" }
      ]
    },
    "688981": {
      verdict: "技术/基本面背离 · 降级观察",
      level: "warn",
      action: "全站统一降级为观察仓：不追130上方，仅等回踩121~125下沿轻仓跟踪",
      techNote: "12-09收130.50(+1.24%)处于通道中上轨，虽均线多头但距MA20(123.53)已有+5.6%乖离",
      newsNote: "Q4毛利率指引下调至26%~28%（低于Q3的29.9%）叠加折旧同比增约三成、消费电子淡季压制弹性，统一从首选买点降级为回踩观察，杜绝左右互搏。",
      sources: [
        { label: "新浪财经·Q4毛利率指引解读", url: "https://cj.sina.cn/articles/view/9035032523/21a87a7cb07201pmq2" },
        { label: "中国闪存市场·业绩会纪要", url: "https://www.chinaflashmarket.com/a/184416" }
      ]
    },
    "601088": {
      verdict: "红利防御共振 · 波段优选",
      level: "bull",
      action: "沿MA20(49.5~50.0)下沿低吸持有（单票≤15%，硬止损48.80）",
      techNote: "12-09收涨+0.79%报49.89，低波稳居均线簇支撑带",
      newsNote: "社保基金权益上限40%新规与国金12月能源红利修复主线共振，震荡缩量市胜率高。",
      sources: [
        { label: "凤凰财经·十大券商12月策略", url: "https://finance.ifeng.com/c/8ydqoYl1zjm" }
      ]
    },
    "600031": {
      verdict: "传统工业修复 · 波段低吸区",
      level: "bull",
      action: "回踩18.10~18.45箱体下沿低吸持有（硬止损17.95）",
      techNote: "12-09收涨+1.26%报18.43，开源因子箱体+CMF资金流双达标",
      newsNote: "工程机械出海韧性叠加非AI制造业估值修复，远离高位拥挤筹码。",
      sources: [
        { label: "澎湃新闻·12-09收盘复盘", url: "https://www.thepaper.cn/newsDetail_forward_34660387" }
      ]
    },
    "300124": {
      verdict: "订单扎实+波段健康 · 优选",
      level: "bull",
      action: "53.5~54.8支撑带稳健持有，冲高56.8~57.8上沿分批减仓锁利",
      techNote: "12-09放量+0.88%报54.79，站稳MA5/MA20",
      newsNote: "12月初调研纪要确认通用自动化订单稳健增长、渠道库存健康。",
      sources: [
        { label: "新浪财经·汇川技术调研纪要", url: "https://money.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?stockid=300124&id=12732336" }
      ]
    },
    "603232": {
      verdict: "信创/抗量子高乖离陷阱 · 禁追",
      level: "danger",
      action: "Bias20高达+55%且换手35.48%，严禁追高接盘",
      techNote: "12-09收涨+5.67%报23.10，严重脱离20日箱体包络",
      newsNote: "6天5板后游资高位博弈剧烈，抗量子密码收入尚未大规模兑现，不符合低买高卖波段原则。",
      sources: [
        { label: "中新经纬·高换手警示", url: "https://www.jwview.com/jingwei/html/12-09/700019.shtml" }
      ]
    },
    "002261": {
      verdict: "昇腾高标放量派发 · 禁接刀",
      level: "danger",
      action: "高位巨量阴线回吐，未回到MA20企稳前全面回避",
      techNote: "12-09跌-4.95%报33.80，成交99.73亿居两市第5，Bias20仍逾+30%",
      newsNote: "前期借昇腾大会预期融资盘激增17%，当前获利盘集中兑现。",
      sources: [
        { label: "证券时报·两融异动统计", url: "https://www.stcn.com/article/detail/4372790.html" }
      ]
    },
    "603366": {
      verdict: "东方字辈监管函退潮 · 严禁抄底",
      level: "danger",
      // 结构化的排雷记录（供决策内核引用为证据；原先写死在排雷代码里的个股特判搬到这里）
      regulatory: { regLevel: "danger", regBadge: "交易所监管函", summary: "上交所 2026-11-12 下发《关于有关股价波动事项的监管工作函》。" },
      unlock: { level: "danger", badge: "董事高管减持期", summary: "公司提示部分董事、高管处于减持计划实施期。" },
      action: "纯名字抱团退潮破位，保持0仓位拉黑",
      techNote: "12-09大跌-5.33%报8.17，跌破MA20护城河9.78处于下行通道",
      newsNote: "上交所已下发《关于有关股价波动事项的监管工作函》，且公司提示部分董事高管处于减持计划实施期，属典型纯玄学字辈退潮陷阱。",
      sources: [
        { label: "中新经纬·上交所监管工作函", url: "https://wap.eastmoney.com/a/202611123929896074.html" }
      ]
    },
    "300308": {
      verdict: "海外AI硬件退潮 · 回避",
      level: "danger",
      action: "跌破MA20下行通道中，不左侧接刀",
      techNote: "12-09跌-2.99%报404.52，成交123.54亿居两市第一",
      newsNote: "大市值光模块拥挤筹码持续出清，待重新站回20日线再看。",
      sources: [
        { label: "证券之星·12-09成交榜", url: "https://hk.stockstar.com/IG2026120900021673.shtml" }
      ]
    },
    "002242": {
      verdict: "阳字辈破位长阴 · 回避",
      level: "danger",
      action: "单日暴跌-8.69%击穿箱体下沿，严禁接刀",
      techNote: "12-09跌破0.98×MA20报34.06，放量破位",
      newsNote: "前期连板高标退潮补跌，对比同为阳字辈但估值扎实的太阳纸业(002078)，必须剔除破位妖股。",
      sources: [
        { label: "中新经纬·12-09跌幅榜", url: "https://www.jwview.com/jingwei/html/12-09/700019.shtml" }
      ]
    }
  };

  function getLivePct(code, fallback) {
    try {
      const g = typeof window !== "undefined" ? window : globalThis;
      const lm = g.__LANSHU_LIVE_QUOTES__;
      if (lm && lm[code] && Number.isFinite(Number(lm[code].pct !== undefined ? lm[code].pct : lm[code].chgPct))) {
        return Number(lm[code].pct !== undefined ? lm[code].pct : lm[code].chgPct);
      }
      const app = g.LanShuApp;
      if (app && typeof app.getState === "function") {
        const st = app.getState();
        const q = st && st.liveQuotes && st.liveQuotes[code];
        if (q && Number.isFinite(Number(q.pct !== undefined ? q.pct : q.chgPct))) return Number(q.pct !== undefined ? q.pct : q.chgPct);
      }
    } catch (_) {}
    return fallback;
  }

  function computeBaskets() {
    return BASKETS.map((b) => {
      let sum = 0, up = 0, n = 0;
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

    if (theme && theme.avg >= 1.2) {
      return {
        badge: "国产替代(GPU/鸿蒙)领跑 · 只低吸不追高",
        tone: "bull",
        summary: `华为芯片/国产GPU替代与鸿蒙信创篮子均值 +${theme.avg.toFixed(2)}% 领跑，但内部剧烈分化（海光+5.72%触上沿 vs 拓维-4.95%派发）。统一波段指令：只做回踩20日箱体下沿的正宗龙头（如金山办公 688111、澜起科技 688008），对高乖离脉冲股坚决不追，底仓保留红利与特高压压舱。`
      };
    }
    if (spread >= 1.2) {
      return {
        badge: "红利与工业底盘抗跌 · 缩量防守低吸",
        tone: "bull",
        summary: `红利特高压底盘跑赢退潮硬件篮子 +${spread.toFixed(2)}%。统一波段指令：缩量市下严守箱体下沿低吸、上沿分批减3成纪律（许继电气盯 26.51~26.85 减仓带，金螳螂盯 4.39 下沿保护线不盲补）。`
      };
    }
    return {
      badge: "板块快速轮动 · 严守箱体下沿击球",
      tone: "indigo",
      summary: `主线剪刀差收窄（${spread >= 0 ? "+" : ""}${spread.toFixed(2)}%）。统一波段指令：维持总仓位≤50%，只在20日箱体下沿缩量企稳区出手，涨至箱体上沿分批减仓3~5成锁利。`
    };
  }

  function renderDeck() {
    if (typeof document === "undefined") return;
    const host = document.getElementById("regimeDecisionDeck");
    if (!host) return;
    const stats = computeBaskets();
    const regime = determineRegime(stats);

    const priorityPicks = [
      { code: "000400", name: "许继电气", label: "持仓·26.5~26.8减3成", cls: "bull" },
      { code: "002081", name: "金螳螂", label: "持仓·回落守4.39不补", cls: "warn" },
      { code: "688111", name: "金山办公", label: "鸿蒙信创·下沿低吸区", cls: "bull" },
      { code: "688041", name: "海光信息", label: "国产GPU·触上沿勿追", cls: "warn" },
      { code: "601088", name: "中国神华", label: "红利底盘·低波持有", cls: "bull" },
      { code: "688981", name: "中芯国际", label: "统一降级·毛利承压", cls: "warn" },
      { code: "603232", name: "格尔软件", label: "禁追·+55%乖离", cls: "danger" },
      { code: "603366", name: "日出东方", label: "禁买·字辈监管函", cls: "danger" }
    ];

    host.innerHTML = `
      <div class="regime-deck-card">
        <div class="regime-deck-head">
          <div class="regime-title-wrap">
            <span class="regime-kicker">板块题材主线 × 收束波段综合决策台</span>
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
          <strong>当前统一波段决策：</strong>${regime.summary}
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
    if (typeof document === "undefined") return;
    const host = document.getElementById("rStockRegimeBox");
    if (!host) return;
    const item = STOCK_ADVISORY[code];
    if (!item) {
      host.innerHTML = `
        <div class="stock-regime-card neutral">
          <div class="sr-head">
            <span class="sr-kicker">波段×题材综合核验</span>
            <span class="sr-badge indigo">标准箱体跟踪</span>
          </div>
          <div class="sr-body">无监管函或业绩背离硬伤，严格按上方「20日箱体波段点位卡」执行：下沿支撑区缩量低吸，上沿阻力带分批减仓 3~5 成，破 0.98×MA20 硬止损。</div>
        </div>
      `;
      return;
    }
    host.innerHTML = `
      <div class="stock-regime-card ${item.level}">
        <div class="sr-head">
          <span class="sr-kicker">波段×题材综合核验</span>
          <span class="sr-badge ${item.level}">${item.verdict}</span>
        </div>
        <div class="sr-action"><strong>操作指示：</strong>${item.action}</div>
        <div class="sr-body">
          <div><strong>量价位置：</strong>${item.techNote}</div>
          <div style="margin-top:3px;"><strong>催化与排雷：</strong>${item.newsNote}</div>
        </div>
        <div class="sr-links">
          ${item.sources.map((s) => `<a href="${s.url}" target="_blank" rel="noopener noreferrer">${s.label} ↗</a>`).join(" · ")}
        </div>
      </div>
    `;
  }

  function getActiveCode() {
    try {
      const g = typeof window !== "undefined" ? window : globalThis;
      const app = g.LanShuApp;
      if (app && typeof app.getState === "function") {
        const st = app.getState();
        if (st && (st.selectedStock || st.selectedCode)) return st.selectedStock || st.selectedCode;
      }
    } catch (_) {}
    return "000400";
  }

  function init() {
    if (typeof document === "undefined") return;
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
      window.LanShuApp.onStockSelect((stockOrCode) => {
        const code = typeof stockOrCode === "string" ? stockOrCode : (stockOrCode && stockOrCode.code);
        if (code) renderStockAdvisory(code);
      });
    }

    setInterval(() => {
      renderDeck();
    }, 2500);
  }

  const root = typeof window !== "undefined" ? window : globalThis;
  root.LanShuRegimeAdvisor = {
    version: "3.4.0",
    BASKETS,
    STOCK_ADVISORY,
    computeBaskets,
    determineRegime,
    renderDeck,
    renderStockAdvisory
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => setTimeout(init, 60));
    } else {
      setTimeout(init, 60);
    }
  }
})();
