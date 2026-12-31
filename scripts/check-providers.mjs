#!/usr/bin/env node
/**
 * NaaB Tools — live DNS-over-HTTPS provider check (opt-in, needs network).
 *
 * The offline suite proves the *parser* against recorded envelopes; this proves
 * the providers still speak the dialect we parse. Third-party APIs drift or get
 * blocked without notice, and the browser tool then degrades silently, so run
 * this after a deploy or on a schedule before a release (it needs network, so
 * it is deliberately not part of the deterministic per-push CI job):
 *
 *   node scripts/check-providers.mjs               # example.com
 *   node scripts/check-providers.mjs naabtech.ir   # any name
 *
 * Each provider is queried exactly like js/tools/ipdns.js does it (same URLs,
 * same Accept header) and the response is fed through the real
 * normalizeDohAnswer(), so a shape change shows up here instead of as a blank
 * table for users.
 *
 * Exit codes — deliberately three-way, because "the network filters DoH" and
 * "the provider changed its JSON" need different reactions:
 *   0  verified: EVERY provider x type combination (A/AAAA/MX/TXT) plus
 *      every provider's NXDOMAIN probe answered with the expected shape.
 *      The queried name must be a known name that really has MX and TXT
 *      records (example.com does); an empty MX/TXT answer for it is a
 *      shape failure, not a pass.
 *   1  a provider answered with an unexpected shape (regexes/UI need a fix)
 *   2  inconclusive: anything short of the full matrix answered (partial
 *      coverage is never "verified" — many ISPs and corporate networks
 *      block dns.google / cloudflare-dns.com / doh.sb); re-run from an
 *      unfiltered network before drawing conclusions
 */
import { normalizeDohAnswer, summarizeDohResults } from '../js/tools/ipdns.js';

const name = process.argv[2] || 'example.com';
const NX = `nx-${Date.now().toString(36)}.invalid`;
const PROVIDERS = [
  ['cloudflare', (q) => `https://cloudflare-dns.com/dns-query?${q}`],
  ['google', (q) => `https://dns.google/resolve?${q}`],
  ['dns.sb', (q) => `https://doh.sb/dns-query?${q}`],
];
const TIMEOUT = 8000;

let pass = 0;
let answered = 0;
// Full-matrix accounting: exit 0 requires every expected combination to
// have answered with the expected shape, not merely "some provider did".
const TYPES = ['A', 'AAAA', 'MX', 'TXT'];
const EXPECTED = PROVIDERS.length * (TYPES.length + 1); // + NXDOMAIN probe
let verifiedCombos = 0;
const shapeErrors = [];
const transportErrors = [];
function ok(msg) {
  pass++;
  console.log(`ok:   ${msg}`);
}
function shape(msg) {
  shapeErrors.push(msg);
  console.log(`FAIL: ${msg}`);
}
function unreachable(msg) {
  transportErrors.push(msg);
  console.log(`skip: ${msg}`);
}

async function fetchDoh(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/dns-json' }, signal: ctrl.signal });
    if (!res.ok) {
      // Transient gateway/rate-limit/proxy errors (429/502/503/504/407/403)
      // are environment/network conditions, not provider schema drift.
      // Other 4xx/5xx statuses (400/404/410/500) signal moved/broken endpoints.
      // 403 tradeoff, accepted deliberately: a WAF/ISP block page is the
      // common 403 here, so it reads as transport/inconclusive (exit 2).
      // A provider that PERMANENTLY 403s (endpoint moved behind auth)
      // therefore also stays inconclusive instead of shape-failing —
      // but the full-matrix rule means it can never read as "verified",
      // and a persistent exit 2 is the operator's cue to investigate.
      const err = new Error(`HTTP ${res.status}`);
      if (![403, 407, 408, 429, 502, 503, 504].includes(res.status)) err.shape = true;
      throw err;
    }
    try {
      return await res.json();
    } catch (e) {
      // Abort/timeout (or a reset) DURING the body read is transport,
      // exactly like a connect failure — only a completed body that
      // fails JSON parsing is provider shape drift.
      if (ctrl.signal.aborted || (e && (e.name === 'AbortError' || e.name === 'TimeoutError'))) {
        throw e instanceof Error ? e : new Error('request aborted during body read');
      }
      if (e instanceof SyntaxError) {
        const err = new Error('response was not JSON');
        err.shape = true;
        throw err;
      }
      throw e; // network error mid-body: inconclusive, not shape
    }
  } finally {
    clearTimeout(timer);
  }
}

const q = (host, type) => `name=${encodeURIComponent(host)}&type=${type}`;

const TYPE_CODES = { A: 1, AAAA: 28, MX: 15, TXT: 16 };
const CNAME_CODE = 5;
const normDnsName = (n) => String(n || '').trim().toLowerCase().replace(/\.$/, '');
const typeMatches = (got, type) =>
  got === TYPE_CODES[type] || String(got).toUpperCase() === type;

/** Envelope shape the UI parser cannot judge: Status must be PRESENT
 *  (normalizeDohAnswer defaults a missing one to -1 and records could
 *  still "pass"), the Question must echo the name/type actually asked,
 *  and every Answer record must be the requested type (a CNAME hop in
 *  the chain is legitimate). Returns an error string or null. */
