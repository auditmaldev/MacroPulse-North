import { escapeHtml, sanitizeTone, downloadCsv, exportSvgToPng, showToast } from './utils.js';
import { renderSparkline, renderTimeSeriesChart, renderYieldCurveChart } from './charts.js';
import { initGridTrail } from './gridTrail.js';

const BOC_VALET = 'https://www.bankofcanada.ca/valet/observations';

const state = {
  data: null,
  activeSection: 'all',
  viewMode: 'full',
  compareA: { key: 'cpi_headline', yMin: '', yMax: '', yStep: '' },
  compareB: { key: 'policy_rate', yMin: '', yMax: '', yStep: '' },
  searchIndex: [],
  cmdSelectedIdx: 0,
};

/* ---------- Theme ---------- */
function initTheme() {
  const saved = localStorage.getItem('macropulse-theme');
  const theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
  applyTheme(theme);

  document.getElementById('btn-theme')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    localStorage.setItem('macropulse-theme', next);
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const btn = document.getElementById('btn-theme');
  if (btn) btn.textContent = theme === 'dark' ? 'Light' : 'Dark';
}

/* ---------- Apple Liquid Glass Pointer Sheen ---------- */
function initLiquidGlassSheen() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.addEventListener(
    'pointermove',
    (e) => {
      const card = e.target?.closest?.('.liquid-glass');
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(0)}px`);
      card.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(0)}px`);
    },
    { passive: true }
  );
}

/* ---------- Header Dropdown Tabs ---------- */
function closeAllDropdowns() {
  document.querySelectorAll('.nav-dropdown.open').forEach((dd) => {
    dd.classList.remove('open');
    dd.querySelector(':scope > .nav-pill')?.setAttribute('aria-expanded', 'false');
  });
}

function initHeaderDropdowns() {
  const dropdowns = document.querySelectorAll('.nav-dropdown');

  dropdowns.forEach((dd) => {
    const trigger = dd.querySelector(':scope > .nav-pill');
    let closeTimer = null;

    const open = () => {
      clearTimeout(closeTimer);
      dropdowns.forEach((other) => {
        if (other !== dd) {
          other.classList.remove('open');
          other.querySelector(':scope > .nav-pill')?.setAttribute('aria-expanded', 'false');
        }
      });
      dd.classList.add('open');
      trigger?.setAttribute('aria-expanded', 'true');
    };

    const scheduleClose = () => {
      closeTimer = setTimeout(() => {
        dd.classList.remove('open');
        trigger?.setAttribute('aria-expanded', 'false');
      }, 150);
    };

    dd.addEventListener('mouseenter', open);
    dd.addEventListener('mouseleave', scheduleClose);

    trigger?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = dd.classList.contains('open');
      if (isOpen) {
        dd.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
      } else {
        open();
      }
    });

    dd.querySelectorAll('.dropdown-item').forEach((item) => {
      item.addEventListener('click', () => {
        const sec = item.dataset.jumpSection;
        const target = item.dataset.jumpTarget;
        closeAllDropdowns();
        setViewMode('full');
        navigateToSection(sec, target);
      });
    });
  });

  document.addEventListener('click', (e) => {
    if (!e.target?.closest?.('.nav-dropdown')) closeAllDropdowns();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllDropdowns();
  });
}

function updateDropdownStats() {
  if (!state.data) return;
  const k = state.data.kpis;
  const setTxt = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setTxt('dd-stat-gdp', k.real_gdp.value);
  setTxt('dd-stat-unemp', k.unemployment_rate.value);
  setTxt('dd-stat-cpi', `${k.cpi_headline.value} / ${k.cpi_trim.value}`);
  setTxt('dd-stat-rates', `${k.policy_rate.value} / ${k.goc_10y.value}`);
  setTxt('dd-stat-housing', k.housing_starts.value);
}

