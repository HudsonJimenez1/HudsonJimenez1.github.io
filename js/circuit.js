/* hudsonjimenez.dev — the circuit
   Draws the static circuit into <svg id="circuit"> (the first child of <main>):
   the U1 chip's pins and faded escape traces, the main trace and the bus down
   the left, rings at every [data-stop], pads at the contact pin header, and GND.
   Positions are measured with offsetTop chains to <main>, so reveal transforms
   never move a stop. Redraws on resize, load, font load and layout changes.

   DOM contract (used by the signal and shimmer code):
     #c-ghost  escape traces (paths) + vias, and the chip's pin stubs (rects)
     #c-bus    path.bus[data-i]   i = 0 is the rightmost line; it ends at pin row 0
     #c-main   one path: the main trace, chip pin → GND
     #c-fx     the scroll signal: #sig-lit, #sig-tail, #sig-head (built here, kept across redraws)
     #c-stops  circle.ring.ring--major|minor[data-y]
     #c-pads   rect.pad (one per pin row), path.pad-lead where no bus line arrives
     #c-gnd    the ground symbol
     #c-shim   ambient shimmer overlays (path.shim, one per bus line and ghost trace); rebuilt by redraw()
   window.Circuit = { redraw(), updateSignal(), stops: [{el, y, major}], mainLen, frames, shims }
   frames counts ticks of the single shared rAF loop (it stops while the tab is hidden and under reduced motion).
   Rings get .is-passed (head below them) and .is-flash (600ms, on crossing); pads get .is-lit.
*/
(function () {
  "use strict";

  var svg = document.getElementById("circuit");
  var G = window.CircuitGeometry;
  if (!svg || !G || !svg.parentNode) return;

  var NS = "http://www.w3.org/2000/svg";
  var main = svg.parentNode;
  var mobileMQ = window.matchMedia("(max-width: 760px)");
  var reduceMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  var reduceMotion = reduceMQ.matches;
  if (reduceMotion) svg.classList.add("is-static");

  var LIVE_TOP = 40;      // first live pin, px below the chip's top edge
  var LIVE_PITCH = 10;    // live pin pitch
  var PIN_PITCH = 40;     // ghost pin pitch
  var PIN_LEN = 8;        // pin stub length
  var GND_DROP = 48;      // GND sits this far below the last pin row
  var PAD = 16;           // contact pad size
  var REACH = G.REACH;    // routeLine's vertical reach around a stop

  var groups = {};
  ["c-ghost", "c-bus", "c-main", "c-fx", "c-stops", "c-pads", "c-gnd"].forEach(function (id) {
    groups[id] = document.getElementById(id);
  });
  if (!groups["c-main"]) return;

  var api = window.Circuit = window.Circuit || {};
  api.redraw = redraw;
  api.stops = [];
  api.mainLen = 0;
  api.updateSignal = updateSignal;
  api.frames = 0;
  api.shims = [];

  function el(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function clear(g) { if (g) while (g.firstChild) g.removeChild(g.firstChild); }

  // Position of an element's border box relative to <main>, ignoring transforms.
  function pos(node) {
    var x = 0, y = 0, n = node;
    while (n && n !== main) {
      x += n.offsetLeft;
      y += n.offsetTop;
      n = n.offsetParent;
    }
    return n === main ? { x: x, y: y } : null;
  }

  function round(v) { return Math.round(v * 10) / 10; }

  // Keep only stops routeLine can jog around: clear of the start and end, and
  // not overlapping the previous jog (otherwise it would emit backward moves).
  function routable(stops, startY, endY) {
    var out = [], floor = startY + 12;
    stops.forEach(function (s) {
      var r = s.major ? REACH.major : REACH.minor;
      if (s.y - r >= floor && s.y + r <= endY - 12) {
        out.push(s);
        floor = s.y + r;
      }
    });
    return out;
  }

  function stub(pin, parent, live) {
    var a = { "class": live ? "chip-pin chip-pin--live" : "chip-pin" };
    var h = PIN_LEN, w = 4;
    if (pin.side === "left") { a.x = pin.x - h; a.y = pin.y - w / 2; a.width = h; a.height = w; }
    else if (pin.side === "right") { a.x = pin.x; a.y = pin.y - w / 2; a.width = h; a.height = w; }
    else if (pin.side === "top") { a.x = pin.x - w / 2; a.y = pin.y - h; a.width = w; a.height = h; }
    else { a.x = pin.x - w / 2; a.y = pin.y; a.width = w; a.height = h; }
    ["x", "y", "width", "height"].forEach(function (k) { a[k] = round(a[k]); });
    el("rect", a, parent);
  }

  function redraw() {
    var chip = document.getElementById("u1");
    var hero = chip && chip.closest(".hero");
    var wrap = chip && chip.closest(".wrap");
    var rows = Array.prototype.slice.call(main.querySelectorAll(".pins .pin-row"));
    if (!chip || !hero || !wrap || !rows.length) return;

    var cp = pos(chip), hp = pos(hero), wp = pos(wrap);
    if (!cp || !hp || !wp) return;

    var isMobile = mobileMQ.matches;
    var W = main.clientWidth, H = main.offsetHeight;
    svg.style.height = H + "px";

    var cs = getComputedStyle(wrap);
    var railX = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rail-x")) || 11;
    var mainX = wp.x + parseFloat(cs.paddingRight) + railX; // content edge + 11
    var nBus = isMobile ? 2 : 4;
    var xs = G.busXs(mainX, nBus); // left → right

    var box = { left: cp.x, top: cp.y, width: chip.offsetWidth, height: chip.offsetHeight };
    var heroBottom = hp.y + hero.offsetHeight;

    // Live pins: main trace on the top one, then bus lines left → right.
    var live = [];
    for (var k = 0; k <= nBus; k++) live.push({ side: "left", x: box.left, y: box.top + LIVE_TOP + k * LIVE_PITCH });
    var reserve = { from: live[0].y - PIN_PITCH / 2, to: live[live.length - 1].y + PIN_PITCH / 2 };

    // Stops
    var stops = Array.prototype.slice.call(main.querySelectorAll("[data-stop]"))
      .map(function (node) {
        var p = node.offsetParent ? pos(node) : null;
        if (!p) return null;
        var major = node.getAttribute("data-stop") === "major";
        var h = node.offsetHeight;
        if (!major) {
          // wrapped titles: centre the ring on the first line, not the whole block
          var cs2 = getComputedStyle(node);
          var lh = parseFloat(cs2.lineHeight);
          if (!(lh > 0)) lh = (parseFloat(cs2.fontSize) || 16) * 1.2; // "normal"
          h = Math.min(h, lh);
        }
        return { el: node, y: p.y + h / 2, major: major };
      })
      .filter(Boolean)
      .sort(function (a, b) { return a.y - b.y; });

    // Pin rows: centre y and the x 4px left of each label
    var rowPts = rows.map(function (row) {
      var rp = pos(row), lbl = row.querySelector(".pin-row__lbl") || row, lp = pos(lbl);
      return { y: rp.y + row.offsetHeight / 2, x: (lp ? lp.x : rp.x) - 4 };
    });
    var gndY = rowPts[rowPts.length - 1].y + GND_DROP;

    Object.keys(groups).forEach(function (id) { if (id !== "c-fx") clear(groups[id]); });

    /* ---- ghost: chip pins + escape traces ---- */
    var ghost = groups["c-ghost"];
    var pins = G.chipPins(box, PIN_PITCH, reserve);
    // Left pins stay unconnected: their traces would cross the spine.
    var pool = pins.filter(function (p) {
      return isMobile ? (p.side === "top" || p.side === "right") : p.side !== "left";
    });
    var traces = G.escapeTraces(pool, { width: W, height: heroBottom }, 2026, isMobile ? 6 : 12);

    var cx = box.left + box.width / 2, cy = box.top + box.height / 2, k2 = 1.8;
    var fade = document.getElementById("c-fade");
    var fadeRect = document.getElementById("c-ghost-fade");
    var mask = document.getElementById("c-ghost-mask");
    if (fade) fade.setAttribute("gradientTransform",
      "translate(" + round(cx) + " " + round(cy) + ") scale(" + round(box.width / 2 * k2) + " " + round(box.height / 2 * k2) + ")");
    [mask, fadeRect].forEach(function (n) {
      if (!n) return;
      n.setAttribute("x", 0); n.setAttribute("y", 0);
      n.setAttribute("width", W); n.setAttribute("height", heroBottom);
    });

    var tg = el("g", { "class": "ghost-traces", mask: "url(#c-ghost-mask)" }, ghost);
    var starts = {};
    var ghostDs = [];
    traces.forEach(function (t) {
      el("path", { d: t.d }, tg);
      ghostDs.push(t.d);
      if (t.via) el("circle", { "class": "via", cx: round(t.via.x), cy: round(t.via.y), r: 3.5 }, tg);
      var p0 = G.pathPoints(t.d)[0];
      starts[Math.round(p0.x) + "," + Math.round(p0.y)] = true;
    });

    var pg = el("g", { "class": "chip-pins" }, ghost);
    pins.forEach(function (p) {
      // Mobile: pins on the left and top only, plus any right pin that carries a trace.
      if (isMobile && p.side === "bottom") return;
      if (isMobile && p.side === "right" && !starts[Math.round(p.x) + "," + Math.round(p.y)]) return;
      stub(p, pg, false);
    });
    live.forEach(function (p) { stub(p, pg, true); });

    /* ---- main trace ---- */
    var mainD = G.routeLine({ x: mainX, start: { x: box.left, y: live[0].y }, stops: [], end: { type: "v", y: gndY } });
    var mainPath = el("path", { d: mainD }, groups["c-main"]);
    var busDs = [];

    /* ---- bus: line i (rightmost first) ends at pin row i ---- */
    for (var i = 0; i < nBus; i++) {
      var j = nBus - 1 - i;           // index in xs (left → right)
      var start = live[j + 1];
      var row = rowPts[i];
      var end = row ? { type: "pad", x: row.x, y: row.y } : { type: "v", y: gndY };
      var d = G.routeLine({
        x: xs[j],
        start: { x: start.x, y: start.y },
        stops: routable(stops, start.y, end.y),
        end: end
      });
      el("path", { "class": "bus", "data-i": i, d: d }, groups["c-bus"]);
      busDs.push(d);
    }

    /* ---- stops ---- */
    stops.forEach(function (s) {
      el("circle", {
        "class": "ring " + (s.major ? "ring--major" : "ring--minor"),
        "data-y": Math.round(s.y),
        cx: round(mainX), cy: round(s.y), r: s.major ? 11 : 6.5
      }, groups["c-stops"]);
    });

    /* ---- pads (rows without a bus line get a lead off the main trace) ---- */
    rowPts.forEach(function (r, n) {
      if (n >= nBus) {
        el("path", {
          "class": "pad-lead",
          d: "M " + round(mainX) + " " + round(r.y - 12) + " L " + round(mainX + 12) + " " + round(r.y) + " H " + round(r.x)
        }, groups["c-pads"]);
      }
    });
    rowPts.forEach(function (r) {
      el("rect", { "class": "pad", x: round(r.x - PAD), y: round(r.y - PAD / 2), width: PAD, height: PAD, rx: 2 }, groups["c-pads"]);
    });

    /* ---- GND ---- */
    var gnd = groups["c-gnd"];
    [[40, 0], [26, 6], [12, 12]].forEach(function (l) {
      el("path", { d: "M " + round(mainX - l[0] / 2) + " " + round(gndY + l[1]) + " H " + round(mainX + l[0] / 2) }, gnd);
    });
    var label = el("text", { x: round(mainX + 30), y: round(gndY + 10) }, gnd);
    label.textContent = "GND";

    buildShims(busDs, ghostDs);

    api.stops = stops;
    api.mainLen = mainPath.getTotalLength ? mainPath.getTotalLength() : 0;
    syncSignal(mainD, mainX, live[0].y, gndY);
  }

  /* ---- scroll signal ---- */
  var HEAD_FRAC = 0.55, TAIL = 160, FLASH_MS = 600;
  var HEAD_COLOR = "#fff3cf";
  var sig = null;                 // { lit, tail, head } while the signal exists
  var geom = null;                // { x, startY, endY, d } from the last draw
  var rings = [];                 // [{el, y}] from the last draw
  var padsEl = [], padY = Infinity;
  var padsLit = false;            // once lit, stays lit for the session
  var prevHeadY = null;
  var flashTimers = [];

  function ensureDefs() {
    if (document.getElementById("sig-glow")) return;
    var defs = svg.querySelector("defs") || svg.insertBefore(document.createElementNS(NS, "defs"), svg.firstChild);
    var f = el("filter", { id: "sig-glow", x: "-300%", y: "-300%", width: "700%", height: "700%" }, defs);
    el("feGaussianBlur", { stdDeviation: 3, result: "b" }, f);
    var m = el("feMerge", {}, f);
    el("feMergeNode", { "in": "b" }, m);
    el("feMergeNode", { "in": "SourceGraphic" }, m);
    var g = el("linearGradient", { id: "sig-grad", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: 0, "stop-color": HEAD_COLOR, "stop-opacity": 0 }, g);
    el("stop", { offset: 1, "stop-color": HEAD_COLOR, "stop-opacity": 1 }, g);
  }

  function buildSignal() {
    if (sig || reduceMotion || !groups["c-fx"]) return;
    ensureDefs();
    var fx = groups["c-fx"];
    clear(fx);
    sig = {
      lit: el("path", { id: "sig-lit", d: "M 0 0" }, fx),
      tail: el("rect", { id: "sig-tail", width: 4, height: 0, fill: "url(#sig-grad)" }, fx),
      head: el("circle", { id: "sig-head", r: 4, fill: HEAD_COLOR, filter: "url(#sig-glow)" }, fx)
    };
  }

  function teardownSignal() {
    flashTimers.forEach(clearTimeout);
    flashTimers = [];
    clear(groups["c-fx"]);
    sig = null;
    prevHeadY = null;
    rings.forEach(function (r) { r.el.classList.remove("is-passed", "is-flash"); });
    padsEl.forEach(function (p) { p.classList.remove("is-lit"); });
  }

  function syncSignal(d, x, startY, endY) {
    geom = { x: x, startY: startY, endY: endY, d: d };
    rings = Array.prototype.map.call(groups["c-stops"].querySelectorAll(".ring"), function (n) {
      return { el: n, y: parseFloat(n.getAttribute("data-y")) };
    });
    padsEl = Array.prototype.slice.call(groups["c-pads"].querySelectorAll(".pad"));
    // Pads light when the head reaches the Contact major stop (the last major stop inside #contact).
    padY = Infinity;
    api.stops.forEach(function (st) {
      if (st.major && st.el.closest && st.el.closest("#contact")) padY = st.y;
    });
    if (padY === Infinity) api.stops.forEach(function (st) { if (st.major) padY = st.y; });
    if (reduceMotion) return;
    buildSignal();
    if (sig) sig.lit.setAttribute("d", d);
    prevHeadY = null; // elements were replaced: restore states without flashing
    updateSignal();
  }

  function flash(node) {
    node.classList.add("is-flash");
    flashTimers.push(setTimeout(function () { node.classList.remove("is-flash"); }, FLASH_MS));
  }

  function updateSignal() {
    if (reduceMotion || !sig || !geom) return;
    var top = main.getBoundingClientRect().top;
    var headY = Math.min(geom.endY, Math.max(geom.startY, HEAD_FRAC * window.innerHeight - top));
    var canFlash = prevHeadY !== null && Math.abs(headY - prevHeadY) < window.innerHeight;

    // lit trace: the vertical run ends at the head (the path's last segment is vertical)
    // (relies on the main path having no jogs: it is drawn with stops: [])
    var len = Math.max(0, api.mainLen - (geom.endY - headY));
    sig.lit.setAttribute("stroke-dasharray", round(len) + " 99999");
    sig.head.setAttribute("cx", round(geom.x));
    sig.head.setAttribute("cy", round(headY));
    var th = Math.max(0, Math.min(TAIL, headY - geom.startY));
    sig.tail.setAttribute("x", round(geom.x - 2));
    sig.tail.setAttribute("y", round(headY - th));
    sig.tail.setAttribute("height", round(th));

    rings.forEach(function (r) {
      var passed = headY >= r.y;
      var was = r.el.classList.contains("is-passed");
      if (passed && !was) {
        r.el.classList.add("is-passed");
        if (canFlash && headY > prevHeadY) flash(r.el);
      } else if (!passed && was) {
        r.el.classList.remove("is-passed");
      }
    });

    var d = document.documentElement;
    var atBottom = window.pageYOffset + window.innerHeight >= d.scrollHeight - 2;
    if (!padsLit && (headY >= padY || atBottom)) padsLit = true;
    if (padsLit) padsEl.forEach(function (p) { p.classList.add("is-lit"); });
    prevHeadY = headY;
  }

  /* ---- ambient shimmer ---- */
  var SHIM_T = 6000, SHIM_PASS = 3000, SHIM_BAND = 120, SHIM_STAGGER = 150, SHIM_COLOR = "#fff3cf";
  var shimG = null, shimGhostG = null;
  var shimT = 0;                  // shimmer clock (ms of visible, animating time)

  function clearShims() {
    api.shims = [];
    if (shimG && shimG.parentNode) shimG.parentNode.removeChild(shimG);
    shimG = shimGhostG = null;
  }

  // Rebuilt on every redraw so the overlays follow the new geometry (no duplicates).
  function buildShims(busDs, ghostDs) {
    clearShims();
    if (reduceMotion) return;
    shimG = document.createElementNS(NS, "g");
    shimG.setAttribute("id", "c-shim");
    var before = groups["c-stops"];
    if (before && before.parentNode === svg) svg.insertBefore(shimG, before); else svg.appendChild(shimG);
    shimGhostG = el("g", { mask: "url(#c-ghost-mask)" }, shimG);
    var rnd = G.mulberry32(2026);
    var list = [];
    function add(d, parent, delay, opacity, width) {
      var path = el("path", {
        "class": "shim", d: d, stroke: SHIM_COLOR, "stroke-opacity": opacity, "stroke-width": width,
        visibility: "hidden"
      }, parent);
      var len = path.getTotalLength ? path.getTotalLength() : 0;
      if (!(len > 0)) { parent.removeChild(path); return; }
      path.setAttribute("stroke-dasharray", SHIM_BAND + " " + round(len));
      path.setAttribute("stroke-dashoffset", SHIM_BAND);
      list.push({ el: path, len: len, delay: delay, on: false });
    }
    busDs.forEach(function (d, i) { add(d, shimG, i * SHIM_STAGGER, 0.55, 2); });
    ghostDs.forEach(function (d) { add(d, shimGhostG, rnd() * SHIM_T, 0.4, 1.5); });
    api.shims = list;
    shimFrame();
  }

  function shimFrame() {
    var list = api.shims;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var ph = (((shimT - s.delay) % SHIM_T) + SHIM_T) % SHIM_T;
      if (ph < SHIM_PASS) {
        s.el.setAttribute("stroke-dashoffset", round(SHIM_BAND - (ph / SHIM_PASS) * (s.len + SHIM_BAND)));
        if (!s.on) { s.el.setAttribute("visibility", "visible"); s.on = true; }
      } else if (s.on) {
        s.el.setAttribute("visibility", "hidden");
        s.on = false;
      }
    }
  }

  /* ---- the one shared rAF loop: shimmer every frame, signal only when scrolled ---- */
  var raf = 0, lastNow = null, scrollPending = false;

  function tick(now) {
    raf = 0;
    if (reduceMotion || document.hidden) return;
    api.frames++;
    var dt = lastNow === null ? 0 : Math.min(now - lastNow, 100); // no catch-up bursts
    lastNow = now;
    shimT += dt;
    shimFrame();
    if (scrollPending) { scrollPending = false; updateSignal(); }
    raf = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (raf || reduceMotion || document.hidden) return;
    lastNow = null;
    raf = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    lastNow = null;
  }

  window.addEventListener("scroll", function () {
    scrollPending = true;
    startLoop();
  }, { passive: true });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stopLoop();
    else { scrollPending = true; startLoop(); }
  });

  function onMotionChange() {
    reduceMotion = reduceMQ.matches;
    if (reduceMotion) {
      svg.classList.add("is-static");
      stopLoop();
      clearShims();
      teardownSignal();
    } else {
      svg.classList.remove("is-static");
      redraw(); // rebuilds the signal and shimmer from current geometry
      startLoop();
    }
  }
  if (reduceMQ.addEventListener) reduceMQ.addEventListener("change", onMotionChange);
  else if (reduceMQ.addListener) reduceMQ.addListener(onMotionChange);

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; redraw(); });
  }

  window.addEventListener("resize", schedule);
  window.addEventListener("load", redraw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
  if ("ResizeObserver" in window) new ResizeObserver(schedule).observe(main);
  redraw();
  startLoop();
})();
