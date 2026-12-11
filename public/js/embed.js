import { escapeHtml, sanitizeTone, sanitizeColor, sanitizeExternalUrl } from './utils.js';
import { renderSparkline, renderTimeSeriesChart, renderYieldCurveChart, renderDualAxisChart } from './charts.js';
import { renderCanadaMap } from './canadaMap.js';

const VALID_WIDGETS = new Set(['chart', 'overlay', 'map', 'kpis', 'newsreel']);
const VALID_RANGES = new Set(['1Y', '3Y', '5Y', '10Y', 'MAX']);
const RANGE_OPTIONS = ['1Y', '3Y', '5Y', '10Y', 'MAX'];
const VALID_MAP_METRICS = new Set(['cpiYoy', 'unemployment', 'startsSaar']);
const VALID_NEWS_CATS = new Set(['All', 'BoC', 'GDP', 'Labour', 'Inflation', 'Housing']);
const DEFAULT_KPI_KEYS = ['policy_rate', 'cpi_headline', 'unemployment_rate', 'real_gdp'];

const TONE_SPARK_COLORS = {
  pos: '#22c55e',
  warn: '#f59e0b',
  neg: '#ef4444',
  neutral: '#38bdf8',
};

const params = new URLSearchParams(window.location.search);

const cfg = {
  widget: VALID_WIDGETS.has(params.get('widget')) ? params.get('widget') : 'chart',
  series: params.get('series') || 'cpi_multi',
  a: params.get('a') || 'cpi_headline',
  b: params.get('b') || 'policy_rate',
  range: VALID_RANGES.has(params.get('range')) ? params.get('range') : 'MAX',
  pivots: params.get('pivots') === '1' || params.get('pivots') === 'true',
  metric: VALID_MAP_METRICS.has(params.get('metric')) ? params.get('metric') : 'cpiYoy',
  cat: VALID_NEWS_CATS.has(params.get('cat')) ? params.get('cat') : 'All',
  keys: (params.get('keys') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  theme: params.get('theme') === 'light' ? 'light' : 'dark',
};

document.documentElement.dataset.theme = cfg.theme;

let data = null;

function hasOwnSeries(key) {
  return Boolean(key && data?.series && Object.prototype.hasOwnProperty.call(data.series, key));
}

function hasOwnKpi(key) {
  return Boolean(key && data?.kpis && Object.prototype.hasOwnProperty.call(data.kpis, key));
}

function buildDeepLink() {
  const hash = new URLSearchParams();
  if (cfg.widget === 'chart') {
    if (cfg.series && cfg.series !== 'cpi_multi') hash.set('spot', cfg.series);
    if (cfg.range !== 'MAX') hash.set('range', cfg.range);
  } else if (cfg.widget === 'overlay') {
    hash.set('sec', 'tools');
    hash.set('a', cfg.a);
    hash.set('b', cfg.b);
  } else if (cfg.widget === 'map') {
    if (cfg.metric !== 'cpiYoy') hash.set('map', cfg.metric);
  }
  const qs = hash.toString();
  return qs ? `index.html#${qs}` : 'index.html';
}

function renderFooterBar() {
  const asOf = data?.meta?.asOfLabel ? `As of ${data.meta.asOfLabel}` : 'Official Canadian Macro Data';
  const href = buildDeepLink();
  return `
    <footer class="embed-footer">
      <span class="embed-brand-mini">
        <img src="favicon.svg" alt="" width="16" height="16" style="border-radius:3px;border:1px solid var(--border);" />
        <strong>MacroPulse North</strong>
        <span class="embed-asof">· ${escapeHtml(asOf)}</span>
      </span>
      <a class="embed-open-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">Open Full Terminal ↗</a>
    </footer>
  `;
}

function notifyParentHeight() {
  if (window.parent === window) return;
  const h = Math.ceil(document.documentElement.scrollHeight);
  try {
    window.parent.postMessage({ type: 'macropulse-resize', height: h, widget: cfg.widget }, '*');
  } catch (_) {
    // Ignore cross-origin postMessage restrictions
  }
}

function renderChartWidget(root) {
  const key = cfg.series === 'cpi_multi' || cfg.series === 'yield_curve' || hasOwnSeries(cfg.series) ? cfg.series : 'cpi_multi';
  cfg.series = key;
  const k = data.kpis;
  const isCurve = key === 'yield_curve';

  let kicker = 'STATISTICS CANADA · BANK OF CANADA';
  let title = 'Headline CPI vs. Bank of Canada Core';
  let bigVal = k.cpi_headline.value;
  let unitText = `YoY · CPI-trim ${k.cpi_trim.value}`;
  let delta = k.cpi_headline.delta;
  let tone = k.cpi_headline.tone;
  let legendHtml = '';

  if (key === 'cpi_multi') {
    const sList = [data.series.cpi_headline, data.series.cpi_trim, data.series.cpi_median];
    legendHtml = sList
      .map((s) => `<span class="legend-item"><span class="legend-swatch" style="background:${sanitizeColor(s.color)}"></span>${escapeHtml(s.name)}</span>`)
      .join('');
  } else if (isCurve) {
    kicker = 'BANK OF CANADA VALET · BENCHMARK CURVE';
    title = 'Government of Canada Yield Curve (3M–30Y)';
    bigVal = k.goc_10y.value;
    unitText = `10Y Benchmark · Slope ${k.spread_10y2y.value}`;
    delta = k.goc_10y.delta;
    tone = 'neutral';
    legendHtml = `
      <span class="legend-item"><span class="legend-swatch" style="background:#ef4444"></span>Latest</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#38bdf8"></span>1 Month Ago</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#94a3b8"></span>End of 2025</span>`;
  } else {
    const s = data.series[key];
    const kpi = k[key];
    const latest = s.points[s.points.length - 1];
    kicker = s.source.toUpperCase();
    title = s.name;
    bigVal = kpi ? kpi.value : String(latest.value);
    unitText = `${s.unit} · ${kpi ? kpi.asOf : latest.date}`;
    delta = kpi ? kpi.delta : s.frequency;
    tone = kpi ? kpi.tone : 'neutral';
  }

  const controlsHtml = isCurve
    ? ''
    : `
      <div class="embed-tools">
        <div class="range-group" role="group" aria-label="Timeframe">
          ${RANGE_OPTIONS.map((r) => `<button class="range-btn${r === cfg.range ? ' active' : ''}" data-emb-range="${r}" type="button">${r}</button>`).join('')}
        </div>
        <button class="btn btn-sm${cfg.pivots ? ' btn-primary' : ''}" id="emb-pivots" type="button" aria-pressed="${cfg.pivots ? 'true' : 'false'}">Pivots</button>
      </div>`;

  root.innerHTML = `
    <article class="embed-card">
      <div class="embed-head">
        <div>
          <div class="spot-kicker">${escapeHtml(kicker)}</div>
          <h1 class="embed-title">${escapeHtml(title)}</h1>
          <div class="embed-readout">
            <span class="embed-big-val">${escapeHtml(bigVal)}</span>
            <span class="spot-unit">${escapeHtml(unitText)}</span>
            <span class="pill tone-${sanitizeTone(tone)}">${escapeHtml(delta)}</span>
          </div>
        </div>
        ${controlsHtml}
      </div>
      ${legendHtml ? `<div class="chart-legend">${legendHtml}</div>` : ''}
      <div id="embed-chart-host"></div>
      ${renderFooterBar()}
    </article>
  `;

  const host = document.getElementById('embed-chart-host');
  if (key === 'cpi_multi') {
    renderTimeSeriesChart(host, {
      seriesList: [data.series.cpi_headline, data.series.cpi_trim, data.series.cpi_median],
      type: 'line',
      unit: '%',
      range: cfg.range,
      showPivots: cfg.pivots,
      targetLine: { value: 2.0, label: 'BoC 2.0% Target' },
      targetBand: { min: 1.0, max: 3.0 },
      height: 245,
      ariaLabel: title,
    });
  } else if (isCurve) {
    renderYieldCurveChart(host, data.yieldCurve);
  } else {
    const s = data.series[key];
    renderTimeSeriesChart(host, {
      seriesList: [s],
      type: key === 'real_gdp' || key === 'employment_change' || key === 'retail_sales' ? 'bar' : 'line',
      unit: s.unit,
      range: cfg.range,
      showPivots: cfg.pivots,
      targetLine: key === 'canada_pmi' ? { value: 50, label: '50 Expansion Line' } : null,
      height: 245,
      ariaLabel: title,
    });
  }

  root.querySelectorAll('[data-emb-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.range = btn.dataset.embRange;
      renderChartWidget(root);
    });
  });
  root.querySelector('#emb-pivots')?.addEventListener('click', () => {
    cfg.pivots = !cfg.pivots;
    renderChartWidget(root);
  });
  notifyParentHeight();
}

