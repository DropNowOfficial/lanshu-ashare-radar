"use strict";
(function () {
  function toTxSym(code) {
    const c = String(code || "").trim();
    if (/^(sh|sz|bj)\d{6}$/i.test(c)) return c.toLowerCase();
    if (c === "000001" || c === "000300") return "sh" + c;
    if (c === "399001" || c === "399006") return "sz" + c;
    if (/^(6|9|5)/.test(c)) return "sh" + c;
    if (/^(8|4|92)/.test(c)) return "bj" + c;
    return "sz" + c;
  }

  function toEmSecid(code) {
    const c = String(code || "").trim();
    if (c === "000001" || c === "000300") return "1." + c;
    if (c === "399001" || c === "399006") return "0." + c;
    if (/^6/.test(c)) return "1." + c;
    return "0." + c;
  }

  function injectScript(url, charset, timeoutMs) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error("timeout"));
        }
      }, timeoutMs || 4500);
      function cleanup() {
        clearTimeout(timer);
        if (s.parentNode) s.parentNode.removeChild(s);
      }
      s.src = url;
      if (charset) s.charset = charset;
      s.async = true;
      s.onload = () => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve();
        }
      };
      s.onerror = () => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error("script_error"));
        }
      };
      document.head.appendChild(s);
    });
  }

  function parseTencentQuote(sym, raw) {
    if (!raw || typeof raw !== "string") return null;
    const f = raw.split("~");
    if (f.length < 40) return null;
    const price = parseFloat(f[3]) || 0;
    const prevClose = parseFloat(f[4]) || 0;
    const open = parseFloat(f[5]) || 0;
    const vol = parseFloat(f[6]) || 0;
    const high = parseFloat(f[33]) || price;
    const low = parseFloat(f[34]) || price;
    const chg = parseFloat(f[31]);
    const pct = parseFloat(f[32]);
    const amountWan = parseFloat(f[37]) || 0;
    const turnover = parseFloat(f[38]);
    const pe = parseFloat(f[39]);
    const timeRaw = f[30] || "";
    const bids = [];
    const asks = [];
    for (let i = 0; i < 5; i++) {
      bids.push({ px: parseFloat(f[9 + i * 2]) || 0, vol: parseInt(f[10 + i * 2], 10) || 0 });
      asks.push({ px: parseFloat(f[19 + i * 2]) || 0, vol: parseInt(f[20 + i * 2], 10) || 0 });
    }
    if (price <= 0 && prevClose <= 0) return null;
    const effPrice = price > 0 ? price : prevClose;
    const effPct = Number.isFinite(pct) ? pct : (prevClose > 0 ? ((effPrice / prevClose) - 1) * 100 : 0);
    return {
      sym,
      code: f[2] || sym.slice(2),
      name: f[1] || "",
      price: +effPrice.toFixed(2),
      prevClose: +prevClose.toFixed(2),
      open: +(open > 0 ? open : effPrice).toFixed(2),
      high: +(high > 0 ? high : effPrice).toFixed(2),
      low: +(low > 0 ? low : effPrice).toFixed(2),
      chg: Number.isFinite(chg) ? +chg.toFixed(2) : +(effPrice - prevClose).toFixed(2),
      pct: +effPct.toFixed(2),
      vol,
      amountYi: +(amountWan / 10000).toFixed(2),
      turnover: Number.isFinite(turnover) ? +turnover.toFixed(2) : null,
      pe: Number.isFinite(pe) ? +pe.toFixed(2) : null,
      timeRaw,
      bids,
      asks,
      source: "腾讯实时"
    };
  }

  async function fetchBatchTencent(codes) {
    const syms = Array.from(new Set(codes.map(toTxSym)));
    const chunks = [];
    for (let i = 0; i < syms.length; i += 28) chunks.push(syms.slice(i, i + 28));
    const results = {};
    const stamp = Date.now();
    for (let c = 0; c < chunks.length; c++) {
      const part = chunks[c];
      const url = `https://qt.gtimg.cn/q=${part.join(",")}?_=${stamp}_${c}`;
      await injectScript(url, "gbk", 4500);
      part.forEach((sym) => {
        const key = "v_" + sym;
        const parsed = parseTencentQuote(sym, window[key]);
        if (parsed) results[parsed.code] = parsed;
      });
    }
    if (Object.keys(results).length === 0) throw new Error("empty_tencent");
    return results;
  }

  async function fetchBatchEastmoney(codes) {
    const secids = Array.from(new Set(codes.map(toEmSecid))).join(",");
    const cbName = "__emFeedCb_" + Date.now() + "_" + Math.floor(Math.random() * 999);
    const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f2,f3,f4,f5,f6,f8,f9,f12,f14,f15,f16,f17,f18&secids=${secids}&cb=${cbName}`;
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          delete window[cbName];
          reject(new Error("em_timeout"));
        }
      }, 4500);
      window[cbName] = function (resp) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        delete window[cbName];
        const out = {};
        const diff = resp && resp.data && Array.isArray(resp.data.diff) ? resp.data.diff : [];
        diff.forEach((item) => {
          const code = String(item.f12 || "");
          const price = parseFloat(item.f2);
          const prevClose = parseFloat(item.f18);
          if (!code || (!Number.isFinite(price) && !Number.isFinite(prevClose))) return;
          const eff = Number.isFinite(price) && price > 0 ? price : prevClose;
          out[code] = {
            sym: toTxSym(code),
            code,
            name: item.f14 || code,
            price: +eff.toFixed(2),
            prevClose: +(Number.isFinite(prevClose) ? prevClose : eff).toFixed(2),
            open: +(Number.isFinite(parseFloat(item.f17)) ? parseFloat(item.f17) : eff).toFixed(2),
            high: +(Number.isFinite(parseFloat(item.f15)) ? parseFloat(item.f15) : eff).toFixed(2),
            low: +(Number.isFinite(parseFloat(item.f16)) ? parseFloat(item.f16) : eff).toFixed(2),
            chg: Number.isFinite(parseFloat(item.f4)) ? +parseFloat(item.f4).toFixed(2) : 0,
            pct: Number.isFinite(parseFloat(item.f3)) ? +parseFloat(item.f3).toFixed(2) : 0,
            vol: parseFloat(item.f5) || 0,
            amountYi: +((parseFloat(item.f6) || 0) / 1e8).toFixed(2),
            turnover: Number.isFinite(parseFloat(item.f8)) ? +parseFloat(item.f8).toFixed(2) : null,
            pe: Number.isFinite(parseFloat(item.f9)) ? +parseFloat(item.f9).toFixed(2) : null,
            bids: [],
            asks: [],
            source: "东财备通道"
          };
        });
        if (Object.keys(out).length === 0) reject(new Error("empty_em"));
        else resolve(out);
      };
      injectScript(url, "utf-8", 4500).catch((err) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          delete window[cbName];
          reject(err);
        }
      });
    });
  }

  async function fetchBatchQuotes(codes) {
    try {
      const data = await fetchBatchTencent(codes);
      return { ok: true, provider: "腾讯实时主通道", quotes: data };
    } catch (e1) {
      try {
        const data = await fetchBatchEastmoney(codes);
        return { ok: true, provider: "东财实时备通道", quotes: data };
      } catch (e2) {
        return { ok: false, provider: "核验基线", quotes: {} };
      }
    }
  }

  async function fetchIntradayMinute(code) {
    const sym = toTxSym(code);
    const varName = "__txMin_" + sym + "_" + Date.now();
    const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${sym}&_var=${varName}`;
    await injectScript(url, "utf-8", 4500);
    const payload = window[varName];
    delete window[varName];
    const node = payload && payload.data && payload.data[sym];
    const arr = node && node.data && Array.isArray(node.data.data) ? node.data.data : [];
    const dateStr = (node && node.data && node.data.date) || "";
    const qt = node && node.qt && node.qt[sym];
    const prevClose = qt && qt[4] ? parseFloat(qt[4]) : 0;
    let cumVol = 0;
    let cumAmt = 0;
    const pts = [];
    arr.forEach((line) => {
      const p = String(line).split(" ");
      if (p.length < 3) return;
      const hhmm = p[0];
      const px = parseFloat(p[1]);
      const vTotal = parseFloat(p[2]) || 0;
      const vDelta = Math.max(0, vTotal - cumVol);
      cumVol = vTotal;
      cumAmt += px * vDelta;
      const vwap = cumVol > 0 ? cumAmt / cumVol : px;
      pts.push({
        t: hhmm.slice(0, 2) + ":" + hhmm.slice(2, 4),
        px: +px.toFixed(2),
        vwap: +vwap.toFixed(2),
        vol: vDelta
      });
    });
    return { date: dateStr, prevClose, points: pts };
  }

  async function fetchDailyKline(code, count) {
    const sym = toTxSym(code);
    const varName = "__txDay_" + sym + "_" + Date.now();
    const n = count || 120;
    const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},day,,,${n},qfq&_var=${varName}`;
    await injectScript(url, "utf-8", 5000);
    const payload = window[varName];
    delete window[varName];
    const node = payload && payload.data && payload.data[sym];
    const raw = (node && (node.qfqday || node.day)) || [];
    if (!Array.isArray(raw) || raw.length === 0) throw new Error("empty_kline");
    const bars = raw.map((r) => ({
      d: r[0],
      o: parseFloat(r[1]),
      c: parseFloat(r[2]),
      h: parseFloat(r[3]),
      l: parseFloat(r[4]),
      v: parseFloat(r[5]) || 0,
      ma5: null,
      ma20: null,
      ma50: null
    }));
    for (let i = 0; i < bars.length; i++) {
      if (i >= 4) {
        let s = 0; for (let k = i - 4; k <= i; k++) s += bars[k].c;
        bars[i].ma5 = +(s / 5).toFixed(2);
      }
      if (i >= 19) {
        let s = 0; for (let k = i - 19; k <= i; k++) s += bars[k].c;
        bars[i].ma20 = +(s / 20).toFixed(2);
      }
      if (i >= 49) {
        let s = 0; for (let k = i - 49; k <= i; k++) s += bars[k].c;
        bars[i].ma50 = +(s / 50).toFixed(2);
      }
    }
    return bars;
  }

  window.LanShuFeed = {
    toTxSym,
    fetchBatchQuotes,
    fetchIntradayMinute,
    fetchDailyKline
  };
})();
