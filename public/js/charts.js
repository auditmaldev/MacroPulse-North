/**
 * MacroPulse North zero-dependency SVG charting engine.
 * Includes harmonious non-clashing area gradients under curves,
 * normalized multi-series date alignment (YYYY-MM vs YYYY-MM-DD),
 * neutral target range shading, animated draw-in & bar growth,
 * interactive hover dots, sparklines, custom Y-axis scaling, and 2x PNG export.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
let uidCounter = 0;

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = String(text);
  return node;
}

/**
 * Align monthly date formats like "2026-10-01" and "2026-10" when combining
 * StatCan (YYYY-MM) and Bank of Canada Valet (YYYY-MM-DD) monthly series.
 */
function dateKey(dateStr, monthlyMode) {
  if (!monthlyMode || typeof dateStr !== 'string') return dateStr;
  return dateStr.length >= 7 && dateStr[4] === '-' && dateStr[5] !== 'Q' ? dateStr.slice(0, 7) : dateStr;
}

function niceBounds(values, override = {}) {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const pad = (max - min) * 0.14;
  let yMin = Number.isFinite(override.yMin) ? override.yMin : min - pad;
  let yMax = Number.isFinite(override.yMax) ? override.yMax : max + pad;
  if (yMin >= yMax) {
    yMin = min - pad;
    yMax = max + pad;
  }
  const range = yMax - yMin;
  let step = Number.isFinite(override.yStep) && override.yStep > 0 ? override.yStep : 0;
  if (!step) {
    const raw = range / 4;
    const mag = 10 ** Math.floor(Math.log10(raw || 1));
    const norm = raw / mag;
    if (norm <= 1.2) step = 1 * mag;
    else if (norm <= 2.5) step = 2 * mag;
    else if (norm <= 5.5) step = 5 * mag;
    else step = 10 * mag;
  }
  const start = Math.floor(yMin / step) * step;
  const end = Math.ceil(yMax / step) * step;
  const ticks = [];
  for (let v = start; v <= end + step * 0.001 && ticks.length < 12; v += step) {
    ticks.push(Number(v.toFixed(4)));
  }
  return { yMin: ticks[0] ?? yMin, yMax: ticks[ticks.length - 1] ?? yMax, ticks };
}

