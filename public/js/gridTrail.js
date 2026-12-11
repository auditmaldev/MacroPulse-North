/**
 * MacroPulse North — Precision Dot-Matrix Illumination Trail.
 * Aligns directly to the 24px x 24px CSS background dot grid and lights up
 * nearby background dots in crimson/white as the pointer moves, fading smoothly.
 * - Layered behind content (z-index: 0)
 * - Ignores cards, boxes, dropdowns, searchbars, buttons, inputs, tables, and text
 * - Respects prefers-reduced-motion and auto-pauses when idle
 */

const STEP = 24;
const FADE_MS = 680;
const INFLUENCE_RADIUS = 88;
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

  // Map of "gx,gy" -> { gx, gy, energy, born, isCore }
  const litDots = new Map();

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
    const scrollOffsetY = -(window.scrollY % STEP);

    for (const [key, dot] of litDots) {
      const age = now - dot.born;
      if (age >= FADE_MS) {
        litDots.delete(key);
        continue;
      }

      const t = 1 - age / FADE_MS;
      const intensity = dot.energy * (t * t);
      const sx = dot.gx;
      const sy = dot.gy + scrollOffsetY;

      if (sy < -STEP || sy > height + STEP) continue;

      const radius = 1.35 + intensity * 1.9;

      // Subtle micro-glow halo around illuminated background dot
      if (intensity > 0.12) {
        const haloR = radius * 3.4;
        const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, haloR);
        if (dot.isCore) {
          halo.addColorStop(0, `rgba(220, 38, 38, ${(intensity * (isDark ? 0.55 : 0.38)).toFixed(3)})`);
          halo.addColorStop(1, 'rgba(220, 38, 38, 0)');
        } else {
          halo.addColorStop(
            0,
            isDark
              ? `rgba(255, 255, 255, ${(intensity * 0.28).toFixed(3)})`
              : `rgba(220, 38, 38, ${(intensity * 0.22).toFixed(3)})`
          );
          halo.addColorStop(1, 'rgba(220, 38, 38, 0)');
        }
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp illuminated dot matching the CSS dot-matrix lattice
      if (dot.isCore) {
        ctx.fillStyle = isDark
          ? `rgba(239, 68, 68, ${Math.min(1, 0.28 + intensity * 0.72).toFixed(3)})`
          : `rgba(220, 38, 38, ${Math.min(1, 0.25 + intensity * 0.75).toFixed(3)})`;
      } else {
        ctx.fillStyle = isDark
          ? `rgba(248, 248, 251, ${(intensity * 0.65).toFixed(3)})`
          : `rgba(24, 24, 27, ${(intensity * 0.45).toFixed(3)})`;
      }

      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (litDots.size > 0) {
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
    const scrollOffsetY = -(window.scrollY % STEP);
    const px = e.clientX;
    const py = e.clientY - scrollOffsetY;

    const minCol = Math.floor((px - INFLUENCE_RADIUS) / STEP);
    const maxCol = Math.ceil((px + INFLUENCE_RADIUS) / STEP);
    const minRow = Math.floor((py - INFLUENCE_RADIUS) / STEP);
    const maxRow = Math.ceil((py + INFLUENCE_RADIUS) / STEP);

    for (let col = minCol; col <= maxCol; col++) {
      const gx = col * STEP + STEP / 2;
      for (let row = minRow; row <= maxRow; row++) {
        const gy = row * STEP + STEP / 2;
        const dist = Math.hypot(gx - px, gy - py);
        if (dist > INFLUENCE_RADIUS) continue;

        const norm = 1 - dist / INFLUENCE_RADIUS;
        const energy = norm * norm;
        const key = `${col},${row}`;
        const prev = litDots.get(key);
        const isCore = dist < INFLUENCE_RADIUS * 0.56;

        if (!prev || energy >= prev.energy * 0.75) {
          litDots.set(key, {
            gx,
            gy,
            energy: prev ? Math.max(prev.energy * 0.85, energy) : energy,
            born: now,
            isCore,
          });
        }
      }
    }

    if (litDots.size > 0) startLoop();
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
}
