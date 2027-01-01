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
 * NaaB Tools — IP & DNS Lookup Tool Module
 * Multi-provider DoH DNS resolution and IP geolocation with resilient fallbacks.
 */

import { $, toast, copyText, focusResult, clearChildren, makeBadge, makeSpinner, renderTableSafe, isIPv4, isIPv6, isDomain } from '../core/utils.js';

// Expand an IPv6 literal (with optional "::" compression and embedded IPv4
// tail) to 8 numeric 16-bit hextets so leading-zero/uncompressed forms match
// identically to "::" shorthand.
function expandIPv6Hextets(addr) {
  let s = String(addr).toLowerCase();
  const dotIdx = s.lastIndexOf('.');
  if (dotIdx !== -1) {
    const colonIdx = s.lastIndexOf(':');
    if (colonIdx === -1) return null;
    const v4Parts = s.slice(colonIdx + 1).split('.').map(Number);
    if (v4Parts.length !== 4 || v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const hHi = ((v4Parts[0] << 8) | v4Parts[1]).toString(16);
    const hLo = ((v4Parts[2] << 8) | v4Parts[3]).toString(16);
    s = s.slice(0, colonIdx + 1) + `${hHi}:${hLo}`;
  }
  let groups;
  if (s.includes('::')) {
    const halves = s.split('::');
    if (halves.length !== 2) return null;
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves[1] ? halves[1].split(':') : [];
    const fill = 8 - (left.length + right.length);
    if (fill < 0) return null;
    groups = [...left, ...Array(fill).fill('0'), ...right];
  } else {
    groups = s.split(':');
  }
  if (groups.length !== 8) return null;
  const nums = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(parseInt(g, 16));
  }
  return nums;
}

// Private/reserved targets are never sent to public lookup services
// (RFC 1918 / loopback / link-local / CGNAT / TEST-NET / IPv6 special ranges).
export function isPrivateIpTarget(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s) return false;
  // Strip RFC 4007 zone id ("%eth0") before checks so fe80::1%eth0 and
  // ::1%lo0 are still recognised as private/link-local.
  const pct = s.indexOf('%');
  if (pct >= 0) s = s.slice(0, pct);
  if (!s) return false;
  // IPv6 special ranges checked via expanded 8-hextet representation so
  // uncompressed and zero-padded forms match identically to compressed "::".
  if (isIPv6(s)) {
    const h = expandIPv6Hextets(s);
    if (!h) return true;
    const prefixZero96 = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;
    // IPv4-mapped ::ffff:0:0/96 or IPv4-translated ::ffff:0:0:0/96: extract embedded IPv4.
    if ((prefixZero96 && h[5] === 0xffff) || (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0)) {
      const n = ((h[6] << 16) | h[7]) >>> 0;
      return isPrivateIpTarget(`${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`);
    }
    // Embedded-IPv4 translation prefixes: the public lookup query would
    // carry the embedded address, so a private embedded IPv4 is still a
    // private target. Well-known NAT64 (64:ff9b::/96, RFC 6052) embeds it
    // in the last 32 bits; 6to4 (2002::/16, RFC 3056) in bits 16-47.
    // The local-use NAT64 prefix (64:ff9b:1::/48) is never a public target.
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0x0001) return true;
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      const n = ((h[6] << 16) | h[7]) >>> 0;
      return isPrivateIpTarget(`${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`);
    }
    if (h[0] === 0x2002) {
      const n = ((h[1] << 16) | h[2]) >>> 0;
      if (isPrivateIpTarget(`${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`)) return true;
    }
    // Unspecified (::), loopback (::1), and deprecated IPv4-compatible (::/96).
    if (prefixZero96 && h[5] === 0) return true;
    // ULA fc00::/7, link-local fe80::/10, deprecated site-local fec0::/10, multicast ff00::/8.
    if ((h[0] & 0xfe00) === 0xfc00) return true;
    if ((h[0] & 0xffc0) === 0xfe80) return true;
    if ((h[0] & 0xffc0) === 0xfec0) return true;
    if ((h[0] & 0xff00) === 0xff00) return true;
    // Documentation 2001:db8::/32 and 3fff::/20 (RFC 9637), Discard-Only
    // 100::/64 (RFC 6666), and Benchmarking 2001:2::/48 (RFC 5180).
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
    if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0) return true;
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
    if (h[0] === 0x3fff && (h[1] & 0xf000) === 0) return true;
    // Teredo (2001::/32, RFC 4380) embeds the server IPv4 in plain form in
    // bits 32-63 and XOR-encodes the client IPv4 in the last 32 bits; a
    // private address in either position is a private target.
    if (h[0] === 0x2001 && h[1] === 0x0000) {
      const srv = ((h[2] << 16) | h[3]) >>> 0;
      if (isPrivateIpTarget(`${(srv >>> 24) & 255}.${(srv >>> 16) & 255}.${(srv >>> 8) & 255}.${srv & 255}`)) return true;
      const n = (((h[6] ^ 0xffff) << 16) | (h[7] ^ 0xffff)) >>> 0;
      if (isPrivateIpTarget(`${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`)) return true;
    }
    // ORCHID / ORCHIDv2 (2001:10::/28, 2001:20::/28) are non-routable IDs.
    if (h[0] === 0x2001 && ((h[1] >= 0x0010 && h[1] <= 0x001f) || (h[1] >= 0x0020 && h[1] <= 0x002f))) return true;
    // SRv6 SIDs (5f00::/16, RFC 9602) are segment-routing identifiers, not
    // public hosts — never send them to a lookup service.
    if (h[0] === 0x5f00) return true;
    // ISATAP (RFC 5214): interface identifier 0000:5efe:xxxx:xxxx embeds an
    // IPv4 address in the last 32 bits under ANY prefix (link-local forms
    // are already blocked above; a global prefix still leaks the embedded
    // address), so a private embedded IPv4 is a private target.
    if ((h[4] & 0xfdff) === 0x0000 && h[5] === 0x5efe) {
      const n = ((h[6] << 16) | h[7]) >>> 0;
      if (isPrivateIpTarget(`${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`)) return true;
    }
    return false;
  }
  if (!isIPv4(s)) {
    // Internal-only hostnames identify local networks just like RFC 1918
    // addresses do — localhost, mDNS (.local), corp (.internal/.lan),
    // residential (home.arpa, RFC 8375), non-resolvable (.invalid/.onion/
    // .localdomain/.alt special-use names, RFC 7686/9476).
    // Single-label intranet names and RFC 2606 .test/.example are blocked too,
    // as are known wildcard-DNS rebinding suffixes
    // (nip.io/sslip.io/xip.io/localtest.me/lvh.me).
    // Only the LAST label may match an internal suffix: matching these words in
    // any position wrongly blocked public domains such as example.com,
    // test.com, home.com and corp.com from ever reaching a resolver.
    const host = s.toLowerCase().replace(/\.+$/, '');
    if (!host || /\s/.test(host)) return false;
    if (host === 'localhost' || host === 'home.arpa' || host === 'invalid') return true;
    const labels = host.split('.').filter(Boolean);
    if (!labels.length) return false;
    if (labels.length === 1) return true;
    const INTERNAL_TLDS = new Set(['localhost', 'local', 'internal', 'lan', 'home', 'corp', 'intranet', 'test', 'example', 'invalid', 'onion', 'localdomain', 'alt']);
    if (INTERNAL_TLDS.has(labels[labels.length - 1])) return true;
    if (host.endsWith('.home.arpa')) return true;
    const WILD_DNS = ['nip.io', 'sslip.io', 'xip.io', 'localtest.me', 'lvh.me'];
    if (WILD_DNS.some((suf) => host === suf || host.endsWith('.' + suf))) return true;
    return false;
  }
  return (
    s.startsWith('10.') || s.startsWith('192.168.') || s.startsWith('127.') ||
    s.startsWith('169.254.') || /^172\.(1[6-9]|2\d|3[01])\./.test(s) || s === '0.0.0.0' ||
    // Multicast 224.0.0.0/4 + reserved 240.0.0.0/4: no address in either block
    // is a real host, and multicast was previously sent to IP providers.
    /^2(2[4-9]|3\d|4\d|5[0-5])\./.test(s) ||
    // CGNAT shared space 100.64.0.0/10 (100.64–100.127)
    /^100\.(6[4-9]|[78]\d|9\d|1[01]\d|12[0-7])\./.test(s) ||
    // TEST-NET documentation ranges (RFC 5737) + benchmarking (RFC 2544 198.18/15) + reserved
    s.startsWith('192.0.2.') || s.startsWith('198.51.100.') || s.startsWith('203.0.113.') ||
    /^198\.(1[89])\./.test(s) ||
    s.startsWith('192.0.0.') || s.startsWith('192.88.99.') || s.startsWith('0.')
  );
}

