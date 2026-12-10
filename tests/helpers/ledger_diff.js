"use strict";
/* 账本逐字段比对：只报字段路径（六位数字打码），绝不带出取值。 */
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
module.exports = { mask, diff, SERVER_OWNED };
