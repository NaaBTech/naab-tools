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
const SW_VERSION = 'naab-v14';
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
  './js/workers/regex-worker.js',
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

// A 200 is not proof of the right bytes: a captive portal / interstitial /
// misconfigured SPA fallback answers EVERY URL with its own HTML page, and
// cache.add() would happily store that page as style.css/app.js/icon.png.
// Activate would then delete the previous (good) cache and strand offline
// visitors on portal markup. So every precache and static-SWR write is
// validated by entry class first: the Content-Type must match the class
// (generous aliases for the spellings real hosts use) and, for text classes,
// the body must carry a marker only our files carry. Binary classes are
// checked by magic bytes. Anything else is treated as a failed fetch and
// never reaches Cache Storage.
const SHELL_TYPES = [
  [/\.css$/i, ['text/css']],
  [/\.m?js$/i, ['text/javascript', 'application/javascript', 'application/x-javascript']],
  [/\.png$/i, ['image/png']],
  [/\.svg$/i, ['image/svg+xml']],
  [/\.ico$/i, ['image/x-icon', 'image/vnd.microsoft.icon', 'image/icon']],
  [/\.webmanifest$/i, ['application/manifest+json', 'application/json']],
  [/\.json$/i, ['application/json']],
  [/\.txt$/i, ['text/plain']],
  [/(?:\/|\.html?)$/i, ['text/html']],
];
function expectedTypes(entry) {
  const path = String(entry || '').split(/[?#]/)[0];
  for (const [re, types] of SHELL_TYPES) if (re.test(path)) return types;
  return null; // unknown class: caller must not cache it blindly
}
async function shellResponseOk(entry, res) {
  try {
    if (!res || !res.ok || res.redirected) return false;
    const types = expectedTypes(entry);
    if (!types) return false;
    const ct = ((res.headers && res.headers.get('content-type')) || '').split(';')[0].trim().toLowerCase();
    if (!types.includes(ct)) return false;
    const path = String(entry || '').split(/[?#]/)[0].toLowerCase();
    if (path.endsWith('.png') || path.endsWith('.ico')) {
      const bytes = new Uint8Array(await res.clone().arrayBuffer());
      if (path.endsWith('.png')) {
        return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      }
      // ICO header: reserved 0x0000, type 1 (icon) or 2 (cursor), count >= 1.
      return bytes.length > 6 && bytes[0] === 0 && bytes[1] === 0 &&
        (bytes[2] === 1 || bytes[2] === 2) && bytes[3] === 0 && bytes[4] >= 1;
    }
    const body = await res.clone().text();
    if (!body) return false;
    if (path.endsWith('.css')) return body.includes('--bg:') || body.includes('THEME TOKENS');
    if (path.endsWith('.svg')) return body.includes('<svg');
    if (path.endsWith('.webmanifest') || path.endsWith('.json')) return body.includes('NaaB');
    // HTML shells and JS modules all carry the project name (title/header
    // comment); a portal page served as text/html or text/javascript won't.
    return body.includes('NaaB');
  } catch {
    return false;
  }
}
// Entry label for a canonical shell URL (validation keys off the extension /
// trailing slash, so the pathname is enough).
function entryForUrl(url) {
  try { return new URL(url).pathname; } catch { return String(url || ''); }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SW_VERSION)
      // Per-URL catch (not addAll): one missing non-critical asset must not
      // void the whole pre-cache on partial deploys. 'reload' bypasses the
      // HTTP cache so a version-bump precache can never store yesterday's
      // bytes (JS/CSS carry a 1-day HTTP TTL) under the new SW version.
      .then((cache) => Promise.all(APP_SHELL.map(async (u) => {
        // fetch+validate+put, not cache.add(): add() stores any 200 body,
        // including a captive portal's HTML under a .js/.css/.png key.
        // A wrong-type/wrong-body response counts as a precache failure —
        // for CRITICAL_SHELL entries that fails install below, keeping the
        // previous worker and its intact cache in charge.
        const req = new Request(u, { cache: 'reload' });
        const res = await fetch(req);
        if (!(await shellResponseOk(u, res))) {
          throw new Error(`unexpected content for ${u} (${(res && res.headers && res.headers.get('content-type')) || 'no content-type'})`);
        }
        await cache.put(req, res);
        return null;
      }).map((p, i) => p.catch((err) => {
        try { console.warn('[NaaB SW] precache skipped:', APP_SHELL[i], err && err.message); } catch { /* ignore */ }
        return APP_SHELL[i];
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
      .then(async (c) => {
        // Normalize directory spellings to the precached canonical shell:
        // /encoder and /encoder/index.html are the same page as /encoder/
        // online (server redirect / canonicalize rule), so offline they must
        // land on that shell too — not on the 404 page. Only extensionless
        // last segments get the slash; /foo.html stays an unknown path.
        const normalized = new URL(req.url);
        normalized.search = '';
        normalized.hash = '';
        if (/\/index\.html?$/i.test(normalized.pathname)) {
          normalized.pathname = normalized.pathname.replace(/index\.html?$/i, '');
        } else if (!normalized.pathname.endsWith('/') &&
                   !/\.[^/]+$/.test(normalized.pathname)) {
          normalized.pathname += '/';
        }
        // ignoreSearch: an offline navigation to /jwt/?utm=… must still land
        // on the precached tool page, not fall through. Unknown paths get
        // the 404 page (not a soft-200 Home); root navigations get index.
        return (await c.match(normalized.href, { ignoreSearch: true })) ||
          (await c.match(req, { ignoreSearch: true })) ||
          (await (isRootNav ? c.match('./index.html') : c.match('./404.html'))) ||
          c.match('./404.html');
      })
      .catch(() => undefined);
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Never poison the navigation cache with error pages or redirects.
          // Only precached shell pages are stored, under their query-stripped
          // canonical key: a shared link's query string (token/UTM/PII) must
          // not persist in Cache Storage, and a navigation to a non-shell
          // path (e.g. /js/app.js behind an SPA fallback or captive portal)
          // must not overwrite the precached asset with HTML.
          const navCanonical = new URL(req.url);
          navCanonical.search = '';
          navCanonical.hash = '';
          if (res && res.ok && !res.redirected && shell.has(navCanonical.href)) {
            const copy = res.clone();
            caches.open(SW_VERSION).then(async (c) => {
              try {
                // Same content-type/body guard as precache & static SWR:
                // a captive-portal / interstitial 200 page must not replace
                // the shell page offline.
                if (await shellResponseOk(entryForUrl(navCanonical.href), copy)) {
                  await c.put(new Request(navCanonical.href), copy);
                }
              } catch { /* best-effort */ }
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
    // Revalidate the CANONICAL url, not the query variant: a host/CDN rule
    // that varies content by query must not poison the canonical entry.
    const net = fetch(cacheReq, { cache: 'no-cache' })
      .then(async (res) => {
        // Same captive-portal guard as precache: a 200 with the wrong
        // Content-Type/body must never overwrite the good cached shell
        // entry. The network response itself is still returned when there
        // is no cache hit (online behaviour is unchanged); it just is not
        // stored.
        if (await shellResponseOk(entryForUrl(canonical.href), res)) {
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
