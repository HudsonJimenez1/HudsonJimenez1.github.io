'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/circuit-geometry.js');

test('candles are well formed', () => {
  G.candleSeries(7).forEach((k, i) => {
    assert.ok(k.h >= Math.max(k.o, k.c), 'h at ' + i);
    assert.ok(k.l <= Math.min(k.o, k.c), 'l at ' + i);
    assert.ok(k.v > 0, 'v at ' + i);
  });
});

test('story', () => {
  const s = G.candleSeries(7, 90);
  assert.equal(s.length, 90);
  assert.ok(s[0].o >= 95 && s[0].o <= 100);
  const g = Math.round(0.62 * 90);
  assert.ok(s[g].c <= 0.9 * s[g - 1].c);
  assert.equal(s[g].event, 'Amendment');
  const ev = s.map((k, i) => k.event ? [i, k.event] : null).filter(Boolean);
  assert.deepEqual(ev.map(e => e[1]), ['10-Q', 'Amendment', 'Exchange offer']);
  assert.ok(ev[0][0] < ev[1][0] && ev[1][0] < ev[2][0]);
});

test('deterministic', () => {
  assert.deepEqual(G.candleSeries(7), G.candleSeries(7));
});

test('svg palette', () => {
  const svg = G.candleSVG(G.candleSeries(7), {});
  assert.ok(svg.includes('#3FB950') && svg.includes('#F85149'));
  assert.ok(!svg.includes('ILLUSTRATIVE'));
  assert.ok(svg.includes('viewBox="0 0 720 380"'));
  const ok = ['#c9a54c', '#e3cf9a', '#3fb950', '#f85149', '#9c9890', '#141416'];
  (svg.match(/#[0-9a-fA-F]{3,8}\b/g) || []).forEach(h =>
    assert.ok(ok.includes(h.toLowerCase()), 'unexpected colour ' + h));
});

const fs = require('node:fs');
const path = require('node:path');
const { VARIANTS } = require('../tools/build-chart.js');

function labelBoxes(svg, fs_) {
  // flag labels: text-anchor="middle" with a halo stroke
  const out = [];
  const re = /<text x="([\d.]+)" y="([\d.]+)" text-anchor="middle"[^>]*>([^<]+)<\/text>/g;
  let m;
  while ((m = re.exec(svg))) {
    const w = 0.6 * fs_ * m[3].length;
    out.push({ t: m[3], x0: +m[1] - w / 2, x1: +m[1] + w / 2, y0: +m[2] - fs_, y1: +m[2] });
  }
  return out;
}

test('compact variant: viewBox, palette, events, ~45 candles', () => {
  const series = G.candleSeries(7, 45);
  const svg = G.candleSVG(series, { cls: 'chart chart--sm', width: 360, height: 300, fontSize: 14, rightPad: 40 });
  assert.ok(svg.includes('viewBox="0 0 360 300"'));
  assert.ok(svg.includes('#3FB950') && svg.includes('#F85149'));
  ['10-Q', 'Amendment', 'Exchange offer'].forEach(e => assert.ok(svg.includes('>' + e + '<'), e));
  assert.ok(svg.includes('font-size="14"'));
  assert.ok(!svg.includes('ILLUSTRATIVE'));
  const ok = ['#c9a54c', '#e3cf9a', '#3fb950', '#f85149', '#9c9890', '#141416'];
  (svg.match(/#[0-9a-fA-F]{3,8}\b/g) || []).forEach(h => assert.ok(ok.includes(h.toLowerCase()), h));
});

test('flag labels stay inside the viewBox and do not collide (both variants)', () => {
  [[720, 16, VARIANTS[0]], [360, 14, VARIANTS[1]]].forEach(([W, fs_, v]) => {
    const boxes = labelBoxes(v.svg(), fs_);
    assert.equal(boxes.length, 3);
    boxes.forEach(b => assert.ok(b.x0 >= 0 && b.x1 <= W && b.y0 >= 0, v.name + ' ' + b.t));
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const a = boxes[i], b = boxes[j];
      const hit = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
      assert.ok(!hit, v.name + ': ' + a.t + ' overlaps ' + b.t);
    }
  });
});

test('index.html chart blocks match the generator (read-only sync)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  VARIANTS.forEach(v => {
    const S = '<!-- ' + v.name + ':start -->', E = '<!-- ' + v.name + ':end -->';
    const a = html.indexOf(S), b = html.indexOf(E);
    assert.ok(a !== -1 && b > a, 'markers for ' + v.name);
    assert.equal(html.slice(a + S.length, b), '\n' + v.svg() + '\n', v.name + ' is stale: run node tools/build-chart.js');
  });
});
