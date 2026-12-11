import { escapeHtml } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

const TERRITORIES = [
  {
    code: 'YT',
    name: 'Yukon',
    paths: ['M 78 96 L 148 76 L 164 114 L 146 154 L 166 196 L 106 186 L 80 142 Z'],
    lx: 118,
    ly: 146,
  },
  {
    code: 'NT',
    name: 'Northwest Territories',
    paths: ['M 148 76 L 236 58 L 288 106 L 304 198 L 166 196 L 146 154 L 164 114 Z'],
    lx: 222,
    ly: 142,
  },
  {
    code: 'NU',
    name: 'Nunavut',
    paths: [
      'M 288 106 L 392 94 L 444 134 L 430 198 L 304 198 Z',
      'M 426 52 L 516 74 L 552 134 L 520 162 L 466 128 L 418 84 Z',
      'M 244 46 L 324 38 L 336 74 L 268 82 Z',
      'M 366 18 L 438 20 L 424 52 L 368 48 Z',
    ],
    lx: 368,
    ly: 152,
  },
];

const REGIONS = [
  {
    id: 'bc',
    match: 'British Columbia',
    short: 'BC',
    lx: 148,
    ly: 266,
    paths: [
      'M 106 186 L 204 196 L 188 266 L 206 322 L 128 320 L 108 286 L 96 244 L 84 214 Z',
      'M 90 292 L 114 318 L 104 328 L 82 300 Z',
    ],
  },
  {
    id: 'prairies',
    match: 'Alberta & Prairies',
    short: 'AB · SK · MB',
    lx: 300,
    ly: 262,
    paths: [
      'M 204 196 L 268 196 L 262 322 L 206 322 L 188 266 Z',
      'M 268 196 L 334 196 L 338 322 L 262 322 Z',
      'M 334 196 L 406 196 L 422 232 L 394 256 L 394 322 L 338 322 Z',
    ],
  },
  {
    id: 'on',
    match: 'Ontario',
    short: 'ON',
    lx: 472,
    ly: 318,
    paths: [
      'M 422 232 L 486 244 L 512 280 L 538 296 L 568 338 L 542 362 L 508 396 L 478 390 L 488 362 L 456 346 L 420 330 L 394 322 L 394 256 Z',
    ],
  },
  {
    id: 'qc',
    match: 'Quebec',
    short: 'QC',
    lx: 590,
    ly: 274,
    paths: [
      'M 512 280 L 522 214 L 558 176 L 614 190 L 630 228 L 656 238 L 690 250 L 672 286 L 634 308 L 618 338 L 568 338 L 538 296 Z',
    ],
  },
  {
    id: 'atlantic',
    match: 'Atlantic Canada',
    short: 'ATLANTIC',
    lx: 716,
    ly: 294,
    paths: [
      'M 634 308 L 676 308 L 688 336 L 658 352 L 634 334 Z',
      'M 684 324 L 728 310 L 736 326 L 690 364 L 676 352 Z',
      'M 686 304 L 712 300 L 714 310 L 688 312 Z',
      'M 614 190 L 676 202 L 718 242 L 690 250 L 656 238 L 630 228 Z',
      'M 724 254 L 774 268 L 784 302 L 742 310 L 722 284 Z',
    ],
  },
];

const METRICS = {
  cpiYoy: {
    label: 'CPI Inflation (YoY)',
    shortLabel: 'CPI YoY',
    parse: (row) => parseFloat(row.cpiYoy),
    format: (row) => row.cpiYoy,
    // Higher CPI = warmer crimson intensity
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

    const quickPills = REGIONS.map((r) => {
      const isSel = r.id === reg.id;
      return `<button type="button" class="map-region-chip${isSel ? ' active' : ''}" data-pick-region="${r.id}">${escapeHtml(r.short)}</button>`;
    }).join('');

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

      <div class="inspector-switcher" aria-label="Quick region selector">
        ${quickPills}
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
      viewBox: '0 0 840 420',
      class: 'canada-map-svg',
      role: 'img',
      'aria-label': `Interactive Canada macroeconomic map showing ${metric.label}`,
    });

    // Subtle cartographic lat/lon registration lines
    const gridG = svgEl('g', { class: 'map-graticule', 'aria-hidden': 'true' });
    for (const y of [100, 196, 296, 380]) {
      gridG.append(svgEl('line', { x1: 24, y1: y, x2: 816, y2: y }));
    }
    for (const x of [140, 280, 420, 560, 700]) {
      gridG.append(svgEl('line', { x1: x, y1: 18, x2: x, y2: 404 }));
    }
    svg.append(gridG);

    // Non-interactive Northern Territories silhouette for authentic Canadian geography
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
        const path = svgEl('path', {
          d,
          class: 'map-region-path',
          style: `--region-fill: ${fill}`,
        });
        g.append(path);
      }

      // Crisp callout badge directly on region
      const codeTxt = svgEl('text', {
        x: reg.lx,
        y: reg.ly - 5,
        class: 'map-region-code',
        'text-anchor': 'middle',
      });
      codeTxt.textContent = reg.short;
      g.append(codeTxt);

      const valTxt = svgEl('text', {
        x: reg.lx,
        y: reg.ly + 11,
        class: 'map-region-val',
        'text-anchor': 'middle',
      });
      valTxt.textContent = metric.format(row);
      g.append(valTxt);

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
      if (typeof onMetricChange === 'function') onMetricChange(activeMetric);
    });
  });

  drawMap();
  renderInspector(selectedId);
}
