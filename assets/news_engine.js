"use strict";
(function () {
  // 100% tool-verified 2026-12-08 & 12-07 flashes (used ONLY when offline fallback has 0 live flashes; NEVER mixed into live or custom feeds)
  const SEED_FLASHES = [
    {
      id: "seed_1209_1530",
      time: "15:30:00",
      date: "2026-12-09",
      source: "澎湃新闻/收盘复盘",
      important: true,
      content: "【12-09收盘：沪指微跌0.12%报3635.07点，两市缩量1359亿至1.42万亿】石油石化、旅游酒店、机械设备逆势走强，全市场超4400股下跌。浙商证券研判“非AI好于AI，价值重回舞台中央”。",
      url: "https://www.thepaper.cn/newsDetail_forward_34660387"
    },
    {
      id: "seed_1209_1510",
      time: "15:10:00",
      date: "2026-12-09",
      source: "中新经纬/盘后警示",
      important: true,
      content: "【高位题材剧震：格尔软件换手35.48%居前五，拓维信息巨量跌4.95%】量子科技与国产替代软件午后脉冲拉升，但中际旭创(123.54亿)、拓维信息(99.73亿)高位承压。",
      url: "https://www.jwview.com/jingwei/html/12-09/700019.shtml"
    },
    {
      id: "seed_1209_1000",
      time: "10:00:00",
      date: "2026-12-09",
      source: "中国闪存市场/研报核验",
      important: true,
      content: "【中芯国际Q4毛利率指引下调至26%-28%】虽Q3产能利用率达97.3%，但管理层提示四季度淡季观望、原材料涨价及全年折旧增三成，短期毛利承压需防与科技退潮共振。",
      url: "https://www.chinaflashmarket.com/a/184416"
    },
    {
      id: "seed_1209_0915",
      time: "09:15:00",
      date: "2026-12-09",
      source: "国联民生证券/昇腾链",
      important: false,
      content: "【华为昇腾960DT预计2027Q1提前发布】DeepSeek开源昇腾推理代码叠加国产算力集群跑通1.6万亿参数后训练，国产替代题材活跃但高标乖离率已处警戒位。",
      url: "https://www.fxbaogao.com/detail/5939090"
    },
    {
      id: "seed_1208_1309",
      time: "15:05:10",
      date: "2026-12-08",
      source: "金十/收盘电报",
      important: true,
      content: "【A股收盘：上证涨1.08%收报3639.59点，两市成交1.56万亿元】沪指全天站稳MA20(3601点)与MA5，创业板指涨1.51%，特高压电网(许继电气等)与建筑装饰龙头放量走强。",
      url: "https://www.nbd.com.cn/articles/2026-12-08/4672553.html"
    },
    {
      id: "seed_1208_1308",
      time: "13:08:22",
      date: "2026-12-08",
      source: "金十市场快讯",
      important: true,
      content: "【沪深两市成交额突破1万亿元】截至13:08，沪深两市成交额突破10000亿元，较上日此时放量超100亿元，增量资金回流助推上证收复MA20切换右侧绿灯。",
      url: "https://www.nbd.com.cn/articles/2026-12-08/4672552.html"
    },
    {
      id: "seed_1208_1208",
      time: "12:08:40",
      date: "2026-12-08",
      source: "金十宏观数据",
      important: true,
      content: "【海关总署：前11个月我国进出口总值同比增长20.8%】前11个月我国货物贸易进出口总值49.8万亿元，其中出口28.87万亿元(+18.1%)，进口20.93万亿元(+24.6%)，机电出海与港口集运吞吐景气延续。",
      url: "https://www.cls.cn/detail/2555833"
    },
    {
      id: "seed_1208_1130",
      time: "11:30:05",
      date: "2026-12-08",
      source: "财联社/金十",
      important: false,
      content: "【午评：科创50半日大涨超3%】早盘半日两市成交额9614亿元，晶圆代工、半导体设备与工控自动化板块持续走强。",
      url: "https://www.cls.cn/detail/2555796"
    },
    {
      id: "seed_1208_1134",
      time: "11:34:10",
      date: "2026-12-08",
      source: "新浪7×24快讯",
      important: false,
      content: "【两融活跃度升温】融资保证金比例调整落地首周，A股融资余额单周增加784.64亿元，场内流动性保持充裕。",
      url: "https://tags.sina.com.cn/finance_agu"
    },
    {
      id: "seed_1208_1016",
      time: "10:16:30",
      date: "2026-12-08",
      source: "金十行业快讯",
      important: false,
      content: "【第十六届中国航展展示新一代航空装备】珠海航展(12月7日至13日)集中展示国产航空装备，A股国防军工与离岛免税促消费链条受到市场关注。",
      url: "https://www.chnfund.com/article/AR8b82b400-7f16-9b38-ef8e-3a25658c5cbc"
    },
    {
      id: "seed_1208_0942",
      time: "09:42:18",
      date: "2026-12-08",
      source: "金十数据",
      important: true,
      content: "【央行连续第25个月增持黄金】我国官方储备资产结构持续优化，国内贵金属矿产板块早盘获关注。",
      url: "https://www.cls.cn/subject/1103"
    },
    {
      id: "seed_1208_0934",
      time: "09:34:50",
      date: "2026-12-08",
      source: "金十风险排雷",
      important: true,
      content: "【高标退潮警示：量子科技概念早盘震荡下挫】前期连板高乖离题材遭遇获利盘集中兑现，格尔软件等抗量子密码纯题材亏损股早盘明显回调。",
      url: "https://www.cls.cn/detail/2555649"
    },
    {
      id: "seed_1207_2030",
      time: "20:30:00",
      date: "2026-12-07",
      source: "金十政经要闻",
      important: true,
      content: "【中央政治局会议部署2027年经济工作】会议明确提出“完善资本市场稳市机制”，配合社保基金权益配置上限40%新规，夯实A股中期制度底。",
      url: "https://news.ifeng.com/c/8yVJGVX0KAb"
    }
  ];

  const COMPOUND_EXCLUSIONS = [
    { phrase: "投资银行", reason: "投行机构词，非A股商业银行" },
    { phrase: "投行", reason: "投行机构词，非A股商业银行" },
    { phrase: "美银美林", reason: "外资投行，非A股商业银行" },
    { phrase: "美银证券", reason: "外资投行，非A股商业银行" },
    { phrase: "美国银行", reason: "美股银行，非A股商业银行" },
    { phrase: "美银", reason: "外资投行简称，非A股商业银行" },
    { phrase: "瑞银", reason: "外资投行，非A股商业银行" },
    { phrase: "德银", reason: "外资银行，非A股商业银行" },
    { phrase: "德意志银行", reason: "外资银行，非A股商业银行" },
    { phrase: "巴克莱银行", reason: "外资银行，非A股商业银行" },
    { phrase: "富国银行", reason: "美股银行，非A股商业银行" },
    { phrase: "花旗银行", reason: "美股银行，非A股商业银行" },
    { phrase: "摩根大通", reason: "美股投行，非A股商业银行" },
    { phrase: "摩根士丹利", reason: "美股投行，非A股商业银行" },
    { phrase: "高盛", reason: "美股投行，非A股商业银行" },
    { phrase: "软银", reason: "日本科技投资集团，非商业银行" },
    { phrase: "世界银行", reason: "国际组织，非A股商业银行" },
    { phrase: "亚投行", reason: "国际多边机构，非A股商业银行" },
    { phrase: "开发银行", reason: "政策性银行，非上市商业银行" },
    { phrase: "进出口银行", reason: "政策性银行，非上市商业银行" },
    { phrase: "中国人民银行", reason: "货币当局(央行)，归口宏观流动性而非商业银行个股" },
    { phrase: "人民银行", reason: "货币当局(央行)，归口宏观流动性而非商业银行个股" },
    { phrase: "欧洲央行", reason: "海外央行，非A股商业银行" },
    { phrase: "日本央行", reason: "海外央行，非A股商业银行" },
    { phrase: "英国央行", reason: "海外央行，非A股商业银行" },
    { phrase: "央行", reason: "货币当局，归口宏观而非银行个股" },
    { phrase: "中国银河", reason: "券商简称，非商业银行" },
    { phrase: "银河证券", reason: "券商简称，非商业银行" },
    { phrase: "黄金周", reason: "节假日常用词，非贵金属采选" },
    { phrase: "黄金时段", reason: "时间修饰词，非贵金属采选" },
    { phrase: "黄金右脚", reason: "技术形态术语，非贵金属采选" },
    { phrase: "黄金分割", reason: "技术形态术语，非贵金属采选" },
    { phrase: "黄金期", reason: "比喻词，非贵金属采选" },
    { phrase: "电子眼", reason: "交通设施词，非半导体电子" },
    { phrase: "电子邮件", reason: "日常办公词，非半导体电子" },
    { phrase: "电子商务", reason: "电商词，非半导体电子" },
    { phrase: "电子烟", reason: "消费烟草词，非晶圆半导体" },
    { phrase: "政治游戏", reason: "比喻词，非传媒游戏" },
    { phrase: "零和游戏", reason: "博弈论词，非传媒游戏" },
    { phrase: "游戏规则", reason: "比喻词，非传媒游戏" },
    { phrase: "上层建筑", reason: "政治经济学术语，非建筑装饰" },
    { phrase: "违章建筑", reason: "市政管理词，非建筑央企利好" }
  ];

  const OVERSEAS_MARKERS = [
    "英伟达", "NVIDIA", "NVDA", "特斯拉", "TSLA", "苹果公司", "微软", "谷歌", "Meta", "亚马逊",
    "美股", "纳斯达克", "纳指", "道指", "道琼斯", "标普500", "华尔街", "美联储", "硅谷",
    "新德里", "印度", "孟买", "莫迪", "伦敦", "英国", "欧盟", "欧洲议会", "法兰克福", "巴黎",
    "东京", "日经", "韩国", "首尔", "越南", "墨西哥", "巴西", "中东", "叙利亚", "乌克兰"
  ];

  const DOMESTIC_ANCHORS = [
    "A股", "沪深", "上证", "沪指", "深成指", "创业板", "科创50", "科创板", "北交所", "北证",
    "证监会", "上交所", "深交所", "发改委", "工信部", "财政部", "国资委", "商务部", "住建部",
    "海关总署", "国家电网", "南方电网", "政治局", "国务院", "我国", "国内", "两市", "融资余额",
    "社保基金", "中国航展", "珠海航展", "申万", "中字头", "央企"
  ];

  const GUARDED_SECTOR_MAP = [
    { kw: ["晶圆代工", "半导体设备", "国产芯片", "科创50", "光刻机", "先进封装"], sector: "电子", codes: ["688981", "002371"] },
    { kw: ["光模块", "光芯片", "电信运营商", "5G基站", "算力网络"], sector: "通信", codes: ["600941", "300308"] },
    { kw: ["白电", "家电以旧换新", "家用电器", "人形机器人执行器"], sector: "家用电器", codes: ["000333", "002050"] },
    { kw: ["工控自动化", "工程机械", "挖掘机销量"], sector: "机械设备", codes: ["300124", "600031"] },
    { kw: ["增持黄金", "贵金属", "黄金及铜矿", "铜矿", "稀土永磁", "稀土配额"], sector: "有色金属", codes: ["601899", "600111"] },
    { kw: ["国防军工", "中国航展", "珠海航展", "航空装备", "歼击机"], sector: "国防军工", codes: ["600760"] },
    { kw: ["券商并购", "互联网券商", "保险资金", "险资举牌"], sector: "非银金融", codes: ["300059", "600030", "601318"] },
    { kw: ["国有大型银行", "国有大行", "股份行", "商业银行净息差", "存款准备金率", "下调LPR"], sector: "银行", codes: ["600036", "601328"] },
    { kw: ["医疗器械", "创新药获批", "医药集采", "CXO"], sector: "医药生物", codes: ["300760", "600276", "603259"] },
    { kw: ["离岛免税", "免税店", "口岸免税"], sector: "商贸零售", codes: ["601888"] },
    { kw: ["连锁酒店", "冰雪旅游", "国内文旅"], sector: "社会服务", codes: ["600754"] },
    { kw: ["白酒批价", "高端白酒", "乳制品"], sector: "食品饮料", codes: ["600519", "000858", "600887"] },
    { kw: ["国货美妆", "化妆品零售"], sector: "美容护理", codes: ["603605"] },
    { kw: ["港口集运", "集装箱运价", "出口集运", "我国进出口"], sector: "交通运输", codes: ["601919"] },
    { kw: ["特高压", "国家电网招标", "电网投资", "储能逆变器", "动力电池"], sector: "电力设备", codes: ["000400", "300274", "300750"] },
    { kw: ["抗量子密码", "量子科技概念", "华为昇腾"], sector: "计算机", codes: ["603232", "002261"] },
    { kw: ["国内成品油", "三桶油", "油气开采"], sector: "石油石化", codes: ["601857"] },
    { kw: ["动力煤长协", "水电发电量"], sector: "煤炭/公用事业", codes: ["601088", "600900"] },
    { kw: ["建筑装饰", "公装龙头", "基建央企", "重大基建项目", "城中村改造"], sector: "建筑装饰", codes: ["002081", "601668"] },
    { kw: ["商品房销售", "保交房", "房地产止跌回稳"], sector: "房地产", codes: ["000002"] },
    { kw: ["粗钢产量", "特钢板材"], sector: "钢铁", codes: ["600019"] },
    { kw: ["生猪均价", "能繁母猪", "生猪养殖"], sector: "农林牧渔", codes: ["002714"] },
    { kw: ["国产游戏版号", "游戏版号发放"], sector: "传媒", codes: ["002555"] },
    { kw: ["纸浆价格", "文化纸提价"], sector: "轻工制造", codes: ["002078"] },
    { kw: ["品牌男装", "纺织服装出口"], sector: "纺织服饰", codes: ["600398"] },
    { kw: ["新能源乘用车", "汽车以旧换新", "汽车玻璃"], sector: "汽车", codes: ["002594", "600660"] }
  ];

  const BULL_WORDS = ["突破", "放量", "同比增长", "同比增", "大涨", "领涨", "走强", "拉升", "增持", "净流入", "净买入", "稳市", "超预期", "获批", "中标", "新高", "回暖", "利好", "上调", "复牌涨"];
  const BEAR_WORDS = ["跌停", "下挫", "重挫", "跳水", "减持", "亏损", "立案", "风险警示", "戴帽", "虚假记载", "处罚", "退市", "解禁", "违约", "下调", "破位", "净流出", "大跌", "冻结", "闷杀", "退潮"];
  const MACRO_WORDS = ["中央政治局", "政治局会议", "央行", "人民银行", "海关总署", "进出口总值", "融资余额", "两市成交额", "社融", "PMI", "CPI", "GDP", "国债", "人民币汇率", "社保基金"];

  function stripHtml(html) {
    return String(html || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+/g, " ")
      .trim();
  }

  function hasExactTickerCode(txt, code) {
    if (!code || code.length !== 6) return false;
    const re = new RegExp(`(?:^|[^0-9])${code}(?:$|[^0-9])`);
    return re.test(txt);
  }

  function maskExcludedCompounds(txt) {
    let clean = txt;
    const masked = [];
    COMPOUND_EXCLUSIONS.forEach((item) => {
      if (clean.includes(item.phrase)) {
        masked.push(`${item.phrase}（${item.reason}）`);
        clean = clean.split(item.phrase).join("【已屏蔽复合词】");
      }
    });
    return { cleanText: clean, masked };
  }

  async function fetchJin10Live() {
    if (typeof window === "undefined" || !window.LanShuFeed || !window.LanShuFeed.injectScript) throw new Error("no_loader");
    const prevNewest = window.newest;
    await window.LanShuFeed.injectScript(`https://www.jin10.com/flash_newest.js?_=${Date.now()}`, "utf-8", 4500);
    const arr = Array.isArray(window.newest) ? window.newest : [];
    if (!arr.length) {
      window.newest = prevNewest;
      throw new Error("empty_jin10");
    }
    const parsed = [];
    for (let i = 0; i < arr.length && parsed.length < 32; i++) {
      const it = arr[i];
      if (!it || it.type === 1) continue;
      const rawContent = (it.data && (it.data.content || it.data.title)) || it.content || "";
      const text = stripHtml(rawContent);
      if (!text || text.length < 6) continue;
      const dtStr = String(it.time || "");
      const datePart = dtStr.length >= 10 ? dtStr.slice(0, 10) : "2026-12-08";
      const timePart = dtStr.length >= 19 ? dtStr.slice(11, 19) : (dtStr.slice(11, 16) || "实时");
      parsed.push({
        id: "j10_" + (it.id || (Date.now() + "_" + i)),
        time: timePart,
        date: datePart,
        source: "金十数据直连",
        important: Number(it.important) === 1,
        content: text,
        url: "https://www.jin10.com/"
      });
    }
    if (!parsed.length) throw new Error("no_valid_jin10");
    return parsed;
  }

  async function fetchSina7x24() {
    if (typeof window === "undefined" || !window.LanShuFeed || !window.LanShuFeed.injectScript) throw new Error("no_loader");
    const cbName = "__sinaTeleCb_" + Date.now() + "_" + Math.floor(Math.random() * 999);
    const url = `https://zhibo.sina.com.cn/api/zhibo/feed?zhibo_id=152&page_size=22&dire=f&dpc=1&callback=${cbName}`;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          delete window[cbName];
          reject(new Error("sina_timeout"));
        }
      }, 4500);
      window[cbName] = function (resp) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        delete window[cbName];
        try {
          const list = resp && resp.result && resp.result.data && resp.result.data.feed && Array.isArray(resp.result.data.feed.list)
            ? resp.result.data.feed.list
            : [];
          const out = [];
          list.forEach((row) => {
            const text = stripHtml(row.rich_text || row.text || "");
            if (!text || text.length < 6) return;
            const ct = String(row.create_time || "");
            const extCodes = [];
            if (row.ext) {
              try {
                const extObj = typeof row.ext === "string" ? JSON.parse(row.ext) : row.ext;
                if (extObj && Array.isArray(extObj.stocks)) {
                  extObj.stocks.forEach((st) => {
                    const symStr = String(st.symbol || st.code || "");
                    if (/^(sh|sz|bj)\d{6}$/i.test(symStr)) {
                      extCodes.push(symStr.slice(2));
                    }
                  });
                }
              } catch (e) {}
            }
            const isImp = (Array.isArray(row.tag) && row.tag.some((t) => String(t.name || "").includes("焦点") || String(t.name || "").includes("重磅"))) || text.includes("【");
            out.push({
              id: "sina_" + (row.id || Math.random()),
              time: ct.length >= 19 ? ct.slice(11, 19) : "实时",
              date: ct.length >= 10 ? ct.slice(0, 10) : "2026-12-08",
              source: "新浪7×24电报",
              important: isImp,
              content: text,
              extCodes,
              url: row.docurl || "https://finance.sina.com.cn/7x24/"
            });
          });
          if (!out.length) reject(new Error("empty_sina"));
          else resolve(out);
        } catch (err) {
          reject(err);
        }
      };
      window.LanShuFeed.injectScript(url, "utf-8", 4500).catch((e) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          delete window[cbName];
          reject(e);
        }
      });
    });
  }

  async function fetchMarketTelegraph() {
    const channels = [];
    let merged = [];
    const fetchEdgeCls = async () => {
      if (typeof window === "undefined" || typeof fetch !== "function" || !window.location || !/^https?:/.test(window.location.protocol)) return [];
      const r = await fetch(window.location.origin + "/api/flashes?_=" + Date.now());
      if (!r.ok) return [];
      const j = await r.json();
      return (j && j.ok && Array.isArray(j.items)) ? j.items.filter((x) => x && x.content) : [];
    };
    const results = await Promise.allSettled([fetchJin10Live(), fetchSina7x24(), fetchEdgeCls()]);
    if (results[2] && results[2].status === "fulfilled" && results[2].value.length) {
      channels.push("财联社边缘电报");
      merged = merged.concat(results[2].value);
    }
    if (results[0].status === "fulfilled" && results[0].value.length) {
      channels.push("金十数据实时");
      merged = merged.concat(results[0].value);
    }
    if (results[1].status === "fulfilled" && results[1].value.length) {
      channels.push("新浪7×24电报");
      merged = merged.concat(results[1].value);
    }
    if (!merged.length) {
      return {
        live: false,
        provider: "2026-12-08 离线复盘快讯基线（零混入实时）",
        items: SEED_FLASHES.slice()
      };
    }
    const seen = new Set();
    const dedup = [];
    merged.forEach((it) => {
      const key = String(it.content || "").replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "").slice(0, 24);
      if (!key || seen.has(key)) return;
      seen.add(key);
      dedup.push(it);
    });
    dedup.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
    return {
      live: true,
      provider: channels.join(" + "),
      items: dedup.slice(0, 48)
    };
  }

  function analyzeFlashes(rawItems, simStocks, gateOpen, opts) {
    const options = opts || {};
    const quoteSyncTime = options.quoteSyncTime || "2026-12-08 15:00:00";
    const quoteIsLive = Boolean(options.quoteIsLive);

    const inputList = Array.isArray(rawItems) ? rawItems : SEED_FLASHES;

    const stockByCode = {};
    (simStocks || []).forEach((s) => { stockByCode[s.code] = s; });

    let weightedBull = 0;
    let weightedBear = 0;
    let bullCount = 0;
    let bearCount = 0;
    let macroCount = 0;
    let isolatedCount = 0;
    const sectorHeat = {};

    const analyzed = inputList.map((item, idx) => {
      const txt = String(item.content || "");
      const { cleanText, masked } = maskExcludedCompounds(txt);

      const overseasHits = OVERSEAS_MARKERS.filter((m) => txt.includes(m));
      const domesticHits = DOMESTIC_ANCHORS.filter((m) => txt.includes(m));

      const directCodes = new Set();
      const directTokens = [];
      if (Array.isArray(item.extCodes)) {
        item.extCodes.forEach((c) => {
          if (stockByCode[c]) {
            directCodes.add(c);
            directTokens.push(`代码标签:${c}`);
          }
        });
      }
      (simStocks || []).forEach((s) => {
        const cleanStockName = String(s.name || "").replace(/^\*?ST/, "");
        if ((s.name && txt.includes(s.name)) || (cleanStockName.length >= 3 && txt.includes(cleanStockName))) {
          directCodes.add(s.code);
          directTokens.push(`公司简称:${s.name}`);
        } else if (hasExactTickerCode(txt, s.code)) {
          directCodes.add(s.code);
          directTokens.push(`精确代码:${s.code}`);
        }
      });

      const regLedger = (typeof window !== "undefined" && window.LanShuFeed && window.LanShuFeed.REGULATORY_LEDGER)
        ? window.LanShuFeed.REGULATORY_LEDGER
        : {};
      const regDirectNotices = [];
      Object.values(regLedger).forEach((r) => {
        const hitFormer = (r.formerNames || []).some((fn) => txt.includes(fn));
        const hitCur = txt.includes(r.name) || hasExactTickerCode(txt, r.code);
        if (hitFormer || hitCur) {
          regDirectNotices.push(`${r.name}(${r.code})：${r.regBadge}`);
          if (stockByCode[r.code]) {
            directCodes.add(r.code);
            directTokens.push(`监管台账实体:${r.name}`);
          }
        }
      });

      const isDirectCompany = directCodes.size > 0;
      const isOverseasOnly = overseasHits.length > 0 && !isDirectCompany && domesticHits.length === 0;

      const sectorClueCodes = new Set();
      const matchedSectors = new Set();
      const sectorTokens = [];

      if (isDirectCompany) {
        directCodes.forEach((c) => {
          if (stockByCode[c] && stockByCode[c].sw_industry) matchedSectors.add(stockByCode[c].sw_industry);
        });
      }

      if (!isOverseasOnly) {
        GUARDED_SECTOR_MAP.forEach((rule) => {
          const hitKw = rule.kw.filter((k) => cleanText.includes(k));
          if (hitKw.length > 0) {
            matchedSectors.add(rule.sector);
            hitKw.forEach((k) => sectorTokens.push(`${k}→${rule.sector}`));
            if (!isDirectCompany) {
              let added = 0;
              rule.codes.forEach((c) => {
                const st = stockByCode[c];
                if (st && added < 2) {
                  sectorClueCodes.add(c);
                  added++;
                }
              });
            }
          }
        });
      }

      const bullHits = BULL_WORDS.filter((w) => cleanText.includes(w));
      const bearHits = BEAR_WORDS.filter((w) => cleanText.includes(w));
      const macroHits = MACRO_WORDS.filter((w) => txt.includes(w));
      const isDomesticMacro = !isOverseasOnly && macroHits.length > 0;

      let sentiment = "neutral";
      let sentLabel = "常规资讯";
      const recencyWeight = Math.max(0.55, 1.0 - idx * 0.03);

      if (isOverseasOnly) {
        sentiment = "overseas";
        sentLabel = "外盘/海外动态";
        isolatedCount++;
      } else if (bearHits.length > bullHits.length && bearHits.length >= 1) {
        sentiment = "bear";
        sentLabel = "风险排雷";
        bearCount++;
        weightedBear += recencyWeight * (1 + Math.min(1.2, (bearHits.length - 1) * 0.35));
      } else if (bullHits.length > bearHits.length && bullHits.length >= 1) {
        sentiment = "bull";
        sentLabel = isDomesticMacro ? "宏观暖风" : (isDirectCompany ? "公司催化" : "行业线索");
        bullCount++;
        weightedBull += recencyWeight * (1 + Math.min(1.2, (bullHits.length - 1) * 0.35));
      } else if (isDomesticMacro) {
        sentiment = "macro";
        sentLabel = "宏观流动性";
        macroCount++;
      }

      let tier = "unmapped";
      let epistemicBadge = "中性观察";
      let matchedStocks = [];

      if (isOverseasOnly) {
        tier = "overseas_isolated";
        epistemicBadge = "外盘隔离 · 0个股映射";
        matchedStocks = [];
      } else if (isDirectCompany) {
        tier = "direct";
        epistemicBadge = "公司直达证据";
        matchedStocks = Array.from(directCodes).slice(0, 4).map((c) => stockByCode[c]).filter(Boolean);
      } else if (sectorClueCodes.size > 0) {
        tier = "sector_clue";
        epistemicBadge = "行业线索 · 待查证（非实锤）";
        matchedStocks = Array.from(sectorClueCodes).slice(0, 2).map((c) => stockByCode[c]).filter(Boolean);
      } else if (isDomesticMacro) {
        tier = "macro";
        epistemicBadge = "宏观门控层（不推个股）";
        matchedStocks = [];
      }

      if (!isOverseasOnly) {
        matchedSectors.forEach((sec) => {
          const delta = sentiment === "bull" ? (isDirectCompany ? 2.0 : 1.0) : (sentiment === "bear" ? -1.8 : 0.4);
          sectorHeat[sec] = (sectorHeat[sec] || 0) + delta;
        });
      }

      const flashFullTime = `${item.date || "2026-12-08"} ${item.time || "--:--"}`;
      const temporalTag = quoteIsLive
        ? `盘中实时对齐（快讯 ${item.time} / 行情 ${quoteSyncTime}）`
        : `盘后静态复盘视角（快讯 ${item.time} vs 收盘快照 15:00，严禁事后伪共振归因）`;

      let gateTag = "盘面中性记录";
      let quantNote = "未命中A股特定上市公司或申万细分催化词，维持既定六维技术门控，不作牵强个股推荐。";

      if (tier === "overseas_isolated") {
        gateTag = "海外资讯隔离 · 不推A股";
        const maskHint = masked.length ? `（已自动拦截伪子串：${masked.map((m) => m.split("（")[0]).join("、")}）` : "";
        quantNote = `检测到海外/外盘主体（${overseasHits.slice(0, 3).join("、")}）且无A股公司直接订单或国内政策锚点${maskHint}。为杜绝跨市场强行拉郎配，本条不关联任何A股标的。`;
      } else if (regDirectNotices.length > 0 && sentiment === "bear") {
        gateTag = "G2 监管公告核验";
        quantNote = `触发法定监管台账核验：${regDirectNotices.join("；")}。严格按 G2 排雷纪律执行，严禁盲目抄底。`;
      } else if (tier === "macro") {
        gateTag = "G1 大盘门控参考";
        quantNote = gateOpen
          ? "属国内宏观/场内流动性资讯，仅作用于 G1 大盘总门控（当前上证守住MA20绿灯），不直接推导单只个股买点。"
          : "宏观消息面偏暖，但上证尚未收复 MA10/MA20 门控线，须等待指数确认后再评估个股。";
      } else if (sentiment === "bear") {
        gateTag = tier === "direct" ? "G2/Rule C 公司排雷" : "行业降温警示";
        const trapNames = matchedStocks.filter((s) => s.simCat === "trap" || s.simCat === "freeze").map((s) => s.name);
        quantNote = trapNames.length
          ? `风险排雷印证：${trapNames.join("、")} 当前已被量化门控列为回避/冻结状态，切勿在利空或退潮期接飞刀。`
          : "偏空或高标兑现信号；若持有相关标的，严格以 max(入场×93.5%, 0.98×MA20) 硬止损线防守。";
      } else if (tier === "direct" && sentiment === "bull") {
        const cleanTech = matchedStocks.filter((s) => s.allSix || (s.simCat === "watch" && s.gates && s.gates[4] && s.gates[4].pass));
        const highBiasOrTrap = matchedStocks.filter((s) => s.simCat === "trap" || s.simBias > 8.0);
        if (cleanTech.length) {
          gateTag = "公司直接催化 · 待盘口确认";
          quantNote = `快讯直接点名 ${cleanTech.map((s) => s.name).join("、")}，且日线处于多头回踩区间；须核实公告原文与次日开盘非一字涨停量价（${temporalTag}）。`;
        } else if (highBiasOrTrap.length) {
          gateTag = "公司消息 · 门控否决追涨";
          quantNote = `虽点名 ${highBiasOrTrap.map((s) => s.name).join("、")}，但该股当前处于高乖离或空头/亏损结构，技术门控一票否决，严禁借消息追高。`;
        } else {
          gateTag = "公司动态 · 维持观察";
          quantNote = `快讯直接提及 ${matchedStocks.map((s) => s.name).join("、")}，当前尚未进入 [-15%, -3.5%] 标准回踩击球带，仅作跟踪观察。`;
        }
      } else if (tier === "sector_clue") {
        gateTag = "行业线索 · 待查证";
        const secList = Array.from(matchedSectors).join("/");
        const refNames = matchedStocks.map((s) => `${s.name}(${s.simLabel})`).join("、");
        quantNote = `仅命中【${secList}】国内行业关键词，未点名具体上市公司，属于“值得查证的行业线索”而非“既定个股利好”。观察池同业代表（${refNames || "暂无"}）仍须严格按六道门与真实订单敞口独立核实。`;
      }

      const evidence = {
        tier,
        epistemicBadge,
        directTokens,
        sectorTokens,
        maskedExclusions: masked,
        overseasHits,
        domesticHits,
        bullHits,
        bearHits,
        temporalTag,
        flashTime: flashFullTime,
        quoteSyncTime
      };

      return Object.assign({}, item, {
        sentiment,
        sentLabel,
        tier,
        epistemicBadge,
        gateTag,
        quantNote,
        matchedStocks,
        matchedSectors: Array.from(matchedSectors),
        evidence
      });
    });

    const totalWeightedPolar = weightedBull + weightedBear;
    let tempScore = 50;
    if (totalWeightedPolar > 0) {
      tempScore = Math.round(Math.min(95, Math.max(12, 50 + ((weightedBull - weightedBear) / totalWeightedPolar) * 38)));
    }

    const topSectors = Object.entries(sectorHeat)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, score]) => ({ name, score: +score.toFixed(1) }));

    const resonanceStocks = [];
    const trapAlertStocks = [];
    const seenRes = new Set();
    const seenTrap = new Set();

    analyzed.forEach((fl) => {
      if (fl.sentiment === "bull" && (fl.tier === "direct" || fl.tier === "sector_clue")) {
        fl.matchedStocks.forEach((s) => {
          const qualifies = fl.tier === "direct"
            ? (s.simCat === "trig" || s.simCat === "watch")
            : Boolean(s.allSix);
          if (qualifies && !seenRes.has(s.code)) {
            seenRes.add(s.code);
            resonanceStocks.push({
              stock: s,
              tier: fl.tier,
              tierBadge: fl.tier === "direct" ? "公司直达" : "行业线索·待查",
              flashTime: fl.time,
              headline: fl.content.slice(0, 42) + "..."
            });
          }
        });
      } else if (fl.sentiment === "bear" && (fl.tier === "direct" || fl.tier === "sector_clue")) {
        fl.matchedStocks.forEach((s) => {
          if (!seenTrap.has(s.code)) {
            seenTrap.add(s.code);
            trapAlertStocks.push({
              stock: s,
              tierBadge: fl.tier === "direct" ? "公司排雷" : "行业降温",
              flashTime: fl.time,
              headline: fl.content.slice(0, 42) + "..."
            });
          }
        });
      }
    });

    return {
      items: analyzed,
      summary: {
        bullCount,
        bearCount,
        macroCount,
        isolatedCount,
        tempScore,
        topSectors,
        resonanceStocks: resonanceStocks.slice(0, 6),
        trapAlertStocks: trapAlertStocks.slice(0, 5)
      }
    };
  }

  const exported = {
    SEED_FLASHES,
    COMPOUND_EXCLUSIONS,
    OVERSEAS_MARKERS,
    GUARDED_SECTOR_MAP,
    maskExcludedCompounds,
    fetchMarketTelegraph,
    analyzeFlashes
  };

  if (typeof window !== "undefined") window.LanShuNews = exported;
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
})();
