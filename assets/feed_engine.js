"use strict";
(function () {
  // 证券身份只认 symbol_resolver.js 这一份实现：浏览器里它先于本文件加载，Node 里直接 require。
  // 约定：裸 6 位码一律是个股/基金；指数必须带交易所前缀（sh000001、sz399001、sz399006、sh000300）。
  const SYM = (typeof window !== "undefined" && window.GuanChaoSymbols)
    || (typeof globalThis !== "undefined" && globalThis.GuanChaoSymbols)
    || (typeof require === "function" ? require("./symbol_resolver.js") : null);
  if (!SYM) throw new Error("feed_engine.js: symbol_resolver.js must be loaded first");
  function isIndexSym(v) {
    const r = SYM.resolveCanonicalSymbol(String(v == null ? "" : v).trim());
    return r.ok && r.kind === "index";
  }

  /* 监管状态与易混代码核验档案。档案里的收盘价字段（close1208 等）是 LEDGER_DAY 那天的收盘，不是实时价。 */
  const LEDGER_DAY = "2026-12-08";
  const LEDGER_PREV_DAY = "2026-12-07";
  /* 已排期的市场事件（调样生效、大额解禁）。页面只显示 until 还没过的，过期的自己消失。 */
  const EVENT_CALENDAR = [
    { d: "12-11", until: "2026-12-11", t: "沪深300 / 科创50 / 中证A500 收盘后被动调仓生效（约 1.72 万亿）", tag: "调样兑现" },
    { d: "12-17", until: "2026-12-17", t: "交通银行 131.78 亿股（约 1,188.69 亿）定增解禁", tag: "解禁" },
    { d: "12-28", until: "2026-12-28", t: "国际复材约 441.6 亿解禁，另有 12 只解禁比例超 70% 的小盘股", tag: "月末流动性" }
  ];
  const REGULATORY_LEDGER = {
    "000877": {
      code: "000877",
      name: "ST天山",
      formerNames: ["天山股份"],
      sw_industry: "建筑材料",
      sector: "建筑材料-水泥(已戴帽ST)",
      board: "主板(±10%·ST新规)",
      regStatus: "ST_ACTIVE",
      regBadge: "已戴帽 ST（既成事实）",
      regLevel: "danger",
      eventDate: "2026-12-04",
      noticeDate: "2026-12-02",
      close1208: 2.30,
      prev1208: 2.25,
      pct1208: 2.22,
      pe1208: -1.49,
      div1208: 0,
      dailyLimitPct: 10,
      summary: "2026-12-02收到新疆证监局《行政处罚事先告知书》（〔2026〕4号），涉2024年年报财务指标虚假记载，拟合计罚款450万元；未触及重大违法强制退市。12-03停牌1天，12-04起复牌并正式更名为「ST天山」。按2026-07-06沪深主板新规，主板ST股日涨跌幅限制统一为10%。",
      elderPlain: "天山股份在12月4日已经正式戴上ST帽子改名「ST天山」了（不是“可能戴帽”，是已经戴上了）。虽然不至于强制退市，每天涨跌停还是10%，但咱们稳健养老钱绝不碰ST风险股。",
      pitfall: "严禁将12-04已落地的ST写成“可能被ST”；严禁误用已废止的主板ST 5%旧涨跌停规则。",
      sourceUrl: "https://m.10jqka.com.cn/20261202/c682472190.shtml"
    },
    "688246": {
      code: "688246",
      name: "嘉和美康",
      formerNames: [],
      sw_industry: "计算机",
      sector: "计算机-医疗信息化(立案调查中)",
      board: "科创板(±20%)",
      regStatus: "INVESTIGATING_NON_ST",
      regBadge: "证监会立案调查中（尚非ST）",
      regLevel: "danger",
      eventDate: "2026-12-01",
      noticeDate: "2026-12-01",
      close1208: 10.40,
      prev1208: 9.71,
      pct1208: 7.11,
      pe1208: -7.22,
      div1208: 0,
      dailyLimitPct: 20,
      summary: "2026-12-01收到中国证监会《立案告知书》（涉嫌信息披露违法违规）。公司虽于2025-04-30更正过2022-2023年成本确认与存货跌价差错（11-20上交所通报批评），但前期差错更正绝不等于立案结案；截至2026-12-08尚未收到处罚事先告知书，亦未被实施ST。",
      elderPlain: "嘉和美康12月1日刚被证监会正式立案调查。它现在名字还没带ST，但以前改过财报错账不代表调查结束了，结论没出来前千万别去抄底博反弹。",
      pitfall: "严禁把“2025年4月前期会计差错更正”误判为本次证监会立案已结案，亦严禁提前误标为ST。",
      sourceUrl: "http://www.cb.com.cn/index/show/kx/cv/cv135750751555"
    },
    "300878": {
      code: "300878",
      name: "维康药业",
      formerNames: [],
      sw_industry: "医药生物",
      sector: "医药生物-现代中药(旧案已结案)",
      board: "创业板(±20%)",
      regStatus: "PENALTY_CLOSED",
      regBadge: "旧案已正式处罚结案（非未结案）",
      regLevel: "warn",
      eventDate: "2025-07-10",
      noticeDate: "2024-12-27",
      close1208: 32.10,
      prev1208: 30.85,
      pct1208: 4.05,
      pe1208: -36.90,
      div1208: 0,
      dailyLimitPct: 20,
      summary: "2024-12-27立案调查已于2025-07-10收到浙江证监局正式《行政处罚决定书》（〔2025〕16号），因关联方非经营性资金占用未披露等事项，公司被罚500万元（含个人合计1,600万元）。监管调查已正式结案，但当前TTM业绩仍亏损，由G2盈利门槛常规拦截。",
      elderPlain: "维康药业去年的立案调查，今年7月10日就已经正式罚完500万结案了，不能再当成“还没结案的悬雷”；不过这家公司目前账面还在亏损，咱们按规矩先观望不买。",
      pitfall: "严禁将2025-07-10已下发正式《行政处罚决定书》的旧案误标为“立案未结案”。",
      sourceUrl: "https://finance.cnr.cn/cjgs/20250712/t20250712_527258443.shtml"
    },
    "920593": {
      code: "920593",
      legacyCodes: ["873593"],
      name: "鼎智科技",
      formerNames: [],
      sw_industry: "机械设备",
      sector: "机械设备-微特电机(北交所920新码·立案中)",
      board: "北交所(±30%)",
      regStatus: "INVESTIGATING_BSE920",
      regBadge: "立案调查中 · 北交所920新码",
      regLevel: "danger",
      eventDate: "2026-11-25",
      noticeDate: "2026-11-25",
      close1208: 15.71,
      prev1208: 14.69,
      pct1208: 6.94,
      pe1208: 46.20,
      div1208: 0.64,
      dailyLimitPct: 30,
      summary: "继实控人2026-11-04被立案后，公司于2026-11-25收到证监会《立案告知书》（涉嫌信息披露违法违规）。法定公告代码已全面启用北交所920独立号段「920593」（替代旧码873593），G2排雷一票否决。",
      elderPlain: "鼎智科技是北交所股票，现在法定代码换成了920593（旧代码873593千万别输错）。公司在11月25日刚被证监会立案调查，而且北交所一天能跌30%，一定要避开。",
      pitfall: "输入旧代码873593必须自动纠偏至920593，并同步触发11-25立案调查排雷冻结。",
      sourceUrl: "https://wap.eastmoney.com/a/202611263939930371.html"
    }
  };

  const CODE_DISAMBIGUATION = {
    "603607": {
      code: "603607", name: "京华激光", sw_industry: "轻工制造", sector: "轻工制造-防伪激光包装", board: "主板(±10%)",
      close1208: 16.07, prev1208: 15.34, pct1208: 4.76, pe1208: 28.93, div1208: 1.24,
      confusedWith: { code: "603613", name: "国联股份" },
      guardNote: "603607 法定简称为【京华激光】；若需跟踪工业电商【国联股份】请使用 603613。"
    },
    "603613": {
      code: "603613", name: "国联股份", sw_industry: "商贸零售", sector: "商贸零售-产业互联网B2B", board: "主板(±10%)",
      close1208: 16.41, prev1208: 16.00, pct1208: 2.56, pe1208: 8.90, div1208: 0.72,
      confusedWith: { code: "603607", name: "京华激光" },
      guardNote: "603613 法定简称为【国联股份】；603607 为【京华激光】，切勿混淆代码。"
    },
    "600026": {
      code: "600026", name: "中远海能", sw_industry: "交通运输", sector: "交通运输-油轮LNG航运", board: "主板(±10%)",
      close1208: 17.30, prev1208: 16.94, pct1208: 2.13, pe1208: 10.81, div1208: 2.60,
      confusedWith: { code: "000520", name: "凤凰航运" },
      guardNote: "600026 法定简称为油运央企【中远海能】；干散货【凤凰航运】代码为深市 000520。"
    },
    "000520": {
      code: "000520", name: "凤凰航运", sw_industry: "交通运输", sector: "交通运输-沿海干散货航运", board: "主板(±10%)",
      close1208: 2.49, prev1208: 2.38, pct1208: 4.62, pe1208: 42.82, div1208: 0,
      confusedWith: { code: "600026", name: "中远海能" },
      guardNote: "000520 法定简称为【凤凰航运】；油运龙头【中远海能】代码为沪市 600026。"
    }
  };

  const LEGACY_CODE_REDIRECTS = {
    "873593": {
      targetCode: "920593",
      name: "鼎智科技",
      message: "北交所代码切换纠偏：旧码 873593 已自动映射至法定新码 920593（鼎智科技 · 2026-11-25立案调查中）。"
    }
  };

  function toTxSym(code) {
    const raw = String(code || "").trim();
    if (/^(sh|sz|bj)\d{6}$/i.test(raw)) return raw.toLowerCase();
    const c = LEGACY_CODE_REDIRECTS[raw] ? LEGACY_CODE_REDIRECTS[raw].targetCode : raw;
    const sym = SYM.toTencentSymbol(c);
    if (sym) return sym;
    if (/^(92|8|4)/.test(c)) return "bj" + c;
    if (/^(6|900|5)/.test(c)) return "sh" + c;
    return "sz" + c;
  }

  function toEmSecid(code) {
    const raw = String(code || "").trim();
    const c = LEGACY_CODE_REDIRECTS[raw] ? LEGACY_CODE_REDIRECTS[raw].targetCode : raw;
    const r = SYM.resolveCanonicalSymbol(c);
    if (r.ok && r.emSecid) return r.emSecid;
    if (/^(92|8|4)/.test(c)) return "0." + c;
    if (/^[65]/.test(c)) return "1." + c;
    return "0." + c;
  }

  function buildCanonicalDirectory(watchlist) {
    const byCode = {};
    const byName = {};
    const normalizeName = (n) => String(n || "").replace(/\s+/g, "").toUpperCase();

    (watchlist || []).forEach((s) => {
      byCode[s.code] = { code: s.code, name: s.name, source: "pool" };
      byName[normalizeName(s.name)] = s.code;
    });
    Object.values(REGULATORY_LEDGER).forEach((r) => {
      byCode[r.code] = { code: r.code, name: r.name, source: "regulatory", meta: r };
      byName[normalizeName(r.name)] = r.code;
      (r.formerNames || []).forEach((fn) => { byName[normalizeName(fn)] = r.code; });
    });
    Object.values(CODE_DISAMBIGUATION).forEach((d) => {
      byCode[d.code] = { code: d.code, name: d.name, source: "disambig", meta: d };
      byName[normalizeName(d.name)] = d.code;
    });
    Object.values(remoteDirectoryCache).forEach((m) => {
      if (m.kind === "index") return;
      if (!byCode[m.code]) byCode[m.code] = { code: m.code, name: m.name, source: "remote" };
      if (!byName[normalizeName(m.name)]) byName[normalizeName(m.name)] = m.code;
    });
    return { byCode, byName, normalizeName };
  }
  const remoteDirectoryCache = {};

  function decodeSmartboxEscapes(s) {
    return String(s || "").replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

  function rememberRemoteMatches(items) {
    (Array.isArray(items) ? items : []).forEach((it) => {
      if (!it || !it.code || !it.name) return;
      remoteDirectoryCache[it.code] = { code: it.code, name: it.name, symbol: it.symbol || toTxSym(it.code), kind: it.kind || "stock", tag: it.tag || "A股" };
    });
  }

  async function searchMarketSecurities(query) {
    const q = String(query || "").trim();
    if (!q) return [];
    // 1. 优先本站边缘 /api/search（UTF-8 无编码乱码，含指数/A股/ETF）
    if (typeof window !== "undefined" && typeof fetch === "function" && window.location && /^https?:/.test(window.location.protocol)) {
      try {
        const r = await fetch(`${window.location.origin}/api/search?q=${encodeURIComponent(q)}`);
        if (r.ok) {
          const j = await r.json();
          if (j && Array.isArray(j.items) && j.items.length) {
            rememberRemoteMatches(j.items);
            return j.items;
          }
        }
      } catch (_e) {}
    }
    // 2. 浏览器直连腾讯 smartbox JSONP 兜底（离线或静态文件打开时可用）
    if (typeof window !== "undefined" && typeof document !== "undefined") {
      try {
        const url = `https://smartbox.gtimg.cn/s3/?v=2&t=all&c=1&q=${encodeURIComponent(q)}`;
        await injectScript(url, "utf-8", 3500);
        const raw = typeof window.v_hint === "string" ? window.v_hint : "";
        try { delete window.v_hint; } catch (_e) { window.v_hint = undefined; }
        if (raw && raw !== "N") {
          const out = [];
          const seen = new Set();
          raw.split("^").forEach((row) => {
            const p = row.split("~");
            if (p.length < 5) return;
            const mkt = String(p[0] || "").toLowerCase();
            const code = String(p[1] || "").trim();
            const rawType = String(p[4] || "").toUpperCase();
            if (!["sh", "sz", "bj"].includes(mkt) || !/^\d{6}$/.test(code)) return;
            if (!/^(GP|ETF|LOF|ZS)/.test(rawType)) return;
            const sym = mkt + code;
            if (seen.has(sym)) return;
            const isIdx = rawType === "ZS" || SYM.isIndexKey(sym);
            if (isIdx && !SYM.isIndexKey(sym)) return;
            seen.add(sym);
            const name = decodeSmartboxEscapes(p[2]).trim();
            const py = String(p[3] || "").toLowerCase();
            const tag = isIdx ? "指数" : /^ETF/.test(rawType) ? "ETF" : /^LOF/.test(rawType) ? "LOF" : code.startsWith("688") ? "科创" : code.startsWith("300") ? "创业" : /^(92|8|4)/.test(code) ? "北交" : "A股";
            out.push({ mkt, code, symbol: sym, stateKey: isIdx ? sym : code, name, py, kind: isIdx ? "index" : "stock", tag });
          });
          rememberRemoteMatches(out);
          return out.slice(0, 16);
        }
      } catch (_e) {}
    }
    return [];
  }


  function validateAndResolveStockInput(rawInput, watchlist) {
    const raw = String(rawInput || "").trim();
    if (!raw) return { ok: false, error: "请输入 6 位 A 股代码或证券简称（如 000877、920593、京华激光）。" };

    const dir = buildCanonicalDirectory(watchlist);
    const codeMatch = raw.match(/\d{6}/);
    const namePart = raw
      .replace(/^(sh|sz|bj)/i, "")
      .replace(/\d{6}/g, "")
      .replace(/[()（）【】\[\]·\-—_:：,，.。/]/g, "")
      .trim();
    const normName = dir.normalizeName(namePart);

    let resolvedCode = codeMatch ? codeMatch[0] : null;
    let redirectNotice = null;

    if (resolvedCode && LEGACY_CODE_REDIRECTS[resolvedCode]) {
      const red = LEGACY_CODE_REDIRECTS[resolvedCode];
      redirectNotice = red.message;
      resolvedCode = red.targetCode;
    }

    let nameMatchedCode = null;
    if (normName.length >= 2) {
      if (dir.byName[normName]) {
        nameMatchedCode = dir.byName[normName];
      } else {
        const keys = Object.keys(dir.byName);
        for (let i = 0; i < keys.length; i++) {
          if (keys[i].length >= 3 && (normName.includes(keys[i]) || keys[i].includes(normName))) {
            nameMatchedCode = dir.byName[keys[i]];
            break;
          }
        }
      }
    }

    if (resolvedCode && nameMatchedCode && resolvedCode !== nameMatchedCode) {
      const codeOwner = dir.byCode[resolvedCode] ? dir.byCode[resolvedCode].name : "其他证券";
      const nameOwnerCode = nameMatchedCode;
      const nameOwner = dir.byCode[nameOwnerCode] ? dir.byCode[nameOwnerCode].name : namePart;
      return {
        ok: false,
        blocked: true,
        code: resolvedCode,
        conflictCode: nameOwnerCode,
        error: `代码与简称不匹配拦截：代码 ${resolvedCode} 实为【${codeOwner}】，而【${nameOwner}】的法定代码为 ${nameOwnerCode}。已阻止错误跟踪！`
      };
    }

    if (!resolvedCode && nameMatchedCode) {
      resolvedCode = nameMatchedCode;
    }

    if (!resolvedCode) {
      return { ok: false, error: "未识别出有效 6 位 A 股代码或已登记简称，请核对后输入（如 603607 京华激光 / 603613 国联股份）。" };
    }

    const reg = REGULATORY_LEDGER[resolvedCode] || null;
    const dis = CODE_DISAMBIGUATION[resolvedCode] || null;
    let formerNameNotice = null;
    if (reg && reg.formerNames && reg.formerNames.some((fn) => dir.normalizeName(fn) === normName || raw.includes(fn))) {
      formerNameNotice = `简称变更核验：原「${reg.formerNames[0]}」已于 ${reg.eventDate} 正式实施其他风险警示并更名为「${reg.name} (${reg.code})」。`;
    }

    return {
      ok: true,
      code: resolvedCode,
      canonicalName: (dir.byCode[resolvedCode] && dir.byCode[resolvedCode].name) || null,
      redirectNotice,
      formerNameNotice,
      regulatory: reg,
      disambiguation: dis
    };
  }

  function injectScript(url, charset, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (typeof document === "undefined") {
        reject(new Error("no_dom"));
        return;
      }
      const s = document.createElement("script");
      s.async = true;
      if (charset) s.charset = charset;
      let done = false;
      const cleanup = () => {
        if (s.parentNode) {
          try { s.parentNode.removeChild(s); } catch (e) {}
        }
      };
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error("timeout"));
      }, timeoutMs || 3800);

      s.onload = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        resolve();
      };
      s.onerror = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        reject(new Error("network_error"));
      };
      s.src = url;
      (document.head || document.documentElement).appendChild(s);
    });
  }

  function calcBoardLimits(code, name, prevClose) {
    if (!prevClose || prevClose <= 0) return { limitUp: null, limitDown: null, ratioPct: null, limitPct: null };
    const cRaw = String(code || "").trim();
    if (isIndexSym(cRaw)) return { limitUp: null, limitDown: null, ratioPct: null, limitPct: null };
    const c = cRaw.replace(/^(sh|sz|bj)/i, "");
    const is30 = /^(92|8|4)/.test(c);
    const is20 = /^(300|301|302|688|689)/.test(c);
    const ratioPct = is30 ? 30 : (is20 ? 20 : 10);
    const prevCents = Math.round(prevClose * 100);
    const roundHalfUpCents = (val) => Math.floor(val + 0.5 + 1e-9) / 100;
    return {
      limitUp: +roundHalfUpCents((prevCents * (100 + ratioPct)) / 100).toFixed(2),
      limitDown: +roundHalfUpCents((prevCents * (100 - ratioPct)) / 100).toFixed(2),
      ratioPct,
      limitPct: ratioPct
    };
  }

  function parseRecentTicks(rawField29, prevClose) {
    if (!rawField29 || typeof rawField29 !== "string") return [];
    const chunks = rawField29.split("|").filter(Boolean);
    const out = [];
    chunks.forEach((seg) => {
      const p = seg.split("/");
      if (p.length >= 4) {
        const px = parseFloat(p[1]);
        const vol = parseInt(p[2], 10);
        const side = p[3] === "B" ? "B" : (p[3] === "S" ? "S" : "M");
        const amt = p.length >= 5 && parseFloat(p[4]) > 0 ? parseFloat(p[4]) : (Number.isFinite(px) && Number.isFinite(vol) ? px * vol * 100 : 0);
        if (Number.isFinite(px) && px > 0 && Number.isFinite(vol) && vol >= 0) {
          out.push({
            t: p[0],
            px: +px.toFixed(2),
            vol,
            side,
            amountYuan: Math.round(amt),
            isBlock: amt >= 200000,
            chgFromPrev: prevClose > 0 ? +(px - prevClose).toFixed(2) : 0
          });
        }
      }
    });
    return out.slice(0, 14);
  }

  function parseExchangeTimestamp(raw30) {
    const clean = String(raw30 || "").replace(/\D/g, "");
    if (clean.length >= 14) {
      const n = Number(clean.slice(0, 14));
      return Number.isFinite(n) ? n : 0;
    }
    return 0;
  }

  function parseTencentQuote(sym, rawStr, providerLabel) {
    if (!rawStr || typeof rawStr !== "string" || rawStr.length < 20) return null;
    const f = rawStr.split("~");
    if (f.length < 35) return null;
    const name = (f[1] || "").trim();
    const code = (f[2] || sym.slice(2)).trim();
    const key = SYM.stateKeyOf(sym) || code; // 指数 → sh000001；个股 → 000001。两者永不同键
    const price = parseFloat(f[3]);
    const prevClose = parseFloat(f[4]);
    const open = parseFloat(f[5]);
    const vol = parseFloat(f[6]) || 0;
    const outerRaw = f[7] !== undefined && f[7] !== "" ? parseFloat(f[7]) : NaN;
    const innerRaw = f[8] !== undefined && f[8] !== "" ? parseFloat(f[8]) : NaN;
    const chg = parseFloat(f[31]);
    const pct = parseFloat(f[32]);
    const high = parseFloat(f[33]);
    const low = parseFloat(f[34]);
    const amountFrom35 = f[35] && f[35].includes("/") ? parseFloat(f[35].split("/")[2]) / 10000 : NaN;
    const amountWanRaw = parseFloat(f[37]);
    const amountWan = Number.isFinite(amountWanRaw) && amountWanRaw > 0
      ? amountWanRaw
      : (Number.isFinite(amountFrom35) ? amountFrom35 : 0);
    const turnover = parseFloat(f[38]);
    const pe = parseFloat(f[39]);
    const amplitude = parseFloat(f[43]);
    const limitUpRaw = parseFloat(f[47]);
    const limitDownRaw = parseFloat(f[48]);
    const volRatio = parseFloat(f[49]);
    const avgPxRaw = parseFloat(f[51]);
    const timeRaw = f[30] || "";
    const exchangeTs = parseExchangeTimestamp(timeRaw);

    const bids = [];
    const asks = [];
    let sumBid = 0;
    let sumAsk = 0;
    let hasRealBook = false;
    for (let i = 0; i < 5; i++) {
      const bPx = parseFloat(f[9 + i * 2]) || 0;
      const bVol = parseInt(f[10 + i * 2], 10) || 0;
      const aPx = parseFloat(f[19 + i * 2]) || 0;
      const aVol = parseInt(f[20 + i * 2], 10) || 0;
      if ((bPx > 0 && bVol > 0) || (aPx > 0 && aVol > 0)) hasRealBook = true;
      bids.push({ px: bPx, vol: bVol });
      asks.push({ px: aPx, vol: aVol });
      sumBid += bVol;
      sumAsk += aVol;
    }

    if ((!Number.isFinite(price) || price <= 0) && (!Number.isFinite(prevClose) || prevClose <= 0)) return null;
    const isPreOpen = vol <= 0 && (!Number.isFinite(open) || open <= 0);
    const effPrice = (Number.isFinite(price) && price > 0) ? price : prevClose;
    const effPct = isPreOpen
      ? 0
      : (Number.isFinite(pct) ? pct : (prevClose > 0 ? ((effPrice / prevClose) - 1) * 100 : 0));
    const isIdx = isIndexSym(sym);
    // 场内基金（ETF / LOF）最小报价单位是 0.001 元，不能按股票抹成两位
    const dp = !isIdx && /^(5\d|1[5-8])\d{4}$/.test(code) ? 3 : 2;

    let avgPx = null;
    if (!isIdx && !isPreOpen && vol > 0) {
      if (Number.isFinite(avgPxRaw) && avgPxRaw > 0) {
        avgPx = +avgPxRaw.toFixed(dp);
      } else if (amountWan > 0) {
        const calcAvg = (amountWan * 10000) / (vol * 100);
        // 科创板这一栏的成交量单位是「股」不是「手」：按手算出来落不进当日高低价之间时，按股再算一次
        const calcAvgShares = (amountWan * 10000) / vol;
        const inRange = (v) => Number.isFinite(v) && v > 0 && Number.isFinite(low) && low > 0 && v >= low * 0.92 && v <= high * 1.08;
        if (Number.isFinite(calcAvg) && calcAvg > 0 && (!Number.isFinite(low) || low <= 0 || inRange(calcAvg))) {
          avgPx = +calcAvg.toFixed(dp);
        } else if (inRange(calcAvgShares)) {
          avgPx = +calcAvgShares.toFixed(dp);
        }
      }
    }

    const lims = calcBoardLimits(isIdx ? sym : code, name, prevClose);
    const limitUp = (!isIdx && Number.isFinite(limitUpRaw) && limitUpRaw > 0) ? +limitUpRaw.toFixed(dp) : lims.limitUp;
    const limitDown = (!isIdx && Number.isFinite(limitDownRaw) && limitDownRaw > 0) ? +limitDownRaw.toFixed(dp) : lims.limitDown;

    const totalBook = sumBid + sumAsk;
    const committeeDiff = hasRealBook ? (sumBid - sumAsk) : null;
    const committeeRatio = (hasRealBook && totalBook > 0) ? +(((sumBid - sumAsk) / totalBook) * 100).toFixed(2) : null;
    const ticks = parseRecentTicks(f[29] || "", prevClose);

    const outerVol = (!isIdx && !isPreOpen && Number.isFinite(outerRaw) && outerRaw >= 0) ? Math.round(outerRaw) : null;
    const innerVol = (!isIdx && !isPreOpen && Number.isFinite(innerRaw) && innerRaw >= 0) ? Math.round(innerRaw) : null;

    let cleanAmp = null;
    if (!isPreOpen && Number.isFinite(amplitude) && amplitude >= 0) {
      cleanAmp = +amplitude.toFixed(2);
    } else if (!isPreOpen && prevClose > 0 && Number.isFinite(high) && high > 0 && Number.isFinite(low) && low > 0) {
      cleanAmp = +(((high - low) / prevClose) * 100).toFixed(2);
    }

    return {
      sym,
      key,
      kind: isIdx ? "index" : "stock",
      code,
      name,
      price: +effPrice.toFixed(dp),
      prevClose: +(Number.isFinite(prevClose) ? prevClose : effPrice).toFixed(dp),
      open: (!isPreOpen && Number.isFinite(open) && open > 0) ? +open.toFixed(dp) : null,
      high: (!isPreOpen && Number.isFinite(high) && high > 0) ? +high.toFixed(dp) : null,
      low: (!isPreOpen && Number.isFinite(low) && low > 0) ? +low.toFixed(dp) : null,
      avgPx,
      chg: isPreOpen ? 0 : (Number.isFinite(chg) ? +chg.toFixed(dp) : +(effPrice - prevClose).toFixed(dp)),
      pct: +effPct.toFixed(2),
      amplitude: cleanAmp,
      vol: Math.max(0, Math.round(vol)),
      outerVol,
      innerVol,
      volRatio: (!isPreOpen && Number.isFinite(volRatio) && volRatio > 0) ? +volRatio.toFixed(2) : null,
      amountYi: amountWan > 0 ? +(amountWan / 10000).toFixed(2) : (vol === 0 ? 0 : null),
      amountWan: amountWan > 0 ? +amountWan.toFixed(2) : 0,
      turnover: (!isPreOpen && Number.isFinite(turnover) && turnover >= 0) ? +turnover.toFixed(2) : null,
      pe: Number.isFinite(pe) ? +pe.toFixed(2) : null,
      limitUp,
      limitDown,
      limitsFromFeed: !isIdx && Number.isFinite(limitUpRaw) && limitUpRaw > 0 && Number.isFinite(limitDownRaw) && limitDownRaw > 0,
      priceDecimals: dp,
      committeeDiff,
      committeeRatio,
      timeRaw,
      exchangeTs,
      isPreOpen,
      bids: hasRealBook ? bids : [],
      asks: hasRealBook ? asks : [],
      hasLiveL1: hasRealBook,
      ticks,
      isSeed: false,
      source: providerLabel || "腾讯实时L1"
    };
  }

  function shouldAcceptQuote(prevQ, nextQ) {
    if (!nextQ) return false;
    if (!prevQ || prevQ.isSeed) return true;
    if (nextQ.isSeed) return false;
    const prevTs = Number(prevQ.exchangeTs) || 0;
    const nextTs = Number(nextQ.exchangeTs) || 0;
    if (prevTs > 0 && nextTs > 0) {
      const prevDay = Math.floor(prevTs / 1000000);
      const nextDay = Math.floor(nextTs / 1000000);
      if (nextDay < prevDay) return false;
      if (nextDay > prevDay) return true;
      if (nextTs < prevTs) return false;
    }
    const prevVol = Number(prevQ.vol) || 0;
    const nextVol = Number(nextQ.vol) || 0;
    if (prevVol > 0 && nextVol > 0 && nextVol < prevVol) {
      return false;
    }
    return true;
  }

  function synthesizeIncrementalTick(prevQ, nextQ) {
    if (!prevQ || !nextQ || prevQ.isSeed || nextQ.isSeed) return null;
    const prevTs = Number(prevQ.exchangeTs) || 0;
    const nextTs = Number(nextQ.exchangeTs) || 0;
    if (prevTs > 0 && nextTs > 0 && Math.floor(prevTs / 1000000) !== Math.floor(nextTs / 1000000)) {
      return null;
    }
    const prevVol = Number(prevQ.vol) || 0;
    const nextVol = Number(nextQ.vol) || 0;
    const volDelta = Math.round(nextVol - prevVol);
    if (volDelta <= 0 || volDelta > 5000000) return null;

    let side = "M";
    if (Number.isFinite(prevQ.outerVol) && Number.isFinite(nextQ.outerVol) && Number.isFinite(prevQ.innerVol) && Number.isFinite(nextQ.innerVol)) {
      const dOuter = Math.max(0, nextQ.outerVol - prevQ.outerVol);
      const dInner = Math.max(0, nextQ.innerVol - prevQ.innerVol);
      if (dOuter > dInner) side = "B";
      else if (dInner > dOuter) side = "S";
    }
    if (side === "M") {
      const bid1 = prevQ.bids && prevQ.bids[0] ? prevQ.bids[0].px : 0;
      const ask1 = prevQ.asks && prevQ.asks[0] ? prevQ.asks[0].px : 0;
      if (ask1 > 0 && nextQ.price >= ask1) side = "B";
      else if (bid1 > 0 && nextQ.price <= bid1) side = "S";
      else if (nextQ.price > prevQ.price) side = "B";
      else if (nextQ.price < prevQ.price) side = "S";
    }

    let hhmmss = "";
    const cleanTs = String(nextQ.timeRaw || "").replace(/\D/g, "");
    if (cleanTs.length >= 14) {
      hhmmss = `${cleanTs.slice(8, 10)}:${cleanTs.slice(10, 12)}:${cleanTs.slice(12, 14)}`;
    } else {
      hhmmss = new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      }).format(new Date());
    }

    const amountYuan = Math.round(volDelta * 100 * nextQ.price);
    return {
      t: hhmmss,
      px: +nextQ.price.toFixed(2),
      vol: volDelta,
      side,
      amountYuan,
      isBlock: amountYuan >= 200000,
      chgFromPrev: nextQ.prevClose > 0 ? +(nextQ.price - nextQ.prevClose).toFixed(2) : 0,
      syntheticDelta: true
    };
  }

  let edge404Until = 0;

  async function tryFetchEdgeQuotes(codes) {
    if (typeof window === "undefined" || typeof fetch !== "function") throw new Error("no_fetch");
    const proto = window.location && window.location.protocol ? window.location.protocol : "";
    if (proto !== "https:" && proto !== "http:") throw new Error("non_http_origin");
    const host = (window.location && window.location.hostname) || "";
    // 自定义域名同样跑在 Worker 上，所以不再按域名白名单判断；只有纯静态托管（GitHub Pages）确定没有边缘接口。
    const isStaticOnlyHost = host.endsWith(".github.io");
    if (isStaticOnlyHost) {
      edge404Until = Date.now() + 3600000;
      throw new Error("non_edge_host");
    }
    if (Date.now() < edge404Until) throw new Error("edge_circuit_open");

    const syms = Array.from(new Set(codes.map(toTxSym)));
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 1700) : null;
    const edgeEndpoint = window.location.origin + "/api/quotes?list=" + encodeURIComponent(syms.join(",")) + "&_=" + Date.now();
    try {
      const resp = await fetch(edgeEndpoint, {
        method: "GET",
        signal: ctrl ? ctrl.signal : undefined,
        headers: { "Accept": "application/json" }
      });
      if (timer) clearTimeout(timer);
      if (resp.status === 404 || resp.status === 405) {
        edge404Until = Date.now() + 60000;
        throw new Error("edge_404");
      }
      if (!resp.ok) throw new Error("edge_http_" + resp.status);
      const data = await resp.json();
      const lines = data && data.lines && typeof data.lines === "object" ? data.lines : null;
      if (!lines) throw new Error("edge_bad_payload");
      const out = {};
      Object.keys(lines).forEach((sym) => {
        const parsed = parseTencentQuote(sym, lines[sym], "边缘极速L1");
        if (parsed) out[parsed.key] = parsed;
      });
      if (Object.keys(out).length === 0) throw new Error("edge_empty");
      return out;
    } catch (err) {
      if (timer) clearTimeout(timer);
      throw err;
    }
  }

  async function fetchBatchTencent(codes) {
    const syms = Array.from(new Set(codes.map(toTxSym)));
    const chunks = [];
    for (let i = 0; i < syms.length; i += 28) chunks.push(syms.slice(i, i + 28));
    const results = {};
    const stamp = Date.now();
    await Promise.all(chunks.map(async (part, c) => {
      const url = `https://qt.gtimg.cn/q=${part.join(",")}?_=${stamp}_${c}`;
      await injectScript(url, "gbk", 3200);
      part.forEach((sym) => {
        const key = "v_" + sym;
        const rawVal = typeof window !== "undefined" ? window[key] : null;
        if (typeof window !== "undefined" && key in window) {
          try { delete window[key]; } catch (e) { window[key] = undefined; }
        }
        const parsed = parseTencentQuote(sym, rawVal, "腾讯实时L1");
        if (parsed) results[parsed.key] = parsed;
      });
    }));
    if (Object.keys(results).length === 0) throw new Error("empty_tencent");
    return results;
  }

  async function fetchBatchEastmoney(codes) {
    const secidToKey = {};
    codes.forEach((c) => {
      const sym = toTxSym(c);
      secidToKey[toEmSecid(sym)] = SYM.stateKeyOf(sym) || String(c);
    });
    const secids = Object.keys(secidToKey).join(",");
    const cbName = "__emFeedCb_" + Date.now() + "_" + Math.floor(Math.random() * 999);
    const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f2,f3,f4,f5,f6,f7,f8,f9,f10,f12,f13,f14,f15,f16,f17,f18&secids=${secids}&cb=${cbName}`;
    return new Promise((resolve, reject) => {
      if (typeof window === "undefined") {
        reject(new Error("no_window"));
        return;
      }
      let done = false;
      const cleanupCb = () => {
        try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
      };
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          cleanupCb();
          reject(new Error("em_timeout"));
        }
      }, 3600);
      window[cbName] = function (resp) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanupCb();
        const out = {};
        const diff = resp && resp.data && Array.isArray(resp.data.diff) ? resp.data.diff : [];
        diff.forEach((item) => {
          const code = String(item.f12 || "");
          const price = parseFloat(item.f2);
          const prevClose = parseFloat(item.f18);
          if (!code || (!Number.isFinite(price) && !Number.isFinite(prevClose))) return;
          // 东财只回 6 位码：必须连同市场号 f13 才能区分 1.000001（上证指数）与 0.000001（平安银行）
          let stateKey = null;
          if (item.f13 !== undefined && item.f13 !== null && item.f13 !== "") stateKey = secidToKey[String(item.f13) + "." + code] || null;
          else {
            const cands = ["1." + code, "0." + code].filter((sid) => secidToKey[sid]);
            if (cands.length === 1) stateKey = secidToKey[cands[0]];
          }
          if (!stateKey) return; // 归属不明的行情宁可不要
          const isIdx = isIndexSym(stateKey);
          const eff = Number.isFinite(price) && price > 0 ? price : prevClose;
          const effPrev = Number.isFinite(prevClose) ? prevClose : eff;
          const lims = calcBoardLimits(stateKey, item.f14 || "", effPrev);
          const vol = parseFloat(item.f5) || 0;
          const amt = parseFloat(item.f6) || 0;
          const openRaw = parseFloat(item.f17);
          const highRaw = parseFloat(item.f15);
          const lowRaw = parseFloat(item.f16);
          const isPreOpen = vol <= 0 && (!Number.isFinite(openRaw) || openRaw <= 0);
          const avgPx = (!isIdx && !isPreOpen && vol > 0 && amt > 0) ? +(amt / (vol * 100)).toFixed(2) : null;
          out[stateKey] = {
            sym: toTxSym(stateKey),
            key: stateKey,
            kind: isIdx ? "index" : "stock",
            code,
            name: item.f14 || code,
            price: +eff.toFixed(2),
            prevClose: +effPrev.toFixed(2),
            open: (!isPreOpen && Number.isFinite(openRaw) && openRaw > 0) ? +openRaw.toFixed(2) : null,
            high: (!isPreOpen && Number.isFinite(highRaw) && highRaw > 0) ? +highRaw.toFixed(2) : null,
            low: (!isPreOpen && Number.isFinite(lowRaw) && lowRaw > 0) ? +lowRaw.toFixed(2) : null,
            avgPx,
            chg: isPreOpen ? 0 : (Number.isFinite(parseFloat(item.f4)) ? +parseFloat(item.f4).toFixed(2) : +(eff - effPrev).toFixed(2)),
            pct: isPreOpen ? 0 : (Number.isFinite(parseFloat(item.f3)) ? +parseFloat(item.f3).toFixed(2) : 0),
            amplitude: (!isPreOpen && Number.isFinite(parseFloat(item.f7))) ? +parseFloat(item.f7).toFixed(2) : null,
            vol: Math.max(0, Math.round(vol)),
            outerVol: null,
            innerVol: null,
            volRatio: (!isPreOpen && Number.isFinite(parseFloat(item.f10)) && parseFloat(item.f10) > 0) ? +parseFloat(item.f10).toFixed(2) : null,
            amountYi: amt > 0 ? +(amt / 1e8).toFixed(2) : (vol === 0 ? 0 : null),
            turnover: (!isPreOpen && Number.isFinite(parseFloat(item.f8))) ? +parseFloat(item.f8).toFixed(2) : null,
            pe: Number.isFinite(parseFloat(item.f9)) ? +parseFloat(item.f9).toFixed(2) : null,
            limitUp: lims.limitUp,
            limitDown: lims.limitDown,
            committeeDiff: null,
            committeeRatio: null,
            exchangeTs: 0,
            isPreOpen,
            bids: [],
            asks: [],
            hasLiveL1: false,
            ticks: [],
            isSeed: false,
            source: "东财实时快照(无五档)"
          };
        });
        if (Object.keys(out).length === 0) reject(new Error("empty_em"));
        else resolve(out);
      };
      injectScript(url, "utf-8", 3600).catch((err) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          cleanupCb();
          reject(err);
        }
      });
    });
  }

  async function fetchBatchQuotes(codes) {
    const t0 = Date.now();
    try {
      const edgeData = await tryFetchEdgeQuotes(codes);
      return { ok: true, provider: "边缘极速L1通道", rttMs: Math.max(1, Date.now() - t0), quotes: edgeData };
    } catch (_e0) {
      try {
        const data = await fetchBatchTencent(codes);
        return { ok: true, provider: "腾讯实时L1主通道", rttMs: Math.max(1, Date.now() - t0), quotes: data };
      } catch (_e1) {
        try {
          const data = await fetchBatchEastmoney(codes);
          return { ok: true, provider: "东财实时备通道", rttMs: Math.max(1, Date.now() - t0), quotes: data };
        } catch (_e2) {
          return { ok: false, provider: "实时行情没接上", rttMs: Math.max(1, Date.now() - t0), quotes: {} };
        }
      }
    }
  }

  async function fetchRecentTicksTencent(code, prevClose) {
    const c = String(code || "").trim();
    if (isIndexSym(c) || c === "688121") return [];
    const sym = toTxSym(c);
    const varKey = "v_detail_data_" + sym;
    const url = `https://stock.gtimg.cn/data/index.php?appn=detail&action=data&c=${sym}&p=0&_=${Date.now()}`;
    await injectScript(url, "gbk", 3200);
    const payload = typeof window !== "undefined" ? window[varKey] : null;
    if (typeof window !== "undefined" && varKey in window) {
      try { delete window[varKey]; } catch (e) { window[varKey] = undefined; }
    }
    const rawStr = Array.isArray(payload) && typeof payload[1] === "string" ? payload[1] : "";
    if (!rawStr) return [];
    const rows = rawStr.split("|").filter(Boolean);
    const parsed = [];
    rows.forEach((seg) => {
      const p = seg.split("/");
      if (p.length >= 7) {
        const t = p[1];
        const px = parseFloat(p[2]);
        const vol = parseInt(p[4], 10);
        const amt = parseFloat(p[5]) || (Number.isFinite(px) && Number.isFinite(vol) ? px * vol * 100 : 0);
        const sideRaw = String(p[6] || "").trim().toUpperCase();
        const side = sideRaw === "B" ? "B" : (sideRaw === "S" ? "S" : "M");
        if (t && Number.isFinite(px) && px > 0 && Number.isFinite(vol) && vol >= 0) {
          parsed.push({
            t,
            px: +px.toFixed(2),
            vol,
            side,
            amountYuan: Math.round(amt),
            isBlock: amt >= 200000,
            chgFromPrev: prevClose > 0 ? +(px - prevClose).toFixed(2) : 0
          });
        }
      }
    });
    return parsed.slice(-16).reverse();
  }

  function createSingleFlightQuoteScheduler(opts) {
    const cfg = Object.assign({
      defaultPollMs: 1000,
      hiddenPollMs: 10000,
      minGapMs: 140,
      backoffStepsMs: [1000, 3000, 5000, 10000],
      isHidden: () => (typeof document !== "undefined" && document.visibilityState === "hidden"),
      fetchFn: null,
      onResult: null,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id),
      now: () => Date.now()
    }, opts || {});

    let pollMs = Number.isFinite(cfg.defaultPollMs) ? cfg.defaultPollMs : 1000;
    let timerId = null;
    let inFlight = false;
    let pendingImmediate = false;
    let pendingManual = false;
    let seqCounter = 0;
    let appliedSeq = 0;
    let generation = 0;
    let consecutiveFailures = 0;
    let stopped = false;

    function cancelTimer() {
      if (timerId !== null) {
        cfg.clearTimer(timerId);
        timerId = null;
      }
    }

    function getEffectiveIntervalMs() {
      if (pollMs <= 0 || stopped) return 0;
      let base = cfg.isHidden() ? Math.max(pollMs, cfg.hiddenPollMs) : pollMs;
      if (consecutiveFailures > 0) {
        const stepIdx = Math.min(cfg.backoffStepsMs.length - 1, consecutiveFailures);
        base = Math.max(base, cfg.backoffStepsMs[stepIdx]);
      }
      return base;
    }

    function scheduleNext(elapsedMs) {
      cancelTimer();
      const eff = getEffectiveIntervalMs();
      if (eff <= 0 || inFlight) return;
      const wait = Math.max(cfg.minGapMs, eff - Math.max(0, elapsedMs || 0));
      timerId = cfg.setTimer(() => {
        timerId = null;
        runCycle(false);
      }, wait);
    }

    async function runCycle(isManual) {
      if (stopped && !isManual) return null;
      if (inFlight) {
        pendingImmediate = true;
        if (isManual) pendingManual = true;
        return null;
      }
      cancelTimer();
      inFlight = true;
      const myGen = generation;
      const mySeq = ++seqCounter;
      const tStart = cfg.now();
      let res = null;
      try {
        res = cfg.fetchFn ? await cfg.fetchFn(Boolean(isManual), mySeq) : null;
      } catch (err) {
        res = { ok: false, error: String(err && err.message ? err.message : err), quotes: {} };
      }
      const elapsed = Math.max(0, cfg.now() - tStart);
      inFlight = false;

      const genValid = (myGen === generation) || isManual;
      if (genValid && mySeq > appliedSeq) {
        appliedSeq = mySeq;
        if (res && res.ok) {
          consecutiveFailures = 0;
        } else {
          consecutiveFailures = Math.min(10, consecutiveFailures + 1);
        }
        if (typeof cfg.onResult === "function") {
          cfg.onResult(res, {
            seqId: mySeq,
            isManual: Boolean(isManual),
            elapsedMs: elapsed,
            consecutiveFailures,
            backoffActive: consecutiveFailures > 0 && pollMs > 0,
            effectivePollMs: getEffectiveIntervalMs()
          });
        }
      }

      if (pendingImmediate) {
        const nextManual = pendingManual;
        pendingImmediate = false;
        pendingManual = false;
        if (!stopped || nextManual) {
          return runCycle(nextManual);
        }
      } else if (!stopped && pollMs > 0) {
        scheduleNext(elapsed);
      }
      return res;
    }

    return {
      start(runImmediately) {
        stopped = false;
        if (runImmediately !== false) {
          runCycle(false);
        } else {
          scheduleNext(0);
        }
      },
      stop() {
        stopped = true;
        generation++;
        pendingImmediate = false;
        pendingManual = false;
        cancelTimer();
      },
      setPollMs(nextMs) {
        const parsed = parseInt(nextMs, 10);
        pollMs = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
        generation++;
        consecutiveFailures = 0;
        cancelTimer();
        if (pollMs <= 0) {
          stopped = true;
          pendingImmediate = false;
        } else {
          stopped = false;
          scheduleNext(0);
        }
      },
      triggerNow(isManual) {
        consecutiveFailures = 0;
        return runCycle(Boolean(isManual));
      },
      onVisibilityChange() {
        if (pollMs <= 0 || stopped) return;
        cancelTimer();
        if (!cfg.isHidden()) {
          runCycle(false);
        } else {
          scheduleNext(0);
        }
      },
      getStats() {
        return {
          pollMs,
          inFlight,
          seqCounter,
          appliedSeq,
          consecutiveFailures,
          effectivePollMs: getEffectiveIntervalMs()
        };
      }
    };
  }

  async function fetchIntradayMinute(code) {
    const sym = toTxSym(code);
    const varName = "__txMin_" + sym + "_" + Date.now();
    const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${sym}&_var=${varName}`;
    await injectScript(url, "utf-8", 4000);
    const payload = typeof window !== "undefined" ? window[varName] : null;
    if (typeof window !== "undefined" && varName in window) {
      try { delete window[varName]; } catch (e) { window[varName] = undefined; }
    }
    const node = payload && payload.data && payload.data[sym];
    const arr = node && node.data && Array.isArray(node.data.data) ? node.data.data : [];
    const rawDate = String((node && node.data && node.data.date) || "");
    const dateStr = rawDate.length === 8 ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : rawDate;
    const qt = node && node.qt && node.qt[sym];
    const prevClose = qt && qt[4] ? parseFloat(qt[4]) : 0;
    let cumVol = 0;
    let cumAmt = 0;
    const pts = [];
    let lastPx = prevClose;
    arr.forEach((line, idx) => {
      const p = String(line).trim().split(/\s+/);
      if (p.length < 2) return;
      const hhmm = p[0];
      const px = parseFloat(p[1]);
      if (!Number.isFinite(px) || px <= 0) return;
      const vTotal = p.length >= 3 ? (parseFloat(p[2]) || 0) : 0;
      const vDelta = idx === 0 ? vTotal : Math.max(0, vTotal - cumVol);
      cumVol = vTotal;
      cumAmt += px * (vDelta > 0 ? vDelta : 1);
      const vwap = cumVol > 0 ? (p.length >= 4 && parseFloat(p[3]) > 0 ? (parseFloat(p[3]) / (cumVol * 100)) : (cumAmt / Math.max(1, cumVol))) : px;
      const cleanVwap = (vwap > px * 1.25 || vwap < px * 0.75) ? (cumAmt / Math.max(1, cumVol)) : vwap;
      const dir = px > lastPx ? 1 : (px < lastPx ? -1 : 0);
      lastPx = px;
      pts.push({
        t: hhmm.length >= 4 ? (hhmm.slice(0, 2) + ":" + hhmm.slice(2, 4)) : hhmm,
        px: +px.toFixed(2),
        vwap: +cleanVwap.toFixed(2),
        vol: Math.round(vDelta),
        dir
      });
    });
    return { date: dateStr, prevClose, points: pts, live: true };
  }

  function withMovingAverages(rawBars, isIdx) {
    const bars = rawBars.map((b) => Object.assign({}, b, { ma5: null, ma10: null, ma20: null, ma50: null, ma60: null }));
    const avg = (i, n) => {
      let sum = 0;
      for (let k = i - n + 1; k <= i; k++) sum += bars[k].c;
      return +(sum / n).toFixed(2);
    };
    for (let i = 0; i < bars.length; i++) {
      if (i >= 4) bars[i].ma5 = avg(i, 5);
      if (i >= 9) bars[i].ma10 = avg(i, 10);
      if (i >= 19) bars[i].ma20 = avg(i, 20);
      if (i >= 49) bars[i].ma50 = avg(i, 50);
      if (isIdx && i >= 59) bars[i].ma60 = avg(i, 60);
    }
    return bars;
  }

  /* 两道闸门，过不去就抛错，绝不把来路不明的K线交给画图层：
   *   1) 身份：4.1 边缘会回写 symbol/kind，与请求不符 → instrument_mismatch
   *   2) 合理性：非法价格、日线序列内超门限跳变（指数 12% / 个股 35%）、末根收盘偏离基准收盘 → sanity_gate */
  function gateKlinePayload(sym, payload, opts) {
    const ident = SYM.resolveCanonicalSymbol(sym);
    const same = SYM.assertSameInstrument(sym, payload || {});
    if (!same.ok) throw new Error("instrument_mismatch: 请求 " + sym + "，返回 " + (same.got || "未知证券"));
    const gate = SYM.sanityGateBars(payload && payload.bars, {
      kind: ident.kind,
      period: (opts && opts.period) || "day",
      refClose: opts && opts.refClose,
      allowJump: opts && opts.allowJump
    });
    if (!gate.ok) throw new Error("sanity_gate: " + gate.reason + " · " + gate.detail);
    return gate;
  }

  const DWM_PERIODS = ["day", "week", "month"];

  /* 任意周期K线（日/周/月 + 15/30/60 分钟），只走本站边缘接口；过两道闸门后返回 { bars, period, adj, source, asOf }。 */
  async function fetchPeriodBars(code, period, adj, count, opts) {
    const sym = toTxSym(code);
    const ident = SYM.resolveCanonicalSymbol(sym);
    if (!ident.ok) throw new Error("invalid_code");
    const per = period || "day";
    const adjMode = SYM.klineAdjFor(sym, adj || "qfq");
    if (!(typeof window !== "undefined" && typeof fetch === "function" && window.location && /^https?:/.test(window.location.protocol))) {
      throw new Error("edge_unavailable");
    }
    const url = `${window.location.origin}/api/kline?code=${encodeURIComponent(sym)}&period=${encodeURIComponent(per)}&adj=${encodeURIComponent(adjMode)}&count=${count || 120}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error("edge_http_" + r.status);
    const j = await r.json();
    if (!j || !j.ok) throw new Error("edge_" + ((j && j.error) || "bad_payload"));
    if (per === "5d") {
      const same = SYM.assertSameInstrument(sym, j);
      if (!same.ok) throw new Error("instrument_mismatch: 请求 " + sym + "，返回 " + (same.got || "未知证券"));
      if (!Array.isArray(j.days) || !j.days.length) throw new Error("empty_kline");
      return { days: j.days, period: per, adj: adjMode, source: j.source || "edge", asOf: j.asOf || null, symbol: sym, kind: ident.kind };
    }
    if (!Array.isArray(j.bars) || !j.bars.length) throw new Error("empty_kline");
    gateKlinePayload(sym, j, { period: per, refClose: opts && opts.refClose, allowJump: opts && opts.allowJump });
    /* 要的是复权、拿到的却是未复权的备用源：原样标在这份日线上。图可以先画，但算价位的地方不能把它当前复权用。 */
    const gotAdj = j.adj === "none" || j.adj === "qfq" || j.adj === "hfq" ? j.adj : adjMode;
    const degraded = ident.kind !== "index" && adjMode !== "none" && (gotAdj === "none" || j.degraded === true);
    const outBars = withMovingAverages(j.bars, ident.kind === "index");
    outBars.adj = gotAdj;
    if (degraded) outBars.degraded = true;
    return {
      bars: outBars,
      period: per,
      adj: gotAdj,
      degraded: degraded,
      source: j.source || "edge",
      asOf: j.asOf || null,
      symbol: sym,
      kind: ident.kind
    };
  }

  /* 临时拿到未复权备用日线的票（多半是池外持仓股）：后台隔一会儿再要前复权，最多两次，要到了交给 onBars。
   * 不这样做的话，这只票这次打开页面期间会一直停在「价位未核验」。同一只票同时只排一轮。 */
  const QFQ_HEAL_DELAYS_MS = [20000, 90000];
  const qfqHealing = {};
  function scheduleQfqRefetch(code, onBars, opts) {
    const o = opts || {};
    const sym = toTxSym(code);
    if (!/^(sh|sz|bj)\d{6}$/.test(sym) || qfqHealing[sym] || typeof onBars !== "function") return false;
    const delays = (Array.isArray(o.delaysMs) && o.delaysMs.length ? o.delaysMs : QFQ_HEAL_DELAYS_MS).slice(0, 2);
    const setTimer = o.setTimer || ((fn, ms) => setTimeout(fn, ms));
    const pull = o.fetchBars || ((s) => fetchPeriodBars(s, "day", "qfq", o.count || 120, { refClose: o.refClose, allowJump: o.allowJump }));
    qfqHealing[sym] = true;
    let i = 0;
    const attempt = async () => {
      let got = null;
      try {
        got = await pull(sym);
      } catch (_e) {
        got = null;
      }
      const bars = got && got.bars;
      if (Array.isArray(bars) && bars.length && !got.degraded && bars.degraded !== true && bars.adj !== "none") {
        delete qfqHealing[sym];
        onBars(bars, { attempt: i + 1, source: got.source || "edge" });
        return;
      }
      i += 1;
      if (i < delays.length) setTimer(attempt, delays[i]);
      else {
        delete qfqHealing[sym];
        if (typeof o.onGiveUp === "function") o.onGiveUp({ attempts: i });
      }
    };
    setTimer(attempt, delays[0]);
    return true;
  }

  async function fetchDailyKline(code, count, period, adj, opts) {
    const sym = toTxSym(code);
    const ident = SYM.resolveCanonicalSymbol(sym);
    const isIdx = ident.ok && ident.kind === "index";
    const n = count || 120;
    const per = period || "day";
    const adjMode = SYM.klineAdjFor(sym, adj || "qfq");
    let edgeRejection = null;
    try {
      return (await fetchPeriodBars(sym, per, adjMode, n, opts)).bars;
    } catch (err) {
      // 边缘不可用可以退到腾讯直连；但若是闸门拒收，直连也失败时要把真正的原因报出去
      if (/^(instrument_mismatch|sanity_gate)/.test(String(err && err.message))) edgeRejection = err;
    }
    try {
      if (DWM_PERIODS.indexOf(per) < 0) throw new Error("direct_period_unsupported");
      const varName = "__txDay_" + sym + "_" + Date.now();
      const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},${per},,,${n},${adjMode === "none" ? "" : adjMode}&_var=${varName}`;
      await injectScript(url, "utf-8", 4500);
      const payload = typeof window !== "undefined" ? window[varName] : null;
      if (typeof window !== "undefined" && varName in window) {
        try { delete window[varName]; } catch (e) { window[varName] = undefined; }
      }
      const node = payload && payload.data && payload.data[sym];
      const raw = (node && ((adjMode !== "none" && node[adjMode + per]) || node[per])) || [];
      if (!Array.isArray(raw) || raw.length === 0) throw new Error("empty_kline");
      const bars = raw.map((r) => ({
        d: r[0],
        o: parseFloat(r[1]),
        c: parseFloat(r[2]),
        h: parseFloat(r[3]),
        l: parseFloat(r[4]),
        v: parseFloat(r[5]) || 0
      }));
      gateKlinePayload(sym, { bars }, { period: per, refClose: opts && opts.refClose, allowJump: opts && opts.allowJump });
      return withMovingAverages(bars, isIdx);
    } catch (err2) {
      throw edgeRejection || err2;
    }
  }

  /* 基本面记录：只收有出处、有日期的事实（监管函、减持期、业绩指引），不收当日技术点评和买卖口令。
   * 内核把它当作带日期的证据读（排雷的「经营指引」「解禁与减持」两项），实时公告 / 快讯优先于它。 */
  const GUIDANCE_LEDGER = {
    "603366": {
      level: "danger",
      asOf: "2026-11-12",
      reason: "上交所已下发《关于有关股价波动事项的监管工作函》，公司同时提示部分董事、高管处于减持计划实施期。",
      regulatory: { regLevel: "danger", regBadge: "交易所监管函", summary: "上交所 2026-11-12 下发《关于有关股价波动事项的监管工作函》。" },
      unlock: { level: "danger", badge: "董事高管减持期", summary: "公司提示部分董事、高管处于减持计划实施期。" },
      sources: [{ label: "中新经纬·上交所监管工作函", url: "https://wap.eastmoney.com/a/202611123929896074.html" }]
    },
    "688981": {
      level: "warn",
      asOf: "2026-11-14",
      reason: "公司给出的四季度毛利率指引为 26%~28%，低于三季度的 29.9%；折旧同比增约三成。",
      sources: [
        { label: "新浪财经·Q4毛利率指引解读", url: "https://cj.sina.cn/articles/view/9035032523/21a87a7cb07201pmq2" },
        { label: "中国闪存市场·业绩会纪要", url: "https://www.chinaflashmarket.com/a/184416" }
      ]
    }
  };

  const exported = {
    LEDGER_DAY,
    LEDGER_PREV_DAY,
    EVENT_CALENDAR,
    REGULATORY_LEDGER,
    GUIDANCE_LEDGER,
    CODE_DISAMBIGUATION,
    LEGACY_CODE_REDIRECTS,
    toTxSym,
    toEmSecid,
    validateAndResolveStockInput,
    searchMarketSecurities,
    injectScript,
    calcBoardLimits,
    parseRecentTicks,
    parseExchangeTimestamp,
    parseTencentQuote,
    shouldAcceptQuote,
    synthesizeIncrementalTick,
    tryFetchEdgeQuotes,
    fetchBatchQuotes,
    fetchRecentTicksTencent,
    createSingleFlightQuoteScheduler,
    fetchIntradayMinute,
    fetchDailyKline,
    fetchPeriodBars,
    scheduleQfqRefetch,
    QFQ_HEAL_DELAYS_MS,
    gateKlinePayload,
    withMovingAverages,
    isIndexSym
  };

  if (typeof window !== "undefined") window.LanShuFeed = exported;
  if (typeof globalThis !== "undefined") globalThis.LanShuFeed = exported;
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
})();
