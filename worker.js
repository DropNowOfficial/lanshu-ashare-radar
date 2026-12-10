const VERSION = "4.1.0";
const CORS_HEADERS = {
"Access-Control-Allow-Origin": "*",
"Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
"Access-Control-Allow-Headers": "Content-Type, Accept, If-Match, X-GuanChao-Pin",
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
/* @generated:symbol_resolver:begin — 由 scripts/sync_worker.js 从 assets/symbol_resolver.js 生成，勿在此处手改 */
const GuanChaoSymbols = (function () {
  const INDEX_REGISTRY = {
    sh000001: { symbol: "sh000001", exchange: "sh", code: "000001", name: "上证指数", longName: "上证综合指数" },
    sz399001: { symbol: "sz399001", exchange: "sz", code: "399001", name: "深证成指", longName: "深证成份指数" },
    sz399006: { symbol: "sz399006", exchange: "sz", code: "399006", name: "创业板指", longName: "创业板指数" },
    sh000688: { symbol: "sh000688", exchange: "sh", code: "000688", name: "科创50", longName: "上证科创板50成份指数" },
    bj899050: { symbol: "bj899050", exchange: "bj", code: "899050", name: "北证50", longName: "北证50成份指数" },
    sh000300: { symbol: "sh000300", exchange: "sh", code: "000300", name: "沪深300", longName: "沪深300指数" }
  };
  const INDEX_KEYS = ["sh000001", "sz399001", "sz399006", "sh000688", "bj899050", "sh000300"];

  // 单日跳变上限（%）：超过即视为脏数据。指数取 12%，个股取 35%（北交所 ±30% 之上留余量）。
  const JUMP_LIMIT_PCT = { index: 12, stock: 35 };

  const EM_MARKET = { sh: "1", sz: "0", bj: "0" };
  const VENDOR_SUFFIX = { sh: "SH", sz: "SZ", bj: "BJ" };
  const SUFFIX_TO_EXCHANGE = { SH: "sh", SS: "sh", SZ: "sz", BJ: "bj" };

  function fail(reason) {
    return { ok: false, reason: reason, symbol: null, exchange: null, code: null, kind: null, stateKey: null, emSecid: null, name: null, ambiguous: false };
  }

  // 沪市 000xxx、深市 399xxx 与北交所 899xxx 号段只发行指数。
  function isIndexSegment(exchange, code) {
    return (exchange === "sh" && /^000\d{3}$/.test(code)) || (exchange === "sz" && /^399\d{3}$/.test(code)) || (exchange === "bj" && /^899\d{3}$/.test(code));
  }

  function exchangeOfStockCode(code) {
    if (/^92/.test(code) || /^[84]/.test(code)) return "bj";
    if (/^[659]/.test(code)) return "sh";
    return "sz";
  }

  function build(exchange, code, ambiguous) {
    const symbol = exchange + code;
    const isIndex = isIndexSegment(exchange, code);
    const reg = INDEX_REGISTRY[symbol];
    return {
      ok: true,
      reason: null,
      symbol: symbol,
      exchange: exchange,
      code: code,
      kind: isIndex ? "index" : "stock",
      stateKey: isIndex ? symbol : code,
      emSecid: EM_MARKET[exchange] + "." + code,
      name: reg ? reg.name : null,
      ambiguous: Boolean(ambiguous)
    };
  }

  /**
   * @param {string|number} raw  "sh000001" | "000001.SZ" | "600519" | 600519 …
   * @param {{kind?: "index"|"stock", ambiguousDefault?: "index"|"stock"}} [opts]
   *   kind: 调用方明确知道自己要指数还是个股时传入；
   *   ambiguousDefault: 裸码 000001/000300 且未给 kind 时的取向，默认 "stock"。
   */
  function resolveCanonicalSymbol(raw, opts) {
    const o = opts || {};
    let text;
    if (typeof raw === "number") {
      if (!Number.isInteger(raw)) return fail("not_a_code");
      text = String(raw);
    } else if (typeof raw === "string") {
      text = raw.trim();
    } else {
      return fail("not_a_code");
    }
    if (!text) return fail("empty");

    let exchange = null;
    let code = null;
    const prefixed = text.match(/^(sh|sz|bj)(\d{6})$/i);
    const suffixed = text.match(/^(\d{6})\.([A-Za-z]{2})$/);
    if (prefixed) {
      exchange = prefixed[1].toLowerCase();
      code = prefixed[2];
    } else if (suffixed) {
      exchange = SUFFIX_TO_EXCHANGE[suffixed[2].toUpperCase()] || null;
      code = suffixed[1];
      if (!exchange) return fail("unknown_suffix");
    } else if (/^\d{6}$/.test(text)) {
      code = text;
    } else {
      return fail("not_a_code");
    }

    if (exchange) {
      const res = build(exchange, code, false);
      if (o.kind && o.kind !== res.kind) return fail("kind_mismatch");
      return res;
    }

    // 裸码：399xxx 只可能是深市指数，899xxx 只可能是北证指数；000xxx 中与沪市指数重号的才有歧义。
    if (/^399\d{3}$/.test(code)) {
      if (o.kind === "stock") return fail("kind_mismatch");
      return build("sz", code, false);
    }
    if (/^899\d{3}$/.test(code)) {
      if (o.kind === "stock") return fail("kind_mismatch");
      return build("bj", code, false);
    }
    const collidesWithIndex = Boolean(INDEX_REGISTRY["sh" + code]);
    if (o.kind === "index") {
      if (!/^000\d{3}$/.test(code)) return fail("kind_mismatch");
      return build("sh", code, collidesWithIndex);
    }
    if (collidesWithIndex && o.kind !== "stock" && o.ambiguousDefault === "index") {
      return build("sh", code, true);
    }
    return build(exchangeOfStockCode(code), code, collidesWithIndex);
  }

  function isIndexKey(key) {
    return typeof key === "string" && Object.prototype.hasOwnProperty.call(INDEX_REGISTRY, key);
  }

  function stateKeyOf(raw) {
    const r = resolveCanonicalSymbol(raw);
    return r.ok ? r.stateKey : null;
  }

  function toTencentSymbol(raw) {
    const r = resolveCanonicalSymbol(raw);
    return r.ok ? r.symbol : null;
  }

  function toVendorCode(raw) {
    const r = resolveCanonicalSymbol(raw);
    return r.ok ? r.code + "." + VENDOR_SUFFIX[r.exchange] : null;
  }

  // 指数没有除权除息，一律走不复权节点；个股默认前复权。
  function klineAdjFor(raw, requested) {
    const r = resolveCanonicalSymbol(raw);
    if (r.ok && r.kind === "index") return "none";
    return requested === "hfq" || requested === "none" ? requested : "qfq";
  }

  function isValidBar(b) {
    if (!b) return false;
    const vals = [b.o, b.h, b.l, b.c];
    for (let i = 0; i < vals.length; i++) {
      if (typeof vals[i] !== "number" || !Number.isFinite(vals[i]) || vals[i] <= 0) return false;
    }
    return b.h >= b.l;
  }

  /**
   * 写入任何 K 线缓存之前的防呆门卫。
   * @param {Array<{d:string,o:number,h:number,l:number,c:number}>} bars 升序
   * @param {{kind?:string, refClose?:number, period?:string, allowJump?:boolean}} opts
   *   refClose: 已知可信的基准收盘（实时行情昨收，或内置日线末根）；
   *   allowJump: 新股首日 / 恢复上市等确实不设涨跌幅的情形由调用方显式放行。
   */
  function sanityGateBars(bars, opts) {
    const o = opts || {};
    const kind = o.kind === "index" ? "index" : "stock";
    const limit = JUMP_LIMIT_PCT[kind];
    const result = { ok: true, reason: null, detail: "", kind: kind, limitPct: limit, deviationPct: null, refChecked: false };
    function reject(reason, detail) {
      result.ok = false;
      result.reason = reason;
      result.detail = detail;
      return result;
    }
    if (!Array.isArray(bars) || bars.length === 0) return reject("empty", "K线序列为空");
    for (let i = 0; i < bars.length; i++) {
      if (!isValidBar(bars[i])) return reject("bad_bar", "第 " + (i + 1) + " 根K线含非法价格（" + (bars[i] && bars[i].d) + "）");
    }
    const last = bars[bars.length - 1];
    const ref = Number(o.refClose);
    if (Number.isFinite(ref) && ref > 0) {
      result.refChecked = true;
      result.deviationPct = +((last.c / ref - 1) * 100).toFixed(2);
      if (!o.allowJump && Math.abs(result.deviationPct) > limit) {
        return reject(
          "ref_close_mismatch",
          "末根收盘 " + last.c + " 相对基准收盘 " + ref + " 偏离 " + result.deviationPct + "%，超过" + (kind === "index" ? "指数" : "个股") + " ±" + limit + "% 门限，疑似串码或脏数据"
        );
      }
    }
    // 周/月/分钟线的相邻收盘可以合理地超过单日门限，只对日线查序列内跳变。
    const period = o.period || "day";
    if (period === "day" && !o.allowJump) {
      for (let i = 1; i < bars.length; i++) {
        const movePct = (bars[i].c / bars[i - 1].c - 1) * 100;
        if (Math.abs(movePct) > limit) {
          return reject("inner_jump", bars[i].d + " 单日收盘跳变 " + movePct.toFixed(2) + "%（" + bars[i - 1].c + " → " + bars[i].c + "），超过 ±" + limit + "% 门限");
        }
      }
    }
    return result;
  }

  // 4.1 起边缘接口在响应里回写解析后的身份；若与请求不符，直接判脏。
  function assertSameInstrument(requested, response) {
    const want = resolveCanonicalSymbol(requested);
    if (!want.ok) return { ok: false, reason: "bad_request_symbol" };
    const got = response && response.symbol;
    if (!got) return { ok: true, reason: "identity_absent" };
    if (String(got).toLowerCase() !== want.symbol) return { ok: false, reason: "identity_mismatch", want: want.symbol, got: String(got) };
    if (response.kind && response.kind !== want.kind) return { ok: false, reason: "kind_mismatch", want: want.kind, got: response.kind };
    return { ok: true, reason: null };
  }

  return {
    VERSION: "4.1.0",
    INDEX_REGISTRY: INDEX_REGISTRY,
    INDEX_KEYS: INDEX_KEYS,
    JUMP_LIMIT_PCT: JUMP_LIMIT_PCT,
    resolveCanonicalSymbol: resolveCanonicalSymbol,
    isIndexKey: isIndexKey,
    stateKeyOf: stateKeyOf,
    toTencentSymbol: toTencentSymbol,
    toVendorCode: toVendorCode,
    klineAdjFor: klineAdjFor,
    sanityGateBars: sanityGateBars,
    assertSameInstrument: assertSameInstrument
  };
})();
/* @generated:symbol_resolver:end */
// 行情、逐笔等接口：裸码一律按个股解析（指数必须显式带 sh/sz 前缀）。
function toMarketCode(code) {
const r = GuanChaoSymbols.resolveCanonicalSymbol(code);
return r.ok ? r.symbol : null;
}
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function isIsoDate(text) {
if (!ISO_DATE_RE.test(text)) return false;
const t = Date.parse(text + "T00:00:00Z");
return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === text;
}
const POD_SWING = "SWING";
const POD_VALUE = "VALUE_CRISIS";
function normalizePod(v) {
return v === POD_VALUE ? POD_VALUE : POD_SWING;
}
const LEDGER_LABELS = { "lanshu-master": "主理人实战账本", "family-elder": "外婆/家人关爱账本" };
function defaultPortfolioPayload(account) {
return {
schemaVersion: VERSION,
account,
label: LEDGER_LABELS[account] || "",
rev: 0,
updatedAt: new Date(Date.now()).toISOString(),
costBasis: "diluted",
feeConfig: { commRate: 0.00025, waiveMin5: false },
holdings: [],
stars: [],
elderMode: false
};
}
const REGISTRY_ACCOUNT = "__registry";
const REGISTRY_KEY = "acct:" + REGISTRY_ACCOUNT;
const LEGACY_ACCOUNTS = Object.keys(LEDGER_LABELS);
function sanitizeAccountKey(raw) {
const cleaned = String(raw || "lanshu-master").trim().replace(/[^a-zA-Z0-9_\-]/g, "").slice(0, 48);
return cleaned || "lanshu-master";
}
function yuanOrNull(v) {
return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e12 ? Math.round(v) : null;
}
function userFromRecord(key, rec) {
const prof = rec && rec.accountProfile && typeof rec.accountProfile === "object" ? rec.accountProfile : null;
const holdings = rec && Array.isArray(rec.holdings) ? rec.holdings : [];
const cents = prof && typeof prof.principalCents === "number" ? prof.principalCents : null;
const starPerm = prof && prof.permissions && typeof prof.permissions.STAR === "boolean" ? prof.permissions.STAR : null;
return {
key,
label: String((rec && rec.label) || LEDGER_LABELS[key] || key).slice(0, 24),
capitalYuan: cents === null ? null : yuanOrNull(cents / 100),
star688: starPerm !== null ? starPerm : holdings.some((h) => h && /^688/.test(String(h.code || "")) && Number(h.shares) > 0),
elderMode: Boolean(rec && rec.elderMode),
archived: false,
createdAt: String((rec && rec.updatedAt) || new Date(Date.now()).toISOString())
};
}
async function discoverAccounts(kv) {
if (typeof kv.list !== "function") return LEGACY_ACCOUNTS.slice();
const found = [];
let cursor;
for (let page = 0; page < 5; page++) {
const res = await kv.list(cursor ? { prefix: "acct:", cursor } : { prefix: "acct:" });
((res && res.keys) || []).forEach((k) => found.push(String(k.name).slice(5)));
if (!res || res.list_complete || !res.cursor) break;
cursor = res.cursor;
}
return found.filter((k) => k && k !== REGISTRY_ACCOUNT && sanitizeAccountKey(k) === k);
}
async function loadRegistry(kv) {
const raw = await kv.get(REGISTRY_KEY);
if (raw) {
try {
const reg = JSON.parse(raw);
if (reg && Array.isArray(reg.users)) return reg;
} catch (_e) {}
const bad = new Error("registry_corrupt");
bad.status = 500;
throw bad;
}
const users = [];
for (const key of await discoverAccounts(kv)) {
const rec = await eodReadJson(kv, "acct:" + key, null);
if (rec && typeof rec === "object") users.push(userFromRecord(key, rec));
}
const rank = (k) => (LEGACY_ACCOUNTS.includes(k) ? LEGACY_ACCOUNTS.indexOf(k) : LEGACY_ACCOUNTS.length);
users.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
const reg = { v: 1, rev: 1, updatedAt: new Date(Date.now()).toISOString(), users };
await kv.put(REGISTRY_KEY, JSON.stringify(reg));
return reg;
}
function registryView(reg, env, extra) {
return Object.assign({ ok: true, rev: reg.rev, updatedAt: reg.updatedAt, vaultLock: vaultLockOn(env), users: reg.users }, extra || {});
}
function newUserKey(users) {
for (let i = 0; i < 8; i++) {
const key = "u-" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0");
if (!users.some((u) => u.key === key)) return key;
}
return "u-" + Date.now().toString(36) + "zz" + users.length;
}
function applyUserFields(user, body, creating) {
if (body.label !== undefined || creating) {
const label = String(body.label === undefined || body.label === null ? "" : body.label).trim().slice(0, 24);
if (!label) return "invalid_label";
user.label = label;
}
if (body.capitalYuan !== undefined) {
if (body.capitalYuan === null) user.capitalYuan = null;
else if (yuanOrNull(body.capitalYuan) === null) return "invalid_capital";
else user.capitalYuan = yuanOrNull(body.capitalYuan);
}
if (body.star688 !== undefined) user.star688 = Boolean(body.star688);
if (body.elderMode !== undefined) user.elderMode = Boolean(body.elderMode);
if (body.archived !== undefined && !creating) user.archived = Boolean(body.archived);
return null;
}
async function handleUsersApi(request, env) {
const denied = checkPin(request, env);
if (denied) return denied;
const kv = env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
if (!kv) return jsonResponse({ ok: false, error: "kv_not_bound" }, 503);
let reg;
try {
reg = await loadRegistry(kv);
} catch (e) {
return jsonResponse({ ok: false, error: String(e.message || e) }, e.status || 500);
}
if (request.method === "GET") return jsonResponse(registryView(reg, env));
if (request.method !== "POST" && request.method !== "PUT") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
let body = null;
try {
body = await request.json();
} catch (_e) {}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
if (Number.isFinite(body.baseRev) && body.baseRev < reg.rev) return jsonResponse({ ok: false, error: "rev_conflict", currentRev: reg.rev, baseRev: body.baseRev }, 412);
const users = reg.users.map((u) => Object.assign({}, u));
let created = null;
if (body.op === "create") {
if (users.length >= 24) return jsonResponse({ ok: false, error: "too_many_users" }, 409);
const user = { key: newUserKey(users), label: "", capitalYuan: null, star688: false, elderMode: false, archived: false, createdAt: new Date(Date.now()).toISOString() };
const bad = applyUserFields(user, body, true);
if (bad) return jsonResponse({ ok: false, error: bad }, 400);
users.push(user);
created = user.key;
} else if (body.op === "update") {
const user = users.find((u) => u.key === body.key);
if (!user) return jsonResponse({ ok: false, error: "unknown_user" }, 404);
const bad = applyUserFields(user, body, false);
if (bad) return jsonResponse({ ok: false, error: bad }, 400);
} else return jsonResponse({ ok: false, error: "invalid_op" }, 400);
const next = { v: 1, rev: reg.rev + 1, updatedAt: new Date(Date.now()).toISOString(), users };
await kv.put(REGISTRY_KEY, JSON.stringify(next));
return jsonResponse(registryView(next, env, created ? { created } : {}));
}
function isSmallJson(v, maxLen) {
if (!v || typeof v !== "object") return false;
try {
return JSON.stringify(v).length <= maxLen;
} catch (_e) {
return false;
}
}
// 读取时的无损迁移：只补 pod 与账本标签，不改任何股数、成本与分笔明细，也不回写 KV。
function migratePortfolioRecord(account, parsed) {
const out = Object.assign({ schemaVersion: VERSION, account }, parsed);
if (!out.label && LEDGER_LABELS[account]) out.label = LEDGER_LABELS[account];
if (Array.isArray(out.holdings)) {
out.holdings = out.holdings.map((h) => (h && typeof h === "object" ? Object.assign({}, h, { pod: normalizePod(h.pod) }) : h));
}
return out;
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
const extra = {};
if (Number.isFinite(Number(h.hardStop)) && Number(h.hardStop) > 0) extra.hardStop = +Number(h.hardStop).toFixed(4);
if (isSmallJson(h.pyramid, 4000)) extra.pyramid = h.pyramid;
if (typeof h.contractId === "string" && h.contractId) extra.contractId = h.contractId.slice(0, 64);
return Object.assign({
code,
name: String(h.name || code).slice(0, 24),
pod: normalizePod(h.pod),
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
}, extra);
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
elderMode: Boolean(body && body.elderMode),
label: LEDGER_LABELS[account] || String((body && body.label) || "").slice(0, 32),
accountProfile: isSmallJson(body && body.accountProfile, 8000) ? body.accountProfile : null,
valueContracts: Array.isArray(body && body.valueContracts) && isSmallJson(body.valueContracts, 60000) ? body.valueContracts : [],
floorHoldings: Array.isArray(body && body.floorHoldings) && isSmallJson(body.floorHoldings, 8000) ? body.floorHoldings : []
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
function vaultLockOn(env) {
return Boolean(env && typeof env.ADMIN_PIN === "string" && env.ADMIN_PIN.length > 0);
}
function safeEqual(a, b) {
a = String(a);
b = String(b);
let diff = a.length ^ b.length;
const n = Math.max(a.length, b.length);
for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
return diff === 0;
}
function pinGiven(request, env) {
return vaultLockOn(env) && safeEqual(request.headers.get("X-GuanChao-Pin") || "", env.ADMIN_PIN);
}
function checkPin(request, env) {
if (!vaultLockOn(env)) return null;
const got = request.headers.get("X-GuanChao-Pin");
if (!got) return jsonResponse({ ok: false, error: "pin_required", vaultLock: true }, 401);
if (!safeEqual(got, env.ADMIN_PIN)) return jsonResponse({ ok: false, error: "pin_invalid", vaultLock: true }, 401);
return null;
}
async function handlePortfolioApi(request, url, env) {
const acct = sanitizeAccountKey(url.searchParams.get("account"));
const primaryKey = "acct:" + acct;
const legacyAltKey = "portfolio:" + acct;
const kv = env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
const denied = checkPin(request, env);
if (denied) return denied;
if (acct === REGISTRY_ACCOUNT) return jsonResponse({ ok: false, error: "reserved_account" }, 400);
if (request.method === "GET") {
if (!kv) return jsonResponse(defaultPortfolioPayload(acct));
let raw = await kv.get(primaryKey);
if (!raw) raw = await kv.get(legacyAltKey);
if (!raw) return jsonResponse(defaultPortfolioPayload(acct));
try {
const parsed = JSON.parse(raw);
return jsonResponse(migratePortfolioRecord(acct, parsed));
} catch (_e) {
// 损坏的记录原样留在 KV 里等待人工恢复；绝不拿默认账本顶替，以免下一次保存把它覆盖掉。
return jsonResponse({ ok: false, error: "stored_record_corrupt", account: acct }, 500);
}
}
if (request.method === "POST" || request.method === "PUT") {
let body = null;
try {
body = await request.json();
} catch (_e) {
return jsonResponse({ ok: false, error: "invalid_json" }, 400);
}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
if (body.holdings !== undefined && !Array.isArray(body.holdings)) return jsonResponse({ ok: false, error: "invalid_holdings" }, 400);
if (body.account !== undefined && body.account !== null && sanitizeAccountKey(body.account) !== acct) return jsonResponse({ ok: false, error: "account_mismatch", account: acct }, 400);
let prevRev = 0;
let existingRaw = null;
let existing = null;
if (kv) {
existingRaw = await kv.get(primaryKey);
// GET 会回落到旧键，写入时也要认它，否则旧记录会被新键永久遮住
if (!existingRaw) existingRaw = await kv.get(legacyAltKey);
if (existingRaw) {
try {
existing = JSON.parse(existingRaw);
prevRev = Number(existing.rev) || 0;
} catch (_e) {
return jsonResponse({ ok: false, error: "stored_record_corrupt", account: acct }, 500);
}
}
}
// 多设备并发：带 baseRev 的写入若落后于云端版本就拒收，防止旧标签页覆盖别处的新成交。
// 不带 baseRev 的旧版前端照常放行（兼容）。
// baseRev 为准；expectedRev 是同一含义的兼容别名（只在没带 baseRev 时生效）。
const baseRev = Number.isFinite(body.baseRev) ? body.baseRev : Number.isFinite(body.expectedRev) ? body.expectedRev : null;
if (existing && baseRev !== null && baseRev < prevRev) {
return jsonResponse({ ok: false, error: "rev_conflict", currentRev: prevRev, baseRev: baseRev, hint: "云端账本已被其他设备更新，请先重新载入再保存" }, 412);
}
const existingHoldings = existing && Array.isArray(existing.holdings) ? existing.holdings : [];
// 请求体里没带的字段沿用已存值：旧版前端不认识 V10 字段，不能因此把它们抹掉。
const merged = Object.assign({}, body);
if (existing) {
for (const k of ["holdings", "stars", "feeConfig", "costBasis", "elderMode", "accountProfile", "valueContracts", "floorHoldings"]) {
if (merged[k] === undefined && existing[k] !== undefined) merged[k] = existing[k];
}
if (merged.accountProfile === null && existing.accountProfile) merged.accountProfile = existing.accountProfile;
if (!LEDGER_LABELS[acct] && merged.label === undefined && existing.label) merged.label = existing.label;
}
// 扩展字段超限就整单拒收；静默清成空值等于替用户删数据
if ((merged.accountProfile != null && !isSmallJson(merged.accountProfile, 8000)) ||
(Array.isArray(merged.valueContracts) && !isSmallJson(merged.valueContracts, 60000)) ||
(Array.isArray(merged.floorHoldings) && !isSmallJson(merged.floorHoldings, 8000))) {
return jsonResponse({ ok: false, error: "extras_too_large", hint: "accountProfile/floorHoldings 上限 8KB，valueContracts 上限 60KB" }, 413);
}
const clean = sanitizePortfolioRecord(acct, merged, prevRev);
// 以清洗后的结果为准：全是无效代码的列表清洗完也是空的
if (clean.holdings.length === 0 && existingHoldings.length > 0 && body.confirmEmpty !== true) {
return jsonResponse({ ok: false, error: "refuse_empty_overwrite", existingHoldings: existingHoldings.length, hint: "清空已有持仓需要显式传 confirmEmpty: true" }, 409);
}
if (kv) {
if (existingRaw) await kv.put("acct-prev:" + acct, existingRaw);
await kv.put(primaryKey, JSON.stringify(clean));
}
return jsonResponse(Object.assign({ ok: true }, clean));
}
return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
}
/* 自建因子：每个用户一份，单独存在 factors:<用户> 这个键里——不进账本记录，账本的任何一个字节都不会因为它改变。
 * 这里只存不算：公式是一段文本，边缘从不执行它；页面上由白名单解释器（assets/factor_forge.js）解析，也不经过 eval。
 * 口令锁与账本同一把；baseRev 落后于已存版本一律 412。 */
const FACTOR_MAX = 24;
const FACTOR_EXPR_RE = /^[A-Za-z0-9_+\-*/().,<>=! \t]{1,240}$/;
const FACTOR_NAME_RE = /^[^<>&"'`\\\u0000-\u001f]{1,24}$/;
function sanitizeFactorList(list) {
if (!Array.isArray(list) || list.length > FACTOR_MAX) return null;
const out = [];
for (const f of list) {
if (!f || typeof f !== "object") return null;
const name = typeof f.name === "string" ? f.name.trim() : "";
const expr = typeof f.expr === "string" ? f.expr.trim() : "";
const dir = f.dir === -1 ? -1 : f.dir === 1 || f.dir === undefined ? 1 : null;
if (!FACTOR_NAME_RE.test(name) || !FACTOR_EXPR_RE.test(expr) || dir === null) return null;
const id = typeof f.id === "string" && /^[A-Za-z0-9_\-]{1,32}$/.test(f.id) ? f.id : "f" + (out.length + 1);
const note = typeof f.note === "string" ? f.note.replace(/[<>&"'`\\\u0000-\u001f]/g, "").slice(0, 80) : "";
out.push({ id, name, expr, dir, note });
}
return out;
}
async function handleFactorsApi(request, url, env) {
const denied = checkPin(request, env);
if (denied) return denied;
const acct = sanitizeAccountKey(url.searchParams.get("account"));
if (acct === REGISTRY_ACCOUNT) return jsonResponse({ ok: false, error: "reserved_account" }, 400);
const kv = env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
const key = "factors:" + acct;
let stored = null;
if (kv) {
const raw = await kv.get(key);
if (raw) {
try {
stored = JSON.parse(raw);
} catch (_e) {
return jsonResponse({ ok: false, error: "stored_record_corrupt", account: acct }, 500);
}
}
}
const prevRev = stored ? Number(stored.rev) || 0 : 0;
if (request.method === "GET") return jsonResponse({ ok: true, account: acct, rev: prevRev, updatedAt: (stored && stored.updatedAt) || null, factors: stored && Array.isArray(stored.factors) ? stored.factors : [] });
if (request.method !== "PUT" && request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
let body = null;
try {
body = await request.json();
} catch (_e) {}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
const factors = sanitizeFactorList(body.factors);
if (!factors) return jsonResponse({ ok: false, error: "invalid_factors", hint: "最多 24 个；名字 1~24 字、不带尖括号和引号；公式 1~240 字、只含字母数字与 + - * / ( ) , . < > = !" }, 400);
if (Number.isFinite(body.baseRev) && body.baseRev < prevRev) return jsonResponse({ ok: false, error: "rev_conflict", currentRev: prevRev, baseRev: body.baseRev }, 412);
if (!kv) return jsonResponse({ ok: false, error: "kv_not_bound" }, 503);
const next = { v: 1, account: acct, rev: prevRev + 1, updatedAt: new Date(Date.now()).toISOString(), factors };
await kv.put(key, JSON.stringify(next));
return jsonResponse({ ok: true, account: acct, rev: next.rev, updatedAt: next.updatedAt, factors });
}
async function handleGlobal() {
const keyMap = {
"KS11": { key: "KOSPI", yahoo: "%5EKS11", name: "韩国 KOSPI", market: "亚太盘前(08:00开盘)", impactSector: "半导体/存储/AI算力" },
"SKHYNIX": { key: "SKHYNIX", yahoo: "000660.KS", name: "SK海力士(HBM龙头)", market: "韩国芯片风向标", impactSector: "DDR5/HBM存储芯片链" },
"SAMSUNG": { key: "SAMSUNG", yahoo: "005930.KS", name: "三星电子(参考)", market: "韩国芯片风向标", impactSector: "存储与晶圆代工链" },
"N225": { key: "N225", yahoo: "%5EN225", name: "日经225", market: "亚太盘前(08:00开盘)", impactSector: "亚太风险偏好/出口制造" },
"SOX": { key: "SOX", yahoo: "%5ESOX", name: "费城半导体 SOX", market: "隔夜美股", impactSector: "A股半导体全链条" },
"NDX": { key: "NDX", yahoo: "%5ENDX", name: "纳斯达克100", market: "隔夜美股", impactSector: "AI科技/成长股情绪" },
"VIX": { key: "VIX", yahoo: "%5EVIX", name: "Cboe VIX 恐慌指数", market: "隔夜波动率", impactSector: "全球权益风险偏好" },
"CN00Y": { key: "A50", yahoo: "FXI", name: "中国大盘ETF/A50风向", market: "海外中国资产", impactSector: "A股大盘权重开盘风向" },
"USDCNH": { key: "USDCNH", yahoo: "CNH=X", name: "离岸人民币 USDCNH", market: "外汇实时", impactSector: "北向资金与核心资产" }
};
const yahooHeaders = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36" };
const fromYahoo = async (k) => {
const meta = keyMap[k];
try {
const yr = await fetchWithTimeout(`https://query1.finance.yahoo.com/v8/finance/chart/${meta.yahoo}?interval=1d&range=5d`, { headers: yahooHeaders, cf: { cacheTtl: 15, cacheEverything: false } }, 5000);
if (!yr.ok) return null;
const snap = yahooDailySnapshot(await yr.json());
if (!snap) return null;
return Object.assign({ key: meta.key, name: meta.name, market: meta.market, impactSector: meta.impactSector }, snap);
} catch (_e) {
return null;
}
};
// 100.NDX 在东财是纳斯达克综指，不是纳斯达克 100：不向东财要这一项，纳指 100 一律取 Yahoo %5ENDX。
const secids = "100.KS11,100.N225,100.SOX,100.VIX,104.CN00Y,133.USDCNH";
// 必须齐的八项。东财要 N 个只回 M 个时不报错（2026-12-10 线上核到：SOX、VIX 被整行漏掉），所以逐项核对，缺的、不全的都去 Yahoo 补。
const CANON = ["KS11", "SKHYNIX", "SAMSUNG", "N225", "SOX", "NDX", "VIX", "USDCNH"];
const filled = (it) => (it ? [it.price, it.chgPct].filter((v) => typeof v === "number" && Number.isFinite(v)).length + (it.asOf ? 1 : 0) : 0);
// f124 = 该行情的更新时间（秒）。拿不到就是 asOf:null，由前端判为「未核验」，不拿抓取时间冒充行情时间。
const emUrl = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${secids}&fields=f2,f3,f4,f12,f14,f18,f124`;
try {
const r = await fetchWithTimeout(emUrl, { headers: { "Referer": "https://quote.eastmoney.com/", "User-Agent": "Mozilla/5.0" } }, 5000);
if (!r.ok) throw new Error("em_http_" + r.status);
const j = await r.json();
const diff = (j && j.data && Array.isArray(j.data.diff)) ? j.data.diff : [];
if (!diff.length) throw new Error("em_empty");
const byKey = new Map();
diff.forEach((row) => {
// 东财的 NDX 行即使回来也不用（综指冒充纳指 100）
if (row.f12 === "NDX") return;
const meta = keyMap[row.f12] || { key: row.f12, name: row.f14, market: "全球市场", impactSector: "跨市场情绪" };
const price = typeof row.f2 === "number" ? row.f2 : null;
const chgPct = typeof row.f3 === "number" ? row.f3 : null;
const asOf = typeof row.f124 === "number" && row.f124 > 1e9 ? new Date(row.f124 * 1000).toISOString() : null;
if (!byKey.has(meta.key)) byKey.set(meta.key, { key: meta.key, name: meta.name, market: meta.market, impactSector: meta.impactSector, price, chgPct, prevClose: typeof row.f18 === "number" ? row.f18 : null, chgBasis: chgPct === null ? null : "prev_daily_close", asOf });
});
const need = CANON.filter((k) => filled(byKey.get(keyMap[k].key)) < 3);
const got = await Promise.all(need.map(fromYahoo));
const backfilled = [];
got.forEach((y) => {
// Yahoo 也不全时，谁有效字段多用谁；一样多就留东财那行
if (y && filled(y) > filled(byKey.get(y.key))) {
byKey.set(y.key, y);
backfilled.push(y.key);
}
});
const order = CANON.map((k) => keyMap[k].key);
const items = order.map((k) => byKey.get(k)).filter(Boolean).concat(Array.from(byKey.values()).filter((it) => order.indexOf(it.key) < 0));
return jsonResponse({ ok: true, version: VERSION, source: "eastmoney", backfilled, updatedAt: new Date().toISOString(), items });
} catch (_emErr) {
try {
const items = (await Promise.all(CANON.map(fromYahoo))).filter(Boolean);
if (!items.length) throw new Error("yahoo_fallback_empty");
return jsonResponse({ ok: true, version: VERSION, source: "yahoo_edge_fallback", updatedAt: new Date().toISOString(), items });
} catch (e2) {
return jsonResponse({ ok: false, error: String(e2) }, 502);
}
}
}
/* Yahoo chart（interval=1d&range=5d）→ 最新价、上一交易日收盘、行情时间。
 * 有两根以上日线时不能用 meta.chartPreviousClose：range=5d 时它是 5 个交易日前的收盘价，拿它算出来的是 5 日涨跌幅。
 * 做法：上一个交易日的那根有效收盘才是昨收；整段只回一根当日线时才采用 chartPreviousClose；两样都没有，涨跌幅给 null。 */
function yahooDailySnapshot(yj) {
const res = yj && yj.chart && yj.chart.result && yj.chart.result[0];
const ym = res && res.meta;
if (!ym || typeof ym.regularMarketPrice !== "number") return null;
const price = +ym.regularMarketPrice;
const ts = Array.isArray(res.timestamp) ? res.timestamp : [];
const cl = (res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close) || [];
const bars = [];
for (let i = 0; i < cl.length; i++) if (typeof cl[i] === "number" && Number.isFinite(cl[i])) bars.push({ t: typeof ts[i] === "number" ? ts[i] : null, c: cl[i] });
const rmt = typeof ym.regularMarketTime === "number" && ym.regularMarketTime > 1e9 ? ym.regularMarketTime : null;
let prev = null;
if (bars.length) {
const last = bars[bars.length - 1];
if (rmt !== null && last.t !== null) {
// 有行情时间：昨收 = 时间戳比行情时间早满 24 小时的最后一根有效日线。
// 24 小时外汇（CNH=X）当天会有两根——00:00 的日线和时间戳等于（或略晚于）行情时间的「活」线——它们是同一个交易日，
// 「倒数第二根」因此可能还是今天；只按「是不是最后一根」判会把今天当昨收，算出 0%。
for (let i = bars.length - 1; i >= 0; i--) {
if (bars[i].t !== null && rmt - bars[i].t >= 86400) {
prev = bars[i].c;
break;
}
}
} else {
// 没有行情时间：看最后一根的收盘价是否等于最新价来判断它是不是当天这根
const lastIsCurrent = Math.abs(last.c - price) <= Math.abs(price) * 1e-6;
if (!lastIsCurrent) prev = last.c;
else if (bars.length >= 2) prev = bars[bars.length - 2].c;
}
}
// 上游整段只回了一根日线，而且它就是当天这根（24 小时外汇 CNH=X 在 5d / 10d / 1mo 下都是这样）：
// 这时 meta.chartPreviousClose 是「这一根之前的收盘」，也就是昨收，可以用。
// 多于一个时间戳时它是区间起点之前的收盘（5 日前），照旧不用——所以判的是时间戳个数，不是有效收盘个数。
if (prev === null && ts.length === 1 && bars.length === 1 && typeof ym.chartPreviousClose === "number" && Number.isFinite(ym.chartPreviousClose) && ym.chartPreviousClose > 0) prev = +ym.chartPreviousClose;
const chgPct = prev !== null && prev > 0 ? +(((price - prev) / prev) * 100).toFixed(2) : null;
return { price, chgPct, prevClose: prev, chgBasis: chgPct === null ? null : "prev_daily_close", asOf: rmt !== null ? new Date(rmt * 1000).toISOString() : null };
}
function parseTencentKlineRows(rows) {
return (Array.isArray(rows) ? rows : [])
.map((a) => ({ d: String(a[0]), o: +a[1], c: +a[2], h: +a[3], l: +a[4], v: +a[5] }))
.filter((b) => Number.isFinite(b.o) && Number.isFinite(b.c) && Number.isFinite(b.h) && Number.isFinite(b.l));
}
async function handleKline(url) {
const code = url.searchParams.get("code") || "";
const period = url.searchParams.get("period") || "day";
// 4.1 之前的前端对指数发裸码 000001 / 000300；K 线接口对这两个歧义码按指数解析并在响应里标注，
// 新前端一律发带前缀的规范符号，不依赖这条兼容分支。
const inst = GuanChaoSymbols.resolveCanonicalSymbol(code, { ambiguousDefault: "index" });
if (!inst.ok) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const sym = inst.symbol;
const identity = { code, symbol: sym, kind: inst.kind, ambiguous: inst.ambiguous };
const start = url.searchParams.get("start");
const end = url.searchParams.get("end");
const ranged = Boolean(start || end);
if (ranged && (!start || !end || !isIsoDate(start) || !isIsoDate(end) || start > end)) {
return jsonResponse({ ok: false, error: "invalid_range" }, 400);
}
const count = ranged
? 800
: Math.min(240, Math.max(20, parseInt(url.searchParams.get("count") || "120", 10) || 120));
const asOf = new Date().toISOString();
// 五日分时 / 分钟线：只有腾讯一个来源。失败时回结构化 502，写明原因，前端据此显示「未取到」。
if (period === "5d" || /^(15m|30m|60m)$/.test(period)) {
try {
if (period === "5d") {
const j = await tencentKlineJson(`https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${sym}`);
const stockData = j && j.data && j.data[sym];
const days = (stockData && Array.isArray(stockData.data)) ? stockData.data : [];
return jsonResponse(Object.assign({ ok: true }, identity, { period: "5d", days, asOf, source: "tencent_day_query" }));
}
const mMap = { "15m": "m15", "30m": "m30", "60m": "m60" };
const j = await tencentKlineJson(`https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${sym},${mMap[period]},,${count}`);
const rows = (j && j.data && j.data[sym] && j.data[sym][mMap[period]]) || [];
return jsonResponse(Object.assign({ ok: true }, identity, { period, adj: "none", bars: parseTencentKlineRows(rows), asOf, source: "tencent_mkline" }));
} catch (e) {
return jsonResponse(Object.assign({ ok: false }, identity, { period, error: upstreamErrName(e), asOf }), 502);
}
}
// 日 / 周 / 月线：腾讯为主；腾讯出任何问题（非 JSON、HTTP 错误、断连、超时、空）都换新浪日线。
// 新浪是未复权数据，周 / 月线由它的日线聚合而来；降级结果如实标注 adj:"none"、degraded:true。
const pKey = period === "week" ? "week" : (period === "month" ? "month" : "day");
const adjMode = GuanChaoSymbols.klineAdjFor(sym, url.searchParams.get("adj") || "qfq");
const adjParam = adjMode === "none" ? "" : adjMode;
const fqUrl = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},${pKey},${ranged ? start : ""},${ranged ? end : ""},${count},${adjParam}`;
const attempts = [];
let bars = [];
let source = "tencent_fqkline";
let adjOut = adjMode;
let primaryOk = false;
try {
const j = await tencentKlineJson(fqUrl);
if (j && typeof j.code === "number" && j.code !== 0) throw new Error("upstream_error_code_" + j.code);
const node = j && j.data && j.data[sym];
const fieldName = adjParam ? (adjParam + pKey) : pKey;
bars = parseTencentKlineRows((node && (node[fieldName] || node[pKey])) || []);
primaryOk = true;
attempts.push({ source: "tencent_fqkline", ok: true, bars: bars.length });
} catch (e) {
attempts.push({ source: "tencent_fqkline", ok: false, error: upstreamErrName(e) });
}
if (!primaryOk || bars.length === 0 || (bars.length < 5 && /^bj899/.test(sym) && pKey === "day")) {
try {
const want = ranged ? 1023 : (pKey === "day" ? count : Math.min(1023, count * (pKey === "week" ? 5 : 22)));
let alt = await fetchSinaDailyBars(sym, want, 1023);
if (ranged) alt = alt.filter((b) => b.d >= start && b.d <= end);
if (pKey !== "day") alt = aggregateDailyBars(alt, pKey);
if (!ranged) alt = alt.slice(-count);
attempts.push({ source: "sina_kline", ok: true, bars: alt.length });
if (alt.length > bars.length) {
bars = alt;
source = "sina_kline_fallback";
adjOut = "none";
}
} catch (e) {
attempts.push({ source: "sina_kline", ok: false, error: upstreamErrName(e) });
}
}
if (!primaryOk && source !== "sina_kline_fallback") {
return jsonResponse(Object.assign({ ok: false }, identity, { period: pKey, error: "all_upstreams_failed", attempts, asOf }), 502);
}
const payload = Object.assign({ ok: true }, identity, { period: pKey, adj: adjOut, bars, asOf, source });
if (source === "sina_kline_fallback") {
payload.degraded = true;
payload.attempts = attempts;
}
if (ranged) payload.range = { start, end };
return jsonResponse(payload);
}
const TENCENT_KLINE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
function upstreamErrName(e) {
if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return "upstream_timeout";
const m = String((e && e.message) || e || "unknown");
return /^[a-z0-9_]+$/i.test(m) ? m.slice(0, 80) : "upstream_unreachable";
}
// 腾讯行情接口：带浏览器 UA 与 gu.qq.com 来源，否则边缘节点上常被回一页 HTML。超时 6 秒。
async function tencentKlineJson(u) {
const r = await fetchWithTimeout(u, { headers: { "User-Agent": TENCENT_KLINE_UA, Referer: "https://gu.qq.com/", Accept: "application/json,text/plain,*/*" } }, 6000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
const text = await r.text();
try {
return JSON.parse(text);
} catch (_e) {
throw new Error("upstream_not_json");
}
}
// 日线聚合成周线 / 月线：开=首日开，高=最高，低=最低，收=末日收，量=求和；日期取该周（月）最后一个交易日。
function aggregateDailyBars(bars, unit) {
const out = [];
let key = null;
for (const b of bars) {
let k;
if (unit === "month") k = b.d.slice(0, 7);
else {
const t = Date.parse(b.d + "T00:00:00Z");
const dow = (new Date(t).getUTCDay() + 6) % 7;
k = new Date(t - dow * 86400000).toISOString().slice(0, 10);
}
if (k !== key) {
out.push({ d: b.d, o: b.o, c: b.c, h: b.h, l: b.l, v: b.v });
key = k;
} else {
const w = out[out.length - 1];
w.d = b.d;
w.c = b.c;
if (b.h > w.h) w.h = b.h;
if (b.l < w.l) w.l = b.l;
w.v += b.v;
}
}
return out;
}
// ===================== 盘后 EOD 管线（GC-09） =====================
// 两个时点（UTC cron）：北京 15:35 收盘落库；北京 05:15 兜底补抓并覆盖前一日修正值。
const EOD_CRONS = [
{ cron: "35 7 * * 1-5", beijing: "15:35", purpose: "A 股收盘后落库" },
{ cron: "15 21 * * *", beijing: "05:15", purpose: "次日凌晨补抓与校正" }
];
const EOD_CORE = ["sh000001", "sz399001", "sz399006", "sh000300", "sh600176", "sh511990", "sh511880"];
const EOD_MAX_PER_RUN = 40;
const EOD_KEEP_BARS = 400;
function eodKv(env) {
return env && (env.PORTFOLIO_KV || env.LEDGER_KV) ? (env.PORTFOLIO_KV || env.LEDGER_KV) : null;
}
function eodResolve(code) {
// 这里裸码一律是个股；指数必须带交易所前缀。
const inst = GuanChaoSymbols.resolveCanonicalSymbol(code, { ambiguousDefault: "stock" });
return inst && inst.ok ? inst : null;
}
function decodeSmartboxUnicode(str) {
return String(str || "").replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
async function handleSearchProxy(url) {
const q = String(url.searchParams.get("q") || "").trim();
if (!q) return jsonResponse({ ok: true, items: [] });
const builtin = [
{ mkt: "sh", code: "000001", symbol: "sh000001", stateKey: "sh000001", name: "上证指数", py: "szzs", kind: "index", tag: "指数" },
{ mkt: "sz", code: "399001", symbol: "sz399001", stateKey: "sz399001", name: "深证成指", py: "szcz", kind: "index", tag: "指数" },
{ mkt: "sz", code: "399006", symbol: "sz399006", stateKey: "sz399006", name: "创业板指", py: "cybz", kind: "index", tag: "指数" },
{ mkt: "sh", code: "000688", symbol: "sh000688", stateKey: "sh000688", name: "科创50", py: "kc50", kind: "index", tag: "指数" },
{ mkt: "bj", code: "899050", symbol: "bj899050", stateKey: "bj899050", name: "北证50", py: "bz50", kind: "index", tag: "指数" },
{ mkt: "sh", code: "000300", symbol: "sh000300", stateKey: "sh000300", name: "沪深300", py: "hs300", kind: "index", tag: "指数" }
];
const ql = q.toLowerCase();
const localHits = builtin.filter((b) => b.code.includes(ql) || b.name.toLowerCase().includes(ql) || b.py.includes(ql));
try {
const sbUrl = "https://smartbox.gtimg.cn/s3/?v=2&t=all&c=1&q=" + encodeURIComponent(q);
const r = await fetchWithTimeout(sbUrl, { headers: { "User-Agent": BOARD_UA, "Referer": "https://gu.qq.com/" } }, 4500);
if (!r.ok) throw new Error("smartbox_http_" + r.status);
const txt = await r.text();
const m = txt.match(/v_hint="([^"]*)"/);
const seen = new Set(localHits.map((x) => x.symbol));
const out = localHits.slice();
if (m && m[1] && m[1] !== "N") {
m[1].split("^").forEach((row) => {
const p = row.split("~");
if (p.length < 5) return;
const mkt = String(p[0] || "").toLowerCase();
const code = String(p[1] || "").trim();
const rawType = String(p[4] || "").toUpperCase();
if (!["sh", "sz", "bj"].includes(mkt) || !/^\d{6}$/.test(code)) return;
if (!/^(GP|ETF|LOF|ZS)/.test(rawType)) return;
const sym = mkt + code;
if (seen.has(sym)) return;
const isIdx = rawType === "ZS" || GuanChaoSymbols.isIndexKey(sym);
if (isIdx && !GuanChaoSymbols.isIndexKey(sym)) return;
seen.add(sym);
const name = decodeSmartboxUnicode(p[2]).trim();
const py = String(p[3] || "").toLowerCase();
const tag = isIdx ? "指数" : /^ETF/.test(rawType) ? "ETF" : /^LOF/.test(rawType) ? "LOF" : code.startsWith("688") ? "科创" : code.startsWith("300") ? "创业" : /^(92|8|4)/.test(code) ? "北交" : "A股";
out.push({ mkt, code, symbol: sym, stateKey: isIdx ? sym : code, name, py, kind: isIdx ? "index" : "stock", tag });
});
}
return jsonResponse({ ok: true, items: out.slice(0, 16) }, 200, { "Cache-Control": "public, max-age=60" });
} catch (err) {
return jsonResponse({ ok: localHits.length > 0, items: localHits, error: String(err && err.message ? err.message : err) }, localHits.length ? 200 : 502);
}
}
async function fetchSinaDailyBars(sym, count, maxLen) {
const n = Math.min(Number(maxLen) > 0 ? Number(maxLen) : 240, Math.max(20, Number(count) || 120));
const u = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${encodeURIComponent(sym)}&scale=240&ma=no&datalen=${n}`;
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, "Referer": "https://finance.sina.com.cn/" } }, 5000);
if (!r.ok) throw new Error("sina_kline_http_" + r.status);
const text = await r.text();
let rows;
try {
rows = JSON.parse(text);
} catch (_e) {
throw new Error("sina_kline_not_json");
}
if (!Array.isArray(rows)) return [];
return rows.map((x) => ({
d: String(x.day || "").slice(0, 10),
o: +Number(x.open).toFixed(2),
c: +Number(x.close).toFixed(2),
h: +Number(x.high).toFixed(2),
l: +Number(x.low).toFixed(2),
v: Math.round(Number(x.volume) || 0)
})).filter((b) => isIsoDate(b.d) && Number.isFinite(b.c) && b.c > 0);
}
async function eodFetchDaily(sym, count) {
const adj = GuanChaoSymbols.klineAdjFor(sym, "qfq");
const adjParam = adj === "none" ? "" : adj;
const j = await tencentKlineJson(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},day,,,${count},${adjParam}`);
const node = j && j.data && j.data[sym];
const rows = (node && (node[adjParam ? adjParam + "day" : "day"] || node.day)) || [];
let bars = parseTencentKlineRows(rows).filter((b) => b && isIsoDate(b.d) && b.c > 0);
if (bars.length === 0 || (bars.length < 5 && /^bj899/.test(sym))) {
try {
const sb = await fetchSinaDailyBars(sym, count);
if (sb.length > bars.length) bars = sb;
} catch (_e) {}
}
if (!bars.length) throw new Error("empty_bars");
return { adj, bars };
}
function eodMergeBars(oldBars, newBars) {
const byDate = new Map();
(Array.isArray(oldBars) ? oldBars : []).forEach((b) => b && b.d && byDate.set(b.d, b));
newBars.forEach((b) => byDate.set(b.d, b));
return Array.from(byDate.values()).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).slice(-EOD_KEEP_BARS);
}
async function eodReadJson(kv, key, fallback) {
try {
const raw = await kv.get(key);
return raw ? JSON.parse(raw) : fallback;
} catch (_e) {
return fallback;
}
}
// 北京时间 15:30 之前取到的「当天那根」还没收盘，不能当日线写进归档。
const EOD_SETTLE_MIN = 15 * 60 + 30;
function eodSettledBars(bars, asOf) {
const t = Date.parse(asOf);
if (!Array.isArray(bars) || !Number.isFinite(t)) return Array.isArray(bars) ? bars : [];
const bj = new Date(t + 8 * 3600e3);
const day = bj.toISOString().slice(0, 10);
const mins = bj.getUTCHours() * 60 + bj.getUTCMinutes();
if (mins >= EOD_SETTLE_MIN) return bars;
return bars.filter((b) => !(b && b.d === day));
}
async function eodStore(kv, inst, fetched, asOf) {
const key = "eod:" + inst.symbol;
const prev = await eodReadJson(kv, key, null);
// 复权口径变了就不与旧序列混拼
const base = prev && prev.adj === fetched.adj ? eodSettledBars(prev.bars, prev.asOf) : [];
const settled = eodSettledBars(fetched.bars, asOf);
if (!settled.length && !base.length) return null;
const bars = eodMergeBars(base, settled);
const rec = { symbol: inst.symbol, kind: inst.kind, adj: fetched.adj, asOf, lastBarDate: bars[bars.length - 1].d, bars };
await kv.put(key, JSON.stringify(rec));
return rec;
}
async function eodCollectSymbols(kv) {
const set = new Set(EOD_CORE);
const reg = await eodReadJson(kv, REGISTRY_KEY, null);
const accounts = reg && Array.isArray(reg.users) ? reg.users.map((u) => u.key) : LEGACY_ACCOUNTS;
for (const acct of accounts) {
const rec = await eodReadJson(kv, "acct:" + acct, null) || defaultPortfolioPayload(acct);
const codes = [].concat((rec.holdings || []).map((h) => h && h.code), rec.stars || []);
codes.forEach((c) => {
const inst = eodResolve(c);
if (inst) set.add(inst.symbol);
});
}
(await eodReadJson(kv, "eod:watch", [])).forEach((s) => typeof s === "string" && /^[a-z]{2}\d{6}$/.test(s) && set.add(s));
return Array.from(set);
}
async function runEodPipeline(env, cron, scheduledTime) {
const kv = eodKv(env);
if (!kv) return { ok: false, error: "kv_not_bound" };
const asOf = new Date(Number.isFinite(scheduledTime) ? scheduledTime : Date.now()).toISOString();
const all = await eodCollectSymbols(kv);
// 超出单次子请求预算时轮转：核心标的每次都抓，其余按游标分批
const core = all.slice(0, Math.min(all.length, EOD_MAX_PER_RUN));
let batch = core;
if (all.length > EOD_MAX_PER_RUN) {
const rest = all.slice(EOD_CORE.length);
const room = EOD_MAX_PER_RUN - EOD_CORE.length;
const cursor = Number((await eodReadJson(kv, "eod:cursor", { i: 0 })).i) || 0;
const start = cursor % rest.length;
const pick = [];
for (let i = 0; i < Math.min(room, rest.length); i++) pick.push(rest[(start + i) % rest.length]);
batch = EOD_CORE.concat(pick);
await kv.put("eod:cursor", JSON.stringify({ i: (start + room) % rest.length }));
}
let okCount = 0;
const failed = [];
for (const sym of batch) {
const inst = GuanChaoSymbols.resolveCanonicalSymbol(sym, { ambiguousDefault: "stock" });
try {
const fetched = await eodFetchDaily(sym, 120);
await eodStore(kv, inst, fetched, asOf);
okCount++;
} catch (e) {
failed.push({ symbol: sym, error: String(e && e.message ? e.message : e) });
}
}
const meta = { asOf, cron: cron || "manual", total: all.length, attempted: batch.length, ok: okCount, failed };
await kv.put("eod:meta", JSON.stringify(meta));
return Object.assign({ ok: true }, meta);
}
async function handleEod(request, url, env) {
const kv = eodKv(env);
if (url.pathname === "/api/eod/status") {
let meta = kv ? await eodReadJson(kv, "eod:meta", null) : null;
if (meta && Array.isArray(meta.failed) && vaultLockOn(env) && !pinGiven(request, env)) {
meta = Object.assign({}, meta, { failedCount: meta.failed.length });
delete meta.failed;
} else if (meta && Array.isArray(meta.failed)) meta = Object.assign({ failedCount: meta.failed.length }, meta);
return jsonResponse({ ok: true, kvBound: Boolean(kv), meta, crons: EOD_CRONS });
}
const inst = eodResolve(url.searchParams.get("code") || "");
if (!inst) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const identity = { symbol: inst.symbol, kind: inst.kind };
if (kv) {
const rec = await eodReadJson(kv, "eod:" + inst.symbol, null);
const bars = rec && Array.isArray(rec.bars) ? eodSettledBars(rec.bars, rec.asOf) : [];
if (bars.length) {
return jsonResponse(Object.assign({ ok: true }, identity, { adj: rec.adj, bars, asOf: rec.asOf, lastBarDate: bars[bars.length - 1].d, source: "kv_eod" }));
}
}
try {
const fetched = await eodFetchDaily(inst.symbol, 120);
const asOf = new Date(Date.now()).toISOString();
const settled = eodSettledBars(fetched.bars, asOf);
const pendingToday = settled.length < fetched.bars.length;
if (!settled.length) throw new Error("no_settled_bars");
let rec = { adj: fetched.adj, bars: settled, asOf, lastBarDate: settled[settled.length - 1].d };
if (kv) {
rec = (await eodStore(kv, inst, fetched, asOf)) || rec;
const watch = await eodReadJson(kv, "eod:watch", []);
if (Array.isArray(watch) && !watch.includes(inst.symbol)) {
watch.push(inst.symbol);
await kv.put("eod:watch", JSON.stringify(watch.slice(-200)));
}
}
return jsonResponse(Object.assign({ ok: true }, identity, { adj: rec.adj, bars: rec.bars, asOf: rec.asOf, lastBarDate: rec.lastBarDate, pendingToday, source: "on_demand" }));
} catch (e) {
return jsonResponse(Object.assign({ ok: false }, identity, { bars: [], error: String(e && e.message ? e.message : e) }), 502);
}
}
// ===================== 板块资金流（GC-20） =====================
function numOrNull(v) {
return typeof v === "number" && Number.isFinite(v) ? v : null;
}
// 东方财富 push2 对 Cloudflare 边缘出口时常直接拒绝（线上实测 502），依次换主机、换新浪资金流；
// 全部失败时回放 KV 里上一次真实取到的快照并标 stale，绝不拿静态数字顶替。
const EM_PUSH2_HOSTS = ["push2.eastmoney.com", "push2delay.eastmoney.com", "17.push2.eastmoney.com"];
const BOARD_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
async function fetchWithTimeout(u, init, ms) {
const opts = Object.assign({}, init || {});
if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") opts.signal = AbortSignal.timeout(ms || 6000);
return fetch(u, opts);
}
async function boardsFromEastmoney(kind) {
const q = "/api/qt/clist/get?pn=1&pz=120&po=1&np=1&fltt=2&invt=2&fid=f62&fs=m:90+t:" + kind + "&fields=f12,f14,f3,f62,f6,f8";
const tried = [];
for (const host of EM_PUSH2_HOSTS) {
try {
const r = await fetchWithTimeout("https://" + host + q, { headers: { "User-Agent": BOARD_UA, Referer: "https://data.eastmoney.com/bkzj/hy.html", Accept: "application/json,text/plain,*/*" } }, 6000);
if (!r.ok) throw new Error("http_" + r.status);
const j = await r.json();
const diff = j && j.data && Array.isArray(j.data.diff) ? j.data.diff : null;
if (!diff) throw new Error("empty_payload");
const items = diff.filter((x) => x && x.f12 && x.f14).map((x) => ({
code: String(x.f12), name: String(x.f14), pct: numOrNull(x.f3), mainNetInflow: numOrNull(x.f62), netInflow: numOrNull(x.f62), amount: numOrNull(x.f6), turnover: numOrNull(x.f8)
}));
if (!items.length) throw new Error("empty_payload");
return { items, source: "eastmoney_clist", flowLabel: "主力净流入", tried };
} catch (e) {
tried.push(host + ":" + String(e && e.message ? e.message : e));
}
}
const err = new Error("eastmoney_unreachable");
err.tried = tried;
throw err;
}
function sinaNum(v) {
if (v === null || v === undefined || v === "" || v === "-") return null;
const n = Number(v);
return Number.isFinite(n) ? n : null;
}
async function boardsFromSina(kind) {
// fenlei：0 = 新浪行业，1 = 概念
const u = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_bk?page=1&num=120&sort=netamount&asc=0&fenlei=" + (kind === "3" ? "1" : "0");
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://vip.stock.finance.sina.com.cn/moneyflow/" } }, 6000);
if (!r.ok) throw new Error("sina_http_" + r.status);
const text = (await r.text()).trim();
let rows;
try {
rows = JSON.parse(text);
} catch (_e) {
// 新浪这组接口的键名常不带引号
rows = JSON.parse(text.replace(/([{,])\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":'));
}
if (!Array.isArray(rows) || !rows.length) throw new Error("sina_empty_payload");
const items = rows.filter((x) => x && x.name).map((x) => {
const ratio = sinaNum(x.avg_changeratio);
// avg_changeratio 是小数比例（0.0123 = 1.23%）；换算后超过 ±25% 说明口径不符，宁可留空
const pct = ratio === null || Math.abs(ratio * 100) > 25 ? null : Math.round(ratio * 1e6) / 1e4;
// turnover 线上实测数量级像换手率而不是成交额（金融行业 26、陶瓷行业 240），单位无从证实，不展示
return { code: String(x.category || x.name), name: String(x.name), pct, mainNetInflow: null, netInflow: sinaNum(x.netamount), amount: null, turnover: null };
});
return { items, source: "sina_moneyflow", flowLabel: "资金净流入（新浪口径）" };
}
async function handleBoards(url, env) {
const kindParam = url.searchParams.get("kind") === "concept" ? "concept" : "industry";
const kind = kindParam === "concept" ? "3" : "2";
const kv = eodKv(env);
const cacheKey = "boards:last:" + kindParam;
const tried = [];
let got = null;
try {
got = await boardsFromEastmoney(kind);
} catch (e) {
(e.tried || [String(e.message || e)]).forEach((t) => tried.push("eastmoney " + t));
}
if (!got) {
try {
got = await boardsFromSina(kind);
} catch (e) {
tried.push("sina " + String(e && e.message ? e.message : e));
}
}
if (got) {
const payload = { ok: true, kind: kindParam, source: got.source, flowLabel: got.flowLabel, asOf: new Date(Date.now()).toISOString(), stale: false, tried, items: got.items };
if (kv) {
try {
await kv.put(cacheKey, JSON.stringify(payload));
} catch (_e) {}
}
return jsonResponse(payload, 200, { "Cache-Control": "public, max-age=20" });
}
const last = kv ? await eodReadJson(kv, cacheKey, null) : null;
if (last && Array.isArray(last.items) && last.items.length) {
return jsonResponse(Object.assign({}, last, { stale: true, tried, note: "实时上游均不可用，回放上一次真实取到的快照（时间见 asOf）" }), 200, { "Cache-Control": "public, max-age=10" });
}
return jsonResponse({ ok: false, kind: kindParam, items: [], tried, error: "upstream_unavailable" }, 502);
}
// ---- /api/market-pulse：当日涨停池 / 炸板池、上一交易日名单 + 批量行情、两融 ----
// 只给原始行，带来源和时间；溢价率、闷杀率、温度都在前端内核算。取不到的字段给 null，不补数。
const PULSE_UT = "7eea3edcaed734bea9cbfc24409ed989";
const PULSE_WALK_BACK = 10;
function bjParts(ms) {
const d = new Date(ms + 8 * 3600 * 1000);
return { date: d.toISOString().slice(0, 10), dow: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
function prevWeekday(dateStr) {
let t = Date.parse(dateStr + "T00:00:00Z") - 86400000;
for (;;) {
const dow = new Date(t).getUTCDay();
if (dow !== 0 && dow !== 6) return new Date(t).toISOString().slice(0, 10);
t -= 86400000;
}
}
function poolHms(v) {
const num = Number(v);
if (!Number.isFinite(num) || num <= 0) return null;
const s = String(Math.round(num)).padStart(6, "0");
return /^\d{6}$/.test(s) ? s.slice(0, 2) + ":" + s.slice(2, 4) + ":" + s.slice(4, 6) : null;
}
async function emLimitPool(kind, dateStr) {
const u = "https://push2ex.eastmoney.com/getTopic" + kind + "Pool?ut=" + PULSE_UT + "&dpt=wz.ztzt&Pageindex=0&Pagesize=200&sort=fbt:asc&date=" + dateStr.replace(/-/g, "");
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://quote.eastmoney.com/ztb/detail", Accept: "application/json,text/plain,*/*" } }, 6000);
if (!r.ok) throw new Error("http_" + r.status);
const j = await r.json();
const pool = j && j.data && Array.isArray(j.data.pool) ? j.data.pool : null;
if (!pool) return null;
const answeredFor = String(j.data.qdate || "");
if (/^\d{8}$/.test(answeredFor) && answeredFor !== dateStr.replace(/-/g, "")) return [];
return pool.filter((x) => x && x.c && x.n).map((x) => ({
code: String(x.c), name: String(x.n),
pct: numOrNull(x.zdp) === null ? null : Math.round(x.zdp * 100) / 100,
price: numOrNull(x.p) === null ? null : x.p / 1000,
firstSealTime: poolHms(x.fbt), lastSealTime: poolHms(x.lbt),
breakCount: numOrNull(x.zbc), streak: numOrNull(x.lbc),
industry: x.hybk ? String(x.hybk) : null, sealAmount: numOrNull(x.fund)
}));
}
const poolPrint = (rows) => rows.map((x) => [x.code, x.price, x.firstSealTime, x.lastSealTime].join("|")).sort().join(",");
function boardBand(code, name) {
const six = String(code || "").replace(/\D/g, "").slice(-6);
if (/^(688|689|300|301|302)/.test(six)) return 0.2;
if (/^(8|4|92)/.test(six)) return 0.3;
if (/ST/i.test(String(name || ""))) return 0.05;
return 0.1;
}
async function sinaLimitScan() {
const zt = [];
const zb = [];
let truncated = false;
for (let page = 1; page <= 2; page++) {
const u = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page=" + page + "&num=80&sort=changepercent&asc=0&node=hs_a";
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://vip.stock.finance.sina.com.cn/mkt/" } }, 6000);
if (!r.ok) throw new Error("sina_http_" + r.status);
const text = (await r.text()).trim();
let rows;
try {
rows = JSON.parse(text);
} catch (_e) {
rows = JSON.parse(text.replace(/([{,])\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":'));
}
if (!Array.isArray(rows)) throw new Error("sina_bad_payload");
if (!rows.length) break;
let lastAtLimit = false;
for (const x of rows) {
const code = String((x && x.code) || "");
const prev = sinaNum(x && x.settlement);
const px = sinaNum(x && x.trade);
const high = sinaNum(x && x.high);
if (!/^\d{6}$/.test(code) || prev === null || px === null || prev <= 0 || px <= 0) continue;
const limitPx = Math.round(prev * (1 + boardBand(code, x.name)) * 100) / 100;
const row = { code, name: String(x.name || code), pct: sinaNum(x.changepercent) === null ? null : Math.round(sinaNum(x.changepercent) * 100) / 100, price: px, firstSealTime: null, lastSealTime: null, breakCount: null, streak: null, industry: null, sealAmount: null };
lastAtLimit = px >= limitPx - 1e-9;
if (lastAtLimit) zt.push(row);
else if (high !== null && high >= limitPx - 1e-9) zb.push(row);
}
if (page === 2 && lastAtLimit) truncated = true;
if (rows.length < 80) break;
}
return { zt, zb, truncated };
}
async function tencentCohortQuotes(codes) {
const syms = Array.from(new Set(codes.map((c) => toMarketCode(c)).filter(Boolean)));
const out = {};
for (let i = 0; i < syms.length; i += 80) {
const r = await fetchWithTimeout("https://qt.gtimg.cn/q=" + syms.slice(i, i + 80).join(","), { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/" } }, 6000);
if (!r.ok) throw new Error("tencent_http_" + r.status);
const text = new TextDecoder("gbk").decode(await r.arrayBuffer());
const re = /v_([a-z]{2})(\d{6})="([^"]*)";/g;
let m;
while ((m = re.exec(text)) !== null) {
const f = m[3].split("~");
const price = Number(f[3]);
const prev = Number(f[4]);
const pct = Number(f[32]);
if (!Number.isFinite(prev) || prev <= 0 || !Number.isFinite(pct) || !/^\d{14}$/.test(f[30] || "")) continue;
out[m[2]] = { price: Number.isFinite(price) && price > 0 ? price : null, prevClose: prev, pct, time: f[30] };
}
}
return out;
}
async function marginBalance() {
const u = "https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_RZRQ_LSHJ&columns=ALL&source=WEB&sortColumns=DIM_DATE&sortTypes=-1&pageNumber=1&pageSize=2";
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://data.eastmoney.com/rzrq/total.html" } }, 6000);
if (!r.ok) throw new Error("http_" + r.status);
const j = await r.json();
const rows = j && j.result && Array.isArray(j.result.data) ? j.result.data : [];
const read = (x) => {
const date = x && typeof x.DIM_DATE === "string" ? x.DIM_DATE.slice(0, 10) : "";
const bal = numOrNull(x && x.RZRQYE);
return isIsoDate(date) && bal !== null && bal >= 3e11 && bal <= 1e13 ? { date, bal } : null;
};
const a = read(rows[0]);
if (!a) return null;
const b = read(rows[1]);
return { date: a.date, balanceYi: Math.round(a.bal / 1e7) / 10, chgYi: b ? Math.round((a.bal - b.bal) / 1e7) / 10 : null, source: "东方财富数据中心 · 交易所两融余额" };
}
function pulseSectors(zt, zb) {
const by = new Map();
const slot = (name) => by.get(name) || (by.set(name, { name, ztCount: 0, zbCount: 0, members: [] }), by.get(name));
zt.forEach((x) => { if (x.industry) { const s = slot(x.industry); s.ztCount += 1; s.members.push(x); } });
zb.forEach((x) => { if (x.industry && by.has(x.industry)) by.get(x.industry).zbCount += 1; });
return Array.from(by.values())
.sort((a, b) => b.ztCount - a.ztCount || (a.name < b.name ? -1 : 1))
.map((s) => ({
name: s.name, ztCount: s.ztCount, zbCount: s.zbCount,
leaders: s.members.slice().sort((a, b) => (b.streak || 0) - (a.streak || 0) || String(a.firstSealTime || "99") .localeCompare(String(b.firstSealTime || "99"))).slice(0, 3).map((x) => ({ code: x.code, name: x.name, streak: x.streak, firstSealTime: x.firstSealTime }))
}));
}
async function handleMarketPulse(env) {
const now = Date.now();
const bj = bjParts(now);
const kv = eodKv(env);
const tried = [];
const weekend = bj.dow === 0 || bj.dow === 6;
let emUp = true;
let session = null;
let sessionNote = "";
if (weekend) sessionNote = "周末休市，没有当日涨停池。";
else {
try {
const [zt, zb] = await Promise.all([emLimitPool("ZT", bj.date), emLimitPool("ZB", bj.date)]);
const empty = !zt || !zt.length;
session = { date: bj.date, source: "eastmoney_zt_pool", degraded: false, note: "", empty, zt: zt || [], zb: zb || [], ztCount: empty ? null : zt.length, zbCount: empty ? null : (zb || []).length };
if (empty) sessionNote = "今天的涨停池还没有数据（未开盘、刚开盘或休市）。";
} catch (e) {
emUp = false;
tried.push("eastmoney pool " + String(e && e.message ? e.message : e));
try {
const s = await sinaLimitScan();
session = { date: bj.date, source: "sina_hs_a", degraded: true, note: "东财涨停池不可用，改用新浪涨幅榜按各板涨跌幅限制推算；没有连板数、行业和封单金额。" + (s.truncated ? "涨停家数超过榜单长度，实际更多。" : ""), empty: false, truncated: s.truncated, zt: s.zt, zb: s.zb, ztCount: s.zt.length, zbCount: s.zb.length };
} catch (e2) {
tried.push("sina hs_a " + String(e2 && e2.message ? e2.message : e2));
sessionNote = "东财涨停池和新浪涨幅榜都取不到。";
}
}
}
let prev = null;
let prevNote = "";
let d = prevWeekday(bj.date);
for (let i = 0; i < PULSE_WALK_BACK && !prev; i++, d = prevWeekday(d)) {
if (emUp) {
try {
const zt = await emLimitPool("ZT", d);
if (zt && zt.length) {
const zb = (await emLimitPool("ZB", d)) || [];
if (session && !session.degraded && !session.empty && poolPrint(session.zt) === poolPrint(zt)) {
session = { date: bj.date, source: "eastmoney_zt_pool", degraded: false, note: "", empty: true, zt: [], zb: [], ztCount: null, zbCount: null };
sessionNote = "今天的涨停池还没出来：东财返回的仍是 " + d + " 的名单（未开盘或休市），没有当作今天的数据。";
}
prev = { date: d, source: "eastmoney_zt_pool", zt: zt.map((x) => ({ code: x.code, name: x.name })), zb: zb.map((x) => ({ code: x.code, name: x.name })) };
}
continue;
} catch (e) {
emUp = false;
tried.push("eastmoney pool " + d + " " + String(e && e.message ? e.message : e));
}
}
const saved = kv ? await eodReadJson(kv, "pulse:cohort:" + d, null) : null;
if (saved && saved.date === d && Array.isArray(saved.zt) && saved.zt.length) prev = { date: d, source: "kv_cohort", zt: saved.zt, zb: Array.isArray(saved.zb) ? saved.zb : [] };
}
if (!prev) prevNote = "上一交易日的涨停 / 炸板名单没有取到" + (emUp ? "。" : "：东财不可用，本站也没有存过。");
else {
prev.quotes = {};
prev.quoteSource = "tencent_l1";
prev.quoteNote = "";
try {
prev.quotes = await tencentCohortQuotes(prev.zt.slice(0, 120).concat(prev.zb.slice(0, 60)).map((x) => x.code));
} catch (e) {
tried.push("tencent quotes " + String(e && e.message ? e.message : e));
prev.quoteNote = "腾讯批量行情没有取到，名单在，今天的涨跌未核验。";
}
}
let margin = null;
try {
margin = await marginBalance();
} catch (e) {
tried.push("margin " + String(e && e.message ? e.message : e));
}
if (kv && session && !session.degraded && !session.empty && bj.minutes >= 15 * 60 + 5) {
const key = "pulse:cohort:" + session.date;
try {
if (!(await kv.get(key))) await kv.put(key, JSON.stringify({ date: session.date, zt: session.zt.map((x) => ({ code: x.code, name: x.name })), zb: session.zb.map((x) => ({ code: x.code, name: x.name })) }));
} catch (_e) {}
}
const failed = !session && !prev && !weekend;
return jsonResponse(
{ ok: !failed, version: VERSION, asOf: new Date(now).toISOString(), today: bj.date, session, sessionNote, prev, prevNote, sectors: session && !session.degraded ? pulseSectors(session.zt, session.zb) : [], margin, tried, ...(failed ? { error: "upstream_unavailable" } : {}) },
failed ? 502 : 200,
{ "Cache-Control": failed ? "no-store" : "public, max-age=15" }
);
}
// 拥挤度原料：板块成交额 / 两市成交额（上证 + 深成）的逐日比例。分位在前端算，接口只给真实序列。
async function emDailyAmounts(secid, lmt) {
const q = "/api/qt/stock/kline/get?secid=" + secid + "&klt=101&fqt=0&lmt=" + lmt + "&end=20500101&fields1=f1,f2,f3&fields2=f51,f57";
let j = null;
let lastErr = null;
for (const host of ["push2his.eastmoney.com", "63.push2his.eastmoney.com"]) {
try {
const r = await fetchWithTimeout("https://" + host + q, { headers: { "User-Agent": BOARD_UA, Referer: "https://quote.eastmoney.com/" } }, 6000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
j = await r.json();
break;
} catch (e) {
lastErr = e;
}
}
if (!j) throw lastErr || new Error("upstream_unavailable");
const kl = j && j.data && Array.isArray(j.data.klines) ? j.data.klines : null;
if (!kl) throw new Error("empty_payload");
const out = new Map();
kl.forEach((line) => {
const parts = String(line).split(",");
const amt = Number(parts[1]);
if (isIsoDate(parts[0]) && Number.isFinite(amt) && amt > 0) out.set(parts[0], amt);
});
return out;
}
// 东方财富在边缘常被拒；这时用「行业 ETF 成交量 / 沪深两市成交量」做代理口径。
// ETF 代码凭记忆写死是不可靠的：每次都核对行情返回的简称里含有期望的关键词，对不上就拒绝出数。
// 表里每只 ETF 都在腾讯日线（fqkline）上核过：行情简称 qt[1] 含有 expect 这个词（2026-12-10）。没核过的不进表。
// 按顺序取第一条命中的：一个板块名同时含两类关键词时（新能源汽车、建筑材料、电力设备、半导体及元件），更具体的那条排在前面。
const CROWD_PROXIES = [
{ keys: ["半导体", "芯片", "集成电路", "电子器件"], sym: "sh512480", expect: "半导体" },
{ keys: ["消费电子", "电子信息", "光学光电子", "元件"], sym: "sz159732", expect: "消费电子" },
{ keys: ["互联网", "传媒", "文化传媒"], sym: "sz159605", expect: "互联" },
{ keys: ["软件", "IT服务"], sym: "sz159852", expect: "软件" },
{ keys: ["计算机", "人工智能"], sym: "sh512720", expect: "计算机" },
{ keys: ["通信", "光模块", "电信"], sym: "sh515880", expect: "通信" },
{ keys: ["机械", "工程机械", "专用设备", "通用设备"], sym: "sz159886", expect: "机械" },
{ keys: ["塑料", "化工", "化学制品", "化纤", "橡胶"], sym: "sz159870", expect: "化工" },
// 「新能源汽车」含「新能源」也含「汽车」：汽车这条排在新能源前面
{ keys: ["汽车", "新能源车", "汽配"], sym: "sh515030", expect: "新能源车" },
{ keys: ["光伏"], sym: "sh515790", expect: "光伏" },
// 申万「电力设备」是电池、光伏、风电、电网设备，不是发电企业：归新能源 ETF，并排在「电力」前面
{ keys: ["电力设备", "新能源", "电池", "风电"], sym: "sh516160", expect: "新能源" },
{ keys: ["电力", "电网", "公用事业"], sym: "sz159611", expect: "电力" },
{ keys: ["有色", "贵金属", "小金属"], sym: "sh512400", expect: "有色" },
{ keys: ["钢铁"], sym: "sh515210", expect: "钢铁" },
// 「建筑材料」含「建筑」：建材这条排在建筑前面
{ keys: ["建材", "建筑材料", "水泥", "装修建材"], sym: "sz159745", expect: "建材" },
{ keys: ["建筑", "基建", "工程建设"], sym: "sh516970", expect: "基建" },
{ keys: ["房地产", "地产"], sym: "sh512200", expect: "房地产" },
{ keys: ["农林牧渔", "养殖", "农业"], sym: "sh516670", expect: "养殖" },
{ keys: ["旅游", "酒店", "航空机场", "商业百货"], sym: "sz159766", expect: "旅游" },
{ keys: ["证券", "券商"], sym: "sh512880", expect: "证券" },
{ keys: ["医药", "制药", "生物制品", "中药"], sym: "sh512010", expect: "医药" },
{ keys: ["白酒", "酿酒", "酒类"], sym: "sh512690", expect: "酒" },
{ keys: ["银行"], sym: "sh512800", expect: "银行" },
{ keys: ["红利"], sym: "sh510880", expect: "红利" },
{ keys: ["军工", "国防", "航天", "航空装备"], sym: "sh512660", expect: "军工" },
{ keys: ["煤炭"], sym: "sh515220", expect: "煤炭" }
];
function crowdProxyFor(name) {
const n = String(name || "");
if (!n) return null;
return CROWD_PROXIES.find((p) => p.keys.some((k) => n.indexOf(k) >= 0)) || null;
}
async function fetchTencentDailyVolumes(sym, lmt) {
// 不带浏览器 UA 和 gu.qq.com 的 Referer，腾讯这条线会间歇性拒绝；cf.cacheTtl 让同一机房里别的 isolate 也吃到边缘缓存
const r = await fetchWithTimeout("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=" + sym + ",day,,," + lmt + ",", { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/", Accept: "application/json,text/plain,*/*" }, cf: { cacheTtl: 180, cacheEverything: true } }, 6000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
const j = await r.json();
const node = j && j.data && j.data[sym];
const rows = (node && (node.day || node.qfqday)) || [];
const vols = new Map();
parseTencentKlineRows(rows).forEach((b) => {
if (isIsoDate(b.d) && Number.isFinite(b.v) && b.v > 0) vols.set(b.d, b.v);
});
if (!vols.size) throw new Error("empty_payload");
const qt = node && node.qt && node.qt[sym];
return { vols, name: Array.isArray(qt) && typeof qt[1] === "string" && qt[1] ? qt[1] : null };
}
/* 腾讯日线的短缓存（isolate 内，3 分钟）。五张拥挤度卡片同时挂载 = 五个并发请求，每个都要沪、深两条指数日线：
 * 不缓存就是同一份数据同时取五遍。
 * 缓存里只放取到的数据，不放 Promise：Workers 里一个请求去 await 另一个请求发起的 I/O 是不可靠的（对方结束或被取消，这边就悬着）。
 * 所以并发时的做法是：先到的请求留一个「正在取」的记号，后到的用自己的定时器等数据落地，最多等 1.5 秒，等不到就自己去取。
 * 失败不进缓存。 */
const TENCENT_VOL_TTL_MS = 180000;
const tencentVolMemo = new Map();
async function tencentDailyVolumes(sym, lmt) {
const key = sym + ":" + lmt;
for (let i = 0; i < 30; i++) {
const m = tencentVolMemo.get(key);
if (m && m.value && Date.now() - m.at < TENCENT_VOL_TTL_MS) return m.value;
if (!m || !m.pendingSince || Date.now() - m.pendingSince > 7000) break;
await new Promise((res) => setTimeout(res, 50));
}
const mine = { pendingSince: Date.now() };
tencentVolMemo.set(key, mine);
try {
const value = await fetchTencentDailyVolumes(sym, lmt);
tencentVolMemo.set(key, { at: Date.now(), value });
return value;
} catch (e) {
if (tencentVolMemo.get(key) === mine) tencentVolMemo.delete(key);
throw e;
}
}
async function crowdingViaEtf(boardName, proxy) {
const [etf, sh, sz] = await Promise.all([tencentDailyVolumes(proxy.sym, 61), tencentDailyVolumes("sh000001", 61), tencentDailyVolumes("sz399001", 61)]);
// 代码是写死的：行情没带简称就无法确认这只 ETF 还是不是想要的那只，一律不出数
if (!etf.name) throw new Error("proxy_name_unverified");
if (etf.name.indexOf(proxy.expect) < 0) throw new Error("proxy_name_mismatch");
const dates = Array.from(etf.vols.keys()).filter((d) => sh.vols.has(d) && sz.vols.has(d)).sort();
if (!dates.length) throw new Error("no_overlapping_dates");
const shares = dates.map((d) => ({ d, share: etf.vols.get(d) / (sh.vols.get(d) + sz.vols.get(d)) }));
const last = shares[shares.length - 1];
return {
ok: true, mode: "etf_proxy", name: boardName, asOf: new Date().toISOString(), lastDate: last.d,
shareToday: last.share, shareHistory: shares.slice(0, -1).slice(-60).map((x) => x.share),
basis: "volume", source: "tencent_fqkline",
proxy: { symbol: proxy.sym, name: etf.name, nameVerified: true },
note: "代理口径：用行业 ETF 的成交量占沪深两市成交量的比例近似板块热度，不是板块全部成份股的成交额占比。"
};
}
/* 个股催化与公告的只读快照：腾讯 news/info/search，type=2 为实时快讯/研报，type=0 为正式公告。
 * 约定：某一类取不到就是 null（未核验），取到了但没有内容才是 []。两类都取不到返回 502，不编任何内容。 */
function extractNewsItems(j) {
// 上游见过两种包法：{data:{data:[...]}} 与 {data:[...]}；这里只认「元素带 title 的数组」，最多往下找三层
const isList = (v) => Array.isArray(v) && v.every((x) => x && typeof x === "object" && typeof x.title === "string");
const walk = (v, depth) => {
if (isList(v)) return v;
if (!v || typeof v !== "object" || depth >= 3 || Array.isArray(v)) return null;
for (const k of ["data", "list", "items", "result"]) {
if (v[k] !== undefined) {
const hit = walk(v[k], depth + 1);
if (hit) return hit;
}
}
return null;
};
const list = walk(j, 0);
if (!list) return null;
return list.slice(0, 20).map((x) => {
let t = x.time !== undefined ? x.time : x.datetime !== undefined ? x.datetime : x.publish_time !== undefined ? x.publish_time : x.pubtime;
if (typeof t === "number" && Number.isFinite(t)) {
const ms = t > 1e12 ? t : t * 1000;
t = new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
}
const title = String(x.title).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
const item = { time: typeof t === "string" ? t.slice(0, 19) : null, title };
if (typeof x.url === "string" && /^https:\/\//.test(x.url)) item.url = x.url.slice(0, 300);
return item;
}).filter((x) => x.title);
}
async function tencentNewsList(sym, type) {
const u = "https://web.ifzq.gtimg.cn/appstock/news/info/search?symbol=" + sym + "&page=1&n=8&type=" + type;
const r = await fetchWithTimeout(u, { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/", Accept: "application/json,text/plain,*/*" } }, 5000);
if (!r.ok) throw new Error("upstream_http_" + r.status);
let j;
try {
j = JSON.parse(await r.text());
} catch (_e) {
throw new Error("upstream_not_json");
}
const items = extractNewsItems(j);
if (items === null) {
// 正常的「没有内容」：有 code:0 且 data 为空
if (j && (j.code === 0 || j.code === "0")) return [];
throw new Error("unexpected_shape");
}
return items;
}
async function handleCatalyst(request, url) {
if (request.method !== "GET") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
const sym = GuanChaoSymbols.toTencentSymbol(String(url.searchParams.get("code") || "").trim().toLowerCase());
if (!sym || !/^(sh|sz|bj)\d{6}$/.test(sym)) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const [c, n] = await Promise.allSettled([tencentNewsList(sym, 2), tencentNewsList(sym, 0)]);
const okC = c.status === "fulfilled", okN = n.status === "fulfilled";
const body = {
ok: okC || okN, symbol: sym, asOf: new Date().toISOString(), source: "tencent_news_search",
catalysts: okC ? c.value : null,
notices: okN ? n.value : null,
status: { catalysts: okC ? "ok" : "failed", notices: okN ? "ok" : "failed" }
};
if (!body.ok) body.error = String((c.reason && c.reason.message) || c.reason || "upstream_failed");
const resp = jsonResponse(body, body.ok ? 200 : 502);
if (body.ok) resp.headers.set("Cache-Control", "public, max-age=60");
return resp;
}
async function handleBoardCrowding(url) {
const code = String(url.searchParams.get("code") || "").toUpperCase();
const name = String(url.searchParams.get("name") || "").slice(0, 24);
const isBk = /^BK\d{4}$/.test(code);
if (!isBk && !name) return jsonResponse({ ok: false, error: "invalid_code" }, 400);
const errText = (err) => String(err && err.message ? err.message : err);
const fail = (err, status, extra) => jsonResponse(Object.assign({ ok: false, code: code || null, name: name || null, shareToday: null, shareHistory: [], error: errText(err) }, extra || {}), status);
let emErr = null;
if (isBk) {
try {
const [board, sh, sz] = await Promise.all([emDailyAmounts("90." + code, 61), emDailyAmounts("1.000001", 61), emDailyAmounts("0.399001", 61)]);
const dates = Array.from(board.keys()).filter((d) => sh.has(d) && sz.has(d)).sort();
if (!dates.length) throw new Error("no_overlapping_dates");
const shares = dates.map((d) => ({ d, share: board.get(d) / (sh.get(d) + sz.get(d)) }));
const last = shares[shares.length - 1];
return jsonResponse({ ok: true, code, mode: "board_amount", basis: "amount", asOf: new Date().toISOString(), lastDate: last.d, shareToday: last.share, shareHistory: shares.slice(0, -1).slice(-60).map((x) => x.share), source: "eastmoney_kline" }, 200, { "Cache-Control": "public, max-age=300" });
} catch (e) {
emErr = e;
}
}
const proxy = crowdProxyFor(name);
// 没有代理就说没有代理。东财 push2his 在边缘恒 520，若把它的错误顶在前面，每个没有代理的板块都会被报成「取数失败」。
// 东财那次失败另放 upstream 一栏，不丢。
if (!proxy) return fail("no_proxy_for_board", 404, emErr ? { upstream: errText(emErr) } : null);
try {
const payload = await crowdingViaEtf(name, proxy);
if (code) payload.code = code;
return jsonResponse(payload, 200, { "Cache-Control": "public, max-age=600" });
} catch (e) {
return fail(e, 502);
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
async scheduled(event, env, ctx) {
const job = runEodPipeline(env, event && event.cron, event && event.scheduledTime);
if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job);
return job;
},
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
app: "guanchao-ashare-radar",
brand: "观潮 · A股波段雷达",
version: VERSION,
refreshDefaultMs: 1000,
defaultPollMs: 1000,
kvBound: Boolean(env && (env.PORTFOLIO_KV || env.LEDGER_KV)),
writeLock: vaultLockOn(env),
vaultLock: vaultLockOn(env),
assetsBound: Boolean(env && env.ASSETS),
symbolResolver: GuanChaoSymbols.VERSION,
podSchema: POD_SWING + "|" + POD_VALUE,
endpoints: ["/api/health", "/api/quotes", "/api/search", "/api/portfolio", "/api/users", "/api/factors", "/api/market-pulse", "/api/global", "/api/kline", "/api/eod", "/api/eod/status", "/api/boards", "/api/boards/crowding", "/api/catalyst", "/api/deals", "/api/flashes"],
ts: new Date().toISOString()
});
}
if (path === "/api/quotes") return handleQuotesProxy(url);
if (path === "/api/search") return handleSearchProxy(url);
if (path === "/api/portfolio") return handlePortfolioApi(request, url, env);
if (path === "/api/global") return handleGlobal();
if (path === "/api/kline") return handleKline(url);
if (path === "/api/users") return handleUsersApi(request, env);
if (path === "/api/factors") return handleFactorsApi(request, url, env);
if (path === "/api/eod" || path === "/api/eod/status") return handleEod(request, url, env);
if (path === "/api/boards/crowding") return handleBoardCrowding(url);
if (path === "/api/catalyst") return handleCatalyst(request, url);
if (path === "/api/boards") return handleBoards(url, env);
if (path === "/api/market-pulse") return handleMarketPulse(env);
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
