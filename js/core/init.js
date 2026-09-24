/**
 * NaaB Tools — Instant State Pre-Hydration
 * Runs synchronously in <head> to prevent FOUC (theme and ethical banner flicker).
 */
(function () {
  try {
    var theme = localStorage.getItem('naab_theme') || localStorage.getItem('psak-theme');
    if (!theme && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      theme = 'light';
    }
    if (theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.colorScheme = 'light';
    }
    if (localStorage.getItem('naab_ethical_dismissed') || localStorage.getItem('psak-ethical-dismissed')) {
      document.documentElement.classList.add('banner-dismissed');
    }
  } catch (e) {}
})();
