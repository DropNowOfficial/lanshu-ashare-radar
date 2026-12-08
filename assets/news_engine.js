"use strict";
(function () {
  // 100% tool-verified 2026-12-08 & 12-07 macro & A-share flashes (offline seed & anchor baseline)
  const SEED_FLASHES = [
    {
      id: "seed_1208_1309",
      time: "13:09:15",
      date: "2026-12-08",
      source: "金十/每经电报",
      important: true,
      content: "【午后科技成长全线走强】深成指午后涨幅扩大至2%，创业板指一度涨2.50%，贵金属、半导体设备、人形机器人(物理AI)、国防军工领涨，全市场近5100只个股上涨。",
      url: "https://www.nbd.com.cn/articles/2026-12-08/4672553.html"
    },
    {
      id: "seed_1208_1308",
      time: "13:08:22",
      date: "2026-12-08",
      source: "金十市场快讯",
      important: true,
      content: "【沪深两市成交额突破1万亿元】截至13:08，沪深两市成交额突破10000亿元，较上日此时放量超100亿元，增量资金回流助推上证收复MA20(3602点)切换右侧绿灯。",
      url: "https://www.nbd.com.cn/articles/2026-12-08/4672552.html"
    },
    {
      id: "seed_1208_1208",
      time: "12:08:40",
      date: "2026-12-08",
      source: "金十宏观数据",
      important: true,
      content: "【海关总署：前11个月我国进出口总值同比增长20.8%】前11个月我国货物贸易进出口总值49.8万亿元，其中出口28.87万亿元(+18.1%)，进口20.93万亿元(+24.6%)，机电出海与航运景气度超预期。",
      url: "https://www.cls.cn/detail/2555833"
    },
    {
      id: "seed_1208_1134",
      time: "11:34:10",
      date: "2026-12-08",
      source: "新浪7×24快讯",
      important: false,
      content: "【两融活跃度升温】融资保证金比例调整政策落地首周，A股融资余额单周大幅增加784.64亿元，互联网券商与硬科技龙头获杠杆资金净买入。",
      url: "https://tags.sina.com.cn/finance_agu"
    },
    {
      id: "seed_1208_1130",
      time: "11:30:05",
      date: "2026-12-08",
      source: "财联社/金十",
      important: false,
      content: "【午评：科创50半日大涨超3%】早盘半日两市成交额9614亿元，晶圆代工、半导体设备与工控自动化板块持续走强，国有大型银行股高位小幅回落。",
      url: "https://www.cls.cn/detail/2555796"
    },
    {
      id: "seed_1208_1016",
      time: "10:16:30",
      date: "2026-12-08",
      source: "金十行业快讯",
      important: false,
      content: "【第十六届中国航展催化军工与大消费】珠海航展(12月7日至13日)集中展示新一代航空装备，国防军工盘中拉升；同时免税、连锁酒店与白电等促消费主线保持活跃。",
      url: "https://www.chnfund.com/article/AR8b82b400-7f16-9b38-ef8e-3a25658c5cbc"
    },
    {
      id: "seed_1208_0942",
      time: "09:42:18",
      date: "2026-12-08",
      source: "金十数据",
      important: true,
      content: "【央行连续第25个月增持黄金】储备资产结构持续优化，叠加美联储12月8日至9日议息窗口开启，黄金及铜矿龙头早盘获资金净流入。",
      url: "https://www.cls.cn/subject/1103"
    },
    {
      id: "seed_1208_0934",
      time: "09:34:50",
      date: "2026-12-08",
      source: "金十风险排雷",
      important: true,
      content: "【高标退潮警示：量子科技概念早盘震荡下挫】前期连板高乖离题材遭遇获利盘集中兑现，抗量子密码与部分纯题材亏损股早盘大幅回调甚至触及跌停。",
      url: "https://www.cls.cn/detail/2555649"
    },
    {
      id: "seed_1207_2030",
      time: "20:30:00",
      date: "2026-12-07",
      source: "金十政经要闻",
      important: true,
      content: "【中央政治局会议部署2027年经济工作】会议明确提出“完善资本市场稳市机制”，配合社保基金权益配置上限40%新规，夯实A股中期制度底支撑。",
      url: "https://news.ifeng.com/c/8yVJGVX0KAb"
    }
  ];

  // Keyword -> Shenwan Sector & Representative Wave-Pool Stocks mapping
  const SECTOR_MAP = [
    { kw: ["半导体", "芯片", "晶圆", "科创50", "光刻", "封测"], sector: "电子", codes: ["688981", "002371"] },
    { kw: ["光模块", "光芯片", "算力", "通信", "运营商", "5G"], sector: "通信", codes: ["600941", "300308", "688498"] },
    { kw: ["机器人", "物理AI", "执行器", "热管理", "白电", "家电"], sector: "家用电器", codes: ["000333", "002050"] },
    { kw: ["工控", "自动化", "工程机械", "装备"], sector: "机械设备", codes: ["300124", "600031"] },
    { kw: ["黄金", "贵金属", "铜", "稀土", "有色"], sector: "有色金属", codes: ["601899", "600111"] },
    { kw: ["军工", "航展", "航空", "战机", "航天"], sector: "国防军工", codes: ["600760"] },
    { kw: ["券商", "融资余额", "两融", "成交额突破", "稳市", "保险", "社保"], sector: "非银金融", codes: ["300059", "600030", "601318"] },
    { kw: ["银行", "降准", "LPR", "息差", "信贷"], sector: "银行", codes: ["600036", "601328"] },
    { kw: ["医药", "医疗器械", "创新药", "CXO", "集采"], sector: "医药生物", codes: ["300760", "600276", "603259"] },
    { kw: ["免税", "零售", "百货"], sector: "商贸零售", codes: ["601888"] },
    { kw: ["酒店", "旅游", "文旅", "出行", "餐饮"], sector: "社会服务", codes: ["600754"] },
    { kw: ["白酒", "茅台", "乳品", "食品饮料"], sector: "食品饮料", codes: ["000858", "600519", "600887"] },
    { kw: ["美妆", "护肤", "化妆品"], sector: "美容护理", codes: ["603605"] },
    { kw: ["出口", "进出口", "海关", "航运", "集运", "港口"], sector: "交通运输", codes: ["601919", "600660"] },
    { kw: ["电网", "特高压", "储能", "光伏", "逆变器", "锂电", "电池"], sector: "电力设备", codes: ["000400", "300274", "300750"] },
    { kw: ["量子", "抗量子", "软件", "昇腾"], sector: "计算机", codes: ["603232", "002261"] },
    { kw: ["原油", "石油", "油气"], sector: "石油石化", codes: ["601857"] },
    { kw: ["煤炭", "动力煤", "电价", "水电"], sector: "煤炭/公用事业", codes: ["601088", "600900"] },
    { kw: ["基建", "建筑", "装修", "公装", "建材"], sector: "建筑装饰", codes: ["601668", "002081", "002372"] },
    { kw: ["房地产", "地产", "房价", "保交楼"], sector: "房地产", codes: ["000002"] },
    { kw: ["钢铁", "钢材", "板材"], sector: "钢铁", codes: ["600019"] },
    { kw: ["生猪", "猪价", "养殖", "农业"], sector: "农林牧渔", codes: ["002714"] },
    { kw: ["游戏", "版号", "短剧", "传媒"], sector: "传媒", codes: ["002555"] },
    { kw: ["造纸", "纸浆", "轻工"], sector: "轻工制造", codes: ["002078"] },
    { kw: ["服装", "纺织", "男装"], sector: "纺织服饰", codes: ["600398"] },
    { kw: ["整车", "新能源车", "汽车玻璃"], sector: "汽车", codes: ["002594", "600660"] }
  ];

  const BULL_WORDS = ["突破", "放量", "增长", "同比增", "大涨", "领涨", "走强", "拉升", "增持", "净流入", "净买入", "稳市", "超预期", "获批", "中标", "新高", "回暖", "利好", "活跃", "增加", "上调", "红利"];
  const BEAR_WORDS = ["跌停", "下挫", "重挫", "跳水", "减持", "亏损", "立案", "警示", "退市", "解禁", "违约", "下调", "缩量", "破位", "流出", "回落", "大跌", "风险", "冻结", "闷杀"];
  const MACRO_WORDS = ["央行", "美联储", "政治局", "海关总署", "进出口", "融资余额", "社融", "PMI", "CPI", "GDP", "成交额", "国债", "汇率", "议息", "社保"];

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

  async function fetchJin10Live() {
    if (!window.LanShuFeed || !window.LanShuFeed.injectScript) throw new Error("no_loader");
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
    if (!window.LanShuFeed || !window.LanShuFeed.injectScript) throw new Error("no_loader");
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
                    const m = String(st.symbol || st.code || "").match(/\d{6}/);
                    if (m) extCodes.push(m[0]);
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
    const results = await Promise.allSettled([fetchJin10Live(), fetchSina7x24()]);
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
        provider: "2026-12-08 核验快讯基线",
        items: SEED_FLASHES.slice()
      };
    }
    const seen = new Set();
    const dedup = [];
    merged.concat(SEED_FLASHES.slice(0, 4)).forEach((it) => {
      const key = it.content.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "").slice(0, 22);
      if (seen.has(key)) return;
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

  function analyzeFlashes(rawItems, simStocks, gateOpen) {
    const stockByCode = {};
    (simStocks || []).forEach((s) => { stockByCode[s.code] = s; });

    let bullCount = 0;
    let bearCount = 0;
    let macroCount = 0;
    const sectorHeat = {};

    const analyzed = (rawItems || SEED_FLASHES).map((item) => {
      const txt = item.content || "";
      let bullHits = 0;
      let bearHits = 0;
      let isMacro = false;

      BULL_WORDS.forEach((w) => { if (txt.includes(w)) bullHits++; });
      BEAR_WORDS.forEach((w) => { if (txt.includes(w)) bearHits++; });
      MACRO_WORDS.forEach((w) => { if (txt.includes(w)) isMacro = true; });

      let sentiment = "neutral";
      let sentLabel = "市场动态";
      if (bearHits > bullHits && bearHits >= 1) {
        sentiment = "bear";
        sentLabel = "风险排雷";
        bearCount++;
      } else if (bullHits > bearHits && bullHits >= 1) {
        sentiment = "bull";
        sentLabel = isMacro ? "宏观利好" : "利好催化";
        bullCount++;
      } else if (isMacro) {
        sentiment = "macro";
        sentLabel = "宏观流动性";
        macroCount++;
      }

      const matchedCodes = new Set(Array.isArray(item.extCodes) ? item.extCodes.filter((c) => stockByCode[c]) : []);
      const matchedSectors = new Set();

      (simStocks || []).forEach((s) => {
        if (txt.includes(s.name) || txt.includes(s.code)) {
          matchedCodes.add(s.code);
          matchedSectors.add(s.sw_industry);
        }
      });

      SECTOR_MAP.forEach((rule) => {
        if (rule.kw.some((k) => txt.includes(k))) {
          matchedSectors.add(rule.sector);
          rule.codes.forEach((c) => { if (stockByCode[c]) matchedCodes.add(c); });
        }
      });

      matchedSectors.forEach((sec) => {
        const delta = sentiment === "bull" ? 2 : (sentiment === "bear" ? -1.5 : 0.8);
        sectorHeat[sec] = (sectorHeat[sec] || 0) + delta;
      });

      const matchedStocks = Array.from(matchedCodes).slice(0, 4).map((c) => stockByCode[c]).filter(Boolean);

      let gateTag = "盘面扫描";
      let quantNote = "常规市场资讯，维持原定六维门控纪律。";
      if (isMacro && (txt.includes("万亿") || txt.includes("稳市") || txt.includes("融资") || txt.includes("降准"))) {
        gateTag = "G1 大盘门控强化";
        quantNote = gateOpen
          ? "增量流动性与制度底共振，强化 G1 大盘开门信号，允许右侧达标股在仓位上限内分批执行。"
          : "宏观释放暖意，但须等待上证指数在分时均价线上方收复 MA10/MA20 后方可解除断路器。";
      } else if (sentiment === "bear") {
        gateTag = "G2/Rule C 排雷拦截";
        const trapNames = matchedStocks.filter((s) => s.simCat === "trap").map((s) => s.name);
        quantNote = trapNames.length
          ? `与量化排雷高度一致：${trapNames.join("、")} 已被 G2/Rule C 标记为高危回避，严禁在利空或退潮期接飞刀。`
          : "利空或高标兑现信号，若关联持仓股跌破 max(入场×93.5%, 0.98×MA20) 硬止损须无条件离场。";
      } else if (sentiment === "bull" && matchedStocks.length) {
        const readyOrTrig = matchedStocks.filter((s) => s.simCat === "trig" || (s.simCat === "watch" && s.gates && s.gates[4] && s.gates[4].pass));
        const highBiasOrTrap = matchedStocks.filter((s) => s.simCat === "trap" || s.simBias > 8.0);
        if (readyOrTrig.length) {
          gateTag = "G4/G6 技术+消息共振";
          quantNote = `优先关注 ${readyOrTrig.map((s) => `${s.name}(${s.simLabel})`).join("、")}：多头回踩充分且获快讯催化，盈亏比最优。`;
        } else if (highBiasOrTrap.length) {
          gateTag = "防诱多 · 忌违纪追涨";
          quantNote = `虽有行业催化，但 ${highBiasOrTrap.map((s) => s.name).join("、")} 处于左侧空头或乖离偏高，严禁借消息突破纪律追涨。`;
        } else {
          gateTag = "G4 行业景气催化";
          quantNote = `催化 ${Array.from(matchedSectors).join("/")} 相对强度(RS20)，等待关联多头股缩量回踩 [-15%, -3.5%] 击球区。`;
        }
      }

      return Object.assign({}, item, {
        sentiment,
        sentLabel,
        gateTag,
        quantNote,
        matchedStocks,
        matchedSectors: Array.from(matchedSectors)
      });
    });

    const totalPolar = Math.max(1, bullCount + bearCount);
    const tempScore = Math.round(Math.min(95, Math.max(12, 50 + ((bullCount - bearCount) / totalPolar) * 38)));
    const topSectors = Object.entries(sectorHeat)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, score]) => ({ name, score: +score.toFixed(1) }));

    const resonanceStocks = [];
    const trapAlertStocks = [];
    const seenRes = new Set();
    const seenTrap = new Set();
    analyzed.forEach((fl) => {
      if (fl.sentiment === "bull") {
        fl.matchedStocks.forEach((s) => {
          if ((s.simCat === "trig" || s.simCat === "watch") && !seenRes.has(s.code)) {
            seenRes.add(s.code);
            resonanceStocks.push({ stock: s, flashTime: fl.time, headline: fl.content.slice(0, 42) + "..." });
          }
        });
      } else if (fl.sentiment === "bear") {
        fl.matchedStocks.forEach((s) => {
          if (!seenTrap.has(s.code)) {
            seenTrap.add(s.code);
            trapAlertStocks.push({ stock: s, flashTime: fl.time, headline: fl.content.slice(0, 42) + "..." });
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
        tempScore,
        topSectors,
        resonanceStocks: resonanceStocks.slice(0, 6),
        trapAlertStocks: trapAlertStocks.slice(0, 5)
      }
    };
  }

  window.LanShuNews = {
    SEED_FLASHES,
    fetchMarketTelegraph,
    analyzeFlashes
  };
})();
