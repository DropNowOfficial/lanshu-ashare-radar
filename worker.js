// Unified Cloudflare Edge Runtime (Workers Static Assets + Cloudflare Pages _worker.js) — LanShu Radar v3.3.0
// Zero GitHub origin dependency · /api/quotes GBK->UTF-8 1s Edge Proxy · /api/portfolio Dual-Key Lossless KV Sync
// v3.3.0 Additions: /api/global (Eastmoney + Yahoo Edge Fallback) · /api/kline (Multi-period & 5d & Adj) · /api/deals (L1 Ticks) · /api/flashes (CLS + Sina 7x24 Fallback)

const VERSION = "3.3.0";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, If-Match",
  "Access-Control-Max-Age": "86400"
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: Object.assign({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }, CORS_HEADERS, extraHeaders)
  });
}

function toMarketCode(code) {
  const raw = String(code || "").trim().toLowerCase();
  if (/^(?:sh|sz|bj)\d{6}$/.test(raw)) return raw;
  const c = raw.replace(/^(?:sh|sz|bj)/i, "");
  if (!/^\d{6}$/.test(c)) return null;
  if (/^(?:6|5|9)/.test(c) && !/^92/.test(c)) return "sh" + c;
  if (/^(?:8|4|92)/.test(c)) return "bj" + c;
  return "sz" + c;
}

function defaultPortfolioPayload(account) {
  return {
    schemaVersion: VERSION,
    account,
    rev: 1,
    updatedAt: "2026-12-08T18:30:00.000Z",
    costBasis: "diluted",
    feeConfig: { commRate: 0.00025, waiveMin5: false },
    holdings: [
      {
        code: "002081",
        name: "金螳螂",
        shares: 2000,
        totalShares: 2000,
        availableShares: 2000,
        lockedBuyShares: 0,
        cost: 4.48,
        bareAvgYuan: 4.48,
        mwaCostPoolCents: 896000,
        buyCostPoolCents: 896000,
        cycleBuyCostCents: 896000,
        cycleSellNetCents: 0,
        cycleDivNetCents: 0,
        realizedPnlCents: 0,
        symbolUpdatedAt: "2026-12-08T17:15:02.701Z",
        note: "默认记忆持仓 · 建筑装饰公装龙头（券商成本锚点 4.48 元）",
        lots: [
          {
            id: "lot-jtl-1",
            ts: "2026-12-05 14:50",
            type: "ANCHOR",
            shares: 2000,
            priceCents: 448,
            feeCents: 500,
            totalCents: 896000,
            note: "初始记忆底仓 2,000 股 @ 4.48 元（含佣金校准锚点）"
          }
        ]
      },
      {
        code: "000400",
        name: "许继电气",
        shares: 300,
        totalShares: 300,
        availableShares: 300,
        lockedBuyShares: 0,
        cost: 26.29,
        bareAvgYuan: 26.24,
        mwaCostPoolCents: 788700,
        buyCostPoolCents: 788700,
        cycleBuyCostCents: 788700,
        cycleSellNetCents: 0,
        cycleDivNetCents: 0,
        realizedPnlCents: 0,
        symbolUpdatedAt: "2026-12-08T17:15:02.701Z",
        note: "3笔100股碎单含3×¥5底佣垫高+0.05元/股至26.29元（整笔保本26.32元）",
        lots: [
          { id: "lot-xj-1", ts: "2026-12-08 09:42", type: "BUY", shares: 100, priceCents: 2642, feeCents: 500, totalCents: 264700, note: "提醒位首笔试错买入（触发¥5保底佣金）" },
          { id: "lot-xj-2", ts: "2026-12-08 10:38", type: "BUY", shares: 100, priceCents: 2615, feeCents: 500, totalCents: 262000, note: "回踩 26.15 元第一笔加仓（触发¥5保底佣金）" },
          { id: "lot-xj-3", ts: "2026-12-08 14:22", type: "BUY", shares: 100, priceCents: 2615, feeCents: 500, totalCents: 262000, note: "回踩 26.15 元第二笔加仓（触发¥5保底佣金）" }
        ]
      }
    ],
    stars: ["300760", "600941", "601857", "000333", "688981", "688008", "002081", "000400"],
    elderMode: false
  };
}

