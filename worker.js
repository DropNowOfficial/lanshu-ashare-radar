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
/* @generated:symbol_resolver:begin — sha256:17e02d91d1bda72e */
const GuanChaoSymbols = (() => {
  if (typeof globalThis.GuanChaoSymbols === "object" && globalThis.GuanChaoSymbols) return globalThis.GuanChaoSymbols;
  const r0 = typeof require === "function" ? require : process.mainModule.require;
  const mMod = r0("module"), pMod = r0("path");
  return mMod.createRequire(pMod.resolve(process.cwd(), "worker.js"))("./assets/symbol_resolver.js");
})();
/* @generated:symbol_resolver:end */
/* @generated:swing_quant_engine:begin — sha256:d2414b4bebc41c68 */
if (typeof process !== "undefined" && process.versions && process.versions.node) {
  const r0 = typeof require === "function" ? require : process.mainModule.require;
  const mMod = r0("module"), pMod = r0("path");
  mMod.createRequire(pMod.resolve(process.cwd(), "worker.js"))("./assets/swing_quant_engine.js");
}
/* @generated:swing_quant_engine:end */
/* @generated:decision_kernel:begin — sha256:5e6a36984eafd3ff */
if (typeof process !== "undefined" && process.versions && process.versions.node) {
  const r0 = typeof require === "function" ? require : process.mainModule.require;
  const mMod = r0("module"), pMod = r0("path");
  mMod.createRequire(pMod.resolve(process.cwd(), "worker.js"))("./assets/decision_kernel.js");
}
/* @generated:decision_kernel:end */
/* @generated:family_kernel_ext:begin — sha256:04434d75992686a1 */
if (typeof process !== "undefined" && process.versions && process.versions.node) {
  const r0 = typeof require === "function" ? require : process.mainModule.require;
  const mMod = r0("module"), pMod = r0("path");
  mMod.createRequire(pMod.resolve(process.cwd(), "worker.js"))("./assets/family_kernel_ext.js");
}
/* @generated:family_kernel_ext:end */
/* @generated:factor_forge:begin — sha256:ce3f82534d8fc295 */
if (typeof process !== "undefined" && process.versions && process.versions.node) {
  const r0 = typeof require === "function" ? require : process.mainModule.require;
  const mMod = r0("module"), pMod = r0("path");
  mMod.createRequire(pMod.resolve(process.cwd(), "worker.js"))("./assets/factor_forge.js");
}
/* @generated:factor_forge:end */
/* @generated:paper_sim:begin — sha256:722510196e941220 */
if (typeof process !== "undefined" && process.versions && process.versions.node) {
  const r0 = typeof require === "function" ? require : process.mainModule.require;
  const mMod = r0("module"), pMod = r0("path");
  mMod.createRequire(pMod.resolve(process.cwd(), "worker.js"))("./assets/paper_sim.js");
}
/* @generated:paper_sim:end */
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
/* ── 公开版（无账户体验）──
 * 仓库里恒为 false；Cloudflare Pages 构建时由 scripts/sync_worker.js 改成 true。
 * 公开版整个换掉 env：真实账本 KV 和口令一律拿不到，只剩下面这份虚构示例，且不落任何写入。 */
