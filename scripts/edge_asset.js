"use strict";
// 只向 stdout 生成私有发布副本，绝不改动受跟踪的资源。没有绑定时主站只走同源。
const fs = require("node:fs");
const path = require("node:path");
function edgeAsset(origin) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin || url.username || url.password)
    throw new Error("需要不含路径和凭据的 HTTPS 源");
  const raw = fs.readFileSync(path.join(__dirname, "../assets/ashare_ledger.js"), "utf8");
  const marker = 'const PROD_API_ORIGIN = "";';
  if (raw.split(marker).length !== 2) throw new Error("发布配置位置有误");
  return raw.replace(marker, () => "const PROD_API_ORIGIN = " + JSON.stringify(origin) + ";");
}
module.exports = {edgeAsset};
if (require.main === module) process.stdout.write(edgeAsset(process.env.GC_EDGE_ORIGIN));