function sanitizeAccountKey(raw) {
  const cleaned = String(raw || "lanshu-master").trim().replace(/[^a-zA-Z0-9_\-]/g, "").slice(0, 48);
  return cleaned || "lanshu-master";
}

function sanitizePortfolioRecord(account, body, prevRev = 0) {
  const rawHoldings = Array.isArray(body && body.holdings) ? body.holdings : [];
  const holdings = rawHoldings.slice(0, 120).map((h) => {
    if (!h || typeof h !== "object" || !h.code) return null;
    const codeMatch = String(h.code).trim().match(/\d{6}/);
    if (!codeMatch) return null;
    const code = codeMatch[0];
    const shares = Math.max(0, Math.round(Number(h.shares !== undefined ? h.shares : h.totalShares) || 0));
    const cost = Number.isFinite(Number(h.cost)) && Number(h.cost) >= 0 ? +Number(h.cost).toFixed(4) : 0;
    const pool = Number.isFinite(Number(h.mwaCostPoolCents))
      ? Math.round(Number(h.mwaCostPoolCents))
      : (Number.isFinite(Number(h.buyCostPoolCents)) ? Math.round(Number(h.buyCostPoolCents)) : Math.round(shares * cost * 100));
    const locked = Math.max(0, Math.min(shares, Math.round(Number(h.lockedBuyShares || 0))));
    const avail = Number.isFinite(Number(h.availableShares))
      ? Math.max(0, Math.min(shares - locked, Math.round(Number(h.availableShares))))
      : (shares - locked);
    const lots = Array.isArray(h.lots) ? h.lots.slice(-50) : [];
    return {
      code,
      name: String(h.name || code).slice(0, 24),
      shares,
      totalShares: shares,
      availableShares: avail,
      lockedBuyShares: shares - avail,
      cost,
      bareAvgYuan: Number.isFinite(Number(h.bareAvgYuan)) ? +Number(h.bareAvgYuan).toFixed(4) : cost,
      mwaCostPoolCents: pool,
      buyCostPoolCents: pool,
      cycleBuyCostCents: Number.isFinite(Number(h.cycleBuyCostCents)) ? Math.round(Number(h.cycleBuyCostCents)) : pool,
      cycleSellNetCents: Number.isFinite(Number(h.cycleSellNetCents)) ? Math.round(Number(h.cycleSellNetCents)) : 0,
      cycleDivNetCents: Number.isFinite(Number(h.cycleDivNetCents)) ? Math.round(Number(h.cycleDivNetCents)) : 0,
      realizedPnlCents: Number.isFinite(Number(h.realizedPnlCents)) ? Math.round(Number(h.realizedPnlCents)) : 0,
      symbolUpdatedAt: String(h.symbolUpdatedAt || new Date().toISOString()),
      note: String(h.note || "记忆持仓").slice(0, 160),
      lots
    };
  }).filter(Boolean);

  const feeCfg = body && body.feeConfig && typeof body.feeConfig === "object"
    ? {
        commRate: Number.isFinite(Number(body.feeConfig.commRate)) ? Number(body.feeConfig.commRate) : 0.00025,
        waiveMin5: Boolean(body.feeConfig.waiveMin5)
      }
    : { commRate: 0.00025, waiveMin5: false };

  return {
    schemaVersion: VERSION,
    account,
    rev: Math.max(1, (Number(prevRev) || 0) + 1),
    updatedAt: new Date().toISOString(),
    costBasis: body && body.costBasis === "mwa" ? "mwa" : "diluted",
    feeConfig: feeCfg,
    holdings,
    stars: Array.isArray(body && body.stars) ? body.stars.map((s) => String(s).trim()).filter((s) => /^\d{6}$/.test(s)).slice(0, 120) : [],
    elderMode: Boolean(body && body.elderMode)
  };
}

