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

  function calcBoardLimits(code, name, prevClose) {
    if (!prevClose || prevClose <= 0) return { limitUp: null, limitDown: null };
    const isIdx = ["000001", "399001", "399006", "000300"].includes(code);
    if (isIdx) return { limitUp: null, limitDown: null };
    const isSt = String(name || "").toUpperCase().includes("ST");
    const is20 = /^(300|301|688|689)/.test(code);
    const is30 = /^(8|4|92)/.test(code);
    const ratio = is30 ? 0.30 : (is20 ? 0.20 : (isSt ? 0.05 : 0.10));
    return {
      limitUp: +(prevClose * (1 + ratio)).toFixed(2),
      limitDown: +(prevClose * (1 - ratio)).toFixed(2)
    };
  }

  function parseRecentTicks(rawTickStr, prevClose) {
    if (!rawTickStr || typeof rawTickStr !== "string") return [];
    const parts = rawTickStr.split("|").filter(Boolean);
    const out = [];
    for (let i = 0; i < parts.length && out.length < 10; i++) {
      const seg = parts[i].split("/");
      if (seg.length < 4) continue;
      const t = seg[0];
      const px = parseFloat(seg[1]);
      const vol = parseInt(seg[2], 10) || 0;
      const side = seg[3]; // B = 外盘主动买, S = 内盘主动卖, M = 中性
      if (!Number.isFinite(px) || px <= 0) continue;
      out.push({
        t,
        px: +px.toFixed(2),
        vol,
        side: side === "B" ? "B" : (side === "S" ? "S" : "M"),
        vsPrev: prevClose > 0 ? +(px - prevClose).toFixed(2) : 0
      });
    }
    return out;
  }

  function parseTencentQuote(sym, raw) {
    if (!raw || typeof raw !== "string") return null;
    const f = raw.split("~");
    if (f.length < 40) return null;
    const code = f[2] || sym.slice(2);
    const name = f[1] || "";
    const price = parseFloat(f[3]) || 0;
    const prevClose = parseFloat(f[4]) || 0;
    const open = parseFloat(f[5]) || 0;
    const vol = parseFloat(f[6]) || 0; // 总手
    const outerVol = parseFloat(f[7]) || 0; // 外盘
    const innerVol = parseFloat(f[8]) || 0; // 内盘
    const high = parseFloat(f[33]) || price;
    const low = parseFloat(f[34]) || price;
    const chg = parseFloat(f[31]);
    const pct = parseFloat(f[32]);
    const amountWan = parseFloat(f[37]) || 0;
    const turnover = parseFloat(f[38]);
    const pe = parseFloat(f[39]);
    const amplitude = parseFloat(f[43]);
    const limitUpRaw = parseFloat(f[47]);
    const limitDownRaw = parseFloat(f[48]);
    const volRatio = parseFloat(f[49]);
    const avgPxRaw = parseFloat(f[51]);
    const timeRaw = f[30] || "";

    const bids = [];
    const asks = [];
    let sumBid = 0;
    let sumAsk = 0;
    for (let i = 0; i < 5; i++) {
      const bPx = parseFloat(f[9 + i * 2]) || 0;
      const bVol = parseInt(f[10 + i * 2], 10) || 0;
      const aPx = parseFloat(f[19 + i * 2]) || 0;
      const aVol = parseInt(f[20 + i * 2], 10) || 0;
      bids.push({ px: bPx, vol: bVol });
      asks.push({ px: aPx, vol: aVol });
      sumBid += bVol;
      sumAsk += aVol;
    }

    if (price <= 0 && prevClose <= 0) return null;
    const effPrice = price > 0 ? price : prevClose;
    const effPct = Number.isFinite(pct) ? pct : (prevClose > 0 ? ((effPrice / prevClose) - 1) * 100 : 0);
    const isIdx = ["000001", "399001", "399006", "000300"].includes(code);

    let avgPx = effPrice;
    if (!isIdx && Number.isFinite(avgPxRaw) && avgPxRaw > 0) {
      avgPx = avgPxRaw;
    } else if (!isIdx && vol > 0 && amountWan > 0) {
      const calcAvg = (amountWan * 10000) / (vol * 100);
      if (calcAvg >= low * 0.95 && calcAvg <= high * 1.05) avgPx = calcAvg;
    }

    const lims = calcBoardLimits(code, name, prevClose);
    const limitUp = (Number.isFinite(limitUpRaw) && limitUpRaw > 0) ? +limitUpRaw.toFixed(2) : lims.limitUp;
    const limitDown = (Number.isFinite(limitDownRaw) && limitDownRaw > 0) ? +limitDownRaw.toFixed(2) : lims.limitDown;

    const totalBook = sumBid + sumAsk;
    const committeeDiff = sumBid - sumAsk;
    const committeeRatio = totalBook > 0 ? +((committeeDiff / totalBook) * 100).toFixed(2) : null;
    const ticks = parseRecentTicks(f[29] || "", prevClose);

    return {
      sym,
      code,
      name,
      price: +effPrice.toFixed(2),
      prevClose: +prevClose.toFixed(2),
      open: +(open > 0 ? open : effPrice).toFixed(2),
      high: +(high > 0 ? high : effPrice).toFixed(2),
      low: +(low > 0 ? low : effPrice).toFixed(2),
      avgPx: +avgPx.toFixed(2),
      chg: Number.isFinite(chg) ? +chg.toFixed(2) : +(effPrice - prevClose).toFixed(2),
      pct: +effPct.toFixed(2),
      amplitude: Number.isFinite(amplitude) ? +amplitude.toFixed(2) : (prevClose > 0 ? +(((high - low) / prevClose) * 100).toFixed(2) : 0),
      vol,
      outerVol,
      innerVol,
      volRatio: (Number.isFinite(volRatio) && volRatio > 0) ? +volRatio.toFixed(2) : null,
      amountYi: +(amountWan / 10000).toFixed(2),
      turnover: Number.isFinite(turnover) ? +turnover.toFixed(2) : null,
      pe: Number.isFinite(pe) ? +pe.toFixed(2) : null,
      limitUp,
      limitDown,
      committeeDiff,
      committeeRatio,
      timeRaw,
      bids,
      asks,
      ticks,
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
    const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f2,f3,f4,f5,f6,f7,f8,f9,f10,f12,f14,f15,f16,f17,f18&secids=${secids}&cb=${cbName}`;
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
          const effPrev = Number.isFinite(prevClose) ? prevClose : eff;
          const lims = calcBoardLimits(code, item.f14 || "", effPrev);
          const vol = parseFloat(item.f5) || 0;
          const amt = parseFloat(item.f6) || 0;
          const isIdx = ["000001", "399001", "399006", "000300"].includes(code);
          const avgPx = (!isIdx && vol > 0 && amt > 0) ? +(amt / (vol * 100)).toFixed(2) : +eff.toFixed(2);
          out[code] = {
            sym: toTxSym(code),
            code,
            name: item.f14 || code,
            price: +eff.toFixed(2),
            prevClose: +effPrev.toFixed(2),
            open: +(Number.isFinite(parseFloat(item.f17)) ? parseFloat(item.f17) : eff).toFixed(2),
            high: +(Number.isFinite(parseFloat(item.f15)) ? parseFloat(item.f15) : eff).toFixed(2),
            low: +(Number.isFinite(parseFloat(item.f16)) ? parseFloat(item.f16) : eff).toFixed(2),
            avgPx,
            chg: Number.isFinite(parseFloat(item.f4)) ? +parseFloat(item.f4).toFixed(2) : +(eff - effPrev).toFixed(2),
            pct: Number.isFinite(parseFloat(item.f3)) ? +parseFloat(item.f3).toFixed(2) : 0,
            amplitude: Number.isFinite(parseFloat(item.f7)) ? +parseFloat(item.f7).toFixed(2) : 0,
            vol,
            outerVol: 0,
            innerVol: 0,
            volRatio: Number.isFinite(parseFloat(item.f10)) ? +parseFloat(item.f10).toFixed(2) : null,
            amountYi: +(amt / 1e8).toFixed(2),
            turnover: Number.isFinite(parseFloat(item.f8)) ? +parseFloat(item.f8).toFixed(2) : null,
            pe: Number.isFinite(parseFloat(item.f9)) ? +parseFloat(item.f9).toFixed(2) : null,
            limitUp: lims.limitUp,
            limitDown: lims.limitDown,
            committeeDiff: 0,
            committeeRatio: null,
            bids: [],
            asks: [],
            ticks: [],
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
    const rawDate = String((node && node.data && node.data.date) || "");
    const dateStr = rawDate.length === 8 ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : (rawDate || "2026-12-08");
    const qt = node && node.qt && node.qt[sym];
    const prevClose = qt && qt[4] ? parseFloat(qt[4]) : 0;
    let cumVol = 0;
    let cumAmt = 0;
    let lastPx = prevClose;
    const pts = [];
    arr.forEach((line, idx) => {
      const p = String(line).trim().split(/\s+/);
      if (p.length < 2) return;
      const hhmm = p[0];
      const px = parseFloat(p[1]);
      if (!Number.isFinite(px) || px <= 0) return;
      const vTotal = p.length >= 3 ? (parseFloat(p[2]) || 0) : 0;
      const vDelta = idx === 0 ? vTotal : Math.max(0, vTotal - cumVol);
      cumVol = vTotal;
      cumAmt += px * (vDelta > 0 ? vDelta : 1);
      const vwap = cumVol > 0 ? (p.length >= 4 && parseFloat(p[3]) > 0 ? (parseFloat(p[3]) / (cumVol * 100)) : (cumAmt / Math.max(1, cumVol))) : px;
      const cleanVwap = (vwap > px * 1.25 || vwap < px * 0.75) ? (cumAmt / Math.max(1, cumVol)) : vwap;
      const dir = px > lastPx ? 1 : (px < lastPx ? -1 : 0);
      lastPx = px;
      pts.push({
        t: hhmm.length >= 4 ? (hhmm.slice(0, 2) + ":" + hhmm.slice(2, 4)) : hhmm,
        px: +px.toFixed(2),
        vwap: +cleanVwap.toFixed(2),
        vol: Math.round(vDelta),
        dir
      });
    });
    return { date: dateStr, prevClose, points: pts, live: true };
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
    const isIdx = ["000001", "399001", "399006", "000300"].includes(String(code));
    const bars = raw.map((r) => ({
      d: r[0],
      o: parseFloat(r[1]),
      c: parseFloat(r[2]),
      h: parseFloat(r[3]),
      l: parseFloat(r[4]),
      v: parseFloat(r[5]) || 0,
      ma5: null,
      ma10: null,
      ma20: null,
      ma50: null,
      ma60: null
    }));
    for (let i = 0; i < bars.length; i++) {
      if (i >= 4) {
        let s = 0; for (let k = i - 4; k <= i; k++) s += bars[k].c;
        bars[i].ma5 = +(s / 5).toFixed(2);
      }
      if (i >= 9) {
        let s = 0; for (let k = i - 9; k <= i; k++) s += bars[k].c;
        bars[i].ma10 = +(s / 10).toFixed(2);
      }
      if (i >= 19) {
        let s = 0; for (let k = i - 19; k <= i; k++) s += bars[k].c;
        bars[i].ma20 = +(s / 20).toFixed(2);
      }
      if (i >= 49) {
        let s = 0; for (let k = i - 49; k <= i; k++) s += bars[k].c;
        bars[i].ma50 = +(s / 50).toFixed(2);
      }
      if (isIdx && i >= 59) {
        let s = 0; for (let k = i - 59; k <= i; k++) s += bars[k].c;
        bars[i].ma60 = +(s / 60).toFixed(2);
      }
    }
    return bars;
  }

  window.LanShuFeed = {
    toTxSym,
    injectScript,
    calcBoardLimits,
    fetchBatchQuotes,
    fetchIntradayMinute,
    fetchDailyKline
  };
})();
