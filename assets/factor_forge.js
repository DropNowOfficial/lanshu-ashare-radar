/* 观潮 · 自建因子工坊（纯计算，同构：Node 与浏览器都能直接执行）
 *
 * 三件事：
 *   1. 公式解释器：把「ma(vol, 3) / ma(vol, 20)」这样的一行字拆成词、建成语法树、再逐根 K 线算出来。
 *      全程是白名单：只认下面列出的名字、函数和运算符；不认识的一律拒收并说明原因。
 *      不执行任何字符串代码——没有动态求值，没有构造函数，公式永远只是数据。
 *   2. 六个积木模板 + JSON 导入导出（导入的每一条都要重新过一遍解释器）。
 *   3. 滚动样本外体检：样本内（前六成交易日）定阈值 → 空出 11 个交易日禁运 → 冻结样本外（最近一段）验收。
 *      买卖口径沿用 SwingQuantEngine 的样本池：信号次日开盘买（T+1）、拿 5 个交易日、来回 0.30% 摩擦；
 *      「多试几次总能碰对」用 Bailey 降偏夏普扣掉。每来一根新日线，整个窗口往后滚一格。
 *
 * 这里只出数字；数字翻成大白话和红黄绿灯是 GuanChaoKernel.core.factorHealth 的事。 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.GuanChaoForge = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  var LIMITS = { EXPR: 240, NODES: 64, DEPTH: 12, WINDOW: 120, DELAY: 60 };
  var MAX_FACTORS = 24;
  var MAX_IMPORT = 65536;
  var EVAL = { HORIZON: 5, EMBARGO: 11, IS_SHARE: 0.6, TOP_SHARE: 0.2, MIN_CROSS: 8, RECENT: 20, CLUSTER_GAP: 4, FRICTION: 0.003 };

  function dict(o) {
    var d = Object.create(null); // 没有原型：查 constructor / __proto__ 这类名字只会得到「不认识」
    Object.keys(o).forEach(function (k) {
      d[k] = o[k];
    });
    return d;
  }
  var NAMES = dict({ close: "收盘价", open: "开盘价", high: "最高价", low: "最低价", vol: "成交量", turn: "换手率", mkt: "大盘（上证指数）收盘", hs300: "沪深300 指数收盘" });
  /* 参数形状：s = 一列数；n = 直接写出来的整数窗口；x = 整数窗口或另一列数（max / min 两用） */
  var FUNCS = dict({
    ma: { sig: "sn", what: "最近 n 天的平均" },
    ema: { sig: "sn", what: "最近 n 天的指数平均（越近的天权重越大）" },
    std: { sig: "sn", what: "最近 n 天的波动（标准差）", min: 2 },
    max: { sig: "sx", what: "最近 n 天的最大值；或两列数里较大的那个" },
    min: { sig: "sx", what: "最近 n 天的最小值；或两列数里较小的那个" },
    atr: { sig: "n", what: "最近 n 天的平均真实波幅", min: 2 },
    rsi: { sig: "n", what: "最近 n 天的涨跌力度（0 到 100）", min: 2 },
    delay: { sig: "sn", what: "n 天前的值", max: LIMITS.DELAY },
    rank_pct: { sig: "sn", what: "今天的值在最近 n 天里排第几（0 最低，1 最高）", min: 2 },
    abs: { sig: "s", what: "绝对值" },
  });
  var ALLOWED = "能用的名字：" + Object.keys(NAMES).join("、") + "；能用的函数：" + Object.keys(FUNCS).join("、") + "。";

  function freeze(o) {
    if (o && typeof o === "object" && !Object.isFrozen(o)) {
      Object.freeze(o);
      Object.keys(o).forEach(function (k) {
        freeze(o[k]);
      });
    }
    return o;
  }
  function fail(msg, pos) {
    return { ok: false, error: msg, pos: pos === undefined ? null : pos };
  }

  /* ---------------- 一、拆词 ---------------- */
  function tokenize(src) {
    var out = [];
    var i = 0;
    while (i < src.length) {
      var ch = src[i];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        i++;
        continue;
      }
      var rest = src.slice(i);
      var m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
      if (m) {
        var v = Number(m[0]);
        if (!isFinite(v)) return fail("第 " + (i + 1) + " 个字符开始的数字太大了。", i);
        out.push({ k: "num", v: v, pos: i });
        i += m[0].length;
        continue;
      }
      m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
      if (m) {
        out.push({ k: "id", v: m[0], pos: i });
        i += m[0].length;
        continue;
      }
      var two = src.slice(i, i + 2);
      if (two === ">=" || two === "<=" || two === "==" || two === "!=") {
        out.push({ k: "op", v: two, pos: i });
        i += 2;
        continue;
      }
      if ("+-*/(),<>".indexOf(ch) >= 0) {
        out.push({ k: "op", v: ch, pos: i });
        i++;
        continue;
      }
      return fail("第 " + (i + 1) + " 个字符「" + ch + "」不认识：公式里只能写数字、名字、+ - * /、比较号、逗号和括号。", i);
    }
    return { ok: true, tokens: out };
  }

  /* ---------------- 二、建语法树（递归下降） ---------------- */
  function parse(expr) {
    if (typeof expr !== "string") return fail("公式必须是一行文字。");
    var src = expr.trim();
    if (!src) return fail("公式是空的。先点一个模板，或者写一个最简单的：close / ma(close, 20)");
    if (src.length > LIMITS.EXPR) return fail("公式太长了（" + src.length + " 个字符，上限 " + LIMITS.EXPR + "）。因子越复杂越容易过拟合，拆简单一点。");
    var tk = tokenize(src);
    if (!tk.ok) return tk;
    var toks = tk.tokens;
    var p = 0;
    var nodes = 0;
    var maxDepth = 0;
    var uses = Object.create(null);
    var err = null;
    function bad(msg, pos) {
      if (!err) err = fail(msg, pos);
      return null;
    }
    function node(n, depth) {
      nodes++;
      if (depth > maxDepth) maxDepth = depth;
      if (nodes > LIMITS.NODES) return bad("公式里的零件太多了（上限 " + LIMITS.NODES + " 个）。拆简单一点。");
      if (depth > LIMITS.DEPTH) return bad("括号套得太深了（上限 " + LIMITS.DEPTH + " 层）。");
      return n;
    }
    function peek() {
      return toks[p] || null;
    }
    function isOp(v) {
      var t = toks[p];
      return !!t && t.k === "op" && t.v === v;
    }
    function windowArg(fn, spec, arg, tok) {
      var lo = spec.min || 1,
        hi = spec.max || LIMITS.WINDOW;
      if (arg.t === "neg" && arg.x && arg.x.t === "num") return bad(fn + " 的天数不能是负数：只能往回看，没有未来的数据可用。", tok.pos);
      if (arg.t !== "num") return bad(fn + " 的天数要直接写一个整数（比如 20），不能写成名字或算式。", tok.pos);
      if (Math.floor(arg.v) !== arg.v || arg.v < lo || arg.v > hi) return bad(fn + " 的天数要是 " + lo + " 到 " + hi + " 之间的整数" + (fn === "delay" && arg.v === 0 ? "（0 天前就是今天，直接写名字即可）" : "") + "。", tok.pos);
      return arg.v;
    }
    function call(nameTok, depth) {
      var fn = nameTok.v;
      var spec = FUNCS[fn];
      if (!spec) return bad("不认识的函数「" + fn + "」。" + ALLOWED, nameTok.pos);
      p++; // (
      var args = [];
      if (!isOp(")")) {
        for (;;) {
          var a = parseCmp(depth + 1);
          if (!a) return null;
          args.push(a);
          if (isOp(",")) {
            p++;
            continue;
          }
          break;
        }
      }
      if (!isOp(")")) return bad(fn + "( 后面少了右括号。", peek() ? peek().pos : src.length);
      p++;
      var sig = spec.sig;
      if (args.length !== sig.length) return bad(fn + " 要 " + sig.length + " 个参数（" + spec.what + "），这里写了 " + args.length + " 个。", nameTok.pos);
      var out = { t: "call", fn: fn, args: [] };
      for (var i = 0; i < sig.length; i++) {
        var kind = sig[i];
        if (kind === "n" || (kind === "x" && args[i].t === "num")) {
          var w = windowArg(fn, spec, args[i], nameTok);
          if (w === null) return null;
          out.n = w;
          if (kind === "x") out.roll = true;
        } else if (kind === "x" && args[i].t === "neg" && args[i].x && args[i].x.t === "num") {
          return bad(fn + " 的天数不能是负数：只能往回看，没有未来的数据可用。", nameTok.pos);
        } else out.args.push(args[i]);
      }
      return node(out, depth);
    }
    function parsePrimary(depth) {
      var t = peek();
      if (!t) return bad("公式没写完：这里应该有一个数、名字或括号。", src.length);
      if (t.k === "num") {
        p++;
        return node({ t: "num", v: t.v }, depth);
      }
      if (t.k === "id") {
        p++;
        if (isOp("(")) return call(t, depth);
        if (FUNCS[t.v]) return bad("「" + t.v + "」是函数，后面要带括号，比如 " + t.v + "(" + (FUNCS[t.v].sig[0] === "s" ? "close" + (FUNCS[t.v].sig.length > 1 ? ", 20" : "") : "14") + ")。", t.pos);
        if (!NAMES[t.v]) return bad("不认识的名字「" + t.v + "」。" + ALLOWED, t.pos);
        uses[t.v] = true;
        return node({ t: "id", name: t.v }, depth);
      }
      if (t.v === "(") {
        p++;
        var inner = parseCmp(depth + 1);
        if (!inner) return null;
        if (!isOp(")")) return bad("少了一个右括号。", peek() ? peek().pos : src.length);
        p++;
        return inner;
      }
      return bad("第 " + (t.pos + 1) + " 个字符「" + t.v + "」放错了地方：这里应该是一个数、名字或括号。", t.pos);
    }
    function parseUnary(depth) {
      if (isOp("-")) {
        p++;
        var x = parseUnary(depth + 1);
        return x ? node({ t: "neg", x: x }, depth) : null;
      }
      return parsePrimary(depth);
    }
    function parseBin(next, ops, depth) {
      var left = next(depth);
      while (left && peek() && peek().k === "op" && ops.indexOf(peek().v) >= 0) {
        var op = toks[p++].v;
        var right = next(depth);
        if (!right) return null;
        left = node({ t: "bin", op: op, a: left, b: right }, depth);
      }
      return left;
    }
    function parseMul(depth) {
      return parseBin(parseUnary, ["*", "/"], depth);
    }
    function parseAdd(depth) {
      return parseBin(parseMul, ["+", "-"], depth);
    }
    var CMP = [">", "<", ">=", "<=", "==", "!="];
    function parseCmp(depth) {
      var left = parseAdd(depth);
      if (left && peek() && peek().k === "op" && CMP.indexOf(peek().v) >= 0) {
        var op = toks[p++].v;
        var right = parseAdd(depth);
        if (!right) return null;
        left = node({ t: "bin", op: op, a: left, b: right }, depth);
        if (left && peek() && peek().k === "op" && CMP.indexOf(peek().v) >= 0) return bad("一处只能比较一次；要连着比，请给前一半加上括号。", peek().pos);
      }
      return left;
    }
    var ast = parseCmp(1);
    if (!err && ast && p < toks.length) bad("第 " + (toks[p].pos + 1) + " 个字符「" + toks[p].v + "」多出来了：两个量之间要有运算符。", toks[p].pos);
    if (err || !ast) return err || fail("公式看不懂。");
    return { ok: true, ast: freeze(ast), nodes: nodes, depth: maxDepth, uses: Object.keys(uses) };
  }

  /* ---------------- 三、逐根 K 线求值（每个值只用当天及之前的数据） ---------------- */
  function fill(n, v) {
    var a = new Array(n);
    for (var i = 0; i < n; i++) a[i] = v;
    return a;
  }
  function rolling(x, n, fn) {
    var N = x.length,
      out = fill(N, NaN);
    for (var i = n - 1; i < N; i++) {
      var ok = true;
      for (var j = i - n + 1; j <= i; j++)
        if (!isFinite(x[j])) {
          ok = false;
          break;
        }
      if (ok) out[i] = fn(x, i - n + 1, i);
    }
    return out;
  }
  var ROLL = {
    ma: function (x, a, b) {
      var s = 0;
      for (var i = a; i <= b; i++) s += x[i];
      return s / (b - a + 1);
    },
    std: function (x, a, b) {
      var n = b - a + 1,
        m = 0,
        s = 0,
        i;
      for (i = a; i <= b; i++) m += x[i];
      m /= n;
      for (i = a; i <= b; i++) s += (x[i] - m) * (x[i] - m);
      return Math.sqrt(s / (n - 1));
    },
    max: function (x, a, b) {
      var m = -Infinity;
      for (var i = a; i <= b; i++) if (x[i] > m) m = x[i];
      return m;
    },
    min: function (x, a, b) {
      var m = Infinity;
      for (var i = a; i <= b; i++) if (x[i] < m) m = x[i];
      return m;
    },
    rank_pct: function (x, a, b) {
      var k = 0;
      for (var i = a; i <= b; i++) if (x[i] <= x[b]) k++;
      return k / (b - a + 1);
    },
  };
  function ema(x, n) {
    var N = x.length,
      out = fill(N, NaN),
      alpha = 2 / (n + 1);
    for (var i = n - 1; i < N; i++) {
      if (!isFinite(x[i])) continue;
      if (isFinite(out[i - 1])) out[i] = out[i - 1] + alpha * (x[i] - out[i - 1]);
      else {
        var s = 0,
          ok = true;
        for (var j = i - n + 1; j <= i; j++) {
          if (!isFinite(x[j])) ok = false;
          s += x[j];
        }
        if (ok) out[i] = s / n;
      }
    }
    return out;
  }
  function atr(cols, n) {
    var N = cols.close.length,
      out = fill(N, NaN);
    for (var i = n; i < N; i++) {
      var s = 0;
      for (var j = i - n + 1; j <= i; j++) s += Math.max(cols.high[j] - cols.low[j], Math.abs(cols.high[j] - cols.close[j - 1]), Math.abs(cols.low[j] - cols.close[j - 1]));
      out[i] = s / n;
    }
    return out;
  }
  /* Wilder 平滑，和 SwingQuantEngine 的 RSI14 同一个算法、同样保留两位小数 */
  function rsi(c, n) {
    var N = c.length,
      out = fill(N, NaN);
    if (N <= n) return out;
    var up = 0,
      dn = 0,
      i,
      d;
    for (i = 1; i <= n; i++) {
      d = c[i] - c[i - 1];
      if (d > 0) up += d;
      else dn -= d;
    }
    up /= n;
    dn /= n;
    out[n] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    for (i = n + 1; i < N; i++) {
      d = c[i] - c[i - 1];
      up = (up * (n - 1) + (d > 0 ? d : 0)) / n;
      dn = (dn * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = dn === 0 ? 100 : +(100 - 100 / (1 + up / dn)).toFixed(2);
    }
    return out;
  }
  var BIN = dict({
    "+": function (a, b) { return a + b; },
    "-": function (a, b) { return a - b; },
    "*": function (a, b) { return a * b; },
    "/": function (a, b) { return b === 0 ? NaN : a / b; },
    ">": function (a, b) { return a > b ? 1 : 0; },
    "<": function (a, b) { return a < b ? 1 : 0; },
    ">=": function (a, b) { return a >= b ? 1 : 0; },
    "<=": function (a, b) { return a <= b ? 1 : 0; },
    "==": function (a, b) { return a === b ? 1 : 0; },
    "!=": function (a, b) { return a !== b ? 1 : 0; },
  });
  function run(nd, cols, N) {
    var i, out, a, b;
    switch (nd.t) {
      case "num":
        return fill(N, nd.v);
      case "id":
        return cols[nd.name];
      case "neg":
        a = run(nd.x, cols, N);
        out = new Array(N);
        for (i = 0; i < N; i++) out[i] = -a[i];
        return out;
      case "bin":
        a = run(nd.a, cols, N);
        b = run(nd.b, cols, N);
        out = new Array(N);
        var f = BIN[nd.op];
        for (i = 0; i < N; i++) {
          var v = isFinite(a[i]) && isFinite(b[i]) ? f(a[i], b[i]) : NaN;
          out[i] = isFinite(v) ? v : NaN;
        }
        return out;
      case "call":
        if (nd.fn === "atr") return atr(cols, nd.n);
        if (nd.fn === "rsi") return rsi(cols.close, nd.n);
        a = run(nd.args[0], cols, N);
        if (nd.fn === "abs") {
          out = new Array(N);
          for (i = 0; i < N; i++) out[i] = Math.abs(a[i]);
          return out;
        }
        if (nd.fn === "ema") return ema(a, nd.n);
        if (nd.fn === "delay") {
          out = fill(N, NaN);
          for (i = nd.n; i < N; i++) out[i] = a[i - nd.n];
          return out;
        }
        if ((nd.fn === "max" || nd.fn === "min") && !nd.roll) {
          b = run(nd.args[1], cols, N);
          out = new Array(N);
          for (i = 0; i < N; i++) out[i] = isFinite(a[i]) && isFinite(b[i]) ? (nd.fn === "max" ? Math.max(a[i], b[i]) : Math.min(a[i], b[i])) : NaN;
          return out;
        }
        return rolling(a, nd.n, ROLL[nd.fn]);
    }
    return fill(N, NaN);
  }
  function columns(bars, extra) {
    var N = bars.length;
    var cols = { close: new Array(N), open: new Array(N), high: new Array(N), low: new Array(N), vol: new Array(N), turn: new Array(N), mkt: new Array(N), hs300: new Array(N) };
    var byDate = function (list) {
      if (!Array.isArray(list)) return null;
      var m = Object.create(null);
      for (var j = 0; j < list.length; j++) if (list[j] && list[j].d) m[list[j].d] = Number(list[j].c);
      return m;
    };
    var mk = byDate(extra && extra.mkt);
    var hs = byDate(extra && extra.hs300);
    for (var i = 0; i < N; i++) {
      var b = bars[i] || {};
      cols.close[i] = Number(b.c);
      cols.open[i] = Number(b.o);
      cols.high[i] = Number(b.h);
      cols.low[i] = Number(b.l);
      cols.vol[i] = Number(b.v);
      // 换手率：日线里带了才有；不带就是 NaN，不拿成交量去猜
      cols.turn[i] = b.turn !== undefined && b.turn !== null ? Number(b.turn) : NaN;
      cols.mkt[i] = mk && mk[b.d] > 0 ? mk[b.d] : NaN;
      cols.hs300[i] = hs && hs[b.d] > 0 ? hs[b.d] : NaN;
    }
    return cols;
  }
  /* 数据集里沪深300 日线挂在哪：显式的 hs300_bars，或指数日线表里的 sh000300。没有就是没有，hs300 那一列全是 NaN。 */
  function hs300Of(ds) {
    if (!ds) return null;
    if (Array.isArray(ds.hs300_bars) && ds.hs300_bars.length) return ds.hs300_bars;
    var ib = ds.index_bars && ds.index_bars.sh000300;
    return Array.isArray(ib) && ib.length ? ib : null;
  }
  /* bars：已清洗的日线（旧 → 新）；extra.mkt：大盘日线，用来算 mkt；extra.hs300：沪深300 日线。返回每根 K 线一个值，算不出来的是 NaN。 */
  function compute(expr, bars, extra) {
    var pr = typeof expr === "string" ? parse(expr) : expr && expr.ok ? expr : fail("公式看不懂。");
    if (!pr.ok) return pr;
    if (!Array.isArray(bars) || !bars.length) return fail("没有日线，算不了。");
    var series = run(pr.ast, columns(bars, extra), bars.length);
    return { ok: true, series: series, uses: pr.uses };
  }

  /* ---------------- 四、六个积木模板 ---------------- */
  var TEMPLATES = freeze([
    {
      id: "tpl_shrink_pullback",
      name: "缩量回踩比",
      expr: "ma(vol, 3) / ma(vol, 20)",
      dir: -1,
      plain: "最近三天的成交量，是平时（二十天平均）的几成。",
      teach: "股价回落的时候，如果成交量也跟着缩下来，说明想卖的人不多，只是没人追；放着量往下掉才是真有人在跑。这个数越小，回踩越「安静」。",
      tweak: "把 3 改成 5 看得更稳，改成 1 更灵敏但更吵。每改一次都算多试一次，灯会更难绿，改之前先想清楚为什么改。",
    },
    {
      id: "tpl_breakout_thrust",
      name: "放量突破推力",
      expr: "(close / delay(max(high, 20), 1) - 1) * (vol / ma(vol, 20))",
      dir: 1,
      plain: "收盘价比此前二十天的最高价高出多少，再乘上当天成交量是平时的几倍。",
      teach: "突破前高那天，有没有真金白银跟上。价格过了前高但量没放大，多半是假突破；又过前高、量又是平时的一倍半以上，才算有推力。没过前高时这个数是负的。",
      tweak: "把 20 改成 60 只看更大级别的突破。别把乘号后面那一半删掉，没有成交量确认的突破最容易骗人。",
    },
    {
      id: "tpl_upper_shadow",
      name: "长上影抛压比",
      expr: "(high - max(open, close)) / (high - low + 0.01)",
      dir: -1,
      plain: "上影线占当天整根 K 线的几成（0 是没有上影线，接近 1 是冲高后全被砸回来）。",
      teach: "盘中冲上去又被卖回来，留下一根长长的上影线，说明上面有人等着卖。这个数越大，抛压越重；连着几天都大，更要小心。",
      tweak: "想看连续几天的抛压，把整条公式包进 ma( … , 3)。分母里的 0.01 只是防止一字板时除以零，不用动。",
    },
    {
      id: "tpl_relative_strength",
      name: "20日抗跌相对强度",
      expr: "(close / delay(close, 20)) / (mkt / delay(mkt, 20)) - 1",
      dir: 1,
      plain: "这二十天里，它比大盘多涨了多少（或者少跌了多少）。",
      teach: "大盘跌的时候它不怎么跌，大盘一企稳它先涨，这种票有人护着。正数是比大盘强，负数是比大盘弱。它比的是相对强弱，不是自己涨了多少。",
      tweak: "把两处 20 同时改成 10 看短期强弱，改成 60 看中期。两处要一起改，否则比的就不是同一段时间。",
    },
    {
      id: "tpl_vol_squeeze",
      name: "波动率压缩比",
      expr: "std(close, 5) / std(close, 20)",
      dir: -1,
      plain: "最近五天的波动，是最近二十天波动的几成。",
      teach: "股价横着走、每天的涨跌越来越小，像弹簧被压紧，之后往往会选一个方向走出来。这个数越小，压得越紧。它只说「快要动了」，不说往哪边动。",
      tweak: "它不分方向，最好和「放量突破推力」一起看。试得越多越容易碰巧好看，换参数前先看一眼体检卡上的「试了几个」。",
    },
    {
      id: "tpl_accumulation_slope",
      name: "资金持续吸筹斜率",
      expr: "(ma((close - low - (high - close)) / (high - low + 0.01) * vol, 5) - ma((close - low - (high - close)) / (high - low + 0.01) * vol, 20)) / ma(vol, 20)",
      dir: 1,
      plain: "收盘是不是越来越常收在当天高位、而且带着量：近五天比近二十天强多少。",
      teach: "一天里收在高位，说明尾盘有人愿意接；带着量收在高位，说明接的人花了真钱。近五天比近二十天更强，就是有人在持续往里买。负数则是越来越常收在低位。",
      tweak: "把 5 改成 10 更平滑。这条公式已经够长了，再往里加条件之前，先看它在冻结样本外是不是还站得住。",
    },
  ]);
  /* 内置十项的「说好的方向」：各自公式页上写的偏买区间在数轴的哪一头 */
  var BUILTINS = freeze([
    { id: "RSV20", dir: -1 }, { id: "RESI20", dir: -1 }, { id: "IMXD20", dir: 1 }, { id: "ER20", dir: -1 }, { id: "CORD20", dir: 1 },
    { id: "WVMA20", dir: -1 }, { id: "CMF20", dir: 1 }, { id: "ALPHA54", dir: 1 }, { id: "RSI14", dir: -1 }, { id: "BIAS20", dir: -1 },
  ]);

  /* ---------------- 五、校验 + JSON 导入导出 ---------------- */
  var BAD_TEXT = /[<>&"'`\\\u0000-\u001f]/;
  function hashId(text) {
    var h = 5381;
    for (var i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return "f_" + h.toString(36);
  }
  function validateFactor(def) {
    if (!def || typeof def !== "object") return fail("这一条不是一个因子。");
    var name = typeof def.name === "string" ? def.name.trim() : "";
    if (!name) return fail("因子要有个名字。");
    if (name.length > 24) return fail("名字太长了（上限 24 个字）。");
    if (BAD_TEXT.test(name)) return fail("名字里不能有尖括号、引号这类符号。");
    var pr = parse(def.expr);
    if (!pr.ok) return fail("公式不能用：" + pr.error);
    var dir = def.dir === undefined || def.dir === 1 ? 1 : def.dir === -1 ? -1 : null;
    if (dir === null) return fail("方向只能是 1（数值越大越好）或 -1（数值越小越好）。");
    var expr = String(def.expr).trim();
    var note = typeof def.note === "string" ? def.note.replace(new RegExp(BAD_TEXT.source, "g"), "").slice(0, 80) : "";
    var id = typeof def.id === "string" && /^[A-Za-z0-9_\-]{1,32}$/.test(def.id) ? def.id : hashId(name + "|" + expr);
    return { ok: true, factor: { id: id, name: name, expr: expr, dir: dir, note: note } };
  }
  function exportJson(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (f) {
      var v = validateFactor(f);
      if (v.ok) out.push(v.factor);
    });
    return JSON.stringify({ kind: "guanchao-factors", v: 1, factors: out }, null, 2);
  }
  function importJson(text) {
    if (typeof text !== "string" || !text.trim()) return fail("没有内容可导入。");
    if (text.length > MAX_IMPORT) return fail("文件太大了（上限 64KB）。");
    var j = null;
    try {
      j = JSON.parse(text);
    } catch (e) {
      return fail("这不是一份 JSON：复制时可能少了括号或引号。");
    }
    if (!j || typeof j !== "object" || j.kind !== "guanchao-factors" || !Array.isArray(j.factors)) return fail("这不是观潮导出的因子文件（缺少 kind: guanchao-factors 或 factors 列表）。");
    var kept = [],
      rejected = [],
      seen = Object.create(null);
    j.factors.forEach(function (raw, idx) {
      var label = raw && typeof raw === "object" && typeof raw.name === "string" ? raw.name.slice(0, 24) : "第 " + (idx + 1) + " 条";
      var v = validateFactor(raw);
      if (!v.ok) return void rejected.push({ name: label, why: v.error });
      if (kept.length >= MAX_FACTORS) return void rejected.push({ name: label, why: "超过 " + MAX_FACTORS + " 个的上限，没有导入。" });
      var f = v.factor;
      var id = f.id,
        k = 2;
      while (seen[id]) id = (f.id + "_" + k++).slice(-32);
      seen[id] = true;
      f.id = id;
      kept.push(f);
    });
    return { ok: true, factors: kept, rejected: rejected };
  }

  /* ---------------- 六、滚动样本外体检 ---------------- */
  function ranks(a) {
    var idx = a
      .map(function (v, i) {
        return [v, i];
      })
      .sort(function (x, y) {
        return x[0] - y[0];
      });
    var r = new Array(a.length);
    var i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      var avg = (i + j) / 2 + 1;
      for (var k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  }
  function spearman(x, y) {
    var n = x.length;
    if (n < 3) return null;
    var rx = ranks(x),
      ry = ranks(y);
    var mx = 0,
      my = 0,
      i;
    for (i = 0; i < n; i++) {
      mx += rx[i];
      my += ry[i];
    }
    mx /= n;
    my /= n;
    var sxy = 0,
      sxx = 0,
      syy = 0;
    for (i = 0; i < n; i++) {
      sxy += (rx[i] - mx) * (ry[i] - my);
      sxx += (rx[i] - mx) * (rx[i] - mx);
      syy += (ry[i] - my) * (ry[i] - my);
    }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
  }
  function r4(v) {
    return Math.round(v * 10000) / 10000;
  }
  function unverified(def, why) {
    return { status: "UNVERIFIED", id: def && def.id, dir: def && def.dir === -1 ? -1 : 1, reason: why };
  }
  /* def：{id,name,expr,dir} 或内置项 {id,dir,builtin:true}；dataset：{watchlist, stock_bars, sse_bars}；opts.trials：这次一共试了几个因子 */
  function evaluate(def, dataset, opts) {
    def = def || {};
    var engine = (opts && opts.engine) || root.SwingQuantEngine;
    if (!engine || !engine.samplePool) return unverified(def, "统计引擎没有加载。");
    var dir = def.dir === -1 ? -1 : 1;
    var pr = null;
    if (!def.builtin) {
      pr = parse(def.expr);
      if (!pr.ok) return unverified(def, "公式不能用：" + pr.error);
    }
    var ds = dataset || {};
    var pool = engine.samplePool(ds);
    var samples = (pool && pool.samples) || [];
    var dates = (pool && pool.datesSorted) || [];
    if (samples.length < 200 || dates.length < 40) return unverified(def, "股票池里的历史样本太少（" + samples.length + " 个），没法分出样本内和样本外。");
    var T = dates.length;
    var cut = Math.floor(T * EVAL.IS_SHARE);
    var oosFrom = cut + EVAL.EMBARGO;
    if (T - oosFrom < EVAL.MIN_CROSS) return unverified(def, "历史太短：留出 " + EVAL.EMBARGO + " 天禁运之后，样本外不足 " + EVAL.MIN_CROSS + " 个交易日。");
    var isEnd = dates[cut - 1],
      oosStart = dates[oosFrom];
    // 每只票算一遍整列；样本池里的 tauIdx 就是这列的下标（同一份清洗后的日线）
    var seriesOf = Object.create(null);
    var barsOf = Object.create(null);
    var valueAt = function (s) {
      if (def.builtin) return Number(s.feat && s.feat[def.id]);
      if (!seriesOf[s.code]) {
        barsOf[s.code] = engine.cleanTradableBars(ds.stock_bars && ds.stock_bars[s.code]);
        seriesOf[s.code] = run(pr.ast, columns(barsOf[s.code], { mkt: ds.sse_bars, hs300: hs300Of(ds) }), barsOf[s.code].length);
      }
      return seriesOf[s.code][s.tauIdx];
    };
    var rows = [];
    var lo = Infinity,
      hi = -Infinity;
    for (var i = 0; i < samples.length; i++) {
      var v = valueAt(samples[i]);
      if (!isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      rows.push({ v: v, s: samples[i] });
    }
    if (rows.length < 200) return unverified(def, pr && pr.uses.indexOf("turn") >= 0 ? "日线里没有换手率这一列，带 turn 的公式算不出来。" : pr && pr.uses.indexOf("mkt") >= 0 && !Array.isArray(ds.sse_bars) ? "没有大盘日线，带 mkt 的公式算不出来。" : pr && pr.uses.indexOf("hs300") >= 0 && !hs300Of(ds) ? "沪深300 的日线还没取到，带 hs300 的公式暂时算不出来（稍等几秒会自动补上）。" : "这个公式在现有日线上算不出足够多的数（只有 " + rows.length + " 个）。");
    if (!(hi - lo > 1e-12)) return unverified(def, "所有股票每一天的读数都一样，没有区分度，排不出先后。");
    // 阈值只用样本内那段日线上的读数来定（不看标签、不看之后的任何一根 K 线），定完就冻结
    var isVals = [];
    if (def.builtin) {
      rows.forEach(function (r) {
        if (r.s.date <= isEnd) isVals.push(r.v);
      });
    } else {
      Object.keys(seriesOf).forEach(function (code) {
        var bb = barsOf[code],
          ss = seriesOf[code];
        for (var k = 20; k < bb.length && bb[k].d <= isEnd; k++) if (isFinite(ss[k])) isVals.push(ss[k]);
      });
    }
    if (isVals.length < 100) return unverified(def, "样本内能算出数的只有 " + isVals.length + " 个，定不了阈值。");
    isVals.sort(function (a, b) {
      return a - b;
    });
    var q = dir === 1 ? 1 - EVAL.TOP_SHARE : EVAL.TOP_SHARE;
    var threshold = isVals[Math.min(isVals.length - 1, Math.max(0, Math.round(q * (isVals.length - 1))))];
    var block = function (from, to) {
      var byDate = Object.create(null);
      var picked = [];
      var lastTau = Object.create(null);
      rows.forEach(function (r) {
        var d = r.s.date;
        if (d < from || d > to) return;
        (byDate[d] = byDate[d] || []).push(r);
        if (dir === 1 ? r.v >= threshold : r.v <= threshold) {
          var c = r.s.code;
          if (lastTau[c] !== undefined && Math.abs(r.s.tauIdx - lastTau[c]) <= EVAL.CLUSTER_GAP) return;
          lastTau[c] = r.s.tauIdx;
          picked.push(r.s);
        }
      });
      var ics = [];
      var perDate = [];
      Object.keys(byDate)
        .sort()
        .forEach(function (d) {
          var g = byDate[d];
          if (g.length < EVAL.MIN_CROSS) return;
          var ic = spearman(
            g.map(function (r) { return r.v; }),
            g.map(function (r) { return r.s.fwd[EVAL.HORIZON].ret; })
          );
          if (ic !== null) {
            ics.push(ic);
            perDate.push({ d: d, ic: ic });
          }
        });
      var st = engine.summarizeMatches(picked)[EVAL.HORIZON];
      return { ic: ics.length ? r4(ics.reduce(function (a, b) { return a + b; }, 0) / ics.length) : null, icDates: ics.length, n: picked.length, winRate: st.winRate, payoff: st.payoff, meanRet: st.meanRet, medianRet: st.medianRet, picked: picked, perDate: perDate };
    };
    var IS = block(dates[0], isEnd);
    var OOS = block(oosStart, dates[T - 1]);
    if (IS.ic === null || OOS.ic === null) return unverified(def, "同一天能排序的股票不足 " + EVAL.MIN_CROSS + " 只，算不出排序相关。");
    var tail = OOS.perDate.slice(-EVAL.RECENT);
    var recent = { dates: tail.length, ic: tail.length >= 5 ? r4(tail.reduce(function (a, b) { return a + b.ic; }, 0) / tail.length) : null, from: tail.length ? tail[0].d : "", to: tail.length ? tail[tail.length - 1].d : "" };
    var trials = Math.max(1, Math.round(Number(opts && opts.trials) || 1));
    var gate = engine.evaluateOverfittingGates(IS.picked.concat(OOS.picked), dates, 1, trials);
    var slim = function (b) {
      return { ic: b.ic, icDates: b.icDates, n: b.n, winRate: b.winRate, payoff: b.payoff, meanRet: b.meanRet, medianRet: b.medianRet };
    };
    return {
      status: "OK",
      id: def.id,
      dir: dir,
      reason: "",
      horizon: EVAL.HORIZON,
      friction: EVAL.FRICTION,
      tPlus1: true,
      trials: trials,
      threshold: r4(threshold),
      thresholdFrom: "IS",
      topShare: EVAL.TOP_SHARE,
      split: { embargo: EVAL.EMBARGO, totalDates: T, isDates: cut, embargoDates: EVAL.EMBARGO, oosDates: T - oosFrom, isStart: dates[0], isEnd: isEnd, oosStart: oosStart, oosEnd: dates[T - 1] },
      is: slim(IS),
      oos: slim(OOS),
      recent: recent,
      dsrPct: gate.dsrPct,
      nEff: gate.nEff,
    };
  }
  /* 排行榜：内置十项 + 六个模板 + 自建。榜上有几行，就算试了几个因子（降偏夏普按这个数扣水分）。 */
  function leaderboard(dataset, mine, opts) {
    var defs = BUILTINS.map(function (b) {
      return { kind: "builtin", id: b.id, name: b.id, expr: "", dir: b.dir, builtin: true };
    })
      .concat(
        TEMPLATES.map(function (t) {
          return { kind: "template", id: t.id, name: t.name, expr: t.expr, dir: t.dir };
        })
      )
      .concat(
        (Array.isArray(mine) ? mine : []).slice(0, MAX_FACTORS).map(function (f) {
          return { kind: "mine", id: f.id, name: f.name, expr: f.expr, dir: f.dir === -1 ? -1 : 1 };
        })
      );
    var trials = Math.max(defs.length, Math.round(Number(opts && opts.trials) || 0));
    var split = null;
    var rows = defs.map(function (d) {
      var st = evaluate(d, dataset, { trials: trials, engine: opts && opts.engine });
      if (st.status === "OK" && !split) split = st.split;
      return { kind: d.kind, id: d.id, name: d.name, expr: d.expr, dir: d.dir, stats: st };
    });
    var score = function (r) {
      return r.stats.status === "OK" ? r.stats.oos.ic * r.dir : -9;
    };
    rows.sort(function (a, b) {
      return score(b) - score(a);
    });
    return { rows: rows, trials: trials, split: split };
  }
  /* 一只股票今天的读数（给「现在读数是多少」用）；算不出来是 null */
  function lastValue(expr, bars, extra) {
    var r = compute(expr, bars, extra);
    if (!r.ok) return null;
    var v = r.series[r.series.length - 1];
    return isFinite(v) ? v : null;
  }

  /* ---------------- 七、中文积木：三个下拉框拼出一条合法公式 ----------------
   * 「找什么盘面现象」×「观察几天窗口」×「跟谁比」→ 一条能过上面白名单解释器的公式 + 逐段大白话。
   * 这里只是把写公式的手换成点选：拼出来的东西和手写的一样要过样本外体检，不会因为是积木就给绿灯。
   * 「跟自身 20 日常态比」统一用 rank_pct(…, 20)：今天的读数在自己最近 20 天里排第几；
   * 「跟沪深300 大盘比」统一是「它的读数 减 沪深300 的同一个读数」（hs300 = 沪深300 指数收盘，真实日线）。 */
  var BOX = "(close - min(low, N)) / (max(high, N) - min(low, N))";
  var CLV = "(close - low) / (high - low)";
  var LEGO_WHAT = [
    {
      id: "dip_floor",
      label: "缩量回踩地板",
      hint: "跌回最近一段的箱底，而且成交在萎缩（没人抢着卖）",
      self: { expr: BOX + " + rank_pct(vol, 20)", dir: -1, words: [[BOX, "收盘价站在最近 N 天箱体的哪个高度：0 是地板，1 是天花板"], ["rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越接近 0 越缩量"], ["+", "两个数加起来：越小 = 越贴地板、越缩量"]] },
      hs300: { expr: BOX + " - (hs300 - min(hs300, N)) / (max(hs300, N) - min(hs300, N)) + rank_pct(vol, 20)", dir: -1, words: [[BOX, "收盘价站在最近 N 天箱体的哪个高度：0 是地板，1 是天花板"], ["(hs300 - min(hs300, N)) / (max(hs300, N) - min(hs300, N))", "沪深300 自己站在它 N 天箱体的哪个高度"], ["-", "相减：它比大盘更贴近地板多少"], ["rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越接近 0 越缩量"]] },
    },
    {
      id: "break_high",
      label: "放量突破前高",
      hint: "收盘站上最近一段的最高价，而且成交明显放大（有人真金白银在买）",
      self: { expr: "(close / delay(max(high, N), 1) - 1) * (1 + rank_pct(vol, 20))", dir: 1, words: [["delay(max(high, N), 1)", "到昨天为止，最近 N 天的最高价（今天不算，防止自己跟自己比）"], ["close / … - 1", "今天收盘比这个前高高出百分之几：正数 = 突破了"], ["1 + rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越放量，乘数越接近 2"]] },
      hs300: { expr: "(close / delay(max(high, N), 1) - hs300 / delay(max(hs300, N), 1)) * (1 + rank_pct(vol, 20))", dir: 1, words: [["close / delay(max(high, N), 1)", "今天收盘 ÷ 到昨天为止最近 N 天的最高价：大于 1 = 突破了"], ["hs300 / delay(max(hs300, N), 1)", "沪深300 的同一个比值"], ["-", "相减：它比大盘离突破更近（或突破得更多）多少"], ["1 + rank_pct(vol, 20)", "今天的成交量在自己最近 20 天里排第几：越放量，乘数越接近 2"]] },
    },
    {
      id: "resilient",
      label: "大盘跌它抗跌",
      hint: "这几天大盘在跌，它跌得少、甚至在涨",
      self: { expr: "rank_pct(close / delay(close, N) - 1, 20)", dir: 1, words: [["close / delay(close, N) - 1", "最近 N 天它一共涨跌了百分之几"], ["rank_pct(…, 20)", "这个涨跌幅在它自己最近 20 天里排第几：越接近 1 = 比自己平时强"]] },
      hs300: { expr: "(close / delay(close, N) - 1) - (hs300 / delay(hs300, N) - 1)", dir: 1, words: [["close / delay(close, N) - 1", "最近 N 天它一共涨跌了百分之几"], ["hs300 / delay(hs300, N) - 1", "同样这 N 天，沪深300 涨跌了百分之几"], ["-", "相减：它比大盘多涨（或少跌）了多少。大盘跌 3%、它只跌 1%，读数就是 +2%"]] },
    },
    {
      id: "squeeze",
      label: "波动越缩越紧",
      hint: "每天的涨跌幅越来越小，像弹簧被压紧，常出现在变盘之前",
      self: { expr: "rank_pct(std(close, N) / ma(close, N), 20)", dir: -1, words: [["std(close, N) / ma(close, N)", "最近 N 天收盘价的波动，占股价的百分之几"], ["rank_pct(…, 20)", "这个波动在它自己最近 20 天里排第几：越接近 0 = 压得越紧"]] },
      hs300: { expr: "std(close / delay(close, 1) - 1, N) - std(hs300 / delay(hs300, 1) - 1, N)", dir: -1, words: [["std(close / delay(close, 1) - 1, N)", "最近 N 天，它每天涨跌幅的波动有多大"], ["std(hs300 / delay(hs300, 1) - 1, N)", "同样这 N 天，沪深300 每天涨跌幅的波动"], ["-", "相减：它比大盘更安静多少（负数 = 比大盘还稳）"]] },
    },
    {
      id: "close_bid",
      label: "连续尾盘吸筹",
      hint: "连着几天收盘都收在当天的高位，说明收盘前总有人在买",
      self: { expr: "rank_pct(ma(" + CLV + ", N), 20)", dir: 1, words: [[CLV, "收盘价站在当天最低到最高之间的哪个位置：1 = 收在最高，0 = 收在最低"], ["ma(…, N)", "最近 N 天的平均收盘位置"], ["rank_pct(…, 20)", "这个平均值在它自己最近 20 天里排第几：越接近 1 = 尾盘越强"]] },
      hs300: { expr: "ma(" + CLV + ", N) - (hs300 / delay(hs300, N) - 1)", dir: 1, words: [[CLV, "收盘价站在当天最低到最高之间的哪个位置：1 = 收在最高，0 = 收在最低"], ["ma(…, N)", "最近 N 天的平均收盘位置"], ["hs300 / delay(hs300, N) - 1", "同样这 N 天，沪深300 涨跌了百分之几"], ["-", "相减：大盘越弱、它还天天收在高位，读数越大（逆势有人接）"]] },
    },
  ];
  var LEGO_WIN = [3, 5, 10, 20];
  var LEGO_REF = [
    { id: "self", label: "自身 20 日常态", hint: "跟它自己最近 20 天的平常水平比" },
    { id: "hs300", label: "沪深300 大盘", hint: "跟沪深300 指数同一段时间的表现比" },
  ];
  function legoCompose(pick) {
    pick = pick || {};
    var what = null,
      ref = null;
    LEGO_WHAT.forEach(function (w) {
      if (w.id === pick.what) what = w;
    });
    LEGO_REF.forEach(function (r) {
      if (r.id === pick.ref) ref = r;
    });
    var win = Number(pick.win);
    if (!what) return fail("先选一个要找的盘面现象。");
    if (LEGO_WIN.indexOf(win) < 0) return fail("观察窗口只能选 3、5、10、20 天。");
    if (!ref) return fail("选一下跟谁比。");
    var tpl = what[ref.id];
    var sub = function (t) {
      return t.replace(/\bN\b/g, String(win));
    };
    var expr = sub(tpl.expr);
    var pr = parse(expr);
    if (!pr.ok) return fail("这块积木拼不出合法公式：" + pr.error);
    return {
      ok: true,
      what: what.id,
      win: win,
      ref: ref.id,
      name: what.label + "·" + win + "天·" + (ref.id === "self" ? "比自己" : "比沪深300"),
      expr: expr,
      dir: tpl.dir,
      nodes: pr.nodes,
      uses: pr.uses,
      plain: "在找「" + what.label + "」：" + what.hint + "。看最近 " + win + " 天，跟" + ref.label + "比。读数越" + (tpl.dir === -1 ? "小" : "大") + "，越符合这个现象。",
      words: tpl.words.map(function (w) {
        return { code: sub(w[0]), zh: sub(w[1]).replace(/\bN\b/g, String(win)) };
      }),
    };
  }
  var LEGO = freeze({
    WHAT: LEGO_WHAT.map(function (w) {
      return { id: w.id, label: w.label, hint: w.hint };
    }),
    WIN: LEGO_WIN,
    REF: LEGO_REF,
  });

  var core = { LIMITS: LIMITS, MAX_FACTORS: MAX_FACTORS, EVAL: EVAL, NAMES: NAMES, FUNCS: FUNCS, TEMPLATES: TEMPLATES, BUILTINS: BUILTINS, parse: parse, compute: compute, lastValue: lastValue, validateFactor: validateFactor, exportJson: exportJson, importJson: importJson, evaluate: evaluate, leaderboard: leaderboard, spearman: spearman, LEGO: LEGO, legoCompose: legoCompose, hs300Of: hs300Of, columns: columns, run: run };
  return { core: core };
});