const PUBLIC_BUILD = false;
function isPublicDemo(env) {
return PUBLIC_BUILD || Boolean(env && env.PUBLIC_DEMO === "1");
}
const DEMO_LEDGERS = [
{ key: "lanshu-master", label: "示例 · 稳健蓝筹", capital: 200000, star: false, elder: false,
holdings: [["600036", "招商银行", 200, 43.2], ["000333", "美的集团", 200, 101.5], ["600900", "长江电力", 500, 30.1]], stars: ["600519", "601318", "600276"] },
{ key: "demo-growth", label: "示例 · 科技成长", capital: 300000, star: true, elder: false,
holdings: [["300750", "宁德时代", 100, 205], ["002475", "立讯精密", 300, 44], ["688981", "中芯国际", 200, 121]], stars: ["002594", "601899"] },
{ key: "family-elder", label: "示例 · 长辈账本", capital: 100000, star: false, elder: true,
holdings: [["601088", "中国神华", 200, 50], ["601318", "中国平安", 200, 60]], stars: ["600900", "600519"] }
];
const DEMO_STAMP = "2026-12-31T07:00:00.000Z";
function demoStore() {
const store = new Map();
const users = DEMO_LEDGERS.map((d) => ({ key: d.key, label: d.label, capitalYuan: d.capital, star688: d.star, elderMode: d.elder, archived: false, createdAt: DEMO_STAMP }));
store.set("acct:__registry", JSON.stringify({ v: 1, rev: 1, updatedAt: DEMO_STAMP, users }));
for (const d of DEMO_LEDGERS) {
const holdings = d.holdings.map(([code, name, shares, cost]) => ({
code, name, pod: "SWING", shares, totalShares: shares, availableShares: shares, lockedBuyShares: 0, cost, bareAvgYuan: cost,
mwaCostPoolCents: Math.round(shares * cost * 100), buyCostPoolCents: Math.round(shares * cost * 100), note: "虚构示例持仓", lots: []
}));
store.set("acct:" + d.key, JSON.stringify({
schemaVersion: VERSION, account: d.key, label: d.label, rev: 1, updatedAt: DEMO_STAMP, costBasis: "diluted",
feeConfig: { commRate: 0.00025, waiveMin5: false }, holdings, stars: d.stars, elderMode: d.elder,
accountProfile: { accountId: d.key, label: d.label, mode: "full_access", principalCents: d.capital * 100, floorCents: null, permissions: { STAR: d.star } }
}));
}
return store;
}
let demoKv = null;
/* 公开版提示条：只由服务端写进公开版返回的页面，仓库里的 HTML 不动。 */
const DEMO_NOTICE = '<div id="gcDemoNotice" role="note" style="position:fixed;left:12px;bottom:calc(72px + env(safe-area-inset-bottom));z-index:900;display:flex;gap:10px;align-items:center;max-width:calc(100vw - 24px);padding:6px 12px;border-radius:999px;background:rgba(20,20,20,.88);color:#fff;font-size:13px;line-height:1.4"><span>公开演示 · 账本为虚构示例，行情为真实数据</span><button type="button" aria-label="关闭提示" onclick="this.parentNode.remove()" style="border:0;background:none;color:inherit;font-size:18px;cursor:pointer;min-width:32px;min-height:32px">×</button></div><script>document.documentElement.dataset.publicDemo="1"</script>';
async function withDemoNotice(response) {
if (!response || response.status !== 200 || !String(response.headers.get("Content-Type") || "").includes("text/html")) return response;
const html = await response.text();
const at = html.lastIndexOf("</body>");
const headers = new Headers(response.headers);
headers.delete("Content-Length");
headers.delete("ETag");
return new Response(at < 0 ? html : html.slice(0, at) + DEMO_NOTICE + html.slice(at), { status: 200, headers });
}
function publicDemoEnv(env) {
if (!demoKv) {
const store = demoStore();
demoKv = {
get: async (k) => (store.has(k) ? store.get(k) : null),
put: async (k, v) => { if (String(k).startsWith("eod:")) store.set(String(k), String(v)); },
delete: async () => {},
list: async (opts) => ({ keys: Array.from(store.keys()).filter((k) => k.startsWith((opts && opts.prefix) || "")).map((name) => ({ name })), list_complete: true })
};
}
return { ASSETS: env && env.ASSETS, PUBLIC_DEMO: "1", PORTFOLIO_KV: demoKv };
}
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
const cleanUsers = Array.isArray(reg.users) ? reg.users.filter((u) => u && u.key !== "e2e-ci-probe") : [];
return Object.assign({ ok: true, rev: reg.rev, updatedAt: reg.updatedAt, vaultLock: vaultLockOn(env), users: cleanUsers }, extra || {});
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
if (isPublicDemo(env)) return jsonResponse({ ok: false, error: "demo_readonly" }, 403);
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
label: (!PUBLIC_BUILD && LEDGER_LABELS[account]) || String((body && body.label) || "").slice(0, 32),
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
async function handlePortfolioApi(request, url, env, ctx) {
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
// 新添的持仓 / 自选如果还没有前复权归档，保存成功后在后台补一份；不等它，保存的应答不因此变慢。
if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(warmEodArchives(env, clean).catch(() => null));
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
// ===================== 云端静默模拟盘（V10.3） =====================
// 键 paper:<账户>，和账本（acct:<账户>）、自建因子（factors:<账户>）分开存。
// 这一段只写 paper:* 与 eod:*；账本键和用户目录在这里一律只读。
// 计算全部在 GuanChaoPaper（assets/paper_sim.js）里：这里只负责读归档、带上时钟、过口令和版本号。
const PAPER_WARM_MAX = 10;
function paperDeps() {
return { kernel: globalThis.GuanChaoKernel.core, engine: globalThis.SwingQuantEngine, forge: globalThis.GuanChaoForge.core };
}
async function paperAccounts(kv) {
const found = [];
if (typeof kv.list === "function") {
let cursor;
for (let page = 0; page < 5; page++) {
const res = await kv.list(cursor ? { prefix: "paper:", cursor } : { prefix: "paper:" });
((res && res.keys) || []).forEach((k) => found.push(String(k.name).slice(6)));
if (!res || res.list_complete || !res.cursor) break;
cursor = res.cursor;
}
} else {
const reg = await eodReadJson(kv, REGISTRY_KEY, null);
(reg && Array.isArray(reg.users) ? reg.users.map((u) => u.key) : LEGACY_ACCOUNTS).forEach((k) => found.push(k));
}
return found.filter((k, i) => k && k !== REGISTRY_ACCOUNT && sanitizeAccountKey(k) === k && found.indexOf(k) === i);
}
// 科创板权限：先看用户目录，目录里没有这个账户再看账本档案；两处都只读
async function paperStar688(kv, acct) {
const reg = await eodReadJson(kv, REGISTRY_KEY, null);
const user = reg && Array.isArray(reg.users) ? reg.users.find((u) => u && u.key === acct) : null;
if (user) return Boolean(user.star688);
const rec = await eodReadJson(kv, "acct:" + acct, null);
return rec && typeof rec === "object" ? Boolean(userFromRecord(acct, rec).star688) : false;
}
async function paperLoadBars(kv, record, cache) {
const P = globalThis.GuanChaoPaper;
const read = async (symbol) => {
if (!cache.has(symbol)) cache.set(symbol, await eodReadJson(kv, "eod:" + symbol, null));
return cache.get(symbol);
};
// 个股只收前复权归档；未复权的备用日线宁可当作「数据没到」，也不拿来算成交和止损
const entry = (rec, needQfq) => (rec && Array.isArray(rec.bars) && rec.bars.length && (!needQfq || rec.adj === "qfq") ? { bars: eodSettledBars(rec.bars, rec.asOf), asOfMs: Date.parse(rec.asOf) } : null);
const out = { bars: {}, bench: entry(await read(P.LIMITS.BENCH), false), mkt: entry(await read(P.LIMITS.MKT), false), missing: [] };
for (const code of P.symbolsOf(record).all) {
const inst = eodResolve(code);
if (!inst) continue;
const e = entry(await read(inst.symbol), true);
if (e) out.bars[code] = e;
else out.missing.push(inst.symbol);
}
return out;
}
// 最近一个 15:30（北京时间）收盘结算点：归档比它旧，就说明还没装进最新一天的收盘
function paperBoundaryMs(nowMs) {
const bj = new Date(nowMs + 8 * 3600e3);
const today = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate(), 7, 30);
return nowMs >= today ? today : today - 86400e3;
}
// 用户点「报名 / 结算」时顺手补档：基准、持仓和已锁委托优先，其次是股票池；一次最多 10 只。定时任务不走这里（它不发外部请求）。
async function paperWarm(env, record, nowMs, max) {
const kv = eodKv(env);
const P = globalThis.GuanChaoPaper;
const out = { warmed: 0, failed: 0, fresh: 0 };
if (!kv) return out;
const syms = P.symbolsOf(record);
const order = [P.LIMITS.BENCH, P.LIMITS.MKT].concat(syms.held, syms.all);
const boundary = paperBoundaryMs(nowMs);
const seen = new Set();
for (const c of order) {
const inst = eodResolve(c);
if (!inst || seen.has(inst.symbol)) continue;
seen.add(inst.symbol);
const want = GuanChaoSymbols.klineAdjFor(inst.symbol, "qfq");
const prev = await eodReadJson(kv, "eod:" + inst.symbol, null);
if (prev && prev.adj === want && Array.isArray(prev.bars) && prev.bars.length >= 21 && Date.parse(prev.asOf) >= boundary) {
out.fresh++;
continue;
}
if (out.warmed + out.failed >= max) break;
try {
const fetched = await eodFetchDaily(inst.symbol, 120);
if (fetched.adj !== want) throw new Error("unadjusted_only");
if (!(await eodStore(kv, inst, fetched, new Date(nowMs).toISOString()))) throw new Error("no_settled_bars");
out.warmed++;
} catch (_e) {
out.failed++;
}
}
return out;
}
function paperView(acct, rec, extra) {
const P = globalThis.GuanChaoPaper;
return jsonResponse(Object.assign({ ok: true, account: acct, rev: Number(rec.rev) || 0, updatedAt: rec.updatedAt || null, serverNow: new Date(Date.now()).toISOString(), limits: { slots: P.LIMITS.SLOTS, capitals: P.LIMITS.CAPITALS, defaultCapital: P.LIMITS.DEFAULT_CAPITAL, universe: P.LIMITS.UNIVERSE }, slots: rec.slots.map((s) => Object.assign({}, s, { summary: P.summary(s) })) }, extra || {}));
}
async function handlePaperApi(request, url, env) {
const denied = checkPin(request, env);
if (denied) return denied;
const acct = sanitizeAccountKey(url.searchParams.get("account"));
if (acct === REGISTRY_ACCOUNT) return jsonResponse({ ok: false, error: "reserved_account" }, 400);
const P = globalThis.GuanChaoPaper;
const kv = eodKv(env);
const key = "paper:" + acct;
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
if (!stored || !Array.isArray(stored.slots)) stored = P.emptyRecord(acct);
const prevRev = Number(stored.rev) || 0;
if (request.method === "GET") return paperView(acct, stored);
if (request.method !== "PUT" && request.method !== "POST") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
let body = null;
try {
body = await request.json();
} catch (_e) {}
if (!body || typeof body !== "object") return jsonResponse({ ok: false, error: "invalid_json" }, 400);
if (Number.isFinite(body.baseRev) && body.baseRev < prevRev) return jsonResponse({ ok: false, error: "rev_conflict", currentRev: prevRev, baseRev: body.baseRev }, 412);
if (!kv) return jsonResponse({ ok: false, error: "kv_not_bound" }, 503);
const nowMs = Date.now();
const action = String(body.action || "");
let next = stored;
const extra = {};
// 请求体里只认「跟跑哪个策略、多少本金、哪些股票」；持仓、委托、成交、净值一个字都不收，全部由服务端结算产生
if (action === "enroll") {
const res = P.enroll(stored, { strategy: body.strategy, capital: body.capital, universe: body.universe, confirmRightSide: body.confirmRightSide, nowMs }, paperDeps());
if (!res.ok) return jsonResponse({ ok: false, error: res.error, hint: res.hint || "" }, res.error === "slots_full" ? 409 : 400);
next = res.record;
extra.enrolled = res.slot.id;
} else if (action === "remove") {
const res = P.remove(stored, String(body.slotId || ""));
if (!res.ok) return jsonResponse({ ok: false, error: "slot_not_found" }, 404);
next = res.record;
} else if (action !== "settle") return jsonResponse({ ok: false, error: "unknown_action", hint: "action 只能是 enroll / remove / settle" }, 400);
if (action !== "remove" && next.slots.length) {
extra.warm = await paperWarm(env, next, nowMs, PAPER_WARM_MAX);
const loaded = await paperLoadBars(kv, next, new Map());
const out = P.settle(next, { nowMs, star688: await paperStar688(kv, acct), bench: loaded.bench, mkt: loaded.mkt, bars: loaded.bars }, paperDeps());
next = out.record;
extra.report = out.report;
extra.archivesMissing = loaded.missing.length;
}
// 幂等：结算后一点没变，就不写、不涨版本号
if (JSON.stringify(next.slots) === JSON.stringify(stored.slots)) return paperView(acct, stored, extra);
next = Object.assign({}, next, { v: 1, account: acct, rev: prevRev + 1, updatedAt: new Date(nowMs).toISOString() });
await kv.put(key, JSON.stringify(next));
return paperView(acct, next, extra);
}
// 定时结算：紧跟在日线归档之后跑。只读刚落库的 eod:* 归档，不发任何外部请求；同一个交易日重复跑不会有任何变化。
async function runPaperSimPipeline(env, scheduledTime) {
const kv = eodKv(env);
if (!kv) return { ok: false, error: "kv_not_bound" };
const P = globalThis.GuanChaoPaper;
const nowMs = Number.isFinite(scheduledTime) ? scheduledTime : Date.now();
const cache = new Map();
const out = { ok: true, asOf: new Date(nowMs).toISOString(), accounts: 0, slots: 0, settledDays: 0, waiting: 0, written: 0, skipped: 0, errors: 0 };
for (const acct of await paperAccounts(kv)) {
try {
const key = "paper:" + acct;
const stored = await eodReadJson(kv, key, null);
if (!stored || !Array.isArray(stored.slots) || !stored.slots.length) continue;
out.accounts++;
out.slots += stored.slots.length;
const loaded = await paperLoadBars(kv, stored, cache);
const res = P.settle(stored, { nowMs, star688: await paperStar688(kv, acct), bench: loaded.bench, mkt: loaded.mkt, bars: loaded.bars }, paperDeps());
res.report.forEach((r) => {
out.settledDays += (r.settled || []).length;
if (r.waiting) out.waiting++;
});
if (!res.changed) continue;
// 写之前再核一次版本号：结算途中用户刚好报名或移除了模拟盘，就放弃这次写入（结算幂等，下一轮再来）
const latest = await eodReadJson(kv, key, null);
if (!latest || (Number(latest.rev) || 0) !== (Number(stored.rev) || 0)) {
out.skipped++;
continue;
}
await kv.put(key, JSON.stringify(Object.assign({}, res.record, { v: 1, account: acct, rev: (Number(stored.rev) || 0) + 1, updatedAt: new Date(nowMs).toISOString() })));
out.written++;
} catch (_e) {
out.errors++;
}
}
await kv.put("eod:paper", JSON.stringify(out));
return out;
}
// 模拟盘要用到的标的：held = 持仓和已锁委托（明天结算离不开），all = 加上各自的股票池
async function paperSymbolSets(kv) {
const out = { held: [], all: [] };
try {
for (const acct of await paperAccounts(kv)) {
const rec = await eodReadJson(kv, "paper:" + acct, null);
if (!rec || !Array.isArray(rec.slots)) continue;
const syms = globalThis.GuanChaoPaper.symbolsOf(rec);
const push = (list, codes) => codes.forEach((c) => {
const inst = eodResolve(c);
if (inst && !list.includes(inst.symbol)) list.push(inst.symbol);
});
push(out.held, syms.held);
push(out.all, syms.all);
}
} catch (_e) {}
return out;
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
async function handleKline(url, env) {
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
// 日 / 周 / 月线，三级来源，前两级都是前复权：
//   ① 腾讯主域名 → ② 腾讯备用域名（只在要前复权时重试）→ ③ KV 里定时任务存好的前复权日线归档 eod:<symbol>
//   → ④ 以上全空才换新浪日线。新浪是未复权数据，降级结果如实标注 adj:"none"、degraded:true。
// 池外持仓股（不在随包数据里的票）只有这一条路拿日线：主域名抖一下就掉到未复权，价位会整场未核验，所以 ③ 必须排在 ④ 前面。
const pKey = period === "week" ? "week" : (period === "month" ? "month" : "day");
const adjMode = GuanChaoSymbols.klineAdjFor(sym, url.searchParams.get("adj") || "qfq");
const adjParam = adjMode === "none" ? "" : adjMode;
const fqQuery = `/appstock/app/fqkline/get?param=${sym},${pKey},${ranged ? start : ""},${ranged ? end : ""},${count},${adjParam}`;
const attempts = [];
let bars = [];
let source = "tencent_fqkline";
let adjOut = adjMode;
let primaryOk = false;
let archive = null;
const hosts = adjMode === "qfq" ? TENCENT_FQ_HOSTS : TENCENT_FQ_HOSTS.slice(0, 1);
for (let hi = 0; hi < hosts.length && bars.length === 0; hi++) {
const tag = hi === 0 ? "tencent_fqkline" : "tencent_fqkline_alt";
try {
const j = await tencentKlineJson("https://" + hosts[hi] + fqQuery);
if (j && typeof j.code === "number" && j.code !== 0) throw new Error("upstream_error_code_" + j.code);
const node = j && j.data && j.data[sym];
const fieldName = adjParam ? (adjParam + pKey) : pKey;
bars = parseTencentKlineRows((node && (node[fieldName] || node[pKey])) || []);
primaryOk = true;
if (bars.length) source = tag;
attempts.push({ source: tag, ok: true, bars: bars.length });
} catch (e) {
attempts.push({ source: tag, ok: false, error: upstreamErrName(e) });
}
}
const thinBj = bars.length < 5 && /^bj899/.test(sym) && pKey === "day";
if (adjMode === "qfq" && bars.length === 0) {
// ③ 腾讯两个域名都没给出前复权日线：先用 KV 归档里已收盘的前复权日线（周 / 月线由它聚合）
const kv = eodKv(env);
if (kv) {
try {
const rec = await eodReadJson(kv, "eod:" + sym, null);
let kb = rec && rec.adj === "qfq" && Array.isArray(rec.bars) ? eodSettledBars(rec.bars, rec.asOf).filter((b) => b && isIsoDate(b.d) && Number(b.c) > 0) : [];
if (ranged) kb = kb.filter((b) => b.d >= start && b.d <= end);
if (pKey !== "day") kb = aggregateDailyBars(kb, pKey);
if (!ranged) kb = kb.slice(-count);
attempts.push(kb.length ? { source: "kv_eod_qfq", ok: true, bars: kb.length } : { source: "kv_eod_qfq", ok: false, error: "no_qfq_archive" });
if (kb.length) {
bars = kb;
source = "kv_eod_qfq";
adjOut = "qfq";
archive = { asOf: rec.asOf || null, lastBarDate: kb[kb.length - 1].d };
}
} catch (e) {
attempts.push({ source: "kv_eod_qfq", ok: false, error: upstreamErrName(e) });
}
}
}
if (bars.length === 0 || thinBj) {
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
if (!primaryOk && source !== "sina_kline_fallback" && source !== "kv_eod_qfq") {
return jsonResponse(Object.assign({ ok: false }, identity, { period: pKey, error: "all_upstreams_failed", attempts, asOf }), 502);
}
const payload = Object.assign({ ok: true }, identity, { period: pKey, adj: adjOut, bars, asOf, source });
if (source === "sina_kline_fallback") {
payload.degraded = true;
payload.attempts = attempts;
}
if (source === "kv_eod_qfq") {
// 归档是前复权的已收盘日线：可以拿去算价位，不算降级；写明它截至哪一天、什么时候存的
payload.degraded = false;
payload.archive = archive;
payload.attempts = attempts;
}
if (ranged) payload.range = { start, end };
return jsonResponse(payload);
}
// 腾讯前复权日线的两个域名：主域名在海外边缘偶发抖动时换备用域名再要一次。
const TENCENT_FQ_HOSTS = ["web.ifzq.gtimg.cn", "ifzq.gtimg.cn"];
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
let adj = GuanChaoSymbols.klineAdjFor(sym, "qfq");
const adjParam = adj === "none" ? "" : adj;
const hosts = adj === "qfq" ? TENCENT_FQ_HOSTS : TENCENT_FQ_HOSTS.slice(0, 1);
let bars = [];
let lastErr = null;
let answered = false;
for (let hi = 0; hi < hosts.length && bars.length === 0; hi++) {
try {
const j = await tencentKlineJson(`https://${hosts[hi]}/appstock/app/fqkline/get?param=${sym},day,,,${count},${adjParam}`);
const node = j && j.data && j.data[sym];
const rows = (node && (node[adjParam ? adjParam + "day" : "day"] || node.day)) || [];
bars = parseTencentKlineRows(rows).filter((b) => b && isIsoDate(b.d) && b.c > 0);
answered = true;
} catch (e) {
lastErr = e;
}
}
if (!answered && adj === "none") {
try {
const j2 = await tencentKlineJson(`https://ifzq.gtimg.cn/appstock/app/kline/kline?param=${sym},day,,,${count}`);
const node2 = j2 && j2.data && j2.data[sym];
bars = parseTencentKlineRows((node2 && node2.day) || []).filter((b) => b && isIsoDate(b.d) && b.c > 0);
if (bars.length) answered = true;
} catch (e2) {
lastErr = e2;
}
}
if (!answered && adj !== "none") throw lastErr || new Error("empty_bars");
if (bars.length === 0 || (bars.length < 5 && /^bj899/.test(sym))) {
try {
const sb = await fetchSinaDailyBars(sym, count);
if (sb.length > bars.length) {
bars = sb;
// 新浪日线是未复权的：照实标 none，绝不顶着 qfq 的名字进归档
adj = "none";
}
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
// 已有前复权归档、这次却只拿到未复权的备用日线：保留原归档，不拿未复权的覆盖它
if (prev && prev.adj === "qfq" && fetched.adj === "none" && Array.isArray(prev.bars) && prev.bars.length) return prev;
// 复权口径变了就不与旧序列混拼
const base = prev && prev.adj === fetched.adj ? eodSettledBars(prev.bars, prev.asOf) : [];
const settled = eodSettledBars(fetched.bars, asOf);
if (!settled.length && !base.length) return null;
const bars = eodMergeBars(base, settled);
const rec = { symbol: inst.symbol, kind: inst.kind, adj: fetched.adj, asOf, lastBarDate: bars[bars.length - 1].d, bars };
await kv.put(key, JSON.stringify(rec));
return rec;
}
// 保存账本时的后台预热：只补「还没有前复权归档」的标的，一次最多 8 只（子请求预算）；只写 eod:<symbol>，不碰任何账本键。
const EOD_WARM_MAX = 8;
async function warmEodArchives(env, record) {
const kv = eodKv(env);
const out = { warmed: [], failed: [], had: 0 };
if (!kv || !record) return out;
const codes = [].concat((Array.isArray(record.holdings) ? record.holdings : []).map((h) => h && h.code), Array.isArray(record.stars) ? record.stars : []);
const seen = new Set();
for (const c of codes) {
const inst = eodResolve(c);
if (!inst || seen.has(inst.symbol)) continue;
seen.add(inst.symbol);
const want = GuanChaoSymbols.klineAdjFor(inst.symbol, "qfq");
const prev = await eodReadJson(kv, "eod:" + inst.symbol, null);
if (prev && prev.adj === want && Array.isArray(prev.bars) && prev.bars.length >= 21) {
out.had++;
continue;
}
if (out.warmed.length + out.failed.length >= EOD_WARM_MAX) break;
try {
const fetched = await eodFetchDaily(inst.symbol, 120);
if (fetched.adj !== want) throw new Error("unadjusted_only");
const rec = await eodStore(kv, inst, fetched, new Date(Date.now()).toISOString());
if (!rec) throw new Error("no_settled_bars");
out.warmed.push(inst.symbol);
} catch (e) {
out.failed.push({ symbol: inst.symbol, error: String(e && e.message ? e.message : e) });
}
}
return out;
}
async function eodCollectSymbols(kv) {
const set = new Set(EOD_CORE);
// 模拟盘的持仓和已锁委托每次必抓（排在核心标的后面，不参与轮转），否则第二天没法按真实开盘价结算
const paper = await paperSymbolSets(kv);
paper.held.slice(0, 12).forEach((s) => set.add(s));
const priority = set.size;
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
paper.all.forEach((s) => set.add(s));
(await eodReadJson(kv, "eod:watch", [])).forEach((s) => typeof s === "string" && /^[a-z]{2}\d{6}$/.test(s) && set.add(s));
const all = Array.from(set);
all.priority = priority;
return all;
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
const pri = Math.min(all.priority || EOD_CORE.length, EOD_MAX_PER_RUN - 8);
const head = all.slice(0, pri);
const rest = all.slice(pri);
const room = EOD_MAX_PER_RUN - pri;
const cursor = Number((await eodReadJson(kv, "eod:cursor", { i: 0 })).i) || 0;
const start = cursor % rest.length;
const pick = [];
for (let i = 0; i < Math.min(room, rest.length); i++) pick.push(rest[(start + i) % rest.length]);
batch = head.concat(pick);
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
return jsonResponse({ ok: true, kvBound: Boolean(kv), meta, paper: kv ? await eodReadJson(kv, "eod:paper", null) : null, crons: EOD_CRONS });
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
return { items, source: "eastmoney_clist", degraded: false, missingFields: [], flowLabel: "主力净流入", tried };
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
return { items, source: "sina_moneyflow", degraded: true, missingFields: ["mainNetInflow", "amount", "turnover"], flowLabel: "资金净流入（新浪口径）" };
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
const payload = { ok: true, kind: kindParam, source: got.source, degraded: Boolean(got.degraded), missingFields: got.missingFields || [], flowLabel: got.flowLabel, asOf: new Date(Date.now()).toISOString(), stale: false, tried, items: got.items };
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
const rawCode = url.searchParams.get("code");
const rawName = url.searchParams.get("name");
if ((!rawCode || !String(rawCode).trim()) && (!rawName || !String(rawName).trim())) {
return jsonResponse({
ok: true,
mode: "summary",
code: null,
name: null,
shareToday: null,
shareHistory: [],
proxyCount: CROWD_PROXIES.length,
proxies: CROWD_PROXIES.map((p) => ({ expect: p.expect, symbol: p.sym })),
note: "未指定具体板块参数，返回已核验行业代理名录空态；传入 name 或 code 查询单板块拥挤度。"
}, 200, { "Cache-Control": "public, max-age=300" });
}
const code = String(rawCode || "").toUpperCase();
const name = String(rawName || "").slice(0, 24);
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
const FLASH_EXCLUDE_RE = /古巴|委内瑞拉|海地|格陵兰|总统弹劾|大选民调|世界杯|奥运会|欧冠|娱乐圈|诺贝尔文学|日本.*量子计算|量子计算.*日本/;
const FLASH_INCLUDE_RE = /A股|沪深|两市|上证|深证|创业板|科创|北证|北向|南向|港股|恒生|央行|逆回购|MLF|LPR|降准|降息|社融|信贷|财政|国债|证监会|发改委|工信部|商务部|国资委|交易所|两融|涨停|跌停|封板|炸板|板块|概念|主力|净流入|成交额|成交量|ETF|基金|公募|私募|险资|社保|回购|增持|减持|解禁|分红|派息|业绩|净利|营收|季报|年报|预增|预亏|立案|风险警示|半导体|芯片|存储|DRAM|NAND|光模块|算力|人工智能|机器人|光伏|多晶硅|工业硅|碳酸锂|电池|新能源|汽车|生猪|豆粕|白酒|医药|医疗|创新药|银行|券商|保险|红利|高股息|地产|房地产|基建|钢铁|煤炭|有色|黄金|沪金|沪铜|原油|集运|欧线|化工|电力|汇率|人民币|美联储|非农|通胀|CPI|PPI|PMI|关税|出口管制|费城半导体|纳斯达克|三星|海力士|台积电|英伟达|股价|市值|指数|期货/;
function filterAshareFlashes(items) {
const list = Array.isArray(items) ? items : [];
const kept = list.filter((x) => {
const txt = String((x && x.title) || "") + " " + String((x && x.content) || "");
if (!txt.trim()) return false;
if (FLASH_EXCLUDE_RE.test(txt) && !/A股|沪深|两市|央行|证监会/.test(txt)) return false;
return FLASH_INCLUDE_RE.test(txt);
});
return { items: kept, filteredOut: Math.max(0, list.length - kept.length) };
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
source: "财联社电报",
level: x.level || "C",
url: x.id ? `https://www.cls.cn/detail/${x.id}` : "https://www.cls.cn/telegraph"
};
});
const cleanCls = filterAshareFlashes(items); return jsonResponse({ ok: true, source: "财联社电报", items: cleanCls.items, filteredOut: cleanCls.filteredOut });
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
source: "新浪7×24电报",
level: (x.Important || Number(x.top_value) > 0) ? "A" : "B",
url: x.docurl || "https://finance.sina.com.cn/7x24/"
};
});
const cleanSina = filterAshareFlashes(items); return jsonResponse({ ok: true, source: "新浪财经7x24电报", items: cleanSina.items, filteredOut: cleanSina.filteredOut });
} catch (e2) {
return jsonResponse({ ok: false, items: [], error: String(e2) }, 502);
}
}
}

