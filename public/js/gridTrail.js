/**
 * MacroPulse North — Linear Oscilloscope Filament & Registration Tick Pointer Effect.
 * Fits the refined brutalist Canadian macro terminal aesthetic:
 * - Draws a crisp, tapering crimson-and-white vector pulse filament behind the pointer
 * - Leaves subtle architectural '+' registration ticks that fade cleanly
 * - Layered behind content (z-index: 0), ignores cards/buttons/inputs/text
 * - Respects prefers-reduced-motion and auto-pauses when idle
 */

const TRAIL_MS = 460;
const TICK_MS = 640;
const EXCLUDE_SELECTOR = [
  '.box',
  '.kpi-grid',
  '.kpi-card',
  '.briefs-grid',
  '.panel-card',
  '.ticker-bar',
  '.scroll-rail',
  '.rail-card',
  '.surprise-card',
  '.section-banner',
  '.search-trigger',
  '.topbar',
  '.nav-dropdown',
  '.dropdown-menu',
  '.modal-card',
  'button',
  'a',
  'input',
  'select',
  'table',
  'h1',
  'h2',
  'h3',
  'p',
].join(', ');

export function initGridTrail(canvasId = 'bg-grid-trail') {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reducedMotion.matches) return;

  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let rafId = null;
  let lastTickX = -999;
  let lastTickY = -999;

  const trail = [];
  const ticks = [];

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function startLoop() {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(render);
  }

  function render(now) {
    ctx.clearRect(0, 0, width, height);
    const isDark = document.documentElement.dataset.theme === 'dark';

    // Prune expired points
    while (trail.length > 0 && now - trail[0].born > TRAIL_MS) {
      trail.shift();
    }
    while (ticks.length > 0 && now - ticks[0].born > TICK_MS) {
      ticks.shift();
    }

    // 1. Draw subtle architectural '+' registration ticks
    for (let i = 0; i < ticks.length; i++) {
      const tk = ticks[i];
      const t = 1 - (now - tk.born) / TICK_MS;
      const alpha = t * t;
      const arm = 3.5 + (1 - t) * 2.5;

      ctx.strokeStyle = isDark
        ? `rgba(239, 68, 68, ${(alpha * 0.55).toFixed(3)})`
        : `rgba(220, 38, 38, ${(alpha * 0.45).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(tk.x - arm, tk.y);
      ctx.lineTo(tk.x + arm, tk.y);
      ctx.moveTo(tk.x, tk.y - arm);
      ctx.lineTo(tk.x, tk.y + arm);
      ctx.stroke();
    }

    // 2. Draw sleek tapering linear pulse filament
    if (trail.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < trail.length; i++) {
        const p0 = trail[i - 1];
        const p1 = trail[i];
        // Break stroke if pointer jumped across an excluded card
        if (Math.hypot(p1.x - p0.x, p1.y - p0.y) > 130) continue;

        const life = 1 - (now - p1.born) / TRAIL_MS;
        const progress = i / trail.length;
        const alpha = Math.max(0, life * progress);

        // Soft crimson outer filament
        ctx.strokeStyle = isDark
          ? `rgba(239, 68, 68, ${(alpha * 0.42).toFixed(3)})`
          : `rgba(220, 38, 38, ${(alpha * 0.34).toFixed(3)})`;
        ctx.lineWidth = 1.2 + progress * 2.6;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();

        // Crisp inner core line
        ctx.strokeStyle = isDark
          ? `rgba(255, 255, 255, ${(alpha * 0.5).toFixed(3)})`
          : `rgba(12, 12, 15, ${(alpha * 0.25).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }

      // Live pointer tip beacon dot
      const head = trail[trail.length - 1];
      const headLife = 1 - (now - head.born) / TRAIL_MS;
      if (headLife > 0.05) {
        ctx.fillStyle = isDark
          ? `rgba(239, 68, 68, ${(headLife * 0.9).toFixed(3)})`
          : `rgba(220, 38, 38, ${(headLife * 0.85).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (trail.length > 0 || ticks.length > 0) {
      rafId = requestAnimationFrame(render);
    } else {
      rafId = null;
    }
  }

  function onPointerMove(e) {
    if (reducedMotion.matches) return;
    const target = e.target;
    if (target && typeof target.closest === 'function' && target.closest(EXCLUDE_SELECTOR)) {
      return;
    }

    const now = performance.now();
    const x = e.clientX;
    const y = e.clientY;

    trail.push({ x, y, born: now });
    if (trail.length > 34) trail.shift();

    if (Math.hypot(x - lastTickX, y - lastTickY) >= 54) {
      lastTickX = x;
      lastTickY = y;
      ticks.push({ x, y, born: now });
      if (ticks.length > 18) ticks.shift();
    }

    startLoop();
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
}