async function handleQuotesProxy(url) {
  const rawList = String(url.searchParams.get("list") || url.searchParams.get("codes") || "").trim();
  if (!rawList) return jsonResponse({ ok: false, error: "missing_list" }, 400);
  const syms = Array.from(new Set(rawList.split(",").map((s) => toMarketCode(s)).filter(Boolean))).slice(0, 80);
  if (!syms.length) return jsonResponse({ ok: false, error: "invalid_symbols" }, 400);
  const chunks = [];
  for (let i = 0; i < syms.length; i += 40) chunks.push(syms.slice(i, i + 40));

  try {
    const texts = await Promise.all(chunks.map(async (part) => {
      const upstream = `https://qt.gtimg.cn/q=${part.join(",")}`;
      const resp = await fetch(upstream, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
          "Referer": "https://gu.qq.com/"
        },
        cf: { cacheTtl: 1, cacheEverything: false }
      });
      if (!resp.ok) throw new Error("upstream_http_" + resp.status);
      const buf = await resp.arrayBuffer();
      return new TextDecoder("gbk").decode(buf);
    }));

    const lines = {};
    const combined = texts.join("\n");
    const re = /v_([a-z]{2}\d{6})="([^"]*)";/g;
    let m;
    while ((m = re.exec(combined)) !== null) {
      if (m[2] && m[2].length > 15) lines[m[1]] = m[2];
    }
    return jsonResponse(
      { ok: true, version: VERSION, ts: new Date().toISOString(), count: Object.keys(lines).length, lines },
      200,
      { "Cache-Control": "public, max-age=1" }
    );
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) }, 502);
  }
}

async function handlePortfolioApi(request, url, env) {
  const acct = sanitizeAccountKey(url.searchParams.get("account"));
  const primaryKey = "acct:" + acct;
  const legacyAltKey = "portfolio:" + acct;
  const kv = env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;

  if (request.method === "GET") {
    if (!kv) return jsonResponse(defaultPortfolioPayload(acct));
    let raw = await kv.get(primaryKey);
    if (!raw) raw = await kv.get(legacyAltKey);
    if (!raw) {
      const seed = defaultPortfolioPayload(acct);
      await kv.put(primaryKey, JSON.stringify(seed));
      return jsonResponse(seed);
    }
    try {
      const parsed = JSON.parse(raw);
      return jsonResponse(Object.assign({ schemaVersion: VERSION, account: acct }, parsed));
    } catch (_e) {
      return jsonResponse(defaultPortfolioPayload(acct));
    }
  }

  if (request.method === "POST" || request.method === "PUT") {
    let body = null;
    try {
      body = await request.json();
    } catch (_e) {
      return jsonResponse({ ok: false, error: "invalid_json" }, 400);
    }
    let prevRev = 0;
    if (kv) {
      try {
        const existingRaw = await kv.get(primaryKey);
        if (existingRaw) {
          const existing = JSON.parse(existingRaw);
          prevRev = Number(existing.rev) || 0;
        }
      } catch (_e) {}
    }
    const clean = sanitizePortfolioRecord(acct, body, prevRev);
    if (kv) await kv.put(primaryKey, JSON.stringify(clean));
    return jsonResponse(Object.assign({ ok: true }, clean));
  }

  return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
}

