(function (root) {
  'use strict';

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function busXs(mainX, count, gap, spacing) {
    if (gap === undefined) gap = 14;
    if (spacing === undefined) spacing = 10;
    var xs = [];
    for (var i = 0; i < count; i++) xs.push(mainX + gap + i * spacing);
    return xs;
  }

  var REACH = { major: 30, minor: 22 }; // vertical reach of the jog around a stop

  function routeLine(opts) {
    var x = opts.x, s = opts.start, end = opts.end;
    var stops = (opts.stops || []).slice().sort(function (a, b) { return a.y - b.y; });
    var d = 'M ' + s.x + ' ' + s.y + ' H ' + (x + 12) + ' L ' + x + ' ' + (s.y + 12);
    stops.forEach(function (st) {
      var jog = st.major ? 12 : 7;
      var reach = st.major ? REACH.major : REACH.minor;
      var ramp = reach - jog; // 45deg ramp: dy equals jog dx
      d += ' V ' + (st.y - reach) +
        ' L ' + (x + jog) + ' ' + (st.y - ramp) +
        ' V ' + (st.y + ramp) +
        ' L ' + x + ' ' + (st.y + reach);
    });
    if (end.type === 'pad') {
      d += ' V ' + (end.y - 12) + ' L ' + (x + 12) + ' ' + end.y + ' H ' + end.x;
    } else {
      d += ' V ' + end.y;
    }
    return d;
  }

  function pathPoints(d) {
    var tokens = d.trim().split(/[\s,]+/);
    var pts = [], cur = { x: 0, y: 0 }, i = 0;
    while (i < tokens.length) {
      var c = tokens[i++];
      if (c === 'M' || c === 'L') {
        cur = { x: parseFloat(tokens[i]), y: parseFloat(tokens[i + 1]) };
        i += 2;
      } else if (c === 'H') {
        cur = { x: parseFloat(tokens[i++]), y: cur.y };
      } else if (c === 'V') {
        cur = { x: cur.x, y: parseFloat(tokens[i++]) };
      } else {
        throw new Error('Unsupported path command: ' + c);
      }
      pts.push({ x: cur.x, y: cur.y });
    }
    return pts;
  }

  function chipPins(box, pitch, reserveLeft) {
    if (pitch === undefined) pitch = 40;
    function offsets(len) {
      var n = Math.floor((len - pitch) / pitch) + 1;
      if (n < 1) return [];
      var first = (len - (n - 1) * pitch) / 2;
      var out = [];
      for (var i = 0; i < n; i++) out.push(first + i * pitch);
      return out;
    }
    var pins = [];
    var right = box.left + box.width, bottom = box.top + box.height;
    offsets(box.width).forEach(function (o) {
      pins.push({ side: 'top', x: box.left + o, y: box.top });
      pins.push({ side: 'bottom', x: box.left + o, y: bottom });
    });
    offsets(box.height).forEach(function (o) {
      var y = box.top + o;
      pins.push({ side: 'right', x: right, y: y });
      if (reserveLeft && y >= reserveLeft.from && y <= reserveLeft.to) return;
      pins.push({ side: 'left', x: box.left, y: y });
    });
    return pins;
  }

  var OUT = {
    top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
    left: { x: -1, y: 0 }, right: { x: 1, y: 0 }
  };

  function inside(p, vp) {
    return p.x >= 0 && p.x <= vp.width && p.y >= 0 && p.y <= vp.height;
  }

  // Clip polyline at the viewport edge; returns {pts, clipped}.
  function clipRoute(pts, vp) {
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var p = pts[i - 1], q = pts[i];
      if (inside(q, vp)) { out.push(q); continue; }
      var dx = q.x - p.x, dy = q.y - p.y, t = 1;
      if (q.x < 0) t = Math.min(t, (0 - p.x) / dx);
      if (q.x > vp.width) t = Math.min(t, (vp.width - p.x) / dx);
      if (q.y < 0) t = Math.min(t, (0 - p.y) / dy);
      if (q.y > vp.height) t = Math.min(t, (vp.height - p.y) / dy);
      var e = { x: p.x + t * dx, y: p.y + t * dy };
      if (q.x < 0) e.x = 0; else if (q.x > vp.width && e.x > vp.width - 1e-9) e.x = vp.width;
      if (q.y < 0) e.y = 0; else if (q.y > vp.height && e.y > vp.height - 1e-9) e.y = vp.height;
      out.push(e);
      return { pts: out, clipped: true };
    }
    return { pts: out, clipped: false };
  }

  function escapeTraces(pins, viewport, seed, count) {
    if (count === undefined) count = 12;
    var rnd = mulberry32(seed);
    var pool = pins.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    pool = pool.slice(0, Math.min(count, pool.length));

    return pool.map(function (pin) {
      var o = OUT[pin.side];
      var perp = { x: -o.y, y: o.x };
      var sgn = rnd() < 0.5 ? -1 : 1;
      var viaMode = rnd() < 0.5;
      var l1 = 16 + 8 * Math.floor(rnd() * 5);
      var dg = 12 + 6 * Math.floor(rnd() * 5);
      var l3 = viaMode ? 24 + 8 * Math.floor(rnd() * 6) : viewport.width + viewport.height;
      var p0 = { x: pin.x, y: pin.y };
      var p1 = { x: p0.x + o.x * l1, y: p0.y + o.y * l1 };
      var p2 = { x: p1.x + (o.x + sgn * perp.x) * dg, y: p1.y + (o.y + sgn * perp.y) * dg };
      var p3 = { x: p2.x + o.x * l3, y: p2.y + o.y * l3 };
      var r = clipRoute([p0, p1, p2, p3], viewport);
      var pts = r.pts, last = pts[pts.length - 1];
      var via = null;
      if (viaMode && !r.clipped && last.x > 0 && last.x < viewport.width && last.y > 0 && last.y < viewport.height) {
        via = { x: last.x, y: last.y };
      }
      var d = 'M ' + pts[0].x + ' ' + pts[0].y;
      for (var k = 1; k < pts.length; k++) d += ' L ' + pts[k].x + ' ' + pts[k].y;
      return { d: d, via: via };
    });
  }

  // Illustrative bond price series (% of par): drift down, one gap, choppy after.
  function candleSeries(seed, n) {
    if (n === undefined) n = 90;
    var rnd = mulberry32(seed);
    function gauss() { return (rnd() + rnd() + rnd() - 1.5) * 2; }
    var g = Math.round(0.62 * n);
    var driftEnd = Math.round(0.6 * n);
    var ev = {};
    ev[Math.round(0.24 * n)] = '10-Q';
    ev[g] = 'Amendment';
    ev[Math.round(0.84 * n)] = 'Exchange offer';
    var out = [], prev = 98 + (rnd() - 0.5) * 1.2, level = 0;
    for (var i = 0; i < n; i++) {
      var o = prev, c, vol = 80 + rnd() * 50, spread;
      if (i < g) {
        var t = Math.min(i / driftEnd, 1);
        var target = 98 - 13 * t;
        c = o + (target - o) * 0.35 + gauss() * 0.45;
        spread = 0.35;
        if (i === g - 1) c = 85 + (rnd() - 0.5) * 0.6;
      } else if (i === g) {
        o = prev * 0.955;
        c = prev * 0.875;
        level = c;
        spread = 0.6;
        vol = 700 + rnd() * 80;
      } else {
        var k = i - g;
        level -= 0.12;
        c = o + (level - o) * 0.2 + gauss() * 1.5;
        spread = 0.9;
        vol = 90 + rnd() * 70 + 340 * Math.exp(-k / 2.2);
      }
      if (ev[i]) vol *= 1.5;
      var hi = Math.max(o, c) + rnd() * spread * 1.6 + 0.1;
      var lo = Math.min(o, c) - rnd() * spread * 1.6 - 0.1;
      var bar = { o: o, h: hi, l: lo, c: c, v: Math.round(vol) };
      if (ev[i]) bar.event = ev[i];
      out.push(bar);
      prev = c;
    }
    return out;
  }

  function candleSVG(series, opts) {
    opts = opts || {};
    var W = opts.width || 720, H = opts.height || 380;
    var FS = opts.fontSize || 16, RPAD = opts.rightPad || 62;
    var cls = opts.cls ? ' class="' + opts.cls + '"' : '';
    var GOLD = '#C9A54C', CHAMP = '#E3CF9A', UP = '#3FB950', DOWN = '#F85149', MUTED = '#9C9890', PANEL = '#141416';
    var left = 10, right = W - RPAD, top = 30, bottom = H - 16;
    var volH = 0.22 * (bottom - top);
    var pTop = top + 8, pBot = bottom - volH - 10;
    var lo = Infinity, hi = -Infinity, vmax = 0;
    series.forEach(function (b) {
      if (b.l < lo) lo = b.l;
      if (b.h > hi) hi = b.h;
      if (b.v > vmax) vmax = b.v;
    });
    var step = 5, tMin = Math.floor(lo / step) * step, tMax = Math.ceil(hi / step) * step;
    function py(v) { return pTop + (tMax - v) / (tMax - tMin) * (pBot - pTop); }
    function f(x) { return Math.round(x * 10) / 10; }
    var cw = (right - left) / series.length, bw = Math.max(2, cw * 0.68);
    var s = '<svg' + cls + ' viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Illustrative chart: a bond\'s price drifting, then gapping down, with filing markers" xmlns="http://www.w3.org/2000/svg">';
    var grid = '', labels = '';
    for (var t = tMin; t <= tMax; t += step) {
      var y = f(py(t));
      grid += '<line x1="' + left + '" y1="' + y + '" x2="' + right + '" y2="' + y + '"/>';
      labels += '<text x="' + (right + 8) + '" y="' + f(y + FS / 3) + '">' + t + '</text>';
    }
    s += '<g stroke="' + GOLD + '" stroke-opacity="0.08" stroke-width="1">' + grid + '</g>';
    s += '<g font-family="JetBrains Mono, monospace" font-size="' + FS + '" fill="' + MUTED + '">' + labels + '</g>';
    var vols = '', wicks = '', bodies = '', flags = '';
    series.forEach(function (b, i) {
      var cx = left + (i + 0.5) * cw, col = b.c >= b.o ? UP : DOWN;
      var vh = Math.max(1, Math.sqrt(b.v / vmax) * volH);
      vols += '<rect x="' + f(cx - bw / 2) + '" y="' + f(bottom - vh) + '" width="' + f(bw) + '" height="' + f(vh) + '" fill="' + col + '"/>';
      wicks += '<line x1="' + f(cx) + '" y1="' + f(py(b.h)) + '" x2="' + f(cx) + '" y2="' + f(py(b.l)) + '" stroke="' + col + '"/>';
      var yo = py(b.o), yc = py(b.c), yt = Math.min(yo, yc), bh = Math.max(1.2, Math.abs(yo - yc));
      bodies += '<rect x="' + f(cx - bw / 2) + '" y="' + f(yt) + '" width="' + f(bw) + '" height="' + f(bh) + '" fill="' + col + '"/>';
      if (b.event) {
        var yTop = Math.max(FS + 10, py(b.h) - 34), yBase = py(b.h) - 4;
        flags += '<line x1="' + f(cx) + '" y1="' + f(yTop) + '" x2="' + f(cx) + '" y2="' + f(yBase) + '" stroke="' + CHAMP + '" stroke-width="1.2"/>' +
          '<path d="M ' + f(cx) + ' ' + f(yTop) + ' h 9 l -3 3.5 l 3 3.5 h -9 z" fill="' + CHAMP + '"/>' +
          '<text x="' + f(cx) + '" y="' + f(yTop - 6) + '" text-anchor="middle" stroke="' + PANEL + '" stroke-width="3" paint-order="stroke">' + b.event + '</text>';
      }
    });
    s += '<g opacity="0.55">' + vols + '</g>';
    s += '<g stroke-width="1.2">' + wicks + '</g>';
    s += '<g>' + bodies + '</g>';
    var ma = [];
    series.forEach(function (b, i) {
      if (i < 9) return;
      var sum = 0;
      for (var j = i - 9; j <= i; j++) sum += series[j].c;
      ma.push(f(left + (i + 0.5) * cw) + ',' + f(py(sum / 10)));
    });
    s += '<polyline points="' + ma.join(' ') + '" fill="none" stroke="' + CHAMP + '" stroke-opacity="0.7" stroke-width="1.5" stroke-linejoin="round"/>';
    s += '<g font-family="JetBrains Mono, monospace" font-size="' + FS + '" fill="' + CHAMP + '">' + flags + '</g>';
    return s + '</svg>';
  }

  var api = {
    mulberry32: mulberry32,
    busXs: busXs,
    REACH: REACH,
    routeLine: routeLine,
    pathPoints: pathPoints,
    chipPins: chipPins,
    escapeTraces: escapeTraces,
    candleSeries: candleSeries,
    candleSVG: candleSVG
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CircuitGeometry = api;
})(this);
