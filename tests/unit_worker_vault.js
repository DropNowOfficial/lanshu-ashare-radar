#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const DEMO = require("./fixtures/demo_ledger.js");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("WORKER VAULT ASSERTION FAILED: " + msg);
  passed++;
}
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, "_worker.js"));
  return (await import("data:text/javascript;base64," + src.toString("base64"))).default;
}
function makeEnv(extra) {
  const kv = new Map();
  const writes = [];
  const store = {
    get: async (k) => (kv.has(k) ? kv.get(k) : null),
    put: async (k, v) => {
      writes.push(k);
      kv.set(k, String(v));
    },
    delete: async (k) => {
      kv.delete(k);
    },
    list: async (o) => ({ keys: Array.from(kv.keys()).filter((k) => k.startsWith((o && o.prefix) || "")).map((name) => ({ name })), list_complete: true }),
  };
  return { kv, writes, env: Object.assign({ PORTFOLIO_KV: store, ASSETS: { fetch: async () => new Response("asset", { status: 200 }) } }, extra || {}) };
}
const J = (r) => r.json();
const req = (p, init) => new Request("https://edge.test" + p, init);
const send = (method, p, body, pin) =>
  req(p, { method, headers: Object.assign({ "content-type": "application/json" }, pin ? { "X-GuanChao-Pin": pin } : {}), body: body === undefined ? undefined : JSON.stringify(body) });

