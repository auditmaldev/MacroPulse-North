/**
 * MacroPulse North — Localized Architectural Area Field Pointer Effect (No Trail).
 * Fits the brutalist Canadian macro terminal aesthetic:
 * - Soft radial atmospheric aura centered smoothly on the cursor
 * - Illuminates a stationary world-space architectural '+' calibration lattice
 *   within a localized circular area around the pointer (quadratic falloff)
 * - Zero trail or lingering tail; smoothly fades out when idle or off-window
 * - Layered behind cards (z-index: 0), respects prefers-reduced-motion
 */

const AREA_RADIUS = 230;
const LATTICE_STEP = 34;
const IDLE_FADE_MS = 2200;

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

  let targetX = -9999;
  let targetY = -9999;
  let currX = -9999;
  let currY = -9999;
  let targetIntensity = 0;
  let intensity = 0;
  let lastMoveTs = 0;
  let insideWindow = false;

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

    // Smoothly dim out if pointer leaves window or sits idle
    if (!insideWindow || now - lastMoveTs > IDLE_FADE_MS) {
      targetIntensity = 0;
    }

    // Smooth area tracking (no trail — single localized field)
    if (currX < -5000) {
      currX = targetX;
      currY = targetY;
    } else {
      currX += (targetX - currX) * 0.28;
      currY += (targetY - currY) * 0.28;
    }

    intensity += (targetIntensity - intensity) * 0.14;

    if (intensity > 0.008) {
      const isDark = document.documentElement.dataset.theme === 'dark';

      // 1. Soft radial atmospheric area glow
      const grad = ctx.createRadialGradient(currX, currY, 0, currX, currY, AREA_RADIUS);
      if (isDark) {
        grad.addColorStop(0, `rgba(239, 68, 68, ${(0.15 * intensity).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(225, 29, 72, ${(0.055 * intensity).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(225, 29, 72, 0)');
      } else {
        grad.addColorStop(0, `rgba(220, 38, 38, ${(0.10 * intensity).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(220, 38, 38, ${(0.035 * intensity).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(currX, currY, AREA_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      // 2. Stationary world-space architectural '+' lattice illuminated inside area
      const startCol = Math.max(0, Math.floor((currX - AREA_RADIUS) / LATTICE_STEP));
      const endCol = Math.min(Math.ceil(width / LATTICE_STEP), Math.ceil((currX + AREA_RADIUS) / LATTICE_STEP));
      const startRow = Math.max(0, Math.floor((currY - AREA_RADIUS) / LATTICE_STEP));
      const endRow = Math.min(Math.ceil(height / LATTICE_STEP), Math.ceil((currY + AREA_RADIUS) / LATTICE_STEP));

      ctx.lineWidth = 1.1;
      for (let r = startRow; r <= endRow; r++) {
        const y = r * LATTICE_STEP;
        const dy = y - currY;
        const dy2 = dy * dy;
        for (let c = startCol; c <= endCol; c++) {
          const x = c * LATTICE_STEP;
          const dx = x - currX;
          const dist = Math.sqrt(dx * dx + dy2);
          if (dist >= AREA_RADIUS) continue;

          const norm = 1 - dist / AREA_RADIUS;
          const falloff = norm * norm * intensity;
          if (falloff < 0.02) continue;

          const arm = 2.6 + norm * 2.2;
          const isAccent = (r + c) % 2 === 0;

          if (isAccent) {
            ctx.strokeStyle = isDark
              ? `rgba(239, 68, 68, ${(falloff * 0.58).toFixed(3)})`
              : `rgba(220, 38, 38, ${(falloff * 0.48).toFixed(3)})`;
          } else {
            ctx.strokeStyle = isDark
              ? `rgba(248, 248, 251, ${(falloff * 0.28).toFixed(3)})`
              : `rgba(12, 12, 15, ${(falloff * 0.22).toFixed(3)})`;
          }

          ctx.beginPath();
          ctx.moveTo(x - arm, y);
          ctx.lineTo(x + arm, y);
          ctx.moveTo(x, y - arm);
          ctx.lineTo(x, y + arm);
          ctx.stroke();
        }
      }
    }

    const settling =
      intensity > 0.008 ||
      targetIntensity > 0 ||
      Math.abs(targetX - currX) > 0.5 ||
      Math.abs(targetY - currY) > 0.5;

    if (settling) {
      rafId = requestAnimationFrame(render);
    } else {
      rafId = null;
    }
  }

  function onPointerMove(e) {
    if (reducedMotion.matches) return;
    targetX = e.clientX;
    targetY = e.clientY;
    insideWindow = true;
    targetIntensity = 1;
    lastMoveTs = performance.now();
    startLoop();
  }

  function onPointerLeave() {
    insideWindow = false;
    targetIntensity = 0;
    startLoop();
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerleave', onPointerLeave, { passive: true });
  window.addEventListener('blur', onPointerLeave, { passive: true });
}
