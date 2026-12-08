"use strict";
(function () {
  const TOUR_STEPS = [
    {
      target: "#topGateBadge",
      view: "viewChart",
      badge: "第 1/9 课 · 大盘总阀门",
      mood: "calm",
      title: "大盘门控与 W 底双脚坐标",
      body: "波段交易先看天时。上证收复 MA20（3,601.14 点）亮右侧绿灯（总仓≤50%），微破 MA20 但守住 MA10 亮黄灯防守（总仓≤35%）；一旦收盘跌破 MA10 触发断路器强制空仓。若跌破 11 月 26 日左脚 3,455.04 点则 W 底结构证伪。"
    },
    {
      target: "#jin10TickerBar",
      view: "viewNews",
      badge: "第 2/9 课 · 金十快讯直连",
      mood: "smile",
      title: "金十市场快讯 + 新浪7×24同步量化研判",
      body: "新增金十数据与新浪 7×24 双通道实时电报台。系统不仅抓快讯，还会自动把每条电报映射到 30 个申万一级行业与 50 股波段池：只有“多头回踩就绪 + 利好催化”才标记共振；空头陷阱股即便出利好也提示严禁违纪追涨。"
    },
    {
      target: "#chartStage",
      view: "viewChart",
      badge: "第 3/9 课 · 东财级十字光标",
      mood: "smile",
      title: "四胶囊十字光标、分时双轴与 CYQ 筹码峰",
      body: "鼠标在图表滑动即可呼出专业四轴胶囊（左价格、右涨跌幅、下时间、副图量能）与多指标浮窗。切到「实时分时」看对称涨跌双轴与分时量柱；切回「日K波段」可叠加右侧红蓝筹码峰（获利盘 vs 套牢盘）及 MACD / RSI / KDJ / BIAS 副图。"
    },
    {
      target: "#paneLeft",
      view: "viewChart",
      badge: "第 4/9 课 · 50股全行业池",
      mood: "smile",
      title: "30 申万行业 50 股龙头池 + 任意代码接入",
      body: "观察池已由 34 股扩充至 50 只行业代表龙头（含建筑装饰金螳螂/中国建筑、军工中航沈飞、钢铁宝钢、免税中免、券商东财等），完整覆盖 30 个申万一级行业；顶部输入任意 6 位 A 股代码回车还能实时拉取 120 日前复权 K 线入池。"
    },
    {
      target: "#orderBookBox",
      view: "viewChart",
      badge: "第 5/9 课 · 微观盘口与逐笔",
      mood: "calm",
      title: "五档委比委差、涨跌停价与 B/S 分时成交",
      body: "右栏顶部新增委比、委差与涨跌停板价格，中部快照补齐均价（VWAP）、量比、振幅与外盘/内盘主动买卖对比，下方实时解析逐笔分时成交明细（红色 B↑ 代表主动吃卖盘外盘，绿色 S↓ 代表主动砸买盘内盘）。"
    },
    {
      target: "#execBoxCard",
      view: "viewChart",
      badge: "第 6/9 课 · 严格区分新买与守仓",
      mood: "warn",
      title: "6/6 新触发买点 vs 前序持仓守线 + 九因子质量分",
      body: "v2.2 彻底消除布尔门控歧义：只有 G1~G6 当日全绿才标「Rule A 实时达标(6/6)」；前几日买入、今日正常缩量整理的老仓独立标为「前序持仓守线」，同时用 0~100 九因子连续质量分与假阳性警示芯片识别冲高长上影诱多。"
    },
    {
      target: "#gateList",
      view: "viewChart",
      badge: "第 7/9 课 · 六道门+三质量因子",
      mood: "calm",
      title: "G1~G6 硬核验 + Q7~Q9 正交质量因子（点击单讲）",
      body: "硬门控过多会导致“连乘饥饿效应”，过少又会放进假突破。本系统将 G1 大盘、G2 排雷设为硬否决项，G3~G6 锁死趋势回踩买点，再引入 Q7 分时 VWAP 量比、Q8 K 线实体强度、Q9 ATR 波动安全垫做连续打分定仓位。"
    },
    {
      target: "#viewScreener",
      view: "viewScreener",
      badge: "第 8/9 课 · 全市场矩阵扫描",
      mood: "smile",
      title: "50 股九因子排序与假阳性核验矩阵",
      body: "在「全市场扫描(50)」视图中，可按 30 个申万行业过滤，或按「九因子质量分降序 / 低乖离优先 / RS20 超额 / 股息率」一键排序，每只股票右侧直接标出是否存在长上影诱多、RS20 脉冲虚高或周期底部 PE 失真。"
    },
    {
      target: "#viewBacktest",
      view: "viewBacktest",
      badge: "第 9/9 课 · 样本外实证检验",
      mood: "smile",
      title: "零未来函数回测与样本外冻结验证",
      body: "计入双边 0.30% 交易成本与 T+1 限制后，Rule A 全周期组合 +3.74%（跑赢上证 +15.58 个百分点），最差单笔仅 -6.56%；而抄底空头反抽（Rule B -23.22%）与追高脉冲（Rule C -25.61%）回撤均超 29%。纪律是波段生存的护城河。"
    }
  ];

  const GLOSSARY = {
    crosshair: {
      badge: "图表精讲 · 十字光标与筹码峰",
      mood: "smile",
      title: "如何用四胶囊十字光标与右侧 CYQ 筹码峰看支撑压力？",
      body: "滑动十字光标时，右侧筹码峰会动态回放至光标所在日期：收盘价下方红色条为「获利盘」，上方蓝色条为「套牢盘」，黄线为全市场平均持仓成本。当股价缩量回踩至下方密集筹码峰且获利盘维持 60% 以上时，支撑极强；若上方套牢峰厚重则反抽易受阻。"
    },
    jin10: {
      badge: "快讯联动 · 金十电报量化过滤",
      mood: "smile",
      title: "为什么不能看快讯直接追涨？技术门控优先于消息刺激",
      body: "散户亏钱常因看到突发利好就追进空头股或高乖离连板股。本终端把金十电报与六道门绑定：只有标本身处多头趋势且已完成 [-15%, -3.5%] 洗盘（G3/G4/G5 达标），快讯利好才构成高胜率右侧点火；若标的属 Rule C 或左侧空头，系统自动亮起「防诱多·忌违纪追涨」。"
    },
    falsepos: {
      badge: "量化进阶 · 六道门误判与排雷",
      mood: "warn",
      title: "警惕第一类错误（假买点）与第二类错误（漏好股）",
      body: "• 假阳性（I类错误）：① 冲高回落长上影仍收微阳混过 G6；② 20天前暴涨残余导致 RS20 虚高但主力已派发；③ 银行低波股回撤仅 -3.4% 擦边或微幅金叉假突破。\n• 假阴性（II类错误）：周期股底部拐点（如牧原股份）因过去12个月 TTM PE<0 被 G2 硬剔除。终端已通过 Q7~Q9 质量分与假阳性芯片实时提示。"
    },
    bias20: {
      badge: "指标精讲 · Bias20 乖离率",
      mood: "calm",
      title: "20 日乖离率 Bias20 = (现价 / MA20 - 1) × 100%",
      body: "衡量股价偏离 20 日均线成本的橡皮筋张力。Rule A 要求 Bias20 ≤ +8.0%，确保在均线附近低成本上车；一旦 Bias20 ≥ +22%，橡皮筋随时崩断，系统立即亮起 Rule C 红灯严禁追高。"
    },
    rules: {
      badge: "核心法则 · Rule A / B / C 区分",
      mood: "warn",
      title: "一眼分清：真买点 vs 下跌中继 vs 脉冲陷阱",
      body: "• Rule A（真波段）：多头趋势（MA20>MA50）回踩 -3.5%~-15% 后放量收阳上 MA5，低乖离介入。\n• Rule B（下跌中继）：空头排列（MA20<MA50）下的弱反抽受阻 MA20，抄底极易二次破位。\n• Rule C（脉冲陷阱）：Bias20≥22% 极端超买，或空头趋势单日暴拉≥4%，次日极易闷杀。"
    },
    orderbook: {
      badge: "盘口教学 · 五档、委比与外内盘",
      mood: "calm",
      title: "如何读懂五档盘口、委比与 B/S 分时逐笔？",
      body: "委比 = (五档买量 - 五档卖量) / 总挂单量，反映挂单意愿；但挂单可撤，真金白银看「外盘 B（主动吃卖盘）」与「内盘 S（主动砸买盘）」。右侧买点触发时，若外盘明显大于内盘且股价稳站分时均价线上方，说明主力真买而非虚假托单。"
    },
    vwap: {
      badge: "分时教学 · VWAP 均价线",
      mood: "calm",
      title: "实时分时图中的黄线（VWAP 成交量加权均价）",
      body: "VWAP 代表当天所有买入资金的平均持仓成本。盘中股价稳站在黄线上方、回踩黄线缩量不破，属日内多头控盘（Q7 达标）；若冲高后全天被黄线压制，哪怕日线微红也属于日内派发，应推迟买入。"
    },
    wbottom: {
      badge: "战略视角 · W 底与制度底",
      mood: "smile",
      title: "社保入场制度底 ≠ 闭眼满仓，按大盘门控动态控仓",
      body: "政治局稳市定调与社保基金权益上限 40% 构筑了中期制度底；技术上左脚 3,455.04 与颈线 3,674.49 构成标准箱体。站稳 MA20 给 50% 仓位上限，放量突破 3,674.49 颈线再升至 75%，跌破 MA10 断路器果断收缩防守。"
    },
    stoploss: {
      badge: "风控铁律 · 双轨硬止损",
      mood: "warn",
      title: "参考硬止损 = max(入场价×93.5%, 0.98×MA20)",
      body: "量化波段胜率约 50%~55%，盈利核心靠“截断亏损、让利润奔跑”。双轨止损保证单笔最坏亏损锁死在 -6.5% 以内，且一旦有效跌破 0.98×MA20 趋势生命线立即离场，绝不把短波段熬成深套股东。"
    },
    rsi: {
      badge: "指标精讲 · Wilder RSI(6,12,14,24)",
      mood: "smile",
      title: "为什么必须用 Wilder RMA 算法而非普通 SMA 算 RSI？",
      body: "同花顺与东财标准 RSI 采用 Wilder 指数平滑（α=1/N），对前序趋势有记忆权重。本终端副图同步绘制 RSI6（短线脉冲）、RSI12（副确认）、RSI14（核心击球区 42~65）与 RSI24（中期多空分水岭 50）：RSI14 落在 42~65 且 RSI6 上穿 RSI12 时右侧胜率最高，RSI6>80 则提示短线过热忌追。"
    },
    lotfee: {
      badge: "实盘账本 · 5元底佣与整笔保本价",
      mood: "calm",
      title: "为什么 100 股碎单分批建仓会把成本垫高 0.05 元/股？",
      body: "A股多数券商默认执行「单笔佣金不足 5 元按 5 元收取」。以许继电气 3 笔 100 股买入（26.42 + 26.15 + 26.15）为例：裸均价为 26.24 元，但 3 次触发 5 元底佣共 15 元，实盘持仓成本升至 26.29 元/股；卖出 300 股还需计入 0.05% 印花税（约 3.95 元）+ 卖出 5 元底佣 + 沪市过户费，因此整笔真实保本价为 26.32 元/股。"
    },
    G1: {
      badge: "门控 G1 · 大盘环境否决项",
      mood: "calm",
      title: "G1 大盘门控：覆巢之下不开新仓",
      body: "要求上证指数 ≥ MA20，或 ≥ MA10 且 MA5 ≥ MA10。12 月 8 日两市成交 1.56 万亿元助推上证收涨 +1.08% 报 3,639.59 点（稳站 MA20 3,601.14 点上方），G1 处于右侧绿灯通行状态。"
    },
    G2: {
      badge: "门控 G2 · 排雷与盈利否决项",
      mood: "warn",
      title: "G2 基本面与解禁排雷（注意周期股 II 类误差）",
      body: "硬性剔除 ST 股、TTM PE ≤ 0 亏损股及 10 日内巨额解禁股（如交通银行）。注：对强周期反转龙头（如生猪养殖底部牧原股份），静态 TTM PE 会滞后误判，升级方向是引入扣非单季环比转正或行业 PB 分位修正。"
    },
    G3: {
      badge: "门控 G3 · 中期均线多头",
      mood: "calm",
      title: "G3 均线多头结构：MA20 > MA50 且 MA50 斜率≥-0.05",
      body: "确保标的处于中期上升通道。若 MA20 仅高出 MA50 不足 0.5% 且季线仍在下行（如金叉初成阶段），终端会标出「均线擦边」提示，防止震荡市假金叉磨损。"
    },
    G4: {
      badge: "门控 G4 · 相对超额强度",
      mood: "smile",
      title: "G4 相对超额门控：RS20 > 0%（警惕脉冲残余）",
      body: "要求过去 20 日跑赢上证综指。但若某股 18 天前连拉涨停、近两周阴跌，RS20 仍可能虚高为正；因此必须结合 Q7/Q8 与 Bias20 过滤前序脉冲派发股。"
    },
    G5: {
      badge: "门控 G5 · 安全回踩深度",
      mood: "calm",
      title: "G5 近 3 日回踩深度：[-15.5%, -3.5%]",
      body: "回撤不足 -3.5% 直接追买盈亏比差；回撤深于 -15.5% 则趋势受损。进阶优化建议：用 1.2~3.0 倍 ATR14 波动率替代固定百分比，避免低波红利股因只回撤 -2.8% 而长期漏买。"
    },
    G6: {
      badge: "门控 G6 · 右侧阳线确认",
      mood: "smile",
      title: "G6 右侧转强：收阳≥+0.5% 站上 MA5 且 Bias20≤+8%",
      body: "回踩到位后绝不左侧猜底，等企稳阳线站回 MA5 再右侧跟进；同时必须核对 Q8 收盘实体强度，剔除冲高 +4% 尾盘回落至 +0.6% 的长上影假阳线。"
    },
    Q7: {
      badge: "质量因子 Q7 · 分时 VWAP 与量比",
      mood: "smile",
      title: "Q7 量价微观确认：站上分时均价线且温和放量",
      body: "真突破要求现价稳站在当日 VWAP 均价线上方，且量比落在 0.85~3.6 健康区间（既非无量虚拉，亦非天量滞涨对倒）。"
    },
    Q8: {
      badge: "质量因子 Q8 · K 线实体强度",
      mood: "calm",
      title: "Q8 收盘强度 = (收盘-最低)/(最高-最低)，防长上影诱多",
      body: "专门克制 G6 的第一类假阳性错误：若上影线占全天振幅超过 52%，说明上方抛压沉重、多头尾盘溃退，九因子质量分会自动扣减并亮黄牌警示。"
    },
    Q9: {
      badge: "质量因子 Q9 · ATR 波动与安全垫",
      mood: "calm",
      title: "Q9 14日真实波幅 ATR 与红利估值安全垫",
      body: "ATR14 决定了单票仓位上限：低波红利蓝筹（ATR<2.5%）可给足 15% 标准仓位，高弹性科创/创业板标的（ATR>3.8%）自动提示压缩至 ≤10% 等风险头寸。"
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
      <path d="M 12 58 C 14 47, 23 45, 32 45 C 41 45, 50 47, 52 58" fill="#23262E"/>
      <polygon points="27,45 32,54 37,45" fill="#FCFBF7"/>
      <polygon points="30.5,47 33.5,47 34.5,58 29.5,58" fill="#BD4B2A"/>
      <circle cx="18.5" cy="32" r="2.6" fill="#F2D2B6" stroke="#8C6B52" stroke-width="0.8"/>
      <circle cx="45.5" cy="32" r="2.6" fill="#F2D2B6" stroke="#8C6B52" stroke-width="0.8"/>
      <rect x="20" y="16" width="24" height="29" rx="11.5" fill="#F5D7BC" stroke="#8C6B52" stroke-width="0.9"/>
      <path d="M 19.5 26 C 19 16, 26 13, 33 13.5 C 40 13.5, 45 17, 44.5 26 C 43 20.5, 38 18.5, 30 19 C 24 19.5, 21 22, 19.5 26 Z" fill="#2C2A28"/>
      <path d="${browL}" fill="none" stroke="#2C2A28" stroke-width="1.3" stroke-linecap="round"/>
      <path d="${browR}" fill="none" stroke="#2C2A28" stroke-width="1.3" stroke-linecap="round"/>
      <rect x="21.5" y="27.8" width="8.5" height="6.2" rx="1.8" fill="rgba(255,255,255,0.45)" stroke="#1C1915" stroke-width="1.3"/>
      <rect x="34" y="27.8" width="8.5" height="6.2" rx="1.8" fill="rgba(255,255,255,0.45)" stroke="#1C1915" stroke-width="1.3"/>
      <line x1="30" y1="30.8" x2="34" y2="30.8" stroke="#1C1915" stroke-width="1.2"/>
      <circle cx="25.8" cy="30.9" r="1.25" fill="#1C1915"/>
      <circle cx="38.2" cy="30.9" r="1.25" fill="#1C1915"/>
      <path d="M 32 31.5 L 31.2 36.2 L 33 36.5" fill="none" stroke="#9C785E" stroke-width="1" stroke-linecap="round"/>
      <path d="${mouthPath}" fill="none" stroke="#8F3A24" stroke-width="1.55" stroke-linecap="round"/>
    </svg>`;
  }

  function diagnoseStock(s, sim) {
    if (!s) return GLOSSARY.wbottom;
    const isHighDiv = s.div_yield >= 3.0;
    const floorMa20 = +(0.98 * s.simMa20).toFixed(2);
    const stopPx = +Math.max(s.px * 0.935, floorMa20).toFixed(2);
    const flagLine = s.fpFlags && s.fpFlags.length ? `（九因子质量分 ${s.qScore}/100，核验：${s.fpFlags[0].text}）` : "";

    if (s.code === "688121") {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "warn",
        title: "退市风险对照样本：远离绩差退市红线！",
        body: "触及财务与市值退市红线的标的坚决不碰，保留在池内仅作零幸存者偏差回测对照。"
      };
    }
    if (s.pe < 0 && s.simMa20 > s.ma50 && s.div_yield >= 2.0) {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "warn",
        title: "典型 II 类漏判辨析：多头趋势但 TTM PE 为负",
        body: `${s.name} 中期 MA20(${s.simMa20.toFixed(2)}) > MA50(${s.ma50.toFixed(2)}) 走好且股息率 ${s.div_yield.toFixed(2)}%，但因周期底部过去四季累计 PE(${s.pe.toFixed(1)}x) 为负被 G2 硬拦截。这属于养殖/周期龙头拐点期的典型第二类假阴性样本，实盘可结合单季扣非现金流单独设周期白名单。`
      };
    }
    if (s.simRuleC || s.pe < 0) {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "warn",
        title: `${s.pe < 0 ? "亏损股排雷拦截" : "极端高乖离警报"} · 严禁追高或盲目抄底`,
        body: `${s.name} 现价 ${s.px.toFixed(2)} 元，Bias20 乖离率 ${s.simBias >= 0 ? "+" : ""}${s.simBias.toFixed(1)}%${s.pe < 0 ? `，处于亏损状态（PE ${s.pe.toFixed(1)}x）` : ""}。缺乏盈利安全垫的题材爆炒或空头急拉极易次日闷杀，系统已红灯拦截。`
      };
    }
    if (s.allSix) {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "smile",
        title: `好股右侧买点实时达标（6/6 全绿 · Q${s.qScore}分）`,
        body: `${s.name} 动态 PE ${s.pe.toFixed(1)}x${isHighDiv ? `、股息率 ${s.div_yield.toFixed(2)}%` : ""}，MA20(${s.simMa20.toFixed(2)}) > MA50(${s.ma50.toFixed(2)}) 多头排列，完成洗盘后收阳站回 MA5，乖离率仅 ${s.simBias.toFixed(1)}%${flagLine}。可在大盘 ${sim.posCap} 上限内分批配置，硬止损锁在 ${stopPx.toFixed(2)} 元。`
      };
    }
    if (s.isHoldingGuard) {
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "smile",
        title: `前序买点老仓守线中（Q${s.qScore}分 · 新仓勿追）`,
        body: `${s.name} 属于前几日已触发 Rule A 的持仓标的，现价 ${s.px.toFixed(2)} 元稳守 0.98×MA20 生命线之上${flagLine}。今日未出新开仓突破信号，老仓以 ${stopPx.toFixed(2)} 元做移动止损安心让利润奔跑，空仓者等下次缩量回踩。`
      };
    }
    if (s.simCat === "watch") {
      const ready = s.gates[4] && s.gates[4].pass;
      return {
        badge: `大霄诊股 · ${s.name}(${s.code})`,
        mood: "calm",
        title: ready ? "好股回踩已就位 · 只等右侧放量阳线" : "多头好股莫追高 · 耐心等缩量回踩",
        body: ready
          ? `${s.name}（PE ${s.pe.toFixed(1)}x，股息 ${s.div_yield.toFixed(2)}%）近 3 日回撤 ${s.simMinDd3.toFixed(1)}% 已充分洗去浮筹${flagLine}。盯紧盘中何时放量收阳（≥+0.5%）站上 MA5(${s.simMa5.toFixed(2)} 元) 且站稳分时 VWAP 即可右侧跟进。`
          : `${s.name} 多头趋势完好${flagLine}，但近 3 日回撤仅 ${s.simMinDd3.toFixed(1)}%（未达 -3.5% 洗盘标准）。好股票也要买在好位置，耐心等回踩 MA20(${s.simMa20.toFixed(2)} 元) 击球带。`
      };
    }
    return {
      badge: `大霄诊股 · ${s.name}(${s.code})`,
      mood: "calm",
      title: s.unlock_freeze ? "限售解禁冻结窗口 · 暂缓开仓" : "结构修复磨底期 · 多看少动",
      body: s.unlock_freeze
        ? `${s.name} 临近大额限售解禁窗口，前后 10 个交易日硬性冻结新开仓，待解禁落地守稳 MA20 再评估。`
        : `${s.name} 当前处于均线修复阶段（MA20 ${s.simMa20.toFixed(2)} vs MA50 ${s.ma50.toFixed(2)}）${flagLine}，左侧筑底期最忌重仓抢跑，等均线多头发散走顺后再做右侧波段。`
    };
  }

  const coachState = {
    enabled: false,
    mode: "tour",
    stepIdx: 0,
    dictKey: "crosshair",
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
      return GLOSSARY[coachState.dictKey] || GLOSSARY.crosshair;
    }
    if (app) {
      const sim = app.getSim();
      const st = app.getState();
      const stock = sim.stocks.find((x) => x.code === st.selectedStock) || sim.stocks[0];
      return diagnoseStock(stock, sim);
    }
    return GLOSSARY.crosshair;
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

    document.getElementById("topGateBadge").addEventListener("click", () => explainTopic("wbottom", "#topGateBadge"));
    document.getElementById("jin10TickerBar").addEventListener("click", () => explainTopic("jin10", "#jin10TickerBar"));
    document.getElementById("orderBookBox").addEventListener("click", () => explainTopic("orderbook", "#orderBookBox"));
    document.getElementById("execBoxCard").addEventListener("click", () => explainTopic("falsepos", "#execBoxCard"));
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
