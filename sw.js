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
const SW_VERSION = 'naab-v12';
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

// Entries whose absence leaves a holey shell no visitor can recover from
// offline. If any of these fail to precache, install FAILS (the previous
// worker and its intact cache keep serving) instead of skipWaiting into a
// broken shell and then activating over the good cache.
// './' is deliberately NOT critical: it duplicates './index.html', and on
// hosts that redirect / -> /index.html the cache.add of a redirected
// response would fail install forever. The index entry is the real root.
const CRITICAL_SHELL = new Set(['./index.html', './css/style.css', './js/app.js', './js/core/init.js']);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SW_VERSION)
      // Per-URL catch (not addAll): one missing non-critical asset must not
      // void the whole pre-cache on partial deploys. 'reload' bypasses the
      // HTTP cache so a version-bump precache can never store yesterday's
      // bytes (JS/CSS carry a 1-day HTTP TTL) under the new SW version.
      .then((cache) => Promise.all(APP_SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch((err) => {
        try { console.warn('[NaaB SW] precache skipped:', u, err && err.message); } catch { /* ignore */ }
        return u;
      }))))
      .then((failed) => {
        const criticalFailed = failed.filter((u) => u && CRITICAL_SHELL.has(u));
        if (criticalFailed.length) {
          throw new Error(`[NaaB SW] precache incomplete (${criticalFailed.join(', ')}) — keeping previous worker`);
        }
        return self.skipWaiting();
      })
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

// Absolute hrefs of every precached shell entry (query-free canonical
// keys). Computed per fetch event; APP_SHELL is tiny and events are cheap.
function shellHrefs() {
  return new Set(APP_SHELL.map((u) => new URL(u, self.location.href).href));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Range requests (media seeks, download resumes): never answer a full 200
  // from cache and never try to store a 206 — let the browser handle them.
  try { if (req.headers.get('range')) return; } catch { /* headers unreadable — continue */ }
  const url = new URL(req.url);
  // Only handle same-origin (third-party DoH/IP APIs must always hit network).
  if (url.origin !== self.location.origin) return;
  const shell = shellHrefs();
  // Navigations: network-first, fall back to the CURRENT version's cache.
  if (req.mode === 'navigate') {
    // Deferred completion for the background put/eviction, registered with
    // waitUntil synchronously so the worker cannot be killed mid-put.
    let finishOps;
    const opsPromise = new Promise((r) => { finishOps = r; });
    event.waitUntil(opsPromise);
    const isRootNav = url.pathname === new URL('./', self.location.href).pathname ||
      url.pathname === new URL('./index.html', self.location.href).pathname;
    const offlineFallback = () => caches.open(SW_VERSION)
      .then((c) => c.match(req, { ignoreSearch: true })
        // ignoreSearch: an offline navigation to /jwt/?utm=… must still land
        // on the precached tool page, not fall through. Unknown paths get
        // the 404 page (not a soft-200 Home); root navigations get index.
        .then((hit) => hit || (isRootNav ? c.match('./index.html') : c.match('./404.html')))
        .then((hit) => hit || c.match('./404.html')))
      .catch(() => undefined);
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Never poison the navigation cache with error pages or redirects.
          // Only cache clean pathnames (no query/hash blowup) + cap size.
          if (res && res.ok && !res.redirected && (!url.search || url.search.length < 200)) {
            const copy = res.clone();
            caches.open(SW_VERSION).then(async (c) => {
              try { await c.put(req, copy); } catch { /* best-effort */ }
              // Cap RUNTIME navigation entries (never the precached shell):
              // keep at most 50 non-shell entries, oldest first. Throttled
              // to ~1-in-10 navigations: c.keys() on every page load is
              // wasted I/O when the cap is rarely hit.
              if (Math.random() < 0.12) {
                try {
                  const keys = await c.keys();
                  const runtime = keys.filter((k) => !shell.has(k.url));
                  if (runtime.length > 50) {
                    await Promise.all(runtime.slice(0, runtime.length - 50).map((k) => c.delete(k).catch(() => {})));
                  }
                } catch { /* cap is best-effort */ }
              }
            }).then(finishOps, finishOps);
          } else {
            finishOps();
          }
          return res;
        })
        .catch(() => { finishOps(); return offlineFallback(); })
    );
    return;
  }
  // Static assets: shell-only, canonical (query-stripped) keys, current
  // cache only. Anything outside APP_SHELL (unique-query asset URLs, stray
  // same-origin GETs) bypasses the SW entirely — no unbounded runtime
  // growth, no cache poisoning by redirect/query variants.
  const canonical = new URL(req.url);
  canonical.search = '';
  canonical.hash = '';
  if (!shell.has(canonical.href)) return;
  const cacheReq = new Request(canonical.href);
  // Register the revalidation lifetime synchronously (deferred promise),
  // like the navigation branch: waitUntil called after an await is the
  // fragile pattern some engines may ignore once the event looks idle.
  let finishStatic;
  const staticOps = new Promise((r) => { finishStatic = r; });
  event.waitUntil(staticOps);
  event.respondWith((async () => {
    let cache;
    try {
      cache = await caches.open(SW_VERSION);
    } catch {
      finishStatic();
      return fetch(req);
    }
    const hit = await cache.match(cacheReq).catch(() => undefined);
    // 'no-cache': conditional revalidation that cannot resurrect a stale
    // HTTP-cached copy (1-day JS/CSS TTLs) into the SW cache.
    const net = fetch(req, { cache: 'no-cache' })
      .then(async (res) => {
        if (res && res.ok && !res.redirected) {
          try { await cache.put(cacheReq, res.clone()).catch(() => {}); } catch { /* best-effort */ }
        }
        return res;
      })
      .catch(() => hit || Response.error())
      .then((res) => { finishStatic(); return res; });
    if (!hit) return net;
    return hit;
  })());
});
