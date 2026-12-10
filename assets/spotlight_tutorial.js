/* 观潮 · 零基础黑屏聚光灯教程（GC-06）
 * 纯逻辑（课程表 / 进度 / 挖洞 / 讲解卡定位）与 DOM 渲染分开，前者可在 Node 下直接测试。
 * 教程只做讲解与视图切换，不改动任何持仓或行情数据。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.GuanChaoTutorial = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : null, function (root) {
  "use strict";

  const VERSION = "4.1.0";
  const STORAGE_KEY = "guanchao_tutorial_v1";
  const MASK_COLOR = "rgba(10, 14, 20, 0.74)";
  const CUTOUT_PAD = 6;
  const CUTOUT_RADIUS = 8;
  const CARD_GAP = 12;
  const EDGE = 8;

  const STAGES = [
    { id: 1, title: "先保命再赚钱：大盘总闸门与盘口语言" },
    { id: 2, title: "看懂买卖点：日 K 箱体与实时分时" },
    { id: 3, title: "管好钱袋与买前安检：持仓管家与六维排雷" },
    { id: 4, title: "板块、情绪与快讯：先看位置再看消息" },
    { id: 5, title: "量化验证与极端行情应对" },
  ];

  const MINUTE_BTN = '#chartModeGroup [data-cmode="minute"]';
  const KLINE_BTN = '#chartModeGroup [data-cmode="kline"]';

  const STEPS = [
    // ---- 第一阶（10 步）：先认今晚简报和三个去处，再认大盘灯和盘口 ----
    {
      id: "s1_brief", stage: 1, view: "viewBrief", target: "#viewBrief .gb-hero",
      title: "今晚简报：打开先看这一页",
      body: "这一页是为美东晚上、北京开盘前准备的。最上面一行字告诉你今晚有几条线要盯；下面按钟点列出每只持仓第一条要动手的线，价位和股数都写明。点任何一行，直接到这只股票的完整图表。",
    },
    {
      id: "s1_dest", stage: 1, view: "viewBrief", target: "#gcDest",
      title: "三个去处：简报、图表、持仓与风控",
      body: "整个系统只有三个去处。「今晚简报」回答今晚做什么；「个股图表」看任意一只股票的 K 线、分时和盘口；「双舱持仓与风控」管账本、条件单、危机定性和压力推演。原来的各个标签都还在，收在各自去处下面的分区里。",
    },
    {
      id: "s1_lead", stage: 1, view: "viewBrief", target: "#viewBrief #gbLead",
      title: "隔夜传导：美股和韩国芯片股先走一步",
      body: "费城半导体指数收盘在前，韩国的 SK 海力士、三星和 KOSPI 北京时间早上八点开盘，都比 A 股早。这里把它们的日涨跌按权重合成一个方向，并写出两只行业 ETF 竞价时的具体做法。哪一条线没有可核验的行情时间，就写「未核验」，不给方向。",
    },
    {
      id: "s1_radar", stage: 1, view: "viewBrief", target: "#viewBrief #gbRadar",
      title: "行业 ETF 收敛雷达：四项检查",
      body: "588200 和 512480 各查四项：拥挤度在 45% 以下、波动收窄、贴近 20 日线、相对强弱拐头。圆点亮几个就是成立几项，四项齐才算收敛。点开「四项检查与历史战绩」能看到过去每次四项齐之后实际走成了什么样，包括先跌破的那几次。",
    },
    {
      id: "s1_floor", stage: 1, view: "viewBrief", target: "#viewBrief #gbFloor",
      title: "保级线与风险预算",
      body: "第一根条是保级垫：假设所有波段持仓都打到止损，账户离保级线还剩多少。第二根条是风险预算用掉了多少。没有设置本金的账本不画这两根条。下面四个入口通向睡前条件单、账户与双舱、危机定性和压力推演。",
    },
    {
      id: "s1_gate", stage: 1, view: "viewChart", target: "#topGateBadge",
      title: "大盘仓位灯：先看它，再看个股",
      body: "这盏灯由上证指数相对 MA10 / MA20 与近 20 日高低点的位置算出。绿灯表示可以按计划开仓，黄灯表示只减不加，红灯表示当天不开新仓。它不预测明天涨跌，只回答「现在的环境允许我承担多少仓位」。",
    },
    {
      id: "s1_left", stage: 1, view: "viewChart", target: "#paneLeft",
      title: "找股票：顶栏搜索与左栏股票池",
      body: "找任何一只股票，点顶栏的搜索框（电脑上按 / 键也行），输入代码或名称，回车直达；持仓、最近看过和自选排在最前。池里没有的 6 位代码会先向行情源核对代码与名称，对不上会直接拦下。筛选条可以只看「持仓」「触发」「观察」等状态。点任意一行，中间图表和右栏会一起切换到这只股票。",
    },
    {
      id: "s1_book", stage: 1, view: "viewChart", target: "#orderBookBox",
      title: "右栏：五档买卖盘、涨跌停价与逐笔",
      body: "五档是当前挂在交易所的买卖委托，上卖下买。涨停价和跌停价是今天能成交的上下限。非交易时段或拿不到实时数据时，这里显示「--」，不会用昨收去拼一份假盘口。",
    },
    {
      id: "s1_hud", stage: 1, view: "viewChart", target: "#ohlcStrip",
      title: "读数条：鼠标移到哪根，数字就显示哪根",
      body: "图表上方固定两行读数。第一行是日期、开高低收和均线，第二行是振幅、乖离率、RSI 等。鼠标在图上移动时只有这两行数字在变，不会弹出浮窗挡住 K 线。想要浮窗，可以在工具条的「浮窗」里改成极简角标。",
    },
    {
      id: "s1_theme", stage: 1, view: "viewChart", target: "#btnTheme",
      title: "纸本 / 墨本与三栏宽度",
      body: "右上角「菜单」里的这个按钮，在浅色「典藏纸本」和深色「夜读墨本」之间切换。左右两栏与中间图表之间的竖条可以拖动改宽度，下次打开会记住。",
      task: { selector: "#btnTheme", hint: "请点一下高亮的按钮切换主题，看完可以再点一次切回来。" },
    },
    // ---- 第二阶（6 步）----
    {
      id: "s2_box", stage: 2, view: "viewChart", target: "#gcChartActionBanner", stock: "@first", mode: "kline",
      title: "20 日箱体 + ATR14 波动带",
      body: "全站只用一套尺子：MA20 是近 20 天的平均成本，ATR14 是这只股票平常一天的波动幅度。买入区在 MA20 一带；止损放在 MA20 下方约 2.2 倍日均波幅，只看收盘价；第一减仓位至少在成本上方 8%。止损和减仓位之间很宽，价格在里面怎么晃都不用操作。这一行横幅就是把结论写成一句话，右侧可在「波段」和「短线」两档之间切换。",
    },
    {
      id: "s2_rail", stage: 2, view: "viewChart", target: "#chartStage", stock: "@first", mode: "kline",
      title: "右侧战术标尺：四条线",
      body: "图表右边的窄栏列出四类价位：▲ 买入区（可以分批买的区间）、● 持仓成本、▼ 减仓位（到了先卖一部分）、✕ 止损线（收盘跌破就执行）。主图里只留细虚线，文字全部放在标尺栏，不压 K 线。几条线挤在一起时会收成短标签，鼠标移到标尺栏上展开。",
    },
    {
      id: "s2_minute", stage: 2, view: "viewChart", target: "#chartModeGroup", stock: "@first", mode: "kline",
      title: "动手：切到「分时」",
      body: "日 K 看的是这几周的位置，分时看的是今天盘中离各条线还有多远。离得远的线不会硬塞进分时图把走势压扁，而是在图的上下边缘用一个小标签告诉你方向和距离。",
      task: { selector: MINUTE_BTN, hint: "请亲手点击高亮框里的【分时】按钮（专业布局里叫【实时分时】）。" },
    },
    {
      id: "s2_caseA", stage: 2, view: "viewChart", target: "#rUnifiedSwingPlanBox", stock: "@first", mode: "kline",
      title: "案例 A：冲高次日回落，为什么不补",
      body: "前一天冲高、第二天单边回落，说明上方有人在卖。此时价格在 MA5 下方，补仓等于在下跌途中加码。计划卡写的是：站回 MA5 之前不补；如果反抽到减仓带但成交量跟不上，先减三到四成，把剩下的仓位的止损线守住。",
    },
    {
      id: "s2_caseB", stage: 2, view: "viewChart", target: "#gcChartActionBanner", stock: "@second", mode: "kline",
      title: "案例 B：涨到第一压力带怎么卖",
      body: "A 股按 100 股一手交易。持有 300 股时，到第一减仓带先卖 100 股，把这部分利润落袋，其余继续持有并把止损上移到成本附近。这样即使随后回落，这笔交易整体也不容易由盈转亏。",
    },
    {
      id: "s2_chip", stage: 2, view: "viewChart", target: "#togChip", stock: "@second", mode: "kline",
      title: "筹码峰：获利盘与上方套牢盘",
      body: "「筹码峰」开关收在「图表设置」里。打开后，图表右侧会画出各价位的持仓分布估算。现价下方的是获利盘，上方的是套牢盘。上方紧挨着一大堆套牢盘时，反弹到那里容易遇到卖压。这是按成交量推算的估计值，不是交易所的真实持仓数据。",
      task: { selector: "#togChip", hint: "请点击高亮的【筹码峰】开关，观察右侧分布图出现或消失。" },
    },
    // ---- 第三阶（5 步）----
    {
      id: "s3_cards", stage: 3, view: "viewPortfolio", target: "#gcPortfolioActionCards",
      title: "我的持仓：每只股票一张作战卡",
      body: "每张卡写明持有多少股、成本多少、今天能卖多少股，以及按整手算好的下一步：到哪个价卖几手、跌到哪个价全部离场。先把这张卡看懂，再去看盈亏数字。",
    },
    {
      id: "s3_cost", stage: 3, view: "viewPortfolio", target: "#costBasisGroup",
      title: "两种成本口径与 5 元最低佣金",
      body: "「含费摊薄成本」把卖出赚到的钱摊回剩余持仓，数字会比买入价低；「移动加权成本」只按买入价加权。两者都对，用途不同。另外，多数券商单笔佣金不足 5 元按 5 元收，几千元的小单实际费率会比标称高不少，保本价已经把这部分算进去了。",
    },
    {
      id: "s3_t1", stage: 3, view: "viewPortfolio", target: "#btnSettleT1All",
      title: "T+1：今天买的，明天才能卖",
      body: "A 股当天买入的股票要到下一个交易日才能卖出。持仓表会把「可卖老仓」和「当日新买锁定」分开显示。收盘后点这个按钮，把当天新买的部分结转为明天可卖。",
    },
    {
      id: "s3_risk", stage: 3, view: "viewRisk", target: "#gcRiskStockCard",
      title: "风险排雷：六个维度的体检分",
      body: "买入前先看这张体检表。六个维度分别检查监管状态、财务质量、流动性、估值位置、筹码结构和题材真实性，合成 0 到 100 的安全分。分数低不代表一定会跌，只表示出问题时亏损可能更大，仓位要更小。",
    },
    {
      id: "s3_redline", stage: 3, view: "viewRisk", target: "#regLedgerGrid",
      title: "四条硬红线：碰到就不买",
      body: "带 ST 标记的、被立案调查还没结案的、短视频和群里反复推荐的小市值票、以及查不到真实业务的概念股，这四类直接排除。这里可以输入代码查询登记在册的监管记录。",
    },
    // ---- 第四阶（5 步）----
    {
      id: "s4_heat", stage: 4, view: "viewThemes", target: "#gcThemeMain",
      title: "资金主线：只排“在涨而且钱在进”的板块",
      body: "这里不再是写死的板块表。页面实时取全部行业板块，只留下主力净流入为正、板块本身在涨的，按净流入从大到小排前五。每个板块下面列出今天封住涨停的龙头和炸过板的票，点名字就到它的图表。60 日拥挤度没算出来之前写“未核验”。",
    },
    {
      id: "s4_matrix", stage: 4, view: "viewThemes", target: "#gcThemeTraps",
      title: "陷阱：炸板多、涨而净流出、太拥挤",
      body: "三条规则命中任意一条就进陷阱榜：炸板两家以上且炸板率过四成；板块涨了一个点以上但主力在净流出；近 60 日成交占比分位超过 90%。每条都把数字写出来。进了陷阱榜的板块，今天不在里面开新仓。想看全部板块，打开最下面可搜索的抽屉。",
    },
    {
      id: "s4_sent", stage: 4, view: "viewMacroAuction", target: "#gcTempCard",
      title: "盘面温度：全站只有这一个",
      body: "温度由两样实时数据算出来：6 个宽基指数现在处在当天振幅的什么位置，以及涨停封住的家数和炸板家数的比例。75 分以上是过热，不开新仓；25 分以下是冰点，不在最低处卖。下面一行的融资融券余额是上一个交易日的数，只带日期给你看，不进分数。任何一项没取到，就写“未核验”。",
    },
    {
      id: "s4_auction", stage: 4, view: "viewMacroAuction", target: "#gcAuctionTape",
      title: "集合竞价：09:20 之前的挂单不算数",
      body: "这张表跟着你当前的账本走：持仓和自选都在里面，上面的搜索框可以随时加一只。09:15 到 09:20 的委托可以撤单，挂出来的高价大单经常在 09:20 前撤走；09:20 到 09:25 撤不掉，那时的虚拟开盘价才算数。页面会记下 09:20 前后的挂单量，撤单超过一半就用红字写出来。14:57 之后是收盘集合竞价，同样撤不掉。",
    },
    {
      id: "s4_news", stage: 4, view: "viewNews", target: "#regimeDecisionDeck",
      title: "快讯要过一道位置过滤",
      body: "同一条利好，股价在箱体下沿时和已经涨了 30% 时，含义完全不同。这里把快讯和个股当前所处的位置放在一起看：位置低、消息实，才值得动手；位置高，消息再好也只考虑卖。",
    },
    // ---- 第五阶（4 步）----
    {
      id: "s5_knn", stage: 5, view: "viewQuantLab", target: "#gcLabSteps",
      title: "量化因子只走三步",
      body: "① 选战法：四个战法都用大白话写了它在找什么样的股票，点一个就行。② 看灯：绿灯才按正常仓位用，黄灯只能小仓，红灯不下单。③ 进图表：点今天命中的股票，按图上的底线设好止损再下单。不需要懂任何公式；公式和开源出处收在页面最下面，想核对的人再打开。",
    },
    {
      id: "s5_factor", stage: 5, view: "viewQuantLab", target: "#gcLabLight",
      title: "这盏灯在防什么",
      body: "灯下面那句话是可以被验证的：过去出现多少次，第二天开盘买、拿 5 个交易日、来回扣 0.30% 费用之后，赚钱的占多少。条件叠得越多，历史数字越好看，但越可能只是凑巧，所以还要过三道检验：样本够不够、后四成时间有没有变差、条件是不是堆太多。最近 11 个交易日的信号不进统计，因为它们的结果还没走完。点“反面教材”那个战法，可以看到红灯长什么样。",
    },
    {
      id: "s5_errors", stage: 5, view: "viewChart", target: "#rFalsePosFlags", stock: "@first", mode: "kline",
      title: "两类错误：假突破与错杀",
      body: "一类错误是信号说买、买完就跌，常见于带长上影的放量突破。二类错误是信号说别碰、结果它是被大盘暴跌拖下来的好公司。前者靠止损控制损失，后者靠下一步讲的另一套规则处理。这一栏列出当前信号被扣分的原因。",
    },
    {
      id: "s5_orders", stage: 5, view: "viewV10", target: "#v10OrderBox",
      title: "睡前条件单：把剧本变成券商里的单子",
      body: "这张表把每只持仓的止损、减仓和买入条件换成可以照着填的条件单参数，标明哪些已经就绪、哪些被权限或预算拦下以及原因。可以导出给 QMT，也可以复制成文字。系统只给参数，不代下单。",
    },
    {
      id: "s5_pods", stage: 5, view: "viewV10", target: "#v10PodBox",
      title: "双舱规则：波段舱和价值舱分开记账",
      body: "平时用波段舱，纪律是亏到止损线就走。遇到全市场暴跌时，波段舱照常止损；另开的价值舱只买事先列好的少数公司，依据是自由现金流和股息率，分三批买，卖出只看基本面是否变坏，不看价格。两个舱的钱和规则不混用，一只股票同一时间只能属于一个舱。",
    },
  ];

  function clampInt(v, lo, hi) {
    const n = Math.round(Number(v));
    if (!isFinite(n)) return lo;
    return Math.max(lo, Math.min(hi, n));
  }
  function stepLabel(idx) {
    return "第 " + (clampInt(idx, 0, STEPS.length - 1) + 1) + " / " + STEPS.length + " 步";
  }
  function stageOf(idx) {
    const s = STEPS[clampInt(idx, 0, STEPS.length - 1)];
    return STAGES.find((x) => x.id === s.stage);
  }

  // ---- 进度 ----
  function resetProgress() {
    return { idx: 0, started: false, finished: false, tasksDone: [] };
  }
  function sanitize(raw) {
    const p = resetProgress();
    if (!raw || typeof raw !== "object") return p;
    p.idx = clampInt(raw.idx, 0, STEPS.length - 1);
    p.started = !!raw.started || p.idx > 0;
    p.finished = !!raw.finished;
    p.tasksDone = Array.isArray(raw.tasksDone) ? raw.tasksDone.filter((x) => typeof x === "string").slice(0, STEPS.length) : [];
    return p;
  }
  function loadProgress(storage) {
    try {
      if (!storage) return resetProgress();
      const s = storage.getItem(STORAGE_KEY);
      return s ? sanitize(JSON.parse(s)) : resetProgress();
    } catch (e) {
      return resetProgress();
    }
  }
  function saveProgress(storage, p) {
    try {
      storage && storage.setItem(STORAGE_KEY, JSON.stringify(sanitize(p)));
    } catch (e) {}
  }
  function advance(p, delta) {
    const q = sanitize(p);
    const raw = q.idx + delta;
    q.finished = raw > STEPS.length - 1 ? true : delta < 0 ? false : q.finished;
    q.idx = clampInt(raw, 0, STEPS.length - 1);
    q.started = true;
    return q;
  }
  function markTask(p, id) {
    const q = sanitize(p);
    if (q.tasksDone.indexOf(id) < 0) q.tasksDone.push(id);
    return q;
  }
  function canResume(p) {
    return !!(p && p.started && !p.finished && p.idx > 0);
  }

  // ---- 几何 ----
  function computeCutout(rect, vp) {
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
    let l = rect.left - CUTOUT_PAD,
      t = rect.top - CUTOUT_PAD,
      r = rect.left + rect.width + CUTOUT_PAD,
      b = rect.top + rect.height + CUTOUT_PAD;
    l = Math.max(0, l);
    t = Math.max(0, t);
    r = Math.min(vp.width, r);
    b = Math.min(vp.height, b);
    if (r - l < 4 || b - t < 4) return null;
    return { left: l, top: t, width: r - l, height: b - t, radius: CUTOUT_RADIUS };
  }
  function placeCard(cut, vp, card) {
    const maxL = Math.max(EDGE, vp.width - EDGE - card.width);
    const maxT = Math.max(EDGE, vp.height - EDGE - card.height);
    const cl = (v) => Math.max(EDGE, Math.min(maxL, Math.round(v)));
    const ct = (v) => Math.max(EDGE, Math.min(maxT, Math.round(v)));
    if (!cut) return { side: "center", left: cl((vp.width - card.width) / 2), top: ct((vp.height - card.height) / 2) };
    const cx = cut.left + cut.width / 2 - card.width / 2;
    const cy = cut.top + cut.height / 2 - card.height / 2;
    const below = cut.top + cut.height + CARD_GAP;
    if (below + card.height <= vp.height - EDGE) return { side: "bottom", left: cl(cx), top: below };
    const above = cut.top - CARD_GAP - card.height;
    if (above >= EDGE) return { side: "top", left: cl(cx), top: above };
    const right = cut.left + cut.width + CARD_GAP;
    if (right + card.width <= vp.width - EDGE) return { side: "right", left: right, top: ct(cy) };
    const left = cut.left - CARD_GAP - card.width;
    if (left >= EDGE) return { side: "left", left: left, top: ct(cy) };
    // 四边都放不下（小屏 / 目标占满屏）：贴在空余较多的一端，保证留在视口内
    const spaceBelow = vp.height - (cut.top + cut.height);
    return { side: "overlay", left: cl(cx), top: spaceBelow >= cut.top ? maxT : EDGE };
  }
  function demoStock(tag, st) {
    if (/^\d{6}$/.test(tag)) return tag;
    const held = ((st && st.holdings) || []).filter((x) => x && Number(x.shares) > 0).map((x) => x.code);
    const pool = ((st && st.data && st.data.watchlist) || []).map((x) => x.code);
    const all = held.concat(pool.filter((c) => held.indexOf(c) < 0));
    return all[tag === "@second" ? 1 : 0] || all[0] || "";
  }
  function isTypingTarget(el) {
    if (!el) return false;
    const tag = String(el.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el.isContentEditable;
  }

  const api = {
    VERSION, STORAGE_KEY, MASK_COLOR, STAGES, STEPS, demoStock,
    stepLabel, stageOf, resetProgress, loadProgress, saveProgress, advance, markTask, canResume,
    computeCutout, placeCard, isTypingTarget, findTarget,
  };

  // =====================================================================
  // DOM 渲染（仅浏览器）
  // =====================================================================
  /* 高亮目标：简洁布局下有的控件被收起，先交给外壳展开或换成替身；没有外壳就直接查 */
  function findTarget(d, r, selector) {
    const shell = r && r.GuanChaoShell;
    if (shell && typeof shell.resolveTarget === "function") {
      try {
        return shell.resolveTarget(selector);
      } catch (e) {}
    }
    return d && d.querySelector ? d.querySelector(selector) : null;
  }
  const doc = root && root.document;
  if (!doc || typeof doc.createElement !== "function") return api;

  const rt = { active: false, progress: null, els: null, timer: 0, taskTimer: 0, lastKey: "" };
  function storage() {
    try {
      return root.localStorage;
    } catch (e) {
      return null;
    }
  }
  function h(tag, cls, html) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  }
  function ensureEls() {
    if (rt.els) return rt.els;
    const wrap = h("div", "gc-tut");
    wrap.id = "gcTutRoot";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", "零基础黑屏引导教程");
    const hole = h("div", "gc-tut-hole");
    const blocks = [0, 1, 2, 3, 4].map(() => h("div", "gc-tut-block"));
    const pause = h("button", "gc-tut-pause", "暂停教程 <kbd>Esc</kbd>");
    pause.type = "button";
    pause.id = "gcTutPause";
    const card = h("div", "gc-tut-card");
    card.id = "gcTutCard";
    wrap.appendChild(hole);
    blocks.forEach((b) => wrap.appendChild(b));
    wrap.appendChild(pause);
    wrap.appendChild(card);
    doc.body.appendChild(wrap);
    pause.addEventListener("click", () => pauseTutorial());
    card.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tut]");
      if (!b) return;
      const a = b.getAttribute("data-tut");
      if (a === "next" || a === "skip") go(1);
      else if (a === "prev") go(-1);
      else if (a === "done") finish();
    });
    rt.els = { wrap, hole, blocks, pause, card };
    return rt.els;
  }
  function vpSize() {
    return { width: root.innerWidth || doc.documentElement.clientWidth, height: root.innerHeight || doc.documentElement.clientHeight };
  }
  function setBox(el, l, t, w, hh) {
    el.style.left = l + "px";
    el.style.top = t + "px";
    el.style.width = Math.max(0, w) + "px";
    el.style.height = Math.max(0, hh) + "px";
  }
  function layout() {
    if (!rt.active) return;
    const els = ensureEls();
    const step = STEPS[rt.progress.idx];
    const vp = vpSize();
    const target = findTarget(doc, root, step.target);
    const cut = computeCutout(target ? target.getBoundingClientRect() : null, vp);
    const taskOpen = !!step.task && rt.progress.tasksDone.indexOf(step.id) < 0;
    const b = els.blocks;
    if (cut) {
      els.hole.style.display = "block";
      setBox(els.hole, cut.left, cut.top, cut.width, cut.height);
      els.wrap.classList.remove("gc-tut-nocut");
      setBox(b[0], 0, 0, vp.width, cut.top);
      setBox(b[1], 0, cut.top + cut.height, vp.width, vp.height - cut.top - cut.height);
      setBox(b[2], 0, cut.top, cut.left, cut.height);
      setBox(b[3], cut.left + cut.width, cut.top, vp.width - cut.left - cut.width, cut.height);
      // 非实操步：高亮窗内也不接收点击，避免误操作
      if (taskOpen) setBox(b[4], 0, 0, 0, 0);
      else setBox(b[4], cut.left, cut.top, cut.width, cut.height);
    } else {
      els.hole.style.display = "none";
      els.wrap.classList.add("gc-tut-nocut");
      setBox(b[0], 0, 0, vp.width, vp.height);
      for (let i = 1; i < 5; i++) setBox(b[i], 0, 0, 0, 0);
    }
    const cr = els.card.getBoundingClientRect();
    const pos = placeCard(cut, vp, { width: cr.width || 360, height: cr.height || 220 });
    els.card.style.left = pos.left + "px";
    els.card.style.top = pos.top + "px";
    els.card.setAttribute("data-side", pos.side);
  }
  function renderCard() {
    const els = ensureEls();
    const p = rt.progress;
    const step = STEPS[p.idx];
    const stage = stageOf(p.idx);
    const done = !!step.task && p.tasksDone.indexOf(step.id) >= 0;
    const last = p.idx === STEPS.length - 1;
    const pct = Math.round(((p.idx + 1) / STEPS.length) * 100);
    let taskHtml = "";
    if (step.task) {
      taskHtml = done
        ? '<div class="gc-tut-task done">✓ 已完成这一步的实操</div>'
        : '<div class="gc-tut-task">☞ ' + esc(step.task.hint) + "</div>";
    }
    const vt = findTarget(doc, root, step.target);
    const visible = !!vt && !!computeCutout(vt.getBoundingClientRect(), vpSize());
    const note = visible ? "" : '<div class="gc-tut-note">当前屏幕下这个区域没有显示，先看文字说明即可。</div>';
    els.card.innerHTML =
      '<div class="gc-tut-meta"><span>第 ' + stage.id + " 阶 · " + esc(stage.title) + '</span><span class="num">' + stepLabel(p.idx) + "</span></div>" +
      '<div class="gc-tut-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="gc-tut-title">' + esc(step.title) + "</div>" +
      '<div class="gc-tut-body">' + esc(step.body) + "</div>" +
      taskHtml + note +
      '<div class="gc-tut-nav">' +
      '<button type="button" data-tut="prev"' + (p.idx === 0 ? " disabled" : "") + ">上一步</button>" +
      (step.task && !done
        ? '<button type="button" data-tut="skip">跳过实操直接下一步</button>'
        : last
          ? '<button type="button" class="primary" data-tut="done">完成教程</button>'
          : '<button type="button" class="primary" data-tut="next">下一步</button>') +
      "</div>";
  }
  function prepareStep() {
    const step = STEPS[rt.progress.idx];
    const app = root.LanShuApp;
    try {
      if (app) {
        const st = app.getState ? app.getState() : null;
        const demo = step.stock ? demoStock(step.stock, st) : "";
        if (demo && app.jumpTo && (!st || st.selectedStock !== demo)) app.jumpTo(demo);
        if (app.switchView && (!st || app.getState().activeView !== step.view)) app.switchView(step.view);
      }
      if (step.mode) {
        const btn = doc.querySelector(step.mode === "minute" ? MINUTE_BTN : KLINE_BTN);
        if (btn && !btn.classList.contains("active")) btn.click();
      }
    } catch (e) {
      root.console && root.console.warn("[tutorial] step prepare failed", e);
    }
    renderCard();
    layout();
    // 视图切换与重绘是异步的：稍后滚动居中并重新量一次
    root.setTimeout(() => {
      if (!rt.active) return;
      const t = findTarget(doc, root, step.target);
      try {
        t && t.scrollIntoView && t.scrollIntoView({ block: "center", inline: "nearest" });
      } catch (e) {}
      renderCard();
      layout();
    }, 140);
  }
  function persist() {
    saveProgress(storage(), rt.progress);
  }
  function go(delta) {
    if (!rt.active) return;
    root.clearTimeout(rt.taskTimer);
    if (delta > 0 && rt.progress.idx === STEPS.length - 1) return finish();
    rt.progress = advance(rt.progress, delta);
    persist();
    prepareStep();
  }
  function onDocClick(e) {
    if (!rt.active) return;
    const step = STEPS[rt.progress.idx];
    if (!step.task || rt.progress.tasksDone.indexOf(step.id) >= 0) return;
    if (!e.target || !e.target.closest || !e.target.closest(step.task.selector)) return;
    rt.progress = markTask(rt.progress, step.id);
    persist();
    renderCard();
    layout();
    root.clearTimeout(rt.taskTimer);
    rt.taskTimer = root.setTimeout(() => go(1), 1100);
  }
  function onKey(e) {
    if (!rt.active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      pauseTutorial();
    } else if (e.key === "ArrowRight" && !isTypingTarget(e.target)) go(1);
    else if (e.key === "ArrowLeft" && !isTypingTarget(e.target)) go(-1);
  }
  function startTutorial(opts) {
    closeLauncher();
    const o = opts || {};
    rt.progress = o.restart ? resetProgress() : loadProgress(storage());
    if (rt.progress.finished) rt.progress = resetProgress();
    rt.progress.started = true;
    persist();
    // 教程在专业版界面上讲解；长辈大字版下先切回
    try {
      const app = root.LanShuApp;
      if (app && app.getState && app.getState().elderMode && app.setElderMode) app.setElderMode(false);
    } catch (e) {}
    if (root.GuanChaoCoach && root.GuanChaoCoach.getState().open) root.GuanChaoCoach.collapseToOrb();
    const els = ensureEls();
    rt.active = true;
    els.wrap.classList.add("on");
    doc.documentElement.classList.add("gc-tut-on");
    doc.addEventListener("click", onDocClick, true);
    doc.addEventListener("keydown", onKey, true);
    root.addEventListener("resize", layout);
    root.addEventListener("scroll", layout, true);
    root.clearInterval(rt.timer);
    rt.timer = root.setInterval(layout, 400);
    prepareStep();
  }
  function teardown() {
    rt.active = false;
    root.clearInterval(rt.timer);
    root.clearTimeout(rt.taskTimer);
    doc.removeEventListener("click", onDocClick, true);
    doc.removeEventListener("keydown", onKey, true);
    root.removeEventListener("resize", layout);
    root.removeEventListener("scroll", layout, true);
    doc.documentElement.classList.remove("gc-tut-on");
    if (rt.els) rt.els.wrap.classList.remove("on");
  }
  function pauseTutorial() {
    if (!rt.active) return;
    persist();
    teardown();
  }
  function finish() {
    rt.progress = advance(rt.progress, 1);
    rt.progress.finished = true;
    persist();
    teardown();
  }

  // ---- 入口面板：继续 / 重新开始 / 本页速查卡 ----
  let launcher = null;
  function closeLauncher() {
    if (launcher) {
      launcher.remove();
      launcher = null;
      doc.removeEventListener("keydown", launcherKey, true);
    }
  }
  function launcherKey(e) {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeLauncher();
    }
  }
  function openLauncher() {
    if (rt.active) return;
    if (launcher) return closeLauncher();
    const p = loadProgress(storage());
    const resume = canResume(p);
    launcher = h("div", "gc-tut-launcher");
    launcher.id = "gcTutLauncher";
    launcher.innerHTML =
      '<div class="gc-tut-launch-card" role="dialog" aria-label="教程入口">' +
      '<div class="gc-tut-title">教程与速查</div>' +
      '<div class="gc-tut-body">零基础引导共 5 阶 31 步，会压暗屏幕、逐个高亮讲解，随时按 Esc 暂停，进度自动保存。' +
      (p.finished ? "你已经学完一遍。" : resume ? "上次学到" + stepLabel(p.idx) + "。" : "") +
      "</div>" +
      '<div class="gc-tut-launch-btns">' +
      (resume ? '<button type="button" class="primary" data-launch="resume">从上次进度继续（' + stepLabel(p.idx) + "）</button>" : "") +
      '<button type="button"' + (resume ? "" : ' class="primary"') + ' data-launch="restart">' + (resume || p.finished ? "重新开始" : "开始零基础黑屏引导") + "</button>" +
      '<button type="button" data-launch="page">本页速查卡（不遮屏）</button>' +
      '<button type="button" data-launch="close">关闭</button>' +
      "</div></div>";
    doc.body.appendChild(launcher);
    doc.addEventListener("keydown", launcherKey, true);
    launcher.addEventListener("click", (e) => {
      if (e.target === launcher) return closeLauncher();
      const b = e.target.closest("[data-launch]");
      if (!b) return;
      const a = b.getAttribute("data-launch");
      if (a === "resume") startTutorial({});
      else if (a === "restart") startTutorial({ restart: true });
      else if (a === "page") {
        closeLauncher();
        root.GuanChaoCoach && root.GuanChaoCoach.open("page");
      } else closeLauncher();
    });
  }
  function bind() {
    const btn = doc.getElementById("btnTutorial");
    btn && btn.addEventListener("click", () => openLauncher());
    doc.addEventListener("keydown", (e) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target) || rt.active) return;
      e.preventDefault();
      openLauncher();
    });
  }
  api.start = startTutorial;
  api.pause = pauseTutorial;
  api.openLauncher = openLauncher;
  api.isActive = () => rt.active;
  api.getProgress = () => (rt.progress ? sanitize(rt.progress) : loadProgress(storage()));
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", bind);
  else bind();
  return api;
});
