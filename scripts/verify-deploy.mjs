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
 * Environment vs deployment failures are separated: DNS/connection failures
 * (ENOTFOUND, EAI_AGAIN, connection refused/timeout) exit 2 — "cannot
 * verify, network environment" — and are retriable; anything else exits 1 —
 * a real deployment failure. TLS certificate/configuration errors
 * (CERT_HAS_EXPIRED, UNABLE_TO_VERIFY_LEAF_SIGNATURE, EPROTO) are deployment
 * failures (exit 1), never network-inconclusive. Exit 0 = deploy verified.
 *
 * Redirects are followed manually (max 5) and only same-origin, or an
 * http -> https upgrade on the same host; a cross-origin or downgrade
 * redirect is a deployment failure, never silently followed. The CSP
 * (header and home-page meta) is parsed into a directive map and pinned
 * exactly — widened/missing/extra directives (script-src-elem, connect-src,
 * object-src, base-uri, ...) fail — and security-header VALUES are checked,
 * not just their presence.
 *
 * Header-only checks are advisory: GitHub Pages cannot set custom headers, so
 * the meta CSP and the SW precache are the real enforcement there. Anything
 * that must hold on every host is a hard failure. On hosts that CAN set
 * headers (Apache, Cloudflare Pages, Netlify), run with
 * DEPLOY_EXPECT_HEADERS=1 to promote missing security headers to failures.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidIsoDate } from './iso-date.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Reject unknown extra arguments: `verify-deploy.mjs <origin> --strict`
// previously ignored the flag the operator believed was in force.
if (process.argv.length > 3) {
  console.error(`verify-deploy: unknown extra argument(s): ${process.argv.slice(3).join(' ')}`);
  console.error('usage: node scripts/verify-deploy.mjs [origin]');
  process.exit(1);
}
const DEFAULT_ORIGIN = 'https://naabtools.ir';
let origin = (process.argv[2] || process.env.DEPLOY_URL || DEFAULT_ORIGIN).replace(/\/+$/, '');
// Origin allowlist: an https origin whose host is a DNS name (labels with a
// letter TLD — IP literals, single-label intranet names and link-local
// metadata addresses are refused), or loopback (http/https) for local
// previews. No path/userinfo; ports must be <= 65535. Anything else
// (workflow_dispatch input included) is refused instead of being fetched —
// the verifier must never become an SSRF probe against arbitrary/internal
// URLs. The accepted origin is normalized via URL (lowercase scheme/host,
// default port dropped).
{
  let parsed = null;
  try { parsed = new URL(origin); } catch { /* refused below */ }
  const host = parsed ? parsed.hostname : '';
  const portNum = parsed ? Number(parsed.port) : NaN;
  const portOk = !!parsed && (parsed.port === '' || (portNum >= 1 && portNum <= 65535));
  const noCreds = !!parsed && !parsed.username && !parsed.password;
  const isLoopbackHost = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  const valid = !!parsed && portOk && noCreds && parsed.pathname === '/' && !parsed.search && !parsed.hash && (
    (parsed.protocol === 'https:' && /^(?:[a-z0-9-]+\.)+(?:[a-z]{2,}|xn--[a-z0-9]{2,})$/i.test(host)) ||
    ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isLoopbackHost)
  );
  if (!valid) {
    console.error(`refusing to verify disallowed origin: ${JSON.stringify(origin)}`);
    console.error('expected an https://host[:port] origin (DNS host, no path), or http loopback for local previews');
    process.exit(1);
  }
  origin = parsed.origin;
}
// DEPLOY_EXPECT_HEADERS=1: hosts that CAN set headers (Apache/.htaccess,
// Cloudflare Pages/Netlify _headers) — missing security headers then fail
// instead of warning. GitHub Pages cannot set them; leave unset there.
const EXPECT_HEADERS = process.env.DEPLOY_EXPECT_HEADERS === '1';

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
  'EMFILE',
  // Deliberately NOT environmental: CERT_HAS_EXPIRED,
  // UNABLE_TO_VERIFY_LEAF_SIGNATURE and EPROTO describe the deployment's
  // TLS configuration — exactly what a post-deploy verifier exists to
  // catch. Classifying them as network-environment turned an expired
  // production certificate into a green workflow.
]);
function isNetworkError(e) {
  if (!e) return false;
  if (e.code && NETWORK_CODES.has(e.code)) return true;
  if (e.cause && isNetworkError(e.cause)) return true;
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true; // fetch timeout === cannot reach origin
  return /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT/i.test(String(e.message || ''));
}
const isLoopback = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(origin);