/* ---------- Data Loading & Live BoC Sync ---------- */
async function loadSnapshot() {
  const res = await fetch('data/canadian_macro.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Failed to load snapshot (${res.status})`);
  state.data = await res.json();
}

async function syncLiveBoC() {
  const btn = document.getElementById('btn-live-sync');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Syncing...';
  }
  try {
    const seriesCodes = ['V39079', 'FXUSDCAD', 'BD.CDN.10YR.DQ.YLD', 'BD.CDN.2YR.DQ.YLD'];
    const url = `${BOC_VALET}/${seriesCodes.join(',')}/json?recent=12`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`BoC Valet HTTP ${res.status}`);
    const payload = await res.json();
    const obs = payload.observations || [];

    const extract = (code) =>
      obs
        .filter((o) => o[code] && o[code].v !== '' && o[code].v != null)
        .map((o) => ({ date: o.d, value: Number(o[code].v) }))
        .filter((p) => Number.isFinite(p.value))
        .sort((a, b) => a.date.localeCompare(b.date));

    const ratePts = extract('V39079');
    const fxPts = extract('FXUSDCAD');
    const y10Pts = extract('BD.CDN.10YR.DQ.YLD');
    const y2Pts = extract('BD.CDN.2YR.DQ.YLD');

    let updated = 0;
    if (ratePts.length) {
      const latest = ratePts[ratePts.length - 1];
      state.data.kpis.policy_rate.value = `${latest.value.toFixed(2)}%`;
      state.data.kpis.policy_rate.asOf = latest.date;
      updated++;
    }
    if (fxPts.length) {
      const latest = fxPts[fxPts.length - 1];
      state.data.kpis.usdcad.value = latest.value.toFixed(4);
      state.data.kpis.usdcad.asOf = latest.date;
      updated++;
    }
    if (y10Pts.length) {
      const latest = y10Pts[y10Pts.length - 1];
      state.data.kpis.goc_10y.value = `${latest.value.toFixed(2)}%`;
      state.data.kpis.goc_10y.asOf = latest.date;
      updated++;
    }
    if (y10Pts.length && y2Pts.length) {
      const bp = Math.round((y10Pts[y10Pts.length - 1].value - y2Pts[y2Pts.length - 1].value) * 100);
      state.data.kpis.spread_10y2y.value = `${bp >= 0 ? '+' : ''}${bp} bp`;
      state.data.kpis.spread_10y2y.asOf = y10Pts[y10Pts.length - 1].date;
    }

    if (updated > 0) {
      const statusEl = document.getElementById('sync-status-label');
      if (statusEl) statusEl.textContent = `Live BoC Valet Synced · ${new Date().toLocaleTimeString()}`;
      renderAll();
      showToast(`Synced ${updated} live Bank of Canada Valet series.`);
    } else {
      showToast('BoC Valet returned no newer observations.');
    }
  } catch (err) {
    showToast('Could not reach Bank of Canada Valet API (showing cached snapshot).');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Sync BoC';
    }
  }
}

/* ---------- Multicoloured Semantic KPI Cards ---------- */
const TONE_SPARK_COLORS = {
  pos: '#22c55e',
  warn: '#f59e0b',
  neg: '#ef4444',
  neutral: '#38bdf8',
};

function renderKPIs() {
  const grid = document.getElementById('kpi-grid');
  if (!grid || !state.data) return;
  grid.innerHTML = '';

  for (const kpi of Object.values(state.data.kpis)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const tone = sanitizeTone(kpi.tone);
    btn.className = 'kpi-card liquid-glass';
    btn.dataset.tone = tone;
    btn.dataset.sectionTarget = kpi.section;
    btn.setAttribute('aria-label', `${kpi.label}: ${kpi.value} ${kpi.unit}, as of ${kpi.asOf}`);

    btn.innerHTML = `
      <div class="kpi-top">
        <span class="kpi-label">${escapeHtml(kpi.label)}</span>
        <span class="kpi-date">${escapeHtml(kpi.asOf)}</span>
      </div>
      <div class="kpi-value-row">
        <span class="kpi-value">${escapeHtml(kpi.value)}</span>
        <span class="kpi-unit">${escapeHtml(kpi.unit)}</span>
      </div>
      <span class="kpi-delta tone-${tone}">${escapeHtml(kpi.delta)}</span>
      <div class="sparkline-wrap"></div>
    `;

    const series = state.data.series[kpi.seriesKey];
    if (series) {
      const sparkColor = TONE_SPARK_COLORS[tone] || series.color;
      renderSparkline(btn.querySelector('.sparkline-wrap'), series.points, sparkColor);
    }

    btn.addEventListener('click', () => {
      setViewMode('full');
      navigateToSection(kpi.section, `card-${kpi.seriesKey}`);
    });
    grid.append(btn);
  }
}

