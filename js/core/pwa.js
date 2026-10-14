/**
 * NaaB Tools — PWA Install Prompt Module
 * Registers the offline Service Worker (sw.js) and reveals the Install
 * button only when the browser fires `beforeinstallprompt` (Chromium on
 * HTTPS). Everywhere else — iOS, Firefox, already-installed windows —
 * the button stays hidden and nothing changes. No network calls, no tracking.
 */

import { getRootPath } from './utils.js';

export function initPwa() {
  if (window.__naab_pwa_inited) return;
  window.__naab_pwa_inited = true;

  // Offline support: register the app-shell Service Worker (best-effort).
  // Required for beforeinstallprompt on Chromium; harmless elsewhere.
  try {
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      const root = getRootPath();
      const swUrl = root + 'sw.js';
      // Avoid re-registering on every navigation error loop — register once.
      navigator.serviceWorker.register(swUrl, { scope: root }).catch(() => {});
    }
  } catch { /* SW is progressive enhancement */ }

  const btn = document.querySelector('[data-action="install"]');
  if (!btn) return;

  // Already running as an installed app: never show the button
  try {
    if (window.matchMedia) {
      if (window.matchMedia('(display-mode: standalone)').matches) return;
      if (window.matchMedia('(display-mode: fullscreen)').matches) return;
      if (window.matchMedia('(display-mode: window-controls-overlay)').matches) return;
    }
    if (navigator.standalone) return; // iOS Safari
  } catch { /* ignore — fall through to prompt capture */ }

  let deferred = null;

  // Race cover: init.js (synchronous <head>) stashes the event when Chromium
  // fires it before this deferred module executes.
  try {
    if (window.__naab_bip) {
      deferred = window.__naab_bip;
      window.__naab_bip = null;
      btn.hidden = false;
    }
  } catch { /* best-effort */ }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });

  btn.addEventListener('click', async () => {
    if (!deferred) return;
    try {
      deferred.prompt();
      await deferred.userChoice;
    } catch { /* prompt is best-effort */ }
    deferred = null;
    btn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    btn.hidden = true;
  });
}