function renderOverlayWidget(root) {
  const kA = hasOwnSeries(cfg.a) ? cfg.a : 'cpi_headline';
  const kB = hasOwnSeries(cfg.b) ? cfg.b : 'policy_rate';
  cfg.a = kA;
  cfg.b = kB;
  const sA = data.series[kA];
  const sB = data.series[kB];

  root.innerHTML = `
    <article class="embed-card">
      <div class="embed-head">
        <div>
          <div class="spot-kicker">DUAL-AXIS MACRO OVERLAY</div>
          <h1 class="embed-title">${escapeHtml(sA.name)} vs. ${escapeHtml(sB.name)}</h1>
        </div>
        <div class="embed-tools">
          <div class="range-group" role="group" aria-label="Timeframe">
            ${RANGE_OPTIONS.map((r) => `<button class="range-btn${r === cfg.range ? ' active' : ''}" data-emb-range="${r}" type="button">${r}</button>`).join('')}
          </div>
          <button class="btn btn-sm${cfg.pivots ? ' btn-primary' : ''}" id="emb-pivots" type="button" aria-pressed="${cfg.pivots ? 'true' : 'false'}">Pivots</button>
        </div>
      </div>
      <div class="chart-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:#ef4444"></span>${escapeHtml(sA.name)} (Left, ${escapeHtml(sA.unit)})</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#38bdf8"></span>${escapeHtml(sB.name)} (Right, ${escapeHtml(sB.unit)})</span>
      </div>
      <div id="embed-chart-host"></div>
      <div class="overlay-stats-bar" id="embed-overlay-stats"></div>
      ${renderFooterBar()}
    </article>
  `;

  const { stats } = renderDualAxisChart(document.getElementById('embed-chart-host'), {
    seriesA: sA,
    seriesB: sB,
    range: cfg.range,
    showPivots: cfg.pivots,
    height: 255,
    ariaLabel: `${sA.name} vs ${sB.name}`,
  });

  const rText = stats.r === null ? 'N/A' : `${stats.r >= 0 ? '+' : ''}${stats.r.toFixed(2)}`;
  document.getElementById('embed-overlay-stats').innerHTML = `
    <div class="spot-stat-cell">
      <span class="spot-stat-lbl">Pearson r</span>
      <span class="spot-stat-val">${escapeHtml(rText)}</span>
      <span class="spot-stat-sub">n = ${stats.n} shared obs</span>
    </div>
    <div class="spot-stat-cell">
      <span class="spot-stat-lbl">Aligned Window</span>
      <span class="spot-stat-val">${escapeHtml(stats.spanLabel)}</span>
      <span class="spot-stat-sub">Span: ${escapeHtml(cfg.range)}</span>
    </div>
    <div class="spot-stat-cell">
      <span class="spot-stat-lbl">Latest Spread / Levels</span>
      <span class="spot-stat-val">${escapeHtml(stats.spreadText)}</span>
      <span class="spot-stat-sub">${escapeHtml(sA.unit)} / ${escapeHtml(sB.unit)}</span>
    </div>
  `;

  root.querySelectorAll('[data-emb-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.range = btn.dataset.embRange;
      renderOverlayWidget(root);
    });
  });
  root.querySelector('#emb-pivots')?.addEventListener('click', () => {
    cfg.pivots = !cfg.pivots;
    renderOverlayWidget(root);
  });
  notifyParentHeight();
}

