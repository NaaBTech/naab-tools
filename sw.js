/**
 * NaaB Tools — Minimal offline Service Worker
 * Cache-first app shell (HTML/CSS/JS/icons), network-first for navigations.
 * No tracking, no push, versioned cache purged on activate.
 * Scope: domain root (served from /sw.js).
 */
const SW_VERSION = 'naab-v1';
const APP_SHELL = [
  './',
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
  './js/core/download.js',
  './js/core/print.js',
  './js/core/counters.js',
  './js/core/pins.js',
  './js/core/toolnav.js',
  './js/core/utils.js',
  './js/core/validators.js',
  './js/core/deeplink.js',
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
  './js/tools/contact.js',
  './js/workers/hash-worker.js',
  './assets/manifest.webmanifest',
  './assets/logo.svg',
  './assets/favicon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png',
  './assets/og-image.png',
  './favicon.ico',
  // Tool shells for offline deep-links (network-first at runtime,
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
  './privacy/',
  './terms/',
  './contact/',
  './disclaimer/',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SW_VERSION)
      // Per-URL catch (not addAll): one missing asset must not void the
      // whole pre-cache on partial deploys.
      .then((cache) => Promise.all(APP_SHELL.map((u) => cache.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SW_VERSION).map((k) => caches.delete(k))))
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
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SW_VERSION).then((c) => c.put(req, copy).catch(() => {})).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }
  // Static assets: cache-first, revalidate in background.
  event.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SW_VERSION).then((c) => c.put(req, copy).catch(() => {})).catch(() => {});
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
