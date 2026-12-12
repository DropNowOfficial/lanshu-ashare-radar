/* 红线 1：前端账本在归一化、交易、T+1 结转、手工校准、导入导出各环节都不得丢 pod 与 V10 扩展字段 */
const path = require("path");
const mirror = ["test", "github", "io"].join(".");
const edge = ["test", "workers", "dev"].join(".");
const prod = ["test", "pages", "dev"].join(".");
const {edgeAsset} = require("../scripts/edge_asset");
const edgeLedger = require("node:vm").runInNewContext(edgeAsset("https://" + edge)+"\nLanShuLedger", {});
const L = require(path.join(__dirname, "../assets/ashare_ledger.js"));
let n = 0;
function ok(c, m) {
  if (!c) {
    console.error("[FAIL] " + m);
    process.exit(1);
  }
  n++;
}
const ext = { pod: "VALUE_CRISIS", hardStop: 11.2, pyramid: { tiers: [30, 35, 35], filled: 1 }, contractId: "c-600176-1" };
const base = { code: "600176", name: "中国巨石", shares: 1000, cost: 12 };
function keeps(h, label) {
  ok(h && h.pod === "VALUE_CRISIS", label + " keeps pod");
  ok(h.hardStop === 11.2 && h.contractId === "c-600176-1" && h.pyramid && h.pyramid.filled === 1, label + " keeps hardStop / contractId / pyramid");
}
let h = L.normalizeHoldingRecord(Object.assign({}, base, ext));
keeps(h, "normalize");
ok(h.shares === 1000 && h.cost === 12, "normalize leaves shares and cost alone");
ok(L.normalizeHoldingRecord(base).pod === "SWING", "missing pod defaults to SWING");
ok(L.normalizeHoldingRecord(Object.assign({}, base, { pod: "junk" })).pod === "SWING", "invalid pod falls back to SWING");
ok(L.normalizeHoldingRecord(base).hardStop === undefined && L.normalizeHoldingRecord(base).pyramid === undefined, "no extension fields are invented");
ok(L.normalizeHoldingRecord(Object.assign({}, base, { hardStop: -1 })).hardStop === undefined, "non-positive hardStop dropped");
// 无 lots 的旧记录：升级成一笔期初买入，带 pod，股数与成本不变；不认任何特定股票
const lg = L.normalizeHoldingRecord({ code: "000333", name: "美的集团", shares: 300, cost: 31.55 });
ok(lg.pod === "SWING" && lg.lots.length === 1 && lg.shares === 300 && lg.cost === 31.55 && lg.mwaCostPoolCents === 946500, "lot-less record: SWING + one opening lot, 300 @ 31.55 kept");
const lg1 = L.normalizeHoldingRecord({ code: "000002", name: "万科A", shares: 1000, cost: 5.2 });
ok(lg1.pod === "SWING" && lg1.shares === 1000 && lg1.cost === 5.2, "second lot-less record: SWING, 1000 @ 5.20");
const shippedDefault = L.createDefaultHoldings();
ok(Array.isArray(shippedDefault) && shippedDefault.length === 0, "shipped default holdings are empty");
ok(L.buildXuJiDefaultHolding === undefined && L.buildJinTangLangDefaultHolding === undefined, "no per-stock default builders are exported");
// 无分笔明细的记录：自带字段一律保留
const lg2 = L.normalizeHoldingRecord({ code: "000333", name: "美的集团", shares: 300, cost: 30.85, availableShares: 200, realizedPnlCents: 12345, cycleSellNetCents: 500, note: "券商口径" });
ok(lg2.cost === 30.85 && lg2.realizedPnlCents === 12345 && lg2.cycleSellNetCents === 500 && lg2.availableShares === 200 && lg2.note === "券商口径", "lot-less record keeps its own cost, P&L, availability and note");
const lg3 = L.normalizeHoldingRecord({ code: "000333", name: "美的集团", shares: 300, cost: 31.55, realizedPnlCents: -800, note: "手记" });
ok(lg3.lots.length === 1 && lg3.realizedPnlCents === -800 && lg3.note === "手记", "upgrade adds exactly one opening lot; other fields stay");
const lg4 = L.normalizeHoldingRecord({ code: "000002", name: "万科A", shares: 1000, cost: 5.19, realizedPnlCents: 999, lockedBuyShares: 500 });
ok(lg4.cost === 5.19 && lg4.realizedPnlCents === 999 && lg4.availableShares === 500, "locked shares are subtracted from availability, cost untouched");
const lgV = L.normalizeHoldingRecord({ code: "000333", name: "美的集团", shares: 300, cost: 31.55, pod: "VALUE_CRISIS" });
ok(lgV.pod === "VALUE_CRISIS" && lgV.lots.length === 1, "legacy upgrade respects an explicit pod");
const everyCode = ["000333", "600900", "688981", "300750", "920593"].map((c) => L.normalizeHoldingRecord({ code: c, name: "样本", shares: 300, cost: 31.55 }));
ok(everyCode.every((x) => x.lots.length === 1 && x.mwaCostPoolCents === 946500), "the same lot-less record upgrades identically for every stock code");

