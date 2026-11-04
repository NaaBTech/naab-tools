#!/usr/bin/env node
/**
 * NaaB Tools — post-deploy verifier (ZERO dependencies, Node >= 22).
 *
 * The local gates prove the *files* are right; this proves the *deployment* is.
 * Run it after publishing, against the live origin:
 *
 *   node scripts/verify-deploy.mjs                      # https://naabtools.ir
 *   node scripts/verify-deploy.mjs http://127.0.0.1:8123 # any origin
 *
 * It checks the failures a static host actually causes: pages that answer 200
 * with the wrong content-type, JS/CSS served as HTML (the classic misconfigured
 * 404 rewrite), missing sitemap/robots/security.txt, stale service-worker
 * caching, a broken manifest, and a CSP that silently dropped a lookup host.
 *
 * Header-only checks are advisory: GitHub Pages cannot set custom headers, so
 * the meta CSP and the SW precache are the real enforcement there. Anything
 * that must hold on every host is a hard failure. Exit 1 on any failure.
 */
const DEFAULT_ORIGIN = 'https://naabtools.ir';
const origin = (process.argv[2] || process.env.DEPLOY_URL || DEFAULT_ORIGIN).replace(/\/+$/, '');

let pass = 0;
const failures = [];
const warnings = [];

function ok(name) {
  pass++;
  console.log(`ok:   ${name}`);
}
function bad(name, detail) {
  failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
}
function warn(name, detail) {
  warnings.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`warn: ${name}${detail ? ` — ${detail}` : ''}`);
}
const isLoopback = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(origin);

async function get(path, init = {}) {
  const res = await fetch(origin + path, { redirect: 'follow', ...init });
  const body = init.method === 'HEAD' ? '' : await res.text();
  return { res, body, status: res.status, headers: res.headers };
}

async function check(name, fn) {
  try {
    await fn();
  } catch (e) {
    bad(name, String((e && e.message) || e));
  }
}

console.log(`== NaaB deploy check: ${origin} ==\n`);

