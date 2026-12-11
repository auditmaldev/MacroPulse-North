/**
 * Theme synchronization for disclaimer.html (strict CSP: zero inline scripts).
 */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    const active = btn.dataset.themeSet === theme;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

const saved = localStorage.getItem('macropulse-theme');
applyTheme(saved === 'light' || saved === 'dark' ? saved : 'dark');

document.querySelectorAll('[data-theme-set]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const next = btn.dataset.themeSet;
    if (next !== 'light' && next !== 'dark') return;
    applyTheme(next);
    localStorage.setItem('macropulse-theme', next);
  });
});
