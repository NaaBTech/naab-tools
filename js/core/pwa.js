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

  // Version-skew guard: sw.js skipWaiting()+clients.claim() lets a deploy swap
  // the cache under a running page, which would then lazy-import NEW tool
  // modules against stale in-memory core code until manually reloaded. When
  // control passes to a new worker mid-session, reload once. On first install
  // this page load has no controller, so the guard stays silent.
  try {
    if ('serviceWorker' in navigator) {
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false;
      // Snapshot the state a reload would destroy that has no reliable
      // "default" to compare against: generated output regions (a password,
      // hash result, diff, QR/canvas render the user has not copied yet),
      // <select> choices (defaultSelected is unset when no option carries
      // the selected attribute, so it cannot tell user choice from markup
      // default), and canvases. Taken at init; tool modules that populate
      // defaults right after boot can only make this read "dirty", which
      // defers the reload — the safe direction.
      const OUTPUT_SEL = '.output, .code-output, .pw-output, .uuid-output, ' +
        '.jwt-part, .results, .diff-view, .diff-side, .rx-list, ' +
        '#hashResults, #lookupResults, #cidrResults, #cidrSubnets';
      const snapshot = (sel, read) => Array.from(document.querySelectorAll(sel)).map((el) => {
        try { return [el, read(el)]; } catch { return [el, null]; }
      });
      const outputSnap = snapshot(OUTPUT_SEL, (el) => (el.textContent || '').trim());
      const selectSnap = snapshot('select', (el) => el.value);
      const canvasSig = (el) => {
        try {
          if (!el.width || !el.height) return '';
          const d = el.toDataURL();
          return d.length + ':' + d.slice(-64);
        } catch { return 'unreadable'; }
      };
      const canvasSnap = snapshot('canvas', canvasSig);
      const changed = (snap, read) => snap.some(([el, before]) => {
        try { return before !== null && read(el) !== before; } catch { return false; }
      });
      const isDirty = () => {
        // Focus inside an editor counts even when the value still equals
        // its default (e.g. a prefilled sample being edited).
        const ae = document.activeElement;
        if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT' ||
                   ae.tagName === 'SELECT' || ae.isContentEditable)) return true;
        const fieldDirty = Array.from(document.querySelectorAll('textarea, input')).some((el) => {
          try {
            if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
            if (el.type === 'file') return !!(el.files && el.files.length);
            return el.value !== el.defaultValue;
          } catch { return false; }
        });
        if (fieldDirty) return true;
        if (changed(selectSnap, (el) => el.value)) return true;
        // Only a non-empty output is work worth keeping; clearing a result
        // back to empty/placeholder loses nothing on reload.
        if (outputSnap.some(([el, before]) => {
          try {
            const now = (el.textContent || '').trim();
            return before !== null && now !== '' && now !== before;
          } catch { return false; }
        })) return true;
        // A canvas painted since boot (code screenshot) is generated work;
        // one already painted at snapshot time compares equal and is not.
        if (changed(canvasSnap, canvasSig)) return true;
        return false;
      };
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded) return;
        reloaded = true;
        // A deploy must never discard work in progress: defer the reload
        // to the next navigation (network-first) when the page is dirty.
        try {
          if (isDirty()) return;
        } catch { /* dirty check is best-effort */ }
        window.location.reload();
      });
    }
  } catch { /* best-effort */ }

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
  // fires it before this deferred module executes. Validate the shape so a
  // crafted window.__naab_bip = {} cannot throw on .prompt().
  try {
    if (window.__naab_bip && typeof window.__naab_bip.prompt === 'function') {
      deferred = window.__naab_bip;
      window.__naab_bip = null;
      btn.hidden = false;
    } else {
      window.__naab_bip = null;
    }
  } catch { /* best-effort */ }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });

  btn.addEventListener('click', async () => {
    if (!deferred || typeof deferred.prompt !== 'function') return;
    try {
      // prompt() returns a promise in modern Chromium — a sync try/catch
      // cannot see its rejection (unhandledrejection noise).
      const promptResult = deferred.prompt();
      if (promptResult && typeof promptResult.catch === 'function') promptResult.catch(() => {});
      // userChoice can hang indefinitely on some browsers — race it so the
      // button never stays armed-but-dead after a click.
      if (deferred.userChoice && typeof deferred.userChoice.then === 'function') {
        await Promise.race([
          deferred.userChoice,
          new Promise((resolve) => setTimeout(resolve, 10000)),
        ]);
      }
    } catch { /* prompt is best-effort */ }
    deferred = null;
    btn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    btn.hidden = true;
  });
}
