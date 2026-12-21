'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var G = require('../js/circuit-geometry.js');

function angular(pts) {
  for (var i = 1; i < pts.length; i++) {
    var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
    if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return false;
  }
  return true;
}

test('routeLine only uses 0/45/90 segments', function () {
  var d = G.routeLine({
    x: 100, start: { x: 40, y: 20 },
    stops: [{ y: 300, major: true }, { y: 500, major: false }, { y: 700, major: true },
      { y: 900, major: false }, { y: 1000, major: false }],
    end: { type: 'pad', x: 180, y: 1200 }
  });
  assert.ok(angular(G.pathPoints(d)));
  var g = G.routeLine({ x: 100, start: { x: 40, y: 20 }, stops: [{ y: 300, major: true }], end: { type: 'gnd', y: 1200 } });
  assert.ok(angular(G.pathPoints(g)));
});

test('routeLine jogs around each stop', function () {
  var d = G.routeLine({
    x: 100, start: { x: 40, y: 20 },
    stops: [{ y: 400, major: true }, { y: 900, major: false }],
    end: { type: 'gnd', y: 1200 }
  });
  var pts = G.pathPoints(d);
  function spans(x, y) {
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      if (a.x === x && b.x === x && Math.min(a.y, b.y) <= y && Math.max(a.y, b.y) >= y) return true;
    }
    return false;
  }
  assert.ok(spans(112, 400));
  assert.ok(spans(107, 900));
  pts.forEach(function (p) {
    if (p.x === 100) assert.ok(Math.abs(p.y - 400) > 18, 'point at x=100 too close: ' + p.y);
  });
});

test('routeLine pad end', function () {
  var d = G.routeLine({ x: 100, start: { x: 40, y: 20 }, stops: [], end: { type: 'pad', x: 180, y: 1200 } });
  var pts = G.pathPoints(d);
  assert.deepEqual(pts[pts.length - 1], { x: 180, y: 1200 });
  assert.deepEqual(pts[pts.length - 2], { x: 112, y: 1200 });
});

test('busXs', function () {
  assert.deepEqual(G.busXs(60, 4), [74, 84, 94, 104]);
});

test('chipPins respects reserve', function () {
  var box = { left: 160, top: 90, width: 660, height: 320 };
  var pins = G.chipPins(box, 40, { from: 120, to: 180 });
  assert.ok(pins.length > 0);
  pins.forEach(function (p) {
    if (p.side === 'left') assert.ok(!(p.y >= 120 && p.y <= 180), 'reserved pin ' + p.y);
    var onEdge = (p.side === 'left' && p.x === 160) || (p.side === 'right' && p.x === 820) ||
      (p.side === 'top' && p.y === 90) || (p.side === 'bottom' && p.y === 410);
    assert.ok(onEdge, JSON.stringify(p));
  });
  assert.ok(G.chipPins(box).length > 0);
});

test('escapeTraces deterministic and angular', function () {
  var box = { left: 160, top: 90, width: 660, height: 320 };
  var pins = G.chipPins(box, 40, { from: 120, to: 180 });
  var vp = { width: 1000, height: 500 };
  var a = G.escapeTraces(pins, vp, 7), b = G.escapeTraces(pins, vp, 7), c = G.escapeTraces(pins, vp, 8);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(a.length, 12);
  [a, c].forEach(function (set) {
    set.forEach(function (t) {
      var pts = G.pathPoints(t.d), end = pts[pts.length - 1];
      assert.ok(angular(pts));
      if (t.via) {
        assert.deepEqual(t.via, end);
        assert.ok(end.x > 0 && end.x < vp.width && end.y > 0 && end.y < vp.height);
      } else {
        assert.ok(end.x === 0 || end.x === vp.width || end.y === 0 || end.y === vp.height, JSON.stringify(end));
      }
    });
  });
});

test('mulberry32 range', function () {
  var r = G.mulberry32(123);
  for (var i = 0; i < 1000; i++) {
    var v = r();
    assert.ok(v >= 0 && v < 1);
  }
});