async function get(path, init = {}, { allowRedirect = true } = {}) {
  let res;
  let current = new URL(origin + path);
  try {
    // Bounded fetch: a hung origin must fail inconclusive (exit 2), never
    // burn the whole workflow timeout. Redirects are manual: fetch's
    // redirect:'follow' would happily land on a foreign origin (or downgrade
    // https -> http) and every later check would then "verify" the wrong
    // site. Only same-origin hops, or an http -> https upgrade on the same
    // host (default ports only), are allowed; callers like /sw.js pass
    // allowRedirect: false because browsers refuse redirected service workers.
    for (let hop = 0; ; hop++) {
      res = await fetch(current, { ...init, redirect: 'manual', signal: AbortSignal.timeout(20000) });
      if (![301, 302, 303, 307, 308].includes(res.status)) break;
      if (!allowRedirect) break;
      const loc = res.headers.get('location');
      if (!loc) break; // redirect status without Location: judged as-is below
      if (hop >= 5) throw new Error(`too many redirects for ${path} (>5)`);
      const next = new URL(loc, current);
      const sameOrigin = next.origin === current.origin;
      const defaultPortUpgrade = (current.port === '' || current.port === '80') &&
        (next.port === '' || next.port === '443');
      const httpsUpgrade = current.protocol === 'http:' && next.protocol === 'https:'
        && next.hostname === current.hostname && defaultPortUpgrade;
      if (!sameOrigin && !httpsUpgrade) {
        throw new Error(`refusing redirect from ${current.origin} to ${next.origin} for ${path} (only same-origin or http->https same-host upgrade is allowed)`);
      }
      try { await res.body?.cancel(); } catch { /* body already consumed/gone */ }
      current = next;
    }
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    err.environmental = isNetworkError(err);
    throw err;
  }
  let body = '';
  let bodyBytes = Buffer.alloc(0);
  if (init.method !== 'HEAD') {
    try {
      // Bytes first, text derived: byte-parity over PNG/ICO precache
      // entries must compare real bytes, not lossy UTF-8 decodings.
      bodyBytes = Buffer.from(await res.arrayBuffer());
      body = bodyBytes.toString('utf8');
    } catch (e) {
      // Body-stream failures (reset mid-download, timeout) are environmental
      // like connect failures — classify them the same way instead of
      // escaping as an unclassified deployment failure.
      const err = e instanceof Error ? e : new Error(String(e));
      err.environmental = isNetworkError(err);
      throw err;
    }
  }
  return { res, body, bodyBytes, status: res.status, headers: res.headers, finalUrl: current.href, finalOrigin: current.origin };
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


// --- exact CSP pinning -----------------------------------------------------
// The deployed CSP must equal the pinned directive map exactly. Presence or
// substring checks pass widenings such as `script-src-elem *`,
// `connect-src 'self' https://evil.example`, `object-src *` or a dropped
// `base-uri 'none'`; an exact map does not. The header policy is the ipdns
// meta policy plus frame-ancestors (which meta cannot enforce); the home
// page meta policy is the strict connect-src 'self' variant.
const CSP_CONNECT = ["'self'", 'https://ipwho.is', 'https://freeipapi.com',
  'https://api.ipquery.io', 'https://api.ipify.org', 'https://api6.ipify.org',
  'https://dns.google', 'https://doh.sb', 'https://api.hackertarget.com',
  'https://cloudflare-dns.com'];
function expectedCsp({ header }) {
  return {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'worker-src': ["'self'"],
    'style-src': ["'self'"],
    'font-src': ["'self'"],
    'manifest-src': ["'self'"],
    'frame-src': ["'none'"],
    'child-src': ["'none'"],
    'connect-src': header ? CSP_CONNECT : ["'self'"],
    'img-src': ["'self'", 'data:'],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    ...(header ? { 'frame-ancestors': ["'none'"] } : {}),
    'upgrade-insecure-requests': [],
  };
}
function parseCsp(text) {
  const out = {};
  let dup = false;
  for (const part of String(text).split(';')) {
    const toks = part.trim().split(/\s+/).filter(Boolean);
    if (!toks.length) continue;
    const name = toks[0].toLowerCase();
    if (name in out) dup = true;
    out[name] = toks.slice(1);
  }
  return { map: out, dup };
}
function checkCspExact(label, text, expected) {
  const { map, dup } = parseCsp(text);
  if (dup) return bad(label, 'duplicate CSP directive');
  const diffs = [];
  for (const k of new Set([...Object.keys(expected), ...Object.keys(map)])) {
    const want = [...(expected[k] || [])].sort().join(' ');
    const got = [...(map[k] || [])].sort().join(' ');
    if (!(k in map)) diffs.push(`${k} missing`);
    else if (!(k in expected)) diffs.push(`${k} unexpected (${got})`);
    else if (want !== got) diffs.push(`${k} is "${got}", want "${want}"`);
  }
  if (diffs.length) bad(label, diffs.slice(0, 4).join('; ').slice(0, 240));
  else ok(label);
}

// --- local parity helpers (deployed bytes must equal the repo bytes) ------
function localFile(rel) {
  try {
    return readFileSync(resolve(ROOT, rel), 'utf8');
  } catch {
    return null; // verifier run outside a repo checkout: local parity skipped
  }
}
function localBytes(rel) {
  try {
    return readFileSync(resolve(ROOT, rel));
  } catch {
    return null;
  }
}
const norm = (s) => String(s).replace(/\r\n/g, '\n');
const sha256 = (s) => createHash('sha256').update(norm(s)).digest('hex');
// Text assets compare CRLF-normalized (Windows working copies); binary
// assets (PNG/ICO precache entries) compare byte-exact.
const TEXT_EXT = /\.(?:html|css|js|mjs|cjs|json|webmanifest|svg|txt|xml)$/i;
const parityDigest = (buf, path) => createHash('sha256')
  .update(TEXT_EXT.test(path) ? norm(buf.toString('utf8')) : buf).digest('hex');

/** Compare a deployed asset's bytes to the local file. Assets are served
 *  byte-identical on GitHub Pages/plain static hosts, so a mismatch means the
 *  deployment is stale or was built from different sources. */
async function checkLocalParity(path) {
  const local = localBytes(path.replace(/^\//, ''));
  if (local === null) {
    warn(`deployed bytes match local ${path}`, 'local file unavailable (verifier run outside the repo) — parity skipped');
    return;
  }
  const { res, bodyBytes } = await get(path);
  if (res.status !== 200) {
    bad(`deployed bytes match local ${path}`, `status=${res.status}`);
    return;
  }
  if (parityDigest(bodyBytes, path) === parityDigest(local, path)) ok(`deployed bytes match local ${path}`);
  else bad(`deployed bytes match local ${path}`, 'deployed SHA-256 differs from the repository file — stale or partial deploy (re-check after redeploying)');
}

/** Every unique APP_SHELL file (+ sw.js itself) as a deployed path:
 *  './' and './encoder/' map to their index.html. A six-file sample let
 *  a partial deploy ship stale tool modules/pages unnoticed. */
function parityPaths() {
  const fallback = ['/css/style.css', '/js/app.js', '/js/core/init.js',
    '/js/tools/hash.js', '/index.html', '/assets/manifest.webmanifest', '/sw.js'];
  const sw = localFile('sw.js');
  if (sw === null) return fallback;
  const block = /const APP_SHELL = \[([\s\S]*?)\];/.exec(sw);
  if (!block) return fallback;
  const stripped = block[1].replace(/\/\/[^\n]*/g, '');
  const entries = [...stripped.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  if (!entries.length) return fallback;
  const paths = new Set(['/sw.js']);
  for (const e of entries) {
    let rel = e.startsWith('./') ? e.slice(2) : e.replace(/^\//, '');
    if (rel === '') rel = 'index.html';
    else if (rel.endsWith('/')) rel += 'index.html';
    paths.add('/' + rel);
  }
  return [...paths];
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
  // Linear single-pass HTML comment stripper (handles --!>, <!-->, <!--->,
  // and unterminated <!--) — avoids regex backtracking on adversarial input.
  let bodyNc = '';
  for (let i = 0; i < body.length; ) {
    const start = body.indexOf('<!--', i);
    if (start === -1) { bodyNc += body.slice(i); break; }
    bodyNc += body.slice(i, start);
    if (body[start + 4] === '>') { i = start + 5; continue; }
    if (body.slice(start + 4, start + 6) === '->') { i = start + 6; continue; }
    let j = start + 4;
    let end = -1;
    while (j < body.length) {
      const dash = body.indexOf('--', j);
      if (dash === -1) break;
      if (body[dash + 2] === '>') { end = dash + 3; break; }
      if (body[dash + 2] === '!' && body[dash + 3] === '>') { end = dash + 4; break; }
      j = dash + 1;
    }
    if (end === -1) break;
    i = end;
  }
  const canon = /<link\b[^>]*\brel\s*=\s*(?:["']canonical["']|canonical(?=[\s/>]))[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))/i.exec(bodyNc)
    || /<link\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))[^>]*\brel\s*=\s*(?:["']canonical["']|canonical(?=[\s/>]))/i.exec(bodyNc);
  const canonUrl = canon ? (canon[1] || canon[2] || canon[3] || '') : '';
  if (canonUrl && /^https?:\/\//i.test(canonUrl)) {
    // Loopback previews serve the production canonical by design (same as the
    // sitemap URL check): verify presence there, exact root origin match in production.
    if (isLoopback || canonUrl === origin + '/') ok('canonical URL present');
    else bad('canonical URL matches the deployed origin', `canonical points at "${canonUrl}"`);
  } else bad('canonical URL present');
  const metaCsps = [...bodyNc.matchAll(/<meta\b[^>]*\bhttp-equiv\s*=\s*(?:(["'])Content-Security-Policy\1|Content-Security-Policy(?=[\s/>]))[^>]*>/gi)];
  if (metaCsps.length !== 1) bad('meta CSP present exactly once', `found ${metaCsps.length}`);
  else {
    const cm = /content=(["'])([\s\S]*?)\1/i.exec(metaCsps[0][0]);
    if (!cm) bad('meta CSP has a content attribute');
    else checkCspExact('meta CSP matches the pinned policy exactly', cm[2], expectedCsp({ header: false }));
  }
  if (/<title>[^<]{8,}<\/title>/i.test(bodyNc)) ok('page has a real title');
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
for (const p of parityPaths()) {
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
  // Exact routed-set parity with the repository sitemap (a bare count lets a
  // swapped/duplicated URL pass while a real page goes missing).
  const localSitemap = localFile('sitemap.xml');
  if (localSitemap !== null) {
    // Multiset comparison: a set comparison would pass a purely duplicated
    // <loc> (same URLs, one listed twice) that the exact-match intent rejects.
    const expectedList = [...localSitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const countOf = (arr) => { const m = new Map(); for (const u of arr) m.set(u, (m.get(u) || 0) + 1); return m; };
    const expC = countOf(expectedList);
    const depC = countOf(locs);
    const missing = [];
    const extra = [];
    for (const [u, c] of expC) for (let i = depC.get(u) || 0; i < c; i++) missing.push(u);
    for (const [u, c] of depC) for (let i = expC.get(u) || 0; i < c; i++) extra.push(u);
    if (!missing.length && !extra.length) ok('sitemap URL set matches the repository exactly');
    else bad('sitemap URL set matches the repository exactly', `missing=${missing.slice(0, 3).join(', ') || '—'} extra=${extra.slice(0, 3).join(', ') || '—'}`);
  }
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
  // Exact production pointer, exactly once: a foreign Sitemap: line (or
  // a second one) sends crawlers to somebody else's URL list, and
  // Disallow: / deindexes the whole site. Both are hard failures on any
  // host, loopback included (the file served is the production file).
  const sitemapLines = body.split(/\r?\n/).map((l) => l.trim())
    .filter((l) => /^sitemap:/i.test(l));
  if (sitemapLines.length === 1 && sitemapLines[0] === 'Sitemap: https://naabtools.ir/sitemap.xml') {
    ok('robots.txt points at the production sitemap exactly');
  } else {
    bad('robots.txt points at the production sitemap exactly',
      `found ${JSON.stringify(sitemapLines)}`);
  }
  const robotsNoComments = body.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim());
  if (robotsNoComments.some((l) => /^Disallow:\s*\/(?:\*|\s|$)/i.test(l))) {
    bad('robots.txt does not Disallow: /', 'the whole site is deindexed');
  } else ok('robots.txt does not Disallow: /');
});

await check('security.txt', async () => {
  const { res, body } = await get('/.well-known/security.txt');
  if (res.status !== 200) return bad('security.txt returns 200', `status=${res.status}`);
  ok('security.txt returns 200');
  if (!/^Contact:/im.test(body)) return bad('security.txt has Contact');
  ok('security.txt has Contact');
  const m = /^Expires:\s*(.+)$/im.exec(body);
  if (!m) return bad('security.txt has Expires');
  const expMs = Date.parse(m[1].trim());
  if (Number.isNaN(expMs)) return bad('security.txt Expires is parseable', m[1].trim());
  const msLeft = expMs - Date.now();
  const days = Math.floor(msLeft / 86400000);
  if (msLeft > 0) ok(days > 0 ? `security.txt expires in ${days} days` : 'security.txt expires in < 1 day');
  else bad('security.txt Expires is in the future', `expired ${Math.max(0, -days)} days ago`);
});

// --- service worker: must revalidate, and must match the shipped cache ----
await check('service worker', async () => {
  const { res, body } = await get('/sw.js', {}, { allowRedirect: false });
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
  // Bare "must-revalidate" paired with a long max-age still caches sw.js fresh
  // for the entire max-age window. Require no-cache/no-store or max-age=0
  // (and reject conflicting positive max-age unless no-cache/no-store overrides it).
  // Parse directives, don't substring-match: qualified no-cache="Field"
  // only revalidates that field, x-no-cache is a different directive, and
  // s-maxage lets a shared cache/CDN serve sw.js stale for its whole window.
  // Quote-aware RFC 9110 Cache-Control tokenizer: prevents no-cache="a, no-cache",
  // max-age=0, max-age=86400, and empty max-age="" bypasses.
  const ccParts = [];
  let tok = '';
  let inQ = false;
  for (let i = 0; i < cc.length; i++) {
    const ch = cc[i];
    if (inQ) {
      if (ch === '\\' && i + 1 < cc.length) { tok += ch + cc[++i]; continue; }
      if (ch === '"') inQ = false;
      tok += ch;
    } else if (ch === '"') {
      inQ = true;
      tok += ch;
    } else if (ch === ',') {
      if (tok.trim()) ccParts.push(tok.trim());
      tok = '';
    } else {
      tok += ch;
    }
  }
  if (tok.trim()) ccParts.push(tok.trim());
  const directives = ccParts.map((d) => {
    const eq = d.indexOf('=');
    if (eq === -1) return { name: d.toLowerCase(), value: null };
    const name = d.slice(0, eq).trim().toLowerCase();
    let val = d.slice(eq + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1).replace(/\\(.)/g, '$1');
    }
    return { name, value: val };
  });
  const hasBare = (name) => directives.some((d) => d.name === name && d.value === null);
  const allAges = (name) => directives.filter((d) => d.name === name).map((d) => d.value);
  const parseAge = (v) => (v !== null && /^\d+$/.test(v) ? Number(v) : NaN);
  const maxAges = allAges('max-age').map(parseAge);
  const sMaxAges = allAges('s-maxage').map(parseAge);
  const badAge = maxAges.some((n) => Number.isNaN(n)) || sMaxAges.some((n) => Number.isNaN(n));
  const freshWindow = maxAges.some((n) => n > 0) || sMaxAges.some((n) => n > 0);
  const zeroMaxAge = maxAges.length > 0 && maxAges.every((n) => n === 0) && sMaxAges.every((n) => n === 0);
  const revalidates = !badAge && (hasBare('no-cache') || hasBare('no-store') || zeroMaxAge);
  if (revalidates && !(freshWindow && !hasBare('no-cache') && !hasBare('no-store'))) ok('sw.js is not long-cached');
  else if (EXPECT_HEADERS) bad('sw.js is not long-cached (strict headers)', cc ? `"${cc}"` : 'Cache-Control header absent on a host expected to set .htaccess/_headers rules');
  else warn('sw.js cache-control', cc ? `"${cc}" — deploys may take a day to reach clients` : 'header absent (host default); rely on the SW update check');
});

// --- 404 handling: unknown paths must not look like a real page -----------
await check('404 handling', async () => {
  const { res, body } = await get('/this-path-does-not-exist-deploy-probe/');
  if (res.status === 404) {
    // A bare status is not enough in production: a host-default 404 page
    // (custom 404.html never wired) also returns 404. Loopback previews on a
    // bare static server legitimately serve their own default — exempt.
    if (isLoopback || /Page Not Found|NaaB Tools/.test(body)) ok('unknown path returns 404 (site error page)');
    else bad('unknown path returns 404 (site error page)', 'status is 404 but the body is not the NaaB Tools 404 page — host error document not wired');
  }
  else if (res.status === 200 && /not found|404/i.test(body) && !/id="main-content"/.test(body)) ok('unknown path served as a soft 404 page');
  else bad('unknown path is a 404', `status=${res.status}`);
});

// --- header parity (advisory on hosts that cannot set headers) ------------
await check('security headers', async () => {
  const { headers } = await get('/', { method: 'HEAD' });
  const csp = headers.get('content-security-policy');
  if (!csp) {
    if (EXPECT_HEADERS) bad('CSP header present (strict headers)', 'absent on a host expected to set .htaccess/_headers rules — check the server config');
    else warn('CSP header', 'absent — GitHub Pages ignores .htaccess/_headers; the meta CSP is the fallback');
  } else {
    ok('CSP header present');
    // Exact directive-map pin: script-src-elem/connect-src/object-src/
    // base-uri widenings and missing directives all fail here.
    checkCspExact('CSP header matches the pinned policy exactly', csp, expectedCsp({ header: true }));
  }
  // Header VALUES, not just presence: `X-Frame-Options: ALLOWALL` or
  // `Referrer-Policy: unsafe-url` present-but-wrong must fail on any host.
  const expectedHeaders = [
    ['x-frame-options', /^DENY$/i, 'DENY'],
    ['x-content-type-options', /^nosniff$/i, 'nosniff'],
    ['referrer-policy', /^no-referrer$/i, 'no-referrer'],
    ['strict-transport-security', /^max-age=31536000; includeSubDomains$/i, 'max-age=31536000; includeSubDomains'],
    ['permissions-policy',
      /^geolocation=\(\), camera=\(\), microphone=\(\), payment=\(\), usb=\(\), fullscreen=\(\), browsing-topics=\(\)$/i,
      'geolocation=(), camera=(), microphone=(), payment=(), usb=(), fullscreen=(), browsing-topics=()'],
    ['cross-origin-opener-policy', /^same-origin$/i, 'same-origin'],
    ['x-permitted-cross-domain-policies', /^none$/i, 'none'],
    ['origin-agent-cluster', /^\?1$/, '?1'],
  ];
  for (const [h, wantRe, want] of expectedHeaders) {
    const v = headers.get(h);
    if (v === null || v === undefined || v === '') {
      // .htaccess sends HSTS only over HTTPS (env=HTTPS) by design; its
      // absence on a plaintext loopback preview is correct, not drift.
      if (h === 'strict-transport-security' && !origin.startsWith('https://')) {
        warn(`${h} header`, 'absent over plaintext HTTP (env=HTTPS) — verified on the https origin');
      } else if (EXPECT_HEADERS) bad(`${h} header present (strict headers)`, 'absent on a host expected to set .htaccess/_headers rules');
      else warn(`${h} header`, 'absent (set by .htaccess/_headers on supporting hosts)');
    } else if (wantRe.test(v.trim())) ok(`${h} header value is ${want}`);
    else bad(`${h} header value is ${want}`, `got "${v}"`);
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
  if (failures.every((f) => f.environmental)) {
    console.log('environment unreachable (first fetch already failed to resolve or connect) — the deployment itself could not be judged');
    console.log('all failures are DNS/connection errors — re-run from a network that can reach the origin (exit 2)');
    process.exit(2);
  }
  process.exit(1);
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
