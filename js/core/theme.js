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
  const metaThemeColors = document.querySelectorAll('meta[name="theme-color"]');
  if (metaThemeColors.length > 0) {
    metaThemeColors.forEach(meta => {
      if (meta.getAttribute('content') !== color) {
        meta.setAttribute('content', color);
      }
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
    themeTransitioning = true;
    root.style.setProperty('--theme-x', origin.x + 'px');
    root.style.setProperty('--theme-y', origin.y + 'px');
    const tx = document.startViewTransition(() => apply());
    tx.finished.finally(() => { themeTransitioning = false; });
  } else {
    apply();
  }
}

export function initTheme() {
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
}