// Pure (testable): convert an IDN to its ASCII/punycode form. Resolvers reject
// raw Unicode names (Cloudflare answers HTTP 400 "Invalid query name"), while
// isDomain() accepts them — so a lookup must send the A-label, not the U-label.
// The URL parser performs IDNA ToASCII (lowercasing + punycode) for us.
export function domainToAscii(domain) {
  const d = String(domain == null ? '' : domain).trim().replace(/\.+$/, '');
  if (!d) return '';
  if (!/[^\x00-\x7F]/.test(d)) return d.toLowerCase();
  try {
    return new URL('http://' + d).hostname;
  } catch {
    return d;
  }
}

// DNS response codes (DoH JSON "Status" field, RFC 8484 §4.2.1)
export const DNS_RCODE = Object.freeze({ NOERROR: 0, SERVFAIL: 2, NXDOMAIN: 3 });

// Pure (testable): parse HackerTarget "TYPE : data" fallback text.
export function parseHackertargetDoh(text) {
  const byType = {};
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z0-9]*)\s*:\s*(.+?)\s*$/);
    if (!m) continue;
    const v = m[2].trim();
    const t = m[1].toUpperCase();
    // Skip provider error lines, but never a real record value: a TXT record
    // legitimately starting with "error" (error logging enabled) is data.
    // The exemption is TXT-only — for A/AAAA/MX/... an "error ..." value is a
    // provider failure string, not a record, whatever the type label says.
    if (!v || /^error/i.test(m[1])) continue;
    if (/^error/i.test(v) && t !== 'TXT') continue;
    (byType[t] = byType[t] || []).push(v);
  }
  return Object.keys(byType).length ? byType : null;
}

// Pure (testable): turn one provider's DoH JSON into a table row. The providers
// are third-party and drift without notice, so this tolerates every shape seen
// in the wild instead of throwing: missing/absent `Status`, `Answer` omitted
// (NXDOMAIN/SERVFAIL), `Answer` present but not an array, records without
// `data`, `data` that is not a string (some implementations send objects for
// CAA/SRV), and oversized TXT blobs that would otherwise blow up the DOM.
export function normalizeDohAnswer(type, data) {
  const dnsStatus = (data && typeof data.Status === 'number') ? data.Status : -1;
  const answerArr = (data && Array.isArray(data.Answer)) ? data.Answer : [];
  // TXT records legitimately contain commas — join with '; ' to stay unambiguous.
  // Cap records BEFORE mapping/joining: a provider returning 10^6 records
  // must not be fully materialized into strings first.
  const texts = answerArr.slice(0, 100).map((a) => {
    let raw = '';
    if (typeof a === 'string') raw = a;
    else if (a && a.data !== undefined && a.data !== null) {
      if (typeof a.data === 'string') raw = a.data;
      else if (typeof a.data === 'object') {
        // Some providers send CAA/SRV data as objects ({flags,tag,value}):
        // render the fields instead of "[object Object]".
        const d = a.data;
        if (d.tag !== undefined || d.value !== undefined) {
          raw = [d.flags, d.tag, d.value].filter((x) => x !== undefined && x !== null && x !== '').join(' ');
        } else {
          try { raw = JSON.stringify(d); } catch { raw = ''; }
        }
      } else raw = String(a.data);
    }
    raw = raw.trim();
    return raw.length > 2000 ? raw.slice(0, 2000) + '… [truncated]' : raw;
  }).filter(Boolean);
  // Count only records that actually produced displayable data: a data-less
  // record must not inflate the total (previously "[object Object]"/count 1).
  const count = texts.length;
  const answers = texts.join('; ') || '—';
  const safeAnswers = answers.length > 8000 ? answers.slice(0, 8000) + '… [truncated]' : answers;
  return { type, answers: safeAnswers, count, success: true, dnsStatus };
}

