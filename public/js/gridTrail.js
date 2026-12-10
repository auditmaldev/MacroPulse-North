/**
 * MacroPulse North — 20x20px disappearing grid-square pointer trail.
 * - Layered behind content (z-index: 0) on the open background grid
 * - Ignores cards, dropdown menus, searchbars, buttons, inputs, tables, and text
 * - Resets interpolation anchor across excluded elements so no bridge is drawn
 * - Respects prefers-reduced-motion and auto-pauses when idle
 */

const CELL_SIZE = 20;
const FADE_MS = 650;
const EXCLUDE_SELECTOR = [
  '.box',
  '.kpi-matrix',
  '.kpi-cell',
  '.briefs-grid',
  '.panel-card',
  '.ticker-bar',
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
  let lastPt = null;
  const activeCells = new Map();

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

  function addCell(clientX, clientY, now) {
    const col = Math.floor(clientX / CELL_SIZE);
    const row = Math.floor((clientY + window.scrollY) / CELL_SIZE);
    activeCells.set(`${col},${row}`, { col, row, born: now });
  }

  function startLoop() {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(render);
  }

  function render(now) {
    ctx.clearRect(0, 0, width, height);
    const isDark = document.documentElement.dataset.theme === 'dark';
    const scrollY = window.scrollY;

    for (const [key, cell] of activeCells.entries()) {
      const age = now - cell.born;
      if (age >= FADE_MS) {
        activeCells.delete(key);
        continue;
      }
      const alpha = (1 - age / FADE_MS) ** 1.5;
      const x = cell.col * CELL_SIZE;
      const y = cell.row * CELL_SIZE - scrollY;
      if (y < -CELL_SIZE || y > height + CELL_SIZE) continue;

      const ratio = Math.min(1, Math.max(0, x / Math.max(width, 1)));
      if (isDark) {
        // Crimson red to crisp silver-white glow on obsidian black
        const r = Math.round(225 * (1 - ratio) + 255 * ratio);
        const g = Math.round(29 * (1 - ratio) + 255 * ratio);
        const b = Math.round(72 * (1 - ratio) + 255 * ratio);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.22).toFixed(3)})`;
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(3)})`;
      } else {
        // Crimson red to slate-black glow on crisp white
        const r = Math.round(220 * (1 - ratio) + 15 * ratio);
        const g = Math.round(38 * (1 - ratio) + 23 * ratio);
        const b = Math.round(38 * (1 - ratio) + 42 * ratio);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.14).toFixed(3)})`;
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.28).toFixed(3)})`;
      }

      ctx.fillRect(x + 1, y + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 1.5, y + 1.5, CELL_SIZE - 3, CELL_SIZE - 3);
    }

    if (activeCells.size > 0) {
      rafId = requestAnimationFrame(render);
    } else {
      rafId = null;
    }
  }

  function onPointerMove(e) {
    if (reducedMotion.matches) return;
    const target = e.target;
    if (target && typeof target.closest === 'function' && target.closest(EXCLUDE_SELECTOR)) {
      lastPt = null;
      return;
    }

    const now = performance.now();
    const pt = { x: e.clientX, y: e.clientY };

    if (lastPt) {
      const dx = pt.x - lastPt.x;
      const dy = pt.y - lastPt.y;
      const dist = Math.hypot(dx, dy);
      const steps = Math.min(20, Math.max(1, Math.ceil(dist / (CELL_SIZE * 0.6))));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        addCell(lastPt.x + dx * t, lastPt.y + dy * t, now);
      }
    } else {
      addCell(pt.x, pt.y, now);
    }

    lastPt = pt;
    startLoop();
  }

  function onPointerLeave() {
    lastPt = null;
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerleave', onPointerLeave, { passive: true });
}
