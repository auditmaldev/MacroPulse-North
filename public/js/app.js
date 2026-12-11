import { escapeHtml, sanitizeTone, sanitizeColor, sanitizeExternalUrl, downloadCsv, exportSvgToPng, showToast } from './utils.js';
import { renderSparkline, renderTimeSeriesChart, renderYieldCurveChart, renderDualAxisChart } from './charts.js';
import { initGridTrail } from './gridTrail.js';
import { renderCanadaMap } from './canadaMap.js';

const BOC_VALET = 'https://www.bankofcanada.ca/valet/observations';
const WATCHLIST_STORAGE_KEY = 'macropulse-watchlist-v1';
const DEFAULT_WATCHLIST = ['cpi_headline', 'real_gdp', 'unemployment_rate', 'policy_rate', 'goc_10y', 'usdcad'];

function loadSavedWatchlist() {
  try {
    const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return [...DEFAULT_WATCHLIST];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length >= 2 && parsed.length <= 8) {
      return parsed.filter((k) => typeof k === 'string');
    }
  } catch (_) {
    // Fallback to default
  }
  return [...DEFAULT_WATCHLIST];
}

function saveWatchlist(keys) {
  try {
    localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(keys));
  } catch (_) {
    // Ignore storage quota errors
  }
}

const state = {
  data: null,
  activeSection: 'all',
  spotlightKey: 'cpi_multi',
  spotlightRange: 'MAX',
  showPivots: false,
  mapMetric: 'cpiYoy',
  newsreelFilter: 'All',
  newsreelPaused: false,
  expandedTile: null,
  cardRanges: {},
  spotlightSvg: null,
  compareMode: 'side',
  compareA: { key: 'cpi_headline', range: 'MAX', yMin: '', yMax: '', yStep: '' },
  compareB: { key: 'policy_rate', range: 'MAX', yMin: '', yMax: '', yStep: '' },
  compareSyncRange: true,
  watchlistKeys: loadSavedWatchlist(),
  searchIndex: [],
  cmdSelectedIdx: 0,
  revealObserver: null,
  suppressHashSync: false,
};

const VALID_SECTIONS = new Set(['all', 'gdp', 'labour', 'inflation', 'markets', 'housing', 'tools']);
const VALID_RANGES = new Set(['6M', '1Y', '2Y', '3Y', '5Y', '10Y', 'MAX']);
const RANGE_OPTIONS = ['1Y', '3Y', '5Y', '10Y', 'MAX'];
const VALID_MAP_METRICS = new Set(['cpiYoy', 'unemployment', 'startsSaar']);

function syncHashFromState() {
  if (state.suppressHashSync) return;
  const params = new URLSearchParams();
  if (state.activeSection && state.activeSection !== 'all') params.set('sec', state.activeSection);
  if (state.spotlightKey && state.spotlightKey !== 'cpi_multi') params.set('spot', state.spotlightKey);
  if (state.spotlightRange && state.spotlightRange !== 'MAX') params.set('range', state.spotlightRange);
  if (state.mapMetric && state.mapMetric !== 'cpiYoy') params.set('map', state.mapMetric);
  if (state.activeSection === 'tools') {
    params.set('a', state.compareA.key);
    params.set('b', state.compareB.key);
  }
  const qs = params.toString();
  const nextHash = qs ? `#${qs}` : '';
  if (window.location.hash !== nextHash) {
    history.replaceState(null, '', nextHash || window.location.pathname + window.location.search);
  }
}

function hasOwnSeries(key) {
  return Boolean(key && state.data?.series && Object.prototype.hasOwnProperty.call(state.data.series, key));
}

function applyStateFromHash() {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw || !raw.includes('=')) return;
  const params = new URLSearchParams(raw);
  const sec = params.get('sec');
  if (sec && VALID_SECTIONS.has(sec)) state.activeSection = sec;

  const spot = params.get('spot');
  if (spot && (spot === 'cpi_multi' || spot === 'yield_curve' || hasOwnSeries(spot))) {
    state.spotlightKey = spot;
  }

  const range = params.get('range');
  if (range && VALID_RANGES.has(range)) state.spotlightRange = range;

  const map = params.get('map');
  if (map && VALID_MAP_METRICS.has(map)) state.mapMetric = map;

  const a = params.get('a');
  if (hasOwnSeries(a)) state.compareA.key = a;
  const b = params.get('b');
  if (hasOwnSeries(b)) state.compareB.key = b;
}

async function copyShareableLink() {
  syncHashFromState();
  const url = window.location.href;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      showToast('Copied shareable view link to clipboard.');
      return;
    }
  } catch (_) {
    // Fallback below
  }
  showToast(`Share URL ready: ${window.location.hash || '#desk'}`);
}

const TONE_SPARK_COLORS = {
  pos: '#22c55e',
  warn: '#f59e0b',
  neg: '#ef4444',
  neutral: '#38bdf8',
};

const ICON_PATHS = {
  gdp: '<path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/>',
  labour: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
  inflation: '<path d="M12 2c.5 4-3 6-3 10a5 5 0 0 0 10 0c0-3-2-5-3-7-1 2-2 2-2 2s1-3-2-5z"/>',
  markets: '<path d="M3 10h18M5 10v8M12 10v8M19 10v8M2 18h20M12 2l10 5H2l10-5z"/>',
  housing: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>',
  tools: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/>',
  fx: '<line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  curve: '<path d="M3 3v18h18"/><path d="M7 15c3-5 6-7 12-8"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  expand: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
  collapse: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  prev: '<polyline points="15 18 9 12 15 6"/>',
  next: '<polyline points="9 18 15 12 9 6"/>',
};

const SECTION_META = {
  gdp: { title: 'GDP, Nowcasts & Activity', sub: 'Quarterly Statistics Canada GDP, institutional Q4 nowcasts, retail sales, and Mfg. PMI', icon: 'gdp' },
  labour: { title: 'Labour Market & Wages', sub: 'Monthly Labour Force Survey unemployment, job creation, wages, and SEPH vacancies', icon: 'labour' },
  inflation: { title: 'Inflation & Bank of Canada Core', sub: 'Headline CPI alongside BoC CPI-trim, CPI-median, and the 1%–3% target range', icon: 'inflation' },
  markets: { title: 'Bank of Canada, Yields & FX', sub: 'Policy overnight target, GoC yield curve, 10Y breakeven inflation, USD/CAD, and OIS path', icon: 'markets' },
  housing: { title: 'Housing Starts & Provincial Snapshot', sub: 'CMHC national SAAR housing starts and regional provincial comparison', icon: 'housing' },
  tools: { title: 'Compare, Taylor Rule & Calendar', sub: 'Side-by-side custom Y-axis charts, policy rate model, G7 table, and release dates', icon: 'tools' },
};

function icon(name) {
  const path = ICON_PATHS[name] || ICON_PATHS.gdp;
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
}

/* ---------- Scroll Reveal Observer ---------- */
function initScrollReveal() {
  if (state.revealObserver) state.revealObserver.disconnect();
  const nodes = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    nodes.forEach((el) => el.classList.add('in-view'));
    return;
  }

  state.revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          state.revealObserver.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
  );

  nodes.forEach((el) => {
    if (!el.classList.contains('in-view')) state.revealObserver.observe(el);
  });
}

/* ---------- Theme (Segmented Light / Dark Toggle) ---------- */
function initTheme() {
  const saved = localStorage.getItem('macropulse-theme');
  const theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
  applyTheme(theme);

  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.themeSet;
      if (next !== 'light' && next !== 'dark') return;
      applyTheme(next);
      localStorage.setItem('macropulse-theme', next);
    });
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    const active = btn.dataset.themeSet === theme;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

/* ---------- Header Dropdown Tabs ---------- */
function closeAllDropdowns() {
  document.querySelectorAll('.nav-dropdown.open').forEach((dd) => {
    dd.classList.remove('open');
    dd.querySelector(':scope > .nav-tab')?.setAttribute('aria-expanded', 'false');
  });
}