function renderFourQuestions() {
  const grid = document.getElementById('questions-grid');
  if (!grid || !state.data) return;
  grid.innerHTML = '';

  const vc = state.data.vitalsComposite;
  const metaEl = document.getElementById('vitals-z-meta');
  if (metaEl && vc) {
    metaEl.textContent = `Activity ${vc.activityZ >= 0 ? '+' : ''}${vc.activityZ} σ (${vc.activityLabel}) · Inflation ${vc.inflationZ >= 0 ? '+' : ''}${vc.inflationZ} σ (${vc.inflationLabel})`;
  }

  for (const q of state.data.fourQuestions) {
    const card = document.createElement('article');
    card.className = 'question-card liquid-glass';
    const tone = sanitizeTone(q.tone);

    const metricsHtml = q.metrics
      .map(
        (m) => `
        <div>
          <span class="q-metric-lbl">${escapeHtml(m.label)}</span>
          <span class="q-metric-val">${escapeHtml(m.value)}</span>
        </div>`
      )
      .join('');

    card.innerHTML = `
      <div class="q-top">
        <h3 class="q-title">${escapeHtml(q.question)}</h3>
        <span class="kpi-delta tone-${tone}">${escapeHtml(q.badge)}</span>
      </div>
      <div class="q-metrics">${metricsHtml}</div>
      <p class="q-summary">${escapeHtml(q.summary)}</p>
      <button class="q-link" type="button">Explore ${escapeHtml(q.section.toUpperCase())} →</button>
    `;

    card.querySelector('.q-link').addEventListener('click', () => {
      setViewMode('full');
      navigateToSection(q.section);
    });
    grid.append(card);
  }
}

function renderSingleChartCard(containerId, seriesKey, options = {}) {
  const card = document.getElementById(containerId);
  const series = state.data.series[seriesKey];
  if (!card || !series) return;

  const latest = series.points[series.points.length - 1];
  card.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">${escapeHtml(series.name)}</h3>
        <div class="panel-sub">Latest: <strong>${escapeHtml(latest.value)} ${escapeHtml(series.unit)}</strong> (${escapeHtml(latest.date)}) · ${escapeHtml(series.source)}</div>
      </div>
      <div class="panel-tools">
        <button class="btn btn-sm" data-action="png" type="button">PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">CSV</button>
      </div>
    </div>
    <div class="chart-host"></div>
  `;

  const svg = renderTimeSeriesChart(card.querySelector('.chart-host'), {
    seriesList: [series],
    type: options.type || 'line',
    unit: series.unit,
    targetLine: options.targetLine || null,
    ariaLabel: `${series.name} (${series.unit})`,
  });

  card.querySelector('[data-action="png"]').addEventListener('click', () => {
    exportSvgToPng(svg, {
      filename: `macropulse-north-${seriesKey}.png`,
      title: series.name,
      subtitle: `Latest: ${latest.value} ${series.unit} (${latest.date})`,
      source: series.source,
      isDark: document.documentElement.dataset.theme === 'dark',
    });
    showToast(`Downloaded ${series.name} PNG.`);
  });

  card.querySelector('[data-action="csv"]').addEventListener('click', () => {
    downloadCsv(
      `macropulse-north-${seriesKey}.csv`,
      ['Date', `${series.name} (${series.unit})`],
      series.points.map((p) => [p.date, p.value])
    );
    showToast(`Downloaded ${series.name} CSV.`);
  });
}

function renderInflationMultiCard() {
  const card = document.getElementById('card-cpi_multi');
  if (!card) return;
  const sList = [
    state.data.series.cpi_headline,
    state.data.series.cpi_trim,
    state.data.series.cpi_median,
  ];

  const legendHtml = sList
    .map(
      (s) => `
      <span class="legend-item">
        <span class="legend-swatch" style="background:${escapeHtml(s.color)}"></span>
        ${escapeHtml(s.name)}
      </span>`
    )
    .join('');

  card.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">Headline CPI vs. Bank of Canada Core</h3>
        <div class="panel-sub">12-month % change · StatCan &amp; Bank of Canada</div>
      </div>
      <div class="panel-tools">
        <button class="btn btn-sm" data-action="png" type="button">PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">CSV</button>
      </div>
    </div>
    <div class="chart-legend">${legendHtml}</div>
    <div class="chart-host"></div>
  `;

  const svg = renderTimeSeriesChart(card.querySelector('.chart-host'), {
    seriesList: sList,
    type: 'line',
    unit: '%',
    targetLine: { value: 2.0, label: 'BoC 2.0% Target' },
    ariaLabel: 'Headline CPI vs Bank of Canada CPI-trim and CPI-median',
  });

  card.querySelector('[data-action="png"]').addEventListener('click', () => {
    exportSvgToPng(svg, {
      filename: 'macropulse-north-inflation-core.png',
      title: 'Canada Headline CPI vs. Bank of Canada Core Measures',
      subtitle: 'Year-over-year % change with 2.0% inflation-control target',
      source: 'Statistics Canada & Bank of Canada',
      isDark: document.documentElement.dataset.theme === 'dark',
    });
    showToast('Downloaded Inflation Comparison PNG.');
  });

  card.querySelector('[data-action="csv"]').addEventListener('click', () => {
    const dates = sList[0].points.map((p) => p.date);
    const rows = dates.map((d, i) => [
      d,
      sList[0].points[i]?.value ?? '',
      sList[1].points[i]?.value ?? '',
      sList[2].points[i]?.value ?? '',
    ]);
    downloadCsv('macropulse-north-inflation-core.csv', ['Date', 'Headline CPI', 'CPI-trim', 'CPI-median'], rows);
    showToast('Downloaded Inflation CSV.');
  });
}

