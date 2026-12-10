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
 * NaaB Tools — Minimal offline Service Worker
 * Cache-first app shell (HTML/CSS/JS/icons), network-first for navigations.
 * No tracking, no push, versioned cache purged on activate.
 * Scope: domain root (served from /sw.js).
 */
// IMPORTANT: bump on every release that changes css/js/shell HTML — clients
// purge old caches by version name, so a stale version strands them.
const SW_VERSION = 'naab-v7';
const APP_SHELL = [
  './',
  // './index.html' is a separate cache key from './' and doubles as the
  // offline navigation fallback below — keep both despite identical bytes.
  './index.html',
  './404.html',
  './css/style.css',
  './js/app.js',
  './js/core/init.js',
  './js/core/theme.js',
  './js/core/search.js',
  './js/core/navigation.js',
  './js/core/share.js',
  './js/core/pwa.js',
  './js/core/counters.js',
  './js/core/pins.js',
  './js/core/toolnav.js',
  './js/core/utils.js',
  './js/core/validators.js',
  './js/tools/encoder.js',
  './js/tools/hash.js',
  './js/tools/aes.js',
  './js/tools/revshell.js',
  './js/tools/dork.js',
  './js/tools/jwt.js',
  './js/tools/ipdns.js',
  './js/tools/cidr.js',
  './js/tools/json.js',
  './js/tools/ts.js',
  './js/tools/regex.js',
  './js/tools/diff.js',
  './js/tools/codeshot.js',
  './js/tools/pwgen.js',
  './js/tools/uuid.js',
  './js/tools/crontab.js',
  './js/tools/chmod.js',
  './js/tools/contact.js',
  './js/workers/hash-worker.js',
  './js/workers/aes-worker.js',
  './assets/manifest.webmanifest',
  './assets/logo.svg',
  './assets/favicon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png',
  // NOTE: og-image.png (~100KB) is intentionally NOT pre-cached: it is only
  // needed for link unfurls, never for offline app-shell rendering.
  './favicon.ico',
  // Tool shells for offline entry (network-first at runtime,
  // pre-cached here so first offline visit works).
  './encoder/',
  './hash/',
  './aes/',
  './revshell/',
  './dork/',
  './jwt/',
  './ipdns/',
  './cidr/',
  './json/',
  './ts/',
  './regex/',
  './diff/',
  './codeshot/',
  './pwgen/',
  './uuid/',
  './crontab/',
  './chmod/',
  './privacy/',
  './terms/',
  './contact/',
  './disclaimer/',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SW_VERSION)
      // Per-URL catch (not addAll): one missing asset must not void the
      // whole pre-cache on partial deploys. Failures are logged in aggregate.
      .then((cache) => Promise.all(APP_SHELL.map((u) => cache.add(u).catch((err) => {
        try { console.warn('[NaaB SW] precache skipped:', u, err && err.message); } catch { /* ignore */ }
      }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Scope deletions to our own versioned caches: wiping every cache on
      // the origin could destroy unrelated apps sharing the scope.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('naab-') && k !== SW_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only handle same-origin (third-party DoH/IP APIs must always hit network).
  if (url.origin !== self.location.origin) return;
  // Navigations: network-first, fall back to cached index / offline cache.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Never poison the navigation cache with error pages.
          // Only cache clean pathnames (no query/hash blowup) + cap size.
          if (res && res.ok) {
            try {
              if (!url.search || url.search.length < 200) {
                const copy = res.clone();
                caches.open(SW_VERSION).then((c) => {
                  c.put(req, copy).catch(() => {});
                  // Cap RUNTIME navigation entries (never the precached shell):
                  // keep at most 50 non-shell entries, oldest first. Throttled
                  // to ~1-in-10 navigations: c.keys() on every page load is
                  // wasted I/O when the cap is rarely hit.
                  if (Math.random() < 0.12) {
                    c.keys().then((keys) => {
                      try {
                        const shell = new Set(APP_SHELL.map((u) => new URL(u, self.location.href).href));
                        const runtime = keys.filter((k) => !shell.has(k.url));
                        if (runtime.length > 50) {
                          runtime.slice(0, runtime.length - 50).forEach((k) => c.delete(k).catch(() => {}));
                        }
                      } catch { /* cap is best-effort */ }
                    }).catch(() => {});
                  }
                }).catch(() => {});
              }
            } catch { /* caching is best-effort */ }
          }
          return res;
        })
        // ignoreSearch: an offline navigation to /jwt/?utm=… must still land
        // on the precached tool page, not fall through to Home.
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html').then((idx) => idx || caches.match('./404.html'))))
    );
    return;
  }
  // Static assets: cache-first, revalidate in background.
  const cached = caches.match(req);
  const revalidated = cached.then((hit) => {
    const net = fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          return caches.open(SW_VERSION)
            .then((c) => c.put(req, copy).catch(() => {}))
            .then(() => res, () => res);
        }
        return res;
      })
      .catch(() => hit || Response.error());
    return { hit, net };
  });
  event.respondWith(revalidated.then(({ hit, net }) => hit || net));
  event.waitUntil(revalidated.then(({ net }) => net).catch(() => {}));
});