function initHeaderDropdowns() {
  const dropdowns = document.querySelectorAll('.nav-dropdown');

  dropdowns.forEach((dd) => {
    const trigger = dd.querySelector(':scope > .nav-tab');
    let closeTimer = null;

    const open = () => {
      clearTimeout(closeTimer);
      dropdowns.forEach((other) => {
        if (other !== dd) {
          other.classList.remove('open');
          other.querySelector(':scope > .nav-tab')?.setAttribute('aria-expanded', 'false');
        }
      });
      dd.classList.add('open');
      trigger?.setAttribute('aria-expanded', 'true');
    };

    const scheduleClose = () => {
      closeTimer = setTimeout(() => {
        dd.classList.remove('open');
        trigger?.setAttribute('aria-expanded', 'false');
      }, 160);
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

/* ---------- Smooth Marquee Ticker ---------- */
function renderTicker() {
  const track = document.getElementById('ticker-track');
  if (!track || !state.data) return;
  const k = state.data.kpis;
  const items = [
    { lbl: 'BOC RATE', val: k.policy_rate.value, delta: k.policy_rate.delta, tone: k.policy_rate.tone },
    { lbl: 'REAL GDP', val: k.real_gdp.value, delta: k.real_gdp.delta, tone: k.real_gdp.tone },
    { lbl: 'CPI', val: k.cpi_headline.value, delta: `TRIM ${k.cpi_trim.value}`, tone: k.cpi_headline.tone },
    { lbl: 'UNEMP', val: k.unemployment_rate.value, delta: k.employment_change.value, tone: 'pos' },
    { lbl: 'GOC 10Y', val: k.goc_10y.value, delta: k.spread_10y2y.value, tone: 'neutral' },
    { lbl: 'USD/CAD', val: k.usdcad.value, delta: k.usdcad.delta, tone: k.usdcad.tone },
    { lbl: 'PMI', val: k.canada_pmi?.value || '51.4', delta: k.canada_pmi?.delta || '+0.8', tone: 'pos' },
    { lbl: 'STARTS', val: k.housing_starts.value, delta: k.housing_starts.delta, tone: 'neutral' },
  ];

  const singleHtml = items
    .map(
      (it) => `
      <span class="ticker-item">
        <span class="ticker-lbl">${escapeHtml(it.lbl)}</span>
        <span class="ticker-val">${escapeHtml(it.val)}</span>
        <span class="t-${sanitizeTone(it.tone)}">${escapeHtml(it.delta)}</span>
      </span>`
    )
    .join('');

  const nextRel = state.data.releaseCalendar?.[0];
  const nextHtml = nextRel
    ? `<span class="ticker-item"><span class="ticker-lbl">NEXT</span><span class="ticker-val">${escapeHtml(nextRel.release)} (${escapeHtml(nextRel.date)})</span></span>`
    : '';

  const group = `${singleHtml}${nextHtml}`;
  track.innerHTML = group + group;
}

/* ---------- Command Desk: Spotlight Chart + Watchlist Ledger ---------- */
function parsePointMonths(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const qm = /^(\d{4})-Q([1-4])$/.exec(dateStr);
  if (qm) return Number(qm[1]) * 12 + (Number(qm[2]) - 1) * 3;
  const ym = /^(\d{4})-(\d{2})/.exec(dateStr);
  if (ym) return Number(ym[1]) * 12 + (Number(ym[2]) - 1);
  return null;
}

function sliceSeriesByRange(points, range) {
  if (!Array.isArray(points) || !points.length || range === 'MAX') return points || [];
  const monthMap = { '6M': 6, '1Y': 12, '2Y': 24, '3Y': 36, '5Y': 60, '10Y': 120 };
  const months = monthMap[range];
  if (!months) return points;
  const latestM = parsePointMonths(points[points.length - 1].date);
  if (latestM === null) return points;
  const cutoff = latestM - months;
  const filtered = points.filter((p) => {
    const pm = parsePointMonths(p.date);
    return pm === null || pm >= cutoff;
  });
  return filtered.length >= 3 ? filtered : points.slice(-Math.min(4, points.length));
}

function renderSpotlightStats(stats) {
  const bar = document.getElementById('spot-stats-bar');
  if (!bar) return;
  bar.innerHTML = stats
    .map(
      (s) => `
      <div class="spot-stat-cell">
        <span class="spot-stat-lbl">${escapeHtml(s.label)}</span>
        <span class="spot-stat-val">${escapeHtml(s.value)}</span>
        <span class="spot-stat-sub">${escapeHtml(s.sub || '')}</span>
      </div>`
    )
    .join('');
}

function buildSeriesStats(series, range) {
  const pts = sliceSeriesByRange(series.points, range);
  if (!pts.length) return [];
  let hi = pts[0];
  let lo = pts[0];
  let sum = 0;
  for (const p of pts) {
    if (p.value > hi.value) hi = p;
    if (p.value < lo.value) lo = p;
    sum += p.value;
  }
  const avg = sum / pts.length;
  const last = pts[pts.length - 1];
  const prev = pts.length > 1 ? pts[pts.length - 2] : last;
  const diff = last.value - prev.value;
  const dec = series.unit === 'CAD/USD' ? 4 : Math.abs(last.value) >= 100 ? 1 : 2;
  const fmt = (v) => (series.unit === '%' ? `${v.toFixed(dec)}%` : v.toFixed(dec));
  const sign = diff >= 0 ? '+' : '';
  return [
    { label: `${range} High`, value: fmt(hi.value), sub: hi.date },
    { label: `${range} Low`, value: fmt(lo.value), sub: lo.date },
    { label: `${range} Avg`, value: fmt(avg), sub: `${pts.length} obs` },
    { label: 'Prior Step Δ', value: `${sign}${diff.toFixed(dec)}`, sub: `vs ${prev.date}` },
  ];
}

function renderSpotlight(key = state.spotlightKey) {
  state.spotlightKey = key;
  const host = document.getElementById('spot-chart-host');
  const legendEl = document.getElementById('spot-legend');
  if (!host || !state.data) return;

  document.querySelectorAll('.spot-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.spot === key);
  });
  document.querySelectorAll('.ledger-row').forEach((row) => {
    row.classList.toggle('active', row.dataset.spot === key);
  });
  const rangeGroup = document.getElementById('spot-range-group');
  if (rangeGroup) rangeGroup.hidden = key === 'yield_curve';
  const pivotBtn = document.getElementById('spot-pivots');
  if (pivotBtn) {
    pivotBtn.hidden = key === 'yield_curve';
    pivotBtn.classList.toggle('btn-primary', state.showPivots);
    pivotBtn.setAttribute('aria-pressed', String(state.showPivots));
  }
  document.querySelectorAll('[data-spot-range]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.spotRange === state.spotlightRange);
  });

  const k = state.data.kpis;
  const setTxt = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const setDelta = (text, tone) => {
    const el = document.getElementById('spot-delta');
    if (!el) return;
    el.textContent = text;
    el.className = `pill tone-${sanitizeTone(tone)}`;
  };

  legendEl.innerHTML = '';

  if (key === 'cpi_multi') {
    const sList = [state.data.series.cpi_headline, state.data.series.cpi_trim, state.data.series.cpi_median];
    setTxt('spot-kicker', 'STATISTICS CANADA · BANK OF CANADA CORE');
    setTxt('spot-title', 'Headline CPI vs. Bank of Canada Core Measures');
    setTxt('spot-big-val', k.cpi_headline.value);
    setTxt('spot-unit', `YoY · CPI-trim ${k.cpi_trim.value} · CPI-median ${k.cpi_median.value}`);
    setDelta(k.cpi_headline.delta, k.cpi_headline.tone);
    legendEl.innerHTML = sList
      .map(
        (s) =>
          `<span class="legend-item"><span class="legend-swatch" style="background:${sanitizeColor(s.color)}"></span>${escapeHtml(s.name)}</span>`
      )
      .join('');
    state.spotlightSvg = renderTimeSeriesChart(host, {
      seriesList: sList,
      type: 'line',
      unit: '%',
      range: state.spotlightRange,
      showPivots: state.showPivots,
      targetLine: { value: 2.0, label: 'BoC 2.0% Target' },
      targetBand: { min: 1.0, max: 3.0 },
      height: 270,
      ariaLabel: 'Canada Headline CPI vs BoC Core Inflation',
    });
    renderSpotlightStats(buildSeriesStats(state.data.series.cpi_headline, state.spotlightRange));
    syncHashFromState();
    return;
  }

  if (key === 'yield_curve') {
    const yc = state.data.yieldCurve;
    setTxt('spot-kicker', 'BANK OF CANADA VALET · BENCHMARK CURVE');
    setTxt('spot-title', 'Government of Canada Yield Curve (3M–30Y)');
    setTxt('spot-big-val', k.goc_10y.value);
    setTxt('spot-unit', `10Y Benchmark · 10Y–2Y Slope ${k.spread_10y2y.value}`);
    setDelta(k.goc_10y.delta, 'neutral');
    legendEl.innerHTML = `
      <span class="legend-item"><span class="legend-swatch" style="background:#ef4444"></span>Latest</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#38bdf8"></span>1 Month Ago</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#94a3b8"></span>End of 2025</span>`;
    state.spotlightSvg = renderYieldCurveChart(host, yc);
    const idx = (t) => yc.tenors.indexOf(t);
    const fmtY = (t) => (idx(t) >= 0 ? `${Number(yc.latest[idx(t)]).toFixed(2)}%` : '—');
    renderSpotlightStats([
      { label: '3M T-Bill', value: fmtY('3M'), sub: 'Front end' },
      { label: '2Y Benchmark', value: fmtY('2Y'), sub: 'Policy sensitive' },
      { label: '5Y Benchmark', value: fmtY('5Y'), sub: 'Mortgage anchor' },
      { label: '30Y Long Bond', value: fmtY('30Y'), sub: `10Y–2Y ${k.spread_10y2y.value}` },
    ]);
    syncHashFromState();
    return;
  }

  const series = state.data.series[key];
  const kpi = k[key];
  if (!series) return;
  const latest = series.points[series.points.length - 1];
  setTxt('spot-kicker', series.source.toUpperCase());
  setTxt('spot-title', series.name);
  setTxt('spot-big-val', kpi ? kpi.value : `${latest.value}`);
  setTxt('spot-unit', `${series.unit} · As of ${kpi ? kpi.asOf : latest.date}`);
  setDelta(kpi ? kpi.delta : series.frequency, kpi ? kpi.tone : 'neutral');

  state.spotlightSvg = renderTimeSeriesChart(host, {
    seriesList: [series],
    type: key === 'real_gdp' || key === 'employment_change' || key === 'retail_sales' ? 'bar' : 'line',
    unit: series.unit,
    range: state.spotlightRange,
    showPivots: state.showPivots,
    targetLine: key === 'canada_pmi' ? { value: 50, label: '50 Expansion Line' } : null,
    height: 270,
    ariaLabel: series.name,
  });
  renderSpotlightStats(buildSeriesStats(series, state.spotlightRange));
  syncHashFromState();
}

function renderPulseAndLedger() {
  const metersHost = document.getElementById('pulse-meters');
  const vc = state.data.vitalsComposite;
  if (metersHost && vc) {
    const buildBar = (label, z, text, color) => {
      const clamped = Math.max(-2, Math.min(2, z));
      const pct = Math.abs(clamped / 2) * 50;
      const left = clamped >= 0 ? 50 : 50 - pct;
      return `
        <div class="meter-row">
          <div class="meter-top">
            <span><strong>${escapeHtml(label)}</strong> · ${escapeHtml(text)}</span>
            <span class="meter-val">${z >= 0 ? '+' : ''}${z.toFixed(1)} σ</span>
          </div>
          <div class="meter-track">
            <div class="meter-fill" style="left:${left}%;width:${Math.max(2, pct)}%;background:${color};"></div>
            <div class="meter-mid"></div>
          </div>
        </div>`;
    };
    metersHost.innerHTML =
      buildBar('Activity', vc.activityZ, vc.activityLabel, '#38bdf8') +
      buildBar('Inflation', vc.inflationZ, vc.inflationLabel, '#f59e0b');
  }

  const ledgerHost = document.getElementById('ledger-list');
  if (!ledgerHost) return;
  const validKeys = state.watchlistKeys.filter((k) => state.data.kpis[k]);
  const activeKeys = validKeys.length >= 2 ? validKeys : DEFAULT_WATCHLIST;

  const mapSpotKey = (k) => (k === 'cpi_headline' ? 'cpi_multi' : k === 'goc_10y' ? 'yield_curve' : state.data.kpis[k]?.seriesKey || k);
  const mapSub = (k, kpi) => {
    if (k === 'cpi_headline') return `Core Trim ${state.data.kpis.cpi_trim.value}`;
    if (k === 'unemployment_rate') return `Jobs ${state.data.kpis.employment_change.value}`;
    if (k === 'goc_10y') return `Slope ${state.data.kpis.spread_10y2y.value}`;
    return kpi.asOf;
  };

  ledgerHost.innerHTML = '';
  for (const k of activeKeys) {
    const kpi = state.data.kpis[k];
    if (!kpi) continue;
    const spotKey = mapSpotKey(k);
    const icoName = k === 'usdcad' ? 'fx' : k === 'goc_10y' ? 'curve' : kpi.section;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `ledger-row${spotKey === state.spotlightKey ? ' active' : ''}`;
    row.dataset.spot = spotKey;
    const tone = sanitizeTone(kpi.tone);
    row.innerHTML = `
      <span>
        <span class="ledger-name">${icon(icoName)} ${escapeHtml(kpi.label)}</span>
        <span class="ledger-sub">${escapeHtml(mapSub(k, kpi))}</span>
      </span>
      <span class="ledger-val">${escapeHtml(kpi.value)}</span>
      <span class="pill tone-${tone}">${escapeHtml(kpi.delta)}</span>
    `;
    row.addEventListener('click', () => renderSpotlight(spotKey));
    ledgerHost.append(row);
  }
}

function renderWatchlistEditor() {
  const editor = document.getElementById('watchlist-editor');
  if (!editor || !state.data) return;
  const entries = Object.entries(state.data.kpis);
  editor.innerHTML = `
    <div class="wl-head">
      <span>PIN 2–8 INDICATORS (${state.watchlistKeys.length}/8)</span>
      <button class="btn btn-sm" id="btn-reset-watchlist" type="button">Reset</button>
    </div>
    <div class="wl-grid">
      ${entries
        .map(([k, kpi]) => {
          const checked = state.watchlistKeys.includes(k);
          return `<label class="wl-opt"><input type="checkbox" value="${escapeHtml(k)}"${checked ? ' checked' : ''} /><span>${escapeHtml(kpi.label)}</span></label>`;
        })
        .join('')}
    </div>
  `;

  editor.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const k = cb.value;
      if (cb.checked) {
        if (state.watchlistKeys.length >= 8) {
          cb.checked = false;
          showToast('Watchlist is capped at 8 indicators.');
          return;
        }
        if (!state.watchlistKeys.includes(k)) state.watchlistKeys = [...state.watchlistKeys, k];
      } else {
        if (state.watchlistKeys.length <= 2) {
          cb.checked = true;
          showToast('Keep at least 2 indicators pinned.');
          return;
        }
        state.watchlistKeys = state.watchlistKeys.filter((item) => item !== k);
      }
      saveWatchlist(state.watchlistKeys);
      renderPulseAndLedger();
      renderWatchlistEditor();
    });
  });

  editor.querySelector('#btn-reset-watchlist')?.addEventListener('click', () => {
    state.watchlistKeys = [...DEFAULT_WATCHLIST];
    saveWatchlist(state.watchlistKeys);
    renderPulseAndLedger();
    renderWatchlistEditor();
    showToast('Restored default flagship watchlist.');
  });
}