(async () => {
  const handler = await loadWorker();

  {
    const { kv, env } = makeEnv();
    const names = ["lanshu-master", "family-elder", "u-anyone", "brand_new-01"];
    ok(names.length === 4, "four accounts probed");
    for (const a of names) {
      const r = await handler.fetch(req("/api/portfolio?account=" + a), env);
      const j = await J(r);
      ok(r.status === 200 && Array.isArray(j.holdings) && j.holdings.length === 0, a + " starts with no holdings");
      ok(Array.isArray(j.stars) && j.stars.length === 0, a + " starts with no stars");
      ok(j.account === a && j.rev === 0 && j.schemaVersion === "4.1.0", a + " keeps the record envelope at rev 0 (never saved)");
      ok(!kv.has("acct:" + a), a + " is not written to KV by a read");
    }
    const r = await handler.fetch(req("/api/portfolio?account=__registry"), env);
    ok(r.status === 400 && (await J(r)).error === "reserved_account", "the registry key cannot be read as a ledger");
    const w = await handler.fetch(send("POST", "/api/portfolio?account=__registry", { holdings: [] }), env);
    ok(w.status === 400 && (await J(w)).error === "reserved_account", "the registry key cannot be written as a ledger");
  }

  {
    const { kv, writes, env } = makeEnv();
    const master = JSON.stringify(DEMO.masterRecord());
    const elder = JSON.stringify(DEMO.elderRecord());
    kv.set("acct:lanshu-master", master);
    kv.set("acct:family-elder", elder);
    kv.set("acct-prev:lanshu-master", "{}");
    kv.set("eod:meta", "{}");
    let r = await handler.fetch(req("/api/users"), env);
    let j = await J(r);
    ok(r.status === 200 && j.ok === true && j.vaultLock === false, "users endpoint answers");
    ok(Array.isArray(j.users) && j.users.length === 2, "exactly the two existing ledgers are recognised");
    const m = j.users.find((u) => u.key === "lanshu-master");
    const e = j.users.find((u) => u.key === "family-elder");
    ok(m && m.label === DEMO.masterRecord().label && m.elderMode === false && m.capitalYuan === 300000 && m.star688 === false, "master profile is read from its own record");
    ok(e && e.label === DEMO.elderRecord().label && e.elderMode === true && e.star688 === true && e.capitalYuan === null, "elder profile is inferred without inventing a capital figure");
    ok(kv.get("acct:lanshu-master") === master && kv.get("acct:family-elder") === elder, "recognition leaves both ledgers byte-identical");
    ok(writes.length === 1 && writes[0] === "acct:__registry", "only the registry key is written");
    const rev0 = j.rev;

    r = await handler.fetch(send("POST", "/api/users", { op: "create", label: "策略二号", capitalYuan: 80000, star688: true, elderMode: false, baseRev: rev0 }), env);
    j = await J(r);
    ok(r.status === 200 && j.ok === true && j.users.length === 3 && j.rev === rev0 + 1, "create adds a user and bumps the registry rev");
    const created = j.users.find((u) => u.label === "策略二号");
    ok(created && /^u-[a-z0-9]{6,20}$/.test(created.key) && created.capitalYuan === 80000 && created.star688 === true, "created user gets a generated key and its profile");
    ok(j.created === created.key, "create reports the new key");
    ok(!kv.has("acct:" + created.key), "create does not write a ledger");

    r = await handler.fetch(send("POST", "/api/users", { op: "update", key: "family-elder", label: "外婆", capitalYuan: 120000, baseRev: j.rev }), env);
    j = await J(r);
    const e2 = j.users.find((u) => u.key === "family-elder");
    ok(r.status === 200 && e2.label === "外婆" && e2.capitalYuan === 120000 && e2.elderMode === true && e2.star688 === true, "update changes only the fields it names");
    ok(kv.get("acct:family-elder") === elder, "renaming a user never touches its ledger");

    r = await handler.fetch(send("POST", "/api/users", { op: "update", key: "lanshu-master", label: "x", baseRev: rev0 }), env);
    j = await J(r);
    ok(r.status === 412 && j.error === "rev_conflict" && j.currentRev === rev0 + 2, "a stale registry rev is refused");
    ok(JSON.parse(kv.get("acct:__registry")).users.find((u) => u.key === "lanshu-master").label === DEMO.masterRecord().label, "a refused update writes nothing");

    // 收起 / 放回：只改用户目录里的标记，账本一个字节都不动
    {
      const before = JSON.parse(kv.get("acct:__registry"));
      r = await handler.fetch(send("POST", "/api/users", { op: "update", key: "family-elder", archived: true, baseRev: before.rev }), env);
      j = await J(r);
      const hid = j.users.find((u) => u.key === "family-elder");
      ok(r.status === 200 && hid.archived === true && hid.label === "外婆" && hid.capitalYuan === 120000, "archiving a user only sets the flag; its profile stays");
      ok(kv.get("acct:family-elder") === elder, "archiving a user leaves its ledger byte-for-byte intact");
      r = await handler.fetch(new Request("https://edge.test/api/portfolio?account=family-elder"), env);
      ok(r.status === 200 && JSON.stringify((await J(r)).holdings) === JSON.stringify(JSON.parse(elder).holdings), "an archived user's ledger can still be read");
      r = await handler.fetch(send("POST", "/api/users", { op: "update", key: "family-elder", archived: false, baseRev: j.rev }), env);
      j = await J(r);
      ok(r.status === 200 && j.users.find((u) => u.key === "family-elder").archived === false && j.users.length === before.users.length, "putting it back clears the flag and loses nobody");
    }
    r = await handler.fetch(send("POST", "/api/users", { op: "update", key: "nobody", label: "x" }), env);
    ok(r.status === 404 && (await J(r)).error === "unknown_user", "updating an unknown user is refused");
    r = await handler.fetch(send("POST", "/api/users", { op: "create", label: "   " }), env);
    ok(r.status === 400 && (await J(r)).error === "invalid_label", "an empty label is refused");
    r = await handler.fetch(send("POST", "/api/users", { op: "create", label: "三号", capitalYuan: -5 }), env);
    ok(r.status === 400 && (await J(r)).error === "invalid_capital", "a negative capital figure is refused");
    r = await handler.fetch(send("POST", "/api/users", { op: "explode" }), env);
    ok(r.status === 400 && (await J(r)).error === "invalid_op", "unknown ops are refused");
    r = await handler.fetch(send("DELETE", "/api/users"), env);
    ok(r.status === 405, "delete is not offered");
    ok(kv.get("acct:lanshu-master") === master && kv.get("acct:family-elder") === elder, "after every user op both ledgers are still byte-identical");
  }

  {
    const { kv, env } = makeEnv({ ADMIN_PIN: "tide-2026" });
    kv.set("acct:lanshu-master", JSON.stringify(DEMO.masterRecord()));
    const before = kv.get("acct:lanshu-master");
    let r = await handler.fetch(req("/api/health"), env);
    let j = await J(r);
    ok(j.vaultLock === true && j.writeLock === true && j.endpoints.includes("/api/users") && j.endpoints.includes("/api/market-pulse"), "health reports the vault lock and the new endpoints");
    ok(!JSON.stringify(j).includes("tide-2026"), "health never echoes the pin");

    const guarded = [
      ["GET", "/api/portfolio?account=lanshu-master"],
      ["POST", "/api/portfolio?account=lanshu-master", { holdings: [], confirmEmpty: true }],
      ["PUT", "/api/portfolio?account=lanshu-master", { holdings: [], confirmEmpty: true }],
      ["GET", "/api/users"],
      ["POST", "/api/users", { op: "create", label: "x" }],
      ["DELETE", "/api/users"],
      ["DELETE", "/api/portfolio?account=lanshu-master"],
    ];
    ok(guarded.length === 7, "seven guarded routes probed");
    for (const g of guarded) {
      r = await handler.fetch(send(g[0], g[1], g[2]), env);
      j = await J(r);
      ok(r.status === 401 && j.error === "pin_required" && !("holdings" in j) && !("users" in j), g[0] + " " + g[1] + " without a pin is refused and leaks nothing");
      r = await handler.fetch(send(g[0], g[1], g[2], "wrong"), env);
      j = await J(r);
      ok(r.status === 401 && j.error === "pin_invalid" && !("holdings" in j) && !("users" in j), g[0] + " " + g[1] + " with a wrong pin is refused");
    }
    ok(kv.get("acct:lanshu-master") === before && !kv.has("acct:__registry"), "refused requests write nothing");
    r = await handler.fetch(send("GET", "/api/portfolio?account=lanshu-master", undefined, "tide-2026"), env);
    j = await J(r);
    ok(r.status === 200 && j.holdings.length === DEMO.masterRecord().holdings.length, "the right pin reads the ledger");
    r = await handler.fetch(send("GET", "/api/users", undefined, "tide-2026"), env);
    j = await J(r);
    ok(r.status === 200 && j.vaultLock === true && j.users.length === 1, "the right pin reads the directory");
    r = await handler.fetch(req("/api/portfolio?account=lanshu-master", { method: "OPTIONS" }), env);
    ok(r.status === 204 && /X-GuanChao-Pin/.test(r.headers.get("Access-Control-Allow-Headers") || ""), "preflight stays open and allows the pin header");
    kv.set("eod:meta", JSON.stringify({ asOf: "2026-12-10T08:00:00.000Z", total: 9, attempted: 9, ok: 8, failed: [{ symbol: "sh600000", error: "x" }] }));
    r = await handler.fetch(req("/api/eod/status"), env);
    j = await J(r);
    ok(r.status === 200 && j.meta.failedCount === 1 && !JSON.stringify(j).includes("sh600000"), "the public eod status carries counts, not symbols, while locked");
    r = await handler.fetch(send("GET", "/api/eod/status", undefined, "tide-2026"), env);
    j = await J(r);
    ok(j.meta.failed.length === 1 && j.meta.failed[0].symbol === "sh600000", "the eod detail is there for the key holder");
  }

  {
    const { kv, env } = makeEnv();
    kv.set("acct:aaa", JSON.stringify(Object.assign(DEMO.masterRecord(), { account: "aaa" })));
    kv.set("acct:bbb", JSON.stringify(Object.assign(DEMO.elderRecord(), { account: "bbb" })));
    const a0 = kv.get("acct:aaa");
    const b0 = kv.get("acct:bbb");
    let r = await handler.fetch(send("POST", "/api/portfolio?account=bbb", { account: "aaa", holdings: DEMO.masterRecord().holdings, baseRev: 99 }), env);
    let j = await J(r);
    ok(r.status === 400 && j.error === "account_mismatch", "a body built for one account cannot be written to another");
    ok(kv.get("acct:bbb") === b0 && kv.get("acct:aaa") === a0 && !kv.has("acct-prev:bbb"), "a mismatched write changes nothing");
    r = await handler.fetch(send("POST", "/api/portfolio?account=bbb", { holdings: DEMO.elderRecord().holdings, baseRev: 3 }), env);
    j = await J(r);
    ok(r.status === 200 && j.account === "bbb" && j.rev === 4, "a body without an account field is still accepted");
    r = await handler.fetch(send("POST", "/api/portfolio?account=bbb", { account: "bbb", holdings: DEMO.elderRecord().holdings, baseRev: 4 }), env);
    ok(r.status === 200, "a body naming the same account is accepted");
  }

  {
    const { kv, env } = makeEnv();
    delete env.PORTFOLIO_KV.list;
    kv.set("acct:family-elder", JSON.stringify(DEMO.elderRecord()));
    const r = await handler.fetch(req("/api/users"), env);
    const j = await J(r);
    ok(r.status === 200 && j.users.length === 1 && j.users[0].key === "family-elder", "without kv.list the two legacy keys are probed and only existing ones are listed");
  }

  console.log("[PASS] unit_worker_vault: " + passed + " assertions");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