// 交易
const fee = { commRate: 0.00025, minCommCents: 500 };
let r = L.applyTradeToHolding(h, { side: "BUY", priceCents: 1190, shares: 100, ts: "2026-12-09 10:00" }, fee);
const afterBuy = r && (r.holding || r.next || r);
keeps(afterBuy, "applyTradeToHolding(BUY)");
ok(afterBuy.shares === 1100, "buy applied");
keeps(L.settleHoldingT1(afterBuy), "settleHoldingT1");
const cal = L.calibrateHoldingManual(afterBuy, { shares: 1200, cost: 11.9 });
keeps(cal && (cal.holding || cal), "calibrateHoldingManual");
// 导出 / 导入
const snap = L.exportPortfolioSnapshot({ holdings: [h], feeConfig: { commRate: 0.00025 }, costBasis: "diluted", stars: [] });
const text = typeof snap === "string" ? snap : JSON.stringify(snap);
ok(text.includes('"pod":"VALUE_CRISIS"') || text.includes('"pod": "VALUE_CRISIS"'), "export carries pod");
const imp = L.parsePortfolioImport(text);
const impHoldings = imp && (imp.holdings || (imp.data && imp.data.holdings) || (imp.portfolio && imp.portfolio.holdings));
ok(Array.isArray(impHoldings) && impHoldings.length === 1, "import parses the exported snapshot");
keeps(impHoldings[0], "import");