function wireWatchlistCustomize() {
  const btn = document.getElementById('btn-customize-watchlist');
  const editor = document.getElementById('watchlist-editor');
  if (!btn || !editor || btn.dataset.bound === 'true') return;
  btn.dataset.bound = 'true';
  btn.addEventListener('click', () => {
    const nextOpen = editor.hidden;
    editor.hidden = !nextOpen;
    btn.setAttribute('aria-expanded', String(nextOpen));
    btn.classList.toggle('btn-primary', nextOpen);
    btn.textContent = nextOpen ? 'Done' : 'Customize';
    if (nextOpen) renderWatchlistEditor();
  });
}

/* ---------- Interactive Canada Provincial Map & Spotlight Tabs Auto-Scroll ---------- */
function renderProvincialRail() {
  const mapHost = document.getElementById('canada-map-box');
  if (!mapHost || !state.data?.tables?.provinces) return;
  renderCanadaMap(mapHost, {
    provinces: state.data.tables.provinces,
    kpis: state.data.kpis,
    initialMetric: state.mapMetric,
    onMetricChange: (metric) => {
      state.mapMetric = metric;
      syncHashFromState();
    },
    onOpenTable: () => navigateToSection('housing', 'table-provinces'),
  });
  const mapToolbar = mapHost.querySelector('.canada-map-toolbar');
  if (mapToolbar && !mapToolbar.querySelector('[data-embed-trigger]')) {
    const embBtn = document.createElement('button');
    embBtn.type = 'button';
    embBtn.className = 'btn btn-sm';
    embBtn.dataset.embedTrigger = 'map';
    embBtn.textContent = 'Embed';
    embBtn.addEventListener('click', () => openEmbedModal('map'));
    mapToolbar.appendChild(embBtn);
  }
  attachTileExpandButton(mapHost, mapToolbar, 'Provincial Macro Map');
}

/* ---------- Canadian Macroeconomic Newsreel Tile ---------- */
function renderNewsreel() {
  const host = document.getElementById('newsreel-box');
  const items = Array.isArray(state.data?.newsreel) ? state.data.newsreel : [];
  if (!host || !items.length) return;

  const categories = ['All', 'BoC', 'GDP', 'Labour', 'Inflation', 'Housing'];
  if (!categories.includes(state.newsreelFilter)) state.newsreelFilter = 'All';

  const filtered = state.newsreelFilter === 'All'
    ? items
    : items.filter((it) => it.category === state.newsreelFilter);

  const filterChips = categories
    .map((cat) => {
      const count = cat === 'All' ? items.length : items.filter((it) => it.category === cat).length;
      return `<button class="newsreel-chip${cat === state.newsreelFilter ? ' active' : ''}" data-news-cat="${escapeHtml(cat)}" type="button">${escapeHtml(cat)} <span class="newsreel-chip-ct">${count}</span></button>`;
    })
    .join('');

  const cardsHtml = filtered
    .map((it) => {
      const tone = sanitizeTone(it.tone);
      const safeUrl = sanitizeExternalUrl(it.url);
      const extLink = safeUrl
        ? `<a class="newsreel-ext-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">Official Release ${icon('external')}</a>`
        : '';
      return `
        <article class="newsreel-card" data-tone="${tone}">
          <div class="newsreel-head">
            <span class="newsreel-meta"><strong>${escapeHtml(it.source)}</strong> · ${escapeHtml(it.date)}</span>
            <span class="pill tone-${tone}">${escapeHtml(it.category)}</span>
          </div>
          <h3 class="newsreel-headline">${escapeHtml(it.headline)}</h3>
          <p class="newsreel-summary">${escapeHtml(it.summary)}</p>
          <div class="newsreel-actions">
            <button class="brief-link" data-news-section="${escapeHtml(it.section)}" type="button">Inspect ${escapeHtml(it.section.charAt(0).toUpperCase() + it.section.slice(1))} ${icon('arrow')}</button>
            ${extLink}
          </div>
        </article>`;
    })
    .join('');

  host.innerHTML = `
    <div class="newsreel-toolbar">
      <div class="newsreel-filters" role="tablist" aria-label="Filter Canadian macro newsreel">
        ${filterChips}
      </div>
      <div class="newsreel-controls">
        <button class="btn btn-sm" id="btn-newsreel-toggle" type="button" aria-pressed="${state.newsreelPaused ? 'true' : 'false'}" title="Pause or resume auto-scroll">
          ${state.newsreelPaused ? icon('play') : icon('pause')}
          <span>${state.newsreelPaused ? 'Resume' : 'Pause'}</span>
        </button>
        <button class="btn btn-sm" id="newsreel-prev" type="button" aria-label="Scroll newsreel left">${icon('prev')}</button>
        <button class="btn btn-sm" id="newsreel-next" type="button" aria-label="Scroll newsreel right">${icon('next')}</button>
      </div>
    </div>
    <div class="newsreel-rail${filtered.length <= 4 ? ' is-compact-grid' : ''}" id="newsreel-rail" tabindex="0" aria-label="Canadian macro headlines">${cardsHtml}</div>
  `;

  host.querySelectorAll('[data-news-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.newsreelFilter = btn.dataset.newsCat;
      renderNewsreel();
    });
  });

  host.querySelectorAll('[data-news-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigateToSection(btn.dataset.newsSection);
    });
  });

  const rail = host.querySelector('#newsreel-rail');
  const railCtrl = attachAutoScroll(rail, {
    speed: 24,
    mode: 'pingpong',
    isPaused: () => state.newsreelPaused || filtered.length <= 4 || host.classList.contains('tile-is-expanded'),
  });

  host.querySelector('#btn-newsreel-toggle')?.addEventListener('click', () => {
    state.newsreelPaused = !state.newsreelPaused;
    const toggleBtn = host.querySelector('#btn-newsreel-toggle');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(state.newsreelPaused));
      toggleBtn.innerHTML = `${state.newsreelPaused ? icon('play') : icon('pause')}<span>${state.newsreelPaused ? 'Resume' : 'Pause'}</span>`;
    }
  });

  host.querySelector('#newsreel-prev')?.addEventListener('click', () => {
    railCtrl?.pauseFor(2600);
    rail?.scrollBy({ left: -360, behavior: 'smooth' });
  });
  host.querySelector('#newsreel-next')?.addEventListener('click', () => {
    railCtrl?.pauseFor(2600);
    rail?.scrollBy({ left: 360, behavior: 'smooth' });
  });

  const newsControls = host.querySelector('.newsreel-controls');
  if (newsControls && !newsControls.querySelector('[data-embed-trigger]')) {
    const embBtn = document.createElement('button');
    embBtn.type = 'button';
    embBtn.className = 'btn btn-sm';
    embBtn.dataset.embedTrigger = 'newsreel';
    embBtn.textContent = 'Embed';
    embBtn.addEventListener('click', () => openEmbedModal('newsreel'));
    newsControls.appendChild(embBtn);
  }
  attachTileExpandButton(host, newsControls, 'Canadian Macro Newsreel');
}

