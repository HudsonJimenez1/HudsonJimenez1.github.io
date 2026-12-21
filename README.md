# hudsonjimenez.dev

Personal site of Hudson Jimenez. Plain HTML, CSS and JS with hand-built inline SVG: no framework, no build step. Hosted on GitHub Pages (`CNAME` → `hudsonjimenez.dev`).

## Run locally

```sh
python -m http.server 8000
# open http://localhost:8000
```

## Where things live

| Path | What |
| --- | --- |
| `index.html` | The whole site, drawn as one circuit: the hero is chip U1, then Work, Projects, Elsewhere, and Contact as a pin header ending in GND |
| `css/style.css` | Design tokens (top of file), the circuit layer, every section's styles, responsive rules |
| `js/circuit-geometry.js` | Pure geometry (no DOM): trace routing, chip pins, escape traces, and the CredX candlestick chart. Shared by the browser and Node |
| `js/circuit.js` | Measures the page and draws the circuit into `<svg id="circuit">`: chip pins and faded traces, the main trace and bus, rings at stops, contact pads, GND |
| `js/main.js` | Nav state and scroll reveals |
| `tools/build-chart.js` | Regenerates the CredX chart inside `index.html` |
| `tests/*.test.js` | Node tests for the geometry and the chart |
| `assets/img/` | Site images: the Andy's thumbnail, the drum stick CAD render (inverted onto black) and the portrait |
| `404.html` | "Open circuit" page; uses root-absolute paths so it works at any URL depth |

## Editing

- To flag an unfinished fact, wrap it in `<span class="todo">[TODO: …]</span>`; it renders as a copper dashed chip so it can't be missed.
- **Stops.** Any element with `data-stop="major"` (the `01 · Work` style section labels) or `data-stop="minor"` (each project's `<h3>`) gets a ring on the main trace, and the bus jogs around it. `js/circuit.js` measures them on load, resize and font load, so adding a stop is just adding the attribute. Keep stops at least ~60px apart vertically, and keep stops and the elements that contain them out of `.reveal`, so a ring never sits beside a label that is still sliding in.
- **Projects** are `<article class="proj">` blocks: `.proj__tag`, `h3[data-stop=minor]`, `.proj__text`, and optionally `.proj__fig`, `.proj__stats` and `.proj__actions`. Add `proj--fig` when there is a figure, so it sits beside the text on wide screens.
- **Contact** rows are `<li class="pin-row" data-pad>` inside `<ol class="pins">`. Each bus line ends in a pad beside one row, so keep it at four rows.
- **CredX chart.** The chart between `<!-- credx-chart:start -->` and `<!-- credx-chart:end -->` is generated. To change it, edit `candleSeries`/`candleSVG` in `js/circuit-geometry.js` and run `node tools/build-chart.js`; don't hand-edit the SVG. The data is illustrative.
- **Tests.** `node --test tests/*.test.js` (Node 18+; pass the file glob, not the directory).
- `resume.pdf` in the repo root is what every resume link opens; replace the file to update it.
- The colors are flat gold on near-black. Lines differ by weight, dash and tone, never by hue. Green and red appear only in the CredX chart.