export function renderSparkline(container, points, color = '#dc2626') {
  container.innerHTML = '';
  if (!points || points.length < 2) return;
  const tail = points.length > 24 ? points.slice(-24) : points;
  const w = 130;
  const h = 34;
  const vals = tail.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const padY = 4;

  const coords = tail.map((p, i) => {
    const x = (i / (tail.length - 1)) * w;
    const y = h - padY - ((p.value - min) / span) * (h - padY * 2);
    return [x, y];
  });

  const pathD = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const areaD = `${pathD} L ${w} ${h} L 0 ${h} Z`;
  const gradId = `spark-${++uidCounter}`;

  const svg = el('svg', {
    viewBox: `0 0 ${w} ${h}`,
    class: 'sparkline-svg',
    'aria-hidden': 'true',
  });

  const defs = el('defs');
  const grad = el('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
  grad.append(
    el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.22' }),
    el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.0' })
  );
  defs.append(grad);
  svg.append(defs);

  svg.append(el('path', { d: areaD, fill: `url(#${gradId})`, class: 'chart-area-anim' }));
  svg.append(
    el('path', {
      d: pathD,
      fill: 'none',
      stroke: color,
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      class: 'chart-line-anim',
    })
  );
  const last = coords[coords.length - 1];
  svg.append(el('circle', { cx: last[0].toFixed(1), cy: last[1].toFixed(1), r: '2.8', fill: color }));
  container.append(svg);
}

function parseDateMonths(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const qm = /^(\d{4})-Q([1-4])$/.exec(dateStr);
  if (qm) return Number(qm[1]) * 12 + (Number(qm[2]) - 1) * 3;
  const ym = /^(\d{4})-(\d{2})/.exec(dateStr);
  if (ym) return Number(ym[1]) * 12 + (Number(ym[2]) - 1);
  return null;
}

const RANGE_MONTHS = { '6M': 6, '1Y': 12, '2Y': 24, '3Y': 36, '5Y': 60, '10Y': 120 };

function sliceSeriesByRange(series, range) {
  if (!range || range === 'MAX' || !RANGE_MONTHS[range] || !series.points || series.points.length <= 4) {
    return series;
  }
  const latestM = parseDateMonths(series.points[series.points.length - 1].date);
  if (latestM === null) return series;
  const cutoff = latestM - RANGE_MONTHS[range];
  const filtered = series.points.filter((p) => {
    const pm = parseDateMonths(p.date);
    return pm === null || pm >= cutoff;
  });
  if (filtered.length < 3) return { ...series, points: series.points.slice(-Math.min(4, series.points.length)) };
  return { ...series, points: filtered };
}

export const BOC_PIVOTS = [
  { date: '2020-03', label: 'BoC 0.25%' },
  { date: '2022-03', label: 'Lift-off' },
  { date: '2023-07', label: '5.00% Peak' },
  { date: '2024-06', label: '1st Cut' },
  { date: '2026-12', label: '2.75% Hike' },
];

function appendPivotMarkers(svg, dates, xOf, pad, plotH) {
  if (!Array.isArray(dates) || dates.length < 2) return;
  const dateMonths = dates.map((d) => parseDateMonths(d));
  let lastLabelX = -999;

  for (const pivot of BOC_PIVOTS) {
    const targetM = parseDateMonths(pivot.date);
    if (targetM === null) continue;
    let bestIdx = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < dateMonths.length; i++) {
      const m = dateMonths[i];
      if (m === null) continue;
      const diff = Math.abs(m - targetM);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx === -1 || bestDiff > 2) continue;

    const px = xOf(bestIdx);
    svg.append(
      el('line', {
        x1: px.toFixed(1),
        x2: px.toFixed(1),
        y1: pad.top,
        y2: pad.top + plotH,
        stroke: 'var(--crimson)',
        'stroke-width': '1.1',
        'stroke-dasharray': '2 3',
        opacity: '0.52',
      })
    );

    if (px - lastLabelX >= 56) {
      svg.append(
        el(
          'text',
          {
            x: px.toFixed(1),
            y: (pad.top - 5).toFixed(1),
            'text-anchor': px > 580 ? 'end' : px < 90 ? 'start' : 'middle',
            class: 'chart-pivot-label',
          },
          pivot.label
        )
      );
      lastLabelX = px;
    }
  }
}

