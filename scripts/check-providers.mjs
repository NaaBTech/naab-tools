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
 *   0  verified: at least one provider answered correctly, none misbehaved
 *   1  a provider answered with an unexpected shape (regexes/UI need a fix)
 *   2  inconclusive: no provider was reachable (many ISPs and corporate
 *      networks block dns.google / cloudflare-dns.com / doh.sb);
 *      re-run from an unfiltered network before drawing conclusions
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
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const q = (host, type) => `name=${encodeURIComponent(host)}&type=${type}`;

console.log(`== DoH provider check (${name}) ==\n`);

const rows = [];
for (const [label, url] of PROVIDERS) {
  for (const type of ['A', 'AAAA', 'MX', 'TXT']) {
    let data;
    try {
      data = await fetchDoh(url(q(name, type)));
      answered++;
    } catch (e) {
      unreachable(`${label} ${type}: ${String((e && e.message) || e)}`);
      continue;
    }
    const row = normalizeDohAnswer(type, data);
    rows.push({ provider: label, ...row });
    if (row.count === 0 && row.dnsStatus !== 0) {
      shape(`${label} ${type}: no records and Status=${row.dnsStatus} for a name that resolves`);
      continue;
    }
    // Anywhere in the joined answers, not just first: a CNAME (or a provider
    // that orders CNAME before A) is a normal answer, not a shape drift.
    if (type === 'A' && !/(?:^|; )\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:;|$)/.test(row.answers)) {
      shape(`${label} A: unexpected answer shape "${row.answers.slice(0, 60)}"`);
      continue;
    }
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
  } catch (e) {
    unreachable(`${label} NXDOMAIN probe: ${String((e && e.message) || e)}`);
    continue;
  }
  const row = normalizeDohAnswer('A', data);
  if (row.count === 0 && row.dnsStatus === 3) ok(`${label} NXDOMAIN classified as Status 3`);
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
if (answered === 0) {
  console.log('\nINCONCLUSIVE: no provider was reachable from this network.');
  console.log('DNS-over-HTTPS endpoints are commonly blocked by ISPs, corporate proxies and');
  console.log('captive portals (TLS handshake fails or times out). Re-run from an unfiltered');
  console.log('network — this is not evidence that the tool is broken.');
  process.exit(2);
}
console.log('\nproviders verified');
