/*
 * NaaB Tools — Modern Privacy-First Web Tools Suite
 * Copyright (c) 2026 NaaB Tech <tools@naabtech.ir>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * Additional terms under AGPLv3 Section 7 apply; see LEGAL/COPYRIGHT-POLICY.md
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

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
  function safeSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function safeDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }
  try {
    // Validate each key independently: a garbage 'naab_theme' ("blue") must
    // fall back to the valid legacy value, not discard it. Never delete a
    // valid legacy backup while the new key is garbage.
    var newRaw = safeGet('naab_theme');
    var legRaw = safeGet('psak-theme');
    var newValid = (newRaw === 'light' || newRaw === 'dark') ? newRaw : null;
    var legValid = (legRaw === 'light' || legRaw === 'dark') ? legRaw : null;
    var storedTheme = newValid || legValid;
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
    // One-way migration: drop the legacy key only when the new key holds a
    // VALID value — a garbage new key must not destroy a valid legacy backup.
    var curNew = safeGet('naab_theme');
    if (curNew === 'light' || curNew === 'dark') {
      safeDel('psak-theme');
    }
    if (safeGet('naab_ethical_dismissed') === '1' || safeGet('psak-ethical-dismissed') === '1') {
      try { document.documentElement.classList.add('banner-dismissed'); } catch (e) {}
      // Complete the one-way migration privacy/ promises: persist under the
      // new key, and drop the legacy one only if the new key is persisted.
      if (safeGet('naab_ethical_dismissed') === '1' || safeSet('naab_ethical_dismissed', '1')) {
        safeDel('psak-ethical-dismissed');
      }
    }
  } catch (e) {}
  // Theme toggle pre-hydration: the static shell markup hard-codes the
  // dark state (label "Dark", aria-pressed="false"), but data-theme above
  // may already be light — until the deferred theme module loads, the
  // toggle would announce/show the wrong state. This script runs in
  // <head> before the toggle is parsed, so watch for it and sync label,
  // pressed state and title the moment it appears (theme.js re-syncs on
  // boot and owns every later change).
  try {
    var syncThemeToggle = function () {
      try {
        var toggle = document.getElementById('themeToggle');
        if (!toggle) return false;
        var label = document.getElementById('themeLabel');
        if (!label && document.readyState === 'loading') return false;
        var light = document.documentElement.getAttribute('data-theme') === 'light';
        if (label) label.textContent = light ? 'Light' : 'Dark';
        toggle.setAttribute('aria-pressed', String(light));
        toggle.title = light ? 'Switch to dark theme' : 'Switch to light theme';
        toggle.setAttribute('aria-label', 'Toggle dark and light theme (' + (light ? 'Light' : 'Dark') + ')');
        return true;
      } catch (e) { return false; }
    };
    if (!syncThemeToggle() && typeof MutationObserver === 'function' && document.documentElement) {
      var themeTimer = null;
      var themeObserver = new MutationObserver(function () {
        if (syncThemeToggle()) {
          if (themeTimer !== null) { clearTimeout(themeTimer); themeTimer = null; }
          try { themeObserver.disconnect(); } catch (e) {}
        }
      });
      themeObserver.observe(document.documentElement, { childList: true, subtree: true });
      // If #themeLabel never appears, no mutation may fire after parsing
      // ends; retry once at DOMContentLoaded (readyState no longer
      // 'loading', so the toggle alone is enough to sync) and stand down.
      document.addEventListener('DOMContentLoaded', function () {
        syncThemeToggle();
        if (themeTimer !== null) { clearTimeout(themeTimer); themeTimer = null; }
        try { themeObserver.disconnect(); } catch (e) {}
      }, { once: true });
      // Never observe for the page's lifetime if the shell is absent.
      themeTimer = setTimeout(function () {
        themeTimer = null;
        try { themeObserver.disconnect(); } catch (e) {}
      }, 10000);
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
  // Only real mice set mouse-nav — touch/pen clear it so touch-only users
  // never lose their focus ring permanently.
  try {
    document.addEventListener('pointerdown', function (e) {
      try {
        if (!document.body) return;
        const pt = e && e.pointerType;
        if (pt === 'mouse' || pt === undefined) document.body.classList.add('mouse-nav');
        else document.body.classList.remove('mouse-nav');
      } catch (err) {}
    }, { passive: true, capture: true });
    document.addEventListener('pointerup', function (e) {
      try {
        if (!document.body) return;
        const pt = e && e.pointerType;
        if (pt && pt !== 'mouse') document.body.classList.remove('mouse-nav');
      } catch (err) {}
    }, { passive: true, capture: true });
    document.addEventListener('keydown', function () {
      try {
        if (document.body) document.body.classList.remove('mouse-nav');
      } catch (e) {}
    }, true);
  } catch (e) {}
})();
