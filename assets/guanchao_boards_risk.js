!(function (e) {
  "use strict";
  var o = (typeof window !== "undefined" ? window : globalThis).SwingQuantEngine;
  if (o) {
    var K = (typeof window !== "undefined" ? window : globalThis).GuanChaoKernel,
      a = [
        {
          id: "ind_semi",
          category: "industry",
          catLabel: "细分行业",
          name: "半导体与集成电路（设计 / 设备 / 晶圆代工）",
          tag: "东财行业·电子核心",
          catalyst: "国产AI算力芯片、DDR5内存互连芯片与刻蚀/薄膜沉积设备景气共振，需区分设计端高增长与晶圆代工毛利指引分化",
          swingRule: "高弹性科创芯片股波动大：严禁在 Bias20>15% 脉冲日追高，仅在回踩 MA20 支撑区缩量收阳时分批低吸。",
          sourceLabel: "东方财富行业分类 / 科创板公告",
          sourceUrl: "https://quote.eastmoney.com/center/",
          members: [
            { code: "688041", role: "CPU+深算DCU双核心算力芯片" },
            { code: "688256", role: "云端AI训推芯片龙头" },
            { code: "688008", role: "DDR5/PCIe互连芯片龙头" },
            { code: "002371", role: "刻蚀/PVD/CVD半导体设备平台龙头" },
            { code: "688981", role: "本土晶圆代工底座(留意Q4毛利指引)" },
            { code: "688498", role: "高速光芯片细分标的" },
          ],
        },
        {
          id: "ind_xinchuang",
          category: "industry",
          catLabel: "细分行业",
          name: "软件开发与IT国产化（办公 / 操作系统 / 密码安全）",
          tag: "东财行业·计算机",
          catalyst: "党政与央国企桌面操作系统、办公套件及商密改造加速落地，政企订阅现金流龙头优于纯游资题材小票",
          swingRule: "优先选机构底仓扎实、回踩20日线低乖离的软件龙头；回避短期换手超30%、连续涨停的高乖离情绪票。",
          sourceLabel: "同花顺行业·软件开发与计算机设备",
          sourceUrl: "https://q.10jqka.com.cn/thshy/",
          members: [
            { code: "688111", role: "国产办公软件与政企WPS 365龙头" },
            { code: "600536", role: "银河麒麟桌面与服务器OS核心" },
            { code: "603019", role: "高端智算服务器与液冷基础设施" },
            { code: "603232", role: "PKI商密安全(超高乖离防回撤)" },
            { code: "002261", role: "国产算力整机合作商(高位巨震回避)" },
          ],
        },
        {
          id: "ind_power_grid",
          category: "industry",
          catLabel: "细分行业",
          name: "电网设备与新能源光储（特高压 / 锂电 / 逆变器）",
          tag: "东财行业·电力设备",
          catalyst: "国家电网特高压柔直招标提速 + 亚非拉光储逆变器出海回暖 + 动力与储能电池头部排产企稳",
          swingRule: "特高压与电池龙头箱体特征清晰：下沿靠近 MA20 低吸，触及箱体上沿压力位分批止盈 3 成锁利。",
          sourceLabel: "同花顺行业·电网设备与电池",
          sourceUrl: "https://q.10jqka.com.cn/thshy/",
          members: [
            { code: "000400", role: "【持仓】特高压换流阀与智能变配电核心" },
            { code: "300750", role: "全球动力与储能电池龙头" },
            { code: "300274", role: "全球光伏逆变器与大储系统龙头" },
          ],
        },
        {
          id: "ind_comm_optical",
          category: "industry",
          catLabel: "细分行业",
          name: "通信运营与高速光模块（800G/1.6T光通信 / 电信央企）",
          tag: "东财行业·通信",
          catalyst: "北美与国内智算中心 800G/1.6T 光模块需求叠加运营商高分红稳健现金流，攻守两端分化明显",
          swingRule: "运营商适合回踩均线做稳健波段底仓；光模块受海外算力资本开支传导强，破位中期均线时不接急跌。",
          sourceLabel: "东方财富行业·通信设备与服务",
          sourceUrl: "https://data.eastmoney.com/bkzj/hy.html",
          members: [
            { code: "600941", role: "电信运营商高股息现金牛龙头" },
            { code: "300308", role: "800G/1.6T高速光模块全球龙头" },
            { code: "688498", role: "25G/50G/100G激光器光芯片" },
          ],
        },
        {
          id: "ind_pharma_med",
          category: "industry",
          catLabel: "细分行业",
          name: "医疗器械与创新药研发（高端设备 / 创新药 / CXO）",
          tag: "东财行业·医药生物",
          catalyst: "院内医疗设备招投标修复 + 国产创新药海外授权(BD)常态化 + 全球医药外包订单企稳核验",
          swingRule: "医药龙头多走慢波段通道：沿 MA20>MA50 多头排列回踩低吸，前序老仓守好 0.98×MA20 移动止损。",
          sourceLabel: "同花顺行业·医疗器械与化学制药",
          sourceUrl: "https://q.10jqka.com.cn/thshy/",
          members: [
            { code: "300760", role: "生命信息、IVD与医学影像器械龙头" },
            { code: "600276", role: "肿瘤与代谢创新药研发龙头" },
            { code: "603259", role: "全球CRDMO医药研发生产外包龙头" },
          ],
        },
        {
          id: "ind_auto_mfg",
          category: "industry",
          catLabel: "细分行业",
          name: "汽车整车与高端装备智造（智驾整车 / 工控 / 工程机械）",
          tag: "东财行业·汽车与机械",
          catalyst: "新能源车以旧换新与海外建厂放量 + 工业自动化订单底部复苏 + 工程机械新兴市场出口增长",
          swingRule: "制造业龙头看景气拐点与均线斜率：在 MA50 走平上翘且回踩 MA20 缩量时建仓，冲高偏离超 8% 不追。",
          sourceLabel: "同花顺行业·汽车与通用设备",
          sourceUrl: "https://q.10jqka.com.cn/thshy/",
          members: [
            { code: "002594", role: "新能源整车与智驾垂直一体化龙头" },
            { code: "300124", role: "伺服变频工控与工业机器人龙头" },
            { code: "600031", role: "工程机械全球化出海龙头" },
            { code: "600660", role: "全球汽车玻璃高毛利隐形冠军" },
            { code: "002050", role: "新能源车热管理与仿生执行器核心" },
          ],
        },
        {
          id: "ind_consumer",
          category: "industry",
          catLabel: "细分行业",
          name: "白酒家电与品质大消费（高端白酒 / 白电 / 国货美妆 / 文旅）",
          tag: "东财行业·消费核心",
          catalyst: "扩内需促消费政策预期 + 家电以旧换新补贴延续 + 高股息消费白马估值处于近五年中低分位",
          swingRule: "消费白马爆发力温和但胜率稳：适合在箱体下沿缩量企稳时潜伏，反弹至箱体上沿即兑现波段差价。",
          sourceLabel: "东方财富行业·食品饮料与家电",
          sourceUrl: "https://data.eastmoney.com/bkzj/hy.html",
          members: [
            { code: "600519", role: "高端酱香白酒价值锚" },
            { code: "000858", role: "浓香白酒高股息龙头" },
            { code: "000333", role: "全球白电与暖通楼宇龙头" },
            { code: "600887", role: "乳制品现金流分红白马" },
            { code: "603605", role: "国货护肤美妆大单品龙头" },
            { code: "601888", role: "离岛与口岸免税渠道龙头" },
            { code: "600398", role: "高分红大众服饰龙头" },
            { code: "600754", role: "连锁酒店商旅复苏标的" },
          ],
        },
        {
          id: "ind_finance",
          category: "industry",
          catLabel: "细分行业",
          name: "银行保险与互联网券商（零售银行 / 寿险 / 证券Beta）",
          tag: "东财行业·大金融",
          catalyst: "险资与互换便利(SFISF)长期资金入市托底红利银行，两市成交突破2万亿时互联网券商弹性显著",
          swingRule: "银行险企做慢牛通道守线（注意避开大额解禁冻结期如交通银行）；券商看两市量能共振，缩量阴跌期不抢跑。",
          sourceLabel: "东方财富行业·银行与非银金融",
          sourceUrl: "https://data.eastmoney.com/bkzj/hy.html",
          members: [
            { code: "600036", role: "零售与财富管理股份行标杆" },
            { code: "601318", role: "综合寿险与科技金融权重核心" },
            { code: "300059", role: "互联网券商与基金代销高Beta风向标" },
            { code: "600030", role: "综合投行与机构业务券商龙头" },
            { code: "601328", role: "国有大行高股息(留意定增解禁期)" },
          ],
        },
        {
          id: "ind_energy_metal",
          category: "industry",
          catLabel: "细分行业",
          name: "煤炭石油与资源有色（长协煤 / 油气央企 / 铜金稀土 / 钢铁）",
          tag: "东财行业·周期资源",
          catalyst: "冬季供暖耗煤旺季 + 全球央行购金与铜矿供给刚性 + 稀土配额管控与煤化工低成本优势",
          swingRule: "资源股受大宗商品期货与红利资金双轮驱动：回踩 MA20 且商品价格未破位时低吸，急拉远离均线时减仓。",
          sourceLabel: "同花顺行业·煤炭油气与有色金属",
          sourceUrl: "https://q.10jqka.com.cn/thshy/",
          members: [
            { code: "601088", role: "煤电运一体化高股息总龙头" },
            { code: "601857", role: "油气勘探与高分红能源巨头" },
            { code: "601899", role: "全球铜金矿产成长型资源龙头" },
            { code: "600111", role: "轻稀土资源与永磁原料龙头" },
            { code: "600989", role: "煤制烯烃成本领先化工龙头" },
            { code: "600019", role: "精品板材高股息破净修复钢铁龙头" },
          ],
        },
        {
          id: "ind_infra_utility",
          category: "industry",
          catLabel: "细分行业",
          name: "水电航运与基建装饰链（大水电 / 集运 / 建筑公装 / 建材）",
          tag: "东财行业·公用与基建",
          catalyst: "化债落地改善地方公装与基建回款预期 + 大水电稳健现金流防御 + 集运长协运价博弈",
          swingRule: "基建公装股脉冲后极易单边回吐（如金螳螂冲高回落）：严守“回踩下沿企稳才买、冲高不追、反抽无量先减3成”。",
          sourceLabel: "东方财富行业·公用事业与建筑装饰",
          sourceUrl: "https://data.eastmoney.com/bkzj/hy.html",
          members: [
            { code: "600900", role: "六座梯级水电站长牛防御标杆" },
            { code: "601919", role: "全球集装箱班轮航运高分红龙头" },
            { code: "601668", role: "低估值高分红建筑央企龙头" },
            { code: "002081", role: "【持仓】公装龙头，冲高回落守4.39下沿观察" },
            { code: "002372", role: "零售PPR管材高ROE消费建材标杆" },
            { code: "601158", role: "区域供排水特许经营高分红公用股" },
          ],
        },
        {
          id: "huawei_gpu",
          category: "concept",
          catLabel: "热门概念",
          name: "华为昇腾 / 国产 GPU 显卡与算力芯片替代",
          tag: "硬科技国产替代",
          catalyst: "12月海光新一代高端GPU“深算四号(DCU-4G)”与中科曙光国产GPU超节点预热 + 12-12北京昇腾开源软件大会 + 澜起Q4互连芯片在手订单25~27.9亿",
          swingRule: "算力高标日内波动大：严禁在 Bias20>15% 脉冲日追涨，只做回踩 MA20 箱体下沿且无毛利下调硬伤的容量龙头。",
          sourceLabel: "科创板日报 / 东方财富概念",
          sourceUrl: "https://finance.eastmoney.com/a/202612083949907660.html",
          members: [
            { code: "688041", role: "国产x86 CPU + 深算四号GPU双核心" },
            { code: "688256", role: "思元系列云端AI训推芯片龙头" },
            { code: "603019", role: "国产GPU超节点AI服务器龙头" },
            { code: "688008", role: "DDR5/PCIe6互连芯片全球市占第一" },
            { code: "688981", role: "国产晶圆代工底座(留意Q4毛利指引)" },
            { code: "002261", role: "华为鲲鹏+昇腾整机合作商(高位巨震防派发)" },
          ],
        },
        {
          id: "harmony_xinchuang",
          category: "concept",
          catLabel: "热门概念",
          name: "鸿蒙 PC (破百万台) / 国产软件替代 Windows",
          tag: "信创桌面替代",
          catalyst: "华为鸿蒙电脑累计发货破100万台、商用台式机擎云HM650发布（应用破2.1万款）+ WPS 365政企信创收入增34% + 银河麒麟桌面OS迁移",
          swingRule: "区分“真政企信创收入龙头（金山办公回踩MA20低乖离）”与“借抗量子概念连板、换手35%的高乖离游资票（格尔软件）”。",
          sourceLabel: "财联社 / 同花顺信创概念",
          sourceUrl: "https://www.cls.cn/detail/2544347",
          members: [
            { code: "688111", role: "原生鸿蒙PC生产力核心 · WPS 365增34%" },
            { code: "600536", role: "控股麒麟软件 · 银河麒麟替代Windows主力" },
            { code: "603232", role: "信创PKI密码安全（超高乖离警示）" },
            { code: "002261", role: "鸿蒙+欧拉软硬一体行业方案商" },
          ],
        },
        {
          id: "cpo_aidc",
          category: "concept",
          catLabel: "热门概念",
          name: "CPO 共封装光学与 AI 智算中心 (AIDC)",
          tag: "算力通信底座",
          catalyst: "1.6T光模块与硅光方案量产导入 + 高功率液冷智算机柜扩容，海外云厂商资本开支直接传导光通信链",
          swingRule: "与纳指/费城半导体联动极强：盘前先看韩国芯片与隔夜NVDA风向，仅在中期均线多头且回踩缩量时介入。",
          sourceLabel: "同花顺概念·共封装光学(CPO)与智算中心",
          sourceUrl: "https://q.10jqka.com.cn/gn/",
          members: [
            { code: "300308", role: "全球800G/1.6T光模块交付核心" },
            { code: "688498", role: "CW大功率硅光光源芯片突破标的" },
            { code: "603019", role: "浸没相变液冷AIDC智算基础设施" },
            { code: "688008", role: "AI服务器PCIe Retimer与CXL互连核心" },
          ],
        },
        {
          id: "semi_equip",
          category: "concept",
          catLabel: "热门概念",
          name: "半导体设备国产化与国家大基金持股",
          tag: "自主可控设备链",
          catalyst: "海外半导体出口管制倒逼国内晶圆厂刻蚀、薄膜沉积、清洗设备国产化率加速迈向50%+，大基金三期重点投向卡脖子环节",
          swingRule: "设备龙头单价高、机构持仓重：适合按 20 日箱体下沿低吸，避开利好兑现高开 >3% 的早盘脉冲。",
          sourceLabel: "同花顺概念·国家大基金持股",
          sourceUrl: "https://q.10jqka.com.cn/gn/",
          members: [
            { code: "002371", role: "大基金重仓国产半导体设备平台总龙头" },
            { code: "688981", role: "大基金核心持仓本土晶圆制造龙头" },
            { code: "688008", role: "芯片设计国产化高毛利标杆" },
            { code: "688041", role: "高端处理器自主架构核心资产" },
          ],
        },
        {
          id: "grid_dividend_core",
          category: "concept",
          catLabel: "热门概念",
          name: "特高压出海 / 新型电力系统 / 工业修复主线",
          tag: "震荡市高胜率主线",
          catalyst: "12-07政治局稳市定调 + 特高压柔直主干网核准提速与欧美电网老化变压器换代出海 + 通用自动化回暖",
          swingRule: "最贴合“低买高卖箱体波段”的稳健池：回踩 MA20 低吸，冲高至第一压力带（如许继电气 26.51~26.85）分批减 3 成做差价。",
          sourceLabel: "澎湃新闻 / 东方财富智能电网概念",
          sourceUrl: "https://www.thepaper.cn/newsDetail_forward_34660387",
          members: [
            { code: "000400", role: "【持仓底仓】特高压核心，26.51~26.85上沿分批减3成" },
            { code: "300124", role: "工控自动化龙头，订单扎实符合波段低乖离" },
            { code: "600900", role: "大水电清洁电网调峰底座" },
            { code: "600031", role: "工程与电力施工装备出海龙头" },
            { code: "300274", role: "构网型储能支撑新型电力系统并网" },
          ],
        },
        {
          id: "humanoid_robot",
          category: "concept",
          catLabel: "热门概念",
          name: "人形机器人执行器与工业具身智能",
          tag: "新质生产力题材",
          catalyst: "国内外头部车企人形机器人产线实训推进，旋转/直线关节总成、空心杯电机与伺服控制系统进入定点验证期",
          swingRule: "优先选有真实汽零/家电/工控主业现金流托底的龙头做箱体波段，不碰无主业纯蹭概念的亏损小票。",
          sourceLabel: "同花顺概念·人形机器人",
          sourceUrl: "https://q.10jqka.com.cn/gn/",
          members: [
            { code: "002050", role: "人形机器人机电执行器总成核心供应商" },
            { code: "300124", role: "精密伺服电机、行星滚柱丝杠与控制器" },
            { code: "000333", role: "库卡工业机器人全球四大家族之一" },
            { code: "002594", role: "具身智能工厂实训与供应链协同龙头" },
          ],
        },
        {
          id: "ev_solid_battery",
          category: "concept",
          catLabel: "热门概念",
          name: "固态电池突破与智能驾驶出海链",
          tag: "新能源进阶概念",
          catalyst: "头部电池厂全固态电池中试线推进 + 高阶智驾标配下沉至10~20万级车型 + 欧洲/拉美本地化产能落地",
          swingRule: "板块容量大、机构博弈充分：看 RSI14 回落至 42~55 区间且守住 MA20 时低吸，连续两日放量大阳后只减不加。",
          sourceLabel: "东方财富概念·固态电池与智能驾驶",
          sourceUrl: "https://data.eastmoney.com/bkzj/gn.html",
          members: [
            { code: "300750", role: "凝聚态与全固态电池研发量产领军者" },
            { code: "002594", role: "天神之眼高阶智驾普及与出海整车龙头" },
            { code: "600660", role: "HUD抬头显示天幕智能玻璃全球龙头" },
            { code: "300274", role: "光储充一体化全球渠道优势龙头" },
          ],
        },
        {
          id: "soe_valuation",
          category: "concept",
          catLabel: "热门概念",
          name: "中特估 / 央国企市值管理与破净修复",
          tag: "制度红利题材",
          catalyst: "证监会《市值管理指引》要求长期破净公司制定估值提升计划 + 央行回购增持专项再贷款支持央国企提高分红回购",
          swingRule: "慢牛阶梯走势切忌追涨杀跌：趁题材轮动抽血导致央企股缩量回调 3%~6% 至 MA20 时从容低吸。",
          sourceLabel: "东方财富概念·中特估与市值管理",
          sourceUrl: "https://data.eastmoney.com/bkzj/gn.html",
          members: [
            { code: "601088", role: "高比例现金分红能源央企标杆" },
            { code: "600941", role: "数字经济+高派息通信央企龙头" },
            { code: "601857", role: "市值管理考核改善高分红油气央企" },
            { code: "601668", role: "破净估值修复与高股息基建央企" },
            { code: "600019", role: "破净板材央企回购分红修复代表" },
            { code: "600760", role: "航空防务主机厂核心军工央企" },
          ],
        },
        {
          id: "dividend_lowvol",
          category: "concept",
          catLabel: "热门概念",
          name: "高股息红利低波压舱石（股息率 >3.2% 严选）",
          tag: "缩量市防守反击",
          catalyst: "10年期国债收益率下行周期中，股息率 4%~6.8% 且自由现金流充沛的龙头成为险资与社保增量配置底仓",
          swingRule: "大盘黄灯或外盘VIX>20巨震期的首选避风港：波幅小、回撤可控，用箱体下沿低吸吃“股息+波段”双收益。",
          sourceLabel: "中证红利低波口径 / 东方财富数据",
          sourceUrl: "https://quote.eastmoney.com/center/",
          members: [
            { code: "600398", role: "股息率 6.84% 高分红现金牛消费股" },
            { code: "000858", role: "股息率 6.71% 分红承诺上调浓香龙头" },
            { code: "002555", role: "股息率 5.68% 季度连续分红游戏龙头" },
            { code: "002372", role: "股息率 5.20% 零有息负债建材白马" },
            { code: "000333", role: "股息率 4.56% 回购注销白电巨头" },
            { code: "601088", role: "股息率 4.03% 煤炭长协稳健现金流" },
            { code: "600900", role: "股息率 3.21% 确定性水电现金流锚" },
          ],
        },
        {
          id: "clan_name_theme",
          category: "concept",
          catLabel: "热门概念",
          name: "“字辈 / 东方系”高辨识度题材（阳字辈 · 金字辈 · 波段严选）",
          tag: "题材去伪存真",
          catalyst: "A股情绪期常炒名字辨识度（阳/羊同音、金字辈、东方系）；上交所已对无基本面纯炒名的日出东方等下发监管工作函",
          swingRule: "不搞一刀切禁买：凡收监管函、减持或破位空头股（日出东方、九阳股份）一律拉黑；但带“阳/金”且有真业绩、回踩波段下沿的龙头（太阳纸业、紫金矿业、金螳螂企稳后）可按波段纪律操作。",
          sourceLabel: "上交所监管工作函复盘 / 东方财富",
          sourceUrl: "https://wap.eastmoney.com/a/202611123929896074.html",
          members: [
            { code: "002078", role: "【阳字辈·绩优】造纸龙头 PE 10.9x，按箱体低吸" },
            { code: "601899", role: "【金字辈·资源】铜金龙头 PE 9.2x，沿通道波段跟踪" },
            { code: "300274", role: "【阳字辈·光储】逆变器龙头，盯回踩企稳不抄急跌" },
            { code: "002081", role: "【金字辈·持仓】公装龙头，冲高回落守4.39下沿观察" },
            { code: "002242", role: "【阳字辈·破位】放量跌破MA20防守线+高PE，回避" },
            { code: "603366", role: "【东方系·监管函】监管工作函+减持窗口，严禁接刀" },
          ],
        },
        {
          id: "style_star50",
          category: "style",
          catLabel: "风格指数",
          name: "科创板硬科技高弹性池（688号段 · ±20%涨跌幅 · 200股起买）",
          tag: "科创50风格",
          catalyst: "科创板研发强度高、±20%宽涨跌幅带来双倍波段ATR空间，同时最小申报门槛为200股",
          swingRule: "ATR14 普遍 >3.5%：单票仓位上限须控制在 ≤10%，严守 0.98×MA20 止损线，绝不在高位大阳线次日接力。",
          sourceLabel: "上交所科创板交易规则核验",
          sourceUrl: "https://quote.eastmoney.com/center/",
          members: [
            { code: "688041", role: "科创50第一权重国产算力核心" },
            { code: "688256", role: "科创50高弹性AI芯片核心" },
            { code: "688111", role: "科创50政企办公AI应用核心" },
            { code: "688008", role: "科创50内存接口芯片绩优白马" },
            { code: "688981", role: "科创50晶圆制造权重龙头" },
            { code: "688498", role: "科创板高速光芯片高波标的" },
          ],
        },
        {
          id: "style_chinext",
          category: "style",
          catLabel: "风格指数",
          name: "创业板成长核心池（300号段 · ±20%涨跌幅 · 机构重仓）",
          tag: "创业板指风格",
          catalyst: "涵盖新能源、医疗器械、光通信与互联网券商四大高流动性机构赛道，是市场风险偏好的先行温度计",
          swingRule: "创业板指站上20日线时胜率最高；利用 ±20% 弹性在回踩箱体下沿时分批潜伏，单日急拉 >7% 主动减半锁利。",
          sourceLabel: "深交所创业板核心权重池",
          sourceUrl: "https://quote.eastmoney.com/center/",
          members: [
            { code: "300750", role: "创业板第一权重电池总龙头" },
            { code: "300760", role: "创业板医药医疗第一权重" },
            { code: "300059", role: "创业板情绪与交投活跃度发动机" },
            { code: "300124", role: "创业板高端智造工控核心" },
            { code: "300274", role: "创业板光储出海高弹性龙头" },
            { code: "300308", role: "创业板AI算力光模块第一权重" },
          ],
        },
        {
          id: "style_csi300",
          category: "style",
          catLabel: "风格指数",
          name: "沪深300机构核心资产（低换手 · 高流动性 · 宽基压舱石）",
          tag: "大盘蓝筹风格",
          catalyst: "沪深300 ETF 被动资金与国家队增持核心落点，无微盘流动性折价与庄股闪崩隐患",
          swingRule: "假突破少、均线支撑有效：适合资金量较大的账户按标准 20 日箱体低买高卖。",
          sourceLabel: "中证指数沪深300核心权重",
          sourceUrl: "https://quote.eastmoney.com/center/",
          members: [
            { code: "600519", role: "沪深300消费第一权重" },
            { code: "600036", role: "沪深300股份行第一权重" },
            { code: "601318", role: "沪深300保险非银核心权重" },
            { code: "600900", role: "沪深300公用事业防御核心" },
            { code: "000333", role: "沪深300家电智造核心权重" },
            { code: "601899", role: "沪深300有色资源第一权重" },
            { code: "002714", role: "沪深300生猪养殖周期拐点对照" },
          ],
        },
        {
          id: "style_high_turnover_risk",
          category: "style",
          catLabel: "风格指数",
          name: "高换手题材博弈与风险排雷对照池（反面教材警示）",
          tag: "风控隔离对照",
          catalyst: "集中展示超高乖离游资连板股、监管工作函标的、亏损地产股与市值退市红线样本，防止幸存者偏差",
          swingRule: "观潮铁律：此池内处于 VETO_TRAP 或 STOP_BREACH 状态的标的保持 0 仓位旁观，验证排雷引擎拦截效果。",
          sourceLabel: "交易所风险警示与龙虎榜复盘",
          sourceUrl: "https://quote.eastmoney.com/center/",
          members: [
            { code: "603232", role: "亏损+超高乖离游资击鼓传花样本" },
            { code: "002261", role: "PE>700x 高位放量巨震派发样本" },
            { code: "603366", role: "监管工作函+股东减持纯炒名样本" },
            { code: "002242", role: "跌破中期均线空头反抽陷阱样本" },
            { code: "000002", role: "业绩亏损左侧阴跌地产周期样本" },
            { code: "688121", role: "触及退市红线零幸存者偏差对照样本" },
          ],
        },
      ];
    ((o.VERSION = "4.1.0"),
      (o.THEME_DEFINITIONS = a),
      (o.computeThemeRotationMatrix = function (e, o, t, l) {
        var d = {};
        return (
          (e || []).forEach(function (e) {
            d[e.code] = e;
          }),
          a.map(function (e) {
            var a = 0,
              s = 0,
              n = 0,
              i = 0,
              u = 0,
              m = 0,
              g = null,
              b = null,
              y = e.members.map(function (e) {
                var r = d[e.code] || { code: e.code, name: e.code, px: 0, ret1: 0 },
                  y = K.planFor(r, (t && t[e.code]) || null, (l && l[e.code]) || null);
                Number.isFinite(y.ret1) && ((a += y.ret1), y.ret1 > 0 && s++, n++, (!g || y.ret1 > g.ret1) && (g = { code: e.code, name: r.name || e.code, ret1: y.ret1, px: y.px }));
                var h = "watch",
                  p = y.unverified ? "日线未就绪·价位未核验" : "通道观察·等低吸";
                return (
                  "DIP_BUY" === y.state
                    ? ((h = "buy"),
                      (p = "题材×波段低吸可做"),
                      i++,
                      (!b || y.channelPosPct < b.channelPosPct) && (b = { code: e.code, name: r.name || e.code, buyLow: y.buyLow, buyHigh: y.buyHigh, channelPosPct: y.channelPosPct }))
                    : "CHANNEL_HOLD" === y.state
                      ? ((h = "hold"), (p = "波段持仓·盯上沿减仓"))
                      : "UPPER_TRIM" === y.state
                        ? ((h = "trim"), (p = "触及上沿·只减不追"), m++)
                        : "ROLLOVER_DEFENSE" === y.state
                          ? ((h = "warn"), (p = "冲高回落·守下沿不补"))
                          : "VETO_TRAP" === y.state || "STOP_BREACH" === y.state
                            ? ((h = "trap"), (p = "高危/破位·避坑禁买"), u++)
                            : "CHANNEL_HOLD_WARN" === y.state && ((h = "warn"), (p = "基本面背离·降级观察")),
                  {
                    code: e.code,
                    name: r.name || e.code,
                    sw_industry: r.sw_industry || "--",
                    role: e.role,
                    px: y.px,
                    ret1: y.ret1,
                    buyZone: y.unverified ? "未核验" : y.buyLow.toFixed(2) + "~" + y.buyHigh.toFixed(2),
                    trimZone: y.unverified ? "未核验" : y.t1TrimLow.toFixed(2) + "~" + y.trimHigh.toFixed(2),
                    hardStop: y.unverified ? "未核验" : y.hardStop.toFixed(2),
                    verdictTier: h,
                    verdictTag: p,
                    plan: y,
                  }
                );
              }),
              h = n > 0 ? r(a / n) : 0,
              p = "通道蓄势观察",
              L = "watch";
            return (
              u >= Math.ceil(0.65 * n)
                ? ((p = "退潮破位·风控回避"), (L = "trap"))
                : m >= 2 || h >= 2.2
                  ? ((p = "高位分歧·逢高兑现"), (L = "trim"))
                  : i >= 2
                    ? ((p = "回踩支撑·低吸窗口"), (L = "buy"))
                    : h > 0.25 && s >= Math.ceil(0.5 * n) && ((p = "良性轮动·持仓待涨"), (L = "hold")),
              {
                id: e.id,
                category: e.category || "concept",
                catLabel: e.catLabel || "热门概念",
                name: e.name,
                tag: e.tag,
                catalyst: e.catalyst,
                swingRule: e.swingRule,
                sourceLabel: e.sourceLabel,
                sourceUrl: e.sourceUrl,
                avgPct: h,
                upCnt: s,
                totalCnt: n,
                buyableCount: i,
                trapCount: u,
                trimCount: m,
                boardStage: p,
                stageTone: L,
                leader: g,
                bestDip: b,
                members: y,
              }
            );
          })
        );
      }),
      (o.computeStockRiskAudit = l),
      (o.scanAllStocksRisk = function (e, o, t) {
        return (e || [])
          .map(function (e) {
            return l(e, (o && o[e.code]) || [], t ? t[e.code] : null);
          })
          .sort(function (e, o) {
            // 有不通过项的排前面，其次是未核验的，全部通过的排最后
            var rank = function (x) {
              return null === x.safetyScore ? 99.5 : x.safetyScore;
            };
            return rank(e) - rank(o);
          });
      }));
  }
  function r(e) {
    return Math.round(100 * Number(e)) / 100;
  }
  /* 六维排雷：结论与证据全部来自决策内核（GuanChaoKernel.riskFor）。
   * 这里只保留旧入口的签名，不再自己判断——没有证据的项是「未核验」，不是绿灯。 */
  function l(e, o, t) {
    return K.riskFor(e, t === undefined ? undefined : t || null);
  }
})();
