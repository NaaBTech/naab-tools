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
 * NaaB Tools — Core Theme Switcher Module
 * Handles dark/light theme switching with View Transitions circular reveal,
 * storage key migration (psak-theme -> naab_theme), live prefers-color-scheme detection,
 * and meta[name="theme-color"] synchronization.
 */

import { $, storageGet, storageSet, storageRemove } from './utils.js';

const NEW_THEME_KEY = 'naab_theme';
const OLD_THEME_KEY = 'psak-theme';

const THEME_COLORS = {
  dark: '#131922',
  light: '#F2F5F8'
};

let themeTransitioning = false;
// Theme requested by the latest applyTheme call but not yet painted (the
// View Transition callback runs after the click). The toggle bases its
// next choice on this so a rapid double-click toggles twice instead of
// re-reading the stale data-theme and re-applying the same target.
let pendingTheme = null;
// Monotonic applyTheme generation: a View Transition callback from a
// superseded request must not repaint its stale target over a newer one
// (rapid double-click, cross-tab sync mid-transition).
let themeSeq = 0;
// Generation that owns the currently-running View Transition, so a stale
// transition's done() cannot clear the live one's flags/hints.
let vtSeq = 0;

function getStoredTheme() {
  const newKey = storageGet(NEW_THEME_KEY);
  if (newKey === 'light' || newKey === 'dark') {
    // Enforce the single-source invariant even on paths where init.js did
    // not run first (module-only entry, inter-tab timing).
    storageRemove(OLD_THEME_KEY);
    return newKey;
  }
  const oldKey = storageGet(OLD_THEME_KEY);
  if (oldKey === 'light' || oldKey === 'dark') {
    // One-way migration: drop the legacy key only once the new key is
    // actually persisted — if storageSet fails (quota/blocked), removing
    // the legacy key would lose the stored theme entirely. (When the new
    // key already holds a valid value above, the legacy key is redundant
    // and its removal needs no write to succeed first.)
    if (storageSet(NEW_THEME_KEY, oldKey)) {
      storageRemove(OLD_THEME_KEY);
    }
    return oldKey;
  }
  return null;
}

function syncThemeColor(theme) {
  const color = THEME_COLORS[theme] || THEME_COLORS.dark;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (metas.length === 0) return;
  // Always paint the browser chrome in the ACTIVE app theme: on dual-meta
  // pages the OS-media split would otherwise show the wrong color whenever
  // the app theme differs from the OS preference.
  metas.forEach(meta => {
    if (meta.getAttribute('content') !== color) meta.setAttribute('content', color);
  });
}

export function applyTheme(theme, origin, isManual = true) {
  const root = document.documentElement;
  const targetTheme = (theme === 'light') ? 'light' : 'dark';
  pendingTheme = targetTheme;
  const seq = ++themeSeq;

  const apply = () => {
    if (seq !== themeSeq) return; // superseded by a newer applyTheme call
    pendingTheme = null;
    root.setAttribute('data-theme', targetTheme);
    root.style.colorScheme = targetTheme;
    const label = $('themeLabel');
    if (label) label.textContent = targetTheme === 'light' ? 'Light' : 'Dark';
    const toggle = $('themeToggle');
    if (toggle) {
      toggle.title = targetTheme === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
      toggle.setAttribute('aria-pressed', String(targetTheme === 'light'));
      // Label-in-name: the visible label (Dark/Light) is part of the
      // accessible name so voice control can target what it sees.
      toggle.setAttribute('aria-label', `Toggle dark and light theme (${targetTheme === 'light' ? 'Light' : 'Dark'})`);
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
    vtSeq = seq;
    root.style.setProperty('--theme-x', ox + 'px');
    root.style.setProperty('--theme-y', oy + 'px');
    let tx = null;
    try {
      tx = document.startViewTransition(() => apply());
    } catch (err) {
      if (vtSeq === seq) { themeTransitioning = false; vtSeq = 0; }
      apply();
      return;
    }
    try {
      // Only the owning transition resets the flags, and pendingTheme is
      // cleared exclusively by apply() when the theme actually paints: a
      // safety timeout firing while paint is starved (hidden tab) must not
      // lose the toggle-direction hint for the next click.
      const done = () => {
        if (vtSeq === seq) { themeTransitioning = false; vtSeq = 0; }
      };
      // Safety net: never leave the flag stuck if the transition hangs.
      const safety = setTimeout(done, 800);
      const clear = () => { clearTimeout(safety); done(); };
      if (tx && tx.finished && typeof tx.finished.then === 'function') {
        tx.finished.then(clear, clear);
      } else if (tx && tx.ready && typeof tx.ready.then === 'function') {
        tx.ready.then(clear, clear);
      } else {
        clearTimeout(safety);
        done();
      }
    } catch {
      if (vtSeq === seq) { themeTransitioning = false; vtSeq = 0; }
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
      const cur = pendingTheme || document.documentElement.getAttribute('data-theme');
      const next = cur === 'light' ? 'dark' : 'light';
      const r = (e.currentTarget || toggle).getBoundingClientRect();
      applyTheme(next, {
        x: r.left + r.width / 2,
        y: r.top + r.height / 2
      }, true);
    });
  }

  // Live system preference detection when the user has no VALID stored
  // preference (garbage values fall back to OS exactly like an absent key).
  if (window.matchMedia) {
    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const handleSystemThemeChange = (e) => {
      if (getStoredTheme() === null) {
        applyTheme(e.matches ? 'light' : 'dark', null, false);
      }
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleSystemThemeChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handleSystemThemeChange);
    }
  }

  // Sync theme across open tabs (deletion/garbage reverts others to OS).
  // e.key === null means localStorage.clear() — treat like a deletion.
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== NEW_THEME_KEY) return;
    const t = e.newValue === 'light' ? 'light' : (e.newValue === 'dark' ? 'dark' : null);
    if (t) {
      if (document.documentElement.getAttribute('data-theme') !== t) applyTheme(t, null, false);
    } else if (window.matchMedia) {
      try {
        applyTheme(window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark', null, false);
      } catch { /* system query is best-effort */ }
    }
  });
}