async function handleGlobal() {
  const keyMap = {
    "KS11": { key: "KOSPI", yahoo: "%5EKS11", name: "韩国 KOSPI", market: "亚太盘前(08:00开盘)", impactSector: "半导体/存储/AI算力", impactStocks: ["688008 澜起科技", "688981 中芯国际", "002371 北方华创"] },
    "SKHYNIX": { key: "SKHYNIX", yahoo: "000660.KS", name: "SK海力士(HBM龙头)", market: "韩国芯片风向标", impactSector: "DDR5/HBM存储芯片链", impactStocks: ["688008 澜起科技", "688981 中芯国际"] },
    "SAMSUNG": { key: "SAMSUNG", yahoo: "005930.KS", name: "三星电子(参考)", market: "韩国芯片风向标", impactSector: "存储与晶圆代工链", impactStocks: ["688008 澜起科技", "688981 中芯国际"] },
    "N225": { key: "N225", yahoo: "%5EN225", name: "日经225", market: "亚太盘前(08:00开盘)", impactSector: "亚太风险偏好/出口制造", impactStocks: ["300750 宁德时代", "002594 比亚迪"] },
    "SOX": { key: "SOX", yahoo: "%5ESOX", name: "费城半导体 SOX", market: "隔夜美股", impactSector: "A股半导体全链条", impactStocks: ["688008 澜起科技", "688981 中芯国际", "002371 北方华创"] },
    "NDX": { key: "NDX", yahoo: "%5ENDX", name: "纳斯达克100", market: "隔夜美股", impactSector: "AI科技/成长股情绪", impactStocks: ["002230 科大讯飞", "300059 东方财富"] },
    "VIX": { key: "VIX", yahoo: "%5EVIX", name: "Cboe VIX 恐慌指数", market: "隔夜波动率", impactSector: "全球权益风险偏好", impactStocks: ["全市场仓位上限参考"] },
    "CN00Y": { key: "A50", yahoo: "FXI", name: "中国大盘ETF/A50风向", market: "海外中国资产", impactSector: "A股大盘权重开盘风向", impactStocks: ["600519 贵州茅台", "601318 中国平安", "600036 招商银行"] },
    "USDCNH": { key: "USDCNH", yahoo: "CNH=X", name: "离岸人民币 USDCNH", market: "外汇实时", impactSector: "北向资金与核心资产", impactStocks: ["600519 贵州茅台", "601318 中国平安"] }
  };
  const secids = "100.KS11,100.N225,100.SOX,100.NDX,100.VIX,104.CN00Y,133.USDCNH";
  const emUrl = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${secids}&fields=f2,f3,f4,f12,f14,f18`;
  try {
    const r = await fetch(emUrl, { headers: { "Referer": "https://quote.eastmoney.com/", "User-Agent": "Mozilla/5.0" } });
    if (!r.ok) throw new Error("em_http_" + r.status);
    const j = await r.json();
    const diff = (j && j.data && Array.isArray(j.data.diff)) ? j.data.diff : [];
    if (!diff.length) throw new Error("em_empty");
    const items = diff.map((row) => {
      const meta = keyMap[row.f12] || { key: row.f12, name: row.f14, market: "全球市场", impactSector: "跨市场情绪", impactStocks: [] };
      const price = typeof row.f2 === "number" ? row.f2 : null;
      const chgPct = typeof row.f3 === "number" ? row.f3 : null;
      return { key: meta.key, name: meta.name, market: meta.market, impactSector: meta.impactSector, impactStocks: meta.impactStocks, price, chgPct, prevClose: typeof row.f18 === "number" ? row.f18 : null, time: "实时边缘抓取" };
    });
    return jsonResponse({ ok: true, version: VERSION, source: "eastmoney", updatedAt: new Date().toISOString(), items });
  } catch (_emErr) {
    try {
      const order = ["KS11", "SKHYNIX", "SAMSUNG", "N225", "SOX", "NDX", "VIX", "USDCNH"];
      const results = await Promise.all(order.map(async (k) => {
        const meta = keyMap[k];
        try {
          const yr = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${meta.yahoo}?interval=1d&range=5d`, {
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36" },
            cf: { cacheTtl: 15, cacheEverything: false }
          });
          if (!yr.ok) return null;
          const yj = await yr.json();
          const ym = yj && yj.chart && yj.chart.result && yj.chart.result[0] && yj.chart.result[0].meta;
          if (!ym || typeof ym.regularMarketPrice !== "number") return null;
          const price = +ym.regularMarketPrice;
          const prev = typeof ym.chartPreviousClose === "number" ? +ym.chartPreviousClose : (typeof ym.previousClose === "number" ? +ym.previousClose : null);
          const chgPct = (prev && prev > 0) ? +(((price - prev) / prev) * 100).toFixed(2) : null;
          return {
            key: meta.key,
            name: meta.name,
            market: meta.market,
            impactSector: meta.impactSector,
            impactStocks: meta.impactStocks,
            price,
            chgPct,
            prevClose: prev,
            time: "实时边缘抓取"
          };
        } catch (_e) {
          return null;
        }
      }));
      const items = results.filter(Boolean);
      if (!items.length) throw new Error("yahoo_fallback_empty");
      return jsonResponse({ ok: true, version: VERSION, source: "yahoo_edge_fallback", updatedAt: new Date().toISOString(), items });
    } catch (e2) {
      return jsonResponse({ ok: false, error: String(e2) }, 502);
    }
  }
}

