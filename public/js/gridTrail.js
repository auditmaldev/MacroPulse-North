/**
 * MacroPulse North — Kinetic Aurora Ripple Pointer Trail.
 * Replaces the old grid-square trail with soft expanding crimson-and-white
 * luminous rings/orbs on the open background canvas.
 * - Layered behind content (z-index: 0)
 * - Ignores cards, boxes, dropdowns, searchbars, buttons, inputs, tables, and text
 * - Respects prefers-reduced-motion and auto-pauses when idle
 */

const FADE_MS = 720;
const EXCLUDE_SELECTOR = [
  '.box',
  '.kpi-grid',
  '.kpi-card',
  '.briefs-grid',
  '.panel-card',
  '.ticker-bar',
  '.scroll-rail',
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
  let lastEmit = 0;
  const ripples = [];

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

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      const age = now - rp.born;
      if (age >= FADE_MS) {
        ripples.splice(i, 1);
        continue;
      }
      const p = age / FADE_MS;
      const ease = 1 - (1 - p) ** 3;
      const alpha = (1 - p) ** 1.6;
      const radius = 8 + ease * 36;

      // Soft luminous orb
      const grad = ctx.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, radius);
      if (isDark) {
        grad.addColorStop(0, `rgba(239, 68, 68, ${(alpha * 0.24).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(255, 255, 255, ${(alpha * 0.08).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      } else {
        grad.addColorStop(0, `rgba(220, 38, 38, ${(alpha * 0.16).toFixed(3)})`);
        grad.addColorStop(0.6, `rgba(10, 10, 12, ${(alpha * 0.04).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Thin expanding ring
      ctx.strokeStyle = isDark
        ? `rgba(255, 255, 255, ${(alpha * 0.16).toFixed(3)})`
        : `rgba(220, 38, 38, ${(alpha * 0.18).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, radius * 0.72, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (ripples.length > 0) {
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
    if (now - lastEmit < 28) return;
    lastEmit = now;

    ripples.push({ x: e.clientX, y: e.clientY, born: now });
    if (ripples.length > 28) ripples.shift();
    startLoop();
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
}
