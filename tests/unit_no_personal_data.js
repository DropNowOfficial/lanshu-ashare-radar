#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
let passed = 0;
const failures = [];
function ok(cond, msg) {
  if (!cond) failures.push(msg);
  else passed++;
}
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter(Boolean);
const shipped = tracked.filter((f) => f === "worker.js" || f === "_worker.js" || f === "index.html" || f === "scripts/build_elder_standalone.js" || /^assets\/[^/]+\.js$/.test(f));
ok(shipped.length >= 20 && shipped.includes("worker.js") && shipped.includes("index.html") && shipped.includes("assets/terminal_ui.js"), "the shipped file set is found (" + shipped.length + ")");

const INDEX_CODES = new Set(["000001", "399001", "399006", "000688", "899050", "000300"]);
const RULES = [
  { id: "holding-literal", re: /code\s*:\s*["']\d{6}["'][^{}]{0,160}?\b(?:shares|totalShares|cost|availableShares)\s*:\s*(?:[1-9]|0\.\d*[1-9])/g, why: "a six-digit code next to a positive share count or cost" },
  { id: "default-stock", re: /\b(?:focusCode|knnCode|riskFocusCode|activeCode|selectedStock)\s*[:=]\s*["']\d{6}["']/g, why: "a hardcoded default stock" },
  { id: "fallback-stock", re: /\|\|\s*["']\d{6}["'](?!\s*[=!]==)/g, why: "a hardcoded fallback stock" },
  { id: "ticker-button", re: /data-[a-z-]+=\\?["']\d{6}\\?["']/g, why: "a button or attribute with a hardcoded stock code" },
  { id: "lot-literal", re: /type\s*:\s*["'](?:BUY|SELL)["'][^{}]{0,80}?shares\s*:\s*[1-9]/g, why: "a hardcoded trade lot" },
];
shipped.forEach((f) => {
  const src = read(f);
  RULES.forEach((r) => {
    const hits = src.match(r.re) || [];
    ok(hits.length === 0, f + ": " + r.why + " (" + r.id + ") → " + hits.slice(0, 2).join(" | ").slice(0, 160));
  });
});
{
  const html = read("index.html").replace(/<script[\s\S]*?<\/script>/g, "");
  const codes = (html.match(/(?<![\d.])\d{6}(?![\d.])/g) || []).filter((c) => !INDEX_CODES.has(c));
  ok(codes.length === 0, "index.html carries no stock code outside the six indices → " + Array.from(new Set(codes)).join(","));
  ok(/id="idxPx_sh000001"/.test(html), "the index strip is still in index.html (the scan above looked at the real page)");
}
{
  const probe = 'x = { code: "600000", name: "x", shares: 100, cost: 1.5 }; s.focusCode = "600000"; y = z || "600000"; h = \'<b data-knn-quick="600000">\'; l = { type: "BUY", shares: 100 };';
  RULES.forEach((r) => ok((probe.match(r.re) || []).length >= 1, "rule " + r.id + " fires on a planted violation"));
}

const privatePaths = String(process.env.GUANCHAO_PRIVATE_LEDGER || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
let strict = 0;
if (privatePaths.length) {
  const holdings = [];
  privatePaths.forEach((p) => {
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    (j.holdings || []).forEach((h) => h && h.code && holdings.push(h));
  });
  ok(holdings.length > 0, "strict mode read at least one private holding");
  const MARKET_MAPS = new Set(["assets/news_engine.js", "assets/regime_advisor.js", "assets/swing_quant_engine.js", "assets/value_anchor_engine.js", "assets/feed_engine.js"]);
  const textFiles = tracked.filter((f) => !/^data\//.test(f) && /\.(js|json|html|md|tsv|txt|css|yml|yaml|toml)$/.test(f) && f !== "tests/unit_no_personal_data.js");
  const numForms = (n) => {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return [];
    const out = [String(v), v.toLocaleString("en-US")];
    if (Number.isInteger(v) && v >= 1000 && v % 1000 === 0) out.push(v / 1000 + "e3");
    return Array.from(new Set(out));
  };
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const priceRe = (fig) => new RegExp("(?<![\\d.,])" + esc(fig) + "(?![\\d,]|\\.\\d)");
  const sharesRe = (fig) => new RegExp("(?:[sS]hares|qty|数量|持股|持仓)[\"']?\\s*(?:===?|[:=：])\\s*" + esc(fig) + "(?![\\d,.])|(?<![\\d.,])" + esc(fig) + "\\s*(?:股|shares)");
  const near = (src, a, re, span) => {
    let i = src.indexOf(a);
    while (i >= 0) {
      if (re.test(src.slice(Math.max(0, i - span), i + a.length + span))) return true;
      i = src.indexOf(a, i + 1);
    }
    return false;
  };
  const tupleIn = (src, h) => {
    const ids = [String(h.code)].concat(h.name && String(h.name) !== String(h.code) ? [String(h.name)] : []);
    const res = [].concat(numForms(h.shares).map(sharesRe), numForms(h.cost).map(priceRe), ...(h.lots || []).map((l) => numForms(l.priceCents / 100).map(priceRe)));
    return ids.some((id) => res.some((re) => near(src, id, re, 140)));
  };
  const probe = { code: "600001", name: "样本公司甲", shares: 200, cost: 12.34, lots: [{ priceCents: 1260 }] };
  ok(tupleIn('{ code: "600001", shares: 200 }', probe), "strict self-test: a code beside its share count is caught");
  ok(tupleIn("样本公司甲 剩 200 股", probe), "strict self-test: a name beside 'N 股' is caught");
  ok(tupleIn('cost("600001") === 12.34', probe), "strict self-test: a code beside its cost is caught");
  ok(tupleIn("600001 买入价 12.6 元", probe), "strict self-test: a code beside a lot price is caught");
  ok(!tupleIn('r.status === 200 && j.symbol === "sh600001"', probe), "strict self-test: an HTTP status is not a share count");
  ok(!tupleIn("600001 现价 12.345", probe), "strict self-test: a longer decimal is not the cost");
  textFiles.forEach((f) => {
    const src = read(f);
    holdings.forEach((h, idx) => {
      const ids = [String(h.code)].concat(h.name && String(h.name) !== String(h.code) ? [String(h.name)] : []);
      const tuple = tupleIn(src, h);
      ok(!tuple, f + ": private holding #" + (idx + 1) + " appears with its share count, cost or a lot price");
      strict++;
      if (shipped.includes(f) && !MARKET_MAPS.has(f)) {
        ok(!ids.some((id) => src.includes(id)), f + ": private holding #" + (idx + 1) + " is named in shipped interface code");
        strict++;
      }
    });
  });
}

if (failures.length) {
  console.error("NO-PERSONAL-DATA GUARD FAILED (" + failures.length + "):\n  " + failures.slice(0, 60).join("\n  "));
  process.exit(1);
}
console.log("[PASS] unit_no_personal_data: " + passed + " assertions" + (privatePaths.length ? " (strict: " + strict + " private-ledger checks)" : " (structural only; set GUANCHAO_PRIVATE_LEDGER for the private-ledger scan)"));
