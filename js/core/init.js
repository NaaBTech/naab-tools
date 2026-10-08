/**
 * NaaB Tools — Instant State Pre-Hydration
 * Runs synchronously in <head> to prevent FOUC (theme and ethical banner flicker).
 * Also flags JS availability (html.js) so CSS animations that depend on JS
 * (e.g. scroll-reveal) never hide content when scripting is off or fails.
 */
(function () {
  try {
    // Clickjacking fallback for static hosts (e.g. GitHub Pages) where
    // server headers (X-Frame-Options / frame-ancestors) cannot be sent:
    // refuse to run inside any iframe. Same-origin embeds (none used
    // by this site) are unaffected in practice since the bust navigates
    // the top frame away; cross-origin framing cannot be busted, so hide
    // the document to prevent clickjacking (runs in <head>, before paint).
    if (window.top !== window.self) {
      try { window.top.location = window.self.location; } catch (e) { /* cross-origin: cannot bust */ }
      try { document.documentElement.style.display = 'none'; } catch (e) { /* best-effort hiding */ }
    }
  } catch (e) {}
  try {
    document.documentElement.classList.add('js');
  } catch (e) {}
  try {
    var storedTheme = localStorage.getItem('naab_theme') || localStorage.getItem('psak-theme');
    var theme = storedTheme;
    if (!theme && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      theme = 'light';
    }
    theme = (theme === 'light') ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    // Persist ONLY a legacy-key migration. Never store a fresh default here:
    // an absent 'naab_theme' must keep meaning "follow the OS" so theme.js
    // live system-preference detection keeps working for new visitors.
    try {
      if (!localStorage.getItem('naab_theme') && localStorage.getItem('psak-theme')) {
        localStorage.setItem('naab_theme', theme);
      }
    } catch (e) {}
    if (localStorage.getItem('naab_ethical_dismissed') || localStorage.getItem('psak-ethical-dismissed')) {
      document.documentElement.classList.add('banner-dismissed');
    }
  } catch (e) {}
  // Watchdog: if the app module never boots (blocked module script on
  // file:// or flaky network), reveal in-view content anyway so the page can
  // never stay blank. Stands down the moment the app takes over.
  function watchdogStandDown() {
    try {
      window.removeEventListener('scroll', watchdogRevealThrottled);
      window.removeEventListener('resize', watchdogRevealThrottled);
    } catch (e) {}
  }
  function watchdogReveal() {
    try {
      if (window.__naab_bootstrapped) {
        watchdogStandDown();
        return;
      }
      var vh = window.innerHeight || 0;
      var pending = document.querySelectorAll('.reveal:not(.visible)');
      if (!pending.length) {
        watchdogStandDown();
        return;
      }
      for (var i = 0; i < pending.length; i++) {
        var r = pending[i].getBoundingClientRect();
        if (r.top < vh && r.bottom > 0) pending[i].classList.add('visible');
      }
    } catch (e) {}
  }
  // Throttled via rAF to avoid layout-thrash on fast scroll/resize
  var watchdogTicking = false;
  function watchdogRevealThrottled() {
    if (watchdogTicking) return;
    watchdogTicking = true;
    var run = function () { watchdogTicking = false; watchdogReveal(); };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else setTimeout(run, 100);
  }
  try {
    setTimeout(watchdogReveal, 2500);
    window.addEventListener('scroll', watchdogRevealThrottled, { passive: true });
    window.addEventListener('resize', watchdogRevealThrottled);
  } catch (e) {}
})();