// Pure helper (testable): classify aggregate DoH results.
export function summarizeDohResults(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const okRows = list.filter((r) => r && r.success);
  const asCount = (r) => {
    const n = typeof r.count === 'number' ? r.count : Number(r.count);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };
  const totalRecords = okRows.reduce((a, r) => a + asCount(r), 0);
  if (okRows.length === 0) return { outcome: 'noresponse', totalRecords: 0 };
  if (totalRecords > 0) return { outcome: 'done', totalRecords };
  const codes = new Set(okRows.map((r) => r.dnsStatus));
  if (codes.size === 1) {
    if (codes.has(DNS_RCODE.NXDOMAIN)) return { outcome: 'nxdomain', totalRecords: 0 };
    if (codes.has(DNS_RCODE.SERVFAIL)) return { outcome: 'servfail', totalRecords: 0 };
    if (codes.has(DNS_RCODE.NOERROR)) return { outcome: 'done', totalRecords: 0 };
  }
  // Mixed or unrecognized statuses (e.g. NOERROR-empty + NXDOMAIN, or a
  // provider that omitted Status): responded, but nothing conclusive —
  // report as partial, never as a clean done or as unreachable.
  return { outcome: 'partial', totalRecords };
}

// Pure helper (testable): bilingual failure message for the case where
// EVERY provider of a kind is unreachable. On filtered networks (the
// common case for Iranian users: DoH/ipify endpoints blocked, VPN or
// ad-blocker interference) a bare English "unreachable" reads like the
// tool itself is broken; naming the likely cause, the remedy and the
// fact that the other tools keep working offline prevents that. No new
// provider is added here: an unverified endpoint would widen the CSP
// allowlist without evidence it is reachable from Iran.
export function providerFailureMessage(kind) {
  if (kind === 'dns') {
    return 'All DNS providers are unreachable from your current network (regional filtering, VPN or an ad-blocker may be blocking them). Try another network; the other tools keep working offline. '
      + 'هیچ‌کدام از ارائه‌دهنده‌های DNS از شبکه فعلی شما در دسترس نیستند (احتمالاً فیلترینگ، VPN یا افزونه مسدودکننده). شبکه را عوض کنید و دوباره تلاش کنید؛ بقیه ابزارها آفلاین کار می‌کنند.';
  }
  if (kind === 'public-ip') {
    return 'Could not determine your public IP: every public-IP service is unreachable from your current network (regional filtering, VPN or an ad-blocker may be blocking them). Try another network. '
      + 'IP عمومی شما مشخص نشد: هیچ‌کدام از سرویس‌های IP از شبکه فعلی در دسترس نیستند (احتمالاً فیلترینگ، VPN یا افزونه مسدودکننده)؛ با شبکه دیگری تلاش کنید.';
  }
  return 'IP location services are unreachable from your current network (regional filtering, VPN or an ad-blocker may be blocking them). Try again later or on another network. '
    + 'سرویس‌های موقعیت‌یابی IP از شبکه فعلی شما در دسترس نیستند؛ بعداً یا با شبکه دیگر تلاش کنید.';
}

// Pure helper (testable): extract normalized geo/ASN rows across all
// supported IP lookup providers (ipwho.is, freeipapi.com, api.ipquery.io).
export function extractIpGeoFields(data, fallbackIp = '') {
  const d = data && typeof data === 'object' ? data : {};
  const loc = d.location && typeof d.location === 'object' ? d.location : {};
  const conn = d.connection && typeof d.connection === 'object'
    ? d.connection
    : (d.isp && typeof d.isp === 'object' ? d.isp : {});
  const strIsp = typeof d.isp === 'string' ? d.isp : '';
  const tz = typeof d.timezone === 'object' && d.timezone
    ? (d.timezone.id || '—')
    : (d.timeZone || loc.timezone || d.timezone || '—');
  const ipVal = d.ip || d.ipAddress || d.query || fallbackIp;
  const countryCode = d.country_code || d.countryCode || loc.country_code;
  const countryName = d.country || d.countryName || loc.country || '—';
  const countryVal = countryCode ? `${countryName} (${countryCode})` : countryName;
  const regionVal = d.region || d.regionName || loc.state || '—';
  const cityVal = d.city || d.cityName || loc.city || '—';
  const zipVal = d.postal || d.zip || d.zipCode || loc.zipcode || '—';
  const latVal = d.latitude != null ? String(d.latitude) : (d.lat != null ? String(d.lat) : (loc.latitude != null ? String(loc.latitude) : '—'));
  const lonVal = d.longitude != null ? String(d.longitude) : (d.lon != null ? String(d.lon) : (loc.longitude != null ? String(loc.longitude) : '—'));
  const ispVal = conn.isp || conn.org || strIsp || d.org || d.asnOrganization || '—';
  const orgVal = conn.org || conn.isp || d.org || d.asnOrganization || strIsp || '—';
  const rawAsn = conn.asn ?? d.asn ?? d.as;
  const asnVal = rawAsn != null && rawAsn !== '' ? String(rawAsn) : '—';
  const cap = (v) => {
    const str = v == null ? '—' : String(v);
    return str.length > 500 ? str.slice(0, 500) + '… [truncated]' : str;
  };
  return [
    ['IP', cap(ipVal)],
    ['Country', cap(countryVal)],
    ['Region', cap(regionVal)],
    ['City', cap(cityVal)],
    ['ZIP', cap(zipVal)],
    ['Latitude', cap(latVal)],
    ['Longitude', cap(lonVal)],
    ['Timezone', cap(tz)],
    ['ISP', cap(ispVal)],
    ['Organization', cap(orgVal)],
    ['AS', cap(asnVal)]
  ];
}

