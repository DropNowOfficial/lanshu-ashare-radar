(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.GuanChaoVaultCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const PIN_KEY = "guanchao_admin_pin_v1";
  const ACCOUNT_KEY = "lanshu_account_key";
  const DEVICE_TRACE_KEYS = ["guanchao_recent_v1", "guanchao_last_active_code", "lanshu_pro_stars", "lanshu_memory_holdings_v3", "guanchao_conflict_backup_v1", "guanchao_v10_state_v1"];
  const CACHE_PREFIX = "guanchao_ledger_cache_v1:";
  const DEFAULT_ACCOUNT = "lanshu-master";
  const FINAL_STATUS = { 400: 1, 401: 1, 403: 1, 404: 1, 405: 1, 409: 1, 412: 1, 413: 1, 422: 1 };

  function sanitizeKey(raw) {
    return String(raw === null || raw === undefined ? "" : raw)
      .trim()
      .replace(/[^a-zA-Z0-9_\-]/g, "")
      .slice(0, 48);
  }

  function create(deps) {
    const doFetch = deps.fetch;
    const storage = deps.storage;
    const LG = deps.ledger;
    const loc = deps.location || null;
    let account = sanitizeKey(storage.get(ACCOUNT_KEY)) || DEFAULT_ACCOUNT;
    let epoch = 1;
    let status = "OPEN";
    let lockKnown = false;
    let users = [];
    let registryRev = 0;
    let promptFn = null;
    let unlockWaiter = null;
    const listeners = [];

    function emit() {
      listeners.slice().forEach((fn) => {
        try {
          fn(snapshot());
        } catch (_e) {}
      });
    }
    function setStatus(next) {
      if (status === next) return;
      status = next;
      emit();
    }
    function snapshot() {
      return { account, epoch, status, vaultLock: lockKnown, users: users.slice(), registryRev };
    }
    function token() {
      return { account, epoch };
    }
    function isCurrent(t) {
      return Boolean(t) && t.account === account && t.epoch === epoch;
    }
    function switchTo(key) {
      const next = sanitizeKey(key);
      if (!next) return token();
      account = next;
      epoch += 1;
      storage.set(ACCOUNT_KEY, next);
      emit();
      return token();
    }

    async function send(pathAndQuery, init, pin) {
      const urls = LG.apiEndpoints(loc, pathAndQuery);
      const withPin = LG.withPin(Object.assign({ method: "GET" }, init || {}), pin);
      let reached = null;
      for (const url of urls) {
        let r = null;
        try {
          r = await doFetch(url, withPin);
        } catch (_e) {
          continue;
        }
        reached = r;
        if (r.ok || FINAL_STATUS[r.status]) break;
      }
      if (!reached) return { ok: false, status: 0, error: "network", json: null };
      let json = null;
      try {
        json = await reached.json();
      } catch (_e) {}
      return { ok: Boolean(reached.ok), status: reached.status, json, error: reached.ok ? null : (json && json.error) || "http_" + reached.status };
    }

    function requestUnlock() {
      if (!promptFn) return Promise.resolve(false);
      if (!unlockWaiter) {
        unlockWaiter = Promise.resolve()
          .then(() => promptFn())
          .then(Boolean, () => false)
          .then((v) => {
            unlockWaiter = null;
            return v;
          });
      }
      return unlockWaiter;
    }

    async function call(pathAndQuery, init, opts) {
      const interactive = !opts || opts.interactive !== false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const pin = storage.get(PIN_KEY) || "";
        const res = await send(pathAndQuery, init, pin);
        if (res.status !== 401) {
          if (res.ok && (storage.get(PIN_KEY) || "") === pin) setStatus(pin && lockKnown ? "UNLOCKED" : lockKnown ? status : "OPEN");
          return res;
        }
        lockKnown = true;
        clearCaches();
        if (pin && storage.get(PIN_KEY) === pin) storage.remove(PIN_KEY);
        if (!storage.get(PIN_KEY)) setStatus("LOCKED");
        if (attempt === 1 || !interactive) return Object.assign(res, { locked: true });
        if (!storage.get(PIN_KEY) && !(await requestUnlock())) return Object.assign(res, { locked: true });
      }
      return { ok: false, status: 401, locked: true, error: "pin_required", json: null };
    }

    async function unlock(rawPin) {
      const pin = LG.normalizePin(rawPin);
      if (!pin) return { ok: false, error: "pin_format" };
      setStatus("UNLOCKING");
      const res = await send("/api/users", { method: "GET" }, pin);
      if (res.ok) {
        storage.set(PIN_KEY, pin);
        lockKnown = Boolean(res.json && res.json.vaultLock);
        takeRegistry(res.json);
        setStatus(lockKnown ? "UNLOCKED" : "OPEN");
        return { ok: true };
      }
      setStatus("LOCKED");
      if (res.status === 401) {
        lockKnown = true;
        return { ok: false, error: "pin_invalid" };
      }
      return { ok: false, error: res.error || "network" };
    }

    function clearCaches() {
      storage
        .keys()
        .filter((k) => k.indexOf(CACHE_PREFIX) === 0)
        .forEach((k) => storage.remove(k));
    }
    function lockDevice() {
      storage.remove(PIN_KEY);
      clearCaches();
      DEVICE_TRACE_KEYS.forEach((k) => storage.remove(k));
      storage
        .keys()
        .filter((k) => k.indexOf("guanchao_factors_v1_") === 0 || k.indexOf("guanchao_paper_v1_") === 0)
        .forEach((k) => storage.remove(k));
      epoch += 1;
      status = lockKnown ? "LOCKED" : "OPEN";
      emit();
    }

    function readCache(key) {
      try {
        const j = JSON.parse(storage.get(CACHE_PREFIX + sanitizeKey(key)) || "null");
        return j && j.account === sanitizeKey(key) && Array.isArray(j.holdings) ? j : null;
      } catch (_e) {
        return null;
      }
    }
    function writeCache(key, record) {
      const k = sanitizeKey(key);
      if (!k || !record || !Array.isArray(record.holdings)) return;
      try {
        storage.set(CACHE_PREFIX + k, JSON.stringify(Object.assign({}, record, { account: k })));
      } catch (_e) {}
    }

    async function loadLedger(t, opts) {
      if (!isCurrent(t)) return { ok: false, stale: true };
      const res = await call("/api/portfolio?account=" + encodeURIComponent(t.account), { method: "GET" }, opts);
      if (!isCurrent(t)) return { ok: false, stale: true };
      if (res.locked) return { ok: false, locked: true };
      if (!res.ok || !res.json || !Array.isArray(res.json.holdings)) return { ok: false, error: res.error || "bad_payload", status: res.status };
      const record = Object.assign({}, res.json, { account: t.account });
      writeCache(t.account, record);
      return { ok: true, record };
    }

    async function saveLedger(t, body, opts) {
      if (!isCurrent(t)) return { ok: false, error: "stale_epoch" };
      if (!body || sanitizeKey(body.account) !== t.account) return { ok: false, error: "account_mismatch" };
      const res = await call(
        "/api/portfolio?account=" + encodeURIComponent(t.account),
        { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
        opts,
      );
      const stale = !isCurrent(t);
      if (res.locked) return { ok: false, locked: true, stale };
      if (!res.ok) return { ok: false, error: res.error, status: res.status, stale, detail: res.json };
      if (!stale && res.json && Array.isArray(res.json.holdings)) writeCache(t.account, res.json);
      return { ok: true, record: res.json, stale };
    }

    /* ---- 自建因子：每个账户一份，和账本分开存（云端键 factors:<账户>，本机键 guanchao_factors_v1_<账户>）。
       先落本机再同步云端：云端不通、没部署、被口令锁住时，自己写的公式也不会丢。 ---- */
    const FACTOR_PREFIX = "guanchao_factors_v1_";
    function readFactorCache(key) {
      try {
        const j = JSON.parse(storage.get(FACTOR_PREFIX + sanitizeKey(key)) || "null");
        return j && Array.isArray(j.factors) ? j : null;
      } catch (_e) {
        return null;
      }
    }
    function writeFactorCache(key, rec) {
      const k = sanitizeKey(key);
      if (!k || !rec || !Array.isArray(rec.factors)) return;
      try {
        storage.set(FACTOR_PREFIX + k, JSON.stringify({ rev: Number(rec.rev) || 0, updatedAt: rec.updatedAt || "", dirty: Boolean(rec.dirty), factors: rec.factors }));
      } catch (_e) {}
    }
    const factorPath = (t) => "/api/factors?account=" + encodeURIComponent(t.account);
    async function loadFactors(t) {
      if (!isCurrent(t)) return { ok: false, stale: true };
      const local = readFactorCache(t.account);
      const res = await call(factorPath(t), { method: "GET" }, { interactive: false });
      if (!isCurrent(t)) return { ok: false, stale: true };
      if (!res.ok || !res.json || !Array.isArray(res.json.factors)) return { ok: true, source: "local", synced: false, locked: Boolean(res.locked), rev: local ? local.rev : 0, factors: local ? local.factors : [] };
      // 本机有还没同步上去的改动：以本机为准，等下一次保存带上云端的版本号
      if (local && local.dirty) {
        writeFactorCache(t.account, { rev: res.json.rev, dirty: true, factors: local.factors });
        return { ok: true, source: "local", synced: false, rev: Number(res.json.rev) || 0, factors: local.factors };
      }
      writeFactorCache(t.account, { rev: res.json.rev, updatedAt: res.json.updatedAt, factors: res.json.factors });
      return { ok: true, source: "cloud", synced: true, rev: Number(res.json.rev) || 0, factors: res.json.factors };
    }
    async function saveFactors(t, factors) {
      if (!isCurrent(t)) return { ok: false, stale: true };
      if (!Array.isArray(factors)) return { ok: false, error: "invalid_factors" };
      const local = readFactorCache(t.account);
      let baseRev = local ? Number(local.rev) || 0 : 0;
      writeFactorCache(t.account, { rev: baseRev, dirty: true, factors });
      const put = (rev, list) => call(factorPath(t), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseRev: rev, factors: list }) }, { interactive: false });
      let res = await put(baseRev, factors);
      if (res.status === 412) {
        // 别的设备先改过：不覆盖它。取回云端那份，把本机没有的并进来再写一次（只重试一次；宁可多留一个，不丢别人刚建的）
        const cur = await call(factorPath(t), { method: "GET" }, { interactive: false });
        if (cur.ok && cur.json && Array.isArray(cur.json.factors)) {
          const have = {};
          factors.forEach((f) => (have[f.id] = true));
          const merged = factors.concat(cur.json.factors.filter((f) => f && !have[f.id])).slice(0, 24);
          if (isCurrent(t)) writeFactorCache(t.account, { rev: cur.json.rev, dirty: true, factors: merged });
          res = await put(Number(cur.json.rev) || 0, merged);
        }
      }
      if (!isCurrent(t)) return { ok: false, stale: true, savedLocal: true };
      if (!res.ok || !res.json || !Array.isArray(res.json.factors)) return { ok: false, savedLocal: true, locked: Boolean(res.locked), error: res.error || "bad_payload", status: res.status };
      writeFactorCache(t.account, { rev: res.json.rev, updatedAt: res.json.updatedAt, factors: res.json.factors });
      return { ok: true, synced: true, rev: Number(res.json.rev) || 0, factors: res.json.factors };
    }

    /* ---- 云端静默模拟盘：每个账户一份（云端键 paper:<账户>，和账本分开存）。结算只在云端做；
       本机只留一份只读缓存，断网时还能看上一次的结果。持仓、委托、净值都由服务端产生，这里从不上传它们。 ---- */
    const PAPER_PREFIX = "guanchao_paper_v1_";
    function readPaperCache(key) {
      try {
        const j = JSON.parse(storage.get(PAPER_PREFIX + sanitizeKey(key)) || "null");
        return j && Array.isArray(j.slots) ? j : null;
      } catch (_e) {
        return null;
      }
    }
    function writePaperCache(key, json) {
      const k = sanitizeKey(key);
      if (!k || !json || !Array.isArray(json.slots)) return;
      try {
        storage.set(PAPER_PREFIX + k, JSON.stringify({ rev: Number(json.rev) || 0, updatedAt: json.updatedAt || "", limits: json.limits || null, slots: json.slots }));
      } catch (_e) {}
    }
    const paperPath = (t) => "/api/paper?account=" + encodeURIComponent(t.account);
    async function loadPaper(t) {
      if (!isCurrent(t)) return { ok: false, stale: true };
      const res = await call(paperPath(t), { method: "GET" }, { interactive: false });
      if (!isCurrent(t)) return { ok: false, stale: true };
      if (!res.ok || !res.json || !Array.isArray(res.json.slots)) return { ok: false, locked: Boolean(res.locked), error: res.error || "bad_payload", status: res.status, cached: readPaperCache(t.account) };
      writePaperCache(t.account, res.json);
      return { ok: true, paper: res.json };
    }
    /* body：{ action: "enroll" | "remove" | "settle", … }。切了账户之后回来的响应一律丢弃（令牌过期），不会把甲的模拟盘画到乙名下。 */
    async function paperAction(t, body) {
      if (!isCurrent(t)) return { ok: false, stale: true };
      if (!body || typeof body !== "object") return { ok: false, error: "invalid_body" };
      const cached = readPaperCache(t.account);
      const post = (rev) => call(paperPath(t), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({}, body, { baseRev: rev })) });
      let res = await post(cached ? Number(cached.rev) || 0 : 0);
      // 定时结算或另一台设备先动过：拿云端最新的版本号重发一次（服务端会按最新状态重新校验这次动作）
      if (res.status === 412 && res.json && Number.isFinite(res.json.currentRev) && isCurrent(t)) res = await post(res.json.currentRev);
      if (!isCurrent(t)) return { ok: false, stale: true };
      if (!res.ok || !res.json || !Array.isArray(res.json.slots)) return { ok: false, locked: Boolean(res.locked), error: res.error || "bad_payload", status: res.status, hint: (res.json && res.json.hint) || "" };
      writePaperCache(t.account, res.json);
      return { ok: true, paper: res.json };
    }

    function takeRegistry(j) {
      if (!j || !Array.isArray(j.users)) return;
      users = j.users.slice();
      registryRev = Number(j.rev) || 0;
      lockKnown = Boolean(j.vaultLock) || lockKnown;
      emit();
    }
    async function usersCall(init, opts) {
      const res = await call("/api/users", init, opts);
      if (res.locked) return { ok: false, locked: true };
      if (!res.ok) return { ok: false, error: res.error, status: res.status };
      takeRegistry(res.json);
      return { ok: true, users: users.slice(), rev: registryRev, created: res.json && res.json.created };
    }
    const post = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ baseRev: registryRev }, body)) });

    return {
      account: () => account,
      epoch: () => epoch,
      status: () => status,
      vaultLock: () => lockKnown,
      hasPin: () => Boolean(storage.get(PIN_KEY)),
      users: () => users.slice(),
      userOf: (key) => users.find((u) => u.key === (key || account)) || null,
      snapshot,
      token,
      isCurrent,
      switchTo,
      loadLedger,
      saveLedger,
      loadFactors,
      saveFactors,
      readFactorCache,
      loadPaper,
      paperAction,
      readPaperCache,
      listUsers: (opts) => usersCall({ method: "GET" }, opts),
      createUser: (fields) => usersCall(post(Object.assign({ op: "create" }, fields))),
      updateUser: (key, fields) => usersCall(post(Object.assign({ op: "update", key }, fields))),
      unlock,
      lockDevice,
      readCache,
      writeCache,
      onNeedUnlock: (fn) => void (promptFn = fn),
      onChange: (fn) => void listeners.push(fn),
    };
  }

  return { create, sanitizeKey, PIN_KEY, ACCOUNT_KEY, CACHE_PREFIX, DEFAULT_ACCOUNT };
});
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.LanShuLedger || window.GuanChaoVault) return;
  const ls = () => window.localStorage;
  const storage = {
    get: (k) => {
      try {
        return ls().getItem(k);
      } catch (_e) {
        return null;
      }
    },
    set: (k, v) => {
      try {
        ls().setItem(k, v);
      } catch (_e) {}
    },
    remove: (k) => {
      try {
        ls().removeItem(k);
      } catch (_e) {}
    },
    keys: () => {
      try {
        return Object.keys(ls());
      } catch (_e) {
        return [];
      }
    },
  };
  window.GuanChaoVault = window.GuanChaoVaultCore.create({ fetch: (u, i) => window.fetch(u, i), storage, ledger: window.LanShuLedger, location: window.location });
})();
