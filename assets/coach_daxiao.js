"use strict";
!(function () {
  const e = [
      {
        chapter: "ch1",
        chapterName: "总纲与盘口",
        target: "#topGateBadge",
        view: "viewChart",
        badge: "第 1/24 讲 · 大盘总阀门",
        mood: "calm",
        title: "先看潮汐再下水：上证 MA20 / MA10 仓位总闸门",
        body: "波段亏损多源于逆大盘重仓。上证收盘站稳 MA20 亮右侧绿灯（总仓上限 50%；MA20 和 MA10 今天在多少点，以页面按最新日线算出来的为准）；微破 MA20 但守住 MA10 亮黄灯防守（总仓上限 35%）；一旦收盘跌破 MA10 触发断路器收缩观望，收盘跌破近 20 日最低点则当天不开新仓。",
      },
      {
        chapter: "ch1",
        chapterName: "总纲与盘口",
        target: "#paneLeft",
        view: "viewChart",
        badge: "第 2/24 讲 · 57股全行业池",
        mood: "smile",
        title: "30 申万行业 57 股代表池与任意 A 股实时接入",
        body: "左栏完整覆盖 30 个申万一级行业与国产算力、信创办公等核心龙头，支持按「持仓 / 买点 / 观察 / 修复 / 陷阱」一键过滤；顶栏搜索框（电脑上按 / 键）输入代码或名称即可直达，池外的 6 位沪深北代码会先核对代码与名称再接入，对不上会拦下。",
      },
      {
        chapter: "ch1",
        chapterName: "总纲与盘口",
        target: "#orderBookBox",
        view: "viewChart",
        badge: "第 3/24 讲 · 五档与逐笔",
        mood: "calm",
        title: "五档委比委差、涨跌停笼子与内外盘逐笔",
        body: "右栏实时计算五档委比、委差与主板(±10%) / 双创(±20%) / 北交(±30%) / ST(±5%)涨跌停价；下方逐笔明细中红色 B↑ 代表主动吃卖盘外盘，绿色 S↓ 代表主动砸买盘内盘。",
      },
      {
        chapter: "ch1",
        chapterName: "总纲与盘口",
        target: "#resizerLeft",
        view: "viewChart",
        badge: "第 4/24 讲 · 双主题与工作台布局",
        mood: "smile",
        title: "典藏纸本 / 夜读墨本切换与全高分栏自由拖拽",
        body: "右上角可一键切换米白护眼「典藏纸本」与深色高对比「夜读墨本」；左右栏与底部提醒栏的三条分隔线均支持全高拖拽调节宽度高度（双击分隔线即可恢复黄金比例）。",
      },
      {
        chapter: "ch2",
        chapterName: "日线/分时点位",
        target: "#chartStage",
        view: "viewChart",
        badge: "第 5/24 讲 · 日K买卖点图层",
        mood: "smile",
        title: "日 K 线直接看四条实战线：低吸带、成本线、减仓带、割肉线",
        body: "开启图表上方「买卖点位」图层后，日 K 线直接画出青色低吸/补仓区间带、琥珀色 T1/T2 获利减仓压力带、蓝色持仓成本线与朱砂红破位割肉止损线（0.98×MA20），右侧胶囊自动避让不重叠。",
      },
      {
        chapter: "ch2",
        chapterName: "日线/分时点位",
        target: "#chartModeGroup",
        view: "viewChart",
        badge: "第 6/24 讲 · 实时分时点位盯盘",
        mood: "smile",
        title: "切到「实时分时」：盘中秒看现价距补仓、减仓、割肉还有多远",
        body: "盘中盯盘切至「实时分时」，系统会自动把你的持仓成本线、当日低吸补仓触发线、获利/反抽减仓线与破位割肉线同步画进分时图，并标注现价距各触发线的实时百分比，告别凭感觉追涨杀跌。",
      },
      {
        chapter: "ch2",
        chapterName: "日线/分时点位",
        target: "#gcChartActionBanner",
        view: "viewChart",
        badge: "第 7/24 讲 · 冲高回落防守战法",
        mood: "warn",
        title: "案例一：昨日冲高、今日单边回落怎么应对？",
        body: "前一天冲高、第二天整天回落，最容易让人当天补仓摊平或者慌着卖。默认的「波段」档不把这种单日形态当信号：只要收盘还在止损线上方，就属于持有等待区，不加也不减。切到「短线」档时才会给出反抽减仓位，那一档区间窄、动作多，只适合试仓。",
      },
      {
        chapter: "ch2",
        chapterName: "日线/分时点位",
        target: "#rUnifiedSwingPlanBox",
        view: "viewChart",
        badge: "第 8/24 讲 · 通道上沿分批止盈",
        mood: "smile",
        title: "案例二：通道中轨持仓如何分批落袋？",
        body: "上升或震荡箱体中（如持仓 300 股成本 26.29 元），涨至第一压力带 26.51~26.85 元先减 100 股（约 3 成）锁定差价，上攻大箱体上沿 27.14~27.57 元再减 100 股，留 100 股底仓沿 5 日线移动止盈；回踩 25.50~26.15 元企稳再接回。",
      },
      {
        chapter: "ch3",
        chapterName: "持仓与整手",
        target: "#viewPortfolio",
        view: "viewPortfolio",
        badge: "第 9/24 讲 · 独立持仓工作台",
        mood: "smile",
        title: "「我的持仓」独立成台：一眼看清每只持仓的加减仓作战卡",
        body: "观潮 v4.0 将持仓管理与风险排雷彻底拆分。在「我的持仓」页顶部直接展示每只持仓股的整手操作卡、浮动盈亏与距止损/止盈水位，点「日K点位」或「分时盯盘」一键跳回图表对应图层。",
      },
      {
        chapter: "ch3",
        chapterName: "持仓与整手",
        target: "#costBasisGroup",
        view: "viewPortfolio",
        badge: "第 10/24 讲 · 含费成本双口径",
        mood: "calm",
        title: "含费摊薄保本价 vs 移动加权买入均价 (MWA)",
        body: "高抛低吸做过 T 之后，高抛赚到的差价会摊薄剩余股份成本；而部分券商软件默认展示移动加权买入均价（只随买入变化）。工作台支持双口径随时切换，方便与你的券商交割单逐分对账。",
      },
      {
        chapter: "ch3",
        chapterName: "持仓与整手",
        target: "#portfolioTableBody",
        view: "viewPortfolio",
        badge: "第 11/24 讲 · 5元底佣与整手配比",
        mood: "warn",
        title: "A 股 100 股整手规则与「5元最低佣金」损耗控制",
        body: "A 股买入须按 100 股整数倍（科创板 200 股起），且未免五账户单笔不足 2 万元照收 5 元佣金。对 4~15 元中低价股，建仓/补仓按 300~500 股整手执行比 100 股碎单摩擦成本低得多；但触及止盈止损纪律时切勿因省 5 元佣金而惜售抗单。",
      },
      {
        chapter: "ch3",
        chapterName: "持仓与整手",
        target: "#btnSettleT1All",
        view: "viewPortfolio",
        badge: "第 12/24 讲 · T+1 锁仓与底仓做T",
        mood: "calm",
        title: "严守 T+1 交收约束：当日新补筹码次日方可卖出",
        body: "当日新买入的股数自动记入「锁仓股」，只有昨日及之前持有的「可卖老仓」能在盘中冲高或破位时卖出。老股民做日内差价时，务必保留至少一半老仓机动权，避免满仓补进后遇到下午跳水无法减仓。",
      },
      {
        chapter: "ch4",
        chapterName: "细分板块轮动",
        target: "#viewThemes",
        view: "viewThemes",
        badge: "第 13/24 讲 · 资金主线与陷阱",
        mood: "smile",
        title: "板块只看两张榜：钱在进的前五，和今天别碰的前三",
        body: "板块页不再有写死的分类表。上面一张榜是资金主线：主力净流入为正、板块在涨，按净流入排前五，每个板块列出封住涨停的龙头和炸过板的票。下面一张榜是陷阱：炸板率过四成、涨而主力净流出、60 日拥挤度超过 90%，命中任意一条就上榜，理由带数字。全部板块收在最下面可搜索的抽屉里。",
      },
      {
        chapter: "ch4",
        chapterName: "细分板块轮动",
        target: "#v340ThemeMatrixBox",
        view: "viewThemes",
        badge: "第 14/24 讲 · 国产替代波段铁律",
        mood: "calm",
        title: "硬科技国产替代（华为昇腾 / 国产GPU / 鸿蒙PC）怎么买不站岗？",
        body: "算力芯片（海光、寒武纪、中科曙光）与信创办公（金山办公、中国软件）题材弹性大，但绝不能在利好刷屏高开大涨日追进；耐心等题材分歧缩量回踩 20 日均线支撑带时低吸容量核心，胜率远高于追连板。",
      },
      {
        chapter: "ch4",
        chapterName: "细分板块轮动",
        target: "#v340ThemeMatrixBox",
        view: "viewThemes",
        badge: "第 15/24 讲 · 字辈题材去伪存真",
        mood: "warn",
        title: "「阳字辈 / 金字辈 / 东方系」玄学炒作：用波段与排雷筛真金",
        body: "缩量市常出现名字辨识度炒作。我们既不盲目跟风也不一刀切：凡被下发监管工作函、股东高位减持或亏损破位的纯炒名股（如日出东方、九阳股份）一律红灯拉黑；但带「阳/金」且有扎实盈利、回踩箱体下沿的龙头（太阳纸业、紫金矿业）照常按波段规则低吸。",
      },
      {
        chapter: "ch4",
        chapterName: "细分板块轮动",
        target: "#v340ThemeMatrixBox",
        view: "viewThemes",
        badge: "第 16/24 讲 · 红利与特高压压舱",
        mood: "smile",
        title: "震荡市攻守平衡：特高压出海 + 高股息红利低波底仓",
        body: "当题材股高位剧烈分化或外盘 VIX 超过 20 时，资金往往回流高股息央企（神华、长电、移动）与订单确定的特高压电网。底仓配稳健箱体股、机动仓做科技回踩，账户净值才不会大起大落。",
      },
      {
        chapter: "ch5",
        chapterName: "六维风险排雷",
        target: "#viewRisk",
        view: "viewRisk",
        badge: "第 17/24 讲 · 独立风险排雷中心",
        mood: "warn",
        title: "买前必过六道安检：独立「风险排雷」体检台",
        body: "排雷是买前安检，持仓是买后管理。全新独立的「风险排雷」工作台对任意标的逐项核查：监管立案/ST、盈利与PE泡沫、经营指引背离、解禁减持窗口、极端高乖离派发、微盘庄股流动性六大维度，给出 0~100 安全分。",
      },
      {
        chapter: "ch5",
        chapterName: "六维风险排雷",
        target: "#gcRiskStockCard",
        view: "viewRisk",
        badge: "第 18/24 讲 · 监管状态三分法",
        mood: "warn",
        title: "精准区分：已戴帽 ST vs 立案未结案非 ST vs 旧案已结案",
        body: "拒绝模糊传言：已戴帽 ST（如 ST天山，±5%涨跌幅）与退市红线股（*ST卓然）硬性禁入；立案调查未结案股（如嘉和美康、鼎智科技）虽未戴帽但处罚未落地，同样一票否决；处罚早已落地结案且经营正常者则不乱扣帽子。",
      },
      {
        chapter: "ch5",
        chapterName: "六维风险排雷",
        target: "#gcRiskStockCard",
        view: "viewRisk",
        badge: "第 19/24 讲 · 财报指引交叉验证",
        mood: "calm",
        title: "为什么技术图形走好也要看单季毛利指引与大额解禁？",
        body: "纯看 K 线容易掉进基本面减速陷阱。例如晶圆代工股技术面站上均线，但若四季度毛利率指引承压，系统会自动将其从「可买」降级为「黄灯观察」；遇到交通银行等大额限售解禁窗口则自动冻结新开仓。",
      },
      {
        chapter: "ch5",
        chapterName: "六维风险排雷",
        target: "#gcRiskScannerBox",
        view: "viewRisk",
        badge: "第 20/24 讲 · 短视频荐股四红线",
        mood: "warn",
        title: "远离直播间「尾盘偷袭 / 老师带单」杀猪盘",
        body: "日成交额低于 10 亿元且高换手的微盘股，极易被几千万资金在尾盘拉升画图、次日直播间喊单让散户接盘。坚守四条硬红线：不碰低流动性微盘、炸板率>30%不追涨停、不信保底带单群、买前必查正式公告。",
      },
      {
        chapter: "ch6",
        chapterName: "情绪与量化",
        target: "#viewMacroAuction",
        view: "viewMacroAuction",
        badge: "第 21/24 讲 · 唯一的盘面温度",
        mood: "calm",
        title: "盘面温度只有一个数，算法写在卡片上",
        body: "温度由两样实时数据合成：6 个宽基指数现在处在当天振幅的什么位置（占 60%），以及封板家数占封板加炸板的比例（占 40%）。75 分以上是过热，不开新仓；25 分以下是冰点，不在最低处卖。融资融券余额是上一个交易日的数，只带日期给你看，不进分数。哪一项没取到，卡片上就写“未核验”，顶栏的徽标和这里永远是同一个数。",
      },
      {
        chapter: "ch6",
        chapterName: "情绪与量化",
        target: "#viewMacroAuction",
        view: "viewMacroAuction",
        badge: "第 22/24 讲 · 四条传导链与集合竞价",
        mood: "calm",
        title: "外盘只给方向，竞价挂单 09:20 之后才算数",
        body: "四条链各管一件事：费城半导体和韩国芯片对应 A 股芯片与存储，纳斯达克 100 对应算力与光模块，离岸人民币对应沪深 300，VIX 决定单只股票最多买多少。每条链都拿国内板块的实时涨跌来核对，写明是“确认”还是“背离”，并点名不受影响的行业。集合竞价 09:15 到 09:20 可以撤单，这五分钟的高开不算数；09:20 之后撤不掉，页面会把 09:20 前后的挂单量对比写出来。",
      },
      {
        chapter: "ch6",
        chapterName: "情绪与量化",
        target: "#gcLabPick",
        view: "viewQuantLab",
        badge: "第 23/24 讲 · 量化四级闯关",
        mood: "smile",
        title: "量化不神秘：先在练习册上定分数线，再拿没见过的真题卷考它",
        body: "页面顶上是四级闯关：Lv.1 看懂单股十项白话体检 → Lv.2 点中文积木零代码拼因子 → Lv.3 过期末真题卷筛掉红灯 → Lv.4 丢进云端模拟盘静默跟跑。考试是这样考的：把历史日线按时间切成三段。前 N 天是平时练习册，只在这里定分数线；中间空 11 天撕掉不用，隔离防偷看答案（一笔信号要拿 5 天才出结果，不隔开就等于带着答案进考场）；最后 M 天是期末没见过的真题卷，分数线原样搬过去、一个数都不许改，这叫冻结大考。信号第二天开盘才买，当天买的第二天才能卖，每一笔来回扣 0.30% 费用。十项体检每一项都先写中文名（比如「20日箱体水位」），后面灰色小字才是它的英文代号（RSV20）。",
      },
      {
        chapter: "ch6",
        chapterName: "情绪与量化",
        target: "#gcLabLight",
        view: "viewQuantLab",
        badge: "第 24/24 讲 · 看懂那盏灯",
        mood: "warn",
        title: "试得越多，越要扣掉撞大运的水分；红灯就放弃，别救",
        body: "蒙一百次总能蒙对几次，所以每换一组条件、每试一个因子，页面都会记一次数：试得越多，就从成绩里扣掉越多「撞大运的水分」（学名降偏夏普 DSR），灯也就越难绿。绿灯 = 练习册上好、期末真题卷上也好，扣完 0.30% 费用还赚钱；黄灯 = 真题卷上的成绩缩水了，只观察；红灯 = 练习册满分、真题卷不及格，这是把过去背下来了，别用——哪怕历史胜率写着八成。绿灯也不等于明天会涨：把它丢进最下面的「云端静默模拟盘」，从今天起用每天真实的开盘价跟跑，看它在还没发生的行情里做得怎么样。公式、代号和开源出处都收在抽屉里，想核对数学的人再看。",
      },
    ],
    t = {
      viewChart: {
        badge: "本页速讲 · 行情图表台",
        mood: "smile",
        title: "如何在日 K 线与实时分时图上直接盯买卖、补仓、减仓与割肉位？",
        body: "1. 保持上方「买卖点位」按钮点亮：日K图直接显示低吸/补仓带（青色）、T1/T2或反抽减仓带（琥珀色）、持仓成本线（靛蓝）与破位割肉线（朱砂红）。\n2. 盘中切到「实时分时」：所有关键触发价会自动画进分时图并实时计算距现价百分比，触线即知该补还是该减。",
      },
      viewPortfolio: {
        badge: "本页速讲 · 我的持仓台",
        mood: "smile",
        title: "纯粹的持仓与整手调仓管家（与排雷彻底分离）",
        body: "顶部作战卡直接列出每只持仓的整手加仓点、分批减仓股数与硬止损位，点「分时盯盘」立即跳回分时图看线；下方账本支持手改股数成本、切换含费摊薄/MWA口径、模拟 T+1 撮合与云端自动同步。",
      },
      viewRisk: {
        badge: "本页速讲 · 独立风险排雷台",
        mood: "warn",
        title: "买前六维安检：把立案、亏损、高乖离、解禁与庄股拦在门外",
        body: "上方展示当前选中股票的六维排雷体检表与 0~100 安全评分；中部可按「红灯高危 / 黄灯警示 / 绿灯安全」筛选全池 57 股；底部提供证监会立案/ST台账与易混代码防敲错核验器。",
      },
      viewThemes: {
        badge: "本页速讲 · 板块资金主线与陷阱",
        mood: "smile",
        title: "先看主线前五，再看陷阱前三，最后才翻全部板块",
        body: "主线榜告诉你钱在往哪里去，并点出每个板块里封住的龙头；陷阱榜告诉你哪些板块今天不开新仓，每条理由都带数字。两张榜的数都是打开页面时实时取的，右上角写着快照时间和来源；取不到就写“未核验”。",
      },
      viewMacroAuction: {
        badge: "本页速讲 · 竞价实战台与盘面温度",
        mood: "calm",
        title: "从上到下四件事：时钟、温度、我的竞价盯盘、全市场脉搏",
        body: "最上面是北京时间和美东时间的时钟，写明现在是哪个竞价阶段。往下是全站唯一的盘面温度。再往下是你当前账本的持仓和自选的竞价读数，搜索框可以随时加一只。最下面是全市场的封板、炸板、昨天涨停的票今天的表现，以及四条外盘传导链。任何一项没取到数，就写“未核验”。",
      },
      viewNews: {
        badge: "本页速讲 · 快讯因果研判台",
        mood: "calm",
        title: "消息只是催化剂，波段位置决定能不能买",
        body: "7×24 实时电报会自动与个股波段状态交叉核验：只有「箱体下沿低吸就绪 + 实质利好」才标共振机会；高位高乖离或破位股出利好反而容易高开派发，系统会直接提示禁止追高。",
      },
      viewQuantLab: {
        badge: "本页速讲 · 量化因子四级闯关",
        mood: "smile",
        title: "① 选战法 → ② 看灯 → ③ 点命中的股票进图表定止损",
        body: "先点一个大白话战法；再看灯和灯旁边那句带数字的话；绿灯或黄灯时，点下面命中的股票进图表，按图上的底线设止损。命中名单写明了用的是哪一天的收盘价，不是实时盘面时会直接告诉你。",
      },
      viewScreener: {
        badge: "本页速讲 · 观察池扫描矩阵",
        mood: "smile",
        title: "跨 30 申万行业一表比价与波段优先级排序",
        body: "支持按 30 个申万一级行业过滤，或按质量分、RSI14 黄金回踩区(42~62)、低乖离率、股息率排序，点击任意一行直接切回 K 线与分时买卖点图层。",
      },
      viewBacktest: {
        badge: "本页速讲 · 样本外冻结回测",
        mood: "calm",
        title: "扣双边 0.30% 摩擦与 T+1 限制后的真实净值对比",
        body: "直观对比右侧回踩波段（Rule A）与左侧抄底空头（旧版 B · 下跌硬接）、高位追涨脉冲（Rule C）的净值分野，点击下方历史交割记录可在 K 线图上回放当时的进出场锚点。",
      },
      viewStress: {
        badge: "本页速讲 · 大盘压力推演与风控日历",
        mood: "warn",
        title: "提前沙盘推演极端涨跌下的仓位应对",
        body: "拖动压力滑块模拟上证大跌或突破近 20 日高点时全池门控与持仓风控线的联动变化，并结合 12 月重要会议与解禁日历提前做好预案。",
      },
    },
    o = {
      actionlines: {
        badge: "图表精讲 · 日线与分时四条实战线",
        mood: "smile",
        title: "低吸补仓带、持仓成本线、T1/T2减仓线与破位割肉线怎么算？",
        body: "横幅右侧可切两档。默认「波段」：止损距离取 2.2 倍 ATR14（日均波幅），夹在 MA20 下方 5.5%~9% 之间，持仓时不低于成本下方 7%，只看收盘价；买入区是 MA20 − 0.8×ATR 到 MA20 + 0.5×ATR；第一减仓位是成本（未持仓按 MA20）上方 8% 与 1.5 倍止损距离里较大的那个，卖一半，其余收盘跌破 MA10 再走。止损线和第一减仓位之间是持有等待区。「短线」是 v4.0 的口径：买入带 MA20 − 0.45×ATR 到 + 0.30×ATR，减仓带取近 20 日实体上沿，止损 0.98×MA20，区间窄、触发频繁。日线与分时共用同一套点位。",
      },
      rollover: {
        badge: "波段战法 · 冲高回落防守",
        mood: "warn",
        title: "前日冲高、次日全天单边下跌稳在下沿，为何禁盲补？",
        body: "冲高次日全天无反弹单边下跌，说明短线获利盘与前高解套盘集中涌出。此时虽暂守下沿，但空头惯性未消：第一天先观察不补仓；若次日缩量反抽至大阴线半分位滞涨，先减 3~4 成降低仓位成本；只有重新放量收阳站回 5 日线才确认洗盘结束，若放量跌破 0.98×MA20 则果断止损。",
      },
      trimlots: {
        badge: "仓位纪律 · 分批止盈与成数",
        mood: "smile",
        title: "为什么涨到压力带要减仓 3~4 成而不是一次性清仓或死拿？",
        body: "震荡市坐过山车最伤心态。涨到第一压力带先按 100 股整手减掉约 3 成（300 股减 100 股），既锁定了确定性差价、把底仓保本线大幅往下移，又保留了 2/3 仓位防止真突破踏空。",
      },
      sectors24: {
        badge: "板块战法 · 行业 × 概念 × 风格",
        mood: "smile",
        title: "如何像用同花顺/东方财富一样做「板块共振 + 个股低吸」？",
        body: "单看个股容易逆风，单追热门板块容易接最后一棒。两步法：① 在「板块题材」热力墙找到整体未破位、有催化的细分行业或概念（如特高压、国产GPU、信创办公）；② 只买板块内部处于「低吸窗口」或刚回踩 MA20 的绩优核心，避开板块内乖离超 18% 的连板妖股。",
      },
      risk6d: {
        badge: "排雷体系 · 六维买前安检",
        mood: "warn",
        title: "独立「风险排雷」六大维度分别防什么雷？",
        body: "① 监管红线防 ST 退市与未结案立案调查；② 盈利估值防亏损股与百倍市盈率杀估值；③ 经营指引防季报毛利率下滑背离；④ 解禁冲击防限售股集中砸盘；⑤ 乖离派发防高位击鼓传花；⑥ 流动性红线防日成交不足 10 亿的短视频杀猪盘庄股。",
      },
      sentiment: {
        badge: "情绪指标 · 中美官方透明口径",
        mood: "calm",
        title: "情绪指标如何做反向择时参考？",
        body: "情绪是反向温度计而非追涨信号：当 A 股四维合成情绪 >75 或美股 CNN 贪婪 >75、Cboe 股票期权 PCR <0.55 时，代表散户极度亢奋，波段上沿应果断减仓；当 CNN 恐慌 <28、AAII 看空 >45% 且 A 股成交缩量企稳时，往往对应高质量左侧/右侧低吸窗口。",
      },
      knn: {
        badge: "量化实战 · K-NN 历史相似形态",
        mood: "smile",
        title: "历史相似 K 线捕捉是怎么避开「未来函数」的？",
        body: "引擎只允许检索距今至少 11 个交易日之前的历史截断面（11日禁运期），按箱体分位 RSV20、乖离率、RSI14、效率比 ER20 与资金流 CMF20 计算标准化距离，并强制按次日成交、T+1 锁仓和扣除 0.30% 印花税佣金滑点统计真实净收益。",
      },
      overfit: {
        badge: "量化防坑 · 三道防过拟合信号灯",
        mood: "warn",
        title: "为什么条件凑得越多，回测胜率越高反而越危险？",
        body: "如果给策略硬凑 6~7 个精确阈值，筛出来只有寥寥几次历史样本，回测 90% 胜率纯属巧合（过拟合）。观潮用 Kish 有效独立样本量(≥20)、前60%/后40%样本外衰减检验和 Bailey 降偏夏普率(DSR)三盏灯帮你把关，亮红灯的因子组合绝不实盘采用。",
      },
      crosshair: {
        badge: "图表精讲 · 十字光标与筹码峰",
        mood: "smile",
        title: "四轴十字光标与右侧 CYQ 筹码峰怎么配合看支撑压力？",
        body: "滑动光标时右侧筹码峰同步回放：现价下方红条为获利盘，上方蓝条为套牢盘，黄线为平均持仓成本。回踩至下方密集筹码峰且获利盘维持 55% 以上代表承接扎实；上方套牢峰过厚处即为波段减仓压力位。",
      },
      jin10: {
        badge: "快讯联动 · 电报因果过滤",
        mood: "calm",
        title: "为什么快讯必须过一道波段位置过滤？",
        body: "散户常因看到利好电报就追进高位股被套。观潮把每条电报与标的波段位置绑定：处于箱体下沿支撑区的利好才是低风险点火；处于高乖离或空头破位区的利好一律提示逢高观望不追涨。",
      },
      falsepos: {
        badge: "门控进阶 · 假买点与漏判辨析",
        mood: "warn",
        title: "识别长上影假突破（I类错误）与周期拐点漏判（II类错误）",
        body: "• 假买点防范：盘中冲高回落留长上影（上影占振幅 >52%）即便勉强收红，质量分也会自动扣减警示抛压。\n• 周期拐点辨析：如生猪养殖龙头在周期底部因过去四季累计 PE 为负会被盈利门拦截，实盘须结合单季现金流拐点单独观察。",
      },
      wbottom: {
        badge: "大盘结构 · 关键支撑与阻力",
        mood: "calm",
        title: "上证关键位怎么来：近 20 / 60 日高低点与 MA20",
        body: "指数图上的支撑与阻力不再写死点位，而是每天按真实日线重新计算：近 20 日与近 60 日的最高、最低点，加上 MA20。收盘在 MA20 上方且没有跌破近 20 日低点，环境允许按计划持仓；收盘跌破近 20 日低点，当天不开新仓。这些价位只描述已经发生的走势，不代表之后一定守得住或一定突破。",
      },
      rules: {
        badge: "核心对比 · 箱体低吸 vs 抄空头 vs 追高位",
        mood: "warn",
        title: "全站统一只做一种钱：中期走稳后的箱体下沿低吸",
        body: "回测证实：只做均线走稳后的箱体回踩低吸（Rule A +3.74%，超额跑赢上证 15.58%），严格避开均线空头排列下的急跌抢反弹（旧版 B · 下跌硬接 -23.22%）以及乖离率超 20% 的高位接力（Rule C -25.61%）。",
      },
      bias20: {
        badge: "指标精讲 · Bias20 乖离率",
        mood: "calm",
        title: "20 日乖离率 Bias20 = (现价 / MA20 - 1) × 100%",
        body: "衡量现价偏离 20 日均线成本的橡皮筋张力。低吸区通常在 Bias20 -2%~+3% 之间；超过 +8.5% 进入波段减仓带；超过 +20% 橡皮筋紧绷随时回弹，严禁开新仓。",
      },
      orderbook: {
        badge: "盘口精讲 · 委比委差与挂单陷阱",
        mood: "calm",
        title: "委比正负怎么看？小心主力托单撤单诱多",
        body: "委比 = (五档委买 - 五档委卖) / 总和。低位回踩时委买厚实且外盘(B↑)持续主动吃单是真承接；高位滞涨时买一挂巨单托盘却不断有大笔绿单(S↓)砸出，往往是掩护派发。",
      },
      vwap: {
        badge: "分时核心 · VWAP 当日成交均价线",
        mood: "smile",
        title: "实时分时图里的琥珀黄线（均价线）为什么是日内强弱分水岭？",
        body: "分时均价线 = 当日累计成交额 / 累计成交量，代表今天所有买进资金的平均成本。日内补仓或开仓应等股价放量站稳均价线上方；若全天被均价线压制在下方运行（如单边阴跌日），尾盘前切勿抢跑补仓。",
      },
      rsi: {
        badge: "指标精讲 · Wilder 标准 RSI14",
        mood: "calm",
        title: "Wilder RSI(6,12,14,24) 黄金回踩击球区：42 ~ 62",
        body: "采用与同花顺/东方财富一致的 Wilder 指数平滑口径。上升趋势中的健康缩量洗盘，RSI14 往往回落到 42~58 企稳再勾头向上；RSI14 >75 代表短线过热宜分批减仓。",
      },
      lotfee: {
        badge: "交易成本 · 费率与保本价精算",
        mood: "calm",
        title: "买进卖出到底扣哪些税费？保本价怎么算出来的？",
        body: "A股卖出单边征收 0.05%（万五）印花税，买卖双边收券商佣金（默认万2.5，未免五最低 5 元），沪市另收十万分之一过户费。持仓表中的「保本价」已将双边全部税费算入，高于保本价卖出即确保净赚。",
      },
    },
    DOCK_TOAST_MS = 3e3,
    a = { open: !1, orbHidden: !1, mode: "tour", chapter: "all", stepIdx: 0, dictKey: "actionlines", voiceOn: !1, speaking: !1 };
  try {
    "1" === localStorage.getItem("guanchao_orb_hidden")
      ? ((a.orbHidden = !0), (a.open = !1))
      : "1" === localStorage.getItem("guanchao_coach_open") && (a.open = !0);
  } catch (e) {}
  /* V10.3：手机（≤860px）上讲堂没有「悬浮球」这一态 —— 收起时一律贴右缘成书签，点一下才展开。
     圆球在窄屏上会压住「风险预算」这类靠右的数字；这里只改显示，不改用户存下来的桌面偏好。 */
  const NARROW_MQ = "(max-width:860px)";
  function narrow() {
    try {
      return "undefined" != typeof window && "function" == typeof window.matchMedia && !!window.matchMedia(NARROW_MQ).matches;
    } catch (e) {
      return !1;
    }
  }
  function docked() {
    return a.orbHidden || (!a.open && narrow());
  }
  function i() {
    if ("all" === a.chapter) return e;
    const t = e.filter((e) => e.chapter === a.chapter);
    return t.length ? t : e;
  }
  function n() {
    document.querySelectorAll(".coach-spotlight").forEach((e) => e.classList.remove("coach-spotlight"));
  }
  function c(e, t) {
    if (a.voiceOn && "speechSynthesis" in window)
      try {
        window.speechSynthesis.cancel();
        const o = new SpeechSynthesisUtterance(`${e}。${String(t || "").replace(/\n/g, " ")}`);
        ((o.lang = "zh-CN"),
          (o.rate = 1.04),
          (o.onstart = () => {
            ((a.speaking = !0), r());
          }),
          (o.onend = () => {
            ((a.speaking = !1), r());
          }),
          (o.onerror = () => {
            ((a.speaking = !1), r());
          }),
          window.speechSynthesis.speak(o));
      } catch (e) {}
  }
  function d() {
    a.speaking = !1;
    try {
      "speechSynthesis" in window && window.speechSynthesis.cancel();
    } catch (e) {}
    r();
  }
  function r() {
    const e = document.getElementById("coachWave");
    e && e.classList.toggle("on", a.speaking);
  }
  function l() {
    const n = window.LanShuApp;
    if ("tour" === a.mode) {
      const t = i();
      return t[Math.max(0, Math.min(t.length - 1, a.stepIdx))] || e[0];
    }
    if ("page" === a.mode) {
      const e = (n && n.getState && n.getState().activeView) || "viewChart";
      return t[e] || t.viewChart;
    }
    return "dict" === a.mode
      ? o[a.dictKey] || o.actionlines
      : (function () {
          const e = window.LanShuApp,
            t = window.SwingQuantEngine;
          if (!e) return o.actionlines;
          const a = e.getSim(),
            i = e.getState(),
            n = (a && a.stocks && a.stocks.find((e) => e.code === i.selectedStock)) || (a && a.stocks && a.stocks[0]);
          if (!n) return o.actionlines;
          if (t && window.GuanChaoKernel) {
            const e = i.data || window.RAW_DATASET || {},
              o = (e.stock_bars && e.stock_bars[n.code]) || [],
              a = (i.holdings || []).find((e) => e.code === n.code) || null,
              d = window.GuanChaoKernel.planFor(n, a),
              r = window.GuanChaoKernel.riskFor(n),
              l = "danger" === d.badgeTone || "warn" === d.badgeTone ? "warn" : "smile",
              s = r ? ` 排雷：${r.levelLabel}。` : "";
            if (d.unverified) return { badge: `诊股 · ${n.name}(${n.code})`, mood: "warn", title: "日线未就绪 · 价位未核验", body: d.actionHeadline + s };
            return {
              badge: `统一箱体诊股 · ${n.name}(${n.code})`,
              mood: l,
              title: `${d.stateLabel} · 现价 ¥${d.px.toFixed(2)} (${d.ret1 >= 0 ? "+" : ""}${d.ret1.toFixed(2)}%)`,
              body: [d.actionHeadline, d.entryAllowed && d.addRuleText, d.trimRuleText, d.stopRuleText].filter(Boolean).join("\n• ") + s,
            };
          }
          return o.actionlines;
        })();
  }
  function s() {
    try {
      (localStorage.setItem("guanchao_orb_hidden", a.orbHidden ? "1" : "0"),
        localStorage.setItem("guanchao_coach_open", a.open ? "1" : "0"));
    } catch (e) {}
  }
  function m(e, t) {
    const o = document.getElementById("btnCoachToggle"),
      r = document.getElementById("coachOrbWrap"),
      s = document.getElementById("coachCard");
    if (!o || !s || !r) return;
    if (
      (o.classList.toggle("coach-on", a.open),
      (o.innerHTML = `<span class="coach-dot ${a.open ? "on" : ""}"></span>${a.open ? "讲堂: 开" : docked() ? "拉出讲堂" : "观潮讲堂"}`),
      docked())
    )
      return (r.style.setProperty("display", "none", "important"), s.classList.remove("open"), dockTab(!0), n(), void d());
    if (!a.open) return ((r.style.display = "inline-flex"), s.classList.remove("open"), dockTab(!1), n(), void d());
    (r.style.setProperty("display", "none", "important"), s.classList.add("open"), dockTab(!1));
    const m = l(),
      h = document.getElementById("coachAvatarSlot");
    h &&
      (h.innerHTML = (function (e) {
        const t = "warn" === e ? "var(--cinnabar)" : "smile" === e ? "var(--celadon)" : "var(--ochre)",
          o = "undefined" != typeof window && window.GUANCHAO_ART && window.GUANCHAO_ART.mentor ? window.GUANCHAO_ART.mentor : "";
        return o
          ? `<img src="${o}" alt="观潮讲堂导师" class="gc-mentor-img" style="border-color:${t};">`
          : `<div class="gc-mentor-fallback" style="border-color:${t};">潮</div>`;
      })(m.mood));
    const g = document.getElementById("coachBadge");
    g && (g.textContent = m.badge);
    const b = document.getElementById("coachTitle");
    b && (b.textContent = m.title);
    const p = document.getElementById("coachBody");
    (p && (p.textContent = m.body),
      document.querySelectorAll("#coachModeTabs button").forEach((e) => {
        e.classList.toggle("active", e.getAttribute("data-cm") === a.mode);
      }));
    const w = document.getElementById("coachChapterPills"),
      u = document.getElementById("coachTourNav"),
      v = document.getElementById("coachDictChips");
    if (
      (w && (w.style.display = "tour" === a.mode ? "flex" : "none"),
      u && (u.style.display = "tour" === a.mode ? "flex" : "none"),
      v && (v.style.display = "dict" === a.mode ? "flex" : "none"),
      "tour" === a.mode)
    ) {
      const e = i();
      a.stepIdx = Math.max(0, Math.min(e.length - 1, a.stepIdx));
      const o = document.getElementById("coachStepIndicator");
      (o && (o.textContent = `${a.stepIdx + 1} / ${e.length}`),
        document.querySelectorAll("#coachChapterPills button").forEach((e) => {
          e.classList.toggle("active", e.getAttribute("data-chap") === a.chapter);
        }),
        t && m.view && window.LanShuApp && window.LanShuApp.getState().activeView !== m.view && window.LanShuApp.switchView(m.view),
        (function (e) {
          if ((n(), !a.open || !e)) return;
          const sh = window.GuanChaoShell;
          const t = sh && sh.resolveTarget ? sh.resolveTarget(e) : document.querySelector(e);
          t && t.classList.add("coach-spotlight");
        })(m.target));
    } else
      "dict" === a.mode
        ? (document.querySelectorAll("#coachDictChips button").forEach((e) => {
            e.classList.toggle("active", e.getAttribute("data-dk") === a.dictKey);
          }),
          n())
        : n();
    const y = document.getElementById("btnCoachVoice");
    (y && (y.classList.toggle("on", a.voiceOn), (y.textContent = a.voiceOn ? "🔊 朗读中" : "🔈 朗读")),
      e && a.voiceOn && c(m.title, m.body));
  }
  function h(e) {
    ((a.orbHidden = !1), (a.open = !0), e && (a.mode = e), s(), m(!0, !1));
  }
  function g() {
    ((a.open = !1), (a.orbHidden = !1), s(), m(!1, !1));
  }
  function b() {
    const e = a.orbHidden;
    ((a.open = !1), (a.orbHidden = !0), s(), m(!1, !1), e || narrow() || dockToast());
  }
  /* 三态之三：右缘 6px×48px 书签条。悬浮球收起后停靠在这里，点击拉出。 */
  function dockTab(e) {
    let t = document.getElementById("coachDockTab");
    if (!t) {
      if (!e || !document.body || !document.createElement) return;
      ((t = document.createElement("button")),
        (t.type = "button"),
        (t.id = "coachDockTab"),
        (t.className = "gc-dock-tab"),
        t.setAttribute("aria-label", "拉出观潮讲堂"),
        (t.title = "拉出观潮讲堂（快捷键 ?）"),
        (t.innerHTML = "<span>讲堂</span>"),
        t.addEventListener("click", () => {
          (hideDockToast(), h("page"));
        }),
        document.body.appendChild(t));
    }
    t.classList.toggle("on", !!e);
  }
  let dockToastTimer = 0;
  function hideDockToast() {
    clearTimeout(dockToastTimer);
    const e = document.getElementById("coachDockToast");
    e && e.classList.remove("on");
  }
  function dockToast() {
    if (!document.body || !document.createElement) return;
    let e = document.getElementById("coachDockToast");
    (e ||
      ((e = document.createElement("div")),
      (e.id = "coachDockToast"),
      (e.className = "gc-dock-toast"),
      e.setAttribute("role", "status"),
      (e.innerHTML = '讲堂已停靠至屏幕右缘 · <button type="button" id="btnCoachDockUndo">撤销</button>'),
      document.body.appendChild(e),
      e.querySelector("button").addEventListener("click", () => {
        (hideDockToast(), g());
      })),
      e.classList.add("on"),
      clearTimeout(dockToastTimer),
      (dockToastTimer = setTimeout(hideDockToast, DOCK_TOAST_MS)));
  }
  function p() {
    try {
      const e = "undefined" != typeof window && "function" == typeof window.matchMedia ? window.matchMedia(NARROW_MQ) : null;
      e && (e.addEventListener ? e.addEventListener("change", () => m(!1, !1)) : e.addListener && e.addListener(() => m(!1, !1)));
    } catch (e) {}
    (!(function () {
      const e = document.getElementById("btnCoachToggle");
      e &&
        e.addEventListener("click", () => {
          docked() ? h("page") : a.open ? g() : h();
        });
      const t = document.getElementById("coachFab");
      t &&
        t.addEventListener("click", (e) => {
          e.target.closest("#btnDismissOrb") || h();
        });
      const o = document.getElementById("btnDismissOrb");
      o &&
        o.addEventListener("click", (e) => {
          (e.preventDefault(), e.stopPropagation(), b());
        });
      const n = document.getElementById("btnCoachClose");
      n && n.addEventListener("click", () => g());
      const r = document.getElementById("btnCoachHideOrb");
      (r && r.addEventListener("click", () => b()),
        document.addEventListener("keydown", (e) => {
          "Escape" === e.key && a.open && g();
        }));
      const s = document.getElementById("btnCoachVoice");
      s &&
        s.addEventListener("click", () => {
          if (((a.voiceOn = !a.voiceOn), a.voiceOn)) {
            const e = l();
            c(e.title, e.body);
          } else d();
          m(!1, !1);
        });
      const p = document.getElementById("coachModeTabs");
      p &&
        p.addEventListener("click", (e) => {
          const t = e.target.closest("[data-cm]");
          t && ((a.mode = t.getAttribute("data-cm")), m(!0, !1));
        });
      const w = document.getElementById("coachChapterPills");
      w &&
        w.addEventListener("click", (e) => {
          const t = e.target.closest("[data-chap]");
          t && ((a.chapter = t.getAttribute("data-chap")), (a.stepIdx = 0), m(!0, !0));
        });
      const u = document.getElementById("btnCoachPrev");
      u &&
        u.addEventListener("click", () => {
          const e = i();
          ((a.stepIdx = (a.stepIdx - 1 + e.length) % e.length), m(!0, !0));
        });
      const v = document.getElementById("btnCoachNext");
      v &&
        v.addEventListener("click", () => {
          const e = i();
          ((a.stepIdx = (a.stepIdx + 1) % e.length), m(!0, !0));
        });
      const y = document.getElementById("coachDictChips");
      (y &&
        y.addEventListener("click", (e) => {
          const t = e.target.closest("[data-dk]");
          t && ((a.dictKey = t.getAttribute("data-dk")), m(!0, !1));
        }),
        window.LanShuApp &&
          window.LanShuApp.onStockSelect &&
          window.LanShuApp.onStockSelect(() => {
            a.open && "stock" === a.mode && m(!0, !1);
          }));
    })(),
      m(!1, !1));
  }
  ((window.GuanChaoCoach = {
    VERSION: "4.1.0",
    TOUR_STEPS: e,
    GLOSSARY: o,
    PAGE_GUIDES: t,
    getState: () => a,
    open: h,
    collapseToOrb: g,
    dismissOrbCompletely: b,
    dockToEdge: b,
    DOCK_TOAST_MS: DOCK_TOAST_MS,
    dockState: () => (a.open ? "expanded" : docked() ? "docked" : "orb"),
    refreshPageContext: () => {
      a.open && "page" === a.mode && m(!1, !1);
    },
  }),
    "loading" === document.readyState ? document.addEventListener("DOMContentLoaded", p) : p());
})();