async function handleKline(url) {
  const code = url.searchParams.get("code") || "";
  const period = url.searchParams.get("period") || "day";
  const adj = url.searchParams.get("adj") || "qfq";
  const count = Math.min(240, Math.max(20, parseInt(url.searchParams.get("count") || "120", 10)));
  const sym = toMarketCode(code);
  if (!sym) return jsonResponse({ ok: false, error: "invalid_code" }, 400);

  try {
    if (period === "5d") {
      const fdUrl = `https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${sym}`;
      const r = await fetch(fdUrl);
      const j = await r.json();
      const stockData = j && j.data && j.data[sym];
      const days = (stockData && Array.isArray(stockData.data)) ? stockData.data : [];
      return jsonResponse({ ok: true, code, period: "5d", days });
    }
    if (/^(15m|30m|60m)$/.test(period)) {
      const mMap = { "15m": "m15", "30m": "m30", "60m": "m60" };
      const mUrl = `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${sym},${mMap[period]},,${count}`;
      const r = await fetch(mUrl);
      const j = await r.json();
      const rows = (j && j.data && j.data[sym] && j.data[sym][mMap[period]]) || [];
      const bars = rows.map((a) => ({ d: String(a[0]), o: +a[1], c: +a[2], h: +a[3], l: +a[4], v: +a[5] }));
      return jsonResponse({ ok: true, code, period, adj, bars });
    }
    const pKey = period === "week" ? "week" : (period === "month" ? "month" : "day");
    const adjParam = adj === "hfq" ? "hfq" : (adj === "none" ? "" : "qfq");
    const fqUrl = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},${pKey},,,${count},${adjParam}`;
    const r = await fetch(fqUrl);
    const j = await r.json();
    const node = j && j.data && j.data[sym];
    const fieldName = adjParam ? (adjParam + pKey) : pKey;
    const rows = (node && (node[fieldName] || node[pKey])) || [];
    const bars = rows.map((a) => ({ d: String(a[0]), o: +a[1], c: +a[2], h: +a[3], l: +a[4], v: +a[5] }));
    return jsonResponse({ ok: true, code, period: pKey, adj: adjParam || "none", bars });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e) }, 502);
  }
}

async function handleDeals(url) {
  const code = url.searchParams.get("code") || "";
  const sym = toMarketCode(code);
  if (!sym) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
  try {
    const dUrl = `https://stock.gtimg.cn/data/index.php?appn=detail&action=data&c=${sym}&p=0`;
    const r = await fetch(dUrl, { headers: { "Referer": "https://gu.qq.com/" } });
    const buf = await r.arrayBuffer();
    const text = new TextDecoder("gbk").decode(buf);
    const match = text.match(/,\s*"([^"]+)"\s*\]/);
    const raw = match ? match[1] : "";
    const ticks = raw ? raw.split("|").map((item) => {
      const f = item.split("/");
      return f.length >= 6 ? { time: f[1], price: parseFloat(f[2]), hands: parseInt(f[3], 10), side: f[5] } : null;
    }).filter((x) => x && !isNaN(x.price) && x.hands > 0) : [];
    return jsonResponse({ ok: true, code, count: ticks.length, ticks });
  } catch (e) {
    return jsonResponse({ ok: false, ticks: [], error: String(e) }, 502);
  }
}

