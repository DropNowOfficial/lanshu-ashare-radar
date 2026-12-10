"use strict";
(function (root, factory) {
  const api = factory();
  root.LanShuLedger = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const RATE_SCALE = 100000000n; // 1e8 rational scale

  function mulDivHalfUp(num, mul, div) {
    const n = BigInt(Math.trunc(Number(num))) * BigInt(Math.trunc(Number(mul)));
    const d = BigInt(Math.trunc(Number(div)));
    if (d <= 0n) throw new RangeError("div must be positive");
    if (n >= 0n) {
      return Number((n * 2n + d) / (2n * d));
    }
    return -Number(((-n) * 2n + d) / (2n * d));
  }

  function yuanToCents(yuan) {
    if (yuan === null || yuan === undefined || yuan === "") return 0;
    const s = typeof yuan === "number" ? yuan.toFixed(6) : String(yuan).trim();
    const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return 0;
    const micro = BigInt(m[2]) * 1000000n + BigInt((m[3] || "").padEnd(6, "0").slice(0, 6));
    const cents = Number((micro * 2n + 10000n) / 20000n);
    return m[1] === "-" ? -cents : cents;
  }

  function centsToYuanNum(cents) {
    if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return null;
    return +(Number(cents) / 100).toFixed(2);
  }

  function centsToYuanStr(cents, digits) {
    const d = digits === undefined ? 2 : digits;
    if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return "--";
    return (Number(cents) / 100).toFixed(d);
  }

  function getBoardProfile(code, name, forceSt) {
    const c = String(code || "").trim();
    const nm = String(name || "").trim();
    const isSt = Boolean(forceSt || /ST/i.test(nm) || c === "000877" || c === "688121");
    const isEtf = /^(51|56|58|159)/.test(c);

    if (/^(688|689)/.test(c)) {
      return {
        board: "STAR",
        market: "SH",
        label: isSt ? "科创板ST(±20%)" : "科创板(±20%)",
        limitBps: 2000,
        cageBps: 200,
        minBuyQty: 200,
        buyStep: 1,
        oddThreshold: 200,
        maxLimitOrderQty: 100000,
        isSt: isSt,
        isEtf: false
      };
    }
    if (/^(300|301|302)/.test(c)) {
      return {
        board: "CHINEXT",
        market: "SZ",
        label: isSt ? "创业板ST(±20%)" : "创业板(±20%)",
        limitBps: 2000,
        cageBps: 200,
        minBuyQty: 100,
        buyStep: 100,
        oddThreshold: 100,
        maxLimitOrderQty: 300000,
        isSt: isSt,
        isEtf: false
      };
    }
    if (/^(920|83|87|43)/.test(c)) {
      return {
        board: "BSE",
        market: "BJ",
        label: isSt ? "北交所ST(±30%)" : "北交所(±30%)",
        limitBps: 3000,
        cageBps: 500,
        minBuyQty: 100,
        buyStep: 1,
        oddThreshold: 100,
        maxLimitOrderQty: 1000000,
        isSt: isSt,
        isEtf: false
      };
    }
    const market = /^(6|5)/.test(c) ? "SH" : "SZ";
    return {
      board: "MAIN",
      market: market,
      // 2026-07-06 Main Board ST/*ST limit unified to ±10%
      label: isSt ? "主板ST新规(±10%)" : (isEtf ? "场内ETF(±10%)" : "主板(±10%)"),
      limitBps: 1000,
      cageBps: 200,
      minBuyQty: 100,
      buyStep: 100,
      oddThreshold: 100,
      maxLimitOrderQty: 1000000,
      isSt: isSt,
      isEtf: isEtf
    };
  }

  function calcPriceLimitsCents(prevCloseCents, profile) {
    const prev = Math.max(1, Math.round(Number(prevCloseCents) || 0));
    const bps = profile && profile.limitBps ? profile.limitBps : 1000;
    const upCents = mulDivHalfUp(prev, 10000 + bps, 10000);
    const downCents = Math.max(1, mulDivHalfUp(prev, 10000 - bps, 10000));
    return { upCents: upCents, downCents: downCents };
  }

  function calcPriceCageCents(refPriceCents, limits, profile) {
    const ref = Math.max(1, Math.round(Number(refPriceCents) || 0));
    const cageBps = profile && profile.cageBps ? profile.cageBps : 200;
    const pctUp = mulDivHalfUp(ref, 10000 + cageBps, 10000);
    const tenTickUp = ref + 10; // +0.10 yuan
    const rawCeil = Math.max(pctUp, tenTickUp);

    const pctDown = mulDivHalfUp(ref, 10000 - cageBps, 10000);
    const tenTickDown = Math.max(1, ref - 10); // -0.10 yuan
    const rawFloor = Math.min(pctDown, tenTickDown);

    return {
      ceilCents: limits ? Math.min(limits.upCents, rawCeil) : rawCeil,
      floorCents: limits ? Math.max(limits.downCents, rawFloor) : rawFloor
    };
  }

  function calcAshareFeesCents(opts) {
    const side = opts.side === "SELL" ? "SELL" : "BUY";
    const profile = opts.profile || getBoardProfile(opts.code, opts.name, opts.isSt);
    const priceCents = Math.max(0, Math.round(Number(opts.priceCents) || 0));
    const shares = Math.max(0, Math.round(Number(opts.shares) || 0));
    const commRate = Number.isFinite(Number(opts.commRate)) && Number(opts.commRate) >= 0 ? Number(opts.commRate) : 0.00025;
    const waiveMin5 = Boolean(opts.waiveMin5);
    const minCommCents = waiveMin5 ? 0 : (opts.minCommCents !== undefined ? opts.minCommCents : 500);
    const stampDutyRate = profile.isEtf ? 0 : (opts.stampDutyRate !== undefined ? opts.stampDutyRate : 0.0005);
    const transferFeeRate = profile.isEtf ? 0 : (opts.transferFeeRate !== undefined ? opts.transferFeeRate : 0.00001);
    const separateSzTransfer = Boolean(opts.separateSzTransfer);

    const grossBig = BigInt(priceCents) * BigInt(shares);
    const grossCents = Number(grossBig);
    if (grossCents <= 0) {
      return {
        grossCents: 0,
        commissionCents: 0,
        stampDutyCents: 0,
        transferFeeCents: 0,
        totalFeeCents: 0,
        buyTotalCostCents: 0,
        sellNetProceedsCents: 0,
        hitMin5: false,
        effectiveCommBps: 0
      };
    }

    const rawComm = mulDivHalfUp(grossCents, Math.round(commRate * 1e8), 100000000);
    const commissionCents = Math.max(minCommCents, rawComm);
    const hitMin5 = !waiveMin5 && rawComm < minCommCents;
    const stampDutyCents = side === "SELL" && stampDutyRate > 0
      ? mulDivHalfUp(grossCents, Math.round(stampDutyRate * 1e8), 100000000)
      : 0;
    const hasTransfer = !profile.isEtf && (profile.market === "SH" || profile.market === "BJ" || (profile.market === "SZ" && separateSzTransfer));
    const transferFeeCents = hasTransfer
      ? mulDivHalfUp(grossCents, Math.round(transferFeeRate * 1e8), 100000000)
      : 0;
    const totalFeeCents = commissionCents + stampDutyCents + transferFeeCents;

    return {
      grossCents: grossCents,
      commissionCents: commissionCents,
      stampDutyCents: stampDutyCents,
      transferFeeCents: transferFeeCents,
      totalFeeCents: totalFeeCents,
      buyTotalCostCents: grossCents + totalFeeCents,
      sellNetProceedsCents: grossCents - totalFeeCents,
      hitMin5: hitMin5,
      effectiveCommBps: +(commissionCents / grossCents * 10000).toFixed(1)
    };
  }

  function validateOrder(params) {
    const side = params.side === "SELL" ? "SELL" : "BUY";
    const profile = getBoardProfile(params.code, params.name, params.isSt);
    const orderType = params.orderType || "LIMIT";
    const errors = [];
    const warnings = [];

    const rawPriceStr = String(params.priceInput !== undefined ? params.priceInput : (params.priceCents / 100));
    if (/\.\d{3,}/.test(rawPriceStr.trim())) {
      errors.push("A股最小报价单位为 0.01 元（分），不支持三位及以上小数。");
    }

    const priceCents = params.priceCents !== undefined ? Math.round(Number(params.priceCents)) : yuanToCents(params.priceInput);
    const shares = Math.round(Number(params.shares) || 0);
    const prevCloseCents = Math.max(1, Math.round(Number(params.prevCloseCents) || priceCents || 100));
    const refPriceCents = Math.max(1, Math.round(Number(params.refPriceCents) || priceCents || prevCloseCents));
    const limits = calcPriceLimitsCents(prevCloseCents, profile);
    const cage = calcPriceCageCents(refPriceCents, limits, profile);

    if (profile.isSt && orderType === "MARKET") {
      errors.push("风险警示股票（ST/*ST）按交易所规定禁止申报市价委托，请使用限价委托。");
    }
    if (priceCents <= 0) {
      errors.push("申报价格必须大于 0.00 元。");
    } else {
      if (priceCents > limits.upCents || priceCents < limits.downCents) {
        errors.push(`申报价 ${centsToYuanStr(priceCents)} 超出当日涨跌停范围 [${centsToYuanStr(limits.downCents)}, ${centsToYuanStr(limits.upCents)}]（${profile.label}）。`);
      } else if (params.enforceCage !== false && orderType === "LIMIT") {
        if (side === "BUY" && priceCents > cage.ceilCents) {
          errors.push(`买单申报价 ${centsToYuanStr(priceCents)} 超出连续竞价价格笼子上限 ${centsToYuanStr(cage.ceilCents)}（基准价 ${centsToYuanStr(refPriceCents)} 的 +${profile.cageBps / 100}% 或 +0.10元孰宽），交易所将直接作废单。`);
        }
        if (side === "SELL" && priceCents < cage.floorCents) {
          errors.push(`卖单申报价 ${centsToYuanStr(priceCents)} 低于连续竞价价格笼子下限 ${centsToYuanStr(cage.floorCents)}（基准价 ${centsToYuanStr(refPriceCents)} 的 -${profile.cageBps / 100}% 或 -0.10元孰宽），交易所将直接作废单。`);
        }
      }
    }

    if (!Number.isInteger(shares) || shares <= 0) {
      errors.push("委托股数必须为大于 0 的整数。");
    } else if (shares > profile.maxLimitOrderQty) {
      errors.push(`${profile.label} 单笔限价申报上限为 ${profile.maxLimitOrderQty.toLocaleString()} 股。`);
    } else if (side === "BUY") {
      if (shares < profile.minBuyQty) {
        errors.push(`${profile.label} 单笔买入最低 ${profile.minBuyQty} 股起。`);
      } else if (profile.buyStep > 1 && shares % profile.buyStep !== 0) {
        errors.push(`${profile.label} 买入股数须为 ${profile.buyStep} 股的整数倍。`);
      }
      const dailyBought = Math.max(0, Math.round(Number(params.dailyBoughtShares) || 0));
      if (profile.isSt && dailyBought + shares > 500000) {
        errors.push("风险警示股票单账户单日累计买入不得超过 500,000 股。");
      }
    } else {
      const avail = Math.max(0, Math.round(Number(params.availableShares) || 0));
      const locked = Math.max(0, Math.round(Number(params.lockedBuyShares) || 0));
      if (shares > avail) {
        if (shares <= avail + locked && locked > 0) {
          errors.push(`触发 T+1 交收限制：当前可用老仓 ${avail} 股，今日新买入的 ${locked} 股需待下一交易日清算后方可卖出。`);
        } else {
          errors.push(`可卖股数不足：请求卖出 ${shares} 股，当前可卖老仓为 ${avail} 股。`);
        }
      } else {
        if (avail < profile.oddThreshold && shares !== avail) {
          errors.push(`零股一次性清仓规则：当前可卖余额 ${avail} 股低于 ${profile.oddThreshold} 股，须一次性全部申报卖出。`);
        } else if (avail >= profile.oddThreshold) {
          if (profile.buyStep === 1) {
            if (shares < profile.oddThreshold) {
              errors.push(`${profile.label} 单笔卖出不得低于 ${profile.oddThreshold} 股（余额不足 ${profile.oddThreshold} 股时须一次性清出）。`);
            }
          } else {
            const odd = avail % 100;
            if (shares % 100 !== 0 && shares !== avail && shares % 100 !== odd) {
              errors.push(`主板/创业板零股（${odd} 股）不得拆分卖出，请申报 100 股整数倍或连同 ${odd} 股零头一次性卖出。`);
            }
          }
        }
      }
    }

    const feeConfig = params.feeConfig || {};
    const feePreview = calcAshareFeesCents({
      side: side,
      profile: profile,
      priceCents: Math.max(0, priceCents),
      shares: Math.max(0, shares),
      commRate: feeConfig.commRate,
      waiveMin5: feeConfig.waiveMin5,
      separateSzTransfer: feeConfig.separateSzTransfer
    });

    if (feePreview.hitMin5 && shares > 0 && priceCents > 0) {
      const padPerShare = (feePreview.totalFeeCents / shares / 100).toFixed(3);
      warnings.push(`单笔成交 ¥${centsToYuanStr(feePreview.grossCents)} 未满 2 万元免五线，触发 ¥5.00 保底佣金（等效单边佣金万 ${(feePreview.effectiveCommBps).toFixed(1)}，每股摊入税费 ¥${padPerShare}；建议合并 ≥300 股并在尾盘 14:45 后确认以降低碎单损耗与 T+1 锁仓风险）。`);
    }
    if (side === "BUY" && priceCents === limits.upCents) {
      warnings.push("当前申报价为涨停价：实盘封板时买单将排入买一封单队列尾部，成交换手不足时可能全天排板未成交。");
    }

    return {
      ok: errors.length === 0,
      errors: errors,
      warnings: warnings,
      feePreview: feePreview,
      limits: limits,
      cage: cage,
      boardProfile: profile,
      priceCents: priceCents,
      shares: shares
    };
  }

  function calcBreakEvenCentsForPool(targetPoolCents, totalShares, code, name, feeConfig) {
    if (totalShares <= 0) return null;
    if (targetPoolCents <= 0) return 0;
    const profile = getBoardProfile(code, name, false);
    const cfg = feeConfig || {};
    const minComm = cfg.waiveMin5 ? 0 : 500;
    const commRate = Number.isFinite(Number(cfg.commRate)) ? Number(cfg.commRate) : 0.00025;
    const propTax = (profile.isEtf ? 0 : 0.0005) + (!profile.isEtf && (profile.market === "SH" || profile.market === "BJ" || cfg.separateSzTransfer) ? 0.00001 : 0);

    let p = Math.max(
      1,
      Math.min(
        Math.floor((targetPoolCents + minComm) / (totalShares * (1 - propTax))),
        Math.floor(targetPoolCents / (totalShares * (1 - propTax - commRate)))
      ) - 2
    );
    let guard = 0;
    while (guard < 5000) {
      const f = calcAshareFeesCents({
        side: "SELL",
        profile: profile,
        priceCents: p,
        shares: totalShares,
        commRate: commRate,
        waiveMin5: cfg.waiveMin5,
        separateSzTransfer: cfg.separateSzTransfer
      });
      if (f.sellNetProceedsCents >= targetPoolCents) break;
      p++;
      guard++;
    }
    return p;
  }

  function buildXuJiDefaultHolding() {
    // User's exact 3 fills: 100 @ 26.42 + 100 @ 26.15 + 100 @ 26.15 -> bare avg 26.24, + 3*5.00 min5 comm = 7,887.00 yuan = 26.29/sh
    const lots = [
      { id: "lot-xj-1", ts: "2026-12-08 09:42", type: "BUY", shares: 100, priceCents: 2642, feeCents: 500, totalCents: 264700, note: "提醒位首笔试错买入（触发¥5保底佣金）" },
      { id: "lot-xj-2", ts: "2026-12-08 10:38", type: "BUY", shares: 100, priceCents: 2615, feeCents: 500, totalCents: 262000, note: "回踩 26.15 元第一笔加仓（触发¥5保底佣金）" },
      { id: "lot-xj-3", ts: "2026-12-08 14:22", type: "BUY", shares: 100, priceCents: 2615, feeCents: 500, totalCents: 262000, note: "回踩 26.15 元第二笔加仓（触发¥5保底佣金）" }
    ];
    return {
      code: "000400",
      name: "许继电气",
      shares: 300,
      availableShares: 300,
      lockedBuyShares: 0,
      cost: 26.29,
      bareAvgYuan: 26.24,
      mwaCostPoolCents: 788700,
      cycleBuyCostCents: 788700,
      cycleSellNetCents: 0,
      cycleDivNetCents: 0,
      realizedPnlCents: 0,
      symbolUpdatedAt: "2026-12-08T17:15:02.701Z",
      note: "3笔100股碎单含3×¥5底佣垫高+0.05元/股至26.29元（整笔保本26.32元）",
      lots: lots
    };
  }

  function buildJinTangLangDefaultHolding() {
    return {
      code: "002081",
      name: "金螳螂",
      shares: 2000,
      availableShares: 2000,
      lockedBuyShares: 0,
      cost: 4.48,
      bareAvgYuan: 4.48,
      mwaCostPoolCents: 896000,
      cycleBuyCostCents: 896000,
      cycleSellNetCents: 0,
      cycleDivNetCents: 0,
      realizedPnlCents: 0,
      symbolUpdatedAt: "2026-12-08T17:15:02.701Z",
      note: "默认记忆持仓 · 建筑装饰公装龙头（券商成本锚点 4.48 元）",
      lots: [
        { id: "lot-jtl-1", ts: "2026-12-05 14:50", type: "ANCHOR", shares: 2000, priceCents: 448, feeCents: 500, totalCents: 896000, note: "初始记忆底仓 2,000 股 @ 4.48 元（含佣金校准锚点）" }
      ]
    };
  }

  function createDefaultHoldings() {
    return [buildJinTangLangDefaultHolding(), buildXuJiDefaultHolding()].map((h) => carryPodFields(h, h));
  }

  function syncLegacyFields(h, feeConfig) {
    const sh = Math.max(0, Math.round(Number(h.shares) || 0));
    h.shares = sh;
    h.totalShares = sh;
    h.buyCostPoolCents = h.mwaCostPoolCents;
    if (sh > 0) {
      const mwaCentsPerShare = mulDivHalfUp(h.mwaCostPoolCents, 1, sh);
      h.cost = +(mwaCentsPerShare / 100).toFixed(2);
    } else {
      h.cost = 0;
    }
    return h;
  }

  function normalizeLotItem(lot, idx, code) {
    if (!lot || typeof lot !== "object") return null;
    let type = String(lot.type || "BUY").toUpperCase();
    if (type === "TRADE") {
      type = String(lot.side || "BUY").toUpperCase() === "SELL" ? "SELL" : "BUY";
    } else if (type === "MANUAL_ANCHOR") {
      type = "ANCHOR";
    }
    const shares = Math.max(0, Math.round(Number(lot.shares !== undefined ? lot.shares : lot.qty) || 0));
    const priceCents = Number.isFinite(Number(lot.priceCents))
      ? Math.round(Number(lot.priceCents))
      : yuanToCents(lot.price || 0);
    const feeCents = Number.isFinite(Number(lot.feeCents))
      ? Math.round(Number(lot.feeCents))
      : (Number.isFinite(Number(lot.fees && lot.fees.totalFeeCents)) ? Math.round(Number(lot.fees.totalFeeCents)) : 0);
    const rawTotal = lot.totalCents !== undefined ? lot.totalCents : lot.netCashCents;
    const totalCents = Number.isFinite(Number(rawTotal))
      ? Math.abs(Math.round(Number(rawTotal)))
      : (type === "SELL" ? Math.max(0, shares * priceCents - feeCents) : (shares * priceCents + feeCents));
    return {
      id: lot.id || ("lot-" + code + "-" + idx),
      ts: lot.ts || lot.time || "历史分笔",
      type: type,
      shares: shares,
      priceCents: priceCents,
      feeCents: feeCents,
      totalCents: totalCents,
      note: lot.note || ""
    };
  }

  // V10 双舱：pod 与扩展字段随持仓记录走到底，任何归一化路径都不得丢（旧记录默认 SWING）。
  const POD_SWING = "SWING";
  const POD_VALUE = "VALUE_CRISIS";
  function normalizePod(v) {
    return v === POD_VALUE ? POD_VALUE : POD_SWING;
  }
  function carryPodFields(out, raw) {
    if (!out) return out;
    out.pod = normalizePod(raw && raw.pod);
    if (raw && Number.isFinite(Number(raw.hardStop)) && Number(raw.hardStop) > 0) out.hardStop = Number(raw.hardStop);
    if (raw && raw.pyramid && typeof raw.pyramid === "object") out.pyramid = raw.pyramid;
    if (raw && typeof raw.contractId === "string" && raw.contractId) out.contractId = raw.contractId;
    return out;
  }
  function normalizeHoldingRecord(raw) {
    return carryPodFields(normalizeHoldingCore(raw), raw);
  }
  function normalizeHoldingCore(raw) {
    if (!raw || !raw.code) return null;
    const codeMatch = String(raw.code).trim().match(/\d{6}/);
    const code = codeMatch ? codeMatch[0] : String(raw.code).trim();
    const rawSharesVal = raw.shares !== undefined ? raw.shares : raw.totalShares;
    const shares = Math.max(0, Math.round(Number(rawSharesVal) || 0));
    const rawCostVal = raw.cost !== undefined ? raw.cost : (Number.isFinite(Number(raw.mwaCostCents)) ? Number(raw.mwaCostCents) / 100 : 0);
    const rawCost = Number.isFinite(Number(rawCostVal)) && Number(rawCostVal) > 0 ? Number(rawCostVal) : 0;

    // 无分笔明细的旧记录不再被内置默认整条替换（红线 1）：成本、已实现盈亏、可用股数、备注一律保留。
    // 只有股数与成本和券商核对过的分笔完全一致时，才补上那几笔明细。
    let rawLots = Array.isArray(raw.lots) ? raw.lots : [];
    if (!rawLots.length && code === "000400" && shares === 300 && Math.abs(rawCost - 26.29) < 0.005) rawLots = buildXuJiDefaultHolding().lots;
    if (!rawLots.length && code === "002081" && shares === 2000 && Math.abs(rawCost - 4.48) < 0.005) rawLots = buildJinTangLangDefaultHolding().lots || [];

    const normLots = rawLots.map((item, idx) => normalizeLotItem(item, idx, code)).filter(Boolean).slice(-50);

    let poolFromRaw = null;
    if (Number.isFinite(Number(raw.mwaCostPoolCents)) && Number(raw.mwaCostPoolCents) >= 0) {
      poolFromRaw = Math.round(Number(raw.mwaCostPoolCents));
    } else if (Number.isFinite(Number(raw.buyCostPoolCents)) && Number(raw.buyCostPoolCents) >= 0) {
      poolFromRaw = Math.round(Number(raw.buyCostPoolCents));
    } else if (normLots.length > 0 && normLots.every((l) => l.type === "BUY" || l.type === "ANCHOR")) {
      const lotShares = normLots.reduce((acc, l) => (l.type === "ANCHOR" ? l.shares : acc + l.shares), 0);
      if (lotShares === shares) {
        poolFromRaw = normLots.reduce((acc, l) => (l.type === "ANCHOR" ? l.totalCents : acc + l.totalCents), 0);
      }
    }
    if (poolFromRaw === null) {
      poolFromRaw = Math.round(shares * yuanToCents(rawCost));
    }

    const lockedRaw = raw.lockedBuyShares !== undefined ? raw.lockedBuyShares : raw.t1LockedShares;
    const locked = Math.max(0, Math.min(shares, Math.round(Number(lockedRaw) || 0)));
    const avail = Number.isFinite(Number(raw.availableShares))
      ? Math.max(0, Math.min(shares - locked, Math.round(Number(raw.availableShares))))
      : (shares - locked);

    let cycleBuy = Number.isFinite(Number(raw.cycleBuyCostCents)) ? Math.round(Number(raw.cycleBuyCostCents)) : poolFromRaw;
    let cycleSell = Number.isFinite(Number(raw.cycleSellNetCents)) ? Math.round(Number(raw.cycleSellNetCents)) : 0;
    if (!Number.isFinite(Number(raw.cycleBuyCostCents)) && Number.isFinite(Number(raw.netCashOutflowCents))) {
      const netOut = Math.round(Number(raw.netCashOutflowCents));
      if (netOut <= cycleBuy) {
        cycleSell = Math.max(0, cycleBuy - netOut);
      } else {
        cycleBuy = netOut;
      }
    }

    const h = {
      code: code,
      name: String(raw.name || code),
      shares: shares,
      totalShares: shares,
      availableShares: avail,
      lockedBuyShares: shares - avail,
      cost: rawCost,
      mwaCostPoolCents: poolFromRaw,
      buyCostPoolCents: poolFromRaw,
      cycleBuyCostCents: cycleBuy,
      cycleSellNetCents: cycleSell,
      cycleDivNetCents: Number.isFinite(Number(raw.cycleDivNetCents)) ? Math.round(Number(raw.cycleDivNetCents)) : 0,
      realizedPnlCents: Number.isFinite(Number(raw.realizedPnlCents)) ? Math.round(Number(raw.realizedPnlCents)) : 0,
      symbolUpdatedAt: raw.symbolUpdatedAt || raw.updatedAt || new Date().toISOString(),
      note: raw.note || "记忆持仓",
      lots: normLots.length > 0 ? normLots : (
        shares > 0 ? [{
          id: "lot-init-" + code,
          ts: "初始锚点",
          type: "ANCHOR",
          shares: shares,
          priceCents: yuanToCents(rawCost),
          feeCents: 0,
          totalCents: poolFromRaw,
          note: "券商持仓成本锚点"
        }] : []
      )
    };
    return syncLegacyFields(h);
  }

  function applyTradeToHolding(rawHolding, trade) {
    const h = normalizeHoldingRecord(rawHolding);
    const side = trade.side === "SELL" ? "SELL" : "BUY";
    const priceCents = Math.round(Number(trade.priceCents));
    const qty = Math.round(Number(trade.shares));
    const feeCfg = trade.feeConfig || {};
    const fees = calcAshareFeesCents({
      side: side,
      code: h.code,
      name: h.name,
      priceCents: priceCents,
      shares: qty,
      commRate: feeCfg.commRate,
      waiveMin5: feeCfg.waiveMin5,
      separateSzTransfer: feeCfg.separateSzTransfer
    });
    const ts = trade.ts || new Date().toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit" });

    if (side === "BUY") {
      if (h.shares === 0) {
        h.mwaCostPoolCents = 0;
        h.cycleBuyCostCents = 0;
        h.cycleSellNetCents = 0;
        h.cycleDivNetCents = 0;
      }
      h.shares += qty;
      h.lockedBuyShares += qty;
      h.mwaCostPoolCents += fees.buyTotalCostCents;
      h.cycleBuyCostCents += fees.buyTotalCostCents;
      h.lots.push({
        id: "lot-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        ts: ts,
        type: "BUY",
        shares: qty,
        priceCents: priceCents,
        feeCents: fees.totalFeeCents,
        totalCents: fees.buyTotalCostCents,
        note: trade.note || (fees.hitMin5 ? "分笔加仓（含¥5保底佣金 · T+1锁仓）" : "分笔加仓（T+1当日锁仓）")
      });
    } else {
      if (qty > h.availableShares) {
        throw new RangeError("卖出股数超过 T+1 可用老仓");
      }
      const removedCost = qty === h.shares
        ? h.mwaCostPoolCents
        : mulDivHalfUp(h.mwaCostPoolCents, qty, h.shares);
      h.mwaCostPoolCents -= removedCost;
      h.realizedPnlCents += (fees.sellNetProceedsCents - removedCost);
      h.shares -= qty;
      h.availableShares -= qty;
      h.cycleSellNetCents += fees.sellNetProceedsCents;
      h.lots.push({
        id: "lot-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        ts: ts,
        type: "SELL",
        shares: qty,
        priceCents: priceCents,
        feeCents: fees.totalFeeCents,
        totalCents: fees.sellNetProceedsCents,
        note: trade.note || "分笔减仓（已扣印花税与佣金）"
      });
      if (h.shares === 0) {
        h.mwaCostPoolCents = 0;
        h.availableShares = 0;
        h.lockedBuyShares = 0;
      }
    }
    h.lots = h.lots.slice(-50);
    h.symbolUpdatedAt = new Date().toISOString();
    syncLegacyFields(h, feeCfg);
    return { holding: h, fees: fees };
  }

  function calibrateHoldingManual(rawHolding, opts) {
    const h = normalizeHoldingRecord(rawHolding);
    const newShares = opts.newShares !== undefined ? Math.max(0, Math.round(Number(opts.newShares))) : h.shares;
    const newCostCents = opts.newCostCents !== undefined
      ? Math.max(0, Math.round(Number(opts.newCostCents)))
      : (opts.newCostYuan !== undefined ? Math.max(0, yuanToCents(opts.newCostYuan)) : yuanToCents(h.cost));
    const anchorPool = Number(BigInt(newShares) * BigInt(newCostCents));

    h.shares = newShares;
    h.availableShares = newShares;
    h.lockedBuyShares = 0;
    h.mwaCostPoolCents = anchorPool;
    h.cycleBuyCostCents = anchorPool;
    h.cycleSellNetCents = 0;
    h.cycleDivNetCents = 0;
    h.lots.push({
      id: "lot-cal-" + Date.now(),
      ts: opts.ts || "手动校准",
      type: "ANCHOR",
      shares: newShares,
      priceCents: newCostCents,
      feeCents: 0,
      totalCents: anchorPool,
      note: opts.note || `手动对齐券商交割单：${newShares} 股 @ ${(newCostCents / 100).toFixed(2)} 元`
    });
    h.lots = h.lots.slice(-50);
    h.symbolUpdatedAt = new Date().toISOString();
    return syncLegacyFields(h);
  }

  function settleHoldingT1(rawHolding) {
    const h = normalizeHoldingRecord(rawHolding);
    if (h.lockedBuyShares > 0) {
      h.availableShares += h.lockedBuyShares;
      h.lockedBuyShares = 0;
      h.symbolUpdatedAt = new Date().toISOString();
    }
    return h;
  }

  function computeHoldingMetrics(rawHolding, markPriceYuan, feeConfig) {
    const h = normalizeHoldingRecord(rawHolding);
    const sh = h.shares;
    const markCents = yuanToCents(markPriceYuan);
    const marketValueCents = Number(BigInt(sh) * BigInt(markCents));
    const dilutedPoolCents = h.cycleBuyCostCents - h.cycleSellNetCents - h.cycleDivNetCents;

    const mwaUnitCents = sh > 0 ? mulDivHalfUp(h.mwaCostPoolCents, 1, sh) : null;
    const dilutedUnitCents = sh > 0 ? mulDivHalfUp(dilutedPoolCents, 1, sh) : null;
    const breakEvenDilutedCents = sh > 0 ? calcBreakEvenCentsForPool(dilutedPoolCents, sh, h.code, h.name, feeConfig) : null;
    const breakEvenMwaCents = sh > 0 ? calcBreakEvenCentsForPool(h.mwaCostPoolCents, sh, h.code, h.name, feeConfig) : null;

    const mwaUnrealizedCents = sh > 0 ? (marketValueCents - h.mwaCostPoolCents) : 0;
    const dilutedCyclePnlCents = sh > 0 ? (marketValueCents - dilutedPoolCents) : (h.cycleSellNetCents + h.cycleDivNetCents - h.cycleBuyCostCents);

    const mwaPnlPct = (sh > 0 && h.mwaCostPoolCents > 0) ? (mwaUnrealizedCents / h.mwaCostPoolCents * 100) : 0;
    const isNegativeDiluted = sh > 0 && dilutedPoolCents <= 0;
    const dilutedPnlPct = (sh > 0 && dilutedPoolCents > 0)
      ? (dilutedCyclePnlCents / dilutedPoolCents * 100)
      : (h.cycleBuyCostCents > 0 ? (dilutedCyclePnlCents / h.cycleBuyCostCents * 100) : 0);

    return {
      holding: h,
      shares: sh,
      availableShares: h.availableShares,
      lockedBuyShares: h.lockedBuyShares,
      marketValueCents: marketValueCents,
      marketValueYuan: marketValueCents / 100,
      mwaCostPoolCents: h.mwaCostPoolCents,
      dilutedCostPoolCents: dilutedPoolCents,
      mwaUnitCents: mwaUnitCents,
      mwaCostYuan: mwaUnitCents !== null ? mwaUnitCents / 100 : null,
      dilutedUnitCents: dilutedUnitCents,
      dilutedCostYuan: dilutedUnitCents !== null ? dilutedUnitCents / 100 : null,
      isNegativeDiluted: isNegativeDiluted,
      breakEvenDilutedCents: breakEvenDilutedCents,
      breakEvenYuan: breakEvenDilutedCents !== null ? breakEvenDilutedCents / 100 : null,
      breakEvenMwaYuan: breakEvenMwaCents !== null ? breakEvenMwaCents / 100 : null,
      mwaUnrealizedCents: mwaUnrealizedCents,
      mwaUnrealizedYuan: mwaUnrealizedCents / 100,
      mwaPnlPct: mwaPnlPct,
      dilutedCyclePnlCents: dilutedCyclePnlCents,
      dilutedCyclePnlYuan: dilutedCyclePnlCents / 100,
      dilutedPnlPct: dilutedPnlPct,
      realizedPnlCents: h.realizedPnlCents,
      realizedPnlYuan: h.realizedPnlCents / 100
    };
  }

  function exportPortfolioSnapshot(statePayload) {
    const p = statePayload || {};
    const holdings = Array.isArray(p.holdings)
      ? p.holdings.map(normalizeHoldingRecord).filter(Boolean)
      : [];
    return JSON.stringify({
      schemaVersion: "3.2.0",
      account: String(p.account || p.accountKey || "lanshu-master").trim(),
      exportedAt: new Date().toISOString(),
      costBasis: p.costBasis === "mwa" ? "mwa" : "diluted",
      feeConfig: Object.assign({ commRate: 0.00025, waiveMin5: false }, p.feeConfig || {}),
      holdings: holdings,
      stars: Array.isArray(p.stars) ? p.stars : []
    }, null, 2);
  }

  /* ---- 云同步的三件小事：故障转移规则、写入口令、冲突草稿 ---- */
  // 这些状态码是云端给出的明确结论（参数错、口令不对、防空覆盖、版本冲突、内容超限），换个域名再试只会重复提交。
  const NO_FAILOVER_STATUS = { 400: 1, 401: 1, 403: 1, 409: 1, 412: 1, 413: 1, 422: 1 };
  function shouldFailover(status) {
    return !NO_FAILOVER_STATUS[status];
  }
  async function fetchWithFailover(urls, init, fetchImpl) {
    const doFetch = fetchImpl || (typeof fetch === "function" ? fetch : null);
    let lastErr = null;
    for (const url of urls || []) {
      let r = null;
      try {
        r = await doFetch(url, init);
      } catch (err) {
        lastErr = err;
        continue;
      }
      if (r.ok) return r;
      lastErr = new Error("http_" + r.status);
      lastErr.status = r.status;
      if (!shouldFailover(r.status)) throw lastErr;
    }
    throw lastErr || new Error("sync_failed");
  }
  /* 持仓接口去哪儿读写。本机地址（开发服务器、截图验收、局域网调试）只认同源，
   * 绝不回落到线上 Worker：否则本机页面上的任何一次保存都会写进真实账本。 */
  const PROD_PORTFOLIO_API = "https://lanshu-ashare-radar.alainakyol468.workers.dev/api/portfolio";
  /* 账本接口地址。只有三类公开域名会碰线上 Worker：
   *   *.github.io（纯静态托管）→ 线上 Worker；*.pages.dev / *.workers.dev → 自己，失败再退线上 Worker。
   * 其余任何 http(s) 主机（localhost、局域网、容器名、自定义域名……）只访问自己，
   * 这样本机或内网的调试页面不可能把测试数据写进线上账本。 */
  function portfolioEndpoints(loc, acct) {
    const q = "account=" + encodeURIComponent(acct);
    const fb = PROD_PORTFOLIO_API + "?" + q;
    if (loc && /^https?:$/.test(String(loc.protocol || ""))) {
      const h = String(loc.hostname || "").toLowerCase();
      const own = loc.origin + "/api/portfolio?" + q;
      if (h.endsWith(".github.io")) return [fb];
      if (h.endsWith(".pages.dev") || h.endsWith(".workers.dev")) return own === fb ? [fb] : [own, fb];
      return [own];
    }
    return [fb];
  }
  /* 写入口令要放进请求头，只能是可打印 ASCII。全角字符先折成半角；折完仍有别的字符就算无效（返回空串）。 */
  function normalizePin(pin) {
    let s = pin === null || pin === undefined ? "" : String(pin);
    try { s = s.normalize("NFKC"); } catch (_e) {}
    s = s.trim();
    return /^[\x21-\x7E]{1,128}$/.test(s) ? s : "";
  }
  function withWritePin(init, pin) {
    const p = normalizePin(pin);
    if (!init || !p || !/^(POST|PUT)$/i.test(String(init.method || ""))) return init;
    return Object.assign({}, init, { headers: Object.assign({}, init.headers || {}, { "X-GuanChao-Pin": p }) });
  }
  // 草稿只留恢复时真正用到的三样；缓存、表单草稿之类不进草稿，免得把本机存储撑满
  function draftV10(v) {
    if (!v || typeof v !== "object") return null;
    const out = {};
    if (v.profile && typeof v.profile === "object") out.profile = v.profile;
    if (Array.isArray(v.valueContracts)) out.valueContracts = v.valueContracts;
    if (Array.isArray(v.floorHoldings)) out.floorHoldings = v.floorHoldings;
    return out;
  }
  function buildConflictBackup(o) {
    o = o || {};
    return {
      v: 2,
      at: o.now || new Date().toISOString(),
      account: o.account || "",
      holdings: Array.isArray(o.holdings) ? o.holdings : [],
      stars: Array.isArray(o.stars) ? o.stars : [],
      v10: draftV10(o.v10)
    };
  }
  function parseConflictBackup(raw, account) {
    if (!raw) return null;
    let j = null;
    try {
      j = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!j || typeof j !== "object" || !Array.isArray(j.holdings) || !j.account || j.account !== account) return null;
    return {
      at: typeof j.at === "string" ? j.at : "",
      account: j.account,
      holdings: j.holdings,
      stars: Array.isArray(j.stars) ? j.stars : [],
      v10: j.v10 && typeof j.v10 === "object" ? j.v10 : null
    };
  }
  function describeConflictBackup(bk) {
    if (!bk) return "";
    const when = String(bk.at || "").replace("T", " ").slice(0, 16) + "（UTC）";
    const extras = bk.v10 && Array.isArray(bk.v10.valueContracts) ? "、" + bk.v10.valueContracts.length + " 份价值契约" : "";
    return "保存于 " + when + "，含 " + bk.holdings.length + " 只持仓、" + bk.stars.length + " 只自选" + extras;
  }
  function parsePortfolioImport(rawText) {
    const txt = String(rawText || "").trim();
    if (!txt) throw new Error("导入内容为空");
    if (txt.startsWith("{") || txt.startsWith("[")) {
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.holdings) ? parsed.holdings : null);
      if (!arr) throw new Error("JSON 中未找到 holdings 持仓数组");
      const holdings = arr.map(normalizeHoldingRecord).filter(Boolean);
      if (!holdings.length) throw new Error("JSON 中没有有效6位证券持仓记录");
      return {
        format: "json",
        holdings: holdings,
        costBasis: parsed.costBasis === "mwa" ? "mwa" : (parsed.costBasis === "diluted" ? "diluted" : null),
        feeConfig: parsed.feeConfig && typeof parsed.feeConfig === "object" ? parsed.feeConfig : null,
        stars: Array.isArray(parsed.stars) ? parsed.stars : null
      };
    }
    // CSV / TSV broker export lines: 代码,名称,持仓数量,成本价[,可用数量]
    const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = [];
    lines.forEach((line) => {
      const cols = line.split(/[\t,，;|]+/).map((c) => c.trim().replace(/^["']|["']$/g, ""));
      const codeIdx = cols.findIndex((c) => /^(?:SH|SZ|BJ)?\d{6}$/i.test(c));
      if (codeIdx === -1) return;
      const code = cols[codeIdx].match(/\d{6}/)[0];
      let name = code;
      const nums = [];
      cols.forEach((c, idx) => {
        if (idx === codeIdx) return;
        const cleanNum = c.replace(/,/g, "");
        if (/^[+-]?\d+(?:\.\d+)?$/.test(cleanNum)) {
          nums.push(Number(cleanNum));
        } else if (c && name === code && !/^(SH|SZ|BJ)$/i.test(c)) {
          name = c;
        }
      });
      if (nums.length >= 2) {
        let shares = 0;
        let cost = 0;
        if (Number.isInteger(nums[0]) && nums[0] >= 1 && (nums[0] >= 100 || !Number.isInteger(nums[1]))) {
          shares = Math.round(nums[0]);
          cost = nums[1];
        } else {
          cost = nums[0];
          shares = Math.round(nums[1]);
        }
        const avail = nums.length >= 3 && Number.isInteger(nums[2]) && nums[2] >= 0 && nums[2] <= shares ? nums[2] : shares;
        if (shares > 0 && cost > 0) {
          out.push(normalizeHoldingRecord({
            code: code,
            name: name,
            shares: shares,
            availableShares: avail,
            lockedBuyShares: shares - avail,
            cost: cost,
            note: "CSV交割单导入校准"
          }));
        }
      }
    });
    if (!out.length) throw new Error("未解析到有效 CSV 持仓行（格式示例：000400,许继电气,300,26.29）");
    return { format: "csv", holdings: out, costBasis: null, feeConfig: null, stars: null };
  }

  return {
    RATE_SCALE: RATE_SCALE,
    mulDivHalfUp: mulDivHalfUp,
    yuanToCents: yuanToCents,
    centsToYuanNum: centsToYuanNum,
    centsToYuanStr: centsToYuanStr,
    getBoardProfile: getBoardProfile,
    calcPriceLimitsCents: calcPriceLimitsCents,
    calcPriceCageCents: calcPriceCageCents,
    calcAshareFeesCents: calcAshareFeesCents,
    validateOrder: validateOrder,
    calcBreakEvenCentsForPool: calcBreakEvenCentsForPool,
    buildXuJiDefaultHolding: buildXuJiDefaultHolding,
    buildJinTangLangDefaultHolding: buildJinTangLangDefaultHolding,
    createDefaultHoldings: createDefaultHoldings,
    normalizeHoldingRecord: normalizeHoldingRecord,
    applyTradeToHolding: applyTradeToHolding,
    calibrateHoldingManual: calibrateHoldingManual,
    settleHoldingT1: settleHoldingT1,
    computeHoldingMetrics: computeHoldingMetrics,
    exportPortfolioSnapshot: exportPortfolioSnapshot,
    parsePortfolioImport: parsePortfolioImport,
    portfolioEndpoints: portfolioEndpoints,
    shouldFailover: shouldFailover,
    fetchWithFailover: fetchWithFailover,
    withWritePin: withWritePin,
    normalizePin: normalizePin,
    buildConflictBackup: buildConflictBackup,
    parseConflictBackup: parseConflictBackup,
    describeConflictBackup: describeConflictBackup
  };
});
