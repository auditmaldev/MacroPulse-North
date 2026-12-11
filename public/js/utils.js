/**
 * MacroPulse North shared utilities — XSS escaping, CSV/PNG exports, toasts.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeTone(tone) {
  return ['pos', 'neg', 'warn', 'neutral'].includes(tone) ? tone : 'neutral';
}

export function sanitizeColor(color, fallback = '#dc2626') {
  const s = String(color ?? '').trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s)) return s;
  if (/^var\(--[a-z0-9-]+\)$/.test(s)) return s;
  return fallback;
}

export function sanitizeFilename(name, fallback = 'macropulse-export') {
  const cleaned = String(name ?? '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return cleaned || fallback;
}

export function sanitizeExternalUrl(url) {
  try {
    const parsed = new URL(String(url ?? '').trim());
    if (parsed.protocol === 'https:') return parsed.href;
  } catch (_) {
    // Reject invalid or non-HTTPS URLs
  }
  return null;
}

export function downloadCsv(filename, headers, rows) {
  const escapeCell = (val) => {
    let s = String(val ?? '');
    // Neutralize CSV formula injection (DDE / Excel) while preserving pure signed numbers
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) {
      s = `'${s}`;
    }
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [headers.map(escapeCell).join(',')];
  for (const r of rows) {
    lines.push(r.map(escapeCell).join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeFilename(filename, 'macropulse-data.csv');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * High-DPI 2x PNG export directly from an inline SVG chart element.
 * Resolves CSS custom properties so exported PNGs render cleanly in both themes.
 */
export function exportSvgToPng(svgEl, { filename, title, subtitle, source, isDark }) {
  if (!svgEl) return;
  const vb = svgEl.viewBox.baseVal;
  const w = vb && vb.width ? vb.width : svgEl.clientWidth || 640;
  const h = vb && vb.height ? vb.height : svgEl.clientHeight || 280;

  const padX = 28;
  const headerH = 56;
  const footerH = 32;
  const totalW = w + padX * 2;
  const totalH = h + headerH + footerH;
  const scale = 2;

  const clone = svgEl.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));

  const computed = getComputedStyle(document.documentElement);
  const cssVar = (name, fallback) => computed.getPropertyValue(name).trim() || fallback;
  const bg = isDark ? '#121216' : '#ffffff';
  const fg = isDark ? '#f8f8fb' : '#0c0c0f';
  const muted = cssVar('--ink-faint', isDark ? '#7e7e8c' : '#6b6b76');
  const gridColor = cssVar('--chart-grid', isDark ? '#272732' : '#dcdcd6');

  const varMap = {
    'var(--surface)': bg,
    'var(--ink)': fg,
    'var(--ink-faint)': muted,
    'var(--chart-grid)': gridColor,
    'var(--crimson)': cssVar('--crimson', isDark ? '#ef4444' : '#dc2626'),
    'var(--green)': cssVar('--green', isDark ? '#22c55e' : '#15803d'),
  };

  clone.querySelectorAll('[data-export-grid]').forEach((el) => el.setAttribute('stroke', gridColor));
  clone.querySelectorAll('[data-export-axis]').forEach((el) => el.setAttribute('fill', muted));
  clone.querySelectorAll('.chart-axis-text').forEach((el) => {
    if (!el.getAttribute('style')) el.setAttribute('fill', muted);
    el.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace');
    el.setAttribute('font-size', '11px');
  });
  clone.querySelectorAll('.chart-pivot-label').forEach((el) => {
    el.setAttribute('fill', varMap['var(--crimson)']);
    el.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace');
    el.setAttribute('font-size', '9px');
    el.setAttribute('font-weight', '700');
  });
  clone.querySelectorAll('.chart-target-label').forEach((el) => {
    el.setAttribute('fill', varMap['var(--green)']);
    el.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace');
    el.setAttribute('font-size', '11px');
    el.setAttribute('font-weight', '700');
  });

  let svgString = new XMLSerializer().serializeToString(clone);
  for (const [token, resolved] of Object.entries(varMap)) {
    svgString = svgString.split(token).join(resolved);
  }
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = totalW * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, totalW, totalH);

    ctx.fillStyle = fg;
    ctx.font = '600 16px -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
    ctx.fillText(title || 'MacroPulse North Chart', padX, 28);

    if (subtitle) {
      ctx.fillStyle = muted;
      ctx.font = '400 12px -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
      ctx.fillText(subtitle, padX, 46);
    }

    ctx.drawImage(img, padX, headerH, w, h);

    ctx.fillStyle = muted;
    ctx.font = '400 11px -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
    ctx.fillText(`Source: ${source || 'Statistics Canada / Bank of Canada'}`, padX, totalH - 12);
    ctx.textAlign = 'right';
    ctx.fillText('MacroPulse North · Canadian Macro Terminal', totalW - padX, totalH - 12);

    URL.revokeObjectURL(url);
    canvas.toBlob((pngBlob) => {
      if (!pngBlob) return;
      const dlUrl = URL.createObjectURL(pngBlob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = sanitizeFilename(filename, 'macropulse-north-chart.png');
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
    }, 'image/png');
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

export function showToast(message) {
  const container = document.getElementById('toast-region');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  requestAnimationFrame(() => el.classList.add('toast-visible'));
  setTimeout(() => {
    el.classList.remove('toast-visible');
    setTimeout(() => el.remove(), 260);
  }, 2400);
}
