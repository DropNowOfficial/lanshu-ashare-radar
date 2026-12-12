#!/usr/bin/env node
"use strict";
const path = require("path");
const mirror = ["test", "github", "io"].join(".");
const edge = ["test", "workers", "dev"].join(".");
const {edgeAsset} = require("../scripts/edge_asset");
const edgeLedger = require("node:vm").runInNewContext(edgeAsset("https://" + edge)+"\nLanShuLedger", {});
const LG = require(path.join(__dirname, "../assets/ashare_ledger.js"));
const V = require(path.join(__dirname, "../assets/vault_client.js"));
const DEMO = require("./fixtures/demo_ledger.js");
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error("VAULT CLIENT ASSERTION FAILED: " + msg);
  passed++;
}
function memStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { m, get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => void m.set(k, String(v)), remove: (k) => void m.delete(k), keys: () => Array.from(m.keys()) };
}
function fakeServer(opts) {
  const o = Object.assign({ pin: "", ledgers: {}, users: [], regRev: 1 }, opts || {});
  const calls = [];
  const gates = [];
  const respond = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  async function fetchImpl(url, init) {
    const u = new URL(url);
    const method = (init && init.method) || "GET";
    const pin = (init && init.headers && init.headers["X-GuanChao-Pin"]) || "";
    const body = init && init.body ? JSON.parse(init.body) : null;
    const call = { url, path: u.pathname, account: u.searchParams.get("account"), method, pin, body };
    calls.push(call);
    const gate = gates.find((g) => g.match(call) && !g.used);
    if (gate) {
      gate.used = true;
      await gate.promise;
    }
    if (o.down) throw new Error("network");
    if (o.pin && pin !== o.pin) return respond(401, { ok: false, error: pin ? "pin_invalid" : "pin_required", vaultLock: true });
    if (u.pathname === "/api/users") {
      if (method === "GET") return respond(200, { ok: true, rev: o.regRev, vaultLock: !!o.pin, users: o.users });
      if (Number.isFinite(body.baseRev) && body.baseRev < o.regRev) return respond(412, { ok: false, error: "rev_conflict", currentRev: o.regRev });
      if (body.op === "create") o.users.push({ key: "u-new" + o.users.length, label: body.label, capitalYuan: body.capitalYuan === undefined ? null : body.capitalYuan, star688: !!body.star688, elderMode: !!body.elderMode, archived: false });
      else Object.assign(o.users.find((x) => x.key === body.key), { label: body.label });
      o.regRev++;
      return respond(200, { ok: true, rev: o.regRev, vaultLock: !!o.pin, users: o.users, created: body.op === "create" ? o.users[o.users.length - 1].key : undefined });
    }
    if (u.pathname === "/api/portfolio") {
      const acct = call.account;
      if (method === "GET") return respond(200, o.ledgers[acct] || { account: acct, rev: 1, holdings: [], stars: [] });
      const prev = o.ledgers[acct] || { rev: 0 };
      if (Number.isFinite(body.baseRev) && body.baseRev < prev.rev) return respond(412, { ok: false, error: "rev_conflict" });
      o.ledgers[acct] = Object.assign({}, body, { account: acct, rev: prev.rev + 1 });
      return respond(200, Object.assign({ ok: true }, o.ledgers[acct]));
    }
    return respond(404, {});
  }
  function hold(match) {
    let release;
    const promise = new Promise((r) => (release = r));
    gates.push({ match, promise, used: false });
    return release;
  }
  return { o, calls, fetchImpl, hold };
}
const LOC = { protocol: "http:", hostname: "127.0.0.1", origin: "http://127.0.0.1:8788" };
const make = (srv, store, extra) => V.create(Object.assign({ fetch: srv.fetchImpl, storage: store, ledger: LG, location: LOC }, extra || {}));
const tick = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  {
    const srv = fakeServer({ ledgers: { aaa: Object.assign(DEMO.masterRecord(), { account: "aaa" }), bbb: { account: "bbb", rev: 2, holdings: [], stars: [] } } });
    const store = memStorage({ lanshu_account_key: "aaa" });
    const vault = make(srv, store);
    ok(vault.account() === "aaa" && vault.status() === "OPEN", "starts on the stored account");
    const releaseA = srv.hold((c) => c.account === "aaa" && c.method === "GET");
    const tA = vault.token();
    const pA = vault.loadLedger(tA);
    await tick();
    const tB = vault.switchTo("bbb");
    ok(tB.account === "bbb" && tB.epoch === tA.epoch + 1 && store.get("lanshu_account_key") === "bbb", "switching bumps the epoch and remembers the account");
    const rB = await vault.loadLedger(tB);
    ok(rB.ok === true && rB.record.account === "bbb" && rB.record.holdings.length === 0, "the new account loads");
    releaseA();
    const rA = await pA;
    ok(rA.ok === false && rA.stale === true && rA.record === undefined, "the slow answer for the old account is dropped");
    ok(vault.readCache("aaa") === null, "a dropped answer is not cached either");
    ok(vault.readCache("bbb").account === "bbb", "the current account's answer is cached under its own key");

    const before = srv.calls.length;
    const refused = await vault.saveLedger(tA, { account: "aaa", holdings: DEMO.masterHoldings(), baseRev: 7 });
    ok(refused.ok === false && refused.error === "stale_epoch" && srv.calls.length === before, "a save carrying an old token never leaves the device");
    const wrong = await vault.saveLedger(tB, { account: "aaa", holdings: DEMO.masterHoldings(), baseRev: 2 });
    ok(wrong.ok === false && wrong.error === "account_mismatch" && srv.calls.length === before, "a body built for another account never leaves the device");
    ok(srv.o.ledgers.bbb.holdings.length === 0, "nothing reached the other user's ledger");
    const good = await vault.saveLedger(tB, { account: "bbb", holdings: DEMO.elderHoldings(), baseRev: 2 });
    ok(good.ok === true && good.record.rev === 3 && srv.o.ledgers.bbb.holdings[0].code === DEMO.elderHoldings()[0].code, "a matching save goes through");
    ok(srv.calls[srv.calls.length - 1].url === "http://127.0.0.1:8788/api/portfolio?account=bbb", "a local page only ever talks to its own origin");

    const releasePut = srv.hold((c) => c.account === "bbb" && c.method === "PUT");
    const pPut = vault.saveLedger(vault.token(), { account: "bbb", holdings: DEMO.elderHoldings(), baseRev: 3 });
    await tick();
    vault.switchTo("aaa");
    releasePut();
    const late = await pPut;
    ok(late.ok === true && late.stale === true, "a save that lands after a switch is flagged so its rev is not applied to the new account");
  }

  {
    const srv = fakeServer({ pin: "tide-2026", users: [{ key: "aaa", label: "甲" }], ledgers: { aaa: Object.assign(DEMO.masterRecord(), { account: "aaa" }) } });
    const store = memStorage({ lanshu_account_key: "aaa" });
    let prompts = 0;
    let answer = "tide-2026";
    const vault = make(srv, store);
    vault.onNeedUnlock(async () => {
      prompts++;
      await tick();
      if (answer === null) return false;
      return (await vault.unlock(answer)).ok;
    });
    vault.writeCache("aaa", { account: "aaa", holdings: DEMO.masterHoldings() });
    ok(vault.readCache("aaa").holdings.length === 3, "a cached ledger is readable before the refusal");
    const quiet = await vault.loadLedger(vault.token(), { interactive: false });
    ok(vault.readCache("aaa") === null, "a refusal from the server drops every cached ledger on this device");
    ok(quiet.ok === false && quiet.locked === true && prompts === 0 && vault.status() === "LOCKED", "a background read on a locked vault fails quietly");
    const [r1, r2, r3] = await Promise.all([vault.loadLedger(vault.token()), vault.listUsers(), vault.loadLedger(vault.token())]);
    ok(prompts === 1, "three concurrent refusals share one unlock prompt");
    ok(r1.ok && r2.ok && r3.ok && r1.record.holdings.length === 3 && r2.users.length === 1, "all three are retried after the unlock");
    ok(vault.status() === "UNLOCKED" && store.get("guanchao_admin_pin_v1") === "tide-2026", "the pin is remembered on this device");
    const portfolioGets = srv.calls.filter((c) => c.path === "/api/portfolio" && c.method === "GET");
    ok(portfolioGets.length === 5 && portfolioGets.filter((c) => c.pin === "tide-2026").length === 2, "each refused read is retried exactly once");

    srv.o.pin = "rotated";
    answer = "still-wrong";
    const n0 = srv.calls.length;
    const bad = await vault.loadLedger(vault.token());
    ok(bad.ok === false && bad.locked === true && prompts === 2 && vault.status() === "LOCKED", "a wrong pin ends locked instead of looping");
    ok(store.get("guanchao_admin_pin_v1") === null, "a refused pin is forgotten");
    ok(srv.calls.length - n0 <= 3, "one request, one verification, no retry storm");
    answer = null;
    const cancelled = await vault.loadLedger(vault.token());
    ok(cancelled.ok === false && cancelled.locked === true && prompts === 3, "cancelling leaves the vault locked and returns");
    answer = "rotated";
    const again = await vault.loadLedger(vault.token());
    ok(again.ok === true && vault.status() === "UNLOCKED", "the vault can still be unlocked after a cancel");

    const fw = await vault.unlock("　ｔｉｄｅ　");
    ok(fw.ok === false && fw.error === "pin_invalid", "a full-width pin is normalised before it is checked, then judged by the server");
    const junk = await vault.unlock("有空格 的口令");
    ok(junk.ok === false && junk.error === "pin_format", "a pin that cannot travel in a header is refused locally");
    await vault.unlock("rotated");

    vault.writeCache("aaa", { account: "aaa", holdings: DEMO.masterHoldings() });
    vault.writeCache("bbb", { account: "bbb", holdings: [] });
    const TRACES = ["guanchao_recent_v1", "guanchao_last_active_code", "lanshu_pro_stars", "lanshu_memory_holdings_v3", "guanchao_conflict_backup_v1", "guanchao_v10_state_v1"];
    TRACES.forEach((k) => store.set(k, JSON.stringify(["600036"])));
    store.set("lanshu_pro_theme", "ink");
    const e0 = vault.epoch();
    vault.lockDevice();
    ok(TRACES.every((k) => store.get(k) === null), "locking also wipes everything on the device that hints at positions (recents, last viewed, stars, drafts, pod state): " + TRACES.filter((k) => store.get(k) !== null).join(","));
    ok(store.get("lanshu_pro_theme") === "ink" && store.get("lanshu_account_key") !== null, "appearance settings and the chosen user survive a lock");
    ok(store.get("guanchao_admin_pin_v1") === null && vault.readCache("aaa") === null && vault.readCache("bbb") === null, "locking the device forgets the pin and every cached ledger");
    ok(vault.status() === "LOCKED" && vault.epoch() === e0 + 1, "locking invalidates anything still in flight");
    ok(store.keys().every((k) => !/^guanchao_ledger_cache/.test(k)), "no cached ledger key survives a lock");
  }

  {
    /* 锁定时还有一个带着旧口令的读取在路上：它回来以后不能把状态改回「已解锁」，也不能把账本写回本机缓存 */
    const srv = fakeServer({ pin: "tide", users: [{ key: "aaa", label: "甲" }], regRev: 2, ledgers: { aaa: { account: "aaa", rev: 3, holdings: DEMO.masterHoldings(), stars: [] } } });
    const store = memStorage();
    const vault = make(srv, store);
    await vault.unlock("tide");
    vault.switchTo("aaa");
    const release = srv.hold((c) => c.path === "/api/portfolio" && c.method === "GET");
    const tok = vault.token();
    const flying = vault.loadLedger(tok, { interactive: false });
    await Promise.resolve();
    vault.lockDevice();
    release();
    const res = await flying;
    ok(vault.status() === "LOCKED", "a read that was in flight when the device was locked cannot flip the status back to unlocked (" + vault.status() + ")");
    ok(!vault.isCurrent(tok) && (res.stale === true || res.locked === true || res.ok === false), "that late answer is marked stale for its caller");
    ok(vault.readCache("aaa") === null && store.get("guanchao_admin_pin_v1") === null, "and it leaves no cached ledger and no pin behind");
  }

  {
    const srv = fakeServer({ users: [{ key: "aaa", label: "甲" }], regRev: 4 });
    const vault = make(srv, memStorage());
    ok(vault.account() === "lanshu-master", "with nothing stored the legacy default account is used");
    let r = await vault.listUsers();
    ok(r.ok && r.users.length === 1 && vault.users().length === 1 && vault.vaultLock() === false, "the directory is listed and kept");
    r = await vault.createUser({ label: "策略二号", capitalYuan: 80000, star688: true, elderMode: false });
    ok(r.ok && r.created === "u-new1" && vault.users().length === 2, "create returns the new key");
    ok(srv.calls[srv.calls.length - 1].body.baseRev === 4, "create carries the registry rev it was based on");
    r = await vault.updateUser("aaa", { label: "甲改" });
    ok(r.ok && vault.users()[0].label === "甲改" && srv.calls[srv.calls.length - 1].body.baseRev === 5, "update carries the new rev");
    srv.o.regRev = 9;
    r = await vault.updateUser("aaa", { label: "又改" });
    ok(r.ok === false && r.error === "rev_conflict", "a registry conflict is reported, not retried blindly");
    srv.o.down = true;
    r = await vault.listUsers();
    ok(r.ok === false && r.error === "network" && vault.users().length === 2, "a network failure keeps the last directory");
    const t = vault.token();
    r = await vault.loadLedger(t);
    ok(r.ok === false && r.error === "network" && !r.locked, "a network failure is not mistaken for a lock");
  }

  {
    const prodLoc = { protocol: "https:", hostname: mirror, origin: "https://" + mirror };
    const seen = [];
    const vault = V.create({
      fetch: async (url) => {
        seen.push(url);
        return { ok: true, status: 200, json: async () => ({ ok: true, rev: 1, users: [], vaultLock: false }) };
      },
      storage: memStorage(),
      ledger: edgeLedger,
      location: prodLoc,
    });
    await vault.listUsers();
    ok(seen.length === 1 && seen[0] === "https://" + edge + "/api/users", "a static mirror talks to the worker");
  }

  console.log("[PASS] unit_vault_client: " + passed + " assertions");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