// --- home page: served, real HTML, canonical + meta CSP present ------------
await check('home page', async () => {
  const { res, body } = await get('/');
  if (res.status !== 200) return bad('home page returns 200', `status=${res.status}`);
  ok('home page returns 200');
  const ct = res.headers.get('content-type') || '';
  if (/text\/html/i.test(ct)) ok('home page content-type is HTML');
  else bad('home page content-type is HTML', `got "${ct}"`);
  if (/<link[^>]+rel="canonical"[^>]+href="https:\/\//i.test(body)) ok('canonical URL present');
  else bad('canonical URL present');
  if (/http-equiv="Content-Security-Policy"/i.test(body)) ok('meta CSP present');
  else bad('meta CSP present');
  if (/<title>[^<]{8,}<\/title>/i.test(body)) ok('page has a real title');
  else bad('page has a real title');
});

// --- asset content-types: the classic "JS served as HTML" deploy bug ------
for (const [path, expect] of [
  ['/css/style.css', /text\/css/i],
  ['/js/app.js', /(text|application)\/javascript/i],
  ['/assets/manifest.webmanifest', /manifest\+json|application\/json/i],
  ['/assets/icon-512.png', /image\/png/i],
]) {
  await check(`content-type ${path}`, async () => {
    const { res } = await get(path, { method: 'HEAD' });
    if (res.status !== 200) return bad(`content-type ${path}`, `status=${res.status}`);
    const ct = res.headers.get('content-type') || '';
    if (expect.test(ct)) ok(`content-type ${path}`);
    else bad(`content-type ${path}`, `got "${ct}"`);
  });
}

// --- sitemap / robots / security.txt -------------------------------------
await check('sitemap.xml', async () => {
  const { res, body } = await get('/sitemap.xml');
  if (res.status !== 200) return bad('sitemap.xml returns 200', `status=${res.status}`);
  ok('sitemap.xml returns 200');
  const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (locs.length >= 20) ok(`sitemap lists ${locs.length} URLs`);
  else bad('sitemap lists every page', `only ${locs.length} URLs`);
  if (isLoopback) return;
  const foreign = locs.filter((u) => !u.startsWith(origin + '/') && u !== origin);
  if (foreign.length) bad('sitemap URLs match the deployed origin', foreign.slice(0, 2).join(', '));
  else ok('sitemap URLs match the deployed origin');
});

await check('robots.txt', async () => {
  const { res, body } = await get('/robots.txt');
  if (res.status !== 200) return bad('robots.txt returns 200', `status=${res.status}`);
  ok('robots.txt returns 200');
  if (/^\s*Sitemap:\s*https?:\/\//im.test(body)) ok('robots.txt points at the sitemap');
  else bad('robots.txt points at the sitemap');
});

await check('security.txt', async () => {
  const { res, body } = await get('/.well-known/security.txt');
  if (res.status !== 200) return bad('security.txt returns 200', `status=${res.status}`);
  ok('security.txt returns 200');
  if (!/^Contact:/im.test(body)) return bad('security.txt has Contact');
  ok('security.txt has Contact');
  const m = /^Expires:\s*(.+)$/im.exec(body);
  if (!m) return bad('security.txt has Expires');
  const days = Math.floor((Date.parse(m[1].trim()) - Date.now()) / 86400000);
  if (days > 0) ok(`security.txt expires in ${days} days`);
  else bad('security.txt Expires is in the future', `expired ${-days} days ago`);
});

// --- service worker: must revalidate, and must match the shipped cache ----
await check('service worker', async () => {
  const { res, body } = await get('/sw.js');
  if (res.status !== 200) return bad('sw.js returns 200', `status=${res.status}`);
  ok('sw.js returns 200');
  const ct = res.headers.get('content-type') || '';
  if (/(text|application)\/javascript/i.test(ct)) ok('sw.js content-type is JavaScript');
  else bad('sw.js content-type is JavaScript', `got "${ct}"`);
  const m = /const SW_VERSION = '(naab-v\d+)'/.exec(body);
  if (m) ok(`sw.js ships SW_VERSION ${m[1]}`);
  else bad('sw.js ships a naab-vN SW_VERSION');
  const cc = res.headers.get('cache-control') || '';
  if (/no-cache|must-revalidate|max-age=0/i.test(cc)) ok('sw.js is not long-cached');
  else warn('sw.js cache-control', cc ? `"${cc}" — deploys may take a day to reach clients` : 'header absent (host default); rely on the SW update check');
});

// --- 404 handling: unknown paths must not look like a real page -----------
await check('404 handling', async () => {
  const { res, body } = await get('/this-path-does-not-exist-deploy-probe/');
  if (res.status === 404) ok('unknown path returns 404');
  else if (res.status === 200 && /not found|404/i.test(body) && !/id="main-content"/.test(body)) ok('unknown path served as a soft 404 page');
  else bad('unknown path is a 404', `status=${res.status}`);
});

// --- header parity (advisory on hosts that cannot set headers) ------------
await check('security headers', async () => {
  const { headers } = await get('/', { method: 'HEAD' });
  const csp = headers.get('content-security-policy');
  if (!csp) return warn('CSP header', 'absent — GitHub Pages ignores .htaccess/_headers; the meta CSP is the fallback');
  ok('CSP header present');
  for (const h of ['x-content-type-options', 'x-frame-options', 'referrer-policy']) {
    if (headers.get(h)) ok(`${h} header present`);
    else warn(`${h} header`, 'absent (set by .htaccess/_headers on supporting hosts)');
  }
  const connect = /connect-src([^;]*)/i.exec(csp);
  if (connect) {
    const hosts = connect[1].trim().split(/\s+/).filter((s) => s.startsWith('https://'));
    if (hosts.includes('https://dns.google') && hosts.includes('https://cloudflare-dns.com')) ok('CSP connect-src covers the DNS providers');
    else bad('CSP connect-src covers the DNS providers', connect[1].trim().slice(0, 120));
  }
});

// --- https only (mixed content breaks the SW + clipboard) ----------------
if (!isLoopback) {
  await check('https', async () => {
    if (origin.startsWith('https://')) return ok('origin is https');
    bad('origin is https', origin);
  });
}

console.log(`\n${pass} passed, ${failures.length} failed, ${warnings.length} warning(s)`);
if (failures.length) {
  console.log('\nfailures:');
  for (const f of failures) console.log(` - ${f}`);
  process.exit(1);
}
console.log('\ndeploy verified');
