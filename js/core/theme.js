/**
 * NaaB Tools — Core Theme Switcher Module
 * Handles dark/light theme switching with View Transitions circular reveal,
 * storage key migration (psak-theme -> naab_theme), live prefers-color-scheme detection,
 * and meta[name="theme-color"] synchronization.
 */

import { $, storageGet, storageSet } from './utils.js';

const NEW_THEME_KEY = 'naab_theme';
const OLD_THEME_KEY = 'psak-theme';

const THEME_COLORS = {
  dark: '#0D1117',
  light: '#F8FAFC'
};

let themeTransitioning = false;

function getStoredTheme() {
  const newKey = storageGet(NEW_THEME_KEY);
  if (newKey === 'light' || newKey === 'dark') return newKey;
  const oldKey = storageGet(OLD_THEME_KEY);
  if (oldKey === 'light' || oldKey === 'dark') {
    storageSet(NEW_THEME_KEY, oldKey);
    return oldKey;
  }
  return null;
}

function syncThemeColor(theme) {
  const color = THEME_COLORS[theme] || THEME_COLORS.dark;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (metas.length === 0) return;
  if (metas.length === 1) {
    if (metas[0].getAttribute('content') !== color) metas[0].setAttribute('content', color);
    return;
  }
  // Pages ship two metas with media=(prefers-color-scheme: dark/light).
  // Keep the media split intact: update each according to its own media query,
  // falling back to syncing both only when media attributes are missing.
  let touched = false;
  metas.forEach(meta => {
    const media = (meta.getAttribute('media') || '').toLowerCase();
    if (media.includes('dark')) {
      if (meta.getAttribute('content') !== THEME_COLORS.dark) meta.setAttribute('content', THEME_COLORS.dark);
      touched = true;
    } else if (media.includes('light')) {
      if (meta.getAttribute('content') !== THEME_COLORS.light) meta.setAttribute('content', THEME_COLORS.light);
      touched = true;
    }
  });
  if (!touched) {
    metas.forEach(meta => {
      if (meta.getAttribute('content') !== color) meta.setAttribute('content', color);
    });
  }
}

export function applyTheme(theme, origin, isManual = true) {
  const root = document.documentElement;
  const targetTheme = (theme === 'light') ? 'light' : 'dark';

  const apply = () => {
    root.setAttribute('data-theme', targetTheme);
    root.style.colorScheme = targetTheme;
    const label = $('themeLabel');
    if (label) label.textContent = targetTheme === 'light' ? 'Light' : 'Dark';
    const toggle = $('themeToggle');
    if (toggle) {
      toggle.title = targetTheme === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
      toggle.setAttribute('aria-pressed', String(targetTheme === 'light'));
    }
    syncThemeColor(targetTheme);
    if (isManual) {
      storageSet(NEW_THEME_KEY, targetTheme);
    }
  };

  if (origin && document.startViewTransition && !themeTransitioning) {
    // Respect users who asked for less motion — instant switch, no reveal.
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        apply();
        return;
      }
    } catch { /* ignore — fall through to animated path */ }
    // Guard against external callers passing a malformed origin object
    const ox = Number(origin && origin.x);
    const oy = Number(origin && origin.y);
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) { apply(); return; }
    themeTransitioning = true;
    root.style.setProperty('--theme-x', ox + 'px');
    root.style.setProperty('--theme-y', oy + 'px');
    let tx = null;
    try {
      tx = document.startViewTransition(() => apply());
    } catch (err) {
      themeTransitioning = false;
      apply();
      return;
    }
    try {
      const done = () => { themeTransitioning = false; };
      // Safety net: never leave the flag stuck if the transition hangs.
      const safety = setTimeout(done, 800);
      const clear = () => { clearTimeout(safety); done(); };
      if (tx && tx.finished && typeof tx.finished.then === 'function') {
        tx.finished.then(clear, clear);
      } else if (tx && tx.ready && typeof tx.ready.then === 'function') {
        tx.ready.then(clear, clear);
      } else {
        clearTimeout(safety);
        themeTransitioning = false;
      }
    } catch {
      themeTransitioning = false;
    }
  } else {
    apply();
  }
}

export function initTheme() {
  if (window.__naab_theme_inited) return;
  window.__naab_theme_inited = true;

  const stored = getStoredTheme();
  const systemPrefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  const initialTheme = stored || (systemPrefersLight ? 'light' : 'dark');

  applyTheme(initialTheme, null, Boolean(stored));

  const toggle = $('themeToggle');
  if (toggle) {
    toggle.addEventListener('click', (e) => {
      const cur = document.documentElement.getAttribute('data-theme');
      const next = cur === 'light' ? 'dark' : 'light';
      const r = (e.currentTarget || toggle).getBoundingClientRect();
      applyTheme(next, {
        x: r.left + r.width / 2,
        y: r.top + r.height / 2
      }, true);
    });
  }

  // Live system preference detection when user has not set an explicit manual preference
  if (window.matchMedia) {
    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const handleSystemThemeChange = (e) => {
      if (!storageGet(NEW_THEME_KEY) && !storageGet(OLD_THEME_KEY)) {
        applyTheme(e.matches ? 'light' : 'dark', null, false);
      }
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleSystemThemeChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handleSystemThemeChange);
    }
  }

  // Sync theme across open tabs
  window.addEventListener('storage', (e) => {
    if (e.key !== NEW_THEME_KEY) return;
    const t = e.newValue === 'light' ? 'light' : (e.newValue === 'dark' ? 'dark' : null);
    if (t && document.documentElement.getAttribute('data-theme') !== t) applyTheme(t, null, false);
  });
}