export function renderTimeSeriesChart(container, config) {
  container.innerHTML = '';
  const {
    seriesList = [],
    type = 'line',
    unit = '',
    targetLine = null,
    targetBand = null,
    recessionBands = [{ start: '2020-02', end: '2020-05', label: '2020 Shock' }],
    showPivots = false,
    range = 'MAX',
    scale = {},
    height = 260,
  } = config;

  const validSeries = seriesList
    .filter((s) => s && Array.isArray(s.points) && s.points.length > 0)
    .map((s) => sliceSeriesByRange(s, range));
  if (validSeries.length === 0) {
    container.textContent = 'No data available.';
    return null;
  }

  // Detect mixed YYYY-MM and YYYY-MM-DD monthly series so all multi-series align cleanly
  const hasShortMonthly = validSeries.some((s) =>
    s.points.some((p) => typeof p.date === 'string' && /^\d{4}-\d{2}$/.test(p.date))
  );
  const monthlyMode = validSeries.length > 1 && hasShortMonthly;

  const W = 640;
  const H = height;
  const pad = { top: 20, right: 20, bottom: 36, left: 52 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const basePoints = validSeries.reduce((a, b) => (b.points.length > a.length ? b.points : a), []);
  const dates = basePoints.map((p) => dateKey(p.date, monthlyMode));
  const allVals = validSeries.flatMap((s) => s.points.map((p) => p.value));
  if (targetLine && Number.isFinite(targetLine.value)) allVals.push(targetLine.value);
  if (targetBand && Number.isFinite(targetBand.min) && Number.isFinite(targetBand.max)) {
    allVals.push(targetBand.min, targetBand.max);
  }
  if (type === 'bar') allVals.push(0);

  const { yMin, yMax, ticks } = niceBounds(allVals, scale);
  const ySpan = yMax - yMin || 1;

  const xOf = (idx) => {
    if (dates.length <= 1) return pad.left + plotW / 2;
    if (type === 'bar') {
      const slot = plotW / dates.length;
      return pad.left + slot * idx + slot / 2;
    }
    return pad.left + (idx / (dates.length - 1)) * plotW;
  };
  const yOf = (val) => pad.top + plotH - ((val - yMin) / ySpan) * plotH;

  const wrap = document.createElement('div');
  wrap.className = 'chart-svg-wrap';

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'chart-svg',
    role: 'img',
    'aria-label': config.ariaLabel || 'Canadian macroeconomic chart',
  });

  const defs = el('defs');
  svg.append(defs);

  // Optional Canadian recession/shock shading bands when plotted span intersects
  if (Array.isArray(recessionBands) && dates.length > 1) {
    const dateMonths = dates.map((d) => parseDateMonths(d));
    for (const band of recessionBands) {
      const bStart = parseDateMonths(band.start);
      const bEnd = parseDateMonths(band.end);
      if (bStart === null || bEnd === null) continue;
      let firstIdx = -1;
      let lastIdx = -1;
      for (let i = 0; i < dateMonths.length; i++) {
        const m = dateMonths[i];
        if (m !== null && m >= bStart && m <= bEnd) {
          if (firstIdx === -1) firstIdx = i;
          lastIdx = i;
        }
      }
      if (firstIdx !== -1 && lastIdx >= firstIdx) {
        const x1 = xOf(firstIdx);
        const x2 = Math.max(x1 + 10, xOf(lastIdx));
        svg.append(
          el('rect', {
            x: x1.toFixed(1),
            y: pad.top,
            width: (x2 - x1).toFixed(1),
            height: plotH,
            fill: 'var(--ink-faint)',
            'fill-opacity': '0.11',
          })
        );
        if (band.label) {
          svg.append(
            el(
              'text',
              {
                x: ((x1 + x2) / 2).toFixed(1),
                y: (pad.top + 11).toFixed(1),
                'text-anchor': 'middle',
                class: 'chart-axis-text',
                style: 'font-size:9px;opacity:0.75;',
              },
              band.label
            )
          );
        }
      }
    }
  }

  // Neutral-slate target band shading so it never clashes with crimson/green/amber lines
  if (targetBand && Number.isFinite(targetBand.min) && Number.isFinite(targetBand.max)) {
    const topB = yOf(Math.min(yMax, targetBand.max));
    const botB = yOf(Math.max(yMin, targetBand.min));
    if (botB > topB) {
      svg.append(
        el('rect', {
          x: pad.left,
          y: topB.toFixed(1),
          width: plotW,
          height: (botB - topB).toFixed(1),
          fill: 'var(--ink)',
          'fill-opacity': '0.035',
        })
      );
    }
  }

  // Grid lines & Y-axis labels
  for (const t of ticks) {
    const y = yOf(t);
    svg.append(
      el('line', {
        x1: pad.left,
        x2: W - pad.right,
        y1: y.toFixed(1),
        y2: y.toFixed(1),
        stroke: 'var(--chart-grid)',
        'stroke-width': t === 0 ? '1.3' : '1',
        'stroke-dasharray': t === 0 ? null : '3 3',
        'data-export-grid': '1',
      })
    );
    const labelStr = Math.abs(t) >= 100 ? String(Math.round(t)) : Number(t.toFixed(2)).toString();
    svg.append(
      el(
        'text',
        {
          x: pad.left - 9,
          y: (y + 4).toFixed(1),
          'text-anchor': 'end',
          class: 'chart-axis-text',
          'data-export-axis': '1',
        },
        labelStr
      )
    );
  }

  // Optional target reference line
  if (targetLine && Number.isFinite(targetLine.value) && targetLine.value >= yMin && targetLine.value <= yMax) {
    const ty = yOf(targetLine.value);
    svg.append(
      el('line', {
        x1: pad.left,
        x2: W - pad.right,
        y1: ty.toFixed(1),
        y2: ty.toFixed(1),
        stroke: 'var(--ink-faint)',
        'stroke-width': '1.3',
        'stroke-dasharray': '5 4',
      })
    );
    svg.append(
      el(
        'text',
        {
          x: W - pad.right - 4,
          y: (ty - 6).toFixed(1),
          'text-anchor': 'end',
          class: 'chart-target-label',
        },
        targetLine.label || `Target ${targetLine.value}%`
      )
    );
  }

  // Optional Bank of Canada policy pivot markers
  if (showPivots) {
    appendPivotMarkers(svg, dates, xOf, pad, plotH);
  }

  // X-axis labels
  const maxXLabels = Math.min(6, dates.length);
  const stepX = Math.max(1, Math.floor((dates.length - 1) / Math.max(1, maxXLabels - 1)));
  for (let i = 0; i < dates.length; i += stepX) {
    svg.append(
      el(
        'text',
        {
          x: xOf(i).toFixed(1),
          y: H - 10,
          'text-anchor': i === 0 ? 'start' : i >= dates.length - stepX ? 'end' : 'middle',
          class: 'chart-axis-text',
          'data-export-axis': '1',
        },
        dates[i]
      )
    );
  }

  const hoverDots = [];

  if (type === 'bar') {
    const s = validSeries[0];
    const zeroY = yOf(0);
    const barW = Math.max(3, Math.min(26, (plotW / dates.length) * 0.68));
    s.points.forEach((p, idx) => {
      const cx = xOf(idx);
      const py = yOf(p.value);
      const topY = Math.min(py, zeroY);
      const barH = Math.max(2, Math.abs(py - zeroY));
      const fill = p.value >= 0 ? '#22c55e' : '#ef4444';
      svg.append(
        el('rect', {
          x: (cx - barW / 2).toFixed(1),
          y: topY.toFixed(1),
          width: barW.toFixed(1),
          height: barH.toFixed(1),
          rx: '2',
          fill,
          'fill-opacity': '0.88',
          class: 'chart-bar-anim',
          style: `animation-delay: ${Math.min(idx * 22, 340)}ms; transform-origin: ${cx.toFixed(1)}px ${zeroY.toFixed(1)}px;`,
        })
      );
    });
  } else {
    const baselineY = (pad.top + plotH).toFixed(1);

    // Subtle, non-clashing area gradients under curves:
    // Single-series gets a crisp tonal wash; multi-series keeps area subtle so all lines pop cleanly
    validSeries.forEach((s, sIdx) => {
      const byDate = new Map(s.points.map((p) => [dateKey(p.date, monthlyMode), p.value]));
      const pts = [];
      dates.forEach((d, idx) => {
        if (byDate.has(d)) pts.push([xOf(idx), yOf(byDate.get(d))]);
      });
      if (pts.length < 2) return;

      const dStr = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
      const gId = `area-${++uidCounter}`;
      const isPrimary = sIdx === 0;
      const topOpacity = validSeries.length === 1 ? '0.20' : isPrimary ? '0.14' : '0.07';
      const midOpacity = validSeries.length === 1 ? '0.06' : isPrimary ? '0.04' : '0.015';

      const grad = el('linearGradient', { id: gId, x1: '0', y1: '0', x2: '0', y2: '1' });
      grad.append(
        el('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': topOpacity }),
        el('stop', { offset: '62%', 'stop-color': s.color, 'stop-opacity': midOpacity }),
        el('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': '0.0' })
      );
      defs.append(grad);

      const areaD = `${dStr} L ${pts[pts.length - 1][0].toFixed(1)} ${baselineY} L ${pts[0][0].toFixed(1)} ${baselineY} Z`;
      svg.append(el('path', { d: areaD, fill: `url(#${gId})`, class: 'chart-area-anim' }));
    });

    // Draw crisp lines and endpoints on top of area fills
    validSeries.forEach((s, sIdx) => {
      const byDate = new Map(s.points.map((p) => [dateKey(p.date, monthlyMode), p.value]));
      const pts = [];
      dates.forEach((d, idx) => {
        if (byDate.has(d)) pts.push([xOf(idx), yOf(byDate.get(d))]);
      });
      if (pts.length === 0) return;

      const dStr = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
      svg.append(
        el('path', {
          d: dStr,
          fill: 'none',
          stroke: s.color,
          'stroke-width': sIdx === 0 ? '2.7' : '2.1',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          class: 'chart-line-anim',
        })
      );

      if (pts.length <= 14) {
        pts.forEach(([x, y]) => {
          svg.append(
            el('circle', {
              cx: x.toFixed(1),
              cy: y.toFixed(1),
              r: sIdx === 0 ? '3' : '2.3',
              fill: 'var(--surface)',
              stroke: s.color,
              'stroke-width': '1.8',
            })
          );
        });
      }

      const last = pts[pts.length - 1];
      svg.append(
        el('circle', {
          cx: last[0].toFixed(1),
          cy: last[1].toFixed(1),
          r: '4.4',
          fill: s.color,
          stroke: 'var(--surface)',
          'stroke-width': '1.6',
        })
      );

      const hDot = el('circle', {
        cx: '0',
        cy: '0',
        r: '5',
        fill: s.color,
        stroke: 'var(--surface)',
        'stroke-width': '2',
        opacity: '0',
      });
      svg.append(hDot);
      hoverDots.push({ series: s, dot: hDot, byDate });
    });
  }

  // Hover crosshair & tooltip
  const hoverLine = el('line', {
    x1: 0,
    x2: 0,
    y1: pad.top,
    y2: pad.top + plotH,
    stroke: 'var(--ink-faint)',
    'stroke-width': '1.2',
    'stroke-dasharray': '3 3',
    opacity: '0',
  });
  svg.append(hoverLine);

  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.hidden = true;

  const hitRect = el('rect', {
    x: pad.left,
    y: pad.top,
    width: plotW,
    height: plotH,
    fill: 'transparent',
    style: 'cursor: crosshair;',
  });

  hitRect.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const norm = Math.min(1, Math.max(0, (relX - pad.left) / plotW));
    const idx = Math.round(norm * (dates.length - 1));
    const date = dates[idx];
    const cx = xOf(idx);

    hoverLine.setAttribute('x1', cx.toFixed(1));
    hoverLine.setAttribute('x2', cx.toFixed(1));
    hoverLine.setAttribute('opacity', '0.9');

    tooltip.hidden = false;
    tooltip.innerHTML = '';
    const dateEl = document.createElement('div');
    dateEl.className = 'tt-date';
    dateEl.textContent = date;
    tooltip.append(dateEl);

    validSeries.forEach((s, sIdx) => {
      const hd = hoverDots[sIdx];
      const val = hd ? hd.byDate.get(date) : s.points.find((p) => dateKey(p.date, monthlyMode) === date)?.value;
      if (val === undefined) {
        if (hd) hd.dot.setAttribute('opacity', '0');
        return;
      }
      if (hd) {
        hd.dot.setAttribute('cx', cx.toFixed(1));
        hd.dot.setAttribute('cy', yOf(val).toFixed(1));
        hd.dot.setAttribute('opacity', '1');
      }
      const row = document.createElement('div');
      row.className = 'tt-row';
      const dot = document.createElement('span');
      dot.className = 'tt-dot';
      dot.style.background = s.color;
      const lbl = document.createElement('span');
      lbl.textContent = `${s.name}: `;
      const strong = document.createElement('strong');
      strong.textContent = `${val}${unit ? ` ${unit}` : ''}`;
      row.append(dot, lbl, strong);
      tooltip.append(row);
    });

    const pctX = (cx / W) * 100;
    tooltip.style.left = pctX > 62 ? `calc(${pctX}% - 185px)` : `calc(${pctX}% + 12px)`;
    tooltip.style.top = '12px';
  });

  hitRect.addEventListener('pointerleave', () => {
    hoverLine.setAttribute('opacity', '0');
    hoverDots.forEach(({ dot }) => dot.setAttribute('opacity', '0'));
    tooltip.hidden = true;
  });

  svg.append(hitRect);
  wrap.append(svg, tooltip);
  container.append(wrap);
  return svg;
}