async function tencentBriefQuotes(codes) {
const syms = Array.from(new Set((codes || []).map((c) => toMarketCode(c)).filter(Boolean))).slice(0, 40);
const out = {};
if (!syms.length) return out;
try {
const r = await fetchWithTimeout("https://qt.gtimg.cn/q=" + syms.join(","), { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/" } }, 5000);
if (!r.ok) return out;
const text = new TextDecoder("gbk").decode(await r.arrayBuffer());
const re = /v_([a-z]{2})(\d{6})="([^"]*)";/g;
let m;
while ((m = re.exec(text)) !== null) {
const f = m[3].split("~");
const px = Number(f[3]);
const pe = f[39] !== undefined && f[39] !== "" ? Number(f[39]) : null;
out[m[2]] = {
name: f[1] ? String(f[1]).trim() : m[2],
px: Number.isFinite(px) && px > 0 ? px : null,
pe: pe !== null && Number.isFinite(pe) ? pe : null
};
}
} catch (_e) {}
return out;
}
async function loadBarsForBrief(kv, sym, nowMs, kvOnly) {
if (kv) {
const rec = await eodReadJson(kv, "eod:" + sym, null);
const bars = rec && Array.isArray(rec.bars) ? eodSettledBars(rec.bars, rec.asOf) : [];
if (kvOnly || bars.length >= 20) return bars;
}
if (kvOnly) return [];
try {
const fetched = await eodFetchDaily(sym, 120);
const asOf = new Date(nowMs).toISOString();
const settled = eodSettledBars(fetched.bars, asOf);
if (kv && settled.length) {
const inst = GuanChaoSymbols.resolveCanonicalSymbol(sym, { ambiguousDefault: "stock" });
if (inst && inst.ok) await eodStore(kv, inst, fetched, asOf);
}
return settled;
} catch (_e) {
return [];
}
}
async function buildEdgeFamilyBrief(env, account, unlocked, nowMs, opts) {
const kvOnly = Boolean(opts && opts.kvOnly);
const kv = eodKv(env);
const K = globalThis.GuanChaoKernel && globalThis.GuanChaoKernel.core;
if (!K || !K.familyBrief) return { ok: false, error: "kernel_missing" };
const sseBars = await loadBarsForBrief(kv, "sh000001", nowMs, kvOnly);
let rec = null;
let users = [];
if (kv && unlocked) {
if (!kvOnly) {
try {
const reg = await loadRegistry(kv);
users = Array.isArray(reg.users) ? reg.users.filter((u) => u && u.key !== "e2e-ci-probe") : [];
} catch (_e) {}
}
rec = await eodReadJson(kv, "acct:" + account, null);
}
const rawHoldings = unlocked && rec && Array.isArray(rec.holdings) ? rec.holdings.filter((h) => h && h.code && Number(h.shares) > 0) : [];
const heldSet = new Set(rawHoldings.map((h) => String(h.code)));
const rawStars = unlocked && rec && Array.isArray(rec.stars) ? rec.stars.filter((c) => /^\d{6}$/.test(String(c)) && !heldSet.has(String(c))).slice(0, 8) : [];
const watchExtra = (kv && unlocked) ? await eodReadJson(kv, "eod:watch", []) : ["600036", "600900", "510300"];
const extraCodes = Array.isArray(watchExtra)
? watchExtra.map((s) => String(s || "").replace(/^[a-z]{2}/i, "")).filter((c) => /^\d{6}$/.test(c) && !heldSet.has(c) && !rawStars.includes(c)).slice(0, Math.max(0, 8 - rawStars.length))
: [];
const candCodes = rawStars.concat(extraCodes).slice(0, 8);
const allCodes = rawHoldings.map((h) => String(h.code)).concat(candCodes);
const quotes = kvOnly ? {} : await tencentBriefQuotes(allCodes);
const prof = rec && rec.accountProfile && typeof rec.accountProfile === "object" ? rec.accountProfile : null;
const capYuan = prof && typeof prof.principalCents === "number" && prof.principalCents > 0 ? Math.round(prof.principalCents / 100) : null;
const starPermitted = prof && prof.permissions && typeof prof.permissions.STAR === "boolean" ? prof.permissions.STAR : true;

const holdingsInput = await Promise.all(rawHoldings.map(async (h) => {
const code = String(h.code);
const sym = toMarketCode(code);
const [bars, notices] = await Promise.all([
sym ? loadBarsForBrief(kv, sym, nowMs, kvOnly) : Promise.resolve([]),
(!kvOnly && sym) ? tencentNewsList(sym, 0).catch(() => null) : Promise.resolve(null)
]);
const q = quotes[code] || {};
return { code, name: q.name || h.name || code, bars, notices, pe: q.pe !== undefined ? q.pe : null, holding: h };
}));
const candidatesInput = await Promise.all(candCodes.map(async (code) => {
const sym = toMarketCode(code);
const [bars, notices] = await Promise.all([
sym ? loadBarsForBrief(kv, sym, nowMs, kvOnly) : Promise.resolve([]),
(!kvOnly && sym) ? tencentNewsList(sym, 0).catch(() => null) : Promise.resolve(null)
]);
const q = quotes[code] || {};
return { code, name: q.name || code, bars, notices, pe: q.pe !== undefined ? q.pe : null, holding: null };
}));
const prevSnap = (kv && unlocked) ? await eodReadJson(kv, "eod:family_brief:" + account, null) : null;
const prevLight = prevSnap && prevSnap.marketLight ? prevSnap.marketLight : null;
const brief = K.familyBrief({
nowMs,
marketBars: sseBars,
holdings: holdingsInput,
candidates: candidatesInput,
capitalYuan: unlocked ? capYuan : null,
starPermitted: unlocked ? starPermitted : true,
prevMarketLight: prevLight
});
return { ok: true, account: unlocked ? account : "demo", demoMode: !unlocked, vaultLocked: !unlocked, users, brief };
}
async function runFamilyBriefPipeline(env, scheduledTime) {
const kv = eodKv(env);
if (!kv) return { ok: false, error: "kv_not_bound" };
const nowMs = Number.isFinite(scheduledTime) ? scheduledTime : Date.now();
const bj = bjParts(nowMs);
// 仅在 15:30 收盘后执行单次静态简报批处理，彻底杜绝早 09:25 与午 11:30 推送
if (bj.dow === 0 || bj.dow === 6 || bj.minutes < 15 * 60 + 30) {
return { ok: true, skipped: true, reason: "non_closing_window" };
}
const accts = await discoverAccounts(kv);
const targets = accts.length ? accts.slice(0, 6) : ["lanshu-master"];
let pushed = 0;
for (const acct of targets) {
try {
const built = await buildEdgeFamilyBrief(env, acct, true, nowMs, { kvOnly: true });
if (built.ok && built.brief) {
await kv.put("eod:family_brief:" + acct, JSON.stringify({
asOf: new Date(nowMs).toISOString(),
asOfDate: built.brief.asOfDate,
marketLight: built.brief.marketLight,
shouldPush: built.brief.pushGate.shouldPush,
pushKind: built.brief.pushGate.kind,
lines: built.brief.lines
}));
if (built.brief.pushGate.shouldPush) pushed++;
}
} catch (_e) {}
}
return { ok: true, accounts: targets.length, pushed };
}
async function handleFamilyBrief(request, url, env) {
if (request.method !== "GET") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
const account = sanitizeAccountKey(url.searchParams.get("account") || "lanshu-master");
const locked = vaultLockOn(env) && !pinGiven(request, env);
const res = await buildEdgeFamilyBrief(env, account, !locked, Date.now());
if (!res.ok) return jsonResponse(res, 500);
return jsonResponse(res, 200, { "Cache-Control": "no-store" });
}
async function resolveQueryToStockCode(rawQ) {
const q = String(rawQ || "").trim();
if (!q) return null;
const m6 = q.match(/(?:^|sh|sz|bj)(\d{6})$/i);
if (m6) {
const sym = toMarketCode(m6[1]);
if (sym) return { code: m6[1], sym, name: "" };
}
try {
const sbUrl = "https://smartbox.gtimg.cn/s3/?v=2&t=all&c=1&q=" + encodeURIComponent(q);
const r = await fetchWithTimeout(sbUrl, { headers: { "User-Agent": BOARD_UA, Referer: "https://gu.qq.com/" } }, 4000);
if (!r.ok) return null;
const txt = await r.text();
const m = txt.match(/v_hint="([^"]*)"/);
if (m && m[1] && m[1] !== "N") {
const rows = m[1].split("^");
for (const row of rows) {
const p = row.split("~");
if (p.length < 5) continue;
const mkt = String(p[0] || "").toLowerCase();
const code = String(p[1] || "").trim();
const rawType = String(p[4] || "").toUpperCase();
if (["sh", "sz", "bj"].includes(mkt) && /^\d{6}$/.test(code) && /^(GP|ETF|LOF)/.test(rawType)) {
return { code, sym: mkt + code, name: decodeSmartboxUnicode(p[2]).trim() };
}
}
}
} catch (_e) {}
return null;
}
async function handleFamilyCheck(request, url, env) {
if (request.method !== "GET") return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
const K = globalThis.GuanChaoKernel && globalThis.GuanChaoKernel.core;
if (!K || !K.familyThreeQuestions) return jsonResponse({ ok: false, error: "kernel_missing" }, 500);
const rawQ = String(url.searchParams.get("q") || url.searchParams.get("code") || "").trim();
const hit = await resolveQueryToStockCode(rawQ);
if (!hit) return jsonResponse({ ok: false, error: "not_found", message: "未找到对应股票，请输入六位股票代码或准确简称" }, 404);
const kv = eodKv(env);
const nowMs = Date.now();
const account = sanitizeAccountKey(url.searchParams.get("account") || "lanshu-master");
const locked = vaultLockOn(env) && !pinGiven(request, env);
let starPermitted = true;
if (kv && !locked) {
try {
const rec = await eodReadJson(kv, "acct:" + account, null);
const prof = rec && rec.accountProfile;
if (prof && prof.permissions && typeof prof.permissions.STAR === "boolean") starPermitted = prof.permissions.STAR;
} catch (_e) {}
}
const [sseBars, bars, quotes, notices] = await Promise.all([
loadBarsForBrief(kv, "sh000001", nowMs, false),
loadBarsForBrief(kv, hit.sym, nowMs, false),
tencentBriefQuotes([hit.code]),
tencentNewsList(hit.sym, 0).catch(() => null)
]);
const q = quotes[hit.code] || {};
const check = K.familyThreeQuestions({
code: hit.code,
name: q.name || hit.name || hit.code,
px: q.px || null,
pe: q.pe !== undefined ? q.pe : null,
bars,
marketBars: sseBars,
notices,
starPermitted,
nowMs
});
return jsonResponse({ ok: true, check }, 200, { "Cache-Control": "no-store" });
}