function renderYieldCurveCard() {
  const card = document.getElementById('card-yield_curve');
  if (!card) return;
  const yc = state.data.yieldCurve;

  card.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">Government of Canada Yield Curve</h3>
        <div class="panel-sub">Benchmark bond yields (3M–30Y) · Latest vs. prior snapshots</div>
      </div>
      <div class="panel-tools">
        <button class="btn btn-sm" data-action="png" type="button">PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">CSV</button>
      </div>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:#dc2626"></span>Latest</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#0ea5e9"></span>1 Month Ago</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#94a3b8"></span>End of 2025</span>
    </div>
    <div class="chart-host"></div>
  `;

  const svg = renderYieldCurveChart(card.querySelector('.chart-host'), yc);

  card.querySelector('[data-action="png"]').addEventListener('click', () => {
    exportSvgToPng(svg, {
      filename: 'macropulse-north-goc-yield-curve.png',
      title: 'Government of Canada Benchmark Yield Curve',
      subtitle: '3M to 30Y maturities (%)',
      source: 'Bank of Canada Valet API',
      isDark: document.documentElement.dataset.theme === 'dark',
    });
    showToast('Downloaded GoC Yield Curve PNG.');
  });

  card.querySelector('[data-action="csv"]').addEventListener('click', () => {
    downloadCsv(
      'macropulse-north-goc-yield-curve.csv',
      ['Tenor', 'Latest (%)', '1 Month Ago (%)', 'End of 2025 (%)'],
      yc.tenors.map((t, i) => [t, yc.latest[i], yc.monthAgo[i], yc.yearEnd2025[i]])
    );
    showToast('Downloaded GoC Yield Curve CSV.');
  });
}

function renderTable(containerId, headers, rows, highlightFn = null) {
  const host = document.getElementById(containerId);
  if (!host) return;
  const thead = headers
    .map((h) => `<th class="${h.num ? 'num' : ''}">${escapeHtml(h.label)}</th>`)
    .join('');
  const tbody = rows
    .map((r) => {
      const hl = highlightFn && highlightFn(r) ? ' class="highlight-row"' : '';
      const tds = headers
        .map((h) => {
          const raw = String(r[h.key] ?? '');
          let cls = h.num ? 'num' : '';
          if (h.colorSign) {
            if (raw.startsWith('-')) cls += ' val-neg';
            else if (parseFloat(raw) > 0) cls += ' val-pos';
          }
          return `<td class="${cls.trim()}">${escapeHtml(raw)}</td>`;
        })
        .join('');
      return `<tr${hl}>${tds}</tr>`;
    })
    .join('');
  host.innerHTML = `<table class="data-table"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>`;
}

function renderTables() {
  const t = state.data.tables;
  renderTable(
    'table-gdp',
    [
      { key: 'component', label: 'Component' },
      { key: 'latestQ', label: 'Q3 (ar.)', num: true, colorSign: true },
      { key: 'fourQ', label: '4-Qtr', num: true, colorSign: true },
      { key: 'note', label: 'Driver' },
    ],
    t.gdpComponents,
    (r) => r.component === 'Real Expenditure GDP'
  );

  renderTable(
    'table-cpi',
    [
      { key: 'category', label: 'Measure' },
      { key: 'yoy', label: '12-Mo', num: true },
      { key: 'mom', label: '1-Mo', num: true },
      { key: 'threeMoAnn', label: '3-Mo ar.', num: true },
    ],
    t.cpiBreakdown,
    (r) => r.category.startsWith('BoC')
  );

  renderTable(
    'table-provinces',
    [
      { key: 'region', label: 'Province / Region' },
      { key: 'unemployment', label: 'Unemp.', num: true },
      { key: 'cpiYoy', label: 'CPI YoY', num: true },
      { key: 'startsSaar', label: 'Starts', num: true },
      { key: 'trend', label: 'Momentum' },
    ],
    t.provinces
  );

  renderTable(
    'table-g7',
    [
      { key: 'economy', label: 'Economy' },
      { key: 'gdpQ', label: 'GDP q/q', num: true, colorSign: true },
      { key: 'cpi', label: 'CPI', num: true },
      { key: 'core', label: 'Core', num: true },
      { key: 'unemp', label: 'Unemp.', num: true },
      { key: 'policy', label: 'Policy', num: true },
      { key: 'tenYr', label: '10Y', num: true },
    ],
    t.g7Comparison,
    (r) => r.economy === 'Canada'
  );

  renderTable(
    'table-calendar',
    [
      { key: 'date', label: 'Date' },
      { key: 'agency', label: 'Agency' },
      { key: 'release', label: 'Release' },
      { key: 'impact', label: 'Impact' },
    ],
    state.data.releaseCalendar
  );
}

/* ---------- Side-by-Side Compare ---------- */
function renderComparePane(paneId, slot) {
  const pane = document.getElementById(paneId);
  if (!pane || !state.data) return;
  const cfg = state[slot];
  const seriesKeys = Object.keys(state.data.series);
  const series = state.data.series[cfg.key] || state.data.series[seriesKeys[0]];

  const optionsHtml = seriesKeys
    .map(
      (k) =>
        `<option value="${escapeHtml(k)}" ${k === cfg.key ? 'selected' : ''}>${escapeHtml(
          state.data.series[k].name
        )}</option>`
    )
    .join('');

  const paneLabel = slot === 'compareA' ? 'Graph A' : 'Graph B';

  pane.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">${paneLabel}: ${escapeHtml(series.name)}</h3>
        <div class="panel-sub">${escapeHtml(series.source)}</div>
      </div>
      <div class="panel-tools">
        <select class="select-input" data-role="series-select" aria-label="Select indicator for ${paneLabel}">
          ${optionsHtml}
        </select>
        <button class="btn btn-sm" data-action="png" type="button">PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">CSV</button>
      </div>
    </div>
    <div class="scale-bar">
      <label>Y Min <input class="scale-input" data-role="ymin" type="number" step="any" placeholder="Auto" value="${escapeHtml(cfg.yMin)}" /></label>
      <label>Y Max <input class="scale-input" data-role="ymax" type="number" step="any" placeholder="Auto" value="${escapeHtml(cfg.yMax)}" /></label>
      <label>Step <input class="scale-input" data-role="ystep" type="number" step="any" placeholder="Auto" value="${escapeHtml(cfg.yStep)}" /></label>
      <button class="btn btn-sm" data-action="reset-scale" type="button">Reset Scale</button>
    </div>
    <div class="chart-host"></div>
  `;

  const parseOpt = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v));
  const svg = renderTimeSeriesChart(pane.querySelector('.chart-host'), {
    seriesList: [series],
    type: cfg.key === 'employment_change' ? 'bar' : 'line',
    unit: series.unit,
    scale: {
      yMin: parseOpt(cfg.yMin),
      yMax: parseOpt(cfg.yMax),
      yStep: parseOpt(cfg.yStep),
    },
    height: 230,
    ariaLabel: `${paneLabel}: ${series.name}`,
  });

  pane.querySelector('[data-role="series-select"]').addEventListener('change', (e) => {
    state[slot] = { key: e.target.value, yMin: '', yMax: '', yStep: '' };
    renderComparePane(paneId, slot);
  });

  const bindScale = (role, prop) => {
    pane.querySelector(`[data-role="${role}"]`).addEventListener('change', (e) => {
      state[slot][prop] = e.target.value;
      renderComparePane(paneId, slot);
    });
  };
  bindScale('ymin', 'yMin');
  bindScale('ymax', 'yMax');
  bindScale('ystep', 'yStep');

  pane.querySelector('[data-action="reset-scale"]').addEventListener('click', () => {
    state[slot].yMin = '';
    state[slot].yMax = '';
    state[slot].yStep = '';
    renderComparePane(paneId, slot);
  });

  pane.querySelector('[data-action="png"]').addEventListener('click', () => {
    exportSvgToPng(svg, {
      filename: `macropulse-north-compare-${cfg.key}.png`,
      title: `${paneLabel} — ${series.name}`,
      subtitle: `Unit: ${series.unit}`,
      source: series.source,
      isDark: document.documentElement.dataset.theme === 'dark',
    });
    showToast(`Downloaded ${paneLabel} PNG.`);
  });

  pane.querySelector('[data-action="csv"]').addEventListener('click', () => {
    downloadCsv(
      `macropulse-north-${cfg.key}.csv`,
      ['Date', `${series.name} (${series.unit})`],
      series.points.map((p) => [p.date, p.value])
    );
    showToast(`Downloaded ${paneLabel} CSV.`);
  });
}