export function renderYieldCurveChart(container, yc) {
  container.innerHTML = '';
  if (!yc || !yc.tenors) return null;
  const seriesList = [
    {
      name: 'Latest (Dec 2026)',
      color: '#ef4444',
      points: yc.tenors.map((t, i) => ({ date: t, value: yc.latest[i] })),
    },
    {
      name: '1 Month Ago',
      color: '#38bdf8',
      points: yc.tenors.map((t, i) => ({ date: t, value: yc.monthAgo[i] })),
    },
    {
      name: 'End of 2025',
      color: '#94a3b8',
      points: yc.tenors.map((t, i) => ({ date: t, value: yc.yearEnd2025[i] })),
    },
  ];
  return renderTimeSeriesChart(container, {
    seriesList,
    type: 'line',
    unit: '%',
    height: 260,
    ariaLabel: 'Government of Canada Benchmark Yield Curve',
  });
}

function pearsonCorrelation(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 0 ? num / denom : null;
}

export function renderDualAxisChart(container, config) {
  container.innerHTML = '';
  const {
    seriesA,
    seriesB,
    range = 'MAX',
    showPivots = false,
    height = 285,
    ariaLabel = 'Dual-axis Canadian macroeconomic comparison',
  } = config;

  if (!seriesA?.points?.length || !seriesB?.points?.length) {
    container.textContent = 'Select two series with valid observations.';
    return { svg: null, stats: { r: null, n: 0, spanLabel: '—', spreadText: '—' } };
  }

  const sA = sliceSeriesByRange(seriesA, range);
  const sB = sliceSeriesByRange(seriesB, range);
  const colorA = '#ef4444';
  const colorB = '#38bdf8';

  const mapA = new Map(sA.points.map((p) => [dateKey(p.date, true), p.value]));
  const mapB = new Map(sB.points.map((p) => [dateKey(p.date, true), p.value]));
  const dates = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort((a, b) => a.localeCompare(b));

  if (dates.length < 2) {
    container.textContent = 'Not enough observations to compare.';
    return { svg: null, stats: { r: null, n: 0, spanLabel: '—', spreadText: '—' } };
  }

  const sharedXs = [];
  const sharedYs = [];
  let lastSharedA = null;
  let lastSharedB = null;
  for (const d of dates) {
    if (mapA.has(d) && mapB.has(d)) {
      const va = mapA.get(d);
      const vb = mapB.get(d);
      sharedXs.push(va);
      sharedYs.push(vb);
      lastSharedA = va;
      lastSharedB = vb;
    }
  }

  const r = pearsonCorrelation(sharedXs, sharedYs);
  const spanLabel = `${dates[0]} → ${dates[dates.length - 1]}`;
  let spreadText = '—';
  if (lastSharedA !== null && lastSharedB !== null) {
    if (seriesA.unit === '%' && seriesB.unit === '%') {
      const diff = lastSharedA - lastSharedB;
      spreadText = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} pp`;
    } else {
      spreadText = `${lastSharedA} ${seriesA.unit} vs ${lastSharedB} ${seriesB.unit}`;
    }
  }

  const W = 680;
  const H = height;
  const pad = { top: 24, right: 56, bottom: 36, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const bA = niceBounds(Array.from(mapA.values()));
  const bB = niceBounds(Array.from(mapB.values()));
  const spanA = bA.yMax - bA.yMin || 1;
  const spanB = bB.yMax - bB.yMin || 1;

  const xOf = (idx) => pad.left + (idx / (dates.length - 1)) * plotW;
  const yOfA = (v) => pad.top + plotH - ((v - bA.yMin) / spanA) * plotH;
  const yOfB = (v) => pad.top + plotH - ((v - bB.yMin) / spanB) * plotH;

  const wrap = document.createElement('div');
  wrap.className = 'chart-svg-wrap';

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'chart-svg',
    role: 'img',
    'aria-label': ariaLabel,
  });

  const defs = el('defs');
  svg.append(defs);

  // Horizontal grid + Left Y-axis (Series A)
  for (const t of bA.ticks) {
    const y = yOfA(t);
    svg.append(
      el('line', {
        x1: pad.left,
        x2: W - pad.right,
        y1: y.toFixed(1),
        y2: y.toFixed(1),
        stroke: 'var(--chart-grid)',
        'stroke-width': t === 0 ? '1.2' : '1',
        'stroke-dasharray': t === 0 ? null : '3 3',
        'data-export-grid': '1',
      })
    );
    const lbl = Math.abs(t) >= 100 ? String(Math.round(t)) : Number(t.toFixed(2)).toString();
    svg.append(
      el(
        'text',
        {
          x: pad.left - 9,
          y: (y + 4).toFixed(1),
          'text-anchor': 'end',
          class: 'chart-axis-text',
          style: `fill:${colorA};`,
        },
        lbl
      )
    );
  }

  // Right Y-axis (Series B)
  for (const t of bB.ticks) {
    const y = yOfB(t);
    const lbl = Math.abs(t) >= 100 ? String(Math.round(t)) : Number(t.toFixed(2)).toString();
    svg.append(
      el(
        'text',
        {
          x: W - pad.right + 9,
          y: (y + 4).toFixed(1),
          'text-anchor': 'start',
          class: 'chart-axis-text',
          style: `fill:${colorB};`,
        },
        lbl
      )
    );
  }

  if (showPivots) {
    appendPivotMarkers(svg, dates, xOf, pad, plotH);
  }

  // X-axis labels
  const maxXLabels = Math.min(6, dates.length);
  const stepX = Math.max(1, Math.floor((dates.length - 1) / Math.max(1, maxXLabels - 1)));
  for (let i = 0; i < dates.length; i += stepX) {
    svg.append(
      el(
        'text',
        {
          x: xOf(i).toFixed(1),
          y: H - 10,
          'text-anchor': i === 0 ? 'start' : i >= dates.length - stepX ? 'end' : 'middle',
          class: 'chart-axis-text',
        },
        dates[i]
      )
    );
  }

  const ptsA = [];
  const ptsB = [];
  dates.forEach((d, idx) => {
    if (mapA.has(d)) ptsA.push([xOf(idx), yOfA(mapA.get(d))]);
    if (mapB.has(d)) ptsB.push([xOf(idx), yOfB(mapB.get(d))]);
  });

  const drawCurve = (pts, color, withArea) => {
    if (pts.length < 2) return;
    const dStr = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    if (withArea) {
      const gId = `dual-area-${++uidCounter}`;
      const grad = el('linearGradient', { id: gId, x1: '0', y1: '0', x2: '0', y2: '1' });
      grad.append(
        el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.13' }),
        el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.0' })
      );
      defs.append(grad);
      const baseY = (pad.top + plotH).toFixed(1);
      svg.append(
        el('path', {
          d: `${dStr} L ${pts[pts.length - 1][0].toFixed(1)} ${baseY} L ${pts[0][0].toFixed(1)} ${baseY} Z`,
          fill: `url(#${gId})`,
          class: 'chart-area-anim',
        })
      );
    }
    svg.append(
      el('path', {
        d: dStr,
        fill: 'none',
        stroke: color,
        'stroke-width': '2.5',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        class: 'chart-line-anim',
      })
    );
    const last = pts[pts.length - 1];
    svg.append(
      el('circle', {
        cx: last[0].toFixed(1),
        cy: last[1].toFixed(1),
        r: '4.2',
        fill: color,
        stroke: 'var(--surface)',
        'stroke-width': '1.6',
      })
    );
  };

  drawCurve(ptsA, colorA, true);
  drawCurve(ptsB, colorB, false);

  const hoverLine = el('line', {
    x1: 0,
    x2: 0,
    y1: pad.top,
    y2: pad.top + plotH,
    stroke: 'var(--ink-faint)',
    'stroke-width': '1.2',
    'stroke-dasharray': '3 3',
    opacity: '0',
  });
  const dotA = el('circle', { cx: 0, cy: 0, r: '5', fill: colorA, stroke: 'var(--surface)', 'stroke-width': '2', opacity: '0' });
  const dotB = el('circle', { cx: 0, cy: 0, r: '5', fill: colorB, stroke: 'var(--surface)', 'stroke-width': '2', opacity: '0' });
  svg.append(hoverLine, dotA, dotB);

  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.hidden = true;

  const hitRect = el('rect', {
    x: pad.left,
    y: pad.top,
    width: plotW,
    height: plotH,
    fill: 'transparent',
    style: 'cursor: crosshair;',
  });

  hitRect.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const norm = Math.min(1, Math.max(0, (relX - pad.left) / plotW));
    const idx = Math.round(norm * (dates.length - 1));
    const d = dates[idx];
    const cx = xOf(idx);

    hoverLine.setAttribute('x1', cx.toFixed(1));
    hoverLine.setAttribute('x2', cx.toFixed(1));
    hoverLine.setAttribute('opacity', '0.9');

    tooltip.hidden = false;
    tooltip.innerHTML = '';
    const dateEl = document.createElement('div');
    dateEl.className = 'tt-date';
    dateEl.textContent = d;
    tooltip.append(dateEl);

    const addRow = (name, val, unit, color, dotEl, yFn) => {
      if (val === undefined) {
        dotEl.setAttribute('opacity', '0');
        return;
      }
      dotEl.setAttribute('cx', cx.toFixed(1));
      dotEl.setAttribute('cy', yFn(val).toFixed(1));
      dotEl.setAttribute('opacity', '1');
      const row = document.createElement('div');
      row.className = 'tt-row';
      const sw = document.createElement('span');
      sw.className = 'tt-dot';
      sw.style.background = color;
      const lbl = document.createElement('span');
      lbl.textContent = `${name}: `;
      const strong = document.createElement('strong');
      strong.textContent = `${val}${unit ? ` ${unit}` : ''}`;
      row.append(sw, lbl, strong);
      tooltip.append(row);
    };

    addRow(seriesA.name, mapA.get(d), seriesA.unit, colorA, dotA, yOfA);
    addRow(seriesB.name, mapB.get(d), seriesB.unit, colorB, dotB, yOfB);

    const pctX = (cx / W) * 100;
    tooltip.style.left = pctX > 58 ? `calc(${pctX}% - 205px)` : `calc(${pctX}% + 12px)`;
    tooltip.style.top = '12px';
  });

  hitRect.addEventListener('pointerleave', () => {
    hoverLine.setAttribute('opacity', '0');
    dotA.setAttribute('opacity', '0');
    dotB.setAttribute('opacity', '0');
    tooltip.hidden = true;
  });

  svg.append(hitRect);
  wrap.append(svg, tooltip);
  container.append(wrap);
  return { svg, stats: { r, n: sharedXs.length, spanLabel, spreadText } };
}
