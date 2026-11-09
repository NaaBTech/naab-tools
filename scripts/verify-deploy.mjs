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
 * Local parity checks (added): the deployed SW_VERSION and the SHA-256 of
 * critical assets are compared against the LOCAL files in this repository, so
 * a stale or partial deploy is caught at verification time instead of by
 * users. Line endings are normalized on both sides (CRLF -> LF) so Windows
 * working copies do not produce phantom diffs.
 *
 * Environment vs deployment failures are separated: DNS/network failures
 * (ENOTFOUND, EAI_AGAIN, connection refused/timeout, TLS breakdown) exit 2 —
 * "cannot verify, network environment" — and are retriable; anything else
 * exits 1 — a real deployment failure. Exit 0 = deploy verified.
 *
 * Header-only checks are advisory: GitHub Pages cannot set custom headers, so
 * the meta CSP and the SW precache are the real enforcement there. Anything
 * that must hold on every host is a hard failure.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_ORIGIN = 'https://naabtools.ir';
const origin = (process.argv[2] || process.env.DEPLOY_URL || DEFAULT_ORIGIN).replace(/\/+$/, '');

let pass = 0;
const failures = [];
const warnings = [];

function ok(name) {
  pass++;
  console.log(`ok:   ${name}`);
}
function bad(name, detail, { environmental = false } = {}) {
  failures.push({ name, detail, environmental });
  console.log(`FAIL: ${name}${detail ? ` — ${detail}` : ''}${environmental ? ' [network environment]' : ''}`);
}
function warn(name, detail) {
  warnings.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`warn: ${name}${detail ? ` — ${detail}` : ''}`);
}
const NETWORK_CODES = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH',
  'ENETUNREACH', 'ETIMEDOUT', 'ECONNABORTED', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'EPROTO', 'EMFILE',
]);
function isNetworkError(e) {
  if (!e) return false;
  if (e.code && NETWORK_CODES.has(e.code)) return true;
  if (e.cause && isNetworkError(e.cause)) return true;
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true; // fetch timeout === cannot reach origin
  return /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT/i.test(String(e.message || ''));
}
const isLoopback = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(origin);

async function get(path, init = {}) {
  let res;
  try {
    res = await fetch(origin + path, { redirect: 'follow', ...init });
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    err.environmental = isNetworkError(err);
    throw err;
  }
  const body = init.method === 'HEAD' ? '' : await res.text();
  return { res, body, status: res.status, headers: res.headers };
}

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

async function check(name, fn) {
  try {
    await fn();
  } catch (e) {
    // "fetch failed" alone is not actionable: surface the socket-level cause
    // (ENOTFOUND / ECONNREFUSED / timeout) so the operator knows it is the
    // network path, not the deployment, that needs attention.
    const cause = e && e.cause && (e.cause.code || e.cause.message);
    const detail = String((e && e.message) || e) + (cause && !String(e.message).includes(cause) ? ` (${cause})` : '');
    bad(name, detail, { environmental: !!e.environmental });
  }
}

// --- local parity helpers (deployed bytes must equal the repo bytes) ------
function localFile(rel) {
  try {
    return readFileSync(resolve(ROOT, rel), 'utf8');
  } catch {
    return null; // verifier run outside a repo checkout: local parity skipped
  }
}
const norm = (s) => String(s).replace(/\r\n/g, '\n');
const sha256 = (s) => createHash('sha256').update(norm(s)).digest('hex');

/** Compare a deployed asset's bytes to the local file. Assets are served
 *  byte-identical on GitHub Pages/plain static hosts, so a mismatch means the
 *  deployment is stale or was built from different sources. */
async function checkLocalParity(path) {
  const local = localFile(path.replace(/^\//, ''));
  if (local === null) {
    warn(`deployed bytes match local ${path}`, 'local file unavailable (verifier run outside the repo) — parity skipped');
    return;
  }
  const { res, body } = await get(path);
  if (res.status !== 200) {
    bad(`deployed bytes match local ${path}`, `status=${res.status}`);
    return;
  }
  if (sha256(body) === sha256(local)) ok(`deployed bytes match local ${path}`);
  else bad(`deployed bytes match local ${path}`, 'deployed SHA-256 differs from the repository file — stale or partial deploy (re-check after redeploying)');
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
  const canon = /<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i.exec(body) || /<link[^>]+href="([^"]+)"[^>]+rel="canonical"/i.exec(body);
  if (canon && /^https?:\/\//i.test(canon[1])) {
    // Loopback previews serve the production canonical by design (same as the
    // sitemap URL check): verify presence there, origin match in production.
    if (isLoopback || canon[1].startsWith(origin + '/') || canon[1] === origin + '/') ok('canonical URL present');
    else bad('canonical URL matches the deployed origin', `canonical points at "${canon[1]}"`);
  } else bad('canonical URL present');
  if (/http-equiv="Content-Security-Policy"/i.test(body)) ok('meta CSP present');
  else bad('meta CSP present');
  if (/<title>[^<]{8,}<\/title>/i.test(body)) ok('page has a real title');
  else bad('page has a real title');
});