/* ---------- Taylor Rule Simulator ---------- */
function initTaylorRule() {
  const pairs = [
    ['tr-neutral', 'tr-neutral-num', 1.0],
    ['tr-inflation', 'tr-inflation-num', 1.9],
    ['tr-gap', 'tr-gap-num', -0.9],
  ];

  const update = () => {
    const rStar = Number(document.getElementById('tr-neutral').value);
    const pi = Number(document.getElementById('tr-inflation').value);
    const gap = Number(document.getElementById('tr-gap').value);
    const implied = rStar + pi + 0.5 * (pi - 2.0) + 0.5 * gap;
    const current = parseFloat(state.data?.kpis?.policy_rate?.value || '2.75');
    const diffBp = Math.round((implied - current) * 100);

    document.getElementById('tr-output').textContent = `${implied.toFixed(2)}%`;
    document.getElementById('tr-diff').textContent = `vs. current BoC target (${current.toFixed(2)}%): ${
      diffBp >= 0 ? '+' : ''
    }${diffBp} bp`;
  };

  for (const [rangeId, numId] of pairs) {
    const range = document.getElementById(rangeId);
    const num = document.getElementById(numId);
    range.addEventListener('input', () => {
      num.value = range.value;
      update();
    });
    num.addEventListener('input', () => {
      if (num.value !== '') {
        range.value = num.value;
        update();
      }
    });
  }

  document.getElementById('btn-reset-taylor')?.addEventListener('click', () => {
    for (const [rangeId, numId, def] of pairs) {
      document.getElementById(rangeId).value = String(def);
      document.getElementById(numId).value = String(def);
    }
    update();
  });

  update();
}

