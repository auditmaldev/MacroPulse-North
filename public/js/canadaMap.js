import { escapeHtml } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

// High-detail Canadian cartography on a taller 840x540 canvas
const TERRITORIES = [
  {
    code: 'YT',
    name: 'Yukon',
    paths: [
      'M 94 128 L 122 118 L 154 108 L 164 134 L 152 162 L 158 192 L 172 222 L 178 248 L 116 238 L 96 206 L 88 172 L 90 148 Z',
    ],
    lx: 128,
    ly: 186,
  },
  {
    code: 'NT',
    name: 'Northwest Territories',
    paths: [
      'M 154 108 L 188 98 L 222 106 L 254 114 L 278 132 L 292 154 L 306 184 L 314 218 L 316 254 L 178 248 L 172 222 L 158 192 L 152 162 L 164 134 Z',
      // Banks Island (NT)
      'M 196 58 L 224 52 L 234 72 L 214 86 L 194 78 Z',
    ],
    lx: 234,
    ly: 186,
  },
  {
    code: 'NU',
    name: 'Nunavut',
    paths: [
      // Mainland Nunavut (Kivalliq & Kitikmeot)
      'M 278 132 L 324 124 L 368 128 L 414 136 L 446 154 L 454 176 L 434 198 L 424 226 L 420 256 L 316 254 L 314 218 L 306 184 L 292 154 Z',
      // Victoria Island
      'M 244 64 L 304 54 L 332 76 L 316 106 L 266 108 L 242 90 Z',
      // Baffin Island
      'M 428 66 L 468 58 L 512 82 L 548 118 L 574 156 L 560 184 L 530 198 L 500 182 L 484 154 L 460 132 L 432 106 L 418 82 Z',
      // Southampton Island
      'M 442 184 L 474 178 L 486 202 L 464 216 L 440 206 Z',
      // Ellesmere & Devon Islands (High Arctic)
      'M 374 18 L 436 14 L 464 32 L 444 50 L 398 52 L 372 38 Z',
      'M 326 36 L 368 30 L 378 52 L 340 58 L 322 48 Z',
    ],
    lx: 374,
    ly: 196,
  },
];

const REGIONS = [
  {
    id: 'bc',
    match: 'British Columbia',
    short: 'BC',
    lx: 148,
    ly: 334,
    paths: [
      // Mainland BC with jagged Pacific coast & Rockies border
      'M 116 238 L 214 250 L 204 286 L 194 316 L 200 352 L 214 394 L 138 394 L 122 374 L 114 348 L 100 324 L 94 294 L 84 268 L 96 250 Z',
      // Vancouver Island
      'M 86 356 L 102 364 L 116 392 L 106 404 L 88 384 L 80 368 Z',
      // Haida Gwaii
      'M 68 304 L 78 306 L 76 326 L 66 320 Z',
    ],
    subLabels: [],
  },
  {
    id: 'prairies',
    match: 'Alberta & Prairies',
    short: 'AB · SK · MB',
    lx: 306,
    ly: 332,
    paths: [
      // Alberta
      'M 214 250 L 274 252 L 268 394 L 214 394 L 200 352 L 194 316 L 204 286 Z',
      // Saskatchewan
      'M 274 252 L 338 254 L 342 394 L 268 394 Z',
      // Manitoba (with Hudson Bay NE coast)
      'M 338 254 L 408 256 L 424 282 L 434 300 L 404 324 L 404 394 L 342 394 Z',
    ],
    subLabels: [
      { text: 'AB', x: 238, y: 292 },
      { text: 'SK', x: 304, y: 292 },
      { text: 'MB', x: 374, y: 292 },
    ],
  },
  {
    id: 'on',
    match: 'Ontario',
    short: 'ON',
    lx: 486,
    ly: 374,
    paths: [
      // Ontario with Hudson/James Bay coast, Northern Shield & Southern Peninsula
      'M 434 300 L 478 304 L 506 320 L 516 346 L 528 368 L 548 384 L 574 402 L 598 416 L 584 434 L 556 446 L 542 460 L 514 484 L 494 484 L 502 464 L 518 448 L 516 426 L 494 414 L 474 404 L 444 396 L 404 394 L 404 324 Z',
    ],
    subLabels: [],
  },
  {
    id: 'qc',
    match: 'Quebec',
    short: 'QC',
    lx: 604,
    ly: 344,
    paths: [
      // Quebec with Ungava Peninsula, James Bay, St. Lawrence & Gaspé Peninsula
      'M 528 368 L 522 332 L 528 294 L 522 260 L 544 224 L 576 218 L 608 238 L 622 270 L 642 292 L 664 306 L 696 312 L 716 324 L 692 346 L 668 358 L 686 368 L 672 380 L 644 384 L 628 408 L 598 416 L 574 402 L 548 384 Z',
      // Anticosti Island
      'M 684 352 L 712 346 L 714 354 L 686 360 Z',
    ],
    subLabels: [],
  },
  {
    id: 'atlantic',
    match: 'Atlantic Canada',
    short: 'ATLANTIC',
    lx: 726,
    ly: 376,
    paths: [
      // New Brunswick
      'M 644 384 L 684 382 L 698 406 L 684 426 L 656 428 L 642 406 Z',
      // Nova Scotia (mainland + Cape Breton)
      'M 694 410 L 732 394 L 748 388 L 754 402 L 734 418 L 702 448 L 688 438 Z',
      // Prince Edward Island
      'M 698 384 L 724 380 L 726 390 L 700 394 Z',
      // Labrador
      'M 608 238 L 646 244 L 682 268 L 722 296 L 716 324 L 696 312 L 664 306 L 642 292 L 622 270 Z',
      // Newfoundland (with Avalon Peninsula)
      'M 730 318 L 752 314 L 774 328 L 798 348 L 792 372 L 774 378 L 758 366 L 738 368 L 726 346 Z',
    ],
    subLabels: [
      { text: 'NL', x: 760, y: 348 },
      { text: 'NB', x: 668, y: 408 },
      { text: 'NS', x: 724, y: 424 },
    ],
  },
];