export default {
async scheduled(event, env, ctx) {
if (isPublicDemo(env)) return;
// 先归档当天日线，再结算模拟盘（它只读刚落库的归档）。模拟盘出错不影响日线归档的结果。
const job = runEodPipeline(env, event && event.cron, event && event.scheduledTime).then(async (eod) => {
let paper = null;
try {
paper = await runPaperSimPipeline(env, event && event.scheduledTime);
} catch (e) {
paper = { ok: false, error: String(e && e.message ? e.message : e) };
}
let familyBrief = null;
try {
familyBrief = await runFamilyBriefPipeline(env, event && event.scheduledTime);
} catch (e) {
familyBrief = { ok: false, error: String(e && e.message ? e.message : e) };
}
return Object.assign({}, eod, { paper, familyBrief });
});
if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job);
return job;
},
async fetch(request, env, ctx) {
if (!isPublicDemo(env)) return this.route(request, env, ctx);
return withDemoNotice(await this.route(request, publicDemoEnv(env), ctx));
},
async route(request, env, ctx) {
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
publicDemo: isPublicDemo(env),
kvBound: Boolean(env && (env.PORTFOLIO_KV || env.LEDGER_KV)),
writeLock: vaultLockOn(env),
vaultLock: vaultLockOn(env),
assetsBound: Boolean(env && env.ASSETS),
symbolResolver: GuanChaoSymbols.VERSION,
podSchema: POD_SWING + "|" + POD_VALUE,
endpoints: ["/api/health", "/api/quotes", "/api/search", "/api/portfolio", "/api/users", "/api/factors", "/api/paper", "/api/market-pulse", "/api/global", "/api/kline", "/api/eod", "/api/eod/status", "/api/boards", "/api/boards/crowding", "/api/catalyst", "/api/deals", "/api/flashes", "/api/family-brief", "/api/family-check"],
ts: new Date().toISOString()
});
}
if (path === "/api/quotes") return handleQuotesProxy(url);
if (path === "/api/search") return handleSearchProxy(url);
if (path === "/api/portfolio") return handlePortfolioApi(request, url, env, ctx);
if (path === "/api/global") return handleGlobal();
if (path === "/api/kline") return handleKline(url, env);
if (path === "/api/users") return handleUsersApi(request, env);
if (path === "/api/factors") return handleFactorsApi(request, url, env);
if (path === "/api/paper") return handlePaperApi(request, url, env);
if (path === "/api/eod" || path === "/api/eod/status") return handleEod(request, url, env);
if (path === "/api/boards/crowding") return handleBoardCrowding(url);
if (path === "/api/catalyst") return handleCatalyst(url.pathname ? request : request, url);
if (path === "/api/boards") return handleBoards(url, env);
if (path === "/api/market-pulse") return handleMarketPulse(env);
if (path === "/api/deals") return handleDeals(url);
if (path === "/api/flashes") return handleFlashes();
if (path === "/api/family-brief") return handleFamilyBrief(request, url, env);
if (path === "/api/family-check") return handleFamilyCheck(request, url, env);
if (path === "/elder" || path === "/elder/") {
return Response.redirect(`${url.origin}/#/elder`, 302);
}
if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
const withNoStore = (resp, varyCookie) => {
if (!resp) return resp;
const h = new Headers(resp.headers);
h.set("Cache-Control", "no-store");
if (varyCookie) h.set("Vary", "Cookie");
return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
};
const readModeCookie = () => {
const raw = request.headers.get("Cookie") || "";
const m = raw.match(/(?:^|;\s*)gc_mode=(pro|family)(?:;|$)/);
return m ? m[1] : "";
};
const fetchHtmlPage = async (primaryPath, fallbackPath, varyCookie) => {
let r = await env.ASSETS.fetch(new Request(new URL(primaryPath, url.origin), request));
if (r && r.status >= 300 && r.status < 400 && fallbackPath) {
r = await env.ASSETS.fetch(new Request(new URL(fallbackPath, url.origin), request));
}
return (r && r.status === 200) ? withNoStore(r, varyCookie) : null;
};