async function handleFlashes() {
  try {
    const fUrl = "https://www.cls.cn/nodeapi/telegraphList?app=CailianpressWeb&os=web&sv=7.7.5&rn=15";
    const r = await fetch(fUrl, { headers: { "Referer": "https://www.cls.cn/", "User-Agent": "Mozilla/5.0" } });
    if (!r.ok) throw new Error("cls_http_" + r.status);
    const j = await r.json();
    const list = (j && j.data && Array.isArray(j.data.roll_data)) ? j.data.roll_data : [];
    if (!list.length) throw new Error("cls_empty");
    const items = list.slice(0, 15).map((x) => {
      const dt = x.ctime ? new Date(x.ctime * 1000) : new Date();
      const bjt = new Date(dt.getTime() + 8 * 3600000);
      return {
        id: "cls_" + (x.id || Math.random().toString(36).slice(2)),
        date: bjt.toISOString().slice(0, 10),
        time: bjt.toISOString().slice(11, 19),
        title: x.title || (x.brief ? x.brief.slice(0, 48) : ""),
        content: x.brief || x.content || x.title || "",
        brief: x.brief || x.content || "",
        level: x.level || "C",
        url: x.id ? `https://www.cls.cn/detail/${x.id}` : "https://www.cls.cn/telegraph"
      };
    });
    return jsonResponse({ ok: true, source: "财联社电报", items });
  } catch (_clsErr) {
    try {
      const sUrl = "https://zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size=15&zhibo_id=152";
      const sr = await fetch(sUrl, {
        headers: { "Referer": "https://finance.sina.com.cn/7x24/", "User-Agent": "Mozilla/5.0" },
        cf: { cacheTtl: 15, cacheEverything: false }
      });
      if (!sr.ok) throw new Error("sina_http_" + sr.status);
      const sj = await sr.json();
      const slist = (sj && sj.result && sj.result.data && sj.result.data.feed && Array.isArray(sj.result.data.feed.list))
        ? sj.result.data.feed.list
        : [];
      const items = slist.slice(0, 15).map((x) => {
        const rawTxt = String(x.rich_text || "").replace(/<[^>]+>/g, "").trim();
        const mTitle = rawTxt.match(/^【([^】]+)】/);
        const ct = String(x.create_time || "");
        return {
          id: "sina_" + (x.id || Math.random().toString(36).slice(2)),
          date: ct.slice(0, 10) || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
          time: ct.slice(11, 19) || new Date(Date.now() + 8 * 3600000).toISOString().slice(11, 19),
          title: mTitle ? mTitle[1] : rawTxt.slice(0, 48),
          content: rawTxt,
          brief: rawTxt,
          level: (x.Important || Number(x.top_value) > 0) ? "A" : "B",
          url: x.docurl || "https://finance.sina.com.cn/7x24/"
        };
      });
      return jsonResponse({ ok: true, source: "新浪财经7x24电报", items });
    } catch (e2) {
      return jsonResponse({ ok: false, items: [], error: String(e2) }, 502);
    }
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/health") {
      return jsonResponse({
        ok: true,
        service: "lanshu-ashare-radar",
        version: VERSION,
        refreshDefaultMs: 1000,
        defaultPollMs: 1000,
        kvBound: Boolean(env && (env.PORTFOLIO_KV || env.LEDGER_KV)),
        assetsBound: Boolean(env && env.ASSETS),
        endpoints: ["/api/health", "/api/quotes", "/api/portfolio", "/api/global", "/api/kline", "/api/deals", "/api/flashes"],
        ts: new Date().toISOString()
      });
    }

    if (path === "/api/quotes") return handleQuotesProxy(url);
    if (path === "/api/portfolio") return handlePortfolioApi(request, url, env);
    if (path === "/api/global") return handleGlobal();
    if (path === "/api/kline") return handleKline(url);
    if (path === "/api/deals") return handleDeals(url);
    if (path === "/api/flashes") return handleFlashes();

    if (path === "/elder" || path === "/elder/") {
      return Response.redirect(`${url.origin}/#/elder`, 302);
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      const assetResp = await env.ASSETS.fetch(request);
      if (assetResp.status !== 404) return assetResp;
      return env.ASSETS.fetch(new Request(new URL("/index.html", url.origin), request));
    }

    return new Response("LanShu Radar Edge Assets Not Bound", { status: 503 });
  }
};
