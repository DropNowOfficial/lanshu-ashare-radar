#!/usr/bin/env node
"use strict";
/* 本地开发 / 截图验收服务器：用真正的 worker.js 处理请求，静态资产直接读仓库文件，KV 用内存 Map。
 *
 * 上游行情默认"全部不可达"（与无外网的 CI / 沙箱一致），页面会走内置日终数据的离线回退；
 * 加 --mock-upstream 时，把腾讯 K 线接口替换成基于仓库内置日线的确定性回放，
 * 并让 sz000001 返回一组 12 元级的序列，用来在浏览器里复现并验证 GC-01（指数串成平安银行）。
 * 回放数据只用于本地验收，永远不会进入线上代码路径。
 *
 * 用法：node scripts/dev_server.js [--port 8788] [--mock-upstream] */
const fs = require("fs");
const http = require("http");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsonc": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function loadStaticDataset() {
  const ctx = { window: {} };
  ctx.globalThis = ctx.window;
  vm.createContext(ctx);
  // 数据分片有先后依赖，按 index.html 里的 <script> 顺序加载。
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const order = Array.from(html.matchAll(/<script src="(data\/[^"]+\.js)"/g)).map((m) => m[1]);
  order.forEach((rel) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), ctx);
  });
  return ctx.window.RAW_DATASET;
}

function buildMockUpstream() {
  const data = loadStaticDataset();
  const row = (b) => [b.d, String(b.o), String(b.c), String(b.h), String(b.l), String(b.v || 0)];
  const fakePingAn = data.sse_bars.slice(-120).map((b, i) => ({ d: b.d, o: 11.9, c: +(11.13 + ((i * 7) % 100) / 100).toFixed(2), h: 12.3, l: 11.0, v: 900000 }));
  // 真实抓取的行情 / 公告样本（2026-12-10）；这四只不在内置数据池里，历史日线用「按真实昨收反推的合成序列」顶替，仅供本地看界面
  const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/live_20261210.json"), "utf8"));
  const { synthBars } = require(path.join(ROOT, "tests/helpers/synth_bars.js"));
  const synth = {};
  Object.keys(FIX.quotes).forEach((sym, i) => {
    const f = FIX.quotes[sym].split("~");
    const etf = /^(sh5|sz1[5-8])/.test(sym);
    synth[sym] = synthBars("2026-12-09", 120, Number(f[4]), 20261210 + i, { decimals: etf ? 3 : 2, vol: etf ? 0.03 : 0.05 });
  });
  return async function mockFetch(input) {
    const u = String(input && input.url ? input.url : input);
    if (u.includes("news/info/search")) {
      const m = u.match(/symbol=([a-z]{2}\d{6}).*type=(0|2)/);
      const rec = m && FIX.catalysts[m[1]];
      if (!rec) return new Response("no fixture for this symbol", { status: 502 });
      return new Response(JSON.stringify({ code: 0, data: { data: rec["type" + m[2]] || [] } }), { status: 200 });
    }
    if (u.includes("fqkline/get")) {
      const [sym, per, , , countRaw, adj] = decodeURIComponent(u.split("param=")[1]).split(",");
      const count = Math.max(1, parseInt(countRaw, 10) || 120);
      let bars = null;
      if (sym === "sh000001") bars = data.sse_bars;
      else if (sym === "sz000001") bars = fakePingAn;
      else if (data.stock_bars[sym.slice(2)]) bars = data.stock_bars[sym.slice(2)];
      else if (synth[sym]) bars = synth[sym]; // 合成历史（见上）
      const node = {};
      if (bars) node[adj ? adj + per : per] = bars.slice(-count).map(row);
      return new Response(JSON.stringify({ code: 0, data: { [sym]: node } }), { status: 200 });
    }
    return new Response("upstream disabled in dev server", { status: 502 });
  };
}

async function main() {
  const args = process.argv.slice(2);
  const portIdx = args.indexOf("--port");
  const port = portIdx >= 0 ? parseInt(args[portIdx + 1], 10) : 8788;
  const mockUpstream = args.includes("--mock-upstream");

  const workerSrc = fs.readFileSync(path.join(ROOT, "worker.js"));
  const worker = (await import("data:text/javascript;base64," + workerSrc.toString("base64"))).default;

  const realFetch = global.fetch;
  const upstream = mockUpstream ? buildMockUpstream() : async () => new Response("upstream disabled in dev server", { status: 502 });
  global.fetch = async (input, init) => {
    const u = String(input && input.url ? input.url : input);
    if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(u)) return realFetch(input, init);
    return upstream(input, init);
  };

  const kv = new Map();
  const pinIdx = args.indexOf("--admin-pin");
  const env = {
    // 本地验收写入口令流程用：--admin-pin <口令>；不传则与线上未配置时一样不设锁
    ...(pinIdx >= 0 && args[pinIdx + 1] ? { ADMIN_PIN: args[pinIdx + 1] } : {}),
    PORTFOLIO_KV: {
      get: async (k) => (kv.has(k) ? kv.get(k) : null),
      put: async (k, v) => { kv.set(k, String(v)); },
      delete: async (k) => { kv.delete(k); },
      list: async (opts) => ({ keys: Array.from(kv.keys()).filter((k) => !opts || !opts.prefix || k.startsWith(opts.prefix)).map((name) => ({ name })), list_complete: true })
    },
    ASSETS: {
      fetch: async (req) => {
        const url = new URL(req.url);
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith("/")) rel += "index.html";
        const file = path.join(ROOT, rel);
        if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response("Not Found", { status: 404 });
        return new Response(fs.readFileSync(file), { status: 200, headers: { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" } });
      }
    }
  };

  http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const request = new Request("http://" + (req.headers.host || "127.0.0.1:" + port) + req.url, {
        method: req.method,
        headers: req.headers,
        body: hasBody ? Buffer.concat(chunks) : undefined
      });
      const resp = await worker.fetch(request, env, { waitUntil: () => {} });
      const headers = {};
      resp.headers.forEach((v, k) => { headers[k] = v; });
      res.writeHead(resp.status, headers);
      res.end(Buffer.from(await resp.arrayBuffer()));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("dev server error: " + (err && err.stack ? err.stack : err));
    }
  }).listen(port, "127.0.0.1", () => {
    console.log(`观潮 dev server → http://127.0.0.1:${port}/  (upstream: ${mockUpstream ? "mock replay" : "disabled"})`);
  });
}

main().catch((e) => { console.error(e); process.exit(1); });