if (path === "/pro" || path === "/pro/" || path === "/index.html") {
const proResp = await fetchHtmlPage("/index.html", "/", false);
if (proResp) return proResp;
}
if (path === "/family" || path === "/family/" || path === "/family.html") {
const famResp = await fetchHtmlPage("/family.html", "/family", false);
if (famResp) return famResp;
}
if (path === "/") {
if (url.searchParams.has("choose")) {
const entryResp = await fetchHtmlPage("/entry.html", "/entry", true);
if (entryResp) return entryResp;
const famFallback = await fetchHtmlPage("/family.html", "/family", true);
if (famFallback) return famFallback;
} else if (url.searchParams.has("appendix") || url.searchParams.has("pro")) {
const proResp = await fetchHtmlPage("/index.html", "/", true);
if (proResp) return proResp;
} else {
const mode = readModeCookie();
if (mode === "pro") {
const proResp = await fetchHtmlPage("/index.html", "/", true);
if (proResp) return proResp;
} else if (mode === "family") {
const famResp = await fetchHtmlPage("/family.html", "/family", true);
if (famResp) return famResp;
} else {
const entryResp = await fetchHtmlPage("/entry.html", "/entry", true);
if (entryResp) return entryResp;
const famFallback = await fetchHtmlPage("/family.html", "/family", true);
if (famFallback) return famFallback;
}
}
}
const assetResp = await env.ASSETS.fetch(request);
if (assetResp.status !== 404) return assetResp;
return env.ASSETS.fetch(new Request(new URL("/index.html", url.origin), request));
}
return new Response("LanShu Radar Edge Assets Not Bound", { status: 503 });
}
};