function renderMapWidget(root) {
  root.innerHTML = `
    <article class="embed-card embed-card-flush">
      <div id="embed-map-host"></div>
      <div class="embed-footer-pad">${renderFooterBar()}</div>
    </article>
  `;
  const host = document.getElementById('embed-map-host');
  renderCanadaMap(host, {
    provinces: data.tables.provinces,
    kpis: data.kpis,
    initialMetric: cfg.metric,
    onMetricChange: (m) => {
      cfg.metric = m;
    },
    onOpenTable: () => {
      window.open('index.html#sec=housing', '_blank', 'noopener,noreferrer');
    },
  });
  notifyParentHeight();
}

function renderKpisWidget(root) {
  const valid = cfg.keys.filter((k) => hasOwnKpi(k));
  const keys = valid.length ? valid.slice(0, 8) : DEFAULT_KPI_KEYS;

  root.innerHTML = `
    <article class="embed-card">
      <div class="embed-kpi-grid" id="embed-kpi-grid"></div>
      ${renderFooterBar()}
    </article>
  `;

  const grid = document.getElementById('embed-kpi-grid');
  for (const k of keys) {
    const kpi = data.kpis[k];
    const tone = sanitizeTone(kpi.tone);
    const card = document.createElement('a');
    card.className = 'kpi-card';
    card.dataset.tone = tone;
    card.href = `index.html#sec=${encodeURIComponent(kpi.section)}`;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    card.style.textDecoration = 'none';
    card.innerHTML = `
      <div class="kpi-top">
        <span class="kpi-label">${escapeHtml(kpi.label)}</span>
        <span class="kpi-date">${escapeHtml(kpi.asOf)}</span>
      </div>
      <div class="kpi-value-row">
        <span class="kpi-value">${escapeHtml(kpi.value)}</span>
        <span class="kpi-unit">${escapeHtml(kpi.unit)}</span>
      </div>
      <span class="pill tone-${tone}">${escapeHtml(kpi.delta)}</span>
      <div class="sparkline-wrap"></div>
    `;
    const s = data.series[kpi.seriesKey];
    if (s) renderSparkline(card.querySelector('.sparkline-wrap'), s.points, TONE_SPARK_COLORS[tone] || s.color);
    grid.append(card);
  }
  notifyParentHeight();
}