function attachAutoScroll(el, { speed = 28, mode = 'loop', isPaused = null } = {}) {
  if (!el || el.dataset.autoScrollBound === 'true') return null;
  el.dataset.autoScrollBound = 'true';

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let hovered = false;
  let focused = false;
  let pointerDown = false;
  let pauseUntil = 0;
  let dir = 1;
  let acc = 0;
  let lastTs = 0;

  const pauseFor = (ms) => {
    pauseUntil = Math.max(pauseUntil, performance.now() + ms);
  };

  el.addEventListener('mouseenter', () => { hovered = true; });
  el.addEventListener('mouseleave', () => { hovered = false; });
  el.addEventListener('focusin', () => { focused = true; });
  el.addEventListener('focusout', () => { focused = false; });
  el.addEventListener('pointerdown', () => { pointerDown = true; });
  el.addEventListener('pointerup', () => { pointerDown = false; pauseFor(1400); });
  el.addEventListener('pointercancel', () => { pointerDown = false; });
  el.addEventListener('touchstart', () => { pointerDown = true; }, { passive: true });
  el.addEventListener('touchend', () => { pointerDown = false; pauseFor(1800); }, { passive: true });
  el.addEventListener('wheel', () => pauseFor(2400), { passive: true });

  const step = (ts) => {
    if (!el.isConnected) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    const active =
      !reduced.matches &&
      !document.hidden &&
      !hovered &&
      !focused &&
      !pointerDown &&
      !(isPaused && isPaused()) &&
      ts >= pauseUntil &&
      el.offsetParent !== null;

    if (active) {
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll > 2) {
        acc += speed * dt * dir;
        if (Math.abs(acc) >= 1) {
          const delta = Math.trunc(acc);
          acc -= delta;
          el.scrollLeft += delta;

          if (mode === 'loop') {
            const half = el.scrollWidth / 2;
            if (half > 0 && el.scrollLeft >= half) {
              el.scrollLeft -= half;
            }
          } else if (mode === 'pingpong') {
            if (dir > 0 && el.scrollLeft >= maxScroll - 1) {
              dir = -1;
              pauseFor(1100);
            } else if (dir < 0 && el.scrollLeft <= 1) {
              dir = 1;
              pauseFor(1100);
            }
          }
        }
      }
    }

    requestAnimationFrame(step);
  };

  requestAnimationFrame(step);
  return { pauseFor };
}

function wireRailControls() {
  const rail = document.getElementById('prov-rail');
  const railCtrl = attachAutoScroll(rail, { speed: 28, mode: 'loop' });
  attachAutoScroll(document.getElementById('spotlight-tabs'), { speed: 20, mode: 'pingpong' });

  if (!rail) return;
  document.getElementById('rail-prev')?.addEventListener('click', () => {
    railCtrl?.pauseFor(2200);
    rail.scrollBy({ left: -300, behavior: 'smooth' });
  });
  document.getElementById('rail-next')?.addEventListener('click', () => {
    railCtrl?.pauseFor(2200);
    rail.scrollBy({ left: 300, behavior: 'smooth' });
  });
}

/* ---------- EconVitals-Inspired Week in Review & GDP Nowcasts ---------- */
function renderWeekInReview() {
  const host = document.getElementById('surprise-grid');
  if (!host || !state.data?.weekInReview) return;
  host.innerHTML = '';

  for (const item of state.data.weekInReview) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'surprise-card reveal';
    const tone = sanitizeTone(item.tone);
    card.innerHTML = `
      <div class="surprise-top">
        <span class="surprise-title">${escapeHtml(item.release)}</span>
        <span class="surprise-date">${escapeHtml(item.date)}</span>
      </div>
      <div class="surprise-nums">
        <span><span class="surprise-actual">${escapeHtml(item.actual)}</span> <span class="surprise-est">vs ${escapeHtml(item.consensus)}</span></span>
        <span class="pill tone-${tone}">${escapeHtml(item.surprise)}</span>
      </div>
    `;
    card.addEventListener('click', () => navigateToSection(item.section));
    host.append(card);
  }
}

function renderTransmissionChannels() {
  const host = document.getElementById('transmission-grid');
  const items = Array.isArray(state.data?.transmissionChannels) ? state.data.transmissionChannels : [];
  if (!host || !items.length) return;
  host.innerHTML = '';
  for (const item of items) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'trans-card reveal';
    const tone = sanitizeTone(item.tone);
    card.innerHTML = `
      <div class="trans-top">
        <span class="trans-lbl">${escapeHtml(item.label)}</span>
        <span class="pill tone-${tone}">${escapeHtml(item.delta)}</span>
      </div>
      <div class="trans-mid">
        <span class="trans-val">${escapeHtml(item.value)}</span>
        <span class="trans-unit">${escapeHtml(item.unit)}</span>
      </div>
      <p class="trans-note">${escapeHtml(item.note)}</p>
    `;
    card.addEventListener('click', () => navigateToSection(item.section, item.target || null));
    host.append(card);
  }
}

function renderNowcasts() {
  const host = document.getElementById('nowcast-list');
  if (!host || !state.data?.gdpNowcasts) return;
  const maxEst = Math.max(2.5, ...state.data.gdpNowcasts.map((n) => n.estimate));
  host.innerHTML = state.data.gdpNowcasts
    .map((n) => {
      const pct = Math.max(8, Math.min(100, (n.estimate / maxEst) * 100));
      return `
        <div class="nowcast-row${n.highlight ? ' is-composite' : ''}">
          <div class="nowcast-top">
            <span class="nowcast-inst">${escapeHtml(n.institution)}<span class="nowcast-note">${escapeHtml(n.note)}</span></span>
            <span class="nowcast-val">${n.estimate.toFixed(1)}%</span>
          </div>
          <div class="nowcast-bar-track">
            <div class="nowcast-bar-fill" style="width:${pct.toFixed(1)}%"></div>
          </div>
        </div>`;
    })
    .join('');
}

/* ---------- Data Loading & Live BoC Sync ---------- */
async function loadSnapshot() {
  const res = await fetch('data/canadian_macro.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Failed to load snapshot (${res.status})`);
  state.data = await res.json();
}

async function syncLiveBoC() {
  const btn = document.getElementById('btn-live-sync');
  const lbl = document.getElementById('sync-btn-label');
  if (btn) btn.disabled = true;
  if (lbl) lbl.textContent = 'Syncing...';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const seriesCodes = ['V39079', 'FXUSDCAD', 'BD.CDN.10YR.DQ.YLD', 'BD.CDN.2YR.DQ.YLD'];
    const res = await fetch(`${BOC_VALET}/${seriesCodes.join(',')}/json?recent=12`, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`BoC Valet HTTP ${res.status}`);
    const payload = await res.json();
    const obs = Array.isArray(payload?.observations) ? payload.observations : [];
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;

    const extract = (code) =>
      obs
        .filter((o) => o && typeof o.d === 'string' && dateRe.test(o.d) && o[code] && o[code].v !== '' && o[code].v != null)
        .map((o) => ({ date: o.d, value: Number(o[code].v) }))
        .filter((p) => Number.isFinite(p.value) && p.value > -20 && p.value < 100)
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
      if (statusEl) statusEl.textContent = `SYNCED ${new Date().toLocaleTimeString()}`;
      renderAll();
      showToast(`Synced ${updated} live Bank of Canada Valet series.`);
    } else {
      showToast('BoC Valet returned no newer observations.');
    }
  } catch (err) {
    showToast('Could not reach Bank of Canada Valet API (showing cached snapshot).');
  } finally {
    clearTimeout(timer);
    if (btn) btn.disabled = false;
    if (lbl) lbl.textContent = 'Sync BoC';
  }
}

/* ---------- Roomy 4-Column KPI Grid ---------- */
function renderKPIs() {
  const grid = document.getElementById('kpi-grid');
  if (!grid || !state.data) return;
  grid.innerHTML = '';

  for (const kpi of Object.values(state.data.kpis)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const tone = sanitizeTone(kpi.tone);
    btn.className = 'kpi-card reveal';
    btn.dataset.tone = tone;
    btn.setAttribute('aria-label', `${kpi.label}: ${kpi.value} ${kpi.unit}, as of ${kpi.asOf}`);

    const icoName = kpi.seriesKey === 'usdcad' ? 'fx' : kpi.section;

    btn.innerHTML = `
      <div class="kpi-top">
        <span class="kpi-label">${icon(icoName)} ${escapeHtml(kpi.label)}</span>
        <span class="kpi-date">${escapeHtml(kpi.asOf)}</span>
      </div>
      <div class="kpi-value-row">
        <span class="kpi-value">${escapeHtml(kpi.value)}</span>
        <span class="kpi-unit">${escapeHtml(kpi.unit)}</span>
      </div>
      <span class="pill tone-${tone}">${escapeHtml(kpi.delta)}</span>
      <div class="sparkline-wrap"></div>
    `;

    const series = state.data.series[kpi.seriesKey];
    if (series) {
      renderSparkline(btn.querySelector('.sparkline-wrap'), series.points, TONE_SPARK_COLORS[tone] || series.color);
    }

    btn.addEventListener('click', () => {
      navigateToSection(kpi.section, `card-${kpi.seriesKey}`);
    });
    grid.append(btn);
  }
}

/* ---------- Four Macro Briefs (2x2 Grid) ---------- */
function renderFourQuestions() {
  const grid = document.getElementById('questions-grid');
  if (!grid || !state.data) return;
  grid.innerHTML = '';

  for (const q of state.data.fourQuestions) {
    const col = document.createElement('article');
    col.className = 'brief-col reveal';
    const tone = sanitizeTone(q.tone);

    const metricsHtml = q.metrics
      .map(
        (m) => `
        <div>
          <span class="bm-lbl">${escapeHtml(m.label)}</span>
          <span class="bm-val">${escapeHtml(m.value)}</span>
        </div>`
      )
      .join('');

    col.innerHTML = `
      <div class="brief-top">
        <h3 class="brief-q">${escapeHtml(q.question)}</h3>
        <span class="pill tone-${tone}">${escapeHtml(q.badge)}</span>
      </div>
      <div class="brief-metrics">${metricsHtml}</div>
      <p class="brief-text">${escapeHtml(q.summary)}</p>
      <button class="brief-link" type="button">
        Explore ${escapeHtml(q.section.charAt(0).toUpperCase() + q.section.slice(1))}
        ${icon('arrow')}
      </button>
    `;

    col.querySelector('.brief-link').addEventListener('click', () => navigateToSection(q.section));
    grid.append(col);
  }
}

