#!/usr/bin/env node
"use strict";
/* 边缘 Worker · 批次三/四契约：账本无损迁移与防清空（红线 1）、盘后 EOD 管线（GC-09）、
 * 时效戳（GC-10）、板块资金流（GC-20）。上游全部 mock，不联网。 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("WORKER V10 ASSERTION FAILED: " + msg);
  passed++;
}
function eq(a, b, msg) {
  ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
function makeEnv() {
  const kv = new Map();
  return {
    kv,
    env: {
      PORTFOLIO_KV: {
        get: async (k) => (kv.has(k) ? kv.get(k) : null),
        put: async (k, v) => { kv.set(k, String(v)); },
        delete: async (k) => { kv.delete(k); }
      },
      ASSETS: { fetch: async () => new Response("ASSET", { status: 200 }) }
    }
  };
}
const J = (r) => r.json();
const req = (p, init) => new Request("https://edge.test" + p, init);
const post = (p, body) => req(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// v4.0 账本结构原样（无 pod 字段），持仓是合成演示样本
const demo = require("./fixtures/demo_ledger.js");
const noPod = (h) => {
  const c = Object.assign({}, h);
  delete c.pod;
  return c;
};
const LEGACY = {
  schemaVersion: "4.0.0", account: "lanshu-master", rev: 7, updatedAt: "2026-12-08T18:30:00.000Z", costBasis: "diluted",
  feeConfig: { commRate: 0.00025, waiveMin5: false },
  holdings: [
    noPod(demo.holding("000002", "万科A", null, [demo.lot("lot-a-1", "2026-12-05 14:50", "BUY", 1000, 520, 500)])),
    noPod(demo.holding("000333", "美的集团", null, [demo.lot("lot-b-1", "2026-12-08 09:42", "BUY", 100, 3120, 500), demo.lot("lot-b-2", "2026-12-08 10:38", "BUY", 100, 3150, 500), demo.lot("lot-b-3", "2026-12-08 14:22", "BUY", 100, 3180, 500)])),
  ],
  stars: ["300760", "000002", "000333"], elderMode: false
};

async function run() {
  const handler = await loadWorker();
  const origFetch = global.fetch;

  // ================= 1. 账本无损迁移（红线 1） =================
  {
    const { env, kv } = makeEnv();
    kv.set("acct:lanshu-master", JSON.stringify(LEGACY));
    const got = await J(await handler.fetch(req("/api/portfolio?account=lanshu-master"), env));
    eq(got.holdings.map((h) => h.pod), ["SWING", "SWING"], "legacy holdings read back as pod SWING");
    eq(got.holdings.map((h) => [h.code, h.shares, h.cost]), [["000002", 1000, 5.205], ["000333", 300, 31.55]], "shares and cost untouched by migration");
    eq(got.holdings[1].lots.map((l) => [l.shares, l.priceCents, l.feeCents]), [[100, 3120, 500], [100, 3150, 500], [100, 3180, 500]], "three split lots with ¥5 commissions intact");
    eq(got.holdings[0].lots[0].totalCents, 520500, "single opening lot intact");
    eq(got.rev, 7, "read does not bump rev");
    eq(JSON.parse(kv.get("acct:lanshu-master")), LEGACY, "GET never rewrites the stored record");

    // 回写：pod 保留，非法 pod 归 SWING，V10 扩展字段原样保存
    const body = JSON.parse(JSON.stringify(got));
    body.holdings[1].pod = "VALUE_CRISIS";
    body.holdings[1].hardStop = 25.37;
    body.holdings[1].pyramid = { tiers: [30, 35, 35], filled: 1 };
    body.holdings[0].pod = "whatever";
    body.accountProfile = { accountId: "lanshu-master", principalCents: 51000000, floorCents: 50000000 };
    body.valueContracts = [{ id: "c1", code: "000333", locked: true }];
    const saved = await J(await handler.fetch(post("/api/portfolio?account=lanshu-master", body), env));
    ok(saved.ok === true && saved.rev === 8, "save ok, rev bumped to 8");
    eq(saved.holdings.map((h) => h.pod), ["SWING", "VALUE_CRISIS"], "valid pod kept, invalid pod falls back to SWING");
    eq(saved.holdings[1].hardStop, 25.37, "per-holding hard stop kept");
    eq(saved.holdings[1].pyramid, { tiers: [30, 35, 35], filled: 1 }, "pyramid progress kept");
    eq(saved.accountProfile.floorCents, 50000000, "account profile kept");
    eq(saved.valueContracts, [{ id: "c1", code: "000333", locked: true }], "value contracts kept");
    eq(saved.holdings[1].lots.length, 3, "lots survive a save round-trip");
    eq(JSON.parse(kv.get("acct-prev:lanshu-master")), LEGACY, "previous record backed up under acct-prev:");

    // 防清空：空 holdings 覆盖已有持仓必须显式确认
    const before = kv.get("acct:lanshu-master");
    let resp = await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: [] }), env);
    let j = await J(resp);
    ok(resp.status === 409 && j.ok === false && j.error === "refuse_empty_overwrite" && j.existingHoldings === 2, "empty overwrite refused with 409");
    ok(kv.get("acct:lanshu-master") === before, "refused write leaves KV untouched");
    // 请求体缺 holdings 字段：视为只改其他字段，持仓原样保留
    j = await J(await handler.fetch(post("/api/portfolio?account=lanshu-master", { stars: ["600176"] }), env));
    ok(j.ok === true && j.holdings.length === 2 && j.holdings[1].pod === "VALUE_CRISIS", "body without holdings keeps existing holdings");
    eq(j.stars, ["600176"], "…while stars update");
    ok(j.accountProfile && j.valueContracts.length === 1, "…and V10 fields not in the body are carried forward");
    // 非数组 holdings 同样不清空
    resp = await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: "oops" }), env);
    ok(resp.status === 400 && (await J(resp)).error === "invalid_holdings", "non-array holdings rejected");
    // 显式确认才允许清空，且留有备份
    const prevBeforeWipe = kv.get("acct:lanshu-master");
    j = await J(await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: [], confirmEmpty: true }), env));
    ok(j.ok === true && j.holdings.length === 0, "confirmed empty overwrite allowed");
    ok(kv.get("acct-prev:lanshu-master") === prevBeforeWipe, "the wiped record is recoverable from acct-prev:");
    // 损坏的 JSON 不得被默认账本静默覆盖
    kv.set("acct:broken", "{not json");
    resp = await handler.fetch(req("/api/portfolio?account=broken"), env);
    j = await J(resp);
    ok(resp.status === 500 && j.ok === false && j.error === "stored_record_corrupt", "corrupt record surfaces an error instead of the default ledger");
    ok(kv.get("acct:broken") === "{not json", "corrupt record left in place for recovery");
  }
  {
    // 默认账本：任何账户首次读取都是空账本，不写 KV，不带任何内置持仓
    const { env, kv } = makeEnv();
    const m = await J(await handler.fetch(req("/api/portfolio?account=lanshu-master"), env));
    eq(m.holdings, [], "default master ledger is empty");
    eq(m.stars, [], "default master ledger has no starred stocks");
    const f = await J(await handler.fetch(req("/api/portfolio?account=family-elder"), env));
    eq(f.holdings, [], "default family ledger is empty");
    ok(f.account === "family-elder" && m.account === "lanshu-master" && f.rev === 0 && m.rev === 0, "defaults carry their own account and rev 0 (never saved)");
    ok(f.label === "外婆/家人关爱账本" && m.label === "主理人实战账本", "ledger labels");
    const n = await J(await handler.fetch(req("/api/portfolio?account=u-brandnew"), env));
    ok(Array.isArray(n.holdings) && n.holdings.length === 0 && n.label === "" && n.elderMode === false, "a brand-new user starts empty with no label");
    ok(!kv.has("acct:family-elder") && !kv.has("acct:lanshu-master") && !kv.has("acct:u-brandnew"), "reading a missing ledger never writes a seed to KV");
    ok(!/"code":"\d{6}"/.test(JSON.stringify([m, f, n])), "no default payload contains a stock code");
  }

  // ================= 2. 盘后 EOD 管线（GC-09） =================
  {
    const { env, kv } = makeEnv();
    kv.set("acct:lanshu-master", JSON.stringify(LEGACY));
    const calls = [];
    let day2 = false;
    let failSym = "";
    global.fetch = async (u) => {
      const s = String(u);
      calls.push(s);
      const m = s.match(/fqkline\/get\?param=([a-z]{2}\d{6}),day,,,(\d+),(\w*)/);
      if (!m) return new Response("{}", { status: 404 });
      const sym = m[1];
      if (sym === failSym) return new Response("upstream down", { status: 500 });
      const rows = [["2026-12-08", "10.00", "10.10", "10.20", "9.90", "1000"], ["2026-12-09", "10.10", "10.05", "10.15", "10.00", "900"]];
      if (day2) rows.push(["2026-12-10", "10.05", "10.30", "10.35", "10.02", "1200"]), (rows[1] = ["2026-12-09", "10.10", "10.06", "10.15", "10.00", "950"]);
      const key = m[3] ? m[3] + "day" : "day";
      return new Response(JSON.stringify({ data: { [sym]: { [key]: rows } } }), { status: 200 });
    };
    ok(typeof handler.scheduled === "function", "worker exports a scheduled handler");
    const waits = [];
    await handler.scheduled({ cron: "35 7 * * 1-5", scheduledTime: Date.parse("2026-12-09T07:35:00Z") }, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    const syms = calls.map((c) => (c.match(/param=([a-z]{2}\d{6})/) || [])[1]).filter(Boolean);
    for (const s of ["sh000001", "sz399001", "sz399006", "sh000300", "sz000002", "sz000333", "sh600176", "sh511990", "sh511880", "sz300760"]) ok(syms.includes(s), "EOD run fetches " + s);
    ok(calls.some((c) => /param=sh000001,day,,,\d+,$/.test(c)), "index fetched without adjustment");
    ok(calls.some((c) => /param=sh600176,day,,,\d+,qfq$/.test(c)), "stock fetched forward-adjusted");
    ok(syms.length <= 40, "one run stays within the per-invocation subrequest budget (" + syms.length + ")");
    const stored = JSON.parse(kv.get("eod:sh600176"));
    ok(stored.symbol === "sh600176" && stored.bars.length === 2 && stored.bars[1].c === 10.05 && stored.adj === "qfq", "600176 bars stored");
    ok(stored.asOf === "2026-12-09T07:35:00.000Z" && stored.lastBarDate === "2026-12-09", "stored record carries asOf and last bar date");
    const meta = JSON.parse(kv.get("eod:meta"));
    ok(meta.asOf === "2026-12-09T07:35:00.000Z" && meta.ok === syms.length && meta.failed.length === 0 && meta.cron === "35 7 * * 1-5", "run meta recorded");

    // 增量：新一根追加，同日期的以新值覆盖，旧数据不丢
    day2 = true;
    failSym = "sz000333";
    await handler.scheduled({ cron: "35 7 * * 1-5", scheduledTime: Date.parse("2026-12-10T07:35:00Z") }, env, { waitUntil: () => {} });
    const s2 = JSON.parse(kv.get("eod:sh600176"));
    eq(s2.bars.map((b) => b.d), ["2026-12-08", "2026-12-09", "2026-12-10"], "incremental merge keeps old bars and appends the new one");
    eq(s2.bars[1].c, 10.06, "same-date bar replaced by the newer fetch");
    const failedRec = JSON.parse(kv.get("eod:sz000333"));
    ok(failedRec.bars.length === 2 && failedRec.asOf === "2026-12-09T07:35:00.000Z", "a failed symbol keeps its previous bars and previous asOf");
    const meta2 = JSON.parse(kv.get("eod:meta"));
    ok(meta2.failed.length === 1 && meta2.failed[0].symbol === "sz000333", "failure recorded in run meta");
    failSym = "";

    // 读取接口
    calls.length = 0;
    let r = await handler.fetch(req("/api/eod?code=600176"), env);
    let j = await J(r);
    ok(j.ok === true && j.symbol === "sh600176" && j.source === "kv_eod" && j.bars.length === 3 && j.asOf === "2026-12-10T07:35:00.000Z", "/api/eod serves stored bars with asOf");
    ok(calls.length === 0, "…without touching upstream");
    // 任意代码按需现取并入库，之后的定时任务会带上它
    const realNowEod = Date.now;
    Date.now = () => Date.parse("2026-12-10T08:00:00Z"); // 收盘后取数，当天那根已定型
    j = await J(await handler.fetch(req("/api/eod?code=601012"), env));
    Date.now = realNowEod;
    ok(j.ok === true && j.symbol === "sh601012" && j.source === "on_demand" && j.bars.length === 3 && typeof j.asOf === "string", "unknown code fetched on demand");
    ok(kv.has("eod:sh601012"), "on-demand result stored");
    ok(JSON.parse(kv.get("eod:watch")).includes("sh601012"), "on-demand code joins the EOD watch list");
    // 裸 000001 在这里是平安银行（只有 /api/kline 保留旧兼容）
    j = await J(await handler.fetch(req("/api/eod?code=000001"), env));
    ok(j.symbol === "sz000001" && j.kind === "stock", "bare 000001 on /api/eod is the stock");
    j = await J(await handler.fetch(req("/api/eod?code=sh000001"), env));
    ok(j.symbol === "sh000001" && j.kind === "index" && j.adj === "none", "prefixed index served unadjusted");
    // 上游失败且无库存：明确失败，不造数据
    failSym = "sh603999";
    r = await handler.fetch(req("/api/eod?code=603999"), env);
    j = await J(r);
    ok(r.status === 502 && j.ok === false && Array.isArray(j.bars) && j.bars.length === 0, "no stored data + upstream failure → 502 with empty bars");
    ok(!kv.has("eod:sh603999"), "nothing stored for a failed fetch");
    r = await handler.fetch(req("/api/eod?code=abc"), env);
    ok(r.status === 400, "invalid code rejected");
    j = await J(await handler.fetch(req("/api/eod/status"), env));
    ok(j.ok === true && j.meta && j.meta.asOf === "2026-12-10T07:35:00.000Z" && Array.isArray(j.crons) && j.crons.length === 2, "/api/eod/status reports the last run and the two cron slots");
    eq(j.crons.map((c) => c.beijing), ["15:35", "05:15"], "cron slots are 15:35 and 05:15 Beijing time");
  }
  {
    // wrangler 配置里的 cron 与代码声明一致（UTC）
    const cfg = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
    ok(cfg.includes('"35 7 * * 1-5"') && cfg.includes('"15 21 * * *"'), "wrangler.jsonc declares both cron triggers in UTC");
  }

  // ================= 3. 板块资金流（GC-20） =================
  {
    const { env } = makeEnv();
    let mode = "ok";
    global.fetch = async (u) => {
      const s = String(u);
      if (!/eastmoney\.com/.test(s)) return new Response("{}", { status: 404 });
      if (mode === "down") return new Response("x", { status: 500 });
      if (/clist\/get/.test(s)) {
        return new Response(JSON.stringify({ data: { diff: [
          { f12: "BK1036", f14: "半导体", f3: 1.23, f62: 1234500000, f6: 98700000000, f8: 2.1 },
          { f12: "BK0475", f14: "银行", f3: -0.4, f62: -220000000, f6: 30000000000, f8: 0.3 },
          { f12: "BK9999", f14: "坏行", f3: "-", f62: "-", f6: "-", f8: "-" }
        ] } }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    let r = await handler.fetch(req("/api/boards"), env);
    let j = await J(r);
    ok(j.ok === true && j.source === "eastmoney_clist" && typeof j.asOf === "string", "/api/boards ok with source and asOf");
    eq(j.items[0], { code: "BK1036", name: "半导体", pct: 1.23, mainNetInflow: 1234500000, netInflow: 1234500000, amount: 98700000000, turnover: 2.1 }, "board row mapped");
    ok(j.items[2].pct === null && j.items[2].mainNetInflow === null && j.items[2].amount === null, "missing upstream fields become null, not zero");
    // 拥挤度原料：板块成交额占两市成交额的逐日比例
    const prevFetch = global.fetch;
    global.fetch = async (u) => {
      const s2 = String(u);
      const m = s2.match(/secid=([\d.A-Z]+)/);
      if (!/push2his\.eastmoney\.com/.test(s2) || !m) return new Response("{}", { status: 404 });
      if (mode === "down") return new Response("x", { status: 500 });
      const k = m[1] === "90.BK1036" ? ["2026-12-01,10", "2026-12-02,20", "2026-12-03,30", "2026-12-05,99"] : ["2026-12-01," + (m[1] === "1.000001" ? 60 : 40), "2026-12-02," + (m[1] === "1.000001" ? 60 : 40), "2026-12-03," + (m[1] === "1.000001" ? 60 : 40)];
      return new Response(JSON.stringify({ data: { klines: k } }), { status: 200 });
    };
    r = await handler.fetch(req("/api/boards/crowding?code=BK1036"), env);
    j = await J(r);
    ok(j.ok === true && j.lastDate === "2026-12-03" && Math.abs(j.shareToday - 0.3) < 1e-9, "crowding share uses only dates present in all three series");
    eq(j.shareHistory.map((x) => +x.toFixed(2)), [0.1, 0.2], "history excludes today");
    ok((await handler.fetch(req("/api/boards/crowding?code=600176"), env)).status === 400, "crowding rejects non-board codes");
    mode = "down";
    r = await handler.fetch(req("/api/boards/crowding?code=BK1036"), env);
    j = await J(r);
    ok(r.status === 404 && j.ok === false && j.error === "no_proxy_for_board" && typeof j.upstream === "string" && j.upstream && j.shareToday === null && j.shareHistory.length === 0, "Eastmoney fails and the board has no ETF proxy → 404 no_proxy_for_board with the upstream error alongside, nulls (got " + r.status + " " + j.error + ")");
    global.fetch = prevFetch;
    r = await handler.fetch(req("/api/boards"), makeEnv().env);
    j = await J(r);
    ok(r.status === 502 && j.ok === false && j.items.length === 0, "upstream failure with no saved snapshot → 502, empty list");
  }

  // ================= 4. health =================
  {
    const { env } = makeEnv();
    const h = await J(await handler.fetch(req("/api/health"), env));
    for (const e of ["/api/eod", "/api/eod/status", "/api/boards", "/api/boards/crowding"]) ok(h.endpoints.includes(e), "health lists " + e);
    ok(h.podSchema === "SWING|VALUE_CRISIS", "health reports pod schema");
  }
  // 评审补充：旧键兜底、全无效持仓、超限扩展字段都不能毁掉已存数据
  {
    const handler = await loadWorker();
    const legacy = { schemaVersion: "4.0.0", account: "old-acct", rev: 3, holdings: [{ code: "000002", name: "万科A", shares: 1000, cost: 5.2, lots: [] }], stars: [] };
    const a = makeEnv();
    a.kv.set("portfolio:old-acct", JSON.stringify(legacy));
    const r1 = await handler.fetch(post("/api/portfolio?account=old-acct", { holdings: [] }), a.env);
    ok(r1.status === 409, "empty POST against a legacy-key record is refused");
    const r2 = await J(await handler.fetch(post("/api/portfolio?account=old-acct", { stars: ["600519"] }), a.env));
    ok(r2.ok && r2.holdings.length === 1 && r2.holdings[0].shares === 1000 && r2.rev === 4, "legacy-key holdings carried forward on partial POST");
    const b = makeEnv();
    b.kv.set("acct:lanshu-master", JSON.stringify(Object.assign({}, legacy, { account: "lanshu-master", accountProfile: { accountId: "lanshu-master", principalCents: 51000000 }, valueContracts: [{ id: "c1" }] })));
    const r3 = await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: [{}, { code: "xx" }] }), b.env);
    ok(r3.status === 409, "all-invalid holdings cannot clear stored holdings");
    const r4 = await handler.fetch(post("/api/portfolio?account=lanshu-master", { valueContracts: [{ id: "big", blob: "x".repeat(70000) }] }), b.env);
    const j4 = await J(r4);
    ok(r4.status === 413 && j4.error === "extras_too_large", "oversize valueContracts rejected, not silently emptied");
    const r5 = await J(await handler.fetch(post("/api/portfolio?account=lanshu-master", { accountProfile: null }), b.env));
    ok(r5.ok && r5.accountProfile && r5.accountProfile.principalCents === 51000000 && r5.valueContracts.length === 1, "null accountProfile keeps the stored profile");
  }
  // ================= 6. 板块上游换源与真实兜底 =================
  {
    const handler = await loadWorker();
    const a = makeEnv();
    let emDown = true, sinaDown = false;
    global.fetch = async (u) => {
      const s = String(u);
      if (/eastmoney\.com/.test(s)) return emDown ? new Response("blocked", { status: 502 }) : new Response("{}", { status: 404 });
      if (/MoneyFlow\.ssl_bkzj_bk/.test(s)) {
        if (sinaDown) return new Response("x", { status: 503 });
        return new Response('[{category:"hangye_ZA01",name:"农业",avg_price:"9.1",avg_changeratio:"0.0123",turnover:"1234500000",netamount:"-56700000"},{category:"hangye_ZB01",name:"怪行",avg_changeratio:"12.3",turnover:"-",netamount:""}]', { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    let r = await handler.fetch(req("/api/boards"), a.env);
    let j = await J(r);
    ok(r.status === 200 && j.ok === true && j.source === "sina_moneyflow" && typeof j.flowLabel === "string" && j.flowLabel.length > 0, "eastmoney refused at the edge → sina money flow");
    ok(j.items[0].name === "农业" && Math.abs(j.items[0].pct - 1.23) < 1e-9 && j.items[0].netInflow === -56700000 && j.items[0].mainNetInflow === null && j.items[0].amount === null, "sina row mapped (fraction → %, net inflow kept apart from main-force inflow)");
    ok(j.items[1].pct === null && j.items[1].netInflow === null && j.items[1].amount === null, "implausible or blank sina fields become null");
    ok(Array.isArray(j.tried) && j.tried.some((t) => /eastmoney/.test(t)), "response names the upstreams that failed");
    const firstAsOf = j.asOf;
    sinaDown = true;
    r = await handler.fetch(req("/api/boards"), a.env);
    j = await J(r);
    ok(r.status === 200 && j.ok === true && j.stale === true && j.asOf === firstAsOf && j.items[0].name === "农业", "all upstreams down → last real snapshot from KV, marked stale with its original asOf");
    r = await handler.fetch(req("/api/boards?kind=concept"), a.env);
    ok(r.status === 502, "a snapshot of one board kind is never served for another");
  }

  // ================= 7. 多设备版本冲突（防旧标签页覆盖新成交） =================
  {
    const handler = await loadWorker();
    const a = makeEnv();
    a.kv.set("acct:lanshu-master", JSON.stringify(Object.assign({}, LEGACY, { rev: 5 })));
    const r1 = await J(await handler.fetch(post("/api/portfolio?account=lanshu-master", { stars: ["600519"], baseRev: 5 }), a.env));
    ok(r1.ok === true && r1.rev === 6, "save on the current rev succeeds and bumps rev");
    const r2 = await handler.fetch(post("/api/portfolio?account=lanshu-master", { holdings: [{ code: "000002", name: "万科A", shares: 100, cost: 5.1 }], baseRev: 5 }), a.env);
    const j2 = await J(r2);
    ok(r2.status === 412 && j2.error === "rev_conflict" && j2.currentRev === 6, "stale tab (baseRev 5 < 6) is refused with 412");
    ok(JSON.parse(a.kv.get("acct:lanshu-master")).holdings.find((h) => h.code === "000002").shares === 1000, "refused save leaves the stored holdings untouched");
    const r3 = await J(await handler.fetch(post("/api/portfolio?account=lanshu-master", { stars: ["600519", "000002"] }), a.env));
    ok(r3.ok === true && r3.rev === 7, "clients that send no baseRev still save (old builds)");
  }

  // ================= 8. 未收盘的当日 K 线不进归档 =================
  {
    const handler = await loadWorker();
    const a = makeEnv();
    const realNow = Date.now;
    global.fetch = async (u) => {
      const m = String(u).match(/fqkline\/get\?param=([a-z]{2}\d{6}),day,,,(\d+),(\w*)/);
      if (!m) return new Response("{}", { status: 404 });
      const rows = [["2026-12-04", "10.00", "10.10", "10.20", "9.90", "1000"], ["2026-12-07", "10.10", "10.05", "10.15", "10.00", "900"], ["2026-12-08", "10.05", "10.40", "10.45", "10.02", "300"]];
      return new Response(JSON.stringify({ data: { [m[1]]: { [m[3] ? m[3] + "day" : "day"]: rows } } }), { status: 200 });
    };
    Date.now = () => Date.parse("2026-12-08T03:00:00Z"); // 北京时间周二 11:00，盘中
    let j = await J(await handler.fetch(req("/api/eod?code=600176"), a.env));
    Date.now = realNow;
    ok(j.ok === true && j.lastBarDate === "2026-12-07" && j.bars[j.bars.length - 1].d === "2026-12-07" && j.pendingToday === true, "intraday on-demand fetch leaves today's unfinished bar out");
    const stored = JSON.parse(a.kv.get("eod:sh600176"));
    ok(stored.lastBarDate === "2026-12-07" && !stored.bars.some((b) => b.d === "2026-12-08"), "the unfinished bar never reaches the KV archive");
    // 旧版本已经存进去的盘中半根：读的时候按它的 asOf 识别并剔除
    a.kv.set("eod:sh600519", JSON.stringify({ symbol: "sh600519", kind: "stock", adj: "qfq", asOf: "2026-12-08T03:00:00.000Z", lastBarDate: "2026-12-08", bars: [{ d: "2026-12-07", o: 1, c: 1, h: 1, l: 1, v: 1 }, { d: "2026-12-08", o: 1, c: 2, h: 2, l: 1, v: 1 }] }));
    j = await J(await handler.fetch(req("/api/eod?code=600519"), a.env));
    ok(j.ok === true && j.source === "kv_eod" && j.lastBarDate === "2026-12-07" && j.bars.length === 1, "a partial bar saved by an older build is dropped on read");
    // 收盘后（15:35 定时任务）当天那根照常归档
    const b = makeEnv();
    await handler.scheduled({ cron: "35 7 * * 1-5", scheduledTime: Date.parse("2026-12-08T07:35:00Z") }, b.env, { waitUntil: () => {} });
    const after = b.kv.get("eod:sh600176");
    ok(after && JSON.parse(after).lastBarDate === "2026-12-08", "after-close cron archives today's settled bar");
  }
  // ---------- 9) 拥挤度的 ETF 代理口径：东方财富在边缘被拒时，用腾讯日线的行业 ETF 成交量占两市比例 ----------
  {
    const env = makeEnv().env;
    let tencent = "ok";
    let etfName = "半导体ETF";
    const rows = (vs) => vs.map((v, i) => ["2026-12-0" + (i + 1), "1", "1", "1", "1", String(v)]);
    // 行情里各只 ETF 的简称（qt[1]）。代理表里的「期望关键词」要能在这里对上。
    const ETF_NAMES = { sz159732: "消费电子ETF", sz159605: "中概互联ETF", sz159852: "软件ETF", sh512720: "计算机ETF", sh515880: "通信ETF", sz159886: "机械ETF", sz159870: "化工ETF", sh516160: "新能源ETF", sh515790: "光伏ETF", sz159611: "电力ETF", sh515030: "新能源车ETF", sh512400: "有色金属ETF", sh515210: "钢铁ETF", sh516970: "基建50ETF", sz159745: "建材ETF", sh512200: "房地产ETF", sh516670: "畜牧养殖ETF", sz159766: "旅游ETF", sh512880: "证券ETF", sh512010: "医药ETF", sh512690: "酒ETF", sh512800: "银行ETF", sh510880: "红利ETF", sh512660: "军工ETF", sh515220: "煤炭ETF" };
    const calls = []; // 每一次打到腾讯日线的请求：{ sym, headers }
    const hits = (sym) => calls.filter((c) => c.sym === sym).length;
    // 腾讯日线在 worker 里有几分钟的短缓存；换场景前把时钟拨过去，等于缓存已过期
    const realNow = Date.now;
    let skew = 0;
    Date.now = () => realNow() + skew;
    const tick = () => { skew += 3600 * 1000; };
    global.fetch = async (u, init) => {
      const s2 = String(u);
      if (/eastmoney\.com/.test(s2)) return new Response("x", { status: 520 });
      const m = s2.match(/fqkline\/get\?param=([a-z]{2}\d{6}),day,,,(\d+),/);
      if (!/web\.ifzq\.gtimg\.cn/.test(s2) || !m) return new Response("{}", { status: 404 });
      const sym = m[1];
      calls.push({ sym, headers: new Headers((init && init.headers) || {}) });
      await new Promise((res) => setTimeout(res, 15)); // 上游有往返时间：并发的请求会在这段时间里撞在一起
      if (tencent === "down") return new Response("x", { status: 500 });
      const vs = sym === "sh512480" || ETF_NAMES[sym] ? [10, 20, 30, 45] : sym === "sh000001" ? [60, 60, 60, 60] : sym === "sz399001" ? [40, 40, 40, 30] : null;
      if (!vs) return new Response(JSON.stringify({ code: 0, data: {} }), { status: 200 });
      const node = { day: rows(vs) };
      if (sym === "sh512480") { node.qt = {}; node.qt[sym] = ["1", etfName, "512480"]; }
      else if (ETF_NAMES[sym]) { node.qt = {}; node.qt[sym] = ["1", ETF_NAMES[sym], sym.slice(2)]; }
      // 指数多给一天，验证只取三条序列共有的日期
      if (sym === "sh000001") node.day.push(["2026-12-05", "1", "1", "1", "1", "999"]);
      const data = {}; data[sym] = node;
      return new Response(JSON.stringify({ code: 0, data }), { status: 200 });
    };
    let r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("半导体")), env);
    let j = await J(r);
    ok(r.status === 200 && j.ok === true && j.mode === "etf_proxy" && j.source === "tencent_fqkline" && j.basis === "volume", "ETF proxy path answers with its own mode, source and basis");
    eq(j.proxy, { symbol: "sh512480", name: "半导体ETF", nameVerified: true }, "proxy ETF is named and its name was checked against the quote");
    ok(j.lastDate === "2026-12-04" && Math.abs(j.shareToday - 0.5) < 1e-9, "today's share = ETF volume / (SH + SZ volume) on the last common date");
    eq(j.shareHistory.map((x) => +x.toFixed(2)), [0.1, 0.2, 0.3], "history excludes today");
    ok(typeof j.note === "string" && /ETF/.test(j.note) && /代理/.test(j.note), "response says plainly that this is an ETF proxy, not the board's own turnover");
    r = await handler.fetch(req("/api/boards/crowding?code=new_bdt&name=" + encodeURIComponent("半导体及元件")), env);
    ok((await J(r)).proxy.symbol === "sh512480", "board names are matched by keyword; a non-BK code is fine when a name is given");
    r = await handler.fetch(req("/api/boards/crowding?code=BK1036&name=" + encodeURIComponent("半导体")), env);
    j = await J(r);
    ok(j.ok === true && j.mode === "etf_proxy", "BK code: Eastmoney refused → falls back to the ETF proxy when the board name maps to one");
    r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("酒店餐饮")), env);
    j = await J(r);
    ok(r.status === 200 && j.proxy.symbol === "sz159766", "a hotel board goes to the tourism ETF, never to the liquor ETF (酒店 is not 酒); got " + r.status + " " + (j.proxy && j.proxy.symbol));
    r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("家电行业")), env);
    j = await J(r);
    ok(r.status === 404 && j.ok === false && j.error === "no_proxy_for_board" && j.shareToday === null, "unmapped boards get 404 and nulls");
    // 每一次打腾讯日线都带浏览器 UA 和 gu.qq.com 的 Referer
    ok(calls.length > 0 && calls.every((c) => /Mozilla\/5\.0/.test(c.headers.get("user-agent") || "") && c.headers.get("referer") === "https://gu.qq.com/"), "every Tencent kline request carries a browser User-Agent and Referer https://gu.qq.com/");
    // 线上根因 (b)：东财 push2his 在边缘恒 520，没有代理的板块被报成 502「取数失败」。没有代理就是 404，并把上游错误另放一栏
    r = await handler.fetch(req("/api/boards/crowding?code=BK1201&name=" + encodeURIComponent("电子")), env);
    j = await J(r);
    ok(r.status === 404 && j.error === "no_proxy_for_board" && j.code === "BK1201" && j.shareToday === null, "BK board without a proxy while Eastmoney 520s → 404 no_proxy_for_board, not a generic 502 (got " + r.status + " " + j.error + ")");
    ok(j.upstream === "upstream_http_520", "…and the Eastmoney failure is still reported, in its own field (got " + j.upstream + ")");
    // 线上根因 (c)：新浪行业名和东财主流题材要能找到代理。右边的代码是 2026-12-10 逐只在腾讯日线上核过简称的 ETF
    const MAP = {
      电子信息: "sz159732", 电子器件: "sh512480", 机械行业: "sz159886", 生物制药: "sh512010", 农林牧渔: "sh516670", 酒店旅游: "sz159766",
      互联网服务: "sz159605", 消费电子: "sz159732", 塑料制品: "sz159870", 通信设备: "sh515880", 软件开发: "sz159852", 计算机设备: "sh512720", 电力行业: "sz159611", 汽车零部件: "sh515030", 有色金属: "sh512400",
      文化传媒: "sz159605", IT服务: "sz159852", 人工智能: "sh512720", 光模块: "sh515880", 工程机械: "sz159886", 专用设备: "sz159886", 通用设备: "sz159886", 化学制品: "sz159870", 化纤行业: "sz159870", 橡胶制品: "sz159870",
      锂电池: "sh516160", 风电设备: "sh516160", 光伏设备: "sh515790", 电网设备: "sz159611", 公用事业: "sz159611", 汽配: "sh515030", 贵金属: "sh512400", 小金属: "sh512400", 钢铁行业: "sh515210",
      工程建设: "sh516970", 建筑装饰: "sh516970", 水泥建材: "sz159745", 装修建材: "sz159745", 房地产开发: "sh512200", 养殖业: "sh516670", 农业种植: "sh516670", 旅游及景区: "sz159766", 航空机场: "sz159766", 商业百货: "sz159766",
      光学光电子: "sz159732", 元件: "sz159732", 集成电路封测: "sh512480", 电信运营商: "sh515880",
      证券Ⅱ: "sh512880", 化学制药: "sh512010", 酿酒行业: "sh512690", 国有大型银行Ⅲ: "sh512800", 红利指数: "sh510880", 航天航空: "sh512660", 航空装备Ⅱ: "sh512660", 煤炭行业: "sh515220",
      // 名字里同时含两类关键词的：取更具体的那一类
      新能源汽车: "sh515030", 新能源车: "sh515030", 建筑材料: "sz159745", 电力设备: "sh516160",
    };
    for (const name of Object.keys(MAP)) {
      r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent(name)), env);
      j = await J(r);
      ok(r.status === 200 && j.ok === true && j.proxy && j.proxy.symbol === MAP[name] && j.proxy.nameVerified === true, name + " → " + MAP[name] + " (got " + r.status + " " + ((j.proxy && j.proxy.symbol) || j.error) + ")");
    }
    for (const name of ["电子", "家用电器", "美容护理", "酒"]) {
      r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent(name)), env);
      j = await J(r);
      ok(r.status === 404 && j.error === "no_proxy_for_board", name + " has no verified proxy → 404 (got " + r.status + " " + ((j.proxy && j.proxy.symbol) || j.error) + ")");
    }
    // 线上根因 (a)：五张卡片同时挂载 = 五个并发请求，两市指数日线只应各取一次
    tick();
    calls.length = 0;
    const five = ["电子信息", "机械行业", "酿酒行业", "生物制药", "农林牧渔"];
    const rs = await Promise.all(five.map((nm) => handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent(nm)), env).then(J)));
    ok(rs.every((x) => x.ok === true && x.mode === "etf_proxy"), "five boards requested at once all answer");
    ok(hits("sh000001") === 1 && hits("sz399001") === 1, "five concurrent requests fetch each index series once, not five times (sh000001 ×" + hits("sh000001") + ", sz399001 ×" + hits("sz399001") + ")");
    ok(new Set(rs.map((x) => x.proxy.symbol)).size === 5 && calls.length === 7, "…and one request per distinct ETF (" + calls.length + " upstream calls in total)");
    await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("酿酒行业")), env);
    ok(calls.length === 7, "a repeat within the cache window costs no upstream call");
    tick();
    await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("酿酒行业")), env);
    ok(calls.length === 10 && hits("sh000001") === 2, "after the cache window the three series are fetched again (" + calls.length + ")");
    tick();
    etfName = "某某债券ETF";
    r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("半导体")), env);
    j = await J(r);
    ok(r.status === 502 && j.ok === false && j.error === "proxy_name_mismatch" && j.shareToday === null && j.shareHistory.length === 0, "quote name does not match the expected ETF → refuse instead of serving a mislabeled series");
    // 行情里没带简称：没法确认这只 ETF 就是想要的那只，同样不出数
    tick();
    etfName = "";
    r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("半导体")), env);
    j = await J(r);
    ok(r.status === 502 && j.ok === false && j.error === "proxy_name_unverified" && j.shareToday === null, "no name in the quote → refuse (got " + r.status + " " + j.error + ")");
    // 「食品饮料」不等于白酒：不拿酒 ETF 去代表
    r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("食品饮料")), env);
    j = await J(r);
    ok(r.status === 404 && j.error === "no_proxy_for_board", "食品饮料 has no proxy (got " + r.status + ")");
    etfName = "半导体ETF";
    tick();
    tencent = "down";
    r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("半导体")), env);
    j = await J(r);
    ok(r.status === 502 && j.ok === false && j.shareToday === null && j.shareHistory.length === 0, "Tencent down → 502 with nulls, nothing made up");
    // 失败不进缓存：上游恢复后的下一次请求立刻拿到数
    tencent = "ok";
    r = await handler.fetch(req("/api/boards/crowding?name=" + encodeURIComponent("半导体")), env);
    ok(r.status === 200 && (await J(r)).ok === true, "a failed fetch is not cached: the next request after recovery succeeds");
    r = await handler.fetch(req("/api/boards/crowding"), env);
    j = await J(r);
    ok(r.status === 200 && j.ok === true && j.mode === "summary" && Array.isArray(j.proxies), "neither code nor name → 200 structured summary");
    Date.now = realNow;
  }
  // ---------- 10) 口令锁：设置了 ADMIN_PIN 才生效；V10.1 起读和写一起锁 ----------
  {
    const open = makeEnv();
    let h = await J(await handler.fetch(req("/api/health"), open.env));
    ok(h.writeLock === false, "no ADMIN_PIN → health reports the write lock as off");
    const locked = makeEnv();
    locked.env.ADMIN_PIN = "tide-7391-pin";
    h = await J(await handler.fetch(req("/api/health"), locked.env));
    ok(h.writeLock === true && JSON.stringify(h).indexOf("tide-7391-pin") < 0, "ADMIN_PIN set → health says locked and never echoes the PIN");
    const body = { holdings: [{ code: "600176", name: "中国巨石", shares: 100, cost: 12.3 }], confirmEmpty: false };
    const withPin = (pin, method) => req("/api/portfolio?account=pin-test", { method: method || "POST", headers: Object.assign({ "content-type": "application/json" }, pin == null ? {} : { "X-GuanChao-Pin": pin }), body: JSON.stringify(body) });
    let r = await handler.fetch(withPin(null), locked.env);
    let j = await J(r);
    ok(r.status === 401 && j.ok === false && j.error === "pin_required", "locked: POST without the header → 401 pin_required");
    r = await handler.fetch(withPin("wrong"), locked.env);
    ok(r.status === 401 && (await J(r)).error === "pin_invalid", "locked: wrong PIN → 401 pin_invalid");
    r = await handler.fetch(withPin("tide-7391-pin1"), locked.env);
    ok(r.status === 401, "locked: a longer string that starts with the PIN is still wrong");
    r = await handler.fetch(withPin("wrong", "PUT"), locked.env);
    ok(r.status === 401, "locked: PUT is guarded too");
    ok(!locked.kv.has("acct:pin-test"), "rejected writes leave KV untouched");
    r = await handler.fetch(req("/api/portfolio?account=lanshu-master"), locked.env);
    j = await J(r);
    ok(r.status === 401 && j.error === "pin_required" && j.holdings === undefined, "locked: reading without a PIN is refused and returns no holdings");
    r = await handler.fetch(req("/api/portfolio?account=lanshu-master", { headers: { "X-GuanChao-Pin": "tide-7391-pin" } }), locked.env);
    j = await J(r);
    ok(r.status === 200 && Array.isArray(j.holdings), "locked: reading with the correct PIN works");
    ok(h.vaultLock === true, "health reports the read+write vault lock");
    r = await handler.fetch(withPin("tide-7391-pin"), locked.env);
    j = await J(r);
    ok(r.status === 200 && j.ok !== false && JSON.parse(locked.kv.get("acct:pin-test")).holdings.length === 1, "locked: correct PIN → saved");
    r = await handler.fetch(req("/api/portfolio?account=pin-test", { method: "OPTIONS" }), locked.env);
    ok(/X-GuanChao-Pin/i.test(r.headers.get("Access-Control-Allow-Headers") || ""), "CORS preflight allows the PIN header (the backup domain is cross-origin)");
    r = await handler.fetch(withPin(null), open.env);
    ok(r.status === 200, "unlocked deployments keep accepting writes without a PIN");
  }
  global.fetch = origFetch;
  console.log(`=== WORKER V10 SUITE PASSED: ${passed} assertions ===`);
}
run().catch((e) => {
  console.error(e.stack || e);
  process.exit(1);
});