// Provider responses are third-party bytes: read them with a hard byte
// budget (streaming, aborting the reader past the cap) instead of
// res.json()/res.text() materializing an unbounded body first.
const IPDNS_MAX_RESPONSE_BYTES = 256 * 1024;
export async function readCappedText(res, maxBytes = IPDNS_MAX_RESPONSE_BYTES, { truncate = false } = {}) {
  if (!res || !res.body || typeof res.body.getReader !== 'function') {
    // No streaming body (older engines, some opaque responses): read via
    // text() and enforce the cap on the result. The previous fallback
    // recursed into readCappedText itself, which recursed forever.
    if (!res || typeof res.text !== 'function') throw new Error('Provider response unreadable');
    const text = await res.text();
    if (text.length > maxBytes) {
      if (truncate) return text.slice(0, maxBytes);
      throw new Error('Provider response too large');
    }
    return text;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const u8 = value instanceof Uint8Array ? value : new Uint8Array(value);
    total += u8.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      if (truncate) {
        const keep = maxBytes - (total - u8.byteLength);
        if (keep > 0) chunks.push(u8.subarray(0, keep));
        total = maxBytes;
        break;
      }
      throw new Error('Provider response too large');
    }
    chunks.push(u8);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return new TextDecoder('utf-8').decode(buf);
}
async function readCappedJson(res) {
  return JSON.parse(await readCappedText(res));
}

