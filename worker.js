// Unified Cloudflare Edge Runtime (Workers Static Assets + Cloudflare Pages _worker.js) — LanShu Radar v3.2.0
// Zero GitHub origin dependency · /api/quotes GBK->UTF-8 1s Edge Proxy · /api/portfolio Dual-Key Lossless KV Sync

const VERSION = "3.2.0";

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
    stars: ["300760", "600941", "601857", "000333", "688981", "002081", "000400"],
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
  const rawList = String(url.searchParams.get("list") || "").trim();
  if (!rawList) {
    return jsonResponse({ ok: false, error: "missing_list" }, 400);
  }
  const syms = Array.from(new Set(
    rawList.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^(?:sh|sz|bj)\d{6}$/.test(s))
  )).slice(0, 80);

  if (!syms.length) {
    return jsonResponse({ ok: false, error: "invalid_symbols" }, 400);
  }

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
      if (m[2] && m[2].length > 15) {
        lines[m[1]] = m[2];
      }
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
  const kv = env && env.PORTFOLIO_KV ? env.PORTFOLIO_KV : null;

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
    if (kv) {
      await kv.put(primaryKey, JSON.stringify(clean));
    }
    return jsonResponse(Object.assign({ ok: true }, clean));
  }

  return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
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
        kvBound: Boolean(env && env.PORTFOLIO_KV),
        assetsBound: Boolean(env && env.ASSETS),
        ts: new Date().toISOString()
      });
    }

    if (path === "/api/quotes") {
      return handleQuotesProxy(url);
    }

    if (path === "/api/portfolio") {
      return handlePortfolioApi(request, url, env);
    }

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