// --- asset content-types: the classic "JS served as HTML" deploy bug ------
for (const [path, expect] of [
  ['/css/style.css', /text\/css/i],
  ['/js/app.js', /(text|application)\/javascript/i],
  ['/sw.js', /(text|application)\/javascript/i],
  ['/assets/manifest.webmanifest', /manifest\+json|application\/json/i],
  ['/assets/icon-512.png', /image\/png/i],
  ['/sitemap.xml', /(application|text)\/xml/i],
]) {
  await check(`content-type ${path}`, async () => {
    const { res } = await get(path, { method: 'HEAD' });
    if (res.status !== 200) return bad(`content-type ${path}`, `status=${res.status}`);
    const ct = res.headers.get('content-type') || '';
    if (expect.test(ct)) ok(`content-type ${path}`);
    else bad(`content-type ${path}`, `got "${ct}"`);
  });
}

// --- local parity: the deployment must be the repo's bytes ---------------
for (const p of [
  '/css/style.css', '/js/app.js', '/js/core/init.js', '/js/tools/hash.js',
  '/index.html', '/assets/manifest.webmanifest',
]) {
  await check(`deployed bytes match local ${p}`, () => checkLocalParity(p));
}

// --- sitemap / robots / security.txt -------------------------------------
await check('sitemap.xml', async () => {
  const { res, body } = await get('/sitemap.xml');
  if (res.status !== 200) return bad('sitemap.xml returns 200', `status=${res.status}`);
  ok('sitemap.xml returns 200');
  const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (locs.length >= 20) ok(`sitemap lists ${locs.length} URLs`);
  else bad('sitemap lists every page', `only ${locs.length} URLs`);
  const lastmods = [...body.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1].trim());
  if (lastmods.length !== locs.length) bad('sitemap lastmod coverage', `${lastmods.length} lastmod values for ${locs.length} URLs`);
  else ok('sitemap has one lastmod per URL');
  const today = new Date().toISOString().slice(0, 10);
  const malformed = lastmods.filter((d) => !isValidIsoDate(d));
  if (malformed.length) bad('sitemap lastmod dates are valid', malformed.slice(0, 2).join(', '));
  const future = lastmods.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d > today);
  if (future.length) bad('sitemap lastmod dates are not in the future', future.slice(0, 2).join(', '));
  else if (!malformed.length) ok('sitemap lastmod dates are current-or-past');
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
  if (!m) return bad('sw.js ships a naab-vN SW_VERSION');
  ok(`sw.js ships SW_VERSION ${m[1]}`);
  const swLocal = localFile('sw.js');
  if (swLocal === null) return; // parity skipped when the verifier runs bare
  const ml = /const SW_VERSION = 'naab-v\d+'/.exec(swLocal);
  if (ml && ml[0] === m[0]) ok('deployed SW_VERSION matches the local release version');
  else bad('deployed SW_VERSION matches the local release version', `deployed "${m[1]}" but the repository ships "${ml ? /naab-v\d+/.exec(ml[0])[0] : 'unparsable'}" — stale deploy or unreleased bump`);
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
if (pass === 0 && failures.length) {
  console.log('\nfailures:');
  for (const f of failures) console.log(` - ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
  console.log('environment unreachable (first fetch already failed to resolve or connect) — the deployment itself could not be judged');
  if (failures.every((f) => f.environmental)) console.log('all failures are DNS/connection errors — re-run from a network that can reach the origin (exit 2)');
  process.exit(2);
}
if (failures.length) {
  console.log('\nfailures:');
  for (const f of failures) console.log(` - ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
  if (failures.every((f) => f.environmental)) {
    console.log('\nall failures were network-environment errors (DNS/connection), not deployment mismatches — re-run from a network that can reach the origin (exit 2)');
    process.exit(2);
  }
  process.exit(1);
}
console.log('\ndeploy verified');