export function initIpdnsTool() {
  const lookupBtn = $('lookupBtn');
  if (!lookupBtn) return;

  // Guard against out-of-order responses when the user fires several
  // lookups quickly: only the latest request may touch the DOM.
  let lookupSeq = 0;
  let lookupAbortCtrl = null;
  function resetLookupAbort() {
    if (lookupAbortCtrl) {
      try { lookupAbortCtrl.abort(); } catch { /* ignore */ }
      lookupAbortCtrl = null;
    }
  }
  function beginLookupSignal() {
    resetLookupAbort();
    lookupAbortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    return lookupAbortCtrl ? lookupAbortCtrl.signal : undefined;
  }

  function setStatusEl(el, ...nodes) {
    if (!el) return;
    clearChildren(el);
    for (const n of nodes) {
      if (n) el.appendChild(n);
    }
  }

  function setStatusSpinner(text) {
    setStatusEl($('lookupStatus'), makeSpinner(text));
  }

  function setStatusBadge(cls, badgeText, suffix) {
    const b = makeBadge(cls, badgeText);
    if (suffix) {
      setStatusEl($('lookupStatus'), b, document.createTextNode(' ' + suffix));
    } else {
      setStatusEl($('lookupStatus'), b);
    }
  }

  function setStatusEmpty(badgeText, hint) {
    const b = makeBadge('warn', badgeText);
    setStatusEl($('lookupStatus'), b, document.createTextNode(' ' + hint));
  }

  function setLookupStale(stale) {
    const note = $('lookupStale');
    if (note) note.classList.toggle('is-hidden', !stale);
    const res = $('lookupResults');
    if (res) res.classList.toggle('is-stale', !!stale);
    const b = $('lookupCopy');
    if (b) b.disabled = !!stale;
  }

  function renderLookupResults(rows) {
    const el = $('lookupResults');
    if (!el) return;
    clearChildren(el);
    el.appendChild(renderTableSafe(rows));
    setLookupStale(false);
  }

  // Clear stale output whenever a lookup cannot run or fails: a previous
  // target's table + Copy button must never linger next to an error badge
  // for the new input (copying them would leak the old target's data under
  // the new target's context).
  function resetLookupView() {
    const res = $('lookupResults');
    if (res) clearChildren(res);
    const b = $('lookupCopy');
    if (b) b.style.display = 'none';
    setLookupStale(false);
  }

  function markLookupStale() {
    const res = $('lookupResults');
    if (res && res.querySelector('table')) {
      setLookupStale(true);
      return;
    }
    setLookupStale(false);
  }

  // The lookup target is the input, not the response. Editing it while a
  // request is pending detaches that request (lookupSeq) and releases the
  // buttons immediately; a stale response must not repaint the new target's
  // panel or leave the form disabled until its timeout.
  function cancelLookupForInputChange() {
    const myIp = $('lookupMyIp');
    if (!lookupBtn.disabled && !(myIp && myIp.disabled)) return;
    lookupSeq++;
    resetLookupAbort();
    lookupBtn.disabled = false;
    if (myIp) myIp.disabled = false;
    resetLookupView();
    setStatusEmpty('Input changed', 'Previous lookup cancelled — press Lookup to search the new value.');
  }

  async function fetchWithFallback(urls, options = {}, timeoutMs = 6000, externalSignal) {
    let lastErr = new Error('All service endpoints failed to respond');
    if (typeof AbortController === 'undefined') {
      // Very old browsers: single attempt without timeout support
      for (const url of urls) {
        if (externalSignal && externalSignal.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          const res = await fetch(url, options);
          if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
          return await readCappedJson(res);
        } catch (err) {
          if (externalSignal && externalSignal.aborted) throw err;
          lastErr = err;
        }
      }
      throw lastErr;
    }
    for (const url of urls) {
      if (externalSignal && externalSignal.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        const ctrl = new AbortController();
        const onExtAbort = () => { try { ctrl.abort(); } catch { /* ignore */ } };
        if (externalSignal) externalSignal.addEventListener('abort', onExtAbort, { once: true });
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const res = await fetch(url, { ...options, signal: ctrl.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
          return await readCappedJson(res);
        } finally {
          clearTimeout(timer);
          if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
        }
      } catch (err) {
        if (externalSignal && externalSignal.aborted) throw new DOMException('Aborted', 'AbortError');
        lastErr = err && err.name === 'AbortError' ? new Error(`Request timed out after ${timeoutMs}ms (${new URL(url).hostname})`) : err;
        continue;
      }
    }
    throw lastErr;
  }

// allowFocus=false keeps programmatic lookups from stealing focus
async function lookupIp(ip, allowFocus = true) {
    const mySeq = ++lookupSeq;
    const signal = beginLookupSignal();
    const myIp = $('lookupMyIp');
    lookupBtn.disabled = true;
    if (myIp) myIp.disabled = true;
    setStatusSpinner('Looking up IP ' + ip + '...');
    // RFC 4007 zone ids ("%eth0") are link-scoped and meaningless to a remote
    // API — strip for the fetch, keep the typed form for display only.
    const queryIp = String(ip).split('%')[0] || ip;

    const urls = [
      `https://ipwho.is/${encodeURIComponent(queryIp)}`,
      `https://freeipapi.com/api/json/${encodeURIComponent(queryIp)}`,
      `https://api.ipquery.io/${encodeURIComponent(queryIp)}`
    ];

    // Try providers sequentially: ipwho.is returns HTTP 200 with
    // {success:false} for private/reserved IPs or quota — fall through to
    // the next provider instead of failing the whole lookup.
    async function fetchIpWithFallback() {
      let lastErr = new Error('All IP endpoints failed to respond');
      for (const url of urls) {
        if (mySeq !== lookupSeq || (signal && signal.aborted)) throw new DOMException('Aborted', 'AbortError');
        try {
          const data = await fetchWithFallback([url], {}, 6000, signal);
          if (data && data.success === false) {
            lastErr = new Error(data.message || 'Lookup failed for this provider');
            continue;
          }
          // Some providers return HTTP 200 with an error-shaped JSON
          // (no IP field at all) — treat as failure and try the next one.
          if (!data || !(data.ip || data.ipAddress || data.query)) {
            lastErr = new Error('Lookup failed for this provider');
            continue;
          }
          return data;
        } catch (e) {
          if (mySeq !== lookupSeq || (signal && signal.aborted) || (e && e.name === 'AbortError')) throw e;
          lastErr = e;
        }
      }
      throw lastErr;
    }

    try {
      const data = await fetchIpWithFallback();
      const rows = extractIpGeoFields(data, ip);

      if (mySeq !== lookupSeq) return;
      renderLookupResults(rows);
      if ($('lookupCopy')) $('lookupCopy').style.display = 'inline-flex';
      setStatusBadge('ok', 'Done');
    } catch (e) {
      if (mySeq !== lookupSeq) return;
      resetLookupView();
      setStatusBadge('err', 'Error', providerFailureMessage('ip'));
    } finally {
      // Only the latest lookup may re-enable the buttons — a stale IP
      // request must never enable them while a newer lookup is in flight
      // (mirrors the guarded lookupDomain finally below).
      if (mySeq === lookupSeq) {
        lookupBtn.disabled = false;
        if (myIp) myIp.disabled = false;
        if (allowFocus) focusResult($('lookupResults'));
      }
    }
  }

  // Race several DoH endpoints in parallel — the first valid, non-SERVFAIL
  // JSON wins and the rest are aborted. Far more resilient than sequential
  // fallback when a provider is filtered or returning transient SERVFAIL (worst
  // case is one timeout, not N). If every provider answers SERVFAIL, surface that
  // instead of a generic unreachable error.
  async function fetchDohRace(urls, timeoutMs = 6000, externalSignal) {
    const options = { headers: { Accept: 'application/dns-json' } };
    if (externalSignal && externalSignal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (typeof Promise.any !== 'function' || typeof AbortController === 'undefined') {
      return fetchWithFallback(urls, options, timeoutMs, externalSignal);
    }
    const ctrls = [];
    const onExtAbort = () => ctrls.forEach((c) => { try { c.abort(); } catch { /* ignore */ } });
    if (externalSignal) externalSignal.addEventListener('abort', onExtAbort, { once: true });
    let servfailFallback = null;
    try {
      const attempts = urls.map((url) => (async () => {
        const ctrl = new AbortController();
        ctrls.push(ctrl);
        if (externalSignal && externalSignal.aborted) ctrl.abort();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const res = await fetch(url, { ...options, signal: ctrl.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
          const data = await readCappedJson(res);
          if (!data || typeof data.Status !== 'number') {
            throw new Error(`Invalid DoH response from ${new URL(url).hostname}`);
          }
          if (data.Status === DNS_RCODE.SERVFAIL) {
            if (!servfailFallback) servfailFallback = data;
            throw new Error(`SERVFAIL from ${new URL(url).hostname}`);
          }
          return data;
        } finally {
          clearTimeout(timer);
        }
      })());
      return await Promise.any(attempts);
    } catch (err) {
      if (servfailFallback && !(externalSignal && externalSignal.aborted)) return servfailFallback;
      throw err;
    } finally {
      if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
      ctrls.forEach((c) => { try { c.abort(); } catch { /* ignore */ } });
    }
  }

  function dohEndpoints(domain, t) {
    const q = `name=${encodeURIComponent(domain)}&type=${t}`;
    return [
      `https://cloudflare-dns.com/dns-query?${q}`,
      `https://dns.google/resolve?${q}`,
      // DNS.SB is the third provider. Quad9 was dropped: its HTTPS endpoint
      // speaks only RFC 8484 wireformat and answers HTTP 505 to every dns-json
      // request, so the third racer could never win. AdGuard was tried and
      // rejected too: its /resolve JSON API sends no CORS header, so a browser
      // fetch is blocked (the filtering host also answers 0.0.0.0 for ad
      // names). doh.sb returns the same dns-json shape for every record type
      // this tool queries, is non-filtering, and sends `access-control-allow-
      // origin: *`. The old https://1.1.1.1 IP-literal endpoint stays removed:
      // it fails TLS/SNI + CORS in most browsers and only produced dead
      // requests inside the race.
      `https://doh.sb/dns-query?${q}`,
    ];
  }

  // Last-resort fallback for networks where every DoH provider is filtered:
  // HackerTarget serves a full-zone DNS dump over plain HTTPS text (CORS
  // enabled). Free quota is limited (~50/day), so it runs ONLY after all
  // DoH queries failed — never raced on every lookup.
  async function tryHackertargetFallback(domain, externalSignal) {
    if (externalSignal && externalSignal.aborted) return null;
    const url = `https://api.hackertarget.com/dnslookup/?q=${encodeURIComponent(domain)}`;
    let text = null;
    try {
      if (typeof AbortController !== 'undefined') {
        const ctrl = new AbortController();
        const onExtAbort = () => { try { ctrl.abort(); } catch { /* ignore */ } };
        if (externalSignal) externalSignal.addEventListener('abort', onExtAbort, { once: true });
        const timer = setTimeout(() => ctrl.abort(), 9000);
        try {
          const res = await fetch(url, { signal: ctrl.signal });
          if (!res.ok) return null;
          // Truncate huge zone dumps at 50 KB instead of discarding the whole answer.
          text = await readCappedText(res, 50000, { truncate: true });
        } finally {
          clearTimeout(timer);
          if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
        }
      } else {
        const res = await fetch(url);
        if (!res.ok) return null;
        text = await readCappedText(res, 50000, { truncate: true });
      }
    } catch {
      return null;
    }
    const byType = parseHackertargetDoh(text);
    if (!byType) return null;
    // This provider supplies A/AAAA/MX/NS/TXT/SOA — CAA/SRV stay unavailable.
    const wanted = ['A', 'AAAA', 'MX', 'NS', 'TXT', 'CAA', 'SOA', 'SRV'];
    let totalRecords = 0;
    const rows = wanted.map((t) => {
      const arr = byType[t] || [];
      // Display count is capped with the displayed records: a provider
      // returning 10^5 lines must not claim a count the table does not
      // show (and the joined cell is already capped at 100 records).
      const shown = Math.min(arr.length, 100);
      totalRecords += shown;
      let joined = arr.slice(0, 100).join('; ');
      if (arr.length > 100) joined += `; … [${arr.length - 100} more truncated]`;
      return [t, arr.length ? (joined.length > 8000 ? joined.slice(0, 8000) + '… [truncated]' : joined) : '—', shown];
    });
    if (totalRecords === 0) return null;
    return { rows, totalRecords };
  }

  async function lookupDomain(domain, allowFocus = true) {
    const mySeq = ++lookupSeq;
    const signal = beginLookupSignal();
    const myIp = $('lookupMyIp');
    lookupBtn.disabled = true;
    if (myIp) myIp.disabled = true;
    // Wire name: IDN lookups must use punycode or every provider returns 400.
    const qname = domainToAscii(domain) || domain;
    // Defense-in-depth: re-check the wire name itself. IDNA normalization can
    // turn a disguised input into a private address or internal hostname
    // (fullwidth digits, U+3002 separators, soft hyphens…) — the normalized
    // name must never reach a public resolver either.
    if (isPrivateIpTarget(qname)) {
      lookupBtn.disabled = false;
      if (myIp) myIp.disabled = false;
      resetLookupView();
      setStatusBadge('warn', 'Internal hostname', 'Internal hostnames are never sent to public DNS resolvers.');
      return;
    }
    setStatusSpinner('Resolving DNS for ' + domain + (qname !== domain ? ` (${qname})` : '') + '...');

    const types = ['A', 'AAAA', 'MX', 'NS', 'TXT', 'CAA', 'SOA', 'SRV'];
    const t0 = performance.now();

    // Cap DNS concurrency to 4 simultaneous type-races (8 types × 3 providers
    // = 24 fetches at once would saturate slow/mobile networks). Two batches
    // of 4 keeps total time ~ one race timeout in the worst case.
    const queryOne = async (t) => {
      try {
        const data = await fetchDohRace(dohEndpoints(qname, t), 6000, signal);
        return normalizeDohAnswer(t, data);
      } catch {
        return { type: t, answers: '—', count: 0, success: false, dnsStatus: -1 };
      }
    };
    const queryPromises = [];
    for (let i = 0; i < types.length; i += 4) {
      if (mySeq !== lookupSeq || (signal && signal.aborted)) return;
      const batch = types.slice(i, i + 4).map(queryOne);
      queryPromises.push(...batch);
      if (i + 4 < types.length) {
        // Let the first batch settle before firing the next — bounds peak
        // sockets without serializing the whole lookup.
        await Promise.allSettled(batch);
        if (mySeq !== lookupSeq) return;
      }
    }

    try {
      const results = await Promise.allSettled(queryPromises);
      if (mySeq !== lookupSeq) return;
      const parsed = results.map((res, idx) => (
        res.status === 'fulfilled' ? res.value : { type: types[idx], answers: '—', count: 0, success: false, dnsStatus: -1 }
      ));
      let rows = parsed.map((r) => [r.type, r.answers, r.count]);
      let { outcome, totalRecords } = summarizeDohResults(parsed);

      // Every DoH provider filtered -> try the plain-HTTPS fallback API once.
      if (outcome === 'noresponse') {
        setStatusSpinner('DoH unreachable — trying fallback provider...');
        const fb = await tryHackertargetFallback(qname, signal);
        if (mySeq !== lookupSeq) return;
        if (fb) {
          rows = fb.rows;
          totalRecords = fb.totalRecords;
          outcome = 'fallback';
        }
      }

      const elapsed = Math.round(performance.now() - t0);
      const el = $('lookupResults');
      if (!el) return;
      clearChildren(el);

      const meta = document.createElement('div');
      meta.className = 'results-meta';
      if (outcome === 'done') {
        meta.textContent = `Parallel DoH resolution completed in ${elapsed} ms · Total records returned: ${totalRecords}`;
      } else if (outcome === 'fallback') {
        meta.textContent = `DNS resolved via fallback provider in ${elapsed} ms · Total records returned: ${totalRecords} (CAA/SRV not supplied by this provider).`;
      } else if (outcome === 'nxdomain') {
        meta.textContent = `DNS lookup completed in ${elapsed} ms · The domain does not exist (NXDOMAIN) — check the spelling.`;
      } else if (outcome === 'servfail') {
        meta.textContent = `DNS lookup completed in ${elapsed} ms · Servers refused the query (SERVFAIL) — try again later.`;
      } else if (outcome === 'partial') {
        meta.textContent = `DNS lookup completed in ${elapsed} ms · Providers disagreed or gave incomplete answers — results below may be partial, try again to confirm.`;
      } else {
        meta.textContent = `DNS lookup completed in ${elapsed} ms. ${providerFailureMessage('dns')}`;
      }
      el.appendChild(meta);

      el.appendChild(renderTableSafe(rows));
      // A new successful lookup supersedes any stale-result marking left by
      // editing the previous target (the IP path resets this in
      // renderLookupResults; the domain path renders its own table).
      setLookupStale(false);

      if ($('lookupCopy')) $('lookupCopy').style.display = 'inline-flex';
      if (outcome === 'done') setStatusBadge('ok', 'Done');
      else if (outcome === 'fallback') setStatusBadge('ok', 'Done', 'Fallback provider — CAA/SRV unavailable.');
      else if (outcome === 'nxdomain') setStatusBadge('warn', 'Not Found', 'Domain does not exist (NXDOMAIN).');
      else if (outcome === 'servfail') setStatusBadge('warn', 'Server Failure', 'DNS servers refused the query (SERVFAIL).');
      else if (outcome === 'partial') setStatusBadge('warn', 'Partial', 'Providers gave mixed or incomplete answers — results may be partial.');
      else setStatusBadge('warn', 'No Response', providerFailureMessage('dns'));
    } catch (e) {
      if (mySeq !== lookupSeq) return;
      resetLookupView();
      setStatusBadge('err', 'Error', e.message);
    } finally {
      // Only the latest lookup may re-enable the buttons — a stale request
      // must never enable them while a newer lookup is still in flight.
      if (mySeq === lookupSeq) {
        lookupBtn.disabled = false;
        if (myIp) myIp.disabled = false;
        if (allowFocus) focusResult($('lookupResults'));
      }
    }
  }

  const _lookupInputEl = $('lookupInput');
  if (!_lookupInputEl) return;
  _lookupInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      lookupBtn.click();
    }
  });
  _lookupInputEl.addEventListener('input', () => {
    cancelLookupForInputChange();
    markLookupStale();
  });

  // Surface a lost connection immediately rather than waiting for the user
  // to press Lookup and hit a timeout.
  window.addEventListener('offline', () => {
    // Detach any in-flight request (including public-IP detection): its late
    // result must not repaint the offline state, and the buttons should be
    // usable again the moment connectivity returns instead of waiting for a
    // six-second fetch timeout.
    lookupSeq++;
    resetLookupAbort();
    lookupBtn.disabled = false;
    const myIp = $('lookupMyIp');
    if (myIp) myIp.disabled = false;
    resetLookupView();
    setStatusEmpty('Offline', 'Network connection lost — reconnect before looking up an IP or domain.');
  });

  lookupBtn.addEventListener('click', () => {
    const inputEl = $('lookupInput');
    if (!inputEl) return;
    // Tolerate FQDN trailing dots ("example.com.") and stray slashes/spaces
    const v = inputEl.value.trim().replace(/\/+$/, '').replace(/\.+$/, '');
    if (!v) {
      resetLookupView();
      setStatusEmpty('Enter an IP or domain', 'Enter an IP address or domain name above, then click Lookup.');
      return;
    }
    // DoS guard: unbounded pastes would run validators on megabytes.
    if (v.length > 320) { resetLookupView(); setStatusBadge('err', 'Input too long', 'Input too long (max 320 characters).'); return; }
    // Privacy: private/reserved IPs (192.168.x, 10.x, 127.x…) are never sent
    // to public lookup services — they identify internal networks. The
    // IDNA-normalized form is checked too: fullwidth digits and ideographic
    // label separators (e.g. "192.168.1.１０") normalize to a private IP
    // after the raw string has already passed, so both forms must be gated.
    const isPrivateTarget = isPrivateIpTarget(v) || isPrivateIpTarget(domainToAscii(v));
    if (isIPv4(v) || isIPv6(v)) {
      // Never send RFC-1918/loopback to public geo-IP services.
      if (isPrivateTarget) { resetLookupView(); setStatusBadge('warn', 'Private address', 'Private/reserved addresses are not sent to public lookup services.'); return; }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        resetLookupView();
        setStatusEmpty('Offline', 'No network connection — reconnect and press Lookup again.');
        toast('You are offline');
        return;
      }
      lookupIp(v);
    }
    else if (isDomain(v)) {
      // Internal hostnames are never queried on public DoH resolvers
      // (see isPrivateIpTarget).
      if (isPrivateTarget) { resetLookupView(); setStatusBadge('warn', 'Internal hostname', 'Internal hostnames are never sent to public DNS resolvers.'); return; }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        resetLookupView();
        setStatusEmpty('Offline', 'No network connection — reconnect and press Lookup again.');
        toast('You are offline');
        return;
      }
      lookupDomain(v);
    }
    else { resetLookupView(); setStatusBadge('err', 'Invalid input', 'Not a valid IP address or domain name.'); }
  });

  if ($('lookupCopy')) {
    $('lookupCopy').addEventListener('click', async () => {
      const resEl = $('lookupResults');
      if (!resEl) return;
      const text = resEl.innerText;
      if (!text.trim()) {
        toast('Nothing to copy — run a lookup first');
        return;
      }
      toast(await copyText(text) ? 'Copied!' : 'Copy failed');
    });
  }

  // Fetch a single JSON endpoint with timeout (null on any failure).
  // Accepts an optional external AbortSignal so early-win races can cancel stragglers.
  async function tryFetchJson(url, timeoutMs = 5000, externalSignal) {
    if (typeof AbortController === 'undefined') {
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!res.ok) return null;
        return await readCappedJson(res);
      } catch {
        return null;
      }
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const onExternalAbort = () => { try { ctrl.abort(); } catch { /* ignore */ } };
      if (externalSignal) {
        if (externalSignal.aborted) { clearTimeout(timer); return null; }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
        if (!res.ok) return null;
        return await readCappedJson(res);
      } finally {
        clearTimeout(timer);
        if (externalSignal) {
          try { externalSignal.removeEventListener('abort', onExternalAbort); } catch { /* ignore */ }
        }
      }
    } catch {
      return null;
    }
  }

  function extractIp(data) {
    if (!data || typeof data !== 'object') return null;
    const raw = data.ip || data.ipAddress || data.ip_address || data.query || null;
    if (typeof raw !== 'string') return null;
    const ip = raw.trim();
    return ip || null;
  }

  // Public-IP detection with IPv4 priority, fetched in parallel with
  // early return: as soon as any IPv4 is found we resolve without waiting
  // for the slowest provider (worst case is one timeout, not N).
  // Stragglers are aborted via a shared AbortController to save data.
  async function detectPublicIp(externalSignal) {
    if (externalSignal && externalSignal.aborted) throw new DOMException('Aborted', 'AbortError');
    const master = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const onExtAbort = () => { try { if (master) master.abort(); } catch { /* ignore */ } };
    if (externalSignal && master) externalSignal.addEventListener('abort', onExtAbort, { once: true });
    const signal = master ? master.signal : undefined;
    const jobs = [
      tryFetchJson('https://api.ipify.org?format=json', 5000, signal),
      tryFetchJson('https://ipwho.is/', 6000, signal),
      tryFetchJson('https://freeipapi.com/api/json/', 6000, signal),
      tryFetchJson('https://api6.ipify.org?format=json', 5000, signal),
    ];
    const results = [];
    let settled = 0;
    let done = false;
    return new Promise((resolve, reject) => {
      const finish = (fn, arg) => {
        if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
        fn(arg);
      };
      jobs.forEach((job) => {
        Promise.resolve(job).then((data) => {
          if (done) return;
          results.push(data);
          const ip = extractIp(data);
          // IPv4 wins immediately — resolve early and abort stragglers.
          // A provider returning a private/reserved address is ignored: the
          // detection result is fed straight into lookupIp(), bypassing the
          // manual-path privacy gate, so it must be gated here.
          if (ip && isIPv4(ip) && !isPrivateIpTarget(ip)) {
            done = true;
            try { if (master) master.abort(); } catch { /* ignore */ }
            finish(resolve, { ip, version: 'IPv4' });
          }
        }).catch(() => {}).finally(() => {
          settled++;
          if (settled === jobs.length && !done) {
            // All done, no IPv4 found — look for any IPv6, else fail
            for (const data of results) {
              const ip = extractIp(data);
              if (ip && isIPv6(ip) && !isPrivateIpTarget(ip)) { done = true; finish(resolve, { ip, version: 'IPv6' }); return; }
            }
            done = true;
            finish(reject, new Error('All public-IP endpoints failed to respond'));
          }
        });
      });
    });
  }

  if ($('lookupMyIp')) {
    $('lookupMyIp').addEventListener('click', async () => {
      const btn = $('lookupMyIp');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        resetLookupView();
        setStatusEmpty('Offline', 'No network connection — “My Public IP” needs an internet connection.');
        toast('You are offline');
        return;
      }
      // Detection and the lookup it triggers are one logical operation. The
      // token also covers the gap before lookupIp() takes over its own
      // sequence, so editing the input during detection cannot be overwritten
      // by a late public-IP result.
      const mySeq = ++lookupSeq;
      const signal = beginLookupSignal();
      btn.disabled = true;
      lookupBtn.disabled = true;
      setStatusSpinner('Fetching your public IP...');

      try {
        const found = await detectPublicIp(signal);
        if (mySeq !== lookupSeq) return;
        $('lookupInput').value = found.ip;
        toast(`Detected public ${found.version}: ${found.ip}`);
        await lookupIp(found.ip);
      } catch (e) {
        if (mySeq !== lookupSeq) return;
        // A failed detection must not leave the previous target's table and
        // Copy button beside the new error (same rule as lookupIp/Domain).
        resetLookupView();
        setStatusBadge('err', 'Error', providerFailureMessage('public-ip'));
      } finally {
        // After a successful detection lookupIp() owns and releases the
        // buttons through its newer sequence. Only an unchanged sequence
        // (detection failed, or was cancelled) may release them here.
        if (mySeq === lookupSeq) {
          btn.disabled = false;
          lookupBtn.disabled = false;
        }
      }
    });
  }
}