/* ---------- Navigation & View Mode ---------- */
function setViewMode(mode) {
  state.viewMode = mode;
  document.getElementById('mode-full')?.classList.toggle('active', mode === 'full');
  document.getElementById('mode-glance')?.classList.toggle('active', mode === 'glance');
  document.getElementById('detailed-sections')?.classList.toggle('hidden-section', mode === 'glance');
}

function navigateToSection(section, focusId = null) {
  state.activeSection = section;

  document.querySelectorAll('.nav-bar > .nav-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.section === section);
  });
  document.querySelectorAll('.nav-dropdown').forEach((dd) => {
    dd.querySelector(':scope > .nav-pill')?.classList.toggle('active', dd.dataset.dropdown === section);
  });

  const groups = document.querySelectorAll('[data-group]');
  groups.forEach((el) => {
    if (section === 'all') {
      el.classList.remove('hidden-section');
    } else {
      el.classList.toggle('hidden-section', el.dataset.group !== section);
    }
  });

  if (focusId) {
    const target = document.getElementById(focusId);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else if (section !== 'all') {
    document.getElementById(`sec-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/* ---------- Command Palette Search (⌘K / /) ---------- */
function buildSearchIndex() {
  const items = [];
  for (const kpi of Object.values(state.data.kpis)) {
    items.push({
      title: kpi.label,
      subtitle: `${kpi.value} ${kpi.unit} · ${kpi.source}`,
      category: kpi.section.toUpperCase(),
      action: () => {
        setViewMode('full');
        navigateToSection(kpi.section, `card-${kpi.seriesKey}`);
      },
    });
  }
  for (const p of state.data.tables.provinces) {
    items.push({
      title: `${p.region} — Provincial Macro`,
      subtitle: `Unemp ${p.unemployment} · CPI ${p.cpiYoy} · Starts ${p.startsSaar}`,
      category: 'PROVINCE',
      action: () => {
        setViewMode('full');
        navigateToSection('housing', 'table-provinces');
      },
    });
  }
  for (const r of state.data.releaseCalendar) {
    items.push({
      title: r.release,
      subtitle: `${r.date} · ${r.agency} (${r.impact} impact)`,
      category: 'CALENDAR',
      action: () => {
        setViewMode('full');
        navigateToSection('tools', 'table-calendar');
      },
    });
  }
  items.push(
    {
      title: 'Side-by-Side Indicator Compare',
      subtitle: 'Compare any two Canadian macro series with custom Y-axis scaling',
      category: 'TOOL',
      action: () => {
        setViewMode('full');
        navigateToSection('tools', 'compare-grid');
      },
    },
    {
      title: 'Bank of Canada Taylor Rule Simulator',
      subtitle: 'Model implied overnight rate from r*, core inflation, and output gap',
      category: 'TOOL',
      action: () => {
        setViewMode('full');
        navigateToSection('tools', 'taylor-heading');
      },
    }
  );
  state.searchIndex = items;
}

function initCommandPalette() {
  const modal = document.getElementById('cmd-modal');
  const input = document.getElementById('cmd-input');
  const resultsEl = document.getElementById('cmd-results');

  let filtered = [];

  const renderResults = (q = '') => {
    const needle = q.trim().toLowerCase();
    filtered = needle
      ? state.searchIndex.filter(
          (it) =>
            it.title.toLowerCase().includes(needle) ||
            it.subtitle.toLowerCase().includes(needle) ||
            it.category.toLowerCase().includes(needle)
        )
      : state.searchIndex.slice(0, 10);

    state.cmdSelectedIdx = 0;
    resultsEl.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cmd-item-sub';
      empty.style.padding = '16px';
      empty.textContent = 'No matching Canadian indicators or releases.';
      resultsEl.append(empty);
      return;
    }

    filtered.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-item${idx === 0 ? ' selected' : ''}`;
      btn.setAttribute('role', 'option');
      btn.innerHTML = `
        <div>
          <div><strong>${escapeHtml(item.title)}</strong></div>
          <div class="cmd-item-sub">${escapeHtml(item.subtitle)}</div>
        </div>
        <span class="kbd">${escapeHtml(item.category)}</span>
      `;
      btn.addEventListener('click', () => {
        close();
        item.action();
      });
      resultsEl.append(btn);
    });
  };

  const open = () => {
    closeAllDropdowns();
    modal.hidden = false;
    input.value = '';
    renderResults('');
    setTimeout(() => input.focus(), 10);
  };

  const close = () => {
    modal.hidden = true;
  };

  document.getElementById('btn-open-cmd')?.addEventListener('click', open);
  document.getElementById('btn-close-cmd')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  input.addEventListener('input', () => renderResults(input.value));
  input.addEventListener('keydown', (e) => {
    const nodes = resultsEl.querySelectorAll('.cmd-item');
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.cmdSelectedIdx = Math.min(filtered.length - 1, state.cmdSelectedIdx + 1);
      nodes.forEach((n, i) => n.classList.toggle('selected', i === state.cmdSelectedIdx));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      state.cmdSelectedIdx = Math.max(0, state.cmdSelectedIdx - 1);
      nodes.forEach((n, i) => n.classList.toggle('selected', i === state.cmdSelectedIdx));
    } else if (e.key === 'Enter' && filtered[state.cmdSelectedIdx]) {
      e.preventDefault();
      const chosen = filtered[state.cmdSelectedIdx];
      close();
      chosen.action();
    } else if (e.key === 'Escape') {
      close();
    }
  });

  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      modal.hidden ? open() : close();
    } else if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && modal.hidden) {
      e.preventDefault();
      open();
    } else if (e.key === 'Escape' && !modal.hidden) {
      close();
    }
  });
}