function dohShapeError(host, type, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return 'response is not a JSON object';
  }
  if (!('Status' in data) || typeof data.Status !== 'number' || !Number.isFinite(data.Status)) {
    return `Status field missing or not a number (${JSON.stringify(data.Status)})`;
  }
  const question = Array.isArray(data.Question) ? data.Question : [];
  if (!question.length) return 'Question field missing or empty';
  const q0 = question[0] || {};
  if (normDnsName(q0.name) !== normDnsName(host)) {
    return `Question name "${q0.name}" does not match queried "${host}"`;
  }
  if (!typeMatches(q0.type, type)) {
    return `Question type ${JSON.stringify(q0.type)} does not match queried ${type}`;
  }
  if ('Answer' in data && data.Answer !== undefined && !Array.isArray(data.Answer)) {
    return 'Answer field is not an array';
  }
  for (const a of data.Answer || []) {
    if (!a || typeof a !== 'object' || !('type' in a)) {
      return 'Answer record without a type field';
    }
    if (!typeMatches(a.type, type) && a.type !== CNAME_CODE
        && String(a.type).toUpperCase() !== 'CNAME') {
      return `Answer record type ${JSON.stringify(a.type)} is not ${type} (or a CNAME hop)`;
    }
  }
  return null;
}

console.log(`== DoH provider check (${name}) ==\n`);

const rows = [];
const answeredProviders = new Set();
for (const [label, url] of PROVIDERS) {
  for (const type of TYPES) {
    let data;
    try {
      data = await fetchDoh(url(q(name, type)));
      answered++;
      answeredProviders.add(label);
    } catch (e) {
      const msg = `${label} ${type}: ${String((e && e.message) || e)}`;
      if (e && e.shape) shape(msg); else unreachable(msg);
      continue;
    }
    const shapeErr = dohShapeError(name, type, data);
    if (shapeErr) {
      shape(`${label} ${type}: ${shapeErr}`);
      continue;
    }
    const row = normalizeDohAnswer(type, data);
    rows.push({ provider: label, success: true, ...row });
    if (row.count === 0 && row.dnsStatus !== 0) {
      shape(`${label} ${type}: no records and Status=${row.dnsStatus} for a name that resolves`);
      continue;
    }
    // Empty MX/TXT for a known name that has both is shape drift (or a
    // provider silently dropping record types), never a pass.
    if ((type === 'MX' || type === 'TXT') && row.count === 0) {
      shape(`${label} ${type}: empty answer for a known name with ${type} records`);
      continue;
    }
    // Anywhere in the joined answers, not just first: a CNAME (or a provider
    // that orders CNAME before A) is a normal answer, not a shape drift.
    if (type === 'A' && !/(?:^|; )\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:;|$)/.test(row.answers)) {
      shape(`${label} A: unexpected answer shape "${row.answers.slice(0, 60)}"`);
      continue;
    }
    verifiedCombos++;
    ok(`${label} ${type}: ${row.count} record(s), Status=${row.dnsStatus}`);
  }
}

// NXDOMAIN must stay distinguishable from "provider is down" — that is what
// summarizeDohResults() keys the UI wording off.
for (const [label, url] of PROVIDERS) {
  let data;
  try {
    data = await fetchDoh(url(q(NX, 'A')));
    answered++;
    answeredProviders.add(label);
  } catch (e) {
    const msg = `${label} NXDOMAIN probe: ${String((e && e.message) || e)}`;
    if (e && e.shape) shape(msg); else unreachable(msg);
    continue;
  }
  const shapeErr = dohShapeError(NX, 'A', data);
  if (shapeErr) {
    shape(`${label} NXDOMAIN probe: ${shapeErr}`);
    continue;
  }
  const row = normalizeDohAnswer('A', data);
  if (row.count === 0 && row.dnsStatus === 3) { verifiedCombos++; ok(`${label} NXDOMAIN classified as Status 3`); }
  else shape(`${label} NXDOMAIN: Status=${row.dnsStatus}, records=${row.count}`);
}

const usable = rows.filter((r) => r.count > 0);
if (usable.length > 0) {
  const outcome = summarizeDohResults(usable);
  ok(`${usable.length} provider/type combinations returned records (aggregate outcome: ${outcome.outcome})`);
}

console.log(`\n${pass} passed, ${shapeErrors.length} shape failure(s), ${transportErrors.length} unreachable`);

if (shapeErrors.length) {
  console.log('\nshape failures (parser/UI needs a fix):');
  for (const f of shapeErrors) console.log(` - ${f}`);
  process.exit(1);
}
if (verifiedCombos < EXPECTED) {
  // Partial coverage is inconclusive, never "verified": one provider (or
  // one record type, or the NXDOMAIN probe) answering while the rest are
  // unreachable says nothing about the silent combinations.
  console.log(`\nINCONCLUSIVE: only ${verifiedCombos}/${EXPECTED} provider/type/probe combinations verified (${answeredProviders.size}/${PROVIDERS.length} providers answered at all).`);
  console.log('Re-run from an unfiltered network to verify every provider and record type.');
  process.exit(2);
}
if (answered === 0) {
  console.log('\nINCONCLUSIVE: no provider was reachable from this network.');
  console.log('DNS-over-HTTPS endpoints are commonly blocked by ISPs, corporate proxies and');
  console.log('captive portals (TLS handshake fails or times out). Re-run from an unfiltered');
  console.log('network — this is not evidence that the tool is broken.');
  process.exit(2);
}
console.log('\nproviders verified');
