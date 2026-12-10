#!/usr/bin/env node
"use strict";
/* PORTFOLIO_KV 无损回放：把一条「线上原样」的账本记录直接放进内存 KV 的 acct:<用户> 键，
 * 用仓库里的 worker.js 读出来、原样写回去、再读，逐字段比对；再验 412（baseRev / expectedRev 落后）和 409（空覆盖）。
 *
 * 默认回放合成账本（两本演示账本 + 一组 4.0 老格式）。要回放真实账本的本机副本（不进仓库）：
 *   GUANCHAO_PRIVATE_LEDGER=<文件1>,<文件2> node tests/unit_kv_replay.js
 * 输出只有条数和是否一致；出现差异时只打印字段路径（六位数字打码），绝不打印取值。 */
const fs = require("fs");
const path = require("path");
const demo = require("./fixtures/demo_ledger.js");
const ROOT = path.join(__dirname, "..");
let n = 0;
const fails = [];
const ok = (c, m) => {
  n++;
  if (!c) {
    fails.push(m);
    console.log("[FAIL] " + m);
  }
};
const mask = (s) => String(s).replace(/\d{6}/g, "######");
/* 服务器自己盖的章（版本号、时间戳）和应答外壳不算账本内容 */
const SERVER_OWNED = { rev: 1, updatedAt: 1, ok: 1, schemaVersion: 1, serverTime: 1, vaultLock: 1 };
function diff(orig, got, at, out, top) {
  if (out.length > 40) return out;
  if (orig === null || typeof orig !== "object") {
    const same = typeof orig === "number" && typeof got === "number" ? Math.abs(orig - got) < 1e-9 : orig === got;
    if (!same) out.push(at + (got === undefined ? " (missing)" : " (changed)"));
    return out;
  }
  if (Array.isArray(orig)) {
    if (!Array.isArray(got)) return (out.push(at + " (not a list any more)"), out);
    if (got.length !== orig.length) out.push(at + " (length " + orig.length + " → " + got.length + ")");
    orig.forEach((v, i) => diff(v, got[i], at + "[" + i + "]", out, false));
    return out;
  }
  if (got === null || typeof got !== "object") return (out.push(at + " (missing)"), out);
  Object.keys(orig).forEach((k) => {
    if (top && SERVER_OWNED[k]) return;
    diff(orig[k], got[k], at ? at + "." + k : k, out, false);
  });
  return out;
}
const lotCount = (rec) => (rec.holdings || []).reduce((a, h) => a + (h.lots || []).length, 0);

async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
function memKv() {
  const kv = new Map();
  return {
    map: kv,
    get: async (k) => (kv.has(k) ? kv.get(k) : null),
    put: async (k, v) => void kv.set(k, String(v)),
    delete: async (k) => void kv.delete(k),
    list: async (o) => ({ keys: Array.from(kv.keys()).filter((k) => !o || !o.prefix || k.startsWith(o.prefix)).map((name) => ({ name })), list_complete: true }),
  };
}

async function replay(worker, label, original) {
  const acct = original.account;
  const kv = memKv();
  const env = { PORTFOLIO_KV: kv };
  const raw = Object.assign({}, original);
  delete raw.ok;
  kv.map.set("acct:" + acct, JSON.stringify(raw));
  const call = async (method, body) => {
    const init = { method, headers: { "Content-Type": "application/json" } };
    if (body) init.body = JSON.stringify(body);
    const r = await worker.fetch(new Request("https://replay.test/api/portfolio?account=" + acct, init), env, { waitUntil: () => {} });
    let json = null;
    try {
      json = await r.json();
    } catch (e) {}
    return { status: r.status, json };
  };
  const tag = label + " (" + (original.holdings || []).length + " holdings, " + lotCount(original) + " lots)";

  const read = await call("GET");
  const d1 = diff(raw, read.json, "", [], true);
  ok(read.status === 200 && d1.length === 0, tag + ": read through the Worker returns every stored field unchanged" + (d1.length ? " — differs at " + mask(d1.slice(0, 6).join("; ")) : ""));
  ok(read.json && Number(read.json.rev) === Number(raw.rev), tag + ": rev is reported as stored");

  const back = Object.assign({}, read.json, { baseRev: read.json.rev });
  delete back.ok;
  const put = await call("PUT", back);
  ok(put.status === 200 && put.json && Number(put.json.rev) === Number(raw.rev) + 1, tag + ": writing the same record back with baseRev = rev is accepted and rev moves by exactly one (" + put.status + ")");
  const again = await call("GET");
  const d2 = diff(raw, again.json, "", [], true);
  ok(again.status === 200 && d2.length === 0, tag + ": after the round trip every stored field is still unchanged" + (d2.length ? " — differs at " + mask(d2.slice(0, 6).join("; ")) : ""));
  const stored = JSON.parse(kv.map.get("acct:" + acct));
  const d3 = diff(raw, stored, "", [], true);
  ok(d3.length === 0 && stored.account === acct, tag + ": the value sitting in KV after the round trip carries every original field" + (d3.length ? " — differs at " + mask(d3.slice(0, 6).join("; ")) : ""));

  const snapshot = kv.map.get("acct:" + acct);
  const stale = await call("PUT", Object.assign({}, back, { baseRev: raw.rev }));
  ok(stale.status === 412 && kv.map.get("acct:" + acct) === snapshot, tag + ": a write whose baseRev is one behind is refused with 412 and KV is untouched (" + stale.status + ")");
  const alias = Object.assign({}, back, { expectedRev: raw.rev });
  delete alias.baseRev;
  const staleAlias = await call("PUT", alias);
  ok(staleAlias.status === 412 && kv.map.get("acct:" + acct) === snapshot, tag + ": the older expectedRev spelling gets the same 412 (" + staleAlias.status + ")");
  if ((raw.holdings || []).length > 0) {
    const wipe = await call("PUT", Object.assign({}, back, { holdings: [], baseRev: Number(raw.rev) + 1 }));
    ok(wipe.status === 409 && kv.map.get("acct:" + acct) === snapshot, tag + ": an empty holdings list over a non-empty ledger is refused with 409 and KV is untouched (" + wipe.status + ")");
  }
  const other = acct === "family-elder" ? "lanshu-master" : "family-elder";
  ok(kv.map.get("acct:" + other) === undefined, tag + ": none of this touched the other user's key");
}