function wireTableExports() {
  document.getElementById('btn-csv-gdp')?.addEventListener('click', () => {
    downloadCsv(
      'macropulse-north-gdp-components.csv',
      ['Component', 'Q3 Annualized', '4-Quarter', 'Driver'],
      state.data.tables.gdpComponents.map((r) => [r.component, r.latestQ, r.fourQ, r.note])
    );
    showToast('Downloaded GDP Components CSV.');
  });
  document.getElementById('btn-csv-cpi')?.addEventListener('click', () => {
    downloadCsv(
      'macropulse-north-cpi-breakdown.csv',
      ['Category', '12-Mo YoY', '1-Mo', '3-Mo Annualized'],
      state.data.tables.cpiBreakdown.map((r) => [r.category, r.yoy, r.mom, r.threeMoAnn])
    );
    showToast('Downloaded CPI Breakdown CSV.');
  });
  document.getElementById('btn-csv-prov')?.addEventListener('click', () => {
    downloadCsv(
      'macropulse-north-provinces.csv',
      ['Region', 'Unemployment', 'CPI YoY', 'Housing Starts SAAR', 'Momentum'],
      state.data.tables.provinces.map((r) => [r.region, r.unemployment, r.cpiYoy, r.startsSaar, r.trend])
    );
    showToast('Downloaded Provincial Macro CSV.');
  });
}

