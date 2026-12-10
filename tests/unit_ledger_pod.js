/* 红线 1：前端账本在归一化、交易、T+1 结转、手工校准、导入导出各环节都不得丢 pod 与 V10 扩展字段 */
const path = require("path");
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
// 两只默认实盘持仓：升级路径（无 lots 的旧记录）也带 pod，且明细不变
const xj = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 26.29 });
ok(xj.pod === "SWING" && xj.lots.length === 3 && xj.lots.every((l) => l.feeCents === 500) && xj.cost === 26.29, "000400 legacy upgrade: SWING + three ¥5 lots");
const jtl = L.normalizeHoldingRecord({ code: "002081", name: "金螳螂", shares: 2000, cost: 4.48 });
ok(jtl.pod === "SWING" && jtl.shares === 2000 && jtl.cost === 4.48, "002081 legacy upgrade: SWING, 2000 @ 4.48");
ok(L.createDefaultHoldings().every((x) => x.pod === "SWING"), "default holdings are SWING");
// 无分笔明细的两只实盘持仓：不再被内置默认整条替换，自带字段一律保留
const xj2 = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 25.85, availableShares: 200, realizedPnlCents: 12345, cycleSellNetCents: 500, note: "券商口径" });
ok(xj2.cost === 25.85 && xj2.realizedPnlCents === 12345 && xj2.cycleSellNetCents === 500 && xj2.availableShares === 200 && xj2.note === "券商口径", "000400 @25.85 without lots keeps its own cost, P&L, availability and note");
const xj3 = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 26.29, realizedPnlCents: -800, note: "手记" });
ok(xj3.lots.length === 3 && xj3.realizedPnlCents === -800 && xj3.note === "手记", "exact 300 @ 26.29 only gains the three verified lots; other fields stay");
const jtl2 = L.normalizeHoldingRecord({ code: "002081", name: "金螳螂", shares: 2000, cost: 4.47, realizedPnlCents: 999, lockedBuyShares: 500 });
ok(jtl2.cost === 4.47 && jtl2.realizedPnlCents === 999 && jtl2.availableShares === 1500, "002081 near-default record is not replaced by the built-in default");
const xjV = L.normalizeHoldingRecord({ code: "000400", name: "许继电气", shares: 300, cost: 26.29, pod: "VALUE_CRISIS" });
ok(xjV.pod === "VALUE_CRISIS" && xjV.lots.length === 3, "legacy upgrade respects an explicit pod");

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
  const FB = "https://lanshu-ashare-radar.alainakyol468.workers.dev/api/portfolio?account=a%20b";
  const loc = (href) => { const u = new URL(href); return { protocol: u.protocol, hostname: u.hostname, origin: u.origin }; };
  const eqArr = (x, y, m) => ok(JSON.stringify(x) === JSON.stringify(y), m + " — got " + JSON.stringify(x));
  eqArr(L.portfolioEndpoints(loc("http://127.0.0.1:8788/"), "a b"), ["http://127.0.0.1:8788/api/portfolio?account=a%20b"], "127.0.0.1 → same origin only");
  eqArr(L.portfolioEndpoints(loc("http://localhost:3000/x"), "a b"), ["http://localhost:3000/api/portfolio?account=a%20b"], "localhost → same origin only");
  eqArr(L.portfolioEndpoints(loc("http://[::1]:8788/"), "a b"), ["http://[::1]:8788/api/portfolio?account=a%20b"], "IPv6 loopback → same origin only");
  eqArr(L.portfolioEndpoints(loc("http://192.168.1.20:8788/"), "a b"), ["http://192.168.1.20:8788/api/portfolio?account=a%20b"], "LAN address → same origin only");
  // 只有三类公开域名会用到线上账本；其余任何 http(s) 主机一律只访问自己，防止本机/内网调试页写到线上
  ["http://0.0.0.0:8788/", "http://mybox:8788/", "http://lanshu-pc:8788/", "http://dev.localhost:8788/", "http://nas.lan/", "http://host.docker.internal:8788/", "http://[fe80::1]:8788/", "http://[fd00::2]:8788/", "http://100.64.1.2/", "http://169.254.10.1/", "https://lanshu.example.com/"].forEach((u) => {
    const l = loc(u);
    eqArr(L.portfolioEndpoints(l, "a b"), [l.origin + "/api/portfolio?account=a%20b"], u + " → same origin only");
  });
  eqArr(L.portfolioEndpoints(loc("https://lanshu-ashare-radar.alainakyol468.workers.dev/"), "a b"), [FB], "the Worker itself → itself, listed once");
  eqArr(L.portfolioEndpoints(loc("https://wavewatch-ashare-radar.pages.dev/"), "a b"), ["https://wavewatch-ashare-radar.pages.dev/api/portfolio?account=a%20b", FB], "Pages → same origin, then the Worker");
  eqArr(L.portfolioEndpoints(loc("https://dropnowofficial.github.io/lanshu-ashare-radar/"), "a b"), [FB], "github.io is static hosting → the Worker (unchanged)");
  eqArr(L.portfolioEndpoints({ protocol: "file:", hostname: "", origin: "null" }, "a b"), [FB], "file:// → the Worker (unchanged)");
  eqArr(L.portfolioEndpoints(null, "a b"), [FB], "no location → the Worker (unchanged)");

  // 写入口令只加在写请求上，没存口令就不加（不触发多余的跨域预检）
  const w = L.withWritePin({ method: "PUT", headers: { "Content-Type": "application/json" }, body: "{}" }, "pin-1");
  ok(w.headers["X-GuanChao-Pin"] === "pin-1" && w.headers["Content-Type"] === "application/json" && w.body === "{}", "PUT carries the PIN next to its other headers");
  ok(L.withWritePin({ method: "PUT", headers: {} }, "").headers["X-GuanChao-Pin"] === undefined, "no stored PIN → no header");
  ok(L.withWritePin({ method: "GET" }, "pin-1").headers === undefined, "reads never carry the PIN");
  ok(L.withWritePin(undefined, "pin-1") === undefined, "no init → untouched");
  // 口令只能是可打印 ASCII：全角数字先折成半角，中文等放不进请求头的直接判无效（否则 fetch 会抛 TypeError，被当成断网）
  ok(L.normalizePin("  ab-12 ") === "ab-12", "PIN trimmed");
  ok(L.normalizePin("１２３４") === "1234", "full-width digits folded to ASCII");
  ok(L.normalizePin("口令1234") === "" && L.normalizePin("a b") === "" && L.normalizePin(null) === "" && L.normalizePin("") === "", "non-ASCII / inner space / empty → invalid");
  ok(L.withWritePin({ method: "PUT", headers: {} }, "１２３４").headers["X-GuanChao-Pin"] === "1234", "header carries the normalised PIN");
  ok(L.withWritePin({ method: "PUT", headers: {} }, "口令").headers["X-GuanChao-Pin"] === undefined, "a PIN that cannot go in a header is never sent");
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