// Key Canadian economic hub markers (pure visual reference)
const CITIES = [
  { name: 'Vancouver', x: 118, y: 384, dx: -8, dy: 14, anchor: 'end' },
  { name: 'Calgary', x: 230, y: 368, dx: 0, dy: 14, anchor: 'middle' },
  { name: 'Toronto', x: 538, y: 448, dx: -10, dy: 3, anchor: 'end' },
  { name: 'Ottawa', x: 576, y: 416, dx: 7, dy: 11, anchor: 'start', capital: true },
  { name: 'Montréal', x: 604, y: 408, dx: 8, dy: -4, anchor: 'start' },
  { name: 'Halifax', x: 716, y: 428, dx: 10, dy: 12, anchor: 'start' },
];

const METRICS = {
  cpiYoy: {
    label: 'CPI Inflation (YoY)',
    shortLabel: 'CPI YoY',
    parse: (row) => parseFloat(row.cpiYoy),
    format: (row) => row.cpiYoy,
    colorFor: (val, min, max) => {
      const t = max > min ? (val - min) / (max - min) : 0.5;
      if (t >= 0.7) return 'var(--map-hot)';
      if (t >= 0.35) return 'var(--map-warm)';
      return 'var(--map-cool)';
    },
    legend: ['Lower CPI', 'Moderate', 'Elevated CPI'],
  },
  unemployment: {
    label: 'Unemployment Rate (SA)',
    shortLabel: 'Unemp.',
    parse: (row) => parseFloat(row.unemployment),
    format: (row) => row.unemployment,
    colorFor: (val, min, max) => {
      const t = max > min ? (val - min) / (max - min) : 0.5;
      if (t >= 0.7) return 'var(--map-hot)';
      if (t >= 0.35) return 'var(--map-warm)';
      return 'var(--map-cool)';
    },
    legend: ['Tighter Labour', 'Mid-Range', 'Higher Unemp.'],
  },
  startsSaar: {
    label: 'Housing Starts (SAAR)',
    shortLabel: 'Starts',
    parse: (row) => parseFloat(row.startsSaar),
    format: (row) => row.startsSaar,
    colorFor: (val, min, max) => {
      const t = max > min ? (val - min) / (max - min) : 0.5;
      if (t >= 0.68) return 'var(--map-cool)';
      if (t >= 0.32) return 'var(--map-mid)';
      return 'var(--map-warm)';
    },
    legend: ['Lower Volume', 'Moderate', 'Highest Volume'],
  },
};