(async () => {
  // 备用域名只在「连不上」时才试：云端明确拒绝（冲突、空覆盖保护、口令、超限）必须原样抛出，
  // 否则同一笔写入会在第二个域名上再试一次，把 409/412 变成一次静默的重复提交。
  const mkFetch = (plan) => {
    const calls = [];
    const f = async (url) => {
      calls.push(url);
      const step = plan[calls.length - 1];
      if (step instanceof Error) throw step;
      return { ok: step >= 200 && step < 300, status: step, url };
    };
    f.calls = calls;
    return f;
  };
  for (const st of [400, 401, 403, 409, 412, 413]) {
    ok(L.shouldFailover(st) === false, st + " is a verdict, not an outage");
    const f = mkFetch([st, 200]);
    let err = null;
    try { await L.fetchWithFailover(["https://a/x", "https://b/x"], {}, f); } catch (e) { err = e; }
    ok(err && err.message === "http_" + st && err.status === st, st + " is thrown as-is");
    ok(f.calls.length === 1, st + " does not touch the backup domain");
  }
  for (const st of [404, 408, 429, 500, 502, 503, 520]) ok(L.shouldFailover(st) === true, st + " fails over");
  let f = mkFetch([502, 200]);
  let r = await L.fetchWithFailover(["https://a/x", "https://b/x"], {}, f);
  ok(r.status === 200 && r.url === "https://b/x" && f.calls.length === 2, "5xx on the primary → backup answers");
  f = mkFetch([new Error("network down"), 200]);
  r = await L.fetchWithFailover(["https://a/x", "https://b/x"], {}, f);
  ok(r.url === "https://b/x", "network error on the primary → backup answers");
  f = mkFetch([200]);
  r = await L.fetchWithFailover(["https://a/x", "https://b/x"], {}, f);
  ok(f.calls.length === 1 && r.url === "https://a/x", "healthy primary → backup untouched");
  f = mkFetch([503, 502]);
  let e2 = null;
  try { await L.fetchWithFailover(["https://a/x", "https://b/x"], {}, f); } catch (e) { e2 = e; }
  ok(e2 && e2.message === "http_502" && f.calls.length === 2, "both down → last error");
  e2 = null;
  try { await L.fetchWithFailover([], {}, mkFetch([])); } catch (e) { e2 = e; }
  ok(e2 && e2.message === "sync_failed", "no endpoints → sync_failed");

  // 本机开发 / 截图验收页面绝不能碰线上账本：localhost 只认同源接口，没有备用域名
  eqArrDefaults();
  function eqArrDefaults() {
    ok(!L.apiEndpoints(null,"/api/users").length && !L.apiEndpoints({protocol:"https:",hostname:mirror},"/api/users").length, "no binding means no off-origin traffic");
    ok(L.apiEndpoints({protocol:"https:",hostname:prod,origin:"https://"+prod},"/api/users").join("")==="https://"+prod+"/api/users","unconfigured production stays same-origin");
    for (const bad of ["http://edge.test","https://evil@edge.test","https://edge.test/path","https://edge.test?b","#"]) {
      let rejected=false;
      try { edgeAsset(bad); } catch (_) { rejected=true; }
      ok(rejected, "only an exact TLS origin is allowed");
    }
  }
  const FB = "https://" + edge + "/api/portfolio?account=a%20b";
  const loc = (href) => { const u = new URL(href); return { protocol: u.protocol, hostname: u.hostname, origin: u.origin }; };
  const eqArr = (x, y, m) => ok(JSON.stringify(x) === JSON.stringify(y), m + " — got " + JSON.stringify(x));
  eqArr(edgeLedger.portfolioEndpoints(loc("http://127.0.0.1:8788/"), "a b"), ["http://127.0.0.1:8788/api/portfolio?account=a%20b"], "127.0.0.1 → same origin only");
  eqArr(edgeLedger.portfolioEndpoints(loc("http://localhost:3000/x"), "a b"), ["http://localhost:3000/api/portfolio?account=a%20b"], "localhost → same origin only");
  eqArr(edgeLedger.portfolioEndpoints(loc("http://[::1]:8788/"), "a b"), ["http://[::1]:8788/api/portfolio?account=a%20b"], "IPv6 loopback → same origin only");
  eqArr(edgeLedger.portfolioEndpoints(loc("http://192.168.1.20:8788/"), "a b"), ["http://192.168.1.20:8788/api/portfolio?account=a%20b"], "LAN address → same origin only");
  // 只有三类公开域名会用到线上账本；其余任何 http(s) 主机一律只访问自己，防止本机/内网调试页写到线上
  ["http://0.0.0.0:8788/", "http://mybox:8788/", "http://lanshu-pc:8788/", "http://dev.localhost:8788/", "http://nas.lan/", "http://host.docker.internal:8788/", "http://[fe80::1]:8788/", "http://[fd00::2]:8788/", "http://100.64.1.2/", "http://169.254.10.1/", "https://lanshu.example.com/"].forEach((u) => {
    const l = loc(u);
    eqArr(edgeLedger.portfolioEndpoints(l, "a b"), [l.origin + "/api/portfolio?account=a%20b"], u + " → same origin only");
  });
  eqArr(edgeLedger.portfolioEndpoints(loc("https://" + edge + "/"), "a b"), [FB], "the Worker itself → itself, listed once");
  eqArr(edgeLedger.portfolioEndpoints(loc("https://" + prod + "/"), "a b"), ["https://" + prod + "/api/portfolio?account=a%20b", FB], "Pages → same origin, then the Worker");
  eqArr(edgeLedger.portfolioEndpoints(loc("https://" + mirror + "/radar/"), "a b"), [FB], "github.io is static hosting → the Worker (unchanged)");
  eqArr(edgeLedger.portfolioEndpoints({ protocol: "file:", hostname: "", origin: "null" }, "a b"), [FB], "file:// → the Worker (unchanged)");
  eqArr(edgeLedger.portfolioEndpoints(null, "a b"), [FB], "no location → the Worker (unchanged)");

  // V10.1 起口令同时锁读和写：存了口令就每个请求都带；没存就不加（不触发多余的跨域预检）
  const w = L.withPin({ method: "PUT", headers: { "Content-Type": "application/json" }, body: "{}" }, "pin-1");
  ok(w.headers["X-GuanChao-Pin"] === "pin-1" && w.headers["Content-Type"] === "application/json" && w.body === "{}", "PUT carries the PIN next to its other headers");
  ok(L.withPin({ method: "PUT", headers: {} }, "").headers["X-GuanChao-Pin"] === undefined, "no stored PIN → no header");
  ok(L.withPin({ method: "GET" }, "pin-1").headers["X-GuanChao-Pin"] === "pin-1", "reads carry the PIN too: the vault lock covers GET");
  ok(L.withWritePin === undefined, "the write-only helper is gone, so no caller can forget the PIN on a read");
  ok(L.withPin({ method: "DELETE" }, "pin-1").headers["X-GuanChao-Pin"] === "pin-1", "DELETE carries the PIN");
  ok(L.withPin(undefined, "pin-1") === undefined, "no init → untouched");
  // 口令只能是可打印 ASCII：全角数字先折成半角，中文等放不进请求头的直接判无效（否则 fetch 会抛 TypeError，被当成断网）
  ok(L.normalizePin("  ab-12 ") === "ab-12", "PIN trimmed");
  ok(L.normalizePin("１２３４") === "1234", "full-width digits folded to ASCII");
  ok(L.normalizePin("口令1234") === "" && L.normalizePin("a b") === "" && L.normalizePin(null) === "" && L.normalizePin("") === "", "non-ASCII / inner space / empty → invalid");
  ok(L.withPin({ method: "PUT", headers: {} }, "１２３４").headers["X-GuanChao-Pin"] === "1234", "header carries the normalised PIN");
  ok(L.withPin({ method: "PUT", headers: {} }, "口令").headers["X-GuanChao-Pin"] === undefined, "a PIN that cannot go in a header is never sent");
  // 草稿只留恢复要用的三样，状态再大也不把整个 V10 状态塞进去
  {
    const d = L.buildConflictBackup({ account: "a", holdings: [{ code: "1" }], stars: [], v10: { profile: { x: 1 }, valueContracts: [{ id: "c" }], floorHoldings: [{ code: "f" }], crowdingCache: { big: "x".repeat(5000) }, manual: { y: 2 } } });
    ok(d.v10 && d.v10.profile && d.v10.profile.x === 1 && d.v10.valueContracts.length === 1 && d.v10.floorHoldings.length === 1, "draft keeps profiles / contracts / floor holdings");
    ok(d.v10.crowdingCache === undefined && d.v10.manual === undefined, "draft drops caches and transient state");
  }

  // 冲突草稿：连同 V10 状态一起留底，只认当前账本的那份
  const bk = L.buildConflictBackup({ account: "acc-a", holdings: [{ code: "600176", shares: 100 }], stars: ["600176"], v10: { valueContracts: [{ code: "600176" }] }, now: "2026-12-10T02:00:00.000Z" });
  ok(bk.v === 2 && bk.at === "2026-12-10T02:00:00.000Z" && bk.account === "acc-a" && bk.holdings.length === 1 && bk.v10.valueContracts.length === 1, "backup carries holdings, stars and the V10 state");
  const raw = JSON.stringify(bk);
  const back = L.parseConflictBackup(raw, "acc-a");
  ok(back && back.holdings[0].code === "600176" && back.stars[0] === "600176" && back.v10.valueContracts[0].code === "600176", "round trip");
  ok(L.parseConflictBackup(raw, "acc-b") === null, "another ledger's draft is not offered");
  ok(L.parseConflictBackup("not json", "acc-a") === null && L.parseConflictBackup(null, "acc-a") === null && L.parseConflictBackup("{}", "acc-a") === null, "garbage → null");
  const v1 = JSON.stringify({ at: "2026-12-09T01:00:00.000Z", account: "acc-a", holdings: [], stars: [] });
  const old = L.parseConflictBackup(v1, "acc-a");
  ok(old && old.v10 === null && Array.isArray(old.holdings), "a v1 backup (no V10 part) still loads");
  ok(/2026-12-10/.test(L.describeConflictBackup(back)) && /1 只持仓/.test(L.describeConflictBackup(back)), "summary line for the confirm dialog: " + L.describeConflictBackup(back));

  console.log("=== LEDGER POD SUITE PASSED: " + n + " assertions ===");
})().catch((e) => {
  console.error(e.stack || e);
  process.exit(1);
});