function renderNewsreelWidget(root) {
  const all = Array.isArray(data.newsreel) ? data.newsreel : [];
  const items = cfg.cat === 'All' ? all.slice(0, 6) : all.filter((i) => i.category === cfg.cat).slice(0, 6);

  const cardsHtml = items
    .map((it) => {
      const tone = sanitizeTone(it.tone);
      const safeUrl = sanitizeExternalUrl(it.url);
      const link = safeUrl
        ? `<a class="newsreel-ext-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">Official Release ↗</a>`
        : '';
      return `
        <article class="newsreel-card" data-tone="${tone}">
          <div class="newsreel-head">
            <span class="newsreel-meta"><strong>${escapeHtml(it.source)}</strong> · ${escapeHtml(it.date)}</span>
            <span class="pill tone-${tone}">${escapeHtml(it.category)}</span>
          </div>
          <h2 class="newsreel-headline">${escapeHtml(it.headline)}</h2>
          <p class="newsreel-summary">${escapeHtml(it.summary)}</p>
          <div class="newsreel-actions">${link}</div>
        </article>`;
    })
    .join('');

  root.innerHTML = `
    <article class="embed-card">
      <div class="embed-head">
        <div>
          <div class="spot-kicker">OFFICIAL CANADIAN MACRO RELEASES</div>
          <h1 class="embed-title">Canadian Macro Newsreel (${escapeHtml(cfg.cat)})</h1>
        </div>
      </div>
      <div class="newsreel-rail is-compact-grid" style="padding:0;">${cardsHtml}</div>
      ${renderFooterBar()}
    </article>
  `;
  notifyParentHeight();
}

async function bootEmbed() {
  const root = document.getElementById('embed-root');
  try {
    const res = await fetch('data/canadian_macro.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();

    if (cfg.widget === 'overlay') renderOverlayWidget(root);
    else if (cfg.widget === 'map') renderMapWidget(root);
    else if (cfg.widget === 'kpis') renderKpisWidget(root);
    else if (cfg.widget === 'newsreel') renderNewsreelWidget(root);
    else renderChartWidget(root);

    if ('ResizeObserver' in window) {
      new ResizeObserver(() => notifyParentHeight()).observe(root);
    }
  } catch (err) {
    root.innerHTML = `<div class="embed-card"><div class="embed-loading">Unable to load MacroPulse North data.</div></div>`;
  }
}

bootEmbed();
