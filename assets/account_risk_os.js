"use strict";
/*
 * 观潮 · 账户主权风控引擎 (GuanChaoAccountOS) — handoff GC-11 ~ GC-15 and the GC-24 pre-order checklist.
 *
 * Pure logic only: integer cents, no DOM, no network, no clock. Callers pass prices, dates and `now` in.
 * Anything the caller did not supply stays null and renders as "--"; nothing is estimated on its behalf.
 */
(function (root, factory) {
  const api = factory(root);
  root.GuanChaoAccountOS = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const VERSION = "4.1.0";
  const DASH = "--";
  const E8 = 100000000;
  // 10 万亿元. Keeps every product in this file (amount × bps, amount × rate) inside the 2^53 safe range.
  const MAX_MONEY_CENTS = 1e15;
  const HOUR_MS = 3600000;

  const MODES = { FLOOR_GUARD: "floor_guard", FULL_ACCESS: "full_access" };
  const BOARD_KEYS = ["MAIN", "GEM", "STAR", "BSE", "HK"];
  const POD_SWING = "SWING";
  const POD_VALUE = "VALUE_CRISIS";
  const NOTE_NOT_PERMITTED = "权限未开 · 仅观察";
  const NOTE_UNKNOWN_BOARD = "代码未识别 · 仅观察";

  // ───────────────────────── optional LanShuLedger ─────────────────────────

  let nodeLedger; // undefined = not looked up yet

  /** The ledger is optional and, in the browser, may load after this script — so it is resolved on every call. */
  function ledger() {
    if (root && root.LanShuLedger) return root.LanShuLedger;
    if (nodeLedger === undefined) {
      nodeLedger = null;
      if (typeof require === "function") {
        try {
          nodeLedger = require("./ashare_ledger.js");
        } catch (e) {
          nodeLedger = null;
        }
      }
    }
    return nodeLedger;
  }

  // ───────────────────────── integer & formatting helpers ─────────────────────────

  function isObj(v) {
    return Object.prototype.toString.call(v) === "[object Object]";
  }

  function own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isFiniteNum(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  function cloneDeep(v) {
    if (Array.isArray(v)) return v.map(cloneDeep);
    if (isObj(v)) {
      const o = {};
      Object.keys(v).forEach((k) => {
        o[k] = cloneDeep(v[k]);
      });
      return o;
    }
    return v;
  }

  // `%` is exact on doubles, so these stay exact where Math.floor(a / b) could round across an integer.
  function floorDiv(a, b) {
    const r = ((a % b) + b) % b;
    return (a - r) / b + 0;
  }

  function ceilDiv(a, b) {
    return -floorDiv(-a, b) + 0;
  }

  function roundDiv(a, b) {
    return a >= 0 ? floorDiv(2 * a + b, 2 * b) : -floorDiv(-2 * a + b, 2 * b);
  }

  /** a × b ÷ d for non-negative integers, split so the intermediate product never leaves the safe range. */
  function mulDiv(a, b, d, mode) {
    const q = floorDiv(a, d);
    const tailNum = (a - q * d) * b;
    const tail = mode === "ceil" ? ceilDiv(tailNum, d) : mode === "round" ? roundDiv(tailNum, d) : floorDiv(tailNum, d);
    return q * b + tail;
  }

  /** Decimal text/number → integer scaled by 10^decimals, half-up. Parsed as text so 1.005 does not become 100. */
  function parseDecimal(value, decimals) {
    let s;
    if (typeof value === "number") {
      if (!Number.isFinite(value) || Math.abs(value) >= 1e13) return null;
      s = value.toFixed(8);
    } else if (typeof value === "string") {
      s = value.trim().replace(/,/g, "");
    } else {
      return null;
    }
    const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return null;
    const frac = m[3] || "";
    let n = Number(m[2] + (frac + "0".repeat(decimals)).slice(0, decimals));
    if (!Number.isSafeInteger(n)) return null;
    if (frac.length > decimals && frac.charCodeAt(decimals) >= 53) n += 1;
    return m[1] === "-" && n !== 0 ? -n : n;
  }

  function toCents(yuan) {
    return parseDecimal(yuan, 2);
  }

  /** Reads `<key>Cents` (integer cents) or, failing that, `<key>` (yuan). null when absent or unusable. */
  function readCents(obj, key) {
    if (!isObj(obj)) return null;
    const c = obj[key + "Cents"];
    if (isFiniteNum(c)) return Math.round(c);
    const y = obj[key];
    return y === undefined || y === null ? null : toCents(y);
  }

  /** Moving averages carry more than two decimals, so comparisons against them run at 1/10000 yuan. */
  function readE4(obj, key) {
    if (!isObj(obj)) return null;
    const c = obj[key + "Cents"];
    if (isFiniteNum(c)) return Math.round(c * 100);
    const y = obj[key];
    return y === undefined || y === null ? null : parseDecimal(y, 4);
  }

  function groupThousands(digits) {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  /** Integer scaled by 10^decimals → text, trailing zeros trimmed down to minDecimals. */
  function fmtScaled(n, decimals, minDecimals) {
    const abs = Math.abs(n);
    const base = Math.pow(10, decimals);
    const whole = floorDiv(abs, base);
    let frac = decimals > 0 ? String(abs - whole * base).padStart(decimals, "0") : "";
    while (frac.length > minDecimals && frac.charAt(frac.length - 1) === "0") frac = frac.slice(0, -1);
    return (n < 0 ? "-" : "") + groupThousands(String(whole)) + (frac ? "." + frac : "");
  }

  function fmtYuan(cents) {
    return isFiniteNum(cents) ? fmtScaled(Math.round(cents), 2, 2) : DASH;
  }

  function fmtWan(cents) {
    return isFiniteNum(cents) ? fmtScaled(roundDiv(Math.round(cents), 10000), 2, 0) + " 万" : DASH;
  }

  function fmtPct(bps) {
    return isFiniteNum(bps) ? fmtScaled(Math.round(bps), 2, 0) + "%" : DASH;
  }

  function fmtSignedPct(bps) {
    return isFiniteNum(bps) ? (bps > 0 ? "+" : "") + fmtPct(bps) : DASH;
  }

  function fmtShares(n) {
    return isFiniteNum(n) ? groupThousands(String(Math.round(n))) : DASH;
  }

  function fmtE4(e4) {
    return isFiniteNum(e4) ? fmtScaled(e4, 4, 2) : DASH;
  }

  function fmtWanRange(minCents, maxCents) {
    if (!isFiniteNum(minCents) || !isFiniteNum(maxCents)) return DASH;
    return fmtWan(minCents).replace(" 万", "") + "~" + fmtWan(maxCents) + "元";
  }

  /** num ÷ den as basis points (half-up), sign-aware; null when the ratio is undefined. */
  function ratioBps(num, den) {
    if (!isFiniteNum(num) || !isFiniteNum(den) || den <= 0) return null;
    const v = mulDiv(Math.abs(num), 10000, den, "round");
    if (!Number.isSafeInteger(v)) return null;
    return num < 0 ? -v : v;
  }

  function label(code, name) {
    if (!code) return name || DASH;
    return name && name !== code ? code + " " + name : code;
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  // ───────────────────────── accounts & profile (GC-11 / GC-13) ─────────────────────────

  // "lanshu-master" is the live PORTFOLIO_KV key; renaming it would orphan the cloud ledger.
  const MASTER_ACCOUNT_ID = "lanshu-master";
  const FAMILY_ACCOUNT_ID = "family-elder";
  const PROFILE_SCHEMA_VERSION = 1;

  const BUILTIN_ACCOUNTS = [
    { id: MASTER_ACCOUNT_ID, label: "主理人实战账本", role: "owner", elderSync: false, note: "本人波段实盘账本" },
    { id: FAMILY_ACCOUNT_ID, label: "外婆/家人关爱账本", role: "family", elderSync: true, note: "家人代盯账本，提醒同步长辈大字版" }
  ];

  const FLOOR_ETF_CATALOG = [
    { code: "511990", name: "华宝添益" },
    { code: "511880", name: "银华日利" }
  ];

  const RULE_DEFAULTS = {
    sizing: { cautionUsedBps: 5000, tightUsedBps: 8000, cautionScaleBps: 5000, tightScaleBps: 2500 },
    takeProfit: { stage1TriggerBps: 800, halfRounding: "down" },
    addLock: { ma20BreakRatioBps: 9800, ma20BreakDays: 2 },
    coolOff: { consecutiveLosses: 2, hours: 24, hardBlock: false },
    starQualification: { windowDays: 20, thresholdCents: 50000000 }
  };

  function isIntIn(v, min, max) {
    return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
  }

  const RULE_VALIDATORS = {
    sizing: function (k, v) {
      return isIntIn(v, 0, 10000);
    },
    takeProfit: function (k, v) {
      return k === "halfRounding" ? v === "down" || v === "up" : isIntIn(v, 1, 100000);
    },
    addLock: function (k, v) {
      return k === "ma20BreakDays" ? isIntIn(v, 1, 20) : isIntIn(v, 1, 10000);
    },
    coolOff: function (k, v) {
      if (k === "hardBlock") return typeof v === "boolean";
      return k === "hours" ? isIntIn(v, 1, 720) : isIntIn(v, 1, 20);
    },
    starQualification: function (k, v) {
      return k === "windowDays" ? isIntIn(v, 1, 250) : isIntIn(v, 0, MAX_MONEY_CENTS);
    }
  };

  function findAccount(id) {
    for (let i = 0; i < BUILTIN_ACCOUNTS.length; i++) {
      if (BUILTIN_ACCOUNTS[i].id === id) return BUILTIN_ACCOUNTS[i];
    }
    return null;
  }

  function listAccounts() {
    return cloneDeep(BUILTIN_ACCOUNTS);
  }

  function getAccountMeta(id) {
    const a = findAccount(id);
    return a ? cloneDeep(a) : null;
  }

  /** Same cleaning rule as the worker's KV key, so a profile id is always a valid ledger key. */
  function sanitizeAccountId(raw) {
    const s = typeof raw === "string" || typeof raw === "number" ? String(raw) : "";
    return s.trim().replace(/[^a-zA-Z0-9_\-]/g, "").slice(0, 48) || MASTER_ACCOUNT_ID;
  }

  function defaultsFor(accountId) {
    const meta = findAccount(accountId);
    const d = {
      label: meta ? meta.label : accountId,
      role: meta ? meta.role : "custom",
      elderSync: meta ? meta.elderSync : false,
      mode: MODES.FLOOR_GUARD,
      principalCents: null,
      floorCents: null,
      drawdownBudgetCents: null,
      trialSizeMinCents: null,
      trialSizeMaxCents: null,
      permissions: { MAIN: true, GEM: false, STAR: false, BSE: false, HK: false },
      watch: []
    };
    return d;
  }

  /** null means "unknown" and is kept; an invalid value falls back; a missing key takes the default. */
  function pickMoney(src, key, fallback) {
    if (!own(src, key)) return fallback;
    const v = src[key];
    if (v === null) return null;
    return isFiniteNum(v) && v >= 0 && v <= MAX_MONEY_CENTS ? Math.round(v) : fallback;
  }

  function mergeRules(group, srcVal) {
    const defaults = RULE_DEFAULTS[group];
    const valid = RULE_VALIDATORS[group];
    const s = isObj(srcVal) ? srcVal : {};
    const out = {};
    Object.keys(defaults).forEach((k) => {
      out[k] = valid(k, s[k]) ? s[k] : defaults[k];
    });
    Object.keys(s).forEach((k) => {
      if (!own(out, k)) out[k] = cloneDeep(s[k]);
    });
    return out;
  }

  function catalogName(code) {
    for (let i = 0; i < FLOOR_ETF_CATALOG.length; i++) {
      if (FLOOR_ETF_CATALOG[i].code === code) return FLOOR_ETF_CATALOG[i].name;
    }
    return "";
  }

  function cleanName(name, fallback) {
    return typeof name === "string" && name.trim() ? name.trim() : fallback;
  }

  function normalizeFloorHolding(entry) {
    if (!isObj(entry)) return null;
    const n = normalizeCode(entry.code);
    if (!n) return null;
    const out = cloneDeep(entry);
    out.code = n.code;
    out.name = cleanName(entry.name, catalogName(n.code) || n.code);
    out.lockedCents = isFiniteNum(entry.lockedCents) && entry.lockedCents >= 0 && entry.lockedCents <= MAX_MONEY_CENTS
      ? Math.round(entry.lockedCents)
      : null;
    return out;
  }

  function normalizeWatchEntry(entry) {
    if (!isObj(entry)) return null;
    const n = normalizeCode(entry.code);
    if (!n) return null;
    const out = cloneDeep(entry);
    out.code = n.code;
    out.name = cleanName(entry.name, n.code);
    out.shares = isIntIn(entry.shares, 1, 1e10) ? entry.shares : null;
    const cost = readCents(entry, "cost");
    out.costCents = cost !== null && cost > 0 ? cost : null;
    return out;
  }

  /**
   * Lossless by construction: every key this module does not know is copied through untouched,
   * so a newer build's profile survives a round trip through an older one.
   */
  function normalizeProfile(raw) {
    const src = isObj(raw) ? raw : {};
    const accountId = sanitizeAccountId(src.accountId !== undefined ? src.accountId : src.account);
    const d = defaultsFor(accountId);
    const out = {};

    out.schemaVersion = PROFILE_SCHEMA_VERSION;
    out.accountId = accountId;
    out.label = cleanName(src.label, d.label);
    out.role = cleanName(src.role, d.role);
    out.elderSync = typeof src.elderSync === "boolean" ? src.elderSync : d.elderSync;
    out.mode = src.mode === MODES.FULL_ACCESS || src.mode === MODES.FLOOR_GUARD ? src.mode : d.mode;

    out.principalCents = pickMoney(src, "principalCents", d.principalCents);
    out.floorCents = pickMoney(src, "floorCents", d.floorCents);
    out.drawdownBudgetCents = pickMoney(src, "drawdownBudgetCents", d.drawdownBudgetCents);
    out.perTradeStopBps = isIntIn(src.perTradeStopBps, 1, 9999) ? src.perTradeStopBps : 650;
    let trialMin = pickMoney(src, "trialSizeMinCents", d.trialSizeMinCents);
    let trialMax = pickMoney(src, "trialSizeMaxCents", d.trialSizeMaxCents);
    if (trialMin !== null && trialMax !== null && trialMin > trialMax) {
      const t = trialMin;
      trialMin = trialMax;
      trialMax = t;
    }
    out.trialSizeMinCents = trialMin;
    out.trialSizeMaxCents = trialMax;
    out.creditRealizedProfit = typeof src.creditRealizedProfit === "boolean" ? src.creditRealizedProfit : false;

    const sp = isObj(src.permissions) ? src.permissions : {};
    out.permissions = {};
    BOARD_KEYS.forEach((b) => {
      out.permissions[b] = typeof sp[b] === "boolean" ? sp[b] : d.permissions[b];
    });
    Object.keys(sp).forEach((k) => {
      if (!own(out.permissions, k)) out.permissions[k] = cloneDeep(sp[k]);
    });

    const stockPreset = findBasePreset(src.feePresetId);
    out.feePresetId = stockPreset && stockPreset.scope === "STOCK" ? stockPreset.id : "std_2p5";
    out.etfFeePresetId = findBasePreset(src.etfFeePresetId) ? src.etfFeePresetId : null;
    out.feeOverrides = isObj(src.feeOverrides) ? cloneDeep(src.feeOverrides) : {};

    out.sizing = mergeRules("sizing", src.sizing);
    if (out.sizing.cautionUsedBps >= out.sizing.tightUsedBps) {
      out.sizing.cautionUsedBps = RULE_DEFAULTS.sizing.cautionUsedBps;
      out.sizing.tightUsedBps = RULE_DEFAULTS.sizing.tightUsedBps;
    }
    out.takeProfit = mergeRules("takeProfit", src.takeProfit);
    out.addLock = mergeRules("addLock", src.addLock);
    out.coolOff = mergeRules("coolOff", src.coolOff);
    out.starQualification = mergeRules("starQualification", src.starQualification);
    out.preOrderCooldownSeconds = isIntIn(src.preOrderCooldownSeconds, 1, 600) ? src.preOrderCooldownSeconds : 15;

    out.floorHoldings = Array.isArray(src.floorHoldings) ? src.floorHoldings.map(normalizeFloorHolding).filter(Boolean) : [];
    out.watch = Array.isArray(src.watch) ? src.watch.map(normalizeWatchEntry).filter(Boolean) : cloneDeep(d.watch);

    Object.keys(src).forEach((k) => {
      if (!own(out, k)) out[k] = cloneDeep(src[k]);
    });
    return out;
  }

  function createDefaultProfile(accountId) {
    return normalizeProfile({ accountId: sanitizeAccountId(accountId) });
  }

  function patched(profile, patch) {
    const p = normalizeProfile(profile);
    if (isObj(patch)) {
      Object.keys(patch).forEach((k) => {
        p[k] = cloneDeep(patch[k]);
      });
    }
    return p;
  }

  /** One call once the STAR permission is live: the 50 万 floor no longer gates anything, the budget stays. */
  function switchToFullAccess(profile, patch) {
    const p = patched(profile, patch);
    p.mode = MODES.FULL_ACCESS;
    p.permissions.STAR = true;
    return normalizeProfile(p);
  }

  function switchToFloorGuard(profile, patch) {
    const p = patched(profile, patch);
    p.mode = MODES.FLOOR_GUARD;
    return normalizeProfile(p);
  }

  function setPermission(profile, board, on) {
    const p = normalizeProfile(profile);
    if (BOARD_KEYS.indexOf(board) !== -1) p.permissions[board] = Boolean(on);
    return p;
  }

  // ───────────────────────── boards & permissions (GC-13) ─────────────────────────

  const BOARD_META = {
    MAIN: { label: "沪深主板 (±10%)", minBuyQty: 100, buyStep: 100, minSellQty: 100 },
    GEM: { label: "创业板 (300, ±20%, 10万门槛)", minBuyQty: 100, buyStep: 100, minSellQty: 100 },
    STAR: { label: "科创板 (688, ±20%, 50万门槛)", minBuyQty: 200, buyStep: 1, minSellQty: 200 },
    BSE: { label: "北交所 (920, ±30%)", minBuyQty: 100, buyStep: 1, minSellQty: 100 },
    // 港股每手股数因个股而异，没有可以写死的整手规则。
    HK: { label: "港股通", minBuyQty: null, buyStep: null, minSellQty: null },
    UNKNOWN: { label: "未识别板块", minBuyQty: null, buyStep: null, minSellQty: null }
  };
  const LEDGER_BOARD = { MAIN: "MAIN", CHINEXT: "GEM", STAR: "STAR", BSE: "BSE" };

  /** → { code, hk } with the bare 6-digit A-share code or 5-digit HK code; null when unrecognisable. */
  function normalizeCode(code) {
    let s;
    if (typeof code === "number") {
      if (!Number.isInteger(code) || code < 0 || code > 999999) return null;
      s = String(code).padStart(6, "0");
    } else if (typeof code === "string") {
      s = code.trim().toUpperCase();
    } else {
      return null;
    }
    let m = /^(?:HK)?(\d{1,5})\.HK$/.exec(s) || /^HK(\d{1,5})$/.exec(s);
    if (m) return { code: m[1].padStart(5, "0"), hk: true };
    if (/^\d{5}$/.test(s)) return { code: s, hk: true };
    m = /^(?:SH|SZ|BJ)?(\d{6})(?:\.(?:SH|SS|SZ|BJ))?$/.exec(s);
    return m ? { code: m[1], hk: false } : null;
  }

  function isEtfCode(code6) {
    return /^(51|56|58|159)/.test(code6);
  }

  function boardOf(n) {
    if (!n) return "UNKNOWN";
    if (n.hk) return "HK";
    const c = n.code;
    if (/^(688|689)/.test(c)) return "STAR";
    if (/^(300|301|302)/.test(c)) return "GEM";
    if (/^(92|8|4)/.test(c)) return "BSE";
    if (/^(600|601|603|605|000|001|002|003)/.test(c)) return "MAIN";
    // Exchange-traded funds (沪 5xxxxx, 深 15/16/18xxxx) need no board permission beyond a basic account.
    if (/^(5\d|15|16|18)/.test(c)) return "MAIN";
    return "UNKNOWN";
  }

  function classifyBoard(code) {
    return boardOf(normalizeCode(code));
  }

  function getBoardInfo(code, name) {
    const n = normalizeCode(code);
    const board = boardOf(n);
    const meta = BOARD_META[board];
    const info = {
      code: n ? n.code : "",
      board: board,
      label: meta.label,
      isEtf: Boolean(n && !n.hk && isEtfCode(n.code)),
      minBuyQty: meta.minBuyQty,
      buyStep: meta.buyStep,
      minSellQty: meta.minSellQty,
      lotKnown: meta.buyStep !== null,
      source: "builtin"
    };
    const L = ledger();
    if (L && info.lotKnown && typeof L.getBoardProfile === "function") {
      try {
        const lp = L.getBoardProfile(n.code, name);
        // The ledger files unknown prefixes under MAIN; only trust it where both classifications agree.
        if (lp && LEDGER_BOARD[lp.board] === board && isIntIn(lp.minBuyQty, 1, 1e6) && isIntIn(lp.buyStep, 1, 1e6)) {
          info.minBuyQty = lp.minBuyQty;
          info.buyStep = lp.buyStep;
          info.minSellQty = isIntIn(lp.oddThreshold, 1, 1e6) ? lp.oddThreshold : info.minSellQty;
          info.isEtf = Boolean(lp.isEtf);
          info.source = "ledger";
        }
      } catch (e) {
        // keep the built-in rule
      }
    }
    return info;
  }

  function roundDownToLot(code, shares) {
    const n = Math.floor(Number(shares));
    if (!Number.isFinite(n) || n <= 0) return 0;
    const info = getBoardInfo(code);
    if (!info.lotKnown) return n;
    if (n < info.minBuyQty) return 0;
    return n - (n % info.buyStep);
  }

  function isPermitted(profile, code) {
    const board = classifyBoard(code);
    return board !== "UNKNOWN" && normalizeProfile(profile).permissions[board] === true;
  }

  function listBoardPermissions(profile) {
    const p = normalizeProfile(profile);
    return BOARD_KEYS.map((board) => {
      const permitted = p.permissions[board] === true;
      let note = permitted ? "已开通" : NOTE_NOT_PERMITTED;
      if (!permitted && board === "STAR" && p.mode === MODES.FLOOR_GUARD) note = "50万门槛待开 · 仅观察";
      return { board: board, label: BOARD_META[board].label, permitted: permitted, note: note };
    });
  }

  /** Non-permitted signals are greyed, never dropped: the user should still see what the radar found. */
  function annotateSignals(profile, signals) {
    if (!Array.isArray(signals)) return [];
    const p = normalizeProfile(profile);
    return signals.map((s) => {
      if (!isObj(s)) return s;
      const board = classifyBoard(s.code);
      const permitted = board !== "UNKNOWN" && p.permissions[board] === true;
      const out = Object.assign({}, s);
      out.board = board;
      out.boardLabel = BOARD_META[board].label;
      out.permitted = permitted;
      out.observeOnly = !permitted;
      out.permissionNote = permitted ? "" : board === "UNKNOWN" ? NOTE_UNKNOWN_BOARD : NOTE_NOT_PERMITTED;
      return out;
    });
  }

  // ───────────────────────── positions & stops ─────────────────────────

  function normalizePod(pod) {
    const s = typeof pod === "string" ? pod.trim().toUpperCase() : "";
    // Red line 1 of the handoff: records written before the two-pod split belong to the swing pod.
    return s || POD_SWING;
  }

  function readPosition(raw) {
    if (!isObj(raw)) return null;
    const n = normalizeCode(raw.code);
    const code = n ? n.code : cleanName(raw.code, "");
    const sharesRaw = raw.shares !== undefined ? raw.shares : raw.totalShares;
    const shares = isIntIn(sharesRaw, 0, 1e10) ? sharesRaw : null;
    let cost = readCents(raw, "cost");
    if ((cost === null || cost <= 0) && shares && isFiniteNum(raw.mwaCostPoolCents) && raw.mwaCostPoolCents > 0) {
      cost = roundDiv(Math.round(raw.mwaCostPoolCents), shares);
    }
    return {
      code: code,
      name: cleanName(raw.name, code),
      pod: normalizePod(raw.pod),
      shares: shares,
      costCents: cost !== null && cost > 0 && cost <= MAX_MONEY_CENTS ? cost : null
    };
  }

  /** → { kind: "price" | "pct" | "none" | "invalid", cents, bps } from whatever spelling the caller used. */
  function readStopSpec(obj) {
    const priceKeys = ["stopPrice", "hardStop"];
    for (let i = 0; i < priceKeys.length; i++) {
      const k = priceKeys[i];
      const present = (obj[k] !== undefined && obj[k] !== null) || (obj[k + "Cents"] !== undefined && obj[k + "Cents"] !== null);
      if (present) {
        const c = readCents(obj, k);
        return c !== null && c > 0 ? { kind: "price", cents: c, bps: null } : { kind: "invalid", cents: null, bps: null };
      }
    }
    let bps = null;
    if (obj.stopBps !== undefined && obj.stopBps !== null) {
      bps = isFiniteNum(obj.stopBps) ? Math.round(Math.abs(obj.stopBps)) : NaN;
    } else if (obj.stopPct !== undefined && obj.stopPct !== null) {
      // stopPct is in percent units (6.5 means 6.5%); a leading minus sign is tolerated.
      bps = isFiniteNum(obj.stopPct) ? Math.round(Math.abs(obj.stopPct) * 100) : NaN;
    }
    if (bps === null) return { kind: "none", cents: null, bps: null };
    return isIntIn(bps, 1, 9999) ? { kind: "pct", cents: null, bps: bps } : { kind: "invalid", cents: null, bps: null };
  }

  /**
   * A percentage stop is floored to a tradable tick: the first price at which "price ≤ ref × (1 − pct)"
   * can actually print. 4.48 × 0.935 = 4.1888 → 4.18, so the loss counted is the one that would be realised.
   */
  function stopPriceFromBps(refCents, bps) {
    return mulDiv(refCents, 10000 - bps, 10000, "floor");
  }

  function resolvePositionStop(raw, costCents, profile) {
    const spec = readStopSpec(raw);
    if (spec.kind === "price") {
      return { cents: spec.cents, bps: Math.max(0, ratioBps(costCents - spec.cents, costCents) || 0), source: "price" };
    }
    if (spec.kind === "pct") return { cents: stopPriceFromBps(costCents, spec.bps), bps: spec.bps, source: "pct" };
    return { cents: stopPriceFromBps(costCents, profile.perTradeStopBps), bps: profile.perTradeStopBps, source: "profile_default" };
  }

  function stopSourceText(stop) {
    if (stop.source === "price") return "止损价为该仓位自设";
    if (stop.source === "pct") return "止损按该仓位 -" + fmtPct(stop.bps) + " 推算";
    return "止损按档案 -" + fmtPct(stop.bps) + " 推算";
  }

  // ───────────────────────── risk budget (GC-11) ─────────────────────────

  const STATE_LABELS = { normal: "正常", caution: "谨慎", tight: "收紧", fused: "熔断锁仓", unconfigured: "未配置" };

  /**
   * remaining = budget − realized net loss − Σ shares × max(0, cost − hard stop)   (handoff §4.2-1)
   *
   * Realized net profit does NOT enlarge the budget unless the caller opts in (creditRealizedProfit):
   * the 16,000 is a ceiling on what may be lost, and letting last week's gains raise it is how a
   * good run turns into oversized positions. A realized loss always counts.
   */
  function computeRiskBudget(profile, input) {
    const p = normalizeProfile(profile);
    const inp = isObj(input) ? input : {};
    const rawPositions = Array.isArray(inp.positions) ? inp.positions : [];
    const lines = [];
    const positions = [];
    const skipped = [];
    const unknown = [];
    let exposure = 0;
    let reservedCount = 0;
    let reservedCents = 0;
    let reservedBps = null;

    let realized = 0;
    let realizedSource = "none";
    if (isFiniteNum(inp.realizedPnlCents)) {
      realized = Math.round(inp.realizedPnlCents);
      realizedSource = "input";
    } else {
      rawPositions.forEach((r) => {
        if (isObj(r) && isFiniteNum(r.realizedPnlCents)) {
          realized += Math.round(r.realizedPnlCents);
          realizedSource = "positions";
        }
      });
    }
    const credit = inp.creditRealizedProfit === true || (inp.creditRealizedProfit === undefined && p.creditRealizedProfit);
    const realizedNetLoss = Math.max(0, -realized);
    const profitCredit = credit && realized > 0 ? realized : 0;

    const positionLines = [];
    rawPositions.forEach((raw) => {
      const pos = readPosition(raw);
      if (!pos || pos.shares === 0) return;
      const tag = label(pos.code, pos.name);
      if (pos.shares === null || pos.costCents === null) {
        unknown.push({ code: pos.code, name: pos.name, reason: "持仓数量或成本未登记" });
        positionLines.push(tag + "：持仓数量或成本未登记（" + DASH + "），在途敞口无法计算，未计入");
        return;
      }
      const stop = resolvePositionStop(raw, pos.costCents, p);
      if (pos.pod === POD_VALUE && stop.source === "profile_default") {
        const reason = "价值与黑天鹅舱仓位不设价格硬止损，未计入在途敞口，由战略舱模块约束";
        skipped.push({ code: pos.code, name: pos.name, pod: pos.pod, reason: reason });
        positionLines.push(tag + "：" + reason);
        return;
      }
      const perShare = Math.max(0, pos.costCents - stop.cents);
      const exposureCents = pos.shares * perShare;
      if (!Number.isSafeInteger(exposureCents) || exposureCents > MAX_MONEY_CENTS) {
        unknown.push({ code: pos.code, name: pos.name, reason: "持仓金额超出可计算范围" });
        positionLines.push(tag + "：持仓金额超出可计算范围（" + DASH + "），未计入");
        return;
      }
      exposure += exposureCents;
      // 价位未核验的持仓：调用方按保守预留口径给了比例（成本或现价下方 N%），明细里写明这是预留，不是核验过的止损
      const reserve = stop.source === "pct" && (raw.reserve === "cost" || raw.reserve === "px") ? raw.reserve : null;
      if (reserve) {
        reservedCount += 1;
        reservedCents += exposureCents;
        reservedBps = stop.bps;
      }
      const line = reserve
        ? tag + "：" + fmtShares(pos.shares) + " 股 ×（" + (reserve === "px" ? "现价 " : "成本 ") + fmtYuan(pos.costCents) + " - 预留线 " + fmtYuan(stop.cents) + "）= " +
          fmtYuan(exposureCents) + " 元（价位未核验，按" + (reserve === "px" ? "现价" : "成本") + "下方 " + fmtPct(stop.bps) + " 保守预留）"
        : perShare > 0
        ? tag + "：" + fmtShares(pos.shares) + " 股 ×（成本 " + fmtYuan(pos.costCents) + " - 硬止损 " + fmtYuan(stop.cents) + "）= " +
          fmtYuan(exposureCents) + " 元（" + stopSourceText(stop) + "）"
        : tag + "：硬止损 " + fmtYuan(stop.cents) + " 元不低于成本 " + fmtYuan(pos.costCents) + " 元，在途敞口 0.00 元";
      positions.push({
        code: pos.code,
        name: pos.name,
        pod: pos.pod,
        shares: pos.shares,
        costCents: pos.costCents,
        stopCents: stop.cents,
        stopBps: stop.bps,
        stopSource: stop.source,
        exposureCents: exposureCents,
        reserve: reserve,
        line: line
      });
      positionLines.push(line);
    });

    const reserveNote = reservedCount ? "含 " + reservedCount + " 只未核验持仓按 " + fmtPct(reservedBps) + " 保守预留" : "";
    const result = {
      accountId: p.accountId,
      mode: p.mode,
      configured: true,
      reservedCount: reservedCount,
      reservedCents: reservedCents,
      reserveNote: reserveNote,
      budgetCents: p.drawdownBudgetCents,
      realizedPnlCents: realized,
      realizedSource: realizedSource,
      realizedNetLossCents: realizedNetLoss,
      realizedProfitCreditCents: profitCredit,
      inflightExposureCents: exposure,
      exposureComplete: unknown.length === 0,
      positions: positions,
      skipped: skipped,
      unknown: unknown,
      usedCents: realizedNetLoss + exposure,
      usedBps: null,
      remainingCents: null,
      state: "unconfigured",
      stateLabel: STATE_LABELS.unconfigured,
      fuseReason: null,
      sizingScaleBps: 0,
      canOpenNew: false,
      suggestedTrialMinCents: null,
      suggestedTrialMaxCents: null,
      floor: { enforced: false, floorCents: p.floorCents, assetsBaseCents: null, assetsBasis: "unknown", worstCaseAssetsCents: null, cushionCents: null, pierced: false },
      allowedNewLossCents: null,
      lines: lines
    };

    const floorWanted = p.mode === MODES.FLOOR_GUARD && p.floorCents !== null;
    let assetsBase = null;
    let assetsBasis = "unknown";
    if (isFiniteNum(inp.totalAssetsCents) && inp.totalAssetsCents >= 0 && inp.totalAssetsCents <= MAX_MONEY_CENTS) {
      assetsBase = Math.round(inp.totalAssetsCents);
      assetsBasis = "reported";
    } else if (p.principalCents !== null) {
      assetsBase = p.principalCents + realized;
      assetsBasis = "book";
    }

    if (p.drawdownBudgetCents === null || (floorWanted && assetsBase === null)) {
      // Fail closed: a guard that cannot do its sums must not wave orders through.
      result.configured = false;
      lines.push(p.drawdownBudgetCents === null
        ? "风险预算未设置：" + DASH + "。请先在账户风控档案填写本金与最大回撤预算"
        : "未提供本金或总资产（" + DASH + "）：保级线无法核对，请先补全账户风控档案");
      positionLines.forEach((l) => lines.push(l));
      lines.push("状态：未配置。无法核算剩余风险预算，新开仓一律不放行");
      return result;
    }

    const budget = p.drawdownBudgetCents;
    const remaining = budget + profitCredit - realizedNetLoss - exposure;
    const consumed = Math.max(0, budget - remaining);
    result.remainingCents = remaining;
    result.usedBps = ratioBps(consumed, budget);

    lines.push(p.principalCents !== null && p.principalCents > 0
      ? "风险预算 " + fmtYuan(budget) + " 元（本金 " + fmtYuan(p.principalCents) + " 元的 " + fmtPct(ratioBps(budget, p.principalCents)) + "）"
      : "风险预算 " + fmtYuan(budget) + " 元");
    if (realizedSource === "none") {
      lines.push("未提供已实现盈亏，按 0.00 元计，请核对交割单");
    } else if (realized > 0) {
      lines.push("已实现盈亏 +" + fmtYuan(realized) + " 元，" + (profitCredit > 0 ? "按设置计入预算" : "盈利不扩大风险预算，净亏损按 0.00 元计"));
    } else {
      lines.push("已实现盈亏 " + fmtYuan(realized) + " 元，计入预算的净亏损 " + fmtYuan(realizedNetLoss) + " 元");
    }
    positionLines.forEach((l) => lines.push(l));
    lines.push("在途止损敞口合计 " + fmtYuan(exposure) + " 元" + (reserveNote ? "（" + reserveNote + "）" : "") + (unknown.length ? "（另有 " + unknown.length + " 笔数据不全未计入）" : ""));
    lines.push("剩余风险预算 = " + fmtYuan(budget) + (profitCredit > 0 ? " + " + fmtYuan(profitCredit) : "") + " - " + fmtYuan(realizedNetLoss) + " - " +
      fmtYuan(exposure) + " = " + fmtYuan(remaining) + " 元" + (result.usedBps !== null ? "（已用 " + fmtPct(result.usedBps) + "）" : ""));

    let allowed = Math.max(0, remaining);
    if (assetsBase !== null) {
      // Exposure is measured from cost. With reported (marked-to-market) assets this ignores unrealised
      // gains that a stop-out would also give back, so the caller should refresh totalAssetsCents often.
      const worst = assetsBase - exposure;
      result.floor.assetsBaseCents = assetsBase;
      result.floor.assetsBasis = assetsBasis;
      result.floor.worstCaseAssetsCents = worst;
      if (p.floorCents !== null) {
        result.floor.cushionCents = worst - p.floorCents;
        result.floor.pierced = worst < p.floorCents;
      }
    }
    if (floorWanted) {
      const f = result.floor;
      f.enforced = true;
      allowed = Math.min(allowed, Math.max(0, f.cushionCents));
      const basisText = assetsBasis === "reported" ? "登记总资产 " : "账面总资产（本金 + 已实现盈亏）";
      let tail;
      if (f.cushionCents > 0) tail = "，距保级线 " + fmtYuan(p.floorCents) + " 元还有 " + fmtYuan(f.cushionCents) + " 元";
      else if (f.cushionCents === 0) tail = "，正好落在保级线 " + fmtYuan(p.floorCents) + " 元上，已无余量";
      else tail = "，低于保级线 " + fmtYuan(p.floorCents) + " 元 " + fmtYuan(-f.cushionCents) + " 元";
      lines.push("保级线核对：" + basisText + fmtYuan(assetsBase) + " 元 - 在途敞口 " + fmtYuan(exposure) + " 元 = " + fmtYuan(f.worstCaseAssetsCents) + " 元" + tail);
    } else if (p.mode === MODES.FULL_ACCESS) {
      lines.push("当前为常规全权限风控档，不再核对保级线");
    }

    let state;
    if (remaining <= 0) {
      state = "fused";
      result.fuseReason = "BUDGET";
    } else if (floorWanted && result.floor.cushionCents <= 0) {
      // Every further yuan of risk would land under the floor, so this is a lock in all but name.
      state = "fused";
      result.fuseReason = "FLOOR";
    } else if (consumed >= mulDiv(budget, p.sizing.tightUsedBps, 10000, "ceil")) {
      state = "tight";
    } else if (consumed >= mulDiv(budget, p.sizing.cautionUsedBps, 10000, "ceil")) {
      state = "caution";
    } else {
      state = "normal";
    }
    const scale = state === "fused" ? 0 : state === "tight" ? p.sizing.tightScaleBps : state === "caution" ? p.sizing.cautionScaleBps : 10000;
    if (state === "fused") allowed = 0;
    result.state = state;
    result.stateLabel = STATE_LABELS[state] + (state === "fused" ? " · 禁止新开仓" : " · 开仓规模 " + fmtPct(scale));
    result.sizingScaleBps = scale;
    result.allowedNewLossCents = allowed;
    result.canOpenNew = state !== "fused" && allowed > 0;
    if (p.trialSizeMinCents !== null && p.trialSizeMaxCents !== null) {
      result.suggestedTrialMinCents = mulDiv(p.trialSizeMinCents, scale, 10000, "floor");
      result.suggestedTrialMaxCents = mulDiv(p.trialSizeMaxCents, scale, 10000, "floor");
    }

    if (state === "fused") {
      lines.push(result.fuseReason === "BUDGET"
        ? "状态：熔断锁仓。剩余风险预算已用尽，禁止新开仓，只做减仓或平仓"
        : "状态：熔断锁仓。在途止损全部触发后总资产不再高于保级线，禁止新开仓，只做减仓或平仓");
    } else {
      const trial = result.suggestedTrialMaxCents !== null
        ? "，建议单票试仓 " + fmtYuan(result.suggestedTrialMinCents) + " ~ " + fmtYuan(result.suggestedTrialMaxCents) + " 元"
        : "";
      lines.push("状态：" + STATE_LABELS[state] + "。开仓规模系数 " + fmtPct(scale) + trial + "；新开仓可承受的止损亏损上限 " + fmtYuan(allowed) + " 元");
    }
    return result;
  }

  // ───────────────────────── order guard (GC-11 反冲突强约束) ─────────────────────────

  const VERDICT_LABELS = { pass: "可执行", warn: "需确认", block: "拦截" };

  function parseTime(v) {
    if (isFiniteNum(v)) return v;
    if (Object.prototype.toString.call(v) === "[object Date]") {
      const t = v.getTime();
      return Number.isFinite(t) ? t : null;
    }
    if (typeof v !== "string") return null;
    const s = v.trim();
    // A-share timestamps without a zone (ledger lots look like "2026-12-08 09:42") are Beijing time.
    // Reading them as local time would make the result depend on where the code happens to run.
    let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(s);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      const dateOnly = m[4] === undefined;
      // A bare date carries no time; 15:00 (the close) is the latest it can mean, which errs on the cautious side.
      const hh = dateOnly ? 15 : Number(m[4]);
      const mi = dateOnly ? 0 : Number(m[5]);
      const ss = m[6] === undefined ? 0 : Number(m[6]);
      const probe = new Date(Date.UTC(y, mo - 1, d));
      if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
      if (hh > 23 || mi > 59 || ss > 59) return null;
      return Date.UTC(y, mo - 1, d, hh - 8, mi, ss);
    }
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return null;
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : null;
  }

  function fmtBeijing(ms) {
    const d = new Date(ms + 8 * HOUR_MS);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate()) + " " +
      pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()) + "（北京时间）";
  }

  function fmtDuration(ms) {
    const totalMin = ceilDiv(Math.max(0, ms), 60000);
    return floorDiv(totalMin, 60) + " 小时 " + (totalMin % 60) + " 分";
  }

  function emptyOrderResult(budget) {
    return {
      verdict: "block",
      verdictLabel: VERDICT_LABELS.block,
      applicable: true,
      governed: true,
      code: "",
      name: "",
      board: "UNKNOWN",
      permitted: false,
      priceCents: null,
      shares: null,
      positionCents: null,
      stopPriceCents: null,
      stopBps: null,
      stopSource: null,
      lossPerShareCents: null,
      lossAtStopCents: null,
      remainingBeforeCents: budget.remainingCents,
      remainingAfterCents: null,
      worstCaseAssetsAfterCents: null,
      floorCents: budget.floor.floorCents,
      piercesFloor: false,
      maxSharesByBudget: null,
      maxSharesByFloor: null,
      maxSharesAllowed: null,
      suggestedMaxShares: null,
      issues: [],
      explanation: "",
      lines: [],
      budget: budget
    };
  }

  function finishOrder(res, sentences) {
    const rank = { block: 0, warn: 1, info: 2 };
    res.issues.sort((a, b) => rank[a.level] - rank[b.level]);
    const levels = res.issues.map((i) => i.level);
    res.verdict = levels.indexOf("block") !== -1 ? "block" : levels.indexOf("warn") !== -1 ? "warn" : "pass";
    res.verdictLabel = VERDICT_LABELS[res.verdict];
    res.explanation = sentences.join("");
    res.lines = sentences.concat(res.issues.map((i) => "[" + VERDICT_LABELS[i.level === "info" ? "pass" : i.level] + "] " + i.text));
    return res;
  }

  function invalidOrder(res, why) {
    res.issues.push({ level: "block", code: "INVALID_INPUT", text: why });
    return finishOrder(res, ["委托参数无效：" + why + "。未做任何测算（" + DASH + "）。"]);
  }

  /**
   * Checks one proposed buy against the remaining budget and the floor.
   * ctx: { positions, realizedPnlCents, totalAssetsCents, lockedCodes, coolingOffUntil, now }
   *
   * Hard blocks are reserved for things arithmetic can prove (budget, floor, fuse, permission, an
   * add-locked position). Size guidance and the cool-off prompt are warnings the user must confirm.
   */
  function evaluateOrder(profile, order, ctx) {
    const p = normalizeProfile(profile);
    const c = isObj(ctx) ? ctx : {};
    const budget = computeRiskBudget(p, c);
    const res = emptyOrderResult(budget);
    if (!isObj(order)) return invalidOrder(res, "缺少委托内容");

    const info = getBoardInfo(order.code, order.name);
    res.code = info.code || cleanName(order.code, "");
    res.name = cleanName(order.name, res.code);
    res.board = info.board;
    res.permitted = info.board !== "UNKNOWN" && p.permissions[info.board] === true;
    const tag = label(res.code, res.name);

    if (String(order.side || "BUY").toUpperCase() === "SELL") {
      res.applicable = false;
      return finishOrder(res, ["卖出不占用风险预算，本核对只针对买入。"]);
    }

    const price = readCents(order, "price");
    const shares = order.shares;
    if (price === null || price <= 0) return invalidOrder(res, "买入价必须大于 0.00 元");
    if (!isIntIn(shares, 1, 1e10)) return invalidOrder(res, "买入股数必须是大于 0 的整数");
    const position = shares * price;
    if (!Number.isSafeInteger(position) || position > MAX_MONEY_CENTS) return invalidOrder(res, "委托金额超出可计算范围");

    const permissionIssue = res.permitted ? null : {
      level: "block",
      code: "PERMISSION",
      text: info.board === "UNKNOWN"
        ? tag + " 的板块无法识别，仅可观察，不能买入"
        : tag + " 属于" + info.label + "，本账户该板块权限未开，仅可观察，不能买入"
    };

    if (normalizePod(order.pod) === POD_VALUE) {
      res.governed = false;
      res.priceCents = price;
      res.shares = shares;
      res.positionCents = position;
      if (permissionIssue) res.issues.push(permissionIssue);
      return finishOrder(res, [
        (permissionIssue ? permissionIssue.text + "。" : "") +
        "价值与黑天鹅舱买单不按价格止损核算风险预算，由战略舱模块按估值与基本面规则审核。"
      ]);
    }

    const spec = readStopSpec(order);
    if (spec.kind === "invalid") return invalidOrder(res, "止损设置无效（止损价须大于 0，止损幅度须在 0% 与 100% 之间）");
    let stop;
    let stopBps;
    let stopSource;
    if (spec.kind === "price") {
      if (spec.cents >= price) return invalidOrder(res, "止损价必须低于买入价");
      stop = spec.cents;
      stopBps = ratioBps(price - stop, price);
      stopSource = "price";
    } else {
      stopBps = spec.kind === "pct" ? spec.bps : p.perTradeStopBps;
      stopSource = spec.kind === "pct" ? "pct" : "profile_default";
      stop = stopPriceFromBps(price, stopBps);
      if (stop < 1) return invalidOrder(res, "按该止损幅度算出的止损价不足 0.01 元");
    }
    const lossPerShare = price - stop;
    const loss = shares * lossPerShare;

    res.priceCents = price;
    res.shares = shares;
    res.positionCents = position;
    res.stopPriceCents = stop;
    res.stopBps = stopBps;
    res.stopSource = stopSource;
    res.lossPerShareCents = lossPerShare;
    res.lossAtStopCents = loss;

    const head = "本单 " + fmtShares(shares) + " 股 × " + fmtYuan(price) + " 元 = " + fmtYuan(position) + " 元仓位，按 -" + fmtPct(stopBps) +
      " 止损（止损价 " + fmtYuan(stop) + " 元）一旦触发亏损 " + fmtYuan(loss) + " 元";

    if (permissionIssue) res.issues.push(permissionIssue);
    if (!budget.configured) {
      res.issues.push({ level: "block", code: "PROFILE_INCOMPLETE", text: "账户风控档案未填全（风险预算或本金为 " + DASH + "），无法核算本单风险，不予放行" });
      return finishOrder(res, [head + "。", "账户风控档案未填全，无法与风险预算比对，本单不予放行。"]);
    }

    const remaining = budget.remainingCents;
    const floorOn = budget.floor.enforced;
    const cushion = budget.floor.cushionCents;
    const fused = budget.state === "fused";
    res.remainingAfterCents = remaining - loss;
    if (budget.floor.worstCaseAssetsCents !== null) res.worstCaseAssetsAfterCents = budget.floor.worstCaseAssetsCents - loss;

    res.maxSharesByBudget = roundDownToLot(res.code, floorDiv(Math.max(0, remaining), lossPerShare));
    res.maxSharesByFloor = floorOn ? roundDownToLot(res.code, floorDiv(Math.max(0, cushion), lossPerShare)) : null;
    res.maxSharesAllowed = res.maxSharesByFloor === null ? res.maxSharesByBudget : Math.min(res.maxSharesByBudget, res.maxSharesByFloor);
    res.suggestedMaxShares = budget.suggestedTrialMaxCents === null
      ? res.maxSharesAllowed
      : Math.min(res.maxSharesAllowed, roundDownToLot(res.code, floorDiv(budget.suggestedTrialMaxCents, price)));

    const overBudget = !fused && loss > remaining;
    const pierces = floorOn && res.worstCaseAssetsAfterCents < budget.floor.floorCents;
    res.piercesFloor = pierces;
    const lockedCodes = Array.isArray(c.lockedCodes) ? c.lockedCodes.map((x) => (normalizeCode(x) || {}).code) : [];
    const addLocked = Boolean(res.code) && lockedCodes.indexOf(res.code) !== -1;

    if (addLocked) {
      res.issues.push({ level: "block", code: "ADD_LOCKED", text: tag + " 已跌破硬止损线，加仓已锁定：禁止在破位下跌途中补仓摊平" });
    }
    if (fused) {
      res.issues.push({
        level: "block",
        code: "FUSED",
        text: budget.fuseReason === "BUDGET"
          ? "账户已熔断锁仓：剩余风险预算 " + fmtYuan(remaining) + " 元，禁止新开仓"
          : "账户已熔断锁仓：在途止损全部触发后总资产不再高于保级线 " + fmtYuan(budget.floor.floorCents) + " 元，禁止新开仓"
      });
    }
    if (overBudget) {
      res.issues.push({ level: "block", code: "OVER_BUDGET", text: "止损亏损 " + fmtYuan(loss) + " 元超过剩余风险预算 " + fmtYuan(remaining) + " 元" });
    }
    if (pierces && !fused) {
      res.issues.push({
        level: "block",
        code: "FLOOR_PIERCE",
        text: "止损触发后总资产约 " + fmtYuan(res.worstCaseAssetsAfterCents) + " 元，击穿保级线 " + fmtYuan(budget.floor.floorCents) + " 元"
      });
    }

    const nowMs = parseTime(c.now);
    const untilMs = parseTime(c.coolingOffUntil);
    if (nowMs !== null && untilMs !== null && nowMs < untilMs) {
      res.issues.push({
        level: p.coolOff.hardBlock ? "block" : "warn",
        code: "COOL_OFF",
        text: "连续亏损后的冷静期未结束（至 " + fmtBeijing(untilMs) + "），新开仓前请确认这不是情绪单"
      });
    }

    // Compared tick against tick, so the stop price the engine itself derives is never called "too wide".
    const wide = stop < stopPriceFromBps(price, p.perTradeStopBps);
    if (wide) {
      res.issues.push({ level: "warn", code: "STOP_TOO_WIDE", text: "止损 -" + fmtPct(stopBps) + " 宽于档案单笔硬止损 -" + fmtPct(p.perTradeStopBps) });
    }
    if (stopSource === "pct" && stopBps < 100) {
      res.issues.push({ level: "warn", code: "STOP_TINY", text: "止损幅度 " + fmtPct(stopBps) + " 不足 1%，请确认单位是百分数（6.5 表示 6.5%）" });
    }
    const overTrial = budget.suggestedTrialMaxCents !== null && !fused && position > budget.suggestedTrialMaxCents;
    if (overTrial) {
      res.issues.push({
        level: "warn",
        code: "SIZE_OVER_TRIAL",
        text: "仓位 " + fmtYuan(position) + " 元超过当前建议单票上限 " + fmtYuan(budget.suggestedTrialMaxCents) + " 元（开仓规模系数 " + fmtPct(budget.sizingScaleBps) + "）"
      });
    }
    if (!fused && !overBudget && res.remainingAfterCents === 0) {
      res.issues.push({ level: "warn", code: "BUDGET_DRAINED", text: "本单止损一旦触发将用尽全部剩余风险预算，账户随即熔断锁仓" });
    }
    if (info.lotKnown && (shares < info.minBuyQty || shares % info.buyStep !== 0)) {
      res.issues.push({
        level: "warn",
        code: "LOT_RULE",
        text: info.label + " 买入须不少于 " + info.minBuyQty + " 股" + (info.buyStep > 1 ? "且为 " + info.buyStep + " 股的整数倍" : "") + "，" + fmtShares(shares) + " 股无法申报"
      });
    }
    if (stopSource === "profile_default") {
      res.issues.push({ level: "info", code: "STOP_DEFAULTED", text: "未填写止损，按档案单笔硬止损 -" + fmtPct(p.perTradeStopBps) + " 测算" });
    }

    const sentences = [];
    if (permissionIssue) sentences.push(permissionIssue.text + "。");
    if (addLocked) sentences.push(tag + " 已跌破硬止损线，加仓按钮锁定，不能补仓摊平。");
    if (fused) {
      sentences.push(head + "。", "账户处于熔断锁仓状态，禁止新开仓，只做减仓或平仓。");
    } else if (overBudget || pierces) {
      sentences.push(head +
        (overBudget ? "，超过剩余风险预算 " + fmtYuan(remaining) + " 元" : "") +
        (pierces ? "；触发后总资产约 " + fmtYuan(res.worstCaseAssetsAfterCents) + " 元，击穿 " + fmtYuan(budget.floor.floorCents) + " 元保级线" : "") + "。");
    } else {
      sentences.push(head + "，在剩余风险预算 " + fmtYuan(remaining) + " 元以内，成交后剩余 " + fmtYuan(res.remainingAfterCents) + " 元。");
    }
    if (wide && budget.budgetCents > 0) {
      sentences.push("若单笔放宽至 -" + fmtPct(stopBps) + " 止损，仅 " + fmtWan(mulDiv(budget.budgetCents, 10000, stopBps, "floor")) + "元仓位就会一次亏掉 " +
        fmtWan(budget.budgetCents) + "元全部风险预算。");
    }
    if (!fused && (overBudget || pierces || wide || overTrial)) {
      const trial = p.trialSizeMinCents !== null && p.trialSizeMaxCents !== null
        ? "，单票试仓不超过 " + fmtWanRange(p.trialSizeMinCents, p.trialSizeMaxCents)
        : "";
      sentences.push("建议" + (p.mode === MODES.FLOOR_GUARD ? "保级期内" : "") + "将单笔硬止损锁在 -" + fmtPct(p.perTradeStopBps) + " 以内" + trial +
        "；按本单止损幅度最多可买 " + fmtShares(res.maxSharesAllowed) + " 股。");
    }
    return finishOrder(res, sentences);
  }

  // ───────────────────────── money-ETF floor & STAR qualification (GC-12) ─────────────────────────

  function registerFloorHolding(profile, holding) {
    const p = normalizeProfile(profile);
    if (!isObj(holding)) return p;
    const n = normalizeCode(holding.code);
    if (!n) return p;
    let locked = isFiniteNum(holding.lockedCents) ? Math.round(holding.lockedCents) : toCents(holding.locked);
    if (locked === null || locked < 0 || locked > MAX_MONEY_CENTS) locked = null;
    const entry = { code: n.code, name: cleanName(holding.name, catalogName(n.code) || n.code), lockedCents: locked };
    Object.keys(holding).forEach((k) => {
      if (!own(entry, k) && k !== "locked") entry[k] = cloneDeep(holding[k]);
    });
    const at = p.floorHoldings.map((h) => h.code).indexOf(n.code);
    if (at === -1) p.floorHoldings.push(entry);
    else p.floorHoldings[at] = entry;
    return p;
  }

  function removeFloorHolding(profile, code) {
    const p = normalizeProfile(profile);
    const n = normalizeCode(code);
    if (n) p.floorHoldings = p.floorHoldings.filter((h) => h.code !== n.code);
    return p;
  }

  /** Splits the principal into the locked money-ETF floor and the swing sleeve, and shows what the sleeve may lose. */
  function computeFloorPlan(profile) {
    const p = normalizeProfile(profile);
    const lines = [];
    let locked = 0;
    let complete = true;
    p.floorHoldings.forEach((h) => {
      if (h.lockedCents === null) {
        complete = false;
        lines.push("底盘锁仓：" + label(h.code, h.name) + " " + DASH + "（金额未登记）");
      } else {
        locked += h.lockedCents;
        lines.push("底盘锁仓：" + label(h.code, h.name) + " " + fmtYuan(h.lockedCents) + " 元");
      }
    });
    if (!p.floorHoldings.length) {
      lines.push("尚未登记底盘持仓（可登记 " + FLOOR_ETF_CATALOG.map((e) => label(e.code, e.name)).join(" / ") + " 等计入日均资产的场内货币 ETF）");
    }
    const swing = complete && p.principalCents !== null ? p.principalCents - locked : null;
    const swingMin = complete && p.floorCents !== null ? Math.max(0, p.floorCents - locked) : null;
    const swingMaxLoss = swing !== null && swingMin !== null ? Math.max(0, swing - swingMin) : null;

    lines.push("底盘合计 " + (complete ? fmtYuan(locked) + " 元" : DASH + "（有金额未登记）"));
    if (swing !== null) {
      lines.push("波段可用资金 = 本金 " + fmtYuan(p.principalCents) + " - 底盘 " + fmtYuan(locked) + " = " + fmtYuan(swing) + " 元");
      if (swing < 0) lines.push("底盘登记金额超过本金 " + fmtYuan(-swing) + " 元，请核对");
    } else {
      lines.push("波段可用资金 " + DASH + "（本金或底盘金额未登记）");
    }
    if (swingMin !== null && swingMaxLoss !== null && swing >= 0) {
      lines.push("保级线 " + fmtYuan(p.floorCents) + " - 底盘 " + fmtYuan(locked) + " = " + fmtYuan(swingMin) + " 元：波段资金市值须保持在这个数以上，即波段一侧最多可亏 " +
        fmtYuan(swingMaxLoss) + " 元");
    }
    return {
      holdings: cloneDeep(p.floorHoldings),
      lockedCents: locked,
      lockedComplete: complete,
      principalCents: p.principalCents,
      floorCents: p.floorCents,
      swingCapitalCents: swing,
      swingMinValueCents: swingMin,
      swingMaxLossCents: swingMaxLoss,
      coverageBps: complete && p.floorCents ? ratioBps(locked, p.floorCents) : null,
      lines: lines
    };
  }

  /** "YYYY-MM-DD" → UTC midnight ms; null for anything that is not a real calendar date. */
  function parseDay(s) {
    const m = typeof s === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim()) : null;
    if (!m) return null;
    const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(ms);
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? ms : null;
  }

  function isWeekend(ms) {
    const wd = new Date(ms).getUTCDay();
    return wd === 0 || wd === 6;
  }

  /**
   * Progress towards "20 consecutive trading days with average total assets ≥ 500,000".
   *
   * snapshots: [{ date: "YYYY-MM-DD", totalAssetsCents }] — one row per trading day the user recorded.
   * opts.tradingDays: optional exchange calendar. With it, an unrecorded trading day is reported as a gap
   *   and any window containing the gap is not judged. Without it the rows are taken as consecutive.
   * opts.assumeDailyCents: the level assumed for future days in `earliestQualifyDays`; defaults to the
   *   latest recorded value. That figure is a labelled what-if, never written back into the record.
   */
  function computeStarQualification(profile, snapshots, opts) {
    const p = normalizeProfile(profile);
    const o = isObj(opts) ? opts : {};
    const W = p.starQualification.windowDays;
    const threshold = p.starQualification.thresholdCents;
    const target = W * threshold;
    const ignored = [];
    const duplicates = [];
    const byDate = {};

    let calendar = null;
    if (Array.isArray(o.tradingDays)) {
      calendar = {};
      o.tradingDays.forEach((d) => {
        if (parseDay(d) !== null) calendar[d.trim()] = true;
      });
    }

    (Array.isArray(snapshots) ? snapshots : []).forEach((row, index) => {
      const date = isObj(row) && typeof row.date === "string" ? row.date.trim() : null;
      const skip = (reason) => ignored.push({ index: index, date: date, reason: reason });
      if (!isObj(row)) return skip("记录无效");
      const ms = parseDay(date);
      if (ms === null) return skip("日期无效");
      if (isWeekend(ms)) return skip("周末不是交易日");
      if (calendar && !calendar[date]) return skip("不在交易日历内");
      const v = row.totalAssetsCents;
      if (!isFiniteNum(v) || v < 0 || v > MAX_MONEY_CENTS) return skip("总资产数值无效");
      if (own(byDate, date) && duplicates.indexOf(date) === -1) duplicates.push(date);
      byDate[date] = Math.round(v);
      return undefined;
    });

    const recorded = Object.keys(byDate).sort();
    let slots = recorded.map((d) => ({ date: d, cents: byDate[d] }));
    if (calendar && recorded.length) {
      const first = recorded[0];
      const last = recorded[recorded.length - 1];
      slots = Object.keys(calendar).sort().filter((d) => d >= first && d <= last)
        .map((d) => ({ date: d, cents: own(byDate, d) ? byDate[d] : null }));
    }

    const win = slots.slice(-W);
    const known = win.filter((s) => s.cents !== null);
    const missingDates = win.filter((s) => s.cents === null).map((s) => s.date);
    const sum = known.reduce((acc, s) => acc + s.cents, 0);
    const daysRecorded = known.length;
    const windowFull = win.length === W;
    const remainingDays = W - win.length;
    const qualified = windowFull && missingDates.length === 0 && sum >= target;
    const avg = daysRecorded > 0 ? floorDiv(sum, daysRecorded) : null;

    const windowQualifies = (list) => {
      if (list.length < W) return false;
      let s = 0;
      for (let i = list.length - W; i < list.length; i++) {
        if (list[i] === null) return false;
        s += list[i];
      }
      return s >= target;
    };

    let assume = null;
    let assumeBasis = null;
    if (isFiniteNum(o.assumeDailyCents) && o.assumeDailyCents >= 0 && o.assumeDailyCents <= MAX_MONEY_CENTS) {
      assume = Math.round(o.assumeDailyCents);
      assumeBasis = "input";
    } else if (recorded.length) {
      assume = byDate[recorded[recorded.length - 1]];
      assumeBasis = "latest_snapshot";
    }
    let earliest = qualified ? 0 : null;
    if (!qualified && assume !== null) {
      const extended = slots.map((s) => s.cents);
      // After W more days the window holds assumed values only, so nothing beyond that can change the answer.
      for (let k = 1; k <= W && earliest === null; k++) {
        extended.push(assume);
        if (windowQualifies(extended)) earliest = k;
      }
    }

    let nextDayRequired = null;
    if (windowFull && win.slice(1).every((s) => s.cents !== null)) {
      nextDayRequired = Math.max(0, target - win.slice(1).reduce((acc, s) => acc + s.cents, 0));
    }
    const requiredAvgRemaining = remainingDays > 0 && missingDates.length === 0
      ? Math.max(0, ceilDiv(target - sum, remainingDays))
      : null;

    const lines = [];
    const span = win.length ? "（" + win[0].date + " ~ " + win[win.length - 1].date + "）" : "";
    lines.push("达标条件：最近 " + W + " 个交易日日均总资产不低于 " + fmtYuan(threshold) + " 元");
    if (!daysRecorded) {
      lines.push("尚未登记每日总资产：已记录 0 / " + W + " 个交易日，日均 " + DASH);
    } else if (qualified) {
      lines.push("已达标：最近 " + W + " 个交易日" + span + "日均总资产 " + fmtYuan(avg) + " 元，不低于 " + fmtYuan(threshold) + " 元");
    } else if (!windowFull) {
      lines.push("已登记 " + daysRecorded + " / " + W + " 个交易日" + span + "，日均总资产 " + fmtYuan(avg) + " 元");
      if (requiredAvgRemaining !== null) {
        lines.push(requiredAvgRemaining > 0
          ? "还差 " + remainingDays + " 个交易日；剩余每日平均需不低于 " + fmtYuan(requiredAvgRemaining) + " 元"
          : "还差 " + remainingDays + " 个交易日；已登记日的合计已够数，剩余各日照常登记即可");
      }
    } else {
      lines.push("最近 " + W + " 个交易日" + span + "已登记 " + daysRecorded + " 天，日均总资产 " + fmtYuan(avg) + " 元" +
        (missingDates.length ? "" : "，低于 " + fmtYuan(threshold) + " 元，合计差 " + fmtYuan(target - sum) + " 元"));
      if (nextDayRequired !== null && !missingDates.length) {
        lines.push("下一交易日总资产需不低于 " + fmtYuan(nextDayRequired) + " 元，窗口才达标");
      }
    }
    if (missingDates.length) {
      lines.push("交易日历内有 " + missingDates.length + " 个交易日未登记（" + missingDates.join("、") + "）：缺口不补值，含缺口的窗口不判定达标");
    }
    if (daysRecorded && !qualified) {
      const basis = assumeBasis === "input" ? "调用方给定值" : "最新登记值";
      lines.push(earliest !== null
        ? "若此后每日总资产保持 " + fmtYuan(assume) + " 元（" + basis + "），最早再过 " + earliest + " 个交易日达标"
        : "若此后每日总资产保持 " + fmtYuan(assume) + " 元（" + basis + "），" + W + " 个交易日内无法达标，需先把总资产补到 " + fmtYuan(threshold) + " 元以上");
    }
    if (!calendar && daysRecorded) lines.push("未提供交易日历：按已登记的交易日连续计算，漏记的日期不会被自动补齐");
    if (ignored.length) lines.push("有 " + ignored.length + " 条记录未采用（周末、日期或金额无效、不在交易日历内）");

    return {
      windowDays: W,
      thresholdCents: threshold,
      totalRecorded: recorded.length,
      daysRecorded: daysRecorded,
      windowStart: win.length ? win[0].date : null,
      windowEnd: win.length ? win[win.length - 1].date : null,
      sumCents: sum,
      currentAvgCents: avg,
      qualified: qualified,
      remainingDays: remainingDays,
      shortfallCents: Math.max(0, target - sum),
      requiredAvgRemainingCents: requiredAvgRemaining,
      nextDayRequiredCents: nextDayRequired,
      earliestQualifyDays: earliest,
      assumeDailyCents: assume,
      assumeBasis: assumeBasis,
      progressBps: floorDiv(Math.min(daysRecorded, W) * 10000, W),
      calendarChecked: Boolean(calendar),
      missingDates: missingDates,
      duplicates: duplicates,
      ignored: ignored,
      lines: lines
    };
  }

  // ───────────────────────── fee presets (GC-15) ─────────────────────────

  const BASE_FEE_PRESETS = [
    { id: "std_2p5", title: "标准", scope: "STOCK", commRateE8: 25000, minCommCents: 500 },
    { id: "nego_1p2", title: "谈佣", scope: "STOCK", commRateE8: 12000, minCommCents: 500 },
    { id: "nego_1p0", title: "头部谈佣", scope: "STOCK", commRateE8: 10000, minCommCents: 500 },
    // Whether a negotiated ETF rate also waives the ¥5 minimum is broker-specific; assume it does not until edited.
    { id: "etf_0p5", title: "场内ETF", scope: "ETF", commRateE8: 5000, minCommCents: 500 }
  ];

  function findBasePreset(id) {
    for (let i = 0; i < BASE_FEE_PRESETS.length; i++) {
      if (BASE_FEE_PRESETS[i].id === id) return BASE_FEE_PRESETS[i];
    }
    return null;
  }

  function rateText(rateE8) {
    return "万" + fmtScaled(rateE8, 4, 1);
  }

  function buildPreset(base, override) {
    const ov = isObj(override) ? override : {};
    const rateE8 = isIntIn(ov.commRateE8, 0, 10000000) ? ov.commRateE8 : base.commRateE8;
    const minComm = isIntIn(ov.minCommCents, 0, 100000) ? ov.minCommCents : base.minCommCents;
    const text = rateText(rateE8);
    return {
      id: base.id,
      label: (base.title || "自定义") + text + (minComm > 0 ? "（最低" + fmtScaled(minComm, 2, 0) + "元）" : "（免最低佣金）"),
      scope: base.scope === "ETF" ? "ETF" : "STOCK",
      commRateE8: rateE8,
      commRate: rateE8 / E8,
      minCommCents: minComm,
      rateText: text
    };
  }

  function getFeePreset(id, profile) {
    const base = findBasePreset(id);
    if (!base) return null;
    const overrides = profile === undefined || profile === null ? {} : normalizeProfile(profile).feeOverrides;
    return buildPreset(base, overrides[id]);
  }

  function listFeePresets(profile) {
    return BASE_FEE_PRESETS.map((b) => getFeePreset(b.id, profile));
  }

  function resolvePreset(presetOrId, profile) {
    if (typeof presetOrId === "string") return getFeePreset(presetOrId, profile);
    if (isObj(presetOrId) && isIntIn(presetOrId.commRateE8, 0, 10000000)) {
      return buildPreset({
        id: cleanName(presetOrId.id, "custom"),
        title: (findBasePreset(presetOrId.id) || {}).title,
        scope: presetOrId.scope,
        commRateE8: presetOrId.commRateE8,
        minCommCents: isIntIn(presetOrId.minCommCents, 0, 100000) ? presetOrId.minCommCents : 500
      });
    }
    return null;
  }

  function applyFeePreset(profile, id) {
    const p = normalizeProfile(profile);
    const base = findBasePreset(id);
    if (!base) return p;
    if (base.scope === "ETF") p.etfFeePresetId = base.id;
    else p.feePresetId = base.id;
    return p;
  }

  /** Fee settings in the shape LanShuLedger's fee functions take, picked by whether the code is an ETF. */
  function resolveFeeConfig(profile, code) {
    const p = normalizeProfile(profile);
    const n = normalizeCode(code);
    const etf = Boolean(n && !n.hk && isEtfCode(n.code));
    const preset = getFeePreset(etf && p.etfFeePresetId ? p.etfFeePresetId : p.feePresetId, p);
    return { presetId: preset.id, commRate: preset.commRate, waiveMin5: preset.minCommCents === 0, minCommCents: preset.minCommCents };
  }

  /** Order amount at which rate × amount reaches the minimum commission: ¥5 ÷ 万1.2 = 41,666.67 元. */
  function minCommBreakEvenCents(presetOrId, profile) {
    const preset = resolvePreset(presetOrId, profile);
    if (!preset) return null;
    if (preset.minCommCents === 0) return 0;
    if (preset.commRateE8 === 0) return null;
    return mulDiv(preset.minCommCents, E8, preset.commRateE8, "ceil");
  }

  function calcCommission(presetOrId, amountCents, profile) {
    const preset = resolvePreset(presetOrId, profile);
    if (!preset) return null;
    const threshold = minCommBreakEvenCents(preset);
    const out = {
      presetId: preset.id,
      label: preset.label,
      amountCents: null,
      nominalRateE8: preset.commRateE8,
      rawCommissionCents: null,
      commissionCents: null,
      minCommCents: preset.minCommCents,
      hitMin: false,
      extraFrictionCents: null,
      nominalWanText: preset.rateText,
      effectiveWanText: DASH,
      extraFrictionPctText: DASH,
      thresholdCents: threshold,
      belowThreshold: false,
      hint: "成交额无效（" + DASH + "），无法计算佣金"
    };
    if (!isFiniteNum(amountCents) || amountCents <= 0 || amountCents > MAX_MONEY_CENTS) return out;

    const amount = Math.round(amountCents);
    const raw = mulDiv(amount, preset.commRateE8, E8, "round");
    const commission = Math.max(preset.minCommCents, raw);
    out.amountCents = amount;
    out.rawCommissionCents = raw;
    out.commissionCents = commission;
    out.hitMin = raw < preset.minCommCents;
    out.extraFrictionCents = commission - raw;
    out.effectiveWanText = "万" + fmtScaled(mulDiv(commission, 1000000, amount, "round"), 2, 1);
    out.extraFrictionPctText = fmtScaled(mulDiv(out.extraFrictionCents, 100000, amount, "round"), 3, 0) + "%";
    out.belowThreshold = threshold !== null && amount < threshold;
    out.hint = out.hitMin
      ? "本单成交额 " + fmtYuan(amount) + " 元低于 " + preset.rateText + " 的保底线 " + fmtYuan(threshold) + " 元：佣金按最低 " + fmtYuan(preset.minCommCents) +
        " 元收取，实际费率 " + out.effectiveWanText + "（名义 " + preset.rateText + "），多付 " + fmtYuan(out.extraFrictionCents) + " 元，相当于成交额的 " +
        out.extraFrictionPctText
      : "本单成交额 " + fmtYuan(amount) + " 元，佣金 " + fmtYuan(commission) + " 元，实际费率 " + out.effectiveWanText +
        (preset.minCommCents > 0 ? "，未触及最低 " + fmtYuan(preset.minCommCents) + " 元佣金" : "");
    return out;
  }

  /** Buy + sell cost of one position. Stamp duty and transfer fee come from the ledger; without it only commission is known. */
  function calcRoundTripCost(presetOrId, order, profile) {
    const preset = resolvePreset(presetOrId, profile);
    if (!preset || !isObj(order)) return null;
    const price = readCents(order, "price");
    const shares = order.shares;
    if (price === null || price <= 0 || !isIntIn(shares, 1, 1e10)) return null;
    const sellRead = readCents(order, "sellPrice");
    const sellPrice = sellRead !== null && sellRead > 0 ? sellRead : price;
    const buyGross = shares * price;
    const sellGross = shares * sellPrice;
    if (!Number.isSafeInteger(buyGross) || !Number.isSafeInteger(sellGross) || buyGross > MAX_MONEY_CENTS || sellGross > MAX_MONEY_CENTS) return null;

    const info = getBoardInfo(order.code, order.name);
    const L = ledger();
    let legs = null;
    if (L && typeof L.calcAshareFeesCents === "function" && info.board !== "HK" && info.board !== "UNKNOWN") {
      try {
        const leg = (side, px) => {
          const f = L.calcAshareFeesCents({
            side: side, code: info.code, name: order.name, priceCents: px, shares: shares,
            commRate: preset.commRate, minCommCents: preset.minCommCents
          });
          return { commissionCents: f.commissionCents, stampDutyCents: f.stampDutyCents, transferFeeCents: f.transferFeeCents, total: f.totalFeeCents };
        };
        legs = { buy: leg("BUY", price), sell: leg("SELL", sellPrice), source: "ledger" };
      } catch (e) {
        legs = null;
      }
    }
    if (!legs) {
      const leg = (gross) => {
        const comm = calcCommission(preset, gross).commissionCents;
        return { commissionCents: comm, stampDutyCents: null, transferFeeCents: null, total: comm };
      };
      legs = { buy: leg(buyGross), sell: leg(sellGross), source: "commission_only" };
    }
    const total = legs.buy.total + legs.sell.total;
    const strip = (l) => ({ commissionCents: l.commissionCents, stampDutyCents: l.stampDutyCents, transferFeeCents: l.transferFeeCents });
    const complete = legs.source === "ledger";
    return {
      presetId: preset.id,
      buyGrossCents: buyGross,
      sellGrossCents: sellGross,
      buyFeeCents: legs.buy.total,
      sellFeeCents: legs.sell.total,
      totalCents: total,
      costBps: ratioBps(total, buyGross),
      breakdown: { buy: strip(legs.buy), sell: strip(legs.sell) },
      source: legs.source,
      complete: complete,
      note: complete
        ? "买卖一个来回共 " + fmtYuan(total) + " 元（佣金 + 卖出印花税 + 过户费）"
        : "买卖一个来回佣金共 " + fmtYuan(total) + " 元；未含印花税与过户费（" + DASH + "）"
    };
  }

  /** The same order priced under every preset, so the saving (or the lack of one on a small order) is visible. */
  function compareFeePresets(order, profile) {
    const o = isObj(order) ? order : {};
    const p = profile === undefined || profile === null ? null : normalizeProfile(profile);
    const n = normalizeCode(o.code);
    const isEtf = n ? !n.hk && isEtfCode(n.code) : null;
    const price = readCents(o, "price");
    const hasLegs = price !== null && price > 0 && isIntIn(o.shares, 1, 1e10);
    let amount = null;
    if (isFiniteNum(o.amountCents) && o.amountCents > 0) amount = Math.round(o.amountCents);
    else if (hasLegs && Number.isSafeInteger(o.shares * price)) amount = o.shares * price;

    let currentId = null;
    if (p) currentId = n ? resolveFeeConfig(p, n.code).presetId : p.feePresetId;

    const presets = listFeePresets(p);
    const rows = presets.map((preset) => {
      const c = calcCommission(preset, amount);
      const rt = hasLegs && n ? calcRoundTripCost(preset, o) : null;
      return {
        presetId: preset.id,
        label: preset.label,
        scope: preset.scope,
        applicable: isEtf === null ? null : preset.scope === "ETF" ? isEtf : true,
        isCurrent: preset.id === currentId,
        commissionCents: c.commissionCents,
        hitMin: c.hitMin,
        effectiveWanText: c.effectiveWanText,
        extraFrictionCents: c.extraFrictionCents,
        thresholdCents: c.thresholdCents,
        belowThreshold: c.belowThreshold,
        roundTripCents: rt ? rt.totalCents : null,
        roundTripComplete: rt ? rt.complete : null,
        savingVsBaselineCents: null
      };
    });
    const baseline = rows[0];
    rows.forEach((r) => {
      if (r.commissionCents !== null && baseline.commissionCents !== null) r.savingVsBaselineCents = baseline.commissionCents - r.commissionCents;
    });

    const lines = [];
    if (amount === null) {
      lines.push("成交额无效（" + DASH + "），无法比较各档佣金");
    } else {
      rows.forEach((r) => {
        lines.push(r.label + "：佣金 " + fmtYuan(r.commissionCents) + " 元，实际费率 " + r.effectiveWanText +
          (r.hitMin ? "，触发最低佣金，多付 " + fmtYuan(r.extraFrictionCents) + " 元" : "") +
          (r.applicable === false ? "（仅适用于场内 ETF）" : ""));
      });
      const usable = rows.filter((r) => r.applicable !== false);
      if (usable.length > 1 && usable.every((r) => r.hitMin)) {
        lines.push("本单成交额 " + fmtYuan(amount) + " 元在各档都低于保底线，佣金同为最低 " + fmtYuan(usable[0].commissionCents) +
          " 元：降低费率对这类小单没有帮助，合并成更大的单笔才省钱");
      }
    }
    return { amountCents: amount, code: n ? n.code : "", isEtf: isEtf, baselineId: baseline.presetId, currentId: currentId, rows: rows, lines: lines };
  }

  // ───────────────────────── two-stage take-profit (GC-14a) ─────────────────────────

  /**
   * How many shares "half" is once exchange lot rules apply. The sale is rounded DOWN by default:
   * the habit being corrected is dumping a winner on a small pullback, so when a position cannot be
   * halved exactly the extra lot stays in the part that rides the trend. A position that cannot be
   * split at all is not sold — its stop simply moves to break-even.
   */
  function splitHalf(code, shares, rounding) {
    const info = getBoardInfo(code);
    const up = rounding === "up";
    const word = up ? "向上取整" : "向下取整";
    if (!info.lotKnown) {
      const sellAny = up ? ceilDiv(shares, 2) : floorDiv(shares, 2);
      return { sell: sellAny < shares ? sellAny : 0, note: "该市场每手股数因个股而异，请按实际每手股数取整" };
    }
    if (info.buyStep === 1) {
      const minSell = info.minSellQty;
      if (shares < 2 * minSell) {
        return { sell: 0, note: info.label + " 单笔卖出不得低于 " + minSell + " 股，持仓 " + fmtShares(shares) + " 股不足 " + 2 * minSell + " 股，无法拆分" };
      }
      const sellOne = up ? ceilDiv(shares, 2) : floorDiv(shares, 2);
      return { sell: sellOne, note: shares % 2 ? "一半不是整数，" + word + "到 " + fmtShares(sellOne) + " 股" : "" };
    }
    const lot = info.buyStep;
    let sell = (up ? ceilDiv(shares, 2 * lot) : floorDiv(shares, 2 * lot)) * lot;
    if (sell >= shares) sell = 0;
    if (sell === 0) return { sell: 0, note: "仅 " + fmtShares(shares) + " 股（不足两手）无法拆分" };
    return {
      sell: sell,
      note: sell * 2 === shares ? "" : "一半为 " + fmtScaled(shares * 5, 1, 0) + " 股，按 " + lot + " 股一手" + word + "：卖出 " + fmtShares(sell) + " 股"
    };
  }

  /** Lowest sell price at which `shares` still recover `poolCents` after sell-side fees; bare cost without the ledger. */
  function breakEvenFor(profile, code, name, poolCents, shares) {
    const bare = { cents: ceilDiv(poolCents, shares), source: "cost" };
    const board = classifyBoard(code);
    const L = ledger();
    if (!L || board === "HK" || board === "UNKNOWN") return bare;
    if (typeof L.calcBreakEvenCentsForPool !== "function" || typeof L.calcAshareFeesCents !== "function") return bare;
    try {
      const cfg = resolveFeeConfig(profile, code);
      const net = (px) => L.calcAshareFeesCents({
        side: "SELL", code: code, name: name, priceCents: px, shares: shares, commRate: cfg.commRate, minCommCents: cfg.minCommCents
      }).sellNetProceedsCents;
      let be = L.calcBreakEvenCentsForPool(poolCents, shares, code, name, { commRate: cfg.commRate, waiveMin5: cfg.waiveMin5 });
      if (!isIntIn(be, 1, MAX_MONEY_CENTS)) return bare;
      // The ledger helper only knows "¥5 or waived"; nudge the answer when the profile uses another minimum.
      for (let i = 0; i < 2000 && net(be) < poolCents; i++) be += 1;
      for (let i = 0; i < 2000 && be > 1 && net(be - 1) >= poolCents; i++) be -= 1;
      return { cents: be, source: "ledger" };
    } catch (e) {
      return bare;
    }
  }

  function poolFor(raw, pos, shares) {
    if (isObj(raw) && isFiniteNum(raw.mwaCostPoolCents) && raw.mwaCostPoolCents > 0 && pos.shares > 0) {
      return mulDiv(Math.round(raw.mwaCostPoolCents), shares, pos.shares, "ceil");
    }
    return shares * pos.costCents;
  }

  /**
   * Tracking card for "+8% 卖一半，余仓推保本，沿 MA10 持有".
   * position.tpStage1Done === true marks that the first half is already sold; position.tpStopCents may carry
   * the stop fixed at that moment. market: { price, t1Price, close, ma10 } (yuan, or the *Cents spellings).
   */
  function planTakeProfit(profile, position, market) {
    const p = normalizeProfile(profile);
    const m = isObj(market) ? market : {};
    const pos = readPosition(position);
    const triggerBps = p.takeProfit.stage1TriggerBps;
    const card = {
      code: pos ? pos.code : "",
      name: pos ? pos.name : "",
      pod: pos ? pos.pod : POD_SWING,
      governed: true,
      phase: "UNKNOWN",
      shares: pos ? pos.shares : null,
      costCents: pos ? pos.costCents : null,
      priceCents: null,
      floatingPnlBps: null,
      triggerBps: triggerBps,
      triggerPriceCents: null,
      t1PriceCents: null,
      triggeredBy: null,
      sellShares: null,
      keepShares: null,
      sellableNowShares: null,
      t1Limited: false,
      breakEvenStopCents: null,
      breakEvenSource: null,
      lockedProfitCents: null,
      dataGaps: [],
      lines: []
    };
    if (!pos) {
      card.lines.push("持仓记录缺失（" + DASH + "），无法生成止盈跟踪卡");
      return card;
    }
    const tag = label(pos.code, pos.name);
    if (pos.pod === POD_VALUE) {
      card.governed = false;
      card.phase = "NOT_GOVERNED";
      card.lines.push(tag + "：价值与黑天鹅舱仓位不套用波段两段止盈，退出由战略舱按基本面与估值规则判定");
      return card;
    }
    if (!pos.shares || pos.costCents === null) {
      card.lines.push(tag + "：持仓数量或成本未登记（" + DASH + "），无法计算止盈位");
      return card;
    }

    const cost = pos.costCents;
    const trigger = mulDiv(cost, 10000 + triggerBps, 10000, "ceil");
    card.triggerPriceCents = trigger;
    const priceRead = readCents(m, "price");
    const price = priceRead !== null && priceRead > 0 ? priceRead : null;
    const t1Read = readCents(m, "t1Price");
    const t1 = t1Read !== null && t1Read > 0 ? t1Read : null;
    card.t1PriceCents = t1;
    if (price === null) {
      card.dataGaps.push("price");
      card.lines.push(tag + "：成本 " + fmtYuan(cost) + " 元，止盈触发价 " + fmtYuan(trigger) + " 元（+" + fmtPct(triggerBps) + "）；现价 " + DASH + "，暂无法判定");
      return card;
    }
    card.priceCents = price;
    card.floatingPnlBps = ratioBps(price - cost, cost);
    const headline = tag + "：成本 " + fmtYuan(cost) + " 元，现价 " + fmtYuan(price) + " 元，浮盈 " + fmtSignedPct(card.floatingPnlBps);
    const holdRule = "日线收盘不跌破 MA10 就继续持有；收盘跌破 MA10 或回到保本价则卖出剩余仓位";

    if (isObj(position) && position.tpStage1Done === true) {
      let be = { cents: position.tpStopCents, source: "stored" };
      if (!isIntIn(be.cents, 1, MAX_MONEY_CENTS)) be = breakEvenFor(p, pos.code, pos.name, poolFor(position, pos, pos.shares), pos.shares);
      const closeE4 = readE4(m, "close");
      const ma10E4 = readE4(m, "ma10");
      card.breakEvenStopCents = be.cents;
      card.breakEvenSource = be.source;
      card.keepShares = pos.shares;
      card.sellShares = 0;
      card.lines.push(headline + "；第二段跟踪：持有 " + fmtShares(pos.shares) + " 股，保本止损 " + fmtYuan(be.cents) + " 元");
      if (closeE4 === null || closeE4 <= 0) card.dataGaps.push("close");
      if (ma10E4 === null || ma10E4 <= 0) card.dataGaps.push("ma10");
      if (price <= be.cents) {
        card.phase = "STAGE2_EXIT_BREAKEVEN";
        card.sellShares = pos.shares;
        card.keepShares = 0;
        card.lines.push("现价 " + fmtYuan(price) + " 元已回到保本止损 " + fmtYuan(be.cents) + " 元：卖出剩余 " + fmtShares(pos.shares) + " 股");
      } else if (!card.dataGaps.length && closeE4 < ma10E4) {
        card.phase = "STAGE2_EXIT_MA10";
        card.sellShares = pos.shares;
        card.keepShares = 0;
        card.lines.push("最新日线收盘 " + fmtE4(closeE4) + " 元跌破 MA10 " + fmtE4(ma10E4) + " 元：卖出剩余 " + fmtShares(pos.shares) + " 股");
      } else {
        card.phase = "STAGE2_HOLD";
        card.lines.push(card.dataGaps.length
          ? "MA10 或日线收盘数据缺失（" + DASH + "），无法判定是否跌破 MA10，先按保本止损 " + fmtYuan(be.cents) + " 元执行"
          : "最新日线收盘 " + fmtE4(closeE4) + " 元，MA10 " + fmtE4(ma10E4) + " 元：收盘未跌破 MA10，继续持有");
      }
      card.sellableNowShares = card.sellShares;
      return card;
    }

    const byProfit = price >= trigger;
    // A "pressure" price at or under cost is not a profit level, so it cannot trigger a take-profit.
    const byT1 = !byProfit && t1 !== null && price >= t1 && price > cost;
    if (!byProfit && !byT1) {
      card.phase = "WATCH";
      card.sellShares = 0;
      card.keepShares = pos.shares;
      card.sellableNowShares = 0;
      card.lines.push(headline + "；止盈触发价 " + fmtYuan(trigger) + " 元（+" + fmtPct(triggerBps) + "），还差 " + fmtYuan(trigger - price) + " 元" +
        (t1 !== null ? "；T1 压力位 " + fmtYuan(t1) + " 元" : ""));
      card.lines.push("到价后：卖出一半锁定利润，剩余仓位止损上移至保本价，" + holdRule);
      return card;
    }

    card.triggeredBy = byProfit ? "PROFIT" : "T1";
    const split = splitHalf(pos.code, pos.shares, p.takeProfit.halfRounding);
    const keep = pos.shares - split.sell;
    const be = breakEvenFor(p, pos.code, pos.name, poolFor(position, pos, keep), keep);
    const beText = fmtYuan(be.cents) + " 元（" + (be.source === "ledger" ? "已含卖出税费" : "按成本价，未含卖出税费") + "）";
    card.sellShares = split.sell;
    card.keepShares = keep;
    card.breakEvenStopCents = be.cents;
    card.breakEvenSource = be.source;
    card.lockedProfitCents = split.sell * (price - cost);
    card.lines.push(headline + (byProfit
      ? "，已达到 +" + fmtPct(triggerBps) + " 止盈位（触发价 " + fmtYuan(trigger) + " 元）"
      : "，已触及 T1 压力位 " + fmtYuan(t1) + " 元"));

    if (split.sell === 0) {
      card.phase = "STAGE1_STOP_ONLY";
      card.sellableNowShares = 0;
      card.lines.push(split.note + "：不卖出，整笔 " + fmtShares(keep) + " 股的止损上移至保本价 " + beText);
    } else {
      card.phase = "STAGE1_SELL_HALF";
      card.lines.push("第一步：卖出 " + fmtShares(split.sell) + " 股，按现价锁定约 " + fmtYuan(card.lockedProfitCents) + " 元利润（未扣卖出税费）" +
        (split.note ? "。" + split.note : ""));
      card.lines.push("第二步：剩余 " + fmtShares(keep) + " 股的止损上移至保本价 " + beText);
      const avail = isObj(position) && isIntIn(position.availableShares, 0, 1e10) ? position.availableShares : null;
      const sellable = avail === null ? split.sell : Math.min(split.sell, roundDownToLot(pos.code, avail));
      card.sellableNowShares = sellable;
      card.t1Limited = sellable < split.sell;
      if (card.t1Limited) {
        card.lines.push("受 T+1 限制今日可卖 " + fmtShares(sellable) + " 股，其余 " + fmtShares(split.sell - sellable) + " 股下一交易日再卖");
      }
    }
    card.lines.push("之后：" + holdRule);
    return card;
  }

  // ───────────────────────── hard-stop add lock & cool-off (GC-14b) ─────────────────────────

  /**
   * Swing-pod rule: once price ≤ the hard stop, or the last N daily closes are all under 0.98 × MA20,
   * averaging down is locked. market: { price, days: [{ date, close, ma20 }, …] } with the latest day last;
   * the caller is responsible for passing consecutive trading days.
   */
  function evaluateAddLock(profile, position, market) {
    const p = normalizeProfile(profile);
    const m = isObj(market) ? market : {};
    const pos = readPosition(position);
    const N = p.addLock.ma20BreakDays;
    const ratio = p.addLock.ma20BreakRatioBps;
    const res = {
      code: pos ? pos.code : "",
      name: pos ? pos.name : "",
      pod: pos ? pos.pod : POD_SWING,
      governed: true,
      evaluable: false,
      addLocked: false,
      latched: false,
      breaches: [],
      stopPriceCents: null,
      stopBps: null,
      stopSource: null,
      priceCents: null,
      drawdownBps: null,
      ma20Rule: { evaluable: false, triggered: false, ratioBps: ratio, days: [] },
      dataGaps: [],
      reason: "",
      lines: []
    };
    const done = (reason) => {
      res.reason = reason;
      res.lines.unshift(reason);
      return res;
    };
    if (!pos) return done("持仓记录缺失（" + DASH + "），无法判定是否破位");
    const tag = label(pos.code, pos.name);
    if (pos.pod === POD_VALUE) {
      res.governed = false;
      return done(tag + "：价值与黑天鹅舱仓位不按波段价格止损管理，由战略舱模块判定，本规则不适用");
    }
    if (pos.costCents === null) return done(tag + "：成本未登记（" + DASH + "），无法计算硬止损线");

    const cost = pos.costCents;
    const stop = resolvePositionStop(position, cost, p);
    res.stopPriceCents = stop.cents;
    res.stopBps = stop.bps;
    res.stopSource = stop.source;
    const stopDesc = "硬止损 " + fmtYuan(stop.cents) + " 元（成本 " + fmtYuan(cost) + " 元" + (stop.source === "price" ? "，自设止损价" : " 的 -" + fmtPct(stop.bps)) + "）";

    const priceRead = readCents(m, "price");
    const price = priceRead !== null && priceRead > 0 ? priceRead : null;
    if (price === null) {
      res.dataGaps.push("price");
    } else {
      res.priceCents = price;
      res.drawdownBps = ratioBps(price - cost, cost);
      if (price <= stop.cents) {
        res.breaches.push("PRICE_STOP");
        res.lines.push("现价 " + fmtYuan(price) + " 元已触及" + stopDesc);
      } else {
        res.lines.push("现价 " + fmtYuan(price) + " 元高于" + stopDesc);
      }
    }

    const ratioText = fmtScaled(ratio, 4, 2);
    const days = (Array.isArray(m.days) ? m.days : []).slice(-N).map((d) => {
      const closeE4 = readE4(d, "close");
      const ma20E4 = readE4(d, "ma20");
      const usable = closeE4 !== null && closeE4 > 0 && ma20E4 !== null && ma20E4 > 0;
      return {
        date: isObj(d) && typeof d.date === "string" ? d.date : null,
        closeE4: usable ? closeE4 : null,
        lineE4: usable ? mulDiv(ma20E4, ratio, 10000, "floor") : null,
        // close < ratio × MA20, cross-multiplied so no rounding can flip an exact tie.
        below: usable ? closeE4 * 10000 < ma20E4 * ratio : null
      };
    });
    res.ma20Rule.days = days;
    if (days.length === N && days.every((d) => d.below !== null)) {
      res.ma20Rule.evaluable = true;
      const detail = days.map((d) => (d.date ? d.date + " " : "") + "收 " + fmtE4(d.closeE4) + (d.below ? " < " : " ≥ ") + fmtE4(d.lineE4)).join("，");
      if (days.every((d) => d.below)) {
        res.ma20Rule.triggered = true;
        res.breaches.push("MA20_2D");
        res.lines.push("连续 " + N + " 个交易日收盘低于 " + ratioText + "×MA20（" + detail + "）");
      } else {
        res.lines.push("未出现连续 " + N + " 日收盘低于 " + ratioText + "×MA20（" + detail + "）");
      }
    } else {
      res.dataGaps.push("ma20_2d");
      res.lines.push("近 " + N + " 个交易日的收盘或 MA20 数据不全（" + DASH + "），" + ratioText + "×MA20 规则暂无法判定");
    }

    res.evaluable = price !== null || res.ma20Rule.evaluable;
    if (res.breaches.length) {
      res.addLocked = true;
      const why = res.breaches.map((b) => (b === "PRICE_STOP"
        ? "现价 " + fmtYuan(price) + " 元已触及硬止损 " + fmtYuan(stop.cents) + " 元"
        : "连续 " + N + " 日收盘低于 " + ratioText + "×MA20")).join("，且");
      return done(tag + " " + why + "：锁定加仓，禁止在破位下跌途中补仓摊平，按计划止损");
    }
    if (isObj(position) && position.addLocked === true) {
      // The caller persisted an earlier lock. A bounce does not undo a breach; closing the position does.
      res.addLocked = true;
      res.latched = true;
      return done(tag + " 此前已因破位锁定加仓，仓位了结或手动解除前保持锁定，禁止补仓");
    }
    if (!res.evaluable) return done(tag + "：缺少现价与日线数据（" + DASH + "），无法判定是否破位");
    return done(tag + " 未触发加仓锁：" + (price !== null ? "现价 " + fmtYuan(price) + " 元高于硬止损 " + fmtYuan(stop.cents) + " 元" : "现价 " + DASH) +
      (res.ma20Rule.evaluable ? "，未连续 " + N + " 日收于 " + ratioText + "×MA20 下方" : ""));
  }

  /**
   * closedTrades: [{ code, name, pod, closedAt, pnlCents }] — net realized P&L of each closed trade.
   * Any net-losing close of a swing trade counts towards the streak: the engine cannot tell a stop-out
   * from a discretionary exit at a loss, and both leave the trader in the same state of mind.
   */
  function evaluateCoolOff(profile, closedTrades, now) {
    const p = normalizeProfile(profile);
    const need = p.coolOff.consecutiveLosses;
    const hours = p.coolOff.hours;
    let ignored = 0;
    let skippedValue = 0;
    const rows = [];
    (Array.isArray(closedTrades) ? closedTrades : []).forEach((t, index) => {
      if (!isObj(t)) {
        ignored += 1;
        return;
      }
      if (normalizePod(t.pod) === POD_VALUE) {
        skippedValue += 1;
        return;
      }
      const at = parseTime(t.closedAt);
      if (at === null || !isFiniteNum(t.pnlCents)) {
        ignored += 1;
        return;
      }
      const n = normalizeCode(t.code);
      const code = n ? n.code : cleanName(t.code, "");
      rows.push({ at: at, index: index, pnlCents: Math.round(t.pnlCents), code: code, name: cleanName(t.name, code) });
    });
    rows.sort((a, b) => a.at - b.at || a.index - b.index);

    const streak = [];
    for (let i = rows.length - 1; i >= 0 && rows[i].pnlCents < 0; i--) streak.unshift(rows[i]);
    const triggered = streak.length >= need;
    const untilMs = triggered ? streak[streak.length - 1].at + hours * HOUR_MS : null;
    const nowMs = parseTime(now);
    let active = false;
    if (triggered) active = nowMs === null ? null : nowMs < untilMs;

    const res = {
      active: active,
      consecutiveLosses: streak.length,
      threshold: need,
      hours: hours,
      coolingOffUntil: untilMs === null ? null : new Date(untilMs).toISOString(),
      coolingOffUntilMs: untilMs,
      coolingOffUntilText: untilMs === null ? DASH : fmtBeijing(untilMs),
      remainingMs: triggered ? (nowMs === null ? null : Math.max(0, untilMs - nowMs)) : 0,
      triggerTrades: streak.map((r) => ({ code: r.code, name: r.name, pnlCents: r.pnlCents, closedAt: new Date(r.at).toISOString() })),
      skippedValuePod: skippedValue,
      ignored: ignored,
      reason: "",
      lines: []
    };
    const list = streak.map((r) => label(r.code, r.name) + " " + fmtYuan(r.pnlCents) + " 元").join("、");
    if (!triggered) {
      res.reason = "未触发冷静期：最近连续亏损平仓 " + streak.length + " 笔，满 " + need + " 笔才触发";
    } else if (active === null) {
      res.reason = "连续 " + streak.length + " 笔亏损平仓（" + list + "），" + hours + " 小时新开仓冷静期至 " + res.coolingOffUntilText + "；未提供当前时间，无法判断是否已结束";
    } else if (active) {
      res.reason = "连续 " + streak.length + " 笔亏损平仓（" + list + "），进入 " + hours + " 小时新开仓冷静期，至 " + res.coolingOffUntilText + " 结束，剩余 " +
        fmtDuration(res.remainingMs);
    } else {
      res.reason = "连续 " + streak.length + " 笔亏损平仓后的冷静期已于 " + res.coolingOffUntilText + " 结束";
    }
    res.lines.push(res.reason);
    if (skippedValue) res.lines.push("价值与黑天鹅舱的 " + skippedValue + " 笔平仓不计入波段连亏统计");
    if (ignored) res.lines.push("有 " + ignored + " 条平仓记录缺少可用的时间或盈亏（" + DASH + "），未计入");
    return res;
  }

  // ───────────────────────── pre-order checklist (GC-24) & elder reminders (GC-13) ─────────────────────────

  /** Checklist data only — the 15-second wait itself is enforced by the UI, which owns the clock. */
  function buildPreOrderChecklist(profile, order, ctx) {
    const p = normalizeProfile(profile);
    const has = isObj(order);
    const g = has ? evaluateOrder(p, order, ctx) : null;
    const computed = Boolean(g && g.lossAtStopCents !== null);
    const budget = g ? g.budget : computeRiskBudget(p, ctx);
    const tag = g ? label(g.code, g.name) : "";
    const share = computed && budget.remainingCents > 0
      ? fmtScaled(mulDiv(g.lossAtStopCents, 1000, budget.remainingCents, "round"), 1, 0) + "%"
      : DASH;
    const trial = budget.suggestedTrialMaxCents !== null && budget.suggestedTrialMaxCents > 0
      ? fmtYuan(budget.suggestedTrialMinCents) + " ~ " + fmtYuan(budget.suggestedTrialMaxCents) + " 元"
      : DASH;
    const nowMs = parseTime(isObj(ctx) ? ctx.now : null);
    const untilMs = parseTime(isObj(ctx) ? ctx.coolingOffUntil : null);
    const cooling = nowMs !== null && untilMs !== null && nowMs < untilMs;

    const items = [
      { id: "reason", text: "买入理由能用一句话写下来（信号、形态或计划价位），不是临盘的感觉。" },
      {
        id: "stop",
        text: "止损价 " + (computed ? fmtYuan(g.stopPriceCents) : DASH) + " 元（" + (computed ? "-" + fmtPct(g.stopBps) : "档案上限 -" + fmtPct(p.perTradeStopBps)) +
          "）已经定好：跌到就卖，不补仓。"
      },
      {
        id: "loss",
        text: "止损触发亏损 " + (computed ? fmtYuan(g.lossAtStopCents) : DASH) + " 元，占剩余风险预算 " + fmtYuan(budget.remainingCents) + " 元的 " + share + "，这笔亏损我接受。"
      },
      { id: "size", text: "本单仓位 " + (computed ? fmtYuan(g.positionCents) : DASH) + " 元；当前建议单票试仓 " + trial + "。" },
      {
        id: "permission",
        text: (g && g.board !== "UNKNOWN" ? tag + " 属于" + BOARD_META[g.board].label + "，账户权限" + (g.permitted ? "已开" : "未开") : "标的板块权限已确认") +
          "；今天买入最早下一交易日才能卖出（T+1）。"
      },
      { id: "bias", text: "评分高只代表历史上类似形态的统计结果，这一笔仍可能亏损；信号也可能是假阳性。" },
      {
        id: "calm",
        text: cooling
          ? "当前处于连亏后的冷静期（至 " + fmtBeijing(untilMs) + "），确认这不是为了扳回上一笔亏损而下的单。"
          : "这笔单不是为了扳回上一笔亏损，也不是看到急涨急跌后的临时决定。"
      }
    ];
    return {
      title: "下单前 " + p.preOrderCooldownSeconds + " 秒冷静核对",
      cooldownSeconds: p.preOrderCooldownSeconds,
      requireAllChecked: true,
      items: items,
      verdict: g ? g.verdict : null,
      blocked: Boolean(g && g.verdict === "block"),
      guard: g
    };
  }

  /**
   * Short, plain sentences for the elder big-font view. Only accounts flagged elderSync produce any.
   * items: [{ position, market }]; with none given the profile's watch list is used.
   */
  function buildElderReminders(profile, items) {
    const p = normalizeProfile(profile);
    if (!p.elderSync) return [];
    const list = Array.isArray(items) && items.length ? items : p.watch.map((w) => ({ position: w, market: null }));
    const out = [];
    list.forEach((item) => {
      const position = isObj(item) && isObj(item.position) ? item.position : item;
      const market = isObj(item) ? item.market : null;
      const pos = readPosition(position);
      if (!pos || !pos.code) return;
      const push = (kind, text) => out.push({ code: pos.code, name: pos.name, kind: kind, text: text, speak: text.replace(/[（(][^）)]*[）)]/g, "") });
      if (!pos.shares || pos.costCents === null) {
        push("INFO", pos.name + "（" + pos.code + "）持仓数量和成本还没登记，止盈止损位暂时显示 " + DASH + "，请先补录。");
        return;
      }
      const lock = evaluateAddLock(p, position, market);
      if (lock.governed && lock.breaches.indexOf("PRICE_STOP") !== -1) {
        push("STOP_LOSS", pos.name + " 现价 " + fmtYuan(lock.priceCents) + " 元，已跌到止损价 " + fmtYuan(lock.stopPriceCents) + " 元：按计划卖出，不要补仓。");
        return;
      }
      if (lock.governed && lock.breaches.length) {
        push("STOP_LOSS", pos.name + " 已连续 " + p.addLock.ma20BreakDays + " 天收在 20 日线下方：不要补仓，按计划减仓或卖出。");
        return;
      }
      const tp = planTakeProfit(p, position, market);
      if (tp.phase === "STAGE1_SELL_HALF") {
        push("TAKE_PROFIT", pos.name + " 现价 " + fmtYuan(tp.priceCents) + " 元，到了止盈位：先卖 " + fmtShares(tp.sellShares) + " 股，剩下 " +
          fmtShares(tp.keepShares) + " 股止损提到 " + fmtYuan(tp.breakEvenStopCents) + " 元。");
      } else if (tp.phase === "STAGE1_STOP_ONLY") {
        push("TAKE_PROFIT", pos.name + " 现价 " + fmtYuan(tp.priceCents) + " 元，到了止盈位：先不卖，止损提到 " + fmtYuan(tp.breakEvenStopCents) + " 元。");
      } else if (tp.phase === "STAGE2_EXIT_MA10") {
        push("TAKE_PROFIT", pos.name + " 收盘跌破 10 日线：剩下的 " + fmtShares(tp.sellShares) + " 股按计划卖出。");
      } else if (tp.phase === "STAGE2_EXIT_BREAKEVEN") {
        push("TAKE_PROFIT", pos.name + " 回到保本价 " + fmtYuan(tp.breakEvenStopCents) + " 元：剩下的 " + fmtShares(tp.sellShares) + " 股按计划卖出。");
      }
    });
    return out;
  }

  return {
    VERSION: VERSION,
    MODES: cloneDeep(MODES),
    BOARD_KEYS: BOARD_KEYS.slice(),
    BUILTIN_ACCOUNTS: cloneDeep(BUILTIN_ACCOUNTS),
    FLOOR_ETF_CATALOG: cloneDeep(FLOOR_ETF_CATALOG),
    FEE_PRESETS: listFeePresets(),
    NOTE_NOT_PERMITTED: NOTE_NOT_PERMITTED,
    listAccounts: listAccounts,
    getAccountMeta: getAccountMeta,
    createDefaultProfile: createDefaultProfile,
    normalizeProfile: normalizeProfile,
    switchToFullAccess: switchToFullAccess,
    switchToFloorGuard: switchToFloorGuard,
    setPermission: setPermission,
    classifyBoard: classifyBoard,
    getBoardInfo: getBoardInfo,
    roundDownToLot: roundDownToLot,
    isPermitted: isPermitted,
    listBoardPermissions: listBoardPermissions,
    annotateSignals: annotateSignals,
    computeRiskBudget: computeRiskBudget,
    evaluateOrder: evaluateOrder,
    registerFloorHolding: registerFloorHolding,
    removeFloorHolding: removeFloorHolding,
    computeFloorPlan: computeFloorPlan,
    computeStarQualification: computeStarQualification,
    planTakeProfit: planTakeProfit,
    evaluateAddLock: evaluateAddLock,
    evaluateCoolOff: evaluateCoolOff,
    listFeePresets: listFeePresets,
    getFeePreset: getFeePreset,
    applyFeePreset: applyFeePreset,
    resolveFeeConfig: resolveFeeConfig,
    calcCommission: calcCommission,
    minCommBreakEvenCents: minCommBreakEvenCents,
    compareFeePresets: compareFeePresets,
    calcRoundTripCost: calcRoundTripCost,
    buildPreOrderChecklist: buildPreOrderChecklist,
    buildElderReminders: buildElderReminders,
    toCents: toCents,
    fmtYuan: fmtYuan,
    fmtWan: fmtWan,
    fmtPct: fmtPct
  };
});