(async () => {
  const worker = await loadWorker();
  /* 两个创始用户键的 label 字段一直由 Worker 盖成固定名字（V10 起就是这样，显示名另由用户目录管），
   * 线上记录里存的本来就是这个固定名字；合成账本照线上的样子带上它。其他用户键的 label 必须原样保留。 */
  const FOUNDING = { "lanshu-master": "主理人实战账本", "family-elder": "外婆/家人关爱账本" };
  const asLive = (rec) => Object.assign({}, rec, FOUNDING[rec.account] ? { label: FOUNDING[rec.account] } : {});
  /* 线上记录里会出现、演示账本默认是 0 或没有的字段：已实现盈亏、周期卖出净额、硬止损、金字塔协议、合约编号 */
  const rich = (h, i) => Object.assign({}, h, { realizedPnlCents: 123400 + i, cycleSellNetCents: 5600 + i, cycleDivNetCents: 78 + i, hardStop: 9.87 + i, pyramid: { step: i + 1, plan: [0.3, 0.3, 0.4] }, contractId: "vc-demo-" + (i + 1), note: "演示备注 " + (i + 1) });
  const cases = [
    ["synthetic owner ledger", asLive(demo.masterRecord())],
    ["synthetic elder ledger", asLive(demo.elderRecord())],
    ["synthetic third user (own label; anchor, three-lot and lot-less holdings)", Object.assign({}, demo.masterRecord(), { account: "u-demo01", label: "演示第三位用户", holdings: demo.legacyPair().concat([Object.assign({}, demo.elderHoldings()[0], { lots: [] })]).map(rich), valueContracts: [{ id: "vc-demo-1", code: "600900", thesis: "演示用的价值合约", floorPrice: 25.5, tranches: [1, 2, 3] }], floorHoldings: [{ code: "600900", shares: 100, reason: "演示底仓" }] })],
  ];
  const priv = (process.env.GUANCHAO_PRIVATE_LEDGER || "").split(",").map((s) => s.trim()).filter(Boolean);
  priv.forEach((file, i) => cases.push(["private ledger " + (i + 1), JSON.parse(fs.readFileSync(file, "utf8"))]));
  for (const [label, rec] of cases) {
    if (!rec || !rec.account || !Array.isArray(rec.holdings)) {
      ok(false, label + ": not a ledger record");
      continue;
    }
    await replay(worker, label, rec);
  }
  ok(cases.length >= 3 && cases.some(([, r]) => lotCount(r) >= 3) && cases.some(([, r]) => lotCount(r) === 0 || r.holdings.some((h) => !(h.lots || []).length)), "the replay set covers multi-lot holdings and lot-less (anchor) holdings");
  if (fails.length) {
    console.log("[FAIL] unit_kv_replay: " + fails.length + " failure(s) of " + n);
    process.exit(1);
  }
  console.log("[PASS] unit_kv_replay: " + n + " assertions" + (priv.length ? " (" + priv.length + " private ledger file(s) replayed)" : ""));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
