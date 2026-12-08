"use strict";
(function () {
  // Authoritative 2026-12-08 Regulatory Status & Ticker Disambiguation Registry (100% announcement-verified)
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

  // High-risk easily confused ticker-code pairs (prevents tracking wrong company on manual code import)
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
    if (c === "000001" || c === "000300") return "sh" + c;
    if (c === "399001" || c === "399006") return "sz" + c;
    // Check BSE 920xxx / 8xxxxx / 4xxxxx BEFORE generic 9-prefix SH B-shares!
    if (/^(92|8|4)/.test(c)) return "bj" + c;
    if (/^(6|900|5)/.test(c)) return "sh" + c;
    return "sz" + c;
  }

  function toEmSecid(code) {
    const raw = String(code || "").trim();
    const c = LEGACY_CODE_REDIRECTS[raw] ? LEGACY_CODE_REDIRECTS[raw].targetCode : raw;
    if (c === "000001" || c === "000300") return "1." + c;
    if (c === "399001" || c === "399006") return "0." + c;
    if (/^(92|8|4)/.test(c)) return "0." + c;
    if (/^6/.test(c)) return "1." + c;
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
    return { byCode, byName, normalizeName };
  }

  // Validates manual stock input to prevent code/name collisions and auto-redirect legacy BSE codes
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

    // Check if namePart explicitly matches another known A-share ticker
    let nameMatchedCode = null;
    if (normName.length >= 2) {
      if (dir.byName[normName]) {
        nameMatchedCode = dir.byName[normName];
      } else {
        // Substring check against known canonical names (>=3 chars or exact non-ambiguous)
        const keys = Object.keys(dir.byName);
        for (let i = 0; i < keys.length; i++) {
          if (keys[i].length >= 3 && (normName.includes(keys[i]) || keys[i].includes(normName))) {
            nameMatchedCode = dir.byName[keys[i]];
            break;
          }
        }
      }
    }

    // Hard block if user entered BOTH a 6-digit code and a stock name that belong to DIFFERENT companies!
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
      if (typeof document === "undefined" || !document.head) {
        reject(new Error("no_dom"));
        return;
      }
      const s = document.createElement("script");
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error("timeout"));
        }
      }, timeoutMs || 4500);
      function cleanup() {
        clearTimeout(timer);
        if (s.parentNode) s.parentNode.removeChild(s);
      }
      s.src = url;
      if (charset) s.charset = charset;
      s.async = true;
      s.onload = () => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve();
        }
      };
      s.onerror = () => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error("script_error"));
        }
      };
      document.head.appendChild(s);
    });
  }

  // Updated for 2026-07-06 Shanghai & Shenzhen Stock Exchange Trading Rules:
  // Main Board ST/*ST daily price limit unified with Main Board regular stocks at ±10% (e.g., ST天山 000877 = ±10%);
  // ChiNext (300/301) & STAR (688/689) = ±20%; BSE (920/8xx/4xx) = ±30%.
  function calcBoardLimits(code, name, prevClose) {
    if (!prevClose || prevClose <= 0) return { limitUp: null, limitDown: null, ratioPct: null };
    const c = String(code || "").trim();
    const isIdx = ["000001", "399001", "399006", "000300"].includes(c);
    if (isIdx) return { limitUp: null, limitDown: null, ratioPct: null };
    const is30 = /^(92|8|4)/.test(c);
    const is20 = /^(300|301|688|689)/.test(c);
    const ratioPct = is30 ? 30 : (is20 ? 20 : 10);
    const prevCents = Math.round(prevClose * 100);
    const roundHalfUpCents = (val) => Math.floor(val + 0.5 + 1e-9) / 100;
    return {
      limitUp: +roundHalfUpCents((prevCents * (100 + ratioPct)) / 100).toFixed(2),
      limitDown: +roundHalfUpCents((prevCents * (100 - ratioPct)) / 100).toFixed(2),
      ratioPct
    };
  }

  function parseRecentTicks(rawTickStr, prevClose) {
    if (!rawTickStr || typeof rawTickStr !== "string") return [];
    const parts = rawTickStr.split("|").filter(Boolean);
    const out = [];
    for (let i = 0; i < parts.length && out.length < 10; i++) {
      const seg = parts[i].split("/");
      if (seg.length < 4) continue;
      const t = seg[0];
      const px = parseFloat(seg[1]);
      const vol = parseInt(seg[2], 10) || 0;
      const side = seg[3];
      if (!Number.isFinite(px) || px <= 0) continue;
      out.push({
        t,
        px: +px.toFixed(2),
        vol,
        side: side === "B" ? "B" : (side === "S" ? "S" : "M"),
        vsPrev: prevClose > 0 ? +(px - prevClose).toFixed(2) : 0
      });
    }
    return out;
  }

  function parseTencentQuote(sym, raw) {
    if (!raw || typeof raw !== "string") return null;
    const f = raw.split("~");
    if (f.length < 40) return null;
    const code = f[2] || sym.slice(2);
    const name = f[1] || "";
    const price = parseFloat(f[3]) || 0;
    const prevClose = parseFloat(f[4]) || 0;
    const open = parseFloat(f[5]) || 0;
    const vol = parseFloat(f[6]) || 0;
    const outerVol = parseFloat(f[7]) || 0;
    const innerVol = parseFloat(f[8]) || 0;
    const high = parseFloat(f[33]) || price;
    const low = parseFloat(f[34]) || price;
    const chg = parseFloat(f[31]);
    const pct = parseFloat(f[32]);
    const amountWan = parseFloat(f[37]) || 0;
    const turnover = parseFloat(f[38]);
    const pe = parseFloat(f[39]);
    const amplitude = parseFloat(f[43]);
    const limitUpRaw = parseFloat(f[47]);
    const limitDownRaw = parseFloat(f[48]);
    const volRatio = parseFloat(f[49]);
    const avgPxRaw = parseFloat(f[51]);
    const timeRaw = f[30] || "";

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
      if (bPx > 0 || aPx > 0) hasRealBook = true;
      bids.push({ px: bPx, vol: bVol });
      asks.push({ px: aPx, vol: aVol });
      sumBid += bVol;
      sumAsk += aVol;
    }

    if (price <= 0 && prevClose <= 0) return null;
    const effPrice = price > 0 ? price : prevClose;
    const effPct = Number.isFinite(pct) ? pct : (prevClose > 0 ? ((effPrice / prevClose) - 1) * 100 : 0);
    const isIdx = ["000001", "399001", "399006", "000300"].includes(code);

    let avgPx = effPrice;
    if (!isIdx && Number.isFinite(avgPxRaw) && avgPxRaw > 0) {
      avgPx = avgPxRaw;
    } else if (!isIdx && vol > 0 && amountWan > 0) {
      const calcAvg = (amountWan * 10000) / (vol * 100);
      if (calcAvg >= low * 0.95 && calcAvg <= high * 1.05) avgPx = calcAvg;
    }

    const lims = calcBoardLimits(code, name, prevClose);
    const limitUp = (Number.isFinite(limitUpRaw) && limitUpRaw > 0) ? +limitUpRaw.toFixed(2) : lims.limitUp;
    const limitDown = (Number.isFinite(limitDownRaw) && limitDownRaw > 0) ? +limitDownRaw.toFixed(2) : lims.limitDown;

    const totalBook = sumBid + sumAsk;
    const committeeDiff = hasRealBook ? (sumBid - sumAsk) : null;
    const committeeRatio = (hasRealBook && totalBook > 0) ? +(((sumBid - sumAsk) / totalBook) * 100).toFixed(2) : null;
    const ticks = parseRecentTicks(f[29] || "", prevClose);

    return {
      sym,
      code,
      name,
      price: +effPrice.toFixed(2),
      prevClose: +prevClose.toFixed(2),
      open: +(open > 0 ? open : effPrice).toFixed(2),
      high: +(high > 0 ? high : effPrice).toFixed(2),
      low: +(low > 0 ? low : effPrice).toFixed(2),
      avgPx: +avgPx.toFixed(2),
      chg: Number.isFinite(chg) ? +chg.toFixed(2) : +(effPrice - prevClose).toFixed(2),
      pct: +effPct.toFixed(2),
      amplitude: Number.isFinite(amplitude) ? +amplitude.toFixed(2) : (prevClose > 0 ? +(((high - low) / prevClose) * 100).toFixed(2) : 0),
      vol,
      outerVol,
      innerVol,
      volRatio: (Number.isFinite(volRatio) && volRatio > 0) ? +volRatio.toFixed(2) : null,
      amountYi: +(amountWan / 10000).toFixed(2),
      turnover: Number.isFinite(turnover) ? +turnover.toFixed(2) : null,
      pe: Number.isFinite(pe) ? +pe.toFixed(2) : null,
      limitUp,
      limitDown,
      committeeDiff,
      committeeRatio,
      timeRaw,
      bids: hasRealBook ? bids : [],
      asks: hasRealBook ? asks : [],
      hasLiveL1: hasRealBook,
      ticks,
      isSeed: false,
      source: "腾讯实时L1"
    };
  }

  async function fetchBatchTencent(codes) {
    const syms = Array.from(new Set(codes.map(toTxSym)));
    const chunks = [];
    for (let i = 0; i < syms.length; i += 28) chunks.push(syms.slice(i, i + 28));
    const results = {};
    const stamp = Date.now();
    for (let c = 0; c < chunks.length; c++) {
      const part = chunks[c];
      const url = `https://qt.gtimg.cn/q=${part.join(",")}?_=${stamp}_${c}`;
      await injectScript(url, "gbk", 4500);
      part.forEach((sym) => {
        const key = "v_" + sym;
        const parsed = parseTencentQuote(sym, typeof window !== "undefined" ? window[key] : null);
        if (parsed) results[parsed.code] = parsed;
      });
    }
    if (Object.keys(results).length === 0) throw new Error("empty_tencent");
    return results;
  }

  async function fetchBatchEastmoney(codes) {
    const secids = Array.from(new Set(codes.map(toEmSecid))).join(",");
    const cbName = "__emFeedCb_" + Date.now() + "_" + Math.floor(Math.random() * 999);
    const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f2,f3,f4,f5,f6,f7,f8,f9,f10,f12,f14,f15,f16,f17,f18&secids=${secids}&cb=${cbName}`;
    return new Promise((resolve, reject) => {
      if (typeof window === "undefined") {
        reject(new Error("no_window"));
        return;
      }
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          delete window[cbName];
          reject(new Error("em_timeout"));
        }
      }, 4500);
      window[cbName] = function (resp) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        delete window[cbName];
        const out = {};
        const diff = resp && resp.data && Array.isArray(resp.data.diff) ? resp.data.diff : [];
        diff.forEach((item) => {
          const code = String(item.f12 || "");
          const price = parseFloat(item.f2);
          const prevClose = parseFloat(item.f18);
          if (!code || (!Number.isFinite(price) && !Number.isFinite(prevClose))) return;
          const eff = Number.isFinite(price) && price > 0 ? price : prevClose;
          const effPrev = Number.isFinite(prevClose) ? prevClose : eff;
          const lims = calcBoardLimits(code, item.f14 || "", effPrev);
          const vol = parseFloat(item.f5) || 0;
          const amt = parseFloat(item.f6) || 0;
          const isIdx = ["000001", "399001", "399006", "000300"].includes(code);
          const avgPx = (!isIdx && vol > 0 && amt > 0) ? +(amt / (vol * 100)).toFixed(2) : +eff.toFixed(2);
          out[code] = {
            sym: toTxSym(code),
            code,
            name: item.f14 || code,
            price: +eff.toFixed(2),
            prevClose: +effPrev.toFixed(2),
            open: +(Number.isFinite(parseFloat(item.f17)) ? parseFloat(item.f17) : eff).toFixed(2),
            high: +(Number.isFinite(parseFloat(item.f15)) ? parseFloat(item.f15) : eff).toFixed(2),
            low: +(Number.isFinite(parseFloat(item.f16)) ? parseFloat(item.f16) : eff).toFixed(2),
            avgPx,
            chg: Number.isFinite(parseFloat(item.f4)) ? +parseFloat(item.f4).toFixed(2) : +(eff - effPrev).toFixed(2),
            pct: Number.isFinite(parseFloat(item.f3)) ? +parseFloat(item.f3).toFixed(2) : 0,
            amplitude: Number.isFinite(parseFloat(item.f7)) ? +parseFloat(item.f7).toFixed(2) : 0,
            vol,
            outerVol: 0,
            innerVol: 0,
            volRatio: Number.isFinite(parseFloat(item.f10)) ? +parseFloat(item.f10).toFixed(2) : null,
            amountYi: +(amt / 1e8).toFixed(2),
            turnover: Number.isFinite(parseFloat(item.f8)) ? +parseFloat(item.f8).toFixed(2) : null,
            pe: Number.isFinite(parseFloat(item.f9)) ? +parseFloat(item.f9).toFixed(2) : null,
            limitUp: lims.limitUp,
            limitDown: lims.limitDown,
            committeeDiff: null,
            committeeRatio: null,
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
      injectScript(url, "utf-8", 4500).catch((err) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          delete window[cbName];
          reject(err);
        }
      });
    });
  }

  async function fetchBatchQuotes(codes) {
    try {
      const data = await fetchBatchTencent(codes);
      return { ok: true, provider: "腾讯实时L1主通道", quotes: data };
    } catch (e1) {
      try {
        const data = await fetchBatchEastmoney(codes);
        return { ok: true, provider: "东财实时备通道", quotes: data };
      } catch (e2) {
        return { ok: false, provider: "2026-12-08 收盘核验快照", quotes: {} };
      }
    }
  }

  async function fetchIntradayMinute(code) {
    const sym = toTxSym(code);
    const varName = "__txMin_" + sym + "_" + Date.now();
    const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${sym}&_var=${varName}`;
    await injectScript(url, "utf-8", 4500);
    const payload = typeof window !== "undefined" ? window[varName] : null;
    if (typeof window !== "undefined") delete window[varName];
    const node = payload && payload.data && payload.data[sym];
    const arr = node && node.data && Array.isArray(node.data.data) ? node.data.data : [];
    const rawDate = String((node && node.data && node.data.date) || "");
    const dateStr = rawDate.length === 8 ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : (rawDate || "2026-12-08");
    const qt = node && node.qt && node.qt[sym];
    const prevClose = qt && qt[4] ? parseFloat(qt[4]) : 0;
    let cumVol = 0;
    let cumAmt = 0;
    let lastPx = prevClose;
    const pts = [];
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

  async function fetchDailyKline(code, count) {
    const sym = toTxSym(code);
    const varName = "__txDay_" + sym + "_" + Date.now();
    const n = count || 120;
    const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},day,,,${n},qfq&_var=${varName}`;
    await injectScript(url, "utf-8", 5000);
    const payload = typeof window !== "undefined" ? window[varName] : null;
    if (typeof window !== "undefined") delete window[varName];
    const node = payload && payload.data && payload.data[sym];
    const raw = (node && (node.qfqday || node.day)) || [];
    if (!Array.isArray(raw) || raw.length === 0) throw new Error("empty_kline");
    const isIdx = ["000001", "399001", "399006", "000300"].includes(String(code));
    const bars = raw.map((r) => ({
      d: r[0],
      o: parseFloat(r[1]),
      c: parseFloat(r[2]),
      h: parseFloat(r[3]),
      l: parseFloat(r[4]),
      v: parseFloat(r[5]) || 0,
      ma5: null,
      ma10: null,
      ma20: null,
      ma50: null,
      ma60: null
    }));
    for (let i = 0; i < bars.length; i++) {
      if (i >= 4) {
        let s = 0; for (let k = i - 4; k <= i; k++) s += bars[k].c;
        bars[i].ma5 = +(s / 5).toFixed(2);
      }
      if (i >= 9) {
        let s = 0; for (let k = i - 9; k <= i; k++) s += bars[k].c;
        bars[i].ma10 = +(s / 10).toFixed(2);
      }
      if (i >= 19) {
        let s = 0; for (let k = i - 19; k <= i; k++) s += bars[k].c;
        bars[i].ma20 = +(s / 20).toFixed(2);
      }
      if (i >= 49) {
        let s = 0; for (let k = i - 49; k <= i; k++) s += bars[k].c;
        bars[i].ma50 = +(s / 50).toFixed(2);
      }
      if (isIdx && i >= 59) {
        let s = 0; for (let k = i - 59; k <= i; k++) s += bars[k].c;
        bars[i].ma60 = +(s / 60).toFixed(2);
      }
    }
    return bars;
  }

  const exported = {
    REGULATORY_LEDGER,
    CODE_DISAMBIGUATION,
    LEGACY_CODE_REDIRECTS,
    toTxSym,
    toEmSecid,
    validateAndResolveStockInput,
    injectScript,
    calcBoardLimits,
    parseTencentQuote,
    fetchBatchQuotes,
    fetchIntradayMinute,
    fetchDailyKline
  };

  if (typeof window !== "undefined") window.LanShuFeed = exported;
  if (typeof module !== "undefined" && module.exports) module.exports = exported;
})();