/* ---------- Detailed Chart & Table Panels ---------- */
function renderSingleChartCard(containerId, seriesKey, options = {}) {
  const card = document.getElementById(containerId);
  const series = state.data.series[seriesKey];
  if (!card || !series) return;

  const activeRange = state.cardRanges[seriesKey] || 'MAX';
  const showRange = series.points.length > 6;
  const rangeHtml = showRange
    ? `<div class="range-group" role="group" aria-label="Timeframe">${RANGE_OPTIONS
        .map((r) => `<button class="range-btn${r === activeRange ? ' active' : ''}" data-card-range="${r}" type="button">${r}</button>`)
        .join('')}</div>`
    : '';

  const latest = series.points[series.points.length - 1];
  card.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">${escapeHtml(series.name)}</h3>
        <div class="panel-sub">Latest: <strong>${escapeHtml(latest.value)} ${escapeHtml(series.unit)}</strong> (${escapeHtml(latest.date)}) · ${escapeHtml(series.source)}</div>
      </div>
      <div class="panel-tools">
        ${rangeHtml}
        <button class="btn btn-sm" data-action="png" type="button">${icon('download')} PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">${icon('file')} CSV</button>
      </div>
    </div>
    <div class="chart-host"></div>
  `;

  const svg = renderTimeSeriesChart(card.querySelector('.chart-host'), {
    seriesList: [series],
    type: options.type || 'line',
    unit: series.unit,
    range: activeRange,
    targetLine: options.targetLine || null,
    targetBand: options.targetBand || null,
    ariaLabel: `${series.name} (${series.unit})`,
  });

  card.querySelectorAll('[data-card-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cardRanges[seriesKey] = btn.dataset.cardRange;
      renderSingleChartCard(containerId, seriesKey, options);
    });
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

  attachTileExpandButton(card, card.querySelector('.panel-tools'), series.name);
}

function renderInflationMultiCard() {
  const card = document.getElementById('card-cpi_multi');
  if (!card) return;
  const sList = [state.data.series.cpi_headline, state.data.series.cpi_trim, state.data.series.cpi_median];
  const activeRange = state.cardRanges.cpi_multi || 'MAX';

  const legendHtml = sList
    .map(
      (s) =>
        `<span class="legend-item"><span class="legend-swatch" style="background:${sanitizeColor(s.color)}"></span>${escapeHtml(s.name)}</span>`
    )
    .join('');

  const rangeHtml = `<div class="range-group" role="group" aria-label="Timeframe">${RANGE_OPTIONS
    .map((r) => `<button class="range-btn${r === activeRange ? ' active' : ''}" data-cpi-range="${r}" type="button">${r}</button>`)
    .join('')}</div>`;

  card.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">Headline CPI vs. Bank of Canada Core</h3>
        <div class="panel-sub">12-month % change · StatCan &amp; Bank of Canada (1%–3% band shaded)</div>
      </div>
      <div class="panel-tools">
        ${rangeHtml}
        <button class="btn btn-sm" data-action="png" type="button">${icon('download')} PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">${icon('file')} CSV</button>
      </div>
    </div>
    <div class="chart-legend">${legendHtml}</div>
    <div class="chart-host"></div>
  `;

  const svg = renderTimeSeriesChart(card.querySelector('.chart-host'), {
    seriesList: sList,
    type: 'line',
    unit: '%',
    range: activeRange,
    targetLine: { value: 2.0, label: 'BoC 2.0% Target' },
    targetBand: { min: 1.0, max: 3.0 },
    ariaLabel: 'Headline CPI vs Bank of Canada Core Measures',
  });

  card.querySelectorAll('[data-cpi-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cardRanges.cpi_multi = btn.dataset.cpiRange;
      renderInflationMultiCard();
    });
  });

  card.querySelector('[data-action="png"]').addEventListener('click', () => {
    exportSvgToPng(svg, {
      filename: 'macropulse-north-inflation-core.png',
      title: 'Canada Headline CPI vs. Bank of Canada Core Measures',
      subtitle: 'Year-over-year % change with 2.0% inflation-control target',
      source: 'Statistics Canada & Bank of Canada',
      isDark: document.documentElement.dataset.theme === 'dark',
    });
    showToast('Downloaded Inflation PNG.');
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

  attachTileExpandButton(card, card.querySelector('.panel-tools'), 'Headline CPI vs. Bank of Canada Core');
}

function renderYieldCurveCard() {
  const card = document.getElementById('card-yield_curve');
  if (!card) return;
  const yc = state.data.yieldCurve;

  card.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">Government of Canada Yield Curve</h3>
        <div class="panel-sub">Benchmark bond yields (3M–30Y) · Latest vs. prior</div>
      </div>
      <div class="panel-tools">
        <button class="btn btn-sm" data-action="png" type="button">${icon('download')} PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">${icon('file')} CSV</button>
      </div>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:#ef4444"></span>Latest</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#38bdf8"></span>1 Month Ago</span>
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

  attachTileExpandButton(card, card.querySelector('.panel-tools'), 'Government of Canada Yield Curve');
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

  if (t.oisPath) {
    renderTable(
      'table-ois',
      [
        { key: 'meeting', label: 'BoC Meeting' },
        { key: 'impliedRate', label: 'Implied', num: true },
        { key: 'changeBp', label: 'Priced', num: true, colorSign: true },
        { key: 'odds', label: 'Market Odds' },
      ],
      t.oisPath
    );
  }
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
  const activeRange = cfg.range || 'MAX';
  const rangeHtml = `<div class="range-group" role="group" aria-label="${paneLabel} timeframe">${RANGE_OPTIONS
    .map((r) => `<button class="range-btn${r === activeRange ? ' active' : ''}" data-cmp-range="${r}" type="button">${r}</button>`)
    .join('')}</div>`;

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
        <button class="btn btn-sm" data-action="png" type="button">${icon('download')} PNG</button>
        <button class="btn btn-sm" data-action="csv" type="button">${icon('file')} CSV</button>
      </div>
    </div>
    <div class="scale-bar">
      ${rangeHtml}
      <button class="btn btn-sm${state.compareSyncRange ? ' btn-primary' : ''}" data-action="toggle-sync-range" type="button" title="Lock both compare charts to the same timespan">${state.compareSyncRange ? 'Synced Span' : 'Independent'}</button>
      <label>Y Min <input class="scale-input" data-role="ymin" type="number" step="any" placeholder="Auto" value="${escapeHtml(cfg.yMin)}" /></label>
      <label>Y Max <input class="scale-input" data-role="ymax" type="number" step="any" placeholder="Auto" value="${escapeHtml(cfg.yMax)}" /></label>
      <label>Step <input class="scale-input" data-role="ystep" type="number" step="any" placeholder="Auto" value="${escapeHtml(cfg.yStep)}" /></label>
      <button class="btn btn-sm" data-action="reset-scale" type="button">Reset</button>
    </div>
    <div class="chart-host"></div>
  `;

  const parseOpt = (v) => (v === '' || v === null || v === undefined ? undefined : Number(v));
  const svg = renderTimeSeriesChart(pane.querySelector('.chart-host'), {
    seriesList: [series],
    type: cfg.key === 'employment_change' || cfg.key === 'real_gdp' || cfg.key === 'retail_sales' ? 'bar' : 'line',
    unit: series.unit,
    range: activeRange,
    scale: {
      yMin: parseOpt(cfg.yMin),
      yMax: parseOpt(cfg.yMax),
      yStep: parseOpt(cfg.yStep),
    },
    height: 230,
    ariaLabel: `${paneLabel}: ${series.name}`,
  });

  pane.querySelectorAll('[data-cmp-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextRange = btn.dataset.cmpRange;
      if (state.compareSyncRange) {
        state.compareA.range = nextRange;
        state.compareB.range = nextRange;
        renderComparePane('compare-pane-a', 'compareA');
        renderComparePane('compare-pane-b', 'compareB');
      } else {
        state[slot].range = nextRange;
        renderComparePane(paneId, slot);
      }
    });
  });

  pane.querySelector('[data-action="toggle-sync-range"]').addEventListener('click', () => {
    state.compareSyncRange = !state.compareSyncRange;
    if (state.compareSyncRange) {
      state.compareB.range = state.compareA.range;
    }
    renderComparePane('compare-pane-a', 'compareA');
    renderComparePane('compare-pane-b', 'compareB');
  });

  pane.querySelector('[data-role="series-select"]').addEventListener('change', (e) => {
    state[slot] = { key: e.target.value, range: state[slot].range || 'MAX', yMin: '', yMax: '', yStep: '' };
    renderComparePane(paneId, slot);
    syncHashFromState();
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

  attachTileExpandButton(pane, pane.querySelector('.panel-tools'), `${paneLabel}: ${series.name}`);
}

function renderCompareOverlay() {
  const card = document.getElementById('compare-overlay-card');
  if (!card || !state.data) return;
  const seriesKeys = Object.keys(state.data.series);
  const sA = state.data.series[state.compareA.key] || state.data.series[seriesKeys[0]];
  const sB = state.data.series[state.compareB.key] || state.data.series[seriesKeys[1]];
  const activeRange = state.compareA.range || 'MAX';

  const makeOpts = (selected) =>
    seriesKeys
      .map((k) => `<option value="${escapeHtml(k)}"${k === selected ? ' selected' : ''}>${escapeHtml(state.data.series[k].name)}</option>`)
      .join('');

  const rangeHtml = `<div class="range-group" role="group" aria-label="Overlay timeframe">${RANGE_OPTIONS
    .map((r) => `<button class="range-btn${r === activeRange ? ' active' : ''}" data-ov-range="${r}" type="button">${r}</button>`)
    .join('')}</div>`;

  card.innerHTML = `
    <div class="panel-head">
      <div>
        <h3 class="panel-title">Dual-Axis Overlay: ${escapeHtml(sA.name)} vs. ${escapeHtml(sB.name)}</h3>
        <div class="panel-sub">Left axis (crimson): ${escapeHtml(sA.unit)} · Right axis (cobalt): ${escapeHtml(sB.unit)}</div>
      </div>
      <div class="panel-tools">
        <select class="select-input" data-ov-select="compareA" aria-label="Select left-axis series">${makeOpts(state.compareA.key)}</select>
        <select class="select-input" data-ov-select="compareB" aria-label="Select right-axis series">${makeOpts(state.compareB.key)}</select>
        ${rangeHtml}
        <button class="btn btn-sm${state.showPivots ? ' btn-primary' : ''}" data-ov-pivots="1" type="button" aria-pressed="${state.showPivots ? 'true' : 'false'}">Pivots</button>
        <button class="btn btn-sm" data-ov-action="png" type="button">${icon('download')} PNG</button>
        <button class="btn btn-sm" data-ov-action="csv" type="button">${icon('file')} CSV</button>
        <button class="btn btn-sm" data-ov-action="embed" type="button">Embed</button>
      </div>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:#ef4444"></span>${escapeHtml(sA.name)} (Left, ${escapeHtml(sA.unit)})</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#38bdf8"></span>${escapeHtml(sB.name)} (Right, ${escapeHtml(sB.unit)})</span>
    </div>
    <div class="chart-host"></div>
    <div class="overlay-stats-bar" aria-label="Dual-axis statistical summary"></div>
  `;

  const { svg, stats } = renderDualAxisChart(card.querySelector('.chart-host'), {
    seriesA: sA,
    seriesB: sB,
    range: activeRange,
    showPivots: state.showPivots,
    height: 300,
    ariaLabel: `${sA.name} vs ${sB.name} dual-axis overlay`,
  });

  const rText = stats.r === null ? 'N/A' : `${stats.r >= 0 ? '+' : ''}${stats.r.toFixed(2)}`;
  const rDesc = stats.r === null ? 'Insufficient overlap' : Math.abs(stats.r) >= 0.7 ? 'Strong co-movement' : Math.abs(stats.r) >= 0.4 ? 'Moderate link' : 'Weak linear link';
  card.querySelector('.overlay-stats-bar').innerHTML = `
    <div class="spot-stat-cell">
      <span class="spot-stat-lbl">Pearson Correlation (r)</span>
      <span class="spot-stat-val">${escapeHtml(rText)}</span>
      <span class="spot-stat-sub">${escapeHtml(rDesc)} · n = ${stats.n}</span>
    </div>
    <div class="spot-stat-cell">
      <span class="spot-stat-lbl">Aligned Window</span>
      <span class="spot-stat-val">${escapeHtml(stats.spanLabel)}</span>
      <span class="spot-stat-sub">Range: ${escapeHtml(activeRange)}</span>
    </div>
    <div class="spot-stat-cell">
      <span class="spot-stat-lbl">Latest Spread / Levels</span>
      <span class="spot-stat-val">${escapeHtml(stats.spreadText)}</span>
      <span class="spot-stat-sub">${escapeHtml(sA.name)} vs. ${escapeHtml(sB.name)}</span>
    </div>
  `;

  card.querySelectorAll('[data-ov-select]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const slot = sel.dataset.ovSelect;
      state[slot] = { ...state[slot], key: e.target.value, yMin: '', yMax: '', yStep: '' };
      renderCompareSection();
      syncHashFromState();
    });
  });

  card.querySelectorAll('[data-ov-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.compareA.range = btn.dataset.ovRange;
      state.compareB.range = btn.dataset.ovRange;
      renderCompareSection();
    });
  });

  card.querySelector('[data-ov-pivots]')?.addEventListener('click', () => {
    state.showPivots = !state.showPivots;
    renderSpotlight(state.spotlightKey);
    renderCompareOverlay();
  });

  card.querySelector('[data-ov-action="png"]')?.addEventListener('click', () => {
    exportSvgToPng(svg, {
      filename: `macropulse-north-overlay-${state.compareA.key}-vs-${state.compareB.key}.png`,
      title: `${sA.name} vs. ${sB.name}`,
      subtitle: `Dual-Axis Overlay · r = ${rText} (n = ${stats.n})`,
      source: `${sA.source} & ${sB.source}`,
      isDark: document.documentElement.dataset.theme === 'dark',
    });
    showToast('Downloaded Dual-Axis Overlay PNG.');
  });

  card.querySelector('[data-ov-action="csv"]')?.addEventListener('click', () => {
    const mapA = new Map(sA.points.map((p) => [p.date.slice(0, 7), p.value]));
    const mapB = new Map(sB.points.map((p) => [p.date.slice(0, 7), p.value]));
    const dates = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort();
    downloadCsv(
      `macropulse-north-overlay-${state.compareA.key}-vs-${state.compareB.key}.csv`,
      ['Date', `${sA.name} (${sA.unit})`, `${sB.name} (${sB.unit})`],
      dates.map((d) => [d, mapA.get(d) ?? '', mapB.get(d) ?? ''])
    );
    showToast('Downloaded Dual-Axis Overlay CSV.');
  });

  card.querySelector('[data-ov-action="embed"]')?.addEventListener('click', () => openEmbedModal('overlay'));

  attachTileExpandButton(card, card.querySelector('.panel-tools'), `Overlay: ${sA.name} vs. ${sB.name}`);
}

function renderCompareSection() {
  const grid = document.getElementById('compare-grid');
  const overlay = document.getElementById('compare-overlay-card');
  const isOverlay = state.compareMode === 'overlay';
  if (grid) grid.classList.toggle('hidden-section', isOverlay);
  if (overlay) overlay.classList.toggle('hidden-section', !isOverlay);
  document.querySelectorAll('[data-cmp-mode]').forEach((btn) => {
    const active = btn.dataset.cmpMode === state.compareMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  if (isOverlay) {
    renderCompareOverlay();
  } else {
    renderComparePane('compare-pane-a', 'compareA');
    renderComparePane('compare-pane-b', 'compareB');
  }
}

function initCompareControls() {
  document.querySelectorAll('[data-cmp-mode]').forEach((btn) => {
    if (btn.dataset.bound === 'true') return;
    btn.dataset.bound = 'true';
    btn.addEventListener('click', () => {
      state.compareMode = btn.dataset.cmpMode === 'overlay' ? 'overlay' : 'side';
      renderCompareSection();
    });
  });
  document.querySelectorAll('[data-cmp-preset]').forEach((btn) => {
    if (btn.dataset.bound === 'true') return;
    btn.dataset.bound = 'true';
    btn.addEventListener('click', () => {
      const [kA, kB] = (btn.dataset.cmpPreset || '').split(':');
      if (hasOwnSeries(kA) && hasOwnSeries(kB)) {
        state.compareA = { ...state.compareA, key: kA, yMin: '', yMax: '', yStep: '' };
        state.compareB = { ...state.compareB, key: kB, yMin: '', yMax: '', yStep: '' };
        state.compareMode = 'overlay';
        renderCompareSection();
        syncHashFromState();
      }
    });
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

/* ---------- Canadian Mortgage Renewal & Payment Stress Module ---------- */
function canadianMonthlyPayment(principal, annualPct, amortYears, isFixed) {
  const n = Math.max(1, Math.round(amortYears * 12));
  const r = Math.max(0, annualPct) / 100;
  if (r === 0) return principal / n;
  const rm = isFixed ? Math.pow(1 + r / 2, 1 / 6) - 1 : r / 12;
  return (principal * (rm * Math.pow(1 + rm, n))) / (Math.pow(1 + rm, n) - 1);
}

function initMortgageStress() {
  const balRange = document.getElementById('mtg-balance');
  const balNum = document.getElementById('mtg-balance-num');
  const amRange = document.getElementById('mtg-amort');
  const amNum = document.getElementById('mtg-amort-num');
  const oldRange = document.getElementById('mtg-old-rate');
  const oldNum = document.getElementById('mtg-old-rate-num');
  const newRange = document.getElementById('mtg-new-rate');
  const newNum = document.getElementById('mtg-new-rate-num');
  if (!balRange || !newRange) return;

  let mtgType = 'fixed';

  const getSeededRate = (type) => {
    const goc5y = Number(state.data?.yieldCurve?.latest?.[5] ?? 3.52);
    const bocRate = parseFloat(state.data?.kpis?.policy_rate?.value || '2.50');
    if (type === 'variable') {
      return Number((bocRate + 2.2 - 0.65).toFixed(2));
    }
    return Number((goc5y + 1.35).toFixed(2));
  };

  const fmtCad = (n) => `$${Math.round(n).toLocaleString('en-CA')}`;

  const update = () => {
    const principal = Number(balRange.value) || 550000;
    const amort = Number(amRange.value) || 22;
    const oldRate = Number(oldRange.value) || 2.49;
    const newRate = Number(newRange.value) || getSeededRate(mtgType);

    const oldPmt = canadianMonthlyPayment(principal, oldRate, amort, true);
    const newPmt = canadianMonthlyPayment(principal, newRate, amort, mtgType === 'fixed');
    const diffMo = newPmt - oldPmt;
    const diffPct = oldPmt > 0 ? (diffMo / oldPmt) * 100 : 0;
    const b20 = Math.max(5.25, newRate + 2.0);

    const sign = diffMo >= 0 ? '+' : '-';
    document.getElementById('mtg-shock-mo').textContent = `${sign}${fmtCad(Math.abs(diffMo))}`;
    document.getElementById('mtg-shock-pct').textContent = `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}% vs. prior payment`;
    document.getElementById('mtg-old-pmt').textContent = fmtCad(oldPmt);
    document.getElementById('mtg-new-pmt').textContent = fmtCad(newPmt);
    document.getElementById('mtg-shock-yr').textContent = `${sign}${fmtCad(Math.abs(diffMo * 12))}`;
    document.getElementById('mtg-b20-rate').textContent = `${b20.toFixed(2)}%`;
  };

  const setType = (type) => {
    mtgType = type;
    document.querySelectorAll('[data-mtg-type]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mtgType === type);
    });
    const seeded = getSeededRate(type);
    newRange.value = String(seeded);
    newNum.value = String(seeded);
    const hint = document.getElementById('mtg-rate-hint');
    if (hint) hint.textContent = type === 'fixed' ? 'GoC 5Y + 135 bp' : 'Prime − 65 bp';
    update();
  };

  document.querySelectorAll('[data-mtg-type]').forEach((btn) => {
    btn.addEventListener('click', () => setType(btn.dataset.mtgType));
  });

  const pairs = [
    [balRange, balNum],
    [amRange, amNum],
    [oldRange, oldNum],
    [newRange, newNum],
  ];
  for (const [rEl, nEl] of pairs) {
    rEl.addEventListener('input', () => {
      nEl.value = rEl.value;
      update();
    });
    nEl.addEventListener('input', () => {
      if (nEl.value !== '') {
        rEl.value = nEl.value;
        update();
      }
    });
  }

  document.getElementById('btn-reset-mortgage')?.addEventListener('click', () => {
    balRange.value = balNum.value = '550000';
    amRange.value = amNum.value = '22';
    oldRange.value = oldNum.value = '2.49';
    setType('fixed');
  });

  setType('fixed');
}

/* ---------- Live Tile Expand / Focus Modal ---------- */
function updateExpandButtonAppearance(btn, isExpanded) {
  if (!btn) return;
  btn.innerHTML = `${isExpanded ? icon('collapse') : icon('expand')}<span>${isExpanded ? 'Collapse' : 'Expand'}</span>`;
  btn.setAttribute('aria-expanded', String(isExpanded));
  btn.title = isExpanded ? 'Collapse tile (Esc)' : 'Expand tile to focus view';
}

function getTileLabel(tileEl, fallback = 'Dashboard Tile') {
  const titleEl = tileEl.querySelector('.spot-title, .panel-title, .box-bar-title, .inspector-title');
  const txt = titleEl?.textContent?.trim();
  return txt || fallback;
}

function collapseExpandedTile() {
  const current = state.expandedTile;
  if (!current) return;
  const { tileEl, placeholder, triggerBtn } = current;
  const modal = document.getElementById('tile-expand-modal');
  if (placeholder?.parentNode) {
    placeholder.parentNode.insertBefore(tileEl, placeholder);
    placeholder.remove();
  }
  tileEl.classList.remove('tile-is-expanded');
  const activeBtn = tileEl.querySelector('[data-tile-expand="true"]') || triggerBtn;
  updateExpandButtonAppearance(activeBtn, false);
  if (modal) modal.hidden = true;
  document.body.style.overflow = '';
  state.expandedTile = null;
  activeBtn?.focus?.();
}

function expandTile(tileEl, triggerBtn, explicitTitle = '') {
  if (!tileEl) return;
  if (state.expandedTile?.tileEl === tileEl) {
    collapseExpandedTile();
    return;
  }
  if (state.expandedTile) collapseExpandedTile();

  const modal = document.getElementById('tile-expand-modal');
  const stage = document.getElementById('tile-expand-stage');
  const titleEl = document.getElementById('tile-expand-title');
  if (!modal || !stage || !tileEl.parentNode) return;

  closeAllDropdowns();
  const placeholder = document.createComment('tile-expand-placeholder');
  tileEl.parentNode.insertBefore(placeholder, tileEl);
  stage.innerHTML = '';
  stage.appendChild(tileEl);
  tileEl.classList.add('tile-is-expanded');
  state.expandedTile = { tileEl, placeholder, triggerBtn };

  if (titleEl) titleEl.textContent = explicitTitle || getTileLabel(tileEl);
  updateExpandButtonAppearance(triggerBtn, true);
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('btn-collapse-tile')?.focus?.();
}

function attachTileExpandButton(tileEl, slotEl, label = '') {
  if (!tileEl || !slotEl) return;
  const isExpanded = state.expandedTile?.tileEl === tileEl;
  let btn = slotEl.querySelector(':scope > [data-tile-expand="true"]');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-expand-tile';
    btn.dataset.tileExpand = 'true';
    btn.addEventListener('click', () => {
      const dynamicTitle = tileEl.classList.contains('spotlight-box')
        ? document.getElementById('spot-title')?.textContent?.trim() || 'Spotlight Chart'
        : label || getTileLabel(tileEl);
      expandTile(tileEl, btn, dynamicTitle);
    });
    slotEl.appendChild(btn);
  }
  updateExpandButtonAppearance(btn, isExpanded);
}

function attachAllTileExpanders() {
  const spotBox = document.querySelector('.spotlight-box');
  if (spotBox) {
    attachTileExpandButton(spotBox, spotBox.querySelector('.panel-tools'), 'Spotlight Chart');
  }

  const ledgerBox = document.querySelector('.ledger-box');
  if (ledgerBox) {
    const firstBar = ledgerBox.querySelector('.box-bar');
    if (firstBar) {
      let rightWrap = firstBar.querySelector('.box-bar-right');
      if (!rightWrap) {
        rightWrap = document.createElement('span');
        rightWrap.className = 'box-bar-right';
        const statusSpan = firstBar.querySelector('#sync-status-label');
        if (statusSpan) rightWrap.appendChild(statusSpan);
        firstBar.appendChild(rightWrap);
      }
      attachTileExpandButton(ledgerBox, rightWrap, 'Macro Pulse & Watchlist');
    }
  }

  document.querySelectorAll('#detailed-sections .panel-card').forEach((card) => {
    const head = card.querySelector(':scope > .panel-head');
    if (!head) return;
    let tools = head.querySelector(':scope > .panel-tools');
    if (!tools) {
      tools = document.createElement('div');
      tools.className = 'panel-tools';
      const looseBtns = Array.from(head.children).filter((el) => el.tagName === 'BUTTON');
      looseBtns.forEach((b) => tools.appendChild(b));
      head.appendChild(tools);
    }
    attachTileExpandButton(card, tools, getTileLabel(card));
  });
}

function initTileExpanders() {
  const modal = document.getElementById('tile-expand-modal');
  document.getElementById('btn-collapse-tile')?.addEventListener('click', collapseExpandedTile);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) collapseExpandedTile();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.expandedTile) {
      const cmdModal = document.getElementById('cmd-modal');
      if (!cmdModal || cmdModal.hidden) {
        collapseExpandedTile();
      }
    }
  });
}

/* ---------- Navigation + Context Banner ---------- */
function navigateToSection(section, focusId = null) {
  if (state.expandedTile) collapseExpandedTile();
  state.activeSection = section;

  document.querySelectorAll('.nav-bar > .nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.section === section);
  });
  document.querySelectorAll('.nav-dropdown').forEach((dd) => {
    dd.querySelector(':scope > .nav-tab')?.classList.toggle('active', dd.dataset.dropdown === section);
  });

  const banner = document.getElementById('section-banner');
  if (banner) {
    if (section === 'all') {
      banner.classList.add('hidden-section');
    } else {
      const meta = SECTION_META[section] || { title: section.toUpperCase(), sub: '', icon: 'gdp' };
      document.getElementById('banner-title').textContent = meta.title;
      document.getElementById('banner-sub').textContent = meta.sub;
      document.getElementById('banner-icon').innerHTML = icon(meta.icon);
      banner.classList.remove('hidden-section');
    }
  }

  document.querySelectorAll('[data-group]').forEach((el) => {
    if (section === 'all') {
      el.classList.toggle('hidden-section', el.dataset.group !== 'overview');
    } else {
      el.classList.toggle('hidden-section', el.dataset.group !== section);
    }
  });

  initScrollReveal();
  syncHashFromState();

  if (focusId) {
    document.getElementById(focusId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
      action: () => navigateToSection(kpi.section, `card-${kpi.seriesKey}`),
    });
  }
  for (const p of state.data.tables.provinces) {
    items.push({
      title: `${p.region} — Provincial Macro`,
      subtitle: `Unemp ${p.unemployment} · CPI ${p.cpiYoy} · Starts ${p.startsSaar}`,
      category: 'PROVINCE',
      action: () => navigateToSection('housing', 'table-provinces'),
    });
  }
  for (const r of state.data.releaseCalendar) {
    items.push({
      title: r.release,
      subtitle: `${r.date} · ${r.agency} (${r.impact} impact)`,
      category: 'CALENDAR',
      action: () => navigateToSection('tools', 'table-calendar'),
    });
  }
  for (const n of state.data.newsreel || []) {
    items.push({
      title: n.headline,
      subtitle: `${n.date} · ${n.source} (${n.category})`,
      category: 'NEWSREEL',
      action: () => navigateToSection('all', 'newsreel-box'),
    });
  }
  items.push(
    {
      title: 'Side-by-Side Indicator Compare',
      subtitle: 'Compare any two Canadian macro series with custom Y-axis scaling',
      category: 'TOOL',
      action: () => navigateToSection('tools', 'compare-grid'),
    },
    {
      title: 'Bank of Canada Taylor Rule Simulator',
      subtitle: 'Model implied overnight rate from r*, core inflation, and output gap',
      category: 'TOOL',
      action: () => navigateToSection('tools', 'taylor-heading'),
    },
    {
      title: 'Canadian Mortgage Renewal & Payment Stress',
      subtitle: '5Y fixed vs. variable renewal payment shock & OSFI B-20 stress test',
      category: 'TOOL',
      action: () => navigateToSection('tools', 'mortgage-heading'),
    },
    {
      title: 'Q4 2026 Canadian GDP Nowcasts',
      subtitle: 'BoC MPR, RBC, TD, BMO & Scotiabank composite real GDP tracker',
      category: 'GDP',
      action: () => navigateToSection('gdp', 'card-nowcast'),
    },
    {
      title: 'OIS Market-Implied BoC Rate Path',
      subtitle: 'Overnight index swap pricing for upcoming Bank of Canada meetings',
      category: 'MARKETS',
      action: () => navigateToSection('markets', 'table-ois'),
    },
    {
      title: 'Embed Widget Generator',
      subtitle: 'Copy an iframe snippet to embed MacroPulse North charts, map, or KPIs',
      category: 'TOOL',
      action: () => openEmbedModal('chart'),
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

/* ---------- Embed Widget Code Generator Modal ---------- */
function buildEmbedUrl(widget, theme) {
  const base = new URL('embed.html', window.location.href);
  const p = new URLSearchParams();
  p.set('widget', widget);
  if (widget === 'chart') {
    p.set('series', state.spotlightKey || 'cpi_multi');
    if (state.spotlightKey !== 'yield_curve') {
      if (state.spotlightRange && state.spotlightRange !== 'MAX') p.set('range', state.spotlightRange);
      if (state.showPivots) p.set('pivots', '1');
    }
  } else if (widget === 'overlay') {
    p.set('a', state.compareA.key);
    p.set('b', state.compareB.key);
    if (state.compareA.range && state.compareA.range !== 'MAX') p.set('range', state.compareA.range);
    if (state.showPivots) p.set('pivots', '1');
  } else if (widget === 'map') {
    p.set('metric', state.mapMetric || 'cpiYoy');
  } else if (widget === 'kpis') {
    p.set('keys', (state.watchlistKeys || []).slice(0, 4).join(','));
  } else if (widget === 'newsreel') {
    if (state.newsreelFilter && state.newsreelFilter !== 'All') p.set('cat', state.newsreelFilter);
  }
  p.set('theme', theme === 'light' ? 'light' : 'dark');
  base.search = p.toString();
  return base.toString();
}

function updateEmbedSnippet() {
  const widgetSel = document.getElementById('emb-opt-widget');
  const themeSel = document.getElementById('emb-opt-theme');
  const heightInp = document.getElementById('emb-opt-height');
  const codeOut = document.getElementById('emb-code-output');
  const previewLink = document.getElementById('emb-preview-link');
  if (!widgetSel || !themeSel || !heightInp || !codeOut) return;

  const widget = widgetSel.value;
  const theme = themeSel.value;
  const h = Math.min(900, Math.max(260, Number(heightInp.value) || 430));
  const url = buildEmbedUrl(widget, theme);
  const titleMap = {
    chart: 'MacroPulse North — Canadian Macro Chart',
    overlay: 'MacroPulse North — Dual-Axis Macro Overlay',
    map: 'MacroPulse North — Provincial Macro Map',
    kpis: 'MacroPulse North — Canadian Vitals Strip',
    newsreel: 'MacroPulse North — Canadian Macro Newsreel',
  };
  const title = titleMap[widget] || 'MacroPulse North Widget';

  codeOut.value = `<iframe\n  src="${url}"\n  title="${title}"\n  width="100%"\n  height="${h}"\n  loading="lazy"\n  style="border:0;border-radius:6px;overflow:hidden;"\n></iframe>`;
  if (previewLink) previewLink.href = url;
}

function openEmbedModal(defaultWidget = 'chart') {
  const modal = document.getElementById('embed-modal');
  const widgetSel = document.getElementById('emb-opt-widget');
  const themeSel = document.getElementById('emb-opt-theme');
  const heightInp = document.getElementById('emb-opt-height');
  if (!modal || !widgetSel || !themeSel || !heightInp) return;

  const defaultHeights = { chart: 430, overlay: 490, map: 560, kpis: 260, newsreel: 480 };
  widgetSel.value = defaultWidget;
  themeSel.value = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  heightInp.value = String(defaultHeights[defaultWidget] || 430);
  updateEmbedSnippet();
  closeAllDropdowns();
  modal.hidden = false;
  document.getElementById('btn-copy-embed')?.focus?.();
}

function initEmbedModal() {
  const modal = document.getElementById('embed-modal');
  if (!modal) return;
  const close = () => { modal.hidden = true; };

  document.getElementById('btn-close-embed')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  ['emb-opt-widget', 'emb-opt-theme', 'emb-opt-height'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      if (id === 'emb-opt-widget') {
        const defaultHeights = { chart: 430, overlay: 490, map: 560, kpis: 260, newsreel: 480 };
        const hEl = document.getElementById('emb-opt-height');
        if (hEl) hEl.value = String(defaultHeights[document.getElementById(id).value] || 430);
      }
      updateEmbedSnippet();
    });
  });

  document.getElementById('btn-copy-embed')?.addEventListener('click', async () => {
    const code = document.getElementById('emb-code-output')?.value || '';
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        showToast('Copied iframe embed code to clipboard.');
        return;
      }
    } catch (_) {
      // Fallback below
    }
    const ta = document.getElementById('emb-code-output');
    ta?.select?.();
    showToast('Embed code selected — press Ctrl/Cmd+C to copy.');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) close();
  });
}

function wireSpotlightExports() {
  document.querySelectorAll('.spot-tab').forEach((btn) => {
    btn.addEventListener('click', () => renderSpotlight(btn.dataset.spot));
  });

  document.querySelectorAll('[data-spot-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.spotlightRange = btn.dataset.spotRange;
      renderSpotlight(state.spotlightKey);
    });
  });

  document.getElementById('spot-pivots')?.addEventListener('click', () => {
    state.showPivots = !state.showPivots;
    renderSpotlight(state.spotlightKey);
    if (state.compareMode === 'overlay') renderCompareOverlay();
  });

  document.getElementById('spot-share')?.addEventListener('click', copyShareableLink);
  document.getElementById('spot-embed')?.addEventListener('click', () => openEmbedModal('chart'));

  document.getElementById('spot-png')?.addEventListener('click', () => {
    exportSvgToPng(state.spotlightSvg, {
      filename: `macropulse-north-${state.spotlightKey}.png`,
      title: document.getElementById('spot-title')?.textContent || 'MacroPulse North',
      subtitle: document.getElementById('spot-unit')?.textContent || '',
      source: document.getElementById('spot-kicker')?.textContent || 'Statistics Canada / Bank of Canada',
      isDark: document.documentElement.dataset.theme === 'dark',
    });
    showToast('Downloaded Spotlight Chart PNG.');
  });

  document.getElementById('spot-csv')?.addEventListener('click', () => {
    const key = state.spotlightKey;
    if (key === 'yield_curve') {
      const yc = state.data.yieldCurve;
      downloadCsv(
        'macropulse-north-goc-yield-curve.csv',
        ['Tenor', 'Latest (%)', '1 Month Ago (%)', 'End of 2025 (%)'],
        yc.tenors.map((t, i) => [t, yc.latest[i], yc.monthAgo[i], yc.yearEnd2025[i]])
      );
    } else if (key === 'cpi_multi') {
      const s = [state.data.series.cpi_headline, state.data.series.cpi_trim, state.data.series.cpi_median];
      downloadCsv(
        'macropulse-north-inflation-core.csv',
        ['Date', 'Headline CPI', 'CPI-trim', 'CPI-median'],
        s[0].points.map((p, i) => [p.date, p.value, s[1].points[i]?.value ?? '', s[2].points[i]?.value ?? ''])
      );
    } else if (state.data.series[key]) {
      const s = state.data.series[key];
      downloadCsv(
        `macropulse-north-${key}.csv`,
        ['Date', `${s.name} (${s.unit})`],
        s.points.map((p) => [p.date, p.value])
      );
    }
    showToast('Downloaded Spotlight CSV.');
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
    asOfEl.textContent = `CANADA MACRO · ${state.data.meta.asOfLabel.toUpperCase()}`;
  }
  const verifiedEl = document.getElementById('footer-verified');
  if (verifiedEl && state.data?.meta?.lastUpdated) {
    const stamp = state.data.meta.lastUpdated.replace('T', ' ').replace('Z', ' UTC');
    verifiedEl.textContent = `VERIFIED ${stamp}`;
  }
  renderTicker();
  updateDropdownStats();
  renderPulseAndLedger();
  renderSpotlight(state.spotlightKey);
  renderNewsreel();
  renderProvincialRail();
  renderWeekInReview();
  renderTransmissionChannels();
  renderKPIs();
  renderFourQuestions();
  renderSingleChartCard('card-real_gdp', 'real_gdp', { type: 'bar' });
  renderNowcasts();
  renderSingleChartCard('card-retail_sales', 'retail_sales', { type: 'bar' });
  renderSingleChartCard('card-canada_pmi', 'canada_pmi', { targetLine: { value: 50, label: '50 Expansion Line' } });
  renderSingleChartCard('card-unemployment_rate', 'unemployment_rate');
  renderSingleChartCard('card-employment_change', 'employment_change', { type: 'bar' });
  renderSingleChartCard('card-wage_growth', 'wage_growth');
  renderSingleChartCard('card-job_vacancies', 'job_vacancies');
  renderInflationMultiCard();
  renderSingleChartCard('card-policy_rate', 'policy_rate');
  renderYieldCurveCard();
  renderSingleChartCard('card-goc_10y', 'goc_10y');
  renderSingleChartCard('card-usdcad', 'usdcad');
  renderSingleChartCard('card-breakeven_10y', 'breakeven_10y', { targetLine: { value: 2.0, label: 'BoC 2.0% Anchor' } });
  renderSingleChartCard('card-housing_starts', 'housing_starts');
  renderTables();
  renderCompareSection();
  attachAllTileExpanders();
  initScrollReveal();
}

async function boot() {
  initTheme();
  initHeaderDropdowns();
  initTileExpanders();
  initGridTrail('bg-grid-trail');

  try {
    await loadSnapshot();
    state.suppressHashSync = true;
    applyStateFromHash();
    renderAll();
    buildSearchIndex();
    initCommandPalette();
    initTaylorRule();
    initMortgageStress();
    wireSpotlightExports();
    initEmbedModal();
    wireWatchlistCustomize();
    initCompareControls();
    wireTableExports();
    wireRailControls();
    navigateToSection(state.activeSection);
    state.suppressHashSync = false;
    syncHashFromState();
    window.addEventListener('hashchange', () => {
      state.suppressHashSync = true;
      applyStateFromHash();
      renderSpotlight(state.spotlightKey);
      renderProvincialRail();
      renderCompareSection();
      navigateToSection(state.activeSection);
      state.suppressHashSync = false;
    });
  } catch (err) {
    showToast('Error loading Canadian macro data.');
    console.error(err);
  }

  document.querySelector('.nav-bar > .nav-tab[data-section="all"]')?.addEventListener('click', () => {
    closeAllDropdowns();
    navigateToSection('all');
  });

  document.getElementById('brand-home')?.addEventListener('click', (e) => {
    e.preventDefault();
    closeAllDropdowns();
    navigateToSection('all');
  });

  document.getElementById('btn-back-desk')?.addEventListener('click', () => {
    navigateToSection('all');
  });

  document.getElementById('btn-jump-compare')?.addEventListener('click', () => {
    navigateToSection('tools', 'compare-grid');
  });

  document.getElementById('btn-live-sync')?.addEventListener('click', syncLiveBoC);
}

boot();
