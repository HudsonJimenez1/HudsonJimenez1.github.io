'use strict';
const fs = require('fs');
const path = require('path');
const G = require('../js/circuit-geometry.js');

// Both variants: marker name + generator. Shared with tests/credx-chart.test.js.
const VARIANTS = [
  { name: 'credx-chart', svg: () => G.candleSVG(G.candleSeries(7, 90), { cls: 'chart chart--lg', fontSize: 16 }) },
  { name: 'credx-chart-sm', svg: () => G.candleSVG(G.candleSeries(7, 45), { cls: 'chart chart--sm', width: 360, height: 300, fontSize: 14, rightPad: 40 }) }
];

function build(html) {
  VARIANTS.forEach(v => {
    const START = '<!-- ' + v.name + ':start -->', END = '<!-- ' + v.name + ':end -->';
    const a = html.indexOf(START), b = html.indexOf(END);
    if (a === -1 || b === -1 || b < a) throw new Error('build-chart: markers ' + START + ' / ' + END + ' not found in index.html');
    html = html.slice(0, a + START.length) + '\n' + v.svg() + '\n' + html.slice(b);
  });
  return html;
}

module.exports = { VARIANTS };

if (require.main === module) {
  const file = path.join(__dirname, '..', 'index.html');
  try {
    fs.writeFileSync(file, build(fs.readFileSync(file, 'utf8')), 'utf8');
  } catch (e) { console.error(e.message); process.exit(1); }
  console.log('build-chart: wrote ' + VARIANTS.length + ' chart variants into index.html');
}
