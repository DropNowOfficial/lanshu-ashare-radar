/* 观潮 GuanChao · 分层图表渲染管线（GC-02 / GC-03 / GC-04 / GC-08）
 *
 * 一帧画面固定按 base → tactical → rail → crosshair 的顺序同步画完：
 *   base       K线/分时、坐标轴、成交量、副图（terminal_ui.js 自己画）
 *   tactical   战术线：主图内只有 1px 虚线（alpha 0.50）+ 最近一条区间带的淡底（alpha 0.06）+ 远端方向条
 *   rail       主图右侧 92px 标尺轨道：价位胶囊 + 8px 斜向引线，近距自动折叠成短码
 *   crosshair  十字线与坐标轴读数胶囊（terminal_ui.js 自己画，永远在最上层）
 *
 * 4.0 的做法是劫持 ctx.clearRect、在微任务里把整张图再画一遍，两套量程互相打架。
 * 这里没有任何劫持：terminal_ui 画完 base 后调用 runLayers(frame, ["tactical","rail"])，再画十字线。
 *
 * 本文件上半部分是纯函数（Node 单测覆盖），下半部分是只依赖 CanvasRenderingContext2D 的绘制函数。
 */
(function (root) {
  "use strict";

  var VERSION = "4.1.0";
  // 胶囊里的字最小 12px：完整胶囊两行（名称 + 价位），短码胶囊一行
  var RAIL_WIDTH = 104;
  var RAIL_LEADER = 8;
  var RAIL_FULL_H = 32;
  var RAIL_COMPACT_H = 16;
  var RAIL_COLLAPSE_GAP = 34; // 两枚标签间距小于它就折叠成短码
  var RAIL_FULL_PITCH = 34;
  var RAIL_COMPACT_PITCH = 17;
  var RAIL_EDGE_INSET = 8;
  var LAYER_ORDER = ["base", "tactical", "rail", "crosshair"];

  var MIN_HALF_RANGE_PCT = 0.6; // 分时量程下限 ±0.6%
  var BASE_HEADROOM = 1.12; // 最大偏离 × 1.12
  var LINE_HEADROOM = 1.06; // 为了画入一条线而扩量程时，线外再留 6%
  var REACH_AMPLITUDE_MULT = 1.35;
  var REACH_ABS_PCT = 2.0;
  var MIN_CURVE_SHARE_PCT = 30; // 为战术线扩量程后，真实曲线至少还占价格区高度的 30%

  function isNum(v) {
    return typeof v === "number" && Number.isFinite(v);
  }
  function fmtPx(v) {
    if (!isNum(v)) return "--";
    return Math.abs(v) >= 1000 ? v.toFixed(1) : v.toFixed(2);
  }
  function fmtSigned(v, digits, suffix) {
    if (!isNum(v)) return "--";
    var d = digits == null ? 2 : digits;
    var s = v.toFixed(d);
    if (v > 0 && Number(s) !== 0) s = "+" + s;
    return s + (suffix || "");
  }

  // ───────────────────────── 图层注册表 ─────────────────────────
  var layers = {};
  function resetLayers() {
    layers = {};
  }
  function registerLayer(name, fn) {
    if (LAYER_ORDER.indexOf(name) < 0) throw new Error("unknown chart layer: " + name);
    if (typeof fn !== "function") throw new Error("chart layer must be a function: " + name);
    layers[name] = fn;
  }
  function runLayers(frame, subset) {
    var errors = [];
    LAYER_ORDER.forEach(function (name) {
      if (subset && subset.indexOf(name) < 0) return;
      var fn = layers[name];
      if (!fn) return;
      try {
        fn(frame);
      } catch (err) {
        errors.push({ layer: name, message: String((err && err.message) || err) });
        if (root.console && root.console.warn) root.console.warn("[GuanChaoChart] layer " + name + " failed:", err);
      }
    });
    return { errors: errors };
  }

  // ───────────────────────── 分时量程 ─────────────────────────
  /* 规则（规划书 GC-03 第 2 条）：
   *   1. 基础量程只看当日真实价格与均价：最大偏离 × 1.12，下限 ±0.6%，以昨收对称。
   *   2. 一条战术线想"画进来"必须同时满足：
   *        a) 离现价不超过 max(1.35 × 当日振幅, 2.0%)；
   *        b) 把它画进来之后，真实曲线仍至少占价格区高度的 30%。
   *      由近到远逐条尝试，哪条做不到，它和比它更远的线就折叠成顶边/底边方向条。
   *   3. 已经落在基础量程里的线直接画，不需要任何让步。
   */
  function computeMinuteRange(input) {
    var points = (input && input.points) || [];
    var prev = input && Number(input.prevClose);
    var rawLines = (input && input.lines) || [];
    var out = {
      halfRangePct: MIN_HALF_RANGE_PCT,
      baseHalfRangePct: MIN_HALF_RANGE_PCT,
      lo: 0,
      hi: 0,
      inView: [],
      offView: [],
      curveSharePct: 0,
      amplitudePct: 0,
      lastPrice: NaN,
    };
    if (!points.length || !(prev > 0)) return out;

    var maxDev = 0,
      hiPx = -Infinity,
      loPx = Infinity,
      last = NaN;
    points.forEach(function (p) {
      if (!p) return;
      if (isNum(p.px) && p.px > 0) {
        maxDev = Math.max(maxDev, Math.abs(p.px - prev) / prev);
        if (p.px > hiPx) hiPx = p.px;
        if (p.px < loPx) loPx = p.px;
        last = p.px;
      }
      if (isNum(p.vwap) && p.vwap > 0) maxDev = Math.max(maxDev, Math.abs(p.vwap - prev) / prev);
    });
    if (!isNum(last)) return out;

    var amplitudePct = ((hiPx - loPx) / prev) * 100;
    var baseHalf = Math.max(MIN_HALF_RANGE_PCT, maxDev * 100 * BASE_HEADROOM);
    var reachPct = Math.max(REACH_AMPLITUDE_MULT * amplitudePct, REACH_ABS_PCT);
    var shareCapHalf = amplitudePct > 0 ? amplitudePct / ((2 * MIN_CURVE_SHARE_PCT) / 100) : 0;
    var maxHalf = Math.max(baseHalf, shareCapHalf);

    var lines = [];
    rawLines.forEach(function (l) {
      if (!l || !isNum(Number(l.price)) || !(Number(l.price) > 0)) return;
      var copy = {};
      for (var k in l) if (Object.prototype.hasOwnProperty.call(l, k)) copy[k] = l[k];
      copy.price = Number(l.price);
      copy.distPct = (copy.price / last - 1) * 100;
      copy._devPct = Math.abs(copy.price / prev - 1) * 100;
      lines.push(copy);
    });

    var half = baseHalf;
    lines
      .slice()
      .sort(function (a, b) {
        return a._devPct - b._devPct;
      })
      .forEach(function (l) {
        if (l._devPct <= half) return; // 已在视野内
        if (Math.abs(l.distPct) > reachPct) return; // 离现价太远
        var need = l._devPct * LINE_HEADROOM;
        if (need <= maxHalf) half = Math.max(half, need);
      });

    var lo = prev * (1 - half / 100),
      hi = prev * (1 + half / 100);
    lines.forEach(function (l) {
      delete l._devPct;
      if (l.price >= lo && l.price <= hi) out.inView.push(l);
      else {
        l.side = l.price > hi ? "up" : "down";
        out.offView.push(l);
      }
    });
    out.halfRangePct = half;
    out.baseHalfRangePct = baseHalf;
    out.lo = lo;
    out.hi = hi;
    out.amplitudePct = amplitudePct;
    out.lastPrice = last;
    out.curveSharePct = (amplitudePct / (2 * half)) * 100;
    return out;
  }

  /* K线模式：量程由K线自己决定，战术线只做"在不在视野里"的划分。 */
  function splitByRange(rawLines, lo, hi, px) {
    var inView = [],
      offView = [];
    (rawLines || []).forEach(function (l) {
      if (!l || !isNum(Number(l.price)) || !(Number(l.price) > 0)) return;
      var copy = {};
      for (var k in l) if (Object.prototype.hasOwnProperty.call(l, k)) copy[k] = l[k];
      copy.price = Number(l.price);
      if (px > 0) copy.distPct = (copy.price / px - 1) * 100;
      if (copy.price >= lo && copy.price <= hi) inView.push(copy);
      else {
        copy.side = copy.price > hi ? "up" : "down";
        offView.push(copy);
      }
    });
    return { inView: inView, offView: offView };
  }

  // ───────────────────────── 右侧标尺轨道布局 ─────────────────────────
  function layoutRail(input) {
    var top = Number(input && input.top) || 0;
    var bottom = Number(input && input.bottom) || 0;
    var lo = top + RAIL_EDGE_INSET,
      hi = bottom - RAIL_EDGE_INSET;
    var expanded = !!(input && input.expanded);
    var items = ((input && input.labels) || [])
      .filter(function (l) {
        return l && isNum(Number(l.y));
      })
      .map(function (l, i) {
        var copy = {};
        for (var k in l) if (Object.prototype.hasOwnProperty.call(l, k)) copy[k] = l[k];
        copy.y = Number(l.y);
        copy._i = i;
        copy._cy = Math.max(lo, Math.min(hi, copy.y));
        return copy;
      })
      .sort(function (a, b) {
        return a.y - b.y || a._i - b._i;
      });
    var overflow = 0;

    function markCompact(forceAll) {
      items.forEach(function (it, i) {
        if (forceAll) {
          it.compact = true;
          return;
        }
        if (expanded) {
          it.compact = false;
          return;
        }
        var prevGap = i > 0 ? it._cy - items[i - 1]._cy : Infinity;
        var nextGap = i < items.length - 1 ? items[i + 1]._cy - it._cy : Infinity;
        it.compact = prevGap < RAIL_COLLAPSE_GAP || nextGap < RAIL_COLLAPSE_GAP;
      });
    }
    function pitchOf(it) {
      return it.compact ? RAIL_COMPACT_PITCH : RAIL_FULL_PITCH;
    }
    function gapBetween(a, b) {
      return (pitchOf(a) + pitchOf(b)) / 2;
    }
    function totalSpan() {
      var s = 0;
      for (var i = 1; i < items.length; i++) s += gapBetween(items[i - 1], items[i]);
      return s;
    }

    markCompact(false);
    var room = Math.max(0, hi - lo);
    var forced = false;
    while (items.length > 1 && totalSpan() > room + 1e-9) {
      if (expanded) {
        expanded = false; // 展开放不下就退回折叠布局
        markCompact(false);
        continue;
      }
      if (!forced) {
        forced = true;
        markCompact(true);
        continue;
      }
      // 仍放不下：丢掉离现价最远的一枚（没有距离信息就丢最下面那枚），计入 overflow
      var drop = items.length - 1,
        worst = -1;
      items.forEach(function (it, i) {
        var d = isNum(it.dist) ? Math.abs(it.dist) : isNum(it.distPct) ? Math.abs(it.distPct) : -1;
        if (d > worst) {
          worst = d;
          drop = i;
        }
      });
      if (worst < 0) drop = items.length - 1;
      items.splice(drop, 1);
      overflow++;
    }

    // 聚类排布：每个簇内按最小间距排开，簇心取"各标签想去的位置"的平均，尽量少挪动
    var clusters = items.map(function (it) {
      return { items: [it], offs: [0], span: 0, pos: it._cy };
    });
    function settle(c) {
      var sum = 0;
      c.items.forEach(function (it, k) {
        sum += it._cy - c.offs[k];
      });
      c.pos = Math.max(lo, Math.min(hi - c.span, sum / c.items.length));
    }
    clusters.forEach(settle);
    var merged = true;
    while (merged) {
      merged = false;
      for (var i = 0; i < clusters.length - 1; i++) {
        var a = clusters[i],
          b = clusters[i + 1];
        var gap = gapBetween(a.items[a.items.length - 1], b.items[0]);
        if (a.pos + a.span + gap > b.pos + 1e-9) {
          var shift = a.span + gap;
          a.items = a.items.concat(b.items);
          a.offs = a.offs.concat(
            b.offs.map(function (o) {
              return o + shift;
            })
          );
          a.span = shift + b.span;
          settle(a);
          clusters.splice(i + 1, 1);
          merged = true;
          break;
        }
      }
    }
    var result = [];
    clusters.forEach(function (c) {
      c.items.forEach(function (it, k) {
        it.labelY = c.pos + c.offs[k];
        delete it._i;
        delete it._cy;
        result.push(it);
      });
    });
    result.overflow = overflow;
    return result;
  }

  // ───────────────────────── 战术线文案 ─────────────────────────
  function glyphOf(key) {
    var k = String(key || "");
    if (/trim$/.test(k)) return "▼";
    if (k === "dip_buy" || k === "ma5_confirm") return "▲";
    if (k === "hard_stop") return "✕";
    if (k === "cost") return "●";
    if (/^idx_high/.test(k)) return "高";
    if (/^idx_low/.test(k)) return "低";
    if (k === "idx_ma20") return "均";
    return "·";
  }
  function nounOf(key) {
    var k = String(key || "");
    if (/trim$/.test(k)) return "减仓";
    if (k === "hard_stop") return "割肉";
    if (k === "dip_buy") return "低吸";
    if (k === "ma5_confirm") return "回补确认";
    if (k === "cost") return "成本";
    if (/^idx_high/.test(k)) return "前高";
    if (/^idx_low/.test(k)) return "前低";
    if (k === "idx_ma20") return "MA20";
    return "关键位";
  }
  function titleOf(line) {
    if (line.title) return String(line.title);
    if (line.label) {
      var t = String(line.label)
        .replace(/^[▼▲✕●·\s]+/, "")
        .replace(/\s*[\d.,]+(~[\d.,]+)?\s*$/, "")
        .trim();
      if (t) return t;
    }
    return String(line.shortLabel || nounOf(line.key));
  }
  function describeLine(line) {
    var l = line || {};
    var glyph = glyphOf(l.key);
    var priceText = fmtPx(Number(l.price));
    var distText = isNum(l.distPct) ? fmtSigned(l.distPct, 2, "%") : "";
    var title = titleOf(l);
    var hasBand = isNum(l.bandLow) && isNum(l.bandHigh) && l.bandHigh > l.bandLow;
    var detail = hasBand ? fmtPx(l.bandLow) + "~" + fmtPx(l.bandHigh) : priceText + (distText ? " " + distText : "");
    return {
      glyph: glyph,
      short: glyph + priceText,
      title: title,
      detail: detail,
      full: glyph + " " + title + " " + priceText + (distText ? " " + distText : ""),
    };
  }
  function describeEdgeChip(line) {
    var l = line || {};
    var up = l.side === "up" || (l.side == null && l.distPct > 0);
    return (up ? "↑ 上方" : "↓ 下方") + nounOf(l.key) + " " + fmtPx(Number(l.price)) + " (" + fmtSigned(l.distPct, 1, "%") + ")";
  }
  function nearestBandKey(lines, px) {
    var best = null,
      bestDist = Infinity;
    (lines || []).forEach(function (l) {
      if (!l || !isNum(l.bandLow) || !isNum(l.bandHigh)) return;
      var lo = Math.min(l.bandLow, l.bandHigh),
        hi = Math.max(l.bandLow, l.bandHigh);
      var d = px >= lo && px <= hi ? 0 : Math.min(Math.abs(px - lo), Math.abs(px - hi));
      if (d < bestDist) {
        bestDist = d;
        best = l.key;
      }
    });
    return best;
  }

  // ───────────────────────── 浮窗三档（GC-02） ─────────────────────────
  var TIP_MODES = ["off", "mini", "alt"];
  var DEFAULT_TIP_MODE = "off";
  var TIP_MODE_LABELS = { off: "关", mini: "极简角标", alt: "按住Alt显示" };
  var TIP_STORAGE_KEY = "guanchao_tip_mode_v1";
  var MINI_TIP = { maxWidth: 122, fontPx: 9.5, opacity: 0.82, inset: 6, crosshairGap: 8 };

  function normalizeTipMode(mode) {
    return TIP_MODES.indexOf(mode) >= 0 ? mode : DEFAULT_TIP_MODE;
  }
  function shouldShowTip(o) {
    var mode = normalizeTipMode(o && o.mode);
    if (!o || !o.hovering || mode === "off") return false;
    if (mode === "alt") return !!o.altKey;
    return true;
  }
  function loadTipMode() {
    try {
      return normalizeTipMode(root.localStorage && root.localStorage.getItem(TIP_STORAGE_KEY));
    } catch (_e) {
      return DEFAULT_TIP_MODE;
    }
  }
  function saveTipMode(mode) {
    var m = normalizeTipMode(mode);
    try {
      if (root.localStorage) root.localStorage.setItem(TIP_STORAGE_KEY, m);
    } catch (_e) {
      /* 隐私模式下写不进去就只在本次会话生效 */
    }
    return m;
  }
  /* 角标吸附：优先左上/左下，看卡片横向覆盖的那一段K线实际占了哪里，选留白大的一角；
   * 十字线落在左侧卡片范围内时整体让到右侧，卡片永远不横跨十字线。 */
  function pickTipCorner(input) {
    var plot = input.plot,
      card = input.card,
      inset = MINI_TIP.inset,
      gap = MINI_TIP.crosshairGap;
    var hoverX = Number(input.hoverX);
    var occupied = typeof input.occupied === "function" ? input.occupied : null;
    var pTop = plot.top,
      pBottom = plot.top + plot.height;
    var sides = [
      { name: "left", left: plot.left + inset },
      { name: "right", left: plot.left + plot.width - card.width - inset },
    ];
    sides.forEach(function (s) {
      s.left = Math.max(plot.left, Math.min(plot.left + plot.width - card.width, s.left));
      s.straddles = isNum(hoverX) && hoverX >= s.left - gap && hoverX <= s.left + card.width + gap;
      var occTop = Infinity,
        occBottom = -Infinity;
      if (occupied) {
        for (var k = 0; k <= 6; k++) {
          var r = occupied(s.left + (card.width * k) / 6);
          if (r && isNum(r.top) && isNum(r.bottom)) {
            occTop = Math.min(occTop, r.top);
            occBottom = Math.max(occBottom, r.bottom);
          }
        }
      }
      s.freeTop = occTop === Infinity ? plot.height : Math.max(0, occTop - pTop);
      s.freeBottom = occBottom === -Infinity ? plot.height : Math.max(0, pBottom - occBottom);
    });
    var allowed = sides.filter(function (s) {
      return !s.straddles;
    });
    if (!allowed.length) {
      // 极窄画布两边都会碰到十字线：选离十字线更远的一侧
      allowed = [hoverX < plot.left + plot.width / 2 ? sides[1] : sides[0]];
    }
    var need = card.height + inset;
    var cands = [];
    allowed.forEach(function (s) {
      cands.push({ corner: "top-" + s.name, left: s.left, top: pTop + inset, free: s.freeTop });
      cands.push({ corner: "bottom-" + s.name, left: s.left, top: pBottom - card.height - inset, free: s.freeBottom });
    });
    var pick = null;
    cands.forEach(function (c) {
      // 候选顺序即优先级（左上 → 左下 → 右上 → 右下）：先找放得下的，同侧取留白更大的一角
      if (c.free >= need && (!pick || (pick.side === c.corner.split("-")[1] && c.free > pick.free))) {
        if (!pick) pick = { corner: c.corner, left: c.left, top: c.top, free: c.free, side: c.corner.split("-")[1] };
        else pick = { corner: c.corner, left: c.left, top: c.top, free: c.free, side: pick.side };
      }
    });
    if (!pick) {
      cands.forEach(function (c) {
        if (!pick || c.free > pick.free) pick = { corner: c.corner, left: c.left, top: c.top, free: c.free };
      });
    }
    var topPx = Math.max(pTop, Math.min(pBottom - card.height, pick.top));
    return { corner: pick.corner, left: pick.left, top: topPx };
  }

  // ───────────────────────── 动态支撑/阻力（GC-04） ─────────────────────────
  function extreme(bars, field, cmp) {
    var best = null;
    bars.forEach(function (b) {
      var v = Number(b && b[field]);
      if (!isNum(v)) return;
      if (best === null || cmp(v, best.price)) best = { price: v, date: (b && b.d) || "" };
    });
    return best;
  }
  function computeIndexStructure(bars, opts) {
    var arr = Array.isArray(bars) ? bars.filter(Boolean) : [];
    if (opts && opts.excludeLast) arr = arr.slice(0, -1);
    if (arr.length < 20) return { ok: false, levels: [] };
    var last20 = arr.slice(-20),
      last60 = arr.slice(-60);
    var gt = function (a, b) {
        return a > b;
      },
      lt = function (a, b) {
        return a < b;
      };
    var high20 = extreme(last20, "h", gt),
      low20 = extreme(last20, "l", lt),
      high60 = extreme(last60, "h", gt),
      low60 = extreme(last60, "l", lt);
    if (!high20 || !low20) return { ok: false, levels: [] };
    var lastBar = arr[arr.length - 1];
    var ma20 = Number(lastBar.ma20);
    if (!isNum(ma20) || !(ma20 > 0)) {
      var sum = 0,
        n = 0;
      last20.forEach(function (b) {
        if (isNum(Number(b.c))) {
          sum += Number(b.c);
          n++;
        }
      });
      ma20 = n ? +(sum / n).toFixed(2) : NaN;
    }
    var levels = [];
    if (arr.length >= 60 && high60 && high60.price > high20.price)
      levels.push({ key: "idx_high60", label: "近60日阶段前高", price: high60.price, date: high60.date, role: "resistance" });
    levels.push({ key: "idx_high20", label: "近20日阶段前高", price: high20.price, date: high20.date, role: "resistance" });
    if (isNum(ma20)) levels.push({ key: "idx_ma20", label: "MA20 多空分水岭", price: ma20, date: lastBar.d || "", role: "watershed" });
    levels.push({ key: "idx_low20", label: "近20日阶段前低", price: low20.price, date: low20.date, role: "support" });
    if (arr.length >= 60 && low60 && low60.price < low20.price)
      levels.push({ key: "idx_low60", label: "近60日阶段前低", price: low60.price, date: low60.date, role: "support" });
    return {
      ok: true,
      asOf: lastBar.d || "",
      bars: arr.length,
      high20: high20,
      low20: low20,
      high60: high60,
      low60: low60,
      ma20: ma20,
      levels: levels,
    };
  }
  var INDEX_LINE_STYLE = {
    resistance: { color: "#8A6A3A", pillBg: "#7A5C2E", dash: [5, 4] },
    watershed: { color: "#B5483A", pillBg: "#A23E31", dash: [2, 3] },
    support: { color: "#23765A", pillBg: "#1F6B52", dash: [5, 4] },
  };
  var INDEX_LINE_TITLES = {
    idx_high60: "近60日前高",
    idx_high20: "近20日前高",
    idx_ma20: "MA20分水岭",
    idx_low20: "近20日前低",
    idx_low60: "近60日前低",
  };
  function buildIndexLines(structure, px) {
    if (!structure || !structure.ok) return [];
    return structure.levels.map(function (lv) {
      var st = INDEX_LINE_STYLE[lv.role] || INDEX_LINE_STYLE.resistance;
      return {
        key: lv.key,
        price: lv.price,
        label: lv.label,
        title: INDEX_LINE_TITLES[lv.key] || lv.label,
        shortLabel: lv.label,
        date: lv.date,
        color: st.color,
        pillBg: st.pillBg,
        dash: st.dash,
        distPct: px > 0 ? (lv.price / px - 1) * 100 : NaN,
      };
    });
  }
  /* 大盘闸门：与 4.0 同一套仓位档位，只是把写死的"颈线/左脚"换成滚动的近20日高低点。
   * 传入的 structure 应当不含当日K线（excludeLast），这样"站上前高/跌破前低"才有意义。 */
  function classifyIndexRegime(input) {
    var close = Number(input && input.close),
      ma5 = input && input.ma5 != null ? Number(input.ma5) : NaN,
      ma10 = Number(input && input.ma10),
      ma20 = Number(input && input.ma20),
      st = input && input.structure;
    if (!isNum(close) || !(close > 0)) return { tone: "unknown", key: "unknown", text: "指数行情未就绪 · 不出仓位结论", cap: "--" };
    var hasSt = !!(st && st.ok);
    var d = function (ref) {
      return fmtSigned(close - ref, 2);
    };
    if (hasSt && close < st.low20.price)
      return {
        tone: "red",
        key: "below_low20",
        text: "跌破近20日低点 " + fmtPx(st.low20.price) + " · 空仓防守 (" + d(st.low20.price) + ")",
        cap: "0%(空仓)",
        refPrice: st.low20.price,
      };
    var aboveMa20 = isNum(ma20) && close >= ma20;
    var holdMa10 = isNum(ma10) && close >= ma10 && (!isNum(ma5) || ma5 >= ma10);
    if (aboveMa20 && hasSt && close >= st.high20.price)
      return {
        tone: "green",
        key: "above_high20",
        text: "站上近20日高点 " + fmtPx(st.high20.price) + " · 仓位≤75% · " + d(st.high20.price),
        cap: "≤60%~75%",
        refPrice: st.high20.price,
      };
    if (aboveMa20) return { tone: "green", key: "above_ma20", text: "MA20 上方 · 仓位≤50% · MA20 " + d(ma20), cap: "≤50%", refPrice: ma20 };
    if (holdMa10) return { tone: "yellow", key: "hold_ma10", text: "黄灯≤35% · MA10 " + d(ma10), cap: "≤25%~35%", refPrice: ma10 };
    if (!isNum(ma10)) return { tone: "unknown", key: "unknown", text: "均线未就绪 · 不出仓位结论", cap: "--" };
    return { tone: "red", key: "below_ma10", text: "跌破MA10断路器 · 空仓0% (" + d(ma10) + ")", cap: "0%(空仓)", refPrice: ma10 };
  }

  // ───────────────────────── HUD 第二行 ─────────────────────────
  function toneOf(v) {
    return !isNum(v) || v === 0 ? "" : v > 0 ? "up" : "down";
  }
  /* 横轴日期标签取哪几根：最多 5 个，且相邻两个至少隔一个标签宽，窄屏自动减少 */
  function axisLabelIndexes(count, plotWidth, labelWidth) {
    count = Math.max(0, Math.floor(count) || 0);
    if (!count) return [];
    var fit = Math.floor((Number(plotWidth) || 0) / (Number(labelWidth) || 64)) + 1;
    var n = Math.min(5, count, Math.max(2, fit));
    if (n === 1) return [0];
    var out = [];
    for (var t = 0; t < n; t++) out.push(Math.round((t / (n - 1)) * (count - 1)));
    return out;
  }
  function buildHudRow2(o) {
    var d = o || {};
    if (d.mode === "minute") {
      var dist = function (price, pct) {
        return isNum(price) && isNum(pct) ? fmtPx(price) + " (" + fmtSigned(pct, 2, "%") + ")" : "--";
      };
      return [
        { label: "均价偏离", text: fmtSigned(d.vwapDevPct, 2, "%"), tone: toneOf(d.vwapDevPct) },
        { label: "距减仓线", text: dist(d.trimPrice, d.trimDistPct), tone: "ochre" },
        { label: "距止损线", text: dist(d.stopPrice, d.stopDistPct), tone: "cinnabar" },
      ];
    }
    var pct = function (v, digits) {
      return isNum(v) ? v.toFixed(digits) + "%" : "--";
    };
    var one = function (v) {
      return isNum(v) ? v.toFixed(1) : "--";
    };
    return [
      { label: "振幅", text: pct(d.amplitudePct, 2), tone: "" },
      { label: "Bias20", text: fmtSigned(d.bias20, 2, "%"), tone: toneOf(d.bias20) },
      { label: "RSI6", text: one(d.rsi6), tone: "" },
      { label: "RSI12", text: one(d.rsi12), tone: "" },
      { label: "RSI24", text: one(d.rsi24), tone: "" },
      { label: "筹码获利盘", text: pct(d.chipProfitPct, 1), tone: "" },
    ];
  }

  // ───────────────────────── 战术线数据源 ─────────────────────────
  var tacticalProvider = null;
  function setTacticalProvider(fn) {
    tacticalProvider = typeof fn === "function" ? fn : null;
  }
  function getTactical(query) {
    if (!tacticalProvider) return null;
    try {
      var r = tacticalProvider(query || {});
      return r && Array.isArray(r.lines) && r.lines.length ? r : null;
    } catch (err) {
      if (root.console && root.console.warn) root.console.warn("[GuanChaoChart] tactical provider failed:", err);
      return null;
    }
  }
  var renderListeners = [];
  function onRendered(fn) {
    if (typeof fn === "function") renderListeners.push(fn);
  }
  function emitRendered(info) {
    renderListeners.forEach(function (fn) {
      try {
        fn(info || {});
      } catch (err) {
        if (root.console && root.console.warn) root.console.warn("[GuanChaoChart] render listener failed:", err);
      }
    });
  }

  // ───────────────────────── Canvas 绘制 ─────────────────────────
  var FONT_MONO = '"JetBrains Mono", Consolas, monospace';
  var FONT_SANS = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  var PILL_TEXT = "#FAF8F3";

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }
  function fitText(ctx, text, maxW) {
    var t = String(text);
    if (ctx.measureText(t).width <= maxW) return t;
    while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
    return t + "…";
  }

  function drawTacticalLayer(f) {
    var ctx = f && f.ctx,
      p = f && f.plot;
    if (!ctx || !p || !f.yOf) return;
    var inView = f.inView || [],
      offView = f.offView || [];
    if (inView.length) {
      var bandKey = nearestBandKey(inView.concat(offView), f.px);
      ctx.save();
      ctx.beginPath();
      ctx.rect(p.left + 1, p.top + 1, p.width - 2, p.height - 2);
      ctx.clip();
      inView.concat(offView).forEach(function (l) {
        if (l.key !== bandKey || !isNum(l.bandLow) || !isNum(l.bandHigh)) return;
        var y1 = f.yOf(Math.max(l.bandLow, l.bandHigh)),
          y2 = f.yOf(Math.min(l.bandLow, l.bandHigh));
        if (Math.abs(y2 - y1) < 1.5) return;
        ctx.globalAlpha = 0.06;
        ctx.fillStyle = l.color || "#23765A";
        ctx.fillRect(p.left + 1, Math.min(y1, y2), p.width - 2, Math.abs(y2 - y1));
      });
      inView.forEach(function (l) {
        var y = Math.round(f.yOf(l.price)) + 0.5;
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = l.color || "#555860";
        ctx.lineWidth = 1;
        ctx.setLineDash(l.dash || [4, 3]);
        ctx.beginPath();
        ctx.moveTo(p.left + 1, y);
        ctx.lineTo(p.left + p.width - 1, y);
        ctx.stroke();
      });
      ctx.restore();
    }
    (f.markers || []).forEach(function (m) {
      ctx.save();
      ctx.font = "12px " + FONT_SANS;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = m.color || "#555860";
      ctx.fillText(m.glyph, m.x, m.y);
      ctx.restore();
    });
    drawEdgeChips(f);
  }

  function drawEdgeChips(f) {
    var ctx = f.ctx,
      p = f.plot,
      theme = f.theme || {};
    var groups = { up: [], down: [] };
    (f.offView || []).forEach(function (l) {
      if (groups[l.side]) groups[l.side].push(l);
    });
    ["up", "down"].forEach(function (side) {
      var arr = groups[side];
      if (!arr.length) return;
      arr.sort(function (a, b) {
        return Math.abs(a.distPct) - Math.abs(b.distPct);
      });
      var near = arr[0];
      var text = describeEdgeChip(near) + (arr.length > 1 ? " 等" + arr.length + "条" : "");
      ctx.save();
      ctx.font = "12px " + FONT_SANS;
      var w = Math.min(p.width - 8, Math.ceil(ctx.measureText(text).width) + 12),
        h = 15;
      var x = p.left + p.width - w - 4,
        y = side === "up" ? p.top + 3 : p.top + p.height - h - 3;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = theme.panel || "#FAF8F3";
      roundRectPath(ctx, x, y, w, h, 3);
      ctx.fill();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = near.color || "#555860";
      ctx.lineWidth = 1;
      roundRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 3);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = near.color || theme.ink2 || "#45505E";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fitText(ctx, text, w - 10), x + 6, y + h / 2 + 0.5);
      ctx.restore();
    });
  }

  function drawRailLayer(f) {
    var ctx = f && f.ctx,
      r = f && f.rail;
    if (!ctx || !r || !f.yOf) return;
    var labels = (f.inView || []).map(function (l) {
      var copy = {};
      for (var k in l) if (Object.prototype.hasOwnProperty.call(l, k)) copy[k] = l[k];
      copy.y = f.yOf(l.price);
      copy.dist = isNum(l.distPct) ? Math.abs(l.distPct) : undefined;
      return copy;
    });
    if (!labels.length) return;
    var placed = layoutRail({ labels: labels, top: r.top, bottom: r.bottom, expanded: !!f.expanded });
    var pillX = r.left + RAIL_LEADER,
      maxW = r.width - RAIL_LEADER - 2;
    f.railLayout = placed;
    placed.forEach(function (l) {
      var d = describeLine(l);
      var color = l.color || "#555860",
        bg = l.pillBg || color;
      ctx.save();
      // 8px 斜向引线：价位（主图右边线）→ 胶囊左缘
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r.left, l.y);
      ctx.lineTo(pillX, l.labelY);
      ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = bg;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      if (l.compact) {
        ctx.font = "600 12px " + FONT_MONO;
        var w = Math.min(maxW, Math.ceil(ctx.measureText(d.short).width) + 9),
          h = RAIL_COMPACT_H;
        roundRectPath(ctx, pillX, l.labelY - h / 2, w, h, 2.5);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = PILL_TEXT;
        ctx.fillText(fitText(ctx, d.short, w - 6), pillX + 4.5, l.labelY + 0.5);
      } else {
        var titleText = d.glyph + " " + d.title;
        ctx.font = "600 12px " + FONT_SANS;
        var w1 = ctx.measureText(titleText).width;
        ctx.font = "12px " + FONT_MONO;
        var w2 = ctx.measureText(d.detail).width;
        var wFull = Math.min(maxW, Math.ceil(Math.max(w1, w2)) + 10),
          hFull = RAIL_FULL_H;
        roundRectPath(ctx, pillX, l.labelY - hFull / 2, wFull, hFull, 3);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = PILL_TEXT;
        ctx.font = "600 12px " + FONT_SANS;
        ctx.fillText(fitText(ctx, titleText, wFull - 8), pillX + 5, l.labelY - 7);
        ctx.globalAlpha = 0.9;
        ctx.font = "12px " + FONT_MONO;
        ctx.fillText(fitText(ctx, d.detail, wFull - 8), pillX + 5, l.labelY + 8);
      }
      ctx.restore();
    });
    if (placed.overflow > 0) {
      ctx.save();
      ctx.font = "12px " + FONT_SANS;
      ctx.fillStyle = (f.theme && f.theme.muted) || "#7B8492";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("另" + placed.overflow + "条见上方计划条", pillX, r.bottom - 3);
      ctx.restore();
    }
  }

  function installDefaultLayers() {
    registerLayer("tactical", drawTacticalLayer);
    registerLayer("rail", drawRailLayer);
  }
  installDefaultLayers();

  var api = {
    VERSION: VERSION,
    RAIL_WIDTH: RAIL_WIDTH,
    RAIL_LEADER: RAIL_LEADER,
    RAIL_FULL_H: RAIL_FULL_H,
    RAIL_COMPACT_H: RAIL_COMPACT_H,
    RAIL_COLLAPSE_GAP: RAIL_COLLAPSE_GAP,
    RAIL_FULL_PITCH: RAIL_FULL_PITCH,
    RAIL_COMPACT_PITCH: RAIL_COMPACT_PITCH,
    LAYER_ORDER: LAYER_ORDER.slice(),
    MIN_CURVE_SHARE_PCT: MIN_CURVE_SHARE_PCT,
    resetLayers: resetLayers,
    registerLayer: registerLayer,
    runLayers: runLayers,
    installDefaultLayers: installDefaultLayers,
    computeMinuteRange: computeMinuteRange,
    splitByRange: splitByRange,
    layoutRail: layoutRail,
    describeLine: describeLine,
    describeEdgeChip: describeEdgeChip,
    nearestBandKey: nearestBandKey,
    TIP_MODES: TIP_MODES.slice(),
    TIP_MODE_LABELS: TIP_MODE_LABELS,
    DEFAULT_TIP_MODE: DEFAULT_TIP_MODE,
    MINI_TIP: MINI_TIP,
    normalizeTipMode: normalizeTipMode,
    shouldShowTip: shouldShowTip,
    loadTipMode: loadTipMode,
    saveTipMode: saveTipMode,
    pickTipCorner: pickTipCorner,
    computeIndexStructure: computeIndexStructure,
    buildIndexLines: buildIndexLines,
    classifyIndexRegime: classifyIndexRegime,
    buildHudRow2: buildHudRow2,
    axisLabelIndexes: axisLabelIndexes,
    setTacticalProvider: setTacticalProvider,
    getTactical: getTactical,
    onRendered: onRendered,
    emitRendered: emitRendered,
    fmtPx: fmtPx,
    fmtSigned: fmtSigned,
  };
  root.GuanChaoChart = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