export function renderCanadaMap(container, { provinces, kpis, initialMetric = 'cpiYoy', onMetricChange, onOpenTable }) {
  if (!container || !Array.isArray(provinces) || provinces.length === 0) return;

  let activeMetric = METRICS[initialMetric] ? initialMetric : 'cpiYoy';
  let selectedId = 'on';

  const rowById = new Map();
  for (const reg of REGIONS) {
    const found = provinces.find((p) => p.region.toLowerCase() === reg.match.toLowerCase());
    if (found) rowById.set(reg.id, found);
  }

  const tabBtn = (key, label) => {
    const act = activeMetric === key;
    return `<button class="btn btn-sm${act ? ' active' : ''}" data-map-metric="${key}" type="button" role="tab" aria-selected="${act}">${label}</button>`;
  };

  container.innerHTML = `
    <div class="canada-map-grid">
      <div class="canada-map-stage">
        <div class="canada-map-toolbar">
          <div class="map-metric-group" role="tablist" aria-label="Map indicator layer">
            ${tabBtn('cpiYoy', 'CPI YoY')}
            ${tabBtn('unemployment', 'Unemployment')}
            ${tabBtn('startsSaar', 'Housing Starts')}
          </div>
          <div class="map-legend" id="canada-map-legend"></div>
        </div>
        <div class="canada-svg-host" id="canada-svg-host"></div>
      </div>
      <aside class="canada-inspector" id="canada-inspector" aria-live="polite"></aside>
    </div>
  `;

  const svgHost = container.querySelector('#canada-svg-host');
  const legendHost = container.querySelector('#canada-map-legend');
  const inspectorHost = container.querySelector('#canada-inspector');

  function getNationalBaseline() {
    return {
      unemployment: parseFloat(kpis?.unemployment_rate?.value || '6.4'),
      cpiYoy: parseFloat(kpis?.cpi_headline?.value || '3.1'),
      startsSaar: parseFloat(kpis?.housing_starts?.value || '244.6'),
    };
  }

  function renderInspector(regId) {
    const reg = REGIONS.find((r) => r.id === regId) || REGIONS[2];
    const row = rowById.get(reg.id);
    if (!row || !inspectorHost) return;

    const nat = getNationalBaseline();
    const unempVal = parseFloat(row.unemployment);
    const cpiVal = parseFloat(row.cpiYoy);
    const startsVal = parseFloat(row.startsSaar);

    const cpiDiff = cpiVal - nat.cpiYoy;
    const unempDiff = unempVal - nat.unemployment;
    const startsShare = nat.startsSaar > 0 ? Math.round((startsVal / nat.startsSaar) * 100) : 0;

    const cpiTone = cpiVal > 3.0 ? 'warn' : 'pos';
    const diffStr = (d, unit) => `${d >= 0 ? '+' : ''}${d.toFixed(1)} ${unit} vs CA`;

    const metric = METRICS[activeMetric] || METRICS.cpiYoy;
    const ranked = REGIONS
      .map((r) => ({ reg: r, row: rowById.get(r.id) }))
      .filter((x) => x.row)
      .map((x) => ({ ...x, val: metric.parse(x.row) }))
      .sort((a, b) => b.val - a.val);
    const maxRankVal = Math.max(0.01, ...ranked.map((x) => x.val));

    const rankingHtml = ranked
      .map((item) => {
        const pct = Math.max(12, Math.min(100, (item.val / maxRankVal) * 100));
        const isSel = item.reg.id === reg.id;
        return `
          <button type="button" class="rank-row${isSel ? ' active' : ''}" data-pick-region="${item.reg.id}">
            <span class="rank-top">
              <span class="rank-name">${escapeHtml(item.row.region)}</span>
              <span class="rank-val">${escapeHtml(metric.format(item.row))}</span>
            </span>
            <span class="rank-bar-track"><span class="rank-bar-fill" style="width:${pct.toFixed(1)}%"></span></span>
          </button>`;
      })
      .join('');

    inspectorHost.innerHTML = `
      <div class="inspector-top">
        <div>
          <div class="spot-kicker">REGIONAL MACRO SNAPSHOT</div>
          <h3 class="inspector-title">${escapeHtml(row.region)}</h3>
        </div>
        <span class="pill tone-${cpiTone}">${escapeHtml(row.cpiYoy)} CPI</span>
      </div>

      <div class="inspector-metrics">
        <div class="inspector-stat">
          <span class="inspector-lbl">Unemployment (SA)</span>
          <span class="inspector-val">${escapeHtml(row.unemployment)}</span>
          <span class="inspector-sub">${escapeHtml(diffStr(unempDiff, 'pp'))}</span>
        </div>
        <div class="inspector-stat">
          <span class="inspector-lbl">Headline CPI YoY</span>
          <span class="inspector-val">${escapeHtml(row.cpiYoy)}</span>
          <span class="inspector-sub">${escapeHtml(diffStr(cpiDiff, 'pp'))}</span>
        </div>
        <div class="inspector-stat">
          <span class="inspector-lbl">Housing Starts</span>
          <span class="inspector-val">${escapeHtml(row.startsSaar)}</span>
          <span class="inspector-sub">${startsShare}% of national SAAR</span>
        </div>
      </div>

      <div class="inspector-trend">
        <span class="inspector-trend-lbl">MOMENTUM</span>
        <p class="inspector-trend-text">${escapeHtml(row.trend)}</p>
      </div>

      <div class="inspector-ranking" aria-label="Provincial comparison by ${escapeHtml(metric.label)}">
        <div class="inspector-ranking-head">
          <span>REGIONAL RANKING · ${escapeHtml(metric.shortLabel.toUpperCase())}</span>
          <span>CLICK TO INSPECT</span>
        </div>
        <div class="rank-list">${rankingHtml}</div>
      </div>

      <button class="btn btn-sm btn-primary inspector-cta" type="button" id="btn-map-full-table">
        Open Full Provincial Table →
      </button>
    `;

    inspectorHost.querySelectorAll('[data-pick-region]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedId = btn.dataset.pickRegion;
        updateActiveHighlight();
        renderInspector(selectedId);
      });
    });

    inspectorHost.querySelector('#btn-map-full-table')?.addEventListener('click', () => {
      if (typeof onOpenTable === 'function') onOpenTable();
    });
  }

  function updateActiveHighlight() {
    svgHost.querySelectorAll('.map-region-group').forEach((g) => {
      g.classList.toggle('active', g.dataset.regionId === selectedId);
    });
  }

  function drawMap() {
    const metric = METRICS[activeMetric] || METRICS.cpiYoy;
    const vals = REGIONS.map((r) => metric.parse(rowById.get(r.id))).filter(Number.isFinite);
    const min = Math.min(...vals);
    const max = Math.max(...vals);

    if (legendHost) {
      const swatches =
        activeMetric === 'startsSaar'
          ? ['var(--map-warm)', 'var(--map-mid)', 'var(--map-cool)']
          : ['var(--map-cool)', 'var(--map-warm)', 'var(--map-hot)'];
      legendHost.innerHTML = metric.legend
        .map(
          (lbl, i) =>
            `<span class="legend-item"><span class="legend-swatch" style="background:${swatches[i]}"></span>${escapeHtml(lbl)}</span>`
        )
        .join('');
    }

    svgHost.innerHTML = '';
    const svg = svgEl('svg', {
      viewBox: '0 0 840 540',
      class: 'canada-map-svg',
      role: 'img',
      'aria-label': `Interactive Canada macroeconomic map showing ${metric.label}`,
    });

    // Subtle cartographic lat/lon graticule & degree ticks
    const gridG = svgEl('g', { class: 'map-graticule', 'aria-hidden': 'true' });
    const lats = [
      { y: 120, lbl: '70°N' },
      { y: 248, lbl: '60°N' },
      { y: 394, lbl: '49°N' },
      { y: 492, lbl: '42°N' },
    ];
    for (const lat of lats) {
      gridG.append(svgEl('line', { x1: 38, y1: lat.y, x2: 816, y2: lat.y }));
      const t = svgEl('text', { x: 32, y: lat.y + 3, class: 'map-coord-label', 'text-anchor': 'end' });
      t.textContent = lat.lbl;
      gridG.append(t);
    }
    const lons = [
      { x: 140, lbl: '130°W' },
      { x: 280, lbl: '110°W' },
      { x: 420, lbl: '95°W' },
      { x: 560, lbl: '80°W' },
      { x: 700, lbl: '65°W' },
    ];
    for (const lon of lons) {
      gridG.append(svgEl('line', { x1: lon.x, y1: 14, x2: lon.x, y2: 514 }));
      const t = svgEl('text', { x: lon.x, y: 528, class: 'map-coord-label', 'text-anchor': 'middle' });
      t.textContent = lon.lbl;
      gridG.append(t);
    }
    svg.append(gridG);

    // Northern Territories silhouette for authentic Canadian geography
    const terrG = svgEl('g', { class: 'map-territories', 'aria-hidden': 'true' });
    for (const t of TERRITORIES) {
      for (const d of t.paths) {
        terrG.append(svgEl('path', { d, class: 'map-territory-path' }));
      }
      const lbl = svgEl('text', { x: t.lx, y: t.ly, class: 'map-terr-label', 'text-anchor': 'middle' });
      lbl.textContent = t.code;
      terrG.append(lbl);
    }
    svg.append(terrG);

    // Interactive Economic Regions
    for (const reg of REGIONS) {
      const row = rowById.get(reg.id);
      if (!row) continue;
      const val = metric.parse(row);
      const fill = metric.colorFor(val, min, max);

      const g = svgEl('g', {
        class: `map-region-group${reg.id === selectedId ? ' active' : ''}`,
        'data-region-id': reg.id,
        tabindex: '0',
        role: 'button',
        'aria-label': `${row.region}: ${metric.shortLabel} ${metric.format(row)}, Unemployment ${row.unemployment}, CPI ${row.cpiYoy}, Housing Starts ${row.startsSaar}`,
      });

      for (const d of reg.paths) {
        g.append(
          svgEl('path', {
            d,
            class: 'map-region-path',
            style: `--region-fill: ${fill}`,
          })
        );
      }

      // Subtle internal province codes (AB, SK, MB, NL, NB, NS)
      for (const sub of reg.subLabels || []) {
        const st = svgEl('text', {
          x: sub.x,
          y: sub.y,
          class: 'map-sub-label',
          'text-anchor': 'middle',
        });
        st.textContent = sub.text;
        g.append(st);
      }

      const selectRegion = () => {
        selectedId = reg.id;
        updateActiveHighlight();
        renderInspector(selectedId);
      };

      g.addEventListener('mouseenter', selectRegion);
      g.addEventListener('focus', selectRegion);
      g.addEventListener('click', selectRegion);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectRegion();
        }
      });

      svg.append(g);
    }

    // Major Canadian economic hub markers
    const cityG = svgEl('g', { class: 'map-cities', 'aria-hidden': 'true' });
    for (const c of CITIES) {
      if (c.capital) {
        cityG.append(
          svgEl('rect', {
            x: c.x - 3.2,
            y: c.y - 3.2,
            width: 6.4,
            height: 6.4,
            transform: `rotate(45 ${c.x} ${c.y})`,
            class: 'map-capital-dot',
          })
        );
      } else {
        cityG.append(svgEl('circle', { cx: c.x, cy: c.y, r: 2.6, class: 'map-city-dot' }));
      }
      const lbl = svgEl('text', {
        x: c.x + c.dx,
        y: c.y + c.dy,
        class: `map-city-label${c.capital ? ' is-capital' : ''}`,
        'text-anchor': c.anchor,
      });
      lbl.textContent = c.name;
      cityG.append(lbl);
    }
    svg.append(cityG);

    // Framed callout badges on top of regions & water for crystal-clear legibility
    const badgeG = svgEl('g', { class: 'map-badges', 'aria-hidden': 'true' });
    for (const reg of REGIONS) {
      const row = rowById.get(reg.id);
      if (!row) continue;
      const bw = reg.short.length > 6 ? 88 : 66;
      const bh = 34;
      badgeG.append(
        svgEl('rect', {
          x: reg.lx - bw / 2,
          y: reg.ly - bh / 2,
          width: bw,
          height: bh,
          rx: 4,
          class: 'map-callout-bg',
        })
      );
      const codeTxt = svgEl('text', {
        x: reg.lx,
        y: reg.ly - 3,
        class: 'map-region-code',
        'text-anchor': 'middle',
      });
      codeTxt.textContent = reg.short;
      badgeG.append(codeTxt);

      const valTxt = svgEl('text', {
        x: reg.lx,
        y: reg.ly + 11,
        class: 'map-region-val',
        'text-anchor': 'middle',
      });
      valTxt.textContent = metric.format(row);
      badgeG.append(valTxt);
    }
    svg.append(badgeG);

    // Minimalist Swiss-terminal North Compass & Projection Stamp
    const metaG = svgEl('g', { class: 'map-meta-stamp', 'aria-hidden': 'true' });
    metaG.append(svgEl('path', { d: 'M 792 48 L 798 30 L 804 48 L 798 44 Z', class: 'map-compass-arrow' }));
    const nLbl = svgEl('text', { x: 798, y: 24, class: 'map-coord-label', 'text-anchor': 'middle' });
    nLbl.textContent = 'N';
    metaG.append(nLbl);
    const stamp = svgEl('text', { x: 816, y: 506, class: 'map-coord-label', 'text-anchor': 'end' });
    stamp.textContent = 'CANADA ECONOMIC REGIONS · STATCAN / CMHC';
    metaG.append(stamp);
    svg.append(metaG);

    svgHost.append(svg);
  }

  container.querySelectorAll('[data-map-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeMetric = btn.dataset.mapMetric;
      container.querySelectorAll('[data-map-metric]').forEach((b) => {
        const isAct = b.dataset.mapMetric === activeMetric;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-selected', String(isAct));
      });
      drawMap();
      renderInspector(selectedId);
      if (typeof onMetricChange === 'function') onMetricChange(activeMetric);
    });
  });

  drawMap();
  renderInspector(selectedId);
}
