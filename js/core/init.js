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
  } catch (e) {
    // Fail closed: if even evaluating the framing check throws (locked-down
    // WebView/sandbox), hiding is safer than rendering framed. Normal browsers
    // never take this path — the comparison itself cannot throw there.
    try { document.documentElement.style.display = 'none'; } catch (e2) {}
  }
  try {
    document.documentElement.classList.add('js');
  } catch (e) {}
  // Per-call safe storage: one throwing getItem (private mode / sandboxed
  // iframe / cookies blocked) must not abort theme + banner pre-hydration.
  function safeGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function safeSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function safeDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }
  try {
    var rawStored = safeGet('naab_theme') || safeGet('psak-theme');
    // Validate: only exact light/dark are honored; garbage falls back to OS
    // instead of flashing the wrong theme before theme.js corrects it.
    var storedTheme = (rawStored === 'light' || rawStored === 'dark') ? rawStored : null;
    var theme = storedTheme;
    try {
      if (!theme && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
        theme = 'light';
      }
    } catch (e) {}
    theme = (theme === 'light') ? 'light' : 'dark';
    try {
      document.documentElement.setAttribute('data-theme', theme);
      document.documentElement.style.colorScheme = theme;
    } catch (e) {}
    // Persist ONLY a valid legacy-key migration. Never store a fresh default here:
    // an absent 'naab_theme' must keep meaning "follow the OS" so theme.js
    // live system-preference detection keeps working for new visitors.
    var legacy = safeGet('psak-theme');
    if (!safeGet('naab_theme') && (legacy === 'light' || legacy === 'dark')) {
      safeSet('naab_theme', legacy);
    }
    // One-way migration: never keep both keys (theme.js does the same).
    if (safeGet('naab_theme')) {
      safeDel('psak-theme');
    }
    if (safeGet('naab_ethical_dismissed') === '1' || safeGet('psak-ethical-dismissed') === '1') {
      try { document.documentElement.classList.add('banner-dismissed'); } catch (e) {}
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
  // Capture beforeinstallprompt at the earliest possible moment: Chromium can
  // fire it during initial parse, before deferred module scripts (and pwa.js)
  // attach their listener. initPwa() consumes the stashed event.
  try {
    window.addEventListener('beforeinstallprompt', function (e) {
      try { e.preventDefault(); } catch (err) {}
      try { window.__naab_bip = e; } catch (err) {}
    });
  } catch (e) {}
  // Input-modality tracking: range sliders and checkboxes match
  // :focus-visible on pointer focus in some browsers, leaving a stuck
  // keyboard ring after every mouse click/drag. While body.mouse-nav is
  // set, CSS suppresses their ring entirely; any keydown (keyboard use)
  // removes it so Tab/Space/arrow operation keeps the full ring.
  try {
    document.addEventListener('pointerdown', function () {
      try {
        if (document.body) document.body.classList.add('mouse-nav');
      } catch (e) {}
    }, { passive: true, capture: true });
    document.addEventListener('keydown', function () {
      try {
        if (document.body) document.body.classList.remove('mouse-nav');
      } catch (e) {}
    }, true);
  } catch (e) {}
})();