function renderAll() {
  const asOfEl = document.getElementById('topbar-asof');
  if (asOfEl && state.data?.meta?.asOfLabel) {
    asOfEl.textContent = `Canadian Macro · As of ${state.data.meta.asOfLabel}`;
  }
  updateDropdownStats();
  renderKPIs();
  renderFourQuestions();
  renderSingleChartCard('card-real_gdp', 'real_gdp', { type: 'bar' });
  renderSingleChartCard('card-unemployment_rate', 'unemployment_rate');
  renderSingleChartCard('card-employment_change', 'employment_change', { type: 'bar' });
  renderSingleChartCard('card-wage_growth', 'wage_growth');
  renderInflationMultiCard();
  renderSingleChartCard('card-policy_rate', 'policy_rate');
  renderYieldCurveCard();
  renderSingleChartCard('card-goc_10y', 'goc_10y');
  renderSingleChartCard('card-usdcad', 'usdcad');
  renderSingleChartCard('card-housing_starts', 'housing_starts');
  renderTables();
  renderComparePane('compare-pane-a', 'compareA');
  renderComparePane('compare-pane-b', 'compareB');
}

async function boot() {
  initTheme();
  initLiquidGlassSheen();
  initHeaderDropdowns();
  initGridTrail('bg-grid-trail');

  try {
    await loadSnapshot();
    renderAll();
    buildSearchIndex();
    initCommandPalette();
    initTaylorRule();
    wireTableExports();
  } catch (err) {
    showToast('Error loading Canadian macro data.');
    console.error(err);
  }

  document.querySelector('.nav-bar > .nav-pill[data-section="all"]')?.addEventListener('click', () => {
    closeAllDropdowns();
    setViewMode('full');
    navigateToSection('all');
  });

  document.getElementById('brand-home')?.addEventListener('click', (e) => {
    e.preventDefault();
    closeAllDropdowns();
    setViewMode('full');
    navigateToSection('all');
  });

  document.getElementById('mode-full')?.addEventListener('click', () => setViewMode('full'));
  document.getElementById('mode-glance')?.addEventListener('click', () => {
    navigateToSection('all');
    setViewMode('glance');
  });

  document.getElementById('btn-jump-compare')?.addEventListener('click', () => {
    setViewMode('full');
    navigateToSection('tools', 'compare-grid');
  });

  document.getElementById('btn-live-sync')?.addEventListener('click', syncLiveBoC);
}

boot();
